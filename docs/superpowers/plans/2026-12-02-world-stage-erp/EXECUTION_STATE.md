# Fintuity ERP — World-Stage Execution State Ledger

> **Rule:** Update this file after EVERY completed task and before ending ANY session. Every fresh session reads `npm run preflight` + this file + the active phase prompt file only.

## Current Pointer (Parsed by `scripts/session-preflight.mjs`)

- **Active Phase:** `PHASE_01`
- **Active Task:** `Gate & final-reviewer`
- **Last Verified SHA:** `c307603`
- **Active Prompt File:** `docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_01_POSTGRES_RLS_SCALE_AND_ASYNC_CORE.md`
- **Next Action:** `Run Phase 01 Gate (typecheck, lint, check:secrets, format:check, test:server, drill:backup-restore), final-reviewer over ff2a83c..<HEAD>, and hand off to Phase 02`

---

## Active Copy-Paste Prompt for Next Fresh Session

```text
Continue PHASE_01 of the Fintuity World-Stage ERP plan on branch `feat/phase-01-rls-scale-async` from `52f639b` using Superpowers (`subagent-driven-development`).
1. Run `npm run preflight` first (verifies Branch: `feat/phase-01-rls-scale-async`, Active Phase: `PHASE_01`, Active Task: `Task 3`, Last Verified SHA: `52f639b`, clean worktree, 40 SQL migrations).
2. Load `.agents/skills/erp-session-orchestrator/SKILL.md` and `.agents/skills/erp-financial-invariants/SKILL.md`.
3. Read ONLY `docs/superpowers/plans/2026-12-02-world-stage-erp/EXECUTION_STATE.md` and `docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_01_POSTGRES_RLS_SCALE_AND_ASYNC_CORE.md` (Tasks 3–4).
4. Execute Tasks 3 and 4 in order with max 1 active `implementer` (`Workspace: "inherit"`) + sequential `spec-reviewer` -> `code-reviewer`; commit atomically and update `EXECUTION_STATE.md` after every task. Remember: any new `company_id`-scoped table (e.g., `attachments` in Task 4) must enable + `FORCE ROW LEVEL SECURITY` (`tenant_isolation_policy`) and grant DML to `fintuity_rls_app`, and `backup-restore-drill.mjs` / `--no-privileges` restores must handle `fintuity_rls_app` grants.
5. Run Phase 01 Gate (`npm run typecheck`, `npm run lint`, `npm run test:server`, `npm run drill:backup-restore`), dispatch `final-reviewer` over `ff2a83c..<HEAD>`, commit, and update `EXECUTION_STATE.md` pointing to **Phase 02**.
```

---

## Phase Progress Table

|  Phase  | Slice / Scope                                                                                |  Status   | Base SHA  |  End SHA  | Verification Receipt                                                                                                                            |
| :-----: | :------------------------------------------------------------------------------------------- | :-------: | :-------: | :-------: | :---------------------------------------------------------------------------------------------------------------------------------------------- |
| **00**  | Stabilize CI, Security, Payroll PII, Idempotency, KPI & IFRS Metadata                        |  `DONE`   | `318c9f9` | `7edca8f` | Tasks 1–5 + `final-reviewer` ✅ (`audit`/`format:check`/`typecheck`/`lint` exit 0; `npm test` 43 files 292/292; `test:server` 44 files 349/349) |
| **01**  | Postgres `FORCE RLS`, Period Cubes, >1k Assets, `pg-boss`, S3 Vault                          | `IN_PROGRESS` | `ff2a83c` |     —     | Tasks 1–4 ✅ (`c307603`; T1–T3 ✅; T4 `attachments` 7/7, `objectStore` 5/5, `migrations` 9/9, `tenantRls` 17/17, `check:secrets`/`typecheck:server`/`lint`/`drill:backup-restore` exit 0, `spec-reviewer` + `code-reviewer` + `re-reviewer` ✅) |
| **02**  | Precision OS V3 Tokens, TanStack Query, 6-Hub Shell, Virtual DataGrid, `/dashboard/snapshot` | `PENDING` |     —     |     —     | Blocked on Phase 01                                                                                                                             |
| **03A** | Redesigned Command Center (`/app`) + Sales/AR Workstation                                    | `PENDING` |     —     |     —     | Blocked on Phase 02                                                                                                                             |
| **03B** | Spend/AP Split-Screen PDF+OCR Studio + 1-Key Banking Reconcile Queue                         | `PENDING` |     —     |     —     | Blocked on Phase 03A                                                                                                                            |
| **03C** | Accounting/Reports/Payroll/Settings Redesign + Retire 30K Demo + Practice Cockpit            | `PENDING` |     —     |     —     | Blocked on Phase 03B                                                                                                                            |
| **04**  | Passkeys/MFA, SAML/OIDC SSO, SCIM, Custom RBAC/ABAC, OpenAPI v2, Webhooks, PDF/A-3, OTel     | `PENDING` |     —     |     —     | Blocked on Phase 03C                                                                                                                            |
| **05**  | ISO 4217 Multi-Currency (IAS 21), Multi-Book, N-Dimensions, Multi-Entity Consolidation       | `PENDING` |     —     |     —     | Blocked on Phase 04                                                                                                                             |
| **06**  | `CountryLocalizationPack` SDK (`@fintuity/pack-bd`), ICU i18n + RTL, Global Tax/E-Invoicing  | `PENDING` |     —     |     —     | Blocked on Phase 05                                                                                                                             |
| **07A** | Complete O2C (Orders, Fulfillment, Subscriptions/IFRS 15, Customer Portal, Gateways)         | `PENDING` |     —     |     —     | Blocked on Phase 06                                                                                                                             |
| **07B** | Complete P2P (Requisitions, RFQs, Landed Cost, Multi-Tier Approvals, `pain.001`/SEPA/ACH)    | `PENDING` |     —     |     —     | Blocked on Phase 07A                                                                                                                            |
| **07C** | True WMS (FIFO/FEFO/Standard Cost Layers, Bins, Lot/Serial) & MRP (Multi-Level BOM/WO)       | `PENDING` |     —     |     —     | Blocked on Phase 07B                                                                                                                            |
| **08**  | IFRS 16 Leases, CWIP/Reval, PSA Projects, T&E Cards, OpenBanking, AI Copilot, SOC 2 Pack     | `PENDING` |     —     |     —     | Blocked on Phase 07C                                                                                                                            |

---

## Rulings & Parked Findings Log

| Date         | Phase/Task  |   Type   | Entry                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| :----------- | :---------: | :------: | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `2026-12-02` | `Bootstrap` | `Ruling` | Retired _Quiet Ledger 6.1 Terra_ in favor of **Fintuity Precision OS (V3)** (`DESIGN.md`); retain `--ql-*` variable names during Phase 02 transition to prevent mid-migration breakage and preserve `0` `lv-*`/`LedgerVault` purity.                                                                                                                                                                                                                                                           |
| `2026-12-02` | `Bootstrap` | `Ruling` | Capped subagent concurrency to max `1` active implementer (`implementer-flash`/`implementer`/`implementer-pro`) + sequential reviews after observed 429 quota exhaustion under 3 parallel heavy research agents.                                                                                                                                                                                                                                                                               |
| `2026-12-05` | `P00/T1–T3` | `Ruling` | Committed 12 roadmap bootstrap files at `318c9f9` on `feat/phase-00-stabilize` before Task 1 so every task diff is isolated. Deferred minors logged in `.superpowers/sdd/PHASE_00_STABILIZE_SECURITY_AND_CI/progress.md` for Phase 00 `final-reviewer` (`bun.lock` stale jetbrains-mono ref; sibling employee PII helper defaults; `ItemPanel` batch array bailout; `supplierAdvanceService` `O(N)` replay lookup).                                                                            |
| `2026-12-05` | `P00/Gate`  | `Parked` | Completed Phase 00 (`318c9f9..7edca8f`) with `final-reviewer` (`318c9f9..cdd1d0c`) + `re-reviewer` (`cdd1d0c..7edca8f`) APPROVED. Remaining non-blocking minors parked: standardize `payrollService.ts` sibling helpers (`mapEmployee`/`listEmployees`/`getEmployee`/`computeOrSavePayrollDraft`) to `includeSensitivePii=false` before Phase 04 custom RBAC; `supplierAdvanceService` single-row replay lookup; `bun.lock` stale ref; `smartImportCoa` dryRun preview / minor test additions. |
| `2026-12-05` | `P01/T1`    | `Ruling` | Migration `0039` provisions `fintuity_rls_app` (`NOBYPASSRLS`) for superuser pools (never dropped in `.down.sql`), excludes pre-tenant `company_memberships` and `invitation_companies`, uses split policies on global-default & dual-scope audit tables, and wires Fastify routes via `wrapPoolWithTenantContext` `Proxy`. Non-blocking follow-ups parked for Phase 01 review: `wrapPoolWithTenantContext.connect()` / `app.orm.transaction` guard, `processMfsWebhook` 404 on unknown company, `applyOrganisationSessionSettings` reuse in `acceptInvitation`. |
| `2026-12-05` | `P01/T2`    | `Parked` | Completed Task 2 (`52f639b`): `0040_account_period_balances` (`FORCE RLS`, `fintuity_rls_app` grants, `trg_journals_refresh_period_balances`), hybrid `loadAccountBalances`, and summarized/500-row `UNNEST` fixed-asset depreciation (updated `ledger.test.ts` 1,001-asset expectation from 2 split journals to 1 summarized journal). Parked minor recommendations: >1k distinct-pair single-branch unit test, `queryTrialBalanceRows` cube upgrade, `reverseFixedAssetEvent` bulk batching. |
| `2026-12-09` | `P01/T3`    | `Ruling` | Completed Task 3 (`9f3bb43`): `pg-boss` v12 transactional queue (`enqueueTenantJob`, `createJobWorker`, `exportJob`, `GET /companies/:companyId/jobs/:jobId`), tenant-scoped `fintuity_job_singleton_active_idx` `(name, (data->>'companyId'), singleton_key)`, least-privilege `SELECT, INSERT` grants on `pgboss` to `fintuity_rls_app`, `AppError`-only production error details, and `wrapPoolWithTenantContext` inside worker handlers. |
| `2026-12-09` | `P01/T4`    | `Ruling` | Completed Task 4 (`c307603`): `0041_attachments_vault` (`attachments` + `attachment_links` with `FORCE RLS`, `tenant_isolation_policy`, `fintuity_rls_app` grants), `LocalEncryptedObjectStore` (AES-256-GCM) + zero-dep `S3ObjectStore` (SigV4 + presign/confirm + bounded `MAX_ATTACHMENT_BYTES` streaming), RFC 5987 `Content-Disposition`, and `backup-restore-drill.mjs` `fintuity_rls_app` re-grant + `FORCE RLS` verification after `--no-privileges` restore. |

---

## Session Handoff Update Checklist (Mandatory Before Ending Session)

1. Verify `git status` is clean (every finished task committed; partial work explicitly noted or stashed on feature branch).
2. Update **Current Pointer** (`Active Phase`, `Active Task`, `Last Verified SHA`, `Active Prompt File`, `Next Action`).
3. Update the **Phase Progress Table** row with exact SHA + compact verification receipt (`command | exit | pass/fail/skip`).
4. Refresh the **Active Copy-Paste Prompt for Next Fresh Session** block at the top so the next chat starts with zero ambiguity.
