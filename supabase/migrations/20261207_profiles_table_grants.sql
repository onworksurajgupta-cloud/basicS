-- Allow the authenticated PostgREST role to reach profiles.
-- Row-level policies in 20261205_auth_catalog_enrollments.sql still limit
-- each student to their own profile and reserve admin access for is_admin().
GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.courses TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.study_materials TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.enrollments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.modules TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.units TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.lectures TO authenticated;
GRANT SELECT ON TABLE public.test_results TO authenticated;
