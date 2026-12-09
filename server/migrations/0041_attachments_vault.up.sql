-- Phase 01 (Task 4): Encrypted document & evidence vault with per-tenant SHA-256 deduplication and FORCE RLS

CREATE TABLE attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  organisation_id uuid NOT NULL REFERENCES organisations (id) ON DELETE RESTRICT,
  file_name text NOT NULL CHECK (length(trim(file_name)) > 0 AND length(file_name) <= 255),
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf', 'image/png', 'image/jpeg', 'text/csv', 'application/xml', 'text/xml')),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 15728640),
  sha256_hex text NOT NULL CHECK (sha256_hex ~ '^[0-9a-f]{64}$'),
  storage_backend text NOT NULL CHECK (storage_backend IN ('local', 's3')),
  storage_key text NOT NULL CHECK (length(trim(storage_key)) > 0),
  encryption_algorithm text NOT NULL DEFAULT 'AES-256-GCM',
  encryption_iv text,
  encryption_auth_tag text,
  uploaded_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT attachments_company_id_unique UNIQUE (company_id, id),
  CONSTRAINT attachments_company_sha256_unique UNIQUE (company_id, sha256_hex),
  CONSTRAINT attachments_org_company_fk FOREIGN KEY (organisation_id, company_id)
    REFERENCES companies (organisation_id, id) ON DELETE RESTRICT
);

CREATE INDEX attachments_company_created_idx ON attachments (company_id, created_at DESC);

CREATE TABLE attachment_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  attachment_id uuid NOT NULL,
  entity_type text NOT NULL CHECK (entity_type IN ('journal', 'sales_document', 'purchase_document', 'bank_statement_line', 'fixed_asset')),
  entity_id uuid NOT NULL,
  linked_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT attachment_links_attachment_fk FOREIGN KEY (company_id, attachment_id)
    REFERENCES attachments (company_id, id) ON DELETE CASCADE,
  CONSTRAINT attachment_links_unique UNIQUE (company_id, attachment_id, entity_type, entity_id)
);

CREATE INDEX attachment_links_entity_idx ON attachment_links (company_id, entity_type, entity_id, created_at DESC);

ALTER TABLE attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE attachments FORCE ROW LEVEL SECURITY;

ALTER TABLE attachment_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE attachment_links FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_policy ON attachments
  FOR ALL
  USING (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid);

CREATE POLICY tenant_isolation_policy ON attachment_links
  FOR ALL
  USING (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fintuity_rls_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON attachments, attachment_links TO fintuity_rls_app;
  END IF;
END
$$;
