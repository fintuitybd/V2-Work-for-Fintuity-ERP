import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { buildApp } from '../../src/app.ts';
import { withEnforcedRls, withTenantContext, withTransaction } from '../../src/db/transaction.ts';
import { previewFixedAssetDepreciation, runFixedAssetDepreciation } from '../../src/ledger/fixedAssetService.ts';
import { createJournalDraft, getTrialBalance, postJournal, reverseJournal } from '../../src/ledger/ledgerService.ts';
import { createLogger } from '../../src/logger.ts';
import { migrateUp } from '../../src/migrations/runner.ts';
import { loadAccountBalances, type AccountBalanceRow } from '../../src/reports/common.ts';
import { seedBaselineFixture, type BaselineFixture } from '../helpers/baselineFixture.ts';
import { authed, testConfig, type AppInstance } from '../helpers/identity.ts';
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from '../helpers/testDatabase.ts';

const databaseAvailable = Boolean(testDatabaseUrl());

type Queryable = Pick<Pool | PoolClient, 'query'>;

interface RawBalanceQueryRow {
  id: string;
  code: string;
  name_en: string;
  name_bn: string | null;
  account_type: string;
  sub_category: string;
  control_subledger: string;
  statement_note_ref: string | null;
  tax_classification: AccountBalanceRow['taxClassification'];
  opening_debit: string;
  opening_credit: string;
  period_debit: string;
  period_credit: string;
  closing_debit: string;
  closing_credit: string;
}

async function loadRawAccountBalancesReference(
  database: Queryable,
  companyId: string,
  from: string,
  to: string,
  branchId: string | null,
  branchScope: 'ALL' | 'UNASSIGNED' | 'BRANCH',
  accountId?: string,
): Promise<AccountBalanceRow[]> {
  const values: unknown[] = [companyId, from, to];
  let accountFilter = '';
  let lineAccountFilter = '';
  if (accountId) {
    values.push(accountId);
    accountFilter = `AND a.id = $${values.length}`;
    lineAccountFilter = `AND l.account_id = $${values.length}`;
  }
  let branchFilter = '';
  if (branchScope === 'UNASSIGNED') {
    branchFilter = 'AND j.branch_id IS NULL';
  } else if (branchId) {
    values.push(branchId);
    branchFilter = `AND j.branch_id = $${values.length}`;
  }
  const result = await database.query<RawBalanceQueryRow>(
    `SELECT a.id, a.code, a.name_en, a.name_bn, a.account_type, a.sub_category, a.control_subledger,
            a.statement_note_ref, a.tax_classification,
            COALESCE(m.opening_debit, 0)::text AS opening_debit,
            COALESCE(m.opening_credit, 0)::text AS opening_credit,
            COALESCE(m.period_debit, 0)::text AS period_debit,
            COALESCE(m.period_credit, 0)::text AS period_credit,
            COALESCE(m.closing_debit, 0)::text AS closing_debit,
            COALESCE(m.closing_credit, 0)::text AS closing_credit
       FROM accounts a
       LEFT JOIN (
         SELECT l.account_id,
                SUM(CASE WHEN j.posting_date < $2::date THEN l.debit_poisha ELSE 0 END) AS opening_debit,
                SUM(CASE WHEN j.posting_date < $2::date THEN l.credit_poisha ELSE 0 END) AS opening_credit,
                SUM(CASE WHEN j.posting_date >= $2::date AND j.posting_date <= $3::date THEN l.debit_poisha ELSE 0 END) AS period_debit,
                SUM(CASE WHEN j.posting_date >= $2::date AND j.posting_date <= $3::date THEN l.credit_poisha ELSE 0 END) AS period_credit,
                SUM(l.debit_poisha) AS closing_debit,
                SUM(l.credit_poisha) AS closing_credit
           FROM journal_lines l
           JOIN journals j ON j.company_id = l.company_id AND j.id = l.journal_id
          WHERE l.company_id = $1
            AND j.status IN ('POSTED', 'REVERSED')
            AND j.posting_date <= $3::date
            ${branchFilter}
            ${lineAccountFilter}
          GROUP BY l.account_id
       ) m ON m.account_id = a.id
      WHERE a.company_id = $1 ${accountFilter}
      ORDER BY a.code ASC`,
    values,
  );
  return result.rows.map((row) => ({
    id: row.id,
    code: row.code,
    nameEn: row.name_en,
    nameBn: row.name_bn,
    accountType: row.account_type,
    subCategory: row.sub_category,
    controlSubledger: row.control_subledger,
    statementNoteRef: row.statement_note_ref,
    taxClassification: row.tax_classification,
    openingDebit: BigInt(row.opening_debit),
    openingCredit: BigInt(row.opening_credit),
    periodDebit: BigInt(row.period_debit),
    periodCredit: BigInt(row.period_credit),
    closingDebit: BigInt(row.closing_debit),
    closingCredit: BigInt(row.closing_credit),
  }));
}

describe.skipIf(!databaseAvailable)('account_period_balances cubes and >1,000 fixed asset scale', () => {
  let database: TestDatabase;
  let app: AppInstance;
  let fixture: BaselineFixture;

  beforeAll(async () => {
    database = await createTestDatabase();
    await migrateUp({ pool: database.pool, nodeEnv: 'test' });
    const config = testConfig(database.url, { AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000' });
    app = await buildApp({ config, pool: database.pool, logger: createLogger(config) });
    fixture = await seedBaselineFixture(database.pool, app, { suffix: 'cubes-scale' });
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await database?.cleanup();
  });

  it('maintains account_period_balances cubes via trigger, enforces FORCE RLS, and matches raw full-history SQL bit-for-bit', async () => {
    const companyId = fixture.companies.alpha.id;
    const otherCompanyId = fixture.companies.beta.id;
    const { hq, ctg } = fixture.companies.alpha.branches;
    const { cash, revenue, expense } = fixture.companies.alpha.accounts;
    const sessionRes = await database.pool.query<{ id: string }>(
      `SELECT id FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [fixture.users.controller.id],
    );
    const auditBase = {
      organisationId: fixture.organisationId,
      companyId,
      actorUserId: fixture.users.controller.id,
      sessionId: sessionRes.rows[0]!.id,
      ip: '127.0.0.1',
      userAgent: 'vitest',
      requestId: 'req-cubes',
    };

    const postEntry = async (
      date: string,
      branchId: string | null,
      debitAccountId: string,
      creditAccountId: string,
      amountBdt: string,
      narration: string,
      idempotencyKey: string,
    ) => {
      const draft = await createJournalDraft(database.pool, {
        ...auditBase,
        date,
        branchId,
        narration,
        lines: [
          { accountId: debitAccountId, debit: amountBdt, credit: '0' },
          { accountId: creditAccountId, debit: '0', credit: amountBdt },
        ],
      });
      await postJournal(database.pool, {
        ...auditBase,
        journalId: draft.id,
        idempotencyKey,
      });
      return draft.id;
    };

    // Seed multi-period posted, branch-scoped, unassigned, reversed, and draft journals across Feb-May 2026
    // (2026-01 is LOCKED with baseline journals from seedBaselineFixture, exercising closed-period cubes too)
    const febRevTargetId = await postEntry(
      '2026-02-12',
      hq.id,
      cash.id,
      revenue.id,
      '1500.00',
      'Feb HQ sale to reverse in Feb',
      'cube-feb-rev-target',
    );
    await reverseJournal(database.pool, {
      ...auditBase,
      actorUserId: fixture.users.alphaAccountant.id,
      journalId: febRevTargetId,
      date: '2026-02-25',
      reason: 'Same-period reversal check',
      idempotencyKey: 'cube-feb-rev-offset',
    });

    const marCrossTargetId = await postEntry(
      '2026-03-08',
      ctg.id,
      expense.id,
      cash.id,
      '725.50',
      'Mar CTG expense to reverse in Apr',
      'cube-mar-cross-target',
    );
    await postEntry('2026-03-15', null, cash.id, revenue.id, '3100.00', 'Mar unassigned sale', 'cube-mar-unassigned');
    await postEntry('2026-03-22', hq.id, expense.id, cash.id, '400.00', 'Mar HQ expense', 'cube-mar-hq');

    await reverseJournal(database.pool, {
      ...auditBase,
      actorUserId: fixture.users.alphaAccountant.id,
      journalId: marCrossTargetId,
      date: '2026-04-05',
      reason: 'Cross-period reversal check',
      idempotencyKey: 'cube-apr-rev-offset',
    });
    await postEntry('2026-04-10', hq.id, cash.id, revenue.id, '2200.25', 'Apr HQ mid-month sale', 'cube-apr-hq-1');
    await postEntry('2026-04-20', null, expense.id, cash.id, '880.00', 'Apr unassigned expense', 'cube-apr-unassigned');
    await postEntry('2026-05-04', ctg.id, cash.id, revenue.id, '5000.00', 'May CTG future sale', 'cube-may-ctg');

    // Draft journal in Mar must NEVER enter cubes or balances
    await createJournalDraft(database.pool, {
      ...auditBase,
      date: '2026-03-18',
      branchId: hq.id,
      narration: 'Unposted Mar draft',
      lines: [
        { accountId: cash.id, debit: '9999.00', credit: '0' },
        { accountId: revenue.id, debit: '0', credit: '9999.00' },
      ],
    });

    // 1. Cube rows match raw journal_lines aggregation per (period_id, account_id, book_type, branch_key)
    const cubeDiff = await database.pool.query(
      `WITH raw_agg AS (
         SELECT j.company_id, j.period_id, l.account_id, j.book_type,
                COALESCE(j.branch_id, '00000000-0000-0000-0000-000000000000'::uuid) AS branch_key,
                SUM(l.debit_poisha)::bigint AS debit_poisha,
                SUM(l.credit_poisha)::bigint AS credit_poisha,
                COUNT(*)::bigint AS line_count
           FROM journals j
           JOIN journal_lines l ON l.company_id = j.company_id AND l.journal_id = j.id
          WHERE j.company_id = $1 AND j.status IN ('POSTED', 'REVERSED')
          GROUP BY j.company_id, j.period_id, l.account_id, j.book_type, COALESCE(j.branch_id, '00000000-0000-0000-0000-000000000000'::uuid)
       )
       SELECT r.period_id, r.account_id, r.branch_key,
              r.debit_poisha AS raw_debit, c.debit_poisha AS cube_debit,
              r.credit_poisha AS raw_credit, c.credit_poisha AS cube_credit,
              r.line_count AS raw_lines, c.line_count AS cube_lines
         FROM raw_agg r
         FULL OUTER JOIN account_period_balances c
           ON c.company_id = r.company_id
          AND c.period_id = r.period_id
          AND c.account_id = r.account_id
          AND c.book_type = r.book_type
          AND c.branch_key = r.branch_key
        WHERE COALESCE(c.company_id, r.company_id) = $1
          AND (
            r.debit_poisha IS DISTINCT FROM c.debit_poisha
            OR r.credit_poisha IS DISTINCT FROM c.credit_poisha
            OR r.line_count IS DISTINCT FROM c.line_count
          )`,
      [companyId],
    );
    expect(cubeDiff.rows).toEqual([]);

    // 2. FORCE RLS enforcement on account_period_balances
    const alphaCubeCount = await withTenantContext(
      database.pool,
      { companyId, organisationId: fixture.organisationId },
      async (client) => {
        const res = await client.query<{ count: number; distinct_companies: number }>(
          `SELECT count(*)::int AS count, count(DISTINCT company_id)::int AS distinct_companies
             FROM account_period_balances`,
        );
        expect(res.rows[0]!.count).toBeGreaterThan(0);
        expect(res.rows[0]!.distinct_companies).toBe(1);
        const crossTenant = await client.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM account_period_balances WHERE company_id = $1`,
          [otherCompanyId],
        );
        expect(crossTenant.rows[0]!.count).toBe(0);
        return res.rows[0]!.count;
      },
    );
    expect(alphaCubeCount).toBeGreaterThan(0);

    const unscopedCount = await withEnforcedRls(database.pool, async (client) => {
      const res = await client.query<{ count: number }>(`SELECT count(*)::int AS count FROM account_period_balances`);
      return res.rows[0]!.count;
    });
    expect(unscopedCount).toBe(0);

    // 3. Bit-for-bit equality between loadAccountBalances (cube + boundary) and raw full-history SQL
    const ranges = [
      ['2026-01-01', '2026-01-31'], // single whole locked month
      ['2026-02-01', '2026-04-30'], // prior whole + enclosed wholes
      ['2026-01-01', '2026-05-31'], // multi-month exact
      ['2026-03-10', '2026-03-20'], // single partial mid-month
      ['2026-02-15', '2026-04-15'], // partial start + whole middle + partial end
      ['2026-03-15', '2026-03-31'], // partial start to month end
      ['2026-03-01', '2026-03-15'], // month start to partial end
    ] as const;

    const scopes: Array<{ branchId: string | null; branchScope: 'ALL' | 'UNASSIGNED' | 'BRANCH' }> = [
      { branchId: null, branchScope: 'ALL' },
      { branchId: null, branchScope: 'UNASSIGNED' },
      { branchId: hq.id, branchScope: 'BRANCH' },
      { branchId: ctg.id, branchScope: 'BRANCH' },
    ];

    await withTenantContext(database.pool, { companyId, organisationId: fixture.organisationId }, async (client) => {
      for (const [from, to] of ranges) {
        for (const scope of scopes) {
          const actual = await loadAccountBalances(client, companyId, from, to, scope.branchId, scope.branchScope);
          const expected = await loadRawAccountBalancesReference(
            client,
            companyId,
            from,
            to,
            scope.branchId,
            scope.branchScope,
          );
          expect(actual).toEqual(expected);

          const singleAccountActual = await loadAccountBalances(
            client,
            companyId,
            from,
            to,
            scope.branchId,
            scope.branchScope,
            cash.id,
          );
          const singleAccountExpected = await loadRawAccountBalancesReference(
            client,
            companyId,
            from,
            to,
            scope.branchId,
            scope.branchScope,
            cash.id,
          );
          expect(singleAccountActual).toEqual(singleAccountExpected);
        }
      }
    });
  }, 60_000);

  it('posts 2,500 active fixed assets across multiple categories and accounts in one atomic summarized run', async () => {
    const companyId = fixture.companies.beta.id;
    const url = `/api/v1/companies/${companyId}`;
    const ownerCookies = fixture.users.owner.cookies;
    const period = fixture.companies.beta.periods.jan;

    const createAccount = async (
      code: string,
      nameEn: string,
      accountType: 'ASSET' | 'EXPENSE',
      subCategory: string,
      controlSubledger: 'FIXED_ASSETS' | 'NONE',
    ) => {
      const response = await authed(app, ownerCookies, 'POST', `${url}/accounts`, {
        code,
        nameEn,
        accountType,
        subCategory,
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger,
        taxMapping: {},
        isActive: true,
      });
      expect(response.statusCode, response.body).toBe(201);
      return response.json().account.id as string;
    };

    const costBldg = await createAccount('1511', 'Buildings Cost', 'ASSET', 'NON_CURRENT_ASSET', 'FIXED_ASSETS');
    const contraBldg = await createAccount(
      '1512',
      'Buildings Accum Depr',
      'ASSET',
      'NON_CURRENT_ASSET',
      'FIXED_ASSETS',
    );
    const expBldg = await createAccount('5311', 'Buildings Depr Expense', 'EXPENSE', 'OPERATING_EXPENSE', 'NONE');

    const costPlant = await createAccount('1521', 'Plant Cost', 'ASSET', 'NON_CURRENT_ASSET', 'FIXED_ASSETS');
    const contraPlant = await createAccount('1522', 'Plant Accum Depr', 'ASSET', 'NON_CURRENT_ASSET', 'FIXED_ASSETS');
    const expPlant = await createAccount('5321', 'Plant Depr Expense', 'EXPENSE', 'OPERATING_EXPENSE', 'NONE');

    const costComp = await createAccount('1531', 'Computers Cost', 'ASSET', 'NON_CURRENT_ASSET', 'FIXED_ASSETS');
    const contraComp = await createAccount(
      '1532',
      'Computers Accum Depr',
      'ASSET',
      'NON_CURRENT_ASSET',
      'FIXED_ASSETS',
    );
    const expComp = await createAccount('5331', 'Computers Depr Expense', 'EXPENSE', 'OPERATING_EXPENSE', 'NONE');

    // Seed 2,500 active assets: 834 BUILDING, 833 PLANT_MACHINERY, 833 COMPUTERS
    // Straight-line: cost = 120,000 poisha (BDT 1,200.00), life = 60 months -> 2,000 poisha/month each.
    // Total depreciation = 2,500 * 2,000 = 5,000,000 poisha (BDT 50,000.00).
    await database.pool.query(
      `WITH seeded AS (
         INSERT INTO fixed_assets (
           company_id, branch_id, asset_code, name_en, category, acquisition_date, cost_poisha,
           useful_life_months, tax_wdv_poisha, asset_account_id, accumulated_depr_account_id,
           depr_expense_account_id, created_by
         )
         SELECT $1,
                NULL,
                'SCALE-' || lpad(n::text, 4, '0'),
                'Scale Asset ' || n,
                CASE (n % 3)
                  WHEN 0 THEN 'BUILDING'
                  WHEN 1 THEN 'PLANT_MACHINERY'
                  ELSE 'COMPUTERS'
                END,
                '2026-01-01',
                120000,
                60,
                120000,
                CASE (n % 3) WHEN 0 THEN $2::uuid WHEN 1 THEN $5::uuid ELSE $8::uuid END,
                CASE (n % 3) WHEN 0 THEN $3::uuid WHEN 1 THEN $6::uuid ELSE $9::uuid END,
                CASE (n % 3) WHEN 0 THEN $4::uuid WHEN 1 THEN $7::uuid ELSE $10::uuid END,
                $11::uuid
           FROM generate_series(1, 2500) AS n
         RETURNING id, company_id, created_by
       )
       INSERT INTO fixed_asset_movements (
         company_id, asset_id, effective_date, movement_type,
         gross_poisha, accumulated_poisha, tax_wdv_poisha, months_depreciated, actor_user_id, policy
       )
       SELECT company_id, id, '2026-01-01', 'REGISTRATION', 120000, 0, 120000, 0, created_by,
              '{"taxRateBps":1000}'::jsonb
         FROM seeded`,
      [
        companyId,
        costBldg,
        contraBldg,
        expBldg,
        costPlant,
        contraPlant,
        expPlant,
        costComp,
        contraComp,
        expComp,
        fixture.users.owner.id,
      ],
    );

    const preview = await previewFixedAssetDepreciation(database.pool, {
      companyId,
      periodId: period.id,
    });
    expect(preview.list).toHaveLength(2500);
    expect(preview.journalBatchCount).toBe(1);
    expect(preview.journalLines).toHaveLength(6); // 2 * 3 distinct (expense, contra) pairs
    expect(preview.totalDeprPoisha).toBe('5000000');

    const ownerSessionRes = await database.pool.query<{ id: string }>(
      `SELECT id FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [fixture.users.owner.id],
    );
    const runResult = await runFixedAssetDepreciation(database.pool, {
      organisationId: fixture.organisationId,
      companyId,
      actorUserId: fixture.users.owner.id,
      sessionId: ownerSessionRes.rows[0]!.id,
      ip: '127.0.0.1',
      userAgent: 'vitest',
      requestId: 'req-scale-2500',
      periodId: period.id,
      previewToken: preview.previewToken,
    });

    expect(runResult.assetsProcessed).toBe(2500);
    expect(runResult.totalDepreciationPoisha).toBe('5000000');
    expect(runResult.journalIds).toHaveLength(1);
    const postedJournalId = runResult.journalIds[0]!;

    const glCheck = await database.pool.query<{
      line_count: number;
      total_debit: string;
      total_credit: string;
    }>(
      `SELECT count(*)::int AS line_count,
              COALESCE(sum(debit_poisha), 0)::text AS total_debit,
              COALESCE(sum(credit_poisha), 0)::text AS total_credit
         FROM journal_lines
        WHERE company_id = $1 AND journal_id = $2`,
      [companyId, postedJournalId],
    );
    expect(glCheck.rows[0]).toEqual({
      line_count: 6,
      total_debit: '5000000',
      total_credit: '5000000',
    });

    const movementCheck = await database.pool.query<{ count: number; total_book: string }>(
      `SELECT count(*)::int AS count,
              COALESCE(sum(book_depreciation_poisha), 0)::text AS total_book
         FROM fixed_asset_movements
        WHERE company_id = $1
          AND run_id = $2
          AND journal_id = $3
          AND movement_type = 'DEPRECIATION'`,
      [companyId, runResult.run.id, postedJournalId],
    );
    expect(movementCheck.rows[0]).toEqual({
      count: 2500,
      total_book: '5000000',
    });

    // Verify account_period_balances cube matches Trial Balance for Beta Jan 2026
    const cubeRows = await database.pool.query<{
      account_id: string;
      debit_poisha: string;
      credit_poisha: string;
    }>(
      `SELECT account_id,
              SUM(debit_poisha)::text AS debit_poisha,
              SUM(credit_poisha)::text AS credit_poisha
         FROM account_period_balances
        WHERE company_id = $1 AND period_id = $2
        GROUP BY account_id`,
      [companyId, period.id],
    );
    const cubeMap = new Map(cubeRows.rows.map((r) => [r.account_id, r]));

    const tb = await withTransaction(database.pool, (client) =>
      getTrialBalance(client, companyId, {
        periodId: period.id,
        from: '2026-01-01',
        to: '2026-01-31',
        branchId: null,
        branchScope: 'ALL',
      }),
    );
    expect(tb.balanced).toBe(true);
    for (const row of tb.rows) {
      const cube = cubeMap.get(row.accountId);
      expect(row.periodDebitPoisha).toBe(cube?.debit_poisha ?? '0');
      expect(row.periodCreditPoisha).toBe(cube?.credit_poisha ?? '0');
    }
  }, 60_000);
});
