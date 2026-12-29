import * as webhookService from '../../src/platform/webhookService.ts';
import { randomUUID, createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
import { getWebhookSecret, processMfsWebhook } from '../../src/banking/mfsWebhookService.ts';

const databaseAvailable = Boolean(testDatabaseUrl());

const COMPANY_PROFILE = {
  entityType: 'PRIVATE_LIMITED',
  industry: 'TRADING_DISTRIBUTION',
  tin: '123456789012',
  bin: '123456789-0101',
  rjscNo: 'C-998877/2026',
  address: 'Gulshan 2, Dhaka 1212',
  phone: '+8801711000000',
  email: 'mfs-finance@example.test',
  reportingFramework: 'IFRS_FOR_SMES_BFRS',
};

const TEST_WEBHOOK_SECRETS = {
  BKASH_WEBHOOK_SECRET: 'test-bkash-webhook-secret',
  NAGAD_WEBHOOK_SECRET: 'test-nagad-webhook-secret',
  SSLCOMMERZ_WEBHOOK_SECRET: 'test-sslcommerz-webhook-secret',
  AAMARPAY_WEBHOOK_SECRET: 'test-aamarpay-webhook-secret',
} as const;

const ACCOUNTS = [
  {
    key: 'mfsWallet',
    code: '1112',
    nameEn: 'bKash Merchant MFS Account',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    controlSubledger: 'BANK_MFS',
  },
  {
    key: 'nagadWallet',
    code: '1113',
    nameEn: 'Nagad Merchant MFS Account',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    controlSubledger: 'BANK_MFS',
  },
  {
    key: 'ar',
    code: '1120',
    nameEn: 'Trade Accounts Receivable',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    controlSubledger: 'AR',
  },
  {
    key: 'mdrFee',
    code: '5190',
    nameEn: 'MFS & Payment Gateway MDR Charges',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    controlSubledger: 'NONE',
  },
  {
    key: 'revenue',
    code: '4100',
    nameEn: 'Sales Revenue',
    accountType: 'REVENUE',
    subCategory: 'OPERATING_REVENUE',
    controlSubledger: 'NONE',
  },
  {
    key: 'vat',
    code: '2120',
    nameEn: 'Output VAT Payable',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    controlSubledger: 'NONE',
  },
] as const;

interface Fixture {
  organisationId: string;
  companyId: string;
  ownerCookies: AuthCookies;
  accountantCookies: AuthCookies;
  partyId: string;
  branchId: string;
  accounts: Record<string, { id: string; code: string }>;
  mfsBankAccountId: string;
}

describe.skipIf(!databaseAvailable)('Phase 22: MFS Webhooks & PGW Settlement Reconciliation', () => {
  let database: TestDatabase;
  let app: AppInstance;
  let fixture: Fixture;
  const previousSecrets: Partial<Record<keyof typeof TEST_WEBHOOK_SECRETS, string | undefined>> = {};

  beforeAll(async () => {
    for (const [key, value] of Object.entries(TEST_WEBHOOK_SECRETS) as Array<
      [keyof typeof TEST_WEBHOOK_SECRETS, string]
    >) {
      previousSecrets[key] = process.env[key];
      process.env[key] = value;
    }
    database = await createTestDatabase();
    await migrateUp({ pool: database.pool, nodeEnv: 'test' });
    const config = testConfig(database.url, { AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000' });
    app = await buildApp({ config, pool: database.pool, logger: createLogger(config) });
    fixture = await createFixture();
  });

  afterAll(async () => {
    await app?.close();
    await database?.cleanup();
    for (const key of Object.keys(TEST_WEBHOOK_SECRETS) as Array<keyof typeof TEST_WEBHOOK_SECRETS>) {
      const prev = previousSecrets[key];
      if (prev === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev;
      }
    }
  });

  function signPayload(payload: string | object, secret: string): string {
    const raw = typeof payload === 'string' ? payload : JSON.stringify(payload);
    return createHmac('sha256', secret).update(raw).digest('hex');
  }

  async function createFixture(): Promise<Fixture> {
    const suffix = `MFS-${randomUUID().slice(0, 6)}`;
    const organisationId = await seedOrganisation(database.pool, `Org ${suffix}`);
    const ownerEmail = `owner-${suffix}@example.test`;
    const accountantEmail = `acc-${suffix}@example.test`;

    const ownerId = await seedUser(database.pool, { email: ownerEmail, name: `Owner ${suffix}` });
    const accountantId = await seedUser(database.pool, { email: accountantEmail, name: `Accountant ${suffix}` });

    await seedMembership(database.pool, organisationId, ownerId, 'OWNER');
    const accountantMembership = await seedMembership(database.pool, organisationId, accountantId, 'ACCOUNTANT');

    const ownerCookies = (await login(app, ownerEmail)).cookies;
    const accountantCookies = (await login(app, accountantEmail)).cookies;

    const companyRes = await authed(app, ownerCookies, 'POST', `/api/v1/organisations/${organisationId}/companies`, {
      legalName: `Company ${suffix}`,
      ...COMPANY_PROFILE,
    });
    expect(companyRes.statusCode, companyRes.body).toBe(201);
    const companyId = companyRes.json().company.id as string;

    await seedCompanyMembership(database.pool, organisationId, companyId, accountantMembership);

    const fiscalRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/fiscal-years`, {
      startDate: '2026-01-01',
      endDate: '2026-12-31',
    });
    expect(fiscalRes.statusCode, fiscalRes.body).toBe(201);

    const accounts: Record<string, { id: string; code: string }> = {};
    for (const acc of ACCOUNTS) {
      const res = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/accounts`, {
        code: acc.code,
        nameEn: acc.nameEn,
        accountType: acc.accountType,
        subCategory: acc.subCategory,
        ifrsCategory: 'OPERATING',
        controlSubledger: acc.controlSubledger,
        isActive: true,
      });
      expect(res.statusCode, res.body).toBe(201);
      accounts[acc.key] = { id: res.json().account.id, code: res.json().account.code };
    }

    const branchRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/branches`, {
      code: 'MAIN',
      nameEn: 'Main Branch',
      isPrincipal: true,
    });
    expect(branchRes.statusCode, branchRes.body).toBe(201);
    const branchId = branchRes.json().branch.id as string;

    const partyRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/parties`, {
      code: `CUST-${suffix}`,
      nameEn: `Customer ${suffix}`,
      type: 'CUSTOMER',
      creditDays: 30,
      creditLimit: '1000000.00',
    });
    expect(partyRes.statusCode, partyRes.body).toBe(201);
    const partyId = partyRes.json().party.id as string;

    const mfsBankRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/bank-accounts`, {
      name: 'bKash Merchant Wallet',
      kind: 'MFS',
      provider: 'BKASH',
      maskedNumber: '•••• 1234',
      glAccountId: accounts.mfsWallet!.id,
      openingBalance: '0.00',
      isPrincipal: false,
    });
    expect(mfsBankRes.statusCode, mfsBankRes.body).toBe(201);
    const mfsBankAccountId = mfsBankRes.json().bankAccount.id as string;

    const taxApproval = await authed(
      app,
      ownerCookies,
      'POST',
      `/api/v1/companies/${companyId}/sales/tax-policy/approval`,
      {
        reviewerName: 'External Tax Counsel',
        reviewerQualification: 'FCA, Bangladesh tax practice',
        sourceReference: 'Engagement letter TAX-2026-07 and reviewed pack bd-2026-v1',
        reviewedAt: '2026-11-02',
        outputVatAccountId: accounts.vat!.id,
        rulePackVersion: 'bd-2026-v1',
      },
    );
    expect(taxApproval.statusCode, taxApproval.body).toBe(200);

    return {
      organisationId,
      companyId,
      ownerCookies,
      accountantCookies,
      partyId,
      branchId,
      accounts,
      mfsBankAccountId,
    };
  }

  async function createPostedInvoice(grossAmount: string, partyId: string = fixture.partyId): Promise<string> {
    const draftRes = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/sales/documents`,
      headers: {
        ...authHeaders(fixture.accountantCookies),
        'idempotency-key': randomUUID(),
      },
      payload: {
        docType: 'SALES_INVOICE',
        partyId,
        branchId: fixture.branchId,
        docDate: '2026-11-01',
        paymentTermsDays: 30,
        currency: 'BDT',
        narrationEn: 'Invoice for MFS settlement testing',
        lines: [
          {
            lineNo: 1,
            descriptionEn: 'IT Consulting Services',
            quantity: '1',
            unit: 'job',
            unitPrice: grossAmount,
            discount: '0.00',
            taxCategory: 'EXEMPT',
            revenueAccountId: fixture.accounts.revenue!.id,
          },
        ],
      },
    });
    expect(draftRes.statusCode, draftRes.body).toBe(201);
    const invoiceId = draftRes.json().document.id as string;

    let postRes = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/sales/documents/${invoiceId}/post`,
      headers: {
        ...authHeaders(fixture.accountantCookies),
        'idempotency-key': randomUUID(),
      },
    });

    if (postRes.statusCode === 409 && postRes.json().code === 'SALES_DOCUMENT_APPROVAL_REQUIRED') {
      const approveRes = await authed(
        app,
        fixture.ownerCookies,
        'POST',
        `/api/v1/companies/${fixture.companyId}/sales/documents/${invoiceId}/approve`,
        { reason: 'Approved invoice for MFS webhook settlement test' },
      );
      expect(approveRes.statusCode, approveRes.body).toBe(200);

      postRes = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${fixture.companyId}/sales/documents/${invoiceId}/post`,
        headers: {
          ...authHeaders(fixture.accountantCookies),
          'idempotency-key': randomUUID(),
        },
      });
    }

    expect(postRes.statusCode, postRes.body).toBe(200);
    return invoiceId;
  }

  it('rejects webhooks with missing or invalid HMAC-SHA256 signatures with 401 INVALID_WEBHOOK_SIGNATURE', async () => {
    const _secret = getWebhookSecret('BKASH');
    const payload = {
      externalTrxId: `TRX-${randomUUID().slice(0, 8)}`,
      amount: '1500.00',
      mdrFeeBps: 150,
    };

    // 1. Missing signature
    const missingRes = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/bkash`,
      payload,
    });
    expect(missingRes.statusCode).toBe(401);
    expect(missingRes.json().code).toBe('INVALID_WEBHOOK_SIGNATURE');

    // 2. Invalid signature
    const invalidRes = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/bkash`,
      headers: {
        'x-bkash-signature': '0000000000000000000000000000000000000000000000000000000000000000',
      },
      payload,
    });
    expect(invalidRes.statusCode).toBe(401);
    expect(invalidRes.json().code).toBe('INVALID_WEBHOOK_SIGNATURE');

    // 3. Nagad signature mismatch
    const nagadPayload = {
      paymentRefId: `NAGAD-${randomUUID().slice(0, 8)}`,
      amount: '2000.00',
      mdrFeeBps: 150,
    };
    const nagadBadRes = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/nagad`,
      headers: {
        'x-nagad-signature': 'invalid_nagad_sig',
      },
      payload: nagadPayload,
    });
    expect(nagadBadRes.statusCode).toBe(401);
    expect(nagadBadRes.json().code).toBe('INVALID_WEBHOOK_SIGNATURE');
  });

  it('processes valid bKash webhook with exact MDR fee split (150 bps) and 3-line GL posting', async () => {
    const invoiceId = await createPostedInvoice('10000.00'); // 10,000.00 BDT = 1,000,000 poisha
    const secret = getWebhookSecret('BKASH');
    const trxId = `BKASH-${randomUUID().slice(0, 8)}`;
    const payload = {
      externalTrxId: trxId,
      invoiceId,
      amount: '10000.00',
      mdrFeeBps: 150, // 1.50%
      valueDate: '2026-11-02',
    };
    const signature = signPayload(payload, secret);

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/bkash`,
      headers: {
        'x-bkash-signature': signature,
      },
      payload,
    });

    expect(res.statusCode, res.body).toBe(201);
    const body = res.json();
    expect(body.success).toBe(true);
    expect(body.replayed).toBe(false);

    // Verify mathematical invariant:
    // gross: 1000000n poisha (10,000.00 BDT)
    // mdr: (1000000n * 150n) / 10000n = 15000n poisha (150.00 BDT)
    // net: 1000000n - 15000n = 985000n poisha (9,850.00 BDT)
    expect(body.event.grossAmountPoisha).toBe('1000000');
    expect(body.event.grossAmountBdt).toBe('10000.00');
    expect(body.event.mdrFeePoisha).toBe('15000');
    expect(body.event.mdrFeeBdt).toBe('150.00');
    expect(body.event.netSettledPoisha).toBe('985000');
    expect(body.event.netSettledBdt).toBe('9850.00');
    expect(body.event.signatureVerified).toBe(true);
    expect(body.journalId).toBeDefined();

    // Verify balanced 3-line GL journal in the database
    const journalRes = await database.pool.query<{
      account_code: string;
      debit_poisha: string;
      credit_poisha: string;
    }>(
      `SELECT a.code AS account_code, jl.debit_poisha::text, jl.credit_poisha::text
         FROM journal_lines jl
         JOIN accounts a ON a.id = jl.account_id
        WHERE jl.company_id = $1 AND jl.journal_id = $2
        ORDER BY jl.line_no`,
      [fixture.companyId, body.journalId],
    );

    expect(journalRes.rows).toHaveLength(3);
    const lines = journalRes.rows;

    // Line 1: DR 1112 (bKash MFS Wallet) 985,000 poisha
    expect(lines[0]!.account_code).toBe('1112');
    expect(lines[0]!.debit_poisha).toBe('985000');
    expect(lines[0]!.credit_poisha).toBe('0');

    // Line 2: DR 5190 (MFS MDR Charges) 15,000 poisha
    expect(lines[1]!.account_code).toBe('5190');
    expect(lines[1]!.debit_poisha).toBe('15000');
    expect(lines[1]!.credit_poisha).toBe('0');

    // Line 3: CR 1120 (Trade Accounts Receivable) 1,000,000 poisha
    expect(lines[2]!.account_code).toBe('1120');
    expect(lines[2]!.debit_poisha).toBe('0');
    expect(lines[2]!.credit_poisha).toBe('1000000');

    // Verify open AR balance on the settled invoice is 0
    const openRes = await database.pool.query<{ outstanding_poisha: string }>(
      `SELECT outstanding_poisha::text FROM sales_ar_open_items WHERE company_id = $1 AND document_id = $2`,
      [fixture.companyId, invoiceId],
    );
    expect(openRes.rows[0]?.outstanding_poisha).toBe('0');

    // Verify auto-created matched bank statement line
    const bankLineRes = await database.pool.query<{
      debit_poisha: string;
      credit_poisha: string;
      status: string;
      matched_journal_id: string;
      match_score: number;
    }>(
      `SELECT debit_poisha::text, credit_poisha::text, status, matched_journal_id, match_score
         FROM bank_statement_lines
        WHERE company_id = $1 AND matched_journal_id = $2`,
      [fixture.companyId, body.journalId],
    );
    expect(bankLineRes.rows).toHaveLength(1);
    expect(bankLineRes.rows[0]!.debit_poisha).toBe('985000');
    expect(bankLineRes.rows[0]!.credit_poisha).toBe('0');
    expect(bankLineRes.rows[0]!.status).toBe('MATCHED');
    expect(bankLineRes.rows[0]!.match_score).toBe(100);
  });

  it('enforces idempotency on duplicate webhook events without double-posting', async ({ onTestFinished }) => {
    const publish = vi.spyOn(webhookService, 'publishEvent');
    onTestFinished(() => {
      publish.mockRestore();
    });
    const invoiceId = await createPostedInvoice('5000.00');
    const secret = getWebhookSecret('BKASH');
    const trxId = `IDEM-${randomUUID().slice(0, 8)}`;
    const payload = {
      externalTrxId: trxId,
      invoiceId,
      amount: '5000.00',
      mdrFeeBps: 185, // 1.85%
    };
    const signature = signPayload(payload, secret);

    // First attempt: 201 Created
    const firstRes = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/bkash`,
      headers: { 'x-bkash-signature': signature },
      payload,
    });
    expect(firstRes.statusCode).toBe(201);
    expect(firstRes.json().replayed).toBe(false);
    const journalId = firstRes.json().journalId;

    // Second duplicate attempt: 200 OK with replayed: true
    const secondRes = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/bkash`,
      headers: { 'x-bkash-signature': signature },
      payload,
    });
    expect(secondRes.statusCode).toBe(200);
    expect(secondRes.json().replayed).toBe(true);
    expect(secondRes.json().journalId).toBe(journalId);

    expect(
      publish.mock.calls.filter(([, company, type]) => company === fixture.companyId && type === 'payment.received'),
    ).toHaveLength(1);
    // Verify only ONE event row exists
    const eventCount = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM mfs_webhook_events WHERE company_id = $1 AND external_trx_id = $2`,
      [fixture.companyId, trxId],
    );
    expect(eventCount.rows[0]!.count).toBe('1');
  });

  it('processes valid Nagad merchant collection with x-nagad-signature', async () => {
    const invoiceId = await createPostedInvoice('2500.00');
    const secret = getWebhookSecret('NAGAD');
    const trxId = `NAGAD-${randomUUID().slice(0, 8)}`;
    const payload = {
      paymentRefId: trxId,
      invoiceId,
      amount: '2500.00',
      mdrFeeBps: 150,
    };
    const signature = signPayload(payload, secret);

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/nagad`,
      headers: { 'x-nagad-signature': signature },
      payload,
    });

    expect(res.statusCode, res.body).toBe(201);
    const body = res.json();
    expect(body.event.provider).toBe('NAGAD');
    expect(body.event.grossAmountBdt).toBe('2500.00');
    // 250000 * 150 / 10000 = 3750 poisha (37.50 BDT)
    expect(body.event.mdrFeeBdt).toBe('37.50');
    expect(body.event.netSettledBdt).toBe('2462.50');
  });

  it('performs SSLCommerz and AamarPay batch settlement reconciliation', async () => {
    const inv1 = await createPostedInvoice('3000.00');
    const inv2 = await createPostedInvoice('7000.00');

    const batchPayload = {
      provider: 'SSLCOMMERZ' as const,
      batchReference: `BATCH-${randomUUID().slice(0, 6)}`,
      settlementDate: '2026-11-03',
      transactions: [
        {
          externalTrxId: `SSL-TRX-1-${randomUUID().slice(0, 6)}`,
          invoiceId: inv1,
          amount: '3000.00',
          mdrFeeBps: 250, // 2.50%
        },
        {
          externalTrxId: `SSL-TRX-2-${randomUUID().slice(0, 6)}`,
          invoiceId: inv2,
          amount: '7000.00',
          mdrFeeBps: 250,
        },
      ],
    };
    const secret = getWebhookSecret('SSLCOMMERZ');
    const signature = signPayload(batchPayload, secret);

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/banking/mfs/settlements/reconcile`,
      headers: {
        ...authHeaders(fixture.accountantCookies),
        'x-sslcommerz-signature': signature,
      },
      payload: batchPayload,
    });

    expect(res.statusCode, res.body).toBe(200);
    const result = res.json().result;
    expect(result.totalTransactions).toBe(2);
    expect(result.reconciledCount).toBe(2);
    expect(result.replayedCount).toBe(0);
    expect(result.totalGrossBdt).toBe('10000.00');
    // 10,000.00 * 2.5% = 250.00 BDT MDR
    expect(result.totalMdrFeeBdt).toBe('250.00');
    expect(result.totalNetSettledBdt).toBe('9750.00');

    // Replay the batch and verify replayedCount is 2
    const replayRes = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/banking/mfs/settlements/reconcile`,
      headers: {
        ...authHeaders(fixture.accountantCookies),
        'x-sslcommerz-signature': signature,
      },
      payload: batchPayload,
    });
    expect(replayRes.statusCode).toBe(200);
    expect(replayRes.json().result.replayedCount).toBe(2);
  });

  it('rejects an unsigned PGW batch settlement with 401 INVALID_WEBHOOK_SIGNATURE', async () => {
    const unsignedBatchPayload = {
      provider: 'SSLCOMMERZ' as const,
      batchReference: `BATCH-UNSIGNED-${randomUUID().slice(0, 6)}`,
      settlementDate: '2026-11-03',
      transactions: [
        {
          externalTrxId: `SSL-UNSIGNED-${randomUUID().slice(0, 6)}`,
          amount: '1000.00',
          mdrFeeBps: 250,
        },
      ],
    };

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/banking/mfs/settlements/reconcile`,
      headers: authHeaders(fixture.accountantCookies),
      payload: unsignedBatchPayload,
    });

    expect(res.statusCode, res.body).toBe(401);
    expect(res.json().code).toBe('INVALID_WEBHOOK_SIGNATURE');
  });

  it('lists recorded MFS and PGW webhook events via GET endpoint', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks`,
      headers: authHeaders(fixture.accountantCookies),
    });

    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.events.length).toBeGreaterThanOrEqual(4);
    expect(body.total).toBeGreaterThanOrEqual(4);

    const first = body.events[0];
    expect(first.id).toBeDefined();
    expect(first.grossAmountBdt).toBeDefined();
    expect(first.mdrFeeBdt).toBeDefined();
    expect(first.netSettledBdt).toBeDefined();
  });

  it('routes unidentified webhooks to 2195 suspense without touching oldest customer, blocks generic suspense bypass, and clears via maker-checker approval (FLOW-002)', async ({
    onTestFinished,
  }) => {
    const publish = vi.spyOn(webhookService, 'publishEvent');
    onTestFinished(() => {
      publish.mockRestore();
    });
    const controllerSuffix = randomUUID().slice(0, 6);
    const controllerEmail = `controller-${controllerSuffix}@example.test`;
    const controllerId = await seedUser(database.pool, {
      email: controllerEmail,
      name: `Controller ${controllerSuffix}`,
    });
    const controllerMembership = await seedMembership(
      database.pool,
      fixture.organisationId,
      controllerId,
      'CONTROLLER',
    );
    await seedCompanyMembership(database.pool, fixture.organisationId, fixture.companyId, controllerMembership);
    const controllerCookies = (await login(app, controllerEmail)).cookies;

    const targetCode = `CUST-TGT-${controllerSuffix.toUpperCase()}`;
    const targetCustomerRes = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/parties`,
      {
        code: targetCode,
        nameEn: 'Target MFS Customer Ltd',
        type: 'CUSTOMER',
        creditDays: 30,
        creditLimit: '1000000.00',
      },
    );
    expect(targetCustomerRes.statusCode, targetCustomerRes.body).toBe(201);
    const targetCustomerId = targetCustomerRes.json().party.id as string;

    const targetInvoiceId = await createPostedInvoice('10000.00', targetCustomerId);

    const existingReceiptCountRes = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM sales_receipts
        WHERE company_id = $1 AND party_id = $2`,
      [fixture.companyId, fixture.partyId],
    );
    const oldestCustomerReceiptsBefore = existingReceiptCountRes.rows[0]!.count;

    const trxId = `BKASH-SUSPENSE-${randomUUID().slice(0, 8)}`;
    const payload = {
      trxID: trxId,
      amount: '10000.00',
      mdrFeeBps: 100,
      valueDate: '2026-11-10',
    };
    const signature = signPayload(payload, getWebhookSecret('BKASH'));

    const webhookRes = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/bkash`,
      headers: { 'x-bkash-signature': signature },
      payload,
    });
    expect(webhookRes.statusCode, webhookRes.body).toBe(201);
    const webhookBody = webhookRes.json();
    expect(webhookBody.replayed).toBe(false);
    expect(webhookBody.event.settlementStatus).toBe('SUSPENSE_OPEN');
    expect(webhookBody.event.suspenseAccountId).toBeTruthy();
    expect(webhookBody.event.suspenseJournalLineId).toBeTruthy();
    expect(webhookBody.event.salesReceiptId).toBeNull();

    const eventId = webhookBody.event.id as string;
    const suspenseAccountId = webhookBody.event.suspenseAccountId as string;
    const suspenseJournalLineId = webhookBody.event.suspenseJournalLineId as string;
    const initialJournalId = webhookBody.journalId as string;

    const journalLinesRes = await database.pool.query<{
      code: string;
      control_subledger: string;
      debit_poisha: string;
      credit_poisha: string;
      party_reference: string | null;
    }>(
      `SELECT a.code, a.control_subledger, l.debit_poisha::text AS debit_poisha,
              l.credit_poisha::text AS credit_poisha, l.party_reference
         FROM journal_lines l
         JOIN accounts a ON a.company_id = l.company_id AND a.id = l.account_id
        WHERE l.company_id = $1 AND l.journal_id = $2
        ORDER BY l.line_no ASC`,
      [fixture.companyId, initialJournalId],
    );
    expect(journalLinesRes.rows).toEqual([
      {
        code: '1112',
        control_subledger: 'BANK_MFS',
        debit_poisha: '990000',
        credit_poisha: '0',
        party_reference: null,
      },
      {
        code: '5190',
        control_subledger: 'NONE',
        debit_poisha: '10000',
        credit_poisha: '0',
        party_reference: null,
      },
      {
        code: '2195',
        control_subledger: 'SUSPENSE',
        debit_poisha: '0',
        credit_poisha: '1000000',
        party_reference: null,
      },
    ]);

    const oldestCustomerReceiptsAfter = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM sales_receipts
        WHERE company_id = $1 AND party_id = $2`,
      [fixture.companyId, fixture.partyId],
    );
    expect(oldestCustomerReceiptsAfter.rows[0]!.count).toBe(oldestCustomerReceiptsBefore);

    const targetCustomerReceiptsBefore = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM sales_receipts
        WHERE company_id = $1 AND party_id = $2`,
      [fixture.companyId, targetCustomerId],
    );
    expect(targetCustomerReceiptsBefore.rows[0]!.count).toBe('0');

    const targetOpenBefore = await authed(
      app,
      fixture.accountantCookies,
      'GET',
      `/api/v1/companies/${fixture.companyId}/sales/open-invoices?partyId=${targetCustomerId}&asOf=2026-11-10`,
    );
    expect(targetOpenBefore.statusCode, targetOpenBefore.body).toBe(200);
    expect(targetOpenBefore.json().invoices).toEqual([
      expect.objectContaining({
        documentId: targetInvoiceId,
        outstandingPoisha: '1000000',
      }),
    ]);

    const openSuspenseList = await authed(
      app,
      fixture.accountantCookies,
      'GET',
      `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks?settlementStatus=SUSPENSE_OPEN`,
    );
    expect(openSuspenseList.statusCode, openSuspenseList.body).toBe(200);
    expect(openSuspenseList.json().events.some((e: { id: string }) => e.id === eventId)).toBe(true);

    const replayRes = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/bkash`,
      headers: { 'x-bkash-signature': signature },
      payload,
    });
    expect(replayRes.statusCode, replayRes.body).toBe(200);
    expect(replayRes.json().replayed).toBe(true);
    expect(replayRes.json().journalId).toBe(initialJournalId);

    const genericRequestRes = await authed(
      app,
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/suspense/resolutions`,
      {
        sourceLineId: suspenseJournalLineId,
        targetAccountId: fixture.accounts.ar!.id,
        reason: 'Attempt generic suspense bypass on MFS item',
        attachmentReference: 'GENERIC-BYPASS-01',
      },
    );
    expect(genericRequestRes.statusCode, genericRequestRes.body).toBe(409);
    expect(genericRequestRes.json().code).toBe('MFS_SUSPENSE_USE_MFS_ALLOCATION');

    const makerRequest1 = await authed(
      app,
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/${eventId}/allocations/request`,
      {
        partyId: targetCustomerId,
        invoiceId: targetInvoiceId,
        allocationDate: '2026-11-12',
        reason: 'Customer emailed bKash confirmation for invoice settlement',
        evidenceReference: 'BKASH-SLIP-001',
      },
    );
    expect(makerRequest1.statusCode, makerRequest1.body).toBe(200);
    expect(makerRequest1.json().event.settlementStatus).toBe('ALLOCATION_PENDING_REVIEW');
    const resolution1Id = makerRequest1.json().resolutionId as string;
    expect(resolution1Id).toBeTruthy();

    const genericDecideRes = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/suspense/resolutions/${resolution1Id}/decide`,
      {
        decision: 'APPROVE',
        reason: 'Attempt generic suspense approval bypass on MFS item',
      },
    );
    expect(genericDecideRes.statusCode, genericDecideRes.body).toBe(409);
    expect(genericDecideRes.json().code).toBe('MFS_SUSPENSE_USE_MFS_ALLOCATION');

    const checkerReject = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/${eventId}/allocations/decide`,
      {
        decision: 'REJECT',
        note: 'Initial receipt slip lacked timestamp; re-submit signed copy.',
      },
    );
    expect(checkerReject.statusCode, checkerReject.body).toBe(200);
    expect(checkerReject.json().event.settlementStatus).toBe('SUSPENSE_OPEN');
    expect(checkerReject.json().receiptId).toBeNull();
    expect(checkerReject.json().clearingJournalId).toBeNull();

    const makerRequest2 = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/${eventId}/allocations/request`,
      {
        partyId: targetCustomerId,
        invoiceId: targetInvoiceId,
        allocationDate: '2026-11-12',
        reason: 'Signed bKash merchant confirmation verified with customer',
        evidenceReference: 'BKASH-SLIP-002-SIGNED',
      },
    );
    expect(makerRequest2.statusCode, makerRequest2.body).toBe(200);
    expect(makerRequest2.json().event.settlementStatus).toBe('ALLOCATION_PENDING_REVIEW');

    const selfApproveRes = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/${eventId}/allocations/decide`,
      {
        decision: 'APPROVE',
        note: 'Attempt self-approval on own MFS allocation request',
      },
    );
    expect(selfApproveRes.statusCode, selfApproveRes.body).toBe(403);
    expect(selfApproveRes.json().code).toBe('MFS_ALLOCATION_SELF_APPROVAL');

    const checkerApprove = await authed(
      app,
      controllerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/${eventId}/allocations/decide`,
      {
        decision: 'APPROVE',
        note: 'Verified signed slip matches MFS wallet credit and AR invoice.',
      },
    );
    expect(checkerApprove.statusCode, checkerApprove.body).toBe(200);
    const approveBody = checkerApprove.json();
    expect(approveBody.event.settlementStatus).toBe('ALLOCATED_FROM_SUSPENSE');
    expect(approveBody.receiptId).toBeTruthy();
    expect(publish).toHaveBeenCalledWith(
      expect.anything(),
      fixture.companyId,
      'payment.received',
      approveBody.receiptId,
    );
    expect(approveBody.clearingJournalId).toBeTruthy();

    const clearingLinesRes = await database.pool.query<{
      code: string;
      debit_poisha: string;
      credit_poisha: string;
      party_reference: string | null;
    }>(
      `SELECT a.code, l.debit_poisha::text AS debit_poisha,
              l.credit_poisha::text AS credit_poisha, l.party_reference
         FROM journal_lines l
         JOIN accounts a ON a.company_id = l.company_id AND a.id = l.account_id
        WHERE l.company_id = $1 AND l.journal_id = $2
        ORDER BY l.line_no ASC`,
      [fixture.companyId, approveBody.clearingJournalId],
    );
    expect(clearingLinesRes.rows).toEqual([
      {
        code: '2195',
        debit_poisha: '1000000',
        credit_poisha: '0',
        party_reference: null,
      },
      {
        code: '1120',
        debit_poisha: '0',
        credit_poisha: '1000000',
        party_reference: targetCode,
      },
    ]);

    const suspenseBalanceRes = await database.pool.query<{ net_poisha: string }>(
      `SELECT COALESCE(sum(debit_poisha - credit_poisha), 0)::text AS net_poisha
         FROM journal_lines
        WHERE company_id = $1 AND account_id = $2`,
      [fixture.companyId, suspenseAccountId],
    );
    expect(suspenseBalanceRes.rows[0]!.net_poisha).toBe('0');

    const receiptRowRes = await database.pool.query<{
      attachment_reference: string | null;
      allocation_date: string;
      amount_poisha: string;
    }>(
      `SELECT r.attachment_reference, al.allocation_date::text AS allocation_date,
              al.amount_poisha::text AS amount_poisha
         FROM sales_receipts r
         JOIN sales_receipt_allocations al
           ON al.company_id = r.company_id AND al.receipt_id = r.id
        WHERE r.company_id = $1 AND r.id = $2`,
      [fixture.companyId, approveBody.receiptId],
    );
    expect(receiptRowRes.rows).toEqual([
      {
        attachment_reference: 'BKASH-SLIP-002-SIGNED',
        allocation_date: '2026-11-12',
        amount_poisha: '1000000',
      },
    ]);

    const targetOpenAfter = await authed(
      app,
      fixture.accountantCookies,
      'GET',
      `/api/v1/companies/${fixture.companyId}/sales/open-invoices?partyId=${targetCustomerId}&asOf=2026-11-12`,
    );
    expect(targetOpenAfter.statusCode, targetOpenAfter.body).toBe(200);
    expect(targetOpenAfter.json().invoices).toEqual([]);

    const webhookDateAgeing = await authed(
      app,
      fixture.accountantCookies,
      'GET',
      `/api/v1/companies/${fixture.companyId}/sales/ar-ageing?asOf=2026-11-10`,
    );
    expect(webhookDateAgeing.statusCode, webhookDateAgeing.body).toBe(200);
    expect(webhookDateAgeing.json().ageing.proof.agrees).toBe(true);
    expect(webhookDateAgeing.json().ageing.proof.differencePoisha).toBe('0');
    expect(
      webhookDateAgeing
        .json()
        .ageing.rows.some(
          (r: { documentId: string; outstandingPoisha: string }) =>
            r.documentId === targetInvoiceId && r.outstandingPoisha === '1000000',
        ),
    ).toBe(true);

    const allocDateAgeing = await authed(
      app,
      fixture.accountantCookies,
      'GET',
      `/api/v1/companies/${fixture.companyId}/sales/ar-ageing?asOf=2026-11-12`,
    );
    expect(allocDateAgeing.statusCode, allocDateAgeing.body).toBe(200);
    expect(allocDateAgeing.json().ageing.proof.agrees).toBe(true);
    expect(allocDateAgeing.json().ageing.proof.differencePoisha).toBe('0');
    expect(
      allocDateAgeing.json().ageing.rows.some((r: { documentId: string }) => r.documentId === targetInvoiceId),
    ).toBe(false);

    const duplicateDecide = await authed(
      app,
      controllerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/${eventId}/allocations/decide`,
      {
        decision: 'APPROVE',
        note: 'Duplicate decide attempt',
      },
    );
    expect(duplicateDecide.statusCode, duplicateDecide.body).toBe(409);
    expect(duplicateDecide.json().code).toBe('MFS_WEBHOOK_ALREADY_ALLOCATED');

    const duplicateRequest = await authed(
      app,
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/${eventId}/allocations/request`,
      {
        partyId: targetCustomerId,
        invoiceId: targetInvoiceId,
        allocationDate: '2026-11-12',
        reason: 'Duplicate request attempt',
        evidenceReference: 'BKASH-SLIP-DUP',
      },
    );
    expect(duplicateRequest.statusCode, duplicateRequest.body).toBe(409);
    expect(duplicateRequest.json().code).toBe('MFS_WEBHOOK_ALREADY_ALLOCATED');

    const directReverseMfsReceipt = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/sales/receipts/${approveBody.receiptId}/reverse`,
      {
        date: '2026-11-13',
        reason: 'Attempt direct reversal of MFS-managed receipt',
      },
    );
    expect(directReverseMfsReceipt.statusCode, directReverseMfsReceipt.body).toBe(409);
    expect(directReverseMfsReceipt.json().code).toBe('SALES_RECEIPT_MFS_MANAGED');

    const preInvoiceWebhookPayload = {
      trxID: `BKASH-PREINV-${randomUUID().slice(0, 8)}`,
      invoiceId: targetInvoiceId,
      amount: '100.00',
      mdrFeeBps: 100,
      valueDate: '2026-10-31',
    };
    const preInvoiceWebhook = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/bkash`,
      headers: { 'x-bkash-signature': signPayload(preInvoiceWebhookPayload, getWebhookSecret('BKASH')) },
      payload: preInvoiceWebhookPayload,
    });
    expect(preInvoiceWebhook.statusCode, preInvoiceWebhook.body).toBe(400);
    expect(preInvoiceWebhook.json().code).toBe('SALES_ALLOCATION_DATE_BEFORE_INVOICE');

    // Multi-invoice + residual unapplied MFS suspense allocation
    const invA = await createPostedInvoice('3000.00', targetCustomerId);
    const invB = await createPostedInvoice('3000.00', targetCustomerId);
    const splitPayload = {
      trxID: `BKASH-SPLIT-${randomUUID().slice(0, 8)}`,
      amount: '6000.00',
      mdrFeeBps: 100,
      valueDate: '2026-11-14',
    };
    const splitSig = signPayload(splitPayload, getWebhookSecret('BKASH'));
    const splitWebhook = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/bkash`,
      headers: { 'x-bkash-signature': splitSig },
      payload: splitPayload,
    });
    expect(splitWebhook.statusCode, splitWebhook.body).toBe(201);
    const splitEventId = splitWebhook.json().event.id as string;

    const splitRequest = await authed(
      app,
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/${splitEventId}/allocations/request`,
      {
        partyId: targetCustomerId,
        allocations: [
          { documentId: invA, amount: '3000.00' },
          { documentId: invB, amount: '2000.00' },
        ],
        allocationDate: '2026-11-15',
        reason: 'Customer allocated 3000+2000 across two invoices leaving 1000 unapplied',
        evidenceReference: 'BKASH-SPLIT-SLIP-01',
      },
    );
    expect(splitRequest.statusCode, splitRequest.body).toBe(200);

    const splitApprove = await authed(
      app,
      controllerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/${splitEventId}/allocations/decide`,
      {
        decision: 'APPROVE',
        note: 'Verified split allocation with unapplied credit',
      },
    );
    expect(splitApprove.statusCode, splitApprove.body).toBe(200);
    expect(splitApprove.json().event.settlementStatus).toBe('ALLOCATED_FROM_SUSPENSE');

    const splitReplay = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/banking/mfs/webhooks/bkash`,
      headers: { 'x-bkash-signature': splitSig },
      payload: splitPayload,
    });
    expect(splitReplay.statusCode, splitReplay.body).toBe(200);
    expect(splitReplay.json().replayed).toBe(true);
    expect(splitReplay.json().event.customerName).toBe('Target MFS Customer Ltd');

    const splitOpenAfter = await authed(
      app,
      fixture.accountantCookies,
      'GET',
      `/api/v1/companies/${fixture.companyId}/sales/open-invoices?partyId=${targetCustomerId}&asOf=2026-11-15`,
    );
    expect(splitOpenAfter.statusCode, splitOpenAfter.body).toBe(200);
    expect(
      splitOpenAfter
        .json()
        .invoices.map((i: { documentId: string; outstandingPoisha: string }) => [i.documentId, i.outstandingPoisha]),
    ).toEqual([[invB, '100000']]);

    const splitAgeingAfter = await authed(
      app,
      fixture.accountantCookies,
      'GET',
      `/api/v1/companies/${fixture.companyId}/sales/ar-ageing?partyId=${targetCustomerId}&asOf=2026-11-15`,
    );
    expect(splitAgeingAfter.statusCode, splitAgeingAfter.body).toBe(200);
    expect(splitAgeingAfter.json().ageing.totals.CREDITS).toBe('100000');
    expect(splitAgeingAfter.json().ageing.totals.NET).toBe('0');
    expect(splitAgeingAfter.json().ageing.proof.agrees).toBe(true);
    expect(splitAgeingAfter.json().ageing.proof.differencePoisha).toBe('0');

    const suspenseAfterSplit = await database.pool.query<{ net_poisha: string }>(
      `SELECT COALESCE(sum(debit_poisha - credit_poisha), 0)::text AS net_poisha
         FROM journal_lines
        WHERE company_id = $1 AND account_id = $2`,
      [fixture.companyId, suspenseAccountId],
    );
    expect(suspenseAfterSplit.rows[0]!.net_poisha).toBe('0');
  });

  it('rejects processMfsWebhook for an unknown companyId with 404 COMPANY_NOT_FOUND', async () => {
    const unknownCompanyId = randomUUID();
    const secret = getWebhookSecret('BKASH');
    const payload = {
      externalTrxId: `BKASH-UNKNOWN-${randomUUID().slice(0, 8)}`,
      amount: '500.00',
      mdrFeeBps: 150,
      valueDate: '2026-11-15',
    };
    const rawPayload = JSON.stringify(payload);
    const signature = signPayload(payload, secret);

    await expect(
      processMfsWebhook(database.pool, {
        companyId: unknownCompanyId,
        provider: 'BKASH',
        signature,
        rawPayload,
        payload,
      }),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: 'COMPANY_NOT_FOUND',
    });

    const routeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${unknownCompanyId}/banking/mfs/webhooks/bkash`,
      headers: { 'x-bkash-signature': signature },
      payload,
    });
    expect(routeRes.statusCode).toBe(404);
    expect(routeRes.json<{ code: string }>().code).toBe('COMPANY_NOT_FOUND');
  });
});
