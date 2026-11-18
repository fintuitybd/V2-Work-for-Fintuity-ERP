import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Ban, CheckCircle2, CreditCard, FilePenLine, Printer, RotateCcw, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { usePreferences } from '../../preferences/AppPreferences';
import type { PurchaseDocument } from '../../purchases/api';
import { purchaseApi } from '../../purchases/api';
import {
  InstitutionalVoucherModal,
  type InstitutionalVoucherData,
} from '../../components/print/InstitutionalVoucherModal';
import { localized } from '../../core/i18n';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel, toBigIntSafe } from '../../components/ui/WorkstationVisuals';
import { apiErrorMessage, ErrorBanner, INPUT_CLASS, Notice } from '../setup/setupUi';
import {
  EmptyState,
  SectionCard,
  TERRA_THEAD_ROW_CLASS,
  docTypeLabel,
  formatDate,
  newKey,
  statusChip,
  taxStateChip,
  thLabelClass,
} from './purchasesUi';

function taxWarnings(document: PurchaseDocument): string[] {
  const warnings = document.taxSnapshot?.warnings;
  return Array.isArray(warnings) ? warnings.filter((entry): entry is string => typeof entry === 'string') : [];
}

export function PurchaseDetailPanel({
  companyId,
  documentId,
  canPost,
  canReverse,
  canApprove,
  canEdit,
  onEdit,
  onChanged,
  onPay,
  onBack,
}: {
  companyId: string;
  documentId: string;
  canPost: boolean;
  canReverse: boolean;
  canApprove: boolean;
  canEdit: boolean;
  onEdit: (document: PurchaseDocument) => void;
  onChanged: (document: PurchaseDocument) => void;
  onPay: (document: PurchaseDocument) => void;
  onBack: () => void;
}) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const auth = useAuth();
  const company = auth.activeCompany;
  const [document, setDocument] = useState<PurchaseDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmPost, setConfirmPost] = useState(false);
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [approvalReason, setApprovalReason] = useState('');
  const [reversalOpen, setReversalOpen] = useState(false);
  const [reversalDate, setReversalDate] = useState(new Date().toISOString().slice(0, 10));
  const [reversalReason, setReversalReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [voucherOpen, setVoucherOpen] = useState(false);

  const voucherData = useMemo<InstitutionalVoucherData | null>(() => {
    if (!document) return null;
    const effectiveType = document.documentType ?? document.docType;
    const kind =
      effectiveType === 'DEBIT_NOTE'
        ? 'MUSHAK_6_8'
        : effectiveType === 'IMPORT_BOE'
          ? 'IMPORT_BOE'
          : 'PURCHASE_BILL';

    const glLines =
      effectiveType === 'DEBIT_NOTE'
        ? [
            {
              accountCode: '2110',
              accountName: `Accounts Payable — ${document.partyNameEn}`,
              memo: document.debitReason ?? document.narrationEn,
              debitPoisha: document.grossPoisha,
              creditPoisha: '0',
            },
            {
              accountCode: '1310',
              accountName: 'Purchase Returns & Allowances',
              memo: document.narrationEn,
              debitPoisha: '0',
              creditPoisha: document.subtotalPoisha,
            },
            ...(toBigIntSafe(document.vatPoisha) > 0n
              ? [
                  {
                    accountCode: '1140',
                    accountName: 'Input VAT Decreasing Adjustment (Mushak 6.8)',
                    memo: document.mushak68Number ?? 'Mushak 6.8',
                    debitPoisha: '0',
                    creditPoisha: document.vatPoisha,
                  },
                ]
              : []),
          ]
        : [
            ...document.lines.map((line) => ({
              accountCode: line.accountCode,
              accountName: line.accountName,
              memo: line.descriptionEn,
              debitPoisha: line.costPoisha,
              creditPoisha: '0',
            })),
            ...(toBigIntSafe(document.vatClaimablePoisha) > 0n
              ? [
                  {
                    accountCode: '1140',
                    accountName: 'Input VAT Rebate Claimable (Mushak 6.1)',
                    memo: document.supplierMushak63Serial ?? 'Mushak 6.3',
                    debitPoisha: document.vatClaimablePoisha,
                    creditPoisha: '0',
                  },
                ]
              : []),
            {
              accountCode: '2110',
              accountName: `Accounts Payable — ${document.partyNameEn}`,
              memo: `Supplier Inv ${document.supplierInvoiceNo}`,
              debitPoisha: '0',
              creditPoisha: document.grossPoisha,
            },
          ];

    return {
      kind,
      companyName: company?.legalName ?? 'Bangladesh Statutory Entity',
      companyBin: company?.bin ?? null,
      companyTin: company?.tin ?? null,
      voucherNo: document.documentNo ?? 'DRAFT',
      statutorySerial:
        document.mushak68Number ??
        document.boeNumber ??
        document.supplierMushak63Serial ??
        document.supplierInvoiceNo,
      date: document.docDate,
      status: document.status,
      counterpartyName: document.partyNameEn,
      counterpartyBin: document.supplierBin,
      counterpartyTin: document.supplierTin,
      paymentMethod: document.paymentMethod,
      narration: document.narrationEn,
      metadata: [
        {
          labelEn: 'Supplier Invoice',
          labelBn: 'সরবরাহকারীর চালান',
          value: document.supplierInvoiceNo,
        },
        {
          labelEn: 'Supplier Mushak 6.3',
          labelBn: 'সরবরাহকারীর মূসক ৬.৩',
          value: document.supplierMushak63Serial ?? '—',
        },
        ...(document.boeNumber
          ? [
              {
                labelEn: 'Customs BoE No',
                labelBn: 'কাস্টমস বিওই নম্বর',
                value: `${document.customHouseCode ?? ''} ${document.boeNumber}`.trim(),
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
        totalPoisha: line.supplierPayablePoisha,
      })),
      glLines,
      totals: {
        subtotalPoisha: document.subtotalPoisha,
        sdPoisha: document.sdPoisha ?? '0',
        vatPoisha: document.vatPoisha,
        withholdingPoisha:
          toBigIntSafe(document.vdsPoisha) + toBigIntSafe(document.tdsPoisha),
        netPayablePoisha: document.netPayablePoisha,
        totalPoisha: document.grossPoisha,
      },
      totalPoisha: document.grossPoisha,
      preparedBy: document.createdByName,
      checkedBy: document.approvedByName ?? undefined,
      approvedBy: document.postedByName ?? document.approvedByName ?? undefined,
    };
  }, [company, document]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await purchaseApi.document(companyId, documentId);
      setDocument(response.document);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, documentId]);

  useEffect(() => {
    void load();
  }, [load]);

  const post = async () => {
    if (!document) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await purchaseApi.postDocument(companyId, document.id, newKey('purchase-post'));
      setDocument(result.document);
      setConfirmPost(false);
      onChanged(result.document);
      setNotice('Document posted. The journal, stock receipt, tax evidence and AP item are committed together.');
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    if (!document) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await purchaseApi.approveDocument(companyId, document.id, approvalReason.trim());
      setDocument(result.document);
      setApprovalOpen(false);
      setApprovalReason('');
      onChanged(result.document);
      setNotice('Purchase document approved by a different controller. Posting is now permitted.');
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const reverse = async () => {
    if (!document) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await purchaseApi.reverseDocument(companyId, document.id, reversalDate, reversalReason);
      setDocument(result.document);
      setReversalOpen(false);
      setReversalReason('');
      onChanged(result.document);
      setNotice(
        localized(
          locale,
          'Document reversed with a linked reversal journal and stock adjustment.',
          'সম্পর্কিত রিভার্সাল জার্নাল ও মজুদ সমন্বয়সহ ডকুমেন্ট রিভার্স করা হয়েছে।',
        ),
      );
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <SectionCard title={L('Purchase document', 'ক্রয় ডকুমেন্ট')}>
        <div className="space-y-3 py-6" aria-busy="true" aria-label={L('Loading document…', 'ডকুমেন্ট লোড হচ্ছে…')}>
          <div className="ql-skeleton h-5 w-48" />
          <div className="ql-skeleton h-4 w-full" />
          <div className="ql-skeleton h-4 w-3/4" />
        </div>
      </SectionCard>
    );
  }
  if (!document) {
    return (
      <SectionCard title={L('Purchase document', 'ক্রয় ডকুমেন্ট')}>
        <EmptyState
          title={L('Document not available', 'ডকুমেন্ট পাওয়া যায়নি')}
          hint={error ?? L('The document could not be loaded.', 'ডকুমেন্টটি লোড করা যায়নি।')}
        />
        <button type="button" className="ql-btn ql-btn-secondary mt-4 min-h-11 text-[13px]" onClick={onBack}>
          <ArrowLeft size={15} /> {L('Back to bills', 'বিলে ফিরে যান')}
        </button>
      </SectionCard>
    );
  }

  const warnings = taxWarnings(document);
  const isDraft = document.status === 'DRAFT';
  const isPosted = document.status === 'POSTED';

  return (
    <div className="space-y-4">
      <section className="ql-card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <button type="button" className="mb-2 inline-flex min-h-10 items-center gap-1 text-[13px] font-semibold text-ql-brand hover:underline" onClick={onBack}>
              <ArrowLeft size={14} /> {L('Bills & payables', 'বিল ও প্রদেয়')}
            </button>
            <h2 className="ql-num mt-1 text-[24px] font-semibold tracking-[-0.03em] text-ql-ink">
              {document.documentNo ?? L('Draft document', 'খসড়া ডকুমেন্ট')}
            </h2>
            <p className="mt-1 text-[14px] text-ql-ink-muted">
              {docTypeLabel(document.docType, locale)} · {document.partyNameEn} · {L('supplier invoice', 'সরবরাহকারী চালান')} <span className="ql-num font-medium text-ql-ink-muted">{document.supplierInvoiceNo}</span> · {formatDate(document.docDate)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {statusChip(document.status, locale)}
            {taxStateChip(document.taxDecisionState, locale)}
            <button
              type="button"
              className="ql-btn ql-btn-secondary min-h-11 text-[13px]"
              onClick={() => setVoucherOpen(true)}
              data-testid="print-purchase-voucher-btn"
            >
              <Printer size={15} /> {L('Print Official Voucher (Bill / Mushak 6.8 / BoE)', 'অফিসিয়াল ভাউচার প্রিন্ট করুন (বিল / মূসক ৬.৮ / বিওই)')}
            </button>
            {canEdit && isDraft ? (
              <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => onEdit(document)}>
                <FilePenLine size={15} /> {L('Edit draft', 'খসড়া সম্পাদনা')}
              </button>
            ) : null}
            {canApprove && isDraft && document.approvalRequired && !document.approvedAt ? (
              <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => setApprovalOpen(true)}>
                <ShieldCheck size={15} /> {L('Approve high-value bill', 'উচ্চ-মূল্যের বিল অনুমোদন')}
              </button>
            ) : null}
            {canPost && isDraft ? (
              <button type="button" className="ql-btn ql-btn-primary min-h-11 text-[13px]" onClick={() => setConfirmPost(true)}>
                <CheckCircle2 size={15} /> {L('Post document', 'ডকুমেন্ট পোস্ট করুন')}
              </button>
            ) : null}
            {isPosted ? (
              <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => onPay(document)}>
                <CreditCard size={15} /> {L('Record payment', 'পরিশোধ লিপিবদ্ধ করুন')}
              </button>
            ) : null}
            {canReverse && isPosted ? (
              <button type="button" className="ql-btn ql-btn-ghost min-h-11 text-[13px] text-ql-danger" onClick={() => setReversalOpen(true)}>
                <RotateCcw size={15} /> {L('Reverse', 'রিভার্স')}
              </button>
            ) : null}
          </div>
        </div>

        {error ? <div className="mt-4"><ErrorBanner message={error} /></div> : null}
        {notice ? <div className="mt-4"><Notice message={notice} tone="success" /></div> : null}
        {warnings.length > 0 ? (
          <div className="mt-4 space-y-2">
            {warnings.map((warning) => (
              <Notice key={warning} message={warning} tone="warning" />
            ))}
          </div>
        ) : null}

        {approvalOpen ? (
          <div className="mt-4 rounded-xl border border-ql-border bg-ql-surface-muted p-4">
            <p className="text-[14px] font-semibold text-ql-ink">
              {L('Approve this high-value purchase document', 'এই উচ্চ-মূল্যের ক্রয় ডকুমেন্ট অনুমোদন করুন')}
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-ql-ink-muted">
              {L(
                'The approver must be different from the creator. The approval is recorded in the document history and audit log.',
                'অনুমোদনকারী অবশ্যই প্রস্তুতকারকের থেকে ভিন্ন হতে হবে। অনুমোদন ডকুমেন্টের ইতিহাস ও অডিট লগে সংরক্ষিত হয়।',
              )}
            </p>
            <label className="mt-3 block text-[12px] font-semibold text-ql-ink-muted">
              {L('Approval reason', 'অনুমোদনের কারণ')}
              <textarea value={approvalReason} onChange={(event) => setApprovalReason(event.target.value)} maxLength={500} className={`${INPUT_CLASS} mt-1 min-h-20`} />
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => void approve()} disabled={busy || approvalReason.trim().length < 3} className="ql-btn ql-btn-primary min-h-11 text-[13px]">
                <ShieldCheck size={15} /> {busy ? L('Approving…', 'অনুমোদন হচ্ছে…') : L('Confirm approval', 'অনুমোদন নিশ্চিত করুন')}
              </button>
              <button type="button" onClick={() => setApprovalOpen(false)} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
                {L('Cancel', 'বাতিল')}
              </button>
            </div>
          </div>
        ) : null}

        {confirmPost ? (
          <div className="mt-4 rounded-xl border border-ql-warning/35 bg-ql-warning-soft p-4 text-[13px] text-ql-warning">
            <p className="font-semibold">{L('Post this purchase document?', 'এই ক্রয় ডকুমেন্টটি পোস্ট করবেন?')}</p>
            <p className="mt-1 leading-relaxed">
              {L(
                'Posting creates the journal, AP open item, tax evidence and any stock receipt in one transaction. It cannot be edited afterwards; a correction requires a linked reversal.',
                'পোস্ট করলে একটি লেনদেনে জার্নাল, প্রদেয় হিসাব, কর প্রমাণ ও মজুদ রসিদ তৈরি হয়। পরে সম্পাদনা করা যাবে না; সংশোধনের জন্য রিভার্সাল প্রয়োজন হবে।',
              )}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="ql-btn ql-btn-primary min-h-11 text-[13px]" disabled={busy} onClick={() => void post()}>
                {busy ? L('Posting…', 'পোস্ট হচ্ছে…') : L('Yes, post document', 'হ্যাঁ, পোস্ট করুন')}
              </button>
              <button type="button" className="ql-btn ql-btn-ghost min-h-11 text-[13px]" onClick={() => setConfirmPost(false)}>
                {L('Cancel', 'বাতিল')}
              </button>
            </div>
          </div>
        ) : null}

        {reversalOpen ? (
          <div className="mt-4 rounded-xl border border-ql-danger/35 bg-ql-danger-soft p-4 text-[13px] text-ql-danger">
            <p className="font-semibold">
              {L('Reverse this posted document?', 'পোস্টকৃত ডকুমেন্টটি কি রিভার্স করবেন?')}
            </p>
            <p className="mt-1 leading-relaxed">
              {L(
                'A linked reversal journal and stock adjustment will be recorded. Reverse any linked supplier payments first; a posted bill can only be reversed once.',
                'একটি সম্পর্কিত রিভার্সাল জার্নাল ও মজুদ সমন্বয় তৈরি হবে। কোনো সরবরাহকারী পরিশোধ থাকলে আগে সেটি রিভার্স করুন; একটি বিল একবারই রিভার্স করা যায়।',
              )}
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold">{L('Reversal date', 'রিভার্সাল তারিখ')}</span>
                <input type="date" className={INPUT_CLASS} value={reversalDate} onChange={(event) => setReversalDate(event.target.value)} />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold">{L('Reason (required)', 'কারণ (আবশ্যক)')}</span>
                <input
                  className={INPUT_CLASS}
                  value={reversalReason}
                  onChange={(event) => setReversalReason(event.target.value)}
                  placeholder={L('Why is this document being reversed?', 'ডকুমেন্টটি কেন রিভার্স করা হচ্ছে?')}
                />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className="ql-btn ql-btn-danger min-h-11 text-[13px]"
                disabled={busy || reversalReason.trim().length < 3}
                onClick={() => void reverse()}
              >
                <Ban size={15} /> {busy ? L('Reversing…', 'রিভার্স হচ্ছে…') : L('Post linked reversal', 'সম্পর্কিত রিভার্সাল পোস্ট করুন')}
              </button>
              <button type="button" className="ql-btn ql-btn-ghost min-h-11 text-[13px]" onClick={() => setReversalOpen(false)}>
                {L('Cancel', 'বাতিল')}
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <SectionCard title={L('Document totals', 'ডকুমেন্টের মোট হিসাব')}>
          <dl className="grid gap-px overflow-hidden rounded-xl border border-ql-border bg-ql-border text-[13px] sm:grid-cols-2">
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{L('Taxable base', 'করযোগ্য মূল্য')}</dt><dd className="ql-num mt-0.5 font-medium text-ql-ink">{document.subtotalBdt}</dd></div>
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{L('VAT', 'ভ্যাট')}</dt><dd className="ql-num mt-0.5 font-medium text-ql-ink">{document.vatBdt}</dd></div>
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{L('Input VAT claimable', 'দাবিযোগ্য ইনপুট ভ্যাট')}</dt><dd className="ql-num mt-0.5 font-semibold text-ql-accent">{document.vatClaimableBdt}</dd></div>
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{L('VAT disallowed / capitalised', 'অননুমোদিত / মূলধনী ভ্যাট')}</dt><dd className="ql-num mt-0.5 font-semibold text-ql-warning">{document.vatDisallowedBdt}</dd></div>
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{L('Supplier payable', 'সরবরাহকারী প্রদেয়')}</dt><dd className="ql-num mt-0.5 font-medium text-ql-ink">{document.grossBdt}</dd></div>
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{L('Expected VDS', 'প্রত্যাশিত ভিডিএস')}</dt><dd className="ql-num mt-0.5 font-medium text-ql-ink">{document.vdsBdt}</dd></div>
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{L('Expected TDS', 'প্রত্যাশিত টিডিএস')}</dt><dd className="ql-num mt-0.5 font-medium text-ql-ink">{document.tdsBdt}</dd></div>
            <div className="bg-ql-surface-muted/70 px-4 py-2.5"><dt className="text-[12px] font-medium text-ql-ink-muted">{L('Net payable if paid in full', 'পূর্ণ পরিশোধে নিট প্রদেয়')}</dt><dd className="ql-num mt-0.5 font-semibold text-ql-brand">{document.netPayableBdt}</dd></div>
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{L('AP outstanding', 'বকেয়া প্রদেয়')}</dt><dd className="ql-num mt-0.5 font-semibold text-ql-ink">{document.apOutstandingBdt ?? '—'}</dd></div>
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{L('Journal', 'জার্নাল')}</dt><dd className="ql-num mt-0.5 font-medium text-ql-ink">{document.journalNumber ?? L('Not posted', 'পোস্ট হয়নি')}</dd></div>
          </dl>
        </SectionCard>

        <SectionCard title={L('Tax evidence & facts', 'কর প্রমাণ ও নথি')}>
          <dl className="divide-y divide-ql-border rounded-xl border border-ql-border bg-ql-surface text-[13px]">
            <div className="flex justify-between gap-3 px-4 py-2.5"><dt className="text-ql-ink-muted">{L('Supplier BIN', 'সরবরাহকারীর বিআইএন')}</dt><dd className="ql-num text-right font-medium text-ql-ink">{document.supplierBin ?? L('Missing', 'অনুপস্থিত')}</dd></div>
            <div className="flex justify-between gap-3 px-4 py-2.5"><dt className="text-ql-ink-muted">{L('Supplier e-TIN', 'সরবরাহকারীর ই-টিআইএন')}</dt><dd className="ql-num text-right font-medium text-ql-ink">{document.supplierTin ?? L('Missing', 'অনুপস্থিত')}{document.supplierTinMissing ? L(' (treated missing)', ' (অনুপস্থিত গণ্য)') : ''}</dd></div>
            <div className="flex justify-between gap-3 px-4 py-2.5"><dt className="text-ql-ink-muted">{L('Mushak 6.3 serial', 'মূসক ৬.৩ নম্বর')}</dt><dd className="ql-num text-right font-medium text-ql-ink">{document.supplierMushak63Serial ?? L('Not recorded', 'সংরক্ষিত নয়')}</dd></div>
            <div className="flex justify-between gap-3 px-4 py-2.5"><dt className="text-ql-ink-muted">{L('Mushak 6.3 date', 'মূসক ৬.৩ তারিখ')}</dt><dd className="text-right text-ql-ink">{document.supplierMushak63Date ? formatDate(document.supplierMushak63Date) : '—'}</dd></div>
            <div className="flex justify-between gap-3 px-4 py-2.5"><dt className="text-ql-ink-muted">{L('Reverse-charge challan', 'রিভার্স-চার্জ চালান')}</dt><dd className="ql-num text-right font-medium text-ql-ink">{document.reverseChargeChallanReference ?? L('Not held', 'নেই')}</dd></div>
            <div className="flex justify-between gap-3 px-4 py-2.5"><dt className="text-ql-ink-muted">{L('Attachment reference', 'সংযুক্তি রেফারেন্স')}</dt><dd className="text-right text-ql-ink">{document.attachmentReference ?? '—'}</dd></div>
            <div className="flex justify-between gap-3 px-4 py-2.5"><dt className="text-ql-ink-muted">{L('Payment method', 'পরিশোধ পদ্ধতি')}</dt><dd className="text-right text-ql-ink">{humanizeEnumLabel(document.paymentMethod, locale)}</dd></div>
            <div className="flex justify-between gap-3 px-4 py-2.5"><dt className="text-ql-ink-muted">{L('TDS nature', 'টিডিএস প্রকৃতি')}</dt><dd className="text-right text-ql-ink">{humanizeEnumLabel(document.tdsNature, locale)}</dd></div>
          </dl>
        </SectionCard>
      </div>

      <SectionCard title={L('Lines', 'আইটেম সারি')}>
        <DataTableContainer>
          <table className="ql-table w-full min-w-[1000px] text-left text-[13px]">
            <caption className="sr-only">{L('Purchase document lines', 'ক্রয় ডকুমেন্টের সারি তালিকা')}</caption>
            <thead>
              <tr className={TERRA_THEAD_ROW_CLASS}>
                <th scope="col" className={thLabelClass(locale)}>#</th>
                <th scope="col" className={thLabelClass(locale)}>{L('Description', 'বিবরণ')}</th>
                <th scope="col" className={thLabelClass(locale)}>{L('Account', 'হিসাব')}</th>
                <th scope="col" className={thLabelClass(locale)}>{L('Warehouse', 'গুদাম')}</th>
                <th scope="col" className={thLabelClass(locale, 'right')}>{L('Qty', 'পরিমাণ')}</th>
                <th scope="col" className={thLabelClass(locale, 'right')}>{L('Base', 'ভিত্তি মূল্য')}</th>
                <th scope="col" className={thLabelClass(locale, 'right')}>{L('VAT', 'ভ্যাট')}</th>
                <th scope="col" className={thLabelClass(locale, 'right')}>{L('Claimable', 'দাবিযোগ্য')}</th>
                <th scope="col" className={thLabelClass(locale, 'right')}>{L('Disallowed', 'অননুমোদিত')}</th>
                <th scope="col" className={thLabelClass(locale, 'right')}>{L('Cost', 'খরচ')}</th>
                <th scope="col" className={thLabelClass(locale)}>{L('Tax state', 'কর অবস্থা')}</th>
              </tr>
            </thead>
            <tbody>
              {document.lines.map((line) => (
                <tr key={line.id} className="hover:bg-[#FAFBF9] dark:hover:bg-ql-surface-muted/50">
                  <td className="ql-num text-ql-ink-muted">{line.lineNo}</td>
                  <td>
                    <p className="font-medium text-ql-ink">{line.descriptionEn}</p>
                    <p className="text-[12px] text-ql-ink-muted">{humanizeEnumLabel(line.taxCategory, locale)}</p>
                  </td>
                  <td className="text-ql-ink-muted"><span className="ql-num font-medium text-ql-ink">{line.accountCode}</span> — {line.accountName}</td>
                  <td className="ql-num text-ql-ink-muted">{line.warehouseCode ?? '—'}</td>
                  <td className="ql-num text-right">{line.quantity} {line.unit}</td>
                  <td className="ql-num text-right">{line.lineBaseBdt}</td>
                  <td className="ql-num text-right">{line.vatBdt}</td>
                  <td className="ql-num text-right">{line.vatClaimableBdt}</td>
                  <td className="ql-num text-right">{line.vatDisallowedBdt}</td>
                  <td className="ql-num text-right font-semibold">{line.costBdt}</td>
                  <td>{taxStateChip(line.taxDecisionState, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </DataTableContainer>
      </SectionCard>

      <SectionCard title={L('Timeline', 'টাইমলাইন')}>
        {document.events.length === 0 ? (
          <EmptyState
            title={L('No events yet', 'এখনো কোনো ইভেন্ট নেই')}
            hint={L('Draft creation and posting events appear here.', 'খসড়া তৈরি ও পোস্টিংয়ের তথ্য এখানে দেখা যাবে।')}
          />
        ) : (
          <ol className="relative ml-2 space-y-3.5 border-l border-ql-border pl-5 text-[13px]">
            {document.events.map((event) => (
              <li key={event.id} className="relative">
                <span className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full bg-ql-accent ring-4 ring-ql-surface" aria-hidden="true" />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ql-ink">{humanizeEnumLabel(event.action, locale)}</span>
                  <span className="ql-num text-[12px] text-ql-ink-muted">{new Date(event.createdAt).toLocaleString()}</span>
                </div>
                <p className="mt-0.5 text-[12px] text-ql-ink-muted">
                  {event.fromStatus ? humanizeEnumLabel(event.fromStatus, locale) : '—'} →{' '}
                  {event.toStatus ? humanizeEnumLabel(event.toStatus, locale) : '—'} · {event.actorName ?? L('System', 'সিস্টেম')}
                  {event.reason ? ` · ${event.reason}` : ''}
                </p>
              </li>
            ))}
          </ol>
        )}
      </SectionCard>

      <InstitutionalVoucherModal
        open={Boolean(voucherOpen && voucherData)}
        onClose={() => setVoucherOpen(false)}
        voucher={voucherData}
        locale={locale}
      />
    </div>
  );
}
