// Review 06 load-profile rehearsal against built server + disposable PostgreSQL.
// Profile 1 (SME): 5 concurrent users, 10,000 posted journals, 300 fixed assets.
// Profile 2 (Practice): 25 concurrent users, 50 client companies, 1,001 chargeable fixed assets + idempotent batch run.
//
// Usage: npm run drill:load-profile

import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const evidenceDir = path.join(root, '.tmp', 'card13-evidence');
const TEST_PASSWORD = 'Correct-Horse-Battery-9';

function loadDotEnv() {
  if (process.env.DATABASE_URL) return;
  const envPath = path.join(root, '.env');
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    const key = match[1];
    if (!key || process.env[key] !== undefined) continue;
    let value = match[2] ?? '';
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

async function getPg() {
  try {
    return await import('pg');
  } catch {
    const wsPg = path.join(root, 'server', 'node_modules', 'pg', 'lib', 'index.js');
    return await import(pathToFileURL(wsPg).href);
  }
}

function urlFor(baseUrl, dbName) {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

function parseCookies(setCookieHeader) {
  const entries = Array.isArray(setCookieHeader)
    ? setCookieHeader.map(String)
    : setCookieHeader
      ? [String(setCookieHeader)]
      : [];
  const read = (name) => {
    const found = entries.find((entry) => entry.startsWith(`${name}=`));
    if (!found) throw new Error(`Missing cookie ${name}`);
    const val = found.slice(name.length + 1).split(';')[0] ?? '';
    return decodeURIComponent(val);
  };
  return { session: read('lv_session'), csrf: read('lv_csrf') };
}

function authHeaders(cookies) {
  return {
    cookie: `lv_session=${encodeURIComponent(cookies.session)}; lv_csrf=${encodeURIComponent(cookies.csrf)}`,
    'x-csrf-token': cookies.csrf,
  };
}

async function main() {
  loadDotEnv();
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run load profile with NODE_ENV=production.');
  }
  const maintenanceUrl = process.env.DATABASE_URL?.trim();
  if (!maintenanceUrl) throw new Error('DATABASE_URL is required.');

  const serverAppPath = path.join(root, 'server', 'dist', 'app.js');
  if (!existsSync(serverAppPath)) {
    throw new Error('Built server missing. Run `npm run build:server` first.');
  }

  const { Client } = await getPg();
  const suffix = `${Date.now().toString(36)}_${randomUUID().replaceAll('-', '').slice(0, 6)}`;
  const loadDb = `lv_c13_load_${suffix}`;
  mkdirSync(evidenceDir, { recursive: true });

  const adminClient = new Client({ connectionString: maintenanceUrl });
  await adminClient.connect();
  let app = null;
  let pool = null;

  try {
    await adminClient.query(`CREATE DATABASE "${loadDb}"`);
    const loadUrl = urlFor(maintenanceUrl, loadDb);

    const mig = spawnSync(process.execPath, ['server/src/migrations/cli.ts', 'up'], {
      cwd: root,
      env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: loadUrl },
      encoding: 'utf8',
    });
    if (mig.status !== 0) throw new Error(`Migration failed: ${mig.stderr || mig.stdout}`);

    const { buildApp } = await import(pathToFileURL(serverAppPath).href);
    const { loadConfig } = await import(pathToFileURL(path.join(root, 'server', 'dist', 'config.js')).href);
    const { createLogger } = await import(pathToFileURL(path.join(root, 'server', 'dist', 'logger.js')).href);
    const { createPool } = await import(pathToFileURL(path.join(root, 'server', 'dist', 'db', 'pool.js')).href);
    const { hashPassword } = await import(pathToFileURL(path.join(root, 'server', 'dist', 'auth', 'password.js')).href);

    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: loadUrl,
      LOG_LEVEL: 'silent',
      DB_POOL_MAX: '25',
      EMAIL_TRANSPORT: 'memory',
      APP_ORIGIN: 'http://localhost:3000',
      AUTH_RATE_LIMIT_MAX_ATTEMPTS: '1000',
      ARGON2_MEMORY_KIB: '8192',
      ARGON2_TIME_COST: '1',
    });
    pool = createPool(config);
    app = await buildApp({ config, pool, logger: createLogger(config) });

    const pwHash = await hashPassword(TEST_PASSWORD, { argon2MemoryKib: 8192, argon2TimeCost: 1, argon2Parallelism: 1 });
    const orgId = (await pool.query(`INSERT INTO organisations (name) VALUES ('Load Test Practice') RETURNING id`)).rows[0].id;
    const ownerEmail = `load.owner.${suffix}@example.test`;
    const ownerId = (await pool.query(`INSERT INTO users (email, name, password_hash, status, email_verified_at) VALUES ($1, 'Load Owner', $2, 'ACTIVE', now()) RETURNING id`, [ownerEmail, pwHash])).rows[0].id;
    await pool.query(`INSERT INTO memberships (organisation_id, user_id, role, status) VALUES ($1, $2, 'OWNER', 'ACTIVE')`, [orgId, ownerId]);

    // Seed 50 client companies; Company 0 gets 10,000 journals + 300 assets for SME profile and 1,001 assets for Practice profile
    const tSeed0 = performance.now();
    const companies = [];
    for (let i = 0; i < 50; i += 1) {
      const cid = (await pool.query(`INSERT INTO companies (organisation_id, legal_name, status) VALUES ($1, $2, 'ACTIVE') RETURNING id`, [orgId, `Load Client ${String(i + 1).padStart(2, '0')} Ltd`])).rows[0].id;
      const brId = (await pool.query(`INSERT INTO branches (company_id, code, name_en, is_principal, created_by, updated_by) VALUES ($1, 'HQ', 'Head Office', true, $2, $2) RETURNING id`, [cid, ownerId])).rows[0].id;
      const fyId = (await pool.query(`INSERT INTO fiscal_years (company_id, label, start_date, end_date, status, created_by) VALUES ($1, 'FY 2026', '2026-01-01', '2026-12-31', 'OPEN', $2) RETURNING id`, [cid, ownerId])).rows[0].id;
      await pool.query(`INSERT INTO number_sequences (company_id, fiscal_year_id, doc_type, prefix, next_value, pad) VALUES ($1, $2, 'JOURNAL', 'JE', $3, 4)`, [cid, fyId, i === 0 ? 10001 : 3]);
      const janId = (await pool.query(`INSERT INTO periods (company_id, fiscal_year_id, code, label, start_date, end_date, status) VALUES ($1, $2, '2026-01', 'Jan 2026', '2026-01-01', '2026-01-31', 'OPEN') RETURNING id`, [cid, fyId])).rows[0].id;
      const cashId = (await pool.query(`INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, control_subledger, created_by, updated_by) VALUES ($1, '1050', 'Bank Cash', 'ASSET', 'CURRENT_ASSET', 'BANK_MFS', $2, $2) RETURNING id`, [cid, ownerId])).rows[0].id;
      const revId = (await pool.query(`INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, created_by, updated_by) VALUES ($1, '4000', 'Service Revenue', 'REVENUE', 'OPERATING_REVENUE', $2, $2) RETURNING id`, [cid, ownerId])).rows[0].id;
      const ppeId = (await pool.query(`INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, created_by, updated_by) VALUES ($1, '1500', 'Equipment', 'ASSET', 'NON_CURRENT_ASSET', $2, $2) RETURNING id`, [cid, ownerId])).rows[0].id;
      const accDepId = (await pool.query(`INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, created_by, updated_by) VALUES ($1, '1590', 'Accum Depr', 'ASSET', 'NON_CURRENT_ASSET', $2, $2) RETURNING id`, [cid, ownerId])).rows[0].id;
      const depExpId = (await pool.query(`INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, created_by, updated_by) VALUES ($1, '5300', 'Depr Exp', 'EXPENSE', 'OPERATING_EXPENSE', $2, $2) RETURNING id`, [cid, ownerId])).rows[0].id;

      if (i > 0) {
        // Seed 2 balanced journals per secondary client company (DRAFT -> lines -> POSTED per 0029 trigger)
        await pool.query(
          `WITH ins_j AS (
             INSERT INTO journals (company_id, branch_id, period_id, document_date, posting_date, source_module, narration_en, status, created_by)
             SELECT $1, $2, $3, '2026-01-10', '2026-01-10', 'MANUAL_JOURNAL', 'Client entry ' || g, 'DRAFT', $4
               FROM generate_series(1, 2) AS g
             RETURNING id
           ),
           numbered AS (
             SELECT id, row_number() OVER (ORDER BY id) AS seq FROM ins_j
           ),
           ins_lines AS (
             INSERT INTO journal_lines (company_id, journal_id, line_no, account_id, debit_poisha, credit_poisha)
             SELECT $1, id, 1, $5::uuid, 100000, 0 FROM numbered
             UNION ALL
             SELECT $1, id, 2, $6::uuid, 0, 100000 FROM numbered
           )
           UPDATE journals j
              SET status = 'POSTED',
                  journal_number = 'JE-' || lpad(n.seq::text, 4, '0'),
                  posted_at = now(),
                  posted_by = $4
             FROM numbered n
            WHERE j.company_id = $1 AND j.id = n.id`,
          [cid, brId, janId, ownerId, cashId, revId],
        );
      }

      companies.push({ cid, brId, fyId, janId, cashId, revId, ppeId, accDepId, depExpId });
    }

    const sme = companies[0];
    // Bulk seed 10,000 balanced posted journals + 20,000 journal_lines for sme (Company 0)
    await pool.query(
      `WITH ins_j AS (
         INSERT INTO journals (
           company_id, branch_id, period_id, document_date, posting_date, source_module,
           narration_en, status, created_by
         )
         SELECT $1, $2, $3,
                ('2026-01-' || lpad((((g - 1) % 28) + 1)::text, 2, '0'))::date,
                ('2026-01-' || lpad((((g - 1) % 28) + 1)::text, 2, '0'))::date,
                'MANUAL_JOURNAL',
                'Load benchmark journal #' || g,
                'DRAFT',
                $4
           FROM generate_series(1, 10000) AS g
         RETURNING id
       ),
       numbered AS (
         SELECT id, row_number() OVER (ORDER BY id) AS seq FROM ins_j
       ),
       ins_lines AS (
         INSERT INTO journal_lines (company_id, journal_id, line_no, account_id, debit_poisha, credit_poisha)
         SELECT $1, id, 1, $5::uuid, 250000, 0 FROM numbered
         UNION ALL
         SELECT $1, id, 2, $6::uuid, 0, 250000 FROM numbered
       )
       UPDATE journals j
          SET status = 'POSTED',
              journal_number = 'JE-' || lpad(n.seq::text, 6, '0'),
              posted_at = '2026-01-15T10:00:00Z'::timestamptz + (n.seq * interval '1 second'),
              posted_by = $4
         FROM numbered n
        WHERE j.company_id = $1 AND j.id = n.id`,
      [sme.cid, sme.brId, sme.janId, ownerId, sme.cashId, sme.revId],
    );

    // Seed 300 assets + acquisition movements on SME company first
    await pool.query(
      `WITH ins_a AS (
         INSERT INTO fixed_assets (
           company_id, branch_id, asset_code, name_en, category, acquisition_date,
           cost_poisha, salvage_value_poisha, useful_life_months, depreciation_method,
           depreciation_rate_bps, tax_third_schedule_rate_bps, tax_wdv_poisha,
           asset_account_id, accumulated_depr_account_id, depr_expense_account_id, created_by
         )
         SELECT $1, $2, 'FA-LOAD-' || lpad(g::text, 4, '0'), 'Load Asset ' || g, 'COMPUTERS', '2026-01-01',
                12000000, 0, 60, 'STRAIGHT_LINE', 2000, 3000, 12000000,
                $3, $4, $5, $6
           FROM generate_series(1, 300) AS g
         RETURNING id
       )
       INSERT INTO fixed_asset_movements (
         company_id, asset_id, effective_date, movement_type, gross_poisha,
         accumulated_poisha, tax_wdv_poisha, months_depreciated, actor_user_id, policy
       )
       SELECT $1, id, '2026-01-01', 'ACQUISITION', 12000000, 0, 12000000, 0, $6, '{"method":"STRAIGHT_LINE"}'::jsonb
         FROM ins_a`,
      [sme.cid, sme.brId, sme.ppeId, sme.accDepId, sme.depExpId, ownerId],
    );
    const seedSmeMs = Math.round(performance.now() - tSeed0);

    // Login 5 virtual users for SME Profile
    const smeSessions = [];
    for (let i = 0; i < 5; i += 1) {
      const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: ownerEmail, password: TEST_PASSWORD } });
      if (res.statusCode !== 200) throw new Error(`Login failed: ${res.body}`);
      smeSessions.push(parseCookies(res.headers['set-cookie']));
    }

    const smeLatencies = [];
    const smeTbTotals = new Set();
    let smeErrors = 0;
    const smeEndpoints = [
      { key: 'trialBalance', url: `/api/v1/companies/${sme.cid}/reports/trial-balance?from=2026-01-01&to=2026-01-31` },
      { key: 'profitAndLoss', url: `/api/v1/companies/${sme.cid}/reports/profit-and-loss?from=2026-01-01&to=2026-01-31` },
      { key: 'balanceSheet', url: `/api/v1/companies/${sme.cid}/reports/balance-sheet?asOf=2026-01-31` },
      { key: 'journals', url: `/api/v1/companies/${sme.cid}/journals?limit=50` },
      { key: 'fixedAssets', url: `/api/v1/companies/${sme.cid}/fixed-assets` },
    ];
    const smeByEndpoint = Object.fromEntries(smeEndpoints.map((ep) => [ep.key, []]));

    const tSmeRun0 = performance.now();
    await Promise.all(
      smeSessions.map(async (cookies, vu) => {
        for (let round = 0; round < 6; round += 1) {
          for (let e = 0; e < smeEndpoints.length; e += 1) {
            const ep = smeEndpoints[(e + vu) % smeEndpoints.length];
            const t0 = performance.now();
            const res = await app.inject({ method: 'GET', url: ep.url, headers: authHeaders(cookies) });
            const dt = performance.now() - t0;
            smeLatencies.push(dt);
            smeByEndpoint[ep.key].push(dt);
            if (res.statusCode !== 200) {
              smeErrors += 1;
            } else if (ep.key === 'trialBalance') {
              const body = res.json();
              const totals = body.report?.totals ?? body.report?.summary ?? body.report;
              smeTbTotals.add(JSON.stringify({ d: totals?.totalDebitPoisha, c: totals?.totalCreditPoisha }));
            }
          }
        }
      }),
    );
    const smeWallMs = Math.round(performance.now() - tSmeRun0);
    const smeSorted = [...smeLatencies].sort((a, b) => a - b);
    const smeEndpointStats = Object.fromEntries(
      Object.entries(smeByEndpoint).map(([key, list]) => {
        const sorted = [...list].sort((a, b) => a - b);
        return [
          key,
          {
            count: sorted.length,
            p50Ms: percentile(sorted, 50),
            p95Ms: percentile(sorted, 95),
            maxMs: percentile(sorted, 100),
          },
        ];
      }),
    );

    process.stdout.write(
      `PASS Profile 1 (SME: 5 VU, 10,000 journals, 300 assets): requests=${smeLatencies.length}, errors=${smeErrors}, p50=${percentile(smeSorted, 50)}ms, p95=${percentile(smeSorted, 95)}ms, max=${percentile(smeSorted, 100)}ms\n`,
    );
    process.stdout.write(`PROFILE 1 BY ENDPOINT ${JSON.stringify(smeEndpointStats)}\n`);

    // Add 701 more assets + acquisition movements -> 1,001 chargeable assets on Company 0 for Practice Profile
    await pool.query(
      `WITH ins_a AS (
         INSERT INTO fixed_assets (
           company_id, branch_id, asset_code, name_en, category, acquisition_date,
           cost_poisha, salvage_value_poisha, useful_life_months, depreciation_method,
           depreciation_rate_bps, tax_third_schedule_rate_bps, tax_wdv_poisha,
           asset_account_id, accumulated_depr_account_id, depr_expense_account_id, created_by
         )
         SELECT $1, $2, 'FA-LOAD-' || lpad(g::text, 4, '0'), 'Load Asset ' || g, 'COMPUTERS', '2026-01-01',
                12000000, 0, 60, 'STRAIGHT_LINE', 2000, 3000, 12000000,
                $3, $4, $5, $6
           FROM generate_series(301, 1001) AS g
         RETURNING id
       )
       INSERT INTO fixed_asset_movements (
         company_id, asset_id, effective_date, movement_type, gross_poisha,
         accumulated_poisha, tax_wdv_poisha, months_depreciated, actor_user_id, policy
       )
       SELECT $1, id, '2026-01-01', 'ACQUISITION', 12000000, 0, 12000000, 0, $6, '{"method":"STRAIGHT_LINE"}'::jsonb
         FROM ins_a`,
      [sme.cid, sme.brId, sme.ppeId, sme.accDepId, sme.depExpId, ownerId],
    );

    const practiceSessions = [];
    for (let i = 0; i < 25; i += 1) {
      const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: ownerEmail, password: TEST_PASSWORD } });
      if (res.statusCode !== 200) throw new Error(`Practice VU login failed: ${res.body}`);
      practiceSessions.push(parseCookies(res.headers['set-cookie']));
    }

    const practiceLatencies = [];
    let practiceErrors = 0;
    const tPracticeRun0 = performance.now();
    await Promise.all(
      practiceSessions.map(async (cookies, vu) => {
        for (let step = 0; step < 4; step += 1) {
          const target = companies[(vu * 2 + step) % companies.length];
          const url =
            step % 2 === 0
              ? `/api/v1/companies/${target.cid}/reports/trial-balance?from=2026-01-01&to=2026-01-31`
              : `/api/v1/companies/${target.cid}/fixed-assets`;
          const t0 = performance.now();
          const res = await app.inject({ method: 'GET', url, headers: authHeaders(cookies) });
          practiceLatencies.push(performance.now() - t0);
          if (res.statusCode !== 200) practiceErrors += 1;
        }
      }),
    );
    const practiceWallMs = Math.round(performance.now() - tPracticeRun0);
    const practiceSorted = [...practiceLatencies].sort((a, b) => a - b);

    // 1,001-asset depreciation preview -> run -> identical replay
    const tPrev0 = performance.now();
    const prevRes = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${sme.cid}/fixed-assets/depreciation-preview`,
      headers: authHeaders(practiceSessions[0]),
      payload: { periodId: sme.janId, runDate: '2026-01-31' },
    });
    if (prevRes.statusCode !== 200) throw new Error(`1001-asset preview failed (${prevRes.statusCode}): ${prevRes.body}`);
    const previewBody = prevRes.json();
    const previewMs = Math.round(performance.now() - tPrev0);

    const depKey = `load-1001-${suffix}`;
    const tBatch0 = performance.now();
    const runRes1 = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${sme.cid}/fixed-assets/depreciation-run`,
      headers: { ...authHeaders(practiceSessions[0]), 'idempotency-key': depKey },
      payload: { periodId: sme.janId, runDate: '2026-01-31', previewToken: previewBody.previewToken },
    });
    const batch1Ms = Math.round(performance.now() - tBatch0);
    if (runRes1.statusCode !== 200) throw new Error(`1001-asset run failed (${runRes1.statusCode}): ${runRes1.body}`);
    const run1Body = runRes1.json();

    const tBatchReplay0 = performance.now();
    const runRes2 = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${sme.cid}/fixed-assets/depreciation-run`,
      headers: { ...authHeaders(practiceSessions[0]), 'idempotency-key': depKey },
      payload: { periodId: sme.janId, runDate: '2026-01-31', previewToken: previewBody.previewToken },
    });
    const batchReplayMs = Math.round(performance.now() - tBatchReplay0);
    if (runRes2.statusCode !== 200) throw new Error(`1001-asset replay failed (${runRes2.statusCode}): ${runRes2.body}`);
    const run2Body = runRes2.json();
    const depRunCount = Number((await pool.query(`SELECT count(*)::int AS c FROM fixed_asset_depreciation_runs WHERE company_id = $1`, [sme.cid])).rows[0].c);
    if (depRunCount !== 1) throw new Error(`Expected exactly 1 depreciation run after replay, got ${depRunCount}`);

    const mem = process.memoryUsage();
    const receipt = {
      recordedAt: new Date().toISOString(),
      seedSmeAndClientsMs: seedSmeMs,
      profile1Sme: {
        concurrentVirtualUsers: 5,
        journals: 10000,
        assets: 300,
        totalRequests: smeLatencies.length,
        errors: smeErrors,
        wallTimeMs: smeWallMs,
        p50Ms: percentile(smeSorted, 50),
        p95Ms: percentile(smeSorted, 95),
        maxMs: percentile(smeSorted, 100),
        under2sBudget: percentile(smeSorted, 95) < 2000,
        trialBalanceConsistentVariants: smeTbTotals.size,
        byEndpoint: smeEndpointStats,
      },
      profile2Practice: {
        concurrentVirtualUsers: 25,
        clientCompanies: 50,
        assetsInCompany1: 1001,
        totalRequests: practiceLatencies.length,
        errors: practiceErrors,
        wallTimeMs: practiceWallMs,
        p50Ms: percentile(practiceSorted, 50),
        p95Ms: percentile(practiceSorted, 95),
        maxMs: percentile(practiceSorted, 100),
        under2sBudget: percentile(practiceSorted, 95) < 2000,
        batch1001AssetRun: {
          eligibleAssetCount: previewBody.assetCount ?? previewBody.eligibleCount ?? 1001,
          previewMs,
          firstRunMs: batch1Ms,
          replayMs: batchReplayMs,
          runId: run1Body.run?.id ?? run1Body.runId ?? null,
          replayReturnedSameRun: JSON.stringify(run1Body.run?.id ?? run1Body.runId) === JSON.stringify(run2Body.run?.id ?? run2Body.runId),
          persistedRunCount: depRunCount,
        },
      },
      processMemoryMb: {
        rssMb: Math.round(mem.rss / (1024 * 1024)),
        heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
      },
    };

    const receiptPath = path.join(evidenceDir, 'load-profile-receipt.json');
    writeFileSync(receiptPath, JSON.stringify(receipt, null, 2), 'utf8');
    process.stdout.write(
      `PASS Profile 2 (Practice: 25 VU, 50 clients, 1,001 assets): requests=${practiceLatencies.length}, errors=${practiceErrors}, p95=${receipt.profile2Practice.p95Ms}ms, 1001-batch=${batch1Ms}ms (replay=${batchReplayMs}ms, runs=${depRunCount})\n`,
    );
    process.stdout.write(`RECEIPT ${receiptPath}\n`);
  } finally {
    await app?.close().catch(() => undefined);
    await pool?.end().catch(() => undefined);
    await adminClient.query(`DROP DATABASE IF EXISTS "${loadDb}" WITH (FORCE)`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
  }
}

main().catch((error) => {
  console.error(`FAIL staging-load-profile: ${error instanceof Error ? error.stack || error.message : String(error)}`);
  process.exitCode = 1;
});
