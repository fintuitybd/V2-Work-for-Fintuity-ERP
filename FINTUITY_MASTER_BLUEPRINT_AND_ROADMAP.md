# FINTUITY ERP — MASTER ARCHITECTURAL RECKONING, XERO × ODOO WORKFLOW BLUEPRINT, 7-DAY BLITZ & 2-YEAR MARKET-LEADER ROADMAP

**Document ID:** `FINTUITY-MASTER-BLUEPRINT-2026-V1`  
**Competitive Benchmark:** **Xero** (Effortless SME Accounting, One-Click Split-Screen Bank Reconciliation, Zero-Jargon Clarity) × **Odoo Enterprise** (Connected Document State Machines, Smart Buttons, End-to-End O2C / P2P / MRP / Landed Cost Depth) + **Native Bangladesh Statutory Mastery** (VAT & SD Act 2012, Income Tax Act 2023, Labour Act 2006 / 2026 Amendment)

---

## PART 1: BRUTALLY HONEST DIAGNOSIS OF YOUR 6 OBSERVATIONS (100% CODEBASE-GROUNDED)

Every single one of your observations is **100% accurate** and directly verifiable in the source code. Below is the exact forensic breakdown of *why* the application feels like a cluttered, non-functional dummy UI with a steep learning curve despite thousands of hours of coding.

### 1.1 Why It Feels Like "Millions of Buttons and Boxes" & "Dummy UI That Can't Get Things Done"
A 100% review of `/src/pages/*`, `/src/workspaces/*`, `/src/components/*`, and `/server/src/routes/*` reveals two systemic architectural mistakes:

#### Mistake A: The "Split-Brain" Double Codebase (~40,000+ Lines of Duplicate UI)
The repository actually contains **two completely separate applications** living side-by-side:
1. **The Client-Side Fake Demo App (`src/demo/DemoShell.tsx` + `src/workspaces/W01..W12` + `src/context/VaultContext.tsx` + `src/data/seedData.ts`):**
   - Over 20,000 lines of hardcoded client-side React state (`W01_ExecutiveCockpit.tsx` is 1,691 lines; `W02_SalesMushak63.tsx` is 2,195 lines).
   - Previously audited workflow specs (`WORKFLOW_BLUEPRINT.md`) were designed around these `W01..W12` demo files rather than the real PostgreSQL-backed production pages.
2. **The Server-Backed Production App (`src/shell/ProductionShell.tsx` + `src/pages/*` + `server/src/routes/*`):**
   - Another ~25,000+ lines of React (`ReportsPage.tsx` alone is 3,567 lines; `TreasuryPage.tsx` is 2,100 lines; `PayrollPage.tsx` is 2,049 lines; `PurchaseFormPanel.tsx` is 1,880 lines; `Mushak43Page.tsx` is 1,659 lines; `InvoiceFormPanel.tsx` is 1,655 lines).
   - Instead of building deep, connected server-backed state machines in `src/pages/*`, previous development cycles kept piling decorative UI widgets, scenario buttons, and isolated tabs onto monolithic files.

#### Mistake B: Decorative Widgets & Hardcoded State Masquerading as Enterprise Logic
Across `src/pages/*` and `server/src/routes/*`, critical workflows are either disconnected or backed by hardcoded defaults/simulations:

| File & Exact Lines | What the User Sees ("Boxes & Buttons") | What Actually Happens Under the Hood ("Dummy UI") |
| :--- | :--- | :--- |
| `src/pages/reports/ReportsPage.tsx:221-231` | "ITA 2023 s.30 Corporate Tax Computation" & "Minimum Tax Engine" with editable inputs and tables | Pre-fills hardcoded strings into React `useState`: `cashOver50kBdt = '125000'`, `excessPerquisitesBdt = '80000'`, `unverifiedVdsExpenseBdt = '95000'` instead of querying ledger violations from PostgreSQL! |
| `src/pages/reports/ReportsPage.tsx:1-3567` | **4 Pillar Cards + 22 Horizontal Tab Buttons** (`TB`, `PL`, `BS`, `CF`, `RATIO`, `AGING`, `MUSHAK_91`, `MUSHAK_61`, `MUSHAK_62`, `MUSHAK_621`, `MUSHAK_63`, `MUSHAK_66`, `MUSHAK_67`, `TDS_RETURN`, `SEC30_SIM`, `MIN_TAX`, `TAX_PACK`, etc.) | Meanwhile, the backend `server/src/routes/reports.ts` fails at runtime (`500 column p.party_type does not exist` on `/aging`, `42P01 relation inventory_movements does not exist` on `/mushak-6-1` & `/mushak-6-2`, and `42703 column sd_amount_bdt does not exist` on `/mushak-9-1`). |
| `server/src/routes/export.ts:872-1777` | "Download NBR Mushak 9.1 / 6.1 / 6.2 / 6.3 / 6.7 / 6.6 / 4.3 Pack" buttons | As proven in `UHR-07` of the forensic audit, the export endpoints silently catch database errors or fabricate synthetic rows (`inv_qty = 10`, `sales_price * 0.65`, `15% VAT`) when tables or columns don't match! |
| `src/pages/inventory/Mushak43Page.tsx:114-118, 560-640` | "Interactive Mushak 4.3 Input-Output Guide" with a range slider (`simRawBdt = 650`, `simWastagePct = 6`, `simValueAddBdt = 250`) | A toy calculator sitting on top of a standalone declaration form. It has **zero connection** to Work Orders, Bill of Materials (BOM) stock consumption, WIP routing, or Purchase Orders. |
| `src/pages/payroll/PayrollPage.tsx:103-105` | "Interactive Salary Structure & Tax Guide" (`simGrossBdt = 85000`) + 6 tabs | A toy slider sits inside the page header area while actual payroll disbursement lacks automated bank batch status reconciliation, employee loan/advance recovery schedules, or statutory leave encashment rules. |
| `src/components/ui/WorkstationVisuals.tsx:1-1045` | `BalanceBeamSvg`, `TaxWaterfallBar`, `CreditLimitBar`, `StagePipelineBar` | 1,045 lines of decorative SVG illustrations (literal balance beam scales and rainbow progress bars) rendered inside transaction forms, pushing actual line-item tables below the fold. |

---

### 1.2 Why the UX Workflow Has a Steep Learning Curve & "AI Slop Language Everywhere"

#### The 7 Layers of Visual Noise & AI Slop Above Every Work Surface
Before an accountant or business owner can type a single invoice line or reconcile a single bank transaction, they are forced to scroll past **seven stacked layers of boxes, pills, and AI-generated lectures**:

1. **Top-Bar "Experience Lens" Gimmick (`src/shell/AppTopBar.tsx:26-48`):**
   - A 3-button toggle (`Guided` · *"Plain-language steps & auto-accounting"* | `Accountant` · *"Full double-entry & statutory registers"* | `CFO & CFA` · *"Liquidity, ratios & board analytics"*) that mutates banner copy across the app instead of designing one clean interface.
2. **Bloated `PageHeader` with Pill Soup & Textbook Lectures (`src/pages/sales/SalesPage.tsx:312-345`):**
   - Renders 3–4 decorative badges (`Order-to-Cash`, `NBR Mushak 6.3 / 6.7`, `ITA 2023 s.89–139`), followed by a 2-sentence textbook definition of what Sales & Receivables means.
3. **Redundant `StagePipelineBar` Summary Boxes (`src/components/ui/WorkstationVisuals.tsx`):**
   - Renders 5–6 large boxed cards repeating counts that are already visible in the table filter bar.
4. **Role-Mutating `Notice` & `GuidedBannerCard` (`src/components/ui/GuidedBannerCard.tsx:1-81`, `SalesPage.tsx:347-370`):**
   - Full-width callout banners with numbered circular badges (`1`, `2`, `3`) lecturing the user on basic accounting concepts (*"Step 1: Pick a customer & item... Fintuity handles the debit/credit math automatically"*).
5. **Massive Horizontal Tab Bars (`SalesPage.tsx` has 8 tabs; `BankingPage.tsx` has 9 tabs; `ReportsPage.tsx` has 22 tabs):**
   - Instead of grouping related actions contextually inside a document's lifecycle, every sub-feature is dumped into a top-level tab button (`INVOICES`, `NEW`, `RECEIPTS`, `AGEING`, `CUSTOMERS`, `STATEMENT`, `PRICE_LISTS`, `RECURRING`).
6. **"1-Click Bangladesh Tax Scenario" Pill Grids Inside Forms (`src/pages/shared/bdTaxScenarios.ts:1-663`, `InvoiceFormPanel.tsx:804-906`, `PurchaseFormPanel.tsx:889-949`):**
   - Inside the New Invoice and New Bill forms—right above the actual fields—sits a huge card displaying **9 scenario pill buttons** (*"Standard 15% Local Supply"*, *"Export 0% Rated"*, *"Pharma 2.4%"*, etc.) plus a multi-paragraph box containing `noviceTip`, `accountantNote`, and `cfoInsight`. In a real ERP, tax treatment comes automatically from the **Customer/Supplier Tax Profile + Item HS Code**, not from clicking a demo scenario button every time you create a bill!
7. **Footer Lectures (`src/pages/sales/SalesPage.tsx:519-537`):**
   - At the bottom of the page sits another card titled *"How Sales, Mushak 6.3 & Customer TDS Certificates Work Together"* with three columns of textbook prose.

#### Broken, Disjointed Step-by-Step UX Flows
Compare how a user completes a transaction in **Xero / Odoo** vs. **Current Fintuity**:

* **In Odoo / Xero (Connected State Machine):**
  - You open a **Sales Order** $\rightarrow$ click `[Confirm]` $\rightarrow$ a smart button `[1 Delivery]` appears in the top header $\rightarrow$ click `[Validate Delivery]` $\rightarrow$ click `[Create Invoice]` $\rightarrow$ click `[Post Mushak 6.3]` $\rightarrow$ click `[Register Payment]` (an inline modal pre-filled with the exact invoice balance, customer, and default bank account) $\rightarrow$ Status ribbon turns `PAID`. You never lose context or re-type data.
* **In Current Fintuity (`src/pages/sales/*`):**
  1. You start on the `INVOICES` tab (`SalesPage.tsx`).
  2. Clicking `+ New Document` switches to the `NEW` tab (`InvoiceFormPanel.tsx`, 1,655 lines).
  3. You scroll past the 9 Tax Scenario pills and Balance Beam SVG to enter lines.
  4. When you save and post, it opens `DocumentDetailPanel.tsx`.
  5. When you click `Record Receipt / TDS`, it **abandons the invoice view**, dumps you into the separate `RECEIPTS` tab (`ReceiptsPanel.tsx`, 1,300 lines), and forces you to manage a disconnected receipts workbench (`Record Receipt` vs. `Receipt Register` vs. `Customer TDS (Mushak 6.6)`) and re-verify bank account selections.

---

### 1.3 Why No Single Module Is "Expert Level" Yet (The Depth Gap vs. Xero & Odoo)

| Module | Current Fintuity State (`src/pages/*` + `server/src/routes/*`) | What Xero + Odoo + Bangladesh Enterprise Leaders Actually Require |
| :--- | :--- | :--- |
| **1. Sales (O2C)** | `SalesDocumentType` only supports `SALES_QUOTATION`, `PROFORMA_INVOICE`, `SALES_INVOICE`, `CREDIT_NOTE`, `DEBIT_NOTE` (`src/sales/api.ts:3-8`). No Sales Orders, no Delivery Challans, no partial deliveries, no batch/serial picking, no MFS payment links. | **Full 5-Stage O2C Pipeline:** `Quotation` $\rightarrow$ `Sales Order` (reserves stock & checks credit limit) $\rightarrow$ `Delivery Challan / Gatepass` (supports partial shipment & lot/serial picking) $\rightarrow$ `Tax Invoice (Mushak 6.3)` $\rightarrow$ `Inline Payment / Mushak 6.6 + s.89 TDS Knock-Off`. |
| **2. Purchases (P2P) & Imports** | `PurchaseDocumentType` only has `PURCHASE_BILL`, `EXPENSE_VOUCHER`, `DEBIT_NOTE`, `IMPORT_BOE` (`src/purchases/api.ts:3`). Although `poId` and `grnId` exist as optional strings on `PurchaseDocument`, there is **no PO lifecycle**, **no GRN receiving/QC screen**, and **no enforced 3-Way Match engine** in `PurchasesPage.tsx`! | **Full 6-Stage P2P & Landed Cost Pipeline:** `Purchase Requisition (PR)` $\rightarrow$ `RFQ / Purchase Order (PO)` $\rightarrow$ `Goods Receipt Note (GRN)` (with QC accept/reject) $\rightarrow$ `Import Bill of Entry (BoE)` (distributing Custom Duty, RD, SD, C&F, Freight into item landed cost while separating creditable AT/VAT) $\rightarrow$ `3-Way Matched Vendor Bill` $\rightarrow$ `Payment Run + VDS/TDS Queue`. |
| **3. Banking & Reconciliation** | Split across **9 separate tabs** (`QUEUE`, `IMPORT`, `RECONCILIATION`, `PDC_CHEQUES`, `PETTY_CASH`, `TRANSFERS`, `MFS_STUDIO`, `FEES`, `ACCOUNTS`). Reconciling a statement line requires opening `LineWorkbenchPanel.tsx` (1,357 lines) and submitting a "GL Request" for simple bank fees. | **Xero-Grade Split-Screen Reconciliation Feed:** Left column = Imported Bank / bKash / Nagad statement line; Right column = Auto-suggested match (by exact amount, invoice number, party name, or MFS settlement batch) with 4 instant tabs (`Match` · `Create` · `Transfer` · `Split`) + automated bank rules for recurring MDR/bank charges. |
| **4. Inventory & Manufacturing** | `InventoryPage.tsx` (210 lines) is a thin wrapper around `MasterDataPage` and `Mushak43Page.tsx`. Missing real-time stock ledger tables on the server (`UHR-05` `42P01 inventory_movements does not exist` in reports!), no multi-level BOM, no Work Orders, no Batch/Expiry tracking. | **Odoo-Grade Inventory & MRP + Statutory Mushak 6.1/6.2/6.2.1/4.3:** Real-time double-entry stock moves (`WH/Stock` $\leftrightarrow$ `WH/Production` $\leftrightarrow$ `Partner/Customers`), FIFO/Weighted-Average valuation, Batch/Lot/Expiry tracking, Work Orders consuming BOM inputs and auto-checking the **7.5% Mushak 4.3 Input Price Variance Rule** from live purchase prices. |
| **5. Treasury & Tax** | `TreasuryPage.tsx` (2,100 lines) has 6 tabs (`OVERVIEW`, `VDS_QUEUE`, `TDS_QUEUE`, `CHALLANS`, `MUSHAK_66`, `CALENDAR`). However, `export.ts` fabricates statutory returns and `reports.ts` crashes on Mushak 9.1 (`UHR-06`). | **End-to-End Statutory Lifecycle:** Every posted bill/payment automatically populates the **Statutory Obligation Ledger** (`VDS Payable` / `TDS Payable` with exact statutory deadline dates: 15th of next month for VDS, 14 days for TDS) $\rightarrow$ `One-Click A-Challan Batch Generator` $\rightarrow$ `Mushak 6.6 / s.123 Certificate PDF` $\rightarrow$ `Live Database-Driven Mushak 9.1 Sub-Form Drilldown`. |

---

## PART 2: THE XERO × ODOO UNIFIED PRODUCT & UX ARCHITECTURE (ZERO SLOP, 2-YEAR FUTURE-PROOF)

### 2.1 The 5 Ironclad UX & Design Laws (Enforced Across All Modules)

1. **Law 1 — Complete Eradication of AI Slop & Textbook Lectures:**
   - **DELETE** the 3-mode `Experience Lens` toggle (`Guided` | `Accountant` | `CFO & CFA`) from `AppTopBar.tsx`.
   - **DELETE** `GuidedBannerCard.tsx`, footer explanation cards, and multi-sentence `PageHeader` essays.
   - **DELETE** the 9-button `bdTaxScenarios.ts` pill grid and `noviceTip / accountantNote / cfoInsight` cards from `InvoiceFormPanel.tsx` and `PurchaseFormPanel.tsx`. Tax rates (`VAT %`, `SD %`, `VDS %`, `TDS %`, `Rebate %`) must auto-populate silently from the selected **Party Tax Profile** + **Item HS Code**, with a clean 1-line inline breakdown badge that expands only if clicked.
   - **DELETE** `BalanceBeamSvg` and decorative toy sliders (`simRawBdt`, `simGrossBdt`) from production transaction forms.
2. **Law 2 — Replace Tab Soup with the "Odoo-Style Connected Document Architecture":**
   - Every module (`Sales`, `Purchases`, `Banking`, `Inventory`, `Manufacturing`, `Treasury`, `Payroll`, `Period Close`) uses **at most 3–4 top-level views** (e.g., in Sales: `Orders & Quotations`, `Invoices & Mushak 6.3/6.7`, `Receipts & Withholding`, `Customers & Aging`).
   - Every transaction document (`SO`, `PO`, `GRN`, `Invoice`, `Bill`, `Challan`, `Work Order`) shares a standardized **Connected Document Header**:
     - **Top Left:** Document Number + Party Name + Total Amount (`tabular-nums`).
     - **Top Center-Right (Smart Buttons):** Clickable linked-record counters styled like Odoo Enterprise: e.g., `[ 1 Sales Order ]` $\rightarrow$ `[ 1 Delivery Challan ]` $\rightarrow$ `[ 1 Mushak 6.3 ]` $\rightarrow$ `[ 1 Receipt ]` $\rightarrow$ `[ 4 GL Lines ]`. Clicking any Smart Button slides open or navigates directly to the linked record without losing your breadcrumb trail.
     - **Action Bar:** **Exactly ONE solid primary action button** for the current state (e.g., `[ Confirm Order ]` in Draft $\rightarrow$ `[ Deliver Stock ]` in Confirmed $\rightarrow$ `[ Post & Issue Mushak 6.3 ]` in Ready to Invoice $\rightarrow$ `[ Register Payment ]` in Posted), plus secondary outline buttons (`Print PDF`, `Issue Credit Note`, `Cancel`).
     - **Status Stepper Ribbon:** `DRAFT` $\rightarrow$ `CONFIRMED` $\rightarrow$ `DELIVERED / RECEIVED` $\rightarrow$ `POSTED (MUSHAK ISSUED)` $\rightarrow$ `PARTIALLY PAID` $\rightarrow$ `PAID`.
3. **Law 3 — Inline Contextual Modals Instead of Tab-Jumping:**
   - Clicking `[ Register Payment ]` on a posted Invoice or Bill opens a **focused, pre-filled slide-over drawer right on top of the document**—with the Party, Outstanding Balance, Default Bank/MFS Account, and Applicable TDS/VDS Withholding pre-calculated. One click on `[ Confirm & Post Receipt ]` posts the receipt, creates the GL journal, logs the Mushak 6.6 / TDS certificate if applicable, and updates the invoice status ribbon to `PAID` immediately.
4. **Law 4 — Keyboard-First High-Density Data Entry (Tally / Xero Speed):**
   - Line-item grids in Invoices, Bills, Journals, and Purchase Orders support full keyboard navigation: `Tab` moves across `Item -> Qty -> Rate -> Discount -> Tax Code -> Line Total`; pressing `Enter` on the last column appends a new row; `Cmd/Ctrl + Enter` saves and posts; `Cmd/Ctrl + K` opens global command search across any invoice, bill, party, or ledger account.
5. **Law 5 — Single Source of Truth (Kill the Split-Brain Demo):**
   - Retire the duplicate `src/workspaces/W01..W12` + `VaultContext.tsx` fake client-side app. "Interactive Demo Mode" for prospective buyers runs on the **exact same `ProductionShell` and `src/pages/*` components**, connected to an isolated sandbox tenant (`acme-demo-bd`) so there is only **one** UI codebase to maintain and polish.

---

### 2.2 Deep End-to-End Module Workflow & State-Machine Blueprints

#### MODULE 1: Order-to-Cash (O2C) & Statutory Mushak 6.3 / 6.7 / 6.6 Engine
**Target Files:** `src/pages/sales/*`, `src/sales/api.ts`, `server/src/routes/sales.ts`, `server/migrations/0044_o2c_p2p_state_machine.up.sql`

```
[Quotation] ──(Confirm)──> [Sales Order] ──(Ship)──> [Delivery Challan] ──(Invoice)──> [Tax Invoice (Mushak 6.3)] ──(Collect)──> [Customer Receipt + TDS s.89/Mushak 6.6]
                                │                           │                                  │                                         │
                         (Reserves Stock             (Dr COGS / Cr Inv                  (Dr AR / Cr Rev                           (Dr Bank + Dr AIT + Dr VDS
                          & Credit Check)             Updates Mushak 6.2)                Cr Output VAT + SD)                       Cr Accounts Receivable)
```

1. **Stage 1: Quotation (`SALES_QUOTATION`)** $\rightarrow$ `DRAFT` $\rightarrow$ `SENT` $\rightarrow$ `ACCEPTED` $\rightarrow$ `CONVERTED`.
2. **Stage 2: Sales Order (`SALES_ORDER`)** $\rightarrow$ `DRAFT` $\rightarrow$ `CONFIRMED` $\rightarrow$ `PARTIALLY_DELIVERED` $\rightarrow$ `DELIVERED` $\rightarrow$ `INVOICED`.
   - Enforces Customer Credit Limit check (`current_ar_balance + order_total <= credit_limit_bdt`) and reserves stock.
3. **Stage 3: Delivery Challan / Gatepass (`DELIVERY_CHALLAN`)** $\rightarrow$ `DRAFT` $\rightarrow$ `PICKED` $\rightarrow$ `DISPATCHED`.
   - Writes immutable `SALE_ISSUE` row to `inventory_movements`, updates **Mushak 6.2 (Finished Goods Register)**, and posts perpetual COGS journal (`Dr 5000 Cost of Goods Sold`, `Cr 1300 Finished Goods Inventory`).
4. **Stage 4: Tax Invoice (`SALES_INVOICE` / Mushak 6.3)** $\rightarrow$ `DRAFT` $\rightarrow$ `POSTED` $\rightarrow$ `PARTIALLY_PAID` $\rightarrow$ `PAID` $\rightarrow$ `VOIDED`.
   - Assigns sequential fiscal-year document number (`INV-2025-26-00001`), writes Mushak 6.3 fiscal timestamp + QR hash, and posts balanced GL journal (`Dr 1100 Accounts Receivable`, `Cr 4000 Sales Revenue`, `Cr 2120 Output VAT Payable`, `Cr 2125 Supplementary Duty Payable`).
5. **Stage 5: Credit Note (`CREDIT_NOTE` / Mushak 6.7) & Debit Note (`DEBIT_NOTE` / Mushak 6.8):**
   - Created directly from a Posted Invoice via `[ Issue Credit Note ]`. Enforces `credit_qty <= original_invoiced_qty - prior_credited_qty`, receives returned stock into `Mushak 6.2`, and posts reversing GL + Note 31 VAT adjustment.
6. **Stage 6: Inline Customer Receipt & Withholding Knock-Off (`InlineReceiptDrawer`):**
   - Splits collection into Net Cash/Bank/MFS (`Dr 1010/1020/1030`), Customer AIT Deducted u/s 89–139 (`Dr 1410 AIT Asset`), and Customer VDS via Mushak 6.6 (`Dr 1420 Decreasing VAT Adjustment — Note 29`), settling `Cr 1100 Accounts Receivable`.

---

#### MODULE 2: Procure-to-Pay (P2P), Import BoE Landed Cost & 3-Way Match Engine
**Target Files:** `src/pages/purchases/*`, `src/purchases/api.ts`, `server/src/routes/purchases.ts`, `server/migrations/0044_o2c_p2p_state_machine.up.sql`

```
[Purchase Order (PO)] ──(Receive)──> [Goods Receipt (GRN) / Import BoE] ──(3-Way Match)──> [Vendor Bill] ──(Pay Batch)──> [Supplier Payment + VDS/TDS Obligation]
         │                                         │                                             │                                      │
  (Price & Qty Anchor)                  (Dr Inventory / GRNI Clearing                   (Clears GRNI, Books Input VAT           (Dr AP / Cr Bank + Cr VDS Payable
                                         Updates Mushak 6.1 Register)                    & Checks Mushak 4.3 >7.5% Drift)        + Cr TDS Payable -> Treasury Queue)
```

1. **Stage 1: Purchase Order (`PURCHASE_ORDER`)** $\rightarrow$ Captures approved supplier, HS codes, agreed unit prices, and delivery terms.
2. **Stage 2: Goods Receipt Note (`GOODS_RECEIPT_NOTE` / GRN)** $\rightarrow$ Warehouse enters `Received Qty`, `Accepted Qty`, `Rejected Qty`, and `Batch/Expiry`. Writes `PURCHASE_RECEIPT` to `inventory_movements` and updates **Mushak 6.1**.
3. **Stage 3: Import Bill of Entry & Landed Cost Engine (`IMPORT_BOE`):**
   - **Capitalized into Inventory Cost (`Mushak 6.1`):** Assessable Value + Custom Duty (CD) + Regulatory Duty (RD) + Supplementary Duty (SD) + C&F/Port/Freight charges.
   - **Booked as Recoverable Tax Assets (NOT in inventory cost):** Import VAT 15% (`Dr 1430 Input VAT Rebate`), Advance Tax 5% (`Dr 1435 Import AT — Mushak 9.1 Note 30`), and AIT 5% (`Dr 1410 AIT Asset u/s 120`).
4. **Stage 4: Vendor Bill & Automated 3-Way Match (`PURCHASE_BILL`):**
   - Compares `Bill Qty <= GRN Accepted Qty` and `Bill Unit Price <= PO Unit Price * (1 + tolerance)`.
   - Checks if new landed unit cost deviates by **>7.5%** from the active **Mushak 4.3** declared input cost and triggers a 1-click `[ Revise Mushak 4.3 ]` alert.
   - Enforces Supplier 13-digit BIN (`Mushak 6.3`), 12-digit e-TIN, and **PSR** (`hasPsr = false` adds +50% TDS penalty per ITA 2023 s.146).
5. **Stage 5: Inline Supplier Payment & Automatic Treasury Queue (`InlineSupplierPaymentDrawer`):**
   - Blocks `CASH` for bills > BDT 50,000 (ITA 2023 s.30(m)) / > BDT 1,00,000 (VAT Act s.46(1)(ka)) and auto-pushes withheld VDS (`Cr 2130`) and TDS (`Cr 2140`) into the Treasury Pending Queue.

---

#### MODULE 3: Xero-Grade Banking, MFS Settlement & Continuous Reconciliation Engine
**Target Files:** `src/pages/banking/*`, `server/src/routes/banking.ts`, `server/src/routes/mfs.ts`

1. **4 Focused Workspaces (Replacing the 9-Tab Maze):**
   - **`Reconcile Feed` (`XeroReconcileFeedPanel`):** 2-column split screen where each imported Bank/MFS statement line sits on the left and the auto-matched Invoice/Bill/Transfer sits on the right with a center `[ OK ]` button and 4 inline resolution tabs (`Match` | `Create` | `Transfer` | `Split Withholding`).
   - **`Bank, Cash & MFS Accounts`:** Visual account cards showing `Statement Balance` vs. `Fintuity GL Balance` + inter-account transfers + petty cash imprest.
   - **`MFS Settlement Studio`:** Automated gross-to-net batch reconciliation for bKash, Nagad, Upay, and SSLCommerz (`Gross Collection` minus `MDR Fee` minus `15% VAT on MDR` = `Net Bank Deposit`).
   - **`Cheque & PDC Vault`:** Lifecycle tracking for Received and Issued Post-Dated Cheques (`IN_VAULT` $\rightarrow$ `DEPOSITED` $\rightarrow$ `CLEARED` / `BOUNCED`).

---

#### MODULE 4: Inventory, Multi-Warehouse & Mushak 4.3 Manufacturing MRP Engine
**Target Files:** `src/pages/inventory/*`, `server/src/routes/manufacturing.ts`, `server/migrations/0043_journal_balance_and_inventory_ledger.up.sql`

1. **Canonical `inventory_movements` Stock Ledger:** Powers **Mushak 6.1 (Raw Material/Purchase Register)**, **Mushak 6.2 (Finished Goods Register)**, and **Mushak 6.2.1 (Trading Register)** with real database rows.
2. **Connected BOM, Mushak 4.3 & Work Orders:** Completing a Work Order writes `PRODUCTION_CONSUME` (`Mushak 6.1`) and `PRODUCTION_OUTPUT` (`Mushak 6.2`) to `inventory_movements`, posts the WIP/FG GL journal, and books abnormal wastage expense whenever actual wastage exceeds declared Mushak 4.3 wastage %.

---

#### MODULE 5: Treasury A-Challan, Mushak 6.6 & Truthful Statutory Reports Engine
**Target Files:** `src/pages/treasury/*`, `src/pages/reports/*`, `server/src/routes/treasury.ts`, `server/src/routes/reports.ts`, `server/src/routes/export.ts`

1. **2-Click A-Challan & Mushak 6.6 / ITA s.123 Issuance:** Select pending VDS/TDS obligations $\rightarrow$ record Sonali Bank / A-Challan number $\rightarrow$ clears `VDS/TDS Payable` and issues Mushak 6.6 / s.123 PDFs.
2. **100% Database-Driven Reports:** Replaces the 22-tab `ReportsPage.tsx` with 4 clean suites (`Financial Statements`, `NBR VAT & Mushak Registers`, `Corporate Tax & ITA 2023 Pack`, `Sub-Ledger & Aging Analytics`) backed 100% by live SQL queries (`GET /api/reports/ita-section30-audit`, `GET /api/reports/mushak-9-1`, `GET /api/reports/mushak-6-1`, `GET /api/reports/mushak-6-2`, `GET /api/reports/aging`).

---

## PART 3: DUAL-HORIZON MASTER ROADMAP (7-DAY DEPLOYMENT BLITZ + 24-MONTH MARKET-LEADER PLAN)

### 3.1 HORIZON 1: The 7-Day Production Deployment Blitz (Week 1)

| Day | Focus Area | Concrete Deliverables & Code Changes | Verification Gate |
| :--- | :--- | :--- | :--- |
| **Day 1** | **P0 Math, SQL & Security Rescue (`UHR-01..UHR-07`)** | 1. Fix `server/src/routes/ledger.ts` (`UHR-02`) to enforce atomic header+lines creation, `SUM(debit_bdt) = SUM(credit_bdt) > 0`, and line-level trigger migration `0043_journal_balance_and_inventory_ledger.up.sql`.<br>2. Fix `server/src/routes/reports.ts` (`UHR-04`, `UHR-05`, `UHR-06`) SQL crashes on `/aging`, `/mushak-6-1`, `/mushak-6-2`, and `/mushak-9-1`.<br>3. Strip all synthetic data fabrication and `catch {}` fallbacks from `server/src/routes/export.ts` (`UHR-07`).<br>4. Enforce production startup guard against `AUTH_ALLOW_DEMO_LOGIN=true` (`UHR-01`) and fix `docker-compose.yml` healthcheck port `8080 -> 3000` (`UHR-03`). | `npm run typecheck && npm run lint` + 100% green curl/integration test on all report & export endpoints. |
| **Day 2** | **Anti-Slop Purge & Shell Unification** | 1. Remove the `Experience Lens` toggle (`Guided` \| `Accountant` \| `CFO`) from `src/shell/AppTopBar.tsx`.<br>2. Delete `GuidedBannerCard` usage, verbose `PageHeader` essays, footer lectures, and `BalanceBeamSvg` across all `src/pages/*`.<br>3. Remove the 9-button `bdTaxScenarios.ts` pill grid from `InvoiceFormPanel.tsx` and `PurchaseFormPanel.tsx`; replace with automatic tax derivation from Party + Item HS Code.<br>4. Unify Demo Mode so `/demo` uses `ProductionShell` against a sandbox demo session rather than the duplicate `src/workspaces/W01..W12` codebase. | Zero occurrences of `GuidedBannerCard`, `BalanceBeamSvg`, or `bdTaxScenarios` pill grids in `src/pages/*`; bundle size drops by >35%. |
| **Day 3** | **O2C (Sales) Connected Pipeline & Inline Receipt UX** | 1. Upgrade `src/pages/sales/*` and `server/src/routes/sales.ts` to support the connected `Quotation -> Sales Order -> Delivery Challan -> Tax Invoice (Mushak 6.3)` state machine with Odoo-style **Smart Buttons** and **Status Stepper Ribbon**.<br>2. Add `InlineReceiptDrawer` inside `DocumentDetailPanel.tsx` so recording a payment + customer TDS/Mushak 6.6 happens in 1 click without switching tabs. | End-to-end test: Create Quote $\rightarrow$ Confirm SO $\rightarrow$ Dispatch Challan $\rightarrow$ Post Mushak 6.3 $\rightarrow$ Record Inline Receipt + TDS $\rightarrow$ Verify GL & AR Aging. |
| **Day 4** | **P2P (Purchases), 3-Way Match & Import BoE Landed Cost** | 1. Upgrade `src/pages/purchases/*` and `server/src/routes/purchases.ts` to support `Purchase Order -> Goods Receipt Note (GRN) -> 3-Way Matched Vendor Bill` and `Import BoE` landed cost allocation.<br>2. Add `InlineSupplierPaymentDrawer` inside `PurchaseDetailPanel.tsx` that enforces the BDT 50k/100k banking channel rule and automatically pushes VDS/TDS deductions to the Treasury Queue. | End-to-end test: Create PO $\rightarrow$ Post GRN $\rightarrow$ 3-Way Match Bill $\rightarrow$ Pay Bill $\rightarrow$ Verify Mushak 6.1, GL, and Treasury VDS/TDS Queue. |
| **Day 5** | **Xero-Grade Split-Screen Banking & Treasury A-Challan Engine** | 1. Consolidate `src/pages/banking/BankingPage.tsx` from 9 tabs to 4 workspaces and build the **Xero-Style 2-Column Reconciliation Feed** (`Match` \| `Create` \| `Transfer` \| `Split`).<br>2. Streamline `src/pages/treasury/TreasuryPage.tsx` so pending VDS/TDS obligations convert into A-Challans and Mushak 6.6 / s.123 PDFs in 2 clicks. | Reconcile 10 bank/bKash lines in <60 seconds; generate A-Challan + Mushak 6.6 and verify Mushak 9.1 Note 29/30/58 updates. |
| **Day 6** | **Truthful Reporting, Manufacturing MRP Link & Payroll Cleanup** | 1. Refactor `src/pages/reports/ReportsPage.tsx` from 22 flat tabs into 4 clean report groups and replace hardcoded `useState` strings (`cashOver50kBdt = '125000'`) with live SQL queries from `server/src/routes/reports.ts`.<br>2. Remove toy sliders from `Mushak43Page.tsx` and `PayrollPage.tsx`; wire Work Orders to `inventory_movements` (`Mushak 6.1 -> 6.2`). | Every number on Mushak 9.1, 6.1, 6.2, 6.3, TB, P&L, BS, and ITA s.30 ties 100% to posted PostgreSQL rows. |
| **Day 7** | **Production Hardening, E2E Gate & Deployment Readiness** | 1. Add missing foreign keys & composite indexes (`0046_fk_and_performance_indexes.up.sql`).<br>2. Run full build, bundle budget check, secret check, backup/restore drill, and automated E2E golden transaction test.<br>3. Tag `v2.0.0-production` release image. | `npm run gate` + `npm run check:security:built` + Docker production container healthcheck pass 100%. |

---

### 3.2 HORIZON 2: The 24-Month Enterprise Market-Leader Roadmap (Quarters 1–8)

| Quarter | Strategic Theme | Key Enterprise Capabilities Added | Competitive Moat vs. Xero & Odoo |
| :--- | :--- | :--- | :--- |
| **Q1 (Months 1–3)** | **Frictionless Automation & Live Bank/MFS Ecosystem** | • Direct API webhooks for **bKash, Nagad, Upay, SSLCommerz, AamarPay**, and major BD commercial banks (City Bank, BRAC Bank, EBL, DBBL, Islami Bank BEFTN/RTGS).<br>• **User-Defined Bank Rules Engine** (like Xero Bank Rules: auto-categorize recurring charges, MDR fees, and fuel/utility bills).<br>• **OCR & Document Capture Pipeline** (upload PDF/photo of Supplier Mushak 6.3 or Import BoE $\rightarrow$ auto-extract BIN, HS Codes, and line items into a draft Bill). | Beats **Xero** locally because Xero has zero native bKash/Nagad settlement netting or BD bank BEFTN formats. |
| **Q2 (Months 4–6)** | **Deep Inventory, Multi-Warehouse & Distribution ERP** | • **Multi-Warehouse & Bin/Rack Location Routing** (`Pick -> Pack -> Ship` two/three-step warehouse transfers).<br>• **Batch, Lot, Serial Number & Expiry Date Engine** (FEFO — First Expired, First Out for Pharma, FMCG, and Food distributors).<br>• **Landed Cost Allocation V2** (allocate post-arrival C&F, shipping line demurrage, and insurance bills across already-received Import BoE stock layers automatically). | Matches **Odoo Inventory** depth while keeping **Mushak 6.1 / 6.2 / 6.2.1** registers 100% synchronized in real time. |
| **Q3 (Months 7–9)** | **Industrial Manufacturing (MRP II), Subcontracting & Garments/RMG** | • **Multi-Level BOMs, Work Center Routing & Shop Floor Tablet View**.<br>• **RMG / Export Back-to-Back LC & Bonded Warehouse Register** (Utilization Declaration `UD`, Export LC tracking, Back-to-Back Import LC margin & maturity tracking, Duty Drawback / Cash Incentive calculation).<br>• **Subcontracting Engine** (Mushak 6.4 Challan for sending raw materials to third-party dyeing/finishing plants and receiving finished goods). | Unlocks Bangladesh's massive **RMG, Textile, Footwear, and Light Engineering** mid-market where neither Xero nor out-of-the-box Odoo works without $50k+ customization. |
| **Q4 (Months 10–12)** | **CA Firm Practice Portal, Multi-Company Group Consolidation & Budgeting** | • **Fintuity Practice Edition (For CA / Cost & Management Accountant / Tax Firms):** Single-sign-on partner dashboard managing 50–500 SME client books, automated monthly Mushak 9.1 filing tracker, working paper attachments, and audit adjustments.<br>• **Multi-Entity Group Consolidation:** Inter-company eliminations, minority interest, and consolidated P&L/Balance Sheet across sister concerns.<br>• **Cost Center & Project Accounting** (BOQ tracking for Real Estate, Construction, and NGO/Donor-funded grant reporting). | Replicates **Xero’s #1 growth flywheel** (accounting firm partner channel) tailored for ICAB / ICMAB / ITP practitioners. |
| **Q5–Q6 (Months 13–18)** | **Omnichannel POS, B2B Dealer Portal & Field Force Mobile** | • **Offline-First Retail POS & Restaurant Billing (PWA + Android)** with instant EFD/SDC fiscal printer & Mushak 6.3 receipt printing.<br>• **B2B Dealer & Distributor Self-Service Portal** (dealers place orders, check credit limit, download Mushak 6.3 & ledger statements, and pay via bKash/RTGS).<br>• **Field Sales (SR/DSR) Order Taking & Van Sales App** with GPS route tracking. | Captures FMCG, Pharma, Electronics, and Retail chains that need POS + Distribution + Statutory Accounting in one stack. |
| **Q7–Q8 (Months 19–24)** | **HRMS Suite, Fixed Asset Lifecycle, API Marketplace & Regional Expansion** | • **Full HRMS:** Biometric attendance sync, shift rostering, leave workflows, employee self-service portal (payslips, tax investment declarations u/s 78, loan requests), and full & final settlement.<br>• **Fixed Asset Maintenance & Lease Accounting (IFRS 16 / IAS 16)**.<br>• **Public OpenAPI / Webhook Developer Marketplace** (1-click Shopify, WooCommerce, Daraz, and custom ERP connectors) + multi-country tax packs (UAE, KSA, Singapore, Malaysia). | Positions Fintuity as the premier regional ERP platform with high net revenue retention (NRR > 125%). |
