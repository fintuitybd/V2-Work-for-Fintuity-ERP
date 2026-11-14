# Fintuity Accounting Suite — Apple-Grade Transformation & Bangladesh Tax/VAT/CFO Master Plan

> **Multi-Account Continuity Document**
> Because implementation runs across multiple Pro accounts, every session starts by reading this file to see exact completion status (`[x]` = complete, `[ ]` = remaining), architectural rules, and verification commands.

---

## Core Product Vision
1. **Apple-Caliber Design & UX**: Warm, calm, tactile precision matching `src/marketing/pages/LandingPage.tsx` (`DashboardPreview`) — crisp hairline borders, frosted surfaces, tabular numerals, smooth charts, intuitive drawers/splits, zero numbered robot clutter (`STEP 01`, `01`/`02`).
2. **100% Humanized Language (EN & বাংলা)**: Zero defensive AI/legal/backend disclaimers (`"server-derived"`, `"permission-checked by the server"`, `"this release does not..."`, `"PENDING_TAX_COUNSEL"`, `"immutable"`, `"atomic journal"`). Speak plainly and respectfully to real business owners, accountants, CFOs, and CFAs.
3. **Superior Bangladesh VAT & Tax Workflows (Excel-Killer)**:
   - Automatic TDS (ITA 2023 s.88–134) & VDS (Mushak 6.6) calculation + 1-click Business Scenario Presets in Purchases & Sales.
   - Live Cash Split Preview (*Pay to Supplier* vs. *Deposit to Govt Treasury* vs. *Section 46 Input VAT Rebate Status*).
   - Streamlined A-Challan / TR-6 batching & Mushak 6.6 / TDS certificate issuance in Treasury.
   - Unified Monthly VAT Return (12-Part Mushak 9.1), Monthly TDS Return (ITA 2023 s.177), **Quarterly Withholding & AIT Return Summary (Q1–Q4)**, Section 163 Corporate Minimum Tax, and Mushak Registers (4.3, 6.1, 6.2, 6.2.1, 6.5, 6.7, 6.8, 6.10).
4. **Adaptive Multi-Expertise Experience (`Guided` | `Accountant` | `CFO & CFA`)**:
   - Instant experience lens selector in the top bar:
     - **Guided**: Plain language, smart scenario presets, and clear actionable explanations for business owners / non-accountants.
     - **Accountant**: Daily Mushak 4.3–9.1, VDS/TDS, TR-6, GL, Banking, and Month-End Close depth.
     - **CFO & CFA**: DuPont ROE decomposition, EBITDA / IFRS 18 bridge, Working Capital & Cash Conversion Cycle (DSO/DIO/DPO), Common-Size Statements, Liquidity/Solvency Ratios, and 13-week cash runway.

---

## Non-Negotiable Test & Architecture Guardrails
- **Never edit `src/marketing/*`** — user explicitly loves the public landing page, and `tests/marketing.test.ts` guards it.
- **Design System Purity (`tests/design-system-purity.test.ts`)**: Never introduce any `lv-*` CSS class or the string `LedgerVault` in `src/`.
- **Shell Invariants (`tests/shell-render.test.ts`)**: `ProductionShell` HTML must keep `'Skip to main content'`, `'Sales & receivables'`, `'General ledger'`, `'Company setup'`, `'Team & access'`, `'Payroll'`, `'Reports & statements'`, `'Audit log'`, `'Close & controls'`, and must NOT contain `'Switch role'`, `'Secretarial'`, or `'Practice cockpit'`.
- **Reports Invariants (`tests/reports-render-smoke.test.ts`)**: `ReportsPage` HTML must keep `'Reports, VAT registers and financial statements'` and `'Management accounts — unaudited'`, and must NOT contain `'Audited financial statements'`.
- **Localization Invariants (`tests/localization.test.ts`)**: Maintain 100% key and `{placeholder}` parity in `src/core/i18n.ts` / `dictionaries.ts`.

---

## Phase Progress Checklist

### Phase 1: Foundation, Adaptive Experience Lens, Apple Shell & Global Shell Humanization
- [x] `docs/APPLE_TRANSFORMATION_MASTER_PLAN.md` created
- [x] `src/core/storage/preferences.ts` & `src/preferences/AppPreferences.tsx` — add `experienceMode: 'guided' | 'accountant' | 'cfo'`
- [x] `src/shell/AppTopBar.tsx` — add Apple-style Experience Lens segmented control + humanize Help dialog
- [x] `src/shell/AppSidebar.tsx`, `src/shell/ProductionShell.tsx`, `src/shell/PageHeader.tsx`, `src/shell/RouteStates.tsx` — Apple typographic polish & human copy
- [x] `src/pages/auth/AuthLayout.tsx`, `src/pages/auth/LoginPage.tsx` — humanize sign-in copy
- [x] `src/components/ui/WorkstationVisuals.tsx` & `src/index.css` — Apple surface tokens, scenario cards, status labels, clean visual polish

### Phase 2: Executive Home & CFO/CFA Financial Intelligence Cockpit (`src/pages/dashboard/DashboardPage.tsx`)
- [x] Replace robotic header/cards/footer in `src/pages/dashboard/DashboardPage.tsx`
- [x] Bring `DashboardPreview`-style smooth SVG Cash Flow & Revenue/Expense curve + Recent Activity feed backed by real server data
- [x] Add Bangladesh Tax & VAT Radar (Output VAT vs. Input Rebate vs. Unsettled VDS/TDS & filing countdown)
- [x] Add CFO & CFA Technical Analytics view (DuPont ROE, Profitability margins, DSO/DPO/CCC, Liquidity ratios, Tax floor comparison)

### Phase 3: Frictionless Bangladesh Tax & VAT Workflows in Sales & Purchases
- [x] Create `src/pages/shared/bdTaxScenarios.ts` (1-click Business Tax Scenario presets & Section 46 / VDS / TDS live split logic)
- [x] Upgrade `src/pages/purchases/PurchasesPage.tsx`, `PurchaseFormPanel.tsx`, `PurchaseDetailPanel.tsx`, `PaymentsPanel.tsx`, `PurchaseListPanel.tsx`, `TaxPolicyPanel.tsx`
- [x] Upgrade `src/pages/sales/SalesPage.tsx`, `InvoiceFormPanel.tsx`, `DocumentDetailPanel.tsx`, `ReceiptsPanel.tsx`, `AgeingPanel.tsx`, `TaxPolicyPanel.tsx`

### Phase 4: Treasury, Monthly & Quarterly Returns Hub, and CFO/CFA Studio
- [x] Upgrade `src/pages/treasury/TreasuryPage.tsx` (remove hostile `PENDING_TAX_COUNSEL` banner; clean 3-step VDS/TDS Deposit, Mushak 6.6 Certificate, & Quarterly Challan Export)
- [x] Reorganize `src/pages/reports/ReportsPage.tsx` into 4 Apple pillars: Financial Statements, Monthly & Quarterly Returns, Mushak Registers, CFO/CFA Technical Analytics
- [x] Add **Quarterly Withholding & AIT Return Workbench** + **CFO/CFA Common-Size & Ratio Analytics** tab in `ReportsPage.tsx`
- [x] Humanize `src/pages/reports/WithholdingReturnPage.tsx`, `JournalEvidenceModal.tsx`, `reportUi.tsx`
- [x] Humanize & polish `src/pages/compliance/ComplianceCalendarPage.tsx`

### Phase 5: Humanize & Polish Remaining Workspaces
- [x] `src/pages/banking/BankingPage.tsx`, `ImportPanel.tsx`, `LineWorkbenchPanel.tsx`, `TransfersPanel.tsx`
- [x] `src/pages/inventory/InventoryPage.tsx`, `MovementFormPanel.tsx`, `StockLedgerPanel.tsx`, `ValuationPanel.tsx`, `ControlProofPanel.tsx` (+ enhanced Mushak 4.3 Input-Output clarity)
- [x] `src/pages/ledger/LedgerPage.tsx`, `JournalComposer.tsx`, `JournalDetail.tsx`, `OpeningBalancesPanel.tsx`
- [x] `src/pages/payroll/PayrollPage.tsx` & `src/pages/close/ClosePage.tsx`
- [x] `src/pages/masters/MasterDataPage.tsx`, `PartyPanel.tsx`, `ItemPanel.tsx`
- [x] `src/pages/setup/CompanySetupPage.tsx`, `BankAccountsStep.tsx`, `CompanyProfileStep.tsx`, `FiscalYearStep.tsx`, `OpeningBalancesStep.tsx`, `AccountPage.tsx`

### Phase 6: Final Verification Gate
- [x] `npm run typecheck` passes cleanly (exit code 0 across app, test, and server configs)
- [x] `npm test` passes 100% (`30` test files, `169` tests passed, `0` failures)
- [x] `npx eslint src server tests` passes cleanly (exit code 0; note full-repo `npm run lint` flags 4 pre-existing errors in untouched `scripts/launcher.mjs`) & `npm run build` (`vite build`, 2,134 modules) passes cleanly (exit code 0)
- [x] Update all checkmarks above before final handoff

---

## Quick Verification Commands
```powershell
npm run typecheck
npm test
npm run lint
npm run build
```
