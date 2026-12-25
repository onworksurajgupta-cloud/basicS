-- basicS launch MVP: admin-created MCQ tests and persistent student results.
-- Run after 20261205_auth_catalog_enrollments.sql.

ALTER TABLE public.tests
  ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE TABLE IF NOT EXISTS public.test_questions (
  id TEXT PRIMARY KEY,
  test_id TEXT NOT NULL REFERENCES public.tests(id) ON DELETE CASCADE,
  prompt TEXT NOT NULL,
  options JSONB NOT NULL DEFAULT '[]'::jsonb,
  points INTEGER NOT NULL DEFAULT 1 CHECK (points > 0),
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.test_answer_keys (
  question_id TEXT PRIMARY KEY REFERENCES public.test_questions(id) ON DELETE CASCADE,
  correct_option INTEGER NOT NULL CHECK (correct_option >= 0),
  explanation TEXT NOT NULL DEFAULT ''
);

ALTER TABLE public.tests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.test_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.test_answer_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Tests are viewable by all users" ON public.tests;
DROP POLICY IF EXISTS "Published tests are viewable by signed-in students" ON public.tests;
CREATE POLICY "Published tests are viewable by signed-in students"
  ON public.tests FOR SELECT TO authenticated
  USING (is_published = TRUE OR public.is_admin());

DROP POLICY IF EXISTS "Admins can manage tests" ON public.tests;
CREATE POLICY "Admins can manage tests"
  ON public.tests FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Students can view questions for published tests" ON public.test_questions;
CREATE POLICY "Students can view questions for published tests"
  ON public.test_questions FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.tests t
    WHERE t.id = test_questions.test_id AND t.is_published = TRUE
  ));

DROP POLICY IF EXISTS "Admins can manage test questions" ON public.test_questions;
CREATE POLICY "Admins can manage test questions"
  ON public.test_questions FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can manage test answer keys" ON public.test_answer_keys;
CREATE POLICY "Admins can manage test answer keys"
  ON public.test_answer_keys FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.tests TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.test_questions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.test_answer_keys TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_mcq_test(
  p_test_id TEXT,
  p_answers JSONB
)
RETURNS TABLE (
  result_id UUID,
  score INTEGER,
  total_score INTEGER,
  percentage INTEGER,
  status TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_id UUID := auth.uid();
  v_student_name TEXT;
  v_student_avatar TEXT;
  v_test_title TEXT;
  v_subject_code TEXT;
  v_passing_score INTEGER;
  v_score INTEGER := 0;
  v_total INTEGER := 0;
  v_percentage INTEGER;
  v_status TEXT;
  v_result_id UUID;
  q RECORD;
  v_answer INTEGER;
BEGIN
  IF v_student_id IS NULL THEN
    RAISE EXCEPTION 'Sign in before submitting a test';
  END IF;

  SELECT t.title, COALESCE(c.code, ''), t.passing_score
    INTO v_test_title, v_subject_code, v_passing_score
    FROM public.tests t
    LEFT JOIN public.courses c ON c.id = t.course_id
   WHERE t.id = p_test_id AND t.is_published = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This test is not available';
  END IF;

  SELECT p.name, p.avatar INTO v_student_name, v_student_avatar
    FROM public.profiles p WHERE p.id = v_student_id;
  IF v_student_name IS NULL THEN
    RAISE EXCEPTION 'Student profile is not available';
  END IF;

  FOR q IN
    SELECT tq.id, tq.points, tak.correct_option
      FROM public.test_questions tq
      JOIN public.test_answer_keys tak ON tak.question_id = tq.id
     WHERE tq.test_id = p_test_id
     ORDER BY tq.sort_order, tq.id
  LOOP
    v_total := v_total + q.points;
    v_answer := -1;
    IF jsonb_typeof(p_answers) = 'object'
       AND (p_answers ->> q.id) ~ '^[0-9]+$' THEN
      v_answer := (p_answers ->> q.id)::INTEGER;
    END IF;
    IF v_answer = q.correct_option THEN
      v_score := v_score + q.points;
    END IF;
  END LOOP;

  IF v_total = 0 THEN
    RAISE EXCEPTION 'This test has no questions';
  END IF;

  v_percentage := ROUND((v_score::NUMERIC * 100) / v_total)::INTEGER;
  v_status := CASE WHEN v_percentage >= COALESCE(v_passing_score, 70) THEN 'Passed' ELSE 'Failed' END;

  INSERT INTO public.test_results (
    test_id, student_id, student_name, student_avatar, test_title,
    subject_code, score, total_score, percentage, status
  ) VALUES (
    p_test_id, v_student_id, v_student_name, v_student_avatar, v_test_title,
    v_subject_code, v_score, v_total, v_percentage, v_status
  ) RETURNING id INTO v_result_id;

  RETURN QUERY SELECT v_result_id, v_score, v_total, v_percentage, v_status;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_mcq_test(TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_mcq_test(TEXT, JSONB) TO authenticated;
