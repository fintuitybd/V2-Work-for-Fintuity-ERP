import { createHash, randomUUID } from 'node:crypto';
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

const PRACTICE_CLIENT_PROFILE = {
  entityType: 'PRIVATE_LIMITED',
  industry: 'SERVICES_IT',
  tin: '234567890',
  bin: '234567890-0101',
  rjscNo: 'C-15001/2026',
  address: 'House 15, Road 11, Banani, Dhaka 1213',
  phone: '+8801711000015',
  email: 'client-practice@example.test',
  reportingFramework: 'IFRS_FOR_SMES_BFRS',
};

const PRACTICE_ACCOUNTS = [
  {
    key: 'bank',
    code: '1010',
    nameEn: 'Client Operating Bank',
    nameBn: 'ক্লায়েন্ট অপারেটিং ব্যাংক',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'BANK_MFS',
  },
  {
    key: 'ar',
    code: '1210',
    nameEn: 'Trade receivables',
    nameBn: 'প্রাপ্য হিসাব',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'AR',
  },
  {
    key: 'vat',
    code: '2120',
    nameEn: 'Output VAT payable',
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
    nameEn: 'Advisory fee revenue',
    nameBn: 'পরামর্শ ফি আয়',
    accountType: 'REVENUE',
    subCategory: 'OPERATING_REVENUE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
  },
  {
    key: 'expense',
    code: '5100',
    nameEn: 'Operating expense',
    nameBn: 'পরিচালন ব্যয়',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
  },
] as const;

type ClientAccounts = Record<(typeof PRACTICE_ACCOUNTS)[number]['key'], { id: string; code: string }>;

interface SeededClient {
  id: string;
  legalName: string;
  fiscalYearId: string;
  julPeriod: { id: string; code: string };
  augPeriod: { id: string; code: string };
  accounts: ClientAccounts;
  branchId: string;
  bankAccountId: string;
  partyId: string;
  itemId: string;
}

async function setupClientEntity(
  app: AppInstance,
  partnerCookies: AuthCookies,
  organisationId: string,
  legalName: string,
  codePrefix: string,
): Promise<SeededClient> {
  const companyRes = await authed(app, partnerCookies, 'POST', `/api/v1/organisations/${organisationId}/companies`, {
    legalName,
    ...PRACTICE_CLIENT_PROFILE,
  });
  expect(companyRes.statusCode, companyRes.body).toBe(201);
  const companyId = companyRes.json().company.id as string;

  const fyRes = await authed(app, partnerCookies, 'POST', `/api/v1/companies/${companyId}/fiscal-years`, {
    startDate: '2026-07-01',
    endDate: '2027-06-30',
  });
  expect(fyRes.statusCode, fyRes.body).toBe(201);
  const fiscalYearId = fyRes.json().fiscalYear.id as string;
  const periods = fyRes.json().fiscalYear.periods as Array<{ id: string; code: string; status: string }>;
  const julPeriod = periods.find((p) => p.code === '2026-07')!;
  const augPeriod = periods.find((p) => p.code === '2026-08')!;
  expect(julPeriod.status).toBe('OPEN');
  expect(augPeriod.status).toBe('OPEN');

  const accounts = {} as ClientAccounts;
  for (const account of PRACTICE_ACCOUNTS) {
    const res = await authed(app, partnerCookies, 'POST', `/api/v1/companies/${companyId}/accounts`, {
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

  const branchRes = await authed(app, partnerCookies, 'POST', `/api/v1/companies/${companyId}/branches`, {
    code: 'HQ',
    nameEn: `${codePrefix} Dhaka HQ`,
    isPrincipal: true,
  });
  expect(branchRes.statusCode, branchRes.body).toBe(201);
  const branchId = branchRes.json().branch.id as string;

  const bankRes = await authed(app, partnerCookies, 'POST', `/api/v1/companies/${companyId}/bank-accounts`, {
    name: `${codePrefix} Main Bank`,
    kind: 'BANK',
    provider: 'BRAC Bank',
    maskedNumber: '****1501',
    branch: 'Banani',
    glAccountId: accounts.bank.id,
    openingBalance: '0.00',
    isPrincipal: true,
  });
  expect(bankRes.statusCode, bankRes.body).toBe(201);
  const bankAccountId = bankRes.json().bankAccount.id as string;

  const partyRes = await authed(app, partnerCookies, 'POST', `/api/v1/companies/${companyId}/parties`, {
    code: `CUST-${codePrefix}-01`,
    nameEn: `${codePrefix} Retainer Customer Ltd`,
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

  const itemRes = await authed(app, partnerCookies, 'POST', `/api/v1/companies/${companyId}/items`, {
    sku: `SVC-${codePrefix}-01`,
    nameEn: `${codePrefix} Monthly Close Retainer`,
    unit: 'month',
    isStockItem: false,
    defaultTaxCategory: 'EXEMPT',
  });
  expect(itemRes.statusCode, itemRes.body).toBe(201);
  const itemId = itemRes.json().item.id as string;

  return {
    id: companyId,
    legalName,
    fiscalYearId,
    julPeriod: { id: julPeriod.id, code: julPeriod.code },
    augPeriod: { id: augPeriod.id, code: augPeriod.code },
    accounts,
    branchId,
    bankAccountId,
    partyId,
    itemId,
  };
}

describe.skipIf(!databaseAvailable)('Card 15 · Two-client CA practice handover, grants, and evidence proof', () => {
  let database: TestDatabase;
  let app: AppInstance;

  beforeAll(async () => {
    database = await createTestDatabase();
    await migrateUp({ pool: database.pool, nodeEnv: 'test' });
    const config = testConfig(database.url, { AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000' });
    app = await buildApp({
      config,
      pool: database.pool,
      logger: createLogger(config),
    });
  }, 60_000);

  afterAll(async () => {
    if (app) await app.close();
    if (database) await database.cleanup();
  }, 30_000);

  it('proves two-client isolation, open-draft client switch safety, per-client grant revocation, and authorized evidence reopening', async () => {
    const suffix = randomUUID().slice(0, 8);
    const organisationId = await seedOrganisation(database.pool, `Rafiq & Associates Practice Firm ${suffix}`);

    const partnerEmail = `partner.${suffix}@practice.test`;
    const preparerAEmail = `preparer.alpha.${suffix}@practice.test`;
    const preparerBEmail = `preparer.beta.${suffix}@practice.test`;
    const tempAuditorEmail = `auditor.temp.${suffix}@external.test`;

    const partnerId = await seedUser(database.pool, { email: partnerEmail, name: 'Rafiq Chowdhury FCA' });
    const preparerAId = await seedUser(database.pool, { email: preparerAEmail, name: 'Farzana Akter' });
    const preparerBId = await seedUser(database.pool, { email: preparerBEmail, name: 'Imran Hossain' });
    const tempAuditorId = await seedUser(database.pool, {
      email: tempAuditorEmail,
      name: 'Temporary External Auditor',
    });

    await seedMembership(database.pool, organisationId, partnerId, 'OWNER');
    const preparerAMembership = await seedMembership(database.pool, organisationId, preparerAId, 'ACCOUNTANT');
    const preparerBMembership = await seedMembership(database.pool, organisationId, preparerBId, 'ACCOUNTANT');
    const auditorMembership = await seedMembership(database.pool, organisationId, tempAuditorId, 'AUDITOR');

    const partnerCookies = (await login(app, partnerEmail)).cookies;

    const clientA = await setupClientEntity(
      app,
      partnerCookies,
      organisationId,
      `Alpha Services Client Ltd ${suffix}`,
      'ALPHA',
    );
    const clientB = await setupClientEntity(
      app,
      partnerCookies,
      organisationId,
      `Beta Distribution Client Ltd ${suffix}`,
      'BETA',
    );

    // Assign distinct per-client grants:
    // - preparerA -> Client A only
    // - preparerB -> Client B only
    // - tempAuditor -> Client A + Client B initially (Client A will be revoked mid-handover)
    await seedCompanyMembership(database.pool, organisationId, clientA.id, preparerAMembership);
    await seedCompanyMembership(database.pool, organisationId, clientB.id, preparerBMembership);
    await seedCompanyMembership(database.pool, organisationId, clientA.id, auditorMembership);
    await seedCompanyMembership(database.pool, organisationId, clientB.id, auditorMembership);

    const preparerACookies = (await login(app, preparerAEmail)).cookies;
    const preparerBCookies = (await login(app, preparerBEmail)).cookies;
    const auditorCookies = (await login(app, tempAuditorEmail)).cookies;

    // 1. Grant-boundary check via /auth/me and cross-client probes
    const partnerMe = await authed(app, partnerCookies, 'GET', '/api/v1/auth/me');
    const prepAMe = await authed(app, preparerACookies, 'GET', '/api/v1/auth/me');
    const prepBMe = await authed(app, preparerBCookies, 'GET', '/api/v1/auth/me');
    const auditorMe = await authed(app, auditorCookies, 'GET', '/api/v1/auth/me');

    expect((partnerMe.json().companies as Array<{ id: string }>).map((c) => c.id)).toEqual(
      expect.arrayContaining([clientA.id, clientB.id]),
    );
    expect((prepAMe.json().companies as Array<{ id: string }>).map((c) => c.id)).toEqual([clientA.id]);
    expect((prepBMe.json().companies as Array<{ id: string }>).map((c) => c.id)).toEqual([clientB.id]);
    expect((auditorMe.json().companies as Array<{ id: string }>).map((c) => c.id)).toEqual(
      expect.arrayContaining([clientA.id, clientB.id]),
    );

    // Cross-client isolation for preparers + read-only enforcement for temporary auditor
    for (const path of [
      `/api/v1/companies/${clientB.id}/journals`,
      `/api/v1/companies/${clientB.id}/sales/documents`,
      `/api/v1/companies/${clientB.id}/close-runs`,
      `/api/v1/companies/${clientB.id}/reports/issued`,
      `/api/v1/companies/${clientB.id}/audit-events`,
      `/api/v1/companies/${clientB.id}/tenant-exit/export`,
    ]) {
      const res = await authed(app, preparerACookies, 'GET', path);
      expect(res.statusCode, `preparerA must be denied ${path}`).toBe(404);
    }
    const prepBOnClientA = await authed(app, preparerBCookies, 'GET', `/api/v1/companies/${clientA.id}/close-runs`);
    expect(prepBOnClientA.statusCode).toBe(404);

    const auditorWriteAttempt = await authed(
      app,
      auditorCookies,
      'POST',
      `/api/v1/companies/${clientA.id}/close-runs`,
      { periodId: clientA.julPeriod.id },
    );
    expect(auditorWriteAttempt.statusCode).toBe(403);

    // 2. Client A preparation (Preparer A) & independent review/sign-off (Partner)
    const openA = await authed(app, preparerACookies, 'POST', `/api/v1/companies/${clientA.id}/opening-balances`, {
      batchDate: '2026-07-01',
      evidenceReference: 'OB-ALPHA-2026-07',
      evidenceNote: 'Client A synthetic opening cash and equity',
      lines: [
        { accountId: clientA.accounts.bank.id, debit: '10000.00', credit: '0', scheduleType: 'ACCOUNT', schedule: {} },
        {
          accountId: clientA.accounts.equity.id,
          debit: '0',
          credit: '10000.00',
          scheduleType: 'ACCOUNT',
          schedule: {},
        },
      ],
    });
    expect(openA.statusCode, openA.body).toBe(201);
    const batchAId = openA.json().batch.id as string;

    expect(
      (
        await authed(
          app,
          preparerACookies,
          'POST',
          `/api/v1/companies/${clientA.id}/opening-balances/${batchAId}/submit`,
        )
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await authed(
          app,
          partnerCookies,
          'POST',
          `/api/v1/companies/${clientA.id}/opening-balances/${batchAId}/approve`,
        )
      ).statusCode,
    ).toBe(200);
    const postOpenA = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${clientA.id}/opening-balances/${batchAId}/post`,
      headers: { ...authHeaders(preparerACookies), 'idempotency-key': `c15-open-a-${suffix}` },
    });
    expect(postOpenA.statusCode, postOpenA.body).toBe(200);
    const openingJournalAId = postOpenA.json().batch.journalId as string;

    // Record synthetic test-only tax-policy approval for Client A so EXEMPT invoice can post
    expect(
      (
        await authed(app, partnerCookies, 'POST', `/api/v1/companies/${clientA.id}/sales/tax-policy/approval`, {
          reviewerName: 'Synthetic Practice Fixture Reviewer (NOT FOR LIVE TAX RELIANCE)',
          reviewerQualification: 'Card 15 Automated Handover Test Fixture',
          sourceReference: 'CARD15-SYNTHETIC-ZERO-TAX-FIXTURE',
          reviewedAt: '2026-07-01',
          outputVatAccountId: clientA.accounts.vat.id,
          rulePackVersion: 'bd-2026-v1',
        })
      ).statusCode,
    ).toBe(200);

    const invA = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${clientA.id}/sales/documents`,
      headers: { ...authHeaders(preparerACookies), 'idempotency-key': `c15-inv-a-${suffix}` },
      payload: {
        docType: 'SALES_INVOICE',
        partyId: clientA.partyId,
        branchId: clientA.branchId,
        docDate: '2026-07-10',
        dueDate: '2026-08-09',
        paymentTermsDays: 30,
        narrationEn: 'Client A July advisory retainer',
        attachmentReference: 'WP-ALPHA-INV-01',
        lines: [
          {
            itemId: clientA.itemId,
            descriptionEn: 'Monthly Close Retainer',
            quantity: '1.0000',
            unit: 'month',
            unitPrice: '2000.00',
            discount: '0.00',
            taxCategory: 'EXEMPT',
            revenueAccountId: clientA.accounts.revenue.id,
            warehouseId: null,
          },
        ],
      },
    });
    expect(invA.statusCode, invA.body).toBe(201);
    const invoiceAId = invA.json().document.id as string;

    const invAPost = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${clientA.id}/sales/documents/${invoiceAId}/post`,
      headers: { ...authHeaders(preparerACookies), 'idempotency-key': `c15-inv-a-post-${suffix}` },
    });
    expect(invAPost.statusCode, invAPost.body).toBe(200);

    const rcptA = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${clientA.id}/sales/receipts`,
      headers: { ...authHeaders(preparerACookies), 'idempotency-key': `c15-rcpt-a-${suffix}` },
      payload: {
        receiptDate: '2026-07-20',
        partyId: clientA.partyId,
        branchId: clientA.branchId,
        bankAccountId: clientA.bankAccountId,
        amount: '1500.00',
        reference: 'CR-ALPHA-001',
        narrationEn: 'Client A partial receipt',
        allocations: [{ documentId: invoiceAId, amount: '1500.00' }],
      },
    });
    expect(rcptA.statusCode, rcptA.body).toBe(201);
    const receiptJournalAId = rcptA.json().receipt.journalId as string;

    // Bank reconciliation on Client A (CLOSING_BALANCE_PROVED) before close
    const stmtCsv = [
      'date,description,reference,debit,credit,balance',
      '2026-07-01,Opening cash balance,OB-ALPHA,,10000.00,10000.00',
      '2026-07-20,Collection from customer,CR-ALPHA-001,,1500.00,11500.00',
    ].join('\n');
    const stmtImport = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${clientA.id}/bank-accounts/${clientA.bankAccountId}/statements/import`,
      headers: { ...authHeaders(preparerACookies), 'idempotency-key': `c15-stmt-a-${suffix}` },
      payload: { content: stmtCsv, sourceFileName: 'alpha-jul-2026.csv', sourceMimeType: 'text/csv' },
    });
    expect(stmtImport.statusCode, stmtImport.body).toBe(201);

    const bankLinesRes = await authed(
      app,
      preparerACookies,
      'GET',
      `/api/v1/companies/${clientA.id}/bank-accounts/${clientA.bankAccountId}/bank-lines?limit=50`,
    );
    const stmtLines = bankLinesRes.json().entries as Array<{ id: string; reference: string | null }>;
    const obLine = stmtLines.find((l) => l.reference === 'OB-ALPHA')!;
    const crLine = stmtLines.find((l) => l.reference === 'CR-ALPHA-001')!;

    const openJournalA = (
      await authed(app, preparerACookies, 'GET', `/api/v1/companies/${clientA.id}/journals/${openingJournalAId}`)
    ).json().journal;
    const rcptJournalA = (
      await authed(app, preparerACookies, 'GET', `/api/v1/companies/${clientA.id}/journals/${receiptJournalAId}`)
    ).json().journal;
    const openBankLine = (openJournalA.lines as Array<{ id: string; accountCode: string }>).find(
      (l) => l.accountCode === '1010',
    )!;
    const rcptBankLine = (rcptJournalA.lines as Array<{ id: string; accountCode: string }>).find(
      (l) => l.accountCode === '1010',
    )!;

    expect(
      (
        await authed(app, preparerACookies, 'POST', `/api/v1/companies/${clientA.id}/bank-lines/${obLine.id}/match`, {
          allocations: [{ journalId: openingJournalAId, journalLineId: openBankLine.id, amount: '10000.00' }],
          reason: 'Match Client A opening balance',
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await authed(app, preparerACookies, 'POST', `/api/v1/companies/${clientA.id}/bank-lines/${crLine.id}/match`, {
          allocations: [{ journalId: receiptJournalAId, journalLineId: rcptBankLine.id, amount: '1500.00' }],
          reason: 'Match Client A customer receipt',
        })
      ).statusCode,
    ).toBe(200);

    const reconPrep = await authed(
      app,
      preparerACookies,
      'POST',
      `/api/v1/companies/${clientA.id}/bank-reconciliations/prepare`,
      { bankAccountId: clientA.bankAccountId, periodId: clientA.julPeriod.id },
    );
    expect(reconPrep.statusCode, reconPrep.body).toBe(200);
    expect(reconPrep.json().reconciliation.proof.assuranceLevel).toBe('CLOSING_BALANCE_PROVED');
    const reconId = reconPrep.json().reconciliation.id as string;

    expect(
      (
        await authed(
          app,
          partnerCookies,
          'POST',
          `/api/v1/companies/${clientA.id}/bank-reconciliations/${reconId}/review`,
          { note: 'Partner verified Client A July closing balance BDT 11,500.00.' },
        )
      ).statusCode,
    ).toBe(200);

    // Create & submit Client A close run -> self-approval blocked -> Partner approves & locks
    const closeCreate = await authed(app, preparerACookies, 'POST', `/api/v1/companies/${clientA.id}/close-runs`, {
      periodId: clientA.julPeriod.id,
    });
    expect(closeCreate.statusCode, closeCreate.body).toBe(201);
    const closeRunAId = closeCreate.json().closeRun.id as string;

    expect(
      (
        await authed(
          app,
          preparerACookies,
          'POST',
          `/api/v1/companies/${clientA.id}/close-runs/${closeRunAId}/submit`,
          {
            evidenceReference: 'WP-ALPHA-2026-07',
            evidenceNote: 'Prepared by Preparer A; bank and AR controls reconciled.',
          },
        )
      ).statusCode,
    ).toBe(200);

    const selfApprove = await authed(
      app,
      preparerACookies,
      'POST',
      `/api/v1/companies/${clientA.id}/close-runs/${closeRunAId}/decide`,
      { decision: 'APPROVE', reason: 'Attempted self-approval' },
    );
    expect(selfApprove.statusCode).toBe(403);

    const partnerApprove = await authed(
      app,
      partnerCookies,
      'POST',
      `/api/v1/companies/${clientA.id}/close-runs/${closeRunAId}/decide`,
      { decision: 'APPROVE', reason: 'Partner reviewed WP-ALPHA-2026-07 and signed off July close.' },
    );
    expect(partnerApprove.statusCode, partnerApprove.body).toBe(200);
    const approvedRunA = partnerApprove.json().closeRun;
    expect(approvedRunA.status).toBe('APPROVED');
    expect(approvedRunA.periodStatus).toBe('LOCKED');
    expect(approvedRunA.companyId).toBe(clientA.id);
    expect(approvedRunA.preparedBy).toBe(preparerAId);
    expect(approvedRunA.decidedBy).toBe(partnerId);
    expect(approvedRunA.periodCode).toBe('2026-07');
    expect(approvedRunA.snapshotHash).toBeTruthy();

    // 3. Client B independent books (BDT 25,000.00 = 2,500,000 poisha opening)
    const openB = await authed(app, preparerBCookies, 'POST', `/api/v1/companies/${clientB.id}/opening-balances`, {
      batchDate: '2026-07-01',
      evidenceReference: 'OB-BETA-2026-07',
      evidenceNote: 'Client B synthetic opening cash and equity',
      lines: [
        { accountId: clientB.accounts.bank.id, debit: '25000.00', credit: '0', scheduleType: 'ACCOUNT', schedule: {} },
        {
          accountId: clientB.accounts.equity.id,
          debit: '0',
          credit: '25000.00',
          scheduleType: 'ACCOUNT',
          schedule: {},
        },
      ],
    });
    expect(openB.statusCode, openB.body).toBe(201);
    const batchBId = openB.json().batch.id as string;
    expect(
      (
        await authed(
          app,
          preparerBCookies,
          'POST',
          `/api/v1/companies/${clientB.id}/opening-balances/${batchBId}/submit`,
        )
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await authed(
          app,
          partnerCookies,
          'POST',
          `/api/v1/companies/${clientB.id}/opening-balances/${batchBId}/approve`,
        )
      ).statusCode,
    ).toBe(200);
    const postOpenB = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${clientB.id}/opening-balances/${batchBId}/post`,
      headers: { ...authHeaders(preparerBCookies), 'idempotency-key': `c15-open-b-${suffix}` },
    });
    expect(postOpenB.statusCode, postOpenB.body).toBe(200);

    // 4. Versioned evidence export before revocation (Close Pack CSV, Trial Balance CSV, 9-Tab Audit Pack)
    const closePackRes = await authed(
      app,
      partnerCookies,
      'GET',
      `/api/v1/companies/${clientA.id}/close-runs/${closeRunAId}/pack.csv`,
    );
    expect(closePackRes.statusCode, closePackRes.body).toBe(200);
    expect(closePackRes.body).toContain(clientA.id);
    expect(closePackRes.body).toContain(clientA.legalName);
    expect(closePackRes.body).toContain(closeRunAId);
    expect(closePackRes.body).toContain('2026-07');
    expect(closePackRes.body).toContain('Farzana Akter');
    expect(closePackRes.body).toContain('Rafiq Chowdhury FCA');
    expect(closePackRes.body).toContain(partnerId);
    expect(closePackRes.body).toContain(approvedRunA.snapshotHash);

    const tbCsvRes = await authed(
      app,
      partnerCookies,
      'GET',
      `/api/v1/companies/${clientA.id}/reports/export/TRIAL_BALANCE?periodId=${clientA.julPeriod.id}`,
    );
    expect(tbCsvRes.statusCode, tbCsvRes.body).toBe(200);
    const csvVersionId = String(tbCsvRes.headers['x-report-version-id']);
    const csvArtifactSha256 = String(tbCsvRes.headers['x-report-artifact-sha256']);
    expect(tbCsvRes.headers['x-report-version-number']).toBe('1');
    expect(createHash('sha256').update(tbCsvRes.rawPayload).digest('hex')).toBe(csvArtifactSha256);

    const auditPackRes = await authed(
      app,
      partnerCookies,
      'GET',
      `/api/v1/companies/${clientA.id}/reports/audit-pack/${clientA.fiscalYearId}`,
    );
    expect(auditPackRes.statusCode, auditPackRes.body).toBe(200);
    const packVersionId = String(auditPackRes.headers['x-report-version-id']);
    const packSnapshotSha256 = String(auditPackRes.headers['x-report-snapshot-sha256']);
    const packArtifactSha256 = String(auditPackRes.headers['x-report-artifact-sha256']);
    expect(auditPackRes.headers['x-report-version-number']).toBe('1');
    expect(createHash('sha256').update(auditPackRes.rawPayload).digest('hex')).toBe(packArtifactSha256);

    // Temporary external auditor inspects authorized Client A evidence prior to revocation
    const auditorPackCsv = await authed(
      app,
      auditorCookies,
      'GET',
      `/api/v1/companies/${clientA.id}/close-runs/${closeRunAId}/pack.csv`,
    );
    expect(auditorPackCsv.statusCode).toBe(200);
    const auditorIssuedDownload = await authed(
      app,
      auditorCookies,
      'GET',
      `/api/v1/companies/${clientA.id}/reports/issued/${csvVersionId}/download`,
    );
    expect(auditorIssuedDownload.statusCode).toBe(200);
    expect(createHash('sha256').update(auditorIssuedDownload.rawPayload).digest('hex')).toBe(csvArtifactSha256);

    const auditorClientAAudit = await authed(
      app,
      auditorCookies,
      'GET',
      `/api/v1/companies/${clientA.id}/audit-events?limit=200`,
    );
    expect(auditorClientAAudit.statusCode).toBe(200);
    expect(auditorClientAAudit.body).not.toContain(clientB.id);
    expect(auditorClientAAudit.body).not.toContain(clientB.legalName);

    // 5. Switch from Client A to Client B with open drafts (zero cross-client posting)
    // Locked July rejects posting on Client A with 409 PERIOD_NOT_OPEN
    const lockedDraft = await authed(app, partnerCookies, 'POST', `/api/v1/companies/${clientA.id}/journals`, {
      date: '2026-07-28',
      narration: 'Should fail to post on locked July period',
      lines: [
        { accountId: clientA.accounts.expense.id, debit: '100.00', credit: '0.00' },
        { accountId: clientA.accounts.bank.id, debit: '0.00', credit: '100.00' },
      ],
    });
    expect(lockedDraft.statusCode, lockedDraft.body).toBe(201);
    const lockedPostAttempt = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${clientA.id}/journals/${lockedDraft.json().journal.id}/post`,
      headers: { ...authHeaders(partnerCookies), 'idempotency-key': `c15-locked-jul-${suffix}` },
    });
    expect(lockedPostAttempt.statusCode).toBe(409);
    expect(lockedPostAttempt.json().code).toBe('PERIOD_NOT_OPEN');

    // Open August DRAFT manual journal & DRAFT sales invoice on Client A
    const draftJournalARes = await authed(app, partnerCookies, 'POST', `/api/v1/companies/${clientA.id}/journals`, {
      date: '2026-08-05',
      narration: 'Client A open August adjustment draft',
      lines: [
        { accountId: clientA.accounts.expense.id, debit: '500.00', credit: '0.00' },
        { accountId: clientA.accounts.bank.id, debit: '0.00', credit: '500.00' },
      ],
    });
    expect(draftJournalARes.statusCode, draftJournalARes.body).toBe(201);
    const draftJournalAId = draftJournalARes.json().journal.id as string;

    const draftInvARes = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${clientA.id}/sales/documents`,
      headers: { ...authHeaders(partnerCookies), 'idempotency-key': `c15-draft-inv-a-${suffix}` },
      payload: {
        docType: 'SALES_INVOICE',
        partyId: clientA.partyId,
        branchId: clientA.branchId,
        docDate: '2026-08-05',
        dueDate: '2026-09-04',
        paymentTermsDays: 30,
        narrationEn: 'Client A open August draft invoice',
        lines: [
          {
            itemId: clientA.itemId,
            descriptionEn: 'August Advisory Retainer',
            quantity: '1.0000',
            unit: 'month',
            unitPrice: '3000.00',
            discount: '0.00',
            taxCategory: 'EXEMPT',
            revenueAccountId: clientA.accounts.revenue.id,
            warehouseId: null,
          },
        ],
      },
    });
    expect(draftInvARes.statusCode, draftInvARes.body).toBe(201);
    const draftInvoiceAId = draftInvARes.json().document.id as string;

    // Switch partner's active session company to Client B while drafts remain open on Client A
    const switchToB = await authed(app, partnerCookies, 'POST', '/api/v1/auth/active-company', {
      companyId: clientB.id,
    });
    expect(switchToB.statusCode, switchToB.body).toBe(200);
    expect(switchToB.json().companyId).toBe(clientB.id);

    // Cross-client draft updates, postings, approvals, and evidence lookups against Client B MUST fail
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: `/api/v1/companies/${clientB.id}/journals/${draftJournalAId}`,
          headers: authHeaders(partnerCookies),
          payload: {
            date: '2026-08-05',
            narration: 'Cross-client draft edit attempt',
            lines: [
              { accountId: clientB.accounts.expense.id, debit: '500.00', credit: '0.00' },
              { accountId: clientB.accounts.bank.id, debit: '0.00', credit: '500.00' },
            ],
          },
        })
      ).statusCode,
    ).toBe(404);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/companies/${clientB.id}/journals/${draftJournalAId}/post`,
          headers: { ...authHeaders(partnerCookies), 'idempotency-key': `c15-xpost-j-${suffix}` },
        })
      ).statusCode,
    ).toBe(404);

    const crossAccountJournal = await authed(app, partnerCookies, 'POST', `/api/v1/companies/${clientB.id}/journals`, {
      date: '2026-08-05',
      narration: 'Wrong-client account UUIDs submitted under Client B',
      lines: [
        { accountId: clientA.accounts.expense.id, debit: '500.00', credit: '0.00' },
        { accountId: clientA.accounts.bank.id, debit: '0.00', credit: '500.00' },
      ],
    });
    expect([400, 404, 422]).toContain(crossAccountJournal.statusCode);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/companies/${clientB.id}/sales/documents/${draftInvoiceAId}/post`,
          headers: { ...authHeaders(partnerCookies), 'idempotency-key': `c15-xpost-inv-${suffix}` },
        })
      ).statusCode,
    ).toBe(404);

    expect(
      (
        await authed(app, partnerCookies, 'POST', `/api/v1/companies/${clientB.id}/close-runs/${closeRunAId}/decide`, {
          decision: 'APPROVE',
          reason: 'Cross-client close decision attempt',
        })
      ).statusCode,
    ).toBe(404);

    expect(
      (await authed(app, partnerCookies, 'GET', `/api/v1/companies/${clientB.id}/reports/issued/${packVersionId}`))
        .statusCode,
    ).toBe(404);

    // Verify Client A drafts are still untouched in DRAFT and Client B trial balance is untouched at BDT 25,000
    const draftJournalACheck = await authed(
      app,
      partnerCookies,
      'GET',
      `/api/v1/companies/${clientA.id}/journals/${draftJournalAId}`,
    );
    expect(draftJournalACheck.statusCode).toBe(200);
    expect(draftJournalACheck.json().journal.status).toBe('DRAFT');

    const draftInvACheck = await authed(
      app,
      partnerCookies,
      'GET',
      `/api/v1/companies/${clientA.id}/sales/documents/${draftInvoiceAId}`,
    );
    expect(draftInvACheck.statusCode).toBe(200);
    expect(draftInvACheck.json().document.status).toBe('DRAFT');

    const clientBTb = await authed(
      app,
      partnerCookies,
      'GET',
      `/api/v1/companies/${clientB.id}/reports/trial-balance?from=2026-07-01&to=2026-08-31`,
    );
    expect(clientBTb.statusCode, clientBTb.body).toBe(200);
    expect(clientBTb.json().report.trialBalance.totals.closingDebitPoisha).toBe('2500000');
    expect(clientBTb.json().report.trialBalance.totals.closingCreditPoisha).toBe('2500000');

    // 6. Revoke Temporary Auditor's Client A assignment -> zero stale Client A access, Client B survives
    expect(
      (
        await authed(app, auditorCookies, 'POST', '/api/v1/auth/active-company', {
          companyId: clientA.id,
        })
      ).statusCode,
    ).toBe(200);

    const revokeClientA = await authed(
      app,
      partnerCookies,
      'DELETE',
      `/api/v1/organisations/${organisationId}/members/${tempAuditorId}/companies/${clientA.id}`,
    );
    expect(revokeClientA.statusCode, revokeClientA.body).toBe(200);
    expect(revokeClientA.json().remainingActiveGrants).toBe(1);
    expect(revokeClientA.json().sessionsRevoked).toBe(0);

    // Immediately after revocation: /auth/me drops Client A and clears stale activeCompanyId
    const auditorMeAfter = await authed(app, auditorCookies, 'GET', '/api/v1/auth/me');
    expect(auditorMeAfter.statusCode).toBe(200);
    expect((auditorMeAfter.json().companies as Array<{ id: string }>).map((c) => c.id)).toEqual([clientB.id]);
    expect(auditorMeAfter.json().activeCompanyId).toBe(clientB.id);

    // Every Client A route (including direct issued-version download & tenant exit) returns 404
    for (const path of [
      `/api/v1/companies/${clientA.id}/close-runs/${closeRunAId}`,
      `/api/v1/companies/${clientA.id}/close-runs/${closeRunAId}/pack.csv`,
      `/api/v1/companies/${clientA.id}/reports/issued`,
      `/api/v1/companies/${clientA.id}/reports/issued/${csvVersionId}`,
      `/api/v1/companies/${clientA.id}/reports/issued/${csvVersionId}/download`,
      `/api/v1/companies/${clientA.id}/reports/issued/${packVersionId}/download`,
      `/api/v1/companies/${clientA.id}/reports/audit-pack/${clientA.fiscalYearId}`,
      `/api/v1/companies/${clientA.id}/reports/trial-balance?periodId=${clientA.julPeriod.id}`,
      `/api/v1/companies/${clientA.id}/audit-events`,
      `/api/v1/companies/${clientA.id}/audit-events/export.csv`,
      `/api/v1/companies/${clientA.id}/tenant-exit/export`,
    ]) {
      const denied = await authed(app, auditorCookies, 'GET', path);
      expect(denied.statusCode, `revoked auditor must not access ${path}`).toBe(404);
    }
    expect(
      (
        await authed(app, auditorCookies, 'POST', '/api/v1/auth/active-company', {
          companyId: clientA.id,
        })
      ).statusCode,
    ).toBe(404);

    // Client B read-only access survives intact while Client A is revoked
    const auditorClientBTb = await authed(
      app,
      auditorCookies,
      'GET',
      `/api/v1/companies/${clientB.id}/reports/trial-balance?periodId=${clientB.julPeriod.id}`,
    );
    expect(auditorClientBTb.statusCode).toBe(200);
    expect(auditorClientBTb.json().report.trialBalance.totals.closingDebitPoisha).toBe('2500000');
    expect(
      (
        await authed(app, auditorCookies, 'POST', `/api/v1/companies/${clientB.id}/close-runs`, {
          periodId: clientB.julPeriod.id,
        })
      ).statusCode,
    ).toBe(403);

    // Revoking the temporary auditor's FINAL grant (Client B) terminates their live session cleanly
    const revokeClientB = await authed(
      app,
      partnerCookies,
      'DELETE',
      `/api/v1/organisations/${organisationId}/members/${tempAuditorId}/companies/${clientB.id}`,
    );
    expect(revokeClientB.statusCode, revokeClientB.body).toBe(200);
    expect(revokeClientB.json().remainingActiveGrants).toBe(0);
    expect(revokeClientB.json().sessionsRevoked).toBeGreaterThanOrEqual(1);

    expect((await authed(app, auditorCookies, 'GET', '/api/v1/auth/me')).statusCode).toBe(401);
    expect(
      (
        await authed(
          app,
          auditorCookies,
          'GET',
          `/api/v1/companies/${clientB.id}/reports/trial-balance?periodId=${clientB.julPeriod.id}`,
        )
      ).statusCode,
    ).toBe(401);

    // 7. Reopen authorized evidence after revocation (Partner & Preparer A)
    for (const viewerCookies of [partnerCookies, preparerACookies]) {
      const runReopen = await authed(
        app,
        viewerCookies,
        'GET',
        `/api/v1/companies/${clientA.id}/close-runs/${closeRunAId}`,
      );
      expect(runReopen.statusCode).toBe(200);
      const run = runReopen.json().closeRun;
      expect(run.companyId).toBe(clientA.id);
      expect(run.preparedBy).toBe(preparerAId);
      expect(run.decidedBy).toBe(partnerId);
      expect(run.periodCode).toBe('2026-07');
      expect(run.status).toBe('APPROVED');
      expect(run.snapshotHash).toBe(approvedRunA.snapshotHash);

      const csvReopen = await authed(
        app,
        viewerCookies,
        'GET',
        `/api/v1/companies/${clientA.id}/reports/issued/${csvVersionId}/download`,
      );
      expect(csvReopen.statusCode).toBe(200);
      expect(createHash('sha256').update(csvReopen.rawPayload).digest('hex')).toBe(csvArtifactSha256);

      const packMeta = await authed(
        app,
        viewerCookies,
        'GET',
        `/api/v1/companies/${clientA.id}/reports/issued/${packVersionId}`,
      );
      expect(packMeta.statusCode).toBe(200);
      expect(packMeta.json().version.versionNumber).toBe(1);
      expect(packMeta.json().version.issuer.userId).toBe(partnerId);
      expect(packMeta.json().version.scope.fiscalYearId).toBe(clientA.fiscalYearId);
      expect(packMeta.json().version.snapshotSha256).toBe(packSnapshotSha256);

      const packDownload = await authed(
        app,
        viewerCookies,
        'GET',
        `/api/v1/companies/${clientA.id}/reports/issued/${packVersionId}/download`,
      );
      expect(packDownload.statusCode).toBe(200);
      expect(packDownload.headers['x-report-snapshot-sha256']).toBe(packSnapshotSha256);
      expect(packDownload.headers['x-report-original-artifact-sha256']).toBe(packArtifactSha256);
    }

    // Immutable Client A audit log retains historical temporary-auditor activity and revocation event, zero Client B rows
    const finalAuditA = await authed(
      app,
      partnerCookies,
      'GET',
      `/api/v1/companies/${clientA.id}/audit-events?limit=200`,
    );
    expect(finalAuditA.statusCode).toBe(200);
    const entriesA = finalAuditA.json().entries as Array<{ action: string; actorUserId: string | null }>;
    expect(entriesA.some((e) => e.action === 'close.pack_exported' && e.actorUserId === tempAuditorId)).toBe(true);
    expect(entriesA.some((e) => e.action === 'company_membership.revoked' && e.actorUserId === partnerId)).toBe(true);
    expect(entriesA.some((e) => e.action === 'close.run_approved' && e.actorUserId === partnerId)).toBe(true);
    expect(finalAuditA.body).not.toContain(clientB.id);
    expect(finalAuditA.body).not.toContain(clientB.legalName);
  }, 45_000);
});
