-- Rollback Phase 20 Mushak 6.6 Decoupling

ALTER TABLE treasury_certificates
  DROP CONSTRAINT IF EXISTS treasury_certificates_issued_source;
