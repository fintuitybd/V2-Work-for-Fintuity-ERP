# Agent prompts

For cards 07–15 use the [standalone AWS Quick prompts](AWS_QUICK_PROMPTS.md). Each prompt covers one card and saves a checkpoint before ending.

## Start in Antigravity or GPT Sol

Open the project folder `C:\Fintuity\V2-Work-for-Fintuity-ERP`. In this checkout the executor can read all ten Markdown files from disk. Paste the launch prompt below into a fresh agent session and name the card to run. Use card 01 for a new project.

Run one card per session. After any PASS, PARTIAL or BLOCKED result, end the run. In Antigravity, start a new chat in the same project and paste the handoff from the previous run. If the previous card was partial, resume that card in the new chat.

For a different checkout, copy the three planning files into `docs/superpowers/plans/2026-11-22-release-recovery/` and the seven numbered source reviews into `docs/reviews/69b20bf/` if missing. Keep the filenames. A fresh clone only contains committed files. A chat with attachments alone can review the plan; running the cards requires repository and terminal access.

## Launch prompt — Gemini 4 Neon Orchestrator or GPT Sol

```text
Use Superpowers (executing-plans) to run the existing roadmap and verification-before-completion before accepting a card. Use Caveman for concise handoffs. Use Context7 for version-sensitive library questions. Use Impeccable for user-facing design, accessibility and bilingual UX against DESIGN.md. Pass these skill instructions to every new worker.
Work in the Fintuity ERP repo. Read docs/superpowers/plans/2026-11-22-release-recovery/ROADMAP.md through Execution contract. Confirm SHA, worktree and source availability. Read docs/superpowers/plans/2026-11-22-release-recovery/EXECUTION_LOG.md for the relevant checkpoint and prerequisite receipts. Execute only the named card. If no card is named, use the first eligible open card from the log, or card 01 if no receipts exist. After each card, write its status, SHA, changed paths, verification, evidence, blockers and next eligible card to EXECUTION_LOG.md. Use only the active card, its named review rows and relevant code. Keep all work inside the selected card. Use each card prompt below as the assignment. Never infer pass from a skip or issue human sign-off. Stop an affected card at a genuine missing business decision or operational authorization and report the blocker. At PASS, PARTIAL or BLOCKED, save the receipt and end this run. Do not start, dispatch or pre-read another card. Return the status, log path, blockers and one paste-ready prompt for a NEW Antigravity chat: "Read AGENT_PROMPTS.md and the relevant EXECUTION_LOG.md receipt in docs/superpowers/plans/2026-11-22-release-recovery/. Run only card NN using the launch rules." Replace NN with the next eligible card, or this card if it is partial. For a blocked card state what must change before resuming it. If no card is eligible, report that and stop. No live deployment or client data use is authorized by this planning package.
```

## Worker envelope

Paste this once per worker session. For a fresh worker, append the selected card prompt and dependency receipt references. Pass a commit, paths and test selectors rather than transcripts.

```text
Use Superpowers executing-plans for this card, systematic-debugging for unexpected failures, and verification-before-completion for the receipt. Use Caveman to compress narration while retaining exact evidence. Use Context7 for the installed dependency version when API behavior is uncertain. Apply Impeccable when changing a screen, form, navigation, bilingual copy or print layout. Load only the skills needed for the current action.
Root is the Fintuity ERP repository. Open only the assigned heading of docs/superpowers/plans/2026-11-22-release-recovery/ROADMAP.md and the cited rows in docs/reviews/69b20bf. Check dependency receipts against current HEAD. Reuse existing code and versions. For uncertain framework behavior query Context7 once with a narrow question. Follow the card's acceptance and verification steps. Run the smallest relevant test first. Return ID | SHA | paths | fixture + expected/actual | command + pass/fail/skip | evidence | open decision + owner. Keep raw logs out of the handoff. End after returning the assigned card receipt. Only the orchestrator writes the shared execution log and hands off to a fresh chat. For review, inspect the actual diff and evidence before accepting.
```

## Copy one assignment

### 01 · Baseline and fixtures

```text
Execute card 01. Produce the exact-commit baseline and fixtures. Disclose each skipped gate and triage the historical register.
```

### 02 · Client boundaries and payroll privacy

```text
Execute card 02. Prove client and field isolation with grant mutation, revocation and legacy audit records.
```

### 03 · Posting identity, lock and proof

```text
Execute card 03. Land the shared posting/close contract and publish its replay, proof and legacy semantics to dependent cards.
```

### 04 · Bank reconciliation evidence

```text
Execute card 04. Close FIN-01 through bank review and period close. Show the BDT 50,000 opening-error fixture.
```

### 05 · Sales, purchase matching and collections

```text
Execute card 05. Deliver three separate regressions for receipt suspense, wrong-item matching and historical AR.
```

### 06 · Payroll eligibility and settlement

```text
Execute card 06. Prove roster eligibility, immutable approved payee and actual dated split settlement.
```

### 07 · Dated stock and production variance

```text
Execute card 07. Prove count cutoff and ingredient variance survive intervening stock and retries.
```

### 08 · Asset disposal, preview and accounts

```text
Execute card 08. Repair the normal asset form/API contract and reconcile server preview to posting.
```

### 09 · Asset history, openings and batch recovery

```text
Execute card 09. Prove dated openings, movements, close tie-out and recovery under batch interruption. Record custody scope separately.
```

### 10 · Monthly liabilities and branch scope

```text
Execute card 10. Prove July/August independence, branch attribution and historical withholding after reversal.
```

### 11 · Report integrity and claims

```text
Execute card 11. Produce a coherent, versioned workbook and verify provenance and exact high-value amounts.
```

### 12 · Bilingual operator journeys

```text
Execute card 12 with Impeccable and DESIGN.md. Fix false success states first. Complete review 04 browser and bilingual acceptance against actual entry points.
```

### 13 · Synthetic staging, recovery and governance

```text
Execute card 13. Prepare synthetic staging and rehearse recovery on an authorized isolated target. Capture operational and governance evidence.
```

### 14 · Single-company pilot decision

```text
Execute card 14. Assemble a scoped SME decision with defect dispositions, exclusions and named signers. Leave unsigned decisions open.
```

### 15 · Practice edition decision

```text
Execute card 15. Validate practice demand and grants before implementing the portfolio. Demonstrate the two-client handover and obtain a separate decision.
```

## Independent review prompt

```text
Review card ID at receipt SHA using Superpowers verification-before-completion. Apply Impeccable to user-facing changes and Context7 to disputed version-specific behavior. Read the acceptance lines, diff and cited evidence. Verify finance/date/tenant boundaries, retry behavior, legacy compatibility and operator-visible result where applicable. Use Caveman for the verdict. Return PASS, REWORK or BLOCKED with one decisive reference per exception. Reopen the owning card on failure. Release approval requires the named people.
```
