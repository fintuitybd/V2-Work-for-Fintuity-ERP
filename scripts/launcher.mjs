#!/usr/bin/env node

/**
 * Fintuity Accounting Suite - Unified Production & Development Launcher
 * 
 * Performs end-to-end setup and launch:
 * 1. Checks Node.js runtime and environment
 * 2. Detects/connects to PostgreSQL database (local service, Docker, or auto-configured)
 * 3. Creates the application database ('ledgervault') if needed
 * 4. Generates or verifies root .env configuration
 * 5. Runs database migrations
 * 6. Bootstraps the first owner with a single-use password setup link
 * 7. Compiles the server build
 * 8. Starts backend API & frontend application concurrently
 * 9. Waits for health checks and automatically opens the browser
 * 10. Handles clean process termination on shutdown
 */

import { spawn, exec, execSync } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse as parseDotEnv } from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

// Terminal colors
const c = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  cyan: '\x1b[36m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  magenta: '\x1b[35m',
};

function banner() {
  console.log(`
${c.cyan}${c.bold}======================================================================${c.reset}
${c.cyan}${c.bold}          FINTUITY ACCOUNTING SUITE — AUTOMATED LAUNCHER             ${c.reset}
${c.cyan}${c.bold}======================================================================${c.reset}
`);
}

function logStep(step, total, message) {
  console.log(`\n${c.cyan}${c.bold}[${step}/${total}]${c.reset} ${c.bold}${message}${c.reset}`);
}

function logSuccess(message) {
  console.log(`  ${c.green}✓${c.reset} ${message}`);
}

function logWarn(message) {
  console.log(`  ${c.yellow}⚠${c.reset} ${message}`);
}

function logError(message) {
  console.log(`  ${c.red}✗${c.reset} ${message}`);
}

// Dynamically import 'pg' client
let PgClient = null;
async function getPgClient() {
  if (PgClient) return PgClient;
  try {
    const mod = await import('pg');
    PgClient = mod.default?.Client || mod.Client;
    return PgClient;
  } catch {
    const wsPg = path.join(rootDir, 'server', 'node_modules', 'pg', 'lib', 'index.js');
    if (fs.existsSync(wsPg)) {
      const mod = await import(pathToFileURL(wsPg).href);
      PgClient = mod.default?.Client || mod.Client;
      return PgClient;
    }
    throw new Error('PostgreSQL client library (pg) is not installed. Please run "npm install".');
  }
}

function readEnvFile(filePath) {
  return fs.existsSync(filePath) ? parseDotEnv(fs.readFileSync(filePath)) : {};
}

function writeEnvFile(filePath, existingEnv, defaults) {
  const lines = Object.entries(defaults)
    .filter(([key]) => !Object.hasOwn(existingEnv, key) && !Object.hasOwn(process.env, key))
    .map(([key, value]) => `${key}=${value}`);
  if (lines.length === 0) return;

  // Preserve existing comments, quoting, multiline values and custom settings verbatim.
  fs.appendFileSync(filePath, `\n# Fintuity launcher defaults\n${lines.join('\n')}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
}

// Test TCP port openness
function isPortOpen(host, port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => {
      resolve(false);
    });
    socket.connect(port, host);
  });
}

// Try connecting to PostgreSQL
async function tryPgConnect(connectionString) {
  const Client = await getPgClient();
  const client = new Client({ connectionString, connectionTimeoutMillis: 3000 });
  try {
    await client.connect();
    return { ok: true, client };
  } catch (err) {
    await client.end().catch(() => undefined);
    return { ok: false, error: err };
  }
}

// Ensure Windows PostgreSQL service is running if present
function tryStartWindowsPgService() {
  if (process.platform !== 'win32') return;
  try {
    const output = execSync('powershell -Command "Get-Service *postgres* | Select-Object -Property Name, Status"', {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const match = output.match(/(postgresql[^\s]+)\s+Stopped/i);
    if (match && match[1]) {
      const svcName = match[1].trim();
      logWarn(`PostgreSQL Windows service "${svcName}" is stopped. Starting it...`);
      execSync(`net start "${svcName}"`, { stdio: 'ignore' });
      logSuccess(`Started Windows service "${svcName}".`);
    }
  } catch {
    // Ignore errors from service check
  }
}

// Try starting Docker postgres if docker is installed
function tryStartDockerPostgres(password) {
  if (!password) return false;
  try {
    execSync('docker info', { stdio: 'ignore' });
    logWarn('Starting PostgreSQL via Docker Compose...');
    execSync('docker compose up -d postgres', {
      cwd: rootDir,
      env: { ...process.env, POSTGRES_PASSWORD: password },
      stdio: 'inherit',
    });
    logSuccess('Docker PostgreSQL service initiated.');
    return true;
  } catch {
    return false;
  }
}

async function ensureApplicationDatabase(client) {
  try {
    const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      'ledgervault',
    ]);
    if (existing.rowCount === 0) {
      await client.query('CREATE DATABASE ledgervault');
      logSuccess('Database "ledgervault" created successfully.');
    }
  } finally {
    await client.end();
  }
}

function localPostgresUrl(port, user, password) {
  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@127.0.0.1:${port}/postgres`;
}

async function prepareLocalDatabase(maintenanceUrl) {
  const result = await tryPgConnect(maintenanceUrl);
  if (!result.ok) return null;
  await ensureApplicationDatabase(result.client);

  const appUrl = new URL(maintenanceUrl);
  appUrl.pathname = '/ledgervault';
  logSuccess(`PostgreSQL is ready on ${appUrl.host}.`);
  return appUrl.href;
}

// Step 1: Detect and configure the database.
async function setupDatabase(env) {
  logStep(1, 6, 'Checking and configuring PostgreSQL database...');
  tryStartWindowsPgService();

  const configuredUrl = env.DATABASE_URL;
  if (configuredUrl) {
    const result = await tryPgConnect(configuredUrl);
    if (result.ok) {
      await result.client.end();
      logSuccess('Connected to the configured PostgreSQL database.');
      return configuredUrl;
    }
    const url = new URL(configuredUrl);
    if (
      result.error.code === '3D000' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      url.pathname === '/ledgervault'
    ) {
      url.pathname = '/postgres';
      const appUrl = await prepareLocalDatabase(url.href);
      if (appUrl) return appUrl;
    }
    throw new Error('Could not connect using DATABASE_URL. Check the configured PostgreSQL database.');
  }

  const localUser = env.PGUSER || 'postgres';
  const localPassword = env.PGPASSWORD || '';
  const dockerPassword = env.POSTGRES_PASSWORD;
  for (const port of [5433, 5432]) {
    if (!(await isPortOpen('127.0.0.1', port, 1000))) continue;
    const localUrl = await prepareLocalDatabase(localPostgresUrl(port, localUser, localPassword));
    if (localUrl) return localUrl;
    if (dockerPassword) {
      const dockerUrl = await prepareLocalDatabase(localPostgresUrl(port, 'ledgervault', dockerPassword));
      if (dockerUrl) return dockerUrl;
    }
  }

  if (tryStartDockerPostgres(dockerPassword)) {
    const maintenanceUrl = localPostgresUrl(5432, 'ledgervault', dockerPassword);
    for (let attempt = 0; attempt < 15; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const appUrl = await prepareLocalDatabase(maintenanceUrl);
      if (appUrl) return appUrl;
    }
  }

  throw new Error(
    'Could not connect to local PostgreSQL. Set DATABASE_URL, PGUSER and PGPASSWORD for native PostgreSQL, or POSTGRES_PASSWORD for Docker Compose.',
  );
}

// Step 2: Apply Migrations
async function runMigrations(databaseUrl) {
  logStep(2, 6, 'Applying database migrations...');
  return new Promise((resolve, reject) => {
    const isWindows = process.platform === 'win32';
    const npmCmd = isWindows ? 'npm.cmd' : 'npm';
    const child = spawn(npmCmd, ['run', 'migrate'], {
      cwd: rootDir,
      stdio: 'inherit',
      shell: isWindows,
      env: { ...process.env, DATABASE_URL: databaseUrl },
    });

    child.on('close', (code) => {
      if (code === 0) {
        logSuccess('All migrations applied successfully.');
        resolve();
      } else {
        reject(new Error(`Migration process exited with code ${code}`));
      }
    });
  });
}

// Step 3: Bootstrap Administrator Account
async function bootstrapAdmin(databaseUrl, env) {
  logStep(3, 6, 'Checking administrator account...');

  const Client = await getPgClient();
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    await client.query("SELECT pg_advisory_lock(hashtext('fintuity.launcher.bootstrap-owner'))");
    const existing = await client.query('SELECT EXISTS (SELECT 1 FROM users) AS has_users');
    if (existing.rows[0].has_users) {
      logSuccess('Database already has user accounts.');
      return;
    }
    const emailTransport = env.NODE_ENV === 'test' ? 'file' : (env.EMAIL_MODE ?? env.EMAIL_TRANSPORT ?? 'file');
    const email = env.FINTUITY_BOOTSTRAP_EMAIL || (emailTransport === 'file' ? 'admin@fintuity.local' : '');
    if (emailTransport === 'memory' || !email) {
      throw new Error('Owner setup requires file delivery, or SMTP with FINTUITY_BOOTSTRAP_EMAIL configured.');
    }

    logWarn('No user accounts found. Creating the initial owner account...');
    await new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [
          path.join(rootDir, 'server', 'src', 'scripts', 'bootstrap.ts'),
          '--email',
          email,
          '--name',
          'Administrator',
          '--organisation',
          'Fintuity ERP',
          '--company',
          'Fintuity Commercial',
        ],
        {
          cwd: rootDir,
          stdio: 'inherit',
          env: { ...process.env, DATABASE_URL: databaseUrl },
        },
      );
      child.once('error', reject);
      child.once('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`Bootstrap process exited with code ${code}`));
      });
    });

    if (emailTransport === 'file') {
      const directory = path.resolve(rootDir, env.EMAIL_OUTBOX_DIR ?? '.tmp/mail');
      logSuccess(`Password setup link for ${email} is in the local outbox at ${directory}.`);
    } else {
      logSuccess(`Password setup link sent to ${email}.`);
    }
  } finally {
    await client.end();
  }
}

function getLatestMtimeMs(targetPath) {
  if (!fs.existsSync(targetPath)) return 0;
  const stat = fs.statSync(targetPath);
  if (!stat.isDirectory()) return stat.mtimeMs;
  let newest = stat.mtimeMs;
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    const childMtime = getLatestMtimeMs(path.join(targetPath, entry.name));
    if (childMtime > newest) newest = childMtime;
  }
  return newest;
}

// Step 4: Build Server
async function buildServer() {
  logStep(4, 6, 'Verifying server compilation...');
  const serverDistIndex = path.join(rootDir, 'server', 'dist', 'index.js');
  const distMtime = fs.existsSync(serverDistIndex) ? fs.statSync(serverDistIndex).mtimeMs : 0;
  const srcMtime = Math.max(
    getLatestMtimeMs(path.join(rootDir, 'server', 'src')),
    getLatestMtimeMs(path.join(rootDir, 'server', 'package.json')),
    getLatestMtimeMs(path.join(rootDir, 'server', 'tsconfig.build.json')),
  );
  if (distMtime > 0 && srcMtime <= distMtime) {
    logSuccess('Server build is up to date.');
    return;
  }

  logWarn(distMtime > 0 ? 'Server source changed — recompiling server backend...' : 'Compiling server backend...');
  return new Promise((resolve, reject) => {
    const isWindows = process.platform === 'win32';
    const npmCmd = isWindows ? 'npm.cmd' : 'npm';
    const child = spawn(npmCmd, ['run', 'build:server'], {
      cwd: rootDir,
      stdio: 'inherit',
      shell: isWindows,
      env: { ...process.env },
    });

    child.on('close', (code) => {
      if (code === 0) {
        logSuccess('Server compilation complete.');
        resolve();
      } else {
        reject(new Error(`Server build failed with code ${code}`));
      }
    });
  });
}

// Step 5: Check the ports the local frontend and API need.
async function checkPorts() {
  logStep(5, 6, 'Checking application ports (3000, 3001)...');

  for (const port of [3000, 3001]) {
    if (await isPortOpen('127.0.0.1', port, 500)) {
      throw new Error(`Port ${port} is already in use. Stop that service before launching Fintuity.`);
    }
  }
  logSuccess('Ports 3000 and 3001 are ready.');
}

// Step 6: Start Servers & Open Browser
async function startServers(databaseUrl) {
  logStep(6, 6, 'Starting backend API and frontend application...');

  const isWindows = process.platform === 'win32';
  const serverScript = path.join(rootDir, 'server', 'dist', 'index.js');
  const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');

  // 1. Spawn Backend with direct node.exe
  const backendProc = spawn(process.execPath, [serverScript], {
    cwd: rootDir,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  backendProc.stdout.on('data', (data) => {
    const text = data.toString().trim();
    if (text) {
      if (!text.includes('"path":"/health"') && !text.includes('request completed')) {
        console.log(`${c.cyan}[API]${c.reset} ${text}`);
      }
    }
  });

  backendProc.stderr.on('data', (data) => {
    const text = data.toString().trim();
    if (text) {
      console.error(`${c.red}[API ERROR]${c.reset} ${text}`);
    }
  });

  // 2. Spawn Frontend with direct node.exe
  const frontendProc = spawn(process.execPath, [viteBin, '--host', '0.0.0.0', '--port', '3000', '--strictPort'], {
    cwd: rootDir,
    env: { ...process.env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  frontendProc.stdout.on('data', (data) => {
    const text = data.toString().trim();
    if (text && !text.includes('ready in') && !text.includes('➜')) {
      console.log(`${c.green}[UI]${c.reset} ${text}`);
    }
  });

  frontendProc.stderr.on('data', (data) => {
    const text = data.toString().trim();
    if (text) {
      console.error(`${c.red}[UI ERROR]${c.reset} ${text}`);
    }
  });

  // Handle process shutdown
  const cleanup = () => {
    console.log(`\n${c.yellow}Shutting down application servers...${c.reset}`);
    for (const child of [backendProc, frontendProc]) {
      if (child.pid && child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    }
  };

  process.once('SIGINT', () => process.exit(130));
  process.once('SIGTERM', () => process.exit(143));
  process.once('exit', cleanup);
  for (const [label, child] of [['API', backendProc], ['Frontend', frontendProc]]) {
    child.once('error', (error) => {
      logError(`${label} failed to start: ${error.message}`);
      process.exit(1);
    });
    child.once('exit', (code, signal) => {
      logError(`${label} stopped unexpectedly (${signal ?? code}).`);
      process.exit(code || 1);
    });
  }

  // Poll backend health
  let backendReady = false;
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 400));
    try {
      const res = await new Promise((resolve, reject) => {
        const req = http.get('http://127.0.0.1:3001/health', (response) => {
          resolve(response.statusCode === 200);
        });
        req.on('error', reject);
        req.setTimeout(600, () => req.destroy());
      });
      if (res) {
        backendReady = true;
        break;
      }
    } catch {
      // continue waiting
    }
  }

  if (backendReady) {
    logSuccess('Backend API is healthy on http://127.0.0.1:3001');
  } else {
    throw new Error('Backend API did not respond to health check in time.');
  }

  // Poll frontend
  let frontendReady = false;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 400));
    try {
      const res = await new Promise((resolve, reject) => {
        const req = http.get('http://localhost:3000/', (response) => {
          resolve(response.statusCode === 200);
        });
        req.on('error', reject);
        req.setTimeout(600, () => req.destroy());
      });
      if (res) {
        frontendReady = true;
        break;
      }
    } catch {
      // continue waiting
    }
  }

  if (frontendReady) {
    logSuccess('Frontend application is healthy on http://localhost:3000');
  } else {
    throw new Error('Frontend did not respond in time.');
  }

  // Success Box
  console.log(`
${c.green}${c.bold}╔══════════════════════════════════════════════════════════════════════╗${c.reset}
${c.green}${c.bold}║                 FINTUITY ACCOUNTING SUITE IS READY!                  ║${c.reset}
${c.green}${c.bold}╚══════════════════════════════════════════════════════════════════════╝${c.reset}

  ${c.bold}▶ Web Application:${c.reset}    ${c.cyan}${c.bold}http://localhost:3000${c.reset}
  ${c.bold}▶ API Health Check:${c.reset}   ${c.dim}http://127.0.0.1:3001/health${c.reset}

  ${c.yellow}Press Ctrl+C at any time in this window to stop the server.${c.reset}
${c.green}${c.bold}════════════════════════════════════════════════════════════════════════${c.reset}
`);

  // Open the browser
  try {
    const startCmd = isWindows ? 'start http://localhost:3000' : process.platform === 'darwin' ? 'open http://localhost:3000' : 'xdg-open http://localhost:3000';
    exec(startCmd);
    logSuccess('Opened http://localhost:3000 in your default web browser.');
  } catch {
    logWarn('Could not automatically launch browser. Please open http://localhost:3000 manually.');
  }

  // Keep script alive
  await new Promise(() => {});
}

// Main execution flow
async function main() {
  banner();
  try {
    const envPath = path.join(rootDir, '.env');
    const existingEnv = readEnvFile(envPath);
    const defaults = {
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: '3001',
      APP_ORIGIN: 'http://localhost:3000',
      COOKIE_SECURE: 'false',
      LOG_LEVEL: 'info',
      VITE_API_BASE_URL: '/api/v1',
      VITE_ALLOW_SANDBOX_LOGIN: 'false',
      VITE_PUBLIC_SITE_URL: 'http://localhost:3000',
    };
    const env = { ...defaults, ...existingEnv, ...process.env };
    if (Number(env.PORT) !== 3001) {
      throw new Error('Set PORT to 3001 for the local launcher. The Vite proxy uses port 3001.');
    }

    const databaseUrl = await setupDatabase(env);
    writeEnvFile(envPath, existingEnv, defaults);
    await runMigrations(databaseUrl);
    await bootstrapAdmin(databaseUrl, env);
    await buildServer();
    await checkPorts();
    await startServers(databaseUrl);
  } catch (error) {
    console.error(`\n${c.red}${c.bold}[FATAL ERROR]${c.reset} ${error.message}`);
    process.exit(1);
  }
}

main();
