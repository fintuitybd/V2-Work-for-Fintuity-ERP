-- Phase 01 (Task 2): Trigger-maintained account_period_balances cubes with FORCE RLS and idempotent backfill

CREATE TABLE account_period_balances (
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  period_id uuid NOT NULL,
  account_id uuid NOT NULL,
  book_type text NOT NULL DEFAULT 'STATUTORY_BD',
  branch_id uuid,
  branch_key uuid NOT NULL,
  debit_poisha bigint NOT NULL DEFAULT 0 CHECK (debit_poisha >= 0),
  credit_poisha bigint NOT NULL DEFAULT 0 CHECK (credit_poisha >= 0),
  line_count bigint NOT NULL DEFAULT 0 CHECK (line_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, period_id, account_id, book_type, branch_key),
  CONSTRAINT account_period_balances_period_fk FOREIGN KEY (company_id, period_id)
    REFERENCES periods (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT account_period_balances_account_fk FOREIGN KEY (company_id, account_id)
    REFERENCES accounts (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT account_period_balances_branch_fk FOREIGN KEY (company_id, branch_id)
    REFERENCES branches (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT account_period_balances_branch_key_check CHECK (
    branch_key = COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid)
  ),
  CONSTRAINT account_period_balances_book_type_check CHECK (
    book_type IN ('STATUTORY_BD', 'IFRS_GROUP_ADJ', 'TAX_COMPUTATION', 'MANAGEMENT_MIS')
  )
);

CREATE INDEX account_period_balances_company_period_idx
  ON account_period_balances (company_id, period_id, branch_id);

CREATE INDEX account_period_balances_company_account_idx
  ON account_period_balances (company_id, account_id, period_id);

ALTER TABLE account_period_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_period_balances FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_policy ON account_period_balances
  FOR ALL
  USING (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fintuity_rls_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON account_period_balances TO fintuity_rls_app;
  END IF;
END
$$;

-- Idempotent backfill of all already-posted and reversed journals.
INSERT INTO account_period_balances (
  company_id,
  period_id,
  account_id,
  book_type,
  branch_id,
  branch_key,
  debit_poisha,
  credit_poisha,
  line_count,
  updated_at
)
SELECT j.company_id,
       j.period_id,
       l.account_id,
       j.book_type,
       j.branch_id,
       COALESCE(j.branch_id, '00000000-0000-0000-0000-000000000000'::uuid) AS branch_key,
       COALESCE(SUM(l.debit_poisha), 0)::bigint AS debit_poisha,
       COALESCE(SUM(l.credit_poisha), 0)::bigint AS credit_poisha,
       COUNT(*)::bigint AS line_count,
       now()
  FROM journals j
  JOIN journal_lines l
    ON l.company_id = j.company_id
   AND l.journal_id = j.id
 WHERE j.status IN ('POSTED', 'REVERSED')
 GROUP BY j.company_id, j.period_id, l.account_id, j.book_type, j.branch_id
ON CONFLICT (company_id, period_id, account_id, book_type, branch_key)
DO UPDATE SET
  debit_poisha = EXCLUDED.debit_poisha,
  credit_poisha = EXCLUDED.credit_poisha,
  line_count = EXCLUDED.line_count,
  updated_at = now();

-- Atomic trigger maintaining cubes on initial posting transition only.
-- POSTED -> REVERSED adds no delta because the original remains counted while the linked reversal
-- adds its offsetting lines when that reversal journal transitions to POSTED.
CREATE OR REPLACE FUNCTION refresh_account_period_balances_on_post()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_branch_key uuid;
BEGIN
  IF OLD.status NOT IN ('POSTED', 'REVERSED') AND NEW.status IN ('POSTED', 'REVERSED') THEN
    v_branch_key := COALESCE(NEW.branch_id, '00000000-0000-0000-0000-000000000000'::uuid);

    INSERT INTO account_period_balances (
      company_id,
      period_id,
      account_id,
      book_type,
      branch_id,
      branch_key,
      debit_poisha,
      credit_poisha,
      line_count,
      updated_at
    )
    SELECT NEW.company_id,
           NEW.period_id,
           l.account_id,
           NEW.book_type,
           NEW.branch_id,
           v_branch_key,
           SUM(l.debit_poisha)::bigint,
           SUM(l.credit_poisha)::bigint,
           COUNT(*)::bigint,
           now()
      FROM journal_lines l
     WHERE l.company_id = NEW.company_id
       AND l.journal_id = NEW.id
     GROUP BY l.account_id
     ORDER BY l.account_id ASC
    ON CONFLICT (company_id, period_id, account_id, book_type, branch_key)
    DO UPDATE SET
      debit_poisha = account_period_balances.debit_poisha + EXCLUDED.debit_poisha,
      credit_poisha = account_period_balances.credit_poisha + EXCLUDED.credit_poisha,
      line_count = account_period_balances.line_count + EXCLUDED.line_count,
      updated_at = now();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_journals_refresh_period_balances ON journals;
CREATE TRIGGER trg_journals_refresh_period_balances
  AFTER UPDATE OF status ON journals
  FOR EACH ROW
  EXECUTE FUNCTION refresh_account_period_balances_on_post();
