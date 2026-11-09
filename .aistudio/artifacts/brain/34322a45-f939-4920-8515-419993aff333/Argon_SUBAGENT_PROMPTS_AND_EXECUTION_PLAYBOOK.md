# FINTUITY ACCOUNTING SUITE — ANTIGRAVITY SUBAGENT PROMPTS & EXECUTION PLAYBOOK
**Document ID:** `Argon_SUBAGENT_PROMPTS_AND_EXECUTION_PLAYBOOK.md`  
**Target Models:** `Gemini 3.8 Flash` & `DeepSeek v4.1 Flash` on Antigravity  
**Purpose:** Turnkey orchestrator guide + copy-paste subagent system prompts + 8-step integration & release verification gate.

---

## 1. HOW TO DEPLOY SUBAGENTS IN ANTIGRAVITY WITHOUT BREAKING THE BUILD

When using fast/compact models like **Gemini 3.8 Flash** on Antigravity, errors happen for three predictable reasons:
1. **Context Window Overload:** Asking one agent to edit 25+ files across SQL, backend, and frontend causes it to truncate files or forget earlier constraints.
2. **Parallel Git/File Collisions:** Two subagents editing `server/src/app.ts` or creating `0018_*.sql` at the same time overwrite each other's work.
3. **Hidden Test Traps:** Deleting the `db === undefined` fallback in `export.ts` breaks `emailAndExport.test.ts:189`, and using raw Tailwind colors (`bg-slate-100`) in `src/pages/` breaks `tests/design-system-purity.test.ts`.

### The 6-Subagent Zero-Conflict Strategy
Open **6 parallel subagent threads** in Antigravity and assign **one dedicated artifact file** to each subagent:

| Subagent Thread | Artifact File to Feed | Exclusive Migrations | Exclusive Files Modified |
| :--- | :--- | :--- | :--- |
| **Subagent 1** | `Subagent_1_Ledger_FixedAssets.md` | `0018_fixed_assets`<br>`0019_ledger_hash_chain` | `server/src/ledger/constants.ts`, `fixedAssetService.ts`, `routes/fixedAssets.ts`, `ledgerService.ts`, `routes/journals.ts`, `app.ts` |
| **Subagent 2** | `Subagent_2_AuditExport_IncomeTax.md` | `0022_tax_psr_and_slabs` | `server/src/reports/export.ts`, `src/core/tax-engine/rulePack.ts`, `server/src/purchases/tax.ts`, `withholdingService.ts`, `partyService.ts` |
| **Subagent 3** | `Subagent_3_AR_Treasury_OpeningBalances.md` | `0020_mushak_6_6_decoupling`<br>`0021_sales_receipt_ait_vds` | `server/src/treasury/treasuryService.ts`, `routes/treasury.ts`, `sales/receivablesService.ts`, `routes/sales.ts`, `company/openingBalanceService.ts` |
| **Subagent 4** | `Subagent_4_Mushak_VAT_Registers.md` | `0023_supplementary_duty_65` | `server/src/reports/registers.ts`, `reports/types.ts`, `routes/reports.ts`, `sales/salesService.ts`, `src/pages/reports/ReportsPage.tsx` |
| **Subagent 5** | `Subagent_5_PDC_Cheques_PettyCash.md` | `0024_pdc_cheques_subledger`<br>`0025_imprest_petty_cash` | `server/src/banking/pdcService.ts`, `banking/pettyCashService.ts`, `routes/banking.ts`, `src/pages/banking/BankingPage.tsx` |
| **Subagent 6** | `Subagent_6_EasyUX_Keyboard_GuidedFlow.md` | None (Frontend only) | `src/components/ui/AccountCombobox.tsx`, `GuidedBannerCard.tsx`, `src/pages/ledger/JournalComposer.tsx`, `LedgerPage.tsx`, `SalesPage.tsx`, `PurchasesPage.tsx`, `src/auth/api.ts` |

---

## 2. UNIVERSAL SYSTEM PROMPT HEADER (INCLUDE IN EVERY SUBAGENT)

Paste this header at the top of every Antigravity subagent session before pasting its specific task file:

```markdown
You are an elite TypeScript, Fastify, PostgreSQL, and React engineer executing a surgical remediation track on Fintuity Accounting Suite.

NON-NEGOTIABLE ENGINEERING RULES:
1. NEVER use floating-point numbers (`number` division/multiplication) for money. All monetary amounts in PostgreSQL and TypeScript are integer `bigint` poisha (`1 BDT = 100 poisha`). Use `parseBdtToPoisha` and `formatPoishaAsBdt` from `server/src/company/money.ts`.
2. NEVER reference a table named `accounting_periods`. The table in `0003_company_setup.up.sql` is `periods(company_id, id)`. All foreign keys to tenant tables (`periods`, `accounts`, `parties`, `branches`, `warehouses`, `journals`, `bank_accounts`) MUST be composite: `FOREIGN KEY (company_id, <col>) REFERENCES <table>(company_id, id)`.
3. NEVER use raw Tailwind color palette classes (`slate`, `gray`, `zinc`, `neutral`, `stone`, `red`, `amber`, `emerald`, `blue`, `indigo`, `rose`, etc.) inside `src/pages/`. Use ONLY Quiet Ledger tokens (`bg-ql-surface`, `text-ql-ink`, `border-ql-border`, `ql-card`, `ql-btn`, `ql-badge`, `ql-input`, `ql-table`).
4. ONLY edit the files listed in your "STRICT FILE OWNERSHIP BOUNDARIES" section. Do not refactor unrelated code or delete existing tests.
5. Write complete, production-ready code. Never leave `// TODO` or mock stubs.
```

---

## 3. MASTER INTEGRATION & 8-STEP RELEASE VERIFICATION GATE

Once Subagents 1–6 finish their tracks, run these **8 deterministic verification commands** in order from the repository root:

```bash
# Gate 1: Regenerate deterministic server tax packs from rulePack.ts
npm run taxpack:generate

# Gate 2: Verify migrations 0001 through 0025 have exact .up.sql and .down.sql pairs
ls -1 server/migrations/*.sql

# Gate 3: Full Frontend + Server TypeScript compilation check
npm run typecheck

# Gate 4: ESLint static analysis (must exit with 0 errors)
npm run lint

# Gate 5: Quiet Ledger Design System Purity & Marketing Honest-Copy Tests
npx vitest run tests/design-system-purity.test.ts tests/marketing.test.ts

# Gate 6: Server Unit Test Suite (including 9-Tab Audit Pack export & tax engine)
npm --prefix server test -- tests/unit/

# Gate 7: Production Bundle & Security Check
npm run build
node scripts/check-built-security.mjs
node scripts/check-secrets.mjs

# Gate 8: Full Database Migration & Integration Self-Check (when PostgreSQL is active)
npm --prefix server run migrate:up
npm run gate
```
