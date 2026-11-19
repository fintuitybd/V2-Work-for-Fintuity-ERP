# Fintuity ERP — Production Rescue, Quiet Ledger (6.1 Terra) Workflow Architecture & Multi-Account Orchestrator (Neon) Plan

Deliver a human-centered, mathematically exact cloud ERP that combines **Zoho Books' master-detail speed**, **Xero's effortless bank reconciliation**, **Odoo's connected document state machines**, and **native Bangladesh statutory mastery**—built cleanly on **Quiet Ledger — 6.1 Terra Edition** (`DESIGN.md`) and engineered specifically for multi-account **Orchestrator (Neon)** `/swarm` execution within Pro account context and quota limits.

---

## 1. Strategic Re-Architecture: Why the Previous Plan Was Revised

A 100% read-only forensic audit of the repository (`FINTUITY_ULTIMATE_HYPER_REVIEW.md`, V4) uncovered fatal flaws in the previous `implementation_plan.md` that would have caused crashes, CI failures, design-system violations, and quota exhaustion:

1. **Rejected Silent `@electric-sql/pglite` & In-Place `0019` Edits**:
   - *Previous Flaw*: Proposed installing `@electric-sql/pglite`, silently falling back to an ephemeral WASM DB on `npm run dev`, editing `0019_ledger_hash_chain.up.sql` in-place, and weakening `verifyAppliedSet` checksum verification in `server/src/migrations/runner.ts:153-170`.
   - *Code Reality*: Native PostgreSQL 17 (`postgresql-x64-17`) is already running locally (`127.0.0.1:5433`), Docker & CI run `postgres:16.15-alpine`, and `scripts/launcher.mjs` + `run.bat` already orchestrate DB startup + migrations + bootstrap. Furthermore, `0019` executes no `UPDATE journals`, and PL/pgSQL validates `NEW.total_debit_poisha` only when the trigger fires, so a clean **forward migration `0028`** fixes both fresh and existing databases without touching `0019` or weakening `verifyAppliedSet`. Silent PGlite fallback also risks self-deadlocks across `withTransaction` / `pg_advisory_xact_lock` and silent financial data loss.
   - *Revised Decision*: Keep **real PostgreSQL (`pg.Pool`) as the sole canonical database engine**; fix `docker-compose.yml` (`3001:3000` API port instead of colliding with Vite on `3000`, and `APP_ORIGIN: http://localhost:3000`) + `server/src/config.ts:64`, add an explicit opt-in `POST /api/v1/auth/sandbox-login` strictly gated behind `NODE_ENV !== 'production'` + `ALLOW_SANDBOX_LOGIN=true` for 1-click sandbox testing against real PostgreSQL UUIDs, and keep `src/ErpShell.tsx` SSR intact.
2. **Fixed Non-Existent SQL Column Fixes & Hallucinated Wave 6 Indexes**:
   - *Previous Flaw*: Prior `UHR-04` fix referenced non-existent `amount_poisha` and `'RECORDED'` on `treasury_certificates` (real: `tax_poisha`, `certificate_date`, `direction = 'RECEIVED'`, `certificate_type = 'VDS'`, `status <> 'CANCELLED'`); Wave 6 `0030` indexed non-existent `sales_documents.issue_date`, `purchase_documents.bill_date`, and `bank_statement_lines.transaction_date` (real: `doc_date`, `doc_date`, `value_date`, which already have composite indexes!).
3. **Eliminated Model, Token, Design-System, and File-Path Drift**:
   - Aligned UI work 100% with **Quiet Ledger — 6.1 Terra Edition** (`DESIGN.md` & `src/index.css`: `ql-*` tokens, `.ql-num` / `.ql-money` Zero Monospace Rule, fixing undefined `rounded-ql-card` in `tailwind.config.js:210-212`).
   - Preserved and leveraged assets already built in commits `b206b67..7559393` (`SpreadsheetGrid.tsx`, `src/core/automation/entryAutomation.ts`, `AccountCombobox`, `EntityCombobox`, `NbrTaxScheduleSection`).
   - Targeted actual files (`src/shell/AppTopBar.tsx` `EXPERIENCE_LENSES`, `src/shell/PageHeader.tsx`, `src/preferences/AppPreferences.tsx`, `ReportsPage.tsx` `3,626` lines at `59.22 / 60.00 KB` gzip) instead of non-existent `ExperienceModeContext.tsx` / `components/ui/PageHeader.tsx`.
4. **Re-Engineered for Multi-Account `Orchestrator (Neon)` Quota & Pro Context Limits**:
   - Replaced 4-worker mega-waves with **10 Checkpointed Micro-Waves (`Wave 1A` .. `Wave 6`)**, capped at **2–3 workers per `/swarm` launch** (zero stall monitor overhead, strict non-overlapping file ownership, and windowed line-range reads `<= 160` lines) so each micro-wave fits comfortably inside ~25–35% of one Gemini Pro account's 5-hour quota window and resumes cleanly on account switch.

---

## 2. Design System & Tri-Benchmark UX Architecture (`6.1 Terra` × Zoho × Xero × Odoo)

### 2.1 Visual & Token Contract (`DESIGN.md` — Strictly Enforced)
- **Palette & Surfaces**: `bg-ql-paper` (`#F3F6F3`), `bg-ql-surface` (`#FFFFFF`), `bg-ql-surface-muted` (`#F6F9F6`), `border-ql-border` / `border-ql-border-strong`, `ql-brand` (`#0A2B54`), `ql-accent` (`#0A8172`), `text-ql-ink` (`#142E3A`), `text-ql-ink-muted`, `ql-sand`, `ql-danger`. **Never** hardcode slate/blue hex (`#F8FAFC`, `#1D4ED8`, `#0F172A`) or reintroduce `lv-*` / `LedgerVault` strings (`tests/design-system-purity.test.ts`).
- **Typography & Zero Monospace Rule**: `Plus Jakarta Sans` + `Manrope` + `Hind Siliguri` + `Noto Sans Bengali`; numeric columns and badges use `.ql-num` / `.ql-money` (`tabular-nums lining-nums`) — **never** `JetBrains Mono` or `Inter`.
- **Broken Radius Fix (`DESIGN-01`)**: Add `'ql-card': 'var(--ql-radius-card)'` to `tailwind.config.js` `theme.extend.borderRadius` so all 26 `rounded-ql-card` elements render crisp `14px` radii instead of `0px` corners.
- **Anti-Slop Targets (Verified Real Locations)**:
  - Remove `EXPERIENCE_LENSES` from `src/shell/AppTopBar.tsx:28-50,244-268,401-426,531`.
  - Neutralize `src/components/ui/GuidedBannerCard.tsx` and remove import in `src/pages/ledger/LedgerPage.tsx:35,755`.
  - Replace `BalanceBeamSvg` body in `src/components/ui/WorkstationVisuals.tsx:333-506` (preserving exported symbol & props for `JournalComposer.tsx:768`, `InvoiceFormPanel.tsx:1569`, `PurchaseFormPanel.tsx:1756`) with a compact 1-line balanced badge.
  - Replace `SALES_TAX_SCENARIOS` 5-button picker (`InvoiceFormPanel.tsx:833-903`) and `PURCHASE_TAX_SCENARIOS` 9-button picker (`PurchaseFormPanel.tsx:910-945`) with `CollapsibleStatutoryGlDrawer` (keeping `bdTaxScenarios.ts` intact for `ageingBucketLabel`).
  - Remove hardcoded `ReportsPage.tsx:226-230` (`cashOver50kBdt='125000'`, `excessPerquisitesBdt='80000'`, `ias16BookDepBdt='450000'`, `thirdSchedTaxDepBdt='620000'`, `aitSettledFloorBdt='95000'`), synthetic Mushak 6.2.1/Corporate Tax fallbacks (`:365-482`), `Mushak43Page.tsx:116-118,206,596-770` sample SKU & guide card, and `PayrollPage.tsx:103-105` hardcoded `wppfNetProfitBdt='12000000'` / `gratuityProvisionBdt='850000'`.

### 2.2 The 4 Signature UX Patterns (Leveraging Existing `SpreadsheetGrid` & `entryAutomation`)
1. **Zoho Master-Detail Split View (`MasterDetailSplitLayout`)**: `320px` compact scrollable document rail + connected detail/preview pane with keyboard `↑`/`↓` navigation on `SalesPage` & `PurchasesPage`.
2. **Xero-Clean Forms + `CollapsibleStatutoryGlDrawer`**: Keep existing `SpreadsheetGrid`, `entryAutomation`, `AccountCombobox`, and `EntityCombobox` above the fold; collapse statutory tax/GL line breakdowns into a 1-line expandable summary bar.
3. **Odoo `ConnectedDocumentHeader` + Inline Drawers**: Status Stepper Ribbon + Smart Button counters + 1 primary CTA opening `InlineReceiptDrawer` / `InlineSupplierPaymentDrawer` right over the detail view without tab jumping.
4. **Xero 2-Column `XeroReconcileFeedPanel`**: Imported Bank/MFS statement line on the left, `[ OK ]` action center, `Match | Create | Transfer | Workbench` tabs on the right—preserving all 5 exports required by `tests/banking-render-smoke.test.ts`.

---

## 3. Canonical Chart of Accounts & Forward Migration `0028` Blueprint

### 3.1 `defaultCoa.ts` Additions (Zero Code Collisions)
Add these missing statutory/operational leaf accounts to `server/src/company/defaultCoa.ts` (and auto-provision cleanly when missing in existing companies):
- `2141`: **Salary TDS Withheld Payable** (`LIABILITY`, `CURRENT_LIABILITY`, `NONE`)
- `2142`: **Employee & Employer Provident Fund Payable** (`LIABILITY`, `CURRENT_LIABILITY`, `NONE`)
- `2152`: **Customer Advances & Unearned Deposits** (`LIABILITY`, `CURRENT_LIABILITY`, `NONE`) — separates from `2150` (*Reverse-Charge VAT Payable*)
- `2175`: **WPPF & Gratuity Provision Payable** (`LIABILITY`, `CURRENT_LIABILITY`, `NONE`)
- `5135`: **Manufacturing Labor & Overhead Absorbed** (`EXPENSE`, `COGS`, `MANUFACTURING_RMG`) — stops `mushak43Service.ts` from crediting `5210` (*Office Supplies*)
- `5215`: **Abnormal Wastage & Inventory Variance Expense** (`EXPENSE`, `OPERATING_EXPENSE`, `NONE`)

Align all colliding services strictly to `defaultCoa.ts`:
- **Payroll**: `5205` Salaries/Overtime/Bonus/Employer PF, `2141` Salary TDS, `2142` PF Payable, `2170` Net Salaries Payable (replaces `5310..5340`, `2150`, `2160` 6-way collision).
- **Manufacturing (Mushak 4.3)**: `1132` Raw Materials, `1134` WIP, `1130` Finished Goods (`items.inventory_account_id`), `5135` Absorbed Labor/Overhead, `5215` Abnormal Wastage (replaces non-COA `1310`/`1320` & `5210`).
- **Receivables VDS / Customer Advances**: `1125` Customer VDS Receivable (and align `statements.ts` / `export.ts` away from `1145` or support `1125`), `2152` Customer Advances Liability.
- **Supplier Advances**: `1160` Prepayments & Advances (remove `1140 Input VAT` priority!), `2140` TDS Payable (remove `2130`/`2120`!).
- **Tax Policy (`src/setup/api.ts`)**: `2120` Output VAT (remove `'2110'` Trade AP match!), `2150` Reverse-Charge VAT.
- **Corporate Tax Compliance (`calendarService.ts`)**: Query `2160`/`5610`/tax accounts rather than `2170` Payroll Payable.

### 3.2 Forward Migration `0028_fix_schema_triggers_constraints_and_views.up.sql` (+ `.down.sql`)
Fixes every database schema/trigger/constraint/view defect in a single atomic forward migration without altering `0001..0027` checksums:
1. Replace `compute_journal_entry_hash()` (`0019`): acquire company-scoped `pg_advisory_xact_lock(hashtextextended('journal_hash:' || NEW.company_id::text, 0))`, aggregate `debit_poisha` and `credit_poisha` from `journal_lines`, and compute `encode(sha256(convert_to(v_payload, 'UTF8')), 'hex')` (zero `pgcrypto` `digest()` runtime dependency). Update `protect_journal_rows` (`0004`) to freeze `prev_hash` and `entry_hash` on `POSTED -> REVERSED` transitions.
2. Expand `company_settings_key_check` (`0007:13-17`) to include `'company_tax_rate_schedule'`.
3. Fix `0006` constraints for `0023`/`0027`: `sales_documents_amounts_foot` (`gross_poisha = subtotal_poisha + vat_poisha + total_sd_poisha`), `sales_document_lines_amounts_foot` (`gross_poisha = line_base_poisha + vat_poisha + sd_poisha`), and `sales_documents_series_check` (`(doc_type = 'DEBIT_NOTE' AND statutory_series = 'M68')`).
4. Relax `purchase_document_lines_cost_foot` (`0007:228`) for `IMPORT_BOE` documents (`0027` relaxed header constraints only).
5. Recreate `sales_ar_open_items` and `purchase_ap_open_items` views so `customer_advance_allocations` and `supplier_advance_allocations` exclude advances with `status = 'REVERSED'`.
6. Add nullable `created_by uuid REFERENCES users(id) ON DELETE RESTRICT` to `payroll_runs` (`0015`) for true maker-checker segregation.
7. Update `protect_sales_document_row`, `protect_purchase_document_row`, and `protect_sales_receipt_row` to freeze `POSTED` `total_sd_poisha`, `po_id`, `grn_id`, Import BoE fields, and receipt AIT/VDS fields; add `OR DELETE` to `suspense_resolutions_guard`.

---

## 4. Multi-Account `Orchestrator (Neon)` Execution Architecture

### 4.1 Hard Rules for Pro Accounts (Quota, Token & Context Safety)
1. **Max 2–3 Workers per `/swarm` Micro-Wave (No Monitor Worker)**: Keeps parallel burst tokens low (~25–35% quota per wave) and avoids 429 quota spikes across concurrent agents.
2. **All Workers on `Orchestrator (Neon)`**: Do not specify other models unless switching after quota exhaustion.
3. **Windowed Reads Only**: Every prompt cites exact verified line ranges (`<= 160` lines per `read_file` call).
4. **Zero File Overlap**: No two workers in the same micro-wave may edit the same file or `server/src/company/defaultCoa.ts`.
5. **Two-Mode Account Hand-Off Protocol**:
   - **Mode A (Mid-Wave 429 Quota Exhaustion)**: Switch to your next Gemini account in Antigravity -> re-select `Orchestrator (Neon)` -> paste the **Universal Quota-Exhaustion Account-Switch Recovery Prompt** (`FINTUITY_ANTIGRAVITY_SWARM_PROMPTS.md` Section 1) naming the stalled worker(s). Workers keep their conversation history and resume without re-reading files.
   - **Mode B (Clean Account Rotation Between Micro-Waves)**: Start a fresh chat on a fresh Gemini account using `Orchestrator (Neon)` -> paste the next Checkpointed Micro-Wave prompt (`Wave 1A` .. `Wave 6`). Every prompt opens with a quick read-only pre-flight verification (`git diff --stat` + `typecheck` / `lint` / targeted test) so it works seamlessly with zero reliance on prior chat memory.

---

## 5. Dual-Horizon Master Roadmap

### 5.1 Horizon 1 — The 7-Day Production Rescue Schedule (10 Checkpointed Micro-Waves)

| Day | Micro-Wave | Workers | Core Scope & Verified Deliverables | Deterministic Gate |
| :--- | :---: | :---: | :--- | :--- |
| **Day 1** | **Wave 1A** | 3 | Migration `0028` + `schema.ts` + `migrations.test.ts` (`17->28`); `defaultCoa.ts` leaf additions + `taxRateService`/`onboardingService`/`coaImportService`/`bankAccountService`; `ledgerService` (`UHR-02`, `P0-1` subledger reversals, `P1-1`), `ledger/constants.ts` (`CLOSING`), `closeService.ts` (`UHR-11`, `P1-5`). | `npm run migrate` + `npm run typecheck && npm run lint` |
| **Day 1–2** | **Wave 1B** | 3 | Banking 100× poisha fix (`UHR-03`) & `is_postable` removal across `transfer`/`fee`/`matching`/`pettyCash`/`pdc`; `reconciliationService` (`NEW-BR-05`, `NEW-BR-11`), `statementService` (`NEW-BR-14`), `mfsWebhookService` (`UHR-08`), `routes/banking.ts`; `fixedAsset`/`recurring`/`suspense`/`calendar`/`audit` fixes. | `npm run typecheck && npm run lint` |
| **Day 2–3** | **Wave 1C** | 3 | `salesService`/`receivablesService` (`NEW-CP-06/07/09/11`, `UHR-19/20`); `purchaseService`/`payablesService`/`supplierAdvanceService`/`treasuryService` (`NEW-CP-01/02/03/05/08/10/13/14`, `UHR-13/14`); `stockCount`/`inventory`/`mushak43` (`B-02..B-06`, `UHR-18`); `payroll` RBAC/100×/COA/s.86/disbursement + `auth/*` hardening. | `npm run typecheck && npm run test:server` (on local PG 17) |
| **Day 3** | **Wave 1D** | 2 | `registers.ts` (`UHR-04` `tax_poisha` + `status <> 'CANCELLED'`, `NEW-BR-02/03` Mushak 6.10/6.2.1, `UHR-15/16`); `statements.ts` (`UHR-17`, `NEW-BR-18`); `incomeTaxService.ts` (`NEW-BR-01/05/15`); `withholdingService.ts` (`UHR-07/16`); `export.ts` (`UHR-06`, `NEW-BR-06`, `NEW-BR-10`); `routes/reports.ts` (Corporate Tax unification, `POST_TO_GL`, audit-pack validation). | `npm run test:server` passes 100% (`emailAndExport`, `reports`, `withholding`, `ledger`, `close`, `payroll`, `banking`, `sales`, `purchases`, `treasury`, `inventory`) |
| **Day 4** | **Wave 2** | 3 | Fix `src/payroll/api.ts` double-`stringify`, `src/setup/api.ts` `'2110'` AP bug, `src/reports/api.ts` Corporate Tax DTO, `src/purchases/api.ts` PO/GRN client; fix `rounded-ql-card` in `tailwind.config.js`; build `ConnectedDocumentHeader` (`6.1 Terra` `ql-*` tokens), neutralize `GuidedBannerCard` & `BalanceBeamSvg`; strip `EXPERIENCE_LENSES`, wire sandbox-login (non-prod gated), clean `DashboardPage`. | `npm run typecheck && npm run lint && npm test` |
| **Day 5** | **Wave 3** | 2 | Sales O2C (`InlineReceiptDrawer`, strip `SALES_TAX_SCENARIOS` card, wire `ConnectedDocumentHeader` & `MasterDetailSplitLayout`) and Purchases P2P (`InlineSupplierPaymentDrawer`, strip `PURCHASE_TAX_SCENARIOS` card, wire 3-Way Match + PO/GRN tabs). | `npm run typecheck && npm test` |
| **Day 5–6** | **Wave 4** | 2 | Banking `XeroReconcileFeedPanel` + 4-workspace `BankingPage` (preserving 5 smoke-test exports), `TreasuryPage` & `ComplianceCalendarPage` cleanup; `Mushak43Page`, `PayrollPage` (remove hardcoded WPPF/Gratuity & sample SKU & float math), `LedgerPage` (`GuidedBannerCard` removal). | `npm run typecheck && npm test` (`banking-render-smoke` green) |
| **Day 6** | **Wave 5** | 2 | Extract lazy `CorporateTaxItaPanel.tsx` & `VatMushakRegistersPanel.tsx` from `ReportsPage.tsx` (dropping chunk from `59.22 KB` to `< 38 KB` gzip); replace hardcoded `125000..95000` & synthetic fallbacks with live SQL (`tests/reports-render-smoke` preserved). | `npm run build && npm run check:bundle` (`ReportsPage` < 40 KB gzip) |
| **Day 7** | **Wave 6** | 2 | Fix `.prettierignore` / `.dockerignore`, run `npm run format`, fix `scripts/smoke-render.ts` (`selfcheck:render`) & `check-bundle-budget.mjs`, fix `docker-compose.yml` (`3001:3000`, `APP_ORIGIN: http://localhost:3000`) & `launcher.mjs`, add 100×/hash-chain/RBAC tests, execute full **10-Gate Release Certification**. | All 10 gates (`check:secrets`, `typecheck`, `lint`, `format:check`, `test:unit`, `test:server`, `build`, `check:bundle`, `check:built-security`, `selfcheck && selfcheck:render`) pass `EC=0`. |

### 5.2 Horizon 2 — The 24-Month Market-Leader Roadmap (Post-Rescue Expansion)
- **Q1 (Months 1–3) — Zoho-Killer SME Velocity & Live BD Fintech**: Client/Vendor self-service portal links (view Mushak 6.3, upload Mushak 6.6, pay via bKash/Nagad/SSLCommerz), Xero-style user-defined bank rules, OCR Mushak 6.3 & Import BoE bill capture.
- **Q2 (Months 4–6) — Odoo-Grade Inventory, FEFO & Landed Cost V2**: Multi-warehouse bin/rack routing (`Pick -> Pack -> Ship`), FEFO batch/lot/serial/expiry tracking for Pharma/FMCG, and post-arrival landed cost allocation across BoE stock layers.
- **Q3 (Months 7–9) — Industrial MRP II, Subcontracting (Mushak 6.4) & RMG Back-to-Back LC**: Multi-level BOMs, shop-floor work centers, Mushak 6.4 subcontracting, and RMG Export LC / Back-to-Back LC / Bonded Warehouse (`UD`) tracking.
- **Q4 (Months 10–12) — CA Practice Edition & Multi-Company Consolidation**: Single-login firm partner cockpit for 50–500 SME clients, inter-company eliminations, and donor/real-estate project accounting.
- **Q5–Q8 (Months 13–24) — Offline POS (NBR EFD/SDC), B2B Dealer Portal, Van Sales & Regional Tax Packs**: Offline PWA POS with fiscal printer sync, distributor portal, GPS field-force app, full HRMS, and GCC/ASEAN tax packs.
