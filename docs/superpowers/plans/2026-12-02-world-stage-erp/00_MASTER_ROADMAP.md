# Fintuity ERP — World-Stage Transformation Master Roadmap

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` paired with `.agents/skills/erp-session-orchestrator/SKILL.md`. Always start with `npm run preflight` and read ONLY `EXECUTION_STATE.md` plus the active phase file under `prompts/`.

**Goal:** Transform Fintuity ERP from a single-currency Bangladesh accounting prototype into a secure, scalable, multi-currency, multi-jurisdiction world-stage cloud ERP featuring a completely redesigned **Fintuity Precision OS (V3)** operator workstation.

**Architecture:** Modular monolith evolving into a plugin-driven ERP platform — PostgreSQL 16/17 with `FORCE ROW LEVEL SECURITY` and trigger-maintained `account_period_balances` cubes, Fastify 5 + `pg-boss` transactional background workers + S3/R2 document vault, pluggable `CountryLocalizationPack` tax/e-invoicing/payroll engines (`@fintuity/pack-bd` as Pack #1), and a unified React 18 + TanStack Query v5 + virtualized `DataGrid` + nested-route **Fintuity Precision OS (V3)** frontend (retiring the 30,325-LOC split-brain client demo engine).

**Architecture & Phase Dependency Diagram:**

```mermaid
flowchart TD
    P0["Phase 00: Stabilize CI, Security, PII, Idempotency & KPI Math"]
    P1["Phase 01: Postgres FORCE RLS, Period Cubes, >1k Batch & pg-boss/S3"]
    P2["Phase 02: Precision OS V3 Tokens, TanStack Query, 6-Hub Shell & DataGrid"]
    P3["Phase 03 (3A/3B/3C): Full UX Redesign + Retire 30K Demo + Practice Cockpit"]
    P4["Phase 04: Passkeys/MFA, SAML/OIDC SSO, OpenAPI v2, Webhooks, PDF/A-3"]
    P5["Phase 05: ISO 4217 Multi-Currency (IAS 21), Multi-Book, Dimensions, Consolidation"]
    P6["Phase 06: CountryLocalizationPack SDK (BD | GCC ZATCA | EU/UK | IN | US) & RTL"]
    P7["Phase 07 (7A/7B/7C): Full O2C/IFRS 15, P2P/Landed Cost/pain.001 & WMS/MRP"]
    P8["Phase 08: IFRS 16 Leases, PSA Projects, OpenBanking, AI Copilot & SOC 2"]

    P0 --> P1
    P1 --> P2
    P2 --> P3
    P1 --> P4
    P3 --> P4
    P4 --> P5
    P5 --> P6
    P6 --> P7
    P7 --> P8
```

**Tech Stack:** TypeScript 5.9, React 18, React Router 7, TanStack Query v5, TanStack Virtual, Tailwind CSS 3, Fastify 5, Zod 4, Drizzle ORM, PostgreSQL 16/17 (RLS), `pg-boss`, S3/R2 Object Storage, OpenTelemetry, Vitest 3, Playwright/Chrome DevTools.

**Spec Authorities:** [`PRODUCT.md`](../../../PRODUCT.md) · [`DESIGN.md`](../../../DESIGN.md) · [`GEMINI.md`](../../../GEMINI.md)

---

## Global Constraints

1. **Zero Floating-Point Money:** All currency arithmetic uses `BigInt` integer minor units paired with ISO 4217 decimal precision (`0`, `2`, `3`, `4`).
2. **Non-Destructive Migrations:** Every migration uses expand -> dual-write -> backfill -> contract with a tested `.down.sql` rollback and zero multi-second `ACCESS EXCLUSIVE` locks on hot tables.
3. **Database-Enforced Tenant Isolation:** From Phase 01 onward, all tenant tables enforce PostgreSQL `FORCE ROW LEVEL SECURITY` via `withTenantContext`.
4. **Fintuity Precision OS (V3) UI Floor:** From Phase 02 onward, zero legacy _Quiet Ledger 6.1 Terra_ visual quirks, zero `lv-*` or `LedgerVault` strings (`tests/design-system-purity.test.ts`), `>= 12px` type floor, `tabular-nums lining-nums`, WCAG 2.2 AA across Light/Dark/`.hc`, zero silent zeroes on API errors, and `impeccable detect --json` returning `[]`.
5. **Strict Session & Quota Hygiene:** Max **1 active implementer subagent** at a time; commit atomically per task; checkpoint `EXECUTION_STATE.md` after every task; hand off cleanly before `~65%` context window.

---

## Review Focus (Top 5 Failure Modes Pinned by Automated Tests)

1. **Unauthorized PII leakage on state transitions:** Non-`VIEW_PAYROLL_PII` roles calling payroll `/post` or `/disburse` must receive fail-closed redacted employee lines.
2. **Mutated-payload idempotency replay:** Reusing an `Idempotency-Key` with a different amount, target invoice, or `writeOffAccountId` must return `409 IDEMPOTENCY_KEY_CONFLICT` with zero mutation.
3. **Silent-zero KPIs & 100-row client truncation:** Forced API `500` or `> 100` rows on Sales/Purchases/Dashboard must never render `0.00` or partial sums; KPIs derive strictly from SQL summary endpoints with explicit error banners.
4. **Custom enterprise Charts of Accounts:** Renumbering PPE or Deferred Tax accounts away from BD defaults (`153*`, `5520`) must preserve identical IFRS 18 classification via `accounts` metadata.
5. **Missing `WHERE company_id` SQL clause:** Unfiltered queries inside a tenant transaction must return `0` cross-tenant rows via PostgreSQL `FORCE ROW LEVEL SECURITY`.

---

## 9-Phase Execution & Session Budget Matrix

| Phase  | Prompt File                                                                                                                              |   Target Sessions    |    Subagent Cap     | Gate Command(s)                                                                                                           |
| :----: | :--------------------------------------------------------------------------------------------------------------------------------------- | :------------------: | :-----------------: | :------------------------------------------------------------------------------------------------------------------------ |
| **00** | [`prompts/PHASE_00_STABILIZE_SECURITY_AND_CI.md`](prompts/PHASE_00_STABILIZE_SECURITY_AND_CI.md)                                         |         1–2          | 1 impl + seq review | `npm audit --omit=dev --audit-level=high`, `npm run format:check`, `npm run typecheck`, `npm test`, `npm run test:server` |
| **01** | [`prompts/PHASE_01_POSTGRES_RLS_SCALE_AND_ASYNC_CORE.md`](prompts/PHASE_01_POSTGRES_RLS_SCALE_AND_ASYNC_CORE.md)                         |          2           | 1 impl + seq review | `npm run migrate`, `npm run test:server`, RLS & 2,500-asset scale tests                                                   |
| **02** | [`prompts/PHASE_02_FRONTEND_ARCHITECTURE_AND_DESIGN_SYSTEM_V3.md`](prompts/PHASE_02_FRONTEND_ARCHITECTURE_AND_DESIGN_SYSTEM_V3.md)       |          2           | 1 impl + seq review | `npm run typecheck`, `npm test`, `npm run build`, `impeccable detect --json`, Browser QA                                  |
| **03** | [`prompts/PHASE_03_FRONTEND_REDESIGN_WORKSTATIONS.md`](prompts/PHASE_03_FRONTEND_REDESIGN_WORKSTATIONS.md)                               | 3 (`3A`, `3B`, `3C`) | 1 impl + seq review | Per-slice `vitest`, `impeccable detect --json`, Browser QA (`1440/768/375`, Light/Dark/`.hc`, EN/BN)                      |
| **04** | [`prompts/PHASE_04_ENTERPRISE_IDENTITY_AND_PUBLIC_API.md`](prompts/PHASE_04_ENTERPRISE_IDENTITY_AND_PUBLIC_API.md)                       |         2–3          | 1 impl + seq review | Auth MFA/SSO/Webhook integration suite, OpenAPI contract lint, `npm run test:server`                                      |
| **05** | [`prompts/PHASE_05_GLOBAL_MULTICURRENCY_MULTIBOOK_AND_DIMENSIONS.md`](prompts/PHASE_05_GLOBAL_MULTICURRENCY_MULTIBOOK_AND_DIMENSIONS.md) |          3           | 1 impl + seq review | Multi-currency IAS 21 FX precision & consolidation elimination suite, migration rollback drill                            |
| **06** | [`prompts/PHASE_06_PLUGGABLE_COUNTRY_LOCALIZATION_AND_EINVOICING.md`](prompts/PHASE_06_PLUGGABLE_COUNTRY_LOCALIZATION_AND_EINVOICING.md) |          3           | 1 impl + seq review | Pack golden suites (`BD` 25/25 + `GCC`/`EU`/`IN`/`US`), RTL visual QA                                                     |
| **07** | [`prompts/PHASE_07_WORLD_STAGE_O2C_P2P_AND_WMS_MRP.md`](prompts/PHASE_07_WORLD_STAGE_O2C_P2P_AND_WMS_MRP.md)                             | 3 (`7A`, `7B`, `7C`) | 1 impl + seq review | O2C IFRS 15, P2P Landed Cost/`pain.001`, FIFO/FEFO WMS & MRP control proofs                                               |
| **08** | [`prompts/PHASE_08_LEASES_PSA_OPENBANKING_AND_AI_COPILOT.md`](prompts/PHASE_08_LEASES_PSA_OPENBANKING_AND_AI_COPILOT.md)                 |          3           | 1 impl + seq review | IFRS 16 lease schedules, PSA WIP, OpenBanking sync, AI citation-only guardrails, full CI release drill                    |
