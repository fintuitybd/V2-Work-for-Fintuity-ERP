import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { runWithTenantAsyncContext, withTenantContext, wrapPoolWithTenantContext } from '../../src/db/transaction.ts';
import { createLogger } from '../../src/logger.ts';
import { migrateUp } from '../../src/migrations/runner.ts';
import { getDashboardSnapshot } from '../../src/reports/dashboardSnapshotService.ts';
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
  tin: '123456789012',
  bin: '123456789-0101',
  rjscNo: 'C-12345/2026',
  address: 'House 12, Road 5, Banani, Dhaka 1213',
  phone: '+8801700000000',
  email: 'finance@example.test',
  reportingFramework: 'IFRS_FOR_SMES_BFRS',
};

const ACCOUNTS = [
  {
    key: 'bank',
    code: '1010',
    nameEn: 'Main bank',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    controlSubledger: 'BANK_MFS',
  },
  {
    key: 'ar',
    code: '1200',
    nameEn: 'Trade receivables',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    controlSubledger: 'AR',
  },
  {
    key: 'inputVat',
    code: '1140',
    nameEn: 'Input VAT',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    controlSubledger: 'VAT_CURRENT_ACCOUNT',
  },
  {
    key: 'ap',
    code: '2110',
    nameEn: 'Trade payables',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    controlSubledger: 'AP',
  },
  {
    key: 'outputVat',
    code: '2120',
    nameEn: 'Output VAT',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    controlSubledger: 'NONE',
  },
  {
    key: 'vdsPayable',
    code: '2130',
    nameEn: 'VDS payable',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    controlSubledger: 'VDS_PAYABLE',
  },
  {
    key: 'tdsPayable',
    code: '2140',
    nameEn: 'TDS payable',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    controlSubledger: 'TDS_PAYABLE',
  },
  {
    key: 'reverseCharge',
    code: '2150',
    nameEn: 'Reverse charge VAT',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    controlSubledger: 'NONE',
  },
  {
    key: 'capital',
    code: '3010',
    nameEn: 'Share capital',
    accountType: 'EQUITY',
    subCategory: 'EQUITY_CAPITAL',
    controlSubledger: 'NONE',
  },
  {
    key: 'revenue',
    code: '4010',
    nameEn: 'Service revenue',
    accountType: 'REVENUE',
    subCategory: 'OPERATING_REVENUE',
    controlSubledger: 'NONE',
  },
  {
    key: 'expense',
    code: '5010',
    nameEn: 'Operating expense',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    controlSubledger: 'NONE',
  },
] as const;

describe.skipIf(!databaseAvailable)('Phase 02 /dashboard/snapshot API & service', () => {
  let database: TestDatabase;
  let app: AppInstance;
  let smeApp: AppInstance;
  let organisationId: string;
  let companyId: string;
  let emptyCompanyId: string;
  let ownerId: string;
  let ownerCookies: AuthCookies;
  let accountantCookies: AuthCookies;
  let operatorCookies: AuthCookies;
  let payrollCookies: AuthCookies;
  let otherOwnerCookies: AuthCookies;
  let accounts: Record<string, { id: string; code: string }>;
  let periods: Array<{ id: string; code: string; startDate: string; endDate: string }>;
  let branchId: string;
  let bankAccountId: string;
  let customerId: string;
  let supplierId: string;
  let serviceItemId: string;
  let fiscalYearId: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    await migrateUp({ pool: database.pool, nodeEnv: 'test' });
    const config = testConfig(database.url, { AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000' });
    app = await buildApp({ config, pool: database.pool, logger: createLogger(config) });
    const smeConfig = testConfig(database.url, {
      AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000',
      PILOT_SCOPE_PROFILE: 'service_sme',
    });
    smeApp = await buildApp({ config: smeConfig, pool: database.pool, logger: createLogger(smeConfig) });

    const suffix = randomUUID().slice(0, 8);
    organisationId = await seedOrganisation(database.pool, `Snapshot Org ${suffix}`);
    const otherOrgId = await seedOrganisation(database.pool, `Other Org ${suffix}`);

    const ownerEmail = `owner-${suffix}@example.test`;
    const accountantEmail = `accountant-${suffix}@example.test`;
    const operatorEmail = `operator-${suffix}@example.test`;
    const payrollEmail = `payroll-${suffix}@example.test`;
    const otherEmail = `other-${suffix}@example.test`;

    ownerId = await seedUser(database.pool, { email: ownerEmail, name: 'Owner' });
    const accountantId = await seedUser(database.pool, { email: accountantEmail, name: 'Accountant' });
    const operatorId = await seedUser(database.pool, { email: operatorEmail, name: 'Operator' });
    const payrollId = await seedUser(database.pool, { email: payrollEmail, name: 'Payroll' });
    const otherUserId = await seedUser(database.pool, { email: otherEmail, name: 'Other' });

    await seedMembership(database.pool, organisationId, ownerId, 'OWNER');
    const accountantMembership = await seedMembership(database.pool, organisationId, accountantId, 'ACCOUNTANT');
    const operatorMembership = await seedMembership(database.pool, organisationId, operatorId, 'OPERATOR');
    const payrollMembership = await seedMembership(database.pool, organisationId, payrollId, 'PAYROLL_OPERATOR');
    await seedMembership(database.pool, otherOrgId, otherUserId, 'OWNER');

    ownerCookies = (await login(app, ownerEmail)).cookies;
    accountantCookies = (await login(app, accountantEmail)).cookies;
    operatorCookies = (await login(app, operatorEmail)).cookies;
    payrollCookies = (await login(app, payrollEmail)).cookies;
    otherOwnerCookies = (await login(app, otherEmail)).cookies;

    const c1 = await authed(app, ownerCookies, 'POST', `/api/v1/organisations/${organisationId}/companies`, {
      legalName: `Snapshot Main ${suffix} Ltd`,
      ...COMPANY_PROFILE,
    });
    expect(c1.statusCode, c1.body).toBe(201);
    companyId = c1.json().company.id;

    const c2 = await authed(app, ownerCookies, 'POST', `/api/v1/organisations/${organisationId}/companies`, {
      legalName: `Snapshot Empty ${suffix} Ltd`,
      ...COMPANY_PROFILE,
    });
    expect(c2.statusCode, c2.body).toBe(201);
    emptyCompanyId = c2.json().company.id;

    const cOther = await authed(app, otherOwnerCookies, 'POST', `/api/v1/organisations/${otherOrgId}/companies`, {
      legalName: `Other Tenant ${suffix} Ltd`,
      ...COMPANY_PROFILE,
    });
    expect(cOther.statusCode, cOther.body).toBe(201);

    await seedCompanyMembership(database.pool, organisationId, companyId, accountantMembership);
    await seedCompanyMembership(database.pool, organisationId, companyId, operatorMembership);
    await seedCompanyMembership(database.pool, organisationId, companyId, payrollMembership);

    const fyRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/fiscal-years`, {
      startDate: '2026-07-01',
      endDate: '2027-06-30',
    });
    expect(fyRes.statusCode, fyRes.body).toBe(201);
    fiscalYearId = fyRes.json().fiscalYear.id;
    periods = fyRes.json().fiscalYear.periods;

    accounts = {};
    for (const acc of ACCOUNTS) {
      const res = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/accounts`, {
        code: acc.code,
        nameEn: acc.nameEn,
        accountType: acc.accountType,
        subCategory: acc.subCategory,
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger: acc.controlSubledger,
        taxMapping: {},
        isActive: true,
      });
      expect(res.statusCode, res.body).toBe(201);
      accounts[acc.key] = { id: res.json().account.id, code: res.json().account.code };
    }

    const brRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/branches`, {
      code: 'HQ',
      nameEn: 'Head Office',
      isPrincipal: true,
    });
    expect(brRes.statusCode, brRes.body).toBe(201);
    branchId = brRes.json().branch.id;

    const bankRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/bank-accounts`, {
      name: 'Main Bank',
      kind: 'BANK',
      provider: 'BRAC Bank',
      maskedNumber: '****1010',
      branch: 'Banani',
      glAccountId: accounts.bank!.id,
      openingBalance: '0.00',
      isPrincipal: true,
    });
    expect(bankRes.statusCode, bankRes.body).toBe(201);
    bankAccountId = bankRes.json().bankAccount.id;

    const custRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/parties`, {
      code: 'CUST-1',
      nameEn: 'Alpha Customer',
      type: 'CUSTOMER',
      creditDays: 15,
      creditLimit: '1000000.00',
    });
    expect(custRes.statusCode, custRes.body).toBe(201);
    customerId = custRes.json().party.id;

    const supRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/parties`, {
      code: 'SUP-1',
      nameEn: 'Beta Supplier',
      type: 'SUPPLIER',
      tin: '123456789012',
      creditDays: 15,
      creditLimit: '1000000.00',
    });
    expect(supRes.statusCode, supRes.body).toBe(201);
    supplierId = supRes.json().party.id;

    const itemRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/items`, {
      sku: 'SVC-CONSULT',
      nameEn: 'Consulting',
      unit: 'job',
      isStockItem: false,
      defaultTaxCategory: 'EXEMPT',
    });
    expect(itemRes.statusCode, itemRes.body).toBe(201);
    serviceItemId = itemRes.json().item.id;

    // Approve tax policies so sales & purchase posting work cleanly
    const salesPolicy = await authed(
      app,
      ownerCookies,
      'POST',
      `/api/v1/companies/${companyId}/sales/tax-policy/approval`,
      {
        reviewerName: 'Tax Reviewer',
        reviewerQualification: 'FCA',
        sourceReference: 'Engagement 2026',
        reviewedAt: '2026-07-01',
        arControlAccountId: accounts.ar!.id,
        outputVatAccountId: accounts.outputVat!.id,
        rulePackVersion: 'bd-2026-v1',
      },
    );
    expect(salesPolicy.statusCode, salesPolicy.body).toBe(200);

    const purchasePolicy = await authed(
      app,
      ownerCookies,
      'POST',
      `/api/v1/companies/${companyId}/purchases/tax-policy/approval`,
      {
        reviewerName: 'Tax Reviewer',
        reviewerQualification: 'FCA',
        sourceReference: 'Engagement 2026',
        reviewedAt: '2026-07-01',
        inputVatAccountId: accounts.inputVat!.id,
        vdsPayableAccountId: accounts.vdsPayable!.id,
        tdsPayableAccountId: accounts.tdsPayable!.id,
        reverseChargePayableAccountId: accounts.reverseCharge!.id,
        rulePackVersion: 'bd-2026-v1',
      },
    );
    expect(purchasePolicy.statusCode, purchasePolicy.body).toBe(200);

    // 1. Post prior-month cash journal (2026-07-10: DR Bank 100000.00, CR Capital 100000.00)
    const j1 = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/journals`, {
      date: '2026-07-10',
      narration: 'Capital injection',
      lines: [
        { accountId: accounts.bank!.id, debit: '100000.00', credit: '0' },
        { accountId: accounts.capital!.id, debit: '0', credit: '100000.00' },
      ],
    });
    expect(j1.statusCode, j1.body).toBe(201);
    const j1Id = j1.json().journal.id as string;
    expect(
      (await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/journals/${j1Id}/submit`)).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/companies/${companyId}/journals/${j1Id}/post`,
          headers: { ...authHeaders(ownerCookies), 'idempotency-key': randomUUID() },
        })
      ).statusCode,
    ).toBe(200);

    // 2. Post current-month cash journal (2026-08-05: DR Bank 25000.00, CR Revenue 25000.00)
    const j2 = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/journals`, {
      date: '2026-08-05',
      narration: 'Cash consulting receipt',
      lines: [
        { accountId: accounts.bank!.id, debit: '25000.00', credit: '0' },
        { accountId: accounts.revenue!.id, debit: '0', credit: '25000.00' },
      ],
    });
    expect(j2.statusCode, j2.body).toBe(201);
    const j2Id = j2.json().journal.id as string;
    expect(
      (await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/journals/${j2Id}/submit`)).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/companies/${companyId}/journals/${j2Id}/post`,
          headers: { ...authHeaders(ownerCookies), 'idempotency-key': randomUUID() },
        })
      ).statusCode,
    ).toBe(200);

    // 3. Create 1 SUBMITTED manual journal (pending approval)
    const jPending = await authed(app, accountantCookies, 'POST', `/api/v1/companies/${companyId}/journals`, {
      date: '2026-08-12',
      narration: 'Pending accrual',
      lines: [
        { accountId: accounts.expense!.id, debit: '1000.00', credit: '0' },
        { accountId: accounts.ap!.id, debit: '0', credit: '1000.00' },
      ],
    });
    expect(jPending.statusCode, jPending.body).toBe(201);
    expect(
      (
        await authed(
          app,
          accountantCookies,
          'POST',
          `/api/v1/companies/${companyId}/journals/${jPending.json().journal.id}/submit`,
        )
      ).statusCode,
    ).toBe(200);

    // 4. Sales invoices: one overdue (dueDate 2026-08-10, 3000.00) + one current (dueDate 2026-08-25, 2000.00)
    const invOverdue = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${companyId}/sales/documents`,
      headers: { ...authHeaders(ownerCookies), 'idempotency-key': randomUUID() },
      payload: {
        docType: 'SALES_INVOICE',
        partyId: customerId,
        branchId,
        docDate: '2026-08-01',
        dueDate: '2026-08-10',
        paymentTermsDays: 9,
        narrationEn: 'Overdue invoice',
        lines: [
          {
            itemId: serviceItemId,
            descriptionEn: 'Consulting',
            quantity: '1.0000',
            unit: 'job',
            unitPrice: '3000.00',
            discount: '0.00',
            taxCategory: 'EXEMPT',
            revenueAccountId: accounts.revenue!.id,
            warehouseId: null,
          },
        ],
      },
    });
    expect(invOverdue.statusCode, invOverdue.body).toBe(201);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/companies/${companyId}/sales/documents/${invOverdue.json().document.id}/post`,
          headers: { ...authHeaders(ownerCookies), 'idempotency-key': randomUUID() },
        })
      ).statusCode,
    ).toBe(200);

    const invCurrent = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${companyId}/sales/documents`,
      headers: { ...authHeaders(ownerCookies), 'idempotency-key': randomUUID() },
      payload: {
        docType: 'SALES_INVOICE',
        partyId: customerId,
        branchId,
        docDate: '2026-08-12',
        dueDate: '2026-08-25',
        paymentTermsDays: 13,
        narrationEn: 'Current invoice',
        lines: [
          {
            itemId: serviceItemId,
            descriptionEn: 'Consulting',
            quantity: '1.0000',
            unit: 'job',
            unitPrice: '2000.00',
            discount: '0.00',
            taxCategory: 'EXEMPT',
            revenueAccountId: accounts.revenue!.id,
            warehouseId: null,
          },
        ],
      },
    });
    expect(invCurrent.statusCode, invCurrent.body).toBe(201);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/companies/${companyId}/sales/documents/${invCurrent.json().document.id}/post`,
          headers: { ...authHeaders(ownerCookies), 'idempotency-key': randomUUID() },
        })
      ).statusCode,
    ).toBe(200);

    // 5. Purchase bills: one due within 7 days of 2026-08-15 (2026-08-20, 4000.00), one due later (2026-09-10, 6000.00)
    const billSoon = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${companyId}/purchases/documents`,
      headers: { ...authHeaders(ownerCookies), 'idempotency-key': randomUUID() },
      payload: {
        docType: 'PURCHASE_BILL',
        partyId: supplierId,
        branchId,
        docDate: '2026-08-05',
        dueDate: '2026-08-20',
        paymentTermsDays: 15,
        supplierInvoiceNo: `SUP-${randomUUID().slice(0, 6)}`,
        supplierInvoiceDate: '2026-08-05',
        attachmentReference: 'bill-soon.pdf',
        narrationEn: 'Due this week bill',
        paymentMethod: 'BANK',
        supplierTinMissing: false,
        vdsApplicable: false,
        tdsNature: 'NONE',
        lines: [
          {
            itemId: serviceItemId,
            descriptionEn: 'Service fee',
            quantity: '1.0000',
            unit: 'job',
            unitPrice: '4000.00',
            discount: '0.00',
            taxCategory: 'EXEMPT',
            accountId: accounts.expense!.id,
            warehouseId: null,
          },
        ],
      },
    });
    expect(billSoon.statusCode, billSoon.body).toBe(201);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/companies/${companyId}/purchases/documents/${billSoon.json().document.id}/post`,
          headers: { ...authHeaders(ownerCookies), 'idempotency-key': randomUUID() },
        })
      ).statusCode,
    ).toBe(200);

    const billLater = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${companyId}/purchases/documents`,
      headers: { ...authHeaders(ownerCookies), 'idempotency-key': randomUUID() },
      payload: {
        docType: 'PURCHASE_BILL',
        partyId: supplierId,
        branchId,
        docDate: '2026-08-10',
        dueDate: '2026-09-10',
        paymentTermsDays: 31,
        supplierInvoiceNo: `SUP-${randomUUID().slice(0, 6)}`,
        supplierInvoiceDate: '2026-08-10',
        attachmentReference: 'bill-later.pdf',
        narrationEn: 'Later bill',
        paymentMethod: 'BANK',
        supplierTinMissing: false,
        vdsApplicable: false,
        tdsNature: 'NONE',
        lines: [
          {
            itemId: serviceItemId,
            descriptionEn: 'Service fee',
            quantity: '1.0000',
            unit: 'job',
            unitPrice: '6000.00',
            discount: '0.00',
            taxCategory: 'EXEMPT',
            accountId: accounts.expense!.id,
            warehouseId: null,
          },
        ],
      },
    });
    expect(billLater.statusCode, billLater.body).toBe(201);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/companies/${companyId}/purchases/documents/${billLater.json().document.id}/post`,
          headers: { ...authHeaders(ownerCookies), 'idempotency-key': randomUUID() },
        })
      ).statusCode,
    ).toBe(200);

    // 6. Bank statement with 2 UNMATCHED lines
    const csv = [
      'date,description,reference,debit,credit,balance',
      '2026-08-11,Deposit 1,REF-1,0,5000.00,5000.00',
      '2026-08-12,Fee 1,REF-2,150.00,0,4850.00',
    ].join('\n');
    const imp = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${companyId}/bank-accounts/${bankAccountId}/statements/import`,
      headers: { ...authHeaders(ownerCookies), 'idempotency-key': randomUUID() },
      payload: { content: csv, sourceFileName: 'aug.csv', sourceMimeType: 'text/csv' },
    });
    expect(imp.statusCode, imp.body).toBe(201);

    // 7. Seed 1 PENDING purchase_payment_approval_request, 1 SUBMITTED close_run for 2026-08, and compliance events
    const augPeriod = periods.find((p) => p.code === '2026-08')!;
    const checklist = [
      { key: 'TB', passed: true, applicable: true },
      { key: 'AR', passed: true, applicable: true },
      { key: 'AP', passed: false, applicable: true },
      { key: 'INV', passed: false, applicable: false },
    ];
    await withTenantContext(database.pool, { companyId, organisationId }, async (client) => {
      await client.query(
        `INSERT INTO purchase_payment_approval_requests
           (company_id, status, request_json, cash_poisha, requested_by, idempotency_key)
         VALUES ($1, 'PENDING', '{}'::jsonb, 150000, $2, $3)`,
        [companyId, ownerId, `pay-req-${randomUUID()}`],
      );

      await client.query(
        `INSERT INTO close_runs
           (company_id, period_id, status, prepared_by, submitted_by, submitted_at, evidence_reference, checklist_json)
         VALUES ($1, $2, 'SUBMITTED', $3, $3, now(), 'CLOSE-EVIDENCE-2026-08', $4::jsonb)`,
        [companyId, augPeriod.id, ownerId, JSON.stringify(checklist)],
      );

      await client.query(
        `INSERT INTO compliance_calendar_events
           (company_id, period_id, fiscal_year_id, title_en, title_bn, statutory_body, category, statutory_deadline, adjusted_deadline, status)
         VALUES
           ($1, $2, $3, 'VAT 9.1 Aug', 'ভ্যাট ৯.১', 'NBR_VAT', 'VAT_91', '2026-08-20', '2026-08-20', 'PENDING'),
           ($1, $2, $3, 'TDS Monthly', 'টিডিএস', 'NBR_TAX', 'TDS_MONTHLY', '2026-09-10', '2026-09-10', 'OVERDUE'),
           ($1, $2, $3, 'VDS Filed', 'ভিডিএস', 'NBR_VAT', 'VDS_DEPOSIT', '2026-08-25', '2026-08-25', 'FILED'),
           ($1, $2, $3, 'Annual Tax Later', 'বার্ষিক কর', 'NBR_TAX', 'ANNUAL_TAX', '2026-10-15', '2026-10-15', 'PENDING')`,
        [companyId, augPeriod.id, fiscalYearId],
      );
    });
  });

  afterAll(async () => {
    await smeApp?.close();
    await app?.close();
    await database?.cleanup();
  });

  it('aggregates cash, AR, AP, approvals, banking, compliance and close progress accurately in 1 call', async () => {
    const res = await authed(
      app,
      ownerCookies,
      'GET',
      `/api/v1/companies/${companyId}/dashboard/snapshot?asOf=2026-08-15`,
    );
    expect(res.statusCode, res.body).toBe(200);
    const { snapshot } = res.json();

    expect(snapshot.asOf).toBe('2026-08-15');
    expect(typeof snapshot.generatedAt).toBe('string');

    // Cash: 100,000 (Jul) + 25,000 (Aug) = 125,000.00 -> 12500000 poisha; MTD = 2500000 poisha
    expect(snapshot.kpis.totalCashMinor).toBe('12500000');
    expect(snapshot.kpis.netCashFlowMtdMinor).toBe('2500000');

    // AR: 3000.00 (overdue) + 2000.00 (current) = 5000.00 -> 500000; overdue = 300000; count = 1
    expect(snapshot.kpis.arReceivableMinor).toBe('500000');
    expect(snapshot.kpis.arOverdueMinor).toBe('300000');
    expect(snapshot.inbox.overdueInvoicesCount).toBe(1);

    // AP: 4000.00 (due 2026-08-20 <= 2026-08-22) + 6000.00 (due 2026-09-10) = 1000000; dueThisWeek = 400000
    expect(snapshot.kpis.apPayableMinor).toBe('1000000');
    expect(snapshot.kpis.apDueThisWeekMinor).toBe('400000');

    // Approvals: 1 pending payment approval + 1 submitted journal + 1 submitted close run = 3
    expect(snapshot.inbox.pendingApprovalsCount).toBe(3);

    // Banking: 2 UNMATCHED lines
    expect(snapshot.inbox.unmatchedBankLinesCount).toBe(2);

    // Compliance: 2 open events within 30 days of 2026-08-15 (excludes FILED & >30d)
    expect(snapshot.inbox.upcomingFilingsCount).toBe(2);
    expect(snapshot.inboxItems.approvals.map((item: { kind: string }) => item.kind).sort()).toEqual([
      'close',
      'journal',
      'payment',
    ]);
    expect(snapshot.inboxItems.banking).toHaveLength(2);
    expect(snapshot.inboxItems.banking).toEqual([
      expect.objectContaining({ bankAccountId, label: 'Deposit 1', amountMinor: '500000' }),
      expect.objectContaining({ bankAccountId, label: 'Fee 1', amountMinor: '-15000' }),
    ]);
    expect(snapshot.inboxItems.banking).toEqual(
      expect.arrayContaining([expect.objectContaining({ bankAccountId, kind: 'bank_line' })]),
    );
    expect(snapshot.inboxItems.approvals).toEqual(
      expect.arrayContaining([expect.objectContaining({ periodId: expect.any(String), kind: 'close' })]),
    );
    expect(snapshot.inboxItems.receivables).toEqual([
      expect.objectContaining({ kind: 'invoice', amountMinor: '300000', id: expect.any(String) }),
    ]);
    expect(snapshot.inboxItems.compliance).toHaveLength(2);
    expect(snapshot.inboxItems.compliance[0]).toEqual(
      expect.objectContaining({ kind: 'filing', labelBn: expect.any(String) }),
    );

    // Close progress: 2026-08 run with 2 passed / 3 applicable (excludes applicable: false)
    expect(snapshot.closeProgress).toEqual({
      periodCode: '2026-08',
      checksPassed: 2,
      checksTotal: 3,
      status: 'SUBMITTED',
    });

    expect(snapshot.sourceStatus).toEqual({
      cash: { state: 'ok' },
      receivables: { state: 'ok' },
      payables: { state: 'ok' },
      approvals: { state: 'ok' },
      banking: { state: 'ok' },
      compliance: { state: 'ok' },
      close: { state: 'ok' },
    });
  });

  it('retains the banking count without exposing bank-line details to a posting-only reader', async () => {
    const snapshot = await getDashboardSnapshot(database.pool, {
      companyId,
      permissions: ['POST_TO_GL'],
      asOf: '2026-08-15',
      nodeEnv: 'test',
    });

    expect(snapshot.inbox.unmatchedBankLinesCount).toBe(2);
    expect(snapshot.inboxItems.banking).toEqual([]);
  });

  it('returns authoritative zeroes and null closeProgress when a company has no bank accounts or periods', async () => {
    const res = await authed(
      app,
      ownerCookies,
      'GET',
      `/api/v1/companies/${emptyCompanyId}/dashboard/snapshot?asOf=2026-08-15`,
    );
    expect(res.statusCode, res.body).toBe(200);
    const { snapshot } = res.json();
    expect(snapshot.kpis.totalCashMinor).toBe('0');
    expect(snapshot.kpis.netCashFlowMtdMinor).toBe('0');
    expect(snapshot.sourceStatus.cash).toEqual({ state: 'ok' });
    expect(snapshot.kpis.arReceivableMinor).toBe('0');
    expect(snapshot.kpis.arOverdueMinor).toBe('0');
    expect(snapshot.inbox.overdueInvoicesCount).toBe(0);
    expect(snapshot.sourceStatus.receivables).toEqual({ state: 'ok' });
    expect(snapshot.kpis.apPayableMinor).toBe('0');
    expect(snapshot.kpis.apDueThisWeekMinor).toBe('0');
    expect(snapshot.sourceStatus.payables).toEqual({ state: 'ok' });
    expect(snapshot.closeProgress).toEqual({
      periodCode: null,
      checksPassed: null,
      checksTotal: null,
      status: null,
    });
    expect(snapshot.sourceStatus.close).toEqual({ state: 'ok' });
  });

  it('filters sections by role permissions, service_sme profile, and enforces cross-tenant 404', async () => {
    // OPERATOR has neither VIEW_REPORTS, APPROVE_HIGH_VALUE, nor POST_TO_GL
    const opRes = await authed(
      app,
      operatorCookies,
      'GET',
      `/api/v1/companies/${companyId}/dashboard/snapshot?asOf=2026-08-15`,
    );
    expect(opRes.statusCode, opRes.body).toBe(200);
    const opSnap = opRes.json().snapshot;
    expect(opSnap.kpis).toEqual({
      totalCashMinor: null,
      arReceivableMinor: null,
      arOverdueMinor: null,
      apPayableMinor: null,
      apDueThisWeekMinor: null,
      netCashFlowMtdMinor: null,
    });
    expect(opSnap.inbox).toEqual({
      pendingApprovalsCount: null,
      unmatchedBankLinesCount: null,
      overdueInvoicesCount: null,
      upcomingFilingsCount: null,
    });
    expect(opSnap.closeProgress).toEqual({
      periodCode: null,
      checksPassed: null,
      checksTotal: null,
      status: null,
    });
    for (const status of Object.values(opSnap.sourceStatus) as Array<{ state: string }>) {
      expect(status.state).toBe('inaccessible');
    }

    // PAYROLL_OPERATOR also has no financial reporting/approval/GL permissions
    const payRes = await authed(
      app,
      payrollCookies,
      'GET',
      `/api/v1/companies/${companyId}/dashboard/snapshot?asOf=2026-08-15`,
    );
    expect(payRes.statusCode, payRes.body).toBe(200);
    expect(payRes.json().snapshot.sourceStatus.cash.state).toBe('inaccessible');

    // ACCOUNTANT has VIEW_REPORTS + POST_TO_GL but NOT APPROVE_HIGH_VALUE -> excludes payment approval requests
    const accRes = await authed(
      app,
      accountantCookies,
      'GET',
      `/api/v1/companies/${companyId}/dashboard/snapshot?asOf=2026-08-15`,
    );
    expect(accRes.statusCode, accRes.body).toBe(200);
    expect(accRes.json().snapshot.inbox.pendingApprovalsCount).toBe(2);

    // service_sme profile marks payables & compliance as not_applicable and skips payment approvals
    const smeRes = await authed(
      smeApp,
      ownerCookies,
      'GET',
      `/api/v1/companies/${companyId}/dashboard/snapshot?asOf=2026-08-15`,
    );
    expect(smeRes.statusCode, smeRes.body).toBe(200);
    const smeSnap = smeRes.json().snapshot;
    expect(smeSnap.sourceStatus.payables).toEqual({ state: 'not_applicable' });
    expect(smeSnap.sourceStatus.compliance).toEqual({ state: 'not_applicable' });
    expect(smeSnap.kpis.apPayableMinor).toBeNull();
    expect(smeSnap.kpis.apDueThisWeekMinor).toBeNull();
    expect(smeSnap.inbox.upcomingFilingsCount).toBeNull();
    expect(smeSnap.inboxItems.compliance).toEqual([]);
    expect(smeSnap.inboxItems.approvals.map((item: { kind: string }) => item.kind).sort()).toEqual([
      'close',
      'journal',
    ]);
    expect(smeSnap.inbox.pendingApprovalsCount).toBe(2);

    // Cross-tenant access -> 404
    const crossRes = await authed(app, otherOwnerCookies, 'GET', `/api/v1/companies/${companyId}/dashboard/snapshot`);
    expect(crossRes.statusCode).toBe(404);

    // Invalid asOf -> 400
    const badDateRes = await authed(
      app,
      ownerCookies,
      'GET',
      `/api/v1/companies/${companyId}/dashboard/snapshot?asOf=2026-02-30`,
    );
    expect(badDateRes.statusCode).toBe(400);
  });

  it('isolates section failures and reports explicit error markers instead of fake zeroes', async () => {
    const wrappedPool = wrapPoolWithTenantContext(database.pool);
    const snapshot = await runWithTenantAsyncContext({ companyId, organisationId }, () =>
      getDashboardSnapshot(wrappedPool, {
        companyId,
        permissions: ['VIEW_REPORTS', 'APPROVE_HIGH_VALUE', 'POST_TO_GL'],
        asOf: '2026-08-15',
        nodeEnv: 'test',
        sectionOverrides: {
          receivables: async () => {
            throw new Error('AR subledger temporarily locked');
          },
        },
      }),
    );

    expect(snapshot.sourceStatus.receivables).toEqual({
      state: 'error',
      error: 'AR subledger temporarily locked',
    });
    expect(snapshot.kpis.arReceivableMinor).toBeNull();
    expect(snapshot.kpis.arOverdueMinor).toBeNull();
    expect(snapshot.inbox.overdueInvoicesCount).toBeNull();

    // Sibling sections remain 'ok' with authoritative values
    expect(snapshot.sourceStatus.cash).toEqual({ state: 'ok' });
    expect(snapshot.kpis.totalCashMinor).toBe('12500000');
    expect(snapshot.sourceStatus.payables).toEqual({ state: 'ok' });
    expect(snapshot.kpis.apPayableMinor).toBe('1000000');
    expect(snapshot.sourceStatus.banking).toEqual({ state: 'ok' });
    expect(snapshot.inbox.unmatchedBankLinesCount).toBe(2);

    // Production mode sanitizes unexpected internal errors
    const prodSnapshot = await runWithTenantAsyncContext({ companyId, organisationId }, () =>
      getDashboardSnapshot(wrappedPool, {
        companyId,
        permissions: ['VIEW_REPORTS'],
        asOf: '2026-08-15',
        nodeEnv: 'production',
        sectionOverrides: {
          cash: async () => {
            throw new Error('SELECT password FROM secret');
          },
        },
      }),
    );
    expect(prodSnapshot.sourceStatus.cash.state).toBe('error');
    expect(prodSnapshot.sourceStatus.cash.error).not.toContain('secret');
    expect(prodSnapshot.kpis.totalCashMinor).toBeNull();
    expect(prodSnapshot.sourceStatus.receivables.state).toBe('ok');
  });

  it('isolates SQL failures on a transactional PoolClient using SAVEPOINT without aborting subsequent sections', async () => {
    const snapshot = await withTenantContext(database.pool, { companyId, organisationId }, (client) =>
      getDashboardSnapshot(client, {
        companyId,
        permissions: ['VIEW_REPORTS', 'APPROVE_HIGH_VALUE', 'POST_TO_GL'],
        asOf: '2026-08-15',
        nodeEnv: 'test',
        sectionOverrides: {
          receivables: async () => {
            await client.query('SELECT 1 / 0');
            return { arReceivableMinor: '0', arOverdueMinor: '0', overdueInvoicesCount: 0 };
          },
        },
      }),
    );

    expect(snapshot.sourceStatus.receivables.state).toBe('error');
    expect(snapshot.sourceStatus.receivables.error).toMatch(/division by zero/i);
    expect(snapshot.kpis.arReceivableMinor).toBeNull();
    expect(snapshot.kpis.arOverdueMinor).toBeNull();
    expect(snapshot.inbox.overdueInvoicesCount).toBeNull();

    // Subsequent sections on the same transactional PoolClient remain healthy and return real DB totals
    expect(snapshot.sourceStatus.cash).toEqual({ state: 'ok' });
    expect(snapshot.kpis.totalCashMinor).toBe('12500000');
    expect(snapshot.sourceStatus.payables).toEqual({ state: 'ok' });
    expect(snapshot.kpis.apPayableMinor).toBe('1000000');
    expect(snapshot.kpis.apDueThisWeekMinor).toBe('400000');
    expect(snapshot.sourceStatus.approvals).toEqual({ state: 'ok' });
    expect(snapshot.inbox.pendingApprovalsCount).toBe(3);
    expect(snapshot.sourceStatus.banking).toEqual({ state: 'ok' });
    expect(snapshot.inbox.unmatchedBankLinesCount).toBe(2);
    expect(snapshot.sourceStatus.compliance).toEqual({ state: 'ok' });
    expect(snapshot.inbox.upcomingFilingsCount).toBe(2);
    expect(snapshot.sourceStatus.close).toEqual({ state: 'ok' });
    expect(snapshot.closeProgress.periodCode).toBe('2026-08');
  });
});
