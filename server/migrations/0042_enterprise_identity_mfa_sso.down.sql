DROP TABLE scim_group_members, scim_groups, identity_challenges, user_passkeys, user_mfa;
ALTER TABLE memberships DROP COLUMN sso_subject, DROP COLUMN sso_issuer, DROP COLUMN scim_managed;
ALTER TABLE sessions DROP COLUMN mfa_verified;
ALTER TABLE organisations DROP COLUMN mfa_required;
