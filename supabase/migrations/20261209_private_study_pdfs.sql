-- Private PDFs for course study materials.
-- Admins upload them; only administrators and students enrolled in the
-- matching course may open a signed in-app preview.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'study-materials',
  'study-materials',
  FALSE,
  52428800,
  ARRAY['application/pdf']::text[]
)
ON CONFLICT (id) DO UPDATE
  SET public = FALSE,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Admins manage basicS study PDFs" ON storage.objects;
CREATE POLICY "Admins manage basicS study PDFs"
  ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'study-materials' AND public.is_admin())
  WITH CHECK (bucket_id = 'study-materials' AND public.is_admin());

DROP POLICY IF EXISTS "Enrolled students can view course study PDFs" ON storage.objects;
CREATE POLICY "Enrolled students can view course study PDFs"
  ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'study-materials'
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
