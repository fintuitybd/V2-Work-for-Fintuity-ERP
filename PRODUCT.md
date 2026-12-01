<!-- impeccable:product-schema 1 -->

# Fintuity ERP — World-Stage Cloud Financial & Operational ERP

Audit-grade, multi-currency, multi-entity financial accounting, Order-to-Cash, Procure-to-Pay, inventory/WMS, treasury, payroll, and pluggable statutory compliance ERP built on an immutable integer minor-unit PostgreSQL general ledger.

## Platform

web

## Users

1. **Finance & Accounts Operators (SMEs to Mid-Market)** — High-velocity daily invoicing, AI/OCR bill capture, 3-way PO/GRN matching, bank & wallet reconciliation, multi-currency settlements, and payroll runs.
2. **CFOs, Controllers & FP&A Leads** — Real-time cash position and 13-week cash forecasting, dimensional P&L (Branch, Department, Cost Center, Project), IFRS 15/16/18 financial statements, budgets vs. actuals, and multi-entity consolidation.
3. **Multi-Entity Groups & Accounting Practice Partners** — Unified partner/group cockpit across dozens of client or subsidiary entities, intercompany eliminations, close readiness tracking, and granular per-entity access control.
4. **Operations, Procurement & Warehouse Managers** — Sales orders, fulfillment, purchase requisitions, landed cost allocation, FIFO/FEFO/Weighted-Average stock valuation, lot/serial traceability, and BOM/work orders.
5. **External Auditors & Tax Advisors** — Immutable hash-chained audit trail, direct financial-statement-to-voucher-to-PDF drill-down, reproducible statutory evidence packs, and read-only scoped auditor access.

## Capability Maturity (Honest Baseline vs. Transformation Roadmap)

- **Live V2 Baseline (Hardening in Phases 00–01):** Double-entry `BigInt` PostgreSQL ledger with immutability triggers & SHA-256 hash chain, Sales/AR (quotes, invoices, credit notes, receipts, advances), Purchases/AP (PO, GRN, 3-way match, bills, Import BOE, payments, advances), Moving-Average multi-warehouse inventory & Mushak 4.3 production batches, Fixed Assets (SL/WDV book/tax), Banking/MFS CSV reconciliation, PDC & petty cash, Bangladesh Labour Act payroll, IFRS 18 statements, period close maker-checker, append-only audit log, and Bangladesh statutory compliance (Mushak 6.1–9.1, ITA 2023). _Status: `NO-GO / HOLD` for live books until Phase 00 blockers close._
- **Planned World-Stage Expansion (Phases 02–08):**
  - **Phases 02–03:** Full **Fintuity Precision OS (V3)** frontend redesign, TanStack Query caching, nested routes, virtualized DataGrids, split-screen PDF+OCR inbox, retiring the 30K-LOC split-brain demo engine, and server-backed Practice Cockpit.
  - **Phase 04:** MFA/Passkeys, SAML 2.0/OIDC SSO, SCIM 2.0, custom RBAC/ABAC, OpenAPI 3.1 + OAuth2 + HMAC Webhooks, server-side PDF/A-3 renderer, OpenTelemetry APM.
  - **Phases 05–06:** ISO 4217 Multi-Currency + IAS 21 FX revaluation, Multi-Book ledgers, N-Dimensional GL, Multi-Entity Consolidation, pluggable `CountryLocalizationPack` SDK (`@fintuity/pack-bd` as Pack #1 + GCC ZATCA/UAE + RTL `ar`, UK/EU Peppol/MTD, India GST, US Sales Tax), and ICU localization.
  - **Phases 07–08:** Full O2C (Sales Orders, Fulfillment, Subscriptions/IFRS 15, Customer Portal, Stripe/Adyen/SSLCommerz links), Full P2P (Requisitions, RFQs, Landed Cost, Multi-Tier Approvals, `pain.001`/SEPA/ACH), WMS/MRP (FIFO/FEFO, Bins, Lot/Serial, Multi-Level BOMs), IFRS 16 Leases, PSA Projects, OpenBanking feeds, and citation-grounded AI Finance Copilot.

## Non-Negotiable Product Rules

- **Exact Integer Minor-Unit Arithmetic:** All monetary storage and calculations use integer `BigInt` minor units (`100 poisha = 1 BDT` in V2, generalizing to ISO 4217 `0/2/3/4`-decimal minor units in Phase 05); floating-point arithmetic is strictly prohibited on monetary values.
- **Single-Ledger Derivation & Zero Silent Zeroes:** Dashboards, KPIs, statements, and statutory schedules must derive strictly from server-side posted ledger data — never client-sliced arrays or `0.00` fallbacks when an API request fails.
- **Database-Enforced Tenant Isolation:** Production routes (`/app/*`) remain strictly isolated from synthetic sandboxes, backed by fail-closed route permissions and PostgreSQL Row-Level Security (`FORCE ROW LEVEL SECURITY`).
- **Honest Reporting & Truthful Copy:** Unaudited statements remain explicitly labeled `Management accounts — unaudited`. Never invent customer logos, testimonials, government/tax certifications (NBR, ZATCA, HMRC, SOC 2), or unfinalized commercial pricing in product or marketing copy.

## Undecided Commercial Details

- Commercial subscription tiers, regional payment gateway rollout order, and third-party statutory/security certifications remain undecided and must not be asserted as live in UI or marketing copy.
