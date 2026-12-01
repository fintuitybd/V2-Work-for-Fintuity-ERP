# Fintuity ERP — World-Stage Transformation Master Index

> **Status:** Active CTO Transformation Programme (supersedes the historical `0028` 7-day rescue plan).  
> **Live Checkpoint Ledger:** [`docs/superpowers/plans/2026-12-02-world-stage-erp/EXECUTION_STATE.md`](docs/superpowers/plans/2026-12-02-world-stage-erp/EXECUTION_STATE.md)

This root file is the executive pointer to the modular, multi-session **Superpowers World-Stage ERP Plan**. Every engineering session starts with `npm run preflight` and loads only the active phase prompt to preserve context window and token budget.

---

## 1. Active Plan & Prompt Suite (`docs/superpowers/plans/2026-12-02-world-stage-erp/`)

| Document | Purpose |
| :--- | :--- |
| [`00_MASTER_ROADMAP.md`](docs/superpowers/plans/2026-12-02-world-stage-erp/00_MASTER_ROADMAP.md) | Master architecture, Mermaid topology, global constraints, Review Focus, and 9-phase dependency graph. |
| [`EXECUTION_STATE.md`](docs/superpowers/plans/2026-12-02-world-stage-erp/EXECUTION_STATE.md) | Live SHA-tracked progress ledger + ready-to-paste Next Session Resume Prompt. |
| [`SUBAGENT_AND_TOKEN_PROTOCOL.md`](docs/superpowers/plans/2026-12-02-world-stage-erp/SUBAGENT_AND_TOKEN_PROTOCOL.md) | Context-window hygiene, token budget, subagent tiering (`implementer-flash`/`implementer`/`implementer-pro`), and 429 recovery rules. |

### Phase-by-Phase Resumable Execution Prompts

| Phase | Scope | Prompt File | Est. Sessions |
| :---: | :--- | :--- | :---: |
| **00** | Stabilize CI, Security (`cross-spawn` CVE), Payroll PII, Idempotency, Silent-Zero KPI & Hardcoded IFRS Codes | [`PHASE_00_STABILIZE_SECURITY_AND_CI.md`](docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_00_STABILIZE_SECURITY_AND_CI.md) | 1–2 |
| **01** | PostgreSQL `FORCE RLS`, Trigger Period Balance Cubes, >1k Asset Batching, `pg-boss` Queue & S3 Vault | [`PHASE_01_POSTGRES_RLS_SCALE_AND_ASYNC_CORE.md`](docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_01_POSTGRES_RLS_SCALE_AND_ASYNC_CORE.md) | 2 |
| **02** | **Frontend Redesign Foundation:** Precision OS V3 Tokens, TanStack Query v5, 6-Hub Shell, Nested Routes, Virtual `DataGrid`, `/dashboard/snapshot` | [`PHASE_02_FRONTEND_ARCHITECTURE_AND_DESIGN_SYSTEM_V3.md`](docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_02_FRONTEND_ARCHITECTURE_AND_DESIGN_SYSTEM_V3.md) | 2 |
| **03** | **Full UX Redesign Rollout (3A / 3B / 3C):** Command Center, Sales, Split-Screen PDF+OCR Purchases, 1-Key Banking, Accounting/Reports, Retire 30K Demo Engine + Real Practice Cockpit | [`PHASE_03_FRONTEND_REDESIGN_WORKSTATIONS.md`](docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_03_FRONTEND_REDESIGN_WORKSTATIONS.md) | 3 (3A, 3B, 3C) |
| **04** | Enterprise Identity (TOTP/Passkeys, SAML/OIDC SSO, SCIM, Custom RBAC/ABAC), Public OpenAPI v2 + Webhooks, PDF/A-3 Renderer & OpenTelemetry | [`PHASE_04_ENTERPRISE_IDENTITY_AND_PUBLIC_API.md`](docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_04_ENTERPRISE_IDENTITY_AND_PUBLIC_API.md) | 2–3 |
| **05** | ISO 4217 Multi-Currency + IAS 21 FX Engine, Multi-Book Parallel Ledgers, N-Dimensional GL & Multi-Entity Consolidation | [`PHASE_05_GLOBAL_MULTICURRENCY_MULTIBOOK_AND_DIMENSIONS.md`](docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_05_GLOBAL_MULTICURRENCY_MULTIBOOK_AND_DIMENSIONS.md) | 3 |
| **06** | `CountryLocalizationPack` SDK (`@fintuity/pack-bd`), ICU i18n + Arabic RTL, Global Tax & E-Invoicing (GCC ZATCA/UAE, EU/UK Peppol/MTD, India GST, US Sales Tax) | [`PHASE_06_PLUGGABLE_COUNTRY_LOCALIZATION_AND_EINVOICING.md`](docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_06_PLUGGABLE_COUNTRY_LOCALIZATION_AND_EINVOICING.md) | 3 |
| **07** | Full Operational ERP (`7A` O2C/Subscriptions/IFRS 15/Portals, `7B` P2P/Landed Cost/Approvals/`pain.001`, `7C` WMS FIFO/FEFO/Bins/Lot-Serial/MRP) | [`PHASE_07_WORLD_STAGE_O2C_P2P_AND_WMS_MRP.md`](docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_07_WORLD_STAGE_O2C_P2P_AND_WMS_MRP.md) | 3 (7A, 7B, 7C) |
| **08** | IFRS 16 Leases, CWIP/Revaluation, PSA Projects, T&E Cards, OpenBanking Feeds, 13-Week Cash Forecast, Citation-Grounded AI Finance Copilot & SOC 2 Pack | [`PHASE_08_LEASES_PSA_OPENBANKING_AND_AI_COPILOT.md`](docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_08_LEASES_PSA_OPENBANKING_AND_AI_COPILOT.md) | 3 |

---

## 2. Installed Workspace Skills (`.agents/skills/`)

- `erp-session-orchestrator` — 1-call preflight boot, token/context ceilings, anti-429 subagent tiering, and atomic checkpoint handoffs.
- `erp-workstation-ux` — **Fintuity Precision OS (V3)** Operate-mode UI/UX contract (`DESIGN.md`).
- `erp-financial-invariants` — `BigInt` ISO 4217 minor units, PostgreSQL RLS, idempotency fingerprints, and period balance cubes.
- `erp-browser-qa` — Live DOM/console, viewport (`1440/768/375`), Light/Dark/`.hc`, EN/BN/RTL, keyboard, and error-state QA gates.

---

## 3. Historical Archives (Read-Only Reference)

- Prior release-recovery roadmap & execution log: [`docs/superpowers/plans/2026-11-22-release-recovery/`](docs/superpowers/plans/2026-11-22-release-recovery/)
- Source audit reviews (`69b20bf`): [`docs/reviews/69b20bf/`](docs/reviews/69b20bf/)
- Release gate status: [`docs/RELEASE_CHECKLIST.md`](docs/RELEASE_CHECKLIST.md)
