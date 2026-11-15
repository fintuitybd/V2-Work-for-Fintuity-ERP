# Quiet Ledger design system

**Status:** Wave A foundation active across public marketing, authentication, shell chrome and `/design`.

**Sources of truth**

- CSS variables and `.ql-*` primitives: `src/index.css` (sections 1–3).
- Tailwind mapping: `tailwind.config.js` (`ql` colours, `font-ql-*`, `rounded-ql*`, `shadow-ql*`,
  `duration-ql*`, `ql-*` breakpoints).
- Shared brand primitives: `src/components/brand/FintuityBrand.tsx` (`LedgerMark.tsx` holds compatibility aliases).
- Brand assets: `public/brand/fintuity-logo.svg` (the supplied logo, unchanged) and
  `fintuity-favicon.svg` (the same artwork cropped for a small tab icon). The header and compact rail
  frames crop the supplied artboard whitespace visually; the asset itself is not edited.
- Accessible dialog primitive: `src/components/ui/Dialog.tsx`.
- Public marketing layout: `src/marketing/marketing.css`.
- Internal gallery: `src/marketing/pages/DesignSystemPage.tsx` at `/design` (noindex, not linked).

## 1. Colour tokens

All components must use semantic token names. Raw hex values in components are prohibited.

| Token               | Light value | Use                                                   |
| ------------------- | ----------- | ----------------------------------------------------- |
| `ql-paper`          | `#F8FAF9`   | Page canvas, cool mist                                |
| `ql-surface`        | `#FFFFFF`   | Working surface                                       |
| `ql-surface-muted`  | `#F3F7F6`   | Muted surface, table head, chrome                     |
| `ql-surface-raised` | `#FFFFFF`   | Raised surface                                        |
| `ql-ink`            | `#082B52`   | Primary text                                          |
| `ql-ink-muted`      | `#3E5263`   | Secondary text                                        |
| `ql-ink-subtle`     | `#4D6171`   | Metadata that meets >= 4.5:1 on muted & paper surfaces|
| `ql-ink-inverse`    | `#FFFFFF`   | Text on dark/strong fills                             |
| `ql-border`         | `#E2EBEC`   | Hairline border                                       |
| `ql-border-strong`  | `#768E9C`   | Interactive/control border (>= 3.0:1 UI contrast)     |
| `ql-brand`          | `#082D58`   | Primary action, logo navy (`#40E0D0` in `.dark`)      |
| `ql-brand-hover`    | `#0B416D`   | Primary action hover                                  |
| `ql-brand-soft`     | `#E7F7F5`   | Brand tint                                            |
| `ql-brand-ink`      | `#FFFFFF`   | Text on brand fill (`#03181C` in `.dark`)             |
| `ql-accent`         | `#007A70`   | Logo teal, accessible accent                          |
| `ql-accent-soft`    | `#DEF7F3`   | Accent tint                                           |
| `ql-success`        | `#067647`   | Posted, balanced                                      |
| `ql-success-soft`   | `#ECFDF3`   | Success tint                                          |
| `ql-warning`        | `#A53E06`   | Pending, attention                                    |
| `ql-warning-soft`   | `#FFFAEB`   | Warning tint                                          |
| `ql-danger`         | `#B42318`   | Error, overdue, destructive                           |
| `ql-danger-soft`    | `#FEF2F2`   | Danger tint                                           |
| `ql-info`           | `#175CD3`   | Informational                                         |
| `ql-info-soft`      | `#EFF8FF`   | Info tint                                             |
| `ql-focus`          | `#1D4ED8`   | Keyboard focus ring                                   |

Dark authenticated and design pages override the same variables under `.dark`, `.dark .ql-auth` and
`.dark .ql-theme`. High-contrast mode uses `.hc`, `.hc .ql-auth` and `.hc .ql-theme` with complete
semantic tokens and zero offset shadows. The public marketing site intentionally stays on the light
cool-mist paper canvas regardless of the saved app theme.

**Status is never colour-only.** Every badge, alert or status chip includes text (for example
"Posted", "Overdue", "One bank statement line is unmatched").

## 2. Typography

- UI body: **Plus Jakarta Sans Variable** (`@fontsource-variable/plus-jakarta-sans`), bundled locally.
- Display & headings: **Manrope Variable** (`@fontsource-variable/manrope`), bundled locally.
- Tabular numerals & identifiers (`code`, GL account IDs, tokens, `<kbd>`): unified **Plus Jakarta Sans Variable** / **Manrope Variable** with `tabular-nums lining-nums` (zero console/monospace fonts).
- Bangla: **Hind Siliguri** (`@fontsource/hind-siliguri`) and self-hosted **Noto Sans Bengali** variable
  (400–700) in `public/fonts/noto-sans-bengali-*.woff2`.
- Fallback: `system-ui`, `-apple-system`, `Segoe UI`, `sans-serif`.
- Money and aligned figures: `.ql-money`, `.ql-num`, `.font-money` and `.numeric` apply geometric tabular
  lining numerals (`Plus Jakarta Sans Variable` with `font-variant-numeric: tabular-nums lining-nums`).
- Type scale: 12, 13, 14, 16, 18, 22, 28, 34 for working UI; marketing display uses
  `clamp(2.15rem, 5.6vw, 3.75rem)`.
- Base sizes: 16px public body, 14px auth body, 13–14px working text. **Never below 12px.**
- Bangla line-height: 1.7–1.75; no uppercase transforms and no negative letter-spacing.
- Labels are sentence case. Avoid uppercase tracking for working labels.
- Dates use a clear format (`12 Nov 2026` / `১২ নভে ২০২৬`), never ambiguous numeric dates.

The English marketing page uses the Latin label “Bangla” and the ISO-style “BDT” prefix in the
sample ledger. This avoids fetching the Bengali subset font merely for a single Taka glyph before
the visitor switches to Bangla. The Bangla page uses the local symbol and Bangla numerals.

**Font licences:** bundled Fontsource packages and self-hosted webfonts in `public/fonts/` are
licensed under the SIL Open Font License 1.1 (`public/fonts/LICENSE-NotoSansBengali.txt`).

## 3. Spacing, radius, elevation and motion

| Token          | Value                                                                      |
| -------------- | -------------------------------------------------------------------------- |
| Spacing base   | 4px                                                                        |
| Spacing scale  | 4, 8, 12, 16, 24, 32, 40, 48, 64                                           |
| Radius control | 8px (`--ql-radius-control`, `rounded-ql-control`)                          |
| Radius card    | 14px (`--ql-radius-card`, `rounded-ql`)                                    |
| Radius modal   | 18px (`--ql-radius-modal`, `rounded-ql-modal`)                             |
| Radius pill    | 9999px                                                                     |
| Card shadow    | `0 2px 6px rgba(6, 43, 82, 0.04), 0 14px 34px -14px rgba(6, 43, 82, 0.11)` |
| Popover shadow | `0 24px 56px -16px rgba(6, 43, 82, 0.24), 0 2px 8px rgba(6, 43, 82, 0.08)`|
| Focus          | 2px solid `ql-focus`, offset 2px (`3px` solid `#000` in `.hc`)             |
| Motion fast    | 120ms (`--ql-motion-fast`)                                                 |
| Motion base    | 180ms (`--ql-motion-base`)                                                 |
| Motion easing  | `cubic-bezier(0.16, 1, 0.3, 1)` (`ease-out-expo`, `ease-ql-out`)           |

`prefers-reduced-motion: reduce` and `[data-motion='OFF']` disable ambient effects, hover lifts and
looping keyframes cleanly per primitive while maintaining honest state feedback and smooth focus
transitions (`scroll-behavior: auto`). `[data-motion='LITE']` removes hover transforms and slows
loader motion.

## 4. Breakpoints

| Name         | Width  | Use                                            |
| ------------ | ------ | ---------------------------------------------- |
| `ql-xs`      | 360px  | Small phone; the primary responsive test floor |
| default `sm` | 640px  | Large phone / small tablet                     |
| default `md` | 768px  | Tablet                                         |
| default `lg` | 1024px | Desktop shell                                  |
| default `xl` | 1280px | Wide desktop                                   |
| `ql-3xl`     | 1440px | Reference desktop width                        |
| `ql-4xl`     | 1600px | Very wide                                      |

Grids use `minmax(0, 1fr)` so a wide table or long identifier cannot force the page wider than the
viewport. Tables that cannot fit scroll inside their own container.

## 5. Components

Quiet Ledger primitives live in `src/index.css`:

- `ql-theme`, `ql-skip-link`, `ql-heading`
- `ql-btn` + `ql-btn-primary`, `ql-btn-secondary`, `ql-btn-ghost`, `ql-btn-accent`, `ql-btn-danger`,
  `ql-btn-sm`
- `ql-input`, `ql-select`, `ql-textarea`, `ql-label`, `ql-hint`, `ql-field-error`
- `ql-card`, `ql-card-interactive`, `ql-card-header`, `ql-card-pad`, `ql-surface-elevated`
- `ql-badge` + neutral / brand / success / warning / danger / info
- `ql-alert` + info / success / warning / danger
- `ql-table` (caption, sticky header, compact `PRO` density, `.ql-num` / `.ql-money` right alignment)
- `ql-money`, `ql-num`, `ql-mono` / `ql-kbd` (tabular geometric sans with `tnum`/`lnum`), `ql-link`
- `ql-seg`, `ql-seg-item`, `ql-tab-bar`, `ql-tab-item`, `ql-nav-pill`, `ql-tooltip`
- `ql-spinner`, `ql-skeleton`, `fintuity-loader`

The internal gallery at `/design` shows buttons, inputs, selects, textareas, badges, alerts, tables,
money formatting, loading, empty, error and permission-denied states, and an accessible dialog.
It is excluded from search and linked only for internal review.

`Dialog` provides a focus trap, Escape-to-close, focus restoration, ARIA title/description and a
body scroll lock. Destructive actions state the consequence in plain language.

**Design discipline:** avoid raw hex literals, decorative gradient text, bounce springs, or `lv-*`
tokens in UI code; always pair status badges and indicators with clear text.

## 6. Accessibility contract (WCAG 2.2 AA)

- Normal text contrast is at least 4.5:1; large text and UI components at least 3:1.
- Every input has a visible label; errors are inline and linked with `aria-describedby`.
- Icon-only controls have an accessible name; visible labels are included in the accessible name
  for language/theme switches.
- Keyboard focus is visible and logical. The dialog traps and restores focus.
- Status carries text, not colour alone.
- Touch targets are at least 44px on the public/auth surfaces.
- The page remains usable at 200% zoom and at 360px width with no horizontal page overflow.
- Reduced motion is respected. No flashing or looping decoration.
- Marketing sections use semantic landmarks, heading order and `aria-labelledby`.

## 7. Performance and SEO

- Marketing, auth and authenticated app are separate lazy entries. `/` loads only the marketing
  chunks. Auth routes load the auth entry (about 54 KB gzip) and only the authenticated `/app` route
  fetches the `ErpShell` chunk (about 638 KB gzip). The financial workspaces and providers are not in
  the initial request.
- `index.html` is the single document for the SPA. Marketing metadata is the default; auth pages set
  their own title and `noindex,nofollow` meta at mount.
- Canonical, Open Graph and structured-data URLs use `VITE_PUBLIC_SITE_URL`. A production build must
  set it to the real HTTPS origin; the localhost fallback is for development only and emits a build
  warning.
- `public/robots.txt` allows the public site and disallows the authenticated/auth routes and
  `/design`.
- Marketing images are lazy below the fold; the hero uses the design-system product frame rather
  than a heavy raster image.
- Webfonts are bundled and self-hosted (`@fontsource-variable/*` and `public/fonts/noto-sans-bengali-*.woff2`) with `font-display: swap`.

**Measured locally** with Lighthouse 12.8.2 against the production build (`vite preview`), mobile
throttling, single run:

| Category       | Score |
| -------------- | ----- |
| Performance    | 0.99  |
| Accessibility  | 1.00  |
| Best practices | 1.00  |
| SEO            | 1.00  |

Landing: FCP 1.5s, LCP 2.0s, CLS 0. Login: performance 0.98, accessibility 1.00, LCP 2.3s, CLS 0.
Re-measure on the production host and CDN; localhost results are not a hosting guarantee.

## 8. Content and claims

- No customer logos, testimonials, certifications, audit opinions or “NBR-approved” claims.
- No invented legal entity, address, phone number or price list.
- Statutory outputs are labelled drafts; the product does not file returns or issue audit opinions.
- Demo data is synthetic and labelled. Real company screenshots are never mixed with demo data.
- The legal page states that formal terms, privacy policy and company registration details are
  pending legal review. Do not replace that notice with invented legal text.
- Pricing is sales-led (“talk to us”) until a commercial decision is made.

## 9. Verification commands

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run format:check
```

For the public pages, also run Lighthouse/axe against the built site and check 360px, 768px and
1440px with keyboard-only navigation. The phase report records the exact results.

## 10. Authenticated App Shell & Anti-Slop Guardrails

- **Quiet dark sidebar active state**: The persistent workspace rail (`#082a4e`) must NEVER render solid neon turquoise/teal active lozenge buttons (`bg-[#00B9A8]`) with black text or glowing box-shadows, decorative green jurisdiction pill badges beside the wordmark, pulsing status dots, or heavy blue internal borders. Active navigation items use the quiet translucent surface `bg-white/[0.09]` with white label text and a `3px` `#00bea9` left accent bar; dividers use `border-white/[0.09]`.
- **Card surface craft & neutral elevation**: Interactive overview surfaces use `.ql-apple-card` (`border-radius: 18px`) with subtle neutral navy elevation (`--ql-shadow-card`, `--ql-shadow-card-hover`), never colored cyan hover glow shadows, generic bento-strip gradients, or 2–3px gradient bars tacked across the top edge of white cards.
- **Workstation stage pipelines**: Transactional hubs (`/app/sales` and `/app/purchases`) keep `<StagePipelineBar />` above the tab strip to orient users across the order-to-cash and procure-to-pay lifecycles while preserving skeleton loading states (`>= 12px` text, unified `Plus Jakarta Sans Variable` / `Manrope Variable` with `tabular-nums lining-nums`, zero console/monospace fonts).
