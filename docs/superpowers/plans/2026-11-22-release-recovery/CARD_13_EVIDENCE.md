# Card 13 · Operational, Recovery & Governance Evidence Pack

- **Integrated Commit SHA:** `b56da38c19db01fd7bd519e7915b89c506635171` (`release-recovery/2026-11-22`, Cards 01–13 + Card 09/11 test reconciliation)
- **Card 13 Status:** `PARTIAL` (local staging, recovery, tenant-exit, load-profile, and integrated 15-gate verification passed with `0` unit/server test failures; Profile 1 SME cold-read `p95` exceeded 2 s and external cloud HTTPS staging, GitHub CI `postgres:16.15-alpine`, container image scan, live SMTP/alerts, upstream Cards 08–12 formal `PASS` UAT/browser acceptance, and human/legal/tax sign-offs remain open)
- **Runtime:** Windows, Node `v24.7.0`, npm `11.5.1`, PostgreSQL `17.11` (`127.0.0.1:5433`, client `pg_dump`/`pg_restore` major `17` matching server)
- **Built Artifact & Lockfile Provenance (`VITE_PUBLIC_SITE_URL=https://staging.fintuity.test`):**
  - `package-lock.json` SHA-256: `b774ffec5490d0edb9f3f111fbd4a566bcc0d01675f71780b3fe67b843d5cb8a`
  - `dist/index.html` SHA-256: `a6720039e2c2bbc66fa803beb1b73ba0f92f0d7e88a54d12c7e21267ac0623b6` (`149` assets in `dist/assets/`, `122` JS/CSS chunks within budget, zero `http://localhost` canonical/OG URLs)
  - `server/dist/index.js` SHA-256: `5eedf9dc02a22f32d41a6ee374315020d23a311da19b486336495917147cc549`

---

## 1. Review-06 15-Command Gate Results (on integrated `b56da38` build)

| #   | Gate / Script                                                             | Exit |     Seconds | Observed Outcome & Scope                                                                                                                                                                                                                                            |
| --- | ------------------------------------------------------------------------- | ---: | ----------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `npm run check:secrets`                                                   |    0 |        2.01 | `PASS no high-confidence secrets in tracked files.`                                                                                                                                                                                                                 |
| 2   | `npm run typecheck`                                                       |    0 |       86.63 | `typecheck:app` (`tsc --noEmit && tsc -p tsconfig.test.json --noEmit`) + `typecheck:server` (`tsc --noEmit`) passed with 0 errors.                                                                                                                                  |
| 3   | `npm run lint`                                                            |    0 |       21.34 | `eslint .` passed with 0 errors, 0 warnings across repository including reconciled Card 09/11 tests and Card 13 scripts/services/tests.                                                                                                                             |
| 4   | `npm run format:check`                                                    |    1 |       11.33 | 25 warnings solely on 8 untracked baseline review/instruction files (`GEMINI.md`, `docs/reviews/69b20bf/*.md`), `EXECUTION_LOG.md`, and 16 upstream `cf9bee1` server files. Card 13's files and `statutoryTaxP0.test.ts` pass `prettier --check` (`EXIT=0`).        |
| 5   | `npm test`                                                                |    0 |       18.04 | `41/41` files passed, `268/268` tests passed, `0` failed, `0` skipped (`statutoryTaxP0.test.ts` `11/11` PASS; Card 13 `config.test.ts` `6/6` and `marketing-governance.test.ts` `2/2` PASS).                                                                        |
| 6   | `npm --workspace @ledgervault/server run test -- --fileParallelism=false` |    0 |      269.41 | `41/41` files passed, `331/331` tests passed, `0` failed, `0` skipped on disposable PG 17.11 DBs (`ledger.test.ts` `20/20` PASS including 1,001-asset bounded run; `statutoryTaxP0.test.ts` `11/11` PASS; `tenantExit.test.ts` `1/1`, `config.test.ts` `6/6` PASS). |
| 7   | `npm run migrate` (clean disposable `lv_c13_migcheck_*`)                  |    0 | 4.25 / 2.15 | Initial run: `Applied 36 migration(s); 0 already recorded.` Idempotent rerun: `Applied 0 migration(s); 36 already recorded.`                                                                                                                                        |
| 8   | `npm run migrate:status` (same disposable DB, then dropped)               |    0 |        2.04 | `36/36 APPLIED`; all 36 `schema_migrations` checksums verified (total disposable migrate script `9.37s`).                                                                                                                                                           |
| 9   | `npm run selfcheck`                                                       |    0 |        4.45 | `ALL CHECKS PASSED` (25/25 golden tax vectors, 6 subledger control proofs, 4 import pipelines).                                                                                                                                                                     |
| 10  | `npm run selfcheck:render`                                                |    0 |        2.48 | `4/4` PASS (`sign-in entry`, `protected app entry`, `marketing landing`, `authenticated shell`).                                                                                                                                                                    |
| 11  | `npm run drill:backup-restore`                                            |    0 |       14.06 | PG `17.11` matching `pg_dump`/`pg_restore`: `36` migrations, `100` tables, `756,628`-byte custom dump, sentinel & exact row counts restored, disposable DBs dropped.                                                                                                |
| 12  | `VITE_PUBLIC_SITE_URL=https://staging.fintuity.test npm run build`        |    0 |       53.18 | Compiled cleanly (`vite built in 14.52s`) with zero `localhost` canonical/OG URL warnings.                                                                                                                                                                          |
| 13  | `npm run check:bundle`                                                    |    0 |        1.00 | `Bundle budgets met for 122 chunk(s).`                                                                                                                                                                                                                              |
| 14  | `npm run check:built-security`                                            |    0 |        0.67 | `Built security metadata verified (13 checks).`                                                                                                                                                                                                                     |
| 15  | `npm run build:server`                                                    |    0 |       11.64 | `tsc -p tsconfig.build.json` succeeded.                                                                                                                                                                                                                             |

**Additional Security & UI Checks:**

- `npm audit --omit=dev`: `2 moderate` (`glob`, `minimatch`); `0 high`, `0 critical` (`npm audit --omit=dev --audit-level=high` exits `0`).
- `.agent/skills/impeccable/scripts/impeccable.cmd detect --json src/marketing/pages/SecurityPage.tsx src/marketing/pages/LegalPage.tsx`: `[]` (`EXIT=0`).
- `git diff --check`: `EXIT=0`.

---

## 2. Populated Upgrade Rehearsal (`0028 -> 0036`)

Executed via `npm run drill:staging-recovery` (`24.71s` total, `EXIT=0`) on disposable database `lv_c13_upg_*`:

- Applied `0001..0028_fix_schema_triggers_constraints_and_views` cleanly (`28` migrations).
- Seeded multi-role synthetic firm (`OWNER`, `ACCOUNTANT`), company (`Upgrade Co Alpha`), `HQ` branch, `2026-01` period, posted journal (`5,000,000` poisha Debit `1050` / Credit `3000`), segregated `LOCKED` `bank_reconciliations` row, and `POSTED` `sales_documents` invoice (`100,000` poisha).
- Ran `server/src/migrations/cli.ts up` -> `Applied 8 migration(s); 28 already recorded.` (`28 -> 36`).
- Ran `cli.ts up` again -> `Applied 0 migration(s); 36 already recorded.`
- Ran `cli.ts status` -> `36/36` lines verified.
- Reconciled post-upgrade signed integer-poisha trial balance totals and active company grants against pre-upgrade snapshot: **exact match (`0` drift)**.

---

## 3. Encrypted Offsite Backup & Separate-Target Restore Receipt

Executed via `npm run drill:staging-recovery` (`EXIT=0`) from disposable source `lv_c13_src_*` to separate disposable target `lv_c13_dst_*` via isolated offsite directory `.tmp/card13-offsite-vault/*`:

- **Recovery Point Timestamp:** `2026-11-25T01:42:26.068Z`
- **Encryption & Integrity:**
  - Plaintext custom-format dump (`pg_dump` v17): `760,030` bytes, SHA-256 `6ae213da0ceb8e4f45acc4a0db240d2205c26051245f67216a0f4d62d2ed2ce5`
  - Ciphertext (`AES-256-GCM`, 256-bit key, 96-bit IV, 128-bit auth tag): `760,030` bytes, SHA-256 `03c24a3a6ddbe18212a40d8cfe76a3aa8b288ab8e2b9f92208cc5295810e17ff`
  - Both ciphertext and decrypted SHA-256 verified before `pg_restore --no-owner --no-privileges --exit-on-error`.
- **Measured Timings:**
  - `dumpMs`: `554 ms`
  - `encryptMs`: `7 ms`
  - `decryptMs`: `6 ms`
  - `restoreMs`: `3,695 ms`
  - `reconcileMs`: `744 ms`
  - **Total Drill RTO (target DB + decrypt + restore + status + reconcile):** `5,090 ms` (`5.09 s`)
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
  - Owner export: `200`, `13,755` bytes in `229 ms`, `bundleSha256 = b350b5e2d1a7ccbf8fde315f77def86adaea174ac3ac6ab7b505436421b2b336` matching `x-content-sha256`, `trialBalance.balanced === true`, `hashChain.valid === true`, `payrollPiiRedacted === false`, zero `Synthetic Beta Ltd` IDs/records.
  - Accountant export: `200`, `payrollPiiRedacted === true`, zero leaked NID/eTIN/bank numbers.
  - Standalone integration suite `server/tests/integration/tenantExit.test.ts` additionally verified `AUDITOR` redaction, `OPERATOR` `403`, cross-tenant `404`, revoked-grant `404`, and `tenant.exit_exported` audit records.
- **Pino Structured Log Redaction Audit:** Inspected all `27` emitted JSON log lines -> `0` raw passwords, `0` session cookie tokens, `0` invitation tokens, `0` DB passwords leaked.

---

## 5. Review-06 Load Profile Measurements (`npm run drill:load-profile`)

Executed against built `server/dist/app.js` + disposable PostgreSQL (`DB_POOL_MAX=25`, `215.08 s` total run, `EXIT=0`, `185 MB` RSS / `64 MB` heap):

| Profile                    | Workload                                                                                                                                                                             | Requests | Errors | p50 (ms) |  p95 (ms) |  Max (ms) | Additional Evidence                                                                                                                                                                                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------: | -----: | -------: | --------: | --------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Profile 1 · Single SME** | 5 concurrent VUs, 10,000 balanced posted journals (20,000 lines), 300 active fixed assets (`trial-balance`, `profit-and-loss`, `balance-sheet`, `journals?limit=50`, `fixed-assets`) |      150 |      0 |    32.95 | 26,004.88 | 26,487.41 | `under2sBudget: false`; `trialBalanceConsistentVariants = 1` across concurrent reads. _(Initial concurrent cold reads across 5 VUs on un-analyzed 10,000-journal tables spiked P&L/BS latency into the 95th percentile; investigate query plan / `ANALYZE` / warm cache on staging host.)_ |
| **Profile 2 · Practice**   | 25 concurrent VUs across 50 client companies, 1,001 chargeable fixed assets in Client 1                                                                                              |      100 |      0 |    40.55 |    491.45 |    514.19 | `< 2,000 ms` p95 met across all 25 VUs (`under2sBudget: true`).                                                                                                                                                                                                                            |
| **1,001-Asset Batch Run**  | `depreciation-preview` -> `depreciation-run` (`Idempotency-Key`) -> identical replay                                                                                                 |        3 |      0 |        — |         — |         — | `preview = 55 ms`, `firstRun = 3,756 ms`, `replay = 9 ms` (`replayReturnedSameRun: true`, `persistedRunCount = 1`).                                                                                                                                                                        |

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
4. **Upstream Cards 08–12 `PASS` Acceptance:** The 3 `cf9bee1` test failures on Cards 09 & 11 (`ledger.test.ts:1810` `tax_wdw_poisha` and `statutoryTaxP0.test.ts` L440/722) are now reconciled and passing (`268/268` unit, `331/331` server); formal upstream Cards 08–12 `PASS` closure (live browser/UAT and Profile 1 cold-read p95 investigation) remains open before integrated-candidate sign-off — **Owner:** Assets, Reporting & UI leads.
5. **Governance, Legal, Tax & Named Ownership Sign-Off (`TEN-005` / `COMM-001`):** Formal legal terms, privacy policy, legal entity details, statutory retention schedule, `PENDING_TAX_COUNSEL` rule-pack approval, and named assignments in `docs/SUPPORT_PLAYBOOK.md` §4 remain open — **Owner:** Management / Legal / CA partner.
