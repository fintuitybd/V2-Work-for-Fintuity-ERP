import {
  Activity,
  Banknote,
  BookOpen,
  CalendarRange,
  FileSpreadsheet,
  FileText,
  Landmark,
  Scale,
  ScrollText,
  ShieldCheck,
  Table2,
  TrendingUp,
} from 'lucide-react';
import { localized } from '../../core/i18n';
import {
  type CorporateTaxScheduleDto,
  type ItaSection30AuditDto,
  type ReportEnvelope,
  type ReportKey,
} from '../../reports/api';

export type TabKey =
  | 'PROFIT_AND_LOSS'
  | 'BALANCE_SHEET'
  | 'CASH_FLOW'
  | 'CHANGES_IN_EQUITY'
  | 'TRIAL_BALANCE'
  | 'GENERAL_LEDGER'
  | 'AR_AGEING'
  | 'AP_AGEING'
  | 'STOCK_VALUATION'
  | 'VAT_RETURN_DRAFT'
  | 'SECTION_177_RETURN'
  | 'QUARTERLY_TAX_RETURN'
  | 'CORPORATE_TAX'
  | 'VAT_PURCHASE_REGISTER'
  | 'VAT_SALES_REGISTER'
  | 'MUSHAK_6_2_1'
  | 'MUSHAK_6_5'
  | 'MUSHAK_6_8'
  | 'MUSHAK_6_10'
  | 'WITHHOLDING_REGISTER'
  | 'CFO_ANALYTICS'
  | 'JOURNAL_LISTING';

export type SuiteKey = 'STATEMENTS' | 'VAT' | 'TAX' | 'SUBLEDGERS';

export type Preset = 'MONTH' | 'QUARTER' | 'YTD' | 'YEAR' | 'CUSTOM';

export const REPORT_SUITES: Array<{ key: SuiteKey; en: string; bn: string; icon: typeof FileText }> = [
  { key: 'STATEMENTS', en: 'Financial Statements', bn: 'আর্থিক বিবরণী', icon: Landmark },
  { key: 'VAT', en: 'NBR VAT & Mushak Registers', bn: 'এনবিআর ভ্যাট ও মূসক রেজিস্টার', icon: ScrollText },
  { key: 'TAX', en: 'Corporate Tax & ITA 2023', bn: 'কর্পোরেট কর ও আয়কর আইন ২০২৩', icon: ShieldCheck },
  { key: 'SUBLEDGERS', en: 'Sub-Ledgers & Aging', bn: 'সহায়ক খতিয়ান ও এজিং', icon: BookOpen },
];

export const TABS: Array<{ key: TabKey; en: string; bn: string; icon: typeof FileText; suite: SuiteKey }> = [
  { key: 'PROFIT_AND_LOSS', en: 'Profit or loss', bn: 'মুনাফা বা ক্ষতি', icon: TrendingUp, suite: 'STATEMENTS' },
  { key: 'BALANCE_SHEET', en: 'Financial position', bn: 'আর্থিক অবস্থান', icon: Landmark, suite: 'STATEMENTS' },
  { key: 'CASH_FLOW', en: 'Cash flows', bn: 'নগদ প্রবাহ', icon: Banknote, suite: 'STATEMENTS' },
  { key: 'CHANGES_IN_EQUITY', en: 'Changes in equity', bn: 'ইকুইটির পরিবর্তন', icon: Scale, suite: 'STATEMENTS' },
  { key: 'TRIAL_BALANCE', en: 'Trial balance', bn: 'রেওয়ামিল', icon: Table2, suite: 'STATEMENTS' },
  {
    key: 'CFO_ANALYTICS',
    en: 'Financial ratios & analysis',
    bn: 'আর্থিক অনুপাত ও বিশ্লেষণ',
    icon: Activity,
    suite: 'STATEMENTS',
  },
  {
    key: 'VAT_RETURN_DRAFT',
    en: 'Mushak 9.1 VAT Return',
    bn: 'মূসক ৯.১ ভ্যাট রিটার্ন',
    icon: ShieldCheck,
    suite: 'VAT',
  },
  { key: 'VAT_PURCHASE_REGISTER', en: 'VAT purchase (6.1)', bn: 'ভ্যাট ক্রয় (৬.১)', icon: FileText, suite: 'VAT' },
  { key: 'VAT_SALES_REGISTER', en: 'VAT sales (6.2)', bn: 'ভ্যাট বিক্রয় (৬.২)', icon: FileText, suite: 'VAT' },
  { key: 'MUSHAK_6_2_1', en: 'Mushak 6.2.1 (Trading)', bn: 'মূসক ৬.২.১ (ট্রেডিং)', icon: FileText, suite: 'VAT' },
  { key: 'MUSHAK_6_5', en: 'Mushak 6.5 transfer', bn: 'মূসক ৬.৫ স্থানান্তর', icon: FileSpreadsheet, suite: 'VAT' },
  { key: 'MUSHAK_6_8', en: 'Mushak 6.8 debit notes', bn: 'মূসক ৬.৮ ডেবিট নোট', icon: FileText, suite: 'VAT' },
  { key: 'MUSHAK_6_10', en: 'Mushak 6.10 (>200k)', bn: 'মূসক ৬.১০ (>২ লাখ)', icon: ScrollText, suite: 'VAT' },
  {
    key: 'WITHHOLDING_REGISTER',
    en: 'VDS/TDS register',
    bn: 'ভিডিএস/টিডিএস রেজিস্টার',
    icon: ScrollText,
    suite: 'VAT',
  },
  {
    key: 'CORPORATE_TAX',
    en: 'Corporate tax (s.30 / s.163)',
    bn: 'কর্পোরেট কর (ধারা ৩০ / ১৬৩)',
    icon: Scale,
    suite: 'TAX',
  },
  {
    key: 'SECTION_177_RETURN',
    en: 'Monthly TDS (ITA s.177)',
    bn: 'মাসিক টিডিএস (ধারা ১৭৭)',
    icon: ShieldCheck,
    suite: 'TAX',
  },
  {
    key: 'QUARTERLY_TAX_RETURN',
    en: 'Quarterly return (Q1–Q4)',
    bn: 'ত্রৈমাসিক রিটার্ন (Q1–Q4)',
    icon: CalendarRange,
    suite: 'TAX',
  },
  { key: 'GENERAL_LEDGER', en: 'GL detail', bn: 'জিএল বিবরণ', icon: BookOpen, suite: 'SUBLEDGERS' },
  { key: 'AR_AGEING', en: 'Receivables ageing', bn: 'প্রাপ্য এজিং', icon: CalendarRange, suite: 'SUBLEDGERS' },
  { key: 'AP_AGEING', en: 'Payables ageing', bn: 'প্রদেয় এজিং', icon: CalendarRange, suite: 'SUBLEDGERS' },
  { key: 'STOCK_VALUATION', en: 'Stock valuation', bn: 'স্টক মূল্যায়ন', icon: FileSpreadsheet, suite: 'SUBLEDGERS' },
  { key: 'JOURNAL_LISTING', en: 'Journal listing', bn: 'জার্নাল তালিকা', icon: BookOpen, suite: 'SUBLEDGERS' },
];

export const AS_OF_TABS = new Set<TabKey>(['BALANCE_SHEET', 'AR_AGEING', 'AP_AGEING', 'STOCK_VALUATION']);
export const COMPARATIVE_TABS = new Set<TabKey>([...AS_OF_TABS, 'PROFIT_AND_LOSS', 'CASH_FLOW', 'CHANGES_IN_EQUITY']);
export const WORKBENCH_TABS = new Set<TabKey>(['SECTION_177_RETURN', 'QUARTERLY_TAX_RETURN', 'CFO_ANALYTICS']);
export const COMPANY_ONLY_TABS = new Set<TabKey>(['VAT_RETURN_DRAFT', 'CORPORATE_TAX']);
export const SERVICE_SME_REPORT_TABS = new Set<TabKey>([
  'PROFIT_AND_LOSS',
  'BALANCE_SHEET',
  'CASH_FLOW',
  'CHANGES_IN_EQUITY',
  'TRIAL_BALANCE',
  'CFO_ANALYTICS',
  'GENERAL_LEDGER',
  'AR_AGEING',
  'JOURNAL_LISTING',
]);
const TAB_KEYS = new Set<TabKey>(TABS.map((entry) => entry.key));

export function tabFromQuery(value: string | null): TabKey | null {
  if (!value) return null;
  if (value === 'WITHHOLDING_RETURN') return 'SECTION_177_RETURN';
  return TAB_KEYS.has(value as TabKey) ? (value as TabKey) : null;
}

export function reportKey(tab: TabKey): ReportKey {
  if (tab === 'SECTION_177_RETURN' || tab === 'QUARTERLY_TAX_RETURN') return 'WITHHOLDING_REGISTER';
  if (tab === 'CFO_ANALYTICS') return 'PROFIT_AND_LOSS';
  return tab as ReportKey;
}

export function presetLabel(preset: Preset, locale: 'en-BD' | 'bn-BD'): string {
  const labels: Record<Preset, [string, string]> = {
    MONTH: ['Month', 'মাস'],
    QUARTER: ['Quarter', 'ত্রৈমাসিক'],
    YTD: ['Year to date', 'বছরের শুরু থেকে'],
    YEAR: ['Fiscal year', 'অর্থবছর'],
    CUSTOM: ['Custom range', 'কাস্টম পরিসর'],
  };
  return localized(locale, labels[preset][0], labels[preset][1]);
}

export type ReportResult = {
  report: ReportEnvelope;
  corporateTax?: { schedule: CorporateTaxScheduleDto; audit: ItaSection30AuditDto };
};

export type ReportRequest =
  | { key: string; status: 'loading' }
  | { key: string; status: 'loaded'; result: ReportResult }
  | { key: string; status: 'error'; message: string };
