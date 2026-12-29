import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { assertApprovalAmount } from '../auth/customRoles.ts';
import { resolveCompanyAccess } from '../auth/access.ts';
import { writeAuditEvent } from '../auth/audit.ts';
import { withTransaction } from '../db/transaction.ts';
import { formatDatabaseDate, isValidIsoDate } from '../company/dates.ts';
import { formatPoishaAsBdt, parseBdtToPoisha } from '../company/money.ts';
import { postSystemJournalWithinTransaction, type JournalLineInput } from './ledgerService.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

export type RecurringScheduleKind =
  'RECURRING_JOURNAL' | 'PREPAYMENT_AMORTIZATION' | 'ACCRUAL_PROVISION' | 'DEFERRED_REVENUE';

export type RecurringFrequency = 'MONTHLY' | 'QUARTERLY' | 'ANNUAL';
export type RecurringStatus = 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'CANCELLED';

export interface RecurringTemplateLineDto {
  accountId: string;
  accountCode?: string;
  accountNameEn?: string;
  debitPoisha: string;
  creditPoisha: string;
  debitBdt: string;
  creditBdt: string;
  memo: string | null;
}

export interface RecurringTemplateDto {
  id: string;
  companyId: string;
  branchId: string | null;
  templateCode: string;
  nameEn: string;
  nameBn: string | null;
  scheduleKind: RecurringScheduleKind;
  frequency: RecurringFrequency;
  startDate: string;
  endDate: string | null;
  nextRunDate: string;
  totalOccurrences: number;
  completedOccurrences: number;
  remainingOccurrences: number;
  autoReverseNextPeriod: boolean;
  totalAmountPoisha: string;
  totalAmountBdt: string;
  installmentAmountPoisha: string;
  installmentAmountBdt: string;
  recognizedAmountPoisha: string;
  recognizedAmountBdt: string;
  unamortizedAmountPoisha: string;
  unamortizedAmountBdt: string;
  status: RecurringStatus;
  lastJournalId: string | null;
  lastReversalJournalId: string | null;
  lines: RecurringTemplateLineDto[];
  createdAt: string;
}

export interface CreateRecurringTemplateInput {
  organisationId: string;
  companyId: string;
  actorUserId: string;
  sessionId: string;
  ip: string;
  userAgent: string | null;
  requestId: string;
  templateCode?: string | null;
  nameEn: string;
  nameBn?: string | null;
  scheduleKind: RecurringScheduleKind;
  frequency: RecurringFrequency;
  startDate: string;
  totalOccurrences: number;
  autoReverseNextPeriod?: boolean;
  totalAmountBdt: string;
  debitAccountId: string;
  creditAccountId: string;
  branchId?: string | null;
  memo?: string | null;
}

export interface ExecuteRecurringTemplateInput {
  organisationId: string;
  companyId: string;
  templateId: string;
  runDate?: string | null;
  idempotencyKey: string;
  actorUserId: string;
  sessionId: string;
  ip: string;
  userAgent: string | null;
  requestId: string;
}

/**
 * Pure helper: computes the exact poisha installment for occurrence `occurrenceNumber` (1-indexed)
 * out of `totalOccurrences`, absorbing any integer division remainder on the final occurrence so
 * multi-period prepayments and deferred revenue schedules amortize 100% of `totalAmountPoisha`.
 */
export function computeAmortizationInstallment(
  totalAmountPoisha: bigint,
  totalOccurrences: number,
  occurrenceNumber: number,
): bigint {
  if (totalOccurrences <= 0 || occurrenceNumber <= 0 || occurrenceNumber > totalOccurrences) {
    throw new AppError(400, 'INVALID_AMORTIZATION_SCHEDULE', 'Occurrence parameters are out of range.');
  }
  const count = BigInt(totalOccurrences);
  const baseInstallment = totalAmountPoisha / count;
  if (occurrenceNumber === totalOccurrences) {
    const priorRecognized = baseInstallment * BigInt(totalOccurrences - 1);
    return totalAmountPoisha - priorRecognized;
  }
  return baseInstallment;
}

/**
 * Pure helper: advances an ISO `YYYY-MM-DD` date by 1 month, 1 quarter (3 months), or 1 year,
 * preserving `targetDay` across shorter intermediate months (preventing month-end day drift).
 */
export function advanceRunDate(isoDate: string, frequency: RecurringFrequency, targetDay?: number): string {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const year = Number(yStr);
  const monthIndex = Number(mStr) - 1;
  const day = targetDay !== undefined && targetDay > 0 ? targetDay : Number(dStr);
  const deltaMonths = frequency === 'MONTHLY' ? 1 : frequency === 'QUARTERLY' ? 3 : 12;
  const targetMonthTotal = monthIndex + deltaMonths;
  const nextYear = year + Math.floor(targetMonthTotal / 12);
  const nextMonthIndex = ((targetMonthTotal % 12) + 12) % 12;
  const daysInNextMonth = new Date(Date.UTC(nextYear, nextMonthIndex + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, daysInNextMonth);
  return `${String(nextYear).padStart(4, '0')}-${String(nextMonthIndex + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

interface StoredLine {
  accountId: string;
  accountCode?: string;
  accountNameEn?: string;
  debitPoisha: string;
  creditPoisha: string;
  memo: string | null;
}

interface RecurringTemplateRow {
  id: string;
  company_id: string;
  branch_id: string | null;
  template_code: string;
  name_en: string;
  name_bn: string | null;
  schedule_kind: RecurringScheduleKind;
  frequency: RecurringFrequency;
  start_date: Date;
  end_date: Date | null;
  next_run_date: Date;
  total_occurrences: number;
  completed_occurrences: number;
  auto_reverse_next_period: boolean;
  total_amount_poisha: string;
  installment_amount_poisha: string;
  lines_json: StoredLine[];
  status: RecurringStatus;
  last_journal_id: string | null;
  last_reversal_journal_id: string | null;
  created_at: Date;
}

function mapTemplateRow(row: RecurringTemplateRow): RecurringTemplateDto {
  const totalAmount = BigInt(row.total_amount_poisha);
  const installment = BigInt(row.installment_amount_poisha);
  const completed = row.completed_occurrences;
  const totalOccurrences = row.total_occurrences;
  const recognized = completed >= totalOccurrences ? totalAmount : installment * BigInt(completed);
  const unamortized = totalAmount > recognized ? totalAmount - recognized : 0n;
  const lines: RecurringTemplateLineDto[] = (Array.isArray(row.lines_json) ? row.lines_json : []).map((line) => ({
    accountId: line.accountId,
    accountCode: line.accountCode,
    accountNameEn: line.accountNameEn,
    debitPoisha: line.debitPoisha,
    creditPoisha: line.creditPoisha,
    debitBdt: formatPoishaAsBdt(BigInt(line.debitPoisha || '0')),
    creditBdt: formatPoishaAsBdt(BigInt(line.creditPoisha || '0')),
    memo: line.memo ?? null,
  }));

  return {
    id: row.id,
    companyId: row.company_id,
    branchId: row.branch_id,
    templateCode: row.template_code,
    nameEn: row.name_en,
    nameBn: row.name_bn,
    scheduleKind: row.schedule_kind,
    frequency: row.frequency,
    startDate: formatDatabaseDate(row.start_date),
    endDate: row.end_date ? formatDatabaseDate(row.end_date) : null,
    nextRunDate: formatDatabaseDate(row.next_run_date),
    totalOccurrences,
    completedOccurrences: completed,
    remainingOccurrences: Math.max(0, totalOccurrences - completed),
    autoReverseNextPeriod: row.auto_reverse_next_period,
    totalAmountPoisha: totalAmount.toString(),
    totalAmountBdt: formatPoishaAsBdt(totalAmount),
    installmentAmountPoisha: installment.toString(),
    installmentAmountBdt: formatPoishaAsBdt(installment),
    recognizedAmountPoisha: recognized.toString(),
    recognizedAmountBdt: formatPoishaAsBdt(recognized),
    unamortizedAmountPoisha: unamortized.toString(),
    unamortizedAmountBdt: formatPoishaAsBdt(unamortized),
    status: row.status,
    lastJournalId: row.last_journal_id,
    lastReversalJournalId: row.last_reversal_journal_id,
    lines,
    createdAt: row.created_at.toISOString(),
  };
}

export async function listRecurringTemplates(
  database: Queryable,
  companyId: string,
): Promise<{ templates: RecurringTemplateDto[] }> {
  const result = await database.query<RecurringTemplateRow>(
    `SELECT id, company_id, branch_id, template_code, name_en, name_bn, schedule_kind, frequency,
            start_date, end_date, next_run_date, total_occurrences, completed_occurrences,
            auto_reverse_next_period, total_amount_poisha::text AS total_amount_poisha,
            installment_amount_poisha::text AS installment_amount_poisha, lines_json, status,
            last_journal_id, last_reversal_journal_id, created_at
       FROM recurring_journal_templates
      WHERE company_id = $1
      ORDER BY CASE WHEN status = 'ACTIVE' THEN 0 ELSE 1 END, next_run_date ASC, created_at DESC`,
    [companyId],
  );
  return { templates: result.rows.map(mapTemplateRow) };
}

export async function createRecurringTemplate(
  pool: Pool,
  input: CreateRecurringTemplateInput,
): Promise<RecurringTemplateDto> {
  if (!isValidIsoDate(input.startDate)) {
    throw new AppError(400, 'INVALID_DATE', 'Use a valid start date in YYYY-MM-DD format.');
  }
  if (input.debitAccountId === input.creditAccountId) {
    throw new AppError(400, 'RECURRING_ACCOUNTS_IDENTICAL', 'Debit and credit accounts must be distinct.');
  }
  const totalOccurrences = Math.max(1, Math.min(120, Math.trunc(input.totalOccurrences)));
  const totalAmountPoisha = parseBdtToPoisha(input.totalAmountBdt);
  if (!totalAmountPoisha || totalAmountPoisha <= 0n) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Total schedule amount must be a positive BDT figure.');
  }
  const installmentPoisha = computeAmortizationInstallment(totalAmountPoisha, totalOccurrences, 1);
  if (installmentPoisha <= 0n) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Installment amount per period must be at least 0.01 BDT.');
  }

  return withTransaction(pool, async (client) => {
    const accountsRes = await client.query<{ id: string; code: string; name_en: string; is_active: boolean }>(
      `SELECT id, code, name_en, is_active FROM accounts WHERE company_id = $1 AND id = ANY($2::uuid[])`,
      [input.companyId, [input.debitAccountId, input.creditAccountId]],
    );
    const debitAcc = accountsRes.rows.find((r) => r.id === input.debitAccountId);
    const creditAcc = accountsRes.rows.find((r) => r.id === input.creditAccountId);
    if (!debitAcc || !creditAcc || !debitAcc.is_active || !creditAcc.is_active) {
      throw new AppError(400, 'INVALID_ACCOUNT', 'Select active accounts from the company Chart of Accounts.');
    }

    if (input.branchId) {
      const branchRes = await client.query<{ id: string }>(
        `SELECT id FROM branches WHERE company_id = $1 AND id = $2`,
        [input.companyId, input.branchId],
      );
      if (!branchRes.rows[0]) {
        throw new AppError(400, 'INVALID_BRANCH', 'Selected branch does not belong to this company.');
      }
    }

    const targetDay = Number(input.startDate.split('-')[2]);
    let endDate = input.startDate;
    for (let i = 1; i < totalOccurrences; i += 1) {
      endDate = advanceRunDate(endDate, input.frequency, targetDay);
    }

    const codePrefix =
      input.scheduleKind === 'PREPAYMENT_AMORTIZATION'
        ? 'PREPAY'
        : input.scheduleKind === 'ACCRUAL_PROVISION'
          ? 'ACCR'
          : input.scheduleKind === 'DEFERRED_REVENUE'
            ? 'DEFREV'
            : 'REC';
    const templateCode =
      input.templateCode?.trim() ||
      `${codePrefix}-${input.startDate.slice(0, 7)}-${randomUUID().slice(0, 6).toUpperCase()}`;

    const lines: StoredLine[] = [
      {
        accountId: debitAcc.id,
        accountCode: debitAcc.code,
        accountNameEn: debitAcc.name_en,
        debitPoisha: installmentPoisha.toString(),
        creditPoisha: '0',
        memo: input.memo?.trim() || `${input.nameEn} (Dr ${debitAcc.code})`,
      },
      {
        accountId: creditAcc.id,
        accountCode: creditAcc.code,
        accountNameEn: creditAcc.name_en,
        debitPoisha: '0',
        creditPoisha: installmentPoisha.toString(),
        memo: input.memo?.trim() || `${input.nameEn} (Cr ${creditAcc.code})`,
      },
    ];

    const id = randomUUID();
    const inserted = await client.query<RecurringTemplateRow>(
      `INSERT INTO recurring_journal_templates (
         id, company_id, branch_id, template_code, name_en, name_bn, schedule_kind, frequency,
         start_date, end_date, next_run_date, total_occurrences, completed_occurrences,
         auto_reverse_next_period, total_amount_poisha, installment_amount_poisha, lines_json,
         status, created_by
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10::date,$9::date,$11,0,$12,$13,$14,$15::jsonb,'ACTIVE',$16
       )
       RETURNING id, company_id, branch_id, template_code, name_en, name_bn, schedule_kind, frequency,
                 start_date, end_date, next_run_date, total_occurrences, completed_occurrences,
                 auto_reverse_next_period, total_amount_poisha::text AS total_amount_poisha,
                 installment_amount_poisha::text AS installment_amount_poisha, lines_json, status,
                 last_journal_id, last_reversal_journal_id, created_at`,
      [
        id,
        input.companyId,
        input.branchId ?? null,
        templateCode,
        input.nameEn.trim(),
        input.nameBn?.trim() || null,
        input.scheduleKind,
        input.frequency,
        input.startDate,
        endDate,
        totalOccurrences,
        Boolean(input.autoReverseNextPeriod),
        totalAmountPoisha.toString(),
        installmentPoisha.toString(),
        JSON.stringify(lines),
        input.actorUserId,
      ],
    );

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      action: 'ledger.recurring_template.created',
      entityType: 'recurring_journal_template',
      entityId: id,
      after: {
        templateCode,
        scheduleKind: input.scheduleKind,
        frequency: input.frequency,
        totalOccurrences,
        totalAmountPoisha: totalAmountPoisha.toString(),
      },
    });

    return mapTemplateRow(inserted.rows[0]!);
  });
}

export async function executeRecurringTemplate(
  pool: Pool,
  input: ExecuteRecurringTemplateInput,
): Promise<{
  template: RecurringTemplateDto;
  journalId: string;
  journalNumber: string | null;
  reversalJournalId: string | null;
  installmentPoisha: string;
  installmentBdt: string;
}> {
  return withTransaction(pool, async (client) => {
    const existing = await client.query<RecurringTemplateRow & { created_by: string }>(
      `SELECT id, company_id, branch_id, template_code, name_en, name_bn, schedule_kind, frequency,
              start_date, end_date, next_run_date, total_occurrences, completed_occurrences,
              auto_reverse_next_period, total_amount_poisha::text AS total_amount_poisha,
              installment_amount_poisha::text AS installment_amount_poisha, lines_json, status,
              last_journal_id, last_reversal_journal_id, created_by, created_at
         FROM recurring_journal_templates
        WHERE company_id = $1 AND id = $2
        FOR UPDATE`,
      [input.companyId, input.templateId],
    );
    const row = existing.rows[0];
    if (!row) {
      throw new AppError(404, 'RECURRING_TEMPLATE_NOT_FOUND', 'Recurring journal schedule not found.');
    }

    const callerKey = input.idempotencyKey?.trim();
    if (callerKey) {
      const priorExec = await client.query<{
        installment_poisha: string | null;
        journal_id: string | null;
        reversal_journal_id: string | null;
      }>(
        `SELECT after_json->>'installmentPoisha' AS installment_poisha,
                after_json->>'journalId' AS journal_id,
                after_json->>'reversalJournalId' AS reversal_journal_id
           FROM audit_events
          WHERE company_id = $1
            AND entity_type = 'recurring_journal_template'
            AND entity_id = $2
            AND action = 'ledger.recurring_template.executed'
            AND after_json->>'callerIdempotencyKey' = $3
          ORDER BY created_at DESC
          LIMIT 1`,
        [input.companyId, row.id, callerKey],
      );
      if (priorExec.rows[0]?.journal_id) {
        const jRes = await client.query<{ journal_number: string | null }>(
          `SELECT journal_number FROM journals WHERE company_id = $1 AND id = $2`,
          [input.companyId, priorExec.rows[0].journal_id],
        );
        const instPoisha = BigInt(priorExec.rows[0].installment_poisha ?? row.installment_amount_poisha);
        return {
          template: mapTemplateRow(row),
          journalId: priorExec.rows[0].journal_id,
          journalNumber: jRes.rows[0]?.journal_number ?? null,
          reversalJournalId: priorExec.rows[0].reversal_journal_id ?? null,
          installmentPoisha: instPoisha.toString(),
          installmentBdt: formatPoishaAsBdt(instPoisha),
        };
      }
    }

    if (row.status !== 'ACTIVE') {
      throw new AppError(
        409,
        'RECURRING_TEMPLATE_NOT_ACTIVE',
        `This schedule is ${row.status} and cannot execute further installments.`,
      );
    }
    const nextOccurrence = row.completed_occurrences + 1;
    if (nextOccurrence > row.total_occurrences) {
      throw new AppError(
        409,
        'RECURRING_TEMPLATE_COMPLETED',
        'All occurrences of this schedule have already been posted.',
      );
    }

    if (row.branch_id) {
      const branchRes = await client.query<{ id: string }>(
        `SELECT id FROM branches WHERE company_id = $1 AND id = $2`,
        [input.companyId, row.branch_id],
      );
      if (!branchRes.rows[0]) {
        throw new AppError(400, 'INVALID_BRANCH', 'Template branch does not belong to this company.');
      }
    }

    const runDate = input.runDate?.trim() || formatDatabaseDate(row.next_run_date);
    if (!isValidIsoDate(runDate)) {
      throw new AppError(400, 'INVALID_DATE', 'Use a valid posting date in YYYY-MM-DD format.');
    }

    const totalAmount = BigInt(row.total_amount_poisha);
    const installmentPoisha = computeAmortizationInstallment(totalAmount, row.total_occurrences, nextOccurrence);
    const installmentBdt = formatPoishaAsBdt(installmentPoisha);
    const storedLines = Array.isArray(row.lines_json) ? row.lines_json : [];
    if (storedLines.length < 2) {
      throw new AppError(500, 'RECURRING_TEMPLATE_LINES_INVALID', 'Template lines are incomplete.');
    }

    const journalLines: JournalLineInput[] = storedLines.map((line) => {
      const isDebit = BigInt(line.debitPoisha || '0') > 0n;
      return {
        accountId: line.accountId,
        debit: isDebit ? installmentBdt : '0',
        credit: isDebit ? '0' : installmentBdt,
        memo: `${line.memo ?? row.name_en} (${nextOccurrence}/${row.total_occurrences})`,
      };
    });

    const thresholdResult = await client.query<{ value_json: Record<string, unknown> | null }>(
      `SELECT value_json FROM company_settings WHERE company_id = $1 AND key = 'approval_thresholds'`,
      [input.companyId],
    );
    const rawThreshold = thresholdResult.rows[0]?.value_json?.highValuePoisha;
    const approvalThreshold =
      typeof rawThreshold === 'string' && /^[0-9]+$/.test(rawThreshold) ? BigInt(rawThreshold) : 0n;
    if (approvalThreshold > 0n && installmentPoisha >= approvalThreshold) {
      if (row.created_by === input.actorUserId) {
        throw new AppError(
          403,
          'RECURRING_SELF_APPROVAL',
          `This recurring installment (${installmentBdt} BDT) is at or above the configured approval threshold of ${formatPoishaAsBdt(approvalThreshold)} BDT. The template creator cannot execute it; a different approver with APPROVE_HIGH_VALUE must execute it.`,
          { thresholdPoisha: approvalThreshold.toString(), installmentPoisha: installmentPoisha.toString() },
        );
      }
      const actorAccess = await resolveCompanyAccess(client, input.actorUserId, input.companyId);
      assertApprovalAmount(actorAccess?.customRole, installmentPoisha);
      if (!actorAccess || !actorAccess.permissions.includes('APPROVE_HIGH_VALUE')) {
        throw new AppError(
          403,
          'RECURRING_APPROVAL_REQUIRED',
          `This recurring installment (${installmentBdt} BDT) is at or above the configured approval threshold of ${formatPoishaAsBdt(approvalThreshold)} BDT and requires APPROVE_HIGH_VALUE permission from a different approver.`,
          { thresholdPoisha: approvalThreshold.toString(), installmentPoisha: installmentPoisha.toString() },
        );
      }
    }

    const occurrenceIdempotencyKey = `REC:${row.id}:${nextOccurrence}`;
    const journal = await postSystemJournalWithinTransaction(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      date: runDate,
      narration: `${row.name_en} — Installment ${nextOccurrence}/${row.total_occurrences} (${row.template_code})`,
      narrationBn: row.name_bn
        ? `${row.name_bn} — কিস্তি ${nextOccurrence}/${row.total_occurrences} (${row.template_code})`
        : null,
      branchId: row.branch_id,
      sourceModule: row.schedule_kind === 'RECURRING_JOURNAL' ? 'MANUAL_JOURNAL' : 'IFRS_ADJUSTMENT',
      sourceDocId: row.id,
      sourceDocRef: `${row.template_code}#${nextOccurrence}`,
      idempotencyKey: occurrenceIdempotencyKey,
      lines: journalLines,
    });

    let reversalJournalId: string | null = null;
    const startIso = formatDatabaseDate(row.start_date);
    const targetDay = Number(startIso.split('-')[2]);
    const nextRunDate = advanceRunDate(runDate, row.frequency, targetDay);
    if (row.auto_reverse_next_period) {
      const nextPeriodCheck = await client.query<{ status: string }>(
        `SELECT status FROM periods WHERE company_id = $1 AND start_date <= $2::date AND end_date >= $2::date LIMIT 1`,
        [input.companyId, nextRunDate],
      );
      if (!nextPeriodCheck.rows[0]) {
        throw new AppError(
          409,
          'AUTO_REVERSAL_PERIOD_NOT_FOUND',
          `Cannot post auto-reversing entry: no accounting period exists for next period date ${nextRunDate}. Open or create the target period first.`,
        );
      }
      if (nextPeriodCheck.rows[0].status !== 'OPEN') {
        throw new AppError(
          409,
          'AUTO_REVERSAL_PERIOD_NOT_OPEN',
          `Cannot post auto-reversing entry: target period for ${nextRunDate} is ${nextPeriodCheck.rows[0].status}.`,
        );
      }
      const reversalLines: JournalLineInput[] = storedLines.map((line) => {
        const isDebit = BigInt(line.debitPoisha || '0') > 0n;
        return {
          accountId: line.accountId,
          debit: isDebit ? '0' : installmentBdt,
          credit: isDebit ? installmentBdt : '0',
          memo: `Auto-reversal of ${row.template_code}#${nextOccurrence}`,
        };
      });
      const reversalIdempotencyKey = `REC-REV:${row.id}:${nextOccurrence}`;
      const revJournal = await postSystemJournalWithinTransaction(client, {
        organisationId: input.organisationId,
        companyId: input.companyId,
        actorUserId: input.actorUserId,
        sessionId: input.sessionId,
        ip: input.ip,
        userAgent: input.userAgent,
        requestId: input.requestId,
        date: nextRunDate,
        narration: `Auto-reversal: ${row.name_en} (${row.template_code}#${nextOccurrence})`,
        branchId: row.branch_id,
        sourceModule: 'REVERSAL',
        sourceDocId: row.id,
        sourceDocRef: `${row.template_code}#${nextOccurrence}-REV`,
        idempotencyKey: reversalIdempotencyKey,
        lines: reversalLines,
      });
      reversalJournalId = revJournal.id;
    }

    const nextStatus: RecurringStatus = nextOccurrence >= row.total_occurrences ? 'COMPLETED' : 'ACTIVE';
    const updated = await client.query<RecurringTemplateRow>(
      `UPDATE recurring_journal_templates
          SET completed_occurrences = $3,
              next_run_date = $4::date,
              status = $5,
              last_journal_id = $6,
              last_reversal_journal_id = COALESCE($7, last_reversal_journal_id),
              updated_at = now()
        WHERE company_id = $1 AND id = $2
        RETURNING id, company_id, branch_id, template_code, name_en, name_bn, schedule_kind, frequency,
                  start_date, end_date, next_run_date, total_occurrences, completed_occurrences,
                  auto_reverse_next_period, total_amount_poisha::text AS total_amount_poisha,
                  installment_amount_poisha::text AS installment_amount_poisha, lines_json, status,
                  last_journal_id, last_reversal_journal_id, created_at`,
      [input.companyId, row.id, nextOccurrence, nextRunDate, nextStatus, journal.id, reversalJournalId],
    );

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      action: 'ledger.recurring_template.executed',
      entityType: 'recurring_journal_template',
      entityId: row.id,
      after: {
        occurrence: nextOccurrence,
        installmentPoisha: installmentPoisha.toString(),
        journalId: journal.id,
        reversalJournalId,
        status: nextStatus,
        callerIdempotencyKey: callerKey ?? null,
      },
    });

    return {
      template: mapTemplateRow(updated.rows[0]!),
      journalId: journal.id,
      journalNumber: journal.journalNumber,
      reversalJournalId,
      installmentPoisha: installmentPoisha.toString(),
      installmentBdt,
    };
  });
}
