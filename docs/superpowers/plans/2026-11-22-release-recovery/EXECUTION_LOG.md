# Release Recovery Execution Log

- **Branch:** `release-recovery/2026-11-22`
- **Baseline commit:** `69b20bff8c8c92ab5ffc59d1bdafc5710e3644e7` (`main` and `origin/main` match at `69b20bf`)
- **Runtime:** Windows, Node `v24.7.0`, npm `11.5.1`
- **Lockfile (`package-lock.json`) SHA-256:** `B774FFEC5490D0EDB9F3F111FBD4A566BCC0D01675F71780B3FE67B843D5CB8A`
- **Local PostgreSQL:** `PostgreSQL 17.11 on x86_64-windows` (`postgresql-x64-17`, `127.0.0.1:5433`, db `ledgervault`, role `postgres` with `CREATEDB`); client tools `17.11` under `C:\Program Files\PostgreSQL\17\bin`
- **Untracked baseline paths (preserved untouched, excluded from commits):** `GEMINI.md`, `docs/reviews/`, `docs/superpowers/`, `.env`
- **Explicit Environment Delta (PG 16.15 CI Parity):** Docker and `PostgreSQL 16.15` are absent locally. All Card 01+ database integration tests execute against disposable databases on local `PostgreSQL 17.11` with zero skips; exact `postgres:16.15-alpine` parity and `.github/workflows/ci.yml` execution remain an explicit prerequisite for Card 13 / CI verification.

---

## Card 01 · Baseline and fixtures

- **Status:** `PASS` (independent review: `PASS` by `code-reviewer`)
- **Commit SHA:** `58ec0d3058067907bf07c3a7c16cd30f3874428e` (`69b20bf..58ec0d3`)
- **Changed paths:**
  - `server/tests/helpers/baselineFixture.ts` (new, 720 lines — exports `seedBaselineFixture`, `captureControlSnapshot`)
  - `server/tests/integration/migrations.test.ts` (modified, +510/-1 lines — 3 new integration cases: `0028`→`0029` populated upgrade vs clean install parity, reusable baseline fixture acceptance, populated `pg_dump`/`pg_restore` parity)
- **Fixture + Expected / Actual:**
  - **Clean disposable CLI migration (`ledgervault_baseline_517fe19749`):** Expected 29 applied -> rerun 0 applied / 29 recorded -> 29/29 `APPLIED` + checksums -> DB dropped. Actual: PASS (29 applied, rerun 0 applied / 29 already recorded, 29/29 `APPLIED`, checksums verified, DB dropped; live `ledgervault` DB untouched).
  - **TDD RED (`migrations.test.ts` before `baselineFixture.ts`):** Expected module-resolution failure. Actual: `EXIT=1` (`Cannot find module '../helpers/baselineFixture.ts'`).
  - **Test A (Clean install vs populated `0028`→`0029` upgrade):** Expected clean `0001..0029` status/checksums/tables match upgraded `0028→0029` identically, rerun `applied: []`, pre/post signed integer-poisha balances (`bigint` strings), period/close states, and grants 100% identical, `hash_seq` backfilled on all 5 posted journals. Actual: PASS (`13998ms` coordinator run).
  - **Test B (`seedBaselineFixture` + `captureControlSnapshot`):** Expected 2 companies (`Company Alpha Ltd`, `Company Beta Ltd`), 2 branches/company (`HQ` principal + `CTG`), 2+ periods/company (`2026-01`, `2026-02`), 6 role grants (`OWNER`, `CONTROLLER`, Alpha `ACCOUNTANT`/`OPERATOR`/`AUDITOR`, Beta `ACCOUNTANT`) matching `/api/v1/auth/me`, 1 `APPROVED` close + `LOCKED` period on Alpha `2026-01` (`decidedBy !== preparedBy && !== submittedBy`) with Alpha `2026-02` and Beta periods `OPEN`, balanced non-zero signed trial balances. Actual: PASS (`7624ms` coordinator run).
  - **Test C (Populated `pg_dump`/`pg_restore` parity, PG major `17`):** Expected `captureControlSnapshot(restoredPool)` deep-equals `captureControlSnapshot(sourcePool)`. Actual: PASS (`17881ms` coordinator run).
- **Post-Edit Verification (`58ec0d3`):**
  - `npx --no-install vitest run server/tests/integration/migrations.test.ts` -> `EXIT=0`, `74.35s`, `1/1` file, `7/7` passed, `0` failed, `0` skipped (coordinator-verified).
  - `npx --no-install prettier --check server/tests/helpers/baselineFixture.ts server/tests/integration/migrations.test.ts` -> `EXIT=0` (coordinator-verified).
  - `npm run lint` -> `EXIT=0` (coordinator-verified).
  - `npm run typecheck` -> `EXIT=0` (coordinator-verified).
  - `npm run test:server` (worker post-edit re-run) -> `EXIT=0`, `141.71s`, `38/38` files, `274/274` passed, `0` failed, `0` skipped. _(Note: an earlier concurrent run hit 1 intermittent `pg-pool` `57P01` teardown error on `complianceCalendar.test.ts` during `DROP DATABASE ... WITH (FORCE)`; standalone `complianceCalendar.test.ts` passed `8/8` and the clean re-run passed `38/38` with `0` errors.)_
  - `npm run check:secrets` (worker post-commit) -> `EXIT=0` (`PASS no high-confidence secrets in tracked files.`).
- **Exact-Commit `69b20bf` Baseline Run (`npm ci` + 15 Review-06 Commands):**

| Gate / Script                                      | Exit | Seconds | Pass / Fail / Skip & Evidence                                                                                                                                                                         |
| -------------------------------------------------- | ---: | ------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci` (isolated `%TEMP%\fintuity-npm-ci-check`) |    0 |  177.73 | Added 599 packages, audited 601; temp directory deleted afterwards.                                                                                                                                   |
| `npm run check:secrets`                            |    0 |    4.51 | `PASS no high-confidence secrets in tracked files.`                                                                                                                                                   |
| `npm run typecheck`                                |    0 |  180.64 | `typecheck:app` + `typecheck:server` compiled with 0 errors.                                                                                                                                          |
| `npm run lint`                                     |    0 |   46.46 | `eslint .` passed with 0 diagnostics.                                                                                                                                                                 |
| `npm run format:check`                             |    1 |   18.76 | 8 Prettier warnings solely on untracked `GEMINI.md` and `docs/reviews/69b20bf/00..06*.md`; 0 tracked failures.                                                                                        |
| `npm test`                                         |    0 |   33.68 | `37/37` files, `236/236` passed, `0` skipped.                                                                                                                                                         |
| `npm run test:server`                              |    0 |   93.48 | `38/38` files, `271/271` passed, `0` skipped (all 19 DB integration files passed on disposable PG `17.11` DBs; resolves review-06's 19 setup failures / 139 skips caused by sandbox loopback EACCES). |
| `npm run migrate` (clean disposable DB)            |    0 |    7.01 | `Applied 29 migration(s); 0 already recorded.`                                                                                                                                                        |
| `npm run migrate` (rerun idempotency)              |    0 |    3.63 | `Applied 0 migration(s); 29 already recorded.`                                                                                                                                                        |
| `npm run migrate:status`                           |    0 |    3.90 | `29/29 APPLIED`; all 29 `schema_migrations` checksums verified; disposable DB dropped.                                                                                                                |
| `npm run selfcheck`                                |    0 |    9.46 | `ALL CHECKS PASSED` (25/25 tax vectors; generated audit pack cleaned).                                                                                                                                |
| `npm run selfcheck:render`                         |    0 |    6.52 | `4/4` SSR entries passed (`sign-in`, `protected app`, `marketing landing`, `authenticated shell`).                                                                                                    |
| `npm run drill:backup-restore`                     |    0 |   21.65 | PG `17.11` `pg_dump`/`pg_restore`: 29 migrations, 94 tables, sentinel restored, disposable DBs dropped.                                                                                               |
| `npm run build`                                    |    0 |  110.09 | `tsc --noEmit && vite build` succeeded; emitted warning that `VITE_PUBLIC_SITE_URL` is `http://localhost:3000` from `.env`.                                                                           |
| `npm run check:bundle`                             |    0 |    2.13 | `Bundle budgets met for 120 chunk(s).`                                                                                                                                                                |
| `npm run check:built-security`                     |    0 |    1.49 | `13/13` static CSP/security checks passed.                                                                                                                                                            |
| `npm run build:server`                             |    0 |   21.77 | `tsc -p tsconfig.build.json` succeeded.                                                                                                                                                               |

- **CI Prerequisite Gaps (`.github/workflows/ci.yml`, left unmodified):**
  1. CI targets `postgres:16.15-alpine` while `ubuntu-latest` does not explicitly pin `postgresql-client-16` required by `scripts/backup-restore-drill.mjs` major-version match check.
  2. CI does not set `VITE_PUBLIC_SITE_URL` during `npm run build` (bakes localhost canonical/OG URLs).
  3. Local parity was verified on `PostgreSQL 17.11`, not `16.15`.
- **Historical Top-25 Triage Register (`UHR-P0 01..25` from Review 02 & Review Crosswalk):**

|   # | Historical UHR-P0                                         | Disposition                                                  | Owning Card    | Required Regression / Evidence                                                                          |
| --: | --------------------------------------------------------- | ------------------------------------------------------------ | -------------- | ------------------------------------------------------------------------------------------------------- |
|  01 | Journal posting trigger                                   | Changed (`0029:58-105,141-171`)                              | `03`           | Reject direct `POSTED`, sequence `hash_seq`, protect hash columns across concurrent retries.            |
|  02 | Verifier returns false success                            | Changed (`ledgerService.ts:2222-2295`)                       | `03`           | Document/version digest scope; prove changed account with equal totals behavior (`FIN-08`).             |
|  03 | Six services inflate money                                | Partial (`transfer`, `fee`, `pettyCash`, `pdc`, `payroll`)   | `03`/`04`/`06` | Round-trip integer-poisha regression for every matching, variance, and reversal input path.             |
|  04 | VAT draft references absent fields                        | Changed (`registers.ts:623-633`)                             | `10`           | Branch scope and period bounds on VAT registers (`FIN-05`).                                             |
|  05 | Fiscal-year close source rejected                         | Changed (`constants.ts:33-35`, `closeService.ts`)            | `03`           | Execute locked final-period close and verify `CLOSING`/`CLOSE`/`WPPF` across all callers.               |
|  06 | Fabricated nine-tab workbook                              | Partial (`export.ts`)                                        | `11`           | Single-snapshot multi-sheet consistency and cutoff/assurance disclosure (`FIN-07`).                     |
|  07 | Drill-down manufactures hash                              | Changed (`withholdingService.ts:1285-1323,1444`)             | `03`/`11`      | Bind exported proof hash to stored chain & documented `FIN-08` assurance scope.                         |
|  08 | MFS self-signing/actor                                    | Partial (`mfsWebhookService.ts`)                             | `05`           | End-to-end actor/signature, idempotent suspense receipt, fee/gross/net, reviewed clearance.             |
|  09 | Payroll unguarded, collision, no disbursement GL          | Partial (`routes/payroll.ts`, `payrollService.ts`)           | `06`           | Eligibility, immutable approved payee snapshot, dated split bank/wallet settlement (`FIN-02`/`03`).     |
|  10 | Tax schedule setting rejected/automatic approval          | Partial (`0028:170-181`, `taxRateService.ts:408-440`)        | `10`/`11`      | Verify separation/authorization on all onboarding/import paths + rule version provenance.               |
|  11 | Every subledger reversal blocked                          | Changed at central guard (`ledgerService.ts:1632-1638`)      | `03`           | Execute reversal & rollback paths across every subledger under shared posting contract.                 |
|  12 | PO/GRN all endpoints fail                                 | Partial (`purchaseService.ts:3817,3878,3971`)                | `05`           | End-to-end PO -> GRN -> bill matching with line item identity & quantity rejection.                     |
|  13 | Stock-count invalid columns                               | Partial (`stockCountService.ts:382-398,717,756`)             | `07`           | Full stock-count execution with effective cutoff & intervening stock movements.                         |
|  14 | Petty cash/PDC invalid account column                     | Changed in selected reads (`pettyCashService`, `pdcService`) | `04`           | Verify end-to-end petty cash/PDC & bank reconciliation evidence gates.                                  |
|  15 | Corporate-tax SQL/API fracture                            | Partial (`incomeTaxService.ts`, `routes/reports.ts`)         | `10`           | Dated asset/liability scope, branch attribution, UI/export parity (`FIN-06`).                           |
|  16 | Mushak 6.10 / 6.2.1 nonexistent columns                   | Changed in named queries (`registers.ts`)                    | `10`           | Execute Mushak register queries against real DB with branch/period bounds.                              |
|  17 | Systemic reversal asymmetry                               | Partial (`reconciliationService.ts`, `closeService.ts`)      | `05`/`10`      | Dated AR open-items with post-cutoff reversals; dated withholding after reversal (`FIN-07`).            |
|  18 | Issued 6.6 blocks deposit                                 | Changed at certificate attach path (`treasuryService.ts`)    | `10`           | Test concurrency, certificate attach/cancellation, and dated deposit scope.                             |
|  19 | Supplier payments ignore advances                         | Partial (`payablesService.ts`)                               | `05`           | Execute multi-company supplier advance allocation and payment settlement.                               |
|  20 | Import BoE, supplementary duty and debit-note constraints | Changed (`0028:184-241`)                                     | `05`           | Execute populated upgrade and live posting path for import BoE / SD / debit note.                       |
|  21 | PSR uplift discarded                                      | Partial (`purchaseService.ts:2489`)                          | `05`/`10`      | Verify effective date, preview/post parity, and qualified rule applicability.                           |
|  22 | AR ageing omits AIT/VDS and advances                      | Partial (`receivablesService.ts`, `0028:243-284`)            | `05`           | Dated AR cutoff, partial receipts, AIT/VDS deductions, and advance lifecycle.                           |
|  23 | Multi-item inventory reversal/manufacturing mapping       | Uninspected end to end                                       | `07`           | Execute multi-item reversal & Mushak 4.3 ingredient variance persistence on replay.                     |
|  24 | Frontend API/COA anomalies                                | Uninspected in register                                      | `08`/`12`      | Verify fixed-asset form/API ID & account-role checks (`08`) and operator UI journeys (`12`).            |
|  25 | CI and frozen migration fixture                           | Local `58ec0d3` PASS; CI PG `16.15` pending                  | `01`/`13`      | Card `01` proved clean/`0028→0029`/backup parity on PG `17.11`; Card `13` proves CI/staging PG `16.15`. |

- **Open Prerequisites / Decisions + Owners:**
  1. Run CI/staging gates on `PostgreSQL 16.15` + pin `postgresql-client-16` and production `VITE_PUBLIC_SITE_URL` in `.github/workflows/ci.yml` — **Owner:** CI / Platform lead (`Card 13`).
  2. Guard `server/tests/helpers/testDatabase.ts` `pool.on('error', ...)` against `57P01` races during `DROP DATABASE ... WITH (FORCE)` teardown — **Owner:** Platform / CI lead.
  3. Untracked `GEMINI.md` and `docs/reviews/69b20bf/*.md` fail repo-wide `prettier --check .` in dirty local workspace (tracked files clean) — **Owner:** Release lead.
- **Next Eligible Cards:** `02 · Client boundaries and payroll privacy`, `03 · Posting identity, lock and proof`.

---

## Card 02 · Client boundaries and payroll privacy

- **Status:** `REWORK` (**REOPENED at `dd9944b`** by whole-branch Superpowers audit — `POST /payroll/runs/:runId/post` and `/disburse` at `server/src/routes/payroll.ts:321-363` + `server/src/payroll/payrollService.ts:1529` omit `includeSensitivePii: false`, leaking unredacted employee `etin`, bank/MFS numbers, and per-employee pay to `ACCOUNTANT` without `VIEW_PAYROLL_PII`; prior review history preserved: `code-reviewer` `REWORK` on `a8fd3cf` -> `re-reviewer` `REWORK` on `6a071bc` [5/6 closed] -> `re-reviewer` `PASS` on `aca9e56`)
- **Commit SHA:** `aca9e56bbf518f5db92ab59ed0437df57123d0fc` (full card range `58ec0d3..aca9e56`: `a8fd3cf` + `6a071bc` + `aca9e56`)
- **Changed paths (33 files across `58ec0d3..aca9e56`; untracked `GEMINI.md`, `docs/reviews/`, `docs/superpowers/` preserved):**
  - Migrations & schema: `server/migrations/0030_p02_client_scopes_and_payroll_roles.up.sql`, `server/migrations/0030_p02_client_scopes_and_payroll_roles.down.sql`, `server/src/db/schema.ts`
  - Auth, audit & shadow comparison: `server/src/auth/permissions.ts`, `server/src/auth/routeConfig.ts`, `server/src/auth/context.ts`, `server/src/auth/audit.ts`, `server/src/auth/access.ts`, `server/src/auth/invitationService.ts`, `server/src/auth/memberService.ts`, `server/src/auth/shadowComparison.ts`, `server/src/audit/auditQueryService.ts`, `server/src/routes/audit.ts`, `server/src/routes/auth.ts`, `server/src/routes/organisations.ts`
  - Payroll & statutory PII redaction: `server/src/payroll/payrollService.ts`, `server/src/routes/payroll.ts`, `server/src/reports/export.ts`, `server/src/reports/withholdingService.ts`, `server/src/routes/reports.ts`
  - Frontend permission alignment & payroll UI: `src/auth/types.ts`, `src/auth/roles.ts`, `src/auth/api.ts`, `src/core/types.ts`, `src/context/VaultContext.tsx`, `src/shell/navigation.ts`, `src/payroll/api.ts`, `src/pages/payroll/PayrollPage.tsx`
  - Tests: `server/tests/unit/auth.test.ts`, `server/tests/integration/auth.test.ts`, `server/tests/integration/payroll.test.ts`, `server/tests/integration/migrations.test.ts`, `tests/navigation.test.ts`
- **Role / Action / Field Matrix (Implemented & Tested; CA Partner Formal Sign-Off Open):**
  - `OWNER` / `ADMIN` / `CONTROLLER`: Hold `VIEW_PAYROLL_PII`, `MANAGE_PAYROLL`, `EXPORT_PAYROLL_BANK_FILES`, `POST_TO_GL`, `APPROVE_HIGH_VALUE` (`CONTROLLER` excludes `MANAGE_USERS_AND_ORG`). Full unredacted employee/run DTOs (`piiRedacted: false`) and BEFTN/MFS bank-file exports (`200`), subject to maker-checker separation.
  - `PAYROLL_OPERATOR`: Holds `['MANAGE_PAYROLL', 'VIEW_PAYROLL_PII', 'EXPORT_PAYROLL_BANK_FILES']` only. Full employee CRUD, draft payroll runs, unredacted PII/bank fields, and `beftn-128`/`beftn-csv`/`mfs-csv` exports (`200`); denied `/approve`, `/post`, `/disburse`, `VIEW_REPORTS`, `VIEW_LIMITED_REPORTS`, and `audit-events` (`403`).
  - `ACCOUNTANT`: Retains `POST_TO_GL`, `VIEW_REPORTS`, `EXPORT_DATA` WITHOUT payroll PII/manage/bank privileges. Receives redacted employee & run-line DTOs (`piiRedacted: true`; omits `nidNumber`, `etin`, salary components, bank/MFS routing/account numbers, and per-employee line pay while preserving run-level totals for GL `post`/`disburse`); all 5 Section 177 routes (`generate`, `GET`, `verify`, `submit`, `export`) and Audit Pack Sheet 7 collapse employee rows to aggregate totals with `'REDACTED'` e-TIN via `projectSection177Return`; denied BEFTN/MFS bank-file exports (`403`).
  - `AUDITOR`: Holds `['VIEW_REPORTS', 'EXPORT_DATA']` only. Same redacted employee/run/Schedule A/Audit Pack projections (`piiRedacted: true`) and denied BEFTN/MFS exports (`403`) and all mutations.
  - `OPERATOR`: Holds `['CREATE_COMMERCIAL_DRAFT', 'DISPATCH_OR_RECEIVE_STOCK', 'VIEW_LIMITED_REPORTS']` only; denied (`403`) on all payroll routes.
- **Fixture + Expected / Actual:**
  - **Immutable audit scope & ambiguous history (`TEN-001`):** Two independent firms + sibling clients (`Alpha`, `Beta`, `Gamma`), cross-client/shared/org-wide invitations, delegate onboarded on `Alpha` then reassigned to `Beta`, and legacy `company_id IS NULL` row. Actual: `audit_event_scopes` (append-only `55000` trigger) freezes client scope on write; `Alpha` list/CSV excludes `Beta` & legacy null rows while preserving delegate's `Alpha` history and filtering plural `companyIds` to `[alphaId]`; `Gamma` receives 0 Firm 1 rows; `/organisations/:organisationId/audit-events` exposes org/legacy-null events to `MANAGE_USERS_AND_ORG` (`200`), returns `403` to scoped `ACCOUNTANT`, `404` cross-firm.
  - **Atomic grant mutation, revocation & re-invite (`TEN-004`):** `PUT`/`PATCH`/`DELETE` per-client grant endpoints, implicit `ADMIN`/`OWNER` materialization (`materializeSiblingImplicitGrants`), final-grant `REVOKED` marker preventing `NOT EXISTS` fallback, two-firm session revocation, and removed-member downgraded re-invite. Actual: revoking `Alpha` keeps `Beta` active; revoking final grant for scoped `ADMIN`/`OWNER` revokes live Firm 1 sessions cleanly while keeping Firm 2 sessions alive and blocks all subsequent company reads/exports; implicit `ADMIN` `PUT` preserves `Beta`; removed `CONTROLLER` re-invited as `AUDITOR` resets `role_override = NULL` and holds `AUDITOR` only.
  - **Payroll PII & statutory export redaction (`TEN-002`):** Two firms + sibling clients (`PAYROLL_OPERATOR`, `ACCOUNTANT`, `AUDITOR`, `OPERATOR`) across employee list/detail, payroll runs, `beftn-128`/`beftn-csv`/`mfs-csv`, all 5 Section 177 endpoints (`generate`, `GET`, `verify`, `submit`, `export`), and 9-tab Audit Pack Sheet 7. Actual: `PAYROLL_OPERATOR` unredacted (`200`), `ACCOUNTANT`/`AUDITOR` redacted (`piiRedacted: true`, `403` on bank exports, zero leaked employee names/e-TINs/pay lines across Section 177 JSON/Excel & Sheet 7, Summary total row equals sum of schedule counts), `OWNER`/`CONTROLLER` full Schedule A/Sheet 7, `OPERATOR` `403`.
  - **Shadow comparison (`server/src/auth/shadowComparison.ts`):** Verified `auditDeltas` (suppressed leaked cross-client & legacy-null rows), `grantDeltas` (`escalationPrevented: true`, `2 -> 0`), and `comparePayrollShadow` across all 7 roles.
- **Verification on `aca9e56` (`PASS`, 0 failed, 0 skipped, PG `17.11`):**
  - `npx --no-install vitest run server/tests/integration/auth.test.ts server/tests/integration/payroll.test.ts server/tests/integration/migrations.test.ts server/tests/integration/reports.test.ts server/tests/integration/withholdingSection177.test.ts` -> `5/5` files, `57/57` passed (`auth` 16, `payroll` 14, `migrations` 7, `reports` 15, `withholdingSection177` 5; coordinator verified).
  - `npm run test:server` -> `38/38` files, `280/280` passed, `0` errors (standalone coordinator run; an earlier combined run hit one transient `57P01` `pg-pool` teardown race on `complianceCalendar.test.ts` while assertions passed `280/280`).
  - `npm test` -> `37/37` files, `237/237` passed (coordinator verified).
  - `npm run typecheck`, `npm run lint`, `prettier --check`, `npm run check:secrets`, `git diff --check` -> `EXIT=0` (coordinator verified).
  - `npm run selfcheck:render`, `npm run selfcheck`, `.agent/skills/impeccable/scripts/impeccable.cmd detect --json src/pages/payroll/PayrollPage.tsx` (`[]`) -> verified clean on `6a071bc` (no UI files touched in `aca9e56`).
- **Open Decisions + Owners:**
  1. Formal CA partner sign-off on the Role/Action/Field matrix (`PAYROLL_OPERATOR` vs `ACCOUNTANT` vs `AUDITOR`, `EXPORT_PAYROLL_BANK_FILES`, and Section 177 / Sheet 7 payroll PII redaction boundary) — **Owner:** Practice partner / CA reviewer (Card 14/15 gate).
  2. Non-blocking UI polish noted in review: `src/pages/payroll/PayrollPage.tsx:1620-1621` omits `Admin` in bank-export sub-banner; `TeamAccessPage.tsx` / `AuditLogPage.tsx` do not yet expose new grant/org-audit endpoints (in scope for Card 12/15).
- **Next Eligible Card:** `03 · Posting identity, lock and proof`.

---

## Card 03 · Posting identity, lock and proof

- **Status:** `PASS` (`code-reviewer` `CHANGES_REQUESTED` on `037438d` -> `re-reviewer` `PASS` on `d7a0d7f`, 5/5 addressed)
- **Commit SHAs:** `037438d28ecc2f96e0fdd1c49dcc0dce4db9e808` + `d7a0d7f8dc4c65f50191a0635b439a7d9acf4e72` (card range `aca9e56..d7a0d7f`)
- **Changed paths (18 files across `aca9e56..d7a0d7f`; untracked baseline files preserved; `0001..0030` untouched):**
  - Migrations & schema: `server/migrations/0031_p03_posting_identity_close_and_digest_v2.up.sql`, `server/migrations/0031_p03_posting_identity_close_and_digest_v2.down.sql`, `server/src/db/schema.ts`
  - Ledger, fixed-asset & journal routes: `server/src/ledger/ledgerService.ts`, `server/src/ledger/fixedAssetService.ts`, `server/src/routes/journals.ts`
  - Close, period & compliance policy: `server/src/close/closeService.ts`, `server/src/company/periodService.ts`, `server/src/compliance/calendarService.ts`, `server/src/routes/compliance.ts`, `src/compliance/api.ts`, `src/pages/compliance/ComplianceCalendarPage.tsx`
  - Report digest assurance consumers: `server/src/reports/withholdingService.ts`, `server/src/reports/export.ts`
  - Tests: `server/tests/integration/ledger.test.ts`, `server/tests/integration/close.test.ts`, `server/tests/integration/complianceCalendar.test.ts`, `server/tests/integration/migrations.test.ts`
- **Fixture + Expected / Actual:**
  - **Canonical posting identity, concurrency & fixed-asset key collision (`AST-008`):** Concurrent identical `postSystemJournalWithinTransaction` calls with shared `idempotencyKey` (`MFS_SETTLEMENT`) serialized under `pg_advisory_xact_lock` and returned the same `r1.id` / `journalNumber` without `23505` error; conflicting `sourceDocId`, `date`, account, or amount rejected with `409 IDEMPOTENCY_KEY_CONFLICT` with zero extra rows. Fixed `fixedAssetService.ts:619` (`bank_accounts.status` instead of nonexistent `is_active`) and wired `FIXED_ASSET_DISPOSE` / `FIXED_ASSET_DEPRECIATION` operations: reusing Asset A's `Idempotency-Key` on Asset B `POST /fixed-assets/:id/dispose` or `POST /fixed-assets/depreciation-run` rejected `409 IDEMPOTENCY_KEY_CONFLICT` leaving Asset B `ACTIVE` with `months_depreciated = 0`. Simulated pre-0031 legacy row (`idempotency_operation = NULL, idempotency_request_hash = NULL`) reconstructed canonical fingerprint for identical replay and threw `409 IDEMPOTENCY_KEY_CONFLICT` on mismatch. Manual cross-draft reuse preserved `409 IDEMPOTENCY_KEY_REUSED` without mutating `SUBMITTED` draft 2.
  - **Reversal chronology & idempotency:** `POST /journals/:id/reverse` rejected `date < original.posting_date` with `400 REVERSAL_DATE_BEFORE_POSTING`, replayed identical `(journalId, date, reason, idempotencyKey)` requests idempotently (`200`), and rejected modified `(date, reason)` under the same key with `409 IDEMPOTENCY_KEY_CONFLICT`.
  - **Versioned `v2` line-identity digest & `0031` parity (`FIN-08`):** `0031` trigger computes `hash_version = 2` digests over `v2|company_id|id|journal_number|posting_date|source_module|source_doc_id|branch_id|total_debit|total_credit|linesDigest|prev_hash` (`linesDigest` hashes ordered `line_no:account_id:debit_poisha:credit_poisha:party_reference:cost_center:cost_center_id:project_code`). `computeJournalDigestV2` distinguished swapped `account_id` with equal `50,000` poisha totals where `computeJournalDigestV1` collided; `verifyCompanyJournalHashChain` caught direct `journal_lines.account_id` tampering, verified mixed `v1` + `v2` chains as `MIXED_V1_LEGACY_AND_V2_LINE_IDENTITY`, and `auditLegacyPostingCollisions` reported `legacyV1JournalCount: 1`, `missingFingerprintCount: 1`, `duplicateSourceDocs: []`. Migration `0031` passed `31`-step down/up rollback and populated `0028 -> 0031` schema/balance/grant parity + `pg_dump`/`pg_restore`.
  - **Unified close policy & decoupled filing lock (`CLOSE-001`):** Direct `updatePeriodStatus(..., 'LOCKED')` rejected with `409 PERIOD_LOCK_REQUIRES_CLOSE_WORKFLOW`. Both `/close-runs/:id/decide` and `/compliance/events/:id/file` run `lockPeriodThroughClosePolicy` inside a SQL `SAVEPOINT`, persisting `FILED` receipts while keeping period `OPEN` and returning structured `periodLock` reason codes (`CLOSE_WORKFLOW_REQUIRED`, `CLOSE_CHECKER_REQUIRED`, `CLOSE_SELF_APPROVAL`, `CLOSE_CHECKS_FAILED`, `CLOSE_RUN_PERIOD_MISMATCH`), while independent checker filing on a clean `SUBMITTED` close run approved the run and locked the period.
- **Verification on `d7a0d7f` (`PASS`, 0 failed, 0 skipped, PG `17.11`):**
  - `npx --no-install vitest run server/tests/integration/ledger.test.ts server/tests/integration/close.test.ts server/tests/integration/complianceCalendar.test.ts server/tests/integration/migrations.test.ts` -> `4/4` files, `37/37` passed (`complianceCalendar` 8, `close` 7, `ledger` 15, `migrations` 7).
  - `npm test` -> `37/37` files, `237/237` passed.
  - `npm run test:server` -> `38/38` files, `284/284` passed, `0` errors.
  - `npm run typecheck`, `npm run lint`, `prettier --check` (16 TS/TSX files), `npm run check:secrets`, `git diff --check` -> `EXIT=0`. (`npm run selfcheck`, `npm run selfcheck:render`, and `impeccable detect` `[]` also passed on `037438d`).
- **Published Downstream Contracts (Cards `04..15`):**
  - `postSystemJournalWithinTransaction` accepts optional `operation`, enforces `(companyId, idempotencyKey)` advisory serialization & payload/source/date/branch/lines identity matching (`409 IDEMPOTENCY_KEY_CONFLICT`). New system postings in Card `04+` should supply explicit `operation` names.
  - `lockPeriodThroughClosePolicy` (`closeService.ts`) is the canonical period-locking boundary; Card `04` bank reconciliation close gates integrate into `buildCloseChecks` inside `closeService.ts` rather than separate lock paths.
  - `verifyCompanyJournalHashChain` emits `{ v1Count, v2Count, digestCoverage, assuranceNote }` and `auditLegacyPostingCollisions` inventories `v1` rows, missing fingerprints, and multi-journal `(source_module, source_doc_id)` groups (`distinctSourceDocRefs`, `idempotencyOperations`) for Card `11`/`14`.
  - Note: `calendarService.ts:21` `runWithTransaction` / `useSavepoint` `'connect' in database` check assumes callers pass `Pool` (not `PoolClient`).
- **Next Eligible Cards:** `04 · Bank reconciliation evidence`, `05 · Sales, purchase matching and collections`, `06 · Payroll eligibility and settlement`, `07 · Stock movement and manufacturing`, `08 · Asset disposal and depreciation preview`, `09 · Asset history, openings and batch`, `10 · Monthly liabilities and branch scope`.

---

## Card 04 · Bank reconciliation evidence

- **Status:** `PASS` (`code-reviewer` `REWORK` on `c3b51a1` -> `re-reviewer` `PASS` on `1a44d2e`, `5/5` findings `ADDRESSED`, zero new breakage)
- **Commit SHAs:** `c3b51a19ab2a88a802d0d290bed8feb81df13190` + `1a44d2e356eb61de0bd9877e76230608baea3320` (card range `d7a0d7f..1a44d2e`)
- **Changed paths (14 files across `d7a0d7f..1a44d2e`; untracked baseline files preserved; `0001..0031` untouched):**
  - Migrations & schema: `server/migrations/0032_p04_bank_reconciliation_evidence.up.sql`, `server/migrations/0032_p04_bank_reconciliation_evidence.down.sql`, `server/src/db/schema.ts`
  - Money, banking & close services/routes: `server/src/company/money.ts`, `server/src/banking/reconciliationService.ts`, `server/src/banking/statementService.ts`, `server/src/routes/banking.ts`, `server/src/close/closeService.ts`
  - UI & client API: `src/banking/api.ts`, `src/pages/banking/ReconciliationPanel.tsx`
  - Tests: `server/tests/unit/money.test.ts`, `server/tests/integration/banking.test.ts`, `server/tests/integration/close.test.ts`, `server/tests/integration/migrations.test.ts`
- **Fixture + Expected / Actual:**
  - **Signed integer-poisha parsing (`money.test.ts`):** `parseSignedBdtToPoisha` parsed positive `'5000.00'` (`500000n`), 1-decimal `'125.5'` (`12550n`), overdraft `'-5000.00'` (`-500000n`), `'-0.00'` (`0n`), `'0'` (`0n`), and rejected `'+125.5'`, `'5,000.00'`, `'10.123'`, `''`, and `'abc'` (`null`).
  - **Excluded-only statements & BDT `50,000` opening-error fixture (`banking.test.ts`, `close.test.ts`):** Excluded-only statement (`usableLineCount === 0`) failed prepare with `BANK_RECONCILIATION_NO_USABLE_STATEMENT`; period close rejected `NOT_APPLICABLE` bypass when `glClosing !== 0n` (blocking BDT `50,000` inherited opening discrepancy via `UNPROVED_CARRIED_BALANCE` / `BANK_RECONCILIATION` failure).
  - **Movement-only qualified review vs closing-balance close gate:** Balance-less statement review without >=3-char note rejected `400 BANK_RECONCILIATION_QUALIFIED_NOTE_REQUIRED`; with note signed off as `REVIEWED` + `MOVEMENT_ONLY_QUALIFIED` (`satisfiesCloseBalanceGate: false`), which still blocked period close until `CLOSING_BALANCE_PROVED`.
  - **Evidenced zero-activity, cleared evidence, offsets, conflict & timing proof:** Nil-movement period rejected closing balance without >=3-char evidence (`400 BANK_RECONCILIATION_EVIDENCE_REQUIRED`, including when `statementEvidenceReference: null` explicitly cleared prior DB evidence) and passed `CLOSING_BALANCE_PROVED` with `EXPLICIT_CONFIRMATION` + evidence ref; `+5,000.00`/`-5,000.00` offsetting period entries blocked on `BANK_RECONCILIATION_UNEXPLAINED_GL_ACTIVITY` until statement lines matched; conflicting explicit closing balance vs imported statement balance stayed `DRAFT` / `UNPROVED` with `BANK_RECONCILIATION_CLOSING_BALANCE_CONFLICT`; cross-period documented timing difference (BDT `2,500.00` deposit in transit cleared Feb 2) proved Jan `2026-01` at `CLOSING_BALANCE_PROVED` with `differencePoisha = '0'`.
  - **Migration `0032` & legacy `0028 -> 0032` backfill parity:** Clean/rollback/reapply `32`-migration suite, populated `0028 -> 0032` upgrade with seeded legacy `bank_reconciliations` rows (backfilled `CLOSING_BALANCE_PROVED` / `STATEMENT_LINES`, `UNPROVED` / `NONE` excluded-only, `MOVEMENT_ONLY_QUALIFIED` / `NONE`, blocking Feb `buildCloseChecks`), and `pg_dump`/`pg_restore` parity all passed.
  - **UI (`ReconciliationPanel.tsx`):** `ConfirmDialog` closes in `finally` on validation errors; cleared evidence sends `null` instead of keeping stale DB reference; inputs disable when unauthorized/`busy`; review note label highlights >=3-char requirement for `MOVEMENT_ONLY_QUALIFIED`; `BRS_STATEMENT` modal displays `Assurance Level`, `Closing Balance Source`, and timing quantity `'1'` when documented timing differences exist.
- **Verification on `1a44d2e` (`PASS`, 0 failed, 0 skipped, PG `17.11`):**
  - `npx --no-install prettier --check` (modified fix files) -> `EXIT=0`
  - `npx --no-install vitest run server/tests/unit/money.test.ts` -> `EXIT=0`, `1/1` file, `2/2` passed.
  - `npm test` -> `EXIT=0`, `37/37` files, `238/238` passed, `0` skipped.
  - `npm run test:server` -> `EXIT=0`, `38/38` files, `287/287` passed, `0` skipped.
  - `npm run typecheck`, `npm run lint`, `npm run check:secrets`, `git diff --check`, `.agent/skills/impeccable/scripts/impeccable.cmd detect --json src/pages/banking/ReconciliationPanel.tsx` (`[]`) -> `EXIT=0`.
- **Published Downstream Contracts (Cards `11` & `12`):**
  - `bank_reconciliations` exposes `assuranceLevel` (`'CLOSING_BALANCE_PROVED' | 'MOVEMENT_ONLY_QUALIFIED' | 'UNPROVED'`), `closingBalanceSource` (`'STATEMENT_LINES' | 'EXPLICIT_CONFIRMATION' | 'NONE'`), `statementEvidenceReference`, and `satisfiesCloseBalanceGate`; period close requires `CLOSING_BALANCE_PROVED` + `satisfiesCloseBalanceGate === true` unless `reconciliation.id === null`, `lineCount === 0`, `glDebit === 0n && glCredit === 0n && glClosing === 0n`.
  - Out-of-scope polish observations recorded for Card `12`: `InstitutionalVoucherMetaItem` lacks `valueBn` for live modal print-locale toggle; `Statement Matching` BRS modal value is English-only.
- **Next Eligible Cards:** `05 · Sales, purchase matching and collections`, `06 · Payroll eligibility and settlement`, `07 · Dated stock and production variance`, `08 · Asset disposal, preview and accounts`, `09 · Asset history, openings and batch recovery`, `10 · Monthly liabilities and branch scope`.

---

## Card 05 · Sales, purchase matching and collections

- **Status:** `REWORK` (**REOPENED at `dd9944b`** by whole-branch Superpowers audit — `allocateSalesReceipt` lacks `Idempotency-Key` protection at `server/src/routes/sales.ts:587-609` & `server/src/sales/receivablesService.ts:1077`, `computeSalesReceiptFingerprint` omits `writeOffAccountId` at `server/src/sales/receivablesService.ts:676-692`, and AP siblings `createSupplierAdvance` / `postPurchasePayment` replay keys without payload conflict checks at `server/src/purchases/supplierAdvanceService.ts:356-364` & `server/src/purchases/payablesService.ts:1476-1504`; prior review history preserved: `code-reviewer` `With fixes` on `3b5eda3..b7a6f55` -> `re-reviewer` `PASS` on `b7a6f55..c5f1a4f`, `2/2` Important and `4/4` Minor findings `ADDRESSED`, zero new breakage)
- **Commit SHAs:** `298870d57f38699dc0259dc8564dfc4135526aa4` + `b7a6f553b140be89595836f0a5cedf9b5104ab59` + `a144f41` + `c5f1a4f96e149e9888e87238a403fd6849fdf55a` (card range `3b5eda3..c5f1a4f`)
- **Changed paths (20 files across `3b5eda3..c5f1a4f`; untracked baseline files preserved; `0001..0032` and `defaultCoa.ts` untouched):**
  - Migrations & schema: `server/migrations/0033_p05_mfs_suspense_po_grn_and_dated_ar.up.sql`, `server/migrations/0033_p05_mfs_suspense_po_grn_and_dated_ar.down.sql`, `server/src/db/schema.ts`
  - Banking, MFS suspense & PDC: `server/src/banking/mfsWebhookService.ts`, `server/src/suspense/suspenseService.ts`, `server/src/banking/pdcService.ts`, `server/src/routes/banking.ts`, `src/banking/api.ts`
  - Purchases & 3-way matching: `server/src/purchases/purchaseService.ts`, `server/src/routes/purchases.ts`
  - Sales & dated AR: `server/src/sales/receivablesService.ts`, `server/src/routes/sales.ts`, `src/sales/api.ts`
  - Tests: `server/tests/unit/bankingP0.test.ts`, `server/tests/unit/payrollAndPurchasesP0.test.ts`, `server/tests/integration/migrations.test.ts`, `server/tests/integration/mfsWebhooks.test.ts`, `server/tests/integration/purchases.test.ts`, `server/tests/integration/sales.test.ts`, `server/tests/integration/reports.test.ts`
- **Fixture + Expected / Actual:**
  - **MFS unidentified receipt suspense & maker-checker clearance (`FLOW-002`, `mfsWebhooks.test.ts`):** Removed oldest-active-customer fallback (`mfsWebhookService.ts`); unlinked bKash webhook (`10000.00` BDT, `100` bps) auto-created/resolved `2195` (`control_subledger = 'SUSPENSE'`) and posted `DR 1112` `990000` / `DR 5190` `10000` / `CR 2195` `1000000` with `party_reference = NULL`, `settlementStatus = 'SUSPENSE_OPEN'`, zero new `sales_receipts` for oldest or target customer, open AR unchanged (`1000000`), and idempotent replay (`200 replayed: true`). Generic `POST /suspense/resolutions` & `/decide` rejected `409 MFS_SUSPENSE_USE_MFS_ALLOCATION`. Maker-checker `POST .../banking/mfs/webhooks/:id/allocations/request` -> checker `REJECT` (`SUSPENSE_OPEN`) -> Maker #2 re-request -> self-decide blocked `403 MFS_ALLOCATION_SELF_APPROVAL` -> independent `CONTROLLER` `APPROVE` transitioned `ALLOCATED_FROM_SUSPENSE`, posted `DR 2195 / CR 1120` (`clearingJournalId`), cleared `2195` balance to `0`, persisted `attachment_reference` (`BKASH-SLIP-002-SIGNED`) & `allocation_date = '2026-11-12'`, reconciled `ar-ageing` (`proof.agrees: true`, `differencePoisha: '0'`) on both `2026-11-10` and `2026-11-12`, blocked direct receipt reversal (`409 SALES_RECEIPT_MFS_MANAGED`), and blocked duplicate decide/request (`409 MFS_WEBHOOK_ALREADY_ALLOCATED`). Multi-invoice + residual unapplied allocation (`3000 + 2000` on `6000.00` BDT) left `100000` unapplied credit, `2195` net `0`, and `ar-ageing` `proof.agrees: true`; linked pre-invoice webhook (`valueDate < doc_date`) rejected `400 SALES_ALLOCATION_DATE_BEFORE_INVOICE`.
  - **Strict PO -> GRN -> 3-way Bill item/unit matching & DB trigger (`FLOW-004`, `purchases.test.ts`):** `createPurchaseOrder` enforced `item.unit` (`422 PO_ITEM_UNIT_MISMATCH`) and blank-unit rejection (`400 INVALID_LINE_UNIT`); `createGoodsReceivedNote` rejected item/unit mismatch with explicit or omitted `poLineId` (`422 GRN_PO_ITEM_MISMATCH`, `422 GRN_PO_UNIT_MISMATCH`), preferred open PO lines, rejected over-receipt (`422 GRN_EXCEEDS_PO_QUANTITY`), and resolved `poLineId` cleanly; `postPurchaseDocument` rejected mismatched item/unit bills (`422 PURCHASE_THREE_WAY_MATCH_FAILED`) and marked `BILLED` on valid match; direct SQL `INSERT INTO goods_received_note_lines` with mismatched `item_id` or `unit` rejected with PostgreSQL code `23514` (`validate_grn_line_po_identity()` trigger).
  - **Point-in-time AR & statement reconstruction (`FLOW-005`, `sales.test.ts`, `reports.test.ts`):** Persisted `allocation_date` on all `sales_receipt_allocations` inserts and enforced `receiptDate / allocationDate >= receipt_date` and `>= invoice.doc_date` (`400 SALES_ALLOCATION_DATE_BEFORE_RECEIPT`, `400 SALES_ALLOCATION_DATE_BEFORE_INVOICE`); unified `listOpenInvoices` and `getArAgeing` via `queryDatedOpenInvoices` (`al.allocation_date <= asOf`, `rev_j.posting_date > asOf`). August (`2026-08-31`) open invoices, AR ageing (`400000`), unapplied credit (`100000`), and statement closing (`400000`) remained invariant after September receipt (`2026-09-05`), dishonoured-cheque reversal (`2026-09-06`), late allocation (`2026-09-10`), write-off receipt (`2026-09-20`), and October write-off reversal (`2026-10-05`), with `proof.agrees === true` (`differencePoisha === '0'`) on every date and December reversal reflected on `RECEIPT_REVERSAL` / `WRITE_OFF_REVERSAL` lines. Updated `reports.test.ts` fixture (`allocation_date`) and December reversal AR proof (`novAr` retains `INV-2026-0004` in proof `agrees: true`; `decAr` excludes it in proof `agrees: true`).
  - **Migration `0033` parity (`migrations.test.ts`):** `33` forward migrations, idempotent re-run, `33`-step `down`/`up` rollback/reapply, populated `0028 -> 0033` backfill (`allocation_date` from `receipt_date`, `sales_receipt_allocations_append_only` re-enabled rejecting `UPDATE` `55000`, `mfs_webhook_events` `'ALLOCATED'`/`'LEGACY_UNLINKED'`, `validate_grn_line_po_identity()` trigger `23514`), clean schema/checksum/balance/grant parity, and `pg_dump`/`pg_restore` all passed.
- **Verification on `c5f1a4f` (`PASS`, 0 failed, 0 skipped, PG `17.11`):**
  - `npx --no-install prettier --check` (modified TS files) -> `EXIT=0`
  - `npm run typecheck`, `npm run lint`, `npm run check:secrets`, `git diff --check` -> `EXIT=0`
  - `npm test` -> `EXIT=0`, `37/37` files, `238/238` passed
  - `npm run test:server` -> `EXIT=0`, `38/38` files, `290/290` passed, `0` skipped
- **Published Downstream Contracts (Cards `06..15`):**
  - `mfs_webhook_events` tracks `settlement_status` (`'ALLOCATED' | 'SUSPENSE_OPEN' | 'ALLOCATION_PENDING_REVIEW' | 'ALLOCATED_FROM_SUSPENSE' | 'LEGACY_UNLINKED'`); MFS webhooks with no linked invoice post `DR Wallet / DR MDR / CR 2195` (`control_subledger = 'SUSPENSE'`, `operation: 'MFS_WEBHOOK_SUSPENSE'`) and must clear exclusively via `/banking/mfs/webhooks/:eventId/allocations/{request,decide}` (`operation: 'MFS_SUSPENSE_ALLOCATION'`). Generic `suspenseService` endpoints reject MFS-linked rows (`409 MFS_SUSPENSE_USE_MFS_ALLOCATION`) and `reverseSalesReceipt` rejects MFS-managed receipts (`409 SALES_RECEIPT_MFS_MANAGED`). Card `12` UI (`MfsSettlementStudioPanel.tsx`) should integrate the new `/banking/mfs/webhooks/:eventId/allocations/{request,decide}` endpoints and `bankingApi`.
  - Direct SQL fixtures inserting `sales_receipt_allocations` must supply `allocation_date` (`NOT NULL` enforced in `0033`); any `goods_received_note_lines` insert with `po_line_id` must match the PO's `item_id` (or normalized description) and normalized `unit` (`23514`).
  - `listOpenInvoices`, `getArAgeing`, and `getCustomerStatement` expose consistent dated point-in-time AR (`asOf` / period `rev_j.posting_date` + `allocation_date <= asOf`) without relying on wall-clock `created_at` or current status flags alone.
- **Next Eligible Cards:** `06 · Payroll eligibility and settlement`, `07 · Dated stock and production variance`, `08 · Asset disposal, preview and accounts`, `09 · Asset history, openings and batch recovery`, `10 · Monthly liabilities and branch scope`.

---

## Card 06 · Payroll eligibility and settlement

- **Status:** `REWORK` (**REOPENED at `dd9944b`** by whole-branch Superpowers audit — `postPayrollRun` and `disbursePayrollRun` at `server/src/payroll/payrollService.ts:2366,2462,2555` return unredacted `getPayrollRun` lines to `ACCOUNTANT` callers lacking `VIEW_PAYROLL_PII`, plus `src/pages/payroll/PayrollPage.tsx` empty per-channel settlement-date fallback; prior review history preserved: `code-reviewer` `CHANGES_REQUIRED` on `eba7612` -> `re-reviewer` `PASS` on `91e0ecc`, `3/3` Important + `4/4` Minor + Recommendation `ADDRESSED`, zero Critical/Important breakage)
- **Commit SHAs:** `eba76124e5ce026f811865b384433a652cb0d9f9` + `91e0ecc565f1a752b8c93904d44a1ca7b6d8a7c7` (card range `c5f1a4f..91e0ecc`)
- **Changed paths (12 files across `c5f1a4f..91e0ecc`; `0001..0033` and `defaultCoa.ts` untouched):**
  - Migrations & schema: `server/migrations/0034_p06_payroll_eligibility_snapshots_and_settlement.up.sql`, `server/migrations/0034_p06_payroll_eligibility_snapshots_and_settlement.down.sql`, `server/src/db/schema.ts`
  - Payroll, routes & statutory reporting: `server/src/payroll/payrollService.ts`, `server/src/routes/payroll.ts`, `server/src/reports/withholdingService.ts`, `server/src/reports/export.ts`
  - UI & client API: `src/payroll/api.ts`, `src/pages/payroll/PayrollPage.tsx`
  - Tests: `server/tests/unit/payrollAndPurchasesP0.test.ts`, `server/tests/integration/migrations.test.ts`, `server/tests/integration/payroll.test.ts`
- **Fixture + Expected / Actual:**
  - **Employment overlap, proration, batch-date bounds & effective-dated tax rules (`FIN-02` / `FLOW-006`, `payrollAndPurchasesP0.test.ts`, `payroll.test.ts`):** Added `payroll_employees.separation_date` (`separation_date >= joining_date`, invalid rejected `400 INVALID_SEPARATION_DATE`), strict UTC calendar-date validation (`isoDateToUtcDayNumber` rejecting rollover `'2027-02-31'` with `400 INVALID_DATE_FORMAT`), and batch-date-in-period checks (`400 PAYROLL_BATCH_DATE_OUTSIDE_PERIOD`). Active employment overlap excluded future Dec joiner (`BDT 40,000`) from Nov accrual (`BDT 10,000`, not `BDT 50,000`) and included in Dec (`BDT 50,000`); excluded pre-period leaver (`2026-10-31`) and prorated mid-period joiner (`2026-11-16`, `15/30` = `3,000,000` poisha) and `TERMINATED` mid-period leaver (`separation_date = '2026-11-15'`, `15/30` = `4,000,000` poisha) via `computeEmploymentProration` / `prorateAmountPoisha` (keeping Section 108 OT anchored to unprorated `fullBasic`). Added `payroll_tax_rule_versions` seeded with `'bd-ita-2023-fa-2024'` (`2024-07-01`) + `GET /payroll/tax-rules`; future FY `2027-07` run resolved company override `'bd-fy2027-custom'` (`tdsPoisha = '0'`) while `2026-11` stayed on `'bd-ita-2023-fa-2024'`.
  - **Immutable approval snapshots & historic gating (`FLOW-003`, `payroll.test.ts`, `withholdingService.ts`, `export.ts`):** `approvePayrollRun` captures canonical beneficiary/bank/MFS/e-TIN fields onto `payroll_run_lines` (`FROZEN_AT_APPROVAL`) with SHA-256 `payout_snapshot_hash` (`FROZEN`). Post-approval employee master edits (`nameEn`, `bankAccountNumber`, `bankRoutingNumber`, `mfsNumber`, `etin`, `paymentChannel` changed to `CASH`) left `beftn-128`, `beftn-csv`, and `mfs-csv` exports byte-for-byte identical, `GET /payroll/runs/:id`, Section 177 `SCHED_A_SALARY`, and Audit Pack Tab 7 (`Section 177 WHT Schedule`) faithful to `Original Bank Name` / `111122223333`, and disbursement routed `BANK` (`400 PAYROLL_CHANNEL_NOT_IN_RUN` on `CASH`, `200 DISBURSED` on `BANK + BKASH`). Draft overwrite reset run to `DRAFT` / `UNFROZEN` (`approvedBy = null`); pre-0034 `HISTORIC_UNKNOWN` runs blocked export with `409 PAYROLL_HISTORIC_SNAPSHOT_UNVERIFIED` and self-ack with `403` until independent checker posted `/acknowledge-historic-payout` (`HISTORIC_ACKNOWLEDGED`). DB triggers (`guard_payroll_run_line_snapshot_immutability`, `guard_payroll_run_line_posted_delete`) blocked frozen line mutations and `POSTED` line deletion with PostgreSQL `55000`.
  - **Explicit per-channel actual-date settlement & trial balance (`FIN-03` / `FLOW-007`, `payroll.test.ts`):** Removed oldest-bank & GL `1111` auto-create fallbacks; October 3-channel test explicitly settled `BANK`, `BKASH`, `NAGAD` totaling `17,450,000`. On Feb `2027-02` accrual (`70k` BANK + `30k` BKASH) followed by closed February, `{}` rejected `400`, single-account shorthand rejected `422 PAYROLL_CHANNEL_SETTLEMENTS_REQUIRED`, channel mismatches rejected `422 PAYROLL_FUNDING_CHANNEL_MISMATCH`, pre-accrual `2027-02-27` rejected `400 PAYROLL_SETTLEMENT_BEFORE_ACCRUAL`, and closed-Feb `2027-02-28` rejected `409`. Explicit settlement in open March (`2027-03-05`) against Bank B & bKash wallet cleared `2170` while leaving unused Bank A untouched, kept `trial-balance?from=2026-07-01&to=2027-02-28` at unpaid `2170` credit `10,000,000` (`Bank B`/`bKash` `0`) vs `to=2027-03-05` (`2170` `0`, `Bank B` credit `7,000,000`, `bKash` credit `3,000,000`), replayed `Idempotency-Key` with zero extra journals, rejected conflicting payload with `409 IDEMPOTENCY_KEY_CONFLICT`, and supported staggered 2-date partial settlement (`2027-05-02` `POSTED` with `3,000,000` remaining -> `2027-05-04` `DISBURSED` across 2 distinct journals).
  - **UI (`PayrollPage.tsx`, `src/payroll/api.ts`):** Added employee `Separation Date` field; switched `composerLines` / `composerTotals` / GL post gate / `openPayslipVoucher` to frozen `selectedRun.lines` & server totals once `status !== 'DRAFT'` and period-overlap/proration preview on draft; displayed `taxRuleVersion`, proration ratio badge, settled/remaining amounts, `Channel Settlement Ledger`, `Historic Snapshot Unverified` inline ack flow, aligned GL Preview (`5205`, `2141`, `2142`, `2170`), and upgraded Disburse Dialog with per-channel checkboxes, channel-matched funding selectors, per-channel settlement dates & payment references, removing all `1111` fallback text (`impeccable detect`: `[]`).
  - **Migration `0034` parity (`migrations.test.ts`):** `34` forward migrations, idempotent re-run, `34`-step `down`/`up` rollback/reapply, `0033 -> 0034` backfill to `HISTORIC_UNKNOWN`, `payroll_tax_rule_versions` seed check, `55000` snapshot update/delete trigger tests, populated `0028 -> 0034` parity, and `pg_dump`/`pg_restore` parity all passed.
- **Verification on `91e0ecc` (`PASS`, 0 failed, 0 skipped, PG `17.11`):**
  - `npx --no-install prettier --check`, `npm run typecheck`, `npm run lint`, `npm run check:secrets`, `git diff --check`, `.agent/skills/impeccable/scripts/impeccable.cmd detect --json src/pages/payroll/PayrollPage.tsx` (`[]`) -> `EXIT=0`
  - `npm run selfcheck:render`, `npm run selfcheck` -> ALL CHECKS PASSED, `EXIT=0`
  - `npm test` -> `EXIT=0`, `37/37` files, `239/239` passed, `0` skipped
  - `npm run test:server` -> `EXIT=0`, `38/38` files, `295/295` passed, `0` skipped
- **Published Downstream Contracts (Cards `07..15`) & Residual Review Notes:**
  - `disbursePayrollRun` (`POST /companies/:companyId/payroll/runs/:runId/disburse`) now requires explicit `settlementDate` and channel-compatible `bankAccountId` (or per-channel `settlements`); future callers/fixtures cannot rely on `1111` or oldest-bank fallbacks. `payroll_runs` rows with `payoutSnapshotStatus = 'HISTORIC_UNKNOWN'` require checker `/acknowledge-historic-payout` before BEFTN/MFS file exports.
  - Non-blocking Minor observations from `re-reviewer` logged for future UI/route polish (Card `12` / `13`):
    1. `PayrollPage.tsx`: clearing a per-channel settlement date in the Disburse Dialog (`channelDatesMap[ch] = ''`) falls back via `||` in `badDate`/`handleDisburse` instead of treating `''` as missing; in `DRAFT` preview, `savedLineMap.get(emp.id)?.periodDays` should check `selectedRun?.periodId === selectedPeriodId`; `loadData()`/`includeFestivalBonus` hydration on multi-period reload;
    2. `server/src/routes/payroll.ts:300,321,347,376`: mutation endpoints return `getPayrollRun` without forwarding `{ includeSensitivePii: auth.permissions.includes('VIEW_PAYROLL_PII') }`.
- **Next Eligible Cards:** `07 · Dated stock and production variance`, `08 · Asset disposal, preview and accounts`, `09 · Asset history, openings and batch recovery`, `10 · Monthly liabilities and branch scope`.

---

## Card 07 · Dated stock and production variance

- **Status:** `PASS` (`code-reviewer` `CHANGES_REQUIRED` on `91e0ecc..160e4fb` -> `re-reviewer` `PASS` on `160e4fb..0ba9dae`, `2/2` Important + `6/6` Minor findings `ADDRESSED`, zero new breakage)
- **Commit SHAs:** `160e4fba2bbceda8d68bd42bb47e654e7e07a750` + `efa2615` + `0ba9dae923471b84f4cd368242024a30a851f7f9` (card range `91e0ecc..0ba9dae`)
- **Changed paths (15 files across `91e0ecc..0ba9dae`; `0001..0034` and `defaultCoa.ts` untouched):**
  - Migrations & schema: `server/migrations/0035_p07_dated_stock_count_and_production_variance.up.sql`, `server/migrations/0035_p07_dated_stock_count_and_production_variance.down.sql`, `server/src/db/schema.ts`
  - Inventory, stock count, manufacturing & period close: `server/src/inventory/inventoryService.ts`, `server/src/inventory/stockCountService.ts`, `server/src/inventory/mushak43Service.ts`, `server/src/close/closeService.ts`, `server/src/routes/inventory.ts`
  - UI & client API: `src/inventory/api.ts`, `src/pages/inventory/InventoryPage.tsx`, `src/pages/inventory/StockCountPanel.tsx`, `src/pages/inventory/Mushak43Page.tsx`
  - Tests: `server/tests/integration/inventory.test.ts`, `server/tests/integration/mushak43Manufacturing.test.ts`, `server/tests/integration/migrations.test.ts`
- **Fixture + Expected / Actual:**
  - **Dated physical stock count cutoff, live-balance safety, GL tie-out & atomic reversal (`FLOW-001`, `inventory.test.ts`):** `GET /inventory/balances?asOf=...` and `createStockCountSession` reconstruct book quantity/value at effective `countDate` (or optional ISO+TZ `cutoffAt`) from `stock_movements`. On the exact `FLOW-001` scenario (`100` units `@ BDT 50.00` on `2025-11-01` -> `+20` units `@ BDT 50.00` GRN on `2025-11-11` -> physical count as of `2025-11-10` entered on `2025-11-12` with `countedQty = 100`), cutoff book stock resolved to `100.0000` (`500,000` poisha), producing `0` variance, zero journal/movement, and preserving live balance at `120.0000` (`600,000` poisha); non-zero backdated shortage (`countedQty = 95` on `2025-11-10`) posted `-5` units (`-25,000` poisha) and left live balance at `115.0000` (`575,000` poisha); backdated shortage exceeding subsequent live balance (`countedQty = 1` on `2025-11-10` after `2025-11-11` issue of `110`) rejected `409 STOCK_COUNT_NEGATIVE_LIVE_BALANCE` without mutating `stock_balances`; intraday `cutoffAt` isolated pre-cutoff vs post-cutoff same-day movements. Upfront period guard (`assertOpenInventoryPeriod`) blocked both zero-variance and non-zero counts in locked October (`409 PERIOD_NOT_OPEN`); rogue manual GL entry on `1310` blocked stock count (`409 INVENTORY_GL_OUT_OF_SYNC`) and failed `INVENTORY_CONTROL` close check until reversed; multi-item count posted a single consolidated balanced journal (`operation: 'STOCK_COUNT'`) and reversed atomically via both `POST /inventory/stock-counts/:sessionId/reverse` and `POST /inventory/commands/:commandId/reverse`, with `409 STOCK_COUNT_SUBSEQUENT_PERIOD_LOCKED` enforced on both backdated counts and backdated reversals when a subsequent period (`2025-12`) is `LOCKED`.
  - **Persisted per-ingredient Rule 21 production variance & immutable snapshots (`FLOW-008`, `mushak43Manufacturing.test.ts`):** `executeProductionBatch` enforces `assertOpenManufacturingPeriod` upfront (`409 PERIOD_NOT_OPEN` on locked period), persists header totals (`expected_bom_cost_poisha`, `actual_ingredient_cost_poisha`, `total_variance_poisha`, `max_price_drift_bps`, `price_drift_exceeded`, `price_drift_threshold_bps = 750`, `variance_snapshot_status = 'PERSISTED'`) and immutable `production_batch_ingredients` rows (`operation: 'MANUFACTURING_PRODUCTION_BATCH'`). When subsequent raw material receipts shifted weighted unit cost from `BDT 110.00` (`+10.00%`, `1000` bps, `priceDriftExceeded = true`) back to `BDT 100.00` (`0` bps), idempotent replay (`200 replayed: true`), `GET /production-batches/:id`, and `GET /production-batches` all returned the persisted `1000` bps / `priceDriftExceeded: true` and ingredient snapshot (`declaredRatePoisha: '10000'`, `actualUnitCostPoisha: '11000'`, `priceDriftBps: 1000`), while conflicting payloads on the same key rejected `409 IDEMPOTENCY_KEY_CONFLICT`.
  - **UI (`StockCountPanel.tsx`, `Mushak43Page.tsx`, `InventoryPage.tsx`, `src/inventory/api.ts`):** Added dated `asOf` balance sheet lookup, optional `cutoffAt` input & session subtitle, `'5215'` default variance account priority, stable per-draft idempotency nonces, `POST_TO_GL` / `REVERSE_POSTED_JOURNAL` action gating, modal-local `reversalError` `<ErrorBanner>` inside the reversal `<Dialog>`, and Mushak 4.3 Rule 21 price drift alert banner + desktop/mobile batch drift badges and `(Legacy estimate)` tags (`impeccable detect`: `[]`).
  - **Migration `0035` parity (`migrations.test.ts`):** `35` forward migrations, idempotent re-run, `35`-step `down`/`up` rollback/reapply, `0034 -> 0035` backfill (`stock_count_sessions.journal_id`, `stock_count_lines.cutoff_value_poisha`, `production_batches` `LEGACY_ESTIMATED` variance backfill), `55000` `guard_production_batch_ingredients_immutability` update/delete trigger tests, populated `0028 -> 0035` parity, and `pg_dump`/`pg_restore` parity all passed.
- **Verification on `0ba9dae` (`PASS`, 0 failed, 0 skipped, PG `17.11`):**
  - `npx --no-install prettier --check`, `npm run typecheck`, `npm run lint`, `npm run check:secrets`, `git diff --check`, `.agent/skills/impeccable/scripts/impeccable.cmd detect --json src/pages/inventory/StockCountPanel.tsx src/pages/inventory/Mushak43Page.tsx src/pages/inventory/InventoryPage.tsx` (`[]`) -> `EXIT=0`
  - `npm run selfcheck:render`, `npm run selfcheck` -> ALL CHECKS PASSED, `EXIT=0`
  - `npm test` -> `EXIT=0`, `37/37` files, `239/239` passed, `0` skipped
  - `npm --workspace @ledgervault/server run test -- --fileParallelism=false` -> `EXIT=0`, `38/38` files, `299/299` passed, `0` skipped
- **Published Downstream Contracts (Cards `08..15`):**
  - `closeService.ts` now includes the `INVENTORY_CONTROL` close check (`N/A` when a company has zero inventory activity and zero drift; fails if `getInventoryControlProof(asOf = period.end_date)` reports any GL/subledger account difference or `subledgerBalancesMatch === false`). Downstream close tests that post manual journals to inventory control accounts (`control_subledger = 'INVENTORY'`) must keep `stock_movements` and `stock_balances` reconciled.
  - `stock_count_sessions` posts one consolidated journal (`journal_id`) per count session (`operation: 'STOCK_COUNT'`) and reverses via `POST /companies/:companyId/inventory/stock-counts/:sessionId/reverse` (or `POST /companies/:companyId/inventory/commands/:commandId/reverse`); backdated count adjustments and reversals are blocked with `409 STOCK_COUNT_SUBSEQUENT_PERIOD_LOCKED` if any subsequent period (`start_date > effectiveDate`) is not `OPEN`.
  - `production_batches` persists immutable per-ingredient Rule 21 variance snapshots in `production_batch_ingredients` (`guard_production_batch_ingredients_immutability` raises PostgreSQL `55000` on `UPDATE`/`DELETE`).
- **Next Eligible Cards:** `08 · Asset disposal, preview and accounts`, `09 · Asset history, openings and batch recovery`, `10 · Monthly liabilities and branch scope`.

## Card 08 — Fixed asset disposal settlement and gain/loss (edit checkpoint)

- **Status:** `PARTIAL`. Base SHA `e966a2e9f0dd7dcf8dab63837b1b9bf761cc0a46`. Initial working tree clean. Card 03 PASS receipt covers the AST-008 collision contract.
- **Changed paths:** `src/pages/ledger/FixedAssetsPanel.tsx`, `server/src/ledger/fixedAssetService.ts`, `server/tests/integration/ledger.test.ts`, and this execution log.
- **Changes:** Use the bank master selected on the form and resolve its active BANK_MFS GL mapping on the server. Require an explicit active revenue account for gains and a separate active expense account for losses. The form explains the existing bank-master requirement for zero proceeds. Added a ledger regression covering distinct IDs, invalid/missing roles, Review 03 gain/loss journals, zero proceeds, and the audit event.
- **Checks so far:** The focused Vitest case reached the database setup before and after one local PostgreSQL startup retry. Both attempts reported `connect EACCES 127.0.0.1:55483` before executing the assertions. The disposable PostgreSQL 17 cluster started on retry and was stopped.
- **Resume point:** Run focused source checks. In a session with disposable PostgreSQL access, run the new disposal regression and the full `server/tests/integration/ledger.test.ts` selector. Verify the disposal form against the same distinct-ID fixtures. Then implement the remaining Card 08 depreciation, register and account-mapping evidence.

## Card 08 — Fixed asset disposal settlement and gain/loss (verification checkpoint)

- **Status:** `PARTIAL`. Base SHA `e966a2e9f0dd7dcf8dab63837b1b9bf761cc0a46`.
- **Changed paths:** `src/pages/ledger/FixedAssetsPanel.tsx`, `server/src/ledger/fixedAssetService.ts`, `server/tests/integration/ledger.test.ts`, and this execution log. Edits are local.
- **Focused verification:** `node --experimental-test-module-mocks --test <temporary disposal probe>` passed 8/8 using the actual disposal service with mocked database and journal boundaries. Confirmed bank-master resolution to the distinct GL ID, exact gain/loss/zero-proceeds journal inputs, audit invocation, and rollback for invalid or missing roles. An initial probe used a string for a database date and was corrected to use a Date. `npm.cmd run typecheck`, scoped ESLint on the three changed source/test paths, the UI detector (`[]`), and `git diff --check` exited 0.
- **Database and UI evidence pending:** `npx.cmd --no-install vitest run server/tests/integration/ledger.test.ts -t "posts fixed asset disposal gain and loss"` failed in setup on both attempts with `connect EACCES 127.0.0.1:55483`. On the one targeted retry, disposable PostgreSQL 17 started and was stopped cleanly after the run. The unfiltered Card 08 ledger selector was skipped after the same connection denial. The disposal form was not exercised in a browser. Full release suites were reserved.
- **Exact resume point:** Run `npx.cmd --no-install vitest run server/tests/integration/ledger.test.ts` with a reachable disposable PostgreSQL instance and exercise the disposal form using the fixture with distinct bank-master and GL IDs. Continue from `fixedAssetService.ts:runFixedAssetDepreciation` and `FixedAssetsPanel.tsx:deprPreview` for dated server preview/post parity, final-month WDV, future-acquisition exclusion and the straight-line residual. Wire the server summary into the register to prove fully depreciated holdings remain in totals. Finish fixed-asset cost/contra/expense mappings and the reviewed effective-dated rate source.

## Card 08 - Depreciation preview, register, account roles and rate policy (edit checkpoint)

- **Status:** `PARTIAL` pending acceptance verification. Base SHA `e966a2e9f0dd7dcf8dab63837b1b9bf761cc0a46`. Preserved the prior local disposal changes and both receipts.
- **Changed paths:** `server/src/ledger/fixedAssetService.ts`, `server/src/routes/fixedAssets.ts`, `src/ledger/api.ts`, `src/pages/ledger/FixedAssetsPanel.tsx`, `src/pages/ledger/LedgerPage.tsx`, `server/tests/integration/ledger.test.ts`, `server/tests/unit/fixedAssetDepreciation.test.ts`, and this log.
- **Changes:** Preview and posting share date, eligibility, calculation, and journal building. The form submits the preview token, and a changed plan is rejected before any asset mutation. The register consumes server totals and distinguishes each asset status. Registration, posting, and disposal validate cost, contra and expense roles. Single and batch registration require explicit mappings.
- **Rate source:** General class rates use the [Income Tax Act, 2023, Third Schedule, Part 1, paragraph 4](https://nbr.gov.bd/uploads/acts/Income_tax_act_2023.pdf), effective 2023-06-22 per the original gazette. Historical acquisitions outside that policy and special classes need an explicit override. Existing asset rates remain stored per asset. The run reports movement in carrying value minus tax WDV as tax depreciation less book depreciation.
- **Resume point:** Read the verification checkpoint below. Use the Card 08 ledger selector with a disposable PostgreSQL connection from the test process to verify actual journals, audit rows, and balances.

## Card 08 - Depreciation preview, register, account roles and rate policy (verification checkpoint)

- **Status:** `PARTIAL`. Implementation is local and the remaining acceptance evidence requires a working disposable PostgreSQL connection and browser fixture access. Base SHA `e966a2e9f0dd7dcf8dab63837b1b9bf761cc0a46`.
- **Changed paths:** `server/src/ledger/fixedAssetService.ts`, `server/src/routes/fixedAssets.ts`, `src/ledger/api.ts`, `src/pages/ledger/FixedAssetsPanel.tsx`, `src/pages/ledger/LedgerPage.tsx`, `server/tests/integration/ledger.test.ts`, `server/tests/unit/fixedAssetDepreciation.test.ts`, and this log.
- **Passed:** `npx.cmd --no-install vitest run server/tests/unit/fixedAssetDepreciation.test.ts` (8/8, mocked database/journal boundaries). Covered dated preview/post parity, final-month WDV of BDT 100, straight-line final charge BDT 128.58 and residual BDT 100, zero rates, tiny-cost rounding, future acquisitions, stale preview rejection, retained totals, distinct settlement IDs, gain/loss and zero proceeds. `npm.cmd run typecheck`, changed-file ESLint, the fixed asset UI detector (`[]`), and `git diff --check` exited 0.
- **Blocked:** `npx.cmd --no-install vitest run server/tests/integration/ledger.test.ts` collected 17 tests but executed zero. PostgreSQL 17 started on the disposable cluster, the runner returned `connect EACCES 127.0.0.1:55483` in setup, and the cluster stopped cleanly. The browser rejected opening the offline fixture under its local-file URL policy. Full release suites were reserved.
- **Exact resume point:** In an environment with disposable PostgreSQL access, rerun `npx.cmd --no-install vitest run server/tests/integration/ledger.test.ts` and confirm the two Card 08 integration cases, including actual journals, audit rows, and balances. Exercise the fixed-asset form in a reachable test app with separate bank-master and GL IDs. Record the evidence before marking Card 08 PASS or starting its dependent card. Tax-only movements after book exhaustion remain within Card 09.

## Card 09 - Interrupted asset import (edit checkpoint)

- **Status:** PARTIAL. Base SHA e966a2e9f0dd7dcf8dab63837b1b9bf761cc0a46. Local commands and writes confirmed. No prior Card 09 receipt. Card 08 is PARTIAL with database and browser evidence pending.
- **Changed paths:** server/src/ledger/fixedAssetService.ts, server/src/routes/fixedAssets.ts, server/tests/integration/ledger.test.ts, src/ledger/api.ts, src/pages/ledger/FixedAssetsPanel.tsx, and this log. Preserved existing local Card 08 work.
- **Changes:** Batch registration uses the existing tenant-unique asset code and an audited, versioned payload fingerprint. An identical retry returns the original asset ID without inserting a second registration. A changed row returns a conflict. The sheet preflights pasted values before sending and reports committed, rejected or unconfirmed, and pending rows.
- **Verification so far:** The regression's pre-edit run reached PostgreSQL setup and failed with connect EACCES 127.0.0.1:55489 before executing test assertions. The disposable instance stopped cleanly.
- **Resume:** Run focused checks and the full Card 09 selector on the one targeted PostgreSQL retry. Assess remaining independent work after checkpointing. Card 08 database evidence gates changes that depend on verified depreciation/disposal postings. Custody is separate.

## Card 09 - Interrupted asset import (verification checkpoint)

- **Status:** PARTIAL. Base SHA e966a2e9f0dd7dcf8dab63837b1b9bf761cc0a46. Interrupted-import implementation and focused checks are complete. Card 09 acceptance remains open.
- **Changed paths:** server/src/ledger/fixedAssetService.ts, server/src/routes/fixedAssets.ts, server/tests/integration/ledger.test.ts, server/tests/unit/fixedAssetImport.test.ts, src/ledger/api.ts, src/pages/ledger/FixedAssetsPanel.tsx, and this execution log.
- **Focused verification:** npx.cmd --no-install vitest run server/tests/unit/fixedAssetImport.test.ts server/tests/unit/fixedAssetDepreciation.test.ts passed 9/9 with mocked database boundaries. The import test verified canonical money replay, original asset ID recovery, conflicting payload rejection, and one registration/audit write. npm.cmd run typecheck, changed-file ESLint, fixed-asset UI detector ([]), and git diff --check passed. The import sheet was not exercised in a browser.
- **Database blocker:** The one targeted retry ran npx.cmd --no-install vitest run server/tests/integration/ledger.test.ts server/tests/integration/close.test.ts server/tests/integration/reports.test.ts. Disposable PostgreSQL 17 started and stopped cleanly. Socket connection was denied (connect EACCES 127.0.0.1:55490), so 0 of 41 tests ran. Full release suites were reserved.
- **Ruling:** The existing tenant-unique asset code is the import row identity. The existing registration audit event stores the versioned fingerprint in the same transaction. A retry from a new session must reuse the same asset code and payload. Rows from legacy or single-entry registrations intentionally cannot be claimed as an import replay.
- **Exact resume point:** Restore disposable PostgreSQL connectivity. Verify Card 08 journal, audit, balance, and distinct-ID browser evidence, then rerun the Card 09 selector and the import sheet's lost-response flow. Continue in server/src/ledger/fixedAssetService.ts at createFixedAsset, prepareDepreciation, runFixedAssetDepreciation, and disposeFixedAsset with dated opening/voucher and movement evidence, chronology/correction, register-to-GL tie and close review, and bounded 1,001-asset posting and recovery. Switch server/src/reports/incomeTaxService.ts to dated history once movement data exists and prove January re-export and tax-only depreciation. These posting and reporting slices depend on the pending Card 08 posting evidence. AST-010 custody remains separately selectable and requires its own UAT.

## Card 09 - Dated asset history, GL reconciliation and batch recovery (edit checkpoint)

- **Status:** PARTIAL pending verification. Base SHA e966a2e9f0dd7dcf8dab63837b1b9bf761cc0a46. The Card 08 verification gap is recorded separately from implementation, so this work uses the existing local Card 08 source.
- **Changed paths:** server/migrations/0036_p07b_fixed_asset_history.{up,down}.sql, server/src/db/schema.ts, server/src/ledger/{fixedAssetHistory,fixedAssetService,ledgerService}.ts, server/src/close/closeService.ts, server/src/reports/incomeTaxService.ts, server/src/routes/fixedAssets.ts, server/tests/{integration/ledger,integration/migrations,unit/fixedAssetDepreciation}.test.ts, src/ledger/api.ts, src/pages/ledger/FixedAssetsPanel.tsx, and this log.
- **Work:** Dated opening, acquisition, depreciation, disposal and correction evidence. Source voucher allocation guards, per-account and branch rollforward, audited close check, historical tax cutoff, independent book/tax eligibility, no-activity certificates, and atomic journal batches with stable replay. Custody is separate.
- **Verification so far:** PostgreSQL 17 single-user mode applied the forward migrations and queried the new dated balance function without socket access. Read the verification checkpoint for final results and remaining acceptance evidence.

## Card 10 - Monthly liabilities, branch scope and historical reversals (edit checkpoint)

- **Status:** PARTIAL pending post-edit verification. Base SHA `e966a2e9f0dd7dcf8dab63837b1b9bf761cc0a46`. Card 03 is PASS; upstream Card 09 remains PARTIAL locally, so Card 10 preserves all existing Card 08/09 edits (including `0036_*`, `fixedAsset*`, `schema.ts`, `closeService.ts`, `ledgerService.ts`, `FixedAssetsPanel.tsx`, `LedgerPage.tsx`, `migrations.test.ts`, `ledger.test.ts`, and `incomeTaxService.ts` `fixed_asset_balance_at` block) and keeps asset-based tax outputs gated on Card 09 PASS.
- **Changed paths (Card 10):** `server/src/compliance/calendarService.ts`, `server/src/routes/compliance.ts`, `server/src/reports/{types,registers,withholdingService,export,incomeTaxService}.ts`, `src/compliance/api.ts`, `src/pages/compliance/ComplianceCalendarPage.tsx`, `src/reports/api.ts`, `src/pages/reports/{ReportsPage,CorporateTaxItaPanel}.tsx`, `server/tests/integration/{complianceCalendar,reports,withholdingSection177}.test.ts`, and this log.
- **Work:**
  - FIN-04: Period-bounded monthly liability computation (`resolveEventWindow`, `computeWindowLiabilities`) across GL + period-attributed `purchase_withholding_liabilities`/`treasury_challan_items`, `FILED_SNAPSHOT` freeze preservation in `recordFilingAndAck`, `GET /companies/:companyId/compliance/events/export` CSV endpoint, Compliance Calendar CSV export & frozen-snapshot UI, and July 100,000 / August 200,000 poisha isolation test.
  - FIN-05 & FIN-06: Fixed `UNASSIGNED` branch scope resolution via `branchScopeTarget` and `addBranchExprFilter` across registers (`VAT_SALES_REGISTER`, `VAT_PURCHASE_REGISTER`, `WITHHOLDING_REGISTER`, AR/AP ageing, Mushak 6.5/6.8/6.10/6.2.1), itemized/unitemized treasury deposit attribution, blocked non-`ALL` branch scopes with `400 REPORT_BRANCH_SCOPE_UNSUPPORTED` on `VAT_RETURN_DRAFT`, `corporate-tax`, and `ita-section30-audit`, disabled branch controls on `COMPANY_ONLY_TABS` (`VAT_RETURN_DRAFT`, `CORPORATE_TAX`) in UI, consolidated badge on `CorporateTaxItaPanel`, and bounded `cash_bills_amount`/`cash_bills_count` by `pp.payment_date <= $3::date` + reversal cutoff.
  - FIN-07: Preserved historical withholding liabilities reversed after period cutoff across `WITHHOLDING_REGISTER`, CSV export, `generateSection177Return`, and Audit Pack Tab 7 (`Section 177 WHT Schedule`), and replaced hardcoded Tab 7 reconciliation with register + GL control (`2130`/`2140`/`2141`/tax policy) proof emitting `'RECONCILED'`, `'UNRECONCILED — CONTROL ACCOUNTS UNMAPPED'`, or `'UNRECONCILED — CONTROL VARIANCE'`.
- **Verification so far:** Pre-edit baseline integration suites and Impeccable context check ran prior to final test edits; full post-edit Card 10 test, typecheck, ESLint, Impeccable detect, and `git diff --check` follow next.

## Card 09 - Completeness verification (2026-11-24)

- **Status:** PARTIAL. Base SHA e966a2e9f0dd7dcf8dab63837b1b9bf761cc0a46. Verified the existing checkout against the roadmap and Review 03. The checklist remains open. No product code changed.
- **Fresh pass:** npx.cmd --no-install vitest run server/tests/unit/fixedAssetDepreciation.test.ts server/tests/unit/fixedAssetImport.test.ts passed 12/12. These tests cover arithmetic, independent tax depreciation after book exhaustion, the 1,001-asset split, rollback on a later-journal error at the mocked boundary, and import replay. git diff --check exited 0.
- **Integration blocked:** npx.cmd --no-install vitest run server/tests/integration/ledger.test.ts server/tests/integration/close.test.ts server/tests/integration/reports.test.ts started against the disposable cluster, but connect EACCES 127.0.0.1:55490 blocked all three setup hooks. Zero of 46 tests ran. PostgreSQL stopped cleanly.
- **Acceptance gaps:** The current integration sources include historical register replay, BDT 120,000 over six charges and the BDT 2,000 disposal gain, the 1,001-asset run, and import replay. Coverage is still needed for an approved fixed-asset opening voucher through signed close, actual PostgreSQL rollback after a later journal fails, the exact January corporate-tax export after February depreciation and March disposal, and the browser import retry. The BDT 11,000 disposal tax split is also absent from the disposal fixtures. Card 08 is still PARTIAL. AST-010 custody UAT is separately selectable.
- **Resume:** Fill the listed acceptance coverage, then run the roadmap integration selector with reachable disposable PostgreSQL and exercise the import and disposal flows in a reachable browser fixture. Record the results before closing Card 09.
- **Typechecks:** Both frontend TypeScript commands exited successfully (the chained npm script advanced to the server step). The direct server TypeScript command exited 0.

## Card 10 - Monthly liabilities, branch scope and historical reversals (verification checkpoint)

- **Status:** PARTIAL. Base SHA `e966a2e9f0dd7dcf8dab63837b1b9bf761cc0a46`. All independent Card 10 (`FIN-04`, `FIN-05`, `FIN-06`, `FIN-07`) backend, export, test, typecheck, ESLint, and static UI checks pass on disposable PostgreSQL; asset-based tax outputs remain gated on upstream Card 09 (`PARTIAL` locally), and live browser UI execution of Compliance Calendar & Reports tabs has not been run yet.
- **Changed paths (Card 10):** `server/src/compliance/calendarService.ts`, `server/src/routes/compliance.ts`, `server/src/reports/{types,registers,withholdingService,export,incomeTaxService}.ts`, `src/compliance/api.ts`, `src/pages/compliance/ComplianceCalendarPage.tsx`, `src/reports/api.ts`, `src/pages/reports/{ReportsPage,CorporateTaxItaPanel}.tsx`, `server/tests/integration/{complianceCalendar,reports,withholdingSection177}.test.ts`, and this log (Card 08/09 local changes preserved intact).
- **Commands & results (post-final-edit):**
  - `npx --no-install vitest run server/tests/integration/complianceCalendar.test.ts server/tests/integration/reports.test.ts server/tests/integration/withholdingSection177.test.ts` -> exit 0, 3 passed (3), 33 passed (33) (`complianceCalendar` 9/9 incl. FIN-04 July 100,000 / August 200,000 poisha + freeze + period challan netting + CSV; `reports` 18/18 incl. FIN-05 `Branch A + Branch B + UNASSIGNED === ALL` + blocked VAT 9.1 + Note 29, FIN-06 blocked branch `corporate-tax`/`ita-section30-audit` + July/August payment cutoff, FIN-07 July-reversed June WHT register/CSV/Audit Pack Tab 7 + `'RECONCILED'` / `'UNRECONCILED — CONTROL VARIANCE'`; `withholdingSection177` 6/6 incl. FIN-07 June TDS reversed in July).
  - `npx --no-install vitest run server/tests/unit/emailAndExport.test.ts` -> exit 0, 1 passed (1), 18 passed (18).
  - `npm run typecheck` -> exit 0 (`typecheck:app`, `tsconfig.test.json`, `@ledgervault/server`).
  - `npx --no-install eslint` on all 15 changed Card 10 files -> exit 0 (0 errors, 0 warnings).
  - `.\.agent\skills\impeccable\scripts\impeccable.cmd detect --json src/pages/compliance/ComplianceCalendarPage.tsx src/pages/reports/ReportsPage.tsx src/pages/reports/CorporateTaxItaPanel.tsx` -> exit 0, `[]`.
  - `git diff --check` -> exit 0 (no whitespace errors).
- **Exact resume point:** Complete Card 09 verification to `PASS` for asset-based tax outputs (`fixed_asset_balance_at` downstream tax schedules), then run a live browser check of Compliance Calendar (July 100,000 / August 200,000 poisha, frozen snapshot badge, CSV export) and Reports (disabled branch controls on `VAT_RETURN_DRAFT` & `CORPORATE_TAX`) before promoting Card 10 to `PASS`.

## Card 11 - Report integrity, snapshot consistency, claims and reproducibility (edit checkpoint)

- **Card & slice:** Card 11 — Report integrity, snapshot consistency (`REP-001`), honest source/version/IFRS 18/BIN/hash_version provenance (`REP-002`, `FIN-08`), exact signed large poisha precision (`REP-003`), draft/partial disclosure & reproducible issued evidence (`FIN-07`).
- **Base SHA:** `e966a2e9f0dd7dcf8dab63837b1b9bf761cc0a46`
- **Changed & added paths (Card 11 scope; preserving Cards 01–06 and uncommitted Card 08/09/10 edits):**
  - `server/src/db/transaction.ts`
  - `server/src/reports/templates.ts`
  - `server/src/reports/export.ts`
  - `server/src/reports/issuedEvidenceService.ts` (new; uses append-only `audit_events` to avoid colliding with Card 09's uncommitted `0036` migration)
  - `server/src/reports/withholdingService.ts`
  - `server/src/routes/reports.ts`
  - `src/core/money.ts`
  - `src/core/import-export/xlsxEngine.ts`
  - `src/pages/reports/ReportPrintModal.tsx`
  - `server/tests/unit/emailAndExport.test.ts`
  - `tests/money-invariants.test.ts`
  - `tests/reports-render-smoke.test.ts`
  - `server/tests/integration/withholdingSection177.test.ts`
  - `server/tests/integration/reports.test.ts`
- **Verification / skip status:** Focused post-edit verification (unit tests, money invariants, SSR render smoke, `reports` + `withholdingSection177` integration suites, `npm run typecheck`, scoped `eslint`, Impeccable detect, and `git diff --check`) pending next step.
- **Status:** `PARTIAL`
- **Exact resume point:** Execute Card 11 focused test suites, typecheck, scoped lint, Impeccable check, and `git diff --check`, fix any failures, and append the verification checkpoint.

## Card 11 - Report integrity, snapshot consistency, claims and reproducibility (verification checkpoint)

- **Card & slice:** Card 11 — Report integrity, snapshot consistency (`REP-001`), honest source/version/IFRS 18/BIN/hash_version provenance (`REP-002`, `FIN-08`), exact signed large poisha precision (`REP-003`), draft/partial disclosure & reproducible issued evidence (`FIN-07`).
- **Base SHA:** `e966a2e9f0dd7dcf8dab63837b1b9bf761cc0a46`
- **Changed & added paths (Card 11 scope; preserving Cards 01–06 and uncommitted Card 08/09/10 edits):**
  - `server/src/db/transaction.ts`
  - `server/src/reports/templates.ts`
  - `server/src/reports/export.ts`
  - `server/src/reports/issuedEvidenceService.ts` (new; uses append-only `audit_events` to avoid colliding with Card 09's uncommitted `0036` migration)
  - `server/src/reports/withholdingService.ts`
  - `server/src/routes/reports.ts`
  - `src/core/money.ts`
  - `src/core/import-export/xlsxEngine.ts`
  - `src/pages/reports/ReportPrintModal.tsx`
  - `server/tests/unit/emailAndExport.test.ts`
  - `tests/money-invariants.test.ts`
  - `tests/reports-render-smoke.test.ts`
  - `server/tests/integration/withholdingSection177.test.ts`
  - `server/tests/integration/reports.test.ts`
  - `docs/superpowers/plans/2026-11-22-release-recovery/EXECUTION_LOG.md`
- **Commands & results (all run after final code/test edits):**
  - `npx --no-install vitest run server/tests/unit/emailAndExport.test.ts tests/money-invariants.test.ts tests/reports-render-smoke.test.ts` -> exit 0, `3 passed (3)` (`36/36`: `money-invariants` 9/9, `reports-render-smoke` 6/6 including `ReportPrintPreviewSheet` SSR disclosures & signed `±9,007,199,254,740,993` poisha, `emailAndExport` 21/21).
  - `npx --no-install vitest run server/tests/integration/reports.test.ts server/tests/integration/withholdingSection177.test.ts` -> exit 0, `2 passed (2)` (`29/29` on disposable PG: `reports.test.ts` 22/22 covering `REP-001` concurrent mid-export write exclusion, `REP-002`/`FIN-08` per-sheet Row-2 provenance + missing BIN/TIN + `2027-01-01` IFRS 18 cutoff + `FULL_LINE_IDENTITY_V2` labels, `REP-003` exact `±9,007,199,254,740,993` poisha across API/CSV/XLSX, and `FIN-07` issued version amendment lineage + pre-amendment Audit Pack/CSV reproduction + tenant isolation; `withholdingSection177.test.ts` 7/7 including Card 11 submit reproduction).
  - `npm run typecheck` -> exit 0 (`typecheck:app` including `tsconfig.test.json`, plus `typecheck:server`).
  - `npx --no-install eslint` on all 14 Card 11 source/test files -> exit 0 (0 errors, 0 warnings).
  - `.\.agent\skills\impeccable\scripts\impeccable.cmd detect --json src/pages/reports/ReportPrintModal.tsx` -> exit 0, `[]`.
  - `git diff --check` -> exit 0 (no whitespace errors).
- **Status:** `PARTIAL`
- **Exact resume point:** Promote Card 09 and Card 10 from `PARTIAL` to `PASS` (closing asset-schedule Tab 5 PPE/WDV dependencies), run full release test suite plus `payroll.test.ts` PII redaction check and live browser print-preview inspection of `ReportPrintModal`, and obtain qualified accounting/tax counsel sign-off on report wording before promoting Card 11 to `PASS`.

## Card 12 - Slice 1: Save/exit, unavailable queues and scoped balance assurance (edit checkpoint)

- **Card & slice:** Card 12 (`P09 · 04 UX-01–11`) — Slice 1: `UX-01` setup save/exit & unsaved-state integrity, `UX-02` dashboard queue source tracking & missing-section retry, `UX-03` removal of unconditional footer balance assurance & addition of scoped Trial Balance verification.
- **Base SHA:** `e966a2e9f0dd7dcf8dab63837b1b9bf761cc0a46`
- **Changed & added paths (Card 12 Slice 1 scope; preserving Cards 01–06 and uncommitted Card 08–11 edits):**
  - `src/pages/setup/setupExit.ts` (new)
  - `src/pages/setup/CompanySetupPage.tsx`
  - `src/pages/setup/CompanyProfileStep.tsx`
  - `src/pages/setup/CompanySettingsStep.tsx`
  - `src/pages/setup/ChartOfAccountsStep.tsx`
  - `src/pages/setup/OpeningBalancesStep.tsx`
  - `src/pages/setup/BankAccountsStep.tsx`
  - `src/pages/setup/FiscalYearStep.tsx`
  - `src/pages/dashboard/dashboardData.ts`
  - `src/pages/dashboard/DashboardPage.tsx`
  - `src/shell/ProductionShell.tsx`
  - `src/pages/ledger/trialBalanceProof.ts` (new)
  - `src/pages/ledger/TrialBalancePanel.tsx`
  - `src/pages/reports/ReportsPage.tsx` (strictly `TRIAL_BALANCE` section; Card 10 edits preserved)
  - `tests/card12-slice1.test.ts` (new)
  - `tests/dashboard.test.ts`
  - `tests/shell-render.test.ts`
- **Verification / skip status:** Post-edit focused Vitest tests, TypeScript check, ESLint on changed files, `selfcheck:render`, Impeccable detector, `git diff --check`, and browser verification pending next step.
- **Status:** `PARTIAL`
- **Exact resume point:** Run focused verification suites, static checks, Impeccable detector, and live browser checks (EN/BN, keyboard, 320px/360×800, 200% zoom), fix any findings, and append the verification checkpoint before Card 12 Slice 2 (`UX-04–11`).

## Card 12 - Slice 1: Save/exit, unavailable queues and scoped balance assurance (verification checkpoint)

- **Card & slice:** Card 12 (`P09 · 04 UX-01–11`) — Slice 1: `UX-01` setup save/exit & unsaved-state integrity, `UX-02` dashboard queue source tracking & missing-section retry, `UX-03` removal of unconditional footer balance assurance & addition of scoped Trial Balance verification.
- **Base SHA:** `e966a2e9f0dd7dcf8dab63837b1b9bf761cc0a46`
- **Changed & added paths (17 Card 12 Slice 1 files; preserving Cards 01–06 and uncommitted Card 08–11 edits):**
  - `src/pages/setup/setupExit.ts` (new — `SetupStepHandle`, `isCompanyProfileDirty`, `validateCompanyProfileForm`, `coordinateSetupExit`)
  - `src/pages/setup/CompanySetupPage.tsx` (dirty-state header badge, `beforeunload` guard, `Save changes and exit setup` handler with clean/save/blocked coordination, `Exit without saving` fallback after blocked exit, step-switch Save/Discard/Continue dialog)
  - `src/pages/setup/CompanyProfileStep.tsx`, `src/pages/setup/CompanySettingsStep.tsx`, `src/pages/setup/ChartOfAccountsStep.tsx`, `src/pages/setup/OpeningBalancesStep.tsx`, `src/pages/setup/BankAccountsStep.tsx`, `src/pages/setup/FiscalYearStep.tsx` (forward `SetupStepHandle`, dirty reporting, inline field validation & focus retention on failure)
  - `src/pages/dashboard/dashboardData.ts`, `src/pages/dashboard/DashboardPage.tsx` (explicit 19-source status map, `deriveApprovalQueue`, `canShowAllClear`, `getFailedSourceKeys`, `deriveCloseReadinessSummary`, `retryMissingSections`, `activeCompanyIdRef` stale-response guard, Review 04 copy)
  - `src/shell/ProductionShell.tsx` (removed unconditional `Books balanced in real time · Ready for review` footer claim)
  - `src/pages/ledger/trialBalanceProof.ts` (new — `formatTrialBalanceVerification` EN/BN scoped verification & signed large-amount formatting)
  - `src/pages/ledger/TrialBalancePanel.tsx`, `src/pages/reports/ReportsPage.tsx` (`TRIAL_BALANCE` scoped verification banner & independent close-readiness link/note; clears stale trial balance on error/company switch)
  - `tests/card12-slice1.test.ts` (new), `tests/dashboard.test.ts`, `tests/shell-render.test.ts`
  - `docs/superpowers/plans/2026-11-22-release-recovery/EXECUTION_LOG.md`
- **Commands & results (all run after final code/test edits):**
  - `npx --no-install vitest run tests/card12-slice1.test.ts tests/dashboard.test.ts tests/shell-render.test.ts tests/design-system-purity.test.ts tests/render-smoke.test.ts tests/reports-render-smoke.test.ts` -> exit 0, `6 passed (6)`, `37 passed (37)` (`dashboard` 8/8, `design-system-purity` 2/2, `card12-slice1` 6/6, `shell-render` 2/2, `reports-render-smoke` 6/6, `render-smoke` 13/13; 0 failed, 0 skipped).
  - `npm run typecheck` -> exit 0 (`typecheck:app` + `tsconfig.test.json` + `@ledgervault/server`).
  - `npx --no-install eslint` on all 17 changed/added Slice 1 files -> exit 0 (0 errors, 0 warnings).
  - `npm run selfcheck:render` -> exit 0 (`4/4` PASS: `sign-in entry`, `protected app entry`, `marketing landing`, `authenticated shell`).
  - `.agent/skills/impeccable/scripts/impeccable.cmd detect --json` on all 11 changed TSX files -> exit 0, `[]`.
  - `git diff --check` -> exit 0.
- **Browser check (`http://127.0.0.1:3000`, Vite dev server stopped cleanly after check; backend API offline so authenticated `/app` dashboard/setup/trial-balance routes could not be logged into):**
  - Host-verified origin `http://127.0.0.1:3000` (`latest_screenshot`: `C:/Users/User/.gemini/antigravity/brain/2efb4e04-020a-4c7d-a184-8e23c0a39e24/browser_evidence/fb89f129-bb7c-4de2-a177-4359d2b898e1/final_step_43.png`).
  - Checked `/login`, `/app/home` (identity-service fallback), and `/` (`#contact`) in `en-BD` and `bn-BD`, keyboard Tab focus rings & Escape on demo modal, and viewports `360×800`, `320×800`, and `640×800` (200% zoom equivalent): zero uncaught console errors, zero horizontal overflow (`body` width `<= viewport` across all tested widths), and zero `Books balanced in real time` / `Ready for review` / `তাৎক্ষণিক সুষম খতিয়ান` strings.
  - Gaps/skips: Authenticated `/app/setup`, `/app` dashboard queue-failure/recovery, `/app/ledger?tab=TRIAL_BALANCE`, and live `@media print` emulation (`page.emulateMedia()` unsupported in browser sandbox; active `@media print` A4 rules inspected in loaded stylesheet) require live backend + disposable DB session.
- **Status:** `PARTIAL`
- **Exact resume point:** Execute Card 12 Slice 2 (`UX-04` locale continuity & localized root/guard recovery, `UX-05` mobile drawer modal focus containment, `UX-06` partial register print scope header/actions, `UX-07` Bangla accessible names & numerals, `UX-08` plain-language close handoff, `UX-09` demo re-entry, `UX-10` `/contact` footer route, `UX-11` reactive expired-session locale), then run the authenticated 9-journey UAT (including Slice 1 live setup save/exit, dashboard unavailable-queue retry, and trial balance verification) across EN/BN, 320px/360×800, 200% zoom, keyboard, A4 monochrome print, and client switch against a running backend + disposable DB before marking Card 12 `PASS`.

---

## Card 13 - Synthetic staging, recovery and governance (edit checkpoint)

- **Card & slice:** Card 13 (`P10 · 02 TEN-005, COMM-001 · 06`) — Scoped portable tenant exit export, DB TLS/production config hardening, CI `postgresql-client-16` parity, repeatable populated-upgrade/encrypted-restore/HTTPS+SMTP staging & Review-06 load-profile rehearsal scripts, and public claims / operations / support / release-checklist governance alignment.
- **Base SHA:** `cf9bee14fd3aaa10f644ba9c0273028db8d0adf7` (clean working tree on `release-recovery/2026-11-22`; Cards 01–12 and untracked `GEMINI.md` / `docs/reviews/69b20bf/` preserved untouched; migrations `0001..0036` untouched).
- **Changed & added paths (17 Card 13 files):**
  - Scoped tenant exit & tests: `server/src/audit/tenantExitService.ts` (new), `server/src/routes/audit.ts`, `server/tests/integration/tenantExit.test.ts` (new)
  - Production TLS/origin/SMTP hardening & CI: `server/src/config.ts`, `server/src/db/pool.ts`, `server/tests/unit/config.test.ts`, `.github/workflows/ci.yml`
  - Staging recovery & load drills: `scripts/staging-recovery-rehearsal.mjs` (new), `scripts/staging-load-profile.mjs` (new), `package.json`
  - Governance claims & operational docs: `src/marketing/pages/SecurityPage.tsx`, `src/marketing/pages/LegalPage.tsx`, `tests/marketing-governance.test.ts` (new), `docs/OPERATIONS.md`, `docs/SUPPORT_PLAYBOOK.md`, `docs/RELEASE_CHECKLIST.md`, `docs/superpowers/plans/2026-11-22-release-recovery/CARD_13_EVIDENCE.md` (new)
- **Verification / skip status:** Post-final-edit verification run across all Card 13 tests, Impeccable detector, all 15 Review-06 gates, `drill:staging-recovery`, `drill:load-profile`, and `npm audit --omit=dev` (see verification checkpoint below).

## Card 13 - Synthetic staging, recovery and governance (verification checkpoint)

- **Card & slice:** Card 13 (`P10 · 02 TEN-005, COMM-001 · 06`) — Full local staging, encrypted recovery, tenant exit, load-profile, and governance verification on `cf9bee1` + local Card 13 edits.
- **Base SHA:** `cf9bee14fd3aaa10f644ba9c0273028db8d0adf7`
- **Evidence Pack:** `docs/superpowers/plans/2026-11-22-release-recovery/CARD_13_EVIDENCE.md`
- **Commands & results (all run after final code/test/doc edits on PG `17.11`):**
  - Card 13 focused tests: `npx --no-install vitest run server/tests/unit/config.test.ts server/tests/integration/tenantExit.test.ts` -> exit 0 (`2/2` files, `7/7` passed, `0` skipped); `npx --no-install vitest run tests/marketing-governance.test.ts` -> exit 0 (`1/1` file, `2/2` passed); `.agent/skills/impeccable/scripts/impeccable.cmd detect --json src/marketing/pages/SecurityPage.tsx src/marketing/pages/LegalPage.tsx` -> exit 0 (`[]`); `prettier --check` on all 16 Card 13 source/test/doc files -> exit 0.
  - Staging recovery drill (`npm run drill:staging-recovery`): exit 0 (`22.99s`) — verified `dist/index.html` (`a6720039...`) & `server/dist/index.js` (`5eedf9dc...`) digests with zero `localhost` URLs; populated `0028 -> 0036` upgrade + idempotent rerun (`0` drift); AES-256-GCM encrypted offsite backup (`760,007` B) & restore to isolated target (`dump=534ms`, `restore=3,739ms`, `totalRTO=5,135ms`) with `0` balance/grant/hash-chain drift; least-privilege runtime role `42501` DDL block; local HTTPS (`staging.fintuity.test`) smoke + `HttpOnly; Secure; SameSite=Lax` cookies + loopback SMTP invite -> accept -> revoke (`200 -> 404`); scoped tenant exit (`13,755` B, `206ms`, SHA-256 `bf9a3977...`, Accountant PII redacted); `27` Pino log lines audited with 0 leaks.
  - Load profile drill (`npm run drill:load-profile`): exit 0 (`153.45s`) — SME (`5` VU, `10,000` journals, `300` assets): `150/150` OK (`p50=13.90ms`, `p95=168.96ms`, `max=22,681.77ms`, `trialBalanceConsistentVariants=1`); Practice (`25` VU, `50` clients, `1,001` assets): `100/100` OK (`p95=559.14ms`, `max=615.77ms`); 1,001-asset depreciation `preview=57ms`, `firstRun=3,379ms`, `replay=8ms` (`persistedRunCount=1`); `180 MB` RSS / `54 MB` heap.
  - Review-06 15 gates: `check:secrets` (`EXIT=0`, `2.68s`), `typecheck` (`EXIT=0`, `103.98s`), `lint` (`EXIT=0`, `35.32s`), `format:check` (`EXIT=1` on 25 non-Card-13/untracked files; Card 13 files clean), `npm test` (`EXIT=1`, `266/268`, 2 pre-existing `cf9bee1` Card 09/11 drift failures in `statutoryTaxP0.test.ts`), `test:server --fileParallelism=false` (`EXIT=1`, `328/331`, 0 skipped, 3 pre-existing `cf9bee1` failures: `ledger.test.ts:1810` `tax_wdw_poisha` + `statutoryTaxP0.test.ts`), clean disposable `migrate` (`36` applied `3.22s`, rerun `0` applied `0.66s`) + `migrate:status` (`36/36 APPLIED` `0.69s`), `selfcheck` (`EXIT=0`, `4.54s`), `selfcheck:render` (`EXIT=0`, `2.59s`), `drill:backup-restore` (`EXIT=0`, `14.72s`, `36` migrations, `100` tables), `VITE_PUBLIC_SITE_URL=https://staging.fintuity.test npm run build` (`EXIT=0`), `check:bundle` (`EXIT=0`, `122` chunks), `check:built-security` (`EXIT=0`, `13` checks), `build:server` (`EXIT=0`), `npm audit --omit=dev --audit-level=high` (`EXIT=0`; 2 moderate `glob`/`minimatch`), `git diff --check` (`EXIT=0`).
- **Status:** `PARTIAL`
- **Blockers / Open Prerequisites:** (1) External HTTPS cloud staging + managed DB `DB_SSL=require` + `DB_SSL_CA_FILE` verification; (2) GitHub CI execution on `postgres:16.15-alpine` + container image scan (Docker absent locally); (3) Live SMTP provider + live monitoring/alerts; (4) Upstream Cards 08–12 `PASS` & fixing `cf9bee1` test regressions (`ledger.test.ts:1810` `tax_wdw_poisha` and `statutoryTaxP0.test.ts` L440/722) before integrated-candidate acceptance; (5) Management/legal/CA sign-offs on legal terms, retention schedule, entity particulars, RPO/RTO SLA (`15 min / 4 h` remain proposals), and named owners in `docs/SUPPORT_PLAYBOOK.md`.
- **Exact resume point:** Reopen and resolve Cards 08–12 to `PASS` (including `ledger.test.ts:1810` and `statutoryTaxP0.test.ts`), then run GitHub Actions CI (`postgres:16.15-alpine`) + container image scan, deploy to the authorized external HTTPS staging host with live SMTP/monitoring/DB TLS, re-run `drill:staging-recovery` / `drill:load-profile` / 15 gates on the integrated candidate, and obtain named human/legal/tax sign-offs before promoting Card 13 to `PASS` and proceeding to Card 14.

---

## Card 09 & Card 11 - Reconciliation of remaining `cf9bee1` upstream test failures

- **Base / Reconciled SHA:** `cf9bee14fd3aaa10f644ba9c0273028db8d0adf7` -> `b56da38c19db01fd7bd519e7915b89c506635171` (`release-recovery/2026-11-22`)
- **Changed paths (test-only; zero changes to Cards 01–07 or Card 13 runtime contracts):**
  - `server/tests/integration/ledger.test.ts` (L1811: fixed `tax_wdw_poisha` -> `tax_wdv_poisha` column typo in the 1,001-asset depreciation batch test)
  - `server/tests/unit/statutoryTaxP0.test.ts` (completed `verifyCompanyJournalHashChain` `JournalHashChainVerificationDto` mock fields, exposed `client` from `createMockDb`, updated `loadTaxLiveFacts` SQL assertions to verify Card 09 `fixed_asset_balance_at($1, $3::date)`, `dr.reversed_at IS NULL`, `a.acquisition_date <= $3::date`, and `missing_history: 0`, and updated `getStatementDrillDown` assertions to verify Card 11 `REPEATABLE READ READ ONLY` snapshot `PoolClient` handoff + `FULL_LINE_IDENTITY_V2` propagation)
- **Fixture + Expected / Actual:**
  - `server/tests/integration/ledger.test.ts` (`posts 1,001 asset movements as one resumable run with two bounded journals`): Expected 2 bounded journals (`1000` + `1` assets, `2,000,000` + `2,000` poisha) + idempotent replay on PG `17.11`. Actual: PASS (`20/20` tests in `ledger.test.ts`, `4,746ms` for 1,001-asset case).
  - `server/tests/unit/statutoryTaxP0.test.ts`: Expected `11/11` unit tests pass against Card 09 `fixed_asset_balance_at` SQL and Card 11 `withReadOnlySnapshot` `PoolClient` call. Actual: PASS (`11/11` passed, `22ms`).
- **Focused Verification:**
  - `npx --no-install vitest run server/tests/unit/statutoryTaxP0.test.ts` -> `EXIT=0` (`1/1` file, `11/11` passed, `0` failed, `0` skipped)
  - `npx --no-install vitest run server/tests/integration/ledger.test.ts` -> `EXIT=0` (`1/1` file, `20/20` passed, `0` failed, `0` skipped)
  - `npx --no-install eslint server/tests/integration/ledger.test.ts server/tests/unit/statutoryTaxP0.test.ts` -> `EXIT=0`
  - `npx --no-install prettier --check server/tests/unit/statutoryTaxP0.test.ts` -> `EXIT=0`
- **Status:** Test regressions reconciled (`PASS` for the three `cf9bee1` test failures); Cards 08–12 formal `PASS` promotion remains gated on live browser/UAT and tax-counsel items recorded under Cards 08–12.

---

## Card 13 - Integrated-build re-verification checkpoint

- **Integrated Commit SHA:** `b56da38c19db01fd7bd519e7915b89c506635171` (`release-recovery/2026-11-22`, Cards 01–13 + Card 09/11 test reconciliation)
- **Evidence Pack:** `docs/superpowers/plans/2026-11-22-release-recovery/CARD_13_EVIDENCE.md`
- **Commands & results (all run on `b56da38` integrated build on PG `17.11`):**
  - Review-06 15 gates: `check:secrets` (`EXIT=0`, `2.01s`), `typecheck` (`EXIT=0`, `86.63s`), `lint` (`EXIT=0`, `21.34s`), `format:check` (`EXIT=1` on 25 pre-existing untracked/`cf9bee1` files; Card 13 files and `statutoryTaxP0.test.ts` clean), `npm test` (`EXIT=0`, `18.04s`, `41/41` files, `268/268` passed, `0` skipped), `npm --workspace @ledgervault/server run test -- --fileParallelism=false` (`EXIT=0`, `269.41s`, `41/41` files, `331/331` passed, `0` skipped), clean disposable `migrate` (`36` applied `4.25s`, rerun `0` applied `2.15s`) + `migrate:status` (`36/36 APPLIED` `2.04s`), `selfcheck` (`EXIT=0`, `4.45s`), `selfcheck:render` (`EXIT=0`, `2.48s`), `drill:backup-restore` (`EXIT=0`, `14.06s`, `36` migrations, `100` tables, `756,628` B dump), `VITE_PUBLIC_SITE_URL=https://staging.fintuity.test npm run build` (`EXIT=0`, `53.18s`), `check:bundle` (`EXIT=0`, `1.00s`, `122` chunks), `check:built-security` (`EXIT=0`, `0.67s`, `13` checks), `build:server` (`EXIT=0`, `11.64s`), `npm audit --omit=dev --audit-level=high` (`EXIT=0`, `3.81s`; 2 moderate `glob`/`minimatch`).
  - Staging recovery drill (`npm run drill:staging-recovery`): `EXIT=0` (`24.71s`) — verified `dist/index.html` (`a6720039...`) & `server/dist/index.js` (`5eedf9dc...`) digests with zero `localhost` URLs; populated `0028 -> 0036` upgrade + idempotent rerun (`0` drift); AES-256-GCM encrypted offsite backup (`760,030` B) & restore to isolated target (`dump=554ms`, `restore=3,695ms`, `totalRTO=5,090ms`) with `0` balance/grant/hash-chain drift; least-privilege runtime role `42501` DDL block; local HTTPS (`staging.fintuity.test`) smoke + `HttpOnly; Secure; SameSite=Lax` cookies + loopback SMTP invite -> accept -> revoke (`200 -> 404`); scoped tenant exit (`13,755` B, `229ms`, SHA-256 `b350b5e2...`, Accountant PII redacted); `27` Pino log lines audited with 0 leaks.
  - Load profile drill (`npm run drill:load-profile`): `EXIT=0` (`215.08s`) — SME (`5` VU, `10,000` journals, `300` assets): `150/150` OK (`p50=32.95ms`, `p95=26,004.88ms`, `max=26,487.41ms`, `under2sBudget: false`, `trialBalanceConsistentVariants=1`); Practice (`25` VU, `50` clients, `1,001` assets): `100/100` OK (`p50=40.55ms`, `p95=491.45ms`, `max=514.19ms`, `under2sBudget: true`); 1,001-asset depreciation `preview=55ms`, `firstRun=3,756ms`, `replay=9ms` (`persistedRunCount=1`); `185 MB` RSS / `64 MB` heap.
- **Status:** `PARTIAL`
- **Blockers / Open Prerequisites:** (1) External HTTPS cloud staging + managed DB `DB_SSL=require` + `DB_SSL_CA_FILE` verification; (2) GitHub CI execution on `postgres:16.15-alpine` + container image scan (Docker absent locally); (3) Live SMTP provider + live monitoring/alerts; (4) Upstream Cards 08–12 formal `PASS` UAT/browser acceptance + Profile 1 SME cold-read `p95` (`26.00s`) query-plan/cache investigation; (5) Management/legal/CA sign-offs on legal terms, retention schedule, entity particulars, RPO/RTO SLA (`15 min / 4 h` remain proposals), and named owners in `docs/SUPPORT_PLAYBOOK.md`.
- **Exact resume point / Next handoff prompt:**
  > "Read AGENT_PROMPTS.md and the Card 08–13 receipts in EXECUTION_LOG.md and CARD_13_EVIDENCE.md under docs/superpowers/plans/2026-11-22-release-recovery/. Run only card 12 using the launch rules (completing Slice 2 UX-04–11 and authenticated browser UAT, plus closing any remaining Card 08–11 browser/UAT gaps) before deploying Card 13 to external cloud HTTPS staging."

---

## Card 12 - Slice 2: Bilingual continuity, accessible print/handoff, auth UX & browser UAT

- **Card & slice:** Card 12 (`P09 · 04 UX-01–11`) — Slice 2 (`UX-04` locale continuity & localized root/guard recovery, `UX-05` mobile drawer focus containment & sibling `inert`, `UX-06` partial register print scope header & full-export actions, `UX-07` Bangla accessible names/numerals & Review 04 copy table alignment, `UX-08` plain-language close handoff, `UX-09` synthetic demo re-entry, `UX-10` `/contact` footer link, `UX-11` reactive expired-session locale, plus `ReportsPage` client-switch reset) & Live Authenticated Browser UAT.
- **Base SHA:** `b56da38c19db01fd7bd519e7915b89c506635171` (`release-recovery/2026-11-22`)
- **Changed & added paths (21 Card 12 Slice 2 files; preserving uncommitted `docs/RELEASE_CHECKLIST.md`, `CARD_13_EVIDENCE.md`, and prior `EXECUTION_LOG.md` entries):**
  - `src/core/rootRecovery.ts` (new)
  - `src/core/storage/preferences.ts`
  - `src/main.tsx`
  - `src/marketing/MarketingApp.tsx`
  - `src/marketing/pages/LandingPage.tsx`
  - `src/auth/AuthContext.tsx`
  - `src/auth/guards.tsx`
  - `src/pages/auth/AuthLayout.tsx`
  - `src/pages/auth/LoginPage.tsx`
  - `src/preferences/AppPreferences.tsx`
  - `src/shell/ProductionShell.tsx`
  - `src/shell/AppSidebar.tsx`
  - `src/shell/AppTopBar.tsx`
  - `src/pages/reports/ReportPrintModal.tsx`
  - `src/pages/reports/ReportsPage.tsx`
  - `src/pages/reports/reportUi.tsx`
  - `src/pages/close/ClosePage.tsx`
  - `src/components/print/InstitutionalVoucherModal.tsx`
  - `src/components/signature/StatutoryPrintModal.tsx`
  - `scripts/smoke-render.ts`
  - `tests/card12-slice2.test.ts` (new)
- **Commands & results (all run after final code/test edits):**
  - Focused Vitest (`npx --no-install vitest run tests/card12-slice1.test.ts tests/card12-slice2.test.ts tests/dashboard.test.ts tests/shell-render.test.ts tests/design-system-purity.test.ts tests/render-smoke.test.ts tests/reports-render-smoke.test.ts tests/marketing-governance.test.ts`): `EXIT=0`, `8/8` files, `47/47` tests passed, `0` failed, `0` skipped.
  - Full `npm test` (`vitest run tests/ server/tests/unit/ --exclude "**/integration/**"`): `EXIT=0`, `42/42` files, `276/276` tests passed (`16.63s`).
  - `npm run typecheck`: `EXIT=0`.
  - `npm run lint` (`eslint .`) & changed-file `eslint`: `EXIT=0`.
  - `npm run selfcheck:render`: `EXIT=0` (`4/4 PASS`).
  - `.\.agent\skills\impeccable\scripts\impeccable.cmd detect --json` on all 15 changed `.tsx` files: `EXIT=0`, `[]`.
  - `git diff --check`: `EXIT=0`.
- **Live Authenticated Browser UAT (`http://127.0.0.1:3000` -> API `:3001`, plus synthetic demo `http://127.0.0.1:3002`, seeded disposable DB `fintuity_card12_uat_mwvhjxkk` dropped cleanly via `drop-uat-db.cjs` with `ledgervault` untouched; host-verified screenshot `C:/Users/User/.gemini/antigravity/brain/966d9781-0557-4b12-a45f-0d8f088b14f4/browser_evidence/c9d3602b-e580-4b3d-a536-f2addc1a0127/final_step_162.png`):**
  - `PASS`: Test 3 (Operator/Accountant), Test 4 (Close & Audit `UX-08`), Test 6 (`360×800`, `320×800`, `640×400` EN+BN zero horizontal overflow with `-9,00,71,99,24,28,409.93`), Test 7 (Print page 2 rows 101–107 of 107 EN+BN+Bangla digits + `Current page subtotal` vs `Full register total`), Test 9 (Fixed asset `100,000` / `10,000` / `60` mo -> `1,500.00` monthly depreciation EN+BN), `UX-09` (2× sign-out + `Open practice workspace` re-entry without refresh on `:3002`).
  - `PARTIAL PASS`: Test 1 (`UX-01`), Test 2 (`UX-02/03`), Test 5 + `UX-04/05/07/10/11`, Test 8 (Client switch Company B -> A clearing figures). All non-intercepted live assertions passed (Bangla continuity `/ -> /login -> /contact`, reactive `/login?expired=1`, `360×800` drawer focus trap + `Escape` focus return, setup required-field validation/focus + reload persistence, live `1` pending payment approval without fake footer assurance + `Trial balance checked on 25 Nov 2026, 08:14. Difference: ৳ 0.00.`).
  - `NOT RUN` (4 `page.route()` fault-injection/delay sub-checks unsupported in `webview_browser`): (1) `UX-04` `/api/v1/auth/me` HTTP 503 screen, (2) Test 1 HTTP 500 `PUT/PATCH` failed-save exit fallback, (3) Test 2 HTTP 500 `**/purchases/payment-approvals*` + retry recovery, (4) Test 8 1500ms route delay on Company A report fetch.
  - Non-blocking minor UI observations: at `1280×800` in Bangla on `/`, desktop marketing nav collapsed to `Open menu`; on `/app/sales`, selecting an item on Line 2 auto-appended an empty Line 3 returning `400` until removed; `final_step_162.png` shows slight right-edge clipping of the `OWNER` badge at that narrow demo viewport.
- **Status:** `PARTIAL`
- **Blockers / Open Human Decisions & Owners:** (1) Run the 4 `NOT RUN` browser fault-injection/delay sub-checks (`UX-04` 503, Test 1 500 save-exit, Test 2 500 queue retry, Test 8 1500ms stale-switch) in an intercept-capable Playwright/Chromium runner (Engineering/QA); (2) Bangladesh accounts-team Bangla accounting terminology review (Finance/CA reviewer); (3) Physical A4 monochrome paper print verification (Operations/Finance reviewer); (4) Native screen-reader AT UAT (`NVDA` / `VoiceOver`, Accessibility reviewer); plus optional polish for the 3 minor UI observations above.
- **Exact resume point / Next handoff prompt:**
  > "Read AGENT_PROMPTS.md and the relevant EXECUTION_LOG.md receipt in docs/superpowers/plans/2026-11-22-release-recovery/. Run only card 12 using the launch rules."

## Card 12 - Slice 2 Polish, Chrome CDP Fault-Injection & A4 Monochrome Print UAT (final verification checkpoint)

- **Card & slice:** Card 12 (`P09 · 04 UX-01–11`) — Final UI polish (`EntityCombobox` `Enter` row-append guard, `LandingPage` Bangla aria-labels & `1280×800` desktop nav, `TopBar` narrow-viewport spacing) + Live Headless Chrome CDP Fault-Injection, Stale Client-Switch & `@media print` A4 Monochrome PDF UAT.
- **Commit SHA:** `5461292f240ba6e6b28a26f9f96a6f745f17ad61` (base `b56da38c19db01fd7bd519e7915b89c506635171` on `release-recovery/2026-11-22`; `24` Card 12 files changed; uncommitted `docs/RELEASE_CHECKLIST.md` and `CARD_13_EVIDENCE.md` preserved untouched).
- **Changed & added paths (Card 12 total across `b56da38..5461292`, 24 files):**
  - `scripts/smoke-render.ts`, `src/auth/AuthContext.tsx`, `src/auth/guards.tsx`, `src/components/layout/TopBar.tsx`, `src/components/print/InstitutionalVoucherModal.tsx`, `src/components/signature/StatutoryPrintModal.tsx`, `src/components/ui/EntityCombobox.tsx`, `src/core/rootRecovery.ts`, `src/core/storage/preferences.ts`, `src/main.tsx`, `src/marketing/MarketingApp.tsx`, `src/marketing/marketing.css`, `src/marketing/pages/LandingPage.tsx`, `src/pages/auth/AuthLayout.tsx`, `src/pages/auth/LoginPage.tsx`, `src/pages/close/ClosePage.tsx`, `src/pages/reports/ReportPrintModal.tsx`, `src/pages/reports/ReportsPage.tsx`, `src/pages/reports/reportUi.tsx`, `src/preferences/AppPreferences.tsx`, `src/shell/AppSidebar.tsx`, `src/shell/AppTopBar.tsx`, `src/shell/ProductionShell.tsx`, `tests/card12-slice2.test.ts`
- **Live Chrome CDP UAT Fixture + Expected / Actual (`http://127.0.0.1:3000` -> API `:3001`, synthetic demo `:3002`, disposable PG `17.11` `fintuity_card12_uat_*` dropped cleanly leaving `[ 'postgres', 'ledgervault' ]`; artifacts under `C:\Users\User\.gemini\antigravity\brain\cba2e3fb-6d1e-4741-ae64-bdecfe96476c\scratch\card12-uat\`):**
  - **Polish Check A (Landing `/` `1280×800` Bangla):** Expected full `.desktop-nav` + `সাইন ইন` visible on one row with zero horizontal overflow. Actual: `PASS` (`lang: 'bn-BD'`, `scrollWidth <= 1280`, desktop nav visible; `polish-landing-1280-bn.png`).
  - **Fault-Injection 1 (`UX-04` `/api/v1/auth/me` HTTP `503`):** Expected Bangla continuity `/` -> `/login` -> `/app` `503` renders Bangla heading/body + `aria-label="আবার চেষ্টা করুন"` and recovers to `/login` on retry (plus English `503` recovery). Actual: `PASS` (`ux04-auth-503-bn.png`).
  - **Fault-Injection 2 (Test 1 / `UX-01` Setup `500` Save-Exit):** Expected empty `Legal name` stays on `/app/setup` with focus on input; HTTP `500` on `PATCH /api/v1/companies/:id` retains `'Padma Horizon Services Ltd.'`, surfaces error banner + `Exit without saving` fallback; clearing `500` saves, exits to `/app`, and persists after reload. Actual: `PASS` (`test1-setup-500-fallback.png`).
  - **Fault-Injection 3 (Test 2 / `UX-02` & `UX-03` Dashboard `500` + Selective Retry):** Expected HTTP `500` on `GET */purchases/payment-approvals*` shows `Approval queue unavailable` with zero false `No outstanding tasks` / `Books balanced in real time` claims, and `Retry missing sections` fetches only `/purchases/payment-approvals` (`1` request) restoring `1 payment(s)`. Actual: `PASS` (`test2-dashboard-500-unavailable.png`, `test2-dashboard-recovered.png`).
  - **Fault-Injection 4 (Test 8 `1500ms` Stale Client-Switch Guard):** Expected switching from Company A (`Padma Horizon Services Ltd.`) to Company B (`Meghna River Logistics Ltd.`, `88,888.00`) while Company A report fetch is delayed `1500ms` keeps Company B rendered with zero stale Company A leak after the delayed response settles. Actual: `PASS` (`test8-client-switch-no-stale.png`).
  - **Test 7 (`UX-06` & `UX-07` Page 2 `@media print` A4 PDFs + Full Export):** Expected `VAT_SALES_REGISTER` Page 2 (rows `101–105` of `105`) renders `Current page only · rows 101–105 of 105` / `শুধু বর্তমান পৃষ্ঠা · সারি ১০১–১০৫ (মোট ১০৫)`, separates page subtotal from full total with zero literal `poisha`, exports all `105` rows via CSV, and produces non-empty monochrome A4 PDFs via CDP `Page.printToPDF`. Actual: `PASS` (`test7-vat-page2-en.png`, `test7-vat-page2-en-a4.pdf` `188,435` B, `test7-vat-page2-bn.png`, `test7-vat-page2-bn-a4.pdf` `120,268` B).
  - **Polish Check B (`/app/sales?new=1` Line 2 `EntityCombobox` `Enter`):** Expected selecting Line 2 item with `Enter` keeps `rowCount === 2` (no empty Line 3 appended). Actual: `PASS` (`rowCount: 2`, `line2ItemVal` populated).
  - **Polish Check C (Demo `:3002` `UX-09` + Narrow TopBar):** Expected 2× sign-out + `Open practice workspace` re-entry without refresh, zero horizontal overflow and zero right-edge clipping at `360×800`, `640×800`, and `800×800`. Actual: `PASS` (`ux09TwoRoundReentry: true`, `scrollWidth <= width`, `userBtnRight <= width`; `polish-demo-640.png`, `polish-demo-360.png`).
- **Post-Final-Edit Verification (`5461292`):**
  - `impeccable.cmd detect --json` (18 Card 12 `.tsx` files): `EXIT=0`, `[]`.
  - Focused Card 12 Vitest (`8` files): `EXIT=0`, `8/8` files, `48/48` tests passed, `0` failed, `0` skipped.
  - Full `npm test`: `EXIT=0`, `42/42` files, `277/277` tests passed, `0` failed, `0` skipped.
  - `npm run typecheck`: `EXIT=0`.
  - `npm run lint`: `EXIT=0`.
  - `npm run selfcheck:render`: `EXIT=0` (`4/4 PASS`).
  - `npx --no-install prettier --check` (all 24 Card 12 files): `EXIT=0`.
  - `npm run check:secrets` & `git diff --check`: `EXIT=0`.
- **Status:** `PARTIAL` (all engineering, automated, static, unit, and live Chrome CDP fault-injection / A4 PDF UAT checks `PASS` with `0` automated skips; card remains `PARTIAL` pending the 3 non-automatable human sign-offs below).
- **Open Human Decisions / Sign-Offs & Owners:**
  1. Bangladesh accounts-team review of Bangla accounting terminology (`খসড়া`, `খতিয়ানে পোস্ট করুন`, `বিপরীত দাখিলা দিন`, `বকেয়া`, report headings) — **Owner:** Finance / CA reviewer.
  2. Physical A4 monochrome paper print inspection of `test7-vat-page2-en-a4.pdf` and `test7-vat-page2-bn-a4.pdf` — **Owner:** Operations / Finance reviewer.
  3. Native screen-reader AT UAT (`NVDA` / `VoiceOver` over mobile navigation modal, error summaries, and bilingual labels) — **Owner:** Accessibility reviewer.
- **Exact resume point / Next handoff prompt:**
  > "Read AGENT_PROMPTS.md and the relevant EXECUTION_LOG.md receipt in docs/superpowers/plans/2026-11-22-release-recovery/. Run only card 12 using the launch rules (collect the 3 remaining human sign-offs on Bangla terminology, physical A4 print, and native NVDA/VoiceOver AT before marking Card 12 PASS, or proceed to card 08/09/10/11/13 as directed)."

## Card 12 - Independent Review & Rework Verification (final engineering checkpoint)

- **Card & slice:** Card 12 (`P09 · 04 UX-01–11`) — Independent `code-reviewer` audit of Slice 1 (`cf9bee1`) + Slice 2 (`5461292`), surgical rework patch, and `re-reviewer` verification.
- **Independent Review:** `code-reviewer` `REWORK` on `5461292` (0 Critical, 2 Important, 3 Minor) -> `re-reviewer` `PASS` on `7a07c7db482063758b98a675c257bb7d7fa89f19` (`5/5` findings `ADDRESSED`, zero new breakage; `tests/card12-slice2.test.ts` `13/13` passed).
- **Commit SHA:** `7a07c7db482063758b98a675c257bb7d7fa89f19` (7 Card 12 files: `src/pages/close/ClosePage.tsx`, `src/pages/reports/reportUi.tsx`, `src/pages/reports/ReportsPage.tsx`, `src/pages/reports/ReportPrintModal.tsx`, `src/pages/setup/FiscalYearStep.tsx`, `src/components/signature/StatutoryPrintModal.tsx`, `tests/card12-slice2.test.ts`).
- **Fixes verified (RED -> GREEN):**
  1. **Important 1 (`src/pages/close/ClosePage.tsx:230,283` — UX-08):** Replaced leftover `"checker"` / `"চেকার"` post-submit notices with plain-language reviewer terms (`'Close sent for reviewer approval.'` / `'সমাপনী পর্যালোচকের অনুমোদনের জন্য পাঠানো হয়েছে।'` and `'Suspense resolution sent to a different reviewer.'` / `'সাসপেন্স নিষ্পত্তি ভিন্ন পর্যালোচকের কাছে পাঠানো হয়েছে।'`); preserved internal `APPROVE_CLOSE_CHECKER` permission key.
  2. **Important 2 (`src/pages/reports/reportUi.tsx:82-112`, `src/pages/reports/ReportsPage.tsx:915` — UX-07):** Added optional `money` prop to `CheckList` and passed `money` from `ReportsPage` so `check.differencePoisha` honors `numeralScript` overrides.
  3. **Minor 1 (`src/pages/reports/ReportPrintModal.tsx:107-112,276,292,581-583`):** Added `zeroText = formatCount(0, numeral)` in `computePrintPaginationMeta` and `effectiveNumeral = numeral ?? (locale === 'bn-BD' ? 'bn' : 'latin')` in `ReportPrintPreviewSheet` for pagination and register subtotals.
  4. **Minor 2 (`src/pages/setup/FiscalYearStep.tsx:45-130`):** Updated `isDirty` to compare `range.startDate`/`range.endDate` against `initialRange`, resetting `initialRange` on successful save in both `persist` and `submit`.
  5. **Minor 3 (`src/components/signature/StatutoryPrintModal.tsx:345-350`):** Removed literal `window.print()` `title` and `<span>` text from the print button UI (`DESIGN.md` zero-console aesthetic).
- **Post-Final-Edit Verification (`7a07c7d`):**
  - Focused Card 12 Vitest (`8/8` files): `EXIT=0`, `8/8` files, `52/52` tests passed, `0` failed, `0` skipped.
  - Full `npm test`: `EXIT=0`, `42/42` files, `281/281` tests passed, `0` failed, `0` skipped.
  - `npm run typecheck`: `EXIT=0`.
  - `npm run lint`: `EXIT=0`.
  - `npm run selfcheck:render`: `EXIT=0` (`4/4 PASS`).
  - `impeccable.cmd detect --json` on all 6 edited `.tsx` files: `EXIT=0`, `[]`.
  - `prettier --check` on all 7 edited files: `EXIT=0`.
  - `npm run check:secrets` & `git diff --check`: `EXIT=0`.
- **Status:** `PARTIAL` (all engineering, automated, static, Chrome CDP fault-injection/A4-PDF UAT, and independent review checks `PASS` with `0` automated skips; stopped strictly at the 3 non-automatable human sign-offs per launch rules — never issue human sign-offs).
- **Open Human Decisions / Sign-Offs & Owners:**
  1. Bangladesh accounts-team review of Bangla accounting terminology (`খসড়া`, `খতিয়ানে পোস্ট করুন`, `বিপরীত দাখিলা দিন`, `বকেয়া`, report headings) — **Owner:** Finance / CA reviewer.
  2. Physical A4 monochrome paper print inspection of `test7-vat-page2-en-a4.pdf` and `test7-vat-page2-bn-a4.pdf` — **Owner:** Operations / Finance reviewer.
  3. Native screen-reader AT UAT (`NVDA` / `VoiceOver` over mobile navigation modal, error summaries, and bilingual labels) — **Owner:** Accessibility reviewer.
- **Exact resume point / Next handoff prompt:**
  > "Read AGENT_PROMPTS.md and the relevant EXECUTION_LOG.md receipt in docs/superpowers/plans/2026-11-22-release-recovery/. Run only card 12 using the launch rules."

## Card 12 - Human Sign-Off Gate Check (BLOCKED)

- **Card & slice:** Card 12 (`P09 · 04 UX-01–11`) — Resume gate check on `643cc198f03d168e99651673fade90c9bef83e86` (code SHA `7a07c7db482063758b98a675c257bb7d7fa89f19`).
- **Changed paths:** `docs/superpowers/plans/2026-11-22-release-recovery/EXECUTION_LOG.md` only (zero code edits; working tree clean at `643cc19`).
- **Verification / Evidence:** Confirmed `7a07c7d` independent `re-reviewer` `PASS` (`5/5` addressed), clean worktree, and presence of both A4 PDF artifacts (`test7-vat-page2-en-a4.pdf`, `test7-vat-page2-bn-a4.pdf`) under `C:\Users\User\.gemini\antigravity\brain\cba2e3fb-6d1e-4741-ae64-bdecfe96476c\scratch\card12-uat\`. No code changed since `7a07c7d`, so unchanged suites were not re-run.
- **Status:** `BLOCKED` (engineering, automated, CDP fault-injection/A4-PDF UAT, and independent review checks are all `PASS`; blocked strictly on 3 non-automatable human sign-offs — do not loop agent runs on Card 12 until these are supplied).
- **Blockers & Required Changes Before Resuming Card 12:**
  1. **Bangla accounting terminology sign-off** (`খসড়া`, `খতিয়ানে পোস্ট করুন`, `বিপরীত দাখিলা দিন`, `বকেয়া`, report headings) — **Owner:** Finance / CA reviewer (Bangladesh accounts team).
  2. **Physical A4 monochrome paper print sign-off** on `test7-vat-page2-en-a4.pdf` and `test7-vat-page2-bn-a4.pdf` — **Owner:** Operations / Finance reviewer.
  3. **Native screen-reader AT UAT sign-off** (`NVDA` / `VoiceOver` over mobile navigation modal, error summaries, and bilingual labels) — **Owner:** Accessibility reviewer.
- **Resume condition:** Resume Card 12 only after the three named human sign-offs (or any wording/print/AT defect notes they raise) are supplied.

---

## Card 14 · Single-company pilot decision (BLOCKED / HOLD)

- **Status:** `BLOCKED` (**Decision: `HOLD` / `NO-GO` for live real-book single-company SME pilot**; facilitated synthetic demonstration remains `CONDITIONAL GO` under Review 01 terms)
- **Base / Evaluated Code SHA:** `8f3f244ddcd0544f83453c8c133af93c058c2e39` (code SHA `7a07c7db482063758b98a675c257bb7d7fa89f19`; zero edits to `server/src/**` or `src/**`)
- **Card 14 Package Commit SHA:** `59765965a30c923eb3c8871c7ee8efabd3d05381`
- **Changed & Added Paths (Card 14 scope; untracked `GEMINI.md`, `docs/reviews/`, `.env` preserved untouched):**
  - `server/tests/integration/card14SmePilotWorkbook.test.ts` (new — automated Service-SME workbook pre-qualification proof on disposable PG `17.11`)
  - `docs/superpowers/plans/2026-11-22-release-recovery/CARD_14_SME_PILOT_DECISION.md` (new — scoped SME decision package, Cards 01–13 readiness, defect dispositions, `EXC-01..08` exclusion register, 25-scenario UAT matrix, workbook proof, parallel-books protocol, commercial discovery template, and 5-party unsigned signer matrix)
  - `docs/UAT_PLAN.md` (updated — preserved `NOT EXECUTED` / `NO-GO` and linked `CARD_14_SME_PILOT_DECISION.md`)
  - `docs/RELEASE_CHECKLIST.md` (updated — aligned Sections C/E and `NO-GO (HOLD)` decision with Card 12 `7a07c7d` & Card 14 findings)
  - `docs/superpowers/plans/2026-11-22-release-recovery/EXECUTION_LOG.md` (this receipt)
- **Fixture + Expected / Actual (`card14SmePilotWorkbook.test.ts`, disposable PG `17.11`):**
  - **Service-SME Setup (`SERVICES_IT`, FY `2026-07-01..2027-06-30` matching `bd-2026-v1` effective `2026-07-01`, 1 bank `SME Main Bank`, minimal COA `1010/1210/2120/3000/4100`, `CUST-SME-01`, `SVC-ADVISORY` `EXEMPT`) + Opening Balance (`BDT 10,000.00` Cash / `10,000.00` Equity) + Credit Invoice (`BDT 2,000.00`, `EXEMPT`) + Partial Receipt (`BDT 1,500.00`):** Expected pre-approval invoice post blocked (`409`); post `vatPoisha='0'`, `grossPoisha='200000'`; identical invoice/receipt retries return original IDs with `1` receipt in DB; Trial Balance `1,200,000 == 1,200,000` (`1010 = 1,150,000`, `1210 = 50,000`, `3000 = 1,000,000`, `4100 = 200,000`), P&L `200,000`, Balance Sheet `totalAssetsPoisha='1200000'` / `equityPoisha='1200000'` (`unclosedProfitPoisha='200000'`, `imbalancePoisha='0'`), AR Ageing `NET='50000'` (`proof.agrees=true`, `differencePoisha='0'`). **Actual:** All arithmetic, retry, bank reconciliation close gate (`CLOSING_BALANCE_PROVED` required before `APPROVED` / `LOCKED`), excluded-module `N/A` checks (`INVENTORY_CONTROL`, `FIXED_ASSET_CONTROL`, `VAT_GL_PROOF`), `AUDITOR` read-only drilldown/tenant-exit (`403` write, `404` sibling), locked-period rejection (`409 PERIOD_NOT_OPEN`), and `pg_dump`/`pg_restore` parity (`hash_version=2`, `entry_hash`, `APPROVED`/`LOCKED`) **PASS**.
  - **New Defect Surfaced (`RCPT-IDEM-01`):** Expected replaying `rcptKey` on `POST /sales/receipts` with changed amount (`1400.00` vs `1500.00`) to reject with `409 IDEMPOTENCY_KEY_CONFLICT`. **Actual:** Server returned `200` (`replayed: true`, original `150000` receipt, zero duplicate receipt row) because `server/src/sales/receivablesService.ts:695-701` (`postSalesReceipt`) and `2237-2245` (`createCustomerAdvance`) check `idempotency_key` without comparing request payload identity. Recorded in `CARD_14_SME_PILOT_DECISION.md` §3.3 to reopen Card 05.
- **Verification on `5976596` (`PASS` on automated checks, `0` skipped, PG `17.11`):**
  - `npx --no-install vitest run server/tests/integration/card14SmePilotWorkbook.test.ts` -> `EXIT=0`, `1/1` file, `1/1` passed (`14,017 ms`, total `43.74 s`), `0` skipped
  - `npm run typecheck` -> `EXIT=0`
  - `npx --no-install eslint server/tests/integration/card14SmePilotWorkbook.test.ts` -> `EXIT=0`
  - `npx --no-install prettier --check server/tests/integration/card14SmePilotWorkbook.test.ts docs/superpowers/plans/2026-11-22-release-recovery/CARD_14_SME_PILOT_DECISION.md docs/UAT_PLAN.md docs/RELEASE_CHECKLIST.md` -> `EXIT=0`
  - `npm run check:secrets` -> `EXIT=0` (`PASS no high-confidence secrets in tracked files.`)
  - `git diff --check` -> `EXIT=0`
- **Evidence Location:** `docs/superpowers/plans/2026-11-22-release-recovery/CARD_14_SME_PILOT_DECISION.md`, `server/tests/integration/card14SmePilotWorkbook.test.ts`, `docs/UAT_PLAN.md`, `docs/RELEASE_CHECKLIST.md`.
- **Blockers & Required Changes Before Resuming / Unblocking Card 14 (`HOLD` -> `CONDITIONAL PILOT GO`):**
  1. **`RCPT-IDEM-01` (Reopen Card 05):** Enforce canonical payload-conflict rejection (`409 IDEMPOTENCY_KEY_CONFLICT`) on `postSalesReceipt` and `createCustomerAdvance` (`server/src/sales/receivablesService.ts:695-701, 2237-2245`) — **Owner:** Sales & Ledger leads.
  2. **`SCOPE-ENF-01` (Technical Exclusion Enforcement):** Add server-side pilot module gating in `server/src/app.ts` / route plugins so excluded endpoints (`EXC-01..06`) fail closed (`403`) rather than relying on hidden UI navigation — **Owner:** Platform / Release lead.
  3. **`PERF-SME-01` & `INFRA-01` (Card 13):** Resolve Load Profile 1 SME cold-read `p95` (`26.00 s` -> `< 2 s`), execute GitHub CI on `postgres:16.15-alpine` + container image scan, deploy to external cloud HTTPS staging with `DB_SSL=require`, live SMTP, live monitoring/alerts, and rerun `drill:staging-recovery` / `drill:load-profile` — **Owner:** Operations / CI / Platform leads.
  4. **Card 12's 3 Human Sign-Offs:** Bangla accounting terminology review, physical A4 monochrome paper print inspection, and native `NVDA`/`VoiceOver` screen-reader AT UAT — **Owner:** Finance / Operations / Accessibility reviewers.
  5. **Cards 08–11 Formal Closure (where exposed/reopened):** Resolve Cards 08–11 `PARTIAL` items if any asset/statutory workflow is brought into scope — **Owner:** Assets / Reporting leads.
  6. **Human Staging UAT, Parallel-Books Reconciliation & Governance:** Execute `docs/UAT_PLAN.md` on cloud staging, record commercial/support discovery separately, finalize legal terms/privacy/retention/support ownership (`docs/SUPPORT_PLAYBOOK.md` §4), and collect all **5 named stakeholder signatures** (`Finance / Controller`, `IT / Operations`, `Product Owner`, `Pilot Sponsor`, `Qualified Tax Reviewer / CA`) — **Owner:** Release lead + Pilot sponsor.
- **Resume / Next Handoff Condition:** Do not run Card 14 again until engineering blockers (`RCPT-IDEM-01`, `SCOPE-ENF-01`, `PERF-SME-01`, `INFRA-01`) are repaired/deployed or Card 15 (Practice edition) is separately requested.

---

## Card 14 · Code Blocker Remediation (`RCPT-IDEM-01`, `SCOPE-ENF-01`, `PERF-SME-01`) & Refreshed Decision Package (`REWORK / BLOCKED / HOLD`)

- **Status:** `REWORK` (Code) / `BLOCKED` (**Decision: `HOLD` / `NO-GO`** for real-book single-company SME pilot; `PERF-SME-01` is **VERIFIED** at `8487688`, while **`RCPT-IDEM-01` and `SCOPE-ENF-01` are REOPENED (`REWORK` at `dd9944b`)** due to `allocateSalesReceipt` missing `Idempotency-Key` at `server/src/routes/sales.ts:587-609` & `server/src/sales/receivablesService.ts:1077`, `computeSalesReceiptFingerprint` omitting `writeOffAccountId` at `server/src/sales/receivablesService.ts:676-692`, `GET /sales/vat-register` `EXC-05` bypass at `server/src/routes/sales.ts:501-511`, `ItemPanel.tsx:53` `isStockItem: true` default + `server/src/routes/masters.ts:369-386` reactivate gap, `src/pages/dashboard/DashboardPage.tsx:521` `retryMissing` `403` VAT fetch, and `docs/RELEASE_CHECKLIST.md:13-32` drift; `INFRA-01`, Card 12's 3 human sign-offs, human staging UAT, parallel-books proof, and all 5 named stakeholder signatures remain **OPEN / UNSIGNED**)
- **Evaluated Code SHA:** `84876886a02d90d605cbbf76a829f391d7af452a` (branch `release-recovery/2026-11-22`; base `e0cc946f26e739ec23bc9239c9f5c82b78dfc648`)
- **Code Changes (`8487688`, 30 files):**
  - **`RCPT-IDEM-01` (Reopened Card 05):** `server/src/sales/receivablesService.ts` now computes canonical SHA-256 payload fingerprints on `postSalesReceipt` and `createCustomerAdvance` and validates `advance_id`/`document_id`/`allocation_date`/`amount_poisha` on `allocateCustomerAdvanceToInvoice`, rejecting mismatched `Idempotency-Key` replays with `409 IDEMPOTENCY_KEY_CONFLICT`.
  - **`SCOPE-ENF-01`:** Added `PILOT_SCOPE_PROFILE` (`full` | `service_sme`, default `full`) in `server/src/config.ts`, `server/src/auth/pilotScope.ts`, `server/src/auth/context.ts` (fail-closed `403 MODULE_EXCLUDED_IN_PILOT_SCOPE` across `EXC-01..06` including public MFS webhooks while preserving cross-tenant `404`), `server/src/routes/masters.ts` (`isStockItem: true` blocked), `server/src/reports/catalog.ts` & `server/src/routes/reports.ts`, `server/src/auth/access.ts` + `routes/auth.ts` (`/auth/me` `pilotScopeProfile` & `excludedSections`), and UI guards in `src/auth/`, `src/shell/`, and `src/pages/` (`DashboardPage`, `SalesPage`, `LedgerPage`, `BankingPage`, `ReportsPage`, `MasterDataPage`).
  - **`PERF-SME-01`:** Rewrote `listJournals` (CTE page selection before `journal_lines` aggregation), `loadJournal` (single-journal line aggregation), `queryTrialBalanceRows`, and `loadAccountBalances` (`posting_date <= $3` pruning + pre-aggregated `account_id` subqueries) in `server/src/ledger/ledgerService.ts` & `server/src/reports/common.ts`, and instrumented per-endpoint latencies in `scripts/staging-load-profile.mjs`.
- **Verification on `8487688` (all `EXIT=0`, `0` skipped, disposable PostgreSQL `17.11`):**
  - `npm run lint` -> `EXIT=0`
  - `npm run typecheck` -> `EXIT=0`
  - `npm test` -> `EXIT=0`, `42/42` files, `283/283` passed (`15.65 s`)
  - `npm --workspace @ledgervault/server run test -- --fileParallelism=false` -> `EXIT=0`, `42/42` files, `335/335` passed (`279.54 s`; `card14SmePilotWorkbook.test.ts` `2/2` passed, `sales.test.ts` `14/14` passed)
  - `npm run build` (`15.83 s`) & `npm run build:server` -> `EXIT=0`
  - `npm run drill:load-profile` -> `EXIT=0` — Profile 1 (SME: 5 VU, 10k journals, 300 assets): `150` requests, `0` errors, `p50=30.21 ms`, `p95=69.10 ms`, `max=239.92 ms`, `wallTimeMs=1,133 ms`, `under2sBudget: true`; Profile 2 (Practice: 25 VU, 50 clients, 1,001 assets): `100` requests, `0` errors, `p95=477.24 ms`, `1001-batch=4,044 ms` (`replay=9 ms`, `runs=1`).
  - `npm run check:secrets` & `git diff --check` -> `EXIT=0`
- **Remaining Blockers Before `CONDITIONAL PILOT GO`:**
  1. `INFRA-01` (cloud HTTPS staging + `DB_SSL=require` + `PILOT_SCOPE_PROFILE=service_sme` + GitHub CI `postgres:16.15-alpine` + container scan + live SMTP + live monitoring/alerts).
  2. Card 12's 3 human sign-offs (Bangla terminology, physical A4 monochrome paper print, `NVDA`/`VoiceOver` AT UAT).
  3. Human staging UAT (`docs/UAT_PLAN.md`), parallel-books reconciliation, legal/privacy/retention/support ownership, and all **5 named stakeholder signatures** in `CARD_14_SME_PILOT_DECISION.md` §9.

---

## Card 15 · Practice edition decision (`BLOCKED / HOLD`)

- **Status:** `BLOCKED` (**Decision: `HOLD` / `NO-GO` for paid CA/Tax Practice Edition release AND `HOLD` on P11 production multi-client portfolio build pending practicing-firm monthly close-file demand validation**; strictly separate from Card 14 SME pilot decision)
- **Evaluated Code SHA:** `1322d0b60ffabf8c9f625e97a287c9ddd65fe4d6` (branch `release-recovery/2026-11-22`; base `9f1e74ddd8b6067d7b9377c69195c7b89863a733`)
- **Hard Sequencing Rule Enforced (`TEN-003`):** Zero new database migrations or speculative P11 practice portfolio tables/UI (`engagements`, `evidence_requests`, `deadlines`, `/app/practice`) were built, because Card 15 requires validating monthly close-file demand with practicing Bangladesh CA/tax firms **before** implementing the portfolio.
- **Changed & Added Paths (9 code/test files at `1322d0b` + 3 decision/log docs):**
  - Two-client switch & open-draft isolation: `src/shell/clientSwitch.ts` (new), `src/shell/ProductionShell.tsx`, `src/shell/AppSidebar.tsx`
  - Per-client grant/revocation UI & API typing: `src/auth/api.ts`, `src/pages/TeamAccessPage.tsx`
  - Close pack CSV provenance: `server/src/close/closeService.ts`
  - Two-client handover & UI tests: `server/tests/integration/card15PracticeHandover.test.ts` (new), `server/tests/integration/close.test.ts`, `tests/card15-practice-handover.test.ts` (new)
  - Decision package & governance docs: `docs/superpowers/plans/2026-11-22-release-recovery/CARD_15_PRACTICE_EDITION_DECISION.md` (new), `docs/RELEASE_CHECKLIST.md`, `docs/superpowers/plans/2026-11-22-release-recovery/EXECUTION_LOG.md`
- **Fixture + Expected / Actual (`card15PracticeHandover.test.ts`, `close.test.ts`, `card15-practice-handover.test.ts`, disposable PG `17.11`):**
  - **Source trace (`ProductionShell.tsx` vs `W12_FirmCockpit.tsx`):** Confirmed `ProductionShell.tsx` is strictly single-active-company scoped with zero demo imports while `W12_FirmCockpit.tsx` (`VITE_DEMO_MODE`) uses 60 generated rows in React state with zero backend engagement tables. Hardened `ProductionShell.tsx` (`sectionBoundaryKey` unmounts open drafts on company switch; fixed `?company=` deep-link loop) and `AppSidebar.tsx` (clears stale `defaultBranchId` & client-scoped entity/draft URL params on switch); wired Card 02 `PUT`/`DELETE` per-client grant endpoints into `TeamAccessPage.tsx` (EN/BN, `impeccable detect`: `[]`).
  - **Two-client practice handover (`card15PracticeHandover.test.ts`):** Seeded Practice Firm (`Client A: Alpha Services Client Ltd`, `Client B: Beta Distribution Client Ltd`), `Partner (OWNER)`, `Preparer A (ACCOUNTANT, Client A only)`, `Preparer B (ACCOUNTANT, Client B only)`, `Temporary Auditor (AUDITOR, Client A + B)`. Expected: strict `/auth/me` isolation (`6/6` cross-client probes `404`, auditor mutation `403`); Preparer A self-approve `403` and Partner approves & locks Client A `2026-07` close (`APPROVED`/`LOCKED`, recording `companyId`, `preparedBy`, `decidedBy`, `periodCode`, `snapshotHash`); Close Pack CSV includes `Company legal name`, `Close run ID`, reviewer name + ID, period, and `snapshotHash`; Trial Balance CSV (`v1`) and 9-Tab Audit Pack (`v1`) verify exact SHA-256 provenance with zero Client B rows in Client A audit; switching Partner to Client B with open `DRAFT` manual journal & invoice on Client A rejects all cross-client edits/posts/approvals/reads (`404`/`400`), keeps Client A drafts `DRAFT`, keeps Client B TB at `2,500,000` poisha; revoking Temporary Auditor's Client A grant yields `remainingActiveGrants=1`, `sessionsRevoked=0`, drops Client A from `/auth/me`, blocks `12/12` Client A routes (`404`), preserves Client B read-only (`200`), and revoking final Client B grant terminates session (`401`); Partner & Preparer A reopen Client A close run, byte-identical issued CSV (`v1`), issued Audit Pack (`v1`), and immutable Client A audit trail (`close.pack_exported` + `company_membership.revoked`) with zero Client B leakage. **Actual:** All assertions **PASS** (`1/1`, `4,143 ms`).
  - **Frontend switch & grant controls (`tests/card15-practice-handover.test.ts`):** Verified `sanitizeSearchParamsOnCompanySwitch`, `sectionBoundaryKey`, `ProductionShell` 2-client switcher without demo `W12`, and `TeamAccessPage` per-client grant/revoke SSR rendering in EN & BN (`4/4` **PASS**, zero `font-mono`).
- **Post-Final-Edit Verification on `1322d0b` (`EXIT=0`, `0` failed, `0` skipped, PG `17.11`):**
  - `npx --no-install vitest run server/tests/integration/auth.test.ts server/tests/integration/close.test.ts server/tests/integration/reports.test.ts server/tests/integration/card15PracticeHandover.test.ts --fileParallelism=false` -> `EXIT=0`, `4/4` files, `47/47` passed (`auth` `16`, `close` `8`, `reports` `22`, `card15PracticeHandover` `1`; `93.98 s`), `0` skipped
  - `npm test` -> `EXIT=0`, `43/43` files, `287/287` passed (`24.10 s`), `0` skipped
  - `npm run typecheck` -> `EXIT=0` (`typecheck:app` + `tsconfig.test.json` + `typecheck:server`)
  - `npm run lint` -> `EXIT=0` (`eslint .`)
  - `npx --no-install prettier --check` (all 9 Card 15 code/test files) -> `EXIT=0`
  - `.\.agent\skills\impeccable\scripts\impeccable.cmd detect --json src/shell/ProductionShell.tsx src/shell/AppSidebar.tsx src/pages/TeamAccessPage.tsx` -> `EXIT=0`, `[]`
  - `npm run selfcheck:render` -> `EXIT=0` (`4/4` SSR entries PASS)
  - `npm run check:secrets` & `git diff --check` -> `EXIT=0`
- **Evidence Location:** `docs/superpowers/plans/2026-11-22-release-recovery/CARD_15_PRACTICE_EDITION_DECISION.md`, `server/tests/integration/card15PracticeHandover.test.ts`, `tests/card15-practice-handover.test.ts`, `docs/RELEASE_CHECKLIST.md`.
- **Open Blockers & Required Changes Before Resuming Card 15 / Unblocking Practice Edition:**
  1. **Practicing-Firm Monthly Close-File Demand Validation (§3 of `CARD_15_PRACTICE_EDITION_DECISION.md`):** Interview >=5 practicing Bangladesh CA/tax firms and obtain Practice Product Owner + CA Partner approval (`Approve Portfolio Build`) before implementing P11 production portfolio features — **Owner:** Practice Product Owner + CA Partner.
  2. **P11 Production Multi-Client Portfolio Build (`TEN-003`, unlocked only after #1):** Grant-scoped client roster, persisted engagements, deadlines, exceptions, working-paper links, client evidence requests/acknowledgement, reviewed version handover, grant-scoped portfolio totals/exports, plus MFA decision — **Owner:** Practice Product Owner + Platform/Identity Lead.
  3. **Upstream Gates (`INFRA-01`, Cards `10`–`13`):** External cloud HTTPS staging, `DB_SSL=require`, CI `postgres:16.15-alpine`, container scan, live SMTP/alerts, Card 12's 3 human sign-offs, and Cards 10/11 statutory wording/browser closure — **Owner:** Operations / CI / Reporting / Finance leads.
  4. **Independent CA Partner Staging UAT & Separate Practice Sign-Offs (§8–§9):** Execute P-01..P-06 on live cloud staging, finalize legal/DPA/retention/support terms (`TEN-005`), and collect all **5 separate Practice Edition signatures** (`Practice Product Owner`, `Independent Practicing CA Partner`, `Qualified Bangladesh Tax / Statutory Reviewer`, `IT / Operations & Security Lead`, `Executive Commercial Sponsor`) — **Owner:** Practice Product Owner + CA Partner + Executive Sponsor.
- **Next Eligible Card / Resume Condition:** All 15 roadmap cards (`01`–`15`) now have recorded receipts in `EXECUTION_LOG.md`. No further automated card execution is eligible until external human inputs are supplied: (a) practicing-firm demand validation & P11 build approval for Card 15, (b) `INFRA-01` cloud staging / CI PG 16.15 deployment for Card 13, or (c) human UAT, tax-counsel, legal, and named stakeholder sign-offs for Cards 12, 14, and 15.

---

## Whole-Branch Independent Superpowers Audit (`69b20bf..dd9944b`)

- **Verdict:** **`REWORK`** (code/CI/governance defects) + **`BLOCKED`** (**Release `HOLD`** on SME Pilot & Practice Edition pending named stakeholder sign-offs and external infrastructure/UAT gates).
- **Evaluated HEAD SHA:** `dd9944bd2930c7bf6173dd6bd9893344b90f85b0` (`35` commits on `release-recovery/2026-11-22`; `server/migrations/0001..0029` confirmed untouched, only forward `0030..0036` added).
- **Reopened / Open Owning Cards (`REWORK`):** Cards **`02`**, **`05`**, **`06`**, **`08`**, **`09`**, **`10`**, **`11`**, **`13`**, **`14`**.
- **Fresh `verification-before-completion` Evidence (`dd9944b`, disposable PG `17.11`):**
  - `npm run check:secrets` -> `EXIT=0` (`PASS no high-confidence secrets in tracked files.`)
  - `npm run typecheck` -> `EXIT=0` (`typecheck:app` + `tsconfig.test.json` + `typecheck:server`)
  - `npm run lint` -> `EXIT=0` (`eslint .`, `0` errors, `0` warnings)
  - `npm test` -> `EXIT=0`, `43/43` files, `287/287` passed, `0` skipped
  - `npm --workspace @ledgervault/server run test -- --fileParallelism=false` -> `EXIT=0`, `43/43` files, `336/336` passed, `0` skipped on disposable PG `17.11`
  - `npm run selfcheck` -> `EXIT=0` (`25/25` golden tax vectors, `ALL CHECKS PASSED`)
  - `npm run selfcheck:render` -> `EXIT=0` (`4/4` SSR entries PASS)
  - `VITE_PUBLIC_SITE_URL=https://staging.fintuity.test npm run build` + `npm run check:bundle` (`122` chunks) + `npm run check:built-security` (`13` checks) + `npm run build:server` -> `EXIT=0`
  - `npm run drill:backup-restore` -> `EXIT=0` (`36` migrations, `100` tables, `756,646` B custom dump)
  - `impeccable.cmd detect --json src` -> `EXIT=0` (`0` errors; `1` CSS advisory at `src/index.css:1014`)
  - Context7 verified Fastify `5.12` `routeOptions.url` prefix/404 contract (`server/src/auth/context.ts:110`, `pilotScope.ts:152`) and React Router `7.18` `useSearchParams` functional updater semantics (`src/shell/ProductionShell.tsx:143`).
  - **FAILED GATES:**
    1. `npx --no-install prettier --list-different .` -> `EXIT=1` on `22` tracked files (`server/src/compliance/calendarService.ts`, `server/src/db/schema.ts`, `server/src/ledger/fixedAssetHistory.ts`, `server/src/ledger/fixedAssetService.ts`, `server/src/reports/export.ts`, `server/src/reports/incomeTaxService.ts`, `server/src/reports/registers.ts`, `server/src/routes/fixedAssets.ts`, `server/tests/integration/{complianceCalendar,ledger,migrations,reports,withholdingSection177}.test.ts`, `server/tests/unit/{fixedAssetDepreciation,fixedAssetImport}.test.ts`, `docs/reviews/69b20bf/00..06*.md`, plus `GEMINI.md`), aborting `.github/workflows/ci.yml:64` (`npm run format:check`).
    2. `npm audit --omit=dev --audit-level=high` -> `EXIT=1` (`1 critical`: `cross-spawn@7.0.6` `GHSA-ghv9-86vm-4v8m` via `exceljs -> archiver -> archiver-utils -> glob@11.1.0 -> foreground-child@3.3.1` pulled by `package.json:64`; `2 moderate`: `glob`, `minimatch`), aborting `.github/workflows/ci.yml:99`.
- **Per-Card Audit Verdicts (`01`–`15`):**

| Card   | Evaluated SHA         | Verdict                           | Decisive Reference per Exception                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------ | --------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **01** | `58ec0d3`             | `PASS`                            | `migrations.test.ts` `9/9` + `drill:backup-restore` pass (`PG 16.15` CI tracked on Card 13).                                                                                                                                                                                                                                                                                                                                                  |
| **02** | `aca9e56`             | `REWORK` _(Reopened)_             | `server/src/routes/payroll.ts:321-363` (`post`/`disburse` omit `includeSensitivePii: false`, leaking employee PII to `ACCOUNTANT`); CA partner role-matrix sign-off open (`EXECUTION_LOG.md:125`).                                                                                                                                                                                                                                            |
| **03** | `d7a0d7f`             | `PASS`                            | `ledger.test.ts` `20/20`, `close.test.ts` `8/8`, `complianceCalendar.test.ts` `9/9` pass.                                                                                                                                                                                                                                                                                                                                                     |
| **04** | `1a44d2e`             | `PASS`                            | `CLOSING_BALANCE_PROVED` close gate, BDT `50,000` fixture, and `ReconciliationPanel.tsx` (`impeccable`: `0` errors) pass.                                                                                                                                                                                                                                                                                                                     |
| **05** | `c5f1a4f` / `8487688` | `REWORK` _(Reopened)_             | `server/src/sales/receivablesService.ts:1077-1138` (`allocateSalesReceipt` missing `Idempotency-Key`); `server/src/sales/receivablesService.ts:676-692` (`writeOffAccountId` omitted from fingerprint); `server/src/purchases/supplierAdvanceService.ts:356-364` & `payablesService.ts:1476-1504` (AP blind key replay).                                                                                                                      |
| **06** | `91e0ecc`             | `REWORK` _(Reopened)_             | `server/src/payroll/payrollService.ts:1529` (`getPayrollRun` defaults `includeSensitivePii = true`, leaking PII on `/post` & `/disburse` at `L2366,2462,2555`).                                                                                                                                                                                                                                                                               |
| **07** | `0ba9dae`             | `PASS`                            | Dated cutoff (`100+20=120`), subsequent-period lock, `INVENTORY_CONTROL`, and `0035` Rule 21 drift pass.                                                                                                                                                                                                                                                                                                                                      |
| **08** | `cf9bee1`             | `REWORK` _(Open)_                 | `server/src/ledger/fixedAssetService.ts:1` fails `npm run format:check` (`EXIT=1`); `EXECUTION_LOG.md:300-301` live browser verification of `FixedAssetsPanel.tsx` not run.                                                                                                                                                                                                                                                                   |
| **09** | `cf9bee1` / `b56da38` | `REWORK` _(Open)_                 | `EXECUTION_LOG.md:342` missing 4 acceptance proofs (opening voucher through signed close, live PG batch-2 rollback, Jan corporate-tax export after Mar disposal, BDT `11,000` disposal tax split / browser import retry; `AST-010` unbuilt); `server/src/ledger/fixedAssetHistory.ts:1` fails `format:check`.                                                                                                                                 |
| **10** | `cf9bee1` / `b56da38` | `REWORK` _(Open)_                 | `server/src/reports/incomeTaxService.ts:325` (`L389,483,489,495,571` drop post-cutoff reversals); `server/src/compliance/calendarService.ts:1` fails `format:check`; live browser & Card 09 gate open (`EXECUTION_LOG.md:357`).                                                                                                                                                                                                               |
| **11** | `cf9bee1` / `b56da38` | `REWORK` _(Open)_                 | `server/src/reports/issuedEvidenceService.ts:398` (`SECTION_177_RETURN` queries mutable live return; `OWNER` download hash diverges from `routes/reports.ts:975` redacted hash); `server/src/reports/export.ts:1` fails `format:check`; tax-counsel sign-off open.                                                                                                                                                                            |
| **12** | `7a07c7d` / `8f3f244` | `BLOCKED`                         | Engineering, Impeccable (`0` errors), and CDP fault-injection/A4 PDF UAT pass; blocked on 3 human sign-offs (`EXECUTION_LOG.md:638-642`).                                                                                                                                                                                                                                                                                                     |
| **13** | `b56da38` / `0c1576c` | `REWORK` + `BLOCKED` _(Reopened)_ | `package.json:64` (`npm audit --omit=dev --audit-level=high` `EXIT=1`, critical `cross-spawn@7.0.6` `GHSA-ghv9-86vm-4v8m`); `.github/workflows/ci.yml:64` (`format:check` `EXIT=1` on 22 tracked files); cloud staging/CI PG `16.15`/SMTP/legal sign-offs open (`CARD_13_EVIDENCE.md:128-134`).                                                                                                                                               |
| **14** | `8487688` / `9f1e74d` | `REWORK` + `BLOCKED` _(Reopened)_ | `server/src/routes/sales.ts:501-511` (`GET /sales/vat-register` bypasses `service_sme`); `src/pages/masters/ItemPanel.tsx:53` (`isStockItem: true` default) + `server/src/routes/masters.ts:369-386` (reactivate lacks `EXC-03`); `src/pages/dashboard/DashboardPage.tsx:521` (`retryMissing` fires `403` VAT fetch); `docs/RELEASE_CHECKLIST.md:13-32` drift; `0/25` UAT & `5/5` signers unsigned (`CARD_14_SME_PILOT_DECISION.md:191-198`). |
| **15** | `1322d0b` / `dd9944b` | `BLOCKED` (`HOLD`)                | Two-client handover, `TEN-003` deferral, `TeamAccessPage.tsx` (`[]`), and `exportClosePackCsv` pass (note `src/shell/AppSidebar.tsx:186-199` unsaved-draft switch loss); blocked on `0/5` firm demand interviews, P11 build gate, CA partner UAT, and `5/5` signers unsigned (`CARD_15_PRACTICE_EDITION_DECISION.md:160-169`).                                                                                                                |

- **Named Release Approvers Gate:** Release approval requires the named people — `5/5` SME signers (`CARD_14_SME_PILOT_DECISION.md:191-198`), `5/5` separate Practice signers (`CARD_15_PRACTICE_EDITION_DECISION.md:160-169`), and Card 12's `3` human reviewers (`EXECUTION_LOG.md:638-642`) all remain `UNSIGNED`.
