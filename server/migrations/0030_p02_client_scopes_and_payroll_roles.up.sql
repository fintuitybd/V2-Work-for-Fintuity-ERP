-- Phase 30 (Card 02): Immutable audit client scopes, revocable explicit company grants, and PAYROLL_OPERATOR role.
-- Additive only: preserves audit_events append-only immutability trigger and all prior financial history.

CREATE TABLE audit_event_scopes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audit_event_id uuid NOT NULL REFERENCES audit_events (id) ON DELETE RESTRICT,
  organisation_id uuid NOT NULL REFERENCES organisations (id) ON DELETE RESTRICT,
  company_id uuid,
  scope_kind text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT audit_event_scopes_kind_check CHECK (scope_kind IN ('COMPANY', 'ORGANISATION')),
  CONSTRAINT audit_event_scopes_company_check CHECK (
    (scope_kind = 'COMPANY' AND company_id IS NOT NULL)
    OR (scope_kind = 'ORGANISATION' AND company_id IS NULL)
  ),
  CONSTRAINT audit_event_scopes_company_fk FOREIGN KEY (organisation_id, company_id)
    REFERENCES companies (organisation_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX audit_event_scopes_event_company_uidx
  ON audit_event_scopes (audit_event_id, company_id)
  WHERE company_id IS NOT NULL;

CREATE UNIQUE INDEX audit_event_scopes_event_org_uidx
  ON audit_event_scopes (audit_event_id)
  WHERE company_id IS NULL;

CREATE INDEX audit_event_scopes_company_event_idx
  ON audit_event_scopes (company_id, audit_event_id)
  WHERE company_id IS NOT NULL;

CREATE INDEX audit_event_scopes_org_event_idx
  ON audit_event_scopes (organisation_id, audit_event_id)
  WHERE scope_kind = 'ORGANISATION';

CREATE INDEX audit_event_scopes_event_idx
  ON audit_event_scopes (audit_event_id);

CREATE FUNCTION reject_audit_event_scope_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_event_scopes is append-only'
    USING ERRCODE = '55000',
          HINT = 'Event client audience scopes cannot be altered or deleted after write.';
END;
$$;

CREATE TRIGGER audit_event_scopes_append_only
  BEFORE UPDATE OR DELETE ON audit_event_scopes
  FOR EACH ROW EXECUTE FUNCTION reject_audit_event_scope_mutation();

-- Backfill existing audit_events deterministically:
-- 1. Rows with an explicit company_id are frozen to that COMPANY scope.
-- 2. Legacy rows with company_id IS NULL are frozen to ORGANISATION scope only (restricted from company views).
INSERT INTO audit_event_scopes (audit_event_id, organisation_id, company_id, scope_kind, created_at)
SELECT id, organisation_id, company_id, 'COMPANY', created_at
  FROM audit_events
 WHERE organisation_id IS NOT NULL
   AND company_id IS NOT NULL
ON CONFLICT (audit_event_id, company_id) WHERE company_id IS NOT NULL DO NOTHING;

INSERT INTO audit_event_scopes (audit_event_id, organisation_id, company_id, scope_kind, created_at)
SELECT id, organisation_id, NULL, 'ORGANISATION', created_at
  FROM audit_events
 WHERE organisation_id IS NOT NULL
   AND company_id IS NULL
ON CONFLICT (audit_event_id) WHERE company_id IS NULL DO NOTHING;

CREATE FUNCTION freeze_audit_event_default_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.organisation_id IS NOT NULL THEN
    IF NEW.company_id IS NOT NULL THEN
      INSERT INTO audit_event_scopes (audit_event_id, organisation_id, company_id, scope_kind)
      VALUES (NEW.id, NEW.organisation_id, NEW.company_id, 'COMPANY')
      ON CONFLICT (audit_event_id, company_id) WHERE company_id IS NOT NULL DO NOTHING;
    ELSE
      INSERT INTO audit_event_scopes (audit_event_id, organisation_id, company_id, scope_kind)
      VALUES (NEW.id, NEW.organisation_id, NULL, 'ORGANISATION')
      ON CONFLICT (audit_event_id) WHERE company_id IS NULL DO NOTHING;
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER audit_events_freeze_default_scope
  AFTER INSERT ON audit_events
  FOR EACH ROW EXECUTE FUNCTION freeze_audit_event_default_scope();

-- Extend company_memberships for non-destructive auditable per-client grant & revocation.
ALTER TABLE company_memberships
  ADD COLUMN granted_by uuid REFERENCES users (id) ON DELETE RESTRICT,
  ADD COLUMN revoked_at timestamptz,
  ADD COLUMN revoked_by uuid REFERENCES users (id) ON DELETE RESTRICT;

ALTER TABLE company_memberships DROP CONSTRAINT IF EXISTS company_memberships_status_check;
ALTER TABLE company_memberships
  ADD CONSTRAINT company_memberships_status_check CHECK (status IN ('ACTIVE', 'SUSPENDED', 'REVOKED'));

CREATE INDEX company_memberships_active_lookup_idx
  ON company_memberships (membership_id, company_id)
  WHERE status = 'ACTIVE';

CREATE INDEX company_memberships_granted_by_idx
  ON company_memberships (granted_by)
  WHERE granted_by IS NOT NULL;

CREATE INDEX company_memberships_revoked_by_idx
  ON company_memberships (revoked_by)
  WHERE revoked_by IS NOT NULL;

-- Expand role constraints to allow PAYROLL_OPERATOR alongside existing roles.
ALTER TABLE memberships DROP CONSTRAINT IF EXISTS memberships_role_check;
ALTER TABLE memberships
  ADD CONSTRAINT memberships_role_check CHECK (
    role IN ('OWNER', 'ADMIN', 'CONTROLLER', 'ACCOUNTANT', 'PAYROLL_OPERATOR', 'OPERATOR', 'AUDITOR')
  );

ALTER TABLE company_memberships DROP CONSTRAINT IF EXISTS company_memberships_role_override_check;
ALTER TABLE company_memberships
  ADD CONSTRAINT company_memberships_role_override_check CHECK (
    role_override IS NULL
    OR role_override IN ('OWNER', 'ADMIN', 'CONTROLLER', 'ACCOUNTANT', 'PAYROLL_OPERATOR', 'OPERATOR', 'AUDITOR')
  );

ALTER TABLE invitations DROP CONSTRAINT IF EXISTS invitations_role_check;
ALTER TABLE invitations
  ADD CONSTRAINT invitations_role_check CHECK (
    role IN ('OWNER', 'ADMIN', 'CONTROLLER', 'ACCOUNTANT', 'PAYROLL_OPERATOR', 'OPERATOR', 'AUDITOR')
  );
