import { ledgerPaths, reportPaths } from './workstationPaths';
// Production navigation for the server-backed application.
//
// This module is deliberately free of React and API imports so the role-aware navigation can be
// unit-tested. The server remains the authority for every action; these rules only decide which
// entry points are worth showing and prevent an obviously unauthorised screen from loading.

import type { ServerPermission } from '../auth/types';

export type NavigationGroupKey = 'OPERATIONS' | 'ACCOUNTING' | 'CONTROL' | 'ADMIN';

export type NavigationHubKey =
  'COMMAND_CENTER' | 'SALES' | 'PURCHASES' | 'BANKING' | 'ACCOUNTING' | 'PEOPLE_REPORTS' | 'SETTINGS';

export const PRIMARY_HUB_KEYS: readonly NavigationHubKey[] = [
  'COMMAND_CENTER',
  'SALES',
  'PURCHASES',
  'BANKING',
  'ACCOUNTING',
  'PEOPLE_REPORTS',
];

export type NavigationIcon =
  | 'home'
  | 'payroll'
  | 'sales'
  | 'purchases'
  | 'banking'
  | 'treasury'
  | 'ledger'
  | 'inventory'
  | 'masters'
  | 'reports'
  | 'close'
  | 'audit'
  | 'compliance'
  | 'setup'
  | 'team'
  | 'account';

export type SectionKey =
  | 'HOME'
  | 'PAYROLL'
  | 'SALES'
  | 'PURCHASES'
  | 'BANKING'
  | 'TREASURY'
  | 'LEDGER'
  | 'INVENTORY'
  | 'MASTERS'
  | 'REPORTS'
  | 'PRACTICE'
  | 'CLOSE'
  | 'AUDIT'
  | 'COMPLIANCE'
  | 'SETUP'
  | 'TEAM'
  | 'ACCOUNT';

export interface NavigationGroup {
  key: NavigationGroupKey;
  labelEn: string;
  labelBn: string;
}

export interface NavigationHub {
  key: NavigationHubKey;
  labelEn: string;
  labelBn: string;
  path: string;
  icon: NavigationIcon;
  sections: readonly SectionKey[];
  pinnedBottom?: boolean;
}

/** Permission rules are expressed as sets; an empty rule means "every authenticated member". */
export interface NavigationPermissionRule {
  companyAny?: ServerPermission[];
  companyAll?: ServerPermission[];
  organisationPermission?: ServerPermission;
  /** Alternative rule while the user has no active company (for example first-company setup). */
  noCompany?: NavigationPermissionRule;
}

export interface NavigationSection {
  key: SectionKey;
  path: string;
  group: NavigationGroupKey;
  icon: NavigationIcon;
  labelEn: string;
  labelBn: string;
  descriptionEn: string;
  descriptionBn: string;
  permission: NavigationPermissionRule;
}

export interface VisibleNavigationHub extends NavigationHub {
  items: NavigationSection[];
  defaultPath: string;
}

export interface QuickCreateItem {
  id: string;
  labelEn: string;
  labelBn: string;
  href: string;
  section: SectionKey;
  icon: NavigationIcon;
}

export interface NavigationAccess {
  /** False when the membership has no active company yet. */
  hasCompany: boolean;
  hasCompanyPermission: (permission: ServerPermission) => boolean;
  hasOrganisationPermission: (permission: ServerPermission) => boolean;
  excludedSections?: readonly string[];
}

export const NAVIGATION_GROUPS: readonly NavigationGroup[] = [
  { key: 'OPERATIONS', labelEn: 'Daily operations', labelBn: 'দৈনন্দিন কার্যক্রম' },
  { key: 'ACCOUNTING', labelEn: 'Cash & accounting', labelBn: 'নগদ ও হিসাবরক্ষণ' },
  { key: 'CONTROL', labelEn: 'Reports & controls', labelBn: 'রিপোর্ট ও নিয়ন্ত্রণ' },
  { key: 'ADMIN', labelEn: 'Administration', labelBn: 'প্রশাসন' },
];

export const NAVIGATION_SECTIONS: readonly NavigationSection[] = [
  {
    key: 'HOME',
    path: '/app',
    group: 'OPERATIONS',
    icon: 'home',
    labelEn: 'Home',
    labelBn: 'হোম',
    descriptionEn: 'What needs attention today.',
    descriptionBn: 'আজ কী মনোযোগ প্রয়োজন।',
    permission: {},
  },
  {
    key: 'PAYROLL',
    path: '/app/payroll',
    group: 'OPERATIONS',
    icon: 'payroll',
    labelEn: 'Payroll & Labour Act',
    labelBn: 'পে-রোল ও শ্রম আইন',
    descriptionEn: 'Labour Act 2026 payroll runs, overtime, festival bonuses, PF, TDS and BEFTN payouts.',
    descriptionBn: 'শ্রম আইন ২০২৬ পে-রোল, ওভারটাইম, উৎসব ভাতা, পিএফ, টিডিএস ও বিইএফটিএন পরিশোধ।',
    permission: { companyAny: ['POST_TO_GL', 'VIEW_REPORTS', 'VIEW_PAYROLL_PII', 'MANAGE_PAYROLL'] },
  },
  {
    key: 'SALES',
    path: '/app/sales',
    group: 'OPERATIONS',
    icon: 'sales',
    labelEn: 'Sales & receivables',
    labelBn: 'বিক্রয় ও প্রাপ্য',
    descriptionEn: 'Invoices, credit notes, receipts and AR ageing.',
    descriptionBn: 'চালান, ক্রেডিট নোট, রিসিট ও প্রাপ্য এজিং।',
    permission: { companyAny: ['CREATE_COMMERCIAL_DRAFT', 'VIEW_REPORTS', 'VIEW_LIMITED_REPORTS'] },
  },
  {
    key: 'PURCHASES',
    path: '/app/purchases',
    group: 'OPERATIONS',
    icon: 'purchases',
    labelEn: 'Purchases & payables',
    labelBn: 'ক্রয় ও প্রদেয়',
    descriptionEn: 'Bills, expense vouchers, payments and AP ageing.',
    descriptionBn: 'বিল, ব্যয় ভাউচার, পরিশোধ ও প্রদেয় এজিং।',
    permission: { companyAny: ['CREATE_COMMERCIAL_DRAFT', 'VIEW_REPORTS', 'VIEW_LIMITED_REPORTS'] },
  },
  {
    key: 'BANKING',
    path: '/app/banking',
    group: 'ACCOUNTING',
    icon: 'banking',
    labelEn: 'Banking & reconciliation',
    labelBn: 'ব্যাংকিং ও মিলকরণ',
    descriptionEn: 'Statement import, matching, fees and sign-off.',
    descriptionBn: 'স্টেটমেন্ট আমদানি, মিলকরণ, ফি ও অনুমোদন।',
    permission: { companyAny: ['VIEW_REPORTS', 'POST_TO_GL'] },
  },
  {
    key: 'TREASURY',
    path: '/app/treasury',
    group: 'ACCOUNTING',
    icon: 'treasury',
    labelEn: 'Treasury & certificates',
    labelBn: 'কোষাগার ও প্রত্যয়নপত্র',
    descriptionEn: 'Withholding liabilities, challans, deposits and certificates.',
    descriptionBn: 'উৎসে কর দায়, চালান, জমা ও প্রত্যয়নপত্র।',
    permission: { companyAny: ['VIEW_REPORTS', 'POST_TO_GL'] },
  },
  {
    key: 'LEDGER',
    path: '/app/ledger',
    group: 'ACCOUNTING',
    icon: 'ledger',
    labelEn: 'General ledger',
    labelBn: 'সাধারণ খতিয়ান',
    descriptionEn: 'Journals, trial balance, periods and opening balances.',
    descriptionBn: 'জার্নাল, রেওয়ামিল, হিসাবকাল ও উদ্বোধনী ব্যালেন্স।',
    permission: { companyAny: ['VIEW_REPORTS', 'POST_TO_GL'] },
  },
  {
    key: 'INVENTORY',
    path: '/app/inventory',
    group: 'OPERATIONS',
    icon: 'inventory',
    labelEn: 'Inventory',
    labelBn: 'মজুদ',
    descriptionEn: 'Stock moves, valuation and the inventory control proof.',
    descriptionBn: 'স্টক চলাচল, মূল্যায়ন ও মজুদ নিয়ন্ত্রণ প্রমাণ।',
    permission: { companyAny: ['VIEW_REPORTS', 'MANAGE_MASTERS_AND_COA', 'DISPATCH_OR_RECEIVE_STOCK'] },
  },
  {
    key: 'MASTERS',
    path: '/app/masters',
    group: 'ACCOUNTING',
    icon: 'masters',
    labelEn: 'Master data',
    labelBn: 'মাস্টার ডেটা',
    descriptionEn: 'Parties, items, branches and warehouses.',
    descriptionBn: 'পক্ষ, আইটেম, শাখা ও গুদাম।',
    permission: { companyAll: ['MANAGE_MASTERS_AND_COA'] },
  },
  {
    key: 'REPORTS',
    path: '/app/reports',
    group: 'CONTROL',
    icon: 'reports',
    labelEn: 'Reports & statements',
    labelBn: 'রিপোর্ট ও বিবরণী',
    descriptionEn: 'Management accounts, registers and draft statutory schedules.',
    descriptionBn: 'ব্যবস্থাপনা হিসাব, রেজিস্টার ও খসড়া সংবিধিবদ্ধ সূচি।',
    permission: { companyAll: ['VIEW_REPORTS'] },
  },
  {
    key: 'PRACTICE',
    path: '/app/practice',
    group: 'CONTROL',
    icon: 'team',
    labelEn: 'Practice Cockpit',
    labelBn: 'প্র্যাকটিস ককপিট',
    descriptionEn: 'Monitor client closes and overdue filings across your assigned entities.',
    descriptionBn: 'বরাদ্দ করা প্রতিষ্ঠানের হিসাব সমাপনী ও বকেয়া দাখিল দেখুন।',
    permission: {},
  },
  {
    key: 'CLOSE',
    path: '/app/close',
    group: 'CONTROL',
    icon: 'close',
    labelEn: 'Close & controls',
    labelBn: 'সমাপনী ও নিয়ন্ত্রণ',
    descriptionEn: 'Control proofs, close runs and suspense resolution.',
    descriptionBn: 'নিয়ন্ত্রণ প্রমাণ, সমাপনী রান ও সাসপেন্স নিষ্পত্তি।',
    permission: { companyAll: ['VIEW_REPORTS'] },
  },
  {
    key: 'AUDIT',
    path: '/app/audit',
    group: 'CONTROL',
    icon: 'audit',
    labelEn: 'Audit log',
    labelBn: 'অডিট লগ',
    descriptionEn: 'Append-only evidence of material actions.',
    descriptionBn: 'গুরুত্বপূর্ণ কার্যক্রমের সংযোজন-শুধু প্রমাণ।',
    permission: { companyAll: ['VIEW_REPORTS'] },
  },
  {
    key: 'COMPLIANCE',
    path: '/app/compliance',
    group: 'CONTROL',
    icon: 'compliance',
    labelEn: 'Statutory compliance',
    labelBn: 'সংবিধিবদ্ধ সম্মতি',
    descriptionEn: 'Calendar engine, gazetted holidays and NBR / RJSC filing deadlines.',
    descriptionBn: 'ক্যালেন্ডার ইঞ্জিন, সরকারি ছুটি ও এনবিআর / আরজেএসসি দাখিল সময়সীমা।',
    permission: { companyAll: ['VIEW_REPORTS'] },
  },
  {
    key: 'SETUP',
    path: '/app/setup',
    group: 'ADMIN',
    icon: 'setup',
    labelEn: 'Company setup',
    labelBn: 'কোম্পানি সেটআপ',
    descriptionEn: 'Company profile, chart of accounts, periods and settings.',
    descriptionBn: 'কোম্পানি প্রোফাইল, হিসাবের চার্ট, হিসাবকাল ও সেটিংস।',
    permission: {
      companyAll: ['MANAGE_COMPANY_SETTINGS'],
      noCompany: { organisationPermission: 'MANAGE_USERS_AND_ORG' },
    },
  },
  {
    key: 'TEAM',
    path: '/app/team',
    group: 'ADMIN',
    icon: 'team',
    labelEn: 'Team & access',
    labelBn: 'টিম ও প্রবেশাধিকার',
    descriptionEn: 'Invitations, roles and company scope.',
    descriptionBn: 'আমন্ত্রণ, ভূমিকা ও কোম্পানি পরিধি।',
    permission: { organisationPermission: 'MANAGE_USERS_AND_ORG' },
  },
  {
    key: 'ACCOUNT',
    path: '/app/account',
    group: 'ADMIN',
    icon: 'account',
    labelEn: 'Account & sessions',
    labelBn: 'অ্যাকাউন্ট ও সেশন',
    descriptionEn: 'Password, active sessions and sign-out.',
    descriptionBn: 'পাসওয়ার্ড, সক্রিয় সেশন ও সাইন আউট।',
    permission: {},
  },
];

export const SECTION_BY_KEY: Readonly<Record<SectionKey, NavigationSection>> = Object.fromEntries(
  NAVIGATION_SECTIONS.map((section) => [section.key, section]),
) as Record<SectionKey, NavigationSection>;

export const NAVIGATION_HUBS: readonly NavigationHub[] = [
  {
    key: 'COMMAND_CENTER',
    labelEn: 'Command Center',
    labelBn: 'কমান্ড সেন্টার',
    path: '/app',
    icon: 'home',
    sections: ['HOME'],
  },
  {
    key: 'SALES',
    labelEn: 'Sales',
    labelBn: 'বিক্রয়',
    path: '/app/sales',
    icon: 'sales',
    sections: ['SALES'],
  },
  {
    key: 'PURCHASES',
    labelEn: 'Purchases',
    labelBn: 'ক্রয়',
    path: '/app/purchases',
    icon: 'purchases',
    sections: ['PURCHASES'],
  },
  {
    key: 'BANKING',
    labelEn: 'Banking',
    labelBn: 'ব্যাংকিং',
    path: '/app/banking',
    icon: 'banking',
    sections: ['BANKING', 'TREASURY'],
  },
  {
    key: 'ACCOUNTING',
    labelEn: 'Accounting',
    labelBn: 'হিসাবরক্ষণ',
    path: '/app/accounting',
    icon: 'ledger',
    sections: ['LEDGER', 'INVENTORY', 'MASTERS', 'CLOSE', 'AUDIT'],
  },
  {
    key: 'PEOPLE_REPORTS',
    labelEn: 'People & Reports',
    labelBn: 'কর্মী ও রিপোর্ট',
    path: '/app/reports',
    icon: 'reports',
    sections: ['PAYROLL', 'REPORTS', 'COMPLIANCE', 'PRACTICE'],
  },
  {
    key: 'SETTINGS',
    labelEn: 'Settings',
    labelBn: 'সেটিংস',
    path: '/app/settings',
    icon: 'setup',
    sections: ['SETUP', 'TEAM', 'ACCOUNT'],
    pinnedBottom: true,
  },
];

const HUB_BY_SECTION = new Map<SectionKey, NavigationHub>();
for (const hub of NAVIGATION_HUBS) {
  for (const sectionKey of hub.sections) {
    HUB_BY_SECTION.set(sectionKey, hub);
  }
}

export function hubForSection(sectionKey: SectionKey): NavigationHub {
  return HUB_BY_SECTION.get(sectionKey) ?? NAVIGATION_HUBS[0]!;
}

export function canAccessSection(section: NavigationSection, access: NavigationAccess): boolean {
  if (access.excludedSections?.includes(section.key)) return false;
  const rule = !access.hasCompany && section.permission.noCompany ? section.permission.noCompany : section.permission;
  if (rule.organisationPermission && !access.hasOrganisationPermission(rule.organisationPermission)) return false;
  if (rule.companyAll && !rule.companyAll.every((permission) => access.hasCompanyPermission(permission))) return false;
  if (rule.companyAny && rule.companyAny.length > 0) {
    if (!rule.companyAny.some((permission) => access.hasCompanyPermission(permission))) return false;
  }
  return true;
}

export function visibleNavigationSections(access: NavigationAccess): NavigationSection[] {
  return NAVIGATION_SECTIONS.filter((section) => canAccessSection(section, access));
}

export function visibleNavigationHubs(access: NavigationAccess): VisibleNavigationHub[] {
  const result: VisibleNavigationHub[] = [];
  for (const hub of NAVIGATION_HUBS) {
    const items = hub.sections
      .map((sectionKey) => SECTION_BY_KEY[sectionKey])
      .filter((section) => canAccessSection(section, access));
    if (items.length === 0) continue;
    result.push({
      ...hub,
      items,
      defaultPath: items[0]!.path,
    });
  }
  return result;
}

const QUICK_CREATE_DEFINITIONS: ReadonlyArray<{
  item: QuickCreateItem;
  companyPermission: ServerPermission;
}> = [
  {
    item: {
      id: 'new-sales-invoice',
      labelEn: 'New Sales Invoice',
      labelBn: 'নতুন বিক্রয় চালান',
      href: '/app/sales/new',
      section: 'SALES',
      icon: 'sales',
    },
    companyPermission: 'CREATE_COMMERCIAL_DRAFT',
  },
  {
    item: {
      id: 'new-purchase-bill',
      labelEn: 'New Purchase Bill',
      labelBn: 'নতুন ক্রয় বিল',
      href: '/app/purchases/new',
      section: 'PURCHASES',
      icon: 'purchases',
    },
    companyPermission: 'CREATE_COMMERCIAL_DRAFT',
  },
  {
    item: {
      id: 'record-receipt',
      labelEn: 'Record Receipt',
      labelBn: 'প্রাপ্তি লিপিবদ্ধ করুন',
      href: '/app/sales/receipts',
      section: 'SALES',
      icon: 'banking',
    },
    companyPermission: 'POST_TO_GL',
  },
  {
    item: {
      id: 'pay-supplier',
      labelEn: 'Pay Supplier',
      labelBn: 'সরবরাহকারীকে পরিশোধ',
      href: '/app/purchases/payments',
      section: 'PURCHASES',
      icon: 'purchases',
    },
    companyPermission: 'POST_TO_GL',
  },
  {
    item: {
      id: 'new-journal',
      labelEn: 'New Journal',
      labelBn: 'নতুন জার্নাল',
      href: '/app/accounting/journals',
      section: 'LEDGER',
      icon: 'ledger',
    },
    companyPermission: 'POST_TO_GL',
  },
];

export function getQuickCreateItems(access: NavigationAccess): QuickCreateItem[] {
  if (!access.hasCompany) return [];
  return QUICK_CREATE_DEFINITIONS.filter(
    ({ item, companyPermission }) =>
      canAccessSection(SECTION_BY_KEY[item.section], access) && access.hasCompanyPermission(companyPermission),
  ).map(({ item }) => item);
}

export interface NavigationResult {
  section: NavigationSection;
  hub: NavigationHub;
  /** True when the path is a canonical route (no redirect needed). */
  canonical: boolean;
  /** Target path when a root shortcut (/app/home, /app/accounting, /app/settings) redirects. */
  redirectTo?: string;
  /** Optional sub-route label for TopBar breadcrumbs. */
  subLabelEn?: string;
  subLabelBn?: string;
}

interface CanonicalRouteRule {
  path: string;
  section: SectionKey;
  subLabelEn?: string;
  subLabelBn?: string;
}

interface PatternRouteRule {
  pattern: RegExp;
  section: SectionKey;
  subLabelEn: string;
  subLabelBn: string;
}

const ROOT_REDIRECTS: Readonly<Record<string, { section: SectionKey; redirectTo: string }>> = {
  '/app/payroll': { section: 'PAYROLL', redirectTo: '/app/payroll/runs' },
  '/app/reports': { section: 'REPORTS', redirectTo: reportPaths.PROFIT_AND_LOSS },
  '/app/home': { section: 'HOME', redirectTo: '/app' },
  '/app/accounting': { section: 'LEDGER', redirectTo: '/app/accounting/journals' },
  '/app/settings': { section: 'SETUP', redirectTo: '/app/settings/company' },
};

const CANONICAL_STATIC_ROUTES: readonly CanonicalRouteRule[] = [
  { path: '/app', section: 'HOME' },
  // Sales
  { path: '/app/sales', section: 'SALES' },
  { path: '/app/sales/new', section: 'SALES', subLabelEn: 'New invoice', subLabelBn: 'নতুন চালান' },
  { path: '/app/sales/invoices', section: 'SALES', subLabelEn: 'Invoices', subLabelBn: 'চালান' },
  { path: '/app/sales/orders', section: 'SALES', subLabelEn: 'Orders', subLabelBn: 'অর্ডার' },
  { path: '/app/sales/quotes', section: 'SALES', subLabelEn: 'Quotes', subLabelBn: 'কোটেশন' },
  { path: '/app/sales/credit-notes', section: 'SALES', subLabelEn: 'Credit notes', subLabelBn: 'ক্রেডিট নোট' },
  {
    path: '/app/sales/credit-notes/new',
    section: 'SALES',
    subLabelEn: 'New credit note',
    subLabelBn: 'নতুন ক্রেডিট নোট',
  },
  { path: '/app/sales/receipts', section: 'SALES', subLabelEn: 'Receipts', subLabelBn: 'প্রাপ্তি' },
  { path: '/app/sales/customers', section: 'SALES', subLabelEn: 'Customers', subLabelBn: 'গ্রাহক' },
  { path: '/app/sales/ageing', section: 'SALES', subLabelEn: 'AR ageing', subLabelBn: 'প্রাপ্য এজিং' },
  { path: '/app/sales/invoices/new', section: 'SALES', subLabelEn: 'New invoice', subLabelBn: 'নতুন চালান' },
  { path: '/app/sales/orders/new', section: 'SALES', subLabelEn: 'New pro forma', subLabelBn: 'নতুন প্রোফর্মা' },
  { path: '/app/sales/quotes/new', section: 'SALES', subLabelEn: 'New quote', subLabelBn: 'নতুন কোটেশন' },
  { path: '/app/sales/vat-register', section: 'SALES', subLabelEn: 'VAT register', subLabelBn: 'ভ্যাট রেজিস্টার' },
  { path: '/app/sales/tax-policy', section: 'SALES', subLabelEn: 'Tax policy', subLabelBn: 'কর নীতি' },
  // Purchases
  { path: '/app/purchases', section: 'PURCHASES' },
  { path: '/app/purchases/new', section: 'PURCHASES', subLabelEn: 'New bill', subLabelBn: 'নতুন বিল' },
  { path: '/app/purchases/expense/new', section: 'PURCHASES', subLabelEn: 'New expense', subLabelBn: 'নতুন ব্যয়' },
  { path: '/app/purchases/inbox', section: 'PURCHASES', subLabelEn: 'Bill inbox', subLabelBn: 'বিল ইনবক্স' },
  { path: '/app/purchases/bills', section: 'PURCHASES', subLabelEn: 'Bills', subLabelBn: 'বিল' },
  { path: '/app/purchases/orders', section: 'PURCHASES', subLabelEn: 'Purchase orders', subLabelBn: 'ক্রয় অর্ডার' },
  { path: '/app/purchases/grn', section: 'PURCHASES', subLabelEn: 'Goods received', subLabelBn: 'পণ্য গ্রহণ' },
  { path: '/app/purchases/payments', section: 'PURCHASES', subLabelEn: 'Payments', subLabelBn: 'পরিশোধ' },
  { path: '/app/purchases/vendors', section: 'PURCHASES', subLabelEn: 'Vendors', subLabelBn: 'সরবরাহকারী' },
  { path: '/app/purchases/approvals', section: 'PURCHASES', subLabelEn: 'Approvals', subLabelBn: 'অনুমোদন' },
  // Banking & Treasury
  { path: '/app/banking', section: 'BANKING' },
  { path: '/app/banking/accounts', section: 'BANKING', subLabelEn: 'Accounts', subLabelBn: 'হিসাব' },
  { path: '/app/banking/reconcile', section: 'BANKING', subLabelEn: 'Reconcile', subLabelBn: 'মিলকরণ' },
  { path: '/app/banking/transfers', section: 'BANKING', subLabelEn: 'Transfers', subLabelBn: 'স্থানান্তর' },
  { path: '/app/banking/cheques', section: 'BANKING', subLabelEn: 'Cheques', subLabelBn: 'চেক' },
  { path: '/app/banking/petty-cash', section: 'BANKING', subLabelEn: 'Petty cash', subLabelBn: 'খুচরা নগদ' },
  { path: '/app/banking/forecast', section: 'BANKING', subLabelEn: 'Cash forecast', subLabelBn: 'নগদ পূর্বাভাস' },
  { path: '/app/banking/treasury', section: 'TREASURY', subLabelEn: 'Treasury', subLabelBn: 'কোষাগার' },
  { path: '/app/treasury', section: 'TREASURY' },
  { path: '/app/banking/treasury/liabilities', section: 'TREASURY', subLabelEn: 'Liabilities', subLabelBn: 'দায়' },
  {
    path: '/app/banking/treasury/summary',
    section: 'TREASURY',
    subLabelEn: 'Challan summary',
    subLabelBn: 'চালান সারসংক্ষেপ',
  },
  { path: '/app/banking/treasury/challans', section: 'TREASURY', subLabelEn: 'Challans', subLabelBn: 'চালান' },
  { path: '/app/banking/treasury/certificates', section: 'TREASURY', subLabelEn: 'Certificates', subLabelBn: 'সনদ' },
  { path: '/app/banking/treasury/proof', section: 'TREASURY', subLabelEn: 'Deposit proof', subLabelBn: 'জমার প্রমাণ' },
  // Accounting (nested + legacy direct routes)
  { path: '/app/accounting/journals', section: 'LEDGER', subLabelEn: 'Journals', subLabelBn: 'জার্নাল' },
  { path: '/app/accounting/coa', section: 'LEDGER', subLabelEn: 'Chart of accounts', subLabelBn: 'হিসাবের চার্ট' },
  { path: '/app/accounting/trial-balance', section: 'LEDGER', subLabelEn: 'Trial balance', subLabelBn: 'রেওয়ামিল' },
  { path: '/app/accounting/fixed-assets', section: 'LEDGER', subLabelEn: 'Fixed assets', subLabelBn: 'স্থায়ী সম্পদ' },
  { path: '/app/accounting/inventory', section: 'INVENTORY', subLabelEn: 'Inventory', subLabelBn: 'মজুদ' },
  { path: '/app/accounting/masters', section: 'MASTERS', subLabelEn: 'Master data', subLabelBn: 'মাস্টার ডেটা' },
  {
    path: '/app/accounting/close',
    section: 'CLOSE',
    subLabelEn: 'Close & controls',
    subLabelBn: 'সমাপনী ও নিয়ন্ত্রণ',
  },
  { path: '/app/accounting/audit', section: 'AUDIT', subLabelEn: 'Audit log', subLabelBn: 'অডিট লগ' },
  { path: ledgerPaths.NEW, section: 'LEDGER', subLabelEn: 'New journal', subLabelBn: 'নতুন জার্নাল' },
  { path: ledgerPaths.PERIODS, section: 'LEDGER', subLabelEn: 'Periods', subLabelBn: 'হিসাবকাল' },
  { path: ledgerPaths.OPENING, section: 'LEDGER', subLabelEn: 'Opening balances', subLabelBn: 'উদ্বোধনী ব্যালেন্স' },
  { path: ledgerPaths.RECURRING, section: 'LEDGER', subLabelEn: 'Recurring journals', subLabelBn: 'পৌনঃপুনিক জার্নাল' },
  { path: '/app/ledger', section: 'LEDGER' },
  { path: '/app/ledger/new', section: 'LEDGER', subLabelEn: 'New journal', subLabelBn: 'নতুন জার্নাল' },
  { path: '/app/ledger/trial-balance', section: 'LEDGER', subLabelEn: 'Trial balance', subLabelBn: 'রেওয়ামিল' },
  { path: '/app/ledger/periods', section: 'LEDGER', subLabelEn: 'Periods', subLabelBn: 'হিসাবকাল' },
  { path: '/app/inventory', section: 'INVENTORY' },
  { path: '/app/masters', section: 'MASTERS' },
  { path: '/app/close', section: 'CLOSE' },
  { path: '/app/audit', section: 'AUDIT' },
  // People & Reports
  { path: '/app/payroll', section: 'PAYROLL' },
  { path: '/app/payroll/new', section: 'PAYROLL', subLabelEn: 'New payroll run', subLabelBn: 'নতুন পে-রোল রান' },
  { path: '/app/payroll/runs', section: 'PAYROLL', subLabelEn: 'Runs', subLabelBn: 'রান' },
  { path: '/app/payroll/employees', section: 'PAYROLL', subLabelEn: 'Employees', subLabelBn: 'কর্মী' },
  { path: '/app/reports', section: 'REPORTS' },
  { path: '/app/practice', section: 'PRACTICE' },
  {
    path: reportPaths.PROFIT_AND_LOSS,
    section: 'REPORTS',
    subLabelEn: 'Profit or loss',
    subLabelBn: 'মুনাফা বা ক্ষতি',
  },
  {
    path: reportPaths.BALANCE_SHEET,
    section: 'REPORTS',
    subLabelEn: 'Financial position',
    subLabelBn: 'আর্থিক অবস্থান',
  },
  { path: reportPaths.CASH_FLOW, section: 'REPORTS', subLabelEn: 'Cash flows', subLabelBn: 'নগদ প্রবাহ' },
  {
    path: reportPaths.CHANGES_IN_EQUITY,
    section: 'REPORTS',
    subLabelEn: 'Changes in equity',
    subLabelBn: 'ইকুইটির পরিবর্তন',
  },
  { path: reportPaths.TRIAL_BALANCE, section: 'REPORTS', subLabelEn: 'Trial balance', subLabelBn: 'রেওয়ামিল' },
  {
    path: reportPaths.CFO_ANALYTICS,
    section: 'REPORTS',
    subLabelEn: 'Financial ratios & analysis',
    subLabelBn: 'আর্থিক অনুপাত ও বিশ্লেষণ',
  },
  {
    path: reportPaths.VAT_RETURN_DRAFT,
    section: 'REPORTS',
    subLabelEn: 'Mushak 9.1 VAT Return',
    subLabelBn: 'মূসক ৯.১ ভ্যাট রিটার্ন',
  },
  {
    path: reportPaths.VAT_PURCHASE_REGISTER,
    section: 'REPORTS',
    subLabelEn: 'VAT purchase (6.1)',
    subLabelBn: 'ভ্যাট ক্রয় (৬.১)',
  },
  {
    path: reportPaths.VAT_SALES_REGISTER,
    section: 'REPORTS',
    subLabelEn: 'VAT sales (6.2)',
    subLabelBn: 'ভ্যাট বিক্রয় (৬.২)',
  },
  {
    path: reportPaths.MUSHAK_6_2_1,
    section: 'REPORTS',
    subLabelEn: 'Mushak 6.2.1 (Trading)',
    subLabelBn: 'মূসক ৬.২.১ (ট্রেডিং)',
  },
  {
    path: reportPaths.MUSHAK_6_5,
    section: 'REPORTS',
    subLabelEn: 'Mushak 6.5 transfer',
    subLabelBn: 'মূসক ৬.৫ স্থানান্তর',
  },
  {
    path: reportPaths.MUSHAK_6_8,
    section: 'REPORTS',
    subLabelEn: 'Mushak 6.8 debit notes',
    subLabelBn: 'মূসক ৬.৮ ডেবিট নোট',
  },
  {
    path: reportPaths.MUSHAK_6_10,
    section: 'REPORTS',
    subLabelEn: 'Mushak 6.10 (>200k)',
    subLabelBn: 'মূসক ৬.১০ (>২ লাখ)',
  },
  {
    path: reportPaths.WITHHOLDING_REGISTER,
    section: 'REPORTS',
    subLabelEn: 'VDS/TDS register',
    subLabelBn: 'ভিডিএস/টিডিএস রেজিস্টার',
  },
  {
    path: reportPaths.CORPORATE_TAX,
    section: 'REPORTS',
    subLabelEn: 'Corporate tax (s.30 / s.163)',
    subLabelBn: 'কর্পোরেট কর (ধারা ৩০ / ১৬৩)',
  },
  {
    path: reportPaths.SECTION_177_RETURN,
    section: 'REPORTS',
    subLabelEn: 'Monthly TDS (ITA s.177)',
    subLabelBn: 'মাসিক টিডিএস (ধারা ১৭৭)',
  },
  {
    path: reportPaths.QUARTERLY_TAX_RETURN,
    section: 'REPORTS',
    subLabelEn: 'Quarterly return (Q1–Q4)',
    subLabelBn: 'ত্রৈমাসিক রিটার্ন (Q1–Q4)',
  },
  { path: reportPaths.GENERAL_LEDGER, section: 'REPORTS', subLabelEn: 'GL detail', subLabelBn: 'জিএল বিবরণ' },
  { path: reportPaths.AR_AGEING, section: 'REPORTS', subLabelEn: 'Receivables ageing', subLabelBn: 'প্রাপ্য এজিং' },
  { path: reportPaths.AP_AGEING, section: 'REPORTS', subLabelEn: 'Payables ageing', subLabelBn: 'প্রদেয় এজিং' },
  {
    path: reportPaths.STOCK_VALUATION,
    section: 'REPORTS',
    subLabelEn: 'Stock valuation',
    subLabelBn: 'স্টক মূল্যায়ন',
  },
  {
    path: reportPaths.JOURNAL_LISTING,
    section: 'REPORTS',
    subLabelEn: 'Journal listing',
    subLabelBn: 'জার্নাল তালিকা',
  },
  { path: '/app/compliance', section: 'COMPLIANCE' },
  // Settings (nested + legacy direct routes)
  { path: '/app/settings/company', section: 'SETUP', subLabelEn: 'Company', subLabelBn: 'কোম্পানি' },
  { path: '/app/settings/tax', section: 'SETUP', subLabelEn: 'Tax & compliance', subLabelBn: 'কর ও সম্মতি' },
  { path: '/app/settings/team', section: 'TEAM', subLabelEn: 'Team & access', subLabelBn: 'টিম ও প্রবেশাধিকার' },
  { path: '/app/settings/security', section: 'ACCOUNT', subLabelEn: 'Security', subLabelBn: 'নিরাপত্তা' },
  { path: '/app/settings/integrations', section: 'SETUP', subLabelEn: 'Integrations', subLabelBn: 'ইন্টিগ্রেশন' },
  {
    path: '/app/settings/account',
    section: 'ACCOUNT',
    subLabelEn: 'Account & sessions',
    subLabelBn: 'অ্যাকাউন্ট ও সেশন',
  },
  { path: '/app/setup', section: 'SETUP' },
  { path: '/app/team', section: 'TEAM' },
  { path: '/app/account', section: 'ACCOUNT' },
];

const CANONICAL_STATIC_MAP = new Map<string, CanonicalRouteRule>(
  CANONICAL_STATIC_ROUTES.map((rule) => [rule.path, rule]),
);

const CANONICAL_PATTERN_ROUTES: readonly PatternRouteRule[] = [
  {
    pattern: /^\/app\/accounting\/journals\/[^/]+\/edit$/,
    section: 'LEDGER',
    subLabelEn: 'Edit journal',
    subLabelBn: 'জার্নাল সম্পাদনা',
  },
  {
    pattern: /^\/app\/sales\/(?:invoices|orders|quotes|credit-notes)\/[^/]+\/edit$/,
    section: 'SALES',
    subLabelEn: 'Edit draft',
    subLabelBn: 'খসড়া সম্পাদনা',
  },
  {
    pattern: /^\/app\/sales\/orders\/[^/]+$/,
    section: 'SALES',
    subLabelEn: 'Pro forma detail',
    subLabelBn: 'প্রোফর্মার বিবরণ',
  },
  {
    pattern: /^\/app\/sales\/quotes\/[^/]+$/,
    section: 'SALES',
    subLabelEn: 'Quote detail',
    subLabelBn: 'কোটেশনের বিবরণ',
  },
  {
    pattern: /^\/app\/purchases\/approvals\/[^/]+$/,
    section: 'PURCHASES',
    subLabelEn: 'Payment approval',
    subLabelBn: 'পরিশোধ অনুমোদন',
  },
  {
    pattern: /^\/app\/banking\/reconcile\/[^/]+\/[^/]+$/,
    section: 'BANKING',
    subLabelEn: 'Reconcile',
    subLabelBn: 'মিলকরণ',
  },
  {
    pattern: /^\/app\/accounting\/close\/[^/]+\/[^/]+$/,
    section: 'CLOSE',
    subLabelEn: 'Close & controls',
    subLabelBn: 'সমাপনী ও নিয়ন্ত্রণ',
  },
  {
    pattern: /^\/app\/sales\/invoices\/[^/]+$/,
    section: 'SALES',
    subLabelEn: 'Invoice detail',
    subLabelBn: 'চালান বিবরণ',
  },
  {
    pattern: /^\/app\/sales\/credit-notes\/[^/]+$/,
    section: 'SALES',
    subLabelEn: 'Credit note',
    subLabelBn: 'ক্রেডিট নোট',
  },
  {
    pattern: /^\/app\/sales\/receipts\/[^/]+$/,
    section: 'SALES',
    subLabelEn: 'Receipt detail',
    subLabelBn: 'প্রাপ্তি বিবরণ',
  },
  {
    pattern: /^\/app\/purchases\/bills\/[^/]+$/,
    section: 'PURCHASES',
    subLabelEn: 'Bill detail',
    subLabelBn: 'বিল বিবরণ',
  },
  {
    pattern: /^\/app\/purchases\/payments\/[^/]+$/,
    section: 'PURCHASES',
    subLabelEn: 'Payment detail',
    subLabelBn: 'পরিশোধ বিবরণ',
  },
  {
    pattern: /^\/app\/accounting\/journals\/[^/]+$/,
    section: 'LEDGER',
    subLabelEn: 'Journal detail',
    subLabelBn: 'জার্নাল বিবরণ',
  },
  {
    pattern: /^\/app\/ledger\/journals\/[^/]+$/,
    section: 'LEDGER',
    subLabelEn: 'Journal detail',
    subLabelBn: 'জার্নাল বিবরণ',
  },
  { pattern: /^\/app\/payroll\/runs\/[^/]+$/, section: 'PAYROLL', subLabelEn: 'Run detail', subLabelBn: 'রান বিবরণ' },
];

/**
 * Resolve an application path to a section and hub. Unknown subpaths return null so broken deep
 * links render a 404 instead of silently pretending to be valid.
 */
export function resolveNavigationPath(pathname: string): NavigationResult | null {
  const normalised = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  const redirect = ROOT_REDIRECTS[normalised];
  if (redirect) {
    const section = SECTION_BY_KEY[redirect.section];
    return {
      section,
      hub: hubForSection(section.key),
      canonical: false,
      redirectTo: redirect.redirectTo,
    };
  }
  const exact = CANONICAL_STATIC_MAP.get(normalised);
  if (exact) {
    const section = SECTION_BY_KEY[exact.section];
    return {
      section,
      hub: hubForSection(section.key),
      canonical: true,
      subLabelEn: exact.subLabelEn,
      subLabelBn: exact.subLabelBn,
    };
  }
  for (const rule of CANONICAL_PATTERN_ROUTES) {
    if (rule.pattern.test(normalised)) {
      const section = SECTION_BY_KEY[rule.section];
      return {
        section,
        hub: hubForSection(section.key),
        canonical: true,
        subLabelEn: rule.subLabelEn,
        subLabelBn: rule.subLabelBn,
      };
    }
  }
  return null;
}

const SALES_TAB_MAP: Readonly<Record<string, string>> = {
  DOCUMENTS: '/app/sales/invoices',
  QUOTATIONS: '/app/sales/quotes',
  VAT: '/app/sales/vat-register',
  TAX: '/app/sales/tax-policy',
  NEW: '/app/sales/new',
  INVOICES: '/app/sales/invoices',
  ORDERS: '/app/sales/orders',
  QUOTES: '/app/sales/quotes',
  CREDIT_NOTES: '/app/sales/credit-notes',
  RECEIPTS: '/app/sales/receipts',
  CUSTOMERS: '/app/sales/customers',
  AGEING: '/app/sales/ageing',
};

const PURCHASES_TAB_MAP: Readonly<Record<string, string>> = {
  PO_GRN: '/app/purchases/orders',
  ADVANCES: '/app/purchases/payments/advances',
  AGEING: '/app/purchases/ageing',
  WITHHOLDING: '/app/purchases/withholding',
  TAX: '/app/purchases/tax-policy',
  NEW_BILL: '/app/purchases/new',
  NEW_EXPENSE: '/app/purchases/expense/new',
  INBOX: '/app/purchases/inbox',
  BILLS: '/app/purchases/bills',
  ORDERS: '/app/purchases/orders',
  GRN: '/app/purchases/grn',
  PAYMENTS: '/app/purchases/payments',
  VENDORS: '/app/purchases/vendors',
  APPROVALS: '/app/purchases/approvals',
};

const LEDGER_TAB_MAP: Readonly<Record<string, string>> = ledgerPaths;

const PAYROLL_TAB_MAP: Readonly<Record<string, string>> = {
  RUNS: '/app/payroll/runs',
  EMPLOYEES: '/app/payroll/employees',
};

const REPORTS_TAB_MAP: Readonly<Record<string, string>> = {
  ...reportPaths,
  WITHHOLDING_RETURN: reportPaths.SECTION_177_RETURN,
};

/**
 * Map legacy `?tab=`, `?report=`, `?document=`, `?journal=`, and `?run=` query URLs on
 * section root and Sales list paths to canonical nested paths while preserving unrelated query params (`company`,
 * `search`). Returns `null` when already canonical or no legacy query applies.
 */
export function resolveLegacyQueryRedirect(pathname: string, search: string): string | null {
  if (!search) return null;
  const normalised = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  const params = new URLSearchParams(search);
  const tab = params.get('tab');
  const nextNew = params.get('new');
  let target: string | null = null;

  if (normalised === '/app/sales' || Object.values(SALES_TAB_MAP).includes(normalised)) {
    const receipt = params.get('receipt');
    const doc = params.get('document');
    if (receipt) {
      target = `/app/sales/receipts/${encodeURIComponent(receipt)}`;
      params.delete('receipt');
      params.delete('tab');
    } else if (doc) {
      const requestedList = tab ? SALES_TAB_MAP[tab] : normalised;
      const documentLists = ['/app/sales/credit-notes', '/app/sales/quotes', '/app/sales/orders'];
      const list = requestedList && documentLists.includes(requestedList) ? requestedList : '/app/sales/invoices';
      target = `${list}/${encodeURIComponent(doc)}`;
      params.delete('document');
      params.delete('tab');
    } else if (nextNew === 'credit') {
      target = '/app/sales/credit-notes/new';
      params.delete('new');
      params.delete('tab');
    } else if (nextNew === '1' || nextNew === 'invoice') {
      target = '/app/sales/new';
      params.delete('new');
      params.delete('tab');
    } else if (tab && SALES_TAB_MAP[tab]) {
      target = SALES_TAB_MAP[tab]!;
      params.delete('tab');
    }
  } else if (normalised === '/app/purchases') {
    const payment = params.get('payment');
    const doc = params.get('document');
    if (payment) {
      target = `/app/purchases/payments/${encodeURIComponent(payment)}`;
      params.delete('payment');
      params.delete('tab');
    } else if (doc) {
      target = `/app/purchases/bills/${encodeURIComponent(doc)}`;
      params.delete('document');
      params.delete('tab');
    } else if (nextNew === 'expense') {
      target = '/app/purchases/expense/new';
      params.delete('new');
      params.delete('tab');
    } else if (nextNew === '1' || nextNew === 'bill') {
      target = '/app/purchases/new';
      params.delete('new');
      params.delete('tab');
    } else if (tab && PURCHASES_TAB_MAP[tab]) {
      target = PURCHASES_TAB_MAP[tab]!;
      params.delete('tab');
    }
  } else if (normalised === '/app/ledger' || normalised === '/app/accounting') {
    const journal = params.get('journal');
    if (journal) {
      target = `/app/accounting/journals/${encodeURIComponent(journal)}`;
      params.delete('journal');
      params.delete('tab');
    } else if (nextNew === '1') {
      target = ledgerPaths.NEW;
      params.delete('new');
      params.delete('tab');
    } else if (tab && LEDGER_TAB_MAP[tab]) {
      target = LEDGER_TAB_MAP[tab]!;
      params.delete('tab');
    }
  } else if (normalised === '/app/payroll') {
    const run = params.get('run');
    if (run) {
      target = `/app/payroll/runs/${encodeURIComponent(run)}`;
      params.delete('run');
      params.delete('tab');
    } else if (nextNew === '1') {
      target = '/app/payroll/new';
      params.delete('new');
      params.delete('tab');
    } else if (tab && PAYROLL_TAB_MAP[tab]) {
      target = PAYROLL_TAB_MAP[tab]!;
      params.delete('tab');
    }
  } else if (normalised === '/app/reports') {
    const report = params.get('report') ?? tab;
    if (report && REPORTS_TAB_MAP[report]) {
      target = REPORTS_TAB_MAP[report]!;
      params.delete('report');
      params.delete('tab');
    }
  }

  if (!target) return null;
  const remaining = params.toString();
  return remaining ? `${target}?${remaining}` : target;
}

export function navigationGroup(key: NavigationGroupKey): NavigationGroup {
  return NAVIGATION_GROUPS.find((group) => group.key === key) ?? NAVIGATION_GROUPS[0]!;
}

export function isKnownApplicationPrefix(pathname: string): boolean {
  return (
    resolveNavigationPath(pathname) !== null ||
    NAVIGATION_SECTIONS.some((section) => pathname === section.path || pathname.startsWith(`${section.path}/`))
  );
}
