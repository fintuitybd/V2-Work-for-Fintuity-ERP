-- User credentials and pre-authentication state are global, like sessions and memberships.
ALTER TABLE organisations ADD COLUMN mfa_required boolean NOT NULL DEFAULT false;
ALTER TABLE sessions ADD COLUMN mfa_verified boolean NOT NULL DEFAULT false;
ALTER TABLE memberships ADD COLUMN scim_managed boolean NOT NULL DEFAULT false,
 ADD COLUMN sso_issuer text, ADD COLUMN sso_subject text,
 ADD CONSTRAINT sso_identity_unique UNIQUE(organisation_id,sso_issuer,sso_subject);

CREATE TABLE user_mfa (
 user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
 totp_ciphertext text,
 last_step bigint,
 recovery_hashes text[] NOT NULL DEFAULT '{}'
);
CREATE TABLE user_passkeys (
 credential_id text PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 public_key bytea NOT NULL,
 counter bigint NOT NULL CHECK(counter >= 0)
);
CREATE INDEX user_passkeys_user_idx ON user_passkeys(user_id);
CREATE TABLE identity_challenges (
 token_hash text PRIMARY KEY,
 user_id uuid REFERENCES users ON DELETE CASCADE,
 session_id uuid REFERENCES sessions ON DELETE CASCADE,
 purpose text NOT NULL CHECK (purpose IN ('login','enroll','register','sso')),
 data jsonb NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT now() + interval '5 minutes'
);
CREATE INDEX identity_challenges_expiry_idx ON identity_challenges(expires_at);
CREATE INDEX identity_challenges_user_idx ON identity_challenges(user_id);

CREATE TABLE scim_groups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organisation_id uuid NOT NULL REFERENCES organisations,
 display_name text NOT NULL,
 UNIQUE(organisation_id,id),
 UNIQUE(organisation_id,display_name)
);
CREATE TABLE scim_group_members (
 organisation_id uuid NOT NULL,
 group_id uuid NOT NULL,
 membership_id uuid NOT NULL,
 PRIMARY KEY (group_id,membership_id),
 FOREIGN KEY (organisation_id,group_id) REFERENCES scim_groups(organisation_id,id) ON DELETE CASCADE,
 FOREIGN KEY (organisation_id,membership_id) REFERENCES memberships(organisation_id,id) ON DELETE CASCADE
);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['scim_groups','scim_group_members'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY tenant_isolation_policy ON %I USING
    (organisation_id = nullif(current_setting(''app.current_organisation_id'',true), '''')::uuid)', t);
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO fintuity_rls_app', t);
 END LOOP;
END $$;
