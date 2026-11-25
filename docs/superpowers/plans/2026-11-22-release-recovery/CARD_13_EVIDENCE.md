# Card 13 · Operational, Recovery & Governance Evidence Pack

- **Base Commit SHA:** `cf9bee14fd3aaa10f644ba9c0273028db8d0adf7` (`release-recovery/2026-11-22`)
- **Card 13 Status:** `PARTIAL` (local staging, recovery, tenant-exit, load-profile, and governance alignment verified; external cloud HTTPS staging, GitHub CI `postgres:16.15-alpine`, container image scan, live SMTP/alerts, upstream Cards 08–12 `PASS` reconciliation, and human/legal/tax sign-offs remain open)
- **Runtime:** Windows, Node `v24.7.0`, npm `11.5.1`, PostgreSQL `17.11` (`127.0.0.1:5433`, client `pg_dump`/`pg_restore` major `17` matching server)
- **Built Artifact & Lockfile Provenance (`VITE_PUBLIC_SITE_URL=https://staging.fintuity.test`):**
  - `package-lock.json` SHA-256: `b774ffec5490d0edb9f3f111fbd4a566bcc0d01675f71780b3fe67b843d5cb8a`
  - `dist/index.html` SHA-256: `a6720039e2c2bbc66fa803beb1b73ba0f92f0d7e88a54d12c7e21267ac0623b6` (`149` assets in `dist/assets/`, `122` JS/CSS chunks within budget, zero `http://localhost` canonical/OG URLs)
  - `server/dist/index.js` SHA-256: `5eedf9dc02a22f32d41a6ee374315020d23a311da19b486336495917147cc549`

---

## 1. Review-06 15-Command Gate Results (on `cf9bee1` + Card 13 edits)

| #   | Gate / Script                                                             | Exit |     Seconds | Observed Outcome & Scope                                                                                                                                                                                                                                                                                                                                              |
| --- | ------------------------------------------------------------------------- | ---: | ----------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `npm run check:secrets`                                                   |    0 |        2.68 | `PASS no high-confidence secrets in tracked files.`                                                                                                                                                                                                                                                                                                                   |
| 2   | `npm run typecheck`                                                       |    0 |      103.98 | `typecheck:app` (`tsc --noEmit && tsc -p tsconfig.test.json --noEmit`) + `typecheck:server` (`tsc --noEmit`) passed with 0 errors.                                                                                                                                                                                                                                    |
| 3   | `npm run lint`                                                            |    0 |       35.32 | `eslint .` passed with 0 errors, 0 warnings across repository including Card 13 scripts/services/tests.                                                                                                                                                                                                                                                               |
| 4   | `npm run format:check`                                                    |    1 |       14.08 | 25 warnings solely on 8 untracked baseline review/instruction files (`GEMINI.md`, `docs/reviews/69b20bf/*.md`), `EXECUTION_LOG.md`, and 16 upstream `cf9bee1` server files. Card 13's 16 modified/created paths pass `prettier --check` (`EXIT=0`).                                                                                                                   |
| 5   | `npm test`                                                                |    1 |       22.95 | `40/41` files passed, `266/268` tests passed, `0` skipped. 2 pre-existing upstream `cf9bee1` failures in `server/tests/unit/statutoryTaxP0.test.ts` (L440 `fa.acquisition_date <= $3::date` vs `fixed_asset_balance_at`, L722 `verifyCompanyJournalHashChain` mock shape). All Card 13 tests (`config.test.ts` 6/6, `marketing-governance.test.ts` 2/2) passed.       |
| 6   | `npm --workspace @ledgervault/server run test -- --fileParallelism=false` |    1 |      263.03 | `39/41` files passed, `328/331` tests passed, `0` skipped on disposable PG 17.11 DBs. 3 pre-existing upstream `cf9bee1` failures: `tests/integration/ledger.test.ts:1810` (`tax_wdw_poisha` typo in Card 09 1,001-asset test) and the 2 `statutoryTaxP0.test.ts` assertions. `tests/integration/tenantExit.test.ts` (1/1) & `tests/unit/config.test.ts` (6/6) passed. |
| 7   | `npm run migrate` (clean disposable `lv_c13_migcheck_*`)                  |    0 | 3.22 / 0.66 | Initial run: `Applied 36 migration(s); 0 already recorded.` Idempotent rerun: `Applied 0 migration(s); 36 already recorded.`                                                                                                                                                                                                                                          |
| 8   | `npm run migrate:status` (same disposable DB, then dropped)               |    0 |        0.69 | `36/36 APPLIED`; all 36 `schema_migrations` checksums verified.                                                                                                                                                                                                                                                                                                       |
| 9   | `npm run selfcheck`                                                       |    0 |        4.54 | `ALL CHECKS PASSED` (25/25 golden tax vectors, 6 subledger control proofs, 4 import pipelines, 230 KB 9-tab audit pack).                                                                                                                                                                                                                                              |
| 10  | `npm run selfcheck:render`                                                |    0 |        2.59 | `4/4` PASS (`sign-in entry`, `protected app entry`, `marketing landing`, `authenticated shell`).                                                                                                                                                                                                                                                                      |
| 11  | `npm run drill:backup-restore`                                            |    0 |       14.72 | PG `17.11` matching `pg_dump`/`pg_restore`: `36` migrations, `100` tables, `756,637`-byte custom dump, sentinel & exact row counts restored, disposable DBs dropped.                                                                                                                                                                                                  |
| 12  | `VITE_PUBLIC_SITE_URL=https://staging.fintuity.test npm run build`        |    0 |         ~70 | Compiled cleanly with zero `localhost` canonical/OG URL warnings.                                                                                                                                                                                                                                                                                                     |
| 13  | `npm run check:bundle`                                                    |    0 |          ~2 | `Bundle budgets met for 122 chunk(s).`                                                                                                                                                                                                                                                                                                                                |
| 14  | `npm run check:built-security`                                            |    0 |          ~2 | `Built security metadata verified (13 checks).`                                                                                                                                                                                                                                                                                                                       |
| 15  | `npm run build:server`                                                    |    0 |          ~5 | `tsc -p tsconfig.build.json` succeeded.                                                                                                                                                                                                                                                                                                                               |

**Additional Security & UI Checks:**

- `npm audit --omit=dev`: `2 moderate` (`glob`, `minimatch`); `0 high`, `0 critical` (`npm audit --omit=dev --audit-level=high` exits `0`).
- `.agent/skills/impeccable/scripts/impeccable.cmd detect --json src/marketing/pages/SecurityPage.tsx src/marketing/pages/LegalPage.tsx`: `[]` (`EXIT=0`).
- `git diff --check`: `EXIT=0`.

---

## 2. Populated Upgrade Rehearsal (`0028 -> 0036`)

Executed via `npm run drill:staging-recovery` (`22.99s` total, `EXIT=0`) on disposable database `lv_c13_upg_*`:

- Applied `0001..0028_fix_schema_triggers_constraints_and_views` cleanly (`28` migrations).
- Seeded multi-role synthetic firm (`OWNER`, `ACCOUNTANT`), company (`Upgrade Co Alpha`), `HQ` branch, `2026-01` period, posted journal (`5,000,000` poisha Debit `1050` / Credit `3000`), segregated `LOCKED` `bank_reconciliations` row, and `POSTED` `sales_documents` invoice (`100,000` poisha).
- Ran `server/src/migrations/cli.ts up` -> `Applied 8 migration(s); 28 already recorded.` (`28 -> 36`).
- Ran `cli.ts up` again -> `Applied 0 migration(s); 36 already recorded.`
- Ran `cli.ts status` -> `36/36` lines verified.
- Reconciled post-upgrade signed integer-poisha trial balance totals and active company grants against pre-upgrade snapshot: **exact match (`0` drift)**.

---

## 3. Encrypted Offsite Backup & Separate-Target Restore Receipt

Executed via `npm run drill:staging-recovery` (`EXIT=0`) from disposable source `lv_c13_src_*` to separate disposable target `lv_c13_dst_*` via isolated offsite directory `.tmp/card13-offsite-vault/*`:

- **Recovery Point Timestamp:** `2026-11-25T01:12:47.205Z`
- **Encryption & Integrity:**
  - Plaintext custom-format dump (`pg_dump` v17): `760,007` bytes, SHA-256 `f7ab7c3ea3580b75c059adc1cdb7f577cfb2dcde4a6d3a3735e755e576a29ffe`
  - Ciphertext (`AES-256-GCM`, 256-bit key, 96-bit IV, 128-bit auth tag): `760,007` bytes, SHA-256 `c84d7d2eb08474855fd133b821c5ae46a1f1cf19a80496ab5f6eb38f113cb992`
  - Both ciphertext and decrypted SHA-256 verified before `pg_restore --no-owner --no-privileges --exit-on-error`.
- **Measured Timings:**
  - `dumpMs`: `534 ms`
  - `encryptMs`: `9 ms`
  - `decryptMs`: `8 ms`
  - `restoreMs`: `3,739 ms`
  - `reconcileMs`: `797 ms`
  - **Total Drill RTO (target DB + decrypt + restore + status + reconcile):** `5,135 ms` (`5.14 s`)
- **Pre/Post Reconciliation (`0` drift):**
  - Migrations: `36/36 APPLIED`, checksum ledger SHA-256 `b247e0142ad9f314bd50b10e4dd4cb55a03a14a8b9b34ea695808e78db2d279d`
  - Signed Trial Balances: `Synthetic Alpha SME Ltd` (`debit = 1,000,000`, `credit = 1,000,000`), `Synthetic Beta Ltd` (`debit = 2,500,000`, `credit = 2,500,000`)
  - Entity Counts: `2` companies, `2` posted journals, `1` fixed asset (`FA-STG-01` + `ACQUISITION` movement), `1` payroll employee, `3` company grants
  - Journal Hash Chain Heads: Alpha `hash_seq = 1` (`hash_version = 2`), Beta `hash_seq = 2` (`hash_version = 2`), identical SHA-256 `entry_hash` values post-restore
- **Least-Privilege Runtime Role Proof:**
  - Connected API to restored target using non-superuser role `lv_c13_app_*` (`NOSUPERUSER NOCREATEDB NOCREATEROLE`, DML grants only).
  - Attempted `CREATE TABLE lv_unauth_ddl_test (id int)` as runtime role -> **rejected with PostgreSQL SQLSTATE `42501` (`insufficient_privilege`)**.

---

## 4. Isolated HTTPS Staging Smoke, SMTP & Scoped Tenant Exit

Executed in Phase D of `npm run drill:staging-recovery` against the built `dist/` + `server/dist/` stack connected to the restored database `lv_c13_dst_*` as least-privilege role `lv_c13_app_*`:

- **Origin & TLS:** Local HTTPS reverse proxy with SAN X.509 v3 certificate for `staging.fintuity.test` (`rejectUnauthorized: true`, `TRUST_PROXY=true`, `NODE_ENV=production`, `COOKIE_SECURE=true`).
- **Health & Edge Headers:**
  - `GET /health/live` -> `200`, `GET /health` -> `200` (`database: up`), `GET /api/v1/ping` -> `200`.
  - `GET /`, `GET /security`, `GET /legal` -> `200`, `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`.
- **Session Cookies:** `POST /api/v1/auth/login` set `lv_session` with `HttpOnly`, `Secure`, `SameSite=Lax`.
- **SMTP Invite -> Accept -> Access -> Revoke:**
  - `POST /api/v1/organisations/:orgId/invitations` delivered 1 real SMTP MIME message via `SmtpEmailSender` to loopback SMTP sink (`EMAIL_TRANSPORT=smtp`).
  - Invited accountant accepted token -> `GET /api/v1/companies/:alphaId` returned `200`.
  - Owner revoked Alpha grant -> subsequent `GET /api/v1/companies/:alphaId` returned `404`.
- **Scoped Tenant Exit Export (`GET /api/v1/companies/:alphaId/tenant-exit/export`):**
  - Owner export: `200`, `13,755` bytes in `206 ms`, `bundleSha256 = bf9a397749ef31d04ef6be064fe925faace7f58a56b5e6b70a02d832efdb6f4c` matching `x-content-sha256`, `trialBalance.balanced === true`, `hashChain.valid === true`, `payrollPiiRedacted === false`, zero `Synthetic Beta Ltd` IDs/records.
  - Accountant export: `200`, `payrollPiiRedacted === true`, zero leaked NID/eTIN/bank numbers.
  - Standalone integration suite `server/tests/integration/tenantExit.test.ts` additionally verified `AUDITOR` redaction, `OPERATOR` `403`, cross-tenant `404`, revoked-grant `404`, and `tenant.exit_exported` audit records.
- **Pino Structured Log Redaction Audit:** Inspected all `27` emitted JSON log lines -> `0` raw passwords, `0` session cookie tokens, `0` invitation tokens, `0` DB passwords leaked.

---

## 5. Review-06 Load Profile Measurements (`npm run drill:load-profile`)

Executed against built `server/dist/app.js` + disposable PostgreSQL (`DB_POOL_MAX=25`, `153.45 s` total run, `EXIT=0`, `180 MB` RSS / `54 MB` heap):

| Profile                    | Workload                                                                                                                                                                             | Requests | Errors | p50 (ms) | p95 (ms) |  Max (ms) | Additional Evidence                                                                                                                                                                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------: | -----: | -------: | -------: | --------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Profile 1 · Single SME** | 5 concurrent VUs, 10,000 balanced posted journals (20,000 lines), 300 active fixed assets (`trial-balance`, `profit-and-loss`, `balance-sheet`, `journals?limit=50`, `fixed-assets`) |      150 |      0 |    13.90 |   168.96 | 22,681.77 | `< 2,000 ms` p95 met; `trialBalanceConsistentVariants = 1` across concurrent reads. _(Note: initial cold read peaked at 22.68 s while p95 remained 168.96 ms; investigate query plan / warm cache on large initial P&L/BS reads on target staging host.)_ |
| **Profile 2 · Practice**   | 25 concurrent VUs across 50 client companies, 1,001 chargeable fixed assets in Client 1                                                                                              |      100 |      0 |    38.55 |   559.14 |    615.77 | `< 2,000 ms` p95 met across all 25 VUs.                                                                                                                                                                                                                   |
| **1,001-Asset Batch Run**  | `depreciation-preview` -> `depreciation-run` (`Idempotency-Key`) -> identical replay                                                                                                 |        3 |      0 |        — |        — |         — | `preview = 57 ms`, `firstRun = 3,379 ms`, `replay = 8 ms` (`replayReturnedSameRun: true`, `persistedRunCount = 1`).                                                                                                                                       |

---

## 6. Governance Alignment, Rollback Protocol & Proposed RPO/RTO Inputs

- **Public Claims (`COMM-001`):** `src/marketing/pages/SecurityPage.tsx` now publishes an explicit bilingual Release Availability & Scope Matrix separating evaluation/pilot candidates, draft-gated modules (Payroll, Fixed Assets, Inventory/Mushak 4.3, Statutory Draft Registers), illustrative demo-only features (CA Firm Cockpit), and out-of-scope capabilities (direct NBR e-filing, live bank/MFS payouts, group consolidation, self-service backup/restore).
- **Legal & Portability (`TEN-005`):** `src/marketing/pages/LegalPage.tsx` preserves the pending-legal-review banner, documents `GET /companies/:companyId/tenant-exit/export` portability and payroll PII boundaries, and leaves formal legal entity details, statutory retention schedule, and contractual SLA/RPO/RTO to signed pre-launch agreements.
- **Proposed Recovery Targets (Negotiation Inputs Only — NOT Commitments):**
  - Review-06 proposes **RPO: 15 minutes** (requires continuous WAL archiving / PITR on managed PostgreSQL) and **RTO: 4 hours** (includes incident declaration, write freeze, encrypted offsite/PITR restore to separate target, `migrate:status`, control-proof reconciliation, and cutover approval).
  - Local rehearsal proved `5.14 s` restore/reconcile on a `760 KB` synthetic dataset; representative production-sized datasets and cloud-network retrieval times must be measured on the provisioned target host before signing any RPO/RTO commitment.
- **Cutover / Rollback Decision Protocol (per `docs/OPERATIONS.md` §4.3–4.4):**
  - **Operator:** Infrastructure / Operations Lead _(OPEN — assignment required)_
  - **Cutover / Rollback Approver:** Incident Commander / Management Lead _(OPEN — assignment required)_
  - **Rule:** Production migrations are forward-only; never run in-place destructive down migrations over financial history. On failed post-deploy smoke or control-proof variance (`trialBalance`, `hashChain`, `AR/AP/Inventory/Bank` proofs), keep API in maintenance mode, preserve the failed DB volume for forensics, route traffic to a verified pre-migration restore on a new instance, and log incident timeline + decision time.

---

## 7. Open Prerequisites & Blockers (Required Before Card 13 `PASS`)

1. **External Cloud HTTPS Staging + Managed DB TLS (`DB_SSL=require` + `DB_SSL_CA_FILE`):** Local drill used loopback HTTPS (`staging.fintuity.test`) and local PG `17.11` (`DB_SSL=disable`). Target cloud staging URL, edge HSTS proxy, and TLS-verified PostgreSQL remain open — **Owner:** Operations / Platform lead.
2. **GitHub CI on `postgres:16.15-alpine` & Container Image Scan:** `.github/workflows/ci.yml` updated to install `postgresql-client-16`, enforce non-localhost `VITE_PUBLIC_SITE_URL`, run `npm audit --omit=dev --audit-level=high`, and archive SHA-256 digests; live GitHub Actions execution + Docker/Trivy/Grype image scan (Docker absent locally) remain open — **Owner:** CI / Platform lead.
3. **Production SMTP Provider & Live Alerting:** `SmtpEmailSender` verified against local SMTP sink; live AWS SES / SMTP credentials and live monitoring/alert firing (5xx burst, readiness, pool saturation, backup age > 24h, close/export anomalies) remain open — **Owner:** Operations lead.
4. **Upstream Cards 08–12 `PASS` + `cf9bee1` Test Reconciliation:** Card 13 acceptance requires an integrated candidate with Cards 08–12 at `PASS` (`statutoryTaxP0.test.ts` L440/722 and `ledger.test.ts:1810` `tax_wdw_poisha` failures in `cf9bee1` must be resolved under their owning cards 09/11) — **Owner:** Assets & Reporting leads.
5. **Governance, Legal, Tax & Named Ownership Sign-Off (`TEN-005` / `COMM-001`):** Formal legal terms, privacy policy, legal entity details, statutory retention schedule, `PENDING_TAX_COUNSEL` rule-pack approval, and named assignments in `docs/SUPPORT_PLAYBOOK.md` §4 remain open — **Owner:** Management / Legal / CA partner.
