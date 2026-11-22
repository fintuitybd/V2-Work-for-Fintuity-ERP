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
