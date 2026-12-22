import { createHash, randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { withTransaction } from '../../src/db/transaction.ts';
import { postSystemJournalWithinTransaction } from '../../src/ledger/ledgerService.ts';
import { createLogger } from '../../src/logger.ts';
import { migrateUp } from '../../src/migrations/runner.ts';
import { generateNineTabAuditPack } from '../../src/reports/export.ts';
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
const TAX_PACK = 'bd-2026-v1';

type PeriodKey = 'october' | 'november' | 'december';
type AccountKey =
  | 'bank'
  | 'ar'
  | 'inventory'
  | 'inputVat'
  | 'ap'
  | 'outputVat'
  | 'vdsPayable'
  | 'tdsPayable'
  | 'reverseCharge'
  | 'capital'
  | 'reserves'
  | 'revenue'
  | 'revenueTrading'
  | 'cogs'
  | 'opex'
  | 'finance'
  | 'tax';

interface Fixture {
  organisationId: string;
  companyId: string;
  otherCompanyId: string;
  ownerCookies: AuthCookies;
  accountantCookies: AuthCookies;
  auditorCookies: AuthCookies;
  operatorCookies: AuthCookies;
  ownerId: string;
  branchId: string;
  partyId: string;
  supplierId: string;
  itemId: string;
  warehouseId: string;
  bankAccountId: string;
  accounts: Record<AccountKey, string>;
  periods: Record<PeriodKey, string>;
  journals: Record<string, string>;
  documents: Record<string, string>;
}

describe.skipIf(!databaseAvailable)('Phase 11 reports, VAT registers and statements', () => {
  let database: TestDatabase;
  let app: AppInstance;
  let fixture: Fixture;

  beforeAll(async () => {
    database = await createTestDatabase();
    await migrateUp({ pool: database.pool, nodeEnv: 'test' });
    const config = testConfig(database.url, { AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000' });
    app = await buildApp({ config, pool: database.pool, logger: createLogger(config) });
    fixture = await createFixture(database, app);
  });

  afterAll(async () => {
    await app?.close();
    await database?.cleanup();
  });

  async function get(cookies: AuthCookies, path: string) {
    return app.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companyId}${path}`,
      headers: authHeaders(cookies),
    });
  }

  it('serves the report catalog with explicit period, branch and template review status', async () => {
    const response = await get(fixture.ownerCookies, '/reports/catalog');
    expect(response.statusCode, response.body).toBe(200);
    const catalog = response.json().catalog;
    expect(catalog.periods).toHaveLength(3);
    expect(catalog.branches[0].code).toBe('HQ');
    expect(catalog.definitions.find((entry: { key: string }) => entry.key === 'PROFIT_AND_LOSS').periodSemantics).toBe(
      'RANGE',
    );
    expect(catalog.definitions.find((entry: { key: string }) => entry.key === 'BALANCE_SHEET').periodSemantics).toBe(
      'AS_OF',
    );
    expect(catalog.templates.find((entry: { key: string }) => entry.key === 'VAT_9_1_DRAFT').reviewStatus).toBe(
      'PENDING_TAX_COUNSEL',
    );
    expect(catalog.templates.find((entry: { key: string }) => entry.key === 'MANAGEMENT_ACCOUNTS').labelEn).toContain(
      'unaudited',
    );
  });

  it('applies company and branch scope to the same report', async () => {
    const all = await get(fixture.ownerCookies, `/reports/profit-and-loss?periodId=${fixture.periods.november}`);
    expect(all.statusCode, all.body).toBe(200);
    expect(all.json().report.totals.revenuePoisha).toBe('13000000');

    const branch = await get(
      fixture.ownerCookies,
      `/reports/profit-and-loss?periodId=${fixture.periods.november}&branchId=${fixture.branchId}`,
    );
    expect(branch.statusCode, branch.body).toBe(200);
    expect(branch.json().report.totals.revenuePoisha).toBe('13000000');
    expect(branch.json().report.scope.branchCode).toBe('HQ');

    const unassigned = await get(
      fixture.ownerCookies,
      `/reports/profit-and-loss?periodId=${fixture.periods.november}&branchId=UNASSIGNED`,
    );
    expect(unassigned.statusCode, unassigned.body).toBe(200);
    expect(unassigned.json().report.totals.revenuePoisha).toBe('0');
    expect(unassigned.json().report.scope.branchScope).toBe('UNASSIGNED');
  });

  it('uses the selected month and never labels a monthly P&L as a year', async () => {
    const october = await get(fixture.ownerCookies, `/reports/profit-and-loss?periodId=${fixture.periods.october}`);
    expect(october.statusCode, october.body).toBe(200);
    expect(october.json().report.titleEn).toContain('for the month ended 31 October 2026');
    expect(october.json().report.titleEn).not.toContain('year ended');
    expect(october.json().report.totals.revenuePoisha).toBe('0');
    expect(october.json().report.template.labelEn).toContain('unaudited');

    const november = await get(fixture.ownerCookies, `/reports/profit-and-loss?periodId=${fixture.periods.november}`);
    expect(november.statusCode, november.body).toBe(200);
    expect(november.json().report.titleEn).toContain('for the month ended 30 November 2026');
    expect(november.json().report.totals.revenuePoisha).toBe('13000000');
    expect(november.json().report.totals.operatingExpensesPoisha).toBe('1000000');
    expect(november.json().report.totals.profitForPeriodPoisha).toBe('12000000');
    expect(november.json().report.scope.comparativeFrom).toBe('2026-10-01');
    expect(november.json().report.scope.comparativeTo).toBe('2026-10-31');
    expect(november.json().report.canExport).toBe(true);

    const december = await get(fixture.ownerCookies, `/reports/profit-and-loss?periodId=${fixture.periods.december}`);
    expect(december.statusCode, december.body).toBe(200);
    expect(december.json().report.totals.revenuePoisha).toBe('0');
  });

  it('produces a balanced balance sheet and a cash-flow statement that reconciles without a plug', async () => {
    const balanceSheet = await get(fixture.ownerCookies, `/reports/balance-sheet?periodId=${fixture.periods.november}`);
    expect(balanceSheet.statusCode, balanceSheet.body).toBe(200);
    const bs = balanceSheet.json().report;
    expect(bs.totals.totalAssetsPoisha).toBe('122050000');
    expect(bs.totals.totalEquityAndLiabilitiesPoisha).toBe('122050000');
    expect(bs.totals.imbalancePoisha).toBe('0');
    expect(bs.checks.find((entry: { key: string }) => entry.key === 'BALANCE_SHEET_BALANCES').passed).toBe(true);
    expect(bs.canExport).toBe(true);

    const cashFlow = await get(fixture.ownerCookies, `/reports/cash-flow?periodId=${fixture.periods.november}`);
    expect(cashFlow.statusCode, cashFlow.body).toBe(200);
    const cf = cashFlow.json().report;
    expect(cf.method).toBe('DIRECT');
    expect(cf.openingCashPoisha).toBe('100000000');
    expect(cf.closingCashPoisha).toBe('104000000');
    expect(cf.netChangePoisha).toBe('4000000');
    expect(cf.checks.find((entry: { key: string }) => entry.key === 'CASH_FLOW_RECONCILES').passed).toBe(true);
    expect(
      cf.sections
        .flatMap((section: { lines: Array<{ accountNameEn: string }> }) => section.lines)
        .some((line: { accountNameEn: string }) => line.accountNameEn.includes('other working capital')),
    ).toBe(false);
    expect(cf.canExport).toBe(true);

    const equity = await get(fixture.ownerCookies, `/reports/changes-in-equity?periodId=${fixture.periods.november}`);
    expect(equity.statusCode, equity.body).toBe(200);
    expect(equity.json().report.closingEquityPoisha).toBe('116000000');
    expect(
      equity.json().report.checks.find((entry: { key: string }) => entry.key === 'EQUITY_TIES_TO_BALANCE_SHEET').passed,
    ).toBe(true);
  });

  it('proves the trial balance and drills a report line to journals and the reversed source', async () => {
    const trial = await get(fixture.ownerCookies, `/reports/trial-balance?periodId=${fixture.periods.november}`);
    expect(trial.statusCode, trial.body).toBe(200);
    expect(trial.json().report.trialBalance.balanced).toBe(true);
    expect(trial.json().report.trialBalance.totals.differencePoisha).toBe('0');

    const ledger = await get(
      fixture.ownerCookies,
      `/reports/general-ledger/${fixture.accounts.revenue}?from=2026-10-01&to=2026-10-31`,
    );
    expect(ledger.statusCode, ledger.body).toBe(200);
    const lines = ledger.json().report.lines;
    expect(lines.length).toBe(2);
    const original = lines.find((line: { status: string }) => line.status === 'REVERSED');
    const reversal = lines.find(
      (line: { status: string; journalId: string }) =>
        line.status === 'POSTED' && line.journalId !== original?.journalId,
    );
    expect(original).toBeTruthy();
    expect(reversal).toBeTruthy();
    expect(original.journalId).not.toBe(reversal.journalId);

    const journal = await get(fixture.ownerCookies, `/journals/${original.journalId}`);
    expect(journal.statusCode, journal.body).toBe(200);
    expect(journal.json().journal.status).toBe('REVERSED');
    expect(journal.json().journal.reversalReason).toContain('Reversed for period-boundary test');
    expect(journal.json().journal.sourceModule).toBe('SALES');
    expect(journal.json().journal.sourceDocId).toBe(fixture.documents.reversedInvoice);
    expect(journal.json().journal.branchCode).toBe('HQ');
    expect(journal.json().journal.sourceEvidence.kind).toBe('SALES_DOCUMENT');
    expect(journal.json().journal.sourceEvidence.reference).toBe('INV-2026-0001');
    expect(journal.json().journal.sourceEvidence.taxDecisionState).toBe('SUPPORTED');
    expect(journal.json().journal.sourceEvidence.rulePackVersion).toBe(TAX_PACK);

    const manual = await get(fixture.ownerCookies, `/journals/${fixture.journals.capital}`);
    expect(manual.statusCode, manual.body).toBe(200);
    expect(manual.json().journal.sourceEvidence.kind).toBe('MANUAL');
    expect(Array.isArray(manual.json().journal.auditTrail)).toBe(true);
  });

  it('excludes a reversed invoice from the VAT register while keeping the linked reversal in the GL', async () => {
    const october = await get(fixture.ownerCookies, `/reports/vat-sales-register?periodId=${fixture.periods.october}`);
    expect(october.statusCode, october.body).toBe(200);
    expect(october.json().report.rows).toHaveLength(0);
    expect(october.json().report.totals.vatPoisha).toBe('0');
    expect(october.json().report.totals.reversedDocumentCount).toBe(1);

    const november = await get(
      fixture.ownerCookies,
      `/reports/vat-sales-register?periodId=${fixture.periods.november}`,
    );
    expect(november.statusCode, november.body).toBe(200);
    const rows = november.json().report.rows as Array<{
      documentType: string;
      statutorySerial: string | null;
      vatPoisha: string;
      taxCategory: string;
    }>;
    expect(rows.some((row) => row.documentType === 'CREDIT_NOTE' && row.vatPoisha.startsWith('-'))).toBe(true);
    expect(rows.some((row) => row.taxCategory === 'TRADING_5')).toBe(true);
    expect(rows.some((row) => row.statutorySerial === 'M63-2026-0002')).toBe(true);
    expect(november.json().report.totals.vatPoisha).toBe('1450000');
    expect(november.json().report.totals.basePoisha).toBe('13000000');
    expect(november.json().report.totals.creditNoteVatPoisha).toBe('300000');
  });

  it('produces draft VAT 9.1 with zero variance, a DRAFT watermark and no filing claim', async () => {
    await database.pool.query(
      `INSERT INTO treasury_certificates (
         company_id, certificate_type, certificate_number, direction, party_id,
         certificate_date, base_poisha, tax_poisha, status, created_by
       ) VALUES ($1, 'VDS', 'VDS-RECEIVED-001', 'RECEIVED', $2, '2026-11-16', 1000000, 123456, 'DRAFT', $3)`,
      [fixture.companyId, fixture.partyId, fixture.ownerId],
    );
    const response = await get(fixture.ownerCookies, `/reports/vat-return?periodId=${fixture.periods.november}`);
    expect(response.statusCode, response.body).toBe(200);
    const report = response.json().report;
    expect(report.filing.status).toBe('DRAFT');
    expect(report.filing.canFile).toBe(false);
    expect(report.filing.watermark).toBe('DRAFT — NOT FILED');
    expect(report.filing.filingClaim).toBe('NONE');
    expect(report.template.reviewStatus).toBe('PENDING_TAX_COUNSEL');
    expect(report.zeroVariance).toBe(true);
    expect(report.canExport).toBe(true);
    expect(report.glProof.outputVatGlPoisha).toBe('1450000');
    expect(report.glProof.inputVatGlPoisha).toBe('600000');
    expect(report.totals.netPayablePoisha).toBe('850000');
    expect(report.parts.find((part: { part: number }) => part.part === 6)?.rows).toContainEqual(
      expect.objectContaining({
        labelEn: expect.stringContaining('Note 29:'),
        amountPoisha: '123456',
      }),
    );
    expect(report.exceptions.some((entry: { code: string }) => entry.code === 'OUTPUT_VAT_GL_VARIANCE')).toBe(false);
    expect(JSON.stringify(report)).not.toContain('auditor');
    expect(JSON.stringify(report)).not.toContain('filed successfully');
  });

  it('builds the Mushak 6.2.1 stock register from posted purchases in the requested period', async () => {
    const response = await get(fixture.ownerCookies, `/reports/mushak-6-2-1?periodId=${fixture.periods.november}`);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().report).toMatchObject({
      reportKey: 'MUSHAK_6_2_1',
      lineCount: 1,
      totalPurchaseValuePoisha: '4000000',
      totalSalesValuePoisha: '0',
      totalVatPoisha: '600000',
      rows: [
        expect.objectContaining({
          sku: 'RICE-5KG',
          date: '2026-11-08',
          openingQty: '10.0000',
          purchaseQty: '10.0000',
          closingQty: '20.0000',
          closingValuePoisha: '8000000',
        }),
      ],
    });
  });

  it('calculates the corporate tax schedule from the scoped general ledger', async () => {
    const response = await get(
      fixture.ownerCookies,
      `/reports/corporate-tax?periodId=${fixture.periods.november}&corporateTaxRateBps=2500`,
    );
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().schedule).toMatchObject({
      companyId: fixture.companyId,
      from: '2026-11-01',
      to: '2026-11-30',
      corporateTaxRateBps: 2500,
      grossReceiptsPoisha: '13000000',
      accountingProfitBeforeTaxPoisha: '12000000',
      taxableIncomePoisha: '12000000',
      regularCorporateTaxPoisha: '3000000',
    });
  });

  it('produces AR/AP ageing, stock valuation and a withholding register with control proofs', async () => {
    const ar = await get(fixture.ownerCookies, `/reports/ar-ageing?periodId=${fixture.periods.november}`);
    expect(ar.statusCode, ar.body).toBe(200);
    expect(ar.json().report.ageing.totals.NET).toBe('9450000');
    expect(ar.json().report.ageing.proof.agrees).toBe(true);
    expect(ar.json().report.canExport).toBe(true);

    const ap = await get(fixture.ownerCookies, `/reports/ap-ageing?periodId=${fixture.periods.november}`);
    expect(ap.statusCode, ap.body).toBe(200);
    expect(ap.json().report.ageing.totals.NET).toBe('3600000');
    expect(ap.json().report.ageing.proof.agrees).toBe(true);

    const stock = await get(fixture.ownerCookies, `/reports/stock-valuation?periodId=${fixture.periods.november}`);
    expect(stock.statusCode, stock.body).toBe(200);
    expect(stock.json().report.totalValuePoisha).toBe('8000000');
    expect(stock.json().report.glProof.differencePoisha).toBe('0');
    expect(stock.json().report.canExport).toBe(true);

    const withholding = await get(
      fixture.ownerCookies,
      `/reports/withholding-register?periodId=${fixture.periods.november}`,
    );
    expect(withholding.statusCode, withholding.body).toBe(200);
    const withholdingReport = withholding.json().report;
    expect(withholdingReport.rows.length).toBeGreaterThan(0);
    expect(withholdingReport.totals.some((entry: { taxType: string }) => entry.taxType === 'VDS')).toBe(true);
    expect(withholdingReport.totals.some((entry: { taxType: string }) => entry.taxType === 'TDS')).toBe(true);
  });

  it('returns CSV from the same server report and blocks a failed export', async () => {
    const response = await get(
      fixture.ownerCookies,
      `/reports/export/PROFIT_AND_LOSS?periodId=${fixture.periods.november}`,
    );
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers['content-type']).toContain('text/csv');
    const csv = response.body;
    expect(csv).toContain('# report_key,PROFIT_AND_LOSS');
    expect(csv).toContain('Revenue — total');
    expect(csv).toContain('SUMMARY,,Profit for the period');
    expect(csv).toContain('13000000');
    expect(csv).toContain('12000000');

    const exportAudit = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/reports/export-audit`,
      headers: authHeaders(fixture.ownerCookies),
      payload: {
        reportKey: 'PROFIT_AND_LOSS',
        format: 'XLSX',
        periodId: fixture.periods.november,
        rowCount: 4,
      },
    });
    expect(exportAudit.statusCode, exportAudit.body).toBe(200);
    expect(exportAudit.json().audited).toBe(true);

    const auditEvents = await database.pool.query<{ action: string }>(
      `SELECT action FROM audit_events WHERE company_id = $1 AND entity_type = 'report' ORDER BY created_at ASC`,
      [fixture.companyId],
    );
    expect(auditEvents.rows.filter((row) => row.action === 'report.exported').length).toBeGreaterThanOrEqual(2);

    const ledgerExport = await get(
      fixture.ownerCookies,
      `/reports/export/GENERAL_LEDGER?from=2026-10-01&to=2026-10-31&accountId=${fixture.accounts.revenue}`,
    );
    expect(ledgerExport.statusCode, ledgerExport.body).toBe(200);
    expect(ledgerExport.body).toContain('JE-2026-0003');
  });

  it('enforces report permissions and tenant isolation', async () => {
    const operator = await get(
      fixture.operatorCookies,
      `/reports/profit-and-loss?periodId=${fixture.periods.november}`,
    );
    expect(operator.statusCode).toBe(403);

    const auditor = await get(fixture.auditorCookies, `/reports/profit-and-loss?periodId=${fixture.periods.november}`);
    expect(auditor.statusCode, auditor.body).toBe(200);

    const otherCompany = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.otherCompanyId}/reports/profit-and-loss?periodId=${fixture.periods.november}`,
      headers: authHeaders(fixture.ownerCookies),
    });
    expect(otherCompany.statusCode).toBe(404);
  });

  it('detects a later-period reversal as a VAT timing variance and blocks the draft export', async () => {
    const reversal = await postLaterReversal(database, fixture);
    const november = await get(fixture.ownerCookies, `/reports/vat-return?periodId=${fixture.periods.november}`);
    expect(november.statusCode, november.body).toBe(200);
    const report = november.json().report;
    expect(report.zeroVariance).toBe(false);
    expect(report.canExport).toBe(false);
    expect(report.glProof.outputVatDifferencePoisha).not.toBe('0');
    expect(report.exceptions.some((entry: { code: string }) => entry.code === 'OUTPUT_VAT_GL_VARIANCE')).toBe(true);
    expect(report.exceptions.some((entry: { code: string }) => entry.code === 'REVERSED_DOCUMENT_TIMING')).toBe(true);

    const blocked = await get(
      fixture.ownerCookies,
      `/reports/export/VAT_RETURN_DRAFT?periodId=${fixture.periods.november}`,
    );
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().code).toBe('REPORT_EXPORT_BLOCKED');
    expect(blocked.json().details.checks.some((entry: { key: string }) => entry.key === 'VAT_OUTPUT_GL_PROOF')).toBe(
      true,
    );

    const audit = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companyId}/reports/export-audit`,
      headers: authHeaders(fixture.ownerCookies),
      payload: {
        reportKey: 'VAT_RETURN_DRAFT',
        format: 'PDF',
        periodId: fixture.periods.november,
      },
    });
    expect(audit.statusCode).toBe(409);
    expect(audit.json().code).toBe('REPORT_EXPORT_BLOCKED');
    expect(reversal.reversalJournalId).toBeTruthy();
  });

  it('shows the December reversal in December while keeping the November ageing in proof and removing it in December (FLOW-005)', async () => {
    const december = await get(fixture.ownerCookies, `/reports/profit-and-loss?periodId=${fixture.periods.december}`);
    expect(december.statusCode, december.body).toBe(200);
    expect(december.json().report.totals.revenuePoisha).toBe('-3000000');

    const novAr = await get(fixture.ownerCookies, `/reports/ar-ageing?periodId=${fixture.periods.november}`);
    expect(novAr.statusCode, novAr.body).toBe(200);
    expect(novAr.json().report.canExport).toBe(true);
    expect(novAr.json().report.ageing.proof.agrees).toBe(true);
    expect(novAr.json().report.ageing.proof.differencePoisha).toBe('0');
    expect(
      novAr
        .json()
        .report.ageing.rows.some(
          (row: { documentNo: string | null; outstandingPoisha: string }) =>
            row.documentNo === 'INV-2026-0004' && row.outstandingPoisha === '3450000',
        ),
    ).toBe(true);

    const decAr = await get(fixture.ownerCookies, `/reports/ar-ageing?periodId=${fixture.periods.december}`);
    expect(decAr.statusCode, decAr.body).toBe(200);
    expect(decAr.json().report.canExport).toBe(true);
    expect(decAr.json().report.ageing.proof.agrees).toBe(true);
    expect(decAr.json().report.ageing.proof.differencePoisha).toBe('0');
    expect(
      decAr.json().report.ageing.rows.some((row: { documentNo: string | null }) => row.documentNo === 'INV-2026-0004'),
    ).toBe(false);
  });

  it('includes only posted invoices above the Mushak 6.10 threshold', async () => {
    const { companyId, branchId, periods, ownerId, accounts, supplierId, itemId, warehouseId } = fixture;
    const enteredDocuments = [
      { base: 20_000_000n, vat: 3_000_000n, suffix: 'BOUNDARY' },
      { base: 20_000_100n, vat: 3_000_015n, suffix: 'QUALIFIES' },
    ];
    for (const [index, { base, vat, suffix }] of enteredDocuments.entries()) {
      const id = randomUUID();
      const number = `PB-610-${suffix}`;
      const date = `2026-12-${20 + index}`;
      await insertPostedJournal(database, {
        companyId,
        branchId,
        periodId: periods.december,
        number: `JE-2026-${61 + index}`,
        date,
        narration: number,
        sourceModule: 'PURCHASES',
        sourceDocId: id,
        sourceDocRef: number,
        createdBy: ownerId,
        lines: [
          { accountId: accounts.inventory, debit: base, credit: 0n },
          { accountId: accounts.inputVat, debit: vat, credit: 0n },
          { accountId: accounts.ap, debit: 0n, credit: base + vat, partyReference: 'SUP-001' },
        ],
      });
      await insertPurchaseDocument(database, {
        id,
        companyId,
        branchId,
        partyId: supplierId,
        status: 'POSTED',
        number,
        supplierInvoiceNo: `SUP-610-${suffix}`,
        date,
        dueDate: date,
        narration: number,
        base,
        vat,
        claimable: vat,
        createdBy: ownerId,
        postedBy: ownerId,
        accountId: accounts.inventory,
        itemId,
        warehouseId,
      });
    }
    const response = await get(fixture.ownerCookies, `/reports/mushak-6-10?periodId=${periods.december}`);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().report).toMatchObject({
      reportKey: 'MUSHAK_6_10',
      totalPurchaseValuePoisha: '20000100',
      totalSalesValuePoisha: '0',
      salesOver200k: [],
      purchasesOver200k: [
        expect.objectContaining({ documentNo: 'PB-610-QUALIFIES', valuePoisha: '20000100', vatPoisha: '3000015' }),
      ],
    });
  });

  describe('Card 10 · Branch scope, unsupported scope blocking and historical withholding reversals (FIN-05/06/07)', () => {
    async function setupIsolatedTaxCompany(tag: string) {
      const suffix = randomUUID().slice(0, 8);
      const coRes = await authed(
        app,
        fixture.ownerCookies,
        'POST',
        `/api/v1/organisations/${fixture.organisationId}/companies`,
        {
          legalName: `Card 10 ${tag} ${suffix} Ltd`,
          entityType: 'PRIVATE_LIMITED',
          industry: 'TRADING_DISTRIBUTION',
          tin: '123456789',
          bin: '123456789-0101',
          rjscNo: `C-${suffix}/2026`,
          address: 'House 12, Road 5, Banani, Dhaka 1213',
          phone: '+8801700000000',
          email: `c10-${suffix}@example.test`,
          reportingFramework: 'IFRS_FOR_SMES_BFRS',
        },
      );
      expect(coRes.statusCode, coRes.body).toBe(201);
      const coId = coRes.json().company.id as string;

      const fy26Res = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/fiscal-years`, {
        startDate: '2025-07-01',
        endDate: '2026-06-30',
      });
      expect(fy26Res.statusCode, fy26Res.body).toBe(201);
      const fy26Id = fy26Res.json().fiscalYear.id as string;
      const junePeriod = (fy26Res.json().fiscalYear.periods as Array<{ id: string; code: string }>).find(
        (p) => p.code === '2026-06',
      )!;

      const fy27Res = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/fiscal-years`, {
        startDate: '2026-07-01',
        endDate: '2027-06-30',
      });
      expect(fy27Res.statusCode, fy27Res.body).toBe(201);
      const julyPeriod = (fy27Res.json().fiscalYear.periods as Array<{ id: string; code: string }>).find(
        (p) => p.code === '2026-07',
      )!;

      const settingsRes = await authed(app, fixture.ownerCookies, 'PATCH', `/api/v1/companies/${coId}/settings`, {
        tax: { withholdingEntity: true, vatStatus: 'VAT_REGISTERED_15', filingFrequency: 'MONTHLY' },
      });
      expect(settingsRes.statusCode, settingsRes.body).toBe(200);

      const accountDefs = [
        {
          key: 'bank',
          code: '1010',
          nameEn: 'Main Bank',
          accountType: 'ASSET',
          subCategory: 'CURRENT_ASSET',
          controlSubledger: 'BANK_MFS',
        },
        {
          key: 'ar',
          code: '1110',
          nameEn: 'Trade AR',
          accountType: 'ASSET',
          subCategory: 'CURRENT_ASSET',
          controlSubledger: 'AR',
        },
        {
          key: 'inputVat',
          code: '1140',
          nameEn: 'VAT Current Account',
          accountType: 'ASSET',
          subCategory: 'CURRENT_ASSET',
          controlSubledger: 'VAT_CURRENT_ACCOUNT',
        },
        {
          key: 'ap',
          code: '2110',
          nameEn: 'Trade AP',
          accountType: 'LIABILITY',
          subCategory: 'CURRENT_LIABILITY',
          controlSubledger: 'AP',
        },
        {
          key: 'outputVat',
          code: '2120',
          nameEn: 'Output VAT Payable',
          accountType: 'LIABILITY',
          subCategory: 'CURRENT_LIABILITY',
          controlSubledger: 'NONE',
        },
        {
          key: 'vdsPayable',
          code: '2130',
          nameEn: 'VDS Withheld Payable',
          accountType: 'LIABILITY',
          subCategory: 'CURRENT_LIABILITY',
          controlSubledger: 'VDS_PAYABLE',
        },
        {
          key: 'tdsPayable',
          code: '2140',
          nameEn: 'TDS Withheld Payable',
          accountType: 'LIABILITY',
          subCategory: 'CURRENT_LIABILITY',
          controlSubledger: 'TDS_PAYABLE',
        },
        {
          key: 'reverseChargePayable',
          code: '2150',
          nameEn: 'Reverse Charge VAT',
          accountType: 'LIABILITY',
          subCategory: 'CURRENT_LIABILITY',
          controlSubledger: 'NONE',
        },
        {
          key: 'revenue',
          code: '4010',
          nameEn: 'Service Revenue',
          accountType: 'REVENUE',
          subCategory: 'OPERATING_REVENUE',
          controlSubledger: 'NONE',
        },
        {
          key: 'expense',
          code: '5200',
          nameEn: 'Operating Purchases',
          accountType: 'EXPENSE',
          subCategory: 'OPERATING_EXPENSE',
          controlSubledger: 'NONE',
        },
      ] as const;

      const accounts: Record<string, string> = {};
      for (const acc of accountDefs) {
        const res = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/accounts`, {
          code: acc.code,
          nameEn: acc.nameEn,
          accountType: acc.accountType,
          subCategory: acc.subCategory,
          ifrsCategory: 'OPERATING',
          controlSubledger: acc.controlSubledger,
          taxMapping: {},
          isActive: true,
        });
        expect(res.statusCode, res.body).toBe(201);
        accounts[acc.key] = res.json().account.id as string;
      }

      const salesPolicy = await authed(
        app,
        fixture.ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/sales/tax-policy/approval`,
        {
          reviewerName: 'External Tax Counsel',
          reviewerQualification: 'FCA, Bangladesh tax practice',
          sourceReference: `TAX-${suffix}`,
          reviewedAt: '2026-06-01',
          outputVatAccountId: accounts.outputVat!,
          rulePackVersion: TAX_PACK,
        },
      );
      expect(salesPolicy.statusCode, salesPolicy.body).toBe(200);

      const purchasePolicy = await authed(
        app,
        fixture.ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/purchases/tax-policy/approval`,
        {
          reviewerName: 'External Tax Counsel',
          reviewerQualification: 'FCA, Bangladesh tax practice',
          sourceReference: `TAX-${suffix}`,
          reviewedAt: '2026-06-01',
          inputVatAccountId: accounts.inputVat!,
          vdsPayableAccountId: accounts.vdsPayable!,
          tdsPayableAccountId: accounts.tdsPayable!,
          reverseChargePayableAccountId: accounts.reverseChargePayable!,
          rulePackVersion: TAX_PACK,
        },
      );
      expect(purchasePolicy.statusCode, purchasePolicy.body).toBe(200);

      const bankRes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/bank-accounts`, {
        name: 'Corporate Operating Bank',
        kind: 'BANK',
        provider: 'BRAC Bank',
        maskedNumber: '****4455',
        branch: 'Gulshan',
        glAccountId: accounts.bank!,
        openingBalance: '0.00',
        isPrincipal: true,
      });
      expect(bankRes.statusCode, bankRes.body).toBe(201);
      const bankAccountId = bankRes.json().bankAccount.id as string;

      const supRes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/parties`, {
        code: `SUP-${suffix}`,
        nameEn: `Tax Supplier ${suffix}`,
        type: 'SUPPLIER',
        bin: '1234567890123',
        tin: '123456789012',
        creditDays: 30,
        creditLimit: '5000000.00',
        isWithholdingBuyer: false,
        isGovernment: false,
      });
      expect(supRes.statusCode, supRes.body).toBe(201);
      const supplierId = supRes.json().party.id as string;

      return { coId, fy26Id, junePeriod, julyPeriod, accounts, bankAccountId, supplierId, suffix };
    }

    async function postPurchaseBillViaApi(
      coId: string,
      opts: {
        branchId: string | null;
        partyId: string;
        expenseAccountId: string;
        docDate: string;
        unitPrice: string;
        taxCategory: 'STANDARD_15' | 'EXEMPT';
        paymentMethod: 'BANK' | 'CASH';
        vdsApplicable: boolean;
        tdsNature: 'SUPPLY_OF_GOODS' | 'NONE';
        tag: string;
      },
    ): Promise<string> {
      const draftRes = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${coId}/purchases/documents`,
        headers: { ...authHeaders(fixture.ownerCookies), 'idempotency-key': randomUUID() },
        payload: {
          docType: 'PURCHASE_BILL',
          branchId: opts.branchId,
          partyId: opts.partyId,
          docDate: opts.docDate,
          dueDate: opts.docDate,
          paymentTermsDays: 30,
          supplierInvoiceNo: `PINV-${opts.tag}`,
          supplierInvoiceDate: opts.docDate,
          supplierMushak63Serial: `M63-${opts.tag}`,
          supplierMushak63Date: opts.docDate,
          narrationEn: `Purchase bill ${opts.tag}`,
          paymentMethod: opts.paymentMethod,
          vdsApplicable: opts.vdsApplicable,
          tdsNature: opts.tdsNature,
          lines: [
            {
              descriptionEn: `Item ${opts.tag}`,
              quantity: '1.0000',
              unit: 'lot',
              unitPrice: opts.unitPrice,
              discount: '0.00',
              taxCategory: opts.taxCategory,
              accountId: opts.expenseAccountId,
            },
          ],
        },
      });
      expect(draftRes.statusCode, draftRes.body).toBe(201);
      const billId = draftRes.json().document.id as string;

      let postRes = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${coId}/purchases/documents/${billId}/post`,
        headers: { ...authHeaders(fixture.ownerCookies), 'idempotency-key': randomUUID() },
      });
      if (postRes.statusCode === 409 && postRes.json().code === 'PURCHASE_DOCUMENT_APPROVAL_REQUIRED') {
        const appRes = await authed(
          app,
          fixture.ownerCookies,
          'POST',
          `/api/v1/companies/${coId}/purchases/documents/${billId}/approve`,
          { reason: 'Card 10 test approval' },
        );
        expect(appRes.statusCode, appRes.body).toBe(200);
        postRes = await app.inject({
          method: 'POST',
          url: `/api/v1/companies/${coId}/purchases/documents/${billId}/post`,
          headers: { ...authHeaders(fixture.ownerCookies), 'idempotency-key': randomUUID() },
        });
      }
      expect(postRes.statusCode, postRes.body).toBe(200);
      return billId;
    }

    async function postSalesInvoiceViaApi(
      coId: string,
      opts: {
        branchId: string | null;
        partyId: string;
        revenueAccountId: string;
        docDate: string;
        unitPrice: string;
        tag: string;
      },
    ): Promise<string> {
      const draftRes = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${coId}/sales/documents`,
        headers: { ...authHeaders(fixture.ownerCookies), 'idempotency-key': randomUUID() },
        payload: {
          docType: 'SALES_INVOICE',
          partyId: opts.partyId,
          branchId: opts.branchId,
          docDate: opts.docDate,
          paymentTermsDays: 30,
          narrationEn: `Sales invoice ${opts.tag}`,
          lines: [
            {
              lineNo: 1,
              descriptionEn: `Consulting ${opts.tag}`,
              quantity: '1',
              unit: 'job',
              unitPrice: opts.unitPrice,
              discount: '0.00',
              taxCategory: 'STANDARD_15',
              revenueAccountId: opts.revenueAccountId,
            },
          ],
        },
      });
      expect(draftRes.statusCode, draftRes.body).toBe(201);
      const docId = draftRes.json().document.id as string;

      let postRes = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${coId}/sales/documents/${docId}/post`,
        headers: { ...authHeaders(fixture.ownerCookies), 'idempotency-key': randomUUID() },
      });
      if (postRes.statusCode === 409 && postRes.json().code === 'SALES_DOCUMENT_APPROVAL_REQUIRED') {
        const appRes = await authed(
          app,
          fixture.ownerCookies,
          'POST',
          `/api/v1/companies/${coId}/sales/documents/${docId}/approve`,
          { reason: 'Card 10 test approval' },
        );
        expect(appRes.statusCode, appRes.body).toBe(200);
        postRes = await app.inject({
          method: 'POST',
          url: `/api/v1/companies/${coId}/sales/documents/${docId}/post`,
          headers: { ...authHeaders(fixture.ownerCookies), 'idempotency-key': randomUUID() },
        });
      }
      expect(postRes.statusCode, postRes.body).toBe(200);
      return docId;
    }

    function poishaToDecimal(poisha: string): string {
      const n = BigInt(poisha);
      const neg = n < 0n ? '-' : '';
      const abs = n < 0n ? -n : n;
      const major = abs / 100n;
      const minor = (abs % 100n).toString().padStart(2, '0');
      return `${neg}${major.toString()}.${minor}`;
    }

    const sumWht = (
      r: { totals: Array<{ taxType: string; status: string; amountPoisha: string }> },
      taxType: string,
      status?: string,
    ) =>
      r.totals
        .filter((t) => t.taxType === taxType && (status ? t.status === status : true))
        .reduce((acc, t) => acc + BigInt(t.amountPoisha), 0n);

    const sumDep = (r: { deposits: Array<{ totalPoisha: string }> }) =>
      r.deposits.reduce((acc, d) => acc + BigInt(d.totalPoisha), 0n);

    it('enforces consistent branch + UNASSIGNED partition across VAT/WHT registers and blocks branch-scoped VAT 9.1 (FIN-05)', async () => {
      const co = await setupIsolatedTaxCompany('FIN05');
      const brARes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${co.coId}/branches`, {
        code: 'BRA',
        nameEn: 'Branch A',
        isPrincipal: true,
      });
      expect(brARes.statusCode, brARes.body).toBe(201);
      const branchAId = brARes.json().branch.id as string;

      const brBRes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${co.coId}/branches`, {
        code: 'BRB',
        nameEn: 'Branch B',
        isPrincipal: false,
      });
      expect(brBRes.statusCode, brBRes.body).toBe(201);
      const branchBId = brBRes.json().branch.id as string;

      const custRes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${co.coId}/parties`, {
        code: `CUST-${co.suffix}`,
        nameEn: `Withholding Buyer ${co.suffix}`,
        type: 'CUSTOMER',
        bin: '5556667778889',
        tin: '999888777666',
        creditDays: 30,
        creditLimit: '5000000.00',
        isWithholdingBuyer: true,
        isGovernment: false,
      });
      expect(custRes.statusCode, custRes.body).toBe(201);
      const customerId = custRes.json().party.id as string;

      // Sales invoices across Branch A (100,000 + 15,000 VAT), Branch B (200,000 + 30,000 VAT), UNASSIGNED (50,000 + 7,500 VAT)
      await postSalesInvoiceViaApi(co.coId, {
        branchId: branchAId,
        partyId: customerId,
        revenueAccountId: co.accounts.revenue!,
        docDate: '2026-07-15',
        unitPrice: '1000.00',
        tag: `SA-${co.suffix}`,
      });
      await postSalesInvoiceViaApi(co.coId, {
        branchId: branchBId,
        partyId: customerId,
        revenueAccountId: co.accounts.revenue!,
        docDate: '2026-07-15',
        unitPrice: '2000.00',
        tag: `SB-${co.suffix}`,
      });
      await postSalesInvoiceViaApi(co.coId, {
        branchId: null,
        partyId: customerId,
        revenueAccountId: co.accounts.revenue!,
        docDate: '2026-07-15',
        unitPrice: '500.00',
        tag: `SU-${co.suffix}`,
      });

      // Purchase bills + full payments across Branch A, Branch B, UNASSIGNED
      const settlePurchase = async (branchId: string | null, unitPrice: string, grossStr: string, tag: string) => {
        const billId = await postPurchaseBillViaApi(co.coId, {
          branchId,
          partyId: co.supplierId,
          expenseAccountId: co.accounts.expense!,
          docDate: '2026-07-15',
          unitPrice,
          taxCategory: 'STANDARD_15',
          paymentMethod: 'BANK',
          vdsApplicable: true,
          tdsNature: 'SUPPLY_OF_GOODS',
          tag,
        });
        const prev = await authed(
          app,
          fixture.ownerCookies,
          'POST',
          `/api/v1/companies/${co.coId}/purchases/payments/preview`,
          {
            paymentDate: '2026-07-18',
            partyId: co.supplierId,
            allocations: [{ documentId: billId, amount: grossStr }],
          },
        );
        expect(prev.statusCode, prev.body).toBe(200);
        const payRes = await app.inject({
          method: 'POST',
          url: `/api/v1/companies/${co.coId}/purchases/payments`,
          headers: { ...authHeaders(fixture.ownerCookies), 'idempotency-key': randomUUID() },
          payload: {
            paymentDate: '2026-07-18',
            partyId: co.supplierId,
            branchId,
            bankAccountId: co.bankAccountId,
            amount: poishaToDecimal(prev.json().preview.totalCashPoisha as string),
            reference: `PAY-${tag}`,
            narrationEn: `Payment ${tag}`,
            allocations: [{ documentId: billId, amount: grossStr }],
          },
        });
        expect(payRes.statusCode, payRes.body).toBe(201);
        return payRes.json().payment.id as string;
      };

      const payAId = await settlePurchase(branchAId, '1000.00', '1150.00', `PA-${co.suffix}`);
      const payBId = await settlePurchase(branchBId, '2000.00', '2300.00', `PB-${co.suffix}`);
      await settlePurchase(null, '500.00', '575.00', `PU-${co.suffix}`);

      // Deposit Branch A VDS (15,000) + Branch B VDS (30,000) in ONE multi-branch treasury challan (45,000)
      const liabRes = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${co.coId}/treasury/liabilities?status=PENDING&limit=500`,
      );
      expect(liabRes.statusCode, liabRes.body).toBe(200);
      const vdsA = (liabRes.json().entries as Array<{ id: string; paymentId: string; taxType: string }>).find(
        (e) => e.paymentId === payAId && e.taxType === 'VDS',
      )!;
      const vdsB = (liabRes.json().entries as Array<{ id: string; paymentId: string; taxType: string }>).find(
        (e) => e.paymentId === payBId && e.taxType === 'VDS',
      )!;
      const challanRes = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${co.coId}/treasury/challans`,
        headers: { ...authHeaders(fixture.ownerCookies), 'idempotency-key': randomUUID() },
        payload: {
          depositDate: '2026-07-22',
          bankAccountId: co.bankAccountId,
          bankBranch: 'Gulshan Branch',
          depositReference: `CHL-FIN05-${co.suffix}`,
          evidenceReference: 'evidence/challan-fin05.pdf',
          items: [
            { liabilityId: vdsA.id, economicCode: '1/1141/0010/0311' },
            { liabilityId: vdsB.id, economicCode: '1/1141/0010/0311' },
          ],
        },
      });
      expect(challanRes.statusCode, challanRes.body).toBe(201);

      // Customer VDS certificate (40,000 poisha) for consolidated Note 29
      await database.pool.query(
        `INSERT INTO treasury_certificates (
           company_id, certificate_type, certificate_number, direction, party_id,
           certificate_date, base_poisha, tax_poisha, status, created_by
         ) VALUES ($1, 'VDS', $2, 'RECEIVED', $3, '2026-07-20', 400000, 40000, 'DRAFT', $4)`,
        [co.coId, `VDS-FIN05-${co.suffix}`, customerId, fixture.ownerId],
      );

      // 1. VAT 9.1 blocks non-ALL branch scopes across JSON and CSV export
      for (const path of [
        `/api/v1/companies/${co.coId}/reports/vat-return?periodId=${co.julyPeriod.id}&branchId=${branchAId}`,
        `/api/v1/companies/${co.coId}/reports/vat-return?periodId=${co.julyPeriod.id}&branchId=UNASSIGNED`,
        `/api/v1/companies/${co.coId}/reports/export/VAT_RETURN_DRAFT?periodId=${co.julyPeriod.id}&branchId=${branchAId}`,
        `/api/v1/companies/${co.coId}/reports/export/VAT_RETURN_DRAFT?periodId=${co.julyPeriod.id}&branchId=UNASSIGNED`,
      ]) {
        const blocked = await authed(app, fixture.ownerCookies, 'GET', path);
        expect(blocked.statusCode, blocked.body).toBe(400);
        expect(blocked.json().code).toBe('REPORT_BRANCH_SCOPE_UNSUPPORTED');
      }

      // 2. Consolidated VAT 9.1 counts Note 29 once (40,000) and shows ALL scope
      const consolidatedVat = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${co.coId}/reports/vat-return?periodId=${co.julyPeriod.id}`,
      );
      expect(consolidatedVat.statusCode, consolidatedVat.body).toBe(200);
      const vatReport = consolidatedVat.json().report;
      expect(vatReport.scope.branchScope).toBe('ALL');
      expect(vatReport.glProof.outputVatGlPoisha).toBe('52500');
      expect(vatReport.glProof.inputVatGlPoisha).toBe('52500');
      expect(vatReport.parts.find((part: { part: number }) => part.part === 6)?.rows).toContainEqual(
        expect.objectContaining({ labelEn: expect.stringContaining('Note 29:'), amountPoisha: '40000' }),
      );

      // 3. Branch A + Branch B + UNASSIGNED === ALL on VAT_SALES_REGISTER, VAT_PURCHASE_REGISTER, and WITHHOLDING_REGISTER
      const getScoped = async (endpoint: string, scopeQuery: string) => {
        const res = await authed(
          app,
          fixture.ownerCookies,
          'GET',
          `/api/v1/companies/${co.coId}/reports/${endpoint}?from=2026-07-01&to=2026-07-31${scopeQuery}`,
        );
        expect(res.statusCode, res.body).toBe(200);
        return res.json().report;
      };

      for (const endpoint of ['vat-sales-register', 'vat-purchase-register']) {
        const all = await getScoped(endpoint, '');
        const a = await getScoped(endpoint, `&branchId=${branchAId}`);
        const b = await getScoped(endpoint, `&branchId=${branchBId}`);
        const u = await getScoped(endpoint, '&branchId=UNASSIGNED');
        expect(a.scope.branchScope).toBe('BRANCH');
        expect(b.scope.branchScope).toBe('BRANCH');
        expect(u.scope.branchScope).toBe('UNASSIGNED');
        expect(BigInt(a.totals.basePoisha) + BigInt(b.totals.basePoisha) + BigInt(u.totals.basePoisha)).toBe(
          BigInt(all.totals.basePoisha),
        );
        expect(BigInt(a.totals.vatPoisha) + BigInt(b.totals.vatPoisha) + BigInt(u.totals.vatPoisha)).toBe(
          BigInt(all.totals.vatPoisha),
        );
        expect(all.totals.basePoisha).toBe('350000');
        expect(all.totals.vatPoisha).toBe('52500');
      }

      const wAll = await getScoped('withholding-register', '');
      const wA = await getScoped('withholding-register', `&branchId=${branchAId}`);
      const wB = await getScoped('withholding-register', `&branchId=${branchBId}`);
      const wU = await getScoped('withholding-register', '&branchId=UNASSIGNED');
      expect(sumWht(wA, 'VDS')).toBe(15000n);
      expect(sumWht(wB, 'VDS')).toBe(30000n);
      expect(sumWht(wU, 'VDS')).toBe(7500n);
      expect(sumWht(wA, 'VDS') + sumWht(wB, 'VDS') + sumWht(wU, 'VDS')).toBe(sumWht(wAll, 'VDS'));
      expect(sumWht(wA, 'TDS') + sumWht(wB, 'TDS') + sumWht(wU, 'TDS')).toBe(sumWht(wAll, 'TDS'));
      expect(sumWht(wA, 'VDS', 'DEPOSITED')).toBe(15000n);
      expect(sumWht(wB, 'VDS', 'DEPOSITED')).toBe(30000n);
      expect(sumWht(wU, 'VDS', 'DEPOSITED')).toBe(0n);
      expect(sumDep(wA)).toBe(15000n);
      expect(sumDep(wB)).toBe(30000n);
      expect(sumDep(wU)).toBe(0n);
      expect(wU.deposits).toHaveLength(0);
      expect(sumDep(wAll)).toBe(45000n);
    });

    it('blocks branch-scoped corporate-tax and ita-section30-audit and enforces dated cash payment cutoffs (FIN-06)', async () => {
      const co = await setupIsolatedTaxCompany('FIN06');
      const brRes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${co.coId}/branches`, {
        code: 'HQ06',
        nameEn: 'Main Branch',
        isPrincipal: true,
      });
      expect(brRes.statusCode, brRes.body).toBe(201);
      const branchId = brRes.json().branch.id as string;

      const billId = await postPurchaseBillViaApi(co.coId, {
        branchId,
        partyId: co.supplierId,
        expenseAccountId: co.accounts.expense!,
        docDate: '2026-07-15',
        unitPrice: '60000.00',
        taxCategory: 'EXEMPT',
        paymentMethod: 'CASH',
        vdsApplicable: false,
        tdsNature: 'NONE',
        tag: `CB-${co.suffix}`,
      });

      for (const path of [
        `/api/v1/companies/${co.coId}/reports/corporate-tax?from=2026-07-01&to=2026-07-31&branchId=${branchId}`,
        `/api/v1/companies/${co.coId}/reports/corporate-tax?from=2026-07-01&to=2026-07-31&branchId=UNASSIGNED`,
        `/api/v1/companies/${co.coId}/reports/ita-section30-audit?from=2026-07-01&to=2026-07-31&branchId=${branchId}`,
        `/api/v1/companies/${co.coId}/reports/ita-section30-audit?from=2026-07-01&to=2026-07-31&branchId=UNASSIGNED`,
      ]) {
        const blocked = await authed(app, fixture.ownerCookies, 'GET', path);
        expect(blocked.statusCode, blocked.body).toBe(400);
        expect(blocked.json().code).toBe('REPORT_BRANCH_SCOPE_UNSUPPORTED');
      }

      const julyCorpBefore = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${co.coId}/reports/corporate-tax?from=2026-07-01&to=2026-07-31`,
      );
      expect(julyCorpBefore.statusCode, julyCorpBefore.body).toBe(200);
      expect(julyCorpBefore.json().schedule.branchScope).toBe('ALL');
      expect(julyCorpBefore.json().schedule.scopeLabelEn).toContain('Company-wide consolidated (all branches)');
      expect(julyCorpBefore.json().schedule.section55AddBacks.cashPaymentsOver50kPoisha).toBe('6000000');

      // Allocate an August bank settlement against the July cash-method bill
      const augPay = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${co.coId}/purchases/payments`,
        headers: { ...authHeaders(fixture.ownerCookies), 'idempotency-key': randomUUID() },
        payload: {
          paymentDate: '2026-08-05',
          partyId: co.supplierId,
          branchId,
          bankAccountId: co.bankAccountId,
          amount: '60000.00',
          reference: `AUG-PAY-${co.suffix}`,
          narrationEn: 'August settlement after July cutoff',
          allocations: [{ documentId: billId, amount: '60000.00' }],
        },
      });
      expect(augPay.statusCode, augPay.body).toBe(201);

      const julyCorpAfter = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${co.coId}/reports/corporate-tax?from=2026-07-01&to=2026-07-31`,
      );
      expect(julyCorpAfter.statusCode, julyCorpAfter.body).toBe(200);
      expect(julyCorpAfter.json().schedule.section55AddBacks.cashPaymentsOver50kPoisha).toBe('6000000');

      const julyAudit = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${co.coId}/reports/ita-section30-audit?from=2026-07-01&to=2026-07-31`,
      );
      expect(julyAudit.statusCode, julyAudit.body).toBe(200);
      expect(julyAudit.json().audit.branchScope).toBe('ALL');
      expect(julyAudit.json().audit.scopeLabelEn).toContain('Company-wide consolidated (all branches)');
      expect(julyAudit.json().audit.cashOver50kPoisha).toBe('6000000');
    });

    it('preserves July-reversed June withholding liabilities in register/CSV/Tab-7 and reconciles GL control variances (FIN-07)', async () => {
      const co = await setupIsolatedTaxCompany('FIN07');

      const seedReversedTds = async (opts: {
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
          [origJId, co.coId, opts.origPeriodId, opts.origDate, `Orig ${opts.tag}`, fixture.ownerId],
        );
        await database.pool.query(
          `INSERT INTO journal_lines (company_id, journal_id, line_no, account_id, debit_poisha, credit_poisha)
           VALUES ($1,$2,1,$3,$4,0), ($1,$2,2,$5,0,$4)`,
          [co.coId, origJId, co.accounts.expense!, opts.amountPoisha.toString(), co.accounts.tdsPayable!],
        );
        await database.pool.query(
          `UPDATE journals SET status = 'POSTED', journal_number = $4, posted_at = now(), posted_by = $3
            WHERE company_id = $1 AND id = $2`,
          [co.coId, origJId, fixture.ownerId, `JE-WHT-O-${opts.tag}`],
        );
        await database.pool.query(
          `INSERT INTO journals (
             id, company_id, period_id, document_date, posting_date, source_module,
             narration_en, currency, status, reversal_of_journal_id, reversal_reason, created_by
           ) VALUES ($1,$2,$3,$4,$4,'REVERSAL',$5,'BDT','DRAFT',$6,$5,$7)`,
          [revJId, co.coId, opts.revPeriodId, opts.revDate, `Rev ${opts.tag}`, origJId, fixture.ownerId],
        );
        await database.pool.query(
          `INSERT INTO journal_lines (company_id, journal_id, line_no, account_id, debit_poisha, credit_poisha)
           VALUES ($1,$2,1,$3,0,$4), ($1,$2,2,$5,$4,0)`,
          [co.coId, revJId, co.accounts.expense!, opts.amountPoisha.toString(), co.accounts.tdsPayable!],
        );
        await database.pool.query(
          `UPDATE journals SET status = 'POSTED', journal_number = $4, posted_at = now(), posted_by = $3
            WHERE company_id = $1 AND id = $2`,
          [co.coId, revJId, fixture.ownerId, `JE-WHT-R-${opts.tag}`],
        );
        await database.pool.query(
          `UPDATE journals
              SET status = 'REVERSED', reversed_by_journal_id = $3, reversed_at = $4::timestamptz,
                  reversed_by = $5, reversal_reason = $6
            WHERE company_id = $1 AND id = $2`,
          [co.coId, origJId, revJId, `${opts.revDate}T10:00:00Z`, fixture.ownerId, `Rev ${opts.tag}`],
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
            co.coId,
            `PB-${opts.tag}`,
            `SI-${opts.tag}`,
            opts.origDate,
            co.supplierId,
            `Bill ${opts.tag}`,
            basePoisha.toString(),
            opts.amountPoisha.toString(),
            netCashPoisha.toString(),
            fixture.ownerId,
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
            co.coId,
            `PAY-${opts.tag}`,
            opts.origDate,
            co.supplierId,
            co.bankAccountId,
            netCashPoisha.toString(),
            opts.amountPoisha.toString(),
            basePoisha.toString(),
            origJId,
            `pay-${opts.tag}`,
            fixture.ownerId,
            `${opts.revDate}T10:00:00Z`,
            revJId,
          ],
        );
        await database.pool.query(
          `INSERT INTO purchase_payment_allocations (
             id, company_id, payment_id, document_id, amount_poisha, base_poisha, vds_poisha, tds_poisha, created_by
           ) VALUES ($1,$2,$3,$4,$5,$5,0,$6,$7)`,
          [allocId, co.coId, payId, billId, basePoisha.toString(), opts.amountPoisha.toString(), fixture.ownerId],
        );
        await database.pool.query(
          `INSERT INTO purchase_withholding_liabilities (
             id, company_id, source_type, bill_id, payment_id, allocation_id, party_id, tax_type, tax_period,
             base_poisha, rate_bps, amount_poisha, status, journal_id, created_by, reversed_at, reversed_by
           ) VALUES ($1,$2,'PAYMENT',$3,$4,$5,$6,'TDS','2026-06',$7,1000,$8,'REVERSED',$9,$10,$11::timestamptz,$10)`,
          [
            liabId,
            co.coId,
            billId,
            payId,
            allocId,
            co.supplierId,
            basePoisha.toString(),
            opts.amountPoisha.toString(),
            origJId,
            fixture.ownerId,
            `${opts.revDate}T10:00:00Z`,
          ],
        );
        return liabId;
      };

      const julyRevLiabId = await seedReversedTds({
        amountPoisha: 50_000n,
        origDate: '2026-06-25',
        origPeriodId: co.junePeriod.id,
        revDate: '2026-07-02',
        revPeriodId: co.julyPeriod.id,
        tag: `JUL-${co.suffix}`,
      });
      const juneRevLiabId = await seedReversedTds({
        amountPoisha: 20_000n,
        origDate: '2026-06-18',
        origPeriodId: co.junePeriod.id,
        revDate: '2026-06-22',
        revPeriodId: co.junePeriod.id,
        tag: `JUN-${co.suffix}`,
      });

      const regRes = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${co.coId}/reports/withholding-register?from=2025-07-01&to=2026-06-30`,
      );
      expect(regRes.statusCode, regRes.body).toBe(200);
      const regReport = regRes.json().report as {
        totals: Array<{ taxType: string; status: string; amountPoisha: string; count: number }>;
        rows: Array<{
          liabilityId: string;
          status: string;
          currentStatus?: string;
          effectiveReversalDate?: string | null;
          amountPoisha: string;
        }>;
      };
      expect(sumWht(regReport, 'TDS')).toBe(50000n);
      expect(regReport.rows).toContainEqual(
        expect.objectContaining({
          liabilityId: juneRevLiabId,
          status: 'REVERSED',
          currentStatus: 'REVERSED',
          effectiveReversalDate: '2026-06-22',
          amountPoisha: '20000',
        }),
      );
      expect(regReport.rows).toContainEqual(
        expect.objectContaining({
          liabilityId: julyRevLiabId,
          status: 'PENDING',
          currentStatus: 'REVERSED',
          effectiveReversalDate: '2026-07-02',
          amountPoisha: '50000',
        }),
      );

      const csvRes = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${co.coId}/reports/export/WITHHOLDING_REGISTER?from=2025-07-01&to=2026-06-30`,
      );
      expect(csvRes.statusCode, csvRes.body).toBe(200);
      const csvLines = csvRes.body.split(/\r?\n/);
      expect(
        csvLines.some(
          (line) => line.includes(`PB-JUL-${co.suffix}`) && line.includes(',PENDING,') && line.includes(',50000,'),
        ),
      ).toBe(true);
      expect(
        csvLines.some(
          (line) => line.includes(`PB-JUN-${co.suffix}`) && line.includes(',REVERSED,') && line.includes(',20000,'),
        ),
      ).toBe(true);

      const readTab7Rows = async () => {
        const packRes = await app.inject({
          method: 'GET',
          url: `/api/v1/companies/${co.coId}/reports/audit-pack/${co.fy26Id}`,
          headers: authHeaders(fixture.ownerCookies),
        });
        expect(packRes.statusCode, packRes.body).toBe(200);
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(packRes.rawPayload as unknown as Parameters<ExcelJS.Workbook['xlsx']['load']>[0]);
        const ws7 = wb.getWorksheet('Section 177 WHT Schedule')!;
        expect(ws7).toBeTruthy();
        const rows: unknown[][] = [];
        ws7.eachRow((row) => {
          rows.push(Array.isArray(row.values) ? row.values : []);
        });
        return rows;
      };

      const cleanRows = await readTab7Rows();
      const cleanTot = cleanRows.find((r) => r.includes('TOTAL SCHEDULE AMOUNTS'));
      const cleanProof = cleanRows.find((r) => r.some((v) => typeof v === 'string' && v.includes('Control proof')));
      expect(cleanTot).toBeTruthy();
      expect(cleanTot).toContain(500);
      expect(cleanTot).toContain('RECONCILED');
      expect(JSON.stringify(cleanProof)).toContain('GL Control TDS 500.00');
      expect(JSON.stringify(cleanProof)).toContain('Variance TDS 0.00');

      // Post an unlinked manual journal crediting 2140 TDS control in June by 10,000 poisha (100.00 BDT)
      const manualJId = randomUUID();
      await database.pool.query(
        `INSERT INTO journals (
           id, company_id, period_id, document_date, posting_date, source_module,
           narration_en, currency, status, created_by
         ) VALUES ($1,$2,$3,'2026-06-28','2026-06-28','MANUAL_JOURNAL','Unlinked TDS adjustment','BDT','DRAFT',$4)`,
        [manualJId, co.coId, co.junePeriod.id, fixture.ownerId],
      );
      await database.pool.query(
        `INSERT INTO journal_lines (company_id, journal_id, line_no, account_id, debit_poisha, credit_poisha)
         VALUES ($1,$2,1,$3,10000,0), ($1,$2,2,$4,0,10000)`,
        [co.coId, manualJId, co.accounts.expense!, co.accounts.tdsPayable!],
      );
      await database.pool.query(
        `UPDATE journals SET status = 'POSTED', journal_number = $4, posted_at = now(), posted_by = $3
          WHERE company_id = $1 AND id = $2`,
        [co.coId, manualJId, fixture.ownerId, `JE-MAN-${co.suffix}`],
      );

      const varianceRows = await readTab7Rows();
      const varianceTot = varianceRows.find((r) => r.includes('TOTAL SCHEDULE AMOUNTS'));
      const varianceProof = varianceRows.find((r) =>
        r.some((v) => typeof v === 'string' && v.includes('Control proof')),
      );
      expect(varianceTot).toContain('UNRECONCILED — CONTROL VARIANCE');
      expect(varianceTot).not.toContain('RECONCILED');
      expect(JSON.stringify(varianceProof)).toContain('GL Control TDS 600.00');
      expect(JSON.stringify(varianceProof)).toContain('Variance TDS -100.00');
    });

    it('reconstructs historical January corporate-tax and ita-section30-audit cutoffs after March asset disposal and payment reversal (Phase 00 Task 5)', async () => {
      const co = await setupIsolatedTaxCompany('P00T5');
      const janPeriodRes = await database.pool.query<{ id: string }>(
        `SELECT id FROM periods WHERE company_id = $1 AND code = '2027-01' LIMIT 1`,
        [co.coId],
      );
      const janPeriodId = janPeriodRes.rows[0]!.id;
      const febPeriodRes = await database.pool.query<{ id: string }>(
        `SELECT id FROM periods WHERE company_id = $1 AND code = '2027-02' LIMIT 1`,
        [co.coId],
      );
      const febPeriodId = febPeriodRes.rows[0]!.id;

      const createExtraAccount = async (
        code: string,
        nameEn: string,
        accountType: string,
        subCategory: string,
        controlSubledger = 'NONE',
      ) => {
        const res = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${co.coId}/accounts`, {
          code,
          nameEn,
          accountType,
          subCategory,
          ifrsCategory: 'OPERATING',
          controlSubledger,
          taxMapping: {},
          isActive: true,
        });
        expect(res.statusCode, res.body).toBe(201);
        return res.json().account.id as string;
      };

      const assetAccId = await createExtraAccount('1500', 'Office Equipment Cost', 'ASSET', 'NON_CURRENT_ASSET');
      const accumAccId = await createExtraAccount('1590', 'Accumulated Depreciation', 'ASSET', 'NON_CURRENT_ASSET');
      const deprAccId = await createExtraAccount('5250', 'Depreciation Expense', 'EXPENSE', 'OPERATING_EXPENSE');
      const gainAccId = await createExtraAccount('4900', 'Asset Disposal Gain', 'REVENUE', 'INVESTING_INCOME');
      const lossAccId = await createExtraAccount('5900', 'Asset Disposal Loss', 'EXPENSE', 'OPERATING_EXPENSE');
      const cashGlId = await createExtraAccount('1020', 'Petty Cash Drawer', 'ASSET', 'CURRENT_ASSET', 'BANK_MFS');

      const cashBankRes = await authed(
        app,
        fixture.ownerCookies,
        'POST',
        `/api/v1/companies/${co.coId}/bank-accounts`,
        {
          name: 'Office Cash Till',
          kind: 'CASH',
          provider: 'Cash',
          maskedNumber: 'CASH-01',
          branch: 'Dhaka',
          glAccountId: cashGlId,
          openingBalance: '0.00',
          isPrincipal: false,
        },
      );
      expect(cashBankRes.statusCode, cashBankRes.body).toBe(201);
      const cashBankAccountId = cashBankRes.json().bankAccount.id as string;

      // 1. Acquire fixed asset in January (2027-01-10) and run January depreciation (2027-01-31)
      const assetRes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${co.coId}/fixed-assets`, {
        assetCode: `AST-${co.suffix}`,
        nameEn: 'January Laser Printer',
        assetCategory: 'OFFICE_EQUIPMENT',
        acquisitionDate: '2027-01-10',
        originalCostBdt: '120000.00',
        salvageValueBdt: '0.00',
        usefulLifeMonths: 12,
        depreciationMethod: 'STRAIGHT_LINE',
        depreciationRateBps: 1000,
        taxWdvRateBps: 2000,
        assetAccountId: assetAccId,
        accumulatedDepreciationAccountId: accumAccId,
        depreciationExpenseAccountId: deprAccId,
      });
      expect(assetRes.statusCode, assetRes.body).toBe(201);
      const assetId = assetRes.json().asset.id as string;

      const deprRes = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${co.coId}/fixed-assets/depreciation-run`,
        headers: { ...authHeaders(fixture.ownerCookies), 'idempotency-key': randomUUID() },
        payload: { periodId: janPeriodId, runDate: '2027-01-31' },
      });
      expect(deprRes.statusCode, deprRes.body).toBe(200);

      // 2. Post a January purchase bill and pay > 50k via CASH account on 2027-01-15
      const billId = await postPurchaseBillViaApi(co.coId, {
        branchId: null,
        partyId: co.supplierId,
        expenseAccountId: co.accounts.expense!,
        docDate: '2027-01-15',
        unitPrice: '60000.00',
        taxCategory: 'EXEMPT',
        paymentMethod: 'BANK',
        vdsApplicable: false,
        tdsNature: 'NONE',
        tag: `JAN-${co.suffix}`,
      });

      const cashPayRes = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${co.coId}/purchases/payments`,
        headers: { ...authHeaders(fixture.ownerCookies), 'idempotency-key': randomUUID() },
        payload: {
          paymentDate: '2027-01-15',
          partyId: co.supplierId,
          bankAccountId: cashBankAccountId,
          amount: '60000.00',
          reference: `CASH-JAN-${co.suffix}`,
          narrationEn: 'January cash settlement over 50k',
          allocations: [{ documentId: billId, amount: '60000.00' }],
        },
      });
      expect(cashPayRes.statusCode, cashPayRes.body).toBe(201);
      const cashPaymentId = cashPayRes.json().payment.id as string;

      // 3. Capture January historical corporate-tax and ita-section30-audit before March events
      const janCorpBeforeRes = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${co.coId}/reports/corporate-tax?from=2027-01-01&to=2027-01-31`,
      );
      expect(janCorpBeforeRes.statusCode, janCorpBeforeRes.body).toBe(200);
      const janCorpBefore = janCorpBeforeRes.json().schedule as {
        section55AddBacks: { cashPaymentsOver50kPoisha: string };
        depreciationTiming: {
          accountingDepreciationPoisha: string;
          thirdScheduleTaxDepreciationPoisha: string;
          accountingPpeCarryingPoisha: string;
          taxBasePpePoisha: string;
        };
      };

      const janAuditBeforeRes = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${co.coId}/reports/ita-section30-audit?from=2027-01-01&to=2027-01-31`,
      );
      expect(janAuditBeforeRes.statusCode, janAuditBeforeRes.body).toBe(200);
      const janAuditBefore = janAuditBeforeRes.json().audit as {
        cashOver50kPoisha: string;
        unverifiedPsrExpensePoisha: string;
        violations: { cashPaymentCount: number; unverifiedPsrBillCount: number };
      };

      expect(BigInt(janCorpBefore.depreciationTiming.accountingPpeCarryingPoisha)).toBeGreaterThan(0n);
      expect(BigInt(janCorpBefore.depreciationTiming.taxBasePpePoisha)).toBeGreaterThan(0n);
      expect(BigInt(janCorpBefore.depreciationTiming.accountingDepreciationPoisha)).toBeGreaterThan(0n);
      expect(BigInt(janCorpBefore.depreciationTiming.thirdScheduleTaxDepreciationPoisha)).toBeGreaterThan(0n);
      expect(janCorpBefore.section55AddBacks.cashPaymentsOver50kPoisha).toBe('6000000');
      expect(janAuditBefore.cashOver50kPoisha).toBe('6000000');
      expect(janAuditBefore.violations.cashPaymentCount).toBe(1);
      expect(janAuditBefore.unverifiedPsrExpensePoisha).toBe('6000000');
      expect(janAuditBefore.violations.unverifiedPsrBillCount).toBe(1);

      // 4. Run February depreciation (2027-02-28) so March disposal is permitted, then dispose in March (2027-03-15),
      //    reverse January cash payment in March (2027-03-20), and mutate parties.psr_verified on the supplier
      const febDeprRes = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${co.coId}/fixed-assets/depreciation-run`,
        headers: { ...authHeaders(fixture.ownerCookies), 'idempotency-key': randomUUID() },
        payload: { periodId: febPeriodId, runDate: '2027-02-28' },
      });
      expect(febDeprRes.statusCode, febDeprRes.body).toBe(200);
      const febRunId = febDeprRes.json().run.id as string;

      const febCorpBeforeRevRes = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${co.coId}/reports/corporate-tax?from=2027-02-01&to=2027-02-28`,
      );
      expect(febCorpBeforeRevRes.statusCode, febCorpBeforeRevRes.body).toBe(200);
      const febCorpBeforeRev = febCorpBeforeRevRes.json().schedule as typeof janCorpBefore;
      expect(BigInt(febCorpBeforeRev.depreciationTiming.accountingDepreciationPoisha)).toBeGreaterThan(0n);

      // Reverse February depreciation (DEPRECIATION_REVERSAL) and verify February nets to 0 and restores January PPE carrying/tax base
      const revFebDeprRes = await authed(
        app,
        fixture.ownerCookies,
        'POST',
        `/api/v1/companies/${co.coId}/fixed-assets/reverse`,
        {
          eventId: febRunId,
          kind: 'DEPRECIATION',
          reason: 'Test DEPRECIATION_REVERSAL cutoff reconstruction',
        },
      );
      expect(revFebDeprRes.statusCode, revFebDeprRes.body).toBe(200);

      const febAfterDeprRevRes = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${co.coId}/reports/corporate-tax?from=2027-02-01&to=2027-02-28`,
      );
      expect(febAfterDeprRevRes.statusCode, febAfterDeprRevRes.body).toBe(200);
      const febAfterDeprRev = febAfterDeprRevRes.json().schedule as typeof janCorpBefore;
      expect(febAfterDeprRev.depreciationTiming.accountingDepreciationPoisha).toBe('0');
      expect(febAfterDeprRev.depreciationTiming.accountingPpeCarryingPoisha).toBe(
        janCorpBefore.depreciationTiming.accountingPpeCarryingPoisha,
      );
      expect(febAfterDeprRev.depreciationTiming.taxBasePpePoisha).toBe(
        janCorpBefore.depreciationTiming.taxBasePpePoisha,
      );

      // Re-run February depreciation so March disposal can proceed
      const febReDeprRes = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${co.coId}/fixed-assets/depreciation-run`,
        headers: { ...authHeaders(fixture.ownerCookies), 'idempotency-key': randomUUID() },
        payload: { periodId: febPeriodId, runDate: '2027-02-28' },
      });
      expect(febReDeprRes.statusCode, febReDeprRes.body).toBe(200);

      const disposeRes = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${co.coId}/fixed-assets/${assetId}/dispose`,
        headers: { ...authHeaders(fixture.ownerCookies), 'idempotency-key': randomUUID() },
        payload: {
          disposalDate: '2027-03-15',
          proceedsBdt: '110000.00',
          bankAccountId: co.bankAccountId,
          gainAccountId: gainAccId,
          lossAccountId: lossAccId,
          notes: 'March disposal after January cutoff',
        },
      });
      expect(disposeRes.statusCode, disposeRes.body).toBe(200);

      const reversePayRes = await authed(
        app,
        fixture.ownerCookies,
        'POST',
        `/api/v1/companies/${co.coId}/purchases/payments/${cashPaymentId}/reverse`,
        {
          date: '2027-03-20',
          reason: 'March reversal of January cash payment',
        },
      );
      expect(reversePayRes.statusCode, reversePayRes.body).toBe(200);

      await database.pool.query(`UPDATE parties SET psr_verified = true WHERE company_id = $1 AND id = $2`, [
        co.coId,
        co.supplierId,
      ]);

      // 5. Re-query January: historical values must remain identical to pre-disposal / pre-reversal snapshot
      const janCorpAfterRes = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${co.coId}/reports/corporate-tax?from=2027-01-01&to=2027-01-31`,
      );
      expect(janCorpAfterRes.statusCode, janCorpAfterRes.body).toBe(200);
      const janCorpAfter = janCorpAfterRes.json().schedule as typeof janCorpBefore;

      expect(janCorpAfter.depreciationTiming.accountingPpeCarryingPoisha).toBe(
        janCorpBefore.depreciationTiming.accountingPpeCarryingPoisha,
      );
      expect(janCorpAfter.depreciationTiming.taxBasePpePoisha).toBe(janCorpBefore.depreciationTiming.taxBasePpePoisha);
      expect(janCorpAfter.depreciationTiming.accountingDepreciationPoisha).toBe(
        janCorpBefore.depreciationTiming.accountingDepreciationPoisha,
      );
      expect(janCorpAfter.depreciationTiming.thirdScheduleTaxDepreciationPoisha).toBe(
        janCorpBefore.depreciationTiming.thirdScheduleTaxDepreciationPoisha,
      );
      expect(janCorpAfter.section55AddBacks.cashPaymentsOver50kPoisha).toBe(
        janCorpBefore.section55AddBacks.cashPaymentsOver50kPoisha,
      );

      const janAuditAfterRes = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${co.coId}/reports/ita-section30-audit?from=2027-01-01&to=2027-01-31`,
      );
      expect(janAuditAfterRes.statusCode, janAuditAfterRes.body).toBe(200);
      const janAuditAfter = janAuditAfterRes.json().audit as typeof janAuditBefore;
      expect(janAuditAfter.cashOver50kPoisha).toBe(janAuditBefore.cashOver50kPoisha);
      expect(janAuditAfter.violations.cashPaymentCount).toBe(janAuditBefore.violations.cashPaymentCount);
      expect(janAuditAfter.unverifiedPsrExpensePoisha).toBe(janAuditBefore.unverifiedPsrExpensePoisha);
      expect(janAuditAfter.violations.unverifiedPsrBillCount).toBe(janAuditBefore.violations.unverifiedPsrBillCount);

      // 6. Query March: PPE carrying and tax base reflect zeroed post-disposal balance;
      //    and querying Jan..Mar (cutoff >= 2027-03-20 reversal) excludes the reversed cash payment
      const marCorpRes = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${co.coId}/reports/corporate-tax?from=2027-03-01&to=2027-03-31`,
      );
      expect(marCorpRes.statusCode, marCorpRes.body).toBe(200);
      const marCorp = marCorpRes.json().schedule as typeof janCorpBefore;
      expect(marCorp.depreciationTiming.accountingPpeCarryingPoisha).toBe('0');
      expect(marCorp.depreciationTiming.taxBasePpePoisha).toBe('0');

      const q1CorpRes = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${co.coId}/reports/corporate-tax?from=2027-01-01&to=2027-03-31`,
      );
      expect(q1CorpRes.statusCode, q1CorpRes.body).toBe(200);
      const q1Corp = q1CorpRes.json().schedule as typeof janCorpBefore;
      expect(q1Corp.section55AddBacks.cashPaymentsOver50kPoisha).toBe('0');

      const q1AuditRes = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${co.coId}/reports/ita-section30-audit?from=2027-01-01&to=2027-03-31`,
      );
      expect(q1AuditRes.statusCode, q1AuditRes.body).toBe(200);
      const q1Audit = q1AuditRes.json().audit as typeof janAuditBefore;
      expect(q1Audit.cashOver50kPoisha).toBe('0');
      expect(q1Audit.violations.cashPaymentCount).toBe(0);

      // 7. Reverse the March disposal (DISPOSAL_REVERSAL) and verify March PPE balance restores to February closing
      const revDisposalRes = await authed(
        app,
        fixture.ownerCookies,
        'POST',
        `/api/v1/companies/${co.coId}/fixed-assets/reverse`,
        {
          eventId: assetId,
          kind: 'DISPOSAL',
          reason: 'Test DISPOSAL_REVERSAL cutoff reconstruction',
        },
      );
      expect(revDisposalRes.statusCode, revDisposalRes.body).toBe(200);

      const marAfterDisposalRevRes = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${co.coId}/reports/corporate-tax?from=2027-03-01&to=2027-03-31`,
      );
      expect(marAfterDisposalRevRes.statusCode, marAfterDisposalRevRes.body).toBe(200);
      const marAfterDisposalRev = marAfterDisposalRevRes.json().schedule as typeof janCorpBefore;
      expect(marAfterDisposalRev.depreciationTiming.accountingPpeCarryingPoisha).toBe(
        febCorpBeforeRev.depreciationTiming.accountingPpeCarryingPoisha,
      );
      expect(marAfterDisposalRev.depreciationTiming.taxBasePpePoisha).toBe(
        febCorpBeforeRev.depreciationTiming.taxBasePpePoisha,
      );
    });
  });

  describe('Card 11 · Report integrity, snapshot consistency, claims, large poisha & issued reproducibility (REP-001/002/003, FIN-07/08)', () => {
    function sheetText(ws: ExcelJS.Worksheet): string {
      const lines: string[] = [];
      ws.eachRow((row) => {
        const vals = (row.values as unknown[]).slice(1).map((cell) => {
          if (cell === null || cell === undefined) return '';
          if (typeof cell === 'object' && 'text' in cell) {
            return String((cell as { text: unknown }).text ?? '');
          }
          return String(cell);
        });
        lines.push(vals.join(' | '));
      });
      return lines.join('\n');
    }

    function rowText(ws: ExcelJS.Worksheet, rowNumber: number): string {
      const vals = (ws.getRow(rowNumber).values as unknown[])
        .slice(1)
        .map((cell) => (cell == null ? '' : String(cell)));
      return vals.join(' | ');
    }

    async function setupCard11Company(
      tag: string,
      reportingFramework: 'IFRS_FRC_ADOPTED' | 'IFRS_FOR_SMES_BFRS' = 'IFRS_FRC_ADOPTED',
    ) {
      const suffix = `${tag}-${randomUUID().slice(0, 6)}`;
      const coRes = await authed(
        app,
        fixture.ownerCookies,
        'POST',
        `/api/v1/organisations/${fixture.organisationId}/companies`,
        {
          legalName: `Card 11 ${suffix} Ltd`,
          entityType: 'PRIVATE_LIMITED',
          industry: 'TRADING_DISTRIBUTION',
          tin: '123456789',
          bin: '123456789-0101',
          rjscNo: `C11-${suffix}/2026`,
          address: 'House 11, Road 11, Banani, Dhaka 1213',
          phone: '+8801700000011',
          email: `c11-${suffix}@example.test`,
          reportingFramework,
        },
      );
      expect(coRes.statusCode, coRes.body).toBe(201);
      const coId = coRes.json().company.id as string;

      // Clear BIN and TIN so missing statutory registration state can be verified explicitly
      await database.pool.query(`UPDATE companies SET bin = NULL, tin = NULL WHERE id = $1`, [coId]);

      const fy26Res = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/fiscal-years`, {
        startDate: '2025-07-01',
        endDate: '2026-06-30',
      });
      expect(fy26Res.statusCode, fy26Res.body).toBe(201);
      const fy26Id = fy26Res.json().fiscalYear.id as string;
      const june26Period = (fy26Res.json().fiscalYear.periods as Array<{ id: string; code: string }>).find(
        (p) => p.code === '2026-06',
      )!;

      const fy28Res = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/fiscal-years`, {
        startDate: '2027-07-01',
        endDate: '2028-06-30',
      });
      expect(fy28Res.statusCode, fy28Res.body).toBe(201);
      const fy28Id = fy28Res.json().fiscalYear.id as string;
      const june28Period = (fy28Res.json().fiscalYear.periods as Array<{ id: string; code: string }>).find(
        (p) => p.code === '2028-06',
      )!;

      const accountDefs = [
        {
          key: 'bank',
          code: '1010',
          nameEn: 'Operating Bank',
          accountType: 'ASSET',
          subCategory: 'CURRENT_ASSET',
          controlSubledger: 'BANK_MFS',
        },
        {
          key: 'revenue',
          code: '4010',
          nameEn: 'Service Revenue',
          accountType: 'REVENUE',
          subCategory: 'OPERATING_REVENUE',
          controlSubledger: 'NONE',
        },
        {
          key: 'expense',
          code: '5200',
          nameEn: 'Operating Expense',
          accountType: 'EXPENSE',
          subCategory: 'OPERATING_EXPENSE',
          controlSubledger: 'NONE',
        },
      ] as const;

      const accounts: Record<string, string> = {};
      for (const acc of accountDefs) {
        const res = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/accounts`, {
          code: acc.code,
          nameEn: acc.nameEn,
          accountType: acc.accountType,
          subCategory: acc.subCategory,
          ifrsCategory: 'OPERATING',
          controlSubledger: acc.controlSubledger,
          taxMapping: {},
          isActive: true,
        });
        expect(res.statusCode, res.body).toBe(201);
        accounts[acc.key] = res.json().account.id as string;
      }

      return { coId, fy26Id, fy28Id, june26Period, june28Period, accounts };
    }

    async function postV2Journal(
      coId: string,
      input: {
        date: string;
        narration: string;
        lines: Array<{ accountId: string; debit: string; credit: string }>;
      },
    ) {
      const sessionRes = await database.pool.query<{ id: string }>(
        `SELECT id FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [fixture.ownerId],
      );
      const sessionId = sessionRes.rows[0]?.id ?? randomUUID();
      return withTransaction(database.pool, (client) =>
        postSystemJournalWithinTransaction(client, {
          organisationId: fixture.organisationId,
          actorUserId: fixture.ownerId,
          sessionId,
          ip: '127.0.0.1',
          userAgent: 'card11-integration-test',
          requestId: randomUUID(),
          companyId: coId,
          date: input.date,
          narration: input.narration,
          sourceModule: 'MANUAL_JOURNAL',
          lines: input.lines,
        }),
      );
    }

    it('REP-001: holds a single REPEATABLE READ READ ONLY snapshot across all 9 audit-pack tabs under concurrent mid-export posting', async () => {
      const { coId, fy26Id, accounts } = await setupCard11Company('rep001');

      await postV2Journal(coId, {
        date: '2026-06-10',
        narration: 'Initial baseline revenue',
        lines: [
          { accountId: accounts.bank!, debit: '5000.00', credit: '0.00' },
          { accountId: accounts.revenue!, debit: '0.00', credit: '5000.00' },
        ],
      });

      const pack = await generateNineTabAuditPack(coId, fy26Id, database.pool, {
        validateExportable: true,
        issuerLabel: 'Test Owner',
        versionNumber: 1,
        onAfterInitialReads: async () => {
          // Concurrent write commits on a separate pool connection mid-export
          await postV2Journal(coId, {
            date: '2026-06-15',
            narration: 'Concurrent BDT 1,000 mid-export posting',
            lines: [
              { accountId: accounts.bank!, debit: '1000.00', credit: '0.00' },
              { accountId: accounts.revenue!, debit: '0.00', credit: '1000.00' },
            ],
          });
        },
      });

      const wbBefore = new ExcelJS.Workbook();
      await wbBefore.xlsx.load(pack.buffer as unknown as ArrayBuffer);
      const summaryBefore = sheetText(wbBefore.worksheets[0]!);
      const plBefore = sheetText(wbBefore.worksheets[1]!);
      const bsBefore = sheetText(wbBefore.worksheets[2]!);
      const tbBefore = sheetText(wbBefore.worksheets[7]!);
      const glAndAuditBefore = sheetText(wbBefore.worksheets[8]!);

      // All tabs consistently reflect the pre-concurrent 5,000.00 snapshot
      expect(summaryBefore).toContain('5000');
      expect(plBefore).toContain('5000');
      expect(bsBefore).toContain('5000');
      expect(tbBefore).toContain('5000');
      expect(glAndAuditBefore).toContain('Initial baseline revenue');
      expect(glAndAuditBefore).not.toContain('Concurrent BDT 1,000 mid-export posting');

      // A subsequent export consistently includes 6,000.00 across every tab
      const packAfter = await generateNineTabAuditPack(coId, fy26Id, database.pool, {
        validateExportable: true,
        issuerLabel: 'Test Owner',
        versionNumber: 2,
      });
      const wbAfter = new ExcelJS.Workbook();
      await wbAfter.xlsx.load(packAfter.buffer as unknown as ArrayBuffer);
      expect(sheetText(wbAfter.worksheets[0]!)).toContain('6000');
      expect(sheetText(wbAfter.worksheets[1]!)).toContain('6000');
      expect(sheetText(wbAfter.worksheets[2]!)).toContain('6000');
      expect(sheetText(wbAfter.worksheets[7]!)).toContain('6000');
      expect(sheetText(wbAfter.worksheets[8]!)).toContain('Concurrent BDT 1,000 mid-export posting');
    });

    it('REP-002 / FIN-08: emits honest per-sheet provenance, missing BIN status, IFRS 18 cutoff, and v2 digest scope across FY26 and FY28', async () => {
      const { coId, fy26Id, fy28Id, accounts } = await setupCard11Company('rep002', 'IFRS_FRC_ADOPTED');

      await postV2Journal(coId, {
        date: '2026-06-10',
        narration: 'FY26 v2 baseline journal',
        lines: [
          { accountId: accounts.bank!, debit: '2500.00', credit: '0.00' },
          { accountId: accounts.revenue!, debit: '0.00', credit: '2500.00' },
        ],
      });
      await postV2Journal(coId, {
        date: '2028-06-10',
        narration: 'FY28 v2 journal',
        lines: [
          { accountId: accounts.bank!, debit: '3500.00', credit: '0.00' },
          { accountId: accounts.revenue!, debit: '0.00', credit: '3500.00' },
        ],
      });

      const resFy26 = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/audit-pack/${fy26Id}`,
      );
      expect(resFy26.statusCode, resFy26.body).toBe(200);
      expect(resFy26.headers['x-report-version-id']).toBeTruthy();
      expect(resFy26.headers['x-report-template-version']).toBe('bd-audit-pack-v2');
      expect(resFy26.headers['x-report-snapshot-sha256']).toMatch(/^[a-f0-9]{64}$/);
      expect(resFy26.headers['x-report-version-number']).toBe('1');

      const wb26 = new ExcelJS.Workbook();
      await wb26.xlsx.load(resFy26.rawPayload as unknown as ArrayBuffer);
      expect(wb26.worksheets).toHaveLength(9);
      for (const ws of wb26.worksheets) {
        const banner = rowText(ws, 2);
        expect(banner, `Missing PROVENANCE Row-2 banner on ${ws.name}`).toContain('PROVENANCE |');
        const allText = sheetText(ws);
        expect(allText, `Banned claim on ${ws.name}`).not.toContain('Verified Statutory Entity');
        expect(allText, `Premature IFRS 18 claim on ${ws.name}`).not.toContain('IFRS 18 Mandatory Subtotal');
      }

      const summary26 = sheetText(wb26.worksheets[0]!);
      const pl26 = sheetText(wb26.worksheets[1]!);
      const glAndAudit26 = sheetText(wb26.worksheets[8]!);
      expect(summary26).toContain('BIN Not Recorded (Unregistered / Missing)');
      expect(summary26).toContain('FULL_LINE_IDENTITY_V2');
      expect(pl26).toContain('Pre-IFRS 18');
      expect(glAndAudit26).toContain('VERIFIED (v2 line-identity)');

      // FY28 (post 2027-01-01 effective date) under IFRS_FRC_ADOPTED -> Pending Reviewer Confirmation
      const resFy28 = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/audit-pack/${fy28Id}`,
      );
      expect(resFy28.statusCode).toBe(200);
      const wb28 = new ExcelJS.Workbook();
      await wb28.xlsx.load(resFy28.rawPayload as unknown as ArrayBuffer);
      const pl28 = sheetText(wb28.worksheets[1]!);
      expect(pl28).toContain('POST_2027_IFRS_18_PENDING_REVIEW');
      expect(pl28).toContain('pending reviewer confirmation');
      expect(pl28).not.toContain('IFRS 18 Mandatory Subtotal');

      // Switch to IFRS_FOR_SMES_BFRS -> Not Full IFRS 18
      await database.pool.query(`UPDATE companies SET reporting_framework = 'IFRS_FOR_SMES_BFRS' WHERE id = $1`, [
        coId,
      ]);
      const resSme28 = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/audit-pack/${fy28Id}`,
      );
      expect(resSme28.statusCode).toBe(200);
      const wbSme28 = new ExcelJS.Workbook();
      await wbSme28.xlsx.load(resSme28.rawPayload as unknown as ArrayBuffer);
      const plSme28 = sheetText(wbSme28.worksheets[1]!);
      expect(plSme28).toContain('NON_FULL_IFRS_MANAGEMENT_PRESENTATION');
      expect(plSme28).toContain('Subtotal (Management presentation)');
      expect(plSme28).not.toContain('IFRS 18 Mandatory Subtotal');
    });

    it('REP-003: preserves exact signed ±9,007,199,254,740,993 poisha across API JSON, CSV export, and Audit Pack XLSX without .94 float collapse', async () => {
      const { coId, fy26Id, june26Period, accounts } = await setupCard11Company('rep003');

      await postV2Journal(coId, {
        date: '2026-06-15',
        narration: 'Large positive poisha revenue (2^53 + 1)',
        lines: [
          { accountId: accounts.bank!, debit: '90071992547409.93', credit: '0.00' },
          { accountId: accounts.revenue!, debit: '0.00', credit: '90071992547409.93' },
        ],
      });
      await postV2Journal(coId, {
        date: '2026-06-15',
        narration: 'Large expense yielding exact negative profit -(2^53 + 1) and negative bank',
        lines: [
          { accountId: accounts.expense!, debit: '180143985094819.86', credit: '0.00' },
          { accountId: accounts.bank!, debit: '0.00', credit: '180143985094819.86' },
        ],
      });

      const plApi = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/profit-and-loss?periodId=${june26Period.id}`,
      );
      expect(plApi.statusCode, plApi.body).toBe(200);
      expect(plApi.json().report.totals.revenuePoisha).toBe('9007199254740993');
      expect(plApi.json().report.totals.operatingExpensesPoisha).toBe('18014398509481986');
      expect(plApi.json().report.totals.profitForPeriodPoisha).toBe('-9007199254740993');

      const bsApi = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/balance-sheet?periodId=${june26Period.id}`,
      );
      expect(bsApi.statusCode, bsApi.body).toBe(200);
      expect(bsApi.json().report.totals.totalAssetsPoisha).toBe('-9007199254740993');
      expect(bsApi.json().report.totals.imbalancePoisha).toBe('0');

      const tbApi = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/trial-balance?periodId=${june26Period.id}`,
      );
      expect(tbApi.statusCode, tbApi.body).toBe(200);
      expect(JSON.stringify(tbApi.json().report)).toContain('9007199254740993');

      // CSV export check: exact signed decimals, zero .94 drift, zero leading-apostrophe mangling
      const plCsv = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/export/PROFIT_AND_LOSS?periodId=${june26Period.id}`,
      );
      expect(plCsv.statusCode).toBe(200);
      expect(plCsv.body).toContain('90071992547409.93');
      expect(plCsv.body).toContain('-90071992547409.93');
      expect(plCsv.body).toContain('180143985094819.86');
      expect(plCsv.body).not.toContain('90071992547409.94');
      expect(plCsv.body).not.toContain("'-90071992547409.93");

      // Audit Pack XLSX check: Tabs 1, 2, 3, 8, 9 preserve exact string digits
      const packRes = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/audit-pack/${fy26Id}`,
      );
      expect(packRes.statusCode).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(packRes.rawPayload as unknown as ArrayBuffer);
      const summaryText = sheetText(wb.worksheets[0]!);
      const plText = sheetText(wb.worksheets[1]!);
      const bsText = sheetText(wb.worksheets[2]!);
      const tbText = sheetText(wb.worksheets[7]!);
      const glAndAuditText = sheetText(wb.worksheets[8]!);

      expect(summaryText).toContain('90071992547409.93');
      expect(plText).toContain('90071992547409.93');
      expect(plText).toContain('-90071992547409.93');
      expect(bsText).toContain('-90071992547409.93');
      expect(tbText).toContain('90071992547409.93');
      expect(glAndAuditText).toContain('90071992547409.93');
      for (const ws of wb.worksheets) {
        expect(sheetText(ws), `Float drift in ${ws.name}`).not.toContain('90071992547409.94');
      }
    });

    it('FIN-07 / Reproducibility: records immutable issued versions, links amendments, reproduces byte-identical CSV & pre-amendment Audit Pack, and enforces company isolation', async () => {
      const { coId, fy26Id, june26Period, accounts } = await setupCard11Company('repro');

      await postV2Journal(coId, {
        date: '2026-06-10',
        narration: 'Pre-amendment baseline posting',
        lines: [
          { accountId: accounts.bank!, debit: '4000.00', credit: '0.00' },
          { accountId: accounts.revenue!, debit: '0.00', credit: '4000.00' },
        ],
      });

      const packV1 = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/audit-pack/${fy26Id}`,
      );
      expect(packV1.statusCode, packV1.body).toBe(200);
      const v1Id = String(packV1.headers['x-report-version-id']);
      const v1Sha = String(packV1.headers['x-report-snapshot-sha256']);
      const v1ArtifactSha = String(packV1.headers['x-report-artifact-sha256']);
      expect(packV1.headers['x-report-version-number']).toBe('1');
      expect(packV1.headers['x-report-template-version']).toBe('bd-audit-pack-v2');
      expect(createHash('sha256').update(packV1.rawPayload).digest('hex')).toBe(v1ArtifactSha);

      const csvV1 = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/export/PROFIT_AND_LOSS?periodId=${june26Period.id}`,
      );
      expect(csvV1.statusCode, csvV1.body).toBe(200);
      const csvV1Id = String(csvV1.headers['x-report-version-id']);
      const csvV1Sha = String(csvV1.headers['x-report-snapshot-sha256']);
      const csvV1ArtifactSha = String(csvV1.headers['x-report-artifact-sha256']);
      expect(createHash('sha256').update(csvV1.rawPayload).digest('hex')).toBe(csvV1ArtifactSha);

      // Mutate ledger and company metadata AFTER v1 issuance
      await postV2Journal(coId, {
        date: '2026-06-12',
        narration: 'Post-close accrual adjustment',
        lines: [
          { accountId: accounts.bank!, debit: '500.00', credit: '0.00' },
          { accountId: accounts.revenue!, debit: '0.00', credit: '500.00' },
        ],
      });
      await database.pool.query(`UPDATE companies SET bin = '123456789-0101', tin = '999888777' WHERE id = $1`, [coId]);

      const packV2 = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/audit-pack/${fy26Id}?amendmentReason=Post-close+accrual+adjustment`,
      );
      expect(packV2.statusCode, packV2.body).toBe(200);
      const v2Id = String(packV2.headers['x-report-version-id']);
      expect(packV2.headers['x-report-version-number']).toBe('2');

      const v2Meta = await authed(app, fixture.ownerCookies, 'GET', `/api/v1/companies/${coId}/reports/issued/${v2Id}`);
      expect(v2Meta.statusCode, v2Meta.body).toBe(200);
      const versionObj = v2Meta.json().version;
      expect(versionObj.supersedesVersionId).toBe(v1Id);
      expect(versionObj.amendmentReason).toBe('Post-close accrual adjustment');
      expect(versionObj.templateVersion).toBe('bd-audit-pack-v2');
      expect(versionObj.issuer?.label).toBeTruthy();
      expect(versionObj.reviewStatus).toBeTruthy();
      expect(versionObj.sourceJournalAnchor?.postingDate).toBe('2026-06-12');

      const listRes = await authed(app, fixture.ownerCookies, 'GET', `/api/v1/companies/${coId}/reports/issued`);
      expect(listRes.statusCode).toBe(200);
      expect((listRes.json().versions as Array<{ versionId: string }>).map((v) => v.versionId)).toEqual(
        expect.arrayContaining([v1Id, v2Id, csvV1Id]),
      );

      // Reproducing v1 Audit Pack returns pre-amendment 4000 totals and missing BIN status
      const v1Repro = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/issued/${v1Id}/download`,
      );
      expect(v1Repro.statusCode, v1Repro.body).toBe(200);
      expect(v1Repro.headers['x-report-snapshot-sha256']).toBe(v1Sha);
      expect(v1Repro.headers['x-report-template-version']).toBe('bd-audit-pack-v2');
      const wbRepro = new ExcelJS.Workbook();
      await wbRepro.xlsx.load(v1Repro.rawPayload as unknown as ArrayBuffer);
      const reproSummary = sheetText(wbRepro.worksheets[0]!);
      const reproTb = sheetText(wbRepro.worksheets[7]!);
      const reproGlAndAudit = sheetText(wbRepro.worksheets[8]!);
      expect(reproSummary).toContain('BIN Not Recorded (Unregistered / Missing)');
      expect(reproTb).toContain('4000');
      expect(reproTb).not.toContain('4500');
      expect(reproGlAndAudit).toContain('Pre-amendment baseline posting');
      expect(reproGlAndAudit).not.toContain('Post-close accrual adjustment');

      // Reproducing v1 CSV returns exact SHA-256 byte-for-byte
      const csvV1Repro = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/issued/${csvV1Id}/download`,
      );
      expect(csvV1Repro.statusCode, csvV1Repro.body).toBe(200);
      expect(createHash('sha256').update(csvV1Repro.rawPayload).digest('hex')).toBe(csvV1ArtifactSha);
      expect(csvV1Repro.headers['x-report-snapshot-sha256']).toBe(csvV1Sha);
      expect(csvV1Repro.headers['x-report-artifact-sha256']).toBe(csvV1ArtifactSha);

      // Cross-company isolation: otherCompanyId cannot inspect or download coId issued versions
      const crossCo = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${fixture.otherCompanyId}/reports/issued/${v1Id}`,
      );
      expect(crossCo.statusCode).toBe(404);
    });
  });

  describe('Phase 00 Task 4 · SQL sales summary KPIs & metadata-driven IFRS 18 classification', () => {
    it('computes SQL /sales/summary KPIs accurately beyond 100 open invoices without pagination truncation', async () => {
      const suffix = `sum-${randomUUID().slice(0, 6)}`;
      const coRes = await authed(
        app,
        fixture.ownerCookies,
        'POST',
        `/api/v1/organisations/${fixture.organisationId}/companies`,
        {
          legalName: `Sales Summary ${suffix} Ltd`,
          entityType: 'PRIVATE_LIMITED',
          industry: 'SERVICES_IT',
          tin: '123456789',
          bin: '123456789-0101',
          rjscNo: `SUM-${suffix}/2026`,
          address: 'House 11, Road 11, Banani, Dhaka 1213',
          phone: '+8801700000011',
          email: `sum-${suffix}@example.test`,
          reportingFramework: 'IFRS_FRC_ADOPTED',
        },
      );
      expect(coRes.statusCode, coRes.body).toBe(201);
      const coId = coRes.json().company.id as string;

      const partyRes = await database.pool.query<{ id: string }>(
        `INSERT INTO parties (company_id, code, name_en, type)
         VALUES ($1, 'CUST-SUM', 'Summary Customer Ltd', 'CUSTOMER') RETURNING id`,
        [coId],
      );
      const partyId = partyRes.rows[0]!.id;

      const fyRes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/fiscal-years`, {
        startDate: '2026-07-01',
        endDate: '2027-06-30',
      });
      expect(fyRes.statusCode, fyRes.body).toBe(201);

      const bankAcctRes = await database.pool.query<{ id: string }>(
        `INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, ifrs_category, control_subledger)
         VALUES ($1, '1010', 'Bank', 'ASSET', 'CURRENT_ASSET', 'NA_BALANCE_SHEET', 'BANK_MFS') RETURNING id`,
        [coId],
      );
      const revAcctRes = await database.pool.query<{ id: string }>(
        `INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, ifrs_category, control_subledger)
         VALUES ($1, '4110', 'Service Revenue', 'REVENUE', 'OPERATING_REVENUE', 'OPERATING', 'NONE') RETURNING id`,
        [coId],
      );
      const bankMasterRes = await database.pool.query<{ id: string }>(
        `INSERT INTO bank_accounts (company_id, name, kind, gl_account_id)
         VALUES ($1, 'Main Bank', 'BANK', $2) RETURNING id`,
        [coId, bankAcctRes.rows[0]!.id],
      );
      const bankAccountId = bankMasterRes.rows[0]!.id;
      const bankGlId = bankAcctRes.rows[0]!.id;
      const revGlId = revAcctRes.rows[0]!.id;

      const sessionRes = await database.pool.query<{ id: string }>(
        `SELECT id FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [fixture.ownerId],
      );
      const sessionId = sessionRes.rows[0]?.id ?? randomUUID();

      async function postDummyJournal(date: string, narration: string): Promise<string> {
        const posted = await withTransaction(database.pool, (client) =>
          postSystemJournalWithinTransaction(client, {
            organisationId: fixture.organisationId,
            actorUserId: fixture.ownerId,
            sessionId,
            ip: '127.0.0.1',
            userAgent: 'task4-summary-test',
            requestId: randomUUID(),
            companyId: coId,
            date,
            narration,
            sourceModule: 'MANUAL_JOURNAL',
            lines: [
              { accountId: bankGlId, debit: '100.00', credit: '0.00' },
              { accountId: revGlId, debit: '0.00', credit: '100.00' },
            ],
          }),
        );
        return posted.id;
      }

      // Seed 120 POSTED open invoices (100 current, 20 overdue as of 2026-12-01), each 100,000 poisha (1,000.00 BDT)
      for (let i = 1; i <= 120; i += 1) {
        const isOverdue = i <= 20;
        const dueDate = isOverdue ? '2026-11-15' : '2026-12-30';
        const docId = randomUUID();
        await database.pool.query(
          `INSERT INTO sales_documents (
             id, company_id, doc_type, status, document_no, statutory_serial, statutory_series,
             party_id, doc_date, due_date, payment_terms_days, currency, narration_en,
             subtotal_poisha, discount_poisha, vat_poisha, gross_poisha,
             tax_pack_version, tax_decision_state, tax_snapshot_json, created_by
           ) VALUES ($1,$2,'SALES_INVOICE','DRAFT',NULL,NULL,NULL,$3,'2026-11-01',$4,15,'BDT',$5,100000,0,0,100000,$6,'SUPPORTED','{}'::jsonb,$7)`,
          [docId, coId, partyId, dueDate, `Open invoice ${i}`, TAX_PACK, fixture.ownerId],
        );
        await database.pool.query(
          `UPDATE sales_documents
              SET status = 'POSTED', document_no = $3, statutory_serial = $4, statutory_series = 'M63',
                  posted_at = now(), posted_by = $5
            WHERE company_id = $1 AND id = $2`,
          [
            coId,
            docId,
            `INV-SUM-${String(i).padStart(4, '0')}`,
            `M63-SUM-${String(i).padStart(4, '0')}`,
            fixture.ownerId,
          ],
        );
      }

      // 1 REVERSED invoice (must be excluded from open/overdue/draft, counted in totalDocumentCount)
      const reversedInvId = randomUUID();
      const invReversalJournalId = await postDummyJournal('2026-11-02', 'Reversal journal for INV-SUM-REV');
      await database.pool.query(
        `INSERT INTO sales_documents (
           id, company_id, doc_type, status, document_no, statutory_serial, statutory_series,
           party_id, doc_date, due_date, payment_terms_days, currency, narration_en,
           subtotal_poisha, discount_poisha, vat_poisha, gross_poisha,
           tax_pack_version, tax_decision_state, tax_snapshot_json, created_by
         ) VALUES ($1,$2,'SALES_INVOICE','DRAFT',NULL,NULL,NULL,$3,'2026-11-01','2026-11-10',10,'BDT','Reversed inv',500000,0,0,500000,$4,'SUPPORTED','{}'::jsonb,$5)`,
        [reversedInvId, coId, partyId, TAX_PACK, fixture.ownerId],
      );
      await database.pool.query(
        `UPDATE sales_documents
            SET status = 'POSTED', document_no = 'INV-SUM-REV', statutory_serial = 'M63-SUM-REV',
                statutory_series = 'M63', posted_at = now(), posted_by = $3
          WHERE company_id = $1 AND id = $2`,
        [coId, reversedInvId, fixture.ownerId],
      );
      await database.pool.query(
        `UPDATE sales_documents
            SET status = 'REVERSED', reversed_at = now(), reversed_by = $3, reversal_journal_id = $4
          WHERE company_id = $1 AND id = $2`,
        [coId, reversedInvId, fixture.ownerId, invReversalJournalId],
      );

      // 2 DRAFT / APPROVED invoices (50,000 + 75,000 = 125,000 poisha)
      await database.pool.query(
        `INSERT INTO sales_documents (
           company_id, doc_type, status, party_id, doc_date, due_date,
           payment_terms_days, currency, narration_en, subtotal_poisha, discount_poisha,
           vat_poisha, gross_poisha, created_by
         ) VALUES
           ($1,'SALES_INVOICE','DRAFT',$2,'2026-11-20','2026-12-20',30,'BDT','Draft inv',50000,0,0,50000,$3),
           ($1,'SALES_INVOICE','APPROVED',$2,'2026-11-21','2026-12-21',30,'BDT','Approved inv',75000,0,0,75000,$3)`,
        [coId, partyId, fixture.ownerId],
      );

      // 1 active quotation (25,000 poisha) + 1 CONVERTED quotation (99,000 poisha, excluded from quotationCount/amount)
      await database.pool.query(
        `INSERT INTO sales_documents (
           company_id, doc_type, status, party_id, doc_date, due_date,
           payment_terms_days, currency, narration_en, subtotal_poisha, discount_poisha,
           vat_poisha, gross_poisha, created_by
         ) VALUES
           ($1,'SALES_QUOTATION','DRAFT',$2,'2026-11-22','2026-12-22',30,'BDT','Active quote',25000,0,0,25000,$3),
           ($1,'PROFORMA_INVOICE','CONVERTED',$2,'2026-11-23','2026-12-23',30,'BDT','Converted proforma',99000,0,0,99000,$3)`,
        [coId, partyId, fixture.ownerId],
      );

      // 2 POSTED receipts (40,000 + 60,000 = 100,000) + 1 REVERSED receipt (88,000, excluded)
      const rctJ1 = await postDummyJournal('2026-11-25', 'Receipt 1 journal');
      const rctJ2 = await postDummyJournal('2026-11-26', 'Receipt 2 journal');
      const rctJ3 = await postDummyJournal('2026-11-27', 'Receipt 3 journal');
      const rctJ3Rev = await postDummyJournal('2026-11-28', 'Receipt 3 reversal journal');
      await database.pool.query(
        `INSERT INTO sales_receipts (
           company_id, status, receipt_number, receipt_date, party_id, bank_account_id,
           amount_poisha, journal_id, idempotency_key, created_by
         ) VALUES
           ($1,'POSTED','RCT-SUM-001','2026-11-25',$2,$3,40000,$4,'sum-rct-1',$7),
           ($1,'POSTED','RCT-SUM-002','2026-11-26',$2,$3,60000,$5,'sum-rct-2',$7),
           ($1,'POSTED','RCT-SUM-003','2026-11-27',$2,$3,88000,$6,'sum-rct-3',$7)`,
        [coId, partyId, bankAccountId, rctJ1, rctJ2, rctJ3, fixture.ownerId],
      );
      await database.pool.query(
        `UPDATE sales_receipts
            SET status = 'REVERSED', reversed_at = now(), reversed_by = $2, reversal_journal_id = $3
          WHERE company_id = $1 AND receipt_number = 'RCT-SUM-003'`,
        [coId, fixture.ownerId, rctJ3Rev],
      );

      const res = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/sales/summary?overdueAsOf=2026-12-01`,
      );
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json().summary).toEqual({
        overdueAsOf: '2026-12-01',
        openInvoiceCount: 120,
        outstandingPoisha: '12000000',
        outstandingBdt: '120000.00',
        overdueInvoiceCount: 20,
        overduePoisha: '2000000',
        overdueBdt: '20000.00',
        postedReceiptCount: 2,
        collectedPoisha: '100000',
        collectedBdt: '1000.00',
        draftInvoiceCount: 2,
        quotationCount: 1,
        draftAndQuotationPoisha: '150000',
        draftAndQuotationBdt: '1500.00',
        totalDocumentCount: 125,
      });

      const invalidRes = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/sales/summary?overdueAsOf=not-a-date`,
      );
      expect(invalidRes.statusCode).toBe(400);
    });

    it('classifies custom 6-digit account 902000 via taxClassification and statementNoteRef instead of code prefixes or name substrings', async () => {
      const suffix = `ifrs-${randomUUID().slice(0, 6)}`;
      const coRes = await authed(
        app,
        fixture.ownerCookies,
        'POST',
        `/api/v1/organisations/${fixture.organisationId}/companies`,
        {
          legalName: `Metadata IFRS ${suffix} Ltd`,
          entityType: 'PRIVATE_LIMITED',
          industry: 'SERVICES_IT',
          tin: '123456789',
          bin: '123456789-0101',
          rjscNo: `IFRS-${suffix}/2026`,
          address: 'House 11, Road 11, Banani, Dhaka 1213',
          phone: '+8801700000011',
          email: `ifrs-${suffix}@example.test`,
          reportingFramework: 'IFRS_FRC_ADOPTED',
        },
      );
      expect(coRes.statusCode, coRes.body).toBe(201);
      const coId = coRes.json().company.id as string;

      const fyRes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/fiscal-years`, {
        startDate: '2025-07-01',
        endDate: '2026-06-30',
      });
      expect(fyRes.statusCode, fyRes.body).toBe(201);
      const junePeriod = (fyRes.json().fiscalYear.periods as Array<{ id: string; code: string }>).find(
        (p) => p.code === '2026-06',
      )!;

      const bankRes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/accounts`, {
        code: '1010',
        nameEn: 'Operating Bank',
        accountType: 'ASSET',
        subCategory: 'CURRENT_ASSET',
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger: 'BANK_MFS',
        taxMapping: {},
        isActive: true,
      });
      expect(bankRes.statusCode, bankRes.body).toBe(201);
      const bankId = bankRes.json().account.id as string;

      const currentTaxRes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/accounts`, {
        code: '5510',
        nameEn: 'Current Income Tax',
        accountType: 'EXPENSE',
        subCategory: 'TAX_EXPENSE',
        ifrsCategory: 'INCOME_TAX',
        controlSubledger: 'NONE',
        statementNoteRef: 'Note 26',
        taxClassification: 'CURRENT_TAX',
        taxMapping: {},
        isActive: true,
      });
      expect(currentTaxRes.statusCode, currentTaxRes.body).toBe(201);
      const currentTaxId = currentTaxRes.json().account.id as string;

      const customDeferredRes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/accounts`, {
        code: '902000',
        nameEn: 'Statutory Tax Timing 902000',
        accountType: 'EXPENSE',
        subCategory: 'TAX_EXPENSE',
        ifrsCategory: 'INCOME_TAX',
        controlSubledger: 'NONE',
        statementNoteRef: 'Note 99',
        taxClassification: 'DEFERRED_TAX',
        taxMapping: {},
        isActive: true,
      });
      expect(customDeferredRes.statusCode, customDeferredRes.body).toBe(201);
      expect(customDeferredRes.json().account.statementNoteRef).toBe('Note 99');
      expect(customDeferredRes.json().account.taxClassification).toBe('DEFERRED_TAX');
      const customDeferredId = customDeferredRes.json().account.id as string;

      const sessionRes = await database.pool.query<{ id: string }>(
        `SELECT id FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [fixture.ownerId],
      );
      await withTransaction(database.pool, (client) =>
        postSystemJournalWithinTransaction(client, {
          organisationId: fixture.organisationId,
          actorUserId: fixture.ownerId,
          sessionId: sessionRes.rows[0]?.id ?? randomUUID(),
          ip: '127.0.0.1',
          userAgent: 'task4-metadata-test',
          requestId: randomUUID(),
          companyId: coId,
          date: '2026-06-15',
          narration: 'Current and timing tax provision',
          sourceModule: 'MANUAL_JOURNAL',
          lines: [
            { accountId: currentTaxId, debit: '100.00', credit: '0.00' },
            { accountId: customDeferredId, debit: '250.00', credit: '0.00' },
            { accountId: bankId, debit: '0.00', credit: '350.00' },
          ],
        }),
      );

      const pnlRes = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/profit-and-loss?periodId=${junePeriod.id}`,
      );
      expect(pnlRes.statusCode, pnlRes.body).toBe(200);
      const report = pnlRes.json().report;
      expect(report.totals.deferredTaxPoisha).toBe('25000');
      expect(report.totals.currentTaxPoisha).toBe('10000');
      expect(report.totals.taxExpensePoisha).toBe('35000');

      const taxSection = (
        report.sections as Array<{
          key: string;
          lines: Array<{ accountCode: string; noteRef?: string | null; taxClassification?: string }>;
        }>
      ).find((section) => section.key === 'incomeTax');
      expect(taxSection).toBeTruthy();
      const customLine = taxSection!.lines.find((line) => line.accountCode === '902000');
      expect(customLine).toBeTruthy();
      expect(customLine!.noteRef).toBe('Note 99');
      expect(customLine!.taxClassification).toBe('DEFERRED_TAX');

      const drillRes = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/statements/drill-down?noteRef=Note%2099&from=2026-06-01&to=2026-06-30`,
      );
      expect(drillRes.statusCode, drillRes.body).toBe(200);
      expect(
        (drillRes.json().drillDown.level1.accounts as Array<{ accountCode: string }>).some(
          (account) => account.accountCode === '902000',
        ),
      ).toBe(true);

      const cumulativeUrl = `/api/v1/companies/${coId}/reports/statements/drill-down?accountScope=profit&from=0001-01-01&to=2026-07-31`;
      const cumulativeDrill = await authed(app, fixture.ownerCookies, 'GET', cumulativeUrl);
      expect(cumulativeDrill.statusCode, cumulativeDrill.body).toBe(200);
      const { level1, level2 } = cumulativeDrill.json().drillDown;
      expect(level1.accounts.map((account: { accountId: string }) => account.accountId)).not.toContain(bankId);
      const provisionLines = level2.journals.filter(
        (line: { narration: string }) => line.narration === 'Current and timing tax provision',
      );
      expect(provisionLines).toHaveLength(2);
      expect(new Set(provisionLines.map((line: { lineId: string }) => line.lineId)).size).toBe(2);
      const first = await authed(app, fixture.ownerCookies, 'GET', cumulativeUrl + '&limit=1');
      const second = await authed(app, fixture.ownerCookies, 'GET', cumulativeUrl + '&limit=1&offset=1');
      expect(first.statusCode, first.body).toBe(200);
      expect(second.statusCode, second.body).toBe(200);
      expect(first.json().drillDown.level2).toMatchObject({ count: 1, total: level2.count });
      expect(second.json().drillDown.level2).toMatchObject({ count: 1, total: level2.count });
      expect(first.json().drillDown.level2.journals[0].lineId).not.toBe(
        second.json().drillDown.level2.journals[0].lineId,
      );

      const tbRes = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/trial-balance?periodId=${junePeriod.id}`,
      );
      expect(tbRes.statusCode, tbRes.body).toBe(200);
      const tbRow = (
        tbRes.json().report.trialBalance.rows as Array<{ accountCode: string; statementNoteRef?: string | null }>
      ).find((r) => r.accountCode === '902000');
      expect(tbRow?.statementNoteRef).toBe('Note 99');

      const patchRes = await authed(
        app,
        fixture.ownerCookies,
        'PATCH',
        `/api/v1/companies/${coId}/accounts/${customDeferredId}`,
        {
          code: '902000',
          nameEn: 'Statutory Tax Timing 902000',
          accountType: 'EXPENSE',
          subCategory: 'TAX_EXPENSE',
          ifrsCategory: 'INCOME_TAX',
          controlSubledger: 'NONE',
          statementNoteRef: 'Note 98',
          taxClassification: 'CURRENT_TAX',
          taxMapping: {},
          isActive: true,
        },
      );
      expect(patchRes.statusCode, patchRes.body).toBe(200);
      expect(patchRes.json().account.statementNoteRef).toBe('Note 98');
      expect(patchRes.json().account.taxClassification).toBe('CURRENT_TAX');

      const pnlAfterPatch = await authed(
        app,
        fixture.ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/profit-and-loss?periodId=${junePeriod.id}`,
      );
      expect(pnlAfterPatch.statusCode, pnlAfterPatch.body).toBe(200);
      expect(pnlAfterPatch.json().report.totals.deferredTaxPoisha).toBe('0');
      expect(pnlAfterPatch.json().report.totals.currentTaxPoisha).toBe('35000');
      const patchedLine = (
        pnlAfterPatch.json().report.sections as Array<{
          key: string;
          lines: Array<{ accountCode: string; noteRef?: string | null; taxClassification?: string }>;
        }>
      )
        .find((section) => section.key === 'incomeTax')!
        .lines.find((line) => line.accountCode === '902000');
      expect(patchedLine?.noteRef).toBe('Note 98');
      expect(patchedLine?.taxClassification).toBe('CURRENT_TAX');

      const smartImportRes = await authed(
        app,
        fixture.ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/accounts/smart-import`,
        {
          format: 'CSV',
          mode: 'UPSERT',
          content: [
            'code,name_en,account_type,sub_category,ifrs_category,statement_note_ref,tax_classification',
            '902001,Custom Imported Timing Tax,EXPENSE,TAX_EXPENSE,INCOME_TAX,Note 97,DEFERRED_TAX',
            '902000,Statutory Tax Timing 902000,EXPENSE,TAX_EXPENSE,INCOME_TAX,Note 96,DEFERRED_TAX',
          ].join('\n'),
        },
      );
      expect(smartImportRes.statusCode, smartImportRes.body).toBe(200);
      expect(smartImportRes.json().insertedCount).toBe(1);
      expect(smartImportRes.json().updatedCount).toBe(1);
      const importedAccounts = smartImportRes.json().accounts as Array<{
        code: string;
        statementNoteRef: string | null;
        taxClassification: string;
      }>;
      expect(importedAccounts.find((a) => a.code === '902001')).toMatchObject({
        statementNoteRef: 'Note 97',
        taxClassification: 'DEFERRED_TAX',
      });
      expect(importedAccounts.find((a) => a.code === '902000')).toMatchObject({
        statementNoteRef: 'Note 96',
        taxClassification: 'DEFERRED_TAX',
      });
    });

    it('preserves statementNoteRef and taxClassification when omitted on PATCH, allows explicit updates/clearing, and classifies 5610 vs 5520 in smart-import', async () => {
      const suffix = `patch-${randomUUID().slice(0, 6)}`;
      const coRes = await authed(
        app,
        fixture.ownerCookies,
        'POST',
        `/api/v1/organisations/${fixture.organisationId}/companies`,
        {
          legalName: `Metadata Patch ${suffix} Ltd`,
          entityType: 'PRIVATE_LIMITED',
          industry: 'SERVICES_IT',
          tin: '123456789',
          bin: '123456789-0101',
          rjscNo: `PATCH-${suffix}/2026`,
          address: 'House 12, Road 12, Banani, Dhaka 1213',
          phone: '+8801700000012',
          email: `patch-${suffix}@example.test`,
          reportingFramework: 'IFRS_FRC_ADOPTED',
        },
      );
      expect(coRes.statusCode, coRes.body).toBe(201);
      const coId = coRes.json().company.id as string;

      const createRes = await authed(app, fixture.ownerCookies, 'POST', `/api/v1/companies/${coId}/accounts`, {
        code: '902010',
        nameEn: 'Deferred Tax Reserve 902010',
        accountType: 'EXPENSE',
        subCategory: 'TAX_EXPENSE',
        ifrsCategory: 'INCOME_TAX',
        controlSubledger: 'NONE',
        statementNoteRef: 'Note 96',
        taxClassification: 'DEFERRED_TAX',
        taxMapping: {},
        isActive: true,
      });
      expect(createRes.statusCode, createRes.body).toBe(201);
      const accountId = createRes.json().account.id as string;

      const preservePatch = await authed(
        app,
        fixture.ownerCookies,
        'PATCH',
        `/api/v1/companies/${coId}/accounts/${accountId}`,
        {
          code: '902010',
          nameEn: 'Deferred Tax Reserve 902010 Updated',
          accountType: 'EXPENSE',
          subCategory: 'TAX_EXPENSE',
          ifrsCategory: 'INCOME_TAX',
          controlSubledger: 'NONE',
          taxMapping: {},
          isActive: false,
        },
      );
      expect(preservePatch.statusCode, preservePatch.body).toBe(200);
      expect(preservePatch.json().account).toMatchObject({
        nameEn: 'Deferred Tax Reserve 902010 Updated',
        isActive: false,
        statementNoteRef: 'Note 96',
        taxClassification: 'DEFERRED_TAX',
      });

      const explicitPatch = await authed(
        app,
        fixture.ownerCookies,
        'PATCH',
        `/api/v1/companies/${coId}/accounts/${accountId}`,
        {
          code: '902010',
          nameEn: 'Deferred Tax Reserve 902010 Updated',
          accountType: 'EXPENSE',
          subCategory: 'TAX_EXPENSE',
          ifrsCategory: 'INCOME_TAX',
          controlSubledger: 'NONE',
          statementNoteRef: null,
          taxClassification: 'CURRENT_TAX',
          taxMapping: {},
          isActive: true,
        },
      );
      expect(explicitPatch.statusCode, explicitPatch.body).toBe(200);
      expect(explicitPatch.json().account).toMatchObject({
        isActive: true,
        statementNoteRef: null,
        taxClassification: 'CURRENT_TAX',
      });

      const smartImportRes = await authed(
        app,
        fixture.ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/accounts/smart-import`,
        {
          format: 'CSV',
          mode: 'UPSERT',
          content: [
            'code,name_en,account_type,sub_category,ifrs_category',
            '5610,Current & Deferred Corporate Income Tax,EXPENSE,TAX_EXPENSE,INCOME_TAX',
            '5520,Deferred Tax Expense,EXPENSE,TAX_EXPENSE,INCOME_TAX',
          ].join('\n'),
        },
      );
      expect(smartImportRes.statusCode, smartImportRes.body).toBe(200);
      const importedAccounts = smartImportRes.json().accounts as Array<{
        code: string;
        taxClassification: string;
      }>;
      expect(importedAccounts.find((a) => a.code === '5610')?.taxClassification).toBe('CURRENT_TAX');
      expect(importedAccounts.find((a) => a.code === '5520')?.taxClassification).toBe('DEFERRED_TAX');
    });
  });
});

async function createFixture(database: TestDatabase, app: AppInstance): Promise<Fixture> {
  const suffix = randomUUID().slice(0, 8);
  const organisationId = await seedOrganisation(database.pool, `Reports Org ${suffix}`);
  const ownerId = await seedUser(database.pool, {
    email: `reports-owner-${suffix}@example.test`,
    name: `Reports Owner ${suffix}`,
  });
  const accountantId = await seedUser(database.pool, {
    email: `reports-accountant-${suffix}@example.test`,
    name: `Reports Accountant ${suffix}`,
  });
  const auditorId = await seedUser(database.pool, {
    email: `reports-auditor-${suffix}@example.test`,
    name: `Reports Auditor ${suffix}`,
  });
  const operatorId = await seedUser(database.pool, {
    email: `reports-operator-${suffix}@example.test`,
    name: `Reports Operator ${suffix}`,
  });
  const ownerMembership = await seedMembership(database.pool, organisationId, ownerId, 'OWNER');
  const accountantMembership = await seedMembership(database.pool, organisationId, accountantId, 'ACCOUNTANT');
  const auditorMembership = await seedMembership(database.pool, organisationId, auditorId, 'AUDITOR');
  const operatorMembership = await seedMembership(database.pool, organisationId, operatorId, 'OPERATOR');

  const company = await database.pool.query<{ id: string }>(
    `INSERT INTO companies (organisation_id, legal_name, trade_name, entity_type, industry, tin, bin, reporting_framework, base_currency, status)
     VALUES ($1, $2, $3, 'PRIVATE_LIMITED', 'TRADING_DISTRIBUTION', '123456789012', '1234567890123', 'IFRS_FOR_SMES_BFRS', 'BDT', 'ACTIVE')
     RETURNING id`,
    [organisationId, `Reports Company ${suffix} Ltd`, `Reports ${suffix}`],
  );
  const companyId = company.rows[0]!.id;
  const otherCompany = await database.pool.query<{ id: string }>(
    `INSERT INTO companies (organisation_id, legal_name, status) VALUES ($1, $2, 'ACTIVE') RETURNING id`,
    [organisationId, `Other Reports Company ${suffix} Ltd`],
  );
  const otherCompanyId = otherCompany.rows[0]!.id;
  await seedCompanyMembership(database.pool, organisationId, companyId, ownerMembership);
  await seedCompanyMembership(database.pool, organisationId, companyId, accountantMembership);
  await seedCompanyMembership(database.pool, organisationId, companyId, auditorMembership);
  await seedCompanyMembership(database.pool, organisationId, companyId, operatorMembership);

  const fiscalYear = await database.pool.query<{ id: string }>(
    `INSERT INTO fiscal_years (company_id, label, start_date, end_date, status)
     VALUES ($1, 'FY 2026-27', '2026-07-01', '2027-06-30', 'OPEN') RETURNING id`,
    [companyId],
  );
  const fiscalYearId = fiscalYear.rows[0]!.id;
  const periods = {} as Record<PeriodKey, string>;
  for (const [key, code, start, end] of [
    ['october', '2026-10', '2026-10-01', '2026-10-31'],
    ['november', '2026-11', '2026-11-01', '2026-11-30'],
    ['december', '2026-12', '2026-12-01', '2026-12-31'],
  ] as const) {
    const result = await database.pool.query<{ id: string }>(
      `INSERT INTO periods (company_id, fiscal_year_id, code, label, start_date, end_date, status)
       VALUES ($1,$2,$3,$4,$5,$6,'OPEN') RETURNING id`,
      [companyId, fiscalYearId, code, code, start, end],
    );
    periods[key] = result.rows[0]!.id;
  }

  const accounts = {} as Record<AccountKey, string>;
  const accountRows = [
    ['bank', '1010', 'Bank current account', 'ASSET', 'CURRENT_ASSET', 'BANK_MFS'],
    ['ar', '1210', 'Trade accounts receivable', 'ASSET', 'CURRENT_ASSET', 'AR'],
    ['inventory', '1310', 'Merchandise inventory', 'ASSET', 'CURRENT_ASSET', 'INVENTORY'],
    ['inputVat', '1140', 'Input VAT claimable', 'ASSET', 'CURRENT_ASSET', 'NONE'],
    ['ap', '2110', 'Trade accounts payable', 'LIABILITY', 'CURRENT_LIABILITY', 'AP'],
    ['outputVat', '2120', 'Output VAT payable', 'LIABILITY', 'CURRENT_LIABILITY', 'NONE'],
    ['vdsPayable', '2130', 'VDS payable', 'LIABILITY', 'CURRENT_LIABILITY', 'VDS_PAYABLE'],
    ['tdsPayable', '2140', 'TDS payable', 'LIABILITY', 'CURRENT_LIABILITY', 'TDS_PAYABLE'],
    ['reverseCharge', '2150', 'Reverse-charge VAT payable', 'LIABILITY', 'CURRENT_LIABILITY', 'NONE'],
    ['capital', '3100', 'Share capital', 'EQUITY', 'EQUITY_CAPITAL', 'NONE'],
    ['reserves', '3200', 'Retained earnings', 'EQUITY', 'EQUITY_RESERVES', 'NONE'],
    ['revenue', '4100', 'Sales revenue', 'REVENUE', 'OPERATING_REVENUE', 'NONE'],
    ['revenueTrading', '4110', 'Trading revenue', 'REVENUE', 'OPERATING_REVENUE', 'NONE'],
    ['cogs', '5100', 'Cost of sales', 'EXPENSE', 'COST_OF_SALES', 'NONE'],
    ['opex', '5200', 'Operating expenses', 'EXPENSE', 'OPERATING_EXPENSE', 'NONE'],
    ['finance', '5300', 'Finance costs', 'EXPENSE', 'FINANCE_COST', 'NONE'],
    ['tax', '5400', 'Income tax expense', 'EXPENSE', 'TAX_EXPENSE', 'NONE'],
  ] as const;
  for (const [key, code, name, type, sub, control] of accountRows) {
    const result = await database.pool.query<{ id: string }>(
      `INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, ifrs_category, control_subledger, is_active)
       VALUES ($1,$2,$3,$4,$5,'NA_BALANCE_SHEET',$6,true) RETURNING id`,
      [companyId, code, name, type, sub, control],
    );
    accounts[key] = result.rows[0]!.id;
  }

  const branch = await database.pool.query<{ id: string }>(
    `INSERT INTO branches (company_id, code, name_en, is_principal, status)
     VALUES ($1, 'HQ', 'Head office', true, 'ACTIVE') RETURNING id`,
    [companyId],
  );
  const branchId = branch.rows[0]!.id;
  const warehouse = await database.pool.query<{ id: string }>(
    `INSERT INTO warehouses (company_id, branch_id, code, name_en, status)
     VALUES ($1,$2,'MAIN','Main warehouse','ACTIVE') RETURNING id`,
    [companyId, branchId],
  );
  const warehouseId = warehouse.rows[0]!.id;
  const party = await database.pool.query<{ id: string }>(
    `INSERT INTO parties (company_id, code, name_en, type, bin, tin, credit_days, credit_limit_poisha, status)
     VALUES ($1,'CUST-001','Customer One','CUSTOMER','1234567890123','123456789012',30,50000000,'ACTIVE') RETURNING id`,
    [companyId],
  );
  const partyId = party.rows[0]!.id;
  const supplier = await database.pool.query<{ id: string }>(
    `INSERT INTO parties (company_id, code, name_en, type, bin, tin, credit_days, credit_limit_poisha, status)
     VALUES ($1,'SUP-001','Supplier One','SUPPLIER','9876543210987','987654321098',30,50000000,'ACTIVE') RETURNING id`,
    [companyId],
  );
  const supplierId = supplier.rows[0]!.id;
  const item = await database.pool.query<{ id: string }>(
    `INSERT INTO items (company_id, sku, name_en, unit, is_stock_item, default_tax_category, inventory_account_id, expense_account_id, status)
     VALUES ($1,'RICE-5KG','Rice 5kg','kg',true,'STANDARD_15',$2,$3,'ACTIVE') RETURNING id`,
    [companyId, accounts.inventory, accounts.cogs],
  );
  const itemId = item.rows[0]!.id;
  const bank = await database.pool.query<{ id: string }>(
    `INSERT INTO bank_accounts (company_id, name, kind, provider, masked_number, branch, gl_account_id, opening_poisha, status, is_principal, created_by)
     VALUES ($1,'Main bank','BANK','Test Bank','****1234','Dhaka',$2,0,'ACTIVE',true,$3) RETURNING id`,
    [companyId, accounts.bank, ownerId],
  );
  const bankAccountId = bank.rows[0]!.id;

  await database.pool.query(
    `INSERT INTO company_settings (company_id, key, value_json, updated_by)
     VALUES ($1,'sales_tax_policy',$2::jsonb,$3), ($1,'purchase_tax_policy',$4::jsonb,$3)`,
    [
      companyId,
      JSON.stringify({
        status: 'APPROVED',
        packVersion: TAX_PACK,
        reviewerName: 'External Tax Counsel',
        reviewerQualification: 'FCA',
        sourceReference: 'Reports test fixture',
        reviewedAt: '2026-11-01',
        outputVatAccountId: accounts.outputVat,
        approvedBy: ownerId,
        approvedAt: new Date().toISOString(),
      }),
      ownerId,
      JSON.stringify({
        status: 'APPROVED',
        packVersion: TAX_PACK,
        reviewerName: 'External Tax Counsel',
        reviewerQualification: 'FCA',
        sourceReference: 'Reports test fixture',
        reviewedAt: '2026-11-01',
        inputVatAccountId: accounts.inputVat,
        vdsPayableAccountId: accounts.vdsPayable,
        tdsPayableAccountId: accounts.tdsPayable,
        reverseChargePayableAccountId: accounts.reverseCharge,
        approvedBy: ownerId,
        approvedAt: new Date().toISOString(),
      }),
    ],
  );

  const journals: Record<string, string> = {};
  const documents: Record<string, string> = {};

  const capitalJournal = await insertPostedJournal(database, {
    companyId,
    branchId,
    periodId: periods.october,
    number: 'JE-2026-0001',
    date: '2026-10-01',
    narration: 'Opening capital introduced',
    sourceModule: 'MANUAL_JOURNAL',
    createdBy: ownerId,
    lines: [
      { accountId: accounts.bank, debit: 100_000_000n, credit: 0n },
      { accountId: accounts.capital, debit: 0n, credit: 100_000_000n },
    ],
  });
  journals.capital = capitalJournal;

  const stockJournal = await insertPostedJournal(database, {
    companyId,
    branchId,
    periodId: periods.october,
    number: 'JE-2026-0002',
    date: '2026-10-01',
    narration: 'Opening stock recognised',
    sourceModule: 'INVENTORY',
    createdBy: ownerId,
    lines: [
      { accountId: accounts.inventory, debit: 4_000_000n, credit: 0n },
      { accountId: accounts.capital, debit: 0n, credit: 4_000_000n },
    ],
  });
  journals.openingStock = stockJournal;
  await insertStockMovement(database, {
    companyId,
    journalId: stockJournal,
    itemId,
    warehouseId,
    date: '2026-10-01',
    type: 'OPENING_RECEIPT',
    quantity: '10.0000',
    unitCost: 400_000n,
    value: 4_000_000n,
    balanceQuantity: '10.0000',
    balanceValue: 4_000_000n,
    createdBy: ownerId,
    sourceType: 'OPENING',
  });

  const reversedInvoiceId = randomUUID();
  const reversedJournalId = randomUUID();
  const reversedJournal = await insertPostedJournal(database, {
    id: reversedJournalId,
    companyId,
    branchId,
    periodId: periods.october,
    number: 'JE-2026-0003',
    date: '2026-10-10',
    narration: 'Sales invoice INV-2026-0001',
    sourceModule: 'SALES',
    sourceDocId: reversedInvoiceId,
    sourceDocRef: 'INV-2026-0001',
    createdBy: ownerId,
    lines: [
      { accountId: accounts.ar, debit: 5_750_000n, credit: 0n, partyReference: 'CUST-001', partyName: 'Customer One' },
      { accountId: accounts.revenue, debit: 0n, credit: 5_000_000n },
      { accountId: accounts.outputVat, debit: 0n, credit: 750_000n },
    ],
  });
  journals.reversedOriginal = reversedJournal;
  const reversalId = randomUUID();
  const reversalJournal = await insertPostedJournal(database, {
    id: reversalId,
    companyId,
    branchId,
    periodId: periods.october,
    number: 'JE-2026-0004',
    date: '2026-10-12',
    narration: 'Reversal of JE-2026-0003 — Reversed for period-boundary test',
    sourceModule: 'REVERSAL',
    sourceDocId: reversedInvoiceId,
    sourceDocRef: 'INV-2026-0001',
    reversalOfJournalId: reversedJournal,
    createdBy: ownerId,
    lines: [
      { accountId: accounts.ar, debit: 0n, credit: 5_750_000n, partyReference: 'CUST-001', partyName: 'Customer One' },
      { accountId: accounts.revenue, debit: 5_000_000n, credit: 0n },
      { accountId: accounts.outputVat, debit: 750_000n, credit: 0n },
    ],
  });
  journals.reversal = reversalJournal;
  await database.pool.query(
    `UPDATE journals SET status = 'REVERSED', reversed_by_journal_id = $3, reversed_at = now(),
            reversed_by = $4, reversal_reason = 'Reversed for period-boundary test'
      WHERE company_id = $1 AND id = $2`,
    [companyId, reversedJournal, reversalJournal, ownerId],
  );
  documents.reversedInvoice = reversedInvoiceId;
  await insertSalesDocument(database, {
    id: reversedInvoiceId,
    companyId,
    branchId,
    partyId,
    type: 'SALES_INVOICE',
    status: 'REVERSED',
    number: 'INV-2026-0001',
    serial: 'M63-2026-0001',
    series: 'M63',
    date: '2026-10-10',
    dueDate: '2026-11-09',
    narration: 'Sales invoice for Customer One',
    lines: [
      {
        description: 'Consulting service',
        base: 5_000_000n,
        vat: 750_000n,
        revenueAccountId: accounts.revenue,
        rateBps: 1500,
        taxCategory: 'STANDARD_15',
      },
    ],
    createdBy: ownerId,
    postedBy: ownerId,
    reversalJournalId: reversalJournal,
  });

  const invoiceBId = randomUUID();
  const invoiceBJournal = await insertPostedJournal(database, {
    companyId,
    branchId,
    periodId: periods.november,
    number: 'JE-2026-0005',
    date: '2026-11-10',
    narration: 'Sales invoice INV-2026-0002',
    sourceModule: 'SALES',
    sourceDocId: invoiceBId,
    sourceDocRef: 'INV-2026-0002',
    createdBy: ownerId,
    lines: [
      { accountId: accounts.ar, debit: 16_750_000n, credit: 0n, partyReference: 'CUST-001', partyName: 'Customer One' },
      { accountId: accounts.revenue, debit: 0n, credit: 10_000_000n },
      { accountId: accounts.revenueTrading, debit: 0n, credit: 5_000_000n },
      { accountId: accounts.outputVat, debit: 0n, credit: 1_750_000n },
    ],
  });
  journals.invoiceB = invoiceBJournal;
  documents.invoiceB = invoiceBId;
  await insertSalesDocument(database, {
    id: invoiceBId,
    companyId,
    branchId,
    partyId,
    type: 'SALES_INVOICE',
    status: 'POSTED',
    number: 'INV-2026-0002',
    serial: 'M63-2026-0002',
    series: 'M63',
    date: '2026-11-10',
    dueDate: '2026-12-10',
    narration: 'Mixed-rate sales invoice for Customer One',
    lines: [
      {
        description: 'Consulting service',
        base: 10_000_000n,
        vat: 1_500_000n,
        revenueAccountId: accounts.revenue,
        rateBps: 1500,
        taxCategory: 'STANDARD_15',
      },
      {
        description: 'Delivery service',
        base: 5_000_000n,
        vat: 250_000n,
        revenueAccountId: accounts.revenueTrading,
        rateBps: 500,
        taxCategory: 'TRADING_5',
      },
    ],
    createdBy: ownerId,
    postedBy: ownerId,
  });

  const creditNoteId = randomUUID();
  const creditNoteJournal = await insertPostedJournal(database, {
    companyId,
    branchId,
    periodId: periods.november,
    number: 'JE-2026-0006',
    date: '2026-11-15',
    narration: 'Credit note CN-2026-0001',
    sourceModule: 'SALES',
    sourceDocId: creditNoteId,
    sourceDocRef: 'CN-2026-0001',
    createdBy: ownerId,
    lines: [
      { accountId: accounts.ar, debit: 0n, credit: 2_300_000n, partyReference: 'CUST-001', partyName: 'Customer One' },
      { accountId: accounts.revenue, debit: 2_000_000n, credit: 0n },
      { accountId: accounts.outputVat, debit: 300_000n, credit: 0n },
    ],
  });
  journals.creditNote = creditNoteJournal;
  documents.creditNote = creditNoteId;
  await insertSalesDocument(database, {
    id: creditNoteId,
    companyId,
    branchId,
    partyId,
    type: 'CREDIT_NOTE',
    status: 'POSTED',
    number: 'CN-2026-0001',
    serial: 'M67-2026-0001',
    series: 'M67',
    date: '2026-11-15',
    dueDate: '2026-11-15',
    narration: 'Credit note for returned services',
    originalDocumentId: invoiceBId,
    originalDocumentNo: 'INV-2026-0002',
    creditReason: 'Service not delivered',
    lines: [
      {
        description: 'Consulting service credit',
        base: 2_000_000n,
        vat: 300_000n,
        revenueAccountId: accounts.revenue,
        rateBps: 1500,
        taxCategory: 'STANDARD_15',
      },
    ],
    createdBy: ownerId,
    postedBy: ownerId,
  });

  const purchaseId = randomUUID();
  const purchaseJournal = await insertPostedJournal(database, {
    companyId,
    branchId,
    periodId: periods.november,
    number: 'JE-2026-0007',
    date: '2026-11-08',
    narration: 'Purchase bill PB-2026-0001',
    sourceModule: 'PURCHASES',
    sourceDocId: purchaseId,
    sourceDocRef: 'PB-2026-0001',
    createdBy: ownerId,
    lines: [
      { accountId: accounts.inventory, debit: 4_000_000n, credit: 0n },
      { accountId: accounts.inputVat, debit: 600_000n, credit: 0n },
      { accountId: accounts.ap, debit: 0n, credit: 4_600_000n, partyReference: 'SUP-001', partyName: 'Supplier One' },
    ],
  });
  journals.purchase = purchaseJournal;
  documents.purchase = purchaseId;
  await insertPurchaseDocument(database, {
    id: purchaseId,
    companyId,
    branchId,
    partyId: supplierId,
    status: 'POSTED',
    number: 'PB-2026-0001',
    supplierInvoiceNo: 'SUP-INV-001',
    date: '2026-11-08',
    dueDate: '2026-12-08',
    narration: 'Purchase of rice inventory',
    base: 4_000_000n,
    vat: 600_000n,
    claimable: 600_000n,
    createdBy: ownerId,
    postedBy: ownerId,
    accountId: accounts.inventory,
    itemId,
    warehouseId,
  });
  await insertStockMovement(database, {
    companyId,
    journalId: purchaseJournal,
    itemId,
    warehouseId,
    date: '2026-11-08',
    type: 'GRN_RECEIPT',
    quantity: '10.0000',
    unitCost: 400_000n,
    value: 4_000_000n,
    balanceQuantity: '20.0000',
    balanceValue: 8_000_000n,
    createdBy: ownerId,
    sourceType: 'GRN',
  });

  const receiptId = randomUUID();
  const receiptJournal = await insertPostedJournal(database, {
    companyId,
    branchId,
    periodId: periods.november,
    number: 'JE-2026-0008',
    date: '2026-11-20',
    narration: 'Customer receipt RCT-2026-0001',
    sourceModule: 'SALES',
    sourceDocId: receiptId,
    sourceDocRef: 'RCT-2026-0001',
    createdBy: ownerId,
    lines: [
      { accountId: accounts.bank, debit: 5_000_000n, credit: 0n },
      { accountId: accounts.ar, debit: 0n, credit: 5_000_000n, partyReference: 'CUST-001', partyName: 'Customer One' },
    ],
  });
  journals.receipt = receiptJournal;
  await database.pool.query(
    `INSERT INTO sales_receipts (id, company_id, branch_id, status, receipt_number, receipt_date, party_id,
       bank_account_id, amount_poisha, write_off_poisha, narration_en, journal_id, idempotency_key, created_by)
     VALUES ($1,$2,$3,'POSTED','RCT-2026-0001','2026-11-20',$4,$5,5000000,0,'Customer receipt',$6,'reports-receipt-1',$7)`,
    [receiptId, companyId, branchId, partyId, bankAccountId, receiptJournal, ownerId],
  );
  await database.pool.query(
    `INSERT INTO sales_receipt_allocations (company_id, receipt_id, document_id, allocation_date, amount_poisha, write_off_poisha, created_by)
     VALUES ($1,$2,$3,'2026-11-20',5000000,0,$4)`,
    [companyId, receiptId, invoiceBId, ownerId],
  );

  const expenseJournal = await insertPostedJournal(database, {
    companyId,
    branchId,
    periodId: periods.november,
    number: 'JE-2026-0009',
    date: '2026-11-22',
    narration: 'Office operating expense paid by bank',
    sourceModule: 'MANUAL_JOURNAL',
    createdBy: ownerId,
    lines: [
      { accountId: accounts.opex, debit: 1_000_000n, credit: 0n },
      { accountId: accounts.bank, debit: 0n, credit: 1_000_000n },
    ],
  });
  journals.expense = expenseJournal;

  const paymentId = randomUUID();
  const paymentJournal = await insertPostedJournal(database, {
    companyId,
    branchId,
    periodId: periods.november,
    number: 'JE-2026-0012',
    date: '2026-11-28',
    narration: 'Supplier payment PAY-2026-0001 with VDS and TDS withholding',
    sourceModule: 'PURCHASES',
    sourceDocId: paymentId,
    sourceDocRef: 'PAY-2026-0001',
    createdBy: ownerId,
    lines: [
      { accountId: accounts.ap, debit: 1_000_000n, credit: 0n, partyReference: 'SUP-001', partyName: 'Supplier One' },
      { accountId: accounts.vdsPayable, debit: 0n, credit: 500_000n },
      { accountId: accounts.tdsPayable, debit: 0n, credit: 500_000n },
    ],
  });
  journals.payment = paymentJournal;
  await database.pool.query(
    `INSERT INTO purchase_payments (id, company_id, branch_id, status, payment_number, payment_date,
       party_id, bank_account_id, amount_poisha, vds_poisha, tds_poisha, allocated_poisha, reference,
       narration_en, journal_id, idempotency_key, created_by)
     VALUES ($1,$2,$3,'POSTED','PAY-2026-0001','2026-11-28',$4,$5,0,500000,500000,1000000,
       'PAY-REF-001','Supplier payment with withholding',$6,'reports-payment-1',$7)`,
    [paymentId, companyId, branchId, supplierId, bankAccountId, paymentJournal, ownerId],
  );
  const allocationId = randomUUID();
  await database.pool.query(
    `INSERT INTO purchase_payment_allocations (id, company_id, payment_id, document_id, amount_poisha,
       base_poisha, vds_poisha, tds_poisha, created_by)
     VALUES ($1,$2,$3,$4,1000000,1000000,500000,500000,$5)`,
    [allocationId, companyId, paymentId, purchaseId, ownerId],
  );
  await database.pool.query(
    `INSERT INTO purchase_withholding_liabilities (
       company_id, source_type, bill_id, payment_id, allocation_id, party_id, tax_type, tax_period,
       base_poisha, rate_bps, amount_poisha, status, journal_id, created_by
     ) VALUES
       ($1,'PAYMENT',$2,$3,$4,$5,'VDS','2026-11',1000000,500,500000,'PENDING',$6,$7),
       ($1,'PAYMENT',$2,$3,$4,$5,'TDS','2026-11',1000000,500,500000,'PENDING',$6,$7)`,
    [companyId, purchaseId, paymentId, allocationId, supplierId, paymentJournal, ownerId],
  );

  const ownerCookies = (await login(app, `reports-owner-${suffix}@example.test`)).cookies;
  const accountantCookies = (await login(app, `reports-accountant-${suffix}@example.test`)).cookies;
  const auditorCookies = (await login(app, `reports-auditor-${suffix}@example.test`)).cookies;
  const operatorCookies = (await login(app, `reports-operator-${suffix}@example.test`)).cookies;

  return {
    organisationId,
    companyId,
    otherCompanyId,
    ownerCookies,
    accountantCookies,
    auditorCookies,
    operatorCookies,
    ownerId,
    branchId,
    partyId,
    supplierId,
    itemId,
    warehouseId,
    bankAccountId,
    accounts,
    periods,
    journals,
    documents,
  };
}

async function insertPostedJournal(
  database: TestDatabase,
  input: {
    id?: string;
    companyId: string;
    branchId: string | null;
    periodId: string;
    number: string;
    date: string;
    narration: string;
    sourceModule: string;
    sourceDocId?: string;
    sourceDocRef?: string;
    reversalOfJournalId?: string;
    createdBy: string;
    lines: Array<{
      accountId: string;
      debit: bigint;
      credit: bigint;
      partyReference?: string;
      partyName?: string;
      memo?: string;
    }>;
  },
): Promise<string> {
  const id = input.id ?? randomUUID();
  await database.pool.query(
    `INSERT INTO journals (id, company_id, branch_id, book_type, period_id, document_date, posting_date,
       source_module, source_doc_id, source_doc_ref, narration_en, currency, status, reversal_of_journal_id,
       reversal_reason, created_by)
     VALUES ($1,$2,$3,'STATUTORY_BD',$4,$5,$5,$6,$7,$8,$9,'BDT','DRAFT',$10,$11,$12)`,
    [
      id,
      input.companyId,
      input.branchId,
      input.periodId,
      input.date,
      input.sourceModule,
      input.sourceDocId ?? null,
      input.sourceDocRef ?? null,
      input.narration,
      input.reversalOfJournalId ?? null,
      input.reversalOfJournalId ? input.narration : null,
      input.createdBy,
    ],
  );
  for (const [index, line] of input.lines.entries()) {
    await database.pool.query(
      `INSERT INTO journal_lines (company_id, journal_id, line_no, account_id, party_reference, party_name,
         debit_poisha, credit_poisha, memo)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        input.companyId,
        id,
        index + 1,
        line.accountId,
        line.partyReference ?? null,
        line.partyName ?? null,
        line.debit.toString(),
        line.credit.toString(),
        line.memo ?? null,
      ],
    );
  }
  await database.pool.query(
    `UPDATE journals SET status = 'POSTED', journal_number = $3, posted_at = now(), posted_by = $4
      WHERE company_id = $1 AND id = $2`,
    [input.companyId, id, input.number, input.createdBy],
  );
  return id;
}

async function insertSalesDocument(
  database: TestDatabase,
  input: {
    id: string;
    companyId: string;
    branchId: string | null;
    partyId: string;
    type: 'SALES_INVOICE' | 'CREDIT_NOTE';
    status: 'POSTED' | 'REVERSED';
    number: string;
    serial: string;
    series: 'M63' | 'M67';
    date: string;
    dueDate: string;
    narration: string;
    originalDocumentId?: string;
    originalDocumentNo?: string;
    creditReason?: string;
    lines: Array<{
      description: string;
      base: bigint;
      vat: bigint;
      revenueAccountId: string;
      rateBps: number;
      taxCategory: string;
    }>;
    createdBy: string;
    postedBy: string;
    reversalJournalId?: string;
  },
): Promise<void> {
  const subtotal = input.lines.reduce((sum, line) => sum + line.base, 0n);
  const vat = input.lines.reduce((sum, line) => sum + line.vat, 0n);
  await database.pool.query(
    `INSERT INTO sales_documents (
       id, company_id, branch_id, doc_type, status, document_no, statutory_serial, statutory_series,
       party_id, original_document_id, original_document_no, doc_date, due_date, payment_terms_days,
       currency, narration_en, credit_reason, subtotal_poisha, discount_poisha, vat_poisha, gross_poisha,
       tax_pack_version, tax_decision_state, tax_snapshot_json, created_by
     ) VALUES ($1,$2,$3,$4,'DRAFT',NULL,NULL,NULL,$5,$6,$7,$8,$9,30,'BDT',$10,$11,$12,0,$13,$14,$15,'SUPPORTED','{}'::jsonb,$16)`,
    [
      input.id,
      input.companyId,
      input.branchId,
      input.type,
      input.partyId,
      input.originalDocumentId ?? null,
      input.originalDocumentNo ?? null,
      input.date,
      input.dueDate,
      input.narration,
      input.creditReason ?? null,
      subtotal.toString(),
      vat.toString(),
      (subtotal + vat).toString(),
      TAX_PACK,
      input.createdBy,
    ],
  );
  for (const [index, line] of input.lines.entries()) {
    const lineId = randomUUID();
    await database.pool.query(
      `INSERT INTO sales_document_lines (
         id, company_id, document_id, line_no, description_en, quantity, unit, unit_price_poisha,
         discount_poisha, tax_category, revenue_account_id, line_base_poisha, vat_poisha, gross_poisha,
         tax_rate_bps, tax_decision_state
       ) VALUES ($1,$2,$3,$4,$5,1,'job',$6,0,$7,$8,$9,$10,$11,$12,'SUPPORTED')`,
      [
        lineId,
        input.companyId,
        input.id,
        index + 1,
        line.description,
        line.base.toString(),
        line.taxCategory,
        line.revenueAccountId,
        line.base.toString(),
        line.vat.toString(),
        (line.base + line.vat).toString(),
        line.rateBps,
      ],
    );
    await database.pool.query(
      `INSERT INTO sales_document_taxes (
         company_id, document_id, line_id, tax_type, tax_category, rate_bps, base_poisha,
         amount_poisha, rule_id, rule_pack_version
       ) VALUES ($1,$2,$3,'VAT',$4,$5,$6,$7,'reports-test',$8)`,
      [
        input.companyId,
        input.id,
        lineId,
        line.taxCategory,
        line.rateBps,
        line.base.toString(),
        line.vat.toString(),
        TAX_PACK,
      ],
    );
  }
  await database.pool.query(
    `UPDATE sales_documents
        SET status = 'POSTED', document_no = $3, statutory_serial = $4, statutory_series = $5,
            posted_at = now(), posted_by = $6
      WHERE company_id = $1 AND id = $2`,
    [input.companyId, input.id, input.number, input.serial, input.series, input.postedBy],
  );
  if (input.status === 'REVERSED') {
    await database.pool.query(
      `UPDATE sales_documents
          SET status = 'REVERSED', reversed_at = now(), reversed_by = $3, reversal_journal_id = $4
        WHERE company_id = $1 AND id = $2`,
      [input.companyId, input.id, input.createdBy, input.reversalJournalId ?? null],
    );
  }
}

async function insertPurchaseDocument(
  database: TestDatabase,
  input: {
    id: string;
    companyId: string;
    branchId: string | null;
    partyId: string;
    status: 'POSTED';
    number: string;
    supplierInvoiceNo: string;
    date: string;
    dueDate: string;
    narration: string;
    base: bigint;
    vat: bigint;
    claimable: bigint;
    createdBy: string;
    postedBy: string;
    accountId: string;
    itemId: string;
    warehouseId: string;
  },
): Promise<void> {
  await database.pool.query(
    `INSERT INTO purchase_documents (
       id, company_id, branch_id, doc_type, status, document_no, supplier_invoice_no, supplier_invoice_date,
       supplier_mushak63_serial, supplier_mushak63_date, party_id, doc_date, due_date, payment_terms_days,
       currency, narration_en, payment_method, supplier_tin, subtotal_poisha, discount_poisha, vat_poisha,
       supplier_vat_poisha, reverse_charge_vat_poisha, vat_claimable_poisha, vat_disallowed_poisha,
       cost_poisha, gross_poisha, vds_poisha, tds_poisha, net_payable_poisha, tax_pack_version,
       tax_decision_state, tax_snapshot_json, created_by
     ) VALUES ($1,$2,$3,'PURCHASE_BILL','DRAFT',NULL,$4,$5,'M63-SUP-0001',$5,$6,$5,$7,30,'BDT',$8,'BANK','987654321098',
       $9,0,$10,$10,0,$11,0,$9,$12,0,0,$12,$13,'SUPPORTED','{}'::jsonb,$14)`,
    [
      input.id,
      input.companyId,
      input.branchId,
      input.supplierInvoiceNo,
      input.date,
      input.partyId,
      input.dueDate,
      input.narration,
      input.base.toString(),
      input.vat.toString(),
      input.claimable.toString(),
      (input.base + input.vat).toString(),
      TAX_PACK,
      input.createdBy,
    ],
  );
  const lineId = randomUUID();
  await database.pool.query(
    `INSERT INTO purchase_document_lines (
       id, company_id, document_id, line_no, item_id, description_en, quantity, unit, unit_price_poisha,
       discount_poisha, tax_category, account_id, warehouse_id, line_base_poisha, vat_poisha,
       vat_claimable_poisha, vat_disallowed_poisha, cost_poisha, supplier_payable_poisha, tax_rate_bps,
       tax_decision_state
     ) VALUES ($1,$2,$3,1,$4,'Rice 5kg',10,'kg',$5,0,'STANDARD_15',$6,$7,$8,$9,$10,0,$8,$11,1500,'SUPPORTED')`,
    [
      lineId,
      input.companyId,
      input.id,
      input.itemId,
      input.base.toString(),
      input.accountId,
      input.warehouseId,
      input.base.toString(),
      input.vat.toString(),
      input.claimable.toString(),
      (input.base + input.vat).toString(),
    ],
  );
  await database.pool.query(
    `INSERT INTO purchase_document_taxes (
       company_id, document_id, line_id, tax_type, tax_category, rate_bps, base_poisha,
       amount_poisha, claimable_poisha, disallowed_poisha, rule_id, rule_pack_version
     ) VALUES ($1,$2,$3,'VAT','STANDARD_15',1500,$4,$5,$6,0,'reports-test',$7)`,
    [
      input.companyId,
      input.id,
      lineId,
      input.base.toString(),
      input.vat.toString(),
      input.claimable.toString(),
      TAX_PACK,
    ],
  );
  await database.pool.query(
    `UPDATE purchase_documents
        SET status = 'POSTED', document_no = $3, posted_at = now(), posted_by = $4
      WHERE company_id = $1 AND id = $2`,
    [input.companyId, input.id, input.number, input.postedBy],
  );
}

async function insertStockMovement(
  database: TestDatabase,
  input: {
    companyId: string;
    journalId: string;
    itemId: string;
    warehouseId: string;
    date: string;
    type: string;
    quantity: string;
    unitCost: bigint;
    value: bigint;
    balanceQuantity: string;
    balanceValue: bigint;
    createdBy: string;
    sourceType: string;
  },
): Promise<void> {
  await database.pool.query(
    `INSERT INTO stock_movements (
       company_id, command_id, movement_no, idempotency_key, movement_type, movement_date, item_id,
       warehouse_id, quantity, unit_cost_poisha, value_poisha, balance_after_quantity,
       balance_after_value_poisha, source_type, journal_id, created_by
     ) VALUES ($1,$2,1,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [
      input.companyId,
      randomUUID(),
      `reports-stock-${randomUUID()}`,
      input.type,
      input.date,
      input.itemId,
      input.warehouseId,
      input.quantity,
      input.unitCost.toString(),
      input.value.toString(),
      input.balanceQuantity,
      input.balanceValue.toString(),
      input.sourceType,
      input.journalId,
      input.createdBy,
    ],
  );
}

async function postLaterReversal(
  database: TestDatabase,
  fixture: Fixture,
): Promise<{ documentId: string; reversalJournalId: string }> {
  const invoiceFId = randomUUID();
  const journalId = await insertPostedJournal(database, {
    companyId: fixture.companyId,
    branchId: fixture.branchId,
    periodId: fixture.periods.november,
    number: 'JE-2026-0010',
    date: '2026-11-25',
    narration: 'Sales invoice INV-2026-0004',
    sourceModule: 'SALES',
    sourceDocId: invoiceFId,
    sourceDocRef: 'INV-2026-0004',
    createdBy: fixture.ownerId,
    lines: [
      {
        accountId: fixture.accounts.ar,
        debit: 3_450_000n,
        credit: 0n,
        partyReference: 'CUST-001',
        partyName: 'Customer One',
      },
      { accountId: fixture.accounts.revenue, debit: 0n, credit: 3_000_000n },
      { accountId: fixture.accounts.outputVat, debit: 0n, credit: 450_000n },
    ],
  });
  await insertSalesDocument(database, {
    id: invoiceFId,
    companyId: fixture.companyId,
    branchId: fixture.branchId,
    partyId: fixture.partyId,
    type: 'SALES_INVOICE',
    status: 'POSTED',
    number: 'INV-2026-0004',
    serial: 'M63-2026-0004',
    series: 'M63',
    date: '2026-11-25',
    dueDate: '2026-12-25',
    narration: 'Sales invoice to be reversed in December',
    lines: [
      {
        description: 'Consulting service',
        base: 3_000_000n,
        vat: 450_000n,
        revenueAccountId: fixture.accounts.revenue,
        rateBps: 1500,
        taxCategory: 'STANDARD_15',
      },
    ],
    createdBy: fixture.ownerId,
    postedBy: fixture.ownerId,
  });
  const reversalId = randomUUID();
  const reversal = await insertPostedJournal(database, {
    id: reversalId,
    companyId: fixture.companyId,
    branchId: fixture.branchId,
    periodId: fixture.periods.december,
    number: 'JE-2026-0011',
    date: '2026-12-05',
    narration: 'Reversal of JE-2026-0010 — post-period reversal test',
    sourceModule: 'REVERSAL',
    sourceDocId: invoiceFId,
    sourceDocRef: 'INV-2026-0004',
    reversalOfJournalId: journalId,
    createdBy: fixture.ownerId,
    lines: [
      {
        accountId: fixture.accounts.ar,
        debit: 0n,
        credit: 3_450_000n,
        partyReference: 'CUST-001',
        partyName: 'Customer One',
      },
      { accountId: fixture.accounts.revenue, debit: 3_000_000n, credit: 0n },
      { accountId: fixture.accounts.outputVat, debit: 450_000n, credit: 0n },
    ],
  });
  await database.pool.query(
    `UPDATE journals SET status = 'REVERSED', reversed_by_journal_id = $3, reversed_at = now(),
       reversed_by = $4, reversal_reason = 'post-period reversal test'
     WHERE company_id = $1 AND id = $2`,
    [fixture.companyId, journalId, reversal, fixture.ownerId],
  );
  await database.pool.query(
    `UPDATE sales_documents SET status = 'REVERSED', reversed_at = now(), reversed_by = $3,
       reversal_journal_id = $4
     WHERE company_id = $1 AND id = $2`,
    [fixture.companyId, invoiceFId, fixture.ownerId, reversal],
  );
  return { documentId: invoiceFId, reversalJournalId: reversal };
}
