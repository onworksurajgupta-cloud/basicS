-- Track PDF opens, visible viewing time and furthest reading position per user.
CREATE TABLE IF NOT EXISTS public.material_reading_progress (
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  material_id TEXT NOT NULL REFERENCES public.study_materials(id) ON DELETE CASCADE,
  open_count INTEGER NOT NULL DEFAULT 0 CHECK (open_count >= 0),
  total_seconds INTEGER NOT NULL DEFAULT 0 CHECK (total_seconds >= 0),
  progress_percent INTEGER NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
  last_opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (student_id, material_id)
);

ALTER TABLE public.material_reading_progress ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Students view their own material progress" ON public.material_reading_progress;
CREATE POLICY "Students view their own material progress"
  ON public.material_reading_progress FOR SELECT TO authenticated
  USING (student_id = auth.uid());
DROP POLICY IF EXISTS "Admins view all material progress" ON public.material_reading_progress;
CREATE POLICY "Admins view all material progress"
  ON public.material_reading_progress FOR SELECT TO authenticated
  USING (public.is_admin());
GRANT SELECT ON TABLE public.material_reading_progress TO authenticated;

CREATE OR REPLACE FUNCTION public.record_material_reading(
  p_material_id TEXT,
  p_add_seconds INTEGER DEFAULT 0,
  p_progress_percent INTEGER DEFAULT 0,
  p_opened BOOLEAN DEFAULT FALSE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_id UUID := auth.uid();
  v_course_id TEXT;
BEGIN
  IF v_student_id IS NULL THEN RAISE EXCEPTION 'Sign in to save reading progress'; END IF;
  SELECT course_id INTO v_course_id FROM public.study_materials WHERE id = p_material_id;
  IF v_course_id IS NULL THEN RAISE EXCEPTION 'Study material was not found'; END IF;
  IF NOT public.is_admin() AND NOT EXISTS (
    SELECT 1 FROM public.enrollments e
     WHERE e.student_id = v_student_id AND e.course_id = v_course_id
       AND e.status IN ('active', 'completed')
  ) THEN RAISE EXCEPTION 'Enroll in this course to track its materials'; END IF;

  INSERT INTO public.material_reading_progress
    (student_id, material_id, open_count, total_seconds, progress_percent, last_opened_at, updated_at)
  VALUES (
    v_student_id, p_material_id, CASE WHEN p_opened THEN 1 ELSE 0 END,
    GREATEST(0, LEAST(COALESCE(p_add_seconds, 0), 60)),
    GREATEST(0, LEAST(COALESCE(p_progress_percent, 0), 100)), NOW(), NOW()
  )
  ON CONFLICT (student_id, material_id) DO UPDATE SET
    open_count = material_reading_progress.open_count + CASE WHEN p_opened THEN 1 ELSE 0 END,
    total_seconds = material_reading_progress.total_seconds + GREATEST(0, LEAST(COALESCE(p_add_seconds, 0), 60)),
    progress_percent = GREATEST(material_reading_progress.progress_percent, GREATEST(0, LEAST(COALESCE(p_progress_percent, 0), 100))),
    last_opened_at = CASE WHEN p_opened THEN NOW() ELSE material_reading_progress.last_opened_at END,
    updated_at = NOW();
END;
$$;

REVOKE ALL ON FUNCTION public.record_material_reading(TEXT, INTEGER, INTEGER, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_material_reading(TEXT, INTEGER, INTEGER, BOOLEAN) TO authenticated;
NOTIFY pgrst, 'reload schema';
