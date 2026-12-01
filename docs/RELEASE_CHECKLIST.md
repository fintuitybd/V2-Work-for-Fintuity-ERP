# Release checklist

**Rule:** this checklist does not waive accounting or security gates. A checked box requires attached
evidence, not an intention. The release is **not approved** while any mandatory gate is open.

## A. Code and accounting gates

| Gate                                        | Evidence required                                          | Current status (`dd9944b` — independent Superpowers audit)                                                          |
| ------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Typecheck clean                             | `npm run typecheck` exit 0                                 | PASS (verified on `dd9944b`)                                                                                        |
| Lint clean                                  | `npm run lint` exit 0 (warnings recorded)                  | PASS (verified on `dd9944b`)                                                                                        |
| Format clean                                | `npm run format:check` exit 0                              | **FAIL (`EXIT=1` on 22 tracked files; blocks `.github/workflows/ci.yml:64`)**                                       |
| Frontend tests                              | `npm test` exit 0                                          | **PASS (`287/287` across `43/43` files, `0` skipped)** — verified on `dd9944b`                                      |
| Server unit/integration tests               | `npm run test:server` with `TEST_DATABASE_URL`             | **PASS (`336/336` across `43/43` files on PG `17.11`, `0` skipped; PG `16.15` CI pending)** — verified on `dd9944b` |
| Domain self-checks + golden tax suite       | `npm run selfcheck` exit 0                                 | PASS (25/25 golden vectors)                                                                                         |
| Production frontend build                   | `npm run build` exit 0 (with HTTPS `VITE_PUBLIC_SITE_URL`) | PASS (verified in Card 13 run)                                                                                      |
| Server build                                | `npm run build:server` exit 0                              | PASS (verified in Card 13 run)                                                                                      |
| Migration apply/rollback/reapply            | integration test + staging rehearsal                       | PASS on disposable PG 17.11 (`0028->0036` + clean `36/36`)                                                          |
| Backup restore drill                        | `npm run drill:backup-restore` + `drill:staging-recovery`  | PASS on disposable PG 17.11 (encrypted AES-256-GCM + least-privilege role); PG 16.15 CI pending                     |
| Journal balance/immutability                | server integration + property tests                        | PASS                                                                                                                |
| Period rejection (UNKNOWN/CLOSED/LOCKED)    | server integration tests                                   | PASS                                                                                                                |
| Reversal once-only + linked effects         | server integration tests                                   | PASS                                                                                                                |
| AR/AP/VAT/treasury/inventory control proofs | server integration tests                                   | PASS for tested scenarios                                                                                           |
| Close maker-checker and lock                | server integration tests                                   | PASS                                                                                                                |
| Audit log append-only/export                | server integration tests                                   | PASS                                                                                                                |

## B. Security gates

| Gate                      | Evidence required                             | Current status (`dd9944b` — independent Superpowers audit)                                                                                 |
| ------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Secret scan               | `npm run check:secrets` exit 0                | PASS                                                                                                                                       |
| Dependency audit          | no critical/high findings                     | **FAIL (`1 critical`: `cross-spawn@7.0.6` `GHSA-ghv9-86vm-4v8m` via `package.json:64` `glob` override; `2 moderate`; blocks `ci.yml:99`)** |
| Container/image scan      | scanner report on the deployed image          | NOT RUN — Docker unavailable locally                                                                                                       |
| SAST/DAST                 | chosen tooling report                         | NOT RUN — no tool configured                                                                                                               |
| Security headers/CSP      | `npm run check:built-security` + edge headers | PASS in build + local TLS edge rehearsal; external host NOT VERIFIED                                                                       |
| CSRF/session/cookies      | auth integration tests                        | PASS (verified `HttpOnly`, `SameSite=Lax`, `Secure` over local TLS)                                                                        |
| Rate limits               | auth/public integration tests                 | PASS                                                                                                                                       |
| Tenant isolation          | cross-company integration tests               | PASS (including scoped tenant exit export)                                                                                                 |
| Role/auditor enforcement  | role-matrix integration tests                 | PASS                                                                                                                                       |
| Export permission/audit   | report/audit export tests                     | PASS                                                                                                                                       |
| File upload limits        | code review + import tests                    | PASS for client guard and 1 MiB API body limit                                                                                             |
| PII masking/redaction     | unit tests + code review                      | PASS for logs + payroll PII redaction; legal review still required                                                                         |
| Production email delivery | provider configured and delivery observed     | **PARTIAL** — `SmtpEmailSender` proven against local SMTP sink; live SES/provider credentials pending                                      |

## C. Localization and accessibility gates

| Gate                                           | Evidence required            | Current status (`dd9944b` — independent Superpowers audit)                                                        |
| ---------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| English/Bangla key parity                      | `tests/localization.test.ts` | PASS — complete, non-empty, placeholders match                                                                    |
| Number/date/currency formatting                | `tests/localization.test.ts` | PASS                                                                                                              |
| No hard-coded English in Bangla session        | screen audit                 | PARTIAL — Card 12 (`7a07c7d`) fixed setup/dashboard/auth/close/print UX; deep excluded panels remain English-only |
| Native accountant terminology review           | signed review record         | **NOT AVAILABLE** — Card 12 human sign-off #1 (Bangladesh accounts team) OPEN                                     |
| Report/PDF/Excel labels in both languages      | review evidence              | PARTIAL — Chrome CDP A4 EN/BN PDFs verified (`7a07c7d`); physical paper print & statutory review OPEN             |
| Self-hosted fonts                              | no Google Fonts request      | PASS                                                                                                              |
| No working text below 12px in production pages | DOM/source audit             | PASS for reviewed production pages; demo remains legacy                                                           |
| Keyboard/focus/skip link                       | browser checks               | PASS in Card 12 Chrome CDP checks (drawer focus trap, Escape, Tab); physical AT pending                           |
| Screen-reader pass in Bangla                   | manual evidence              | **NOT RUN** — Card 12 human sign-off #3 (`NVDA` / `VoiceOver`) OPEN                                               |
| 360/768/1440 screenshots                       | evidence pack                | PASS in Card 12 CDP (`320`, `360×800`, `640`, `800`, `1280×800`)                                                  |

## D. Performance gates

| Gate                            | Evidence required             | Current status (`dd9944b` — independent Superpowers audit)                                                                                                                                                                                                                                                                              |
| ------------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bundle budgets                  | `npm run check:bundle` exit 0 | PASS — `122` chunks                                                                                                                                                                                                                                                                                                                     |
| Route splitting/lazy XLSX       | build output                  | PASS                                                                                                                                                                                                                                                                                                                                    |
| Report performance budget       | integration test              | PASS — 500-journal P&L under 10 s ceiling                                                                                                                                                                                                                                                                                               |
| Query indexes                   | migration review              | PASS — company/date/status/account indexes present                                                                                                                                                                                                                                                                                      |
| Pagination on list APIs         | code review                   | PASS for implemented lists                                                                                                                                                                                                                                                                                                              |
| Load test at target concurrency | load-test report              | PASS on disposable PG 17.11 (`8487688`) — Profile 1 SME (5 VU, 10k journals, 300 assets: `p50=30.21ms`, `p95=69.10ms`, `max=239.92ms`, `under2sBudget: true`), Profile 2 Practice (25 VU, 50 clients, 1,001 assets: `p95=477.24ms`, `under2sBudget: true`), 1,001-asset batch (`4,044ms`, replay `9ms`); external cloud staging pending |

## E. Release operations gates

| Gate                           | Evidence required                      | Current status (`dd9944b` — independent Superpowers audit)                                                                      |
| ------------------------------ | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Staging deployment             | staging URL + smoke evidence           | **PARTIAL** — local HTTPS + SMTP synthetic staging passed; external cloud origin pending (`INFRA-01`)                           |
| Migration rehearsal on staging | command output on staging              | PASS on disposable PG 17.11 (`0028->0036`); external PG 16.15 pending                                                           |
| Pilot exclusion enforcement    | server route gate for excluded modules | **REWORK (reopened at `dd9944b`: `routes/sales.ts:501`, `ItemPanel.tsx:53`, `routes/masters.ts:369`, `DashboardPage.tsx:521`)** |
| Accountant UAT (2–3 users)     | signed scenario results                | **NOT AVAILABLE** — Card 14 automated SME workbook passed (`PG 17.11`), human staging UAT NOT EXECUTED                          |
| Tax-counsel/rule-pack approval | named reviewer + source references     | **NOT AVAILABLE** — pack remains `PENDING_TAX_COUNSEL`                                                                          |
| Legal/privacy/terms review     | approved documents                     | **NOT AVAILABLE** — formal terms & retention pending legal review                                                               |
| Rollback plan                  | tested restore/rollback evidence       | PARTIAL — encrypted offsite restore & reconciliation rehearsed locally; external infra pending                                  |
| Monitoring/alerts live         | alert test evidence                    | **NOT RUN** — vendor/host decision outstanding                                                                                  |
| Support playbook               | this repository                        | PASS — `docs/SUPPORT_PLAYBOOK.md` (named owners still OPEN)                                                                     |
| Admin/accountant guides        | this repository                        | PASS — drafts, native review required                                                                                           |
| Human release sign-off         | named approver and date                | **NOT PROVIDED** — 5/5 Card 14 named signers UNSIGNED (`CARD_14_SME_PILOT_DECISION.md`)                                         |

## Go/no-go

**Current SME Pilot decision (Card 14): NO-GO (`REWORK` + `HOLD`).** Fresh verification at `dd9944b` passed `npm test` (`287/287`),
`test:server` (`336/336` on disposable PG `17.11`), `selfcheck` (`25/25`), `selfcheck:render` (`4/4`), production builds (`122` chunks, `13` security checks),
and `drill:backup-restore` (`36` migrations, `100` tables), **but** the whole-branch Superpowers audit **reopened** Cards `02`, `05`, `06`, `08`–`11`, `13`, and `14` (`REWORK`) due to:
`npm audit --omit=dev --audit-level=high` failing (`1 critical`: `cross-spawn@7.0.6` `GHSA-ghv9-86vm-4v8m`), `npm run format:check` failing on 22 tracked files (`.github/workflows/ci.yml:64`),
unredacted payroll PII on `/post` & `/disburse` (`routes/payroll.ts:321-363`), unguarded `allocateSalesReceipt` idempotency (`receivablesService.ts:1077`), `GET /sales/vat-register` `EXC-05` bypass (`routes/sales.ts:501`),
`ItemPanel.tsx:53` / `routes/masters.ts:369`, and `DashboardPage.tsx:521` SME retry `403`. Card 14 SME pilot remains **`HOLD`** pending all reopened `REWORK` items,
`INFRA-01` (live cloud HTTPS staging + SMTP + monitoring/alerts + GitHub CI `postgres:16.15-alpine` + container image scan),
Card 12's 3 human sign-offs, human staging UAT + parallel-books match, tax-counsel approval, legal/privacy/retention review, and all **5 named stakeholder signatures** in `CARD_14_SME_PILOT_DECISION.md`.

**Current Practice Edition decision (Card 15, separate): NO-GO (`HOLD`).** Automated two-client handover, open-draft client-switch isolation,
per-client grant/revocation UI + API, and reproducible issued-evidence checks passed on disposable PG `17.11` (`1322d0b` / `dd9944b`: `npm test` `287/287`, `test:server` `336/336`, `0` skipped).
Practice Edition remains strictly excluded from SME pilots (`EXC-07`), and both P11 production portfolio implementation (`TEN-003`) and paid Practice release remain **`HOLD`** pending practicing-firm monthly close-file demand validation (`0/5` interviews),
reopened Cards `02`, `05`, `06`, `10`, `11`, `13`, `14` (`REWORK`) & `INFRA-01` closure, independent CA partner staging UAT, MFA/governance review, and all **5 separate named stakeholder signatures** in `CARD_15_PRACTICE_EDITION_DECISION.md`.
