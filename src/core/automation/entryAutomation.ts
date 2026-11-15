import { toLatinDigits } from '../money';
import type { TaxCategory, TdsNature } from '../types';
import type { SetupAccount } from '../../setup/api';

export interface EntryCodingSuggestion {
  accountId: string | null;
  accountCode: string | null;
  accountName: string | null;
  taxCategory: TaxCategory;
  tdsNature: TdsNature | null;
  vdsLikely: boolean;
  reasonEn: string;
  reasonBn: string;
}

interface KeywordRule {
  id: string;
  patterns: readonly RegExp[];
  accountCodes: readonly string[];
  accountNameKeywords: readonly string[];
  taxCategory: TaxCategory;
  tdsNature: TdsNature | null;
  vdsLikely: boolean;
  reasonEn: string;
  reasonBn: string;
}

const EXPENSE_AND_ASSET_RULES: readonly KeywordRule[] = [
  {
    id: 'OFFICE_RENT',
    patterns: [/\b(rent|lease|office space|godown|warehouse rent|showroom rent|premise)\b/i, /ভাড়া/],
    accountCodes: ['5300', '5220', '5200'],
    accountNameKeywords: ['rent', 'lease'],
    taxCategory: 'STANDARD_15',
    tdsNature: 'COMMERCIAL_RENT',
    vdsLikely: true,
    reasonEn: 'Rent triggers ITA 2023 s.109 TDS (5%) & 15% VDS when paying commercial premises.',
    reasonBn: 'বাণিজ্যিক ভাড়ায় ধারা ১০৯ অনুসারে ৫% টিডিএস ও ১৫% ভিডিএস প্রযোজ্য হতে পারে।',
  },
  {
    id: 'FOREIGN_CLOUD_ADS',
    patterns: [
      /\b(aws|amazon web|azure|google cloud|gcp|cloudflare|meta ads|facebook ads|google ads|openai|anthropic|vercel|figma|slack|zoom|saas|foreign software|cross-border)\b/i,
    ],
    accountCodes: ['5320', '5330', '5230', '5200'],
    accountNameKeywords: ['software', 'cloud', 'it ', 'digital', 'marketing'],
    taxCategory: 'REVERSE_CHARGE',
    tdsNature: 'PROFESSIONAL_OR_TECHNICAL_SERVICES',
    vdsLikely: true,
    reasonEn: 'Cross-border digital/SaaS service attracts 15% self-assessed Reverse-Charge VAT (s.20).',
    reasonBn: 'বিদেশি ডিজিটাল বা ক্লাউড সেবায় ধারা ২০ অনুসারে ১৫% রিভার্স-চার্জ ভ্যাট প্রযোজ্য।',
  },
  {
    id: 'PROFESSIONAL_AUDIT_LEGAL',
    patterns: [
      /\b(audit|legal|lawyer|advocate|consultant|consultancy|advisory|chartered|tax fee|valuation|surveyor|engineering fee)\b/i,
      /নিরীক্ষা|আইন|পরামর্শ/,
    ],
    accountCodes: ['5310', '5230', '5200'],
    accountNameKeywords: ['audit', 'legal', 'professional', 'consult'],
    taxCategory: 'STANDARD_15',
    tdsNature: 'PROFESSIONAL_OR_TECHNICAL_SERVICES',
    vdsLikely: true,
    reasonEn: 'Professional/advisory fee maps to ITA 2023 s.90 TDS (10%) & 15% VAT.',
    reasonBn: 'পেশাগত বা পরামর্শ সেবায় ধারা ৯০ অনুসারে ১০% টিডিএস ও ১৫% ভ্যাট প্রযোজ্য।',
  },
  {
    id: 'ADVERTISING_MEDIA',
    patterns: [/\b(advertis|media|billboard|campaign|branding|printing press|promo|sponsorship)\b/i, /বিজ্ঞাপন/],
    accountCodes: ['5330', '5200'],
    accountNameKeywords: ['advertis', 'marketing', 'promotion'],
    taxCategory: 'STANDARD_15',
    tdsNature: 'ADVERTISING_OR_MEDIA',
    vdsLikely: true,
    reasonEn: 'Advertising & media spend maps to Advertising TDS (4%) & 15% VAT.',
    reasonBn: 'বিজ্ঞাপন ও মিডিয়া ব্যয়ে ৪% টিডিএস ও ১৫% ভ্যাট প্রযোজ্য।',
  },
  {
    id: 'TRANSPORT_COURIER_FREIGHT',
    patterns: [
      /\b(freight|courier|transport|delivery|logistics|truck|lorry|van|steadfast|pathao|redx|sundarban|shipping)\b/i,
      /পরিবহন|কুরিয়ার|ডেলিভারি/,
    ],
    accountCodes: ['5250', '5120', '5200'],
    accountNameKeywords: ['freight', 'transport', 'delivery', 'logistics'],
    taxCategory: 'PROCUREMENT_7_5',
    tdsNature: 'TRANSPORT_OR_LOGISTICS',
    vdsLikely: true,
    reasonEn: 'Transport & courier logistics typically use Transport TDS (5%) & 7.5% procurement VAT.',
    reasonBn: 'পরিবহন ও কুরিয়ার সেবায় ৫% টিডিএস ও ৭.৫% প্রকিউরমেন্ট ভ্যাট প্রযোজ্য হতে পারে।',
  },
  {
    id: 'CONTRACTOR_MAINTENANCE',
    patterns: [
      /\b(contractor|subcontractor|renovation|civil|security guard|cleaning|maintenance|repair|installation)\b/i,
      /ঠিকাদার|মেরামত|রক্ষণাবেক্ষণ/,
    ],
    accountCodes: ['5260', '5200'],
    accountNameKeywords: ['repair', 'maintenance', 'contractor', 'security'],
    taxCategory: 'PROCUREMENT_7_5',
    tdsNature: 'CONTRACTOR_OR_SUBCONTRACTOR',
    vdsLikely: true,
    reasonEn: 'Contractor & maintenance work maps to ITA 2023 s.89 Contractor TDS (7%) & 7.5% VDS.',
    reasonBn: 'ঠিকাদার ও রক্ষণাবেক্ষণ কাজে ধারা ৮৯ অনুসারে ৭% টিডিএস ও ৭.৫% ভিডিএস প্রযোজ্য।',
  },
  {
    id: 'UTILITIES',
    patterns: [/\b(desco|dpdc|nesco|wzpdcl|wasa|titas|electricity|water bill|gas bill|internet|broadband|fiber)\b/i, /বিদ্যুৎ|গ্যাস|ইন্টারনেট/],
    accountCodes: ['5240', '5200'],
    accountNameKeywords: ['utilit', 'electric', 'internet', 'power'],
    taxCategory: 'STANDARD_15',
    tdsNature: 'NONE',
    vdsLikely: false,
    reasonEn: 'Utility & connectivity bill mapped to Utilities Expense with 15% VAT.',
    reasonBn: 'ইউটিলিটি ও ইন্টারনেট বিল ১৫% ভ্যাটসহ ইউটিলিটি ব্যয়ে ম্যাপ করা হয়েছে।',
  },
  {
    id: 'SALARY_PAYROLL',
    patterns: [/\b(salary|wages|payroll|bonus|overtime|staff allowance)\b/i, /বেতন|মজুরি|বোনাস/],
    accountCodes: ['5205', '5210', '5200'],
    accountNameKeywords: ['salary', 'payroll', 'wages'],
    taxCategory: 'OUT_OF_SCOPE',
    tdsNature: 'NONE',
    vdsLikely: false,
    reasonEn: 'Payroll/salary compensation is outside VAT scope.',
    reasonBn: 'বেতন ও কর্মী ভাতা ভ্যাটের পরিধির বাইরে।',
  },
  {
    id: 'INVENTORY_TRADING_GOODS',
    patterns: [
      /\b(inventory|merchandise|raw material|fabric|yarn|packaging|carton|stock purchase|goods supply|cement|steel)\b/i,
      /পণ্য|কাঁচামাল|ইনভেন্টরি|স্টক/,
    ],
    accountCodes: ['1130', '1310', '5110', '5100'],
    accountNameKeywords: ['inventory', 'merchandise', 'raw material', 'cost of goods'],
    taxCategory: 'STANDARD_15',
    tdsNature: 'SUPPLY_OF_GOODS',
    vdsLikely: false,
    reasonEn: 'Goods/inventory purchase maps to Stock/COGS with Supply of Goods TDS (3%).',
    reasonBn: 'পণ্য বা কাঁচামাল ক্রয় স্টক/সিওজিএস এবং ৩% পণ্য সরবরাহ টিডিএসের সাথে ম্যাপ করা হয়েছে।',
  },
  {
    id: 'STATIONERY_SUPPLIES',
    patterns: [/\b(stationery|paper|toner|printer|office supply|tea & snacks|refreshment)\b/i, /স্টেশনারি|কাগজ/],
    accountCodes: ['5210', '5200'],
    accountNameKeywords: ['stationery', 'office', 'supplies'],
    taxCategory: 'PROCUREMENT_7_5',
    tdsNature: 'SUPPLY_OF_GOODS',
    vdsLikely: false,
    reasonEn: 'Office supplies mapped cleanly to Office & Stationery Expense.',
    reasonBn: 'অফিস সামগ্রী স্টেশনারি ও অফিস ব্যয়ে ম্যাপ করা হয়েছে।',
  },
  {
    id: 'BANK_CHARGES',
    patterns: [/\b(bank charge|bank fee|lc commission|mfs charge|bkash charge|nagad fee|interest expense)\b/i, /ব্যাংক চার্জ/],
    accountCodes: ['5510', '5290'],
    accountNameKeywords: ['bank charge', 'finance', 'commission'],
    taxCategory: 'STANDARD_15',
    tdsNature: 'NONE',
    vdsLikely: false,
    reasonEn: 'Banking & finance fee mapped to Finance & Bank Charges.',
    reasonBn: 'ব্যাংক ও এমএফএস ফি ব্যাংক চার্জ হিসাবে ম্যাপ করা হয়েছে।',
  },
];

const SALES_RULES: readonly KeywordRule[] = [
  {
    id: 'EXPORT_ZERO',
    patterns: [/\b(export|fob|lc export|foreign remittance|b2b export|software export|freelance)\b/i, /রপ্তানি/],
    accountCodes: ['4120', '4110', '4100'],
    accountNameKeywords: ['export', 'foreign', 'revenue', 'sales'],
    taxCategory: 'EXPORT_ZERO',
    tdsNature: 'NONE',
    vdsLikely: false,
    reasonEn: 'Export supply uses s.24 Zero-Rated (0%) VAT & Export Revenue.',
    reasonBn: 'রপ্তানি সরবরাহে ধারা ২৪ শূন্য-হার (০%) ভ্যাট ও রপ্তানি রাজস্ব প্রযোজ্য।',
  },
  {
    id: 'TRADING_5_SALES',
    patterns: [/\b(trading|wholesale|retail supply|resale|dealer)\b/i, /বাণিজ্যিক|পাইকারি/],
    accountCodes: ['4110', '4100'],
    accountNameKeywords: ['trading', 'sales', 'revenue'],
    taxCategory: 'TRADING_5',
    tdsNature: 'NONE',
    vdsLikely: false,
    reasonEn: 'Commercial trading tier mapped to 5% Trading VAT (Third Schedule).',
    reasonBn: 'বাণিজ্যিক পুনর্বিক্রয়ে তৃতীয় তফসিল অনুসারে ৫% ট্রেডিং ভ্যাট প্রযোজ্য।',
  },
  {
    id: 'EXEMPT_SALES',
    patterns: [/\b(book|textbook|agricultural|raw rice|paddy|wheat|vegetable|essential food|exempt)\b/i, /বই|কৃষি|মুক্ত/],
    accountCodes: ['4130', '4100', '4110'],
    accountNameKeywords: ['exempt', 'revenue', 'sales'],
    taxCategory: 'EXEMPT',
    tdsNature: 'NONE',
    vdsLikely: false,
    reasonEn: 'First Schedule exempt goods/service mapped to 0% Exempt VAT.',
    reasonBn: 'প্রথম তফসিলভুক্ত অব্যাহতিপ্রাপ্ত পণ্যে ০% ভ্যাট ম্যাপ করা হয়েছে।',
  },
];

function findBestAccount(
  accounts: readonly SetupAccount[],
  preferredCodes: readonly string[],
  nameKeywords: readonly string[],
  allowedTypes?: readonly string[],
): SetupAccount | null {
  const pool = accounts.filter((a) => a.isActive && (!allowedTypes || allowedTypes.includes(a.accountType)));
  for (const code of preferredCodes) {
    const exact = pool.find((a) => a.code === code);
    if (exact) return exact;
  }
  for (const kw of nameKeywords) {
    const lower = kw.toLowerCase();
    const matched = pool.find(
      (a) => a.nameEn.toLowerCase().includes(lower) || (a.nameBn ?? '').toLowerCase().includes(lower),
    );
    if (matched) return matched;
  }
  return null;
}

function parseTaxCategoryValue(raw: string | undefined): TaxCategory | null {
  if (!raw) return null;
  const upper = raw.trim().toUpperCase();
  const valid: TaxCategory[] = [
    'STANDARD_15',
    'TRADING_5',
    'PROCUREMENT_7_5',
    'EXPORT_ZERO',
    'EXEMPT',
    'REVERSE_CHARGE',
    'OUT_OF_SCOPE',
  ];
  return (valid as string[]).includes(upper) ? (upper as TaxCategory) : null;
}

/**
 * Deterministic Bangladesh accounting auto-coder.
 * Matches line description, account `taxMapping` hints, and company COA codes without external calls.
 */
export function suggestCodingFromDescription(
  description: string,
  accounts: readonly SetupAccount[],
  mode: 'PURCHASE' | 'SALES' | 'JOURNAL' = 'PURCHASE',
): EntryCodingSuggestion | null {
  const trimmed = description.trim();
  if (trimmed.length < 2) return null;

  const rules = mode === 'SALES' ? SALES_RULES : EXPENSE_AND_ASSET_RULES;
  for (const rule of rules) {
    if (rule.patterns.some((re) => re.test(trimmed))) {
      const allowedTypes =
        mode === 'SALES'
          ? ['REVENUE']
          : mode === 'PURCHASE'
            ? ['EXPENSE', 'ASSET']
            : ['EXPENSE', 'ASSET', 'REVENUE', 'LIABILITY'];
      const account = findBestAccount(accounts, rule.accountCodes, rule.accountNameKeywords, allowedTypes);
      const mappedVat = account ? parseTaxCategoryValue(account.taxMapping?.vat) : null;
      return {
        accountId: account?.id ?? null,
        accountCode: account?.code ?? null,
        accountName: account?.nameEn ?? null,
        taxCategory: mappedVat ?? rule.taxCategory,
        tdsNature: (account?.taxMapping?.tds as TdsNature | undefined) ?? rule.tdsNature,
        vdsLikely: rule.vdsLikely,
        reasonEn: rule.reasonEn,
        reasonBn: rule.reasonBn,
      };
    }
  }

  // Fallback: check direct match against company COA account names (>= 4 chars word overlap)
  const lower = trimmed.toLowerCase();
  const matchedByName = accounts.find((a) => {
    if (!a.isActive) return false;
    if (mode === 'SALES' && a.accountType !== 'REVENUE') return false;
    if (mode === 'PURCHASE' && a.accountType !== 'EXPENSE' && a.accountType !== 'ASSET') return false;
    const words = a.nameEn
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4 && !['account', 'expense', 'payable', 'receivable'].includes(w));
    return words.some((w) => lower.includes(w));
  });

  if (matchedByName) {
    return {
      accountId: matchedByName.id,
      accountCode: matchedByName.code,
      accountName: matchedByName.nameEn,
      taxCategory: parseTaxCategoryValue(matchedByName.taxMapping?.vat) ?? 'STANDARD_15',
      tdsNature: (matchedByName.taxMapping?.tds as TdsNature | undefined) ?? null,
      vdsLikely: false,
      reasonEn: `Matched GL account ${matchedByName.code} (${matchedByName.nameEn}).`,
      reasonBn: `জিএল হিসাব ${matchedByName.code} (${matchedByName.nameEn})-এর সাথে মিলেছে।`,
    };
  }

  return null;
}

/**
 * Infers likely BD VAT category from a Bangladesh Customs HS Code prefix (best-effort default;
 * users can always override per line or per item).
 */
export function suggestTaxCategoryFromHsCode(hsCode: string | null | undefined): TaxCategory | null {
  if (!hsCode) return null;
  const digits = toLatinDigits(hsCode).replace(/\D/g, '');
  if (digits.length < 2) return null;
  const chapter = Number(digits.slice(0, 2));
  // Agricultural/basic food essentials & books (VAT & SD Act First Schedule)
  if ((chapter >= 1 && chapter <= 12) || chapter === 30 || chapter === 49) {
    return 'EXEMPT';
  }
  return 'STANDARD_15';
}

/** Adds whole days to an ISO YYYY-MM-DD date string in UTC cleanly. */
export function computeDueDateFromTerms(docDate: string, creditDays: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(docDate)) return docDate;
  const days = Number.isFinite(creditDays) ? Math.max(0, Math.round(creditDays)) : 0;
  const date = new Date(`${docDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return docDate;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Strips ৳/BDT/commas and normalizes Bengali numerals to clean Latin decimal text for input cells. */
export function normalizeNumericPaste(raw: string): string {
  const latin = toLatinDigits(raw).replace(/[৳,\s]/g, '').replace(/BDT/gi, '');
  if (!latin) return '';
  const cleaned = latin.replace(/[^0-9.-]/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '.') return '';
  return cleaned;
}

/** Parses pasted Excel / Google Sheets TSV or CSV clipboard text into trimmed 2D cell rows. */
export function parseSpreadsheetClipboard(raw: string): string[][] {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n').filter((line) => line.length > 0);
  if (lines.length === 0) return [];

  const usesTabs = lines.some((line) => line.includes('\t'));
  const delimiter = usesTabs ? '\t' : ',';

  return lines.map((line) => {
    if (delimiter === '\t') {
      return line.split('\t').map((cell) => cell.trim());
    }
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i]!;
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  });
}

/**
 * Distributes a cash/settlement budget (or full balance if budgetPoisha is null) oldest-first
 * across open documents in exact BigInt poisha.
 */
export function autoAllocateFifo<T extends { id: string; outstandingPoisha: string }>(
  documents: readonly T[],
  budgetPoisha: bigint | null = null,
): Record<string, bigint> {
  const result: Record<string, bigint> = {};
  let remaining = budgetPoisha;

  for (const doc of documents) {
    const outstanding = BigInt(doc.outstandingPoisha || '0');
    if (outstanding <= 0n) continue;
    if (remaining === null) {
      result[doc.id] = outstanding;
    } else if (remaining > 0n) {
      const alloc = remaining >= outstanding ? outstanding : remaining;
      result[doc.id] = alloc;
      remaining -= alloc;
    }
  }
  return result;
}
