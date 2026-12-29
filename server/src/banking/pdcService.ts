import { publishEvent } from '../platform/webhookService.ts';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { AppError } from '../errors.ts';
import { writeAuditEvent } from '../auth/audit.ts';
import { withTransaction } from '../db/transaction.ts';
import { formatDatabaseDate, isValidIsoDate } from '../company/dates.ts';
import { formatPoishaAsBdt, parseBdtToPoisha } from '../company/money.ts';
import { postSystemJournalWithinTransaction, reverseJournalWithinTransaction } from '../ledger/ledgerService.ts';
import { allocateSalesNumber } from '../sales/salesService.ts';
import { allocatePurchaseNumber } from '../purchases/purchaseService.ts';
import { loadBankAccount, loadPeriodForDate, type BankingAuditContext, type Queryable } from './common.ts';

export type PdcDirection = 'INBOUND' | 'OUTBOUND';
export type PdcStatus = 'IN_HAND' | 'ISSUED_PENDING' | 'DEPOSITED_IN_CLEARING' | 'CLEARED' | 'BOUNCED' | 'CANCELLED';

export interface PdcChequeDto {
  id: string;
  companyId: string;
  direction: PdcDirection;
  chequeNumber: string;
  chequeDate: string;
  issueOrReceiptDate: string;
  bankAccountId: string;
  bankAccountName: string;
  clearingAccountId: string;
  clearingAccountCode: string;
  clearingAccountName: string;
  partyId: string;
  partyName: string;
  amountPoisha: string;
  amountBdt: string;
  drawerBankName: string;
  drawerBranchName: string | null;
  routingNumber: string | null;
  bacpsBatchNo: string | null;
  status: PdcStatus;
  targetDocumentId: string | null;
  settlementReceiptId: string | null;
  settlementPaymentId: string | null;
  initialJournalId: string;
  clearingJournalId: string | null;
  bounceReversalJournalId: string | null;
  bouncedAt: string | null;
  bounceReason: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

interface PdcChequeRow {
  id: string;
  company_id: string;
  direction: PdcDirection;
  cheque_number: string;
  cheque_date: Date;
  issue_or_receipt_date: Date;
  bank_account_id: string;
  bank_account_name: string;
  clearing_account_id: string;
  clearing_account_code: string;
  clearing_account_name: string;
  party_id: string;
  party_name: string;
  amount_poisha: string;
  drawer_bank_name: string;
  drawer_branch_name: string | null;
  routing_number: string | null;
  bacps_batch_no: string | null;
  status: PdcStatus;
  target_document_id: string | null;
  settlement_receipt_id: string | null;
  settlement_payment_id: string | null;
  initial_journal_id: string;
  clearing_journal_id: string | null;
  bounce_reversal_journal_id: string | null;
  bounced_at: Date | null;
  bounce_reason: string | null;
  created_by: string;
  created_at: Date;
  updated_at: Date;
}

const PDC_SELECT = `
  SELECT c.id, c.company_id, c.direction, c.cheque_number, c.cheque_date, c.issue_or_receipt_date,
         c.bank_account_id, b.name AS bank_account_name,
         c.clearing_account_id, ca.code AS clearing_account_code, ca.name_en AS clearing_account_name,
         c.party_id, p.name_en AS party_name,
         c.amount_poisha::text AS amount_poisha,
         c.drawer_bank_name, c.drawer_branch_name, c.routing_number, c.bacps_batch_no,
         c.status, c.target_document_id, c.settlement_receipt_id, c.settlement_payment_id,
         c.initial_journal_id, c.clearing_journal_id, c.bounce_reversal_journal_id,
         c.bounced_at, c.bounce_reason, c.created_by, c.created_at, c.updated_at
    FROM cheque_instruments c
    JOIN bank_accounts b ON b.company_id = c.company_id AND b.id = c.bank_account_id
    JOIN accounts ca ON ca.company_id = c.company_id AND ca.id = c.clearing_account_id
    JOIN parties p ON p.company_id = c.company_id AND p.id = c.party_id
`;

function mapPdcRow(row: PdcChequeRow): PdcChequeDto {
  return {
    id: row.id,
    companyId: row.company_id,
    direction: row.direction,
    chequeNumber: row.cheque_number,
    chequeDate: formatDatabaseDate(row.cheque_date),
    issueOrReceiptDate: formatDatabaseDate(row.issue_or_receipt_date),
    bankAccountId: row.bank_account_id,
    bankAccountName: row.bank_account_name,
    clearingAccountId: row.clearing_account_id,
    clearingAccountCode: row.clearing_account_code,
    clearingAccountName: row.clearing_account_name,
    partyId: row.party_id,
    partyName: row.party_name,
    amountPoisha: row.amount_poisha,
    amountBdt: formatPoishaAsBdt(row.amount_poisha),
    drawerBankName: row.drawer_bank_name,
    drawerBranchName: row.drawer_branch_name,
    routingNumber: row.routing_number,
    bacpsBatchNo: row.bacps_batch_no,
    status: row.status,
    targetDocumentId: row.target_document_id ?? null,
    settlementReceiptId: row.settlement_receipt_id ?? null,
    settlementPaymentId: row.settlement_payment_id ?? null,
    initialJournalId: row.initial_journal_id,
    clearingJournalId: row.clearing_journal_id,
    bounceReversalJournalId: row.bounce_reversal_journal_id,
    bouncedAt: row.bounced_at ? formatDatabaseDate(row.bounced_at) : null,
    bounceReason: row.bounce_reason,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function resolvePartyControlAccountId(
  client: Queryable,
  companyId: string,
  direction: PdcDirection,
): Promise<string> {
  const targetSubledger = direction === 'INBOUND' ? 'AR' : 'AP';
  const preferredCode = direction === 'INBOUND' ? '1120' : '2110';
  const expectedAccountType = direction === 'INBOUND' ? 'ASSET' : 'LIABILITY';

  const bySubledger = await client.query<{ id: string }>(
    `SELECT id FROM accounts
      WHERE company_id = $1
        AND is_active = true
        AND control_subledger = $2
        AND account_type = $4
        AND ($2 <> 'AR' OR code <> '1210')
      ORDER BY CASE WHEN code = $3 THEN 0 ELSE 1 END, code ASC
      LIMIT 1`,
    [companyId, targetSubledger, preferredCode, expectedAccountType],
  );
  if (bySubledger.rows[0]?.id) {
    return bySubledger.rows[0].id;
  }

  // Canonical fallback: 1120 Trade AR (NEVER 1210 Fixed Assets PPE) or 2110 Trade AP
  const candidateCodes = direction === 'INBOUND' ? ['1120'] : ['2110'];
  const byCode = await client.query<{ id: string }>(
    `SELECT id FROM accounts
      WHERE company_id = $1
        AND is_active = true
        AND code = ANY($2::text[])
        AND account_type = $3
        AND control_subledger IN ($4, 'NONE')
      ORDER BY array_position($2::text[], code) ASC
      LIMIT 1`,
    [companyId, candidateCodes, expectedAccountType, targetSubledger],
  );
  if (byCode.rows[0]?.id) {
    return byCode.rows[0].id;
  }

  throw new AppError(
    409,
    'CONTROL_ACCOUNT_MISSING',
    `Control account (${targetSubledger}, canonical ${preferredCode}) not found.`,
  );
}

const DISALLOWED_PDC_CLEARING_SUBLEDGERS = new Set([
  'AR',
  'AP',
  'FIXED_ASSETS',
  'INVENTORY',
  'VAT_CURRENT_ACCOUNT',
  'VDS_PAYABLE',
  'TDS_PAYABLE',
]);
const DISALLOWED_PDC_CLEARING_CODES = new Set(['1120', '1210', '2110']);

export async function resolvePdcClearingAccountId(
  client: Queryable,
  companyId: string,
  clearingAccountId?: string | null,
): Promise<string> {
  if (clearingAccountId) {
    const clearingAcc = await client.query<{
      id: string;
      code: string;
      is_active: boolean;
      control_subledger: string;
    }>(`SELECT id, code, is_active, control_subledger FROM accounts WHERE company_id = $1 AND id = $2`, [
      companyId,
      clearingAccountId,
    ]);
    const acc = clearingAcc.rows[0];
    if (
      !acc ||
      !acc.is_active ||
      DISALLOWED_PDC_CLEARING_CODES.has(acc.code) ||
      DISALLOWED_PDC_CLEARING_SUBLEDGERS.has(acc.control_subledger)
    ) {
      throw new AppError(
        400,
        'INVALID_CLEARING_ACCOUNT',
        'Select an active Cheques-in-Hand / PDC clearing GL account (never AR 1120, AP 2110, or PPE 1210).',
      );
    }
    return acc.id;
  }

  const dedicatedClearing = await client.query<{ id: string }>(
    `SELECT id FROM accounts
      WHERE company_id = $1
        AND is_active = true
        AND account_type = 'ASSET'
        AND control_subledger = 'NONE'
        AND code NOT IN ('1120', '1210')
        AND (
          code IN ('1115', '1186')
          OR name_en ILIKE '%Cheque%'
          OR name_en ILIKE '%Undeposited%'
          OR name_en ILIKE '%Clearing%'
        )
      ORDER BY CASE code WHEN '1115' THEN 0 WHEN '1186' THEN 1 ELSE 2 END, code ASC
      LIMIT 1`,
    [companyId],
  );
  if (dedicatedClearing.rows[0]?.id) {
    return dedicatedClearing.rows[0].id;
  }

  const parentRes = await client.query<{ id: string }>(
    `SELECT id FROM accounts WHERE company_id = $1 AND code = '1000' LIMIT 1`,
    [companyId],
  );
  const parentId = parentRes.rows[0]?.id ?? null;
  const inserted = await client.query<{ id: string }>(
    `INSERT INTO accounts (
       company_id, code, name_en, name_bn, account_type, sub_category, ifrs_category,
       parent_id, control_subledger, currency, tax_mapping_json, is_active
     ) VALUES ($1, '1115', 'Cheques in Hand & PDC Clearing', 'চেক ইন হ্যান্ড ও পিডিসি ক্লিয়ারিং', 'ASSET', 'CURRENT_ASSET', 'NA_BALANCE_SHEET', $2, 'NONE', 'BDT', '{}'::jsonb, true)
     ON CONFLICT (company_id, code) DO NOTHING
     RETURNING id`,
    [companyId, parentId],
  );
  if (inserted.rows[0]?.id) {
    return inserted.rows[0].id;
  }

  const reselect = await client.query<{ id: string }>(
    `SELECT id FROM accounts
      WHERE company_id = $1
        AND code = '1115'
        AND is_active = true
        AND account_type = 'ASSET'
        AND control_subledger = 'NONE'
      LIMIT 1`,
    [companyId],
  );
  if (reselect.rows[0]?.id) {
    return reselect.rows[0].id;
  }

  throw new AppError(
    409,
    'CLEARING_ACCOUNT_MISSING',
    'Configure an active Cheques-in-Hand / PDC Clearing asset account (1115) before registering a PDC.',
  );
}

async function validateAndLockTargetDocument(
  client: Queryable,
  companyId: string,
  direction: PdcDirection,
  partyId: string,
  targetDocumentId: string,
  amountPoisha: bigint,
  excludeChequeId: string | null = null,
): Promise<{ branchId: string | null; documentNo: string | null }> {
  if (direction === 'INBOUND') {
    const docRes = await client.query<{
      id: string;
      branch_id: string | null;
      doc_type: string;
      party_id: string;
      status: string;
      gross_poisha: string;
      document_no: string | null;
    }>(
      `SELECT id, branch_id, doc_type, party_id, status, gross_poisha::text AS gross_poisha, document_no
         FROM sales_documents
        WHERE company_id = $1 AND id = $2
        FOR UPDATE`,
      [companyId, targetDocumentId],
    );
    const doc = docRes.rows[0];
    if (!doc) {
      throw new AppError(404, 'SALES_DOCUMENT_NOT_FOUND', `Target sales invoice ${targetDocumentId} was not found.`);
    }
    if (doc.doc_type !== 'SALES_INVOICE') {
      throw new AppError(
        409,
        'SALES_DOCUMENT_INVALID_TYPE',
        `Inbound PDC can only settle a SALES_INVOICE (found ${doc.doc_type}).`,
      );
    }
    if (doc.status !== 'POSTED') {
      throw new AppError(
        409,
        'SALES_DOCUMENT_NOT_POSTED',
        `Target sales invoice must be POSTED (found ${doc.status}).`,
      );
    }
    if (doc.party_id !== partyId) {
      throw new AppError(409, 'PDC_PARTY_DOCUMENT_MISMATCH', 'Target invoice belongs to a different customer party.');
    }

    const openRes = await client.query<{ outstanding_poisha: string }>(
      `SELECT outstanding_poisha::text AS outstanding_poisha
         FROM sales_ar_open_items
        WHERE company_id = $1 AND document_id = $2`,
      [companyId, targetDocumentId],
    );
    const openPoisha = openRes.rows[0] ? BigInt(openRes.rows[0].outstanding_poisha) : BigInt(doc.gross_poisha);
    const pendingRes = await client.query<{ pending_poisha: string }>(
      `SELECT COALESCE(SUM(amount_poisha), 0)::text AS pending_poisha
         FROM cheque_instruments
        WHERE company_id = $1
          AND target_document_id = $2
          AND status IN ('IN_HAND', 'ISSUED_PENDING', 'DEPOSITED_IN_CLEARING')
          AND ($3::uuid IS NULL OR id <> $3)`,
      [companyId, targetDocumentId, excludeChequeId],
    );
    const pendingPoisha = BigInt(pendingRes.rows[0]?.pending_poisha ?? '0');
    if (amountPoisha + pendingPoisha > openPoisha) {
      throw new AppError(
        409,
        'SALES_RECEIPT_ALLOCATION_EXCEEDS_OPEN',
        `PDC amount ${formatPoishaAsBdt(amountPoisha)} BDT exceeds remaining open invoice balance (${formatPoishaAsBdt(openPoisha - pendingPoisha)} BDT).`,
        { openPoisha: openPoisha.toString(), pendingPdcPoisha: pendingPoisha.toString() },
      );
    }
    return { branchId: doc.branch_id, documentNo: doc.document_no };
  }

  const docRes = await client.query<{
    id: string;
    branch_id: string | null;
    doc_type: string;
    party_id: string;
    status: string;
    gross_poisha: string;
    document_no: string | null;
  }>(
    `SELECT id, branch_id, doc_type, party_id, status, gross_poisha::text AS gross_poisha, document_no
       FROM purchase_documents
      WHERE company_id = $1 AND id = $2
      FOR UPDATE`,
    [companyId, targetDocumentId],
  );
  const doc = docRes.rows[0];
  if (!doc) {
    throw new AppError(404, 'PURCHASE_DOCUMENT_NOT_FOUND', `Target purchase bill ${targetDocumentId} was not found.`);
  }
  if (doc.doc_type !== 'PURCHASE_BILL' && doc.doc_type !== 'EXPENSE_VOUCHER') {
    throw new AppError(
      409,
      'PURCHASE_DOCUMENT_INVALID_TYPE',
      `Outbound PDC can only settle a PURCHASE_BILL or EXPENSE_VOUCHER (found ${doc.doc_type}).`,
    );
  }
  if (doc.status !== 'POSTED') {
    throw new AppError(
      409,
      'PURCHASE_DOCUMENT_NOT_POSTED',
      `Target purchase bill must be POSTED (found ${doc.status}).`,
    );
  }
  if (doc.party_id !== partyId) {
    throw new AppError(409, 'PDC_PARTY_DOCUMENT_MISMATCH', 'Target bill belongs to a different supplier party.');
  }

  const openRes = await client.query<{ outstanding_poisha: string }>(
    `SELECT outstanding_poisha::text AS outstanding_poisha
       FROM purchase_ap_open_items
      WHERE company_id = $1 AND document_id = $2`,
    [companyId, targetDocumentId],
  );
  const openPoisha = openRes.rows[0] ? BigInt(openRes.rows[0].outstanding_poisha) : BigInt(doc.gross_poisha);
  const pendingRes = await client.query<{ pending_poisha: string }>(
    `SELECT COALESCE(SUM(amount_poisha), 0)::text AS pending_poisha
       FROM cheque_instruments
      WHERE company_id = $1
        AND target_document_id = $2
        AND status IN ('IN_HAND', 'ISSUED_PENDING', 'DEPOSITED_IN_CLEARING')
        AND ($3::uuid IS NULL OR id <> $3)`,
    [companyId, targetDocumentId, excludeChequeId],
  );
  const pendingPoisha = BigInt(pendingRes.rows[0]?.pending_poisha ?? '0');
  if (amountPoisha + pendingPoisha > openPoisha) {
    throw new AppError(
      409,
      'PURCHASE_PAYMENT_ALLOCATION_EXCEEDS_OPEN',
      `PDC amount ${formatPoishaAsBdt(amountPoisha)} BDT exceeds remaining open bill balance (${formatPoishaAsBdt(openPoisha - pendingPoisha)} BDT).`,
      { openPoisha: openPoisha.toString(), pendingPdcPoisha: pendingPoisha.toString() },
    );
  }
  return { branchId: doc.branch_id, documentNo: doc.document_no };
}

async function getPdcById(database: Queryable, companyId: string, chequeId: string): Promise<PdcChequeDto> {
  const res = await database.query<PdcChequeRow>(`${PDC_SELECT} WHERE c.company_id = $1 AND c.id = $2`, [
    companyId,
    chequeId,
  ]);
  const row = res.rows[0];
  if (!row) throw new AppError(404, 'PDC_CHEQUE_NOT_FOUND', 'Cheque instrument not found.');
  return mapPdcRow(row);
}

export async function listPdcCheques(
  database: Queryable,
  companyId: string,
  options: { direction?: PdcDirection; status?: PdcStatus; bankAccountId?: string } = {},
): Promise<{ cheques: PdcChequeDto[] }> {
  const values: unknown[] = [companyId];
  const where = ['c.company_id = $1'];
  if (options.direction) {
    values.push(options.direction);
    where.push(`c.direction = $${values.length}`);
  }
  if (options.status) {
    values.push(options.status);
    where.push(`c.status = $${values.length}`);
  }
  if (options.bankAccountId) {
    values.push(options.bankAccountId);
    where.push(`c.bank_account_id = $${values.length}`);
  }
  const res = await database.query<PdcChequeRow>(
    `${PDC_SELECT} WHERE ${where.join(' AND ')} ORDER BY c.cheque_date ASC, c.created_at DESC`,
    values,
  );
  return { cheques: res.rows.map(mapPdcRow) };
}

export async function registerPdcCheque(
  pool: Pool,
  input: BankingAuditContext & {
    direction: PdcDirection;
    chequeNumber: string;
    chequeDate: string;
    issueOrReceiptDate: string;
    bankAccountId: string;
    clearingAccountId?: string | null;
    partyId: string;
    targetDocumentId?: string | null;
    amount: string;
    drawerBankName: string;
    drawerBranchName?: string | null;
    routingNumber?: string | null;
    idempotencyKey?: string | null;
  },
): Promise<{ cheque: PdcChequeDto; replayed?: boolean }> {
  if (!isValidIsoDate(input.chequeDate) || !isValidIsoDate(input.issueOrReceiptDate)) {
    throw new AppError(400, 'INVALID_DATE', 'Cheque date and issue/receipt date must be valid YYYY-MM-DD dates.');
  }
  const amountPoisha = parseBdtToPoisha(input.amount);
  if (amountPoisha === null || amountPoisha <= 0n) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Cheque amount must be a positive BDT amount.');
  }
  const chequeNumber = input.chequeNumber.trim();
  if (!chequeNumber) {
    throw new AppError(400, 'CHEQUE_NUMBER_REQUIRED', 'Cheque number is required.');
  }
  const drawerBankName = input.drawerBankName.trim();
  if (!drawerBankName) {
    throw new AppError(400, 'DRAWER_BANK_REQUIRED', 'Drawer bank name is required.');
  }

  return withTransaction(pool, async (client) => {
    const journalIdempotencyKey = input.idempotencyKey
      ? `PDC-REGISTER:${input.companyId}:${input.idempotencyKey}`
      : null;
    if (journalIdempotencyKey) {
      await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [journalIdempotencyKey]);
      const existingCheque = await client.query<{ id: string }>(
        `SELECT c.id
           FROM cheque_instruments c
           JOIN journals j ON j.company_id = c.company_id AND j.id = c.initial_journal_id
          WHERE j.company_id = $1 AND j.idempotency_key = $2
          LIMIT 1`,
        [input.companyId, journalIdempotencyKey],
      );
      if (existingCheque.rows[0]) {
        return { cheque: await getPdcById(client, input.companyId, existingCheque.rows[0].id), replayed: true };
      }
    }

    const bank = await loadBankAccount(client, input.companyId, input.bankAccountId, { requireActive: true });
    const period = await loadPeriodForDate(client, input.companyId, input.issueOrReceiptDate);
    if (period.status !== 'OPEN') {
      throw new AppError(409, 'PERIOD_NOT_OPEN', `Accounting period ${period.code} is not OPEN.`);
    }

    const partyRes = await client.query<{ id: string; code: string; name_en: string; type: string; status: string }>(
      `SELECT id, code, name_en, type, status FROM parties WHERE company_id = $1 AND id = $2`,
      [input.companyId, input.partyId],
    );
    const party = partyRes.rows[0];
    if (!party) throw new AppError(404, 'PARTY_NOT_FOUND', 'Party not found.');
    if (party.status !== 'ACTIVE') {
      throw new AppError(400, 'PARTY_INACTIVE', 'The selected party is inactive.');
    }
    if (input.direction === 'INBOUND' && party.type !== 'CUSTOMER' && party.type !== 'BOTH') {
      throw new AppError(
        400,
        'PDC_PARTY_TYPE_MISMATCH',
        'Inbound cheques must be received from a CUSTOMER or BOTH party.',
      );
    }
    if (input.direction === 'OUTBOUND' && party.type !== 'SUPPLIER' && party.type !== 'BOTH') {
      throw new AppError(
        400,
        'PDC_PARTY_TYPE_MISMATCH',
        'Outbound cheques must be issued to a SUPPLIER or BOTH party.',
      );
    }

    if (input.targetDocumentId) {
      await validateAndLockTargetDocument(
        client,
        input.companyId,
        input.direction,
        party.id,
        input.targetDocumentId,
        amountPoisha,
      );
    }

    // Resolve dedicated Cheques-in-Hand / PDC clearing account (1115/1186 — NEVER 1120 AR or 1210 PPE)
    const clearingAccountId = await resolvePdcClearingAccountId(client, input.companyId, input.clearingAccountId);

    // Resolve party control account (1120 AR control for INBOUND, 2110 AP control for OUTBOUND)
    const controlAccountId = await resolvePartyControlAccountId(client, input.companyId, input.direction);

    const chequeId = randomUUID();
    const initialStatus: PdcStatus = input.direction === 'INBOUND' ? 'IN_HAND' : 'ISSUED_PENDING';
    const amountBdt = formatPoishaAsBdt(amountPoisha);
    const journalLines =
      input.direction === 'INBOUND'
        ? [
            {
              accountId: clearingAccountId,
              debit: amountBdt,
              credit: '0',
              memo: `PDC ${chequeNumber} received (${drawerBankName}, matures ${input.chequeDate})`,
            },
            {
              accountId: controlAccountId,
              debit: '0',
              credit: amountBdt,
              partyReference: party.code,
              partyName: party.name_en,
              memo: `PDC ${chequeNumber} from ${party.name_en}`,
            },
          ]
        : [
            {
              accountId: controlAccountId,
              debit: amountBdt,
              credit: '0',
              partyReference: party.code,
              partyName: party.name_en,
              memo: `PDC ${chequeNumber} issued to ${party.name_en}`,
            },
            {
              accountId: clearingAccountId,
              debit: '0',
              credit: amountBdt,
              memo: `PDC ${chequeNumber} issued (${drawerBankName}, matures ${input.chequeDate})`,
            },
          ];

    const journal = await postSystemJournalWithinTransaction(client, {
      ...input,
      companyId: input.companyId,
      date: input.issueOrReceiptDate,
      narration: `PDC ${input.direction === 'INBOUND' ? 'received' : 'issued'} #${chequeNumber} — ${party.name_en}`,
      sourceModule: 'PDC',
      sourceDocId: chequeId,
      sourceDocRef: `PDC-${chequeNumber}`,
      idempotencyKey: journalIdempotencyKey,
      lines: journalLines,
    });

    await client.query(
      `INSERT INTO cheque_instruments (
         id, company_id, direction, cheque_number, cheque_date, issue_or_receipt_date,
         bank_account_id, clearing_account_id, party_id, target_document_id, amount_poisha,
         drawer_bank_name, drawer_branch_name, routing_number, status,
         initial_journal_id, created_by
       ) VALUES ($1,$2,$3,$4,$5::date,$6::date,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [
        chequeId,
        input.companyId,
        input.direction,
        chequeNumber,
        input.chequeDate,
        input.issueOrReceiptDate,
        bank.id,
        clearingAccountId,
        party.id,
        input.targetDocumentId ?? null,
        amountPoisha.toString(),
        drawerBankName,
        input.drawerBranchName?.trim() || null,
        input.routingNumber?.trim() || null,
        initialStatus,
        journal.id,
        input.actorUserId,
      ],
    );

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'pdc.registered',
      entityType: 'cheque_instrument',
      entityId: chequeId,
      after: {
        chequeNumber,
        direction: input.direction,
        chequeDate: input.chequeDate,
        amountPoisha: amountPoisha.toString(),
        status: initialStatus,
        initialJournalId: journal.id,
      },
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    return { cheque: await getPdcById(client, input.companyId, chequeId) };
  });
}

export async function depositPdcCheque(
  pool: Pool,
  input: BankingAuditContext & {
    chequeId: string;
    bacpsBatchNo?: string | null;
  },
): Promise<{ cheque: PdcChequeDto }> {
  return withTransaction(pool, async (client) => {
    const existing = await client.query<PdcChequeRow>(
      `${PDC_SELECT} WHERE c.company_id = $1 AND c.id = $2 FOR UPDATE OF c`,
      [input.companyId, input.chequeId],
    );
    const row = existing.rows[0];
    if (!row) throw new AppError(404, 'PDC_CHEQUE_NOT_FOUND', 'Cheque instrument not found.');
    if (row.status !== 'IN_HAND' && row.status !== 'ISSUED_PENDING') {
      throw new AppError(409, 'PDC_INVALID_STATE', `Cheque in status ${row.status} cannot be moved to clearing.`);
    }

    await client.query(
      `UPDATE cheque_instruments
          SET status = 'DEPOSITED_IN_CLEARING',
              bacps_batch_no = COALESCE($3, bacps_batch_no),
              updated_at = now()
        WHERE company_id = $1 AND id = $2`,
      [input.companyId, input.chequeId, input.bacpsBatchNo?.trim() || null],
    );

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'pdc.deposited_in_clearing',
      entityType: 'cheque_instrument',
      entityId: input.chequeId,
      before: { status: row.status },
      after: { status: 'DEPOSITED_IN_CLEARING', bacpsBatchNo: input.bacpsBatchNo ?? row.bacps_batch_no },
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    return { cheque: await getPdcById(client, input.companyId, input.chequeId) };
  });
}

export async function clearPdcCheque(
  pool: Pool,
  input: BankingAuditContext & {
    chequeId: string;
    clearingDate: string;
    bacpsBatchNo?: string | null;
    targetDocumentId?: string | null;
    idempotencyKey?: string | null;
  },
): Promise<{ cheque: PdcChequeDto; replayed?: boolean }> {
  if (!isValidIsoDate(input.clearingDate)) {
    throw new AppError(400, 'INVALID_DATE', 'Clearing date must be a valid YYYY-MM-DD date.');
  }

  return withTransaction(pool, async (client) => {
    const clearJournalIdempotencyKey = input.idempotencyKey
      ? `PDC-CLEAR:${input.companyId}:${input.chequeId}:${input.idempotencyKey}`
      : null;
    if (clearJournalIdempotencyKey) {
      await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [clearJournalIdempotencyKey]);
    }

    const existing = await client.query<PdcChequeRow>(
      `${PDC_SELECT} WHERE c.company_id = $1 AND c.id = $2 FOR UPDATE OF c`,
      [input.companyId, input.chequeId],
    );
    const row = existing.rows[0];
    if (!row) throw new AppError(404, 'PDC_CHEQUE_NOT_FOUND', 'Cheque instrument not found.');
    if (row.status === 'CLEARED' && clearJournalIdempotencyKey && row.clearing_journal_id) {
      const priorJournal = await client.query<{ id: string }>(
        `SELECT id FROM journals WHERE company_id = $1 AND id = $2 AND idempotency_key = $3 LIMIT 1`,
        [input.companyId, row.clearing_journal_id, clearJournalIdempotencyKey],
      );
      if (priorJournal.rows[0]) {
        return { cheque: mapPdcRow(row), replayed: true };
      }
    }
    if (row.status === 'CLEARED' || row.status === 'BOUNCED' || row.status === 'CANCELLED') {
      throw new AppError(409, 'PDC_INVALID_STATE', `Cheque is already ${row.status}.`);
    }

    if (row.target_document_id && input.targetDocumentId && row.target_document_id !== input.targetDocumentId) {
      throw new AppError(
        409,
        'PDC_TARGET_DOCUMENT_MISMATCH',
        'Clearing targetDocumentId does not match the registered cheque target document.',
      );
    }
    const effectiveTargetDocId = row.target_document_id ?? input.targetDocumentId ?? null;

    const maturityDate = formatDatabaseDate(row.cheque_date);
    if (input.clearingDate < maturityDate) {
      throw new AppError(
        409,
        'PDC_BEFORE_MATURITY_DATE',
        `Post-dated cheque #${row.cheque_number} matures on ${maturityDate} and cannot be cleared on ${input.clearingDate}.`,
      );
    }

    const bank = await loadBankAccount(client, input.companyId, row.bank_account_id, { requireActive: true });
    const period = await loadPeriodForDate(client, input.companyId, input.clearingDate);
    if (period.status !== 'OPEN') {
      throw new AppError(409, 'PERIOD_NOT_OPEN', `Accounting period ${period.code} is not OPEN.`);
    }

    let targetDocMeta: { branchId: string | null; documentNo: string | null } | null = null;
    if (effectiveTargetDocId) {
      targetDocMeta = await validateAndLockTargetDocument(
        client,
        input.companyId,
        row.direction,
        row.party_id,
        effectiveTargetDocId,
        BigInt(row.amount_poisha),
        row.id,
      );
    }

    let clearingJournalId: string = row.initial_journal_id;

    if (bank.gl_account_id !== row.clearing_account_id) {
      const amountBdt = formatPoishaAsBdt(row.amount_poisha);
      const lines =
        row.direction === 'INBOUND'
          ? [
              {
                accountId: bank.gl_account_id,
                debit: amountBdt,
                credit: '0',
                memo: `BACPS clearance of inbound cheque #${row.cheque_number}`,
              },
              {
                accountId: row.clearing_account_id,
                debit: '0',
                credit: amountBdt,
                memo: `Release clearing for cheque #${row.cheque_number}`,
              },
            ]
          : [
              {
                accountId: row.clearing_account_id,
                debit: amountBdt,
                credit: '0',
                memo: `Release outbound PDC clearing #${row.cheque_number}`,
              },
              {
                accountId: bank.gl_account_id,
                debit: '0',
                credit: amountBdt,
                memo: `BACPS settlement of outbound cheque #${row.cheque_number}`,
              },
            ];

      const clearingJournal = await postSystemJournalWithinTransaction(client, {
        ...input,
        companyId: input.companyId,
        date: input.clearingDate,
        narration: `Cheque #${row.cheque_number} cleared via ${bank.name}`,
        sourceModule: 'PDC',
        sourceDocId: row.id,
        sourceDocRef: `PDC-CLR-${row.cheque_number}`,
        idempotencyKey: clearJournalIdempotencyKey,
        lines,
      });
      clearingJournalId = clearingJournal.id;
    }

    let settlementReceiptId = row.settlement_receipt_id;
    let settlementPaymentId = row.settlement_payment_id;

    if (effectiveTargetDocId && targetDocMeta) {
      const fyRes = await client.query<{ start_date: Date }>(
        `SELECT start_date FROM fiscal_years WHERE company_id = $1 AND id = $2 LIMIT 1`,
        [input.companyId, period.fiscal_year_id],
      );
      const fiscalStart = fyRes.rows[0]?.start_date ?? period.start_date;

      if (row.direction === 'INBOUND' && !settlementReceiptId) {
        const receiptId = randomUUID();
        const receiptNumber = await allocateSalesNumber(
          client,
          input.companyId,
          period.fiscal_year_id,
          fiscalStart,
          'RECEIPT',
        );
        await client.query(
          `INSERT INTO sales_receipts (
             id, company_id, branch_id, status, receipt_number, receipt_date,
             party_id, bank_account_id, amount_poisha, write_off_poisha,
             reference, narration_en, journal_id, idempotency_key, created_by
           ) VALUES ($1,$2,$3,'POSTED',$4,$5::date,$6,$7,$8,0,$9,$10,$11,$12,$13)`,
          [
            receiptId,
            input.companyId,
            targetDocMeta.branchId,
            receiptNumber,
            input.clearingDate,
            row.party_id,
            row.bank_account_id,
            row.amount_poisha,
            `PDC-${row.cheque_number}`,
            `PDC #${row.cheque_number} cleared against ${targetDocMeta.documentNo ?? effectiveTargetDocId}`,
            clearingJournalId,
            `PDC-CLEAR-RECEIPT:${row.id}`,
            input.actorUserId,
          ],
        );
        await client.query(
          `INSERT INTO sales_receipt_allocations (
             company_id, receipt_id, document_id, allocation_date, amount_poisha, write_off_poisha, created_by
           ) VALUES ($1,$2,$3,$4::date,$5,0,$6)`,
          [input.companyId, receiptId, effectiveTargetDocId, input.clearingDate, row.amount_poisha, input.actorUserId],
        );
        await publishEvent(client, input.companyId, 'payment.received', receiptId);
        settlementReceiptId = receiptId;
      } else if (row.direction === 'OUTBOUND' && !settlementPaymentId) {
        const paymentId = randomUUID();
        const paymentNumber = await allocatePurchaseNumber(
          client,
          input.companyId,
          period.fiscal_year_id,
          fiscalStart,
          'PAYMENT',
        );
        await client.query(
          `INSERT INTO purchase_payments (
             id, company_id, branch_id, status, payment_number, payment_date,
             party_id, bank_account_id, amount_poisha, vds_poisha, tds_poisha, allocated_poisha,
             reference, narration_en, journal_id, idempotency_key, created_by
           ) VALUES ($1,$2,$3,'POSTED',$4,$5::date,$6,$7,$8,0,0,$8,$9,$10,$11,$12,$13)`,
          [
            paymentId,
            input.companyId,
            targetDocMeta.branchId,
            paymentNumber,
            input.clearingDate,
            row.party_id,
            row.bank_account_id,
            row.amount_poisha,
            `PDC-${row.cheque_number}-${row.id.slice(0, 8)}`,
            `PDC #${row.cheque_number} cleared against ${targetDocMeta.documentNo ?? effectiveTargetDocId}`,
            clearingJournalId,
            `PDC-CLEAR-PAYMENT:${row.id}`,
            input.actorUserId,
          ],
        );
        await client.query(
          `INSERT INTO purchase_payment_allocations (
             id, company_id, payment_id, document_id, amount_poisha, base_poisha,
             vds_poisha, tds_poisha, created_by
           ) VALUES ($1,$2,$3,$4,$5,$5,0,0,$6)`,
          [randomUUID(), input.companyId, paymentId, effectiveTargetDocId, row.amount_poisha, input.actorUserId],
        );
        settlementPaymentId = paymentId;
      }
    }

    await client.query(
      `UPDATE cheque_instruments
          SET status = 'CLEARED',
              clearing_journal_id = $3,
              bacps_batch_no = COALESCE($4, bacps_batch_no),
              target_document_id = COALESCE(target_document_id, $5),
              settlement_receipt_id = COALESCE($6, settlement_receipt_id),
              settlement_payment_id = COALESCE($7, settlement_payment_id),
              updated_at = now()
        WHERE company_id = $1 AND id = $2`,
      [
        input.companyId,
        row.id,
        clearingJournalId,
        input.bacpsBatchNo?.trim() || null,
        effectiveTargetDocId,
        settlementReceiptId,
        settlementPaymentId,
      ],
    );

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'pdc.cleared',
      entityType: 'cheque_instrument',
      entityId: row.id,
      before: { status: row.status },
      after: {
        status: 'CLEARED',
        clearingDate: input.clearingDate,
        clearingJournalId,
        targetDocumentId: effectiveTargetDocId,
        settlementReceiptId,
        settlementPaymentId,
      },
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    return { cheque: await getPdcById(client, input.companyId, row.id) };
  });
}

export async function bouncePdcCheque(
  pool: Pool,
  input: BankingAuditContext & {
    chequeId: string;
    bounceDate: string;
    reason: string;
  },
): Promise<{ cheque: PdcChequeDto }> {
  if (!isValidIsoDate(input.bounceDate)) {
    throw new AppError(400, 'INVALID_DATE', 'Bounce date must be a valid YYYY-MM-DD date.');
  }
  const reason = input.reason.trim();
  if (reason.length < 3) {
    throw new AppError(400, 'BOUNCE_REASON_REQUIRED', 'Provide a dishonor/bounce reason (at least 3 characters).');
  }

  return withTransaction(pool, async (client) => {
    const existing = await client.query<PdcChequeRow>(
      `${PDC_SELECT} WHERE c.company_id = $1 AND c.id = $2 FOR UPDATE OF c`,
      [input.companyId, input.chequeId],
    );
    const row = existing.rows[0];
    if (!row) throw new AppError(404, 'PDC_CHEQUE_NOT_FOUND', 'Cheque instrument not found.');
    if (row.status === 'BOUNCED' || row.status === 'CANCELLED') {
      throw new AppError(409, 'PDC_INVALID_STATE', `Cheque is already ${row.status}.`);
    }

    if (row.clearing_journal_id && row.clearing_journal_id !== row.initial_journal_id) {
      await reverseJournalWithinTransaction(client, {
        ...input,
        companyId: input.companyId,
        journalId: row.clearing_journal_id,
        date: input.bounceDate,
        reason: `Cheque #${row.cheque_number} dishonored: ${reason}`.slice(0, 500),
      });
    }

    const reversedInitial = await reverseJournalWithinTransaction(client, {
      ...input,
      companyId: input.companyId,
      journalId: row.initial_journal_id,
      date: input.bounceDate,
      reason: `Cheque #${row.cheque_number} bounced (${reason})`.slice(0, 500),
    });

    if (row.settlement_receipt_id) {
      await client.query(
        `UPDATE sales_receipts
            SET status = 'REVERSED',
                reversed_at = now(),
                reversed_by = $3,
                reversal_journal_id = $4
          WHERE company_id = $1 AND id = $2 AND status = 'POSTED'`,
        [input.companyId, row.settlement_receipt_id, input.actorUserId, reversedInitial.reversal.id],
      );
    }

    if (row.settlement_payment_id) {
      await client.query(
        `UPDATE purchase_payments
            SET status = 'REVERSED',
                reversed_at = now(),
                reversed_by = $3,
                reversal_journal_id = $4
          WHERE company_id = $1 AND id = $2 AND status = 'POSTED'`,
        [input.companyId, row.settlement_payment_id, input.actorUserId, reversedInitial.reversal.id],
      );
    }

    await client.query(
      `UPDATE cheque_instruments
          SET status = 'BOUNCED',
              bounce_reversal_journal_id = $3,
              bounced_at = $4::date,
              bounce_reason = $5,
              updated_at = now()
        WHERE company_id = $1 AND id = $2`,
      [input.companyId, row.id, reversedInitial.reversal.id, input.bounceDate, reason],
    );

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'pdc.bounced',
      entityType: 'cheque_instrument',
      entityId: row.id,
      before: { status: row.status },
      after: {
        status: 'BOUNCED',
        bouncedAt: input.bounceDate,
        bounceReason: reason,
        bounceReversalJournalId: reversedInitial.reversal.id,
      },
      reason,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    return { cheque: await getPdcById(client, input.companyId, row.id) };
  });
}
