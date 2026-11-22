# Release verification and pilot acceptance

**Decision — hold the live pilot.** The frozen source at `69b20bff8c8c92ab5ffc59d1bdafc5710e3644e7` passed 11 of the 15 build and verification commands below. Four commands could not establish a PostgreSQL connection in the managed Windows execution environment. Independent single-user PostgreSQL execution verified all 29 migration SQL pairs and reproduced a financial reporting defect. No staging deployment, customer-data access, or pilot sign-off took place.

## Execution record

The source came from a Git archive of the commit. It contained no local environment file. Node 24.7.0 and npm 11.5.1 ran from Windows. The offline lockfile install failed with EPERM creating `node_modules/@vitest` (evidence/install-offline.log). The runs used isolated copies of installed root and server dependencies. The source secret scanner used its file-walk fallback in the archive. Timings are wall-clock seconds, with some independent gates run concurrently. The table transcribes the local execution receipts. Raw logs remained in the review workspace; this handoff includes their decision-relevant results. PostgreSQL was 17.11 locally. CI uses Ubuntu, Node 24 and PostgreSQL 16.15.

| npm script | Exit | Seconds | Evidence |
|---|---:|---:|---|
| check:secrets | 0 | 12.1 | High-confidence scanner found no matching secrets in the archived source. |
| typecheck | 0 | 315.0 | App, app tests and server compiled under the configured checks. |
| lint | 0 | 57.2 | No diagnostics emitted. |
| format:check | 0 | 21.5 | Prettier accepted all matched files. |
| test | 0 | 92.1 | 37 files, 236 tests passed, zero skipped. Includes server units. |
| test:server | 1 | 84.1 | 19 file-level setup failures, 19 files passed; 132 tests passed and 139 skipped. Integration setup reported connect EACCES. Counts overlap root tests. |
| migrate | 1 | 6.3 | Managed loopback access denied before migration execution. |
| migrate:status | 1 | 5.0 | Same connection failure before ledger inspection. |
| selfcheck | 0 | 13.3 | Domain/actions/import/gate scripts passed, including 25/25 tax vectors and generation of the nine-tab audit pack. |
| selfcheck:render | 0 | 10.0 | Sign-in, protected entry, landing and authenticated shell rendered. |
| drill:backup-restore | 1 | 2.2 | Could not connect before creating the source database. |
| build | 0 | 237.7 | Vite built the frontend; missing VITE_PUBLIC_SITE_URL caused localhost canonical/Open Graph URLs. |
| check:bundle | 0 | 3.0 | 120 chunks within configured budgets. |
| check:built-security | 0 | 2.4 | 13 static build metadata checks passed. |
| build:server | 0 | 30.9 | Server TypeScript production build succeeded. |

The private server logged readiness on loopback. Both the Node driver and psql received a socket permission denial (Windows 10013 for psql). The 139 skipped tests provide no evidence about their accounting or HTTP assertions. The independent single-user runs below use the PostgreSQL engine without opening a network socket.

## Database and financial evidence

| Exercise | Observed outcome | Release boundary |
|---|---|---|
| Clean SQL installation, rollback and reapply | In a second fresh cluster, executed each migration SQL file transactionally. 29 up, 29 down in reverse order and 29 up again, with zero PostgreSQL errors in 87 executions. See evidence/pg-single-migrations.log. | Empty-schema SQL compatibility on PG17. Runner advisory locking, checksum ledger, populated upgrade and CI-major behavior require rehearsal. |
| Synthetic physical recovery | Inserted one known demo-request row into the migrated cluster, shut it down, copied the stopped cluster to a different directory and opened the copy. Source and recovered copy each contained the matching sentinel and 93 public tables. Local copy and checks took 5.5 seconds. See evidence/pg-offline-cold-copy.log. | This verifies a local cold-copy recovery. Encrypted offsite retrieval, logical pg_dump/pg_restore, PITR, privileges, workload scale and measured production recovery targets remain open. |
| Two-month financial regression | A synthetic company has 100,000 poisha posted in July and 200,000 in August on withholding payable account 2140. The actual aggregation returned a single credit of 300,000 poisha. A July-only amount should be 100,000. See evidence/calendar-fixture.sql and evidence/calendar-fixture.log. | The SQL reproduces missing period scope on a two-month ledger. Correct the date bounds and repeat both periods through the user-facing calendar and export. |
| Cluster lifecycle | Offline single-user processes terminated after each command. The listener’s original host session ended. A subsequent pg_ctl status reported no running server in the available process context; the retained control file still recorded its previous running state. | Controlled shutdown of the separate listener could not be independently confirmed across sandbox sessions. It used loopback and synthetic credentials. |

## Staging release gates

1. **Build the intended immutable release.** Perform a clean lockfile install, run the listed gates in the CI PostgreSQL 16.15 environment, require zero integration skips and archive results alongside the image digest, frontend hash, versions and commit. Configure the actual public URL and check generated canonical URLs. The Compose defaults are for development.
2. **Prove the deployment.** Stage the release behind its intended HTTPS origin with real platform-injected configuration, secure cookies, a restricted runtime database role, verified database TLS, secrets and SMTP integration. Validate API readiness (`/health`), liveness (`/health/live`), sign-in, invite delivery, role revocation, frontend routes and edge headers. Capture logs, smoke results and release owner approval. Obtain a current image/dependency scan and resolve release-blocking findings.
3. **Rehearse a populated upgrade.** Use an approved sanitized representative dataset or synthetic equivalents with historical journals, open invoices, assets and close states. Baseline signed control totals; run the actual migration CLI, capture all 29 ledger checksums and status, rerun for idempotence, compare totals and check representative historical records. Independently run the repository’s backup/restore drill with matching tools.
4. **Rehearse recovery on a separate target.** Agree recovery time and maximum permitted data loss with finance and operations before the drill. Demonstrate encrypted offsite recovery or PITR, record the chosen recovery point and times, reconcile journal debits/credits, AR/AP, inventory, asset cost/accumulated depreciation, cash, VAT and audit continuity before routing any traffic. Retain the source and failed rollout evidence. Name the operator, approver and decision time for cutover or rollback.
5. **Collect pilot evidence.** Run the 25 scenarios in `docs/UAT_PLAN.md` with actual representatives and retain role, fixture, expected/actual amounts, trace ID, screen/export evidence and defect owner. Recheck month-boundary and cross-tenant visibility, maker/checker separation, refund/reversal, posted immutability and locked periods. Use two reporting months and EN/BN labels with keyboard and target viewport checks.
6. **Sign by responsibility.** Finance signs trial balance, subsidiary/control reconciliation, asset opening cost and accumulated depreciation, a depreciation run and disposal through the ledger. Tax reviewer signs applicable rule versions, sources and statutory outputs. IT signs restore, access/monitoring and rollback readiness. Product and pilot sponsor sign only after the approved pilot scope is demonstrated and every critical financial/security defect is closed. Record excluded workflows and the approved manual control for each. Reconcile every pilot posting to the existing books during parallel operation.

**Decision record.** Open until the reporting defect, other blocking findings in this review, database-backed CI, target-environment recovery and role-based UAT are evidenced. Existing release-checklist statements describe earlier project phases. This run produced no legal approval, production restore attestation or stakeholder signatures.



## Finance and operations acceptance workbook

All targets here are proposed for stakeholder agreement. Execute through ordinary user entry points and inspect the persisted state, audit event, UI, PDF and spreadsheet. Use only disposable synthetic fixtures until permitted gates pass.

| Fixture / actor | Expected accounting and product outcome |
|---|---|
| Single-company SME, English preparer, Bangla reviewer. Start with cash BDT 10,000 and opening equity BDT 10,000. Issue a BDT 2,000 credit invoice under an explicitly zero-tax synthetic policy and collect BDT 1,500. | Invoice Dr AR 2,000 / Cr Sales 2,000. Receipt Dr Bank 1,500 / Cr AR 1,500. End cash 11,500, AR 500, equity plus profit 12,000. Trial balance and ageing tie, exactly one receipt remains after retry, journal-to-voucher links survive restore. |
| Two dated filing events. TDS accrued BDT 1,000 in July and BDT 2,000 in August, no deposits. | Each period shows its own obligation under the agreed accrual basis. July stays 1,000 after August entries. The synthetic SQL exercise currently returns 3,000 in the aggregation. A filed acknowledgement preserves the approved July snapshot. |
| November payroll with one active, eligible employee at BDT 10,000 and one December joiner at BDT 40,000, zero deductions. | Only BDT 10,000 is accrued. Settlement uses the approved recipient and selected bank on the actual payment date. Changing a beneficiary after approval requires a new approval. The observed mocked-write test currently proposed BDT 50,000. |
| Enter an asset costing BDT 120,000 with residual 0, life 60 full months and straight-line policy. Use a synthetic zero-tax policy. | Acquisition Dr PPE 120,000 / Cr AP or Bank 120,000 exactly once. Full-month charge Dr Depreciation expense 2,000 / Cr Accumulated depreciation 2,000. After six full charges the carrying amount is 108,000. On approved cash sale for 110,000, Dr Bank 110,000 + Dr Accumulated depreciation 12,000 / Cr PPE 120,000 + Cr Gain 2,000. Book and cash balances tie to source voucher before and after restore. |
| Two-client practice with partner, separate preparers, and a temporary external reviewer. Review A, switch to B with an open draft, revoke the review assignment, reopen exported evidence. | Sign-off retains its original client, reviewer, period and version. Wrong-client draft never posts; the staff member receives only authorized company records and fields. Export access follows agreed revocation policy and historical evidence retains its original audience. |
| Service disruption during approvals, bulk import or close. Retry benign work and compare reports before/recovery. | Incomplete data is labelled unavailable. Retrying produces one set of postings. Partial import identifies successful rows and resolves any remainder. Approval count never becomes a misleading zero. Perform a restore to another instance, reconcile trial balance, payroll run and evidence, and document the difference from the chosen recovery point. |

**Scale and recovery hypotheses.** Start with 5 concurrent users, 10,000 journals and 300 assets for a single SME, then 50 client entities, 25 concurrent users and 1,001 chargeable assets in one company for a practice. Measure p50/p95 interacting with ordinary views, peak memory, SQL time, queueing, asset-run atomicity and portal/API errors. Proposed acceptance: 95% of routine reads under 2 seconds, payroll and asset batches complete exactly once or expose a resumable status, and report totals remain stable under concurrency. Before contracting, rehearse an initial RPO of 15 minutes and RTO of 4 hours on representative encrypted backups and provisioned infrastructure, then negotiate measured values and cost. Local cold-copy timing does not establish either target.

