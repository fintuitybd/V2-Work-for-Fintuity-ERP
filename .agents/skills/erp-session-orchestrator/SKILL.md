---
name: erp-session-orchestrator
description: Use when executing or resuming any phase of the Fintuity World-Stage ERP roadmap, managing multi-session context budgets, choosing subagent tiers, or checkpointing progress before session limits hit.
---

# ERP Session Orchestrator

Keep multi-phase ERP execution deterministic across fresh sessions, model switches, and quota/context limits.

## 1. One-Call Session Boot

1. Run `npm run preflight` (executes `node scripts/session-preflight.mjs`, output `< 35` lines).
2. Read `docs/superpowers/plans/2026-12-02-world-stage-erp/EXECUTION_STATE.md`.
3. Read **only** the active phase prompt file (`docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_NN_*.md`).
4. Never pre-read future phases or full god-files during boot.

## 2. Context & Token Budget Rules

- **Windowed Reads:** Cap `read_file` to `<= 200` lines per call. Search symbols/lines first on any file `> 400` lines.
- **Single-Skill Discipline:** Load **at most 1 primary domain skill** per step (`erp-workstation-ux`, `erp-financial-invariants`, `erp-browser-qa`, `supabase-postgres-best-practices`, or `context7-mcp`). Never stack 3 overlapping skills simultaneously.
- **Narrow Tests First:** During TDD, run single-file Vitest selectors (`npx vitest run <file>`). Reserve full `npm test` / `npm run test:server` / `npm run build` for phase gates.
- **Zero Log Dumping:** Summarize command results as `command | exit | pass/fail/skip | decisive line`. Never paste multi-hundred-line terminal logs into chat or `EXECUTION_STATE.md`.

## 3. Subagent Tiering & Anti-429 Concurrency Guard

Follow `superpowers:subagent-driven-development` with strict concurrency limits to avoid rate-limit (`429`) exhaustion:

| Task Type | Subagent TypeName | Concurrency |
| :--- | :--- | :--- |
| Mechanical / single-file / formatting / copy | `implementer-flash` | Max 1 active implementer |
| Standard multi-file TDD implementation | `implementer` | Max 1 active implementer |
| Architecture / complex migration / fix rounds 4–5 | `implementer-pro` | Max 1 active implementer |
| Per-task spec & code gates | `spec-reviewer` -> `code-reviewer` | Sequential after commit |
| End-of-phase branch gate | `final-reviewer` | Once per phase |

- **Never** launch 3+ heavy `Pro`/`inherit` subagents concurrently.
- Pass `PlanPath:StartLine-EndLine`, `BASE` commit SHA, and exact interface signatures — never paste whole plan documents into subagent prompts.
- Always run `git rev-list --left-right --count <BASE>...<HEAD>` before dispatching any reviewer.

## 4. Atomic Checkpointing & Session-Exit Trigger

After **every completed task**:
1. Create an atomic commit (`git commit -m "<type>(<scope>): <intent>"`).
2. Update `EXECUTION_STATE.md` (status, SHA, changed files, verification line, next task).

**Proactively stop and emit a clean handoff** (never push past context degradation) when ANY trigger fires:
- Session context approaches `~65%` capacity.
- `2–3` tasks or `1` micro-phase/slice completes cleanly.
- Quota or rate-limit warnings appear.

End every session by updating the top **"Active Copy-Paste Prompt for Next Fresh Session"** block in `EXECUTION_STATE.md` and outputting that exact copy-paste block to the user.
