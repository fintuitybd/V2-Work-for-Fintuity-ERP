import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { enabledSandbox } from '../../src/auth/sandbox.ts';
import { createLogger } from '../../src/logger.ts';
import { migrateUp } from '../../src/migrations/runner.ts';
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from '../helpers/testDatabase.ts';
import {
  authed,
  cookiesFromResponse,
  login,
  seedCompany,
  seedCompanyMembership,
  seedMembership,
  seedOrganisation,
  seedUser,
  testConfig,
  type AppInstance,
} from '../helpers/identity.ts';

const portfolio = '/api/v1/practice/portfolio';
const switchCompany = '/api/v1/auth/active-company';
const sandboxLogin = '/api/v1/auth/sandbox-login';

describe.skipIf(!testDatabaseUrl())('Practice portfolio and evaluation isolation', () => {
  let db: TestDatabase;
  let app: AppInstance;
  let org: string;
  let alpha: string;
  let beta: string;
  let sandboxId: string;
  let sandboxOrg: string;
  const sandboxEmail = 'practice@sandbox.invalid';

  beforeAll(async () => {
    db = await createTestDatabase();
    const { pool } = db;
    await migrateUp({ pool, nodeEnv: 'test' });
    org = await seedOrganisation(pool, 'Practice');
    alpha = await seedCompany(pool, org, 'Alpha');
    beta = await seedCompany(pool, org, 'Beta');
    sandboxOrg = await seedOrganisation(pool, 'Synthetic');
    sandboxId = await seedCompany(pool, sandboxOrg, 'Sandbox');
    const sandboxUser = await seedUser(pool, { email: sandboxEmail, name: 'Evaluator', password: null });
    const membership = await seedMembership(pool, sandboxOrg, sandboxUser, 'ACCOUNTANT');
    await seedCompanyMembership(pool, sandboxOrg, sandboxId, membership);
    const config = testConfig(db.url, {
      ALLOW_SANDBOX_LOGIN: 'true',
      SANDBOX_USER_ID: sandboxUser,
      SANDBOX_ORGANISATION_ID: sandboxOrg,
      SANDBOX_COMPANY_ID: sandboxId,
    });
    app = await buildApp({ config, pool, logger: createLogger(config) });
  });

  afterAll(async () => {
    await app?.close();
    await db?.cleanup();
  });

  it('rejects anonymous access and excludes implicit organisation-wide access even for owners', async () => {
    expect((await app.inject({ method: 'GET', url: portfolio })).statusCode).toBe(401);
    const email = 'owner@example.test';
    const owner = await seedUser(db.pool, { email, name: 'Owner' });
    await seedMembership(db.pool, org, owner, 'OWNER');
    const { cookies } = await login(app, email);
    const response = await authed(app, cookies, 'GET', portfolio);
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toContain('no-store');
    expect(response.json().clients).toEqual([]);
    expect(
      (await authed(app, cookies, 'POST', switchCompany, { companyId: alpha, requireExplicitScope: true })).statusCode,
    ).toBe(404);
    expect((await authed(app, cookies, 'POST', switchCompany, { companyId: alpha })).statusCode).toBe(200);
  });

  it('reads per-client close and calendar data, respects role overrides and rechecks revoked switches', async () => {
    const { pool } = db;
    const email = 'accountant@example.test';
    const user = await seedUser(pool, { email, name: 'Accountant' });
    const membership = await seedMembership(pool, org, user, 'ACCOUNTANT');
    await seedCompanyMembership(pool, org, alpha, membership);
    await seedCompanyMembership(pool, org, beta, membership, 'OPERATOR');
    const year = await pool.query(
      `INSERT INTO fiscal_years(company_id,label,start_date,end_date)
      VALUES ($1,'FY 2020','2020-01-01','2020-12-31') RETURNING id`,
      [alpha],
    );
    const period = await pool.query(
      `INSERT INTO periods(company_id,fiscal_year_id,code,label,start_date,end_date)
      VALUES ($1,$2,'2020-12','December','2020-12-01','2020-12-31') RETURNING id`,
      [alpha, year.rows[0].id],
    );
    await pool.query('INSERT INTO close_runs(company_id,period_id,prepared_by) VALUES ($1,$2,$3)', [
      alpha,
      period.rows[0].id,
      user,
    ]);
    await pool.query(
      `INSERT INTO compliance_calendar_events(company_id,fiscal_year_id,title_en,title_bn,statutory_body,category,statutory_deadline,adjusted_deadline,status)
      SELECT $1,$2,'VAT','VAT','NBR_VAT','VAT_91','2020-12-01',deadline,status FROM
      (VALUES ('PENDING',date '2020-12-15'),('OVERDUE',date '2020-12-16'),('FILED',date '2020-12-01'),('PREPARED',date '2020-12-02'),('PENDING',date '2999-01-01')) e(status,deadline)`,
      [alpha, year.rows[0].id],
    );
    const { cookies } = await login(app, email);
    const result = await authed(app, cookies, 'GET', portfolio);
    expect(result.json().clients).toMatchObject([
      {
        companyId: alpha,
        reporting: {
          close: { periodCode: '2020-12', runStatus: 'DRAFT' },
          filings: { configured: true, overdue: 2, oldestOverdue: '2020-12-15' },
        },
      },
      { companyId: beta, role: 'OPERATOR', reporting: null },
    ]);
    const pilot = testConfig(db.url, { PILOT_SCOPE_PROFILE: 'service_sme' });
    const limitedApp = await buildApp({ config: pilot, pool, logger: createLogger(pilot) });
    try {
      const limited = await authed(limitedApp, cookies, 'GET', portfolio);
      expect(limited.json().clients[0].reporting).toMatchObject({ close: { periodCode: '2020-12' }, filings: null });
    } finally {
      await limitedApp.close();
    }
    const open = (companyId: string) =>
      authed(app, cookies, 'POST', switchCompany, { companyId, requireExplicitScope: true });
    expect((await open(beta)).statusCode).toBe(200);
    expect((await authed(app, cookies, 'GET', '/api/v1/auth/me')).json().activeCompanyId).toBe(beta);
    await pool.query("UPDATE company_memberships SET status='REVOKED' WHERE membership_id=$1 AND company_id=$2", [
      membership,
      alpha,
    ]);
    expect((await open(alpha)).statusCode).toBe(404);
    expect((await authed(app, cookies, 'GET', portfolio)).json().clients).toMatchObject([{ companyId: beta }]);
  });

  it('disables sandbox entry by default and in production and refuses incomplete configuration', async () => {
    const config = testConfig(db.url);
    expect(enabledSandbox(config)).toBeUndefined();
    expect(
      enabledSandbox({
        ...config,
        nodeEnv: 'production',
        sandbox: { companyId: alpha, organisationId: org, userId: beta },
      }),
    ).toBeUndefined();
    expect(() => testConfig(db.url, { ALLOW_SANDBOX_LOGIN: 'true' })).toThrow(
      expect.objectContaining({ issues: expect.arrayContaining([expect.stringContaining('SANDBOX_USER_ID')]) }),
    );
  });

  it('keeps session management and audit metadata private between evaluators', async () => {
    const enter = () => app.inject({ method: 'POST', url: sandboxLogin });
    const first = await enter();
    const second = await enter();
    const cookies = cookiesFromResponse(first.headers);
    const sessions = '/api/v1/auth/sessions';
    expect(first.json().session.id).not.toBe(second.json().session.id);
    expect((await authed(app, cookies, 'GET', sessions)).json().sessions).toMatchObject([
      { id: first.json().session.id, current: true },
    ]);
    const revoke = await authed(app, cookies, 'DELETE', sessions + '/' + second.json().session.id);
    expect(revoke.statusCode).toBe(404);
    expect((await authed(app, cookiesFromResponse(second.headers), 'GET', portfolio)).statusCode).toBe(200);
    for (const path of ['audit-events', 'audit-events/export.csv', 'tenant-exit/export']) {
      expect((await authed(app, cookies, 'GET', '/api/v1/companies/' + sandboxId + '/' + path)).statusCode).toBe(403);
    }
    expect((await authed(app, cookies, 'DELETE', sessions + '/' + first.json().session.id)).statusCode).toBe(200);
  });

  it('pins evaluation sessions to a single dedicated organisation and fails closed on scope drift', async () => {
    const enter = () => app.inject({ method: 'POST', url: sandboxLogin });
    const response = await enter();
    expect(response.statusCode).toBe(200);
    const cookies = cookiesFromResponse(response.headers);
    expect(response.json().companies).toMatchObject([{ id: sandboxId }]);
    expect((await authed(app, cookies, 'GET', portfolio)).json().clients).toMatchObject([
      { companyId: sandboxId, reporting: { close: null, filings: { configured: false } } },
    ]);
    expect((await authed(app, cookies, 'POST', switchCompany, { companyId: alpha })).statusCode).toBe(404);
    expect((await authed(app, cookies, 'POST', '/api/v1/auth/invitations/accept', {})).statusCode).toBe(403);
    await seedCompany(db.pool, sandboxOrg, 'Unexpected company');
    expect((await authed(app, cookies, 'GET', portfolio)).statusCode).toBe(403);
    expect((await enter()).statusCode).toBe(403);
  });
});
