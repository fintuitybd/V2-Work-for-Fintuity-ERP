# Phase 03 — Full Frontend UX Redesign Rollout (Slices 3A, 3B, 3C) & Demo Split-Brain Retirement

**Target Sessions:** 3 dedicated sessions (**1 slice per session** — never combine slices into one session!).  
**Primary Domain Skill:** `.agents/skills/erp-workstation-ux/SKILL.md` + `.agents/skills/erp-browser-qa/SKILL.md` at each slice gate.  
**Prerequisites:** `PHASE_02` marked `DONE` in `EXECUTION_STATE.md`.

---

## Ready-to-Paste Session Launch Prompt (Pick Active Slice: `3A`, `3B`, or `3C`)

```text
Execute PHASE_03 Slice <3A|3B|3C> of the Fintuity World-Stage ERP plan using Superpowers (`subagent-driven-development`).
1. Run `npm run preflight`.
2. Load `.agents/skills/erp-session-orchestrator/SKILL.md` and `.agents/skills/erp-workstation-ux/SKILL.md`.
3. Read `DESIGN.md`, `docs/superpowers/plans/2026-12-02-world-stage-erp/EXECUTION_STATE.md`, and ONLY the active Slice section of `docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_03_FRONTEND_REDESIGN_WORKSTATIONS.md`.
4. Max 1 active implementer + sequential `spec-reviewer` -> `code-reviewer`. After slice tests pass, load `.agents/skills/erp-browser-qa/SKILL.md` and verify rendered UI across 1440/768/375 and Light/Dark/.hc.
5. Commit atomically, update `EXECUTION_STATE.md`, and STOP cleanly after this slice with the next slice's copy-paste prompt.
```

---

## Slice 3A (Session 1): Action-Inbox Command Center (`/app`) & Sales/AR Workstation

### Task 1: Replace 1,996-Line `DashboardPage.tsx` with Precision Command Center (`implementer`)

- **Files:** Refactor `src/pages/dashboard/DashboardPage.tsx` (`<= 350` lines) + create `src/pages/dashboard/ActionInbox.tsx`, `src/pages/dashboard/QuickActionsPanel.tsx`, `src/pages/dashboard/CloseProgressCard.tsx`.
- **Contract:** Powered by TanStack Query `useQuery(['dashboard-snapshot', companyId])` against `/api/v1/companies/:id/dashboard/snapshot` (1 call, zero 19-request waterfall). Renders 3 clean bands: (1) `KpiStrip` (Cash, AR + Overdue, AP + Due This Week, Net Cash Flow MTD), (2) 65%/35% split with **Actionable Approval & Exception Inbox** (tabs: _Needs Approval_, _Unreconciled Bank_, _Overdue Invoices_, _Upcoming Filings_ with 1-click inline actions) + **Quick Actions & Close Progress Meter**. Zero marketing greetings, zero dark cash hero panels.
- **Test:** `tests/dashboard.test.ts` (assert 1 snapshot query, skeleton state, degraded error banner on `500`, zero silent zeroes).

### Task 2: Redesign Sales/AR Workstation (`/app/sales/*`) (`implementer`)

- **Files:** Split `src/pages/sales/SalesPage.tsx` & `src/pages/sales/InvoiceFormPanel.tsx` (`1,502` LOC) into nested route modules (`SalesInvoicesView.tsx`, `SalesQuotesView.tsx`, `SalesReceiptsView.tsx`, `SalesCustomersView.tsx`, `SalesAgeingView.tsx`, `InvoiceComposer.tsx`).
- **Contract:** Virtualized `DataGrid` with status tabs (`All | Draft | Awaiting Payment | Overdue | Paid`), server-side pagination/filtering, bulk action bar, right-hand `SlideOverDrawer` for document detail + inline receipt recording, distraction-free full-width invoice composer using dynamic tax rates from API (remove hardcoded `1500/500/750` bps from `InvoiceFormPanel.tsx:84-89`).
- **Slice 3A Gate:** `npx vitest run tests/dashboard.test.ts tests/ops-workflow-ui.test.ts tests/design-system-purity.test.ts` + `impeccable detect --json src/pages/dashboard src/pages/sales` (`[]`) + Browser QA. Commit & update `EXECUTION_STATE.md` -> `PHASE_03B`.

---

## Slice 3B (Session 2): Spend/AP Split-Screen PDF+OCR Studio & 1-Key Bank Reconciliation Queue

### Task 3: Redesign Spend/Purchases Workstation (`/app/purchases/*`) with Split-Screen Attachment Viewer (`implementer`)

- **Files:** Split `src/pages/purchases/PurchasesPage.tsx` & `src/pages/purchases/PurchaseFormPanel.tsx` (`1,870` LOC) into nested views (`SpendInboxView.tsx`, `BillsView.tsx`, `PurchaseOrdersView.tsx`, `GrnView.tsx`, `PaymentsView.tsx`, `VendorsView.tsx`) + create `src/components/precision/SplitPdfCodingPane.tsx`.
- **Contract:** Drag-and-drop bill upload to Phase 01 `/attachments` vault; left pane renders zoomable PDF/image preview; right pane renders keyboard-first coding lines (`Tab`/`Enter`) + live PO/GRN 3-way match status pills + slide-over payment drawer.

### Task 4: Redesign Banking & High-Speed 1-Key Reconciliation (`/app/banking/*`) (`implementer`)

- **Files:** Refactor `src/pages/banking/BankingPage.tsx` & `XeroReconcileFeedPanel.tsx` into nested routes (`/accounts`, `/reconcile`, `/transfers`, `/cheques`, `/petty-cash`) while preserving required smoke-test exports or updating `tests/banking-render-smoke.test.ts` cleanly.
- **Contract:** Account strip at top; 2-column reconciliation queue with keyboard shortcuts (`J`/`K` navigate lines, `Enter` confirm top match, `C` create entry/rule, `T` transfer); optimistic TanStack Query updates with rollback on error.
- **Slice 3B Gate:** `npx vitest run tests/banking-render-smoke.test.ts tests/ops-workflow-ui.test.ts` + `impeccable detect --json src/pages/purchases src/pages/banking` (`[]`) + Browser QA. Commit & update `EXECUTION_STATE.md` -> `PHASE_03C`.

---

## Slice 3C (Session 3): Accounting, Statement Studio, Settings & Retire 30K-LOC Split-Brain Demo Engine

### Task 5: Redesign Accounting (`/app/accounting/*`), Reports Statement Studio, Payroll & Settings (`implementer`)

- **Files:** Decompose `src/pages/reports/ReportsPage.tsx` (`2,628` LOC), `src/pages/payroll/PayrollPage.tsx` (`2,869` LOC), `src/pages/treasury/TreasuryPage.tsx` (`2,178` LOC), `src/pages/ledger/LedgerPage.tsx`, and `src/pages/setup/CompanySetupPage.tsx` into nested Precision OS V3 hubs (`<= 450` lines/component).
- **Contract:** Keyboard-first spreadsheet journal grid with sticky `Dr = Cr` footer; Statement Studio with sticky comparative period/dimension bar and click-any-line `SlideOverDrawer` drilling straight to GL journals & S3 source attachments; unified `/app/settings/*` hub.

### Task 6: Retire Split-Brain Client Demo Engine (`30,325` LOC) & Ship Real Server-Backed Practice Cockpit (`implementer`)

- **Files:** Create `server/src/routes/practice.ts` + `server/src/company/practicePortfolioService.ts` + `src/pages/practice/PracticeCockpitPage.tsx` (real multi-client entity roster, close status, overdue filings, 1-click entity switch gated by user's actual `company_memberships`); delete duplicate client-side ERP workspaces `src/workspaces/*` and legacy browser-only engine modules in `src/core/{ledger,ifrs-engine,tax-engine}` (retaining shared pure formatters/i18n helpers); route demo/evaluation flows to an explicit isolated sandbox tenant.
- **Slice 3C & Phase 03 Final Gate:** `npm run typecheck` ; `npm run lint` ; `npm test` ; `npm run test:server` ; `npm run build` ; `npm run check:bundle` ; `impeccable detect --json src` (`[]`) + full Browser QA + `final-reviewer`. Commit & update `EXECUTION_STATE.md` -> `PHASE_04`.
