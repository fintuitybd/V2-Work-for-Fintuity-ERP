import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { AppError } from '../errors.ts';
import { writeAuditEvent } from '../auth/audit.ts';
import { withTransaction } from '../db/transaction.ts';
import { formatDatabaseDate, isValidIsoDate } from '../company/dates.ts';
import { formatPoishaAsBdt, parseBdtToPoisha } from '../company/money.ts';
import { postSystemJournalWithinTransaction, reverseJournalWithinTransaction } from '../ledger/ledgerService.ts';
import { loadBankAccount, loadPeriodForDate, type BankingAuditContext, type Queryable } from './common.ts';

export type PdcDirection = 'INBOUND' | 'OUTBOUND';
export type PdcStatus =
  | 'IN_HAND'
  | 'ISSUED_PENDING'
  | 'DEPOSITED_IN_CLEARING'
  | 'CLEARED'
  | 'BOUNCED'
  | 'CANCELLED';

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

async function resolvePartyControlAccountId(
  client: Queryable,
  companyId: string,
  direction: PdcDirection,
): Promise<string> {
  const targetSubledger = direction === 'INBOUND' ? 'AR' : 'AP';
  const bySubledger = await client.query<{ id: string }>(
    `SELECT id FROM accounts
      WHERE company_id = $1 AND is_active = true AND control_subledger = $2
      ORDER BY code ASC LIMIT 1`,
    [companyId, targetSubledger],
  );
  if (bySubledger.rows[0]?.id) {
    return bySubledger.rows[0].id;
  }

  const candidateCodes = direction === 'INBOUND' ? ['1210'] : ['2110'];
  const byCode = await client.query<{ id: string }>(
    `SELECT id FROM accounts
      WHERE company_id = $1 AND is_active = true AND code = ANY($2::text[])
      ORDER BY array_position($2::text[], code) ASC LIMIT 1`,
    [companyId, candidateCodes],
  );
  if (byCode.rows[0]?.id) {
    return byCode.rows[0].id;
  }

  throw new AppError(
    409,
    'CONTROL_ACCOUNT_MISSING',
    `Control account (${targetSubledger}) not found.`,
  );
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
  },
): Promise<{ cheque: PdcChequeDto }> {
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

    // Resolve clearing account (use provided clearingAccountId or fallback to bank GL account if none provided)
    let clearingAccountId = input.clearingAccountId ?? null;
    if (clearingAccountId) {
      const clearingAcc = await client.query<{ id: string; is_active: boolean }>(
        `SELECT id, is_active FROM accounts WHERE company_id = $1 AND id = $2`,
        [input.companyId, clearingAccountId],
      );
      if (!clearingAcc.rows[0]?.is_active) {
        throw new AppError(400, 'INVALID_CLEARING_ACCOUNT', 'Select an active clearing GL account for the cheque.');
      }
    } else {
      const fallbackClearing = await client.query<{ id: string }>(
        `SELECT id FROM accounts WHERE company_id = $1 AND is_active = true AND code IN ('1115', '1120', '1110') ORDER BY code DESC LIMIT 1`,
        [input.companyId],
      );
      clearingAccountId = fallbackClearing.rows[0]?.id ?? bank.gl_account_id;
    }

    // Resolve party control account (AR control for INBOUND, AP control for OUTBOUND)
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
  },
): Promise<{ cheque: PdcChequeDto }> {
  if (!isValidIsoDate(input.clearingDate)) {
    throw new AppError(400, 'INVALID_DATE', 'Clearing date must be a valid YYYY-MM-DD date.');
  }

  return withTransaction(pool, async (client) => {
    const existing = await client.query<PdcChequeRow>(
      `${PDC_SELECT} WHERE c.company_id = $1 AND c.id = $2 FOR UPDATE OF c`,
      [input.companyId, input.chequeId],
    );
    const row = existing.rows[0];
    if (!row) throw new AppError(404, 'PDC_CHEQUE_NOT_FOUND', 'Cheque instrument not found.');
    if (row.status === 'CLEARED' || row.status === 'BOUNCED' || row.status === 'CANCELLED') {
      throw new AppError(409, 'PDC_INVALID_STATE', `Cheque is already ${row.status}.`);
    }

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
    let clearingJournalId: string | null = row.initial_journal_id;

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
        lines,
      });
      clearingJournalId = clearingJournal.id;
    }

    await client.query(
      `UPDATE cheque_instruments
          SET status = 'CLEARED',
              clearing_journal_id = $3,
              bacps_batch_no = COALESCE($4, bacps_batch_no),
              updated_at = now()
        WHERE company_id = $1 AND id = $2`,
      [input.companyId, row.id, clearingJournalId, input.bacpsBatchNo?.trim() || null],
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
      after: { status: 'CLEARED', clearingDate: input.clearingDate, clearingJournalId },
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
