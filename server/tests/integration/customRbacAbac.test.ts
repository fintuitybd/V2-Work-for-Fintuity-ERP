import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { createLogger } from '../../src/logger.ts';
import { withTenantContext } from '../../src/db/transaction.ts';
import { migrateUp } from '../../src/migrations/runner.ts';
import { seedBaselineFixture, type BaselineFixture, type BaselineUser } from '../helpers/baselineFixture.ts';
import { authHeaders, authed, login, testConfig, type AppInstance } from '../helpers/identity.ts';
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from '../helpers/testDatabase.ts';

describe.skipIf(!testDatabaseUrl())('company custom roles and dimensions', () => {
  let db: TestDatabase,
    app: AppInstance,
    f: BaselineFixture,
    alpha: BaselineFixture['companies']['alpha'],
    owner: BaselineUser,
    center: string,
    other: string;
  const request = (
    user: BaselineUser,
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    payload?: Record<string, unknown>,
    company = alpha.id,
  ) => authed(app, user.cookies, method, '/api/v1/companies/' + company + path, payload);
  const create = async (name: string, options: Record<string, unknown> = {}) => {
    const result = await request(owner, 'POST', '/roles', { name, preset: 'ACCOUNTANT', ...options });
    expect(result.statusCode, result.body).toBe(201);
    return result.json().role.id as string;
  };
  const assign = async (user: BaselineUser, roleId: string | null) => {
    const result = await request(owner, 'PATCH', '/roles/members/' + user.id, { roleId });
    expect(result.statusCode, result.body).toBe(200);
    expect((await request(user, 'GET', '')).statusCode).toBe(401);
    user.cookies = (await login(app, user.email)).cookies;
  };
  beforeAll(async () => {
    db = await createTestDatabase();
    await migrateUp({ pool: db.pool, nodeEnv: 'test' });
    const config = testConfig(db.url);
    app = await buildApp({ pool: db.pool, config, logger: createLogger(config) });
    f = await seedBaselineFixture(db.pool, app);
    alpha = f.companies.alpha;
    owner = f.users.owner;
    const rows = await withTenantContext(
      db.pool,
      { companyId: alpha.id, organisationId: f.organisationId },
      async (client) =>
        (
          await client.query(
            "INSERT INTO cost_centers(company_id,code,name_en) VALUES ($1,'A','East'),($1,'B','West') RETURNING id",
            [alpha.id],
          )
        ).rows,
    );
    center = rows[0].id;
    other = rows[1].id;
  }, 90000);
  afterAll(async () => {
    await app?.close();
    await db?.cleanup();
  });
  it('inherits the preset, applies grant and deny overrides, and restores the original grant', async () => {
    const user = f.users.alphaOperator;
    const id = await create('Limited accountant', {
      overrides: [
        { permission: 'EXPORT_DATA', granted: false },
        { permission: 'APPROVE_HIGH_VALUE', granted: true },
      ],
    });
    await assign(user, id);
    const response = (await request(user, 'GET', '')).json();
    expect(response.company.customRole).toMatchObject({ id, name: 'Limited accountant' });
    expect(response.permissions).toEqual(expect.arrayContaining(['POST_TO_GL', 'VIEW_REPORTS', 'APPROVE_HIGH_VALUE']));
    expect(response.permissions).not.toContain('EXPORT_DATA');
    expect((await request(user, 'GET', '/roles')).statusCode).toBe(403);
    expect((await request(owner, 'GET', '/roles')).json().assignments).toContainEqual({ userId: user.id, roleId: id });
    const team = await authed(app, owner.cookies, 'GET', '/api/v1/organisations/' + f.organisationId + '/members');
    expect(team.json().members.find((m: { userId: string }) => m.userId === user.id).companyScope).toContainEqual(
      expect.objectContaining({ companyId: alpha.id, role: 'ACCOUNTANT', customRoleName: 'Limited accountant' }),
    );
    const bundle = await request(owner, 'GET', '/tenant-exit/export');
    expect(bundle.json().data.grants.find((grant: { userId: string }) => grant.userId === user.id)).toMatchObject({
      effectiveRole: 'Limited accountant',
      customRole: { id, preset: 'ACCOUNTANT' },
    });
    await assign(user, null);
    expect((await request(user, 'GET', '/journals')).statusCode).toBe(403);
  });
  it('guards management, privileged presets, foreign dimensions and explicit grants', async () => {
    const beta = f.companies.beta;
    const roleId = await create('Alpha only');
    const base = { name: 'Bad role', preset: 'AUDITOR' };
    expect((await request(f.users.alphaAuditor, 'POST', '/roles', base)).statusCode).toBe(403);
    for (const change of [
      { preset: 'OWNER' },
      { overrides: [{ permission: 'MANAGE_USERS_AND_ORG', granted: true }] },
      { allowedBranchIds: [] },
      { maxApprovalAmountMinor: 1.5 },
      { maxApprovalAmountMinor: '-1' },
      { overrides: [{ permission: 'EXPORT_PAYROLL_BANK_FILES', granted: true }] },
    ]) {
      expect((await request(owner, 'POST', '/roles', { ...base, ...change })).statusCode).toBe(400);
    }
    expect(
      (await request(owner, 'POST', '/roles', { ...base, allowedBranchIds: [beta.branches.hq.id] })).statusCode,
    ).toBe(400);
    expect((await request(owner, 'PATCH', '/roles/members/' + owner.id, { roleId })).statusCode).toBe(403);
    expect(
      (await request(owner, 'PATCH', '/roles/members/' + f.users.betaAccountant.id, { roleId }, beta.id)).statusCode,
    ).toBe(404);
    await withTenantContext(db.pool, { companyId: beta.id, organisationId: f.organisationId }, async (client) => {
      for (const table of ['roles', 'role_permissions'])
        expect((await client.query('SELECT * FROM ' + table)).rowCount).toBe(0);
    });
  });
  it('keeps branch reports explicit and round-trips approval limits beyond JS safe integers', async () => {
    const user = f.users.alphaAuditor;
    const hq = alpha.branches.hq.id;
    const id = await create('HQ reports', {
      preset: 'AUDITOR',
      allowedBranchIds: [hq],
      maxApprovalAmountMinor: '9007199254740993',
    });
    await assign(user, id);
    expect((await request(user, 'GET', '')).json().company.customRole.maxApprovalAmountMinor).toBe('9007199254740993');
    const path = '/trial-balance?periodId=' + alpha.periods.feb.id;
    expect((await request(user, 'GET', path)).statusCode).toBe(403);
    expect((await request(user, 'GET', path + '&branchId=' + alpha.branches.ctg.id)).statusCode).toBe(403);
    expect((await request(user, 'GET', path + '&branchId=' + hq)).statusCode).toBe(200);
    await assign(user, null);
  });
  it('redacts employee fields on write, replay and read without the explicit PII grant', async () => {
    const user = f.users.alphaOperator;
    const id = await create('Payroll without PII', { overrides: [{ permission: 'MANAGE_PAYROLL', granted: true }] });
    await assign(user, id);
    const body = {
      employeeCode: 'EMP-X',
      nameEn: 'Example',
      workerClassification: 'PERMANENT',
      joiningDate: '2026-01-01',
      basicSalaryPoisha: '5000000',
      hraPoisha: '0',
      medicalPoisha: '0',
      conveyancePoisha: '0',
      bankAccountNumber: '123456789',
      includeSensitivePii: true,
    };
    const send = () =>
      app.inject({
        method: 'POST',
        url: '/api/v1/companies/' + alpha.id + '/payroll/employees',
        headers: { ...authHeaders(user.cookies), 'idempotency-key': 'custom-role-redaction' },
        payload: body,
      });
    const response = await send();
    expect(response.statusCode, response.body).toBe(201);
    expect(response.json().employee.piiRedacted).toBe(true);
    expect((await send()).json().employee).toEqual(response.json().employee);
    const draft = await request(user, 'POST', '/payroll/runs', {
      periodId: alpha.periods.feb.id,
      batchDate: '2026-02-28',
      includeFestivalBonus: true,
      festivalBonusRateBps: 10000,
      adjustments: [{ employeeId: response.json().employee.id, festivalBonusPoisha: '0' }],
    });
    expect(draft.statusCode).toBe(403);
    const path = '/payroll/employees/' + response.json().employee.id;
    expect((await request(user, 'GET', path)).json().employee).not.toHaveProperty('bankAccountNumber');
    expect((await request(owner, 'GET', path)).json().employee.bankAccountNumber).toBe('123456789');
    await assign(user, null);
  });
  it('uses effective grants and denials for tax policy activation during COA preload', async () => {
    const user = f.users.controller;
    for (const granted of [false, true]) {
      const role = await create('Settings ' + granted, {
        preset: granted ? 'ACCOUNTANT' : 'CONTROLLER',
        overrides: [{ permission: 'MANAGE_COMPANY_SETTINGS', granted }],
      });
      await assign(user, role);
      const preload = await request(user, 'POST', '/accounts/preload', { autoActivateTaxPolicy: true });
      expect(preload.statusCode, preload.body).toBe(200);
      expect(preload.json().taxActivated).toMatchObject({ salesActivated: granted, purchaseActivated: granted });
    }
    await assign(user, null);
  });
  const draft = (branchId: string | null, first: string | null, second: string | null, amount = '10.00') => ({
    date: '2026-02-12',
    narration: 'Scoped journal',
    branchId,
    lines: [
      { accountId: alpha.accounts.cash.id, debit: amount, credit: '0', costCenterId: first },
      { accountId: alpha.accounts.capital.id, debit: '0', credit: amount, costCenterId: second },
    ],
  });
  it('scopes lists, details, draft changes and locked approvals to the branch and every line', async () => {
    const user = f.users.alphaAccountant,
      hq = alpha.branches.hq.id,
      ctg = alpha.branches.ctg.id;
    const roleId = await create('East approver', {
      allowedBranchIds: [hq],
      allowedCostCenterIds: [center],
      maxApprovalAmountMinor: '1000',
      overrides: [{ permission: 'APPROVE_HIGH_VALUE', granted: true }],
    });
    await assign(user, roleId);
    for (const body of [
      draft(ctg, center, center),
      draft(null, center, center),
      draft(hq, center, other),
      draft(hq, null, center),
    ]) {
      expect((await request(user, 'POST', '/journals', body)).statusCode).toBe(403);
    }
    expect((await request(user, 'GET', '/branches')).json().branches.map((b: { id: string }) => b.id)).toEqual([hq]);
    expect((await request(user, 'GET', '/cost-centers')).json().costCenters).toEqual([
      { id: center, code: 'A', name: 'East' },
    ]);
    expect((await request(user, 'GET', '/accounts')).statusCode).toBe(200);
    expect((await request(user, 'GET', '/periods')).statusCode).toBe(200);
    const practice = await authed(app, user.cookies, 'GET', '/api/v1/practice/portfolio');
    expect(practice.json().clients[0].reporting).toBeNull();
    const good = await request(user, 'POST', '/journals', draft(hq, center, center));
    expect(good.statusCode, good.body).toBe(201);
    const list = (await request(user, 'GET', '/journals')).json();
    expect(list.total).toBe(1);
    expect(list.entries[0].id).toBe(good.json().journal.id);
    expect((await request(user, 'GET', '/journals/' + alpha.journals[0]!.id)).statusCode).toBe(403);
    expect((await request(user, 'GET', '/dashboard/snapshot')).statusCode).toBe(403);
    for (const [body, expected] of [
      [draft(ctg, center, center), 403],
      [draft(hq, center, other), 403],
      [draft(hq, center, center, '10.01'), 403],
      [draft(hq, center, center), 200],
    ] as const) {
      const res = await request(owner, 'POST', '/journals', body);
      expect(res.statusCode, res.body).toBe(201);
      const path = '/journals/' + res.json().journal.id;
      if (body.branchId === ctg)
        expect((await request(user, 'PATCH', path, draft(hq, center, center))).statusCode).toBe(403);
      expect((await request(owner, 'POST', path + '/submit')).statusCode).toBe(200);
      const approval = await request(user, 'POST', path + '/approve', { amountMinor: '1', branchId: hq });
      expect(approval.statusCode, approval.body).toBe(expected);
    }
  });
});
