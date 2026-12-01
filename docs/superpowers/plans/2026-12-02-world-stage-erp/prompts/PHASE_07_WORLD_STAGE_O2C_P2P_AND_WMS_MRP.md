# Phase 07 — Full World-Stage Operational ERP (Slices 7A O2C, 7B P2P, 7C WMS & MRP)

**Target Sessions:** 3 dedicated sessions (**1 slice per session** — never combine 7A/7B/7C in one chat!).  
**Primary Domain Skill:** `.agents/skills/erp-financial-invariants/SKILL.md` (backend) + `.agents/skills/erp-workstation-ux/SKILL.md` (UI).  
**Prerequisites:** `PHASE_06` marked `DONE` in `EXECUTION_STATE.md`.

---

## Ready-to-Paste Session Launch Prompt (Pick Active Slice: `7A`, `7B`, or `7C`)

```text
Execute PHASE_07 Slice <7A|7B|7C> of the Fintuity World-Stage ERP plan using Superpowers (`subagent-driven-development`).
1. Run `npm run preflight`.
2. Load `.agents/skills/erp-session-orchestrator/SKILL.md` and `.agents/skills/erp-financial-invariants/SKILL.md`.
3. Read `docs/superpowers/plans/2026-12-02-world-stage-erp/EXECUTION_STATE.md` and ONLY Slice <7A|7B|7C> of `docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_07_WORLD_STAGE_O2C_P2P_AND_WMS_MRP.md`.
4. Max 1 active implementer + sequential `spec-reviewer` -> `code-reviewer`. Commit and checkpoint after every task; stop cleanly at the end of this slice.
```

---

## Slice 7A (Session 1): Complete Order-to-Cash (O2C), Subscriptions/IFRS 15 & Customer Portal

- **Task 1 — Sales Orders, Pick/Pack/Ship, Partial Invoicing, RMA & Price Lists (`implementer`):**
  - Migration `0049_o2c_orders_fulfillment_pricelists.{up,down}.sql`: `price_lists`, `price_list_items`, `sales_orders`, `sales_order_lines` (stock reservation & backorder tracking), `delivery_notes`, `rma_returns`.
  - Services & routes supporting Quote -> Sales Order -> Partial Delivery Note -> Partial/Milestone Invoice -> RMA with exact COGS & stock reservation reconciliation.
- **Task 2 — Recurring Subscriptions, IFRS 15 / ASC 606 Deferred Revenue, Customer Portal & Payment Links (`implementer`):**
  - Migration `0050_subscriptions_ifrs15_portal.{up,down}.sql`: `subscriptions`, `revenue_recognition_schedules` (contract liability -> monthly earned revenue via `pg-boss` schedule), `dunning_policies`, `payment_links` (Stripe / Adyen / SSLCommerz pluggable adapter), token-scoped Customer Portal (`/portal/c/:token` to view statements, download PDF/A-3 e-invoices, pay online).
- **Slice 7A Gate:** `npx vitest run server/tests/integration/o2cOrdersAndIfrs15.test.ts` + UI smoke + commit & update `EXECUTION_STATE.md` -> `PHASE_07B`.

---

## Slice 7B (Session 2): Complete Procure-to-Pay (P2P), Landed Cost, Multi-Tier Approvals & Batch `pain.001`

- **Task 3 — Purchase Requisitions, RFQs, Vendor Portal & Landed Cost Engine (`implementer`):**
  - Migration `0051_p2p_requisitions_rfq_landed_cost.{up,down}.sql`: `purchase_requisitions` (with budget pre-check), `rfqs` & `vendor_bids`, `landed_cost_vouchers` & allocations (distributing ocean/air freight, insurance, customs across prior GRN stock layers by value/quantity/weight and posting inventory/COGS revaluation journals).
- **Task 4 — Configurable Multi-Tier Approval Workflow Engine & Batch Payment Runs (`implementer`):**
  - Migration `0052_approval_workflows_and_payment_runs.{up,down}.sql`: condition-based rule matrix (`amount`, `department`, `cost_center`, `budget_variance`), parallel/sequential approver chains, delegation; batch payment generator emitting **ISO 20022 `pain.001.001.09`**, SEPA XML, NACHA ACH, and BEFTN files with atomic GL settlement.
- **Slice 7B Gate:** `npx vitest run server/tests/integration/p2pLandedCostAndApprovals.test.ts` + commit & update `EXECUTION_STATE.md` -> `PHASE_07C`.

---

## Slice 7C (Session 3): True WMS (FIFO/FEFO/Standard Cost Layers, Bins, Lot/Serial) & Manufacturing (MRP)

- **Task 5 — Costing Layers (`FIFO` / `FEFO` / `STANDARD`), Bins & End-to-End Lot/Serial Traceability (`implementer-pro`):**
  - Migration `0053_wms_cost_layers_bins_lots.{up,down}.sql`: `warehouse_bins`, `inventory_lots_serials`, immutable `inventory_cost_layers` (supporting FIFO, FEFO expiry consumption, Standard Costing with purchase-price variance, alongside Weighted Average), in-transit warehouse transfers, and barcode/QR mobile scan UI.
- **Task 6 — Multi-Level BOMs, Work Centers, Routings, Shop-Floor Work Orders & MRP (`implementer`):**
  - Migration `0054_mrp_multilevel_bom_work_orders.{up,down}.sql`: `boms` (multi-level, phantom assemblies, scrap/by-products), `work_centers`, `work_orders` (WIP material issue -> labor/overhead absorption -> finished goods receipt -> variance close), and MRP demand explosion (sales orders + reorder levels -> suggested POs/WOs).
- **Slice 7C & Phase 07 Final Gate:** `npm run typecheck` ; `npm test` ; `npm run test:server` ; inventory-to-GL control proof tests across FIFO, FEFO, Weighted Avg, and Landed Cost + `final-reviewer`. Commit & update `EXECUTION_STATE.md` -> `PHASE_08`.
