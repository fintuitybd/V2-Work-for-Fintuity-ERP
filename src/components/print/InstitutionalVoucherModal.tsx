import { useEffect, useState } from 'react';
import { ArrowLeft, Languages, Printer, ShieldCheck } from 'lucide-react';
import { localized } from '../../core/i18n';
import { Dialog } from '../ui/Dialog';
import {
  formatPoishaBdt,
  poishaToWords,
  QrStampSvg,
  toBigIntSafe,
  type WorkstationLocale,
} from '../ui/WorkstationVisuals';

export type InstitutionalVoucherKind =
  | 'JOURNAL_VOUCHER'
  | 'MUSHAK_6_3'
  | 'MUSHAK_6_7'
  | 'MUSHAK_6_8'
  | 'MONEY_RECEIPT'
  | 'PURCHASE_BILL'
  | 'IMPORT_BOE'
  | 'PAYMENT_VOUCHER'
  | 'BRS_STATEMENT'
  | 'PAYSLIP'
  | 'WPPF_SCHEDULE';

export interface InstitutionalVoucherLine {
  lineNo?: number;
  code?: string | null;
  hsCode?: string | null;
  description: string;
  unit?: string | null;
  quantity?: string | number | null;
  unitPricePoisha?: bigint | string | number | null;
  basePoisha?: bigint | string | number | null;
  sdRateBps?: number | null;
  sdPoisha?: bigint | string | number | null;
  vatRateBps?: number | null;
  vatPoisha?: bigint | string | number | null;
  withholdingPoisha?: bigint | string | number | null;
  totalPoisha?: bigint | string | number | null;
}

export interface InstitutionalVoucherGlLine {
  accountCode: string;
  accountName: string;
  memo?: string | null;
  debitPoisha: bigint | string | number;
  creditPoisha: bigint | string | number;
}

export interface InstitutionalVoucherMetaItem {
  labelEn: string;
  labelBn?: string;
  value: string | null | undefined;
}

export interface InstitutionalVoucherData {
  kind: InstitutionalVoucherKind;
  titleEn?: string;
  titleBn?: string;
  companyName?: string;
  companyBin?: string | null;
  companyTin?: string | null;
  companyAddress?: string | null;
  voucherNo?: string | null;
  statutorySerial?: string | null;
  date?: string | null;
  status?: string | null;
  counterpartyName?: string | null;
  counterpartyBin?: string | null;
  counterpartyTin?: string | null;
  counterpartyAddress?: string | null;
  destination?: string | null;
  vehicleNo?: string | null;
  paymentMethod?: string | null;
  bankReference?: string | null;
  narration?: string | null;
  metadata?: InstitutionalVoucherMetaItem[];
  lines?: InstitutionalVoucherLine[];
  glLines?: InstitutionalVoucherGlLine[];
  totals?: {
    subtotalPoisha?: bigint | string | number;
    sdPoisha?: bigint | string | number;
    vatPoisha?: bigint | string | number;
    withholdingPoisha?: bigint | string | number;
    netPayablePoisha?: bigint | string | number;
    totalPoisha?: bigint | string | number;
  };
  totalPoisha?: bigint | string | number;
  preparedBy?: string | null;
  checkedBy?: string | null;
  approvedBy?: string | null;
  auditHash?: string | null;
}

export interface InstitutionalVoucherModalProps extends Partial<InstitutionalVoucherData> {
  open: boolean;
  onClose: () => void;
  voucher?: InstitutionalVoucherData | null;
  locale?: WorkstationLocale;
}

const VOUCHER_PRINT_CSS = `
@media print {
  @page { size: A4 portrait; margin: 10mm 10mm 12mm; }
  html, body { background: white !important; }
  #root { display: none !important; }
  .ql-voucher-dialog {
    position: static !important;
    max-height: none !important;
    max-width: none !important;
    width: auto !important;
    border: 0 !important;
    padding: 0 !important;
    box-shadow: none !important;
    background: white !important;
  }
  .ql-voucher-dialog > div:first-child { display: none !important; }
  .ql-voucher-dialog > div:nth-child(2) {
    margin-top: 0 !important;
    overflow: visible !important;
  }
  .ql-voucher-print-chrome { display: none !important; }
  .ql-voucher-print-scroll {
    overflow: visible !important;
    padding: 0 !important;
    margin: 0 !important;
    border: 0 !important;
    background: white !important;
  }
  .ql-mushak-paper {
    width: auto !important;
    min-height: 0 !important;
    margin: 0 !important;
    padding: 0 !important;
    border: 0 !important;
    box-shadow: none !important;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
}
`;

function getKindConfig(kind: InstitutionalVoucherKind): {
  isMushak: boolean;
  formBadge?: string;
  formBadgeBn?: string;
  titleEn: string;
  titleBn: string;
  lawSubtitleEn: string;
  lawSubtitleBn: string;
} {
  switch (kind) {
    case 'MUSHAK_6_3':
      return {
        isMushak: true,
        formBadge: 'Mushak-6.3',
        formBadgeBn: 'মূসক-৬.৩',
        titleEn: 'Tax Challan (কর চালানপত্র)',
        titleBn: 'কর চালানপত্র (Mushak-6.3)',
        lawSubtitleEn: '[See clauses (c) and (f) of sub-rule (1) of Rule 40 of VAT & SD Rules, 2016]',
        lawSubtitleBn: '[বিধি ৪০ এর উপ-বিধি (১) এর দফা (গ) ও দফা (চ) দ্রষ্টব্য]',
      };
    case 'MUSHAK_6_7':
      return {
        isMushak: true,
        formBadge: 'Mushak-6.7',
        formBadgeBn: 'মূসক-৬.৭',
        titleEn: 'Credit Note (ক্রেডিট নোট)',
        titleBn: 'ক্রেডিট নোট (Mushak-6.7)',
        lawSubtitleEn: '[See sub-rule (1) of Rule 40 of the Value Added Tax and Supplementary Duty Rules, 2016]',
        lawSubtitleBn: '[মূল্য সংযোজন কর ও সম্পূরক শুল্ক বিধিমালা, ২০১৬ এর বিধি ৪০(১) দ্রষ্টব্য]',
      };
    case 'MUSHAK_6_8':
      return {
        isMushak: true,
        formBadge: 'Mushak-6.8',
        formBadgeBn: 'মূসক-৬.৮',
        titleEn: 'Debit Note (ডেবিট নোট)',
        titleBn: 'ডেবিট নোট (Mushak-6.8)',
        lawSubtitleEn: '[See sub-rule (1) of Rule 40 of the Value Added Tax and Supplementary Duty Rules, 2016]',
        lawSubtitleBn: '[মূল্য সংযোজন কর ও সম্পূরক শুল্ক বিধিমালা, ২০১৬ এর বিধি ৪০(১) দ্রষ্টব্য]',
      };
    case 'JOURNAL_VOUCHER':
      return {
        isMushak: false,
        formBadge: 'GL-JV',
        formBadgeBn: 'জার্নাল ভাউচার',
        titleEn: 'Institutional Journal Voucher',
        titleBn: 'প্রাতিষ্ঠানিক জার্নাল ভাউচার',
        lawSubtitleEn: 'Double-Entry General Ledger Posting Evidence · BFRS / IFRS',
        lawSubtitleBn: 'ডাবল-এন্ট্রি জেনারেল লেজার পোস্টিং প্রমাণ · বিএফআরএস / আইএফআরএস',
      };
    case 'MONEY_RECEIPT':
      return {
        isMushak: false,
        formBadge: 'MR-AR',
        formBadgeBn: 'মানি রিসিট',
        titleEn: 'Official Money Receipt & AR Allocation Voucher',
        titleBn: 'দাপ্তরিক মানি রিসিট ও প্রাপ্য সমন্বয় ভাউচার',
        lawSubtitleEn: 'Customer Treasury Receipt & Section 86-93 AIT Withholding Record',
        lawSubtitleBn: 'গ্রাহক অর্থ প্রাপ্তি ও ধারা ৮৬-৯৩ উৎস কর সনদ রেকর্ড',
      };
    case 'PURCHASE_BILL':
      return {
        isMushak: false,
        formBadge: 'AP-BILL',
        formBadgeBn: 'ক্রয় ভাউচার',
        titleEn: 'Supplier Purchase Bill & VDS/TDS Assessment Voucher',
        titleBn: 'সরবরাহকারী ক্রয় বিল ও ভিডিএস/টিডিএস নির্ধারণ ভাউচার',
        lawSubtitleEn: 'Accounts Payable Subledger & Mushak-6.1 Input Tax Credit Evidence',
        lawSubtitleBn: 'প্রদেয় হিসাব সাবলেজার ও মূসক-৬.১ উপকরণ কর রেয়াত প্রমাণ',
      };
    case 'IMPORT_BOE':
      return {
        isMushak: false,
        formBadge: 'CUSTOMS-BOE',
        formBadgeBn: 'বিল অব এন্ট্রি',
        titleEn: 'Customs Bill of Entry (BoE) Landed Cost & Advance Tax Sheet',
        titleBn: 'কাস্টমস বিল অব এন্ট্রি (BoE) ল্যান্ডেড কস্ট ও আগাম কর বিবরণী',
        lawSubtitleEn: 'CD · RD · SD · Import VAT · Advance Tax (AT) · AIT u/s 120 Assessment',
        lawSubtitleBn: 'কাস্টমস শুল্ক · রেগুলেটরি শুল্ক · সম্পূরক শুল্ক · আমদানি ভ্যাট ও আগাম কর হিসাব',
      };
    case 'PAYMENT_VOUCHER':
      return {
        isMushak: false,
        formBadge: 'AP-PAY',
        formBadgeBn: 'পেমেন্ট ভাউচার',
        titleEn: 'Supplier Payment & Withholding Deduction Voucher',
        titleBn: 'সরবরাহকারী পরিশোধ ও উৎস কর কর্তন ভাউচার',
        lawSubtitleEn: 'Disbursement Treasury Advice & ITA 2023 / VDS Deduction Statement',
        lawSubtitleBn: 'ট্রেজারি পরিশোধ বিজ্ঞপ্তি ও আয়কর আইন ২০২৩ / ভিডিএস কর্তন বিবরণী',
      };
    case 'BRS_STATEMENT':
      return {
        isMushak: false,
        formBadge: 'BANK-BRS',
        formBadgeBn: 'ব্যাংক সমন্বয়',
        titleEn: 'Bank Reconciliation Statement (BRS)',
        titleBn: 'ব্যাংক সমন্বয় বিবরণী (BRS)',
        lawSubtitleEn: 'Book Balance vs. Bank Statement Reconciliation & Unpresented Items Proof',
        lawSubtitleBn: 'বুক ব্যালেন্স বনাম ব্যাংক বিবরণী সমন্বয় ও বকেয়া চেক প্রমাণ',
      };
    case 'PAYSLIP':
      return {
        isMushak: false,
        formBadge: 'PAYSLIP',
        formBadgeBn: 'বেতন স্লিপ',
        titleEn: 'Employee Statutory Payslip & Section 108 TDS Advice',
        titleBn: 'কর্মচারী বেতন স্লিপ ও ধারা ১০৮ আয়কর কর্তন বিবরণী',
        lawSubtitleEn: 'Bangladesh Labour Act 2006 & Income Tax Act 2023 Payroll Statement',
        lawSubtitleBn: 'বাংলাদেশ শ্রম আইন ২০০৬ ও আয়কর আইন ২০২৩ বেতন বিবরণী',
      };
    case 'WPPF_SCHEDULE':
      return {
        isMushak: false,
        formBadge: 'BLA-234',
        formBadgeBn: 'ডব্লিউপিপিএফ তহবিল',
        titleEn: 'Workers Profit Participation Fund (WPPF) Statutory Distribution Schedule',
        titleBn: 'শ্রমিক মুনাফা অংশগ্রহণ তহবিল (WPPF) সংবিধিবদ্ধ বণ্টন তফসিল',
        lawSubtitleEn: 'Section 234 of Bangladesh Labour Act 2006 (80 : 10 : 10 Split)',
        lawSubtitleBn: 'বাংলাদেশ শ্রম আইন ২০০৬ এর ধারা ২৩৪ (৮০ : ১০ : ১০ অনুপাত)',
      };
  }
}

export function InstitutionalVoucherModal(props: InstitutionalVoucherModalProps) {
  const { open, onClose, voucher, locale: initialLocale = 'en-BD' } = props;
  const [printLocale, setPrintLocale] = useState<WorkstationLocale>(initialLocale);

  useEffect(() => {
    setPrintLocale(initialLocale);
  }, [initialLocale]);

  if (!open) return null;

  const data: InstitutionalVoucherData = {
    kind: voucher?.kind ?? props.kind ?? 'JOURNAL_VOUCHER',
    titleEn: voucher?.titleEn ?? props.titleEn,
    titleBn: voucher?.titleBn ?? props.titleBn,
    companyName: voucher?.companyName ?? props.companyName ?? 'Bangladesh Statutory Entity',
    companyBin: voucher?.companyBin ?? props.companyBin,
    companyTin: voucher?.companyTin ?? props.companyTin,
    companyAddress: voucher?.companyAddress ?? props.companyAddress,
    voucherNo: voucher?.voucherNo ?? props.voucherNo,
    statutorySerial: voucher?.statutorySerial ?? props.statutorySerial,
    date: voucher?.date ?? props.date,
    status: voucher?.status ?? props.status,
    counterpartyName: voucher?.counterpartyName ?? props.counterpartyName,
    counterpartyBin: voucher?.counterpartyBin ?? props.counterpartyBin,
    counterpartyTin: voucher?.counterpartyTin ?? props.counterpartyTin,
    counterpartyAddress: voucher?.counterpartyAddress ?? props.counterpartyAddress,
    destination: voucher?.destination ?? props.destination,
    vehicleNo: voucher?.vehicleNo ?? props.vehicleNo,
    paymentMethod: voucher?.paymentMethod ?? props.paymentMethod,
    bankReference: voucher?.bankReference ?? props.bankReference,
    narration: voucher?.narration ?? props.narration,
    metadata: voucher?.metadata ?? props.metadata ?? [],
    lines: voucher?.lines ?? props.lines ?? [],
    glLines: voucher?.glLines ?? props.glLines ?? [],
    totals: voucher?.totals ?? props.totals,
    totalPoisha: voucher?.totalPoisha ?? props.totalPoisha,
    preparedBy: voucher?.preparedBy ?? props.preparedBy,
    checkedBy: voucher?.checkedBy ?? props.checkedBy,
    approvedBy: voucher?.approvedBy ?? props.approvedBy,
    auditHash: voucher?.auditHash ?? props.auditHash,
  };

  const L = (en: string, bn: string) => localized(printLocale, en, bn);
  const cfg = getKindConfig(data.kind);

  const lines = data.lines ?? [];
  const glLines = data.glLines ?? [];

  const computedBase = lines.reduce(
    (sum, l) => sum + toBigIntSafe(l.basePoisha ?? l.totalPoisha ?? 0n),
    0n,
  );
  const computedSd = lines.reduce((sum, l) => sum + toBigIntSafe(l.sdPoisha ?? 0n), 0n);
  const computedVat = lines.reduce((sum, l) => sum + toBigIntSafe(l.vatPoisha ?? 0n), 0n);
  const computedWht = lines.reduce((sum, l) => sum + toBigIntSafe(l.withholdingPoisha ?? 0n), 0n);
  const computedLineTotal = lines.reduce(
    (sum, l) =>
      sum +
      toBigIntSafe(
        l.totalPoisha ??
          toBigIntSafe(l.basePoisha ?? 0n) +
            toBigIntSafe(l.sdPoisha ?? 0n) +
            toBigIntSafe(l.vatPoisha ?? 0n),
      ),
    0n,
  );
  const computedGlDebit = glLines.reduce((sum, g) => sum + toBigIntSafe(g.debitPoisha), 0n);
  const computedGlCredit = glLines.reduce((sum, g) => sum + toBigIntSafe(g.creditPoisha), 0n);

  const subtotalPoisha = toBigIntSafe(data.totals?.subtotalPoisha ?? computedBase);
  const sdPoisha = toBigIntSafe(data.totals?.sdPoisha ?? computedSd);
  const vatPoisha = toBigIntSafe(data.totals?.vatPoisha ?? computedVat);
  const withholdingPoisha = toBigIntSafe(data.totals?.withholdingPoisha ?? computedWht);
  const primaryTotalPoisha = toBigIntSafe(
    data.totalPoisha ??
      data.totals?.totalPoisha ??
      data.totals?.netPayablePoisha ??
      (computedLineTotal > 0n ? computedLineTotal : computedGlDebit),
  );

  const qrPayload = [
    data.kind,
    data.companyBin ?? data.companyName,
    data.statutorySerial ?? data.voucherNo ?? 'DRAFT',
    data.date ?? '',
    String(primaryTotalPoisha),
    data.auditHash ?? '',
  ].join('|');

  const modalTitle = L(data.titleEn ?? cfg.titleEn, data.titleBn ?? cfg.titleBn);
  const modalDescription = L(
    'A4 Institutional Voucher · Exact Poisha precision · NBR & BFRS compliant layout',
    'এ৪ প্রাতিষ্ঠানিক ভাউচার · নিখুঁত পয়সা নির্ভুলতা · এনবিআর ও বিএফআরএস বিন্যাস',
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="full"
      title={modalTitle}
      description={modalDescription}
      closeLabel={L('Close dialog', 'ডায়ালগ বন্ধ করুন')}
      className="ql-voucher-dialog"
    >
      <div className="flex flex-col gap-3" data-testid="institutional-voucher-modal">
        <style>{VOUCHER_PRINT_CSS}</style>

        {/* Top Interactive Bar (Hidden in Print) */}
        <div className="ql-voucher-print-chrome flex flex-wrap items-center justify-between gap-3 rounded-ql border border-ql-border bg-ql-surface px-4 py-2.5 text-ql-ink">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="ql-btn ql-btn-secondary ql-btn-sm"
              aria-label={L('Close print preview', 'প্রিন্ট প্রিভিউ বন্ধ করুন')}
            >
              <ArrowLeft size={15} />
              {L('Back', 'ফিরে যান')}
            </button>
            {cfg.formBadge ? (
              <span className="ql-badge ql-badge-brand">
                {L(cfg.formBadge, cfg.formBadgeBn ?? cfg.formBadge)}
              </span>
            ) : null}
            {data.statutorySerial ?? data.voucherNo ? (
              <span className="ql-num text-[12.5px] font-semibold text-ql-ink-muted">
                {data.statutorySerial ?? data.voucherNo}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPrintLocale((cur) => (cur === 'bn-BD' ? 'en-BD' : 'bn-BD'))}
              className="ql-btn ql-btn-secondary ql-btn-sm"
              data-testid="voucher-locale-toggle"
            >
              <Languages size={14} />
              {printLocale === 'bn-BD' ? 'English (EN)' : 'বাংলা (BN)'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="ql-btn ql-btn-primary ql-btn-sm"
              data-testid="voucher-print-trigger"
            >
              <Printer size={14} />
              {L('Print this page or save it as a PDF', 'এই পৃষ্ঠা প্রিন্ট করুন বা পিডিএফ হিসেবে সংরক্ষণ করুন')}
            </button>
          </div>
        </div>

        {/* Scrollable A4 Sheet Container */}
        <div className="ql-voucher-print-scroll rounded-ql border border-ql-border bg-ql-paper p-4 sm:p-6">
          <div className="ql-mushak-paper mx-auto min-h-[297mm] w-full max-w-[210mm] p-8 text-[9.5pt] leading-snug text-black">
            {/* Header Banner */}
            <header className="border-b-2 border-black pb-3">
              {cfg.isMushak ? (
                <div className="flex items-start justify-between gap-4">
                  <div className="w-24 text-[8pt] font-semibold text-black/70">
                    {L('NBR Statutory Form', 'জাতীয় রাজস্ব বোর্ড ফরম')}
                  </div>
                  <div className="flex-1 text-center">
                    <p className="text-[10pt] font-bold uppercase tracking-[0.06em]">
                      {L(
                        'Government of the People’s Republic of Bangladesh',
                        'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
                      )}
                    </p>
                    <p className="text-[9.5pt] font-semibold">
                      {L('National Board of Revenue, Dhaka', 'জাতীয় রাজস্ব বোর্ড, ঢাকা')}
                    </p>
                    <h1 className="mt-1 text-[13.5pt] font-extrabold">
                      {modalTitle}
                    </h1>
                    <p className="mt-0.5 text-[8pt] text-black/75">
                      {L(cfg.lawSubtitleEn, cfg.lawSubtitleBn)}
                    </p>
                  </div>
                  <div className="w-28 text-right">
                    <span className="inline-block border-2 border-black px-2 py-1 font-mono text-[9.5pt] font-extrabold">
                      {L(cfg.formBadge ?? 'Mushak', cfg.formBadgeBn ?? 'মূসক')}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-[8.5pt] font-bold uppercase tracking-[0.14em] text-black/80">
                      {L(cfg.lawSubtitleEn, cfg.lawSubtitleBn)}
                    </p>
                    <h1 className="mt-0.5 text-[15pt] font-extrabold text-black">
                      {data.companyName}
                    </h1>
                    {data.companyAddress ? (
                      <p className="text-[8.5pt] text-black/80">{data.companyAddress}</p>
                    ) : null}
                    <p className="mt-0.5 font-mono text-[8.5pt] text-black/80">
                      {data.companyBin ? `BIN: ${data.companyBin}` : ''}
                      {data.companyBin && data.companyTin ? ' · ' : ''}
                      {data.companyTin ? `e-TIN: ${data.companyTin}` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="inline-block rounded border-2 border-black bg-black/5 px-2.5 py-1 font-mono text-[9.5pt] font-extrabold">
                      {L(cfg.formBadge ?? data.kind, cfg.formBadgeBn ?? data.kind)}
                    </span>
                    <p className="mt-1 text-[11pt] font-bold">
                      {modalTitle}
                    </p>
                  </div>
                </div>
              )}

            {cfg.isMushak ? (
              <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-black/40 pt-2 text-[8.5pt]">
                <div>
                  <p>
                    <strong>{L('Registered Person:', 'নিবন্ধিত ব্যক্তির নাম:')}</strong>{' '}
                    {data.companyName}
                  </p>
                  <p>
                    <strong>{L('Registered BIN:', 'নিবন্ধিত ব্যক্তির বিআইএন:')}</strong>{' '}
                    <span className="font-mono">{data.companyBin ?? L('N/A', 'প্রযোজ্য নয়')}</span>
                  </p>
                  {data.companyAddress ? (
                    <p>
                      <strong>{L('Issuing Address:', 'চালানপত্র ইস্যুর ঠিকানা:')}</strong>{' '}
                      {data.companyAddress}
                    </p>
                  ) : null}
                </div>
                <div className="text-right">
                  <p>
                    <strong>{L('Challan / Serial No:', 'চালানপত্রের ক্রমিক সংখ্যা:')}</strong>{' '}
                    <span className="font-mono font-bold">
                      {data.statutorySerial ?? data.voucherNo ?? 'DRAFT'}
                    </span>
                  </p>
                  <p>
                    <strong>{L('Issue Date:', 'ইস্যুর তারিখ:')}</strong>{' '}
                    <span className="font-mono">{data.date ?? '—'}</span>
                  </p>
                  {data.status ? (
                    <p>
                      <strong>{L('Status:', 'অবস্থা:')}</strong>{' '}
                      <span className="font-mono uppercase">{data.status}</span>
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}
          </header>

          {/* Counterparty & Document Metadata Block */}
          <section className="mt-3 grid grid-cols-2 gap-3 border border-black p-2.5 text-[8.5pt]">
            <div className="space-y-0.5">
              {data.counterpartyName ? (
                <p>
                  <strong>{L('Counterparty / Party:', 'ক্রেতা / সরবরাহকারী / পক্ষ:')}</strong>{' '}
                  {data.counterpartyName}
                </p>
              ) : null}
              {data.counterpartyBin ? (
                <p>
                  <strong>{L('Party BIN:', 'পক্ষের বিআইএন:')}</strong>{' '}
                  <span className="font-mono">{data.counterpartyBin}</span>
                </p>
              ) : null}
              {data.counterpartyTin ? (
                <p>
                  <strong>{L('Party e-TIN:', 'পক্ষের ই-টিআইএন:')}</strong>{' '}
                  <span className="font-mono">{data.counterpartyTin}</span>
                </p>
              ) : null}
              {data.counterpartyAddress ? (
                <p>
                  <strong>{L('Address:', 'ঠিকানা:')}</strong> {data.counterpartyAddress}
                </p>
              ) : null}
              {data.destination ? (
                <p>
                  <strong>{L('Destination:', 'সরবরাহের গন্তব্যস্থল:')}</strong> {data.destination}
                </p>
              ) : null}
            </div>

            <div className="space-y-0.5 text-right">
              <p>
                <strong>{L('Voucher / Document No:', 'ভাউচার / ডকুমেন্ট নম্বর:')}</strong>{' '}
                <span className="font-mono font-bold">
                  {data.voucherNo ?? data.statutorySerial ?? 'DRAFT'}
                </span>
              </p>
              {data.statutorySerial && data.statutorySerial !== data.voucherNo ? (
                <p>
                  <strong>{L('Statutory Serial:', 'সংবিধিবদ্ধ ক্রমিক:')}</strong>{' '}
                  <span className="font-mono font-bold">{data.statutorySerial}</span>
                </p>
              ) : null}
              <p>
                <strong>{L('Date:', 'তারিখ:')}</strong>{' '}
                <span className="font-mono">{data.date ?? '—'}</span>
              </p>
              {data.vehicleNo ? (
                <p>
                  <strong>{L('Vehicle Type & No:', 'যানবাহনের প্রকৃতি ও নম্বর:')}</strong>{' '}
                  <span className="font-mono">{data.vehicleNo}</span>
                </p>
              ) : null}
              {data.paymentMethod ? (
                <p>
                  <strong>{L('Settlement Mode:', 'পরিশোধের মাধ্যম:')}</strong> {data.paymentMethod}
                </p>
              ) : null}
              {data.bankReference ? (
                <p>
                  <strong>{L('Cheque / Ref / Challan:', 'চেক / রেফারেন্স / চালান:')}</strong>{' '}
                  <span className="font-mono">{data.bankReference}</span>
                </p>
              ) : null}
              {data.status ? (
                <p>
                  <strong>{L('Workflow Status:', 'অনুমোদন অবস্থা:')}</strong>{' '}
                  <span className="font-mono font-bold uppercase">{data.status}</span>
                </p>
              ) : null}
            </div>

            {data.metadata && data.metadata.length > 0 ? (
              <div className="col-span-2 grid grid-cols-3 gap-2 border-t border-black/30 pt-1.5">
                {data.metadata.map((item, idx) => (
                  <div key={`${item.labelEn}-${idx}`}>
                    <span className="font-semibold">
                      {L(item.labelEn, item.labelBn ?? item.labelEn)}:
                    </span>{' '}
                    <span className="font-mono">{item.value ?? '—'}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </section>

          {data.narration ? (
            <div className="mt-2.5 border border-black/50 bg-black/[0.02] px-2.5 py-1.5 text-[8.5pt]">
              <strong>{L('Particulars / Narration:', 'বিবরণ / ন্যারেশন:')}</strong>{' '}
              {data.narration}
            </div>
          ) : null}

          {/* Commercial / Statutory Line Items Table */}
          {lines.length > 0 ? (
            <section className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse text-[8.5pt]">
                <caption className="sr-only">{L('Voucher line items', 'ভাউচার লাইন আইটেম')}</caption>
                <thead>
                  <tr className="bg-black/[0.04]">
                    <th scope="col" className="border border-black px-1.5 py-1 text-center">
                      {L('SL', 'ক্রমিক')}
                    </th>
                    <th scope="col" className="border border-black px-1.5 py-1 text-left">
                      {L('Description / Particulars', 'পণ্য বা সেবার বর্ণনা')}
                    </th>
                    <th scope="col" className="border border-black px-1.5 py-1 text-center">
                      {L('Unit', 'একক')}
                    </th>
                    <th scope="col" className="border border-black px-1.5 py-1 text-right">
                      {L('Qty', 'পরিমাণ')}
                    </th>
                    <th scope="col" className="border border-black px-1.5 py-1 text-right">
                      {L('Unit Price', 'একক মূল্য')}
                    </th>
                    <th scope="col" className="border border-black px-1.5 py-1 text-right">
                      {L('Assessable Value', 'মোট মূল্য')}
                    </th>
                    {sdPoisha > 0n || cfg.isMushak ? (
                      <th scope="col" className="border border-black px-1.5 py-1 text-right">
                        {L('SD', 'সম্পূরক শুল্ক')}
                      </th>
                    ) : null}
                    <th scope="col" className="border border-black px-1.5 py-1 text-right">
                      {L('VAT', 'মূসক / ভ্যাট')}
                    </th>
                    <th scope="col" className="border border-black px-1.5 py-1 text-right">
                      {L('Total (BDT)', 'সর্বমোট মূল্য')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, index) => {
                    const base = toBigIntSafe(line.basePoisha ?? line.totalPoisha ?? 0n);
                    const sd = toBigIntSafe(line.sdPoisha ?? 0n);
                    const vat = toBigIntSafe(line.vatPoisha ?? 0n);
                    const lineTotal = toBigIntSafe(line.totalPoisha ?? base + sd + vat);
                    return (
                      <tr key={`${line.lineNo ?? index}-${line.description}`}>
                        <td className="border border-black px-1.5 py-1 text-center font-mono">
                          {line.lineNo ?? index + 1}
                        </td>
                        <td className="border border-black px-1.5 py-1">
                          <span className="font-semibold">{line.description}</span>
                          {line.code || line.hsCode ? (
                            <span className="ml-1.5 font-mono text-[7.5pt] text-black/70">
                              [{[line.code, line.hsCode ? `HS:${line.hsCode}` : null].filter(Boolean).join(' · ')}]
                            </span>
                          ) : null}
                        </td>
                        <td className="border border-black px-1.5 py-1 text-center">
                          {line.unit ?? '—'}
                        </td>
                        <td className="border border-black px-1.5 py-1 text-right ql-num">
                          {line.quantity ?? '1'}
                        </td>
                        <td className="border border-black px-1.5 py-1 text-right ql-num">
                          {line.unitPricePoisha !== undefined && line.unitPricePoisha !== null
                            ? formatPoishaBdt(line.unitPricePoisha, printLocale)
                            : '—'}
                        </td>
                        <td className="border border-black px-1.5 py-1 text-right ql-num">
                          {formatPoishaBdt(base, printLocale)}
                        </td>
                        {sdPoisha > 0n || cfg.isMushak ? (
                          <td className="border border-black px-1.5 py-1 text-right ql-num">
                            {formatPoishaBdt(sd, printLocale)}
                          </td>
                        ) : null}
                        <td className="border border-black px-1.5 py-1 text-right ql-num">
                          {formatPoishaBdt(vat, printLocale)}
                        </td>
                        <td className="border border-black px-1.5 py-1 text-right ql-num font-bold">
                          {formatPoishaBdt(lineTotal, printLocale)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-black/[0.03] font-bold">
                    <td colSpan={5} className="border border-black px-1.5 py-1 text-right">
                      {L('Total', 'সর্বমোট')}
                    </td>
                    <td className="border border-black px-1.5 py-1 text-right ql-num">
                      {formatPoishaBdt(subtotalPoisha, printLocale)}
                    </td>
                    {sdPoisha > 0n || cfg.isMushak ? (
                      <td className="border border-black px-1.5 py-1 text-right ql-num">
                        {formatPoishaBdt(sdPoisha, printLocale)}
                      </td>
                    ) : null}
                    <td className="border border-black px-1.5 py-1 text-right ql-num">
                      {formatPoishaBdt(vatPoisha, printLocale)}
                    </td>
                    <td className="border border-black px-1.5 py-1 text-right ql-num">
                      {formatPoishaBdt(primaryTotalPoisha, printLocale)}
                    </td>
                  </tr>
                  {withholdingPoisha > 0n ? (
                    <tr className="font-semibold">
                      <td
                        colSpan={sdPoisha > 0n || cfg.isMushak ? 8 : 7}
                        className="border border-black px-1.5 py-1 text-right"
                      >
                        {L('Less: Withholding Tax (VDS / TDS at Source)', 'বাদ: উৎসে কর কর্তন (VDS / TDS)')}
                      </td>
                      <td className="border border-black px-1.5 py-1 text-right ql-num">
                        -{formatPoishaBdt(withholdingPoisha, printLocale)}
                      </td>
                    </tr>
                  ) : null}
                </tfoot>
              </table>
            </section>
          ) : null}

          {/* Double-Entry General Ledger Distribution Table */}
          {glLines.length > 0 ? (
            <section className="mt-3.5 overflow-x-auto">
              <h2 className="mb-1 text-[9pt] font-bold uppercase tracking-[0.08em]">
                {L('General Ledger Double-Entry Distribution', 'জেনারেল লেজার ডাবল-এন্ট্রি বিভাজন')}
              </h2>
              <table className="w-full border-collapse text-[8.5pt]">
                <caption className="sr-only">{L('General ledger double-entry distribution', 'জেনারেল লেজার ডাবল-এন্ট্রি বিভাজন')}</caption>
                <thead>
                  <tr className="bg-black/[0.04]">
                    <th scope="col" className="border border-black px-1.5 py-1 text-left">
                      {L('Account Code', 'হিসাব কোড')}
                    </th>
                    <th scope="col" className="border border-black px-1.5 py-1 text-left">
                      {L('Account Title', 'হিসাবের নাম')}
                    </th>
                    <th scope="col" className="border border-black px-1.5 py-1 text-left">
                      {L('Line Memo', 'লাইন নোট')}
                    </th>
                    <th scope="col" className="border border-black px-1.5 py-1 text-right">
                      {L('Debit (BDT)', 'ডেবিট (টাকা)')}
                    </th>
                    <th scope="col" className="border border-black px-1.5 py-1 text-right">
                      {L('Credit (BDT)', 'ক্রেডিট (টাকা)')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {glLines.map((gl, idx) => (
                    <tr key={`${gl.accountCode}-${idx}`}>
                      <td className="border border-black px-1.5 py-1 font-mono font-bold">
                        {gl.accountCode}
                      </td>
                      <td className="border border-black px-1.5 py-1">{gl.accountName}</td>
                      <td className="border border-black px-1.5 py-1 text-black/75">
                        {gl.memo ?? '—'}
                      </td>
                      <td className="border border-black px-1.5 py-1 text-right ql-num">
                        {toBigIntSafe(gl.debitPoisha) > 0n
                          ? formatPoishaBdt(gl.debitPoisha, printLocale)
                          : '—'}
                      </td>
                      <td className="border border-black px-1.5 py-1 text-right ql-num">
                        {toBigIntSafe(gl.creditPoisha) > 0n
                          ? formatPoishaBdt(gl.creditPoisha, printLocale)
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-black/[0.03] font-bold">
                    <td colSpan={3} className="border border-black px-1.5 py-1 text-right">
                      {L('Total Double-Entry Proof', 'মোট ডাবল-এন্ট্রি প্রমাণ')}
                    </td>
                    <td className="border border-black px-1.5 py-1 text-right ql-num">
                      {formatPoishaBdt(computedGlDebit, printLocale)}
                    </td>
                    <td className="border border-black px-1.5 py-1 text-right ql-num">
                      {formatPoishaBdt(computedGlCredit, printLocale)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </section>
          ) : null}

          {/* Amount in Words (Taka) */}
          <section className="mt-3 border border-black bg-black/[0.02] px-2.5 py-2 text-[9pt]">
            <span className="font-bold">
              {L('Amount in Words:', 'কথায় (টাকায়):')}
            </span>{' '}
            <span className="font-semibold" data-testid="voucher-amount-in-words">
              {poishaToWords(primaryTotalPoisha, printLocale)}
            </span>
          </section>

          {/* QR Verification + Institutional Signature Blocks */}
          <footer className="mt-6 pt-3">
            <div className="flex items-end justify-between gap-4">
              <div className="flex items-center gap-3">
                <QrStampSvg
                  value={qrPayload}
                  size={68}
                  label={data.statutorySerial ?? data.voucherNo ?? 'VERIFY'}
                />
                <div className="space-y-0.5 text-[7.5pt] text-black/75">
                  <p className="flex items-center gap-1 font-bold text-black">
                    <ShieldCheck size={11} />
                    {L('Cryptographic Voucher Verification', 'ক্রিপ্টোগ্রাফিক ভাউচার যাচাইকরণ')}
                  </p>
                  <p>
                    {L(
                      'Generated from server-backed immutable ledger entries.',
                      'সার্ভার-ভিত্তিক অপরিবর্তনীয় লেজার এন্ট্রি থেকে প্রস্তুতকৃত।',
                    )}
                  </p>
                  {data.auditHash ? (
                    <p className="font-mono">SHA-256: #{data.auditHash.slice(0, 16)}</p>
                  ) : null}
                </div>
              </div>

              <div className="grid flex-1 grid-cols-4 gap-3 text-center text-[8pt]">
                <div className="border-t border-black pt-1">
                  <p className="font-bold">{L('Prepared By', 'প্রস্তুতকারী')}</p>
                  <p className="truncate text-[7.5pt] text-black/70">
                    {data.preparedBy ?? L('Accounts Officer', 'হিসাব কর্মকর্তা')}
                  </p>
                </div>
                <div className="border-t border-black pt-1">
                  <p className="font-bold">{L('Checked By', 'যাচাইকারী')}</p>
                  <p className="truncate text-[7.5pt] text-black/70">
                    {data.checkedBy ?? L('Internal Audit', 'অভ্যন্তরীণ নিরীক্ষা')}
                  </p>
                </div>
                <div className="border-t border-black pt-1">
                  <p className="font-bold">{L('VAT / Tax Officer', 'মূসক / কর কর্মকর্তা')}</p>
                  <p className="truncate text-[7.5pt] text-black/70">
                    {L('Authorized Signatory', 'ক্ষমতাপ্রাপ্ত স্বাক্ষরকারী')}
                  </p>
                </div>
                <div className="border-t border-black pt-1">
                  <p className="font-bold">{L('Approved By', 'অনুমোদনকারী')}</p>
                  <p className="truncate text-[7.5pt] text-black/70">
                    {data.approvedBy ?? L('Head of Finance', 'অর্থ প্রধান')}
                  </p>
                </div>
              </div>
            </div>
          </footer>
        </div>
      </div>
    </div>
    </Dialog>
  );
}

export default InstitutionalVoucherModal;
