# Phase 05 — ISO 4217 Multi-Currency (IAS 21), Multi-Book Parallel Ledgers, N-Dimensions & Multi-Entity Consolidation

**Target Sessions:** 3 sessions (`4` atomic tasks; checkpoint after Tasks 1 and 2).  
**Primary Domain Skill:** `.agents/skills/erp-financial-invariants/SKILL.md`  
**Prerequisites:** `PHASE_04` marked `DONE` in `EXECUTION_STATE.md`.

---

## Ready-to-Paste Session Launch Prompt

```text
Execute PHASE_05 (Multi-Currency IAS 21, Multi-Book, N-Dimensional GL & Multi-Entity Consolidation) using Superpowers (`subagent-driven-development`).
1. Run `npm run preflight`.
2. Load `.agents/skills/erp-session-orchestrator/SKILL.md` and `.agents/skills/erp-financial-invariants/SKILL.md`.
3. Read `docs/superpowers/plans/2026-12-02-world-stage-erp/EXECUTION_STATE.md` and ONLY `docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_05_GLOBAL_MULTICURRENCY_MULTIBOOK_AND_DIMENSIONS.md`.
4. Use `implementer-pro` for Task 1 (expand-migrate-contract multi-currency schema & hash v3) and Task 4 (consolidation engine). Preserve historical SHA-256 entry_hash v1/v2 verification!
5. Max 1 active implementer + sequential `spec-reviewer` -> `code-reviewer`. Commit and checkpoint after every task; stop cleanly at ~65% context.
```

---

## Task Breakdown

### Task 1: ISO 4217 Multi-Currency Schema (`expand -> dual-write`), FX Rate Store & Hash v3 (`implementer-pro`)

- **Files:** Create `server/migrations/0045_multicurrency_iso4217_core.up.sql` & `.down.sql`; create `server/src/currency/{iso4217,fxRateService,moneyEngine}.ts`; update `server/src/ledger/ledgerService.ts` & `server/src/db/schema.ts`.
- **Interfaces:**
  - `currencies` catalog supporting `0` (`JPY`, `KRW`), `2` (`USD`, `EUR`, `GBP`, `BDT`), `3` (`KWD`, `BHD`, `OMR`), and `4` decimal minor units.
  - `exchange_rates` table (`rate_type`: `SPOT | CLOSING | AVERAGE`, `rate_scaled` integer `10^9`, effective date, source feed worker via `pg-boss`).
  - Expand `journal_lines`, `sales_documents`, `purchase_documents`, `bank_accounts` with `txn_currency`, `txn_debit_minor`, `txn_credit_minor`, `fx_rate_scaled`, `func_debit_minor`, `func_credit_minor` (keeping backward-compatible `*_poisha` sync until contract step).
  - Introduce `hash_version = 3` including currency + FX rate while preserving exact verification of historical `hash_version IN (1, 2)` rows.
- **Verify:** `npx vitest run server/tests/integration/multicurrencyLedger.test.ts` _(Session Split Point 1)_.

### Task 2: IAS 21 Realized FX Gain/Loss on Settlement & Month-End Unrealized FX Revaluation (`implementer`)

- **Files:** Create `server/src/currency/fxRevaluationService.ts` + `server/src/routes/currency.ts`; update `server/src/sales/receivablesService.ts`, `server/src/purchases/payablesService.ts`, and `server/src/close/closeService.ts`.
- **Interfaces:** Automatic realized FX gain/loss lines when an invoice/bill in `USD` is settled at a different `EUR`/`BDT` rate; idempotent period-end `POST /companies/:companyId/fx/revalue` revaluing open foreign-currency AR/AP/Bank monetary balances at closing rate with automatic next-period Day-1 auto-reversal.
- **Verify:** `npx vitest run server/tests/integration/fxRevaluation.test.ts` _(Session Split Point 2)_.

### Task 3: Multi-Book Parallel Ledgers & Configurable N-Dimensional GL (`implementer`)

- **Files:** Create `server/migrations/0046_multibook_and_dimensions.up.sql` & `.down.sql`; update `server/src/ledger/constants.ts` (unlock `IFRS`, `US_GAAP`, `LOCAL_STATUTORY`, `TAX_BOOK`); create `server/src/ledger/dimensionService.ts` (`dimensions`, `dimension_values`, `journal_line_dimensions`, account-level mandatory dimension rules); update `server/src/reports/common.ts` & `statements.ts` for book + dimension filtering.
- **Verify:** `npx vitest run server/tests/integration/multibookDimensions.test.ts`.

### Task 4: Multi-Entity Consolidation, Intercompany Mirroring & Eliminations (`implementer-pro`)

- **Files:** Create `server/migrations/0047_consolidation_intercompany.up.sql` & `.down.sql`; create `server/src/consolidation/{groupService,intercompanyService,consolidationReportService}.ts` + `server/src/routes/consolidation.ts`; add Group Consolidation UI under `/app/reports/consolidation`.
- **Interfaces:** `consolidation_groups`, `group_entities` (ownership %, NCI, consolidation method), automatic intercompany due-to/due-from mirror journals across sister companies, intercompany AR/AP/revenue/COGS elimination journals, and Currency Translation Adjustment (CTA) to OCI.
- **Phase 05 Gate:** `npm run typecheck` ; `npm run lint` ; `npm test` ; `npm run test:server` ; `final-reviewer`. Commit & update `EXECUTION_STATE.md` -> `PHASE_06`.
