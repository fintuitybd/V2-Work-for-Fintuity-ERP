import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JournalDetailDto, SystemJournalInput } from '../../src/ledger/ledgerService.ts';
import { formatQuantity, parseStoredQuantity } from '../../src/inventory/quantity.ts';

const postedJournals: Array<{
  id: string;
  companyId: string;
  sourceModule: string;
  sourceDocId: string | null;
  sourceDocRef: string | null;
  idempotencyKey: string | null;
  status: string;
}> = [];
const reversedJournals: Array<{ journalId: string; reversalId: string }> = [];

vi.mock('../../src/ledger/ledgerService.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ledger/ledgerService.ts')>();
  return {
    ...actual,
    postSystemJournalWithinTransaction: vi.fn(async (_client: PoolClient, input: SystemJournalInput) => {
      if (input.idempotencyKey) {
        const existing = postedJournals.find(
          (j) => j.companyId === input.companyId && j.idempotencyKey === input.idempotencyKey,
        );
        if (existing) {
          return {
            id: existing.id,
            companyId: existing.companyId,
            journalNumber: 'JRN-REPLAY',
            status: existing.status,
          } as unknown as JournalDetailDto;
        }
      }
      const journalId = randomUUID();
      postedJournals.push({
        id: journalId,
        companyId: input.companyId,
        sourceModule: input.sourceModule,
        sourceDocId: input.sourceDocId ?? null,
        sourceDocRef: input.sourceDocRef ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
        status: 'POSTED',
      });
      return {
        id: journalId,
        companyId: input.companyId,
        journalNumber: `JRN-${postedJournals.length}`,
        status: 'POSTED',
      } as unknown as JournalDetailDto;
    }),
    reverseJournalWithinTransaction: vi.fn(async (_client: PoolClient, input: { journalId: string }) => {
      const reversalId = randomUUID();
      reversedJournals.push({ journalId: input.journalId, reversalId });
      return {
        original: { id: input.journalId },
        reversal: { id: reversalId, journalNumber: `REV-${reversedJournals.length}` },
      };
    }),
  };
});

vi.mock('../../src/inventory/inventoryService.ts', () => ({
  planPurchaseStockReceipt: vi.fn(async () => ({ items: [] })),
  applyPurchaseStockReceipt: vi.fn(async () => new Map<string, string>()),
  planPurchaseDebitNoteStockReturn: vi.fn(async () => ({ items: [] })),
  applyPurchaseDebitNoteStockReturn: vi.fn(async () => new Map<string, string>()),
  planDocumentStockReversal: vi.fn(async () => ({ items: [] })),
  applyDocumentStockReversal: vi.fn(async () => undefined),
}));

vi.mock('../../src/company/settingsService.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/company/settingsService.ts')>();
  return {
    ...actual,
    getCompanySettings: vi.fn(async () => ({
      reportingFramework: 'IFRS_FOR_SMES_BFRS',
      timezone: 'Asia/Dhaka',
      baseCurrency: 'BDT',
      approvalThresholds: { highValuePoisha: '1000000000' },
      tax: { withholdingEntity: false },
    })),
  };
});

vi.mock('../../src/company/taxRateService.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/company/taxRateService.ts')>();
  return {
    ...actual,
    getStoredTaxRateOverrides: vi.fn(async () => null),
  };
});

vi.mock('../../src/purchases/tax.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/purchases/tax.ts')>();
  return {
    ...actual,
    requireApprovedPurchaseTaxPolicy: vi.fn(async () => ({
      inputVatAccountId: 'acc-vat',
      vdsPayableAccountId: 'acc-vds',
      tdsPayableAccountId: 'acc-tds',
      reverseChargePayableAccountId: 'acc-rc',
    })),
  };
});

import {
  approvePayrollRun,
  calculateAnnualSalaryTaxPoisha,
  calculateMonthlySalaryTdsPoisha,
  calculateOvertimePoisha,
  computeEmploymentProration,
  computeOrSavePayrollDraft,
  disbursePayrollRun,
  prorateAmountPoisha,
  tax_slabs_2024,
} from '../../src/payroll/payrollService.ts';
import {
  createGoodsReceivedNote,
  postPurchaseDocument,
  reversePurchaseDocument,
  validateThreeWayMatch,
} from '../../src/purchases/purchaseService.ts';

interface MockPayrollRun {
  id: string;
  company_id: string;
  period_id: string;
  batch_date: Date;
  total_basic_poisha: string;
  total_gross_poisha: string;
  total_ot_poisha: string;
  total_bonus_poisha: string;
  total_tds_poisha: string;
  total_pf_employee_poisha: string;
  total_pf_employer_poisha: string;
  net_payable_poisha: string;
  status: 'DRAFT' | 'APPROVED' | 'POSTED' | 'DISBURSED';
  tax_rule_version?: string;
  payout_snapshot_status?: string;
  payout_snapshot_frozen_at?: Date | null;
  payout_snapshot_hash?: string | null;
  journal_id: string | null;
  disbursement_journal_id?: string | null;
  disbursed_at?: Date | null;
  disbursed_by?: string | null;
  created_by: string | null;
  approved_by: string | null;
  approved_at: Date | null;
  posted_by: string | null;
  posted_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface MockPayrollRunLine {
  id: string;
  company_id: string;
  run_id: string;
  employee_id: string;
  period_days?: number;
  eligible_days?: number;
  proration_basis?: string;
  effective_start_date?: string | null;
  effective_end_date?: string | null;
  basic_poisha: string;
  hra_poisha: string;
  medical_poisha: string;
  conveyance_poisha: string;
  ot_hours_scaled: number;
  ot_amount_poisha: string;
  festival_bonus_poisha: string;
  gross_pay_poisha: string;
  pf_employee_poisha: string;
  pf_employer_poisha: string;
  tds_poisha: string;
  net_pay_poisha: string;
  snapshot_employee_code?: string | null;
  snapshot_name_en?: string | null;
  snapshot_name_bn?: string | null;
  snapshot_worker_classification?: string | null;
  snapshot_branch_name_en?: string | null;
  snapshot_etin?: string | null;
  snapshot_payment_channel?: string | null;
  snapshot_bank_name?: string | null;
  snapshot_bank_account_number?: string | null;
  snapshot_bank_routing_number?: string | null;
  snapshot_mfs_number?: string | null;
  snapshot_status?: string;
  snapshot_frozen_at?: Date | null;
}

interface MockAuditEvent {
  id: string;
  company_id: string;
  actor_user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  after_json: Record<string, unknown> | null;
  created_at: Date;
}

interface MockPo {
  id: string;
  company_id: string;
  party_id: string;
  po_number: string;
  po_date: string;
  status: string;
  notes: string | null;
  subtotal_poisha: string;
  vat_poisha: string;
  gross_poisha: string;
  created_at: Date;
}

interface MockPoLine {
  id: string;
  company_id: string;
  po_id: string;
  line_no: number;
  item_id: string | null;
  description_en: string;
  unit: string;
  quantity: string;
  received_quantity: string;
  billed_quantity: string;
  unit_price_poisha: string;
  tax_rate_bps: number;
  line_total_poisha: string;
}

interface MockGrn {
  id: string;
  company_id: string;
  po_id: string | null;
  party_id: string;
  warehouse_id: string;
  grn_number: string;
  grn_date: Date;
  challan_no: string | null;
  status: string;
  notes: string | null;
  created_at: Date;
}

interface MockGrnLine {
  id: string;
  company_id: string;
  grn_id: string;
  po_line_id: string | null;
  line_no: number;
  item_id: string | null;
  description_en: string;
  quantity_received: string;
  quantity_accepted: string;
  unit: string;
  unit_cost_poisha: string;
}

interface MockPurchaseDoc {
  id: string;
  company_id: string;
  branch_id: string | null;
  doc_type: string;
  status: string;
  document_no: string | null;
  supplier_invoice_no: string;
  supplier_invoice_date: Date;
  supplier_mushak63_serial: string | null;
  supplier_mushak63_date: Date | null;
  reverse_charge_challan_reference: string | null;
  attachment_reference: string | null;
  party_id: string;
  supplier_bin: string | null;
  supplier_tin: string | null;
  supplier_tin_missing: boolean;
  doc_date: Date;
  due_date: Date;
  payment_terms_days: number;
  currency: string;
  narration_en: string;
  narration_bn: string | null;
  payment_method: string;
  vds_applicable: boolean;
  tds_nature: string;
  withholding_entity: boolean;
  subtotal_poisha: string;
  discount_poisha: string;
  vat_poisha: string;
  supplier_vat_poisha: string;
  reverse_charge_vat_poisha: string;
  vat_claimable_poisha: string;
  vat_disallowed_poisha: string;
  cost_poisha: string;
  gross_poisha: string;
  vds_poisha: string;
  tds_poisha: string;
  net_payable_poisha: string;
  original_document_id: string | null;
  mushak_68_number: string | null;
  debit_reason: string | null;
  po_id: string | null;
  grn_id: string | null;
  custom_house_code: string | null;
  boe_number: string | null;
  boe_date: string | null;
  assessable_value_poisha: string;
  cd_poisha: string;
  rd_poisha: string;
  sd_poisha: string;
  import_vat_poisha: string;
  ait_import_poisha: string;
  at_import_poisha: string;
  tax_pack_version: string;
  tax_decision_state: string;
  tax_snapshot_json: Record<string, unknown>;
  created_by: string;
  approved_by: string | null;
  approved_at: Date | null;
  posted_by: string | null;
  posted_at: Date | null;
  reversed_by: string | null;
  reversed_at: Date | null;
  posting_idempotency_key: string | null;
  reversal_journal_id: string | null;
  created_at: Date;
  updated_at: Date;
}

interface MockPurchaseDocLine {
  id: string;
  company_id: string;
  document_id: string;
  line_no: number;
  item_id: string | null;
  description_en: string;
  description_bn: string | null;
  quantity: string;
  unit: string;
  unit_price_poisha: string;
  discount_poisha: string;
  tax_category: string;
  account_id: string;
  warehouse_id: string | null;
  stock_movement_id: string | null;
}

function createPayrollDbHarness() {
  const companyId = 'comp-1';
  const orgId = 'org-1';
  const periodId = 'period-2026-10';
  const makerUserId = 'user-maker';
  const checkerUserId = 'user-checker';

  const employees = [
    {
      id: 'emp-1',
      company_id: companyId,
      branch_id: null,
      employee_code: 'EMP-001',
      name_en: 'Karim Rahman',
      name_bn: null,
      worker_classification: 'PERMANENT',
      nid_number: null,
      etin: '123456789012',
      joining_date: new Date('2024-01-01T00:00:00'),
      basic_salary_poisha: '5200000',
      hra_poisha: '2600000',
      medical_poisha: '500000',
      conveyance_poisha: '500000',
      pf_enrolled: true,
      pf_rate_bps: 1000,
      payment_channel: 'BANK',
      bank_name: 'BRAC Bank',
      bank_account_number: '1501203948501001',
      bank_routing_number: '060261726',
      mfs_number: null,
      status: 'ACTIVE',
      created_at: new Date('2026-01-01T00:00:00Z'),
      updated_at: new Date('2026-01-01T00:00:00Z'),
    },
  ];
  const runs: MockPayrollRun[] = [];
  const runLines: MockPayrollRunLine[] = [];
  const disbursements: Array<{
    id: string;
    company_id: string;
    run_id: string;
    payment_channel: string;
    bank_account_id: string;
    gl_account_id: string;
    journal_id: string;
    settlement_date: string;
    amount_poisha: string;
    line_count: number;
    evidence_reference: string | null;
    idempotency_key: string | null;
    request_fingerprint: string | null;
    disbursed_by: string | null;
    created_at: Date;
  }> = [];
  const auditEvents: MockAuditEvent[] = [];
  const accounts = [
    { id: 'acc-5205', company_id: companyId, code: '5205' },
    { id: 'acc-2141', company_id: companyId, code: '2141' },
    { id: 'acc-2142', company_id: companyId, code: '2142' },
    { id: 'acc-2170', company_id: companyId, code: '2170' },
    { id: 'acc-1111', company_id: companyId, code: '1111' },
  ];
  const bankAccounts = [
    {
      id: 'bank-1',
      company_id: companyId,
      name: 'Main Operating Bank',
      kind: 'BANK',
      provider: null,
      gl_account_id: 'acc-1111',
      status: 'ACTIVE',
      created_at: new Date(),
    },
  ];

  const client = {
    query: vi.fn(async (rawSql: string, params: unknown[] = []) => {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
      if (sql.startsWith('SELECT to_regclass')) return { rows: [{ rel: null }], rowCount: 1 };
      if (sql.startsWith('SELECT id, code AS period_code')) {
        return {
          rows: [
            {
              id: periodId,
              period_code: '2026-10',
              status: 'OPEN',
              start_date: new Date('2026-10-01T00:00:00'),
              end_date: new Date('2026-10-31T00:00:00'),
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.startsWith('SELECT id, status FROM payroll_runs WHERE company_id = $1 AND period_id = $2')) {
        const match = runs.find((r) => r.company_id === params[0] && r.period_id === params[1]);
        return { rows: match ? [{ id: match.id, status: match.status }] : [], rowCount: match ? 1 : 0 };
      }
      if (sql.startsWith('SELECT * FROM payroll_employees WHERE company_id = $1 AND joining_date <= $3::date')) {
        const periodStart = params[1] as string;
        const periodEnd = params[2] as string;
        const matched = employees.filter((e: any) => {
          const jDate = typeof e.joining_date === 'string' ? e.joining_date : e.joining_date.toISOString().slice(0, 10);
          const sDate = e.separation_date
            ? typeof e.separation_date === 'string'
              ? e.separation_date
              : e.separation_date.toISOString().slice(0, 10)
            : null;
          if (jDate > periodEnd) return false;
          if (sDate) return sDate >= periodStart;
          return e.status === 'ACTIVE';
        });
        return { rows: matched, rowCount: matched.length };
      }
      if (sql.startsWith('INSERT INTO payroll_runs')) {
        const now = new Date();
        runs.push({
          id: params[0] as string,
          company_id: params[1] as string,
          period_id: params[2] as string,
          batch_date: new Date(`${params[3] as string}T00:00:00`),
          tax_rule_version: params[4] as string,
          total_basic_poisha: params[6] as string,
          total_gross_poisha: params[7] as string,
          total_ot_poisha: params[8] as string,
          total_bonus_poisha: params[9] as string,
          total_tds_poisha: params[10] as string,
          total_pf_employee_poisha: params[11] as string,
          total_pf_employer_poisha: params[12] as string,
          net_payable_poisha: params[13] as string,
          status: 'DRAFT',
          payout_snapshot_status: 'UNFROZEN',
          payout_snapshot_frozen_at: null,
          payout_snapshot_hash: null,
          journal_id: null,
          disbursement_journal_id: null,
          disbursed_at: null,
          disbursed_by: null,
          created_by: params[14] as string,
          approved_by: null,
          approved_at: null,
          posted_by: null,
          posted_at: null,
          created_at: now,
          updated_at: now,
        });
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith('INSERT INTO payroll_run_lines')) {
        runLines.push({
          id: params[0] as string,
          company_id: params[1] as string,
          run_id: params[2] as string,
          employee_id: params[3] as string,
          period_days: Number(params[4]),
          eligible_days: Number(params[5]),
          proration_basis: 'CALENDAR_DAYS',
          effective_start_date: params[6] as string,
          effective_end_date: params[7] as string,
          basic_poisha: params[8] as string,
          hra_poisha: params[9] as string,
          medical_poisha: params[10] as string,
          conveyance_poisha: params[11] as string,
          ot_hours_scaled: params[12] as number,
          ot_amount_poisha: params[13] as string,
          festival_bonus_poisha: params[14] as string,
          gross_pay_poisha: params[15] as string,
          pf_employee_poisha: params[16] as string,
          pf_employer_poisha: params[17] as string,
          tds_poisha: params[18] as string,
          net_pay_poisha: params[19] as string,
          snapshot_status: 'DRAFT_LIVE',
          snapshot_frozen_at: null,
        });
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith('SELECT organisation_id FROM companies')) {
        return { rows: [{ organisation_id: orgId }], rowCount: 1 };
      }
      if (sql.startsWith('INSERT INTO audit_events')) {
        auditEvents.push({
          id: randomUUID(),
          company_id: params[1] as string,
          actor_user_id: (params[2] as string | null) ?? null,
          action: params[4] as string,
          entity_type: params[5] as string,
          entity_id: (params[6] as string | null) ?? null,
          after_json: (params[8] as Record<string, unknown> | null) ?? null,
          created_at: new Date(),
        });
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith('SELECT r.*, p.code AS period_code, j.journal_number')) {
        const run = runs.find((r) => r.company_id === params[0] && r.id === params[1]);
        if (!run) return { rows: [], rowCount: 0 };
        return {
          rows: [
            { ...run, period_code: '2026-10', journal_number: null, approved_by_name: null, posted_by_name: null },
          ],
          rowCount: 1,
        };
      }
      if (sql.startsWith('SELECT l.*, CASE WHEN l.snapshot_status')) {
        const rows = runLines
          .filter((l) => l.company_id === params[0] && l.run_id === params[1])
          .map((l) => {
            const emp = employees.find((e) => e.id === l.employee_id)!;
            const frozen = l.snapshot_status === 'FROZEN_AT_APPROVAL';
            return {
              ...l,
              employee_code: frozen ? l.snapshot_employee_code : emp.employee_code,
              employee_name_en: frozen ? l.snapshot_name_en : emp.name_en,
              employee_name_bn: frozen ? l.snapshot_name_bn : emp.name_bn,
              worker_classification: frozen ? l.snapshot_worker_classification : emp.worker_classification,
              payment_channel: frozen ? l.snapshot_payment_channel : emp.payment_channel,
              bank_name: frozen ? l.snapshot_bank_name : emp.bank_name,
              bank_account_number: frozen ? l.snapshot_bank_account_number : emp.bank_account_number,
              bank_routing_number: frozen ? l.snapshot_bank_routing_number : emp.bank_routing_number,
              mfs_number: frozen ? l.snapshot_mfs_number : emp.mfs_number,
              etin: frozen ? l.snapshot_etin : emp.etin,
              branch_name_en: frozen ? l.snapshot_branch_name_en : null,
            };
          });
        return { rows, rowCount: rows.length };
      }
      if (sql.startsWith('SELECT pd.*, ba.name AS bank_account_name')) {
        const rows = disbursements
          .filter((d) => d.company_id === params[0] && d.run_id === params[1])
          .map((d) => {
            const ba = bankAccounts.find((b) => b.id === d.bank_account_id);
            return {
              ...d,
              bank_account_name: ba?.name ?? null,
              bank_account_kind: ba?.kind ?? null,
              bank_account_provider: ba?.provider ?? null,
              journal_number: null,
            };
          });
        return { rows, rowCount: rows.length };
      }
      if (sql.startsWith('SELECT id, status, created_by') && sql.includes('FROM payroll_runs')) {
        const run = runs.find((r) => r.company_id === params[0] && r.id === params[1]);
        return {
          rows: run
            ? [{ id: run.id, status: run.status, created_by: run.created_by, tax_rule_version: run.tax_rule_version }]
            : [],
          rowCount: run ? 1 : 0,
        };
      }
      if (sql.includes("FROM audit_events WHERE company_id = $1 AND action = 'payroll.run_approved'")) {
        const matches = auditEvents.filter(
          (e) =>
            e.company_id === params[0] &&
            e.action === 'payroll.run_approved' &&
            e.after_json?.idempotencyKey === params[1],
        );
        const last = matches[matches.length - 1];
        return {
          rows: last ? [{ id: last.id, entity_id: last.entity_id, actor_user_id: last.actor_user_id }] : [],
          rowCount: last ? 1 : 0,
        };
      }
      if (sql.startsWith('SELECT l.id, l.employee_id, l.net_pay_poisha')) {
        const rows = runLines
          .filter((l) => l.company_id === params[0] && l.run_id === params[1])
          .map((l) => {
            const emp = employees.find((e) => e.id === l.employee_id)!;
            return {
              id: l.id,
              employee_id: l.employee_id,
              net_pay_poisha: l.net_pay_poisha,
              employee_code: emp.employee_code,
              name_en: emp.name_en,
              name_bn: emp.name_bn,
              worker_classification: emp.worker_classification,
              etin: emp.etin,
              payment_channel: emp.payment_channel,
              bank_name: emp.bank_name,
              bank_account_number: emp.bank_account_number,
              bank_routing_number: emp.bank_routing_number,
              mfs_number: emp.mfs_number,
              branch_name_en: null,
            };
          });
        return { rows, rowCount: rows.length };
      }
      if (sql.startsWith('UPDATE payroll_run_lines SET snapshot_employee_code = $3')) {
        const line = runLines.find((l) => l.company_id === params[0] && l.id === params[1]);
        if (!line) return { rows: [], rowCount: 0 };
        line.snapshot_employee_code = params[2] as string;
        line.snapshot_name_en = params[3] as string;
        line.snapshot_name_bn = (params[4] as string | null) ?? null;
        line.snapshot_worker_classification = params[5] as string;
        line.snapshot_branch_name_en = (params[6] as string | null) ?? null;
        line.snapshot_etin = (params[7] as string | null) ?? null;
        line.snapshot_payment_channel = params[8] as string;
        line.snapshot_bank_name = (params[9] as string | null) ?? null;
        line.snapshot_bank_account_number = (params[10] as string | null) ?? null;
        line.snapshot_bank_routing_number = (params[11] as string | null) ?? null;
        line.snapshot_mfs_number = (params[12] as string | null) ?? null;
        line.snapshot_status = 'FROZEN_AT_APPROVAL';
        line.snapshot_frozen_at = params[13] as Date;
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith("UPDATE payroll_runs SET status = 'APPROVED'")) {
        const run = runs.find((r) => r.company_id === params[0] && r.id === params[1] && r.status === 'DRAFT');
        if (!run) return { rows: [], rowCount: 0 };
        run.status = 'APPROVED';
        run.approved_by = params[2] as string;
        run.approved_at = params[3] as Date;
        run.payout_snapshot_status = 'FROZEN';
        run.payout_snapshot_frozen_at = params[3] as Date;
        run.payout_snapshot_hash = params[4] as string;
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith('SELECT r.*, p.code AS period_code FROM payroll_runs r')) {
        const run = runs.find((r) => r.company_id === params[0] && r.id === params[1]);
        return { rows: run ? [{ ...run, period_code: '2026-10' }] : [], rowCount: run ? 1 : 0 };
      }
      if (sql.includes("FROM audit_events WHERE company_id = $1 AND action = 'payroll.run_disbursed'")) {
        const matches = auditEvents.filter(
          (e) =>
            e.company_id === params[0] &&
            e.action === 'payroll.run_disbursed' &&
            e.after_json?.idempotencyKey === params[1],
        );
        const last = matches[matches.length - 1];
        return {
          rows: last ? [{ id: last.id, entity_id: last.entity_id, after_json: last.after_json }] : [],
          rowCount: last ? 1 : 0,
        };
      }
      if (sql.startsWith('SELECT CASE WHEN l.snapshot_status')) {
        const rows = runLines
          .filter((l) => l.company_id === params[0] && l.run_id === params[1])
          .map((l) => {
            const emp = employees.find((e) => e.id === l.employee_id)!;
            const channel =
              l.snapshot_status === 'FROZEN_AT_APPROVAL' ? l.snapshot_payment_channel : emp.payment_channel;
            return { payment_channel: channel, net_pay_poisha: l.net_pay_poisha };
          });
        return { rows, rowCount: rows.length };
      }
      if (sql.startsWith('SELECT payment_channel, amount_poisha, journal_id FROM payroll_disbursements')) {
        const rows = disbursements.filter((d) => d.company_id === params[0] && d.run_id === params[1]);
        return { rows, rowCount: rows.length };
      }
      if (sql.startsWith('SELECT id, name, kind, provider, gl_account_id FROM bank_accounts')) {
        const bank = bankAccounts.find(
          (b) => b.company_id === params[0] && b.id === params[1] && b.status === 'ACTIVE',
        );
        return { rows: bank ? [bank] : [], rowCount: bank ? 1 : 0 };
      }
      if (sql.startsWith('SELECT id, code FROM accounts WHERE company_id = $1 AND code = ANY($2)')) {
        const codes = params[1] as string[];
        const rows = accounts.filter((a) => a.company_id === params[0] && codes.includes(a.code));
        return { rows, rowCount: rows.length };
      }
      if (sql.startsWith('SELECT id FROM sessions')) {
        return { rows: [{ id: 'sess-1' }], rowCount: 1 };
      }
      if (sql.startsWith('INSERT INTO payroll_disbursements')) {
        disbursements.push({
          id: params[0] as string,
          company_id: params[1] as string,
          run_id: params[2] as string,
          payment_channel: params[3] as string,
          bank_account_id: params[4] as string,
          gl_account_id: params[5] as string,
          journal_id: params[6] as string,
          settlement_date: params[7] as string,
          amount_poisha: params[8] as string,
          line_count: Number(params[9]),
          evidence_reference: (params[10] as string | null) ?? null,
          idempotency_key: (params[11] as string | null) ?? null,
          request_fingerprint: (params[12] as string | null) ?? null,
          disbursed_by: (params[13] as string | null) ?? null,
          created_at: new Date(),
        });
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith("UPDATE payroll_runs SET status = 'DISBURSED'")) {
        const run = runs.find((r) => r.company_id === params[0] && r.id === params[1] && r.status === 'POSTED');
        if (!run) return { rows: [], rowCount: 0 };
        run.status = 'DISBURSED';
        if (params.length >= 4) {
          run.disbursement_journal_id = (params[2] as string | null) ?? run.disbursement_journal_id ?? null;
          run.disbursed_by = (params[3] as string | null) ?? null;
        }
        run.disbursed_at = new Date();
        run.updated_at = new Date();
        return { rows: [], rowCount: 1 };
      }
      throw new Error(`Unhandled Payroll Mock SQL: ${sql}`);
    }),
    release: vi.fn(),
  };

  const pool = {
    connect: vi.fn(async () => client as unknown as PoolClient),
    query: client.query,
  } as unknown as Pool;

  return { pool, companyId, periodId, makerUserId, checkerUserId, runs, runLines, auditEvents };
}

function createPurchasesDbHarness() {
  const companyId = 'comp-1';
  const orgId = 'org-1';
  const actorUserId = 'user-1';
  const partyId = 'party-sup-1';
  const warehouseId = 'wh-1';
  const itemA = {
    id: 'item-a',
    sku: 'SKU-A',
    name_en: 'Cotton Fabric Roll',
    name_bn: null,
    unit: 'KG',
    is_stock_item: true,
    default_tax_category: 'STANDARD_15',
    inventory_account_id: 'acc-inv',
    expense_account_id: null,
    status: 'ACTIVE',
  };
  const itemB = {
    id: 'item-b',
    sku: 'SKU-B',
    name_en: 'Polyester Thread',
    name_bn: null,
    unit: 'KG',
    is_stock_item: true,
    default_tax_category: 'STANDARD_15',
    inventory_account_id: 'acc-inv',
    expense_account_id: null,
    status: 'ACTIVE',
  };

  const items = [itemA, itemB];
  const parties = [
    {
      id: partyId,
      code: 'SUP-001',
      name_en: 'Dhaka Textiles Ltd.',
      name_bn: null,
      bin: '1234567890123',
      tin: '123456789012',
      psr_verified: true,
      type: 'SUPPLIER',
      credit_days: 30,
      status: 'ACTIVE',
    },
  ];
  const accounts = [
    {
      id: 'acc-ap',
      company_id: companyId,
      code: '2110',
      name_en: 'Trade AP',
      is_active: true,
      account_type: 'LIABILITY',
      control_subledger: 'AP',
    },
    {
      id: 'acc-inv',
      company_id: companyId,
      code: '1310',
      name_en: 'Inventory',
      is_active: true,
      account_type: 'ASSET',
      control_subledger: 'INVENTORY',
    },
  ];
  const purchaseOrders: MockPo[] = [];
  const purchaseOrderLines: MockPoLine[] = [];
  const grns: MockGrn[] = [];
  const grnLines: MockGrnLine[] = [];
  const docs: MockPurchaseDoc[] = [];
  const docLines: MockPurchaseDocLine[] = [];
  const auditEvents: MockAuditEvent[] = [];
  let seqCounter = 1;

  const client = {
    query: vi.fn(async (rawSql: string, params: unknown[] = []) => {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
      if (sql.startsWith('SELECT pg_advisory_xact_lock')) return { rows: [], rowCount: 0 };

      // Posting idempotency key lookup
      if (
        sql.startsWith(
          'SELECT id, status FROM purchase_documents WHERE company_id = $1 AND posting_idempotency_key = $2',
        )
      ) {
        const doc = docs.find((d) => d.company_id === params[0] && d.posting_idempotency_key === params[1]);
        return { rows: doc ? [{ id: doc.id, status: doc.status }] : [], rowCount: doc ? 1 : 0 };
      }

      // loadDocumentRow / getPurchaseDocument
      if (sql.startsWith('SELECT d.id, d.company_id, d.branch_id')) {
        const doc = docs.find((d) => d.company_id === params[0] && d.id === params[1]);
        if (!doc) return { rows: [], rowCount: 0 };
        const party = parties.find((p) => p.id === doc.party_id)!;
        const j = postedJournals.find((jn) => jn.sourceModule === 'PURCHASES' && jn.sourceDocId === doc.id);
        return {
          rows: [
            {
              ...doc,
              branch_code: null,
              branch_name: null,
              party_code: party.code,
              party_name_en: party.name_en,
              party_name_bn: party.name_bn,
              created_by_name: 'Accountant',
              approved_by_name: null,
              posted_by_name: null,
              reversed_by_name: null,
              journal_id: j?.id ?? null,
              journal_number: j ? 'JRN-1' : null,
              journal_status: j?.status ?? null,
              ap_outstanding_poisha: doc.gross_poisha,
            },
          ],
          rowCount: 1,
        };
      }

      if (sql.startsWith('SELECT l.id, l.line_no, l.item_id, i.sku AS item_sku')) {
        const lines = docLines
          .filter((l) => l.company_id === params[0] && l.document_id === params[1])
          .sort((a, b) => a.line_no - b.line_no)
          .map((l) => {
            const it = items.find((i) => i.id === l.item_id);
            const acc = accounts.find((a) => a.id === l.account_id)!;
            return {
              ...l,
              item_sku: it?.sku ?? null,
              item_name: it?.name_en ?? null,
              account_code: acc.code,
              account_name: acc.name_en,
              warehouse_code: 'WH-01',
              warehouse_name: 'Main Warehouse',
              line_base_poisha: '0',
              vat_poisha: '0',
              vat_claimable_poisha: '0',
              vat_disallowed_poisha: '0',
              cost_poisha: '0',
              supplier_payable_poisha: '0',
              tax_rate_bps: 1500,
              vds_rate_bps: 0,
              tax_rule_id: null,
              tax_decision_state: 'SUPPORTED',
            };
          });
        return { rows: lines, rowCount: lines.length };
      }

      if (sql.startsWith('SELECT id FROM purchase_document_lines WHERE company_id = $1 AND document_id = $2')) {
        const lines = docLines
          .filter((l) => l.company_id === params[0] && l.document_id === params[1])
          .sort((a, b) => a.line_no - b.line_no);
        return { rows: lines.map((l) => ({ id: l.id })), rowCount: lines.length };
      }

      if (
        sql.startsWith('SELECT item_id, description_en, unit, quantity::text AS quantity FROM purchase_document_lines')
      ) {
        const lines = docLines
          .filter((l) => l.company_id === params[0] && l.document_id === params[1])
          .sort((a, b) => a.line_no - b.line_no);
        return {
          rows: lines.map((l) => ({
            item_id: l.item_id,
            description_en: l.description_en,
            unit: l.unit,
            quantity: l.quantity,
          })),
          rowCount: lines.length,
        };
      }

      if (sql.startsWith('SELECT e.id, e.action')) {
        return { rows: [], rowCount: 0 };
      }

      if (sql.includes("control_subledger = 'AP'")) {
        const ap = accounts.find((a) => a.control_subledger === 'AP')!;
        return { rows: [ap], rowCount: 1 };
      }

      if (sql.startsWith('SELECT id, code, name_en, name_bn, bin, tin')) {
        const party = parties.find((p) => p.id === params[1]);
        return { rows: party ? [party] : [], rowCount: party ? 1 : 0 };
      }

      if (sql.startsWith('SELECT id, sku, name_en, name_bn, unit, is_stock_item')) {
        const it = items.find((i) => i.id === params[1]);
        return { rows: it ? [it] : [], rowCount: it ? 1 : 0 };
      }

      if (sql.startsWith('SELECT id, code, name_en, status FROM warehouses')) {
        return {
          rows:
            params[1] === warehouseId ? [{ id: warehouseId, code: 'WH-01', name_en: 'Main', status: 'ACTIVE' }] : [],
          rowCount: params[1] === warehouseId ? 1 : 0,
        };
      }

      if (sql.startsWith('SELECT id, code, name_en, is_active, account_type, control_subledger FROM accounts')) {
        const acc = accounts.find((a) => a.company_id === params[0] && a.id === params[1]);
        return { rows: acc ? [acc] : [], rowCount: acc ? 1 : 0 };
      }

      // PO & GRN checks
      if (
        sql.startsWith('SELECT id, party_id, status FROM purchase_orders WHERE company_id = $1 AND id = $2 FOR UPDATE')
      ) {
        const po = purchaseOrders.find((p) => p.company_id === params[0] && p.id === params[1]);
        return { rows: po ? [{ id: po.id, party_id: po.party_id, status: po.status }] : [], rowCount: po ? 1 : 0 };
      }
      if (sql.startsWith('SELECT id FROM purchase_orders WHERE company_id = $1 AND id = $2 FOR UPDATE')) {
        const po = purchaseOrders.find((p) => p.company_id === params[0] && p.id === params[1]);
        return { rows: po ? [{ id: po.id }] : [], rowCount: po ? 1 : 0 };
      }
      if (sql.startsWith('SELECT') && sql.includes('FROM purchase_order_lines WHERE company_id = $1 AND po_id = $2')) {
        const rows = purchaseOrderLines
          .filter((l) => l.company_id === params[0] && l.po_id === params[1])
          .sort((a, b) => a.line_no - b.line_no);
        return { rows, rowCount: rows.length };
      }
      if (
        sql.startsWith(
          'SELECT id, po_id, party_id, status FROM goods_received_notes WHERE company_id = $1 AND id = $2 FOR UPDATE',
        )
      ) {
        const grn = grns.find((g) => g.company_id === params[0] && g.id === params[1]);
        return {
          rows: grn ? [{ id: grn.id, po_id: grn.po_id, party_id: grn.party_id, status: grn.status }] : [],
          rowCount: grn ? 1 : 0,
        };
      }
      if (sql.startsWith('SELECT id FROM goods_received_notes WHERE company_id = $1 AND id = $2 FOR UPDATE')) {
        const grn = grns.find((g) => g.company_id === params[0] && g.id === params[1]);
        return { rows: grn ? [{ id: grn.id }] : [], rowCount: grn ? 1 : 0 };
      }
      if (
        sql.startsWith('SELECT') &&
        sql.includes('FROM goods_received_note_lines WHERE company_id = $1 AND grn_id = $2')
      ) {
        const rows = grnLines
          .filter((l) => l.company_id === params[0] && l.grn_id === params[1])
          .sort((a, b) => a.line_no - b.line_no);
        return { rows, rowCount: rows.length };
      }
      if (sql.startsWith('SELECT') && sql.includes('FROM purchase_document_lines pdl JOIN purchase_documents pd')) {
        const matchedDocs = docs.filter(
          (d) =>
            d.company_id === params[0] &&
            d.grn_id === params[1] &&
            d.status === 'POSTED' &&
            d.doc_type !== 'DEBIT_NOTE' &&
            d.id !== params[2],
        );
        const rows = docLines
          .filter((l) => matchedDocs.some((d) => d.id === l.document_id))
          .map((l) => ({ item_id: l.item_id, description_en: l.description_en, unit: l.unit, quantity: l.quantity }));
        return { rows, rowCount: rows.length };
      }
      if (
        sql.startsWith('SELECT count(*)::text AS count FROM purchase_documents WHERE company_id = $1 AND grn_id = $2')
      ) {
        const count = docs.filter(
          (d) =>
            d.company_id === params[0] &&
            d.grn_id === params[1] &&
            d.id !== params[2] &&
            d.status === 'POSTED' &&
            d.doc_type !== 'DEBIT_NOTE',
        ).length;
        return { rows: [{ count: String(count) }], rowCount: 1 };
      }

      // Period & numbering
      if (sql.startsWith('SELECT p.id AS period_id, p.fiscal_year_id')) {
        return {
          rows: [
            {
              period_id: 'per-1',
              fiscal_year_id: 'fy-1',
              fiscal_start: new Date('2026-07-01T00:00:00Z'),
              status: 'OPEN',
              code: '2026-11',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.startsWith('SELECT id, prefix, pad, next_value::text AS next_value FROM number_sequences')) {
        return {
          rows: [{ id: 'seq-1', prefix: `${params[2]}-`, pad: 6, next_value: String(seqCounter++) }],
          rowCount: 1,
        };
      }
      if (sql.startsWith('UPDATE number_sequences SET next_value')) return { rows: [], rowCount: 1 };

      // Inserts & Updates during posting/GRN/reversal
      if (sql.startsWith('INSERT INTO goods_received_notes')) {
        grns.push({
          id: params[0] as string,
          company_id: params[1] as string,
          po_id: (params[2] as string | null) ?? null,
          party_id: params[3] as string,
          warehouse_id: params[4] as string,
          grn_number: params[5] as string,
          grn_date: new Date(`${params[6] as string}T00:00:00`),
          challan_no: (params[7] as string | null) ?? null,
          status: 'RECEIVED',
          notes: (params[8] as string | null) ?? null,
          created_at: new Date(),
        });
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith('INSERT INTO goods_received_note_lines')) {
        grnLines.push({
          id: params[0] as string,
          company_id: params[1] as string,
          grn_id: params[2] as string,
          po_line_id: (params[3] as string | null) ?? null,
          line_no: params[4] as number,
          item_id: (params[5] as string | null) ?? null,
          description_en: params[6] as string,
          quantity_received: params[7] as string,
          quantity_accepted: params[8] as string,
          unit: params[9] as string,
          unit_cost_poisha: params[10] as string,
        });
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith('UPDATE purchase_order_lines SET received_quantity = received_quantity +')) {
        const pl = purchaseOrderLines.find(
          (l) => l.id === params[0] && l.po_id === params[2] && l.company_id === params[3],
        );
        if (!pl) return { rows: [], rowCount: 0 };
        const nextRec = parseStoredQuantity(pl.received_quantity) + parseStoredQuantity(params[1] as string);
        if (nextRec > parseStoredQuantity(pl.quantity)) return { rows: [], rowCount: 0 };
        pl.received_quantity = formatQuantity(nextRec);
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith('UPDATE purchase_order_lines SET billed_quantity = billed_quantity +')) {
        const pl = purchaseOrderLines.find(
          (l) => l.id === params[0] && l.po_id === params[2] && l.company_id === params[3],
        );
        if (!pl) return { rows: [], rowCount: 0 };
        const nextBilled = parseStoredQuantity(pl.billed_quantity) + parseStoredQuantity(params[1] as string);
        pl.billed_quantity = formatQuantity(nextBilled);
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith('UPDATE purchase_order_lines SET billed_quantity = GREATEST(0, billed_quantity -')) {
        const pl = purchaseOrderLines.find(
          (l) => l.id === params[0] && l.po_id === params[2] && l.company_id === params[3],
        );
        if (!pl) return { rows: [], rowCount: 0 };
        const cur = parseStoredQuantity(pl.billed_quantity);
        const dec = parseStoredQuantity(params[1] as string);
        pl.billed_quantity = formatQuantity(cur > dec ? cur - dec : 0n);
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith('UPDATE purchase_orders SET status = CASE')) {
        const po = purchaseOrders.find((p) => p.company_id === params[0] && p.id === params[1]);
        if (!po || po.status === 'CANCELLED' || po.status === 'CLOSED') return { rows: [], rowCount: 0 };
        const lines = purchaseOrderLines.filter((l) => l.company_id === params[0] && l.po_id === params[1]);
        if (sql.includes('received_quantity < quantity') && !sql.includes('billed_quantity < quantity')) {
          if (po.status === 'OPEN' || po.status === 'PARTIALLY_RECEIVED') {
            const allRec = lines.every(
              (l) => parseStoredQuantity(l.received_quantity) >= parseStoredQuantity(l.quantity),
            );
            po.status = allRec ? 'RECEIVED' : 'PARTIALLY_RECEIVED';
          }
        } else if (sql.includes("THEN 'RECEIVED'")) {
          const allBilled = lines.every(
            (l) => parseStoredQuantity(l.billed_quantity) >= parseStoredQuantity(l.quantity),
          );
          const allRec = lines.every(
            (l) => parseStoredQuantity(l.received_quantity) >= parseStoredQuantity(l.quantity),
          );
          const someRec = lines.some((l) => parseStoredQuantity(l.received_quantity) > 0n);
          po.status = allBilled ? 'BILLED' : allRec ? 'RECEIVED' : someRec ? 'PARTIALLY_RECEIVED' : 'OPEN';
        } else {
          const allBilled = lines.every(
            (l) => parseStoredQuantity(l.billed_quantity) >= parseStoredQuantity(l.quantity),
          );
          if (allBilled) po.status = 'BILLED';
        }
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith("UPDATE goods_received_notes SET status = 'BILLED'")) {
        const grn = grns.find((g) => g.company_id === params[0] && g.id === params[1] && g.status === 'RECEIVED');
        if (!grn) return { rows: [], rowCount: 0 };
        grn.status = 'BILLED';
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith("UPDATE goods_received_notes SET status = 'RECEIVED'")) {
        const grn = grns.find((g) => g.company_id === params[0] && g.id === params[1] && g.status === 'BILLED');
        if (!grn) return { rows: [], rowCount: 0 };
        grn.status = 'RECEIVED';
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith('SELECT g.id, g.company_id, g.po_id')) {
        const list = grns.filter((g) => g.company_id === params[0] && (!params[1] || g.id === params[1]));
        return {
          rows: list.map((g) => ({ ...g, party_name_en: parties[0]!.name_en })),
          rowCount: list.length,
        };
      }

      // Bill posting/reversal bookkeeping tables
      if (
        sql.startsWith('UPDATE purchase_document_lines') ||
        sql.startsWith('INSERT INTO purchase_tax_decisions') ||
        sql.startsWith('INSERT INTO purchase_document_taxes') ||
        sql.startsWith('INSERT INTO purchase_withholding_liabilities') ||
        sql.startsWith('INSERT INTO purchase_document_events') ||
        sql.startsWith('UPDATE purchase_withholding_liabilities')
      ) {
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith("UPDATE purchase_documents SET status = 'POSTED'")) {
        const doc = docs.find((d) => d.company_id === params[0] && d.id === params[1] && d.status === 'DRAFT');
        if (!doc) return { rows: [], rowCount: 0 };
        doc.status = 'POSTED';
        doc.document_no = params[2] as string;
        doc.posting_idempotency_key = params[19] as string;
        doc.posted_by = params[18] as string;
        doc.posted_at = new Date();
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith("UPDATE purchase_documents SET status = 'REVERSED'")) {
        const doc = docs.find((d) => d.company_id === params[0] && d.id === params[1] && d.status === 'POSTED');
        if (!doc) return { rows: [], rowCount: 0 };
        doc.status = 'REVERSED';
        doc.reversed_by = params[2] as string;
        doc.reversal_journal_id = params[3] as string;
        doc.reversed_at = new Date();
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith('INSERT INTO audit_events')) {
        auditEvents.push({
          id: randomUUID(),
          company_id: params[1] as string,
          actor_user_id: (params[2] as string | null) ?? null,
          action: params[4] as string,
          entity_type: params[5] as string,
          entity_id: (params[6] as string | null) ?? null,
          after_json: (params[8] as Record<string, unknown> | null) ?? null,
          created_at: new Date(),
        });
        return { rows: [], rowCount: 1 };
      }

      // Reversal precondition checks
      if (sql.startsWith('SELECT count(*)::text AS count FROM purchase_payment_allocations')) {
        return { rows: [{ count: '0' }], rowCount: 1 };
      }
      if (sql.startsWith('SELECT count(*)::text AS count FROM supplier_advance_allocations')) {
        return { rows: [{ count: '0' }], rowCount: 1 };
      }
      if (
        sql.startsWith(
          'SELECT count(*)::text AS count FROM purchase_documents WHERE company_id = $1 AND original_document_id = $2',
        )
      ) {
        return { rows: [{ count: '0' }], rowCount: 1 };
      }
      if (sql.startsWith('SELECT count(*)::text AS count FROM purchase_withholding_liabilities')) {
        return { rows: [{ count: '0' }], rowCount: 1 };
      }
      if (sql.startsWith("SELECT id FROM journals WHERE company_id = $1 AND source_module = 'PURCHASES'")) {
        const j = postedJournals.find(
          (jn) => jn.companyId === params[0] && jn.sourceModule === 'PURCHASES' && jn.sourceDocId === params[1],
        );
        return { rows: j ? [{ id: j.id }] : [], rowCount: j ? 1 : 0 };
      }
      if (sql.startsWith('SELECT id, item_id, warehouse_id, quantity::text AS quantity')) {
        return { rows: [], rowCount: 0 };
      }

      throw new Error(`Unhandled Purchases Mock SQL: ${sql}`);
    }),
    release: vi.fn(),
  };

  const pool = {
    connect: vi.fn(async () => client as unknown as PoolClient),
    query: client.query,
  } as unknown as Pool;

  function seedPo(opts: {
    status?: string;
    lines: Array<{
      id?: string;
      itemId?: string | null;
      descriptionEn: string;
      unit?: string;
      quantity: string;
      receivedQuantity?: string;
      billedQuantity?: string;
      unitPricePoisha: string;
    }>;
  }) {
    const poId = randomUUID();
    purchaseOrders.push({
      id: poId,
      company_id: companyId,
      party_id: partyId,
      po_number: `PO-2026-000${purchaseOrders.length + 1}`,
      po_date: '2026-11-01',
      status: opts.status ?? 'OPEN',
      notes: null,
      subtotal_poisha: '0',
      vat_poisha: '0',
      gross_poisha: '0',
      created_at: new Date(),
    });
    const lineIds: string[] = [];
    opts.lines.forEach((line, idx) => {
      const id = line.id ?? randomUUID();
      lineIds.push(id);
      purchaseOrderLines.push({
        id,
        company_id: companyId,
        po_id: poId,
        line_no: idx + 1,
        item_id: line.itemId ?? null,
        description_en: line.descriptionEn,
        unit: line.unit ?? 'KG',
        quantity: line.quantity,
        received_quantity: line.receivedQuantity ?? '0.0000',
        billed_quantity: line.billedQuantity ?? '0.0000',
        unit_price_poisha: line.unitPricePoisha,
        tax_rate_bps: 1500,
        line_total_poisha: '0',
      });
    });
    return { poId, lineIds };
  }

  function seedBillDraft(opts: {
    docType?: string;
    poId?: string | null;
    grnId?: string | null;
    lines: Array<{
      itemId: string | null;
      descriptionEn: string;
      quantity: string;
      unitPricePoisha: bigint;
    }>;
  }) {
    const docId = randomUUID();
    let subtotalPoisha = 0n;
    let vatPoisha = 0n;
    opts.lines.forEach((l, idx) => {
      const qty = parseStoredQuantity(l.quantity);
      const base = (qty * l.unitPricePoisha) / 10_000n;
      const vat = (base * 1500n) / 10_000n;
      subtotalPoisha += base;
      vatPoisha += vat;
      docLines.push({
        id: randomUUID(),
        company_id: companyId,
        document_id: docId,
        line_no: idx + 1,
        item_id: l.itemId,
        description_en: l.descriptionEn,
        description_bn: null,
        quantity: l.quantity,
        unit: 'KG',
        unit_price_poisha: l.unitPricePoisha.toString(),
        discount_poisha: '0',
        tax_category: 'STANDARD_15',
        account_id: 'acc-inv',
        warehouse_id: warehouseId,
        stock_movement_id: null,
      });
    });
    const grossPoisha = subtotalPoisha + vatPoisha;
    docs.push({
      id: docId,
      company_id: companyId,
      branch_id: null,
      doc_type: opts.docType ?? 'PURCHASE_BILL',
      status: 'DRAFT',
      document_no: null,
      supplier_invoice_no: `INV-${docs.length + 1}`,
      supplier_invoice_date: new Date('2026-11-15T00:00:00'),
      supplier_mushak63_serial: 'M63-001',
      supplier_mushak63_date: new Date('2026-11-15T00:00:00'),
      reverse_charge_challan_reference: null,
      attachment_reference: null,
      party_id: partyId,
      supplier_bin: parties[0]!.bin,
      supplier_tin: parties[0]!.tin,
      supplier_tin_missing: false,
      doc_date: new Date('2026-11-15T00:00:00'),
      due_date: new Date('2026-12-15T00:00:00'),
      payment_terms_days: 30,
      currency: 'BDT',
      narration_en: 'Test purchase bill',
      narration_bn: null,
      payment_method: 'BANK',
      vds_applicable: false,
      tds_nature: 'NONE',
      withholding_entity: false,
      subtotal_poisha: subtotalPoisha.toString(),
      discount_poisha: '0',
      vat_poisha: vatPoisha.toString(),
      supplier_vat_poisha: vatPoisha.toString(),
      reverse_charge_vat_poisha: '0',
      vat_claimable_poisha: vatPoisha.toString(),
      vat_disallowed_poisha: '0',
      cost_poisha: subtotalPoisha.toString(),
      gross_poisha: grossPoisha.toString(),
      vds_poisha: '0',
      tds_poisha: '0',
      net_payable_poisha: grossPoisha.toString(),
      original_document_id: null,
      mushak_68_number: null,
      debit_reason: null,
      po_id: opts.poId ?? null,
      grn_id: opts.grnId ?? null,
      custom_house_code: null,
      boe_number: null,
      boe_date: null,
      assessable_value_poisha: '0',
      cd_poisha: '0',
      rd_poisha: '0',
      sd_poisha: '0',
      import_vat_poisha: '0',
      ait_import_poisha: '0',
      at_import_poisha: '0',
      tax_pack_version: 'BD_2026_V1',
      tax_decision_state: 'SUPPORTED',
      tax_snapshot_json: {},
      created_by: actorUserId,
      approved_by: null,
      approved_at: null,
      posted_by: null,
      posted_at: null,
      reversed_by: null,
      reversed_at: null,
      posting_idempotency_key: null,
      reversal_journal_id: null,
      created_at: new Date(),
      updated_at: new Date(),
    });
    return docId;
  }

  const auditCtx = {
    organisationId: orgId,
    actorUserId,
    sessionId: 'sess-1',
    ip: '127.0.0.1',
    userAgent: 'vitest',
    requestId: 'req-1',
  };

  return {
    pool,
    companyId,
    partyId,
    warehouseId,
    itemA,
    itemB,
    auditCtx,
    purchaseOrders,
    purchaseOrderLines,
    grns,
    grnLines,
    docs,
    seedPo,
    seedBillDraft,
  };
}

describe('P0 Payroll s.86 Salary TDS & Controls', () => {
  beforeEach(() => {
    postedJournals.length = 0;
    reversedJournals.length = 0;
  });

  it('computes base monthly s.86 TDS for recurring pay with Sixth Schedule Part 1 exemption & cap', () => {
    // Recurring: 88,000 BDT/month => 1,056,000 BDT/year
    // 1/3 exemption = 352,000 BDT (< 450,000 cap) => taxable = 704,000 BDT
    // Progressive slabs: 350k @ 0% + 100k @ 5% (5,000) + 254k @ 10% (25,400) = 30,400 BDT/yr => 253,333 poisha/mo
    const monthlyTds = calculateMonthlySalaryTdsPoisha(8_800_000n);
    expect(monthlyTds).toBe(3_040_000n / 12n);
    expect(monthlyTds).toBe(253_333n);

    // High salary hitting BDT 450,000 (45,000,000 poisha) exemption cap:
    // 200,000 BDT/month => 2,400,000 BDT/yr; 1/3 = 800,000 > cap 450,000 => taxable = 1,950,000 BDT
    // Tax: 350k@0 + 100k@5% (5k) + 400k@10% (40k) + 500k@15% (75k) + 500k@20% (100k) + 100k@25% (25k) = 245,000 BDT
    const highAnnualTax = calculateAnnualSalaryTaxPoisha(240_000_000n);
    expect(highAnnualTax).toBe(24_500_000n);
    expect(calculateMonthlySalaryTdsPoisha(20_000_000n)).toBe(24_500_000n / 12n);
  });

  it('does NOT annualise one-off overtime by 12x and withholds marginal bonus tax in full (not 1/12)', async () => {
    const monthlyRecurring = 8_800_000n; // 88,000 BDT
    const otAmount = calculateOvertimePoisha(5_200_000n, 1000); // 10 hrs => 500,000 poisha (5,000 BDT)
    expect(otAmount).toBe(500_000n);

    // Exact marginal tax on 5,000 BDT OT:
    // annualBase = 105,600,000 => tax = 3,040,000
    // annualWithOt = 106,100,000 => 1/3 = 35,366,666 => taxable = 70,733,334 => tax = 3,073,333
    // marginalOtTax = 3,073,333 - 3,040,000 = 33,333 poisha (10% of 2/3 * 5,000 BDT)
    const baseMonthlyTds = calculateMonthlySalaryTdsPoisha(monthlyRecurring);
    const tdsWithOt = calculateMonthlySalaryTdsPoisha(monthlyRecurring, otAmount);
    expect(tdsWithOt - baseMonthlyTds).toBe(33_333n);

    // Had OT been mistakenly annualised by 12x inside monthlyRecurring, TDS would jump by ~33,333 * 12 / 12?
    // Actually 12x OT adds 60,000 BDT/yr => +4,000 BDT/yr => +333.33 BDT/mo recurring forever,
    // or at slab boundary it over-withholds 12x the annual base shift!
    // Verify festival bonus marginal withholding is 100% of incremental annual tax (not 1/12):
    const festivalBonus = 5_200_000n; // 52,000 BDT one-off bonus
    const annualBaseTax = calculateAnnualSalaryTaxPoisha(monthlyRecurring * 12n);
    const annualWithBonusTax = calculateAnnualSalaryTaxPoisha(monthlyRecurring * 12n + festivalBonus);
    const expectedMarginalBonusTax = annualWithBonusTax - annualBaseTax;
    const tdsWithBonus = calculateMonthlySalaryTdsPoisha(monthlyRecurring, festivalBonus);
    expect(tdsWithBonus).toBe(baseMonthlyTds + expectedMarginalBonusTax);
    expect(tdsWithBonus - baseMonthlyTds).toBeGreaterThan(expectedMarginalBonusTax / 12n);

    // Verify computeOrSavePayrollDraft call site passes (basic+hra+medical+conveyance, ot+bonus)
    const harness = createPayrollDbHarness();
    const run = await computeOrSavePayrollDraft(harness.pool, {
      includeSensitivePii: true,
      companyId: harness.companyId,
      userId: harness.makerUserId,
      periodId: harness.periodId,
      batchDate: '2026-10-31',
      includeFestivalBonus: true,
      festivalBonusRateBps: 10000, // 100% basic = 52,000 BDT
      adjustments: [{ employeeId: 'emp-1', otHoursScaled: 1000 }],
    });
    const line = run.lines![0]!;
    const expectedCombinedTds = calculateMonthlySalaryTdsPoisha(monthlyRecurring, otAmount + festivalBonus);
    expect(BigInt(line.tdsPoisha)).toBe(expectedCombinedTds);
    expect(BigInt(line.grossPayPoisha)).toBe(monthlyRecurring + otAmount + festivalBonus);
  });

  it('supports taxpayer categories and minimum annual tax floor cleanly with backward-compatible defaults', () => {
    // 60,000 BDT/month = 720,000 BDT/yr; 1/3 exempt = 240,000 => taxable = 480,000 BDT
    const monthly = 6_000_000n;
    // GENERAL (350k 0%): 100k@5% (5k) + 30k@10% (3k) = 8,000 BDT/yr
    expect(calculateMonthlySalaryTdsPoisha(monthly)).toBe(800_000n / 12n);
    // FEMALE_OR_SENIOR (400k 0%): 80k@5% = 4,000 BDT/yr
    expect(calculateMonthlySalaryTdsPoisha(monthly, 0n, tax_slabs_2024, { taxpayerCategory: 'FEMALE_OR_SENIOR' })).toBe(
      400_000n / 12n,
    );
    // DISABLED (475k 0%): 5k@5% = 250 BDT/yr
    expect(calculateMonthlySalaryTdsPoisha(monthly, 0n, tax_slabs_2024, { taxpayerCategory: 'DISABLED' })).toBe(
      25_000n / 12n,
    );
    // FREEDOM_FIGHTER (500k 0%): 0 BDT/yr
    expect(calculateMonthlySalaryTdsPoisha(monthly, 0n, tax_slabs_2024, { taxpayerCategory: 'FREEDOM_FIGHTER' })).toBe(
      0n,
    );

    // Minimum tax floor (5,000 BDT = 500,000 poisha):
    // For DISABLED (raw annual tax = 250 BDT > 0), floor lifts annual tax to 5,000 BDT => 500,000 / 12 = 41,666 poisha
    expect(
      calculateMonthlySalaryTdsPoisha(monthly, 0n, tax_slabs_2024, {
        taxpayerCategory: 'DISABLED',
        minimumAnnualTaxPoisha: 500_000n,
      }),
    ).toBe(500_000n / 12n);

    // For FREEDOM_FIGHTER (taxable 480k <= 500k threshold => raw tax = 0), minimum floor does NOT apply
    expect(
      calculateMonthlySalaryTdsPoisha(monthly, 0n, tax_slabs_2024, {
        taxpayerCategory: 'FREEDOM_FIGHTER',
        minimumAnnualTaxPoisha: 500_000n,
      }),
    ).toBe(0n);
  });

  it('enforces approvePayrollRun & disbursePayrollRun status-transition and idempotency safety', async () => {
    const harness = createPayrollDbHarness();
    const run = await computeOrSavePayrollDraft(harness.pool, {
      companyId: harness.companyId,
      userId: harness.makerUserId,
      periodId: harness.periodId,
      batchDate: '2026-10-31',
    });

    expect(run.lines?.[0]).toMatchObject({ piiRedacted: true });
    expect(run.lines?.[0]).not.toHaveProperty('bankAccountNumber');
    // Maker cannot self-approve
    await expect(
      approvePayrollRun(harness.pool, {
        companyId: harness.companyId,
        runId: run.id,
        userId: harness.makerUserId,
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: 'MAKER_CHECKER_VIOLATION' });

    // Checker approves with idempotency key
    const approved = await approvePayrollRun(harness.pool, {
      companyId: harness.companyId,
      runId: run.id,
      userId: harness.checkerUserId,
      idempotencyKey: 'approve-key-1',
    });
    expect(approved.status).toBe('APPROVED');

    // Replay approval with same key + actor succeeds idempotently
    const replayedApproval = await approvePayrollRun(harness.pool, {
      companyId: harness.companyId,
      runId: run.id,
      userId: harness.checkerUserId,
      idempotencyKey: 'approve-key-1',
    });
    expect(replayedApproval.status).toBe('APPROVED');

    // Reusing same approval key on a different run rejects with 409 IDEMPOTENCY_KEY_REUSED
    await expect(
      approvePayrollRun(harness.pool, {
        companyId: harness.companyId,
        runId: randomUUID(),
        userId: harness.checkerUserId,
        idempotencyKey: 'approve-key-1',
      }),
    ).rejects.toMatchObject({ statusCode: 404 }); // missing run fails first; test with existing second run:

    const secondRunId = randomUUID();
    harness.runs.push({ ...harness.runs[0]!, id: secondRunId, period_id: 'period-2026-11', status: 'DRAFT' });
    await expect(
      approvePayrollRun(harness.pool, {
        companyId: harness.companyId,
        runId: secondRunId,
        userId: harness.checkerUserId,
        idempotencyKey: 'approve-key-1',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'IDEMPOTENCY_KEY_REUSED' });

    // Double approval without idempotency key fails
    await expect(
      approvePayrollRun(harness.pool, {
        companyId: harness.companyId,
        runId: run.id,
        userId: harness.checkerUserId,
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'INVALID_PAYROLL_STATUS' });

    // Cannot disburse before POSTED
    await expect(
      disbursePayrollRun(harness.pool, {
        companyId: harness.companyId,
        runId: run.id,
        userId: harness.checkerUserId,
        bankAccountId: 'bank-1',
        settlementDate: '2026-10-31',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'INVALID_PAYROLL_STATUS' });

    // Simulate accrual posting with the SAME raw key 'shared-key' that client might pass to disburse
    harness.runs[0]!.status = 'POSTED';
    const accrualJournalId = randomUUID();
    harness.runs[0]!.journal_id = accrualJournalId;
    postedJournals.push({
      id: accrualJournalId,
      companyId: harness.companyId,
      sourceModule: 'PAYROLL',
      sourceDocId: run.id,
      sourceDocRef: 'PAYROLL-2026-10',
      idempotencyKey: 'shared-key',
      status: 'POSTED',
    });

    // Disbursement must still post its own separate disbursement journal even if caller passes 'shared-key'
    const disbursed = await disbursePayrollRun(harness.pool, {
      companyId: harness.companyId,
      runId: run.id,
      userId: harness.checkerUserId,
      bankAccountId: 'bank-1',
      settlementDate: '2026-10-31',
      idempotencyKey: 'shared-key',
    });
    expect(disbursed.status).toBe('DISBURSED');
    expect(disbursed.disbursementJournalId).toBeTruthy();
    expect(disbursed.disbursementJournalId).not.toBe(accrualJournalId);

    // Replay disbursement idempotently
    const replayedDisburse = await disbursePayrollRun(harness.pool, {
      companyId: harness.companyId,
      runId: run.id,
      userId: harness.checkerUserId,
      bankAccountId: 'bank-1',
      settlementDate: '2026-10-31',
      idempotencyKey: 'shared-key',
    });
    expect(replayedDisburse.status).toBe('DISBURSED');
    expect(replayedDisburse.disbursementJournalId).toBe(disbursed.disbursementJournalId);

    // Zero-net-pay disbursement idempotency replay via audit_events
    const zeroRunId = randomUUID();
    harness.runs.push({
      ...harness.runs[0]!,
      id: zeroRunId,
      period_id: 'period-2026-12',
      status: 'POSTED',
      net_payable_poisha: '0',
      disbursement_journal_id: null,
    });
    const zeroDisbursed = await disbursePayrollRun(harness.pool, {
      companyId: harness.companyId,
      runId: zeroRunId,
      userId: harness.checkerUserId,
      bankAccountId: 'bank-1',
      settlementDate: '2026-10-31',
      idempotencyKey: 'zero-disb-key',
    });
    expect(zeroDisbursed.status).toBe('DISBURSED');
    expect(zeroDisbursed.disbursementJournalId).toBeNull();
    const zeroReplay = await disbursePayrollRun(harness.pool, {
      companyId: harness.companyId,
      runId: zeroRunId,
      userId: harness.checkerUserId,
      bankAccountId: 'bank-1',
      settlementDate: '2026-10-31',
      idempotencyKey: 'zero-disb-key',
    });
    expect(zeroReplay.status).toBe('DISBURSED');
    expect(zeroReplay.disbursementJournalId).toBeNull();

    // Cross-run disbursement key reuse rejected
    await expect(
      disbursePayrollRun(harness.pool, {
        companyId: harness.companyId,
        runId: secondRunId,
        userId: harness.checkerUserId,
        bankAccountId: 'bank-1',
        settlementDate: '2026-10-31',
        idempotencyKey: 'zero-disb-key',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'IDEMPOTENCY_KEY_REUSED' });
  });

  it('computes calendar-day employment overlap proration across mid-period joiners, exits, future joiners, and leap years', () => {
    expect(
      computeEmploymentProration({
        joiningDate: '2026-10-01',
        separationDate: null,
        periodStart: '2026-11-01',
        periodEnd: '2026-11-30',
      }),
    ).toEqual({
      periodDays: 30,
      eligibleDays: 30,
      effectiveStartDate: '2026-11-01',
      effectiveEndDate: '2026-11-30',
      isEligible: true,
    });

    expect(
      computeEmploymentProration({
        joiningDate: '2026-12-01',
        separationDate: null,
        periodStart: '2026-11-01',
        periodEnd: '2026-11-30',
      }),
    ).toEqual({
      periodDays: 30,
      eligibleDays: 0,
      effectiveStartDate: null,
      effectiveEndDate: null,
      isEligible: false,
    });

    expect(
      computeEmploymentProration({
        joiningDate: '2026-11-16',
        separationDate: null,
        periodStart: '2026-11-01',
        periodEnd: '2026-11-30',
      }),
    ).toEqual({
      periodDays: 30,
      eligibleDays: 15,
      effectiveStartDate: '2026-11-16',
      effectiveEndDate: '2026-11-30',
      isEligible: true,
    });

    expect(
      computeEmploymentProration({
        joiningDate: '2026-01-01',
        separationDate: '2026-11-15',
        periodStart: '2026-11-01',
        periodEnd: '2026-11-30',
      }),
    ).toEqual({
      periodDays: 30,
      eligibleDays: 15,
      effectiveStartDate: '2026-11-01',
      effectiveEndDate: '2026-11-15',
      isEligible: true,
    });

    expect(
      computeEmploymentProration({
        joiningDate: '2028-02-01',
        separationDate: '2028-02-29',
        periodStart: '2028-02-01',
        periodEnd: '2028-02-29',
      }),
    ).toEqual({
      periodDays: 29,
      eligibleDays: 29,
      effectiveStartDate: '2028-02-01',
      effectiveEndDate: '2028-02-29',
      isEligible: true,
    });

    expect(
      computeEmploymentProration({
        joiningDate: '2026-11-20',
        separationDate: '2026-11-20',
        periodStart: '2026-11-01',
        periodEnd: '2026-11-30',
      }),
    ).toEqual({
      periodDays: 30,
      eligibleDays: 1,
      effectiveStartDate: '2026-11-20',
      effectiveEndDate: '2026-11-20',
      isEligible: true,
    });

    expect(prorateAmountPoisha(1_000_000n, 15, 30)).toBe(500_000n);
    expect(prorateAmountPoisha(1_000_000n, 30, 30)).toBe(1_000_000n);
    expect(prorateAmountPoisha(1_000_000n, 0, 30)).toBe(0n);
  });
});

describe('P0 Purchase PO/GRN 3-Way Match & Reversal', () => {
  beforeEach(() => {
    postedJournals.length = 0;
    reversedJournals.length = 0;
  });

  it('validates 3-way match quantity, price tolerance, and zero-quantity boundaries', () => {
    const exact = validateThreeWayMatch({
      poQuantity: 100_0000n,
      grnAcceptedQuantity: 100_0000n,
      billQuantity: 100_0000n,
      poUnitPricePoisha: 25_000n,
      billUnitPricePoisha: 25_000n,
    });
    expect(exact.matched).toBe(true);
    expect(exact.reasons).toEqual([]);

    const withinTolerance = validateThreeWayMatch({
      poQuantity: 100_0000n,
      grnAcceptedQuantity: 100_0000n,
      billQuantity: 80_0000n,
      poUnitPricePoisha: 10_000n,
      billUnitPricePoisha: 10_200n, // +2% = 200 bps
      toleranceBps: 200,
    });
    expect(withinTolerance.matched).toBe(true);

    const overPrice = validateThreeWayMatch({
      poQuantity: 100_0000n,
      grnAcceptedQuantity: 100_0000n,
      billQuantity: 80_0000n,
      poUnitPricePoisha: 10_000n,
      billUnitPricePoisha: 10_300n, // +3% > 200 bps
      toleranceBps: 200,
    });
    expect(overPrice.matched).toBe(false);
    expect(overPrice.priceMatched).toBe(false);

    const overGrn = validateThreeWayMatch({
      poQuantity: 100_0000n,
      grnAcceptedQuantity: 60_0000n,
      billQuantity: 70_0000n,
      poUnitPricePoisha: 10_000n,
      billUnitPricePoisha: 10_000n,
    });
    expect(overGrn.matched).toBe(false);
    expect(overGrn.quantityMatched).toBe(false);

    const zeroBill = validateThreeWayMatch({
      poQuantity: 100_0000n,
      grnAcceptedQuantity: 100_0000n,
      billQuantity: 0n,
      poUnitPricePoisha: 10_000n,
      billUnitPricePoisha: 10_000n,
    });
    expect(zeroBill.matched).toBe(false);
    expect(zeroBill.reasons).toContain('Billed quantity must be greater than zero.');
  });

  it('rejects GRN over-receipt against PO ordered quantity with 422 GRN_EXCEEDS_PO_QUANTITY', async () => {
    const harness = createPurchasesDbHarness();
    const { poId, lineIds } = harness.seedPo({
      lines: [
        {
          itemId: harness.itemA.id,
          descriptionEn: harness.itemA.name_en,
          quantity: '100.0000',
          unitPricePoisha: '50000',
        },
      ],
    });

    // Receive 60 first => PARTIALLY_RECEIVED
    await createGoodsReceivedNote(harness.pool, {
      ...harness.auditCtx,
      companyId: harness.companyId,
      grn: {
        poId,
        partyId: harness.partyId,
        warehouseId: harness.warehouseId,
        receivedDate: '2026-11-10',
        lines: [
          {
            poLineId: lineIds[0]!,
            itemId: harness.itemA.id,
            quantityReceived: '60',
            unitCost: '500.00',
          },
        ],
      },
    });
    expect(harness.purchaseOrders[0]!.status).toBe('PARTIALLY_RECEIVED');
    expect(harness.purchaseOrderLines[0]!.received_quantity).toBe('60.0000');

    // Attempt second receipt of 50 (60 + 50 = 110 > 100) => 422 GRN_EXCEEDS_PO_QUANTITY
    await expect(
      createGoodsReceivedNote(harness.pool, {
        ...harness.auditCtx,
        companyId: harness.companyId,
        grn: {
          poId,
          partyId: harness.partyId,
          warehouseId: harness.warehouseId,
          receivedDate: '2026-11-11',
          lines: [
            {
              poLineId: lineIds[0]!,
              itemId: harness.itemA.id,
              quantityReceived: '50',
              unitCost: '500.00',
            },
          ],
        },
      }),
    ).rejects.toMatchObject({ statusCode: 422, code: 'GRN_EXCEEDS_PO_QUANTITY' });
    expect(harness.purchaseOrderLines[0]!.received_quantity).toBe('60.0000');
  });

  it('hardens 3-way match: removes positional fallback, validates specific GRN accepted qty, and blocks BILLED GRNs', async () => {
    const harness = createPurchasesDbHarness();
    const { poId, lineIds } = harness.seedPo({
      lines: [
        {
          itemId: harness.itemA.id,
          descriptionEn: harness.itemA.name_en,
          quantity: '100.0000',
          unitPricePoisha: '50000',
        },
      ],
    });

    const grn1 = await createGoodsReceivedNote(harness.pool, {
      ...harness.auditCtx,
      companyId: harness.companyId,
      grn: {
        poId,
        partyId: harness.partyId,
        warehouseId: harness.warehouseId,
        receivedDate: '2026-11-10',
        lines: [{ poLineId: lineIds[0]!, itemId: harness.itemA.id, quantityReceived: '60', unitCost: '500.00' }],
      },
    });
    const grn2 = await createGoodsReceivedNote(harness.pool, {
      ...harness.auditCtx,
      companyId: harness.companyId,
      grn: {
        poId,
        partyId: harness.partyId,
        warehouseId: harness.warehouseId,
        receivedDate: '2026-11-11',
        lines: [{ poLineId: lineIds[0]!, itemId: harness.itemA.id, quantityReceived: '40', unitCost: '500.00' }],
      },
    });
    expect(harness.purchaseOrders[0]!.status).toBe('RECEIVED');

    // 1. Unrelated item/description at index 0 must NOT bind via positional fallback poLines[0]
    const mismatchDocId = harness.seedBillDraft({
      poId,
      grnId: grn2.id,
      lines: [
        {
          itemId: harness.itemB.id,
          descriptionEn: harness.itemB.name_en,
          quantity: '10.0000',
          unitPricePoisha: 50000n,
        },
      ],
    });
    await expect(
      postPurchaseDocument(harness.pool, {
        ...harness.auditCtx,
        companyId: harness.companyId,
        documentId: mismatchDocId,
        idempotencyKey: 'post-mismatch',
      }),
    ).rejects.toMatchObject({ statusCode: 422, code: 'PURCHASE_THREE_WAY_MATCH_FAILED' });

    // 2. Billing 80 against GRN-2 (accepted only 40) must fail even though cumulative PO received is 100
    const overGrn2DocId = harness.seedBillDraft({
      poId,
      grnId: grn2.id,
      lines: [
        {
          itemId: harness.itemA.id,
          descriptionEn: harness.itemA.name_en,
          quantity: '80.0000',
          unitPricePoisha: 50000n,
        },
      ],
    });
    await expect(
      postPurchaseDocument(harness.pool, {
        ...harness.auditCtx,
        companyId: harness.companyId,
        documentId: overGrn2DocId,
        idempotencyKey: 'post-over-grn2',
      }),
    ).rejects.toMatchObject({ statusCode: 422, code: 'PURCHASE_THREE_WAY_MATCH_FAILED' });

    // 3. Partial billing of GRN-2 (25 out of 40) keeps GRN-2 in RECEIVED
    const partialGrn2DocId = harness.seedBillDraft({
      poId,
      grnId: grn2.id,
      lines: [
        {
          itemId: harness.itemA.id,
          descriptionEn: harness.itemA.name_en,
          quantity: '25.0000',
          unitPricePoisha: 50000n,
        },
      ],
    });
    await postPurchaseDocument(harness.pool, {
      ...harness.auditCtx,
      companyId: harness.companyId,
      documentId: partialGrn2DocId,
      idempotencyKey: 'post-partial-grn2',
    });
    expect(harness.grns.find((g) => g.id === grn2.id)!.status).toBe('RECEIVED');

    // 4. Billing remaining 15 of GRN-2 transitions GRN-2 to BILLED
    const finalGrn2DocId = harness.seedBillDraft({
      poId,
      grnId: grn2.id,
      lines: [
        {
          itemId: harness.itemA.id,
          descriptionEn: harness.itemA.name_en,
          quantity: '15.0000',
          unitPricePoisha: 50000n,
        },
      ],
    });
    await postPurchaseDocument(harness.pool, {
      ...harness.auditCtx,
      companyId: harness.companyId,
      documentId: finalGrn2DocId,
      idempotencyKey: 'post-final-grn2',
    });
    expect(harness.grns.find((g) => g.id === grn2.id)!.status).toBe('BILLED');
    expect(harness.grns.find((g) => g.id === grn1.id)!.status).toBe('RECEIVED');

    // 5. Posting another bill against already BILLED GRN-2 must reject with 409 GRN_ALREADY_BILLED
    const dupGrn2DocId = harness.seedBillDraft({
      poId,
      grnId: grn2.id,
      lines: [
        {
          itemId: harness.itemA.id,
          descriptionEn: harness.itemA.name_en,
          quantity: '5.0000',
          unitPricePoisha: 50000n,
        },
      ],
    });
    await expect(
      postPurchaseDocument(harness.pool, {
        ...harness.auditCtx,
        companyId: harness.companyId,
        documentId: dupGrn2DocId,
        idempotencyKey: 'post-dup-grn2',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'GRN_ALREADY_BILLED' });
  });

  it('restores PO billed_quantity, PO status, and GRN status when reversing a posted bill (and ignores DEBIT_NOTE)', async () => {
    const harness = createPurchasesDbHarness();
    const { poId, lineIds } = harness.seedPo({
      lines: [
        {
          itemId: harness.itemA.id,
          descriptionEn: harness.itemA.name_en,
          quantity: '100.0000',
          unitPricePoisha: '50000',
        },
      ],
    });

    const grn = await createGoodsReceivedNote(harness.pool, {
      ...harness.auditCtx,
      companyId: harness.companyId,
      grn: {
        poId,
        partyId: harness.partyId,
        warehouseId: harness.warehouseId,
        receivedDate: '2026-11-10',
        lines: [{ poLineId: lineIds[0]!, itemId: harness.itemA.id, quantityReceived: '100', unitCost: '500.00' }],
      },
    });
    expect(harness.purchaseOrders[0]!.status).toBe('RECEIVED');

    const billId = harness.seedBillDraft({
      poId,
      grnId: grn.id,
      lines: [
        {
          itemId: harness.itemA.id,
          descriptionEn: harness.itemA.name_en,
          quantity: '100.0000',
          unitPricePoisha: 50000n,
        },
      ],
    });
    await postPurchaseDocument(harness.pool, {
      ...harness.auditCtx,
      companyId: harness.companyId,
      documentId: billId,
      idempotencyKey: 'post-full-bill',
    });
    expect(harness.purchaseOrderLines[0]!.billed_quantity).toBe('100.0000');
    expect(harness.purchaseOrders[0]!.status).toBe('BILLED');
    expect(harness.grns[0]!.status).toBe('BILLED');

    // Reversing a DEBIT_NOTE linked to same PO/GRN must NOT alter PO billed_quantity or GRN status
    const dnId = harness.seedBillDraft({
      docType: 'DEBIT_NOTE',
      poId,
      grnId: grn.id,
      lines: [
        {
          itemId: harness.itemA.id,
          descriptionEn: harness.itemA.name_en,
          quantity: '10.0000',
          unitPricePoisha: 50000n,
        },
      ],
    });
    const dnDoc = harness.docs.find((d) => d.id === dnId)!;
    dnDoc.status = 'POSTED';
    postedJournals.push({
      id: randomUUID(),
      companyId: harness.companyId,
      sourceModule: 'PURCHASES',
      sourceDocId: dnId,
      sourceDocRef: 'DN-1',
      idempotencyKey: null,
      status: 'POSTED',
    });
    await reversePurchaseDocument(harness.pool, {
      ...harness.auditCtx,
      companyId: harness.companyId,
      documentId: dnId,
      date: '2026-11-20',
      reason: 'Reverse test debit note',
    });
    expect(harness.purchaseOrderLines[0]!.billed_quantity).toBe('100.0000');
    expect(harness.purchaseOrders[0]!.status).toBe('BILLED');
    expect(harness.grns[0]!.status).toBe('BILLED');

    // Reverse the posted bill => restores billed_quantity to 0, PO status BILLED -> RECEIVED, GRN BILLED -> RECEIVED
    await reversePurchaseDocument(harness.pool, {
      ...harness.auditCtx,
      companyId: harness.companyId,
      documentId: billId,
      date: '2026-11-21',
      reason: 'Supplier cancelled invoice and re-issued',
    });
    expect(harness.purchaseOrderLines[0]!.billed_quantity).toBe('0.0000');
    expect(harness.purchaseOrders[0]!.status).toBe('RECEIVED');
    expect(harness.grns[0]!.status).toBe('RECEIVED');

    // Also verify PO status recomputation to PARTIALLY_RECEIVED and OPEN when received_quantity < quantity or 0
    const partialPo = harness.seedPo({
      status: 'BILLED',
      lines: [
        {
          itemId: harness.itemA.id,
          descriptionEn: harness.itemA.name_en,
          quantity: '100.0000',
          receivedQuantity: '50.0000',
          billedQuantity: '50.0000',
          unitPricePoisha: '50000',
        },
      ],
    });
    const partialBillId = harness.seedBillDraft({
      poId: partialPo.poId,
      lines: [
        {
          itemId: harness.itemA.id,
          descriptionEn: harness.itemA.name_en,
          quantity: '60.0000', // deliberately > billed_quantity (50) to verify floor clamp >= 0
          unitPricePoisha: 50000n,
        },
      ],
    });
    harness.docs.find((d) => d.id === partialBillId)!.status = 'POSTED';
    postedJournals.push({
      id: randomUUID(),
      companyId: harness.companyId,
      sourceModule: 'PURCHASES',
      sourceDocId: partialBillId,
      sourceDocRef: 'BILL-P1',
      idempotencyKey: null,
      status: 'POSTED',
    });
    await reversePurchaseDocument(harness.pool, {
      ...harness.auditCtx,
      companyId: harness.companyId,
      documentId: partialBillId,
      date: '2026-11-21',
      reason: 'Restore partial PO',
    });
    const partialLine = harness.purchaseOrderLines.find((l) => l.po_id === partialPo.poId)!;
    expect(partialLine.billed_quantity).toBe('0.0000');
    expect(harness.purchaseOrders.find((p) => p.id === partialPo.poId)!.status).toBe('PARTIALLY_RECEIVED');

    const zeroRecPo = harness.seedPo({
      status: 'BILLED',
      lines: [
        {
          itemId: harness.itemA.id,
          descriptionEn: harness.itemA.name_en,
          quantity: '100.0000',
          receivedQuantity: '0.0000',
          billedQuantity: '100.0000',
          unitPricePoisha: '50000',
        },
      ],
    });
    const zeroRecBillId = harness.seedBillDraft({
      poId: zeroRecPo.poId,
      lines: [
        {
          itemId: harness.itemA.id,
          descriptionEn: harness.itemA.name_en,
          quantity: '100.0000',
          unitPricePoisha: 50000n,
        },
      ],
    });
    harness.docs.find((d) => d.id === zeroRecBillId)!.status = 'POSTED';
    postedJournals.push({
      id: randomUUID(),
      companyId: harness.companyId,
      sourceModule: 'PURCHASES',
      sourceDocId: zeroRecBillId,
      sourceDocRef: 'BILL-Z1',
      idempotencyKey: null,
      status: 'POSTED',
    });
    await reversePurchaseDocument(harness.pool, {
      ...harness.auditCtx,
      companyId: harness.companyId,
      documentId: zeroRecBillId,
      date: '2026-11-21',
      reason: 'Restore unreceived PO to OPEN',
    });
    expect(harness.purchaseOrders.find((p) => p.id === zeroRecPo.poId)!.status).toBe('OPEN');

    // When another POSTED bill covering the full GRN remains linked, GRN stays BILLED;
    // when only a partial bill remains, GRN reverts to RECEIVED.
    const sharedGrn = await createGoodsReceivedNote(harness.pool, {
      ...harness.auditCtx,
      companyId: harness.companyId,
      grn: {
        partyId: harness.partyId,
        warehouseId: harness.warehouseId,
        receivedDate: '2026-11-12',
        lines: [{ itemId: harness.itemA.id, quantityReceived: '40', unitCost: '500.00' }],
      },
    });
    const fullBill1 = harness.seedBillDraft({
      grnId: sharedGrn.id,
      lines: [
        {
          itemId: harness.itemA.id,
          descriptionEn: harness.itemA.name_en,
          quantity: '40.0000',
          unitPricePoisha: 50000n,
        },
      ],
    });
    const extraLegacyBill2 = harness.seedBillDraft({
      grnId: sharedGrn.id,
      lines: [
        {
          itemId: harness.itemA.id,
          descriptionEn: harness.itemA.name_en,
          quantity: '40.0000',
          unitPricePoisha: 50000n,
        },
      ],
    });
    harness.docs.find((d) => d.id === fullBill1)!.status = 'POSTED';
    harness.docs.find((d) => d.id === extraLegacyBill2)!.status = 'POSTED';
    harness.grns.find((g) => g.id === sharedGrn.id)!.status = 'BILLED';
    postedJournals.push(
      {
        id: randomUUID(),
        companyId: harness.companyId,
        sourceModule: 'PURCHASES',
        sourceDocId: fullBill1,
        sourceDocRef: 'B1',
        idempotencyKey: null,
        status: 'POSTED',
      },
      {
        id: randomUUID(),
        companyId: harness.companyId,
        sourceModule: 'PURCHASES',
        sourceDocId: extraLegacyBill2,
        sourceDocRef: 'B2',
        idempotencyKey: null,
        status: 'POSTED',
      },
    );
    await reversePurchaseDocument(harness.pool, {
      ...harness.auditCtx,
      companyId: harness.companyId,
      documentId: extraLegacyBill2,
      date: '2026-11-21',
      reason: 'Reverse duplicate bill while fullBill1 remains posted',
    });
    expect(harness.grns.find((g) => g.id === sharedGrn.id)!.status).toBe('BILLED');
  });
});
