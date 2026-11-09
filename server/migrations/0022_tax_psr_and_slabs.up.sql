-- Phase 22: Income Tax Act 2023 s.136 PSR Verification & s.89 Contractor Slabs

ALTER TABLE parties
  ADD COLUMN IF NOT EXISTS psr_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS psr_assessment_year text NULL,
  ADD COLUMN IF NOT EXISTS psr_acknowledgment_no text NULL;

ALTER TABLE purchase_document_taxes
  ADD COLUMN IF NOT EXISTS psr_penalty_applied boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS base_rate_bps integer NULL;
