---
name: erp-browser-qa
description: Use when visually verifying redesigned Fintuity ERP pages, checking accessibility, keyboard flows, responsive viewports, dark/high-contrast modes, or Bangla/RTL rendering before marking a UI task complete.
---

# ERP Browser & Visual QA Protocol

Never declare a frontend task or UI redesign complete based on compilation or unit tests alone. Verify the live rendered application end-to-end.

## 1. Automated Pre-Browser Gates

Run in order before opening the browser:
1. `npm run typecheck` (exit `0`)
2. `npx vitest run <changed-ui-tests>` and `npx vitest run tests/design-system-purity.test.ts` (exit `0`)
3. `.agent\skills\impeccable\scripts\impeccable.cmd detect --json <changed paths>` (must return `[]`)

## 2. Live Rendered Verification Matrix

Inspect the running app via `chrome-devtools` MCP or the `browser` subagent across:

| Check | Requirement |
| :--- | :--- |
| **Console & Network** | `0` console errors, `0` React hydration/key warnings, `0` unexpected `4xx`/`5xx` API calls. |
| **Viewports** | Desktop `1440×900` (primary workstation density), Tablet `768×1024`, Mobile `375×812` (zero horizontal page overflow). |
| **Themes** | Light mode (alabaster rail + crisp white canvas), Obsidian Dark mode (`.dark`), High Contrast (`.hc`) — WCAG 2.2 AA contrast verified. |
| **Locales & Script** | English (`en`) and Bangla (`bn-BD`: `line-height: 1.75`, zero clipped text or raw English error leaks); RTL (`dir="rtl"`) once Phase 6 lands. |
| **Keyboard Flow** | `⌘K` palette open/search/navigate, `Tab` order, `Esc` drawer close with focus returned to trigger, grid cell navigation (`Tab`/`Enter`). |
| **Failure & Empty States** | Force an API `500` on summary/list endpoints and confirm explicit error + retry banner appears (ZERO silent `0.00` KPI values); confirm skeleton rows render during loading. |

## 3. Evidence Format for State Handoff

Record one concise QA receipt line in `EXECUTION_STATE.md`:
`UI QA: detect=[] | console=0 | viewports=1440/768/375 PASS | themes=light/dark/hc PASS | locales=en/bn PASS | keyboard+error-state PASS`
