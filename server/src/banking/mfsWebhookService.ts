import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { withTransaction } from '../db/transaction.ts';
import { AppError } from '../errors.ts';
import { formatPoishaAsBdt, parseBdtToPoisha } from '../company/money.ts';
import { isValidIsoDate } from '../company/dates.ts';
import { allocateSalesNumber, resolvePeriodForNumbering } from '../sales/salesService.ts';
import { postSystemJournalWithinTransaction } from '../ledger/ledgerService.ts';
import { assertStatementImportAllowed } from './common.ts';

export type MfsProvider = 'BKASH' | 'NAGAD' | 'SSLCOMMERZ' | 'AAMARPAY';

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
  rawPayload: string;
  processedAt: string;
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

function mapMfsWebhookEvent(row: {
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
  raw_payload: string;
  processed_at: Date | string;
}): MfsWebhookEventDto {
  const gross = BigInt(row.gross_amount_poisha);
  const mdr = BigInt(row.mdr_fee_poisha);
  const net = BigInt(row.net_settled_poisha);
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
  return withTransaction(pool, (client) => processMfsWebhookWithinTransaction(client, parsed));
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
  const existing = await client.query<{
    id: string;
    company_id: string;
    provider: string;
    external_trx_id: string;
    invoice_id: string | null;
    gross_amount_poisha: string;
    mdr_fee_bps: number;
    mdr_fee_poisha: string;
    net_settled_poisha: string;
    signature_verified: boolean;
    journal_id: string | null;
    raw_payload: string;
    processed_at: Date;
  }>(
    `SELECT * FROM mfs_webhook_events
        WHERE company_id = $1 AND provider = $2 AND external_trx_id = $3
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
      `SELECT sd.id, sd.company_id, sd.branch_id, sd.doc_type, sd.party_id, sd.status, sd.gross_poisha::text,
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

  // Resolve bank account id for statement lines
  const bankAccountId = await resolveBankAccountId(client, input.companyId, provider, mfsWalletAccount.id);

  // Ensure statement line import is allowed for this period and reconciliation status
  await assertStatementImportAllowed(client, input.companyId, bankAccountId, valueDate);

  // Resolve party linkage for AR control line even when no targetInvoiceId is supplied
  let partyCode: string | null = invoiceRow?.party_code ?? null;
  let partyName: string | null = invoiceRow?.party_name ?? null;
  if (!partyCode || !partyName) {
    const payloadPartyId =
      typeof input.payload.partyId === 'string'
        ? input.payload.partyId.trim()
        : typeof input.payload.party_id === 'string'
          ? input.payload.party_id.trim()
          : null;
    if (payloadPartyId) {
      const partyRes = await client.query<{ code: string; name_en: string; status: string }>(
        `SELECT code, name_en, status FROM parties WHERE company_id = $1 AND id = $2 LIMIT 1`,
        [input.companyId, payloadPartyId],
      );
      const p = partyRes.rows[0];
      if (!p || p.status !== 'ACTIVE') {
        throw new AppError(409, 'SALES_DOCUMENT_PARTY_REQUIRED', 'A valid active customer party is required.');
      }
      partyCode = p.code;
      partyName = p.name_en;
    } else {
      const defaultCustomer = await client.query<{ code: string; name_en: string }>(
        `SELECT code, name_en FROM parties
            WHERE company_id = $1 AND status = 'ACTIVE' AND type IN ('CUSTOMER', 'BOTH')
            ORDER BY created_at ASC LIMIT 1`,
        [input.companyId],
      );
      if (defaultCustomer.rows[0]) {
        partyCode = defaultCustomer.rows[0].code;
        partyName = defaultCustomer.rows[0].name_en;
      }
    }
  }

  // 2. Post balanced 3-line GL journal:
  // DR 1112/1113/1111 MFS/PGW Wallet: netSettledPoisha
  // DR 5510 Bank & MFS Charges: mdrFeePoisha
  // CR 1120 Trade Accounts Receivable: grossAmountPoisha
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
      memo: `${provider} merchant settlement (${externalTrxId})`,
    },
  ];

  if (mdrFeePoisha > 0n) {
    journalLines.push({
      accountId: mdrFeeAccount.id,
      debit: formatPoishaAsBdt(mdrFeePoisha),
      credit: '0',
      memo: `${provider} MDR charge (${mdrFeeBps} bps)`,
    });
  }

  journalLines.push({
    accountId: arAccount.id,
    debit: '0',
    credit: formatPoishaAsBdt(grossAmountPoisha),
    partyReference: partyCode,
    partyName: partyName,
    memo: `AR cleared via ${provider} ${externalTrxId}`,
  });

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
    narration: `MFS Webhook collection: ${provider} ${externalTrxId}${invoiceRow?.party_name ? ` — ${invoiceRow.party_name}` : ''}`,
    sourceModule: 'BANK_MFS',
    sourceDocId: eventId,
    sourceDocRef: externalTrxId,
    idempotencyKey: `MFS-WEBHOOK-JOURNAL:${input.companyId}:${provider}:${externalTrxId}`,
    lines: journalLines,
  });

  // If an invoice is attached, also record a sales_receipts & sales_receipt_allocations entry
  if (invoiceRow) {
    const receiptNumber = await allocateSalesNumber(
      client,
      input.companyId,
      period.fiscal_year_id,
      period.fiscal_start,
      'RECEIPT',
    );
    const receiptId = crypto.randomUUID();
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
           company_id, receipt_id, document_id, amount_poisha, write_off_poisha, created_by
         ) VALUES ($1,$2,$3,$4,0,$5)`,
      [input.companyId, receiptId, targetInvoiceId, grossAmountPoisha.toString(), actorUserId],
    );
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
  const eventRes = await client.query<{
    id: string;
    company_id: string;
    provider: string;
    external_trx_id: string;
    invoice_id: string | null;
    gross_amount_poisha: string;
    mdr_fee_bps: number;
    mdr_fee_poisha: string;
    net_settled_poisha: string;
    signature_verified: boolean;
    journal_id: string | null;
    raw_payload: string;
    processed_at: Date;
  }>(
    `INSERT INTO mfs_webhook_events (
         id, company_id, provider, external_trx_id, invoice_id,
         gross_amount_poisha, mdr_fee_bps, mdr_fee_poisha, net_settled_poisha,
         signature_verified, journal_id, raw_payload, processed_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now())
       RETURNING *`,
    [
      eventId,
      input.companyId,
      provider,
      externalTrxId,
      targetInvoiceId,
      grossAmountPoisha.toString(),
      mdrFeeBps,
      mdrFeePoisha.toString(),
      netSettledPoisha.toString(),
      signatureVerified,
      journal.id,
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

  return withTransaction(pool, async (client) => {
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
  });
}

export async function listMfsWebhookEvents(
  pool: Pool,
  companyId: string,
  options: {
    provider?: string;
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
           p.name_en AS customer_name
      FROM mfs_webhook_events e
      LEFT JOIN sales_documents sd ON sd.company_id = e.company_id AND sd.id = e.invoice_id
      LEFT JOIN parties p ON p.company_id = sd.company_id AND p.id = sd.party_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY e.processed_at DESC
     LIMIT $${values.length - 1} OFFSET $${values.length}
  `;

  const dataRes = await pool.query<{
    id: string;
    company_id: string;
    provider: string;
    external_trx_id: string;
    invoice_id: string | null;
    invoice_number: string | null;
    customer_name: string | null;
    gross_amount_poisha: string;
    mdr_fee_bps: number;
    mdr_fee_poisha: string;
    net_settled_poisha: string;
    signature_verified: boolean;
    journal_id: string | null;
    raw_payload: string;
    processed_at: Date;
  }>(dataQuery, values);

  return {
    events: dataRes.rows.map(mapMfsWebhookEvent),
    total,
  };
}
