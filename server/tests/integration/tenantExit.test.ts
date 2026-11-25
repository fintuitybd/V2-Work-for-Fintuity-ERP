import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { MemoryEmailSender } from '../../src/auth/email.ts';
import { createLogger } from '../../src/logger.ts';
import { migrateUp } from '../../src/migrations/runner.ts';
import { seedBaselineFixture, type BaselineFixture } from '../helpers/baselineFixture.ts';
import { authHeaders, login, testConfig, type AppInstance } from '../helpers/identity.ts';
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from '../helpers/testDatabase.ts';

const databaseAvailable = Boolean(testDatabaseUrl());

describe.skipIf(!databaseAvailable)('scoped tenant exit export', () => {
  let database: TestDatabase;
  let app: AppInstance;
  let fixture: BaselineFixture;

  const sensitiveNid = '9911223344556';
  const sensitiveEtin = '778899001122';
  const sensitiveBankAcct = '88800011122233';

  beforeAll(async () => {
    database = await createTestDatabase();
    await migrateUp({ pool: database.pool, nodeEnv: 'test' });
    const config = testConfig(database.url);
    app = await buildApp({
      config,
      pool: database.pool,
      logger: createLogger(config),
      emailSender: new MemoryEmailSender(),
    });
    fixture = await seedBaselineFixture(database.pool, app, { suffix: 'tenant-exit' });

    // Seed synthetic payroll employee + run on Alpha to prove PII boundary on tenant exit
    const empRes = await database.pool.query<{ id: string }>(
      `INSERT INTO payroll_employees (
         company_id, branch_id, employee_code, name_en, worker_classification,
         nid_number, etin, joining_date, basic_salary_poisha, hra_poisha,
         medical_poisha, conveyance_poisha, pf_enrolled, pf_rate_bps,
         payment_channel, bank_name, bank_account_number, bank_routing_number, status
       ) VALUES (
         $1, $2, 'EMP-EXIT-01', 'Synthetic Exit Employee', 'PERMANENT',
         $3, $4, '2026-01-01', 1000000, 400000, 100000, 100000, true, 1000,
         'BANK', 'Sonali Synthetic Bank', $5, '200260001', 'ACTIVE'
       ) RETURNING id`,
      [
        fixture.companies.alpha.id,
        fixture.companies.alpha.branches.hq.id,
        sensitiveNid,
        sensitiveEtin,
        sensitiveBankAcct,
      ],
    );
    const runRes = await database.pool.query<{ id: string }>(
      `INSERT INTO payroll_runs (
         company_id, period_id, batch_date, total_basic_poisha, total_gross_poisha,
         net_payable_poisha, status, created_by
       ) VALUES ($1, $2, '2026-02-28', 1000000, 1600000, 1500000, 'DRAFT', $3)
       RETURNING id`,
      [fixture.companies.alpha.id, fixture.companies.alpha.periods.feb.id, fixture.users.owner.id],
    );
    await database.pool.query(
      `INSERT INTO payroll_run_lines (
         company_id, run_id, employee_id, basic_poisha, hra_poisha, medical_poisha,
         conveyance_poisha, gross_pay_poisha, pf_employee_poisha, net_pay_poisha
       ) VALUES ($1, $2, $3, 1000000, 400000, 100000, 100000, 1600000, 100000, 1500000)`,
      [fixture.companies.alpha.id, runRes.rows[0]!.id, empRes.rows[0]!.id],
    );
  });

  afterAll(async () => {
    await app?.close();
    await database?.cleanup();
  });

  it('exports strictly scoped Alpha data, verifiable SHA-256 digest, control proofs, and payroll PII by role', async () => {
    const ownerRes = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/tenant-exit/export`,
      headers: authHeaders(fixture.users.owner.cookies),
    });
    expect(ownerRes.statusCode).toBe(200);
    const ownerBodyText = ownerRes.body;
    expect(ownerBodyText).not.toContain(fixture.companies.beta.id);
    expect(ownerBodyText).not.toContain(fixture.companies.beta.legalName);
    expect(ownerBodyText).not.toContain(fixture.users.betaAccountant.email);

    const ownerBundle = JSON.parse(ownerBodyText) as {
      manifest: {
        formatVersion: string;
        companyId: string;
        payrollPiiRedacted: boolean;
        bundleSha256: string;
        tableCounts: Record<string, number>;
      };
      data: {
        payroll: {
          piiRedacted: boolean;
          employees: Array<Record<string, unknown>>;
          runLines: Array<Record<string, unknown>>;
        };
      };
      controlProofs: {
        trialBalance: {
          debitPoisha: string;
          creditPoisha: string;
          signedNetPoisha: string;
          balanced: boolean;
        };
        hashChain: {
          valid: boolean;
        };
        auditEvents: Array<{ action: string; entityId: string | null }>;
      };
    };

    const computedDigest = createHash('sha256')
      .update(JSON.stringify({ data: ownerBundle.data, controlProofs: ownerBundle.controlProofs }), 'utf8')
      .digest('hex');
    expect(ownerRes.headers['x-content-sha256']).toBe(ownerBundle.manifest.bundleSha256);
    expect(ownerBundle.manifest.bundleSha256).toBe(computedDigest);
    expect(ownerBundle.manifest.formatVersion).toBe('fintuity-tenant-exit/v1');
    expect(ownerBundle.manifest.companyId).toBe(fixture.companies.alpha.id);
    expect(ownerBundle.manifest.payrollPiiRedacted).toBe(false);
    expect(ownerBundle.controlProofs.trialBalance.balanced).toBe(true);
    expect(BigInt(ownerBundle.controlProofs.trialBalance.debitPoisha)).toBeGreaterThan(0n);
    expect(ownerBundle.controlProofs.hashChain.valid).toBe(true);
    expect(ownerBundle.data.payroll.employees[0]?.nid_number).toBe(sensitiveNid);
    expect(ownerBundle.data.payroll.runLines).toHaveLength(1);

    // Accountant & Auditor get EXPORT_DATA without VIEW_PAYROLL_PII -> redacted payroll fields
    for (const user of [fixture.users.alphaAccountant, fixture.users.alphaAuditor]) {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/companies/${fixture.companies.alpha.id}/tenant-exit/export`,
        headers: authHeaders(user.cookies),
      });
      expect(res.statusCode).toBe(200);
      expect(res.body).not.toContain(sensitiveNid);
      expect(res.body).not.toContain(sensitiveEtin);
      expect(res.body).not.toContain(sensitiveBankAcct);
      expect(res.body).not.toContain(fixture.companies.beta.id);
      const parsed = JSON.parse(res.body) as typeof ownerBundle;
      expect(parsed.manifest.payrollPiiRedacted).toBe(true);
      expect(parsed.data.payroll.piiRedacted).toBe(true);
      expect(parsed.data.payroll.runLines).toHaveLength(0);
    }

    // Operator is denied EXPORT_DATA (403); Beta accountant is isolated from Alpha (404)
    const operatorRes = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/tenant-exit/export`,
      headers: authHeaders(fixture.users.alphaOperator.cookies),
    });
    expect(operatorRes.statusCode).toBe(403);

    const crossTenantRes = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/tenant-exit/export`,
      headers: authHeaders(fixture.users.betaAccountant.cookies),
    });
    expect(crossTenantRes.statusCode).toBe(404);

    // Revoking alphaAuditor's grant immediately denies subsequent tenant exit export
    const revokeRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/organisations/${fixture.organisationId}/members/${fixture.users.alphaAuditor.id}/companies/${fixture.companies.alpha.id}`,
      headers: authHeaders(fixture.users.owner.cookies),
    });
    expect(revokeRes.statusCode).toBe(200);

    const postRevokeLogin = await login(app, fixture.users.alphaAuditor.email);
    const postRevokeRes = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/tenant-exit/export`,
      headers: authHeaders(postRevokeLogin.cookies),
    });
    expect(postRevokeRes.statusCode).toBe(404);

    const auditRows = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM audit_events
        WHERE company_id = $1 AND action = 'tenant.exit_exported'`,
      [fixture.companies.alpha.id],
    );
    expect(Number(auditRows.rows[0]?.count ?? 0)).toBe(3);
  });
});
