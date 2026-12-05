-- Development/test rollback for migration 0039. Production is forward-only.
-- Do NOT drop fintuity_rls_app because PostgreSQL roles are cluster-global and other databases/tests may hold grants.

DO $$
DECLARE
  tbl record;
BEGIN
  FOR tbl IN
    SELECT c.table_name
      FROM information_schema.columns c
      JOIN information_schema.tables t
        ON t.table_schema = c.table_schema
       AND t.table_name = c.table_name
     WHERE c.table_schema = 'public'
       AND t.table_type = 'BASE TABLE'
       AND c.column_name = 'company_id'
     ORDER BY c.table_name
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON public.%I', tbl.table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_select ON public.%I', tbl.table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_insert ON public.%I', tbl.table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_update ON public.%I', tbl.table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_delete ON public.%I', tbl.table_name);
    EXECUTE format('ALTER TABLE public.%I NO FORCE ROW LEVEL SECURITY', tbl.table_name);
    EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY', tbl.table_name);
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fintuity_rls_app') THEN
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM fintuity_rls_app';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE USAGE, SELECT ON SEQUENCES FROM fintuity_rls_app';
    EXECUTE 'REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM fintuity_rls_app';
    EXECUTE 'REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM fintuity_rls_app';
    EXECUTE 'REVOKE USAGE ON SCHEMA public FROM fintuity_rls_app';
  END IF;
END
$$;
