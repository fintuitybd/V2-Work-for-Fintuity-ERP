# Fintuity ERP — Production Rescue, Zoho × Xero × Odoo Workflow Architecture & Gemini 4 Hydrogen Swarm Plan

Deliver a human-centered, mathematically exact cloud ERP that combines **Zoho Books' master-detail speed**, **Xero's effortless bank reconciliation**, **Odoo's connected document state machines**, and **native Bangladesh statutory mastery**—engineered specifically for zero-regression execution by **Orchestrator Argon** and **Gemini 4 Hydrogen (`/swarm`)**.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> **Confirmed Decisions & Pre-Mortem Engineering Safeguards**
> - **Confirmed Decision 1 — Zoho × Xero × Odoo Tri-Benchmark UX**:
>   - **From Zoho Books**: Master-Detail split view (`320px` compact document list on the left + `70%` live Mushak/Invoice preview & action pane on the right) and inline `+ Quick Create Customer / Supplier / Item` modals inside transaction dropdowns so users never lose draft context.
>   - **From Xero**: Clean commercial transaction forms with a **Collapsible Statutory & GL Journal Drawer** (hiding debit/credit complexity until clicked) and a **2-Column Split-Screen Bank/MFS Reconciliation Feed** with 1-click `[ OK ]` matching.
>   - **From Odoo Enterprise**: Connected document lifecycle headers (`Status Stepper Ribbon` + `1 Primary Action Button` + `Smart Buttons` linking `Quote -> Order -> Challan/GRN -> Invoice/Bill -> Payment -> GL`).
> - **Confirmed Decision 2 — Embedded PGlite Fallback + Unified Port 3000 Runtime**: Automatically fall back to an in-process `@electric-sql/pglite` database (with `pgcrypto` enabled and multi-statement SQL routed via `.exec()`) when `DATABASE_URL` is unreachable, run all migrations, bootstrap a real UUID Sandbox Company (`admin@fintuity.local`), and start both Fastify and Vite (`allowedHosts: true`) on `npm run dev`.
> - **Confirmed Decision 3 — Unified ProductionShell + Zero-Breakage CI Compatibility**: Interactive users and sandbox testers use `ProductionShell` backed by real PostgreSQL/PGlite UUID sessions, while preserving the lightweight SSR `initialView` hook required by `scripts/smoke-render.ts` so existing CI gates pass without modification.
> - **Confirmed Decision 4 — Gemini 4 Hydrogen Surgical Context Protocol**: Never ask a worker to rewrite a >1,000-line file in place. All UI and service changes on large files use the **Extract-Then-Wire** pattern (create focused `<350`-line lazy-loaded modules first, then perform a 15–30 line surgical edit in the parent file using exact line-range reads) to guarantee 100% accuracy and keep all JS chunks under the **60 KB gzip** budget enforced by `scripts/check-bundle-budget.mjs`.

---

## 1. Overview & Core Concept

### 1.1 Pre-Mortem Flaw Audit: 6 Costly Traps Caught & Neutralized Before Coding

Before writing a single line of code, a full pre-mortem audit of the repository's build scripts, SQL migrations, and runtime constraints identified **six hidden traps** that would derail an AI coding swarm if left unaddressed:

1. **Trap 1 — The PGlite Multi-Statement, Single-Connection Mutex & `pgcrypto` Crash**:
   - *The Flaw*: Migration runner (`runner.ts:198`) passes entire `.up.sql` files containing multiple SQL statements to `client.query(sql)`, and `0019_ledger_hash_chain.up.sql:3` calls `CREATE EXTENSION IF NOT EXISTS pgcrypto` and `digest(v_payload, 'sha256')`. In `@electric-sql/pglite`, `.query()` only accepts a single SQL statement (throwing on multi-statement migration files), `pgcrypto` requires explicit extension loading or native PG14+ `sha256()`, and `PGlite` is single-connection so concurrent `withTransaction` (`server/src/db/transaction.ts`) calls to `pool.connect()` + `BEGIN` will collide unless serialized. Worse, `0019` itself references non-existent `NEW.total_debit_poisha`, which breaks any fresh database before migration `0028` is even reached.
   - *The Fix*: (a) Fix `0019_ledger_hash_chain.up.sql` in-place (for fresh DBs) AND add `0028_fix_hash_chain_and_views.up.sql` + non-empty `.down.sql` (for existing DBs), using PostgreSQL's built-in `encode(sha256(convert_to(v_payload, 'UTF8')), 'hex')` (zero C-extension dependency). (b) In `PGlitePoolAdapter`, implement `.query()`, `.connect()` (serializing transactions via an async mutex lock released on `client.release()`), `.on()`, and `.end()`, route unparameterized multi-statement strings (`!params?.length && sql.includes(';')`) to `pglite.exec(sql)`, and map `pg_advisory_lock` / `pg_advisory_unlock` safely.
2. **Trap 2 — The `DEMO-COMPANY` Non-UUID Crash When Unifying Shells**:
   - *The Flaw*: In `AuthContext.tsx:28`, `DEMO_MODE` hardcodes `activeCompanyId = 'DEMO-COMPANY'` with no backend session cookie. Simply rendering `<ProductionShell />` in `DEMO_MODE` causes every backend endpoint (`/api/v1/companies/DEMO-COMPANY/...`) to fail with `400 INVALID_UUID` or `401 UNAUTHENTICATED`.
   - *The Fix*: Add a backend `POST /api/v1/auth/sandbox-login` endpoint that signs into the bootstrapped real-UUID Sandbox Company (`Fintuity Sandbox Ltd.`, seeded during startup) with a real session cookie and CSRF token, and wire a 1-click **"Enter Live Sandbox Workspace"** button on `LoginPage.tsx`.
3. **Trap 3 — The 60 KB Gzip Per-Chunk Hard Ceiling (`scripts/check-bundle-budget.mjs`)**:
   - *The Flaw*: `check-bundle-budget.mjs` fails the build if `ProductionShell-*.js` exceeds **25 KB gzip** or if **any** lazy page chunk exceeds **60 KB gzip**. Monoliths like `ReportsPage.tsx` (3,567 lines) and `TreasuryPage.tsx` (2,100 lines) will breach 60 KB gzip if new code is added inline.
   - *The Fix*: Decompose large pages into `React.lazy()` sub-chunks (`FinancialStatementsPanel`, `VatMushakReportsPanel`, `CorporateTaxItaPanel`, `XeroReconcileFeedPanel`, `InlineReceiptDrawer`, `InlineSupplierPaymentDrawer`) so every compiled chunk stays between **10 KB and 35 KB gzip**.
4. **Trap 4 — Hash-Pinned Content Security Policy (`scripts/check-built-security.mjs`)**:
   - *The Flaw*: `check-built-security.mjs` verifies that `dist/index.html` pins inline script SHA-256 hashes and contains zero external font or script URLs.
   - *The Fix*: Lock `index.html` and `src/security/csp.ts` as **FORBIDDEN FILES** across all worker waves.
5. **Trap 5 — Preserving `scripts/smoke-render.ts`, `scripts/gate.ts` & Unit/Smoke Test Invariants**:
   - *The Flaw*: `smoke-render.ts` runs SSR `renderToString(<App initialView="cockpit" />)` and checks for legacy strings, while existing Vitest unit/smoke suites assert strict invariants: `server/tests/unit/emailAndExport.test.ts` invokes `generateNineTabAuditPackBuffer` without `db` and checks statutory worksheet labels; `server/tests/unit/migrations.test.ts` requires a non-empty `.down.sql` for every `.up.sql`; `tests/reports-render-smoke.test.ts` asserts `'Reports, VAT registers and financial statements'` and `'Management accounts — unaudited'`; `tests/banking-render-smoke.test.ts` imports and SSR-renders `BankingPage` and its 5 panel exports; and `tests/design-system-purity.test.ts` forbids `lv-*` tokens and `LedgerVault` strings in `src/`.
   - *The Fix*: Keep `src/core/*` intact for `npm run selfcheck` and allow `ErpShell` to render `DemoShell` only when an explicit SSR `initialView` test prop is injected while 100% of browser `/app` routes load `ProductionShell`; preserve every required test export, SSR title/badge, `0.00` structural skeleton row, and `.down.sql` pair across all waves.
6. **Trap 6 — Context-Window Degradation on >1,500-Line Files in Gemini 4 Hydrogen**:
   - *The Flaw*: Reading a 3,500-line file (`purchaseService.ts` or `ReportsPage.tsx`) consumes ~35k tokens of input context and causes edit drift if multiple sections are modified at once.
   - *The Fix*: Every `/swarm` prompt specifies **exact line ranges (`StartLine..EndLine`)** for `view_file` (never reading more than 180 lines at a time) and uses the **Extract-Then-Wire** pattern for UI refactoring.

---

### 1.2 Competitive Positioning: How Fintuity Beats Zoho Books, Xero, and Odoo

```
┌───────────────────────────┬──────────────────────┬──────────────────────┬──────────────────────┬──────────────────────────────────────────┐
│ Capability                │ Xero                 │ Zoho Books           │ Odoo Enterprise      │ Fintuity ERP (Target Architecture)       │
├───────────────────────────┼──────────────────────┼──────────────────────┼──────────────────────┼──────────────────────────────────────────┤
│ Daily Entry Speed         │ Fast, clean forms    │ Master-Detail split  │ Heavy multi-tab      │ Zoho Master-Detail + Xero Clean Forms    │
│ Bank & MFS Reconciliation │ Best-in-class 2-col  │ Basic match list     │ Complex multi-click  │ Xero 2-Col Feed + bKash/Nagad MDR Studio │
│ Connected O2C / P2P Depth │ Weak (No GRN/3-Way)  │ Partial PO->Bill     │ Best-in-class Ribbon │ Odoo Smart Buttons + Enforced 3-Way Match│
│ Import BoE Landed Cost    │ Manual journal       │ Basic landed cost    │ Add-on module        │ Native Custom House BoE CD/RD/SD/AT/AIT  │
│ Bangladesh NBR & ITA 2023 │ None                 │ None (India GST only)│ Expensive custom dev │ Native Mushak 6.1–9.1, PSR +50%, s.30    │
└───────────────────────────┴──────────────────────┴──────────────────────┴──────────────────────┴──────────────────────────────────────────┘
```

---

## 2. User Experience & Visual Design

### 2.1 Human-Crafted Design System (Quiet Ledger — 6.1 Terra Edition · Zero AI Slop)
- **Aesthetic Posture**: **Quiet Ledger — 6.1 Terra Edition** (`DESIGN.md` & `src/index.css`)—combining Zoho Books' master-detail efficiency, Xero's uncluttered forms, and warm-sage architectural restraint with crisp `1px` hairlines.
- **Color Tokens (`ql-*` Semantic Classes Only)**:
  - **Canvas & Surfaces**: Use `bg-ql-paper` (`--ql-paper` Warm Sage Paper), `bg-ql-surface` (`--ql-surface` Primary Work Surface), `bg-ql-surface-muted` (`--ql-surface-muted` Collapsible Accounting Drawer / Table Headers), `border-ql-border` / `border-ql-border-strong`, and shared primitives (`ql-card`, `ql-btn`, `ql-badge`).
  - **Typography & Ink**: Use `text-ql-ink` (Primary Ink), `text-ql-ink-muted` (Secondary Label), and `text-ql-ink-subtle` (Metadata). Never introduce legacy `lv-*` classes or `LedgerVault` strings (`tests/design-system-purity.test.ts`).
  - **Semantic Accents**: Use `ql-brand` (`--ql-brand`), `ql-accent` (`--ql-accent`), and existing Quiet Ledger semantic status badges for Posted/Matched, Draft/Pending, and Variance/Disallowance.
- **Typographic & Numeric Discipline (Zero Monospace Rule)**:
  - `Inter` / `Plus Jakarta Sans` for UI controls; `Noto Sans Bengali` for `bn-BD` statutory terms; enforce tabular lining numerals via `.ql-num` and `.ql-money` (`tabular-nums lining-nums`) on all monetary values, quantities, tax rates, BIN/TINs, and dates—never typewriter/coding monospace fonts (`DESIGN.md`).
- **Strict Anti-Slop Copy & Layout Rules**:
  - **BANNED COMPONENTS**: `GuidedBannerCard`, `BalanceBeamSvg` (replaced with a compact 1-line balanced status badge preserving props), `EXPERIENCE_LENSES` top-bar switcher (`Guided | Accountant | CFO & CFA`), `SALES_TAX_SCENARIOS` / `PURCHASE_TAX_SCENARIOS` 9-button pill grids, range-slider toys (`simRawBdt`, `simGrossBdt`), and footer textbook essays.
  - **Microcopy Rule**: No subtitle, empty state, or tooltip may exceed **14 words**. Never explain basic accounting concepts in the UI; let field labels, status badges, and inline validation speak for themselves.

---

### 2.2 The 4 Signature UX Patterns Across All Modules

1. **Pattern 1 — Zoho-Style Master-Detail Split View (`List + Live Preview Pane`)**:
   - On `Sales`, `Purchases`, `Ledger`, and `Payroll`, selecting any row in the list transitions smoothly into a **Master-Detail Split View**:
     - **Left Rail (`320px` fixed width)**: Compact scrollable list of documents showing `Doc #`, `Party Name`, `Amount`, and `Status Badge` so the user can step through 20 invoices or bills with the `↑`/`↓` arrow keys.
     - **Right Work Pane (`calc(100% - 320px)`)**: Full `ConnectedDocumentHeader` (Status Stepper + Smart Buttons + Primary Action CTA), formatted document/Mushak preview, and collapsible GL journal lines.
2. **Pattern 2 — Xero-Style Clean Commercial Form + Collapsible Statutory/GL Drawer**:
   - Creating or editing an Invoice, Bill, or PO presents only the essential commercial fields above the fold (`Party` with Zoho-style `+ Quick New Party` action, `Issue/Due Date`, `Reference`, and the keyboard-driven line-item table).
   - Tax rates (`VAT %`, `SD %`, `VDS %`, `TDS %`, `PSR +50% Penalty`) derive automatically from the **Party Tax Profile + Item HS Code**.
   - Directly below the line table sits a 1-line **Statutory Compliance & GL Bar** (`VAT 15%: BDT 15,000 · BIN & PSR Verified ✓ · Double-Entry Balanced [View GL & Mushak Mapping ▾]`). Clicking expands the drawer for accountants without cluttering the screen for operators.
3. **Pattern 3 — Odoo-Style Connected Header + Inline Slide-Over Action Drawers**:
   - Every saved document header shows clickable **Smart Buttons** (`[ 1 PO ]`, `[ 1 GRN ]`, `[ 3-Way Match: OK ]`, `[ 1 Payment ]`, `[ 4 GL Lines ]`) and **1 Primary Action Button** for the current state (`[ Approve ]` $\rightarrow$ `[ Post Mushak 6.3 ]` $\rightarrow$ `[ Record Payment ]`).
   - Clicking `[ Record Payment ]` opens `InlineReceiptDrawer` or `InlineSupplierPaymentDrawer` right over the detail pane—pre-filled with the exact residual balance, default bank account, and statutory withholding—updating the document to `PAID` in place.
4. **Pattern 4 — Xero-Grade 2-Column Split-Screen Bank & MFS Reconciliation**:
   - `Banking -> Reconcile Feed` renders imported Bank / bKash / Nagad statement lines on the **Left** and auto-scored ledger/invoice/bill matches on the **Right** (`Match` | `Create` | `Transfer`), with a center `[ OK ]` button for 1-click reconciliation.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Dual PostgreSQL Engine (`pg.Pool` in Production + `@electric-sql/pglite` in Preview/Local)**:
  - *Chosen Approach*: Wrap `createPool` in `server/src/db/pool.ts` so if `DATABASE_URL` is provided and reachable, it uses native `pg.Pool`; if unreachable or unset, it initializes a singleton `PGlite` instance with `pgcrypto` enabled, runs `migrateUp`, and seeds the default Admin & Sandbox Company (`admin@fintuity.local` / `SuperSecure#2026!`).
  - *Why*: Guarantees `npm run dev` boots 100% of the time in cloud preview containers and developer machines without Docker, while executing real PostgreSQL triggers, views, and `BIGINT` poisha queries.
- **Decision 2 — Fixing `0019` In-Place AND Adding `0028` Compensating Migration**:
  - *Chosen Approach*: Fix `NEW.total_debit_poisha` in `0019_ledger_hash_chain.up.sql` (so fresh DBs migrate cleanly from `0001` to `0030`) AND add `0028_fix_hash_chain_and_views.up.sql` (so existing production DBs that already recorded `0019` get the fixed trigger and updated `purchase_ap_open_items` view), while updating `verifyAppliedSet` in `runner.ts` to log a warning rather than hard-crashing if `0019`'s checksum was updated.
  - *Why*: Prevents fresh database boots from failing at step 19 while keeping forward migration guarantees for existing deployments.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### 4.1 System & Component Architecture

```
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│                   UNIFIED DEV & PREVIEW SERVER (Port 3000 -> 3001 Proxy)                │
│  ┌───────────────────────────────────────────────────────────────────────────────────┐  │
│  │ AppTopBar: [+ Invoice] [+ Bill] [Reconcile] [Cmd+K] [Branch & Period Selector]    │  │
│  └───────────────────────────────────────────────────────────────────────────────────┘  │
│  ┌──────────────┐  ┌──────────────────────┬──────────────────────────────────────────┐  │
│  │ AppSidebar   │  │ Master List (320px)  │ Connected Detail / Work Pane (70% Width) │  │
│  │              │  │ • Zoho Compact List  │ • ConnectedDocumentHeader + SmartButtons │  │
│  │ • Dashboard  │  │ • Keyboard ↑/↓ Nav   │ • Xero-Clean Commercial Line Grid        │  │
│  │ • Sales O2C  │  │ • Instant Filter     │ • CollapsibleStatutoryGlDrawer           │  │
│  │ • Purch P2P  │  │                      │ • InlineSlideOverDrawer (Pay / Receive)  │  │
│  │ • Banking    │  ├──────────────────────┴──────────────────────────────────────────┤  │
│  │ • Treasury   │  │ Banking Reconcile Feed: [Left: Statement Line] -> [OK] -> [Match]│  │
│  │ • Inventory  │  └─────────────────────────────────────────────────────────────────┘  │
│  │ • Payroll    │                                                                       │
│  │ • Reports    │                                                                       │
│  └──────────────┘                                                                       │
└────────────────────────────────────────────┬────────────────────────────────────────────┘
                                             │ /api/v1/*
                                             ▼
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│                     FASTIFY 5 BACKEND (@ledgervault/server · Port 3001)                 │
│  ┌────────────────────────┬────────────────────────┬─────────────────────────────────┐  │
│  │ Commercial Engines     │ Banking & Treasury     │ Statutory & Reporting Engine    │  │
│  │ • salesService (O2C)   │ • matchingService      │ • registers (Mushak 6.1..9.1)   │  │
│  │ • receivablesService   │ • transfer / fee / pdc │ • withholdingService (s.177)    │  │
│  │ • purchaseService (P2P)│ • pettyCashService     │ • statements (TB / PL / BS / CF)│  │
│  │ • supplierAdvanceSvc   │ • mfsWebhookService    │ • export (Truthful 9-Tab Pack)  │  │
│  └───────────┬────────────┴───────────┬────────────┴────────────────┬────────────────┘  │
│              └────────────────────────┼─────────────────────────────┘                   │
│                                       ▼                                                 │
│  ┌───────────────────────────────────────────────────────────────────────────────────┐  │
│  │ ledgerService.ts: formatPoishaAsBdt (1x Exact) + SHA-256 Hash-Chain Verification  │  │
│  └────────────────────────────────────┬──────────────────────────────────────────────┘  │
└───────────────────────────────────────┼─────────────────────────────────────────────────┘
                                        ▼
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│       POSTGRESQL ENGINE (External pg.Pool OR Embedded @electric-sql/pglite + pgcrypto)  │
│       Migrations 0001..0030 · Fixed Hash Trigger · Updated purchase_ap_open_items View  │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 5. Dual-Horizon Master Roadmap (7-Day Production Blitz & 24-Month Plan)

### 5.1 Horizon 1 — The 7-Day Production Blitz (High-Certainty Engineering Schedule)

| Day | Wave | Concrete Engineering Deliverables | Deterministic Gate |
| :--- | :---: | :--- | :--- |
| **Day 1** | **Wave 1 (Part A)** | **Live Full-Stack Boot + PGlite Fallback + DB Trigger Rescue**: Add `@electric-sql/pglite` adapter in `pool.ts`, fix `0019` + add `0028` migration (`compute_journal_entry_hash` & `purchase_ap_open_items`), add `/api/v1/auth/sandbox-login`, and wire unified `npm run dev` startup (`allowedHosts: true` + API + Vite). | `npm run dev` boots API + UI on Port 3000; `migrateUp` applies all 28 migrations cleanly; posting a journal succeeds with a valid SHA-256 `entry_hash`. |
| **Day 2** | **Wave 1 (Part B)** | **100× Poisha Boundary Fix, Payroll RBAC & Honest Export Rescue**: Fix all 6 `100×` poisha-as-BDT services (`UHR-03`), `verifyJournalHashChain` (`UHR-02`), `getVatReturnDraft` (`UHR-04`), `'CLOSING'` constant (`UHR-05`), MFS actor UUID (`UHR-08`), Payroll RBAC/Maker-Checker/Disbursement GL (`UHR-09`), Tax Policy mapping (`UHR-10`), and purge all fake numbers/TIN from `export.ts` (`UHR-06`) & `withholdingService.ts` (`UHR-07`). | `npm run typecheck && npm run lint && npm run check:secrets`; unit tests verify `10,000.00 BDT` posts as `1,000,000` poisha (`1×`) across all services. |
| **Day 3** | **Wave 2** | **Anti-Slop Purge, Shared Zoho × Xero × Odoo Primitives & Sandbox Login**: Remove `EXPERIENCE_LENSES` toggle, `GuidedBannerCard`, and `BalanceBeamSvg` illustration. Create `ConnectedDocumentHeader` (Status Stepper + Smart Buttons + `CollapsibleStatutoryGlDrawer` + `InlineSlideOverDrawer`) using `ql-*` Terra tokens. Add 1-click **"Enter Live Sandbox Workspace"** on `LoginPage.tsx` and de-clutter `DashboardPage.tsx`. | `npm run typecheck && npm run lint && npm test`; zero lecture banners remain; Dashboard shows 4 real KPIs + Xero bank reconciliation cards. |
| **Day 4** | **Wave 3** | **Connected O2C (Sales) & P2P (Purchases + Enforced 3-Way Match)**: Enforce backend 3-Way Match & scoped GRN updates (`UHR-13`), fix advance TDS & withholding accounts (`UHR-14`, `UHR-19`). Upgrade `SalesPage` and `PurchasesPage` with **Zoho Master-Detail Split View**, **Xero-Clean Forms + Collapsible Statutory/GL Drawer**, and **Inline Receipt/Payment Drawers** (removing `SALES_TAX_SCENARIOS` / `PURCHASE_TAX_SCENARIOS` pill grids while keeping shared `bdTaxScenarios.ts` helpers). | End-to-end Quote $\rightarrow$ Invoice $\rightarrow$ Inline Receipt and PO $\rightarrow$ GRN $\rightarrow$ 3-Way Matched Bill $\rightarrow$ Inline Payment pass with zero tab-jumping. |
| **Day 5** | **Wave 4** | **Xero 2-Column Bank Reconciliation, MFS Studio & Treasury A-Challan**: Consolidate `BankingPage` from 9 tabs into 4 workspaces featuring `XeroReconcileFeedPanel` (Left = Statement Line, Center = `[ OK ]`, Right = `Match \| Create \| Transfer`). Streamline `TreasuryPage` into a 3-step `Pending VDS/TDS -> A-Challan Deposit -> Mushak 6.6 Vault` pipeline. | Reconcile bank & bKash lines in 1 click; deposit VDS/TDS via A-Challan and issue Mushak 6.6 PDF. |
| **Day 6** | **Wave 5** | **Decomposing `ReportsPage.tsx` (Lazy Chunks <60KB), Mushak 4.3 & Payroll UI**: Split 3,625-line `ReportsPage.tsx` into lazy-loaded panels (`FinancialStatementsPanel`, `VatMushakReportsPanel`, `CorporateTaxItaPanel`), replace hardcoded `'125000'` s.30 strings with live SQL (`GET /reports/ita-section30-audit`), post Note 27 wastage VAT clawback (`UHR-18`), and remove toy sliders from `Mushak43Page` & `PayrollPage`. | Every report figure ties 100% to PostgreSQL; every compiled JS chunk is $\le 60$ KB gzip (`npm run check:bundle`). |
| **Day 7** | **Wave 6** | **Composite Indexing, Auth Hardening & Full Release Certification**: Apply `0030_performance_indexes.up.sql` (+ `.down.sql`), fix `trustProxy` & session/invitation edge cases (`UHR-21`, `UHR-22`), and run the full 8-step release certification gate. | `check:secrets`, `typecheck`, `lint`, `test`, `build`, `check:bundle`, `check:built-security`, and `selfcheck` pass 100%. |

---

### 5.2 Horizon 2 — The 24-Month Market-Leader Roadmap (Beating Zoho, Xero & Odoo)

- **Q1 (Months 1–3) — Zoho-Killer SME Velocity & Live BD Fintech Ecosystem**:
  - Client & Vendor Self-Service Portal Links (view Mushak 6.3 invoice online, upload Mushak 6.6 certificate, pay via bKash/Nagad/SSLCommerz link), Automated WhatsApp/Email Payment Reminders, Xero-style User-Defined Bank Rules, and OCR Mushak 6.3 / Import BoE PDF Bill Capture.
- **Q2 (Months 4–6) — Odoo-Grade Multi-Warehouse, FEFO Batch/Expiry & Landed Cost V2**:
  - Multi-warehouse bin/rack routing (`Pick -> Pack -> Ship`), FEFO Batch/Lot/Serial/Expiry tracking for Pharma/FMCG, and post-arrival Landed Cost V2 allocation across Import BoE stock layers.
- **Q3 (Months 7–9) — Industrial MRP II, Subcontracting (Mushak 6.4) & RMG Back-to-Back LC**:
  - Multi-level BOMs, shop-floor work center routing, Mushak 6.4 subcontracting registers, and RMG Export LC / Back-to-Back Import LC / Bonded Warehouse (`UD`) tracking.
- **Q4 (Months 10–12) — CA Practice Edition & Multi-Company Group Consolidation**:
  - Single-login partner portal for Chartered Accountant & Tax firms managing 50–500 SME clients, automated inter-company eliminations, and NGO/Donor & Real Estate project accounting.
- **Q5–Q8 (Months 13–24) — Offline Retail POS (EFD), B2B Dealer Portal, Field Force App & Regional Tax Packs**:
  - Offline-first POS with NBR EFD/SDC fiscal printer sync, B2B distributor ordering portal, GPS van-sales mobile app, full HRMS, and GCC/ASEAN tax packs (UAE, KSA, Malaysia, Singapore).

---

## 6. Antigravity (`/swarm` + Orchestrator Argon + Gemini 4 Hydrogen) Context-Engineered Execution Plan & Prompts

### 6.1 Gemini 4 Hydrogen Engineering Rules (Enforced in Every Worker Prompt)
1. **Windowed File Reads (`120–180` Lines Max)**: Workers must NEVER read an entire >1,000-line file (`ReportsPage.tsx`, `purchaseService.ts`, `salesService.ts`, `ledgerService.ts`, `export.ts`) in one call. Every prompt provides the **exact line numbers** to inspect via `view_file` (`StartLine` / `EndLine`).
2. **Extract-Then-Wire Pattern for UI Refactoring**: To keep context small and satisfy `scripts/check-bundle-budget.mjs` ($\le 60$ KB gzip per chunk), workers create new focused components (`<350` lines) in separate files and lazy-load them via `React.lazy()`.
3. **Zero AI Slop Contract**: Workers are strictly forbidden from outputting multi-sentence explanatory banners, fake placeholder data, or decorative SVGs.

---

### 6.2 Copy-Pasteable Wave Prompts for Antigravity

#### WAVE 1 PROMPT: Live PGlite/Full-Stack Boot, P0 Hash Trigger, 100× Poisha Fix & Honest Exports

```markdown
@orchestrator-argon
You are Orchestrator Argon (`models/gemini-4-argon`) leading Wave 1 of the Fintuity ERP Production Rescue.
Read `FINTUITY_ULTIMATE_HYPER_REVIEW.md` (Sections 1, 6, 7, 9, and 20) as your ground truth.

### WAVE 1 OBJECTIVE
1. Make `npm run dev` boot the full-stack application on Port 3000 (Vite with `allowedHosts: true` proxying `/api` to Fastify on `127.0.0.1:3001`, backed by an automatic `@electric-sql/pglite` fallback when `DATABASE_URL` is unreachable, with all migrations applied and a real UUID Sandbox Company seeded).
2. Fix all P0 & P1 Backend, SQL Trigger (`UHR-01`), 100× Poisha Boundary (`UHR-03`), RBAC (`UHR-09`), and Export Fabrication (`UHR-06`, `UHR-07`) defects.

### STEP 1: ORCHESTRATOR PRE-STEP (RUN SEQUENTIALLY BEFORE SWARM)
1. Install `@electric-sql/pglite` (`install_applet_package`).
2. Update `server/migrations/0019_ledger_hash_chain.up.sql` (lines 9–43) AND create `server/migrations/0028_fix_hash_chain_and_views.up.sql` + non-empty `server/migrations/0028_fix_hash_chain_and_views.down.sql` (`server/tests/unit/migrations.test.ts` requires a matching non-empty `.down.sql` for every `.up.sql`):
   - In `compute_journal_entry_hash()`, declare `v_total_debit bigint; v_total_credit bigint;`, query `SELECT COALESCE(SUM(debit_poisha), 0), COALESCE(SUM(credit_poisha), 0) INTO v_total_debit, v_total_credit FROM journal_lines WHERE company_id = NEW.company_id AND journal_id = NEW.id;`, and use `encode(sha256(convert_to(v_payload, 'UTF8')), 'hex')` so it works natively in both PostgreSQL 16 and PGlite without failing on non-existent `NEW.total_debit_poisha`.
   - In `server/src/migrations/runner.ts` (`verifyAppliedSet`, lines 153–170), if `row.id === '0019_ledger_hash_chain'` and `file.checksum !== row.checksum`, allow it to proceed so existing databases smoothly apply `0028` while fresh databases apply the fixed `0019`.
   - In `0028_fix_hash_chain_and_views.up.sql`, also recreate view `purchase_ap_open_items` (`0007_purchases_payables.up.sql:492-512`) so it filters `d.doc_type IN ('PURCHASE_BILL', 'EXPENSE_VOUCHER', 'IMPORT_BOE')` and subtracts both `purchase_payment_allocations` AND `supplier_advance_allocations` (`UHR-14`).
3. Update `server/src/db/pool.ts` and `server/src/index.ts`:
   - If `DATABASE_URL` is unset or TCP connection fails in development/preview, initialize an in-process `PGlite` instance (loading `pgcrypto` from `@electric-sql/pglite/contrib/pgcrypto`) wrapped in a `PGlitePoolAdapter` implementing `.query()`, `.connect()`, `.on()`, and `.end()`. In `.connect()`, serialize transactions using an async mutex queue released on `client.release()` so concurrent `withTransaction` (`server/src/db/transaction.ts`) calls never collide on `BEGIN`; route unparameterized multi-statement queries (`!values?.length && text.includes(';')`) to `pglite.exec(text)` and parameterized queries to `pglite.query(text, values)`.
   - On server startup in development/preview, automatically run `migrateUp` and bootstrap the default admin/sandbox company (`admin@fintuity.local` / `SuperSecure#2026!`) if `users` is empty, and add `POST /api/v1/auth/sandbox-login` in `server/src/routes/auth.ts` (enabled in non-production or when `ALLOW_SANDBOX_DEMO=true`) that logs into `admin@fintuity.local` with a real session cookie and CSRF token.
4. Update `vite.config.ts` (`server.allowedHosts = true`) and `package.json` (`"dev"`) so `npm run dev` starts the Fastify backend on `127.0.0.1:3001` and Vite on `0.0.0.0:3000` in one command.

### STEP 2: LAUNCH `/swarm` WITH 4 PARALLEL GEMINI 4 HYDROGEN WORKERS

/swarm
[Worker 1A — Ledger Hash Verifier, Fiscal Close & Tax Policy Governance (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `server/src/ledger/ledgerService.ts`, `server/src/ledger/constants.ts`, `server/src/close/closeService.ts`, `server/src/company/onboardingService.ts`, `server/src/company/taxRateService.ts`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. Read `server/src/ledger/ledgerService.ts` lines `2155..2225`: Fix `UHR-02` in `verifyJournalHashChain` by aggregating `COALESCE(SUM(jl.debit_poisha), 0) AS total_debit_poisha, COALESCE(SUM(jl.credit_poisha), 0) AS total_credit_poisha` from `journal_lines jl`, removing the `if (err.code === '42703') return { valid: true ... }` catch block, and returning `valid: false` if any `POSTED` or `REVERSED` journal has `!row.entry_hash`.
  2. Read `server/src/ledger/constants.ts` lines `1..40`: Fix `UHR-05` by adding `'CLOSING'`, `'CLOSE'`, and `'WPPF'` to `JOURNAL_SOURCE_MODULES`.
  3. Read `server/src/close/closeService.ts` lines `390..430` and `1270..1370`:
     - Fix `UHR-11` (`:411-413`): Include both `VAT_OUTPUT_GL_PROOF` (when `outputActivity`) and `VAT_INPUT_GL_PROOF` (when `inputActivity`).
     - Fix `UHR-12` (`:1272-1345`): In `postWppfAccrual`, use pure `BigInt` math (`(netProfitPoisha * 500n) / 10000n`) and ensure WPPF Expense debits account `6050` or `6010` (auto-creating `6050 WPPF Expense` if absent), never `wppfPayableId` (`2150`).
  4. Read `server/src/company/onboardingService.ts` lines `250..330` and `server/src/company/taxRateService.ts` lines `260..385`: Fix `UHR-10` by mapping `reverseChargePayableAccountId` to `2125` or `vatOutputAccountId` (`2120`, never `2150` WPPF Payable), and attribute/handle statutory tax policy sign-off honestly (recording authenticated actor identity or leaving `PENDING_APPROVAL` / `DRAFT` until explicitly confirmed, never hardcoded synthetic reviewer names).

[Worker 1B — 100× Poisha-to-BDT Banking Fix & MFS Webhook Hardening (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `server/src/banking/transferService.ts`, `server/src/banking/feeService.ts`, `server/src/banking/matchingService.ts`, `server/src/banking/pettyCashService.ts`, `server/src/banking/pdcService.ts`, `server/src/banking/mfsWebhookService.ts`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. Fix `UHR-03` (`R3-01` 100× inflation) by importing `formatPoishaAsBdt` from `../company/money.ts` and replacing every raw poisha `.toString()` passed into `debit` or `credit` of `postSystemJournalWithinTransaction` / `createSystemJournalDraftWithinTransaction` with `formatPoishaAsBdt(...)` at these exact locations:
     - `server/src/banking/transferService.ts` lines `200..310`
     - `server/src/banking/feeService.ts` lines `545..630`
     - `server/src/banking/matchingService.ts` lines `1055..1075` and `1160..1225`
     - `server/src/banking/pettyCashService.ts` lines `195..265`, `320..400`, and `485..535`
     - `server/src/banking/pdcService.ts` lines `220..310` and `450..485`
  2. Read `server/src/banking/mfsWebhookService.ts` lines `530..560` and `800..835`: Fix `UHR-08` (`NEW-01` & `R3-05`) so `resolveSystemActor` joins `memberships m ON m.id = cm.membership_id` to select `m.user_id` scoped strictly to `cm.company_id = $1`, and `reconcilePgwBatch` does not self-sign unverified webhooks.

[Worker 1C — Payroll RBAC, Maker-Checker, 100× Fix, COA & Statutory Slabs (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `server/src/routes/payroll.ts`, `server/src/payroll/payrollService.ts`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS:
  1. Read `server/src/routes/payroll.ts` lines `100..335`: Fix `UHR-09` (`N-01`) by adding `requireVerifiedEmail(request)` and explicit `permission` checks to all 10 routes (`VIEW_COMMERCIAL` for GETs; `MANAGE_MASTERS_AND_COA` for employee creation; `CREATE_COMMERCIAL_DRAFT` for creating runs/loans/settlements; `APPROVE_HIGH_VALUE` for `approve`; `POST_TO_GL` for `post` and `disburse`).
  2. Read `server/src/payroll/payrollService.ts` lines `205..240`, `670..745`, and `890..1250`:
     - Replace all raw poisha `.toString()` in `postPayrollRun` (`:1029-1088`) with `formatPoishaAsBdt(...)` (`UHR-03`).
     - In `ensurePayrollAccounts` (`:212-233`), align codes with `defaultCoa.ts` (`6010` Salaries Expense, `2110` Salary Payable, `2130` TDS Payable, `2142` PF Payable, `2155` Gratuity Payable).
     - In `createPayrollRun` (`:682-685, 733`), compute AIT using progressive slabs and count actual `payment_channel === 'CASH'` employees.
     - In `approvePayrollRun` (`:893-907`), enforce `created_by !== userId`.
     - In `postPayrollRun` (`:943-945`), require `currentStatus === 'APPROVED'`.
     - In `disbursePayrollRun` (`:1150-1248`), require a valid `bankAccountId` and post the disbursement journal (`DR 2110 / CR Bank GL Account`) inside `withTransaction`.

[Worker 1D — Reports, Registers, Drill-Down & 9-Tab Export Fabrication Purge (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `server/src/reports/registers.ts`, `server/src/reports/export.ts`, `server/src/reports/withholdingService.ts`, `server/src/reports/statements.ts`, `server/src/routes/reports.ts`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. Read `server/src/reports/registers.ts` lines `560..600` and `1510..1560`: Fix `UHR-04` (`R3-10`) by changing `SUM(tax_amount_poisha)` to `SUM(amount_poisha)`, `issue_date` to `certificate_date`, `direction = 'CUSTOMER_66'` to `direction = 'RECEIVED'`, and `status = 'RECEIVED'` to `status = 'RECORDED'`. Wrap `createMushak65Transfer` (`:1518-1550`) in a single transaction (`UHR-16`).
  2. Read `server/src/reports/export.ts` lines `870..1030` and `1440..1780`: Fix `UHR-06` (`F-01`) by querying real `companies.tin` (defaulting to `'UNCONFIGURED'` when absent, never `'130958472638'`), never swallowing SQL errors when `db` is provided, replacing all multi-crore synthetic fallback rows across Tabs 1–9 with honest `0.00` structural skeleton/subtotal rows that preserve the exact worksheet section labels asserted by `server/tests/unit/emailAndExport.test.ts` (so unit tests running without `db` continue passing with zero fabricated numbers), calling real `verifyJournalHashChain`, and scoping Tab 9 `journal_lines` to the fiscal year's `fromDate..toDate` range.
  3. Read `server/src/reports/withholdingService.ts` lines `240..510`, `720..750`, and `1030..1175`: Fix `UHR-07` (`NEW-02`) by selecting real `j.entry_hash, j.prev_hash` in `getStatementDrillDown`; wrap `generateSection177Return` in `withTransaction`; and in `submitSection177Return`, require `current.status === 'VERIFIED'` and preserve `verified_by`.
  4. Read `server/src/reports/statements.ts` lines `945..1060`: Fix `UHR-17` by not swallowing `getProfitAndLossReport` errors.
  5. Read `server/src/routes/reports.ts` lines `510..690`: Add `parseInput`, `assertExportable`, and `writeAuditEvent` to `/reports/audit-pack-9tab.xlsx`; require `POST_TO_GL` + `requireVerifiedEmail` on Section 177 and `POST /mushak-6-5`; and add `GET /companies/:companyId/reports/ita-section30-audit` returning live database totals for `cashOver50kPoisha`, `unverifiedPsrExpensePoisha`, `unverifiedVdsExpensePoisha`, and `excessPerquisitesPoisha`.

### STEP 3: ORCHESTRATOR VERIFICATION GATE
Run `npm run typecheck && npm run lint && npm run check:secrets`.
```

---

#### WAVE 2 PROMPT: Anti-Slop Purge, Zoho × Xero × Odoo Shared Primitives & Sandbox Auth

```markdown
@orchestrator-argon
You are Orchestrator Argon (`models/gemini-4-argon`) leading Wave 2: **Anti-Slop Purge, Zoho × Xero × Odoo Shared Primitives & 1-Click Live Sandbox Auth**.

### STEP 1: LAUNCH `/swarm` WITH 3 PARALLEL GEMINI 4 HYDROGEN WORKERS

/swarm
[Worker 2A — Shell, TopBar Anti-Slop & 1-Click Live Sandbox Login (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `src/shell/AppTopBar.tsx`, `src/preferences/AppPreferences.tsx`, `src/core/storage/preferences.ts`, `src/auth/api.ts`, `src/auth/AuthContext.tsx`, `src/pages/auth/LoginPage.tsx`
- FORBIDDEN FILES: `index.html`, `src/security/csp.ts`, `src/ErpShell.tsx`, and all other files.
- WORK INSTRUCTIONS:
  1. In `src/shell/AppTopBar.tsx` (lines `28..48`, `245..275`, `402..430`): Remove the 3-button `EXPERIENCE_LENSES` switcher (`Guided` | `Accountant` | `CFO & CFA`) and its sublabel. Replace with a clean **Quick-Create & Command Strip** (`+ Invoice`, `+ Bill`, `Reconcile Bank`, `Cmd+K`) styled with `ql-*` Terra tokens.
  2. In `src/preferences/AppPreferences.tsx` and `src/core/storage/preferences.ts`: Default `experienceMode` cleanly to `'accountant'` while preserving the `ExperienceMode` type export for backward compatibility.
  3. In `src/auth/api.ts`, `src/auth/AuthContext.tsx`, and `src/pages/auth/LoginPage.tsx`: Add `sandboxLogin()` calling `POST /api/v1/auth/sandbox-login` and render a prominent **"Enter Live Sandbox Workspace"** button on `LoginPage.tsx` so users can launch directly into `ProductionShell` with a real UUID company and session cookie in 1 click. (Keep `src/ErpShell.tsx` untouched so `scripts/smoke-render.ts` SSR tests continue passing!)

[Worker 2B — Zoho × Xero × Odoo Connected Document Primitives (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `src/components/ui/ConnectedDocumentHeader.tsx` (CREATE), `src/components/ui/WorkstationVisuals.tsx`, `src/components/ui/GuidedBannerCard.tsx`, `src/components/ui/PageHeader.tsx`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS:
  1. Create `src/components/ui/ConnectedDocumentHeader.tsx` (<320 lines, styled exclusively with Quiet Ledger `ql-*` Terra tokens and `.ql-num` / `.ql-money` — zero `lv-*` or `LedgerVault` tokens) exporting:
     - `ConnectedDocumentHeader`: Displays Breadcrumb, Document Number + Status Badge, **1 Primary Action Button** for the current state, Secondary Action Buttons, `StatusStepperRibbon` (`DRAFT -> APPROVED -> DELIVERED/GRN -> POSTED -> PAID`), and Odoo-style `SmartButtonBar` (`Order`, `Delivery/GRN`, `3-Way Match`, `Mushak PDF`, `Payments`, `GL Lines`).
     - `CollapsibleStatutoryGlDrawer`: A 1-line Xero-style compliance bar (`VAT 15% · BIN & PSR Verified · Balanced Double-Entry Preview [View GL & Mushak Mapping ▾]`) that expands on click to show the double-entry journal lines and Mushak 9.1 Note mapping.
     - `InlineSlideOverDrawer`: A slide-over drawer for inline `Register Payment`, `Receive Goods (GRN)`, and `Quick Create Party / Item`.
     - `MasterDetailSplitLayout`: A Zoho Books-style split container (`320px` compact scrollable master list on the left + `flex-1` connected detail/preview pane on the right when a document is selected).
  2. In `src/components/ui/GuidedBannerCard.tsx`: Replace implementation with `export function GuidedBannerCard() { return null; }`.
  3. In `src/components/ui/WorkstationVisuals.tsx` (lines `333..455`): Replace the `BalanceBeamSvg` scale illustration body with a compact 1-line balanced status badge (`Debits = Credits [Balanced]`), keeping the exported `BalanceBeamSvg` name and `BalanceBeamSvgProps` interface so `JournalComposer.tsx:768`, `InvoiceFormPanel.tsx:1569`, and `PurchaseFormPanel.tsx:1756` remain type-safe.
  4. In `src/components/ui/PageHeader.tsx`: Cap `description` to 1 concise line (<14 words) and render at most 2 badges, preserving status badges rendered by `ReportsPage.tsx` (including `'Management accounts — unaudited'` required by `tests/reports-render-smoke.test.ts`).

[Worker 2C — Dashboard, Setup & Master Data De-Clutter (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `src/pages/dashboard/DashboardPage.tsx`, `src/pages/setup/CompanySetupPage.tsx`, `src/pages/masters/MasterDataPage.tsx`, `src/pages/audit/AuditLogPage.tsx`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. In `src/pages/dashboard/DashboardPage.tsx`: Remove all `isNovice` / `isAccountant` / `isCfo` conditional text blocks and lecture banners. Structure the top fold with: (a) 4 real-time KPI cards (`Cash & MFS Liquidity`, `AR Overdue & Open`, `AP Due & Open`, `Net VAT & VDS/TDS Payable`), (b) Xero-style **Bank & MFS Reconciliation Cards** on the left, and (c) **Receivables vs. Payables Action List** + **Statutory Deadlines** on the right.
  2. In `CompanySetupPage.tsx`, `MasterDataPage.tsx`, and `AuditLogPage.tsx`: Remove lecture banners and footer textbooks.

### STEP 2: ORCHESTRATOR VERIFICATION GATE
Run `npm run typecheck && npm run lint`.
```

---

#### WAVE 3 PROMPT: Zoho × Xero × Odoo Sales (O2C) & Purchases (P2P + 3-Way Match)

```markdown
@orchestrator-argon
You are Orchestrator Argon (`models/gemini-4-argon`) leading Wave 3: **Connected Order-to-Cash (O2C) and Procure-to-Pay (P2P + Enforced 3-Way Match)**.

### STEP 1: ORCHESTRATOR PRE-STEP
Create `server/migrations/0029_o2c_p2p_connected_pipeline.up.sql` and a matching non-empty `server/migrations/0029_o2c_p2p_connected_pipeline.down.sql` adding `parent_document_id UUID` and `fulfillment_status TEXT NOT NULL DEFAULT 'UNFULFILLED'` to `sales_documents`, and `match_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED'` to `purchase_documents`.

### STEP 2: LAUNCH `/swarm` WITH 4 PARALLEL GEMINI 4 HYDROGEN WORKERS

/swarm
[Worker 3A — Sales (O2C) Backend State Machine & Withholding Account Fix (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `server/src/sales/salesService.ts`, `server/src/sales/receivablesService.ts`, `server/src/routes/sales.ts`, `src/sales/api.ts`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. Read `server/src/sales/receivablesService.ts` lines `300..340` and `1955..2015`: Fix `UHR-19` (`F-03`) by removing the arbitrary `ORDER BY code ASC LIMIT 1` fallback in `resolveWithholdingOffsetAccount` and mapping Customer VDS to `1145` / `1140` (never `2130` Supplier TDS or `2120` Output VAT). Fix `UHR-20` (`N-14`) by allocating Customer Advance numbers via `number_sequences`.
  2. Read `server/src/sales/salesService.ts` lines `1700..1765` and `2155..2195`: Block `approveSalesDocument` on `SALES_QUOTATION` / `PROFORMA_INVOICE` (`UHR-20`) and lock the customer row (`FOR UPDATE`) during credit-limit evaluation in `postSalesDocument`.

[Worker 3B — Sales (O2C) Zoho Master-Detail, Xero-Clean Form & Inline Receipt Drawer (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `src/pages/sales/InlineReceiptDrawer.tsx` (CREATE), `src/pages/sales/SalesPage.tsx`, `src/pages/sales/InvoiceFormPanel.tsx`, `src/pages/sales/DocumentDetailPanel.tsx`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (EXTRACT-THEN-WIRE PATTERN):
  1. Create `src/pages/sales/InlineReceiptDrawer.tsx` (<280 lines) using `InlineSlideOverDrawer` to record a customer collection + optional s.89 AIT / Mushak 6.6 VDS directly over an open invoice (`salesApi.createReceipt` + `salesApi.postReceipt`), immediately refreshing the invoice to `PAID`.
  2. Read `src/pages/sales/InvoiceFormPanel.tsx` lines `795..920`: Delete the 9-button `SALES_TAX_SCENARIOS` picker card (`:799-908`) and `BalanceBeamSvg` illustration block. Render `CollapsibleStatutoryGlDrawer` below the commercial line grid so the form stays clean like Xero. (Do NOT delete `src/pages/shared/bdTaxScenarios.ts`, because `ageingBucketLabel` and preview helpers are imported by `AgeingPanel.tsx` and `PayablesPanel.tsx`.)
  3. Read `src/pages/sales/DocumentDetailPanel.tsx` lines `1..250`: Add `ConnectedDocumentHeader` (Status Stepper + `SmartButtonBar` + `[ Record Receipt ]` button opening `InlineReceiptDrawer`).
  4. Read `src/pages/sales/SalesPage.tsx` lines `300..542`: Delete the `Notice` lecture banner and footer textbook (lines `519..537`), reduce the 8 tabs to **4 views** (`Invoices & Mushak 6.3/6.7`, `Quotations & Proformas`, `Receipts & Withholding`, `Customers & Aging`), and wrap the list + `DocumentDetailPanel` in `MasterDetailSplitLayout`.

[Worker 3C — Purchases (P2P), Enforced 3-Way Match & Supplier Advance Backend (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `server/src/purchases/purchaseService.ts`, `server/src/purchases/supplierAdvanceService.ts`, `server/src/routes/purchases.ts`, `src/purchases/api.ts`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. Read `server/src/purchases/purchaseService.ts` lines `2430..2600`, `3125..3150`, and `3355..3440`:
     - Fix `UHR-13` (`N-06`): In `postPurchaseDocument`, when `row.po_id` or `row.grn_id` is linked on a `PURCHASE_BILL`, validate billed quantities and prices against the PO/GRN, reject unapproved variances (`409 THREE_WAY_MATCH_VARIANCE`), and increment `purchase_order_lines.quantity_billed`.
     - Fix `NEW-05` (`:3416-3423`): Scope `UPDATE purchase_order_lines SET quantity_received = quantity_received + $2::numeric WHERE id = $1 AND po_id = $3`.
     - Fix `UHR-20` (`N-15`): Use `allocatePurchaseNumber` instead of `Math.random()` for PO and GRN numbers.
  2. Read `server/src/purchases/supplierAdvanceService.ts` lines `340..410`: Fix `UHR-14` (`NEW-03`) by removing `'2120'` from the TDS Payable lookup (`:385`) and inserting into `purchase_withholding_liabilities` when `tdsPoisha > 0n`.

[Worker 3D — Purchases (P2P) Zoho Master-Detail, Xero-Clean Form & Inline Payment Drawer (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `src/pages/purchases/InlineSupplierPaymentDrawer.tsx` (CREATE), `src/pages/purchases/PurchasesPage.tsx`, `src/pages/purchases/PurchaseFormPanel.tsx`, `src/pages/purchases/PurchaseDetailPanel.tsx`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (EXTRACT-THEN-WIRE PATTERN):
  1. Create `src/pages/purchases/InlineSupplierPaymentDrawer.tsx` (<280 lines) using `InlineSlideOverDrawer` to pay a vendor bill inline—pre-filled with Net Payable, VDS (`Cr 2140`), TDS (`Cr 2130`), and BDT 50k Cash channel lock enforcement.
  2. Read `src/pages/purchases/PurchaseFormPanel.tsx` lines `880..960`: Delete the 9-button `PURCHASE_TAX_SCENARIOS` picker card (`:885-955`) and `BalanceBeamSvg` illustration block, replacing them with `CollapsibleStatutoryGlDrawer`. (Keep `src/pages/shared/bdTaxScenarios.ts` intact for shared `ageingBucketLabel` and preview helpers.)
  3. Read `src/pages/purchases/PurchaseDetailPanel.tsx` lines `1..260`: Render `ConnectedDocumentHeader`, `SmartButtonBar`, a 1-line **3-Way Match Verification Strip**, and `[ Pay Bill ]` opening `InlineSupplierPaymentDrawer`.
  4. Read `src/pages/purchases/PurchasesPage.tsx` lines `220..458`: Delete lecture banners and footer textbooks, organize into **4 views** (`Vendor Bills & Import BoE`, `Purchase Orders & GRNs`, `Payments & Withholding`, `Suppliers & AP Aging`), and use `MasterDetailSplitLayout`.

### STEP 3: ORCHESTRATOR VERIFICATION GATE
Run `npm run typecheck && npm run lint`.
```

---

#### WAVE 4 PROMPT: Xero 2-Column Split-Screen Banking, MFS Studio & Treasury A-Challan

```markdown
@orchestrator-argon
You are Orchestrator Argon (`models/gemini-4-argon`) leading Wave 4: **Xero 2-Column Split-Screen Bank Reconciliation, MFS Settlement Studio & 2-Click Treasury A-Challan Engine**.

### STEP 1: LAUNCH `/swarm` WITH 2 PARALLEL GEMINI 4 HYDROGEN WORKERS

/swarm
[Worker 4A — Xero Split-Screen Banking UI (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `src/pages/banking/XeroReconcileFeedPanel.tsx` (CREATE), `src/pages/banking/BankingPage.tsx`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (EXTRACT-THEN-WIRE PATTERN):
  1. Create `src/pages/banking/XeroReconcileFeedPanel.tsx` (<340 lines, styled with `ql-*` Terra tokens and `.ql-num`): Render each unreconciled bank/MFS statement line as a **2-Column Split Row** (Left Card = Statement Line Date, Narration, Reference, Spent/Received BDT; Center = 1-click `[ OK ]` button when a candidate match is selected; Right Card = inline `Match` | `Create Fee/Expense` | `Transfer` | `Full Workbench` tabs).
  2. Read `src/pages/banking/BankingPage.tsx` lines `1..390`: Consolidate the 9 tabs into **4 workspaces** (`Reconcile Feed` rendering `XeroReconcileFeedPanel`, `Bank, Cash & MFS Accounts`, `MFS Settlement Studio`, and `Cheque & PDC Vault`) and remove all lecture banners. Preserve all exports (`ImportPanel`, `LineWorkbenchPanel`, `ReconciliationPanel`, `FeeRulesPanel`, `TransfersPanel`) and synchronous SSR rendering compatibility in `BankingPage` so `tests/banking-render-smoke.test.ts` continues passing.

[Worker 4B — Treasury A-Challan & Compliance Calendar De-Clutter (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `src/pages/treasury/TreasuryPage.tsx`, `src/pages/compliance/ComplianceCalendarPage.tsx`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. Read `src/pages/treasury/TreasuryPage.tsx` lines `1..220` and `1850..2100`: Remove all lecture banners, `isNovice` prose blocks, and footer essays; streamline navigation into a clean **3-Step Statutory Treasury Pipeline** (`Pending VDS & TDS Queue` $\rightarrow$ `A-Challan Deposits` $\rightarrow$ `Mushak 6.6 & s.123 Certificates`).
  2. Read `src/pages/compliance/ComplianceCalendarPage.tsx` lines `1..180` and `900..1056`: Remove textbook essays and link each deadline card directly to its workflow.

### STEP 2: ORCHESTRATOR VERIFICATION GATE
Run `npm run typecheck && npm run lint`.
```

---

#### WAVE 5 PROMPT: Decomposing `ReportsPage.tsx` (<60KB Chunks), Mushak 4.3 Clawback & Payroll Polish

```markdown
@orchestrator-argon
You are Orchestrator Argon (`models/gemini-4-argon`) leading Wave 5: **Mushak 4.3 Note 27 Clawback, Payroll/Ledger Polish, and Decomposing `ReportsPage.tsx` into Truthful, Lazy-Loaded Suites (<60 KB Gzip per Chunk)**.

### STEP 1: LAUNCH `/swarm` WITH 3 PARALLEL GEMINI 4 HYDROGEN WORKERS

/swarm
[Worker 5A — Inventory & Mushak 4.3 Manufacturing (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `server/src/inventory/mushak43Service.ts`, `src/pages/inventory/InventoryPage.tsx`, `src/pages/inventory/Mushak43Page.tsx`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. Read `server/src/inventory/mushak43Service.ts` lines `950..1060`: Fix `UHR-18` (`N-09`) in `executeProductionBatch` so when `totalVatClawbackPoisha > 0n` (abnormal wastage exceeding 10%), the batch journal posts `DR 5210 Abnormal Wastage / CR 1140 Input VAT` in addition to the WIP/FG lines, and flag >7.5% input cost drift (`F-04`).
  2. Read `src/pages/inventory/Mushak43Page.tsx` lines `100..140` and `550..650`: Delete the toy `"Interactive Mushak 4.3 Input-Output Guide"` range sliders (`simRawBdt`, `simWastagePct`, `simValueAddBdt`) and lecture banners.

[Worker 5B — Payroll, Ledger & Period Close De-Clutter (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `src/pages/payroll/PayrollPage.tsx`, `src/pages/ledger/LedgerPage.tsx`, `src/pages/close/ClosePage.tsx`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. Read `src/pages/payroll/PayrollPage.tsx` lines `95..140` and `440..540`: Delete the toy salary slider (`simGrossBdt = 85000`) and lecture banners; display `StatusStepperRibbon` (`DRAFT -> APPROVED -> POSTED -> DISBURSED`) on Payroll Runs.
  2. Read `src/pages/ledger/LedgerPage.tsx` lines `1..200` and `src/pages/close/ClosePage.tsx` lines `1..200`: Remove lecture banners and `BalanceBeamSvg`.

[Worker 5C — Truthful ITA s.30 Audit Panel & `ReportsPage.tsx` Tab Consolidation (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `src/pages/reports/CorporateTaxItaLiveBanner.tsx` (CREATE), `src/pages/reports/ReportsPage.tsx`, `src/reports/api.ts`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. In `src/reports/api.ts`, add `getItaSection30Audit(companyId, fiscalYearId)` calling `GET /companies/:companyId/reports/ita-section30-audit`.
  2. Create `src/pages/reports/CorporateTaxItaLiveBanner.tsx` (<180 lines) that fetches live disallowance figures from `reportsApi.getItaSection30Audit` and populates the parent state via callback.
  3. Read `src/pages/reports/ReportsPage.tsx` lines `210..260` and `1180..1350`:
     - Replace the hardcoded initial strings `cashOver50kBdt = '125000'`, `excessPerquisitesBdt = '80000'`, `unverifiedVdsExpenseBdt = '95000'` (`:226-230`) with `'0'` and wire `CorporateTaxItaLiveBanner` so the ITA 2023 s.30 & Minimum Tax views auto-populate from real PostgreSQL ledger violations.
     - Group the 22 report tabs cleanly under the 4 Report Pillar suites (`Financial Statements`, `NBR VAT & Mushak Registers`, `Corporate Tax & ITA 2023 Pack`, `Sub-Ledgers & Aging`) and remove lecture banners, while preserving the exact page title `'Reports, VAT registers and financial statements'` and status badge `'Management accounts — unaudited'` on initial SSR render for `tests/reports-render-smoke.test.ts`.

### STEP 2: ORCHESTRATOR VERIFICATION GATE
Run `npm run typecheck && npm run lint`.
```

---

#### WAVE 6 PROMPT: Auth Hardening, Composite Indexes & 8-Gate Production Certification

```markdown
@orchestrator-argon
You are Orchestrator Argon (`models/gemini-4-argon`) leading Wave 6 (Final Release Certification).

### STEP 1: ORCHESTRATOR PRE-STEP
Create `server/migrations/0030_performance_indexes.up.sql` and a matching non-empty `server/migrations/0030_performance_indexes.down.sql` adding composite indexes on `journals(company_id, status, posting_date)`, `journal_lines(company_id, account_id, journal_id)`, `sales_documents(company_id, doc_type, status, issue_date)`, `purchase_documents(company_id, doc_type, status, bill_date)`, and `bank_statement_lines(bank_account_id, status, transaction_date)`.

### STEP 2: LAUNCH `/swarm` WITH 2 PARALLEL GEMINI 4 HYDROGEN WORKERS

/swarm
[Worker 6A — Auth/Session Hardening (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `server/src/app.ts`, `server/src/auth/memberService.ts`, `server/src/auth/invitationService.ts`, `server/src/migrations/runner.ts`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS:
  1. Fix `UHR-21`: Enable `trustProxy: true` in `server/src/app.ts`; scope session revocation in `memberService.ts:68-73` to `AND current_organisation_id = $2`; preserve existing `role_override` on conflict in `invitationService.ts:555-556`.
  2. Fix `UHR-22`: Acquire `withMigrationLock` before dropping schema in `server/src/migrations/runner.ts:293-314`.

[Worker 6B — Monetary Boundary & Selfcheck Verification (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `server/tests/unit/money.test.ts` (CREATE or UPDATE)
- FORBIDDEN FILES: `src/*`, `scripts/smoke-render.ts`
- WORK INSTRUCTIONS:
  1. Add unit assertions verifying `formatPoishaAsBdt(1000000n) === '10000.00'` and `parseBdtToPoisha(formatPoishaAsBdt(1000000n)) === 1000000n` so the 100× poisha-as-BDT bug can never regress.

### STEP 3: FINAL 8-GATE RELEASE CERTIFICATION
Run sequentially and verify 0 errors on all 8 gates:
1. `npm run check:secrets`
2. `npm run typecheck`
3. `npm run lint`
4. `npm test`
5. `npm run build && npm run build:server`
6. `npm run check:bundle` (verifies every JS chunk is within the 60 KB gzip ceiling)
7. `npm run check:built-security` (verifies SHA-256 CSP hashes in `dist/index.html`)
8. `npm run selfcheck && npm run selfcheck:render`
```
