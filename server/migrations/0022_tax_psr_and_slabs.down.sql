ALTER TABLE purchase_document_taxes
  DROP COLUMN IF EXISTS base_rate_bps,
  DROP COLUMN IF EXISTS psr_penalty_applied;

ALTER TABLE parties
  DROP COLUMN IF EXISTS psr_acknowledgment_no,
  DROP COLUMN IF EXISTS psr_assessment_year,
  DROP COLUMN IF EXISTS psr_verified;
