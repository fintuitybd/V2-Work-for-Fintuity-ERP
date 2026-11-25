# Fintuity ERP release recovery roadmap

**Decision at 69b20bf.** Permit a facilitated synthetic demonstration subject to review 01’s conditions. Hold real books, payroll disbursement, statutory reliance and both paid editions. The first proposed pilot is a single-company service SME. Management owns the scope decision. A separate practice decision follows evidence from two clients.

**Start here.** Give Gemini 4 Neon Orchestrator or GPT Sol the launch prompt in [Agent prompts](AGENT_PROMPTS.md). Use the [review crosswalk](REVIEW_CROSSWALK.md) for source selectors, historical exceptions and deferred scope. All paths in task cards are repository-relative. Each card has one accountable owner and one observable exit.

## Execution order

Before selecting optional cards, product and finance record the intended company, roles, workflows, reports and exclusions. Default planning scope is onboarding, opening balances, invoicing, collections, bank reconciliation, management reports and close. If an excluded module still contributes to an in-scope balance or report, repair that dependency or narrow the pilot before sign-off.

| Stage                      | Cards                                                                      | What unlocks the next stage                                                                                                         |
| -------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Establish baseline         | 01                                                                         | Reusable fixtures, exact revision, known failures and working DB verification.                                                      |
| Protect shared controls    | 02 and 03                                                                  | Stable tenant/field permissions, posting identity and one close transition. Start 12 design and 13 staging preparation in parallel. |
| Repair financial workflows | 04, 05 and 10 first for the service SME. 06, 07 and 08 according to scope. | Merge by dependency. Run 09 after 08. A scoped demo may continue on synthetic data.                                                 |
| Integrate outputs          | 11, 12 and 13                                                              | Reporting scope, browser evidence and recovery receipts on the same integrated build. Asset-based outputs require 09.               |
| Decide by customer         | 14 for SME, 15 for practice                                                | Human signatures and parallel-books reconciliation for the approved scope. Each expansion repeats applicable staging and UAT gates. |

A milestone ends on evidence. The earlier seven-day rescue plan and its completion labels do not set a delivery date. Use one migration steward for forward migrations, one ledger owner for posting/lock changes and one UI owner for route, locale and navigation changes. Concurrent work shares a written contract and disjoint write paths. Serialize merges that touch shared files. Re-run consumers against the merged revision.

## Execution contract

- Confirm the current SHA and worktree first. Preserve unrelated changes. At planning time the review files and GEMINI.md were untracked. Include the reviewed inputs and these plan files in the executor’s checkout before handing off to another machine.
- Keep money in integer poisha and dates explicit. Agree period, branch, posting, reversal, payment and snapshot semantics before changing affected records. Require a dated policy decision from the named finance reviewer where the source leaves a business rule open.
- Test the normal user/API entry and persisted result. First capture a failing fixture or evidence that HEAD already satisfies it. Then make the smallest compatible change, rerun the focused case, inspect legacy data and test concurrent retry where applicable. Preserve immutable issued records. Use forward adjustments for ambiguous history and retain identifiers. Rehearse any backfill on a disposable copy.
- Return one receipt per card: ID, SHA, changed paths, fixture, expected/actual result, command, pass/fail/skip counts, evidence location, remaining decision and owner. A blocked assertion stays open. Use synthetic identifiers and redact sensitive evidence.
- Release lead owns integration. Reviewer checks scope, money/date evidence, permissions and user-visible failure states. On a failed gate, reopen the owning card, retest affected dependents and reissue the decision at the new SHA.

## Task cards

### 01 · Baseline and fixtures

- [ ] **CI + accountant** · Depends on Start. Source selector: P01 · 00, 06.
- [ ] Use .github/workflows/ci.yml and server/tests/integration/migrations.test.ts. Pin SHA, dirty paths, runtime and lockfile. On disposable PG 16.15 run npm ci and all 15 review-06 commands. Compare clean install and populated prior-revision upgrade, status/checksums, rerun and signed balances/grants. Publish reusable two-company, two-branch, two-period fixtures, distinct roles and one approved close.
- [ ] **Accept when** A reachable database runs the integration assertions with zero skips. Record failures separately from prerequisites. Baseline defects with an owner may proceed to repair. A blocked DB provides no green integration gate.
- [ ] **Verify** From the repository root run `npx --no-install vitest run server/tests/integration/migrations.test.ts` against disposable PostgreSQL. Extend focused coverage for the stated acceptance cases.

### 02 · Client boundaries and payroll privacy

- [ ] **Identity + practice partner** · Depends on 01. Source selector: P02 · 02 TEN-001/002/004.
- [ ] Start in server/src/audit/auditQueryService.ts and server/src/auth/{memberService,permissions}.ts. Agree role/action/field matrix. Persist immutable client scope, restrict ambiguous history, implement per-client grant and revocation, redact payroll at list/detail/export. Compare old and new decisions on synthetic history before rollout.
- [ ] **Accept when** Two independent firms plus sibling clients, reassigned staff, former delegate, payroll operator and external auditor receive exactly authorized rows and fields. Revoking one grant preserves the other. Old events keep their client.
- [ ] **Verify** From the repository root run `npx --no-install vitest run server/tests/integration/auth.test.ts server/tests/integration/payroll.test.ts` against disposable PostgreSQL. Extend focused coverage for the stated acceptance cases.

### 03 · Posting identity, lock and proof

- [ ] **Ledger integrator** · Depends on 01. Source selector: P03 · 02 CLOSE-001, FIN-08 · 03 AST-008.
- [ ] Trace server/src/ledger/ledgerService.ts, close/closeService.ts and compliance/calendarService.ts under server/src. Define canonical company/operation/source/payload identity, immutable replay result, effective and reversal dates. Apply one close policy across callers. Decouple filing receipt from lock. Document legacy digest coverage and label it accurately, or introduce a versioned digest while retaining old validation.
- [ ] **Accept when** Concurrent identical retries return one journal. Different content or source with same key fails without mutation. Blockers and self-review keep period open across both paths. Changed account with equal totals demonstrates documented digest scope. Report legacy collisions for review.
- [ ] **Verify** From the repository root run `npx --no-install vitest run server/tests/integration/ledger.test.ts server/tests/integration/close.test.ts server/tests/integration/complianceCalendar.test.ts` against disposable PostgreSQL. Extend focused coverage for the stated acceptance cases.

### 04 · Bank reconciliation evidence

- [ ] **Banking + controller** · Depends on 03. Source selector: P03 extension · 02 FIN-01.
- [ ] Trace server/src/banking/reconciliationService.ts from prepare through review and close readiness. Distinguish independent closing balance proof from movement-only review. Carry evidence state into close.
- [ ] **Accept when** Excluded-only statement, zero movement and BDT 50,000 opening error cannot clear the balance gate. Test evidenced zero activity, offsetting entries, documented timing differences and valid closing evidence through review.
- [ ] **Verify** From the repository root run `npx --no-install vitest run server/tests/integration/banking.test.ts server/tests/integration/close.test.ts` against disposable PostgreSQL. Extend focused coverage for the stated acceptance cases.

### 05 · Sales, purchase matching and collections

- [ ] **Sales + purchasing** · Depends on 03. Source selector: P05 · 02 FLOW-002/004/005.
- [ ] Trace banking/mfsWebhookService.ts, purchases/purchaseService.ts and sales/receivablesService.ts under server/src. Persist unidentified receipts once in reviewed suspense, preserve fee/gross/net, enforce PO/receipt/bill line identity and quantity, derive open items and ageing from dated allocations and reversals.
- [ ] **Accept when** BDT 10,000 less 1% fee produces 9,900 cash and 100 fee with no arbitrary customer. Reviewed allocation clears suspense once. Receiving B against ordered A fails. March invoice paid in April stays open at March 31, including March receipts reversed in April.
- [ ] **Verify** From the repository root run `npx --no-install vitest run server/tests/integration/mfsWebhooks.test.ts server/tests/integration/purchases.test.ts server/tests/integration/sales.test.ts` against disposable PostgreSQL. Extend focused coverage for the stated acceptance cases.

### 06 · Payroll eligibility and settlement

- [ ] **Payroll + treasury** · Depends on 02 + 03. Source selector: P04 · 02 FIN-02/03, FLOW-003/006/007; payroll slabs.
- [ ] Start in server/src/payroll/payrollService.ts and routes/payroll.ts under server/src. Agree eligibility, proration and effective-dated rule versions. Freeze approved beneficiaries and channels, require renewed approval for changes, record actual payment date and funding source per channel. Flag unknown historic instructions.
- [ ] **Accept when** November accrual is BDT 10,000 with a BDT 40,000 December joiner. Test mid-period entry/exit. Master edits preserve approved bank file. February wages paid in March debit payable in March and credit actual bank/wallet 70,000/30,000. Retry once and reconcile both dates.
- [ ] **Verify** From the repository root run `npx --no-install vitest run server/tests/integration/payroll.test.ts server/tests/integration/treasury.test.ts` against disposable PostgreSQL. Extend focused coverage for the stated acceptance cases.

### 07 · Dated stock and production variance

- [ ] **Inventory + controller** · Depends on 03. Source selector: P06 · 02 FLOW-001/008.
- [ ] Start in server/src/inventory/{stockCountService,mushak43Service}.ts. Reconcile counts at the agreed effective cutoff and persist original ingredient-level production variance for replay. Tie stock movements to GL before switching reads.
- [ ] **Accept when** Count 100, then receive 20 before count entry. Closing stock stays 120. Actual ingredient costs 120/80 vs 100/100 retain maximum drift 20% on retry. Include locked cutoff and multi-item reversal.
- [ ] **Verify** From the repository root run `npx --no-install vitest run server/tests/integration/inventory.test.ts server/tests/integration/mushak43Manufacturing.test.ts` against disposable PostgreSQL. Extend focused coverage for the stated acceptance cases.

### 08 · Asset disposal, preview and accounts

- [ ] **Assets + accountant** · Depends on 03. Source selector: P07a · 03 AST-001/002/003/007/008/011.
- [ ] Start in src/pages/ledger/FixedAssetsPanel.tsx, src/ledger/api.ts and server/src/ledger/fixedAssetService.ts. Send bank-master ID, derive linked GL on server, enforce role-appropriate accounts, consume server summary and dated preview. Adopt one reviewed, effective-dated rate source. Remove guessed mappings.
- [ ] **Accept when** Distinct bank and GL IDs complete disposal. Reject invalid account roles. WDV final month of BDT 10,000 at 12% annual previews/posts 100. Future acquisitions excluded. Fully depreciated holdings remain in gross/accumulated totals. Prove straight-line residual and both gain/loss cases in 03.
- [ ] **Verify** From the repository root run `npx --no-install vitest run server/tests/integration/ledger.test.ts` against disposable PostgreSQL. Extend focused coverage for the stated acceptance cases.

### 09 · Asset history, openings and batch recovery

- [ ] **Assets + migration steward** · Depends on 08. Source selector: P07b · 03 AST-004/005/006/009/010/012.
- [ ] Start in server/src/ledger/fixedAssetService.ts and migrations/0018 as read-only reference. Add dated per-asset book/tax movements, acquisition or approved opening voucher, register-to-GL rollforward and signed close. Enforce chronology/correction policy. Use durable row identities and bounded atomic/resumable runs. Track AST-010 physical custody as separately selectable scope.
- [ ] **Accept when** Run all six worked cases in 03, including January re-export after March disposal, remaining tax base after book exhaustion, 1,001 assets and lost import acknowledgement. BDT 120,000 over 60 months gives 108,000 after six charges and gain 2,000 on sale for 110,000. Release custody only after label, scan, transfer and discrepancy sign-off UAT.
- [ ] **Verify** From the repository root run `npx --no-install vitest run server/tests/integration/ledger.test.ts server/tests/integration/close.test.ts server/tests/integration/reports.test.ts` against disposable PostgreSQL. Extend focused coverage for the stated acceptance cases.

### 10 · Monthly liabilities and branch scope

- [ ] **Reporting + tax reviewer** · Depends on 03. Source selector: P08a · 02 FIN-04/05/06/07.
- [ ] Start in server/src/compliance/calendarService.ts and server/src/reports/{registers,incomeTaxService}.ts. Bound accruals, deposits and reversals by effective period. Freeze filed version. Apply consistent branch scope to withholding and adjustments or disable unsupported scope. Read dated asset values from 09 before enabling asset-based tax reports.
- [ ] **Accept when** July and August return 100,000 and 200,000 poisha independently at UI and export. A later reversal preserves historical withholding rows. Two-branch totals reconcile to company with explicit unallocated amounts. Block unsupported scopes in API and UI.
- [ ] **Verify** From the repository root run `npx --no-install vitest run server/tests/integration/complianceCalendar.test.ts server/tests/integration/reports.test.ts server/tests/integration/withholdingSection177.test.ts` against disposable PostgreSQL. Extend focused coverage for the stated acceptance cases.

### 11 · Report integrity and claims

- [ ] **Reporting + reviewer** · Depends on 03 + 10; 09 for asset schedules. Source selector: P08b · 02 REP-001/002/003, FIN-07/08.
- [ ] Trace server/src/routes/reports.ts and server/src/reports/{export,templates}.ts. Run validation and all sheet queries in one consistent read snapshot. Preserve period, branch, issuer, source journal, rule version, review status and amendment history. Keep draft/partial scope visible in print and export. Use exact text for amounts beyond spreadsheet precision.
- [ ] **Accept when** Concurrent posting cannot split workbook totals across snapshots. Missing BIN produces accurate status. Verify adoption dates with reviewer. Round-trip signed 9,007,199,254,740,993 poisha through API, UI, CSV and XLSX. Old issued version remains reproducible.
- [ ] **Verify** From the repository root run `npx --no-install vitest run server/tests/integration/reports.test.ts server/tests/integration/withholdingSection177.test.ts` against disposable PostgreSQL. Extend focused coverage for the stated acceptance cases.

### 12 · Bilingual operator journeys

- [ ] **UI integrator + bilingual accountant** · Depends on 01; integrate after relevant API cards. Source selector: P09 · 04 UX-01–11.
- [ ] Use docs/reviews/69b20bf/04* role journeys, copy table and acceptance run. Start in src/pages/setup/CompanySetupPage.tsx, src/pages/dashboard/DashboardPage.tsx and src/shell/ProductionShell.tsx. Fix save/exit, unavailable queues and unsupported balance assurance first. Then address locale continuity, drawer focus, print scope, accessible labels, close language, demo re-entry, support link and expired-session copy. Preserve Quiet Ledger and deep links.
- [ ] **Accept when** Execute all nine journeys plus UX-09–11 cases on their actual demo/production entry points. Record EN/BN, 320px and 360×800, 200% zoom, keyboard focus, A4 monochrome, large negative amount, failed saves, stale responses after client switch. Unknown totals stay unavailable.
- [ ] **Verify** Run the browser/print checks in review 04 and record locale, viewport, role and artifacts.

### 13 · Synthetic staging, recovery and governance

- [ ] **Operations + management** · Depends on 01 for preparation; integrated candidate for acceptance. Source selector: P10 · 02 TEN-005, COMM-001 · 06.
- [ ] Use docs/OPERATIONS.md, RELEASE_CHECKLIST.md and SUPPORT_PLAYBOOK.md under docs. Stage immutable build on intended HTTPS origin, set public URL, verify cookie/DB TLS, runtime grants, SMTP, alerts, dependency/image scan and invite/revoke. Rehearse populated upgrade and encrypted offsite restore to separate target, then scoped tenant export/exit including evidence. Reconcile and time. Align public claims, retention, terms, support ownership and incident escalation with demonstrated scope.
- [ ] **Accept when** Record SHA/digest, deployment smoke, recovery point/time, finance totals and grants pre/post, portable exit contents, owner and rollback decision. Measure review-06 load profiles. Negotiate RPO/RTO from evidence; 15 min/4 h are proposals. Publish no unapproved commitments.
- [ ] **Verify** Run all 15 commands in review 06 plus deployed health, recovery and tenant-exit checks.

### 14 · Single-company pilot decision

- [ ] **Release lead + pilot sponsor** · Depends on 02–05, 10–13 for exposed scope; 06–09 if reachable or required. Source selector: P10 acceptance · 01, 04, 06.
- [ ] Use docs/UAT_PLAN.md and 06 workbook. First candidate is a service SME with one bank. Run all 25 scenarios or record explicit exclusion, technical enforcement, approved manual control and reopening condition. Reconcile opening cash 10,000 + collection 1,500 = 11,500, AR 500, equity plus profit 12,000. Exercise disruption, retries, rollback and restore. Match every pilot posting to parallel books.
- [ ] **Accept when** Named finance, IT, product and pilot sponsor sign tested scope on exact build. Qualified tax reviewer signs any relied-on rule/output. Unresolved critical financial or access defects reachable in scope mean HOLD. Capture SME activation, support work and willingness to pay separately.
- [ ] **Verify** Attach the signed UAT workbook, exclusion register and decision record.

### 15 · Practice edition decision

- [ ] **Practice owner + CA partner** · Depends on 02 + 03 + 10 + 11; 13 before live use. Source selector: P11 · 02 TEN-003 · 01, 03, 04, 06.
- [ ] Trace src/shell/ProductionShell.tsx and demo reference src/workspaces/W12_FirmCockpit.tsx. Validate monthly close-file demand with practicing firms before building production roster, engagement grants, deadlines, exceptions, working-paper links, reviewed version and handover. Scope portfolio totals and exports to grants.
- [ ] **Accept when** Two-client fixture, separate preparers, partner and temporary auditor. Switch with open draft, revoke one assignment, reopen authorized evidence. No cross-client posting or stale access. Record reviewer/client/period/version and independent partner UAT. Decide separately on paid practice release.
- [ ] **Verify** From the repository root run `npx --no-install vitest run server/tests/integration/auth.test.ts server/tests/integration/close.test.ts server/tests/integration/reports.test.ts` against disposable PostgreSQL. Extend focused coverage for the stated acceptance cases.
