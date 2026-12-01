# Fintuity ERP — World-Stage Engineering & Agent Operating Directives

## 1. Mission & Product Posture

Fintuity ERP is evolving from its Bangladesh double-entry accounting baseline into a **world-stage, multi-currency, multi-jurisdiction cloud ERP** built on a PostgreSQL immutable ledger, Fastify 5 API, pluggable country localization packs (with Bangladesh as Pack #1), and the **Fintuity Precision OS (V3)** workstation UI.

- **Single Source of Progress:** Read [EXECUTION_STATE.md](docs/superpowers/plans/2026-12-02-world-stage-erp/EXECUTION_STATE.md) and run `npm run preflight` at the start of every engineering session.
- **Zero Hallucination:** Consult `context7-mcp` only when uncertain about version-specific Fastify 5, Drizzle ORM, React 18, TanStack Query v5, or Zod 4 syntax.
- **Verification Before Claims:** Never claim completion without running targeted tests first, followed by `npm run typecheck`, `npm run lint`, `npm test`, and `npm run test:server` (plus browser QA for UI work).

---

## 2. Context-Window, Token & Subagent Discipline

Long multi-phase builds fail when sessions bloat context or exhaust model quota. Follow these rules strictly:

1. **One-Call Boot:** Run `npm run preflight` first, then read **only** `EXECUTION_STATE.md` and the active phase prompt file under `docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/`. Never pre-read future phases.
2. **Windowed Reads Only:** Cap `read_file` to `<= 200` lines per call. Search symbols/line numbers first before opening any file `> 400` lines.
3. **Single-Skill Ceiling (No Stacking):** Load **at most one** primary domain skill per step. Never stack overlapping UI skills (`impeccable` + `ui-ux-pro-max` + `frontend-design`) upfront.
4. **Subagent Tiering & Anti-429 Guard:**
   - Never run more than **1 active implementer subagent** at a time (`Workspace: "inherit"`). Never spawn 3+ concurrent `Pro`/`inherit` workers.
   - Tier by task complexity (`superpowers:subagent-driven-development`): `implementer-flash` (single-file/mechanical), `implementer` (standard multi-file TDD), `implementer-pro` (architecture/migrations/stuck fix rounds 4–5). Run `spec-reviewer` -> `code-reviewer` sequentially after each commit.
   - Pass exact `PlanPath:StartLine-EndLine`, `BASE` SHA, and interface signatures to subagents — never paste full plan files.
5. **Atomic Checkpoints:** Commit after every task, update `EXECUTION_STATE.md`, and proactively hand off to a fresh session at ~65% context or after 2–3 tasks.

---

## 3. UI/UX Standard — Fintuity Precision OS (V3)

The legacy _Quiet Ledger 6.1 Terra_ visual style (dark navy grid sidebar, greenish-sage paper, Georgia italic display headers, rotated diamond ornaments, dark cash hero banners, 16 flat nav items, and `?tab=` query-param routing) is **retired**.

Every frontend screen must follow [DESIGN.md](DESIGN.md) and `.agents/skills/erp-workstation-ux/SKILL.md`:

- **Operate-Mode Clarity:** Pure white `#FFFFFF` work surface, cool alabaster `#F7F8FA` collapsible rail (`232px` / `60px`), crisp `1px` `#E5E7EB` hairlines, calibrated Obsidian Dark (`.dark`), and WCAG AAA High Contrast (`.hc`). Color communicates **financial state and primary action only**.
- **Typography & Numeric Rigor:** Single workhorse sans (`Inter Variable` / `Plus Jakarta Sans Variable` + `Hind Siliguri` / `Noto Sans Bengali` + Arabic RTL-ready), fixed compact `rem` scale (`>= 12px` floor), strict `tabular-nums lining-nums`, zero monospace fonts, and zero editorial display serifs in Operate UI.
- **Data Reliability:** TanStack Query v5 caching, real nested URLs, server-aggregated KPI endpoints (zero client `.reduce()` over `{ limit: 100 }` slices and zero silent `0.00` fallbacks on API errors), virtualized `DataGrid` with skeleton rows, and slide-over drawers before modals.
- **Purity Guard:** Never introduce `lv-*` classes or `LedgerVault` strings (`tests/design-system-purity.test.ts`).

---

## 4. Core Financial, Database & Security Invariants

Every backend change must obey `.agents/skills/erp-financial-invariants/SKILL.md`:

- **Integer Minor Units (`BigInt`):** Zero floating-point money. Support ISO 4217 exponents (`0`, `2`, `3`, `4`) as the schema evolves from `*_poisha` to multi-currency minor units.
- **Tenant Defense-in-Depth:** Execute tenant queries inside `withTenantContext` (`SET LOCAL app.current_company_id`) backed by PostgreSQL `FORCE ROW LEVEL SECURITY`.
- **Idempotency & Fail-Closed Privacy:** Verify `Idempotency-Key` + canonical SHA-256 request payload hashes (`409 IDEMPOTENCY_KEY_CONFLICT` on drift). Sensitive PII routes (Payroll) default `includeSensitivePii = false`.
- **Zero Hardcoded COA or Country Rules:** Classify IFRS 18 lines and notes via structured `accounts` metadata; isolate country statutory logic inside `CountryLocalizationPack` modules (`@fintuity/pack-bd`, etc.).
- **Safe Migrations & Scale:** Expand-migrate-contract with tested `.down.sql` rollbacks, `account_period_balances` cubes (no `O(N)` full-history scans), and `pg-boss` background jobs for heavy operations.

---

## 5. Lean Intent-to-Skill Routing Matrix

Load **one** primary skill matching the active task:

| Task / Intent                                     | Primary Skill / Tool                                                       | Action Rule                                                                                                  |
| :------------------------------------------------ | :------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| **Start / resume any roadmap phase**              | `erp-session-orchestrator`                                                 | Run `npm run preflight`, read `EXECUTION_STATE.md` + active phase prompt only.                               |
| **Frontend redesign, layouts, tokens, UX**        | `erp-workstation-ux` (plus `impeccable` Operate rules)                     | Enforce `DESIGN.md` V3 tokens, TanStack Query, nested routes, zero silent zeroes.                            |
| **Visual / a11y / responsive UI verification**    | `erp-browser-qa` + `chrome-devtools`                                       | Run `impeccable detect --json`, verify `1440/768/375`, Light/Dark/`.hc`, EN/BN/RTL, keyboard & error states. |
| **Ledger, tax, FX, migrations, RLS, idempotency** | `erp-financial-invariants` or `supabase-postgres-best-practices`           | Enforce `BigInt`, RLS, payload-hashed idempotency, period cubes, safe `.down.sql`.                           |
| **Complex bug, regression, failing test**         | `superpowers:systematic-debugging`                                         | Trace root cause in code/logs before editing; pin with a failing test first.                                 |
| **Multi-task feature / phase execution**          | `superpowers:subagent-driven-development` or `superpowers:executing-plans` | Max 1 active implementer; sequential `spec-reviewer` -> `code-reviewer`; commit per task.                    |
| **Version-specific framework syntax**             | `context7-mcp`                                                             | Narrow targeted lookup for Fastify 5, Drizzle, React, TanStack Query, or Zod 4.                              |
| **Heavy context / approaching session limit**     | `caveman` + `EXECUTION_STATE.md`                                           | Compress output, commit current task, update resume block, recommend fresh session or `/compact`.            |
