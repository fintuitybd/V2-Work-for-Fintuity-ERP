DROP TRIGGER IF EXISTS trg_journals_refresh_period_balances ON journals;
DROP FUNCTION IF EXISTS refresh_account_period_balances_on_post();
DROP TABLE IF EXISTS account_period_balances;
