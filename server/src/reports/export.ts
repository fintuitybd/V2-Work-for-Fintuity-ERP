import ExcelJS from 'exceljs';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { formatDatabaseDate } from '../company/dates.ts';
import { formatPoishaAsBdt } from '../company/money.ts';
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
import { getCorporateTaxSchedule, type CorporateTaxScheduleDto } from './incomeTaxService.ts';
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

function cell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const text = sanitizeCellValue(raw);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function row(values: readonly unknown[]): string {
  return values.map(cell).join(',');
}

function metadata(
  reportKey: string,
  scope: { companyName: string; branchName: string | null; labelEn: string },
  templateVersion: string,
  reviewStatus: string,
  generatedAt: string,
): string[] {
  return [
    `# report_key,${cell(reportKey)}`,
    `# company,${cell(scope.companyName)}`,
    `# branch,${cell(scope.branchName ?? 'All branches / unassigned as applicable')}`,
    `# period,${cell(scope.labelEn)}`,
    `# template_version,${cell(templateVersion)}`,
    `# review_status,${cell(reviewStatus)}`,
    `# generated_at,${cell(generatedAt)}`,
    '',
  ];
}

function amountCells(poisha: string): [string, string] {
  return [poisha, formatPoishaAsBdt(poisha)];
}

function statementCsv(report: ProfitAndLossDto | BalanceSheetDto | CashFlowDto, includeComparatives: boolean): string {
  const lines = metadata(
    report.reportKey,
    report.scope,
    report.template.version,
    report.reviewStatus,
    report.generatedAt,
  );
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

export function exportReportCsv(reportKey: string, report: unknown): string {
  switch (reportKey) {
    case 'PROFIT_AND_LOSS':
      return statementCsv(report as ProfitAndLossDto, true);
    case 'BALANCE_SHEET':
      return statementCsv(report as BalanceSheetDto, true);
    case 'CASH_FLOW':
      return statementCsv(report as CashFlowDto, true);
    case 'CHANGES_IN_EQUITY': {
      const value = report as ChangesInEquityDto;
      const lines = metadata(
        value.reportKey,
        value.scope,
        value.template.version,
        value.reviewStatus,
        value.generatedAt,
      );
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
      const lines = metadata(
        value.reportKey,
        value.scope,
        value.template.version,
        value.reviewStatus,
        value.generatedAt,
      );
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
      const lines = metadata(
        value.reportKey,
        value.scope,
        value.template.version,
        value.reviewStatus,
        value.generatedAt,
      );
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
      const lines = metadata(
        value.reportKey,
        value.scope,
        value.template.version,
        value.reviewStatus,
        value.generatedAt,
      );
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
      const lines = metadata(
        value.reportKey,
        value.scope,
        value.template.version,
        value.reviewStatus,
        value.generatedAt,
      );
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
      const lines = metadata(
        value.reportKey,
        value.scope,
        value.template.version,
        value.reviewStatus,
        value.generatedAt,
      );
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
      const lines = metadata(
        value.reportKey,
        value.scope,
        value.template.version,
        value.reviewStatus,
        value.generatedAt,
      );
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
      const lines = metadata(
        value.reportKey,
        value.scope,
        value.template.version,
        value.reviewStatus,
        value.generatedAt,
      );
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
      const lines = metadata(
        value.reportKey,
        value.scope,
        value.template.version,
        value.reviewStatus,
        value.generatedAt,
      );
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
      const lines = metadata(
        value.reportKey,
        value.scope,
        value.template.version,
        value.reviewStatus,
        value.generatedAt,
      );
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
      const lines = metadata(
        value.reportKey,
        value.scope,
        value.template.version,
        value.reviewStatus,
        value.generatedAt,
      );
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
      const lines = metadata(
        value.reportKey,
        value.scope,
        value.template.version,
        value.reviewStatus,
        value.generatedAt,
      );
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
      const lines = metadata(
        value.reportKey,
        value.scope,
        value.template.version,
        value.reviewStatus,
        value.generatedAt,
      );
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

/**
 * Builds the 9-Tab Statutory & IFRS Boardroom-Grade Audit Pack Buffer.
 * Supports IAS 1, IFRS 18, IAS 7 (Direct & Indirect), IAS 12, Mushak 9.1, and Section 177.
 */
export async function generateNineTabAuditPackBuffer(
  companyId: string,
  fiscalYearId: string,
  db?: Queryable,
  options: { includePayrollPii?: boolean } = {},
): Promise<Buffer> {
  const includePayrollPii = options.includePayrollPii ?? true;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Fintuity Accounting Suite v2.1.0';
  wb.lastModifiedBy = 'Statutory Audit Engine';
  wb.created = new Date();
  wb.modified = new Date();

  let companyName = 'Template Entity (No Database)';
  let companyBin = 'N/A';
  let companyTin = 'N/A';
  let fromDate = '2025-07-01';
  let toDate = '2026-06-30';
  let fiscalYearLabel = 'Template Fiscal Year';

  let pnl: ProfitAndLossDto | null = null;
  let bs: BalanceSheetDto | null = null;
  let cf: CashFlowDto | null = null;
  let tb: TrialBalanceReportDto | null = null;
  let vat: VatReturnDraftDto | null = null;
  let wht: WithholdingRegisterDto | null = null;
  let corpTax: CorporateTaxScheduleDto | null = null;
  let chainCheck: {
    valid: boolean;
    checkedCount: number;
    headHash: string;
    brokenAtJournalId: string | null;
    brokenAtJournalNumber: string | null;
    v1Count?: number;
    v2Count?: number;
    digestCoverage?: string;
    assuranceNote?: string;
  } | null = null;

  if (db) {
    const [compRes, fyRes] = await Promise.all([
      db.query<{ legal_name: string; bin: string | null; tin: string | null }>(
        'SELECT legal_name, bin, tin FROM companies WHERE id = $1',
        [companyId],
      ),
      db.query<{ label: string; start_date: Date; end_date: Date }>(
        'SELECT label, start_date, end_date FROM fiscal_years WHERE company_id = $1 AND id = $2',
        [companyId, fiscalYearId],
      ),
    ]);
    const compRow = compRes.rows[0];
    if (!compRow) {
      throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found.');
    }
    const fyRow = fyRes.rows[0];
    if (!fyRow) {
      throw new AppError(404, 'FISCAL_YEAR_NOT_FOUND', 'Fiscal year not found.');
    }

    companyName = compRow.legal_name;
    companyBin = compRow.bin ?? 'N/A';
    companyTin = compRow.tin ?? 'N/A';
    fiscalYearLabel = fyRow.label;
    fromDate = formatDatabaseDate(fyRow.start_date);
    toDate = formatDatabaseDate(fyRow.end_date);

    const priorFyRes = await db.query<{ start_date: Date; end_date: Date }>(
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

    [pnl, bs, cf, tb, vat, wht, corpTax, chainCheck] = await Promise.all([
      getProfitAndLossReport(db, companyId, scopeInput),
      getBalanceSheetReport(db, companyId, asOfScopeInput),
      getCashFlowReport(db, companyId, scopeInput),
      getTrialBalanceReport(db, companyId, scopeInput),
      getVatReturnDraft(db, companyId, scopeInput),
      getWithholdingRegisterReport(db, companyId, scopeInput),
      getCorporateTaxSchedule(db, companyId, scopeInput),
      verifyCompanyJournalHashChain(db, companyId),
    ]);
  }

  // ---------------------------------------------------------------------------------------------
  // TAB 1: Audit Summary
  // ---------------------------------------------------------------------------------------------
  const ws1 = wb.addWorksheet('Audit Summary');
  ws1.views = [{ state: 'frozen', xSplit: 0, ySplit: 1 }];
  ws1.columns = [
    { header: 'Particulars', key: 'particulars', width: 45 },
    { header: 'Ref / Note', key: 'noteRef', width: 16 },
    { header: 'Current Period (BDT)', key: 'current', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'Comparative Period (BDT)', key: 'comparative', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'Audit Status / Verification', key: 'status', width: 34 },
  ];
  applyHeaderStyle(ws1.getRow(1), 5);

  const metaRows: Array<[string, string, string | number, string | number, string]> = [
    [
      'Entity Legal Name',
      '',
      sanitizeCellValue(companyName) as string,
      '',
      db ? 'Verified Statutory Entity' : 'Template Mode',
    ],
    ['Business Identification Number (BIN)', '', sanitizeCellValue(companyBin) as string, '', 'NBR VAT Registration'],
    ['Taxpayer Identification Number (TIN)', '', sanitizeCellValue(companyTin) as string, '', 'e-TIN Record'],
    ['Statutory Fiscal Year', '', sanitizeCellValue(fiscalYearLabel) as string, '', `${fromDate} to ${toDate}`],
    ['Financial Reporting Framework', '', 'IFRS / IAS (ICAB / FRC Adoption)', '', 'Statutory Reporting Framework'],
    ['Primary Governing Legislation', '', 'ITA 2023 / VAT & SD Act 2012', '', 'Bangladesh Statutory Compliance'],
    ['Audit Pack Generated Timestamp', '', new Date().toISOString(), '', 'UTC Generation Timestamp'],
  ];
  for (const r of metaRows) {
    const added = ws1.addRow(r);
    added.font = { name: 'Calibri', size: 10 };
  }

  ws1.addRow([]);
  const sHead1 = ws1.addRow(['KEY FINANCIAL & STATUTORY METRICS', '', '', '', '']);
  sHead1.font = BOLD_FONT;
  sHead1.fill = SECTION_FILL;

  const rev = pnl ? poishaToNumeric(pnl.totals.revenuePoisha) : 0;
  const revCmp = pnl ? poishaToNumeric(pnl.totals.revenueComparativePoisha) : 0;
  const cogs = pnl ? poishaToNumeric(pnl.totals.costOfSalesPoisha) : 0;
  const cogsCmp = pnl ? poishaToNumeric(pnl.totals.costOfSalesComparativePoisha) : 0;
  const gp = pnl ? poishaToNumeric(pnl.totals.grossProfitPoisha) : 0;
  const gpCmp = pnl ? poishaToNumeric(pnl.totals.grossProfitComparativePoisha) : 0;
  const op = pnl ? poishaToNumeric(pnl.totals.operatingProfitPoisha) : 0;
  const opCmp = pnl ? poishaToNumeric(pnl.totals.operatingProfitComparativePoisha) : 0;
  const pbfit = pnl
    ? poishaToNumeric(
        pnl.totals.profitBeforeFinancingAndTaxPoisha ??
          (BigInt(pnl.totals.operatingProfitPoisha) + BigInt(pnl.totals.investingIncomePoisha)).toString(),
      )
    : 0;
  const pbfitCmp = pnl
    ? poishaToNumeric(
        (
          BigInt(pnl.totals.operatingProfitComparativePoisha) + BigInt(pnl.totals.investingIncomeComparativePoisha)
        ).toString(),
      )
    : 0;
  const pbt = pnl ? poishaToNumeric(pnl.totals.profitBeforeTaxPoisha) : 0;
  const pbtCmp = pnl ? poishaToNumeric(pnl.totals.profitBeforeTaxComparativePoisha) : 0;
  const taxExp = pnl ? poishaToNumeric(pnl.totals.taxExpensePoisha) : 0;
  const taxExpCmp = pnl ? poishaToNumeric(pnl.totals.taxExpenseComparativePoisha) : 0;
  const np = pnl ? poishaToNumeric(pnl.totals.profitForPeriodPoisha) : 0;
  const npCmp = pnl ? poishaToNumeric(pnl.totals.profitForPeriodComparativePoisha) : 0;

  const totAssets = bs ? poishaToNumeric(bs.totals.totalAssetsPoisha) : 0;
  const totAssetsCmp = bs ? poishaToNumeric(bs.totals.totalAssetsComparativePoisha) : 0;
  const totEqLiab = bs ? poishaToNumeric(bs.totals.totalEquityAndLiabilitiesPoisha) : 0;
  const totEqLiabCmp = bs ? poishaToNumeric(bs.totals.totalEquityAndLiabilitiesComparativePoisha) : 0;
  const bsDeltaPoisha = BigInt(bs?.totals.accountingEquationDeltaPoisha ?? bs?.totals.imbalancePoisha ?? '0');
  const bsDelta = poishaToNumeric(bsDeltaPoisha);

  const cfOperating = cf ? poishaToNumeric(cf.sections[0]?.totalPoisha ?? '0') : 0;
  const cfOperatingCmp = cf ? poishaToNumeric(cf.sections[0]?.comparativeTotalPoisha ?? '0') : 0;
  const cfVatVds = cf ? poishaToNumeric(cf.cashPaidForVdsAndVatPoisha ?? '0') : 0;
  const cfTdsAit = cf ? poishaToNumeric(cf.cashPaidForTdsAndAitPoisha ?? '0') : 0;
  const cfCloseCash = cf ? poishaToNumeric(cf.closingCashPoisha) : 0;
  const cfCloseCashCmp = cf ? poishaToNumeric(cf.closingCashComparativePoisha) : 0;
  const cfOpenCash = cf ? poishaToNumeric(cf.openingCashPoisha) : 0;
  const cfNetChange = cf ? poishaToNumeric(cf.netChangePoisha) : 0;
  const cfReconcileDiff = cf
    ? poishaToNumeric(
        (BigInt(cf.openingCashPoisha) + BigInt(cf.netChangePoisha) - BigInt(cf.closingCashPoisha)).toString(),
      )
    : 0;

  const hashProofStatus = chainCheck
    ? chainCheck.valid
      ? `VALID (${chainCheck.checkedCount} Journals, 0 Gaps, ${chainCheck.digestCoverage ?? 'UNSPECIFIED'})`
      : `BROKEN AT ${chainCheck.brokenAtJournalNumber ?? chainCheck.brokenAtJournalId ?? 'UNKNOWN'}`
    : 'TEMPLATE MODE (NO DATABASE)';

  const grossMarginText = rev !== 0 ? `Gross Margin: ${((gp / rev) * 100).toFixed(2)}%` : 'Gross Margin: N/A';

  const summaryData: Array<[string, string, number, number, string]> = [
    ['Net Operating Revenue', 'Note 21', rev, revCmp, db ? 'Derived from Posted Ledger' : 'Template Mode'],
    ['Cost of Goods Sold (COGS)', 'Note 22', cogs, cogsCmp, db ? 'Derived from Posted Ledger' : 'Template Mode'],
    ['Gross Profit', '', gp, gpCmp, grossMarginText],
    ['Operating Profit (EBIT)', '', op, opCmp, 'IFRS 18 Mandatory Subtotal'],
    ['Profit Before Financing & Income Tax', '', pbfit, pbfitCmp, 'IFRS 18 Mandatory Subtotal'],
    ['Profit Before Income Tax (PBT)', '', pbt, pbtCmp, 'IFRS 18 Mandatory Subtotal'],
    ['Income Tax Expense (Current & Deferred)', 'Note 26', taxExp, taxExpCmp, 'IAS 12'],
    ['Net Profit for the Period', '', np, npCmp, 'Profit / (Loss) for Period'],
    ['Total Assets (IAS 1)', '', totAssets, totAssetsCmp, 'Derived from Posted Ledger'],
    ['Total Equity & Liabilities (IAS 1)', '', totEqLiab, totEqLiabCmp, 'Derived from Posted Ledger'],
    [
      'Balance Sheet Equation Delta (Assets - Eq - Liab)',
      '',
      bsDelta,
      0,
      bsDeltaPoisha === 0n ? 'BALANCED (0.00 BDT)' : `OUT OF BALANCE (${formatPoishaExact(bsDeltaPoisha)} BDT)`,
    ],
    ['Net Cash from Operating Activities (IAS 7)', '', cfOperating, cfOperatingCmp, 'IAS 7 Direct & Indirect'],
    ['Cash Paid for VDS & Net VAT', 'A-Challan 0311', cfVatVds, 0, 'Posted Treasury Outflows'],
    ['Cash Paid for TDS & Advance Income Tax', 'A-Challans 0101-0116', cfTdsAit, 0, 'Posted Treasury Outflows'],
    ['Closing Cash & Cash Equivalents', 'Note 11', cfCloseCash, cfCloseCashCmp, 'Posted Bank/Cash/MFS Ledger'],
    [
      'Cash Flow Reconciliation Variance',
      '',
      cfReconcileDiff,
      0,
      cfReconcileDiff === 0 ? 'EXACT MATCH (0.00 BDT)' : 'VARIANCE DETECTED',
    ],
    ['SHA-256 Ledger Audit Chain Proof', 'Security', chainCheck?.checkedCount ?? 0, 0, hashProofStatus],
  ];

  for (const r of summaryData) {
    const added = ws1.addRow([sanitizeCellValue(r[0]), r[1], r[2], r[3], sanitizeCellValue(r[4])]);
    if (r[0].includes('Mandatory') || r[0].includes('Net Profit') || r[0].includes('Equation Delta')) {
      added.font = BOLD_FONT;
    }
  }

  // ---------------------------------------------------------------------------------------------
  // TAB 2: IFRS 18 P&L
  // ---------------------------------------------------------------------------------------------
  const ws2 = wb.addWorksheet('IFRS 18 P&L');
  ws2.views = [{ state: 'frozen', xSplit: 0, ySplit: 1 }];
  ws2.columns = [
    { header: 'Note Ref', key: 'noteRef', width: 14 },
    { header: 'Line Item / Classification', key: 'particulars', width: 45 },
    { header: 'Current Period (BDT)', key: 'current', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'Comparative Period (BDT)', key: 'comparative', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: '% of Revenue', key: 'pct', width: 14 },
  ];
  applyHeaderStyle(ws2.getRow(1), 5);

  const addPlSection = (
    catTitle: string,
    lines: Array<[string, string, number, number]>,
    subtotalTitle: string,
    subAmt: number,
    subCmp: number,
    isMandatory = false,
  ) => {
    const head = ws2.addRow(['', catTitle, '', '', '']);
    head.font = BOLD_FONT;
    head.fill = SECTION_FILL;
    for (const [nRef, label, cVal, compVal] of lines) {
      const pctStr = rev !== 0 ? `${((cVal / rev) * 100).toFixed(2)}%` : '—';
      ws2.addRow([nRef, sanitizeCellValue(label), cVal, compVal, pctStr]);
    }
    const subPctStr = rev !== 0 ? `${((subAmt / rev) * 100).toFixed(2)}%` : '—';
    const subRow = ws2.addRow([
      '',
      `${isMandatory ? 'MANDATORY SUBTOTAL — ' : 'Subtotal — '}${subtotalTitle}`,
      subAmt,
      subCmp,
      subPctStr,
    ]);
    subRow.font = BOLD_FONT;
    ws2.addRow([]);
  };

  if (pnl) {
    const pnlLines = (key: string, sign = 1): Array<[string, string, number, number]> => {
      const sec = pnl!.sections.find((s) => s.key === key);
      if (!sec || sec.lines.length === 0) return [];
      return sec.lines.map((l) => [
        l.noteRef ?? resolveNoteRef(l.accountCode),
        `${l.accountCode ? `${l.accountCode} — ` : ''}${l.accountNameEn}`,
        sign * poishaToNumeric(l.amountPoisha),
        sign * poishaToNumeric(l.comparativePoisha),
      ]);
    };

    const operatingLines: Array<[string, string, number, number]> = [
      ...pnlLines('revenue', 1),
      ...pnlLines('costOfSales', -1),
      ['', 'Gross Profit', gp, gpCmp],
      ...pnlLines('operatingExpenses', -1),
    ];
    addPlSection('1. OPERATING CATEGORY', operatingLines, 'Operating Profit or Loss (EBIT)', op, opCmp, true);
    addPlSection(
      '2. INVESTING CATEGORY',
      pnlLines('investingIncome', 1),
      'Profit / (Loss) Before Financing and Income Taxes',
      pbfit,
      pbfitCmp,
      true,
    );
    addPlSection(
      '3. FINANCING CATEGORY',
      pnlLines('financeCosts', -1),
      'Profit / (Loss) Before Income Tax (PBT)',
      pbt,
      pbtCmp,
      true,
    );
    addPlSection(
      '4. INCOME TAXES CATEGORY (IAS 12 & ITA 2023)',
      pnlLines('incomeTax', -1),
      'Profit / (Loss) for the Period (Net Profit)',
      np,
      npCmp,
      true,
    );
  } else {
    addPlSection(
      '1. OPERATING CATEGORY',
      [
        ['Note 21', 'Revenue from contracts with customers (IFRS 15)', 0, 0],
        ['Note 22', 'Cost of goods sold / service cost', 0, 0],
        ['', 'Gross Profit', 0, 0],
        ['Note 23', 'Operating expenses', 0, 0],
      ],
      'Operating Profit or Loss (EBIT)',
      0,
      0,
      true,
    );
    addPlSection(
      '2. INVESTING CATEGORY',
      [['Note 24', 'Investing income', 0, 0]],
      'Profit / (Loss) Before Financing and Income Taxes',
      0,
      0,
      true,
    );
    addPlSection(
      '3. FINANCING CATEGORY',
      [['Note 25', 'Finance costs', 0, 0]],
      'Profit / (Loss) Before Income Tax (PBT)',
      0,
      0,
      true,
    );
    addPlSection(
      '4. INCOME TAXES CATEGORY (IAS 12 & ITA 2023)',
      [['Note 26', 'Income tax expense', 0, 0]],
      'Profit / (Loss) for the Period (Net Profit)',
      0,
      0,
      true,
    );
  }

  // ---------------------------------------------------------------------------------------------
  // TAB 3: IAS 1 Balance Sheet
  // ---------------------------------------------------------------------------------------------
  const ws3 = wb.addWorksheet('IAS 1 Balance Sheet');
  ws3.views = [{ state: 'frozen', xSplit: 0, ySplit: 1 }];
  ws3.columns = [
    { header: 'Note Ref', key: 'noteRef', width: 14 },
    { header: 'Particulars', key: 'particulars', width: 45 },
    { header: 'Current Period (BDT)', key: 'current', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'Comparative Period (BDT)', key: 'comparative', width: 22, style: { numFmt: CURRENCY_FMT } },
  ];
  applyHeaderStyle(ws3.getRow(1), 4);

  const addBsSection = (
    secTitle: string,
    lines: Array<[string, string, number, number]>,
    totalTitle: string,
    totalAmt: number,
    totalCmp: number,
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

  const bsLines = (key: string): Array<[string, string, number, number]> => {
    if (!bs) return [];
    const sec = bs.sections.find((s) => s.key === key);
    if (!sec || sec.lines.length === 0) return [];
    return sec.lines.map((l) => [
      l.noteRef ?? resolveNoteRef(l.accountCode),
      `${l.accountCode ? `${l.accountCode} — ` : ''}${l.accountNameEn}`,
      poishaToNumeric(l.amountPoisha),
      poishaToNumeric(l.comparativePoisha),
    ]);
  };

  const nca = bs ? poishaToNumeric(bs.totals.assetsNonCurrentPoisha) : 0;
  const ncaCmp = bs ? poishaToNumeric(bs.totals.assetsNonCurrentComparativePoisha) : 0;
  addBsSection(
    'NON-CURRENT ASSETS',
    bs ? bsLines('assetsNonCurrent') : [['Note 4', 'Property, plant and equipment (PPE)', 0, 0]],
    'Total non-current assets',
    nca,
    ncaCmp,
  );

  const ca = bs ? poishaToNumeric(bs.totals.assetsCurrentPoisha) : 0;
  const caCmp = bs ? poishaToNumeric(bs.totals.assetsCurrentComparativePoisha) : 0;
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

  const eq = bs ? poishaToNumeric(bs.totals.equityPoisha) : 0;
  const eqCmp = bs ? poishaToNumeric(bs.totals.equityComparativePoisha) : 0;
  addBsSection(
    'EQUITY',
    bs ? bsLines('equity') : [['Note 12', 'Share capital & reserves', 0, 0]],
    'Total equity',
    eq,
    eqCmp,
  );

  const ncl = bs ? poishaToNumeric(bs.totals.liabilitiesNonCurrentPoisha) : 0;
  const nclCmp = bs ? poishaToNumeric(bs.totals.liabilitiesNonCurrentComparativePoisha) : 0;
  addBsSection(
    'NON-CURRENT LIABILITIES',
    bs ? bsLines('liabilitiesNonCurrent') : [['Note 15', 'Non-current borrowings & deferred tax', 0, 0]],
    'Total non-current liabilities',
    ncl,
    nclCmp,
  );

  const cl = bs ? poishaToNumeric(bs.totals.liabilitiesCurrentPoisha) : 0;
  const clCmp = bs ? poishaToNumeric(bs.totals.liabilitiesCurrentComparativePoisha) : 0;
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
  ws4.views = [{ state: 'frozen', xSplit: 0, ySplit: 1 }];
  ws4.columns = [
    { header: 'Note Ref', key: 'noteRef', width: 14 },
    { header: 'Cash Flow Item', key: 'particulars', width: 52 },
    { header: 'Direct Method (BDT)', key: 'direct', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'Indirect Method (BDT)', key: 'indirect', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'Comparative (BDT)', key: 'comparative', width: 22, style: { numFmt: CURRENCY_FMT } },
  ];
  applyHeaderStyle(ws4.getRow(1), 5);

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
        poishaToNumeric(line.amountPoisha),
        0,
        poishaToNumeric(line.comparativePoisha),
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
      poishaToNumeric(cf.indirectMethod.profitBeforeTaxPoisha),
      0,
    ]);
    for (const adj of cf.indirectMethod.adjustments) {
      ws4.addRow([
        adj.noteRef ?? 'IAS 7',
        sanitizeCellValue(`Adjustment: ${adj.accountNameEn}`),
        0,
        poishaToNumeric(adj.amountPoisha),
        poishaToNumeric(adj.comparativePoisha),
      ]);
    }
    for (const wc of cf.indirectMethod.workingCapitalChanges) {
      ws4.addRow([
        wc.noteRef ?? 'WC',
        sanitizeCellValue(wc.accountNameEn),
        0,
        poishaToNumeric(wc.amountPoisha),
        poishaToNumeric(wc.comparativePoisha),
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
      const val = poishaToNumeric(line.amountPoisha);
      const cmp = poishaToNumeric(line.comparativePoisha);
      ws4.addRow([
        line.noteRef ?? resolveNoteRef(line.accountCode),
        sanitizeCellValue(`${line.accountCode ? `${line.accountCode} — ` : ''}${line.accountNameEn}`),
        val,
        val,
        cmp,
      ]);
    }
  }
  const invTotal = cf ? poishaToNumeric(cf.sections[1]?.totalPoisha ?? '0') : 0;
  const invCmp = cf ? poishaToNumeric(cf.sections[1]?.comparativeTotalPoisha ?? '0') : 0;
  const invSumRow = ws4.addRow(['', 'Net cash used in investing activities', invTotal, invTotal, invCmp]);
  invSumRow.font = BOLD_FONT;
  ws4.addRow([]);

  addCfHead('CASH FLOWS FROM FINANCING ACTIVITIES');
  const finSection = cf?.sections[2];
  if (finSection) {
    for (const line of finSection.lines) {
      const val = poishaToNumeric(line.amountPoisha);
      const cmp = poishaToNumeric(line.comparativePoisha);
      ws4.addRow([
        line.noteRef ?? resolveNoteRef(line.accountCode),
        sanitizeCellValue(`${line.accountCode ? `${line.accountCode} — ` : ''}${line.accountNameEn}`),
        val,
        val,
        cmp,
      ]);
    }
  }
  const finTotal = cf ? poishaToNumeric(cf.sections[2]?.totalPoisha ?? '0') : 0;
  const finCmp = cf ? poishaToNumeric(cf.sections[2]?.comparativeTotalPoisha ?? '0') : 0;
  const finSumRow = ws4.addRow(['', 'Net cash used in financing activities', finTotal, finTotal, finCmp]);
  finSumRow.font = BOLD_FONT;
  ws4.addRow([]);

  const cfNetChangeCmp = cf ? poishaToNumeric(cf.netChangeComparativePoisha) : 0;
  const cfOpenCashCmp = cf ? poishaToNumeric(cf.openingCashComparativePoisha) : 0;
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
  ws5.views = [{ state: 'frozen', xSplit: 0, ySplit: 1 }];
  ws5.columns = [
    { header: 'Particulars / Computation Line', key: 'particulars', width: 45 },
    { header: 'ITA 2023 / IAS Ref', key: 'sectionRef', width: 20 },
    { header: 'Amount (BDT)', key: 'amount', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'Explanatory Notes', key: 'notes', width: 40 },
  ];
  applyHeaderStyle(ws5.getRow(1), 4);

  const taxAcctDep = corpTax ? poishaToNumeric(corpTax.depreciationTiming.accountingDepreciationPoisha) : 0;
  const taxCashOver50k = corpTax ? poishaToNumeric(corpTax.section55AddBacks.cashPaymentsOver50kPoisha) : 0;
  const taxOtherAddBack = corpTax
    ? poishaToNumeric(
        (
          BigInt(corpTax.section55AddBacks.excessPerquisitesPoisha) +
          BigInt(corpTax.section55AddBacks.excessEntertainmentPoisha) +
          BigInt(corpTax.section55AddBacks.otherInadmissiblePoisha)
        ).toString(),
      )
    : 0;
  const tax3rdSchDep = corpTax ? -poishaToNumeric(corpTax.depreciationTiming.thirdScheduleTaxDepreciationPoisha) : 0;
  const taxableBusinessProfit = corpTax ? poishaToNumeric(corpTax.taxableIncomePoisha) : 0;
  const corpTaxRateDecimal = corpTax ? corpTax.corporateTaxRateBps / 10000 : 0.275;
  const regularCorpTax = corpTax ? poishaToNumeric(corpTax.regularCorporateTaxPoisha) : 0;
  const minTurnoverTax = corpTax ? poishaToNumeric(corpTax.section163MinimumTax.turnoverTaxPoisha) : 0;
  const applicableCorpTax = corpTax ? poishaToNumeric(corpTax.applicableCorporateTaxPoisha) : 0;
  const aitPaidS154 = corpTax
    ? -poishaToNumeric(
        (
          BigInt(corpTax.taxCredits.aitPaidUnderSection154Poisha) + BigInt(corpTax.taxCredits.importAitPoisha)
        ).toString(),
      )
    : 0;
  const customerTds = corpTax ? -poishaToNumeric(corpTax.taxCredits.tdsDeductedByCustomersPoisha) : 0;
  const netTaxPayable = corpTax ? poishaToNumeric(corpTax.netTaxPayablePoisha) : 0;
  const ppeCarrying = corpTax ? poishaToNumeric(corpTax.depreciationTiming.accountingPpeCarryingPoisha) : 0;
  const ppeTaxBase = corpTax ? poishaToNumeric(corpTax.depreciationTiming.taxBasePpePoisha) : 0;
  const ppeTempDiff = corpTax ? poishaToNumeric(corpTax.depreciationTiming.taxableTemporaryDifferencePoisha) : 0;
  const deferredTaxClosing = corpTax ? poishaToNumeric(corpTax.depreciationTiming.deferredTaxLiabilityPoisha) : 0;

  const taxRows: Array<[string, string, number, string]> = [
    ['Accounting Profit Before Tax (PBT)', 'P&L Statement', pbt, 'Derived from IFRS 18 P&L'],
    [
      'Add: Accounting depreciation & amortisation',
      'IAS 16 / IAS 38',
      taxAcctDep,
      'Derived from fixed_asset_depreciation_runs',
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
      'Third Schedule tax depreciation allowance',
    ],
    ['Taxable Business Profit for the Year', 'ITA 2023 s.45', taxableBusinessProfit, 'Net assessable income'],
    [
      'Statutory Corporate Tax Rate',
      'ITA 2023',
      corpTaxRateDecimal,
      `Effective rate ${(corpTaxRateDecimal * 100).toFixed(2)}%`,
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
      'Corporate income tax computation (ITA 2023)',
    ],
    [
      'Less: Advance Income Tax (AIT) Paid under Section 154',
      'ITA 2023 s.154',
      aitPaidS154,
      'Deposited / Import AIT (Account 1150)',
    ],
    ['Less: TDS Deducted by Customers at Source', 'ITA 2023 s.89-91', customerTds, 'Customer receipt & advance AIT'],
    ['Net Tax Payable / (Refund Claimable)', 'Balance Sheet', netTaxPayable, 'Applicable tax less AIT & TDS credits'],
    ['Accounting Carrying Value of PPE', 'IAS 16', ppeCarrying, 'Net book value from fixed_assets'],
    ['Tax Base of PPE', 'ITA 2023', ppeTaxBase, 'Tax written down value from fixed_assets'],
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
  // TAB 6: Mushak 9.1 VAT Return
  // ---------------------------------------------------------------------------------------------
  const ws6 = wb.addWorksheet('Mushak 9.1 VAT Return');
  ws6.views = [{ state: 'frozen', xSplit: 0, ySplit: 1 }];
  ws6.columns = [
    { header: 'Part / Schedule', key: 'part', width: 16 },
    { header: 'Description', key: 'description', width: 48 },
    { header: 'Base Value (BDT)', key: 'base', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'Output VAT / Tax (BDT)', key: 'vat', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'Rebate / Credit (BDT)', key: 'rebate', width: 22, style: { numFmt: CURRENCY_FMT } },
    { header: 'Note Ref', key: 'noteRef', width: 24 },
  ];
  applyHeaderStyle(ws6.getRow(1), 6);

  if (vat && vat.parts && vat.parts.length > 0) {
    for (const part of vat.parts) {
      for (const rowItem of part.rows) {
        const amt = poishaToNumeric(rowItem.amountPoisha);
        let baseCol = 0;
        let vatCol = 0;
        let rebateCol = 0;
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
      const partTotal = poishaToNumeric(part.totalPoisha);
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
  ws7.views = [{ state: 'frozen', xSplit: 0, ySplit: 1 }];
  ws7.columns = [
    { header: 'SL', key: 'sl', width: 8 },
    { header: 'Deductee Name', key: 'name', width: 30 },
    { header: 'Deductee TIN', key: 'tin', width: 18 },
    { header: 'Deductee BIN', key: 'bin', width: 18 },
    { header: 'Section', key: 'section', width: 14 },
    { header: 'Payment Nature', key: 'nature', width: 24 },
    { header: 'Gross Bill (BDT)', key: 'gross', width: 18, style: { numFmt: CURRENCY_FMT } },
    { header: 'TDS Rate', key: 'rate', width: 12 },
    { header: 'TDS Withheld (BDT)', key: 'tds', width: 18, style: { numFmt: CURRENCY_FMT } },
    { header: 'VDS Withheld (BDT)', key: 'vds', width: 18, style: { numFmt: CURRENCY_FMT } },
    { header: 'A-Challan No', key: 'challanNo', width: 20 },
    { header: 'Economic Code', key: 'code', width: 20 },
    { header: 'Deposit Date', key: 'date', width: 14 },
    { header: 'Status', key: 'status', width: 14 },
  ];
  applyHeaderStyle(ws7.getRow(1), 14);

  let totGrossPoisha = 0n;
  let totTdsPoisha = 0n;
  let totVdsPoisha = 0n;
  let whtSerial = 0;

  if (db) {
    const activeWhtRows = (wht?.rows ?? []).filter((entry) => entry.status !== 'REVERSED');
    const partyIds = [...new Set(activeWhtRows.map((r) => r.partyId))];
    const partyTaxMap = new Map<string, { tin: string | null; bin: string | null }>();
    if (partyIds.length > 0) {
      const partyRes = await db.query<{ id: string; tin: string | null; bin: string | null }>(
        `SELECT id, tin, bin FROM parties WHERE company_id = $1 AND id = ANY($2::uuid[])`,
        [companyId, partyIds],
      );
      for (const p of partyRes.rows) {
        partyTaxMap.set(p.id, { tin: p.tin, bin: p.bin });
      }
    }

    for (const entry of activeWhtRows) {
      whtSerial += 1;
      const basePoisha = BigInt(entry.basePoisha || '0');
      const amtPoisha = BigInt(entry.amountPoisha || '0');
      const baseBdt = poishaToNumeric(basePoisha);
      const amtBdt = poishaToNumeric(amtPoisha);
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

    if (includePayrollPii) {
      const payrollWhtRes = await db.query<{
        batch_date: Date;
        gross_pay_poisha: string;
        tds_poisha: string;
        name_en: string;
        etin: string | null;
      }>(
        `SELECT r.batch_date, l.gross_pay_poisha::text AS gross_pay_poisha,
                l.tds_poisha::text AS tds_poisha,
                CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_name_en ELSE e.name_en END AS name_en,
                CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_etin ELSE e.etin END AS etin
           FROM payroll_runs r
           JOIN payroll_run_lines l ON l.company_id = r.company_id AND l.run_id = r.id
           JOIN payroll_employees e ON e.company_id = l.company_id AND e.id = l.employee_id
          WHERE r.company_id = $1
            AND r.status IN ('POSTED', 'DISBURSED')
            AND r.batch_date BETWEEN $2::date AND $3::date
            AND l.tds_poisha > 0
          ORDER BY r.batch_date ASC,
            CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_employee_code ELSE e.employee_code END ASC`,
        [companyId, fromDate, toDate],
      );
      for (const pRow of payrollWhtRes.rows) {
        whtSerial += 1;
        const grossB = BigInt(pRow.gross_pay_poisha);
        const tdsB = BigInt(pRow.tds_poisha);
        const grossBdt = poishaToNumeric(grossB);
        const tdsBdt = poishaToNumeric(tdsB);
        const ratePct = grossB > 0n ? `${((Number(tdsB) * 100) / Number(grossB)).toFixed(2)}%` : '0.00%';
        ws7.addRow([
          whtSerial,
          sanitizeCellValue(pRow.name_en),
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
          formatDatabaseDate(pRow.batch_date),
          'PAYROLL_POSTED',
        ]);
        totGrossPoisha += grossB;
        totTdsPoisha += tdsB;
      }
    } else {
      // Aggregate posted salary TDS by payroll run when caller lacks VIEW_PAYROLL_PII so
      // individual employee names, e-TINs and compensation never leak via Audit Pack Tab 7.
      const payrollAggRes = await db.query<{
        batch_date: Date;
        gross_pay_poisha: string;
        tds_poisha: string;
        employee_count: number;
      }>(
        `SELECT r.batch_date,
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
          ORDER BY r.batch_date ASC`,
        [companyId, fromDate, toDate],
      );
      for (const agg of payrollAggRes.rows) {
        whtSerial += 1;
        const grossB = BigInt(agg.gross_pay_poisha);
        const tdsB = BigInt(agg.tds_poisha);
        const grossBdt = poishaToNumeric(grossB);
        const tdsBdt = poishaToNumeric(tdsB);
        const ratePct = grossB > 0n ? `${((Number(tdsB) * 100) / Number(grossB)).toFixed(2)}%` : '0.00%';
        ws7.addRow([
          whtSerial,
          `Employee Salaries & Wages (Aggregate · ${agg.employee_count} ${agg.employee_count === 1 ? 'employee' : 'employees'}, PII Redacted)`,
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
          formatDatabaseDate(agg.batch_date),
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

  const whtTotRow = ws7.addRow([
    '',
    'TOTAL SCHEDULE AMOUNTS',
    '',
    '',
    '',
    '',
    poishaToNumeric(totGrossPoisha),
    '',
    poishaToNumeric(totTdsPoisha),
    poishaToNumeric(totVdsPoisha),
    '',
    '',
    '',
    db ? 'RECONCILED' : 'TEMPLATE',
  ]);
  whtTotRow.font = BOLD_FONT;

  // ---------------------------------------------------------------------------------------------
  // TAB 8: Trial Balance
  // ---------------------------------------------------------------------------------------------
  const ws8 = wb.addWorksheet('Trial Balance');
  ws8.views = [{ state: 'frozen', xSplit: 0, ySplit: 1 }];
  ws8.columns = [
    { header: 'Account Code', key: 'code', width: 14 },
    { header: 'Account Name', key: 'name', width: 38 },
    { header: 'Type', key: 'type', width: 14 },
    { header: 'Sub-Category', key: 'subCategory', width: 24 },
    { header: 'IFRS Note', key: 'noteRef', width: 12 },
    { header: 'Opening Debit (BDT)', key: 'od', width: 18, style: { numFmt: CURRENCY_FMT } },
    { header: 'Opening Credit (BDT)', key: 'oc', width: 18, style: { numFmt: CURRENCY_FMT } },
    { header: 'Period Debit (BDT)', key: 'pd', width: 18, style: { numFmt: CURRENCY_FMT } },
    { header: 'Period Credit (BDT)', key: 'pc', width: 18, style: { numFmt: CURRENCY_FMT } },
    { header: 'Closing Debit (BDT)', key: 'cd', width: 18, style: { numFmt: CURRENCY_FMT } },
    { header: 'Closing Credit (BDT)', key: 'cc', width: 18, style: { numFmt: CURRENCY_FMT } },
  ];
  applyHeaderStyle(ws8.getRow(1), 11);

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
        resolveNoteRef(r.accountCode),
        poishaToNumeric(odPoisha),
        poishaToNumeric(ocPoisha),
        poishaToNumeric(pdPoisha),
        poishaToNumeric(pcPoisha),
        poishaToNumeric(cdPoisha),
        poishaToNumeric(ccPoisha),
      ]);
    }
  }
  const totTbRow = ws8.addRow([
    '',
    'TOTAL BALANCES',
    '',
    '',
    '',
    poishaToNumeric(todPoisha),
    poishaToNumeric(tocPoisha),
    poishaToNumeric(tpdPoisha),
    poishaToNumeric(tpcPoisha),
    poishaToNumeric(tcdPoisha),
    poishaToNumeric(tccPoisha),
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
  ws9.views = [{ state: 'frozen', xSplit: 0, ySplit: 1 }];
  ws9.columns = [
    { header: 'Journal No', key: 'journalNo', width: 18 },
    { header: 'Posting Date', key: 'date', width: 14 },
    { header: 'Source Module', key: 'module', width: 16 },
    { header: 'Document Ref', key: 'docRef', width: 18 },
    { header: 'Account Code', key: 'code', width: 14 },
    { header: 'Account Name', key: 'name', width: 32 },
    { header: 'Narration', key: 'narration', width: 38 },
    { header: 'Debit (BDT)', key: 'debit', width: 18, style: { numFmt: CURRENCY_FMT } },
    { header: 'Credit (BDT)', key: 'credit', width: 18, style: { numFmt: CURRENCY_FMT } },
    { header: 'SHA-256 Hash', key: 'hash', width: 24 },
    { header: 'Previous Hash', key: 'prevHash', width: 24 },
    { header: 'Chain Status', key: 'chainStatus', width: 14 },
  ];
  applyHeaderStyle(ws9.getRow(1), 12);

  const GL_ROW_CAP = 5000;
  if (db) {
    const glRes = await db.query<{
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
    }>(
      `SELECT j.journal_number, j.posting_date, j.source_module,
              COALESCE(j.source_doc_ref, '') AS source_doc_ref,
              a.code AS account_code, a.name_en AS account_name,
              j.narration_en, jl.debit_poisha::text AS debit_poisha,
              jl.credit_poisha::text AS credit_poisha,
              j.entry_hash, j.prev_hash AS prev_entry_hash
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
    const isTruncated = glRes.rows.length > GL_ROW_CAP;
    const glRows = isTruncated ? glRes.rows.slice(0, GL_ROW_CAP) : glRes.rows;
    if (isTruncated) {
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
    for (const row of glRows) {
      const hasHash = Boolean(row.entry_hash);
      ws9.addRow([
        sanitizeCellValue(String(row.journal_number ?? 'JRN')),
        formatDatabaseDate(row.posting_date),
        String(row.source_module ?? 'MANUAL'),
        sanitizeCellValue(String(row.source_doc_ref ?? '')),
        String(row.account_code ?? ''),
        sanitizeCellValue(String(row.account_name ?? '')),
        sanitizeCellValue(String(row.narration_en ?? '')),
        poishaToNumeric(BigInt(row.debit_poisha ?? '0')),
        poishaToNumeric(BigInt(row.credit_poisha ?? '0')),
        row.entry_hash ? row.entry_hash.slice(0, 22) : 'MISSING_HASH',
        row.prev_entry_hash ? row.prev_entry_hash.slice(0, 22) : 'GENESIS',
        hasHash && chainCheck?.valid ? 'VERIFIED' : 'UNVERIFIED',
      ]);
    }
    if (isTruncated) {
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

  // Write out raw buffer
  const uint8 = await wb.xlsx.writeBuffer();
  return Buffer.from(uint8);
}
