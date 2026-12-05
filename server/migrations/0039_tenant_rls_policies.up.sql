-- Phase 01 (Task 1): Enforce PostgreSQL FORCE ROW LEVEL SECURITY across all company_id-scoped tables
-- and provision the non-superuser NOBYPASSRLS application role for local/CI superuser pools.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fintuity_rls_app') THEN
    BEGIN
      CREATE ROLE fintuity_rls_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
    EXCEPTION
      WHEN duplicate_object OR unique_violation THEN
        NULL;
    END;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO fintuity_rls_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO fintuity_rls_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO fintuity_rls_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO fintuity_rls_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO fintuity_rls_app;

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
       -- Pre-tenant RBAC/identity lookup tables are queried before company/tenant context is bound
       -- (alongside users, memberships, sessions, invitations, and companies).
       AND c.table_name NOT IN ('company_memberships', 'invitation_companies')
     ORDER BY c.table_name
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl.table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tbl.table_name);

    IF tbl.table_name IN ('bd_gazetted_holidays', 'payroll_tax_rule_versions') THEN
      EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON public.%I', tbl.table_name);
      EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_select ON public.%I', tbl.table_name);
      EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_insert ON public.%I', tbl.table_name);
      EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_update ON public.%I', tbl.table_name);
      EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_delete ON public.%I', tbl.table_name);

      EXECUTE format(
        'CREATE POLICY tenant_isolation_select ON public.%I FOR SELECT USING ((company_id IS NULL AND nullif(current_setting(''app.current_company_id'', true), '''') IS NOT NULL) OR company_id = nullif(current_setting(''app.current_company_id'', true), '''')::uuid)',
        tbl.table_name
      );
      EXECUTE format(
        'CREATE POLICY tenant_isolation_insert ON public.%I FOR INSERT WITH CHECK (company_id = nullif(current_setting(''app.current_company_id'', true), '''')::uuid)',
        tbl.table_name
      );
      EXECUTE format(
        'CREATE POLICY tenant_isolation_update ON public.%I FOR UPDATE USING (company_id = nullif(current_setting(''app.current_company_id'', true), '''')::uuid) WITH CHECK (company_id = nullif(current_setting(''app.current_company_id'', true), '''')::uuid)',
        tbl.table_name
      );
      EXECUTE format(
        'CREATE POLICY tenant_isolation_delete ON public.%I FOR DELETE USING (company_id = nullif(current_setting(''app.current_company_id'', true), '''')::uuid)',
        tbl.table_name
      );
    ELSIF tbl.table_name IN ('audit_events', 'audit_event_scopes') THEN
      EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON public.%I', tbl.table_name);
      EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_select ON public.%I', tbl.table_name);
      EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_insert ON public.%I', tbl.table_name);
      EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_update ON public.%I', tbl.table_name);
      EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_delete ON public.%I', tbl.table_name);

      EXECUTE format(
        'CREATE POLICY tenant_isolation_select ON public.%I FOR SELECT USING (
           (
             nullif(current_setting(''app.current_company_id'', true), '''') IS NOT NULL
             AND (
               company_id = nullif(current_setting(''app.current_company_id'', true), '''')::uuid
               OR (company_id IS NULL AND organisation_id = nullif(current_setting(''app.current_organisation_id'', true), '''')::uuid)
             )
           )
           OR (
             nullif(current_setting(''app.current_company_id'', true), '''') IS NULL
             AND nullif(current_setting(''app.current_organisation_id'', true), '''') IS NOT NULL
             AND organisation_id = nullif(current_setting(''app.current_organisation_id'', true), '''')::uuid
           )
         )',
        tbl.table_name
      );
      EXECUTE format(
        'CREATE POLICY tenant_isolation_insert ON public.%I FOR INSERT WITH CHECK (
           CASE
             WHEN nullif(current_setting(''app.current_company_id'', true), '''') IS NOT NULL THEN
               company_id = nullif(current_setting(''app.current_company_id'', true), '''')::uuid
               OR (company_id IS NULL AND organisation_id = nullif(current_setting(''app.current_organisation_id'', true), '''')::uuid)
             WHEN nullif(current_setting(''app.current_organisation_id'', true), '''') IS NOT NULL THEN
               organisation_id = nullif(current_setting(''app.current_organisation_id'', true), '''')::uuid
             ELSE
               company_id IS NULL
           END
         )',
        tbl.table_name
      );
      EXECUTE format(
        'CREATE POLICY tenant_isolation_update ON public.%I FOR UPDATE USING (company_id = nullif(current_setting(''app.current_company_id'', true), '''')::uuid) WITH CHECK (company_id = nullif(current_setting(''app.current_company_id'', true), '''')::uuid)',
        tbl.table_name
      );
      EXECUTE format(
        'CREATE POLICY tenant_isolation_delete ON public.%I FOR DELETE USING (company_id = nullif(current_setting(''app.current_company_id'', true), '''')::uuid)',
        tbl.table_name
      );
    ELSE
      EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON public.%I', tbl.table_name);
      EXECUTE format(
        'CREATE POLICY tenant_isolation_policy ON public.%I FOR ALL USING (company_id = nullif(current_setting(''app.current_company_id'', true), '''')::uuid) WITH CHECK (company_id = nullif(current_setting(''app.current_company_id'', true), '''')::uuid)',
        tbl.table_name
      );
    END IF;
  END LOOP;
END
$$;
