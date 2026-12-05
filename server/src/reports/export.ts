import { createHash } from 'node:crypto';
import ExcelJS from 'exceljs';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { formatDatabaseDate } from '../company/dates.ts';
import { formatPoishaAsBdt } from '../company/money.ts';
import { withReadOnlySnapshot } from '../db/transaction.ts';
import { verifyCompanyJournalHashChain } from '../ledger/ledgerService.ts';
import type { ReportScopeInput } from './common.ts';
import {
  getBalanceSheetReport,
  getCashFlowReport,
  getProfitAndLossReport,
  getTrialBalanceReport,
  resolveNoteRef,
} from './statements.ts';
import { getVatReturnDraft, getWithholdingRegisterReport } from './registers.ts';
import { getPurchaseTaxPolicy } from '../purchases/tax.ts';
import { getCorporateTaxSchedule, type CorporateTaxScheduleDto } from './incomeTaxService.ts';
import { REPORT_TEMPLATES } from './templates.ts';
import type {
  AgeingReportDto,
  BalanceSheetDto,
  CashFlowDto,
  ChangesInEquityDto,
  GeneralLedgerReportDto,
  JournalListingDto,
  Mushak610ReportDto,
  Mushak621ReportDto,
  Mushak65ReportDto,
  Mushak68ReportDto,
  ProfitAndLossDto,
  StockValuationDto,
  TrialBalanceReportDto,
  VatRegisterReportDto,
  VatReturnDraftDto,
  WithholdingRegisterDto,
} from './types.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

/**
 * Maximum poisha magnitude guaranteed to retain exact 2-decimal fidelity in IEEE-754 double /
 * Excel 15-significant-digit numeric cells (`9,999,999,999,999.99` BDT = `999_999_999_999_999` poisha).
 * Amounts beyond this bound are emitted as exact signed decimal strings.
 */
export const MAX_EXCEL_SAFE_POISHA = 999_999_999_999_999n;

export const IFRS_18_EFFECTIVE_DATE = '2027-01-01';

export function formatPoishaExact(poisha: bigint): string {
  const sign = poisha < 0n ? '-' : '';
  const abs = poisha < 0n ? -poisha : poisha;
  const taka = abs / 100n;
  const p = (abs % 100n).toString().padStart(2, '0');
  return `${sign}${taka.toString()}.${p}`;
}

export function sanitizeCellValue<T>(val: T): T {
  if (typeof val === 'string') {
    const trimmed = val.trimStart();
    if (/^[=+\-@\t\r]/.test(val) || /^[=+\-@]/.test(trimmed)) {
      return `'${val}` as unknown as T;
    }
  }
  return val;
}

export function poishaToNumeric(poisha: bigint | string | number): number {
  if (typeof poisha === 'number') return poisha;
  const b = typeof poisha === 'bigint' ? poisha : BigInt(poisha || '0');
  return Number(formatPoishaExact(b));
}

/**
 * Convert poisha to an ExcelJS cell value without IEEE-754 or Excel 15-digit rounding loss.
 * Within `MAX_EXCEL_SAFE_POISHA` returns an exact JS number; beyond it returns exact signed decimal text.
 */
export function poishaToSpreadsheetValue(poisha: bigint | string | number): number | string {
  if (typeof poisha === 'number') return poisha;
  const b = typeof poisha === 'bigint' ? poisha : BigInt(poisha || '0');
  const exact = formatPoishaExact(b);
  const abs = b < 0n ? -b : b;
  if (abs > MAX_EXCEL_SAFE_POISHA) return exact;
  const numeric = Number(exact);
  return Number.isFinite(numeric) && numeric.toFixed(2) === exact ? numeric : exact;
}

function formatPercentBigInt(numerator: bigint, denominator: bigint): string {
  if (denominator === 0n) return '—';
  const negative = numerator < 0n !== denominator < 0n;
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = denominator < 0n ? -denominator : denominator;
  const scaled = (absNum * 10000n + absDen / 2n) / absDen;
  if (scaled === 0n) return '0.00%';
  return `${negative ? '-' : ''}${(scaled / 100n).toString()}.${(scaled % 100n).toString().padStart(2, '0')}%`;
}

function isPureSignedNumericLiteral(raw: string): boolean {
  return /^-(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(raw);
}

function cell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const text = isPureSignedNumericLiteral(raw) ? raw : sanitizeCellValue(raw);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function row(values: readonly unknown[]): string {
  return values.map(cell).join(',');
}

export interface CsvExportProvenanceContext {
  companyBin?: string | null;
  branchScope?: string;
  basis?: string;
  templateSource?: string;
  templateLabel?: string;
  filingClaim?: boolean;
  issuerLabel?: string;
  snapshotAt?: string;
  versionNumber?: number;
  supersedesVersionId?: string | null;
  amendmentReason?: string | null;
  headJournalLabel?: string;
  digestCoverage?: string;
}

function metadata(
  reportKey: string,
  scope: {
    companyName: string;
    companyBin?: string | null;
    branchName: string | null;
    branchScope?: string;
    labelEn: string;
  },
  templateVersion: string,
  reviewStatus: string,
  generatedAt: string,
  context: CsvExportProvenanceContext = {},
): string[] {
  const binValue = context.companyBin ?? scope.companyBin ?? null;
  const binLabel = binValue ? `${binValue} (Company-Recorded, Unverified)` : 'Not Recorded (Unregistered / Missing)';
  const versionLabel =
    context.versionNumber !== undefined
      ? `v${context.versionNumber}${context.supersedesVersionId ? ` (supersedes ${context.supersedesVersionId}${context.amendmentReason ? `: ${context.amendmentReason}` : ''})` : ' (Initial issuance)'}`
      : 'unversioned-preview';
  return [
    `# report_key,${cell(reportKey)}`,
    `# company,${cell(scope.companyName)}`,
    `# company_bin,${cell(binLabel)}`,
    `# branch,${cell(scope.branchName ?? 'All branches / unassigned as applicable')}`,
    `# branch_scope,${cell(context.branchScope ?? scope.branchScope ?? 'ALL')}`,
    `# period,${cell(scope.labelEn)}`,
    `# basis,${cell(context.basis ?? 'POSTED_LEDGER_SNAPSHOT')}`,
    `# template_version,${cell(templateVersion)}`,
    `# template_label,${cell(context.templateLabel ?? 'Internal management / statutory draft — unaudited')}`,
    `# template_source,${cell(context.templateSource ?? 'Company chart of accounts and posted ledger')}`,
    `# review_status,${cell(reviewStatus)}`,
    `# filing_claim,${cell(context.filingClaim ? 'TRUE' : 'FALSE')}`,
    `# issuer,${cell(context.issuerLabel ?? 'System / Unspecified')}`,
    `# snapshot_at,${cell(context.snapshotAt ?? generatedAt)}`,
    `# head_journal,${cell(context.headJournalLabel ?? 'N/A')}`,
    `# digest_coverage,${cell(context.digestCoverage ?? 'UNSPECIFIED')}`,
    `# version,${cell(versionLabel)}`,
    `# precision_note,${cell('Exact integer poisha and signed decimal BDT text; zero floating-point rounding.')}`,
    `# generated_at,${cell(generatedAt)}`,
    '',
  ];
}

function amountCells(poisha: string): [string, string] {
  return [poisha, formatPoishaAsBdt(poisha)];
}

function envelopeMetadata(
  report: {
    reportKey: string;
    scope: {
      companyName: string;
      companyBin?: string | null;
      branchName: string | null;
      branchScope?: string;
      labelEn: string;
    };
    template: { version: string; source?: string; labelEn?: string; filingClaim?: boolean };
    reviewStatus: string;
    generatedAt: string;
    basis?: string;
  },
  exportContext: CsvExportProvenanceContext = {},
): string[] {
  return metadata(report.reportKey, report.scope, report.template.version, report.reviewStatus, report.generatedAt, {
    basis: report.basis,
    templateSource: report.template.source,
    templateLabel: report.template.labelEn,
    filingClaim: report.template.filingClaim,
    ...exportContext,
  });
}

function statementCsv(
  report: ProfitAndLossDto | BalanceSheetDto | CashFlowDto,
  includeComparatives: boolean,
  exportContext: CsvExportProvenanceContext = {},
): string {
  const lines = envelopeMetadata(report, exportContext);
  lines.push(
    includeComparatives
      ? row([
          'section',
          'account_code',
          'account_name_en',
          'account_name_bn',
          'amount_poisha',
          'amount_bdt',
          'comparative_poisha',
          'comparative_bdt',
          'kind',
        ])
      : row(['section', 'account_code', 'account_name_en', 'account_name_bn', 'amount_poisha', 'amount_bdt', 'kind']),
  );
  for (const section of report.sections) {
    for (const line of section.lines) {
      const [amount, amountBdt] = amountCells(line.amountPoisha);
      if (includeComparatives) {
        const [comp, compBdt] = amountCells(line.comparativePoisha);
        lines.push(
          row([
            section.titleEn,
            line.accountCode ?? '',
            line.accountNameEn,
            line.accountNameBn ?? '',
            amount,
            amountBdt,
            comp,
            compBdt,
            line.kind,
          ]),
        );
      } else {
        lines.push(
          row([
            section.titleEn,
            line.accountCode ?? '',
            line.accountNameEn,
            line.accountNameBn ?? '',
            amount,
            amountBdt,
            line.kind,
          ]),
        );
      }
    }
    const [total, totalBdt] = amountCells(section.totalPoisha);
    if (includeComparatives) {
      const [comp, compBdt] = amountCells(section.comparativeTotalPoisha);
      lines.push(row([`${section.titleEn} — total`, '', '', '', total, totalBdt, comp, compBdt, 'SECTION_TOTAL']));
    } else {
      lines.push(row([`${section.titleEn} — total`, '', '', '', total, totalBdt, 'SECTION_TOTAL']));
    }
  }

  const summaryRows: Array<[string, string, string]> = [];
  if (report.reportKey === 'PROFIT_AND_LOSS') {
    const value = report as ProfitAndLossDto;
    summaryRows.push(
      ['Revenue', value.totals.revenuePoisha, value.totals.revenueComparativePoisha],
      ['Gross profit', value.totals.grossProfitPoisha, value.totals.grossProfitComparativePoisha],
      ['Operating profit', value.totals.operatingProfitPoisha, value.totals.operatingProfitComparativePoisha],
      ['Profit before tax', value.totals.profitBeforeTaxPoisha, value.totals.profitBeforeTaxComparativePoisha],
      ['Income tax expense', value.totals.taxExpensePoisha, value.totals.taxExpenseComparativePoisha],
      ['Profit for the period', value.totals.profitForPeriodPoisha, value.totals.profitForPeriodComparativePoisha],
    );
  } else if (report.reportKey === 'BALANCE_SHEET') {
    const value = report as BalanceSheetDto;
    const liabilities = (
      BigInt(value.totals.liabilitiesNonCurrentPoisha) + BigInt(value.totals.liabilitiesCurrentPoisha)
    ).toString();
    const liabilitiesComparative = (
      BigInt(value.totals.liabilitiesNonCurrentComparativePoisha) +
      BigInt(value.totals.liabilitiesCurrentComparativePoisha)
    ).toString();
    summaryRows.push(
      ['Total assets', value.totals.totalAssetsPoisha, value.totals.totalAssetsComparativePoisha],
      ['Total equity', value.totals.equityPoisha, value.totals.equityComparativePoisha],
      ['Total liabilities', liabilities, liabilitiesComparative],
      [
        'Total equity and liabilities',
        value.totals.totalEquityAndLiabilitiesPoisha,
        value.totals.totalEquityAndLiabilitiesComparativePoisha,
      ],
      ['Imbalance (must be zero)', value.totals.imbalancePoisha, '0'],
    );
  } else {
    const value = report as CashFlowDto;
    summaryRows.push(
      ['Opening cash', value.openingCashPoisha, value.openingCashComparativePoisha],
      ['Net movement in cash', value.netChangePoisha, value.netChangeComparativePoisha],
      ['Closing cash', value.closingCashPoisha, value.closingCashComparativePoisha],
    );
  }

  for (const [label, value, comparative] of summaryRows) {
    const [amount, amountBdt] = amountCells(value);
    if (includeComparatives) {
      const [comp, compBdt] = amountCells(comparative);
      lines.push(row(['SUMMARY', '', label, '', amount, amountBdt, comp, compBdt, 'SUMMARY']));
    } else {
      lines.push(row(['SUMMARY', '', label, '', amount, amountBdt, 'SUMMARY']));
    }
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function exportReportCsv(
  reportKey: string,
  report: unknown,
  exportContext: CsvExportProvenanceContext = {},
): string {
  const metaFor = (r: Parameters<typeof envelopeMetadata>[0]) => envelopeMetadata(r, exportContext);
  switch (reportKey) {
    case 'PROFIT_AND_LOSS':
      return statementCsv(report as ProfitAndLossDto, true, exportContext);
    case 'BALANCE_SHEET':
      return statementCsv(report as BalanceSheetDto, true, exportContext);
    case 'CASH_FLOW':
      return statementCsv(report as CashFlowDto, true, exportContext);
    case 'CHANGES_IN_EQUITY': {
      const value = report as ChangesInEquityDto;
      const lines = metaFor(value);
      lines.push(
        row([
          'key',
          'label_en',
          'label_bn',
          'share_capital_poisha',
          'retained_earnings_poisha',
          'reserves_poisha',
          'total_poisha',
          'comparative_total_poisha',
          'kind',
          'account_id',
        ]),
      );
      for (const entry of value.rows) {
        lines.push(
          row([
            entry.key,
            entry.labelEn,
            entry.labelBn,
            entry.shareCapitalPoisha,
            entry.retainedEarningsPoisha,
            entry.reservesPoisha,
            entry.totalPoisha,
            entry.comparativeTotalPoisha,
            entry.kind,
            entry.accountId ?? '',
          ]),
        );
      }
      return `${lines.join('\r\n')}\r\n`;
    }
    case 'TRIAL_BALANCE': {
      const value = report as TrialBalanceReportDto;
      const lines = metaFor(value);
      lines.push(
        row([
          'account_code',
          'account_name_en',
          'account_name_bn',
          'account_type',
          'sub_category',
          'opening_debit_poisha',
          'opening_credit_poisha',
          'period_debit_poisha',
          'period_credit_poisha',
          'closing_debit_poisha',
          'closing_credit_poisha',
        ]),
      );
      for (const entry of value.trialBalance.rows) {
        lines.push(
          row([
            entry.accountCode,
            entry.accountNameEn,
            entry.accountNameBn ?? '',
            entry.accountType,
            entry.subCategory,
            entry.openingDebitPoisha,
            entry.openingCreditPoisha,
            entry.periodDebitPoisha,
            entry.periodCreditPoisha,
            entry.closingDebitPoisha,
            entry.closingCreditPoisha,
          ]),
        );
      }
      lines.push(
        row([
          'TOTAL',
          '',
          '',
          '',
          '',
          value.trialBalance.totals.openingDebitPoisha,
          value.trialBalance.totals.openingCreditPoisha,
          value.trialBalance.totals.periodDebitPoisha,
          value.trialBalance.totals.periodCreditPoisha,
          value.trialBalance.totals.closingDebitPoisha,
          value.trialBalance.totals.closingCreditPoisha,
        ]),
      );
      return `${lines.join('\r\n')}\r\n`;
    }
    case 'GENERAL_LEDGER': {
      const value = report as GeneralLedgerReportDto;
      const lines = metaFor(value);
      lines.push(
        row([
          'posting_date',
          'journal_number',
          'status',
          'source_module',
          'narration',
          'line_no',
          'debit_poisha',
          'credit_poisha',
          'running_net_poisha',
          'reversal_journal_number',
          'memo',
        ]),
      );
      for (const entry of value.lines) {
        lines.push(
          row([
            entry.postingDate,
            entry.journalNumber ?? '',
            entry.status,
            entry.sourceModule,
            entry.narration,
            entry.lineNo,
            entry.debitPoisha,
            entry.creditPoisha,
            entry.runningNetPoisha,
            entry.reversalJournalNumber ?? '',
            entry.memo ?? '',
          ]),
        );
      }
      return `${lines.join('\r\n')}\r\n`;
    }
    case 'AR_AGEING':
    case 'AP_AGEING': {
      const value = report as AgeingReportDto;
      const ageing = value.ageing as {
        rows: Array<Record<string, unknown>>;
        totals: Record<string, string>;
        proof: { differencePoisha: string; agrees: boolean };
      };
      const lines = metaFor(value);
      const headers = Object.keys(
        ageing.rows[0] ?? {
          documentId: '',
          documentNo: '',
          partyNameEn: '',
          dueDate: '',
          outstandingPoisha: '',
          bucket: '',
        },
      );
      lines.push(row(headers));
      for (const entry of ageing.rows) lines.push(row(headers.map((header) => entry[header])));
      const netIdx = headers.findIndex((h) => h === 'outstandingPoisha' || h === 'openPoisha' || h === 'netPoisha');
      const totalRow = headers.map((_, idx) => {
        if (idx === 0) return 'TOTAL';
        if (netIdx >= 0 && idx === netIdx) return ageing.totals.NET ?? '';
        if (netIdx < 0 && idx === headers.length - 1) return ageing.totals.NET ?? '';
        return '';
      });
      lines.push(row(totalRow));
      lines.push(
        row(['CONTROL_DIFFERENCE', ageing.proof.differencePoisha, ageing.proof.agrees ? 'AGREES' : 'DIFFERS']),
      );
      return `${lines.join('\r\n')}\r\n`;
    }
    case 'STOCK_VALUATION': {
      const value = report as StockValuationDto;
      const lines = metaFor(value);
      lines.push(
        row([
          'sku',
          'item_name_en',
          'item_name_bn',
          'unit',
          'warehouse_code',
          'warehouse_name_en',
          'quantity',
          'value_poisha',
          'weighted_unit_cost_poisha',
        ]),
      );
      for (const entry of value.rows) {
        lines.push(
          row([
            entry.sku,
            entry.itemNameEn,
            entry.itemNameBn ?? '',
            entry.unit,
            entry.warehouseCode,
            entry.warehouseNameEn,
            entry.quantity,
            entry.valuePoisha,
            entry.weightedUnitCostPoisha,
          ]),
        );
      }
      lines.push(row(['TOTAL', '', '', '', '', '', '', value.totalValuePoisha, '']));
      lines.push(row(['GL_DIFFERENCE', value.glProof.differencePoisha]));
      return `${lines.join('\r\n')}\r\n`;
    }
    case 'VAT_SALES_REGISTER':
    case 'VAT_PURCHASE_REGISTER': {
      const value = report as VatRegisterReportDto;
      const lines = metaFor(value);
      lines.push(
        row([
          'document_date',
          'document_type',
          'document_no',
          'statutory_serial',
          'party_name_en',
          'party_bin',
          'description',
          'line_no',
          'tax_category',
          'rate_bps',
          'base_poisha',
          'vat_poisha',
          'claimable_poisha',
          'disallowed_poisha',
        ]),
      );
      for (const entry of value.rows) {
        lines.push(
          row([
            entry.documentDate,
            entry.documentType,
            entry.documentNo ?? '',
            entry.statutorySerial ?? '',
            entry.partyNameEn,
            entry.partyBin ?? '',
            entry.description,
            entry.lineNo,
            entry.taxCategory,
            entry.rateBps,
            entry.basePoisha,
            entry.vatPoisha,
            entry.claimablePoisha,
            entry.disallowedPoisha,
          ]),
        );
      }
      lines.push(
        row([
          'TOTAL',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          value.totals.basePoisha,
          value.totals.vatPoisha,
          value.totals.claimablePoisha,
          value.totals.disallowedPoisha,
        ]),
      );
      return `${lines.join('\r\n')}\r\n`;
    }
    case 'VAT_RETURN_DRAFT': {
      const value = report as VatReturnDraftDto;
      const lines = metaFor(value);
      lines.push(`# status,${value.filing.watermark}`);
      lines.push(row(['part', 'title_en', 'label_en', 'label_bn', 'amount_poisha', 'amount_bdt', 'note']));
      for (const part of value.parts) {
        for (const entry of part.rows) {
          const [amount, amountBdt] = amountCells(entry.amountPoisha);
          lines.push(row([part.part, part.titleEn, entry.labelEn, entry.labelBn, amount, amountBdt, entry.note ?? '']));
        }
        const [partTotal, partTotalBdt] = amountCells(part.totalPoisha);
        lines.push(row([part.part, part.titleEn, 'Part total', '', partTotal, partTotalBdt, 'PART_TOTAL']));
      }
      lines.push(
        row([
          'GL_PROOF',
          'Output VAT difference',
          '',
          '',
          value.glProof.outputVatDifferencePoisha,
          formatPoishaAsBdt(value.glProof.outputVatDifferencePoisha),
          value.zeroVariance ? 'ZERO_VARIANCE' : 'VARIANCE',
        ]),
      );
      lines.push(
        row([
          'GL_PROOF',
          'Input VAT difference',
          '',
          '',
          value.glProof.inputVatDifferencePoisha,
          formatPoishaAsBdt(value.glProof.inputVatDifferencePoisha),
          value.zeroVariance ? 'ZERO_VARIANCE' : 'VARIANCE',
        ]),
      );
      return `${lines.join('\r\n')}\r\n`;
    }
    case 'WITHHOLDING_REGISTER': {
      const value = report as WithholdingRegisterDto;
      const lines = metaFor(value);
      lines.push(
        row([
          'tax_type',
          'status',
          'tax_period',
          'party_code',
          'party_name_en',
          'bill_no',
          'payment_number',
          'base_poisha',
          'rate_bps',
          'amount_poisha',
          'challan_number',
          'deposit_date',
        ]),
      );
      for (const entry of value.rows) {
        lines.push(
          row([
            entry.taxType,
            entry.status,
            entry.taxPeriod,
            entry.partyCode,
            entry.partyNameEn,
            entry.billNo ?? '',
            entry.paymentNumber ?? '',
            entry.basePoisha,
            entry.rateBps,
            entry.amountPoisha,
            entry.challanNumber ?? '',
            entry.depositDate ?? '',
          ]),
        );
      }
      for (const total of value.totals) {
        lines.push(row(['TOTAL', total.taxType, total.status, '', '', '', '', '', '', total.amountPoisha, '', '']));
      }
      return `${lines.join('\r\n')}\r\n`;
    }
    case 'JOURNAL_LISTING': {
      const value = report as JournalListingDto;
      const lines = metaFor(value);
      lines.push(
        row([
          'journal_number',
          'posting_date',
          'period',
          'branch',
          'source_module',
          'source_ref',
          'narration',
          'status',
          'total_debit_poisha',
          'total_credit_poisha',
          'reversal_journal_number',
          'original_journal_number',
          'created_by',
        ]),
      );
      for (const entry of value.entries) {
        lines.push(
          row([
            entry.journalNumber ?? '',
            entry.postingDate,
            entry.periodCode,
            entry.branchCode ?? 'Unassigned',
            entry.sourceModule,
            entry.sourceDocRef ?? '',
            entry.narrationEn,
            entry.status,
            entry.totalDebitPoisha,
            entry.totalCreditPoisha,
            entry.reversalJournalNumber ?? '',
            entry.originalJournalNumber ?? '',
            entry.createdByName,
          ]),
        );
      }
      return `${lines.join('\r\n')}\r\n`;
    }
    case 'MUSHAK_6_5': {
      const value = report as Mushak65ReportDto;
      const lines = metaFor(value);
      lines.push(
        row([
          'mushak65_serial',
          'transfer_date',
          'source_warehouse_code',
          'source_warehouse_name',
          'destination_warehouse_code',
          'destination_warehouse_name',
          'vehicle_no',
          'notes',
          'total_value_poisha',
          'total_value_bdt',
        ]),
      );
      for (const entry of value.rows) {
        const [poisha, bdt] = amountCells(entry.totalValuePoisha);
        lines.push(
          row([
            entry.mushak65Serial,
            entry.transferDate,
            entry.sourceWarehouseCode,
            entry.sourceWarehouseName,
            entry.destinationWarehouseCode,
            entry.destinationWarehouseName,
            entry.vehicleNo ?? '',
            entry.notes ?? '',
            poisha,
            bdt,
          ]),
        );
      }
      return `${lines.join('\r\n')}\r\n`;
    }
    case 'MUSHAK_6_8': {
      const value = report as Mushak68ReportDto;
      const lines = metaFor(value);
      lines.push(
        row([
          'debit_note_serial',
          'return_date',
          'party_code',
          'party_name_en',
          'party_bin',
          'original_invoice_no',
          'original_mushak63_serial',
          'reason',
          'base_poisha',
          'vat_poisha',
        ]),
      );
      for (const entry of value.rows) {
        lines.push(
          row([
            entry.debitNoteSerial,
            entry.returnDate,
            entry.partyCode,
            entry.partyNameEn,
            entry.partyBin ?? '',
            entry.originalInvoiceNo,
            entry.originalMushak63Serial ?? '',
            entry.reason,
            entry.basePoisha,
            entry.vatPoisha,
          ]),
        );
      }
      return `${lines.join('\r\n')}\r\n`;
    }
    case 'MUSHAK_6_10': {
      const value = report as Mushak610ReportDto;
      const lines = metaFor(value);
      lines.push(
        row([
          'direction',
          'challan_serial',
          'document_no',
          'issue_date',
          'counterparty_name',
          'counterparty_address',
          'counterparty_bin',
          'value_poisha',
          'vat_poisha',
        ]),
      );
      for (const entry of [...value.purchasesOver200k, ...value.salesOver200k]) {
        lines.push(
          row([
            entry.direction,
            entry.challanSerial ?? '',
            entry.documentNo ?? '',
            entry.issueDate,
            entry.counterpartyName,
            entry.counterpartyAddress ?? '',
            entry.counterpartyBin ?? '',
            entry.valuePoisha,
            entry.vatPoisha,
          ]),
        );
      }
      return `${lines.join('\r\n')}\r\n`;
    }
    case 'MUSHAK_6_2_1': {
      const value = report as Mushak621ReportDto;
      const lines = metaFor(value);
      lines.push(
        row([
          'date',
          'sku',
          'item_name_en',
          'opening_qty',
          'opening_value_poisha',
          'purchase_qty',
          'purchase_value_poisha',
          'total_qty',
          'total_value_poisha',
          'buyer_name',
          'buyer_bin',
          'sales_invoice_no',
          'sales_qty',
          'sales_value_poisha',
          'sd_poisha',
          'vat_poisha',
          'closing_qty',
          'closing_value_poisha',
        ]),
      );
      for (const entry of value.rows) {
        lines.push(
          row([
            entry.date,
            entry.sku,
            entry.itemNameEn,
            entry.openingQty,
            entry.openingValuePoisha,
            entry.purchaseQty,
            entry.purchaseValuePoisha,
            entry.totalQty,
            entry.totalValuePoisha,
            entry.buyerName ?? '',
            entry.buyerBin ?? '',
            entry.salesInvoiceNo ?? '',
            entry.salesQty,
            entry.salesValuePoisha,
            entry.sdPoisha,
            entry.vatPoisha,
            entry.closingQty,
            entry.closingValuePoisha,
          ]),
        );
      }
      return `${lines.join('\r\n')}\r\n`;
    }
    default:
      throw new Error(`No CSV serialiser exists for report ${reportKey}.`);
  }
}

const DARK_SLATE_HEADER_FILL: ExcelJS.FillPattern = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF0F172A' },
};

const HEADER_FONT: Partial<ExcelJS.Font> = {
  name: 'Calibri',
  size: 11,
  bold: true,
  color: { argb: 'FFFFFFFF' },
};

const BOLD_FONT: Partial<ExcelJS.Font> = {
  name: 'Calibri',
  size: 11,
  bold: true,
};

const SECTION_FILL: ExcelJS.FillPattern = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF1F5F9' },
};

const CURRENCY_FMT = '#,##,##0.00;(#,##,##0.00);"-"';

function applyHeaderStyle(row: ExcelJS.Row, colCount: number): void {
  row.height = 24;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.fill = DARK_SLATE_HEADER_FILL;
    cell.font = HEADER_FONT;
    cell.alignment = { vertical: 'middle', horizontal: c > 2 ? 'right' : 'left' };
    cell.border = {
      bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
    };
  }
}

export interface AuditPackReportingProfile {
  reportingFramework: string | null;
  frameworkLabel: string;
  ifrs18EffectiveDate: typeof IFRS_18_EFFECTIVE_DATE;
  ifrs18Status:
    | 'PRE_ADOPTION_IAS_1_MANAGEMENT_PREVIEW'
    | 'POST_2027_IFRS_18_PENDING_REVIEW'
    | 'NON_FULL_IFRS_MANAGEMENT_PRESENTATION';
  subtotalStatusLabel: string;
  pnlSubtotalPrefix: string;
  adoptionNote: string;
}

export function resolveReportingProfile(
  reportingFramework: string | null | undefined,
  fromDate: string,
  _toDate: string,
): AuditPackReportingProfile {
  const framework = reportingFramework ?? null;
  const frameworkLabel =
    framework === 'IFRS_FRC_ADOPTED'
      ? 'IFRS / IAS (Company-Selected FRC Profile — Unverified)'
      : framework === 'IFRS_FOR_SMES_BFRS'
        ? 'IFRS for SMEs / BFRS (Company-Selected Profile — Unverified)'
        : framework === 'SIMPLIFIED_MANAGEMENT'
          ? 'Simplified Management Accounts'
          : 'Unspecified Framework (Management Accounts — Unaudited)';

  if (fromDate < IFRS_18_EFFECTIVE_DATE) {
    return {
      reportingFramework: framework,
      frameworkLabel,
      ifrs18EffectiveDate: IFRS_18_EFFECTIVE_DATE,
      ifrs18Status: 'PRE_ADOPTION_IAS_1_MANAGEMENT_PREVIEW',
      subtotalStatusLabel: 'Management Subtotal (Pre-IFRS 18 Effective Date 2027-01-01 — IAS 1 / Unaudited)',
      pnlSubtotalPrefix: 'Subtotal (Pre-IFRS 18 preview) — ',
      adoptionNote: `Period begins ${fromDate} (before IASB IFRS 18 effective date ${IFRS_18_EFFECTIVE_DATE}; FRC/ICAB local adoption date requires reviewer sign-off). Subtotals are management presentation only.`,
    };
  }

  if (framework === 'IFRS_FRC_ADOPTED') {
    return {
      reportingFramework: framework,
      frameworkLabel,
      ifrs18EffectiveDate: IFRS_18_EFFECTIVE_DATE,
      ifrs18Status: 'POST_2027_IFRS_18_PENDING_REVIEW',
      subtotalStatusLabel:
        'IFRS 18 Presentation Subtotal (Period >= 2027-01-01; FRC/ICAB Adoption Pending Reviewer Confirmation)',
      pnlSubtotalPrefix: 'Subtotal (IFRS 18 structure — pending reviewer confirmation) — ',
      adoptionNote: `Period begins ${fromDate} (>= IASB IFRS 18 effective date ${IFRS_18_EFFECTIVE_DATE}). FRC/ICAB Bangladesh adoption confirmation by qualified reviewer is required.`,
    };
  }

  return {
    reportingFramework: framework,
    frameworkLabel,
    ifrs18EffectiveDate: IFRS_18_EFFECTIVE_DATE,
    ifrs18Status: 'NON_FULL_IFRS_MANAGEMENT_PRESENTATION',
    subtotalStatusLabel: `Management Subtotal (${frameworkLabel} — Not Full IFRS 18)`,
    pnlSubtotalPrefix: 'Subtotal (Management presentation) — ',
    adoptionNote: `Entity profile is ${frameworkLabel}; IFRS 18 full-IFRS mandatory subtotals do not apply without reviewer election.`,
  };
}

export interface AuditPackPayrollAggRow {
  runId: string;
  batchDate: string;
  grossPayPoisha: string;
  tdsPoisha: string;
  employeeCount: number;
}

export interface AuditPackPayrollDetailRow {
  runId: string;
  batchDate: string;
  grossPayPoisha: string;
  tdsPoisha: string;
  nameEn: string;
  etin: string | null;
}

export interface AuditPackWhtControlProof {
  controlsMapped: boolean;
  reconciliationStatus: string;
  regTdsPoisha: string;
  regVdsPoisha: string;
  glTdsPoisha: string;
  glVdsPoisha: string;
}

export interface AuditPackGlRow {
  journalNumber: string | null;
  postingDate: string;
  sourceModule: string;
  sourceDocRef: string;
  accountCode: string;
  accountName: string;
  narrationEn: string;
  debitPoisha: string;
  creditPoisha: string;
  entryHash: string | null;
  prevEntryHash: string | null;
  hashVersion: number | null;
}

export interface AuditPackSnapshot {
  snapshotVersion: 1;
  isDbBacked: boolean;
  companyId: string;
  fiscalYearId: string;
  companyName: string;
  companyBin: string | null;
  companyTin: string | null;
  reportingProfile: AuditPackReportingProfile;
  fiscalYearLabel: string;
  fromDate: string;
  toDate: string;
  templateVersion: string;
  reviewStatus: string;
  templateSource: string;
  scopeLabel: string;
  issuerLabel: string;
  snapshotAt: string;
  generatedAt: string;
  versionNumber: number;
  supersedesVersionId: string | null;
  amendmentReason: string | null;
  headJournal: {
    id: string | null;
    journalNumber: string | null;
    postingDate: string | null;
    hashSeq: string | null;
    entryHash: string | null;
    hashVersion: number | null;
  };
  pnl: ProfitAndLossDto | null;
  bs: BalanceSheetDto | null;
  cf: CashFlowDto | null;
  tb: TrialBalanceReportDto | null;
  vat: VatReturnDraftDto | null;
  wht: WithholdingRegisterDto | null;
  corpTax: CorporateTaxScheduleDto | null;
  chainCheck: {
    valid: boolean;
    checkedCount: number;
    headHash: string;
    brokenAtJournalId: string | null;
    brokenAtJournalNumber: string | null;
    v1Count?: number;
    v2Count?: number;
    digestCoverage?: string;
    assuranceNote?: string;
  } | null;
  whtPartyTaxEntries: Array<[string, { tin: string | null; bin: string | null }]>;
  payrollRunIds: string[];
  payrollAggRows: AuditPackPayrollAggRow[];
  whtControlProof: AuditPackWhtControlProof | null;
  glRows: AuditPackGlRow[];
  glTruncated: boolean;
}

export interface GenerateNineTabAuditPackOptions {
  includePayrollPii?: boolean;
  validateExportable?: boolean;
  issuerLabel?: string;
  versionNumber?: number;
  supersedesVersionId?: string | null;
  amendmentReason?: string | null;
  onAfterInitialReads?: () => Promise<void>;
}

export interface GeneratedNineTabAuditPack {
  buffer: Buffer;
  artifactSha256: string;
  snapshotSha256: string;
  snapshot: AuditPackSnapshot;
  tb: TrialBalanceReportDto | null;
  bs: BalanceSheetDto | null;
}

export function assertReportExportable(report: {
  reportKey: string;
  canExport: boolean;
  checks: Array<{
    key: string;
    passed: boolean;
    blocksExport: boolean;
    differencePoisha: string | null;
    detailEn: string;
  }>;
}): void {
  if (!report.canExport) {
    const failed = report.checks.filter((check) => check.blocksExport && !check.passed);
    throw new AppError(
      409,
      'REPORT_EXPORT_BLOCKED',
      'This report has a failed control check. Resolve the difference before exporting.',
      {
        reportKey: report.reportKey,
        checks: failed.map((check) => ({
          key: check.key,
          differencePoisha: check.differencePoisha,
          detailEn: check.detailEn,
        })),
      },
    );
  }
}

export async function queryAuditPackPayrollDetailRows(
  database: Queryable,
  companyId: string,
  runIds: readonly string[],
): Promise<AuditPackPayrollDetailRow[]> {
  if (runIds.length === 0) return [];
  const res = await database.query<{
    run_id: string;
    batch_date: Date;
    gross_pay_poisha: string;
    tds_poisha: string;
    name_en: string;
    etin: string | null;
  }>(
    `SELECT r.id AS run_id, r.batch_date, l.gross_pay_poisha::text AS gross_pay_poisha,
            l.tds_poisha::text AS tds_poisha,
            CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_name_en ELSE e.name_en END AS name_en,
            CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_etin ELSE e.etin END AS etin
       FROM payroll_runs r
       JOIN payroll_run_lines l ON l.company_id = r.company_id AND l.run_id = r.id
       JOIN payroll_employees e ON e.company_id = l.company_id AND e.id = l.employee_id
      WHERE r.company_id = $1
        AND r.id = ANY($2::uuid[])
        AND r.status IN ('POSTED', 'DISBURSED')
        AND l.tds_poisha > 0
      ORDER BY r.batch_date ASC,
        CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_employee_code ELSE e.employee_code END ASC`,
    [companyId, runIds],
  );
  return res.rows.map((row) => ({
    runId: row.run_id,
    batchDate: formatDatabaseDate(row.batch_date),
    grossPayPoisha: row.gross_pay_poisha,
    tdsPoisha: row.tds_poisha,
    nameEn: row.name_en,
    etin: row.etin,
  }));
}

function addProvenanceRow(ws: ExcelJS.Worksheet, colCount: number, summary: string): void {
  const provRow = ws.addRow([sanitizeCellValue(summary)]);
  if (colCount > 1) {
    ws.mergeCells(provRow.number, 1, provRow.number, colCount);
  }
  provRow.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF334155' } };
  provRow.fill = SECTION_FILL;
  provRow.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  provRow.height = 24;
  ws.views = [{ state: 'frozen', xSplit: 0, ySplit: 2 }];
}

function buildSheetProvenanceText(snapshot: AuditPackSnapshot, sheetSource: string): string {
  const binLabel = snapshot.companyBin ? `BIN ${snapshot.companyBin} (Unverified)` : 'BIN Not Recorded';
  const headLabel = snapshot.headJournal.journalNumber
    ? `${snapshot.headJournal.journalNumber} (${snapshot.headJournal.entryHash ? snapshot.headJournal.entryHash.slice(0, 12) : 'NO_HASH'})`
    : 'NONE';
  const versionText = `v${snapshot.versionNumber}${snapshot.supersedesVersionId ? ` (supersedes ${snapshot.supersedesVersionId}${snapshot.amendmentReason ? `: ${snapshot.amendmentReason}` : ''})` : ''}`;
  return [
    `PROVENANCE`,
    `Source: ${sheetSource}`,
    `Template: ${snapshot.templateVersion}`,
    `Review: ${snapshot.reviewStatus} (UNAUDITED DRAFT)`,
    `Scope: ${snapshot.scopeLabel}`,
    `Period: ${snapshot.fiscalYearLabel} (${snapshot.fromDate} to ${snapshot.toDate})`,
    binLabel,
    `Issuer: ${snapshot.issuerLabel}`,
    `Snapshot: ${snapshot.snapshotAt}`,
    `Head Journal: ${headLabel}`,
    `Version: ${versionText}`,
  ].join(' | ');
}

/**
 * Deterministically renders the 9-tab workbook from a captured snapshot so historical issued
 * versions remain byte-reproducible and free of floating-point rounding drift.
 */
export async function renderNineTabAuditPackFromSnapshot(
  snapshot: AuditPackSnapshot,
  options: { payrollDetailRows?: AuditPackPayrollDetailRow[] } = {},
): Promise<{ buffer: Buffer; artifactSha256: string }> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Fintuity Accounting Suite v2.1.0';
  wb.lastModifiedBy = snapshot.issuerLabel || 'Statutory Audit Engine';
  wb.created = new Date(snapshot.generatedAt);
  wb.modified = new Date(snapshot.generatedAt);

  const {
    isDbBacked,
    companyName,
    companyBin,
    companyTin,
    reportingProfile,
    fromDate,
    toDate,
    fiscalYearLabel,
    pnl,
    bs,
    cf,
    tb,
    vat,
    wht,
    corpTax,
    chainCheck,
  } = snapshot;

  // ---------------------------------------------------------------------------------------------
  // TAB 1: Audit Summary
  // ---------------------------------------------------------------------------------------------
  const ws1 = wb.addWorksheet('Audit Summary');
  ws1.columns = [
    { header: 'Particulars', key: 'particulars', width: 45 },
    { header: 'Ref / Note', key: 'noteRef', width: 16 },
    { header: 'Current Period (BDT)', key: 'current', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'Comparative Period (BDT)', key: 'comparative', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'Audit Status / Verification', key: 'status', width: 44 },
  ];
  applyHeaderStyle(ws1.getRow(1), 5);
  addProvenanceRow(ws1, 5, buildSheetProvenanceText(snapshot, snapshot.templateSource));

  const headJournalSummary = snapshot.headJournal.journalNumber
    ? `Head ${snapshot.headJournal.journalNumber} (${snapshot.headJournal.postingDate ?? fromDate}) · Hash ${snapshot.headJournal.entryHash ? snapshot.headJournal.entryHash.slice(0, 16) : 'NONE'}`
    : 'No posted journals in ledger';
  const versionSummary =
    snapshot.versionNumber > 0
      ? `v${snapshot.versionNumber}${snapshot.supersedesVersionId ? ` · Supersedes ${snapshot.supersedesVersionId}${snapshot.amendmentReason ? ` (${snapshot.amendmentReason})` : ''}` : ' · Initial issuance'}`
      : 'Unversioned preview';

  const metaRows: Array<[string, string, string | number, string | number, string]> = [
    [
      'Entity Legal Name',
      '',
      sanitizeCellValue(companyName) as string,
      '',
      isDbBacked
        ? 'Company Profile Record (Unverified — Management Accounts, Unaudited)'
        : 'Template Mode (No Database)',
    ],
    [
      'Business Identification Number (BIN)',
      '',
      sanitizeCellValue(companyBin ?? 'Not Recorded') as string,
      '',
      companyBin
        ? 'Company-Recorded BIN (Not Independently Verified with NBR)'
        : 'BIN Not Recorded (Unregistered / Missing)',
    ],
    [
      'Taxpayer Identification Number (TIN)',
      '',
      sanitizeCellValue(companyTin ?? 'Not Recorded') as string,
      '',
      companyTin ? 'Company-Recorded TIN (Not Independently Verified with NBR)' : 'TIN Not Recorded (Missing)',
    ],
    ['Statutory Fiscal Year', '', sanitizeCellValue(fiscalYearLabel) as string, '', `${fromDate} to ${toDate}`],
    ['Financial Reporting Framework', '', reportingProfile.frameworkLabel, '', reportingProfile.adoptionNote],
    [
      'Report Template & Rule Version',
      '',
      snapshot.templateVersion,
      '',
      `Review Status: ${snapshot.reviewStatus} (Unaudited — Filing Claim: FALSE)`,
    ],
    ['Reporting Scope', '', snapshot.scopeLabel, '', `${fromDate} to ${toDate}`],
    ['Issued By', '', sanitizeCellValue(snapshot.issuerLabel) as string, '', 'Authenticated Issuer Identity'],
    ['Snapshot Timestamp & Ledger Anchor', '', snapshot.snapshotAt, '', headJournalSummary],
    [
      'Journal Digest Assurance Scope',
      '',
      chainCheck?.digestCoverage ?? 'UNSPECIFIED',
      '',
      chainCheck?.assuranceNote ?? 'Hash chain not checked (Template Mode)',
    ],
    ['Version & Amendment Lineage', '', versionSummary, '', 'Immutable Audit Pack Issuance Record'],
    [
      'Primary Governing Legislation',
      '',
      'ITA 2023 / VAT & SD Act 2012',
      '',
      'Bangladesh Statutory Compliance (Draft Reference)',
    ],
  ];
  for (const r of metaRows) {
    const added = ws1.addRow(r);
    added.font = { name: 'Calibri', size: 10 };
  }

  ws1.addRow([]);
  const sHead1 = ws1.addRow(['KEY FINANCIAL & STATUTORY METRICS', '', '', '', '']);
  sHead1.font = BOLD_FONT;
  sHead1.fill = SECTION_FILL;

  const revPoisha = pnl ? BigInt(pnl.totals.revenuePoisha) : 0n;
  const revCmpPoisha = pnl ? BigInt(pnl.totals.revenueComparativePoisha) : 0n;
  const cogsPoisha = pnl ? BigInt(pnl.totals.costOfSalesPoisha) : 0n;
  const cogsCmpPoisha = pnl ? BigInt(pnl.totals.costOfSalesComparativePoisha) : 0n;
  const gpPoisha = pnl ? BigInt(pnl.totals.grossProfitPoisha) : 0n;
  const gpCmpPoisha = pnl ? BigInt(pnl.totals.grossProfitComparativePoisha) : 0n;
  const opPoisha = pnl ? BigInt(pnl.totals.operatingProfitPoisha) : 0n;
  const opCmpPoisha = pnl ? BigInt(pnl.totals.operatingProfitComparativePoisha) : 0n;
  const pbfitPoisha = pnl
    ? BigInt(
        pnl.totals.profitBeforeFinancingAndTaxPoisha ??
          (BigInt(pnl.totals.operatingProfitPoisha) + BigInt(pnl.totals.investingIncomePoisha)).toString(),
      )
    : 0n;
  const pbfitCmpPoisha = pnl
    ? BigInt(pnl.totals.operatingProfitComparativePoisha) + BigInt(pnl.totals.investingIncomeComparativePoisha)
    : 0n;
  const pbtPoisha = pnl ? BigInt(pnl.totals.profitBeforeTaxPoisha) : 0n;
  const pbtCmpPoisha = pnl ? BigInt(pnl.totals.profitBeforeTaxComparativePoisha) : 0n;
  const taxExpPoisha = pnl ? BigInt(pnl.totals.taxExpensePoisha) : 0n;
  const taxExpCmpPoisha = pnl ? BigInt(pnl.totals.taxExpenseComparativePoisha) : 0n;
  const npPoisha = pnl ? BigInt(pnl.totals.profitForPeriodPoisha) : 0n;
  const npCmpPoisha = pnl ? BigInt(pnl.totals.profitForPeriodComparativePoisha) : 0n;

  const rev = poishaToSpreadsheetValue(revPoisha);
  const revCmp = poishaToSpreadsheetValue(revCmpPoisha);
  const cogs = poishaToSpreadsheetValue(cogsPoisha);
  const cogsCmp = poishaToSpreadsheetValue(cogsCmpPoisha);
  const gp = poishaToSpreadsheetValue(gpPoisha);
  const gpCmp = poishaToSpreadsheetValue(gpCmpPoisha);
  const op = poishaToSpreadsheetValue(opPoisha);
  const opCmp = poishaToSpreadsheetValue(opCmpPoisha);
  const pbfit = poishaToSpreadsheetValue(pbfitPoisha);
  const pbfitCmp = poishaToSpreadsheetValue(pbfitCmpPoisha);
  const pbt = poishaToSpreadsheetValue(pbtPoisha);
  const pbtCmp = poishaToSpreadsheetValue(pbtCmpPoisha);
  const taxExp = poishaToSpreadsheetValue(taxExpPoisha);
  const taxExpCmp = poishaToSpreadsheetValue(taxExpCmpPoisha);
  const np = poishaToSpreadsheetValue(npPoisha);
  const npCmp = poishaToSpreadsheetValue(npCmpPoisha);

  const totAssets = bs ? poishaToSpreadsheetValue(bs.totals.totalAssetsPoisha) : 0;
  const totAssetsCmp = bs ? poishaToSpreadsheetValue(bs.totals.totalAssetsComparativePoisha) : 0;
  const totEqLiab = bs ? poishaToSpreadsheetValue(bs.totals.totalEquityAndLiabilitiesPoisha) : 0;
  const totEqLiabCmp = bs ? poishaToSpreadsheetValue(bs.totals.totalEquityAndLiabilitiesComparativePoisha) : 0;
  const bsDeltaPoisha = BigInt(bs?.totals.accountingEquationDeltaPoisha ?? bs?.totals.imbalancePoisha ?? '0');
  const bsDelta = poishaToSpreadsheetValue(bsDeltaPoisha);

  const cfOperating = cf ? poishaToSpreadsheetValue(cf.sections[0]?.totalPoisha ?? '0') : 0;
  const cfOperatingCmp = cf ? poishaToSpreadsheetValue(cf.sections[0]?.comparativeTotalPoisha ?? '0') : 0;
  const cfVatVds = cf ? poishaToSpreadsheetValue(cf.cashPaidForVdsAndVatPoisha ?? '0') : 0;
  const cfTdsAit = cf ? poishaToSpreadsheetValue(cf.cashPaidForTdsAndAitPoisha ?? '0') : 0;
  const cfCloseCash = cf ? poishaToSpreadsheetValue(cf.closingCashPoisha) : 0;
  const cfCloseCashCmp = cf ? poishaToSpreadsheetValue(cf.closingCashComparativePoisha) : 0;
  const cfOpenCash = cf ? poishaToSpreadsheetValue(cf.openingCashPoisha) : 0;
  const cfNetChange = cf ? poishaToSpreadsheetValue(cf.netChangePoisha) : 0;
  const cfReconcileDiffPoisha = cf
    ? BigInt(cf.openingCashPoisha) + BigInt(cf.netChangePoisha) - BigInt(cf.closingCashPoisha)
    : 0n;
  const cfReconcileDiff = poishaToSpreadsheetValue(cfReconcileDiffPoisha);

  const hashProofStatus = chainCheck
    ? chainCheck.valid
      ? `VALID (${chainCheck.checkedCount} Journals, 0 Gaps, ${chainCheck.digestCoverage ?? 'UNSPECIFIED'}, v2=${chainCheck.v2Count ?? 0}, v1=${chainCheck.v1Count ?? 0})`
      : `BROKEN AT ${chainCheck.brokenAtJournalNumber ?? chainCheck.brokenAtJournalId ?? 'UNKNOWN'}`
    : 'TEMPLATE MODE (NO DATABASE)';

  const grossMarginText =
    revPoisha !== 0n ? `Gross Margin: ${formatPercentBigInt(gpPoisha, revPoisha)}` : 'Gross Margin: N/A';

  const summaryData: Array<[string, string, number | string, number | string, string]> = [
    [
      'Net Operating Revenue',
      'Note 21',
      rev,
      revCmp,
      isDbBacked ? 'Derived from Posted Ledger (Unaudited)' : 'Template Mode',
    ],
    [
      'Cost of Goods Sold (COGS)',
      'Note 22',
      cogs,
      cogsCmp,
      isDbBacked ? 'Derived from Posted Ledger (Unaudited)' : 'Template Mode',
    ],
    ['Gross Profit', '', gp, gpCmp, grossMarginText],
    ['Operating Profit (EBIT)', '', op, opCmp, reportingProfile.subtotalStatusLabel],
    ['Profit Before Financing & Income Tax', '', pbfit, pbfitCmp, reportingProfile.subtotalStatusLabel],
    ['Profit Before Income Tax (PBT)', '', pbt, pbtCmp, reportingProfile.subtotalStatusLabel],
    ['Income Tax Expense (Current & Deferred)', 'Note 26', taxExp, taxExpCmp, 'IAS 12 (Draft Working Paper)'],
    ['Net Profit for the Period', '', np, npCmp, 'Profit / (Loss) for Period (Unaudited)'],
    [
      'Total Assets (IAS 1)',
      '',
      totAssets,
      totAssetsCmp,
      isDbBacked ? 'Derived from Posted Ledger (Unaudited)' : 'Template Mode',
    ],
    [
      'Total Equity & Liabilities (IAS 1)',
      '',
      totEqLiab,
      totEqLiabCmp,
      isDbBacked ? 'Derived from Posted Ledger (Unaudited)' : 'Template Mode',
    ],
    [
      'Balance Sheet Equation Delta (Assets - Eq - Liab)',
      '',
      bsDelta,
      0,
      bsDeltaPoisha === 0n ? 'BALANCED (0.00 BDT)' : `OUT OF BALANCE (${formatPoishaExact(bsDeltaPoisha)} BDT)`,
    ],
    [
      'Net Cash from Operating Activities (IAS 7)',
      '',
      cfOperating,
      cfOperatingCmp,
      'IAS 7 Direct & Indirect (Unaudited)',
    ],
    ['Cash Paid for VDS & Net VAT', 'A-Challan 0311', cfVatVds, 0, 'Posted Treasury Outflows'],
    ['Cash Paid for TDS & Advance Income Tax', 'A-Challans 0101-0116', cfTdsAit, 0, 'Posted Treasury Outflows'],
    ['Closing Cash & Cash Equivalents', 'Note 11', cfCloseCash, cfCloseCashCmp, 'Posted Bank/Cash/MFS Ledger'],
    [
      'Cash Flow Reconciliation Variance',
      '',
      cfReconcileDiff,
      0,
      cfReconcileDiffPoisha === 0n
        ? 'EXACT MATCH (0.00 BDT)'
        : `VARIANCE DETECTED (${formatPoishaExact(cfReconcileDiffPoisha)} BDT)`,
    ],
    ['SHA-256 Ledger Audit Chain Proof', 'Security', chainCheck?.checkedCount ?? 0, 0, hashProofStatus],
  ];

  for (const r of summaryData) {
    const added = ws1.addRow([sanitizeCellValue(r[0]), r[1], r[2], r[3], sanitizeCellValue(r[4])]);
    if (
      r[0].includes('Operating Profit') ||
      r[0].includes('Profit Before') ||
      r[0].includes('Net Profit') ||
      r[0].includes('Equation Delta')
    ) {
      added.font = BOLD_FONT;
    }
  }

  // ---------------------------------------------------------------------------------------------
  // TAB 2: Statement of Profit or Loss (Tab name retained as 'IFRS 18 P&L' for compatibility)
  // ---------------------------------------------------------------------------------------------
  const ws2 = wb.addWorksheet('IFRS 18 P&L');
  ws2.columns = [
    { header: 'Note Ref', key: 'noteRef', width: 14 },
    { header: 'Line Item / Classification', key: 'particulars', width: 48 },
    { header: 'Current Period (BDT)', key: 'current', width: 24, style: { numFmt: CURRENCY_FMT } },
    { header: 'Comparative Period (BDT)', key: 'comparative', width: 24, style: { numFmt: CURRENCY_FMT } },
    { header: '% of Revenue', key: 'pct', width: 14 },
  ];
  applyHeaderStyle(ws2.getRow(1), 5);
  addProvenanceRow(
    ws2,
    5,
    buildSheetProvenanceText(
      snapshot,
      `Posted Journals P&L (${reportingProfile.ifrs18Status}; ${reportingProfile.adoptionNote})`,
    ),
  );

  const addPlSection = (
    catTitle: string,
    lines: Array<[string, string, bigint, bigint]>,
    subtotalTitle: string,
    subAmtPoisha: bigint,
    subCmpPoisha: bigint,
    isCategorySubtotal = false,
  ) => {
    const head = ws2.addRow(['', catTitle, '', '', '']);
    head.font = BOLD_FONT;
    head.fill = SECTION_FILL;
    for (const [nRef, label, cPoisha, compPoisha] of lines) {
      const pctStr = revPoisha !== 0n ? formatPercentBigInt(cPoisha, revPoisha) : '—';
      ws2.addRow([
        nRef,
        sanitizeCellValue(label),
        poishaToSpreadsheetValue(cPoisha),
        poishaToSpreadsheetValue(compPoisha),
        pctStr,
      ]);
    }
    const subPctStr = revPoisha !== 0n ? formatPercentBigInt(subAmtPoisha, revPoisha) : '—';
    const prefix = isCategorySubtotal ? reportingProfile.pnlSubtotalPrefix : 'Subtotal — ';
    const subRow = ws2.addRow([
      '',
      `${prefix}${subtotalTitle}`,
      poishaToSpreadsheetValue(subAmtPoisha),
      poishaToSpreadsheetValue(subCmpPoisha),
      subPctStr,
    ]);
    subRow.font = BOLD_FONT;
    ws2.addRow([]);
  };

  if (pnl) {
    const pnlLines = (key: string, sign: 1 | -1 = 1): Array<[string, string, bigint, bigint]> => {
      const sec = pnl.sections.find((s) => s.key === key);
      if (!sec || sec.lines.length === 0) return [];
      const factor = BigInt(sign);
      return sec.lines.map((l) => [
        l.noteRef ?? resolveNoteRef(l.accountCode),
        `${l.accountCode ? `${l.accountCode} — ` : ''}${l.accountNameEn}`,
        BigInt(l.amountPoisha) * factor,
        BigInt(l.comparativePoisha) * factor,
      ]);
    };

    const operatingLines: Array<[string, string, bigint, bigint]> = [
      ...pnlLines('revenue', 1),
      ...pnlLines('costOfSales', -1),
      ['', 'Gross Profit', gpPoisha, gpCmpPoisha],
      ...pnlLines('operatingExpenses', -1),
    ];
    addPlSection(
      '1. OPERATING CATEGORY',
      operatingLines,
      'Operating Profit or Loss (EBIT)',
      opPoisha,
      opCmpPoisha,
      true,
    );
    addPlSection(
      '2. INVESTING CATEGORY',
      pnlLines('investingIncome', 1),
      'Profit / (Loss) Before Financing and Income Taxes',
      pbfitPoisha,
      pbfitCmpPoisha,
      true,
    );
    addPlSection(
      '3. FINANCING CATEGORY',
      pnlLines('financeCosts', -1),
      'Profit / (Loss) Before Income Tax (PBT)',
      pbtPoisha,
      pbtCmpPoisha,
      true,
    );
    addPlSection(
      '4. INCOME TAXES CATEGORY (IAS 12 & ITA 2023)',
      pnlLines('incomeTax', -1),
      'Profit / (Loss) for the Period (Net Profit)',
      npPoisha,
      npCmpPoisha,
      true,
    );
  } else {
    addPlSection(
      '1. OPERATING CATEGORY',
      [
        ['Note 21', 'Revenue from contracts with customers (IFRS 15)', 0n, 0n],
        ['Note 22', 'Cost of goods sold / service cost', 0n, 0n],
        ['', 'Gross Profit', 0n, 0n],
        ['Note 23', 'Operating expenses', 0n, 0n],
      ],
      'Operating Profit or Loss (EBIT)',
      0n,
      0n,
      true,
    );
    addPlSection(
      '2. INVESTING CATEGORY',
      [['Note 24', 'Investing income', 0n, 0n]],
      'Profit / (Loss) Before Financing and Income Taxes',
      0n,
      0n,
      true,
    );
    addPlSection(
      '3. FINANCING CATEGORY',
      [['Note 25', 'Finance costs', 0n, 0n]],
      'Profit / (Loss) Before Income Tax (PBT)',
      0n,
      0n,
      true,
    );
    addPlSection(
      '4. INCOME TAXES CATEGORY (IAS 12 & ITA 2023)',
      [['Note 26', 'Income tax expense', 0n, 0n]],
      'Profit / (Loss) for the Period (Net Profit)',
      0n,
      0n,
      true,
    );
  }

  // ---------------------------------------------------------------------------------------------
  // TAB 3: IAS 1 Balance Sheet
  // ---------------------------------------------------------------------------------------------
  const ws3 = wb.addWorksheet('IAS 1 Balance Sheet');
  ws3.columns = [
    { header: 'Note Ref', key: 'noteRef', width: 14 },
    { header: 'Particulars', key: 'particulars', width: 45 },
    { header: 'Current Period (BDT)', key: 'current', width: 24, style: { numFmt: CURRENCY_FMT } },
    { header: 'Comparative Period (BDT)', key: 'comparative', width: 24, style: { numFmt: CURRENCY_FMT } },
  ];
  applyHeaderStyle(ws3.getRow(1), 4);
  addProvenanceRow(ws3, 4, buildSheetProvenanceText(snapshot, 'Posted Journals Balance Sheet'));

  const addBsSection = (
    secTitle: string,
    lines: Array<[string, string, number | string, number | string]>,
    totalTitle: string,
    totalAmt: number | string,
    totalCmp: number | string,
  ) => {
    const head = ws3.addRow(['', secTitle, '', '']);
    head.font = BOLD_FONT;
    head.fill = SECTION_FILL;
    for (const [nRef, label, cVal, compVal] of lines) {
      ws3.addRow([nRef, sanitizeCellValue(label), cVal, compVal]);
    }
    const tRow = ws3.addRow(['', totalTitle, totalAmt, totalCmp]);
    tRow.font = BOLD_FONT;
    ws3.addRow([]);
  };

  const bsLines = (key: string): Array<[string, string, number | string, number | string]> => {
    if (!bs) return [];
    const sec = bs.sections.find((s) => s.key === key);
    if (!sec || sec.lines.length === 0) return [];
    return sec.lines.map((l) => [
      l.noteRef ?? resolveNoteRef(l.accountCode),
      `${l.accountCode ? `${l.accountCode} — ` : ''}${l.accountNameEn}`,
      poishaToSpreadsheetValue(l.amountPoisha),
      poishaToSpreadsheetValue(l.comparativePoisha),
    ]);
  };

  const nca = bs ? poishaToSpreadsheetValue(bs.totals.assetsNonCurrentPoisha) : 0;
  const ncaCmp = bs ? poishaToSpreadsheetValue(bs.totals.assetsNonCurrentComparativePoisha) : 0;
  addBsSection(
    'NON-CURRENT ASSETS',
    bs ? bsLines('assetsNonCurrent') : [['Note 4', 'Property, plant and equipment (PPE)', 0, 0]],
    'Total non-current assets',
    nca,
    ncaCmp,
  );

  const ca = bs ? poishaToSpreadsheetValue(bs.totals.assetsCurrentPoisha) : 0;
  const caCmp = bs ? poishaToSpreadsheetValue(bs.totals.assetsCurrentComparativePoisha) : 0;
  addBsSection(
    'CURRENT ASSETS',
    bs ? bsLines('assetsCurrent') : [['Note 11', 'Cash and cash equivalents', 0, 0]],
    'Total current assets',
    ca,
    caCmp,
  );

  const totalAssetsRow = ws3.addRow(['', 'TOTAL ASSETS', totAssets, totAssetsCmp]);
  totalAssetsRow.font = BOLD_FONT;
  ws3.addRow([]);

  const eq = bs ? poishaToSpreadsheetValue(bs.totals.equityPoisha) : 0;
  const eqCmp = bs ? poishaToSpreadsheetValue(bs.totals.equityComparativePoisha) : 0;
  addBsSection(
    'EQUITY',
    bs ? bsLines('equity') : [['Note 12', 'Share capital & reserves', 0, 0]],
    'Total equity',
    eq,
    eqCmp,
  );

  const ncl = bs ? poishaToSpreadsheetValue(bs.totals.liabilitiesNonCurrentPoisha) : 0;
  const nclCmp = bs ? poishaToSpreadsheetValue(bs.totals.liabilitiesNonCurrentComparativePoisha) : 0;
  addBsSection(
    'NON-CURRENT LIABILITIES',
    bs ? bsLines('liabilitiesNonCurrent') : [['Note 15', 'Non-current borrowings & deferred tax', 0, 0]],
    'Total non-current liabilities',
    ncl,
    nclCmp,
  );

  const cl = bs ? poishaToSpreadsheetValue(bs.totals.liabilitiesCurrentPoisha) : 0;
  const clCmp = bs ? poishaToSpreadsheetValue(bs.totals.liabilitiesCurrentComparativePoisha) : 0;
  addBsSection(
    'CURRENT LIABILITIES',
    bs ? bsLines('liabilitiesCurrent') : [['Note 16', 'Trade and other payables', 0, 0]],
    'Total current liabilities',
    cl,
    clCmp,
  );

  const totalEqLiabRow = ws3.addRow(['', 'TOTAL EQUITY AND LIABILITIES', totEqLiab, totEqLiabCmp]);
  totalEqLiabRow.font = BOLD_FONT;

  const deltaRow = ws3.addRow(['', 'ACCOUNTING EQUATION DELTA (Total Assets - [Liabilities + Equity])', bsDelta, 0]);
  deltaRow.font = BOLD_FONT;

  // ---------------------------------------------------------------------------------------------
  // TAB 4: IAS 7 Cash Flows
  // ---------------------------------------------------------------------------------------------
  const ws4 = wb.addWorksheet('IAS 7 Cash Flows');
  ws4.columns = [
    { header: 'Note Ref', key: 'noteRef', width: 14 },
    { header: 'Cash Flow Item', key: 'particulars', width: 52 },
    { header: 'Direct Method (BDT)', key: 'direct', width: 24, style: { numFmt: CURRENCY_FMT } },
    { header: 'Indirect Method (BDT)', key: 'indirect', width: 24, style: { numFmt: CURRENCY_FMT } },
    { header: 'Comparative (BDT)', key: 'comparative', width: 24, style: { numFmt: CURRENCY_FMT } },
  ];
  applyHeaderStyle(ws4.getRow(1), 5);
  addProvenanceRow(ws4, 5, buildSheetProvenanceText(snapshot, 'Posted Journals Cash Flows'));

  const addCfHead = (title: string) => {
    const r = ws4.addRow(['', title, '', '', '']);
    r.font = BOLD_FONT;
    r.fill = SECTION_FILL;
  };

  addCfHead('CASH FLOWS FROM OPERATING ACTIVITIES');
  const opSection = cf?.sections[0];
  if (opSection && opSection.lines.length > 0) {
    for (const line of opSection.lines) {
      if (['1140', '1145', '1125', '2120', '2130', '1150', '2140', '2141'].includes(line.accountCode ?? '')) {
        continue;
      }
      ws4.addRow([
        line.noteRef ?? resolveNoteRef(line.accountCode),
        sanitizeCellValue(`${line.accountCode ? `${line.accountCode} — ` : ''}${line.accountNameEn}`),
        poishaToSpreadsheetValue(line.amountPoisha),
        0,
        poishaToSpreadsheetValue(line.comparativePoisha),
      ]);
    }
  }
  ws4.addRow([
    'A-Challan 0311',
    'Cash Paid for VDS & Net VAT to Treasury (A-Challan 1/1141/0010/0311)',
    cfVatVds,
    cfVatVds,
    0,
  ]);
  ws4.addRow([
    'A-Challan 0101',
    'Cash Paid for TDS & Advance Income Tax (A-Challans 0101-0116)',
    cfTdsAit,
    cfTdsAit,
    0,
  ]);

  if (cf?.indirectMethod) {
    ws4.addRow([
      'P&L PBT',
      'Profit Before Income Tax (PBT) — Indirect Starting Point',
      0,
      poishaToSpreadsheetValue(cf.indirectMethod.profitBeforeTaxPoisha),
      0,
    ]);
    for (const adj of cf.indirectMethod.adjustments) {
      ws4.addRow([
        adj.noteRef ?? 'IAS 7',
        sanitizeCellValue(`Adjustment: ${adj.accountNameEn}`),
        0,
        poishaToSpreadsheetValue(adj.amountPoisha),
        poishaToSpreadsheetValue(adj.comparativePoisha),
      ]);
    }
    for (const wc of cf.indirectMethod.workingCapitalChanges) {
      ws4.addRow([
        wc.noteRef ?? 'WC',
        sanitizeCellValue(wc.accountNameEn),
        0,
        poishaToSpreadsheetValue(wc.amountPoisha),
        poishaToSpreadsheetValue(wc.comparativePoisha),
      ]);
    }
  } else {
    ws4.addRow(['P&L PBT', 'Profit Before Income Tax (PBT) — Indirect Starting Point', 0, 0, 0]);
  }

  const opSumRow = ws4.addRow([
    '',
    'Net cash generated from operating activities',
    cfOperating,
    cfOperating,
    cfOperatingCmp,
  ]);
  opSumRow.font = BOLD_FONT;
  ws4.addRow([]);

  addCfHead('CASH FLOWS FROM INVESTING ACTIVITIES');
  const invSection = cf?.sections[1];
  if (invSection) {
    for (const line of invSection.lines) {
      const val = poishaToSpreadsheetValue(line.amountPoisha);
      const cmp = poishaToSpreadsheetValue(line.comparativePoisha);
      ws4.addRow([
        line.noteRef ?? resolveNoteRef(line.accountCode),
        sanitizeCellValue(`${line.accountCode ? `${line.accountCode} — ` : ''}${line.accountNameEn}`),
        val,
        val,
        cmp,
      ]);
    }
  }
  const invTotal = cf ? poishaToSpreadsheetValue(cf.sections[1]?.totalPoisha ?? '0') : 0;
  const invCmp = cf ? poishaToSpreadsheetValue(cf.sections[1]?.comparativeTotalPoisha ?? '0') : 0;
  const invSumRow = ws4.addRow(['', 'Net cash used in investing activities', invTotal, invTotal, invCmp]);
  invSumRow.font = BOLD_FONT;
  ws4.addRow([]);

  addCfHead('CASH FLOWS FROM FINANCING ACTIVITIES');
  const finSection = cf?.sections[2];
  if (finSection) {
    for (const line of finSection.lines) {
      const val = poishaToSpreadsheetValue(line.amountPoisha);
      const cmp = poishaToSpreadsheetValue(line.comparativePoisha);
      ws4.addRow([
        line.noteRef ?? resolveNoteRef(line.accountCode),
        sanitizeCellValue(`${line.accountCode ? `${line.accountCode} — ` : ''}${line.accountNameEn}`),
        val,
        val,
        cmp,
      ]);
    }
  }
  const finTotal = cf ? poishaToSpreadsheetValue(cf.sections[2]?.totalPoisha ?? '0') : 0;
  const finCmp = cf ? poishaToSpreadsheetValue(cf.sections[2]?.comparativeTotalPoisha ?? '0') : 0;
  const finSumRow = ws4.addRow(['', 'Net cash used in financing activities', finTotal, finTotal, finCmp]);
  finSumRow.font = BOLD_FONT;
  ws4.addRow([]);

  const cfNetChangeCmp = cf ? poishaToSpreadsheetValue(cf.netChangeComparativePoisha) : 0;
  const cfOpenCashCmp = cf ? poishaToSpreadsheetValue(cf.openingCashComparativePoisha) : 0;
  const nChangeRow = ws4.addRow([
    '',
    'Net increase / (decrease) in cash and cash equivalents',
    cfNetChange,
    cfNetChange,
    cfNetChangeCmp,
  ]);
  nChangeRow.font = BOLD_FONT;
  const openCashRow = ws4.addRow([
    'Note 11',
    'Cash and cash equivalents at beginning of period',
    cfOpenCash,
    cfOpenCash,
    cfOpenCashCmp,
  ]);
  openCashRow.font = BOLD_FONT;
  const closeCashRow = ws4.addRow([
    'Note 11',
    'Cash and cash equivalents at end of period',
    cfCloseCash,
    cfCloseCash,
    cfCloseCashCmp,
  ]);
  closeCashRow.font = BOLD_FONT;
  const diffRow = ws4.addRow([
    '',
    'Cash flow reconciliation difference (must be 0.00)',
    cfReconcileDiff,
    cfReconcileDiff,
    0,
  ]);
  diffRow.font = BOLD_FONT;

  // ---------------------------------------------------------------------------------------------
  // TAB 5: IAS 12 Tax Schedule
  // ---------------------------------------------------------------------------------------------
  const ws5 = wb.addWorksheet('IAS 12 Tax Schedule');
  ws5.columns = [
    { header: 'Particulars / Computation Line', key: 'particulars', width: 45 },
    { header: 'ITA 2023 / IAS Ref', key: 'sectionRef', width: 20 },
    { header: 'Amount (BDT)', key: 'amount', width: 24, style: { numFmt: CURRENCY_FMT } },
    { header: 'Explanatory Notes', key: 'notes', width: 46 },
  ];
  applyHeaderStyle(ws5.getRow(1), 4);
  addProvenanceRow(
    ws5,
    4,
    buildSheetProvenanceText(
      snapshot,
      `${REPORT_TEMPLATES.corporateTax.version} (Pending Tax Review; asset lines gated on Card 09 dated asset history)`,
    ),
  );

  const taxAcctDep = corpTax ? poishaToSpreadsheetValue(corpTax.depreciationTiming.accountingDepreciationPoisha) : 0;
  const taxCashOver50k = corpTax ? poishaToSpreadsheetValue(corpTax.section55AddBacks.cashPaymentsOver50kPoisha) : 0;
  const taxOtherAddBack = corpTax
    ? poishaToSpreadsheetValue(
        BigInt(corpTax.section55AddBacks.excessPerquisitesPoisha) +
          BigInt(corpTax.section55AddBacks.excessEntertainmentPoisha) +
          BigInt(corpTax.section55AddBacks.otherInadmissiblePoisha),
      )
    : 0;
  const tax3rdSchDep = corpTax
    ? poishaToSpreadsheetValue(-BigInt(corpTax.depreciationTiming.thirdScheduleTaxDepreciationPoisha))
    : 0;
  const taxableBusinessProfit = corpTax ? poishaToSpreadsheetValue(corpTax.taxableIncomePoisha) : 0;
  const corpTaxRateDecimal = corpTax ? corpTax.corporateTaxRateBps / 10000 : 0.275;
  const regularCorpTax = corpTax ? poishaToSpreadsheetValue(corpTax.regularCorporateTaxPoisha) : 0;
  const minTurnoverTax = corpTax ? poishaToSpreadsheetValue(corpTax.section163MinimumTax.turnoverTaxPoisha) : 0;
  const applicableCorpTax = corpTax ? poishaToSpreadsheetValue(corpTax.applicableCorporateTaxPoisha) : 0;
  const aitPaidS154 = corpTax
    ? poishaToSpreadsheetValue(
        -(BigInt(corpTax.taxCredits.aitPaidUnderSection154Poisha) + BigInt(corpTax.taxCredits.importAitPoisha)),
      )
    : 0;
  const customerTds = corpTax ? poishaToSpreadsheetValue(-BigInt(corpTax.taxCredits.tdsDeductedByCustomersPoisha)) : 0;
  const netTaxPayable = corpTax ? poishaToSpreadsheetValue(corpTax.netTaxPayablePoisha) : 0;
  const ppeCarrying = corpTax ? poishaToSpreadsheetValue(corpTax.depreciationTiming.accountingPpeCarryingPoisha) : 0;
  const ppeTaxBase = corpTax ? poishaToSpreadsheetValue(corpTax.depreciationTiming.taxBasePpePoisha) : 0;
  const ppeTempDiff = corpTax
    ? poishaToSpreadsheetValue(corpTax.depreciationTiming.taxableTemporaryDifferencePoisha)
    : 0;
  const deferredTaxClosing = corpTax
    ? poishaToSpreadsheetValue(corpTax.depreciationTiming.deferredTaxLiabilityPoisha)
    : 0;

  const taxRows: Array<[string, string, number | string, string]> = [
    ['Accounting Profit Before Tax (PBT)', 'P&L Statement', pbt, 'Derived from P&L statement (unaudited)'],
    [
      'Add: Accounting depreciation & amortisation',
      'IAS 16 / IAS 38',
      taxAcctDep,
      'Derived from fixed_asset_depreciation_runs (requires Card 09 verified asset history)',
    ],
    [
      'Add: Inadmissible cash payments (> BDT 50,000 / 1,00,000)',
      'ITA 2023 s.55',
      taxCashOver50k,
      'Cash bills, cash payments & petty cash > 50k',
    ],
    ['Add: Un-vouched & penal expenses', 'ITA 2023 s.56', taxOtherAddBack, 'Statutory disallowance add-back'],
    [
      'Less: Tax depreciation admissible per 3rd Schedule',
      'ITA 2023 3rd Sch',
      tax3rdSchDep,
      'Third Schedule tax depreciation allowance (requires Card 09 verified asset history)',
    ],
    ['Taxable Business Profit for the Year', 'ITA 2023 s.45', taxableBusinessProfit, 'Net assessable income (draft)'],
    [
      'Statutory Corporate Tax Rate',
      'ITA 2023',
      corpTaxRateDecimal,
      `Effective rate ${(corpTaxRateDecimal * 100).toFixed(2)}% (pending tax counsel review)`,
    ],
    ['Regular Corporate Income Tax Liability', 'ITA 2023 s.45', regularCorpTax, 'Assessable income * corporate rate'],
    [
      'Section 163 Minimum Tax Test (0.60% above BDT 3 Cr)',
      'ITA 2023 s.163',
      minTurnoverTax,
      corpTax?.section163MinimumTax.bindingBasis ?? 'REGULAR_TAX',
    ],
    [
      'Higher of Regular Tax vs Minimum Tax (Applicable Tax)',
      'ITA 2023',
      applicableCorpTax,
      'Corporate income tax computation (ITA 2023 — unaudited draft)',
    ],
    [
      'Less: Advance Income Tax (AIT) Paid under Section 154',
      'ITA 2023 s.154',
      aitPaidS154,
      'Deposited / Import AIT (Account 1150)',
    ],
    ['Less: TDS Deducted by Customers at Source', 'ITA 2023 s.89-91', customerTds, 'Customer receipt & advance AIT'],
    ['Net Tax Payable / (Refund Claimable)', 'Balance Sheet', netTaxPayable, 'Applicable tax less AIT & TDS credits'],
    [
      'Accounting Carrying Value of PPE',
      'IAS 16',
      ppeCarrying,
      'Dated PPE carrying value (depends on Card 09 verification)',
    ],
    ['Tax Base of PPE', 'ITA 2023', ppeTaxBase, 'Dated PPE tax WDV (depends on Card 09 verification)'],
    ['Taxable Temporary Difference', 'IAS 12', ppeTempDiff, 'Accounting carrying value minus tax base'],
    [
      'Deferred Tax Liability / (Asset) Closing Balance',
      'Account 2530',
      deferredTaxClosing,
      'Temporary difference * corporate rate',
    ],
  ];

  for (const r of taxRows) {
    const added = ws5.addRow([sanitizeCellValue(r[0]), r[1], r[2], sanitizeCellValue(r[3])]);
    if (r[0].includes('Taxable Business') || r[0].includes('Applicable Tax') || r[0].includes('Net Tax Payable')) {
      added.font = BOLD_FONT;
    }
  }

  // ---------------------------------------------------------------------------------------------
  // TAB 6: Mushak 9.1 VAT Return (Internal Draft)
  // ---------------------------------------------------------------------------------------------
  const ws6 = wb.addWorksheet('Mushak 9.1 VAT Return');
  ws6.columns = [
    { header: 'Part / Schedule', key: 'part', width: 16 },
    { header: 'Description', key: 'description', width: 48 },
    { header: 'Base Value (BDT)', key: 'base', width: 24, style: { numFmt: CURRENCY_FMT } },
    { header: 'Output VAT / Tax (BDT)', key: 'vat', width: 24, style: { numFmt: CURRENCY_FMT } },
    { header: 'Rebate / Credit (BDT)', key: 'rebate', width: 24, style: { numFmt: CURRENCY_FMT } },
    { header: 'Note Ref', key: 'noteRef', width: 24 },
  ];
  applyHeaderStyle(ws6.getRow(1), 6);
  addProvenanceRow(
    ws6,
    6,
    buildSheetProvenanceText(
      snapshot,
      `${REPORT_TEMPLATES.vatReturn.version} (${vat?.filing.watermark ?? 'DRAFT — NOT FILED'})`,
    ),
  );

  if (vat && vat.parts && vat.parts.length > 0) {
    for (const part of vat.parts) {
      for (const rowItem of part.rows) {
        const amt = poishaToSpreadsheetValue(rowItem.amountPoisha);
        let baseCol: number | string = 0;
        let vatCol: number | string = 0;
        let rebateCol: number | string = 0;
        let noteText = rowItem.note ?? `Part ${part.part}`;

        if (part.part === 3) {
          if (rowItem.labelEn.includes('Note 9')) {
            vatCol = amt;
          } else {
            baseCol = amt;
          }
        } else if (part.part === 4) {
          if (rowItem.labelEn.startsWith('Taxable purchases')) {
            baseCol = amt;
          } else if (rowItem.labelEn.includes('Note 23')) {
            rebateCol = amt;
          } else if (rowItem.labelEn.includes('Section 46 disallowed')) {
            noteText = `Non-rebateable BDT ${formatPoishaAsBdt(rowItem.amountPoisha)}`;
          }
        } else if (part.part === 5 || part.part === 7) {
          vatCol = amt;
        } else if (part.part === 6 || (part.part >= 8 && part.part <= 11)) {
          rebateCol = amt;
        } else if (part.part === 12) {
          baseCol = amt;
        }

        ws6.addRow([
          `Part ${part.part}`,
          sanitizeCellValue(rowItem.labelEn),
          baseCol,
          vatCol,
          rebateCol,
          sanitizeCellValue(noteText),
        ]);
      }
      const partTotal = poishaToSpreadsheetValue(part.totalPoisha);
      const totRow = ws6.addRow([
        `Part ${part.part} Total`,
        sanitizeCellValue(part.titleEn),
        part.part === 12 ? partTotal : 0,
        part.part === 3 || part.part === 5 || part.part === 7 ? partTotal : 0,
        part.part === 4 || part.part === 6 || (part.part >= 8 && part.part <= 11) ? partTotal : 0,
        'Subtotal',
      ]);
      totRow.font = BOLD_FONT;
    }
  } else {
    const templateVatRows: Array<[string, string, number, number, number, string]> = [
      ['Part 3', 'Output Tax on Supplies (Notes 1–9)', 0, 0, 0, 'Template Mode'],
      ['Part 4', 'Input Tax Rebate on Purchases (Notes 10–23)', 0, 0, 0, 'Template Mode'],
      ['Part 7', 'Net Tax Calculation (Notes 34–51)', 0, 0, 0, 'Template Mode'],
    ];
    for (const r of templateVatRows) {
      const added = ws6.addRow([r[0], r[1], r[2], r[3], r[4], r[5]]);
      added.font = BOLD_FONT;
    }
  }

  // ---------------------------------------------------------------------------------------------
  // TAB 7: Section 177 WHT Schedule
  // ---------------------------------------------------------------------------------------------
  const ws7 = wb.addWorksheet('Section 177 WHT Schedule');
  ws7.columns = [
    { header: 'SL', key: 'sl', width: 8 },
    { header: 'Deductee Name', key: 'name', width: 30 },
    { header: 'Deductee TIN', key: 'tin', width: 18 },
    { header: 'Deductee BIN', key: 'bin', width: 18 },
    { header: 'Section', key: 'section', width: 14 },
    { header: 'Payment Nature', key: 'nature', width: 24 },
    { header: 'Gross Bill (BDT)', key: 'gross', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'TDS Rate', key: 'rate', width: 12 },
    { header: 'TDS Withheld (BDT)', key: 'tds', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'VDS Withheld (BDT)', key: 'vds', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'A-Challan No', key: 'challanNo', width: 20 },
    { header: 'Economic Code', key: 'code', width: 20 },
    { header: 'Deposit Date', key: 'date', width: 14 },
    { header: 'Status', key: 'status', width: 14 },
  ];
  applyHeaderStyle(ws7.getRow(1), 14);
  addProvenanceRow(
    ws7,
    14,
    buildSheetProvenanceText(snapshot, `${REPORT_TEMPLATES.withholding.version} (Dated Withholding & GL Tie)`),
  );

  let totGrossPoisha = 0n;
  let totTdsPoisha = 0n;
  let totVdsPoisha = 0n;
  let whtSerial = 0;

  if (isDbBacked) {
    const activeWhtRows = (wht?.rows ?? []).filter((entry) => entry.status !== 'REVERSED');
    const partyTaxMap = new Map(snapshot.whtPartyTaxEntries);

    for (const entry of activeWhtRows) {
      whtSerial += 1;
      const basePoisha = BigInt(entry.basePoisha || '0');
      const amtPoisha = BigInt(entry.amountPoisha || '0');
      const baseBdt = poishaToSpreadsheetValue(basePoisha);
      const amtBdt = poishaToSpreadsheetValue(amtPoisha);
      const isTds = entry.taxType === 'TDS';
      const isVds = entry.taxType === 'VDS';
      const partyMeta = partyTaxMap.get(entry.partyId);
      const defaultEconomic = isTds ? '1/1141/0010/0111' : '1/1141/0010/0311';
      ws7.addRow([
        whtSerial,
        sanitizeCellValue(entry.partyNameEn),
        sanitizeCellValue(partyMeta?.tin ?? ''),
        sanitizeCellValue(partyMeta?.bin ?? ''),
        isTds ? 'ITA 2023' : entry.taxType === 'REVERSE_CHARGE' ? 'VAT RCM' : 'VAT s.49',
        sanitizeCellValue(entry.taxType),
        baseBdt,
        `${(entry.rateBps / 100).toFixed(2)}%`,
        isTds ? amtBdt : 0,
        isVds ? amtBdt : 0,
        sanitizeCellValue(entry.challanNumber ?? ''),
        sanitizeCellValue(entry.economicCode ?? defaultEconomic),
        entry.depositDate ?? '',
        entry.status,
      ]);
      totGrossPoisha += basePoisha;
      if (isTds) totTdsPoisha += amtPoisha;
      if (isVds) totVdsPoisha += amtPoisha;
    }

    if (options.payrollDetailRows && options.payrollDetailRows.length > 0) {
      for (const pRow of options.payrollDetailRows) {
        whtSerial += 1;
        const grossB = BigInt(pRow.grossPayPoisha);
        const tdsB = BigInt(pRow.tdsPoisha);
        const grossBdt = poishaToSpreadsheetValue(grossB);
        const tdsBdt = poishaToSpreadsheetValue(tdsB);
        const ratePct = grossB > 0n ? formatPercentBigInt(tdsB, grossB) : '0.00%';
        ws7.addRow([
          whtSerial,
          sanitizeCellValue(pRow.nameEn),
          sanitizeCellValue(pRow.etin ?? ''),
          '',
          's.86',
          'Employee Salaries & Wages',
          grossBdt,
          ratePct,
          tdsBdt,
          0,
          '',
          '1/1141/0010/0112',
          pRow.batchDate,
          'PAYROLL_POSTED',
        ]);
        totGrossPoisha += grossB;
        totTdsPoisha += tdsB;
      }
    } else {
      for (const agg of snapshot.payrollAggRows) {
        whtSerial += 1;
        const grossB = BigInt(agg.grossPayPoisha);
        const tdsB = BigInt(agg.tdsPoisha);
        const grossBdt = poishaToSpreadsheetValue(grossB);
        const tdsBdt = poishaToSpreadsheetValue(tdsB);
        const ratePct = grossB > 0n ? formatPercentBigInt(tdsB, grossB) : '0.00%';
        ws7.addRow([
          whtSerial,
          `Employee Salaries & Wages (Aggregate · ${agg.employeeCount} ${agg.employeeCount === 1 ? 'employee' : 'employees'}, PII Redacted)`,
          'REDACTED',
          '',
          's.86',
          'Employee Salaries & Wages',
          grossBdt,
          ratePct,
          tdsBdt,
          0,
          '',
          '1/1141/0010/0112',
          agg.batchDate,
          'PAYROLL_POSTED',
        ]);
        totGrossPoisha += grossB;
        totTdsPoisha += tdsB;
      }
    }
  } else {
    ws7.addRow([
      1,
      'Template Row (No Database)',
      '',
      '',
      'ITA 2023',
      'Vendor Withholding Schedule',
      0,
      '0.00%',
      0,
      0,
      '',
      '1/1141/0010/0111',
      '',
      'TEMPLATE',
    ]);
  }

  let reconciliationStatus = 'TEMPLATE';
  let controlNoteText: string | null = null;
  if (snapshot.whtControlProof) {
    const proof = snapshot.whtControlProof;
    reconciliationStatus = proof.reconciliationStatus;
    const regTds = BigInt(proof.regTdsPoisha);
    const regVds = BigInt(proof.regVdsPoisha);
    const glTds = BigInt(proof.glTdsPoisha);
    const glVds = BigInt(proof.glVdsPoisha);
    const tdsVariance = totTdsPoisha - glTds;
    const vdsVariance = totVdsPoisha - glVds;
    controlNoteText = `Control proof (${fromDate} to ${toDate}): Register Vendor TDS ${formatPoishaExact(regTds)} / VDS ${formatPoishaExact(regVds)} BDT; GL Control TDS ${formatPoishaExact(glTds)} / VDS ${formatPoishaExact(glVds)} BDT; Variance TDS ${formatPoishaExact(tdsVariance)} / VDS ${formatPoishaExact(vdsVariance)} BDT.`;
  }

  const whtTotRow = ws7.addRow([
    '',
    'TOTAL SCHEDULE AMOUNTS',
    '',
    '',
    '',
    '',
    poishaToSpreadsheetValue(totGrossPoisha),
    '',
    poishaToSpreadsheetValue(totTdsPoisha),
    poishaToSpreadsheetValue(totVdsPoisha),
    '',
    '',
    '',
    reconciliationStatus,
  ]);
  whtTotRow.font = BOLD_FONT;

  if (controlNoteText) {
    const controlRow = ws7.addRow(['', controlNoteText]);
    controlRow.font = { name: 'Calibri', size: 9, italic: true };
  }

  // ---------------------------------------------------------------------------------------------
  // TAB 8: Trial Balance
  // ---------------------------------------------------------------------------------------------
  const ws8 = wb.addWorksheet('Trial Balance');
  ws8.columns = [
    { header: 'Account Code', key: 'code', width: 14 },
    { header: 'Account Name', key: 'name', width: 38 },
    { header: 'Type', key: 'type', width: 14 },
    { header: 'Sub-Category', key: 'subCategory', width: 24 },
    { header: 'IFRS Note', key: 'noteRef', width: 12 },
    { header: 'Opening Debit (BDT)', key: 'od', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'Opening Credit (BDT)', key: 'oc', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'Period Debit (BDT)', key: 'pd', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'Period Credit (BDT)', key: 'pc', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'Closing Debit (BDT)', key: 'cd', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'Closing Credit (BDT)', key: 'cc', width: 22, style: { numFmt: CURRENCY_FMT } },
  ];
  applyHeaderStyle(ws8.getRow(1), 11);
  addProvenanceRow(ws8, 11, buildSheetProvenanceText(snapshot, 'Posted Journals Trial Balance'));

  let todPoisha = 0n;
  let tocPoisha = 0n;
  let tpdPoisha = 0n;
  let tpcPoisha = 0n;
  let tcdPoisha = 0n;
  let tccPoisha = 0n;
  if (tb && tb.trialBalance?.rows?.length) {
    for (const r of tb.trialBalance.rows) {
      const odPoisha = BigInt(r.openingDebitPoisha || '0');
      const ocPoisha = BigInt(r.openingCreditPoisha || '0');
      const pdPoisha = BigInt(r.periodDebitPoisha || '0');
      const pcPoisha = BigInt(r.periodCreditPoisha || '0');
      const cdPoisha = BigInt(r.closingDebitPoisha || '0');
      const ccPoisha = BigInt(r.closingCreditPoisha || '0');
      todPoisha += odPoisha;
      tocPoisha += ocPoisha;
      tpdPoisha += pdPoisha;
      tpcPoisha += pcPoisha;
      tcdPoisha += cdPoisha;
      tccPoisha += ccPoisha;
      ws8.addRow([
        r.accountCode,
        sanitizeCellValue(r.accountNameEn),
        r.accountType,
        r.subCategory,
        resolveNoteRef(r.accountCode, r.accountType, r.subCategory, r.statementNoteRef),
        poishaToSpreadsheetValue(odPoisha),
        poishaToSpreadsheetValue(ocPoisha),
        poishaToSpreadsheetValue(pdPoisha),
        poishaToSpreadsheetValue(pcPoisha),
        poishaToSpreadsheetValue(cdPoisha),
        poishaToSpreadsheetValue(ccPoisha),
      ]);
    }
  }
  const totTbRow = ws8.addRow([
    '',
    'TOTAL BALANCES',
    '',
    '',
    '',
    poishaToSpreadsheetValue(todPoisha),
    poishaToSpreadsheetValue(tocPoisha),
    poishaToSpreadsheetValue(tpdPoisha),
    poishaToSpreadsheetValue(tpcPoisha),
    poishaToSpreadsheetValue(tcdPoisha),
    poishaToSpreadsheetValue(tccPoisha),
  ]);
  totTbRow.font = BOLD_FONT;
  const diffCheck = ws8.addRow([
    '',
    'CONTROL PROOF: Closing Debits = Closing Credits',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    (tb?.trialBalance.balanced ?? true) ? 'OK (0.00 DIFFERENCE)' : 'OUT OF BALANCE',
    '',
  ]);
  diffCheck.font = BOLD_FONT;

  // ---------------------------------------------------------------------------------------------
  // TAB 9: General Ledger & Audit Trail
  // ---------------------------------------------------------------------------------------------
  const ws9 = wb.addWorksheet('General Ledger & Audit Trail');
  ws9.columns = [
    { header: 'Journal No', key: 'journalNo', width: 18 },
    { header: 'Posting Date', key: 'date', width: 14 },
    { header: 'Source Module', key: 'module', width: 16 },
    { header: 'Document Ref', key: 'docRef', width: 18 },
    { header: 'Account Code', key: 'code', width: 14 },
    { header: 'Account Name', key: 'name', width: 32 },
    { header: 'Narration', key: 'narration', width: 38 },
    { header: 'Debit (BDT)', key: 'debit', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'Credit (BDT)', key: 'credit', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'SHA-256 Hash', key: 'hash', width: 24 },
    { header: 'Previous Hash', key: 'prevHash', width: 24 },
    { header: 'Chain Status', key: 'chainStatus', width: 26 },
  ];
  applyHeaderStyle(ws9.getRow(1), 12);
  addProvenanceRow(
    ws9,
    12,
    buildSheetProvenanceText(
      snapshot,
      `Posted Journal Lines (Digest Coverage: ${chainCheck?.digestCoverage ?? 'UNSPECIFIED'})`,
    ),
  );

  const GL_ROW_CAP = 5000;
  if (isDbBacked) {
    if (snapshot.glTruncated) {
      const warnRow = ws9.addRow([
        'WARNING',
        '',
        'TRUNCATED',
        '',
        '',
        `General Ledger export truncated at ${GL_ROW_CAP} rows`,
        `More than ${GL_ROW_CAP} journal lines exist in ${fromDate} to ${toDate}. Export a narrower date range for complete GL detail.`,
        '',
        '',
        '',
        '',
        'TRUNCATED',
      ]);
      warnRow.font = BOLD_FONT;
      warnRow.fill = SECTION_FILL;
    }
    for (const row of snapshot.glRows) {
      const hasHash = Boolean(row.entryHash);
      const chainLabel =
        !hasHash || !chainCheck?.valid
          ? 'UNVERIFIED'
          : row.hashVersion === 2
            ? 'VERIFIED (v2 line-identity)'
            : 'VERIFIED (v1 header-only)';
      ws9.addRow([
        sanitizeCellValue(String(row.journalNumber ?? 'JRN')),
        row.postingDate,
        String(row.sourceModule ?? 'MANUAL'),
        sanitizeCellValue(String(row.sourceDocRef ?? '')),
        String(row.accountCode ?? ''),
        sanitizeCellValue(String(row.accountName ?? '')),
        sanitizeCellValue(String(row.narrationEn ?? '')),
        poishaToSpreadsheetValue(BigInt(row.debitPoisha ?? '0')),
        poishaToSpreadsheetValue(BigInt(row.creditPoisha ?? '0')),
        row.entryHash ? row.entryHash.slice(0, 22) : 'MISSING_HASH',
        row.prevEntryHash ? row.prevEntryHash.slice(0, 22) : 'GENESIS',
        chainLabel,
      ]);
    }
    if (snapshot.glTruncated) {
      const footerWarnRow = ws9.addRow([
        'WARNING',
        '',
        'TRUNCATED',
        '',
        '',
        `TRUNCATION NOTICE: Export capped at ${GL_ROW_CAP} rows`,
        `Journal lines beyond row ${GL_ROW_CAP} were omitted from this tab.`,
        '',
        '',
        '',
        '',
        'TRUNCATED',
      ]);
      footerWarnRow.font = BOLD_FONT;
      footerWarnRow.fill = SECTION_FILL;
    }
  }

  const uint8 = await wb.xlsx.writeBuffer();
  const buffer = Buffer.from(uint8);
  const artifactSha256 = createHash('sha256').update(buffer).digest('hex');
  return { buffer, artifactSha256 };
}

/**
 * Generates the 9-Tab Statutory & IFRS Audit Pack inside ONE PostgreSQL REPEATABLE READ READ ONLY
 * snapshot (for DB-backed exports) and returns the workbook buffer, SHA-256 digests, and
 * PII-redacted reproducible snapshot payload.
 */
export async function generateNineTabAuditPack(
  companyId: string,
  fiscalYearId: string,
  db?: Queryable,
  options: GenerateNineTabAuditPackOptions = {},
): Promise<GeneratedNineTabAuditPack> {
  const includePayrollPii = options.includePayrollPii ?? true;
  const issuerLabel = options.issuerLabel ?? 'System / Unspecified';
  const versionNumber = options.versionNumber ?? 1;
  const supersedesVersionId = options.supersedesVersionId ?? null;
  const amendmentReason = options.amendmentReason ?? null;

  if (!db) {
    const nowIso = new Date().toISOString();
    const snapshot: AuditPackSnapshot = {
      snapshotVersion: 1,
      isDbBacked: false,
      companyId,
      fiscalYearId,
      companyName: 'Template Entity (No Database)',
      companyBin: null,
      companyTin: null,
      reportingProfile: resolveReportingProfile(null, '2025-07-01', '2026-06-30'),
      fiscalYearLabel: 'Template Fiscal Year',
      fromDate: '2025-07-01',
      toDate: '2026-06-30',
      templateVersion: REPORT_TEMPLATES.auditPack.version,
      reviewStatus: REPORT_TEMPLATES.auditPack.reviewStatus,
      templateSource: REPORT_TEMPLATES.auditPack.source,
      scopeLabel: 'Company-Wide (All Branches)',
      issuerLabel,
      snapshotAt: nowIso,
      generatedAt: nowIso,
      versionNumber: 0,
      supersedesVersionId: null,
      amendmentReason: null,
      headJournal: {
        id: null,
        journalNumber: null,
        postingDate: null,
        hashSeq: null,
        entryHash: null,
        hashVersion: null,
      },
      pnl: null,
      bs: null,
      cf: null,
      tb: null,
      vat: null,
      wht: null,
      corpTax: null,
      chainCheck: null,
      whtPartyTaxEntries: [],
      payrollRunIds: [],
      payrollAggRows: [],
      whtControlProof: null,
      glRows: [],
      glTruncated: false,
    };
    const snapshotSha256 = createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
    const { buffer, artifactSha256 } = await renderNineTabAuditPackFromSnapshot(snapshot);
    return { buffer, artifactSha256, snapshotSha256, snapshot, tb: null, bs: null };
  }

  const collectFromClient = async (
    client: Queryable,
  ): Promise<{
    snapshot: AuditPackSnapshot;
    payrollDetailRows?: AuditPackPayrollDetailRow[];
    tb: TrialBalanceReportDto;
    bs: BalanceSheetDto;
  }> => {
    const snapTimeRes = await client.query<{ snapshot_at: Date }>('SELECT now() AS snapshot_at');
    const snapshotAt = (snapTimeRes.rows[0]?.snapshot_at ?? new Date()).toISOString();

    const compRes = await client.query<{
      legal_name: string;
      bin: string | null;
      tin: string | null;
      reporting_framework: string | null;
    }>('SELECT legal_name, bin, tin, reporting_framework FROM companies WHERE id = $1', [companyId]);
    const compRow = compRes.rows[0];
    if (!compRow) {
      throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found.');
    }

    const fyRes = await client.query<{ label: string; start_date: Date; end_date: Date }>(
      'SELECT label, start_date, end_date FROM fiscal_years WHERE company_id = $1 AND id = $2',
      [companyId, fiscalYearId],
    );
    const fyRow = fyRes.rows[0];
    if (!fyRow) {
      throw new AppError(404, 'FISCAL_YEAR_NOT_FOUND', 'Fiscal year not found.');
    }

    const companyName = compRow.legal_name;
    const companyBin = compRow.bin?.trim() ? compRow.bin.trim() : null;
    const companyTin = compRow.tin?.trim() ? compRow.tin.trim() : null;
    const fiscalYearLabel = fyRow.label;
    const fromDate = formatDatabaseDate(fyRow.start_date);
    const toDate = formatDatabaseDate(fyRow.end_date);
    const reportingProfile = resolveReportingProfile(compRow.reporting_framework, fromDate, toDate);

    const priorFyRes = await client.query<{ start_date: Date; end_date: Date }>(
      `SELECT start_date, end_date
         FROM fiscal_years
        WHERE company_id = $1 AND end_date < $2::date
        ORDER BY end_date DESC
        LIMIT 1`,
      [companyId, fromDate],
    );
    const priorFy = priorFyRes.rows[0];
    const scopeInput: ReportScopeInput = {
      from: fromDate,
      to: toDate,
      ...(priorFy
        ? {
            comparativeFrom: formatDatabaseDate(priorFy.start_date),
            comparativeTo: formatDatabaseDate(priorFy.end_date),
          }
        : {}),
    };
    const asOfScopeInput: ReportScopeInput = {
      asOf: toDate,
      ...(priorFy ? { comparativeAsOf: formatDatabaseDate(priorFy.end_date) } : {}),
    };

    const tb = await getTrialBalanceReport(client, companyId, scopeInput);
    const bs = await getBalanceSheetReport(client, companyId, asOfScopeInput);
    if (options.validateExportable) {
      assertReportExportable(tb);
      assertReportExportable(bs);
    }

    const pnl = await getProfitAndLossReport(client, companyId, scopeInput);
    const cf = await getCashFlowReport(client, companyId, scopeInput);

    if (options.onAfterInitialReads) {
      await options.onAfterInitialReads();
    }

    const vat = await getVatReturnDraft(client, companyId, scopeInput);
    const wht = await getWithholdingRegisterReport(client, companyId, scopeInput);
    const corpTax = await getCorporateTaxSchedule(client, companyId, scopeInput);
    const chainCheck = await verifyCompanyJournalHashChain(client, companyId);

    const headRes = await client.query<{
      id: string;
      journal_number: string | null;
      posting_date: Date;
      hash_seq: string | null;
      entry_hash: string | null;
      hash_version: number | null;
    }>(
      `SELECT id, journal_number, posting_date, hash_seq::text AS hash_seq, entry_hash, hash_version
         FROM journals
        WHERE company_id = $1 AND status IN ('POSTED', 'REVERSED')
        ORDER BY hash_seq DESC NULLS LAST, posted_at DESC NULLS LAST, id DESC
        LIMIT 1`,
      [companyId],
    );
    const headRow = headRes.rows[0];
    const headJournal = headRow
      ? {
          id: headRow.id,
          journalNumber: headRow.journal_number,
          postingDate: formatDatabaseDate(headRow.posting_date),
          hashSeq: headRow.hash_seq,
          entryHash: headRow.entry_hash,
          hashVersion: headRow.hash_version,
        }
      : { id: null, journalNumber: null, postingDate: null, hashSeq: null, entryHash: null, hashVersion: null };

    const activeWhtRows = (wht?.rows ?? []).filter((entry) => entry.status !== 'REVERSED');
    const partyIds = [...new Set(activeWhtRows.map((r) => r.partyId))];
    const whtPartyTaxEntries: Array<[string, { tin: string | null; bin: string | null }]> = [];
    if (partyIds.length > 0) {
      const partyRes = await client.query<{ id: string; tin: string | null; bin: string | null }>(
        `SELECT id, tin, bin FROM parties WHERE company_id = $1 AND id = ANY($2::uuid[])`,
        [companyId, partyIds],
      );
      for (const p of partyRes.rows) {
        whtPartyTaxEntries.push([p.id, { tin: p.tin, bin: p.bin }]);
      }
    }

    const payrollAggRes = await client.query<{
      run_id: string;
      batch_date: Date;
      gross_pay_poisha: string;
      tds_poisha: string;
      employee_count: number;
    }>(
      `SELECT r.id AS run_id, r.batch_date,
              COALESCE(SUM(l.gross_pay_poisha), 0)::text AS gross_pay_poisha,
              COALESCE(SUM(l.tds_poisha), 0)::text AS tds_poisha,
              COUNT(*)::int AS employee_count
         FROM payroll_runs r
         JOIN payroll_run_lines l ON l.company_id = r.company_id AND l.run_id = r.id
        WHERE r.company_id = $1
          AND r.status IN ('POSTED', 'DISBURSED')
          AND r.batch_date BETWEEN $2::date AND $3::date
          AND l.tds_poisha > 0
        GROUP BY r.id, r.batch_date
        ORDER BY r.batch_date ASC, r.id ASC`,
      [companyId, fromDate, toDate],
    );
    const payrollAggRows: AuditPackPayrollAggRow[] = payrollAggRes.rows.map((row) => ({
      runId: row.run_id,
      batchDate: formatDatabaseDate(row.batch_date),
      grossPayPoisha: row.gross_pay_poisha,
      tdsPoisha: row.tds_poisha,
      employeeCount: row.employee_count,
    }));
    const payrollRunIds = payrollAggRows.map((row) => row.runId);
    const payrollDetailRows = includePayrollPii
      ? await queryAuditPackPayrollDetailRows(client, companyId, payrollRunIds)
      : undefined;

    let vendorTdsPoisha = 0n;
    let vendorVdsPoisha = 0n;
    for (const entry of activeWhtRows) {
      const amtPoisha = BigInt(entry.amountPoisha || '0');
      if (entry.taxType === 'TDS') vendorTdsPoisha += amtPoisha;
      if (entry.taxType === 'VDS') vendorVdsPoisha += amtPoisha;
    }
    let salaryTdsPoisha = 0n;
    for (const agg of payrollAggRows) {
      salaryTdsPoisha += BigInt(agg.tdsPoisha);
    }
    const totTdsPoisha = vendorTdsPoisha + salaryTdsPoisha;
    const totVdsPoisha = vendorVdsPoisha;

    let regTdsPoisha = 0n;
    let regVdsPoisha = 0n;
    for (const t of wht?.totals ?? []) {
      if (t.status === 'REVERSED') continue;
      if (t.taxType === 'TDS') regTdsPoisha += BigInt(t.amountPoisha || '0');
      if (t.taxType === 'VDS') regVdsPoisha += BigInt(t.amountPoisha || '0');
    }

    const policy = await getPurchaseTaxPolicy(client, companyId);
    const tdsMappedId = policy.approval?.tdsPayableAccountId ?? null;
    const vdsMappedId = policy.approval?.vdsPayableAccountId ?? null;
    const controlAccRes = await client.query<{ id: string; code: string; control_subledger: string }>(
      `SELECT id, code, control_subledger
         FROM accounts
        WHERE company_id = $1
          AND (
            id = $2::uuid
            OR id = $3::uuid
            OR control_subledger IN ('TDS_PAYABLE', 'VDS_PAYABLE')
            OR code IN ('2130', '2140', '2141')
          )`,
      [companyId, tdsMappedId, vdsMappedId],
    );

    const tdsAccountIdSet = new Set<string>();
    const vdsAccountIdSet = new Set<string>();
    for (const acc of controlAccRes.rows) {
      if (
        acc.id === tdsMappedId ||
        acc.control_subledger === 'TDS_PAYABLE' ||
        acc.code === '2140' ||
        acc.code === '2141'
      ) {
        tdsAccountIdSet.add(acc.id);
      }
      if (acc.id === vdsMappedId || acc.control_subledger === 'VDS_PAYABLE' || acc.code === '2130') {
        vdsAccountIdSet.add(acc.id);
      }
    }
    const tdsAccountIds = [...tdsAccountIdSet];
    const vdsAccountIds = [...vdsAccountIdSet];
    const allControlIds = [...new Set([...tdsAccountIds, ...vdsAccountIds])];

    let glTdsPoisha = 0n;
    let glVdsPoisha = 0n;
    if (allControlIds.length > 0) {
      const glCtrlRes = await client.query<{ account_id: string; net_credit: string }>(
        `SELECT l.account_id,
                COALESCE(SUM(l.credit_poisha - l.debit_poisha), 0)::text AS net_credit
           FROM journal_lines l
           JOIN journals j ON j.company_id = l.company_id AND j.id = l.journal_id
           LEFT JOIN journals oj ON oj.company_id = j.company_id AND oj.id = j.reversal_of_journal_id
          WHERE l.company_id = $1
            AND l.account_id = ANY($2::uuid[])
            AND j.posting_date BETWEEN $3::date AND $4::date
            AND j.status IN ('POSTED', 'REVERSED')
            AND j.source_module NOT IN ('TREASURY', 'OPENING_BALANCE')
            AND COALESCE(oj.source_module, '') <> 'TREASURY'
          GROUP BY l.account_id`,
        [companyId, allControlIds, fromDate, toDate],
      );
      for (const r of glCtrlRes.rows) {
        const netCredit = BigInt(r.net_credit || '0');
        if (tdsAccountIdSet.has(r.account_id)) glTdsPoisha += netCredit;
        if (vdsAccountIdSet.has(r.account_id)) glVdsPoisha += netCredit;
      }
    }

    const registerAgrees = vendorTdsPoisha === regTdsPoisha && vendorVdsPoisha === regVdsPoisha;
    const controlsMapped =
      (totTdsPoisha === 0n || tdsAccountIds.length > 0) && (totVdsPoisha === 0n || vdsAccountIds.length > 0);
    const glAgrees = controlsMapped && totTdsPoisha === glTdsPoisha && totVdsPoisha === glVdsPoisha;
    const reconciliationStatus = !controlsMapped
      ? 'UNRECONCILED — CONTROL ACCOUNTS UNMAPPED'
      : registerAgrees && glAgrees
        ? 'RECONCILED'
        : 'UNRECONCILED — CONTROL VARIANCE';

    const GL_ROW_CAP = 5000;
    const glRes = await client.query<{
      journal_number: string | null;
      posting_date: Date;
      source_module: string;
      source_doc_ref: string | null;
      account_code: string;
      account_name: string;
      narration_en: string;
      debit_poisha: string;
      credit_poisha: string;
      entry_hash: string | null;
      prev_entry_hash: string | null;
      hash_version: number | null;
    }>(
      `SELECT j.journal_number, j.posting_date, j.source_module,
              COALESCE(j.source_doc_ref, '') AS source_doc_ref,
              a.code AS account_code, a.name_en AS account_name,
              j.narration_en, jl.debit_poisha::text AS debit_poisha,
              jl.credit_poisha::text AS credit_poisha,
              j.entry_hash, j.prev_hash AS prev_entry_hash, j.hash_version
         FROM journal_lines jl
         JOIN journals j ON j.id = jl.journal_id AND j.company_id = jl.company_id
         JOIN accounts a ON a.id = jl.account_id AND a.company_id = jl.company_id
        WHERE jl.company_id = $1
          AND j.status IN ('POSTED', 'REVERSED')
          AND j.posting_date BETWEEN $2::date AND $3::date
        ORDER BY j.posting_date ASC, j.journal_number ASC, jl.line_no ASC
        LIMIT ${GL_ROW_CAP + 1}`,
      [companyId, fromDate, toDate],
    );
    const glTruncated = glRes.rows.length > GL_ROW_CAP;
    const glRows: AuditPackGlRow[] = (glTruncated ? glRes.rows.slice(0, GL_ROW_CAP) : glRes.rows).map((r) => ({
      journalNumber: r.journal_number,
      postingDate: formatDatabaseDate(r.posting_date),
      sourceModule: r.source_module,
      sourceDocRef: r.source_doc_ref ?? '',
      accountCode: r.account_code,
      accountName: r.account_name,
      narrationEn: r.narration_en,
      debitPoisha: r.debit_poisha,
      creditPoisha: r.credit_poisha,
      entryHash: r.entry_hash,
      prevEntryHash: r.prev_entry_hash,
      hashVersion: r.hash_version,
    }));

    const snapshot: AuditPackSnapshot = {
      snapshotVersion: 1,
      isDbBacked: true,
      companyId,
      fiscalYearId,
      companyName,
      companyBin,
      companyTin,
      reportingProfile,
      fiscalYearLabel,
      fromDate,
      toDate,
      templateVersion: REPORT_TEMPLATES.auditPack.version,
      reviewStatus: REPORT_TEMPLATES.auditPack.reviewStatus,
      templateSource: REPORT_TEMPLATES.auditPack.source,
      scopeLabel: 'Company-Wide (All Branches)',
      issuerLabel,
      snapshotAt,
      generatedAt: snapshotAt,
      versionNumber,
      supersedesVersionId,
      amendmentReason,
      headJournal,
      pnl,
      bs,
      cf,
      tb,
      vat,
      wht,
      corpTax,
      chainCheck,
      whtPartyTaxEntries,
      payrollRunIds,
      payrollAggRows,
      whtControlProof: {
        controlsMapped,
        reconciliationStatus,
        regTdsPoisha: regTdsPoisha.toString(),
        regVdsPoisha: regVdsPoisha.toString(),
        glTdsPoisha: glTdsPoisha.toString(),
        glVdsPoisha: glVdsPoisha.toString(),
      },
      glRows,
      glTruncated,
    };

    return { snapshot, payrollDetailRows, tb, bs };
  };

  const collected =
    'connect' in db
      ? await withReadOnlySnapshot(db as Pool, (client) => collectFromClient(client))
      : await collectFromClient(db);

  const snapshotSha256 = createHash('sha256').update(JSON.stringify(collected.snapshot)).digest('hex');
  const { buffer, artifactSha256 } = await renderNineTabAuditPackFromSnapshot(collected.snapshot, {
    payrollDetailRows: collected.payrollDetailRows,
  });

  return {
    buffer,
    artifactSha256,
    snapshotSha256,
    snapshot: collected.snapshot,
    tb: collected.tb,
    bs: collected.bs,
  };
}

/**
 * Builds the 9-Tab Statutory & IFRS Audit Pack Buffer.
 */
export async function generateNineTabAuditPackBuffer(
  companyId: string,
  fiscalYearId: string,
  db?: Queryable,
  options: GenerateNineTabAuditPackOptions = {},
): Promise<Buffer> {
  const result = await generateNineTabAuditPack(companyId, fiscalYearId, db, options);
  return result.buffer;
}
