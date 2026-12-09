import { randomUUID } from 'node:crypto';
import { Client, Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { withRequestTenantContext } from '../../src/auth/context.ts';
import { MemoryEmailSender } from '../../src/auth/email.ts';
import { applyRlsRoleIfBypass, RLS_APP_ROLE } from '../../src/db/pool.ts';
import {
  getActiveScope,
  getActiveTenantContext,
  runWithOrganisationAsyncContext,
  runWithTenantAsyncContext,
  unwrapPool,
  withEnforcedRls,
  withOrganisationContext,
  withReadOnlySnapshot,
  withTenantContext,
  withTransaction,
  wrapPoolWithTenantContext,
} from '../../src/db/transaction.ts';
import { createLogger } from '../../src/logger.ts';
import { migrateUp } from '../../src/migrations/runner.ts';
import { seedBaselineFixture, type BaselineFixture } from '../helpers/baselineFixture.ts';
import {
  authHeaders,
  login,
  seedCompanyMembership,
  seedMembership,
  seedOrganisation,
  seedUser,
  testConfig,
  tokenFromEmail,
  type AppInstance,
} from '../helpers/identity.ts';
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from '../helpers/testDatabase.ts';

const databaseAvailable = Boolean(testDatabaseUrl());

describe.skipIf(!databaseAvailable)('PostgreSQL FORCE ROW LEVEL SECURITY & tenant context', () => {
  let database: TestDatabase;
  let app: AppInstance;
  let fixture: BaselineFixture;
  let foreignOrgId: string;
  let alphaHolidayId: string;
  let betaHolidayId: string;
  let alphaTaxRuleId: string;
  let betaTaxRuleId: string;
  let alphaAuditId: string;
  let betaAuditId: string;
  let orgAuditId: string;
  let foreignOrgAuditId: string;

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

    // Register probe routes before app.ready() / first inject to verify ALS lifecycle cleanly.
    app.get(
      '/api/v1/companies/:companyId/_rls-probe',
      { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
      async (request) => {
        const activeCtx = getActiveTenantContext();
        const txStats = await withTransaction(app.db, async (client) => {
          const roleRes = await client.query<{
            current_user: string;
            company_guc: string;
            org_guc: string;
          }>(
            `SELECT current_user,
                    current_setting('app.current_company_id', true) AS company_guc,
                    current_setting('app.current_organisation_id', true) AS org_guc`,
          );
          const countRes = await client.query<{ count: number }>(`SELECT count(*)::int AS count FROM journals`);
          return {
            ...roleRes.rows[0]!,
            journalCount: countRes.rows[0]!.count,
          };
        });

        const snapshotStats = await withReadOnlySnapshot(app.db, async (client) => {
          const countRes = await client.query<{ count: number }>(`SELECT count(*)::int AS count FROM journals`);
          return { journalCount: countRes.rows[0]!.count };
        });

        const explicitStats = await withRequestTenantContext(request, app.db, async (client) => {
          const countRes = await client.query<{ count: number }>(`SELECT count(*)::int AS count FROM journals`);
          return { journalCount: countRes.rows[0]!.count };
        });

        return {
          activeCtx,
          txStats,
          snapshotStats,
          explicitStats,
        };
      },
    );

    app.get('/api/v1/_rls-session-probe', { config: { auth: { mode: 'session' } } }, async (request) => {
      const query = request.query as { tryTenant?: string };
      if (query.tryTenant === '1') {
        await withRequestTenantContext(request, app.db, async () => 'unreachable');
      }
      return {
        activeCtx: getActiveTenantContext() ?? null,
      };
    });

    fixture = await seedBaselineFixture(database.pool, app, { suffix: 'tenant-rls' });
    foreignOrgId = await seedOrganisation(database.pool, 'Foreign Isolated Org');

    // Seed tenant-scoped holidays on nullable company_id table bd_gazetted_holidays
    const alphaHolidayRes = await database.pool.query<{ id: string }>(
      `INSERT INTO bd_gazetted_holidays (company_id, holiday_date, name_en, name_bn, holiday_type, is_confirmed)
       VALUES ($1, '2026-12-29', 'Alpha Founder Day', 'আলফা প্রতিষ্ঠা দিবস', 'EXECUTIVE_ORDER', true)
       RETURNING id`,
      [fixture.companies.alpha.id],
    );
    alphaHolidayId = alphaHolidayRes.rows[0]!.id;

    const betaHolidayRes = await database.pool.query<{ id: string }>(
      `INSERT INTO bd_gazetted_holidays (company_id, holiday_date, name_en, name_bn, holiday_type, is_confirmed)
       VALUES ($1, '2026-12-30', 'Beta Founder Day', 'বেটা প্রতিষ্ঠা দিবস', 'EXECUTIVE_ORDER', true)
       RETURNING id`,
      [fixture.companies.beta.id],
    );
    betaHolidayId = betaHolidayRes.rows[0]!.id;

    // Seed tenant-scoped tax rule versions on nullable company_id table payroll_tax_rule_versions
    const alphaTaxRuleRes = await database.pool.query<{ id: string }>(
      `INSERT INTO payroll_tax_rule_versions (
         company_id, version_code, effective_from, exemption_cap_poisha,
         category_thresholds_json, slabs_json, statutory_reference
       ) VALUES ($1, 'alpha-rule-v1', '2026-07-01', 45000000, '{}'::jsonb, '[]'::jsonb, 'Alpha Custom Rule')
       RETURNING id`,
      [fixture.companies.alpha.id],
    );
    alphaTaxRuleId = alphaTaxRuleRes.rows[0]!.id;

    const betaTaxRuleRes = await database.pool.query<{ id: string }>(
      `INSERT INTO payroll_tax_rule_versions (
         company_id, version_code, effective_from, exemption_cap_poisha,
         category_thresholds_json, slabs_json, statutory_reference
       ) VALUES ($1, 'beta-rule-v1', '2026-07-01', 45000000, '{}'::jsonb, '[]'::jsonb, 'Beta Custom Rule')
       RETURNING id`,
      [fixture.companies.beta.id],
    );
    betaTaxRuleId = betaTaxRuleRes.rows[0]!.id;

    // Seed audit events: Alpha company-scoped, Beta company-scoped, same-org (company_id IS NULL), foreign-org (company_id IS NULL)
    const alphaAuditRes = await database.pool.query<{ id: string }>(
      `INSERT INTO audit_events (organisation_id, company_id, action, entity_type, entity_id)
       VALUES ($1, $2, 'rls.test.alpha', 'journal', 'alpha-1') RETURNING id`,
      [fixture.organisationId, fixture.companies.alpha.id],
    );
    alphaAuditId = alphaAuditRes.rows[0]!.id;

    const betaAuditRes = await database.pool.query<{ id: string }>(
      `INSERT INTO audit_events (organisation_id, company_id, action, entity_type, entity_id)
       VALUES ($1, $2, 'rls.test.beta', 'journal', 'beta-1') RETURNING id`,
      [fixture.organisationId, fixture.companies.beta.id],
    );
    betaAuditId = betaAuditRes.rows[0]!.id;

    const orgAuditRes = await database.pool.query<{ id: string }>(
      `INSERT INTO audit_events (organisation_id, company_id, action, entity_type, entity_id)
       VALUES ($1::uuid, NULL, 'rls.test.org_same', 'organisation', $2) RETURNING id`,
      [fixture.organisationId, fixture.organisationId],
    );
    orgAuditId = orgAuditRes.rows[0]!.id;

    const foreignOrgAuditRes = await database.pool.query<{ id: string }>(
      `INSERT INTO audit_events (organisation_id, company_id, action, entity_type, entity_id)
       VALUES ($1::uuid, NULL, 'rls.test.org_foreign', 'organisation', $2) RETURNING id`,
      [foreignOrgId, foreignOrgId],
    );
    foreignOrgAuditId = foreignOrgAuditRes.rows[0]!.id;
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await database?.cleanup();
  });

  it('enables and forces RLS on every company_id base table except pre-tenant RBAC lookup tables', async () => {
    const missingRls = await database.pool.query<{
      table_name: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT c.table_name, cls.relrowsecurity, cls.relforcerowsecurity
         FROM information_schema.columns c
         JOIN information_schema.tables t
           ON t.table_schema = c.table_schema
          AND t.table_name = c.table_name
         JOIN pg_class cls
           ON cls.relname = c.table_name
         JOIN pg_namespace ns
           ON ns.oid = cls.relnamespace
          AND ns.nspname = c.table_schema
        WHERE c.table_schema = 'public'
          AND t.table_type = 'BASE TABLE'
          AND c.column_name = 'company_id'
          AND c.table_name NOT IN ('company_memberships', 'invitation_companies')
          AND (NOT cls.relrowsecurity OR NOT cls.relforcerowsecurity)
        ORDER BY c.table_name`,
    );
    expect(missingRls.rows).toEqual([]);

    const preTenantRbac = await database.pool.query<{
      table_name: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT cls.relname AS table_name, cls.relrowsecurity, cls.relforcerowsecurity
         FROM pg_class cls
         JOIN pg_namespace ns ON ns.oid = cls.relnamespace AND ns.nspname = 'public'
        WHERE cls.relname IN ('company_memberships', 'invitation_companies')
        ORDER BY cls.relname`,
    );
    expect(preTenantRbac.rows).toEqual([
      { table_name: 'company_memberships', relrowsecurity: false, relforcerowsecurity: false },
      { table_name: 'invitation_companies', relrowsecurity: false, relforcerowsecurity: false },
    ]);
  });

  it('isolates unfiltered journal queries between Tenant A and Tenant B under withTenantContext', async () => {
    const alphaCtx = { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId };
    const betaCtx = { companyId: fixture.companies.beta.id, organisationId: fixture.organisationId };

    const alphaResult = await withTenantContext(database.pool, alphaCtx, async (client) => {
      const roleRes = await client.query<{ current_user: string }>('SELECT current_user');
      const totalRes = await client.query<{ count: number }>('SELECT count(*)::int AS count FROM journals');
      const betaRes = await client.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM journals WHERE company_id = $1',
        [fixture.companies.beta.id],
      );
      const distinctCompanies = await client.query<{ company_id: string }>('SELECT DISTINCT company_id FROM journals');
      return {
        currentUser: roleRes.rows[0]!.current_user,
        total: totalRes.rows[0]!.count,
        betaCount: betaRes.rows[0]!.count,
        companies: distinctCompanies.rows.map((row) => row.company_id),
      };
    });

    expect(alphaResult.currentUser).toBe(RLS_APP_ROLE);
    expect(alphaResult.total).toBe(fixture.companies.alpha.journals.length);
    expect(alphaResult.total).toBeGreaterThan(0);
    expect(alphaResult.betaCount).toBe(0);
    expect(alphaResult.companies).toEqual([fixture.companies.alpha.id]);

    const betaResult = await withTenantContext(database.pool, betaCtx, async (client) => {
      const totalRes = await client.query<{ count: number }>('SELECT count(*)::int AS count FROM journals');
      const alphaRes = await client.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM journals WHERE company_id = $1',
        [fixture.companies.alpha.id],
      );
      const distinctCompanies = await client.query<{ company_id: string }>('SELECT DISTINCT company_id FROM journals');
      return {
        total: totalRes.rows[0]!.count,
        alphaCount: alphaRes.rows[0]!.count,
        companies: distinctCompanies.rows.map((row) => row.company_id),
      };
    });

    expect(betaResult.total).toBe(fixture.companies.beta.journals.length);
    expect(betaResult.total).toBeGreaterThan(0);
    expect(betaResult.alphaCount).toBe(0);
    expect(betaResult.companies).toEqual([fixture.companies.beta.id]);
  });

  it('rejects cross-tenant INSERT into journals with PostgreSQL RLS error 42501', async () => {
    const alphaCtx = { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId };

    await expect(
      withTenantContext(database.pool, alphaCtx, async (client) => {
        await client.query(
          `INSERT INTO journals (
             company_id, book_type, period_id, document_date, posting_date,
             source_module, narration_en, status, created_by
           ) VALUES ($1, 'JV', $2, '2026-02-10', '2026-02-10', 'MANUAL', 'Cross-tenant hijack attempt', 'DRAFT', $3)`,
          [fixture.companies.beta.id, fixture.companies.beta.periods.feb.id, fixture.users.owner.id],
        );
      }),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('fails closed outside withTenantContext (withEnforcedRls) and validates UUIDs', async () => {
    const outsideCounts = await withEnforcedRls(database.pool, async (client) => {
      const journals = await client.query<{ count: number }>('SELECT count(*)::int AS count FROM journals');
      const holidays = await client.query<{ count: number }>('SELECT count(*)::int AS count FROM bd_gazetted_holidays');
      const taxRules = await client.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM payroll_tax_rule_versions',
      );
      const audits = await client.query<{ count: number }>('SELECT count(*)::int AS count FROM audit_events');
      return {
        journals: journals.rows[0]!.count,
        holidays: holidays.rows[0]!.count,
        taxRules: taxRules.rows[0]!.count,
        audits: audits.rows[0]!.count,
      };
    });

    expect(outsideCounts).toEqual({
      journals: 0,
      holidays: 0,
      taxRules: 0,
      audits: 0,
    });

    await expect(
      withEnforcedRls(database.pool, async (client) => {
        await client.query(
          `INSERT INTO journals (
             company_id, book_type, period_id, document_date, posting_date,
             source_module, narration_en, status, created_by
           ) VALUES ($1, 'JV', $2, '2026-02-10', '2026-02-10', 'MANUAL', 'Unscoped insert attempt', 'DRAFT', $3)`,
          [fixture.companies.alpha.id, fixture.companies.alpha.periods.feb.id, fixture.users.owner.id],
        );
      }),
    ).rejects.toMatchObject({ code: '42501' });

    await expect(
      withTenantContext(
        database.pool,
        { companyId: 'not-a-uuid', organisationId: fixture.organisationId },
        async () => 'never',
      ),
    ).rejects.toThrow();

    await expect(
      withTenantContext(
        database.pool,
        { companyId: fixture.companies.alpha.id, organisationId: '' },
        async () => 'never',
      ),
    ).rejects.toThrow();
  });

  it('isolates nullable company_id tables while allowing global reads inside tenant context', async () => {
    const alphaCtx = { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId };
    const betaCtx = { companyId: fixture.companies.beta.id, organisationId: fixture.organisationId };

    const alphaVisible = await withTenantContext(database.pool, alphaCtx, async (client) => {
      const holidays = await client.query<{ id: string; company_id: string | null }>(
        `SELECT id, company_id FROM bd_gazetted_holidays`,
      );
      const taxRules = await client.query<{ id: string; company_id: string | null }>(
        `SELECT id, company_id FROM payroll_tax_rule_versions`,
      );
      const audits = await client.query<{ id: string }>(`SELECT id FROM audit_events WHERE id = ANY($1::uuid[])`, [
        [alphaAuditId, betaAuditId, orgAuditId, foreignOrgAuditId],
      ]);
      const scopes = await client.query<{ audit_event_id: string }>(
        `SELECT audit_event_id FROM audit_event_scopes WHERE audit_event_id = ANY($1::uuid[])`,
        [[alphaAuditId, betaAuditId, orgAuditId, foreignOrgAuditId]],
      );
      return {
        holidayIds: holidays.rows.map((r) => r.id),
        globalHolidayCount: holidays.rows.filter((r) => r.company_id === null).length,
        taxRuleIds: taxRules.rows.map((r) => r.id),
        globalTaxRuleCount: taxRules.rows.filter((r) => r.company_id === null).length,
        auditIds: audits.rows.map((r) => r.id),
        scopeAuditIds: scopes.rows.map((r) => r.audit_event_id),
      };
    });

    expect(alphaVisible.globalHolidayCount).toBeGreaterThan(0);
    expect(alphaVisible.holidayIds).toContain(alphaHolidayId);
    expect(alphaVisible.holidayIds).not.toContain(betaHolidayId);

    expect(alphaVisible.globalTaxRuleCount).toBeGreaterThan(0);
    expect(alphaVisible.taxRuleIds).toContain(alphaTaxRuleId);
    expect(alphaVisible.taxRuleIds).not.toContain(betaTaxRuleId);

    expect(alphaVisible.auditIds).toContain(alphaAuditId);
    expect(alphaVisible.auditIds).toContain(orgAuditId);
    expect(alphaVisible.auditIds).not.toContain(betaAuditId);
    expect(alphaVisible.auditIds).not.toContain(foreignOrgAuditId);

    expect(alphaVisible.scopeAuditIds).toContain(alphaAuditId);
    expect(alphaVisible.scopeAuditIds).toContain(orgAuditId);
    expect(alphaVisible.scopeAuditIds).not.toContain(betaAuditId);
    expect(alphaVisible.scopeAuditIds).not.toContain(foreignOrgAuditId);

    const betaVisible = await withTenantContext(database.pool, betaCtx, async (client) => {
      const holidays = await client.query<{ id: string }>(`SELECT id FROM bd_gazetted_holidays`);
      const taxRules = await client.query<{ id: string }>(`SELECT id FROM payroll_tax_rule_versions`);
      return {
        holidayIds: holidays.rows.map((r) => r.id),
        taxRuleIds: taxRules.rows.map((r) => r.id),
      };
    });

    expect(betaVisible.holidayIds).toContain(betaHolidayId);
    expect(betaVisible.holidayIds).not.toContain(alphaHolidayId);
    expect(betaVisible.taxRuleIds).toContain(betaTaxRuleId);
    expect(betaVisible.taxRuleIds).not.toContain(alphaTaxRuleId);

    // Tenant A cannot forge a global holiday (company_id IS NULL) or a Tenant B holiday
    await expect(
      withTenantContext(database.pool, alphaCtx, async (client) => {
        await client.query(
          `INSERT INTO bd_gazetted_holidays (company_id, holiday_date, name_en, name_bn, holiday_type, is_confirmed)
           VALUES (NULL, '2026-12-31', 'Forged Global Holiday', 'ভুয়া ছুটি', 'NATIONAL', true)`,
        );
      }),
    ).rejects.toMatchObject({ code: '42501' });

    await expect(
      withTenantContext(database.pool, alphaCtx, async (client) => {
        await client.query(
          `INSERT INTO bd_gazetted_holidays (company_id, holiday_date, name_en, name_bn, holiday_type, is_confirmed)
           VALUES ($1, '2026-12-31', 'Cross-Tenant Holiday', 'ভুয়া ছুটি', 'NATIONAL', true)`,
          [fixture.companies.beta.id],
        );
      }),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('propagates tenant AsyncLocalStorage into withTransaction and withReadOnlySnapshot without leaking', async () => {
    const alphaCtx = { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId };
    expect(getActiveTenantContext()).toBeUndefined();

    const nestedCounts = await runWithTenantAsyncContext(alphaCtx, async () => {
      const txCount = await withTransaction(database.pool, async (client) => {
        const res = await client.query<{ count: number }>('SELECT count(*)::int AS count FROM journals');
        return res.rows[0]!.count;
      });
      const roCount = await withReadOnlySnapshot(database.pool, async (client) => {
        const res = await client.query<{ count: number }>('SELECT count(*)::int AS count FROM journals');
        const direct = await withReadOnlySnapshot(client, async (sameClient) => {
          expect(sameClient).toBe(client);
          const inner = await sameClient.query<{ count: number }>('SELECT count(*)::int AS count FROM journals');
          return inner.rows[0]!.count;
        });
        expect(direct).toBe(res.rows[0]!.count);
        return res.rows[0]!.count;
      });
      return { txCount, roCount };
    });

    expect(nestedCounts).toEqual({
      txCount: fixture.companies.alpha.journals.length,
      roCount: fixture.companies.alpha.journals.length,
    });
    expect(getActiveTenantContext()).toBeUndefined();
  });

  it('binds Fastify company routes to tenant AsyncLocalStorage and prevents cross-request leakage', async () => {
    expect(getActiveTenantContext()).toBeUndefined();

    const alphaRes = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/_rls-probe`,
      headers: authHeaders(fixture.users.alphaAccountant.cookies),
    });
    expect(alphaRes.statusCode).toBe(200);
    expect(alphaRes.json()).toEqual({
      activeCtx: {
        companyId: fixture.companies.alpha.id,
        organisationId: fixture.organisationId,
      },
      txStats: {
        current_user: RLS_APP_ROLE,
        company_guc: fixture.companies.alpha.id,
        org_guc: fixture.organisationId,
        journalCount: fixture.companies.alpha.journals.length,
      },
      snapshotStats: {
        journalCount: fixture.companies.alpha.journals.length,
      },
      explicitStats: {
        journalCount: fixture.companies.alpha.journals.length,
      },
    });
    expect(getActiveTenantContext()).toBeUndefined();

    const betaRes = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.beta.id}/_rls-probe`,
      headers: authHeaders(fixture.users.betaAccountant.cookies),
    });
    expect(betaRes.statusCode).toBe(200);
    expect(betaRes.json()).toEqual({
      activeCtx: {
        companyId: fixture.companies.beta.id,
        organisationId: fixture.organisationId,
      },
      txStats: {
        current_user: RLS_APP_ROLE,
        company_guc: fixture.companies.beta.id,
        org_guc: fixture.organisationId,
        journalCount: fixture.companies.beta.journals.length,
      },
      snapshotStats: {
        journalCount: fixture.companies.beta.journals.length,
      },
      explicitStats: {
        journalCount: fixture.companies.beta.journals.length,
      },
    });
    expect(getActiveTenantContext()).toBeUndefined();

    // Non-company route immediately after company routes must observe no leaked tenant context
    const sessionRes = await app.inject({
      method: 'GET',
      url: '/api/v1/_rls-session-probe',
      headers: authHeaders(fixture.users.owner.cookies),
    });
    expect(sessionRes.statusCode).toBe(200);
    expect(sessionRes.json()).toEqual({ activeCtx: null });

    // Concurrent company requests must keep completely isolated AsyncLocalStorage contexts
    const [concurrentAlpha, concurrentBeta] = await Promise.all([
      app.inject({
        method: 'GET',
        url: `/api/v1/companies/${fixture.companies.alpha.id}/_rls-probe`,
        headers: authHeaders(fixture.users.alphaAccountant.cookies),
      }),
      app.inject({
        method: 'GET',
        url: `/api/v1/companies/${fixture.companies.beta.id}/_rls-probe`,
        headers: authHeaders(fixture.users.betaAccountant.cookies),
      }),
    ]);

    expect(concurrentAlpha.statusCode).toBe(200);
    expect(concurrentBeta.statusCode).toBe(200);
    expect(concurrentAlpha.json().activeCtx.companyId).toBe(fixture.companies.alpha.id);
    expect(concurrentAlpha.json().txStats.journalCount).toBe(fixture.companies.alpha.journals.length);
    expect(concurrentBeta.json().activeCtx.companyId).toBe(fixture.companies.beta.id);
    expect(concurrentBeta.json().txStats.journalCount).toBe(fixture.companies.beta.journals.length);
    expect(getActiveTenantContext()).toBeUndefined();

    // Cross-company access via API remains rejected (404)
    const crossCompanyRes = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.beta.id}/_rls-probe`,
      headers: authHeaders(fixture.users.alphaAccountant.cookies),
    });
    expect(crossCompanyRes.statusCode).toBe(404);
    expect(getActiveTenantContext()).toBeUndefined();

    // Real company-scoped endpoints succeed under FORCE RLS + ALS tenant context
    const realJournalsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/journals`,
      headers: authHeaders(fixture.users.alphaAccountant.cookies),
    });
    expect(realJournalsRes.statusCode).toBe(200);
    expect(realJournalsRes.json().entries).toHaveLength(fixture.companies.alpha.journals.length);

    const realExportRes = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/tenant-exit/export`,
      headers: authHeaders(fixture.users.owner.cookies),
    });
    expect(realExportRes.statusCode).toBe(200);
    expect(realExportRes.body).not.toContain(fixture.companies.beta.id);
    expect(getActiveTenantContext()).toBeUndefined();
  });

  it('rejects withRequestTenantContext when called on a non-company request', async () => {
    const fakeUuid = randomUUID();
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/_rls-session-probe?tryTenant=1',
      headers: authHeaders(fixture.users.owner.cookies),
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe('COMPANY_NOT_FOUND');
    // Direct unit check on runWithTenantAsyncContext rejecting invalid UUIDs
    expect(() =>
      runWithTenantAsyncContext({ companyId: fakeUuid, organisationId: 'invalid' }, () => undefined),
    ).toThrow();
  });

  it('transparently scopes direct Pool.query calls via wrapPoolWithTenantContext for company and organisation scopes', async () => {
    const wrapped = wrapPoolWithTenantContext(database.pool);
    expect(unwrapPool(wrapped)).toBe(database.pool);

    const alphaCount = await runWithTenantAsyncContext(
      { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId },
      async () => {
        expect(getActiveScope()).toEqual({
          companyId: fixture.companies.alpha.id,
          organisationId: fixture.organisationId,
        });
        const res = await wrapped.query<{ count: number }>('SELECT count(*)::int AS count FROM journals');
        return res.rows[0]!.count;
      },
    );
    expect(alphaCount).toBe(fixture.companies.alpha.journals.length);

    const orgAuditCheck = await runWithOrganisationAsyncContext(
      { organisationId: fixture.organisationId },
      async () => {
        expect(getActiveTenantContext()).toBeUndefined();
        expect(getActiveScope()).toEqual({
          companyId: null,
          organisationId: fixture.organisationId,
        });
        const res = await wrapped.query<{ id: string }>('SELECT id FROM audit_events WHERE id = ANY($1::uuid[])', [
          [alphaAuditId, betaAuditId, orgAuditId, foreignOrgAuditId],
        ]);
        return res.rows.map((r) => r.id);
      },
    );
    expect(orgAuditCheck).toContain(alphaAuditId);
    expect(orgAuditCheck).toContain(betaAuditId);
    expect(orgAuditCheck).toContain(orgAuditId);
    expect(orgAuditCheck).not.toContain(foreignOrgAuditId);

    const directOrgCtx = await withOrganisationContext(
      database.pool,
      { organisationId: fixture.organisationId },
      async (client) => {
        const jRes = await client.query<{ count: number }>('SELECT count(*)::int AS count FROM journals');
        const aRes = await client.query<{ id: string }>('SELECT id FROM audit_events WHERE id = ANY($1::uuid[])', [
          [alphaAuditId, betaAuditId, orgAuditId, foreignOrgAuditId],
        ]);
        return {
          journalCount: jRes.rows[0]!.count,
          auditIds: aRes.rows.map((r) => r.id),
        };
      },
    );
    expect(directOrgCtx.journalCount).toBe(0);
    expect(directOrgCtx.auditIds).not.toContain(foreignOrgAuditId);
    expect(getActiveScope()).toBeUndefined();
  });

  it('rejects direct tenantPool.connect() inside runWithTenantAsyncContext with DIRECT_POOL_CONNECT_FORBIDDEN', async () => {
    const tenantPool = wrapPoolWithTenantContext(database.pool);

    await runWithTenantAsyncContext(
      { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId },
      async () => {
        await expect(tenantPool.connect()).rejects.toMatchObject({
          statusCode: 500,
          code: 'DIRECT_POOL_CONNECT_FORBIDDEN',
        });

        await new Promise<void>((resolve, reject) => {
          (tenantPool as unknown as { connect: (cb: (err?: unknown) => void) => void }).connect((err) => {
            try {
              expect(err).toMatchObject({
                statusCode: 500,
                code: 'DIRECT_POOL_CONNECT_FORBIDDEN',
              });
              resolve();
            } catch (assertionError) {
              reject(assertionError);
            }
          });
        });
      },
    );
  });
});

describe.skipIf(!databaseAvailable)('end-to-end execution under a real non-superuser LOGIN NOBYPASSRLS role', () => {
  let database: TestDatabase;
  let nonSuperRole: string;
  let nonSuperPool: Pool;
  let nonSuperApp: AppInstance;
  let fixture: BaselineFixture;
  let foreignOrgId: string;
  let foreignOrgAuditId: string;
  let restrictedAdminEmail: string;
  let emailSender: MemoryEmailSender;

  beforeAll(async () => {
    database = await createTestDatabase();
    await migrateUp({ pool: database.pool, nodeEnv: 'test' });

    const adminApp = await buildApp({
      config: testConfig(database.url, { AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000' }),
      pool: database.pool,
      logger: createLogger(testConfig(database.url)),
      emailSender: new MemoryEmailSender(),
    });
    fixture = await seedBaselineFixture(database.pool, adminApp, { suffix: 'nobypass' });

    restrictedAdminEmail = `restricted-admin-${randomUUID().slice(0, 8)}@example.test`;
    const restrictedAdminId = await seedUser(database.pool, {
      email: restrictedAdminEmail,
      name: 'Restricted Alpha Admin',
    });
    const restrictedMembershipId = await seedMembership(
      database.pool,
      fixture.organisationId,
      restrictedAdminId,
      'ADMIN',
    );
    // Explicitly scope restricted ADMIN to Company Alpha ONLY (no Company Beta grant).
    await seedCompanyMembership(
      database.pool,
      fixture.organisationId,
      fixture.companies.alpha.id,
      restrictedMembershipId,
    );

    foreignOrgId = await seedOrganisation(database.pool, 'Foreign NonSuper Org');
    const foreignAuditRes = await database.pool.query<{ id: string }>(
      `INSERT INTO audit_events (organisation_id, company_id, action, entity_type, entity_id)
       VALUES ($1::uuid, NULL, 'rls.nonsuper.foreign_org', 'organisation', $2) RETURNING id`,
      [foreignOrgId, foreignOrgId],
    );
    foreignOrgAuditId = foreignAuditRes.rows[0]!.id;
    await adminApp.close();

    nonSuperRole = `fintuity_rls_test_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const nonSuperPass = `Rls_${randomUUID().replace(/-/g, '')}_99`;
    await database.pool.query(
      `CREATE ROLE "${nonSuperRole}" LOGIN PASSWORD '${nonSuperPass}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS INHERIT`,
    );
    await database.pool.query(`GRANT CONNECT ON DATABASE "${database.name}" TO "${nonSuperRole}"`);
    await database.pool.query(`GRANT ${RLS_APP_ROLE} TO "${nonSuperRole}"`);

    const parsedUrl = new URL(database.url);
    parsedUrl.username = nonSuperRole;
    parsedUrl.password = nonSuperPass;
    const nonSuperUrl = parsedUrl.toString();

    nonSuperPool = new Pool({ connectionString: nonSuperUrl, max: 5 });
    emailSender = new MemoryEmailSender();
    const nonSuperConfig = testConfig(nonSuperUrl, { AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000' });
    nonSuperApp = await buildApp({
      config: nonSuperConfig,
      pool: nonSuperPool,
      logger: createLogger(nonSuperConfig),
      emailSender,
    });
  }, 60_000);

  afterAll(async () => {
    try {
      await nonSuperApp?.close().catch(() => undefined);
      await nonSuperPool?.end().catch(() => undefined);
      await database?.cleanup();
    } finally {
      const maintUrl = testDatabaseUrl();
      if (maintUrl && nonSuperRole) {
        const admin = new Client({ connectionString: maintUrl });
        await admin.connect();
        try {
          await admin.query(`REVOKE ${RLS_APP_ROLE} FROM "${nonSuperRole}"`).catch(() => undefined);
          await admin.query(`DROP ROLE IF EXISTS "${nonSuperRole}"`);
        } finally {
          await admin.end().catch(() => undefined);
        }
      }
    }
  }, 60_000);

  it('fails closed on direct non-superuser queries outside withTenantContext', async () => {
    const roleCheck = await nonSuperPool.query<{
      current_user: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
    }>(`SELECT current_user, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`);
    expect(roleCheck.rows[0]).toEqual({
      current_user: nonSuperRole,
      rolsuper: false,
      rolbypassrls: false,
    });

    const journals = await nonSuperPool.query<{ cnt: number }>('SELECT count(*)::int AS cnt FROM journals');
    const holidays = await nonSuperPool.query<{ cnt: number }>('SELECT count(*)::int AS cnt FROM bd_gazetted_holidays');
    const taxRules = await nonSuperPool.query<{ cnt: number }>(
      'SELECT count(*)::int AS cnt FROM payroll_tax_rule_versions',
    );
    const audits = await nonSuperPool.query<{ cnt: number }>('SELECT count(*)::int AS cnt FROM audit_events');
    expect(journals.rows[0]!.cnt).toBe(0);
    expect(holidays.rows[0]!.cnt).toBe(0);
    expect(taxRules.rows[0]!.cnt).toBe(0);
    expect(audits.rows[0]!.cnt).toBe(0);
  });

  it('serves company-scoped journals, accounts, and audit-events with strict tenant isolation under NOBYPASSRLS', async () => {
    const ownerLogin = await login(nonSuperApp, fixture.users.owner.email);
    expect(ownerLogin.body.user.email).toBe(fixture.users.owner.email);

    const alphaJournals = await nonSuperApp.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/journals`,
      headers: authHeaders(ownerLogin.cookies),
    });
    expect(alphaJournals.statusCode, alphaJournals.body).toBe(200);
    const alphaJournalRows = alphaJournals.json().entries as Array<{ companyId: string }>;
    expect(alphaJournalRows).toHaveLength(fixture.companies.alpha.journals.length);
    expect(alphaJournalRows.every((row) => row.companyId === fixture.companies.alpha.id)).toBe(true);

    const alphaAccounts = await nonSuperApp.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/accounts`,
      headers: authHeaders(ownerLogin.cookies),
    });
    expect(alphaAccounts.statusCode, alphaAccounts.body).toBe(200);
    const alphaAccountRows = alphaAccounts.json().accounts as Array<{ companyId: string }>;
    expect(alphaAccountRows.length).toBeGreaterThan(0);
    expect(alphaAccountRows.every((row) => row.companyId === fixture.companies.alpha.id)).toBe(true);

    const alphaAudits = await nonSuperApp.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/audit-events`,
      headers: authHeaders(ownerLogin.cookies),
    });
    expect(alphaAudits.statusCode, alphaAudits.body).toBe(200);
    const alphaAuditRows = alphaAudits.json().entries as Array<{ id: string }>;
    expect(alphaAuditRows.length).toBeGreaterThan(0);
    expect(alphaAudits.body).not.toContain(fixture.companies.beta.id);
    expect(alphaAudits.body).not.toContain(foreignOrgAuditId);

    const betaJournals = await nonSuperApp.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.beta.id}/journals`,
      headers: authHeaders(ownerLogin.cookies),
    });
    expect(betaJournals.statusCode, betaJournals.body).toBe(200);
    const betaJournalRows = betaJournals.json().entries as Array<{ companyId: string }>;
    expect(betaJournalRows).toHaveLength(fixture.companies.beta.journals.length);
    expect(betaJournalRows.every((row) => row.companyId === fixture.companies.beta.id)).toBe(true);

    const betaAccounts = await nonSuperApp.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.beta.id}/accounts`,
      headers: authHeaders(ownerLogin.cookies),
    });
    expect(betaAccounts.statusCode, betaAccounts.body).toBe(200);
    const betaAccountRows = betaAccounts.json().accounts as Array<{ companyId: string }>;
    expect(betaAccountRows.length).toBeGreaterThan(0);
    expect(betaAccountRows.every((row) => row.companyId === fixture.companies.beta.id)).toBe(true);

    const betaAudits = await nonSuperApp.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.beta.id}/audit-events`,
      headers: authHeaders(ownerLogin.cookies),
    });
    expect(betaAudits.statusCode, betaAudits.body).toBe(200);
    expect((betaAudits.json().entries as Array<{ id: string }>).length).toBeGreaterThan(0);
    expect(betaAudits.body).not.toContain(fixture.companies.alpha.id);
    expect(betaAudits.body).not.toContain(foreignOrgAuditId);

    const switchRes = await nonSuperApp.inject({
      method: 'POST',
      url: '/api/v1/auth/active-company',
      headers: authHeaders(ownerLogin.cookies),
      payload: { companyId: fixture.companies.beta.id },
    });
    expect(switchRes.statusCode, switchRes.body).toBe(200);
  });

  it('enforces explicit company_memberships restriction for ADMIN under NOBYPASSRLS without privilege escalation', async () => {
    const restrictedLogin = await login(nonSuperApp, restrictedAdminEmail);

    const alphaRes = await nonSuperApp.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.alpha.id}`,
      headers: authHeaders(restrictedLogin.cookies),
    });
    expect(alphaRes.statusCode, alphaRes.body).toBe(200);
    expect(alphaRes.json().company.id).toBe(fixture.companies.alpha.id);

    const alphaJournals = await nonSuperApp.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/journals`,
      headers: authHeaders(restrictedLogin.cookies),
    });
    expect(alphaJournals.statusCode, alphaJournals.body).toBe(200);

    const betaRes = await nonSuperApp.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.beta.id}`,
      headers: authHeaders(restrictedLogin.cookies),
    });
    expect(betaRes.statusCode).toBe(404);
    expect(betaRes.json().code).toBe('COMPANY_NOT_FOUND');

    const betaJournals = await nonSuperApp.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.beta.id}/journals`,
      headers: authHeaders(restrictedLogin.cookies),
    });
    expect(betaJournals.statusCode).toBe(404);
    expect(betaJournals.json().code).toBe('COMPANY_NOT_FOUND');
  });

  it('records auth.access.denied audit event on 403 FORBIDDEN under NOBYPASSRLS', async () => {
    const auditorLogin = await login(nonSuperApp, fixture.users.alphaAuditor.email);
    const denied = await nonSuperApp.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/journals`,
      headers: authHeaders(auditorLogin.cookies),
      payload: {
        date: '2026-02-15',
        narration: 'Auditor write must be denied',
        lines: [
          { accountId: fixture.companies.alpha.accounts.cash.id, debit: '100', credit: '0' },
          { accountId: fixture.companies.alpha.accounts.revenue.id, debit: '0', credit: '100' },
        ],
      },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().code).toBe('FORBIDDEN');

    const deniedRows = await withTenantContext(
      nonSuperPool,
      { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId },
      async (client) => {
        const res = await client.query<{ action: string; reason: string; actor_user_id: string }>(
          `SELECT action, reason, actor_user_id
             FROM audit_events
            WHERE company_id = $1
              AND action = 'auth.access.denied'
              AND actor_user_id = $2
            ORDER BY created_at DESC
            LIMIT 1`,
          [fixture.companies.alpha.id, fixture.users.alphaAuditor.id],
        );
        return res.rows;
      },
    );
    expect(deniedRows).toHaveLength(1);
    expect(deniedRows[0]!.reason).toBe('permission:POST_TO_GL');
  });

  it('supports organisation audit-events, company creation, and scoped invitation acceptance under NOBYPASSRLS', async () => {
    const ownerLogin = await login(nonSuperApp, fixture.users.owner.email);

    const orgAudits = await nonSuperApp.inject({
      method: 'GET',
      url: `/api/v1/organisations/${fixture.organisationId}/audit-events`,
      headers: authHeaders(ownerLogin.cookies),
    });
    expect(orgAudits.statusCode, orgAudits.body).toBe(200);
    expect(orgAudits.body).not.toContain(foreignOrgAuditId);

    const createCoRes = await nonSuperApp.inject({
      method: 'POST',
      url: `/api/v1/organisations/${fixture.organisationId}/companies`,
      headers: authHeaders(ownerLogin.cookies),
      payload: {
        legalName: 'NonSuper Created Co Ltd',
        entityType: 'PRIVATE_LIMITED',
        industry: 'TRADING_DISTRIBUTION',
        address: 'House 42, Banani, Dhaka 1213',
        phone: '+8801711000000',
        reportingFramework: 'IFRS_FOR_SMES_BFRS',
        coaPreset: 'SERVICE',
      },
    });
    expect(createCoRes.statusCode, createCoRes.body).toBe(201);
    const createdCompanyId = createCoRes.json().company.id as string;
    expect(createdCompanyId).toBeTruthy();
    expect(createCoRes.json().onboarding.companyId).toBe(createdCompanyId);

    // Invite a user scoped to Company Alpha and accept under NOBYPASSRLS (exercises audit_event_scopes insert)
    const invitedEmail = `invited-rls-${randomUUID().slice(0, 8)}@example.test`;
    const inviteRes = await nonSuperApp.inject({
      method: 'POST',
      url: `/api/v1/organisations/${fixture.organisationId}/invitations`,
      headers: authHeaders(ownerLogin.cookies),
      payload: {
        email: invitedEmail,
        role: 'ACCOUNTANT',
        companyIds: [fixture.companies.alpha.id],
      },
    });
    expect(inviteRes.statusCode, inviteRes.body).toBe(201);
    const sentMail = emailSender.messages.find((m) => m.to === invitedEmail);
    expect(sentMail).toBeTruthy();
    const inviteToken = tokenFromEmail(sentMail!.text, 'accept-invitation');

    const acceptRes = await nonSuperApp.inject({
      method: 'POST',
      url: '/api/v1/auth/invitations/accept',
      payload: {
        token: inviteToken,
        name: 'Invited RLS Accountant',
        password: 'Correct-Horse-Battery-99',
      },
    });
    expect(acceptRes.statusCode, acceptRes.body).toBe(200);
    expect(acceptRes.json().companies.map((c: { id: string }) => c.id)).toEqual([fixture.companies.alpha.id]);
  });

  it('accepts an ADMIN invitation with no active companies under NOBYPASSRLS', async () => {
    const emptyOrgId = await seedOrganisation(database.pool, `Empty NonSuper Org ${randomUUID().slice(0, 8)}`);
    const emptyOwnerEmail = `empty-owner-${randomUUID().slice(0, 8)}@example.test`;
    const emptyOwnerId = await seedUser(database.pool, {
      email: emptyOwnerEmail,
      name: 'Empty Org Owner',
    });
    await seedMembership(database.pool, emptyOrgId, emptyOwnerId, 'OWNER');

    const emptyOwnerLogin = await login(nonSuperApp, emptyOwnerEmail);
    const invitedAdminEmail = `empty-admin-${randomUUID().slice(0, 8)}@example.test`;
    const inviteRes = await nonSuperApp.inject({
      method: 'POST',
      url: `/api/v1/organisations/${emptyOrgId}/invitations`,
      headers: authHeaders(emptyOwnerLogin.cookies),
      payload: {
        email: invitedAdminEmail,
        role: 'ADMIN',
        companyIds: [],
      },
    });
    expect(inviteRes.statusCode, inviteRes.body).toBe(201);
    const sentMail = emailSender.messages.find((m) => m.to === invitedAdminEmail);
    expect(sentMail).toBeTruthy();
    const inviteToken = tokenFromEmail(sentMail!.text, 'accept-invitation');

    const acceptRes = await nonSuperApp.inject({
      method: 'POST',
      url: '/api/v1/auth/invitations/accept',
      payload: {
        token: inviteToken,
        name: 'Empty Org Admin',
        password: 'Correct-Horse-Battery-99',
      },
    });
    expect(acceptRes.statusCode, acceptRes.body).toBe(200);
    expect(acceptRes.json().companies).toEqual([]);
    expect(acceptRes.json().activeCompanyId).toBeNull();

    const auditRows = await withOrganisationContext(nonSuperPool, { organisationId: emptyOrgId }, async (client) => {
      const res = await client.query<{
        organisation_id: string | null;
        company_id: string | null;
        action: string;
      }>(
        `SELECT organisation_id, company_id, action
           FROM audit_events
          WHERE organisation_id = $1
            AND action = 'auth.login.succeeded'
            AND after_json->>'viaInvitation' = 'true'
          ORDER BY created_at DESC
          LIMIT 1`,
        [emptyOrgId],
      );
      return res.rows;
    });
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0]).toEqual({
      organisation_id: emptyOrgId,
      company_id: null,
      action: 'auth.login.succeeded',
    });
  });
});

describe('applyRlsRoleIfBypass per-pool caching and non-bypass behavior', () => {
  it('re-checks role existence when has_rls_role is false and caches true once available', async () => {
    const pool = {} as Pool;
    const queries: string[] = [];
    let roleExists = false;

    const client = {
      query: async (sql: string) => {
        queries.push(sql);
        if (sql.includes('FROM pg_roles')) {
          return { rows: [{ rolsuper: true, rolbypassrls: false, has_rls_role: roleExists }] };
        }
        return { rows: [] };
      },
    } as unknown as PoolClient;

    await applyRlsRoleIfBypass(client, pool);
    expect(queries.some((q) => q.includes('SET LOCAL ROLE'))).toBe(false);

    roleExists = true;
    await applyRlsRoleIfBypass(client, pool);
    expect(queries.filter((q) => q.includes('FROM pg_roles'))).toHaveLength(2);
    expect(queries.filter((q) => q.includes(`SET LOCAL ROLE ${RLS_APP_ROLE}`))).toHaveLength(1);

    await applyRlsRoleIfBypass(client, pool);
    expect(queries.filter((q) => q.includes('FROM pg_roles'))).toHaveLength(2);
    expect(queries.filter((q) => q.includes(`SET LOCAL ROLE ${RLS_APP_ROLE}`))).toHaveLength(2);
  });

  it('caches non-bypass roles without issuing SET LOCAL ROLE', async () => {
    const pool = {} as Pool;
    const queries: string[] = [];

    const client = {
      query: async (sql: string) => {
        queries.push(sql);
        if (sql.includes('FROM pg_roles')) {
          return { rows: [{ rolsuper: false, rolbypassrls: false, has_rls_role: true }] };
        }
        return { rows: [] };
      },
    } as unknown as PoolClient;

    await applyRlsRoleIfBypass(client, pool);
    await applyRlsRoleIfBypass(client, pool);
    expect(queries.filter((q) => q.includes('FROM pg_roles'))).toHaveLength(1);
    expect(queries.some((q) => q.includes('SET LOCAL ROLE'))).toBe(false);
  });
});
