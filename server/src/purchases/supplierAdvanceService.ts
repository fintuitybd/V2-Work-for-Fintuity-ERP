import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { assertIdempotentPayloadMatch } from '../idempotency.ts';
import { writeAuditEvent } from '../auth/audit.ts';
import { withTransaction } from '../db/transaction.ts';
import { formatDatabaseDate, isValidIsoDate } from '../company/dates.ts';
import { formatPoishaAsBdt, parseBdtToPoisha } from '../company/money.ts';
import { getCompanySettings } from '../company/settingsService.ts';
import { postSystemJournalWithinTransaction, type JournalLineInput } from '../ledger/ledgerService.ts';
import { allocatePurchaseNumber, resolvePurchasePeriod, type PurchaseAuditContext } from './purchaseService.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

export interface SupplierAdvanceAllocationDto {
  id: string;
  advanceId: string;
  documentId: string;
  documentNo: string | null;
  supplierInvoiceNo: string;
  allocationDate: string;
  amountPoisha: string;
  amountBdt: string;
  journalId: string | null;
  createdAt: string;
}

export interface SupplierAdvanceDto {
  id: string;
  companyId: string;
  branchId: string | null;
  advanceNumber: string;
  advanceDate: string;
  partyId: string;
  partyCode: string;
  partyNameEn: string;
  bankAccountId: string;
  bankAccountName: string;
  advanceAccountId: string;
  advanceAccountCode: string;
  advanceAccountName: string;
  grossAmountPoisha: string;
  grossAmountBdt: string;
  tdsPoisha: string;
  tdsBdt: string;
  cashPaidPoisha: string;
  cashPaidBdt: string;
  allocatedPoisha: string;
  allocatedBdt: string;
  unappliedPoisha: string;
  unappliedBdt: string;
  tdsNature: string;
  reference: string | null;
  narrationEn: string;
  narrationBn: string | null;
  status: 'OPEN' | 'FULLY_APPLIED' | 'REVERSED';
  journalId: string | null;
  createdAt: string;
  allocations: SupplierAdvanceAllocationDto[];
}

export interface CreateSupplierAdvanceInput extends PurchaseAuditContext {
  companyId: string;
  idempotencyKey: string;
  advanceDate: string;
  partyId: string;
  branchId?: string | null;
  bankAccountId: string;
  advanceAccountId?: string | null;
  grossAmountBdt: string;
  tdsBdt?: string | null;
  tdsPayableAccountId?: string | null;
  tdsNature?: string | null;
  reference?: string | null;
  narrationEn: string;
  narrationBn?: string | null;
  canApproveHighValue?: boolean;
}

export interface ApplySupplierAdvanceInput extends PurchaseAuditContext {
  companyId: string;
  advanceId: string;
  documentId: string;
  allocationDate: string;
  amountBdt: string;
  idempotencyKey: string;
}

/**
 * Pure helper: validates and computes a supplier advance knock-off against an open purchase bill.
 */
export function computeSupplierAdvanceKnockOff(input: {
  advanceGrossPoisha: bigint;
  advanceAllocatedPoisha: bigint;
  billGrossPoisha: bigint;
  billAllocatedPoisha: bigint;
  requestedKnockOffPoisha: bigint;
}): {
  unappliedBeforePoisha: bigint;
  unappliedAfterPoisha: bigint;
  newAdvanceAllocatedPoisha: bigint;
  billOpenBeforePoisha: bigint;
  billOpenAfterPoisha: bigint;
  nextAdvanceStatus: 'OPEN' | 'FULLY_APPLIED';
} {
  if (input.requestedKnockOffPoisha <= 0n) {
    throw new AppError(400, 'ADVANCE_KNOCKOFF_INVALID', 'Knock-off amount must be greater than zero.');
  }
  const unappliedBeforePoisha = input.advanceGrossPoisha - input.advanceAllocatedPoisha;
  if (input.requestedKnockOffPoisha > unappliedBeforePoisha) {
    throw new AppError(
      409,
      'ADVANCE_KNOCKOFF_EXCEEDS_UNAPPLIED',
      'Knock-off amount exceeds the unapplied supplier advance balance.',
    );
  }
  const billOpenBeforePoisha = input.billGrossPoisha - input.billAllocatedPoisha;
  if (input.requestedKnockOffPoisha > billOpenBeforePoisha) {
    throw new AppError(
      409,
      'ADVANCE_KNOCKOFF_EXCEEDS_BILL_OPEN',
      'Knock-off amount exceeds the open payable balance of the supplier bill.',
    );
  }
  const newAdvanceAllocatedPoisha = input.advanceAllocatedPoisha + input.requestedKnockOffPoisha;
  const unappliedAfterPoisha = input.advanceGrossPoisha - newAdvanceAllocatedPoisha;
  const billOpenAfterPoisha = billOpenBeforePoisha - input.requestedKnockOffPoisha;
  const nextAdvanceStatus = unappliedAfterPoisha === 0n ? 'FULLY_APPLIED' : 'OPEN';
  return {
    unappliedBeforePoisha,
    unappliedAfterPoisha,
    newAdvanceAllocatedPoisha,
    billOpenBeforePoisha,
    billOpenAfterPoisha,
    nextAdvanceStatus,
  };
}

interface AdvanceRow {
  id: string;
  company_id: string;
  branch_id: string | null;
  advance_number: string;
  advance_date: Date;
  party_id: string;
  party_code: string;
  party_name_en: string;
  bank_account_id: string;
  bank_name: string;
  advance_account_id: string;
  advance_account_code: string;
  advance_account_name: string;
  gross_amount_poisha: string;
  tds_poisha: string;
  cash_paid_poisha: string;
  allocated_poisha: string;
  tds_nature: string;
  reference: string | null;
  narration_en: string;
  narration_bn: string | null;
  status: 'OPEN' | 'FULLY_APPLIED' | 'REVERSED';
  journal_id: string | null;
  created_at: Date;
}

async function mapAdvances(database: Queryable, companyId: string, rows: AdvanceRow[]): Promise<SupplierAdvanceDto[]> {
  if (rows.length === 0) return [];
  const advanceIds = rows.map((r) => r.id);
  const allocRes = await database.query<{
    id: string;
    advance_id: string;
    document_id: string;
    document_no: string | null;
    supplier_invoice_no: string;
    allocation_date: Date;
    amount_poisha: string;
    journal_id: string | null;
    created_at: Date;
  }>(
    `SELECT saa.id, saa.advance_id, saa.document_id, d.document_no, d.supplier_invoice_no,
            saa.allocation_date, saa.amount_poisha::text AS amount_poisha, saa.journal_id, saa.created_at
       FROM supplier_advance_allocations saa
       JOIN purchase_documents d ON d.company_id = saa.company_id AND d.id = saa.document_id
      WHERE saa.company_id = $1 AND saa.advance_id = ANY($2::uuid[])
      ORDER BY saa.allocation_date DESC, saa.created_at DESC`,
    [companyId, advanceIds],
  );
  const byAdvance = new Map<string, SupplierAdvanceAllocationDto[]>();
  for (const al of allocRes.rows) {
    const list = byAdvance.get(al.advance_id) ?? [];
    list.push({
      id: al.id,
      advanceId: al.advance_id,
      documentId: al.document_id,
      documentNo: al.document_no,
      supplierInvoiceNo: al.supplier_invoice_no,
      allocationDate: formatDatabaseDate(al.allocation_date),
      amountPoisha: al.amount_poisha,
      amountBdt: formatPoishaAsBdt(al.amount_poisha),
      journalId: al.journal_id,
      createdAt: al.created_at.toISOString(),
    });
    byAdvance.set(al.advance_id, list);
  }

  return rows.map((row) => {
    const gross = BigInt(row.gross_amount_poisha);
    const tds = BigInt(row.tds_poisha);
    const cash = BigInt(row.cash_paid_poisha);
    const allocated = BigInt(row.allocated_poisha);
    const unapplied = gross > allocated ? gross - allocated : 0n;
    return {
      id: row.id,
      companyId: row.company_id,
      branchId: row.branch_id,
      advanceNumber: row.advance_number,
      advanceDate: formatDatabaseDate(row.advance_date),
      partyId: row.party_id,
      partyCode: row.party_code,
      partyNameEn: row.party_name_en,
      bankAccountId: row.bank_account_id,
      bankAccountName: row.bank_name,
      advanceAccountId: row.advance_account_id,
      advanceAccountCode: row.advance_account_code,
      advanceAccountName: row.advance_account_name,
      grossAmountPoisha: gross.toString(),
      grossAmountBdt: formatPoishaAsBdt(gross),
      tdsPoisha: tds.toString(),
      tdsBdt: formatPoishaAsBdt(tds),
      cashPaidPoisha: cash.toString(),
      cashPaidBdt: formatPoishaAsBdt(cash),
      allocatedPoisha: allocated.toString(),
      allocatedBdt: formatPoishaAsBdt(allocated),
      unappliedPoisha: unapplied.toString(),
      unappliedBdt: formatPoishaAsBdt(unapplied),
      tdsNature: row.tds_nature,
      reference: row.reference,
      narrationEn: row.narration_en,
      narrationBn: row.narration_bn,
      status: row.status,
      journalId: row.journal_id,
      createdAt: row.created_at.toISOString(),
      allocations: byAdvance.get(row.id) ?? [],
    };
  });
}

export async function listSupplierAdvances(
  database: Queryable,
  companyId: string,
  filters: { partyId?: string; status?: 'OPEN' | 'FULLY_APPLIED' | 'REVERSED' } = {},
): Promise<{ advances: SupplierAdvanceDto[] }> {
  const params: unknown[] = [companyId];
  const where = ['sa.company_id = $1'];
  if (filters.partyId) {
    params.push(filters.partyId);
    where.push(`sa.party_id = $${params.length}`);
  }
  if (filters.status) {
    params.push(filters.status);
    where.push(`sa.status = $${params.length}`);
  }
  const result = await database.query<AdvanceRow>(
    `SELECT sa.id, sa.company_id, sa.branch_id, sa.advance_number, sa.advance_date,
            sa.party_id, p.code AS party_code, p.name_en AS party_name_en,
            sa.bank_account_id, ba.name AS bank_name,
            sa.advance_account_id, a.code AS advance_account_code, a.name_en AS advance_account_name,
            sa.gross_amount_poisha::text AS gross_amount_poisha,
            sa.tds_poisha::text AS tds_poisha,
            sa.cash_paid_poisha::text AS cash_paid_poisha,
            sa.allocated_poisha::text AS allocated_poisha,
            sa.tds_nature, sa.reference, sa.narration_en, sa.narration_bn, sa.status,
            sa.journal_id, sa.created_at
       FROM supplier_advances sa
       JOIN parties p ON p.company_id = sa.company_id AND p.id = sa.party_id
       JOIN bank_accounts ba ON ba.company_id = sa.company_id AND ba.id = sa.bank_account_id
       JOIN accounts a ON a.company_id = sa.company_id AND a.id = sa.advance_account_id
      WHERE ${where.join(' AND ')}
      ORDER BY sa.advance_date DESC, sa.created_at DESC`,
    params,
  );
  return { advances: await mapAdvances(database, companyId, result.rows) };
}

async function resolveSupplierAdvanceAccount(
  client: PoolClient,
  companyId: string,
  advanceAccountId?: string | null,
): Promise<{ id: string; code: string; name_en: string }> {
  if (advanceAccountId) {
    const res = await client.query<{
      id: string;
      code: string;
      name_en: string;
      account_type: string;
      is_active: boolean;
    }>(`SELECT id, code, name_en, account_type, is_active FROM accounts WHERE company_id = $1 AND id = $2`, [
      companyId,
      advanceAccountId,
    ]);
    const acc = res.rows[0];
    if (!acc || !acc.is_active || acc.account_type !== 'ASSET' || acc.code === '1140') {
      throw new AppError(
        400,
        'INVALID_ADVANCE_ACCOUNT',
        'Select an active Advance to Suppliers asset account (1160 — never 1140 Input VAT).',
      );
    }
    return acc;
  }
  const fallback = await client.query<{ id: string; code: string; name_en: string }>(
    `SELECT id, code, name_en FROM accounts
      WHERE company_id = $1 AND is_active = true AND account_type = 'ASSET' AND control_subledger = 'NONE'
        AND code <> '1140'
        AND (
          code = '1160'
          OR name_en ILIKE '%Advance to Supplier%'
          OR name_en ILIKE '%Supplier Advance%'
          OR name_en ILIKE '%Prepaid%'
        )
      ORDER BY CASE WHEN code = '1160' THEN 0 ELSE 1 END, code ASC
      LIMIT 1`,
    [companyId],
  );
  if (fallback.rows[0]) return fallback.rows[0];
  throw new AppError(409, 'ADVANCE_ACCOUNT_NOT_FOUND', 'Select an active Advance to Suppliers asset account (1160).');
}

function computeSupplierAdvanceFingerprint(payload: {
  advanceDate: string;
  partyId: string;
  branchId: string | null;
  bankAccountId: string;
  advanceAccountId: string | null;
  grossAmountPoisha: string;
  tdsPoisha: string;
  tdsPayableAccountId: string | null;
  tdsNature: string;
  reference: string | null;
  narrationEn: string;
  narrationBn: string | null;
}): string {
  const canonical = JSON.stringify({
    advanceDate: payload.advanceDate,
    partyId: payload.partyId,
    branchId: payload.branchId ?? null,
    bankAccountId: payload.bankAccountId,
    advanceAccountId: payload.advanceAccountId ?? null,
    grossAmountPoisha: payload.grossAmountPoisha,
    tdsPoisha: payload.tdsPoisha,
    tdsPayableAccountId: payload.tdsPayableAccountId ?? null,
    tdsNature: payload.tdsNature,
    reference: payload.reference ?? null,
    narrationEn: payload.narrationEn,
    narrationBn: payload.narrationBn ?? null,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export async function createSupplierAdvance(
  pool: Pool,
  input: CreateSupplierAdvanceInput,
): Promise<{ advance: SupplierAdvanceDto; replayed: boolean }> {
  if (!input.idempotencyKey || input.idempotencyKey.length > 200) {
    throw new AppError(400, 'IDEMPOTENCY_KEY_INVALID', 'A valid Idempotency-Key header is required.');
  }
  if (!isValidIsoDate(input.advanceDate)) {
    throw new AppError(400, 'INVALID_DATE', 'Use a real advance date in YYYY-MM-DD format.');
  }
  const grossPoisha = parseBdtToPoisha(input.grossAmountBdt);
  if (!grossPoisha || grossPoisha <= 0n) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Gross advance amount must be a positive BDT figure.');
  }
  const tdsPoisha = input.tdsBdt?.trim() ? (parseBdtToPoisha(input.tdsBdt.trim()) ?? 0n) : 0n;
  if (tdsPoisha < 0n || tdsPoisha >= grossPoisha) {
    throw new AppError(
      400,
      'INVALID_TDS_AMOUNT',
      'TDS withheld on advance must be non-negative and less than gross advance.',
    );
  }
  const cashPaidPoisha = grossPoisha - tdsPoisha;
  const normalizedAdvanceAccountId = input.advanceAccountId?.trim() || null;
  const normalizedTdsPayableAccountId = input.tdsPayableAccountId?.trim() || null;
  const normalizedTdsNature = input.tdsNature?.trim() || 'NONE';
  const normalizedReference = input.reference?.trim() || null;
  const normalizedNarrationEn = input.narrationEn.trim();
  const normalizedNarrationBn = input.narrationBn?.trim() || null;
  const incomingHash = computeSupplierAdvanceFingerprint({
    advanceDate: input.advanceDate,
    partyId: input.partyId,
    branchId: input.branchId ?? null,
    bankAccountId: input.bankAccountId,
    advanceAccountId: normalizedAdvanceAccountId,
    grossAmountPoisha: grossPoisha.toString(),
    tdsPoisha: tdsPoisha.toString(),
    tdsPayableAccountId: normalizedTdsPayableAccountId,
    tdsNature: normalizedTdsNature,
    reference: normalizedReference,
    narrationEn: normalizedNarrationEn,
    narrationBn: normalizedNarrationBn,
  });

  return withTransaction(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `supplier-adv:${input.companyId}:${input.idempotencyKey}`,
    ]);
    const existing = await client.query<{ id: string; idempotency_request_hash: string | null }>(
      `SELECT id, idempotency_request_hash
         FROM supplier_advances
        WHERE company_id = $1 AND idempotency_key = $2
        LIMIT 1`,
      [input.companyId, input.idempotencyKey],
    );
    if (existing.rows[0]) {
      const replayList = await listSupplierAdvances(client, input.companyId);
      const found = replayList.advances.find((a) => a.id === existing.rows[0]!.id)!;
      if (existing.rows[0].idempotency_request_hash) {
        assertIdempotentPayloadMatch(
          existing.rows[0].idempotency_request_hash,
          incomingHash,
          'That Idempotency-Key was already used for a different supplier advance payload.',
          { advanceId: found.id, advanceNumber: found.advanceNumber },
        );
      } else {
        const effectiveIncomingAdvanceAccountId =
          normalizedAdvanceAccountId ??
          (await resolveSupplierAdvanceAccount(client, input.companyId, null).then(
            (acc) => acc.id,
            () => null,
          ));
        const legacyPriorHash = computeSupplierAdvanceFingerprint({
          advanceDate: found.advanceDate,
          partyId: found.partyId,
          branchId: found.branchId,
          bankAccountId: found.bankAccountId,
          advanceAccountId: found.advanceAccountId,
          grossAmountPoisha: found.grossAmountPoisha,
          tdsPoisha: found.tdsPoisha,
          tdsPayableAccountId: null,
          tdsNature: found.tdsNature,
          reference: found.reference,
          narrationEn: found.narrationEn,
          narrationBn: found.narrationBn,
        });
        const legacyIncomingHash = computeSupplierAdvanceFingerprint({
          advanceDate: input.advanceDate,
          partyId: input.partyId,
          branchId: input.branchId ?? null,
          bankAccountId: input.bankAccountId,
          advanceAccountId: effectiveIncomingAdvanceAccountId,
          grossAmountPoisha: grossPoisha.toString(),
          tdsPoisha: tdsPoisha.toString(),
          tdsPayableAccountId: normalizedTdsPayableAccountId,
          tdsNature: normalizedTdsNature,
          reference: normalizedReference,
          narrationEn: normalizedNarrationEn,
          narrationBn: normalizedNarrationBn,
        });
        assertIdempotentPayloadMatch(
          legacyPriorHash,
          legacyIncomingHash,
          'That Idempotency-Key was already used for a different supplier advance payload.',
          { advanceId: found.id, advanceNumber: found.advanceNumber },
        );
      }
      return { advance: found, replayed: true };
    }

    const settings = await getCompanySettings(client, input.companyId);
    const highValueThreshold = BigInt(settings.approvalThresholds.highValuePoisha);
    if (highValueThreshold > 0n && grossPoisha >= highValueThreshold && input.canApproveHighValue === false) {
      throw new AppError(
        403,
        'SUPPLIER_ADVANCE_APPROVAL_REQUIRED',
        'This supplier advance is at or above the configured approval threshold and requires APPROVE_HIGH_VALUE permission.',
        { thresholdPoisha: highValueThreshold.toString(), grossPoisha: grossPoisha.toString() },
      );
    }

    const partyRes = await client.query<{ id: string; code: string; name_en: string; type: string; status: string }>(
      `SELECT id, code, name_en, type, status FROM parties WHERE company_id = $1 AND id = $2`,
      [input.companyId, input.partyId],
    );
    const party = partyRes.rows[0];
    if (!party || party.status !== 'ACTIVE' || (party.type !== 'SUPPLIER' && party.type !== 'BOTH')) {
      throw new AppError(400, 'PURCHASE_PARTY_INVALID', 'Select a valid active supplier for the advance payment.');
    }

    const bankRes = await client.query<{ id: string; name: string; gl_account_id: string }>(
      `SELECT id, name, gl_account_id FROM bank_accounts WHERE company_id = $1 AND id = $2 AND status = 'ACTIVE'`,
      [input.companyId, input.bankAccountId],
    );
    const bank = bankRes.rows[0];
    if (!bank) {
      throw new AppError(404, 'PURCHASE_BANK_ACCOUNT_NOT_FOUND', 'Active bank/cash account not found.');
    }

    const advanceAccount = await resolveSupplierAdvanceAccount(client, input.companyId, input.advanceAccountId);

    const journalLines: JournalLineInput[] = [
      {
        accountId: advanceAccount.id,
        debit: formatPoishaAsBdt(grossPoisha),
        credit: '0',
        partyReference: party.code,
        partyName: party.name_en,
        memo: `Supplier advance — ${party.name_en}`,
      },
      {
        accountId: bank.gl_account_id,
        debit: '0',
        credit: formatPoishaAsBdt(cashPaidPoisha),
        partyReference: party.code,
        partyName: party.name_en,
        memo: `Advance disbursement via ${bank.name}`,
      },
    ];

    if (tdsPoisha > 0n) {
      let tdsAccountId = input.tdsPayableAccountId ?? null;
      if (tdsAccountId) {
        const explicitTds = await client.query<{ id: string; code: string; account_type: string; is_active: boolean }>(
          `SELECT id, code, account_type, is_active FROM accounts WHERE company_id = $1 AND id = $2`,
          [input.companyId, tdsAccountId],
        );
        const acc = explicitTds.rows[0];
        if (!acc || !acc.is_active || acc.account_type !== 'LIABILITY' || acc.code === '2130' || acc.code === '2120') {
          throw new AppError(
            400,
            'TDS_ACCOUNT_INVALID',
            'Choose an active TDS Payable liability account (2140 — never 2130/2120).',
          );
        }
      } else {
        const tdsAccRes = await client.query<{ id: string }>(
          `SELECT id FROM accounts
            WHERE company_id = $1 AND is_active = true AND account_type = 'LIABILITY' AND code = '2140'
            LIMIT 1`,
          [input.companyId],
        );
        tdsAccountId = tdsAccRes.rows[0]?.id ?? null;
      }
      if (!tdsAccountId) {
        throw new AppError(
          409,
          'TDS_ACCOUNT_NOT_FOUND',
          'Configure an active TDS Payable account (2140) to withhold TDS on advances.',
        );
      }
      journalLines.push({
        accountId: tdsAccountId,
        debit: '0',
        credit: formatPoishaAsBdt(tdsPoisha),
        partyReference: party.code,
        partyName: party.name_en,
        memo: `TDS at source on supplier advance (ITA 2023)`,
      });
    }

    const id = randomUUID();
    const period = await resolvePurchasePeriod(client, input.companyId, input.advanceDate);
    const advanceNumber = await allocatePurchaseNumber(
      client,
      input.companyId,
      period.fiscal_year_id,
      period.fiscal_start,
      'SUPPLIER_ADVANCE',
    );

    const journal = await postSystemJournalWithinTransaction(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      date: input.advanceDate,
      narration: `${input.narrationEn.trim()} (${advanceNumber})`,
      narrationBn: input.narrationBn?.trim() || null,
      branchId: input.branchId ?? null,
      sourceModule: 'PURCHASES',
      sourceDocId: id,
      sourceDocRef: advanceNumber,
      idempotencyKey: `SUPP-ADV:${input.idempotencyKey}`,
      lines: journalLines,
    });

    await client.query(
      `INSERT INTO supplier_advances (
         id, company_id, branch_id, advance_number, advance_date, party_id, bank_account_id,
         advance_account_id, gross_amount_poisha, tds_poisha, cash_paid_poisha, allocated_poisha,
         tds_nature, reference, narration_en, narration_bn, status, journal_id, idempotency_key,
         idempotency_request_hash, created_by
       ) VALUES (
         $1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11,0,$12,$13,$14,$15,'OPEN',$16,$17,$18,$19
       )`,
      [
        id,
        input.companyId,
        input.branchId ?? null,
        advanceNumber,
        input.advanceDate,
        party.id,
        bank.id,
        advanceAccount.id,
        grossPoisha.toString(),
        tdsPoisha.toString(),
        cashPaidPoisha.toString(),
        normalizedTdsNature,
        normalizedReference,
        normalizedNarrationEn,
        normalizedNarrationBn,
        journal.id,
        input.idempotencyKey,
        incomingHash,
        input.actorUserId,
      ],
    );

    if (tdsPoisha > 0n) {
      const effectiveRateBps = grossPoisha > 0n ? Number((tdsPoisha * 10_000n) / grossPoisha) : 0;
      const taxPeriod = input.advanceDate.slice(0, 7);
      await client.query(`SAVEPOINT sp_supp_adv_withholding`);
      try {
        await client.query(
          `INSERT INTO purchase_withholding_liabilities (
             company_id, source_type, bill_id, payment_id, allocation_id, party_id,
             tax_type, tax_period, base_poisha, rate_bps, amount_poisha, status, journal_id, created_by
           ) VALUES ($1,'ADVANCE',NULL,NULL,NULL,$2,'TDS',$3,$4,$5,$6,'PENDING',$7,$8)`,
          [
            input.companyId,
            party.id,
            taxPeriod,
            grossPoisha.toString(),
            effectiveRateBps,
            tdsPoisha.toString(),
            journal.id,
            input.actorUserId,
          ],
        );
        await client.query(`RELEASE SAVEPOINT sp_supp_adv_withholding`);
      } catch (err) {
        const pgErr = err as { code?: string };
        if (pgErr.code === '23514') {
          await client.query(`ROLLBACK TO SAVEPOINT sp_supp_adv_withholding`);
        } else {
          throw err;
        }
      }
    }

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      action: 'purchases.supplier_advance.created',
      entityType: 'supplier_advance',
      entityId: id,
      after: {
        advanceNumber,
        partyId: party.id,
        grossAmountPoisha: grossPoisha.toString(),
        tdsPoisha: tdsPoisha.toString(),
        cashPaidPoisha: cashPaidPoisha.toString(),
        journalId: journal.id,
      },
    });

    const list = await listSupplierAdvances(client, input.companyId, { partyId: party.id });
    return { advance: list.advances.find((a) => a.id === id)!, replayed: false };
  });
}

export async function applySupplierAdvanceToBill(
  pool: Pool,
  input: ApplySupplierAdvanceInput,
): Promise<{ advance: SupplierAdvanceDto; allocationId: string; journalId: string; replayed: boolean }> {
  if (!input.idempotencyKey || input.idempotencyKey.length > 200) {
    throw new AppError(400, 'IDEMPOTENCY_KEY_INVALID', 'A valid Idempotency-Key header is required.');
  }
  if (!isValidIsoDate(input.allocationDate)) {
    throw new AppError(400, 'INVALID_DATE', 'Use a real knock-off date in YYYY-MM-DD format.');
  }
  const knockOffPoisha = parseBdtToPoisha(input.amountBdt);
  if (!knockOffPoisha || knockOffPoisha <= 0n) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Knock-off amount must be a positive BDT figure.');
  }

  return withTransaction(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `supplier-adv-apply:${input.companyId}:${input.idempotencyKey}`,
    ]);
    const existingAlloc = await client.query<{ id: string; advance_id: string; journal_id: string | null }>(
      `SELECT id, advance_id, journal_id FROM supplier_advance_allocations
        WHERE company_id = $1 AND idempotency_key = $2 LIMIT 1`,
      [input.companyId, input.idempotencyKey],
    );
    if (existingAlloc.rows[0]) {
      if (existingAlloc.rows[0].advance_id !== input.advanceId) {
        throw new AppError(
          409,
          'IDEMPOTENCY_KEY_REUSED',
          'That Idempotency-Key was already used to apply a different supplier advance.',
        );
      }
      const list = await listSupplierAdvances(client, input.companyId);
      const found = list.advances.find((a) => a.id === existingAlloc.rows[0]!.advance_id)!;
      return {
        advance: found,
        allocationId: existingAlloc.rows[0].id,
        journalId: existingAlloc.rows[0].journal_id ?? '',
        replayed: true,
      };
    }

    const advRes = await client.query<{
      id: string;
      advance_number: string;
      party_id: string;
      branch_id: string | null;
      advance_account_id: string;
      gross_amount_poisha: string;
      allocated_poisha: string;
      status: string;
    }>(
      `SELECT id, advance_number, party_id, branch_id, advance_account_id,
              gross_amount_poisha::text AS gross_amount_poisha,
              allocated_poisha::text AS allocated_poisha, status
         FROM supplier_advances
        WHERE company_id = $1 AND id = $2
        FOR UPDATE`,
      [input.companyId, input.advanceId],
    );
    const adv = advRes.rows[0];
    if (!adv) {
      throw new AppError(404, 'SUPPLIER_ADVANCE_NOT_FOUND', 'Supplier advance not found.');
    }
    if (adv.status !== 'OPEN') {
      throw new AppError(409, 'SUPPLIER_ADVANCE_NOT_OPEN', `Supplier advance ${adv.advance_number} is ${adv.status}.`);
    }

    const billRes = await client.query<{
      id: string;
      doc_type: string;
      document_no: string | null;
      supplier_invoice_no: string;
      party_id: string;
      party_code: string;
      party_name_en: string;
      status: string;
      gross_poisha: string;
      allocated_poisha: string;
    }>(
      `SELECT d.id, d.doc_type, d.document_no, d.supplier_invoice_no, d.party_id, p.code AS party_code,
              p.name_en AS party_name_en, d.status, d.gross_poisha::text AS gross_poisha,
              (
                COALESCE((
                  SELECT sum(al.amount_poisha)
                    FROM purchase_payment_allocations al
                    JOIN purchase_payments pay ON pay.company_id = al.company_id AND pay.id = al.payment_id
                   WHERE al.company_id = d.company_id AND al.document_id = d.id AND pay.status = 'POSTED'
                ), 0)
                +
                COALESCE((
                  SELECT sum(saa.amount_poisha)
                    FROM supplier_advance_allocations saa
                    JOIN supplier_advances sa ON sa.company_id = saa.company_id AND sa.id = saa.advance_id
                   WHERE saa.company_id = d.company_id AND saa.document_id = d.id AND sa.status <> 'REVERSED'
                ), 0)
                +
                COALESCE((
                  SELECT sum(dn.gross_poisha)
                    FROM purchase_documents dn
                   WHERE dn.company_id = d.company_id AND dn.original_document_id = d.id
                     AND dn.doc_type = 'DEBIT_NOTE' AND dn.status = 'POSTED'
                ), 0)
              )::bigint::text AS allocated_poisha
         FROM purchase_documents d
         JOIN parties p ON p.company_id = d.company_id AND p.id = d.party_id
        WHERE d.company_id = $1 AND d.id = $2
        FOR UPDATE OF d`,
      [input.companyId, input.documentId],
    );
    const bill = billRes.rows[0];
    if (!bill || bill.status !== 'POSTED' || bill.doc_type === 'DEBIT_NOTE') {
      throw new AppError(
        404,
        'PURCHASE_DOCUMENT_NOT_FOUND',
        'Posted supplier bill not found. Supplier advances cannot be applied to debit notes.',
      );
    }
    if (bill.party_id !== adv.party_id) {
      throw new AppError(
        400,
        'SUPPLIER_ADVANCE_PARTY_MISMATCH',
        'The advance and the purchase bill must belong to the same supplier.',
      );
    }

    const computed = computeSupplierAdvanceKnockOff({
      advanceGrossPoisha: BigInt(adv.gross_amount_poisha),
      advanceAllocatedPoisha: BigInt(adv.allocated_poisha),
      billGrossPoisha: BigInt(bill.gross_poisha),
      billAllocatedPoisha: BigInt(bill.allocated_poisha),
      requestedKnockOffPoisha: knockOffPoisha,
    });

    const apRes = await client.query<{ id: string }>(
      `SELECT id FROM accounts WHERE company_id = $1 AND control_subledger = 'AP' AND is_active = true ORDER BY code ASC LIMIT 1`,
      [input.companyId],
    );
    const apAccountId = apRes.rows[0]?.id;
    if (!apAccountId) {
      throw new AppError(409, 'AP_CONTROL_ACCOUNT_NOT_CONFIGURED', 'Active AP control account not found.');
    }

    const allocationId = randomUUID();
    const knockOffBdt = formatPoishaAsBdt(knockOffPoisha);

    const journal = await postSystemJournalWithinTransaction(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      date: input.allocationDate,
      narration: `Advance knock-off ${adv.advance_number} → ${bill.document_no ?? bill.supplier_invoice_no}`,
      branchId: adv.branch_id,
      sourceModule: 'PURCHASES',
      sourceDocId: allocationId,
      sourceDocRef: `${adv.advance_number}/${bill.document_no ?? bill.supplier_invoice_no}`,
      idempotencyKey: `ADV-KO:${input.idempotencyKey}`,
      lines: [
        {
          accountId: apAccountId,
          debit: knockOffBdt,
          credit: '0',
          partyReference: bill.party_code,
          partyName: bill.party_name_en,
          memo: `AP settled via advance ${adv.advance_number}`,
        },
        {
          accountId: adv.advance_account_id,
          debit: '0',
          credit: knockOffBdt,
          partyReference: bill.party_code,
          partyName: bill.party_name_en,
          memo: `Advance ${adv.advance_number} applied to ${bill.document_no ?? bill.supplier_invoice_no}`,
        },
      ],
    });

    await client.query(
      `INSERT INTO supplier_advance_allocations (
         id, company_id, advance_id, document_id, allocation_date, amount_poisha,
         journal_id, idempotency_key, created_by
       ) VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9)`,
      [
        allocationId,
        input.companyId,
        adv.id,
        bill.id,
        input.allocationDate,
        knockOffPoisha.toString(),
        journal.id,
        input.idempotencyKey,
        input.actorUserId,
      ],
    );

    await client.query(
      `UPDATE supplier_advances
          SET allocated_poisha = $3, status = $4, updated_at = now()
        WHERE company_id = $1 AND id = $2`,
      [input.companyId, adv.id, computed.newAdvanceAllocatedPoisha.toString(), computed.nextAdvanceStatus],
    );

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      action: 'purchases.supplier_advance.applied',
      entityType: 'supplier_advance',
      entityId: adv.id,
      after: {
        allocationId,
        documentId: bill.id,
        amountPoisha: knockOffPoisha.toString(),
        newAdvanceAllocatedPoisha: computed.newAdvanceAllocatedPoisha.toString(),
        nextAdvanceStatus: computed.nextAdvanceStatus,
        journalId: journal.id,
      },
    });

    const list = await listSupplierAdvances(client, input.companyId, { partyId: adv.party_id });
    return {
      advance: list.advances.find((a) => a.id === adv.id)!,
      allocationId,
      journalId: journal.id,
      replayed: false,
    };
  });
}
