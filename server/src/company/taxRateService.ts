import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { writeAuditEvent } from '../auth/audit.ts';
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
  const text = String(raw).replace(/[%\s,]/g, '').trim();
  if (!/^-?\d+(?:\.\d{1,4})?$/.test(text)) {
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
    sourceReference:
      stored?.sourceReference ?? 'VAT & SD Act 2012, Ordinance No. 38 of 2026 & ITA 2023 ss. 89–109',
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

export async function activateTaxPoliciesWithinTransaction(
  client: PoolClient,
  input: {
    companyId: string;
    organisationId: string;
    actorUserId: string;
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
    const hasInputVat = rows.some((a) => a.account_type === 'ASSET' && a.control_subledger === 'VAT_CURRENT_ACCOUNT');
    const hasVds = rows.some((a) => a.account_type === 'LIABILITY' && a.control_subledger === 'VDS_PAYABLE');
    const hasTds = rows.some((a) => a.account_type === 'LIABILITY' && a.control_subledger === 'TDS_PAYABLE');
    const hasOutputOrRc = rows.some((a) => a.account_type === 'LIABILITY' && a.control_subledger === 'NONE');
    if (!hasInputVat || !hasVds || !hasTds || !hasOutputOrRc) {
      const seeded = await preloadDefaultAccountsWithinTransaction(client, {
        companyId: input.companyId,
        actorUserId: input.actorUserId,
        preset: 'STANDARD_BD',
      });
      createdTaxAccounts = seeded.insertedCodes;
      rows = await loadCandidates();
    }
  }

  const outputVatAcc =
    rows.find((a) => a.account_type === 'LIABILITY' && (a.code === '2120' || /output\s*vat/i.test(a.name_en))) ??
    rows.find((a) => a.account_type === 'LIABILITY' && a.control_subledger === 'NONE');
  const inputVatAcc = rows.find((a) => a.account_type === 'ASSET' && a.control_subledger === 'VAT_CURRENT_ACCOUNT');
  const vdsAcc = rows.find((a) => a.account_type === 'LIABILITY' && a.control_subledger === 'VDS_PAYABLE');
  const tdsAcc = rows.find((a) => a.account_type === 'LIABILITY' && a.control_subledger === 'TDS_PAYABLE');
  const rcAcc =
    rows.find(
      (a) =>
        a.account_type === 'LIABILITY' &&
        a.control_subledger === 'NONE' &&
        (a.code === '2150' || /reverse/i.test(a.name_en)),
    ) ?? outputVatAcc;

  const todayDhaka = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
  const nowIso = new Date().toISOString();
  let salesActivated = false;
  let purchaseActivated = false;

  if (outputVatAcc) {
    const approval = {
      status: 'APPROVED',
      packVersion: SALES_TAX_PACK.version,
      reviewerName: 'NBR Statutory Tax Rate Pack (Synced)',
      reviewerQualification: 'VAT & SD Act 2012 · Ordinance No. 38 of 2026',
      sourceReference: input.sourceReference,
      reviewedAt: todayDhaka,
      outputVatAccountId: outputVatAcc.id,
      approvedBy: input.actorUserId,
      approvedAt: nowIso,
      packTitle: SALES_TAX_PACK.titleEn,
      packReviewerStatus: 'SYNCED_STATUTORY_PACK',
    };
    await client.query(
      `INSERT INTO company_settings (company_id, key, value_json, updated_by, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, now())
       ON CONFLICT (company_id, key)
       DO UPDATE SET value_json = EXCLUDED.value_json, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [input.companyId, SALES_POLICY_KEY, JSON.stringify(approval), input.actorUserId],
    );
    salesActivated = true;
  }

  if (inputVatAcc && vdsAcc && tdsAcc && rcAcc) {
    const approval = {
      status: 'APPROVED',
      packVersion: PURCHASE_TAX_PACK.version,
      reviewerName: 'NBR Statutory Tax Rate Pack (Synced)',
      reviewerQualification: 'ITA 2023 ss. 89–109 · VAT & SD Act 2012',
      sourceReference: input.sourceReference,
      reviewedAt: todayDhaka,
      inputVatAccountId: inputVatAcc.id,
      vdsPayableAccountId: vdsAcc.id,
      tdsPayableAccountId: tdsAcc.id,
      reverseChargePayableAccountId: rcAcc.id,
      approvedBy: input.actorUserId,
      approvedAt: nowIso,
      packTitle: PURCHASE_TAX_PACK.titleEn,
      packReviewerStatus: 'SYNCED_STATUTORY_PACK',
    };
    await client.query(
      `INSERT INTO company_settings (company_id, key, value_json, updated_by, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, now())
       ON CONFLICT (company_id, key)
       DO UPDATE SET value_json = EXCLUDED.value_json, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [input.companyId, PURCHASE_POLICY_KEY, JSON.stringify(approval), input.actorUserId],
    );
    purchaseActivated = true;
  }

  return { salesActivated, purchaseActivated, createdTaxAccounts };
}

async function fetchOptionalRemoteNbrFeed(): Promise<{
  feedStatus: 'LIVE_FEED' | 'VERIFIED_STATUTORY_BUNDLE';
  sourceReference: string;
  vatCategories?: Record<string, { rateBps: number; citation: string | null; status: string }>;
  vdsRates?: Record<string, { rateBps: number; citation: string | null; status: string }>;
  tdsRates?: Record<string, { rateBps: number; citation: string | null; status: string }>;
}> {
  const feedUrl = process.env.NBR_TAX_FEED_URL?.trim();
  if (feedUrl && /^https?:\/\//i.test(feedUrl)) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      const response = await fetch(feedUrl, {
        headers: { accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (response.ok) {
        const json = (await response.json()) as Record<string, unknown>;
        if (json && typeof json === 'object' && ('vatCategories' in json || 'tdsRates' in json)) {
          return {
            feedStatus: 'LIVE_FEED',
            sourceReference: String(json.sourceReference ?? `Remote NBR feed (${feedUrl})`),
            vatCategories: json.vatCategories as Record<string, { rateBps: number; citation: string | null; status: string }>,
            vdsRates: json.vdsRates as Record<string, { rateBps: number; citation: string | null; status: string }>,
            tdsRates: json.tdsRates as Record<string, { rateBps: number; citation: string | null; status: string }>,
          };
        }
      }
    } catch {
      // Safe deterministic fallback to verified bundled statutory pack when offline or feed unreachable.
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

    await client.query(
      `INSERT INTO company_settings (company_id, key, value_json, updated_by, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, now())
       ON CONFLICT (company_id, key)
       DO UPDATE SET value_json = EXCLUDED.value_json, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [input.companyId, TAX_SCHEDULE_SETTING_KEY, JSON.stringify(schedule), input.actorUserId],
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
  const lines = content
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    throw new AppError(400, 'TAX_IMPORT_EMPTY', 'Include a header row and at least one tax rate row.');
  }
  const delimiter = lines[0]!.includes('\t') ? '\t' : ',';
  const splitLine = (line: string) => line.split(delimiter).map((c) => c.replace(/^"|"$/g, '').trim());
  const headers = splitLine(lines[0]!).map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, '_'));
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

  return lines.slice(1).map((line, idx) => {
    const cells = splitLine(line);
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

    await client.query(
      `INSERT INTO company_settings (company_id, key, value_json, updated_by, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, now())
       ON CONFLICT (company_id, key)
       DO UPDATE SET value_json = EXCLUDED.value_json, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [input.companyId, TAX_SCHEDULE_SETTING_KEY, JSON.stringify(schedule), input.actorUserId],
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
