import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { writeAuditEvent } from '../auth/audit.ts';
import { effectiveRole, hasPermission, isRole, type Role } from '../auth/permissions.ts';
import { withTransaction } from '../db/transaction.ts';
import {
  ACCOUNT_SUB_CATEGORIES,
  ACCOUNT_TAX_CLASSIFICATIONS,
  ACCOUNT_TYPES,
  CONTROL_SUBLEDGERS,
  IFRS_CATEGORIES,
  SUB_CATEGORIES_BY_TYPE,
  type AccountTaxClassification,
} from './constants.ts';
import {
  COA_PRESET_CATALOG,
  getDefaultCoaPack,
  preloadDefaultAccountsWithinTransaction,
  resolvePresetKey,
} from './defaultCoa.ts';
import { listAccounts, type AccountDto } from './accountService.ts';
import { computeOnboarding, type OnboardingDto } from './onboardingService.ts';
import { activateTaxPoliciesWithinTransaction } from './taxRateService.ts';
import { resolveNoteRef } from '../reports/statements.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

function normaliseCode(value: string): string {
  return value.trim().toUpperCase();
}

function normaliseToken(value: string): string {
  return value
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
}

function validateControlForType(controlSubledger: string, accountType: string): void {
  if (controlSubledger === 'AR' && accountType !== 'ASSET') {
    throw new AppError(400, 'ACCOUNT_CONTROL_TYPE_INVALID', 'The AR control account must be an asset account.');
  }
  if (controlSubledger === 'AP' && accountType !== 'LIABILITY') {
    throw new AppError(400, 'ACCOUNT_CONTROL_TYPE_INVALID', 'The AP control account must be a liability account.');
  }
  if (['BANK_MFS', 'INVENTORY', 'FIXED_ASSETS'].includes(controlSubledger) && accountType !== 'ASSET') {
    throw new AppError(
      400,
      'ACCOUNT_CONTROL_TYPE_INVALID',
      `${controlSubledger} control accounts must be asset accounts.`,
    );
  }
  if (
    ['VAT_CURRENT_ACCOUNT', 'VDS_PAYABLE', 'TDS_PAYABLE'].includes(controlSubledger) &&
    !['ASSET', 'LIABILITY'].includes(accountType)
  ) {
    throw new AppError(
      400,
      'ACCOUNT_CONTROL_TYPE_INVALID',
      `${controlSubledger} control accounts must be asset or liability accounts.`,
    );
  }
}

async function assertParent(database: Queryable, companyId: string, parentId: string | null): Promise<void> {
  if (!parentId) return;
  const parent = await database.query(`SELECT id FROM accounts WHERE company_id = $1 AND id = $2`, [
    companyId,
    parentId,
  ]);
  if (parent.rowCount === 0) {
    throw new AppError(400, 'ACCOUNT_PARENT_INVALID', 'The parent account does not exist in this company.');
  }
}

async function assertNoCycle(
  database: Queryable,
  companyId: string,
  accountId: string,
  parentId: string | null,
): Promise<void> {
  if (!parentId) return;
  if (parentId === accountId) {
    throw new AppError(400, 'ACCOUNT_PARENT_CYCLE', 'An account cannot be its own parent.');
  }
  const result = await database.query(
    `WITH RECURSIVE ancestors AS (
       SELECT id, parent_id FROM accounts WHERE company_id = $1 AND id = $2
       UNION ALL
       SELECT a.id, a.parent_id
         FROM accounts a
         JOIN ancestors ancestor ON a.id = ancestor.parent_id
        WHERE a.company_id = $1
     )
     SELECT 1 FROM ancestors WHERE id = $3 LIMIT 1`,
    [companyId, parentId, accountId],
  );
  if (result.rowCount && result.rowCount > 0) {
    throw new AppError(400, 'ACCOUNT_PARENT_CYCLE', 'That parent would create a hierarchy cycle.');
  }
}

async function resolveActorRoleAndCanManageSettings(
  database: Queryable,
  companyId: string,
  organisationId: string,
  actorUserId: string,
  providedRole?: Role | null,
): Promise<{ role: Role | null; canManageSettings: boolean }> {
  if (providedRole && isRole(providedRole)) {
    return {
      role: providedRole,
      canManageSettings: hasPermission(providedRole, 'MANAGE_COMPANY_SETTINGS'),
    };
  }
  const res = await database.query<{
    membership_role: string | null;
    role_override: string | null;
  }>(
    `SELECT m.role AS membership_role, cm.role_override
       FROM memberships m
       LEFT JOIN company_memberships cm
         ON cm.company_id = $1 AND cm.membership_id = m.id AND cm.status = 'ACTIVE'
      WHERE m.organisation_id = $2 AND m.user_id = $3 AND m.status = 'ACTIVE'
      LIMIT 1`,
    [companyId, organisationId, actorUserId],
  );
  const row = res.rows[0];
  if (!row?.membership_role || !isRole(row.membership_role)) {
    return { role: null, canManageSettings: false };
  }
  const role = effectiveRole(
    row.membership_role,
    row.role_override && isRole(row.role_override) ? row.role_override : null,
  );
  return {
    role,
    canManageSettings: hasPermission(role, 'MANAGE_COMPANY_SETTINGS'),
  };
}

export type SmartImportMode = 'SKIP_EXISTING' | 'UPSERT' | 'FAIL_ON_DUPLICATE';

export interface SmartCoaRowError {
  rowNumber: number;
  code: string;
  message: string;
}

export interface SmartCoaPreviewRow {
  rowNumber: number;
  code: string;
  nameEn: string;
  nameBn: string | null;
  accountType: (typeof ACCOUNT_TYPES)[number];
  subCategory: string;
  ifrsCategory: string;
  statementNoteRef: string | null;
  taxClassification: AccountTaxClassification;
  controlSubledger: string;
  parentCode: string | null;
  taxMapping: Record<string, string>;
  isActive: boolean;
  action: 'INSERT' | 'UPDATE' | 'SKIP';
}

export interface SmartCoaImportResult {
  dryRun: boolean;
  mode: SmartImportMode;
  totalRows: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  errors: SmartCoaRowError[];
  previewRows: SmartCoaPreviewRow[];
  accounts?: AccountDto[];
  onboarding?: OnboardingDto;
}

function normalizeHeaderKey(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function parseDelimitedText(content: string): { headers: string[]; records: Array<Record<string, string>> } {
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n').filter((line) => line.trim().length > 0);
  if (lines.length < 2) {
    throw new AppError(400, 'ACCOUNT_IMPORT_EMPTY', 'Provide a header row and at least one account row.');
  }

  const first = lines[0]!;
  const delimiter = first.includes('\t') ? '\t' : ',';

  const splitLine = (line: string): string[] => {
    if (delimiter === '\t') return line.split('\t').map((c) => c.trim());
    const out: string[] = [];
    let current = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i]!;
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          quoted = !quoted;
        }
      } else if (ch === ',' && !quoted) {
        out.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    out.push(current.trim());
    return out;
  };

  const headers = splitLine(first);
  const records = lines.slice(1).map((line) => {
    const cells = splitLine(line);
    const rec: Record<string, string> = {};
    headers.forEach((h, idx) => {
      rec[h] = cells[idx] ?? '';
    });
    return rec;
  });

  return { headers, records };
}

function pickFieldValue(row: Record<string, unknown>, aliases: readonly string[], explicitColumn?: string): string {
  if (explicitColumn && explicitColumn in row) {
    const direct = String(row[explicitColumn] ?? '').trim();
    if (direct) return direct;
  }
  const byNorm = new Map<string, string>();
  for (const [k, v] of Object.entries(row)) {
    byNorm.set(normalizeHeaderKey(k), String(v ?? '').trim());
  }
  for (const alias of aliases) {
    const found = byNorm.get(alias);
    if (found !== undefined && found !== '') return found;
  }
  return '';
}

function normalizeAccountType(raw: string): (typeof ACCOUNT_TYPES)[number] | null {
  const upper = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]+/g, '_');
  if (!upper) return null;
  if (upper.includes('ASSET') || upper === 'BANK' || upper === 'CASH' || upper === 'RECEIVABLE') return 'ASSET';
  if (upper.includes('LIAB') || upper === 'PAYABLE') return 'LIABILITY';
  if (upper.includes('EQUITY') || upper.includes('CAPITAL') || upper.includes('RESERVE')) return 'EQUITY';
  if (upper.includes('REV') || upper.includes('INCOME') || upper.includes('SALES')) return 'REVENUE';
  if (upper.includes('EXP') || upper.includes('COST') || upper === 'COGS' || upper === 'PURCHASE') return 'EXPENSE';
  return (ACCOUNT_TYPES as readonly string[]).includes(upper) ? (upper as (typeof ACCOUNT_TYPES)[number]) : null;
}

function inferSubCategory(
  rawSub: string,
  accountType: (typeof ACCOUNT_TYPES)[number],
  nameEn: string,
  rawTypeHint: string,
): string {
  const upper = rawSub
    .trim()
    .toUpperCase()
    .replace(/[^A-Z_]+/g, '_');
  if ((ACCOUNT_SUB_CATEGORIES as readonly string[]).includes(upper)) {
    const valid = SUB_CATEGORIES_BY_TYPE[accountType];
    if (valid.includes(upper as never)) return upper;
  }

  const combined = `${upper} ${nameEn} ${rawTypeHint}`.toLowerCase();
  switch (accountType) {
    case 'ASSET':
      if (
        /fixed|equipment|machinery|furniture|vehicle|building|land|accumulated|depreciation|non.current|intangible/.test(
          combined,
        )
      ) {
        return 'NON_CURRENT_ASSET';
      }
      return 'CURRENT_ASSET';
    case 'LIABILITY':
      if (/long.term|loan|lease liability|deferred tax|non.current|bond|mortgage/.test(combined)) {
        return 'NON_CURRENT_LIABILITY';
      }
      return 'CURRENT_LIABILITY';
    case 'EQUITY':
      if (/retained|reserve|surplus|dividend/.test(combined)) return 'EQUITY_RESERVES';
      return 'EQUITY_CAPITAL';
    case 'REVENUE':
      if (/interest|dividend|other income|gain|investing/.test(combined)) return 'INVESTING_INCOME';
      return 'OPERATING_REVENUE';
    case 'EXPENSE':
      if (/cogs|cost of goods|cost of sales|direct cost|direct material|freight in/.test(combined)) {
        return 'COST_OF_SALES';
      }
      if (/finance cost|bank interest|interest expense|loan interest/.test(combined)) return 'FINANCE_COST';
      if (/corporate tax|income tax expense|deferred tax/.test(combined)) return 'TAX_EXPENSE';
      return 'OPERATING_EXPENSE';
  }
}

function inferIfrsCategory(raw: string, accountType: (typeof ACCOUNT_TYPES)[number], subCategory: string): string {
  const upper = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z_]+/g, '_');
  if ((IFRS_CATEGORIES as readonly string[]).includes(upper)) return upper;
  if (accountType === 'EQUITY' || subCategory === 'FINANCE_COST') return 'FINANCING';
  if (subCategory === 'TAX_EXPENSE') return 'INCOME_TAX';
  if (subCategory === 'INVESTING_INCOME') return 'INVESTING';
  if (accountType === 'REVENUE' || accountType === 'EXPENSE') return 'OPERATING';
  return 'NA_BALANCE_SHEET';
}

function parseTaxMapping(raw: string): Record<string, string> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      return Object.fromEntries(
        Object.entries(parsed)
          .map(([k, v]) => [k, String(v ?? '').trim()])
          .filter(([, v]) => Boolean(v)),
      );
    } catch {
      return {};
    }
  }
  const map: Record<string, string> = {};
  for (const part of trimmed.split(/[|;]/)) {
    const [k, v] = part.split('=');
    if (k && v && k.trim() && v.trim()) {
      map[k.trim().toLowerCase()] = v.trim().toUpperCase();
    }
  }
  return map;
}

function parseBooleanActive(raw: string): boolean {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return true;
  if (normalized === 'false' || normalized === '0' || normalized === 'no' || normalized === 'inactive') {
    return false;
  }
  return true;
}

export async function preloadCoaForCompany(
  pool: Pool,
  input: {
    companyId: string;
    organisationId: string;
    actorUserId: string;
    actorRole?: Role | null;
    actorName?: string | null;
    sessionId: string;
    ip: string;
    userAgent: string | null;
    requestId: string;
    preset?: string | null;
    autoActivateTaxPolicy?: boolean;
  },
) {
  const preset = resolvePresetKey(input.preset);
  return withTransaction(pool, async (client) => {
    const result = await preloadDefaultAccountsWithinTransaction(client, {
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      preset,
    });

    const { role: resolvedRole, canManageSettings } = await resolveActorRoleAndCanManageSettings(
      client,
      input.companyId,
      input.organisationId,
      input.actorUserId,
      input.actorRole,
    );
    const shouldApproveTaxPolicy = input.autoActivateTaxPolicy !== false && canManageSettings;

    const taxActivated = await activateTaxPoliciesWithinTransaction(client, {
      companyId: input.companyId,
      organisationId: input.organisationId,
      actorUserId: input.actorUserId,
      actorRole: resolvedRole,
      ...(input.actorName !== undefined ? { actorName: input.actorName } : {}),
      approvePolicy: shouldApproveTaxPolicy,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      sourceReference: `Preloaded BD COA pack (${preset}) + statutory NBR tax baseline`,
      createMissingTaxAccounts: true,
    });

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'accounts.preloaded_standard',
      entityType: 'accounts',
      entityId: input.companyId,
      after: {
        preset,
        insertedCount: result.insertedCount,
        skippedCount: result.skippedCount,
        taxActivated,
      },
      reason: `Preloaded Bangladesh COA pack (${preset}).`,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    const accounts = await listAccounts(client, input.companyId, { includeInactive: true });
    const onboarding = await computeOnboarding(client, input.companyId);
    return {
      preset,
      presets: COA_PRESET_CATALOG,
      insertedCount: result.insertedCount,
      skippedCount: result.skippedCount,
      taxActivated,
      accounts,
      onboarding,
    };
  });
}

export async function smartImportCoa(
  pool: Pool,
  input: {
    companyId: string;
    organisationId: string;
    actorUserId: string;
    sessionId: string;
    ip: string;
    userAgent: string | null;
    requestId: string;
    format: 'CSV' | 'TSV' | 'XLSX';
    content?: string;
    rows?: Array<Record<string, unknown>>;
    mode?: SmartImportMode;
    dryRun?: boolean;
    columnMap?: Partial<
      Record<
        | 'code'
        | 'nameEn'
        | 'nameBn'
        | 'accountType'
        | 'subCategory'
        | 'ifrsCategory'
        | 'statementNoteRef'
        | 'taxClassification'
        | 'controlSubledger'
        | 'parentCode'
        | 'taxMapping'
        | 'isActive',
        string
      >
    >;
  },
): Promise<SmartCoaImportResult> {
  const mode: SmartImportMode = input.mode ?? 'SKIP_EXISTING';
  const dryRun = Boolean(input.dryRun);

  let rawRecords: Array<Record<string, unknown>> = [];
  if (input.rows && input.rows.length > 0) {
    rawRecords = input.rows;
  } else if (input.content && input.content.trim()) {
    rawRecords = parseDelimitedText(input.content).records;
  } else {
    throw new AppError(400, 'ACCOUNT_IMPORT_EMPTY', 'Upload a CSV/XLSX file or paste spreadsheet rows.');
  }

  if (rawRecords.length > 1000) {
    throw new AppError(400, 'ACCOUNT_IMPORT_TOO_LARGE', 'Import at most 1,000 accounts per batch.');
  }

  const existingResult = await pool.query<{
    id: string;
    code: string;
    control_subledger: string;
    statement_note_ref: string | null;
    tax_classification: AccountTaxClassification;
  }>(
    `SELECT id, code, control_subledger, statement_note_ref, tax_classification
       FROM accounts WHERE company_id = $1`,
    [input.companyId],
  );
  const existingByCode = new Map(existingResult.rows.map((r) => [normaliseCode(r.code), r]));

  const errors: SmartCoaRowError[] = [];
  const parsedRows: SmartCoaPreviewRow[] = [];
  const explicitColumnsByCode = new Map<string, { hasNoteRef: boolean; hasTaxClass: boolean }>();
  const seenCodesInFile = new Set<string>();

  rawRecords.forEach((rec, idx) => {
    const rowNumber = idx + 2;
    const code = normaliseCode(
      pickFieldValue(
        rec,
        ['code', 'account_code', 'gl_code', 'acct_code', 'account_no', 'number'],
        input.columnMap?.code,
      ),
    );
    const nameEn = pickFieldValue(
      rec,
      ['name_en', 'name', 'account_name', 'account_title', 'title', 'particulars', 'description'],
      input.columnMap?.nameEn,
    );
    const nameBn =
      pickFieldValue(rec, ['name_bn', 'bangla_name', 'name_bengali', 'bengali_name'], input.columnMap?.nameBn) || null;
    const rawType = pickFieldValue(
      rec,
      ['account_type', 'type', 'category', 'account_category', 'class', 'group'],
      input.columnMap?.accountType,
    );
    const rawSub = pickFieldValue(rec, ['sub_category', 'subcategory', 'sub_type'], input.columnMap?.subCategory);
    const rawIfrs = pickFieldValue(rec, ['ifrs_category', 'ifrs', 'cash_flow'], input.columnMap?.ifrsCategory);
    const noteRefAliases = ['statement_note_ref', 'note_ref', 'statement_note', 'ifrs_note'] as const;
    const taxClassAliases = ['tax_classification', 'tax_class'] as const;
    const rawNoteRef = pickFieldValue(rec, noteRefAliases, input.columnMap?.statementNoteRef);
    const rawTaxClass = pickFieldValue(rec, taxClassAliases, input.columnMap?.taxClassification);
    const hasExplicitNoteRef =
      Boolean(input.columnMap?.statementNoteRef && input.columnMap.statementNoteRef in rec) ||
      Object.keys(rec).some((k) => (noteRefAliases as readonly string[]).includes(normalizeHeaderKey(k)));
    const hasExplicitTaxClass =
      Boolean(input.columnMap?.taxClassification && input.columnMap.taxClassification in rec) ||
      Object.keys(rec).some((k) => (taxClassAliases as readonly string[]).includes(normalizeHeaderKey(k)));
    const rawSubledger = normaliseToken(
      pickFieldValue(rec, ['control_subledger', 'subledger', 'control'], input.columnMap?.controlSubledger),
    );
    const rawParentCode = pickFieldValue(rec, ['parent_code', 'parent', 'parent_account'], input.columnMap?.parentCode);
    const parentCode = rawParentCode ? normaliseCode(rawParentCode) : null;
    const rawTaxMap = pickFieldValue(rec, ['tax_mapping', 'vat_tds', 'tax'], input.columnMap?.taxMapping);
    const rawActive = pickFieldValue(rec, ['is_active', 'active', 'status'], input.columnMap?.isActive);

    if (!code || !/^[A-Z0-9._-]{2,24}$/.test(code)) {
      errors.push({ rowNumber, code: code || '?', message: 'Account code must be 2–24 alphanumeric/.-_ characters.' });
      return;
    }
    if (seenCodesInFile.has(code)) {
      errors.push({ rowNumber, code, message: `Duplicate account code "${code}" inside uploaded file.` });
      return;
    }
    seenCodesInFile.add(code);

    if (parentCode && parentCode === code) {
      errors.push({ rowNumber, code, message: `Account "${code}" cannot be its own parent.` });
      return;
    }

    if (!nameEn || nameEn.length > 200) {
      errors.push({ rowNumber, code, message: 'Account name (English) is required (max 200 chars).' });
      return;
    }
    const accountType = normalizeAccountType(rawType);
    if (!accountType) {
      errors.push({
        rowNumber,
        code,
        message: `Unrecognized account type "${rawType || '(blank)'}". Use ASSET, LIABILITY, EQUITY, REVENUE, or EXPENSE.`,
      });
      return;
    }

    const subCategory = inferSubCategory(rawSub, accountType, nameEn, rawType);
    const ifrsCategory = inferIfrsCategory(rawIfrs, accountType, subCategory);
    const statementNoteRef = rawNoteRef.trim() || null;
    if (statementNoteRef && statementNoteRef.length > 64) {
      errors.push({
        rowNumber,
        code,
        message: 'Statement note reference must be at most 64 characters.',
      });
      return;
    }
    let taxClassification: AccountTaxClassification;
    if (rawTaxClass) {
      const normalizedTaxClass = normaliseToken(rawTaxClass);
      if (!(ACCOUNT_TAX_CLASSIFICATIONS as readonly string[]).includes(normalizedTaxClass)) {
        errors.push({
          rowNumber,
          code,
          message: `Unrecognized tax classification "${rawTaxClass}". Use NONE, CURRENT_TAX, or DEFERRED_TAX.`,
        });
        return;
      }
      taxClassification = normalizedTaxClass as AccountTaxClassification;
    } else if (subCategory === 'TAX_EXPENSE') {
      const lowerName = nameEn.toLowerCase();
      taxClassification =
        code === '5520' || (lowerName.includes('deferred') && !lowerName.includes('current') && code !== '5610')
          ? 'DEFERRED_TAX'
          : 'CURRENT_TAX';
    } else {
      taxClassification = 'NONE';
    }
    const controlSubledger = (CONTROL_SUBLEDGERS as readonly string[]).includes(rawSubledger) ? rawSubledger : 'NONE';
    try {
      validateControlForType(controlSubledger, accountType);
    } catch (err) {
      errors.push({
        rowNumber,
        code,
        message: err instanceof Error ? err.message : 'Invalid control subledger for account type.',
      });
      return;
    }

    const existing = existingByCode.get(code);
    let action: 'INSERT' | 'UPDATE' | 'SKIP' = 'INSERT';
    if (existing) {
      if (mode === 'FAIL_ON_DUPLICATE') {
        errors.push({ rowNumber, code, message: `Account code "${code}" already exists in Chart of Accounts.` });
        return;
      }
      if (mode === 'UPSERT') {
        if (existing.control_subledger !== 'NONE') {
          action = 'SKIP';
        } else {
          action = 'UPDATE';
        }
      } else {
        action = 'SKIP';
      }
    }

    explicitColumnsByCode.set(code, { hasNoteRef: hasExplicitNoteRef, hasTaxClass: hasExplicitTaxClass });
    parsedRows.push({
      rowNumber,
      code,
      nameEn,
      nameBn,
      accountType,
      subCategory,
      ifrsCategory,
      statementNoteRef,
      taxClassification,
      controlSubledger,
      parentCode,
      taxMapping: parseTaxMapping(rawTaxMap),
      isActive: parseBooleanActive(rawActive),
      action,
    });
  });

  // Verify parent codes exist either in DB or in the uploaded file
  const availableCodes = new Set<string>([...existingByCode.keys(), ...parsedRows.map((r) => r.code)]);
  for (const row of parsedRows) {
    if (row.parentCode && !availableCodes.has(row.parentCode)) {
      errors.push({
        rowNumber: row.rowNumber,
        code: row.code,
        message: `Parent code "${row.parentCode}" was not found in the file or existing Chart of Accounts.`,
      });
    }
  }

  const insertedCount = parsedRows.filter((r) => r.action === 'INSERT').length;
  const updatedCount = parsedRows.filter((r) => r.action === 'UPDATE').length;
  const skippedCount = parsedRows.filter((r) => r.action === 'SKIP').length;

  if (dryRun || errors.length > 0) {
    if (!dryRun && errors.length > 0) {
      throw new AppError(400, 'ACCOUNT_IMPORT_INVALID', 'One or more rows in the COA file failed validation.', {
        errors: errors.slice(0, 25),
      });
    }
    return {
      dryRun: true,
      mode,
      totalRows: rawRecords.length,
      insertedCount,
      updatedCount,
      skippedCount,
      errors,
      previewRows: parsedRows,
    };
  }

  return withTransaction(pool, async (client) => {
    const idByCode = new Map<string, string>(
      (
        await client.query<{ id: string; code: string }>(`SELECT id, code FROM accounts WHERE company_id = $1`, [
          input.companyId,
        ])
      ).rows.map((r) => [normaliseCode(r.code), r.id]),
    );

    const pendingInserts = parsedRows.filter((r) => r.action === 'INSERT');
    const updates = parsedRows.filter((r) => r.action === 'UPDATE');

    // Topological insert so parent accounts are written before children regardless of CSV row order
    const queue = [...pendingInserts];
    while (queue.length > 0) {
      let progressed = false;
      const deferred: SmartCoaPreviewRow[] = [];
      for (const row of queue) {
        if (row.parentCode && !idByCode.has(row.parentCode)) {
          deferred.push(row);
          continue;
        }
        const parentId = row.parentCode ? idByCode.get(row.parentCode)! : null;
        await assertParent(client, input.companyId, parentId);
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO accounts
             (company_id, code, name_en, name_bn, account_type, sub_category, ifrs_category,
              statement_note_ref, tax_classification, parent_id, control_subledger, currency,
              tax_mapping_json, is_active, created_by, updated_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'BDT',$12::jsonb,$13,$14,$14)
           RETURNING id`,
          [
            input.companyId,
            row.code,
            row.nameEn,
            row.nameBn,
            row.accountType,
            row.subCategory,
            row.ifrsCategory,
            row.statementNoteRef,
            row.taxClassification,
            parentId,
            row.controlSubledger,
            JSON.stringify(row.taxMapping),
            row.isActive,
            input.actorUserId,
          ],
        );
        if (inserted.rows[0]?.id) {
          idByCode.set(row.code, inserted.rows[0].id);
          progressed = true;
        }
      }
      if (!progressed) {
        const unresolvedCodes = deferred.map((r) => `${r.code} -> ${r.parentCode ?? '?'}`);
        throw new AppError(
          400,
          'ACCOUNT_PARENT_INVALID',
          `Unresolved or cyclic parent account code(s): ${unresolvedCodes.join(', ')}.`,
          { unresolved: deferred.map((r) => ({ rowNumber: r.rowNumber, code: r.code, parentCode: r.parentCode })) },
        );
      }
      queue.splice(0, queue.length, ...deferred);
    }

    for (const row of updates) {
      const existing = existingByCode.get(row.code);
      if (!existing) continue;
      let parentId: string | null = null;
      if (row.parentCode) {
        const resolvedParentId = idByCode.get(row.parentCode);
        if (!resolvedParentId) {
          throw new AppError(
            400,
            'ACCOUNT_PARENT_INVALID',
            `Parent code "${row.parentCode}" for account "${row.code}" does not exist in this company.`,
          );
        }
        parentId = resolvedParentId;
        await assertParent(client, input.companyId, parentId);
        await assertNoCycle(client, input.companyId, existing.id, parentId);
      }
      const colFlags = explicitColumnsByCode.get(row.code);
      const nextStatementNoteRef = colFlags?.hasNoteRef ? row.statementNoteRef : existing.statement_note_ref;
      const nextTaxClassification = colFlags?.hasTaxClass ? row.taxClassification : existing.tax_classification;
      await client.query(
        `UPDATE accounts
            SET name_en = $3,
                name_bn = $4,
                account_type = $5,
                sub_category = $6,
                ifrs_category = $7,
                statement_note_ref = $8,
                tax_classification = $9,
                parent_id = $10,
                tax_mapping_json = $11::jsonb,
                is_active = $12,
                updated_by = $13,
                updated_at = now()
          WHERE company_id = $1 AND id = $2`,
        [
          input.companyId,
          existing.id,
          row.nameEn,
          row.nameBn,
          row.accountType,
          row.subCategory,
          row.ifrsCategory,
          nextStatementNoteRef,
          nextTaxClassification,
          parentId,
          JSON.stringify(row.taxMapping),
          row.isActive,
          input.actorUserId,
        ],
      );
    }

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'accounts.imported_custom',
      entityType: 'accounts',
      entityId: input.companyId,
      after: { mode, format: input.format, insertedCount, updatedCount, skippedCount },
      reason: `Custom COA import (${insertedCount} added, ${updatedCount} updated, ${skippedCount} skipped).`,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    const accounts = await listAccounts(client, input.companyId, { includeInactive: true });
    const onboarding = await computeOnboarding(client, input.companyId);
    return {
      dryRun: false,
      mode,
      totalRows: rawRecords.length,
      insertedCount,
      updatedCount,
      skippedCount,
      errors: [],
      previewRows: parsedRows,
      accounts,
      onboarding,
    };
  });
}

export interface BatchAccountRowInput {
  id?: string | null;
  code: string;
  nameEn: string;
  nameBn?: string | null;
  accountType: (typeof ACCOUNT_TYPES)[number];
  subCategory: string;
  ifrsCategory: string;
  statementNoteRef?: string | null;
  taxClassification?: AccountTaxClassification;
  parentId?: string | null;
  parentCode?: string | null;
  controlSubledger: string;
  taxMapping: Record<string, string>;
  isActive: boolean;
}

/** Saves multiple new or edited spreadsheet COA rows in one atomic transaction. */
export async function batchUpsertAccounts(
  pool: Pool,
  input: {
    companyId: string;
    organisationId: string;
    actorUserId: string;
    sessionId: string;
    ip: string;
    userAgent: string | null;
    requestId: string;
    rows: BatchAccountRowInput[];
  },
): Promise<{ createdCount: number; updatedCount: number; accounts: AccountDto[]; onboarding: OnboardingDto }> {
  if (input.rows.length === 0) {
    throw new AppError(400, 'ACCOUNT_BATCH_EMPTY', 'Submit at least one account row to save.');
  }

  return withTransaction(pool, async (client) => {
    const existingRows = (
      await client.query<{
        id: string;
        code: string;
        account_type: string;
        sub_category: string;
        control_subledger: string;
        statement_note_ref: string | null;
        tax_classification: AccountTaxClassification;
      }>(
        `SELECT id, code, account_type, sub_category, control_subledger, statement_note_ref, tax_classification
           FROM accounts WHERE company_id = $1`,
        [input.companyId],
      )
    ).rows;
    const byId = new Map(existingRows.map((r) => [r.id, { ...r, code: normaliseCode(r.code) }]));
    const codeOwners = new Map(existingRows.map((r) => [normaliseCode(r.code), r.id]));

    let createdCount = 0;
    let updatedCount = 0;

    for (const row of input.rows) {
      const code = normaliseCode(row.code);
      const nameEn = row.nameEn.trim();
      const nameBn = row.nameBn?.trim() || null;
      if (!code || !/^[A-Z0-9._-]{2,24}$/.test(code)) {
        throw new AppError(400, 'ACCOUNT_CODE_INVALID', `Invalid account code "${row.code}".`);
      }
      if (!nameEn || nameEn.length > 200) {
        throw new AppError(400, 'ACCOUNT_NAME_REQUIRED', `Account name is required (1–200 chars) for code ${code}.`);
      }
      if (nameBn && nameBn.length > 200) {
        throw new AppError(
          400,
          'ACCOUNT_NAME_INVALID',
          `The Bangla account name must be at most 200 characters for code ${code}.`,
        );
      }

      const accountType = normaliseToken(row.accountType) as (typeof ACCOUNT_TYPES)[number];
      const subCategory = normaliseToken(row.subCategory);
      const ifrsCategory = normaliseToken(row.ifrsCategory || 'NA_BALANCE_SHEET');
      const controlSubledger = normaliseToken(row.controlSubledger || 'NONE');

      if (!(ACCOUNT_TYPES as readonly string[]).includes(accountType)) {
        throw new AppError(400, 'ACCOUNT_TYPE_INVALID', `Choose a valid account type for code ${code}.`);
      }
      if (!(ACCOUNT_SUB_CATEGORIES as readonly string[]).includes(subCategory)) {
        throw new AppError(400, 'ACCOUNT_SUB_CATEGORY_INVALID', `Choose a valid account subcategory for code ${code}.`);
      }
      if (!(SUB_CATEGORIES_BY_TYPE[accountType] ?? []).includes(subCategory)) {
        throw new AppError(
          400,
          'ACCOUNT_SUB_CATEGORY_INVALID',
          `Subcategory ${subCategory} is not valid for an ${accountType} account.`,
        );
      }
      if (!(IFRS_CATEGORIES as readonly string[]).includes(ifrsCategory)) {
        throw new AppError(400, 'ACCOUNT_IFRS_CATEGORY_INVALID', `Choose a valid IFRS category for code ${code}.`);
      }
      if (!(CONTROL_SUBLEDGERS as readonly string[]).includes(controlSubledger)) {
        throw new AppError(400, 'ACCOUNT_CONTROL_INVALID', `Choose a valid control subledger for code ${code}.`);
      }
      const hasNoteRefInput = row.statementNoteRef !== undefined;
      const statementNoteRef = hasNoteRefInput ? row.statementNoteRef?.trim() || null : null;
      if (statementNoteRef && statementNoteRef.length > 64) {
        throw new AppError(
          400,
          'ACCOUNT_STATEMENT_NOTE_INVALID',
          `The statement note reference must be at most 64 characters for code ${code}.`,
        );
      }
      const hasTaxClassInput = row.taxClassification !== undefined;
      const taxClassification = hasTaxClassInput ? normaliseToken(row.taxClassification!) : 'NONE';
      if (hasTaxClassInput && !(ACCOUNT_TAX_CLASSIFICATIONS as readonly string[]).includes(taxClassification)) {
        throw new AppError(
          400,
          'ACCOUNT_TAX_CLASSIFICATION_INVALID',
          `Choose a valid tax classification for code ${code}.`,
        );
      }
      validateControlForType(controlSubledger, accountType);

      let resolvedParentId: string | null = row.parentId ?? null;
      const rawParentCode = row.parentCode?.trim();
      if (!resolvedParentId && rawParentCode) {
        const parentCode = normaliseCode(rawParentCode);
        if (parentCode === code) {
          throw new AppError(400, 'ACCOUNT_PARENT_CYCLE', 'An account cannot be its own parent.');
        }
        const parentOwnerId = codeOwners.get(parentCode);
        if (!parentOwnerId) {
          throw new AppError(
            400,
            'ACCOUNT_PARENT_INVALID',
            `Parent account code "${parentCode}" does not exist in this company.`,
          );
        }
        resolvedParentId = parentOwnerId;
      }

      await assertParent(client, input.companyId, resolvedParentId);

      if (row.id) {
        const before = byId.get(row.id);
        if (!before) {
          throw new AppError(404, 'ACCOUNT_NOT_FOUND', `Account ${row.id} does not exist in this company.`);
        }
        const existingOwner = codeOwners.get(code);
        if (existingOwner && existingOwner !== row.id) {
          throw new AppError(409, 'ACCOUNT_CODE_DUPLICATE', `Account code "${code}" is already in use.`);
        }
        const wasControl = before.control_subledger !== 'NONE';
        if (
          wasControl &&
          (before.code !== code ||
            before.account_type !== accountType ||
            before.control_subledger !== controlSubledger ||
            !row.isActive)
        ) {
          throw new AppError(
            409,
            'ACCOUNT_CONTROL_PROTECTED',
            `Control account ${before.code} (${before.control_subledger}) cannot be recoded, repurposed, or deactivated.`,
          );
        }
        await assertNoCycle(client, input.companyId, row.id, resolvedParentId);

        const nextStatementNoteRef = hasNoteRefInput ? statementNoteRef : before.statement_note_ref;
        const nextTaxClassification: AccountTaxClassification = hasTaxClassInput
          ? (taxClassification as AccountTaxClassification)
          : before.tax_classification;

        await client.query(
          `UPDATE accounts
              SET code = $3,
                  name_en = $4,
                  name_bn = $5,
                  account_type = $6,
                  sub_category = $7,
                  ifrs_category = $8,
                  statement_note_ref = $9,
                  tax_classification = $10,
                  parent_id = $11,
                  control_subledger = $12,
                  tax_mapping_json = $13::jsonb,
                  is_active = $14,
                  updated_by = $15,
                  updated_at = now()
            WHERE company_id = $1 AND id = $2`,
          [
            input.companyId,
            row.id,
            code,
            nameEn,
            nameBn,
            accountType,
            subCategory,
            ifrsCategory,
            nextStatementNoteRef,
            nextTaxClassification,
            resolvedParentId,
            controlSubledger,
            JSON.stringify(row.taxMapping ?? {}),
            row.isActive,
            input.actorUserId,
          ],
        );
        codeOwners.delete(before.code);
        codeOwners.set(code, row.id);
        byId.set(row.id, {
          id: row.id,
          code,
          account_type: accountType,
          sub_category: subCategory,
          control_subledger: controlSubledger,
          statement_note_ref: nextStatementNoteRef,
          tax_classification: nextTaxClassification,
        });
        updatedCount += 1;
      } else {
        if (codeOwners.has(code)) {
          throw new AppError(409, 'ACCOUNT_CODE_DUPLICATE', `Account code "${code}" already exists.`);
        }
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO accounts
             (company_id, code, name_en, name_bn, account_type, sub_category, ifrs_category,
              statement_note_ref, tax_classification, parent_id, control_subledger, currency,
              tax_mapping_json, is_active, created_by, updated_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'BDT',$12::jsonb,$13,$14,$14)
           RETURNING id`,
          [
            input.companyId,
            code,
            nameEn,
            nameBn,
            accountType,
            subCategory,
            ifrsCategory,
            statementNoteRef,
            taxClassification,
            resolvedParentId,
            controlSubledger,
            JSON.stringify(row.taxMapping ?? {}),
            row.isActive,
            input.actorUserId,
          ],
        );
        const newId = inserted.rows[0]?.id;
        if (newId) {
          codeOwners.set(code, newId);
          byId.set(newId, {
            id: newId,
            code,
            account_type: accountType,
            sub_category: subCategory,
            control_subledger: controlSubledger,
            statement_note_ref: statementNoteRef,
            tax_classification: taxClassification as AccountTaxClassification,
          });
        }
        createdCount += 1;
      }
    }

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'accounts.batch_saved',
      entityType: 'accounts',
      entityId: input.companyId,
      after: { createdCount, updatedCount },
      reason: `Batch saved ${createdCount} new and ${updatedCount} edited COA accounts.`,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    const accounts = await listAccounts(client, input.companyId, { includeInactive: true });
    const onboarding = await computeOnboarding(client, input.companyId);
    return { createdCount, updatedCount, accounts, onboarding };
  });
}

export function starterCoaCsvTemplate(presetRaw?: string | null): string {
  const preset = resolvePresetKey(presetRaw);
  const pack = getDefaultCoaPack(preset);
  const header =
    'code,name_en,name_bn,account_type,sub_category,ifrs_category,statement_note_ref,tax_classification,control_subledger,parent_code,tax_mapping,is_active';
  const rows = pack.map((acc) => {
    const taxStr = Object.entries(acc.taxMapping)
      .map(([k, v]) => `${k}=${v}`)
      .join('|');
    const noteRef = acc.statementNoteRef ?? (resolveNoteRef(acc.code) || '');
    const taxClass = acc.taxClassification ?? (acc.subCategory === 'TAX_EXPENSE' ? 'CURRENT_TAX' : 'NONE');
    const esc = (val: string) => (/[",\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val);
    return [
      esc(acc.code),
      esc(acc.nameEn),
      esc(acc.nameBn),
      acc.accountType,
      acc.subCategory,
      acc.ifrsCategory,
      esc(noteRef),
      taxClass,
      acc.controlSubledger,
      acc.parentCode ?? '',
      taxStr,
      'true',
    ].join(',');
  });
  return [header, ...rows].join('\n');
}
