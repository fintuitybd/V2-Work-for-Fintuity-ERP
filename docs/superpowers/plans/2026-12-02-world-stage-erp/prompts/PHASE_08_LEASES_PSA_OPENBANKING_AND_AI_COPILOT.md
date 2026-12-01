# Phase 08 — IFRS 16 Leases, PSA Projects, T&E Cards, OpenBanking Feeds, Custom Report Builder, AI Copilot & SOC 2 Pack

**Target Sessions:** 3 sessions (`4` atomic tasks; checkpoint after Tasks 1 and 2).  
**Primary Domain Skill:** `.agents/skills/erp-financial-invariants/SKILL.md` (Tasks 1–3) + `.agents/skills/erp-browser-qa/SKILL.md` (Task 4).  
**Prerequisites:** `PHASE_07` (`7A`, `7B`, `7C`) marked `DONE` in `EXECUTION_STATE.md`.

---

## Ready-to-Paste Session Launch Prompt

```text
Execute PHASE_08 (IFRS 16 Leases, PSA Projects, OpenBanking, AI Copilot & SOC 2 Readiness) using Superpowers (`subagent-driven-development`).
1. Run `npm run preflight`.
2. Load `.agents/skills/erp-session-orchestrator/SKILL.md` and `.agents/skills/erp-financial-invariants/SKILL.md`.
3. Read `docs/superpowers/plans/2026-12-02-world-stage-erp/EXECUTION_STATE.md` and ONLY `docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_08_LEASES_PSA_OPENBANKING_AND_AI_COPILOT.md`.
4. Max 1 active implementer + sequential `spec-reviewer` -> `code-reviewer`. Commit and checkpoint after every task; stop cleanly at ~65% context.
```

---

## Task Breakdown

### Task 1: IFRS 16 / ASC 842 Lease Accounting & Fixed Asset CWIP / Revaluation / Componentization (`implementer-pro`)

- **Files:** Create `server/migrations/0055_ifrs16_leases_and_asset_cwip.up.sql` & `.down.sql`; create `server/src/leases/leaseService.ts` + `server/src/routes/leases.ts`; extend `server/src/ledger/fixedAssetService.ts` (CWIP capitalization from AP bills, IAS 16 upward/downward revaluation reserve, partial disposal, component split, QR physical asset label sheets).
- **Interfaces:** Present-value calculation using integer scaled discount factors, automated monthly ROU Asset amortization + Lease Liability interest/principal split journals, and lease modification remeasurement.
- **Verify:** `npx vitest run server/tests/integration/ifrs16LeasesAndAssets.test.ts` _(Session Split Point 1)_.

### Task 2: Project Accounting / PSA (Timesheets, WIP, Milestones) & Employee Expense Claims / Corporate Cards (`implementer`)

- **Files:** Create `server/migrations/0056_projects_psa_and_expenses.up.sql` & `.down.sql`; create `server/src/projects/projectService.ts`, `server/src/expenses/expenseService.ts`, `server/src/routes/{projects,expenses}.ts`; add Precision OS V3 views under `/app/accounting/projects` and `/app/payroll/expenses` (mobile receipt upload + policy limits + corporate card feed reconciliation + Employee Self-Service payslip/claim portal).
- **Verify:** `npx vitest run server/tests/integration/projectsAndExpenses.test.ts` _(Session Split Point 2)_.

### Task 3: OpenBanking Live Feeds, 13-Week Rolling Cash Forecast & Custom Report Builder (`implementer`)

- **Files:** Create `server/migrations/0057_openbanking_forecast_custom_reports.up.sql` & `.down.sql`; create `server/src/banking/{openBankingAdapter,camt053Parser,cashForecastService}.ts` (Plaid/Tink/SaltEdge adapter contract + ISO 20022 `camt.053` / SWIFT MT940 parser + 13-week direct cash-flow projection from AR/AP due dates, recurring schedules & payroll); create `server/src/reports/customReportBuilderService.ts` (drag-and-drop row/column formula builder over `account_period_balances` + dimensions + budgets).
- **Verify:** `npx vitest run server/tests/integration/openBankingAndForecast.test.ts`.

### Task 4: Citation-Grounded Audit-Safe AI Finance Copilot & SOC 2 Type II Evidence Pack (`implementer`)

- **Files:** Create `server/src/copilot/{copilotService,ledgerTools,anomalyDetector}.ts` + `server/src/routes/copilot.ts` + `src/components/precision/CopilotDrawer.tsx`; update `docs/SECURITY_REVIEW.md` and `docs/RELEASE_CHECKLIST.md` with SOC 2 CC1–CC9 / ISO 27001 / GDPR automated control evidence export.
- **Guardrail Contract:** Copilot operates strictly read-only over tenant-RLS tool calls (never posts unapproved journals), cites exact `journalNumber` / `documentNo` / `accountCode` on every numerical claim, and flags posting anomalies (weekend backdating, duplicate vendor amounts, Benford/threshold splitting) in the Command Center Action Inbox.
- **Phase 08 & World-Stage Final Certification Gate:** Run full CI pipeline (`npm run check:secrets`, `npm audit --omit=dev --audit-level=high`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, `npm run test:server`, `npm run selfcheck`, `npm run build`, `npm run check:bundle`, `npm run check:built-security`, `npm run drill:backup-restore`, `impeccable detect --json src`) + Browser QA + `final-reviewer`. Update `EXECUTION_STATE.md` to `WORLD_STAGE_COMPLETE`.
