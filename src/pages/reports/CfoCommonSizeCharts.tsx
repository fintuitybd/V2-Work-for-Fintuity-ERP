type Props = {
  L: (en: string, bn: string) => string;
  analytics: {
    revP: bigint;
    totalAssetsP: bigint;
    revN: number;
    assetsN: number;
  };
  commonSizeBs: { label: string; poisha: bigint; barTone: string }[];
  commonSizePnl: { label: string; poisha: bigint; barTone: string }[];
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
};

export function CfoCommonSizeCharts({ L, analytics, commonSizeBs, commonSizePnl, money }: Props) {
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="ql-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-[15px] font-semibold text-ql-ink">
                {L('Common-Size Income Statement', 'কমন-সাইজ আয় বিবরণী')}
              </h3>
              <p className="text-[12px] text-ql-ink-muted">
                {L('All lines indexed to Revenue = 100.0%', 'মোট রাজস্বকে ১০০% ধরে শতকরা বিশ্লেষণ')}
              </p>
            </div>
            <span className="ql-badge ql-badge-neutral ql-num">{money(analytics.revP)}</span>
          </div>
          <div className="space-y-2.5">
            {commonSizePnl.map((row) => {
              const pct = analytics.revN > 0 ? (Number(row.poisha) / analytics.revN) * 100 : null;
              const width = pct !== null ? Math.min(100, Math.max(0, Math.abs(pct))) : 0;
              return (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-medium text-ql-ink">{row.label}</span>
                    <span className="ql-num text-ql-ink-muted">
                      {money(row.poisha)} ·{' '}
                      <strong className="text-ql-ink">{pct !== null ? `${pct.toFixed(1)}%` : '—'}</strong>
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-ql-surface-muted">
                    <div className={`h-full rounded-full ${row.barTone}`} style={{ width: `${width}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="ql-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-[15px] font-semibold text-ql-ink">
                {L('Common-Size Balance Sheet', 'কমন-সাইজ আর্থিক অবস্থান বিবরণী')}
              </h3>
              <p className="text-[12px] text-ql-ink-muted">
                {L(
                  'Asset, liability & equity mix as % of Total Assets',
                  'মোট সম্পদের শতাংশ হিসেবে সম্পদ, দায় ও ইকুইটি কাঠামো',
                )}
              </p>
            </div>
            <span className="ql-badge ql-badge-neutral ql-num">{money(analytics.totalAssetsP)}</span>
          </div>
          <div className="space-y-2.5">
            {commonSizeBs.map((row) => {
              const pct = analytics.assetsN > 0 ? (Number(row.poisha) / analytics.assetsN) * 100 : null;
              const width = pct !== null ? Math.min(100, Math.max(0, Math.abs(pct))) : 0;
              return (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-medium text-ql-ink">{row.label}</span>
                    <span className="ql-num text-ql-ink-muted">
                      {money(row.poisha)} ·{' '}
                      <strong className="text-ql-ink">{pct !== null ? `${pct.toFixed(1)}%` : '—'}</strong>
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-ql-surface-muted">
                    <div className={`h-full rounded-full ${row.barTone}`} style={{ width: `${width}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </>
  );
}
