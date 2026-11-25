// Synthetic staging, populated upgrade, AES-256-GCM encrypted offsite backup/restore,
// least-privilege runtime role, local HTTPS + SMTP smoke, invite/revoke, and scoped tenant exit drill.
//
// Usage: npm run drill:staging-recovery
// Never touches the live application database named in DATABASE_URL and refuses NODE_ENV=production.

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign as cryptoSign,
} from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Writable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const evidenceDir = path.join(root, '.tmp', 'card13-evidence');
const offsiteRoot = path.join(root, '.tmp', 'card13-offsite-vault');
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

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function sha256Buffer(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function urlFor(baseUrl, dbName, credentials) {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  if (credentials) {
    parsed.username = credentials.user;
    parsed.password = credentials.password;
  }
  return parsed.toString();
}

function runSync(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? root,
    env: options.env ?? process.env,
    encoding: 'utf8',
    maxBuffer: 25 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const out = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim();
    throw new Error(`${path.basename(command)} exited with ${result.status}: ${out.slice(0, 2000)}`);
  }
  return `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim();
}

function binaryMajor(candidate) {
  const result = spawnSync(candidate, ['--version'], { encoding: 'utf8' });
  if (result.status !== 0) return 0;
  const match = /(\d+)(?:\.\d+)?/.exec(`${result.stdout ?? ''}${result.stderr ?? ''}`);
  return match ? Number(match[1]) : 0;
}

function findPostgresBinary(name, preferredMajor) {
  const override = process.env[name.toUpperCase()]?.trim();
  if (override && existsSync(override)) return override;
  const candidates = [];
  const locator = spawnSync(process.platform === 'win32' ? 'where' : 'which', [name], { encoding: 'utf8' });
  if (locator.status === 0) {
    for (const line of (locator.stdout ?? '').split(/\r?\n/)) {
      if (line.trim()) candidates.push(line.trim());
    }
  }
  if (process.platform === 'win32') {
    for (const rootPath of ['C:\\Program Files\\PostgreSQL', 'C:\\Program Files (x86)\\PostgreSQL']) {
      if (!existsSync(rootPath)) continue;
      for (const ver of readdirSync(rootPath).filter((v) => /^\d+$/.test(v))) {
        candidates.push(path.join(rootPath, ver, 'bin', `${name}.exe`));
      }
    }
  }
  const existing = Array.from(new Set(candidates)).filter((p) => existsSync(p));
  const exact = existing.find((p) => binaryMajor(p) === preferredMajor);
  if (exact) return exact;
  const best = existing.sort((a, b) => binaryMajor(b) - binaryMajor(a))[0];
  if (!best) throw new Error(`${name} binary not found.`);
  return best;
}

// Minimal DER/ASN.1 self-signed X.509 v3 certificate generator for staging.fintuity.test (no openssl binary required)
function derLen(len) {
  if (len < 128) return Buffer.from([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
function derTag(tag, content) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.concat(content);
  return Buffer.concat([Buffer.from([tag]), derLen(buf.length), buf]);
}
function derInt(numOrBuf) {
  let buf = Buffer.isBuffer(numOrBuf) ? numOrBuf : Buffer.from(numOrBuf.toString(16).padStart(2, '0'), 'hex');
  if (buf.length === 0) buf = Buffer.from([0]);
  if (buf[0] & 0x80) buf = Buffer.concat([Buffer.from([0]), buf]);
  return derTag(0x02, buf);
}
function derOid(oidStr) {
  const parts = oidStr.split('.').map(Number);
  const out = [40 * parts[0] + parts[1]];
  for (let i = 2; i < parts.length; i += 1) {
    let val = parts[i];
    const enc = [val & 0x7f];
    val >>= 7;
    while (val > 0) {
      enc.unshift((val & 0x7f) | 0x80);
      val >>= 7;
    }
    out.push(...enc);
  }
  return derTag(0x06, Buffer.from(out));
}
function derBitString(buf) {
  return derTag(0x03, Buffer.concat([Buffer.from([0x00]), buf]));
}

function generateSelfSignedCert(hostname) {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const sha256WithRsa = derTag(0x30, [derOid('1.2.840.113549.1.1.11'), Buffer.from([0x05, 0x00])]);
  const cnAttr = derTag(0x31, [derTag(0x30, [derOid('2.5.4.3'), derTag(0x0c, Buffer.from(hostname, 'utf8'))])]);
  const name = derTag(0x30, [cnAttr]);
  const validity = derTag(0x30, [
    derTag(0x17, Buffer.from('250101000000Z', 'ascii')),
    derTag(0x17, Buffer.from('290101000000Z', 'ascii')),
  ]);
  const sanExt = derTag(0x30, [
    derOid('2.5.29.17'),
    derTag(0x04, derTag(0x30, [derTag(0x82, Buffer.from(hostname, 'ascii'))])),
  ]);
  const keyUsageExt = derTag(0x30, [
    derOid('2.5.29.15'),
    Buffer.from([0x01, 0x01, 0xff]),
    derTag(0x04, Buffer.from([0x03, 0x02, 0x05, 0xa0])),
  ]);
  const extKeyUsageExt = derTag(0x30, [
    derOid('2.5.29.37'),
    derTag(0x04, derTag(0x30, [derOid('1.3.6.1.5.5.7.3.1')])),
  ]);
  const extensions = derTag(0xa3, [derTag(0x30, [sanExt, keyUsageExt, extKeyUsageExt])]);
  const serial = randomBytes(8);
  serial[0] &= 0x7f;
  if (serial[0] === 0) serial[0] = 1;

  const tbs = derTag(0x30, [
    derTag(0xa0, [derInt(2)]),
    derInt(serial),
    sha256WithRsa,
    name,
    validity,
    name,
    spkiDer,
    extensions,
  ]);
  const signature = cryptoSign('sha256', tbs, privateKey);
  const certDer = derTag(0x30, [tbs, sha256WithRsa, derBitString(signature)]);
  const b64 = certDer.toString('base64').match(/.{1,64}/g).join('\n');
  const certPem = `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`;
  const keyPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  return { certPem, keyPem };
}

function startLoopbackSmtpServer() {
  const messages = [];
  const server = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    let current = { from: '', to: [], raw: '' };
    socket.write('220 staging-smtp.local ESMTP ready\r\n');

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      while (true) {
        if (inData) {
          const endIdx = buffer.indexOf('\r\n.\r\n');
          if (endIdx === -1) break;
          current.raw += buffer.slice(0, endIdx);
          buffer = buffer.slice(endIdx + 5);
          inData = false;
          messages.push({ ...current, receivedAt: new Date().toISOString() });
          current = { from: '', to: [], raw: '' };
          socket.write('250 2.0.0 OK queued\r\n');
          continue;
        }
        const lineEnd = buffer.indexOf('\r\n');
        if (lineEnd === -1) break;
        const line = buffer.slice(0, lineEnd);
        buffer = buffer.slice(lineEnd + 2);
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO')) {
          socket.write('250-staging-smtp.local\r\n250 SIZE 10485760\r\n');
        } else if (upper.startsWith('HELO')) {
          socket.write('250 staging-smtp.local\r\n');
        } else if (upper.startsWith('MAIL FROM:')) {
          current.from = line.slice(10).trim();
          socket.write('250 2.1.0 OK\r\n');
        } else if (upper.startsWith('RCPT TO:')) {
          current.to.push(line.slice(8).trim());
          socket.write('250 2.1.5 OK\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 OK\r\n');
        }
      }
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        port: addr.port,
        messages,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

function tlsRequest(port, hostname, certPem, method, reqPath, options = {}) {
  return new Promise((resolve, reject) => {
    const bodyStr =
      options.body === undefined
        ? undefined
        : typeof options.body === 'string'
          ? options.body
          : JSON.stringify(options.body);
    const headers = {
      Host: `${hostname}:${port}`,
      ...(bodyStr !== undefined ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(bodyStr) } : {}),
      ...(options.headers ?? {}),
    };
    const req = https.request(
      {
        host: '127.0.0.1',
        port,
        servername: hostname,
        ca: certPem,
        rejectUnauthorized: true,
        method,
        path: reqPath,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text });
        });
      },
    );
    req.on('error', reject);
    if (bodyStr !== undefined) req.write(bodyStr);
    req.end();
  });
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
  return {
    rawEntries: entries,
    session: read('lv_session'),
    csrf: read('lv_csrf'),
  };
}

function cookieHeaders(cookies, origin) {
  return {
    cookie: `lv_session=${encodeURIComponent(cookies.session)}; lv_csrf=${encodeURIComponent(cookies.csrf)}`,
    'x-csrf-token': cookies.csrf,
    origin,
  };
}

async function captureControlTotals(client, { hasHashSeq = true } = {}) {
  const mig = await client.query('SELECT id, checksum FROM schema_migrations ORDER BY id ASC');
  const tb = await client.query(`
    SELECT c.id AS company_id, c.legal_name,
           COALESCE(SUM(jl.debit_poisha), 0)::text AS debit_poisha,
           COALESCE(SUM(jl.credit_poisha), 0)::text AS credit_poisha
      FROM companies c
      LEFT JOIN journals j ON j.company_id = c.id AND j.status IN ('POSTED', 'REVERSED')
      LEFT JOIN journal_lines jl ON jl.journal_id = j.id AND jl.company_id = c.id
     GROUP BY c.id, c.legal_name
     ORDER BY c.legal_name ASC
  `);
  const grants = await client.query(`
    SELECT cm.company_id, u.email, m.role AS org_role, cm.role_override, cm.status
      FROM company_memberships cm
      JOIN memberships m ON m.id = cm.membership_id
      JOIN users u ON u.id = m.user_id
     ORDER BY u.email ASC, cm.company_id ASC
  `);
  const counts = await client.query(`
    SELECT
      (SELECT count(*)::int FROM companies) AS companies,
      (SELECT count(*)::int FROM journals WHERE status IN ('POSTED', 'REVERSED')) AS posted_journals,
      (SELECT count(*)::int FROM sales_documents) AS sales_docs,
      (SELECT count(*)::int FROM sales_receipts) AS sales_receipts,
      (SELECT count(*)::int FROM fixed_assets) AS fixed_assets,
      (SELECT count(*)::int FROM payroll_employees) AS payroll_employees,
      (SELECT count(*)::int FROM payroll_runs) AS payroll_runs,
      (SELECT count(*)::int FROM bank_reconciliations) AS bank_reconciliations,
      (SELECT count(*)::int FROM audit_events) AS audit_events
  `);
  const chainHead = hasHashSeq
    ? await client.query(`
        SELECT company_id, journal_number, hash_seq::text AS hash_seq, hash_version, entry_hash
          FROM journals
         WHERE status IN ('POSTED', 'REVERSED')
         ORDER BY hash_seq DESC NULLS LAST, posted_at DESC NULLS LAST, id DESC
         LIMIT 10
      `)
    : await client.query(`
        SELECT company_id, journal_number, NULL::text AS hash_seq, 1 AS hash_version, entry_hash
          FROM journals
         WHERE status IN ('POSTED', 'REVERSED')
         ORDER BY posted_at DESC NULLS LAST, id DESC
         LIMIT 10
      `);
  return {
    migrationsCount: mig.rows.length,
    migrationChecksumsSha256: sha256Buffer(Buffer.from(JSON.stringify(mig.rows), 'utf8')),
    trialBalanceByCompany: tb.rows,
    grants: grants.rows,
    entityCounts: counts.rows[0],
    chainHeads: chainHead.rows,
  };
}

async function main() {
  loadDotEnv();
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run staging-recovery-rehearsal with NODE_ENV=production.');
  }
  const maintenanceUrl = process.env.DATABASE_URL?.trim();
  if (!maintenanceUrl) throw new Error('DATABASE_URL is required.');

  const distIndex = path.join(root, 'dist', 'index.html');
  const serverIndex = path.join(root, 'server', 'dist', 'index.js');
  const serverAppPath = path.join(root, 'server', 'dist', 'app.js');
  if (!existsSync(distIndex) || !existsSync(serverAppPath)) {
    throw new Error('Built artifacts missing. Run `npm run build && npm run build:server` before `npm run drill:staging-recovery`.');
  }

  const { Client, Pool } = await getPg();
  const suffix = `${Date.now().toString(36)}_${randomUUID().replaceAll('-', '').slice(0, 6)}`;
  const upgDb = `lv_c13_upg_${suffix}`;
  const srcDb = `lv_c13_src_${suffix}`;
  const dstDb = `lv_c13_dst_${suffix}`;
  const appRole = `lv_c13_app_${suffix}`;
  const appRolePass = `AppRole_${randomUUID().replaceAll('-', '')}`;
  const vaultDir = path.join(offsiteRoot, suffix);

  mkdirSync(evidenceDir, { recursive: true });
  mkdirSync(vaultDir, { recursive: true });

  const adminClient = new Client({ connectionString: maintenanceUrl });
  await adminClient.connect();

  const createdDbs = [];
  let createdRole = false;
  let smtpServer = null;
  let httpsProxy = null;
  let stagingApi = null;
  let stagingPool = null;

  try {
    // Phase A: Artifact & public URL provenance
    const indexHtml = readFileSync(distIndex, 'utf8');
    if (indexHtml.includes('http://localhost')) {
      throw new Error('dist/index.html still contains http://localhost canonical/OG URLs. Rebuild with HTTPS VITE_PUBLIC_SITE_URL.');
    }
    const gitSha = runSync('git', ['rev-parse', 'HEAD']).trim();
    const lockSha256 = sha256File(path.join(root, 'package-lock.json'));
    const distIndexSha256 = sha256File(distIndex);
    const serverIndexSha256 = sha256File(serverIndex);
    const distAssets = readdirSync(path.join(root, 'dist', 'assets')).length;

    const verRes = await adminClient.query('SHOW server_version_num');
    const serverMajor = Math.floor(Number(verRes.rows[0].server_version_num) / 10_000);
    const pgDump = findPostgresBinary('pg_dump', serverMajor);
    const pgRestore = findPostgresBinary('pg_restore', serverMajor);
    const dumpMajor = binaryMajor(pgDump);
    const restoreMajor = binaryMajor(pgRestore);
    if (dumpMajor !== serverMajor || restoreMajor !== serverMajor) {
      throw new Error(`PostgreSQL tool major mismatch: server=${serverMajor}, pg_dump=${dumpMajor}, pg_restore=${restoreMajor}`);
    }

    // Phase B: Populated upgrade rehearsal (0028 -> 0036)
    await adminClient.query(`CREATE DATABASE "${upgDb}"`);
    createdDbs.push(upgDb);
    const upgUrl = urlFor(maintenanceUrl, upgDb);
    runSync(
      process.execPath,
      ['server/src/migrations/cli.ts', 'up', '--to', '0028_fix_schema_triggers_constraints_and_views'],
      { env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: upgUrl } },
    );

    let upgradeReceipt;
    const upgPool = new Pool({ connectionString: upgUrl, max: 3 });
    try {
      const { hashPassword } = await import(pathToFileURL(path.join(root, 'server', 'dist', 'auth', 'password.js')).href);
      const pwHash = await hashPassword(TEST_PASSWORD, { argon2MemoryKib: 8192, argon2TimeCost: 1, argon2Parallelism: 1 });
      const orgId = (await upgPool.query(`INSERT INTO organisations (name) VALUES ('Staging Upgrade Firm') RETURNING id`)).rows[0].id;
      const u1 = (await upgPool.query(`INSERT INTO users (email, name, password_hash, status, email_verified_at) VALUES ('upg.owner@example.test', 'Upgrade Owner', $1, 'ACTIVE', now()) RETURNING id`, [pwHash])).rows[0].id;
      const u2 = (await upgPool.query(`INSERT INTO users (email, name, password_hash, status, email_verified_at) VALUES ('upg.acct@example.test', 'Upgrade Accountant', $1, 'ACTIVE', now()) RETURNING id`, [pwHash])).rows[0].id;
      const m1 = (await upgPool.query(`INSERT INTO memberships (organisation_id, user_id, role, status) VALUES ($1, $2, 'OWNER', 'ACTIVE') RETURNING id`, [orgId, u1])).rows[0].id;
      const m2 = (await upgPool.query(`INSERT INTO memberships (organisation_id, user_id, role, status) VALUES ($1, $2, 'ACCOUNTANT', 'ACTIVE') RETURNING id`, [orgId, u2])).rows[0].id;
      const coId = (await upgPool.query(`INSERT INTO companies (organisation_id, legal_name, status) VALUES ($1, 'Upgrade Co Alpha', 'ACTIVE') RETURNING id`, [orgId])).rows[0].id;
      await upgPool.query(`INSERT INTO company_memberships (organisation_id, company_id, membership_id, status) VALUES ($1, $2, $3, 'ACTIVE'), ($1, $2, $4, 'ACTIVE')`, [orgId, coId, m1, m2]);
      const brId = (await upgPool.query(`INSERT INTO branches (company_id, code, name_en, is_principal, created_by, updated_by) VALUES ($1, 'HQ', 'Head Office', true, $2, $2) RETURNING id`, [coId, u1])).rows[0].id;
      const fyId = (await upgPool.query(`INSERT INTO fiscal_years (company_id, label, start_date, end_date, status, created_by) VALUES ($1, 'FY 2026', '2026-01-01', '2026-12-31', 'OPEN', $2) RETURNING id`, [coId, u1])).rows[0].id;
      const pJan = (await upgPool.query(`INSERT INTO periods (company_id, fiscal_year_id, code, label, start_date, end_date, status) VALUES ($1, $2, '2026-01', 'Jan 2026', '2026-01-01', '2026-01-31', 'OPEN') RETURNING id`, [coId, fyId])).rows[0].id;
      const accCash = (await upgPool.query(`INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, control_subledger, created_by, updated_by) VALUES ($1, '1050', 'Bank Cash', 'ASSET', 'CURRENT_ASSET', 'BANK_MFS', $2, $2) RETURNING id`, [coId, u1])).rows[0].id;
      const accCap = (await upgPool.query(`INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, created_by, updated_by) VALUES ($1, '3000', 'Capital', 'EQUITY', 'EQUITY_CAPITAL', $2, $2) RETURNING id`, [coId, u1])).rows[0].id;
      const jId = (await upgPool.query(`INSERT INTO journals (company_id, branch_id, period_id, document_date, posting_date, source_module, narration_en, status, created_by) VALUES ($1, $2, $3, '2026-01-10', '2026-01-10', 'MANUAL_JOURNAL', 'Pre-upgrade opening', 'DRAFT', $4) RETURNING id`, [coId, brId, pJan, u1])).rows[0].id;
      await upgPool.query(`INSERT INTO journal_lines (company_id, journal_id, line_no, account_id, debit_poisha, credit_poisha) VALUES ($1, $2, 1, $3, 5000000, 0), ($1, $2, 2, $4, 0, 5000000)`, [coId, jId, accCash, accCap]);
      await upgPool.query(`UPDATE journals SET status = 'POSTED', journal_number = 'JE-0001', posted_at = '2026-01-10T10:00:00Z', posted_by = $3 WHERE company_id = $1 AND id = $2`, [coId, jId, u1]);
      const bankId = (await upgPool.query(`INSERT INTO bank_accounts (company_id, name, kind, gl_account_id, created_by, updated_by) VALUES ($1, 'Pre-Upgrade Bank', 'BANK', $2, $3, $3) RETURNING id`, [coId, accCash, u1])).rows[0].id;
      await upgPool.query(`INSERT INTO bank_reconciliations (company_id, bank_account_id, period_id, status, snapshot_json, difference_poisha, prepared_by, reviewed_by, review_note, created_by) VALUES ($1, $2, $3, 'LOCKED', '{"differenceBasis":"STATEMENT_CLOSING_BALANCE","statement":{"lineCount":1,"excludedCount":0,"closingBalancePoisha":"5000000"},"blockers":[]}'::jsonb, 0, $4, $5, 'Pre-upgrade proved lock', $4)`, [coId, bankId, pJan, u1, u2]);
      const partyId = (await upgPool.query(`INSERT INTO parties (company_id, code, name_en, type, status, created_by, updated_by) VALUES ($1, 'CUST-UPG', 'Upgrade Customer', 'CUSTOMER', 'ACTIVE', $2, $2) RETURNING id`, [coId, u1])).rows[0].id;
      await upgPool.query(`INSERT INTO sales_documents (company_id, branch_id, doc_type, status, document_no, statutory_serial, statutory_series, party_id, doc_date, due_date, narration_en, subtotal_poisha, gross_poisha, tax_pack_version, tax_decision_state, posted_at, posted_by, created_by) VALUES ($1, $2, 'SALES_INVOICE', 'POSTED', 'INV-UPG-01', 'M63-UPG-0001', 'M63', $3, '2026-01-15', '2026-01-30', 'Pre-upgrade invoice', 100000, 100000, 'bd-2026-v1', 'SUPPORTED', '2026-01-15T10:00:00Z', $4, $4)`, [coId, brId, partyId, u1]);

      const preUpgrade = await captureControlTotals(upgPool, { hasHashSeq: false });
      const upgradeOut = runSync(process.execPath, ['server/src/migrations/cli.ts', 'up'], {
        env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: upgUrl },
      });
      const idempotentOut = runSync(process.execPath, ['server/src/migrations/cli.ts', 'up'], {
        env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: upgUrl },
      });
      const statusOut = runSync(process.execPath, ['server/src/migrations/cli.ts', 'status'], {
        env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: upgUrl },
      });
      const postUpgrade = await captureControlTotals(upgPool);
      if (JSON.stringify(preUpgrade.trialBalanceByCompany) !== JSON.stringify(postUpgrade.trialBalanceByCompany)) {
        throw new Error('Populated upgrade changed signed trial balance totals.');
      }
      if (JSON.stringify(preUpgrade.grants) !== JSON.stringify(postUpgrade.grants)) {
        throw new Error('Populated upgrade changed grants.');
      }
      upgradeReceipt = {
        preMigrationCount: preUpgrade.migrationsCount,
        postMigrationCount: postUpgrade.migrationsCount,
        upgradeSummary: upgradeOut.split('\n').pop(),
        idempotentSummary: idempotentOut.split('\n').pop(),
        statusLines: statusOut.split('\n').length - 1,
        signedBalancesMatch: true,
        grantsMatch: true,
      };
    } finally {
      await upgPool.end().catch(() => undefined);
    }
    process.stdout.write(`PASS Phase B populated upgrade 0028->0036 (${upgradeReceipt.postMigrationCount} migrations, balances & grants identical)\n`);

    // Phase C: Synthetic multi-company source DB -> AES-256-GCM encrypted offsite dump -> separate target DB + least-privilege role
    await adminClient.query(`CREATE DATABASE "${srcDb}"`);
    createdDbs.push(srcDb);
    const srcUrl = urlFor(maintenanceUrl, srcDb);
    runSync(process.execPath, ['server/src/migrations/cli.ts', 'up'], {
      env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: srcUrl },
    });

    const { buildApp } = await import(pathToFileURL(serverAppPath).href);
    const { loadConfig } = await import(pathToFileURL(path.join(root, 'server', 'dist', 'config.js')).href);
    const { createLogger } = await import(pathToFileURL(path.join(root, 'server', 'dist', 'logger.js')).href);
    const { createPool } = await import(pathToFileURL(path.join(root, 'server', 'dist', 'db', 'pool.js')).href);
    const { hashPassword } = await import(pathToFileURL(path.join(root, 'server', 'dist', 'auth', 'password.js')).href);

    let preBackupSnapshot;
    const srcPool = new Pool({ connectionString: srcUrl, max: 4 });
    let alphaId;
    let betaId;
    let orgId;
    const ownerEmail = `staging.owner.${suffix}@example.test`;
    const acctEmail = `staging.acct.${suffix}@example.test`;
    const sensitiveNid = '9988776655443';
    try {
      const pwHash = await hashPassword(TEST_PASSWORD, { argon2MemoryKib: 8192, argon2TimeCost: 1, argon2Parallelism: 1 });
      orgId = (await srcPool.query(`INSERT INTO organisations (name) VALUES ('Synthetic Staging Practice') RETURNING id`)).rows[0].id;
      const ownerId = (await srcPool.query(`INSERT INTO users (email, name, password_hash, status, email_verified_at) VALUES ($1, 'Staging Owner', $2, 'ACTIVE', now()) RETURNING id`, [ownerEmail, pwHash])).rows[0].id;
      const acctId = (await srcPool.query(`INSERT INTO users (email, name, password_hash, status, email_verified_at) VALUES ($1, 'Staging Accountant', $2, 'ACTIVE', now()) RETURNING id`, [acctEmail, pwHash])).rows[0].id;
      const ownerMem = (await srcPool.query(`INSERT INTO memberships (organisation_id, user_id, role, status) VALUES ($1, $2, 'OWNER', 'ACTIVE') RETURNING id`, [orgId, ownerId])).rows[0].id;
      const acctMem = (await srcPool.query(`INSERT INTO memberships (organisation_id, user_id, role, status) VALUES ($1, $2, 'ACCOUNTANT', 'ACTIVE') RETURNING id`, [orgId, acctId])).rows[0].id;

      alphaId = (await srcPool.query(`INSERT INTO companies (organisation_id, legal_name, status) VALUES ($1, 'Synthetic Alpha SME Ltd', 'ACTIVE') RETURNING id`, [orgId])).rows[0].id;
      betaId = (await srcPool.query(`INSERT INTO companies (organisation_id, legal_name, status) VALUES ($1, 'Synthetic Beta Ltd', 'ACTIVE') RETURNING id`, [orgId])).rows[0].id;
      await srcPool.query(`INSERT INTO company_memberships (organisation_id, company_id, membership_id, status) VALUES ($1, $2, $3, 'ACTIVE'), ($1, $2, $4, 'ACTIVE'), ($1, $5, $3, 'ACTIVE')`, [orgId, alphaId, ownerMem, acctMem, betaId]);

      for (const [cid, amt] of [[alphaId, '1000000'], [betaId, '2500000']]) {
        const br = (await srcPool.query(`INSERT INTO branches (company_id, code, name_en, is_principal, created_by, updated_by) VALUES ($1, 'HQ', 'Head Office', true, $2, $2) RETURNING id`, [cid, ownerId])).rows[0].id;
        const fy = (await srcPool.query(`INSERT INTO fiscal_years (company_id, label, start_date, end_date, status, created_by) VALUES ($1, 'FY 2026', '2026-01-01', '2026-12-31', 'OPEN', $2) RETURNING id`, [cid, ownerId])).rows[0].id;
        const per = (await srcPool.query(`INSERT INTO periods (company_id, fiscal_year_id, code, label, start_date, end_date, status) VALUES ($1, $2, '2026-01', 'Jan 2026', '2026-01-01', '2026-01-31', 'OPEN') RETURNING id`, [cid, fy])).rows[0].id;
        const cash = (await srcPool.query(`INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, control_subledger, created_by, updated_by) VALUES ($1, '1050', 'Bank Cash', 'ASSET', 'CURRENT_ASSET', 'BANK_MFS', $2, $2) RETURNING id`, [cid, ownerId])).rows[0].id;
        const cap = (await srcPool.query(`INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, created_by, updated_by) VALUES ($1, '3000', 'Capital', 'EQUITY', 'EQUITY_CAPITAL', $2, $2) RETURNING id`, [cid, ownerId])).rows[0].id;
        const jId = (await srcPool.query(`INSERT INTO journals (company_id, branch_id, period_id, document_date, posting_date, source_module, narration_en, status, created_by) VALUES ($1, $2, $3, '2026-01-05', '2026-01-05', 'MANUAL_JOURNAL', 'Opening equity', 'DRAFT', $4) RETURNING id`, [cid, br, per, ownerId])).rows[0].id;
        await srcPool.query(`INSERT INTO journal_lines (company_id, journal_id, line_no, account_id, debit_poisha, credit_poisha) VALUES ($1, $2, 1, $3, $5::bigint, 0), ($1, $2, 2, $4, 0, $5::bigint)`, [cid, jId, cash, cap, amt]);
        await srcPool.query(`UPDATE journals SET status = 'POSTED', journal_number = 'JE-0001', posted_at = '2026-01-05T10:00:00Z', posted_by = $3 WHERE company_id = $1 AND id = $2`, [cid, jId, ownerId]);

        if (cid === alphaId) {
          const ppe = (await srcPool.query(`INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, created_by, updated_by) VALUES ($1, '1500', 'Equipment', 'ASSET', 'NON_CURRENT_ASSET', $2, $2) RETURNING id`, [cid, ownerId])).rows[0].id;
          const accDep = (await srcPool.query(`INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, created_by, updated_by) VALUES ($1, '1590', 'Accum Depr', 'ASSET', 'NON_CURRENT_ASSET', $2, $2) RETURNING id`, [cid, ownerId])).rows[0].id;
          const depExp = (await srcPool.query(`INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, created_by, updated_by) VALUES ($1, '5300', 'Depr Exp', 'EXPENSE', 'OPERATING_EXPENSE', $2, $2) RETURNING id`, [cid, ownerId])).rows[0].id;
          const faId = (await srcPool.query(`INSERT INTO fixed_assets (company_id, branch_id, asset_code, name_en, category, acquisition_date, cost_poisha, useful_life_months, tax_wdv_poisha, asset_account_id, accumulated_depr_account_id, depr_expense_account_id, created_by) VALUES ($1, $2, 'FA-STG-01', 'Staging Laptop', 'COMPUTERS', '2026-01-05', 12000000, 60, 12000000, $3, $4, $5, $6) RETURNING id`, [cid, br, ppe, accDep, depExp, ownerId])).rows[0].id;
          await srcPool.query(`INSERT INTO fixed_asset_movements (company_id, asset_id, effective_date, movement_type, gross_poisha, accumulated_poisha, tax_wdv_poisha, months_depreciated, actor_user_id, policy) VALUES ($1, $2, '2026-01-05', 'ACQUISITION', 12000000, 0, 12000000, 0, $3, '{"method":"STRAIGHT_LINE"}'::jsonb)`, [cid, faId, ownerId]);
          await srcPool.query(`INSERT INTO payroll_employees (company_id, branch_id, employee_code, name_en, worker_classification, nid_number, etin, joining_date, basic_salary_poisha, hra_poisha, medical_poisha, conveyance_poisha, payment_channel, bank_name, bank_account_number, bank_routing_number, status) VALUES ($1, $2, 'EMP-STG-01', 'Staging Staff', 'PERMANENT', $3, '445566778899', '2026-01-01', 1000000, 400000, 100000, 100000, 'BANK', 'City Synthetic Bank', '112233445566', '200260001', 'ACTIVE')`, [cid, br, sensitiveNid]);
        }
      }

      preBackupSnapshot = await captureControlTotals(srcPool);
    } finally {
      await srcPool.end().catch(() => undefined);
    }

    const recoveryPointAt = new Date().toISOString();
    const plainDumpPath = path.join(vaultDir, 'source.dump');
    const encDumpPath = path.join(vaultDir, 'offsite.dump.enc');
    const encManifestPath = path.join(vaultDir, 'offsite.manifest.json');
    const restoredDumpPath = path.join(vaultDir, 'restored.dump');

    const tDump0 = performance.now();
    runSync(pgDump, ['--format=custom', '--no-owner', '--no-privileges', `--file=${plainDumpPath}`, srcUrl]);
    const dumpMs = Math.round(performance.now() - tDump0);

    const tEnc0 = performance.now();
    const plainBytes = readFileSync(plainDumpPath);
    const plaintextSha256 = sha256Buffer(plainBytes);
    const encKey = randomBytes(32);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', encKey, iv);
    const encrypted = Buffer.concat([cipher.update(plainBytes), cipher.final()]);
    const authTag = cipher.getAuthTag();
    writeFileSync(encDumpPath, encrypted);
    const ciphertextSha256 = sha256Buffer(encrypted);
    writeFileSync(
      encManifestPath,
      JSON.stringify({
        algorithm: 'AES-256-GCM',
        ivHex: iv.toString('hex'),
        authTagHex: authTag.toString('hex'),
        plaintextBytes: plainBytes.length,
        ciphertextBytes: encrypted.length,
        plaintextSha256,
        ciphertextSha256,
        recoveryPointAt,
      }),
      'utf8',
    );
    rmSync(plainDumpPath, { force: true });
    const encryptMs = Math.round(performance.now() - tEnc0);

    // Create isolated target DB & least-privilege role
    const tRestoreTotal0 = performance.now();
    await adminClient.query(`CREATE DATABASE "${dstDb}"`);
    createdDbs.push(dstDb);
    await adminClient.query(`CREATE ROLE "${appRole}" LOGIN PASSWORD '${appRolePass}' NOSUPERUSER NOCREATEDB NOCREATEROLE`);
    createdRole = true;

    const tDec0 = performance.now();
    const manifest = JSON.parse(readFileSync(encManifestPath, 'utf8'));
    const cipherBytesRead = readFileSync(encDumpPath);
    if (sha256Buffer(cipherBytesRead) !== manifest.ciphertextSha256) {
      throw new Error('Offsite encrypted artifact SHA-256 mismatch.');
    }
    const decipher = createDecipheriv('aes-256-gcm', encKey, Buffer.from(manifest.ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(manifest.authTagHex, 'hex'));
    const decrypted = Buffer.concat([decipher.update(cipherBytesRead), decipher.final()]);
    if (sha256Buffer(decrypted) !== manifest.plaintextSha256) {
      throw new Error('Decrypted dump SHA-256 mismatch.');
    }
    writeFileSync(restoredDumpPath, decrypted);
    const decryptMs = Math.round(performance.now() - tDec0);

    const dstUrl = urlFor(maintenanceUrl, dstDb);
    const tPgRestore0 = performance.now();
    runSync(pgRestore, ['--no-owner', '--no-privileges', '--exit-on-error', `--dbname=${dstUrl}`, restoredDumpPath]);
    const restoreMs = Math.round(performance.now() - tPgRestore0);

    // Grant DML-only privileges to appRole on restored target DB
    const dstAdminPool = new Pool({ connectionString: dstUrl, max: 2 });
    let postRestoreSnapshot;
    try {
      await dstAdminPool.query(`GRANT CONNECT ON DATABASE "${dstDb}" TO "${appRole}"`);
      await dstAdminPool.query(`GRANT USAGE ON SCHEMA public TO "${appRole}"`);
      await dstAdminPool.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "${appRole}"`);
      await dstAdminPool.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO "${appRole}"`);
      postRestoreSnapshot = await captureControlTotals(dstAdminPool);
    } finally {
      await dstAdminPool.end().catch(() => undefined);
    }

    const tRec0 = performance.now();
    const dstStatusOut = runSync(process.execPath, ['server/src/migrations/cli.ts', 'status'], {
      env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: dstUrl },
    });
    if (JSON.stringify(preBackupSnapshot) !== JSON.stringify(postRestoreSnapshot)) {
      throw new Error('Post-restore control snapshot differs from pre-backup source.');
    }

    // Verify least-privilege role blocks DDL (42501)
    const dstAppUrl = urlFor(maintenanceUrl, dstDb, { user: appRole, password: appRolePass });
    const appRoleClient = new Client({ connectionString: dstAppUrl });
    await appRoleClient.connect();
    let ddlDeniedCode = null;
    try {
      await appRoleClient.query('CREATE TABLE lv_unauth_ddl_test (id int)');
      throw new Error('Least-privilege runtime role unexpectedly succeeded in CREATE TABLE.');
    } catch (err) {
      ddlDeniedCode = err.code ?? null;
      if (ddlDeniedCode !== '42501') {
        throw new Error(`Expected SQLSTATE 42501 on DDL as runtime role, got ${ddlDeniedCode}: ${err.message}`, { cause: err });
      }
    } finally {
      await appRoleClient.end().catch(() => undefined);
    }
    const reconcileMs = Math.round(performance.now() - tRec0);
    const totalRtoMs = Math.round(performance.now() - tRestoreTotal0);

    process.stdout.write(
      `PASS Phase C encrypted offsite restore + least-privilege role 42501 verified (dump=${dumpMs}ms, restore=${restoreMs}ms, totalRTO=${totalRtoMs}ms)\n`,
    );

    // Phase D: Isolated HTTPS staging smoke + local SMTP + invite/revoke + scoped tenant exit + log audit
    const { certPem, keyPem } = generateSelfSignedCert('staging.fintuity.test');
    smtpServer = await startLoopbackSmtpServer();

    const proxyTarget = { apiPort: 0 };
    httpsProxy = await new Promise((resolve) => {
      const distDir = path.join(root, 'dist');
      const mimeTypes = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.woff2': 'font/woff2',
        '.svg': 'image/svg+xml',
        '.png': 'image/png',
        '.json': 'application/json; charset=utf-8',
      };
      const server = https.createServer({ cert: certPem, key: keyPem }, (req, res) => {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        const reqUrl = req.url || '/';
        if (reqUrl.startsWith('/api/') || reqUrl === '/health' || reqUrl === '/health/live') {
          const headers = { ...req.headers, 'x-forwarded-proto': 'https', 'x-forwarded-for': '127.0.0.1' };
          const proxyReq = http.request(
            { hostname: '127.0.0.1', port: proxyTarget.apiPort, path: reqUrl, method: req.method, headers },
            (proxyRes) => {
              res.writeHead(proxyRes.statusCode || 502, { ...proxyRes.headers });
              proxyRes.pipe(res);
            },
          );
          proxyReq.on('error', (err) => {
            res.writeHead(502, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ code: 'BAD_GATEWAY', message: err.message }));
          });
          req.pipe(proxyReq);
          return;
        }
        const urlPath = reqUrl.split('?')[0];
        let filePath = path.join(distDir, urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, ''));
        if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
          filePath = path.join(distDir, 'index.html');
        }
        const ext = path.extname(filePath);
        res.writeHead(200, { 'content-type': mimeTypes[ext] ?? 'application/octet-stream' });
        res.end(readFileSync(filePath));
      });
      server.listen(0, '127.0.0.1', () => {
        resolve({
          port: server.address().port,
          close: () => new Promise((done) => server.close(() => done())),
        });
      });
    });

    const stagingOrigin = `https://staging.fintuity.test:${httpsProxy.port}`;
    const capturedLogs = [];
    const logStream = new Writable({
      write(chunk, _enc, cb) {
        capturedLogs.push(chunk.toString('utf8'));
        cb();
      },
    });

    const stagingConfig = loadConfig({
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: '3099',
      DATABASE_URL: dstAppUrl,
      LOG_LEVEL: 'info',
      TRUST_PROXY: 'true',
      DB_SSL: 'disable',
      APP_ORIGIN: stagingOrigin,
      COOKIE_SECURE: 'true',
      EMAIL_TRANSPORT: 'smtp',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtpServer.port),
      SMTP_SECURE: 'false',
      ARGON2_MEMORY_KIB: '8192',
      ARGON2_TIME_COST: '1',
    });
    const logger = createLogger(stagingConfig, logStream);
    stagingPool = createPool(stagingConfig);
    stagingApi = await buildApp({ config: stagingConfig, pool: stagingPool, logger });
    const listenAddr = await stagingApi.listen({ host: '127.0.0.1', port: 0 });
    proxyTarget.apiPort = Number(new URL(listenAddr).port);

    // Smoke checks over verified TLS
    const liveRes = await tlsRequest(httpsProxy.port, 'staging.fintuity.test', certPem, 'GET', '/health/live');
    const readyRes = await tlsRequest(httpsProxy.port, 'staging.fintuity.test', certPem, 'GET', '/health');
    const pingRes = await tlsRequest(httpsProxy.port, 'staging.fintuity.test', certPem, 'GET', '/api/v1/ping');
    const homeRes = await tlsRequest(httpsProxy.port, 'staging.fintuity.test', certPem, 'GET', '/');
    const secRes = await tlsRequest(httpsProxy.port, 'staging.fintuity.test', certPem, 'GET', '/security');
    const legalRes = await tlsRequest(httpsProxy.port, 'staging.fintuity.test', certPem, 'GET', '/legal');

    if (liveRes.status !== 200 || readyRes.status !== 200 || pingRes.status !== 200) {
      throw new Error(`Health smoke failed: live=${liveRes.status}, ready=${readyRes.status}, ping=${pingRes.status}`);
    }
    if (homeRes.status !== 200 || secRes.status !== 200 || legalRes.status !== 200) {
      throw new Error(`Frontend routes failed: /=${homeRes.status}, /security=${secRes.status}, /legal=${legalRes.status}`);
    }
    if (!String(readyRes.headers['strict-transport-security'] ?? '').includes('max-age=31536000')) {
      throw new Error('HSTS header missing on HTTPS staging response.');
    }

    // Login as owner & check Secure + HttpOnly + SameSite cookie flags
    const loginRes = await tlsRequest(httpsProxy.port, 'staging.fintuity.test', certPem, 'POST', '/api/v1/auth/login', {
      headers: { origin: stagingOrigin },
      body: { email: ownerEmail, password: TEST_PASSWORD },
    });
    if (loginRes.status !== 200) throw new Error(`Owner HTTPS login failed (${loginRes.status}): ${loginRes.body}`);
    const ownerCookies = parseCookies(loginRes.headers['set-cookie']);
    const sessionCookieLine = ownerCookies.rawEntries.find((e) => e.startsWith('lv_session='));
    if (!sessionCookieLine?.includes('HttpOnly') || !sessionCookieLine.includes('Secure') || !sessionCookieLine.includes('SameSite=Lax')) {
      throw new Error(`Unexpected session cookie attributes: ${sessionCookieLine}`);
    }

    // Invite -> SMTP delivery -> Accept -> Access -> Revoke -> Deny
    const inviteEmail = `staging.invitee.${suffix}@example.test`;
    const inviteRes = await tlsRequest(
      httpsProxy.port,
      'staging.fintuity.test',
      certPem,
      'POST',
      `/api/v1/organisations/${orgId}/invitations`,
      {
        headers: cookieHeaders(ownerCookies, stagingOrigin),
        body: { email: inviteEmail, role: 'ACCOUNTANT', companyIds: [alphaId] },
      },
    );
    if (inviteRes.status !== 201 && inviteRes.status !== 200) {
      throw new Error(`Invite failed (${inviteRes.status}): ${inviteRes.body}`);
    }
    if (smtpServer.messages.length === 0) {
      throw new Error('Loopback SMTP server received 0 messages after invitation.');
    }
    const lastSmtpRaw = smtpServer.messages[smtpServer.messages.length - 1].raw;
    const decodedSmtpBody = lastSmtpRaw
      .replace(/=\r?\n/g, '')
      .replace(/=([0-9A-Fa-f]{2})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
    const tokenMatch = /\/accept-invitation\/([A-Za-z0-9_-]+)/.exec(decodedSmtpBody);
    if (!tokenMatch?.[1]) {
      throw new Error('SMTP invitation email did not contain accept-invitation token.');
    }
    const inviteToken = tokenMatch[1];

    const acceptRes = await tlsRequest(
      httpsProxy.port,
      'staging.fintuity.test',
      certPem,
      'POST',
      '/api/v1/auth/invitations/accept',
      {
        headers: { origin: stagingOrigin },
        body: { token: inviteToken, name: 'Staging Invitee', password: TEST_PASSWORD },
      },
    );
    if (acceptRes.status !== 200) throw new Error(`Accept invite failed (${acceptRes.status}): ${acceptRes.body}`);
    const inviteeAccepted = JSON.parse(acceptRes.body);
    const inviteeCookies = parseCookies(acceptRes.headers['set-cookie']);
    const inviteeUserId = inviteeAccepted.user.id;

    const preRevokeAccess = await tlsRequest(
      httpsProxy.port,
      'staging.fintuity.test',
      certPem,
      'GET',
      `/api/v1/companies/${alphaId}`,
      { headers: cookieHeaders(inviteeCookies, stagingOrigin) },
    );
    if (preRevokeAccess.status !== 200) {
      throw new Error(`Expected 200 for invited accountant before revoke, got ${preRevokeAccess.status}`);
    }

    const revokeRes = await tlsRequest(
      httpsProxy.port,
      'staging.fintuity.test',
      certPem,
      'DELETE',
      `/api/v1/organisations/${orgId}/members/${inviteeUserId}/companies/${alphaId}`,
      { headers: cookieHeaders(ownerCookies, stagingOrigin) },
    );
    if (revokeRes.status !== 200) throw new Error(`Revoke failed (${revokeRes.status}): ${revokeRes.body}`);

    const postRevokeLogin = await tlsRequest(httpsProxy.port, 'staging.fintuity.test', certPem, 'POST', '/api/v1/auth/login', {
      headers: { origin: stagingOrigin },
      body: { email: inviteEmail, password: TEST_PASSWORD },
    });
    const postRevokeCookies = parseCookies(postRevokeLogin.headers['set-cookie']);
    const postRevokeAccess = await tlsRequest(
      httpsProxy.port,
      'staging.fintuity.test',
      certPem,
      'GET',
      `/api/v1/companies/${alphaId}`,
      { headers: cookieHeaders(postRevokeCookies, stagingOrigin) },
    );
    if (postRevokeAccess.status !== 404) {
      throw new Error(`Expected 404 after revoke, got ${postRevokeAccess.status}`);
    }

    // Scoped tenant exit over HTTPS as Owner (unredacted) and Accountant (redacted)
    const tExit0 = performance.now();
    const ownerExitRes = await tlsRequest(
      httpsProxy.port,
      'staging.fintuity.test',
      certPem,
      'GET',
      `/api/v1/companies/${alphaId}/tenant-exit/export`,
      { headers: cookieHeaders(ownerCookies, stagingOrigin) },
    );
    const exitMs = Math.round(performance.now() - tExit0);
    if (ownerExitRes.status !== 200) throw new Error(`Owner tenant exit failed (${ownerExitRes.status})`);
    if (ownerExitRes.body.includes(betaId) || ownerExitRes.body.includes('Synthetic Beta Ltd')) {
      throw new Error('Cross-tenant data leaked into Alpha tenant-exit export.');
    }
    const exitBundle = JSON.parse(ownerExitRes.body);
    if (!exitBundle.controlProofs?.trialBalance?.balanced || !exitBundle.controlProofs?.hashChain?.valid) {
      throw new Error('Tenant-exit export control proofs did not verify.');
    }

    const acctLogin = await tlsRequest(httpsProxy.port, 'staging.fintuity.test', certPem, 'POST', '/api/v1/auth/login', {
      headers: { origin: stagingOrigin },
      body: { email: acctEmail, password: TEST_PASSWORD },
    });
    const acctCookies = parseCookies(acctLogin.headers['set-cookie']);
    const acctExitRes = await tlsRequest(
      httpsProxy.port,
      'staging.fintuity.test',
      certPem,
      'GET',
      `/api/v1/companies/${alphaId}/tenant-exit/export`,
      { headers: cookieHeaders(acctCookies, stagingOrigin) },
    );
    if (acctExitRes.status !== 200 || acctExitRes.body.includes(sensitiveNid)) {
      throw new Error('Accountant tenant-exit export failed or leaked payroll NID.');
    }

    // Audit captured Pino JSON logs for secret / cookie / token leakage
    const logBlob = capturedLogs.join('');
    const leakChecks = {
      containsTestPassword: logBlob.includes(TEST_PASSWORD),
      containsSessionCookieValue: logBlob.includes(ownerCookies.session),
      containsInviteToken: logBlob.includes(inviteToken),
      containsDatabasePassword: logBlob.includes(appRolePass),
    };
    if (Object.values(leakChecks).some(Boolean)) {
      throw new Error(`Log redaction check failed: ${JSON.stringify(leakChecks)}`);
    }

    const receipt = {
      recordedAt: new Date().toISOString(),
      gitSha,
      artifacts: {
        packageLockSha256: lockSha256,
        distIndexSha256,
        serverIndexSha256,
        distAssetCount: distAssets,
        noLocalhostCanonicalUrl: true,
      },
      postgres: {
        serverMajor,
        pgDumpMajor: dumpMajor,
        pgRestoreMajor: restoreMajor,
      },
      populatedUpgrade0028To0036: upgradeReceipt,
      encryptedOffsiteRestore: {
        algorithm: 'AES-256-GCM',
        recoveryPointAt,
        plaintextDumpBytes: manifest.plaintextBytes,
        ciphertextBytes: manifest.ciphertextBytes,
        plaintextSha256,
        ciphertextSha256,
        timingsMs: { dumpMs, encryptMs, decryptMs, restoreMs, reconcileMs, totalRtoMs },
        migrationStatusLines: dstStatusOut.split('\n').length - 1,
        preBackupSnapshot,
        postRestoreSnapshotMatch: true,
        leastPrivilegeRoleDdlSqlstate: ddlDeniedCode,
      },
      httpsStagingSmoke: {
        origin: 'https://staging.fintuity.test (loopback TLS with verified SAN cert)',
        healthLiveStatus: liveRes.status,
        healthReadyStatus: readyRes.status,
        pingStatus: pingRes.status,
        frontendRoutesStatus: { root: homeRes.status, security: secRes.status, legal: legalRes.status },
        cookieFlagsVerified: ['HttpOnly', 'Secure', 'SameSite=Lax'],
        smtpDeliveredCount: smtpServer.messages.length,
        inviteAcceptAccessRevoke: {
          preRevokeStatus: preRevokeAccess.status,
          postRevokeStatus: postRevokeAccess.status,
        },
        tenantExitExport: {
          ownerStatus: ownerExitRes.status,
          ownerBytes: Buffer.byteLength(ownerExitRes.body, 'utf8'),
          ownerDurationMs: exitMs,
          bundleSha256: exitBundle.manifest.bundleSha256,
          trialBalanceBalanced: exitBundle.controlProofs.trialBalance.balanced,
          hashChainValid: exitBundle.controlProofs.hashChain.valid,
          accountantStatus: acctExitRes.status,
          accountantPiiRedacted: JSON.parse(acctExitRes.body).manifest.payrollPiiRedacted,
        },
        pinoLogLineCount: logBlob.trim().split('\n').filter(Boolean).length,
        pinoLogLeakChecks: leakChecks,
      },
    };

    const receiptPath = path.join(evidenceDir, 'staging-recovery-receipt.json');
    writeFileSync(receiptPath, JSON.stringify(receipt, null, 2), 'utf8');
    process.stdout.write(`PASS Phase D HTTPS + SMTP + invite/revoke + tenant-exit smoke passed (${receipt.httpsStagingSmoke.pinoLogLineCount} Pino log lines audited)\n`);
    process.stdout.write(`RECEIPT ${receiptPath}\n`);
  } finally {
    await stagingApi?.close().catch(() => undefined);
    await stagingPool?.end().catch(() => undefined);
    await httpsProxy?.close().catch(() => undefined);
    await smtpServer?.close().catch(() => undefined);
    for (const dbName of createdDbs) {
      await adminClient.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`).catch(() => undefined);
    }
    if (createdRole) {
      await adminClient.query(`DROP ROLE IF EXISTS "${appRole}"`).catch(() => undefined);
    }
    rmSync(vaultDir, { recursive: true, force: true });
    await adminClient.end().catch(() => undefined);
  }
}

main().catch((error) => {
  console.error(`FAIL staging-recovery-rehearsal: ${error instanceof Error ? error.stack || error.message : String(error)}`);
  process.exitCode = 1;
});
