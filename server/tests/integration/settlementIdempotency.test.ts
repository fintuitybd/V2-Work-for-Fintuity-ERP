import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { withTransaction } from '../../src/db/transaction.ts';
import { AppError } from '../../src/errors.ts';
import { assertIdempotentPayloadMatch } from '../../src/idempotency.ts';
import { postSystemJournalWithinTransaction } from '../../src/ledger/ledgerService.ts';
import { createLogger } from '../../src/logger.ts';
import { migrateUp } from '../../src/migrations/runner.ts';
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
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from '../helpers/testDatabase.ts';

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
    controlSubledger: 'BANK_MFS',
  },
  {
    key: 'bankAlt',
    code: '1020',
    nameEn: 'Secondary bank account',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    controlSubledger: 'BANK_MFS',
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
    key: 'supplierAdvance',
    code: '1160',
    nameEn: 'Advance to suppliers',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    controlSubledger: 'NONE',
  },
  {
    key: 'supplierAdvanceAlt',
    code: '1161',
    nameEn: 'Advance to suppliers (imports)',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    controlSubledger: 'NONE',
  },
  {
    key: 'ar',
    code: '1210',
    nameEn: 'Trade accounts receivable',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    controlSubledger: 'AR',
  },
  {
    key: 'ap',
    code: '2110',
    nameEn: 'Trade accounts payable',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    controlSubledger: 'AP',
  },
  {
    key: 'outputVat',
    code: '2120',
    nameEn: 'Output VAT payable',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    controlSubledger: 'NONE',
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
    key: 'revenue',
    code: '4100',
    nameEn: 'Sales revenue',
    accountType: 'REVENUE',
    subCategory: 'OPERATING_REVENUE',
    controlSubledger: 'NONE',
  },
  {
    key: 'expense',
    code: '5200',
    nameEn: 'Operating service expense',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    controlSubledger: 'NONE',
  },
  {
    key: 'writeOffPrimary',
    code: '5290',
    nameEn: 'Receivable write-off expense (bad debt)',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    controlSubledger: 'NONE',
  },
  {
    key: 'writeOffAlt',
    code: '5295',
    nameEn: 'Settlement discount write-off expense',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    controlSubledger: 'NONE',
  },
  {
    key: 'capital',
    code: '3000',
    nameEn: 'Share capital',
    accountType: 'EQUITY',
    subCategory: 'EQUITY_CAPITAL',
    controlSubledger: 'NONE',
  },
] as const;

interface Fixture {
  organisationId: string;
  companyId: string;
  ownerId: string;
  ownerCookies: AuthCookies;
  accountantCookies: AuthCookies;
  accounts: Record<string, { id: string; code: string }>;
  branchId: string;
  customerId: string;
  supplierId: string;
  serviceItemId: string;
  bankAccountId: string;
  bankAccountAltId: string;
}

describe('assertIdempotentPayloadMatch helper', () => {
  it('succeeds on identical non-null hashes and throws 409 IDEMPOTENCY_KEY_CONFLICT on mismatch or null stored hash', () => {
    expect(() => assertIdempotentPayloadMatch('abc123', 'abc123')).not.toThrow();

    try {
      assertIdempotentPayloadMatch('abc123', 'def456');
      expect.unreachable('Expected IDEMPOTENCY_KEY_CONFLICT');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ statusCode: 409, code: 'IDEMPOTENCY_KEY_CONFLICT' });
    }

    try {
      assertIdempotentPayloadMatch(null, 'def456');
      expect.unreachable('Expected IDEMPOTENCY_KEY_CONFLICT for null storedHash');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ statusCode: 409, code: 'IDEMPOTENCY_KEY_CONFLICT' });
    }
  });
});

describe.skipIf(!databaseAvailable)('Task 3: payload-verified settlement & system journal idempotency', () => {
  let database: TestDatabase;
  let app: AppInstance;
  let fixture: Fixture;

  function unique(prefix: string): string {
    return `${prefix}-${randomUUID().slice(0, 8)}`;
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

  async function postSalesInvoice(amount: string, docDate = '2026-11-10'): Promise<string> {
    const draft = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/sales/documents`,
      {
        docType: 'SALES_INVOICE',
        partyId: fixture.customerId,
        branchId: fixture.branchId,
        docDate,
        dueDate: '2026-12-10',
        paymentTermsDays: 30,
        narrationEn: 'Settlement idempotency test invoice',
        lines: [
          {
            itemId: fixture.serviceItemId,
            descriptionEn: 'Advisory service',
            quantity: '1.0000',
            unit: 'job',
            unitPrice: amount,
            discount: '0.00',
            taxCategory: 'EXEMPT',
            revenueAccountId: fixture.accounts.revenue!.id,
            warehouseId: null,
          },
        ],
      },
      { 'idempotency-key': randomUUID() },
    );
    expect(draft.statusCode, draft.body).toBe(201);
    const id = draft.json().document.id as string;
    const posted = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/sales/documents/${id}/post`,
      undefined,
      { 'idempotency-key': randomUUID() },
    );
    expect(posted.statusCode, posted.body).toBe(200);
    return id;
  }

  async function postPurchaseBill(amount: string, docDate = '2026-11-12'): Promise<string> {
    const draft = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/purchases/documents`,
      {
        docType: 'PURCHASE_BILL',
        partyId: fixture.supplierId,
        branchId: fixture.branchId,
        docDate,
        dueDate: '2026-12-12',
        paymentTermsDays: 30,
        supplierInvoiceNo: unique('SUP-INV'),
        supplierInvoiceDate: docDate,
        supplierMushak63Serial: unique('M63'),
        supplierMushak63Date: docDate,
        narrationEn: 'Settlement idempotency test bill',
        paymentMethod: 'BANK',
        supplierTinMissing: false,
        vdsApplicable: false,
        tdsNature: 'NONE',
        lines: [
          {
            itemId: fixture.serviceItemId,
            descriptionEn: 'Consulting service',
            quantity: '1.0000',
            unit: 'job',
            unitPrice: amount,
            discount: '0.00',
            taxCategory: 'EXEMPT',
            accountId: fixture.accounts.expense!.id,
            warehouseId: null,
          },
        ],
      },
      { 'idempotency-key': randomUUID() },
    );
    expect(draft.statusCode, draft.body).toBe(201);
    const id = draft.json().document.id as string;
    const posted = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/purchases/documents/${id}/post`,
      undefined,
      { 'idempotency-key': randomUUID() },
    );
    expect(posted.statusCode, posted.body).toBe(200);
    return id;
  }

  beforeAll(async () => {
    database = await createTestDatabase();
    await migrateUp({ pool: database.pool, nodeEnv: 'test' });
    const config = testConfig(database.url, { AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000' });
    app = await buildApp({ config, pool: database.pool, logger: createLogger(config) });

    const suffix = unique('Idem');
    const organisationId = await seedOrganisation(database.pool, `Org ${suffix}`);
    const ownerEmail = `owner-${suffix}@example.test`;
    const accountantEmail = `accountant-${suffix}@example.test`;
    const ownerId = await seedUser(database.pool, { email: ownerEmail, name: `Owner ${suffix}` });
    const accountantId = await seedUser(database.pool, { email: accountantEmail, name: `Accountant ${suffix}` });
    await seedMembership(database.pool, organisationId, ownerId, 'OWNER');
    const accountantMembership = await seedMembership(database.pool, organisationId, accountantId, 'ACCOUNTANT');

    const ownerCookies = (await login(app, ownerEmail)).cookies;
    const accountantCookies = (await login(app, accountantEmail)).cookies;

    const companyRes = await authed(app, ownerCookies, 'POST', `/api/v1/organisations/${organisationId}/companies`, {
      legalName: `${suffix} Ltd`,
      ...COMPANY_PROFILE,
    });
    expect(companyRes.statusCode, companyRes.body).toBe(201);
    const companyId = companyRes.json().company.id as string;
    await seedCompanyMembership(database.pool, organisationId, companyId, accountantMembership);

    const fyRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/fiscal-years`, {
      startDate: '2026-01-01',
      endDate: '2026-12-31',
    });
    expect(fyRes.statusCode, fyRes.body).toBe(201);

    const accounts: Record<string, { id: string; code: string }> = {};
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

    const branchRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/branches`, {
      code: 'HQ',
      nameEn: 'Head Office',
      isPrincipal: true,
    });
    expect(branchRes.statusCode, branchRes.body).toBe(201);
    const branchId = branchRes.json().branch.id as string;

    const customerRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/parties`, {
      code: 'CUST-IDEM',
      nameEn: 'Idempotency Customer',
      type: 'CUSTOMER',
      creditDays: 30,
      creditLimit: '500000.00',
    });
    expect(customerRes.statusCode, customerRes.body).toBe(201);
    const customerId = customerRes.json().party.id as string;

    const supplierRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/parties`, {
      code: 'SUPP-IDEM',
      nameEn: 'Idempotency Supplier',
      type: 'SUPPLIER',
      tin: '123456789012',
      creditDays: 30,
      creditLimit: '500000.00',
    });
    expect(supplierRes.statusCode, supplierRes.body).toBe(201);
    const supplierId = supplierRes.json().party.id as string;

    const itemRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/items`, {
      sku: 'SVC-IDEM',
      nameEn: 'Advisory service',
      unit: 'job',
      isStockItem: false,
      defaultTaxCategory: 'EXEMPT',
    });
    expect(itemRes.statusCode, itemRes.body).toBe(201);
    const serviceItemId = itemRes.json().item.id as string;

    const bank1Res = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/bank-accounts`, {
      name: 'Primary Bank',
      kind: 'BANK',
      provider: 'City Bank',
      maskedNumber: '****1111',
      branch: 'Dhaka',
      glAccountId: accounts.bank!.id,
      openingBalance: '0.00',
      isPrincipal: true,
    });
    expect(bank1Res.statusCode, bank1Res.body).toBe(201);
    const bankAccountId = bank1Res.json().bankAccount.id as string;

    const bank2Res = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/bank-accounts`, {
      name: 'Secondary Bank',
      kind: 'BANK',
      provider: 'BRAC Bank',
      maskedNumber: '****2222',
      branch: 'Dhaka',
      glAccountId: accounts.bankAlt!.id,
      openingBalance: '0.00',
      isPrincipal: false,
    });
    expect(bank2Res.statusCode, bank2Res.body).toBe(201);
    const bankAccountAltId = bank2Res.json().bankAccount.id as string;

    const salesTaxApprove = await authed(
      app,
      ownerCookies,
      'POST',
      `/api/v1/companies/${companyId}/sales/tax-policy/approval`,
      {
        reviewerName: 'Tax Counsel',
        reviewerQualification: 'FCA',
        sourceReference: 'TAX-2026-AR',
        reviewedAt: '2026-11-02',
        outputVatAccountId: accounts.outputVat!.id,
        rulePackVersion: 'bd-2026-v1',
      },
    );
    expect(salesTaxApprove.statusCode, salesTaxApprove.body).toBe(200);

    const purchaseTaxApprove = await authed(
      app,
      ownerCookies,
      'POST',
      `/api/v1/companies/${companyId}/purchases/tax-policy/approval`,
      {
        reviewerName: 'Tax Counsel',
        reviewerQualification: 'FCA',
        sourceReference: 'TAX-2026-AP',
        reviewedAt: '2026-11-02',
        inputVatAccountId: accounts.inputVat!.id,
        vdsPayableAccountId: accounts.vdsPayable!.id,
        tdsPayableAccountId: accounts.tdsPayable!.id,
        reverseChargePayableAccountId: accounts.reverseChargePayable!.id,
        rulePackVersion: 'bd-2026-v1',
      },
    );
    expect(purchaseTaxApprove.statusCode, purchaseTaxApprove.body).toBe(200);

    fixture = {
      organisationId,
      companyId,
      ownerId,
      ownerCookies,
      accountantCookies,
      accounts,
      branchId,
      customerId,
      supplierId,
      serviceItemId,
      bankAccountId,
      bankAccountAltId,
    };
  });

  afterAll(async () => {
    await app?.close();
    await database?.cleanup();
  });

  it('createSalesReceipt replays identical write-off receipt (200) and rejects mutated writeOffAccountId (409)', async () => {
    const invoiceId = await postSalesInvoice('1000.00');
    const key = `rcpt-wo-${randomUUID()}`;
    const payload = {
      receiptDate: '2026-11-15',
      partyId: fixture.customerId,
      branchId: fixture.branchId,
      bankAccountId: fixture.bankAccountId,
      amount: '950.00',
      writeOffAccountId: fixture.accounts.writeOffPrimary!.id,
      reference: unique('RCPT-WO'),
      narrationEn: 'Receipt with small bad-debt write-off',
      allocations: [{ documentId: invoiceId, amount: '950.00', writeOff: '50.00' }],
    };

    const created = await authedWithHeaders(
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/sales/receipts`,
      payload,
      { 'idempotency-key': key },
    );
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().replayed).toBe(false);
    const receiptId = created.json().receipt.id as string;

    // Identical replay (normalized money string '950' === '950.00') -> 200 replayed
    const replayed = await authedWithHeaders(
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/sales/receipts`,
      {
        ...payload,
        amount: '950',
        allocations: [{ documentId: invoiceId, amount: '950', writeOff: '50' }],
      },
      { 'idempotency-key': key },
    );
    expect(replayed.statusCode, replayed.body).toBe(200);
    expect(replayed.json().replayed).toBe(true);
    expect(replayed.json().receipt.id).toBe(receiptId);

    // Mutated writeOffAccountId with identical amounts -> 409 IDEMPOTENCY_KEY_CONFLICT
    const mutatedWriteOff = await authedWithHeaders(
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/sales/receipts`,
      {
        ...payload,
        writeOffAccountId: fixture.accounts.writeOffAlt!.id,
      },
      { 'idempotency-key': key },
    );
    expect(mutatedWriteOff.statusCode, mutatedWriteOff.body).toBe(409);
    expect(mutatedWriteOff.json().code).toBe('IDEMPOTENCY_KEY_CONFLICT');

    const countRes = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM sales_receipts WHERE company_id = $1 AND idempotency_key = $2`,
      [fixture.companyId, key],
    );
    expect(countRes.rows[0]?.count).toBe('1');

    // Invalid/foreign writeOffAccountId is rejected even when writeOff is 0.00 (never persisted)
    const bogusWriteOffKey = `rcpt-bogus-wo-${randomUUID()}`;
    const bogusWriteOff = await authedWithHeaders(
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/sales/receipts`,
      {
        receiptDate: '2026-11-15',
        partyId: fixture.customerId,
        branchId: fixture.branchId,
        bankAccountId: fixture.bankAccountId,
        amount: '10.00',
        writeOffAccountId: randomUUID(),
        reference: unique('RCPT-BOGUS-WO'),
        narrationEn: 'Receipt with invalid writeOffAccountId',
        allocations: [],
      },
      { 'idempotency-key': bogusWriteOffKey },
    );
    expect(bogusWriteOff.statusCode, bogusWriteOff.body).toBe(400);
  });

  it('allocateSalesReceipt replays identical allocation (200/replayed) and rejects mutated payloads & cross-receipt key reuse (409)', async () => {
    const invoiceA = await postSalesInvoice('1000.00', '2026-11-10');
    const invoiceB = await postSalesInvoice('1000.00', '2026-11-10');

    // Create two unapplied customer receipts
    const receipt1Res = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/sales/receipts`,
      {
        receiptDate: '2026-11-14',
        partyId: fixture.customerId,
        branchId: fixture.branchId,
        bankAccountId: fixture.bankAccountId,
        amount: '500.00',
        reference: unique('UNAPP-1'),
        narrationEn: 'Unapplied receipt 1',
        allocations: [],
      },
      { 'idempotency-key': randomUUID() },
    );
    expect(receipt1Res.statusCode, receipt1Res.body).toBe(201);
    const receipt1Id = receipt1Res.json().receipt.id as string;

    const receipt2Res = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/sales/receipts`,
      {
        receiptDate: '2026-11-14',
        partyId: fixture.customerId,
        branchId: fixture.branchId,
        bankAccountId: fixture.bankAccountId,
        amount: '500.00',
        reference: unique('UNAPP-2'),
        narrationEn: 'Unapplied receipt 2',
        allocations: [],
      },
      { 'idempotency-key': randomUUID() },
    );
    expect(receipt2Res.statusCode, receipt2Res.body).toBe(201);
    const receipt2Id = receipt2Res.json().receipt.id as string;

    const allocKey = `rcpt-alloc-${randomUUID()}`;
    const allocPayload = {
      allocationDate: '2026-11-16',
      allocations: [
        { documentId: invoiceA, amount: '300.00' },
        { documentId: invoiceB, amount: '200.00' },
      ],
    };

    const firstAlloc = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/sales/receipts/${receipt1Id}/allocations`,
      allocPayload,
      { 'idempotency-key': allocKey },
    );
    expect(firstAlloc.statusCode, firstAlloc.body).toBe(200);
    expect(firstAlloc.json().replayed).toBe(false);
    expect(firstAlloc.json().receipt.unappliedPoisha).toBe('0');

    // Identical replay (reversed allocation array order + normalized money) even when unapplied is now 0 -> 200 replayed
    const replayedAlloc = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/sales/receipts/${receipt1Id}/allocations`,
      {
        allocationDate: '2026-11-16',
        allocations: [
          { documentId: invoiceB, amount: '200' },
          { documentId: invoiceA, amount: '300' },
        ],
      },
      { 'idempotency-key': allocKey },
    );
    expect(replayedAlloc.statusCode, replayedAlloc.body).toBe(200);
    expect(replayedAlloc.json().replayed).toBe(true);
    expect(replayedAlloc.json().receipt.unappliedPoisha).toBe('0');

    // Mutated amount, mutated date, mutated invoice set -> 409 IDEMPOTENCY_KEY_CONFLICT
    for (const mutated of [
      {
        allocationDate: '2026-11-16',
        allocations: [
          { documentId: invoiceA, amount: '250.00' },
          { documentId: invoiceB, amount: '250.00' },
        ],
      },
      {
        allocationDate: '2026-11-17',
        allocations: allocPayload.allocations,
      },
      {
        allocationDate: '2026-11-16',
        allocations: [{ documentId: invoiceA, amount: '500.00' }],
      },
    ]) {
      const conflict = await authedWithHeaders(
        fixture.accountantCookies,
        'POST',
        `/api/v1/companies/${fixture.companyId}/sales/receipts/${receipt1Id}/allocations`,
        mutated,
        { 'idempotency-key': allocKey },
      );
      expect(conflict.statusCode, conflict.body).toBe(409);
      expect(conflict.json().code).toBe('IDEMPOTENCY_KEY_CONFLICT');
    }

    // Reusing the same Idempotency-Key against a different receipt -> 409 IDEMPOTENCY_KEY_CONFLICT
    const crossReceiptConflict = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/sales/receipts/${receipt2Id}/allocations`,
      allocPayload,
      { 'idempotency-key': allocKey },
    );
    expect(crossReceiptConflict.statusCode, crossReceiptConflict.body).toBe(409);
    expect(crossReceiptConflict.json().code).toBe('IDEMPOTENCY_KEY_CONFLICT');

    const allocCount = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM sales_receipt_allocations WHERE company_id = $1 AND receipt_id = $2`,
      [fixture.companyId, receipt1Id],
    );
    expect(allocCount.rows[0]?.count).toBe('2');

    // Missing Idempotency-Key header is rejected cleanly (400)
    const missingKeyRes = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/sales/receipts/${receipt2Id}/allocations`,
      { allocations: [{ documentId: invoiceA, amount: '100.00' }] },
      {},
    );
    expect(missingKeyRes.statusCode, missingKeyRes.body).toBe(400);
    expect(missingKeyRes.json().code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  it('postPurchasePayment replays identical payment (200) and rejects mutated payloads (409), including approval requests', async () => {
    const billA = await postPurchaseBill('1000.00', '2026-11-12');
    const billB = await postPurchaseBill('1000.00', '2026-11-12');

    const payKey = `ap-pay-${randomUUID()}`;
    const payPayload = {
      paymentDate: '2026-11-20',
      partyId: fixture.supplierId,
      branchId: fixture.branchId,
      bankAccountId: fixture.bankAccountId,
      amount: '400.00',
      reference: unique('AP-REF'),
      narrationEn: 'Supplier payment for bill A',
      allocations: [{ documentId: billA, amount: '400.00' }],
    };

    const created = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/purchases/payments`,
      payPayload,
      { 'idempotency-key': payKey },
    );
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().replayed).toBe(false);
    const paymentId = created.json().payment.id as string;

    // Identical replay (normalized money '400' === '400.00') -> 200 replayed
    const replayed = await authedWithHeaders(
      fixture.accountantCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/purchases/payments`,
      {
        ...payPayload,
        amount: '400',
        allocations: [{ documentId: billA, amount: '400' }],
      },
      { 'idempotency-key': payKey },
    );
    expect(replayed.statusCode, replayed.body).toBe(200);
    expect(replayed.json().replayed).toBe(true);
    expect(replayed.json().payment.id).toBe(paymentId);

    // Mutated amount, target bill, bank account, or payment date -> 409 IDEMPOTENCY_KEY_CONFLICT
    for (const mutated of [
      { ...payPayload, amount: '350.00', allocations: [{ documentId: billA, amount: '350.00' }] },
      { ...payPayload, allocations: [{ documentId: billB, amount: '400.00' }] },
      { ...payPayload, bankAccountId: fixture.bankAccountAltId },
      { ...payPayload, paymentDate: '2026-11-21' },
    ]) {
      const conflict = await authedWithHeaders(
        fixture.accountantCookies,
        'POST',
        `/api/v1/companies/${fixture.companyId}/purchases/payments`,
        mutated,
        { 'idempotency-key': payKey },
      );
      expect(conflict.statusCode, conflict.body).toBe(409);
      expect(conflict.json().code).toBe('IDEMPOTENCY_KEY_CONFLICT');
    }

    const payCount = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM purchase_payments WHERE company_id = $1 AND idempotency_key = $2`,
      [fixture.companyId, payKey],
    );
    expect(payCount.rows[0]?.count).toBe('1');

    // Approval-threshold pending request path also verifies payload hash
    const setThreshold = await authed(
      app,
      fixture.ownerCookies,
      'PATCH',
      `/api/v1/companies/${fixture.companyId}/settings`,
      {
        approvalThresholds: { payment: '500.00' },
      },
    );
    expect(setThreshold.statusCode, setThreshold.body).toBe(200);

    try {
      const approvalKey = `ap-appr-${randomUUID()}`;
      const approvalPayload = {
        paymentDate: '2026-11-20',
        partyId: fixture.supplierId,
        branchId: fixture.branchId,
        bankAccountId: fixture.bankAccountId,
        amount: '600.00',
        reference: unique('AP-HV'),
        narrationEn: 'High-value supplier payment',
        allocations: [{ documentId: billB, amount: '600.00' }],
      };
      const pendingCreate = await authedWithHeaders(
        fixture.accountantCookies,
        'POST',
        `/api/v1/companies/${fixture.companyId}/purchases/payments`,
        approvalPayload,
        { 'idempotency-key': approvalKey },
      );
      expect(pendingCreate.statusCode, pendingCreate.body).toBe(202);
      expect(pendingCreate.json().replayed).toBe(false);
      const requestId = pendingCreate.json().approvalRequest.id as string;

      const pendingReplay = await authedWithHeaders(
        fixture.accountantCookies,
        'POST',
        `/api/v1/companies/${fixture.companyId}/purchases/payments`,
        { ...approvalPayload, amount: '600', allocations: [{ documentId: billB, amount: '600' }] },
        { 'idempotency-key': approvalKey },
      );
      expect(pendingReplay.statusCode, pendingReplay.body).toBe(202);
      expect(pendingReplay.json().replayed).toBe(true);
      expect(pendingReplay.json().approvalRequest.id).toBe(requestId);

      const pendingConflict = await authedWithHeaders(
        fixture.accountantCookies,
        'POST',
        `/api/v1/companies/${fixture.companyId}/purchases/payments`,
        { ...approvalPayload, amount: '550.00', allocations: [{ documentId: billB, amount: '550.00' }] },
        { 'idempotency-key': approvalKey },
      );
      expect(pendingConflict.statusCode, pendingConflict.body).toBe(409);
      expect(pendingConflict.json().code).toBe('IDEMPOTENCY_KEY_CONFLICT');
    } finally {
      await authed(app, fixture.ownerCookies, 'PATCH', `/api/v1/companies/${fixture.companyId}/settings`, {
        approvalThresholds: { payment: '0.00' },
      });
    }
  });

  it('createSupplierAdvance replays identical advance (200) and rejects mutated payloads (409)', async () => {
    const advKey = `supp-adv-${randomUUID()}`;
    const advPayload = {
      advanceDate: '2026-11-18',
      partyId: fixture.supplierId,
      branchId: fixture.branchId,
      bankAccountId: fixture.bankAccountId,
      advanceAccountId: fixture.accounts.supplierAdvance!.id,
      grossAmountBdt: '1500.00',
      tdsBdt: '75.00',
      tdsPayableAccountId: fixture.accounts.tdsPayable!.id,
      tdsNature: 'CONTRACTOR',
      reference: unique('ADV-REF'),
      narrationEn: 'Supplier mobilization advance',
    };

    const created = await authedWithHeaders(
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/purchases/advances`,
      advPayload,
      { 'idempotency-key': advKey },
    );
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().replayed).toBe(false);
    const advanceId = created.json().advance.id as string;

    // Identical replay (normalized money '1500' / '75') -> 200 replayed
    const replayed = await authedWithHeaders(
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/purchases/advances`,
      { ...advPayload, grossAmountBdt: '1500', tdsBdt: '75' },
      { 'idempotency-key': advKey },
    );
    expect(replayed.statusCode, replayed.body).toBe(200);
    expect(replayed.json().replayed).toBe(true);
    expect(replayed.json().advance.id).toBe(advanceId);

    // Mutated grossAmountBdt, advanceAccountId, bankAccountId, tdsBdt, or advanceDate -> 409 IDEMPOTENCY_KEY_CONFLICT
    for (const mutated of [
      { ...advPayload, grossAmountBdt: '1600.00' },
      { ...advPayload, advanceAccountId: fixture.accounts.supplierAdvanceAlt!.id },
      { ...advPayload, bankAccountId: fixture.bankAccountAltId },
      { ...advPayload, tdsBdt: '50.00' },
      { ...advPayload, advanceDate: '2026-11-19' },
    ]) {
      const conflict = await authedWithHeaders(
        fixture.ownerCookies,
        'POST',
        `/api/v1/companies/${fixture.companyId}/purchases/advances`,
        mutated,
        { 'idempotency-key': advKey },
      );
      expect(conflict.statusCode, conflict.body).toBe(409);
      expect(conflict.json().code).toBe('IDEMPOTENCY_KEY_CONFLICT');
    }

    const advCount = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM supplier_advances WHERE company_id = $1 AND idempotency_key = $2`,
      [fixture.companyId, advKey],
    );
    expect(advCount.rows[0]?.count).toBe('1');

    // Legacy pre-0037 row (idempotency_request_hash = NULL) with non-default advance_account_id:
    // omitting advanceAccountId on replay must NOT mask the mismatch and must reject with 409.
    const legacyKey = `supp-adv-legacy-${randomUUID()}`;
    const legacyPayload = {
      advanceDate: '2026-11-18',
      partyId: fixture.supplierId,
      branchId: fixture.branchId,
      bankAccountId: fixture.bankAccountId,
      advanceAccountId: fixture.accounts.supplierAdvanceAlt!.id,
      grossAmountBdt: '800.00',
      reference: unique('ADV-LEG'),
      narrationEn: 'Legacy non-default supplier advance',
    };
    const legacyCreated = await authedWithHeaders(
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/purchases/advances`,
      legacyPayload,
      { 'idempotency-key': legacyKey },
    );
    expect(legacyCreated.statusCode, legacyCreated.body).toBe(201);
    const legacyAdvanceId = legacyCreated.json().advance.id as string;

    await database.pool.query(
      `UPDATE supplier_advances SET idempotency_request_hash = NULL WHERE company_id = $1 AND id = $2`,
      [fixture.companyId, legacyAdvanceId],
    );

    const { advanceAccountId: _omitted, ...omittedAccountPayload } = legacyPayload;
    const legacyOmittedConflict = await authedWithHeaders(
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/purchases/advances`,
      omittedAccountPayload,
      { 'idempotency-key': legacyKey },
    );
    expect(legacyOmittedConflict.statusCode, legacyOmittedConflict.body).toBe(409);
    expect(legacyOmittedConflict.json().code).toBe('IDEMPOTENCY_KEY_CONFLICT');

    // Replaying the legacy row with its actual non-default advanceAccountId still replays cleanly (200)
    const legacyExactReplay = await authedWithHeaders(
      fixture.ownerCookies,
      'POST',
      `/api/v1/companies/${fixture.companyId}/purchases/advances`,
      legacyPayload,
      { 'idempotency-key': legacyKey },
    );
    expect(legacyExactReplay.statusCode, legacyExactReplay.body).toBe(200);
    expect(legacyExactReplay.json().replayed).toBe(true);
    expect(legacyExactReplay.json().advance.id).toBe(legacyAdvanceId);
  });

  it('postSystemJournalWithinTransaction replays identical journal and rejects cross-module key collision & mutated lines (409)', async () => {
    const sessionRow = await database.pool.query<{ id: string }>(
      `SELECT id FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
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

    const sysKey = `sys-cross-mod-${randomUUID()}`;
    const sourceDocId = randomUUID();
    const baseLines = [
      { accountId: fixture.accounts.bank!.id, debit: '325.00', credit: '0' },
      { accountId: fixture.accounts.revenue!.id, debit: '0', credit: '325.00' },
    ];

    const posted = await withTransaction(database.pool, (client) =>
      postSystemJournalWithinTransaction(client, {
        ...audit,
        operation: 'SETTLEMENT_POST',
        date: '2026-11-20',
        sourceModule: 'SALES',
        sourceDocId,
        sourceDocRef: 'SYS-001',
        idempotencyKey: sysKey,
        narration: 'System journal baseline',
        lines: baseLines,
      }),
    );

    // Identical replay -> returns same journal
    const replayed = await withTransaction(database.pool, (client) =>
      postSystemJournalWithinTransaction(client, {
        ...audit,
        operation: 'SETTLEMENT_POST',
        date: '2026-11-20',
        sourceModule: 'SALES',
        sourceDocId,
        sourceDocRef: 'SYS-001',
        idempotencyKey: sysKey,
        narration: 'System journal baseline',
        lines: [
          { accountId: fixture.accounts.bank!.id, debit: '325', credit: '0' },
          { accountId: fixture.accounts.revenue!.id, debit: '0', credit: '325' },
        ],
      }),
    );
    expect(replayed.id).toBe(posted.id);
    expect(replayed.journalNumber).toBe(posted.journalNumber);

    // Cross-module collision with SAME key, SAME operation, SAME lines, DIFFERENT sourceModule -> 409 IDEMPOTENCY_KEY_CONFLICT
    await expect(
      withTransaction(database.pool, (client) =>
        postSystemJournalWithinTransaction(client, {
          ...audit,
          operation: 'SETTLEMENT_POST',
          date: '2026-11-20',
          sourceModule: 'PURCHASES',
          sourceDocId,
          sourceDocRef: 'SYS-001',
          idempotencyKey: sysKey,
          narration: 'Cross-module collision attempt',
          lines: baseLines,
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: 'IDEMPOTENCY_KEY_CONFLICT' });

    // Mutated line account with SAME sourceModule and SAME key -> 409 IDEMPOTENCY_KEY_CONFLICT
    await expect(
      withTransaction(database.pool, (client) =>
        postSystemJournalWithinTransaction(client, {
          ...audit,
          operation: 'SETTLEMENT_POST',
          date: '2026-11-20',
          sourceModule: 'SALES',
          sourceDocId,
          sourceDocRef: 'SYS-001',
          idempotencyKey: sysKey,
          narration: 'Mutated account collision attempt',
          lines: [
            { accountId: fixture.accounts.bankAlt!.id, debit: '325.00', credit: '0' },
            { accountId: fixture.accounts.revenue!.id, debit: '0', credit: '325.00' },
          ],
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: 'IDEMPOTENCY_KEY_CONFLICT' });

    const countRes = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM journals WHERE company_id = $1 AND idempotency_key = $2`,
      [fixture.companyId, sysKey],
    );
    expect(countRes.rows[0]?.count).toBe('1');
  });
});
