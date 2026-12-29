CREATE TABLE api_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id),
  user_id uuid NOT NULL REFERENCES users(id),
  kind text NOT NULL CHECK (kind IN ('api_key','oauth_client')),
  secret_hash text NOT NULL CHECK (length(secret_hash)=64),
  scopes text[] NOT NULL CHECK (cardinality(scopes)>0 AND scopes <@ ARRAY['sales:read','journals:write']),
  rate_limit integer NOT NULL CHECK (rate_limit BETWEEN 1 AND 120),
  window_start timestamptz NOT NULL DEFAULT now(),
  requests integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  UNIQUE(company_id,id)
);

CREATE TABLE oauth_access_tokens (
  company_id uuid NOT NULL,
  credential_id uuid NOT NULL,
  token_hash text NOT NULL CHECK (length(token_hash)=64),
  scopes text[] NOT NULL CHECK (cardinality(scopes)>0 AND scopes <@ ARRAY['sales:read','journals:write']),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '1 hour',
  PRIMARY KEY(company_id,credential_id,token_hash),
  FOREIGN KEY(company_id,credential_id) REFERENCES api_credentials(company_id,id)
);
CREATE INDEX oauth_expiry_idx ON oauth_access_tokens(company_id,expires_at);

CREATE TABLE webhook_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id),
  user_id uuid NOT NULL REFERENCES users(id),
  endpoint text NOT NULL,
  events text[] NOT NULL CHECK (cardinality(events)>0 AND events <@ ARRAY['invoice.posted','payment.received','journal.posted','period.closed']),
  queue_schema text NOT NULL CHECK (queue_schema ~ '^[a-z_][a-z0-9_]{0,62}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE UNIQUE INDEX webhook_active_endpoint ON webhook_subscriptions(company_id,endpoint) WHERE revoked_at IS NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['api_credentials','oauth_access_tokens','webhook_subscriptions'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation_policy ON %I USING (company_id = nullif(current_setting(''app.current_company_id'', true), '''')::uuid)', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fintuity_rls_app') THEN
    REVOKE ALL ON api_credentials, oauth_access_tokens, webhook_subscriptions FROM fintuity_rls_app;
    GRANT SELECT, INSERT ON api_credentials, oauth_access_tokens, webhook_subscriptions TO fintuity_rls_app;
    GRANT UPDATE (revoked_at, window_start, requests) ON api_credentials TO fintuity_rls_app;
    GRANT UPDATE (revoked_at) ON webhook_subscriptions TO fintuity_rls_app;
    GRANT DELETE ON oauth_access_tokens TO fintuity_rls_app;
  END IF;
END $$;
