-- =====================================================================
-- basicS LMS — Direct Go Live & Recorded Lectures
-- Migration: 20261213_live_and_recordings.sql
--
-- Run after 20261212_profiles_outcomes_activity.sql.
-- 1. Grants admin write policies on public.online_classes and adds course_id.
-- 2. Adds created_at & course_id on public.lectures and grants unit/lecture CRUD.
-- 3. Creates private 'recorded-lectures' storage bucket for course videos.
-- =====================================================================

-- 1. ONLINE CLASSES (DIRECT GO LIVE & SCHEDULED SESSIONS)
ALTER TABLE public.online_classes
  ADD COLUMN IF NOT EXISTS course_id TEXT REFERENCES public.courses(id) ON DELETE SET NULL;

DROP POLICY IF EXISTS "Admins manage online classes" ON public.online_classes;
CREATE POLICY "Admins manage online classes"
  ON public.online_classes
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.online_classes TO authenticated;

-- 2. LECTURES & UNITS (RECORDED LECTURES POSTED TO COURSES)
ALTER TABLE public.lectures
  ADD COLUMN IF NOT EXISTS course_id TEXT REFERENCES public.courses(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

DROP POLICY IF EXISTS "Admins can manage units" ON public.units;
CREATE POLICY "Admins can manage units"
  ON public.units
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can manage lectures" ON public.lectures;
CREATE POLICY "Admins can manage lectures"
  ON public.lectures
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.units TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.lectures TO authenticated;

-- 3. PRIVATE STORAGE BUCKET FOR RECORDED LECTURES
-- Leave allowed_mime_types & file_size_limit NULL so MediaRecorder blobs
-- (with codecs), .mov/.mkv/.mp4/.webm files, and plan limits work cleanly.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'recorded-lectures',
  'recorded-lectures',
  FALSE,
  NULL,
  NULL
)
ON CONFLICT (id) DO UPDATE
  SET public = FALSE,
      file_size_limit = NULL,
      allowed_mime_types = NULL;

DROP POLICY IF EXISTS "Admins manage basicS recorded lectures" ON storage.objects;
CREATE POLICY "Admins manage basicS recorded lectures"
  ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'recorded-lectures' AND public.is_admin())
  WITH CHECK (bucket_id = 'recorded-lectures' AND public.is_admin());

DROP POLICY IF EXISTS "Enrolled students can watch course recordings" ON storage.objects;
CREATE POLICY "Enrolled students can watch course recordings"
  ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'recorded-lectures'
    AND (
      public.is_admin()
      OR EXISTS (
        SELECT 1
          FROM public.enrollments e
         WHERE e.student_id = auth.uid()
           AND e.course_id = (storage.foldername(name))[1]
           AND e.status IN ('active', 'completed')
      )
    )
  );

NOTIFY pgrst, 'reload schema';
