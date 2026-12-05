import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { createLogger } from '../../src/logger.ts';
import { migrateUp } from '../../src/migrations/runner.ts';
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from '../helpers/testDatabase.ts';
import {
  authed,
  authHeaders,
  login,
  seedCompany,
  seedCompanyMembership,
  seedMembership,
  seedOrganisation,
  seedUser,
  testConfig,
  type AppInstance,
  type AuthCookies,
} from '../helpers/identity.ts';
import {
  acknowledgeHistoricPayrollPayout,
  calculateOvertimePoisha,
  calculatePfPoisha,
  formatBeftn128Record,
  getPayrollRun,
} from '../../src/payroll/payrollService.ts';
import { comparePayrollShadow } from '../../src/auth/shadowComparison.ts';
import { resolvePilotRouteExclusion } from '../../src/auth/pilotScope.ts';
import { generateWithholdingReturn } from '../../src/reports/withholdingService.ts';

const databaseAvailable = Boolean(testDatabaseUrl());

const COMPANY_PROFILE = {
  entityType: 'PRIVATE_LIMITED',
  industry: 'MANUFACTURING_RMG',
  tin: '123456789012',
  bin: '123456789-0101',
  rjscNo: 'C-99887/2026',
  address: 'Plot 45, Sector 7, Uttara, Dhaka 1230',
  phone: '+8801711000000',
  email: 'payroll@example.test',
  reportingFramework: 'IFRS_FRC_ADOPTED',
};

describe('Phase 19 Labour Act 2026 Payroll Engine & BEFTN Payouts', () => {
  describe('Labour Act 2026 Pure Integer Math Specifications', () => {
    it('enforces Section 108 Overtime formula (208 Statutory Divisor Hours, 2x Basic Rate)', () => {
      // Basic salary: 52,000.00 BDT (5,200,000 poisha)
      // Statutory divisor: 208 hours
      // Basic hourly rate = 52,000 / 208 = 250.00 BDT
      // Double rate for overtime = 2 * 250.00 = 500.00 BDT/hr = 50,000 poisha/hr
      const basicPoisha = 5_200_000n;

      // 1. 10.00 hours OT (1000 scaled): Expected 50,000 * 10 = 500,000 poisha (5,000.00 BDT)
      const ot10Hours = calculateOvertimePoisha(basicPoisha, 1000);
      expect(ot10Hours).toBe(500_000n);

      // Formula directly: floor((5200000 * 1000) / 10400) = 500000
      expect((basicPoisha * 1000n) / 10400n).toBe(ot10Hours);

      // 2. 1.50 hours OT (150 scaled): Expected 50,000 * 1.5 = 75,000 poisha (750.00 BDT)
      const ot1_5Hours = calculateOvertimePoisha(basicPoisha, 150);
      expect(ot1_5Hours).toBe(75_000n);

      // 3. 0 hours OT
      expect(calculateOvertimePoisha(basicPoisha, 0)).toBe(0n);
      expect(calculateOvertimePoisha(0n, 500)).toBe(0n);
    });

    it('enforces Section 264 Provident Fund (10% Employee + 10% Employer Match)', () => {
      const basicPoisha = 5_200_000n; // 52,000.00 BDT
      const { pfEmployeePoisha, pfEmployerPoisha } = calculatePfPoisha(basicPoisha, 1000, true);

      // 10% of 5,200,000 poisha = 520,000 poisha (5,200.00 BDT)
      expect(pfEmployeePoisha).toBe(520_000n);
      expect(pfEmployerPoisha).toBe(520_000n);

      // Not enrolled in PF
      const notEnrolled = calculatePfPoisha(basicPoisha, 1000, false);
      expect(notEnrolled.pfEmployeePoisha).toBe(0n);
      expect(notEnrolled.pfEmployerPoisha).toBe(0n);
    });

    it('formats Bangladesh Bank BEFTN 128-column records with exact byte padding', () => {
      const record = formatBeftn128Record({
        employeeCode: 'EMP-001',
        beneficiaryName: 'Md. Karim Rahman',
        routingNumber: '060261726',
        accountNumber: '1501203948501001',
        amountPoisha: 5_425_000n, // 54,250.00 BDT
        traceNumber: 1,
      });

      // Must be EXACTLY 128 characters
      expect(record.length).toBe(128);
      // Field 1: Record Type '6'
      expect(record[0]).toBe('6');
      // Field 2: Transaction Code '22'
      expect(record.slice(1, 3)).toBe('22');
      // Field 3 & 4: Routing number (9 chars)
      expect(record.slice(3, 12)).toBe('060261726');
      // Field 5: Account number (17 chars)
      expect(record.slice(12, 29).trim()).toBe('1501203948501001');
      // Field 6: Amount in poisha right-aligned zero-padded (10 chars)
      expect(record.slice(29, 39)).toBe('0005425000');
      // Field 7: Employee Code (15 chars)
      expect(record.slice(39, 54).trim()).toBe('EMP-001');
      // Field 8: Beneficiary Name (22 chars)
      expect(record.slice(54, 76).trim()).toBe('Md. Karim Rahman');
    });
  });

  describe.skipIf(!databaseAvailable)('PostgreSQL-Backed Payroll Engine Integration', () => {
    let database: TestDatabase;
    let app: AppInstance;
    let organisationId: string;
    let companyId: string;
    let ownerId: string;
    let ownerCookies: AuthCookies;
    let controllerId: string;
    let controllerCookies: AuthCookies;
    let auditorCookies: AuthCookies;
    let _fiscalYearId: string;
    let periods: Array<{ id: string; code: string; startDate: string; endDate: string }>;

    beforeAll(async () => {
      database = await createTestDatabase();
      await migrateUp({ pool: database.pool, nodeEnv: 'test' });
      const config = testConfig(database.url, { AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000' });
      app = await buildApp({ config, pool: database.pool, logger: createLogger(config) });

      // Setup tenant
      const suffix = randomUUID().slice(0, 8);
      organisationId = await seedOrganisation(database.pool, `Payroll Org ${suffix}`);
      const ownerEmail = `owner-${suffix}@example.test`;
      ownerId = await seedUser(database.pool, { email: ownerEmail, name: `Payroll Admin ${suffix}` });
      await seedMembership(database.pool, organisationId, ownerId, 'OWNER');
      ownerCookies = (await login(app, ownerEmail)).cookies;

      // Create company
      const companyRes = await authed(app, ownerCookies, 'POST', `/api/v1/organisations/${organisationId}/companies`, {
        legalName: `Apex Apparel Ltd ${suffix}`,
        tradeName: `Apex ${suffix}`,
        ...COMPANY_PROFILE,
      });
      expect(companyRes.statusCode).toBe(201);
      companyId = companyRes.json().company.id as string;

      const controllerEmail = `controller-${suffix}@example.test`;
      controllerId = await seedUser(database.pool, { email: controllerEmail, name: 'Payroll Checker' });
      const controllerMembership = await seedMembership(database.pool, organisationId, controllerId, 'CONTROLLER');
      await seedCompanyMembership(database.pool, organisationId, companyId, controllerMembership);
      controllerCookies = (await login(app, controllerEmail)).cookies;

      const auditorEmail = `auditor-${suffix}@example.test`;
      const auditorId = await seedUser(database.pool, { email: auditorEmail, name: 'Payroll Auditor' });
      const auditorMembership = await seedMembership(database.pool, organisationId, auditorId, 'AUDITOR');
      await seedCompanyMembership(database.pool, organisationId, companyId, auditorMembership);
      auditorCookies = (await login(app, auditorEmail)).cookies;

      // Create fiscal year (2026-07-01 to 2027-06-30)
      const fyRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/fiscal-years`, {
        startDate: '2026-07-01',
        endDate: '2027-06-30',
      });
      expect(fyRes.statusCode).toBe(201);
      _fiscalYearId = fyRes.json().fiscalYear.id as string;
      periods = fyRes.json().fiscalYear.periods as any;
    });

    afterAll(async () => {
      if (app) await app.close();
      if (database) await database.cleanup();
    });

    let emp1Id: string;
    let emp2Id: string;
    let emp3Id: string;

    it('creates active employees under Labour Act 2026 classifications and payment channels', async () => {
      // 1. Permanent worker with Bank payout
      const emp1Res = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/payroll/employees`, {
        employeeCode: 'EMP-001',
        nameEn: 'Karim Rahman',
        nameBn: 'করিম রহমান',
        workerClassification: 'PERMANENT',
        nidNumber: '1990269251000001',
        etin: '123456789012',
        joiningDate: '2024-01-01',
        basicSalaryPoisha: '5200000', // 52,000.00 BDT
        hraPoisha: '2600000', // 26,000.00 BDT
        medicalPoisha: '500000', // 5,000.00 BDT
        conveyancePoisha: '500000', // 5,000.00 BDT
        pfEnrolled: true,
        pfRateBps: 1000,
        paymentChannel: 'BANK',
        bankName: 'BRAC Bank Ltd.',
        bankAccountNumber: '1501203948501001',
        bankRoutingNumber: '060261726',
      });
      expect(emp1Res.statusCode).toBe(201);
      emp1Id = emp1Res.json().employee.id;
      expect(emp1Res.json().employee.employeeCode).toBe('EMP-001');
      expect(emp1Res.json().employee.basicSalaryBdt).toBe('52000.00');

      // 2. Probationary worker with bKash payout
      const emp2Res = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/payroll/employees`, {
        employeeCode: 'EMP-002',
        nameEn: 'Sadia Akhter',
        nameBn: 'সাদিয়া আক্তার',
        workerClassification: 'PROBATIONARY',
        nidNumber: '1995269251000002',
        etin: '987654321098',
        joiningDate: '2026-08-01',
        basicSalaryPoisha: '3000000', // 30,000.00 BDT
        hraPoisha: '1500000',
        medicalPoisha: '300000',
        conveyancePoisha: '200000',
        pfEnrolled: true,
        paymentChannel: 'BKASH',
        mfsNumber: '01711223344',
      });
      expect(emp2Res.statusCode).toBe(201);
      emp2Id = emp2Res.json().employee.id;

      // 3. Contractual worker with Nagad payout (no e-TIN)
      const emp3Res = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/payroll/employees`, {
        employeeCode: 'EMP-003',
        nameEn: 'Rafiqul Islam',
        workerClassification: 'CONTRACTUAL',
        joiningDate: '2026-09-01',
        basicSalaryPoisha: '2000000', // 20,000.00 BDT
        hraPoisha: '1000000',
        medicalPoisha: '200000',
        conveyancePoisha: '100000',
        pfEnrolled: false,
        paymentChannel: 'NAGAD',
        mfsNumber: '01811223344',
      });
      expect(emp3Res.statusCode).toBe(201);
      emp3Id = emp3Res.json().employee.id;

      // Duplicate employee code rejection
      const dupRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/payroll/employees`, {
        employeeCode: 'EMP-001',
        nameEn: 'Duplicate Employee',
        workerClassification: 'PERMANENT',
        joiningDate: '2026-01-01',
        basicSalaryPoisha: '1000000',
        hraPoisha: '500000',
        medicalPoisha: '100000',
        conveyancePoisha: '100000',
      });
      expect(dupRes.statusCode).toBe(409);
    });

    it('lists registered employees with status and details', async () => {
      const listRes = await authed(app, ownerCookies, 'GET', `/api/v1/companies/${companyId}/payroll/employees`);
      expect(listRes.statusCode).toBe(200);
      const employees = listRes.json().employees;
      expect(employees.length).toBe(3);
      expect(employees.map((e: any) => e.employeeCode)).toEqual(['EMP-001', 'EMP-002', 'EMP-003']);
    });

    let targetPeriod: { id: string; code: string; startDate: string; endDate: string };
    let payrollRunId: string;

    it('computes and saves a monthly payroll draft with overtime, festival bonus, PF match, and TDS', async () => {
      // Use October 2026 period (2026-10)
      targetPeriod = periods.find((p) => p.code.includes('2026-10') || p.startDate.includes('2026-10')) ?? periods[3]!;

      // EMP-001: 10.00 hours OT (1000 scaled) => 5,000.00 BDT OT
      // Festival bonus included (10% of basic)
      // TDS adjustment: EMP-001 = 2,500.00 BDT (250,000 poisha), EMP-002 = 1,000.00 BDT (100,000 poisha)
      const computeRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/payroll/runs`, {
        periodId: targetPeriod.id,
        batchDate: targetPeriod.endDate,
        includeFestivalBonus: true,
        festivalBonusRateBps: 1000,
        adjustments: [
          {
            employeeId: emp1Id,
            otHoursScaled: 1000,
            tdsPoisha: '250000',
          },
          {
            employeeId: emp2Id,
            otHoursScaled: 0,
            tdsPoisha: '100000',
          },
          { employeeId: emp3Id, tdsPoisha: '0' },
        ],
      });

      expect(computeRes.statusCode).toBe(201);
      const run = computeRes.json().run;
      payrollRunId = run.id;
      expect(run.status).toBe('DRAFT');
      expect(run.linesCount).toBe(3);

      // Verify EMP-001 line:
      // Basic = 52,000.00
      // Allowances = 26,000 + 5,000 + 5,000 = 36,000.00
      // Overtime 10 hrs = 5,000.00
      // Festival Bonus 10% = 5,200.00
      // Gross = 52000 + 36000 + 5000 + 5200 = 98,200.00 BDT (9,820,000 poisha)
      // PF Employee 10% = 5,200.00 BDT (520,000 poisha)
      // PF Employer 10% = 5,200.00 BDT (520,000 poisha)
      // TDS = 2,500.00 BDT (250,000 poisha)
      // Net = 98,200 - 5,200 - 2,500 = 90,500.00 BDT (9,050,000 poisha)
      const line1 = run.lines.find((l: any) => l.employeeId === emp1Id);
      expect(line1.grossPayPoisha).toBe('9820000');
      expect(line1.otAmountPoisha).toBe('500000');
      expect(line1.festivalBonusPoisha).toBe('520000');
      expect(line1.pfEmployeePoisha).toBe('520000');
      expect(line1.pfEmployerPoisha).toBe('520000');
      expect(line1.tdsPoisha).toBe('250000');
      expect(line1.netPayPoisha).toBe('9050000');

      // Verify mathematical identity: Net == Gross - PF - TDS for every line
      for (const line of run.lines) {
        const gross = BigInt(line.grossPayPoisha);
        const pf = BigInt(line.pfEmployeePoisha);
        const tds = BigInt(line.tdsPoisha);
        const net = BigInt(line.netPayPoisha);
        expect(net).toBe(gross - pf - tds);
      }
    });

    it('enforces maker-checker approval before posting', async () => {
      const runUrl = `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}`;
      const draftPost = await authed(app, ownerCookies, 'POST', `${runUrl}/post`);
      expect(draftPost.statusCode, draftPost.body).toBe(409);
      expect(draftPost.json().code).toBe('PAYROLL_NOT_APPROVED');

      const auditorApproval = await authed(app, auditorCookies, 'POST', `${runUrl}/approve`);
      expect(auditorApproval.statusCode, auditorApproval.body).toBe(403);
      const auditorPost = await authed(app, auditorCookies, 'POST', `${runUrl}/post`);
      expect(auditorPost.statusCode, auditorPost.body).toBe(403);

      const selfApproval = await authed(app, ownerCookies, 'POST', `${runUrl}/approve`);
      expect(selfApproval.statusCode, selfApproval.body).toBe(403);
      expect(selfApproval.json().code).toBe('MAKER_CHECKER_VIOLATION');

      const approval = await authed(app, controllerCookies, 'POST', `${runUrl}/approve`);
      expect(approval.statusCode, approval.body).toBe(200);
      expect(approval.json().run).toMatchObject({ status: 'APPROVED', createdBy: ownerId, approvedBy: controllerId });
      expect(approval.json().run.createdBy).not.toBe(approval.json().run.approvedBy);
    });

    let postedJournalId: string;

    async function postedLines(journalId: string) {
      const result = await database.pool.query<{ code: string; debit: string; credit: string }>(
        `SELECT a.code, l.debit_poisha::text AS debit, l.credit_poisha::text AS credit
           FROM journal_lines l
           JOIN accounts a ON a.company_id = l.company_id AND a.id = l.account_id
          WHERE l.company_id = $1 AND l.journal_id = $2
          ORDER BY a.code, l.debit_poisha`,
        [companyId, journalId],
      );
      return result.rows;
    }

    it('posts atomic payroll GL journal and guarantees Debits === Credits down to the poisha', async () => {
      const postRes = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}/post`,
      );
      expect(postRes.statusCode).toBe(200);
      expect(postRes.json().run.status).toBe('POSTED');
      postedJournalId = postRes.json().journalId;
      expect(postedJournalId).toBeTruthy();

      // Verify the posted journal in the General Ledger
      const journalRes = await authed(
        app,
        ownerCookies,
        'GET',
        `/api/v1/companies/${companyId}/journals/${postedJournalId}`,
      );
      expect(journalRes.statusCode).toBe(200);
      const journal = journalRes.json().journal;
      expect(journal.sourceModule).toBe('PAYROLL');
      expect(journal.status).toBe('POSTED');

      expect(await postedLines(postedJournalId)).toEqual([
        { code: '2141', debit: '0', credit: '350000' },
        { code: '2142', debit: '0', credit: '1640000' },
        { code: '2170', debit: '0', credit: '17450000' },
        { code: '5205', debit: '500000', credit: '0' },
        { code: '5205', debit: '820000', credit: '0' },
        { code: '5205', debit: '1020000', credit: '0' },
        { code: '5205', debit: '17100000', credit: '0' },
      ]);

      // Verify re-posting is prevented
      const repostRes = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}/post`,
      );
      expect(repostRes.statusCode).toBe(409);
    });

    it('marks the payroll run as DISBURSED and credits explicit channel GLs for the exact net pay', async () => {
      const bankGl = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/accounts`, {
        code: '1187',
        nameEn: 'Payroll settlement bank GL',
        accountType: 'ASSET',
        subCategory: 'CURRENT_ASSET',
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger: 'BANK_MFS',
        taxMapping: {},
        isActive: true,
      });
      expect(bankGl.statusCode, bankGl.body).toBe(201);
      const bank = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/bank-accounts`, {
        name: 'Payroll settlement account',
        kind: 'BANK',
        provider: 'Test Bank',
        maskedNumber: '****1187',
        glAccountId: bankGl.json().account.id,
        openingBalance: '0.00',
      });
      expect(bank.statusCode, bank.body).toBe(201);

      const bkashGl = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/accounts`, {
        code: '1188',
        nameEn: 'Payroll settlement bKash GL',
        accountType: 'ASSET',
        subCategory: 'CURRENT_ASSET',
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger: 'BANK_MFS',
        taxMapping: {},
        isActive: true,
      });
      expect(bkashGl.statusCode, bkashGl.body).toBe(201);
      const bkashWallet = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/bank-accounts`, {
        name: 'Payroll bKash wallet',
        kind: 'MFS',
        provider: 'bKash',
        maskedNumber: '****1188',
        glAccountId: bkashGl.json().account.id,
        openingBalance: '0.00',
      });
      expect(bkashWallet.statusCode, bkashWallet.body).toBe(201);

      const nagadGl = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/accounts`, {
        code: '1189',
        nameEn: 'Payroll settlement Nagad GL',
        accountType: 'ASSET',
        subCategory: 'CURRENT_ASSET',
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger: 'BANK_MFS',
        taxMapping: {},
        isActive: true,
      });
      expect(nagadGl.statusCode, nagadGl.body).toBe(201);
      const nagadWallet = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/bank-accounts`, {
        name: 'Payroll Nagad wallet',
        kind: 'MFS',
        provider: 'Nagad',
        maskedNumber: '****1189',
        glAccountId: nagadGl.json().account.id,
        openingBalance: '0.00',
      });
      expect(nagadWallet.statusCode, nagadWallet.body).toBe(201);

      const disburseRes = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}/disburse`,
        {
          settlements: [
            {
              paymentChannel: 'BANK',
              bankAccountId: bank.json().bankAccount.id,
              settlementDate: targetPeriod.endDate,
              evidenceReference: 'BEFTN-OCT-001',
            },
            {
              paymentChannel: 'BKASH',
              bankAccountId: bkashWallet.json().bankAccount.id,
              settlementDate: targetPeriod.endDate,
              evidenceReference: 'BKASH-OCT-001',
            },
            {
              paymentChannel: 'NAGAD',
              bankAccountId: nagadWallet.json().bankAccount.id,
              settlementDate: targetPeriod.endDate,
              evidenceReference: 'NAGAD-OCT-001',
            },
          ],
        },
      );
      expect(disburseRes.statusCode, disburseRes.body).toBe(200);
      const { run } = disburseRes.json();
      expect(run.status).toBe('DISBURSED');
      expect(run.disbursements).toHaveLength(3);
      expect(run.disbursementJournalId).toEqual(expect.any(String));
      expect(run.disbursementJournalId).not.toBe(postedJournalId);
      expect(await postedLines(run.disbursementJournalId)).toEqual([
        { code: '1187', debit: '0', credit: '9050000' },
        { code: '1188', debit: '0', credit: '4900000' },
        { code: '1189', debit: '0', credit: '3500000' },
        { code: '2170', debit: '17450000', credit: '0' },
      ]);
    });

    it('exports Bangladesh Bank BEFTN 128-column payout file with exact 128 character width', async () => {
      const exportRes = await authed(
        app,
        ownerCookies,
        'GET',
        `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}/export/beftn-128`,
      );
      expect(exportRes.statusCode).toBe(200);
      expect(exportRes.headers['content-type']).toContain('text/plain');

      const bodyText = exportRes.body;
      const records = bodyText.split('\r\n').filter((line: string) => line.length > 0);
      expect(records.length).toBeGreaterThanOrEqual(1);

      for (const rec of records) {
        expect(rec.length).toBe(128);
        expect(rec.startsWith('622')).toBe(true);
      }
    });

    it('exports BEFTN CSV payout file with bank account routing details', async () => {
      const exportRes = await authed(
        app,
        ownerCookies,
        'GET',
        `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}/export/beftn-csv`,
      );
      expect(exportRes.statusCode).toBe(200);
      expect(exportRes.headers['content-type']).toContain('text/csv');

      const csv = exportRes.body;
      expect(csv).toContain('Sl No,Employee Code,Beneficiary Name,Bank Name');
      expect(csv).toContain('EMP-001');
      expect(csv).toContain('Karim Rahman');
      expect(csv).toContain('060261726');
      expect(csv).toContain('1501203948501001');
    });

    it('exports bKash and Nagad MFS bulk disbursement sheets', async () => {
      // bKash export
      const bkashRes = await authed(
        app,
        ownerCookies,
        'GET',
        `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}/export/mfs-csv?provider=BKASH`,
      );
      expect(bkashRes.statusCode).toBe(200);
      const bkashCsv = bkashRes.body;
      expect(bkashCsv).toContain('MSISDN,Beneficiary Name,Amount (BDT),Reference,Purpose,Wallet Type');
      expect(bkashCsv).toContain('01711223344');
      expect(bkashCsv).toContain('Sadia Akhter');
      expect(bkashCsv).toContain('BKASH');

      // Nagad export
      const nagadRes = await authed(
        app,
        ownerCookies,
        'GET',
        `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}/export/mfs-csv?provider=NAGAD`,
      );
      expect(nagadRes.statusCode).toBe(200);
      const nagadCsv = nagadRes.body;
      expect(nagadCsv).toContain('01811223344');
      expect(nagadCsv).toContain('Rafiqul Islam');
      expect(nagadCsv).toContain('NAGAD');
    });

    it('automatically feeds Section 177 Withholding Tax Return Schedule A (SCHED_A_SALARY) from posted payroll TDS', async () => {
      // Generate Section 177 return for the payroll tax period
      const returnDto = await generateWithholdingReturn(database.pool, companyId, {
        taxPeriod: targetPeriod.code,
        actorUserId: ownerId,
      });

      expect(returnDto).toBeTruthy();
      expect(returnDto.taxPeriod).toBe(targetPeriod.code);

      // Verify that Schedule A has the deductee lines from the posted payroll run
      const scheduleALines = returnDto.lines.filter((l: any) => l.schedule === 'SCHEDULE_A');
      expect(scheduleALines.length).toBeGreaterThanOrEqual(2); // EMP-001 (2500 BDT) and EMP-002 (1000 BDT)

      const emp1Line = scheduleALines.find((l: any) => l.partyName === 'Karim Rahman');
      expect(emp1Line).toBeTruthy();
      expect(emp1Line?.sectionCode).toBe('SEC_86');
      expect(emp1Line?.economicCode).toBe('1/1141/0010/0112');
      expect(emp1Line?.tdsAmountPoisha).toBe('250000'); // 2,500.00 BDT
      expect(emp1Line?.partyTin).toBe('123456789012');
    });

    it('enforces explicit payroll PII, bank-export, and cross-firm/sibling isolation across PAYROLL_OPERATOR, ACCOUNTANT, AUDITOR and OPERATOR (TEN-002)', async () => {
      const suffix = randomUUID().slice(0, 8);
      const payrollOpEmail = `payroll-op-${suffix}@example.test`;
      const payrollOpId = await seedUser(database.pool, { email: payrollOpEmail, name: 'Alpha Payroll Operator' });
      const payrollOpMem = await seedMembership(database.pool, organisationId, payrollOpId, 'PAYROLL_OPERATOR');
      await seedCompanyMembership(database.pool, organisationId, companyId, payrollOpMem);
      const payrollOpCookies = (await login(app, payrollOpEmail, undefined, '127.0.9.1')).cookies;

      const accountantEmail = `payroll-acct-${suffix}@example.test`;
      const accountantId = await seedUser(database.pool, { email: accountantEmail, name: 'Alpha General Accountant' });
      const accountantMem = await seedMembership(database.pool, organisationId, accountantId, 'ACCOUNTANT');
      await seedCompanyMembership(database.pool, organisationId, companyId, accountantMem);
      const accountantCookies = (await login(app, accountantEmail, undefined, '127.0.9.2')).cookies;

      const operatorEmail = `payroll-std-op-${suffix}@example.test`;
      const operatorId = await seedUser(database.pool, { email: operatorEmail, name: 'Alpha Stock Operator' });
      const operatorMem = await seedMembership(database.pool, organisationId, operatorId, 'OPERATOR');
      await seedCompanyMembership(database.pool, organisationId, companyId, operatorMem);
      const operatorCookies = (await login(app, operatorEmail, undefined, '127.0.9.3')).cookies;

      // Sibling company in same org + independent firm 2 company.
      const siblingBetaId = await seedCompany(database.pool, organisationId, `Beta Sibling ${suffix}`);
      const betaOpEmail = `beta-payroll-op-${suffix}@example.test`;
      const betaOpId = await seedUser(database.pool, { email: betaOpEmail, name: 'Beta Payroll Operator' });
      const betaOpMem = await seedMembership(database.pool, organisationId, betaOpId, 'PAYROLL_OPERATOR');
      await seedCompanyMembership(database.pool, organisationId, siblingBetaId, betaOpMem);
      const betaOpCookies = (await login(app, betaOpEmail, undefined, '127.0.9.4')).cookies;

      const firm2Org = await seedOrganisation(database.pool, `Firm Two ${suffix}`);
      const firm2CompanyId = await seedCompany(database.pool, firm2Org, `Gamma Independent ${suffix}`);
      const firm2OpEmail = `firm2-payroll-op-${suffix}@example.test`;
      const firm2OpId = await seedUser(database.pool, { email: firm2OpEmail, name: 'Gamma Payroll Operator' });
      const firm2OpMem = await seedMembership(database.pool, firm2Org, firm2OpId, 'PAYROLL_OPERATOR');
      await seedCompanyMembership(database.pool, firm2Org, firm2CompanyId, firm2OpMem);
      const firm2OpCookies = (await login(app, firm2OpEmail, undefined, '127.0.9.5')).cookies;

      // 1. PAYROLL_OPERATOR gets unredacted list, detail, run lines, employee CRUD, draft save, and BEFTN/MFS exports.
      const opEmpList = await authed(app, payrollOpCookies, 'GET', `/api/v1/companies/${companyId}/payroll/employees`);
      expect(opEmpList.statusCode, opEmpList.body).toBe(200);
      const opEmp1 = opEmpList.json().employees.find((e: { id: string }) => e.id === emp1Id);
      expect(opEmp1.piiRedacted).toBeFalsy();
      expect(opEmp1.nidNumber).toBe('1990269251000001');
      expect(opEmp1.etin).toBe('123456789012');
      expect(opEmp1.basicSalaryPoisha).toBe('5200000');
      expect(opEmp1.bankAccountNumber).toBe('1501203948501001');
      expect(opEmp1.bankRoutingNumber).toBe('060261726');

      const opEmpDetail = await authed(
        app,
        payrollOpCookies,
        'GET',
        `/api/v1/companies/${companyId}/payroll/employees/${emp2Id}`,
      );
      expect(opEmpDetail.statusCode).toBe(200);
      expect(opEmpDetail.json().employee.mfsNumber).toBe('01711223344');
      expect(opEmpDetail.json().employee.nidNumber).toBe('1995269251000002');

      const opRunDetail = await authed(
        app,
        payrollOpCookies,
        'GET',
        `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}`,
      );
      expect(opRunDetail.statusCode).toBe(200);
      const opLine1 = opRunDetail.json().run.lines.find((l: { employeeId: string }) => l.employeeId === emp1Id);
      expect(opLine1.basicPoisha).toBe('5200000');
      expect(opLine1.bankAccountNumber).toBe('1501203948501001');
      expect(opLine1.bankRoutingNumber).toBe('060261726');
      expect(opLine1.etin).toBe('123456789012');

      // PAYROLL_OPERATOR can create/update employees and export payout files, but CANNOT approve/post/disburse or view GL reports/audit.
      const opCreateEmp = await authed(
        app,
        payrollOpCookies,
        'POST',
        `/api/v1/companies/${companyId}/payroll/employees`,
        {
          employeeCode: 'EMP-099',
          nameEn: 'Payroll Managed Worker',
          workerClassification: 'PERMANENT',
          joiningDate: '2026-10-01',
          basicSalaryPoisha: '2500000',
          hraPoisha: '1250000',
          medicalPoisha: '250000',
          conveyancePoisha: '200000',
          paymentChannel: 'BANK',
          bankName: 'City Bank',
          bankAccountNumber: '9988776655',
          bankRoutingNumber: '225260430',
        },
      );
      expect(opCreateEmp.statusCode, opCreateEmp.body).toBe(201);

      const opBeftn128 = await authed(
        app,
        payrollOpCookies,
        'GET',
        `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}/export/beftn-128`,
      );
      expect(opBeftn128.statusCode).toBe(200);
      expect(opBeftn128.body).toContain('1501203948501001');

      const opBeftnCsv = await authed(
        app,
        payrollOpCookies,
        'GET',
        `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}/export/beftn-csv`,
      );
      expect(opBeftnCsv.statusCode).toBe(200);

      const opMfsCsv = await authed(
        app,
        payrollOpCookies,
        'GET',
        `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}/export/mfs-csv?provider=BKASH`,
      );
      expect(opMfsCsv.statusCode).toBe(200);

      for (const forbiddenUrl of [
        { method: 'POST' as const, url: `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}/approve` },
        { method: 'POST' as const, url: `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}/post` },
        { method: 'POST' as const, url: `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}/disburse` },
        { method: 'GET' as const, url: `/api/v1/companies/${companyId}/audit-events` },
        { method: 'GET' as const, url: `/api/v1/companies/${companyId}/reports/trial-balance` },
      ]) {
        const res = await authed(app, payrollOpCookies, forbiddenUrl.method, forbiddenUrl.url);
        expect(res.statusCode, `${forbiddenUrl.method} ${forbiddenUrl.url}`).toBe(403);
      }

      // Cross-sibling and cross-firm denial for PAYROLL_OPERATOR.
      for (const outsiderCookies of [betaOpCookies, firm2OpCookies]) {
        const listRes = await authed(app, outsiderCookies, 'GET', `/api/v1/companies/${companyId}/payroll/employees`);
        expect(listRes.statusCode).toBe(404);
        const exportRes = await authed(
          app,
          outsiderCookies,
          'GET',
          `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}/export/beftn-csv`,
        );
        expect(exportRes.statusCode).toBe(404);
      }

      // 2. General ACCOUNTANT and external AUDITOR receive minimized/redacted fields and are denied bank exports + employee/draft edits.
      const sensitiveTokens = [
        '1990269251000001',
        '1995269251000002',
        '123456789012',
        '987654321098',
        '1501203948501001',
        '060261726',
        '01711223344',
        '01811223344',
      ];
      for (const [roleName, cookies] of [
        ['ACCOUNTANT', accountantCookies],
        ['AUDITOR', auditorCookies],
      ] as const) {
        const listRes = await authed(app, cookies, 'GET', `/api/v1/companies/${companyId}/payroll/employees`);
        expect(listRes.statusCode, `${roleName} list`).toBe(200);
        const emp1 = listRes.json().employees.find((e: { id: string }) => e.id === emp1Id);
        expect(emp1.piiRedacted).toBe(true);
        for (const omittedKey of [
          'nidNumber',
          'etin',
          'basicSalaryPoisha',
          'basicSalaryBdt',
          'hraPoisha',
          'hraBdt',
          'medicalPoisha',
          'medicalBdt',
          'conveyancePoisha',
          'conveyanceBdt',
          'bankName',
          'bankAccountNumber',
          'bankRoutingNumber',
          'mfsNumber',
        ]) {
          expect(emp1, `${roleName} employee list leaked ${omittedKey}`).not.toHaveProperty(omittedKey);
        }
        const listSerialized = JSON.stringify(listRes.json());
        for (const secret of sensitiveTokens) {
          expect(listSerialized, `${roleName} list leaked ${secret}`).not.toContain(secret);
        }

        const detailRes = await authed(
          app,
          cookies,
          'GET',
          `/api/v1/companies/${companyId}/payroll/employees/${emp1Id}`,
        );
        expect(detailRes.statusCode).toBe(200);
        expect(detailRes.json().employee.piiRedacted).toBe(true);
        expect(detailRes.json().employee).not.toHaveProperty('basicSalaryPoisha');
        expect(detailRes.json().employee).not.toHaveProperty('bankAccountNumber');
        expect(detailRes.json().employee).not.toHaveProperty('etin');
        expect(detailRes.json().employee).not.toHaveProperty('nidNumber');

        const runsRes = await authed(app, cookies, 'GET', `/api/v1/companies/${companyId}/payroll/runs`);
        expect(runsRes.statusCode).toBe(200);
        expect(runsRes.json().runs[0].netPayablePoisha).toBe('17450000');

        const runDetailRes = await authed(
          app,
          cookies,
          'GET',
          `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}`,
        );
        expect(runDetailRes.statusCode).toBe(200);
        expect(runDetailRes.json().run.netPayablePoisha).toBe('17450000');
        const line1 = runDetailRes.json().run.lines.find((l: { employeeId: string }) => l.employeeId === emp1Id);
        expect(line1.piiRedacted).toBe(true);
        for (const omittedLineKey of [
          'bankName',
          'bankAccountNumber',
          'bankRoutingNumber',
          'mfsNumber',
          'etin',
          'basicPoisha',
          'hraPoisha',
          'medicalPoisha',
          'conveyancePoisha',
          'otAmountPoisha',
          'festivalBonusPoisha',
          'grossPayPoisha',
          'pfEmployeePoisha',
          'pfEmployerPoisha',
          'tdsPoisha',
          'netPayPoisha',
        ]) {
          expect(line1, `${roleName} run line leaked ${omittedLineKey}`).not.toHaveProperty(omittedLineKey);
        }
        const runSerialized = JSON.stringify(runDetailRes.json());
        for (const secret of sensitiveTokens) {
          expect(runSerialized, `${roleName} run detail leaked ${secret}`).not.toContain(secret);
        }

        // Denied all sensitive bank/MFS exports (403).
        for (const exportSuffix of ['beftn-128', 'beftn-csv', 'mfs-csv?provider=BKASH', 'mfs-csv?provider=NAGAD']) {
          const expRes = await authed(
            app,
            cookies,
            'GET',
            `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}/export/${exportSuffix}`,
          );
          expect(expRes.statusCode, `${roleName} ${exportSuffix}`).toBe(403);
        }

        // Denied employee create/edit and payroll draft calculation (403).
        const createRes = await authed(app, cookies, 'POST', `/api/v1/companies/${companyId}/payroll/employees`, {
          employeeCode: 'EMP-FORBID',
          nameEn: 'Forbidden Worker',
          workerClassification: 'PERMANENT',
          joiningDate: '2026-10-01',
          basicSalaryPoisha: '1000000',
          hraPoisha: '500000',
          medicalPoisha: '100000',
          conveyancePoisha: '100000',
        });
        expect(createRes.statusCode, `${roleName} create employee`).toBe(403);

        const draftRes = await authed(app, cookies, 'POST', `/api/v1/companies/${companyId}/payroll/runs`, {
          periodId: targetPeriod.id,
          batchDate: targetPeriod.endDate,
        });
        expect(draftRes.statusCode, `${roleName} compute payroll draft`).toBe(403);
      }

      // 3. OPERATOR is denied all payroll reads and exports (403).
      for (const opUrl of [
        `/api/v1/companies/${companyId}/payroll/employees`,
        `/api/v1/companies/${companyId}/payroll/employees/${emp1Id}`,
        `/api/v1/companies/${companyId}/payroll/runs`,
        `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}`,
        `/api/v1/companies/${companyId}/payroll/runs/${payrollRunId}/export/beftn-128`,
      ]) {
        const res = await authed(app, operatorCookies, 'GET', opUrl);
        expect(res.statusCode, `OPERATOR ${opUrl}`).toBe(403);
      }

      // 4. General ACCOUNTANT can still post an APPROVED payroll run to GL for a fresh period!
      const novPeriod =
        periods.find((p) => p.code.includes('2026-11') || p.startDate.includes('2026-11')) ?? periods[4]!;
      const novDraftRes = await authed(app, payrollOpCookies, 'POST', `/api/v1/companies/${companyId}/payroll/runs`, {
        periodId: novPeriod.id,
        batchDate: novPeriod.endDate,
      });
      expect(novDraftRes.statusCode, novDraftRes.body).toBe(201);
      const novRunId = novDraftRes.json().run.id as string;

      const novApproveRes = await authed(
        app,
        controllerCookies,
        'POST',
        `/api/v1/companies/${companyId}/payroll/runs/${novRunId}/approve`,
      );
      expect(novApproveRes.statusCode, novApproveRes.body).toBe(200);

      const novPostByAccountant = await authed(
        app,
        accountantCookies,
        'POST',
        `/api/v1/companies/${companyId}/payroll/runs/${novRunId}/post`,
      );
      expect(novPostByAccountant.statusCode, novPostByAccountant.body).toBe(200);

      // 5. Shadow comparison verification on payroll permissions & field redaction.
      const shadow = comparePayrollShadow();
      expect(shadow.byRole.ACCOUNTANT.bankExportChangedFromAllowToDeny).toBe(true);
      expect(shadow.byRole.AUDITOR.bankExportChangedFromAllowToDeny).toBe(true);
      expect(shadow.byRole.ACCOUNTANT.redactedFields.length).toBeGreaterThanOrEqual(10);
      expect(shadow.byRole.AUDITOR.redactedFields.length).toBeGreaterThanOrEqual(10);
      expect(shadow.byRole.PAYROLL_OPERATOR.canManagePayroll).toBe(true);
      expect(shadow.byRole.PAYROLL_OPERATOR.canExportBankFiles).toBe(true);
      expect(shadow.byRole.PAYROLL_OPERATOR.canPostToGl).toBe(false);

      // 6. Statutory exports (Section 177 Schedule A + 9-tab Audit Pack Tab 7) redact employee PII
      //    when called without VIEW_PAYROLL_PII, while preserving aggregate TDS totals and vendor lines.
      const acctSection177Get = await authed(
        app,
        accountantCookies,
        'GET',
        `/api/v1/companies/${companyId}/reports/withholding/section177?period=${targetPeriod.code}`,
      );
      expect(acctSection177Get.statusCode, acctSection177Get.body).toBe(200);
      const acctReturn = acctSection177Get.json().return;
      expect(acctReturn.schedulesSummary.SCHEDULE_A.tdsPoisha).toBe('350000');
      const acctSchedA = acctReturn.lines.filter((l: { schedule: string }) => l.schedule === 'SCHEDULE_A');
      expect(acctSchedA.length).toBeGreaterThan(0);
      const acctSchedASerialized = JSON.stringify(acctSchedA);
      for (const secretPii of ['Karim Rahman', 'Sadia Akhter', '123456789012', '987654321098', '250000', '100000']) {
        expect(acctSchedASerialized, `ACCOUNTANT Section177 leaked ${secretPii}`).not.toContain(secretPii);
      }

      const audSection177Export = await authed(
        app,
        auditorCookies,
        'GET',
        `/api/v1/companies/${companyId}/reports/withholding/section177/${acctReturn.id}/export`,
      );
      expect(audSection177Export.statusCode).toBe(200);
      const sec177Wb = new ExcelJS.Workbook();
      await sec177Wb.xlsx.load(audSection177Export.rawPayload as unknown as ArrayBuffer);
      const schedASheet = sec177Wb.getWorksheet('Schedule A - Salaries');
      expect(schedASheet).toBeDefined();
      const schedASheetRows: string[] = [];
      schedASheet?.eachRow((row) => schedASheetRows.push(JSON.stringify(row.values)));
      const schedASheetText = schedASheetRows.join('\n');
      expect(schedASheetText).toContain('PII Redacted');
      for (const secretPii of ['Karim Rahman', 'Sadia Akhter', '123456789012', '987654321098']) {
        expect(schedASheetText, `AUDITOR Section177 xlsx leaked ${secretPii}`).not.toContain(secretPii);
      }

      const summarySheet = sec177Wb.getWorksheet('Summary');
      expect(summarySheet).toBeDefined();
      const totalRowValues = summarySheet?.getRow(10).values as unknown[];
      const expectedTotalCount =
        (acctReturn.schedulesSummary.SCHEDULE_A.count as number) +
        (acctReturn.schedulesSummary.SCHEDULE_B.count as number) +
        (acctReturn.schedulesSummary.SCHEDULE_C.count as number) +
        (acctReturn.schedulesSummary.SCHEDULE_D.count as number);
      expect(totalRowValues?.[3]).toBe(expectedTotalCount);

      // ACCOUNTANT calling verify & submit on Section 177 (prepared by ownerId) must also receive redacted SCHEDULE_A lines.
      const acctVerifyRes = await authed(
        app,
        accountantCookies,
        'POST',
        `/api/v1/companies/${companyId}/reports/withholding/section177/${acctReturn.id}/verify`,
      );
      expect(acctVerifyRes.statusCode, acctVerifyRes.body).toBe(200);
      const acctVerifiedSchedA = acctVerifyRes
        .json()
        .return.lines.filter((l: { schedule: string }) => l.schedule === 'SCHEDULE_A');
      expect(acctVerifiedSchedA.length).toBeGreaterThan(0);
      expect(acctVerifiedSchedA.every((l: { partyTin: string }) => l.partyTin === 'REDACTED')).toBe(true);
      const acctVerifySerialized = JSON.stringify(acctVerifiedSchedA);
      for (const secretPii of ['Karim Rahman', 'Sadia Akhter', '123456789012', '987654321098', '250000', '100000']) {
        expect(acctVerifySerialized, `ACCOUNTANT Section177 verify leaked ${secretPii}`).not.toContain(secretPii);
      }

      const acctSubmitRes = await authed(
        app,
        accountantCookies,
        'POST',
        `/api/v1/companies/${companyId}/reports/withholding/section177/${acctReturn.id}/submit`,
        { submissionAckNumber: 'NBR-ACK-177-TEN002' },
      );
      expect(acctSubmitRes.statusCode, acctSubmitRes.body).toBe(200);
      const acctSubmittedSchedA = acctSubmitRes
        .json()
        .return.lines.filter((l: { schedule: string }) => l.schedule === 'SCHEDULE_A');
      expect(acctSubmittedSchedA.length).toBeGreaterThan(0);
      expect(acctSubmittedSchedA.every((l: { partyTin: string }) => l.partyTin === 'REDACTED')).toBe(true);
      const acctSubmitSerialized = JSON.stringify(acctSubmittedSchedA);
      for (const secretPii of ['Karim Rahman', 'Sadia Akhter', '123456789012', '987654321098', '250000', '100000']) {
        expect(acctSubmitSerialized, `ACCOUNTANT Section177 submit leaked ${secretPii}`).not.toContain(secretPii);
      }

      // Authorised CONTROLLER (with VIEW_PAYROLL_PII) generating/verifying a return gets unredacted SCHEDULE_A rows.
      const novGenByAcct = await authed(
        app,
        accountantCookies,
        'POST',
        `/api/v1/companies/${companyId}/reports/withholding/section177/generate`,
        { taxYear: '2026-2027', taxPeriod: novPeriod.code.slice(0, 7) },
      );
      expect(novGenByAcct.statusCode, novGenByAcct.body).toBe(201);
      const novRetId = novGenByAcct.json().return.id as string;
      const novAcctSchedA = JSON.stringify(
        novGenByAcct.json().return.lines.filter((l: { schedule: string }) => l.schedule === 'SCHEDULE_A'),
      );
      for (const secretPii of ['Karim Rahman', 'Sadia Akhter', '123456789012', '987654321098']) {
        expect(novAcctSchedA, `ACCOUNTANT Section177 generate leaked ${secretPii}`).not.toContain(secretPii);
      }

      const ctrlVerifyNov = await authed(
        app,
        controllerCookies,
        'POST',
        `/api/v1/companies/${companyId}/reports/withholding/section177/${novRetId}/verify`,
      );
      expect(ctrlVerifyNov.statusCode, ctrlVerifyNov.body).toBe(200);
      expect(
        ctrlVerifyNov
          .json()
          .return.lines.some(
            (l: { partyName: string; partyTin: string | null }) =>
              l.partyName === 'Karim Rahman' && l.partyTin === '123456789012',
          ),
      ).toBe(true);

      const anomSheet = sec177Wb.getWorksheet('Compliance & Anomalies');
      const anomSheetRows: string[] = [];
      anomSheet?.eachRow((row) => anomSheetRows.push(JSON.stringify(row.values)));
      const anomSheetText = anomSheetRows.join('\n');
      for (const secretPii of ['Karim Rahman', 'Sadia Akhter', '123456789012', '987654321098']) {
        expect(anomSheetText, `AUDITOR Section177 anomalies leaked ${secretPii}`).not.toContain(secretPii);
      }

      const audAuditPackRes = await authed(
        app,
        auditorCookies,
        'GET',
        `/api/v1/companies/${companyId}/reports/audit-pack/${_fiscalYearId}`,
      );
      expect(audAuditPackRes.statusCode, audAuditPackRes.body).toBe(200);
      const auditPackWb = new ExcelJS.Workbook();
      await auditPackWb.xlsx.load(audAuditPackRes.rawPayload as unknown as ArrayBuffer);
      const whtSheet = auditPackWb.getWorksheet('Section 177 WHT Schedule');
      expect(whtSheet).toBeDefined();
      const whtSheetRows: string[] = [];
      whtSheet?.eachRow((row) => whtSheetRows.push(JSON.stringify(row.values)));
      const whtSheetText = whtSheetRows.join('\n');
      expect(whtSheetText).toContain('PAYROLL_POSTED');
      expect(whtSheetText).toContain('PII Redacted');
      for (const secretPii of ['Karim Rahman', 'Sadia Akhter', '123456789012', '987654321098']) {
        expect(whtSheetText, `AUDITOR audit-pack Tab 7 leaked ${secretPii}`).not.toContain(secretPii);
      }

      // Authorised OWNER with VIEW_PAYROLL_PII still gets full employee-level Section 177 lines.
      const ownerSection177Get = await authed(
        app,
        ownerCookies,
        'GET',
        `/api/v1/companies/${companyId}/reports/withholding/section177?period=${targetPeriod.code}`,
      );
      expect(ownerSection177Get.statusCode).toBe(200);
      expect(
        ownerSection177Get
          .json()
          .return.lines.some(
            (l: { partyName: string; partyTin: string | null }) =>
              l.partyName === 'Karim Rahman' && l.partyTin === '123456789012',
          ),
      ).toBe(true);
    });

    async function setupIsolatedCompany(label: string, includeNextFy = false) {
      const coRes = await authed(app, ownerCookies, 'POST', `/api/v1/organisations/${organisationId}/companies`, {
        legalName: `Card06 ${label} ${randomUUID().slice(0, 6)}`,
        tradeName: label,
        ...COMPANY_PROFILE,
      });
      expect(coRes.statusCode, coRes.body).toBe(201);
      const coId = coRes.json().company.id as string;

      const memRes = await database.pool.query<{ id: string }>(
        `SELECT id FROM memberships WHERE organisation_id = $1 AND user_id = $2`,
        [organisationId, controllerId],
      );
      await seedCompanyMembership(database.pool, organisationId, coId, memRes.rows[0]!.id);

      const fy1 = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/fiscal-years`, {
        startDate: '2026-07-01',
        endDate: '2027-06-30',
      });
      expect(fy1.statusCode, fy1.body).toBe(201);
      const fyPeriods: Array<{ id: string; code: string; startDate: string; endDate: string }> = [
        ...(fy1.json().fiscalYear.periods as Array<{ id: string; code: string; startDate: string; endDate: string }>),
      ];

      if (includeNextFy) {
        const fy2 = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/fiscal-years`, {
          startDate: '2027-07-01',
          endDate: '2028-06-30',
        });
        expect(fy2.statusCode, fy2.body).toBe(201);
        fyPeriods.push(
          ...(fy2.json().fiscalYear.periods as Array<{ id: string; code: string; startDate: string; endDate: string }>),
        );
      }

      return { coId, fiscalYearId: fy1.json().fiscalYear.id as string, fyPeriods };
    }

    it('FIN-02/FLOW-006: excludes future joiners and separated staff, enforces batchDate in period, prorates mid-period employees, and applies effective-dated tax rules', async () => {
      const { coId, fyPeriods } = await setupIsolatedCompany('EligibilityProration', true);
      const novPeriod = fyPeriods.find((p) => p.code.startsWith('2026-11'))!;
      const decPeriod = fyPeriods.find((p) => p.code.startsWith('2026-12'))!;
      const jul2027Period = fyPeriods.find((p) => p.code.startsWith('2027-07'))!;

      // separationDate < joiningDate rejected cleanly
      const badSep = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/employees`, {
        employeeCode: 'EMP-BAD-SEP',
        nameEn: 'Invalid Exit',
        workerClassification: 'PERMANENT',
        joiningDate: '2026-11-15',
        separationDate: '2026-11-10',
        basicSalaryPoisha: '1000000',
        hraPoisha: '0',
        medicalPoisha: '0',
        conveyancePoisha: '0',
        pfEnrolled: false,
      });
      expect(badSep.statusCode).toBe(400);

      // Employee A: 10,000 BDT, joined 2026-10-01
      const empARes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/employees`, {
        employeeCode: 'EMP-ELIG-A',
        nameEn: 'Active Employee',
        workerClassification: 'PERMANENT',
        joiningDate: '2026-10-01',
        basicSalaryPoisha: '1000000',
        hraPoisha: '0',
        medicalPoisha: '0',
        conveyancePoisha: '0',
        pfEnrolled: false,
        paymentChannel: 'CASH',
      });
      expect(empARes.statusCode, empARes.body).toBe(201);

      // Employee B: 40,000 BDT, joins 2026-12-01 (future relative to Nov!)
      const empBRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/employees`, {
        employeeCode: 'EMP-ELIG-B',
        nameEn: 'Future Joiner',
        workerClassification: 'PERMANENT',
        joiningDate: '2026-12-01',
        basicSalaryPoisha: '4000000',
        hraPoisha: '0',
        medicalPoisha: '0',
        conveyancePoisha: '0',
        pfEnrolled: false,
        paymentChannel: 'CASH',
      });
      expect(empBRes.statusCode, empBRes.body).toBe(201);

      // Batch date outside November period rejected
      const badBatchRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/runs`, {
        periodId: novPeriod.id,
        batchDate: '2026-12-05',
      });
      expect(badBatchRes.statusCode).toBe(400);
      expect(badBatchRes.json().code).toBe('PAYROLL_BATCH_DATE_OUTSIDE_PERIOD');

      // Invalid calendar rollover date (Feb 31) rejected with 400 instead of silent JS date rollover / PG 500
      const febPeriodCal = fyPeriods.find((p) => p.code.startsWith('2027-02'))!;
      const invalidCalDate = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/runs`, {
        periodId: febPeriodCal.id,
        batchDate: '2027-02-31',
      });
      expect(invalidCalDate.statusCode).toBe(400);
      expect(invalidCalDate.json().code).toBe('INVALID_DATE_FORMAT');

      // November run includes ONLY Emp A (10,000.00 BDT), NOT Emp B (40,000.00 BDT)
      const novDraft = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/runs`, {
        periodId: novPeriod.id,
        batchDate: novPeriod.endDate,
      });
      expect(novDraft.statusCode, novDraft.body).toBe(201);
      expect(novDraft.json().run.linesCount).toBe(1);
      expect(novDraft.json().run.totalGrossPoisha).toBe('1000000');
      expect(novDraft.json().run.taxRuleVersion).toBe('bd-ita-2023-fa-2024');
      expect(novDraft.json().run.lines[0].employeeCode).toBe('EMP-ELIG-A');

      // December run includes both Emp A and Emp B (50,000.00 BDT)
      const decDraft = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/runs`, {
        periodId: decPeriod.id,
        batchDate: decPeriod.endDate,
      });
      expect(decDraft.statusCode, decDraft.body).toBe(201);
      expect(decDraft.json().run.linesCount).toBe(2);
      expect(decDraft.json().run.totalGrossPoisha).toBe('5000000');

      // Company 2: Mid-period joiner (15/30), mid-period leaver (15/30), prior-period leaver (excluded), and effective-dated tax rule change
      const { coId: co2Id, fyPeriods: fy2Periods } = await setupIsolatedCompany('ProrationTaxRules', true);
      const co2Nov = fy2Periods.find((p) => p.code.startsWith('2026-11'))!;
      const co2Jul27 = fy2Periods.find((p) => p.code.startsWith('2027-07'))!;

      // Prior leaver (separated 2026-10-31) -> excluded from Nov
      await authed(app, ownerCookies, 'POST', `/api/v1/companies/${co2Id}/payroll/employees`, {
        employeeCode: 'EMP-EX-OCT',
        nameEn: 'Left In Oct',
        workerClassification: 'PERMANENT',
        joiningDate: '2026-01-01',
        separationDate: '2026-10-31',
        basicSalaryPoisha: '6000000',
        hraPoisha: '0',
        medicalPoisha: '0',
        conveyancePoisha: '0',
        pfEnrolled: false,
      });

      // Mid-period joiner: joined 2026-11-16 (15 of 30 days), monthly gross 60,000 BDT (6,000,000 poisha) -> 3,000,000 poisha
      await authed(app, ownerCookies, 'POST', `/api/v1/companies/${co2Id}/payroll/employees`, {
        employeeCode: 'EMP-JOIN-16',
        nameEn: 'Mid Nov Joiner',
        workerClassification: 'PERMANENT',
        joiningDate: '2026-11-16',
        basicSalaryPoisha: '6000000',
        hraPoisha: '0',
        medicalPoisha: '0',
        conveyancePoisha: '0',
        pfEnrolled: false,
      });

      // Mid-period leaver (marked TERMINATED with separationDate 2026-11-15 -> 15 of 30 days)
      const leaverRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${co2Id}/payroll/employees`, {
        employeeCode: 'EMP-EXIT-15',
        nameEn: 'Mid Nov Exit',
        workerClassification: 'PERMANENT',
        joiningDate: '2026-01-01',
        separationDate: '2026-11-15',
        basicSalaryPoisha: '8000000',
        hraPoisha: '0',
        medicalPoisha: '0',
        conveyancePoisha: '0',
        pfEnrolled: false,
      });
      await authed(
        app,
        ownerCookies,
        'PATCH',
        `/api/v1/companies/${co2Id}/payroll/employees/${leaverRes.json().employee.id}`,
        {
          status: 'TERMINATED',
        },
      );

      const co2NovDraft = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${co2Id}/payroll/runs`, {
        periodId: co2Nov.id,
        batchDate: co2Nov.endDate,
      });
      expect(co2NovDraft.statusCode, co2NovDraft.body).toBe(201);
      const co2Lines = co2NovDraft.json().run.lines;
      expect(co2Lines).toHaveLength(2);
      const joinLine = co2Lines.find((l: any) => l.employeeCode === 'EMP-JOIN-16');
      const exitLine = co2Lines.find((l: any) => l.employeeCode === 'EMP-EXIT-15');
      expect(joinLine.periodDays).toBe(30);
      expect(joinLine.eligibleDays).toBe(15);
      expect(joinLine.grossPayPoisha).toBe('3000000');
      expect(exitLine.periodDays).toBe(30);
      expect(exitLine.eligibleDays).toBe(15);
      expect(exitLine.grossPayPoisha).toBe('4000000');

      // Insert future FY 2027-28 company-scoped tax rule effective 2027-07-01 with higher 0% slab (600,000 BDT) -> lower TDS
      await database.pool.query(
        `INSERT INTO payroll_tax_rule_versions (
           company_id, version_code, effective_from, effective_to, exemption_cap_poisha,
           category_thresholds_json, slabs_json, statutory_reference
         ) VALUES (
           $1, 'bd-fy2027-custom', '2027-07-01', NULL, 60000000,
           '{"GENERAL":"60000000","FEMALE_OR_SENIOR":"60000000","DISABLED":"60000000","THIRD_GENDER":"60000000","FREEDOM_FIGHTER":"60000000"}'::jsonb,
           '[{"slabOrder":1,"minAnnualPoisha":"0","maxAnnualPoisha":"60000000","rateBps":0},{"slabOrder":2,"minAnnualPoisha":"60000000","maxAnnualPoisha":null,"rateBps":1000}]'::jsonb,
           'Finance Act 2027 Override'
         )`,
        [co2Id],
      );
      const rulesListRes = await authed(app, ownerCookies, 'GET', `/api/v1/companies/${co2Id}/payroll/tax-rules`);
      expect(rulesListRes.statusCode).toBe(200);
      expect(rulesListRes.json().taxRules.some((r: any) => r.versionCode === 'bd-fy2027-custom')).toBe(true);

      // Re-run Nov 2026 still resolves 'bd-ita-2023-fa-2024', whereas Jul 2027 resolves 'bd-fy2027-custom' (zero TDS on 60,000/mo since annualised 720k - 1/3 exemption 240k = 480k <= 600k 0% band)
      const julDraft = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${co2Id}/payroll/runs`, {
        periodId: co2Jul27.id,
        batchDate: co2Jul27.endDate,
      });
      expect(julDraft.statusCode, julDraft.body).toBe(201);
      expect(julDraft.json().run.taxRuleVersion).toBe('bd-fy2027-custom');
      expect(julDraft.json().run.lines).toHaveLength(1);
      expect(julDraft.json().run.lines[0].employeeCode).toBe('EMP-JOIN-16');
      expect(julDraft.json().run.lines[0].tdsPoisha).toBe('0');
      expect(jul2027Period.id).toBeDefined();
    });

    it('FLOW-003: freezes beneficiary payout snapshots at approval, keeps exports byte-identical after master edits, and gates historic runs', async () => {
      const { coId, fiscalYearId, fyPeriods } = await setupIsolatedCompany('SnapshotFlow003');
      const octPeriod = fyPeriods.find((p) => p.code.startsWith('2026-10'))!;
      const novPeriod = fyPeriods.find((p) => p.code.startsWith('2026-11'))!;

      const e1 = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/employees`, {
        employeeCode: 'SNAP-001',
        nameEn: 'Original Bank Name',
        etin: '111122223333',
        workerClassification: 'PERMANENT',
        joiningDate: '2026-01-01',
        basicSalaryPoisha: '5000000',
        hraPoisha: '2500000',
        medicalPoisha: '500000',
        conveyancePoisha: '500000',
        pfEnrolled: true,
        paymentChannel: 'BANK',
        bankName: 'Original Bank Ltd',
        bankAccountNumber: '1000200030004001',
        bankRoutingNumber: '060261726',
      });
      const e2 = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/employees`, {
        employeeCode: 'SNAP-002',
        nameEn: 'Original bKash Name',
        workerClassification: 'PERMANENT',
        joiningDate: '2026-01-01',
        basicSalaryPoisha: '2000000',
        hraPoisha: '1000000',
        medicalPoisha: '0',
        conveyancePoisha: '0',
        pfEnrolled: false,
        paymentChannel: 'BKASH',
        mfsNumber: '01711000111',
      });
      expect(e1.statusCode).toBe(201);
      expect(e2.statusCode).toBe(201);
      const emp1 = e1.json().employee.id as string;
      const emp2 = e2.json().employee.id as string;

      // 1. Draft & Approve October run
      const octDraft = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/runs`, {
        periodId: octPeriod.id,
        batchDate: octPeriod.endDate,
      });
      expect(octDraft.statusCode).toBe(201);
      const runId = octDraft.json().run.id as string;

      const appRes = await authed(
        app,
        controllerCookies,
        'POST',
        `/api/v1/companies/${coId}/payroll/runs/${runId}/approve`,
      );
      expect(appRes.statusCode, appRes.body).toBe(200);
      expect(appRes.json().run.payoutSnapshotStatus).toBe('FROZEN');
      expect(appRes.json().run.payoutSnapshotHash).toEqual(expect.any(String));

      const pre128 = (
        await authed(app, ownerCookies, 'GET', `/api/v1/companies/${coId}/payroll/runs/${runId}/export/beftn-128`)
      ).body;
      const preCsv = (
        await authed(app, ownerCookies, 'GET', `/api/v1/companies/${coId}/payroll/runs/${runId}/export/beftn-csv`)
      ).body;
      const preMfs = (
        await authed(
          app,
          ownerCookies,
          'GET',
          `/api/v1/companies/${coId}/payroll/runs/${runId}/export/mfs-csv?provider=BKASH`,
        )
      ).body;

      // Mutate employee master AFTER approval (bank account, routing, e-TIN, name, MFS number, and even channel!)
      await authed(app, ownerCookies, 'PATCH', `/api/v1/companies/${coId}/payroll/employees/${emp1}`, {
        nameEn: 'Tampered Bank Name',
        etin: '999988887777',
        bankName: 'Tampered Bank',
        bankAccountNumber: '9999000099990000',
        bankRoutingNumber: '099999999',
        paymentChannel: 'CASH',
      });
      await authed(app, ownerCookies, 'PATCH', `/api/v1/companies/${coId}/payroll/employees/${emp2}`, {
        nameEn: 'Tampered MFS Name',
        mfsNumber: '01899999999',
      });

      const post128 = (
        await authed(app, ownerCookies, 'GET', `/api/v1/companies/${coId}/payroll/runs/${runId}/export/beftn-128`)
      ).body;
      const postCsv = (
        await authed(app, ownerCookies, 'GET', `/api/v1/companies/${coId}/payroll/runs/${runId}/export/beftn-csv`)
      ).body;
      const postMfs = (
        await authed(
          app,
          ownerCookies,
          'GET',
          `/api/v1/companies/${coId}/payroll/runs/${runId}/export/mfs-csv?provider=BKASH`,
        )
      ).body;

      expect(post128).toBe(pre128);
      expect(postCsv).toBe(preCsv);
      expect(postMfs).toBe(preMfs);
      expect(postCsv).toContain('Original Bank Name');
      expect(postCsv).toContain('1000200030004001');
      expect(postMfs).toContain('01711000111');
      expect(postCsv).not.toContain('Tampered');

      // Post Oct and verify Section 177 SCHED_A_SALARY also shows frozen employee details
      const postOctRes = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/payroll/runs/${runId}/post`,
      );
      expect(postOctRes.statusCode, postOctRes.body).toBe(200);
      const sec177Res = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/reports/withholding/section177/generate`,
        { taxYear: '2026-2027', taxPeriod: octPeriod.code.slice(0, 7) },
      );
      expect(sec177Res.statusCode, sec177Res.body).toBe(201);
      expect(
        sec177Res
          .json()
          .return.lines.some((l: any) => l.partyName === 'Original Bank Name' && l.partyTin === '111122223333'),
      ).toBe(true);

      // Verify GET /payroll/runs/:runId AND Audit Pack Tab 7 ('Section 177 WHT Schedule') also read frozen snapshot
      const fetchedRun = await authed(app, ownerCookies, 'GET', `/api/v1/companies/${coId}/payroll/runs/${runId}`);
      expect(fetchedRun.statusCode).toBe(200);
      const frozenSnap1 = fetchedRun.json().run.lines.find((l: any) => l.employeeId === emp1);
      expect(frozenSnap1.employeeNameEn).toBe('Original Bank Name');
      expect(frozenSnap1.paymentChannel).toBe('BANK');
      expect(frozenSnap1.bankAccountNumber).toBe('1000200030004001');

      const auditPackRes = await authed(
        app,
        ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/audit-pack/${fiscalYearId}`,
      );
      expect(auditPackRes.statusCode, auditPackRes.body).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(auditPackRes.rawPayload as unknown as ArrayBuffer);
      const tab7 = wb.getWorksheet('Section 177 WHT Schedule');
      expect(tab7).toBeDefined();
      const tab7Rows: string[] = [];
      tab7?.eachRow((r) => tab7Rows.push(JSON.stringify(r.values)));
      const tab7Text = tab7Rows.join('\n');
      expect(tab7Text).toContain('Original Bank Name');
      expect(tab7Text).toContain('111122223333');
      expect(tab7Text).not.toContain('Tampered Bank Name');
      expect(tab7Text).not.toContain('999988887777');

      // Verify disbursement still routes emp1 using frozen BANK channel even though master is now CASH
      const cashGl = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/accounts`, {
        code: '1191',
        nameEn: 'Cash Test GL',
        accountType: 'ASSET',
        subCategory: 'CURRENT_ASSET',
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger: 'BANK_MFS',
        taxMapping: {},
        isActive: true,
      });
      const cashBa = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/bank-accounts`, {
        name: 'Cash Account',
        kind: 'CASH',
        glAccountId: cashGl.json().account.id,
        openingBalance: '0.00',
      });
      expect(cashBa.statusCode, cashBa.body).toBe(201);
      const bankGl2 = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/accounts`, {
        code: '1192',
        nameEn: 'Bank Test GL',
        accountType: 'ASSET',
        subCategory: 'CURRENT_ASSET',
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger: 'BANK_MFS',
        taxMapping: {},
        isActive: true,
      });
      const bankBa2 = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/bank-accounts`, {
        name: 'Bank Account',
        kind: 'BANK',
        provider: 'BRAC Bank',
        maskedNumber: '****1192',
        glAccountId: bankGl2.json().account.id,
        openingBalance: '0.00',
      });
      expect(bankBa2.statusCode, bankBa2.body).toBe(201);
      const bkashGl2 = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/accounts`, {
        code: '1193',
        nameEn: 'bKash Test GL',
        accountType: 'ASSET',
        subCategory: 'CURRENT_ASSET',
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger: 'BANK_MFS',
        taxMapping: {},
        isActive: true,
      });
      const bkashBa2 = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/bank-accounts`, {
        name: 'bKash Account',
        kind: 'MFS',
        provider: 'bKash',
        maskedNumber: '****1193',
        glAccountId: bkashGl2.json().account.id,
        openingBalance: '0.00',
      });
      expect(bkashBa2.statusCode, bkashBa2.body).toBe(201);

      const cashReject = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/payroll/runs/${runId}/disburse`,
        {
          settlements: [
            { paymentChannel: 'CASH', bankAccountId: cashBa.json().bankAccount.id, settlementDate: octPeriod.endDate },
            {
              paymentChannel: 'BKASH',
              bankAccountId: bkashBa2.json().bankAccount.id,
              settlementDate: octPeriod.endDate,
            },
          ],
        },
      );
      expect(cashReject.statusCode).toBe(400);
      expect(cashReject.json().code).toBe('PAYROLL_CHANNEL_NOT_IN_RUN');

      const frozenDisb = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/payroll/runs/${runId}/disburse`,
        {
          settlements: [
            { paymentChannel: 'BANK', bankAccountId: bankBa2.json().bankAccount.id, settlementDate: octPeriod.endDate },
            {
              paymentChannel: 'BKASH',
              bankAccountId: bkashBa2.json().bankAccount.id,
              settlementDate: octPeriod.endDate,
            },
          ],
        },
      );
      expect(frozenDisb.statusCode, frozenDisb.body).toBe(200);
      expect(frozenDisb.json().run.status).toBe('DISBURSED');

      // 2. Overwriting an unposted APPROVED draft resets approval & snapshot and blocks posting until re-approved
      const novDraft = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/runs`, {
        periodId: novPeriod.id,
        batchDate: novPeriod.endDate,
      });
      const novRunId = novDraft.json().run.id as string;
      const novApp = await authed(
        app,
        controllerCookies,
        'POST',
        `/api/v1/companies/${coId}/payroll/runs/${novRunId}/approve`,
      );
      expect(novApp.json().run.payoutSnapshotStatus).toBe('FROZEN');

      const novRedraft = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/runs`, {
        periodId: novPeriod.id,
        batchDate: novPeriod.endDate,
      });
      expect(novRedraft.statusCode).toBe(201);
      expect(novRedraft.json().run.status).toBe('DRAFT');
      expect(novRedraft.json().run.payoutSnapshotStatus).toBe('UNFROZEN');
      expect(novRedraft.json().run.approvedBy).toBeNull();
      const premPost = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/payroll/runs/${novRunId}/post`,
      );
      expect(premPost.statusCode).toBe(409);

      // 3. Historic unknown guard blocks exports until independent checker acknowledges
      await authed(app, controllerCookies, 'POST', `/api/v1/companies/${coId}/payroll/runs/${novRunId}/approve`);
      await database.pool.query(
        `UPDATE payroll_runs
            SET payout_snapshot_status = 'HISTORIC_UNKNOWN',
                payout_snapshot_frozen_at = NULL,
                payout_snapshot_hash = NULL
          WHERE company_id = $1 AND id = $2`,
        [coId, novRunId],
      );
      const blockedCsv = await authed(
        app,
        ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/payroll/runs/${novRunId}/export/mfs-csv?provider=BKASH`,
      );
      expect(blockedCsv.statusCode).toBe(409);
      expect(blockedCsv.json().code).toBe('PAYROLL_HISTORIC_SNAPSHOT_UNVERIFIED');

      // Creator cannot self-acknowledge
      const makerAck = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/payroll/runs/${novRunId}/acknowledge-historic-payout`,
        { note: 'Maker tried self-acknowledgement' },
      );
      expect(makerAck.statusCode).toBe(403);

      // Checker acknowledges -> unlocks exports
      const checkerAck = await authed(
        app,
        controllerCookies,
        'POST',
        `/api/v1/companies/${coId}/payroll/runs/${novRunId}/acknowledge-historic-payout`,
        { note: 'Verified legacy BEFTN/MFS sheets against signed register' },
      );
      expect(checkerAck.statusCode, checkerAck.body).toBe(200);
      expect(checkerAck.json().run.payoutSnapshotStatus).toBe('HISTORIC_ACKNOWLEDGED');

      const unlockedMfs = await authed(
        app,
        ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/payroll/runs/${novRunId}/export/mfs-csv?provider=BKASH`,
      );
      expect(unlockedMfs.statusCode).toBe(200);
    });

    it('FIN-03/FLOW-007: requires explicit channel funding and settlementDate, enforces closed-period and idempotency guards, and supports staggered dates', async () => {
      const { coId, fyPeriods } = await setupIsolatedCompany('ExplicitSettlement');
      const febPeriod = fyPeriods.find((p) => p.code.startsWith('2027-02'))!;
      const aprPeriod = fyPeriods.find((p) => p.code.startsWith('2027-04'))!;

      const createGlAndAccount = async (code: string, name: string, kind: 'BANK' | 'MFS', provider: string) => {
        const gl = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/accounts`, {
          code,
          nameEn: `${name} GL`,
          accountType: 'ASSET',
          subCategory: 'CURRENT_ASSET',
          ifrsCategory: 'NA_BALANCE_SHEET',
          controlSubledger: 'BANK_MFS',
          taxMapping: {},
          isActive: true,
        });
        expect(gl.statusCode, gl.body).toBe(201);
        const ba = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/bank-accounts`, {
          name,
          kind,
          provider,
          maskedNumber: `****${code}`,
          glAccountId: gl.json().account.id,
          openingBalance: '0.00',
        });
        expect(ba.statusCode, ba.body).toBe(201);
        return ba.json().bankAccount.id as string;
      };

      const bankAId = await createGlAndAccount('1181', 'Bank A Unused', 'BANK', 'City Bank');
      const bankBId = await createGlAndAccount('1182', 'Bank B Payroll', 'BANK', 'BRAC Bank');
      const bkashId = await createGlAndAccount('1183', 'bKash Payroll Wallet', 'MFS', 'bKash');

      // 70,000 BDT BANK + 30,000 BDT BKASH
      await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/employees`, {
        employeeCode: 'SET-001',
        nameEn: 'Bank Earner',
        workerClassification: 'PERMANENT',
        joiningDate: '2026-01-01',
        basicSalaryPoisha: '7000000',
        hraPoisha: '0',
        medicalPoisha: '0',
        conveyancePoisha: '0',
        pfEnrolled: false,
        paymentChannel: 'BANK',
        bankName: 'BRAC Bank',
        bankAccountNumber: '777700001111',
        bankRoutingNumber: '060261726',
      });
      await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/employees`, {
        employeeCode: 'SET-002',
        nameEn: 'bKash Earner',
        workerClassification: 'PERMANENT',
        joiningDate: '2026-01-01',
        basicSalaryPoisha: '3000000',
        hraPoisha: '0',
        medicalPoisha: '0',
        conveyancePoisha: '0',
        pfEnrolled: false,
        paymentChannel: 'BKASH',
        mfsNumber: '01755000555',
      });

      // Accrue & post February on 2027-02-28 with manual 0 TDS so net is exact 70k + 30k, then close February
      const empList = (await authed(app, ownerCookies, 'GET', `/api/v1/companies/${coId}/payroll/employees`)).json()
        .employees;
      const febZeroTds = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/runs`, {
        periodId: febPeriod.id,
        batchDate: febPeriod.endDate,
        adjustments: empList.map((e: any) => ({ employeeId: e.id, tdsPoisha: '0' })),
      });
      expect(febZeroTds.statusCode).toBe(201);
      const febRunId = febZeroTds.json().run.id as string;
      await authed(app, controllerCookies, 'POST', `/api/v1/companies/${coId}/payroll/runs/${febRunId}/approve`);
      const febPost = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/payroll/runs/${febRunId}/post`,
      );
      expect(febPost.statusCode).toBe(200);

      await database.pool.query(`UPDATE periods SET status = 'CLOSED' WHERE company_id = $1 AND id = $2`, [
        coId,
        febPeriod.id,
      ]);

      // Reject missing payload, multi-channel shorthand, channel mismatch, pre-accrual date, closed period
      const noBody = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/payroll/runs/${febRunId}/disburse`,
        {},
      );
      expect(noBody.statusCode).toBe(400);

      const shorthandMulti = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/payroll/runs/${febRunId}/disburse`,
        { bankAccountId: bankBId, settlementDate: '2027-03-05' },
      );
      expect(shorthandMulti.statusCode).toBe(422);
      expect(shorthandMulti.json().code).toBe('PAYROLL_CHANNEL_SETTLEMENTS_REQUIRED');

      const mismatchRes = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/payroll/runs/${febRunId}/disburse`,
        {
          settlements: [
            { paymentChannel: 'BANK', bankAccountId: bkashId, settlementDate: '2027-03-05' },
            { paymentChannel: 'BKASH', bankAccountId: bankBId, settlementDate: '2027-03-05' },
          ],
        },
      );
      expect(mismatchRes.statusCode).toBe(422);
      expect(mismatchRes.json().code).toBe('PAYROLL_FUNDING_CHANNEL_MISMATCH');

      const preAccrualRes = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/payroll/runs/${febRunId}/disburse`,
        {
          settlements: [
            { paymentChannel: 'BANK', bankAccountId: bankBId, settlementDate: '2027-02-27' },
            { paymentChannel: 'BKASH', bankAccountId: bkashId, settlementDate: '2027-02-27' },
          ],
        },
      );
      expect(preAccrualRes.statusCode).toBe(400);
      expect(preAccrualRes.json().code).toBe('PAYROLL_SETTLEMENT_BEFORE_ACCRUAL');

      const closedPeriodRes = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/payroll/runs/${febRunId}/disburse`,
        {
          settlements: [
            { paymentChannel: 'BANK', bankAccountId: bankBId, settlementDate: '2027-02-28' },
            { paymentChannel: 'BKASH', bankAccountId: bkashId, settlementDate: '2027-02-28' },
          ],
        },
      );
      expect(closedPeriodRes.statusCode).toBe(409);

      // Settle cleanly in open March (2027-03-05): Bank B 70k + bKash 30k; Bank A untouched!
      const settleHeaders = { ...authHeaders(ownerCookies), 'Idempotency-Key': 'card06-feb-settle-1' };
      const marSettle = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${coId}/payroll/runs/${febRunId}/disburse`,
        headers: settleHeaders,
        payload: {
          settlements: [
            {
              paymentChannel: 'BANK',
              bankAccountId: bankBId,
              settlementDate: '2027-03-05',
              evidenceReference: 'BEFTN-MAR-05',
            },
            {
              paymentChannel: 'BKASH',
              bankAccountId: bkashId,
              settlementDate: '2027-03-05',
              evidenceReference: 'BKASH-MAR-05',
            },
          ],
        },
      });
      expect(marSettle.statusCode, marSettle.body).toBe(200);
      expect(marSettle.json().run.status).toBe('DISBURSED');
      expect(marSettle.json().run.remainingPayablePoisha).toBe('0');

      // Trial balance through 2027-02-28 shows unpaid 2170 credit (100k) and zero on Bank B/bKash
      const tbFebRes = await authed(
        app,
        ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/trial-balance?from=2026-07-01&to=2027-02-28`,
      );
      expect(tbFebRes.statusCode, tbFebRes.body).toBe(200);
      const febRows = tbFebRes.json().report.trialBalance.rows as Array<{
        accountCode: string;
        closingDebitPoisha: string;
        closingCreditPoisha: string;
      }>;
      expect(febRows.find((r) => r.accountCode === '2170')?.closingCreditPoisha).toBe('10000000');
      expect(febRows.find((r) => r.accountCode === '1182')).toBeUndefined();
      expect(febRows.find((r) => r.accountCode === '1183')).toBeUndefined();

      // Trial balance through 2027-03-05 shows 2170 cleared and Bank B + bKash credited; Bank A still untouched
      const tbMarRes = await authed(
        app,
        ownerCookies,
        'GET',
        `/api/v1/companies/${coId}/reports/trial-balance?from=2026-07-01&to=2027-03-05`,
      );
      expect(tbMarRes.statusCode, tbMarRes.body).toBe(200);
      const marRows = tbMarRes.json().report.trialBalance.rows as Array<{
        accountCode: string;
        closingDebitPoisha: string;
        closingCreditPoisha: string;
        closingNetPoisha: string;
      }>;
      expect(marRows.find((r) => r.accountCode === '2170')?.closingNetPoisha).toBe('0');
      expect(marRows.find((r) => r.accountCode === '1181')).toBeUndefined();
      expect(marRows.find((r) => r.accountCode === '1182')?.closingCreditPoisha).toBe('7000000');
      expect(marRows.find((r) => r.accountCode === '1183')?.closingCreditPoisha).toBe('3000000');

      // Idempotent replay with same key & payload succeeds without extra journals
      const replayOk = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${coId}/payroll/runs/${febRunId}/disburse`,
        headers: settleHeaders,
        payload: {
          settlements: [
            {
              paymentChannel: 'BANK',
              bankAccountId: bankBId,
              settlementDate: '2027-03-05',
              evidenceReference: 'BEFTN-MAR-05',
            },
            {
              paymentChannel: 'BKASH',
              bankAccountId: bkashId,
              settlementDate: '2027-03-05',
              evidenceReference: 'BKASH-MAR-05',
            },
          ],
        },
      });
      expect(replayOk.statusCode, replayOk.body).toBe(200);
      expect(replayOk.json().run.disbursementJournalId).toBe(marSettle.json().run.disbursementJournalId);

      // Same idempotency key with conflicting payload rejected 409 IDEMPOTENCY_KEY_CONFLICT
      const conflictRes = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${coId}/payroll/runs/${febRunId}/disburse`,
        headers: settleHeaders,
        payload: {
          settlements: [
            { paymentChannel: 'BANK', bankAccountId: bankAId, settlementDate: '2027-03-06' },
            { paymentChannel: 'BKASH', bankAccountId: bkashId, settlementDate: '2027-03-06' },
          ],
        },
      });
      expect(conflictRes.statusCode).toBe(409);
      expect(conflictRes.json().code).toBe('IDEMPOTENCY_KEY_CONFLICT');

      // Staggered 2-date partial settlement on April period (accrue 2027-04-30, BANK on 2027-05-02, BKASH on 2027-05-04)
      const aprDraft = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/runs`, {
        periodId: aprPeriod.id,
        batchDate: aprPeriod.endDate,
        adjustments: empList.map((e: any) => ({ employeeId: e.id, tdsPoisha: '0' })),
      });
      const aprRunId = aprDraft.json().run.id as string;
      await authed(app, controllerCookies, 'POST', `/api/v1/companies/${coId}/payroll/runs/${aprRunId}/approve`);
      await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/runs/${aprRunId}/post`);

      const part1 = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/payroll/runs/${aprRunId}/disburse`,
        {
          settlements: [
            {
              paymentChannel: 'BANK',
              bankAccountId: bankBId,
              settlementDate: '2027-05-02',
              evidenceReference: 'PART-BANK',
            },
          ],
        },
      );
      expect(part1.statusCode, part1.body).toBe(200);
      expect(part1.json().run.status).toBe('POSTED');
      expect(part1.json().run.remainingPayablePoisha).toBe('3000000');

      const part2 = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/payroll/runs/${aprRunId}/disburse`,
        {
          settlements: [
            {
              paymentChannel: 'BKASH',
              bankAccountId: bkashId,
              settlementDate: '2027-05-04',
              evidenceReference: 'PART-BKASH',
            },
          ],
        },
      );
      expect(part2.statusCode, part2.body).toBe(200);
      expect(part2.json().run.status).toBe('DISBURSED');
      expect(part2.json().run.remainingPayablePoisha).toBe('0');
      expect(part2.json().run.disbursements).toHaveLength(2);
      const jIds = new Set(part2.json().run.disbursements.map((d: any) => d.journalId));
      expect(jIds.size).toBe(2);
    });

    it('fail-closed payroll PII: getPayrollRun defaults includeSensitivePii=false and ACCOUNTANT receives redacted PII on /post and /disburse', async () => {
      const { coId, fyPeriods } = await setupIsolatedCompany('FailClosedPii');
      const julPeriod = fyPeriods.find((p) => p.code.startsWith('2026-07'))!;
      const augPeriod = fyPeriods.find((p) => p.code.startsWith('2026-08'))!;

      const suffix = randomUUID().slice(0, 8);
      const acctEmail = `fc-acct-${suffix}@example.test`;
      const acctUserId = await seedUser(database.pool, { email: acctEmail, name: 'FailClosed Accountant' });
      const acctMemId = await seedMembership(database.pool, organisationId, acctUserId, 'ACCOUNTANT');
      await seedCompanyMembership(database.pool, organisationId, coId, acctMemId);
      const acctCookies = (await login(app, acctEmail, undefined, '127.0.9.41')).cookies;

      const glRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/accounts`, {
        code: '1191',
        nameEn: 'Payroll Bank GL',
        accountType: 'ASSET',
        subCategory: 'CURRENT_ASSET',
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger: 'BANK_MFS',
        taxMapping: {},
        isActive: true,
      });
      expect(glRes.statusCode, glRes.body).toBe(201);
      const bankRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/bank-accounts`, {
        name: 'Payroll Settlement Bank',
        kind: 'BANK',
        provider: 'BRAC Bank',
        maskedNumber: '****1191',
        glAccountId: glRes.json().account.id,
        openingBalance: '0.00',
      });
      expect(bankRes.statusCode, bankRes.body).toBe(201);
      const bankAccountId = bankRes.json().bankAccount.id as string;

      const secretBankAcc = '8899001122334455';
      const secretRouting = '060269999';
      const secretEtin = '556677889900';
      const secretNid = '1991269259999999';
      const empRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/employees`, {
        employeeCode: 'FC-001',
        nameEn: 'Confidential Earner',
        workerClassification: 'PERMANENT',
        nidNumber: secretNid,
        etin: secretEtin,
        joiningDate: '2026-01-01',
        basicSalaryPoisha: '6000000',
        hraPoisha: '1500000',
        medicalPoisha: '500000',
        conveyancePoisha: '200000',
        pfEnrolled: true,
        paymentChannel: 'BANK',
        bankName: 'BRAC Bank',
        bankAccountNumber: secretBankAcc,
        bankRoutingNumber: secretRouting,
      });
      expect(empRes.statusCode, empRes.body).toBe(201);

      const draftRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/runs`, {
        periodId: julPeriod.id,
        batchDate: julPeriod.endDate,
      });
      expect(draftRes.statusCode, draftRes.body).toBe(201);
      const runId = draftRes.json().run.id as string;

      // 1. Direct getPayrollRun without options MUST fail closed (includeSensitivePii defaults to false)
      const defaultRun = await getPayrollRun(database.pool, coId, runId);
      expect(defaultRun).not.toBeNull();
      expect(defaultRun!.lines).toHaveLength(1);
      expect(defaultRun!.lines![0]!.piiRedacted).toBe(true);
      expect(defaultRun!.lines![0]).not.toHaveProperty('bankAccountNumber');
      expect(defaultRun!.lines![0]).not.toHaveProperty('bankRoutingNumber');
      expect(defaultRun!.lines![0]).not.toHaveProperty('etin');
      expect(defaultRun!.lines![0]).not.toHaveProperty('basicPoisha');
      expect(defaultRun!.lines![0]).not.toHaveProperty('netPayPoisha');

      // 2. CONTROLLER (has APPROVE_HIGH_VALUE + VIEW_PAYROLL_PII) receives unredacted lines on /approve
      const approveRes = await authed(
        app,
        controllerCookies,
        'POST',
        `/api/v1/companies/${coId}/payroll/runs/${runId}/approve`,
      );
      expect(approveRes.statusCode, approveRes.body).toBe(200);
      expect(approveRes.json().run.lines[0].piiRedacted).toBe(false);
      expect(approveRes.json().run.lines[0].bankAccountNumber).toBe(secretBankAcc);

      const omittedPiiKeys = [
        'bankName',
        'bankAccountNumber',
        'bankRoutingNumber',
        'mfsNumber',
        'etin',
        'basicPoisha',
        'grossPayPoisha',
        'tdsPoisha',
        'netPayPoisha',
      ] as const;
      const secretValues = [secretBankAcc, secretRouting, secretEtin, secretNid] as const;
      const assertRedactedRunResponse = (label: string, payload: any) => {
        const line = payload.run.lines[0];
        expect(line.piiRedacted, `${label} piiRedacted`).toBe(true);
        for (const omittedKey of omittedPiiKeys) {
          expect(line, `${label} leaked ${omittedKey} to ACCOUNTANT`).not.toHaveProperty(omittedKey);
        }
        const serialized = JSON.stringify(payload);
        for (const secret of secretValues) {
          expect(serialized, `${label} leaked ${secret} to ACCOUNTANT`).not.toContain(secret);
        }
      };

      // 3. ACCOUNTANT (has POST_TO_GL without VIEW_PAYROLL_PII) receives redacted lines on /post and idempotent replay
      const postIdempotencyKey = `fc-post-${suffix}`;
      const postHeaders = { ...authHeaders(acctCookies), 'idempotency-key': postIdempotencyKey };
      const postRes = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${coId}/payroll/runs/${runId}/post`,
        headers: postHeaders,
      });
      expect(postRes.statusCode, postRes.body).toBe(200);
      assertRedactedRunResponse('/post', postRes.json());

      const postReplayRes = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${coId}/payroll/runs/${runId}/post`,
        headers: postHeaders,
      });
      expect(postReplayRes.statusCode, postReplayRes.body).toBe(200);
      expect(postReplayRes.json().journalId).toBe(postRes.json().journalId);
      assertRedactedRunResponse('/post idempotent replay', postReplayRes.json());

      // 4. ACCOUNTANT (has POST_TO_GL without VIEW_PAYROLL_PII) receives redacted lines on /disburse and idempotent replay
      const disburseIdempotencyKey = `fc-disb-${suffix}`;
      const disburseHeaders = { ...authHeaders(acctCookies), 'idempotency-key': disburseIdempotencyKey };
      const disbursePayload = {
        settlements: [
          {
            paymentChannel: 'BANK',
            bankAccountId,
            settlementDate: julPeriod.endDate,
            evidenceReference: 'ACCT-DISB-01',
          },
        ],
      };
      const disburseRes = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${coId}/payroll/runs/${runId}/disburse`,
        headers: disburseHeaders,
        payload: disbursePayload,
      });
      expect(disburseRes.statusCode, disburseRes.body).toBe(200);
      assertRedactedRunResponse('/disburse', disburseRes.json());

      const disburseReplayRes = await app.inject({
        method: 'POST',
        url: `/api/v1/companies/${coId}/payroll/runs/${runId}/disburse`,
        headers: disburseHeaders,
        payload: disbursePayload,
      });
      expect(disburseReplayRes.statusCode, disburseReplayRes.body).toBe(200);
      expect(disburseReplayRes.json().run.disbursementJournalId).toBe(disburseRes.json().run.disbursementJournalId);
      assertRedactedRunResponse('/disburse idempotent replay', disburseReplayRes.json());

      // 5. Historic acknowledgement defaults to redacted at service layer, unredacted for CONTROLLER via route
      const augDraftRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/payroll/runs`, {
        periodId: augPeriod.id,
        batchDate: augPeriod.endDate,
      });
      expect(augDraftRes.statusCode, augDraftRes.body).toBe(201);
      const augRunId = augDraftRes.json().run.id as string;
      await database.pool.query(
        `UPDATE payroll_runs SET status = 'APPROVED', payout_snapshot_status = 'HISTORIC_UNKNOWN' WHERE company_id = $1 AND id = $2`,
        [coId, augRunId],
      );
      const historicDefault = await acknowledgeHistoricPayrollPayout(database.pool, {
        companyId: coId,
        runId: augRunId,
        userId: controllerId,
        note: 'Verified historic payout records against bank ledger',
      });
      expect(historicDefault.lines![0]!.piiRedacted).toBe(true);
      expect(historicDefault.lines![0]).not.toHaveProperty('bankAccountNumber');

      const historicRouteReplay = await authed(
        app,
        controllerCookies,
        'POST',
        `/api/v1/companies/${coId}/payroll/runs/${augRunId}/acknowledge-historic-payout`,
        { note: 'Verified historic payout records against bank ledger' },
      );
      expect(historicRouteReplay.statusCode, historicRouteReplay.body).toBe(200);
      expect(historicRouteReplay.json().run.lines[0].piiRedacted).toBe(false);
      expect(historicRouteReplay.json().run.lines[0].bankAccountNumber).toBe(secretBankAcc);
    });

    it('service_sme pilot scope: rejects GET /sales/vat-register (EXC-05) and stock item reactivation (EXC-03) while allowing non-stock reactivation', async () => {
      const { coId } = await setupIsolatedCompany('ServiceSmeScopeGuards');

      // Create asset & expense accounts for stock item creation under full profile
      const invAcctRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/accounts`, {
        code: '1310',
        nameEn: 'Inventory Stock Asset',
        accountType: 'ASSET',
        subCategory: 'CURRENT_ASSET',
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger: 'INVENTORY',
        taxMapping: {},
        isActive: true,
      });
      expect(invAcctRes.statusCode, invAcctRes.body).toBe(201);
      const invAcctId = invAcctRes.json().account.id as string;

      const expAcctRes = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/accounts`, {
        code: '5110',
        nameEn: 'Cost of Goods Sold',
        accountType: 'EXPENSE',
        subCategory: 'COST_OF_SALES',
        ifrsCategory: 'OPERATING',
        controlSubledger: 'NONE',
        taxMapping: {},
        isActive: true,
      });
      expect(expAcctRes.statusCode, expAcctRes.body).toBe(201);
      const expAcctId = expAcctRes.json().account.id as string;

      // Seed both a stock item and a non-stock service item under full profile, then deactivate both
      const stockCreate = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/items`, {
        sku: 'SME-STK-01',
        nameEn: 'Legacy Stock Widget',
        unit: 'pcs',
        isStockItem: true,
        defaultTaxCategory: 'STANDARD_15',
        inventoryAccountId: invAcctId,
        expenseAccountId: expAcctId,
      });
      expect(stockCreate.statusCode, stockCreate.body).toBe(201);
      const stockItemId = stockCreate.json().item.id as string;

      const svcCreate = await authed(app, ownerCookies, 'POST', `/api/v1/companies/${coId}/items`, {
        sku: 'SME-SVC-01',
        nameEn: 'Monthly Advisory Retainer',
        unit: 'month',
        isStockItem: false,
        defaultTaxCategory: 'EXEMPT',
      });
      expect(svcCreate.statusCode, svcCreate.body).toBe(201);
      const svcItemId = svcCreate.json().item.id as string;

      const deactStock = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/items/${stockItemId}/deactivate`,
        { reason: 'Deactivating legacy stock item before SME pilot' },
      );
      expect(deactStock.statusCode, deactStock.body).toBe(200);

      const deactSvc = await authed(
        app,
        ownerCookies,
        'POST',
        `/api/v1/companies/${coId}/items/${svcItemId}/deactivate`,
        { reason: 'Temporarily pausing service SKU' },
      );
      expect(deactSvc.statusCode, deactSvc.body).toBe(200);

      // Boot a service_sme Fastify instance against the same DB
      const smeConfig = testConfig(database.url, {
        PILOT_SCOPE_PROFILE: 'service_sme',
        AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000',
      });
      const smeApp = await buildApp({ config: smeConfig, pool: database.pool, logger: createLogger(smeConfig) });
      try {
        // 1. GET /sales/vat-register MUST be excluded in centralized pilotScope rules and emit auth.access.denied (403 EXC-05)
        expect(resolvePilotRouteExclusion('service_sme', '/api/v1/companies/:companyId/sales/vat-register')).toEqual({
          exclusionId: 'EXC-05',
          moduleName: 'Statutory Filing Reliance',
        });

        const vatRegRes = await authed(
          smeApp,
          ownerCookies,
          'GET',
          `/api/v1/companies/${coId}/sales/vat-register?from=2026-07-01&to=2026-07-31`,
        );
        expect(vatRegRes.statusCode, vatRegRes.body).toBe(403);
        expect(vatRegRes.json().code).toBe('MODULE_EXCLUDED_IN_PILOT_SCOPE');
        expect(vatRegRes.json().details.exclusionId).toBe('EXC-05');

        const deniedAuditRes = await database.pool.query<{ action: string; reason: string; entity_id: string }>(
          `SELECT action, reason, entity_id
             FROM audit_events
            WHERE company_id = $1
              AND action = 'auth.access.denied'
              AND reason = 'pilot_scope_excluded:EXC-05'
            ORDER BY created_at DESC
            LIMIT 1`,
          [coId],
        );
        expect(deniedAuditRes.rows).toHaveLength(1);
        expect(deniedAuditRes.rows[0]!.entity_id).toContain('/sales/vat-register');

        // 2. Reactivating a deactivated stock item MUST reject fail-closed (403 EXC-03)
        const reactStockRes = await authed(
          smeApp,
          ownerCookies,
          'POST',
          `/api/v1/companies/${coId}/items/${stockItemId}/reactivate`,
          { reason: 'Attempt to reactivate stock item under service_sme' },
        );
        expect(reactStockRes.statusCode, reactStockRes.body).toBe(403);
        expect(reactStockRes.json().code).toBe('MODULE_EXCLUDED_IN_PILOT_SCOPE');
        expect(reactStockRes.json().details.exclusionId).toBe('EXC-03');

        // 3. Reactivating a non-stock service item remains allowed (200)
        const reactSvcRes = await authed(
          smeApp,
          ownerCookies,
          'POST',
          `/api/v1/companies/${coId}/items/${svcItemId}/reactivate`,
          { reason: 'Resuming advisory retainer service' },
        );
        expect(reactSvcRes.statusCode, reactSvcRes.body).toBe(200);
        expect(reactSvcRes.json().item.status).toBe('ACTIVE');
      } finally {
        await smeApp.close();
      }
    });
  });
});
