---
name: erp-workstation-ux
description: Use when building, redesigning, auditing, or refactoring any Fintuity ERP frontend screen, shell, navigation, table, form, drawer, or visual token under the Fintuity Precision OS V3 design system.
---

# ERP Workstation UX — Fintuity Precision OS (V3)

Operate-mode design and frontend engineering contract for Fintuity ERP. The tool must disappear into the financial task with Linear/Ramp/Stripe-level clarity and velocity.

## 1. Visual World Contract (Replacement World)

**Retired Anti-Reference (DO NOT USE):** Old *Quiet Ledger 6.1 Terra* visual quirks — heavy dark-navy grid-textured sidebars (`#071F36`), greenish-sage paper (`#F3F6F3`), Georgia italic editorial headings, rotated diamond ornaments, dark ocean cash hero banners, marketing-style greetings, 16 flat sidebar links, and `?tab=...` query-param soup.

**Active Visual System (`DESIGN.md`):**
- **Light Mode:** `#FFFFFF` primary work surface, `#F7F8FA` alabaster collapsible rail (`232px` expanded / `60px` collapsed), `#F9FAFB` inset toolbars & table headers, `1px` `#E5E7EB` crisp hairlines, `#111827` primary ink, `#4B5563` secondary, `#6B7280` muted.
- **Dark Mode (Obsidian):** `#0B0D11` canvas, `#11141B` rail, `#151922` surface, `#232936` hairlines, `#F3F4F6` crisp ink.
- **High Contrast (`.hc`):** Pure `#000000` / `#FFFFFF`, `1.5px–2px` solid borders, zero backdrop blur.
- **Accent Discipline:** Primary action `#0F172A`, focus/selection `#2563EB`, semantic state pills ONLY (Emerald `#059669` posted/paid, Amber `#D97706` pending/due, Crimson `#DC2626` overdue/error, Slate `#64748B` draft). Never decorate neutral cards with accent washes.
- **Typography:** Single workhorse sans (`Inter Variable` / `Plus Jakarta Sans Variable` + `Hind Siliguri` / `Noto Sans Bengali` + Arabic RTL-ready). Fixed `rem` scale (`12px` meta/headers, `13px` dense grid cells, `14px` body/controls, `16px` section, `20px` page title). Strict `tabular-nums lining-nums` on every number/date/code. Minimum floor `>= 12px`. Zero monospace fonts.

## 2. Information Architecture & State Rules

- **6-Hub Navigation + `48px` TopBar:** `Command Center` (`/app`), `Sales`, `Purchases`, `Banking`, `Accounting`, `People & Reports`, plus bottom `Settings`. TopBar houses Breadcrumb, universal `⌘K` Command/Record Search, Entity/Currency Switcher, `+ New` quick-create popover, and User/Theme/Locale menu.
- **Real Nested Routes:** Use canonical paths (`/app/sales/invoices/:id`) instead of `?tab=` query hacks.
- **Server-State Caching:** Use TanStack Query v5 (`@tanstack/react-query`) for all reads/mutations. Ban raw `useEffect` multi-endpoint waterfalls.
- **Zero Silent Zeroes or Client-Side Truncation:** Never `.catch(() => [])` into `0.00` KPIs and never `.reduce()` paginated slices (`{ limit: 100 }`). All KPIs must come from dedicated SQL summary endpoints with explicit degraded/retry banners on failure.

## 3. High-Velocity Operator Ergonomics

- **Virtualized `DataGrid`:** Sticky headers/columns, saved filter presets, bulk checkbox bar, layout-matched skeleton rows (never centered spinners).
- **Drawers Before Modals:** Use right-hand `SlideOverDrawer` for document inspection, quick receipt/payment recording, and GL drill-down. Reserve dialogs strictly for destructive confirmations.
- **Split-Screen AP/AR Coding:** Side-by-side zoomable PDF/image viewer + keyboard-first coding lines (`Tab`/`Enter`/`Esc`).
- **Motion & Script Safety:** `150–200ms` state-only transitions; use CSS logical properties (`ms-*`, `me-*`, `ps-*`, `pe-*`) for RTL readiness and `line-height: 1.75` (no italic/tracking) for `bn-BD`.
- **Purity Guard:** Never introduce `lv-*` classes or `LedgerVault` strings (`tests/design-system-purity.test.ts`).
