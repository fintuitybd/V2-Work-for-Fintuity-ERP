import { randomUUID } from 'node:crypto';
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
  TEST_PASSWORD,
  type AppInstance,
  type AuthCookies,
} from '../helpers/identity.ts';
import { evaluateSection46Rebate, SECTION_TDS_SPECS } from '../../src/purchases/tax.ts';

const databaseAvailable = Boolean(testDatabaseUrl());

const COMPANY_PROFILE = {
  entityType: 'PRIVATE_LIMITED',
  industry: 'TRADING_DISTRIBUTION',
  tin: '123456789',
  bin: '123456789-0101',
  rjscNo: 'C-12345/2024',
  address: 'House 12, Road 5, Banani, Dhaka 1213',
  phone: '+8801700000000',
  email: 'tax@example.test',
  reportingFramework: 'IFRS_FOR_SMES_BFRS',
};

const ACCOUNTS = [
  {
    key: 'ap',
    code: '2110',
    nameEn: 'Trade accounts payable',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    controlSubledger: 'AP',
  },
  {
    key: 'inputVat',
    code: '1140',
    nameEn: 'VAT current account',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    controlSubledger: 'VAT_CURRENT_ACCOUNT',
  },
  {
    key: 'vdsPayable',
    code: '2130',
    nameEn: 'VDS withheld payable',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    controlSubledger: 'VDS_PAYABLE',
  },
  {
    key: 'tdsPayable',
    code: '2140',
    nameEn: 'TDS withheld payable',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    controlSubledger: 'TDS_PAYABLE',
  },
  {
    key: 'reverseChargePayable',
    code: '2150',
    nameEn: 'Reverse-charge VAT payable',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    controlSubledger: 'NONE',
  },
  {
    key: 'bank',
    code: '1010',
    nameEn: 'Bank current account',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    controlSubledger: 'BANK_MFS',
  },
  {
    key: 'expense',
    code: '5200',
    nameEn: 'Freight and delivery expense',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    controlSubledger: 'NONE',
  },
  {
    key: 'rentExpense',
    code: '5300',
    nameEn: 'Office rent expense',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    controlSubledger: 'NONE',
  },
  {
    key: 'serviceExpense',
    code: '5400',
    nameEn: 'Professional services expense',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    controlSubledger: 'NONE',
  },
] as const;

interface Fixture {
  organisationId: string;
  companyId: string;
  ownerCookies: AuthCookies;
  controllerCookies: AuthCookies;
  accountantCookies: AuthCookies;
  accounts: Record<string, { id: string; code: string }>;
  supplierWithTinId: string;
  supplierNoTinId: string;
  customerPartyId: string;
  bankAccountId: string;
}

describe.skipIf(!databaseAvailable)('Phase 18 Section 177 Withholding Tax, Mushak 6.6 & Statement Drill-Down', () => {
  let database: TestDatabase;
  let app: AppInstance;
  let fixture: Fixture;

  beforeAll(async () => {
    database = await createTestDatabase();
    await migrateUp({ pool: database.pool, nodeEnv: 'test' });
    const config = testConfig(database.url, { AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000' });
    app = await buildApp({ config, pool: database.pool, logger: createLogger(config) });
    fixture = await createFixture();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (database) await database.cleanup();
  });

  function unique(label: string): string {
    return `${label}-${randomUUID().slice(0, 8)}`;
  }

  async function createFixture(): Promise<Fixture> {
    const suffix = unique('Withholding');
    const organisationId = await seedOrganisation(database.pool, `Organisation ${suffix}`);
    const emails = {
      owner: `owner-${suffix}@example.test`,
      controller: `controller-${suffix}@example.test`,
      accountant: `accountant-${suffix}@example.test`,
    };
    const ownerId = await seedUser(database.pool, {
      email: emails.owner,
      name: `Owner ${suffix}`,
      password: TEST_PASSWORD,
    });
    const controllerId = await seedUser(database.pool, {
      email: emails.controller,
      name: `Controller ${suffix}`,
      password: TEST_PASSWORD,
    });
    const accountantId = await seedUser(database.pool, {
      email: emails.accountant,
      name: `Accountant ${suffix}`,
      password: TEST_PASSWORD,
    });

    await seedMembership(database.pool, organisationId, ownerId, 'OWNER');
    const controllerMembership = await seedMembership(database.pool, organisationId, controllerId, 'CONTROLLER');
    const accountantMembership = await seedMembership(database.pool, organisationId, accountantId, 'ACCOUNTANT');

    const ownerCookies = (await login(app, emails.owner)).cookies;
    const controllerCookies = (await login(app, emails.controller)).cookies;
    const accountantCookies = (await login(app, emails.accountant)).cookies;

    const companyResponse = await authed(
      app,
      ownerCookies,
      'POST',
      `/api/v1/organisations/${organisationId}/companies`,
      {
        legalName: `${suffix} Ltd`,
        ...COMPANY_PROFILE,
      },
    );
    expect(companyResponse.statusCode, companyResponse.body).toBe(201);
    const companyId = companyResponse.json().company.id as string;

    for (const membershipId of [controllerMembership, accountantMembership]) {
      await seedCompanyMembership(database.pool, organisationId, companyId, membershipId);
    }

    const fiscalResponse = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/fiscal-years`, {
      startDate: '2026-01-01',
      endDate: '2026-12-31',
    });
    expect(fiscalResponse.statusCode, fiscalResponse.body).toBe(201);

    const accounts: Record<string, { id: string; code: string }> = {};
    for (const account of ACCOUNTS) {
      const response = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/accounts`, {
        code: account.code,
        nameEn: account.nameEn,
        accountType: account.accountType,
        subCategory: account.subCategory,
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger: account.controlSubledger,
        taxMapping: {},
        isActive: true,
      });
      expect(response.statusCode, response.body).toBe(201);
      accounts[account.key] = { id: response.json().account.id, code: response.json().account.code };
    }

    const settingsResponse = await authed(app, ownerCookies, 'PATCH', `/api/v1/companies/${companyId}/settings`, {
      tax: { withholdingEntity: true, vatStatus: 'VAT_REGISTERED_15', filingFrequency: 'MONTHLY' },
    });
    expect(settingsResponse.statusCode, settingsResponse.body).toBe(200);

    const bankResponse = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/bank-accounts`, {
      name: 'Main bank',
      kind: 'BANK',
      provider: 'Test Bank',
      maskedNumber: '****1234',
      branch: 'Dhaka',
      glAccountId: accounts.bank!.id,
      openingBalance: '0.00',
      isPrincipal: true,
    });
    expect(bankResponse.statusCode, bankResponse.body).toBe(201);
    const bankAccountId = bankResponse.json().bankAccount.id as string;

    // Supplier with valid 12-digit e-TIN and 13-digit BIN
    const supWithTin = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/parties`, {
      code: 'SUP-TIN',
      nameEn: 'Compliant Supplier Ltd',
      type: 'SUPPLIER',
      bin: '1234567890123',
      tin: '123456789012',
      creditDays: 30,
      creditLimit: '1000000.00',
      isWithholdingBuyer: false,
      isGovernment: false,
    });
    expect(supWithTin.statusCode, supWithTin.body).toBe(201);
    const supplierWithTinId = supWithTin.json().party.id as string;

    // Supplier WITHOUT e-TIN (triggers Sec 134 +50% penalty)
    const supNoTin = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/parties`, {
      code: 'SUP-NO-TIN',
      nameEn: 'Unregistered Vendor',
      type: 'SUPPLIER',
      bin: '9876543210123',
      tin: null,
      creditDays: 30,
      creditLimit: '500000.00',
      isWithholdingBuyer: false,
      isGovernment: false,
    });
    expect(supNoTin.statusCode, supNoTin.body).toBe(201);
    const supplierNoTinId = supNoTin.json().party.id as string;

    // Customer for Note 29 Mushak 6.6
    const customer = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/parties`, {
      code: 'CUST-001',
      nameEn: 'Apex Retail Client PLC',
      type: 'CUSTOMER',
      bin: '5556667778889',
      tin: '999888777666',
      creditDays: 30,
      creditLimit: '2000000.00',
      isWithholdingBuyer: true,
      isGovernment: false,
    });
    expect(customer.statusCode, customer.body).toBe(201);
    const customerPartyId = customer.json().party.id as string;

    const policyResponse = await authed(
      app,
      ownerCookies,
      'POST',
      `/api/v1/companies/${companyId}/purchases/tax-policy/approval`,
      {
        reviewerName: 'External Tax Counsel',
        reviewerQualification: 'FCA, Bangladesh tax practice',
        sourceReference: 'Engagement letter TAX-2026-09 and reviewed pack bd-2026-v1',
        reviewedAt: '2026-11-02',
        inputVatAccountId: accounts.inputVat!.id,
        vdsPayableAccountId: accounts.vdsPayable!.id,
        tdsPayableAccountId: accounts.tdsPayable!.id,
        reverseChargePayableAccountId: accounts.reverseChargePayable!.id,
        rulePackVersion: 'bd-2026-v1',
      },
    );
    expect(policyResponse.statusCode, policyResponse.body).toBe(200);

    return {
      organisationId,
      companyId,
      ownerCookies,
      controllerCookies,
      accountantCookies,
      accounts,
      supplierWithTinId,
      supplierNoTinId,
      customerPartyId,
      bankAccountId,
    };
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

  it('proves Section 46 Input Tax Rebate guardrail and Section 134 +50% TDS penalty rules', () => {
    // 1. Sec 46 evaluation
    const valid = evaluateSection46Rebate({
      vatRateBps: 1500,
      hasValid13DigitBin: true,
      hasMushak63: true,
      basePoisha: 5000000n, // 50,000 BDT <= 100,000 BDT
      isPaidViaBank: false,
    });
    expect(valid).toBe(true);

    const cashExceedsLimit = evaluateSection46Rebate({
      vatRateBps: 1500,
      hasValid13DigitBin: true,
      hasMushak63: true,
      basePoisha: 12000000n, // 120,000 BDT > 100,000 BDT limit for cash
      isPaidViaBank: false,
    });
    expect(cashExceedsLimit).toBe(false);

    const bankExceedsLimit = evaluateSection46Rebate({
      vatRateBps: 1500,
      hasValid13DigitBin: true,
      hasMushak63: true,
      basePoisha: 12000000n,
      isPaidViaBank: true,
    });
    expect(bankExceedsLimit).toBe(true);

    // 2. Sec 134 TDS Rate Penalty
    expect(SECTION_TDS_SPECS.SEC_89_GOODS.baseBps).toBe(300);
    expect(SECTION_TDS_SPECS.SEC_89_GOODS.penaltyBps).toBe(450); // +50%

    expect(SECTION_TDS_SPECS.SEC_90_SERVICE.baseBps).toBe(1000);
    expect(SECTION_TDS_SPECS.SEC_90_SERVICE.penaltyBps).toBe(1500); // +50%

    expect(SECTION_TDS_SPECS.SEC_109_RENT.baseBps).toBe(500);
    expect(SECTION_TDS_SPECS.SEC_109_RENT.penaltyBps).toBe(750); // +50%
  });

  it('posts bills with Section 134 penalty, settles partially with pro-rata VDS/TDS, and issues gapless Mushak 6.6', async () => {
    // Create Bill 1: Vendor WITHOUT e-TIN (Goods: 3% -> 4.5% TDS, Standard 15% VAT)
    const billDraft = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/purchases/documents`,
      {
        docType: 'PURCHASE_BILL',
        partyId: fixture.supplierNoTinId,
        docDate: '2026-11-10',
        dueDate: '2026-12-10',
        paymentTermsDays: 30,
        supplierInvoiceNo: `INV-NOTIN-${randomUUID().slice(0, 6)}`,
        supplierInvoiceDate: '2026-11-10',
        supplierMushak63Serial: `M63-${randomUUID().slice(0, 6)}`,
        supplierMushak63Date: '2026-11-10',
        narrationEn: 'Purchase of goods with missing e-TIN',
        paymentMethod: 'BANK',
        supplierTinMissing: true,
        vdsApplicable: true,
        tdsNature: 'SUPPLY_OF_GOODS',
        lines: [
          {
            descriptionEn: 'Inventory items',
            quantity: '1.0000',
            unit: 'lot',
            unitPrice: '1000.00',
            discount: '0.00',
            taxCategory: 'STANDARD_15',
            accountId: fixture.accounts.expense!.id,
          },
        ],
      },
      { 'idempotency-key': randomUUID() },
    );
    expect(billDraft.statusCode, billDraft.body).toBe(201);
    const billId = billDraft.json().document.id as string;

    const postedBill = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/purchases/documents/${billId}/post`,
      undefined,
      { 'idempotency-key': randomUUID() },
    );
    expect(postedBill.statusCode, postedBill.body).toBe(200);

    // Bill: Base = 1000.00 (100000 poisha), VAT 15% = 150.00 (15000 poisha), Gross = 1150.00 (115000 poisha)
    // TDS with +50% Sec 134 penalty = 4.5% = 45.00 (4500 poisha)
    // VDS = 150.00 (15000 poisha)
    // Net cash payable = 1150 - 150 - 45 = 955.00 (95500 poisha)

    // Partial Payment: Allocate 575.00 (57500 poisha = 50% of gross)
    const preview = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/purchases/payments/preview`,
      {
        paymentDate: '2026-11-15',
        partyId: fixture.supplierNoTinId,
        allocations: [{ documentId: billId, amount: '575.00' }],
      },
    );
    expect(preview.statusCode, preview.body).toBe(200);
    const previewData = preview.json().preview;
    // Exactly 50% pro-rata matured:
    expect(previewData.totalVdsPoisha).toBe('7500'); // 75.00
    expect(previewData.totalTdsPoisha).toBe('2250'); // 22.50
    expect(previewData.totalCashPoisha).toBe('47750'); // 477.50

    // Post Partial Payment
    const payment = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/purchases/payments`,
      {
        paymentDate: '2026-11-15',
        partyId: fixture.supplierNoTinId,
        bankAccountId: fixture.bankAccountId,
        amount: '477.50',
        reference: `REF-${randomUUID().slice(0, 8)}`,
        narrationEn: 'Partial payment on bill',
        allocations: [{ documentId: billId, amount: '575.00' }],
      },
      { 'idempotency-key': randomUUID() },
    );
    expect(payment.statusCode, payment.body).toBe(201);
    const paymentId = payment.json().payment.id as string;

    // Check pending liabilities generated from partial payment
    const liabilitiesRes = await authedWithHeaders(
      fixture.accountantCookies,
      'GET',
      `/api/v1/companies/${fixture.companyId}/treasury/liabilities?status=PENDING&limit=100`,
    );
    expect(liabilitiesRes.statusCode).toBe(200);
    const pending = (liabilitiesRes.json().entries as Array<Record<string, unknown>>).filter(
      (entry) => entry.paymentId === paymentId,
    );
    expect(pending).toHaveLength(2);
    const vdsLiability = pending.find((l) => l.taxType === 'VDS')!;
    const tdsLiability = pending.find((l) => l.taxType === 'TDS')!;
    expect(vdsLiability.amountPoisha).toBe('7500');
    expect(tdsLiability.amountPoisha).toBe('2250');

    // Deposit VDS liability under Economic Code '1/1141/0010/0311' (Automated Mushak 6.6 sequence issuance)
    const deposit = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/treasury/challans`,
      {
        depositDate: '2026-11-20',
        bankAccountId: fixture.bankAccountId,
        bankBranch: 'Dhaka Main Branch',
        depositReference: `CHALLAN-VDS-${randomUUID().slice(0, 8)}`,
        evidenceReference: 'evidence/vds-challan.pdf',
        items: [
          {
            liabilityId: vdsLiability.id,
            economicCode: '1/1141/0010/0311',
          },
        ],
      },
      { 'idempotency-key': randomUUID() },
    );
    expect(deposit.statusCode, deposit.body).toBe(201);

    // Verify Gapless Mushak 6.6 Certificate was issued with sequence format 6.6/2026-27/00001
    const certRes = await authedWithHeaders(
      fixture.accountantCookies,
      'GET',
      `/api/v1/companies/${fixture.companyId}/treasury/certificates?type=VDS&limit=10`,
    );
    expect(certRes.statusCode).toBe(200);
    const vdsCert = (certRes.json().entries as Array<{ certificateNumber: string; liabilityId: string }>).find(
      (c) => c.liabilityId === vdsLiability.id,
    );
    expect(vdsCert).toBeDefined();
    expect(vdsCert!.certificateNumber).toMatch(/^6\.6\/2026-27\/\d{5}$/);
  });

  it('records customer Mushak 6.6 certificate linked to Note 29 decreasing adjustment', async () => {
    const response = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/treasury/certificates/customer`,
      {
        partyId: fixture.customerPartyId,
        certificateNumber: '6.6/2026-27/00888',
        certificateDate: '2026-11-18',
        basePoisha: '2000000', // 20,000 BDT
        taxPoisha: '300000', // 3,000 BDT
        evidenceReference: 'evidence/customer-mushak66-apex.pdf',
      },
      { 'idempotency-key': randomUUID() },
    );
    expect(response.statusCode, response.body).toBe(201);
    const cert = response.json().certificate;
    expect(cert.direction).toBe('RECEIVED');
    expect(cert.certificateNumber).toBe('6.6/2026-27/00888');
    expect(cert.taxPoisha).toBe('300000');
  });

  it('generates Section 177 return with Schedules A-D, detects missing e-TIN anomalies, and exports Excel', async () => {
    // Generate Section 177 Return for period 2026-11
    const genRes = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/reports/withholding/section177/generate`,
      {
        taxYear: '2026-2027',
        taxPeriod: '2026-11',
      },
    );
    expect(genRes.statusCode, genRes.body).toBe(201);
    const returnData = genRes.json().return;
    expect(returnData.taxPeriod).toBe('2026-11');
    expect(returnData.status).toBe('DRAFT');
    expect(returnData.lines.length).toBeGreaterThan(0);

    // Verify anomaly detection: Missing e-TIN flagged on the line from supplierNoTinId
    const missingTinLine = returnData.lines.find((l: { partyId: string }) => l.partyId === fixture.supplierNoTinId);
    expect(missingTinLine).toBeDefined();
    expect(missingTinLine.penaltyApplied).toBe(true);
    expect(missingTinLine.anomalies).toContain('MISSING_ETIN');

    // Verification Lifecycle
    const verifyRes = await authedWithHeaders(
      fixture.controllerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/reports/withholding/section177/${returnData.id}/verify`,
    );
    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.json().return.status).toBe('VERIFIED');

    // Submission Lifecycle
    const submitRes = await authedWithHeaders(
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/reports/withholding/section177/${returnData.id}/submit`,
    );
    expect(submitRes.statusCode).toBe(200);
    expect(submitRes.json().return.status).toBe('SUBMITTED');

    // Excel Export endpoint
    const exportRes = await authedWithHeaders(
      fixture.accountantCookies,
      'GET',
      `/api/v1/companies/${fixture.companyId}/reports/withholding/section177/${returnData.id}/export`,
    );
    expect(exportRes.statusCode).toBe(200);
    expect(exportRes.headers['content-type'] as string).toContain('spreadsheetml.sheet');
    expect((exportRes.rawPayload as Buffer).length).toBeGreaterThan(1000);
  });

  it('provides 3-level IAS/IFRS statement drill-down with cryptographic SHA-256 chain verification', async () => {
    // Drill down on Note 8 / VAT or trade payable account
    const drillRes = await authedWithHeaders(
      fixture.accountantCookies,
      'GET',
      `/api/v1/companies/${fixture.companyId}/reports/statements/drill-down?accountCode=2110&from=2026-07-01&to=2026-12-31`,
    );
    expect(drillRes.statusCode, drillRes.body).toBe(200);
    const drill = drillRes.json().drillDown;

    // Level 1: Accounts & Movements
    expect(drill.level1.accounts.length).toBeGreaterThan(0);
    expect(drill.level1.accounts[0].accountCode).toBe('2110');

    // Level 2: Posted Journals & Chain verification
    expect(drill.level2.journals.length).toBeGreaterThan(0);
    expect(drill.level2.tamperEvidentChainVerified).toBe(true);
    for (const j of drill.level2.journals) {
      expect(j.chainHash).toMatch(/^[0-9a-f]{64}$/);
      expect(j.verifiedChain).toBe(true);
    }

    // Level 3: Source Documents
    expect(drill.level3.sourceDocuments.length).toBeGreaterThan(0);
    const sourceDoc = drill.level3.sourceDocuments[0];
    expect(sourceDoc.documentType).toBe('PURCHASE_BILL');
    expect(sourceDoc.mushak63Serial).toBeTruthy();
  });

  it('preserves historical June TDS liabilities reversed in July when generating June Section 177 while excluding June reversals (FIN-07)', async () => {
    const suffix = randomUUID().slice(0, 8);
    const coRes = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/organisations/${fixture.organisationId}/companies`,
      {
        legalName: `Sec177 Rev Scope ${suffix}`,
        ...COMPANY_PROFILE,
      },
    );
    expect(coRes.statusCode, coRes.body).toBe(201);
    const coId = coRes.json().company.id as string;

    const fyRes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/fiscal-years`, {
      startDate: '2025-07-01',
      endDate: '2026-06-30',
    });
    expect(fyRes.statusCode, fyRes.body).toBe(201);
    const periods = fyRes.json().fiscalYear.periods as Array<{ id: string; code: string }>;
    const junePeriod = periods.find((p) => p.code === '2026-06')!;

    const fyNextRes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/fiscal-years`, {
      startDate: '2026-07-01',
      endDate: '2027-06-30',
    });
    expect(fyNextRes.statusCode, fyNextRes.body).toBe(201);
    const julyPeriod = (fyNextRes.json().fiscalYear.periods as Array<{ id: string; code: string }>).find(
      (p) => p.code === '2026-07',
    )!;

    const accIds: Record<string, string> = {};
    for (const account of ACCOUNTS) {
      const accRes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/accounts`, {
        code: account.code,
        nameEn: account.nameEn,
        accountType: account.accountType,
        subCategory: account.subCategory,
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger: account.controlSubledger,
        taxMapping: {},
        isActive: true,
      });
      expect(accRes.statusCode, accRes.body).toBe(201);
      accIds[account.key] = accRes.json().account.id as string;
    }

    const supRes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/parties`, {
      code: 'SUP-S177-REV',
      nameEn: 'Historical Reversal Supplier',
      type: 'SUPPLIER',
      bin: '1234567890123',
      tin: '123456789012',
      creditDays: 30,
      creditLimit: '1000000.00',
      isWithholdingBuyer: false,
      isGovernment: false,
    });
    expect(supRes.statusCode, supRes.body).toBe(201);
    const supId = supRes.json().party.id as string;

    const userRes = await database.pool.query<{ id: string }>(`SELECT id FROM users ORDER BY created_at ASC LIMIT 1`);
    const actorId = userRes.rows[0]!.id;

    const bankId = randomUUID();
    await database.pool.query(
      `INSERT INTO bank_accounts (id, company_id, name, kind, provider, masked_number, branch, gl_account_id, opening_poisha, status, is_principal, created_by)
       VALUES ($1, $2, 'Sec177 Rev Bank', 'BANK', 'Test Bank', '****8888', 'Dhaka', $3, 0, 'ACTIVE', true, $4)`,
      [bankId, coId, accIds.bank!, actorId],
    );

    const seedReversedTdsLiability = async (opts: {
      amountPoisha: bigint;
      origDate: string;
      origPeriodId: string;
      revDate: string;
      revPeriodId: string;
      tag: string;
    }) => {
      const origJId = randomUUID();
      const revJId = randomUUID();
      const billId = randomUUID();
      const payId = randomUUID();
      const allocId = randomUUID();
      const liabId = randomUUID();
      const basePoisha = opts.amountPoisha * 10n;
      const netCashPoisha = basePoisha - opts.amountPoisha;
      await database.pool.query(
        `INSERT INTO journals (
           id, company_id, period_id, document_date, posting_date, source_module,
           narration_en, currency, status, created_by
         ) VALUES ($1,$2,$3,$4,$4,'PURCHASES',$5,'BDT','DRAFT',$6)`,
        [origJId, coId, opts.origPeriodId, opts.origDate, `Orig ${opts.tag}`, actorId],
      );
      await database.pool.query(
        `INSERT INTO journal_lines (company_id, journal_id, line_no, account_id, debit_poisha, credit_poisha)
         VALUES ($1,$2,1,$3,$4,0), ($1,$2,2,$5,0,$4)`,
        [coId, origJId, accIds.serviceExpense!, opts.amountPoisha.toString(), accIds.tdsPayable!],
      );
      await database.pool.query(
        `UPDATE journals SET status = 'POSTED', journal_number = $4, posted_at = now(), posted_by = $3
          WHERE company_id = $1 AND id = $2`,
        [coId, origJId, actorId, `JE-ORIG-${opts.tag}`],
      );
      await database.pool.query(
        `INSERT INTO journals (
           id, company_id, period_id, document_date, posting_date, source_module,
           narration_en, currency, status, reversal_of_journal_id, reversal_reason, created_by
         ) VALUES ($1,$2,$3,$4,$4,'REVERSAL',$5,'BDT','DRAFT',$6,$5,$7)`,
        [revJId, coId, opts.revPeriodId, opts.revDate, `Rev ${opts.tag}`, origJId, actorId],
      );
      await database.pool.query(
        `INSERT INTO journal_lines (company_id, journal_id, line_no, account_id, debit_poisha, credit_poisha)
         VALUES ($1,$2,1,$3,0,$4), ($1,$2,2,$5,$4,0)`,
        [coId, revJId, accIds.serviceExpense!, opts.amountPoisha.toString(), accIds.tdsPayable!],
      );
      await database.pool.query(
        `UPDATE journals SET status = 'POSTED', journal_number = $4, posted_at = now(), posted_by = $3
          WHERE company_id = $1 AND id = $2`,
        [coId, revJId, actorId, `JE-REV-${opts.tag}`],
      );
      await database.pool.query(
        `UPDATE journals
            SET status = 'REVERSED', reversed_by_journal_id = $3, reversed_at = $4::timestamptz,
                reversed_by = $5, reversal_reason = $6
          WHERE company_id = $1 AND id = $2`,
        [coId, origJId, revJId, `${opts.revDate}T10:00:00Z`, actorId, `Rev ${opts.tag}`],
      );
      await database.pool.query(
        `INSERT INTO purchase_documents (
           id, company_id, doc_type, status, document_no, supplier_invoice_no, supplier_invoice_date,
           party_id, doc_date, due_date, narration_en, subtotal_poisha, cost_poisha, gross_poisha,
           vds_poisha, tds_poisha, net_payable_poisha, tax_pack_version, tax_decision_state,
           posted_at, posted_by, created_by
         ) VALUES ($1,$2,'PURCHASE_BILL','POSTED',$3,$4,$5,$6,$5,$5,$7,$8,$8,$8,0,$9,$10,'bd-2026-v1','SUPPORTED',now(),$11,$11)`,
        [
          billId,
          coId,
          `PB-${opts.tag}`,
          `SI-${opts.tag}`,
          opts.origDate,
          supId,
          `Bill ${opts.tag}`,
          basePoisha.toString(),
          opts.amountPoisha.toString(),
          netCashPoisha.toString(),
          actorId,
        ],
      );
      await database.pool.query(
        `INSERT INTO purchase_payments (
           id, company_id, status, payment_number, payment_date, party_id, bank_account_id,
           amount_poisha, vds_poisha, tds_poisha, allocated_poisha, journal_id, idempotency_key,
           created_by, reversed_at, reversed_by, reversal_journal_id
         ) VALUES ($1,$2,'REVERSED',$3,$4,$5,$6,$7,0,$8,$9,$10,$11,$12,$13::timestamptz,$12,$14)`,
        [
          payId,
          coId,
          `PAY-${opts.tag}`,
          opts.origDate,
          supId,
          bankId,
          netCashPoisha.toString(),
          opts.amountPoisha.toString(),
          basePoisha.toString(),
          origJId,
          `pay-${opts.tag}`,
          actorId,
          `${opts.revDate}T10:00:00Z`,
          revJId,
        ],
      );
      await database.pool.query(
        `INSERT INTO purchase_payment_allocations (
           id, company_id, payment_id, document_id, amount_poisha, base_poisha, vds_poisha, tds_poisha, created_by
         ) VALUES ($1,$2,$3,$4,$5,$5,0,$6,$7)`,
        [allocId, coId, payId, billId, basePoisha.toString(), opts.amountPoisha.toString(), actorId],
      );
      await database.pool.query(
        `INSERT INTO purchase_withholding_liabilities (
           id, company_id, source_type, bill_id, payment_id, allocation_id, party_id, tax_type, tax_period,
           base_poisha, rate_bps, amount_poisha, status, journal_id, created_by, reversed_at, reversed_by
         ) VALUES ($1,$2,'PAYMENT',$3,$4,$5,$6,'TDS','2026-06',$7,1000,$8,'REVERSED',$9,$10,$11::timestamptz,$10)`,
        [
          liabId,
          coId,
          billId,
          payId,
          allocId,
          supId,
          basePoisha.toString(),
          opts.amountPoisha.toString(),
          origJId,
          actorId,
          `${opts.revDate}T10:00:00Z`,
        ],
      );
      return billId;
    };

    const billJulyRevId = await seedReversedTdsLiability({
      amountPoisha: 40_000n,
      origDate: '2026-06-25',
      origPeriodId: junePeriod.id,
      revDate: '2026-07-02',
      revPeriodId: julyPeriod.id,
      tag: `JUL-${suffix}`,
    });
    const billJuneRevId = await seedReversedTdsLiability({
      amountPoisha: 15_000n,
      origDate: '2026-06-20',
      origPeriodId: junePeriod.id,
      revDate: '2026-06-28',
      revPeriodId: junePeriod.id,
      tag: `JUN-${suffix}`,
    });

    const genJune = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${coId}/reports/withholding/section177/generate`,
      {
        taxYear: '2025-2026',
        taxPeriod: '2026-06',
      },
    );
    expect(genJune.statusCode, genJune.body).toBe(201);
    const juneReturn = genJune.json().return as {
      totalDeductedPoisha: string;
      lines: Array<{ liabilityId: string | null; tdsAmountPoisha: string }>;
    };
    expect(juneReturn.totalDeductedPoisha).toBe('40000');
    expect(juneReturn.lines.some((l) => l.liabilityId === billJulyRevId && l.tdsAmountPoisha === '40000')).toBe(true);
    expect(juneReturn.lines.some((l) => l.liabilityId === billJuneRevId)).toBe(false);
  });

  it('records immutable issued evidence on Section 177 submit and reproduces the submitted workbook (Card 11)', async () => {
    const suffix = randomUUID().slice(0, 8);
    const coRes = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/organisations/${fixture.organisationId}/companies`,
      {
        legalName: `Card 11 Sec177 ${suffix} Ltd`,
        ...COMPANY_PROFILE,
        email: `s177-c11-${suffix}@example.test`,
      },
    );
    expect(coRes.statusCode, coRes.body).toBe(201);
    const coId = coRes.json().company.id as string;

    const fyRes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/fiscal-years`, {
      startDate: '2026-07-01',
      endDate: '2027-06-30',
    });
    expect(fyRes.statusCode, fyRes.body).toBe(201);
    const sepPeriod = (fyRes.json().fiscalYear.periods as Array<{ id: string; code: string }>).find(
      (p) => p.code === '2026-09',
    )!;

    const controllerMembershipRes = await database.pool.query<{ id: string }>(
      `SELECT id FROM memberships WHERE organisation_id = $1 AND role = 'CONTROLLER' LIMIT 1`,
      [fixture.organisationId],
    );
    if (controllerMembershipRes.rows[0]) {
      await seedCompanyMembership(database.pool, fixture.organisationId, coId, controllerMembershipRes.rows[0].id);
    }

    const actorRes = await database.pool.query<{ id: string }>(`SELECT id FROM users ORDER BY created_at ASC LIMIT 1`);
    const actorId = actorRes.rows[0]!.id;

    const expId = randomUUID();
    const tdsId = randomUUID();
    const apId = randomUUID();
    const bankGlId = randomUUID();
    await database.pool.query(
      `INSERT INTO accounts (id, company_id, code, name_en, account_type, sub_category, ifrs_category, control_subledger, is_active)
       VALUES ($1,$2,'5200','Expense','EXPENSE','OPERATING_EXPENSE','OPERATING','NONE',true),
              ($3,$2,'2140','TDS Payable','LIABILITY','CURRENT_LIABILITY','OPERATING','TDS_PAYABLE',true),
              ($4,$2,'2110','Trade AP','LIABILITY','CURRENT_LIABILITY','OPERATING','AP',true),
              ($5,$2,'1010','Operating Bank','ASSET','CURRENT_ASSET','OPERATING','BANK_MFS',true)`,
      [expId, coId, tdsId, apId, bankGlId],
    );
    const bankId = randomUUID();
    await database.pool.query(
      `INSERT INTO bank_accounts (id, company_id, name, kind, provider, masked_number, branch, gl_account_id, opening_poisha, status, is_principal, created_by)
       VALUES ($1,$2,'Sec177 Bank','BANK','Test Bank','****1177','Dhaka',$3,0,'ACTIVE',true,$4)`,
      [bankId, coId, bankGlId, actorId],
    );
    const supId = randomUUID();
    await database.pool.query(
      `INSERT INTO parties (id, company_id, type, code, name_en, tin, status)
       VALUES ($1,$2,'SUPPLIER',$3,'Card 11 Supplier','123456789012','ACTIVE')`,
      [supId, coId, `SUP-${suffix}`],
    );
    const journalId = randomUUID();
    await database.pool.query(
      `INSERT INTO journals (
         id, company_id, period_id, document_date, posting_date, source_module,
         narration_en, currency, status, created_by
       ) VALUES ($1,$2,$3,'2026-09-15','2026-09-15','PURCHASES',$4,'BDT','DRAFT',$5)`,
      [journalId, coId, sepPeriod.id, `Card 11 Sec177 ${suffix}`, actorId],
    );
    await database.pool.query(
      `INSERT INTO journal_lines (company_id, journal_id, line_no, account_id, debit_poisha, credit_poisha)
       VALUES ($1,$2,1,$3,50000,0), ($1,$2,2,$4,0,50000)`,
      [coId, journalId, expId, tdsId],
    );
    await database.pool.query(
      `UPDATE journals SET status = 'POSTED', journal_number = $3, posted_at = now(), posted_by = $4
        WHERE company_id = $1 AND id = $2`,
      [coId, journalId, `JE-S177-${suffix}`, actorId],
    );
    const billId = randomUUID();
    await database.pool.query(
      `INSERT INTO purchase_documents (
         id, company_id, doc_type, status, document_no, supplier_invoice_no, supplier_invoice_date,
         party_id, doc_date, due_date, narration_en, subtotal_poisha, cost_poisha, gross_poisha,
         vds_poisha, tds_poisha, net_payable_poisha, tax_pack_version, tax_decision_state,
         posted_at, posted_by, created_by
       ) VALUES ($1,$2,'PURCHASE_BILL','POSTED',$3,$4,'2026-09-15',$5,'2026-09-15','2026-09-15',$6,500000,500000,500000,0,50000,450000,'bd-2026-v1','SUPPORTED',now(),$7,$7)`,
      [billId, coId, `PB-${suffix}`, `SI-${suffix}`, supId, `Bill ${suffix}`, actorId],
    );
    const payId = randomUUID();
    await database.pool.query(
      `INSERT INTO purchase_payments (
         id, company_id, status, payment_number, payment_date, party_id, bank_account_id,
         amount_poisha, vds_poisha, tds_poisha, allocated_poisha, journal_id, idempotency_key, created_by
       ) VALUES ($1,$2,'POSTED',$3,'2026-09-15',$4,$5,450000,0,50000,500000,$6,$7,$8)`,
      [payId, coId, `PAY-${suffix}`, supId, bankId, journalId, `pay-${suffix}`, actorId],
    );
    const allocId = randomUUID();
    await database.pool.query(
      `INSERT INTO purchase_payment_allocations (
         id, company_id, payment_id, document_id, amount_poisha, base_poisha, vds_poisha, tds_poisha, created_by
       ) VALUES ($1,$2,$3,$4,500000,500000,0,50000,$5)`,
      [allocId, coId, payId, billId, actorId],
    );
    await database.pool.query(
      `INSERT INTO purchase_withholding_liabilities (
         id, company_id, source_type, bill_id, payment_id, allocation_id, party_id, tax_type, tax_period,
         base_poisha, rate_bps, amount_poisha, status, journal_id, created_by
       ) VALUES ($1,$2,'PAYMENT',$3,$4,$5,$6,'TDS','2026-09',500000,1000,50000,'PENDING',$7,$8)`,
      [randomUUID(), coId, billId, payId, allocId, supId, journalId, actorId],
    );

    const genRes = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${coId}/reports/withholding/section177/generate`,
      { taxYear: '2026-2027', taxPeriod: '2026-09' },
    );
    expect(genRes.statusCode, genRes.body).toBe(201);
    const returnId = genRes.json().return.id as string;

    const verifyRes = await authed(
      app,
      fixture.controllerCookies,
      'POST',
      `/api/v1/companies/${coId}/reports/withholding/section177/${returnId}/verify`,
    );
    expect(verifyRes.statusCode, verifyRes.body).toBe(200);

    const submitRes = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${coId}/reports/withholding/section177/${returnId}/submit`,
      { submissionAckNumber: `ACK-${suffix}` },
    );
    expect(submitRes.statusCode, submitRes.body).toBe(200);
    const issued = submitRes.json().issuedVersion as {
      versionId: string;
      versionNumber: number;
      templateVersion: string;
      reviewStatus: string;
      snapshotSha256: string;
    };
    expect(issued.versionNumber).toBe(1);
    expect(issued.templateVersion).toBe('bd-section-177-internal-v2');
    expect(issued.reviewStatus).toBe('PENDING_TAX_COUNSEL');

    const dlRes = await authed(
      app,
      fixture.ownerCookies,
      'GET',
      `/api/v1/companies/${coId}/reports/issued/${issued.versionId}/download`,
    );
    expect(dlRes.statusCode, dlRes.body).toBe(200);
    expect(dlRes.headers['x-report-snapshot-sha256']).toBe(issued.snapshotSha256);

    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(dlRes.rawPayload as unknown as Parameters<typeof wb.xlsx.load>[0]);
    const summaryText = JSON.stringify(wb.getWorksheet('Summary')?.getSheetValues() ?? []);
    expect(summaryText).toContain('bd-section-177-internal-v2');
    expect(summaryText).toContain('500');
    expect(sepPeriod.code).toBe('2026-09');
  });

  it('reproduces identical Section 177 issued workbook and SHA-256 digests across privileged and non-PII users after live DB edits (Phase 00 Task 5)', async () => {
    const suffix = randomUUID().slice(0, 8);
    const coRes = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/organisations/${fixture.organisationId}/companies`,
      {
        legalName: `Sec177 Parity ${suffix} Ltd`,
        ...COMPANY_PROFILE,
        email: `s177-parity-${suffix}@example.test`,
      },
    );
    expect(coRes.statusCode, coRes.body).toBe(201);
    const coId = coRes.json().company.id as string;

    const fyRes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/fiscal-years`, {
      startDate: '2026-07-01',
      endDate: '2027-06-30',
    });
    expect(fyRes.statusCode, fyRes.body).toBe(201);
    const sepPeriod = (fyRes.json().fiscalYear.periods as Array<{ id: string; code: string }>).find(
      (p) => p.code === '2026-09',
    )!;

    const membershipsRes = await database.pool.query<{ id: string; role: string }>(
      `SELECT id, role FROM memberships WHERE organisation_id = $1 AND role IN ('CONTROLLER', 'ACCOUNTANT')`,
      [fixture.organisationId],
    );
    for (const m of membershipsRes.rows) {
      await seedCompanyMembership(database.pool, fixture.organisationId, coId, m.id);
    }

    const actorRes = await database.pool.query<{ id: string }>(`SELECT id FROM users ORDER BY created_at ASC LIMIT 1`);
    const actorId = actorRes.rows[0]!.id;

    const expId = randomUUID();
    const tdsId = randomUUID();
    const apId = randomUUID();
    const bankGlId = randomUUID();
    await database.pool.query(
      `INSERT INTO accounts (id, company_id, code, name_en, account_type, sub_category, ifrs_category, control_subledger, is_active)
       VALUES ($1,$2,'5200','Expense','EXPENSE','OPERATING_EXPENSE','OPERATING','NONE',true),
              ($3,$2,'2140','TDS Payable','LIABILITY','CURRENT_LIABILITY','OPERATING','TDS_PAYABLE',true),
              ($4,$2,'2110','Trade AP','LIABILITY','CURRENT_LIABILITY','OPERATING','AP',true),
              ($5,$2,'1010','Operating Bank','ASSET','CURRENT_ASSET','OPERATING','BANK_MFS',true)`,
      [expId, coId, tdsId, apId, bankGlId],
    );
    const bankId = randomUUID();
    await database.pool.query(
      `INSERT INTO bank_accounts (id, company_id, name, kind, provider, masked_number, branch, gl_account_id, opening_poisha, status, is_principal, created_by)
       VALUES ($1,$2,'Parity Bank','BANK','Test Bank','****2277','Dhaka',$3,0,'ACTIVE',true,$4)`,
      [bankId, coId, bankGlId, actorId],
    );
    const supId = randomUUID();
    await database.pool.query(
      `INSERT INTO parties (id, company_id, type, code, name_en, tin, status)
       VALUES ($1,$2,'SUPPLIER',$3,'Original Immutable Vendor','123456789012','ACTIVE')`,
      [supId, coId, `SUP-PAR-${suffix}`],
    );

    const journalId = randomUUID();
    await database.pool.query(
      `INSERT INTO journals (
         id, company_id, period_id, document_date, posting_date, source_module,
         narration_en, currency, status, created_by
       ) VALUES ($1,$2,$3,'2026-09-15','2026-09-15','PURCHASES',$4,'BDT','DRAFT',$5)`,
      [journalId, coId, sepPeriod.id, `Sec177 Parity ${suffix}`, actorId],
    );
    await database.pool.query(
      `INSERT INTO journal_lines (company_id, journal_id, line_no, account_id, debit_poisha, credit_poisha)
       VALUES ($1,$2,1,$3,50000,0), ($1,$2,2,$4,0,50000)`,
      [coId, journalId, expId, tdsId],
    );
    await database.pool.query(
      `UPDATE journals SET status = 'POSTED', journal_number = $3, posted_at = now(), posted_by = $4
        WHERE company_id = $1 AND id = $2`,
      [coId, journalId, `JE-PAR-${suffix}`, actorId],
    );
    const billId = randomUUID();
    await database.pool.query(
      `INSERT INTO purchase_documents (
         id, company_id, doc_type, status, document_no, supplier_invoice_no, supplier_invoice_date,
         party_id, doc_date, due_date, narration_en, subtotal_poisha, cost_poisha, gross_poisha,
         vds_poisha, tds_poisha, net_payable_poisha, tax_pack_version, tax_decision_state,
         posted_at, posted_by, created_by
       ) VALUES ($1,$2,'PURCHASE_BILL','POSTED',$3,$4,'2026-09-15',$5,'2026-09-15','2026-09-15',$6,500000,500000,500000,0,50000,450000,'bd-2026-v1','SUPPORTED',now(),$7,$7)`,
      [billId, coId, `PB-PAR-${suffix}`, `SI-PAR-${suffix}`, supId, `Bill Parity ${suffix}`, actorId],
    );
    const payId = randomUUID();
    await database.pool.query(
      `INSERT INTO purchase_payments (
         id, company_id, status, payment_number, payment_date, party_id, bank_account_id,
         amount_poisha, vds_poisha, tds_poisha, allocated_poisha, journal_id, idempotency_key, created_by
       ) VALUES ($1,$2,'POSTED',$3,'2026-09-15',$4,$5,450000,0,50000,500000,$6,$7,$8)`,
      [payId, coId, `PAY-PAR-${suffix}`, supId, bankId, journalId, `pay-par-${suffix}`, actorId],
    );
    const allocId = randomUUID();
    await database.pool.query(
      `INSERT INTO purchase_payment_allocations (
         id, company_id, payment_id, document_id, amount_poisha, base_poisha, vds_poisha, tds_poisha, created_by
       ) VALUES ($1,$2,$3,$4,500000,500000,0,50000,$5)`,
      [allocId, coId, payId, billId, actorId],
    );
    await database.pool.query(
      `INSERT INTO purchase_withholding_liabilities (
         id, company_id, source_type, bill_id, payment_id, allocation_id, party_id, tax_type, tax_period,
         base_poisha, rate_bps, amount_poisha, status, journal_id, created_by
       ) VALUES ($1,$2,'PAYMENT',$3,$4,$5,$6,'TDS','2026-09',500000,1000,50000,'PENDING',$7,$8)`,
      [randomUUID(), coId, billId, payId, allocId, supId, journalId, actorId],
    );

    // Also include a posted Schedule A salary withholding line with employee PII
    const empRes = await database.pool.query<{ id: string }>(
      `INSERT INTO payroll_employees (
         company_id, employee_code, name_en, worker_classification, joining_date,
         basic_salary_poisha, hra_poisha, medical_poisha, conveyance_poisha,
         pf_enrolled, pf_rate_bps, payment_channel, bank_name, bank_account_number, bank_routing_number, etin, status
       ) VALUES (
         $1, $2, 'Confidential Employee Alpha', 'PERMANENT', '2026-01-01',
         6000000, 2000000, 500000, 500000, false, 0, 'BANK', 'Test Bank', '1234567890', '060261726', '999888777666', 'ACTIVE'
       ) RETURNING id`,
      [coId, `EMP-${suffix}`],
    );
    const employeeId = empRes.rows[0]!.id;
    const payrollRunRes = await database.pool.query<{ id: string }>(
      `INSERT INTO payroll_runs (
         company_id, period_id, batch_date, total_basic_poisha, total_gross_poisha,
         net_payable_poisha, status, created_by
       ) VALUES ($1, $2, '2026-09-30', 6000000, 9000000, 8750000, 'POSTED', $3) RETURNING id`,
      [coId, sepPeriod.id, actorId],
    );
    await database.pool.query(
      `INSERT INTO payroll_run_lines (
         company_id, run_id, employee_id, basic_poisha, hra_poisha, medical_poisha,
         conveyance_poisha, gross_pay_poisha, tds_poisha, pf_employee_poisha, pf_employer_poisha, net_pay_poisha
       ) VALUES ($1, $2, $3, 6000000, 2000000, 500000, 500000, 9000000, 250000, 0, 0, 8750000)`,
      [coId, payrollRunRes.rows[0]!.id, employeeId],
    );

    const genRes = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${coId}/reports/withholding/section177/generate`,
      { taxYear: '2026-2027', taxPeriod: '2026-09' },
    );
    expect(genRes.statusCode, genRes.body).toBe(201);
    const returnId = genRes.json().return.id as string;

    const verifyRes = await authed(
      app,
      fixture.controllerCookies,
      'POST',
      `/api/v1/companies/${coId}/reports/withholding/section177/${returnId}/verify`,
    );
    expect(verifyRes.statusCode, verifyRes.body).toBe(200);

    const submitRes = await authed(
      app,
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${coId}/reports/withholding/section177/${returnId}/submit`,
      { submissionAckNumber: `ACK-PAR-${suffix}` },
    );
    expect(submitRes.statusCode, submitRes.body).toBe(200);
    const issued = submitRes.json().issuedVersion as {
      versionId: string;
      snapshotSha256: string;
      artifactSha256: string;
    };

    // Mutate live DB records after submission
    await database.pool.query(
      `UPDATE parties SET name_en = 'Mutated Live Vendor', tin = '000000000000' WHERE company_id = $1 AND id = $2`,
      [coId, supId],
    );
    await database.pool.query(
      `UPDATE withholding_tax_returns SET total_tds_deducted_poisha = 999999, submission_ack_number = 'ACK-MUTATED' WHERE company_id = $1 AND id = $2`,
      [coId, returnId],
    );
    await database.pool.query(
      `UPDATE withholding_return_lines SET deductee_name = 'Mutated Line Name', tds_amount_poisha = 999999 WHERE company_id = $1 AND return_id = $2`,
      [coId, returnId],
    );
    await database.pool.query(
      `UPDATE payroll_employees SET name_en = 'Mutated Employee Name', etin = '111222333444' WHERE company_id = $1 AND id = $2`,
      [coId, employeeId],
    );

    // Wait > 2s to cross DOS ZIP 2-second mtime boundary
    await new Promise((resolve) => setTimeout(resolve, 2100));

    const { createHash } = await import('node:crypto');
    const ExcelJS = (await import('exceljs')).default;

    for (const [label, cookies] of [
      ['OWNER (VIEW_PAYROLL_PII)', fixture.ownerCookies],
      ['ACCOUNTANT (non-PII)', fixture.accountantCookies],
    ] as const) {
      const dlRes = await authed(
        app,
        cookies,
        'GET',
        `/api/v1/companies/${coId}/reports/issued/${issued.versionId}/download`,
      );
      expect(dlRes.statusCode, `${label}: ${dlRes.body}`).toBe(200);
      expect(dlRes.headers['x-report-snapshot-sha256'], label).toBe(issued.snapshotSha256);
      expect(dlRes.headers['x-report-original-artifact-sha256'], label).toBe(issued.artifactSha256);
      expect(dlRes.headers['x-report-artifact-sha256'], label).toBe(issued.artifactSha256);

      const downloadedSha = createHash('sha256').update(dlRes.rawPayload).digest('hex');
      expect(downloadedSha, label).toBe(issued.artifactSha256);

      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(dlRes.rawPayload as unknown as Parameters<typeof wb.xlsx.load>[0]);
      const allText = wb.worksheets.map((ws) => JSON.stringify(ws.getSheetValues())).join('\n');
      expect(allText, label).toContain('Original Immutable Vendor');
      expect(allText, label).toContain('123456789012');
      expect(allText, label).toContain('Aggregated Employee Salaries');
      expect(allText, label).not.toContain('Mutated Live Vendor');
      expect(allText, label).not.toContain('Mutated Line Name');
      expect(allText, label).not.toContain('2099-2100');
      expect(allText, label).not.toContain('9999.99');
      expect(allText, label).not.toContain('Confidential Employee Alpha');
      expect(allText, label).not.toContain('999888777666');
      expect(allText, label).not.toContain('Mutated Employee Name');
    }
  });
});
