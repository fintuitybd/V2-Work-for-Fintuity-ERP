-- Never silently broaden access by reverting scoped users to their original presets.
DO $$
BEGIN
  IF EXISTS (SELECT FROM company_memberships WHERE custom_role_id IS NOT NULL AND status = 'ACTIVE') THEN
    RAISE EXCEPTION 'Reassign active custom roles before reverting 0043';
  END IF;
END $$;
ALTER TABLE company_memberships DROP COLUMN custom_role_id;
DROP TABLE role_permissions;
DROP TABLE roles;
