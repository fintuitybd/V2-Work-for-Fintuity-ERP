import { Printer } from 'lucide-react';
import { Dialog } from '../../components/ui/Dialog';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { type Party } from '../../masters/api';
import type { TreasuryCertificate } from '../../treasury/api';
import { INPUT_CLASS } from '../setup/setupUi';

type Props = {
  L: (en: string, bn: string) => string;
  busy: boolean;
  customerBaseBdt: string;
  customerCertDate: string;
  customerCertNo: string;
  customerEvidence: string;
  customerModalOpen: boolean;
  customerPartyId: string;
  customerTaxBdt: string;
  customers: Party[];
  deductionCompanyAddress: string;
  deductionCompanyBin: string;
  deductionCompanyName: string;
  handleRecordCustomer: () => Promise<void>;
  locale: import('../../core/i18n').Locale;
  printModalOpen: boolean;
  selected: TreasuryCertificate | null;
  setCustomerBaseBdt: import('react').Dispatch<import('react').SetStateAction<string>>;
  setCustomerCertDate: import('react').Dispatch<import('react').SetStateAction<string>>;
  setCustomerCertNo: import('react').Dispatch<import('react').SetStateAction<string>>;
  setCustomerEvidence: import('react').Dispatch<import('react').SetStateAction<string>>;
  setCustomerModalOpen: import('react').Dispatch<import('react').SetStateAction<boolean>>;
  setCustomerPartyId: import('react').Dispatch<import('react').SetStateAction<string>>;
  setCustomerTaxBdt: import('react').Dispatch<import('react').SetStateAction<string>>;
  setPrintModalOpen: import('react').Dispatch<import('react').SetStateAction<boolean>>;
};

export function CertificateDocumentDialogs({
  L,
  busy,
  customerBaseBdt,
  customerCertDate,
  customerCertNo,
  customerEvidence,
  customerModalOpen,
  customerPartyId,
  customerTaxBdt,
  customers,
  deductionCompanyAddress,
  deductionCompanyBin,
  deductionCompanyName,
  handleRecordCustomer,
  locale,
  printModalOpen,
  selected,
  setCustomerBaseBdt,
  setCustomerCertDate,
  setCustomerCertNo,
  setCustomerEvidence,
  setCustomerModalOpen,
  setCustomerPartyId,
  setCustomerTaxBdt,
  setPrintModalOpen,
}: Props) {
  return (
    <>
      <Dialog
        open={customerModalOpen}
        onClose={() => setCustomerModalOpen(false)}
        size="md"
        title={L('Record Customer Mushak 6.6 Certificate', 'গ্রাহকের মূসক ৬.৬ সনদ রেকর্ড করুন')}
        description={L(
          'Record the VDS certificate issued by your customer upon payment. This backs your decreasing adjustment claim in Note 29 of the Mushak 9.1 VAT Return.',
          'পরিশোধের সময় গ্রাহক কর্তৃক ইস্যুকৃত ভিডিএস সনদ রেকর্ড করুন। এটি মূসক ৯.১ রিটার্নের নোট ২৯ হ্রাসকারী সমন্বয়ের ভিত্তি হিসেবে কাজ করে।',
        )}
        footer={
          <>
            <button
              type="button"
              onClick={() => setCustomerModalOpen(false)}
              className="ql-btn ql-btn-ghost min-h-10 text-[13px]"
            >
              {L('Cancel', 'বাতিল')}
            </button>
            <button
              type="button"
              disabled={busy || !customerPartyId || !customerCertNo.trim() || !customerTaxBdt}
              onClick={() => void handleRecordCustomer()}
              className="ql-btn ql-btn-primary min-h-10 text-[13px]"
            >
              {L('Save Certificate', 'সনদ সংরক্ষণ করুন')}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-[13px]">
          <p className="ql-badge ql-badge-neutral">{L('Mushak 9.1 Note 29', 'মূসক ৯.১ নোট ২৯')}</p>
          <label className="block">
            <span className="mb-1 block font-semibold text-ql-ink-muted">{L('Customer', 'গ্রাহক')}</span>
            <select
              className={INPUT_CLASS}
              value={customerPartyId}
              onChange={(e) => setCustomerPartyId(e.target.value)}
            >
              <option value="">{L('Select Customer', 'গ্রাহক নির্বাচন করুন')}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.nameEn} {c.bin ? `(BIN: ${c.bin})` : ''}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block font-semibold text-ql-ink-muted">{L('Certificate #', 'সনদ নম্বর')}</span>
              <input
                className={`${INPUT_CLASS} ql-num`}
                placeholder="6.6/2026-27/00142"
                value={customerCertNo}
                onChange={(e) => setCustomerCertNo(e.target.value)}
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-ql-ink-muted">{L('Issue Date', 'ইস্যুর তারিখ')}</span>
              <input
                type="date"
                className={INPUT_CLASS}
                value={customerCertDate}
                onChange={(e) => setCustomerCertDate(e.target.value)}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block font-semibold text-ql-ink-muted">
                {L('Taxable Base (BDT)', 'করযোগ্য ভিত্তি (টাকা)')}
              </span>
              <input
                className={`${INPUT_CLASS} ql-num`}
                type="number"
                step="0.01"
                placeholder="0.00"
                value={customerBaseBdt}
                onChange={(e) => setCustomerBaseBdt(e.target.value)}
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-ql-ink-muted">
                {L('VDS Deducted (BDT)', 'কর্তিত ভিডিএস (টাকা)')}
              </span>
              <input
                className={`${INPUT_CLASS} ql-num`}
                type="number"
                step="0.01"
                placeholder="0.00"
                value={customerTaxBdt}
                onChange={(e) => setCustomerTaxBdt(e.target.value)}
              />
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block font-semibold text-ql-ink-muted">
              {L('Scan / Evidence Reference', 'স্ক্যান / প্রমাণ রেফারেন্স')}
            </span>
            <input
              className={INPUT_CLASS}
              placeholder="evidence/customer-mushak66.pdf"
              value={customerEvidence}
              onChange={(e) => setCustomerEvidence(e.target.value)}
            />
          </label>
        </div>
      </Dialog>
      <Dialog
        open={Boolean(printModalOpen && selected)}
        onClose={() => setPrintModalOpen(false)}
        size="xl"
        title={L('Mushak 6.6 Certificate Preview', 'মূসক ৬.৬ সনদ প্রিভিউ')}
        description={L(
          'Statutory Certificate Preview · NBR Rule 40(1)(f)',
          'বিধিবদ্ধ সনদ প্রিভিউ · এনবিআর বিধি ৪০(১)(চ)',
        )}
        footer={
          <>
            <button
              type="button"
              onClick={() => setPrintModalOpen(false)}
              className="ql-btn ql-btn-ghost min-h-10 text-[13px]"
            >
              {L('Close', 'বন্ধ করুন')}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="ql-btn ql-btn-primary min-h-10 px-4 text-[13px]"
            >
              <Printer size={14} aria-hidden="true" /> {L('Print / Save PDF', 'প্রিন্ট / পিডিএফ')}
            </button>
          </>
        }
      >
        {selected ? (
          <div className="ql-print-sheet ql-mushak-paper space-y-6 rounded-ql-card border border-ql-border bg-white p-6 text-black sm:p-8">
            <style>{`
              @media print {
                #root { display: none !important; }
                .ql-print-sheet { border: 0 !important; box-shadow: none !important; padding: 0 !important; }
              }
            `}</style>
            <div className="space-y-1 text-center">
              <p className="text-[14px] font-semibold">গণপ্রজাতন্ত্রী বাংলাদেশ সরকার</p>
              <p className="text-[12px]">জাতীয় রাজস্ব বোর্ড</p>
              <h3 className="mt-2 text-[16px] font-bold">উৎসে কর কর্তন সনদপত্র</h3>
              <p className="text-[12px] text-neutral-700">[ বিধি ৪০ এর উপ-বিধি (১) এর দফা (চ) দ্রষ্টব্য ]</p>
              <p className="mt-1 ql-num text-[14px] font-bold text-neutral-900">মূসক-৬.৬</p>
            </div>

            <div className="flex flex-wrap justify-between gap-2 border-b border-neutral-300 pb-2 text-[12px]">
              <p>
                সনদপত্র নম্বর (Certificate No): <strong className="ql-num">{selected.certificateNumber}</strong>
              </p>
              <p>
                ইস্যুর তারিখ (Issue Date): <strong>{selected.certificateDate}</strong>
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 rounded-lg border border-neutral-300 bg-neutral-50 p-4 text-[12px] sm:grid-cols-2">
              <div>
                <p className="font-bold text-neutral-800">উৎসে কর কর্তনকারী কর্তৃপক্ষ (Deduction Authority):</p>
                <p className="mt-1 font-semibold">{deductionCompanyName}</p>
                <p className="text-neutral-700">
                  বিআইএন (BIN): <span className="ql-num">{deductionCompanyBin}</span>
                </p>
                <p className="text-neutral-700">ঠিকানা: {deductionCompanyAddress}</p>
              </div>
              <div>
                <p className="font-bold text-neutral-800">সরবরাহকারী / পক্ষ (Supplier / Party):</p>
                <p className="mt-1 font-semibold">{selected.partyNameEn}</p>
                <p className="text-neutral-700">
                  কোড (Code): <span className="ql-num">{selected.partyCode}</span>
                </p>
                <p className="text-neutral-700">দিক (Direction): {humanizeEnumLabel(selected.direction, locale)}</p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border border-neutral-300 text-left text-[12px]">
                <caption className="sr-only">{L('Mushak 6.6 deduction details', 'মূসক ৬.৬ কর্তনের বিবরণ')}</caption>
                <thead className="border-b border-neutral-300 bg-neutral-100">
                  <tr>
                    <th scope="col" className="border-r border-neutral-300 p-2 text-center">
                      ক্রমিক
                    </th>
                    <th scope="col" className="border-r border-neutral-300 p-2">
                      চালানপত্র / বিল নং
                    </th>
                    <th scope="col" className="border-r border-neutral-300 p-2">
                      তারিখ
                    </th>
                    <th scope="col" className="border-r border-neutral-300 p-2 text-right">
                      মূল্য (কর ব্যতীত)
                    </th>
                    <th scope="col" className="border-r border-neutral-300 p-2 text-right">
                      কর্তিত মূসক
                    </th>
                    <th scope="col" className="p-2">
                      ট্রেজারি চালান ও কোড
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="border-r border-neutral-300 p-2 text-center">১</td>
                    <td className="border-r border-neutral-300 p-2 ql-num">
                      {selected.originalDocumentNo ?? selected.paymentNumber ?? '—'}
                    </td>
                    <td className="border-r border-neutral-300 p-2">{selected.certificateDate}</td>
                    <td className="ql-num ql-money border-r border-neutral-300 p-2 text-right font-semibold">
                      ৳{selected.baseBdt}
                    </td>
                    <td className="ql-num ql-money border-r border-neutral-300 p-2 text-right font-bold text-black">
                      ৳{selected.taxBdt}
                    </td>
                    <td className="p-2 ql-num text-[12px]">
                      {selected.challanNumber ? (
                        <div>
                          <strong>{selected.challanNumber}</strong>
                          <div className="text-neutral-700">1/1141/0010/0311</div>
                        </div>
                      ) : (
                        L('Pending Deposit', 'জমার অপেক্ষায়')
                      )}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="rounded border border-neutral-300 bg-neutral-50 p-3 text-[12px] text-neutral-800">
              <p>
                প্রত্যয়ন করা যাইতেছে যে, উপরোল্লিখিত বিলের বিপরীতে প্রযোজ্য মূসক আইন, ২০১২ এর ধারা ৪৯ অনুযায়ী
                নির্ধারিত হারে উৎসে কর কর্তনপূর্বক সরকারি ট্রেজারিতে জমা প্রদান করা হইয়াছে।
              </p>
            </div>

            <div className="flex justify-between pt-10 text-[12px]">
              <div className="text-center">
                <div className="w-44 border-t border-neutral-400 pt-1 font-semibold">প্রস্তুতকারী (Prepared By)</div>
                <div className="text-[12px] text-neutral-700">{selected.createdByName}</div>
              </div>
              <div className="text-center">
                <div className="w-44 border-t border-neutral-400 pt-1 font-semibold">
                  দায়িত্বপ্রাপ্ত কর্মকর্তা (Officer)
                </div>
                <div className="text-[12px] text-neutral-700">সিলমোহর ও স্বাক্ষর</div>
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>
    </>
  );
}
