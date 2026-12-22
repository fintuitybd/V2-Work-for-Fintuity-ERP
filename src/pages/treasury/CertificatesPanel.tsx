import { FileCheck2, Printer, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { AuthCompany } from '../../auth/types';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized } from '../../core/i18n';
import { masterApi, type Party } from '../../masters/api';
import { usePreferences } from '../../preferences/AppPreferences';
import { type CompanyProfile } from '../../setup/api';
import type { TreasuryCertificate, TreasuryCertificateStatus } from '../../treasury/api';
import { treasuryApi } from '../../treasury/api';
import { todayIso } from '../purchases/purchasesUi';
import { apiErrorMessage, INPUT_CLASS } from '../setup/setupUi';
import { CertificateDocumentDialogs } from './CertificateDocumentDialogs';
import { CertificateRegister } from './CertificateRegister';
import { parseBdtToPoishaSafe, statusChip, TreasurySection } from './treasuryUi';

export function CertificatesPanel({
  companyId,
  activeCompany,
  companyProfile,
  canApprove,
  busy,
  onBusy,
  onError,
  onNotice,
}: {
  companyId: string;
  activeCompany: AuthCompany | null;
  companyProfile: CompanyProfile | null;
  canApprove: boolean;
  busy: boolean;
  onBusy: (value: boolean) => void;
  onError: (value: string | null) => void;
  onNotice: (value: string | null) => void;
}) {
  const { locale, money } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [entries, setEntries] = useState<TreasuryCertificate[]>([]);
  const [status, setStatus] = useState<TreasuryCertificateStatus | ''>('DRAFT');
  const [type, setType] = useState<'VDS' | 'TDS' | ''>('');
  const [direction, setDirection] = useState<'ISSUED' | 'RECEIVED' | ''>('');
  const [selected, setSelected] = useState<TreasuryCertificate | null>(null);
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState('');
  const [loading, setLoading] = useState(false);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [customers, setCustomers] = useState<Party[]>([]);
  const [customerPartyId, setCustomerPartyId] = useState('');
  const [customerCertNo, setCustomerCertNo] = useState('');
  const [customerCertDate, setCustomerCertDate] = useState(todayIso());
  const [customerBaseBdt, setCustomerBaseBdt] = useState('');
  const [customerTaxBdt, setCustomerTaxBdt] = useState('');
  const [customerEvidence, setCustomerEvidence] = useState('');

  useEffect(() => {
    if (!companyId) return;
    masterApi
      .parties(companyId, { type: 'CUSTOMER', pageSize: 100 })
      .then((res) => setCustomers(res.parties))
      .catch(() => {});
  }, [companyId]);

  const load = useCallback(async () => {
    setLoading(true);
    onError(null);
    try {
      const response = await treasuryApi.certificates(companyId, {
        ...(status ? { status } : {}),
        ...(type ? { type } : {}),
        ...(direction ? { direction } : {}),
        limit: 200,
      });
      setEntries(response.entries);
      setSelected((current) => response.entries.find((entry) => entry.id === current?.id) ?? null);
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, status, type, direction, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const cancel = async () => {
    if (!selected) return;
    onBusy(true);
    onError(null);
    onNotice(null);
    try {
      const response = await treasuryApi.cancelCertificate(companyId, selected.id, reason);
      setSelected(response.certificate);
      setReason('');
      await load();
      onNotice(L('Certificate cancelled with audit reason recorded.', 'অডিট কারণসহ প্রত্যয়নপত্রটি বাতিল করা হয়েছে।'));
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      onBusy(false);
    }
  };

  const reissue = async () => {
    if (!selected) return;
    onBusy(true);
    onError(null);
    onNotice(null);
    try {
      const response = await treasuryApi.reissueCertificate(companyId, selected.id, reason, evidence || null);
      setSelected(response.certificate);
      setReason('');
      setEvidence('');
      await load();
      onNotice(
        L(
          'Replacement certificate issued from the linked liability while retaining the superseded record in history.',
          'পূর্বের রেকর্ড ইতিহাসে রেখেই সংশ্লিষ্ট দায় থেকে প্রতিস্থাপন প্রত্যয়নপত্র ইস্যু করা হয়েছে।',
        ),
      );
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      onBusy(false);
    }
  };

  const handleRecordCustomer = async () => {
    if (!customerPartyId || !customerCertNo.trim() || !customerTaxBdt) return;
    const basePoisha = parseBdtToPoishaSafe(customerBaseBdt);
    const taxPoisha = parseBdtToPoishaSafe(customerTaxBdt);
    if (basePoisha === null || basePoisha < 0n || taxPoisha === null || taxPoisha <= 0n) {
      onError(
        L(
          'Enter valid BDT amounts for taxable base and withheld VDS.',
          'করযোগ্য ভিত্তি এবং কর্তিত ভিডিএস-এর জন্য বৈধ টাকার পরিমাণ লিখুন।',
        ),
      );
      return;
    }
    onBusy(true);
    onError(null);
    try {
      await treasuryApi.recordCustomerCertificate(companyId, {
        partyId: customerPartyId,
        certificateNumber: customerCertNo.trim(),
        certificateDate: customerCertDate,
        basePoisha: basePoisha.toString(),
        taxPoisha: taxPoisha.toString(),
        evidenceReference: customerEvidence.trim() || null,
      });
      setCustomerModalOpen(false);
      setCustomerCertNo('');
      setCustomerBaseBdt('');
      setCustomerTaxBdt('');
      await load();
      onNotice(
        L(
          'Customer Mushak 6.6 certificate recorded successfully. Linked to Mushak 9.1 Note 29 decreasing adjustment.',
          'গ্রাহকের মূসক ৬.৬ সনদ সফলভাবে রেকর্ড করা হয়েছে। মূসক ৯.১ নোট ২৯ হ্রাসকারী সমন্বয়ের সাথে সংযুক্ত হয়েছে।',
        ),
      );
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      onBusy(false);
    }
  };

  const deductionCompanyName =
    companyProfile?.legalName?.trim() ||
    activeCompany?.legalName?.trim() ||
    L('Active company profile unavailable', 'সক্রিয় কোম্পানির প্রোফাইল অনুপলব্ধ');
  const deductionCompanyBin = companyProfile?.bin?.trim() || activeCompany?.bin?.trim() || '—';
  const deductionCompanyAddress =
    companyProfile?.address?.trim() ||
    L('Address not configured in Company Profile', 'কোম্পানি প্রোফাইলে ঠিকানা নির্ধারিত নেই');

  return (
    <div className="space-y-4">
      <CertificateRegister
        L={L}
        direction={direction}
        entries={entries}
        load={load}
        loading={loading}
        locale={locale}
        money={money}
        selected={selected}
        setCustomerModalOpen={setCustomerModalOpen}
        setDirection={setDirection}
        setEvidence={setEvidence}
        setReason={setReason}
        setSelected={setSelected}
        setStatus={setStatus}
        setType={setType}
        status={status}
        type={type}
      />

      {selected ? (
        <TreasurySection
          title={`${L('Certificate', 'প্রত্যয়নপত্র')} ${selected.certificateNumber}`}
          subtitle={`${selected.certificateType} · ${humanizeEnumLabel(selected.direction, locale)} · ${selected.partyNameEn}`}
          action={
            <div className="flex items-center gap-2">
              {statusChip(selected.status, locale)}
              <button
                type="button"
                className="ql-btn ql-btn-secondary min-h-10 px-3 text-[12px]"
                onClick={() => setPrintModalOpen(true)}
              >
                <Printer size={14} aria-hidden="true" /> {L('Mushak 6.6 Preview', 'মূসক ৬.৬ প্রিভিউ')}
              </button>
            </div>
          }
        >
          <div className="grid gap-2 text-[13px] sm:grid-cols-4">
            <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2">
              <p className="text-[12px] text-ql-ink-muted">{L('Source bill', 'উৎস বিল')}</p>
              <p className="ql-num mt-1 text-ql-ink">{selected.originalDocumentNo ?? '—'}</p>
            </div>
            <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2">
              <p className="text-[12px] text-ql-ink-muted">{L('Payment', 'পরিশোধ')}</p>
              <p className="ql-num mt-1 text-ql-ink">{selected.paymentNumber ?? '—'}</p>
            </div>
            <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2">
              <p className="text-[12px] text-ql-ink-muted">{L('Base', 'ভিত্তি')}</p>
              <p className="ql-num mt-1 text-ql-ink">{money(BigInt(selected.basePoisha || '0'))}</p>
            </div>
            <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2">
              <p className="text-[12px] text-ql-ink-muted">{L('Tax', 'কর')}</p>
              <p className="ql-num mt-1 font-semibold text-ql-ink">{money(BigInt(selected.taxPoisha || '0'))}</p>
            </div>
          </div>
          <p className="mt-3 text-[12px] leading-relaxed text-ql-ink-muted">
            {L(
              'Prepared from the linked withholding liability. Cancellation or reissue appends an audit record while preserving the original entry.',
              'সংশ্লিষ্ট উৎসে কর দায় থেকে প্রস্তুত। বাতিল বা পুনঃইস্যু করলে পূর্বের এন্ট্রি অক্ষুণ্ণ রেখে অডিট রেকর্ড যুক্ত হয়।',
            )}
          </p>
          {canApprove && selected.status === 'DRAFT' ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                  {L('Cancellation / reissue reason', 'বাতিল বা পুনঃইস্যুর কারণ')}
                </span>
                <input
                  className={INPUT_CLASS}
                  value={reason}
                  maxLength={500}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                  {L('Replacement evidence reference (optional)', 'প্রতিস্থাপন প্রমাণ রেফারেন্স (ঐচ্ছিক)')}
                </span>
                <input
                  className={INPUT_CLASS}
                  value={evidence}
                  maxLength={500}
                  onChange={(event) => setEvidence(event.target.value)}
                />
              </label>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <button
                  type="button"
                  className="ql-btn ql-btn-secondary min-h-11 text-[13px]"
                  disabled={busy || reason.trim().length < 3}
                  onClick={() => void cancel()}
                >
                  <XCircle size={15} aria-hidden="true" /> {L('Cancel draft', 'খসড়া বাতিল করুন')}
                </button>
                <button
                  type="button"
                  className="ql-btn ql-btn-primary min-h-11 text-[13px]"
                  disabled={busy || reason.trim().length < 3}
                  onClick={() => void reissue()}
                >
                  <FileCheck2 size={15} aria-hidden="true" />{' '}
                  {L('Cancel and reissue draft', 'বাতিল করে নতুন খসড়া ইস্যু করুন')}
                </button>
              </div>
            </div>
          ) : null}
          {selected.status === 'CANCELLED' && canApprove && selected.challanId ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                  {L('Reissue reason', 'পুনঃইস্যুর কারণ')}
                </span>
                <input
                  className={INPUT_CLASS}
                  value={reason}
                  maxLength={500}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
              <div className="flex items-end">
                <button
                  type="button"
                  className="ql-btn ql-btn-primary min-h-11 text-[13px]"
                  disabled={busy || reason.trim().length < 3}
                  onClick={() => void reissue()}
                >
                  <FileCheck2 size={15} aria-hidden="true" /> {L('Reissue draft', 'পুনঃইস্যু করুন')}
                </button>
              </div>
            </div>
          ) : null}
        </TreasurySection>
      ) : null}

      <CertificateDocumentDialogs
        L={L}
        busy={busy}
        customerBaseBdt={customerBaseBdt}
        customerCertDate={customerCertDate}
        customerCertNo={customerCertNo}
        customerEvidence={customerEvidence}
        customerModalOpen={customerModalOpen}
        customerPartyId={customerPartyId}
        customerTaxBdt={customerTaxBdt}
        customers={customers}
        deductionCompanyAddress={deductionCompanyAddress}
        deductionCompanyBin={deductionCompanyBin}
        deductionCompanyName={deductionCompanyName}
        handleRecordCustomer={handleRecordCustomer}
        locale={locale}
        printModalOpen={printModalOpen}
        selected={selected}
        setCustomerBaseBdt={setCustomerBaseBdt}
        setCustomerCertDate={setCustomerCertDate}
        setCustomerCertNo={setCustomerCertNo}
        setCustomerEvidence={setCustomerEvidence}
        setCustomerModalOpen={setCustomerModalOpen}
        setCustomerPartyId={setCustomerPartyId}
        setCustomerTaxBdt={setCustomerTaxBdt}
        setPrintModalOpen={setPrintModalOpen}
      />
    </div>
  );
}
