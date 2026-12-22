import { Contrast, Globe2, Moon, SlidersHorizontal, Sun } from 'lucide-react';
import type { AppSettings } from '../core/types';

type Props = {
  L: (en: string, bn: string) => string;
  grouping: 'LAKH_CRORE' | 'MILLIONS';
  locale: import('../core/i18n').Locale;
  numeralScript: 'latin' | 'bn';
  sampleMoney: string;
  securityOnly: boolean;
  setGrouping: (grouping: AppSettings['grouping']) => void;
  setLocale: (locale: import('../core/i18n').Locale) => void;
  setNumeralScript: (numeral: AppSettings['numeral']) => void;
  setTheme: (theme: AppSettings['theme']) => void;
  theme: 'LIGHT' | 'DARK' | 'CONTRAST';
};

export function DisplayPreferences({
  L,
  grouping,
  locale,
  numeralScript,
  sampleMoney,
  securityOnly,
  setGrouping,
  setLocale,
  setNumeralScript,
  setTheme,
  theme,
}: Props) {
  return (
    <>
      {!securityOnly ? (
        <section className="ql-card p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-[17px] font-semibold text-ql-ink">
                <SlidersHorizontal size={17} aria-hidden="true" />
                {L('Display & number preferences', 'প্রদর্শন ও সংখ্যা পছন্দ')}
              </h2>
              <p className="mt-1 text-[13px] text-ql-ink-muted">
                {L(
                  'Saved per browser and applied immediately across ledgers, invoices, and statutory reports.',
                  'ব্রাউজারে সংরক্ষিত হয় এবং লেজার, চালান ও বিধিবদ্ধ রিপোর্টে সাথে সাথে কার্যকর হয়।',
                )}
              </p>
            </div>
            <span className="ql-badge ql-badge-neutral ql-num">
              {L('Sample:', 'নমুনা:')} {sampleMoney}
            </span>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <fieldset className="space-y-2">
              <legend className="text-[13px] font-semibold text-ql-ink">{L('Theme', 'থিম')}</legend>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={L('Theme', 'থিম')}>
                {(
                  [
                    { id: 'LIGHT', label: L('Light', 'লাইট'), icon: Sun },
                    { id: 'DARK', label: L('Dark', 'ডার্ক'), icon: Moon },
                    { id: 'CONTRAST', label: L('Contrast', 'বৈসাদৃশ্য'), icon: Contrast },
                  ] as const
                ).map(({ id, label, icon: Icon }) => {
                  const active = theme === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setTheme(id)}
                      className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-ql-control border px-3 text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${
                        active
                          ? 'border-ql-brand bg-ql-brand text-ql-brand-ink'
                          : 'border-ql-border-strong bg-ql-surface text-ql-ink hover:bg-ql-surface-muted'
                      }`}
                    >
                      <Icon size={14} aria-hidden="true" />
                      {label}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="text-[13px] font-semibold text-ql-ink">{L('Language', 'ভাষা')}</legend>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={L('Language', 'ভাষা')}>
                {(
                  [
                    { id: 'en-BD', label: 'English (en-BD)' },
                    { id: 'bn-BD', label: 'বাংলা (bn-BD)' },
                  ] as const
                ).map((option) => {
                  const active = locale === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setLocale(option.id)}
                      className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-ql-control border px-3 text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${
                        active
                          ? 'border-ql-brand bg-ql-brand text-ql-brand-ink'
                          : 'border-ql-border-strong bg-ql-surface text-ql-ink hover:bg-ql-surface-muted'
                      }`}
                    >
                      <Globe2 size={14} aria-hidden="true" />
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="text-[13px] font-semibold text-ql-ink">{L('Numeral script', 'সংখ্যা লিপি')}</legend>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={L('Numeral script', 'সংখ্যা লিপি')}>
                {(
                  [
                    { id: 'latin', label: L('0–9 (Latin)', '০–৯ (ইংরেজি)') },
                    { id: 'bn', label: L('০–৯ (Bangla)', '০–৯ (বাংলা)') },
                  ] as const
                ).map((option) => {
                  const active = numeralScript === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setNumeralScript(option.id)}
                      className={`ql-num inline-flex min-h-10 items-center justify-center rounded-ql-control border px-3 text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${
                        active
                          ? 'border-ql-brand bg-ql-brand text-ql-brand-ink'
                          : 'border-ql-border-strong bg-ql-surface text-ql-ink hover:bg-ql-surface-muted'
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="text-[13px] font-semibold text-ql-ink">{L('Digit grouping', 'সংখ্যা বিন্যাস')}</legend>
              <div
                className="grid grid-cols-2 gap-2"
                role="radiogroup"
                aria-label={L('Digit grouping', 'সংখ্যা বিন্যাস')}
              >
                {(
                  [
                    { id: 'LAKH_CRORE', label: L('Lakh / Crore (12,34,567)', 'লাখ / কোটি (১২,৩৪,৫৬৭)') },
                    { id: 'MILLIONS', label: L('Millions (1,234,567)', 'মিলিয়ন (১,২৩৪,৫৬৭)') },
                  ] as const
                ).map((option) => {
                  const active = grouping === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setGrouping(option.id)}
                      className={`ql-num inline-flex min-h-10 items-center justify-center rounded-ql-control border px-3 text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${
                        active
                          ? 'border-ql-brand bg-ql-brand text-ql-brand-ink'
                          : 'border-ql-border-strong bg-ql-surface text-ql-ink hover:bg-ql-surface-muted'
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </div>
        </section>
      ) : null}
    </>
  );
}
