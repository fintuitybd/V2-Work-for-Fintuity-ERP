import { publishEvent } from '../platform/webhookService.ts';
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { assertIdempotentPayloadMatch } from '../idempotency.ts';
import { writeAuditEvent } from '../auth/audit.ts';
import { withTransaction } from '../db/transaction.ts';
import { formatDatabaseDate, isValidIsoDate } from '../company/dates.ts';
import { formatPoishaAsBdt, parseBdtToPoisha } from '../company/money.ts';
import {
  postSystemJournalWithinTransaction,
  reverseJournalWithinTransaction,
  type JournalLineInput,
} from '../ledger/ledgerService.ts';
import {
  allocateSalesNumber,
  loadArControlAccount,
  resolvePeriodForNumbering,
  type SalesAuditContext,
} from './salesService.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

export type ArBucket = 'CURRENT' | '1_30' | '31_60' | '61_90' | '91_180' | 'OVER_180';

export interface SalesReceiptAllocationInput {
  documentId: string;
  amount: string;
  writeOff?: string | null;
}

export interface SalesReceiptInput {
  receiptDate: string;
  partyId: string;
  branchId?: string | null;
  bankAccountId: string;
  amount: string;
  tdsDeducted?: string | null;
  vdsDeducted?: string | null;
  aitCertificateNo?: string | null;
  aitCertificateDate?: string | null;
  writeOffAccountId?: string | null;
  reference?: string | null;
  attachmentReference?: string | null;
  narrationEn?: string | null;
  narrationBn?: string | null;
  allocations: SalesReceiptAllocationInput[];
}

export interface SalesReceiptAllocationDto {
  id: string;
  documentId: string;
  documentNo: string;
  documentDate: string;
  dueDate: string;
  allocationDate: string;
  amountPoisha: string;
  amountBdt: string;
  writeOffPoisha: string;
  writeOffBdt: string;
}

export interface SalesReceiptDto {
  id: string;
  companyId: string;
  branchId: string | null;
  status: 'POSTED' | 'REVERSED';
  receiptNumber: string;
  receiptDate: string;
  partyId: string;
  partyCode: string;
  partyNameEn: string;
  bankAccountId: string;
  bankAccountName: string;
  bankKind: string;
  glAccountCode: string;
  amountPoisha: string;
  amountBdt: string;
  tdsDeductedPoisha?: string;
  tdsDeductedBdt?: string;
  vdsDeductedPoisha?: string;
  vdsDeductedBdt?: string;
  aitCertificateNo?: string | null;
  aitCertificateDate?: string | null;
  allocatedPoisha: string;
  allocatedBdt: string;
  writeOffPoisha: string;
  writeOffBdt: string;
  unappliedPoisha: string;
  unappliedBdt: string;
  reference: string | null;
  attachmentReference: string | null;
  narrationEn: string | null;
  narrationBn: string | null;
  journalId: string | null;
  journalNumber: string | null;
  reversalJournalId: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  reversedAt: string | null;
  reversedByName: string | null;
  allocations: SalesReceiptAllocationDto[];
}

export interface SalesReceiptSummaryDto {
  id: string;
  status: 'POSTED' | 'REVERSED';
  receiptNumber: string;
  receiptDate: string;
  partyId: string;
  partyCode: string;
  partyNameEn: string;
  bankAccountName: string;
  amountPoisha: string;
  amountBdt: string;
  tdsDeductedPoisha?: string;
  tdsDeductedBdt?: string;
  vdsDeductedPoisha?: string;
  vdsDeductedBdt?: string;
  aitCertificateNo?: string | null;
  aitCertificateDate?: string | null;
  allocatedPoisha: string;
  allocatedBdt: string;
  writeOffPoisha: string;
  writeOffBdt: string;
  unappliedPoisha: string;
  unappliedBdt: string;
  reference: string | null;
  createdAt: string;
}

export interface ArAgeingRowDto {
  documentId: string;
  documentNo: string | null;
  statutorySerial: string | null;
  partyId: string;
  partyCode: string;
  partyNameEn: string;
  docDate: string;
  dueDate: string;
  grossPoisha: string;
  grossBdt: string;
  allocatedPoisha: string;
  writeOffPoisha: string;
  creditedPoisha: string;
  outstandingPoisha: string;
  outstandingBdt: string;
  daysOverdue: number;
  bucket: ArBucket | 'CREDIT';
}

export interface ArCreditRowDto {
  receiptId: string;
  receiptNumber: string;
  receiptDate: string;
  partyId: string;
  partyCode: string;
  partyNameEn: string;
  unappliedPoisha: string;
  unappliedBdt: string;
}

export interface ArAgeingDto {
  asOf: string;
  currency: 'BDT';
  rows: ArAgeingRowDto[];
  credits: ArCreditRowDto[];
  totals: Record<ArBucket | 'CREDITS' | 'NET', string>;
  proof: {
    controlAccountId: string;
    controlAccountCode: string;
    controlAccountName: string;
    glBalancePoisha: string;
    glBalanceBdt: string;
    subledgerPoisha: string;
    subledgerBdt: string;
    differencePoisha: string;
    differenceBdt: string;
    agrees: boolean;
  };
}

export interface CustomerStatementLineDto {
  id: string;
  date: string;
  kind:
    | 'SALES_INVOICE'
    | 'DEBIT_NOTE'
    | 'CREDIT_NOTE'
    | 'RECEIPT'
    | 'WRITE_OFF'
    | 'ADVANCE_ALLOCATION'
    | 'SALES_INVOICE_REVERSAL'
    | 'DEBIT_NOTE_REVERSAL'
    | 'CREDIT_NOTE_REVERSAL'
    | 'RECEIPT_REVERSAL'
    | 'WRITE_OFF_REVERSAL';
  reference: string;
  memo: string;
  debitPoisha: string;
  debitBdt: string;
  creditPoisha: string;
  creditBdt: string;
  balancePoisha: string;
  balanceBdt: string;
}

export interface CustomerStatementDto {
  partyId: string;
  partyCode: string;
  partyNameEn: string;
  partyNameBn: string | null;
  from: string;
  to: string;
  openingPoisha: string;
  openingBdt: string;
  debitsPoisha: string;
  creditsPoisha: string;
  closingPoisha: string;
  closingBdt: string;
  lines: CustomerStatementLineDto[];
}

export interface VatRegisterRowDto {
  documentId: string;
  docType: 'SALES_INVOICE' | 'CREDIT_NOTE';
  documentNo: string;
  statutorySerial: string | null;
  docDate: string;
  partyId: string;
  partyCode: string;
  partyNameEn: string;
  partyBin: string | null;
  lineNo: number;
  description: string;
  taxCategory: string;
  rateBps: number;
  basePoisha: string;
  baseBdt: string;
  vatPoisha: string;
  vatBdt: string;
}

export interface VatRegisterDto {
  from: string;
  to: string;
  label: 'Internal register — draft, not filed';
  rows: VatRegisterRowDto[];
  totals: { basePoisha: string; baseBdt: string; vatPoisha: string; vatBdt: string };
}

export interface OpenInvoiceDto {
  documentId: string;
  documentNo: string | null;
  statutorySerial: string | null;
  partyId: string;
  partyCode: string;
  partyNameEn: string;
  docDate: string;
  dueDate: string;
  grossPoisha: string;
  grossBdt: string;
  outstandingPoisha: string;
  outstandingBdt: string;
}

function optionalText(value: string | null | undefined, max: number, field: string): string | null {
  const text = value?.trim() || null;
  if (text && text.length > max) {
    throw new AppError(400, 'SALES_FIELD_TOO_LONG', `${field} must be at most ${max} characters.`);
  }
  return text;
}

function mapReceiptConstraintError(error: unknown): never {
  const pgError = error as { code?: string; constraint?: string };
  if (pgError.code === '23505') {
    if (pgError.constraint?.includes('idempotency')) {
      throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'That Idempotency-Key was already used for another receipt.');
    }
    if (pgError.constraint?.includes('number')) {
      throw new AppError(
        409,
        'SALES_RECEIPT_NUMBER_CONFLICT',
        'The receipt-number sequence points at an existing number. Repair the sequence; numbers are never reused.',
      );
    }
  }
  throw error;
}

function parsePositiveMoney(value: string, field: string): bigint {
  const poisha = parseBdtToPoisha(value);
  if (poisha === null || poisha <= 0n) {
    throw new AppError(400, 'SALES_AMOUNT_INVALID', `${field} must be a positive BDT amount with up to 2 decimals.`);
  }
  return poisha;
}

function parseNonNegativeMoney(value: string | null | undefined, field: string): bigint {
  const poisha = parseBdtToPoisha(value ?? '0');
  if (poisha === null || poisha < 0n) {
    throw new AppError(
      400,
      'SALES_AMOUNT_INVALID',
      `${field} must be a non-negative BDT amount with up to 2 decimals.`,
    );
  }
  return poisha;
}

function bucketFor(daysOverdue: number): ArBucket {
  if (daysOverdue <= 0) return 'CURRENT';
  if (daysOverdue <= 30) return '1_30';
  if (daysOverdue <= 60) return '31_60';
  if (daysOverdue <= 90) return '61_90';
  if (daysOverdue <= 180) return '91_180';
  return 'OVER_180';
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

async function loadParty(
  database: Queryable,
  companyId: string,
  partyId: string,
): Promise<{ id: string; code: string; name_en: string; name_bn: string | null; status: string; type: string }> {
  const result = await database.query<{
    id: string;
    code: string;
    name_en: string;
    name_bn: string | null;
    status: string;
    type: string;
  }>(`SELECT id, code, name_en, name_bn, status, type FROM parties WHERE company_id = $1 AND id = $2`, [
    companyId,
    partyId,
  ]);
  const party = result.rows[0];
  if (!party) throw new AppError(404, 'SALES_PARTY_NOT_FOUND', 'Customer not found.');
  if (party.status !== 'ACTIVE') throw new AppError(409, 'SALES_PARTY_INACTIVE', 'The customer is inactive.');
  if (party.type !== 'CUSTOMER' && party.type !== 'BOTH') {
    throw new AppError(400, 'SALES_PARTY_INVALID', 'The selected party is not a customer.');
  }
  return party;
}

async function loadBankAccount(
  database: Queryable,
  companyId: string,
  bankAccountId: string,
): Promise<{
  id: string;
  name: string;
  kind: string;
  gl_account_id: string;
  gl_code: string;
  gl_name: string;
  gl_active: boolean;
  gl_type: string;
}> {
  const result = await database.query<{
    id: string;
    name: string;
    kind: string;
    gl_account_id: string;
    gl_code: string;
    gl_name: string;
    gl_active: boolean;
    gl_type: string;
  }>(
    `SELECT ba.id, ba.name, ba.kind, ba.gl_account_id, a.code AS gl_code, a.name_en AS gl_name,
            a.is_active AS gl_active, a.account_type AS gl_type
       FROM bank_accounts ba
       JOIN accounts a ON a.company_id = ba.company_id AND a.id = ba.gl_account_id
      WHERE ba.company_id = $1 AND ba.id = $2 AND ba.status = 'ACTIVE'`,
    [companyId, bankAccountId],
  );
  const bank = result.rows[0];
  if (!bank) throw new AppError(404, 'SALES_BANK_ACCOUNT_NOT_FOUND', 'Active bank/cash account not found.');
  if (!bank.gl_active || bank.gl_type !== 'ASSET') {
    throw new AppError(409, 'SALES_BANK_ACCOUNT_INVALID', 'The bank/cash GL account must be an active asset account.');
  }
  return bank;
}

async function loadWriteOffAccount(
  database: Queryable,
  companyId: string,
  accountId: string,
): Promise<{ id: string; code: string; name_en: string }> {
  const result = await database.query<{
    id: string;
    code: string;
    name_en: string;
    is_active: boolean;
    account_type: string;
  }>(`SELECT id, code, name_en, is_active, account_type FROM accounts WHERE company_id = $1 AND id = $2`, [
    companyId,
    accountId,
  ]);
  const account = result.rows[0];
  if (!account)
    throw new AppError(400, 'SALES_WRITEOFF_ACCOUNT_INVALID', 'Choose a write-off expense account from this company.');
  if (!account.is_active || account.account_type !== 'EXPENSE') {
    throw new AppError(
      400,
      'SALES_WRITEOFF_ACCOUNT_INVALID',
      'The write-off account must be an active EXPENSE account.',
    );
  }
  return { id: account.id, code: account.code, name_en: account.name_en };
}

async function assertActiveBranch(
  database: Queryable,
  companyId: string,
  branchId: string | null | undefined,
): Promise<void> {
  if (!branchId) return;
  const result = await database.query<{ id: string; status: string }>(
    `SELECT id, status FROM branches WHERE company_id = $1 AND id = $2`,
    [companyId, branchId],
  );
  const branch = result.rows[0];
  if (!branch) throw new AppError(404, 'SALES_BRANCH_NOT_FOUND', 'Branch not found.');
  if (branch.status !== 'ACTIVE') throw new AppError(409, 'SALES_BRANCH_INACTIVE', 'The branch is inactive.');
}

async function lockInvoices(
  client: PoolClient,
  companyId: string,
  partyId: string,
  documentIds: readonly string[],
): Promise<
  Map<string, { id: string; document_no: string | null; gross_poisha: string; doc_date: Date; due_date: Date }>
> {
  if (documentIds.length === 0) return new Map();
  const result = await client.query<{
    id: string;
    document_no: string | null;
    gross_poisha: string;
    doc_date: Date;
    due_date: Date;
    party_id: string;
    status: string;
    doc_type: string;
  }>(
    `SELECT id, document_no, gross_poisha::text AS gross_poisha, doc_date, due_date, party_id, status, doc_type
       FROM sales_documents
      WHERE company_id = $1 AND id = ANY($2::uuid[])
      ORDER BY id ASC
      FOR UPDATE`,
    [companyId, [...documentIds].sort()],
  );
  const found = new Map(result.rows.map((row) => [row.id, row]));
  for (const id of documentIds) {
    const row = found.get(id);
    if (!row) throw new AppError(404, 'SALES_DOCUMENT_NOT_FOUND', 'Invoice not found.');
    if (row.doc_type !== 'SALES_INVOICE' || row.status !== 'POSTED') {
      throw new AppError(
        409,
        'SALES_RECEIPT_INVOICE_INVALID',
        'Receipts can only be allocated to a posted sales invoice.',
      );
    }
    if (row.party_id !== partyId) {
      throw new AppError(
        400,
        'SALES_RECEIPT_PARTY_MISMATCH',
        'Every allocated invoice must belong to the selected customer.',
      );
    }
  }
  return found;
}

async function loadOpenAmounts(
  database: Queryable,
  companyId: string,
  documentIds: readonly string[],
): Promise<Map<string, bigint>> {
  if (documentIds.length === 0) return new Map();
  const result = await database.query<{ document_id: string; outstanding_poisha: string }>(
    `SELECT document_id, outstanding_poisha::text AS outstanding_poisha
       FROM sales_ar_open_items
      WHERE company_id = $1 AND document_id = ANY($2::uuid[])`,
    [companyId, [...documentIds]],
  );
  return new Map(result.rows.map((row) => [row.document_id, BigInt(row.outstanding_poisha)]));
}

async function resolveWithholdingOffsetAccount(
  database: Queryable,
  companyId: string,
  preferredCodes: readonly string[],
  fallbackType: 'ASSET' | 'LIABILITY',
): Promise<string> {
  const byCode = await database.query<{ id: string }>(
    `SELECT id FROM accounts
      WHERE company_id = $1 AND code = ANY($2::text[]) AND is_active = true AND control_subledger = 'NONE'
      ORDER BY array_position($2::text[], code) ASC
      LIMIT 1`,
    [companyId, [...preferredCodes]],
  );
  if (byCode.rows[0]?.id) return byCode.rows[0].id;
  throw new AppError(
    409,
    'SALES_WITHHOLDING_ACCOUNT_MISSING',
    `Active ${fallbackType} account (${preferredCodes.join(', ')}) for customer tax withholding not found.`,
  );
}

async function receiptById(database: Queryable, companyId: string, receiptId: string): Promise<SalesReceiptDto> {
  const result = await database.query<{
    id: string;
    company_id: string;
    branch_id: string | null;
    status: string;
    receipt_number: string;
    receipt_date: Date;
    party_id: string;
    party_code: string;
    party_name_en: string;
    bank_account_id: string;
    bank_name: string;
    bank_kind: string;
    gl_code: string;
    amount_poisha: string;
    tds_deducted_poisha: string;
    vds_deducted_poisha: string;
    ait_certificate_no: string | null;
    ait_certificate_date: Date | null;
    write_off_poisha: string;
    reference: string | null;
    attachment_reference: string | null;
    narration_en: string | null;
    narration_bn: string | null;
    journal_id: string | null;
    journal_number: string | null;
    reversal_journal_id: string | null;
    created_by: string;
    created_by_name: string;
    created_at: Date;
    reversed_at: Date | null;
    reversed_by_name: string | null;
  }>(
    `SELECT r.id, r.company_id, r.branch_id, r.status, r.receipt_number, r.receipt_date,
            r.party_id, p.code AS party_code, p.name_en AS party_name_en,
            r.bank_account_id, ba.name AS bank_name, ba.kind AS bank_kind, a.code AS gl_code,
            r.amount_poisha::text AS amount_poisha,
            COALESCE(r.tds_deducted_poisha, 0)::text AS tds_deducted_poisha,
            COALESCE(r.vds_deducted_poisha, 0)::text AS vds_deducted_poisha,
            r.ait_certificate_no,
            r.ait_certificate_date,
            r.write_off_poisha::text AS write_off_poisha,
            r.reference, r.attachment_reference, r.narration_en, r.narration_bn,
            r.journal_id, j.journal_number,
            r.reversal_journal_id, r.created_by, cu.name AS created_by_name, r.created_at,
            r.reversed_at, ru.name AS reversed_by_name
       FROM sales_receipts r
       JOIN parties p ON p.company_id = r.company_id AND p.id = r.party_id
       JOIN bank_accounts ba ON ba.company_id = r.company_id AND ba.id = r.bank_account_id
       JOIN accounts a ON a.company_id = ba.company_id AND a.id = ba.gl_account_id
       JOIN users cu ON cu.id = r.created_by
       LEFT JOIN users ru ON ru.id = r.reversed_by
       LEFT JOIN journals j ON j.company_id = r.company_id AND j.id = r.journal_id
      WHERE r.company_id = $1 AND r.id = $2`,
    [companyId, receiptId],
  );
  const row = result.rows[0];
  if (!row) throw new AppError(404, 'SALES_RECEIPT_NOT_FOUND', 'Customer receipt not found.');
  const allocations = await database.query<{
    id: string;
    document_id: string;
    document_no: string;
    doc_date: Date;
    due_date: Date;
    allocation_date: Date;
    amount_poisha: string;
    write_off_poisha: string;
  }>(
    `SELECT al.id, al.document_id, d.document_no, d.doc_date, d.due_date, al.allocation_date,
            al.amount_poisha::text AS amount_poisha, al.write_off_poisha::text AS write_off_poisha
       FROM sales_receipt_allocations al
       JOIN sales_documents d ON d.company_id = al.company_id AND d.id = al.document_id
      WHERE al.company_id = $1 AND al.receipt_id = $2
      ORDER BY al.created_at ASC, al.id ASC`,
    [companyId, receiptId],
  );
  const allocated = allocations.rows.reduce((sum, entry) => sum + BigInt(entry.amount_poisha), 0n);
  const writeOff = allocations.rows.reduce((sum, entry) => sum + BigInt(entry.write_off_poisha), 0n);
  const amount = BigInt(row.amount_poisha);
  const tdsDeducted = BigInt(row.tds_deducted_poisha ?? '0');
  const vdsDeducted = BigInt(row.vds_deducted_poisha ?? '0');
  const totalSettlementPower = amount + tdsDeducted + vdsDeducted;
  return {
    id: row.id,
    companyId: row.company_id,
    branchId: row.branch_id,
    status: row.status as 'POSTED' | 'REVERSED',
    receiptNumber: row.receipt_number,
    receiptDate: formatDatabaseDate(row.receipt_date),
    partyId: row.party_id,
    partyCode: row.party_code,
    partyNameEn: row.party_name_en,
    bankAccountId: row.bank_account_id,
    bankAccountName: row.bank_name,
    bankKind: row.bank_kind,
    glAccountCode: row.gl_code,
    amountPoisha: amount.toString(),
    amountBdt: formatPoishaAsBdt(amount),
    tdsDeductedPoisha: tdsDeducted.toString(),
    tdsDeductedBdt: formatPoishaAsBdt(tdsDeducted),
    vdsDeductedPoisha: vdsDeducted.toString(),
    vdsDeductedBdt: formatPoishaAsBdt(vdsDeducted),
    aitCertificateNo: row.ait_certificate_no ?? null,
    aitCertificateDate: row.ait_certificate_date ? formatDatabaseDate(row.ait_certificate_date) : null,
    allocatedPoisha: allocated.toString(),
    allocatedBdt: formatPoishaAsBdt(allocated),
    writeOffPoisha: writeOff.toString(),
    writeOffBdt: formatPoishaAsBdt(writeOff),
    unappliedPoisha: (totalSettlementPower - allocated).toString(),
    unappliedBdt: formatPoishaAsBdt(totalSettlementPower - allocated),
    reference: row.reference,
    attachmentReference: row.attachment_reference,
    narrationEn: row.narration_en,
    narrationBn: row.narration_bn,
    journalId: row.journal_id,
    journalNumber: row.journal_number,
    reversalJournalId: row.reversal_journal_id,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    createdAt: row.created_at.toISOString(),
    reversedAt: row.reversed_at?.toISOString() ?? null,
    reversedByName: row.reversed_by_name,
    allocations: allocations.rows.map((entry) => ({
      id: entry.id,
      documentId: entry.document_id,
      documentNo: entry.document_no,
      documentDate: formatDatabaseDate(entry.doc_date),
      dueDate: formatDatabaseDate(entry.due_date),
      allocationDate: formatDatabaseDate(entry.allocation_date),
      amountPoisha: entry.amount_poisha,
      amountBdt: formatPoishaAsBdt(entry.amount_poisha),
      writeOffPoisha: entry.write_off_poisha,
      writeOffBdt: formatPoishaAsBdt(entry.write_off_poisha),
    })),
  };
}

function computeSalesReceiptFingerprint(payload: {
  receiptDate: string;
  partyId: string;
  branchId: string | null;
  bankAccountId: string;
  writeOffAccountId: string | null;
  amountPoisha: string;
  tdsDeductedPoisha: string;
  vdsDeductedPoisha: string;
  aitCertificateNo: string | null;
  aitCertificateDate: string | null;
  reference: string | null;
  attachmentReference: string | null;
  narrationEn: string | null;
  narrationBn: string | null;
  allocations: ReadonlyArray<{ documentId: string; amountPoisha: string; writeOffPoisha: string }>;
}): string {
  const canonicalAllocations = [...payload.allocations]
    .sort((a, b) => a.documentId.localeCompare(b.documentId))
    .map((entry) => ({
      documentId: entry.documentId,
      amountPoisha: entry.amountPoisha,
      writeOffPoisha: entry.writeOffPoisha,
    }));
  const canonical = JSON.stringify({
    receiptDate: payload.receiptDate,
    partyId: payload.partyId,
    branchId: payload.branchId ?? null,
    bankAccountId: payload.bankAccountId,
    writeOffAccountId: payload.writeOffAccountId ?? null,
    amountPoisha: payload.amountPoisha,
    tdsDeductedPoisha: payload.tdsDeductedPoisha,
    vdsDeductedPoisha: payload.vdsDeductedPoisha,
    aitCertificateNo: payload.aitCertificateNo ?? null,
    aitCertificateDate: payload.aitCertificateDate ?? null,
    reference: payload.reference ?? null,
    attachmentReference: payload.attachmentReference ?? null,
    narrationEn: payload.narrationEn ?? null,
    narrationBn: payload.narrationBn ?? null,
    allocations: canonicalAllocations,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

function computeSalesReceiptAllocationFingerprint(payload: {
  receiptId: string;
  allocationDate: string | null;
  allocations: ReadonlyArray<{ documentId: string; amountPoisha: string; writeOffPoisha: string }>;
}): string {
  const canonicalAllocations = [...payload.allocations]
    .sort((a, b) => a.documentId.localeCompare(b.documentId))
    .map((entry) => ({
      documentId: entry.documentId,
      amountPoisha: entry.amountPoisha,
      writeOffPoisha: entry.writeOffPoisha,
    }));
  const canonical = JSON.stringify({
    receiptId: payload.receiptId,
    allocationDate: payload.allocationDate ?? null,
    allocations: canonicalAllocations,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

function computeCustomerAdvanceFingerprint(payload: {
  advanceDate: string;
  partyId: string;
  branchId: string | null;
  bankAccountId: string;
  advanceAccountId: string;
  grossAmountPoisha: string;
  aitDeductedPoisha: string;
  vdsWithheldPoisha: string;
  reference: string | null;
  narrationEn: string;
  narrationBn: string | null;
}): string {
  const canonical = JSON.stringify({
    advanceDate: payload.advanceDate,
    partyId: payload.partyId,
    branchId: payload.branchId ?? null,
    bankAccountId: payload.bankAccountId,
    advanceAccountId: payload.advanceAccountId,
    grossAmountPoisha: payload.grossAmountPoisha,
    aitDeductedPoisha: payload.aitDeductedPoisha,
    vdsWithheldPoisha: payload.vdsWithheldPoisha,
    reference: payload.reference ?? null,
    narrationEn: payload.narrationEn,
    narrationBn: payload.narrationBn ?? null,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export async function postSalesReceipt(
  pool: Pool,
  input: SalesAuditContext & {
    companyId: string;
    idempotencyKey: string;
    canWriteOff: boolean;
    receipt: SalesReceiptInput;
  },
): Promise<{ receipt: SalesReceiptDto; replayed: boolean }> {
  if (!input.idempotencyKey || input.idempotencyKey.length > 200) {
    throw new AppError(
      400,
      'IDEMPOTENCY_KEY_INVALID',
      'A valid Idempotency-Key header is required for a customer receipt.',
    );
  }
  const receiptDate = input.receipt.receiptDate;
  if (!isValidIsoDate(receiptDate))
    throw new AppError(400, 'INVALID_DATE', 'Use a real receipt date in YYYY-MM-DD format.');
  const amount = parseNonNegativeMoney(input.receipt.amount, 'Receipt amount');
  const tdsDeducted = parseNonNegativeMoney(input.receipt.tdsDeducted ?? '0', 'Customer AIT (TDS) deducted');
  const vdsDeducted = parseNonNegativeMoney(input.receipt.vdsDeducted ?? '0', 'Customer VDS deducted');
  const totalSettlementPower = amount + tdsDeducted + vdsDeducted;
  if (totalSettlementPower <= 0n) {
    throw new AppError(
      400,
      'SALES_RECEIPT_AMOUNT_INVALID',
      'Receipt amount plus any customer AIT/VDS deducted must be greater than zero.',
    );
  }
  const aitCertificateDate = input.receipt.aitCertificateDate?.trim() || null;
  if (aitCertificateDate && !isValidIsoDate(aitCertificateDate)) {
    throw new AppError(400, 'INVALID_DATE', 'Use a real AIT certificate date in YYYY-MM-DD format.');
  }
  if (!Array.isArray(input.receipt.allocations) || input.receipt.allocations.length > 500) {
    throw new AppError(400, 'SALES_RECEIPT_ALLOCATIONS_INVALID', 'A receipt may allocate to at most 500 invoices.');
  }
  const aitCertificateNo = optionalText(input.receipt.aitCertificateNo, 100, 'AIT certificate number');
  const reference = optionalText(input.receipt.reference, 200, 'Receipt reference');
  const attachmentReference = optionalText(input.receipt.attachmentReference, 500, 'Receipt attachment reference');
  const narrationEn = optionalText(input.receipt.narrationEn, 500, 'Receipt narration');
  const narrationBn = optionalText(input.receipt.narrationBn, 500, 'Bangla receipt narration');
  const allocationInputs = input.receipt.allocations.map((allocation) => ({
    documentId: allocation.documentId,
    amount: parseNonNegativeMoney(allocation.amount, 'Allocation amount'),
    writeOff: parseNonNegativeMoney(allocation.writeOff, 'Allocation write-off'),
  }));
  if (allocationInputs.some((entry) => entry.amount + entry.writeOff <= 0n)) {
    throw new AppError(400, 'SALES_RECEIPT_ALLOCATION_INVALID', 'Every allocation must clear a positive amount.');
  }
  const seenDocumentIds = new Set<string>();
  for (const entry of allocationInputs) {
    if (seenDocumentIds.has(entry.documentId)) {
      throw new AppError(
        400,
        'SALES_RECEIPT_DUPLICATE_INVOICE',
        `Duplicate invoice ${entry.documentId} in receipt allocations. Combine amounts into a single allocation per invoice.`,
      );
    }
    seenDocumentIds.add(entry.documentId);
  }
  const writeOffAccountId = input.receipt.writeOffAccountId?.trim() || null;
  const incomingHash = computeSalesReceiptFingerprint({
    receiptDate,
    partyId: input.receipt.partyId,
    branchId: input.receipt.branchId ?? null,
    bankAccountId: input.receipt.bankAccountId,
    writeOffAccountId,
    amountPoisha: amount.toString(),
    tdsDeductedPoisha: tdsDeducted.toString(),
    vdsDeductedPoisha: vdsDeducted.toString(),
    aitCertificateNo,
    aitCertificateDate,
    reference,
    attachmentReference,
    narrationEn,
    narrationBn,
    allocations: allocationInputs.map((entry) => ({
      documentId: entry.documentId,
      amountPoisha: entry.amount.toString(),
      writeOffPoisha: entry.writeOff.toString(),
    })),
  });

  return withTransaction(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `sales-receipt:${input.companyId}:${input.idempotencyKey}`,
    ]);
    const existing = await client.query<{
      id: string;
      write_off_account_id: string | null;
      idempotency_request_hash: string | null;
    }>(
      `SELECT id, write_off_account_id, idempotency_request_hash
         FROM sales_receipts
        WHERE company_id = $1 AND idempotency_key = $2
        LIMIT 1`,
      [input.companyId, input.idempotencyKey],
    );
    if (existing.rows[0]) {
      const prior = await receiptById(client, input.companyId, existing.rows[0].id);
      const priorHash =
        existing.rows[0].idempotency_request_hash ??
        computeSalesReceiptFingerprint({
          receiptDate: prior.receiptDate,
          partyId: prior.partyId,
          branchId: prior.branchId,
          bankAccountId: prior.bankAccountId,
          writeOffAccountId: existing.rows[0].write_off_account_id ?? null,
          amountPoisha: prior.amountPoisha,
          tdsDeductedPoisha: prior.tdsDeductedPoisha ?? '0',
          vdsDeductedPoisha: prior.vdsDeductedPoisha ?? '0',
          aitCertificateNo: prior.aitCertificateNo ?? null,
          aitCertificateDate: prior.aitCertificateDate ?? null,
          reference: prior.reference,
          attachmentReference: prior.attachmentReference,
          narrationEn: prior.narrationEn,
          narrationBn: prior.narrationBn,
          allocations: prior.allocations.map((entry) => ({
            documentId: entry.documentId,
            amountPoisha: entry.amountPoisha,
            writeOffPoisha: entry.writeOffPoisha,
          })),
        });
      assertIdempotentPayloadMatch(
        priorHash,
        incomingHash,
        'That Idempotency-Key was already used for a different customer receipt payload.',
        { receiptId: prior.id, receiptNumber: prior.receiptNumber },
      );
      return { receipt: prior, replayed: true };
    }

    const party = await loadParty(client, input.companyId, input.receipt.partyId);
    await assertActiveBranch(client, input.companyId, input.receipt.branchId);
    const bank = await loadBankAccount(client, input.companyId, input.receipt.bankAccountId);
    const arAccount = await loadArControlAccount(client, input.companyId);
    const documentIds = [...seenDocumentIds];
    const lockedInvoices = await lockInvoices(client, input.companyId, party.id, documentIds);
    for (const allocation of allocationInputs) {
      const inv = lockedInvoices.get(allocation.documentId);
      if (inv) {
        const invDocIso = formatDatabaseDate(inv.doc_date);
        if (receiptDate < invDocIso) {
          throw new AppError(
            400,
            'SALES_ALLOCATION_DATE_BEFORE_INVOICE',
            `Receipt date (${receiptDate}) cannot precede invoice date (${invDocIso}) when allocating on receipt. Post an unapplied receipt and allocate on or after ${invDocIso}.`,
          );
        }
      }
    }
    const openAmounts = await loadOpenAmounts(client, input.companyId, documentIds);
    const cashAllocated = allocationInputs.reduce((sum, entry) => sum + entry.amount, 0n);
    const writeOff = allocationInputs.reduce((sum, entry) => sum + entry.writeOff, 0n);
    if (cashAllocated > totalSettlementPower) {
      throw new AppError(
        409,
        'SALES_RECEIPT_OVER_ALLOCATED',
        'Invoice allocations cannot exceed the combined cash receipt plus customer AIT/VDS withheld.',
      );
    }
    if (writeOff > 0n && !input.canWriteOff) {
      throw new AppError(
        403,
        'SALES_RECEIPT_WRITEOFF_FORBIDDEN',
        'A receivable write-off requires the APPROVE_HIGH_VALUE permission. Record the cash receipt without the write-off or ask a controller.',
      );
    }
    if (writeOff > 0n && !writeOffAccountId) {
      throw new AppError(400, 'SALES_WRITEOFF_ACCOUNT_REQUIRED', 'Choose the expense account for the write-off.');
    }
    const writeOffAccount = writeOffAccountId
      ? await loadWriteOffAccount(client, input.companyId, writeOffAccountId)
      : null;
    for (const allocation of allocationInputs) {
      const open = openAmounts.get(allocation.documentId) ?? 0n;
      if (allocation.amount + allocation.writeOff > open) {
        throw new AppError(
          409,
          'SALES_RECEIPT_ALLOCATION_EXCEEDS_OPEN',
          `Allocation to invoice ${allocation.documentId} exceeds its open amount.`,
          {
            documentId: allocation.documentId,
            openPoisha: open.toString(),
            requestedPoisha: (allocation.amount + allocation.writeOff).toString(),
          },
        );
      }
    }

    const period = await resolvePeriodForNumbering(client, input.companyId, receiptDate);
    const receiptNumber = await allocateSalesNumber(
      client,
      input.companyId,
      period.fiscal_year_id,
      period.fiscal_start,
      'RECEIPT',
    );
    const receiptId = randomUUID();
    const journalLines: JournalLineInput[] = [];
    if (amount > 0n) {
      journalLines.push({
        accountId: bank.gl_account_id,
        debit: formatPoishaAsBdt(amount),
        credit: '0',
        partyReference: party.code,
        partyName: party.name_en,
        memo: 'Customer receipt deposited',
      });
    }
    if (tdsDeducted > 0n) {
      const aitAccountId = await resolveWithholdingOffsetAccount(
        client,
        input.companyId,
        ['1150', '1145', '1160'],
        'ASSET',
      );
      journalLines.push({
        accountId: aitAccountId,
        debit: formatPoishaAsBdt(tdsDeducted),
        credit: '0',
        partyReference: party.code,
        partyName: party.name_en,
        memo: `Customer AIT (TDS) deducted at source${input.receipt.aitCertificateNo ? ` (${input.receipt.aitCertificateNo.trim()})` : ''}`,
      });
    }
    if (vdsDeducted > 0n) {
      const vdsOffsetAccountId = await resolveWithholdingOffsetAccount(
        client,
        input.companyId,
        ['1125', '1145', '1140'],
        'ASSET',
      );
      journalLines.push({
        accountId: vdsOffsetAccountId,
        debit: formatPoishaAsBdt(vdsDeducted),
        credit: '0',
        partyReference: party.code,
        partyName: party.name_en,
        memo: 'Customer VDS deducted at source (Mushak 6.6)',
      });
    }
    if (writeOff > 0n && writeOffAccount) {
      journalLines.push({
        accountId: writeOffAccount.id,
        debit: formatPoishaAsBdt(writeOff),
        credit: '0',
        partyReference: party.code,
        partyName: party.name_en,
        memo: 'Receivable write-off',
      });
    }
    journalLines.push({
      accountId: arAccount.id,
      debit: '0',
      credit: formatPoishaAsBdt(totalSettlementPower + writeOff),
      partyReference: party.code,
      partyName: party.name_en,
      memo: 'Trade receivable cleared',
    });

    const journal = await postSystemJournalWithinTransaction(client, {
      organisationId: input.organisationId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      companyId: input.companyId,
      branchId: input.receipt.branchId ?? null,
      date: receiptDate,
      narration: `Customer receipt ${receiptNumber} — ${party.name_en}`,
      sourceModule: 'SALES',
      sourceDocId: receiptId,
      sourceDocRef: receiptNumber,
      idempotencyKey: `SALES-RECEIPT:${receiptId}`,
      lines: journalLines,
    });

    try {
      await client.query(
        `INSERT INTO sales_receipts (
           id, company_id, branch_id, status, receipt_number, receipt_date, party_id,
           bank_account_id, amount_poisha, tds_deducted_poisha, vds_deducted_poisha,
           ait_certificate_no, ait_certificate_date, write_off_poisha, write_off_account_id,
           reference, attachment_reference, narration_en, narration_bn, journal_id,
           idempotency_key, idempotency_request_hash, created_by
         ) VALUES ($1,$2,$3,'POSTED',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`,
        [
          receiptId,
          input.companyId,
          input.receipt.branchId ?? null,
          receiptNumber,
          receiptDate,
          party.id,
          bank.id,
          amount.toString(),
          tdsDeducted.toString(),
          vdsDeducted.toString(),
          optionalText(aitCertificateNo, 100, 'AIT certificate number'),
          aitCertificateDate,
          writeOff.toString(),
          writeOffAccount?.id ?? null,
          reference,
          attachmentReference,
          narrationEn,
          narrationBn,
          journal.id,
          input.idempotencyKey,
          incomingHash,
          input.actorUserId,
        ],
      );
    } catch (error) {
      mapReceiptConstraintError(error);
    }
    for (const allocation of allocationInputs) {
      await client.query(
        `INSERT INTO sales_receipt_allocations (
           company_id, receipt_id, document_id, allocation_date, amount_poisha, write_off_poisha, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          input.companyId,
          receiptId,
          allocation.documentId,
          receiptDate,
          allocation.amount.toString(),
          allocation.writeOff.toString(),
          input.actorUserId,
        ],
      );
    }
    await publishEvent(client, input.companyId, 'payment.received', receiptId);
    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'sales.receipt_posted',
      entityType: 'sales_receipt',
      entityId: receiptId,
      after: {
        receiptNumber,
        partyId: party.id,
        amountPoisha: amount.toString(),
        tdsDeductedPoisha: tdsDeducted.toString(),
        vdsDeductedPoisha: vdsDeducted.toString(),
        writeOffPoisha: writeOff.toString(),
        cashAllocatedPoisha: cashAllocated.toString(),
        unappliedPoisha: (totalSettlementPower - cashAllocated).toString(),
        journalId: journal.id,
        journalNumber: journal.journalNumber,
        allocations: allocationInputs.map((entry) => ({
          documentId: entry.documentId,
          amountPoisha: entry.amount.toString(),
          writeOffPoisha: entry.writeOff.toString(),
        })),
      },
      reason: 'Customer receipt posted with AR allocations in one transaction.',
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });
    return { receipt: await receiptById(client, input.companyId, receiptId), replayed: false };
  });
}

export async function allocateSalesReceipt(
  pool: Pool,
  input: SalesAuditContext & {
    companyId: string;
    receiptId: string;
    idempotencyKey: string;
    allocationDate?: string | null;
    allocations: SalesReceiptAllocationInput[];
  },
): Promise<{ receipt: SalesReceiptDto; replayed: boolean }> {
  const idempotencyKey = input.idempotencyKey?.trim() ?? '';
  if (!idempotencyKey || idempotencyKey.length > 200) {
    throw new AppError(
      400,
      'IDEMPOTENCY_KEY_INVALID',
      'A valid Idempotency-Key header is required for a receipt allocation.',
    );
  }
  const allocationInputs = input.allocations.map((allocation) => ({
    documentId: allocation.documentId,
    amount: parsePositiveMoney(allocation.amount, 'Allocation amount'),
    writeOff: parseNonNegativeMoney(allocation.writeOff, 'Allocation write-off'),
  }));
  if (allocationInputs.some((entry) => entry.writeOff > 0n)) {
    throw new AppError(
      400,
      'SALES_RECEIPT_WRITEOFF_ON_ALLOCATION',
      'A later allocation cannot create a write-off. Record a new permissioned receipt for a write-off.',
    );
  }
  const seenDocumentIds = new Set<string>();
  for (const entry of allocationInputs) {
    if (seenDocumentIds.has(entry.documentId)) {
      throw new AppError(
        400,
        'SALES_RECEIPT_DUPLICATE_INVOICE',
        `Duplicate invoice ${entry.documentId} in receipt allocations. Combine amounts into a single allocation per invoice.`,
      );
    }
    seenDocumentIds.add(entry.documentId);
  }
  const requestedDate =
    input.allocationDate !== undefined && input.allocationDate !== null && input.allocationDate.trim() !== ''
      ? input.allocationDate.trim()
      : null;
  if (requestedDate && !isValidIsoDate(requestedDate)) {
    throw new AppError(400, 'INVALID_DATE', 'Use a real allocation date in YYYY-MM-DD format.');
  }
  const incomingHash = computeSalesReceiptAllocationFingerprint({
    receiptId: input.receiptId,
    allocationDate: requestedDate,
    allocations: allocationInputs.map((entry) => ({
      documentId: entry.documentId,
      amountPoisha: entry.amount.toString(),
      writeOffPoisha: entry.writeOff.toString(),
    })),
  });

  return withTransaction(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `sales-receipt-alloc:${input.companyId}:${idempotencyKey}`,
    ]);
    const existingAlloc = await client.query<{
      receipt_id: string;
      idempotency_request_hash: string | null;
    }>(
      `SELECT receipt_id, idempotency_request_hash
         FROM sales_receipt_allocations
        WHERE company_id = $1 AND idempotency_key = $2
        LIMIT 1`,
      [input.companyId, idempotencyKey],
    );
    if (existingAlloc.rows[0]) {
      assertIdempotentPayloadMatch(
        existingAlloc.rows[0].idempotency_request_hash,
        incomingHash,
        'That Idempotency-Key was already used for a different customer receipt allocation payload.',
        { receiptId: existingAlloc.rows[0].receipt_id },
      );
      return {
        receipt: await receiptById(client, input.companyId, existingAlloc.rows[0].receipt_id),
        replayed: true,
      };
    }

    const receiptResult = await client.query<{
      id: string;
      status: string;
      party_id: string;
      receipt_date: Date;
      amount_poisha: string;
      tds_deducted_poisha: string;
      vds_deducted_poisha: string;
    }>(
      `SELECT id, status, party_id, receipt_date, amount_poisha::text AS amount_poisha,
              COALESCE(tds_deducted_poisha, 0)::text AS tds_deducted_poisha,
              COALESCE(vds_deducted_poisha, 0)::text AS vds_deducted_poisha
         FROM sales_receipts WHERE company_id = $1 AND id = $2 FOR UPDATE`,
      [input.companyId, input.receiptId],
    );
    const receipt = receiptResult.rows[0];
    if (!receipt) throw new AppError(404, 'SALES_RECEIPT_NOT_FOUND', 'Customer receipt not found.');
    if (receipt.status !== 'POSTED')
      throw new AppError(409, 'SALES_RECEIPT_REVERSED', 'A reversed receipt cannot be allocated.');
    const receiptDateIso = formatDatabaseDate(receipt.receipt_date);
    const existing = await client.query<{ amount_poisha: string }>(
      `SELECT COALESCE(sum(amount_poisha), 0)::text AS amount_poisha
         FROM sales_receipt_allocations WHERE company_id = $1 AND receipt_id = $2`,
      [input.companyId, input.receiptId],
    );
    const alreadyAllocated = BigInt(existing.rows[0]?.amount_poisha ?? '0');
    const totalPower =
      BigInt(receipt.amount_poisha) +
      BigInt(receipt.tds_deducted_poisha ?? '0') +
      BigInt(receipt.vds_deducted_poisha ?? '0');
    const unapplied = totalPower - alreadyAllocated;
    const cash = allocationInputs.reduce((sum, entry) => sum + entry.amount, 0n);
    if (cash <= 0n || cash > unapplied) {
      throw new AppError(
        409,
        'SALES_RECEIPT_UNAPPLIED_EXCEEDED',
        `The new allocation must be positive and cannot exceed the unapplied balance of ${formatPoishaAsBdt(unapplied)} BDT.`,
        { unappliedPoisha: unapplied.toString() },
      );
    }
    const documentIds = [...seenDocumentIds];
    const lockedInvoices = await lockInvoices(client, input.companyId, receipt.party_id, documentIds);
    let maxInvoiceDocDate: string | null = null;
    for (const inv of lockedInvoices.values()) {
      const invDocIso = formatDatabaseDate(inv.doc_date);
      if (!maxInvoiceDocDate || invDocIso > maxInvoiceDocDate) {
        maxInvoiceDocDate = invDocIso;
      }
    }
    let effectiveAllocationDate: string;
    if (requestedDate) {
      if (requestedDate < receiptDateIso) {
        throw new AppError(
          400,
          'SALES_ALLOCATION_DATE_BEFORE_RECEIPT',
          `Allocation date (${requestedDate}) cannot precede receipt date (${receiptDateIso}).`,
        );
      }
      if (maxInvoiceDocDate && requestedDate < maxInvoiceDocDate) {
        throw new AppError(
          400,
          'SALES_ALLOCATION_DATE_BEFORE_INVOICE',
          `Allocation date (${requestedDate}) cannot precede invoice date (${maxInvoiceDocDate}).`,
        );
      }
      effectiveAllocationDate = requestedDate;
    } else {
      effectiveAllocationDate =
        maxInvoiceDocDate && maxInvoiceDocDate > receiptDateIso ? maxInvoiceDocDate : receiptDateIso;
    }

    const openAmounts = await loadOpenAmounts(client, input.companyId, documentIds);
    for (const allocation of allocationInputs) {
      const open = openAmounts.get(allocation.documentId) ?? 0n;
      if (allocation.amount > open) {
        throw new AppError(
          409,
          'SALES_RECEIPT_ALLOCATION_EXCEEDS_OPEN',
          'Allocation exceeds the invoice open amount.',
          {
            documentId: allocation.documentId,
            openPoisha: open.toString(),
            requestedPoisha: allocation.amount.toString(),
          },
        );
      }
    }
    try {
      for (const allocation of allocationInputs) {
        await client.query(
          `INSERT INTO sales_receipt_allocations (
             company_id, receipt_id, document_id, allocation_date, amount_poisha, write_off_poisha,
             idempotency_key, idempotency_request_hash, created_by
           ) VALUES ($1,$2,$3,$4,$5,0,$6,$7,$8)`,
          [
            input.companyId,
            input.receiptId,
            allocation.documentId,
            effectiveAllocationDate,
            allocation.amount.toString(),
            idempotencyKey,
            incomingHash,
            input.actorUserId,
          ],
        );
      }
    } catch (error) {
      const pgError = error as { code?: string; constraint?: string };
      if (pgError.code === '23505' && pgError.constraint?.includes('idempotency')) {
        throw new AppError(
          409,
          'IDEMPOTENCY_KEY_CONFLICT',
          'That Idempotency-Key was already used for a different customer receipt allocation payload.',
          { receiptId: input.receiptId },
        );
      }
      throw error;
    }
    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'sales.receipt_allocated',
      entityType: 'sales_receipt',
      entityId: input.receiptId,
      after: {
        allocationDate: effectiveAllocationDate,
        allocations: allocationInputs.map((entry) => ({
          documentId: entry.documentId,
          amountPoisha: entry.amount.toString(),
        })),
        remainingUnappliedPoisha: (unapplied - cash).toString(),
      },
      reason: 'Unapplied customer cash allocated to posted invoices; no new GL entry is required.',
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });
    return { receipt: await receiptById(client, input.companyId, input.receiptId), replayed: false };
  });
}

export async function reverseSalesReceipt(
  pool: Pool,
  input: SalesAuditContext & {
    companyId: string;
    receiptId: string;
    date: string;
    reason: string;
    canReverse: boolean;
  },
): Promise<SalesReceiptDto> {
  if (!input.canReverse) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to reverse a posted receipt.');
  }
  if (!isValidIsoDate(input.date))
    throw new AppError(400, 'INVALID_DATE', 'Use a real reversal date in YYYY-MM-DD format.');
  const reason = input.reason.trim();
  if (reason.length < 3 || reason.length > 500) {
    throw new AppError(
      400,
      'SALES_REVERSAL_REASON_REQUIRED',
      'A reversal reason between 3 and 500 characters is required.',
    );
  }
  return withTransaction(pool, async (client) => {
    const result = await client.query<{ id: string; status: string; journal_id: string | null }>(
      `SELECT id, status, journal_id FROM sales_receipts WHERE company_id = $1 AND id = $2 FOR UPDATE`,
      [input.companyId, input.receiptId],
    );
    const receipt = result.rows[0];
    if (!receipt) throw new AppError(404, 'SALES_RECEIPT_NOT_FOUND', 'Customer receipt not found.');
    if (receipt.status === 'REVERSED') {
      throw new AppError(409, 'SALES_RECEIPT_ALREADY_REVERSED', 'This receipt has already been reversed.');
    }
    const mfsManaged = await client.query<{ id: string; provider: string; external_trx_id: string }>(
      `SELECT id, provider, external_trx_id
         FROM mfs_webhook_events
        WHERE company_id = $1 AND sales_receipt_id = $2
        LIMIT 1`,
      [input.companyId, input.receiptId],
    );
    if (mfsManaged.rows[0]) {
      throw new AppError(
        409,
        'SALES_RECEIPT_MFS_MANAGED',
        `Receipt ${input.receiptId} was created from ${mfsManaged.rows[0].provider} webhook ${mfsManaged.rows[0].external_trx_id} and cannot be reversed directly through sales receipts.`,
      );
    }
    if (!receipt.journal_id) {
      throw new AppError(
        409,
        'SALES_RECEIPT_JOURNAL_MISSING',
        'The receipt journal could not be found; reversal was rolled back.',
      );
    }
    const reversed = await reverseJournalWithinTransaction(client, {
      organisationId: input.organisationId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      companyId: input.companyId,
      journalId: receipt.journal_id,
      date: input.date,
      reason,
    });
    await client.query(
      `UPDATE sales_receipts
          SET status = 'REVERSED', reversed_at = now(), reversed_by = $3,
              reversal_journal_id = $4, updated_at = now()
        WHERE company_id = $1 AND id = $2 AND status = 'POSTED'`,
      [input.companyId, input.receiptId, input.actorUserId, reversed.reversal.id],
    );
    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'sales.receipt_reversed',
      entityType: 'sales_receipt',
      entityId: input.receiptId,
      before: { status: 'POSTED', journalId: receipt.journal_id },
      after: { status: 'REVERSED', reversalJournalId: reversed.reversal.id, reason },
      reason,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });
    return receiptById(client, input.companyId, input.receiptId);
  });
}

export async function listSalesReceipts(
  database: Queryable,
  companyId: string,
  filters: {
    partyId?: string;
    from?: string;
    to?: string;
    status?: 'POSTED' | 'REVERSED';
    limit?: number;
    offset?: number;
  },
): Promise<{ entries: SalesReceiptSummaryDto[]; total: number; limit: number; offset: number }> {
  const limit = Math.min(Math.max(filters.limit ?? 25, 1), 200);
  const offset = Math.max(filters.offset ?? 0, 0);
  const params: unknown[] = [companyId];
  const where = ['r.company_id = $1'];
  const add = (sql: string, value: unknown) => {
    params.push(value);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (filters.partyId) add('r.party_id = ?', filters.partyId);
  if (filters.from) add('r.receipt_date >= ?::date', filters.from);
  if (filters.to) add('r.receipt_date <= ?::date', filters.to);
  if (filters.status) add('r.status = ?', filters.status);
  const count = await database.query<{ total: string }>(
    `SELECT count(*)::text AS total FROM sales_receipts r WHERE ${where.join(' AND ')}`,
    params,
  );
  params.push(limit, offset);
  const result = await database.query<{
    id: string;
    status: string;
    receipt_number: string;
    receipt_date: Date;
    party_id: string;
    party_code: string;
    party_name_en: string;
    bank_name: string;
    amount_poisha: string;
    tds_deducted_poisha: string;
    vds_deducted_poisha: string;
    reference: string | null;
    created_at: Date;
    allocated_poisha: string;
    write_off_poisha: string;
  }>(
    `SELECT r.id, r.status, r.receipt_number, r.receipt_date, r.party_id,
            p.code AS party_code, p.name_en AS party_name_en, ba.name AS bank_name,
            r.amount_poisha::text AS amount_poisha,
            COALESCE(r.tds_deducted_poisha, 0)::text AS tds_deducted_poisha,
            COALESCE(r.vds_deducted_poisha, 0)::text AS vds_deducted_poisha,
            r.reference, r.created_at,
            COALESCE(sum(al.amount_poisha), 0)::text AS allocated_poisha,
            COALESCE(sum(al.write_off_poisha), 0)::text AS write_off_poisha
       FROM sales_receipts r
       JOIN parties p ON p.company_id = r.company_id AND p.id = r.party_id
       JOIN bank_accounts ba ON ba.company_id = r.company_id AND ba.id = r.bank_account_id
       LEFT JOIN sales_receipt_allocations al ON al.company_id = r.company_id AND al.receipt_id = r.id
      WHERE ${where.join(' AND ')}
      GROUP BY r.id, p.code, p.name_en, ba.name
      ORDER BY r.receipt_date DESC, r.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    entries: result.rows.map((row) => {
      const amount = BigInt(row.amount_poisha);
      const tdsDeducted = BigInt(row.tds_deducted_poisha ?? '0');
      const vdsDeducted = BigInt(row.vds_deducted_poisha ?? '0');
      const totalPower = amount + tdsDeducted + vdsDeducted;
      const allocated = BigInt(row.allocated_poisha);
      return {
        id: row.id,
        status: row.status as 'POSTED' | 'REVERSED',
        receiptNumber: row.receipt_number,
        receiptDate: formatDatabaseDate(row.receipt_date),
        partyId: row.party_id,
        partyCode: row.party_code,
        partyNameEn: row.party_name_en,
        bankAccountName: row.bank_name,
        amountPoisha: amount.toString(),
        amountBdt: formatPoishaAsBdt(amount),
        tdsDeductedPoisha: tdsDeducted.toString(),
        tdsDeductedBdt: formatPoishaAsBdt(tdsDeducted),
        vdsDeductedPoisha: vdsDeducted.toString(),
        vdsDeductedBdt: formatPoishaAsBdt(vdsDeducted),
        allocatedPoisha: allocated.toString(),
        allocatedBdt: formatPoishaAsBdt(allocated),
        writeOffPoisha: row.write_off_poisha,
        writeOffBdt: formatPoishaAsBdt(row.write_off_poisha),
        unappliedPoisha: (totalPower - allocated).toString(),
        unappliedBdt: formatPoishaAsBdt(totalPower - allocated),
        reference: row.reference,
        createdAt: row.created_at.toISOString(),
      };
    }),
    total: Number(count.rows[0]?.total ?? 0),
    limit: Number(limit),
    offset: Number(offset),
  };
}

export async function getSalesReceipt(
  database: Queryable,
  companyId: string,
  receiptId: string,
): Promise<SalesReceiptDto> {
  return receiptById(database, companyId, receiptId);
}

interface DatedOpenInvoiceRow {
  document_id: string;
  document_no: string | null;
  statutory_serial: string | null;
  party_id: string;
  party_code: string;
  party_name_en: string;
  doc_date: Date;
  due_date: Date;
  gross_poisha: string;
  allocated_poisha: string;
  write_off_poisha: string;
  credited_poisha: string;
  outstanding_poisha: string;
}

async function queryDatedOpenInvoices(
  database: Queryable,
  companyId: string,
  asOf: string,
  options: {
    partyId?: string;
    branchId?: string | null;
    includeDebitNotes: boolean;
    includeNegativeOutstanding: boolean;
    orderBy: 'DUE_DATE' | 'PARTY_DUE_DATE';
  },
): Promise<DatedOpenInvoiceRow[]> {
  const params: unknown[] = [companyId, asOf];
  let partyFilter = '';
  if (options.partyId) {
    params.push(options.partyId);
    partyFilter = ` AND d.party_id = $${params.length}`;
  }
  let branchFilter = '';
  if (options.branchId === 'UNASSIGNED') {
    branchFilter = ' AND d.branch_id IS NULL';
  } else if (options.branchId) {
    params.push(options.branchId);
    branchFilter = ` AND d.branch_id = $${params.length}`;
  }
  const docTypeFilter = options.includeDebitNotes
    ? `d.doc_type IN ('SALES_INVOICE', 'DEBIT_NOTE')`
    : `d.doc_type = 'SALES_INVOICE'`;
  const outstandingOperator = options.includeNegativeOutstanding ? '<> 0' : '> 0';
  const orderByClause =
    options.orderBy === 'PARTY_DUE_DATE'
      ? 'p.name_en ASC, d.due_date ASC, d.document_no ASC'
      : 'd.due_date ASC, d.document_no ASC';

  const result = await database.query<DatedOpenInvoiceRow>(
    `SELECT d.id AS document_id, d.document_no, d.statutory_serial, d.party_id,
            p.code AS party_code, p.name_en AS party_name_en, d.doc_date, d.due_date,
            d.gross_poisha::text AS gross_poisha,
            (COALESCE(a.allocated_poisha, 0) + COALESCE(caa.adv_allocated_poisha, 0))::text AS allocated_poisha,
            COALESCE(a.write_off_poisha, 0)::text AS write_off_poisha,
            COALESCE(c.credited_poisha, 0)::text AS credited_poisha,
            (d.gross_poisha - COALESCE(a.allocated_poisha, 0) - COALESCE(caa.adv_allocated_poisha, 0)
              - COALESCE(a.write_off_poisha, 0) - COALESCE(c.credited_poisha, 0))::text AS outstanding_poisha
       FROM sales_documents d
       JOIN parties p ON p.company_id = d.company_id AND p.id = d.party_id
       LEFT JOIN journals d_rev
         ON d_rev.company_id = d.company_id
        AND d_rev.id = d.reversal_journal_id
       LEFT JOIN (
         SELECT al.company_id, al.document_id,
                sum(al.amount_poisha) AS allocated_poisha,
                sum(al.write_off_poisha) AS write_off_poisha
           FROM sales_receipt_allocations al
           JOIN sales_receipts r
             ON r.company_id = al.company_id
            AND r.id = al.receipt_id
           LEFT JOIN journals r_rev
             ON r_rev.company_id = r.company_id
            AND r_rev.id = r.reversal_journal_id
          WHERE r.company_id = $1
            AND r.receipt_date <= $2::date
            AND al.allocation_date <= $2::date
            AND (r.status = 'POSTED' OR (r.status = 'REVERSED' AND r_rev.posting_date > $2::date))
          GROUP BY al.company_id, al.document_id
       ) a ON a.company_id = d.company_id AND a.document_id = d.id
       LEFT JOIN (
         SELECT caa_row.company_id, caa_row.document_id, sum(caa_row.amount_poisha) AS adv_allocated_poisha
           FROM customer_advance_allocations caa_row
           JOIN customer_advances ca
             ON ca.company_id = caa_row.company_id
            AND ca.id = caa_row.advance_id
          WHERE caa_row.company_id = $1
            AND ca.status <> 'REVERSED'
            AND caa_row.allocation_date <= $2::date
          GROUP BY caa_row.company_id, caa_row.document_id
       ) caa ON caa.company_id = d.company_id AND caa.document_id = d.id
       LEFT JOIN (
         SELECT cn.company_id, cn.original_document_id, sum(cn.gross_poisha) AS credited_poisha
           FROM sales_documents cn
           LEFT JOIN journals cn_rev
             ON cn_rev.company_id = cn.company_id
            AND cn_rev.id = cn.reversal_journal_id
          WHERE cn.company_id = $1
            AND cn.doc_type = 'CREDIT_NOTE'
            AND cn.doc_date <= $2::date
            AND (cn.status = 'POSTED' OR (cn.status = 'REVERSED' AND cn_rev.posting_date > $2::date))
          GROUP BY cn.company_id, cn.original_document_id
       ) c ON c.company_id = d.company_id AND c.original_document_id = d.id
      WHERE d.company_id = $1
        AND ${docTypeFilter}
        AND d.doc_date <= $2::date
        AND (d.status = 'POSTED' OR (d.status = 'REVERSED' AND d_rev.posting_date > $2::date))
        AND (d.gross_poisha - COALESCE(a.allocated_poisha, 0) - COALESCE(caa.adv_allocated_poisha, 0)
             - COALESCE(a.write_off_poisha, 0) - COALESCE(c.credited_poisha, 0)) ${outstandingOperator}${partyFilter}${branchFilter}
      ORDER BY ${orderByClause}`,
    params,
  );
  return result.rows;
}

export async function getArAgeing(
  database: Queryable,
  companyId: string,
  asOf: string,
  partyId?: string,
  branchId?: string | null,
): Promise<ArAgeingDto> {
  if (!isValidIsoDate(asOf)) throw new AppError(400, 'INVALID_DATE', 'Use a real ageing date in YYYY-MM-DD format.');
  const openRows = await queryDatedOpenInvoices(database, companyId, asOf, {
    ...(partyId ? { partyId } : {}),
    ...(branchId !== undefined ? { branchId } : {}),
    includeDebitNotes: true,
    includeNegativeOutstanding: true,
    orderBy: 'PARTY_DUE_DATE',
  });
  const creditsParams: unknown[] = [companyId, asOf];
  let creditPartyFilter = '';
  if (partyId) {
    creditsParams.push(partyId);
    creditPartyFilter = ` AND r.party_id = $${creditsParams.length}`;
  }
  if (branchId === 'UNASSIGNED') {
    creditPartyFilter += ' AND r.branch_id IS NULL';
  } else if (branchId) {
    creditsParams.push(branchId);
    creditPartyFilter += ` AND r.branch_id = $${creditsParams.length}`;
  }
  const credits = await database.query<{
    receipt_id: string;
    receipt_number: string;
    receipt_date: Date;
    party_id: string;
    party_code: string;
    party_name_en: string;
    unapplied_poisha: string;
  }>(
    `SELECT r.id AS receipt_id, r.receipt_number, r.receipt_date, r.party_id,
            p.code AS party_code, p.name_en AS party_name_en,
            ((r.amount_poisha + COALESCE(r.tds_deducted_poisha, 0) + COALESCE(r.vds_deducted_poisha, 0))
              - COALESCE(sum(al.amount_poisha), 0))::text AS unapplied_poisha
       FROM sales_receipts r
       JOIN parties p ON p.company_id = r.company_id AND p.id = r.party_id
       LEFT JOIN journals r_rev
         ON r_rev.company_id = r.company_id
        AND r_rev.id = r.reversal_journal_id
       LEFT JOIN (
         SELECT al.company_id, al.receipt_id, al.amount_poisha
           FROM sales_receipt_allocations al
           JOIN sales_documents sd
             ON sd.company_id = al.company_id
            AND sd.id = al.document_id
           LEFT JOIN journals sd_rev
             ON sd_rev.company_id = sd.company_id
            AND sd_rev.id = sd.reversal_journal_id
          WHERE al.company_id = $1
            AND al.allocation_date <= $2::date
            AND sd.doc_date <= $2::date
            AND (sd.status = 'POSTED' OR (sd.status = 'REVERSED' AND sd_rev.posting_date > $2::date))
       ) al
         ON al.company_id = r.company_id
        AND al.receipt_id = r.id
      WHERE r.company_id = $1
        AND r.receipt_date <= $2::date
        AND (r.status = 'POSTED' OR (r.status = 'REVERSED' AND r_rev.posting_date > $2::date))${creditPartyFilter}
      GROUP BY r.id, p.code, p.name_en
     HAVING ((r.amount_poisha + COALESCE(r.tds_deducted_poisha, 0) + COALESCE(r.vds_deducted_poisha, 0))
              - COALESCE(sum(al.amount_poisha), 0)) > 0
      ORDER BY r.receipt_date ASC`,
    creditsParams,
  );
  const rows: ArAgeingRowDto[] = openRows.map((row) => {
    const outstanding = BigInt(row.outstanding_poisha);
    const daysOverdue = daysBetween(formatDatabaseDate(row.due_date), asOf);
    return {
      documentId: row.document_id,
      documentNo: row.document_no,
      statutorySerial: row.statutory_serial,
      partyId: row.party_id,
      partyCode: row.party_code,
      partyNameEn: row.party_name_en,
      docDate: formatDatabaseDate(row.doc_date),
      dueDate: formatDatabaseDate(row.due_date),
      grossPoisha: row.gross_poisha,
      grossBdt: formatPoishaAsBdt(row.gross_poisha),
      allocatedPoisha: row.allocated_poisha,
      writeOffPoisha: row.write_off_poisha,
      creditedPoisha: row.credited_poisha,
      outstandingPoisha: row.outstanding_poisha,
      outstandingBdt: formatPoishaAsBdt(row.outstanding_poisha),
      daysOverdue,
      bucket: outstanding < 0n ? 'CREDIT' : bucketFor(daysOverdue),
    };
  });
  const totals: Record<ArBucket | 'CREDITS' | 'NET', string> = {
    CURRENT: '0',
    '1_30': '0',
    '31_60': '0',
    '61_90': '0',
    '91_180': '0',
    OVER_180: '0',
    CREDITS: '0',
    NET: '0',
  };
  let net = 0n;
  for (const row of rows) {
    const amount = BigInt(row.outstandingPoisha);
    net += amount;
    if (amount < 0n) {
      totals.CREDITS = (BigInt(totals.CREDITS) - amount).toString();
    } else if (row.bucket !== 'CREDIT') {
      totals[row.bucket] = (BigInt(totals[row.bucket]) + amount).toString();
    }
  }
  for (const credit of credits.rows) {
    const amount = BigInt(credit.unapplied_poisha);
    net -= amount;
    totals.CREDITS = (BigInt(totals.CREDITS) + amount).toString();
  }
  totals.NET = net.toString();
  if (partyId) {
    // A customer-filtered ageing view still has to prove the same scoped control account. Compute
    // the proof from the unfiltered schedule rather than comparing a filtered subledger to total GL.
    const global = await getArAgeing(database, companyId, asOf, undefined, branchId);
    return {
      asOf,
      currency: 'BDT',
      rows,
      credits: credits.rows.map((row) => ({
        receiptId: row.receipt_id,
        receiptNumber: row.receipt_number,
        receiptDate: formatDatabaseDate(row.receipt_date),
        partyId: row.party_id,
        partyCode: row.party_code,
        partyNameEn: row.party_name_en,
        unappliedPoisha: row.unapplied_poisha,
        unappliedBdt: formatPoishaAsBdt(row.unapplied_poisha),
      })),
      totals,
      proof: global.proof,
    };
  }
  const arAccount = await loadArControlAccount(database, companyId);
  const glValues: unknown[] = [companyId, arAccount.id, asOf];
  let glBranchFilter = '';
  if (branchId === 'UNASSIGNED') {
    glBranchFilter = 'AND j.branch_id IS NULL';
  } else if (branchId) {
    glValues.push(branchId);
    glBranchFilter = `AND j.branch_id = $${glValues.length}`;
  }
  const gl = await database.query<{ balance: string }>(
    `SELECT COALESCE(sum(l.debit_poisha - l.credit_poisha), 0)::text AS balance
       FROM journal_lines l
       JOIN journals j ON j.company_id = l.company_id AND j.id = l.journal_id
      WHERE l.company_id = $1 AND l.account_id = $2 AND j.posting_date <= $3::date
        AND j.status IN ('POSTED', 'REVERSED') ${glBranchFilter}`,
    glValues,
  );
  const glBalance = BigInt(gl.rows[0]?.balance ?? '0');
  const difference = net - glBalance;
  return {
    asOf,
    currency: 'BDT',
    rows,
    credits: credits.rows.map((row) => ({
      receiptId: row.receipt_id,
      receiptNumber: row.receipt_number,
      receiptDate: formatDatabaseDate(row.receipt_date),
      partyId: row.party_id,
      partyCode: row.party_code,
      partyNameEn: row.party_name_en,
      unappliedPoisha: row.unapplied_poisha,
      unappliedBdt: formatPoishaAsBdt(row.unapplied_poisha),
    })),
    totals,
    proof: {
      controlAccountId: arAccount.id,
      controlAccountCode: arAccount.code,
      controlAccountName: arAccount.nameEn,
      glBalancePoisha: glBalance.toString(),
      glBalanceBdt: formatPoishaAsBdt(glBalance),
      subledgerPoisha: net.toString(),
      subledgerBdt: formatPoishaAsBdt(net),
      differencePoisha: difference.toString(),
      differenceBdt: formatPoishaAsBdt(difference),
      agrees: difference === 0n,
    },
  };
}

export async function getCustomerStatement(
  database: Queryable,
  companyId: string,
  partyId: string,
  from: string,
  to: string,
): Promise<CustomerStatementDto> {
  if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to) {
    throw new AppError(400, 'INVALID_DATE', 'Choose a valid statement date range.');
  }
  const party = await database.query<{ id: string; code: string; name_en: string; name_bn: string | null }>(
    `SELECT id, code, name_en, name_bn FROM parties WHERE company_id = $1 AND id = $2`,
    [companyId, partyId],
  );
  const row = party.rows[0];
  if (!row) throw new AppError(404, 'SALES_PARTY_NOT_FOUND', 'Customer not found.');

  const before = await database.query<{
    invoices: string;
    invoice_reversals: string;
    credits: string;
    credit_reversals: string;
    receipts: string;
    receipt_reversals: string;
    write_offs: string;
    write_off_reversals: string;
    advance_allocations: string;
  }>(
    `SELECT
       COALESCE((SELECT sum(gross_poisha) FROM sales_documents
                  WHERE company_id = $1 AND party_id = $2 AND doc_type IN ('SALES_INVOICE', 'DEBIT_NOTE')
                    AND status IN ('POSTED', 'REVERSED') AND doc_date < $3::date), 0)::text AS invoices,
       COALESCE((SELECT sum(d.gross_poisha) FROM sales_documents d
                   JOIN journals rev_j ON rev_j.company_id = d.company_id AND rev_j.id = d.reversal_journal_id
                  WHERE d.company_id = $1 AND d.party_id = $2 AND d.doc_type IN ('SALES_INVOICE', 'DEBIT_NOTE')
                    AND d.status = 'REVERSED' AND rev_j.posting_date < $3::date), 0)::text AS invoice_reversals,
       COALESCE((SELECT sum(gross_poisha) FROM sales_documents
                  WHERE company_id = $1 AND party_id = $2 AND doc_type = 'CREDIT_NOTE'
                    AND status IN ('POSTED', 'REVERSED') AND doc_date < $3::date), 0)::text AS credits,
       COALESCE((SELECT sum(d.gross_poisha) FROM sales_documents d
                   JOIN journals rev_j ON rev_j.company_id = d.company_id AND rev_j.id = d.reversal_journal_id
                  WHERE d.company_id = $1 AND d.party_id = $2 AND d.doc_type = 'CREDIT_NOTE'
                    AND d.status = 'REVERSED' AND rev_j.posting_date < $3::date), 0)::text AS credit_reversals,
       COALESCE((SELECT sum(amount_poisha + COALESCE(tds_deducted_poisha, 0) + COALESCE(vds_deducted_poisha, 0))
                   FROM sales_receipts
                  WHERE company_id = $1 AND party_id = $2 AND status IN ('POSTED', 'REVERSED')
                    AND receipt_date < $3::date), 0)::text AS receipts,
       COALESCE((SELECT sum(r.amount_poisha + COALESCE(r.tds_deducted_poisha, 0) + COALESCE(r.vds_deducted_poisha, 0))
                   FROM sales_receipts r
                   JOIN journals rev_j ON rev_j.company_id = r.company_id AND rev_j.id = r.reversal_journal_id
                  WHERE r.company_id = $1 AND r.party_id = $2 AND r.status = 'REVERSED'
                    AND rev_j.posting_date < $3::date), 0)::text AS receipt_reversals,
       COALESCE((SELECT sum(al.write_off_poisha) FROM sales_receipt_allocations al
                  JOIN sales_receipts r ON r.company_id = al.company_id AND r.id = al.receipt_id
                 WHERE al.company_id = $1 AND r.party_id = $2 AND r.status IN ('POSTED', 'REVERSED')
                   AND r.receipt_date < $3::date), 0)::text AS write_offs,
       COALESCE((SELECT sum(al.write_off_poisha) FROM sales_receipt_allocations al
                  JOIN sales_receipts r ON r.company_id = al.company_id AND r.id = al.receipt_id
                  JOIN journals rev_j ON rev_j.company_id = r.company_id AND rev_j.id = r.reversal_journal_id
                 WHERE al.company_id = $1 AND r.party_id = $2 AND r.status = 'REVERSED'
                   AND rev_j.posting_date < $3::date), 0)::text AS write_off_reversals,
       COALESCE((SELECT sum(caa.amount_poisha) FROM customer_advance_allocations caa
                  JOIN customer_advances ca ON ca.company_id = caa.company_id AND ca.id = caa.advance_id
                 WHERE caa.company_id = $1 AND ca.party_id = $2 AND ca.status <> 'REVERSED'
                   AND caa.allocation_date < $3::date), 0)::text AS advance_allocations`,
    [companyId, partyId, from],
  );
  const opening =
    BigInt(before.rows[0]?.invoices ?? '0') -
    BigInt(before.rows[0]?.invoice_reversals ?? '0') -
    BigInt(before.rows[0]?.credits ?? '0') +
    BigInt(before.rows[0]?.credit_reversals ?? '0') -
    BigInt(before.rows[0]?.receipts ?? '0') +
    BigInt(before.rows[0]?.receipt_reversals ?? '0') -
    BigInt(before.rows[0]?.write_offs ?? '0') +
    BigInt(before.rows[0]?.write_off_reversals ?? '0') -
    BigInt(before.rows[0]?.advance_allocations ?? '0');

  const entries = await database.query<{
    id: string;
    entry_date: Date;
    kind: CustomerStatementLineDto['kind'];
    reference: string;
    memo: string;
    debit_poisha: string;
    credit_poisha: string;
    sort_order: number;
  }>(
    `SELECT d.id::text AS id, d.doc_date AS entry_date, d.doc_type AS kind,
            COALESCE(d.document_no, 'Draft') AS reference,
            CONCAT(CASE WHEN d.doc_type = 'DEBIT_NOTE' THEN 'Debit note ' ELSE 'Invoice for ' END, d.document_no) AS memo,
            d.gross_poisha::text AS debit_poisha, '0' AS credit_poisha, 1 AS sort_order
       FROM sales_documents d
      WHERE d.company_id = $1 AND d.party_id = $2 AND d.doc_type IN ('SALES_INVOICE', 'DEBIT_NOTE')
        AND d.status IN ('POSTED', 'REVERSED') AND d.doc_date BETWEEN $3::date AND $4::date
     UNION ALL
     SELECT d.id::text, d.doc_date, d.doc_type,
            COALESCE(d.document_no, 'Draft'),
            CONCAT('Credit note for ', COALESCE(d.original_document_no, '')),
            '0', d.gross_poisha::text, 2
       FROM sales_documents d
      WHERE d.company_id = $1 AND d.party_id = $2 AND d.doc_type = 'CREDIT_NOTE'
        AND d.status IN ('POSTED', 'REVERSED') AND d.doc_date BETWEEN $3::date AND $4::date
     UNION ALL
     SELECT r.id::text, r.receipt_date, 'RECEIPT', r.receipt_number,
            CONCAT('Customer receipt', CASE WHEN r.reference IS NULL THEN '' ELSE CONCAT(' · ', r.reference) END),
            '0', (r.amount_poisha + COALESCE(r.tds_deducted_poisha, 0) + COALESCE(r.vds_deducted_poisha, 0))::text, 3
       FROM sales_receipts r
      WHERE r.company_id = $1 AND r.party_id = $2 AND r.status IN ('POSTED', 'REVERSED')
        AND r.receipt_date BETWEEN $3::date AND $4::date
     UNION ALL
     SELECT CONCAT(r.id::text, ':write-off'), r.receipt_date, 'WRITE_OFF', r.receipt_number,
            CONCAT('Receivable write-off on ', r.receipt_number),
            '0', sum(al.write_off_poisha)::text, 4
       FROM sales_receipts r
       JOIN sales_receipt_allocations al ON al.company_id = r.company_id AND al.receipt_id = r.id
      WHERE r.company_id = $1 AND r.party_id = $2 AND r.status IN ('POSTED', 'REVERSED')
        AND r.receipt_date BETWEEN $3::date AND $4::date
      GROUP BY r.id
     HAVING sum(al.write_off_poisha) > 0
     UNION ALL
     SELECT caa.id::text, caa.allocation_date, 'ADVANCE_ALLOCATION', ca.advance_number,
            CONCAT('Customer advance applied to ', COALESCE(d.document_no, 'invoice')),
            '0', caa.amount_poisha::text, 5
       FROM customer_advance_allocations caa
       JOIN customer_advances ca ON ca.company_id = caa.company_id AND ca.id = caa.advance_id
       LEFT JOIN sales_documents d ON d.company_id = caa.company_id AND d.id = caa.document_id
      WHERE caa.company_id = $1 AND ca.party_id = $2 AND ca.status <> 'REVERSED'
        AND caa.allocation_date BETWEEN $3::date AND $4::date
     UNION ALL
     SELECT rev_j.id::text, rev_j.posting_date,
            CASE WHEN d.doc_type = 'DEBIT_NOTE' THEN 'DEBIT_NOTE_REVERSAL' ELSE 'SALES_INVOICE_REVERSAL' END,
            COALESCE(d.document_no, 'Draft'),
            CONCAT('Reversal of ', CASE WHEN d.doc_type = 'DEBIT_NOTE' THEN 'debit note ' ELSE 'invoice ' END, COALESCE(d.document_no, '')),
            '0', d.gross_poisha::text, 6
       FROM sales_documents d
       JOIN journals rev_j ON rev_j.company_id = d.company_id AND rev_j.id = d.reversal_journal_id
      WHERE d.company_id = $1 AND d.party_id = $2 AND d.doc_type IN ('SALES_INVOICE', 'DEBIT_NOTE')
        AND d.status = 'REVERSED' AND rev_j.posting_date BETWEEN $3::date AND $4::date
     UNION ALL
     SELECT rev_j.id::text, rev_j.posting_date, 'CREDIT_NOTE_REVERSAL',
            COALESCE(d.document_no, 'Draft'),
            CONCAT('Reversal of credit note ', COALESCE(d.document_no, '')),
            d.gross_poisha::text, '0', 7
       FROM sales_documents d
       JOIN journals rev_j ON rev_j.company_id = d.company_id AND rev_j.id = d.reversal_journal_id
      WHERE d.company_id = $1 AND d.party_id = $2 AND d.doc_type = 'CREDIT_NOTE'
        AND d.status = 'REVERSED' AND rev_j.posting_date BETWEEN $3::date AND $4::date
     UNION ALL
     SELECT rev_j.id::text, rev_j.posting_date, 'RECEIPT_REVERSAL', r.receipt_number,
            CONCAT('Reversal of customer receipt ', r.receipt_number),
            (r.amount_poisha + COALESCE(r.tds_deducted_poisha, 0) + COALESCE(r.vds_deducted_poisha, 0))::text, '0', 8
       FROM sales_receipts r
       JOIN journals rev_j ON rev_j.company_id = r.company_id AND rev_j.id = r.reversal_journal_id
      WHERE r.company_id = $1 AND r.party_id = $2 AND r.status = 'REVERSED'
        AND rev_j.posting_date BETWEEN $3::date AND $4::date
     UNION ALL
     SELECT CONCAT(rev_j.id::text, ':write-off'), rev_j.posting_date, 'WRITE_OFF_REVERSAL', r.receipt_number,
            CONCAT('Reversal of receivable write-off on ', r.receipt_number),
            sum(al.write_off_poisha)::text, '0', 9
       FROM sales_receipts r
       JOIN journals rev_j ON rev_j.company_id = r.company_id AND rev_j.id = r.reversal_journal_id
       JOIN sales_receipt_allocations al ON al.company_id = r.company_id AND al.receipt_id = r.id
      WHERE r.company_id = $1 AND r.party_id = $2 AND r.status = 'REVERSED'
        AND rev_j.posting_date BETWEEN $3::date AND $4::date
      GROUP BY r.id, rev_j.id, rev_j.posting_date
     HAVING sum(al.write_off_poisha) > 0
      ORDER BY entry_date ASC, sort_order ASC, reference ASC`,
    [companyId, partyId, from, to],
  );
  let balance = opening;
  let debits = 0n;
  let credits = 0n;
  const lines: CustomerStatementLineDto[] = entries.rows.map((entry) => {
    const debit = BigInt(entry.debit_poisha);
    const credit = BigInt(entry.credit_poisha);
    debits += debit;
    credits += credit;
    balance += debit - credit;
    return {
      id: entry.id,
      date: formatDatabaseDate(entry.entry_date),
      kind: entry.kind,
      reference: entry.reference,
      memo: entry.memo,
      debitPoisha: debit.toString(),
      debitBdt: formatPoishaAsBdt(debit),
      creditPoisha: credit.toString(),
      creditBdt: formatPoishaAsBdt(credit),
      balancePoisha: balance.toString(),
      balanceBdt: formatPoishaAsBdt(balance),
    };
  });
  return {
    partyId: row.id,
    partyCode: row.code,
    partyNameEn: row.name_en,
    partyNameBn: row.name_bn,
    from,
    to,
    openingPoisha: opening.toString(),
    openingBdt: formatPoishaAsBdt(opening),
    debitsPoisha: debits.toString(),
    creditsPoisha: credits.toString(),
    closingPoisha: balance.toString(),
    closingBdt: formatPoishaAsBdt(balance),
    lines,
  };
}

export async function getVatRegister(
  database: Queryable,
  companyId: string,
  from: string,
  to: string,
  branchId?: string | null,
): Promise<VatRegisterDto> {
  if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to) {
    throw new AppError(400, 'INVALID_DATE', 'Choose a valid VAT register date range.');
  }
  const values: unknown[] = [companyId, from, to];
  let branchFilter = '';
  if (branchId === 'UNASSIGNED') {
    branchFilter = 'AND d.branch_id IS NULL';
  } else if (branchId) {
    values.push(branchId);
    branchFilter = `AND d.branch_id = $${values.length}`;
  }
  const result = await database.query<{
    document_id: string;
    doc_type: 'SALES_INVOICE' | 'CREDIT_NOTE';
    document_no: string;
    statutory_serial: string | null;
    doc_date: Date;
    party_id: string;
    party_code: string;
    party_name_en: string;
    party_bin: string | null;
    line_no: number;
    description_en: string;
    tax_category: string;
    rate_bps: number;
    base_poisha: string;
    amount_poisha: string;
  }>(
    `SELECT d.id AS document_id, d.doc_type, d.document_no, d.statutory_serial, d.doc_date,
            d.party_id, p.code AS party_code, p.name_en AS party_name_en, p.bin AS party_bin,
            l.line_no, l.description_en, t.tax_category, t.rate_bps,
            t.base_poisha::text AS base_poisha, t.amount_poisha::text AS amount_poisha
       FROM sales_documents d
       JOIN parties p ON p.company_id = d.company_id AND p.id = d.party_id
       JOIN sales_document_taxes t ON t.company_id = d.company_id AND t.document_id = d.id
       JOIN sales_document_lines l ON l.company_id = t.company_id AND l.id = t.line_id
      WHERE d.company_id = $1 AND d.status = 'POSTED'
        AND d.doc_date BETWEEN $2::date AND $3::date ${branchFilter}
      ORDER BY d.doc_date ASC, d.doc_type ASC, d.document_no ASC, l.line_no ASC`,
    values,
  );
  let base = 0n;
  let vat = 0n;
  const rows: VatRegisterRowDto[] = result.rows.map((row) => {
    const sign = row.doc_type === 'CREDIT_NOTE' ? -1n : 1n;
    const rowBase = BigInt(row.base_poisha) * sign;
    const rowVat = BigInt(row.amount_poisha) * sign;
    base += rowBase;
    vat += rowVat;
    return {
      documentId: row.document_id,
      docType: row.doc_type,
      documentNo: row.document_no,
      statutorySerial: row.statutory_serial,
      docDate: formatDatabaseDate(row.doc_date),
      partyId: row.party_id,
      partyCode: row.party_code,
      partyNameEn: row.party_name_en,
      partyBin: row.party_bin,
      lineNo: row.line_no,
      description: row.description_en,
      taxCategory: row.tax_category,
      rateBps: row.rate_bps,
      basePoisha: rowBase.toString(),
      baseBdt: formatPoishaAsBdt(rowBase),
      vatPoisha: rowVat.toString(),
      vatBdt: formatPoishaAsBdt(rowVat),
    };
  });
  return {
    from,
    to,
    label: 'Internal register — draft, not filed',
    rows,
    totals: {
      basePoisha: base.toString(),
      baseBdt: formatPoishaAsBdt(base),
      vatPoisha: vat.toString(),
      vatBdt: formatPoishaAsBdt(vat),
    },
  };
}

export async function listOpenInvoices(
  database: Queryable,
  companyId: string,
  filters: { partyId?: string; asOf?: string } = {},
): Promise<OpenInvoiceDto[]> {
  const asOf = filters.asOf ?? new Date().toISOString().slice(0, 10);
  if (!isValidIsoDate(asOf)) throw new AppError(400, 'INVALID_DATE', 'Use a real open-item date.');
  const rows = await queryDatedOpenInvoices(database, companyId, asOf, {
    ...(filters.partyId ? { partyId: filters.partyId } : {}),
    includeDebitNotes: false,
    includeNegativeOutstanding: false,
    orderBy: 'DUE_DATE',
  });
  return rows.map((row) => ({
    documentId: row.document_id,
    documentNo: row.document_no,
    statutorySerial: row.statutory_serial,
    partyId: row.party_id,
    partyCode: row.party_code,
    partyNameEn: row.party_name_en,
    docDate: formatDatabaseDate(row.doc_date),
    dueDate: formatDatabaseDate(row.due_date),
    grossPoisha: row.gross_poisha,
    grossBdt: formatPoishaAsBdt(row.gross_poisha),
    outstandingPoisha: row.outstanding_poisha,
    outstandingBdt: formatPoishaAsBdt(row.outstanding_poisha),
  }));
}

export interface CustomerAdvanceDto {
  id: string;
  companyId: string;
  branchId: string | null;
  advanceNumber: string;
  advanceDate: string;
  partyId: string;
  partyCode: string;
  partyNameEn: string;
  partyNameBn: string | null;
  bankAccountId: string;
  bankAccountName: string;
  advanceAccountId: string;
  advanceAccountCode: string;
  advanceAccountName: string;
  grossAmountPoisha: string;
  grossAmountBdt: string;
  aitDeductedPoisha: string;
  aitDeductedBdt: string;
  vdsWithheldPoisha: string;
  vdsWithheldBdt: string;
  cashReceivedPoisha: string;
  cashReceivedBdt: string;
  allocatedPoisha: string;
  allocatedBdt: string;
  unallocatedPoisha: string;
  unallocatedBdt: string;
  reference: string | null;
  narrationEn: string;
  narrationBn: string | null;
  status: 'OPEN' | 'FULLY_APPLIED' | 'REVERSED';
  journalId: string | null;
  createdAt: string;
}

export interface CreateCustomerAdvanceInput {
  branchId?: string | null;
  advanceDate: string;
  partyId: string;
  bankAccountId: string;
  advanceAccountId?: string | null;
  grossAmount: string;
  aitDeducted?: string | null;
  vdsWithheld?: string | null;
  reference?: string | null;
  narrationEn: string;
  narrationBn?: string | null;
}

export interface AllocateCustomerAdvanceInput {
  documentId: string;
  allocationDate: string;
  amount: string;
}

interface CustomerAdvanceRow {
  id: string;
  company_id: string;
  branch_id: string | null;
  advance_number: string;
  advance_date: Date;
  party_id: string;
  party_code: string;
  party_name_en: string;
  party_name_bn: string | null;
  bank_account_id: string;
  bank_name: string;
  advance_account_id: string;
  advance_account_code: string;
  advance_account_name: string;
  gross_amount_poisha: string;
  ait_deducted_poisha: string;
  vds_withheld_poisha: string;
  cash_received_poisha: string;
  allocated_poisha: string;
  reference: string | null;
  narration_en: string;
  narration_bn: string | null;
  status: 'OPEN' | 'FULLY_APPLIED' | 'REVERSED';
  journal_id: string | null;
  created_at: Date;
}

function mapCustomerAdvance(row: CustomerAdvanceRow): CustomerAdvanceDto {
  const gross = BigInt(row.gross_amount_poisha);
  const ait = BigInt(row.ait_deducted_poisha);
  const vds = BigInt(row.vds_withheld_poisha);
  const cash = BigInt(row.cash_received_poisha);
  const allocated = BigInt(row.allocated_poisha);
  const unallocated = gross - allocated;
  return {
    id: row.id,
    companyId: row.company_id,
    branchId: row.branch_id,
    advanceNumber: row.advance_number,
    advanceDate: formatDatabaseDate(row.advance_date),
    partyId: row.party_id,
    partyCode: row.party_code,
    partyNameEn: row.party_name_en,
    partyNameBn: row.party_name_bn,
    bankAccountId: row.bank_account_id,
    bankAccountName: row.bank_name,
    advanceAccountId: row.advance_account_id,
    advanceAccountCode: row.advance_account_code,
    advanceAccountName: row.advance_account_name,
    grossAmountPoisha: gross.toString(),
    grossAmountBdt: formatPoishaAsBdt(gross),
    aitDeductedPoisha: ait.toString(),
    aitDeductedBdt: formatPoishaAsBdt(ait),
    vdsWithheldPoisha: vds.toString(),
    vdsWithheldBdt: formatPoishaAsBdt(vds),
    cashReceivedPoisha: cash.toString(),
    cashReceivedBdt: formatPoishaAsBdt(cash),
    allocatedPoisha: allocated.toString(),
    allocatedBdt: formatPoishaAsBdt(allocated),
    unallocatedPoisha: unallocated.toString(),
    unallocatedBdt: formatPoishaAsBdt(unallocated),
    reference: row.reference,
    narrationEn: row.narration_en,
    narrationBn: row.narration_bn,
    status: row.status,
    journalId: row.journal_id,
    createdAt: row.created_at.toISOString(),
  };
}

const CUSTOMER_ADVANCE_SELECT = `
  SELECT ca.id, ca.company_id, ca.branch_id, ca.advance_number, ca.advance_date,
         ca.party_id, p.code AS party_code, p.name_en AS party_name_en, p.name_bn AS party_name_bn,
         ca.bank_account_id, ba.name AS bank_name,
         ca.advance_account_id, acc.code AS advance_account_code, acc.name_en AS advance_account_name,
         ca.gross_amount_poisha::text AS gross_amount_poisha,
         ca.ait_deducted_poisha::text AS ait_deducted_poisha,
         ca.vds_withheld_poisha::text AS vds_withheld_poisha,
         ca.cash_received_poisha::text AS cash_received_poisha,
         ca.allocated_poisha::text AS allocated_poisha,
         ca.reference, ca.narration_en, ca.narration_bn,
         ca.status, ca.journal_id, ca.created_at
    FROM customer_advances ca
    JOIN parties p ON p.company_id = ca.company_id AND p.id = ca.party_id
    JOIN bank_accounts ba ON ba.company_id = ca.company_id AND ba.id = ca.bank_account_id
    JOIN accounts acc ON acc.company_id = ca.company_id AND acc.id = ca.advance_account_id
`;

export async function resolveCustomerAdvanceLiabilityAccount(
  client: Queryable,
  companyId: string,
  advanceAccountId?: string | null,
  actorUserId?: string | null,
): Promise<{ id: string; code: string; name_en: string }> {
  if (advanceAccountId) {
    const res = await client.query<{
      id: string;
      code: string;
      name_en: string;
      account_type: string;
      control_subledger: string;
      is_active: boolean;
    }>(
      `SELECT id, code, name_en, account_type, control_subledger, is_active
         FROM accounts
        WHERE company_id = $1 AND id = $2`,
      [companyId, advanceAccountId],
    );
    const acc = res.rows[0];
    if (
      !acc ||
      !acc.is_active ||
      acc.account_type !== 'LIABILITY' ||
      acc.control_subledger !== 'NONE' ||
      acc.code === '2150' ||
      acc.code === '2120' ||
      acc.code === '2000'
    ) {
      throw new AppError(
        400,
        'ADVANCE_ACCOUNT_INVALID',
        'Choose an active LIABILITY customer advance / unearned revenue account (2152 — never 2150 Reverse-Charge VAT Payable).',
      );
    }
    return { id: acc.id, code: acc.code, name_en: acc.name_en };
  }

  const byCode = await client.query<{ id: string; code: string; name_en: string }>(
    `SELECT id, code, name_en FROM accounts
      WHERE company_id = $1
        AND is_active = true
        AND account_type = 'LIABILITY'
        AND control_subledger = 'NONE'
        AND (code = '2152' OR name_en ILIKE '%Customer Advance%' OR name_en ILIKE '%Unearned%')
        AND code NOT IN ('2000', '2120', '2150')
      ORDER BY CASE WHEN code = '2152' THEN 0 ELSE 1 END, code ASC
      LIMIT 1`,
    [companyId],
  );
  if (byCode.rows[0]) return byCode.rows[0];

  const parentRes = await client.query<{ id: string }>(
    `SELECT id FROM accounts WHERE company_id = $1 AND code = '2000' LIMIT 1`,
    [companyId],
  );
  const parentId = parentRes.rows[0]?.id ?? null;
  const inserted = await client.query<{ id: string; code: string; name_en: string }>(
    `INSERT INTO accounts (
       company_id, code, name_en, name_bn, account_type, sub_category, ifrs_category,
       parent_id, control_subledger, currency, tax_mapping_json, is_active, created_by, updated_by
     ) VALUES ($1, '2152', 'Customer Advances & Unearned Deposits', 'গ্রাহক অগ্রিম ও অনার্জিত আমানত', 'LIABILITY', 'CURRENT_LIABILITY', 'NA_BALANCE_SHEET', $2, 'NONE', 'BDT', '{}'::jsonb, true, $3, $3)
     ON CONFLICT (company_id, code) DO NOTHING
     RETURNING id, code, name_en`,
    [companyId, parentId, actorUserId ?? null],
  );
  if (inserted.rows[0]) return inserted.rows[0];

  const reselect = await client.query<{ id: string; code: string; name_en: string }>(
    `SELECT id, code, name_en FROM accounts
      WHERE company_id = $1
        AND code = '2152'
        AND is_active = true
        AND account_type = 'LIABILITY'
        AND control_subledger = 'NONE'
      LIMIT 1`,
    [companyId],
  );
  if (reselect.rows[0]) return reselect.rows[0];

  throw new AppError(
    409,
    'ADVANCE_ACCOUNT_MISSING',
    'Configure an active customer advance liability account (2152 — never 2150 Reverse-Charge VAT Payable) before recording customer advances.',
  );
}

export async function listCustomerAdvances(
  database: Queryable,
  companyId: string,
  filters: { partyId?: string; status?: 'OPEN' | 'FULLY_APPLIED' | 'REVERSED' } = {},
): Promise<CustomerAdvanceDto[]> {
  const params: unknown[] = [companyId];
  const where = ['ca.company_id = $1'];
  if (filters.partyId) {
    params.push(filters.partyId);
    where.push(`ca.party_id = $${params.length}`);
  }
  if (filters.status) {
    params.push(filters.status);
    where.push(`ca.status = $${params.length}`);
  }
  const result = await database.query<CustomerAdvanceRow>(
    `${CUSTOMER_ADVANCE_SELECT} WHERE ${where.join(' AND ')} ORDER BY ca.advance_date DESC, ca.created_at DESC`,
    params,
  );
  return result.rows.map(mapCustomerAdvance);
}

export async function createCustomerAdvance(
  pool: Pool,
  input: SalesAuditContext & {
    companyId: string;
    advance: CreateCustomerAdvanceInput;
    idempotencyKey: string;
  },
): Promise<{ advance: CustomerAdvanceDto; replayed: boolean }> {
  if (!input.idempotencyKey || input.idempotencyKey.length > 200) {
    throw new AppError(400, 'IDEMPOTENCY_KEY_INVALID', 'A valid Idempotency-Key header is required.');
  }
  const { advance } = input;
  if (!isValidIsoDate(advance.advanceDate)) {
    throw new AppError(400, 'INVALID_DATE', 'Use a real advance date in YYYY-MM-DD format.');
  }
  const grossPoisha = parsePositiveMoney(advance.grossAmount, 'Gross advance amount');
  const aitPoisha = parseNonNegativeMoney(advance.aitDeducted ?? '0', 'AIT deducted');
  const vdsPoisha = parseNonNegativeMoney(advance.vdsWithheld ?? '0', 'VDS withheld');
  if (aitPoisha + vdsPoisha >= grossPoisha) {
    throw new AppError(
      400,
      'ADVANCE_WITHHOLDING_INVALID',
      'AIT and VDS deducted cannot exceed or equal the gross advance.',
    );
  }
  const cashReceivedPoisha = grossPoisha - aitPoisha - vdsPoisha;
  const narrationEn = advance.narrationEn?.trim() || 'Customer advance received';
  const reference = optionalText(advance.reference, 200, 'Reference');
  const narrationBn = optionalText(advance.narrationBn, 500, 'Bangla narration');

  return withTransaction(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `customer-adv:${input.companyId}:${input.idempotencyKey}`,
    ]);
    const existing = await client.query<{ id: string }>(
      `SELECT id FROM customer_advances WHERE company_id = $1 AND idempotency_key = $2 LIMIT 1`,
      [input.companyId, input.idempotencyKey],
    );
    if (existing.rows[0]) {
      const row = await client.query<CustomerAdvanceRow>(
        `${CUSTOMER_ADVANCE_SELECT} WHERE ca.company_id = $1 AND ca.id = $2`,
        [input.companyId, existing.rows[0].id],
      );
      const prior = mapCustomerAdvance(row.rows[0]!);
      const incomingHash = computeCustomerAdvanceFingerprint({
        advanceDate: advance.advanceDate,
        partyId: advance.partyId,
        branchId: advance.branchId ?? null,
        bankAccountId: advance.bankAccountId,
        advanceAccountId: advance.advanceAccountId ?? prior.advanceAccountId,
        grossAmountPoisha: grossPoisha.toString(),
        aitDeductedPoisha: aitPoisha.toString(),
        vdsWithheldPoisha: vdsPoisha.toString(),
        reference,
        narrationEn,
        narrationBn,
      });
      const priorHash = computeCustomerAdvanceFingerprint({
        advanceDate: prior.advanceDate,
        partyId: prior.partyId,
        branchId: prior.branchId,
        bankAccountId: prior.bankAccountId,
        advanceAccountId: prior.advanceAccountId,
        grossAmountPoisha: prior.grossAmountPoisha,
        aitDeductedPoisha: prior.aitDeductedPoisha,
        vdsWithheldPoisha: prior.vdsWithheldPoisha,
        reference: prior.reference,
        narrationEn: prior.narrationEn,
        narrationBn: prior.narrationBn,
      });
      if (incomingHash !== priorHash) {
        throw new AppError(
          409,
          'IDEMPOTENCY_KEY_CONFLICT',
          'That Idempotency-Key was already used for a different customer advance payload.',
          { advanceId: prior.id, advanceNumber: prior.advanceNumber },
        );
      }
      return { advance: prior, replayed: true };
    }

    const partyRes = await client.query<{ id: string; code: string; name_en: string; type: string; status: string }>(
      `SELECT id, code, name_en, type, status FROM parties WHERE company_id = $1 AND id = $2`,
      [input.companyId, advance.partyId],
    );
    const party = partyRes.rows[0];
    if (!party || party.status !== 'ACTIVE' || (party.type !== 'CUSTOMER' && party.type !== 'BOTH')) {
      throw new AppError(400, 'CUSTOMER_NOT_FOUND', 'Choose an active customer.');
    }

    const bank = await loadBankAccount(client, input.companyId, advance.bankAccountId);
    const advanceAcc = await resolveCustomerAdvanceLiabilityAccount(
      client,
      input.companyId,
      advance.advanceAccountId,
      input.actorUserId,
    );

    const period = await resolvePeriodForNumbering(client, input.companyId, advance.advanceDate);
    const advanceNumber = await allocateSalesNumber(
      client,
      input.companyId,
      period.fiscal_year_id,
      period.fiscal_start,
      'CUSTOMER_ADVANCE',
    );

    const journalLines: JournalLineInput[] = [
      {
        accountId: bank.gl_account_id,
        debit: formatPoishaAsBdt(cashReceivedPoisha),
        credit: '0',
        partyReference: party.code,
        partyName: party.name_en,
        memo: `Cash received on customer advance ${advanceNumber}`,
      },
    ];
    if (aitPoisha > 0n) {
      const aitAccountId = await resolveWithholdingOffsetAccount(
        client,
        input.companyId,
        ['1150', '1145', '1160'],
        'ASSET',
      );
      journalLines.push({
        accountId: aitAccountId,
        debit: formatPoishaAsBdt(aitPoisha),
        credit: '0',
        partyReference: party.code,
        partyName: party.name_en,
        memo: `AIT deducted at source on ${advanceNumber}`,
      });
    }
    if (vdsPoisha > 0n) {
      const vdsOffsetAccountId = await resolveWithholdingOffsetAccount(
        client,
        input.companyId,
        ['1125', '1145', '1140'],
        'ASSET',
      );
      journalLines.push({
        accountId: vdsOffsetAccountId,
        debit: formatPoishaAsBdt(vdsPoisha),
        credit: '0',
        partyReference: party.code,
        partyName: party.name_en,
        memo: `VDS withheld on ${advanceNumber}`,
      });
    }
    journalLines.push({
      accountId: advanceAcc.id,
      debit: '0',
      credit: formatPoishaAsBdt(grossPoisha),
      partyReference: party.code,
      partyName: party.name_en,
      memo: narrationEn,
    });

    const advanceId = randomUUID();
    const journal = await postSystemJournalWithinTransaction(client, {
      organisationId: input.organisationId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      companyId: input.companyId,
      branchId: advance.branchId ?? null,
      date: advance.advanceDate,
      narration: `${narrationEn} (${advanceNumber} — ${party.name_en})`,
      sourceModule: 'SALES',
      sourceDocId: advanceId,
      sourceDocRef: advanceNumber,
      idempotencyKey: `CUST-ADV:${advanceId}`,
      lines: journalLines,
    });

    await client.query(
      `INSERT INTO customer_advances (
         id, company_id, branch_id, advance_number, advance_date, party_id,
         bank_account_id, advance_account_id, gross_amount_poisha, ait_deducted_poisha,
         vds_withheld_poisha, cash_received_poisha, allocated_poisha, reference,
         narration_en, narration_bn, status, journal_id, idempotency_key, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,0,$13,$14,$15,'OPEN',$16,$17,$18)`,
      [
        advanceId,
        input.companyId,
        advance.branchId ?? null,
        advanceNumber,
        advance.advanceDate,
        party.id,
        bank.id,
        advanceAcc.id,
        grossPoisha.toString(),
        aitPoisha.toString(),
        vdsPoisha.toString(),
        cashReceivedPoisha.toString(),
        reference,
        narrationEn,
        narrationBn,
        journal.id,
        input.idempotencyKey,
        input.actorUserId,
      ],
    );

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'sales.customer_advance.created',
      entityType: 'customer_advance',
      entityId: advanceId,
      after: {
        advanceNumber,
        partyId: party.id,
        grossAmountPoisha: grossPoisha.toString(),
        aitDeductedPoisha: aitPoisha.toString(),
        vdsWithheldPoisha: vdsPoisha.toString(),
        cashReceivedPoisha: cashReceivedPoisha.toString(),
        journalId: journal.id,
      },
      reason: narrationEn,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    const loaded = await client.query<CustomerAdvanceRow>(
      `${CUSTOMER_ADVANCE_SELECT} WHERE ca.company_id = $1 AND ca.id = $2`,
      [input.companyId, advanceId],
    );
    return { advance: mapCustomerAdvance(loaded.rows[0]!), replayed: false };
  });
}

export async function allocateCustomerAdvanceToInvoice(
  pool: Pool,
  input: SalesAuditContext & {
    companyId: string;
    advanceId: string;
    allocation: AllocateCustomerAdvanceInput;
    idempotencyKey: string;
  },
): Promise<{ advance: CustomerAdvanceDto; journalId: string; replayed: boolean }> {
  if (!input.idempotencyKey || input.idempotencyKey.length > 200) {
    throw new AppError(400, 'IDEMPOTENCY_KEY_INVALID', 'A valid Idempotency-Key header is required.');
  }
  const { allocation } = input;
  if (!isValidIsoDate(allocation.allocationDate)) {
    throw new AppError(400, 'INVALID_DATE', 'Use a real allocation date in YYYY-MM-DD format.');
  }
  const amountPoisha = parsePositiveMoney(allocation.amount, 'Allocation amount');

  return withTransaction(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `customer-adv-alloc:${input.companyId}:${input.idempotencyKey}`,
    ]);
    const existing = await client.query<{
      advance_id: string;
      document_id: string;
      allocation_date: Date;
      amount_poisha: string;
      journal_id: string;
    }>(
      `SELECT advance_id, document_id, allocation_date, amount_poisha::text AS amount_poisha, journal_id
         FROM customer_advance_allocations
        WHERE company_id = $1 AND idempotency_key = $2 LIMIT 1`,
      [input.companyId, input.idempotencyKey],
    );
    if (existing.rows[0]) {
      const priorAlloc = existing.rows[0];
      if (
        priorAlloc.advance_id !== input.advanceId ||
        priorAlloc.document_id !== allocation.documentId ||
        formatDatabaseDate(priorAlloc.allocation_date) !== allocation.allocationDate ||
        priorAlloc.amount_poisha !== amountPoisha.toString()
      ) {
        throw new AppError(
          409,
          'IDEMPOTENCY_KEY_CONFLICT',
          'That Idempotency-Key was already used for a different customer advance allocation payload.',
          { advanceId: priorAlloc.advance_id },
        );
      }
      const advRow = await client.query<CustomerAdvanceRow>(
        `${CUSTOMER_ADVANCE_SELECT} WHERE ca.company_id = $1 AND ca.id = $2`,
        [input.companyId, priorAlloc.advance_id],
      );
      return {
        advance: mapCustomerAdvance(advRow.rows[0]!),
        journalId: priorAlloc.journal_id,
        replayed: true,
      };
    }

    const advRes = await client.query<CustomerAdvanceRow>(
      `${CUSTOMER_ADVANCE_SELECT} WHERE ca.company_id = $1 AND ca.id = $2 FOR UPDATE OF ca`,
      [input.companyId, input.advanceId],
    );
    const adv = advRes.rows[0];
    if (!adv) throw new AppError(404, 'CUSTOMER_ADVANCE_NOT_FOUND', 'Customer advance not found.');
    if (adv.status !== 'OPEN') {
      throw new AppError(
        409,
        'CUSTOMER_ADVANCE_NOT_OPEN',
        `Customer advance is ${adv.status} and cannot be allocated.`,
      );
    }
    const unallocatedPoisha = BigInt(adv.gross_amount_poisha) - BigInt(adv.allocated_poisha);
    if (amountPoisha > unallocatedPoisha) {
      throw new AppError(
        409,
        'CUSTOMER_ADVANCE_INSUFFICIENT',
        `Allocation (${formatPoishaAsBdt(amountPoisha)} BDT) exceeds unallocated advance balance (${formatPoishaAsBdt(unallocatedPoisha)} BDT).`,
      );
    }

    await lockInvoices(client, input.companyId, adv.party_id, [allocation.documentId]);
    const openMap = await loadOpenAmounts(client, input.companyId, [allocation.documentId]);
    const openPoisha = openMap.get(allocation.documentId) ?? 0n;
    if (amountPoisha > openPoisha) {
      throw new AppError(
        409,
        'INVOICE_OPEN_EXCEEDED',
        `Allocation (${formatPoishaAsBdt(amountPoisha)} BDT) exceeds open invoice amount (${formatPoishaAsBdt(openPoisha)} BDT).`,
      );
    }

    const arControl = await loadArControlAccount(client, input.companyId);
    const allocId = randomUUID();
    const journal = await postSystemJournalWithinTransaction(client, {
      organisationId: input.organisationId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      companyId: input.companyId,
      branchId: adv.branch_id,
      date: allocation.allocationDate,
      narration: `Customer advance ${adv.advance_number} applied to invoice — ${adv.party_name_en}`,
      sourceModule: 'SALES',
      sourceDocId: allocId,
      sourceDocRef: adv.advance_number,
      idempotencyKey: `CUST-ADV-ALLOC:${allocId}`,
      lines: [
        {
          accountId: adv.advance_account_id,
          debit: formatPoishaAsBdt(amountPoisha),
          credit: '0',
          partyReference: adv.party_code,
          partyName: adv.party_name_en,
          memo: `Advance ${adv.advance_number} knocked off against invoice`,
        },
        {
          accountId: arControl.id,
          debit: '0',
          credit: formatPoishaAsBdt(amountPoisha),
          partyReference: adv.party_code,
          partyName: adv.party_name_en,
          memo: `AR reduced by customer advance ${adv.advance_number}`,
        },
      ],
    });

    const newAllocated = BigInt(adv.allocated_poisha) + amountPoisha;
    const newStatus = newAllocated >= BigInt(adv.gross_amount_poisha) ? 'FULLY_APPLIED' : 'OPEN';
    await client.query(
      `UPDATE customer_advances SET allocated_poisha = $3, status = $4 WHERE company_id = $1 AND id = $2`,
      [input.companyId, adv.id, newAllocated.toString(), newStatus],
    );

    await client.query(
      `INSERT INTO customer_advance_allocations (
         id, company_id, advance_id, document_id, allocation_date, amount_poisha, journal_id, idempotency_key, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        allocId,
        input.companyId,
        adv.id,
        allocation.documentId,
        allocation.allocationDate,
        amountPoisha.toString(),
        journal.id,
        input.idempotencyKey,
        input.actorUserId,
      ],
    );

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'sales.customer_advance.allocated',
      entityType: 'customer_advance',
      entityId: adv.id,
      after: {
        allocationId: allocId,
        documentId: allocation.documentId,
        amountPoisha: amountPoisha.toString(),
        newAllocatedPoisha: newAllocated.toString(),
        status: newStatus,
        journalId: journal.id,
      },
      reason: `Applied ${formatPoishaAsBdt(amountPoisha)} BDT from ${adv.advance_number} to invoice`,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    const updated = await client.query<CustomerAdvanceRow>(
      `${CUSTOMER_ADVANCE_SELECT} WHERE ca.company_id = $1 AND ca.id = $2`,
      [input.companyId, adv.id],
    );
    return { advance: mapCustomerAdvance(updated.rows[0]!), journalId: journal.id, replayed: false };
  });
}
