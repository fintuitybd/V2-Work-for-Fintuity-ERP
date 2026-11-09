# MASTER INTEGRATION, RELEASE GATE & DEPLOYMENT VERIFICATION PLAYBOOK
**Target Environment:** Production Node.js 22 + PostgreSQL 16 + Vite SPA  
**Purpose:** Final Coordinator Checklist After Subagents A–F Complete Execution  

---

## 1. SUBAGENT MERGE ORDER & CONFLICT PREVENTION

Because Subagents A through F operate on disjoint migration numbers (`0018`–`0025`) and isolated service modules, merge them in this deterministic sequence:

1. **Merge Subagent A (`01_SUBAGENT_A_LEDGER_AND_FIXED_ASSETS.md`):**
   - Adds migrations `0018_fixed_assets` and `0019_journal_hash_chain`.
   - Registers `fixedAssetRoutes` in `server/src/app.ts`.
2. **Merge Subagent C (`03_SUBAGENT_C_AR_RECEIPTS_TREASURY_OPENING.md`):**
   - Adds migrations `0020_mushak66_three_day_issuance` and `0021_sales_receipt_withholding`.
3. **Merge Subagent B (`02_SUBAGENT_B_EXPORT_AND_STATUTORY_TAX.md`):**
   - Adds migration `0022_party_psr_tracking`.
   - Updates `src/core/tax-engine/rulePack.ts`, `server/src/purchases/tax.ts`, and `server/src/reports/export.ts`.
   - Run `npm run taxpack:generate` immediately after merging Subagent B.
4. **Merge Subagent D (`04_SUBAGENT_D_MUSHAK_REGISTERS_61_62_65_68_91.md`):**
   - Adds migration `0023_mushak_65_68_and_sales_sd`.
5. **Merge Subagent E (`05_SUBAGENT_E_PDC_CHEQUES_AND_PETTY_CASH.md`):**
   - Adds migrations `0024_pdc_cheques_subledger` and `0025_imprest_petty_cash`.
6. **Merge Subagent F (`06_SUBAGENT_F_ENTERPRISE_UX_AND_ERGONOMICS.md`):**
   - Pure frontend UX, keyboard grid, bulk action bar, Guided Mode wiring, idempotency key persistence, and UTF-8 mojibake cleanup.

---

## 2. AUTOMATED RELEASE GATE COMMANDS (MUST ALL EXIT `0`)

Run the following commands in order from the repository root:

```bash
# 1. Regenerate server tax rule packs from canonical TypeScript source
npm run taxpack:generate

# 2. TypeScript strict typecheck across frontend, test suite, and Fastify backend
npm run typecheck

# 3. ESLint zero-error verification
npm run lint

# 4. High-confidence secret & credential scan
npm run check:secrets

# 5. Unit & domain invariant test suite (money invariants, golden tax suite, migration symmetry, export, CSP)
npm test

# 6. Production Vite bundle build + gzip budget check + CSP SHA-256 script-hash verification
npm run build
npm run check:bundle
npm run check:built-security

# 7. Deterministic core accounting & action self-check gates
npm run selfcheck
```

---

## 3. PRODUCTION DEPLOYMENT READINESS CHECKLIST

| Gate ID | Verification Item | Expected Result |
| :--- | :--- | :--- |
| **GATE-01** | `GET /api/v1/companies/:id/fixed-assets` | Returns `200 OK` with `{ assets, summary }` instead of `404 Not Found`. |
| **GATE-02** | `GET /api/v1/companies/:id/audit/verify-chain` | Walks `journals.prev_hash -> journal_hash` from `GENESIS_BLOCK` and returns `{ valid: true }`. |
| **GATE-03** | `POST /api/v1/companies/:id/journals/:id/reverse` on a `SALES` journal | Returns `409 SUBLEDGER_REVERSAL_RESTRICTED`, protecting AR/Inventory sync. |
| **GATE-04** | 9-Tab Excel Audit Pack (`export.ts`) with live DB | Outputs real company figures on Tabs 1–9; offline unit test (`db === undefined`) still passes. |
| **GATE-05** | Mushak 6.6 Issuance immediately after vendor payment | Succeeds within 3 working days (`status = 'DRAFT'`, `challan_id = NULL`), and links `challan_id` upon deposit. |
| **GATE-06** | Sales Receipt with Customer TDS & VDS | Clears full invoice balance (`allocated = cash + writeOff + tds + vds`), debits AIT (`1150`) and VDS (`1145`). |
| **GATE-07** | Commercial Rent Withholding Citation | Cites `Income Tax Act 2023, s.102` across purchase tax engine and Section 177 Schedule C. |
| **GATE-08** | UTF-8 Encoding & Design System Purity | Zero `Â·` mojibake characters; `tests/design-system-purity.test.ts` passes 100%. |
