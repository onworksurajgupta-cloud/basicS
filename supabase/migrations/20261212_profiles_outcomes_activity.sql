-- =====================================================================
-- basicS LMS — Profile Avatars, Note Learning Outcomes & Class Activity
-- Migration: 20261212_profiles_outcomes_activity.sql
--
-- Run after 20261211_custom_course_categories.sql.
-- 1. Adds avatar_url to public.profiles and creates public 'avatars' bucket.
-- 2. Adds learning_outcome columns & RPC to public.material_reading_progress.
-- 3. Creates public.class_activity to track live attendance & recordings watched.
-- =====================================================================

-- 1. PROFILE PICTURES (AVATAR URL + STORAGE BUCKET)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_url TEXT;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name TEXT;
  v_avatar TEXT;
  v_avatar_url TEXT;
BEGIN
  v_name := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data->>'name'), ''),
    SPLIT_PART(COALESCE(NEW.email, 'student'), '@', 1)
  );
  v_avatar := UPPER(LEFT(v_name, 2));
  v_avatar_url := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data->>'avatar_url'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data->>'picture'), '')
  );

  INSERT INTO public.profiles (id, name, email, role, avatar, avatar_url, title, student_id)
  VALUES (
    NEW.id,
    v_name,
    COALESCE(NEW.email, ''),
    'student',
    v_avatar,
    v_avatar_url,
    'Student',
    'ST-' || TO_CHAR(NOW(), 'YYYY') || '-' || UPPER(LEFT(REPLACE(NEW.id::TEXT, '-', ''), 4))
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  TRUE,
  5242880,
  ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif']::text[]
)
ON CONFLICT (id) DO UPDATE
  SET public = TRUE,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Avatar images are publicly viewable" ON storage.objects;
CREATE POLICY "Avatar images are publicly viewable"
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS "Users can upload their own avatar" ON storage.objects;
CREATE POLICY "Users can upload their own avatar"
  ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
  );

DROP POLICY IF EXISTS "Users can update their own avatar" ON storage.objects;
CREATE POLICY "Users can update their own avatar"
  ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
  );

DROP POLICY IF EXISTS "Users can delete their own avatar" ON storage.objects;
CREATE POLICY "Users can delete their own avatar"
  ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
  );

-- 2. LEARNING OUTCOMES PER STUDY MATERIAL / NOTE
ALTER TABLE public.material_reading_progress
  ADD COLUMN IF NOT EXISTS learning_outcome TEXT,
  ADD COLUMN IF NOT EXISTS learning_outcome_updated_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.save_material_learning_outcome(
  p_material_id TEXT,
  p_learning_outcome TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_id UUID := auth.uid();
  v_course_id TEXT;
  v_outcome TEXT := NULLIF(TRIM(COALESCE(p_learning_outcome, '')), '');
BEGIN
  IF v_student_id IS NULL THEN
    RAISE EXCEPTION 'Sign in to save a learning outcome';
  END IF;

  SELECT course_id INTO v_course_id FROM public.study_materials WHERE id = p_material_id;
  IF v_course_id IS NULL THEN
    RAISE EXCEPTION 'Study material was not found';
  END IF;

  IF NOT public.is_admin() AND NOT EXISTS (
    SELECT 1 FROM public.enrollments e
     WHERE e.student_id = v_student_id
       AND e.course_id = v_course_id
       AND e.status IN ('active', 'completed')
  ) THEN
    RAISE EXCEPTION 'Enroll in this course to save learning outcomes for its materials';
  END IF;

  INSERT INTO public.material_reading_progress
    (student_id, material_id, open_count, total_seconds, progress_percent, learning_outcome, learning_outcome_updated_at, updated_at)
  VALUES (
    v_student_id,
    p_material_id,
    0,
    0,
    0,
    v_outcome,
    CASE WHEN v_outcome IS NOT NULL THEN NOW() ELSE NULL END,
    NOW()
  )
  ON CONFLICT (student_id, material_id) DO UPDATE SET
    learning_outcome = v_outcome,
    learning_outcome_updated_at = CASE WHEN v_outcome IS NOT NULL THEN NOW() ELSE NULL END,
    updated_at = NOW();
END;
$$;

REVOKE ALL ON FUNCTION public.save_material_learning_outcome(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_material_learning_outcome(TEXT, TEXT) TO authenticated;

-- 3. LIVE CLASS ATTENDANCE & RECORDED LECTURE WATCH TRACKING
CREATE TABLE IF NOT EXISTS public.class_activity (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  activity_type TEXT NOT NULL CHECK (activity_type IN ('live_class', 'recording')),
  target_id TEXT NOT NULL,
  target_title TEXT NOT NULL,
  attended BOOLEAN NOT NULL DEFAULT FALSE,
  watched_seconds INTEGER NOT NULL DEFAULT 0 CHECK (watched_seconds >= 0),
  progress_percent INTEGER NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, activity_type, target_id)
);

CREATE INDEX IF NOT EXISTS idx_class_activity_student_id ON public.class_activity(student_id);

ALTER TABLE public.class_activity ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Students view their own class activity" ON public.class_activity;
CREATE POLICY "Students view their own class activity"
  ON public.class_activity
  FOR SELECT TO authenticated
  USING (student_id = auth.uid());

DROP POLICY IF EXISTS "Students insert their own class activity" ON public.class_activity;
CREATE POLICY "Students insert their own class activity"
  ON public.class_activity
  FOR INSERT TO authenticated
  WITH CHECK (student_id = auth.uid());

DROP POLICY IF EXISTS "Students update their own class activity" ON public.class_activity;
CREATE POLICY "Students update their own class activity"
  ON public.class_activity
  FOR UPDATE TO authenticated
  USING (student_id = auth.uid())
  WITH CHECK (student_id = auth.uid());

DROP POLICY IF EXISTS "Admins manage all class activity" ON public.class_activity;
CREATE POLICY "Admins manage all class activity"
  ON public.class_activity
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

GRANT SELECT, INSERT, UPDATE ON TABLE public.class_activity TO authenticated;

NOTIFY pgrst, 'reload schema';
