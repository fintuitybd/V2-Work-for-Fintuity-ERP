import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { writeAuditEvent } from '../auth/audit.ts';
import { effectiveRole, hasPermission, isRole, type Role } from '../auth/permissions.ts';
import { withTransaction } from '../db/transaction.ts';
import { SALES_TAX_PACK } from '../sales/taxPack.generated.ts';
import { PURCHASE_TAX_PACK } from '../purchases/taxPack.generated.ts';
import { preloadDefaultAccountsWithinTransaction } from './defaultCoa.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

export const TAX_SCHEDULE_SETTING_KEY = 'company_tax_rate_schedule';
const SALES_POLICY_KEY = 'sales_tax_policy';
const PURCHASE_POLICY_KEY = 'purchase_tax_policy';

export type TaxRateKind = 'VAT' | 'VDS' | 'TDS';

export interface TaxScheduleRateItem {
  kind: TaxRateKind;
  code: string;
  labelEn: string;
  labelBn: string;
  rateBps: number;
  noTinRateBps?: number;
  ruleId: string | null;
  citation: string | null;
  economicCode: string;
  effectiveFrom: string | null;
  status: string;
  isCustomized: boolean;
}

export interface StoredTaxRateOverrides {
  version: string;
  packTitle: string;
  source: 'BUILTIN_PACK' | 'NBR_LATEST_SYNC' | 'CUSTOM_IMPORT';
  feedStatus: 'VERIFIED_STATUTORY_BUNDLE' | 'LIVE_FEED' | 'CUSTOM_UPLOAD';
  sourceReference: string;
  syncedAt: string;
  effectiveFrom: string;
  vatCategories: Record<string, { rateBps: number; citation: string | null; status: string }>;
  vdsRates: Record<string, { rateBps: number; citation: string | null; status: string }>;
  tdsRates: Record<string, { rateBps: number; citation: string | null; status: string }>;
}

export interface CompanyTaxRatesDto {
  version: string;
  packTitle: string;
  source: StoredTaxRateOverrides['source'];
  feedStatus: StoredTaxRateOverrides['feedStatus'];
  sourceReference: string;
  syncedAt: string | null;
  effectiveFrom: string;
  noTinUpscaleBps: number;
  cashDisallowanceLimitPoisha: string;
  rates: TaxScheduleRateItem[];
  policiesReady: {
    salesCanPost: boolean;
    purchaseCanPost: boolean;
    outputVatAccountCode: string | null;
    inputVatAccountCode: string | null;
    vdsAccountCode: string | null;
    tdsAccountCode: string | null;
    reverseChargeAccountCode: string | null;
  };
}

const VAT_LABELS: Record<string, [string, string]> = {
  STANDARD_15: ['Standard VAT 15%', 'আদর্শ ভ্যাট ১৫%'],
  TRADING_5: ['Commercial Trading 5%', 'বাণিজ্যিক ভ্যাট ৫%'],
  PROCUREMENT_7_5: ['Procurement Provider 7.5%', 'প্রকিউরমেন্ট ভ্যাট ৭.৫%'],
  EXPORT_ZERO: ['Export Zero-Rated 0%', 'রপ্তানি শূন্য-হার ০%'],
  EXEMPT: ['First Schedule Exempt 0%', 'প্রথম তফসিল অব্যাহতি ০%'],
  REVERSE_CHARGE: ['Imported Service Reverse-Charge 15%', 'বিদেশি সেবা রিভার্স-চার্জ ১৫%'],
  OUT_OF_SCOPE: ['Outside VAT Scope', 'ভ্যাটের পরিধির বাইরে'],
};

const TDS_LABELS: Record<string, [string, string]> = {
  NONE: ['No TDS Withholding', 'টিডিএস প্রযোজ্য নয়'],
  SUPPLY_OF_GOODS: ['Supply of Goods (ITA s.89)', 'পণ্য সরবরাহ (ধারা ৮৯)'],
  PROFESSIONAL_OR_TECHNICAL_SERVICES: ['Professional / Technical / Advisory (s.90)', 'পেশাগত / পরামর্শ সেবা (ধারা ৯০)'],
  COMMERCIAL_RENT: ['Commercial Property Rent (s.109)', 'বাণিজ্যিক ভাড়া (ধারা ১০৯)'],
  ADVERTISING_OR_MEDIA: ['Advertising & Media Agency', 'বিজ্ঞাপন ও মিডিয়া সেবা'],
  TRANSPORT_OR_LOGISTICS: ['Transport, Freight & Courier', 'পরিবহন ও কুরিয়ার সেবা'],
  CONTRACTOR_OR_SUBCONTRACTOR: ['Contractors & Construction (s.89)', 'ঠিকাদার ও নির্মাণ (ধারা ৮৯)'],
};

export function parsePercentToBps(raw: string | number): number {
  const text = String(raw)
    .replace(/[%\s,]/g, '')
    .trim();
  if (/^-?\d+\.\d{3,}$/.test(text)) {
    throw new AppError(400, 'TAX_RATE_INVALID', `Tax rate percentage cannot exceed 2 decimal places: "${raw}".`);
  }
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(text)) {
    throw new AppError(400, 'TAX_RATE_INVALID', `Invalid tax rate percentage: "${raw}".`);
  }
  const negative = text.startsWith('-');
  if (negative) {
    throw new AppError(400, 'TAX_RATE_INVALID', `Tax rate cannot be negative: "${raw}".`);
  }
  const [whole = '0', frac = ''] = text.split('.');
  const bps = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) {
    throw new AppError(400, 'TAX_RATE_INVALID', `Tax rate must be between 0% and 100%: "${raw}".`);
  }
  return bps;
}

export async function getStoredTaxRateOverrides(
  database: Queryable,
  companyId: string,
): Promise<StoredTaxRateOverrides | null> {
  const result = await database.query<{ value_json: Record<string, unknown> | null }>(
    `SELECT value_json FROM company_settings WHERE company_id = $1 AND key = $2`,
    [companyId, TAX_SCHEDULE_SETTING_KEY],
  );
  const raw = result.rows[0]?.value_json;
  if (!raw || typeof raw !== 'object') return null;
  return raw as unknown as StoredTaxRateOverrides;
}

export function buildMergedRatesList(stored: StoredTaxRateOverrides | null): TaxScheduleRateItem[] {
  const items: TaxScheduleRateItem[] = [];

  for (const [code, base] of Object.entries(PURCHASE_TAX_PACK.vatCategories)) {
    const custom = stored?.vatCategories?.[code];
    const [en, bn] = VAT_LABELS[code] ?? [code, code];
    items.push({
      kind: 'VAT',
      code,
      labelEn: en,
      labelBn: bn,
      rateBps: custom?.rateBps ?? base.rateBps,
      ruleId: base.ruleId ?? null,
      citation: custom?.citation ?? base.citation ?? null,
      economicCode: code === 'REVERSE_CHARGE' ? '1/1133/0000/0311' : '1/1133/0010/0311',
      effectiveFrom: base.effectiveFrom ?? SALES_TAX_PACK.effectiveFrom,
      status: custom?.status ?? base.status ?? 'ACTIVE',
      isCustomized: Boolean(custom && custom.rateBps !== base.rateBps),
    });
  }

  for (const [code, base] of Object.entries(PURCHASE_TAX_PACK.vdsRates)) {
    const custom = stored?.vdsRates?.[code];
    const [en, bn] = VAT_LABELS[code] ?? [code, code];
    items.push({
      kind: 'VDS',
      code,
      labelEn: `VDS · ${en}`,
      labelBn: `ভিডিএস · ${bn}`,
      rateBps: custom?.rateBps ?? base.rateBps,
      ruleId: base.ruleId ?? null,
      citation: custom?.citation ?? base.citation ?? null,
      economicCode: '1/1133/0010/0311',
      effectiveFrom: base.effectiveFrom ?? PURCHASE_TAX_PACK.effectiveFrom,
      status: custom?.status ?? base.status ?? 'ACTIVE',
      isCustomized: Boolean(custom && custom.rateBps !== base.rateBps),
    });
  }

  const noTinFactorNumerator = BigInt(10_000 + PURCHASE_TAX_PACK.tdsNoTinUpscaleBps);
  for (const [code, base] of Object.entries(PURCHASE_TAX_PACK.tdsRates)) {
    const custom = stored?.tdsRates?.[code];
    const rateBps = custom?.rateBps ?? base.rateBps;
    const noTinRateBps = rateBps > 0 ? Number((BigInt(rateBps) * noTinFactorNumerator) / 10_000n) : 0;
    const [en, bn] = TDS_LABELS[code] ?? [code, code];
    items.push({
      kind: 'TDS',
      code,
      labelEn: en,
      labelBn: bn,
      rateBps,
      noTinRateBps,
      ruleId: base.ruleId ?? null,
      citation: custom?.citation ?? base.citation ?? null,
      economicCode: '1/1141/0010/0311',
      effectiveFrom: base.effectiveFrom ?? PURCHASE_TAX_PACK.effectiveFrom,
      status: custom?.status ?? base.status ?? 'ACTIVE',
      isCustomized: Boolean(custom && custom.rateBps !== base.rateBps),
    });
  }

  return items;
}

export async function getCompanyTaxRates(database: Queryable, companyId: string): Promise<CompanyTaxRatesDto> {
  const [stored, policiesResult, accountsResult] = await Promise.all([
    getStoredTaxRateOverrides(database, companyId),
    database.query<{ key: string; value_json: Record<string, unknown> }>(
      `SELECT key, value_json FROM company_settings WHERE company_id = $1 AND key = ANY($2)`,
      [companyId, [SALES_POLICY_KEY, PURCHASE_POLICY_KEY]],
    ),
    database.query<{ id: string; code: string; control_subledger: string }>(
      `SELECT id, code, control_subledger FROM accounts WHERE company_id = $1 AND is_active = true`,
      [companyId],
    ),
  ]);

  const byId = new Map(accountsResult.rows.map((r) => [r.id, r]));
  const salesPolicy = policiesResult.rows.find((r) => r.key === SALES_POLICY_KEY)?.value_json;
  const purchasePolicy = policiesResult.rows.find((r) => r.key === PURCHASE_POLICY_KEY)?.value_json;

  const salesCanPost =
    salesPolicy?.status === 'APPROVED' &&
    salesPolicy?.packVersion === SALES_TAX_PACK.version &&
    typeof salesPolicy?.outputVatAccountId === 'string' &&
    byId.has(salesPolicy.outputVatAccountId);

  const purchaseCanPost =
    purchasePolicy?.status === 'APPROVED' &&
    purchasePolicy?.packVersion === PURCHASE_TAX_PACK.version &&
    typeof purchasePolicy?.inputVatAccountId === 'string' &&
    typeof purchasePolicy?.vdsPayableAccountId === 'string' &&
    typeof purchasePolicy?.tdsPayableAccountId === 'string' &&
    typeof purchasePolicy?.reverseChargePayableAccountId === 'string' &&
    byId.has(purchasePolicy.inputVatAccountId) &&
    byId.has(purchasePolicy.vdsPayableAccountId) &&
    byId.has(purchasePolicy.tdsPayableAccountId) &&
    byId.has(purchasePolicy.reverseChargePayableAccountId);

  return {
    version: stored?.version ?? PURCHASE_TAX_PACK.version,
    packTitle: stored?.packTitle ?? PURCHASE_TAX_PACK.titleEn,
    source: stored?.source ?? 'BUILTIN_PACK',
    feedStatus: stored?.feedStatus ?? 'VERIFIED_STATUTORY_BUNDLE',
    sourceReference: stored?.sourceReference ?? 'VAT & SD Act 2012, Ordinance No. 38 of 2026 & ITA 2023 ss. 89–109',
    syncedAt: stored?.syncedAt ?? null,
    effectiveFrom: stored?.effectiveFrom ?? PURCHASE_TAX_PACK.effectiveFrom,
    noTinUpscaleBps: PURCHASE_TAX_PACK.tdsNoTinUpscaleBps,
    cashDisallowanceLimitPoisha: PURCHASE_TAX_PACK.cashDisallowanceLimitPoisha,
    rates: buildMergedRatesList(stored),
    policiesReady: {
      salesCanPost,
      purchaseCanPost,
      outputVatAccountCode:
        typeof salesPolicy?.outputVatAccountId === 'string'
          ? (byId.get(salesPolicy.outputVatAccountId)?.code ?? null)
          : null,
      inputVatAccountCode:
        typeof purchasePolicy?.inputVatAccountId === 'string'
          ? (byId.get(purchasePolicy.inputVatAccountId)?.code ?? null)
          : null,
      vdsAccountCode:
        typeof purchasePolicy?.vdsPayableAccountId === 'string'
          ? (byId.get(purchasePolicy.vdsPayableAccountId)?.code ?? null)
          : null,
      tdsAccountCode:
        typeof purchasePolicy?.tdsPayableAccountId === 'string'
          ? (byId.get(purchasePolicy.tdsPayableAccountId)?.code ?? null)
          : null,
      reverseChargeAccountCode:
        typeof purchasePolicy?.reverseChargePayableAccountId === 'string'
          ? (byId.get(purchasePolicy.reverseChargePayableAccountId)?.code ?? null)
          : null,
    },
  };
}

interface AccountCandidateRow {
  id: string;
  code: string;
  name_en: string;
  account_type: string;
  control_subledger: string;
  is_active: boolean;
}

function resolveRequiredTaxAccounts(rows: readonly AccountCandidateRow[]) {
  const outputVatAcc =
    rows.find((a) => a.account_type === 'LIABILITY' && a.code === '2120') ??
    rows.find(
      (a) =>
        a.account_type === 'LIABILITY' &&
        a.control_subledger === 'NONE' &&
        a.code !== '2000' &&
        a.code !== '2175' &&
        /output\s*vat/i.test(a.name_en),
    );
  const inputVatAcc =
    rows.find(
      (a) => a.account_type === 'ASSET' && a.control_subledger === 'VAT_CURRENT_ACCOUNT' && a.code === '1140',
    ) ?? rows.find((a) => a.account_type === 'ASSET' && a.control_subledger === 'VAT_CURRENT_ACCOUNT');
  const vdsAcc =
    rows.find((a) => a.account_type === 'LIABILITY' && a.control_subledger === 'VDS_PAYABLE' && a.code === '2130') ??
    rows.find((a) => a.account_type === 'LIABILITY' && a.control_subledger === 'VDS_PAYABLE');
  const tdsAcc =
    rows.find((a) => a.account_type === 'LIABILITY' && a.control_subledger === 'TDS_PAYABLE' && a.code === '2140') ??
    rows.find((a) => a.account_type === 'LIABILITY' && a.control_subledger === 'TDS_PAYABLE' && a.code !== '2141') ??
    rows.find((a) => a.account_type === 'LIABILITY' && a.control_subledger === 'TDS_PAYABLE');
  const rcAcc =
    rows.find((a) => a.account_type === 'LIABILITY' && a.control_subledger === 'NONE' && a.code === '2150') ??
    rows.find((a) => a.account_type === 'LIABILITY' && a.control_subledger === 'NONE' && a.code === '2120');

  return { outputVatAcc, inputVatAcc, vdsAcc, tdsAcc, rcAcc };
}

export async function activateTaxPoliciesWithinTransaction(
  client: PoolClient,
  input: {
    companyId: string;
    organisationId: string;
    actorUserId: string;
    actorRole?: Role | null;
    actorName?: string | null;
    approvePolicy?: boolean;
    sessionId?: string;
    ip?: string;
    userAgent?: string | null;
    requestId?: string;
    sourceReference: string;
    createMissingTaxAccounts?: boolean;
  },
): Promise<{ salesActivated: boolean; purchaseActivated: boolean; createdTaxAccounts: string[] }> {
  let createdTaxAccounts: string[] = [];

  const loadCandidates = async () =>
    (
      await client.query<AccountCandidateRow>(
        `SELECT id, code, name_en, account_type, control_subledger, is_active
           FROM accounts
          WHERE company_id = $1 AND is_active = true
          ORDER BY code ASC`,
        [input.companyId],
      )
    ).rows;

  let rows = await loadCandidates();

  if (input.createMissingTaxAccounts !== false) {
    const initial = resolveRequiredTaxAccounts(rows);
    if (!initial.outputVatAcc || !initial.inputVatAcc || !initial.vdsAcc || !initial.tdsAcc || !initial.rcAcc) {
      const seeded = await preloadDefaultAccountsWithinTransaction(client, {
        companyId: input.companyId,
        actorUserId: input.actorUserId,
        preset: 'STANDARD_BD',
      });
      createdTaxAccounts = seeded.insertedCodes;
      rows = await loadCandidates();
    }
  }

  const { outputVatAcc, inputVatAcc, vdsAcc, tdsAcc, rcAcc } = resolveRequiredTaxAccounts(rows);
  const missing: string[] = [];
  if (!outputVatAcc) missing.push('2120 (Output VAT Payable)');
  if (!inputVatAcc) missing.push('1140 (Input VAT Current Account)');
  if (!vdsAcc) missing.push('2130 (VDS Withheld Payable)');
  if (!tdsAcc) missing.push('2140 (TDS Withheld Payable)');
  if (!rcAcc) missing.push('2150/2120 (Reverse-Charge VAT Payable)');
  if (missing.length > 0) {
    throw new AppError(
      409,
      'TAX_POLICY_ACCOUNTS_MISSING',
      `Cannot configure tax policies because required active posting account(s) are missing: ${missing.join(', ')}.`,
      { missingAccounts: missing },
    );
  }

  const actorRes = await client.query<{
    id: string;
    name: string;
    email: string;
    membership_role: string | null;
    role_override: string | null;
  }>(
    `SELECT u.id, u.name, u.email, m.role AS membership_role, cm.role_override
       FROM users u
       LEFT JOIN memberships m
         ON m.organisation_id = $2 AND m.user_id = u.id AND m.status = 'ACTIVE'
       LEFT JOIN company_memberships cm
         ON cm.company_id = $1 AND cm.membership_id = m.id AND cm.status = 'ACTIVE'
      WHERE u.id = $3
      LIMIT 1`,
    [input.companyId, input.organisationId, input.actorUserId],
  );
  const actorRow = actorRes.rows[0];
  const resolvedRole: Role | null =
    input.actorRole && isRole(input.actorRole)
      ? input.actorRole
      : actorRow?.membership_role && isRole(actorRow.membership_role)
        ? effectiveRole(
            actorRow.membership_role,
            actorRow.role_override && isRole(actorRow.role_override) ? actorRow.role_override : null,
          )
        : null;
  const realActorId = actorRow?.id ?? null;
  const realActorName = (input.actorName ?? actorRow?.name ?? '').trim();
  const realActorEmail = (actorRow?.email ?? '').trim();
  const canApprovePolicy =
    input.approvePolicy !== false &&
    Boolean(realActorId) &&
    realActorName.length >= 3 &&
    Boolean(resolvedRole && hasPermission(resolvedRole, 'MANAGE_COMPANY_SETTINGS'));

  const todayDhaka = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
  const nowIso = new Date().toISOString();
  let salesActivated = false;
  let purchaseActivated = false;

  if (canApprovePolicy && realActorId && resolvedRole) {
    const qualification = realActorEmail
      ? `Authenticated ${resolvedRole} (${realActorEmail})`
      : `Authenticated ${resolvedRole}`;

    const salesApproval = {
      status: 'APPROVED',
      packVersion: SALES_TAX_PACK.version,
      reviewerName: realActorName,
      reviewerQualification: qualification,
      sourceReference: input.sourceReference,
      reviewedAt: todayDhaka,
      outputVatAccountId: outputVatAcc!.id,
      approvedBy: realActorId,
      approvedAt: nowIso,
      packTitle: SALES_TAX_PACK.titleEn,
      packReviewerStatus: SALES_TAX_PACK.reviewerStatus,
    };
    await client.query(
      `INSERT INTO company_settings (company_id, key, value_json, updated_by, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, now())
       ON CONFLICT (company_id, key)
       DO UPDATE SET value_json = EXCLUDED.value_json, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [input.companyId, SALES_POLICY_KEY, JSON.stringify(salesApproval), realActorId],
    );
    salesActivated = true;

    const purchaseApproval = {
      status: 'APPROVED',
      packVersion: PURCHASE_TAX_PACK.version,
      reviewerName: realActorName,
      reviewerQualification: qualification,
      sourceReference: input.sourceReference,
      reviewedAt: todayDhaka,
      inputVatAccountId: inputVatAcc!.id,
      vdsPayableAccountId: vdsAcc!.id,
      tdsPayableAccountId: tdsAcc!.id,
      reverseChargePayableAccountId: rcAcc!.id,
      approvedBy: realActorId,
      approvedAt: nowIso,
      packTitle: PURCHASE_TAX_PACK.titleEn,
      packReviewerStatus: PURCHASE_TAX_PACK.reviewerStatus,
    };
    await client.query(
      `INSERT INTO company_settings (company_id, key, value_json, updated_by, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, now())
       ON CONFLICT (company_id, key)
       DO UPDATE SET value_json = EXCLUDED.value_json, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [input.companyId, PURCHASE_POLICY_KEY, JSON.stringify(purchaseApproval), realActorId],
    );
    purchaseActivated = true;
  } else {
    const actorForInsert = realActorId ?? input.actorUserId;
    const pendingSales = {
      status: 'PENDING_APPROVAL',
      packVersion: SALES_TAX_PACK.version,
      sourceReference: input.sourceReference,
      outputVatAccountId: outputVatAcc!.id,
      requestedBy: actorForInsert,
      ...(realActorName ? { requestedByName: realActorName } : {}),
      requestedAt: nowIso,
      packTitle: SALES_TAX_PACK.titleEn,
    };
    await client.query(
      `INSERT INTO company_settings (company_id, key, value_json, updated_by, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, now())
       ON CONFLICT (company_id, key) DO NOTHING`,
      [input.companyId, SALES_POLICY_KEY, JSON.stringify(pendingSales), realActorId],
    );

    const pendingPurchase = {
      status: 'PENDING_APPROVAL',
      packVersion: PURCHASE_TAX_PACK.version,
      sourceReference: input.sourceReference,
      inputVatAccountId: inputVatAcc!.id,
      vdsPayableAccountId: vdsAcc!.id,
      tdsPayableAccountId: tdsAcc!.id,
      reverseChargePayableAccountId: rcAcc!.id,
      requestedBy: actorForInsert,
      ...(realActorName ? { requestedByName: realActorName } : {}),
      requestedAt: nowIso,
      packTitle: PURCHASE_TAX_PACK.titleEn,
    };
    await client.query(
      `INSERT INTO company_settings (company_id, key, value_json, updated_by, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, now())
       ON CONFLICT (company_id, key) DO NOTHING`,
      [input.companyId, PURCHASE_POLICY_KEY, JSON.stringify(pendingPurchase), realActorId],
    );
  }

  return { salesActivated, purchaseActivated, createdTaxAccounts };
}

type RateEntryMap = Record<string, { rateBps: number; citation: string | null; status: string }>;

function validateRateEntryMap(
  rawMap: unknown,
  baselineMap: Record<string, { rateBps: number; citation: string | null; status: string | null }>,
  label: string,
): RateEntryMap {
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) {
    throw new AppError(
      400,
      'TAX_FEED_SCHEMA_INVALID',
      `${label} must be a JSON object mapping category codes to rate objects.`,
    );
  }
  const entries = Object.entries(rawMap as Record<string, unknown>);
  if (entries.length === 0) {
    throw new AppError(400, 'TAX_FEED_SCHEMA_INVALID', `${label} cannot be empty.`);
  }
  const merged: RateEntryMap = Object.fromEntries(
    Object.entries(baselineMap).map(([k, v]) => [
      k,
      { rateBps: v.rateBps, citation: v.citation, status: v.status ?? 'ACTIVE' },
    ]),
  );

  for (const [code, value] of entries) {
    if (!Object.prototype.hasOwnProperty.call(baselineMap, code)) {
      throw new AppError(400, 'TAX_FEED_CATEGORY_UNKNOWN', `Unknown ${label} code "${code}" in tax feed.`);
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new AppError(400, 'TAX_FEED_SCHEMA_INVALID', `Entry "${code}" in ${label} must be an object.`);
    }
    const item = value as Record<string, unknown>;
    const rateBps = item.rateBps;
    if (typeof rateBps !== 'number' || !Number.isInteger(rateBps) || rateBps < 0 || rateBps > 10_000) {
      throw new AppError(
        400,
        'TAX_FEED_RATE_OUT_OF_BOUNDS',
        `Rate for "${code}" in ${label} must be an integer between 0 and 10000 bps.`,
      );
    }
    const citation =
      item.citation === null || item.citation === undefined
        ? (baselineMap[code]?.citation ?? null)
        : typeof item.citation === 'string' && item.citation.trim().length <= 500
          ? item.citation.trim()
          : undefined;
    if (citation === undefined) {
      throw new AppError(400, 'TAX_FEED_SCHEMA_INVALID', `Invalid citation for "${code}" in ${label}.`);
    }
    const status =
      item.status === null || item.status === undefined
        ? (baselineMap[code]?.status ?? 'ACTIVE')
        : typeof item.status === 'string' && /^[A-Z_]{2,32}$/i.test(item.status.trim())
          ? item.status.trim().toUpperCase()
          : undefined;
    if (!status) {
      throw new AppError(400, 'TAX_FEED_SCHEMA_INVALID', `Invalid status for "${code}" in ${label}.`);
    }
    merged[code] = { rateBps, citation, status };
  }
  return merged;
}

export function validateRemoteTaxRateFeed(
  payload: unknown,
  feedUrl = 'remote',
): {
  sourceReference: string;
  vatCategories?: RateEntryMap;
  vdsRates?: RateEntryMap;
  tdsRates?: RateEntryMap;
} {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new AppError(400, 'TAX_FEED_SCHEMA_INVALID', 'Remote tax rate feed payload must be a JSON object.');
  }
  const json = payload as Record<string, unknown>;
  const hasVat = json.vatCategories !== undefined;
  const hasVds = json.vdsRates !== undefined;
  const hasTds = json.tdsRates !== undefined;
  if (!hasVat && !hasVds && !hasTds) {
    throw new AppError(
      400,
      'TAX_FEED_SCHEMA_INVALID',
      'Remote tax rate feed must include at least one of vatCategories, vdsRates, or tdsRates.',
    );
  }
  if (
    json.sourceReference !== undefined &&
    (typeof json.sourceReference !== 'string' ||
      json.sourceReference.trim().length === 0 ||
      json.sourceReference.trim().length > 500)
  ) {
    throw new AppError(
      400,
      'TAX_FEED_SCHEMA_INVALID',
      'Remote tax rate feed sourceReference must be a 1–500 char string.',
    );
  }

  return {
    sourceReference:
      typeof json.sourceReference === 'string' && json.sourceReference.trim()
        ? json.sourceReference.trim()
        : `Remote NBR feed (${feedUrl})`,
    ...(hasVat
      ? { vatCategories: validateRateEntryMap(json.vatCategories, PURCHASE_TAX_PACK.vatCategories, 'vatCategories') }
      : {}),
    ...(hasVds ? { vdsRates: validateRateEntryMap(json.vdsRates, PURCHASE_TAX_PACK.vdsRates, 'vdsRates') } : {}),
    ...(hasTds ? { tdsRates: validateRateEntryMap(json.tdsRates, PURCHASE_TAX_PACK.tdsRates, 'tdsRates') } : {}),
  };
}

export function validateTaxRateSchedule(schedule: unknown): StoredTaxRateOverrides {
  if (!schedule || typeof schedule !== 'object' || Array.isArray(schedule)) {
    throw new AppError(400, 'TAX_SCHEDULE_INVALID', 'Tax rate schedule must be a valid JSON object.');
  }
  const s = schedule as Record<string, unknown>;
  if (typeof s.version !== 'string' || !s.version.trim()) {
    throw new AppError(400, 'TAX_SCHEDULE_INVALID', 'Tax rate schedule version is required.');
  }
  if (typeof s.sourceReference !== 'string' || !s.sourceReference.trim() || s.sourceReference.length > 500) {
    throw new AppError(400, 'TAX_SCHEDULE_INVALID', 'Tax rate schedule sourceReference is invalid.');
  }
  const vatCategories = validateRateEntryMap(s.vatCategories, PURCHASE_TAX_PACK.vatCategories, 'vatCategories');
  const vdsRates = validateRateEntryMap(s.vdsRates, PURCHASE_TAX_PACK.vdsRates, 'vdsRates');
  const tdsRates = validateRateEntryMap(s.tdsRates, PURCHASE_TAX_PACK.tdsRates, 'tdsRates');

  return {
    ...(s as unknown as StoredTaxRateOverrides),
    vatCategories,
    vdsRates,
    tdsRates,
  };
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!match) return null;
  const octets = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return octets as [number, number, number, number];
}

function isBlockedIpv4Octets(a: number, b: number, c: number, _d: number): boolean {
  if (a === 0) return true; // 0.0.0.0/8 unspecified
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol assignments
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
  if (a >= 224) return true; // 224.0.0.0/4 multicast, 240.0.0.0/4 reserved & broadcast
  return false;
}

function parseIpv6Words(rawIp: string): number[] | null {
  let normalized = rawIp.trim().toLowerCase();
  if (normalized.includes('.')) {
    const lastColon = normalized.lastIndexOf(':');
    if (lastColon === -1) return null;
    const prefix = normalized.slice(0, lastColon);
    const v4 = parseIpv4Octets(normalized.slice(lastColon + 1));
    if (!v4) return null;
    const w6 = ((v4[0] << 8) | v4[1]).toString(16);
    const w7 = ((v4[2] << 8) | v4[3]).toString(16);
    normalized = prefix.endsWith(':') ? `${prefix}${w6}:${w7}` : `${prefix}:${w6}:${w7}`;
  }
  const halves = normalized.split('::');
  if (halves.length > 2) return null;
  const parsePart = (part: string): number[] | null => {
    if (part === '') return [];
    const groups = part.split(':');
    const out: number[] = [];
    for (const g of groups) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      out.push(Number.parseInt(g, 16));
    }
    return out;
  };
  const head = parsePart(halves[0] ?? '');
  if (!head) return null;
  if (halves.length === 1) {
    return head.length === 8 ? head : null;
  }
  const tail = parsePart(halves[1] ?? '');
  if (!tail) return null;
  const missing = 8 - head.length - tail.length;
  if (missing < 1) return null;
  return [...head, ...new Array<number>(missing).fill(0), ...tail];
}

export function isBlockedIpAddress(rawIp: string): boolean {
  const ip = rawIp
    .split('%')[0]!
    .replace(/^\[|\]$/g, '')
    .trim()
    .toLowerCase();
  const v4 = parseIpv4Octets(ip);
  if (v4) {
    return isBlockedIpv4Octets(v4[0], v4[1], v4[2], v4[3]);
  }
  const w = parseIpv6Words(ip);
  if (!w) return true;

  if (w.every((word) => word === 0)) return true; // :: unspecified
  if (w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0 && w[5] === 0 && w[6] === 0 && w[7] === 1) {
    return true; // ::1 loopback
  }
  // IPv4-mapped (::ffff:0:0/96) and IPv4-compatible (::/96)
  if (w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0 && (w[5] === 0xffff || w[5] === 0)) {
    return isBlockedIpv4Octets(w[6]! >> 8, w[6]! & 0xff, w[7]! >> 8, w[7]! & 0xff);
  }
  // IPv4-translated (::ffff:0:0:0/96)
  if (w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0xffff && w[5] === 0) {
    return isBlockedIpv4Octets(w[6]! >> 8, w[6]! & 0xff, w[7]! >> 8, w[7]! & 0xff);
  }
  // NAT64 (64:ff9b::/96 and 64:ff9b:1::/48)
  if (w[0] === 0x0064 && w[1] === 0xff9b && ((w[2] === 0 && w[3] === 0 && w[4] === 0 && w[5] === 0) || w[2] === 1)) {
    return true;
  }
  // 6to4 (2002::/16)
  if (w[0] === 0x2002) {
    return isBlockedIpv4Octets(w[1]! >> 8, w[1]! & 0xff, w[2]! >> 8, w[2]! & 0xff);
  }
  if ((w[0]! & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA / private IPv6
  if ((w[0]! & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((w[0]! & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
  if ((w[0]! & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (w[0] === 0x0100 && w[1] === 0 && w[2] === 0 && w[3] === 0) return true; // 100::/64 discard
  if (w[0] === 0x2001 && w[1] === 0) return true; // 2001::/32 Teredo
  return false;
}

export function validateRemoteNbrFeedUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppError(400, 'TAX_FEED_URL_UNSAFE', 'NBR_TAX_FEED_URL must be a valid URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new AppError(400, 'TAX_FEED_URL_UNSAFE', 'NBR_TAX_FEED_URL must use https://.');
  }
  if (parsed.username || parsed.password) {
    throw new AppError(400, 'TAX_FEED_URL_UNSAFE', 'NBR_TAX_FEED_URL must not embed credentials.');
  }
  const host = parsed.hostname
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '')
    .toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'ip6-localhost' ||
    host === 'ip6-loopback'
  ) {
    throw new AppError(400, 'TAX_FEED_URL_UNSAFE', 'NBR_TAX_FEED_URL cannot target localhost or internal hostnames.');
  }
  if (isIP(host) !== 0 && isBlockedIpAddress(host)) {
    throw new AppError(
      400,
      'TAX_FEED_URL_UNSAFE',
      'NBR_TAX_FEED_URL cannot target loopback, link-local, or private IP addresses.',
    );
  }
  return parsed;
}

async function fetchOptionalRemoteNbrFeed(): Promise<{
  feedStatus: 'LIVE_FEED' | 'VERIFIED_STATUTORY_BUNDLE';
  sourceReference: string;
  vatCategories?: RateEntryMap;
  vdsRates?: RateEntryMap;
  tdsRates?: RateEntryMap;
}> {
  const feedUrl = process.env.NBR_TAX_FEED_URL?.trim();
  if (feedUrl) {
    try {
      const validatedUrl = validateRemoteNbrFeedUrl(feedUrl);
      const host = validatedUrl.hostname
        .replace(/^\[|\]$/g, '')
        .replace(/\.+$/, '')
        .toLowerCase();
      if (isIP(host) === 0) {
        const resolved = await dnsLookup(host, { all: true, verbatim: true });
        if (resolved.length === 0 || resolved.some((entry) => isBlockedIpAddress(entry.address))) {
          throw new AppError(400, 'TAX_FEED_URL_UNSAFE', 'NBR_TAX_FEED_URL resolved to a disallowed IP address.');
        }
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      try {
        const response = await fetch(validatedUrl.toString(), {
          headers: { accept: 'application/json' },
          redirect: 'error',
          signal: controller.signal,
        });
        if (response.ok) {
          const json: unknown = await response.json();
          const validated = validateRemoteTaxRateFeed(json, validatedUrl.toString());
          return {
            feedStatus: 'LIVE_FEED',
            ...validated,
          };
        }
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      // Safe deterministic fallback to verified bundled statutory pack when offline or feed invalid/unsafe/unreachable.
    }
  }
  return {
    feedStatus: 'VERIFIED_STATUTORY_BUNDLE',
    sourceReference: 'NBR Latest Statutory Bundle · VAT & SD Act 2012, Ordinance No. 38 of 2026 & ITA 2023 ss.89–109',
  };
}

/**
 * 1-Click Sync / Import Latest NBR Tax & VAT Data:
 * Loads the latest verified NBR VAT, VDS & TDS schedules, links tax GL control accounts,
 * and activates posting eligibility in one atomic transaction.
 */
export async function importLatestNbrTaxRates(
  pool: Pool,
  input: {
    companyId: string;
    organisationId: string;
    actorUserId: string;
    sessionId: string;
    ip: string;
    userAgent: string | null;
    requestId: string;
    createMissingTaxAccounts?: boolean;
  },
): Promise<{
  taxRates: CompanyTaxRatesDto;
  activation: { salesActivated: boolean; purchaseActivated: boolean; createdTaxAccounts: string[] };
}> {
  const feed = await fetchOptionalRemoteNbrFeed();

  return withTransaction(pool, async (client) => {
    const schedule: StoredTaxRateOverrides = {
      version: PURCHASE_TAX_PACK.version,
      packTitle: PURCHASE_TAX_PACK.titleEn,
      source: 'NBR_LATEST_SYNC',
      feedStatus: feed.feedStatus,
      sourceReference: feed.sourceReference,
      syncedAt: new Date().toISOString(),
      effectiveFrom: PURCHASE_TAX_PACK.effectiveFrom,
      vatCategories:
        feed.vatCategories ??
        Object.fromEntries(
          Object.entries(PURCHASE_TAX_PACK.vatCategories).map(([k, v]) => [
            k,
            { rateBps: v.rateBps, citation: v.citation, status: v.status ?? 'ACTIVE' },
          ]),
        ),
      vdsRates:
        feed.vdsRates ??
        Object.fromEntries(
          Object.entries(PURCHASE_TAX_PACK.vdsRates).map(([k, v]) => [
            k,
            { rateBps: v.rateBps, citation: v.citation, status: v.status ?? 'ACTIVE' },
          ]),
        ),
      tdsRates:
        feed.tdsRates ??
        Object.fromEntries(
          Object.entries(PURCHASE_TAX_PACK.tdsRates).map(([k, v]) => [
            k,
            { rateBps: v.rateBps, citation: v.citation, status: v.status ?? 'ACTIVE' },
          ]),
        ),
    };

    const validatedSchedule = validateTaxRateSchedule(schedule);

    await client.query(
      `INSERT INTO company_settings (company_id, key, value_json, updated_by, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, now())
       ON CONFLICT (company_id, key)
       DO UPDATE SET value_json = EXCLUDED.value_json, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [input.companyId, TAX_SCHEDULE_SETTING_KEY, JSON.stringify(validatedSchedule), input.actorUserId],
    );

    const activation = await activateTaxPoliciesWithinTransaction(client, {
      companyId: input.companyId,
      organisationId: input.organisationId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      sourceReference: feed.sourceReference,
      createMissingTaxAccounts: input.createMissingTaxAccounts ?? true,
    });

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'tax_rates.imported_latest',
      entityType: 'company_settings',
      entityId: `${input.companyId}:${TAX_SCHEDULE_SETTING_KEY}`,
      after: {
        version: schedule.version,
        source: schedule.source,
        feedStatus: schedule.feedStatus,
        activation,
      },
      reason: `Imported latest NBR tax & VAT schedule (${schedule.version}).`,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    const taxRates = await getCompanyTaxRates(client, input.companyId);
    return { taxRates, activation };
  });
}

export interface CustomTaxRateRowInput {
  kind: TaxRateKind;
  code: string;
  ratePercent: string | number;
  citation?: string | null;
  status?: string | null;
}

/** Parses CSV/TSV tax rate schedule text (`kind,code,rate_percent,citation,status`). */
export function parseTaxRatesCsv(content: string): CustomTaxRateRowInput[] {
  const normalized = content
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  const nonEmptyFirstLine = normalized.split('\n').find((line) => line.trim().length > 0) ?? '';
  if (!nonEmptyFirstLine) {
    throw new AppError(400, 'TAX_IMPORT_EMPTY', 'Include a header row and at least one tax rate row.');
  }
  const delimiter = nonEmptyFirstLine.includes('\t') && !nonEmptyFirstLine.includes(',') ? '\t' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldStarted = false;

  const pushField = (): void => {
    row.push(field.trim());
    field = '';
    fieldStarted = false;
  };
  const pushRow = (): void => {
    pushField();
    if (row.some((cell) => cell !== '')) {
      rows.push(row);
    }
    row = [];
  };

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      if (fieldStarted && field.trim().length > 0) {
        throw new AppError(400, 'TAX_IMPORT_ROW_INVALID', 'A quote character appeared inside an unquoted CSV field.');
      }
      field = '';
      inQuotes = true;
      fieldStarted = true;
      continue;
    }
    if (ch === delimiter) {
      pushField();
      continue;
    }
    if (ch === '\n') {
      pushRow();
      continue;
    }
    field += ch;
    fieldStarted = true;
  }

  if (inQuotes) {
    throw new AppError(400, 'TAX_IMPORT_ROW_INVALID', 'The tax rate CSV ended inside an unterminated quoted field.');
  }
  if (field.length > 0 || row.length > 0) {
    pushRow();
  }

  if (rows.length < 2) {
    throw new AppError(400, 'TAX_IMPORT_EMPTY', 'Include a header row and at least one tax rate row.');
  }

  const headers = rows[0]!.map((h) =>
    h
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, ''),
  );
  const colIdx = (aliases: string[]) => headers.findIndex((h) => aliases.includes(h));

  const kindIdx = colIdx(['kind', 'tax_type', 'type']);
  const codeIdx = colIdx(['code', 'category', 'tax_category', 'tds_nature']);
  const rateIdx = colIdx(['rate_percent', 'rate', 'percent', 'rate_bps']);
  const citationIdx = colIdx(['citation', 'reference', 'sro', 'section']);
  const statusIdx = colIdx(['status', 'active']);

  if (kindIdx === -1 || codeIdx === -1 || rateIdx === -1) {
    throw new AppError(
      400,
      'TAX_IMPORT_HEADER_INVALID',
      'CSV header must include kind (VAT/VDS/TDS), code, and rate_percent.',
    );
  }

  return rows.slice(1).map((cells, idx) => {
    const rawKind = (cells[kindIdx] ?? '').toUpperCase();
    if (rawKind !== 'VAT' && rawKind !== 'VDS' && rawKind !== 'TDS') {
      throw new AppError(400, 'TAX_IMPORT_ROW_INVALID', `Row ${idx + 2}: kind must be VAT, VDS, or TDS.`);
    }
    const rawCode = (cells[codeIdx] ?? '').toUpperCase().trim();
    if (!rawCode) {
      throw new AppError(400, 'TAX_IMPORT_ROW_INVALID', `Row ${idx + 2}: code is required.`);
    }
    const rawRate = cells[rateIdx] ?? '';
    return {
      kind: rawKind,
      code: rawCode,
      ratePercent: rawRate,
      citation: citationIdx >= 0 ? cells[citationIdx] || null : null,
      status: statusIdx >= 0 && cells[statusIdx] ? cells[statusIdx]!.toUpperCase() : 'ACTIVE',
    };
  });
}

export async function importCustomTaxRates(
  pool: Pool,
  input: {
    companyId: string;
    organisationId: string;
    actorUserId: string;
    sessionId: string;
    ip: string;
    userAgent: string | null;
    requestId: string;
    rows: CustomTaxRateRowInput[];
    sourceReference?: string;
    autoActivatePolicies?: boolean;
  },
): Promise<{ taxRates: CompanyTaxRatesDto; updatedCount: number }> {
  if (input.rows.length === 0) {
    throw new AppError(400, 'TAX_IMPORT_EMPTY', 'Provide at least one tax rate row to import.');
  }

  return withTransaction(pool, async (client) => {
    const existing = await getStoredTaxRateOverrides(client, input.companyId);
    const schedule: StoredTaxRateOverrides = existing ?? {
      version: PURCHASE_TAX_PACK.version,
      packTitle: PURCHASE_TAX_PACK.titleEn,
      source: 'CUSTOM_IMPORT',
      feedStatus: 'CUSTOM_UPLOAD',
      sourceReference: input.sourceReference?.trim() || 'Custom statutory / SRO tax table import',
      syncedAt: new Date().toISOString(),
      effectiveFrom: PURCHASE_TAX_PACK.effectiveFrom,
      vatCategories: Object.fromEntries(
        Object.entries(PURCHASE_TAX_PACK.vatCategories).map(([k, v]) => [
          k,
          { rateBps: v.rateBps, citation: v.citation, status: v.status ?? 'ACTIVE' },
        ]),
      ),
      vdsRates: Object.fromEntries(
        Object.entries(PURCHASE_TAX_PACK.vdsRates).map(([k, v]) => [
          k,
          { rateBps: v.rateBps, citation: v.citation, status: v.status ?? 'ACTIVE' },
        ]),
      ),
      tdsRates: Object.fromEntries(
        Object.entries(PURCHASE_TAX_PACK.tdsRates).map(([k, v]) => [
          k,
          { rateBps: v.rateBps, citation: v.citation, status: v.status ?? 'ACTIVE' },
        ]),
      ),
    };

    let updatedCount = 0;
    for (const row of input.rows) {
      const rateBps = parsePercentToBps(row.ratePercent);
      const code = row.code.trim().toUpperCase();
      if (row.kind === 'VAT') {
        if (!(code in PURCHASE_TAX_PACK.vatCategories)) {
          throw new AppError(400, 'TAX_IMPORT_CATEGORY_UNKNOWN', `Unknown VAT category code "${code}".`);
        }
        const prev = schedule.vatCategories[code];
        schedule.vatCategories[code] = {
          rateBps,
          citation: row.citation ?? prev?.citation ?? null,
          status: row.status ?? prev?.status ?? 'ACTIVE',
        };
        updatedCount += 1;
      } else if (row.kind === 'VDS') {
        if (!(code in PURCHASE_TAX_PACK.vdsRates)) {
          throw new AppError(400, 'TAX_IMPORT_CATEGORY_UNKNOWN', `Unknown VDS category code "${code}".`);
        }
        const prev = schedule.vdsRates[code];
        schedule.vdsRates[code] = {
          rateBps,
          citation: row.citation ?? prev?.citation ?? null,
          status: row.status ?? prev?.status ?? 'ACTIVE',
        };
        updatedCount += 1;
      } else if (row.kind === 'TDS') {
        if (!(code in PURCHASE_TAX_PACK.tdsRates)) {
          throw new AppError(400, 'TAX_IMPORT_CATEGORY_UNKNOWN', `Unknown TDS nature code "${code}".`);
        }
        const prev = schedule.tdsRates[code];
        schedule.tdsRates[code] = {
          rateBps,
          citation: row.citation ?? prev?.citation ?? null,
          status: row.status ?? prev?.status ?? 'ACTIVE',
        };
        updatedCount += 1;
      }
    }

    schedule.source = 'CUSTOM_IMPORT';
    schedule.feedStatus = 'CUSTOM_UPLOAD';
    schedule.syncedAt = new Date().toISOString();
    if (input.sourceReference?.trim()) schedule.sourceReference = input.sourceReference.trim();

    const validatedSchedule = validateTaxRateSchedule(schedule);

    await client.query(
      `INSERT INTO company_settings (company_id, key, value_json, updated_by, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, now())
       ON CONFLICT (company_id, key)
       DO UPDATE SET value_json = EXCLUDED.value_json, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [input.companyId, TAX_SCHEDULE_SETTING_KEY, JSON.stringify(validatedSchedule), input.actorUserId],
    );

    if (input.autoActivatePolicies !== false) {
      await activateTaxPoliciesWithinTransaction(client, {
        companyId: input.companyId,
        organisationId: input.organisationId,
        actorUserId: input.actorUserId,
        sessionId: input.sessionId,
        ip: input.ip,
        userAgent: input.userAgent,
        requestId: input.requestId,
        sourceReference: schedule.sourceReference,
        createMissingTaxAccounts: true,
      });
    }

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'tax_rates.custom_imported',
      entityType: 'company_settings',
      entityId: `${input.companyId}:${TAX_SCHEDULE_SETTING_KEY}`,
      after: { updatedCount, sourceReference: schedule.sourceReference },
      reason: `Imported ${updatedCount} statutory/SRO rate update(s).`,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    const taxRates = await getCompanyTaxRates(client, input.companyId);
    return { taxRates, updatedCount };
  });
}

export function exportTaxRatesSampleCsv(): string {
  const rows = buildMergedRatesList(null).filter((r) => r.code !== 'OUT_OF_SCOPE' && r.code !== 'NONE');
  return [
    'kind,code,rate_percent,citation,status',
    ...rows.map(
      (r) =>
        `${r.kind},${r.code},${(r.rateBps / 100).toFixed(2).replace(/\.00$/, '')},"${(r.citation ?? '').replace(/"/g, '""')}",${r.status}`,
    ),
  ].join('\n');
}
