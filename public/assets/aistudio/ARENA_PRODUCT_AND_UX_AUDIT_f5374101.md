# FINTUITY ACCOUNTING SUITE — PRODUCT, WORKFLOW, COMPLIANCE & UX AUDIT
**Standard:** Enterprise ERP Product Standards (Oracle NetSuite / SAP Business One / Xero)  
**Jurisdiction:** Bangladesh Business Practices & Statutory Framework (NBR, ITA 2023, VAT & SD Act 2012, Labour Act 2006, Companies Act 1994, BFRS/IFRS Adoptions)  
**Repository Working Directory:** `c:\Fintuity\Accounting Software Project - Copy`  
**Date of Audit:** November 7, 2026  
**Audit Status:** Complete & Evidence-Verified  

---

## 1. BANGLADESH ACCOUNTANT & BUSINESS PROBLEM MAP

To evaluate Fintuity from the perspective of real accountants and finance professionals in Bangladesh, we examined seven daily operational friction points across Bangladeshi commercial enterprises (trading, manufacturing, distribution, and services):

```
+--------------------------------------------------------------------------------------------------+
|                    THE EVERYDAY REALITY OF BANGLADESHI ACCOUNTING & FINANCE                     |
+--------------------------------------------------------------------------------------------------+
| 1. CASH ECONOMY         | 40%+ operational expenses paid in physical cash via manual vouchers.    |
| 2. PDCs & CLEARING      | 60-70% B2B credit settled via Post-Dated Cheques with 30-90 day delays. |
| 3. MFS DISBURSEMENTS    | High-volume bKash/Nagad transactions with 1.2%-1.5% MDR fee deductions. |
| 4. WITHHOLDING CHAOS    | Mandatory TDS (ITA 2023) & VDS (Mushak 6.6) tracking & certificate lag. |
| 5. MUSHAK REGISTERS     | Complex statutory books (6.1, 6.2, 6.5, 9.1) run manually in Excel.     |
| 6. DUAL FISCAL YEARS    | July-June statutory NBR tax year vs Jan-Dec international corporate FY. |
| 7. SPREADSHEET TRAP     | Continuous Excel exports due to rigid ERP reporting and lack of pivots. |
+--------------------------------------------------------------------------------------------------+
```

### 1.1 Cash-Heavy Operational Culture & Petty Cash Management
- **The Market Reality:** In Bangladesh, over 40% of operational disbursements occur in physical currency (rickshaw/CNG fares, loading/unloading coolie charges, tea/entertainment, local supplies, emergency site purchases). Companies maintain petty cash floats (BDT 20,000 to BDT 500,000) managed by branch cashiers and replenished by bearer cheques drawn on commercial banks.
- **Fintuity Audit Finding:** Account `1130` ("Petty Cash Imprest") and bank register `BNK-1130` exist in `src/core/ledger/seedData.ts`. However, Fintuity **lacks a dedicated Imprest Petty Cash Workflow**. Accountants are forced to record petty cash expenses as formal multi-step Journal Vouchers (`JournalComposer.tsx`) or Expense Bills (`PurchaseFormPanel.tsx`). There is no multi-line cash voucher entry, float limit enforcement, automated replenishment request, or physical cash drawer reconciliation sheet.

### 1.2 Post-Dated Cheque (PDC) Dependency & Clearing Delays
- **The Market Reality:** Between 60% and 70% of B2B credit commerce in Bangladesh is settled via Post-Dated Cheques (PDCs) drawn on commercial banks (Sonali, DBBL, BRAC, City, Eastern Bank, Pubali, etc.). PDCs sit in company vaults for 30 to 90 days. A significant portion face clearing delays via BACPS (Bangladesh Automated Cheque Processing System) or bounce (insufficient funds, signature mismatch), requiring statutory legal notices under Section 138/141 of the Negotiable Instruments Act 1881.
- **Fintuity Audit Finding:** In `src/core/types.ts` and `server/src/`, `CHEQUE` is treated as an instantaneous payment method. When selected, it immediately debits or credits the live Bank GL (`1110`). There is **no PDC Contingent Subledger** ("Cheques in Hand" or "PDCs Issued"), no cheque book register, no maturity date alerts, no BACPS batch deposit slip generation, and no status lifecycle (`RECEIVED` $\rightarrow$ `DEPOSITED` $\rightarrow$ `CLEARED` / `DISHONORED`).

### 1.3 High-Volume Mobile Financial Services (MFS) Settlement
- **The Market Reality:** Widespread adoption of bKash Merchant, Nagad, and Rocket requires processing thousands of consumer/retail transactions with 1.20%–1.50% Merchant Discount Rate (MDR) deductions and payment gateway fees (SSLCommerz, AamarPay). Reconciling daily settlements against gross invoice receivables is a major administrative headache.
- **Fintuity Audit Finding (Major Strength):** Fintuity contains a dedicated **MFS Settlement Studio** (`src/pages/banking/MfsSettlementStudioPanel.tsx`) backed by `server/src/banking/mfsWebhookService.ts` and migration `0017_mfs_webhooks_settlements.up.sql`. It processes HMAC-SHA256 authenticated webhooks, auto-splits MDR fees (Account 5190) from net settled cash (Account 1120), debits the MFS wallet, and reconciles gross invoice receipts. This is an enterprise-grade capability.

### 1.4 Withholding Tax (TDS) & Withholding VAT (VDS) Nightmare
- **The Market Reality:** Suppliers demand gross payment while buyers are legally mandated to deduct TDS under ITA 2023 and VDS under Mushak 6.6. Conversely, when customers deduct TDS and VDS from the company's invoices, they frequently delay issuing the statutory Mushak 6.6 certificate (legally required within 3 working days). Without Mushak 6.6, the company cannot claim decreasing adjustments in Mushak 9.1 Part 6 and faces severe NBR audit penalties.
- **Fintuity Audit Finding (Critical Flaw):** While Fintuity handles vendor withholding well in P2P (`PurchasesPage.tsx`), it has a major blindspot on the receivables side! As stated in `TreasuryPage.tsx` (line 944): *"Received certificates are not generated because customer withholding is not captured by the current receipt model."* In `ReceiptsPanel.tsx`, receipts allow allocating only `amount` and `writeOff`. Accountants **cannot record customer-deducted TDS (Advance Tax Asset) or customer-deducted VDS (Mushak 6.6 Certificate Receivable)**, forcing manual journal workarounds or unclaimable tax losses.

### 1.5 Complex Mushak Registers & Parallel Excel Books
- **The Market Reality:** Standard international accounting software (QuickBooks, Zoho, Tally) fails to produce compliant NBR registers, forcing Bangladeshi finance teams to maintain parallel Excel workbooks to survive tax inspections.
- **Fintuity Audit Finding:** Fintuity has statutory print templates for **Mushak 6.3, 6.6, 4.3, and 9.1 draft**, and register views for 6.1 and 6.2. However:
  - **Mushak 6.2.1** (Trader Purchase & Sales Register for non-manufacturers) does not exist.
  - **Mushak 6.5** (Transfer Challan for moving goods between factories, central depot, and branch warehouses) is missing. Moving goods without Mushak 6.5 leads to truck seizure by NBR customs mobile teams under Section 83/85.
  - **Mushak 6.10** (Mandatory monthly report for transactions $> \text{BDT } 200,000$) is not implemented.

### 1.6 Dual Fiscal Year / Reporting Friction
- **The Market Reality:** Section 2(9) of the Income Tax Act 2023 mandates a July 1 – June 30 tax year for all companies in Bangladesh. However, multinational subsidiaries, joint ventures, and international corporate groups operate on a January 1 – December 31 fiscal year.
- **Fintuity Audit Finding:** `FiscalYearStep.tsx` allows setting non-July dates, but each company is locked into a **single active fiscal year calendar**. The multi-book toggle (`bookFilter: 'STATUTORY_BD' | 'ALL_IFRS_BOOKS' | 'TAX_COMPUTATION'`) in `AppPreferences.tsx` is cosmetic in `ProductionShell`: it is never passed to `reportsApi.run()` in `ReportsPage.tsx`.

### 1.7 Excel Dependency
- **The Market Reality:** Finance teams export everything to Excel when reports lack subledger drilldowns, pivot capabilities, or flexible filters.
- **Fintuity Audit Finding:** Fintuity provides an outstanding 3-level interactive drilldown drawer (`StatementDrillDownDrawer.tsx`): Statement Line $\rightarrow$ Account GL Ledger $\rightarrow$ Source Mushak/Challan. However, master tables lack branch filtering and multi-select bulk actions, driving users back to spreadsheet exports for batch operations.

---

## 2. COMPREHENSIVE PERSONA ANALYSIS (10 BANGLADESHI ENTERPRISE PERSONAS)

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                        FINTUITY ENTERPRISE PERSONA MATRIX                              │
├──────────────────────────┬───────────────────────────┬─────────────────────────────────┤
│ STRATEGIC LEADERSHIP     │ OPERATIONAL CONTROLLERS   │ TRANSACTION EXECUTIVES          │
│ • Business Owner / MD    │ • Financial Controller    │ • Sales / Billing Clerk         │
│ • Chief Financial Officer│ • Senior GL Accountant    │ • Cashier / Treasury Officer    │
│                          │ • Tax & VAT Consultant    │ • Storekeeper / Warehouse Mgr   │
│                          │ • External Auditor        │ • Junior Bookkeeper             │
└──────────────────────────┴───────────────────────────┴─────────────────────────────────┘
```

### Persona 1: Business Owner / Managing Director (`OWNER`)
- **Key Responsibilities:** Company solvency, cash runway, net margins, dividend distributions, statutory protection from NBR penalties/notices, approving payments $> \text{BDT } 5,00,000$.
- **Current Friction:** Dashboard tables overflow on mobile devices; lacks a consolidated "Today's Pending Approvals" executive card.
- **Critical System Needs:** Responsive mobile dashboard with real-time consolidated bank/MFS balances, 13-week cash runway forecast, and one-tap biometric approval for high-value payments.

### Persona 2: Chief Financial Officer (CFO) / Finance Director (`CONTROLLER` / `ADMIN`)
- **Key Responsibilities:** Consortium bank facility management, working capital optimization, board financial presentations under IFRS 18, corporate tax planning under ITA 2023, multi-entity governance.
- **Current Friction:** Multi-book reporting (`STATUTORY_BD` vs `ALL_IFRS_BOOKS`) does not query parallel server books in `ReportsPage.tsx`; cannot generate multi-entity consolidated balance sheets.
- **Critical System Needs:** True parallel multi-book GL engine (July–June statutory tax book vs Jan–Dec corporate calendar); automated intercompany transaction eliminations.

### Persona 3: Chief Accountant / Financial Controller (`CONTROLLER`)
- **Key Responsibilities:** Daily trial balance tie-outs, bank/MFS reconciliation exception reviews, maker-checker segregation of duties, monthly period closing, audit defense.
- **Current Friction:** Cannot perform bulk actions (e.g., bulk review & post 50 invoices or 20 supplier bills); must open each transaction drawer individually.
- **Critical System Needs:** Multi-select bulk approval/posting table; automated subledger-to-GL control account proof widget; formal multi-step period close checklist.

### Persona 4: Senior Accountant / General Ledger Accountant (`ACCOUNTANT`)
- **Key Responsibilities:** Adjusting journals, accruals, prepayments, depreciation runs, fixed asset roll-forward schedules, payroll journal reconciliation to bank BEFTN advice.
- **Current Friction:** In `JournalComposer.tsx`, subledger dimensions (Party, Cost Centre, Project, Memo) are hidden inside a collapsed `<details>` disclosure tag that requires manual mouse clicks for every line. Dropdown is a plain `<select>` without typeahead search across 250+ accounts.
- **Critical System Needs:** Pure keyboard-driven data entry grid (Tab across Account $\rightarrow$ Debit $\rightarrow$ Credit $\rightarrow$ Cost Centre; `Enter` creates new line); inline searchable account combobox.

### Persona 5: Junior Accountant / Bookkeeper (`ACCOUNTANT` / `OPERATOR`)
- **Key Responsibilities:** High-volume invoice and bill entry, payment receipt recording, matching bank deposits against sales invoices, filing paper challans.
- **Current Friction:** Guided Mode does not provide simplified step-by-step guidance in `InvoiceFormPanel` or `PurchaseFormPanel`. Technical accounting terminology creates hesitation.
- **Critical System Needs:** Functional Guided Mode with plain-language form helpers ("Who did we buy from?", "How much was paid?"); automated history-based field prefilling.

### Persona 6: Cashier / Treasury Officer (`OPERATOR`)
- **Key Responsibilities:** Custodian of physical cash safe, cheque books, and merchant SIMs; issuing bearer/account-payee cheques; depositing customer cheques; verifying bKash/Nagad SMS notifications.
- **Current Friction:** No Cheque Book Register (tracking leaf series, e.g., Cheque # 450101 to 450200); no Bank Deposit Slip generation; no daily Cash Drawer balancing sheet.
- **Critical System Needs:** Cheque Book Inventory module (Issued, Void, Spoiled, In Hand); Bank Deposit Slip generator with printed teller summary; Cash Count Reconciliation sheet (Denominations: 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1 Taka).

### Persona 7: Sales / Billing Clerk (`OPERATOR`)
- **Key Responsibilities:** Counter billing, stock availability lookup, generating Mushak 6.3 Tax Invoices while delivery trucks wait at the loading dock, printing statutory copies.
- **Current Friction:** Navigating full ERP menus to create invoices is too slow; lacks barcode scanner support; vehicle and driver details are secondary fields.
- **Critical System Needs:** Fast-billing POS / Counter Invoice screen; barcode scanner support; pre-allocated Mushak 6.3 serial counter; one-click 4-copy batch printing (Customer, Transporter, VAT file, Office copy).

### Persona 8: Storekeeper / Warehouse Manager (`OPERATOR`)
- **Key Responsibilities:** Receiving vendor shipments (GRN), issuing delivery challans, branch stock transfers with Mushak 6.5, conducting monthly physical inventory counts.
- **Current Friction:** No **Mushak 6.5 Transfer Challan** generation when transferring items between Warehouse A and Warehouse B; stock movement panel lacks physical count variance posting (Book Stock vs Physical Count).
- **Critical System Needs:** Mushak 6.5 Inter-Depot Transfer document with vehicle details; Physical Stock Audit sheet with automated adjustment journal; multi-bin storage locator.

### Persona 9: Tax & VAT Consultant / External Practitioner (`CONTROLLER` / `AUDITOR`)
- **Key Responsibilities:** Monthly audit between 1st and 12th of each month, reconciling input tax rebates under Section 46, verifying VDS deposits, preparing Mushak 9.1 before the 15th deadline.
- **Current Friction:** Mushak 9.1 return is marked `canFile: false` / `DRAFT — NOT FILED`; cannot export an NBR IVAS-compliant JSON/XML file for direct portal upload; lacks Mushak 6.10 report.
- **Critical System Needs:** IVAS portal-ready export file; Mushak 6.10 generator; Input VAT Rebate Clawback audit tool (abnormal wastage $> 10\%$ under Rule 21); Withholding Tax Section 177 annual statement generator.

### Persona 10: External Auditor / Practice User (`AUDITOR`)
- **Key Responsibilities:** Annual statutory audit under Bangladesh Standards on Auditing (BSA), requesting trial balance and GL dumps in Excel, performing journal entry testing, reviewing audit logs.
- **Current Friction:** Cannot customize sample extraction parameters; Tab 9 of Excel export contains fake static mock entries; lacks a single-click "Audit Workpaper Pack" download.
- **Critical System Needs:** Dedicated Auditor Workspace with read-only tamper-evident audit log viewer, SHA-256 batch integrity verification tool, and real database-driven 9-Tab Audit Pack export.

---

## 3. BUSINESS WORKFLOW COMPLETENESS & REALITY ASSESSMENT

We audited the eight core enterprise accounting workflows from UI to database:

### Workflow 1: Company Setup, Chart of Accounts & Opening Balances
- **Status:** **Partially Working & Persisted in PostgreSQL.**
- **Reality:** Company creation and monthly period generation work. Supports July–June BD fiscal year and Jan–Dec calendar year.
- **Gaps:** Starts with 0 accounts; no default Bangladesh COA template is seeded. When opening balance batches post to GL (`1008` in `openingBalanceService.ts`), they insert into `journal_lines` only and **do not seed AR/AP open items or inventory balances**, causing Customer/Vendor Ageing and Inventory control reconciliations to fail immediately (`proof.agrees = false`).

### Workflow 2: Order-to-Cash (O2C) & Receivables
- **Status:** **Partially Working & Persisted in PostgreSQL.**
- **Reality:** Invoicing and credit notes (Mushak 6.7) post atomically to GL and inventory with gap-free serial allocation.
- **Gaps:** Quotations, Sales Orders, and Delivery Challans do not exist as server documents (`SalesPage.tsx:399`). Supplementary Duty (SD) is completely missing from `sales_documents`. Customer receipts have **zero support for VDS (Mushak 6.6) or TDS (AIT) withholding deductions**.

### Workflow 3: Procure-to-Pay (P2P) & Payables
- **Status:** **Partially Working & Persisted in PostgreSQL.**
- **Reality:** Vendor bills, expense vouchers, Section 46 Input VAT rebate checks, and withholding payment splits work.
- **Gaps:** Requisitions, POs, and GRNs are missing (`inventoryService.ts:1812`). 3-way matching was simulated in demo only. Supplier Debit Notes / Returns (Mushak 6.8) are completely missing.

### Workflow 4: Inventory Management & Warehousing
- **Status:** **Partially Working & Persisted in PostgreSQL.**
- **Reality:** Perpetual moving weighted-average cost valuation and Mushak 4.3 BOM production batches work cleanly.
- **Gaps:** Inter-warehouse stock transfers lack statutory **Mushak 6.5 Transfer Challans**. No landed cost allocation engine (customs duties and transport cannot be capitalized). No physical stocktaking module.

### Workflow 5: Banking, Cash, Cheques & MFS Treasury
- **Status:** **Partially Working & Persisted in PostgreSQL.**
- **Reality:** Bank statement import, candidate matching, BRS balance checks, and MFS webhooks with MDR fee split work.
- **Gaps:** **Cheque and PDC management is completely missing**. No cheque register, no PDC tracking, no BACPS batch deposit slip, and no dishonor reversal automation. No dedicated cash voucher system.

### Workflow 6: Fixed Assets & Depreciation
- **Status:** **Simulated / UI-Only Mock (Completely Broken in Production).**
- **Reality:** `FixedAssetsPanel.tsx` (1,529 lines) promises IAS 16 & ITA 2023 3rd Schedule depreciation, but backend has **0 routes, 0 services, and 0 database tables**. Calling API yields unhandled `HTTP 404 Route Not Found`.

### Workflow 7: Payroll & Labour Act 2006
- **Status:** **Partially Working & Persisted in PostgreSQL.**
- **Reality:** Employee master, OT (Sec 108 double-rate), festival bonus, PF (10%+10%), and GL journals work.
- **Gaps:** **ITA 2023 progressive income tax slab computation is missing**; TDS is entered manually in an inline input.

### Workflow 8: Period Closing & Financial Reporting
- **Status:** **Partially Working & Persisted in PostgreSQL.**
- **Reality:** Maker-checker signoff, period locking, and dynamic IAS 1, IFRS 18, and IAS 7 statements work.
- **Gaps:** **9-Tab Excel Audit Pack has 100% hardcoded static mock data for Tabs 4, 5, 6, 7, and 9**. PDF is browser print only. 3D Ledger Lens modal is disconnected.

---

## 4. BANGLADESH STATUTORY COMPLIANCE AUDIT MATRIX

An exhaustive audit of 22 statutory compliance scenarios under current NBR regulations, the VAT & Supplementary Duty Act 2012, VAT Rules 2016, and the Income Tax Act 2023 (ITA 2023):

| Ref | Statutory Scenario | Legal Citation | Status | Real Code / Database Evidence | Statutory Risk & Penalty Exposure |
|:---:|---|---|:---:|---|---|
| **M-01** | Standard Output VAT (15%) & Mushak 6.3 | VAT Act s.15, Rule 40 | **PARTIAL** | Line-level SD hardcoded to `—` on invoice printout; 8-digit HS Code missing from table columns (`StatutoryPrintModal.tsx:504`). | BDT 25,000 penalty per non-compliant invoice under Section 85. |
| **M-02** | Supplementary Duty (SD) | VAT Act s.6, 2nd Sched | **PARTIAL** | SD column missing in `sales_documents`; cannot invoice tobacco, beverages, luxury goods. | Assessment of unpaid SD plus 2% monthly interest under Section 86. |
| **M-03** | Truncated VAT Supplies (5%, 7.5%) | VAT Act 3rd Sched | **COMPLIANT** | Modeled cleanly in `taxPack.generated.ts` with correct basis points. | Compliant. |
| **M-04** | Zero-Rated Export Supplies (0%) | VAT Act s.24 | **COMPLIANT** | Modeled cleanly; requires direct export shipping bill reference. | Compliant. |
| **M-05** | Reverse Charge on Imported Services | VAT Act s.20 | **COMPLIANT** | Self-assessed 15% VAT, creditable upon Treasury Challan deposit. | Compliant. |
| **M-06** | Section 46 Rebate Disallowance & Capitalisation | VAT Act s.46, IAS 2/16 | **COMPLIANT** | Enforced in `purchases/tax.ts:448`. Non-rebatable VAT capitalized into item cost. | Compliant. Best-in-class implementation. |
| **M-07** | Cash Payment Disallowance ($> \text{BDT } 100\text{k}$) | VAT Act s.46(1)(cha) | **COMPLIANT** | Disallows input tax credit if bill $> \text{BDT } 100,000$ is settled in cash. | Compliant. Protects against improper rebate claims. |
| **M-08** | Inter-Branch Stock Transfer (Mushak 6.5) | VAT Rules Rule 40 | **MISSING** | `'MUSHAK_6_5'` declared in schema, but zero application logic or UI exists. | Goods in transit subject to seizure under Section 83/85. |
| **M-09** | VDS Withholding & Treasury Deposit | VAT Act s.49, SRO 149/2020 | **COMPLIANT** | Splits withholding at payment; tracks liabilities until challan deposit. | Compliant. |
| **M-10** | Mushak 6.6 Issuance in 3 Working Days | VAT Act s.49(3), Rule 40 | **NON-COMPLIANT** | DB constraint in `0008_treasury_certificates.up.sql` forbids issuing certificate until Treasury Challan is posted. | Forcing violation of mandatory 3-day issuance rule. BDT 25,000 fine. |
| **M-11** | Customer Mushak 6.6 Decreasing Adjustment | VAT Act s.49, Rule 40 | **COMPLIANT** | When certificate is recorded, updates Part 6 Note 32 decreasing adjustment. | Compliant. |
| **M-12** | Credit Note (Mushak 6.7) | VAT Act s.40, Rule 40 | **COMPLIANT** | Linked reversal, inventory restore, Part 6 Note 31 decreasing adjustment. | Compliant. |
| **M-13** | Debit Note (Mushak 6.8) | VAT Act s.40, Rule 42 | **MISSING** | Missing `doc_type` in schema; no increasing adjustment in Part 5 Note 26. | Unreported supplier price increases subject to tax evasion notice. |
| **M-14** | Perpetual Registers (Mushak 6.1 & 6.2) | VAT Act s.60, Rule 40 | **NON-COMPLIANT** | Flat transaction lists; lacks mandatory 16-column perpetual inventory balances. | Rejection of books of accounts under Section 60; arbitrary assessment. |
| **M-15** | Notice for Single Supply $\ge 2\text{ Lakh}$ (Mushak 6.10) | VAT Rules Rule 42 | **MISSING** | No threshold detection or notice generation for transactions $\ge \text{BDT } 200,000$. | Non-compliance fine under Section 85. |
| **M-16** | Monthly VAT Return (Mushak 9.1) | VAT Act s.64, Rule 47 | **NON-COMPLIANT** | Diverges from NBR 12-part layout; omits Sub-forms; includes Income Tax TDS! | Return rejection by NBR IVAS online system. |
| **M-17** | Manufacturing BOM (Mushak 4.3) | VAT Act s.46(3), Rule 21 | **COMPLIANT** | BOM declaration, 10% abnormal wastage check, Note 27 rebate clawback. | Compliant. Excellent technical implementation. |
| **M-18** | TDS Section 89 (Goods & Contracts) | ITA 2023 s.89 | **NON-COMPLIANT** | Hardcoded flat 3% instead of statutory progressive transaction slabs (2/3/5/7%). | Under-withholding penalty plus 2% monthly interest under ITA s.143. |
| **M-19** | TDS Section 102 (Commercial Rent) | ITA 2023 s.102 | **MIS-CITED** | Mis-cited as Section 109 throughout codebase (Section 109 is insurance surveyors). | Statutory confusion during NBR tax audits. |
| **M-20** | Proof of Submission of Return (PSR) 50% Upscale | ITA 2023 s.136, s.264 | **NON-COMPLIANT** | Checks only 12-digit e-TIN; ignores mandatory PSR check. | Failure to deduct mandated +50% tax; disallowed expense under s.55. |
| **M-21** | Section 177 Withholding Statement | ITA 2023 s.177 | **PARTIAL** | Schedules A–D implemented; needs PSR & s.102 fix. | Penalty under Section 266 for incomplete withholding statements. |
| **M-22** | Section 163 Minimum Tax & Tax Depreciation | ITA 2023 s.163, 3rd Sch | **SIMULATED** | Export report uses mock figures; 3rd Sch WDV in UI lacks backend tables. | Misstatement of tax liability in exported audit packs. |

---

## 5. ENTERPRISE UX & PRODUCT ERGONOMICS AUDIT

### 5.1 Information Architecture & Navigation
- **The 3-Zone Layout:** Clean separation of Zone 1 (Sidebar/Rail), Zone 2 (Top Command Bar), and Zone 3 (Max-1600px Canvas). Loads server chunks with strict RBAC.
- **Disconnect:** Several features designed in the synthetic demo (such as multi-book reporting and guided mode cards) were not integrated into `ProductionShell.tsx`.

### 5.2 Transaction Entry Ergonomics (Grade: D+)
- **Voucher Entry:** `JournalComposer.tsx` fails the pure keyboard test. Account selection is a native `<select>` dropdown without typeahead search across 250+ accounts.
- **Accordion Hell:** Subledger analysis dimensions (Party Reference, Cost Centre, Project Code, Memo) are trapped inside an HTML `<details>` disclosure tag that requires mouse clicks to open for every row.
- **Row Creation:** Adding rows requires clicking the "Add Line" button with the mouse (`Enter` does not create a new line).

### 5.3 Search, Filter & Table Controls (Grade: B+)
- Fast table rendering with `ColumnPicker` and `SavedViews`.
- Gaps: Sales list lacks branch and payment status filters; Purchases list lacks date range filters; neither supports multi-select bulk operations.

### 5.4 Reporting Presentation & Print Layouts (Grade: A)
- Presentation-grade IAS 1 Balance Sheet, IFRS 18 P&L, IAS 7 Cash Flow, and Statement of Changes in Equity.
- 3-level interactive drilldown drawer (`StatementDrillDownDrawer.tsx`) is best-in-class.
- A4 print layouts for Mushak 6.3, 6.6, and 4.3 in `StatutoryPrintModal.tsx` strictly follow statutory column specifications and print cleanly.

### 5.5 Guided Mode vs. Pro Mode (Grade: Non-Functional)
- The toggle in `AppPreferences.tsx` writes `dataset.mode`, and CSS declares `[data-mode='PRO'] .guided-only { display: none; }`. However, `.guided-only` is **never assigned to any JSX/TSX element in `src/pages/`**. Guided Mode is completely non-functional in the production app.

### 5.6 Bilingual Localization & Mojibake Bug (Grade: A-)
- Authentic Bengali accounting terminology is used consistently (রেওয়ামিল, জাবেদা, খতিয়ান, উদ্বৃত্তপত্র).
- **Mojibake Bug Found:** Corrupted double-encoded UTF-8 middle dots (`Â·`) exist in:
  - `src/pages/sales/InvoiceFormPanel.tsx` (lines 132, 380, 396)
  - `src/pages/sales/SalesPage.tsx` (lines 208, 222)
  - Must be replaced with standard `·`.

### 5.7 Mobile & Tablet Usability (Grade: B-)
- Navigation rail and approval buttons are touch-friendly. However, master tables have fixed minimum widths (`min-w-[980px]`), requiring horizontal scrolling on phones with no responsive card fallback.

---

## 6. INTERNATIONAL ERP BENCHMARKING

A comparative analysis of Fintuity against the three leading enterprise accounting platforms: **Oracle NetSuite**, **SAP Business One**, and **Xero**:

| Functional & Architectural Dimension | Fintuity Accounting Suite | Oracle NetSuite | SAP Business One | Xero |
| :--- | :--- | :--- | :--- | :--- |
| **1. Chart of Accounts & GL Segments** | 4-digit code with party/cost-centre/project text strings. Adequate for SMB, needs master dimensions for enterprise. | Dynamic multi-segment segments, class/department/location, budget controls. | Multi-tier segment COA, distribution rules, cost centers. | Flat code with 2 tracking categories. |
| **2. Subledger-GL Posting Integrity** | Atomic posting (`Invoice -> AR + Stock + VAT + GL`). Strict deferred constraint trigger backstop. | Atomic posting with transaction locking and revenue recognition engine. | Real-time posting with perpetual inventory revaluation. | Near-real-time posting; batch syncing on some feeds. |
| **3. Order-to-Cash (O2C)** | Invoices and Credit Notes only. Quotes, Sales Orders, and Challans missing. | Full Quote $\rightarrow$ SO $\rightarrow$ Fulfillment $\rightarrow$ Invoice $\rightarrow$ Cash with credit limits. | Sales Quotation $\rightarrow$ Order $\rightarrow$ Delivery $\rightarrow$ AR Invoice with pick/pack. | Quote $\rightarrow$ Invoice $\rightarrow$ Payment. |
| **4. Procure-to-Pay (P2P)** | Bills and Expense Vouchers. Requisitions, POs, GRNs, and Debit Notes missing. | Full PR $\rightarrow$ PO $\rightarrow$ Item Receipt $\rightarrow$ Bill $\rightarrow$ 3-Way Match $\rightarrow$ Payment. | Purchase Request $\rightarrow$ PO $\rightarrow$ Goods Receipt PO $\rightarrow$ AP Invoice $\rightarrow$ Outgoing Pmt. | PO $\rightarrow$ Bill $\rightarrow$ Payment. |
| **5. Multi-Location Inventory & Costing** | Moving weighted-average cost. Native Mushak 4.3 BOM. Missing landed costs. | FIFO, LIFO, Average, Standard, Landed Cost allocation, lot/serial tracking. | Moving Average, FIFO, Standard Cost, Landed Cost engine, bin locations. | Average cost, periodic stock tracking; no native landed costs. |
| **6. Cash Management & Cheques** | MFS Settlement Studio (bKash/Nagad). Cheque/PDC lifecycle completely missing. | Electronic bank payments, automated statement feeds, cash management. | Complete PDC deposit, BACPS clearing, and Section 138 dishonor handling. | Bank feeds, auto-reconciliation, rule matching; basic cheque printing. |
| **7. Bangladesh Statutory Compliance** | **Decisive Moat:** Native `bd-2026-v1` tax engine, Mushak 6.3/6.6/4.3/9.1, ITA 2023 TDS, BEFTN export, Lakh/Crore money. | 0% native BD localization; requires costly custom scripts ($50k+). | Requires 3rd-party local partner add-ons; brittle during version upgrades. | 0% native BD localization; no Mushak or withholding support. |
| **8. Financial & Management Reporting** | IAS 1, IFRS 18, IAS 7 statements with 3-level interactive drilldown. | Financial Report Builder, multi-book accounting, multidimensional rollups. | Crystal Reports, financial statement templates, cost accounting reports. | Clean standard reports, basic customization, executive dashboard. |
| **9. Internal Controls & Audit Trails** | Fastify RBAC guards, maker-checker, period locks. SHA-256 chain in client only. | Role-based permissions, system notes, field-level change history, workflows. | Authorizations, change log, approval templates, document drafts. | Basic user roles, history & notes activity trail. |
| **10. Performance, Extensibility & UX** | Ultra-fast Vite React SPA, Quiet Ledger typography. Lacks open developer APIs. | SuiteCloud platform, SuiteScript, SOAP/REST web services; slower UI. | Service Layer (REST API), DI API, enterprise integration framework. | Modern, clean UI; expansive App Store (1,000+ integrations). |

---

## 7. HIGH-IMPACT PRODUCT RECOMMENDATIONS

### Immediate Enhancements (Closing Critical Market Gaps)
1. **PDC & Cheque Management Module:**
   - Introduce `Cheques in Hand` contingent subledger with status lifecycle (`RECEIVED` $\rightarrow$ `DEPOSITED` $\rightarrow$ `CLEARED` / `DISHONORED`).
   - Add BACPS batch deposit slip printing and Section 138 notice tracking.
2. **Customer Withholding on Receipts:**
   - Add `tdsDeductedBdt` (Advance Income Tax Asset) and `vdsDeductedBdt` (Mushak 6.6 Certificate Receivable) in `ReceiptsPanel.tsx` to eliminate false bad-debt write-offs.
3. **Statutory Mushak Registers (6.2.1, 6.5, 6.10):**
   - Implement Mushak 6.2.1 for retail/trading businesses.
   - Implement Mushak 6.5 Transfer Challan for inter-warehouse stock movements.
   - Implement Mushak 6.10 monthly report ($> \text{BDT } 200,000$ transactions).
4. **Keyboard-Driven Data Entry Grid:**
   - Replace native `<select>` in `JournalComposer.tsx` with an inline fuzzy-search combobox.
   - Expose Cost Centre, Project, and Memo directly in the grid without `<details>` disclosure toggles.
   - Implement `Enter`-to-append-row.
5. **Guided Mode Activation & Mojibake Cleanup:**
   - Remove `Â·` instances in `InvoiceFormPanel.tsx` and `SalesPage.tsx`.
   - Wire `mode === 'GUIDED'` in `src/pages/` to display plain-language helpers for junior bookkeepers.

---
*(End of Product and UX Audit)*
