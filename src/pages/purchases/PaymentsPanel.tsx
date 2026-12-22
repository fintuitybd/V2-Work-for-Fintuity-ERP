import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ban, Calculator, CreditCard, Printer, RefreshCw, RotateCcw } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import type {
  OpenBill,
  PaymentPreview,
  PurchasePayment,
  PurchasePaymentApproval,
  PurchasePaymentSummary,
} from '../../purchases/api';
import { purchaseApi } from '../../purchases/api';
import {
  InstitutionalVoucherModal,
  type InstitutionalVoucherData,
} from '../../components/print/InstitutionalVoucherModal';
import { DataTableContainer } from '../../components/ui/DataTable';
import {
  SpreadsheetGrid,
  useSpreadsheetNavigation,
} from '../../components/ui/SpreadsheetGrid';
import { humanizeEnumLabel, toBigIntSafe } from '../../components/ui/WorkstationVisuals';
import { autoAllocateFifo, normalizeNumericPaste } from '../../core/automation/entryAutomation';
import { bdtToPoisha } from '../../core/money';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice } from '../setup/setupUi';
import type { PurchaseRefs } from './purchasesRefs';
import { EmptyState, SectionCard, TERRA_THEAD_ROW_CLASS, capsTrackingClass, formatDate, newKey, thLabelClass } from './purchasesUi';

export async function loadPaymentApprovalEntries(companyId: string, requestId?: string) {
  if (requestId) {
    const { approvalRequest } = await purchaseApi.paymentApproval(companyId, requestId);
    return [approvalRequest];
  }
  const { entries } = await purchaseApi.paymentApprovals(companyId, { status: 'PENDING', limit: 100 });
  return entries;
}

export function PaymentsPanel({
  approvalRequestId,
  paymentId,
  approvalsOnly = false,
  companyId,
  refs,
  seed,
  canPost,
  canReverse,
  canApprove,
  canViewReports,
  onChanged,
}: {
  approvalRequestId?: string;
  paymentId?: string;
  approvalsOnly?: boolean;
  companyId: string;
  refs: PurchaseRefs;
  seed: { partyId: string; documentId: string; key: number } | null;
  canPost: boolean;
  canReverse: boolean;
  canApprove: boolean;
  canViewReports: boolean;
  onChanged: () => void;
}) {
  const { locale } = usePreferences();
  const auth = useAuth();
  const company = auth.activeCompany;
  const suppliers = useMemo(
    () => refs.suppliers.filter((party) => party.type === 'SUPPLIER' || party.type === 'BOTH'),
    [refs.suppliers],
  );
  const [entries, setEntries] = useState<PurchasePaymentSummary[]>([]);
  const [selected, setSelected] = useState<PurchasePayment | null>(null);
  const [printingPayment, setPrintingPayment] = useState<PurchasePayment | null>(null);
  const [openBills, setOpenBills] = useState<OpenBill[]>([]);
  const [partyId, setPartyId] = useState('');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [bankAccountId, setBankAccountId] = useState('');
  const [reference, setReference] = useState('');
  const [attachmentReference, setAttachmentReference] = useState('');
  const [narrationEn, setNarrationEn] = useState('');
  const [approvals, setApprovals] = useState<PurchasePaymentApproval[]>([]);
  const [approvalLoading, setApprovalLoading] = useState(Boolean(approvalRequestId || approvalsOnly));
  const [approvalError, setApprovalError] = useState(false);
  const [approvalReason, setApprovalReason] = useState('');
  const [allocationAmounts, setAllocationAmounts] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<PaymentPreview | null>(null);
  const [cashAmount, setCashAmount] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingBills, setLoadingBills] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reversalOpen, setReversalOpen] = useState(false);
  const [reversalDate, setReversalDate] = useState(new Date().toISOString().slice(0, 10));
  const [reversalReason, setReversalReason] = useState('');

  const loadPayments = useCallback(async () => {
    if (!companyId || approvalRequestId || approvalsOnly || paymentId) return;
    setLoading(true);
    setError(null);
    try {
      const response = await purchaseApi.payments(companyId, { limit: 100 });
      setEntries(response.entries);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, approvalRequestId, approvalsOnly, paymentId]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  const loadApprovals = useCallback(async () => {
    if (!companyId || !canViewReports) return;
    if (approvalRequestId || approvalsOnly) {
      setApprovalLoading(true);
      setApprovalError(false);
    }
    try {
      setApprovals(await loadPaymentApprovalEntries(companyId, approvalRequestId));
    } catch (caught) {
      if (approvalRequestId || approvalsOnly) setApprovalError(true);
      else setError(apiErrorMessage(caught));
    } finally {
      if (approvalRequestId || approvalsOnly) setApprovalLoading(false);
    }
  }, [companyId, canViewReports, approvalRequestId, approvalsOnly]);

  useEffect(() => {
    void loadApprovals();
  }, [loadApprovals]);

  const loadOpenBills = useCallback(
    async (supplierId: string) => {
      if (!companyId || !supplierId) {
        setOpenBills([]);
        return;
      }
      setLoadingBills(true);
      setError(null);
      try {
        const response = await purchaseApi.openBills(companyId, supplierId, paymentDate);
        setOpenBills(response.bills);
        // Never pre-fill every open bill: the user must choose the amount to allocate to each bill.
        setAllocationAmounts({});
      } catch (caught) {
        setError(apiErrorMessage(caught));
      } finally {
        setLoadingBills(false);
      }
    },
    [companyId, paymentDate],
  );

  useEffect(() => {
    if (!seed) return;
    setPartyId(seed.partyId);
    setSelected(null);
    setPreview(null);
  }, [seed]);

  useEffect(() => {
    if (!partyId) {
      setOpenBills([]);
      return;
    }
    void loadOpenBills(partyId);
  }, [partyId, loadOpenBills]);

  useEffect(() => {
    setPreview(null);
    setCashAmount('');
  }, [partyId, paymentDate, allocationAmounts]);

  const [fifoBudgetBdt, setFifoBudgetBdt] = useState('');

  const formatPoishaInput = (poisha: bigint): string => {
    const whole = poisha / 100n;
    const rem = poisha % 100n;
    return `${whole}.${rem.toString().padStart(2, '0')}`;
  };

  const handleAutoAllocateFifo = (budgetOverrideBdt?: string) => {
    if (openBills.length === 0) return;
    const rawBudget = (budgetOverrideBdt ?? fifoBudgetBdt).trim();
    const budgetPoisha = rawBudget ? bdtToPoisha(rawBudget) : null;
    const sorted = [...openBills].sort(
      (a, b) => a.dueDate.localeCompare(b.dueDate) || a.docDate.localeCompare(b.docDate),
    );
    const allocatedMap = autoAllocateFifo(
      sorted.map((bill) => ({ id: bill.documentId, outstandingPoisha: bill.outstandingPoisha })),
      budgetPoisha && budgetPoisha > 0n ? budgetPoisha : null,
    );
    const next: Record<string, string> = {};
    for (const bill of openBills) {
      const alloc = allocatedMap[bill.documentId] ?? 0n;
      if (alloc > 0n) {
        next[bill.documentId] = formatPoishaInput(alloc);
      }
    }
    setAllocationAmounts(next);
  };

  const billAllocNav = useSpreadsheetNavigation({
    rowCount: openBills.length,
  });

  const selectedAllocations = () =>
    Object.entries(allocationAmounts)
      .filter(([, amount]) => amount.trim() !== '' && Number(amount) > 0)
      .map(([documentId, amount]) => ({ documentId, amount }));

  const calculate = async () => {
    setError(null);
    setNotice(null);
    setPreview(null);
    const allocations = selectedAllocations();
    if (!partyId || allocations.length === 0) {
      setError('Choose a supplier and at least one open bill with a positive allocation.');
      return;
    }
    setBusy(true);
    try {
      const response = await purchaseApi.previewPayment(companyId, {
        paymentDate,
        partyId,
        allocations,
      });
      setPreview(response.preview);
      setCashAmount(response.preview.totalCashBdt);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const post = async () => {
    if (!preview) {
      setError('Calculate the withholding and cash amount before posting.');
      return;
    }
    if (!bankAccountId) {
      setError('Choose the bank or cash account.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await purchaseApi.postPayment(
        companyId,
        {
          paymentDate,
          partyId,
          bankAccountId,
          amount: cashAmount,
          reference: reference.trim() || null,
          attachmentReference: attachmentReference.trim() || null,
          narrationEn: narrationEn.trim() || null,
          allocations: selectedAllocations(),
        },
        newKey('purchase-payment'),
      );
      if (result.approvalRequest) {
        setNotice(
          `This payment is at or above the company payment approval threshold. Request ${result.approvalRequest.id.slice(0, 8)} is pending; a different controller must approve it before it is posted.`,
        );
        setPreview(null);
        setCashAmount('');
        setReference('');
        setAttachmentReference('');
        setNarrationEn('');
        await loadApprovals();
        onChanged();
        return;
      }
      setSelected(result.payment ?? null);
      setNotice('Supplier payment posted. AP allocations and withholding liabilities were created together.');
      setPreview(null);
      setCashAmount('');
      setReference('');
      setAttachmentReference('');
      setNarrationEn('');
      await loadPayments();
      await loadOpenBills(partyId);
      await loadApprovals();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const openPayment = useCallback(async (id: string) => {
    setError(null);
    setNotice(null);
    try {
      const response = await purchaseApi.payment(companyId, id);
      setSelected(response.payment);
      setReversalOpen(false);
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
    } finally {
      setLoading(false);
    }
  }, [companyId, locale]);

  useEffect(() => {
    if (paymentId) void openPayment(paymentId);
  }, [openPayment, paymentId]);

  const printPaymentSummary = async (summary: PurchasePaymentSummary, ev: React.MouseEvent) => {
    ev.stopPropagation();
    setError(null);
    try {
      const response = await purchaseApi.payment(companyId, summary.id);
      setSelected(response.payment);
      setPrintingPayment(response.payment);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    }
  };

  const paymentVoucherData = useMemo<InstitutionalVoucherData | null>(() => {
    if (!printingPayment) return null;
    const allocatedP = toBigIntSafe(printingPayment.allocatedPoisha);
    const cashP = toBigIntSafe(printingPayment.amountPoisha);
    const vdsP = toBigIntSafe(printingPayment.vdsPoisha);
    const tdsP = toBigIntSafe(printingPayment.tdsPoisha);

    return {
      kind: 'PAYMENT_VOUCHER',
      companyName: company?.legalName ?? 'Bangladesh Statutory Entity',
      companyBin: company?.bin ?? null,
      companyTin: company?.tin ?? null,
      voucherNo: printingPayment.paymentNumber,
      statutorySerial: printingPayment.reference ?? printingPayment.paymentNumber,
      date: printingPayment.paymentDate,
      status: printingPayment.status,
      counterpartyName: printingPayment.partyNameEn,
      paymentMethod: `${printingPayment.bankAccountName} (${printingPayment.bankKind})`,
      bankReference: printingPayment.reference,
      narration:
        printingPayment.narrationEn ??
        `Supplier payment ${printingPayment.paymentNumber} to ${printingPayment.partyNameEn}`,
      metadata: [
        {
          labelEn: 'Journal Voucher',
          labelBn: 'জার্নাল ভাউচার',
          value: printingPayment.journalNumber ?? '—',
        },
        {
          labelEn: 'Approved By',
          labelBn: 'অনুমোদনকারী',
          value: printingPayment.approvedByName ?? 'Direct Posting',
        },
        {
          labelEn: 'Economic Code',
          labelBn: 'অর্থনৈতিক কোড',
          value: '1/1141/0010/0311',
        },
      ],
      lines: printingPayment.allocations.map((alloc, idx) => ({
        lineNo: idx + 1,
        code: alloc.documentNo ?? alloc.supplierInvoiceNo,
        description: `AP Bill ${alloc.documentNo ?? alloc.supplierInvoiceNo} (Due ${alloc.dueDate})`,
        unit: 'BILL',
        quantity: '1',
        unitPricePoisha: alloc.amountPoisha,
        basePoisha: alloc.basePoisha,
        vatPoisha: alloc.vdsPoisha,
        withholdingPoisha: toBigIntSafe(alloc.vdsPoisha) + toBigIntSafe(alloc.tdsPoisha),
        totalPoisha: alloc.amountPoisha,
      })),
      glLines: [
        {
          accountCode: '2110',
          accountName: `Accounts Payable — ${printingPayment.partyNameEn}`,
          memo: `Payment ${printingPayment.paymentNumber}`,
          debitPoisha: allocatedP,
          creditPoisha: 0n,
        },
        {
          accountCode: printingPayment.glAccountCode || '1120',
          accountName: printingPayment.bankAccountName,
          memo: printingPayment.reference ?? 'Net Cash Disbursement',
          debitPoisha: 0n,
          creditPoisha: cashP,
        },
        ...(vdsP > 0n
          ? [
              {
                accountCode: '2145',
                accountName: 'VDS Payable at Source (Mushak 6.6)',
                memo: 'VAT Act 2012 Withholding',
                debitPoisha: 0n,
                creditPoisha: vdsP,
              },
            ]
          : []),
        ...(tdsP > 0n
          ? [
              {
                accountCode: '2155',
                accountName: 'TDS Payable at Source (ITA 2023)',
                memo: 'Sec 88-92 Withholding',
                debitPoisha: 0n,
                creditPoisha: tdsP,
              },
            ]
          : []),
      ],
      totals: {
        subtotalPoisha: allocatedP,
        vatPoisha: 0n,
        withholdingPoisha: vdsP + tdsP,
        netPayablePoisha: cashP,
        totalPoisha: allocatedP,
      },
      totalPoisha: cashP,
      preparedBy: printingPayment.createdByName,
      approvedBy: printingPayment.approvedByName ?? printingPayment.createdByName,
    };
  }, [company, printingPayment]);

  const reverse = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await purchaseApi.reversePayment(companyId, selected.id, reversalDate, reversalReason);
      setSelected(response.payment);
      setReversalOpen(false);
      setReversalReason('');
      setNotice('Payment reversed. The AP open item is restored and the withholding liabilities are reversed.');
      await loadPayments();
      if (partyId) await loadOpenBills(partyId);
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const approve = async (request: PurchasePaymentApproval) => {
    if (approvalReason.trim().length < 3) {
      setError('Enter an approval reason of at least 3 characters.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await purchaseApi.approvePayment(companyId, request.id, approvalReason.trim());
      setSelected(response.payment);
      setApprovalReason('');
      setNotice(`Payment ${response.payment.paymentNumber} approved and posted. AP and withholding were updated together.`);
      await Promise.all([loadPayments(), loadApprovals(), loadOpenBills(partyId)]);
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const reject = async (request: PurchasePaymentApproval) => {
    if (approvalReason.trim().length < 3) {
      setError('Enter a rejection reason of at least 3 characters.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await purchaseApi.rejectPayment(companyId, request.id, approvalReason.trim());
      setApprovalReason('');
      setNotice('Payment approval request rejected. No payment or withholding was posted.');
      await loadApprovals();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const bankRequired = ['BANK', 'MFS', 'CHEQUE'].includes(
    refs.bankAccounts.find((account) => account.id === bankAccountId)?.kind ?? '',
  );

  const approvalPanel = canViewReports ? (
    <SectionCard
      title={approvalRequestId
        ? localized(locale, 'Payment approval request', 'পরিশোধ অনুমোদনের অনুরোধ')
        : localized(locale, 'Payment approvals', 'পরিশোধ অনুমোদন')}
      action={
        <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => void loadApprovals()} disabled={approvalLoading}>
          <RefreshCw size={15} /> {approvalError ? localized(locale, 'Retry', 'আবার চেষ্টা করুন') : localized(locale, 'Refresh', 'রিফ্রেশ')}
        </button>
      }
    >
      <Notice
        message={localized(
          locale,
          'Payments at or above your approval threshold route to a second reviewer or controller before posting, keeping high-value disbursements dual-controlled.',
          'অনুমোদন সীমার সমান বা বেশি পরিশোধ পোস্ট হওয়ার আগে দ্বিতীয় নিরীক্ষকের অনুমোদনের জন্য পাঠানো হয়, যাতে উচ্চ-মূল্যের পরিশোধ নিরাপদ থাকে।',
        )}
        tone="info"
      />
      <label className="mt-3 block max-w-xl">
        <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
          {localized(locale, 'Approval or rejection reason', 'অনুমোদন বা বাতিলের কারণ')}
        </span>
        <input
          className={INPUT_CLASS}
          value={approvalReason}
          maxLength={500}
          onChange={(event) => setApprovalReason(event.target.value)}
          placeholder={localized(locale, 'At least 3 characters', 'ন্যূনতম ৩ অক্ষর')}
        />
      </label>
      <div className="mt-4">
        {approvalLoading ? (
          <div aria-busy="true" aria-label={localized(locale, 'Loading payment approval', 'পরিশোধ অনুমোদন লোড হচ্ছে')}>
            <div className="ql-skeleton h-10 w-full" aria-hidden="true" />
          </div>
        ) : approvalError ? (
          <ErrorBanner message={localized(locale, 'The payment approval could not be loaded.', 'পরিশোধ অনুমোদন লোড করা যায়নি।')} />
        ) : approvals.length === 0 ? (
          <EmptyState
            title={localized(locale, 'No pending payment approvals', 'অপেক্ষমান অনুমোদন নেই')}
            hint={localized(locale, 'High-value payments waiting for a different controller appear here.', 'ভিন্ন কন্ট্রোলারের অনুমোদনের অপেক্ষায় থাকা উচ্চ-মূল্যের পরিশোধ এখানে দেখা যায়।')}
          />
        ) : (
          <DataTableContainer>
            <table className="ql-table w-full min-w-[1000px] text-left text-[13px]">
              <caption className="sr-only">
                  {approvalRequestId
                    ? localized(locale, 'Payment approval request', 'পরিশোধ অনুমোদনের অনুরোধ')
                    : localized(locale, 'Pending payment approvals', 'অপেক্ষমান পরিশোধ অনুমোদন তালিকা')}
                </caption>
              <thead>
                <tr className={TERRA_THEAD_ROW_CLASS}>
                  <th scope="col" className={thLabelClass(locale)}>{localized(locale, 'Requested by', 'অনুরোধকারী')}</th>
                  <th scope="col" className={thLabelClass(locale)}>{localized(locale, 'Supplier', 'সরবরাহকারী')}</th>
                  <th scope="col" className={thLabelClass(locale)}>{localized(locale, 'Date', 'তারিখ')}</th>
                  <th scope="col" className={thLabelClass(locale, 'right')}>{localized(locale, 'Cash', 'নগদ')}</th>
                  <th scope="col" className={thLabelClass(locale, 'right')}>{localized(locale, 'VDS', 'ভিডিএস')}</th>
                  <th scope="col" className={thLabelClass(locale, 'right')}>{localized(locale, 'TDS', 'টিডিএস')}</th>
                  <th scope="col" className={thLabelClass(locale, 'right')}>{localized(locale, 'AP allocation', 'প্রদেয় বরাদ্দ')}</th>
                  <th scope="col" className={thLabelClass(locale)}>{localized(locale, 'Reference', 'রেফারেন্স')}</th>
                  <th scope="col" className="!bg-transparent"><span className="sr-only">{localized(locale, 'Actions', 'কার্যক্রম')}</span></th>
                </tr>
              </thead>
              <tbody>
                {approvals.map((approval) => (
                  <tr key={approval.id} className="hover:bg-[#FAFBF9] dark:hover:bg-ql-surface-muted/50">
                    <td className="text-ql-ink-muted">
                      {approval.requestedByName}
                      <span className="block text-[12px] text-ql-ink-muted">{formatDate(approval.requestedAt.slice(0, 10))}</span>
                    </td>
                    <td className="font-medium text-ql-ink">
                        {approval.partyNameEn}
                        {approvalRequestId ? (
                          <span className="block text-[12px] text-ql-ink-muted">{humanizeEnumLabel(approval.status, locale)}</span>
                        ) : null}
                      </td>
                    <td className="whitespace-nowrap text-ql-ink-muted">{formatDate(approval.paymentDate)}</td>
                    <td className="ql-num text-right font-medium text-ql-ink">{approval.amountBdt}</td>
                    <td className="ql-num text-right">{approval.vdsBdt}</td>
                    <td className="ql-num text-right">{approval.tdsBdt}</td>
                    <td className="ql-num text-right">{approval.allocatedBdt}</td>
                    <td className="ql-num text-ql-ink-muted">{approval.reference ?? '—'}</td>
                    <td>
                      <div className="flex flex-wrap justify-end gap-1">
                        <button
                          type="button"
                          className="ql-btn ql-btn-primary min-h-10 text-[12px]"
                          disabled={!canApprove || approval.status !== 'PENDING' || busy || approvalReason.trim().length < 3}
                          onClick={() => void approve(approval)}
                        >
                          {localized(locale, 'Approve', 'অনুমোদন')}
                        </button>
                        <button
                          type="button"
                          className="ql-btn ql-btn-ghost min-h-10 text-[12px] text-ql-danger"
                          disabled={!canApprove || approval.status !== 'PENDING' || busy || approvalReason.trim().length < 3}
                          onClick={() => void reject(approval)}
                        >
                          {localized(locale, 'Reject', 'বাতিল')}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTableContainer>
        )}
      </div>
    </SectionCard>
  ) : null;

  if (approvalRequestId || approvalsOnly) {
    return (
      <div className="space-y-3">
        {approvalRequestId && <Link to="/app/purchases/approvals" className="ql-btn ql-btn-secondary ql-btn-sm">
          {localized(locale, 'All payment approvals', 'সব পরিশোধ অনুমোদন')}
        </Link>}
        {error ? <ErrorBanner message={error} /> : null}
        {notice ? <Notice message={notice} tone="success" /> : null}
        {approvalPanel ?? <Notice message={localized(locale, 'Your role cannot view payment approvals.', 'আপনার ভূমিকা থেকে পরিশোধ অনুমোদন দেখা যায় না।')} tone="warning" />}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title={localized(locale, 'Supplier payments', 'সরবরাহকারী পরিশোধ')}
        action={
          <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => void (paymentId ? openPayment(paymentId) : loadPayments())}>
            <RefreshCw size={15} /> {localized(locale, 'Refresh', 'রিফ্রেশ')}
          </button>
        }
      >
        {error ? <ErrorBanner message={error} /> : null}
        {notice ? <div className="mt-3"><Notice message={notice} tone="success" /></div> : null}
        <div className="mt-4">
          {loading ? (
            <div className="space-y-3 py-6" aria-busy="true" aria-label={localized(locale, 'Loading payments…', 'পরিশোধ লোড হচ্ছে…')}>
              <div className="ql-skeleton h-10 w-full" />
              <div className="ql-skeleton h-10 w-full" />
              <div className="ql-skeleton h-10 w-3/4" />
            </div>
          ) : paymentId ? (
            <Link to="/app/purchases/payments" className="ql-btn ql-btn-secondary">{localized(locale, 'All supplier payments', 'সব সরবরাহকারী পরিশোধ')}</Link>
          ) : entries.length === 0 ? (
            <EmptyState
              title={localized(locale, 'No supplier payments', 'কোনো সরবরাহকারী পরিশোধ নেই')}
              hint={localized(locale, 'Allocate a payment to one or more posted supplier bills below.', 'নিচে এক বা একাধিক পোস্টকৃত বিলে পরিশোধ বরাদ্দ করুন।')}
            />
          ) : (
            <DataTableContainer>
              <table className="ql-table w-full min-w-[850px] text-left text-[13px]">
                <caption className="sr-only">{localized(locale, 'Supplier payments', 'সরবরাহকারী পরিশোধ তালিকা')}</caption>
                <thead>
                  <tr className={TERRA_THEAD_ROW_CLASS}>
                    <th scope="col" className={thLabelClass(locale)}>{localized(locale, 'Payment', 'পরিশোধ')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{localized(locale, 'Supplier', 'সরবরাহকারী')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{localized(locale, 'Date', 'তারিখ')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{localized(locale, 'Bank / cash', 'ব্যাংক / নগদ')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{localized(locale, 'Cash BDT', 'নগদ (টাকা)')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{localized(locale, 'AP allocation', 'প্রদেয় বরাদ্দ')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{localized(locale, 'Reference', 'রেফারেন্স')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{localized(locale, 'Status', 'অবস্থা')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{localized(locale, 'Voucher', 'ভাউচার')}</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr
                      key={entry.id}
                      tabIndex={0}
                      onClick={() => void openPayment(entry.id)}
                      onKeyDown={(event) => {
                        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                          event.preventDefault();
                          void openPayment(entry.id);
                        }
                      }}
                      className="cursor-pointer transition-colors hover:bg-[#FAFBF9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus dark:hover:bg-ql-surface-muted/50"
                    >
                      <td className="font-semibold text-ql-ink">
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            void openPayment(entry.id);
                          }}
                          className="ql-num rounded font-semibold text-ql-brand hover:text-ql-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                        >
                          {entry.paymentNumber}
                        </button>
                      </td>
                      <td className="font-medium text-ql-ink">{entry.partyNameEn}</td>
                      <td className="whitespace-nowrap text-ql-ink-muted">{formatDate(entry.paymentDate)}</td>
                      <td className="text-ql-ink-muted">{entry.bankName}</td>
                      <td className="ql-num text-right font-medium text-ql-ink">{entry.amountBdt}</td>
                      <td className="ql-num text-right">{entry.allocatedBdt}</td>
                      <td className="ql-num text-ql-ink-muted">{entry.reference ?? '—'}</td>
                      <td>
                        <span
                          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[12px] font-semibold leading-4 ${
                            entry.status === 'POSTED'
                              ? 'border-ql-accent/25 bg-ql-accent-soft text-ql-accent'
                              : 'border-ql-danger/25 bg-ql-danger-soft text-ql-danger'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                              entry.status === 'POSTED' ? 'bg-ql-accent' : 'bg-ql-danger'
                            }`}
                            aria-hidden="true"
                          />
                          {entry.status === 'POSTED' ? localized(locale, 'Posted', 'পোস্টকৃত') : localized(locale, 'Reversed', 'রিভার্সকৃত')}
                        </span>
                      </td>
                      <td className="text-right">
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            void printPaymentSummary(entry, ev);
                          }}
                          className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12px]"
                        >
                          <Printer size={13} /> {localized(locale, 'Print Payment Voucher', 'পেমেন্ট ভাউচার প্রিন্ট')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTableContainer>
          )}
        </div>
      </SectionCard>

      {selected ? (
        <SectionCard
          title={`${localized(locale, 'Payment', 'পরিশোধ')} ${selected.paymentNumber}`}
          action={
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="ql-btn ql-btn-secondary min-h-10 text-[13px]"
                onClick={() => setPrintingPayment(selected)}
                data-testid="print-payment-voucher-btn"
              >
                <Printer size={15} /> {localized(locale, 'Print Payment Voucher', 'পেমেন্ট ভাউচার প্রিন্ট')}
              </button>
              <button type="button" className="ql-btn ql-btn-ghost min-h-10 text-[13px]" onClick={() => setSelected(null)}>
                {localized(locale, 'Close detail', 'বিস্তারিত বন্ধ করুন')}
              </button>
              {canReverse && selected.status === 'POSTED' ? (
                <button type="button" className="ql-btn ql-btn-ghost min-h-10 text-[13px] text-ql-danger" onClick={() => setReversalOpen(true)}>
                  <RotateCcw size={15} /> {localized(locale, 'Reverse', 'রিভার্স')}
                </button>
              ) : null}
            </div>
          }
        >
          <dl className="grid gap-px overflow-hidden rounded-xl border border-ql-border bg-ql-border text-[13px] sm:grid-cols-2 xl:grid-cols-5">
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{localized(locale, 'Supplier', 'সরবরাহকারী')}</dt><dd className="mt-0.5 font-semibold text-ql-ink">{selected.partyNameEn}</dd></div>
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{localized(locale, 'Date', 'তারিখ')}</dt><dd className="mt-0.5 text-ql-ink">{formatDate(selected.paymentDate)}</dd></div>
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{localized(locale, 'Cash paid', 'নগদ পরিশোধ')}</dt><dd className="ql-num mt-0.5 font-semibold text-ql-ink">{selected.amountBdt}</dd></div>
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{localized(locale, 'AP allocation', 'প্রদেয় বরাদ্দ')}</dt><dd className="ql-num mt-0.5 font-semibold text-ql-accent">{selected.allocatedBdt}</dd></div>
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{localized(locale, 'Status', 'অবস্থা')}</dt><dd className="mt-0.5"><span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-semibold ${selected.status === 'POSTED' ? 'border-ql-accent/25 bg-ql-accent-soft text-ql-accent' : 'border-ql-danger/25 bg-ql-danger-soft text-ql-danger'}`}><span className={`h-1.5 w-1.5 rounded-full ${selected.status === 'POSTED' ? 'bg-ql-accent' : 'bg-ql-danger'}`} aria-hidden="true" />{humanizeEnumLabel(selected.status, locale)}</span></dd></div>
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{localized(locale, 'VDS', 'ভিডিএস')}</dt><dd className="ql-num mt-0.5 text-ql-ink">{selected.vdsBdt}</dd></div>
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{localized(locale, 'TDS', 'টিডিএস')}</dt><dd className="ql-num mt-0.5 text-ql-ink">{selected.tdsBdt}</dd></div>
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{localized(locale, 'Journal', 'জার্নাল')}</dt><dd className="ql-num mt-0.5 text-ql-ink">{selected.journalNumber ?? '—'}</dd></div>
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{localized(locale, 'Approved by', 'অনুমোদনকারী')}</dt><dd className="mt-0.5 text-ql-ink">{selected.approvedByName ?? localized(locale, 'Direct posting', 'সরাসরি পোস্টিং')}</dd></div>
            <div className="bg-ql-surface px-4 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{localized(locale, 'Attachment', 'সংযুক্তি')}</dt><dd className="mt-0.5 break-all text-ql-ink">{selected.attachmentReference ?? '—'}</dd></div>
          </dl>

          {reversalOpen ? (
            <div className="mt-4 rounded-xl border border-ql-danger/35 bg-ql-danger-soft p-4 text-[13px] text-ql-danger">
              <p className="font-semibold">{localized(locale, 'Reverse this payment?', 'এই পরিশোধটি রিভার্স করবেন?')}</p>
              <p className="mt-1">
                {localized(
                  locale,
                  'The AP open item reopens and the linked VDS/TDS liabilities are reversed. A second reversal is rejected.',
                  'প্রদেয় বকেয়া আবার সক্রিয় হবে এবং সম্পর্কিত ভিডিএস/টিডিএস দায় রিভার্স হবে। দ্বিতীয়বার রিভার্সাল অনুমোদিত নয়।',
                )}
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-[12px] font-semibold">{localized(locale, 'Reversal date', 'রিভার্সাল তারিখ')}</span>
                  <input type="date" className={INPUT_CLASS} value={reversalDate} onChange={(event) => setReversalDate(event.target.value)} />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[12px] font-semibold">{localized(locale, 'Reason (required)', 'কারণ (আবশ্যক)')}</span>
                  <input className={INPUT_CLASS} placeholder={localized(locale, 'Reason (required)', 'কারণ (আবশ্যক)')} value={reversalReason} onChange={(event) => setReversalReason(event.target.value)} />
                </label>
              </div>
              <div className="mt-3 flex gap-2">
                <button type="button" className="ql-btn ql-btn-danger min-h-11 text-[13px]" disabled={busy || reversalReason.trim().length < 3} onClick={() => void reverse()}>
                  <Ban size={15} /> {localized(locale, 'Post linked reversal', 'রিভার্সাল পোস্ট করুন')}
                </button>
                <button type="button" className="ql-btn ql-btn-ghost min-h-11 text-[13px]" onClick={() => setReversalOpen(false)}>
                  {localized(locale, 'Cancel', 'বাতিল')}
                </button>
              </div>
            </div>
          ) : null}

          <div className="mt-4">
            <DataTableContainer>
              <table className="ql-table w-full min-w-[750px] text-left text-[13px]">
                <caption className="sr-only">{localized(locale, 'Payment allocations', 'পরিশোধ বরাদ্দের বিবরণ')}</caption>
                <thead>
                  <tr className={TERRA_THEAD_ROW_CLASS}>
                    <th scope="col" className={thLabelClass(locale)}>{localized(locale, 'Bill', 'বিল')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{localized(locale, 'Supplier invoice', 'সরবরাহকারী চালান')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{localized(locale, 'Allocated', 'বরাদ্দকৃত')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{localized(locale, 'Taxable base', 'করযোগ্য মূল্য')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{localized(locale, 'VDS', 'ভিডিএস')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{localized(locale, 'TDS', 'টিডিএস')}</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.allocations.map((allocation) => (
                    <tr key={allocation.id} className="hover:bg-[#FAFBF9] dark:hover:bg-ql-surface-muted/50">
                      <td className="ql-num font-medium text-ql-ink">{allocation.documentNo ?? '—'}</td>
                      <td className="ql-num text-ql-ink-muted">{allocation.supplierInvoiceNo}</td>
                      <td className="ql-num text-right font-medium text-ql-ink">{allocation.amountBdt}</td>
                      <td className="ql-num text-right">{allocation.baseBdt}</td>
                      <td className="ql-num text-right">{allocation.vdsBdt}</td>
                      <td className="ql-num text-right">{allocation.tdsBdt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTableContainer>
          </div>
        </SectionCard>
      ) : null}

      {approvalPanel}

      <SectionCard title={localized(locale, 'New supplier payment', 'নতুন সরবরাহকারী পরিশোধ')}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label={localized(locale, 'Supplier', 'সরবরাহকারী')} required>
            <select
              className={INPUT_CLASS}
              value={partyId}
              onChange={(event) => setPartyId(event.target.value)}
            >
              <option value="">{localized(locale, 'Choose supplier', 'সরবরাহকারী নির্বাচন করুন')}</option>
              {suppliers.map((party) => (
                <option key={party.id} value={party.id}>{party.code} — {party.nameEn}</option>
              ))}
            </select>
          </Field>
          <Field label={localized(locale, 'Payment date', 'পরিশোধের তারিখ')} required>
            <input type="date" className={INPUT_CLASS} value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} />
          </Field>
          <Field label={localized(locale, 'Bank / cash account', 'ব্যাংক / নগদ হিসাব')} required>
            <select className={INPUT_CLASS} value={bankAccountId} onChange={(event) => setBankAccountId(event.target.value)}>
              <option value="">{localized(locale, 'Choose account', 'হিসাব নির্বাচন করুন')}</option>
              {refs.bankAccounts.filter((account) => account.status === 'ACTIVE').map((account) => (
                <option key={account.id} value={account.id}>{account.name} — {account.kind} — {account.glAccountCode}</option>
              ))}
            </select>
          </Field>
          <Field
            label={`${localized(locale, 'Bank reference', 'ব্যাংক রেফারেন্স')}${bankRequired ? localized(locale, ' (required)', ' (আবশ্যক)') : ''}`}
            hint={localized(locale, 'A duplicate posted bank reference is blocked.', 'একই ব্যাংক রেফারেন্স দুবার পোস্ট করা যাবে না।')}
          >
            <input className={INPUT_CLASS} value={reference} onChange={(event) => setReference(event.target.value)} />
          </Field>
          <Field
            label={localized(locale, 'Attachment reference', 'সংযুক্তি রেফারেন্স')}
            hint={localized(
              locale,
              'Optional bank slip, cheque copy, or voucher file number.',
              'ঐচ্ছিক ব্যাংক স্লিপ, চেক কপি বা ভাউচার নম্বর।',
            )}
          >
            <input
              className={INPUT_CLASS}
              value={attachmentReference}
              maxLength={500}
              onChange={(event) => setAttachmentReference(event.target.value)}
            />
          </Field>
          <Field label={localized(locale, 'Narration', 'বিবরণ')}>
            <input className={INPUT_CLASS} value={narrationEn} onChange={(event) => setNarrationEn(event.target.value)} />
          </Field>
        </div>

        {loadingBills ? (
          <div className="mt-4 space-y-2" aria-busy="true" aria-label={localized(locale, 'Loading open bills…', 'বকেয়া বিল লোড হচ্ছে…')}>
            <div className="ql-skeleton h-9 w-full" />
            <div className="ql-skeleton h-9 w-5/6" />
          </div>
        ) : null}
        {partyId && !loadingBills && openBills.length === 0 ? (
          <p className="mt-4 text-[13px] text-ql-ink-muted">
            {localized(locale, 'This supplier has no open posted bills.', 'এই সরবরাহকারীর কোনো বকেয়া পোস্টকৃত বিল নেই।')}
          </p>
        ) : null}

        {openBills.length > 0 ? (
          <SpreadsheetGrid
            locale={locale}
            containerRef={billAllocNav.containerRef}
            className="mt-4"
            title={localized(locale, 'Bill Allocation Sheet (Oldest Due First)', 'বিল বরাদ্দ শিট (প্রাচীন বকেয়া আগে)')}
            pasteHint={localized(
              locale,
              'Enter a budget and click Auto-Allocate FIFO, or click Fill per row · Arrow Up/Down navigates',
              'বাজেট লিখে স্বয়ংক্রিয় এফআইএফও দিন বা সারি অনুযায়ী পূর্ণ চাপুন · Arrow Up/Down নেভিগেট করে',
            )}
            toolbarRight={
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  inputMode="decimal"
                  value={fifoBudgetBdt}
                  onChange={(e) => setFifoBudgetBdt(normalizeNumericPaste(e.target.value))}
                  placeholder={localized(locale, 'Target budget BDT (optional)', 'টার্গেট টাকা (ঐচ্ছিক)')}
                  className="ql-input ql-num min-h-8 w-44 text-[12px]"
                  aria-label={localized(locale, 'Target FIFO budget in BDT', 'টার্গেট বাজেট')}
                />
                <button
                  type="button"
                  onClick={() => handleAutoAllocateFifo()}
                  className="ql-btn ql-btn-secondary ql-btn-sm"
                >
                  {fifoBudgetBdt.trim()
                    ? localized(locale, 'Auto-Allocate FIFO', 'স্বয়ংক্রিয় এফআইএফও বরাদ্দ')
                    : localized(locale, 'Fill All Open Bills', 'সকল বকেয়া পূর্ণ করুন')}
                </button>
              </div>
            }
          >
            <table className="ql-sheet w-full min-w-[880px] text-left text-[13px]">
              <caption className="sr-only">{localized(locale, 'Open supplier bills for allocation', 'পরিশোধ বরাদ্দের জন্য বকেয়া বিল')}</caption>
              <thead>
                <tr>
                  <th scope="col" className="w-9 text-center">#</th>
                  <th scope="col">{localized(locale, 'Bill', 'বিল')}</th>
                  <th scope="col" className="w-28">{localized(locale, 'Due', 'পরিশোধের শেষ তারিখ')}</th>
                  <th scope="col" className="w-32 text-right">{localized(locale, 'Outstanding', 'বকেয়া')}</th>
                  <th scope="col" className="w-36 text-right">{localized(locale, 'Est. withholding', 'আনুমানিক উৎসে কর')}</th>
                  <th scope="col" className="w-40 text-right">{localized(locale, 'Allocate BDT', 'বরাদ্দ (টাকা)')}</th>
                  <th scope="col" className="w-20 text-center">{localized(locale, 'Quick', 'দ্রুত')}</th>
                </tr>
              </thead>
              <tbody>
                {openBills.map((bill, idx) => (
                  <tr key={bill.documentId}>
                    <td className="ql-sheet-rownum">{idx + 1}</td>
                    <td className="ql-sheet-cell-pad">
                      <p className="ql-num font-semibold text-ql-ink">{bill.documentNo ?? '—'}</p>
                      <p className="text-[12px] text-ql-ink-muted">{bill.supplierInvoiceNo} · {humanizeEnumLabel(bill.docType, locale)}</p>
                    </td>
                    <td className="ql-sheet-cell-pad text-ql-ink-muted">{formatDate(bill.dueDate)}</td>
                    <td className="ql-sheet-cell-pad ql-num text-right font-medium text-ql-ink">{bill.outstandingBdt}</td>
                    <td className="ql-sheet-cell-pad ql-num text-right text-ql-ink-muted">{bill.expectedWithholdingBdt}</td>
                    <td>
                      <input
                        className="ql-sheet-input ql-num text-right"
                        inputMode="decimal"
                        placeholder="0.00"
                        data-sheet-row={idx}
                        data-sheet-col="alloc"
                        onKeyDown={(e) => billAllocNav.handleCellKeyDown(idx, 'alloc', e)}
                        aria-label={`${localized(locale, 'Allocate BDT for', 'বরাদ্দ করুন')} ${bill.documentNo ?? bill.supplierInvoiceNo}`}
                        value={allocationAmounts[bill.documentId] ?? ''}
                        onChange={(event) =>
                          setAllocationAmounts((current) => ({
                            ...current,
                            [bill.documentId]: normalizeNumericPaste(event.target.value),
                          }))
                        }
                      />
                    </td>
                    <td className="text-center">
                      <button
                        type="button"
                        onClick={() =>
                          setAllocationAmounts((current) => ({
                            ...current,
                            [bill.documentId]: bill.outstandingBdt,
                          }))
                        }
                        className="ql-btn ql-btn-ghost px-2 py-1 text-[12px]"
                        title={localized(locale, 'Fill full open bill amount', 'সম্পূর্ণ বকেয়া বসান')}
                      >
                        {localized(locale, 'Fill', 'পূর্ণ')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SpreadsheetGrid>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" disabled={busy} onClick={() => void calculate()}>
            <Calculator size={15} /> {busy ? localized(locale, 'Calculating…', 'হিসাব হচ্ছে…') : localized(locale, 'Calculate withholding & cash', 'উৎসে কর ও নগদ হিসাব করুন')}
          </button>
          {preview ? (
            <span className="ql-num text-[13px] text-ql-ink-muted">
              {localized(locale, 'Allocated', 'বরাদ্দ')} {preview.totalAllocationBdt} · {localized(locale, 'VDS', 'ভিডিএস')} {preview.totalVdsBdt} · {localized(locale, 'TDS', 'টিডিএস')} {preview.totalTdsBdt} · {localized(locale, 'cash', 'নগদ')} {preview.totalCashBdt}
            </span>
          ) : null}
        </div>

        {preview ? (
          <div className="ql-card mt-4 border border-ql-border bg-ql-surface p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ql-border pb-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`text-[12px] font-bold text-ql-ink-muted ${capsTrackingClass(locale)}`}>
                  {localized(locale, 'Statutory Split Breakdown (Settlement & Withholding)', 'বিধিবদ্ধ বিভাজন (নিষ্পত্তি ও উৎসে কর)')}
                </span>
                {(() => {
                  const supplier = suppliers.find((s) => s.id === partyId);
                  const hasTin = supplier?.tin && /^\d{12}$/.test(supplier.tin.trim());
                  return !hasTin && BigInt(preview.totalTdsPoisha) > 0n ? (
                    <span className="ql-badge ql-badge-danger text-[12px]">
                      {localized(locale, '+50% Sec 134 No e-TIN Penalty', '+৫০% ধারা ১৩৪ ই-টিআইএন জরিমানা')}
                    </span>
                  ) : null;
                })()}
                <span className="ql-badge ql-badge-neutral ql-num text-[12px]">
                  {localized(locale, 'Economic Code: 1/1141/0010/0311', 'অর্থনৈতিক কোড: 1/1141/0010/0311')}
                </span>
              </div>
              <span className="ql-num text-[12px] text-ql-ink-muted">
                {localized(locale, 'Treasury Obligation:', 'সরকারি জমা:')} ৳{((Number(preview.totalVdsPoisha) + Number(preview.totalTdsPoisha)) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-ql-border bg-ql-border text-[12px] sm:grid-cols-4">
              <div className="bg-ql-surface px-3.5 py-3">
                <span className="text-ql-ink-muted">{localized(locale, 'Gross AP Allocation', 'মোট প্রদেয় বরাদ্দ')}</span>
                <p className="ql-num mt-0.5 text-[15px] font-bold text-ql-ink">৳{preview.totalAllocationBdt}</p>
              </div>
              <div className="bg-ql-warning-soft/45 px-3.5 py-3">
                <span className="text-ql-ink-muted">{localized(locale, '- VDS Withheld at Source', '- উৎসে ভ্যাট কর্তন (ভিডিএস)')}</span>
                <p className="ql-num mt-0.5 text-[15px] font-bold text-ql-warning">৳{preview.totalVdsBdt}</p>
                <span className="text-[12px] text-ql-ink-muted">{localized(locale, 'Mushak 6.6 A-Challan', 'মূসক ৬.৬ এ-চালান')}</span>
              </div>
              <div className="bg-ql-info-soft/45 px-3.5 py-3">
                <span className="text-ql-ink-muted">{localized(locale, '- TDS Withheld at Source', '- উৎসে আয়কর কর্তন (টিডিএস)')}</span>
                <p className="ql-num mt-0.5 text-[15px] font-bold text-ql-info">৳{preview.totalTdsBdt}</p>
                <span className="text-[12px] text-ql-ink-muted">{localized(locale, 'Sec 177 Schedules', 'ধারা ১৭৭ তফসিল')}</span>
              </div>
              <div className="bg-ql-accent-soft/55 px-3.5 py-3">
                <span className="text-[12px] font-semibold text-ql-accent">{localized(locale, '= Net Cash Payable', '= নিট নগদ প্রদেয়')}</span>
                <p className="ql-num mt-0.5 text-[16px] font-bold text-ql-accent">৳{preview.totalCashBdt}</p>
              </div>
            </div>

            <label className="mt-3 block max-w-xs">
              <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                {localized(locale, 'Net cash disbursement amount', 'নিট নগদ পরিশোধের পরিমাণ')}
              </span>
              <input className={INPUT_CLASS} value={cashAmount} readOnly />
            </label>
            <p className="mt-2 text-[12px] leading-relaxed text-ql-ink-muted">
              {localized(
                locale,
                'Withholding and net cash are verified against the open bills when posted. Refresh the preview if any allocation changes.',
                'পোস্ট করার সময় বকেয়া বিলের সাথে মিলিয়ে উৎসে কর ও নিট নগদ যাচাই করা হয়। বরাদ্দ পরিবর্তন করলে প্রিভিউ রিফ্রেশ করুন।',
              )}
            </p>
            {!canPost ? (
              <p className="mt-2 text-[12px] font-semibold text-ql-warning">
                {localized(locale, 'You do not have permission to post payments.', 'পরিশোধ পোস্ট করার অনুমতি আপনার নেই।')}
              </p>
            ) : null}
            <button
              type="button"
              className="ql-btn ql-btn-primary mt-3 min-h-11 text-[13px]"
              disabled={busy || !canPost}
              onClick={() => void post()}
            >
              <CreditCard size={15} /> {busy ? localized(locale, 'Posting…', 'পোস্ট হচ্ছে…') : localized(locale, 'Post supplier payment', 'সরবরাহকারী পরিশোধ পোস্ট করুন')}
            </button>
          </div>
        ) : null}
      </SectionCard>

      <InstitutionalVoucherModal
        open={Boolean(printingPayment && paymentVoucherData)}
        onClose={() => setPrintingPayment(null)}
        voucher={paymentVoucherData}
        locale={locale}
      />
    </div>
  );
}
