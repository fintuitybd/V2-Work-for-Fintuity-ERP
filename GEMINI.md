# Fintuity ERP — Agent Directives & UI/UX Standards

## Core Philosophy
- **Zero Hallucination / Context7**: Use Context7 for version-specific Fastify 5, Drizzle ORM, and React syntax.
- **Token & Time Efficiency**: Direct, high-signal execution. Verify with `npm run typecheck`, `npm run selfcheck`, and `npm test`.

## UI/UX Quality System (Automated)
Every frontend change must pass the high-end UI/UX bar using `impeccable`, `ui-ux-pro-max`, and `frontend-design`:
1. **Design System Strictness (`DESIGN.md`)**:
   - System: **Quiet Ledger — 6.1 Terra Edition**.
   - Colors: Use canonical `--ql-*` CSS variables (`--ql-paper`, `--ql-surface`, `--ql-brand`, `--ql-accent`, `--ql-ink`, `--ql-sand`, `--ql-success`, `--ql-danger`). Never use hardcoded arbitrary hexes or `lv-*` legacy classes.
   - Contrast: WCAG 2.2 AA enforced across both Light mode, Dark mode, and High Contrast mode (`.hc`).
2. **Typography & Numeric Discipline**:
   - Primary sans: `Plus Jakarta Sans` / `Manrope` / `Hind Siliguri`.
   - **Zero Monospace Rule**: Never use monospace fonts for financial figures, codes, or dates. Use `.ql-num` / `.ql-money` with `tabular-nums lining-nums`.
   - Minimum font floor: `>= 12px` everywhere.
   - Bangla (`bn-BD`) safety: Generous leading (`1.75`), no raw `uppercase tracking-*` on dynamic Bengali text.
3. **Finish & Polish**:
   - No cookie-cutter default Tailwind boxes.
   - Every interactive element must support: default, hover, active, focus-visible, disabled, loading/skeleton, and empty states.

## Deterministic Intent-to-Tool & Command Routing Matrix
Every user prompt must automatically route to the corresponding specialized tool or skill without requiring the user to specify it:

| User Intent / Task | Mandatory Tool / Skill to Activate | Action / Command Rule |
| :--- | :--- | :--- |
| **UI, Frontend, Layout, Styling, Polish, UX Audit** | `impeccable` + `ui-ux-pro-max` + `frontend-design` | Load design rules before writing JSX/CSS. Strictly check against `DESIGN.md`. |
| **Bug, Error Message, Crash, Broken Test** | `superpowers:systematic-debugging` | Trace root cause in logs/source first. Never guess. Verify fix with test runner. |
| **New Feature, Multi-Step Build, Complex Workflow** | `superpowers:writing-plans` + `superpowers:executing-plans` | Plan steps first. Recommend `/plan` or `/goal` for large tasks. |
| **Library, Framework, or API Syntax** (React, Fastify, Drizzle, Zod, etc.) | `context7-mcp` (`resolve-library-id`, `query-docs`) | Pull official version-specific documentation before generating code. |
| **Database, Schema, Migrations, Postgres** | `supabase-postgres-best-practices` | Enforce index optimization, lock safety, zero destructive rollbacks. |
| **Browser Inspection, A11y, Performance, Console** | `chrome-devtools` or `browser-testing` | Inspect live DOM, contrast ratios, and console errors directly. |
| **Session Getting Sluggish or Token-Heavy** | `caveman` (terse output mode) | Cut pleasantries and recommend `/compact` to the user to clear context. |
