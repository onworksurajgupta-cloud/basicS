-- Let the administrator choose any course category or level.
ALTER TABLE public.courses
  DROP CONSTRAINT IF EXISTS courses_level_check;

-- New student accounts receive the general student title. Course type is
-- deliberately separate from account role.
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
    'Student',
    'ST-' || TO_CHAR(NOW(), 'YYYY') || '-' || UPPER(LEFT(REPLACE(NEW.id::TEXT, '-', ''), 4))
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;
