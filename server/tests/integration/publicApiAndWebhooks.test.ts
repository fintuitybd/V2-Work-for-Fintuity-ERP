import { z } from 'zod';
import { publishEvent } from '../../src/platform/webhookService.ts';
import { createHmac, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, it, expect, vi } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { createLogger } from '../../src/logger.ts';
import { withTenantContext } from '../../src/db/transaction.ts';
import { migrateUp } from '../../src/migrations/runner.ts';
import { seedBaselineFixture, type BaselineFixture } from '../helpers/baselineFixture.ts';
import { authed, testConfig, type AppInstance } from '../helpers/identity.ts';
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from '../helpers/testDatabase.ts';

describe.skipIf(!testDatabaseUrl())('public API v2 and signed deliveries', () => {
  let db: TestDatabase, app: AppInstance, f: BaselineFixture, a: BaselineFixture['companies']['alpha'];
  const endpoint = 'https://receiver.example/notify';
  const admin = (path: string, payload?: Record<string, unknown>, user = f.users.owner) =>
    authed(app, user.cookies, 'POST', '/api/v1/companies/' + a.id + '/integrations/' + path, payload);
  const issue = async (scopes: string[], kind = 'api_key', rateLimit = 60, user = f.users.owner) => {
    const response = await admin('credentials', { kind, scopes, rateLimit }, user);
    expect(response.statusCode, response.body).toBe(201);
    return response.json();
  };
  const invoices = (headers: Record<string, string>, company = a.id) =>
    app.inject({ method: 'GET', url: '/api/v2/companies/' + company + '/invoices', headers });
  beforeAll(async () => {
    db = await createTestDatabase();
    await migrateUp({ pool: db.pool, nodeEnv: 'test' });
    const config = testConfig(db.url, {
      JOB_WORKER_ENABLED: 'true',
      JOB_POLL_INTERVAL_MS: '500',
      WEBHOOK_SIGNING_KEY: randomBytes(32).toString('hex'),
      WEBHOOK_ENDPOINTS: endpoint,
    });
    app = await buildApp({ pool: db.pool, config, logger: createLogger(config) });
    f = await seedBaselineFixture(db.pool, app);
    a = f.companies.alpha;
  }, 90000);
  afterAll(async () => {
    await app?.close();
    await db?.cleanup();
  });
  it('publishes the contract and denies anonymous access', async () => {
    const spec = (await app.inject('/api/v2/openapi.json')).json();
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.paths['/companies/{companyId}/invoices'].get.security).toEqual([
      { apiKey: [] },
      { oauth2: ['sales:read'] },
    ]);
    expect(Object.keys(spec.webhooks).sort()).toEqual([
      'invoice.posted',
      'journal.posted',
      'payment.received',
      'period.closed',
    ]);
    const anonymous = await invoices({});
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.headers['www-authenticate']).toMatch(/^Bearer/);
  });
  it('checks tenant and scope, stores digests and atomically enforces a per-key quota', async () => {
    const key = await issue(['sales:read'], 'api_key', 2);
    const headers = { 'x-api-key': key.apiKey };
    const responses = await Promise.all([invoices(headers), invoices(headers), invoices(headers)]);
    expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 200, 429]);
    const second = await issue(['sales:read']);
    expect((await invoices({ 'x-api-key': second.apiKey }, f.companies.beta.id)).statusCode).toBe(403);
    expect((await invoices({ 'x-api-key': (await issue(['journals:write'])).apiKey })).statusCode).toBe(403);
    const stored = await withTenantContext(db.pool, { companyId: a.id, organisationId: f.organisationId }, (c) =>
      c.query('SELECT * FROM api_credentials'),
    );
    expect(JSON.stringify(stored.rows)).not.toContain(key.apiKey.split('.').at(-1));
    const hidden = await withTenantContext(
      db.pool,
      { companyId: f.companies.beta.id, organisationId: f.organisationId },
      (client) => client.query('SELECT id FROM api_credentials'),
    );
    expect(hidden.rowCount).toBe(0);
    expect(stored.rows.every((row) => row.company_id === a.id)).toBe(true);
  });
  it('exchanges Basic credentials, narrows scopes and invalidates outstanding access on revocation', async () => {
    const c = await issue(['sales:read'], 'oauth_client');
    const token = (scope: string, secret = c.clientSecret) =>
      app.inject({
        method: 'POST',
        url: '/api/v2/oauth/token',
        headers: {
          authorization: 'Basic ' + Buffer.from(c.clientId + ':' + secret).toString('base64'),
          'content-type': 'application/x-www-form-urlencoded',
        },
        payload: 'grant_type=client_credentials&scope=' + scope,
      });
    expect((await token('sales:read', 'wrong')).statusCode).toBe(401);
    expect((await token('journals:write')).json().error).toBe('invalid_scope');
    const response = await token('sales:read');
    expect(response.json()).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'sales:read' });
    const headers = { authorization: 'Bearer ' + response.json().access_token };
    expect((await invoices(headers)).statusCode).toBe(200);
    expect((await admin('credentials/' + c.id + '/revoke')).statusCode).toBe(204);
    expect((await invoices(headers)).statusCode).toBe(401);
    expect((await token('sales:read')).statusCode).toBe(401);
  });
  const draft = async (branchId = a.branches.hq.id) => {
    const result = await authed(app, f.users.owner.cookies, 'POST', '/api/v1/companies/' + a.id + '/journals', {
      date: '2026-02-14',
      branchId,
      narration: 'Integration posting',
      attachmentReference: 'TEST-EVIDENCE',
      lines: [
        { accountId: a.accounts.cash.id, debit: '10.00', credit: '0' },
        { accountId: a.accounts.capital.id, debit: '0', credit: '10.00' },
      ],
    });
    expect(result.statusCode, result.body).toBe(201);
    return result.json().journal.id as string;
  };
  const post = (id: string, apiKey: string, key?: string) =>
    app.inject({
      method: 'POST',
      url: '/api/v2/companies/' + a.id + '/journals/' + id + '/post',
      headers: { 'x-api-key': apiKey, ...(key ? { 'idempotency-key': key } : {}) },
    });

  it('describes validation fields and journal conflict details in OpenAPI', async () => {
    const spec = (await app.inject('/api/v2/openapi.json')).json();
    const responses = spec.paths['/companies/{companyId}/journals/{journalId}/post'].post.responses;
    const { apiKey } = await issue(['journals:write']);
    const invalid = await post('invalid', apiKey, 'invalid-journal');
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().fieldErrors.journalId).toBeDefined();
    expect(z.fromJSONSchema(responses[400].content['application/json'].schema).parse(invalid.json())).toEqual(
      invalid.json(),
    );
    const id = await draft();
    expect((await post(id, apiKey, 'contract-original')).statusCode).toBe(200);
    const conflict = await post(id, apiKey, 'contract-new');
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().details.journalNumber).toBeTruthy();
    expect(z.fromJSONSchema(responses[409].content['application/json'].schema).parse(conflict.json())).toEqual(
      conflict.json(),
    );
  });
  it('honors grant changes and dimensions on existing keys and rejects a forbidden scope', async () => {
    const user = f.users.alphaAccountant;
    const { apiKey } = await issue(['sales:read', 'journals:write'], 'api_key', 60, user);
    expect(
      (await admin('credentials', { kind: 'api_key', scopes: ['journals:write'] }, f.users.alphaAuditor)).statusCode,
    ).toBe(403);
    const path = '/api/v1/companies/' + a.id + '/roles';
    const role = await authed(app, f.users.owner.cookies, 'POST', path, {
      name: 'HQ API',
      preset: 'ACCOUNTANT',
      allowedBranchIds: [a.branches.hq.id],
    });
    expect(role.statusCode, role.body).toBe(201);
    const assigned = await authed(app, f.users.owner.cookies, 'PATCH', path + '/members/' + user.id, {
      roleId: role.json().role.id,
    });
    expect(assigned.statusCode, assigned.body).toBe(200);
    expect((await invoices({ 'x-api-key': apiKey })).statusCode).toBe(403);
    expect((await post(await draft(a.branches.ctg.id), apiKey, 'outside')).statusCode).toBe(403);
    expect((await post(await draft(), apiKey, 'inside')).statusCode).toBe(200);
  });

  it('posts once with idempotency, signs the exact bytes and configures exponential retries and a DLQ', async () => {
    const { apiKey } = await issue(['journals:write']);
    const id = await draft();
    const send = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
    try {
      expect(
        (await admin('webhooks', { endpoint: 'https://unknown.example/', events: ['journal.posted'] })).statusCode,
      ).toBe(400);
      const sub = await admin('webhooks', { endpoint, events: ['journal.posted'] });
      expect(sub.statusCode, sub.body).toBe(201);
      const { secret, id: subId } = sub.json();
      expect((await post(id, apiKey)).statusCode).toBe(400);
      const first = await post(id, apiKey, 'key-1');
      expect(first.statusCode, first.body).toBe(200);
      expect(first.json()).toMatchObject({ id, replayed: false });
      expect((await post(id, apiKey, 'key-1')).json()).toMatchObject({ id, replayed: true });
      const other = await draft();
      const conflict = await post(other, apiKey, 'key-1');
      expect(conflict.statusCode, conflict.body).toBe(409);
      expect(conflict.json().code).toBe('IDEMPOTENCY_KEY_CONFLICT');
      await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1), { timeout: 8000 });
      const [url, options] = send.mock.calls[0]!;
      expect(url).toBe(endpoint);
      const body = String(options!.body);
      expect(JSON.parse(body)).toMatchObject({ resourceId: id, companyId: a.id, type: 'journal.posted' });
      expect(options).toMatchObject({
        redirect: 'error',
        method: 'POST',
        headers: { 'X-Fintuity-Signature': 'sha256=' + createHmac('sha256', secret).update(body).digest('hex') },
      });
      const jobs = await db.pool.query(
        "SELECT retry_limit,retry_backoff,dead_letter FROM pgboss.job WHERE name='webhook.delivery'",
      );
      expect(jobs.rows).toEqual([{ retry_limit: 5, retry_backoff: true, dead_letter: 'webhook.delivery.dlq' }]);
      expect((await admin('webhooks/' + subId + '/revoke')).statusCode).toBe(204);
      expect((await post(other, apiKey, 'key-2')).statusCode).toBe(200);
      const postedConflict = await post(other, apiKey, 'key-1');
      expect(postedConflict.statusCode).toBe(409);
      expect(postedConflict.json().code).toBe('IDEMPOTENCY_KEY_CONFLICT');
    } finally {
      send.mockRestore();
    }
  }, 20000);
  it('rolls back queued events and dead-letters failed deliveries without storing the endpoint or secret in jobs', async () => {
    const send = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 503 }));
    const ctx = { companyId: a.id, organisationId: f.organisationId };
    try {
      const response = await admin('webhooks', { endpoint, events: ['period.closed'] });
      expect(response.statusCode, response.body).toBe(201);
      const sub = response.json();
      const emit = (client: import('pg').PoolClient) => publishEvent(client, a.id, 'period.closed', a.periods.feb.id);
      await expect(
        withTenantContext(db.pool, ctx, async (client) => {
          await emit(client);
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      const jobs = () =>
        db.pool.query("SELECT name,data,state FROM pgboss.job WHERE data->'payload'->>'subscriptionId'=$1", [sub.id]);
      expect((await jobs()).rowCount).toBe(0);
      // Shorten the delay and exhaust the retry budget after one retry in this isolated queue.
      await withTenantContext(db.pool, ctx, emit);
      await vi.waitFor(async () => expect((await jobs()).rows[0]?.state).toBe('retry'), { timeout: 8000 });
      await db.pool.query(
        "UPDATE pgboss.job SET retry_limit=retry_count,start_after=now() WHERE data->'payload'->>'subscriptionId'=$1 AND state='retry'",
        [sub.id],
      );
      await vi.waitFor(
        async () => expect((await jobs()).rows.some((job) => job.name === 'webhook.delivery.dlq')).toBe(true),
        { timeout: 8000 },
      );
      expect(send).toHaveBeenCalledTimes(2);
      expect(send.mock.calls[0]?.[1]?.body).toBe(send.mock.calls[1]?.[1]?.body);
      const saved = JSON.stringify((await jobs()).rows);
      expect(saved).not.toContain(sub.secret);
      expect(saved).not.toContain(endpoint);
      expect((await admin('webhooks/' + sub.id + '/revoke')).statusCode).toBe(204);
    } finally {
      send.mockRestore();
    }
  }, 20000);
});
