import { createHmac, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../src/errors.ts';
import type { JournalDetailDto, SystemJournalInput } from '../../src/ledger/ledgerService.ts';

const postedJournals: Array<{
  id: string;
  sourceModule: string;
  idempotencyKey: string | null;
  lines: Array<{ accountId: string; debit: string; credit: string; partyReference?: string | null }>;
}> = [];

vi.mock('../../src/ledger/ledgerService.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ledger/ledgerService.ts')>();
  return {
    ...actual,
    postSystemJournalWithinTransaction: vi.fn(async (_client: PoolClient, input: SystemJournalInput) => {
      const journalId = randomUUID();
      postedJournals.push({
        id: journalId,
        sourceModule: input.sourceModule,
        idempotencyKey: input.idempotencyKey ?? null,
        lines: input.lines.map((line) => ({
          accountId: line.accountId,
          debit: line.debit,
          credit: line.credit,
          partyReference: line.partyReference ?? null,
        })),
      });
      return {
        id: journalId,
        companyId: input.companyId,
        branchId: input.branchId ?? null,
        branchCode: null,
        branchName: null,
        bookType: 'STATUTORY_BD',
        periodId: randomUUID(),
        periodCode: '2026-11',
        journalNumber: `JRN-${postedJournals.length}`,
        documentDate: input.date,
        postingDate: input.date,
        sourceModule: input.sourceModule,
        sourceDocId: input.sourceDocId ?? null,
        sourceDocRef: input.sourceDocRef ?? null,
        narrationEn: input.narration,
        narrationBn: input.narrationBn ?? null,
        currency: 'BDT',
        status: 'POSTED',
        idempotencyKeyUsed: Boolean(input.idempotencyKey),
        reversalOfJournalId: null,
        reversedByJournalId: null,
        reversalReason: null,
        reversalJournalNumber: null,
        originalJournalNumber: null,
        attachmentReference: null,
        totalDebitPoisha: '0',
        totalCreditPoisha: '0',
        totalDebitBdt: '0.00',
        totalCreditBdt: '0.00',
        lineCount: input.lines.length,
        balanced: true,
        createdBy: input.actorUserId,
        createdByName: 'Test Actor',
        submittedBy: null,
        submittedByName: null,
        submittedAt: null,
        approvedBy: null,
        approvedByName: null,
        approvedAt: null,
        postedBy: input.actorUserId,
        postedByName: 'Test Actor',
        postedAt: new Date().toISOString(),
        reversedBy: null,
        reversedByName: null,
        reversedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        lines: input.lines.map((line, index) => ({
          id: `jl-${journalId}-${index + 1}`,
          lineNo: index + 1,
          accountId: line.accountId,
          accountCode: '',
          accountNameEn: '',
          accountNameBn: null,
          debitPoisha: '0',
          creditPoisha: '0',
          debitBdt: line.debit,
          creditBdt: line.credit,
          partyReference: line.partyReference ?? null,
          partyName: line.partyName ?? null,
          costCenter: null,
          costCenterId: null,
          projectCode: null,
          memo: line.memo ?? null,
        })),
        auditTrail: [],
        sourceEvidence: {
          kind: 'OTHER',
          id: input.sourceDocId ?? null,
          reference: input.sourceDocRef ?? null,
          status: 'POSTED',
          documentDate: input.date,
          partyName: null,
          taxDecisionState: null,
          rulePackVersion: null,
          taxTraceId: null,
          events: [],
          note: '',
        },
      } satisfies JournalDetailDto;
    }),
    reverseJournalWithinTransaction: vi.fn(async (_client: PoolClient, input: { journalId: string }) => ({
      original: { id: input.journalId },
      reversal: { id: randomUUID() },
    })),
  };
});

import { processMfsWebhook, reconcilePgwBatch, resolveMfsAccounts } from '../../src/banking/mfsWebhookService.ts';
import {
  bouncePdcCheque,
  clearPdcCheque,
  resolvePartyControlAccountId,
  resolvePdcClearingAccountId,
} from '../../src/banking/pdcService.ts';
import { detectStatementMapping, parseStatementCsv, parseStatementDate } from '../../src/banking/statementService.ts';
import { resolveCustomerAdvanceLiabilityAccount } from '../../src/sales/receivablesService.ts';
import { withOptionalIdempotency } from '../../src/routes/banking.ts';

interface AccountFixture {
  id: string;
  code: string;
  name_en: string;
  account_type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
  sub_category: string;
  control_subledger: string;
  is_active: boolean;
}

function makeCanonicalAccounts(): AccountFixture[] {
  return [
    {
      id: 'acc-1000',
      code: '1000',
      name_en: 'Current Assets',
      account_type: 'ASSET',
      sub_category: 'CURRENT_ASSET',
      control_subledger: 'NONE',
      is_active: true,
    },
    {
      id: 'acc-1110',
      code: '1110',
      name_en: 'Cash in Hand (BDT Petty & Register)',
      account_type: 'ASSET',
      sub_category: 'CURRENT_ASSET',
      control_subledger: 'BANK_MFS',
      is_active: true,
    },
    {
      id: 'acc-1111',
      code: '1111',
      name_en: 'Bank Current Account (Primary)',
      account_type: 'ASSET',
      sub_category: 'CURRENT_ASSET',
      control_subledger: 'BANK_MFS',
      is_active: true,
    },
    {
      id: 'acc-1112',
      code: '1112',
      name_en: 'bKash Merchant MFS Account',
      account_type: 'ASSET',
      sub_category: 'CURRENT_ASSET',
      control_subledger: 'BANK_MFS',
      is_active: true,
    },
    {
      id: 'acc-1113',
      code: '1113',
      name_en: 'Nagad Merchant MFS Account',
      account_type: 'ASSET',
      sub_category: 'CURRENT_ASSET',
      control_subledger: 'BANK_MFS',
      is_active: true,
    },
    {
      id: 'acc-1120',
      code: '1120',
      name_en: 'Trade Accounts Receivable',
      account_type: 'ASSET',
      sub_category: 'CURRENT_ASSET',
      control_subledger: 'AR',
      is_active: true,
    },
    {
      id: 'acc-1210',
      code: '1210',
      name_en: 'Computer Hardware & IT Equipment',
      account_type: 'ASSET',
      sub_category: 'NON_CURRENT_ASSET',
      control_subledger: 'FIXED_ASSETS',
      is_active: true,
    },
    {
      id: 'acc-2000',
      code: '2000',
      name_en: 'Current Liabilities',
      account_type: 'LIABILITY',
      sub_category: 'CURRENT_LIABILITY',
      control_subledger: 'NONE',
      is_active: true,
    },
    {
      id: 'acc-2110',
      code: '2110',
      name_en: 'Trade Accounts Payable',
      account_type: 'LIABILITY',
      sub_category: 'CURRENT_LIABILITY',
      control_subledger: 'AP',
      is_active: true,
    },
    {
      id: 'acc-2150',
      code: '2150',
      name_en: 'Reverse-Charge VAT Payable',
      account_type: 'LIABILITY',
      sub_category: 'CURRENT_LIABILITY',
      control_subledger: 'NONE',
      is_active: true,
    },
    {
      id: 'acc-2152',
      code: '2152',
      name_en: 'Customer Advances & Unearned Deposits',
      account_type: 'LIABILITY',
      sub_category: 'CURRENT_LIABILITY',
      control_subledger: 'NONE',
      is_active: true,
    },
    {
      id: 'acc-2195',
      code: '2195',
      name_en: 'MFS Clearing & Unidentified Receipt Suspense',
      account_type: 'LIABILITY',
      sub_category: 'CURRENT_LIABILITY',
      control_subledger: 'SUSPENSE',
      is_active: true,
    },
    {
      id: 'acc-5000',
      code: '5000',
      name_en: 'Direct Costs & Operating Expenses',
      account_type: 'EXPENSE',
      sub_category: 'OPERATING_EXPENSE',
      control_subledger: 'NONE',
      is_active: true,
    },
    {
      id: 'acc-5510',
      code: '5510',
      name_en: 'Bank Charges, MFS Fees & Finance Cost',
      account_type: 'EXPENSE',
      sub_category: 'FINANCE_COST',
      control_subledger: 'NONE',
      is_active: true,
    },
  ];
}

function signHmac(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

function createMockClient(
  handler: (
    sql: string,
    params: unknown[],
  ) => Promise<{ rows: unknown[]; rowCount?: number }> | { rows: unknown[]; rowCount?: number },
): { client: PoolClient; pool: Pool; sqlLog: string[] } {
  const sqlLog: string[] = [];
  const client = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      const trimmed = sql.trim();
      sqlLog.push(trimmed);
      if (trimmed === 'BEGIN' || trimmed === 'COMMIT' || trimmed === 'ROLLBACK') {
        return { rows: [], rowCount: 0 };
      }
      if (trimmed.startsWith('SELECT pg_advisory_xact_lock')) {
        return { rows: [], rowCount: 1 };
      }
      return await handler(trimmed, params);
    }),
    release: vi.fn(),
  } as unknown as PoolClient;

  const pool = {
    connect: vi.fn(async () => client),
    query: client.query,
  } as unknown as Pool;

  return { client, pool, sqlLog };
}

beforeEach(() => {
  postedJournals.length = 0;
  vi.clearAllMocks();
});

describe('P0 Banking & COA Fixes', () => {
  describe('1. MFS & PGW COA mapping, party column fix, and atomic signed PGW batch', () => {
    it('resolves canonical 1112/1113 wallets and 1120 AR without ever picking 1120 as MFS wallet or 1210 PPE as AR', async () => {
      const accounts = makeCanonicalAccounts();
      const { client } = createMockClient((sql, params) => {
        if (sql.includes('FROM bank_accounts b')) {
          return { rows: [] };
        }
        if (sql.includes('FROM accounts') && sql.includes('code = ANY')) {
          const codes = params[1] as string[];
          const matched = accounts
            .filter((a) => codes.includes(a.code) && a.is_active)
            .sort((a, b) => codes.indexOf(a.code) - codes.indexOf(b.code));
          return { rows: matched.slice(0, 1).map((a) => ({ id: a.id, code: a.code })) };
        }
        if (
          sql.includes('FROM accounts') &&
          sql.includes("control_subledger = 'AR'") &&
          sql.includes("code <> '1210'")
        ) {
          const ar = accounts.find((a) => a.control_subledger === 'AR' && a.code !== '1210' && a.is_active);
          return { rows: ar ? [{ id: ar.id, code: ar.code }] : [] };
        }
        return { rows: [] };
      });

      const bkash = await resolveMfsAccounts(client, 'comp-1', 'BKASH');
      expect(bkash.mfsWalletAccount.code).toBe('1112');
      expect(bkash.mdrFeeAccount.code).toBe('5510');
      expect(bkash.arAccount.code).toBe('1120');

      const nagad = await resolveMfsAccounts(client, 'comp-1', 'NAGAD');
      expect(nagad.mfsWalletAccount.code).toBe('1113');
      expect(nagad.arAccount.code).toBe('1120');

      const ssl = await resolveMfsAccounts(client, 'comp-1', 'SSLCOMMERZ');
      expect(ssl.mfsWalletAccount.code).toBe('1111');
      expect(ssl.arAccount.code).toBe('1120');
    });

    it('auto-provisions 1112/5510/1120 cleanly on an empty COA that only has 1210 IT Equipment PPE', async () => {
      const accounts: AccountFixture[] = [
        {
          id: 'acc-1210',
          code: '1210',
          name_en: 'Computer Hardware & IT Equipment',
          account_type: 'ASSET',
          sub_category: 'NON_CURRENT_ASSET',
          control_subledger: 'FIXED_ASSETS',
          is_active: true,
        },
      ];
      const insertedCodes: string[] = [];

      const { client } = createMockClient((sql, params) => {
        if (sql.includes('INSERT INTO accounts')) {
          const code = sql.includes("'5510'") ? '5510' : sql.includes("'1120'") ? '1120' : (params[1] as string);
          insertedCodes.push(code);
          const created = { id: `gen-${code}`, code };
          accounts.push({
            id: created.id,
            code,
            name_en: code,
            account_type: code === '5510' ? 'EXPENSE' : 'ASSET',
            sub_category: code === '5510' ? 'FINANCE_COST' : 'CURRENT_ASSET',
            control_subledger: code === '1120' ? 'AR' : code === '5510' ? 'NONE' : 'BANK_MFS',
            is_active: true,
          });
          return { rows: [created] };
        }
        return { rows: [] };
      });

      const resolved = await resolveMfsAccounts(client, 'comp-1', 'BKASH');
      expect(resolved.mfsWalletAccount.code).toBe('1112');
      expect(resolved.mdrFeeAccount.code).toBe('5510');
      expect(resolved.arAccount.code).toBe('1120');
      expect(insertedCodes).toEqual(['1112', '5510', '1120']);
      expect(insertedCodes).not.toContain('1210');
    });

    it('routes unlinked MFS webhook to 2195 suspense without querying oldest customer (DR 1112 / DR 5510 / CR 2195)', async () => {
      const accounts = makeCanonicalAccounts();
      const companyId = '11111111-1111-4111-8111-111111111111';
      const secret = 'bkash-unit-secret';
      const payload = { externalTrxId: 'BKASH-TRX-900', amount: '1000.00', mdrFeeBps: 150, valueDate: '2026-11-10' };
      const rawPayload = JSON.stringify(payload);
      const signature = signHmac(rawPayload, secret);

      const { pool, sqlLog } = createMockClient((sql, params) => {
        if (sql.includes('FROM mfs_webhook_events') && sql.startsWith('SELECT')) return { rows: [] };
        if (sql.includes('FROM company_memberships')) return { rows: [{ user_id: 'user-1' }] };
        if (sql.includes('FROM bank_accounts b')) return { rows: [] };
        if (sql.includes('FROM accounts') && sql.includes('code = ANY')) {
          const codes = params[1] as string[];
          const found = accounts.find((a) => codes.includes(a.code));
          return { rows: found ? [{ id: found.id, code: found.code }] : [] };
        }
        if (sql.includes('FROM accounts') && sql.includes("control_subledger = 'SUSPENSE'")) {
          const suspense = accounts.find((a) => a.code === '2195')!;
          return { rows: [{ id: suspense.id, code: suspense.code, account_type: suspense.account_type }] };
        }
        if (sql.includes('FROM accounts') && sql.includes("control_subledger = 'AR'")) {
          const ar = accounts.find((a) => a.code === '1120')!;
          return { rows: [{ id: ar.id, code: ar.code }] };
        }
        if (sql.includes('FROM bank_accounts') && sql.includes('gl_account_id = $3')) {
          return { rows: [{ id: 'bank-mfs-1', status: 'ACTIVE' }] };
        }
        if (sql.includes('FROM periods')) {
          return {
            rows: [
              {
                id: 'per-1',
                company_id: companyId,
                fiscal_year_id: 'fy-1',
                code: '2026-11',
                label: 'November 2026',
                start_date: new Date('2026-11-01T00:00:00Z'),
                end_date: new Date('2026-11-30T00:00:00Z'),
                fiscal_start: new Date('2026-01-01T00:00:00Z'),
                status: 'OPEN',
              },
            ],
          };
        }
        if (sql.includes('FROM bank_reconciliations')) return { rows: [] };
        if (sql.includes('SELECT organisation_id FROM companies')) {
          return { rows: [{ organisation_id: '22222222-2222-4222-8222-222222222222' }] };
        }
        if (sql.includes('MAX(line_no)')) return { rows: [{ next_line: '1' }] };
        if (sql.includes('INSERT INTO bank_statement_lines')) return { rows: [{ id: 'stl-1' }] };
        if (sql.includes('INSERT INTO bank_statement_line_matches')) return { rows: [] };
        if (sql.includes('INSERT INTO mfs_webhook_events')) {
          return {
            rows: [
              {
                id: params[0],
                company_id: params[1],
                provider: params[2],
                external_trx_id: params[3],
                invoice_id: params[4],
                gross_amount_poisha: params[5],
                mdr_fee_bps: params[6],
                mdr_fee_poisha: params[7],
                net_settled_poisha: params[8],
                signature_verified: params[9],
                journal_id: params[10],
                settlement_status: params[11],
                suspense_account_id: params[12],
                suspense_journal_line_id: params[13],
                bank_account_id: params[14],
                sales_receipt_id: params[15],
                raw_payload: params[16],
                processed_at: new Date('2026-11-10T10:00:00Z'),
              },
            ],
          };
        }
        return { rows: [] };
      });

      const res = await processMfsWebhook(pool, {
        companyId,
        provider: 'BKASH',
        secret,
        signature,
        rawPayload,
        payload,
      });

      expect(res.replayed).toBe(false);
      expect(res.event.settlementStatus).toBe('SUSPENSE_OPEN');
      expect(res.event.suspenseAccountId).toBe('acc-2195');
      expect(res.event.salesReceiptId).toBeNull();
      expect(postedJournals).toHaveLength(1);
      const j = postedJournals[0]!;
      expect(j.lines).toEqual([
        { accountId: 'acc-1112', debit: '985.00', credit: '0', partyReference: null },
        { accountId: 'acc-5510', debit: '15.00', credit: '0', partyReference: null },
        { accountId: 'acc-2195', debit: '0', credit: '1000.00', partyReference: null },
      ]);
      expect(sqlLog.some((s) => s.includes('FROM parties') && s.includes('ORDER BY created_at ASC'))).toBe(false);
    });

    it('rejects unsigned or invalidly signed PGW batches with 401 INVALID_WEBHOOK_SIGNATURE without opening a DB transaction', async () => {
      const { pool } = createMockClient(() => ({ rows: [] }));

      await expect(
        reconcilePgwBatch(pool, {
          companyId: 'comp-1',
          provider: 'SSLCOMMERZ',
          batchReference: 'BATCH-UNSIGNED',
          settlementDate: '2026-11-10',
          secret: 'pgw-secret',
          transactions: [{ externalTrxId: 'SSL-1', amount: '500.00' }],
        }),
      ).rejects.toMatchObject({ statusCode: 401, code: 'INVALID_WEBHOOK_SIGNATURE' });

      await expect(
        reconcilePgwBatch(pool, {
          companyId: 'comp-1',
          provider: 'AAMARPAY',
          batchReference: 'BATCH-BAD-SIG',
          settlementDate: '2026-11-10',
          secret: 'pgw-secret',
          signature: 'bad-signature',
          transactions: [{ externalTrxId: 'AAM-1', amount: '500.00' }],
        }),
      ).rejects.toMatchObject({ statusCode: 401, code: 'INVALID_WEBHOOK_SIGNATURE' });

      expect(pool.connect).not.toHaveBeenCalled();
    });

    it('rolls back the entire PGW batch atomically in one transaction when a later item fails', async () => {
      const accounts = makeCanonicalAccounts();
      const companyId = '11111111-1111-4111-8111-111111111111';
      const inv1 = '22222222-2222-4222-8222-222222222221';
      const inv2 = '22222222-2222-4222-8222-222222222222';
      const secret = 'ssl-batch-secret';
      const transactions = [
        { externalTrxId: 'SSL-OK-1', invoiceId: inv1, amount: '500.00', mdrFeeBps: 250 },
        { externalTrxId: 'SSL-OVER-2', invoiceId: inv2, amount: '900.00', mdrFeeBps: 250 },
      ];
      const batchCanonical = JSON.stringify({
        provider: 'SSLCOMMERZ',
        batchReference: 'BATCH-ATOMIC-1',
        settlementDate: '2026-11-10',
        transactions,
      });
      const signature = signHmac(batchCanonical, secret);

      const { pool, sqlLog } = createMockClient((sql, params) => {
        if (sql.includes('FROM mfs_webhook_events') && sql.startsWith('SELECT')) return { rows: [] };
        if (sql.includes('FROM sales_documents sd')) {
          const docId = params[1] as string;
          return {
            rows: [
              {
                id: docId,
                company_id: companyId,
                branch_id: null,
                doc_type: 'SALES_INVOICE',
                doc_date: new Date('2026-11-01T00:00:00Z'),
                party_id: 'party-1',
                status: 'POSTED',
                gross_poisha: '100000',
                document_no: docId === inv1 ? 'INV-001' : 'INV-002',
                created_by: 'user-1',
                posted_by: 'user-1',
                party_code: 'CUST-1',
                party_name: 'Customer One',
                party_status: 'ACTIVE',
              },
            ],
          };
        }
        if (sql.includes('FROM sales_ar_open_items')) {
          const docId = params[1] as string;
          return { rows: [{ outstanding_poisha: docId === inv1 ? '50000' : '10000' }] };
        }
        if (sql.includes('FROM company_memberships')) return { rows: [{ user_id: 'user-1' }] };
        if (sql.includes('FROM bank_accounts b')) return { rows: [] };
        if (sql.includes('FROM accounts') && sql.includes('code = ANY')) {
          const codes = params[1] as string[];
          const found = accounts.find((a) => codes.includes(a.code));
          return { rows: found ? [{ id: found.id, code: found.code }] : [] };
        }
        if (sql.includes('FROM accounts') && sql.includes("control_subledger = 'AR'")) {
          return { rows: [{ id: 'acc-1120', code: '1120' }] };
        }
        if (sql.includes('FROM bank_accounts') && sql.includes('gl_account_id = $3')) {
          return { rows: [{ id: 'bank-1111', status: 'ACTIVE' }] };
        }
        if (sql.includes('FROM periods')) {
          return {
            rows: [
              {
                id: 'per-1',
                company_id: companyId,
                fiscal_year_id: 'fy-1',
                code: '2026-11',
                label: 'November 2026',
                start_date: new Date('2026-11-01T00:00:00Z'),
                end_date: new Date('2026-11-30T00:00:00Z'),
                fiscal_start: new Date('2026-01-01T00:00:00Z'),
                status: 'OPEN',
              },
            ],
          };
        }
        if (sql.includes('FROM bank_reconciliations')) return { rows: [] };
        if (sql.includes('SELECT organisation_id FROM companies')) {
          return { rows: [{ organisation_id: '22222222-2222-4222-8222-222222222222' }] };
        }
        if (sql.includes('FROM number_sequences')) {
          return { rows: [{ id: 'seq-rec', prefix: 'REC-', pad: 4, next_value: '1' }] };
        }
        if (sql.includes('MAX(line_no)')) return { rows: [{ next_line: '1' }] };
        if (sql.includes('INSERT INTO bank_statement_lines')) return { rows: [{ id: 'stl-1' }] };
        if (sql.includes('INSERT INTO mfs_webhook_events')) {
          return {
            rows: [
              {
                id: params[0],
                company_id: params[1],
                provider: params[2],
                external_trx_id: params[3],
                invoice_id: params[4],
                gross_amount_poisha: params[5],
                mdr_fee_bps: params[6],
                mdr_fee_poisha: params[7],
                net_settled_poisha: params[8],
                signature_verified: params[9],
                journal_id: params[10],
                settlement_status: params[11],
                suspense_account_id: params[12],
                suspense_journal_line_id: params[13],
                bank_account_id: params[14],
                sales_receipt_id: params[15],
                raw_payload: params[16],
                processed_at: new Date(),
              },
            ],
          };
        }
        return { rows: [] };
      });

      await expect(
        reconcilePgwBatch(pool, {
          companyId,
          provider: 'SSLCOMMERZ',
          batchReference: 'BATCH-ATOMIC-1',
          settlementDate: '2026-11-10',
          secret,
          signature,
          transactions,
        }),
      ).rejects.toMatchObject({
        statusCode: 409,
        code: 'SALES_RECEIPT_ALLOCATION_EXCEEDS_OPEN',
        details: expect.objectContaining({
          batchReference: 'BATCH-ATOMIC-1',
          failedTransactionIndex: 1,
          externalTrxId: 'SSL-OVER-2',
        }),
      });

      expect(pool.connect).toHaveBeenCalledTimes(1);
      expect(sqlLog).toContain('BEGIN');
      expect(sqlLog).toContain('ROLLBACK');
      expect(sqlLog).not.toContain('COMMIT');
    });
  });

  describe('2. Bangladesh Bank Statement CSV Polarity, Signed Amounts & Date Formats', () => {
    it('maps bank-perspective Debit/Dr to outflow (creditPoisha) and Credit/Cr to inflow (debitPoisha)', () => {
      const bracMapping = detectStatementMapping(['Date', 'Particulars', 'Ref', 'Debit', 'Credit', 'Balance']);
      expect(bracMapping.debit).toBe('Credit');
      expect(bracMapping.credit).toBe('Debit');

      const bracCsv = [
        'Date,Particulars,Ref,Debit,Credit,Balance',
        '15-Nov-2026,ATM Withdrawal,ATM-01,500.00,,9500.00',
        '16-Nov-2026,Customer EFT Receipt,EFT-02,,2000.00,11500.00',
      ].join('\n');
      const parsedBrac = parseStatementCsv(bracCsv);
      expect(parsedBrac.rows[0]!.errors).toEqual([]);
      expect(parsedBrac.rows[0]!.date).toBe('2026-11-15');
      expect(parsedBrac.rows[0]!.debitPoisha).toBe('0');
      expect(parsedBrac.rows[0]!.creditPoisha).toBe('50000');

      expect(parsedBrac.rows[1]!.errors).toEqual([]);
      expect(parsedBrac.rows[1]!.date).toBe('2026-11-16');
      expect(parsedBrac.rows[1]!.debitPoisha).toBe('200000');
      expect(parsedBrac.rows[1]!.creditPoisha).toBe('0');

      const dbblCsv = [
        'Tran Date,Narration,Dr,Cr,Running Balance',
        '5/1/2026,Supplier Payment,1250.50,,8749.50',
        '6/1/2026,Export Remittance,,4000.00,12749.50',
      ].join('\n');
      const parsedDbbl = parseStatementCsv(dbblCsv);
      expect(parsedDbbl.rows[0]!.date).toBe('2026-01-05');
      expect(parsedDbbl.rows[0]!.debitPoisha).toBe('0');
      expect(parsedDbbl.rows[0]!.creditPoisha).toBe('125050');
      expect(parsedDbbl.rows[1]!.date).toBe('2026-01-06');
      expect(parsedDbbl.rows[1]!.debitPoisha).toBe('400000');
      expect(parsedDbbl.rows[1]!.creditPoisha).toBe('0');
    });

    it('keeps accounting-perspective Deposit/Withdrawal and explicit ACCOUNTING perspective accurate', () => {
      const depositCsv = [
        'Date,Description,Withdrawal,Deposit,Balance',
        '2026-11-01,Rent Paid,1000.00,,9000.00',
        '2026-11-02,Sales Collection,,2500.00,11500.00',
      ].join('\n');
      const parsedDeposit = parseStatementCsv(depositCsv);
      expect(parsedDeposit.mapping.debit).toBe('Deposit');
      expect(parsedDeposit.mapping.credit).toBe('Withdrawal');
      expect(parsedDeposit.rows[0]!.debitPoisha).toBe('0');
      expect(parsedDeposit.rows[0]!.creditPoisha).toBe('100000');
      expect(parsedDeposit.rows[1]!.debitPoisha).toBe('250000');
      expect(parsedDeposit.rows[1]!.creditPoisha).toBe('0');

      const ledgerCsv = [
        'date,description,debit,credit,balance',
        '2026-11-03,Ledger deposit,300.00,,11800.00',
        '2026-11-04,Ledger withdrawal,,100.00,11700.00',
      ].join('\n');
      const parsedLedger = parseStatementCsv(ledgerCsv, { perspective: 'ACCOUNTING' });
      expect(parsedLedger.rows[0]!.debitPoisha).toBe('30000');
      expect(parsedLedger.rows[0]!.creditPoisha).toBe('0');
      expect(parsedLedger.rows[1]!.debitPoisha).toBe('0');
      expect(parsedLedger.rows[1]!.creditPoisha).toBe('10000');
    });

    it('parses single-column signed Amount (+ / - / parens / BDT) and DD-Mon-YYYY / D/M/YYYY / YYYY-MM-DD dates', () => {
      expect(parseStatementDate('2026-11-15')).toBe('2026-11-15');
      expect(parseStatementDate('15-Nov-2026')).toBe('2026-11-15');
      expect(parseStatementDate('5-Jan-2026')).toBe('2026-01-05');
      expect(parseStatementDate('5/1/2026')).toBe('2026-01-05');
      expect(parseStatementDate('29/02/2024')).toBe('2024-02-29');
      expect(parseStatementDate('31/02/2026')).toBeNull();
      expect(parseStatementDate('31-Feb-2026')).toBeNull();
      expect(parseStatementDate('2026-13-40')).toBeNull();

      const signedCsv = [
        'Date,Description,Reference,Amount,Balance',
        '15-Nov-2026,Inflow positive,S-1,+1500.00,11500.00',
        '5/11/2026,Outflow negative,S-2,-450.25,11049.75',
        '2026-11-06,Outflow parens,S-3,"(120.00)",10929.75',
        '2026-11-07,Outflow currency,S-4,BDT -50.00,10879.75',
        '2026-11-08,Inflow Cr suffix,S-5,"1,200.00 Cr",12079.75',
        '2026-11-09,Outflow Dr suffix,S-6,300.00 Dr,11779.75',
        '2026-11-10,Zero row,S-7,0.00,11779.75',
      ].join('\n');
      const parsed = parseStatementCsv(signedCsv);
      expect(parsed.mapping.amount).toBe('Amount');
      expect(parsed.rows[0]!.debitPoisha).toBe('150000');
      expect(parsed.rows[0]!.creditPoisha).toBe('0');
      expect(parsed.rows[1]!.debitPoisha).toBe('0');
      expect(parsed.rows[1]!.creditPoisha).toBe('45025');
      expect(parsed.rows[2]!.debitPoisha).toBe('0');
      expect(parsed.rows[2]!.creditPoisha).toBe('12000');
      expect(parsed.rows[3]!.debitPoisha).toBe('0');
      expect(parsed.rows[3]!.creditPoisha).toBe('5000');
      expect(parsed.rows[4]!.debitPoisha).toBe('120000');
      expect(parsed.rows[4]!.creditPoisha).toBe('0');
      expect(parsed.rows[5]!.debitPoisha).toBe('0');
      expect(parsed.rows[5]!.creditPoisha).toBe('30000');
      expect(parsed.rows[6]!.errors.some((e) => e.code === 'BANK_STATEMENT_AMOUNT_SIDE_INVALID')).toBe(true);
    });
  });

  describe('3. PDC Clearing Account, AR Control & Target Document Settlement', () => {
    it('resolves 1120 for INBOUND AR control (never 1210 PPE) and avoids 1120/1210 for PDC clearing', async () => {
      const accounts = makeCanonicalAccounts();
      const { client } = createMockClient((sql, params) => {
        if (sql.includes('FROM accounts') && sql.includes('id = $2')) {
          const acc = accounts.find((a) => a.id === params[1]);
          return { rows: acc ? [acc] : [] };
        }
        if (sql.includes('FROM accounts') && sql.includes('control_subledger = $2')) {
          const sub = params[1] as string;
          const matched = accounts.find((a) => a.control_subledger === sub && a.is_active);
          return { rows: matched ? [{ id: matched.id }] : [] };
        }
        if (sql.includes('FROM accounts') && sql.includes("code IN ('1115', '1186')")) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO accounts')) {
          return { rows: [{ id: 'acc-1115' }] };
        }
        return { rows: [] };
      });

      const inboundControl = await resolvePartyControlAccountId(client, 'comp-1', 'INBOUND');
      expect(inboundControl).toBe('acc-1120');
      expect(inboundControl).not.toBe('acc-1210');

      const outboundControl = await resolvePartyControlAccountId(client, 'comp-1', 'OUTBOUND');
      expect(outboundControl).toBe('acc-2110');

      const autoClearing = await resolvePdcClearingAccountId(client, 'comp-1', null);
      expect(autoClearing).toBe('acc-1115');
      expect(autoClearing).not.toBe('acc-1120');

      await expect(resolvePdcClearingAccountId(client, 'comp-1', 'acc-1120')).rejects.toMatchObject({
        statusCode: 400,
        code: 'INVALID_CLEARING_ACCOUNT',
      });
      await expect(resolvePdcClearingAccountId(client, 'comp-1', 'acc-1210')).rejects.toMatchObject({
        statusCode: 400,
        code: 'INVALID_CLEARING_ACCOUNT',
      });
    });

    it('records sales_receipts + sales_receipt_allocations and links settlement_receipt_id when clearing INBOUND PDC', async () => {
      const companyId = '11111111-1111-4111-8111-111111111111';
      const chequeId = '33333333-3333-4333-8333-333333333331';
      const invoiceId = '44444444-4444-4444-8444-444444444441';
      const insertedReceipts: unknown[][] = [];
      const insertedAllocations: unknown[][] = [];
      let updatedChequeParams: unknown[] | null = null;
      let clearedStatus = false;

      const { pool } = createMockClient((sql, params) => {
        if (sql.includes('FROM cheque_instruments c')) {
          return {
            rows: [
              {
                id: chequeId,
                company_id: companyId,
                direction: 'INBOUND',
                cheque_number: 'CHQ-7788',
                cheque_date: new Date('2026-11-10T00:00:00Z'),
                issue_or_receipt_date: new Date('2026-11-01T00:00:00Z'),
                bank_account_id: 'bank-1111',
                bank_account_name: 'Primary Bank',
                clearing_account_id: 'acc-1115',
                clearing_account_code: '1115',
                clearing_account_name: 'Cheques in Hand & PDC Clearing',
                party_id: 'party-cust',
                party_name: 'Acme BD',
                amount_poisha: '500000',
                drawer_bank_name: 'BRAC Bank',
                drawer_branch_name: 'Gulshan',
                routing_number: null,
                bacps_batch_no: null,
                status: clearedStatus ? 'CLEARED' : 'DEPOSITED_IN_CLEARING',
                target_document_id: invoiceId,
                settlement_receipt_id: updatedChequeParams ? (updatedChequeParams[5] as string) : null,
                settlement_payment_id: null,
                initial_journal_id: 'jrn-init-1',
                clearing_journal_id: updatedChequeParams ? (updatedChequeParams[2] as string) : null,
                bounce_reversal_journal_id: null,
                bounced_at: null,
                bounce_reason: null,
                created_by: 'user-1',
                created_at: new Date('2026-11-01T00:00:00Z'),
                updated_at: new Date('2026-11-12T00:00:00Z'),
              },
            ],
          };
        }
        if (sql.includes('FROM bank_accounts b')) {
          return {
            rows: [
              {
                id: 'bank-1111',
                company_id: companyId,
                name: 'Primary Bank',
                kind: 'BANK',
                provider: 'BRAC',
                masked_number: '****1111',
                branch: 'Gulshan',
                gl_account_id: 'acc-1111',
                gl_account_code: '1111',
                gl_account_name: 'Bank Current Account',
                status: 'ACTIVE',
                is_principal: true,
              },
            ],
          };
        }
        if (sql.includes('FROM periods')) {
          return {
            rows: [
              {
                id: 'per-1',
                company_id: companyId,
                fiscal_year_id: 'fy-1',
                code: '2026-11',
                label: 'November 2026',
                start_date: new Date('2026-11-01T00:00:00Z'),
                end_date: new Date('2026-11-30T00:00:00Z'),
                status: 'OPEN',
              },
            ],
          };
        }
        if (sql.includes('FROM sales_documents')) {
          return {
            rows: [
              {
                id: invoiceId,
                branch_id: 'branch-1',
                doc_type: 'SALES_INVOICE',
                party_id: 'party-cust',
                status: 'POSTED',
                gross_poisha: '500000',
                document_no: 'INV-2026-0001',
              },
            ],
          };
        }
        if (sql.includes('FROM sales_ar_open_items')) {
          return { rows: [{ outstanding_poisha: '500000' }] };
        }
        if (sql.includes('FROM cheque_instruments') && sql.includes('SUM(amount_poisha)')) {
          return { rows: [{ pending_poisha: '0' }] };
        }
        if (sql.includes('FROM fiscal_years')) {
          return { rows: [{ start_date: new Date('2026-01-01T00:00:00Z') }] };
        }
        if (sql.includes('FROM number_sequences')) {
          return { rows: [{ id: 'seq-rec', prefix: 'REC-', pad: 4, next_value: '12' }] };
        }
        if (sql.includes('INSERT INTO sales_receipts')) {
          insertedReceipts.push(params);
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO sales_receipt_allocations')) {
          insertedAllocations.push(params);
          return { rows: [] };
        }
        if (sql.includes('UPDATE cheque_instruments')) {
          updatedChequeParams = params;
          clearedStatus = true;
          return { rows: [] };
        }
        return { rows: [] };
      });

      const res = await clearPdcCheque(pool, {
        organisationId: 'org-1',
        companyId,
        actorUserId: 'user-1',
        sessionId: 'sess-1',
        ip: '127.0.0.1',
        userAgent: 'vitest',
        requestId: 'req-pdc-1',
        chequeId,
        clearingDate: '2026-11-12',
        bacpsBatchNo: 'BACPS-99',
      });

      expect(postedJournals).toHaveLength(1);
      expect(postedJournals[0]!.lines).toEqual([
        { accountId: 'acc-1111', debit: '5000.00', credit: '0', partyReference: null },
        { accountId: 'acc-1115', debit: '0', credit: '5000.00', partyReference: null },
      ]);
      expect(insertedReceipts).toHaveLength(1);
      expect(insertedReceipts[0]![3]).toBe('REC-2026-0012');
      expect(insertedReceipts[0]![10]).toBe(postedJournals[0]!.id);
      expect(insertedAllocations).toHaveLength(1);
      expect(insertedAllocations[0]![2]).toBe(invoiceId);
      expect(insertedAllocations[0]![3]).toBe('2026-11-12');
      expect(insertedAllocations[0]![4]).toBe('500000');
      expect(res.cheque.status).toBe('CLEARED');
      expect(res.cheque.settlementReceiptId).toBe(insertedReceipts[0]![0]);
    });

    it('records purchase_payments + purchase_payment_allocations and links settlement_payment_id when clearing OUTBOUND PDC', async () => {
      const companyId = '11111111-1111-4111-8111-111111111111';
      const chequeId = '33333333-3333-4333-8333-333333333332';
      const billId = '55555555-5555-4555-8555-555555555551';
      const insertedPayments: unknown[][] = [];
      const insertedAllocations: unknown[][] = [];
      let updatedChequeParams: unknown[] | null = null;
      let clearedStatus = false;

      const { pool } = createMockClient((sql, params) => {
        if (sql.includes('FROM cheque_instruments c')) {
          return {
            rows: [
              {
                id: chequeId,
                company_id: companyId,
                direction: 'OUTBOUND',
                cheque_number: 'CHQ-OUT-1',
                cheque_date: new Date('2026-11-10T00:00:00Z'),
                issue_or_receipt_date: new Date('2026-11-01T00:00:00Z'),
                bank_account_id: 'bank-1111',
                bank_account_name: 'Primary Bank',
                clearing_account_id: 'acc-1115',
                clearing_account_code: '1115',
                clearing_account_name: 'Cheques in Hand & PDC Clearing',
                party_id: 'party-sup',
                party_name: 'Dhaka Supplier',
                amount_poisha: '250000',
                drawer_bank_name: 'City Bank',
                drawer_branch_name: 'Motijheel',
                routing_number: null,
                bacps_batch_no: null,
                status: clearedStatus ? 'CLEARED' : 'ISSUED_PENDING',
                target_document_id: billId,
                settlement_receipt_id: null,
                settlement_payment_id: updatedChequeParams ? (updatedChequeParams[6] as string) : null,
                initial_journal_id: 'jrn-init-2',
                clearing_journal_id: updatedChequeParams ? (updatedChequeParams[2] as string) : null,
                bounce_reversal_journal_id: null,
                bounced_at: null,
                bounce_reason: null,
                created_by: 'user-1',
                created_at: new Date('2026-11-01T00:00:00Z'),
                updated_at: new Date('2026-11-12T00:00:00Z'),
              },
            ],
          };
        }
        if (sql.includes('FROM bank_accounts b')) {
          return {
            rows: [
              {
                id: 'bank-1111',
                company_id: companyId,
                name: 'Primary Bank',
                kind: 'BANK',
                provider: 'CITY',
                masked_number: '****1111',
                branch: 'Motijheel',
                gl_account_id: 'acc-1111',
                gl_account_code: '1111',
                gl_account_name: 'Bank Current Account',
                status: 'ACTIVE',
                is_principal: true,
              },
            ],
          };
        }
        if (sql.includes('FROM periods')) {
          return {
            rows: [
              {
                id: 'per-1',
                company_id: companyId,
                fiscal_year_id: 'fy-1',
                code: '2026-11',
                label: 'November 2026',
                start_date: new Date('2026-11-01T00:00:00Z'),
                end_date: new Date('2026-11-30T00:00:00Z'),
                status: 'OPEN',
              },
            ],
          };
        }
        if (sql.includes('FROM purchase_documents')) {
          return {
            rows: [
              {
                id: billId,
                branch_id: 'branch-1',
                doc_type: 'PURCHASE_BILL',
                party_id: 'party-sup',
                status: 'POSTED',
                gross_poisha: '250000',
                document_no: 'BILL-2026-0005',
              },
            ],
          };
        }
        if (sql.includes('FROM purchase_ap_open_items')) {
          return { rows: [{ outstanding_poisha: '250000' }] };
        }
        if (sql.includes('FROM cheque_instruments') && sql.includes('SUM(amount_poisha)')) {
          return { rows: [{ pending_poisha: '0' }] };
        }
        if (sql.includes('FROM fiscal_years')) {
          return { rows: [{ start_date: new Date('2026-01-01T00:00:00Z') }] };
        }
        if (sql.includes('FROM number_sequences')) {
          return { rows: [{ id: 'seq-pay', prefix: 'PAY-', pad: 4, next_value: '7' }] };
        }
        if (sql.includes('INSERT INTO purchase_payments')) {
          insertedPayments.push(params);
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO purchase_payment_allocations')) {
          insertedAllocations.push(params);
          return { rows: [] };
        }
        if (sql.includes('UPDATE cheque_instruments')) {
          updatedChequeParams = params;
          clearedStatus = true;
          return { rows: [] };
        }
        return { rows: [] };
      });

      const res = await clearPdcCheque(pool, {
        organisationId: 'org-1',
        companyId,
        actorUserId: 'user-1',
        sessionId: 'sess-1',
        ip: '127.0.0.1',
        userAgent: 'vitest',
        requestId: 'req-pdc-2',
        chequeId,
        clearingDate: '2026-11-12',
      });

      expect(postedJournals).toHaveLength(1);
      expect(postedJournals[0]!.lines).toEqual([
        { accountId: 'acc-1115', debit: '2500.00', credit: '0', partyReference: null },
        { accountId: 'acc-1111', debit: '0', credit: '2500.00', partyReference: null },
      ]);
      expect(insertedPayments).toHaveLength(1);
      expect(insertedPayments[0]![3]).toBe('PAY-2026-0007');
      expect(insertedAllocations).toHaveLength(1);
      expect(insertedAllocations[0]![3]).toBe(billId);
      expect(res.cheque.status).toBe('CLEARED');
      expect(res.cheque.settlementPaymentId).toBe(insertedPayments[0]![0]);
    });

    it('prevents subledger-vs-GL divergence by rejecting clearPdcCheque if open invoice balance is insufficient', async () => {
      const companyId = '11111111-1111-4111-8111-111111111111';
      const chequeId = '33333333-3333-4333-8333-333333333333';
      const invoiceId = '44444444-4444-4444-8444-444444444449';

      const { pool, sqlLog } = createMockClient((sql) => {
        if (sql.includes('FROM cheque_instruments c')) {
          return {
            rows: [
              {
                id: chequeId,
                company_id: companyId,
                direction: 'INBOUND',
                cheque_number: 'CHQ-OVER',
                cheque_date: new Date('2026-11-10T00:00:00Z'),
                issue_or_receipt_date: new Date('2026-11-01T00:00:00Z'),
                bank_account_id: 'bank-1111',
                bank_account_name: 'Primary Bank',
                clearing_account_id: 'acc-1115',
                clearing_account_code: '1115',
                clearing_account_name: 'Cheques in Hand',
                party_id: 'party-cust',
                party_name: 'Acme BD',
                amount_poisha: '500000',
                drawer_bank_name: 'BRAC',
                drawer_branch_name: null,
                routing_number: null,
                bacps_batch_no: null,
                status: 'IN_HAND',
                target_document_id: invoiceId,
                settlement_receipt_id: null,
                settlement_payment_id: null,
                initial_journal_id: 'jrn-1',
                clearing_journal_id: null,
                bounce_reversal_journal_id: null,
                bounced_at: null,
                bounce_reason: null,
                created_by: 'user-1',
                created_at: new Date(),
                updated_at: new Date(),
              },
            ],
          };
        }
        if (sql.includes('FROM bank_accounts b')) {
          return {
            rows: [
              {
                id: 'bank-1111',
                company_id: companyId,
                name: 'Primary Bank',
                kind: 'BANK',
                provider: 'BRAC',
                masked_number: null,
                branch: null,
                gl_account_id: 'acc-1111',
                gl_account_code: '1111',
                gl_account_name: 'Bank',
                status: 'ACTIVE',
                is_principal: true,
              },
            ],
          };
        }
        if (sql.includes('FROM periods')) {
          return {
            rows: [
              {
                id: 'per-1',
                company_id: companyId,
                fiscal_year_id: 'fy-1',
                code: '2026-11',
                label: 'November 2026',
                start_date: new Date('2026-11-01T00:00:00Z'),
                end_date: new Date('2026-11-30T00:00:00Z'),
                status: 'OPEN',
              },
            ],
          };
        }
        if (sql.includes('FROM sales_documents')) {
          return {
            rows: [
              {
                id: invoiceId,
                branch_id: null,
                doc_type: 'SALES_INVOICE',
                party_id: 'party-cust',
                status: 'POSTED',
                gross_poisha: '500000',
                document_no: 'INV-OVER',
              },
            ],
          };
        }
        if (sql.includes('FROM sales_ar_open_items')) {
          return { rows: [{ outstanding_poisha: '100000' }] };
        }
        if (sql.includes('FROM cheque_instruments') && sql.includes('SUM(amount_poisha)')) {
          return { rows: [{ pending_poisha: '0' }] };
        }
        return { rows: [] };
      });

      await expect(
        clearPdcCheque(pool, {
          organisationId: 'org-1',
          companyId,
          actorUserId: 'user-1',
          sessionId: 'sess-1',
          ip: '127.0.0.1',
          userAgent: 'vitest',
          requestId: 'req-pdc-3',
          chequeId,
          clearingDate: '2026-11-12',
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'SALES_RECEIPT_ALLOCATION_EXCEEDS_OPEN' });

      expect(postedJournals).toHaveLength(0);
      expect(sqlLog).toContain('ROLLBACK');
      expect(sqlLog).not.toContain('COMMIT');
    });

    it('reverses linked settlement_receipt_id when a previously cleared PDC bounces', async () => {
      const companyId = '11111111-1111-4111-8111-111111111111';
      const chequeId = '33333333-3333-4333-8333-333333333334';
      const receiptId = '66666666-6666-4666-8666-666666666661';
      let bounced = false;
      const reversedReceiptCalls: unknown[][] = [];

      const { pool } = createMockClient((sql, params) => {
        if (sql.includes('FROM cheque_instruments c')) {
          return {
            rows: [
              {
                id: chequeId,
                company_id: companyId,
                direction: 'INBOUND',
                cheque_number: 'CHQ-BOUNCE',
                cheque_date: new Date('2026-11-10T00:00:00Z'),
                issue_or_receipt_date: new Date('2026-11-01T00:00:00Z'),
                bank_account_id: 'bank-1111',
                bank_account_name: 'Primary Bank',
                clearing_account_id: 'acc-1115',
                clearing_account_code: '1115',
                clearing_account_name: 'Cheques in Hand',
                party_id: 'party-cust',
                party_name: 'Acme BD',
                amount_poisha: '500000',
                drawer_bank_name: 'BRAC',
                drawer_branch_name: null,
                routing_number: null,
                bacps_batch_no: null,
                status: bounced ? 'BOUNCED' : 'CLEARED',
                target_document_id: '44444444-4444-4444-8444-444444444441',
                settlement_receipt_id: receiptId,
                settlement_payment_id: null,
                initial_journal_id: 'jrn-init-1',
                clearing_journal_id: 'jrn-clr-1',
                bounce_reversal_journal_id: bounced ? 'jrn-rev-1' : null,
                bounced_at: bounced ? new Date('2026-11-13T00:00:00Z') : null,
                bounce_reason: bounced ? 'Insufficient funds' : null,
                created_by: 'user-1',
                created_at: new Date('2026-11-01T00:00:00Z'),
                updated_at: new Date('2026-11-13T00:00:00Z'),
              },
            ],
          };
        }
        if (sql.includes('UPDATE sales_receipts')) {
          reversedReceiptCalls.push(params);
          return { rows: [] };
        }
        if (sql.includes('UPDATE cheque_instruments')) {
          bounced = true;
          return { rows: [] };
        }
        return { rows: [] };
      });

      const res = await bouncePdcCheque(pool, {
        organisationId: 'org-1',
        companyId,
        actorUserId: 'user-1',
        sessionId: 'sess-1',
        ip: '127.0.0.1',
        userAgent: 'vitest',
        requestId: 'req-pdc-4',
        chequeId,
        bounceDate: '2026-11-13',
        reason: 'Insufficient funds',
      });

      expect(reversedReceiptCalls).toHaveLength(1);
      expect(reversedReceiptCalls[0]![1]).toBe(receiptId);
      expect(res.cheque.status).toBe('BOUNCED');
    });
  });

  describe('4. Customer Advance Account Fallback Removal (2152, never 2150)', () => {
    it('auto-provisions 2152 instead of falling back to 2150 Reverse-Charge VAT Payable, and rejects explicit 2150', async () => {
      const accounts = makeCanonicalAccounts().filter((a) => a.code !== '2152');
      let insertedParams: unknown[] | null = null;

      const { client } = createMockClient((sql, params) => {
        if (sql.includes('FROM accounts') && sql.includes('id = $2')) {
          const acc = accounts.find((a) => a.id === params[1]);
          return { rows: acc ? [acc] : [] };
        }
        if (sql.includes('FROM accounts') && sql.includes("code = '2152'") && !sql.includes('INSERT')) {
          return { rows: [] };
        }
        if (sql.includes('FROM accounts') && sql.includes("code = '2000'")) {
          return { rows: [{ id: 'acc-2000' }] };
        }
        if (sql.includes('INSERT INTO accounts')) {
          insertedParams = params;
          return {
            rows: [{ id: 'acc-2152-created', code: '2152', name_en: 'Customer Advances & Unearned Deposits' }],
          };
        }
        return { rows: [] };
      });

      const resolved = await resolveCustomerAdvanceLiabilityAccount(client, 'comp-1', null, 'user-1');
      expect(resolved.code).toBe('2152');
      expect(resolved.id).toBe('acc-2152-created');
      expect(insertedParams).toEqual(['comp-1', 'acc-2000', 'user-1']);

      await expect(
        resolveCustomerAdvanceLiabilityAccount(client, 'comp-1', 'acc-2150', 'user-1'),
      ).rejects.toMatchObject({
        statusCode: 400,
        code: 'ADVANCE_ACCOUNT_INVALID',
      });
    });
  });

  describe('5. Banking Route Idempotency In-Flight Deduplication', () => {
    it('deduplicates concurrent requests with the same Idempotency-Key and cleans up on failure', async () => {
      let executions = 0;
      let releaseFirst!: () => void;
      const firstGate = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });

      const key = `concurrent-${randomUUID()}`;
      const p1 = withOptionalIdempotency('pdc-register:comp-1', key, async (idemKey) => {
        executions += 1;
        await firstGate;
        return { chequeId: 'chq-1', keyUsed: idemKey };
      });
      const p2 = withOptionalIdempotency('pdc-register:comp-1', key, async () => {
        executions += 1;
        return { chequeId: 'chq-2', keyUsed: key };
      });

      releaseFirst();
      const [r1, r2] = await Promise.all([p1, p2]);
      expect(executions).toBe(1);
      expect(r1.replayed).toBe(false);
      expect(r2.replayed).toBe(true);
      expect(r2.result.chequeId).toBe('chq-1');
      expect(r2.result.replayed).toBe(true);

      // Failure must clean up in-flight state in finally so retries can succeed
      const failKey = `fail-retry-${randomUUID()}`;
      let attempts = 0;
      await expect(
        withOptionalIdempotency('pdc-clear:comp-1', failKey, async () => {
          attempts += 1;
          throw new AppError(503, 'TEMP_FAILURE', 'Transient error');
        }),
      ).rejects.toMatchObject({ statusCode: 503, code: 'TEMP_FAILURE' });

      const retryRes = await withOptionalIdempotency('pdc-clear:comp-1', failKey, async () => {
        attempts += 1;
        return { ok: true };
      });
      expect(attempts).toBe(2);
      expect(retryRes.replayed).toBe(false);
      expect(retryRes.result).toEqual({ ok: true });
    });
  });
});
