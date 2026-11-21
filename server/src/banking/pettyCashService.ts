import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { AppError } from '../errors.ts';
import { writeAuditEvent } from '../auth/audit.ts';
import { withTransaction } from '../db/transaction.ts';
import { formatDatabaseDate, isValidIsoDate } from '../company/dates.ts';
import { formatPoishaAsBdt, parseBdtToPoisha } from '../company/money.ts';
import { postSystemJournalWithinTransaction } from '../ledger/ledgerService.ts';
import { loadBankAccount, loadPeriodForDate, type BankingAuditContext, type Queryable } from './common.ts';

export const ITA_S30M_CASH_CAP_POISHA = 10_000_000n; // BDT 100,000.00 statutory cap; default voucher limit BDT 50,000.00 (5,000,000 poisha)

export interface PettyCashFundDto {
  id: string;
  companyId: string;
  branchId: string | null;
  nameEn: string;
  custodianUserId: string;
  custodianName: string;
  glAccountId: string;
  glAccountCode: string;
  glAccountName: string;
  imprestLimitPoisha: string;
  imprestLimitBdt: string;
  maxVoucherPoisha: string;
  maxVoucherBdt: string;
  currentBalancePoisha: string;
  currentBalanceBdt: string;
  replenishmentNeededPoisha: string;
  replenishmentNeededBdt: string;
  createdAt: string;
}

export interface PettyCashVoucherDto {
  id: string;
  companyId: string;
  fundId: string;
  fundName: string;
  voucherNo: string;
  voucherDate: string;
  expenseAccountId: string;
  expenseAccountCode: string;
  expenseAccountName: string;
  payeeName: string;
  descriptionEn: string;
  amountPoisha: string;
  amountBdt: string;
  journalId: string;
  journalNumber: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

interface PettyCashFundRow {
  id: string;
  company_id: string;
  branch_id: string | null;
  name_en: string;
  custodian_user_id: string;
  custodian_name: string;
  gl_account_id: string;
  gl_account_code: string;
  gl_account_name: string;
  imprest_limit_poisha: string;
  max_voucher_poisha: string;
  current_balance_poisha: string;
  created_at: Date;
}

interface PettyCashVoucherRow {
  id: string;
  company_id: string;
  fund_id: string;
  fund_name: string;
  voucher_no: string;
  voucher_date: Date;
  expense_account_id: string;
  expense_account_code: string;
  expense_account_name: string;
  payee_name: string;
  description_en: string;
  amount_poisha: string;
  journal_id: string;
  journal_number: string | null;
  created_by: string;
  created_by_name: string;
  created_at: Date;
}

const FUND_SELECT = `
  SELECT f.id, f.company_id, f.branch_id, f.name_en,
         f.custodian_user_id, u.name AS custodian_name,
         f.gl_account_id, a.code AS gl_account_code, a.name_en AS gl_account_name,
         f.imprest_limit_poisha::text AS imprest_limit_poisha,
         f.max_voucher_poisha::text AS max_voucher_poisha,
         f.current_balance_poisha::text AS current_balance_poisha,
         f.created_at
    FROM petty_cash_funds f
    JOIN users u ON u.id = f.custodian_user_id
    JOIN accounts a ON a.company_id = f.company_id AND a.id = f.gl_account_id
`;

const VOUCHER_SELECT = `
  SELECT v.id, v.company_id, v.fund_id, f.name_en AS fund_name,
         v.voucher_no, v.voucher_date,
         v.expense_account_id, ea.code AS expense_account_code, ea.name_en AS expense_account_name,
         v.payee_name, v.description_en,
         v.amount_poisha::text AS amount_poisha,
         v.journal_id, j.journal_number,
         v.created_by, cu.name AS created_by_name,
         v.created_at
    FROM petty_cash_vouchers v
    JOIN petty_cash_funds f ON f.company_id = v.company_id AND f.id = v.fund_id
    JOIN accounts ea ON ea.company_id = v.company_id AND ea.id = v.expense_account_id
    JOIN journals j ON j.company_id = v.company_id AND j.id = v.journal_id
    JOIN users cu ON cu.id = v.created_by
`;

function mapFund(row: PettyCashFundRow): PettyCashFundDto {
  const limit = BigInt(row.imprest_limit_poisha);
  const current = BigInt(row.current_balance_poisha);
  const needed = limit > current ? limit - current : 0n;
  return {
    id: row.id,
    companyId: row.company_id,
    branchId: row.branch_id,
    nameEn: row.name_en,
    custodianUserId: row.custodian_user_id,
    custodianName: row.custodian_name,
    glAccountId: row.gl_account_id,
    glAccountCode: row.gl_account_code,
    glAccountName: row.gl_account_name,
    imprestLimitPoisha: row.imprest_limit_poisha,
    imprestLimitBdt: formatPoishaAsBdt(row.imprest_limit_poisha),
    maxVoucherPoisha: row.max_voucher_poisha,
    maxVoucherBdt: formatPoishaAsBdt(row.max_voucher_poisha),
    currentBalancePoisha: row.current_balance_poisha,
    currentBalanceBdt: formatPoishaAsBdt(row.current_balance_poisha),
    replenishmentNeededPoisha: needed.toString(),
    replenishmentNeededBdt: formatPoishaAsBdt(needed.toString()),
    createdAt: row.created_at.toISOString(),
  };
}

function mapVoucher(row: PettyCashVoucherRow): PettyCashVoucherDto {
  return {
    id: row.id,
    companyId: row.company_id,
    fundId: row.fund_id,
    fundName: row.fund_name,
    voucherNo: row.voucher_no,
    voucherDate: formatDatabaseDate(row.voucher_date),
    expenseAccountId: row.expense_account_id,
    expenseAccountCode: row.expense_account_code,
    expenseAccountName: row.expense_account_name,
    payeeName: row.payee_name,
    descriptionEn: row.description_en,
    amountPoisha: row.amount_poisha,
    amountBdt: formatPoishaAsBdt(row.amount_poisha),
    journalId: row.journal_id,
    journalNumber: row.journal_number,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    createdAt: row.created_at.toISOString(),
  };
}

export async function listPettyCashFunds(
  database: Queryable,
  companyId: string,
): Promise<{ funds: PettyCashFundDto[]; vouchers: PettyCashVoucherDto[] }> {
  const [fundsRes, vouchersRes] = await Promise.all([
    database.query<PettyCashFundRow>(`${FUND_SELECT} WHERE f.company_id = $1 ORDER BY f.created_at DESC`, [companyId]),
    database.query<PettyCashVoucherRow>(
      `${VOUCHER_SELECT} WHERE v.company_id = $1 ORDER BY v.voucher_date DESC, v.created_at DESC LIMIT 200`,
      [companyId],
    ),
  ]);
  return {
    funds: fundsRes.rows.map(mapFund),
    vouchers: vouchersRes.rows.map(mapVoucher),
  };
}

export async function createPettyCashFund(
  pool: Pool,
  input: BankingAuditContext & {
    nameEn: string;
    branchId?: string | null;
    glAccountId: string;
    imprestLimit: string;
    maxVoucherLimit?: string | null;
    fundingBankAccountId?: string | null;
    fundingDate?: string | null;
  },
): Promise<{ fund: PettyCashFundDto }> {
  const nameEn = input.nameEn.trim();
  if (!nameEn) throw new AppError(400, 'PETTY_CASH_NAME_REQUIRED', 'Fund name is required.');

  const imprestLimitPoisha = parseBdtToPoisha(input.imprestLimit);
  if (imprestLimitPoisha === null || imprestLimitPoisha <= 0n) {
    throw new AppError(400, 'INVALID_IMPREST_LIMIT', 'Imprest limit must be a positive BDT amount.');
  }

  const maxVoucherPoisha = input.maxVoucherLimit ? parseBdtToPoisha(input.maxVoucherLimit) : 5_000_000n; // Default BDT 50,000.00
  if (maxVoucherPoisha === null || maxVoucherPoisha <= 0n || maxVoucherPoisha > ITA_S30M_CASH_CAP_POISHA) {
    throw new AppError(
      400,
      'ITA_S30M_CASH_CAP_EXCEEDED',
      'Single voucher limit cannot exceed BDT 100,000.00 under Income Tax Act 2023 s.30(m).',
    );
  }

  return withTransaction(pool, async (client) => {
    const accRes = await client.query<{ id: string; is_active: boolean; account_type: string }>(
      `SELECT id, is_active, account_type FROM accounts WHERE company_id = $1 AND id = $2`,
      [input.companyId, input.glAccountId],
    );
    if (!accRes.rows[0]?.is_active || accRes.rows[0]?.account_type !== 'ASSET') {
      throw new AppError(
        400,
        'INVALID_GL_ACCOUNT',
        'Select an active postable asset GL account for the petty cash float.',
      );
    }

    if (input.branchId) {
      const branchRes = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM branches WHERE company_id = $1 AND id = $2`,
        [input.companyId, input.branchId],
      );
      if (!branchRes.rows[0]) {
        throw new AppError(400, 'PETTY_CASH_BRANCH_INVALID', 'The selected branch does not belong to this company.');
      }
      if (branchRes.rows[0].status !== 'ACTIVE') {
        throw new AppError(400, 'PETTY_CASH_BRANCH_INACTIVE', 'An inactive branch cannot receive a petty cash fund.');
      }
    }

    const fundId = randomUUID();
    let initialBalancePoisha = 0n;

    if (input.fundingBankAccountId && input.fundingDate) {
      if (!isValidIsoDate(input.fundingDate)) {
        throw new AppError(400, 'INVALID_DATE', 'Funding date must be a valid YYYY-MM-DD date.');
      }
      const bank = await loadBankAccount(client, input.companyId, input.fundingBankAccountId, { requireActive: true });
      if (bank.gl_account_id !== input.glAccountId) {
        const period = await loadPeriodForDate(client, input.companyId, input.fundingDate);
        if (period.status !== 'OPEN') {
          throw new AppError(409, 'PERIOD_NOT_OPEN', `Period ${period.code} is not OPEN.`);
        }
        await postSystemJournalWithinTransaction(client, {
          ...input,
          companyId: input.companyId,
          date: input.fundingDate,
          narration: `Initial imprest float funding for ${nameEn} from ${bank.name}`,
          sourceModule: 'PETTY_CASH',
          sourceDocId: fundId,
          sourceDocRef: `PCF-INIT-${fundId.slice(0, 6).toUpperCase()}`,
          lines: [
            {
              accountId: input.glAccountId,
              debit: formatPoishaAsBdt(imprestLimitPoisha),
              credit: '0',
              memo: `Establish imprest float: ${nameEn}`,
            },
            {
              accountId: bank.gl_account_id,
              debit: '0',
              credit: formatPoishaAsBdt(imprestLimitPoisha),
              memo: `Transfer to petty cash float: ${nameEn}`,
            },
          ],
        });
        initialBalancePoisha = imprestLimitPoisha;
      }
    }

    await client.query(
      `INSERT INTO petty_cash_funds (
         id, company_id, branch_id, name_en, custodian_user_id, gl_account_id,
         imprest_limit_poisha, max_voucher_poisha, current_balance_poisha
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        fundId,
        input.companyId,
        input.branchId || null,
        nameEn,
        input.actorUserId,
        input.glAccountId,
        imprestLimitPoisha.toString(),
        maxVoucherPoisha.toString(),
        initialBalancePoisha.toString(),
      ],
    );

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'petty_cash.fund_created',
      entityType: 'petty_cash_fund',
      entityId: fundId,
      after: {
        nameEn,
        imprestLimitPoisha: imprestLimitPoisha.toString(),
        maxVoucherPoisha: maxVoucherPoisha.toString(),
        currentBalancePoisha: initialBalancePoisha.toString(),
      },
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    const created = await client.query<PettyCashFundRow>(`${FUND_SELECT} WHERE f.company_id = $1 AND f.id = $2`, [
      input.companyId,
      fundId,
    ]);
    return { fund: mapFund(created.rows[0]!) };
  });
}

export async function postPettyCashVoucher(
  pool: Pool,
  input: BankingAuditContext & {
    fundId: string;
    voucherDate: string;
    expenseAccountId: string;
    payeeName: string;
    descriptionEn: string;
    amount: string;
  },
): Promise<{ voucher: PettyCashVoucherDto; fund: PettyCashFundDto }> {
  if (!isValidIsoDate(input.voucherDate)) {
    throw new AppError(400, 'INVALID_DATE', 'Voucher date must be a valid YYYY-MM-DD date.');
  }
  const amountPoisha = parseBdtToPoisha(input.amount);
  if (amountPoisha === null || amountPoisha <= 0n) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Voucher amount must be a positive BDT amount.');
  }
  const payeeName = input.payeeName.trim();
  const descriptionEn = input.descriptionEn.trim();
  if (!payeeName || !descriptionEn) {
    throw new AppError(400, 'VOUCHER_DETAILS_REQUIRED', 'Payee name and description are required.');
  }

  return withTransaction(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`petty-cash-voucher:${input.companyId}`]);
    const fundRes = await client.query<PettyCashFundRow>(
      `${FUND_SELECT} WHERE f.company_id = $1 AND f.id = $2 FOR UPDATE OF f`,
      [input.companyId, input.fundId],
    );
    const fund = fundRes.rows[0];
    if (!fund) throw new AppError(404, 'PETTY_CASH_FUND_NOT_FOUND', 'Petty cash fund not found.');

    const expAccRes = await client.query<{ id: string; is_active: boolean; account_type: string }>(
      `SELECT id, is_active, account_type FROM accounts WHERE company_id = $1 AND id = $2`,
      [input.companyId, input.expenseAccountId],
    );
    if (!expAccRes.rows[0]?.is_active || expAccRes.rows[0]?.account_type !== 'EXPENSE') {
      throw new AppError(
        400,
        'INVALID_EXPENSE_ACCOUNT',
        'Select an active EXPENSE GL account for the petty cash voucher.',
      );
    }

    const maxVoucher = BigInt(fund.max_voucher_poisha);
    if (amountPoisha > maxVoucher || amountPoisha > ITA_S30M_CASH_CAP_POISHA) {
      throw new AppError(
        422,
        'PETTY_CASH_VOUCHER_CAP_EXCEEDED',
        `Voucher amount (${formatPoishaAsBdt(amountPoisha.toString())} BDT) exceeds the fund single-voucher cap (${formatPoishaAsBdt(maxVoucher.toString())} BDT) or ITA 2023 s.30(m) cash limit.`,
      );
    }

    const currentBalance = BigInt(fund.current_balance_poisha);
    if (amountPoisha > currentBalance) {
      throw new AppError(
        409,
        'PETTY_CASH_INSUFFICIENT_FLOAT',
        `Insufficient petty cash float (${formatPoishaAsBdt(currentBalance.toString())} BDT available). Replenish the imprest float first.`,
      );
    }

    const period = await loadPeriodForDate(client, input.companyId, input.voucherDate);
    if (period.status !== 'OPEN') {
      throw new AppError(409, 'PERIOD_NOT_OPEN', `Period ${period.code} is not OPEN.`);
    }

    const countRes = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM petty_cash_vouchers WHERE company_id = $1`,
      [input.companyId],
    );
    const seq = Number(countRes.rows[0]?.cnt ?? 0) + 1;
    const voucherNo = `PCV-${input.voucherDate.slice(0, 4)}-${String(seq).padStart(4, '0')}`;
    const voucherId = randomUUID();

    const journal = await postSystemJournalWithinTransaction(client, {
      ...input,
      companyId: input.companyId,
      date: input.voucherDate,
      narration: `Petty cash voucher ${voucherNo} — ${payeeName}: ${descriptionEn}`,
      sourceModule: 'PETTY_CASH',
      sourceDocId: voucherId,
      sourceDocRef: voucherNo,
      lines: [
        {
          accountId: input.expenseAccountId,
          debit: formatPoishaAsBdt(amountPoisha),
          credit: '0',
          memo: `${payeeName} — ${descriptionEn}`,
        },
        {
          accountId: fund.gl_account_id,
          debit: '0',
          credit: formatPoishaAsBdt(amountPoisha),
          memo: `Disbursed from ${fund.name_en} (${voucherNo})`,
        },
      ],
    });

    const newBalance = currentBalance - amountPoisha;
    await client.query(`UPDATE petty_cash_funds SET current_balance_poisha = $3 WHERE company_id = $1 AND id = $2`, [
      input.companyId,
      fund.id,
      newBalance.toString(),
    ]);

    await client.query(
      `INSERT INTO petty_cash_vouchers (
         id, company_id, fund_id, voucher_no, voucher_date, expense_account_id,
         payee_name, description_en, amount_poisha, journal_id, created_by
       ) VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11)`,
      [
        voucherId,
        input.companyId,
        fund.id,
        voucherNo,
        input.voucherDate,
        input.expenseAccountId,
        payeeName,
        descriptionEn,
        amountPoisha.toString(),
        journal.id,
        input.actorUserId,
      ],
    );

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'petty_cash.voucher_posted',
      entityType: 'petty_cash_voucher',
      entityId: voucherId,
      after: {
        voucherNo,
        fundId: fund.id,
        amountPoisha: amountPoisha.toString(),
        journalId: journal.id,
        newBalancePoisha: newBalance.toString(),
      },
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    const [updatedFundRes, createdVoucherRes] = await Promise.all([
      client.query<PettyCashFundRow>(`${FUND_SELECT} WHERE f.company_id = $1 AND f.id = $2`, [
        input.companyId,
        fund.id,
      ]),
      client.query<PettyCashVoucherRow>(`${VOUCHER_SELECT} WHERE v.company_id = $1 AND v.id = $2`, [
        input.companyId,
        voucherId,
      ]),
    ]);

    return {
      voucher: mapVoucher(createdVoucherRes.rows[0]!),
      fund: mapFund(updatedFundRes.rows[0]!),
    };
  });
}

export async function replenishPettyCashFund(
  pool: Pool,
  input: BankingAuditContext & {
    fundId: string;
    bankAccountId: string;
    replenishmentDate: string;
    amount?: string | null;
  },
): Promise<{ fund: PettyCashFundDto; journalId: string }> {
  if (!isValidIsoDate(input.replenishmentDate)) {
    throw new AppError(400, 'INVALID_DATE', 'Replenishment date must be a valid YYYY-MM-DD date.');
  }

  return withTransaction(pool, async (client) => {
    const fundRes = await client.query<PettyCashFundRow>(
      `${FUND_SELECT} WHERE f.company_id = $1 AND f.id = $2 FOR UPDATE OF f`,
      [input.companyId, input.fundId],
    );
    const fund = fundRes.rows[0];
    if (!fund) throw new AppError(404, 'PETTY_CASH_FUND_NOT_FOUND', 'Petty cash fund not found.');

    const limit = BigInt(fund.imprest_limit_poisha);
    const current = BigInt(fund.current_balance_poisha);
    const maxReplenishable = limit > current ? limit - current : 0n;
    if (maxReplenishable <= 0n) {
      throw new AppError(
        409,
        'PETTY_CASH_ALREADY_AT_IMPREST_LIMIT',
        'This petty cash float is already at its full imprest limit.',
      );
    }

    const amountPoisha = input.amount ? parseBdtToPoisha(input.amount) : maxReplenishable;
    if (amountPoisha === null || amountPoisha <= 0n || amountPoisha > maxReplenishable) {
      throw new AppError(
        400,
        'INVALID_REPLENISHMENT_AMOUNT',
        `Replenishment amount must be positive and cannot exceed the imprest deficit of ${formatPoishaAsBdt(maxReplenishable.toString())} BDT.`,
      );
    }

    const bank = await loadBankAccount(client, input.companyId, input.bankAccountId, { requireActive: true });
    if (bank.gl_account_id === fund.gl_account_id) {
      throw new AppError(
        400,
        'SAME_GL_ACCOUNT',
        'Replenishment bank account must map to a different GL account than the petty cash float.',
      );
    }

    const period = await loadPeriodForDate(client, input.companyId, input.replenishmentDate);
    if (period.status !== 'OPEN') {
      throw new AppError(409, 'PERIOD_NOT_OPEN', `Period ${period.code} is not OPEN.`);
    }

    const journal = await postSystemJournalWithinTransaction(client, {
      ...input,
      companyId: input.companyId,
      date: input.replenishmentDate,
      narration: `Imprest petty cash replenishment — ${fund.name_en} from ${bank.name}`,
      sourceModule: 'PETTY_CASH',
      sourceDocId: fund.id,
      sourceDocRef: `PCF-REP-${input.replenishmentDate.replace(/-/g, '')}`,
      lines: [
        {
          accountId: fund.gl_account_id,
          debit: formatPoishaAsBdt(amountPoisha),
          credit: '0',
          memo: `Imprest top-up for ${fund.name_en}`,
        },
        {
          accountId: bank.gl_account_id,
          debit: '0',
          credit: formatPoishaAsBdt(amountPoisha),
          memo: `Replenish petty cash float ${fund.name_en}`,
        },
      ],
    });

    const newBalance = current + amountPoisha;
    await client.query(`UPDATE petty_cash_funds SET current_balance_poisha = $3 WHERE company_id = $1 AND id = $2`, [
      input.companyId,
      fund.id,
      newBalance.toString(),
    ]);

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'petty_cash.fund_replenished',
      entityType: 'petty_cash_fund',
      entityId: fund.id,
      before: { currentBalancePoisha: current.toString() },
      after: {
        currentBalancePoisha: newBalance.toString(),
        replenishedPoisha: amountPoisha.toString(),
        journalId: journal.id,
      },
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    const updatedRes = await client.query<PettyCashFundRow>(`${FUND_SELECT} WHERE f.company_id = $1 AND f.id = $2`, [
      input.companyId,
      fund.id,
    ]);
    return { fund: mapFund(updatedRes.rows[0]!), journalId: journal.id };
  });
}
