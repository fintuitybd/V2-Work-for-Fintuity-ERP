# Fintuity ERP — Design System (`DESIGN.md`)

**System Name**: **Quiet Ledger** (Apple-Caliber Financial Craft Edition)  
**Canonical Tokens & CSS**: [src/index.css](src/index.css) · [tailwind.config.js](tailwind.config.js) · [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md)

---

## 1. Visual Philosophy & Aesthetic Direction

- **Precision Meets Warmth & Dimensionality**: Enterprise financial software does not have to feel dry or engineered. Quiet Ledger pairs Apple-caliber restraint — generous negative space, crisp alignment, unmistakable hierarchy — with tactile depth: soft cool-mist ambient radial lighting, specular inner top highlights (`inset 0 1px 0`), multi-layered ocean-navy shadows, frosted glass translucency (`backdrop-filter: blur`), and fluid spring-like transitions (`cubic-bezier(0.16, 1, 0.3, 1)`).
- **Signature Chrome vs. Quiet Data Canvas**:
  - Navigation chrome (`AppSidebar`, `/login` showcase panel, active Close Readiness centerpiece) uses **Deep Ocean Navy (`#072443` – `#082D58`)** accented by **Luminous Bengal Teal (`#007A70` / `#00B9A8`)** to anchor trust, gravity, and brand identity.
  - Analytical & transactional surfaces rest on **Cool Mist (`#F8FAF9`)** and pure white **Elevated Surface (`#FFFFFF`)** cards in Light mode, or calibrated **Deep Slate (`#0B1220` / `#111B2E`)** in Dark mode.
- **Zero Console / Terminal Aesthetic**: No typewriter, courier, or coding monospace fonts appear anywhere in the user interface — neither on amounts, dates, voucher numbers, keyboard shortcuts, nor audit IDs.

---

## 2. Color Tokens (WCAG 2.2 AA Enforced)

| Token | Light Mode RGB / Hex | Dark Mode RGB / Hex | Role |
| --- | --- | --- | --- |
| `--ql-paper` | `#F8FAF9` | `#0B1220` | Ambient workspace canvas with subtle radial depth |
| `--ql-surface` | `#FFFFFF` | `#111B2E` | Primary card & dialog surface |
| `--ql-surface-muted` | `#F1F5F6` | `#18253E` | Subtle table stripes, inset wells, secondary chips |
| `--ql-brand` | `#082D58` | `#2474B5` / `#1D639E` | Primary actions, brand identity, sidebar base |
| `--ql-accent` | `#007A70` | `#00B9A8` | Active focus dots, live ledger status, positive progression |
| `--ql-ink` | `#0B192C` | `#F1F5F9` | High-contrast body & numerical figures |
| `--ql-ink-muted` | `#475569` | `#94A3B8` | Supporting descriptions & metadata (`>= 4.5:1` contrast) |
| `--ql-success` | `#0F766E` / `#15803D` | `#34D399` | Balanced `Dr = Cr`, cleared filings, settled invoices |
| `--ql-warning` | `#B45309` | `#FBBF24` | Approaching VAT/TDS deadlines, unposted drafts |
| `--ql-danger` | `#B91C1C` | `#F87171` | Overdue statutory obligations, unbalanced journal alerts |

**High Contrast Mode (`.hc`)**: Forces crisp borders (`1.5px solid`), pure black/white interactive chrome overrides on gradient surfaces, and removes translucent blurs.

---

## 3. Typography & Numeric Discipline

- **Primary Sans Stack**: `'Plus Jakarta Sans Variable'`, `'Plus Jakarta Sans'`, `'Manrope Variable'`, `'Manrope'`, `'Hind Siliguri'`, `'Noto Sans Bengali'`, `system-ui`, `sans-serif`.
- **Zero Monospace Rule**: Both `font-mono` / `ql-mono` in Tailwind and `code, kbd, samp` in `src/index.css` map directly to the primary Plus Jakarta Sans / Manrope stack with `'tnum' 1, 'lnum' 1` enabled.
- **Bangla (`bn`) Locale**: Uses `Hind Siliguri` (400/600/700) and `Noto Sans Bengali` paired seamlessly with generous line-height (`1.6`).
- **Tabular Financial Figures**: `.ql-money`, `.ql-num`, `time`, `code`, `kbd`, `[data-money]` enforce `font-variant-numeric: tabular-nums lining-nums` so BDT columns (`৳ 1,24,500.00`) align vertically to the pixel without shifting or looking like raw code.
- **Minimum Type Floor**: All UI body, badge, table header, kbd, and metadata copy must be `>= 12px`.

---

## 4. Materiality, Elevation & Motion

- **Radii**: Controls `10px` (`--ql-radius-control`), Cards `16px` (`--ql-radius-card`), Modals `20px` (`--ql-radius-modal`), Pills `9999px`.
- **Lighting & Surface Primitives**:
  - `.ql-apple-card`: Multi-layered ambient navy shadow + subtle top inner specular highlight + smooth hover lift (`border-color` + shadow deepening).
  - `.ql-brand-gradient`: Directional Deep Ocean Navy to Bengal Teal gradient for hero accents, active bars, and primary buttons.
  - `.ql-auth-panel`: Deep ocean-navy gradient showcase panel with subtle architectural dot/grid texture and glassmorphic preview cards (consistent in both Light and Dark themes; `.hc` reverts cleanly to high-contrast solid surface).
  - **Frosted Glass Chrome**: Sticky `AppTopBar` and `AuthLayout` headers use `bg-ql-surface/85 backdrop-blur-xl` for depth when content scrolls underneath.
- **Fluid Motion**:
  - Standard ease: `cubic-bezier(0.16, 1, 0.3, 1)` (`--ql-motion-fast: 140ms`, `--ql-motion-base: 220ms`).
  - Route / page mount entrance: `.ql-fluid-enter` (`280ms` subtle opacity + `6px` vertical settle).
  - Full respect for `@media (prefers-reduced-motion: reduce)` and user preference `[data-motion='OFF']`.


## Sidebar & Elevation Anti-Slop Rules
- **Quiet dark sidebar active state**: The persistent workspace rail (`#082a4e`) must NEVER render solid neon turquoise active pills (`bg-[#00B9A8]`) with black text or glowing box-shadows, decorative `[BD]` green jurisdiction pills, pulsing status dots, or heavy blue borders. Active items use the quiet translucent surface `bg-white/[0.09]` with `3px` `#00bea9` left accent bar; dividers use `border-white/[0.09]`.
- **Clean elevation without chrome decoration**: Interactive dashboard surfaces use `.ql-apple-card` (`18px` radius) with neutral navy shadows (`--ql-shadow-card`, `--ql-shadow-card-hover`), never colored cyan hover drop-shadows, stacked gradient top bars across white cards, or console/monospace typography.
