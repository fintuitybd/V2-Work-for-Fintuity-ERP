import { RefreshCw, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import type { TreasuryProof } from '../../treasury/api';
import { treasuryApi } from '../../treasury/api';
import { ProofRow, todayIso } from '../purchases/purchasesUi';
import { apiErrorMessage, INPUT_CLASS, Notice } from '../setup/setupUi';
import { TableLoadingSkeleton, TreasurySection } from './treasuryUi';

export function ProofPanel({
  companyId,
  canView,
  onError,
}: {
  companyId: string;
  canView: boolean;
  onError: (value: string | null) => void;
}) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [asOf, setAsOf] = useState(todayIso());
  const [proof, setProof] = useState<TreasuryProof | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    onError(null);
    try {
      const response = await treasuryApi.proof(companyId, asOf);
      setProof(response.proof);
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, asOf, canView, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!canView)
    return (
      <Notice
        message={L(
          'You do not have permission to view treasury reconciliation.',
          'ট্রেজারি মিলকরণ দেখার অনুমতি আপনার নেই।',
        )}
        tone="warning"
      />
    );

  return (
    <div className="space-y-4">
      <TreasurySection
        title={L('Treasury control reconciliation', 'ট্রেজারি নিয়ন্ত্রণ মিলকরণ')}
        subtitle={L(
          'Pending liabilities reconciled against VDS, TDS, and reverse-charge control accounts',
          'অপেক্ষমাণ দায় এবং ভিডিএস, টিডিএস ও রিভার্স-চার্জ কন্ট্রোল হিসাবের মিলকরণ',
        )}
        action={
          <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden="true" /> {L('Refresh', 'রিফ্রেশ')}
          </button>
        }
      >
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
              {L('As-of date', 'হিসাবের তারিখ')}
            </span>
            <input type="date" className={INPUT_CLASS} value={asOf} onChange={(event) => setAsOf(event.target.value)} />
          </label>
          <div className="flex items-end">
            <p className="text-[12px] text-ql-ink-muted">
              {L(
                'Outstanding liabilities reconciled to the general ledger.',
                'অপেক্ষমাণ দায় সাধারণ খতিয়ানের সাথে মিলানো হয়েছে।',
              )}
            </p>
          </div>
        </div>
        {loading && !proof ? (
          <div className="mt-4">
            <TableLoadingSkeleton rows={4} />
          </div>
        ) : proof ? (
          <>
            <div className="mt-4 space-y-2">
              <ProofRow
                label={L('VDS payable', 'প্রদেয় ভিডিএস')}
                gl={`${proof.taxes.VDS.glBdt} BDT`}
                subledger={`${proof.taxes.VDS.pendingBdt} BDT pending`}
                difference={`${proof.taxes.VDS.differenceBdt} BDT`}
                agrees={proof.taxes.VDS.agrees}
              />
              <ProofRow
                label={L('TDS payable', 'প্রদেয় টিডিএস')}
                gl={`${proof.taxes.TDS.glBdt} BDT`}
                subledger={`${proof.taxes.TDS.pendingBdt} BDT pending`}
                difference={`${proof.taxes.TDS.differenceBdt} BDT`}
                agrees={proof.taxes.TDS.agrees}
              />
              <ProofRow
                label={L('Reverse-charge VAT payable', 'প্রদেয় রিভার্স-চার্জ ভ্যাট')}
                gl={`${proof.taxes.REVERSE_CHARGE.glBdt} BDT`}
                subledger={`${proof.taxes.REVERSE_CHARGE.pendingBdt} BDT pending`}
                difference={`${proof.taxes.REVERSE_CHARGE.differenceBdt} BDT`}
                agrees={proof.taxes.REVERSE_CHARGE.agrees}
              />
              <ProofRow
                label={L('Treasury deposit register', 'ট্রেজারি জমা রেজিস্টার')}
                gl={`${proof.challans.postedBdt} BDT posted`}
                subledger={`${proof.challans.depositedLiabilityBdt} BDT liabilities in posted challans`}
                difference={`${proof.challans.differenceBdt} BDT`}
                agrees={proof.challans.agrees}
              />
            </div>
            <div className="mt-4 grid gap-2 text-[13px] sm:grid-cols-3">
              <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2">
                <p className="text-[12px] text-ql-ink-muted">{L('Deposited liabilities', 'জমাকৃত দায়')}</p>
                <p className="ql-num mt-1 font-semibold text-ql-ink">
                  {proof.taxes.VDS.depositedBdt} VDS / {proof.taxes.TDS.depositedBdt} TDS
                </p>
              </div>
              <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2">
                <p className="text-[12px] text-ql-ink-muted">
                  {L('Prepared certificates', 'প্রস্তুতকৃত প্রত্যয়নপত্র')}
                </p>
                <p className="ql-num mt-1 text-ql-ink">
                  {proof.certificates.draftCount} · {proof.certificates.draftBdt} BDT tax
                </p>
              </div>
              <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2">
                <p className="text-[12px] text-ql-ink-muted">{L('Certificate status', 'প্রত্যয়নপত্রের অবস্থা')}</p>
                <p className="mt-1 flex items-center gap-1.5 text-ql-ink">
                  <ShieldCheck size={14} aria-hidden="true" className="text-ql-accent" />
                  {/^[A-Z0-9_]+$/.test(proof.certificates.label)
                    ? humanizeEnumLabel(proof.certificates.label, locale)
                    : proof.certificates.label}
                </p>
              </div>
            </div>
          </>
        ) : null}
      </TreasurySection>
    </div>
  );
}
