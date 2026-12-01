# Phase 01 — PostgreSQL `FORCE RLS`, Period Balance Cubes, >1k Asset Batching & Async/Vault Core

**Target Sessions:** 2 sessions (`4` atomic tasks; checkpoint after Task 2).  
**Primary Domain Skill:** `.agents/skills/erp-financial-invariants/SKILL.md` (consult `supabase-postgres-best-practices` only for RLS/index design).  
**Prerequisites:** `PHASE_00` marked `DONE` in `EXECUTION_STATE.md`.

---

## Ready-to-Paste Session Launch Prompt

```text
Execute PHASE_01 of the Fintuity World-Stage ERP plan using Superpowers (`subagent-driven-development`).
1. Run `npm run preflight`.
2. Load `.agents/skills/erp-session-orchestrator/SKILL.md` and `.agents/skills/erp-financial-invariants/SKILL.md`.
3. Read `docs/superpowers/plans/2026-12-02-world-stage-erp/EXECUTION_STATE.md` and ONLY `docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_01_POSTGRES_RLS_SCALE_AND_ASYNC_CORE.md`.
4. Use `implementer-pro` for Task 1 (PostgreSQL RLS & cubes migration) and `implementer` for Tasks 2–4; max 1 active implementer + sequential `spec-reviewer` -> `code-reviewer`.
5. Commit atomically and update `EXECUTION_STATE.md` after every task. Stop cleanly after Task 2 or at ~65% context with an updated fresh-session resume prompt.
```

---

## Task Breakdown

### Task 1: PostgreSQL `FORCE ROW LEVEL SECURITY` + `withTenantContext` (`implementer-pro`)

**Files:**

- Create: `server/migrations/0039_tenant_rls_policies.up.sql` & `.down.sql`
- Modify: `server/src/db/transaction.ts`, `server/src/db/pool.ts`, `server/src/auth/context.ts`
- Test: `server/tests/integration/tenantRls.test.ts`

**Interfaces:**

- Produces `withTenantContext<T>(pool: Pool, ctx: { companyId: string; organisationId: string }, fn: (client: PoolClient) => Promise<T>): Promise<T>` issuing `SELECT set_config('app.current_company_id', $1, true), set_config('app.current_organisation_id', $2, true)` inside a transaction.
- Enables `ALTER TABLE ... ENABLE ROW LEVEL SECURITY; ALTER TABLE ... FORCE ROW LEVEL SECURITY;` on every `company_id`-scoped table with non-superuser app role support and strict `company_id = nullif(current_setting('app.current_company_id', true), '')::uuid` policy.

**Steps:**

- [ ] **Step 1 (RED):** Write integration test proving an unfiltered `SELECT count(*) FROM journals` inside Tenant A's `withTenantContext` returns `0` Tenant B rows, and running outside `withTenantContext` fails closed (`0` rows).
- [ ] **Step 2 (GREEN):** Implement migration `0039`, `withTenantContext`, and wire Fastify company-scoped routes.
- [ ] **Step 3:** Run `npx vitest run server/tests/integration/tenantRls.test.ts server/tests/integration/migrations.test.ts` -> PASS.
- [ ] **Step 4:** Commit: `feat(security): enforce PostgreSQL FORCE RLS and transaction-scoped tenant context`.

---

### Task 2: Trigger-Maintained `account_period_balances` Cubes & >1,000-Asset Batching (`implementer`)

**Files:**

- Create: `server/migrations/0040_account_period_balances.up.sql` & `.down.sql`
- Modify: `server/src/reports/common.ts:447-517` (`loadAccountBalances` reads closed/prior period cubes + current partial-period delta)
- Modify: `server/src/ledger/fixedAssetService.ts` (post summarized GL lines grouped by `(depreciation_expense_account_id, accumulated_depreciation_account_id, branch_id)` linked to `fixed_asset_movements` so `> 1,000` assets never hit `MAX_JOURNAL_LINES = 2000`)
- Test: `server/tests/integration/periodCubesAndAssetScale.test.ts`

**Steps:**

- [ ] **Step 1 (RED):** Test bit-for-bit equality between `loadAccountBalances` cube path and raw full-history SQL across posted, reversed, and branch-scoped journals; test 2,500-asset monthly depreciation posting in one atomic run.
- [ ] **Step 2 (GREEN):** Implement `0040` migration (with idempotent backfill + trigger on journal status transition), update `common.ts` and `fixedAssetService.ts`.
- [ ] **Step 3:** Run `npx vitest run server/tests/integration/periodCubesAndAssetScale.test.ts server/tests/integration/reports.test.ts` -> PASS.
- [ ] **Step 4:** Commit & checkpoint `EXECUTION_STATE.md` _(Session Split Point)_.

---

### Task 3: Transactional Postgres Async Job Queue (`pg-boss`) & Worker Runner (`implementer`)

**Files:**

- Modify: `server/package.json` (add `pg-boss`)
- Create: `server/src/jobs/queue.ts`, `server/src/jobs/worker.ts`, `server/src/jobs/handlers/exportJob.ts`
- Modify: `server/src/config.ts`, `server/src/app.ts`
- Test: `server/tests/integration/jobQueue.test.ts`

**Interfaces:**

- Produces `enqueueTenantJob(client, { queue, companyId, organisationId, payload, singletonKey })` and `GET /api/v1/companies/:companyId/jobs/:jobId` polling endpoint with tenant scoping and retry/dead-letter handling.

**Steps:**

- [ ] **Step 1 (RED):** Test enqueueing an async report export job inside a transaction, verifying rollback discards the job and commit executes it with status transitions (`QUEUED -> RUNNING -> COMPLETED | FAILED`).
- [ ] **Step 2 (GREEN):** Implement `pg-boss` wrapper, worker bootstrap, and job status API.
- [ ] **Step 3:** Run `npx vitest run server/tests/integration/jobQueue.test.ts` -> PASS.
- [ ] **Step 4:** Commit: `feat(platform): add pg-boss transactional job queue and tenant job status API`.

---

### Task 4: S3/R2 Encrypted Document & Evidence Vault (`implementer`)

**Files:**

- Create: `server/migrations/0041_attachments_vault.up.sql` & `.down.sql`
- Create: `server/src/storage/objectStore.ts` (S3-compatible + local dev disk adapter with SHA-256 checksum & MIME/size validation), `server/src/storage/attachmentService.ts`, `server/src/routes/attachments.ts`
- Modify: `server/src/db/schema.ts`, `server/src/app.ts`
- Test: `server/tests/integration/attachments.test.ts`

**Interfaces:**

- `POST /api/v1/companies/:companyId/attachments` (upload/presign, max 15 MiB, PDF/PNG/JPEG/CSV/XML allowlist, SHA-256 dedupe), `GET /api/v1/companies/:companyId/attachments/:id/download` (tenant RLS + permission-checked streaming), `POST /api/v1/companies/:companyId/attachments/:id/link` (link to `journal`, `sales_document`, `purchase_document`, `bank_statement_line`, `fixed_asset`).

**Steps:**

- [ ] **Step 1 (RED):** Test upload, SHA-256 verification, invalid MIME rejection, cross-tenant `404` isolation, and multi-file linking to a purchase bill.
- [ ] **Step 2 (GREEN):** Implement `0041`, `objectStore.ts`, `attachmentService.ts`, and `routes/attachments.ts`.
- [ ] **Step 3:** Run Phase 01 Gate: `npm run typecheck` ; `npm run lint` ; `npm run test:server` ; `npm run drill:backup-restore`.
- [ ] **Step 4:** Dispatch `final-reviewer`, commit, and update `EXECUTION_STATE.md` pointing to **Phase 02**.
