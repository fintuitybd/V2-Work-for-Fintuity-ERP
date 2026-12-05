import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { parseBdtToPoisha } from '../../src/company/money.ts';
import { withTransaction } from '../../src/db/transaction.ts';
import { createLogger } from '../../src/logger.ts';
import {
  auditLegacyPostingCollisions,
  computeCanonicalPostingFingerprint,
  computeJournalDigestV1,
  computeJournalDigestV2,
  postSystemJournalWithinTransaction,
  reverseJournalWithinTransaction,
  verifyCompanyJournalHashChain,
} from '../../src/ledger/ledgerService.ts';
import { migrateUp } from '../../src/migrations/runner.ts';
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from '../helpers/testDatabase.ts';
import {
  authHeaders,
  authed,
  login,
  seedCompanyMembership,
  seedMembership,
  seedOrganisation,
  seedUser,
  testConfig,
  type AppInstance,
  type AuthCookies,
} from '../helpers/identity.ts';

const databaseAvailable = Boolean(testDatabaseUrl());

const COMPANY_PROFILE = {
  entityType: 'PRIVATE_LIMITED',
  industry: 'TRADING_DISTRIBUTION',
  tin: '123456789',
  bin: '123456789-0101',
  rjscNo: 'C-12345/2024',
  address: 'House 12, Road 5, Banani, Dhaka 1213',
  phone: '+8801700000000',
  email: 'finance@example.test',
  reportingFramework: 'IFRS_FOR_SMES_BFRS',
};

const ACCOUNTS = [
  {
    key: 'bank',
    code: '1010',
    nameEn: 'Bank current account',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'BANK_MFS',
  },
  {
    key: 'ar',
    code: '1100',
    nameEn: 'Trade receivables',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'AR',
  },
  {
    key: 'ap',
    code: '2000',
    nameEn: 'Trade payables',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'AP',
  },
  {
    key: 'capital',
    code: '3000',
    nameEn: 'Share capital',
    accountType: 'EQUITY',
    subCategory: 'EQUITY_CAPITAL',
    ifrsCategory: 'FINANCING',
    controlSubledger: 'NONE',
  },
  {
    key: 'revenue',
    code: '4000',
    nameEn: 'Service revenue',
    accountType: 'REVENUE',
    subCategory: 'OPERATING_REVENUE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
  },
  {
    key: 'expense',
    code: '5000',
    nameEn: 'Office expense',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
  },
] as const;

interface Fixture {
  label: string;
  organisationId: string;
  companyId: string;
  ownerId: string;
  ownerCookies: AuthCookies;
  controllerId: string;
  controllerCookies: AuthCookies;
  accountantId: string;
  accountantCookies: AuthCookies;
  auditorId: string;
  auditorCookies: AuthCookies;
  accounts: Record<string, { id: string; code: string }>;
  periods: Array<{ id: string; code: string; status: string }>;
}

describe.skipIf(!databaseAvailable)('Phase 5 server-authoritative ledger', () => {
  let database: TestDatabase;
  let app: AppInstance;

  beforeAll(async () => {
    database = await createTestDatabase();
    await migrateUp({ pool: database.pool, nodeEnv: 'test' });
    const config = testConfig(database.url, { AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000' });
    app = await buildApp({ config, pool: database.pool, logger: createLogger(config) });
  });

  afterAll(async () => {
    await app?.close();
    await database?.cleanup();
  });

  function unique(label: string): string {
    return `${label}-${randomUUID().slice(0, 8)}`;
  }

  async function authedWithHeaders(
    cookies: AuthCookies,
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    payload?: string | Record<string, unknown>,
    headers: Record<string, string> = {},
  ) {
    return app.inject({
      method,
      url,
      headers: { ...authHeaders(cookies), ...headers },
      ...(payload === undefined ? {} : { payload }),
    });
  }

  async function createFixture(label: string): Promise<Fixture> {
    const suffix = unique(label);
    const emailSlug = suffix
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const organisationId = await seedOrganisation(database.pool, `Organisation ${suffix}`);
    const ownerEmail = `owner-${emailSlug}@example.test`;
    const controllerEmail = `controller-${emailSlug}@example.test`;
    const accountantEmail = `accountant-${emailSlug}@example.test`;
    const auditorEmail = `auditor-${emailSlug}@example.test`;

    const ownerId = await seedUser(database.pool, { email: ownerEmail, name: `Owner ${suffix}` });
    const controllerId = await seedUser(database.pool, { email: controllerEmail, name: `Controller ${suffix}` });
    const accountantId = await seedUser(database.pool, { email: accountantEmail, name: `Accountant ${suffix}` });
    const auditorId = await seedUser(database.pool, { email: auditorEmail, name: `Auditor ${suffix}` });

    await seedMembership(database.pool, organisationId, ownerId, 'OWNER');
    const controllerMembershipId = await seedMembership(database.pool, organisationId, controllerId, 'CONTROLLER');
    const accountantMembershipId = await seedMembership(database.pool, organisationId, accountantId, 'ACCOUNTANT');
    const auditorMembershipId = await seedMembership(database.pool, organisationId, auditorId, 'AUDITOR');

    const ownerCookies = (await login(app, ownerEmail)).cookies;
    const controllerCookies = (await login(app, controllerEmail)).cookies;
    const accountantCookies = (await login(app, accountantEmail)).cookies;
    const auditorCookies = (await login(app, auditorEmail)).cookies;

    const companyResponse = await authed(
      app,
      ownerCookies,
      'POST',
      `/api/v1/organisations/${organisationId}/companies`,
      {
        legalName: `${label} Ltd`,
        tradeName: `${label} Trade`,
        ...COMPANY_PROFILE,
      },
    );
    expect(companyResponse.statusCode, companyResponse.body).toBe(201);
    const companyId = companyResponse.json().company.id as string;

    await seedCompanyMembership(database.pool, organisationId, companyId, controllerMembershipId);
    await seedCompanyMembership(database.pool, organisationId, companyId, accountantMembershipId);
    await seedCompanyMembership(database.pool, organisationId, companyId, auditorMembershipId);

    const fiscalResponse = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/fiscal-years`, {
      startDate: '2025-01-01',
      endDate: '2025-12-31',
    });
    expect(fiscalResponse.statusCode, fiscalResponse.body).toBe(201);
    const fiscalYear = fiscalResponse.json().fiscalYear;

    const accounts: Record<string, { id: string; code: string }> = {};
    for (const account of ACCOUNTS) {
      const response = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/accounts`, {
        code: account.code,
        nameEn: account.nameEn,
        accountType: account.accountType,
        subCategory: account.subCategory,
        ifrsCategory: account.ifrsCategory,
        controlSubledger: account.controlSubledger,
        taxMapping: {},
        isActive: true,
      });
      expect(response.statusCode, response.body).toBe(201);
      accounts[account.key] = { id: response.json().account.id, code: response.json().account.code };
    }

    return {
      label,
      organisationId,
      companyId,
      ownerId,
      ownerCookies,
      controllerId,
      controllerCookies,
      accountantId,
      accountantCookies,
      auditorId,
      auditorCookies,
      accounts,
      periods: fiscalYear.periods.map((period: any) => ({
        id: period.id,
        code: period.code,
        status: period.status,
      })),
    };
  }

  function journalBody(
    fixture: Fixture,
    overrides: Partial<{
      date: string;
      narration: string;
      debitAccount: string;
      creditAccount: string;
      amount: string;
      lineOverrides: Array<Record<string, unknown>>;
    }> = {},
  ): Record<string, unknown> {
    const debitAccount = overrides.debitAccount ?? fixture.accounts.bank!.id;
    const creditAccount = overrides.creditAccount ?? fixture.accounts.revenue!.id;
    const amount = overrides.amount ?? '1000.00';
    return {
      date: overrides.date ?? '2025-01-15',
      narration: overrides.narration ?? 'Manual test journal',
      attachmentReference: 'TEST-EVIDENCE-001',
      lines: overrides.lineOverrides ?? [
        { accountId: debitAccount, debit: amount, credit: '0', memo: 'Debit line' },
        { accountId: creditAccount, debit: '0', credit: amount, memo: 'Credit line' },
      ],
    };
  }

  async function createDraft(fixture: Fixture, body: Record<string, unknown>, cookies = fixture.accountantCookies) {
    const response = await authed(app, cookies, 'POST', `/api/v1/companies/${fixture.companyId}/journals`, body);
    expect(response.statusCode, response.body).toBe(201);
    return response.json().journal;
  }

  async function submitJournal(fixture: Fixture, journalId: string, cookies = fixture.accountantCookies) {
    const response = await authed(
      app,
      cookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${journalId}/submit`,
    );
    expect(response.statusCode, response.body).toBe(200);
    return response.json().journal;
  }

  async function postJournalRequest(
    fixture: Fixture,
    journalId: string,
    key?: string,
    cookies = fixture.accountantCookies,
  ) {
    return authedWithHeaders(
      cookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${journalId}/post`,
      undefined,
      key ? { 'idempotency-key': key } : {},
    );
  }

  async function createSubmitAndPost(fixture: Fixture, body: Record<string, unknown>, key?: string) {
    const draft = await createDraft(fixture, body);
    await submitJournal(fixture, draft.id);
    const response = await postJournalRequest(fixture, draft.id, key);
    expect(response.statusCode, response.body).toBe(200);
    return response.json().journal;
  }

  async function postOpeningBatch(fixture: Fixture, batchId: string, key?: string) {
    return authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/opening-balances/${batchId}/post`,
      undefined,
      key ? { 'idempotency-key': key } : {},
    );
  }

  it('posts a balanced manual journal exactly once and returns it to another user', async () => {
    const fixture = await createFixture('Posting');
    const draft = await createDraft(fixture, journalBody(fixture));
    expect(draft.status).toBe('DRAFT');
    expect(draft.balanced).toBe(true);
    expect(draft.totalDebitPoisha).toBe('100000');
    expect(draft.totalCreditPoisha).toBe('100000');

    const submitted: any = await submitJournal(fixture, draft.id);
    expect(submitted.status).toBe('SUBMITTED');
    expect(submitted.submittedByName).toContain('Accountant');

    const first = await postJournalRequest(fixture, draft.id, 'journal-post-1');
    expect(first.statusCode, first.body).toBe(200);
    const posted = first.json().journal;
    expect(posted.status).toBe('POSTED');
    expect(posted.journalNumber).toBe('JE-2025-01-0001');
    expect(posted.postedAt).toBeTruthy();
    expect(posted.idempotencyKeyUsed).toBe(true);
    expect(first.json().replayed).toBe(false);

    const replay = await postJournalRequest(fixture, draft.id, 'journal-post-1');
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json().replayed).toBe(true);
    expect(replay.json().journal.id).toBe(posted.id);
    expect(replay.json().journal.journalNumber).toBe(posted.journalNumber);

    const differentKey = await postJournalRequest(fixture, draft.id, 'journal-post-2');
    expect(differentKey.statusCode).toBe(409);
    expect(differentKey.json().code).toBe('JOURNAL_ALREADY_POSTED');

    const detail = await authed(
      app,
      fixture.auditorCookies,
      'GET',
      `/api/v1/companies/${fixture.companyId}/journals/${draft.id}`,
    );
    expect(detail.statusCode, detail.body).toBe(200);
    const journal = detail.json().journal;
    expect(journal.lines).toHaveLength(2);
    expect(journal.lines.map((line: any) => line.accountCode)).toEqual(['1010', '4000']);
    expect(journal.auditTrail.map((event: any) => event.action)).toEqual(
      expect.arrayContaining(['journal.created', 'journal.submitted', 'journal.posted']),
    );

    const list = await authed(app, fixture.auditorCookies, 'GET', `/api/v1/companies/${fixture.companyId}/journals`);
    expect(list.statusCode, list.body).toBe(200);
    expect(list.json().total).toBe(1);
    expect(list.json().entries[0].journalNumber).toBe(posted.journalNumber);

    const trialBalance = await authed(
      app,
      fixture.auditorCookies,
      'GET',
      `/api/v1/companies/${fixture.companyId}/trial-balance?periodId=${fixture.periods[0]!.id}`,
    );
    expect(trialBalance.statusCode, trialBalance.body).toBe(200);
    const tb = trialBalance.json().trialBalance;
    expect(tb.balanced).toBe(true);
    expect(tb.totals.closingDebitPoisha).toBe('100000');
    expect(tb.totals.closingCreditPoisha).toBe('100000');
    expect(tb.totals.differencePoisha).toBe('0');
    const bankRow = tb.rows.find((row: any) => row.accountCode === '1010');
    expect(bankRow.closingDebitPoisha).toBe('100000');
    const revenueRow = tb.rows.find((row: any) => row.accountCode === '4000');
    expect(revenueRow.closingCreditPoisha).toBe('100000');

    const drill = await authed(
      app,
      fixture.auditorCookies,
      'GET',
      `/api/v1/companies/${fixture.companyId}/trial-balance/${fixture.accounts.bank!.id}?periodId=${fixture.periods[0]!.id}`,
    );
    expect(drill.statusCode, drill.body).toBe(200);
    expect(drill.json().lines).toHaveLength(1);
    expect(drill.json().lines[0].journalNumber).toBe(posted.journalNumber);
    expect(drill.json().lines[0].runningNetPoisha).toBe('100000');

    const stored = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM journals WHERE company_id = $1`,
      [fixture.companyId],
    );
    expect(stored.rows[0]!.count).toBe('1');
  });

  it('rejects unbalanced, zero-line, unknown-account and inactive-account journals, and the database rejects unbalanced posted rows', async () => {
    const fixture = await createFixture('Validation');

    const zeroLines = await authed(
      app,
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals`,
      { date: '2025-01-15', narration: 'Zero lines', lines: [] },
    );
    expect(zeroLines.statusCode).toBe(400);
    expect(zeroLines.json().code).toBe('VALIDATION_FAILED');

    const unbalanced = await createDraft(
      fixture,
      journalBody(fixture, {
        lineOverrides: [
          { accountId: fixture.accounts.bank!.id, debit: '100.00', credit: '0' },
          { accountId: fixture.accounts.revenue!.id, debit: '0', credit: '50.00' },
        ],
      }),
    );
    expect(unbalanced.totalDebitPoisha).toBe('10000');
    expect(unbalanced.totalCreditPoisha).toBe('5000');
    expect(unbalanced.balanced).toBe(false);
    const unbalancedSubmit = await authed(
      app,
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${unbalanced.id}/submit`,
    );
    expect(unbalancedSubmit.statusCode).toBe(409);
    expect(unbalancedSubmit.json().code).toBe('JOURNAL_UNBALANCED');

    const unknown = await authed(
      app,
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals`,
      journalBody(fixture, { creditAccount: '00000000-0000-4000-8000-000000000000' }),
    );
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json().code).toBe('JOURNAL_ACCOUNT_INVALID');

    await database.pool.query(`UPDATE accounts SET is_active = false WHERE company_id = $1 AND id = $2`, [
      fixture.companyId,
      fixture.accounts.expense!.id,
    ]);
    const inactive = await authed(
      app,
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals`,
      journalBody(fixture, {
        debitAccount: fixture.accounts.bank!.id,
        creditAccount: fixture.accounts.expense!.id,
      }),
    );
    expect(inactive.statusCode).toBe(400);
    expect(inactive.json().code).toBe('JOURNAL_ACCOUNT_INACTIVE');

    // Database backstop: a DRAFT may be unbalanced, but promoting it to POSTED at the SQL layer
    // must fail at COMMIT because the deferred integrity trigger recomputes the lines.
    const periodId = fixture.periods[0]!.id;
    const inserted = await database.pool.query<{ id: string }>(
      `INSERT INTO journals (
         company_id, book_type, period_id, document_date, posting_date, source_module,
         narration_en, currency, status, created_by
       ) VALUES ($1,'STATUTORY_BD',$2,'2025-01-20','2025-01-20','MANUAL_JOURNAL',
                 'Database trigger check','BDT','DRAFT',$3)
       RETURNING id`,
      [fixture.companyId, periodId, fixture.ownerId],
    );
    const journalId = inserted.rows[0]!.id;
    await database.pool.query(
      `INSERT INTO journal_lines (company_id, journal_id, line_no, account_id, debit_poisha, credit_poisha)
       VALUES ($1,$2,1,$3,5000,0), ($1,$2,2,$4,0,1000)`,
      [fixture.companyId, journalId, fixture.accounts.bank!.id, fixture.accounts.revenue!.id],
    );
    await expect(
      database.pool.query(
        `UPDATE journals
            SET status = 'POSTED', journal_number = 'DB-BAD-1', posted_at = now(), posted_by = $3
          WHERE company_id = $1 AND id = $2`,
        [fixture.companyId, journalId, fixture.ownerId],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('enforces OPEN/CLOSED/LOCKED/UNKNOWN periods server-side and audits controlled close and reopen', async () => {
    const fixture = await createFixture('Periods');
    const january = fixture.periods[0]!;
    const february = fixture.periods[1]!;

    // A legacy/manual CLOSED state must still reject normal posting. New closes use the controlled
    // close workflow below; this fixture simulates a period already closed by an earlier process.
    await database.pool.query(`UPDATE periods SET status = 'CLOSED' WHERE company_id = $1 AND id = $2`, [
      fixture.companyId,
      january.id,
    ]);

    const januaryDraft = await createDraft(fixture, journalBody(fixture, { date: '2025-01-15' }));
    const submitClosed = await authed(
      app,
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${januaryDraft.id}/submit`,
    );
    expect(submitClosed.statusCode).toBe(409);
    expect(submitClosed.json().code).toBe('PERIOD_NOT_OPEN');

    const directPostClosed = await postJournalRequest(fixture, januaryDraft.id, 'closed-period-post');
    expect(directPostClosed.statusCode).toBe(409);
    expect(directPostClosed.json().code).toBe('PERIOD_NOT_OPEN');

    const unknownDate = await authed(
      app,
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals`,
      journalBody(fixture, { date: '2026-02-15' }),
    );
    expect(unknownDate.statusCode).toBe(400);
    expect(unknownDate.json().code).toBe('PERIOD_NOT_FOUND');

    const reopen = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/periods/${january.id}/reopen`,
      { reason: 'Late adjusting journal approved by the controller' },
    );
    expect(reopen.statusCode, reopen.body).toBe(200);
    expect(reopen.json().status).toBe('OPEN');
    await submitJournal(fixture, januaryDraft.id);
    const posted = await postJournalRequest(fixture, januaryDraft.id, 'reopened-period-post');
    expect(posted.statusCode, posted.body).toBe(200);
    expect(posted.json().journal.status).toBe('POSTED');

    const closeRun = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/close-runs`,
      { periodId: february.id },
    );
    expect(closeRun.statusCode, closeRun.body).toBe(201);
    const runId = closeRun.json().closeRun.id as string;
    const submittedRun = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/close-runs/${runId}/submit`,
      { evidenceReference: 'CLOSE-EVIDENCE-2025-02' },
    );
    expect(submittedRun.statusCode, submittedRun.body).toBe(200);
    const approvedRun = await authed(
      app,
      fixture.controllerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/close-runs/${runId}/decide`,
      { decision: 'APPROVE', reason: 'February controls reviewed and approved' },
    );
    expect(approvedRun.statusCode, approvedRun.body).toBe(200);
    expect(approvedRun.json().closeRun.periodStatus).toBe('LOCKED');
    expect(approvedRun.json().closeRun.preparedBy).not.toBe(approvedRun.json().closeRun.decidedBy);

    const februaryDraft = await createDraft(fixture, journalBody(fixture, { date: '2025-02-10' }));
    const submitLocked = await authed(
      app,
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${februaryDraft.id}/submit`,
    );
    expect(submitLocked.statusCode).toBe(409);
    expect(submitLocked.json().code).toBe('PERIOD_NOT_OPEN');
    expect(submitLocked.json().details.status).toBe('LOCKED');

    const audit = await database.pool.query<{ action: string; reason: string; actor_user_id: string }>(
      `SELECT action, reason, actor_user_id FROM audit_events
        WHERE company_id = $1 AND entity_type IN ('period', 'close_run')
          AND action IN ('period.reopened', 'close.run_created', 'close.run_submitted', 'close.run_approved', 'period.locked')
        ORDER BY created_at ASC`,
      [fixture.companyId],
    );
    const actions = audit.rows.map((row) => row.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'period.reopened',
        'close.run_created',
        'close.run_submitted',
        'close.run_approved',
        'period.locked',
      ]),
    );
    expect(audit.rows.find((row) => row.action === 'period.reopened')?.reason).toBe(
      'Late adjusting journal approved by the controller',
    );
    expect(audit.rows.find((row) => row.action === 'close.run_approved')?.actor_user_id).toBe(fixture.controllerId);
  });

  it('allocates unique sequential numbers under concurrency and fails loudly when the sequence is forced backwards', async () => {
    const fixture = await createFixture('Concurrency');
    const firstDraft = await createDraft(fixture, journalBody(fixture, { narration: 'Concurrent A' }));
    const secondDraft = await createDraft(fixture, journalBody(fixture, { narration: 'Concurrent B' }));
    await submitJournal(fixture, firstDraft.id);
    await submitJournal(fixture, secondDraft.id);

    const [firstResponse, secondResponse] = await Promise.all([
      postJournalRequest(fixture, firstDraft.id, 'concurrent-a'),
      postJournalRequest(fixture, secondDraft.id, 'concurrent-b'),
    ]);
    expect(firstResponse.statusCode, firstResponse.body).toBe(200);
    expect(secondResponse.statusCode, secondResponse.body).toBe(200);
    const numbers = [firstResponse.json().journal.journalNumber, secondResponse.json().journal.journalNumber].sort();
    expect(numbers).toEqual(['JE-2025-01-0001', 'JE-2025-01-0002']);

    await database.pool.query(
      `UPDATE number_sequences SET next_value = 1 WHERE company_id = $1 AND doc_type = 'JOURNAL'`,
      [fixture.companyId],
    );
    const conflictDraft = await createDraft(fixture, journalBody(fixture, { narration: 'Sequence conflict' }));
    await submitJournal(fixture, conflictDraft.id);
    const conflict = await postJournalRequest(fixture, conflictDraft.id, 'sequence-conflict');
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().code).toBe('JOURNAL_NUMBER_CONFLICT');

    const postedCount = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM journals WHERE company_id = $1 AND status = 'POSTED'`,
      [fixture.companyId],
    );
    expect(postedCount.rows[0]!.count).toBe('2');

    const sameDraft = await createDraft(fixture, journalBody(fixture, { narration: 'Same journal race' }));
    await submitJournal(fixture, sameDraft.id);
    await database.pool.query(
      `UPDATE number_sequences SET next_value = 3 WHERE company_id = $1 AND doc_type = 'JOURNAL'`,
      [fixture.companyId],
    );
    const same = await Promise.all([
      postJournalRequest(fixture, sameDraft.id, 'same-key'),
      postJournalRequest(fixture, sameDraft.id, 'same-key'),
    ]);
    expect(same.map((response) => response.statusCode)).toEqual([200, 200]);
    expect(same.map((response) => response.json().replayed).sort()).toEqual([false, true]);
    expect(same[0]!.json().journal.id).toBe(same[1]!.json().journal.id);
  });

  it('reverses a posted journal with a linked, reason-bearing reversal and blocks a second reversal', async () => {
    const fixture = await createFixture('Reversal');
    const posted = await createSubmitAndPost(fixture, journalBody(fixture), 'reversal-original');

    const reversal = await authed(
      app,
      fixture.controllerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${posted.id}/reverse`,
      { date: '2025-02-01', reason: 'Correction of revenue classification' },
    );
    expect(reversal.statusCode, reversal.body).toBe(200);
    const original = reversal.json().original;
    const reversalJournal = reversal.json().reversal;
    expect(original.status).toBe('REVERSED');
    expect(original.reversedByJournalId).toBe(reversalJournal.id);
    expect(original.reversalReason).toBe('Correction of revenue classification');
    expect(original.reversalJournalNumber).toBe('JE-2025-02-0002');
    expect(reversalJournal.status).toBe('POSTED');
    expect(reversalJournal.reversalOfJournalId).toBe(posted.id);
    expect(reversalJournal.sourceModule).toBe('REVERSAL');
    expect(reversalJournal.totalDebitPoisha).toBe('100000');
    expect(reversalJournal.totalCreditPoisha).toBe('100000');

    const hashRows = await database.pool.query<{ id: string; entry_hash: string; prev_hash: string }>(
      'SELECT id, entry_hash, prev_hash FROM journals WHERE company_id = $1 ORDER BY posted_at, journal_number',
      [fixture.companyId],
    );
    expect(hashRows.rows).toEqual([
      { id: posted.id, entry_hash: expect.stringMatching(/^[a-f0-9]{64}$/), prev_hash: '0'.repeat(64) },
      {
        id: reversalJournal.id,
        entry_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
        prev_hash: hashRows.rows[0]!.entry_hash,
      },
    ]);
    expect(await verifyCompanyJournalHashChain(database.pool, fixture.companyId)).toMatchObject({
      valid: true,
      checkedCount: 2,
      headHash: hashRows.rows[1]!.entry_hash,
      brokenAtJournalId: null,
    });

    const trialBalance = await authed(
      app,
      fixture.auditorCookies,
      'GET',
      `/api/v1/companies/${fixture.companyId}/trial-balance?from=2025-01-01&to=2025-02-28`,
    );
    expect(trialBalance.statusCode, trialBalance.body).toBe(200);
    const tb = trialBalance.json().trialBalance;
    expect(tb.balanced).toBe(true);
    expect(tb.totals.closingDebitPoisha).toBe('0');
    expect(tb.totals.closingCreditPoisha).toBe('0');
    const bankRow = tb.rows.find((row: any) => row.accountCode === '1010');
    expect(bankRow.closingNetPoisha).toBe('0');

    const second = await authed(
      app,
      fixture.controllerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${posted.id}/reverse`,
      { date: '2025-02-02', reason: 'Second attempt' },
    );
    expect(second.statusCode).toBe(409);
    expect(second.json().code).toBe('REVERSAL_ALREADY_EXISTS');

    const reverseReversal = await authed(
      app,
      fixture.controllerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${reversalJournal.id}/reverse`,
      { date: '2025-02-03', reason: 'Reverse the reversal' },
    );
    expect(reverseReversal.statusCode).toBe(409);
    expect(reverseReversal.json().code).toBe('REVERSAL_OF_REVERSAL');

    const audit = await database.pool.query<{ action: string; reason: string }>(
      `SELECT action, reason FROM audit_events
        WHERE company_id = $1 AND entity_type = 'journal' AND action = 'journal.reversed'`,
      [fixture.companyId],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]!.reason).toBe('Correction of revenue classification');
  });

  it('protects subledger journals from manual reversal and supports reversal inside the subledger transaction', async () => {
    const fixture = await createFixture('Subledger reversal');
    const session = await database.pool.query<{ id: string }>(
      'SELECT id FROM sessions WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1',
      [fixture.ownerId],
    );
    const audit = {
      organisationId: fixture.organisationId,
      companyId: fixture.companyId,
      actorUserId: fixture.ownerId,
      sessionId: session.rows[0]!.id,
      ip: '127.0.0.1',
      userAgent: null,
      requestId: randomUUID(),
    };
    const sourceDocId = randomUUID();
    const posted = await withTransaction(database.pool, (client) =>
      postSystemJournalWithinTransaction(client, {
        ...audit,
        date: '2025-02-01',
        sourceModule: 'BANK_MFS',
        sourceDocId,
        narration: 'Bank service fee',
        lines: [
          { accountId: fixture.accounts.expense!.id, debit: '12.45', credit: '0' },
          { accountId: fixture.accounts.bank!.id, debit: '0', credit: '12.45' },
        ],
      }),
    );
    const correction = { date: '2025-02-02', reason: 'Bank confirmed the charge was incorrect' };
    const manual = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${posted.id}/reverse`,
      correction,
    );
    expect(manual.statusCode, manual.body).toBe(409);
    expect(manual.json().code).toBe('SUBLEDGER_REVERSAL_RESTRICTED');

    const { original, reversal } = await withTransaction(database.pool, (client) =>
      reverseJournalWithinTransaction(client, { ...audit, ...correction, journalId: posted.id }),
    );
    expect(original).toMatchObject({ sourceDocId, status: 'REVERSED', reversedByJournalId: reversal.id });
    expect(reversal).toMatchObject({
      reversalOfJournalId: posted.id,
      status: 'POSTED',
      totalDebitPoisha: '1245',
      totalCreditPoisha: '1245',
    });
    expect(await verifyCompanyJournalHashChain(database.pool, fixture.companyId)).toMatchObject({
      valid: true,
      checkedCount: 2,
    });
  });

  it.each(['f'.repeat(64), null])('detects a corrupted journal entry hash (%s)', async (entryHash) => {
    const fixture = await createFixture('Corrupted hash');
    const posted = await createSubmitAndPost(fixture, journalBody(fixture), 'hash-original');
    const client = await database.pool.connect();
    try {
      await client.query('BEGIN');
      // Simulate corruption in the test database and roll back both the row and trigger changes.
      await client.query('ALTER TABLE journals DISABLE TRIGGER journals_protect_posted');
      await client.query('ALTER TABLE journals DISABLE TRIGGER trg_journals_compute_hash');
      await client.query('UPDATE journals SET entry_hash = $2 WHERE id = $1', [posted.id, entryHash]);
      expect(await verifyCompanyJournalHashChain(client, fixture.companyId)).toMatchObject({
        valid: false,
        brokenAtJournalId: posted.id,
        brokenAtJournalNumber: posted.journalNumber,
      });
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it('posts an approved opening-balance batch once, links it permanently and agrees to the trial balance', async () => {
    const fixture = await createFixture('Opening');
    const draftResponse = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/opening-balances`,
      {
        batchDate: '2025-01-01',
        evidenceReference: 'Board resolution 2025-01 and bank certificate',
        evidenceNote: 'Opening position agreed by the directors.',
        lines: [
          {
            accountId: fixture.accounts.bank!.id,
            debit: '5000.00',
            credit: '0',
            scheduleType: 'ACCOUNT',
            schedule: {},
          },
          {
            accountId: fixture.accounts.capital!.id,
            debit: '0',
            credit: '5000.00',
            scheduleType: 'ACCOUNT',
            schedule: {},
          },
        ],
      },
    );
    expect(draftResponse.statusCode, draftResponse.body).toBe(201);
    const batch = draftResponse.json().batch;
    expect(batch.status).toBe('DRAFT');

    const submit = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/opening-balances/${batch.id}/submit`,
    );
    expect(submit.statusCode, submit.body).toBe(200);
    expect(submit.json().batch.status).toBe('SUBMITTED');

    const beforeApproval = await postOpeningBatch(fixture, batch.id, 'opening-post-1');
    expect(beforeApproval.statusCode).toBe(409);
    expect(beforeApproval.json().code).toBe('OPENING_BATCH_NOT_APPROVED');

    const selfApproval = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/opening-balances/${batch.id}/approve`,
    );
    expect(selfApproval.statusCode).toBe(409);
    expect(selfApproval.json().code).toBe('OPENING_BATCH_SELF_APPROVAL');

    const approval = await authed(
      app,
      fixture.controllerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/opening-balances/${batch.id}/approve`,
    );
    expect(approval.statusCode, approval.body).toBe(200);
    expect(approval.json().batch.status).toBe('APPROVED');

    const posted = await postOpeningBatch(fixture, batch.id, 'opening-post-1');
    expect(posted.statusCode, posted.body).toBe(200);
    expect(posted.json().batch.status).toBe('POSTED');
    expect(posted.json().journal.status).toBe('POSTED');
    expect(posted.json().journal.sourceModule).toBe('OPENING_BALANCE');
    expect(posted.json().journal.sourceDocId).toBe(batch.id);
    expect(posted.json().batch.journalId).toBe(posted.json().journal.id);
    expect(posted.json().batch.journalNumber).toBe('JE-2025-01-0001');

    const replay = await postOpeningBatch(fixture, batch.id, 'opening-post-1');
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json().replayed).toBe(true);
    expect(replay.json().batch.journalId).toBe(posted.json().journal.id);

    const duplicate = await postOpeningBatch(fixture, batch.id, 'opening-post-2');
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().code).toBe('OPENING_BATCH_ALREADY_POSTED');

    const secondBatch = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/opening-balances`,
      {
        batchDate: '2025-01-02',
        evidenceReference: 'Second opening attempt',
        lines: [
          { accountId: fixture.accounts.bank!.id, debit: '1.00', credit: '0', scheduleType: 'ACCOUNT', schedule: {} },
          {
            accountId: fixture.accounts.capital!.id,
            debit: '0',
            credit: '1.00',
            scheduleType: 'ACCOUNT',
            schedule: {},
          },
        ],
      },
    );
    expect(secondBatch.statusCode).toBe(409);
    expect(secondBatch.json().code).toBe('OPENING_BATCH_ALREADY_POSTED');

    const trialBalance = await authed(
      app,
      fixture.auditorCookies,
      'GET',
      `/api/v1/companies/${fixture.companyId}/trial-balance?periodId=${fixture.periods[0]!.id}`,
    );
    expect(trialBalance.statusCode, trialBalance.body).toBe(200);
    const tb = trialBalance.json().trialBalance;
    expect(tb.balanced).toBe(true);
    expect(tb.totals.closingDebitPoisha).toBe('500000');
    expect(tb.totals.closingCreditPoisha).toBe('500000');
    expect(tb.rows.find((row: any) => row.accountCode === '1010').closingDebitPoisha).toBe('500000');
    expect(tb.rows.find((row: any) => row.accountCode === '3000').closingCreditPoisha).toBe('500000');

    const openingAudit = await database.pool.query<{ action: string; actor_user_id: string }>(
      `SELECT action, actor_user_id FROM audit_events
        WHERE company_id = $1 AND entity_type = 'opening_balance_batch'
          AND action IN ('opening_balance.approved', 'opening_balance.posted')
        ORDER BY created_at ASC`,
      [fixture.companyId],
    );
    expect(openingAudit.rows).toEqual([
      { action: 'opening_balance.approved', actor_user_id: fixture.controllerId },
      { action: 'opening_balance.posted', actor_user_id: fixture.accountantId },
    ]);

    const reverseOpening = await authed(
      app,
      fixture.controllerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${posted.json().journal.id}/reverse`,
      { date: '2025-02-01', reason: 'Opening balances superseded by audited schedule' },
    );
    expect(reverseOpening.statusCode, reverseOpening.body).toBe(200);
    const reversedBatch = await authed(
      app,
      fixture.ownerCookies,
      'GET',
      `/api/v1/companies/${fixture.companyId}/opening-balances/${batch.id}`,
    );
    expect(reversedBatch.json().batch.status).toBe('REVERSED');
    expect(reversedBatch.json().batch.reversalJournalId).toBe(reverseOpening.json().reversal.id);
  });

  it('requires high-value approval when configured and prevents self-approval', async () => {
    const fixture = await createFixture('Approval');
    const settings = await authed(
      app,
      fixture.ownerCookies,
      'PATCH',
      `/api/v1/companies/${fixture.companyId}/settings`,
      { approvalThresholds: { highValue: '100.00', payment: '0.00' } },
    );
    expect(settings.statusCode, settings.body).toBe(200);

    const journal = await createDraft(fixture, journalBody(fixture, { amount: '100.00' }));
    await submitJournal(fixture, journal.id);
    const blocked = await postJournalRequest(fixture, journal.id, 'approval-needed');
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().code).toBe('JOURNAL_APPROVAL_REQUIRED');
    expect(blocked.json().details.thresholdBdt).toBe('100.00');

    const accountantApproval = await authed(
      app,
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${journal.id}/approve`,
    );
    expect(accountantApproval.statusCode).toBe(403);

    const approval = await authed(
      app,
      fixture.controllerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${journal.id}/approve`,
    );
    expect(approval.statusCode, approval.body).toBe(200);
    expect(approval.json().journal.status).toBe('APPROVED');

    const posted = await postJournalRequest(fixture, journal.id, 'approval-needed');
    expect(posted.statusCode, posted.body).toBe(200);
    expect(posted.json().journal.status).toBe('POSTED');

    // A controller can create and submit, but cannot approve their own journal.
    const selfDraft = await createDraft(
      fixture,
      journalBody(fixture, { amount: '150.00', narration: 'Self approval' }),
      fixture.controllerCookies,
    );
    await submitJournal(fixture, selfDraft.id, fixture.controllerCookies);
    const selfApproval = await authed(
      app,
      fixture.controllerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${selfDraft.id}/approve`,
    );
    expect(selfApproval.statusCode).toBe(409);
    expect(selfApproval.json().code).toBe('JOURNAL_SELF_APPROVAL');
  });

  it('requires a different controller to reverse a high-value journal', async () => {
    const fixture = await createFixture('ReversalApproval');
    const settings = await authed(
      app,
      fixture.ownerCookies,
      'PATCH',
      `/api/v1/companies/${fixture.companyId}/settings`,
      { approvalThresholds: { highValue: '100.00', payment: '0.00' } },
    );
    expect(settings.statusCode, settings.body).toBe(200);

    const draft = await createDraft(
      fixture,
      journalBody(fixture, { amount: '125.00', narration: 'High-value reversal approval' }),
      fixture.ownerCookies,
    );
    const submitted = await submitJournal(fixture, draft.id, fixture.ownerCookies);
    expect(submitted.status).toBe('SUBMITTED');
    const approved = await authed(
      app,
      fixture.controllerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${draft.id}/approve`,
    );
    expect(approved.statusCode, approved.body).toBe(200);
    const posted = await postJournalRequest(fixture, draft.id, 'high-value-reversal', fixture.ownerCookies);
    expect(posted.statusCode, posted.body).toBe(200);

    const selfReversal = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${draft.id}/reverse`,
      { date: '2025-02-01', reason: 'Owner attempts to reverse own high-value journal' },
    );
    expect(selfReversal.statusCode).toBe(403);
    expect(selfReversal.json().code).toBe('REVERSAL_SELF_APPROVAL');

    const reversal = await authed(
      app,
      fixture.controllerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${draft.id}/reverse`,
      { date: '2025-02-01', reason: 'Different controller reverses the high-value journal' },
    );
    expect(reversal.statusCode, reversal.body).toBe(200);
    expect(reversal.json().original.status).toBe('REVERSED');
    expect(reversal.json().reversal.status).toBe('POSTED');
  });

  it('isolates tenants and makes the auditor read-only at the API', async () => {
    const fixtureA = await createFixture('TenantA');
    const fixtureB = await createFixture('TenantB');
    const posted = await createSubmitAndPost(fixtureA, journalBody(fixtureA), 'tenant-a-post');

    const crossRead = await authed(
      app,
      fixtureB.ownerCookies,
      'GET',
      `/api/v1/companies/${fixtureA.companyId}/journals/${posted.id}`,
    );
    expect(crossRead.statusCode).toBe(404);
    expect(crossRead.json().code).toBe('COMPANY_NOT_FOUND');

    const crossPost = await authed(
      app,
      fixtureB.ownerCookies,
      'POST',
      `/api/v1/companies/${fixtureA.companyId}/journals/${posted.id}/post`,
    );
    expect(crossPost.statusCode).toBe(404);
    expect(crossPost.json().code).toBe('COMPANY_NOT_FOUND');

    const crossTrialBalance = await authed(
      app,
      fixtureB.ownerCookies,
      'GET',
      `/api/v1/companies/${fixtureA.companyId}/trial-balance?from=2025-01-01&to=2025-01-31`,
    );
    expect(crossTrialBalance.statusCode).toBe(404);

    const crossOpening = await authed(
      app,
      fixtureB.ownerCookies,
      'GET',
      `/api/v1/companies/${fixtureA.companyId}/opening-balances`,
    );
    expect(crossOpening.statusCode).toBe(404);
    expect(crossOpening.json().code).toBe('COMPANY_NOT_FOUND');

    const crossAccount = await authed(
      app,
      fixtureB.accountantCookies,
      'POST',
      `/api/v1/companies/${fixtureB.companyId}/journals`,
      journalBody(fixtureB, { creditAccount: fixtureA.accounts.revenue!.id }),
    );
    expect(crossAccount.statusCode).toBe(400);
    expect(crossAccount.json().code).toBe('JOURNAL_ACCOUNT_INVALID');

    const auditorList = await authed(
      app,
      fixtureA.auditorCookies,
      'GET',
      `/api/v1/companies/${fixtureA.companyId}/journals`,
    );
    expect(auditorList.statusCode).toBe(200);
    const auditorDetail = await authed(
      app,
      fixtureA.auditorCookies,
      'GET',
      `/api/v1/companies/${fixtureA.companyId}/journals/${posted.id}`,
    );
    expect(auditorDetail.statusCode).toBe(200);
    const auditorTrialBalance = await authed(
      app,
      fixtureA.auditorCookies,
      'GET',
      `/api/v1/companies/${fixtureA.companyId}/trial-balance?from=2025-01-01&to=2025-01-31`,
    );
    expect(auditorTrialBalance.statusCode).toBe(200);

    const auditorDraft = await authed(
      app,
      fixtureA.auditorCookies,
      'POST',
      `/api/v1/companies/${fixtureA.companyId}/journals`,
      journalBody(fixtureA, { narration: 'Auditor must not write' }),
    );
    expect(auditorDraft.statusCode).toBe(403);
    expect(auditorDraft.json().code).toBe('FORBIDDEN');

    const draftForPatch = await createDraft(fixtureA, journalBody(fixtureA, { narration: 'Patch target' }));
    const auditorPatch = await authed(
      app,
      fixtureA.auditorCookies,
      'PATCH',
      `/api/v1/companies/${fixtureA.companyId}/journals/${draftForPatch.id}`,
      journalBody(fixtureA, { narration: 'Auditor patch' }),
    );
    expect(auditorPatch.statusCode).toBe(403);

    const auditorSubmit = await authed(
      app,
      fixtureA.auditorCookies,
      'POST',
      `/api/v1/companies/${fixtureA.companyId}/journals/${draftForPatch.id}/submit`,
    );
    expect(auditorSubmit.statusCode).toBe(403);

    const auditorApprove = await authed(
      app,
      fixtureA.auditorCookies,
      'POST',
      `/api/v1/companies/${fixtureA.companyId}/journals/${posted.id}/approve`,
    );
    expect(auditorApprove.statusCode).toBe(403);

    const auditorReverse = await authed(
      app,
      fixtureA.auditorCookies,
      'POST',
      `/api/v1/companies/${fixtureA.companyId}/journals/${posted.id}/reverse`,
      { date: '2025-02-01', reason: 'Auditor must not reverse' },
    );
    expect(auditorReverse.statusCode).toBe(403);

    const auditorPeriod = await authed(
      app,
      fixtureA.auditorCookies,
      'POST',
      `/api/v1/companies/${fixtureA.companyId}/close-runs`,
      { periodId: fixtureA.periods[0]!.id },
    );
    expect(auditorPeriod.statusCode).toBe(403);

    const auditorOpening = await authed(
      app,
      fixtureA.auditorCookies,
      'POST',
      `/api/v1/companies/${fixtureA.companyId}/opening-balances`,
      {
        batchDate: '2025-01-02',
        evidenceReference: 'Auditor must not prepare',
        lines: [
          { accountId: fixtureA.accounts.bank!.id, debit: '1.00', credit: '0' },
          { accountId: fixtureA.accounts.capital!.id, debit: '0', credit: '1.00' },
        ],
      },
    );
    expect(auditorOpening.statusCode).toBe(403);
  });

  it('serializes concurrent identical system postings to one journal and rejects conflicting reuse without mutation (AST-008)', async () => {
    const fixture = await createFixture('Card03Replay');
    const sessionRow = await database.pool.query<{ id: string }>(
      `SELECT id FROM sessions WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1`,
      [fixture.ownerId],
    );
    const audit = {
      organisationId: fixture.organisationId,
      companyId: fixture.companyId,
      actorUserId: fixture.ownerId,
      sessionId: sessionRow.rows[0]!.id,
      ip: '127.0.0.1',
      userAgent: null,
      requestId: randomUUID(),
    };
    const sharedKey = `sys-concurrent-${randomUUID()}`;
    const sourceDocId = randomUUID();

    // 1. Concurrent identical retries via postSystemJournalWithinTransaction return ONE journal without 23505 failure
    const [r1, r2] = await Promise.all([
      withTransaction(database.pool, (client) =>
        postSystemJournalWithinTransaction(client, {
          ...audit,
          operation: 'MFS_SETTLEMENT',
          date: '2025-01-18',
          sourceModule: 'BANK_MFS',
          sourceDocId,
          sourceDocRef: 'SETTLE-001',
          idempotencyKey: sharedKey,
          narration: 'Concurrent MFS settlement',
          lines: [
            { accountId: fixture.accounts.bank!.id, debit: '250.00', credit: '0' },
            { accountId: fixture.accounts.revenue!.id, debit: '0', credit: '250.00' },
          ],
        }),
      ),
      withTransaction(database.pool, (client) =>
        postSystemJournalWithinTransaction(client, {
          ...audit,
          operation: 'MFS_SETTLEMENT',
          date: '2025-01-18',
          sourceModule: 'BANK_MFS',
          sourceDocId,
          sourceDocRef: 'SETTLE-001',
          idempotencyKey: sharedKey,
          narration: 'Concurrent MFS settlement',
          lines: [
            { accountId: fixture.accounts.bank!.id, debit: '250.00', credit: '0' },
            { accountId: fixture.accounts.revenue!.id, debit: '0', credit: '250.00' },
          ],
        }),
      ),
    ]);
    expect(r1.id).toBe(r2.id);
    expect(r1.journalNumber).toBe(r2.journalNumber);

    // 2. Same idempotencyKey with a different sourceDocId, date, account, or amount fails loudly without new rows
    const conflictingVariants: Array<{ label: string; patch: Record<string, unknown> }> = [
      { label: 'different sourceDocId', patch: { sourceDocId: randomUUID() } },
      { label: 'different effective date', patch: { date: '2025-01-19' } },
      {
        label: 'different account',
        patch: {
          lines: [
            { accountId: fixture.accounts.ar!.id, debit: '250.00', credit: '0' },
            { accountId: fixture.accounts.revenue!.id, debit: '0', credit: '250.00' },
          ],
        },
      },
      {
        label: 'different amount',
        patch: {
          lines: [
            { accountId: fixture.accounts.bank!.id, debit: '260.00', credit: '0' },
            { accountId: fixture.accounts.revenue!.id, debit: '0', credit: '260.00' },
          ],
        },
      },
    ];
    for (const variant of conflictingVariants) {
      await expect(
        withTransaction(database.pool, (client) =>
          postSystemJournalWithinTransaction(client, {
            ...audit,
            operation: 'MFS_SETTLEMENT',
            date: '2025-01-18',
            sourceModule: 'BANK_MFS',
            sourceDocId,
            sourceDocRef: 'SETTLE-001',
            idempotencyKey: sharedKey,
            narration: 'Concurrent MFS settlement',
            lines: [
              { accountId: fixture.accounts.bank!.id, debit: '250.00', credit: '0' },
              { accountId: fixture.accounts.revenue!.id, debit: '0', credit: '250.00' },
            ],
            ...variant.patch,
          } as any),
        ),
      ).rejects.toMatchObject({ statusCode: 409, code: 'IDEMPOTENCY_KEY_CONFLICT' });
    }

    const journalCountAfterConflicts = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM journals WHERE company_id = $1`,
      [fixture.companyId],
    );
    expect(journalCountAfterConflicts.rows[0]!.count).toBe('1');

    // 3. AST-008 route-level fixed-asset disposal collision: reusing Asset A's custom Idempotency-Key for Asset B rejects without mutating Asset B
    const createExtraAccount = async (code: string, nameEn: string, accountType: string, subCategory: string) => {
      const res = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${fixture.companyId}/accounts`, {
        code,
        nameEn,
        accountType,
        subCategory,
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger: 'NONE',
        taxMapping: {},
        isActive: true,
      });
      expect(res.statusCode, res.body).toBe(201);
      return res.json().account.id as string;
    };
    const assetAccId = await createExtraAccount('1500', 'Equipment Cost', 'ASSET', 'NON_CURRENT_ASSET');
    const accumAccId = await createExtraAccount('1590', 'Accumulated Depreciation', 'ASSET', 'NON_CURRENT_ASSET');
    const deprAccId = await createExtraAccount('5200', 'Depreciation Expense', 'EXPENSE', 'OPERATING_EXPENSE');
    const gainAccId = await createExtraAccount('4900', 'Gain on Disposal', 'REVENUE', 'INVESTING_INCOME');

    const bankMasterRes = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/bank-accounts`,
      {
        name: 'Asset Disposal Bank',
        kind: 'BANK',
        provider: 'BRAC Bank',
        maskedNumber: '****4321',
        branch: 'Dhaka',
        glAccountId: fixture.accounts.bank!.id,
        openingBalance: '0.00',
      },
    );
    expect(bankMasterRes.statusCode, bankMasterRes.body).toBe(201);
    const bankAccountId = bankMasterRes.json().bankAccount.id as string;

    const createAsset = async (assetCode: string, costBdt: string) => {
      const res = await authed(
        app,
        fixture.ownerCookies,
        'POST',
        `/api/v1/companies/${fixture.companyId}/fixed-assets`,
        {
          assetCode,
          nameEn: `Asset ${assetCode}`,
          assetCategory: 'OFFICE_EQUIPMENT',
          acquisitionDate: '2025-01-02',
          originalCostBdt: costBdt,
          salvageValueBdt: '0',
          usefulLifeMonths: 12,
          depreciationMethod: 'STRAIGHT_LINE',
          depreciationRateBps: 1000,
          assetAccountId: assetAccId,
          accumulatedDepreciationAccountId: accumAccId,
          depreciationExpenseAccountId: deprAccId,
        },
      );
      expect(res.statusCode, res.body).toBe(201);
      return res.json().asset.id as string;
    };
    const assetAId = await createAsset('AST-A', '1000.00');
    const assetBId = await createAsset('AST-B', '1500.00');

    const faCollisionKey = `ast-008-key-${randomUUID()}`;
    const disposeA = await authedWithHeaders(
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/fixed-assets/${assetAId}/dispose`,
      {
        disposalDate: '2025-01-20',
        proceedsBdt: '1100.00',
        bankAccountId,
        gainAccountId: gainAccId,
      },
      { 'idempotency-key': faCollisionKey },
    );
    expect(disposeA.statusCode, disposeA.body).toBe(200);
    expect(disposeA.json().asset.status).toBe('DISPOSED');

    const disposeB = await authedWithHeaders(
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/fixed-assets/${assetBId}/dispose`,
      {
        disposalDate: '2025-01-20',
        proceedsBdt: '1500.00',
        bankAccountId,
        gainAccountId: gainAccId,
      },
      { 'idempotency-key': faCollisionKey },
    );
    expect(disposeB.statusCode, disposeB.body).toBe(409);
    expect(disposeB.json().code).toBe('IDEMPOTENCY_KEY_CONFLICT');

    const assetBRow = await database.pool.query<{ status: string; disposal_journal_id: string | null }>(
      `SELECT status, disposal_journal_id FROM fixed_assets WHERE company_id = $1 AND id = $2`,
      [fixture.companyId, assetBId],
    );
    expect(assetBRow.rows[0]).toEqual({ status: 'ACTIVE', disposal_journal_id: null });

    // 3b. AST-008 depreciation-run collision: reusing faCollisionKey for POST /fixed-assets/depreciation-run rejects 409 without mutating Asset B or inserting a run
    const deprCollision = await authedWithHeaders(
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/fixed-assets/depreciation-run`,
      { periodId: fixture.periods[0]!.id, runDate: '2025-01-31' },
      { 'idempotency-key': faCollisionKey },
    );
    expect(deprCollision.statusCode, deprCollision.body).toBe(409);
    expect(deprCollision.json().code).toBe('IDEMPOTENCY_KEY_CONFLICT');
    const assetBAfterDepr = await database.pool.query<{
      months_depreciated: number;
      accumulated_depreciation_poisha: string;
    }>(
      `SELECT months_depreciated, accumulated_depreciation_poisha::text AS accumulated_depreciation_poisha
         FROM fixed_assets WHERE company_id = $1 AND id = $2`,
      [fixture.companyId, assetBId],
    );
    expect(assetBAfterDepr.rows[0]).toEqual({ months_depreciated: 0, accumulated_depreciation_poisha: '0' });
    const deprRunCount = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM fixed_asset_depreciation_runs WHERE company_id = $1`,
      [fixture.companyId],
    );
    expect(deprRunCount.rows[0]!.count).toBe('0');

    // 4. Manual journal post collision across two different drafts rejects 409 without mutating second draft
    const draft1 = await createDraft(fixture, journalBody(fixture, { narration: 'Manual A' }));
    const draft2 = await createDraft(fixture, journalBody(fixture, { narration: 'Manual B' }));
    await submitJournal(fixture, draft1.id);
    await submitJournal(fixture, draft2.id);
    const manualKey = `manual-key-${randomUUID()}`;
    const post1 = await postJournalRequest(fixture, draft1.id, manualKey);
    expect(post1.statusCode, post1.body).toBe(200);
    const post2 = await postJournalRequest(fixture, draft2.id, manualKey);
    expect(post2.statusCode).toBe(409);
    expect(post2.json().code).toBe('IDEMPOTENCY_KEY_REUSED');
    const draft2Row = await database.pool.query<{ status: string }>(`SELECT status FROM journals WHERE id = $1`, [
      draft2.id,
    ]);
    expect(draft2Row.rows[0]!.status).toBe('SUBMITTED');

    // 5. Legacy pre-0031 row (idempotency_operation = NULL, idempotency_request_hash = NULL):
    //    identical retry reconstructs canonical fingerprint cleanly while conflicting payloads reject 409 without new journals
    const legacyClient = await database.pool.connect();
    try {
      await legacyClient.query('ALTER TABLE journals DISABLE TRIGGER journals_protect_posted');
      await legacyClient.query(
        `UPDATE journals SET idempotency_operation = NULL, idempotency_request_hash = NULL WHERE company_id = $1 AND id = $2`,
        [fixture.companyId, r1.id],
      );
    } finally {
      await legacyClient.query('ALTER TABLE journals ENABLE TRIGGER journals_protect_posted').catch(() => undefined);
      legacyClient.release();
    }

    const countBeforeLegacy = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM journals WHERE company_id = $1`,
      [fixture.companyId],
    );

    const legacyReplay = await withTransaction(database.pool, (client) =>
      postSystemJournalWithinTransaction(client, {
        ...audit,
        operation: 'MFS_SETTLEMENT',
        date: '2025-01-18',
        sourceModule: 'BANK_MFS',
        sourceDocId,
        sourceDocRef: 'SETTLE-001',
        idempotencyKey: sharedKey,
        narration: 'Concurrent MFS settlement',
        lines: [
          { accountId: fixture.accounts.bank!.id, debit: '250.00', credit: '0' },
          { accountId: fixture.accounts.revenue!.id, debit: '0', credit: '250.00' },
        ],
      }),
    );
    expect(legacyReplay.id).toBe(r1.id);

    for (const variant of conflictingVariants) {
      await expect(
        withTransaction(database.pool, (client) =>
          postSystemJournalWithinTransaction(client, {
            ...audit,
            operation: 'MFS_SETTLEMENT',
            date: '2025-01-18',
            sourceModule: 'BANK_MFS',
            sourceDocId,
            sourceDocRef: 'SETTLE-001',
            idempotencyKey: sharedKey,
            narration: 'Concurrent MFS settlement',
            lines: [
              { accountId: fixture.accounts.bank!.id, debit: '250.00', credit: '0' },
              { accountId: fixture.accounts.revenue!.id, debit: '0', credit: '250.00' },
            ],
            ...variant.patch,
          } as any),
        ),
      ).rejects.toMatchObject({ statusCode: 409, code: 'IDEMPOTENCY_KEY_CONFLICT' });
    }

    const countAfterLegacy = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM journals WHERE company_id = $1`,
      [fixture.companyId],
    );
    expect(countAfterLegacy.rows[0]!.count).toBe(countBeforeLegacy.rows[0]!.count);
  });

  it('posts fixed asset disposal gain and loss using a bank master and explicit P&L accounts', async () => {
    const fixture = await createFixture('Fixed Asset Disposal');
    const { companyId, ownerCookies, accounts } = fixture;
    const companyUrl = `/api/v1/companies/${companyId}`;
    const createAccount = async (code: string, nameEn: string, accountType: string, subCategory: string) => {
      const response = await authed(app, ownerCookies, 'POST', `${companyUrl}/accounts`, {
        code,
        nameEn,
        accountType,
        subCategory,
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger: 'NONE',
        taxMapping: {},
        isActive: true,
      });
      expect(response.statusCode, response.body).toBe(201);
      return response.json().account.id as string;
    };
    const costId = await createAccount('1573', 'Machine cost', 'ASSET', 'NON_CURRENT_ASSET');
    const accumId = await createAccount('1574', 'Machine accumulated depreciation', 'ASSET', 'NON_CURRENT_ASSET');
    const depreciationId = await createAccount('5371', 'Depreciation', 'EXPENSE', 'OPERATING_EXPENSE');
    const gainId = await createAccount('4379', 'Machine sale gain', 'REVENUE', 'INVESTING_INCOME');
    const lossId = await createAccount('5379', 'Machine sale loss', 'EXPENSE', 'OPERATING_EXPENSE');
    const bankGlId = accounts.bank!.id;
    const bank = await authed(app, ownerCookies, 'POST', `${companyUrl}/bank-accounts`, {
      name: 'Settlement Bank',
      kind: 'BANK',
      provider: 'BRAC Bank',
      maskedNumber: '****4321',
      branch: 'Dhaka',
      glAccountId: bankGlId,
      openingBalance: '0.00',
    });
    expect(bank.statusCode, bank.body).toBe(201);
    const bankMasterId = bank.json().bankAccount.id as string;
    expect(bankMasterId).not.toBe(bankGlId);
    const bankList = await authed(app, ownerCookies, 'GET', `${companyUrl}/bank-accounts`);
    expect(bankList.statusCode, bankList.body).toBe(200);
    expect(bankList.json().bankAccounts).toContainEqual(
      expect.objectContaining({ id: bankMasterId, glAccountId: bankGlId, status: 'ACTIVE' }),
    );

    for (const scenario of [
      {
        code: 'GAIN',
        proceeds: '7000.00',
        role: 'gainAccountId',
        resultId: gainId,
        resultCode: 'GAIN',
        net: '100000',
        balancing: '200000',
        amounts: ['700000', '0', '100000'],
      },
      {
        code: 'LOSS',
        proceeds: '4000.00',
        role: 'lossAccountId',
        resultId: lossId,
        resultCode: 'LOSS',
        net: '-200000',
        balancing: '0',
        amounts: ['400000', '200000', '0'],
      },
      {
        code: 'SCRAP',
        proceeds: '0.00',
        role: 'lossAccountId',
        resultId: lossId,
        resultCode: 'LOSS',
        net: '-600000',
        balancing: '0',
        amounts: ['0', '600000', '0'],
      },
    ]) {
      const created = await authed(app, ownerCookies, 'POST', `${companyUrl}/fixed-assets`, {
        assetCode: scenario.code,
        nameEn: `Disposal ${scenario.code}`,
        assetCategory: 'PLANT_MACHINERY',
        acquisitionDate: '2025-01-01',
        originalCostBdt: '10000.00',
        usefulLifeMonths: 12,
        depreciationMethod: 'STRAIGHT_LINE',
        depreciationRateBps: 1000,
        assetAccountId: costId,
        accumulatedDepreciationAccountId: accumId,
        depreciationExpenseAccountId: depreciationId,
      });
      expect(created.statusCode, created.body).toBe(201);
      const assetId = created.json().asset.id as string;
      await database.pool.query(
        `UPDATE fixed_assets SET accumulated_depreciation_poisha = 400000, tax_wdv_poisha = 500000
          WHERE company_id = $1 AND id = $2`,
        [companyId, assetId],
      );
      const dispose = (bankAccountId: string, roleAccountId?: string) =>
        authed(app, ownerCookies, 'POST', `${companyUrl}/fixed-assets/${assetId}/dispose`, {
          disposalDate: '2025-01-31',
          proceedsBdt: scenario.proceeds,
          bankAccountId,
          ...(roleAccountId ? { [scenario.role]: roleAccountId } : {}),
        });
      const wrongBank = await dispose(bankGlId, scenario.resultId);
      expect(wrongBank.statusCode, wrongBank.body).toBe(400);
      expect(wrongBank.json().code).toBe('INVALID_BANK_ACCOUNT');
      const wrongRole = await dispose(bankMasterId, costId);
      expect(wrongRole.statusCode, wrongRole.body).toBe(400);
      expect(wrongRole.json().code).toBe(`INVALID_DISPOSAL_${scenario.resultCode}_ACCOUNT`);
      const missingRole = await dispose(bankMasterId);
      expect(missingRole.statusCode, missingRole.body).toBe(400);
      expect(missingRole.json().code).toBe(`DISPOSAL_${scenario.resultCode}_ACCOUNT_REQUIRED`);

      const posted = await dispose(bankMasterId, scenario.resultId);
      expect(posted.statusCode, posted.body).toBe(200);
      expect(posted.json()).toMatchObject({
        asset: { status: 'DISPOSED' },
        netDifferencePoisha: scenario.net,
        balancingChargePoisha: scenario.balancing,
      });
      const { journalId } = posted.json();
      const { rows } = await database.pool.query(
        `SELECT account_id, debit_poisha::text AS debit, credit_poisha::text AS credit
           FROM journal_lines WHERE company_id = $1 AND journal_id = $2 ORDER BY line_no`,
        [companyId, journalId],
      );
      const [bankDebit, resultDebit, resultCredit] = scenario.amounts;
      expect(rows).toEqual([
        ...(bankDebit === '0' ? [] : [{ account_id: bankGlId, debit: bankDebit, credit: '0' }]),
        { account_id: accumId, debit: '400000', credit: '0' },
        { account_id: costId, debit: '0', credit: '1000000' },
        { account_id: scenario.resultId, debit: resultDebit, credit: resultCredit },
      ]);
      const audit = await database.pool.query(
        `SELECT count(*)::int AS count FROM audit_events
          WHERE company_id = $1 AND entity_id = $2 AND action = 'fixed_asset.disposed'`,
        [companyId, assetId],
      );
      expect(audit.rows[0]?.count).toBe(1);
    }
  });

  it('resumes a fixed asset import after a lost acknowledgement without duplicating the registration', async () => {
    const { companyId, ownerCookies, accounts } = await createFixture('Asset import recovery');
    const url = `/api/v1/companies/${companyId}`;
    const createAccount = async (code: string) => {
      const result = await authed(app, ownerCookies, 'POST', `${url}/accounts`, {
        code,
        nameEn: `Asset import ${code}`,
        accountType: 'ASSET',
        subCategory: 'NON_CURRENT_ASSET',
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger: 'NONE',
        taxMapping: {},
        isActive: true,
      });
      expect(result.statusCode, result.body).toBe(201);
      return result.json().account.id as string;
    };
    const cost = await createAccount('1571');
    const contra = await createAccount('1572');
    const importRow = (assetCode: string, overrides: Record<string, unknown> = {}) =>
      authed(app, ownerCookies, 'POST', `${url}/fixed-assets`, {
        assetCode,
        nameEn: assetCode,
        importRow: true,
        assetCategory: 'BUILDING',
        acquisitionDate: '2025-01-01',
        originalCostBdt: '12000.00',
        usefulLifeMonths: 60,
        depreciationMethod: 'STRAIGHT_LINE',
        depreciationRateBps: 2000,
        assetAccountId: cost,
        accumulatedDepreciationAccountId: contra,
        depreciationExpenseAccountId: accounts.expense!.id,
        ...overrides,
      });

    expect((await importRow('IMPORT-1')).statusCode).toBe(201);
    expect((await importRow('IMPORT-2', { acquisitionDate: '2025-02-30' })).statusCode).toBe(400);
    const unacknowledged = await importRow('IMPORT-2');
    expect(unacknowledged.statusCode, unacknowledged.body).toBe(201);
    const replay = await importRow('IMPORT-2', { originalCostBdt: '12000' });
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json()).toMatchObject({ asset: { id: unacknowledged.json().asset.id }, replayed: true });
    const conflicting = await importRow('IMPORT-2', { originalCostBdt: '12001' });
    expect(conflicting.statusCode, conflicting.body).toBe(409);
    expect(conflicting.json().code).toBe('FIXED_ASSET_IMPORT_ROW_CONFLICT');
    const concurrent = await Promise.all([importRow('IMPORT-3'), importRow('IMPORT-3')]);
    expect(concurrent.map((result) => result.statusCode).sort()).toEqual([200, 201]);
    const evidence = await database.pool.query(
      `SELECT fa.asset_code, count(ae.id)::int AS registrations
         FROM fixed_assets fa LEFT JOIN audit_events ae
           ON ae.company_id = fa.company_id AND ae.entity_id = fa.id::text AND ae.action = 'fixed_asset.created'
        WHERE fa.company_id = $1 GROUP BY fa.asset_code ORDER BY fa.asset_code`,
      [companyId],
    );
    expect(evidence.rows).toEqual(
      ['IMPORT-1', 'IMPORT-2', 'IMPORT-3'].map((asset_code) => ({ asset_code, registrations: 1 })),
    );
  });

  it('re-exports January after a later disposal and reconciles six depreciation charges to the GL', async () => {
    const fixture = await createFixture('Dated asset rollforward');
    const { companyId, ownerCookies, accounts } = fixture;
    const url = `/api/v1/companies/${companyId}`;
    const createAccount = async (code: string, accountType: string, subCategory: string) => {
      const result = await authed(app, ownerCookies, 'POST', `${url}/accounts`, {
        code,
        nameEn: `Asset evidence ${code}`,
        accountType,
        subCategory,
        ifrsCategory: accountType === 'ASSET' ? 'NA_BALANCE_SHEET' : 'OPERATING',
        controlSubledger: 'NONE',
        taxMapping: {},
        isActive: true,
      });
      expect(result.statusCode, result.body).toBe(201);
      return result.json().account.id as string;
    };
    const cost = await createAccount('1571', 'ASSET', 'NON_CURRENT_ASSET');
    const contra = await createAccount('1572', 'ASSET', 'NON_CURRENT_ASSET');
    const bank = await authed(app, ownerCookies, 'POST', `${url}/bank-accounts`, {
      name: 'Settlement Bank',
      kind: 'BANK',
      provider: 'BRAC Bank',
      maskedNumber: '****4312',
      branch: 'Dhaka',
      glAccountId: accounts.bank!.id,
      openingBalance: '0.00',
    });
    expect(bank.statusCode, bank.body).toBe(201);
    const session = await database.pool.query<{ id: string }>(
      'SELECT id FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
      [fixture.ownerId],
    );
    const voucher = await withTransaction(database.pool, (client) =>
      postSystemJournalWithinTransaction(client, {
        organisationId: fixture.organisationId,
        companyId,
        operation: 'FIXED_ASSET_ACQUISITION_FIXTURE',
        actorUserId: fixture.ownerId,
        sessionId: session.rows[0]!.id,
        ip: '127.0.0.1',
        userAgent: null,
        requestId: randomUUID(),
        date: '2025-01-01',
        sourceModule: 'FIXED_ASSETS',
        sourceDocId: null,
        sourceDocRef: 'ACQUISITION',
        idempotencyKey: randomUUID(),
        narration: 'Acquisition evidence',
        lines: [
          { accountId: cost, debit: '120000', credit: '0' },
          { accountId: accounts.capital!.id, debit: '0', credit: '120000' },
        ],
      }),
    );
    const assetInput = {
      assetCode: '120K-60',
      nameEn: 'Sixty month asset',
      assetCategory: 'BUILDING',
      acquisitionDate: '2025-01-01',
      originalCostBdt: '120000',
      usefulLifeMonths: 60,
      depreciationMethod: 'STRAIGHT_LINE',
      depreciationRateBps: 2000,
      voucherJournalId: voucher.id,
      assetAccountId: cost,
      accumulatedDepreciationAccountId: contra,
      depreciationExpenseAccountId: accounts.expense!.id,
    };
    const created = await authed(app, ownerCookies, 'POST', `${url}/fixed-assets`, assetInput);
    expect(created.statusCode, created.body).toBe(201);
    const duplicate = await authed(app, ownerCookies, 'POST', `${url}/fixed-assets`, {
      ...assetInput,
      assetCode: 'DUPLICATE',
    });
    expect(duplicate.json().code).toBe('FIXED_ASSET_VOUCHER_MISMATCH');

    const run = (month: number) =>
      authed(app, ownerCookies, 'POST', `${url}/fixed-assets/depreciation-run`, {
        periodId: fixture.periods[month - 1]!.id,
      });
    expect((await run(2)).json().code).toBe('FIXED_ASSET_PRIOR_PERIOD_REQUIRED');
    const first = await run(1);
    expect(first.statusCode, first.body).toBe(200);
    expect((await run(1)).json()).toMatchObject({ replayed: true, journalIds: first.json().journalIds });
    const rollforward = async (from: string, to: string) => {
      const result = await authed(app, ownerCookies, 'GET', `${url}/fixed-assets/rollforward?from=${from}&to=${to}`);
      expect(result.statusCode, result.body).toBe(200);
      return result.json();
    };
    const january = await rollforward('2025-01-01', '2025-01-31');
    expect(january).toMatchObject({
      missingVouchers: 0,
      missingHistory: 0,
      assets: [{ closing: { grossPoisha: '12000000', accumulatedPoisha: '200000', taxWdvPoisha: '11950000' } }],
    });
    for (let month = 2; month <= 6; month++) {
      const result = await run(month);
      expect(result.statusCode, result.body).toBe(200);
    }
    const june = await rollforward('2025-01-01', '2025-06-30');
    expect(june.assets[0].closing).toMatchObject({ grossPoisha: '12000000', accumulatedPoisha: '1200000' });
    expect(
      june.accounts.every((row: { glPoisha: string; registerPoisha: string }) => row.glPoisha === row.registerPoisha),
    ).toBe(true);
    const assetId = created.json().asset.id as string;
    const sold = await authed(app, ownerCookies, 'POST', `${url}/fixed-assets/${assetId}/dispose`, {
      disposalDate: '2025-07-01',
      proceedsBdt: '110000',
      bankAccountId: bank.json().bankAccount.id,
      gainAccountId: accounts.revenue!.id,
    });
    expect(sold.statusCode, sold.body).toBe(200);
    expect(sold.json().netDifferencePoisha).toBe('200000');
    expect(await rollforward('2025-01-01', '2025-01-31')).toEqual(january);
    const reversed = await authed(app, ownerCookies, 'POST', `${url}/fixed-assets/reverse`, {
      eventId: assetId,
      kind: 'DISPOSAL',
      reason: 'Correct disposal source evidence',
    });
    expect(reversed.statusCode, reversed.body).toBe(200);
    expect(await rollforward('2025-07-01', '2025-07-31')).toMatchObject({
      assets: [
        {
          closing: { grossPoisha: '12000000', accumulatedPoisha: '1200000' },
          movements: [{ type: 'DISPOSAL' }, { type: 'DISPOSAL_REVERSAL' }],
        },
      ],
    });
  });

  it('posts 1,001 asset movements as one resumable run with one summarized journal', async () => {
    const { companyId, ownerId, ownerCookies, periods, accounts } = await createFixture('Large asset run');
    const url = `/api/v1/companies/${companyId}`;
    const createAccount = async (code: string) => {
      const result = await authed(app, ownerCookies, 'POST', `${url}/accounts`, {
        code,
        nameEn: `Batch asset ${code}`,
        accountType: 'ASSET',
        subCategory: 'NON_CURRENT_ASSET',
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger: 'NONE',
        taxMapping: {},
        isActive: true,
      });
      expect(result.statusCode, result.body).toBe(201);
      return result.json().account.id as string;
    };
    const cost = await createAccount('1571');
    const contra = await createAccount('1572');
    await database.pool.query(
      `WITH seeded AS (
         INSERT INTO fixed_assets (company_id, asset_code, name_en, category, acquisition_date, cost_poisha,
           useful_life_months, tax_wdv_poisha, asset_account_id, accumulated_depr_account_id, depr_expense_account_id, created_by)
         SELECT $1, 'LARGE-' || n, 'Batch asset', 'BUILDING', '2025-01-01', 120000,
           60, 120000, $2, $3, $4, $5 FROM generate_series(1,1001) n RETURNING id, company_id, created_by
       )
       INSERT INTO fixed_asset_movements (company_id, asset_id, effective_date, movement_type,
         gross_poisha, accumulated_poisha, tax_wdv_poisha, months_depreciated, actor_user_id, policy)
       SELECT company_id, id, '2025-01-01', 'REGISTRATION', 120000, 0, 120000, 0, created_by,
         '{"taxRateBps":1000}'::jsonb FROM seeded`,
      [companyId, cost, contra, accounts.expense!.id, ownerId],
    );
    const body = { periodId: periods[0]!.id };
    const run = () => authed(app, ownerCookies, 'POST', `${url}/fixed-assets/depreciation-run`, body);
    const posted = await run();
    expect(posted.statusCode, posted.body).toBe(200);
    expect(posted.json()).toMatchObject({ totalDepreciationPoisha: '2002000', assetsProcessed: 1001 });
    const {
      journalIds,
      run: { id: runId },
    } = posted.json();
    expect(journalIds).toHaveLength(1);
    const glLineCount = await database.pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM journal_lines WHERE company_id = $1 AND journal_id = $2`,
      [companyId, journalIds[0]],
    );
    expect(glLineCount.rows[0]!.count).toBe(2);
    const evidence = await database.pool.query(
      `SELECT journal_id, count(*)::int AS asset_count, sum(book_depreciation_poisha)::text AS book
         FROM fixed_asset_movements WHERE company_id = $1 AND run_id = $2
         GROUP BY journal_id ORDER BY count(*) DESC`,
      [companyId, runId],
    );
    expect(evidence.rows).toEqual([{ journal_id: journalIds[0], asset_count: 1001, book: '2002000' }]);
    expect((await run()).json()).toMatchObject({ journalIds, run: { id: runId }, replayed: true });
  }, 60_000);

  it('uses the dated depreciation preview for the posted journal and retains fully depreciated assets in totals', async () => {
    const fixture = await createFixture('Dated Asset Depreciation');
    const { companyId, ownerCookies, accounts } = fixture;
    const url = `/api/v1/companies/${companyId}`;
    const createAssetAccount = async (code: string, nameEn: string) => {
      const response = await authed(app, ownerCookies, 'POST', `${url}/accounts`, {
        code,
        nameEn,
        accountType: 'ASSET',
        subCategory: 'NON_CURRENT_ASSET',
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger: 'NONE',
        taxMapping: {},
        isActive: true,
      });
      expect(response.statusCode, response.body).toBe(201);
      return response.json().account.id as string;
    };
    const costId = await createAssetAccount('1571', 'Asset cost');
    const contraId = await createAssetAccount('1572', 'Asset contra');
    const expenseId = accounts.expense!.id;
    const register = (assetCode: string, overrides: Record<string, unknown> = {}) =>
      authed(app, ownerCookies, 'POST', `${url}/fixed-assets`, {
        assetCode,
        nameEn: assetCode,
        assetCategory: 'BUILDING',
        acquisitionDate: '2025-01-01',
        originalCostBdt: '1000.00',
        salvageValueBdt: '100.00',
        usefulLifeMonths: 7,
        depreciationMethod: 'STRAIGHT_LINE',
        depreciationRateBps: 1000,
        assetAccountId: costId,
        accumulatedDepreciationAccountId: contraId,
        depreciationExpenseAccountId: expenseId,
        ...overrides,
      });
    for (const [overrides, code] of [
      [{ accumulatedDepreciationAccountId: costId }, 'INVALID_FIXED_ASSET_CONTRA_ACCOUNT'],
      [{ assetAccountId: accounts.bank!.id }, 'INVALID_FIXED_ASSET_COST_ACCOUNT'],
      [{ depreciationExpenseAccountId: costId }, 'INVALID_FIXED_ASSET_EXPENSE_ACCOUNT'],
      [{ acquisitionDate: '2023-06-21' }, 'FIXED_ASSET_TAX_RATE_REQUIRED'],
    ] as const) {
      const rejected = await register('REJECTED', overrides);
      expect(rejected.statusCode, rejected.body).toBe(400);
      expect(rejected.json().code).toBe(code);
    }
    const straightLine = await register('SL');
    expect(straightLine.statusCode, straightLine.body).toBe(201);
    expect(straightLine.json().asset.taxWdvRateBps).toBe(500);
    const straightLineId = straightLine.json().asset.id as string;
    await database.pool.query(
      'UPDATE fixed_assets SET months_depreciated = 6, accumulated_depreciation_poisha = 77142 WHERE id = $1',
      [straightLineId],
    );
    const wdv = await register('WDV', {
      originalCostBdt: '10000.00',
      salvageValueBdt: '0',
      usefulLifeMonths: 1,
      depreciationRateBps: 1200,
      depreciationMethod: 'WRITTEN_DOWN_VALUE',
      taxWdvRateBps: 0,
    });
    expect(wdv.statusCode, wdv.body).toBe(201);
    expect(wdv.json().asset.taxWdvRateBps).toBe(0);
    const future = await register('FUTURE', { acquisitionDate: '2025-02-01' });
    expect(future.statusCode, future.body).toBe(201);

    const input = { periodId: fixture.periods[0]!.id, runDate: '2025-01-31' };
    const previewResponse = await authed(app, ownerCookies, 'POST', `${url}/fixed-assets/depreciation-preview`, input);
    expect(previewResponse.statusCode, previewResponse.body).toBe(200);
    const preview = previewResponse.json();
    expect(preview.list).toHaveLength(2);
    expect(preview.list).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          assetCode: 'SL',
          bookDepr: '12858',
          newCarrying: '10000',
          isFinalMonthAbsorbed: true,
        }),
        expect.objectContaining({
          assetCode: 'WDV',
          bookDepr: '10000',
          taxDepr: '0',
          newCarrying: '990000',
          isFinalMonthAbsorbed: false,
        }),
      ]),
    );
    expect(preview.totalDeprPoisha).toBe('22858');
    expect(preview.totalTaxDeprPoisha).toBe('416');
    expect(preview.temporaryDifferenceMovementPoisha).toBe('-22442');
    const stale = await authed(app, ownerCookies, 'POST', `${url}/fixed-assets/depreciation-run`, {
      ...input,
      previewToken: '0'.repeat(64),
    });
    expect(stale.statusCode, stale.body).toBe(409);
    expect(stale.json().code).toBe('DEPRECIATION_PREVIEW_CHANGED');
    const posted = await authed(app, ownerCookies, 'POST', `${url}/fixed-assets/depreciation-run`, {
      ...input,
      previewToken: preview.previewToken,
    });
    expect(posted.statusCode, posted.body).toBe(200);
    expect(posted.json()).toMatchObject({
      totalDepreciationPoisha: preview.totalDeprPoisha,
      totalTaxDeprPoisha: preview.totalTaxDeprPoisha,
      temporaryDifferenceMovementPoisha: preview.temporaryDifferenceMovementPoisha,
    });
    const { rows } = await database.pool.query(
      `SELECT l.account_id AS "accountId", a.code, l.debit_poisha::text AS debit, l.credit_poisha::text AS credit
         FROM journal_lines l JOIN accounts a ON a.company_id = l.company_id AND a.id = l.account_id
        WHERE l.company_id = $1 AND l.journal_id = $2 ORDER BY l.line_no`,
      [companyId, posted.json().journalId],
    );
    expect(rows).toEqual(
      preview.journalLines.map((line: { accountId: string; code: string; debit: string; credit: string }) => ({
        accountId: line.accountId,
        code: line.code,
        debit: parseBdtToPoisha(line.debit)?.toString(),
        credit: parseBdtToPoisha(line.credit)?.toString(),
      })),
    );
    const registerResponse = await authed(app, ownerCookies, 'GET', `${url}/fixed-assets`);
    expect(registerResponse.statusCode, registerResponse.body).toBe(200);
    expect(registerResponse.json().summary).toMatchObject({
      grossCostPoisha: '1200000',
      accumulatedDepreciationPoisha: '100000',
      carryingAmountPoisha: '1100000',
      activeAssetCount: 2,
      fullyDepreciatedAssetCount: 1,
      disposedAssetCount: 0,
    });
    expect(registerResponse.json().assets).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: straightLineId, status: 'FULLY_DEPRECIATED', carryingAmountPoisha: '10000' }),
        expect.objectContaining({ assetCode: 'FUTURE', monthsDepreciated: 0, accumulatedDepreciationPoisha: '0' }),
      ]),
    );
  });

  it('enforces reversal date >= original posting date and idempotent reversal replay', async () => {
    const fixture = await createFixture('ReversalDate');
    const posted = await createSubmitAndPost(
      fixture,
      journalBody(fixture, { date: '2025-01-20', narration: 'Jan 20 posting' }),
      'rev-date-orig',
    );

    const earlyRev = await authed(
      app,
      fixture.controllerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${posted.id}/reverse`,
      { date: '2025-01-19', reason: 'Attempt earlier than posting date' },
    );
    expect(earlyRev.statusCode).toBe(400);
    expect(earlyRev.json().code).toBe('REVERSAL_DATE_BEFORE_POSTING');

    const validRev = await authedWithHeaders(
      fixture.controllerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${posted.id}/reverse`,
      { date: '2025-01-20', reason: 'Same-day valid reversal' },
      { 'idempotency-key': 'rev-replay-1' },
    );
    expect(validRev.statusCode, validRev.body).toBe(200);

    const replayRev = await authedWithHeaders(
      fixture.controllerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${posted.id}/reverse`,
      { date: '2025-01-20', reason: 'Same-day valid reversal' },
      { 'idempotency-key': 'rev-replay-1' },
    );
    expect(replayRev.statusCode, replayRev.body).toBe(200);
    expect(replayRev.json().reversal.id).toBe(validRev.json().reversal.id);

    const conflictingReplay = await authedWithHeaders(
      fixture.controllerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/journals/${posted.id}/reverse`,
      { date: '2025-01-21', reason: 'Conflicting date on same key' },
      { 'idempotency-key': 'rev-replay-1' },
    );
    expect(conflictingReplay.statusCode).toBe(409);
    expect(conflictingReplay.json().code).toBe('IDEMPOTENCY_KEY_CONFLICT');
  });

  it('enforces versioned v2 line-identity digest, distinguishes changed accounts with equal totals, preserves v1/v2 mixed verification, and audits legacy collisions (FIN-08)', async () => {
    const fixture = await createFixture('DigestV2');

    // Two journals with identical totals (BDT 500.00) and posting date, but different debit accounts (expense vs ar)
    const jRent = await createSubmitAndPost(
      fixture,
      journalBody(fixture, {
        date: '2025-01-15',
        debitAccount: fixture.accounts.expense!.id,
        creditAccount: fixture.accounts.bank!.id,
        amount: '500.00',
        narration: 'Rent expense version',
      }),
      'digest-j1',
    );
    const jMkt = await createSubmitAndPost(
      fixture,
      journalBody(fixture, {
        date: '2025-01-15',
        debitAccount: fixture.accounts.ar!.id,
        creditAccount: fixture.accounts.bank!.id,
        amount: '500.00',
        narration: 'AR debit version',
      }),
      'digest-j2',
    );

    const v1HashA = computeJournalDigestV1({
      companyId: fixture.companyId,
      journalId: jRent.id,
      journalNumber: jRent.journalNumber,
      postingDate: '2025-01-15',
      totalDebitPoisha: '50000',
      totalCreditPoisha: '50000',
      prevHash: '0'.repeat(64),
    });
    const v1HashSameId = computeJournalDigestV1({
      companyId: fixture.companyId,
      journalId: jRent.id,
      journalNumber: jRent.journalNumber,
      postingDate: '2025-01-15',
      totalDebitPoisha: '50000',
      totalCreditPoisha: '50000',
      prevHash: '0'.repeat(64),
    });
    expect(v1HashA).toBe(v1HashSameId); // v1 header/totals-only cannot distinguish account changes

    const v2HashExpense = computeJournalDigestV2({
      companyId: fixture.companyId,
      journalId: jRent.id,
      journalNumber: jRent.journalNumber,
      postingDate: '2025-01-15',
      sourceModule: 'MANUAL_JOURNAL',
      sourceDocId: null,
      branchId: null,
      totalDebitPoisha: '50000',
      totalCreditPoisha: '50000',
      prevHash: '0'.repeat(64),
      lines: [
        {
          lineNo: 1,
          accountId: fixture.accounts.expense!.id,
          debitPoisha: '50000',
          creditPoisha: '0',
          partyReference: null,
          costCenter: null,
          costCenterId: null,
          projectCode: null,
        },
        {
          lineNo: 2,
          accountId: fixture.accounts.bank!.id,
          debitPoisha: '0',
          creditPoisha: '50000',
          partyReference: null,
          costCenter: null,
          costCenterId: null,
          projectCode: null,
        },
      ],
    });
    const v2HashSwappedAccount = computeJournalDigestV2({
      companyId: fixture.companyId,
      journalId: jRent.id,
      journalNumber: jRent.journalNumber,
      postingDate: '2025-01-15',
      sourceModule: 'MANUAL_JOURNAL',
      sourceDocId: null,
      branchId: null,
      totalDebitPoisha: '50000',
      totalCreditPoisha: '50000',
      prevHash: '0'.repeat(64),
      lines: [
        {
          lineNo: 1,
          accountId: fixture.accounts.ar!.id,
          debitPoisha: '50000',
          creditPoisha: '0',
          partyReference: null,
          costCenter: null,
          costCenterId: null,
          projectCode: null,
        },
        {
          lineNo: 2,
          accountId: fixture.accounts.bank!.id,
          debitPoisha: '0',
          creditPoisha: '50000',
          partyReference: null,
          costCenter: null,
          costCenterId: null,
          projectCode: null,
        },
      ],
    });
    expect(v2HashExpense).not.toBe(v2HashSwappedAccount);

    const pureV2Verify = await verifyCompanyJournalHashChain(database.pool, fixture.companyId);
    expect(pureV2Verify).toMatchObject({
      valid: true,
      checkedCount: 2,
      v1Count: 0,
      v2Count: 2,
      digestCoverage: 'FULL_LINE_IDENTITY_V2',
    });
    expect(computeCanonicalPostingFingerprint).toBeTypeOf('function');

    // Tamper jRent's line account_id while keeping debit/credit totals identical -> v2 verifier MUST catch it
    const client = await database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('ALTER TABLE journal_lines DISABLE TRIGGER journal_lines_protect_posted');
      await client.query(
        `UPDATE journal_lines SET account_id = $3 WHERE company_id = $1 AND journal_id = $2 AND line_no = 1`,
        [fixture.companyId, jRent.id, fixture.accounts.ar!.id],
      );
      const tampered = await verifyCompanyJournalHashChain(client, fixture.companyId);
      expect(tampered).toMatchObject({
        valid: false,
        brokenAtJournalId: jRent.id,
        brokenAtJournalNumber: jRent.journalNumber,
      });
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }

    // Legacy v1 row followed by v2 row verifies cleanly as MIXED_V1_LEGACY_AND_V2_LINE_IDENTITY
    const mixedClient = await database.pool.connect();
    try {
      await mixedClient.query('BEGIN');
      await mixedClient.query('ALTER TABLE journals DISABLE TRIGGER journals_protect_posted');
      const v1Entry = computeJournalDigestV1({
        companyId: fixture.companyId,
        journalId: jRent.id,
        journalNumber: jRent.journalNumber,
        postingDate: '2025-01-15',
        totalDebitPoisha: '50000',
        totalCreditPoisha: '50000',
        prevHash: '0'.repeat(64),
      });
      await mixedClient.query(
        `UPDATE journals SET hash_version = 1, entry_hash = $2, idempotency_request_hash = NULL WHERE id = $1`,
        [jRent.id, v1Entry],
      );
      // Re-chain jMkt onto jRent's v1 entry_hash as a v2 entry
      const jMktRow = await mixedClient.query<{ hash_version: number }>(
        `SELECT hash_version FROM journals WHERE id = $1`,
        [jMkt.id],
      );
      expect(jMktRow.rows[0]!.hash_version).toBe(2);
      const v2Chained = computeJournalDigestV2({
        companyId: fixture.companyId,
        journalId: jMkt.id,
        journalNumber: jMkt.journalNumber,
        postingDate: '2025-01-15',
        sourceModule: 'MANUAL_JOURNAL',
        sourceDocId: null,
        branchId: null,
        totalDebitPoisha: '50000',
        totalCreditPoisha: '50000',
        prevHash: v1Entry,
        lines: [
          {
            lineNo: 1,
            accountId: fixture.accounts.ar!.id,
            debitPoisha: '50000',
            creditPoisha: '0',
            partyReference: null,
            costCenter: null,
            costCenterId: null,
            projectCode: null,
          },
          {
            lineNo: 2,
            accountId: fixture.accounts.bank!.id,
            debitPoisha: '0',
            creditPoisha: '50000',
            partyReference: null,
            costCenter: null,
            costCenterId: null,
            projectCode: null,
          },
        ],
      });
      await mixedClient.query(`UPDATE journals SET prev_hash = $2, entry_hash = $3 WHERE id = $1`, [
        jMkt.id,
        v1Entry,
        v2Chained,
      ]);

      const mixedVerify = await verifyCompanyJournalHashChain(mixedClient, fixture.companyId);
      expect(mixedVerify).toMatchObject({
        valid: true,
        checkedCount: 2,
        v1Count: 1,
        v2Count: 1,
        digestCoverage: 'MIXED_V1_LEGACY_AND_V2_LINE_IDENTITY',
      });

      const legacyReport = await auditLegacyPostingCollisions(mixedClient, fixture.companyId);
      expect(legacyReport.legacyV1JournalCount).toBe(1);
      expect(legacyReport.missingFingerprintCount).toBe(1);
      expect(legacyReport.duplicateSourceDocs).toEqual([]);
    } finally {
      await mixedClient.query('ROLLBACK');
      mixedClient.release();
    }
  });
});
