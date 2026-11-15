import { localized, type Locale } from '../../core/i18n';
import type { TaxCategory } from '../../core/types';
import type { ExperienceMode } from '../../preferences/AppPreferences';
import type {
  PurchaseDocumentType,
  PurchasePaymentMethod,
  PurchaseTdsNature,
} from '../../purchases/api';

export type PurchaseScenarioId =
  | 'std_goods_15'
  | 'commercial_trader'
  | 'it_tech_service'
  | 'legal_consultancy'
  | 'office_rent'
  | 'contractor_supply'
  | 'advertising_media'
  | 'transport_logistics'
  | 'local_no_mushak63';

export interface PurchaseTaxScenario {
  id: PurchaseScenarioId;
  docTypes: readonly PurchaseDocumentType[];
  preferredDocType?: PurchaseDocumentType;
  labelEn: string;
  labelBn: string;
  badgeEn: string;
  badgeBn: string;
  taxCategory: TaxCategory;
  tdsNature: PurchaseTdsNature;
  paymentMethod: PurchasePaymentMethod;
  vdsApplicable: boolean;
  expectsMushak63: boolean;
  statutoryRefEn: string;
  statutoryRefBn: string;
  guidedEn: string;
  guidedBn: string;
  accountantEn: string;
  accountantBn: string;
  cfoEn: string;
  cfoBn: string;
}

export const PURCHASE_TAX_SCENARIOS: readonly PurchaseTaxScenario[] = [
  {
    id: 'std_goods_15',
    docTypes: ['PURCHASE_BILL', 'EXPENSE_VOUCHER'],
    preferredDocType: 'PURCHASE_BILL',
    labelEn: 'Goods (15% VAT)',
    labelBn: 'পণ্য ক্রয় (১৫% ভ্যাট)',
    badgeEn: '15% Rebateable · 3% TDS',
    badgeBn: '১৫% রেয়াতযোগ্য · ৩% টিডিএস',
    taxCategory: 'STANDARD_15',
    tdsNature: 'SUPPLY_OF_GOODS',
    paymentMethod: 'BANK',
    vdsApplicable: false,
    expectsMushak63: true,
    statutoryRefEn: 'VAT Act 2012 s.46 · ITA 2023 s.89',
    statutoryRefBn: 'ভ্যাট আইন ২০১২ ধারা ৪৬ · আয়কর আইন ২০২৩ ধারা ৮৯',
    guidedEn:
      'Collect the supplier Mushak 6.3 and pay through your bank account if the base exceeds BDT 1,00,000 so you can claim the full 15% VAT back.',
    guidedBn:
      'সরবরাহকারীর কাছ থেকে মূসক ৬.৩ নিন এবং মূল্য ১,০০,০০০ টাকার বেশি হলে ব্যাংক চ্যানেলে পরিশোধ করুন যাতে ১৫% ভ্যাট রেয়াত পান।',
    accountantEn:
      'Standard 15% taxable supply: eligible for Mushak 9.1 input credit under s.46 with valid 13-digit supplier BIN, Mushak 6.3, and non-cash settlement above BDT 1,00,000; 3% TDS applies under s.89.',
    accountantBn:
      'স্ট্যান্ডার্ড ১৫% করযোগ্য সরবরাহ: বৈধ ১৩-অঙ্কের বিআইএন, মূসক ৬.৩ ও ১,০০,০০০ টাকার উপরে ব্যাংক পরিশোধ থাকলে ধারা ৪৬-এ ইনপুট রেয়াত পাওয়া যায়; ধারা ৮৯ অনুযায়ী ৩% টিডিএস প্রযোজ্য।',
    cfoEn:
      'Claiming the 15% input VAT rebate protects gross margin; banking settlement preserves both VAT credit and s.55 expense deductibility.',
    cfoBn:
      '১৫% ইনপুট ভ্যাট রেয়াত গ্রস মার্জিন রক্ষা করে; ব্যাংক পরিশোধ ভ্যাট ক্রেডিট ও ধারা ৫৫-এর খরচ অনুমোদন নিশ্চিত করে।',
  },
  {
    id: 'commercial_trader',
    docTypes: ['PURCHASE_BILL', 'EXPENSE_VOUCHER'],
    preferredDocType: 'PURCHASE_BILL',
    labelEn: 'Commercial Trader (5%)',
    labelBn: 'কমার্শিয়াল ট্রেডার (৫%)',
    badgeEn: '5% VAT · Non-Rebateable',
    badgeBn: '৫% ভ্যাট · অ-রেয়াতযোগ্য',
    taxCategory: 'TRADING_5',
    tdsNature: 'SUPPLY_OF_GOODS',
    paymentMethod: 'BANK',
    vdsApplicable: false,
    expectsMushak63: true,
    statutoryRefEn: 'VAT Act 2012 Third Schedule · ITA 2023 s.89',
    statutoryRefBn: 'ভ্যাট আইন ২০১২ তৃতীয় তফসিল · আয়কর আইন ২০২৩ ধারা ৮৯',
    guidedEn:
      'When buying from a commercial importer or trader charging 5% VAT, the 5% tax becomes part of your purchase cost rather than a refundable VAT credit.',
    guidedBn:
      'কমার্শিয়াল আমদানিকারক বা ব্যবসায়ীর ৫% ভ্যাট চালানে এই ৫% ভ্যাট ফেরতযোগ্য রেয়াত হয় না; এটি সরাসরি ক্রয় ব্যয়ের অংশ হয়ে যায়।',
    accountantEn:
      '5% commercial trading rate under s.46(1)(ga) cannot be claimed as input VAT credit and capitalises into inventory or expense cost; 3% s.89 TDS applies on supply value.',
    accountantBn:
      '৫% ট্রেডিং ভ্যাট ধারা ৪৬(১)(গ) অনুযায়ী ইনপুট ক্রেডিট হিসেবে নেওয়া যায় না এবং মজুদ বা খরচে যুক্ত হয়; সরবরাহ মূল্যে ধারা ৮৯-এ ৩% টিডিএস প্রযোজ্য।',
    cfoEn:
      'Remember to price the 5% unrecoverable VAT into landed unit cost so product margins are not overstated.',
    cfoBn:
      'অ-রেয়াতযোগ্য ৫% ভ্যাট পণ্যের মোট খরচে ধরুন, যাতে মুনাফার হিসাব অতিরঞ্জিত না হয়।',
  },
  {
    id: 'it_tech_service',
    docTypes: ['PURCHASE_BILL', 'EXPENSE_VOUCHER'],
    preferredDocType: 'PURCHASE_BILL',
    labelEn: 'IT & Software Service',
    labelBn: 'আইটি ও সফটওয়্যার সেবা',
    badgeEn: '15% VDS · 10% TDS (s.90)',
    badgeBn: '১৫% ভিডিএস · ১০% টিডিএস',
    taxCategory: 'STANDARD_15',
    tdsNature: 'PROFESSIONAL_OR_TECHNICAL_SERVICES',
    paymentMethod: 'BANK',
    vdsApplicable: true,
    expectsMushak63: true,
    statutoryRefEn: 'ITA 2023 s.90 · VAT VDS (Mushak 6.6)',
    statutoryRefBn: 'আয়কর আইন ২০২৩ ধারা ৯০ · ভিডিএস (মূসক ৬.৬)',
    guidedEn:
      'For software development, SaaS support, or technical fees, deduct 10% income tax and hold the 15% VAT to deposit to the government treasury, then issue Mushak 6.6.',
    guidedBn:
      'সফটওয়্যার বা প্রযুক্তিগত সেবার বিলে ১০% টিডিএস ও ১৫% ভ্যাট (ভিডিএস) কেটে সরকারি কোষাগারে জমা দিন এবং সরবরাহকারীকে মূসক ৬.৬ দিন।',
    accountantEn:
      'Technical & software services carry 10% TDS under ITA 2023 s.90 (15% if valid 12-digit e-TIN is missing). Withhold 15% VAT as VDS and issue Mushak 6.6 to keep s.46 credit valid.',
    accountantBn:
      'প্রযুক্তি ও সফটওয়্যার সেবায় ধারা ৯০ অনুযায়ী ১০% টিডিএস (বৈধ ১২-অঙ্কের টিআইএন না থাকলে ১৫%) ও ভিডিএস প্রযোজ্য; মূসক ৬.৬ ইস্যু করলে ধারা ৪৬ রেয়াত বজায় থাকে।',
    cfoEn:
      'Withholding splits one invoice into vendor cash and scheduled treasury obligations — cash leaves your account on the challan cycle rather than upfront.',
    cfoBn:
      'উৎসে কর ও ভ্যাট কর্তনের ফলে সম্পূর্ণ অর্থ একসাথে সরবরাহকারীকে দিতে হয় না; সরকারি চালান চক্র অনুযায়ী নগদ প্রবাহ পরিচালিত হয়।',
  },
  {
    id: 'legal_consultancy',
    docTypes: ['EXPENSE_VOUCHER', 'PURCHASE_BILL'],
    preferredDocType: 'EXPENSE_VOUCHER',
    labelEn: 'Legal & Consultancy',
    labelBn: 'আইনি ও পরামর্শ ফি',
    badgeEn: '15% VDS · 10% TDS (s.90)',
    badgeBn: '১৫% ভিডিএস · ১০% টিডিএস',
    taxCategory: 'STANDARD_15',
    tdsNature: 'PROFESSIONAL_OR_TECHNICAL_SERVICES',
    paymentMethod: 'BANK',
    vdsApplicable: true,
    expectsMushak63: true,
    statutoryRefEn: 'ITA 2023 s.90 · VAT VDS (Mushak 6.6)',
    statutoryRefBn: 'আয়কর আইন ২০২৩ ধারা ৯০ · ভিডিএস (মূসক ৬.৬)',
    guidedEn:
      'Advisory, audit, and legal retainers require 10% income tax deduction at source and VAT withholding. Verify the firm’s 12-digit e-TIN to avoid the higher 15% deduction rate.',
    guidedBn:
      'আইনি, অডিট ও পরামর্শ সেবায় ১০% আয়কর এবং ১৫% ভ্যাট কর্তন করতে হয়। বাড়তি ১৫% কর এড়াতে প্রতিষ্ঠানের ১২-অঙ্কের ই-টিআইএন যাচাই করে নিন।',
    accountantEn:
      'Professional services under ITA 2023 s.90 incur 10% TDS (upscaled by 50% to 15% without valid e-TIN under s.120). Deduct VDS and issue Mushak 6.6 alongside the tax challan.',
    accountantBn:
      'আয়কর আইন ২০২৩ ধারা ৯০-এ পেশাগত সেবায় ১০% টিডিএস (টিআইএন না থাকলে ৫০% বেড়ে ১৫%) প্রযোজ্য। ভিডিএস কেটে মূসক ৬.৬ ও এ-চালান দিন।',
    cfoEn:
      'Ensure partner e-TINs are on file before remittance so you neither over-deduct from key advisors nor risk s.55 expense disallowance.',
    cfoBn:
      'পরিশোধের আগে পরামর্শকের ই-টিআইএন সংরক্ষণ করুন যাতে অতিরিক্ত কর্তন বা ধারা ৫৫-এর কর ঝুঁকি না থাকে।',
  },
  {
    id: 'office_rent',
    docTypes: ['EXPENSE_VOUCHER', 'PURCHASE_BILL'],
    preferredDocType: 'EXPENSE_VOUCHER',
    labelEn: 'Commercial Office Rent',
    labelBn: 'বাণিজ্যিক অফিস ভাড়া',
    badgeEn: '15% VDS · 5% TDS (s.109)',
    badgeBn: '১৫% ভিডিএস · ৫% টিডিএস',
    taxCategory: 'STANDARD_15',
    tdsNature: 'COMMERCIAL_RENT',
    paymentMethod: 'BANK',
    vdsApplicable: true,
    expectsMushak63: true,
    statutoryRefEn: 'ITA 2023 s.109 · VAT VDS 15% (s.49)',
    statutoryRefBn: 'আয়কর আইন ২০২৩ ধারা ১০৯ · ভ্যাট ভিডিএস ১৫%',
    guidedEn:
      'Commercial rent carries 5% TDS for the landlord and 15% VAT withheld by the tenant. Always pay rent via bank transfer so the expense stays tax-deductible.',
    guidedBn:
      'বাণিজ্যিক অফিস ভাড়ায় ৫% টিডিএস এবং ভাড়াটিয়া কর্তৃক ১৫% ভ্যাট (ভিডিএস) কর্তন বাধ্যতামূলক। ভাড়া সবসময় ব্যাংক চ্যানেলে পরিশোধ করুন।',
    accountantEn:
      'ITA 2023 s.109 requires 5% TDS on commercial rent (7.5% without landlord e-TIN) plus mandatory 15% VDS under VAT s.49. Claim input VAT with Mushak 6.6 and treasury deposit evidence.',
    accountantBn:
      'আয়কর আইন ধারা ১০৯-এ বাণিজ্যিক ভাড়ায় ৫% টিডিএস (টিআইএন ছাড়া ৭.৫%) এবং ধারা ৪৯-এ ১৫% ভিডিএস বাধ্যতামূলক। ট্রেজারি জমা ও মূসক ৬.৬ থাকলে রেয়াত পাওয়া যায়।',
    cfoEn:
      'Recurring rent is a prime audit item: keeping rent routed through banking channels protects both annual corporate tax deductions and monthly VAT credit.',
    cfoBn:
      'অফিস ভাড়া অডিটের অন্যতম প্রধান ক্ষেত্র; ব্যাংক চ্যানেলে পরিশোধ কর্পোরেট কর ছাড় ও মাসিক ভ্যাট রেয়াত উভয়ই নিরাপদ রাখে।',
  },
  {
    id: 'contractor_supply',
    docTypes: ['PURCHASE_BILL', 'EXPENSE_VOUCHER'],
    preferredDocType: 'PURCHASE_BILL',
    labelEn: 'Contractor / Procurement',
    labelBn: 'ঠিকাদার ও সংগ্রহ সরবরাহ',
    badgeEn: '7.5% VDS · 3% TDS (s.89)',
    badgeBn: '৭.৫% ভিডিএস · ৩% টিডিএস',
    taxCategory: 'PROCUREMENT_7_5',
    tdsNature: 'CONTRACTOR_OR_SUBCONTRACTOR',
    paymentMethod: 'BANK',
    vdsApplicable: true,
    expectsMushak63: true,
    statutoryRefEn: 'ITA 2023 s.89 · Procurement Provider 7.5% VDS',
    statutoryRefBn: 'আয়কর আইন ২০২৩ ধারা ৮৯ · প্রকিউরমেন্ট প্রোভাইডার ৭.৫% ভিডিএস',
    guidedEn:
      'Procurement and contractor bills normally carry 7.5% VAT and 3% income tax withholding. Because the VAT rate is 7.5%, it adds to project cost instead of being reclaimed.',
    guidedBn:
      'ঠিকাদার বা সংগ্রহ সরবরাহের বিলে সাধারণত ৭.৫% ভ্যাট ও ৩% টিডিএস কর্তন হয়। ৭.৫% হারে ভ্যাট হওয়ায় এটি রেয়াত না হয়ে খরচের সাথে যুক্ত হয়।',
    accountantEn:
      'Procurement/contractor supplies at 7.5% VAT require mandatory VDS withholding + Mushak 6.6; input VAT below 15% is disallowed for s.46 rebate. Deduct 3% TDS under s.89.',
    accountantBn:
      '৭.৫% প্রকিউরমেন্ট/ঠিকাদার সরবরাহে ভিডিএস কর্তন ও মূসক ৬.৬ বাধ্যতামূলক; ১৫%-এর কম হওয়ায় ধারা ৪৬ রেয়াত প্রযোজ্য নয়। ধারা ৮৯ অনুযায়ী ৩% টিডিএস কাটুন।',
    cfoEn:
      'Budget the 7.5% non-rebateable VAT into capex or operating contractor quotes up front rather than expecting a Mushak 9.1 offset.',
    cfoBn:
      'প্রকল্প বা ক্যাপেক্স বাজেটে ৭.৫% অ-রেয়াতযোগ্য ভ্যাট আগেই অন্তর্ভুক্ত রাখুন।',
  },
  {
    id: 'advertising_media',
    docTypes: ['EXPENSE_VOUCHER', 'PURCHASE_BILL'],
    preferredDocType: 'EXPENSE_VOUCHER',
    labelEn: 'Advertising & Media',
    labelBn: 'বিজ্ঞাপন ও ডিজিটাল মিডিয়া',
    badgeEn: '15% VDS · 5% TDS (s.92)',
    badgeBn: '১৫% ভিডিএস · ৫% টিডিএস',
    taxCategory: 'STANDARD_15',
    tdsNature: 'ADVERTISING_OR_MEDIA',
    paymentMethod: 'BANK',
    vdsApplicable: true,
    expectsMushak63: true,
    statutoryRefEn: 'ITA 2023 s.92 · VAT VDS 15% (Mushak 6.6)',
    statutoryRefBn: 'আয়কর আইন ২০২৩ ধারা ৯২ · ১৫% ভিডিএস (মূসক ৬.৬)',
    guidedEn:
      'Agency campaigns, media buying, and production services carry 5% TDS and 15% VDS. Hold both deductions and pay the agency the remaining net amount.',
    guidedBn:
      'বিজ্ঞাপন সংস্থা বা মিডিয়া ক্রয়ের বিলে ৫% টিডিএস ও ১৫% ভিডিএস কেটে অবশিষ্ট নিট টাকা সরবরাহকারীকে পরিশোধ করুন।',
    accountantEn:
      'Advertising and media services incur 5% TDS under ITA 2023 s.92 (7.5% without e-TIN) plus 15% VDS with Mushak 6.6 for valid s.46 input credit.',
    accountantBn:
      'আয়কর আইন ধারা ৯২-এ বিজ্ঞাপন ও মিডিয়ায় ৫% টিডিএস (টিআইএন ছাড়া ৭.৫%) ও ১৫% ভিডিএস প্রযোজ্য; মূসক ৬.৬ থাকলে ধারা ৪৬ ক্রেডিট পাওয়া যায়।',
    cfoEn:
      'Marketing retainers often cross BDT 1,00,000 quickly — settling via bank preserves full VAT credit and tax deductibility.',
    cfoBn:
      'মার্কেটিং বিল প্রায়ই ১,০০,০০০ টাকা ছাড়িয়ে যায়; ব্যাংক পরিশোধ ভ্যাট রেয়াত ও কর ছাড় অক্ষুণ্ণ রাখে।',
  },
  {
    id: 'transport_logistics',
    docTypes: ['EXPENSE_VOUCHER', 'PURCHASE_BILL'],
    preferredDocType: 'PURCHASE_BILL',
    labelEn: 'Transport & Logistics',
    labelBn: 'পরিবহন ও লজিস্টিকস',
    badgeEn: '15% VDS · 3% TDS (s.91)',
    badgeBn: '১৫% ভিডিএস · ৩% টিডিএস',
    taxCategory: 'STANDARD_15',
    tdsNature: 'TRANSPORT_OR_LOGISTICS',
    paymentMethod: 'BANK',
    vdsApplicable: true,
    expectsMushak63: true,
    statutoryRefEn: 'ITA 2023 s.91 · VAT VDS (Mushak 6.6)',
    statutoryRefBn: 'আয়কর আইন ২০২৩ ধারা ৯১ · ভিডিএস (মূসক ৬.৬)',
    guidedEn:
      'Freight, courier, and fleet logistics bills typically require 3% TDS and VAT withholding when booked from registered logistics providers.',
    guidedBn:
      'মালবাহী পরিবহন, কুরিয়ার ও লজিস্টিকস বিলে ৩% টিডিএস এবং প্রযোজ্য ক্ষেত্রে ১৫% ভিডিএস কর্তন করতে হয়।',
    accountantEn:
      'Transport and carriage services fall under ITA 2023 s.91 at 3% TDS (4.5% without valid e-TIN). Withhold VAT via Mushak 6.6 when billed by a VAT-registered agency.',
    accountantBn:
      'পরিবহন ও ফ্রেইট সেবায় ধারা ৯১ অনুযায়ী ৩% টিডিএস (বৈধ টিআইএন না থাকলে ৪.৫%) এবং নিবন্ধিত প্রতিষ্ঠানের ক্ষেত্রে ভিডিএস প্রযোজ্য।',
    cfoEn:
      'Consolidating monthly carrier invoices into bank transfers eliminates s.46 cash-limit leakage across branch shipments.',
    cfoBn:
      'মাসিক পরিবহন বিল একত্রিত করে ব্যাংকে পরিশোধ করলে নগদ সীমার কারণে ভ্যাট রেয়াত নষ্ট হয় না।',
  },
  {
    id: 'local_no_mushak63',
    docTypes: ['EXPENSE_VOUCHER', 'PURCHASE_BILL'],
    preferredDocType: 'EXPENSE_VOUCHER',
    labelEn: 'Local Buy (No Mushak 6.3)',
    labelBn: 'স্থানীয় ক্রয় (মূসক ৬.৩ ছাড়া)',
    badgeEn: 'No VAT Credit · Petty / Exempt',
    badgeBn: 'ভ্যাট রেয়াত নেই · সাধারণ ব্যয়',
    taxCategory: 'OUT_OF_SCOPE',
    tdsNature: 'NONE',
    paymentMethod: 'BANK',
    vdsApplicable: false,
    expectsMushak63: false,
    statutoryRefEn: 'VAT Act 2012 s.46(1)(a) · ITA 2023 s.55',
    statutoryRefBn: 'ভ্যাট আইন ২০১২ ধারা ৪৬(১)(ক) · আয়কর আইন ধারা ৫৫',
    guidedEn:
      'Use for small local purchases or unregistered vendors who cannot issue a Mushak 6.3 tax invoice. Zero VAT credit is claimed here.',
    guidedBn:
      'অনিবন্ধিত বিক্রেতা বা মূসক ৬.৩ বিহীন ছোট স্থানীয় ক্রয়ের জন্য এটি ব্যবহার করুন। এতে কোনো ইনপুট ভ্যাট রেয়াত দাবি করা হয় না।',
    accountantEn:
      'Out-of-scope / non-Mushak 6.3 local expense: no input VAT credit may be recorded under s.46. Apply TDS manually if annual payments to the supplier exceed statutory thresholds.',
    accountantBn:
      'মূসক ৬.৩-বিহীন বা ভ্যাটের আওতাবহির্ভূত স্থানীয় ব্যয়ে ধারা ৪৬ অনুযায়ী কোনো ইনপুট ভ্যাট ক্রেডিট নেওয়া যায় না। সীমা অতিক্রম করলে প্রযোজ্য টিডিএস যাচাই করুন।',
    cfoEn:
      'Watch vendor concentration here — recurring local buys without Mushak 6.3 signal missed VAT credits and potential corporate tax add-backs if paid in cash.',
    cfoBn:
      'মূসক ৬.৩ ছাড়া পুনরাবৃত্তিমূলক ক্রয়ে নজর রাখুন—এতে ভ্যাট রেয়াত হাতছাড়া হয় এবং নগদে বড় পরিশোধে কর ঝুঁকি তৈরি হয়।',
  },
];

export type SalesScenarioId =
  | 'std_supply_15'
  | 'export_zero'
  | 'truncated_reduced'
  | 'exempt_domestic'
  | 'corporate_withholding';

export type SalesAitPreviewNature = 'NONE' | 'GOODS_S89' | 'SERVICES_S90';

export interface SalesTaxScenario {
  id: SalesScenarioId;
  labelEn: string;
  labelBn: string;
  badgeEn: string;
  badgeBn: string;
  taxCategory: TaxCategory;
  supportsReducedToggle?: boolean;
  withholdingBuyerPreview: boolean;
  defaultAitNature: SalesAitPreviewNature;
  statutoryRefEn: string;
  statutoryRefBn: string;
  guidedEn: string;
  guidedBn: string;
  accountantEn: string;
  accountantBn: string;
  cfoEn: string;
  cfoBn: string;
}

export const SALES_TAX_SCENARIOS: readonly SalesTaxScenario[] = [
  {
    id: 'std_supply_15',
    labelEn: 'Standard 15% (Mushak 6.3)',
    labelBn: 'স্ট্যান্ডার্ড ১৫% (মূসক ৬.৩)',
    badgeEn: '15% Output VAT',
    badgeBn: '১৫% আউটপুট ভ্যাট',
    taxCategory: 'STANDARD_15',
    withholdingBuyerPreview: false,
    defaultAitNature: 'NONE',
    statutoryRefEn: 'VAT Act 2012 s.15 · Mushak 6.3',
    statutoryRefBn: 'ভ্যাট আইন ২০১২ ধারা ১৫ · মূসক ৬.৩',
    guidedEn:
      'Most regular B2B and retail goods or services carry 15% VAT. Issuing a Mushak 6.3 gives your registered buyer full VAT credit.',
    guidedBn:
      'অধিকাংশ নিয়মিত পণ্য ও সেবায় ১৫% ভ্যাট প্রযোজ্য। মূসক ৬.৩ চালান দিলে আপনার নিবন্ধিত ক্রেতা পূর্ণ ভ্যাট রেয়াত পান।',
    accountantEn:
      'Standard 15% taxable supply generates Mushak 6.3 evidence and feeds Mushak 9.1 Note 4 output tax while keeping upstream input credits eligible.',
    accountantBn:
      'স্ট্যান্ডার্ড ১৫% করযোগ্য সরবরাহে মূসক ৬.৩ তৈরি হয় এবং মূসক ৯.১ নোট ৪-এ আউটপুট কর হিসেবে যুক্ত হয়।',
    cfoEn:
      'Full 15% invoicing preserves your ability to offset input VAT on raw materials, rent, and services in Mushak 9.1.',
    cfoBn:
      '১৫% ভ্যাটযুক্ত বিক্রয় কাঁচামাল, ভাড়া ও সেবার বিপরীতে প্রদত্ত ইনপুট ভ্যাট সমন্বয়ের পূর্ণ সুযোগ বজায় রাখে।',
  },
  {
    id: 'export_zero',
    labelEn: 'Zero-Rated Export (0%)',
    labelBn: 'জিরো-রেটেড রপ্তানি (০%)',
    badgeEn: '0% VAT · Export',
    badgeBn: '০% ভ্যাট · রপ্তানি',
    taxCategory: 'EXPORT_ZERO',
    withholdingBuyerPreview: false,
    defaultAitNature: 'NONE',
    statutoryRefEn: 'VAT Act 2012 s.24 · Zero-Rated Supply',
    statutoryRefBn: 'ভ্যাট আইন ২০১২ ধারা ২৪ · শূন্য-হার সরবরাহ',
    guidedEn:
      'Direct exports and deemed exports are taxed at 0% VAT. Keep Bill of Export or L/C documents linked for your VAT return.',
    guidedBn:
      'সরাসরি বা ডিমড রপ্তানিতে ০% ভ্যাট প্রযোজ্য। ভ্যাট রিটার্নের জন্য বিল অব এক্সপোর্ট বা এলসি নথি সংরক্ষণ করুন।',
    accountantEn:
      'Zero-rated supply under VAT s.24 charges 0% output VAT while retaining full s.46 input VAT credit eligibility (carry-forward or refund via Mushak 9.1).',
    accountantBn:
      'ধারা ২৪-এ শূন্য-হার সরবরাহে আউটপুট ভ্যাট ০% হলেও ধারা ৪৬ অনুযায়ী ইনপুট ভ্যাট রেয়াত বা রিফান্ডের অধিকার অক্ষুণ্ণ থাকে।',
    cfoEn:
      'Zero-rated revenue improves export competitiveness while preserving refundable input VAT credits on domestic overhead.',
    cfoBn:
      'জিরো-রেটেড রপ্তানি মূল্য প্রতিযোগিতা বাড়ায় এবং দেশীয় ব্যয়ের ওপর প্রদত্ত ভ্যাট ফেরত পাওয়ার সুযোগ খোলে।',
  },
  {
    id: 'truncated_reduced',
    labelEn: 'Truncated VAT (5% / 7.5%)',
    labelBn: 'হ্রাসকৃত ভ্যাট (৫% / ৭.৫%)',
    badgeEn: '5% or 7.5% VAT',
    badgeBn: '৫% বা ৭.৫% ভ্যাট',
    taxCategory: 'PROCUREMENT_7_5',
    supportsReducedToggle: true,
    withholdingBuyerPreview: false,
    defaultAitNature: 'NONE',
    statutoryRefEn: 'VAT Act 2012 Third Schedule · Truncated Base',
    statutoryRefBn: 'ভ্যাট আইন ২০১২ তৃতীয় তফসিল · সংকুচিত হার',
    guidedEn:
      'Use 5% for qualifying commercial traders or 7.5% for procurement/contracted supplies under NBR’s reduced rate schedule.',
    guidedBn:
      'এনবিআরের হ্রাসকৃত হারের তফসিল অনুযায়ী ট্রেডিংয়ে ৫% অথবা প্রকিউরমেন্ট/চুক্তিভিত্তিক সরবরাহে ৭.৫% নির্বাচন করুন।',
    accountantEn:
      'Reduced VAT supplies (5% Trading / 7.5% Procurement) still issue Mushak 6.3, but remember that s.46 restricts claiming input VAT credit against truncated output supplies.',
    accountantBn:
      'হ্রাসকৃত হারে (৫% ট্রেডিং / ৭.৫% প্রকিউরমেন্ট) মূসক ৬.৩ ইস্যু হলেও ধারা ৪৬ অনুযায়ী এই সরবরাহের বিপরীতে ইনপুট ভ্যাট রেয়াত সীমিত।',
    cfoEn:
      'Check margin impact: output VAT is lower for your customer, yet upstream 15% input VAT cannot be credited against truncated sales.',
    cfoBn:
      'মার্জিন প্রভাব যাচাই করুন: ক্রেতার ভ্যাট কমলেও হ্রাসকৃত হারের বিক্রয়ের বিপরীতে ১৫% ইনপুট ভ্যাট সমন্বয় করা যায় না।',
  },
  {
    id: 'exempt_domestic',
    labelEn: 'VAT-Exempt Domestic',
    labelBn: 'ভ্যাট-অব্যাহতিপ্রাপ্ত দেশীয়',
    badgeEn: '0% Exempt',
    badgeBn: '০% অব্যাহতি',
    taxCategory: 'EXEMPT',
    withholdingBuyerPreview: false,
    defaultAitNature: 'NONE',
    statutoryRefEn: 'VAT Act 2012 First Schedule · Exempt',
    statutoryRefBn: 'ভ্যাট আইন ২০১২ প্রথম তফসিল · অব্যাহতিপ্রাপ্ত',
    guidedEn:
      'Applies only to goods or services specifically exempted under the VAT First Schedule (such as certain basic food, health, or education items).',
    guidedBn:
      'ভ্যাট আইনের প্রথম তফসিলে সুনির্দিষ্টভাবে অব্যাহতিপ্রাপ্ত পণ্য বা সেবার (যেমন নির্দিষ্ট খাদ্য, স্বাস্থ্য বা শিক্ষা সেবা) জন্য প্রযোজ্য।',
    accountantEn:
      'Exempt supplies under the First Schedule charge 0% output VAT and cannot claim input VAT credits under s.46 for directly attributable purchases.',
    accountantBn:
      'প্রথম তফসিলভুক্ত অব্যাহতিপ্রাপ্ত সরবরাহে আউটপুট ভ্যাট ০% এবং সরাসরি সংশ্লিষ্ট ক্রয়ে ধারা ৪৬-এর ইনপুট রেয়াত প্রযোজ্য নয়।',
    cfoEn:
      'Track exempt revenue ratio closely because mixed taxable and exempt sales trigger proportional input VAT reversal in Mushak 9.1.',
    cfoBn:
      'করযোগ্য ও অব্যাহতিপ্রাপ্ত উভয় বিক্রয় থাকলে মূসক ৯.১-এ আনুপাতিক ইনপুট ভ্যাট সমন্বয়ের কারণে অনুপাতটি নজরে রাখুন।',
  },
  {
    id: 'corporate_withholding',
    labelEn: 'Corporate / Govt Client',
    labelBn: 'কর্পোরেট / সরকারি ক্রেতা',
    badgeEn: 'VDS 6.6 + AIT Preview',
    badgeBn: 'ভিডিএস ৬.৬ ও এআইটি প্রিভিউ',
    taxCategory: 'STANDARD_15',
    withholdingBuyerPreview: true,
    defaultAitNature: 'SERVICES_S90',
    statutoryRefEn: 'VDS Mushak 6.6 · ITA 2023 s.89 / s.90 · s.163',
    statutoryRefBn: 'ভিডিএস মূসক ৬.৬ · আয়কর আইন ধারা ৮৯/৯০ · ধারা ১৬৩',
    guidedEn:
      'Corporate, bank, NGO, and government buyers usually deduct VAT and income tax before paying your bank account, then send you Mushak 6.6 and a tax challan.',
    guidedBn:
      'কর্পোরেট, ব্যাংক, এনজিও বা সরকারি ক্রেতা বিল পরিশোধের সময় ভ্যাট ও এআইটি কেটে বাকি টাকা ব্যাংকে দেন এবং পরে মূসক ৬.৬ ও এ-চালান পাঠান।',
    accountantEn:
      'Withholding buyers settle net of VDS (Mushak 6.6) and AIT (ITA 2023 s.89 goods 3% / s.90 services 10%). Record the deductions at collection so AR clears cleanly and AIT feeds tax credit.',
    accountantBn:
      'উৎসে কর্তনকারী ক্রেতা ভিডিএস (মূসক ৬.৬) ও এআইটি (পণ্য ৩% ধারা ৮৯ / সেবা ১০% ধারা ৯০) বাদ দিয়ে নিট অর্থ দেন; রিসিটের সময় এগুলো আলাদাভাবে লিপিবদ্ধ করুন।',
    cfoEn:
      'Withholding reduces immediate cash collected and increases advance income tax; under ITA 2023 s.163, TDS/AIT withheld at collection often establishes your minimum tax floor.',
    cfoBn:
      'উৎসে কর্তনের ফলে তাৎক্ষণিক নগদ আদায় কমে ও অগ্রিম আয়কর বাড়ে; ধারা ১৬৩ অনুযায়ী এই কর্তনকৃত এআইটি অনেক ক্ষেত্রে ন্যূনতম কর নির্ধারণ করে।',
  },
];

export function getPurchaseScenarioNote(
  scenario: PurchaseTaxScenario,
  mode: ExperienceMode,
  locale: Locale,
): string {
  if (mode === 'accountant') {
    return localized(locale, scenario.accountantEn, scenario.accountantBn);
  }
  if (mode === 'cfo') {
    return localized(locale, scenario.cfoEn, scenario.cfoBn);
  }
  return localized(locale, scenario.guidedEn, scenario.guidedBn);
}

export function getSalesScenarioNote(
  scenario: SalesTaxScenario,
  mode: ExperienceMode,
  locale: Locale,
): string {
  if (mode === 'accountant') {
    return localized(locale, scenario.accountantEn, scenario.accountantBn);
  }
  if (mode === 'cfo') {
    return localized(locale, scenario.cfoEn, scenario.cfoBn);
  }
  return localized(locale, scenario.guidedEn, scenario.guidedBn);
}

export interface PurchaseSec46Issue {
  code: 'CASH_OVER_LIMIT' | 'MISSING_BIN' | 'MISSING_MUSHAK_63' | 'MISSING_REVERSE_CHALLAN';
  fixableOneClick: boolean;
  labelEn: string;
  labelBn: string;
  actionEn?: string;
  actionBn?: string;
}

export interface PurchaseSec46Evaluation {
  status: 'NONE' | 'CLAIMABLE' | 'AT_RISK' | 'NON_REBATEABLE';
  claimableVat: number;
  atRiskVat: number;
  nonRebateableVat: number;
  issues: PurchaseSec46Issue[];
}

const SEC46_CASH_LIMIT_BDT = 100_000;
const BIN_13_REGEX = /^\d{13}$/;

export function evaluatePurchaseSec46Status(input: {
  taxCategories: readonly TaxCategory[];
  baseTotal: number;
  vatTotal: number;
  paymentMethod: PurchasePaymentMethod;
  supplierBin?: string | null;
  mushak63Serial?: string | null;
  mushak63Date?: string | null;
  reverseChargeChallan?: string | null;
}): PurchaseSec46Evaluation {
  if (input.vatTotal <= 0) {
    return {
      status: 'NONE',
      claimableVat: 0,
      atRiskVat: 0,
      nonRebateableVat: 0,
      issues: [],
    };
  }

  const hasStandard15 = input.taxCategories.includes('STANDARD_15');
  const hasReverseCharge = input.taxCategories.includes('REVERSE_CHARGE');
  if (!hasStandard15 && !hasReverseCharge) {
    return {
      status: 'NON_REBATEABLE',
      claimableVat: 0,
      atRiskVat: 0,
      nonRebateableVat: input.vatTotal,
      issues: [],
    };
  }

  const issues: PurchaseSec46Issue[] = [];
  const normalizedBin = (input.supplierBin ?? '').replace(/\D/g, '');

  if (hasStandard15) {
    if (input.baseTotal > SEC46_CASH_LIMIT_BDT && input.paymentMethod === 'CASH') {
      issues.push({
        code: 'CASH_OVER_LIMIT',
        fixableOneClick: true,
        labelEn: 'Cash payment over BDT 1,00,000 forfeits your Section 46 input VAT rebate.',
        labelBn: '১,০০,০০০ টাকার বেশি নগদ পরিশোধে ধারা ৪৬ ইনপুট ভ্যাট রেয়াত বাতিল হয়।',
        actionEn: 'Switch to Banking Channel',
        actionBn: 'ব্যাংক চ্যানেলে পরিবর্তন করুন',
      });
    }
    if (!BIN_13_REGEX.test(normalizedBin)) {
      issues.push({
        code: 'MISSING_BIN',
        fixableOneClick: false,
        labelEn: 'Supplier needs a valid 13-digit BIN to claim Mushak 9.1 input VAT.',
        labelBn: 'মূসক ৯.১ ইনপুট ভ্যাট রেয়াতের জন্য সরবরাহকারীর বৈধ ১৩-অঙ্কের বিআইএন প্রয়োজন।',
      });
    }
    if (!(input.mushak63Serial ?? '').trim() || !(input.mushak63Date ?? '').trim()) {
      issues.push({
        code: 'MISSING_MUSHAK_63',
        fixableOneClick: false,
        labelEn: 'Add the supplier Mushak 6.3 serial and date before filing.',
        labelBn: 'দাখিলের আগে সরবরাহকারীর মূসক ৬.৩ সিরিয়াল ও তারিখ যুক্ত করুন।',
      });
    }
  }

  if (hasReverseCharge && !(input.reverseChargeChallan ?? '').trim()) {
    issues.push({
      code: 'MISSING_REVERSE_CHALLAN',
      fixableOneClick: false,
      labelEn: 'Imported service VAT credit requires the treasury challan reference.',
      labelBn: 'আমদানিকৃত সেবার ভ্যাট রেয়াতের জন্য ট্রেজারি চালান নম্বর প্রয়োজন।',
    });
  }

  if (issues.length > 0) {
    return {
      status: 'AT_RISK',
      claimableVat: 0,
      atRiskVat: input.vatTotal,
      nonRebateableVat: 0,
      issues,
    };
  }

  return {
    status: 'CLAIMABLE',
    claimableVat: input.vatTotal,
    atRiskVat: 0,
    nonRebateableVat: 0,
    issues: [],
  };
}

export interface SalesCollectionPreview {
  taxableBase: number;
  vatAmount: number;
  grossInvoice: number;
  vdsDeducted: number;
  aitRatePercent: number;
  aitDeducted: number;
  expectedNetCash: number;
  mushak66Expected: boolean;
}

export function estimateSalesCollectionPreview(input: {
  taxableBase: number;
  vatAmount: number;
  withholdingApplies: boolean;
  aitNature: SalesAitPreviewNature;
  taxCategory?: TaxCategory;
}): SalesCollectionPreview {
  const grossInvoice = Math.max(0, input.taxableBase + input.vatAmount);
  const vdsDeducted =
    input.withholdingApplies && input.vatAmount > 0 && input.taxCategory !== 'EXPORT_ZERO'
      ? input.vatAmount
      : 0;
  const aitRatePercent =
    !input.withholdingApplies || input.aitNature === 'NONE'
      ? 0
      : input.aitNature === 'GOODS_S89'
        ? 3
        : 10;
  const aitDeducted =
    input.taxableBase > 0 && aitRatePercent > 0
      ? Math.round(input.taxableBase * aitRatePercent) / 100
      : 0;
  const expectedNetCash = Math.max(0, grossInvoice - vdsDeducted - aitDeducted);

  return {
    taxableBase: input.taxableBase,
    vatAmount: input.vatAmount,
    grossInvoice,
    vdsDeducted,
    aitRatePercent,
    aitDeducted,
    expectedNetCash,
    mushak66Expected: vdsDeducted > 0,
  };
}

export function ageingBucketLabel(bucket: string, locale: Locale): string {
  switch (bucket) {
    case 'CURRENT':
      return localized(locale, 'Current (Not due)', 'চলতি (বকেয়া নয়)');
    case '1_30':
    case 'DAYS_1_30':
      return localized(locale, '1–30 days', '১–৩০ দিন');
    case '31_60':
    case 'DAYS_31_60':
      return localized(locale, '31–60 days', '৩১–৬০ দিন');
    case '61_90':
    case 'DAYS_61_90':
      return localized(locale, '61–90 days', '৬১–৯০ দিন');
    case '91_180':
      return localized(locale, '91–180 days', '৯১–১৮০ দিন');
    case 'OVER_180':
      return localized(locale, '180+ days', '১৮০+ দিন');
    case 'DAYS_90_PLUS':
    case 'OVER_90':
      return localized(locale, '90+ days', '৯০+ দিন');
    default:
      return bucket.replaceAll('_', ' ');
  }
}
