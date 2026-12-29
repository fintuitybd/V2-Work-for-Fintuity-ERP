import { publishEvent } from '../platform/webhookService.ts';
import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { getActiveTenantContext, withTenantContext, withTransaction } from '../db/transaction.ts';
import { AppError } from '../errors.ts';
import { writeAuditEvent } from '../auth/audit.ts';
import { formatPoishaAsBdt, parseBdtToPoisha } from '../company/money.ts';
import { formatDatabaseDate, isValidIsoDate } from '../company/dates.ts';
import { allocateSalesNumber, resolvePeriodForNumbering } from '../sales/salesService.ts';
import { postSystemJournalWithinTransaction } from '../ledger/ledgerService.ts';
import { assertStatementImportAllowed } from './common.ts';

export type MfsProvider = 'BKASH' | 'NAGAD' | 'SSLCOMMERZ' | 'AAMARPAY';

export type MfsSettlementStatus =
  'ALLOCATED' | 'SUSPENSE_OPEN' | 'ALLOCATION_PENDING_REVIEW' | 'ALLOCATED_FROM_SUSPENSE' | 'LEGACY_UNLINKED';

export interface MfsPendingAllocationDto {
  documentId: string;
  amountPoisha: string;
  amountBdt: string;
}

export interface MfsWebhookEventDto {
  id: string;
  companyId: string;
  provider: MfsProvider;
  externalTrxId: string;
  invoiceId: string | null;
  invoiceNumber?: string | null;
  customerName?: string | null;
  grossAmountPoisha: string;
  grossAmountBdt: string;
  mdrFeeBps: number;
  mdrFeePoisha: string;
  mdrFeeBdt: string;
  netSettledPoisha: string;
  netSettledBdt: string;
  signatureVerified: boolean;
  journalId: string | null;
  settlementStatus: MfsSettlementStatus;
  suspenseAccountId: string | null;
  suspenseJournalLineId: string | null;
  bankAccountId: string | null;
  salesReceiptId: string | null;
  clearingJournalId: string | null;
  suspenseResolutionId: string | null;
  pendingPartyId: string | null;
  pendingPartyName?: string | null;
  pendingInvoiceId: string | null;
  pendingInvoiceNumber?: string | null;
  pendingAllocations: MfsPendingAllocationDto[];
  pendingAllocationDate: string | null;
  allocationRequestedBy: string | null;
  allocationRequestedAt: string | null;
  allocationReason: string | null;
  allocationEvidenceReference: string | null;
  allocationReviewedBy: string | null;
  allocationReviewedAt: string | null;
  allocationReviewNote: string | null;
  rawPayload: string;
  processedAt: string;
}

export interface MfsSuspenseAllocationEntryInput {
  documentId: string;
  amount: string;
}

export interface MfsAuditContext {
  organisationId: string;
  actorUserId: string;
  sessionId: string;
  ip: string;
  userAgent: string | null;
  requestId: string;
}

export interface RequestMfsSuspenseAllocationInput extends MfsAuditContext {
  companyId: string;
  eventId: string;
  partyId: string;
  invoiceId?: string | null;
  allocations?: MfsSuspenseAllocationEntryInput[] | null;
  allocationDate?: string | null;
  reason: string;
  evidenceReference: string;
}

export interface DecideMfsSuspenseAllocationInput extends MfsAuditContext {
  companyId: string;
  eventId: string;
  decision: 'APPROVE' | 'REJECT';
  note: string;
}

export interface ProcessMfsWebhookInput {
  companyId: string;
  provider: string;
  signature?: string;
  secret?: string;
  rawPayload?: string;
  payload: {
    externalTrxId?: string;
    trxId?: string;
    trxID?: string;
    paymentRefId?: string;
    transactionId?: string;
    invoiceId?: string | null;
    invoice_id?: string | null;
    merchantInvoiceNumber?: string;
    orderId?: string;
    order_id?: string;
    grossAmountPoisha?: string | number | bigint;
    amount?: string | number;
    mdrFeeBps?: number;
    mdr_fee_bps?: number;
    valueDate?: string;
    [key: string]: unknown;
  };
  audit?: {
    organisationId?: string | null;
    actorUserId?: string | null;
    sessionId?: string | null;
    ip?: string | null;
    userAgent?: string | null;
    requestId?: string | null;
  };
}

export interface PgwBatchTransactionInput {
  externalTrxId: string;
  invoiceId?: string | null;
  grossAmountPoisha?: string | number | bigint;
  amount?: string | number;
  mdrFeeBps?: number;
  valueDate?: string;
  signature?: string;
}

export interface PgwBatchSettlementInput {
  companyId: string;
  provider: 'SSLCOMMERZ' | 'AAMARPAY';
  batchReference: string;
  settlementDate: string;
  transactions: PgwBatchTransactionInput[];
  secret?: string;
  signature?: string;
  rawPayload?: string;
  idempotencyKey?: string | null;
  audit?: {
    organisationId?: string | null;
    actorUserId?: string | null;
    sessionId?: string | null;
    ip?: string | null;
    userAgent?: string | null;
    requestId?: string | null;
  };
}

export interface PgwBatchReconciliationResult {
  batchReference: string;
  provider: MfsProvider;
  settlementDate: string;
  verificationStatus?: 'VERIFIED' | 'PENDING_VERIFICATION';
  totalTransactions: number;
  reconciledCount: number;
  replayedCount: number;
  totalGrossPoisha: string;
  totalGrossBdt: string;
  totalMdrFeePoisha: string;
  totalMdrFeeBdt: string;
  totalNetSettledPoisha: string;
  totalNetSettledBdt: string;
  events: MfsWebhookEventDto[];
}

export function getWebhookSecret(provider: string, overrideSecret?: string, companyId?: string): string {
  if (overrideSecret && overrideSecret.trim()) return overrideSecret.trim();
  const upper = provider.toUpperCase().trim();
  if (companyId && companyId.trim()) {
    const normalizedCompany = companyId
      .trim()
      .replace(/[^a-zA-Z0-9]/g, '_')
      .toUpperCase();
    const companySecret =
      process.env[`${upper}_WEBHOOK_SECRET_${normalizedCompany}`] ||
      process.env[`${upper}_WEBHOOK_SECRET_${companyId.trim()}`];
    if (companySecret && companySecret.trim()) {
      return companySecret.trim();
    }
  }
  const providerKey = `${upper}_WEBHOOK_SECRET`;
  const secret = process.env[providerKey];
  if (!secret || !secret.trim()) {
    throw new AppError(
      500,
      'MFS_WEBHOOK_SECRET_NOT_CONFIGURED',
      `Webhook secret is not configured for provider ${provider}. Set ${providerKey} in environment variables.`,
    );
  }
  return secret.trim();
}

/**
 * Verify HMAC-SHA256 signature using crypto.timingSafeEqual.
 */
export function verifyWebhookSignature(rawPayload: string, signature: string | undefined, secret: string): boolean {
  if (!signature || !signature.trim()) return false;
  const cleanSig = signature.trim().replace(/^sha256=/i, '');

  const expectedHex = crypto.createHmac('sha256', secret).update(rawPayload).digest('hex');
  const hexBuf = Buffer.from(expectedHex, 'utf8');
  const sigBuf = Buffer.from(cleanSig, 'utf8');
  if (hexBuf.length === sigBuf.length && crypto.timingSafeEqual(hexBuf, sigBuf)) {
    return true;
  }

  const expectedB64 = crypto.createHmac('sha256', secret).update(rawPayload).digest('base64');
  const b64Buf = Buffer.from(expectedB64, 'utf8');
  if (b64Buf.length === sigBuf.length && crypto.timingSafeEqual(b64Buf, sigBuf)) {
    return true;
  }

  return false;
}

/**
 * Computes exact integer MDR fee split using BigInt:
 * mdrFeePoisha = floor(grossAmountPoisha * BigInt(mdrFeeBps) / 10000n)
 * netSettledPoisha = grossAmountPoisha - mdrFeePoisha
 */
export function calculateMdrFeeSplit(
  grossAmountPoisha: bigint,
  mdrFeeBps: number,
): { mdrFeePoisha: bigint; netSettledPoisha: bigint } {
  if (grossAmountPoisha < 0n) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Gross amount cannot be negative.');
  }
  if (!Number.isInteger(mdrFeeBps) || mdrFeeBps < 0 || mdrFeeBps > 10000) {
    throw new AppError(400, 'INVALID_MDR_RATE', 'MDR fee basis points must be an integer between 0 and 10000.');
  }
  const mdrFeePoisha = (grossAmountPoisha * BigInt(mdrFeeBps)) / 10000n;
  const netSettledPoisha = grossAmountPoisha - mdrFeePoisha;
  return { mdrFeePoisha, netSettledPoisha };
}

interface MfsWebhookEventRow {
  id: string;
  company_id: string;
  provider: string;
  external_trx_id: string;
  invoice_id: string | null;
  invoice_number?: string | null;
  customer_name?: string | null;
  gross_amount_poisha: string | bigint;
  mdr_fee_bps: number;
  mdr_fee_poisha: string | bigint;
  net_settled_poisha: string | bigint;
  signature_verified: boolean;
  journal_id: string | null;
  settlement_status?: string | null;
  suspense_account_id?: string | null;
  suspense_journal_line_id?: string | null;
  bank_account_id?: string | null;
  sales_receipt_id?: string | null;
  clearing_journal_id?: string | null;
  suspense_resolution_id?: string | null;
  pending_party_id?: string | null;
  pending_party_name?: string | null;
  pending_invoice_id?: string | null;
  pending_invoice_number?: string | null;
  pending_allocations_json?: unknown;
  pending_allocation_date?: Date | string | null;
  allocation_requested_by?: string | null;
  allocation_requested_at?: Date | string | null;
  allocation_reason?: string | null;
  allocation_evidence_reference?: string | null;
  allocation_reviewed_by?: string | null;
  allocation_reviewed_at?: Date | string | null;
  allocation_review_note?: string | null;
  raw_payload: string;
  processed_at: Date | string;
}

function parsePendingAllocations(raw: unknown): MfsPendingAllocationDto[] {
  if (!raw) return [];
  const parsed =
    typeof raw === 'string'
      ? (() => {
          try {
            return JSON.parse(raw) as unknown;
          } catch {
            return [];
          }
        })()
      : raw;
  if (!Array.isArray(parsed)) return [];
  const result: MfsPendingAllocationDto[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as { documentId?: unknown; amountPoisha?: unknown };
    if (typeof obj.documentId !== 'string') continue;
    const amountStr = typeof obj.amountPoisha === 'string' ? obj.amountPoisha : String(obj.amountPoisha ?? '');
    if (!/^\d+$/.test(amountStr)) continue;
    result.push({
      documentId: obj.documentId,
      amountPoisha: amountStr,
      amountBdt: formatPoishaAsBdt(BigInt(amountStr)),
    });
  }
  return result;
}

function mapMfsWebhookEvent(row: MfsWebhookEventRow): MfsWebhookEventDto {
  const gross = BigInt(row.gross_amount_poisha);
  const mdr = BigInt(row.mdr_fee_poisha);
  const net = BigInt(row.net_settled_poisha);
  const fallbackStatus: MfsSettlementStatus = row.invoice_id ? 'ALLOCATED' : 'LEGACY_UNLINKED';
  return {
    id: row.id,
    companyId: row.company_id,
    provider: row.provider as MfsProvider,
    externalTrxId: row.external_trx_id,
    invoiceId: row.invoice_id,
    invoiceNumber: row.invoice_number ?? null,
    customerName: row.customer_name ?? null,
    grossAmountPoisha: gross.toString(),
    grossAmountBdt: formatPoishaAsBdt(gross),
    mdrFeeBps: Number(row.mdr_fee_bps),
    mdrFeePoisha: mdr.toString(),
    mdrFeeBdt: formatPoishaAsBdt(mdr),
    netSettledPoisha: net.toString(),
    netSettledBdt: formatPoishaAsBdt(net),
    signatureVerified: Boolean(row.signature_verified),
    journalId: row.journal_id,
    settlementStatus: (row.settlement_status as MfsSettlementStatus | undefined) ?? fallbackStatus,
    suspenseAccountId: row.suspense_account_id ?? null,
    suspenseJournalLineId: row.suspense_journal_line_id ?? null,
    bankAccountId: row.bank_account_id ?? null,
    salesReceiptId: row.sales_receipt_id ?? null,
    clearingJournalId: row.clearing_journal_id ?? null,
    suspenseResolutionId: row.suspense_resolution_id ?? null,
    pendingPartyId: row.pending_party_id ?? null,
    pendingPartyName: row.pending_party_name ?? null,
    pendingInvoiceId: row.pending_invoice_id ?? null,
    pendingInvoiceNumber: row.pending_invoice_number ?? null,
    pendingAllocations: parsePendingAllocations(row.pending_allocations_json),
    pendingAllocationDate: row.pending_allocation_date
      ? row.pending_allocation_date instanceof Date
        ? formatDatabaseDate(row.pending_allocation_date)
        : String(row.pending_allocation_date).slice(0, 10)
      : null,
    allocationRequestedBy: row.allocation_requested_by ?? null,
    allocationRequestedAt: row.allocation_requested_at
      ? row.allocation_requested_at instanceof Date
        ? row.allocation_requested_at.toISOString()
        : String(row.allocation_requested_at)
      : null,
    allocationReason: row.allocation_reason ?? null,
    allocationEvidenceReference: row.allocation_evidence_reference ?? null,
    allocationReviewedBy: row.allocation_reviewed_by ?? null,
    allocationReviewedAt: row.allocation_reviewed_at
      ? row.allocation_reviewed_at instanceof Date
        ? row.allocation_reviewed_at.toISOString()
        : String(row.allocation_reviewed_at)
      : null,
    allocationReviewNote: row.allocation_review_note ?? null,
    rawPayload: row.raw_payload,
    processedAt: row.processed_at instanceof Date ? row.processed_at.toISOString() : String(row.processed_at),
  };
}

const CANONICAL_MFS_WALLET_BY_PROVIDER: Record<
  MfsProvider,
  { code: string; nameEn: string; nameBn: string; lookupOrder: readonly string[] }
> = {
  BKASH: {
    code: '1112',
    nameEn: 'bKash Merchant MFS Account',
    nameBn: 'বিকাশ মার্চেন্ট এমএফএস হিসাব',
    lookupOrder: ['1112'],
  },
  NAGAD: {
    code: '1113',
    nameEn: 'Nagad Merchant MFS Account',
    nameBn: 'নগদ মার্চেন্ট এমএফএস হিসাব',
    lookupOrder: ['1113'],
  },
  SSLCOMMERZ: {
    code: '1111',
    nameEn: 'Bank Current Account (Primary)',
    nameBn: 'ব্যাংক চলতি হিসাব (প্রধান)',
    lookupOrder: ['1111', '1112', '1113', '1110'],
  },
  AAMARPAY: {
    code: '1111',
    nameEn: 'Bank Current Account (Primary)',
    nameBn: 'ব্যাংক চলতি হিসাব (প্রধান)',
    lookupOrder: ['1111', '1112', '1113', '1110'],
  },
};

export async function resolveMfsAccounts(
  client: PoolClient,
  companyId: string,
  provider: string,
): Promise<{
  mfsWalletAccount: { id: string; code: string };
  mdrFeeAccount: { id: string; code: string };
  arAccount: { id: string; code: string };
}> {
  const normalizedProvider = provider.toUpperCase().trim() as MfsProvider;
  const walletSpec = CANONICAL_MFS_WALLET_BY_PROVIDER[normalizedProvider] ?? CANONICAL_MFS_WALLET_BY_PROVIDER.BKASH;

  // 1. MFS / PGW Merchant Settlement Wallet (canonical 1112 bKash, 1113 Nagad, 1111 PGW bank — NEVER 1120 AR)
  const providerBankAccount = (
    await client.query<{ id: string; code: string }>(
      `SELECT a.id, a.code
         FROM bank_accounts b
         JOIN accounts a ON a.company_id = b.company_id AND a.id = b.gl_account_id
        WHERE b.company_id = $1
          AND b.provider = $2
          AND b.status = 'ACTIVE'
          AND a.is_active = true
          AND a.account_type = 'ASSET'
          AND a.control_subledger = 'BANK_MFS'
          AND a.code NOT IN ('1120', '1210')
        LIMIT 1`,
      [companyId, normalizedProvider],
    )
  ).rows[0];

  let mfsWallet = providerBankAccount;

  if (!mfsWallet) {
    mfsWallet = (
      await client.query<{ id: string; code: string }>(
        `SELECT id, code
           FROM accounts
          WHERE company_id = $1
            AND code = ANY($2::text[])
            AND is_active = true
            AND account_type = 'ASSET'
            AND control_subledger = 'BANK_MFS'
            AND code NOT IN ('1120', '1210')
          ORDER BY array_position($2::text[], code) ASC
          LIMIT 1`,
        [companyId, [...walletSpec.lookupOrder]],
      )
    ).rows[0];
  }

  if (!mfsWallet) {
    const parentRes = await client.query<{ id: string }>(
      `SELECT id FROM accounts WHERE company_id = $1 AND code = '1000' LIMIT 1`,
      [companyId],
    );
    const parentId = parentRes.rows[0]?.id ?? null;
    const inserted = await client.query<{ id: string; code: string }>(
      `INSERT INTO accounts (
         company_id, code, name_en, name_bn, account_type, sub_category, ifrs_category,
         parent_id, control_subledger, currency, tax_mapping_json, is_active
       ) VALUES ($1, $2, $3, $4, 'ASSET', 'CURRENT_ASSET', 'NA_BALANCE_SHEET', $5, 'BANK_MFS', 'BDT', '{}'::jsonb, true)
       ON CONFLICT (company_id, code) DO NOTHING
       RETURNING id, code`,
      [companyId, walletSpec.code, walletSpec.nameEn, walletSpec.nameBn, parentId],
    );
    mfsWallet = inserted.rows[0];
    if (!mfsWallet) {
      mfsWallet = (
        await client.query<{ id: string; code: string }>(
          `SELECT id, code
             FROM accounts
            WHERE company_id = $1
              AND code = $2
              AND is_active = true
              AND account_type = 'ASSET'
              AND control_subledger = 'BANK_MFS'
            LIMIT 1`,
          [companyId, walletSpec.code],
        )
      ).rows[0];
    }
    if (!mfsWallet) {
      throw new AppError(
        409,
        'MFS_WALLET_ACCOUNT_MISSING',
        `Configure an active BANK_MFS wallet account (${walletSpec.code}) before settling ${normalizedProvider}.`,
      );
    }
  }

  // 2. MDR Fee Expense: Account 5510 (Bank Charges, MFS Fees & Finance Cost)
  let mdrFee = (
    await client.query<{ id: string; code: string }>(
      `SELECT id, code
         FROM accounts
        WHERE company_id = $1
          AND code = ANY($2::text[])
          AND is_active = true
          AND account_type = 'EXPENSE'
        ORDER BY array_position($2::text[], code) ASC
        LIMIT 1`,
      [companyId, ['5510', '5190', '5820']],
    )
  ).rows[0];

  if (!mdrFee) {
    const parentRes = await client.query<{ id: string }>(
      `SELECT id FROM accounts WHERE company_id = $1 AND code = '5000' LIMIT 1`,
      [companyId],
    );
    const parentId = parentRes.rows[0]?.id ?? null;
    const inserted = await client.query<{ id: string; code: string }>(
      `INSERT INTO accounts (
         company_id, code, name_en, name_bn, account_type, sub_category, ifrs_category,
         parent_id, control_subledger, currency, tax_mapping_json, is_active
       ) VALUES ($1, '5510', 'Bank Charges, MFS Fees & Finance Cost', 'ব্যাংক চার্জ, এমএফএস ফি ও আর্থিক ব্যয়', 'EXPENSE', 'FINANCE_COST', 'FINANCING', $2, 'NONE', 'BDT', '{"vat":"STANDARD_15","tds":"NONE"}'::jsonb, true)
       ON CONFLICT (company_id, code) DO NOTHING
       RETURNING id, code`,
      [companyId, parentId],
    );
    mdrFee = inserted.rows[0];
    if (!mdrFee) {
      mdrFee = (
        await client.query<{ id: string; code: string }>(
          `SELECT id, code FROM accounts WHERE company_id = $1 AND code = '5510' AND is_active = true LIMIT 1`,
          [companyId],
        )
      ).rows[0];
    }
    if (!mdrFee) {
      throw new AppError(409, 'MDR_FEE_ACCOUNT_MISSING', 'Configure an active MDR fee expense account (5510).');
    }
  }

  // 3. Trade Accounts Receivable: canonical 1120 (AR) — NEVER 1210 IT Equipment PPE!
  let ar = (
    await client.query<{ id: string; code: string }>(
      `SELECT id, code
         FROM accounts
        WHERE company_id = $1
          AND is_active = true
          AND account_type = 'ASSET'
          AND control_subledger = 'AR'
          AND code <> '1210'
        ORDER BY CASE WHEN code = '1120' THEN 0 ELSE 1 END, code ASC
        LIMIT 1`,
      [companyId],
    )
  ).rows[0];

  if (!ar) {
    const parentRes = await client.query<{ id: string }>(
      `SELECT id FROM accounts WHERE company_id = $1 AND code = '1000' LIMIT 1`,
      [companyId],
    );
    const parentId = parentRes.rows[0]?.id ?? null;
    const inserted = await client.query<{ id: string; code: string }>(
      `INSERT INTO accounts (
         company_id, code, name_en, name_bn, account_type, sub_category, ifrs_category,
         parent_id, control_subledger, currency, tax_mapping_json, is_active
       ) VALUES ($1, '1120', 'Trade Accounts Receivable', 'বাণিজ্যিক প্রাপ্য হিসাব', 'ASSET', 'CURRENT_ASSET', 'NA_BALANCE_SHEET', $2, 'AR', 'BDT', '{}'::jsonb, true)
       ON CONFLICT (company_id, code) DO NOTHING
       RETURNING id, code`,
      [companyId, parentId],
    );
    ar = inserted.rows[0];
    if (!ar) {
      ar = (
        await client.query<{ id: string; code: string }>(
          `SELECT id, code
             FROM accounts
            WHERE company_id = $1
              AND code = '1120'
              AND is_active = true
              AND account_type = 'ASSET'
              AND control_subledger = 'AR'
            LIMIT 1`,
          [companyId],
        )
      ).rows[0];
    }
    if (!ar) {
      throw new AppError(
        409,
        'AR_CONTROL_ACCOUNT_MISSING',
        'Configure an active Trade Accounts Receivable (1120, control_subledger = AR) account.',
      );
    }
  }

  return { mfsWalletAccount: mfsWallet, mdrFeeAccount: mdrFee, arAccount: ar };
}

export async function resolveMfsSuspenseAccount(
  client: PoolClient,
  companyId: string,
): Promise<{ id: string; code: string }> {
  const existing2195 = (
    await client.query<{ id: string; code: string }>(
      `SELECT id, code
         FROM accounts
        WHERE company_id = $1
          AND code = '2195'
          AND is_active = true
          AND account_type = 'LIABILITY'
          AND control_subledger = 'SUSPENSE'
        LIMIT 1`,
      [companyId],
    )
  ).rows[0];
  if (existing2195) {
    return existing2195;
  }

  const parentRes = await client.query<{ id: string }>(
    `SELECT id FROM accounts WHERE company_id = $1 AND code = '2000' LIMIT 1`,
    [companyId],
  );
  const parentId = parentRes.rows[0]?.id ?? null;
  const inserted = await client.query<{ id: string; code: string }>(
    `INSERT INTO accounts (
       company_id, code, name_en, name_bn, account_type, sub_category, ifrs_category,
       parent_id, control_subledger, currency, tax_mapping_json, is_active
     ) VALUES ($1, '2195', 'MFS Unidentified Receipts Suspense', 'এমএফএস অচিহ্নিত প্রাপ্তি সাসপেন্স', 'LIABILITY', 'CURRENT_LIABILITY', 'NA_BALANCE_SHEET', $2, 'SUSPENSE', 'BDT', '{}'::jsonb, true)
     ON CONFLICT (company_id, code) DO NOTHING
     RETURNING id, code`,
    [companyId, parentId],
  );
  if (inserted.rows[0]) {
    return inserted.rows[0];
  }

  const fallback = (
    await client.query<{ id: string; code: string }>(
      `SELECT id, code
         FROM accounts
        WHERE company_id = $1
          AND is_active = true
          AND account_type = 'LIABILITY'
          AND control_subledger = 'SUSPENSE'
        ORDER BY CASE WHEN code = '2195' THEN 0 ELSE 1 END, code ASC
        LIMIT 1`,
      [companyId],
    )
  ).rows[0];
  if (fallback) {
    return fallback;
  }

  throw new AppError(
    409,
    'MFS_SUSPENSE_ACCOUNT_MISSING',
    'Configure an active LIABILITY suspense account (2195, control_subledger = SUSPENSE) before receiving unidentified MFS receipts.',
  );
}

async function resolveBankAccountId(
  client: PoolClient,
  companyId: string,
  provider: string,
  glAccountId: string,
): Promise<string> {
  const existing = await client.query<{ id: string; status: string }>(
    `SELECT id, status
       FROM bank_accounts
      WHERE company_id = $1
        AND (gl_account_id = $3 OR (provider = $2 AND status = 'ACTIVE'))
      ORDER BY CASE WHEN gl_account_id = $3 THEN 0 ELSE 1 END
      LIMIT 1`,
    [companyId, provider, glAccountId],
  );
  if (existing.rows[0]) {
    if (existing.rows[0].status !== 'ACTIVE') {
      throw new AppError(409, 'BANK_ACCOUNT_INACTIVE', `The settlement bank/MFS account for ${provider} is inactive.`);
    }
    return existing.rows[0].id;
  }

  const inserted = await client.query<{ id: string }>(
    `INSERT INTO bank_accounts (
       company_id, name, kind, provider, currency, gl_account_id, status, is_principal
     ) VALUES ($1, $2, 'MFS', $3, 'BDT', $4, 'ACTIVE', false)
     RETURNING id`,
    [companyId, `${provider} Merchant Account`, provider, glAccountId],
  );
  return inserted.rows[0]!.id;
}

async function resolveSystemActor(
  client: PoolClient,
  companyId: string,
  preferredUserId?: string | null,
): Promise<string> {
  if (preferredUserId && preferredUserId.trim()) {
    const memberCheck = await client.query<{ user_id: string }>(
      `SELECT m.user_id
         FROM company_memberships cm
         JOIN memberships m ON m.id = cm.membership_id
        WHERE cm.company_id = $1 AND m.user_id = $2
        LIMIT 1`,
      [companyId, preferredUserId.trim()],
    );
    if (memberCheck.rows[0]?.user_id) {
      return memberCheck.rows[0].user_id;
    }
    const directUser = await client.query<{ id: string }>(`SELECT id FROM users WHERE id = $1 LIMIT 1`, [
      preferredUserId.trim(),
    ]);
    if (directUser.rows[0]?.id) {
      return directUser.rows[0].id;
    }
  }

  const companyMember = await client.query<{ user_id: string }>(
    `SELECT m.user_id
       FROM company_memberships cm
       JOIN memberships m ON m.id = cm.membership_id
      WHERE cm.company_id = $1
        AND m.user_id IS NOT NULL
      ORDER BY (cm.status = 'ACTIVE' AND m.status = 'ACTIVE') DESC, cm.created_at ASC
      LIMIT 1`,
    [companyId],
  );
  const actorUserId = companyMember.rows[0]?.user_id;
  if (!actorUserId) {
    throw new AppError(500, 'USER_NOT_FOUND', 'No valid company user found to attribute transaction.');
  }
  return actorUserId;
}

interface ParsedMfsWebhookInput {
  companyId: string;
  provider: MfsProvider;
  rawPayload: string;
  signatureVerified: boolean;
  externalTrxId: string;
  grossAmountPoisha: bigint;
  mdrFeeBps: number;
  mdrFeePoisha: bigint;
  netSettledPoisha: bigint;
  targetInvoiceId: string | null;
  valueDate: string;
  payload: ProcessMfsWebhookInput['payload'];
  audit?: ProcessMfsWebhookInput['audit'];
}

function parseMfsWebhookFields(
  provider: MfsProvider,
  input: ProcessMfsWebhookInput,
  rawPayload: string,
  signatureVerified: boolean,
): ParsedMfsWebhookInput {
  const externalTrxId = String(
    input.payload.externalTrxId ||
      input.payload.trxId ||
      input.payload.trxID ||
      input.payload.paymentRefId ||
      input.payload.transactionId ||
      '',
  ).trim();
  if (!externalTrxId) {
    throw new AppError(400, 'INVALID_EXTERNAL_TRX_ID', 'External transaction ID is required.');
  }

  let grossAmountPoisha: bigint;
  if (
    input.payload.grossAmountPoisha !== undefined &&
    input.payload.grossAmountPoisha !== null &&
    String(input.payload.grossAmountPoisha).trim() !== ''
  ) {
    const rawPoisha = input.payload.grossAmountPoisha;
    if (typeof rawPoisha === 'bigint') {
      grossAmountPoisha = rawPoisha;
    } else if (typeof rawPoisha === 'number') {
      if (!Number.isInteger(rawPoisha)) {
        throw new AppError(400, 'INVALID_AMOUNT', 'grossAmountPoisha must be an integer poisha amount.');
      }
      grossAmountPoisha = BigInt(rawPoisha);
    } else {
      const text = String(rawPoisha).trim();
      if (!/^-?\d+$/.test(text)) {
        throw new AppError(400, 'INVALID_AMOUNT', 'grossAmountPoisha must be an integer poisha amount.');
      }
      grossAmountPoisha = BigInt(text);
    }
  } else if (input.payload.amount !== undefined && input.payload.amount !== null) {
    const parsed = parseBdtToPoisha(String(input.payload.amount));
    if (parsed === null) throw new AppError(400, 'INVALID_AMOUNT', 'Invalid transaction amount.');
    grossAmountPoisha = parsed;
  } else {
    throw new AppError(400, 'INVALID_AMOUNT', 'Transaction amount is required.');
  }

  if (grossAmountPoisha <= 0n) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Transaction amount must be positive.');
  }

  const mdrFeeBpsRaw = input.payload.mdrFeeBps ?? input.payload.mdr_fee_bps;
  const mdrFeeBps = mdrFeeBpsRaw !== undefined && mdrFeeBpsRaw !== null ? Number(mdrFeeBpsRaw) : 150; // default 1.50%
  const { mdrFeePoisha, netSettledPoisha } = calculateMdrFeeSplit(grossAmountPoisha, mdrFeeBps);

  const targetInvoiceId = (input.payload.invoiceId ||
    input.payload.invoice_id ||
    input.payload.orderId ||
    input.payload.order_id ||
    null) as string | null;

  const valueDate =
    input.payload.valueDate && isValidIsoDate(input.payload.valueDate)
      ? input.payload.valueDate
      : new Date().toISOString().slice(0, 10);

  return {
    companyId: input.companyId,
    provider,
    rawPayload,
    signatureVerified,
    externalTrxId,
    grossAmountPoisha,
    mdrFeeBps,
    mdrFeePoisha,
    netSettledPoisha,
    targetInvoiceId,
    valueDate,
    payload: input.payload,
    audit: input.audit,
  };
}

export async function processMfsWebhook(
  pool: Pool,
  input: ProcessMfsWebhookInput,
): Promise<{
  event: MfsWebhookEventDto;
  replayed: boolean;
  journalId?: string | null;
  statementLineId?: string | null;
}> {
  const provider = input.provider.toUpperCase().trim() as MfsProvider;
  if (!['BKASH', 'NAGAD', 'SSLCOMMERZ', 'AAMARPAY'].includes(provider)) {
    throw new AppError(400, 'UNSUPPORTED_PROVIDER', `Provider ${input.provider} is not supported.`);
  }

  const rawPayload = typeof input.rawPayload === 'string' ? input.rawPayload : JSON.stringify(input.payload);
  const secret = getWebhookSecret(provider, input.secret, input.companyId);
  const signatureVerified = verifyWebhookSignature(rawPayload, input.signature, secret);
  if (!signatureVerified) {
    throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Webhook signature verification failed');
  }

  const parsed = parseMfsWebhookFields(provider, input, rawPayload, signatureVerified);
  const companyRow = await pool.query<{ organisation_id: string }>(
    `SELECT organisation_id FROM companies WHERE id = $1 LIMIT 1`,
    [parsed.companyId],
  );
  const organisationId = companyRow.rows[0]?.organisation_id;
  if (!organisationId) {
    throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found.');
  }
  return withTenantContext(pool, { companyId: parsed.companyId, organisationId }, (client) =>
    processMfsWebhookWithinTransaction(client, parsed),
  );
}

async function processMfsWebhookWithinTransaction(
  client: PoolClient,
  input: ParsedMfsWebhookInput,
): Promise<{
  event: MfsWebhookEventDto;
  replayed: boolean;
  journalId?: string | null;
  statementLineId?: string | null;
}> {
  const {
    provider,
    rawPayload,
    signatureVerified,
    externalTrxId,
    grossAmountPoisha,
    mdrFeeBps,
    mdrFeePoisha,
    netSettledPoisha,
    targetInvoiceId,
    valueDate,
  } = input;

  // Advisory lock for idempotency on (companyId, provider, externalTrxId)
  await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
    `mfs-webhook:${input.companyId}:${provider}:${externalTrxId}`,
  ]);

  // Enforce idempotency on (company_id, provider, external_trx_id)
  const existing = await client.query<MfsWebhookEventRow>(
    `SELECT e.*,
            sd.document_no AS invoice_number,
            COALESCE(p.name_en, srp.name_en, pp.name_en) AS customer_name,
            pp.name_en AS pending_party_name,
            psd.document_no AS pending_invoice_number
       FROM mfs_webhook_events e
       LEFT JOIN sales_documents sd ON sd.company_id = e.company_id AND sd.id = e.invoice_id
       LEFT JOIN parties p ON p.company_id = sd.company_id AND p.id = sd.party_id
       LEFT JOIN sales_receipts sr ON sr.company_id = e.company_id AND sr.id = e.sales_receipt_id
       LEFT JOIN parties srp ON srp.company_id = sr.company_id AND srp.id = sr.party_id
       LEFT JOIN parties pp ON pp.company_id = e.company_id AND pp.id = e.pending_party_id
       LEFT JOIN sales_documents psd ON psd.company_id = e.company_id AND psd.id = e.pending_invoice_id
      WHERE e.company_id = $1 AND e.provider = $2 AND e.external_trx_id = $3
      LIMIT 1`,
    [input.companyId, provider, externalTrxId],
  );

  if (existing.rows[0]) {
    return {
      event: mapMfsWebhookEvent(existing.rows[0]),
      replayed: true,
      journalId: existing.rows[0].journal_id,
    };
  }

  // 1. Resolve invoice if provided and lock target sales_documents row FOR UPDATE
  let invoiceRow: {
    id: string;
    company_id: string;
    branch_id: string | null;
    doc_type: string;
    party_id: string;
    party_code: string;
    party_name: string;
    status: string;
    gross_poisha: string;
    document_no: string | null;
    created_by: string;
    posted_by: string | null;
  } | null = null;

  if (targetInvoiceId) {
    const invRes = await client.query<{
      id: string;
      company_id: string;
      branch_id: string | null;
      doc_type: string;
      doc_date: Date;
      party_id: string | null;
      party_code: string | null;
      party_name: string | null;
      party_status: string | null;
      status: string;
      gross_poisha: string;
      document_no: string | null;
      created_by: string;
      posted_by: string | null;
    }>(
      `SELECT sd.id, sd.company_id, sd.branch_id, sd.doc_type, sd.doc_date, sd.party_id, sd.status, sd.gross_poisha::text,
                sd.document_no, sd.created_by, sd.posted_by,
                p.code AS party_code, p.name_en AS party_name, p.status AS party_status
           FROM sales_documents sd
           LEFT JOIN parties p ON p.company_id = sd.company_id AND p.id = sd.party_id
          WHERE sd.company_id = $1 AND sd.id = $2
            FOR UPDATE OF sd`,
      [input.companyId, targetInvoiceId],
    );

    if (!invRes.rows[0]) {
      throw new AppError(404, 'SALES_DOCUMENT_NOT_FOUND', `Invoice ${targetInvoiceId} not found.`);
    }
    const foundInvoice = invRes.rows[0];
    if (foundInvoice.doc_type !== 'SALES_INVOICE') {
      throw new AppError(
        409,
        'SALES_DOCUMENT_INVALID_TYPE',
        `Only SALES_INVOICE documents can be settled via MFS/PGW. Found ${foundInvoice.doc_type}.`,
      );
    }
    if (!foundInvoice.party_id || !foundInvoice.party_code || !foundInvoice.party_name) {
      throw new AppError(
        409,
        'SALES_DOCUMENT_PARTY_REQUIRED',
        'Invoice must be linked to a valid customer party before settlement.',
      );
    }
    if (foundInvoice.party_status && foundInvoice.party_status !== 'ACTIVE') {
      throw new AppError(409, 'PARTY_INACTIVE', `Customer party ${foundInvoice.party_code} is not active.`);
    }
    if (foundInvoice.status !== 'POSTED') {
      throw new AppError(
        409,
        'SALES_DOCUMENT_NOT_POSTED',
        `Only posted invoices can be settled. Current status is ${foundInvoice.status}.`,
      );
    }
    const invDocIso = formatDatabaseDate(foundInvoice.doc_date);
    if (valueDate < invDocIso) {
      throw new AppError(
        400,
        'SALES_ALLOCATION_DATE_BEFORE_INVOICE',
        `MFS settlement value date (${valueDate}) cannot precede invoice date (${invDocIso}).`,
      );
    }

    invoiceRow = {
      ...foundInvoice,
      party_id: foundInvoice.party_id,
      party_code: foundInvoice.party_code,
      party_name: foundInvoice.party_name,
    };

    // Check open AR amount (sales_documents is already locked FOR UPDATE OF sd above; sales_ar_open_items is a LEFT JOIN view)
    const openRes = await client.query<{ outstanding_poisha: string }>(
      `SELECT outstanding_poisha::text AS outstanding_poisha
           FROM sales_ar_open_items
          WHERE company_id = $1 AND document_id = $2`,
      [input.companyId, targetInvoiceId],
    );
    const openPoisha = openRes.rows[0] ? BigInt(openRes.rows[0].outstanding_poisha) : BigInt(invoiceRow.gross_poisha);
    if (grossAmountPoisha > openPoisha) {
      throw new AppError(
        409,
        'SALES_RECEIPT_ALLOCATION_EXCEEDS_OPEN',
        `The settlement amount of ${formatPoishaAsBdt(grossAmountPoisha)} BDT exceeds the open invoice balance of ${formatPoishaAsBdt(openPoisha)} BDT.`,
        { openBdt: formatPoishaAsBdt(openPoisha) },
      );
    }
  }

  // Resolve system user ID strictly within company_id
  const actorUserId = await resolveSystemActor(
    client,
    input.companyId,
    input.audit?.actorUserId || invoiceRow?.posted_by || invoiceRow?.created_by,
  );

  // Resolve accounts: 1112/1113/1111 (MFS/PGW Wallet), 5510 (MDR Fee Charges), 1120 (Accounts Receivable)
  const { mfsWalletAccount, mdrFeeAccount, arAccount } = await resolveMfsAccounts(client, input.companyId, provider);
  const suspenseAccount = invoiceRow ? null : await resolveMfsSuspenseAccount(client, input.companyId);

  // Resolve bank account id for statement lines
  const bankAccountId = await resolveBankAccountId(client, input.companyId, provider, mfsWalletAccount.id);

  // Ensure statement line import is allowed for this period and reconciliation status
  await assertStatementImportAllowed(client, input.companyId, bankAccountId, valueDate);

  // 2. Post balanced 3-line GL journal:
  // Linked invoice: DR Wallet (net) / DR MDR Fee (fee) / CR 1120 AR (gross) with customer party
  // Unlinked receipt: DR Wallet (net) / DR MDR Fee (fee) / CR 2195 MFS Suspense (gross) with no party
  const journalLines: Array<{
    accountId: string;
    debit: string;
    credit: string;
    partyReference?: string | null;
    partyName?: string | null;
    memo?: string | null;
  }> = [
    {
      accountId: mfsWalletAccount.id,
      debit: formatPoishaAsBdt(netSettledPoisha),
      credit: '0',
      partyReference: null,
      partyName: null,
      memo: `${provider} merchant settlement (${externalTrxId})`,
    },
  ];

  if (mdrFeePoisha > 0n) {
    journalLines.push({
      accountId: mdrFeeAccount.id,
      debit: formatPoishaAsBdt(mdrFeePoisha),
      credit: '0',
      partyReference: null,
      partyName: null,
      memo: `${provider} MDR charge (${mdrFeeBps} bps)`,
    });
  }

  if (invoiceRow) {
    journalLines.push({
      accountId: arAccount.id,
      debit: '0',
      credit: formatPoishaAsBdt(grossAmountPoisha),
      partyReference: invoiceRow.party_code,
      partyName: invoiceRow.party_name,
      memo: `AR cleared via ${provider} ${externalTrxId}`,
    });
  } else {
    journalLines.push({
      accountId: suspenseAccount!.id,
      debit: '0',
      credit: formatPoishaAsBdt(grossAmountPoisha),
      partyReference: null,
      partyName: null,
      memo: `Unidentified MFS receipt held in suspense (${provider} ${externalTrxId})`,
    });
  }

  const eventId = crypto.randomUUID();
  const period = await resolvePeriodForNumbering(client, input.companyId, valueDate);

  const orgRes = await client.query<{ organisation_id: string }>(
    `SELECT organisation_id FROM companies WHERE id = $1`,
    [input.companyId],
  );
  const organisationId = input.audit?.organisationId || orgRes.rows[0]?.organisation_id || '';

  const journal = await postSystemJournalWithinTransaction(client, {
    organisationId,
    actorUserId,
    sessionId: (input.audit?.sessionId ?? null) as unknown as string,
    ip: input.audit?.ip ?? '127.0.0.1',
    userAgent: input.audit?.userAgent ?? null,
    requestId: input.audit?.requestId ?? `req-mfs-${crypto.randomUUID()}`,
    companyId: input.companyId,
    branchId: invoiceRow?.branch_id ?? null,
    date: valueDate,
    narration: invoiceRow
      ? `MFS Webhook collection: ${provider} ${externalTrxId} — ${invoiceRow.party_name}`
      : `MFS Webhook suspense receipt: ${provider} ${externalTrxId}`,
    sourceModule: 'BANK_MFS',
    operation: invoiceRow ? 'MFS_WEBHOOK_SETTLEMENT' : 'MFS_WEBHOOK_SUSPENSE',
    sourceDocId: eventId,
    sourceDocRef: externalTrxId,
    idempotencyKey: `MFS-WEBHOOK-JOURNAL:${input.companyId}:${provider}:${externalTrxId}`,
    lines: journalLines,
  });

  const suspenseJournalLine = suspenseAccount
    ? (journal.lines.find((line) => line.accountId === suspenseAccount.id) ?? null)
    : null;
  if (!invoiceRow && !suspenseJournalLine) {
    throw new AppError(
      500,
      'MFS_SUSPENSE_LINE_MISSING',
      'The MFS suspense credit journal line could not be located after posting.',
    );
  }

  // If an invoice is attached, also record a sales_receipts & sales_receipt_allocations entry
  let salesReceiptId: string | null = null;
  if (invoiceRow) {
    const receiptNumber = await allocateSalesNumber(
      client,
      input.companyId,
      period.fiscal_year_id,
      period.fiscal_start,
      'RECEIPT',
    );
    const receiptId = crypto.randomUUID();
    salesReceiptId = receiptId;
    await client.query(
      `INSERT INTO sales_receipts (
           id, company_id, branch_id, status, receipt_number, receipt_date,
           party_id, bank_account_id, amount_poisha, write_off_poisha,
           reference, narration_en, journal_id, idempotency_key, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        receiptId,
        input.companyId,
        invoiceRow.branch_id,
        'POSTED',
        receiptNumber,
        valueDate,
        invoiceRow.party_id,
        bankAccountId,
        grossAmountPoisha.toString(),
        0,
        externalTrxId,
        `MFS Webhook ${provider} collection for invoice ${invoiceRow.document_no ?? targetInvoiceId}`,
        journal.id,
        `MFS-RECEIPT:${input.companyId}:${provider}:${externalTrxId}`,
        actorUserId,
      ],
    );

    await client.query(
      `INSERT INTO sales_receipt_allocations (
           company_id, receipt_id, document_id, allocation_date, amount_poisha, write_off_poisha, created_by
         ) VALUES ($1,$2,$3,$4,$5,0,$6)`,
      [input.companyId, receiptId, targetInvoiceId, valueDate, grossAmountPoisha.toString(), actorUserId],
    );
    await publishEvent(client, input.companyId, 'payment.received', receiptId);
  }

  // 3. Auto-create matched bank_statement_lines record with serialized line_no per bank account
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
    `bank-statement-lines:${input.companyId}:${bankAccountId}`,
  ]);
  const lineNoRes = await client.query<{ next_line: string }>(
    `SELECT COALESCE(MAX(line_no), 0) + 1 AS next_line
         FROM bank_statement_lines
        WHERE company_id = $1 AND bank_account_id = $2`,
    [input.companyId, bankAccountId],
  );
  const lineNo = Number(lineNoRes.rows[0]?.next_line || 1);

  const statementLineRes = await client.query<{ id: string }>(
    `INSERT INTO bank_statement_lines (
         company_id, statement_id, bank_account_id, line_no, value_date, description, reference,
         debit_poisha, credit_poisha, balance_poisha, status, fingerprint, match_score, match_reason, matched_journal_id
       ) VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, 0, NULL, 'MATCHED', $8, 100, $9, $10)
       RETURNING id`,
    [
      input.companyId,
      bankAccountId,
      lineNo,
      valueDate,
      `${provider} collection: ${externalTrxId}`,
      externalTrxId,
      netSettledPoisha.toString(),
      `mfs:${provider.toLowerCase()}:${externalTrxId}`,
      'MFS Webhook Auto-Settlement',
      journal.id,
    ],
  );
  const statementLineId = statementLineRes.rows[0]!.id;

  // Record in bank_statement_line_matches
  const bankJournalLine = journal.lines.find((l) => l.accountId === mfsWalletAccount.id);
  if (bankJournalLine) {
    await client.query(
      `INSERT INTO bank_statement_line_matches (
           company_id, bank_account_id, statement_line_id, journal_id, journal_line_id,
           amount_poisha, match_type, match_score, reason, status, matched_by
         ) VALUES ($1,$2,$3,$4,$5,$6,'EXACT',100,$7,'ACTIVE',$8)`,
      [
        input.companyId,
        bankAccountId,
        statementLineId,
        journal.id,
        bankJournalLine.id,
        netSettledPoisha.toString(),
        'MFS Webhook Auto-Settlement',
        actorUserId,
      ],
    );
  }

  // 4. Record event in mfs_webhook_events
  const settlementStatus: MfsSettlementStatus = invoiceRow ? 'ALLOCATED' : 'SUSPENSE_OPEN';
  const eventRes = await client.query<MfsWebhookEventRow>(
    `INSERT INTO mfs_webhook_events (
         id, company_id, provider, external_trx_id, invoice_id,
         gross_amount_poisha, mdr_fee_bps, mdr_fee_poisha, net_settled_poisha,
         signature_verified, journal_id, settlement_status,
         suspense_account_id, suspense_journal_line_id, bank_account_id, sales_receipt_id,
         raw_payload, processed_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, now())
       RETURNING *`,
    [
      eventId,
      input.companyId,
      provider,
      externalTrxId,
      invoiceRow ? invoiceRow.id : null,
      grossAmountPoisha.toString(),
      mdrFeeBps,
      mdrFeePoisha.toString(),
      netSettledPoisha.toString(),
      signatureVerified,
      journal.id,
      settlementStatus,
      suspenseAccount?.id ?? null,
      suspenseJournalLine?.id ?? null,
      bankAccountId,
      salesReceiptId,
      rawPayload,
    ],
  );

  return {
    event: mapMfsWebhookEvent({
      ...eventRes.rows[0]!,
      invoice_number: invoiceRow?.document_no ?? null,
      customer_name: invoiceRow?.party_name ?? null,
    }),
    replayed: false,
    journalId: journal.id,
    statementLineId,
  };
}

function stripTransactionSignature(trx: PgwBatchTransactionInput): Omit<PgwBatchTransactionInput, 'signature'> {
  const { signature: _ignored, ...rest } = trx;
  return rest;
}

function verifyPgwBatchSignatures(
  provider: MfsProvider,
  input: PgwBatchSettlementInput,
  secret: string,
): { perItemPayloads: string[] } {
  const batchSig = input.signature?.trim();
  const perItemPayloads = input.transactions.map((trx) =>
    JSON.stringify({
      provider,
      batchReference: input.batchReference,
      ...stripTransactionSignature(trx),
    }),
  );

  if (batchSig) {
    const batchCandidates = [
      ...(typeof input.rawPayload === 'string' ? [input.rawPayload] : []),
      JSON.stringify({
        provider,
        batchReference: input.batchReference,
        settlementDate: input.settlementDate,
        transactions: input.transactions,
      }),
      JSON.stringify({
        provider: input.provider,
        batchReference: input.batchReference,
        settlementDate: input.settlementDate,
        transactions: input.transactions,
      }),
      JSON.stringify({
        provider,
        batchReference: input.batchReference,
        settlementDate: input.settlementDate,
        transactions: input.transactions.map(stripTransactionSignature),
      }),
    ];
    let batchVerified = batchCandidates.some((candidate) => verifyWebhookSignature(candidate, batchSig, secret));
    if (!batchVerified && input.transactions.length === 1) {
      batchVerified = verifyWebhookSignature(perItemPayloads[0]!, batchSig, secret);
    }
    if (!batchVerified) {
      throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE', 'PGW batch signature verification failed.');
    }

    for (let index = 0; index < input.transactions.length; index += 1) {
      const trxSig = input.transactions[index]!.signature?.trim();
      if (trxSig) {
        const trxBody = JSON.stringify(stripTransactionSignature(input.transactions[index]!));
        if (
          !verifyWebhookSignature(perItemPayloads[index]!, trxSig, secret) &&
          !verifyWebhookSignature(trxBody, trxSig, secret)
        ) {
          throw new AppError(
            401,
            'INVALID_WEBHOOK_SIGNATURE',
            `PGW transaction #${index + 1} (${input.transactions[index]!.externalTrxId}) signature verification failed.`,
          );
        }
      }
    }
    return { perItemPayloads };
  }

  for (let index = 0; index < input.transactions.length; index += 1) {
    const trx = input.transactions[index]!;
    const trxSig = trx.signature?.trim();
    if (!trxSig) {
      throw new AppError(
        401,
        'INVALID_WEBHOOK_SIGNATURE',
        'Signed PGW batch or per-transaction HMAC-SHA256 signature is required.',
      );
    }
    const trxBody = JSON.stringify(stripTransactionSignature(trx));
    if (
      !verifyWebhookSignature(perItemPayloads[index]!, trxSig, secret) &&
      !verifyWebhookSignature(trxBody, trxSig, secret)
    ) {
      throw new AppError(
        401,
        'INVALID_WEBHOOK_SIGNATURE',
        `PGW transaction #${index + 1} (${trx.externalTrxId}) signature verification failed.`,
      );
    }
  }

  return { perItemPayloads };
}

/**
 * SSLCommerz & AamarPay Batch Settlement Reconciliation
 */
export async function reconcilePgwBatch(
  pool: Pool,
  input: PgwBatchSettlementInput,
): Promise<PgwBatchReconciliationResult> {
  const provider = input.provider.toUpperCase().trim() as MfsProvider;
  if (!['SSLCOMMERZ', 'AAMARPAY'].includes(provider)) {
    throw new AppError(400, 'UNSUPPORTED_PROVIDER', `Provider ${input.provider} is not a supported PGW.`);
  }

  if (!Array.isArray(input.transactions) || input.transactions.length === 0) {
    throw new AppError(400, 'BATCH_TRANSACTIONS_EMPTY', 'Batch must contain at least one transaction.');
  }

  const secret = getWebhookSecret(provider, input.secret, input.companyId);
  const { perItemPayloads } = verifyPgwBatchSignatures(provider, input, secret);

  const parsedItems = input.transactions.map((trx, index) =>
    parseMfsWebhookFields(
      provider,
      {
        companyId: input.companyId,
        provider,
        rawPayload: perItemPayloads[index]!,
        payload: {
          externalTrxId: trx.externalTrxId,
          invoiceId: trx.invoiceId,
          grossAmountPoisha: trx.grossAmountPoisha,
          amount: trx.amount,
          mdrFeeBps: trx.mdrFeeBps ?? 250,
          valueDate: trx.valueDate || input.settlementDate,
        },
        audit: input.audit,
      },
      perItemPayloads[index]!,
      true,
    ),
  );

  const runBatch = async (client: PoolClient): Promise<PgwBatchReconciliationResult> => {
    const events: MfsWebhookEventDto[] = [];
    let reconciledCount = 0;
    let replayedCount = 0;
    let totalGross = 0n;
    let totalMdr = 0n;
    let totalNet = 0n;

    for (let index = 0; index < parsedItems.length; index += 1) {
      const item = parsedItems[index]!;
      try {
        const result = await processMfsWebhookWithinTransaction(client, item);
        events.push(result.event);
        if (result.replayed) {
          replayedCount += 1;
        } else {
          reconciledCount += 1;
        }
        totalGross += BigInt(result.event.grossAmountPoisha);
        totalMdr += BigInt(result.event.mdrFeePoisha);
        totalNet += BigInt(result.event.netSettledPoisha);
      } catch (err) {
        if (err instanceof AppError) {
          const baseDetails =
            err.details && typeof err.details === 'object' && !Array.isArray(err.details)
              ? (err.details as Record<string, unknown>)
              : {};
          throw new AppError(
            err.statusCode,
            err.code,
            `${err.message} (Batch ${input.batchReference}, item ${index + 1}: ${item.externalTrxId}; batch rolled back)`,
            {
              ...baseDetails,
              batchReference: input.batchReference,
              failedTransactionIndex: index,
              externalTrxId: item.externalTrxId,
            },
          );
        }
        throw err;
      }
    }

    return {
      batchReference: input.batchReference,
      provider,
      settlementDate: input.settlementDate,
      verificationStatus: 'VERIFIED',
      totalTransactions: input.transactions.length,
      reconciledCount,
      replayedCount,
      totalGrossPoisha: totalGross.toString(),
      totalGrossBdt: formatPoishaAsBdt(totalGross),
      totalMdrFeePoisha: totalMdr.toString(),
      totalMdrFeeBdt: formatPoishaAsBdt(totalMdr),
      totalNetSettledPoisha: totalNet.toString(),
      totalNetSettledBdt: formatPoishaAsBdt(totalNet),
      events,
    };
  };

  if (getActiveTenantContext()?.companyId === input.companyId) {
    return withTransaction(pool, runBatch);
  }
  const companyRow = await pool.query<{ organisation_id: string }>(
    `SELECT organisation_id FROM companies WHERE id = $1 LIMIT 1`,
    [input.companyId],
  );
  const organisationId = companyRow.rows[0]?.organisation_id;
  if (!organisationId) {
    throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found.');
  }
  return withTenantContext(pool, { companyId: input.companyId, organisationId }, runBatch);
}

export async function listMfsWebhookEvents(
  pool: Pool,
  companyId: string,
  options: {
    provider?: string;
    settlementStatus?: MfsSettlementStatus;
    from?: string;
    to?: string;
    limit?: number;
    offset?: number;
  } = {},
): Promise<{ events: MfsWebhookEventDto[]; total: number }> {
  const values: unknown[] = [companyId];
  const conditions = ['e.company_id = $1'];

  if (options.provider && options.provider !== 'ALL') {
    values.push(options.provider.toUpperCase());
    conditions.push(`e.provider = $${values.length}`);
  }

  if (options.settlementStatus) {
    values.push(options.settlementStatus);
    conditions.push(`e.settlement_status = $${values.length}`);
  }

  if (options.from && isValidIsoDate(options.from)) {
    values.push(options.from);
    conditions.push(`e.processed_at >= $${values.length}::date`);
  }

  if (options.to && isValidIsoDate(options.to)) {
    values.push(options.to);
    conditions.push(`e.processed_at <= ($${values.length}::date + interval '1 day')`);
  }

  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const offset = Math.max(options.offset ?? 0, 0);

  const countQuery = `SELECT count(*)::text AS total FROM mfs_webhook_events e WHERE ${conditions.join(' AND ')}`;
  const countRes = await pool.query<{ total: string }>(countQuery, values);
  const total = Number(countRes.rows[0]?.total ?? 0);

  values.push(limit, offset);
  const dataQuery = `
    SELECT e.*,
           sd.document_no AS invoice_number,
           COALESCE(p.name_en, srp.name_en, pp.name_en) AS customer_name,
           pp.name_en AS pending_party_name,
           psd.document_no AS pending_invoice_number
      FROM mfs_webhook_events e
      LEFT JOIN sales_documents sd ON sd.company_id = e.company_id AND sd.id = e.invoice_id
      LEFT JOIN parties p ON p.company_id = sd.company_id AND p.id = sd.party_id
      LEFT JOIN sales_receipts sr ON sr.company_id = e.company_id AND sr.id = e.sales_receipt_id
      LEFT JOIN parties srp ON srp.company_id = sr.company_id AND srp.id = sr.party_id
      LEFT JOIN parties pp ON pp.company_id = e.company_id AND pp.id = e.pending_party_id
      LEFT JOIN sales_documents psd ON psd.company_id = e.company_id AND psd.id = e.pending_invoice_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY e.processed_at DESC
     LIMIT $${values.length - 1} OFFSET $${values.length}
  `;

  const dataRes = await pool.query<MfsWebhookEventRow>(dataQuery, values);

  return {
    events: dataRes.rows.map(mapMfsWebhookEvent),
    total,
  };
}

async function loadMfsWebhookEvent(
  database: Pick<Pool | PoolClient, 'query'>,
  companyId: string,
  eventId: string,
): Promise<MfsWebhookEventDto> {
  const result = await database.query<MfsWebhookEventRow>(
    `SELECT e.*,
            sd.document_no AS invoice_number,
            COALESCE(p.name_en, srp.name_en, pp.name_en) AS customer_name,
            pp.name_en AS pending_party_name,
            psd.document_no AS pending_invoice_number
       FROM mfs_webhook_events e
       LEFT JOIN sales_documents sd ON sd.company_id = e.company_id AND sd.id = e.invoice_id
       LEFT JOIN parties p ON p.company_id = sd.company_id AND p.id = sd.party_id
       LEFT JOIN sales_receipts sr ON sr.company_id = e.company_id AND sr.id = e.sales_receipt_id
       LEFT JOIN parties srp ON srp.company_id = sr.company_id AND srp.id = sr.party_id
       LEFT JOIN parties pp ON pp.company_id = e.company_id AND pp.id = e.pending_party_id
       LEFT JOIN sales_documents psd ON psd.company_id = e.company_id AND psd.id = e.pending_invoice_id
      WHERE e.company_id = $1 AND e.id = $2
      LIMIT 1`,
    [companyId, eventId],
  );
  const row = result.rows[0];
  if (!row) {
    throw new AppError(404, 'MFS_WEBHOOK_EVENT_NOT_FOUND', 'MFS webhook event not found.');
  }
  return mapMfsWebhookEvent(row);
}

export async function requestMfsSuspenseAllocation(
  pool: Pool,
  input: RequestMfsSuspenseAllocationInput,
): Promise<{ event: MfsWebhookEventDto; resolutionId: string }> {
  const reason = input.reason.trim();
  const evidenceReference = input.evidenceReference.trim();
  if (reason.length < 3 || reason.length > 500) {
    throw new AppError(
      400,
      'MFS_ALLOCATION_REASON_REQUIRED',
      'An allocation reason between 3 and 500 characters is required.',
    );
  }
  if (evidenceReference.length < 3 || evidenceReference.length > 500) {
    throw new AppError(
      400,
      'MFS_ALLOCATION_EVIDENCE_REQUIRED',
      'An evidence reference between 3 and 500 characters is required.',
    );
  }

  const trimmedInvoiceId = input.invoiceId?.trim() || null;
  const hasExplicitAllocationsArray = Array.isArray(input.allocations);
  const hasNonEmptyAllocations = hasExplicitAllocationsArray && input.allocations!.length > 0;
  if (trimmedInvoiceId && hasNonEmptyAllocations) {
    throw new AppError(400, 'MFS_ALLOCATION_INPUT_AMBIGUOUS', 'Specify either invoiceId or allocations, not both.');
  }
  if (!trimmedInvoiceId && !hasExplicitAllocationsArray) {
    throw new AppError(
      400,
      'MFS_ALLOCATION_TARGET_REQUIRED',
      'Specify invoiceId or allocations (pass [] to allocate as an unapplied customer receipt).',
    );
  }

  return withTransaction(pool, async (client) => {
    const eventRes = await client.query<{
      id: string;
      company_id: string;
      provider: string;
      external_trx_id: string;
      invoice_id: string | null;
      gross_amount_poisha: string;
      journal_id: string | null;
      settlement_status: string;
      suspense_account_id: string | null;
      suspense_journal_line_id: string | null;
      bank_account_id: string | null;
    }>(
      `SELECT id, company_id, provider, external_trx_id, invoice_id,
              gross_amount_poisha::text AS gross_amount_poisha, journal_id,
              settlement_status, suspense_account_id, suspense_journal_line_id, bank_account_id
         FROM mfs_webhook_events
        WHERE company_id = $1 AND id = $2
        FOR UPDATE`,
      [input.companyId, input.eventId],
    );
    const event = eventRes.rows[0];
    if (!event) {
      throw new AppError(404, 'MFS_WEBHOOK_EVENT_NOT_FOUND', 'MFS webhook event not found.');
    }
    if (event.settlement_status === 'ALLOCATED' || event.settlement_status === 'ALLOCATED_FROM_SUSPENSE') {
      throw new AppError(409, 'MFS_WEBHOOK_ALREADY_ALLOCATED', 'This MFS webhook receipt has already been allocated.');
    }
    if (event.settlement_status === 'ALLOCATION_PENDING_REVIEW') {
      throw new AppError(
        409,
        'MFS_ALLOCATION_ALREADY_PENDING',
        'An MFS suspense allocation request is already pending checker review for this receipt.',
      );
    }
    if (event.settlement_status === 'LEGACY_UNLINKED') {
      throw new AppError(
        409,
        'MFS_WEBHOOK_LEGACY_UNLINKED',
        'Pre-0033 unlinked legacy MFS events were already posted to AR and cannot use suspense allocation.',
      );
    }
    if (
      event.settlement_status !== 'SUSPENSE_OPEN' ||
      !event.journal_id ||
      !event.suspense_account_id ||
      !event.suspense_journal_line_id ||
      !event.bank_account_id
    ) {
      throw new AppError(409, 'MFS_WEBHOOK_INVALID_STATE', 'This MFS webhook event is not an open suspense receipt.');
    }

    const sourceLineRes = await client.query<{
      id: string;
      journal_id: string;
      account_id: string;
      credit_poisha: string;
      posting_date: Date;
      period_id: string;
      journal_status: string;
      reversal_of_journal_id: string | null;
    }>(
      `SELECT jl.id, jl.journal_id, jl.account_id, jl.credit_poisha::text AS credit_poisha,
              j.posting_date, j.period_id, j.status AS journal_status, j.reversal_of_journal_id
         FROM journal_lines jl
         JOIN journals j ON j.company_id = jl.company_id AND j.id = jl.journal_id
        WHERE jl.company_id = $1 AND jl.id = $2
        FOR UPDATE OF jl, j`,
      [input.companyId, event.suspense_journal_line_id],
    );
    const sourceLine = sourceLineRes.rows[0];
    const grossPoisha = BigInt(event.gross_amount_poisha);
    if (
      !sourceLine ||
      sourceLine.journal_id !== event.journal_id ||
      sourceLine.account_id !== event.suspense_account_id ||
      sourceLine.journal_status !== 'POSTED' ||
      sourceLine.reversal_of_journal_id !== null ||
      BigInt(sourceLine.credit_poisha) !== grossPoisha
    ) {
      throw new AppError(
        409,
        'MFS_SUSPENSE_SOURCE_INVALID',
        'The source MFS suspense journal line is no longer open for allocation.',
      );
    }

    const sourcePostingIso = formatDatabaseDate(sourceLine.posting_date);
    let allocationDate: string;
    let targetPeriodId: string;
    if (input.allocationDate && input.allocationDate.trim() !== '') {
      const requestedDate = input.allocationDate.trim();
      if (!isValidIsoDate(requestedDate)) {
        throw new AppError(400, 'INVALID_DATE', 'Use a real allocation date in YYYY-MM-DD format.');
      }
      if (requestedDate < sourcePostingIso) {
        throw new AppError(
          400,
          'MFS_ALLOCATION_DATE_BEFORE_RECEIPT',
          `Allocation date (${requestedDate}) cannot precede the MFS receipt posting date (${sourcePostingIso}).`,
        );
      }
      const period = await resolvePeriodForNumbering(client, input.companyId, requestedDate);
      allocationDate = requestedDate;
      targetPeriodId = period.period_id;
    } else {
      const sourcePeriodRes = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM periods WHERE company_id = $1 AND id = $2`,
        [input.companyId, sourceLine.period_id],
      );
      if (sourcePeriodRes.rows[0]?.status === 'OPEN') {
        allocationDate = sourcePostingIso;
        targetPeriodId = sourceLine.period_id;
      } else {
        const nextOpenRes = await client.query<{ id: string; start_date: Date }>(
          `SELECT id, start_date
             FROM periods
            WHERE company_id = $1
              AND status = 'OPEN'
              AND start_date >= $2::date
            ORDER BY start_date ASC
            LIMIT 1`,
          [input.companyId, sourcePostingIso],
        );
        if (!nextOpenRes.rows[0]) {
          // Delegate to standard period error ('PERIOD_NOT_OPEN')
          await resolvePeriodForNumbering(client, input.companyId, sourcePostingIso);
          throw new AppError(409, 'PERIOD_NOT_OPEN', 'No open accounting period is available for allocation.');
        }
        allocationDate = formatDatabaseDate(nextOpenRes.rows[0].start_date);
        targetPeriodId = nextOpenRes.rows[0].id;
      }
    }

    const partyRes = await client.query<{
      id: string;
      code: string;
      name_en: string;
      status: string;
      type: string;
    }>(`SELECT id, code, name_en, status, type FROM parties WHERE company_id = $1 AND id = $2`, [
      input.companyId,
      input.partyId,
    ]);
    const party = partyRes.rows[0];
    if (!party) {
      throw new AppError(404, 'SALES_PARTY_NOT_FOUND', 'Customer not found.');
    }
    if (party.status !== 'ACTIVE') {
      throw new AppError(409, 'SALES_PARTY_INACTIVE', 'The customer is inactive.');
    }
    if (party.type !== 'CUSTOMER' && party.type !== 'BOTH') {
      throw new AppError(400, 'SALES_PARTY_INVALID', 'The selected party is not a customer.');
    }

    const normalizedAllocations: Array<{ documentId: string; amountPoisha: bigint }> = [];
    if (trimmedInvoiceId) {
      normalizedAllocations.push({ documentId: trimmedInvoiceId, amountPoisha: grossPoisha });
    } else {
      const seenDocIds = new Set<string>();
      for (const entry of input.allocations ?? []) {
        const amountPoisha = parseBdtToPoisha(entry.amount);
        if (amountPoisha === null || amountPoisha <= 0n) {
          throw new AppError(
            400,
            'SALES_AMOUNT_INVALID',
            'Each allocation amount must be a positive BDT amount with up to 2 decimals.',
          );
        }
        if (seenDocIds.has(entry.documentId)) {
          throw new AppError(
            400,
            'SALES_RECEIPT_DUPLICATE_INVOICE',
            `Duplicate invoice ${entry.documentId} in MFS allocation request.`,
          );
        }
        seenDocIds.add(entry.documentId);
        normalizedAllocations.push({ documentId: entry.documentId, amountPoisha });
      }
    }

    const totalAllocated = normalizedAllocations.reduce((sum, entry) => sum + entry.amountPoisha, 0n);
    if (totalAllocated > grossPoisha) {
      throw new AppError(
        409,
        'SALES_RECEIPT_OVER_ALLOCATED',
        `Total allocated amount (${formatPoishaAsBdt(totalAllocated)} BDT) exceeds the MFS receipt gross amount (${formatPoishaAsBdt(grossPoisha)} BDT).`,
      );
    }

    if (normalizedAllocations.length > 0) {
      const docIds = normalizedAllocations.map((entry) => entry.documentId).sort();
      const invRes = await client.query<{
        id: string;
        doc_type: string;
        status: string;
        party_id: string;
        doc_date: Date;
      }>(
        `SELECT id, doc_type, status, party_id, doc_date
           FROM sales_documents
          WHERE company_id = $1 AND id = ANY($2::uuid[])
          ORDER BY id ASC
          FOR UPDATE`,
        [input.companyId, docIds],
      );
      const invById = new Map(invRes.rows.map((row) => [row.id, row]));
      const openRes = await client.query<{ document_id: string; outstanding_poisha: string }>(
        `SELECT document_id, outstanding_poisha::text AS outstanding_poisha
           FROM sales_ar_open_items
          WHERE company_id = $1 AND document_id = ANY($2::uuid[])`,
        [input.companyId, docIds],
      );
      const openById = new Map(openRes.rows.map((row) => [row.document_id, BigInt(row.outstanding_poisha)]));

      for (const entry of normalizedAllocations) {
        const inv = invById.get(entry.documentId);
        if (!inv) {
          throw new AppError(404, 'SALES_DOCUMENT_NOT_FOUND', `Invoice ${entry.documentId} not found.`);
        }
        if (inv.doc_type !== 'SALES_INVOICE' || inv.status !== 'POSTED') {
          throw new AppError(
            409,
            'SALES_RECEIPT_INVOICE_INVALID',
            'MFS suspense receipts can only be allocated to posted sales invoices.',
          );
        }
        if (inv.party_id !== party.id) {
          throw new AppError(
            400,
            'SALES_RECEIPT_PARTY_MISMATCH',
            'Every allocated invoice must belong to the selected customer.',
          );
        }
        const invDocDate = formatDatabaseDate(inv.doc_date);
        if (allocationDate < invDocDate) {
          throw new AppError(
            400,
            'MFS_ALLOCATION_DATE_BEFORE_INVOICE',
            `Allocation date (${allocationDate}) cannot precede invoice date (${invDocDate}).`,
          );
        }
        const openPoisha = openById.get(entry.documentId) ?? 0n;
        if (entry.amountPoisha > openPoisha) {
          throw new AppError(
            409,
            'SALES_RECEIPT_ALLOCATION_EXCEEDS_OPEN',
            `Allocation (${formatPoishaAsBdt(entry.amountPoisha)} BDT) exceeds the open balance (${formatPoishaAsBdt(openPoisha)} BDT) on invoice ${entry.documentId}.`,
            { documentId: entry.documentId, openPoisha: openPoisha.toString() },
          );
        }
      }
    }

    const { arAccount } = await resolveMfsAccounts(client, input.companyId, event.provider);
    let resolutionId: string;
    try {
      const insertedRes = await client.query<{ id: string }>(
        `INSERT INTO suspense_resolutions (
           company_id, period_id, source_journal_id, source_line_id, suspense_account_id,
           amount_poisha, target_account_id, reason, attachment_reference, requested_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         RETURNING id`,
        [
          input.companyId,
          targetPeriodId,
          event.journal_id,
          event.suspense_journal_line_id,
          event.suspense_account_id,
          grossPoisha.toString(),
          arAccount.id,
          reason,
          evidenceReference,
          input.actorUserId,
        ],
      );
      resolutionId = insertedRes.rows[0]!.id;
    } catch (error) {
      if ((error as { code?: string })?.code === '23505') {
        throw new AppError(
          409,
          'MFS_ALLOCATION_ALREADY_PENDING',
          'A suspense resolution request already exists for this MFS webhook receipt.',
        );
      }
      throw error;
    }

    const pendingInvoiceId = normalizedAllocations.length === 1 ? normalizedAllocations[0]!.documentId : null;
    const pendingAllocationsJson = JSON.stringify(
      normalizedAllocations.map((entry) => ({
        documentId: entry.documentId,
        amountPoisha: entry.amountPoisha.toString(),
      })),
    );

    await client.query(
      `UPDATE mfs_webhook_events
          SET settlement_status = 'ALLOCATION_PENDING_REVIEW',
              suspense_resolution_id = $3,
              pending_party_id = $4,
              pending_invoice_id = $5,
              pending_allocations_json = $6::jsonb,
              pending_allocation_date = $7::date,
              allocation_requested_by = $8,
              allocation_requested_at = now(),
              allocation_reason = $9,
              allocation_evidence_reference = $10,
              allocation_reviewed_by = NULL,
              allocation_reviewed_at = NULL,
              allocation_review_note = NULL
        WHERE company_id = $1 AND id = $2`,
      [
        input.companyId,
        event.id,
        resolutionId,
        party.id,
        pendingInvoiceId,
        pendingAllocationsJson,
        allocationDate,
        input.actorUserId,
        reason,
        evidenceReference,
      ],
    );

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'banking.mfs_suspense_allocation_requested',
      entityType: 'mfs_webhook_event',
      entityId: event.id,
      before: { settlementStatus: 'SUSPENSE_OPEN' },
      after: {
        settlementStatus: 'ALLOCATION_PENDING_REVIEW',
        suspenseResolutionId: resolutionId,
        partyId: party.id,
        allocationDate,
        allocations: normalizedAllocations.map((entry) => ({
          documentId: entry.documentId,
          amountPoisha: entry.amountPoisha.toString(),
        })),
        evidenceReference,
      },
      reason,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    const updatedEvent = await loadMfsWebhookEvent(client, input.companyId, event.id);
    return { event: updatedEvent, resolutionId };
  });
}

export async function decideMfsSuspenseAllocation(
  pool: Pool,
  input: DecideMfsSuspenseAllocationInput,
): Promise<{
  event: MfsWebhookEventDto;
  resolutionId: string;
  receiptId: string | null;
  clearingJournalId: string | null;
}> {
  const note = input.note.trim();
  if (note.length < 3 || note.length > 500) {
    throw new AppError(
      400,
      'MFS_ALLOCATION_REVIEW_NOTE_REQUIRED',
      'A review decision note between 3 and 500 characters is required.',
    );
  }

  return withTransaction(pool, async (client) => {
    const eventRes = await client.query<{
      id: string;
      company_id: string;
      provider: string;
      external_trx_id: string;
      gross_amount_poisha: string;
      journal_id: string | null;
      settlement_status: string;
      suspense_account_id: string | null;
      suspense_journal_line_id: string | null;
      bank_account_id: string | null;
      suspense_resolution_id: string | null;
      pending_party_id: string | null;
      pending_invoice_id: string | null;
      pending_allocations_json: unknown;
      pending_allocation_date: Date | null;
      allocation_requested_by: string | null;
      allocation_reason: string | null;
      allocation_evidence_reference: string | null;
    }>(
      `SELECT id, company_id, provider, external_trx_id,
              gross_amount_poisha::text AS gross_amount_poisha, journal_id,
              settlement_status, suspense_account_id, suspense_journal_line_id,
              bank_account_id, suspense_resolution_id, pending_party_id,
              pending_invoice_id, pending_allocations_json, pending_allocation_date,
              allocation_requested_by, allocation_reason, allocation_evidence_reference
         FROM mfs_webhook_events
        WHERE company_id = $1 AND id = $2
        FOR UPDATE`,
      [input.companyId, input.eventId],
    );
    const event = eventRes.rows[0];
    if (!event) {
      throw new AppError(404, 'MFS_WEBHOOK_EVENT_NOT_FOUND', 'MFS webhook event not found.');
    }
    if (event.settlement_status === 'ALLOCATED' || event.settlement_status === 'ALLOCATED_FROM_SUSPENSE') {
      throw new AppError(409, 'MFS_WEBHOOK_ALREADY_ALLOCATED', 'This MFS webhook receipt has already been allocated.');
    }
    if (
      event.settlement_status !== 'ALLOCATION_PENDING_REVIEW' ||
      !event.suspense_resolution_id ||
      !event.pending_party_id ||
      !event.pending_allocation_date ||
      !event.allocation_requested_by
    ) {
      throw new AppError(
        409,
        'MFS_ALLOCATION_NOT_PENDING',
        'This MFS webhook receipt does not have an open allocation request awaiting review.',
      );
    }

    const srRes = await client.query<{
      id: string;
      status: string;
      requested_by: string;
      source_journal_id: string;
      source_line_id: string;
      suspense_account_id: string;
      amount_poisha: string;
    }>(
      `SELECT id, status, requested_by, source_journal_id, source_line_id, suspense_account_id,
              amount_poisha::text AS amount_poisha
         FROM suspense_resolutions
        WHERE company_id = $1 AND id = $2
        FOR UPDATE`,
      [input.companyId, event.suspense_resolution_id],
    );
    const sr = srRes.rows[0];
    if (!sr || sr.status !== 'PENDING') {
      throw new AppError(
        409,
        'MFS_ALLOCATION_NOT_PENDING',
        `The linked suspense resolution is ${sr?.status ?? 'missing'} and cannot be decided.`,
      );
    }

    if (event.allocation_requested_by === input.actorUserId || sr.requested_by === input.actorUserId) {
      throw new AppError(
        403,
        'MFS_ALLOCATION_SELF_APPROVAL',
        'The maker who requested this MFS allocation cannot approve or reject it.',
      );
    }

    if (input.decision === 'REJECT') {
      await client.query(
        `UPDATE suspense_resolutions
            SET status = 'REJECTED',
                decided_by = $3,
                decided_at = now(),
                decision_reason = $4
          WHERE company_id = $1 AND id = $2`,
        [input.companyId, sr.id, input.actorUserId, note],
      );

      await client.query(
        `UPDATE mfs_webhook_events
            SET settlement_status = 'SUSPENSE_OPEN',
                suspense_resolution_id = NULL,
                pending_party_id = NULL,
                pending_invoice_id = NULL,
                pending_allocations_json = NULL,
                pending_allocation_date = NULL,
                allocation_reviewed_by = $3,
                allocation_reviewed_at = now(),
                allocation_review_note = $4
          WHERE company_id = $1 AND id = $2`,
        [input.companyId, event.id, input.actorUserId, note],
      );

      await writeAuditEvent(client, {
        organisationId: input.organisationId,
        companyId: input.companyId,
        actorUserId: input.actorUserId,
        sessionId: input.sessionId,
        action: 'banking.mfs_suspense_allocation_rejected',
        entityType: 'mfs_webhook_event',
        entityId: event.id,
        before: { settlementStatus: 'ALLOCATION_PENDING_REVIEW', suspenseResolutionId: sr.id },
        after: { settlementStatus: 'SUSPENSE_OPEN', suspenseResolutionId: null },
        reason: note,
        ip: input.ip,
        userAgent: input.userAgent,
        requestId: input.requestId,
      });

      return {
        event: await loadMfsWebhookEvent(client, input.companyId, event.id),
        resolutionId: sr.id,
        receiptId: null,
        clearingJournalId: null,
      };
    }

    // APPROVE path
    const grossPoisha = BigInt(event.gross_amount_poisha);
    const sourceLineRes = await client.query<{
      id: string;
      journal_id: string;
      account_id: string;
      credit_poisha: string;
      posting_date: Date;
      journal_status: string;
      reversal_of_journal_id: string | null;
    }>(
      `SELECT jl.id, jl.journal_id, jl.account_id, jl.credit_poisha::text AS credit_poisha,
              j.posting_date, j.status AS journal_status, j.reversal_of_journal_id
         FROM journal_lines jl
         JOIN journals j ON j.company_id = jl.company_id AND j.id = jl.journal_id
        WHERE jl.company_id = $1 AND jl.id = $2
        FOR UPDATE OF jl, j`,
      [input.companyId, sr.source_line_id],
    );
    const sourceLine = sourceLineRes.rows[0];
    if (
      !sourceLine ||
      sourceLine.journal_id !== sr.source_journal_id ||
      sourceLine.account_id !== sr.suspense_account_id ||
      sourceLine.journal_status !== 'POSTED' ||
      sourceLine.reversal_of_journal_id !== null ||
      BigInt(sourceLine.credit_poisha) !== grossPoisha
    ) {
      throw new AppError(
        409,
        'MFS_SUSPENSE_SOURCE_INVALID',
        'The source MFS suspense journal is no longer open for allocation.',
      );
    }

    const partyRes = await client.query<{ id: string; code: string; name_en: string; status: string; type: string }>(
      `SELECT id, code, name_en, status, type FROM parties WHERE company_id = $1 AND id = $2`,
      [input.companyId, event.pending_party_id],
    );
    const party = partyRes.rows[0];
    if (!party || party.status !== 'ACTIVE' || (party.type !== 'CUSTOMER' && party.type !== 'BOTH')) {
      throw new AppError(409, 'SALES_PARTY_INACTIVE', 'The target customer is missing or inactive.');
    }

    const { mfsWalletAccount, arAccount } = await resolveMfsAccounts(client, input.companyId, event.provider);
    const bankAccountId =
      event.bank_account_id ??
      (await resolveBankAccountId(client, input.companyId, event.provider, mfsWalletAccount.id));
    const bankCheck = await client.query<{ id: string; status: string }>(
      `SELECT id, status FROM bank_accounts WHERE company_id = $1 AND id = $2`,
      [input.companyId, bankAccountId],
    );
    if (!bankCheck.rows[0] || bankCheck.rows[0].status !== 'ACTIVE') {
      throw new AppError(409, 'BANK_ACCOUNT_INACTIVE', 'The settlement bank/MFS account is inactive.');
    }

    const allocationDate = formatDatabaseDate(event.pending_allocation_date);
    const sourcePostingIso = formatDatabaseDate(sourceLine.posting_date);
    if (allocationDate < sourcePostingIso) {
      throw new AppError(
        400,
        'MFS_ALLOCATION_DATE_BEFORE_RECEIPT',
        `Allocation date (${allocationDate}) cannot precede the MFS receipt posting date (${sourcePostingIso}).`,
      );
    }
    const targetPeriod = await resolvePeriodForNumbering(client, input.companyId, allocationDate);

    const parsedAllocations = parsePendingAllocations(event.pending_allocations_json).map((entry) => ({
      documentId: entry.documentId,
      amountPoisha: BigInt(entry.amountPoisha),
    }));
    const totalAllocated = parsedAllocations.reduce((sum, entry) => sum + entry.amountPoisha, 0n);
    if (totalAllocated > grossPoisha) {
      throw new AppError(
        409,
        'SALES_RECEIPT_OVER_ALLOCATED',
        'Requested allocations exceed the MFS receipt gross amount.',
      );
    }

    let branchId: string | null = null;
    if (parsedAllocations.length > 0) {
      const docIds = parsedAllocations.map((entry) => entry.documentId).sort();
      const invRes = await client.query<{
        id: string;
        branch_id: string | null;
        doc_type: string;
        status: string;
        party_id: string;
        doc_date: Date;
      }>(
        `SELECT id, branch_id, doc_type, status, party_id, doc_date
           FROM sales_documents
          WHERE company_id = $1 AND id = ANY($2::uuid[])
          ORDER BY id ASC
          FOR UPDATE`,
        [input.companyId, docIds],
      );
      const invById = new Map(invRes.rows.map((row) => [row.id, row]));
      const openRes = await client.query<{ document_id: string; outstanding_poisha: string }>(
        `SELECT document_id, outstanding_poisha::text AS outstanding_poisha
           FROM sales_ar_open_items
          WHERE company_id = $1 AND document_id = ANY($2::uuid[])`,
        [input.companyId, docIds],
      );
      const openById = new Map(openRes.rows.map((row) => [row.document_id, BigInt(row.outstanding_poisha)]));

      const distinctBranches = new Set<string>();
      for (const entry of parsedAllocations) {
        const inv = invById.get(entry.documentId);
        if (!inv || inv.doc_type !== 'SALES_INVOICE' || inv.status !== 'POSTED' || inv.party_id !== party.id) {
          throw new AppError(
            409,
            'SALES_RECEIPT_INVOICE_INVALID',
            'Target sales invoice is no longer open or valid for this customer.',
          );
        }
        const invDocDate = formatDatabaseDate(inv.doc_date);
        if (allocationDate < invDocDate) {
          throw new AppError(
            400,
            'MFS_ALLOCATION_DATE_BEFORE_INVOICE',
            `Allocation date (${allocationDate}) cannot precede invoice date (${invDocDate}).`,
          );
        }
        const openPoisha = openById.get(entry.documentId) ?? 0n;
        if (entry.amountPoisha > openPoisha) {
          throw new AppError(
            409,
            'SALES_RECEIPT_ALLOCATION_EXCEEDS_OPEN',
            `Allocation (${formatPoishaAsBdt(entry.amountPoisha)} BDT) exceeds the remaining open balance (${formatPoishaAsBdt(openPoisha)} BDT).`,
            { documentId: entry.documentId, openPoisha: openPoisha.toString() },
          );
        }
        if (inv.branch_id) distinctBranches.add(inv.branch_id);
      }
      if (distinctBranches.size === 1) {
        branchId = [...distinctBranches][0]!;
      }
    }

    const clearingJournal = await postSystemJournalWithinTransaction(client, {
      organisationId: input.organisationId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      companyId: input.companyId,
      branchId,
      date: allocationDate,
      narration: `MFS suspense allocation (${event.provider} ${event.external_trx_id}) — ${party.name_en}`,
      sourceModule: 'SUSPENSE',
      operation: 'MFS_SUSPENSE_ALLOCATION',
      sourceDocId: event.id,
      sourceDocRef: event.external_trx_id,
      idempotencyKey: `MFS-SUSPENSE-ALLOCATION:${input.companyId}:${event.id}`,
      lines: [
        {
          accountId: sr.suspense_account_id,
          debit: formatPoishaAsBdt(grossPoisha),
          credit: '0',
          partyReference: null,
          partyName: null,
          memo: `MFS suspense cleared (${event.provider} ${event.external_trx_id})`,
        },
        {
          accountId: arAccount.id,
          debit: '0',
          credit: formatPoishaAsBdt(grossPoisha),
          partyReference: party.code,
          partyName: party.name_en,
          memo: `AR cleared from MFS suspense (${event.external_trx_id})`,
        },
      ],
    });

    const receiptNumber = await allocateSalesNumber(
      client,
      input.companyId,
      targetPeriod.fiscal_year_id,
      targetPeriod.fiscal_start,
      'RECEIPT',
    );
    const receiptId = crypto.randomUUID();
    await client.query(
      `INSERT INTO sales_receipts (
         id, company_id, branch_id, status, receipt_number, receipt_date,
         party_id, bank_account_id, amount_poisha, write_off_poisha,
         reference, narration_en, attachment_reference, journal_id, idempotency_key, created_by
       ) VALUES ($1,$2,$3,'POSTED',$4,$5::date,$6,$7,$8,0,$9,$10,$11,$12,$13,$14)`,
      [
        receiptId,
        input.companyId,
        branchId,
        receiptNumber,
        allocationDate,
        party.id,
        bankAccountId,
        grossPoisha.toString(),
        event.external_trx_id.slice(0, 200),
        `MFS suspense allocation ${event.provider} (${event.external_trx_id}) — ${event.allocation_reason ?? ''}`.slice(
          0,
          500,
        ),
        event.allocation_evidence_reference,
        clearingJournal.id,
        `MFS-SUSPENSE-RECEIPT:${input.companyId}:${event.id}`,
        input.actorUserId,
      ],
    );

    for (const entry of parsedAllocations) {
      await client.query(
        `INSERT INTO sales_receipt_allocations (
           company_id, receipt_id, document_id, allocation_date, amount_poisha, write_off_poisha, created_by
         ) VALUES ($1,$2,$3,$4::date,$5,0,$6)`,
        [
          input.companyId,
          receiptId,
          entry.documentId,
          allocationDate,
          entry.amountPoisha.toString(),
          input.actorUserId,
        ],
      );
    }

    await client.query(
      `UPDATE suspense_resolutions
          SET status = 'POSTED',
              period_id = $6,
              decided_by = $3,
              decided_at = now(),
              decision_reason = $4,
              journal_id = $5
        WHERE company_id = $1 AND id = $2`,
      [input.companyId, sr.id, input.actorUserId, note, clearingJournal.id, targetPeriod.period_id],
    );

    await publishEvent(client, input.companyId, 'payment.received', receiptId);
    const linkedInvoiceId = parsedAllocations.length === 1 ? parsedAllocations[0]!.documentId : null;
    await client.query(
      `UPDATE mfs_webhook_events
          SET settlement_status = 'ALLOCATED_FROM_SUSPENSE',
              invoice_id = $3,
              sales_receipt_id = $4,
              clearing_journal_id = $5,
              allocation_reviewed_by = $6,
              allocation_reviewed_at = now(),
              allocation_review_note = $7
        WHERE company_id = $1 AND id = $2`,
      [input.companyId, event.id, linkedInvoiceId, receiptId, clearingJournal.id, input.actorUserId, note],
    );

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'banking.mfs_suspense_allocation_approved',
      entityType: 'mfs_webhook_event',
      entityId: event.id,
      before: { settlementStatus: 'ALLOCATION_PENDING_REVIEW', suspenseResolutionId: sr.id },
      after: {
        settlementStatus: 'ALLOCATED_FROM_SUSPENSE',
        suspenseResolutionId: sr.id,
        salesReceiptId: receiptId,
        receiptNumber,
        clearingJournalId: clearingJournal.id,
        allocationDate,
      },
      reason: note,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    return {
      event: await loadMfsWebhookEvent(client, input.companyId, event.id),
      resolutionId: sr.id,
      receiptId,
      clearingJournalId: clearingJournal.id,
    };
  });
}
