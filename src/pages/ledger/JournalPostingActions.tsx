import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { BalanceBeamSvg, poishaToWords } from '../../components/ui/WorkstationVisuals';
import { poishaToBdtString } from './ledgerUi';

type Props = {
  L: (en: string, bn: string) => string;
  busy: 'SAVE' | 'SUBMIT' | 'POST' | null;
  executeAction: (action: 'SAVE' | 'SUBMIT' | 'POST') => Promise<void>;
  locale: import('../../core/i18n').Locale;
  pendingAction: 'SUBMIT' | 'POST' | null;
  setPendingAction: import('react').Dispatch<import('react').SetStateAction<'SUBMIT' | 'POST' | null>>;
  totals: { debit: bigint; credit: bigint; difference: bigint; balanced: boolean; invalid: boolean };
};

export function JournalPostingActions({
  L,
  busy,
  executeAction,
  locale,
  pendingAction,
  setPendingAction,
  totals,
}: Props) {
  return (
    <>
      <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="space-y-3 rounded-xl border border-ql-border bg-ql-surface-muted p-4 text-[13px]">
          <dl className="grid gap-3 sm:grid-cols-3">
            <div>
              <dt
                className={`text-[12px] font-semibold text-ql-ink-subtle ${locale === 'bn-BD' ? '' : 'uppercase tracking-[0.05em]'}`}
              >
                {L('Debit total', 'ডেবিট মোট')}
              </dt>
              <dd className="mt-1 ql-num text-[16px] font-semibold text-ql-ink">{poishaToBdtString(totals.debit)}</dd>
            </div>
            <div>
              <dt
                className={`text-[12px] font-semibold text-ql-ink-subtle ${locale === 'bn-BD' ? '' : 'uppercase tracking-[0.05em]'}`}
              >
                {L('Credit total', 'ক্রেডিট মোট')}
              </dt>
              <dd className="mt-1 ql-num text-[16px] font-semibold text-ql-ink">{poishaToBdtString(totals.credit)}</dd>
            </div>
            <div>
              <dt
                className={`text-[12px] font-semibold text-ql-ink-subtle ${locale === 'bn-BD' ? '' : 'uppercase tracking-[0.05em]'}`}
              >
                {L('Difference', 'পার্থক্য')}
              </dt>
              <dd
                className={`mt-1 ql-num text-[16px] font-semibold ${totals.difference === 0n ? 'text-ql-success-ink' : 'text-ql-danger-ink'}`}
              >
                {poishaToBdtString(totals.difference)}
              </dd>
            </div>
          </dl>
          {totals.debit > 0n ? (
            <p className="border-t border-ql-border pt-2.5 text-[12px] text-ql-ink-muted">
              <strong className="text-ql-ink">{L('Amount in words:', 'কথায় পরিমাণ:')}</strong>{' '}
              {poishaToWords(totals.debit, locale)}
            </p>
          ) : null}
        </div>
        <BalanceBeamSvg debitPoisha={totals.debit} creditPoisha={totals.credit} locale={locale} />
      </div>
      <ConfirmDialog
        open={pendingAction !== null}
        onCancel={() => setPendingAction(null)}
        onConfirm={() => {
          const action = pendingAction;
          setPendingAction(null);
          if (action) void executeAction(action);
        }}
        locale={locale}
        loading={busy !== null}
        tone={pendingAction === 'POST' ? 'brand' : 'warning'}
        title={
          pendingAction === 'SUBMIT'
            ? L('Submit journal for approval?', 'অনুমোদনের জন্য জার্নাল জমা দেবেন?')
            : L('Post journal to ledger?', 'লেজারে জার্নাল পোস্ট করবেন?')
        }
        description={
          pendingAction === 'SUBMIT'
            ? L(
                'Submit this journal for approval? Its content will be locked and cannot be edited.',
                'এই জার্নালটি অনুমোদনের জন্য জমা দেবেন? এর বিষয়বস্তু লক হয়ে যাবে এবং সম্পাদনা করা যাবে না।',
              )
            : L(
                'Post this journal to the ledger? Posted journals cannot be edited or deleted; corrections require a linked reversal.',
                'এই জার্নালটি লেজারে পোস্ট করবেন? পোস্ট করা জার্নাল সম্পাদনা বা মুছে ফেলা যাবে না; সংশোধনের জন্য লিংকড রিভার্সাল প্রয়োজন।',
              )
        }
        confirmLabel={pendingAction === 'SUBMIT' ? L('Submit', 'জমা দিন') : L('Post to ledger', 'লেজারে পোস্ট')}
      />
    </>
  );
}
