import type { AppSettings } from '../types';

/**
 * Display preferences are not financial data. Keeping them in a separate key lets the real
 * (server-backed) shell remember language/theme without ever loading a legacy demo vault snapshot.
 */
export const PREFERENCES_KEY = 'fintuity.v2.preferences';
export const MARKETING_LOCALE_KEY = 'fintuity.marketing.locale';

export type ExperienceMode = 'guided' | 'accountant' | 'cfo';

export interface StoredPreferences {
  mode?: AppSettings['mode'];
  experienceMode?: ExperienceMode;
  locale?: AppSettings['locale'];
  numeralScript?: AppSettings['numeral'];
  grouping?: AppSettings['grouping'];
  motionTier?: AppSettings['motion'];
  theme?: AppSettings['theme'];
  bookFilter?: AppSettings['bookFilter'];
  /** Display-only default used to prefill new documents; never a server authorization scope. */
  defaultBranchId?: string | null;
}

function readMarketingLocaleFallback(): AppSettings['locale'] | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = window.localStorage.getItem(MARKETING_LOCALE_KEY);
    if (raw === 'bn-BD' || raw === 'en-BD') return raw;
    return undefined;
  } catch {
    return undefined;
  }
}

export function loadPreferredLocale(): AppSettings['locale'] {
  const stored = loadStoredPreferences();
  return stored.locale ?? readMarketingLocaleFallback() ?? 'en-BD';
}

export function savePreferredLocale(locale: AppSettings['locale']): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MARKETING_LOCALE_KEY, locale);
  } catch {
    // A blocked storage quota only loses display preferences.
  }
  const current = loadStoredPreferences();
  saveStoredPreferences({ ...current, locale });
}

export function loadStoredPreferences(): StoredPreferences {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PREFERENCES_KEY);
    const marketingLocale = readMarketingLocaleFallback();
    if (!raw) return marketingLocale ? { locale: marketingLocale } : {};
    const parsed = JSON.parse(raw) as StoredPreferences;
    if (!parsed || typeof parsed !== 'object') {
      return marketingLocale ? { locale: marketingLocale } : {};
    }
    const withLocale =
      parsed.locale === undefined && marketingLocale !== undefined
        ? { ...parsed, locale: marketingLocale }
        : parsed;
    return withLocale.experienceMode !== undefined
      ? { ...withLocale, experienceMode: 'accountant' }
      : withLocale;
  } catch {
    return {};
  }
}

export function saveStoredPreferences(preferences: StoredPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
  } catch {
    // A blocked storage quota only loses display preferences.
  }
}
