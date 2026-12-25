-- Multiple-select (MSQ) tests with per-test configurable option scoring.
-- Run after 20261206_admin_tests.sql.

ALTER TABLE public.tests
  ADD COLUMN IF NOT EXISTS question_mode TEXT NOT NULL DEFAULT 'MSQ' CHECK (question_mode IN ('MCQ', 'MSQ')),
  ADD COLUMN IF NOT EXISTS marking_scheme JSONB NOT NULL DEFAULT '{"correct_selected":2,"wrong_selected":-2,"correct_crossed":-2,"wrong_crossed":1,"correct_unmarked":-1,"wrong_unmarked":0}'::jsonb;

ALTER TABLE public.test_answer_keys
  ADD COLUMN IF NOT EXISTS correct_options JSONB NOT NULL DEFAULT '[]'::jsonb;

UPDATE public.test_answer_keys
   SET correct_options = jsonb_build_array(correct_option)
 WHERE correct_options = '[]'::jsonb;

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
  v_scheme JSONB;
  v_score INTEGER := 0;
  v_total INTEGER := 0;
  v_percentage INTEGER;
  v_status TEXT;
  v_result_id UUID;
  q RECORD;
  v_option_index INTEGER;
  v_state TEXT;
  v_is_correct BOOLEAN;
  v_delta INTEGER;
  v_best INTEGER;
BEGIN
  IF v_student_id IS NULL THEN
    RAISE EXCEPTION 'Sign in before submitting a test';
  END IF;

  SELECT t.title, COALESCE(c.code, ''), t.passing_score, t.marking_scheme
    INTO v_test_title, v_subject_code, v_passing_score, v_scheme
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
    SELECT tq.id, tq.options, tak.correct_options
      FROM public.test_questions tq
      JOIN public.test_answer_keys tak ON tak.question_id = tq.id
     WHERE tq.test_id = p_test_id
     ORDER BY tq.sort_order, tq.id
  LOOP
    IF jsonb_typeof(q.options) <> 'array' OR jsonb_typeof(q.correct_options) <> 'array'
       OR jsonb_array_length(q.correct_options) = 0 THEN
      RAISE EXCEPTION 'A test question is missing valid options or correct answers';
    END IF;

    FOR v_option_index IN 0..jsonb_array_length(q.options) - 1 LOOP
      v_is_correct := q.correct_options @> jsonb_build_array(v_option_index);
      v_state := COALESCE(p_answers -> q.id ->> v_option_index, 'blank');
      IF v_state NOT IN ('tick', 'cross', 'blank') THEN v_state := 'blank'; END IF;

      IF v_is_correct THEN
        v_best := GREATEST(
          COALESCE((v_scheme->>'correct_selected')::INTEGER, 2),
          COALESCE((v_scheme->>'correct_crossed')::INTEGER, -2),
          COALESCE((v_scheme->>'correct_unmarked')::INTEGER, -1)
        );
        v_delta := CASE v_state
          WHEN 'tick' THEN COALESCE((v_scheme->>'correct_selected')::INTEGER, 2)
          WHEN 'cross' THEN COALESCE((v_scheme->>'correct_crossed')::INTEGER, -2)
          ELSE COALESCE((v_scheme->>'correct_unmarked')::INTEGER, -1)
        END;
      ELSE
        v_best := GREATEST(
          COALESCE((v_scheme->>'wrong_selected')::INTEGER, -2),
          COALESCE((v_scheme->>'wrong_crossed')::INTEGER, 1),
          COALESCE((v_scheme->>'wrong_unmarked')::INTEGER, 0)
        );
        v_delta := CASE v_state
          WHEN 'tick' THEN COALESCE((v_scheme->>'wrong_selected')::INTEGER, -2)
          WHEN 'cross' THEN COALESCE((v_scheme->>'wrong_crossed')::INTEGER, 1)
          ELSE COALESCE((v_scheme->>'wrong_unmarked')::INTEGER, 0)
        END;
      END IF;
      v_score := v_score + v_delta;
      v_total := v_total + v_best;
    END LOOP;
  END LOOP;

  IF v_total <= 0 THEN RAISE EXCEPTION 'This marking scheme has no positive maximum score'; END IF;
  v_percentage := GREATEST(0, LEAST(100, ROUND((v_score::NUMERIC * 100) / v_total)::INTEGER));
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

NOTIFY pgrst, 'reload schema';
