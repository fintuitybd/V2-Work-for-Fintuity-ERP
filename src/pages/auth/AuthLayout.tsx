import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, CircleAlert, Contrast, Globe2, Moon, ShieldCheck, Sun } from 'lucide-react';
import { BRAND_NAME, FintuityLogo, FintuityMark } from '../../components/brand/FintuityBrand';
import {
  loadPreferredLocale,
  loadStoredPreferences,
  MARKETING_LOCALE_KEY,
  savePreferredLocale,
  saveStoredPreferences,
} from '../../core/storage/preferences';
import { localized } from '../../core/i18n';
import type { AppSettings } from '../../core/types';

export interface AuthUiState {
  locale: AppSettings['locale'];
  theme: AppSettings['theme'];
  L: (en: string, bn: string) => string;
  setLocale: (locale: AppSettings['locale']) => void;
  setTheme: (theme: AppSettings['theme']) => void;
  toggleTheme: () => void;
}

const THEME_SEQUENCE: readonly AppSettings['theme'][] = ['LIGHT', 'DARK', 'CONTRAST'];

export function useAuthUi(): AuthUiState {
  const stored = loadStoredPreferences();
  const [locale, setLocaleState] = useState<AppSettings['locale']>(loadPreferredLocale);
  const [theme, setThemeState] = useState<AppSettings['theme']>(stored.theme ?? 'LIGHT');

  useEffect(() => {
    const root = document.documentElement;
    root.lang = locale;
    root.dataset.locale = locale;
    root.dataset.theme = theme;
    root.classList.toggle('dark', theme === 'DARK');
    root.classList.toggle('hc', theme === 'CONTRAST');
    root.style.colorScheme = theme === 'DARK' ? 'dark' : 'light';
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute(
        'content',
        theme === 'DARK' ? '#06111B' : theme === 'CONTRAST' ? '#FFFFFF' : '#F3F6F3',
      );
    }
    saveStoredPreferences({ ...loadStoredPreferences(), locale, theme });
    try {
      window.localStorage.setItem(MARKETING_LOCALE_KEY, locale);
    } catch {
      // Ignore blocked storage.
    }
  }, [locale, theme]);

  const setLocale = useCallback((next: AppSettings['locale']) => {
    savePreferredLocale(next);
    setLocaleState(next);
  }, []);
  const setTheme = useCallback((next: AppSettings['theme']) => setThemeState(next), []);
  const toggleTheme = useCallback(
    () =>
      setThemeState((current) => {
        const index = THEME_SEQUENCE.indexOf(current);
        return THEME_SEQUENCE[(index + 1) % THEME_SEQUENCE.length] ?? 'LIGHT';
      }),
    [],
  );

  return {
    locale,
    theme,
    L: (en, bn) => localized(locale, en, bn),
    setLocale,
    setTheme,
    toggleTheme,
  };
}

export function AuthLayout({
  ui,
  title,
  subtitle,
  children,
  footer,
  wide = false,
}: {
  ui: AuthUiState;
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const previousTitle = document.title;
    const existingRobots = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const previousRobots = existingRobots?.getAttribute('content') ?? null;
    let createdRobots: HTMLMetaElement | null = null;

    document.title = title.includes(BRAND_NAME) ? title : `${title} — ${BRAND_NAME}`;
    if (existingRobots) {
      existingRobots.setAttribute('content', 'noindex,nofollow');
    } else {
      createdRobots = document.createElement('meta');
      createdRobots.name = 'robots';
      createdRobots.content = 'noindex,nofollow';
      document.head.appendChild(createdRobots);
    }

    return () => {
      document.title = previousTitle;
      if (createdRobots) {
        createdRobots.remove();
      } else if (existingRobots && previousRobots !== null) {
        existingRobots.setAttribute('content', previousRobots);
      }
    };
  }, [title]);

  return (
    <div className="ql-theme ql-auth min-h-screen bg-ql-paper px-4 py-6 text-ql-ink sm:px-6 lg:px-8">
      <div className="mx-auto flex min-h-[calc(100vh-3rem)] max-w-6xl flex-col">
        <header className="sticky top-3 z-20 flex items-center justify-between gap-4 rounded-ql-card border border-ql-border/80 bg-ql-paper/90 px-4 py-2.5 shadow-ql-card backdrop-blur-md dark:bg-ql-surface/85 [.hc_&]:bg-ql-surface [.hc_&]:backdrop-blur-none">
          <Link
            to="/login"
            className="flex min-h-11 items-center gap-2.5 rounded-ql-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
          >
            <span className="flex flex-col gap-1">
              <FintuityLogo height={48} className="max-w-[210px]" />
              <span className="block text-[12px] font-medium text-ql-ink-muted">
                {ui.L('Finance & tax operating system', 'অর্থ ও কর পরিচালনা ব্যবস্থা')}
              </span>
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => ui.setLocale(ui.locale === 'bn-BD' ? 'en-BD' : 'bn-BD')}
              className="ql-btn ql-btn-secondary min-h-9 px-3 text-[13px]"
              aria-label={`${ui.locale === 'bn-BD' ? 'English' : 'Bangla'} — ${ui.L('switch language', 'ভাষা পরিবর্তন')}`}
            >
              <Globe2 size={15} aria-hidden="true" className="text-ql-accent" />
              {ui.locale === 'bn-BD' ? 'English' : 'বাংলা'}
            </button>
            <button
              type="button"
              onClick={ui.toggleTheme}
              className="ql-btn ql-btn-secondary min-h-9 px-3 text-[13px]"
              aria-label={
                ui.theme === 'LIGHT'
                  ? ui.L('Theme: Light. Switch to Dark theme', 'থিম: লাইট। ডার্ক থিমে পরিবর্তন করুন')
                  : ui.theme === 'DARK'
                    ? ui.L('Theme: Dark. Switch to High Contrast theme', 'থিম: ডার্ক। উচ্চ বৈসাদৃশ্য থিমে পরিবর্তন করুন')
                    : ui.L('Theme: High Contrast. Switch to Light theme', 'থিম: উচ্চ বৈসাদৃশ্য। লাইট থিমে পরিবর্তন করুন')
              }
            >
              {ui.theme === 'DARK' ? (
                <Moon size={15} aria-hidden="true" />
              ) : ui.theme === 'CONTRAST' ? (
                <Contrast size={15} aria-hidden="true" />
              ) : (
                <Sun size={15} aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {ui.theme === 'DARK'
                  ? ui.L('Dark', 'ডার্ক')
                  : ui.theme === 'CONTRAST'
                    ? ui.L('Contrast', 'বৈসাদৃশ্য')
                    : ui.L('Light', 'লাইট')}
              </span>
            </button>
          </div>
        </header>

        <main className="flex flex-1 items-center justify-center py-8 lg:py-12">
          <div className={`ql-fluid-enter grid w-full gap-10 ${wide ? 'max-w-5xl' : 'max-w-4xl'} lg:grid-cols-[0.85fr_1.15fr] lg:items-center`}>
            <aside className="hidden lg:block">
              <div
                className={
                  ui.theme === 'CONTRAST'
                    ? 'rounded-ql border-2 border-ql-border-strong bg-ql-surface p-8 text-ql-ink shadow-panel'
                    : 'ql-auth-panel'
                }
              >
                <FintuityMark size={42} title="" className="mb-6 opacity-95" />
                <p
                  className={`ql-terra-eyebrow ${
                    ui.theme === 'CONTRAST' ? '!text-ql-ink-muted' : '!text-[#a1c2c5]'
                  }`}
                >
                  <span className="ql-terra-diamond" aria-hidden="true" />
                  <span>{ui.L('Accounting & finance', 'হিসাব ও অর্থ পরিচালনা')}</span>
                </p>
                <h2 className="mt-3 max-w-sm text-[30px] font-semibold leading-[1.12] tracking-[-0.035em]">
                  {ui.locale === 'bn-BD' ? (
                    <>
                      সহজ হিসাব,{' '}
                      <span className={ui.theme === 'CONTRAST' ? 'ql-terra-serif text-ql-accent' : 'ql-terra-serif text-[#54d8c5]'}>
                        স্বচ্ছ কর ও ভ্যাট।
                      </span>
                    </>
                  ) : (
                    <>
                      Effortless books,{' '}
                      <em className={ui.theme === 'CONTRAST' ? 'ql-terra-serif text-ql-accent' : 'ql-terra-serif text-[#54d8c5]'}>
                        clear tax.
                      </em>
                    </>
                  )}
                </h2>
                <p
                  className={`mt-3.5 max-w-sm text-[14px] leading-6 ${
                    ui.theme === 'CONTRAST' ? 'text-ql-ink-muted' : 'ql-auth-panel-muted'
                  }`}
                >
                  {ui.L(
                    'Built for Bangladeshi businesses—from daily invoices and VDS/TDS tracking to Mushak 9.1 and CFO-grade financial clarity.',
                    'বাংলাদেশি ব্যবসার জন্য নির্মিত—দৈনন্দিন চালান ও ভিডিএস/টিডিএস থেকে মূসক ৯.১ এবং সিএফও পর্যায়ের আর্থিক স্পষ্টতা।',
                  )}
                </p>
                <ul className="mt-6 space-y-2.5">
                  {[
                    ui.L('Encrypted private workspace per company', 'প্রতিটি কোম্পানির জন্য নিরাপদ ও পৃথক কার্যস্থান'),
                    ui.L('Role-based approvals & complete audit history', 'ভূমিকা-ভিত্তিক অনুমোদন ও পূর্ণাঙ্গ অডিট ইতিহাস'),
                    ui.L('Mushak 4.3–9.1, ITA 2023 & IFRS ready', 'মূসক ৪.৩–৯.১, আয়কর ২০২৩ ও আইএফআরএস প্রস্তুত'),
                  ].map((item) => (
                    <li
                      key={item}
                      className={`flex items-start gap-2.5 text-[13px] leading-6 ${
                        ui.theme === 'CONTRAST' ? 'text-ql-ink-muted' : 'ql-auth-panel-muted'
                      }`}
                    >
                      <ShieldCheck
                        size={15}
                        className={`mt-1 shrink-0 ${
                          ui.theme === 'CONTRAST' ? 'text-ql-ink' : 'text-[#54d8c5]'
                        }`}
                        aria-hidden="true"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                <div
                  className={`mt-7 flex items-center gap-2 border-t pt-4 text-[12px] font-medium ${
                    ui.theme === 'CONTRAST'
                      ? 'border-ql-border text-ql-ink-muted'
                      : 'border-white/[0.12] text-[#a7c0c8]'
                  }`}
                >
                  <span
                    className={`inline-block h-1.5 w-1.5 rounded-full ${
                      ui.theme === 'CONTRAST' ? 'bg-ql-accent' : 'bg-[#4ad8c5]'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{ui.L('Double-entry general ledger · BDT poisha precision', 'দ্বৈত এন্ট্রি সাধারণ খতিয়ান · বিডিটি পয়সা নির্ভুলতা')}</span>
                </div>
              </div>
            </aside>

            <div className={`w-full ${wide ? 'lg:max-w-2xl' : 'lg:max-w-md'} lg:justify-self-end`}>
              <div className="relative overflow-hidden rounded-[16px] border border-ql-border bg-ql-surface p-6 pt-7 shadow-ql-popover sm:p-8 sm:pt-9">
                <div className="ql-brand-gradient absolute inset-x-0 top-0 h-[3px] [.hc_&]:bg-ql-ink" aria-hidden="true" />
                <div className="mb-6">
                  <h1 className="text-[25px] font-semibold leading-tight tracking-[-0.035em] text-ql-ink sm:text-[27px]">
                    {title}
                  </h1>
                  <p className="mt-2 text-[14px] leading-6 text-ql-ink-muted">{subtitle}</p>
                </div>
                {children}
              </div>
              {footer ? <div className="mt-5 text-center text-[13px] text-ql-ink-muted">{footer}</div> : null}
            </div>
          </div>
        </main>

        <footer className="flex flex-col gap-2 border-t border-ql-border/80 pt-4 text-[13px] text-ql-ink-subtle sm:flex-row sm:items-center sm:justify-between">
          <span>{ui.L('Bangladesh · BDT · Asia/Dhaka', 'বাংলাদেশ · বিডিটি · এশিয়া/ঢাকা')}</span>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{ui.L('Need access? Ask your organisation owner.', 'প্রবেশ দরকার? প্রতিষ্ঠানের মালিককে বলুন।')}</span>
            <a href="/contact" className="ql-link text-[13px]">
              {ui.L('Contact Fintuity', 'ফিনটুইটির সঙ্গে যোগাযোগ করুন')}
            </a>
          </span>
        </footer>
      </div>
    </div>
  );
}

export function AuthError({ message }: { message: string }) {
  return (
    <div className="ql-alert ql-alert-danger mb-4" role="alert">
      <CircleAlert size={17} className="mt-0.5 shrink-0 text-ql-danger" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export function AuthSuccess({ message }: { message: string }) {
  return (
    <div className="ql-alert ql-alert-success mb-4" role="status">
      <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-ql-success" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export function Field({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  hint?: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  const generatedId = useId();
  const hintId = `${generatedId}-hint`;

  if (htmlFor) {
    return (
      <div className="block">
        <label htmlFor={htmlFor} className="ql-label">
          {label}
        </label>
        {children}
        {hint ? (
          <p id={hintId} className="ql-hint">
            {hint}
          </p>
        ) : null}
      </div>
    );
  }

  if (isValidElement(children)) {
    const childElement = children as ReactElement<Record<string, unknown>>;
    const isNativeControl =
      typeof childElement.type === 'string' &&
      (childElement.type === 'input' || childElement.type === 'select' || childElement.type === 'textarea');
    const existingId = typeof childElement.props.id === 'string' ? childElement.props.id : undefined;
    const existingDescribedBy =
      typeof childElement.props['aria-describedby'] === 'string'
        ? childElement.props['aria-describedby']
        : undefined;

    if (isNativeControl || existingId) {
      const inputId = existingId ?? generatedId;
      const describedBy = hint
        ? existingDescribedBy
          ? `${existingDescribedBy} ${hintId}`
          : hintId
        : existingDescribedBy;
      const enhancedChild = cloneElement(childElement, {
        ...(existingId ? {} : { id: inputId }),
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
      });
      return (
        <div className="block">
          <label htmlFor={inputId} className="ql-label">
            {label}
          </label>
          {enhancedChild}
          {hint ? (
            <p id={hintId} className="ql-hint">
              {hint}
            </p>
          ) : null}
        </div>
      );
    }
  }

  return (
    <div className="block">
      <div className="ql-label">{label}</div>
      {children}
      {hint ? (
        <p id={hintId} className="ql-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
