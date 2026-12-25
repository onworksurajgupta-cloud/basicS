-- =====================================================================
-- basicS LMS — Auth Profiles, Public Course Catalog & Enrollments
-- Migration: 20261205_auth_catalog_enrollments.sql
--
-- Builds on 20261119_initial_schema.sql:
-- 1. Adds non-recursive SECURITY DEFINER admin helper (public.is_admin).
-- 2. Enforces 'student' default profile on sign-up and blocks self-escalation.
-- 3. Keeps public.courses readable without login; admins manage catalog.
-- 4. Adds public.enrollments with student-scoped read/insert RLS policies.
-- 5. Restricts modules, units, lectures, and study_materials to enrolled
--    students and admins (no demo seed data).
-- =====================================================================

-- 1. NON-RECURSIVE ADMIN HELPER
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'admin'
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, anon;

-- 2. PROFILES DEFAULTS & ROLE ESCALATION PROTECTION
ALTER TABLE public.profiles
  ALTER COLUMN role SET DEFAULT 'student';

CREATE OR REPLACE FUNCTION public.enforce_profile_role_security()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Allow server/migration contexts without an end-user JWT
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.role IS NULL THEN
      NEW.role := 'student';
    ELSIF NEW.role IS DISTINCT FROM 'student' AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Only administrators may assign non-student roles';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.role IS DISTINCT FROM OLD.role AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Only administrators may change user roles';
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_profile_role_security ON public.profiles;
CREATE TRIGGER trg_enforce_profile_role_security
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_profile_role_security();

-- Automatically provision a student profile whenever a new auth.users row is created
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name TEXT;
  v_avatar TEXT;
BEGIN
  v_name := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data->>'name'), ''),
    SPLIT_PART(COALESCE(NEW.email, 'student'), '@', 1)
  );
  v_avatar := UPPER(LEFT(v_name, 2));

  INSERT INTO public.profiles (id, name, email, role, avatar, title, student_id)
  VALUES (
    NEW.id,
    v_name,
    COALESCE(NEW.email, ''),
    'student',
    v_avatar,
    'Engineering Student',
    'ME-' || TO_CHAR(NOW(), 'YYYY') || '-' || UPPER(LEFT(REPLACE(NEW.id::TEXT, '-', ''), 4))
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- Replace recursive/unbounded profile policies with non-recursive ones
DROP POLICY IF EXISTS "Students can view their own profile" ON public.profiles;
DROP POLICY IF EXISTS "Students can update their own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can insert their own student profile" ON public.profiles;
DROP POLICY IF EXISTS "Admins have full access to all profiles" ON public.profiles;

CREATE POLICY "Students can view their own profile"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

CREATE POLICY "Users can insert their own student profile"
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id AND role = 'student');

CREATE POLICY "Students can update their own profile"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id AND (role = 'student' OR public.is_admin()));

CREATE POLICY "Admins have full access to all profiles"
  ON public.profiles
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Update existing admin policies on other tables to use public.is_admin()
DROP POLICY IF EXISTS "Admins have full access to calendar events" ON public.calendar_events;
CREATE POLICY "Admins have full access to calendar events"
  ON public.calendar_events
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins have full access to submissions" ON public.assignment_submissions;
CREATE POLICY "Admins have full access to submissions"
  ON public.assignment_submissions
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins have full access to test results" ON public.test_results;
CREATE POLICY "Admins have full access to test results"
  ON public.test_results
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 3. PUBLIC COURSE CATALOG SCHEMA UPDATES & POLICIES
ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS accent_color TEXT NOT NULL DEFAULT 'teal'
  CHECK (accent_color IN ('teal', 'gold'));

DROP POLICY IF EXISTS "Public courses are viewable by all users" ON public.courses;
CREATE POLICY "Public courses are viewable by all users"
  ON public.courses
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage courses" ON public.courses;
CREATE POLICY "Admins can manage courses"
  ON public.courses
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 4. ENROLLMENTS TABLE & RLS POLICIES
CREATE TABLE IF NOT EXISTS public.enrollments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    course_id TEXT NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'dropped')),
    progress_percentage INT NOT NULL DEFAULT 0 CHECK (progress_percentage >= 0 AND progress_percentage <= 100),
    enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (student_id, course_id)
);

CREATE INDEX IF NOT EXISTS idx_enrollments_student_id ON public.enrollments(student_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_course_id ON public.enrollments(course_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_student_course_status
  ON public.enrollments(student_id, course_id, status);

ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Students can view their own enrollments" ON public.enrollments;
DROP POLICY IF EXISTS "Students can create their own enrollments" ON public.enrollments;
DROP POLICY IF EXISTS "Admins have full access to enrollments" ON public.enrollments;

CREATE POLICY "Students can view their own enrollments"
  ON public.enrollments
  FOR SELECT
  TO authenticated
  USING (auth.uid() = student_id);

CREATE POLICY "Students can create their own enrollments"
  ON public.enrollments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = student_id
    AND status = 'active'
    AND progress_percentage = 0
  );

CREATE POLICY "Admins have full access to enrollments"
  ON public.enrollments
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 5. COURSE CONTENT POLICIES (ENROLLED STUDENTS OR ADMINS ONLY)
-- Remove open read policies from 20261119_initial_schema.sql
DROP POLICY IF EXISTS "Modules are viewable by all users" ON public.modules;
DROP POLICY IF EXISTS "Units are viewable by all users" ON public.units;
DROP POLICY IF EXISTS "Lectures are viewable by all users" ON public.lectures;
DROP POLICY IF EXISTS "Study materials are viewable by all users" ON public.study_materials;

DROP POLICY IF EXISTS "Enrolled students and admins can view modules" ON public.modules;
CREATE POLICY "Enrolled students and admins can view modules"
  ON public.modules
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.enrollments e
      WHERE e.course_id = modules.course_id
        AND e.student_id = auth.uid()
        AND e.status IN ('active', 'completed')
    )
  );

DROP POLICY IF EXISTS "Admins can manage modules" ON public.modules;
CREATE POLICY "Admins can manage modules"
  ON public.modules
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Enrolled students and admins can view units" ON public.units;
CREATE POLICY "Enrolled students and admins can view units"
  ON public.units
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.enrollments e
      WHERE e.course_id = units.course_id
        AND e.student_id = auth.uid()
        AND e.status IN ('active', 'completed')
    )
  );

DROP POLICY IF EXISTS "Admins can manage units" ON public.units;
CREATE POLICY "Admins can manage units"
  ON public.units
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Enrolled students and admins can view lectures" ON public.lectures;
CREATE POLICY "Enrolled students and admins can view lectures"
  ON public.lectures
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.units u
      JOIN public.enrollments e
        ON e.course_id = u.course_id
      WHERE u.id = lectures.unit_id
        AND e.student_id = auth.uid()
        AND e.status IN ('active', 'completed')
    )
  );

DROP POLICY IF EXISTS "Admins can manage lectures" ON public.lectures;
CREATE POLICY "Admins can manage lectures"
  ON public.lectures
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Enrolled students and admins can view study materials" ON public.study_materials;
CREATE POLICY "Enrolled students and admins can view study materials"
  ON public.study_materials
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.enrollments e
      WHERE e.course_id = study_materials.course_id
        AND e.student_id = auth.uid()
        AND e.status IN ('active', 'completed')
    )
  );

DROP POLICY IF EXISTS "Admins can manage study materials" ON public.study_materials;
CREATE POLICY "Admins can manage study materials"
  ON public.study_materials
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
