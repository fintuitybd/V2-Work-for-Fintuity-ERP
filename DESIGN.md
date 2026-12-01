# Fintuity ERP — Design System (`DESIGN.md`)

**System Name:** **Fintuity Precision OS — V3 (Operate-Mode Redesign)**  
**Canonical Tokens & CSS (Target Phase 02):** [src/index.css](src/index.css) · [tailwind.config.js](tailwind.config.js)  
**Companion Skill:** [.agents/skills/erp-workstation-ux/SKILL.md](.agents/skills/erp-workstation-ux/SKILL.md)

---

## 1. Visual World & Redesign Mandate

**Fintuity Precision OS (V3)** is a complete ground-up replacement of the previous _Quiet Ledger — 6.1 Terra Edition_ interface. Built for high-velocity accounting, treasury, and operations teams, it follows pure **Operate-mode** discipline inspired by Linear, Ramp, Stripe Dashboard, and Mercury: **the tool disappears into the financial task.**

> [!IMPORTANT]
> **Retired Look (Explicit Anti-Reference — Do Not Preserve or Polish):**
> The previous _Quiet Ledger 6.1 Terra_ aesthetic is permanently retired: heavy dark-navy grid-textured sidebars (`#071F36` / `.ql-terra-sidebar-texture`), greenish-sage paper (`#F3F6F3`), Georgia italic editorial headings (`.ql-terra-serif`), rotated teal diamond ornaments (`.ql-terra-diamond`), oversized dark ocean cash hero panels (`.ql-terra-cash-panel`), marketing greetings (`"Good morning..."`), 16 flat sidebar links, `?tab=` query-param routing, and 2,000+ line scrolling god-pages. Never split the difference into incremental polish on the discarded look.

### Core Visual Principles

1. **Architectural Neutrality Over Decoration:** Crisp white `#FFFFFF` primary work surfaces paired with a calm cool-alabaster `#F7F8FA` navigation rail and `#F9FAFB` inset headers/toolbars. `1px` `#E5E7EB` hairlines define structure cleanly without heavy drop shadows or colored card chrome.
2. **Color Has Only Two Jobs:** (a) the primary action/focus target, and (b) unambiguous financial status (Posted/Paid, Pending Approval, Overdue/Unbalanced, Draft). Everything else stays neutral.
3. **Dense, Scannable Workstation Rhythm:** Fixed, compact `rem` type scale (`12px`–`20px`) with zero oversized marketing heroes so accountants see 15–25 transaction rows above the fold at `1440×900`.
4. **Speed-First Ergonomics:** Every core flow supports keyboard navigation (`⌘K` universal search/actions, `Tab`/`Enter` grid coding, `Esc` drawer dismissal), slide-over drawers before modals, and instant TanStack Query cached transitions.

---

## 2. Color Tokens (WCAG 2.2 AA Enforced Across Light, Dark & `.hc`)

During Phase 02, CSS variables in [src/index.css](src/index.css) remap cleanly to these values (preserving token variable continuity without breaking untouched routes mid-migration, while keeping `0` legacy `lv-*` or `LedgerVault` occurrences per [tests/design-system-purity.test.ts](tests/design-system-purity.test.ts)):

| Semantic Role                         | Token                    | Light Mode (Default)                | Obsidian Dark (`.dark`)               | High Contrast (`.hc`)     |
| :------------------------------------ | :----------------------- | :---------------------------------- | :------------------------------------ | :------------------------ |
| **App Canvas / Rail**                 | `--ql-paper`             | `247 248 250` (`#F7F8FA`)           | `11 13 17` (`#0B0D11`)                | `255 255 255` (`#FFFFFF`) |
| **Primary Work Surface**              | `--ql-surface`           | `255 255 255` (`#FFFFFF`)           | `21 25 34` (`#151922`)                | `255 255 255` (`#FFFFFF`) |
| **Inset / Table Header / Toolbar**    | `--ql-surface-muted`     | `249 250 251` (`#F9FAFB`)           | `17 20 27` (`#11141B`)                | `242 242 242` (`#F2F2F2`) |
| **Structural Hairline**               | `--ql-border`            | `229 231 235` (`#E5E7EB`)           | `35 41 54` (`#232936`)                | `0 0 0` (`#000000`)       |
| **Strong Input / Hover Border**       | `--ql-border-strong`     | `209 213 219` (`#D1D5DB`)           | `55 65 81` (`#374151`)                | `0 0 0` (`#000000`)       |
| **Primary Ink**                       | `--ql-ink`               | `17 24 39` (`#111827`)              | `243 244 246` (`#F3F4F6`)             | `0 0 0` (`#000000`)       |
| **Secondary Ink**                     | `--ql-ink-muted`         | `75 85 99` (`#4B5563`)              | `156 163 175` (`#9CA3AF`)             | `18 18 18` (`#121212`)    |
| **Subtle Metadata Ink**               | `--ql-ink-subtle`        | `107 114 128` (`#6B7280`)           | `124 134 150` (`#7C8696`)             | `32 32 32` (`#202020`)    |
| **Primary Action Button**             | `--ql-brand` / `-hover`  | `15 23 42` (`#0F172A`) / `#1E293B`  | `243 244 246` (`#F3F4F6`) / `#FFFFFF` | `0 0 0` (`#000000`)       |
| **Active Focus & Selection**          | `--ql-accent` / `-soft`  | `37 99 235` (`#2563EB`) / `#EFF6FF` | `96 165 250` (`#60A5FA`) / `#172554`  | `0 64 180` (`#0040B4`)    |
| **Success (Posted / Paid / `Dr=Cr`)** | `--ql-success` / `-soft` | `5 150 105` (`#059669`) / `#ECFDF5` | `52 211 153` (`#34D399`) / `#064E3B`  | `0 96 48` (`#006030`)     |
| **Warning (Pending / Due Soon)**      | `--ql-warning` / `-soft` | `180 83 9` (`#B45309`) / `#FFFBEB`  | `251 191 36` (`#FBBF24`) / `#451A03`  | `128 48 0` (`#803000`)    |
| **Danger (Overdue / Error)**          | `--ql-danger` / `-soft`  | `220 38 38` (`#DC2626`) / `#FEF2F2` | `248 113 113` (`#F87171`) / `#450A0A` | `153 0 18` (`#990012`)    |

---

## 3. Typography, Numerals & Global Script Safety

- **Single Workhorse Sans Stack:** `'Inter Variable'`, `'Plus Jakarta Sans Variable'`, `'Hind Siliguri'`, `'Noto Sans Bengali'`, `'IBM Plex Sans Arabic'`, `system-ui`, `sans-serif`. Self-hosted fonts only; zero external CDN requests.
- **Fixed Compact Scale (No Fluid `clamp()` Display Headers in Operate UI):**
  - `12px` (`0.75rem`, `leading-4`): Table column headers, status pills, keyboard hints, metadata — **hard minimum floor**.
  - `13px` (`0.8125rem`, `leading-5`): Dense `DataGrid` rows, filter controls, sidebar nav labels.
  - `14px` (`0.875rem`, `leading-5`): Form inputs, buttons, drawer body copy.
  - `16px` (`1rem`, `leading-6`, `font-semibold`): Section & card headers.
  - `20px` (`1.25rem`, `leading-7`, `font-semibold`, `tracking-[-0.015em]`): Page title.
- **Zero Monospace Rule:** Never load or render `JetBrains Mono`, `Courier`, or coding fonts. Apply `.ql-num` / `.ql-money` (`font-variant-numeric: tabular-nums lining-nums`) to all amounts, currencies, codes, dates, and invoice numbers.
- **Multilingual, Bangla (`bn-BD`) & RTL (`ar-*`) Safety:**
  - Under `html[lang='bn-BD']`: enforce `line-height: 1.75` on body copy, strip italic and `letter-spacing` on headings/badges.
  - Use Tailwind CSS logical properties (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`, `text-start`, `text-end`) across all redesigned components so Phase 06 RTL (`dir="rtl"` for Arabic GCC markets) works without rewriting layouts.

---

## 4. Shell Geometry & 6-Hub Information Architecture

Replace the 16-item flat sidebar and heavy top bars with a crisp, predictable desktop workstation frame:

```text
+------------------+---------------------------------------------------------------+
| [F] Entity v     | Breadcrumb      [ ⌘K Search records & actions... ] [+ New] [U] | 48px Sticky TopBar
+------------------+---------------------------------------------------------------+
| Command Center   |  KPI Strip (4 server-aggregated metrics, zero client .reduce) |
| Sales            |---------------------------------------------------------------|
| Purchases        |  Main Work Surface (Virtualized DataGrid | Split PDF+OCR |    |
| Banking          |  Action Inbox | Keyboard Journal Grid)                        |
| Accounting       |                                                               |
| People & Reports |  + Slide-Over Detail / Receipt / Drill-Down Drawer (480–640px)|
| ---------------- |                                                               |
| Settings         |                                                               |
+------------------+---------------------------------------------------------------+
 232px / 60px Rail
```

| Hub Route                            | Nested Sub-Routes (No `?tab=` Soup)                                                      | Purpose                                                                                                           |
| :----------------------------------- | :--------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------- |
| **Command Center** (`/app`)          | `/app`                                                                                   | 4 live SQL KPIs + Actionable Approval/Exception Inbox + Quick Actions + Close Progress Meter.                     |
| **Sales** (`/app/sales/*`)           | `/invoices`, `/orders`, `/quotes`, `/receipts`, `/customers`, `/ageing`                  | Full O2C grid, status tabs, bulk actions, slide-over payment drawer, distraction-free invoice editor.             |
| **Purchases** (`/app/purchases/*`)   | `/inbox`, `/bills`, `/orders`, `/grn`, `/payments`, `/vendors`, `/approvals`             | Split-screen PDF/OCR bill inbox, 3-way match badges, approval queue, payment runs.                                |
| **Banking** (`/app/banking/*`)       | `/accounts`, `/reconcile`, `/transfers`, `/cheques`, `/petty-cash`, `/forecast`          | 1-key (`Enter`/`C`/`T`) bank reconciliation queue, MFS/OpenBanking feeds, cash forecast.                          |
| **Accounting** (`/app/accounting/*`) | `/journals`, `/coa`, `/trial-balance`, `/fixed-assets`, `/inventory`, `/close`, `/audit` | Keyboard spreadsheet journal grid, inventory/WMS, fixed assets & leases, close checklist, audit log.              |
| **People & Reports**                 | `/app/payroll/*`, `/app/reports/*`, `/app/practice/*`                                    | Payroll runs/ESS, Statement Studio (P&L, BS, Cash Flow, Tax) with instant GL drill-down drawer, Practice Cockpit. |
| **Settings** (`/app/settings/*`)     | `/company`, `/tax`, `/team`, `/security`, `/integrations`, `/account`                    | Company profile, localization packs, RBAC/SSO/MFA, API keys/webhooks, personal preferences.                       |

---

## 5. Component & Reliability Standards

- **Radii & Elevation:** Controls `6px` (`--ql-radius-control`), Panels/Cards `10px` (`--ql-radius-card`), Drawers/Modals `12px` (`--ql-radius-modal`). Flat `1px` border hierarchy on resting surfaces; crisp subtle shadow exclusively on floating popovers, command palette, and drawers.
- **Mandatory Interactive States:** Every control implements `default`, `hover`, `active`, `focus-visible` (`2px` `--ql-accent` ring), `disabled`, `loading` (layout-matched skeletons, never blank centered spinners), `empty` (teaches the next action), and `error` (explicit alert banner with `Retry`, never silent `0.00`).
- **Motion:** `150ms` hover/focus, `200ms` drawer/popover transitions (`cubic-bezier(0.16, 1, 0.3, 1)`). Respect `prefers-reduced-motion: reduce`. Zero page-load choreography animations.
- **Overlays:** Use Radix/portal-based popovers and `<dialog>` / `SlideOverDrawer` so dropdowns never clip inside scrollable tables.
