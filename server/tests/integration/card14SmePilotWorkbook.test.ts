import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { createLogger } from '../../src/logger.ts';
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

const SME_PROFILE = {
  entityType: 'PRIVATE_LIMITED',
  industry: 'SERVICES_IT',
  tin: '123456789',
  bin: '123456789-0101',
  rjscNo: 'C-14001/2026',
  address: 'House 14, Road 7, Dhanmondi, Dhaka 1209',
  phone: '+8801711000014',
  email: 'pilot-sme@example.test',
  reportingFramework: 'IFRS_FOR_SMES_BFRS',
};

const SME_ACCOUNTS = [
  {
    key: 'bank',
    code: '1010',
    nameEn: 'SME Main Bank',
    nameBn: 'এসএমই মূল ব্যাংক',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'BANK_MFS',
  },
  {
    key: 'ar',
    code: '1210',
    nameEn: 'Trade accounts receivable',
    nameBn: 'প্রাপ্য হিসাব',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'AR',
  },
  {
    key: 'vat',
    code: '2120',
    nameEn: 'Output VAT payable (unused in zero-tax SME scope)',
    nameBn: 'আউটপুট ভ্যাট প্রদেয়',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'NONE',
  },
  {
    key: 'equity',
    code: '3000',
    nameEn: 'Opening equity capital',
    nameBn: 'প্রারম্ভিক মূলধন',
    accountType: 'EQUITY',
    subCategory: 'EQUITY_CAPITAL',
    ifrsCategory: 'FINANCING',
    controlSubledger: 'NONE',
  },
  {
    key: 'revenue',
    code: '4100',
    nameEn: 'Advisory service revenue',
    nameBn: 'পরামর্শ সেবা আয়',
    accountType: 'REVENUE',
    subCategory: 'OPERATING_REVENUE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
  },
] as const;

function binaryMajor(candidate: string): number {
  try {
    const out = execFileSync(candidate, ['--version'], { encoding: 'utf8' });
    const match = /(\d+)(?:\.\d+)?/.exec(out);
    return match ? Number(match[1]) : 0;
  } catch {
    return 0;
  }
}

function findPostgresBinary(name: 'pg_dump' | 'pg_restore', preferredMajor: number): string {
  const override = process.env[name.toUpperCase()]?.trim();
  if (override) {
    if (!existsSync(override)) throw new Error(`${name} override does not exist: ${override}`);
    return override;
  }
  const candidates: string[] = [];
  try {
    const locator = execFileSync(process.platform === 'win32' ? 'where' : 'which', [name], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    for (const line of locator.split(/\r?\n/)) {
      if (line.trim()) candidates.push(line.trim());
    }
  } catch {
    // Ignore missing PATH entry; check standard Windows PostgreSQL locations below.
  }
  if (process.platform === 'win32') {
    for (const rootPath of ['C:\\Program Files\\PostgreSQL', 'C:\\Program Files (x86)\\PostgreSQL']) {
      if (!existsSync(rootPath)) continue;
      for (const version of readdirSync(rootPath).filter((entry) => /^\d+$/.test(entry))) {
        candidates.push(path.join(rootPath, version, 'bin', `${name}.exe`));
      }
    }
  }
  const existing = Array.from(new Set(candidates)).filter((candidate) => existsSync(candidate));
  const exact = existing.find((candidate) => binaryMajor(candidate) === preferredMajor);
  if (exact) return exact;
  throw new Error(`No ${name} binary matching PostgreSQL server major ${preferredMajor} was found.`);
}

describe.skipIf(!databaseAvailable)('Card 14 single-company Service-SME pilot workbook', () => {
  let sourceDb: TestDatabase;
  let restoredDb: TestDatabase;
  let app: AppInstance | undefined;
  let restoredApp: AppInstance | undefined;
  const dumpPath = path.join(tmpdir(), `ledgervault-card14-sme-${randomUUID()}.dump`);

  beforeAll(async () => {
    sourceDb = await createTestDatabase();
    restoredDb = await createTestDatabase();
    await migrateUp({ pool: sourceDb.pool, nodeEnv: 'test' });
    const config = testConfig(sourceDb.url, { AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000' });
    app = await buildApp({ config, pool: sourceDb.pool, logger: createLogger(config) });
  });

  afterAll(async () => {
    if (existsSync(dumpPath)) rmSync(dumpPath, { force: true });
    await restoredApp?.close();
    await app?.close();
    await restoredDb?.cleanup();
    await sourceDb?.cleanup();
  });

  it('reconciles the full Service-SME workbook, blocks un-reconciled close, enforces roles/retries, and survives pg_dump/pg_restore', async () => {
    const activeApp = app!;
    const suffix = randomUUID().slice(0, 8);
    const organisationId = await seedOrganisation(sourceDb.pool, `Card14 SME Org ${suffix}`);

    const emails = {
      owner: `owner-c14-${suffix}@example.test`,
      accountant: `accountant-c14-${suffix}@example.test`,
      controller: `controller-c14-${suffix}@example.test`,
      auditor: `auditor-c14-${suffix}@example.test`,
    };
    const ownerId = await seedUser(sourceDb.pool, { email: emails.owner, name: `SME Owner ${suffix}` });
    const accountantId = await seedUser(sourceDb.pool, { email: emails.accountant, name: `SME Accountant ${suffix}` });
    const controllerId = await seedUser(sourceDb.pool, { email: emails.controller, name: `SME Controller ${suffix}` });
    const auditorId = await seedUser(sourceDb.pool, { email: emails.auditor, name: `SME Auditor ${suffix}` });

    await seedMembership(sourceDb.pool, organisationId, ownerId, 'OWNER');
    const accountantMembership = await seedMembership(sourceDb.pool, organisationId, accountantId, 'ACCOUNTANT');
    const controllerMembership = await seedMembership(sourceDb.pool, organisationId, controllerId, 'CONTROLLER');
    const auditorMembership = await seedMembership(sourceDb.pool, organisationId, auditorId, 'AUDITOR');

    const ownerCookies = (await login(activeApp, emails.owner)).cookies;
    const accountantCookies = (await login(activeApp, emails.accountant)).cookies;
    const controllerCookies = (await login(activeApp, emails.controller)).cookies;
    const auditorCookies = (await login(activeApp, emails.auditor)).cookies;

    // 1. Create single-company Service SME + isolated Sibling Co
    const companyRes = await authed(
      activeApp,
      ownerCookies,
      'POST',
      `/api/v1/organisations/${organisationId}/companies`,
      { legalName: `Dhaka Advisory Services Ltd ${suffix}`, ...SME_PROFILE },
    );
    expect(companyRes.statusCode, companyRes.body).toBe(201);
    const companyId = companyRes.json().company.id as string;

    const siblingRes = await authed(
      activeApp,
      ownerCookies,
      'POST',
      `/api/v1/organisations/${organisationId}/companies`,
      { legalName: `Excluded Sibling Co ${suffix}`, ...SME_PROFILE },
    );
    expect(siblingRes.statusCode, siblingRes.body).toBe(201);
    const siblingCompanyId = siblingRes.json().company.id as string;

    for (const membershipId of [accountantMembership, controllerMembership, auditorMembership]) {
      await seedCompanyMembership(sourceDb.pool, organisationId, companyId, membershipId);
    }

    const fiscalRes = await authed(activeApp, ownerCookies, 'POST', `/api/v1/companies/${companyId}/fiscal-years`, {
      startDate: '2026-07-01',
      endDate: '2027-06-30',
    });
    expect(fiscalRes.statusCode, fiscalRes.body).toBe(201);
    const julPeriod = fiscalRes.json().fiscalYear.periods.find((p: { code: string }) => p.code === '2026-07') as {
      id: string;
      code: string;
      status: string;
    };
    expect(julPeriod.status).toBe('OPEN');

    const accounts: Record<string, { id: string; code: string }> = {};
    for (const account of SME_ACCOUNTS) {
      const res = await authed(activeApp, ownerCookies, 'POST', `/api/v1/companies/${companyId}/accounts`, {
        code: account.code,
        nameEn: account.nameEn,
        nameBn: account.nameBn,
        accountType: account.accountType,
        subCategory: account.subCategory,
        ifrsCategory: account.ifrsCategory,
        controlSubledger: account.controlSubledger,
        taxMapping: {},
        isActive: true,
      });
      expect(res.statusCode, res.body).toBe(201);
      accounts[account.key] = { id: res.json().account.id, code: res.json().account.code };
    }

    const branchRes = await authed(activeApp, ownerCookies, 'POST', `/api/v1/companies/${companyId}/branches`, {
      code: 'HQ',
      nameEn: 'Dhaka Head Office',
      isPrincipal: true,
    });
    expect(branchRes.statusCode, branchRes.body).toBe(201);
    const branchId = branchRes.json().branch.id as string;

    const bankRes = await authed(activeApp, ownerCookies, 'POST', `/api/v1/companies/${companyId}/bank-accounts`, {
      name: 'SME Main Bank',
      kind: 'BANK',
      provider: 'BRAC Bank',
      maskedNumber: '****4414',
      branch: 'Dhanmondi',
      glAccountId: accounts.bank!.id,
      openingBalance: '0.00',
      isPrincipal: true,
    });
    expect(bankRes.statusCode, bankRes.body).toBe(201);
    const bankAccountId = bankRes.json().bankAccount.id as string;

    const partyRes = await authed(activeApp, ownerCookies, 'POST', `/api/v1/companies/${companyId}/parties`, {
      code: 'CUST-SME-01',
      nameEn: 'Bengal Tech Client Ltd',
      type: 'CUSTOMER',
      bin: '9876543210101',
      tin: '987654321012',
      creditDays: 30,
      creditLimit: '500000.00',
      isWithholdingBuyer: false,
      isGovernment: false,
    });
    expect(partyRes.statusCode, partyRes.body).toBe(201);
    const partyId = partyRes.json().party.id as string;

    const serviceItemRes = await authed(activeApp, ownerCookies, 'POST', `/api/v1/companies/${companyId}/items`, {
      sku: 'SVC-ADVISORY',
      nameEn: 'Monthly Advisory Retainer',
      unit: 'month',
      isStockItem: false,
      defaultTaxCategory: 'EXEMPT',
    });
    expect(serviceItemRes.statusCode, serviceItemRes.body).toBe(201);
    const serviceItemId = serviceItemRes.json().item.id as string;

    // 2. Opening balances: Cash BDT 10,000.00 (1,000,000 poisha) / Equity BDT 10,000.00
    const openCreate = await authed(
      activeApp,
      accountantCookies,
      'POST',
      `/api/v1/companies/${companyId}/opening-balances`,
      {
        batchDate: '2026-07-01',
        evidenceReference: 'OB-CARD14-2026-07',
        evidenceNote: 'Synthetic Service-SME opening cash and equity',
        lines: [
          { accountId: accounts.bank!.id, debit: '10000.00', credit: '0', scheduleType: 'ACCOUNT', schedule: {} },
          { accountId: accounts.equity!.id, debit: '0', credit: '10000.00', scheduleType: 'ACCOUNT', schedule: {} },
        ],
      },
    );
    expect(openCreate.statusCode, openCreate.body).toBe(201);
    const batchId = openCreate.json().batch.id as string;

    const openSubmit = await authed(
      activeApp,
      accountantCookies,
      'POST',
      `/api/v1/companies/${companyId}/opening-balances/${batchId}/submit`,
    );
    expect(openSubmit.statusCode, openSubmit.body).toBe(200);

    const openApprove = await authed(
      activeApp,
      controllerCookies,
      'POST',
      `/api/v1/companies/${companyId}/opening-balances/${batchId}/approve`,
    );
    expect(openApprove.statusCode, openApprove.body).toBe(200);

    const openPost = await activeApp.inject({
      method: 'POST',
      url: `/api/v1/companies/${companyId}/opening-balances/${batchId}/post`,
      headers: { ...authHeaders(accountantCookies), 'idempotency-key': `card14-open-${suffix}` },
    });
    expect(openPost.statusCode, openPost.body).toBe(200);
    const openingJournalId = openPost.json().batch.journalId as string;
    expect(openingJournalId).toBeTruthy();

    // 3. Credit invoice: BDT 2,000.00 (200,000 poisha), zero-tax EXEMPT synthetic policy
    const invDraft = await activeApp.inject({
      method: 'POST',
      url: `/api/v1/companies/${companyId}/sales/documents`,
      headers: { ...authHeaders(accountantCookies), 'idempotency-key': `card14-inv-draft-${suffix}` },
      payload: {
        docType: 'SALES_INVOICE',
        partyId,
        branchId,
        docDate: '2026-07-10',
        dueDate: '2026-08-09',
        paymentTermsDays: 30,
        narrationEn: 'July advisory services (synthetic zero-tax pilot)',
        attachmentReference: 'ENG-2026-07',
        lines: [
          {
            itemId: serviceItemId,
            descriptionEn: 'Monthly Advisory Retainer',
            quantity: '1.0000',
            unit: 'month',
            unitPrice: '2000.00',
            discount: '0.00',
            taxCategory: 'EXEMPT',
            revenueAccountId: accounts.revenue!.id,
            warehouseId: null,
          },
        ],
      },
    });
    expect(invDraft.statusCode, invDraft.body).toBe(201);
    const invoiceId = invDraft.json().document.id as string;

    // Verify posting is blocked until tax policy approval is recorded
    const blockedPost = await activeApp.inject({
      method: 'POST',
      url: `/api/v1/companies/${companyId}/sales/documents/${invoiceId}/post`,
      headers: { ...authHeaders(accountantCookies), 'idempotency-key': `card14-inv-post-blocked-${suffix}` },
    });
    expect(blockedPost.statusCode).toBe(409);

    // Record synthetic test-only tax policy approval (not human tax-counsel sign-off)
    const taxPolicyApproval = await authed(
      activeApp,
      ownerCookies,
      'POST',
      `/api/v1/companies/${companyId}/sales/tax-policy/approval`,
      {
        reviewerName: 'Synthetic Test Fixture Reviewer (NOT FOR LIVE TAX RELIANCE)',
        reviewerQualification: 'Synthetic Card 14 Workbook Test Fixture',
        sourceReference: 'CARD14-SYNTHETIC-ZERO-TAX-FIXTURE',
        reviewedAt: '2026-07-01',
        outputVatAccountId: accounts.vat!.id,
        rulePackVersion: 'bd-2026-v1',
      },
    );
    expect(taxPolicyApproval.statusCode, taxPolicyApproval.body).toBe(200);

    const invPostKey = `card14-inv-post-${suffix}`;
    const invPost = await activeApp.inject({
      method: 'POST',
      url: `/api/v1/companies/${companyId}/sales/documents/${invoiceId}/post`,
      headers: { ...authHeaders(accountantCookies), 'idempotency-key': invPostKey },
    });
    expect(invPost.statusCode, invPost.body).toBe(200);
    const postedInvoice = invPost.json().document;
    expect(postedInvoice.status).toBe('POSTED');
    expect(postedInvoice.vatPoisha).toBe('0');
    expect(postedInvoice.grossPoisha).toBe('200000');
    const invoiceJournalId = postedInvoice.journalId as string;

    // Retry invoice post with same key -> same journal, zero duplicate
    const invPostRetry = await activeApp.inject({
      method: 'POST',
      url: `/api/v1/companies/${companyId}/sales/documents/${invoiceId}/post`,
      headers: { ...authHeaders(accountantCookies), 'idempotency-key': invPostKey },
    });
    expect(invPostRetry.statusCode, invPostRetry.body).toBe(200);
    expect(invPostRetry.json().document.journalId).toBe(invoiceJournalId);

    // 4. Partial customer collection: BDT 1,500.00 (150,000 poisha) + idempotent replay + 409 conflict
    const rcptKey = `card14-rcpt-1-${suffix}`;
    const rcptPayload = {
      receiptDate: '2026-07-20',
      partyId,
      branchId,
      bankAccountId,
      amount: '1500.00',
      reference: 'CR-SME-001',
      narrationEn: 'Partial receipt against July advisory invoice',
      allocations: [{ documentId: invoiceId, amount: '1500.00' }],
    };
    const rcptRes = await activeApp.inject({
      method: 'POST',
      url: `/api/v1/companies/${companyId}/sales/receipts`,
      headers: { ...authHeaders(accountantCookies), 'idempotency-key': rcptKey },
      payload: rcptPayload,
    });
    expect(rcptRes.statusCode, rcptRes.body).toBe(201);
    const receiptId = rcptRes.json().receipt.id as string;
    const receiptJournalId = rcptRes.json().receipt.journalId as string;

    // Replay same key -> same receipt, still 1 row
    const rcptReplay = await activeApp.inject({
      method: 'POST',
      url: `/api/v1/companies/${companyId}/sales/receipts`,
      headers: { ...authHeaders(accountantCookies), 'idempotency-key': rcptKey },
      payload: rcptPayload,
    });
    expect(rcptReplay.statusCode).toBe(200);
    expect(rcptReplay.json().receipt.id).toBe(receiptId);

    // Replaying the same Idempotency-Key with a different payload must reject with 409 IDEMPOTENCY_KEY_CONFLICT
    const rcptConflict = await activeApp.inject({
      method: 'POST',
      url: `/api/v1/companies/${companyId}/sales/receipts`,
      headers: { ...authHeaders(accountantCookies), 'idempotency-key': rcptKey },
      payload: { ...rcptPayload, amount: '1400.00', allocations: [{ documentId: invoiceId, amount: '1400.00' }] },
    });
    expect(rcptConflict.statusCode, rcptConflict.body).toBe(409);
    expect(rcptConflict.json().code).toBe('IDEMPOTENCY_KEY_CONFLICT');

    const rcptCount = await sourceDb.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM sales_receipts WHERE company_id = $1`,
      [companyId],
    );
    expect(rcptCount.rows[0]?.count).toBe('1');

    // 5. Workbook arithmetic verification: Cash 11,500 | AR 500 | Equity+Profit 12,000
    const verifyReports = async (targetApp: AppInstance, viewerCookies: AuthCookies) => {
      const tbRes = await authed(
        targetApp,
        viewerCookies,
        'GET',
        `/api/v1/companies/${companyId}/reports/trial-balance?periodId=${julPeriod.id}`,
      );
      expect(tbRes.statusCode, tbRes.body).toBe(200);
      const tb = tbRes.json().report.trialBalance;
      expect(tb.balanced).toBe(true);
      expect(tb.totals.differencePoisha).toBe('0');
      expect(tb.totals.closingDebitPoisha).toBe('1200000');
      expect(tb.totals.closingCreditPoisha).toBe('1200000');
      const byCode = new Map<
        string,
        { closingNetPoisha: string; closingDebitPoisha: string; closingCreditPoisha: string }
      >(
        tb.rows.map(
          (r: {
            accountCode: string;
            closingNetPoisha: string;
            closingDebitPoisha: string;
            closingCreditPoisha: string;
          }) => [r.accountCode, r],
        ),
      );
      expect(byCode.get('1010')?.closingNetPoisha).toBe('1150000'); // Cash BDT 11,500.00
      expect(byCode.get('1210')?.closingNetPoisha).toBe('50000'); // AR BDT 500.00
      expect(byCode.get('3000')?.closingCreditPoisha).toBe('1000000'); // Equity BDT 10,000.00
      expect(byCode.get('4100')?.closingCreditPoisha).toBe('200000'); // Revenue BDT 2,000.00

      const pnlRes = await authed(
        targetApp,
        viewerCookies,
        'GET',
        `/api/v1/companies/${companyId}/reports/profit-and-loss?periodId=${julPeriod.id}`,
      );
      expect(pnlRes.statusCode, pnlRes.body).toBe(200);
      expect(pnlRes.json().report.totals.revenuePoisha).toBe('200000');
      expect(pnlRes.json().report.totals.profitForPeriodPoisha).toBe('200000');

      const bsRes = await authed(
        targetApp,
        viewerCookies,
        'GET',
        `/api/v1/companies/${companyId}/reports/balance-sheet?periodId=${julPeriod.id}`,
      );
      expect(bsRes.statusCode, bsRes.body).toBe(200);
      const bsTotals = bsRes.json().report.totals;
      expect(bsTotals.totalAssetsPoisha).toBe('1200000'); // 11,500 + 500 = 12,000
      expect(bsTotals.equityPoisha).toBe('1200000'); // 10,000 opening equity + 2,000 unclosed profit
      expect(bsTotals.unclosedProfitPoisha).toBe('200000');
      expect(bsTotals.totalEquityAndLiabilitiesPoisha).toBe('1200000');
      expect(bsTotals.imbalancePoisha).toBe('0');

      const arRes = await authed(
        targetApp,
        viewerCookies,
        'GET',
        `/api/v1/companies/${companyId}/sales/ar-ageing?asOf=2026-07-31`,
      );
      expect(arRes.statusCode, arRes.body).toBe(200);
      expect(arRes.json().ageing.totals.NET).toBe('50000');
      expect(arRes.json().ageing.proof.agrees).toBe(true);
      expect(arRes.json().ageing.proof.differencePoisha).toBe('0');
    };

    await verifyReports(activeApp, accountantCookies);

    // 6. Bank reconciliation close gate + maker-checker close + excluded-module N/A checks
    const preReconClose = await authed(
      activeApp,
      accountantCookies,
      'POST',
      `/api/v1/companies/${companyId}/close-runs`,
      { periodId: julPeriod.id },
    );
    expect(preReconClose.statusCode, preReconClose.body).toBe(201);
    const closeRunId = preReconClose.json().closeRun.id as string;
    const bankCheckBefore = preReconClose
      .json()
      .closeRun.checks.find((c: { key: string }) => c.key === 'BANK_RECONCILIATION');
    expect(bankCheckBefore.applicable).toBe(true);
    expect(bankCheckBefore.passed).toBe(false);

    // Import bank statement for 2026-07 (opening 10,000 + collection 1,500 = 11,500)
    const stmtCsv = [
      'date,description,reference,debit,credit,balance',
      '2026-07-01,Opening cash balance,OB-CARD14,,10000.00,10000.00',
      '2026-07-20,Collection from Bengal Tech Client,CR-SME-001,,1500.00,11500.00',
    ].join('\n');
    const stmtImport = await activeApp.inject({
      method: 'POST',
      url: `/api/v1/companies/${companyId}/bank-accounts/${bankAccountId}/statements/import`,
      headers: { ...authHeaders(accountantCookies), 'idempotency-key': `card14-stmt-${suffix}` },
      payload: { content: stmtCsv, sourceFileName: 'sme-jul-2026.csv', sourceMimeType: 'text/csv' },
    });
    expect(stmtImport.statusCode, stmtImport.body).toBe(201);

    const bankLinesRes = await authed(
      activeApp,
      accountantCookies,
      'GET',
      `/api/v1/companies/${companyId}/bank-accounts/${bankAccountId}/bank-lines?limit=50`,
    );
    expect(bankLinesRes.statusCode, bankLinesRes.body).toBe(200);
    const stmtLines = bankLinesRes.json().entries as Array<{ id: string; reference: string | null }>;
    const obLine = stmtLines.find((l) => l.reference === 'OB-CARD14')!;
    const crLine = stmtLines.find((l) => l.reference === 'CR-SME-001')!;

    const openJournalRes = await authed(
      activeApp,
      accountantCookies,
      'GET',
      `/api/v1/companies/${companyId}/journals/${openingJournalId}`,
    );
    const openBankJournalLine = openJournalRes
      .json()
      .journal.lines.find((l: { accountCode: string }) => l.accountCode === '1010') as { id: string };

    const rcptJournalRes = await authed(
      activeApp,
      accountantCookies,
      'GET',
      `/api/v1/companies/${companyId}/journals/${receiptJournalId}`,
    );
    const rcptBankJournalLine = rcptJournalRes
      .json()
      .journal.lines.find((l: { accountCode: string }) => l.accountCode === '1010') as { id: string };

    const match1 = await authed(
      activeApp,
      accountantCookies,
      'POST',
      `/api/v1/companies/${companyId}/bank-lines/${obLine.id}/match`,
      {
        allocations: [{ journalId: openingJournalId, journalLineId: openBankJournalLine.id, amount: '10000.00' }],
        reason: 'Match opening bank balance line to opening journal',
      },
    );
    expect(match1.statusCode, match1.body).toBe(200);

    const match2 = await authed(
      activeApp,
      accountantCookies,
      'POST',
      `/api/v1/companies/${companyId}/bank-lines/${crLine.id}/match`,
      {
        allocations: [{ journalId: receiptJournalId, journalLineId: rcptBankJournalLine.id, amount: '1500.00' }],
        reason: 'Match customer collection line to receipt journal',
      },
    );
    expect(match2.statusCode, match2.body).toBe(200);

    const reconPrepare = await authed(
      activeApp,
      accountantCookies,
      'POST',
      `/api/v1/companies/${companyId}/bank-reconciliations/prepare`,
      { bankAccountId, periodId: julPeriod.id },
    );
    expect(reconPrepare.statusCode, reconPrepare.body).toBe(200);
    const recon = reconPrepare.json().reconciliation;
    expect(recon.proof.assuranceLevel).toBe('CLOSING_BALANCE_PROVED');
    expect(recon.proof.satisfiesCloseBalanceGate).toBe(true);
    expect(recon.proof.differencePoisha).toBe('0');

    const reconReview = await authed(
      activeApp,
      controllerCookies,
      'POST',
      `/api/v1/companies/${companyId}/bank-reconciliations/${recon.id}/review`,
      { note: 'Bangla reviewer confirmed closing balance 11,500.00 BDT against bank statement.' },
    );
    expect(reconReview.statusCode, reconReview.body).toBe(200);
    expect(reconReview.json().reconciliation.status).toBe('REVIEWED');

    const refreshClose = await authed(
      activeApp,
      accountantCookies,
      'POST',
      `/api/v1/companies/${companyId}/close-runs/${closeRunId}/refresh`,
    );
    expect(refreshClose.statusCode, refreshClose.body).toBe(200);
    const refreshedChecks = refreshClose.json().closeRun.checks as Array<{
      key: string;
      applicable: boolean;
      passed: boolean;
    }>;
    expect(refreshedChecks.find((c) => c.key === 'BANK_RECONCILIATION')?.passed).toBe(true);
    expect(refreshedChecks.find((c) => c.key === 'INVENTORY_CONTROL')).toMatchObject({
      applicable: false,
      passed: true,
    });
    expect(refreshedChecks.find((c) => c.key === 'FIXED_ASSET_CONTROL')).toMatchObject({
      applicable: false,
      passed: true,
    });
    expect(refreshedChecks.find((c) => c.key === 'VAT_GL_PROOF')).toMatchObject({
      applicable: false,
      passed: true,
    });

    const submitClose = await authed(
      activeApp,
      accountantCookies,
      'POST',
      `/api/v1/companies/${companyId}/close-runs/${closeRunId}/submit`,
      { evidenceReference: 'CARD14-CLOSE-2026-07', evidenceNote: 'Service-SME workbook close evidence' },
    );
    expect(submitClose.statusCode, submitClose.body).toBe(200);

    // Self-approval blocked (403)
    const selfClose = await authed(
      activeApp,
      accountantCookies,
      'POST',
      `/api/v1/companies/${companyId}/close-runs/${closeRunId}/decide`,
      { decision: 'APPROVE', reason: 'Maker cannot approve own close' },
    );
    expect(selfClose.statusCode).toBe(403);

    // Controller approves & locks 2026-01
    const approveClose = await authed(
      activeApp,
      controllerCookies,
      'POST',
      `/api/v1/companies/${companyId}/close-runs/${closeRunId}/decide`,
      { decision: 'APPROVE', reason: 'Controller verified TB, AR, and bank reconciliation.' },
    );
    expect(approveClose.statusCode, approveClose.body).toBe(200);
    expect(approveClose.json().closeRun.status).toBe('APPROVED');
    expect(approveClose.json().closeRun.periodStatus).toBe('LOCKED');

    // Auditor read-only drilldown, tenant-exit export, mutation block, and cross-company isolation
    await verifyReports(activeApp, auditorCookies);
    const auditorDrill = await authed(
      activeApp,
      auditorCookies,
      'GET',
      `/api/v1/companies/${companyId}/journals/${receiptJournalId}`,
    );
    expect(auditorDrill.statusCode, auditorDrill.body).toBe(200);
    expect(auditorDrill.json().journal.sourceDocId).toBe(receiptId);

    const auditorWrite = await authed(activeApp, auditorCookies, 'POST', `/api/v1/companies/${companyId}/journals`, {
      date: '2026-08-01',
      narration: 'Auditor cannot write',
      lines: [
        { accountId: accounts.bank!.id, debit: '10.00', credit: '0' },
        { accountId: accounts.revenue!.id, debit: '0', credit: '10.00' },
      ],
    });
    expect(auditorWrite.statusCode).toBe(403);

    const siblingIsolate = await authed(
      activeApp,
      auditorCookies,
      'GET',
      `/api/v1/companies/${siblingCompanyId}/reports/trial-balance`,
    );
    expect(siblingIsolate.statusCode).toBe(404);

    const exitRes = await authed(activeApp, auditorCookies, 'GET', `/api/v1/companies/${companyId}/tenant-exit/export`);
    expect(exitRes.statusCode, exitRes.body).toBe(200);
    expect(exitRes.json().controlProofs.trialBalance.balanced).toBe(true);
    expect(exitRes.json().controlProofs.hashChain.valid).toBe(true);

    // 7. Locked-period rejection + pg_dump / pg_restore survival
    const lockedDraft = await authed(activeApp, accountantCookies, 'POST', `/api/v1/companies/${companyId}/journals`, {
      date: '2026-07-25',
      narration: 'Locked period posting must fail',
      lines: [
        { accountId: accounts.bank!.id, debit: '10.00', credit: '0' },
        { accountId: accounts.revenue!.id, debit: '0', credit: '10.00' },
      ],
    });
    expect(lockedDraft.statusCode, lockedDraft.body).toBe(201);
    const lockedSubmit = await authed(
      activeApp,
      accountantCookies,
      'POST',
      `/api/v1/companies/${companyId}/journals/${lockedDraft.json().journal.id}/submit`,
    );
    expect(lockedSubmit.statusCode).toBe(409);
    expect(lockedSubmit.json().code).toBe('PERIOD_NOT_OPEN');

    await activeApp.close();
    app = undefined;

    const versionResult = await sourceDb.pool.query<{ server_version_num: string }>('SHOW server_version_num');
    const serverMajor = Math.floor(Number(versionResult.rows[0]?.server_version_num ?? 0) / 10_000);
    const pgDump = findPostgresBinary('pg_dump', serverMajor);
    const pgRestore = findPostgresBinary('pg_restore', serverMajor);

    execFileSync(pgDump, ['--format=custom', '--no-owner', '--no-privileges', `--file=${dumpPath}`, sourceDb.url], {
      encoding: 'utf8',
    });
    execFileSync(
      pgRestore,
      ['--no-owner', '--no-privileges', '--exit-on-error', `--dbname=${restoredDb.url}`, dumpPath],
      { encoding: 'utf8' },
    );
    // --no-privileges strips database GRANTs; re-apply RLS role privileges onto restoredDb before booting app.
    await restoredDb.pool.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fintuity_rls_app') THEN
          GRANT USAGE ON SCHEMA public TO fintuity_rls_app;
          GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO fintuity_rls_app;
          GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO fintuity_rls_app;
          ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO fintuity_rls_app;
          ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO fintuity_rls_app;
        END IF;
      END
      $$;
    `);

    const restoredConfig = testConfig(restoredDb.url, { AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000' });
    restoredApp = await buildApp({
      config: restoredConfig,
      pool: restoredDb.pool,
      logger: createLogger(restoredConfig),
    });
    const restoredControllerCookies = (await login(restoredApp, emails.controller)).cookies;

    await verifyReports(restoredApp, restoredControllerCookies);

    const restoredInvJournal = await authed(
      restoredApp,
      restoredControllerCookies,
      'GET',
      `/api/v1/companies/${companyId}/journals/${invoiceJournalId}`,
    );
    expect(restoredInvJournal.statusCode, restoredInvJournal.body).toBe(200);
    expect(restoredInvJournal.json().journal.sourceDocId).toBe(invoiceId);
    expect(restoredInvJournal.json().journal.journalNumber).toBeTruthy();

    const restoredRcptJournal = await authed(
      restoredApp,
      restoredControllerCookies,
      'GET',
      `/api/v1/companies/${companyId}/journals/${receiptJournalId}`,
    );
    expect(restoredRcptJournal.statusCode, restoredRcptJournal.body).toBe(200);
    expect(restoredRcptJournal.json().journal.sourceDocId).toBe(receiptId);
    expect(restoredRcptJournal.json().journal.journalNumber).toBeTruthy();

    const hashVersions = await restoredDb.pool.query<{ hash_version: number; entry_hash: string }>(
      `SELECT hash_version, entry_hash FROM journals WHERE company_id = $1 AND id = ANY($2::uuid[]) ORDER BY hash_seq ASC`,
      [companyId, [openingJournalId, invoiceJournalId, receiptJournalId]],
    );
    expect(hashVersions.rows).toHaveLength(3);
    for (const row of hashVersions.rows) {
      expect(row.hash_version).toBe(2);
      expect(row.entry_hash).toMatch(/^[0-9a-f]{64}$/);
    }

    const restoredClose = await authed(
      restoredApp,
      restoredControllerCookies,
      'GET',
      `/api/v1/companies/${companyId}/close-runs/${closeRunId}`,
    );
    expect(restoredClose.statusCode, restoredClose.body).toBe(200);
    expect(restoredClose.json().closeRun.status).toBe('APPROVED');
    expect(restoredClose.json().closeRun.periodStatus).toBe('LOCKED');

    const restoredExit = await authed(
      restoredApp,
      restoredControllerCookies,
      'GET',
      `/api/v1/companies/${companyId}/tenant-exit/export`,
    );
    expect(restoredExit.statusCode, restoredExit.body).toBe(200);
    expect(restoredExit.json().controlProofs.hashChain.valid).toBe(true);
    expect(restoredExit.json().controlProofs.trialBalance.balanced).toBe(true);
  }, 90_000);

  it('enforces SCOPE-ENF-01 fail-closed exclusions under PILOT_SCOPE_PROFILE=service_sme while allowing in-scope Service-SME workflow', async () => {
    const smeConfig = testConfig(sourceDb.url, {
      AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000',
      PILOT_SCOPE_PROFILE: 'service_sme',
    });
    const smeApp = await buildApp({ config: smeConfig, pool: sourceDb.pool, logger: createLogger(smeConfig) });
    try {
      const suffix = randomUUID().slice(0, 8);
      const orgId = await seedOrganisation(sourceDb.pool, `Card14 Scope Org ${suffix}`);
      const siblingOrgId = await seedOrganisation(sourceDb.pool, `Card14 Sibling Org ${suffix}`);
      const ownerEmail = `scope-owner-${suffix}@example.test`;
      const siblingEmail = `scope-sibling-${suffix}@example.test`;
      const ownerId = await seedUser(sourceDb.pool, { email: ownerEmail, name: 'SME Scope Owner' });
      const siblingUserId = await seedUser(sourceDb.pool, { email: siblingEmail, name: 'Sibling Owner' });
      await seedMembership(sourceDb.pool, orgId, ownerId, 'OWNER');
      await seedMembership(sourceDb.pool, siblingOrgId, siblingUserId, 'OWNER');

      const ownerCookies = (await login(smeApp, ownerEmail)).cookies;
      const siblingCookies = (await login(smeApp, siblingEmail)).cookies;

      const meRes = await authed(smeApp, ownerCookies, 'GET', '/api/v1/auth/me');
      expect(meRes.statusCode, meRes.body).toBe(200);
      expect(meRes.json().pilotScopeProfile).toBe('service_sme');
      expect(meRes.json().excludedSections).toEqual(['PAYROLL', 'PURCHASES', 'TREASURY', 'INVENTORY', 'COMPLIANCE']);

      const companyRes = await authed(smeApp, ownerCookies, 'POST', `/api/v1/organisations/${orgId}/companies`, {
        legalName: `Scoped SME ${suffix} Ltd`,
        ...SME_PROFILE,
      });
      expect(companyRes.statusCode, companyRes.body).toBe(201);
      const companyId = companyRes.json().company.id as string;

      const siblingCompanyRes = await authed(
        smeApp,
        siblingCookies,
        'POST',
        `/api/v1/organisations/${siblingOrgId}/companies`,
        { legalName: `Sibling Scope ${suffix} Ltd`, ...SME_PROFILE },
      );
      expect(siblingCompanyRes.statusCode, siblingCompanyRes.body).toBe(201);
      const siblingCompanyId = siblingCompanyRes.json().company.id as string;

      const fyRes = await authed(smeApp, ownerCookies, 'POST', `/api/v1/companies/${companyId}/fiscal-years`, {
        startDate: '2026-07-01',
        endDate: '2027-06-30',
      });
      expect(fyRes.statusCode, fyRes.body).toBe(201);
      const fiscalYearId = fyRes.json().fiscalYear.id as string;
      const julPeriodId = (fyRes.json().fiscalYear.periods as Array<{ id: string; code: string }>).find(
        (p) => p.code === '2026-07',
      )!.id;

      for (const account of SME_ACCOUNTS) {
        const accRes = await authed(smeApp, ownerCookies, 'POST', `/api/v1/companies/${companyId}/accounts`, {
          code: account.code,
          nameEn: account.nameEn,
          nameBn: account.nameBn,
          accountType: account.accountType,
          subCategory: account.subCategory,
          ifrsCategory: account.ifrsCategory,
          controlSubledger: account.controlSubledger,
          taxMapping: {},
          isActive: true,
        });
        expect(accRes.statusCode, accRes.body).toBe(201);
      }

      // Cross-tenant probe against excluded route still fails closed with 404 COMPANY_NOT_FOUND
      const crossTenantExcluded = await authed(
        smeApp,
        ownerCookies,
        'GET',
        `/api/v1/companies/${siblingCompanyId}/payroll/employees`,
      );
      expect(crossTenantExcluded.statusCode).toBe(404);
      expect(crossTenantExcluded.json().code).toBe('COMPANY_NOT_FOUND');

      // Excluded modules EXC-01..06 reject fail-closed with 403 MODULE_EXCLUDED_IN_PILOT_SCOPE
      const excludedGets: Array<{ url: string; exclusionId: string }> = [
        { url: `/api/v1/companies/${companyId}/payroll/employees`, exclusionId: 'EXC-01' },
        { url: `/api/v1/companies/${companyId}/fixed-assets`, exclusionId: 'EXC-02' },
        { url: `/api/v1/companies/${companyId}/inventory/balances`, exclusionId: 'EXC-03' },
        { url: `/api/v1/companies/${companyId}/warehouses`, exclusionId: 'EXC-03' },
        { url: `/api/v1/companies/${companyId}/reports/stock-valuation?asOf=2026-07-31`, exclusionId: 'EXC-03' },
        { url: `/api/v1/companies/${companyId}/purchases/documents`, exclusionId: 'EXC-04' },
        { url: `/api/v1/companies/${companyId}/treasury/liabilities`, exclusionId: 'EXC-04' },
        { url: `/api/v1/companies/${companyId}/reports/ap-ageing?asOf=2026-07-31`, exclusionId: 'EXC-04' },
        { url: `/api/v1/companies/${companyId}/compliance/summary`, exclusionId: 'EXC-05' },
        { url: `/api/v1/companies/${companyId}/reports/vat-return?periodId=${julPeriodId}`, exclusionId: 'EXC-05' },
        { url: `/api/v1/companies/${companyId}/reports/corporate-tax?periodId=${julPeriodId}`, exclusionId: 'EXC-05' },
        { url: `/api/v1/companies/${companyId}/reports/withholding/section177`, exclusionId: 'EXC-05' },
        { url: `/api/v1/companies/${companyId}/reports/audit-pack/${fiscalYearId}`, exclusionId: 'EXC-05' },
        {
          url: `/api/v1/companies/${companyId}/reports/export/VAT_RETURN_DRAFT?periodId=${julPeriodId}`,
          exclusionId: 'EXC-05',
        },
        { url: `/api/v1/companies/${companyId}/banking/mfs/webhooks`, exclusionId: 'EXC-06' },
      ];
      for (const probe of excludedGets) {
        const res = await authed(smeApp, ownerCookies, 'GET', probe.url);
        expect(res.statusCode, `${probe.url}: ${res.body}`).toBe(403);
        expect(res.json().code).toBe('MODULE_EXCLUDED_IN_PILOT_SCOPE');
        expect(res.json().details.exclusionId).toBe(probe.exclusionId);
      }

      // Public MFS webhook endpoint (EXC-06) also rejects fail-closed before handler execution
      const publicWebhook = await smeApp.inject({
        method: 'POST',
        url: `/api/v1/companies/${companyId}/mfs/webhooks/bkash`,
        payload: { trxId: 'TRX-SCOPE-BLOCK' },
      });
      expect(publicWebhook.statusCode, publicWebhook.body).toBe(403);
      expect(publicWebhook.json().code).toBe('MODULE_EXCLUDED_IN_PILOT_SCOPE');
      expect(publicWebhook.json().details.exclusionId).toBe('EXC-06');

      // Stock item creation is blocked (EXC-03), whereas non-stock service item succeeds (201)
      const stockItemRes = await authed(smeApp, ownerCookies, 'POST', `/api/v1/companies/${companyId}/items`, {
        sku: 'STK-BLOCKED',
        nameEn: 'Blocked Stock Item',
        unit: 'pcs',
        isStockItem: true,
        defaultTaxCategory: 'EXEMPT',
      });
      expect(stockItemRes.statusCode, stockItemRes.body).toBe(403);
      expect(stockItemRes.json().code).toBe('MODULE_EXCLUDED_IN_PILOT_SCOPE');
      expect(stockItemRes.json().details.exclusionId).toBe('EXC-03');

      const serviceItemRes = await authed(smeApp, ownerCookies, 'POST', `/api/v1/companies/${companyId}/items`, {
        sku: 'SVC-ALLOWED',
        nameEn: 'Allowed Advisory Service',
        unit: 'month',
        isStockItem: false,
        defaultTaxCategory: 'EXEMPT',
      });
      expect(serviceItemRes.statusCode, serviceItemRes.body).toBe(201);

      // Report catalog excludes statutory/inventory/AP definitions under service_sme
      const catalogRes = await authed(smeApp, ownerCookies, 'GET', `/api/v1/companies/${companyId}/reports/catalog`);
      expect(catalogRes.statusCode, catalogRes.body).toBe(200);
      const defKeys = (catalogRes.json().catalog.definitions as Array<{ key: string }>).map((d) => d.key);
      expect(defKeys).toEqual([
        'TRIAL_BALANCE',
        'GENERAL_LEDGER',
        'PROFIT_AND_LOSS',
        'BALANCE_SHEET',
        'CASH_FLOW',
        'CHANGES_IN_EQUITY',
        'AR_AGEING',
        'JOURNAL_LISTING',
      ]);

      // In-scope Service-SME endpoints remain operational
      for (const allowedUrl of [
        `/api/v1/companies/${companyId}/reports/trial-balance?periodId=${julPeriodId}`,
        `/api/v1/companies/${companyId}/reports/profit-and-loss?periodId=${julPeriodId}`,
        `/api/v1/companies/${companyId}/reports/balance-sheet?periodId=${julPeriodId}`,
        `/api/v1/companies/${companyId}/reports/ar-ageing?asOf=2026-07-31`,
        `/api/v1/companies/${companyId}/journals?limit=10`,
        `/api/v1/companies/${companyId}/close-runs`,
        `/api/v1/companies/${companyId}/tenant-exit/export`,
      ]) {
        const res = await authed(smeApp, ownerCookies, 'GET', allowedUrl);
        expect(res.statusCode, `${allowedUrl}: ${res.body}`).toBe(200);
      }
    } finally {
      await smeApp.close();
    }
  }, 60_000);
});
