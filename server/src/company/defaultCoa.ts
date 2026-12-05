import type { PoolClient } from 'pg';
import type { AccountTaxClassification } from './constants.ts';
import { resolveNoteRef } from '../reports/statements.ts';

export type CoaPresetKey =
  | 'STANDARD_BD'
  | 'TRADING_DISTRIBUTION'
  | 'SERVICES_IT'
  | 'MANUFACTURING_RMG'
  | 'ECOMMERCE_FCOMMERCE'
  | 'PRACTICE_FIRM';

export interface DefaultCoaAccount {
  code: string;
  nameEn: string;
  nameBn: string;
  accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
  subCategory: string;
  ifrsCategory: string;
  controlSubledger: string;
  parentCode?: string;
  statementNoteRef?: string | null;
  taxClassification?: AccountTaxClassification;
  taxMapping: Record<string, string>;
}

export interface CoaPresetMetadata {
  key: CoaPresetKey;
  titleEn: string;
  titleBn: string;
  descriptionEn: string;
  descriptionBn: string;
  accountCount: number;
}

const CORE_BD_ACCOUNTS: readonly DefaultCoaAccount[] = [
  // Header group parents
  {
    code: '1000',
    nameEn: 'Current Assets',
    nameBn: 'চলতি সম্পদ',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'NONE',
    taxMapping: {},
  },
  {
    code: '1110',
    nameEn: 'Cash in Hand (BDT Petty & Register)',
    nameBn: 'হাতে নগদ',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'BANK_MFS',
    parentCode: '1000',
    taxMapping: {},
  },
  {
    code: '1111',
    nameEn: 'Bank Current Account (Primary)',
    nameBn: 'ব্যাংক চলতি হিসাব (প্রধান)',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'BANK_MFS',
    parentCode: '1000',
    taxMapping: {},
  },
  {
    code: '1112',
    nameEn: 'bKash Merchant MFS Account',
    nameBn: 'বিকাশ মার্চেন্ট এমএফএস হিসাব',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'BANK_MFS',
    parentCode: '1000',
    taxMapping: {},
  },
  {
    code: '1113',
    nameEn: 'Nagad Merchant MFS Account',
    nameBn: 'নগদ মার্চেন্ট এমএফএস হিসাব',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'BANK_MFS',
    parentCode: '1000',
    taxMapping: {},
  },
  {
    code: '1120',
    nameEn: 'Trade Accounts Receivable',
    nameBn: 'বাণিজ্যিক প্রাপ্য হিসাব',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'AR',
    parentCode: '1000',
    taxMapping: {},
  },
  {
    code: '1125',
    nameEn: 'VDS Deducted by Customers Receivable',
    nameBn: 'গ্রাহক কর্তৃক কর্তিত ভিডিএস প্রাপ্য',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'NONE',
    parentCode: '1000',
    taxMapping: {},
  },
  {
    code: '1130',
    nameEn: 'Merchandise & Stock Inventory',
    nameBn: 'পণ্য ও মজুত ইনভেন্টরি',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'INVENTORY',
    parentCode: '1000',
    taxMapping: { vat: 'STANDARD_15' },
  },
  {
    code: '1140',
    nameEn: 'Input VAT Current Account (Mushak 9.1)',
    nameBn: 'ইনপুট ভ্যাট চলতি হিসাব (মূসক ৯.১)',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'VAT_CURRENT_ACCOUNT',
    parentCode: '1000',
    taxMapping: {},
  },
  {
    code: '1150',
    nameEn: 'Advance Income Tax (AIT) Receivable',
    nameBn: 'অগ্রিম আয়কর (এআইটি) প্রাপ্য',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'NONE',
    parentCode: '1000',
    taxMapping: {},
  },
  {
    code: '1160',
    nameEn: 'Prepayments, Advances & Security Deposits',
    nameBn: 'অগ্রিম পরিশোধ ও জামানত',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'NONE',
    parentCode: '1000',
    taxMapping: {},
  },
  {
    code: '1200',
    nameEn: 'Property, Plant & Equipment',
    nameBn: 'স্থায়ী সম্পত্তি, যন্ত্রপাতি ও সরঞ্জাম',
    accountType: 'ASSET',
    subCategory: 'NON_CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'NONE',
    taxMapping: {},
  },
  {
    code: '1210',
    nameEn: 'Computer Hardware & IT Equipment',
    nameBn: 'কম্পিউটার ও আইটি সরঞ্জাম',
    accountType: 'ASSET',
    subCategory: 'NON_CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'FIXED_ASSETS',
    parentCode: '1200',
    taxMapping: { vat: 'STANDARD_15' },
  },
  {
    code: '1220',
    nameEn: 'Furniture, Fixtures & Office Fitout',
    nameBn: 'আসবাবপত্র ও অফিস ফিক্সচার',
    accountType: 'ASSET',
    subCategory: 'NON_CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'FIXED_ASSETS',
    parentCode: '1200',
    taxMapping: { vat: 'STANDARD_15' },
  },
  {
    code: '1230',
    nameEn: 'Motor Vehicles & Delivery Fleet',
    nameBn: 'মোটরযান ও পরিবহন যান',
    accountType: 'ASSET',
    subCategory: 'NON_CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'FIXED_ASSETS',
    parentCode: '1200',
    taxMapping: { vat: 'STANDARD_15' },
  },
  {
    code: '1290',
    nameEn: 'Accumulated Depreciation',
    nameBn: 'পুঞ্জীভূত অবচয়',
    accountType: 'ASSET',
    subCategory: 'NON_CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'FIXED_ASSETS',
    parentCode: '1200',
    taxMapping: {},
  },

  // Liabilities
  {
    code: '2000',
    nameEn: 'Current Liabilities',
    nameBn: 'চলতি দায়',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'NONE',
    taxMapping: {},
  },
  {
    code: '2110',
    nameEn: 'Trade Accounts Payable',
    nameBn: 'বাণিজ্যিক প্রদেয় হিসাব',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'AP',
    parentCode: '2000',
    taxMapping: {},
  },
  {
    code: '2120',
    nameEn: 'Output VAT Payable (Mushak 9.1)',
    nameBn: 'আউটপুট ভ্যাট প্রদেয় (মূসক ৯.১)',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'NONE',
    parentCode: '2000',
    taxMapping: {},
  },
  {
    code: '2130',
    nameEn: 'VDS Withheld Payable (Mushak 6.6)',
    nameBn: 'উৎসে ভ্যাট প্রদেয় (মূসক ৬.৬)',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'VDS_PAYABLE',
    parentCode: '2000',
    taxMapping: {},
  },
  {
    code: '2140',
    nameEn: 'TDS Withheld Payable (ITA 2023)',
    nameBn: 'উৎসে আয়কর প্রদেয়',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'TDS_PAYABLE',
    parentCode: '2000',
    taxMapping: {},
  },
  {
    code: '2141',
    nameEn: 'Salary TDS Withheld Payable',
    nameBn: 'বেতন উৎসে আয়কর প্রদেয়',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'TDS_PAYABLE',
    parentCode: '2000',
    taxMapping: {},
  },
  {
    code: '2142',
    nameEn: 'Employee & Employer Provident Fund Payable',
    nameBn: 'কর্মচারী ও নিয়োগকর্তার প্রভিডেন্ট ফান্ড প্রদেয়',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'NONE',
    parentCode: '2000',
    taxMapping: {},
  },
  {
    code: '2150',
    nameEn: 'Reverse-Charge VAT Payable',
    nameBn: 'রিভার্স-চার্জ ভ্যাট প্রদেয়',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'NONE',
    parentCode: '2000',
    taxMapping: {},
  },
  {
    code: '2152',
    nameEn: 'Customer Advances & Unearned Deposits',
    nameBn: 'গ্রাহক অগ্রিম ও অনার্জিত আমানত',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'NONE',
    parentCode: '2000',
    taxMapping: {},
  },
  {
    code: '2160',
    nameEn: 'Accrued Expenses & Utility Provisions',
    nameBn: 'বকেয়া ব্যয় ও প্রভিশন',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'NONE',
    parentCode: '2000',
    taxMapping: {},
  },
  {
    code: '2170',
    nameEn: 'Net Salaries & Wages Payable',
    nameBn: 'নিট বেতন ও মজুরি প্রদেয়',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'NONE',
    parentCode: '2000',
    taxMapping: {},
  },
  {
    code: '2175',
    nameEn: 'WPPF & Gratuity Provision Payable',
    nameBn: 'ডব্লিউপিপিএফ ও গ্র্যাচুইটি প্রভিশন প্রদেয়',
    accountType: 'LIABILITY',
    subCategory: 'CURRENT_LIABILITY',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'NONE',
    parentCode: '2000',
    taxMapping: {},
  },

  // Equity
  {
    code: '3000',
    nameEn: 'Equity & Reserves',
    nameBn: 'মালিকানা স্বত্ব ও সঞ্চিতি',
    accountType: 'EQUITY',
    subCategory: 'EQUITY_CAPITAL',
    ifrsCategory: 'FINANCING',
    controlSubledger: 'NONE',
    taxMapping: {},
  },
  {
    code: '3100',
    nameEn: 'Paid-Up Share Capital',
    nameBn: 'পরিশোধিত মূলধন',
    accountType: 'EQUITY',
    subCategory: 'EQUITY_CAPITAL',
    ifrsCategory: 'FINANCING',
    controlSubledger: 'NONE',
    parentCode: '3000',
    taxMapping: {},
  },
  {
    code: '3200',
    nameEn: 'Retained Earnings',
    nameBn: 'সংরক্ষিত আয়',
    accountType: 'EQUITY',
    subCategory: 'EQUITY_RESERVES',
    ifrsCategory: 'FINANCING',
    controlSubledger: 'NONE',
    parentCode: '3000',
    taxMapping: {},
  },
  {
    code: '3900',
    nameEn: 'Opening Balance Equity / Suspense Offset',
    nameBn: 'প্রারম্ভিক জের সমন্বয় হিসাব',
    accountType: 'EQUITY',
    subCategory: 'EQUITY_RESERVES',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'SUSPENSE',
    parentCode: '3000',
    taxMapping: {},
  },

  // Revenue
  {
    code: '4000',
    nameEn: 'Operating Revenue',
    nameBn: 'পরিচালন রাজস্ব',
    accountType: 'REVENUE',
    subCategory: 'OPERATING_REVENUE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    taxMapping: {},
  },
  {
    code: '4100',
    nameEn: 'Standard Taxable Sales & Services Revenue',
    nameBn: 'আদর্শ করযোগ্য বিক্রয় ও সেবা আয়',
    accountType: 'REVENUE',
    subCategory: 'OPERATING_REVENUE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '4000',
    taxMapping: { vat: 'STANDARD_15' },
  },
  {
    code: '4110',
    nameEn: 'Commercial Trading Sales (5% VAT Tier)',
    nameBn: 'বাণিজ্যিক বিক্রয় আয় (৫% ভ্যাট)',
    accountType: 'REVENUE',
    subCategory: 'OPERATING_REVENUE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '4000',
    taxMapping: { vat: 'TRADING_5' },
  },
  {
    code: '4120',
    nameEn: 'Export & Zero-Rated Supply Revenue',
    nameBn: 'রপ্তানি ও শূন্য-হার সরবরাহ আয়',
    accountType: 'REVENUE',
    subCategory: 'OPERATING_REVENUE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '4000',
    taxMapping: { vat: 'EXPORT_ZERO' },
  },
  {
    code: '4130',
    nameEn: 'Exempt Supply & Misc Service Income',
    nameBn: 'ভ্যাট-মুক্ত বিক্রয় ও অন্যান্য আয়',
    accountType: 'REVENUE',
    subCategory: 'OPERATING_REVENUE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '4000',
    taxMapping: { vat: 'EXEMPT' },
  },

  // Expenses
  {
    code: '5000',
    nameEn: 'Direct Costs & Operating Expenses',
    nameBn: 'প্রত্যক্ষ ব্যয় ও পরিচালন খরচ',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    taxMapping: {},
  },
  {
    code: '5100',
    nameEn: 'Cost of Goods Sold (COGS)',
    nameBn: 'বিক্রিত পণ্যের ব্যয় (সিওজিএস)',
    accountType: 'EXPENSE',
    subCategory: 'COST_OF_SALES',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '5000',
    taxMapping: { vat: 'STANDARD_15', tds: 'SUPPLY_OF_GOODS' },
  },
  {
    code: '5120',
    nameEn: 'Direct Freight, Customs Duty & Landing Cost',
    nameBn: 'প্রত্যক্ষ পরিবহন ও শুল্ক ব্যয়',
    accountType: 'EXPENSE',
    subCategory: 'COST_OF_SALES',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '5000',
    taxMapping: { vat: 'PROCUREMENT_7_5', tds: 'TRANSPORT_OR_LOGISTICS' },
  },
  {
    code: '5135',
    nameEn: 'Manufacturing Labor & Overhead Absorbed',
    nameBn: 'উৎপাদন শ্রম ও ওভারহেড শোষিত',
    accountType: 'EXPENSE',
    subCategory: 'COST_OF_SALES',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '5000',
    taxMapping: { vat: 'OUT_OF_SCOPE', tds: 'NONE' },
  },
  {
    code: '5200',
    nameEn: 'General & Administrative Expenses',
    nameBn: 'সাধারণ ও প্রশাসনিক ব্যয়',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '5000',
    taxMapping: { vat: 'STANDARD_15' },
  },
  {
    code: '5205',
    nameEn: 'Salaries, Wages & Staff Benefits',
    nameBn: 'বেতন, মজুরি ও কর্মচারী ভাতা',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '5000',
    taxMapping: { vat: 'OUT_OF_SCOPE', tds: 'NONE' },
  },
  {
    code: '5210',
    nameEn: 'Office Supplies, Printing & Stationery',
    nameBn: 'অফিস সামগ্রী, মুদ্রণ ও স্টেশনারি',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '5000',
    taxMapping: { vat: 'PROCUREMENT_7_5', tds: 'SUPPLY_OF_GOODS' },
  },
  {
    code: '5215',
    nameEn: 'Abnormal Wastage & Inventory Variance Expense',
    nameBn: 'অস্বাভাবিক অপচয় ও মজুদ পার্থক্য ব্যয়',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '5000',
    taxMapping: { vat: 'OUT_OF_SCOPE', tds: 'NONE' },
  },
  {
    code: '5240',
    nameEn: 'Electricity, Water, Gas & Internet Utilities',
    nameBn: 'বিদ্যুৎ, পানি, গ্যাস ও ইন্টারনেট বিল',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '5000',
    taxMapping: { vat: 'STANDARD_15', tds: 'NONE' },
  },
  {
    code: '5250',
    nameEn: 'Courier, Delivery & Logistics',
    nameBn: 'কুরিয়ার, ডেলিভারি ও পরিবহন ব্যয়',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '5000',
    taxMapping: { vat: 'PROCUREMENT_7_5', tds: 'TRANSPORT_OR_LOGISTICS' },
  },
  {
    code: '5260',
    nameEn: 'Repairs, Maintenance & Contractor Services',
    nameBn: 'মেরামত, রক্ষণাবেক্ষণ ও ঠিকাদারি ব্যয়',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '5000',
    taxMapping: { vat: 'PROCUREMENT_7_5', tds: 'CONTRACTOR_OR_SUBCONTRACTOR' },
  },
  {
    code: '5300',
    nameEn: 'Commercial Office & Warehouse Rent',
    nameBn: 'অফিস ও গুদাম ভাড়া ব্যয়',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '5000',
    taxMapping: { vat: 'STANDARD_15', tds: 'COMMERCIAL_RENT' },
  },
  {
    code: '5310',
    nameEn: 'Audit, Legal & Professional Advisory Fees',
    nameBn: 'নিরীক্ষা, আইন ও পেশাগত পরামর্শ ফি',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '5000',
    taxMapping: { vat: 'STANDARD_15', tds: 'PROFESSIONAL_OR_TECHNICAL_SERVICES' },
  },
  {
    code: '5320',
    nameEn: 'Cloud Hosting, SaaS & IT Subscriptions',
    nameBn: 'ক্লাউড হোস্টিং, সফটওয়্যার ও আইটি সাবস্ক্রিপশন',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '5000',
    taxMapping: { vat: 'REVERSE_CHARGE', tds: 'PROFESSIONAL_OR_TECHNICAL_SERVICES' },
  },
  {
    code: '5330',
    nameEn: 'Marketing, Advertising & Digital Promotion',
    nameBn: 'বিপণন, বিজ্ঞাপন ও ডিজিটাল প্রচারণা',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '5000',
    taxMapping: { vat: 'STANDARD_15', tds: 'ADVERTISING_OR_MEDIA' },
  },
  {
    code: '5410',
    nameEn: 'Depreciation & Amortization Expense',
    nameBn: 'অবচয় ও অ্যামর্টাইজেশন ব্যয়',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentCode: '5000',
    taxMapping: { vat: 'OUT_OF_SCOPE', tds: 'NONE' },
  },
  {
    code: '5510',
    nameEn: 'Bank Charges, MFS Fees & Finance Cost',
    nameBn: 'ব্যাংক চার্জ, এমএফএস ফি ও আর্থিক ব্যয়',
    accountType: 'EXPENSE',
    subCategory: 'FINANCE_COST',
    ifrsCategory: 'FINANCING',
    controlSubledger: 'NONE',
    parentCode: '5000',
    taxMapping: { vat: 'STANDARD_15', tds: 'NONE' },
  },
  {
    code: '5610',
    nameEn: 'Current & Deferred Corporate Income Tax',
    nameBn: 'চলতি ও বিলম্বিত কর্পোরেট আয়কর',
    accountType: 'EXPENSE',
    subCategory: 'TAX_EXPENSE',
    ifrsCategory: 'INCOME_TAX',
    taxClassification: 'CURRENT_TAX',
    controlSubledger: 'NONE',
    parentCode: '5000',
    taxMapping: { vat: 'OUT_OF_SCOPE', tds: 'NONE' },
  },
];

const INDUSTRY_EXTRAS: Record<Exclude<CoaPresetKey, 'STANDARD_BD'>, readonly DefaultCoaAccount[]> = {
  TRADING_DISTRIBUTION: [
    {
      code: '1135',
      nameEn: 'Goods in Transit (Imports & LC)',
      nameBn: 'ট্রানজিট পণ্য (আমদানি ও এলসি)',
      accountType: 'ASSET',
      subCategory: 'CURRENT_ASSET',
      ifrsCategory: 'NA_BALANCE_SHEET',
      controlSubledger: 'NONE',
      parentCode: '1000',
      taxMapping: { vat: 'STANDARD_15' },
    },
    {
      code: '5340',
      nameEn: 'Showroom Sales Commission & Rebates',
      nameBn: 'বিক্রয় কমিশন ও ডিলার ছাড়',
      accountType: 'EXPENSE',
      subCategory: 'OPERATING_EXPENSE',
      ifrsCategory: 'OPERATING',
      controlSubledger: 'NONE',
      parentCode: '5000',
      taxMapping: { vat: 'STANDARD_15', tds: 'SUPPLY_OF_GOODS' },
    },
  ],
  SERVICES_IT: [
    {
      code: '4140',
      nameEn: 'Software & ITES Export Remittance Revenue',
      nameBn: 'সফটওয়্যার ও আইটি রপ্তানি আয়',
      accountType: 'REVENUE',
      subCategory: 'OPERATING_REVENUE',
      ifrsCategory: 'OPERATING',
      controlSubledger: 'NONE',
      parentCode: '4000',
      taxMapping: { vat: 'EXPORT_ZERO' },
    },
    {
      code: '4150',
      nameEn: 'Annual SaaS Maintenance & Retainer Revenue',
      nameBn: 'বার্ষিক সফটওয়্যার রক্ষণাবেক্ষণ আয়',
      accountType: 'REVENUE',
      subCategory: 'OPERATING_REVENUE',
      ifrsCategory: 'OPERATING',
      controlSubledger: 'NONE',
      parentCode: '4000',
      taxMapping: { vat: 'STANDARD_15' },
    },
    {
      code: '5325',
      nameEn: 'API, AI & Developer Infrastructure Fees',
      nameBn: 'এপিআই ও ডেভেলপার অবকাঠামো ব্যয়',
      accountType: 'EXPENSE',
      subCategory: 'OPERATING_EXPENSE',
      ifrsCategory: 'OPERATING',
      controlSubledger: 'NONE',
      parentCode: '5000',
      taxMapping: { vat: 'REVERSE_CHARGE', tds: 'PROFESSIONAL_OR_TECHNICAL_SERVICES' },
    },
  ],
  MANUFACTURING_RMG: [
    {
      code: '1132',
      nameEn: 'Raw Materials & Accessories Inventory',
      nameBn: 'কাঁচামাল ও অ্যাক্সেসরিজ মজুত',
      accountType: 'ASSET',
      subCategory: 'CURRENT_ASSET',
      ifrsCategory: 'NA_BALANCE_SHEET',
      controlSubledger: 'NONE',
      parentCode: '1000',
      taxMapping: { vat: 'STANDARD_15' },
    },
    {
      code: '1134',
      nameEn: 'Work-in-Progress (WIP) Factory Floor',
      nameBn: 'চলমান উৎপাদন মজুত (ডব্লিউআইপি)',
      accountType: 'ASSET',
      subCategory: 'CURRENT_ASSET',
      ifrsCategory: 'NA_BALANCE_SHEET',
      controlSubledger: 'NONE',
      parentCode: '1000',
      taxMapping: {},
    },
    {
      code: '1240',
      nameEn: 'Factory Plant, Boilers & Stitching Machinery',
      nameBn: 'কারখানা যন্ত্রপাতি ও সেলাই মেশিন',
      accountType: 'ASSET',
      subCategory: 'NON_CURRENT_ASSET',
      ifrsCategory: 'NA_BALANCE_SHEET',
      controlSubledger: 'FIXED_ASSETS',
      parentCode: '1200',
      taxMapping: { vat: 'STANDARD_15' },
    },
    {
      code: '5130',
      nameEn: 'Direct Factory Overhead & Dyeing/Subcontract',
      nameBn: 'কারখানা ওভারহেড ও সাবকন্ট্রাক্ট ব্যয়',
      accountType: 'EXPENSE',
      subCategory: 'COST_OF_SALES',
      ifrsCategory: 'OPERATING',
      controlSubledger: 'NONE',
      parentCode: '5000',
      taxMapping: { vat: 'PROCUREMENT_7_5', tds: 'CONTRACTOR_OR_SUBCONTRACTOR' },
    },
  ],
  ECOMMERCE_FCOMMERCE: [
    {
      code: '1122',
      nameEn: 'Courier COD & Gateway Settlement Receivable',
      nameBn: 'কুরিয়ার সিওডি ও পেমেন্ট গেটওয়ে প্রাপ্য',
      accountType: 'ASSET',
      subCategory: 'CURRENT_ASSET',
      ifrsCategory: 'NA_BALANCE_SHEET',
      controlSubledger: 'NONE',
      parentCode: '1000',
      taxMapping: {},
    },
    {
      code: '5255',
      nameEn: 'COD Return Logistics & Packaging Materials',
      nameBn: 'প্যাকেজিং ও রিটার্ন ডেলিভারি ব্যয়',
      accountType: 'EXPENSE',
      subCategory: 'OPERATING_EXPENSE',
      ifrsCategory: 'OPERATING',
      controlSubledger: 'NONE',
      parentCode: '5000',
      taxMapping: { vat: 'PROCUREMENT_7_5', tds: 'TRANSPORT_OR_LOGISTICS' },
    },
  ],
  PRACTICE_FIRM: [
    {
      code: '4160',
      nameEn: 'Audit, Tax Filing & Advisory Retainer Fees',
      nameBn: 'নিরীক্ষা, কর ও পরামর্শ সেবা ফি',
      accountType: 'REVENUE',
      subCategory: 'OPERATING_REVENUE',
      ifrsCategory: 'OPERATING',
      controlSubledger: 'NONE',
      parentCode: '4000',
      taxMapping: { vat: 'STANDARD_15' },
    },
    {
      code: '5315',
      nameEn: 'Sub-Consultancy & Regulatory Filing Fees',
      nameBn: 'সাব-কনসালটেন্সি ও নিয়ন্ত্রক ফাইলিং ব্যয়',
      accountType: 'EXPENSE',
      subCategory: 'OPERATING_EXPENSE',
      ifrsCategory: 'OPERATING',
      controlSubledger: 'NONE',
      parentCode: '5000',
      taxMapping: { vat: 'STANDARD_15', tds: 'PROFESSIONAL_OR_TECHNICAL_SERVICES' },
    },
  ],
};

export function resolvePresetKey(raw?: string | null, fallbackIndustry?: string | null): CoaPresetKey {
  const pick = (candidate?: string | null): CoaPresetKey | null => {
    switch (candidate?.trim().toUpperCase()) {
      case 'TRADING_DISTRIBUTION':
        return 'TRADING_DISTRIBUTION';
      case 'SERVICES_IT':
        return 'SERVICES_IT';
      case 'MANUFACTURING_RMG':
        return 'MANUFACTURING_RMG';
      case 'ECOMMERCE_FCOMMERCE':
        return 'ECOMMERCE_FCOMMERCE';
      case 'PRACTICE_FIRM':
        return 'PRACTICE_FIRM';
      case 'STANDARD_BD':
        return 'STANDARD_BD';
      default:
        return null;
    }
  };
  return pick(raw) ?? pick(fallbackIndustry) ?? 'STANDARD_BD';
}

export function getDefaultCoaPack(preset: CoaPresetKey = 'STANDARD_BD'): DefaultCoaAccount[] {
  const base = [...CORE_BD_ACCOUNTS];
  if (preset !== 'STANDARD_BD') {
    base.push(...(INDUSTRY_EXTRAS[preset] ?? []));
  }
  return base.sort((a, b) => a.code.localeCompare(b.code));
}

export const COA_PRESET_CATALOG: readonly CoaPresetMetadata[] = [
  {
    key: 'STANDARD_BD',
    titleEn: 'Bangladesh Standard IFRS + Mushak Core',
    titleBn: 'বাংলাদেশ স্ট্যান্ডার্ড আইএফআরএস + মূসক কোর',
    descriptionEn:
      'Complete balance sheet, control subledgers, NBR VAT/VDS/TDS & P&L structure ready for immediate posting.',
    descriptionBn: 'তাৎক্ষণিক পোস্টিংয়ের উপযোগী ব্যালেন্স শিট, কন্ট্রোল সাবলেজার ও এনবিআর ভ্যাট/ভিডিএস/টিডিএস কাঠামো।',
    accountCount: getDefaultCoaPack('STANDARD_BD').length,
  },
  {
    key: 'TRADING_DISTRIBUTION',
    titleEn: 'Trading, Wholesale & Distribution',
    titleBn: 'ট্রেডিং, পাইকারি ও বিতরণ',
    descriptionEn: 'Adds LC/Goods-in-Transit, showroom rebates, and 5% commercial trading VAT accounts.',
    descriptionBn: 'এলসি/ট্রানজিট পণ্য, শোরুম কমিশন ও ৫% বাণিজ্যিক ভ্যাট হিসাবসহ।',
    accountCount: getDefaultCoaPack('TRADING_DISTRIBUTION').length,
  },
  {
    key: 'SERVICES_IT',
    titleEn: 'Software, ITES & Digital Services',
    titleBn: 'সফটওয়্যার, আইটি ও ডিজিটাল সেবা',
    descriptionEn: 'Includes IT export zero-rated income, SaaS retainers, and reverse-charge cloud expense codes.',
    descriptionBn: 'আইটি রপ্তানি আয়, সাস রিটেইনার এবং রিভার্স-চার্জ ক্লাউড ব্যয় কোডসহ।',
    accountCount: getDefaultCoaPack('SERVICES_IT').length,
  },
  {
    key: 'MANUFACTURING_RMG',
    titleEn: 'Manufacturing & RMG Factory',
    titleBn: 'ম্যানুফ্যাকচারিং ও গার্মেন্টস শিল্প',
    descriptionEn: 'Includes Raw Materials, WIP Inventory, Factory Machinery & Direct Production Overheads.',
    descriptionBn: 'কাঁচামাল, চলমান উৎপাদন, কারখানা যন্ত্রপাতি ও ওভারহেড হিসাবসহ।',
    accountCount: getDefaultCoaPack('MANUFACTURING_RMG').length,
  },
  {
    key: 'ECOMMERCE_FCOMMERCE',
    titleEn: 'E-Commerce & F-Commerce Retail',
    titleBn: 'ই-কমার্স ও এফ-কমার্স খুচরা ব্যবসা',
    descriptionEn: 'Includes bKash/Nagad merchant accounts, Courier COD receivables & packaging costs.',
    descriptionBn: 'বিকাশ/নগদ মার্চেন্ট, কুরিয়ার সিওডি প্রাপ্য ও প্যাকেজিং ব্যয়সহ।',
    accountCount: getDefaultCoaPack('ECOMMERCE_FCOMMERCE').length,
  },
  {
    key: 'PRACTICE_FIRM',
    titleEn: 'CA / Advisory / Practice Firm',
    titleBn: 'চার্টার্ড অ্যাকাউন্টেন্সি ও পরামর্শ ফার্ম',
    descriptionEn: 'Includes retainer & advisory revenue, regulatory filing expenses & s.90 TDS ready accounts.',
    descriptionBn: 'রিটেইনার ও পরামর্শ আয় এবং ধারা ৯০ টিডিএস-প্রস্তুত ব্যয় হিসাবসহ।',
    accountCount: getDefaultCoaPack('PRACTICE_FIRM').length,
  },
];

/**
 * Inserts any missing default COA accounts in topological parent order inside an existing transaction.
 * Existing company accounts are never overwritten or altered.
 */
export async function preloadDefaultAccountsWithinTransaction(
  client: PoolClient,
  input: {
    companyId: string;
    actorUserId: string;
    preset: CoaPresetKey;
  },
): Promise<{ insertedCount: number; skippedCount: number; insertedCodes: string[] }> {
  const existingResult = await client.query<{ id: string; code: string }>(
    `SELECT id, code FROM accounts WHERE company_id = $1`,
    [input.companyId],
  );
  const idByCode = new Map<string, string>(existingResult.rows.map((row) => [row.code, row.id]));
  const pack = getDefaultCoaPack(input.preset);

  // Topological insertion: parents before children (at most 3 passes guarantees any depth in our catalog)
  const pending = [...pack];
  const insertedCodes: string[] = [];
  let skippedCount = 0;

  for (let pass = 0; pass < 4 && pending.length > 0; pass += 1) {
    const remaining: DefaultCoaAccount[] = [];
    for (const acc of pending) {
      if (idByCode.has(acc.code)) {
        skippedCount += 1;
        continue;
      }
      if (acc.parentCode && !idByCode.has(acc.parentCode) && pass < 3) {
        remaining.push(acc);
        continue;
      }
      const parentId = acc.parentCode ? (idByCode.get(acc.parentCode) ?? null) : null;
      const statementNoteRef = acc.statementNoteRef ?? (resolveNoteRef(acc.code) || null);
      const taxClassification: AccountTaxClassification =
        acc.taxClassification ?? (acc.subCategory === 'TAX_EXPENSE' ? 'CURRENT_TAX' : 'NONE');
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO accounts
           (company_id, code, name_en, name_bn, account_type, sub_category, ifrs_category,
            statement_note_ref, tax_classification, parent_id, control_subledger, currency,
            tax_mapping_json, is_active, created_by, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'BDT',$12::jsonb,true,$13,$13)
         ON CONFLICT (company_id, code) DO NOTHING
         RETURNING id`,
        [
          input.companyId,
          acc.code,
          acc.nameEn,
          acc.nameBn,
          acc.accountType,
          acc.subCategory,
          acc.ifrsCategory,
          statementNoteRef,
          taxClassification,
          parentId,
          acc.controlSubledger,
          JSON.stringify(acc.taxMapping ?? {}),
          input.actorUserId,
        ],
      );
      const id = inserted.rows[0]?.id;
      if (id) {
        idByCode.set(acc.code, id);
        insertedCodes.push(acc.code);
      }
    }
    pending.splice(0, pending.length, ...remaining);
  }

  return {
    insertedCount: insertedCodes.length,
    skippedCount,
    insertedCodes,
  };
}
