-- Phase 20: Decouple Mushak 6.6 3-Day Issuance from Monthly Treasury Challan Deposit

ALTER TABLE treasury_certificates
  ALTER COLUMN challan_id DROP NOT NULL;

ALTER TABLE treasury_certificates
  DROP CONSTRAINT IF EXISTS treasury_certificates_issued_source;

ALTER TABLE treasury_certificates
  ADD CONSTRAINT treasury_certificates_issued_source CHECK (
    (direction = 'ISSUED' AND liability_id IS NOT NULL)
    OR (direction = 'RECEIVED')
  );

CREATE OR REPLACE FUNCTION protect_treasury_certificate()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Treasury certificates cannot be deleted; cancel and reissue with a reason';
  END IF;

  IF OLD.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'Cancelled treasury certificates are immutable';
  END IF;

  IF OLD.company_id <> NEW.company_id
    OR OLD.certificate_type <> NEW.certificate_type
    OR OLD.certificate_number <> NEW.certificate_number
    OR OLD.direction <> NEW.direction
    OR OLD.party_id <> NEW.party_id
    OR OLD.original_document_id IS DISTINCT FROM NEW.original_document_id
    OR OLD.payment_id IS DISTINCT FROM NEW.payment_id
    OR OLD.liability_id IS DISTINCT FROM NEW.liability_id
    OR (OLD.challan_id IS NOT NULL AND OLD.challan_id IS DISTINCT FROM NEW.challan_id)
    OR OLD.certificate_date <> NEW.certificate_date
    OR OLD.base_poisha <> NEW.base_poisha
    OR OLD.tax_poisha <> NEW.tax_poisha
    OR OLD.created_by <> NEW.created_by
  THEN
    RAISE EXCEPTION 'Treasury certificate financial and source fields are immutable';
  END IF;

  IF NEW.status = 'CANCELLED' AND (NEW.cancellation_reason IS NULL OR length(btrim(NEW.cancellation_reason)) = 0) THEN
    RAISE EXCEPTION 'Cancelling a treasury certificate requires a reason';
  END IF;

  RETURN NEW;
END;
$$;
