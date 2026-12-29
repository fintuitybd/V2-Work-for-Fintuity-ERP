-- Role definitions are immutable. Reassignment changes only an existing company grant.
CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  preset text NOT NULL CHECK (preset IN ('CONTROLLER','ACCOUNTANT','PAYROLL_OPERATOR','OPERATOR','AUDITOR')),
  allowed_branch_ids uuid[] CHECK (cardinality(allowed_branch_ids) > 0),
  allowed_cost_center_ids uuid[] CHECK (cardinality(allowed_cost_center_ids) > 0),
  max_approval_amount_minor bigint CHECK (max_approval_amount_minor >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, id)
);
CREATE UNIQUE INDEX roles_name_idx ON roles(company_id, lower(name));

CREATE TABLE role_permissions (
  company_id uuid NOT NULL,
  role_id uuid NOT NULL,
  permission text NOT NULL CHECK (permission <> 'MANAGE_USERS_AND_ORG'),
  granted boolean NOT NULL,
  PRIMARY KEY (company_id, role_id, permission),
  FOREIGN KEY (company_id, role_id) REFERENCES roles(company_id, id) ON DELETE CASCADE
);

ALTER TABLE company_memberships ADD COLUMN custom_role_id uuid;
ALTER TABLE company_memberships ADD CONSTRAINT company_memberships_custom_role_fk
  FOREIGN KEY (company_id, custom_role_id) REFERENCES roles(company_id, id) NOT VALID;
ALTER TABLE company_memberships VALIDATE CONSTRAINT company_memberships_custom_role_fk;

ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON roles
  USING (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid);
CREATE POLICY tenant_isolation_policy ON role_permissions
  USING (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fintuity_rls_app') THEN
    GRANT SELECT, INSERT ON roles, role_permissions TO fintuity_rls_app;
  END IF;
END $$;
