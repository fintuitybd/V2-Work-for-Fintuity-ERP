# Fintuity ERP — Design System (`DESIGN.md`)

**System Name**: **Quiet Ledger — 6.1 Terra Edition**  
**Canonical Tokens & CSS**: [src/index.css](src/index.css) · [tailwind.config.js](tailwind.config.js)

---

## 1. Visual Philosophy & Aesthetic Direction

- **Precision Meets Warm-Sage Architectural Craft**: Quiet Ledger (6.1 Terra) pairs calm editorial restraint — generous breathing room, hairline structural grids, crisp `>= 12px` typography, and tabular lining figures — with tactile depth: warm-sage ambient radial lighting, multi-layered ocean shadows (`--ql-shadow-card`, `--ql-shadow-card-hover`), frosted translucent top chrome (`backdrop-blur-md`), and fluid transitions (`cubic-bezier(0.16, 1, 0.3, 1)`).
- **Signature Ocean Chrome vs. Warm-Sage Canvas**:
  - Persistent navigation (`AppSidebar` with `.ql-terra-sidebar-texture`), `/login` showcase (`.ql-auth-panel`), and flagship treasury hero cards (`.ql-terra-cash-panel`) use **Deep Ocean Navy (`#071F36` – `#0A2B54`)** paired with **Bengal Teal (`#0A8172` / `#0FAE9A` / `#26CFB9`)** to anchor authority and hierarchy.
  - Analytical and transactional surfaces rest on **Warm Sage Paper (`#F3F6F3`)** and **Crisp White Surfaces (`#FFFFFF`)** with **Deep Slate-Teal Ink (`#142E3A`)** and **Warm Sand (`#F2EEE3`)** highlights in Light mode, or calibrated **Deep Ocean Slate (`#07121C` / `#0B1A27`)** in Dark mode.
- **Zero Console / Terminal Aesthetic**: No typewriter, courier, or coding monospace fonts appear anywhere in the user interface — neither on amounts, dates, voucher numbers, keyboard shortcuts, nor audit IDs. All numeric cells and badges use `.ql-num` / `.ql-money` with `tabular-nums lining-nums`.

---

## 2. Color Tokens (WCAG 2.2 AA Enforced)

| Token                                | Light Mode RGB / Hex                            | Dark Mode RGB / Hex                | Role                                                           |
| ------------------------------------ | ----------------------------------------------- | ---------------------------------- | -------------------------------------------------------------- |
| `--ql-paper`                         | `243 246 243` (`#F3F6F3`)                       | `7 18 28` (`#07121C`)              | Warm-sage architectural canvas                                 |
| `--ql-surface`                       | `255 255 255` (`#FFFFFF`)                       | `11 26 39` (`#0B1A27`)             | Primary card & dialog surface                                  |
| `--ql-surface-muted`                 | `246 249 246` (`#F6F9F6`)                       | `16 36 52` (`#102434`)             | Inset wells, table headers, secondary chips                    |
| `--ql-border` / `--ql-border-strong` | `226 233 229` (`#E2E9E5`) / `#BDCBC4`           | `33 59 74` (`#213B4A`) / `#4A6E80` | Crisp hairlines & structural grid borders                      |
| `--ql-brand`                         | `10 43 84` (`#0A2B54`)                          | `64 224 208` (`#40E0D0`)           | Primary actions, brand identity, sidebar base (`#071F36`)      |
| `--ql-accent`                        | `10 129 114` (`#0A8172`)                        | `60 221 197` (`#3CDDC5`)           | Live ledger dots, active focus, geometric diamond (`#0FAE9A`)  |
| `--ql-ink`                           | `20 46 58` (`#142E3A`)                          | `234 245 245` (`#EAF5F5`)          | High-contrast slate-teal body & numerical figures              |
| `--ql-ink-muted` / `-subtle`         | `#55696C` (`>= 5.5:1`) / `#5F7275` (`>= 4.8:1`) | `#AFC7CB` / `#8EABB1`              | Supporting descriptions & metadata (`>= 4.8:1` contrast)       |
| `--ql-sand` / `--ql-sand-ink`        | `242 238 227` (`#F2EEE3`) / `#746342`           | `44 39 28` (`#2C271C`) / `#EBDAB3` | Warm sand archival badges & KPI icon accents (`ql.sand`)       |
| `--ql-success`                       | `10 129 114` (`#0A8172`)                        | `110 231 183` (`#6EE7B7`)          | Balanced `Dr = Cr`, cleared filings, settled invoices          |
| `--ql-warning`                       | `169 109 22` (`#A96D16`)                        | `251 191 36` (`#FBBF24`)           | Approaching VAT/TDS deadlines, unposted drafts                 |
| `--ql-danger`                        | `176 69 58` (`#B0453A`)                         | `253 164 175` (`#FDA4AF`)          | Terracotta rose overdue statutory alerts & unbalanced journals |

**High Contrast Mode (`.hc`)**: Forces pure `#000000` / `#FFFFFF` ink & canvas, `1.5px`–`2px` solid borders, solid panel overrides on `.ql-terra-cash-panel` / `.ql-auth-panel` / `.ql-terra-sidebar-texture`, and removes translucent blurs (`[.hc_&]:backdrop-blur-none`). Always use `[.hc_&]:` (never an invalid `hc:` Tailwind prefix).

---

## 3. Typography, Bangla Safety & Numeric Discipline

- **Primary Sans Stack**: `'Plus Jakarta Sans Variable'`, `'Plus Jakarta Sans'`, `'Manrope Variable'`, `'Manrope'`, `'Hind Siliguri'`, `'Noto Sans Bengali'`, `system-ui`, `sans-serif`.
- **Zero Monospace Rule**: Both `font-mono` / `ql-mono` in Tailwind and `code, kbd, samp` in `src/index.css` map directly to the primary Plus Jakarta Sans / Manrope stack with `'tnum' 1, 'lnum' 1` enabled. Components should prefer `.ql-num` / `.ql-money` rather than `font-mono`.
- **Bangla (`bn-BD`) Script Safety**: Uses self-hosted `Noto Sans Bengali` & `Hind Siliguri` with generous leading (`1.75` body, `1.45` headings). Under `html[lang='bn-BD']`, `.italic` resets to `font-style: normal`, `.uppercase` resets `letter-spacing: 0`, `.ql-terra-eyebrow` clears `text-transform` & `letter-spacing`, and `.ql-terra-serif` / `.ql-terra-count` use upright `Hind Siliguri` (`font-weight: 600`) instead of `Georgia` italic. Avoid raw `uppercase tracking-*` on dynamic Bangla text.
- **Tabular Financial Figures**: `.ql-money`, `.ql-num`, `time`, `[data-money]` enforce `font-variant-numeric: tabular-nums lining-nums` so BDT columns (`৳ 1,24,500.00`) align vertically without monospace styling.
- **Minimum Type Floor**: All UI body, badge, table header, kbd, and metadata copy must remain `>= 12px`.

---

## 4. Materiality, Terra Primitives & Motion

- **Radii**: Controls `8px` (`--ql-radius-control`), Cards `14px` (`--ql-radius-card`, `rounded-ql`), Modals `16px` (`--ql-radius-modal`, `rounded-ql-modal`), Pills `9999px`.
- **Shadows & Badges**: Calm architectural elevation (`--ql-shadow-card`, `--ql-shadow-card-hover`, `--ql-shadow-popover`, `--ql-shadow-brand`) plus `.ql-badge-accent` (`bg-ql-accent-soft text-ql-accent`) alongside `.ql-badge-{neutral,brand,success,warning,danger,info}`.
- **6.1 Terra Architectural Primitives (`src/index.css`)**:
  - `.ql-terra-diamond` & `.ql-terra-eyebrow`: `6px` rotated 45° `#0FAE9A` diamond paired with `12px` bold tracked section eyebrows (`.ql-terra-eyebrow` clears uppercase/tracking under `bn-BD`).
  - `.ql-terra-serif` & `.ql-terra-count`: `Georgia` editorial italic phrase accent and `30px` priority numeral (switching cleanly to upright `Hind Siliguri` in `bn-BD`).
  - `.ql-terra-cash-panel`: Deep ocean hero panel (`linear-gradient(118deg, #09283f 0%, #0b3048 68%, #0d3a4b 100%)`) with crisp white typography and `.hc` solid surface fallback.
  - `.ql-terra-sidebar-texture`: Deep `#071F36` navigation rail with subtle 24px top grid fade (`#000000` solid fallback in `.hc`).
  - `.ql-terra-stat-grid`, `.ql-terra-divider`, `.ql-terra-live-dot`: Divided hairline KPI strip, `1px` vertical separator, and `6px` teal status dot.
  - `.ql-apple-card`, `.ql-brand-gradient`, `.ql-auth-panel`: Interactive cards (`14px` radius), `#071F36 -> #0A2B54 -> #0A8172` gradient, and `.ql-auth-panel` architectural showcase.
  - **Frosted Glass Chrome**: Sticky `AppTopBar` uses `bg-ql-paper/90 dark:bg-ql-surface/85 backdrop-blur-md` (`backdrop-blur-none` in `.hc`).
- **Fluid Motion**: Standard ease `cubic-bezier(0.16, 1, 0.3, 1)` (`--ql-motion-fast: 140ms`, `--ql-motion-base: 220ms`), `.ql-fluid-enter` (`280ms`), honoring `@media (prefers-reduced-motion: reduce)` and `[data-motion='OFF']`.

---

## 5. Sidebar & Elevation Anti-Slop Rules

- **Quiet Dark Sidebar Active State**: The persistent workspace rail (`#071F36` via `.ql-terra-sidebar-texture`) must NEVER render solid neon turquoise active pills (`bg-[#00B9A8]`) with black text, glowing box-shadows, decorative `[BD]` green jurisdiction pills, pulsing dots, or heavy blue borders. Active links use `border-white/[0.08] bg-white/[0.09]` with a `3px` `#26CFB9` left rail; section dividers use `border-white/[0.08]`.
- **Clean Elevation Without Chrome Decoration**: Cards use `rounded-ql` (`14px`) with `--ql-shadow-card` / `--ql-shadow-card-hover`, never colored cyan hover drop-shadows, stacked rainbow top bars across white cards, or console/monospace typography.
