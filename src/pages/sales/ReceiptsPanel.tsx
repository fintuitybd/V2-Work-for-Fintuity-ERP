import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, CheckCircle2, Plus, Printer, Receipt, RefreshCw, RotateCcw, Save, X } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import type { CustomerAdvance, OpenInvoice, SalesReceipt, SalesReceiptSummary } from '../../sales/api';
import { salesApi } from '../../sales/api';
import {
  InstitutionalVoucherModal,
  type InstitutionalVoucherData,
} from '../../components/print/InstitutionalVoucherModal';
import { DataTableContainer } from '../../components/ui/DataTable';
import {
  SpreadsheetGrid,
  useSpreadsheetNavigation,
} from '../../components/ui/SpreadsheetGrid';
import { toBigIntSafe } from '../../components/ui/WorkstationVisuals';
import { autoAllocateFifo, normalizeNumericPaste } from '../../core/automation/entryAutomation';
import { bdtToPoisha } from '../../core/money';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import type { SalesRefs } from './salesRefs';
import { EmptyState, SALES_INPUT, SALES_SELECT, StatusChip, TERRA_THEAD_ROW_CLASS, formatDate, newIdempotencyKey, thLabelClass, todayIso } from './salesUi';

interface AllocationDraft {
  amount: string;
  writeOff: string;
}

function moneyToNumber(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function formatBdtForInput(value: string): string {
  try {
    const poisha = BigInt(value);
    const whole = poisha / 100n;
    const fraction = poisha % 100n;
    return `${whole}.${fraction.toString().padStart(2, '0')}`;
  } catch {
    return '0.00';
  }
}

export function ReceiptsPanel({
  companyId,
  refs,
  canPost,
  canReverse,
  initialPartyId,
  initialInvoiceId,
  initialReceipt,
  onOpenReceipt,
  onCloseReceipt,
  onChanged,
}: {
  companyId: string;
  refs: SalesRefs;
  canPost: boolean;
  canReverse: boolean;
  initialPartyId?: string | null;
  initialInvoiceId?: string | null;
  initialReceipt?: SalesReceipt;
  onOpenReceipt?: (receiptId: string) => void;
  onCloseReceipt?: () => void;
  onChanged: () => void;
}) {
  const { locale } = usePreferences();
  const auth = useAuth();
  const company = auth.activeCompany;
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const customers = useMemo(() => refs.parties.filter((party) => party.type === 'CUSTOMER' || party.type === 'BOTH'), [refs.parties]);
  const bankAccounts = useMemo(() => refs.bankAccounts.filter((account) => account.status === 'ACTIVE'), [refs.bankAccounts]);
  const expenseAccounts = useMemo(() => refs.accounts.filter((account) => account.isActive && account.accountType === 'EXPENSE'), [refs.accounts]);
  const liabilityAccounts = useMemo(() => refs.accounts.filter((account) => account.isActive && account.accountType === 'LIABILITY'), [refs.accounts]);
  const [formOpen, setFormOpen] = useState(Boolean(initialInvoiceId));
  const [partyId, setPartyId] = useState(initialPartyId ?? '');
  const [bankAccountId, setBankAccountId] = useState(bankAccounts[0]?.id ?? '');
  const [receiptDate, setReceiptDate] = useState(todayIso());
  const [amount, setAmount] = useState('');
  const [tdsDeducted, setTdsDeducted] = useState('');
  const [vdsDeducted, setVdsDeducted] = useState('');
  const [aitCertificateNo, setAitCertificateNo] = useState('');
  const [aitCertificateDate, setAitCertificateDate] = useState('');
  const [reference, setReference] = useState('');
  const [attachmentReference, setAttachmentReference] = useState('');
  const [narration, setNarration] = useState('');
  const [writeOffAccountId, setWriteOffAccountId] = useState('');
  const [openInvoices, setOpenInvoices] = useState<OpenInvoice[]>([]);
  const [allocations, setAllocations] = useState<Record<string, AllocationDraft>>({});
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [receipts, setReceipts] = useState<SalesReceiptSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loadingList, setLoadingList] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState<SalesReceipt | null>(initialReceipt ?? null);
  const [reverseReason, setReverseReason] = useState('');
  const [reverseDate, setReverseDate] = useState(todayIso());
  const [reversing, setReversing] = useState(false);
  const [printingReceipt, setPrintingReceipt] = useState<SalesReceipt | null>(null);

  // Customer Advances (Unearned Revenue 2150 & Knock-Off) state
  const [advances, setAdvances] = useState<CustomerAdvance[]>([]);
  const [allOpenInvoices, setAllOpenInvoices] = useState<OpenInvoice[]>([]);
  const [showCreateAdvance, setShowCreateAdvance] = useState(false);
  const [advDate, setAdvDate] = useState(todayIso());
  const [advPartyId, setAdvPartyId] = useState('');
  const [advBankAccountId, setAdvBankAccountId] = useState(bankAccounts[0]?.id ?? '');
  const [advUnearnedAccountId, setAdvUnearnedAccountId] = useState('');
  const [advGrossBdt, setAdvGrossBdt] = useState('');
  const [advTdsBdt, setAdvTdsBdt] = useState('');
  const [advVdsBdt, setAdvVdsBdt] = useState('');
  const [advCertNo, setAdvCertNo] = useState('');
  const [advRef, setAdvRef] = useState('');
  const [advNarration, setAdvNarration] = useState('');
  const [submittingAdvance, setSubmittingAdvance] = useState(false);

  const [knockOffAdvance, setKnockOffAdvance] = useState<CustomerAdvance | null>(null);
  const [knockOffDocId, setKnockOffDocId] = useState('');
  const [knockOffDate, setKnockOffDate] = useState(todayIso());
  const [knockOffAmountBdt, setKnockOffAmountBdt] = useState('');
  const [applyingAdvance, setApplyingAdvance] = useState(false);

  const loadAdvances = useCallback(async () => {
    if (!companyId) return;
    try {
      const [advRes, openRes] = await Promise.all([
        salesApi.listCustomerAdvances(companyId).catch(() => ({ advances: [] as CustomerAdvance[] })),
        salesApi.openInvoices(companyId).catch(() => ({ invoices: [] as OpenInvoice[] })),
      ]);
      setAdvances(advRes.advances);
      setAllOpenInvoices(openRes.invoices);
    } catch {
      // Non-fatal if endpoint not seeded
    }
  }, [companyId]);

  useEffect(() => {
    void loadAdvances();
  }, [loadAdvances, refreshKey]);

  const handleCreateAdvance = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!advPartyId || !advBankAccountId || !advGrossBdt.trim() || !advNarration.trim()) return;
    setSubmittingAdvance(true);
    setError(null);
    try {
      await salesApi.createCustomerAdvance(
        companyId,
        {
          advanceDate: advDate,
          partyId: advPartyId,
          bankAccountId: advBankAccountId,
          unearnedAccountId: advUnearnedAccountId || null,
          grossAmountBdt: advGrossBdt.trim(),
          tdsDeductedBdt: advTdsBdt.trim() || null,
          vdsDeductedBdt: advVdsBdt.trim() || null,
          aitCertificateNo: advCertNo.trim() || null,
          reference: advRef.trim() || null,
          narrationEn: advNarration.trim(),
        },
        newIdempotencyKey('cust-adv'),
      );
      setAdvGrossBdt('');
      setAdvTdsBdt('');
      setAdvVdsBdt('');
      setAdvCertNo('');
      setAdvRef('');
      setAdvNarration('');
      setShowCreateAdvance(false);
      setNotice(
        L(
          'Customer advance recorded in Unearned Revenue (2150).',
          'গ্রাহক অগ্রিম অনুপার্জিত রাজস্ব (২১৫০) হিসাবে রেকর্ড হয়েছে।',
        ),
      );
      setRefreshKey((v) => v + 1);
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setSubmittingAdvance(false);
    }
  };

  const handleAllocateAdvance = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!knockOffAdvance || !knockOffDocId || !knockOffAmountBdt.trim()) return;
    setApplyingAdvance(true);
    setError(null);
    try {
      await salesApi.allocateCustomerAdvance(
        companyId,
        knockOffAdvance.id,
        {
          documentId: knockOffDocId,
          allocationDate: knockOffDate,
          amountBdt: knockOffAmountBdt.trim(),
        },
        newIdempotencyKey('cust-adv-alloc'),
      );
      setKnockOffAdvance(null);
      setKnockOffDocId('');
      setKnockOffAmountBdt('');
      setNotice(
        L(
          'Customer advance knocked off against open sales invoice (Dr 2150 / Cr 1210).',
          'গ্রাহক অগ্রিম বকেয়া বিক্রয় চালানের বিপরীতে সমন্বিত হয়েছে।',
        ),
      );
      setRefreshKey((v) => v + 1);
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setApplyingAdvance(false);
    }
  };

  const printReceiptSummary = async (summary: SalesReceiptSummary, ev: React.MouseEvent) => {
    ev.stopPropagation();
    setError(null);
    try {
      const response = await salesApi.receipt(companyId, summary.id);
      setSelectedReceipt(response.receipt);
      setPrintingReceipt(response.receipt);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    }
  };

  const receiptVoucherData = useMemo<InstitutionalVoucherData | null>(() => {
    if (!printingReceipt) return null;
    const cashP = toBigIntSafe(printingReceipt.amountPoisha);
    const tdsP = toBigIntSafe(printingReceipt.tdsDeductedPoisha);
    const vdsP = toBigIntSafe(printingReceipt.vdsDeductedPoisha);
    const writeOffP = toBigIntSafe(printingReceipt.writeOffPoisha);
    const totalCreditArP = cashP + tdsP + vdsP + writeOffP;

    return {
      kind: 'MONEY_RECEIPT',
      companyName: company?.legalName ?? 'Bangladesh Statutory Entity',
      companyBin: company?.bin ?? null,
      companyTin: company?.tin ?? null,
      voucherNo: printingReceipt.receiptNumber,
      statutorySerial: printingReceipt.aitCertificateNo ?? printingReceipt.receiptNumber,
      date: printingReceipt.receiptDate,
      status: printingReceipt.status,
      counterpartyName: printingReceipt.partyNameEn,
      paymentMethod: printingReceipt.bankAccountName,
      bankReference: printingReceipt.reference,
      narration:
        printingReceipt.narrationEn ??
        `Customer treasury receipt ${printingReceipt.receiptNumber}`,
      metadata: [
        {
          labelEn: 'AIT / VDS Certificate',
          labelBn: 'এআইটি / ভিডিএস সনদ',
          value: printingReceipt.aitCertificateNo ?? '—',
        },
        {
          labelEn: 'Journal Voucher',
          labelBn: 'জার্নাল ভাউচার',
          value: printingReceipt.journalNumber ?? '—',
        },
        {
          labelEn: 'Unapplied Credit',
          labelBn: 'অব্যবহৃত ক্রেডিট',
          value: `৳${printingReceipt.unappliedBdt}`,
        },
      ],
      lines: printingReceipt.allocations.map((alloc, idx) => ({
        lineNo: idx + 1,
        code: alloc.documentNo,
        description: `Settlement against Invoice ${alloc.documentNo} (Due ${alloc.dueDate})`,
        unit: 'INV',
        quantity: '1',
        unitPricePoisha: alloc.amountPoisha,
        basePoisha: alloc.amountPoisha,
        vatPoisha: '0',
        totalPoisha: alloc.amountPoisha,
      })),
      glLines: [
        {
          accountCode: printingReceipt.glAccountCode || '1120',
          accountName: printingReceipt.bankAccountName,
          memo: printingReceipt.reference ?? 'Cash / Bank Receipt',
          debitPoisha: cashP,
          creditPoisha: 0n,
        },
        ...(tdsP > 0n
          ? [
              {
                accountCode: '1150',
                accountName: 'Advance Income Tax (AIT) Deducted at Source',
                memo: printingReceipt.aitCertificateNo ?? 'Customer AIT u/s 86-93',
                debitPoisha: tdsP,
                creditPoisha: 0n,
              },
            ]
          : []),
        ...(vdsP > 0n
          ? [
              {
                accountCode: '1145',
                accountName: 'VDS Deducted by Customer (Mushak 6.6)',
                memo: printingReceipt.aitCertificateNo ?? 'Customer VDS',
                debitPoisha: vdsP,
                creditPoisha: 0n,
              },
            ]
          : []),
        ...(writeOffP > 0n
          ? [
              {
                accountCode: '5490',
                accountName: 'Settlement Write-Off Expense',
                memo: 'Approved settlement write-off',
                debitPoisha: writeOffP,
                creditPoisha: 0n,
              },
            ]
          : []),
        {
          accountCode: '1210',
          accountName: `Accounts Receivable — ${printingReceipt.partyNameEn}`,
          memo: `Receipt ${printingReceipt.receiptNumber}`,
          debitPoisha: 0n,
          creditPoisha: totalCreditArP,
        },
      ],
      totals: {
        subtotalPoisha: totalCreditArP,
        vatPoisha: 0n,
        withholdingPoisha: tdsP + vdsP,
        totalPoisha: cashP,
      },
      totalPoisha: totalCreditArP,
      preparedBy: printingReceipt.createdByName,
    };
  }, [company, printingReceipt]);

  const loadList = useCallback(async () => {
    setLoadingList(true);
    setError(null);
    try {
      const response = await salesApi.receipts(companyId, { limit: 50 });
      setReceipts(response.entries);
      setTotal(response.total);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoadingList(false);
    }
  }, [companyId]);

  useEffect(() => {
    void loadList();
  }, [loadList, refreshKey]);

  const loadOpen = useCallback(
    async (selectedParty: string) => {
      if (!selectedParty) {
        setOpenInvoices([]);
        setAllocations({});
        return;
      }
      setLoadingInvoices(true);
      setError(null);
      try {
        const response = await salesApi.openInvoices(companyId, { partyId: selectedParty });
        setOpenInvoices(response.invoices);
        setAllocations((current) => {
          const next: Record<string, AllocationDraft> = {};
          for (const invoice of response.invoices) {
            next[invoice.documentId] = current[invoice.documentId] ?? { amount: '', writeOff: '' };
          }
          if (initialInvoiceId && response.invoices.some((invoice) => invoice.documentId === initialInvoiceId)) {
            const invoice = response.invoices.find((entry) => entry.documentId === initialInvoiceId)!;
            next[initialInvoiceId] = { amount: formatBdtForInput(invoice.outstandingPoisha), writeOff: '' };
          }
          return next;
        });
      } catch (caught) {
        setError(apiErrorMessage(caught));
      } finally {
        setLoadingInvoices(false);
      }
    },
    [companyId, initialInvoiceId],
  );

  useEffect(() => {
    if (partyId) void loadOpen(partyId);
  }, [loadOpen, partyId]);

  useEffect(() => {
    if (formOpen && initialPartyId) {
      setPartyId(initialPartyId);
      setFormOpen(true);
    }
  }, [formOpen, initialPartyId]);

  const selectedParty = customers.find((party) => party.id === partyId);
  const totalCash = Object.values(allocations).reduce((sum, entry) => sum + moneyToNumber(entry.amount), 0);
  const totalWriteOff = Object.values(allocations).reduce((sum, entry) => sum + moneyToNumber(entry.writeOff), 0);
  const receiptAmount = moneyToNumber(amount);
  const tdsAmount = moneyToNumber(tdsDeducted);
  const vdsAmount = moneyToNumber(vdsDeducted);
  const totalSettleable = receiptAmount + tdsAmount + vdsAmount;
  const unapplied = Math.max(0, totalSettleable - totalCash);

  const autoAllocate = () => {
    const budgetPoisha =
      bdtToPoisha(amount || '0') + bdtToPoisha(tdsDeducted || '0') + bdtToPoisha(vdsDeducted || '0');
    if (budgetPoisha <= 0n) return;
    const sorted = [...openInvoices].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.docDate.localeCompare(b.docDate));
    const allocatedMap = autoAllocateFifo(
      sorted.map((inv) => ({ id: inv.documentId, outstandingPoisha: inv.outstandingPoisha })),
      budgetPoisha,
    );
    setAllocations((current) => {
      const next = { ...current };
      for (const invoice of openInvoices) {
        const allocatedPoisha = allocatedMap[invoice.documentId] ?? 0n;
        next[invoice.documentId] = {
          amount: allocatedPoisha > 0n ? formatBdtForInput(String(allocatedPoisha)) : '',
          writeOff: next[invoice.documentId]?.writeOff ?? '',
        };
      }
      return next;
    });
  };

  const fillInvoiceRow = (invoice: OpenInvoice) => {
    const invOpenPoisha = BigInt(invoice.outstandingPoisha);
    const currentRowAlloc = bdtToPoisha(allocations[invoice.documentId]?.amount || '0');
    const budgetPoisha =
      bdtToPoisha(amount || '0') + bdtToPoisha(tdsDeducted || '0') + bdtToPoisha(vdsDeducted || '0');
    if (budgetPoisha <= 0n) {
      setAmount(invoice.outstandingBdt);
      setAllocations((current) => ({
        ...current,
        [invoice.documentId]: {
          amount: invoice.outstandingBdt,
          writeOff: current[invoice.documentId]?.writeOff ?? '',
        },
      }));
      return;
    }
    const unappliedPoisha = bdtToPoisha(unapplied.toFixed(2)) + currentRowAlloc;
    const alloc = invOpenPoisha < unappliedPoisha ? invOpenPoisha : unappliedPoisha;
    setAllocations((current) => ({
      ...current,
      [invoice.documentId]: {
        amount: alloc > 0n ? formatBdtForInput(String(alloc)) : '',
        writeOff: current[invoice.documentId]?.writeOff ?? '',
      },
    }));
  };

  const allocNav = useSpreadsheetNavigation({
    rowCount: openInvoices.length,
  });

  const resetForm = () => {
    setAmount('');
    setTdsDeducted('');
    setVdsDeducted('');
    setAitCertificateNo('');
    setAitCertificateDate('');
    setReference('');
    setAttachmentReference('');
    setNarration('');
    setWriteOffAccountId('');
    setAllocations({});
    setError(null);
    setNotice(null);
  };

  const postReceipt = async () => {
    setError(null);
    setNotice(null);
    if (!partyId) {
      setError(L('Choose a customer.', 'একজন গ্রাহক নির্বাচন করুন।'));
      return;
    }
    if (!bankAccountId) {
      setError(L('Choose a bank, cash or MFS account.', 'ব্যাংক, নগদ বা এমএফএস হিসাব নির্বাচন করুন।'));
      return;
    }
    if (totalSettleable <= 0) {
      setError(L('Enter a positive receipt or AIT/VDS deduction amount.', 'ধনাত্মক রিসিট বা এআইটি/ভিডিএস কর্তন পরিমাণ লিখুন।'));
      return;
    }
    if (totalWriteOff > 0 && !writeOffAccountId) {
      setError(L('Choose the expense account for the write-off.', 'রাইট-অফের জন্য খরচ হিসাব নির্বাচন করুন।'));
      return;
    }
    const payloadAllocations = Object.entries(allocations)
      .map(([documentId, entry]) => ({ documentId, amount: entry.amount || '0.00', writeOff: entry.writeOff || '0.00' }))
      .filter((entry) => moneyToNumber(entry.amount) > 0 || moneyToNumber(entry.writeOff) > 0);
    setBusy(true);
    try {
      const response = await salesApi.postReceipt(
        companyId,
        {
          receiptDate,
          partyId,
          bankAccountId,
          amount: amount.trim() || '0.00',
          tdsDeducted: tdsDeducted.trim() || '0.00',
          vdsDeducted: vdsDeducted.trim() || '0.00',
          aitCertificateNo: aitCertificateNo.trim() || null,
          aitCertificateDate: aitCertificateDate.trim() || null,
          writeOffAccountId: totalWriteOff > 0 ? writeOffAccountId : null,
          reference: reference.trim() || null,
          attachmentReference: attachmentReference.trim() || null,
          narrationEn: narration.trim() || null,
          allocations: payloadAllocations,
        },
        newIdempotencyKey('sales-receipt'),
      );
      setSelectedReceipt(response.receipt);
      setNotice(L('Receipt posted and allocated to the selected invoices.', 'রিসিট পোস্ট হয়েছে এবং নির্বাচিত চালানে বরাদ্দ হয়েছে।'));
      resetForm();
      setRefreshKey((value) => value + 1);
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const openReceipt = async (receiptId: string) => {
    if (onOpenReceipt) { onOpenReceipt(receiptId); return; }
    setError(null);
    try {
      const response = await salesApi.receipt(companyId, receiptId);
      setSelectedReceipt(response.receipt);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    }
  };

  const reverseReceipt = async () => {
    if (!selectedReceipt) return;
    setReversing(true);
    setError(null);
    try {
      const response = await salesApi.reverseReceipt(companyId, selectedReceipt.id, reverseDate, reverseReason.trim());
      setSelectedReceipt(response.receipt);
      setReverseReason('');
      setRefreshKey((value) => value + 1);
      onChanged();
      setNotice(L('Receipt reversed. Its allocations no longer reduce the invoice balances.', 'রিসিট বাতিল হয়েছে। এর বরাদ্দ আর চালানের ব্যালেন্স কমাবে না।'));
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setReversing(false);
    }
  };

  return (
    <section className="ql-card p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[22px] font-semibold tracking-[-0.03em] text-ql-ink">{L('Customer receipts', 'গ্রাহক রিসিট')}</h2>
          <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'A receipt is a separate document. Cash, customer AIT/VDS deductions, write-off and AR are posted once; allocations then determine which invoices are cleared.',
              'রিসিট একটি আলাদা ডকুমেন্ট। নগদ, গ্রাহক এআইটি/ভিডিএস কর্তন, রাইট-অফ ও এআর একবার পোস্ট হয়; বরাদ্দ নির্ধারণ করে কোন চালান পরিশোধিত হবে।',
            )}
          </p>
        </div>
        {canPost ? (
          <button type="button" onClick={() => { setFormOpen(true); resetForm(); }} className="ql-btn ql-btn-primary min-h-11 text-[13px]">
            <Receipt size={15} /> {L('New receipt', 'নতুন রিসিট')}
          </button>
        ) : null}
      </div>

      {error ? <div className="mt-4"><ErrorBanner message={error} /></div> : null}
      {notice ? <div className="mt-4"><Notice message={notice} tone="success" /></div> : null}

      {formOpen && canPost ? (
        <div className="mt-5 rounded-xl border border-ql-border bg-ql-surface-muted p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-[17px] font-semibold text-ql-ink">{L('Post a receipt', 'রিসিট পোস্ট করুন')}</h3>
              <p className="mt-1 text-[12px] text-ql-ink-muted">{L('Cash and statutory AIT/VDS deductions are credited to AR in full. Unapplied credit remains on the customer account.', 'নগদ এবং সংবিধিবদ্ধ এআইটি/ভিডিএস কর্তন সম্পূর্ণভাবে এআর-এ ক্রেডিট হয়। অব্যবহৃত ক্রেডিট গ্রাহক হিসাবে থাকে।')}</p>
            </div>
            <button type="button" onClick={() => setFormOpen(false)} className="grid h-10 w-10 place-items-center rounded-lg text-ql-ink-muted hover:bg-ql-surface" aria-label={L('Close receipt form', 'রিসিট ফর্ম বন্ধ')}>
              <X size={16} />
            </button>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <label className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('Customer', 'গ্রাহক')} <span className="text-ql-danger">*</span>
              <select value={partyId} onChange={(event) => setPartyId(event.target.value)} className={`${SALES_SELECT} mt-1`}>
                <option value="">{L('Choose a customer', 'গ্রাহক নির্বাচন করুন')}</option>
                {customers.map((party) => <option key={party.id} value={party.id}>{party.code} · {party.nameEn}</option>)}
              </select>
            </label>
            <label className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('Bank / cash / MFS', 'ব্যাংক / নগদ / এমএফএস')} <span className="text-ql-danger">*</span>
              <select value={bankAccountId} onChange={(event) => setBankAccountId(event.target.value)} className={`${SALES_SELECT} mt-1`}>
                <option value="">{L('Choose an account', 'হিসাব নির্বাচন করুন')}</option>
                {bankAccounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {account.glAccountCode}</option>)}
              </select>
            </label>
            <label className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('Receipt date', 'রিসিট তারিখ')} <span className="text-ql-danger">*</span>
              <input type="date" value={receiptDate} onChange={(event) => setReceiptDate(event.target.value)} className={`${SALES_INPUT} mt-1`} />
            </label>
            <label className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('Cash / bank received (BDT)', 'প্রাপ্ত নগদ / ব্যাংক (টাকা)')} <span className="text-ql-danger">*</span>
              <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" className={`${SALES_INPUT} ql-num mt-1`} placeholder="0.00" />
            </label>
            <label className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('Customer AIT / TDS deducted (s.163)', 'গ্রাহক কর্তিত এআইটি / টিডিএস')}
              <input value={tdsDeducted} onChange={(event) => setTdsDeducted(event.target.value)} inputMode="decimal" className={`${SALES_INPUT} ql-num mt-1`} placeholder="0.00" />
            </label>
            <label className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('Customer VDS deducted (Mushak 6.6)', 'গ্রাহক কর্তিত ভিডিএস (মূসক ৬.৬)')}
              <input value={vdsDeducted} onChange={(event) => setVdsDeducted(event.target.value)} inputMode="decimal" className={`${SALES_INPUT} ql-num mt-1`} placeholder="0.00" />
            </label>
            <label className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('AIT / VDS certificate no.', 'এআইটি / ভিডিএস সনদ নম্বর')}
              <input value={aitCertificateNo} onChange={(event) => setAitCertificateNo(event.target.value)} maxLength={120} className={`${SALES_INPUT} mt-1 ql-num`} placeholder={L('e.g. AIT-2026-0091', 'যেমন AIT-2026-0091')} />
            </label>
            <label className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('Certificate date', 'সনদের তারিখ')}
              <input type="date" value={aitCertificateDate} onChange={(event) => setAitCertificateDate(event.target.value)} className={`${SALES_INPUT} mt-1`} />
            </label>
            <label className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('Bank reference', 'ব্যাংক রেফারেন্স')}
              <input value={reference} onChange={(event) => setReference(event.target.value)} maxLength={200} className={`${SALES_INPUT} mt-1`} placeholder={L('Deposit slip, MFS transaction ID', 'ডিপোজিট স্লিপ, এমএফএস ট্রানজেকশন আইডি')} />
            </label>
            <label className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('Attachment reference', 'সংযুক্তির রেফারেন্স')}
              <input value={attachmentReference} onChange={(event) => setAttachmentReference(event.target.value)} maxLength={500} className={`${SALES_INPUT} mt-1`} placeholder={L('Evidence file reference', 'প্রমাণ ফাইলের রেফারেন্স')} />
            </label>
            <label className="block text-[12px] font-semibold text-ql-ink-muted sm:col-span-2">
              {L('Narration', 'বিবরণ')}
              <input value={narration} onChange={(event) => setNarration(event.target.value)} maxLength={500} className={`${SALES_INPUT} mt-1`} />
            </label>
            {totalWriteOff > 0 ? (
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Write-off expense account', 'রাইট-অফ খরচ হিসাব')} <span className="text-ql-danger">*</span>
                <select value={writeOffAccountId} onChange={(event) => setWriteOffAccountId(event.target.value)} className={`${SALES_SELECT} mt-1`}>
                  <option value="">{L('Choose an expense account', 'খরচ হিসাব নির্বাচন করুন')}</option>
                  {expenseAccounts.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.nameEn}</option>)}
                </select>
              </label>
            ) : null}
          </div>

          <div className="mt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-[15px] font-semibold text-ql-ink">{L('Allocate to open invoices', 'খোলা চালানে বরাদ্দ')}</h4>
              <button type="button" onClick={autoAllocate} disabled={!totalSettleable || openInvoices.length === 0} className="ql-btn ql-btn-secondary min-h-10 text-[12px]">
                {L('Auto-allocate oldest first', 'প্রাচীনতম আগে স্বয়ংক্রিয় বরাদ্দ')}
              </button>
            </div>
            {!partyId ? (
              <p className="mt-2 text-[13px] text-ql-ink-muted">{L('Choose a customer to load open invoices.', 'খোলা চালান লোড করতে গ্রাহক নির্বাচন করুন।')}</p>
            ) : loadingInvoices ? (
              <div className="mt-3 space-y-2" aria-busy="true" aria-label={L('Loading open invoices', 'খোলা চালান লোড হচ্ছে')}>
                <div className="ql-skeleton h-10 w-full rounded-ql-control" />
                <div className="ql-skeleton h-12 w-full rounded-ql-control" />
              </div>
            ) : openInvoices.length === 0 ? (
              <div className="mt-2"><EmptyState title={L('No open invoices', 'কোনো খোলা চালান নেই')} hint={L('This receipt will remain entirely unapplied customer cash.', 'এই রিসিট সম্পূর্ণভাবে অব্যবহৃত গ্রাহক নগদ হিসেবে থাকবে।')} /></div>
            ) : (
              <SpreadsheetGrid
                locale={locale}
                containerRef={allocNav.containerRef}
                className="mt-3"
                pasteHint={L('Use Arrow Up/Down or Enter to move across allocation rows', 'সারিতে যেতে Arrow Up/Down বা Enter ব্যবহার করুন')}
              >
                <table className="ql-sheet w-full min-w-[820px] text-[13px]">
                  <caption className="sr-only">{L('Open invoices for allocation', 'বরাদ্দের জন্য খোলা চালান')}</caption>
                  <thead>
                    <tr>
                      <th scope="col" className="w-9 text-center">#</th>
                      <th scope="col" className="text-left">{L('Invoice', 'চালান')}</th>
                      <th scope="col" className="w-28 text-left">{L('Due', 'পরিশোধ')}</th>
                      <th scope="col" className="w-28 text-right">{L('Open', 'খোলা')}</th>
                      <th scope="col" className="w-40 text-right">{L('Settlement allocation', 'নিষ্পত্তি বরাদ্দ')}</th>
                      <th scope="col" className="w-36 text-right">{L('Write-off', 'রাইট-অফ')}</th>
                      <th scope="col" className="w-20 text-center">{L('Quick', 'দ্রুত')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {openInvoices.map((invoice, idx) => (
                      <tr key={invoice.documentId}>
                        <td className="ql-sheet-rownum">{idx + 1}</td>
                        <td className="ql-sheet-cell-pad">
                          <p className="font-semibold text-ql-ink">{invoice.documentNo ?? L('Draft', 'খসড়া')}</p>
                          <p className="text-[12px] text-ql-ink-muted">{formatDate(invoice.docDate)} · {invoice.statutorySerial ?? '—'}</p>
                        </td>
                        <td className="ql-sheet-cell-pad">{formatDate(invoice.dueDate)}</td>
                        <td className="ql-sheet-cell-pad ql-num text-right font-medium text-ql-ink">{invoice.outstandingBdt}</td>
                        <td>
                          <input
                            value={allocations[invoice.documentId]?.amount ?? ''}
                            onChange={(event) =>
                              setAllocations((current) => ({
                                ...current,
                                [invoice.documentId]: {
                                  amount: normalizeNumericPaste(event.target.value),
                                  writeOff: current[invoice.documentId]?.writeOff ?? '',
                                },
                              }))
                            }
                            inputMode="decimal"
                            data-sheet-row={idx}
                            data-sheet-col="amount"
                            onKeyDown={(e) => allocNav.handleCellKeyDown(idx, 'amount', e)}
                            className="ql-sheet-input ql-num text-right"
                            placeholder="0.00"
                            aria-label={`${L('Cash allocation for', 'নগদ বরাদ্দ')} ${invoice.documentNo ?? invoice.documentId}`}
                          />
                        </td>
                        <td>
                          <input
                            value={allocations[invoice.documentId]?.writeOff ?? ''}
                            onChange={(event) =>
                              setAllocations((current) => ({
                                ...current,
                                [invoice.documentId]: {
                                  amount: current[invoice.documentId]?.amount ?? '',
                                  writeOff: normalizeNumericPaste(event.target.value),
                                },
                              }))
                            }
                            inputMode="decimal"
                            data-sheet-row={idx}
                            data-sheet-col="writeOff"
                            onKeyDown={(e) => allocNav.handleCellKeyDown(idx, 'writeOff', e)}
                            className="ql-sheet-input ql-num text-right"
                            placeholder="0.00"
                            aria-label={`${L('Write-off for', 'রাইট-অফ')} ${invoice.documentNo ?? invoice.documentId}`}
                          />
                        </td>
                        <td className="text-center">
                          <button
                            type="button"
                            onClick={() => fillInvoiceRow(invoice)}
                            className="ql-btn ql-btn-ghost px-2 py-1 text-[12px]"
                            title={L('Fill open balance onto this invoice', 'এই চালানের পূর্ণ বকেয়া বসান')}
                          >
                            {L('Fill', 'পূর্ণ')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </SpreadsheetGrid>
            )}
          </div>

          <div className="mt-4 grid gap-px overflow-hidden rounded-xl border border-ql-border bg-ql-border text-[13px] sm:grid-cols-4">
            <div className="bg-ql-surface px-4 py-3">
              <p className="text-[12px] font-medium text-ql-ink-muted">{L('Cash received', 'প্রাপ্ত নগদ')}</p>
              <p className="ql-num mt-0.5 text-[15px] font-semibold text-ql-ink">{receiptAmount.toFixed(2)}</p>
            </div>
            <div className="bg-ql-surface px-4 py-3">
              <p className="text-[12px] font-medium text-ql-ink-muted">{L('AIT + VDS deducted', 'কর্তিত এআইটি + ভিডিএস')}</p>
              <p className="ql-num mt-0.5 text-[15px] font-semibold text-ql-ink">{(tdsAmount + vdsAmount).toFixed(2)}</p>
            </div>
            <div className="bg-ql-surface px-4 py-3">
              <p className="text-[12px] font-medium text-ql-ink-muted">{L('Allocated total', 'বরাদ্দ মোট')}</p>
              <p className="ql-num mt-0.5 text-[15px] font-semibold text-ql-accent">{totalCash.toFixed(2)}</p>
            </div>
            <div className="bg-ql-surface-muted/70 px-4 py-3">
              <p className="text-[12px] font-medium text-ql-ink-muted">{L('Unapplied credit', 'অব্যবহৃত ক্রেডিট')}</p>
              <p className="ql-num mt-0.5 text-[15px] font-semibold text-ql-ink">{unapplied.toFixed(2)}</p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={resetForm} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
              <RefreshCw size={14} /> {L('Clear', 'মুছুন')}
            </button>
            <button type="button" onClick={() => void postReceipt()} disabled={busy || !selectedParty} className="ql-btn ql-btn-primary min-h-11 text-[13px]">
              <Save size={15} /> {busy ? L('Posting…', 'পোস্ট হচ্ছে…') : L('Post receipt', 'রিসিট পোস্ট')}
            </button>
          </div>
          {totalWriteOff > 0 ? (
            <p className="mt-2 text-[12px] leading-relaxed text-ql-warning">
              {L(
                'Posting a write-off requires controller, owner, or administrator approval rights.',
                'রাইট-অফ পোস্ট করতে নিয়ন্ত্রক, মালিক বা প্রশাসকের অনুমোদন ক্ষমতা প্রয়োজন।',
              )}
            </p>
          ) : null}
        </div>
      ) : null}

      {selectedReceipt ? (
        <div className="mt-5 rounded-xl border border-ql-border bg-ql-surface-muted p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="flex flex-wrap items-center gap-2 text-[18px] font-semibold text-ql-ink">
                {selectedReceipt.receiptNumber}
                <StatusChip status={selectedReceipt.status === 'POSTED' ? 'POSTED_RECEIPT' : 'REVERSED_RECEIPT'} locale={locale} />
              </h3>
              <p className="mt-1 text-[13px] text-ql-ink-muted">{selectedReceipt.partyNameEn} · {formatDate(selectedReceipt.receiptDate)} · {selectedReceipt.bankAccountName}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPrintingReceipt(selectedReceipt)}
                className="ql-btn ql-btn-secondary min-h-10 text-[12.5px]"
                data-testid="print-money-receipt-btn"
              >
                <Printer size={14} /> {L('Print Money Receipt', 'মানি রিসিট প্রিন্ট করুন')}
              </button>
              <button type="button" onClick={onCloseReceipt ?? (() => setSelectedReceipt(null))} className="grid h-10 w-10 place-items-center rounded-lg text-ql-ink-muted hover:bg-ql-surface" aria-label={L('Close receipt detail', 'রিসিট বিস্তারিত বন্ধ')}>
                <X size={16} />
              </button>
            </div>
          </div>
          <dl className="mt-4 grid gap-px overflow-hidden rounded-xl border border-ql-border bg-ql-border text-[13px] sm:grid-cols-3 xl:grid-cols-6">
            <div className="bg-ql-surface px-3.5 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{L('Cash received', 'প্রাপ্ত নগদ')}</dt><dd className="ql-num mt-0.5 font-semibold text-ql-ink">{selectedReceipt.amountBdt}</dd></div>
            <div className="bg-ql-surface px-3.5 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{L('AIT deducted', 'কর্তিত এআইটি')}</dt><dd className="ql-num mt-0.5 font-semibold text-ql-ink">{selectedReceipt.tdsDeductedBdt ?? '0.00'}</dd></div>
            <div className="bg-ql-surface px-3.5 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{L('VDS deducted', 'কর্তিত ভিডিএস')}</dt><dd className="ql-num mt-0.5 font-semibold text-ql-ink">{selectedReceipt.vdsDeductedBdt ?? '0.00'}</dd></div>
            <div className="bg-ql-surface px-3.5 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{L('Allocated', 'বরাদ্দ')}</dt><dd className="ql-num mt-0.5 font-semibold text-ql-accent">{selectedReceipt.allocatedBdt}</dd></div>
            <div className="bg-ql-surface px-3.5 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{L('Write-off', 'রাইট-অফ')}</dt><dd className="ql-num mt-0.5 font-semibold text-ql-ink">{selectedReceipt.writeOffBdt}</dd></div>
            <div className="bg-ql-surface px-3.5 py-2.5"><dt className="text-[12px] text-ql-ink-muted">{L('Unapplied', 'অব্যবহৃত')}</dt><dd className="ql-num mt-0.5 font-semibold text-ql-ink">{selectedReceipt.unappliedBdt}</dd></div>
          </dl>
          <p className="ql-num mt-2.5 break-all text-[12px] text-ql-ink-muted">
            {L('Certificate', 'সনদ')}: {selectedReceipt.aitCertificateNo ?? '—'} {selectedReceipt.aitCertificateDate ? `(${formatDate(selectedReceipt.aitCertificateDate)})` : ''} · {L('Attachment', 'সংযুক্তি')}: {selectedReceipt.attachmentReference ?? '—'}
          </p>
          <DataTableContainer className="mt-3">
            <table className="ql-table w-full min-w-[620px] text-[13px]">
              <caption className="sr-only">{L('Receipt allocations', 'রিসিট বরাদ্দ')}</caption>
              <thead>
                <tr className={TERRA_THEAD_ROW_CLASS}>
                  <th scope="col" className={thLabelClass(locale)}>{L('Invoice', 'চালান')}</th>
                  <th scope="col" className={thLabelClass(locale)}>{L('Due', 'পরিশোধ')}</th>
                  <th scope="col" className={thLabelClass(locale, 'right')}>{L('Settled', 'নিষ্পত্তি')}</th>
                  <th scope="col" className={thLabelClass(locale, 'right')}>{L('Write-off', 'রাইট-অফ')}</th>
                </tr>
              </thead>
              <tbody>
                {selectedReceipt.allocations.map((allocation) => (
                  <tr key={allocation.id} className="hover:bg-[#FAFBF9] dark:hover:bg-ql-surface-muted/50">
                    <td className="ql-num font-semibold text-ql-ink">{allocation.documentNo}</td>
                    <td>{formatDate(allocation.dueDate)}</td>
                    <td className="ql-num text-right">{allocation.amountBdt}</td>
                    <td className="ql-num text-right">{allocation.writeOffBdt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTableContainer>
          {selectedReceipt.status === 'POSTED' && canReverse ? (
            <div className="mt-4 rounded-lg border border-ql-border bg-ql-surface p-3">
              <p className="text-[13px] font-semibold text-ql-ink">{L('Reverse this receipt', 'এই রিসিট বাতিল করুন')}</p>
              <p className="mt-1 text-[12px] text-ql-ink-muted">{L('Reversing reopens the allocated invoices and removes the cash credit. The original receipt remains in history.', 'বাতিল করলে বরাদ্দকৃত চালান পুনরায় খুলবে এবং নগদ ক্রেডিট সরবে। মূল রিসিট ইতিহাসে থাকবে।')}</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <input type="date" value={reverseDate} onChange={(event) => setReverseDate(event.target.value)} className={SALES_INPUT} aria-label={L('Reversal date', 'রিভার্সাল তারিখ')} />
                <input value={reverseReason} onChange={(event) => setReverseReason(event.target.value)} maxLength={500} className={SALES_INPUT} placeholder={L('Reason (3–500 characters)', 'কারণ (৩–৫০০ অক্ষর)')} aria-label={L('Reversal reason', 'রিভার্সাল কারণ')} />
              </div>
              <button type="button" onClick={() => void reverseReceipt()} disabled={reversing || reverseReason.trim().length < 3} className="ql-btn ql-btn-secondary mt-2 min-h-10 border-ql-danger/30 text-[12px] text-ql-danger">
                <RotateCcw size={14} /> {reversing ? L('Reversing…', 'বাতিল হচ্ছে…') : L('Confirm receipt reversal', 'রিসিট রিভার্সাল নিশ্চিত')}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mt-5 flex items-center justify-between gap-2">
        <p className="text-[12px] text-ql-ink-muted">{total} {L('receipt(s)', 'রিসিট')}</p>
        <button type="button" onClick={() => setRefreshKey((value) => value + 1)} disabled={loadingList} className="ql-btn ql-btn-secondary min-h-10 text-[12px]">
          <RefreshCw size={13} className={loadingList ? 'animate-spin' : ''} /> {L('Refresh', 'রিফ্রেশ')}
        </button>
      </div>
      {loadingList && receipts.length === 0 ? (
        <div className="mt-3 space-y-2.5" aria-busy="true" aria-label={L('Loading customer receipts', 'গ্রাহক রিসিট লোড হচ্ছে')}>
          <div className="ql-skeleton h-10 w-full rounded-ql-control" />
          <div className="ql-skeleton h-12 w-full rounded-ql-control" />
        </div>
      ) : receipts.length === 0 ? (
        <div className="mt-3"><EmptyState title={L('No customer receipts yet', 'এখনও কোনো গ্রাহক রিসিট নেই')} hint={L('Post a receipt to clear invoices and track unapplied cash.', 'চালান পরিশোধ ও অব্যবহৃত নগদ ট্র্যাক করতে একটি রিসিট পোস্ট করুন।')} /></div>
      ) : (
        <DataTableContainer className="mt-3">
          <table className="ql-table w-full min-w-[900px] text-[13px]">
            <caption className="sr-only">{L('Customer receipts', 'গ্রাহক রিসিট')}</caption>
            <thead>
              <tr className={TERRA_THEAD_ROW_CLASS}>
                <th scope="col" className={thLabelClass(locale)}>{L('Receipt', 'রিসিট')}</th>
                <th scope="col" className={thLabelClass(locale)}>{L('Customer', 'গ্রাহক')}</th>
                <th scope="col" className={thLabelClass(locale)}>{L('Date', 'তারিখ')}</th>
                <th scope="col" className={thLabelClass(locale, 'right')}>{L('Cash', 'নগদ')}</th>
                <th scope="col" className={thLabelClass(locale, 'right')}>{L('AIT / VDS', 'এআইটি / ভিডিএস')}</th>
                <th scope="col" className={thLabelClass(locale, 'right')}>{L('Allocated', 'বরাদ্দ')}</th>
                <th scope="col" className={thLabelClass(locale, 'right')}>{L('Unapplied', 'অব্যবহৃত')}</th>
                <th scope="col" className={thLabelClass(locale)}>{L('Status', 'স্ট্যাটাস')}</th>
                <th scope="col" className={thLabelClass(locale, 'right')}>{L('Voucher', 'ভাউচার')}</th>
              </tr>
            </thead>
            <tbody>
              {receipts.map((receipt) => (
                <tr
                  key={receipt.id}
                  tabIndex={0}
                  onClick={() => void openReceipt(receipt.id)}
                  onKeyDown={(event) => {
                    if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                      event.preventDefault();
                      void openReceipt(receipt.id);
                    }
                  }}
                  className="cursor-pointer transition-colors hover:bg-[#FAFBF9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-accent/40 dark:hover:bg-ql-surface-muted/50"
                >
                  <td>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        void openReceipt(receipt.id);
                      }}
                      className="ql-num font-semibold text-ql-brand underline-offset-2 hover:text-ql-accent hover:underline"
                    >
                      {receipt.receiptNumber}
                    </button>
                  </td>
                  <td>{receipt.partyNameEn}<p className="mt-0.5 text-[12px] text-ql-ink-muted">{receipt.bankAccountName}</p></td>
                  <td className="whitespace-nowrap text-ql-ink-muted">{formatDate(receipt.receiptDate)}</td>
                  <td className="ql-num text-right font-medium text-ql-ink">{receipt.amountBdt}</td>
                  <td className="ql-num text-right text-ql-ink-muted">
                    {(moneyToNumber(receipt.tdsDeductedBdt ?? '0') + moneyToNumber(receipt.vdsDeductedBdt ?? '0')).toFixed(2)}
                  </td>
                  <td className="ql-num text-right text-ql-ink">{receipt.allocatedBdt}</td>
                  <td className="ql-num text-right text-ql-ink">{receipt.unappliedBdt}</td>
                  <td><StatusChip status={receipt.status === 'POSTED' ? 'POSTED_RECEIPT' : 'REVERSED_RECEIPT'} locale={locale} /></td>
                  <td className="text-right">
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        void printReceiptSummary(receipt, ev);
                      }}
                      className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12px]"
                    >
                      <Printer size={13} /> {L('Print Money Receipt', 'মানি রিসিট')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </DataTableContainer>
      )}

      {/* Customer Advances (Unearned Revenue 2150 & Knock-Off) Section */}
      <div className="mt-8 border-t border-ql-border pt-6" data-testid="customer-advances-section">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-[18px] font-bold tracking-[-0.02em] text-ql-ink">
              {L(
                'Customer Advances (Account 2150) & Invoice Knock-Off',
                'গ্রাহক অগ্রিম (হিসাব ২১৫০) ও বিক্রয় চালান সমন্বয়',
              )}
            </h3>
            <p className="mt-1 max-w-3xl text-[12.5px] leading-relaxed text-ql-ink-muted">
              {L(
                'Record advance deposits from customers (with optional AIT/VDS deduction at source) into Unearned Revenue (2150) and allocate open customer advances against posted Sales Invoices.',
                'গ্রাহকদের থেকে প্রাপ্ত অগ্রিম জমা (প্রযোজ্য ক্ষেত্রে এআইটি/ভিডিএস কর্তনসহ) অনুপার্জিত রাজস্ব (২১৫০) হিসাবে রেকর্ড করুন এবং খোলা বিক্রয় চালানের বিপরীতে সমন্বয় করুন।',
              )}
            </p>
          </div>
          {canPost ? (
            <button
              type="button"
              onClick={() => setShowCreateAdvance((v) => !v)}
              className="ql-btn ql-btn-secondary min-h-10 text-[13px]"
              data-testid="new-customer-advance-btn"
            >
              <Plus size={15} />{' '}
              {showCreateAdvance
                ? L('Hide advance form', 'অগ্রিম ফর্ম লুকান')
                : L('Record customer advance', 'গ্রাহক অগ্রিম রেকর্ড করুন')}
            </button>
          ) : null}
        </div>

        {showCreateAdvance && canPost ? (
          <form onSubmit={handleCreateAdvance} className="mt-4 space-y-3">
            <SpreadsheetGrid
              locale={locale}
              title={L('Receive Customer Advance (Unearned Revenue 2150)', 'গ্রাহক অগ্রিম গ্রহণ করুন (হিসাব ২১৫০)')}
              toolbarRight={
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateAdvance(false)}
                    className="ql-btn ql-btn-secondary ql-btn-sm"
                  >
                    {L('Cancel', 'বাতিল')}
                  </button>
                  <button
                    type="submit"
                    disabled={submittingAdvance}
                    className="ql-btn ql-btn-primary ql-btn-sm"
                  >
                    <Save size={14} />{' '}
                    {submittingAdvance
                      ? L('Posting…', 'পোস্ট হচ্ছে…')
                      : L('Post customer advance', 'গ্রাহক অগ্রিম পোস্ট করুন')}
                  </button>
                </div>
              }
            >
              <table className="ql-sheet w-full min-w-[1040px]">
                <thead>
                  <tr>
                    <th className="w-32">{L('Date', 'তারিখ')} *</th>
                    <th className="w-48">{L('Customer', 'গ্রাহক')} *</th>
                    <th className="w-48">{L('Bank / Cash GL', 'ব্যাংক / নগদ')} *</th>
                    <th className="w-48">{L('Unearned GL', 'অনুপার্জিত খাতা')}</th>
                    <th className="w-28 text-right">{L('Gross BDT', 'মোট টাকা')} *</th>
                    <th className="w-24 text-right">{L('AIT / TDS', 'টিডিএস')}</th>
                    <th className="w-24 text-right">{L('VDS', 'ভিডিএস')}</th>
                    <th className="w-32">{L('Cert / Bank Ref', 'সনদ / ব্যাংক রেফ')}</th>
                    <th className="min-w-[180px]">{L('Narration / Contract', 'বিবরণ')} *</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <input
                        type="date"
                        required
                        value={advDate}
                        onChange={(e) => setAdvDate(e.target.value)}
                        className="ql-sheet-input"
                      />
                    </td>
                    <td>
                      <select
                        required
                        value={advPartyId}
                        onChange={(e) => setAdvPartyId(e.target.value)}
                        className="ql-sheet-select"
                      >
                        <option value="">{L('Select customer…', 'গ্রাহক…')}</option>
                        {customers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} · {c.nameEn}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        required
                        value={advBankAccountId}
                        onChange={(e) => setAdvBankAccountId(e.target.value)}
                        className="ql-sheet-select"
                      >
                        <option value="">{L('Select account…', 'হিসাব…')}</option>
                        {bankAccounts.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} · {b.glAccountCode}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        value={advUnearnedAccountId}
                        onChange={(e) => setAdvUnearnedAccountId(e.target.value)}
                        className="ql-sheet-select"
                      >
                        <option value="">{L('Auto: 2150 Unearned Rev.', 'স্বয়ংক্রিয়: ২১৫০')}</option>
                        {liabilityAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} · {a.nameEn}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={advGrossBdt}
                        onChange={(e) => setAdvGrossBdt(e.target.value)}
                        placeholder="50000.00"
                        className="ql-sheet-input ql-num text-right"
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={advTdsBdt}
                        onChange={(e) => setAdvTdsBdt(e.target.value)}
                        placeholder="0.00"
                        className="ql-sheet-input ql-num text-right"
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={advVdsBdt}
                        onChange={(e) => setAdvVdsBdt(e.target.value)}
                        placeholder="0.00"
                        className="ql-sheet-input ql-num text-right"
                      />
                    </td>
                    <td>
                      <div className="flex flex-col">
                        <input
                          value={advCertNo}
                          onChange={(e) => setAdvCertNo(e.target.value)}
                          placeholder="AIT-2026-01"
                          className="ql-sheet-input ql-num"
                        />
                        <input
                          value={advRef}
                          onChange={(e) => setAdvRef(e.target.value)}
                          placeholder="EFTN / Chq"
                          className="ql-sheet-input border-t border-ql-border/50 text-[12px]"
                        />
                      </div>
                    </td>
                    <td>
                      <input
                        required
                        value={advNarration}
                        onChange={(e) => setAdvNarration(e.target.value)}
                        placeholder={L('Mobilization deposit against SO', 'অগ্রিম জমা বিবরণ')}
                        className="ql-sheet-input"
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </SpreadsheetGrid>
          </form>
        ) : null}

        {knockOffAdvance ? (
          <form
            onSubmit={handleAllocateAdvance}
            className="mt-4 rounded-xl border border-ql-brand/35 bg-ql-brand-soft p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-[14px] font-bold text-ql-ink">
                {L('Allocate customer advance', 'গ্রাহক অগ্রিম সমন্বয় করুন')}:{' '}
                <span className="ql-num text-ql-accent">{knockOffAdvance.advanceNumber}</span> (
                {knockOffAdvance.partyNameEn})
              </h4>
              <span className="ql-badge ql-badge-brand ql-num">
                {L('Unapplied:', 'অসমন্বিত:')} ৳{knockOffAdvance.unappliedBdt}
              </span>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Open sales invoice', 'বকেয়া বিক্রয় চালান')} *
                <select
                  required
                  value={knockOffDocId}
                  onChange={(e) => {
                    const docId = e.target.value;
                    setKnockOffDocId(docId);
                    const inv = allOpenInvoices.find((i) => i.documentId === docId);
                    if (inv) {
                      const maxP =
                        toBigIntSafe(inv.outstandingPoisha) < toBigIntSafe(knockOffAdvance.unappliedPoisha)
                          ? toBigIntSafe(inv.outstandingPoisha)
                          : toBigIntSafe(knockOffAdvance.unappliedPoisha);
                      setKnockOffAmountBdt((Number(maxP) / 100).toFixed(2));
                    }
                  }}
                  className={`${SALES_SELECT} mt-1`}
                >
                  <option value="">{L('Choose open invoice…', 'বকেয়া চালান নির্বাচন করুন…')}</option>
                  {allOpenInvoices
                    .filter((i) => i.partyId === knockOffAdvance.partyId)
                    .map((inv) => (
                      <option key={inv.documentId} value={inv.documentId}>
                        {inv.documentNo ?? inv.documentId} · Open: ৳{inv.outstandingBdt}
                      </option>
                    ))}
                </select>
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Allocation date', 'সমন্বয়ের তারিখ')} *
                <input
                  type="date"
                  required
                  value={knockOffDate}
                  onChange={(e) => setKnockOffDate(e.target.value)}
                  className={`${SALES_INPUT} mt-1`}
                />
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Knock-off amount (BDT)', 'সমন্বয়ের পরিমাণ (টাকা)')} *
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={knockOffAmountBdt}
                  onChange={(e) => setKnockOffAmountBdt(e.target.value)}
                  className={`${SALES_INPUT} ql-num mt-1`}
                />
              </label>
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setKnockOffAdvance(null)}
                className="ql-btn ql-btn-secondary min-h-10 text-[12px]"
              >
                {L('Cancel', 'বাতিল')}
              </button>
              <button
                type="submit"
                disabled={applyingAdvance}
                className="ql-btn ql-btn-primary min-h-10 text-[12px]"
              >
                <ArrowRightLeft size={13} />{' '}
                {applyingAdvance
                  ? L('Allocating…', 'সমন্বয় হচ্ছে…')
                  : L('Allocate to Invoice (Dr 2150 / Cr 1210)', 'চালানে সমন্বয় করুন')}
              </button>
            </div>
          </form>
        ) : null}

        {advances.length > 0 ? (
          <DataTableContainer className="mt-4">
            <table className="ql-table w-full min-w-[820px] text-[13px]">
              <caption className="sr-only">{L('Customer advances ledger', 'গ্রাহক অগ্রিম লেজার')}</caption>
              <thead>
                <tr className={TERRA_THEAD_ROW_CLASS}>
                  <th scope="col" className={thLabelClass(locale)}>{L('Advance #', 'অগ্রিম নম্বর')}</th>
                  <th scope="col" className={thLabelClass(locale)}>{L('Customer', 'গ্রাহক')}</th>
                  <th scope="col" className={thLabelClass(locale)}>{L('Date', 'তারিখ')}</th>
                  <th scope="col" className={thLabelClass(locale, 'right')}>{L('Gross Advance', 'মোট অগ্রিম')}</th>
                  <th scope="col" className={thLabelClass(locale, 'right')}>{L('Allocated', 'সমন্বিত')}</th>
                  <th scope="col" className={thLabelClass(locale, 'right')}>{L('Unapplied', 'অসমন্বিত')}</th>
                  <th scope="col" className={thLabelClass(locale)}>{L('Status', 'স্ট্যাটাস')}</th>
                  <th scope="col" className={thLabelClass(locale, 'right')}>{L('Action', 'কার্যক্রম')}</th>
                </tr>
              </thead>
              <tbody>
                {advances.map((adv) => (
                  <tr key={adv.id} className="hover:bg-[#FAFBF9] dark:hover:bg-ql-surface-muted/50">
                    <td className="ql-num font-semibold text-ql-brand">{adv.advanceNumber}</td>
                    <td>{adv.partyNameEn}</td>
                    <td className="whitespace-nowrap text-ql-ink-muted">{formatDate(adv.advanceDate)}</td>
                    <td className="ql-num text-right">{adv.grossAmountBdt}</td>
                    <td className="ql-num text-right text-ql-accent">{adv.allocatedBdt}</td>
                    <td className="ql-num text-right font-semibold text-ql-ink">{adv.unappliedBdt}</td>
                    <td>
                      {adv.status === 'OPEN' ? (
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-ql-warning/25 bg-ql-warning-soft px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-ql-warning">
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ql-warning" aria-hidden="true" />
                          {L('Open', 'চলমান')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-ql-accent/25 bg-ql-accent-soft px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-ql-accent">
                          <CheckCircle2 size={12} aria-hidden="true" /> {L('Fully Applied', 'পূর্ণ সমন্বিত')}
                        </span>
                      )}
                    </td>
                    <td className="text-right">
                      {canPost && adv.status === 'OPEN' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setKnockOffAdvance(adv);
                            setKnockOffDocId('');
                            setKnockOffAmountBdt(adv.unappliedBdt);
                          }}
                          className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12px]"
                        >
                          <ArrowRightLeft size={12} /> {L('Knock off invoice', 'চালান সমন্বয়')}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTableContainer>
        ) : null}
      </div>

      <InstitutionalVoucherModal
        open={Boolean(printingReceipt && receiptVoucherData)}
        onClose={() => setPrintingReceipt(null)}
        voucher={receiptVoucherData}
        locale={locale}
      />
    </section>
  );
}
