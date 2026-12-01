#!/usr/bin/env node
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(process.cwd());
const stateRel = 'docs/superpowers/plans/2026-12-02-world-stage-erp/EXECUTION_STATE.md';
const statePath = join(root, stateRel);

function runGit(cmd) {
  try {
    return execSync(cmd, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown';
  }
}

const branch = runGit('git rev-parse --abbrev-ref HEAD');
const headSha = runGit('git rev-parse --short HEAD');
const headSubject = runGit('git log -1 --pretty=%s');
const statusRaw = runGit('git status --short');
const dirtyCount = statusRaw ? statusRaw.split(/\r?\n/).filter(Boolean).length : 0;

const migrationsDir = join(root, 'server', 'migrations');
const migrationCount = existsSync(migrationsDir)
  ? readdirSync(migrationsDir).filter((name) => name.endsWith('.up.sql')).length
  : 0;

let activePhase = 'PHASE_00';
let activeTask = 'Task 1';
let lastVerifiedSha = 'none';
let nextPromptFile = 'docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_00_STABILIZE_SECURITY_AND_CI.md';
let nextAction = 'Start Phase 00 Task 1';

if (existsSync(statePath)) {
  const content = readFileSync(statePath, 'utf8');
  const readField = (label, fallback) => {
    const match = content.match(new RegExp(`^-\\s+\\*\\*${label}:\\*\\*\\s+\`?([^\\r\\n\`]+)\`?`, 'm'));
    return match?.[1]?.trim() || fallback;
  };
  activePhase = readField('Active Phase', activePhase);
  activeTask = readField('Active Task', activeTask);
  lastVerifiedSha = readField('Last Verified SHA', lastVerifiedSha);
  nextPromptFile = readField('Active Prompt File', nextPromptFile);
  nextAction = readField('Next Action', nextAction);
}

const lines = [
  '=== FINTUITY ERP SESSION PREFLIGHT ===',
  `Branch:        ${branch}`,
  `HEAD:          ${headSha} — ${headSubject}`,
  `Worktree:      ${dirtyCount === 0 ? 'clean' : `${dirtyCount} modified/untracked file(s)`}`,
  `Runtime:       Node ${process.version} | SQL migrations: ${migrationCount} (.up.sql)`,
  `State Ledger:  ${stateRel}`,
  `Active Phase:  ${activePhase} (${activeTask})`,
  `Verified SHA:  ${lastVerifiedSha}`,
  `Next Action:   ${nextAction}`,
  `Read Next:     ${nextPromptFile}`,
  'Protocol:      Load <=1 primary skill, read <=200 lines/call, max 1 active implementer, commit & checkpoint every task.',
  '======================================',
];

console.log(lines.join('\n'));
