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
  - `npm run test:server` (worker post-edit re-run) -> `EXIT=0`, `141.71s`, `38/38` files, `274/274` passed, `0` failed, `0` skipped. *(Note: an earlier concurrent run hit 1 intermittent `pg-pool` `57P01` teardown error on `complianceCalendar.test.ts` during `DROP DATABASE ... WITH (FORCE)`; standalone `complianceCalendar.test.ts` passed `8/8` and the clean re-run passed `38/38` with `0` errors.)*
  - `npm run check:secrets` (worker post-commit) -> `EXIT=0` (`PASS no high-confidence secrets in tracked files.`).
- **Exact-Commit `69b20bf` Baseline Run (`npm ci` + 15 Review-06 Commands):**

| Gate / Script | Exit | Seconds | Pass / Fail / Skip & Evidence |
|---|---:|---:|---|
| `npm ci` (isolated `%TEMP%\fintuity-npm-ci-check`) | 0 | 177.73 | Added 599 packages, audited 601; temp directory deleted afterwards. |
| `npm run check:secrets` | 0 | 4.51 | `PASS no high-confidence secrets in tracked files.` |
| `npm run typecheck` | 0 | 180.64 | `typecheck:app` + `typecheck:server` compiled with 0 errors. |
| `npm run lint` | 0 | 46.46 | `eslint .` passed with 0 diagnostics. |
| `npm run format:check` | 1 | 18.76 | 8 Prettier warnings solely on untracked `GEMINI.md` and `docs/reviews/69b20bf/00..06*.md`; 0 tracked failures. |
| `npm test` | 0 | 33.68 | `37/37` files, `236/236` passed, `0` skipped. |
| `npm run test:server` | 0 | 93.48 | `38/38` files, `271/271` passed, `0` skipped (all 19 DB integration files passed on disposable PG `17.11` DBs; resolves review-06's 19 setup failures / 139 skips caused by sandbox loopback EACCES). |
| `npm run migrate` (clean disposable DB) | 0 | 7.01 | `Applied 29 migration(s); 0 already recorded.` |
| `npm run migrate` (rerun idempotency) | 0 | 3.63 | `Applied 0 migration(s); 29 already recorded.` |
| `npm run migrate:status` | 0 | 3.90 | `29/29 APPLIED`; all 29 `schema_migrations` checksums verified; disposable DB dropped. |
| `npm run selfcheck` | 0 | 9.46 | `ALL CHECKS PASSED` (25/25 tax vectors; generated audit pack cleaned). |
| `npm run selfcheck:render` | 0 | 6.52 | `4/4` SSR entries passed (`sign-in`, `protected app`, `marketing landing`, `authenticated shell`). |
| `npm run drill:backup-restore` | 0 | 21.65 | PG `17.11` `pg_dump`/`pg_restore`: 29 migrations, 94 tables, sentinel restored, disposable DBs dropped. |
| `npm run build` | 0 | 110.09 | `tsc --noEmit && vite build` succeeded; emitted warning that `VITE_PUBLIC_SITE_URL` is `http://localhost:3000` from `.env`. |
| `npm run check:bundle` | 0 | 2.13 | `Bundle budgets met for 120 chunk(s).` |
| `npm run check:built-security` | 0 | 1.49 | `13/13` static CSP/security checks passed. |
| `npm run build:server` | 0 | 21.77 | `tsc -p tsconfig.build.json` succeeded. |

- **CI Prerequisite Gaps (`.github/workflows/ci.yml`, left unmodified):**
  1. CI targets `postgres:16.15-alpine` while `ubuntu-latest` does not explicitly pin `postgresql-client-16` required by `scripts/backup-restore-drill.mjs` major-version match check.
  2. CI does not set `VITE_PUBLIC_SITE_URL` during `npm run build` (bakes localhost canonical/OG URLs).
  3. Local parity was verified on `PostgreSQL 17.11`, not `16.15`.
- **Historical Top-25 Triage Register (`UHR-P0 01..25` from Review 02 & Review Crosswalk):**

| # | Historical UHR-P0 | Disposition | Owning Card | Required Regression / Evidence |
|---:|---|---|---|---|
| 01 | Journal posting trigger | Changed (`0029:58-105,141-171`) | `03` | Reject direct `POSTED`, sequence `hash_seq`, protect hash columns across concurrent retries. |
| 02 | Verifier returns false success | Changed (`ledgerService.ts:2222-2295`) | `03` | Document/version digest scope; prove changed account with equal totals behavior (`FIN-08`). |
| 03 | Six services inflate money | Partial (`transfer`, `fee`, `pettyCash`, `pdc`, `payroll`) | `03`/`04`/`06` | Round-trip integer-poisha regression for every matching, variance, and reversal input path. |
| 04 | VAT draft references absent fields | Changed (`registers.ts:623-633`) | `10` | Branch scope and period bounds on VAT registers (`FIN-05`). |
| 05 | Fiscal-year close source rejected | Changed (`constants.ts:33-35`, `closeService.ts`) | `03` | Execute locked final-period close and verify `CLOSING`/`CLOSE`/`WPPF` across all callers. |
| 06 | Fabricated nine-tab workbook | Partial (`export.ts`) | `11` | Single-snapshot multi-sheet consistency and cutoff/assurance disclosure (`FIN-07`). |
| 07 | Drill-down manufactures hash | Changed (`withholdingService.ts:1285-1323,1444`) | `03`/`11` | Bind exported proof hash to stored chain & documented `FIN-08` assurance scope. |
| 08 | MFS self-signing/actor | Partial (`mfsWebhookService.ts`) | `05` | End-to-end actor/signature, idempotent suspense receipt, fee/gross/net, reviewed clearance. |
| 09 | Payroll unguarded, collision, no disbursement GL | Partial (`routes/payroll.ts`, `payrollService.ts`) | `06` | Eligibility, immutable approved payee snapshot, dated split bank/wallet settlement (`FIN-02`/`03`). |
| 10 | Tax schedule setting rejected/automatic approval | Partial (`0028:170-181`, `taxRateService.ts:408-440`) | `10`/`11` | Verify separation/authorization on all onboarding/import paths + rule version provenance. |
| 11 | Every subledger reversal blocked | Changed at central guard (`ledgerService.ts:1632-1638`) | `03` | Execute reversal & rollback paths across every subledger under shared posting contract. |
| 12 | PO/GRN all endpoints fail | Partial (`purchaseService.ts:3817,3878,3971`) | `05` | End-to-end PO -> GRN -> bill matching with line item identity & quantity rejection. |
| 13 | Stock-count invalid columns | Partial (`stockCountService.ts:382-398,717,756`) | `07` | Full stock-count execution with effective cutoff & intervening stock movements. |
| 14 | Petty cash/PDC invalid account column | Changed in selected reads (`pettyCashService`, `pdcService`) | `04` | Verify end-to-end petty cash/PDC & bank reconciliation evidence gates. |
| 15 | Corporate-tax SQL/API fracture | Partial (`incomeTaxService.ts`, `routes/reports.ts`) | `10` | Dated asset/liability scope, branch attribution, UI/export parity (`FIN-06`). |
| 16 | Mushak 6.10 / 6.2.1 nonexistent columns | Changed in named queries (`registers.ts`) | `10` | Execute Mushak register queries against real DB with branch/period bounds. |
| 17 | Systemic reversal asymmetry | Partial (`reconciliationService.ts`, `closeService.ts`) | `05`/`10` | Dated AR open-items with post-cutoff reversals; dated withholding after reversal (`FIN-07`). |
| 18 | Issued 6.6 blocks deposit | Changed at certificate attach path (`treasuryService.ts`) | `10` | Test concurrency, certificate attach/cancellation, and dated deposit scope. |
| 19 | Supplier payments ignore advances | Partial (`payablesService.ts`) | `05` | Execute multi-company supplier advance allocation and payment settlement. |
| 20 | Import BoE, supplementary duty and debit-note constraints | Changed (`0028:184-241`) | `05` | Execute populated upgrade and live posting path for import BoE / SD / debit note. |
| 21 | PSR uplift discarded | Partial (`purchaseService.ts:2489`) | `05`/`10` | Verify effective date, preview/post parity, and qualified rule applicability. |
| 22 | AR ageing omits AIT/VDS and advances | Partial (`receivablesService.ts`, `0028:243-284`) | `05` | Dated AR cutoff, partial receipts, AIT/VDS deductions, and advance lifecycle. |
| 23 | Multi-item inventory reversal/manufacturing mapping | Uninspected end to end | `07` | Execute multi-item reversal & Mushak 4.3 ingredient variance persistence on replay. |
| 24 | Frontend API/COA anomalies | Uninspected in register | `08`/`12` | Verify fixed-asset form/API ID & account-role checks (`08`) and operator UI journeys (`12`). |
| 25 | CI and frozen migration fixture | Local `58ec0d3` PASS; CI PG `16.15` pending | `01`/`13` | Card `01` proved clean/`0028→0029`/backup parity on PG `17.11`; Card `13` proves CI/staging PG `16.15`. |

- **Open Prerequisites / Decisions + Owners:**
  1. Run CI/staging gates on `PostgreSQL 16.15` + pin `postgresql-client-16` and production `VITE_PUBLIC_SITE_URL` in `.github/workflows/ci.yml` — **Owner:** CI / Platform lead (`Card 13`).
  2. Guard `server/tests/helpers/testDatabase.ts` `pool.on('error', ...)` against `57P01` races during `DROP DATABASE ... WITH (FORCE)` teardown — **Owner:** Platform / CI lead.
  3. Untracked `GEMINI.md` and `docs/reviews/69b20bf/*.md` fail repo-wide `prettier --check .` in dirty local workspace (tracked files clean) — **Owner:** Release lead.
- **Next Eligible Cards:** `02 · Client boundaries and payroll privacy`, `03 · Posting identity, lock and proof`.

---

## Card 02 · Client boundaries and payroll privacy

- **Status:** `PASS` (independent reviews: `code-reviewer` `REWORK` on `a8fd3cf` -> `re-reviewer` `REWORK` on `6a071bc` [5/6 closed] -> `re-reviewer` `PASS` on `aca9e56`)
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

- **Status:** `PASS` (`code-reviewer` `With fixes` on `3b5eda3..b7a6f55` -> `re-reviewer` `PASS` on `b7a6f55..c5f1a4f`, `2/2` Important and `4/4` Minor findings `ADDRESSED`, zero new breakage)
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

- **Status:** `PASS` (`code-reviewer` `CHANGES_REQUIRED` on `eba7612` -> `re-reviewer` `PASS` on `91e0ecc`, `3/3` Important + `4/4` Minor + Recommendation `ADDRESSED`, zero Critical/Important breakage)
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
