import { useCallback, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRightLeft, CheckCircle2, FileText, Printer, Receipt, RotateCcw, Send, ShieldCheck, XCircle } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { salesApi, type SalesDocument } from '../../sales/api';
import type { BankAccount } from '../../setup/api';
import {
  InstitutionalVoucherModal,
  type InstitutionalVoucherData,
} from '../../components/print/InstitutionalVoucherModal';
import { formatPoishaBdt, humanizeEnumLabel, toBigIntSafe } from '../../components/ui/WorkstationVisuals';
import {
  ConnectedDocumentHeader,
  type DocumentAction,
  type DocumentStatusBadge,
  type DocumentStatusStep,
  type SmartButtonItem,
} from '../../components/ui/ConnectedDocumentHeader';
import { DataTableContainer } from '../../components/ui/DataTable';
import { apiErrorDetails, apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { InlineReceiptDrawer } from './InlineReceiptDrawer';
import { SALES_INPUT, TERRA_THEAD_ROW_CLASS, TaxStateChip, formatDate, newIdempotencyKey, thLabelClass, todayIso } from './salesUi';

interface SnapshotLine {
  lineId?: string;
  taxCategory?: string;
  rateBps?: number;
  ruleId?: string | null;
  citation?: string | null;
  netPoisha?: string;
  vatPoisha?: string;
  grossPoisha?: string;
  decisionState?: string;
  warnings?: string[];
}

interface Snapshot {
  packVersion?: string;
  packStatus?: string;
  decisionState?: string;
  traceId?: string;
  warnings?: string[];
  lines?: SnapshotLine[];
}

function snapshotOf(document: SalesDocument): Snapshot {
  return (document.taxSnapshot ?? document.taxPreview ?? {}) as Snapshot;
}

function bdt(value: string | undefined): string {
  if (!value) return '0.00';
  try {
    const poisha = BigInt(value);
    const negative = poisha < 0n;
    const absolute = negative ? -poisha : poisha;
    return `${negative ? '-' : ''}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, '0')}`;
  } catch {
    return '0.00';
  }
}

type ReceiptBankLookupState = 'pending' | 'ready' | 'error';

export function receiptDestination(state: ReceiptBankLookupState, accounts: readonly Pick<BankAccount, 'status'>[]) {
  if (state !== 'ready') return null;
  return accounts.some((account) => account.status === 'ACTIVE') ? 'inline' : 'receipts';
}

export function DocumentDetailPanel({
  companyId,
  document,
  canCreateDraft,
  canPost,
  canApprove,
  canReverse,
  onBack,
  onEdit,
  onChanged,
  onNewReceipt,
  bankAccounts = [],
  bankLookupState = 'ready',
  onRetryBankAccounts,
  onReceiptRecorded,
}: {
  companyId: string;
  document: SalesDocument;
  canCreateDraft: boolean;
  canPost: boolean;
  canApprove: boolean;
  canReverse: boolean;
  onBack: () => void;
  onEdit: () => void;
  onChanged: (document: SalesDocument) => void;
  onNewReceipt?: (document: SalesDocument) => void;
  bankAccounts?: BankAccount[];
  bankLookupState?: ReceiptBankLookupState;
  onRetryBankAccounts?: () => void;
  onReceiptRecorded?: () => void;
}) {
  const { locale } = usePreferences();
  const auth = useAuth();
  const company = auth.activeCompany;
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const snapshot = snapshotOf(document);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<unknown>(undefined);
  const [confirm, setConfirm] = useState<'POST' | 'REVERSE' | 'APPROVE' | null>(null);
  const [reason, setReason] = useState('');
  const [reversalDate, setReversalDate] = useState(todayIso());
  const [notice, setNotice] = useState<string | null>(null);
  const [voucherOpen, setVoucherOpen] = useState(false);
  const [receiptDrawerOpen, setReceiptDrawerOpen] = useState(false);

  const effectiveDocType = document.documentType ?? document.docType;
  const isDraft = document.status === 'DRAFT';
  const isApproved = document.status === 'APPROVED';
  const isPosted = document.status === 'POSTED';
  const isCredit = effectiveDocType === 'CREDIT_NOTE';
  const isQuotationOrProforma =
    effectiveDocType === 'SALES_QUOTATION' || effectiveDocType === 'PROFORMA_INVOICE';

  const convertToInvoice = () =>
    run(
      async () => {
        const res = await salesApi.convertQuotationToInvoice(
          companyId,
          document.id,
          newIdempotencyKey('quote-convert'),
        );
        return { document: res.invoice ?? res.document };
      },
      L(
        'Quotation / Proforma converted into a Sales Invoice draft.',
        'কোটেশন / প্রোফর্মা বিক্রয় চালান খসড়ায় রূপান্তরিত হয়েছে।',
      ),
    );

  const voucherData = useMemo<InstitutionalVoucherData>(() => {
    const glLines = isCredit
      ? [
          {
            accountCode: '4100',
            accountName: 'Sales Returns & Allowances',
            memo: document.narrationEn,
            debitPoisha: document.subtotalPoisha,
            creditPoisha: '0',
          },
          ...(BigInt(document.vatPoisha || '0') > 0n
            ? [
                {
                  accountCode: '2120',
                  accountName: 'Output VAT Decreasing Adjustment',
                  memo: `Mushak 6.7 ${document.statutorySerial ?? ''}`.trim(),
                  debitPoisha: document.vatPoisha,
                  creditPoisha: '0',
                },
              ]
            : []),
          {
            accountCode: '1210',
            accountName: `Accounts Receivable — ${document.partyNameEn}`,
            memo: document.creditReason ?? document.narrationEn,
            debitPoisha: '0',
            creditPoisha: document.grossPoisha,
          },
        ]
      : [
          {
            accountCode: '1210',
            accountName: `Accounts Receivable — ${document.partyNameEn}`,
            memo: document.narrationEn,
            debitPoisha: document.grossPoisha,
            creditPoisha: '0',
          },
          {
            accountCode: '4100',
            accountName: 'Sales Revenue',
            memo: document.narrationEn,
            debitPoisha: '0',
            creditPoisha: document.subtotalPoisha,
          },
          ...(BigInt(document.vatPoisha || '0') > 0n
            ? [
                {
                  accountCode: '2120',
                  accountName: 'Output VAT Payable (Mushak 6.3)',
                  memo: document.statutorySerial ?? 'Mushak 6.3',
                  debitPoisha: '0',
                  creditPoisha: document.vatPoisha,
                },
              ]
            : []),
        ];

    return {
      kind: isCredit ? 'MUSHAK_6_7' : 'MUSHAK_6_3',
      companyName: company?.legalName ?? 'Bangladesh Statutory Entity',
      companyBin: company?.bin ?? null,
      companyTin: company?.tin ?? null,
      voucherNo: document.documentNo ?? 'DRAFT',
      statutorySerial: document.statutorySerial ?? document.documentNo ?? 'DRAFT',
      date: document.docDate,
      status: document.status,
      counterpartyName: document.partyNameEn,
      counterpartyBin: document.partyBin,
      counterpartyTin: document.partyTin,
      narration: document.narrationEn,
      metadata: [
        ...(document.originalDocumentNo
          ? [
              {
                labelEn: 'Original Challan No',
                labelBn: 'মূল চালান নম্বর',
                value: document.originalDocumentNo,
              },
            ]
          : []),
        ...(document.creditReason
          ? [
              {
                labelEn: 'Reason for Adjustment',
                labelBn: 'সমন্বয়ের কারণ',
                value: document.creditReason,
              },
            ]
          : []),
        {
          labelEn: 'Journal Voucher',
          labelBn: 'জার্নাল ভাউচার',
          value: document.journalNumber ?? '—',
        },
      ],
      lines: document.lines.map((line) => ({
        lineNo: line.lineNo,
        code: line.itemSku,
        description: line.descriptionEn,
        unit: line.unit,
        quantity: line.quantity,
        unitPricePoisha: line.unitPricePoisha,
        basePoisha: line.lineBasePoisha,
        vatRateBps: line.taxRateBps,
        vatPoisha: line.vatPoisha,
        totalPoisha: line.grossPoisha,
      })),
      glLines,
      totals: {
        subtotalPoisha: document.subtotalPoisha,
        sdPoisha: document.sdPoisha ?? '0',
        vatPoisha: document.vatPoisha,
        totalPoisha: document.grossPoisha,
      },
      totalPoisha: document.grossPoisha,
      preparedBy: document.createdByName,
      checkedBy: document.approvedByName ?? undefined,
      approvedBy: document.postedByName ?? document.approvedByName ?? undefined,
    };
  }, [company, document, isCredit]);

  const run = async (action: () => Promise<{ document: SalesDocument }>, success: string) => {
    setBusy(true);
    setError(null);
    setDetails(undefined);
    setNotice(null);
    try {
      const response = await action();
      onChanged(response.document);
      setConfirm(null);
      setReason('');
      setNotice(success);
    } catch (caught) {
      setError(apiErrorMessage(caught));
      setDetails(apiErrorDetails(caught));
    } finally {
      setBusy(false);
    }
  };

  const post = () =>
    run(
      () => salesApi.post(companyId, document.id, newIdempotencyKey('sales-post')),
      L('Document posted. AR, VAT, stock and the journal were committed together.', 'ডকুমেন্ট পোস্ট হয়েছে। এআর, ভ্যাট, স্টক ও জার্নাল একসঙ্গে কমিট হয়েছে।'),
    );

  const reverse = () =>
    run(
      () => salesApi.reverse(companyId, document.id, reversalDate, reason.trim()),
      L(
        'Document reversed with a linked reversal entry and updated receivables.',
        'সম্পর্কিত রিভার্সাল এন্ট্রি ও হালনাগাদকৃত প্রাপ্য হিসাবসহ ডকুমেন্ট রিভার্স হয়েছে।',
      ),
    );

  const approve = () =>
    run(
      () => salesApi.approve(companyId, document.id, reason.trim()),
      L('Document approved by a different controller.', 'অন্য নিয়ন্ত্রক ডকুমেন্ট অনুমোদন করেছেন।'),
    );

  const openPoisha = toBigIntSafe(document.arOutstandingPoisha);
  const isReversed = document.status === 'REVERSED';
  const receiptPayable = isPosted && document.docType === 'SALES_INVOICE' && canPost && openPoisha > 0n;
  const destination = receiptDestination(bankLookupState, bankAccounts);
  const canOpenReceipt = destination === 'inline' || (destination === 'receipts' && Boolean(onNewReceipt));

  const openReceipt = () => {
    if (destination === 'inline') setReceiptDrawerOpen(true);
    if (destination === 'receipts') onNewReceipt?.(document);
  };

  const handleReceiptRecorded = async (receiptNumber: string) => {
    setError(null);
    setDetails(undefined);
    onReceiptRecorded?.();
    try {
      const refreshed = await salesApi.document(companyId, document.id);
      onChanged(refreshed.document);
      setNotice(
        L(
          `Receipt ${receiptNumber} recorded and allocated. AR outstanding updated.`,
          `রিসিট ${receiptNumber} রেকর্ড ও বরাদ্দ হয়েছে। এআর বাকি হালনাগাদ হয়েছে।`,
        ),
      );
    } catch (caught) {
      setError(apiErrorMessage(caught));
      setDetails(apiErrorDetails(caught));
    }
  };

  const eyebrowLabel =
    effectiveDocType === 'CREDIT_NOTE'
      ? L('Mushak 6.7 Credit Note', 'মূসক ৬.৭ ক্রেডিট নোট')
      : effectiveDocType === 'DEBIT_NOTE'
        ? L('Mushak 6.8 Debit Note', 'মূসক ৬.৮ ডেবিট নোট')
        : effectiveDocType === 'SALES_QUOTATION'
          ? L('Sales Quotation', 'বিক্রয় কোটেশন')
          : effectiveDocType === 'PROFORMA_INVOICE'
            ? L('Proforma Invoice', 'প্রোফর্মা চালান')
            : L('Mushak 6.3 Tax Invoice', 'মূসক ৬.৩ কর চালান');

  const statusBadge: DocumentStatusBadge = {
    label: humanizeEnumLabel(document.status, locale),
    tone: isReversed ? 'danger' : isPosted ? 'success' : isApproved ? 'info' : 'neutral',
  };

  const printAction: DocumentAction = {
    label: isCredit
      ? L('Print Official Voucher (Mushak 6.7)', 'অফিসিয়াল ভাউচার প্রিন্ট (মূসক ৬.৭)')
      : L('Print Official Voucher (Mushak 6.3)', 'অফিসিয়াল ভাউচার প্রিন্ট (মূসক ৬.৩)'),
    icon: <Printer size={15} />,
    onClick: () => setVoucherOpen(true),
    tone: 'secondary',
  };
  const flowActions: DocumentAction[] = [];
  if (isQuotationOrProforma && canCreateDraft) {
    flowActions.push({
      label: L('Convert to Sales Invoice', 'বিক্রয় চালানে রূপান্তর করুন'),
      icon: <ArrowRightLeft size={15} />,
      onClick: () => void convertToInvoice(),
      disabled: busy,
    });
  }
  if (isDraft && document.approvalRequired && canApprove) {
    flowActions.push({
      label: L('Approve Document', 'ডকুমেন্ট অনুমোদন'),
      icon: <ShieldCheck size={15} />,
      onClick: () => setConfirm('APPROVE'),
    });
  }
  if ((isDraft || isApproved) && canPost) {
    flowActions.push({
      label: L('Review & Post', 'পর্যালোচনা ও পোস্ট'),
      icon: <Send size={15} />,
      onClick: () => setConfirm('POST'),
    });
  }
  if (receiptPayable) {
    flowActions.push({
      label: L('Record Receipt', 'রিসিট রেকর্ড'),
      icon: <Receipt size={15} />,
      onClick: openReceipt,
      disabled: !canOpenReceipt,
    });
  }
  const primaryAction: DocumentAction = { ...(flowActions[0] ?? printAction), tone: 'primary' };
  const secondaryActions: DocumentAction[] = [
    { label: L('Back', 'ফিরুন'), icon: <ArrowLeft size={15} />, onClick: onBack, tone: 'ghost' },
    ...(isDraft && canCreateDraft
      ? [{ label: L('Edit Draft', 'খসড়া সম্পাদনা'), icon: <FileText size={15} />, onClick: onEdit, tone: 'secondary' as const }]
      : []),
    ...(flowActions.length > 0 ? [printAction] : []),
    ...flowActions.slice(1).map((action) => ({ ...action, tone: 'secondary' as const })),
    ...(isPosted && canReverse
      ? [{ label: L('Reverse', 'বাতিল'), icon: <RotateCcw size={15} />, onClick: () => setConfirm('REVERSE'), tone: 'danger' as const }]
      : []),
  ];

  const collected = isPosted && !isCredit && document.arOutstandingPoisha !== null && openPoisha === 0n;
  const showCollected = !isCredit && !isQuotationOrProforma;
  const steps: DocumentStatusStep[] = [
    { id: 'draft', label: L('Draft', 'খসড়া'), state: isDraft ? 'current' : 'complete' },
  ];
  if (document.approvalRequired || isApproved || document.approvedAt) {
    steps.push({
      id: 'approved',
      label: L('Approved', 'অনুমোদিত'),
      state: isApproved ? 'current' : isDraft && !document.approvedAt ? 'upcoming' : 'complete',
    });
  }
  if (!isQuotationOrProforma) {
    steps.push({
      id: 'posted',
      label: L('Posted', 'পোস্টকৃত'),
      state: isReversed ? 'complete' : isPosted ? (showCollected ? 'complete' : 'current') : 'upcoming',
    });
  }
  if (showCollected) {
    steps.push({
      id: 'collected',
      label: L('Collected', 'আদায়কৃত'),
      state: collected ? 'complete' : isPosted ? 'current' : 'upcoming',
    });
  }
  if (isReversed) steps.push({ id: 'reversed', label: L('Reversed', 'বাতিলকৃত'), state: 'cancelled' });

  const smartButtons: SmartButtonItem[] = [
    { id: 'gross', label: L('Gross Total', 'মোট'), value: formatPoishaBdt(document.grossPoisha, locale) },
    ...(isQuotationOrProforma
      ? []
      : [{
          id: 'ar',
          label: L('AR Outstanding', 'এআর বাকি'),
          value: document.arOutstandingPoisha === null ? '—' : formatPoishaBdt(openPoisha, locale),
          onClick: receiptPayable && canOpenReceipt ? openReceipt : undefined,
          active: receiptPayable && canOpenReceipt,
          badge: receiptPayable && canOpenReceipt ? L('Collect', 'আদায়') : undefined,
        }]),
    {
      id: 'journal',
      label: L('Journal', 'জার্নাল'),
      value: document.journalNumber ?? '—',
      href: isPosted ? '/app/ledger' : undefined,
    },
    {
      id: 'serial',
      label: L('Mushak Serial', 'মূসক সিরিয়াল'),
      value: document.statutorySerial ?? '—',
      onClick: () => setVoucherOpen(true),
    },
  ];

  return (
    <div className="space-y-4">
      <ConnectedDocumentHeader
        breadcrumbs={[
          { label: L('Sales & AR', 'বিক্রয় ও প্রাপ্য'), href: '/app/sales' },
          { label: document.documentNo ?? L('Draft', 'খসড়া') },
        ]}
        eyebrow={eyebrowLabel}
        title={document.partyNameEn}
        documentNumber={document.documentNo ?? L('DRAFT', 'খসড়া')}
        status={statusBadge}
        meta={
          <>
            <span>{formatDate(document.docDate)}</span>
            {!isCredit ? <span>{L('Due', 'পরিশোধ')} {formatDate(document.dueDate)}</span> : null}
            <span className="ql-num">{document.currency}</span>
            <TaxStateChip state={document.taxDecisionState ?? snapshot.decisionState ?? null} locale={locale} />
          </>
        }
        primaryAction={primaryAction}
        secondaryActions={secondaryActions}
        steps={steps}
        smartButtons={smartButtons}
      />
      {receiptPayable && bankLookupState === 'pending' ? (
        <div role="status" className="text-[13px] text-ql-ink-muted">{L('Loading payment accounts…', 'পরিশোধের হিসাব লোড হচ্ছে…')}</div>
      ) : null}
      {receiptPayable && bankLookupState === 'error' ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-ql-card border border-ql-border bg-ql-surface-muted p-3 text-sm">
          <span>{L('Payment accounts could not be loaded.', 'পরিশোধের হিসাব লোড করা যায়নি।')}</span>
          <button type="button" className="ql-btn ql-btn-secondary ql-btn-sm" onClick={onRetryBankAccounts}>{L('Retry', 'আবার চেষ্টা করুন')}</button>
        </div>
      ) : null}
      <section className="ql-card p-4 sm:p-5">

        {document.status === 'REVERSED' ? (
          <div className="mt-4 rounded-xl border border-ql-danger/30 bg-ql-danger-soft px-3 py-2.5 text-[13px] text-ql-danger">
            {L('This document is reversed. Its number and statutory serial are retained and never reused.', 'এই ডকুমেন্ট বাতিল হয়েছে। এর নম্বর ও স্ট্যাটিউটরি সিরিয়াল সংরক্ষিত থাকে এবং পুনরায় ব্যবহৃত হয় না।')}
          </div>
        ) : null}
        {error ? <div className="mt-4"><ErrorBanner message={error} details={details} /></div> : null}
        {notice ? <div className="mt-4"><Notice message={notice} tone="success" /></div> : null}

        {confirm ? (
          <div className="mt-4 rounded-xl border border-ql-border bg-ql-surface-muted p-4">
            {confirm === 'POST' ? (
              <div>
                <p className="text-[14px] font-semibold text-ql-ink">{L('Confirm posting', 'পোস্টিং নিশ্চিত করুন')}</p>
                <p className="mt-1 text-[13px] leading-relaxed text-ql-ink-muted">
                  {L(
                    'Posting creates the accounts receivable open item, Mushak 6.3 VAT record, inventory/COGS entry, and journal together in one step.',
                    'পোস্টিং এক ধাপেই প্রাপ্য হিসাব, মূসক ৬.৩ ভ্যাট প্রমাণ, মজুদ/বিক্রিত পণ্যের ব্যয় ও জার্নাল তৈরি করে।',
                  )}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => void post()} disabled={busy} className="ql-btn ql-btn-primary min-h-11 text-[13px]">
                    <CheckCircle2 size={15} /> {busy ? L('Posting…', 'পোস্ট হচ্ছে…') : L('Confirm post', 'পোস্ট নিশ্চিত')}
                  </button>
                  <button type="button" onClick={() => setConfirm(null)} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
                    <XCircle size={15} /> {L('Cancel', 'বাতিল')}
                  </button>
                </div>
              </div>
            ) : confirm === 'APPROVE' ? (
              <div>
                <p className="text-[14px] font-semibold text-ql-ink">{L('Approve this high-value document', 'এই উচ্চ-মূল্যের ডকুমেন্ট অনুমোদন করুন')}</p>
                <p className="mt-1 text-[13px] text-ql-ink-muted">
                  {L('The approver must be different from the creator. Record the reason for the approval.', 'অনুমোদনকারীকে স্রষ্টার থেকে আলাদা হতে হবে। অনুমোদনের কারণ লিখুন।')}
                </p>
                <label className="mt-3 block text-[12px] font-semibold text-ql-ink-muted">
                  {L('Approval reason', 'অনুমোদনের কারণ')}
                  <textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} className={`${SALES_INPUT} mt-1 min-h-20`} />
                </label>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => void approve()} disabled={busy || reason.trim().length < 3} className="ql-btn ql-btn-primary min-h-11 text-[13px]">
                    <ShieldCheck size={15} /> {busy ? L('Approving…', 'অনুমোদন হচ্ছে…') : L('Confirm approval', 'অনুমোদন নিশ্চিত')}
                  </button>
                  <button type="button" onClick={() => setConfirm(null)} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">{L('Cancel', 'বাতিল')}</button>
                </div>
              </div>
            ) : (
              <div>
                <p className="text-[14px] font-semibold text-ql-ink">{L('Reverse this document', 'এই ডকুমেন্ট বাতিল করুন')}</p>
                <p className="mt-1 text-[13px] leading-relaxed text-ql-ink-muted">
                  {L(
                    'Reversal creates a linked mirrored journal and reverses the stock/cost effect. The original stays in history. A second reversal is rejected.',
                    'রিভার্সাল একটি লিংকড মিরর জার্নাল তৈরি করে এবং স্টক/খরচের প্রভাব ফিরিয়ে দেয়। মূল ডকুমেন্ট ইতিহাসে থাকে। দ্বিতীয় রিভার্সাল প্রত্যাখ্যাত হয়।',
                  )}
                </p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <label className="block text-[12px] font-semibold text-ql-ink-muted">
                    {L('Reversal date', 'রিভার্সাল তারিখ')}
                    <input type="date" value={reversalDate} onChange={(event) => setReversalDate(event.target.value)} className={`${SALES_INPUT} mt-1`} />
                  </label>
                  <label className="block text-[12px] font-semibold text-ql-ink-muted">
                    {L('Reason', 'কারণ')}
                    <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} className={`${SALES_INPUT} mt-1`} />
                  </label>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => void reverse()} disabled={busy || reason.trim().length < 3} className="ql-btn ql-btn-secondary min-h-11 border-ql-danger/30 text-[13px] text-ql-danger">
                    <RotateCcw size={15} /> {busy ? L('Reversing…', 'বাতিল হচ্ছে…') : L('Confirm reversal', 'রিভার্সাল নিশ্চিত')}
                  </button>
                  <button type="button" onClick={() => setConfirm(null)} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">{L('Cancel', 'বাতিল')}</button>
                </div>
              </div>
            )}
          </div>
        ) : null}

        <dl className="mt-5 grid gap-px overflow-hidden rounded-xl border border-ql-border bg-ql-border text-[13px] sm:grid-cols-2 lg:grid-cols-4">
          <div className="bg-ql-surface px-4 py-3">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Document number', 'ডকুমেন্ট নম্বর')}</dt>
            <dd className="ql-num mt-1 font-semibold text-ql-ink">{document.documentNo ?? L('Assigned at posting', 'পোস্টে নির্ধারিত')}</dd>
          </div>
          <div className="bg-ql-surface px-4 py-3">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Statutory serial', 'স্ট্যাটিউটরি সিরিয়াল')}</dt>
            <dd className="ql-num mt-1 font-semibold text-ql-ink">{document.statutorySerial ?? L('Assigned at posting', 'পোস্টে নির্ধারিত')}</dd>
          </div>
          <div className="bg-ql-surface px-4 py-3">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Journal', 'জার্নাল')}</dt>
            <dd className="ql-num mt-1 font-semibold text-ql-ink">{document.journalNumber ?? '—'}</dd>
          </div>
          <div className="bg-ql-surface px-4 py-3">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('AR outstanding', 'এআর বাকি')}</dt>
            <dd className="ql-num mt-1 font-semibold text-ql-ink">{document.arOutstandingBdt ?? '—'} BDT</dd>
          </div>
          <div className="bg-ql-surface px-4 py-3">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Due date', 'পরিশোধের তারিখ')}</dt>
            <dd className="mt-1 font-semibold text-ql-ink">{formatDate(document.dueDate)}</dd>
          </div>
          <div className="bg-ql-surface px-4 py-3">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Customer BIN', 'গ্রাহক বিআইএন')}</dt>
            <dd className="ql-num mt-1 font-semibold text-ql-ink">{document.partyBin ?? L('Not recorded', 'সংরক্ষিত নয়')}</dd>
          </div>
          <div className="bg-ql-surface px-4 py-3">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Tax decision', 'কর সিদ্ধান্ত')}</dt>
            <dd className="mt-1"><TaxStateChip state={document.taxDecisionState ?? snapshot.decisionState ?? null} locale={locale} /></dd>
          </div>
          <div className="bg-ql-surface px-4 py-3">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Rule pack', 'রুল প্যাক')}</dt>
            <dd className="ql-num mt-1 font-semibold text-ql-ink">{document.taxPackVersion ?? snapshot.packVersion ?? '—'}</dd>
          </div>
        </dl>
        {document.originalDocumentNo ? (
          <p className="mt-3 rounded-xl border border-ql-border bg-ql-surface-muted/70 px-3.5 py-2.5 text-[12px] text-ql-ink-muted">
            {L('Linked original invoice', 'লিংকড মূল চালান')}: <span className="ql-num font-semibold text-ql-ink">{document.originalDocumentNo}</span>
            {document.creditReason ? ` · ${document.creditReason}` : ''}
          </p>
        ) : null}
        {document.attachmentReference ? (
          <p className="mt-2 text-[12px] text-ql-ink-muted">{L('Attachment reference', 'সংযুক্তির রেফারেন্স')}: {document.attachmentReference}</p>
        ) : null}
      </section>

      <section className="ql-card p-4 sm:p-5">
        <h3 className="text-[18px] font-semibold tracking-[-0.02em] text-ql-ink">{L('Lines and tax', 'লাইন ও কর')}</h3>
        <DataTableContainer className="mt-3">
          <table className="ql-table w-full min-w-[1000px] text-[13px]">
            <caption className="sr-only">{L('Document lines', 'ডকুমেন্ট লাইন')}</caption>
            <thead>
              <tr className={TERRA_THEAD_ROW_CLASS}>
                <th scope="col" className={thLabelClass(locale)}>#</th>
                <th scope="col" className={thLabelClass(locale)}>{L('Description', 'বিবরণ')}</th>
                <th scope="col" className={thLabelClass(locale, 'right')}>{L('Quantity', 'পরিমাণ')}</th>
                <th scope="col" className={thLabelClass(locale, 'right')}>{L('Unit price', 'একক মূল্য')}</th>
                <th scope="col" className={thLabelClass(locale, 'right')}>{L('Discount', 'ছাড়')}</th>
                <th scope="col" className={thLabelClass(locale)}>{L('Tax', 'কর')}</th>
                <th scope="col" className={thLabelClass(locale, 'right')}>{L('Net', 'নেট')}</th>
                <th scope="col" className={thLabelClass(locale, 'right')}>{L('VAT', 'ভ্যাট')}</th>
                <th scope="col" className={thLabelClass(locale, 'right')}>{L('Gross', 'মোট')}</th>
              </tr>
            </thead>
            <tbody>
              {document.lines.map((line) => (
                <tr key={line.id} className="hover:bg-ql-surface-muted/50">
                  <td className="ql-num text-ql-ink-muted">{line.lineNo}</td>
                  <td>
                    <p className="font-medium text-ql-ink">{line.descriptionEn}</p>
                    <p className="ql-num mt-0.5 text-[12px] text-ql-ink-muted">{line.itemSku ?? L('Service / manual line', 'সার্ভিস / ম্যানুয়াল লাইন')} · {line.revenueAccountCode}</p>
                    {line.warehouseCode ? <p className="ql-num mt-0.5 text-[12px] text-ql-ink-muted">{L('Warehouse', 'গুদাম')} {line.warehouseCode}</p> : null}
                  </td>
                  <td className="ql-num text-right">{line.quantity} {line.unit}</td>
                  <td className="ql-num text-right">{line.unitPriceBdt}</td>
                  <td className="ql-num text-right">{line.discountBdt}</td>
                  <td>{humanizeEnumLabel(line.taxCategory, locale)} · {(line.taxRateBps / 100).toFixed(2)}%</td>
                  <td className="ql-num text-right">{line.lineBaseBdt}</td>
                  <td className="ql-num text-right">{line.vatBdt}</td>
                  <td className="ql-num text-right font-semibold">{line.grossBdt}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </DataTableContainer>
        <div className="mt-4 grid gap-px overflow-hidden rounded-xl border border-ql-border bg-ql-border sm:grid-cols-2 lg:grid-cols-4">
          <div className="bg-ql-surface px-4 py-3">
            <p className="text-[12px] font-medium text-ql-ink-muted">{L('Taxable value', 'করযোগ্য মূল্য')}</p>
            <p className="ql-num mt-1 text-[16px] font-semibold text-ql-ink">{document.subtotalBdt}</p>
          </div>
          <div className="bg-ql-surface px-4 py-3">
            <p className="text-[12px] font-medium text-ql-ink-muted">{L('Line discounts', 'লাইন ছাড়')}</p>
            <p className="ql-num mt-1 text-[16px] font-semibold text-ql-ink">{document.discountBdt}</p>
          </div>
          <div className="bg-ql-surface px-4 py-3">
            <p className="text-[12px] font-medium text-ql-ink-muted">{L('VAT', 'ভ্যাট')}</p>
            <p className="ql-num mt-1 text-[16px] font-semibold text-ql-ink">{document.vatBdt}</p>
          </div>
          <div className="bg-ql-surface-muted/70 px-4 py-3">
            <p className="text-[12px] font-semibold text-ql-ink-muted">{L('Gross receivable', 'মোট প্রাপ্য')}</p>
            <p className="ql-num mt-1 text-[17px] font-bold text-ql-brand">{document.grossBdt}</p>
          </div>
        </div>
        {snapshot.lines && snapshot.lines.length > 0 ? (
          <details className="mt-4 rounded-xl border border-ql-border bg-ql-surface-muted p-3">
            <summary className="cursor-pointer text-[13px] font-semibold text-ql-ink">
              {L('Tax decision evidence', 'কর সিদ্ধান্তের প্রমাণ')} · {snapshot.packVersion ?? '—'} · {snapshot.traceId ?? '—'}
            </summary>
            <div className="mt-3 space-y-2">
              {snapshot.lines.map((line, index) => (
                <div key={line.lineId ?? index} className="rounded-lg border border-ql-border bg-ql-surface p-2.5 text-[12px]">
                  <p className="font-semibold text-ql-ink">{line.taxCategory ? humanizeEnumLabel(line.taxCategory, locale) : '—'} · {(line.rateBps ?? 0) / 100}% · {line.ruleId ?? '—'}</p>
                  <p className="mt-0.5 text-ql-ink-muted">{line.citation ?? '—'}</p>
                  <p className="ql-num mt-1 text-ql-ink-muted">{L('Net', 'নেট')} {bdt(line.netPoisha)} · {L('VAT', 'ভ্যাট')} {bdt(line.vatPoisha)} · {line.decisionState ? humanizeEnumLabel(line.decisionState, locale) : '—'}</p>
                  {line.warnings?.length ? <p className="mt-1 text-ql-warning">{line.warnings.join(' ')}</p> : null}
                </div>
              ))}
            </div>
          </details>
        ) : null}
        {snapshot.warnings?.length ? (
          <div className="mt-3">
            <Notice message={snapshot.warnings.join(' ')} tone="warning" />
          </div>
        ) : null}
        {document.taxDecisionState && document.taxDecisionState !== 'SUPPORTED' && document.status === 'DRAFT' ? (
          <div className="mt-3">
            <Notice
              message={L(
                'This draft has a tax decision that needs attention. Posting will be blocked until it is supported or a reviewed rule pack is configured.',
                'এই খসড়ার কর সিদ্ধান্তে মনোযোগ প্রয়োজন। সমর্থিত না হওয়া পর্যন্ত বা পর্যালোচিত রুল প্যাক কনফিগার না হওয়া পর্যন্ত পোস্টিং বন্ধ থাকবে।',
              )}
              tone="warning"
            />
          </div>
        ) : null}
      </section>

      <section className="ql-card p-4 sm:p-5">
        <h3 className="text-[18px] font-semibold tracking-[-0.02em] text-ql-ink">{L('Status timeline', 'স্ট্যাটাস টাইমলাইন')}</h3>
        {document.events.length === 0 ? (
          <p className="mt-2 text-[13px] text-ql-ink-muted">{L('No timeline events recorded.', 'কোনো টাইমলাইন ইভেন্ট নেই।')}</p>
        ) : (
          <ol className="relative ml-2 mt-4 space-y-3.5 border-l border-ql-border pl-5">
            {document.events.map((event) => (
              <li key={event.id} className="relative">
                <span className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full bg-ql-accent ring-4 ring-ql-surface" aria-hidden="true" />
                <p className="text-[13px] font-semibold text-ql-ink">
                  {humanizeEnumLabel(event.action, locale)}
                  {event.fromStatus ? ` · ${humanizeEnumLabel(event.fromStatus, locale)} → ${event.toStatus ? humanizeEnumLabel(event.toStatus, locale) : '—'}` : ''}
                </p>
                <p className="ql-num mt-0.5 text-[12px] text-ql-ink-muted">
                  {new Date(event.createdAt).toLocaleString()} · {event.actorName ?? L('System', 'সিস্টেম')}
                  {event.reason ? ` · ${event.reason}` : ''}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>

      <InstitutionalVoucherModal
        open={voucherOpen}
        onClose={() => setVoucherOpen(false)}
        voucher={voucherData}
        locale={locale}
      />
      <InlineReceiptDrawer
        open={receiptDrawerOpen}
        onClose={() => setReceiptDrawerOpen(false)}
        companyId={companyId}
        document={document}
        bankAccounts={bankAccounts}
        onRecorded={(receipt) => void handleReceiptRecorded(receipt.receiptNumber)}
      />
    </div>
  );
}
