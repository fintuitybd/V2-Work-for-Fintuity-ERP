# Phase 02 — Frontend Redesign Foundation (`Fintuity Precision OS V3` + TanStack Query + 6-Hub Shell)

**Target Sessions:** 2 sessions (`4` atomic tasks; checkpoint after Task 2).  
**Primary Domain Skill:** `.agents/skills/erp-workstation-ux/SKILL.md` (plus `.agents/skills/erp-browser-qa/SKILL.md` at Phase Gate).  
**Prerequisites:** `PHASE_01` marked `DONE` in `EXECUTION_STATE.md`.

---

## Ready-to-Paste Session Launch Prompt

```text
Execute PHASE_02 (Frontend Redesign Foundation — Fintuity Precision OS V3) using Superpowers (`subagent-driven-development`).
1. Run `npm run preflight`.
2. Load `.agents/skills/erp-session-orchestrator/SKILL.md` and `.agents/skills/erp-workstation-ux/SKILL.md`.
3. Read `DESIGN.md`, `docs/superpowers/plans/2026-12-02-world-stage-erp/EXECUTION_STATE.md`, and ONLY `docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_02_FRONTEND_ARCHITECTURE_AND_DESIGN_SYSTEM_V3.md`.
4. Do NOT preserve Quiet Ledger 6.1 Terra styling (no dark navy grid sidebar, no sage paper, no Georgia italic headings, no diamond ornaments). Build the clean Precision OS V3 Operate-mode shell and primitives.
5. Max 1 active implementer + sequential `spec-reviewer` -> `code-reviewer`. Commit and update `EXECUTION_STATE.md` after every task. Stop cleanly after Task 2 or ~65% context.
```

---

## Task Breakdown

### Task 1: Backend Aggregated `/dashboard/snapshot` Endpoint & TanStack Query v5 Client Setup (`implementer`)

**Files:**

- Create: `server/src/reports/dashboardSnapshotService.ts`, `server/src/routes/dashboard.ts`
- Modify: `server/src/app.ts`
- Modify: `package.json` (install `@tanstack/react-query`, `@tanstack/react-virtual`, `@radix-ui/react-dialog`, `@radix-ui/react-popover`, `@radix-ui/react-dropdown-menu`, `@fontsource-variable/inter`)
- Create: `src/query/queryClient.ts`, `src/query/keys.ts`
- Modify: `src/ErpShell.tsx` (wrap `ProductionShell` in `QueryClientProvider`)
- Test: `server/tests/integration/dashboardSnapshot.test.ts`, `tests/query-client.test.ts`

**Interfaces:**

- `GET /api/v1/companies/:companyId/dashboard/snapshot` returns `{ kpis: { totalCashMinor, arReceivableMinor, arOverdueMinor, apPayableMinor, apDueThisWeekMinor, netCashFlowMtdMinor }, inbox: { pendingApprovalsCount, unmatchedBankLinesCount, overdueInvoicesCount, upcomingFilingsCount }, closeProgress: { periodCode, checksPassed, checksTotal, status }, sourceStatus }` in **1 SQL-backed call** (replaces the 19-request frontend waterfall; explicitly returns per-section error markers instead of silent zeroes).

**Steps:**

- [ ] **Step 1 (RED):** Test `/dashboard/snapshot` accuracy, permission filtering, and partial-source degraded reporting.
- [ ] **Step 2 (GREEN):** Implement snapshot service/route and install/wire TanStack Query v5 with company-scoped cache invalidation on company switch.
- [ ] **Step 3:** Run `npx vitest run server/tests/integration/dashboardSnapshot.test.ts tests/query-client.test.ts` -> PASS.
- [ ] **Step 4:** Commit: `feat(platform,ui): add /dashboard/snapshot API and TanStack Query v5 client`.

---

### Task 2: Replace CSS Tokens with `Fintuity Precision OS (V3)` (`DESIGN.md`) (`implementer`)

**Files:**

- Modify: `src/main.tsx` (import `@fontsource-variable/inter`)
- Modify: `src/index.css` (replace Quiet Ledger 6.1 Terra palette, remove `.ql-terra-sidebar-texture`, `.ql-terra-diamond`, `.ql-terra-serif`, `.ql-terra-cash-panel` decorative overrides; remap `--ql-*` tokens cleanly to Precision OS V3 Light `#FFFFFF`/`#F7F8FA`/`#111827`/`#2563EB`, Obsidian Dark `#0B0D11`/`#151922`, High Contrast `.hc`; tighten radii `6px`/`10px`/`12px`; enforce `>= 12px` floor & logical RTL-safe helpers)
- Modify: `tailwind.config.js` (ensure `rounded-ql-card` resolves cleanly and workhorse sans stack leads with `Inter Variable`)
- Test: `tests/design-system-purity.test.ts`

**Steps:**

- [ ] **Step 1:** Verify `tests/design-system-purity.test.ts` passes before and after edit; inspect `src/index.css` for any `< 12px` font sizes or Terra decorative classes.
- [ ] **Step 2:** Implement Precision OS V3 tokens and clean utility primitives in `src/index.css` and `tailwind.config.js`.
- [ ] **Step 3:** Run `npx vitest run tests/design-system-purity.test.ts` and `.agent\skills\impeccable\scripts\impeccable.cmd detect --json src/index.css src/shell` (must return `[]`).
- [ ] **Step 4:** Commit & checkpoint `EXECUTION_STATE.md` _(Session Split Point)_.

---

### Task 3: New 6-Hub Precision Shell, `48px` TopBar, Nested Routing & Universal `⌘K` (`implementer`)

**Files:**

- Modify: `src/shell/navigation.ts` (consolidate 16 flat links into **6 Focused Hubs**: `Command Center`, `Sales`, `Purchases`, `Banking`, `Accounting`, `People & Reports` + bottom `Settings`; add canonical nested routes + backwards-compatible redirects for old `?tab=` URLs)
- Modify: `src/shell/AppSidebar.tsx` (cool alabaster `#F7F8FA` / obsidian `#11141B` collapsible `232px/60px` rail, compact `13px` items, clean Entity Switcher at top, zero dark-navy grid texture)
- Modify: `src/shell/AppTopBar.tsx` (slim `48px` sticky bar: Breadcrumb | `⌘K` Command/Record Search trigger | Currency/Period pill | `+ New` Quick-Create Popover | User/Theme/Locale menu)
- Modify: `src/shell/CommandPalette.tsx` (upgrade to search navigation, quick actions, AND live server records — invoices, bills, journals, customers, accounts)
- Modify: `src/shell/ProductionShell.tsx` (real nested `<Routes>` + `<Outlet>` layout)
- Test: `tests/navigation.test.ts`, `tests/shell-render.test.ts`

**Steps:**

- [ ] **Step 1 (RED):** Update/add tests asserting 6-hub navigation grouping, legacy `?tab=` alias redirects, `+ New` quick-create popover accessibility, and `⌘K` keyboard navigation.
- [ ] **Step 2 (GREEN):** Build the redesigned shell components and nested route structure.
- [ ] **Step 3:** Run `npx vitest run tests/navigation.test.ts tests/shell-render.test.ts` -> PASS.
- [ ] **Step 4:** Commit: `feat(ui): ship Precision OS V3 6-hub shell, 48px topbar, and nested routing`.

---

### Task 4: Core Precision Primitives (`DataGrid`, `SlideOverDrawer`, `KpiStrip`, `Skeletons`) (`implementer`)

**Files:**

- Create: `src/components/precision/DataGrid.tsx` (virtualized via `@tanstack/react-virtual`, sticky headers, column visibility/sorting, multi-row bulk checkbox bar, layout-matched skeleton rows, explicit error/retry state, keyboard `↑`/`↓`/`Enter`)
- Create: `src/components/precision/SlideOverDrawer.tsx` (Radix Dialog portal, `480px`/`640px` right slide-over, `Esc` focus return, `200ms` transition)
- Create: `src/components/precision/KpiStrip.tsx` (4-metric flat hairline strip with explicit degraded state — never renders `0.00` on error)
- Create: `src/components/precision/StatusPill.tsx` (standardized semantic pills across the entire ERP)
- Test: `tests/precision-primitives.test.ts`

**Steps:**

- [ ] **Step 1 (RED):** Write component tests for 500-row virtualized `DataGrid` bulk selection, skeleton state, forced-error state in `KpiStrip`, and `SlideOverDrawer` focus trap + `Esc` dismissal.
- [ ] **Step 2 (GREEN):** Implement the 4 shared Precision OS V3 primitives.
- [ ] **Step 3:** Run Phase 02 Gate: `npm run typecheck` ; `npm test` ; `npm run build` ; `npm run check:bundle` ; `.agent\skills\impeccable\scripts\impeccable.cmd detect --json src/shell src/components/precision` -> `[]`. Run `.agents/skills/erp-browser-qa/SKILL.md` live check on `/app`.
- [ ] **Step 4:** Dispatch `final-reviewer`, commit, and update `EXECUTION_STATE.md` pointing to **Phase 03A**.
