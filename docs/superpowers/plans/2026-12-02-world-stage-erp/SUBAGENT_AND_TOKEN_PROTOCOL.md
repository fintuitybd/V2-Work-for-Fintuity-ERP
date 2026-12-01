# Subagent, Context-Window & Token Efficiency Protocol

Operational manual for running Fintuity ERP's 9-phase Superpowers roadmap across dozens of sessions without context bloat, quota (`429`) collisions, or lost progress.

---

## 1. Context-Window Budget Per Session

Treat every fresh session as having a **hard working budget of ~65% usable context** before handoff:

| Session Stage             |    Token Target     | Required Action                                                                                                        |
| :------------------------ | :-----------------: | :--------------------------------------------------------------------------------------------------------------------- |
| **Boot (Turns 1–2)**      |    `< 4K` tokens    | Run `npm run preflight` (1 call), read `EXECUTION_STATE.md` + active `PHASE_NN_*.md` only.                             |
| **Skill Load**            |    `< 2K` tokens    | Load **1** domain skill (`erp-workstation-ux`, `erp-financial-invariants`, or `erp-browser-qa`). Never stack 3 skills. |
| **Code Inspection**       | `<= 200` lines/read | Use `Select-String` / symbol search to find exact line ranges before calling `read_file`.                              |
| **Execution (2–3 Tasks)** |   `~45%` context    | Delegate each task to 1 fresh implementer subagent so file edits & retries stay isolated from controller context.      |
| **Checkpoint & Exit**     |  `<= 65%` context   | Commit, update `EXECUTION_STATE.md`, print fresh-session resume prompt, and stop cleanly.                              |

---

## 2. Subagent Model Tiering & Concurrency Matrix

Follow `superpowers:subagent-driven-development` with strict single-threaded implementation:

| Role                       | TypeName            | When to Use                                                                                           | Workspace |
| :------------------------- | :------------------ | :---------------------------------------------------------------------------------------------------- | :-------- |
| **Mechanical Implementer** | `implementer-flash` | Formatting, lockfile overrides, single-file copy/wiring, test fixture tweaks.                         | `inherit` |
| **Standard Implementer**   | `implementer`       | Multi-file feature/bugfix TDD tasks with clear interfaces in the phase prompt.                        | `inherit` |
| **Escalation / Architect** | `implementer-pro`   | Complex SQL migrations (RLS, multi-currency expand-contract), or fix-loop rounds 4–5.                 | `inherit` |
| **Spec Gate**              | `spec-reviewer`     | Runs immediately after implementer reports `DONE` and `git rev-list` confirms non-empty commit range. | `inherit` |
| **Code Quality Gate**      | `code-reviewer`     | Runs strictly AFTER `spec-reviewer` passes.                                                           | `inherit` |
| **Fix Verifier**           | `re-reviewer`       | Verifies only the fix diff after a review finding (never fresh full review).                          | `inherit` |
| **Phase Branch Gate**      | `final-reviewer`    | Runs once at the end of an entire phase before advancing `EXECUTION_STATE.md`.                        | `inherit` |

> [!CAUTION]
> **Anti-429 Rule:** Never launch 3+ `Pro` or `inherit` subagents concurrently. Keep **at most 1 active implementer** in flight. Pass exact `PlanPath:StartLine-EndLine`, `BASE` SHA, and interface signatures — **never paste full plan documents or multi-hundred-line files into subagent prompts**.

---

## 3. Tool-Calling Discipline

- **Parallelize read-only independent lookups** (e.g., reading 3 small targeted ranges in 1 turn).
- **Batch multi-edits in one file** using `edit_file`'s `Edits` array instead of 5 sequential calls.
- **Narrowest Test First:** Run `npx vitest run path/to/single.test.ts` during task TDD. Run `npm run typecheck`, `npm test`, and `npm run test:server` once at the phase gate.
- **PowerShell 5.1 Hygiene (Windows):** Never use `&&` or `||` in `run_command`; use `;` and check `$LASTEXITCODE`, or run single `npm run ...` scripts.

---

## 4. Recovery Protocol: Context Limit, Session Reset, or `429 RESOURCE_EXHAUSTED`

If a session hits context saturation, rate limit (`429`), or model quota exhaustion:

1. **Do NOT retry failing subagents in a loop.** Kill stalled subagents (`manage_subagents` `kill_all` if needed).
2. **Check `git status` and `git log -n 3 --oneline`.** Any task already committed is durable and done.
3. **Update `EXECUTION_STATE.md`** with the exact last verified SHA and the next incomplete task.
4. **Open a brand-new chat** (or switch account/model) and paste the **Active Copy-Paste Prompt** from the top of `EXECUTION_STATE.md`. The new session boots via `npm run preflight` in 1 call and resumes at the exact next task with zero duplicated work.
