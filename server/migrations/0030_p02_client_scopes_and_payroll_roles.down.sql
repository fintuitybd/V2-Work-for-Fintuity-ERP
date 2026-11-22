-- Development/test rollback for Phase 30 (Card 02). Production is forward-only.

DELETE FROM invitations WHERE role = 'PAYROLL_OPERATOR';
UPDATE company_memberships SET role_override = NULL WHERE role_override = 'PAYROLL_OPERATOR';
DELETE FROM company_memberships
 WHERE membership_id IN (SELECT id FROM memberships WHERE role = 'PAYROLL_OPERATOR')
    OR status = 'REVOKED';
DELETE FROM memberships WHERE role = 'PAYROLL_OPERATOR';

ALTER TABLE invitations DROP CONSTRAINT IF EXISTS invitations_role_check;
ALTER TABLE invitations
  ADD CONSTRAINT invitations_role_check CHECK (
    role IN ('OWNER', 'ADMIN', 'CONTROLLER', 'ACCOUNTANT', 'OPERATOR', 'AUDITOR')
  );

ALTER TABLE company_memberships DROP CONSTRAINT IF EXISTS company_memberships_role_override_check;
ALTER TABLE company_memberships
  ADD CONSTRAINT company_memberships_role_override_check CHECK (
    role_override IS NULL OR role_override IN ('OWNER', 'ADMIN', 'CONTROLLER', 'ACCOUNTANT', 'OPERATOR', 'AUDITOR')
  );

ALTER TABLE memberships DROP CONSTRAINT IF EXISTS memberships_role_check;
ALTER TABLE memberships
  ADD CONSTRAINT memberships_role_check CHECK (
    role IN ('OWNER', 'ADMIN', 'CONTROLLER', 'ACCOUNTANT', 'OPERATOR', 'AUDITOR')
  );

DROP INDEX IF EXISTS company_memberships_revoked_by_idx;
DROP INDEX IF EXISTS company_memberships_granted_by_idx;
DROP INDEX IF EXISTS company_memberships_active_lookup_idx;

ALTER TABLE company_memberships DROP CONSTRAINT IF EXISTS company_memberships_status_check;
ALTER TABLE company_memberships
  ADD CONSTRAINT company_memberships_status_check CHECK (status IN ('ACTIVE', 'SUSPENDED'));

ALTER TABLE company_memberships
  DROP COLUMN IF EXISTS revoked_by,
  DROP COLUMN IF EXISTS revoked_at,
  DROP COLUMN IF EXISTS granted_by;

DROP TRIGGER IF EXISTS audit_events_freeze_default_scope ON audit_events;
DROP FUNCTION IF EXISTS freeze_audit_event_default_scope();

DROP TRIGGER IF EXISTS audit_event_scopes_append_only ON audit_event_scopes;
DROP FUNCTION IF EXISTS reject_audit_event_scope_mutation();
DROP TABLE IF EXISTS audit_event_scopes;
