import { CheckCircle2, CircleAlert, Info } from 'lucide-react';
import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react';
import { ApiError } from '../../auth/api';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized, type Locale } from '../../core/i18n';

export const INPUT_CLASS = 'ql-input min-h-9 w-full py-1.5 text-[13px]';
export const SELECT_CLASS = 'ql-select min-h-9 w-full py-1.5 text-[13px]';
export const TEXTAREA_CLASS = 'ql-textarea min-h-24 w-full py-2 text-[13px]';

function activeLocale(locale?: Locale): Locale {
  if (locale) return locale;
  if (typeof document !== 'undefined' && document.documentElement.lang === 'bn-BD') return 'bn-BD';
  return 'en-BD';
}

export function Field({
  label,
  hint,
  error,
  required,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  children: ReactNode;
}) {
  const generatedId = useId();
  const hintId = `${generatedId}-hint`;
  const errorId = `${generatedId}-error`;
  const cleanError = error?.trim() ? error : undefined;

  if (isValidElement(children)) {
    const childElement = children as ReactElement<Record<string, unknown>>;
    const isNativeControl =
      typeof childElement.type === 'string' &&
      (childElement.type === 'input' || childElement.type === 'select' || childElement.type === 'textarea');
    const existingId = typeof childElement.props.id === 'string' ? childElement.props.id : undefined;
    const existingDescribedBy =
      typeof childElement.props['aria-describedby'] === 'string' ? childElement.props['aria-describedby'] : undefined;

    if (isNativeControl || existingId) {
      const inputId = existingId ?? generatedId;
      const describedParts = [existingDescribedBy, hint ? hintId : undefined, cleanError ? errorId : undefined].filter(
        Boolean,
      );
      const describedBy = describedParts.length > 0 ? describedParts.join(' ') : undefined;
      const enhancedChild = cloneElement(childElement, {
        ...(existingId ? {} : { id: inputId }),
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
        ...(cleanError ? { 'aria-invalid': true } : {}),
      });
      return (
        <div className="block">
          <label htmlFor={inputId} className="mb-1.5 block text-[13px] font-semibold text-ql-ink">
            {label}
            {required ? (
              <span className="ml-1 text-ql-danger" aria-hidden="true">
                *
              </span>
            ) : null}
          </label>
          {enhancedChild}
          {hint ? (
            <p id={hintId} className="mt-1 text-[12px] leading-relaxed text-ql-ink-muted">
              {hint}
            </p>
          ) : null}
          {cleanError ? (
            <p id={errorId} role="alert" className="mt-1 text-[12px] font-medium text-ql-danger">
              {cleanError}
            </p>
          ) : null}
        </div>
      );
    }
  }

  return (
    <div className="block">
      <div className="mb-1.5 block text-[13px] font-semibold text-ql-ink">
        {label}
        {required ? (
          <span className="ml-1 text-ql-danger" aria-hidden="true">
            *
          </span>
        ) : null}
      </div>
      {children}
      {hint ? (
        <p id={hintId} className="mt-1 text-[12px] leading-relaxed text-ql-ink-muted">
          {hint}
        </p>
      ) : null}
      {cleanError ? (
        <p id={errorId} role="alert" className="mt-1 text-[12px] font-medium text-ql-danger">
          {cleanError}
        </p>
      ) : null}
    </div>
  );
}

export function ErrorBanner({
  message,
  details,
  locale,
  onRetry,
}: {
  message: string;
  details?: unknown;
  locale?: Locale;
  onRetry?: () => void;
}) {
  const rows = importErrorRows(details);
  const resolvedLocale = activeLocale(locale);
  const L = (en: string, bn: string) => localized(resolvedLocale, en, bn);

  return (
    <div
      role="alert"
      className="rounded-ql border border-ql-danger/35 bg-ql-danger-soft px-3.5 py-2.5 text-[13px] text-ql-danger"
    >
      <p className="flex items-start gap-2 font-semibold">
        <CircleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span>{message}</span>
      </p>
      {onRetry ? (
        <button type="button" className="ql-btn ql-btn-secondary mt-2" onClick={onRetry}>
          {L('Retry', 'আবার চেষ্টা করুন')}
        </button>
      ) : null}
      {rows.length > 0 ? (
        <ul className="mt-2 max-h-48 list-disc space-y-1 overflow-y-auto pl-5 text-[12px]">
          {rows.slice(0, 40).map((row, index) => (
            <li key={`${row.row}-${row.field}-${index}`}>
              {row.row > 0 ? L(`Row ${row.row}`, `সারি ${row.row}`) : L('File', 'ফাইল')}
              {row.field ? ` · ${row.field}` : ''}: {row.message}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function Notice({ message, tone = 'info' }: { message: string; tone?: 'info' | 'success' | 'warning' }) {
  const styles =
    tone === 'success'
      ? 'border-ql-success/35 bg-ql-success-soft text-ql-ink'
      : tone === 'warning'
        ? 'border-ql-warning/35 bg-ql-warning-soft text-ql-ink'
        : 'border-ql-border bg-ql-surface-muted text-ql-ink-muted';
  const iconTone = tone === 'success' ? 'text-ql-success' : tone === 'warning' ? 'text-ql-warning' : 'text-ql-brand';
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'warning' ? CircleAlert : Info;
  return (
    <div
      role="status"
      className={`flex items-start gap-2 rounded-ql border px-3.5 py-2.5 text-[13px] leading-relaxed ${styles}`}
    >
      <Icon size={15} className={`mt-0.5 shrink-0 ${iconTone}`} aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

const DOMAIN_ERROR_MESSAGES: Record<string, { en: string; bn: string }> = {
  GRN_ALREADY_BILLED: {
    en: 'This Goods Received Note has already been billed and cannot be billed again.',
    bn: 'এই মালামাল গ্রহণ নোট (জিআরএন)-এর বিপরীতে ইতিমধ্যেই বিল পোস্ট করা হয়েছে; পুনরায় বিল করা যাবে না।',
  },
  GRN_EXCEEDS_PO_QUANTITY: {
    en: 'GRN accepted quantity exceeds the remaining Purchase Order ordered quantity.',
    bn: 'জিআরএন-এ গৃহীত পরিমাণ ক্রয় আদেশের (পিও) অবশিষ্ট পরিমাণের চেয়ে বেশি হতে পারবে না।',
  },
  GRN_CANCELLED: {
    en: 'Cannot post a bill against a cancelled Goods Received Note.',
    bn: 'বাতিলকৃত মালামাল গ্রহণ নোট (জিআরএন)-এর বিপরীতে বিল পোস্ট করা যাবে না।',
  },
  PURCHASE_THREE_WAY_MATCH_FAILED: {
    en: 'Three-way match failed: bill quantities or unit prices do not match the linked PO and GRN.',
    bn: '৩-পথ মিল (পিও ↔ জিআরএন ↔ বিল) ব্যর্থ হয়েছে: বিলের পরিমাণ বা একক মূল্য সংযুক্ত পিও ও জিআরএন-এর সাথে মেলেনি।',
  },
  STOCK_COMMERCIAL_REVERSAL_FORBIDDEN: {
    en: 'Commercial and manufacturing stock movements must be reversed through their originating Sales, Purchase, or Manufacturing document.',
    bn: 'বাণিজ্যিক বা উৎপাদন স্টক মুভমেন্ট সরাসরি এখান থেকে নয়, বরং মূল বিক্রয়, ক্রয় বা উৎপাদন ডকুমেন্টের মাধ্যমে রিভার্স করতে হবে।',
  },
  BANK_GL_CHANGE_RESTRICTED: {
    en: 'The GL mapping cannot change after the bank account is referenced by posted transactions.',
    bn: 'ব্যাংক হিসাবটি পোস্টকৃত লেনদেনে ব্যবহৃত হওয়ার পর এর জিএল খাতা (GL mapping) পরিবর্তন করা যাবে না।',
  },
  INVALID_WEBHOOK_SIGNATURE: {
    en: 'Webhook HMAC-SHA256 signature verification failed. Check the signing secret and payload signature.',
    bn: 'ওয়েবহুক HMAC-SHA256 স্বাক্ষর যাচাই ব্যর্থ হয়েছে। সিক্রেট কী ও পেলোড স্বাক্ষর পরীক্ষা করুন।',
  },
  WEBHOOK_SECRET_NOT_CONFIGURED: {
    en: 'Webhook signing secret is not configured for this payment provider.',
    bn: 'এই পেমেন্ট প্রোভাইডারের জন্য ওয়েবহুক সিক্রেট কী কনফিগার করা হয়নি।',
  },
  MFS_WEBHOOK_SECRET_NOT_CONFIGURED: {
    en: 'Webhook signing secret is not configured for this payment provider.',
    bn: 'এই পেমেন্ট প্রোভাইডারের জন্য ওয়েবহুক সিক্রেট কী কনফিগার করা হয়নি।',
  },
  IDEMPOTENCY_KEY_REUSED: {
    en: 'This Idempotency-Key was already used for another operation. Retry with a fresh submission.',
    bn: 'এই আইডেম্পোটেন্সি কী (Idempotency-Key) ইতিমধ্যে অন্য একটি অপারেশনে ব্যবহৃত হয়েছে। নতুন করে চেষ্টা করুন।',
  },
};

export function apiErrorMessage(error: unknown, locale?: Locale): string {
  const resolvedLocale = activeLocale(locale);
  if (error instanceof ApiError) {
    const mapped = DOMAIN_ERROR_MESSAGES[error.code];
    if (resolvedLocale === 'bn-BD' && mapped) return mapped.bn;
    if (error.message && error.message.trim()) return error.message;
    if (mapped) return mapped.en;
  }
  if (error instanceof Error) return error.message;
  return localized(resolvedLocale, 'The request could not be completed.', 'অনুরোধটি সম্পন্ন করা যায়নি।');
}

export function apiErrorDetails(error: unknown): unknown {
  return error instanceof ApiError ? error.details : undefined;
}

export function importErrorRows(details: unknown): Array<{ row: number; field: string; message: string }> {
  if (!details || typeof details !== 'object') return [];
  const errors = (details as { errors?: unknown }).errors;
  if (!Array.isArray(errors)) return [];
  return errors
    .map((error) => {
      if (!error || typeof error !== 'object') return null;
      const row = (error as { row?: unknown }).row;
      const field = (error as { field?: unknown }).field;
      const message = (error as { message?: unknown }).message;
      if (typeof message !== 'string') return null;
      return {
        row: typeof row === 'number' ? row : 0,
        field: typeof field === 'string' ? field : '',
        message,
      };
    })
    .filter((error): error is { row: number; field: string; message: string } => error !== null);
}

export function poishaToBdtString(value: string): string {
  try {
    const poisha = BigInt(value);
    const negative = poisha < 0n;
    const absolute = negative ? -poisha : poisha;
    const whole = absolute / 100n;
    const fraction = absolute % 100n;
    return `${negative ? '-' : ''}${whole.toString()}.${fraction.toString().padStart(2, '0')}`;
  } catch {
    return '0.00';
  }
}

export const ENTITY_TYPE_BN: Readonly<Record<string, string>> = {
  PRIVATE_LIMITED: 'প্রাইভেট লিমিটেড কোম্পানি',
  PUBLIC_LISTED: 'পাবলিক তালিকাভুক্ত কোম্পানি',
  SOLE_PROPRIETORSHIP: 'একক মালিকানাধীন ব্যবসা',
  PARTNERSHIP: 'অংশীদারিত্ব ব্যবসা',
  STARTUP_REGISTERED: 'নিবন্ধিত স্টার্টআপ',
  BRANCH_FOREIGN: 'বিদেশি শাখা',
  EPZ_EZ_UNIT: 'ইপিজেড / ইজেড ইউনিট',
  NGO_NPO: 'এনজিও / অলাভজনক সংস্থা',
};

export const INDUSTRY_BN: Readonly<Record<string, string>> = {
  TRADING_DISTRIBUTION: 'ট্রেডিং ও ডিস্ট্রিবিউশন',
  SERVICES_IT: 'সেবা ও আইটি',
  MANUFACTURING_RMG: 'উৎপাদন / আরএমজি',
  ECOMMERCE_FCOMMERCE: 'ই-কমার্স / এফ-কমার্স',
  PRACTICE_FIRM: 'অ্যাকাউন্টিং / প্র্যাকটিস ফার্ম',
};

export const REPORTING_FRAMEWORK_BN: Readonly<Record<string, string>> = {
  IFRS_FRC_ADOPTED: 'এফআরসি গৃহীত আইএফআরএস (IFRS)',
  IFRS_FOR_SMES_BFRS: 'এসএমই-এর জন্য আইএফআরএস / বিএফআরএস',
  SIMPLIFIED_MANAGEMENT: 'সরলীকৃত ব্যবস্থাপনা হিসাব',
};

export const DOCUMENT_TYPE_BN: Readonly<Record<string, string>> = {
  SALES_INVOICE: 'বিক্রয় চালান',
  CREDIT_NOTE: 'ক্রেডিট নোট',
  PURCHASE_BILL: 'ক্রয় বিল',
  EXPENSE_VOUCHER: 'ব্যয় ভাউচার',
  RECEIPT: 'গ্রাহক রসিদ',
  PAYMENT: 'সরবরাহকারী পেমেন্ট',
  JOURNAL: 'জার্নাল',
  DELIVERY_CHALLAN: 'ডেলিভারি চালান',
  GRN: 'পণ্য গ্রহণ নোট (GRN)',
  TREASURY_CHALLAN: 'ট্রেজারি চালান',
  TREASURY_CERTIFICATE: 'উৎসে কর সনদ (খসড়া)',
  BANK_TRANSFER: 'ব্যাংক স্থানান্তর',
  MUSHAK_63: 'মূসক ৬.৩ ক্রমিক (অভ্যন্তরীণ)',
  MUSHAK_67: 'মূসক ৬.৭ ক্রমিক (অভ্যন্তরীণ)',
};

const SETUP_ENUM_BN: Readonly<Record<string, string>> = {
  ACTIVE: 'সক্রিয়',
  INACTIVE: 'নিষ্ক্রিয়',
  OPEN: 'খোলা',
  CLOSED: 'বন্ধ',
  LOCKED: 'লক করা',
  ASSET: 'সম্পদ',
  LIABILITY: 'দায়',
  EQUITY: 'মালিকানাধীন মূলধন',
  REVENUE: 'আয়',
  EXPENSE: 'ব্যয়',
  CURRENT_ASSET: 'চলতি সম্পদ',
  NON_CURRENT_ASSET: 'স্থায়ী সম্পদ',
  CURRENT_LIABILITY: 'চলতি দায়',
  NON_CURRENT_LIABILITY: 'দীর্ঘমেয়াদী দায়',
  EQUITY_CAPITAL: 'মূলধন',
  EQUITY_RESERVES: 'সঞ্চিতি ও উদ্বৃত্ত',
  OPERATING_REVENUE: 'পরিচালন আয়',
  INVESTING_INCOME: 'বিনিয়োগ আয়',
  COST_OF_SALES: 'বিক্রয় ব্যয় (COGS)',
  OPERATING_EXPENSE: 'পরিচালন ব্যয়',
  FINANCE_COST: 'অর্থায়ন ব্যয়',
  TAX_EXPENSE: 'কর ব্যয়',
  AR: 'প্রাপ্য হিসাব (AR)',
  AP: 'প্রদেয় হিসাব (AP)',
  BANK_MFS: 'ব্যাংক ও এমএফএস',
  VAT_CURRENT_ACCOUNT: 'ভ্যাট চলতি হিসাব',
  VDS_PAYABLE: 'প্রদেয় ভিডিএস',
  TDS_PAYABLE: 'প্রদেয় টিডিএস',
  INVENTORY: 'মজুদ পণ্য',
  FIXED_ASSETS: 'স্থায়ী সম্পত্তি',
  SUSPENSE: 'সাসপেন্স হিসাব',
  NONE: 'কোনোটিই নয়',
  OPERATING: 'পরিচালন কার্যক্রম',
  INVESTING: 'বিনিয়োগ কার্যক্রম',
  FINANCING: 'অর্থায়ন কার্যক্রম',
  INCOME_TAX: 'আয়কর',
  DISCONTINUED: 'বন্ধ কার্যক্রম',
  NA_BALANCE_SHEET: 'স্থিতিপত্র (প্রযোজ্য নয়)',
  ACCOUNT: 'হিসাব ব্যালেন্স',
  PARTY: 'গ্রাহক / সরবরাহকারী',
  ITEM: 'মজুদ পণ্য',
  FIXED_ASSET: 'স্থায়ী সম্পদ',
  DRAFT: 'খসড়া',
  SUBMITTED: 'জমাকৃত',
  APPROVED: 'অনুমোদিত',
  POSTED: 'পোস্টকৃত',
  REVERSED: 'বাতিলকৃত',
};

export function setupEnumLabel(raw: string | null | undefined, locale: Locale): string {
  if (!raw) return '—';
  if (locale === 'bn-BD') {
    const bn = SETUP_ENUM_BN[raw];
    if (bn) return bn;
  }
  return humanizeEnumLabel(raw, locale);
}

export function localizedOption(
  value: string,
  fallbackEn: string,
  locale: Locale,
  bnMap: Readonly<Record<string, string>>,
): string {
  if (locale === 'bn-BD' && bnMap[value]) return bnMap[value];
  return fallbackEn;
}

const STEP_BN: Readonly<Record<string, { title: string; detail: string }>> = {
  COMPANY: {
    title: 'কোম্পানি পরিচয়',
    detail: 'আইনি নাম, ঠিকানা, নিবন্ধন ও আর্থিক কাঠামো',
  },
  FISCAL_YEAR: {
    title: 'অর্থবছর ও মাসিক সময়কাল',
    detail: 'হিসাব পোস্টিংয়ের জন্য মাসিক খোলা সময়কাল তৈরি',
  },
  CHART_OF_ACCOUNTS: {
    title: 'হিসাবের চার্ট (CoA)',
    detail: 'হিসাবের কোড, নিয়ন্ত্রণ ও কর ম্যাপিং পর্যালোচনা',
  },
  OPENING_BALANCES: {
    title: 'উদ্বোধনী ব্যালেন্স',
    detail: 'নগদ, পার্টি, মজুদ ও স্থায়ী সম্পদের প্রারম্ভিক স্থিতি',
  },
  BANK_ACCOUNTS: {
    title: 'ব্যাংক, নগদ ও এমএফএস',
    detail: 'ব্যাংক, নগদ ও ওয়ালেটকে প্রধান লেজার হিসাবে যুক্ত করা',
  },
  SETTINGS: {
    title: 'কোম্পানি সেটিংস ও ক্রমিক',
    detail: 'অনুমোদন সীমা, কর তথ্য ও নথির নম্বর বিন্যাস',
  },
};

export function localizedStepText(
  step: { key: string; title: string; detail: string },
  locale: Locale,
): { title: string; detail: string } {
  if (locale === 'bn-BD' && STEP_BN[step.key]) return STEP_BN[step.key];
  return { title: step.title, detail: step.detail };
}
