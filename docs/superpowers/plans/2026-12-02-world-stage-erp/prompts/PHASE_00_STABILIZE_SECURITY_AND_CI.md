# Phase 00 — Stabilize CI, Security, Payroll PII, Idempotency & Reporting Accuracy

**Target Sessions:** 1–2 sessions (`5` atomic tasks; checkpoint after Task 3 if context approaches 60%).  
**Primary Domain Skill:** `.agents/skills/erp-financial-invariants/SKILL.md`  
**Prerequisites:** Clean branch from `75bfbaf` (`git checkout -b feat/phase-00-stabilize`).

---

## Ready-to-Paste Session Launch Prompt

```text
Execute PHASE_00 of the Fintuity World-Stage ERP plan using Superpowers (`subagent-driven-development`).
1. Run `npm run preflight`.
2. Load `.agents/skills/erp-session-orchestrator/SKILL.md` and `.agents/skills/erp-financial-invariants/SKILL.md`.
3. Read `docs/superpowers/plans/2026-12-02-world-stage-erp/EXECUTION_STATE.md` and ONLY `docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_00_STABILIZE_SECURITY_AND_CI.md`.
4. Start at the first incomplete task in Phase 00. Use max 1 active implementer + sequential `spec-reviewer` -> `code-reviewer`. Commit atomically and update `EXECUTION_STATE.md` after every task.
5. Stop cleanly after Task 3 (or ~65% context) or upon Phase 00 completion, outputting the updated fresh-session resume prompt.
```

---

## Scope & Non-Goals

- **In Scope:** Resolve all active P0/P1 blockers at `75bfbaf` so CI (`ci.yml`), security audit, payroll privacy, settlement idempotency, sales KPI accuracy, IFRS metadata classification, and historical tax/evidence reproducibility are 100% green.
- **Non-Goals:** Do NOT introduce PostgreSQL RLS (Phase 01), TanStack Query or Precision OS V3 UI redesign (Phases 02–03), or multi-currency schema changes (Phase 05).

---

## Task Breakdown

### Task 1: Fix Critical `cross-spawn` CVE, Remove Unused Mono Font & Pass Prettier CI (`implementer-flash`)

**Files:**

- Modify: `package.json:49-66` (`overrides` + remove `@fontsource-variable/jetbrains-mono`)
- Modify: `package-lock.json`
- Modify: 23 unformatted tracked files reported by `npm run format:check`

**Steps:**

- [ ] **Step 1:** Run `npm audit --omit=dev --audit-level=high` and `npm run format:check` to capture baseline failures.
- [ ] **Step 2:** Remove `@fontsource-variable/jetbrains-mono` from `package.json`, update `overrides` so `cross-spawn` resolves to a patched non-vulnerable release (`>=7.1.0` or patched `glob`), run `npm install`, then run `npm run format`.
- [ ] **Step 3:** Verify `npm audit --omit=dev --audit-level=high`, `npm run format:check`, and `npm run typecheck` all exit `0`.
- [ ] **Step 4:** Commit: `fix(ci): resolve cross-spawn CVE, remove unused mono font, and format tracked files`.

---

### Task 2: Fail-Closed Payroll PII Redaction & Service-SME Pilot Scope Guards (`implementer`)

**Files:**

- Modify: `server/src/payroll/payrollService.ts` (`getPayrollRun` default `includeSensitivePii = false`)
- Modify: `server/src/routes/payroll.ts:290-385` (pass `includeSensitivePii: request.auth.permissions.includes('VIEW_PAYROLL_PII')` on `/approve`, `/post`, `/disburse`, `/acknowledge-historic-payout`)
- Modify: `server/src/routes/sales.ts:495-520` (enforce `service_sme` exclusion on `GET /sales/vat-register`)
- Modify: `server/src/routes/masters.ts:360-385` (enforce `EXC-03` guard on `/items/:itemId/reactivate`)
- Modify: `src/pages/masters/ItemPanel.tsx:45-65` (default `isStockItem: false` under `service_sme`)
- Modify: `src/pages/dashboard/DashboardPage.tsx:510-540` (skip `VAT_RETURN_DRAFT` in `retryMissing` under `service_sme`)
- Test: `server/tests/integration/payroll.test.ts`, `tests/ops-workflow-ui.test.ts`

**Interfaces:**

- `getPayrollRun(db, companyId, runId, options?: { includeSensitivePii?: boolean })` — `includeSensitivePii` MUST default to `false`.

**Steps:**

- [ ] **Step 1 (RED):** Add failing tests proving `ACCOUNTANT` (`POST_TO_GL` without `VIEW_PAYROLL_PII`) receives redacted PII on `/post` and `/disburse`, and `service_sme` rejects `GET /sales/vat-register` & stock reactivation while `DashboardPage.retryMissing` skips `VAT_RETURN_DRAFT`.
- [ ] **Step 2 (GREEN):** Implement fail-closed defaults and scope guards across the listed files.
- [ ] **Step 3:** Run `npx vitest run server/tests/integration/payroll.test.ts tests/ops-workflow-ui.test.ts` -> PASS.
- [ ] **Step 4:** Commit: `fix(security): enforce fail-closed payroll PII redaction and service-sme scope guards`.

---

### Task 3: Payload-Verified Idempotency Across AR Receipts, AP Payments, Advances & System Journals (`implementer`)

**Files:**

- Create: `server/migrations/0037_settlement_idempotency_fingerprints.up.sql` & `.down.sql`
- Modify: `server/src/db/schema.ts`
- Modify: `server/src/sales/receivablesService.ts` (`allocateSalesReceipt` idempotency + include `writeOffAccountId` in `computeSalesReceiptFingerprint`)
- Modify: `server/src/purchases/payablesService.ts` (`postPurchasePayment` payload hash check)
- Modify: `server/src/purchases/supplierAdvanceService.ts` (`createSupplierAdvance` payload hash check)
- Modify: `server/src/ledger/ledgerService.ts:1010-1045` (verify `sourceModule` + canonical line fingerprint on system journal replay)
- Test: `server/tests/integration/settlementIdempotency.test.ts`

**Interfaces:**

- Produces shared helper `assertIdempotentPayloadMatch(storedHash: string | null, incomingHash: string): void` throwing `AppError(409, 'IDEMPOTENCY_KEY_CONFLICT', ...)`.

**Steps:**

- [ ] **Step 1 (RED):** Write integration tests for identical replay (200/replayed) vs. mutated payload (`409`) across `allocateSalesReceipt`, `createSalesReceipt` (mutated `writeOffAccountId`), `postPurchasePayment`, `createSupplierAdvance`, and cross-module system journal key collision.
- [ ] **Step 2 (GREEN):** Write `0037` up/down migrations + fingerprint verification across all 4 services.
- [ ] **Step 3:** Run `npx vitest run server/tests/integration/settlementIdempotency.test.ts server/tests/integration/migrations.test.ts` -> PASS.
- [ ] **Step 4:** Commit & checkpoint `EXECUTION_STATE.md` _(Natural Session Split Point if context > 55%)_.

---

### Task 4: Fix Silent-Zero `SalesPage` KPIs (`/sales/summary`) & Metadata-Driven IFRS 18 Notes (`implementer`)

**Files:**

- Create: `server/migrations/0038_account_statement_metadata.up.sql` & `.down.sql`
- Modify: `server/src/db/schema.ts:385-414` (add `statementNoteRef` and `taxClassification` `'NONE' | 'CURRENT_TAX' | 'DEFERRED_TAX'`)
- Modify: `server/src/reports/statements.ts:65-98,251-266` (read `row.statementNoteRef` & `row.taxClassification` instead of hardcoded `153*`/`5520`/English name substring)
- Modify: `server/src/sales/salesService.ts`, `server/src/routes/sales.ts`, `src/sales/api.ts` (add `GET /api/v1/companies/:companyId/sales/summary`)
- Modify: `src/pages/sales/SalesPage.tsx:133-219` (consume `/sales/summary`; remove `.catch(() => ({ entries: [] }))` silent zeroes and 100-row client `.reduce()`; render explicit degraded error banner on failure)
- Test: `server/tests/integration/reports.test.ts`, `tests/ops-workflow-ui.test.ts`

**Steps:**

- [ ] **Step 1 (RED):** Test 120 open invoices KPI accuracy + forced `500` error banner (never `৳ 0.00`), and test custom 6-digit account code (`902000`, `taxClassification='DEFERRED_TAX'`) in `getProfitAndLossReport`.
- [ ] **Step 2 (GREEN):** Implement migration `0038`, SQL `/sales/summary`, `SalesPage.tsx` explicit error state, and metadata-driven `statements.ts`.
- [ ] **Step 3:** Run `npx vitest run server/tests/integration/reports.test.ts tests/ops-workflow-ui.test.ts` -> PASS.
- [ ] **Step 4:** Commit: `fix(reporting,sales): add SQL sales summary KPIs and metadata-driven IFRS classification`.

---

### Task 5: Historical Tax Cutoff Reconstruction & Section 177 Issued-Evidence Digest Parity (`implementer`)

**Files:**

- Modify: `server/src/reports/incomeTaxService.ts` (use as-of `fixed_asset_movements` / reversal-aware history instead of current mutable status flags)
- Modify: `server/src/reports/issuedEvidenceService.ts` (reproduce immutable stored snapshot instead of re-reading mutable live records so digest matches across privileged and redacted downloaders)
- Test: `server/tests/integration/withholdingSection177.test.ts`, `server/tests/integration/reports.test.ts`

**Steps:**

- [ ] **Step 1 (RED):** Add regression tests: (a) dispose an asset in March and assert January historical PPE/tax schedule stays unchanged; (b) reproduce Section 177 evidence after subsequent live edits and assert digest parity.
- [ ] **Step 2 (GREEN):** Implement snapshot/as-of queries in both services.
- [ ] **Step 3:** Run full Phase 00 Gate: `npm audit --omit=dev --audit-level=high` ; `npm run format:check` ; `npm run typecheck` ; `npm run lint` ; `npm test` ; `npm run test:server`.
- [ ] **Step 4:** Dispatch `final-reviewer`, resolve any Critical/Important findings, commit, and update `EXECUTION_STATE.md` pointing to **Phase 01**.
