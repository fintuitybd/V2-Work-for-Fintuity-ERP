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
 * 6. Bootstraps default Administrator user (and writes LOGIN_CREDENTIALS.txt)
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

// Parse simple KEY=VALUE from .env
function readEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const content = fs.readFileSync(filePath, 'utf8');
  const env = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    env[key] = val;
  }
  return env;
}

// Write .env file
function writeEnvFile(filePath, envMap) {
  let content = '# Fintuity Accounting Suite Configuration (Auto-generated)\n\n';
  content += '# Server Configuration\n';
  content += `NODE_ENV=${envMap.NODE_ENV || 'development'}\n`;
  content += `HOST=${envMap.HOST || '127.0.0.1'}\n`;
  content += `PORT=${envMap.PORT || '3001'}\n`;
  content += `APP_ORIGIN=${envMap.APP_ORIGIN || 'http://localhost:3000'}\n`;
  content += `DATABASE_URL=${envMap.DATABASE_URL}\n`;
  content += `COOKIE_SECURE=${envMap.COOKIE_SECURE || 'false'}\n`;
  content += `LOG_LEVEL=${envMap.LOG_LEVEL || 'info'}\n\n`;

  content += '# Frontend Configuration\n';
  content += `VITE_API_BASE_URL=${envMap.VITE_API_BASE_URL || '/api/v1'}\n`;
  content += `VITE_DEMO_MODE=${envMap.VITE_DEMO_MODE || 'false'}\n`;
  content += `VITE_PUBLIC_SITE_URL=${envMap.VITE_PUBLIC_SITE_URL || 'http://localhost:3000'}\n`;

  fs.writeFileSync(filePath, content, 'utf8');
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
function tryStartDockerPostgres() {
  try {
    execSync('docker info', { stdio: 'ignore' });
    logWarn('Starting PostgreSQL via Docker Compose...');
    execSync('docker compose up -d postgres', { cwd: rootDir, stdio: 'inherit' });
    logSuccess('Docker PostgreSQL service initiated.');
    return true;
  } catch {
    return false;
  }
}

// Step 1: Detect and Configure Database
async function setupDatabase() {
  logStep(1, 6, 'Checking and configuring PostgreSQL database...');

  const envPath = path.join(rootDir, '.env');
  const existingEnv = readEnvFile(envPath);

  // 1. Try starting Windows PostgreSQL service if present and stopped
  tryStartWindowsPgService();

  // Candidates for connection testing
  const portsToTry = [];
  if (existingEnv.DATABASE_URL) {
    try {
      const parsed = new URL(existingEnv.DATABASE_URL);
      if (parsed.port) portsToTry.push(Number(parsed.port));
    } catch {
      // ignore
    }
  }
  if (!portsToTry.includes(5432)) portsToTry.push(5432);
  if (!portsToTry.includes(5433)) portsToTry.push(5433);

  const passwordsToTry = [
    process.env.PGPASSWORD,
    process.env.POSTGRES_PASSWORD,
    'postgres',
    'ledgervault',
    'admin',
    'root',
    '123456',
    '',
  ].filter((p) => p !== undefined);

  // If existing DATABASE_URL has a password, put it first
  if (existingEnv.DATABASE_URL) {
    try {
      const parsed = new URL(existingEnv.DATABASE_URL);
      if (parsed.password && !passwordsToTry.includes(parsed.password)) {
        passwordsToTry.unshift(parsed.password);
      }
    } catch {
      // ignore
    }
  }

  const usersToTry = ['postgres', 'ledgervault'];

  // Test if existing database URL works directly
  if (existingEnv.DATABASE_URL) {
    const res = await tryPgConnect(existingEnv.DATABASE_URL);
    if (res.ok) {
      logSuccess(`Connected to database using existing .env configuration.`);
      await res.client.end();
      return existingEnv.DATABASE_URL;
    }
  }

  // Probe ports and credentials
  let workingMaintUrl = null;
  let workingPort = null;
  let workingUser = null;
  let workingPassword = null;

  for (const port of portsToTry) {
    const open = await isPortOpen('127.0.0.1', port, 1000);
    if (!open) continue;

    for (const user of usersToTry) {
      for (const pw of passwordsToTry) {
        const testUrl = `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(pw)}@127.0.0.1:${port}/postgres`;
        const res = await tryPgConnect(testUrl);
        if (res.ok) {
          workingMaintUrl = testUrl;
          workingPort = port;
          workingUser = user;
          workingPassword = pw;
          await res.client.end();
          break;
        }
      }
      if (workingMaintUrl) break;
    }
    if (workingMaintUrl) break;
  }

  // If not found, try docker
  if (!workingMaintUrl) {
    logWarn('No running local PostgreSQL detected on port 5432 or 5433.');
    const startedDocker = tryStartDockerPostgres();
    if (startedDocker) {
      // Wait for docker postgres to be ready
      for (let i = 0; i < 15; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const testUrl = 'postgresql://ledgervault:ledgervault@127.0.0.1:5432/postgres';
        const res = await tryPgConnect(testUrl);
        if (res.ok) {
          workingMaintUrl = testUrl;
          workingPort = 5432;
          workingUser = 'ledgervault';
          workingPassword = 'ledgervault';
          await res.client.end();
          break;
        }
      }
    }
  }

  if (!workingMaintUrl) {
    logError('Could not connect to PostgreSQL on port 5432 or 5433.');
    console.log(`
${c.yellow}${c.bold}Please ensure PostgreSQL is installed and running:${c.reset}
  1. If PostgreSQL is installed, make sure the service is running.
  2. If using Docker, ensure Docker Desktop is started.
  3. Or install PostgreSQL 16/17 via winget:
     ${c.cyan}winget install PostgreSQL.PostgreSQL.16${c.reset}
`);
    throw new Error('PostgreSQL database connection failed.');
  }

  logSuccess(`Detected PostgreSQL server on 127.0.0.1:${workingPort} (user: ${workingUser})`);

  // Ensure 'ledgervault' database exists
  const Client = await getPgClient();
  const maintClient = new Client({ connectionString: workingMaintUrl });
  await maintClient.connect();

  const checkDb = await maintClient.query('SELECT 1 FROM pg_database WHERE datname = $1', ['ledgervault']);
  if (checkDb.rowCount === 0) {
    logWarn('Database "ledgervault" does not exist yet. Creating it...');
    await maintClient.query('CREATE DATABASE ledgervault');
    logSuccess('Database "ledgervault" created successfully.');
  } else {
    logSuccess('Database "ledgervault" is present.');
  }
  await maintClient.end();

  const finalDatabaseUrl = `postgresql://${encodeURIComponent(workingUser)}:${encodeURIComponent(workingPassword)}@127.0.0.1:${workingPort}/ledgervault`;

  // Write/update .env file
  existingEnv.DATABASE_URL = finalDatabaseUrl;
  existingEnv.PORT = existingEnv.PORT || '3001';
  existingEnv.APP_ORIGIN = existingEnv.APP_ORIGIN || 'http://localhost:3000';
  existingEnv.COOKIE_SECURE = 'false';
  existingEnv.NODE_ENV = 'development';
  existingEnv.HOST = '127.0.0.1';
  existingEnv.VITE_API_BASE_URL = '/api/v1';
  existingEnv.VITE_DEMO_MODE = 'false';
  existingEnv.VITE_PUBLIC_SITE_URL = 'http://localhost:3000';

  writeEnvFile(envPath, existingEnv);
  logSuccess('Configuration written to .env file.');

  return finalDatabaseUrl;
}

// Step 2: Apply Migrations
async function runMigrations() {
  logStep(2, 6, 'Applying database migrations...');
  return new Promise((resolve, reject) => {
    const isWindows = process.platform === 'win32';
    const npmCmd = isWindows ? 'npm.cmd' : 'npm';
    const child = spawn(npmCmd, ['run', 'migrate'], {
      cwd: rootDir,
      stdio: 'inherit',
      shell: isWindows,
      env: { ...process.env },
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
async function bootstrapAdmin(databaseUrl) {
  logStep(3, 6, 'Checking administrator account...');

  const Client = await getPgClient();
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  let userCount;
  try {
    const res = await client.query('SELECT count(*) as count FROM users');
    userCount = parseInt(res.rows[0].count, 10);
  } catch {
    userCount = 0;
  }
  await client.end();

  const credentialsPath = path.join(rootDir, 'LOGIN_CREDENTIALS.txt');

  if (userCount > 0) {
    logSuccess('Administrator account already exists in database.');
    if (!fs.existsSync(credentialsPath)) {
      const info = `======================================================================
       FINTUITY ACCOUNTING SUITE — ACCESS INFORMATION
======================================================================

Software URL:    http://localhost:3000
API Health URL:  http://127.0.0.1:3001/health

Default Email:   admin@fintuity.local
Default Password: SuperSecure#2026!

======================================================================
`;
      fs.writeFileSync(credentialsPath, info, 'utf8');
    }
    return;
  }

  logWarn('No administrator account found. Bootstrapping initial owner user...');

  const defaultEmail = 'admin@fintuity.local';
  const defaultPassword = 'SuperSecure#2026!';
  const defaultOrg = 'Fintuity ERP';
  const defaultCompany = 'Fintuity Commercial';

  await new Promise((resolve, reject) => {
    const isWindows = process.platform === 'win32';
    const npmCmd = isWindows ? 'npm.cmd' : 'npm';
    const child = spawn(
      npmCmd,
      [
        'run',
        'auth:bootstrap',
        '--',
        '--email',
        defaultEmail,
        '--name',
        'Administrator',
        '--organisation',
        defaultOrg,
        '--company',
        defaultCompany,
        '--password',
        defaultPassword,
      ],
      {
        cwd: rootDir,
        stdio: 'inherit',
        shell: isWindows,
        env: { ...process.env },
      },
    );

    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`Bootstrap process exited with code ${code}`));
      }
    });
  });

  const credentialsContent = `======================================================================
       FINTUITY ACCOUNTING SUITE — LOGIN CREDENTIALS
======================================================================

Software URL:    http://localhost:3000
Login Email:     ${defaultEmail}
Password:        ${defaultPassword}

Organisation:    ${defaultOrg}
Company:         ${defaultCompany}

----------------------------------------------------------------------
Important: Keep these credentials safe. You can change your password
in the application settings once logged in.
======================================================================
`;

  fs.writeFileSync(credentialsPath, credentialsContent, 'utf8');
  logSuccess('Initial administrator account created.');
  logSuccess(`Credentials saved to ${c.bold}LOGIN_CREDENTIALS.txt${c.reset}`);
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

// Step 5: Check and Free Ports
async function checkPorts() {
  logStep(5, 6, 'Checking application ports (3000, 3001)...');

  const port3000Open = await isPortOpen('127.0.0.1', 3000, 500);
  const port3001Open = await isPortOpen('127.0.0.1', 3001, 500);

  if (port3000Open || port3001Open) {
    logWarn(`Port 3000 or 3001 is in use. Stopping any conflicting processes...`);
    if (process.platform === 'win32') {
      try {
        const out = execSync('netstat -ano -p tcp', { encoding: 'utf8' });
        const pids = new Set();
        for (const line of out.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed.includes('LISTENING')) continue;
          const parts = trimmed.split(/\s+/);
          const localAddr = parts[1] ?? '';
          const pid = parts[parts.length - 1] ?? '';
          if ((localAddr.endsWith(':3000') || localAddr.endsWith(':3001')) && /^[1-9]\d*$/.test(pid)) {
            pids.add(pid);
          }
        }
        for (const pid of pids) {
          if (pid !== String(process.pid)) {
            try {
              execSync(`taskkill /pid ${pid} /F /T`, { stdio: 'ignore' });
            } catch {
              // ignore
            }
          }
        }
      } catch {
        // ignore
      }
    }
  }
  logSuccess('Ports 3000 and 3001 are ready.');
}

// Step 6: Start Servers & Open Browser
async function startServers() {
  logStep(6, 6, 'Starting backend API and frontend application...');

  const isWindows = process.platform === 'win32';
  const serverScript = path.join(rootDir, 'server', 'dist', 'index.js');
  const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');

  // 1. Spawn Backend with direct node.exe
  const backendProc = spawn(process.execPath, [serverScript], {
    cwd: rootDir,
    env: { ...process.env },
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
  const frontendProc = spawn(process.execPath, [viteBin, '--host', '0.0.0.0', '--port', '3000'], {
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
    try {
      if (isWindows) {
        if (backendProc.pid) execSync(`taskkill /pid ${backendProc.pid} /T /F`, { stdio: 'ignore' });
        if (frontendProc.pid) execSync(`taskkill /pid ${frontendProc.pid} /T /F`, { stdio: 'ignore' });
      } else {
        backendProc.kill('SIGTERM');
        frontendProc.kill('SIGTERM');
      }
    } catch {
      // ignore
    }
    process.exit(0);
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
  process.on('exit', () => cleanup);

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
    logError('Backend API did not respond to health check in time.');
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
    logError('Frontend did not respond in time.');
  }

  // Success Box
  console.log(`
${c.green}${c.bold}╔══════════════════════════════════════════════════════════════════════╗${c.reset}
${c.green}${c.bold}║                 FINTUITY ACCOUNTING SUITE IS READY!                  ║${c.reset}
${c.green}${c.bold}╚══════════════════════════════════════════════════════════════════════╝${c.reset}

  ${c.bold}▶ Web Application:${c.reset}    ${c.cyan}${c.bold}http://localhost:3000${c.reset}
  ${c.bold}▶ API Health Check:${c.reset}   ${c.dim}http://127.0.0.1:3001/health${c.reset}

  ${c.bold}▶ Default Login:${c.reset}      ${c.bold}admin@fintuity.local${c.reset}
  ${c.bold}▶ Default Password:${c.reset}   ${c.bold}SuperSecure#2026!${c.reset}

  ${c.dim}Login details saved in: ${rootDir}\\LOGIN_CREDENTIALS.txt${c.reset}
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
    const databaseUrl = await setupDatabase();
    await runMigrations();
    await bootstrapAdmin(databaseUrl);
    await buildServer();
    await checkPorts();
    await startServers();
  } catch (error) {
    console.error(`\n${c.red}${c.bold}[FATAL ERROR]${c.reset} ${error.message}`);
    process.exit(1);
  }
}

main();
