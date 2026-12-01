import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { createLogger } from '../../src/logger.ts';
import { migrateUp } from '../../src/migrations/runner.ts';
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from '../helpers/testDatabase.ts';
import {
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
import { advanceDeadline, isBangladeshWeekend, parseIsoDate } from '../../src/compliance/calendarService.ts';

const databaseAvailable = Boolean(testDatabaseUrl());

const COMPANY_PROFILE = {
  entityType: 'PRIVATE_LIMITED',
  industry: 'TRADING_DISTRIBUTION',
  tin: '123456789012',
  bin: '123456789-0101',
  rjscNo: 'C-12345/2026',
  address: 'House 12, Road 5, Banani, Dhaka 1213',
  phone: '+8801700000000',
  email: 'tax@example.test',
  reportingFramework: 'IFRS_FOR_SMES_BFRS',
};

const STATUTORY_ACCOUNTS = [
  {
    key: 'cash',
    code: '1010',
    nameEn: 'Cash at bank',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    controlSubledger: 'BANK_MFS',
  },
  {
    key: 'vatInput',
    code: '1140',
    nameEn: 'VAT Current Account - Input Tax Rebate',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    controlSubledger: 'VAT_CURRENT_ACCOUNT',
  },
  {
    key: 'vatOutput',
    code: '2120',
    nameEn: 'Output VAT Payable',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    controlSubledger: 'NONE',
  },
  {
    key: 'vdsPayable',
    code: '2130',
    nameEn: 'Withholding VAT (VDS) Payable',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    controlSubledger: 'VDS_PAYABLE',
  },
  {
    key: 'vendorTds',
    code: '2140',
    nameEn: 'Vendor Withholding Tax (TDS) Payable',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    controlSubledger: 'TDS_PAYABLE',
  },
  {
    key: 'salaryTds',
    code: '2141',
    nameEn: 'Employee Salary TDS Payable',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    controlSubledger: 'NONE',
  },
  {
    key: 'taxProvision',
    code: '2180',
    nameEn: 'Provision for Corporate Income Tax',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    controlSubledger: 'NONE',
  },
  {
    key: 'expense',
    code: '5010',
    nameEn: 'Operating Expense',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    controlSubledger: 'NONE',
  },
] as const;

describe('Bangladesh Statutory Compliance Calendar Engine (Phase 17)', () => {
  describe('Holiday-Aware Deadline Advancement Pure Logic', () => {
    it('correctly identifies Bangladesh weekend: Friday (day 5) and Saturday (day 6)', () => {
      // 2026-11-13 is Friday
      expect(isBangladeshWeekend(parseIsoDate('2026-11-13'))).toBe(true);
      // 2026-11-14 is Saturday
      expect(isBangladeshWeekend(parseIsoDate('2026-11-14'))).toBe(true);
      // 2026-11-15 is Sunday (regular working day in Bangladesh)
      expect(isBangladeshWeekend(parseIsoDate('2026-11-15'))).toBe(false);
      // 2026-11-16 is Monday
      expect(isBangladeshWeekend(parseIsoDate('2026-11-16'))).toBe(false);
    });

    it('advances a statutory deadline falling on Friday over Saturday to Sunday', () => {
      const holidays = new Set<string>();
      // 2026-11-13 is Friday
      const result = advanceDeadline('2026-11-13', holidays);
      expect(result.adjustedDate).toBe('2026-11-15');
      expect(result.shiftDays).toBe(2);
      expect(result.shiftCallout).toBe('Statutory: 13 Nov (Fri) → Adjusted: 15 Nov (Sun)');
    });

    it('advances across weekend and gazetted holidays: Friday 15 Nov -> Sunday 17 Nov example', () => {
      // Suppose statutory deadline is 2026-11-13 (Fri), but 2026-11-15 (Sun) is also a gazetted holiday
      const holidays = new Set<string>(['2026-11-15']);
      const result = advanceDeadline('2026-11-13', holidays);
      // Advances Fri 13 -> Sat 14 (weekend) -> Sun 15 (holiday) -> Mon 16 (working day)
      expect(result.adjustedDate).toBe('2026-11-16');
      expect(result.shiftDays).toBe(3);
    });

    it('leaves weekday deadlines unshifted when no holiday intervenes', () => {
      const holidays = new Set<string>();
      // 2026-11-10 is Tuesday
      const result = advanceDeadline('2026-11-10', holidays);
      expect(result.adjustedDate).toBe('2026-11-10');
      expect(result.shiftDays).toBe(0);
      expect(result.shiftCallout).toBeNull();
    });
  });

  describe.skipIf(!databaseAvailable)('Integration against PostgreSQL', () => {
    let database: TestDatabase;
    let app: AppInstance;
    let organisationId: string;
    let companyId: string;
    let ownerCookies: AuthCookies;
    let accounts: Record<string, { id: string; code: string }>;
    let fiscalYearId: string;
    let periods: Array<{ id: string; code: string; label: string; startDate: string; endDate: string }>;

    beforeAll(async () => {
      database = await createTestDatabase();
      await migrateUp({ pool: database.pool, nodeEnv: 'test' });
      const config = testConfig(database.url, { AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000' });
      app = await buildApp({ config, pool: database.pool, logger: createLogger(config) });

      // Setup tenant
      const suffix = randomUUID().slice(0, 8);
      organisationId = await seedOrganisation(database.pool, `Compliance Org ${suffix}`);
      const ownerEmail = `owner-${suffix}@example.test`;
      const ownerId = await seedUser(database.pool, { email: ownerEmail, name: `Owner ${suffix}` });
      await seedMembership(database.pool, organisationId, ownerId, 'OWNER');
      ownerCookies = (await login(app, ownerEmail)).cookies;

      // Create company
      const companyRes = await authed(app, ownerCookies, 'POST', `/api/v1/organisations/${organisationId}/companies`, {
        legalName: `Compliance Test Ltd ${suffix}`,
        tradeName: `Compliance Trade ${suffix}`,
        ...COMPANY_PROFILE,
      });
      expect(companyRes.statusCode).toBe(201);
      companyId = companyRes.json().company.id as string;

      // Create fiscal year (2026-07-01 to 2027-06-30)
      const fyRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/fiscal-years`, {
        startDate: '2026-07-01',
        endDate: '2027-06-30',
      });
      expect(fyRes.statusCode).toBe(201);
      fiscalYearId = fyRes.json().fiscalYear.id as string;
      periods = fyRes.json().fiscalYear.periods as any;

      // Seed chart of accounts
      accounts = {};
      for (const acc of STATUTORY_ACCOUNTS) {
        const accRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/accounts`, {
          code: acc.code,
          nameEn: acc.nameEn,
          accountType: acc.accountType,
          subCategory: acc.subCategory,
          ifrsCategory: 'NA_BALANCE_SHEET',
          controlSubledger: acc.controlSubledger,
          taxMapping: {},
          isActive: true,
        });
        expect(accRes.statusCode).toBe(201);
        accounts[acc.key] = { id: accRes.json().account.id, code: accRes.json().account.code };
      }
    });

    afterAll(async () => {
      await app?.close();
      await database?.cleanup();
    });

    it('reads seeded 2026-2027 Bangladesh Gazetted Holidays', async () => {
      const res = await authed(app, ownerCookies, 'GET', `/api/v1/companies/${companyId}/compliance/holidays`);
      expect(res.statusCode).toBe(200);
      const { holidays } = res.json();
      expect(holidays.length).toBeGreaterThanOrEqual(20);
      expect(holidays.some((h: any) => h.holidayDate === '2026-02-21')).toBe(true);
      expect(holidays.some((h: any) => h.holidayDate === '2026-03-26')).toBe(true);
      expect(holidays.some((h: any) => h.holidayDate === '2026-12-16')).toBe(true);
    });

    it('generates statutory compliance schedule with weekend/holiday advancement', async () => {
      const genRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/compliance/generate`, {
        fiscalYearId,
      });
      expect(genRes.statusCode).toBe(201);
      expect(genRes.json().generatedCount).toBeGreaterThan(0);

      // Verify list endpoint
      const listRes = await authed(app, ownerCookies, 'GET', `/api/v1/companies/${companyId}/compliance/events`);
      expect(listRes.statusCode).toBe(200);
      const { events } = listRes.json();
      expect(events.length).toBeGreaterThanOrEqual(12);

      // July 2026 period ends 2026-07-31.
      // Statutory deadline is 15th August 2026 (2026-08-15).
      // Note: 2026-08-15 is Saturday AND National Mourning Day!
      // Must advance to Sunday 2026-08-16.
      const julyVat = events.find((e: any) => e.category === 'VAT_91' && e.statutoryDeadline === '2026-08-15');
      expect(julyVat).toBeDefined();
      expect(julyVat.adjustedDeadline).toBe('2026-08-16');
      expect(julyVat.isShifted).toBe(true);
      expect(julyVat.shiftDays).toBe(1);
      expect(julyVat.shiftCallout).toContain('Statutory: 15 Aug (Sat) → Adjusted: 16 Aug (Sun)');
    });

    it('computes live estimated liabilities directly from GL balances (2120 - 1140 + 2130, 2140 + 2141, 2180 / 4)', async () => {
      // Post a journal:
      // DR 1140 (Input Rebate): BDT 15,000.00 (1,500,000 poisha)
      // DR 5010 (Expense): BDT 100,000.00 (10,000,000 poisha)
      // CR 2120 (Output VAT): BDT 35,000.00 (3,500,000 poisha)
      // CR 2130 (VDS Payable): BDT 5,000.00 (500,000 poisha)
      // CR 2140 (Vendor TDS): BDT 4,000.00 (400,000 poisha)
      // CR 2141 (Salary TDS): BDT 6,000.00 (600,000 poisha)
      // CR 2180 (Tax Provision): BDT 40,000.00 (4,000,000 poisha)
      // CR 1010 (Cash/Bank): Balance remainder (2,500,000 poisha)
      // Total DR = 1,500,000 + 10,000,000 = 11,500,000
      // Total CR = 3,500,000 + 500,000 + 400,000 + 600,000 + 4,000,000 + 2,500,000 = 11,500,000

      const jrnRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/journals`, {
        date: '2026-07-15',
        narration: 'July compliance accrual journal',
        lines: [
          { accountId: accounts.vatInput!.id, debit: '15000', credit: '0', memo: 'Rebate' },
          { accountId: accounts.expense!.id, debit: '100000', credit: '0', memo: 'Expense' },
          { accountId: accounts.vatOutput!.id, debit: '0', credit: '35000', memo: 'Output VAT' },
          { accountId: accounts.vdsPayable!.id, debit: '0', credit: '5000', memo: 'VDS' },
          { accountId: accounts.vendorTds!.id, debit: '0', credit: '4000', memo: 'Vendor TDS' },
          { accountId: accounts.salaryTds!.id, debit: '0', credit: '6000', memo: 'Salary TDS' },
          { accountId: accounts.taxProvision!.id, debit: '0', credit: '40000', memo: 'AIT Provision' },
          { accountId: accounts.cash!.id, debit: '0', credit: '25000', memo: 'Bank' },
        ],
      });
      expect(jrnRes.statusCode, jrnRes.body).toBe(201);
      const journalId = jrnRes.json().journal.id;

      // Post the journal
      const postRes = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${companyId}/journals/${journalId}/post`,
      );
      expect(postRes.statusCode).toBe(200);

      // Now query compliance events:
      // VAT_91 liability should be: 2120 (3,500,000) - 1140 (1,500,000) + 2130 (500,000) = 2,500,000 poisha
      // TDS_MONTHLY liability should be: 2140 (400,000) + 2141 (600,000) = 1,000,000 poisha
      // VDS_DEPOSIT liability should be: 2130 = 500,000 poisha
      // AIT_Q liability should be: 2180 (4,000,000) / 4 = 1,000,000 poisha

      const evtsRes = await authed(app, ownerCookies, 'GET', `/api/v1/companies/${companyId}/compliance/events`);
      expect(evtsRes.statusCode).toBe(200);
      const { events } = evtsRes.json();

      const vatEvt = events.find((e: any) => e.category === 'VAT_91');
      expect(vatEvt).toBeDefined();
      expect(vatEvt.estimatedLiabilityPoisha).toBe('2500000');

      const tdsEvt = events.find((e: any) => e.category === 'TDS_MONTHLY');
      expect(tdsEvt).toBeDefined();
      expect(tdsEvt.estimatedLiabilityPoisha).toBe('1000000');

      const vdsEvt = events.find((e: any) => e.category === 'VDS_DEPOSIT');
      expect(vdsEvt).toBeDefined();
      expect(vdsEvt.estimatedLiabilityPoisha).toBe('500000');

      const aitEvt = events.find((e: any) => e.category === 'AIT_Q');
      expect(aitEvt).toBeDefined();
      expect(aitEvt.estimatedLiabilityPoisha).toBe('1000000');

      // Verify Summary KPI total withheld pending:
      // 2130 (500,000) + 2140 (400,000) + 2141 (600,000) = 1,500,000 poisha
      const sumRes = await authed(app, ownerCookies, 'GET', `/api/v1/companies/${companyId}/compliance/summary`);
      expect(sumRes.statusCode).toBe(200);
      const { summary } = sumRes.json();
      expect(summary.totalWithheldPendingDepositPoisha).toBe('1500000');
      expect(summary.holidayShiftedCount).toBeGreaterThan(0);
    });

    it('decouples NBR filing receipt from GL period lock and applies single close policy across callers (CLOSE-001)', async () => {
      const suffix = randomUUID().slice(0, 8);
      const controllerEmail = `comp-controller-${suffix}@example.test`;
      const accountantEmail = `comp-accountant-${suffix}@example.test`;
      const controllerId = await seedUser(database.pool, {
        email: controllerEmail,
        name: `Comp Controller ${suffix}`,
      });
      const accountantId = await seedUser(database.pool, {
        email: accountantEmail,
        name: `Comp Accountant ${suffix}`,
      });
      const controllerMembershipId = await seedMembership(database.pool, organisationId, controllerId, 'CONTROLLER');
      const accountantMembershipId = await seedMembership(database.pool, organisationId, accountantId, 'ACCOUNTANT');
      await seedCompanyMembership(database.pool, organisationId, companyId, controllerMembershipId);
      await seedCompanyMembership(database.pool, organisationId, companyId, accountantMembershipId);
      const controllerCookies = (await login(app, controllerEmail)).cookies;
      const accountantCookies = (await login(app, accountantEmail)).cookies;

      const listRes = await authed(app, ownerCookies, 'GET', `/api/v1/companies/${companyId}/compliance/events`);
      // Future open periods in this FY
      const noRunPeriod = periods[periods.length - 1]!;
      const policyPeriod = periods[periods.length - 2]!;
      const vatEvtNoRun = listRes
        .json()
        .events.find((e: any) => e.category === 'VAT_91' && e.periodId === noRunPeriod.id);
      const tdsEvtNoRun = listRes
        .json()
        .events.find((e: any) => e.category === 'TDS_MONTHLY' && e.periodId === noRunPeriod.id);
      const vdsEvtNoRun = listRes
        .json()
        .events.find((e: any) => e.category === 'VDS_DEPOSIT' && e.periodId === noRunPeriod.id);
      const vatEvtPolicy = listRes
        .json()
        .events.find((e: any) => e.category === 'VAT_91' && e.periodId === policyPeriod.id);
      const tdsEvtPolicy = listRes
        .json()
        .events.find((e: any) => e.category === 'TDS_MONTHLY' && e.periodId === policyPeriod.id);
      expect(vatEvtNoRun).toBeDefined();
      expect(tdsEvtNoRun).toBeDefined();
      expect(vdsEvtNoRun).toBeDefined();
      expect(vatEvtPolicy).toBeDefined();
      expect(tdsEvtPolicy).toBeDefined();

      // 1. Filing with lockPeriod=true when no close run exists: FILED persists, period stays OPEN
      const fileNoClose = await authed(
        app,
        controllerCookies,
        'POST',
        `/api/v1/companies/${companyId}/compliance/events/${vatEvtNoRun.id}/file`,
        {
          filingReference: 'NBR-MUSHAK-91-NO-RUN',
          notes: 'Filed before close run was submitted.',
          lockPeriod: true,
        },
      );
      expect(fileNoClose.statusCode, fileNoClose.body).toBe(200);
      expect(fileNoClose.json().event.status).toBe('FILED');
      expect(fileNoClose.json().event.filingReference).toBe('NBR-MUSHAK-91-NO-RUN');
      expect(fileNoClose.json().periodLock).toMatchObject({
        requested: true,
        locked: false,
        reasonCode: 'CLOSE_WORKFLOW_REQUIRED',
      });
      const periodCheck1 = await database.pool.query<{ status: string }>(
        `SELECT status FROM periods WHERE company_id = $1 AND id = $2`,
        [companyId, noRunPeriod.id],
      );
      expect(periodCheck1.rows[0]!.status).toBe('OPEN');

      // 2. Accountant (lacks APPROVE_CLOSE_CHECKER) filing with lockPeriod=true: FILED persists, period stays OPEN
      const acctFile = await authed(
        app,
        accountantCookies,
        'POST',
        `/api/v1/companies/${companyId}/compliance/events/${tdsEvtNoRun.id}/file`,
        {
          filingReference: 'NBR-TDS-ACCT-001',
          lockPeriod: true,
        },
      );
      expect(acctFile.statusCode, acctFile.body).toBe(200);
      expect(acctFile.json().event.status).toBe('FILED');
      expect(acctFile.json().periodLock).toMatchObject({
        requested: true,
        locked: false,
        reasonCode: 'CLOSE_CHECKER_REQUIRED',
      });
      const periodCheck2 = await database.pool.query<{ status: string }>(
        `SELECT status FROM periods WHERE company_id = $1 AND id = $2`,
        [companyId, noRunPeriod.id],
      );
      expect(periodCheck2.rows[0]!.status).toBe('OPEN');

      // 3. Prepare & submit a close run for policyPeriod by owner, then test self-review via filing AND close decide
      const closeCreate = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/close-runs`, {
        periodId: policyPeriod.id,
      });
      expect(closeCreate.statusCode, closeCreate.body).toBe(201);
      const runId = closeCreate.json().closeRun.id as string;
      const closeSubmit = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${companyId}/close-runs/${runId}/submit`,
        { evidenceReference: 'CLOSE-POLICY-001' },
      );
      expect(closeSubmit.statusCode, closeSubmit.body).toBe(200);

      // Maker (owner) tries lockPeriod=true on filing: filing persists, period stays OPEN due to self-review
      const selfReviewFile = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${companyId}/compliance/events/${vatEvtPolicy.id}/file`,
        {
          filingReference: 'NBR-MUSHAK-91-SELF',
          lockPeriod: true,
        },
      );
      expect(selfReviewFile.statusCode, selfReviewFile.body).toBe(200);
      expect(selfReviewFile.json().event.status).toBe('FILED');
      expect(selfReviewFile.json().periodLock).toMatchObject({
        requested: true,
        locked: false,
        reasonCode: 'CLOSE_SELF_APPROVAL',
      });
      const periodCheck3 = await database.pool.query<{ status: string }>(
        `SELECT status FROM periods WHERE company_id = $1 AND id = $2`,
        [companyId, policyPeriod.id],
      );
      expect(periodCheck3.rows[0]!.status).toBe('OPEN');

      // 3b. Cross-period closeRunId mismatch: filing noRunPeriod with policyPeriod's SUBMITTED closeRunId
      //     must save FILED without approving policyPeriod's close run or locking either period
      const mismatchFile = await authed(
        app,
        controllerCookies,
        'POST',
        `/api/v1/companies/${companyId}/compliance/events/${vdsEvtNoRun.id}/file`,
        {
          filingReference: 'NBR-VDS-MISMATCH-001',
          lockPeriod: true,
          closeRunId: runId,
        },
      );
      expect(mismatchFile.statusCode, mismatchFile.body).toBe(200);
      expect(mismatchFile.json().event.status).toBe('FILED');
      expect(mismatchFile.json().periodLock).toMatchObject({
        requested: true,
        locked: false,
        reasonCode: 'CLOSE_RUN_PERIOD_MISMATCH',
      });
      const mismatchPeriodCheck = await database.pool.query<{ id: string; status: string }>(
        `SELECT id, status FROM periods WHERE company_id = $1 AND id = ANY($2::uuid[])`,
        [companyId, [noRunPeriod.id, policyPeriod.id]],
      );
      for (const row of mismatchPeriodCheck.rows) {
        expect(row.status).toBe('OPEN');
      }
      const runBeforeValidCheckerLock = await database.pool.query<{ status: string }>(
        `SELECT status FROM close_runs WHERE company_id = $1 AND id = $2`,
        [companyId, runId],
      );
      expect(runBeforeValidCheckerLock.rows[0]!.status).toBe('SUBMITTED');

      // 4. Independent checker (controller) files another obligation on policyPeriod with lockPeriod=true:
      //    approves the SUBMITTED close run and locks the period via the shared close policy.
      const checkerFile = await authed(
        app,
        controllerCookies,
        'POST',
        `/api/v1/companies/${companyId}/compliance/events/${tdsEvtPolicy.id}/file`,
        {
          filingReference: 'NBR-TDS-CHECKER-LOCK',
          lockPeriod: true,
        },
      );
      expect(checkerFile.statusCode, checkerFile.body).toBe(200);
      expect(checkerFile.json().event.status).toBe('FILED');
      expect(checkerFile.json().periodLock).toMatchObject({
        requested: true,
        locked: true,
        closeRunId: runId,
      });

      const periodCheck4 = await database.pool.query<{ status: string }>(
        `SELECT status FROM periods WHERE company_id = $1 AND id = $2`,
        [companyId, policyPeriod.id],
      );
      expect(periodCheck4.rows[0]!.status).toBe('LOCKED');

      const runAfterLock = await database.pool.query<{ status: string; decided_by: string | null }>(
        `SELECT status, decided_by FROM close_runs WHERE company_id = $1 AND id = $2`,
        [companyId, runId],
      );
      expect(runAfterLock.rows[0]).toEqual({ status: 'APPROVED', decided_by: controllerId });

      // Verify summary reflects all filed events
      const sumRes = await authed(app, ownerCookies, 'GET', `/api/v1/companies/${companyId}/compliance/summary`);
      expect(sumRes.statusCode).toBe(200);
      expect(sumRes.json().summary.counts.filed).toBeGreaterThanOrEqual(4);
      expect(sumRes.json().summary.filedOnTimeRate).toBe(100);
    });

    it('isolates July 100,000 and August 200,000 poisha monthly liabilities at API and CSV export, freezes filed July, and nets period-attributed challan deposits (FIN-04)', async () => {
      const suffix = randomUUID().slice(0, 8);
      const finCompanyRes = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/organisations/${organisationId}/companies`,
        {
          legalName: `FIN04 Scope Ltd ${suffix}`,
          tradeName: `FIN04 ${suffix}`,
          ...COMPANY_PROFILE,
        },
      );
      expect(finCompanyRes.statusCode, finCompanyRes.body).toBe(201);
      const finCoId = finCompanyRes.json().company.id as string;

      const fyRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${finCoId}/fiscal-years`, {
        startDate: '2026-07-01',
        endDate: '2027-06-30',
      });
      expect(fyRes.statusCode, fyRes.body).toBe(201);
      const finFyId = fyRes.json().fiscalYear.id as string;

      const finAccounts: Record<string, string> = {};
      for (const acc of STATUTORY_ACCOUNTS) {
        const accRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${finCoId}/accounts`, {
          code: acc.code,
          nameEn: acc.nameEn,
          accountType: acc.accountType,
          subCategory: acc.subCategory,
          ifrsCategory: 'NA_BALANCE_SHEET',
          controlSubledger: acc.controlSubledger,
          taxMapping: {},
          isActive: true,
        });
        expect(accRes.statusCode, accRes.body).toBe(201);
        finAccounts[acc.key] = accRes.json().account.id as string;
      }

      const genRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${finCoId}/compliance/generate`, {
        fiscalYearId: finFyId,
      });
      expect(genRes.statusCode, genRes.body).toBe(201);

      const postJournal = async (
        date: string,
        narration: string,
        lines: Array<{ accountId: string; debit: string; credit: string }>,
      ) => {
        const createRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${finCoId}/journals`, {
          date,
          narration,
          lines,
        });
        expect(createRes.statusCode, createRes.body).toBe(201);
        const jId = createRes.json().journal.id as string;
        const postRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${finCoId}/journals/${jId}/post`);
        expect(postRes.statusCode, postRes.body).toBe(200);
        return jId;
      };

      // July accrual: TDS 100,000 poisha (BDT 1,000.00) and VDS 50,000 poisha (BDT 500.00)
      const julyJournalId = await postJournal('2026-07-15', 'July TDS and VDS accrual', [
        { accountId: finAccounts.expense!, debit: '1500', credit: '0' },
        { accountId: finAccounts.vendorTds!, debit: '0', credit: '1000' },
        { accountId: finAccounts.vdsPayable!, debit: '0', credit: '500' },
      ]);

      // August accrual: TDS 200,000 poisha (BDT 2,000.00) and VDS 80,000 poisha (BDT 800.00)
      await postJournal('2026-08-10', 'August TDS and VDS accrual', [
        { accountId: finAccounts.expense!, debit: '2800', credit: '0' },
        { accountId: finAccounts.vendorTds!, debit: '0', credit: '2000' },
        { accountId: finAccounts.vdsPayable!, debit: '0', credit: '800' },
      ]);

      const listRes = await authed(
        app,
        ownerCookies,
        'GET',
        `/api/v1/companies/${finCoId}/compliance/events?fiscalYearId=${finFyId}`,
      );
      expect(listRes.statusCode, listRes.body).toBe(200);
      const events = listRes.json().events as Array<{
        id: string;
        category: string;
        statutoryDeadline: string;
        estimatedLiabilityPoisha: string;
        status: string;
        liabilityWindow?: {
          from: string;
          to: string;
          basis: string;
          accruedPoisha: string;
          depositedPoisha: string;
          netPoisha: string;
          frozenAtFiling: boolean;
        };
      }>;

      const julyTds = events.find((e) => e.category === 'TDS_MONTHLY' && e.statutoryDeadline === '2026-08-15')!;
      const augTds = events.find((e) => e.category === 'TDS_MONTHLY' && e.statutoryDeadline === '2026-09-15')!;
      const julyVds = events.find((e) => e.category === 'VDS_DEPOSIT' && e.statutoryDeadline === '2026-08-15')!;
      const augVds = events.find((e) => e.category === 'VDS_DEPOSIT' && e.statutoryDeadline === '2026-09-15')!;

      expect(julyTds.estimatedLiabilityPoisha).toBe('100000');
      expect(julyTds.liabilityWindow).toMatchObject({
        from: '2026-07-01',
        to: '2026-07-31',
        basis: 'PERIOD_NET',
        accruedPoisha: '100000',
        depositedPoisha: '0',
        netPoisha: '100000',
        frozenAtFiling: false,
      });
      expect(augTds.estimatedLiabilityPoisha).toBe('200000');
      expect(augTds.liabilityWindow).toMatchObject({
        from: '2026-08-01',
        to: '2026-08-31',
        basis: 'PERIOD_NET',
        accruedPoisha: '200000',
        depositedPoisha: '0',
        netPoisha: '200000',
        frozenAtFiling: false,
      });
      expect(julyVds.estimatedLiabilityPoisha).toBe('50000');
      expect(augVds.estimatedLiabilityPoisha).toBe('80000');

      const csvBeforeFile = await authed(
        app,
        ownerCookies,
        'GET',
        `/api/v1/companies/${finCoId}/compliance/events/export?fiscalYearId=${finFyId}&category=TDS_MONTHLY`,
      );
      expect(csvBeforeFile.statusCode, csvBeforeFile.body).toBe(200);
      expect(csvBeforeFile.headers['content-type']).toContain('text/csv');
      const csvLinesBefore = csvBeforeFile.body.trim().split('\r\n');
      const julyCsvLine = csvLinesBefore.find((line) => line.includes('2026-07-01,2026-07-31'));
      const augCsvLine = csvLinesBefore.find((line) => line.includes('2026-08-01,2026-08-31'));
      expect(julyCsvLine).toContain(',100000,1000.00,');
      expect(augCsvLine).toContain(',200000,2000.00,');

      // File July TDS after August has already been posted: must freeze 100,000 poisha (not 300,000)
      const fileJulyRes = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${finCoId}/compliance/events/${julyTds.id}/file`,
        {
          filingReference: 'NBR-TDS-JUL-100K',
          lockPeriod: false,
        },
      );
      expect(fileJulyRes.statusCode, fileJulyRes.body).toBe(200);
      expect(fileJulyRes.json().event.status).toBe('FILED');
      expect(fileJulyRes.json().event.estimatedLiabilityPoisha).toBe('100000');
      expect(fileJulyRes.json().event.liabilityWindow).toMatchObject({
        basis: 'FILED_SNAPSHOT',
        frozenAtFiling: true,
        netPoisha: '100000',
      });

      // Post a late July TDS adjustment (+50,000) and refresh schedule: filed July must remain frozen at 100,000
      await postJournal('2026-07-22', 'Late July TDS adjustment', [
        { accountId: finAccounts.expense!, debit: '500', credit: '0' },
        { accountId: finAccounts.vendorTds!, debit: '0', credit: '500' },
      ]);
      const regenRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${finCoId}/compliance/generate`, {
        fiscalYearId: finFyId,
      });
      expect(regenRes.statusCode, regenRes.body).toBe(201);

      // Attribute a treasury challan deposit in August against July VDS (50,000 poisha, tax_period = 2026-07)
      const actorLookup = await database.pool.query<{ created_by: string; period_id: string }>(
        `SELECT created_by, period_id FROM journals WHERE company_id = $1 AND id = $2`,
        [finCoId, julyJournalId],
      );
      const actorId = actorLookup.rows[0]!.created_by;
      const augPeriodRes = await database.pool.query<{ id: string }>(
        `SELECT id FROM periods WHERE company_id = $1 AND code = '2026-08'`,
        [finCoId],
      );
      const augPeriodId = augPeriodRes.rows[0]!.id;
      const partyId = randomUUID();
      await database.pool.query(
        `INSERT INTO parties (id, company_id, code, name_en, type, credit_days, credit_limit_poisha, status)
         VALUES ($1, $2, 'SUP-FIN04', 'FIN04 Supplier', 'SUPPLIER', 30, 0, 'ACTIVE')`,
        [partyId, finCoId],
      );
      const bankId = randomUUID();
      await database.pool.query(
        `INSERT INTO bank_accounts (id, company_id, name, kind, provider, masked_number, branch, gl_account_id, opening_poisha, status, is_principal, created_by)
         VALUES ($1, $2, 'FIN04 Bank', 'BANK', 'Test Bank', '****9090', 'Dhaka', $3, 0, 'ACTIVE', true, $4)`,
        [bankId, finCoId, finAccounts.cash!, actorId],
      );
      const vdsBillId = randomUUID();
      await database.pool.query(
        `INSERT INTO purchase_documents (
           id, company_id, doc_type, status, document_no, supplier_invoice_no, supplier_invoice_date,
           party_id, doc_date, due_date, narration_en, subtotal_poisha, cost_poisha, gross_poisha,
           vds_poisha, tds_poisha, net_payable_poisha, tax_pack_version, tax_decision_state,
           posted_at, posted_by, created_by
         ) VALUES ($1,$2,'PURCHASE_BILL','POSTED',$3,$4,'2026-07-10',$5,'2026-07-10','2026-08-09',
                   'FIN04 VDS bill',500000,500000,500000,50000,0,450000,'bd-2026-v1','SUPPORTED',now(),$6,$6)`,
        [vdsBillId, finCoId, `PB-FIN04-${suffix}`, `SINV-FIN04-${suffix}`, partyId, actorId],
      );
      const vdsPayId = randomUUID();
      await database.pool.query(
        `INSERT INTO purchase_payments (
           id, company_id, status, payment_number, payment_date, party_id, bank_account_id,
           amount_poisha, vds_poisha, tds_poisha, allocated_poisha, journal_id, idempotency_key, created_by
         ) VALUES ($1,$2,'POSTED',$3,'2026-07-10',$4,$5,450000,50000,0,500000,$6,$7,$8)`,
        [vdsPayId, finCoId, `PAY-FIN04-${suffix}`, partyId, bankId, julyJournalId, `pay-fin04-${suffix}`, actorId],
      );
      const vdsAllocId = randomUUID();
      await database.pool.query(
        `INSERT INTO purchase_payment_allocations (
           id, company_id, payment_id, document_id, amount_poisha, base_poisha, vds_poisha, tds_poisha, created_by
         ) VALUES ($1,$2,$3,$4,500000,500000,50000,0,$5)`,
        [vdsAllocId, finCoId, vdsPayId, vdsBillId, actorId],
      );
      const vdsLiabId = randomUUID();
      await database.pool.query(
        `INSERT INTO purchase_withholding_liabilities (
           id, company_id, source_type, bill_id, payment_id, allocation_id, party_id, tax_type, tax_period,
           base_poisha, rate_bps, amount_poisha, status, journal_id, created_by
         ) VALUES ($1, $2, 'PAYMENT', $3, $4, $5, $6, 'VDS', '2026-07', 500000, 1000, 50000, 'PENDING', $7, $8)`,
        [vdsLiabId, finCoId, vdsBillId, vdsPayId, vdsAllocId, partyId, julyJournalId, actorId],
      );
      const challanJournalId = randomUUID();
      await database.pool.query(
        `INSERT INTO journals (
           id, company_id, book_type, period_id, document_date, posting_date, source_module,
           narration_en, currency, status, created_by
         ) VALUES ($1, $2, 'STATUTORY_BD', $3, '2026-08-12', '2026-08-12', 'TREASURY',
                   'Treasury VDS challan for July paid in August', 'BDT', 'DRAFT', $4)`,
        [challanJournalId, finCoId, augPeriodId, actorId],
      );
      await database.pool.query(
        `INSERT INTO journal_lines (company_id, journal_id, line_no, account_id, debit_poisha, credit_poisha)
         VALUES ($1, $2, 1, $3, 50000, 0), ($1, $2, 2, $4, 0, 50000)`,
        [finCoId, challanJournalId, finAccounts.vdsPayable!, finAccounts.cash!],
      );
      await database.pool.query(
        `UPDATE journals SET status = 'POSTED', journal_number = $3, posted_at = now(), posted_by = $4
          WHERE company_id = $1 AND id = $2`,
        [finCoId, challanJournalId, `JE-TR-${suffix}`, actorId],
      );
      const challanId = randomUUID();
      await database.pool.query(
        `INSERT INTO treasury_challans (
           id, company_id, challan_number, status, deposit_date, bank_account_id, bank_branch,
           deposit_reference, evidence_reference, total_poisha, journal_id, idempotency_key, created_by
         ) VALUES ($1, $2, $3, 'POSTED', '2026-08-12', $4, 'Dhaka', 'DEP-FIN04', 'ev/fin04.pdf', 50000, $5, $6, $7)`,
        [challanId, finCoId, `CH-${suffix}`, bankId, challanJournalId, `fin04-${suffix}`, actorId],
      );
      await database.pool.query(
        `INSERT INTO treasury_challan_items (company_id, challan_id, liability_id, tax_type, amount_poisha, economic_code)
         VALUES ($1, $2, $3, 'VDS', 50000, '1/1141/0010/0311')`,
        [finCoId, challanId, vdsLiabId],
      );
      await database.pool.query(
        `UPDATE purchase_withholding_liabilities
            SET status = 'DEPOSITED', challan_id = $3, deposited_at = now(), economic_code = '1/1141/0010/0311'
          WHERE company_id = $1 AND id = $2`,
        [finCoId, vdsLiabId, challanId],
      );

      const afterRes = await authed(
        app,
        ownerCookies,
        'GET',
        `/api/v1/companies/${finCoId}/compliance/events?fiscalYearId=${finFyId}`,
      );
      expect(afterRes.statusCode, afterRes.body).toBe(200);
      const afterEvents = afterRes.json().events as typeof events;
      const julyTdsAfter = afterEvents.find(
        (e) => e.category === 'TDS_MONTHLY' && e.statutoryDeadline === '2026-08-15',
      )!;
      const augTdsAfter = afterEvents.find(
        (e) => e.category === 'TDS_MONTHLY' && e.statutoryDeadline === '2026-09-15',
      )!;
      const julyVdsAfter = afterEvents.find(
        (e) => e.category === 'VDS_DEPOSIT' && e.statutoryDeadline === '2026-08-15',
      )!;
      const augVdsAfter = afterEvents.find(
        (e) => e.category === 'VDS_DEPOSIT' && e.statutoryDeadline === '2026-09-15',
      )!;

      expect(julyTdsAfter.estimatedLiabilityPoisha).toBe('100000');
      expect(julyTdsAfter.liabilityWindow?.frozenAtFiling).toBe(true);
      expect(augTdsAfter.estimatedLiabilityPoisha).toBe('200000');
      expect(julyVdsAfter.estimatedLiabilityPoisha).toBe('0');
      expect(julyVdsAfter.liabilityWindow).toMatchObject({
        accruedPoisha: '50000',
        depositedPoisha: '50000',
        netPoisha: '0',
      });
      expect(augVdsAfter.estimatedLiabilityPoisha).toBe('80000');

      const csvAfter = await authed(
        app,
        ownerCookies,
        'GET',
        `/api/v1/companies/${finCoId}/compliance/events/export?fiscalYearId=${finFyId}&category=TDS_MONTHLY`,
      );
      expect(csvAfter.statusCode, csvAfter.body).toBe(200);
      const csvLinesAfter = csvAfter.body.trim().split('\r\n');
      expect(csvLinesAfter.find((line) => line.includes('2026-07-01,2026-07-31'))).toContain(',100000,1000.00,');
      expect(csvLinesAfter.find((line) => line.includes('2026-08-01,2026-08-31'))).toContain(',200000,2000.00,');
    });
  });
});
