# Fintuity Accounting Suite — World-Class Bangladesh ERP Audit & Subagent Remediation Plan

This plan consolidates our independent technical, accounting, compliance, and UX audit of Fintuity Accounting Suite into a zero-conflict **6-Subagent Execution Architecture** tailored for `Gemini 3.8 Flash` on Antigravity—delivering the easiest accounting experience for Bangladeshi SMEs alongside international-grade (NetSuite / SAP / Xero / Tally) depth and statutory accuracy.

### User Review & Critical Decisions

> [!IMPORTANT]
> **Audit-First & Non-Destructive Execution:** Per Section 11 & 12 of your brief, all 4 required Argon audit deliverables (`Argon_INDEPENDENT_TECHNICAL_AUDIT.md`, `Argon_PRODUCT_AND_UX_AUDIT.md`, `Argon_MASTER_REMEDIATION_ROADMAP.md`, `Argon_EXECUTIVE_VERDICT.md`) plus the 6 fine-tuned Subagent `.md` instruction packs (`Subagent_1..6` and `Argon_SUBAGENT_PROMPTS_AND_EXECUTION_PLAYBOOK.md`) have been generated in the **Artifacts** panel (and mirrored in `/docs/`) without destabilizing your live application source code.

- **Confirmed Decision 1 — 7 Prior Flash Audit Errors Corrected:** Fixed all 7 technical traps from earlier Flash reports (preserving `db === undefined` unit test compatibility in `export.ts`, using `periods(company_id, id)` composite foreign keys, updating `protect_treasury_certificate()` and `sales_receipts_allocated_match` triggers, and seeding `party_opening_items`).
- **Confirmed Decision 2 — Strict 6-Subagent Isolation:** Partitioned database migrations (`0018` to `0025`) and TypeScript modules across 6 non-overlapping subagent tracks so `Gemini 3.8 Flash` subagents can execute simultaneously without git merge conflicts.
- **Confirmed Decision 3 — Dual-Mode UX ("Easiest + Most Powerful"):** Combines plain-language bilingual **Guided Mode** banners for business owners with zero-mouse **Pro Mode** keyboard voucher entry (`Enter`, `Tab`, `Alt+B`) and multi-select bulk actions for senior accountants.

---

### 1. Overview & Core Concept

- **What It Does:** Elevates Fintuity from an 80%-complete foundation into a production-ready, cryptographically sealed Bangladesh ERP with live 9-tab auditor Excel exports, IAS 16 & 3rd Schedule Fixed Assets, decoupled 3-day Mushak 6.6 issuance, Income Tax Act 2023 s.102/s.136/s.89 withholding, 12-part Mushak 9.1 & 16-column 6.1/6.2 registers, PDC cheque clearing, and Imprest Petty Cash controls.
- **Target Audience / Persona:** Bangladeshi SME business owners, CFOs, chief/junior accountants, treasury cashiers, VAT/tax practitioners (ITPs), and external CA auditors.
- **Key Value:** Eliminates the 5 P0 and 4 P1 release blockers while making everyday voucher entry, tax withholding, and month-end closing effortless and error-proof.

---

### 2. User Experience & Visual Design

- **Key User Flows:**
  1. **Guided Mode Onboarding & Daily Work:** Beginners see plain-English and Bangla `.guided-only` explainers at the top of Ledger, Sales, Purchases, Treasury, and Banking workspaces explaining the exact NBR rule and accounting impact before posting.
  2. **Pro Mode High-Speed Voucher Entry:** Power accountants toggle Pro Mode (`html[data-mode='PRO']`), search accounts via typeahead combobox, navigate cells with `Enter`, auto-balance poisha with `Alt+B`, and bulk-approve/post journals with `Shift+Click`.
  3. **Decoupled Statutory Compliance Flow:** Accountants record a supplier payment, issue Mushak 6.6 immediately within the 3-day legal window (`ISSUED_PENDING_CHALLAN`), and automatically link the Treasury Challan on the 15th of the next month.
- **Visual Identity & Theme:**
  - *Aesthetic Direction:* **Quiet Ledger** — high-craft, calm, tabular financial clarity inspired by Stripe, Xero, and classic print ledgers.
  - *Color Palette & Mood:* Semantic CSS custom properties (`--ql-canvas`, `--ql-surface`, `--ql-ink`, `--ql-brand`, `--ql-success`, `--ql-warning`, `--ql-danger`) with light/dark parity and strict enforcement via `tests/design-system-purity.test.ts`.
  - *Typography & Hierarchy:* `Inter` for Latin UI, `Noto Sans Bengali` for Bangla script, and tabular monospace numerals (`font-mono`, `tabular-nums`) for all BDT/poisha amounts.

---

### 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Preserve `db === undefined` Fixture in 9-Tab Audit Pack (`REM-P0-01`)**
  - *Chosen Approach:* Run live PostgreSQL queries whenever `db` is passed (`Boolean(db)`), while retaining the deterministic synthetic fixture strictly when `db === undefined`.
  - *Why:* `server/tests/unit/emailAndExport.test.ts:189` invokes `generateNineTabAuditPackBuffer(companyId, fiscalYearId)` without a database pool. This guarantees 100% live customer data in production and 100% unit test compatibility.
- **Decision 2 — Database-Level Triggers + Controlled Statutory State Transitions (`REM-P0-03`, `REM-P0-04`, `REM-P1-02`)**
  - *Chosen Approach:* Enforce SHA-256 journal hash chaining, Mushak 6.6 challan linking, and customer AIT/VDS receipt allocations inside PostgreSQL triggers and `CHECK` constraints (`0019`, `0020`, `0021`).
  - *Why:* Prevents any future API route or script from bypassing double-entry or statutory invariants.

---

### 4. Technical Architecture & Data Strategy *(Technical Reference)*

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                       FINTUITY ERP — REMEDIATION ARCHITECTURE                          │
└────────────────────────────────────────────────────────────────────────────────────────┘
                                            │
        ┌───────────────────────────────────┼───────────────────────────────────┐
        ▼                                   ▼                                   ▼
┌───────────────────────────┐   ┌───────────────────────────┐   ┌───────────────────────────┐
│   FRONTEND WORKSPACES     │   │   FASTIFY 5 API & TAX     │   │  POSTGRESQL ACID LEDGER   │
│  (Quiet Ledger + Guided)  │   │     DOMAIN SERVICES       │   │ (BIGINT Poisha + Triggers)│
├───────────────────────────┤   ├───────────────────────────┤   ├───────────────────────────┤
│ • AccountCombobox (Alt+B) │──▶│ • fixedAssetService (P0-2)│──▶│ • 0018 fixed_assets       │
│ • Bulk Action Bar (Shift) │──▶│ • export.ts Live 9-Tab    │──▶│ • 0019 SHA-256 Hash Chain │
│ • GuidedBannerCard        │──▶│ • treasuryService (6.6)   │──▶│ • 0020 Mushak 6.6 Trigger │
│ • Receipt AIT/VDS Fields  │──▶│ • receivablesService (AIT)│──▶│ • 0021 Receipt AIT Check  │
│ • 12-Part Mushak 9.1 UI   │──▶│ • tax.ts (s.102/136/89)   │──▶│ • 0022 Party PSR & Slabs  │
│ • PDC & Petty Cash Vault  │──▶│ • registers.ts (6.1-9.1)  │──▶│ • 0023 Sales SD & 6.5     │
│ • Persistent Idempotency  │──▶│ • pdc & pettyCashService  │──▶│ • 0024 PDC & 0025 Cash    │
└───────────────────────────┘   └───────────────────────────┘   └───────────────────────────┘
```

- **Data Model & State:**
  - All monetary values remain integer `BIGINT` poisha (`1 BDT = 100 poisha`).
  - Migrations `0018` through `0025` use composite tenant foreign keys (`FOREIGN KEY (company_id, ...) REFERENCES ...(company_id, id)`).
- **Interactive Component & State Mapping:**
  - Each of the 6 Subagent `.md` artifacts in the Artifacts drawer maps to an isolated slice of the architecture above with complete SQL DDL, service logic, route wiring, and verification commands.
