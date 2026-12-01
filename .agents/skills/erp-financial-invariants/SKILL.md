---
name: erp-financial-invariants
description: Use when writing or modifying accounting services, PostgreSQL migrations, journal postings, AR/AP settlements, multi-currency FX logic, tenant queries, or country localization packs.
---

# ERP Financial & Database Invariants

Non-negotiable accounting, multi-tenancy, and PostgreSQL safety rules for Fintuity ERP.

## 1. Monetary & Double-Entry Precision

- **Zero Floating-Point Money:** Store and calculate all currency values as `BigInt` integer minor units paired with ISO 4217 currency code and decimal exponent (`0`, `2`, `3`, or `4`). Never use JS `Number` for money.
- **Strict Balance Invariant:** Every posted journal must satisfy `SUM(debit) === SUM(credit)` and `SUM(debit) > 0n` in both transaction currency and functional currency before commit.
- **Append-Only Immutability:** Posted journals, audit events, and stock movements are never updated or deleted. Corrections occur exclusively via linked reversal journals. Preserve SHA-256 `entry_hash` v1/v2 verification when adding v3 multi-currency hashing.

## 2. Multi-Tenancy & Security Defense-in-Depth

- **PostgreSQL RLS:** Execute every tenant-scoped query inside `withTenantContext(pool, { companyId, organisationId }, fn)` setting `SET LOCAL app.current_company_id` backed by `FORCE ROW LEVEL SECURITY`. Never rely exclusively on manual `WHERE company_id = $1`.
- **Fail-Closed Authorization & PII:** Every Fastify route must declare `config.auth`. Sensitive endpoints (e.g., Payroll PII) default `includeSensitivePii = false` unless the caller holds explicit `VIEW_PAYROLL_PII`.
- **Payload-Verified Idempotency:** Every mutating financial endpoint accepts `Idempotency-Key`, computes a canonical SHA-256 request fingerprint (including `sourceModule`, accounts, and write-off accounts), replays on exact match, and throws `409 IDEMPOTENCY_KEY_CONFLICT` on any payload drift.

## 3. Scalability & Schema Discipline

- **No Full-History Report Scans:** Maintain `account_period_balances` cubes via atomic triggers so TB, P&L, and BS read prior periods in `O(periods)` rather than scanning all historical `journal_lines`.
- **Batch Posting Ceilings:** High-volume runs (`> 1,000` fixed assets or payroll lines) must post summarized category/account GL control lines linked to immutable subledger movement tables rather than exceeding `MAX_JOURNAL_LINES`.
- **Zero Hardcoded COA or Country Logic:** Classify IFRS 18 lines, deferred tax, and statement notes via structured `accounts` metadata (`tax_classification`, `statement_note_ref`), never account-code prefix heuristics. Keep country statutory tax/e-invoicing/payroll rules inside `CountryLocalizationPack` plugins (`@fintuity/pack-bd`, etc.).
- **Safe Migrations:** Follow expand -> dual-write -> backfill -> contract. Every `.up.sql` must ship with a tested `.down.sql` rollback and avoid long-held `ACCESS EXCLUSIVE` locks on hot tables.
