export type MarketingLocale = 'en-BD' | 'bn-BD';

export interface LocalizedText {
  en: string;
  bn: string;
}

export interface WorkflowCopy {
  id: string;
  title: LocalizedText;
  description: LocalizedText;
  details: LocalizedText[];
}

export interface CapabilityCopy {
  title: LocalizedText;
  description: LocalizedText;
}

export interface EnterprisePillarCopy {
  number: string;
  tag: LocalizedText;
  title: LocalizedText;
  description: LocalizedText;
  highlights: LocalizedText[];
}

export interface StatutoryMatrixRowCopy {
  code: string;
  authority: LocalizedText;
  name: LocalizedText;
  scope: LocalizedText;
  statusLabel: LocalizedText;
}

export interface FaqCopy {
  question: LocalizedText;
  answer: LocalizedText;
}

export const l = (en: string, bn: string): LocalizedText => ({ en, bn });

export function text(value: LocalizedText, locale: MarketingLocale): string {
  return locale === 'bn-BD' ? value.bn : value.en;
}

export const enterprisePillars: EnterprisePillarCopy[] = [
  {
    number: '01',
    tag: l('NBR VAT & SD ACT 2012', 'মূসক ও সম্পূরক শুল্ক আইন ২০১২'),
    title: l(
      'NBR Mushak 4.3–9.1 Statutory Register Suite',
      'এনবিআর মূসক ৪.৩–৯.১ সংবিধিবদ্ধ রেজিস্টার স্যুট',
    ),
    description: l(
      'Derive Mushak 4.3 BOM price declarations, 6.1/6.2/6.2.1 stock ledgers, 6.3 tax challans, 6.5 branch transfers, Two-Stage 6.6 VDS certificates, 6.7/6.8 adjustments, 6.10 (>BDT 2L) disclosures, and the 12-Part Mushak 9.1 working draft directly from posted journals.',
      'পোস্টকৃত জার্নাল থেকে সরাসরি মূসক ৪.৩ মূল্য ঘোষণা, ৬.১/৬.২/৬.২.১ মজুদ খতিয়ান, ৬.৩ কর চালানপত্র, ৬.৫ শাখা স্থানান্তর, দ্বি-স্তরীয় ৬.৬ ভিডিএস সনদ, ৬.৭/৬.৮ সমন্বয়, ৬.১০ (>২ লাখ টাকা) বিবরণী এবং ১২-পর্বের মূসক ৯.১ খসড়া প্রস্তুত করুন।',
    ),
    highlights: [
      l('Mushak 4.3 BOM input-output coefficient & >10% price variance alert', 'মূসক ৪.৩ উপকরণ-উৎপাদ সহগ ও >১০% মূল্য বিচ্যুতি সতর্কতা'),
      l('Two-Stage Mushak 6.6 VDS workflow locked until TR-6 Challan settlement', 'টিআর-৬ চালান নিষ্পত্তি না হওয়া পর্যন্ত দ্বি-স্তরীয় মূসক ৬.৬ ভিডিএস লক'),
      l('12-Part Mushak 9.1 return compiler with Note-level drilldown', 'নোট-ভিত্তিক ড্রিলডাউনসহ ১২-পর্বের মূসক ৯.১ রিটার্ন কম্পাইলার'),
    ],
  },
  {
    number: '02',
    tag: l('INCOME TAX ACT 2023', 'আয়কর আইন ২০২৩'),
    title: l(
      'ITA 2023 s.163 Minimum Tax & s.177 Withholding Engine',
      'আয়কর আইন ২০২৩ ধারা ১৬৩ ন্যূনতম কর ও ধারা ১৭৭ উৎসে কর ইঞ্জিন',
    ),
    description: l(
      'Compare regular corporate tax against Section 163 gross-receipt minimum tax floors and AIT credits, flag Section 55 cash expenses above BDT 50,000, and enforce Section 177 withholding rates with automatic 50% missing-TIN/PSR surcharge calculation.',
      'নিয়মিত কর্পোরেট করের সাথে ধারা ১৬৩ ন্যূনতম কর ও এআইটি ক্রেডিটের তুলনা করুন, ধারা ৫৫ অনুযায়ী ৫০,০০০ টাকার অধিক নগদ ব্যয় চিহ্নিত করুন এবং টিআইএন/পিএসআর না থাকলে স্বয়ংক্রিয় ৫০% অতিরিক্ত উৎসে কর প্রয়োগ করুন।',
    ),
    highlights: [
      l('Section 163 Minimum Tax floor vs. Regular Corporate Tax comparator', 'ধারা ১৬৩ ন্যূনতম কর ফ্লোর বনাম নিয়মিত কর্পোরেট কর তুলনা'),
      l('Section 55 cash & non-crossed cheque disallowance tracker (>BDT 50,000)', 'ধারা ৫৫ নগদ ও ক্রসড চেকবিহীন ব্যয় অগ্রহণযোগ্যতা ট্র্যাকার (>৫০,০০০ টাকা)'),
      l('Section 177 WHT slabs with 50% non-PSR surcharge & TR-6 challan queue', 'ধারা ১৭৭ উৎসে কর হার, ৫০% পিএসআর জরিমানা ও টিআর-৬ চালান কিউ'),
    ],
  },
  {
    number: '03',
    tag: l('IAS 2 & CUSTOM HOUSE BOE', 'আইএএস ২ ও কাস্টম হাউস বিল অব এন্ট্রি'),
    title: l(
      'Perpetual Inventory & Import BoE Landed Cost Capitalization',
      'পারপেচুয়াল ইনভেন্টরি ও আমদানি বিল অব এন্ট্রি ল্যান্ডেড কস্ট মূলধনীকরণ',
    ),
    description: l(
      'Split Custom House Bill of Entry assessments into capitalized landed cost (CD + RD + SD + C&F + Insurance) versus rebatable taxes (Import VAT + Advance Tax on Mushak 9.1 Part-4 & AIT under ITA 2023 s.120), backed by PO-GRN-Bill 3-Way Match.',
      'কাস্টম হাউস বিল অব এন্ট্রি শুল্ককে মূলধনীকৃত ল্যান্ডেড কস্ট (CD + RD + SD + C&F + বীমা) এবং রেয়াতযোগ্য করে (মূসক ৯.১ পর্ব-৪ এ আমদানি মূসক + এটি এবং ধারা ১২০ এআইটি) বিভক্ত করুন, পিও-জিআরএন-বিল ৩-ওয়ে ম্যাচসহ।',
    ),
    highlights: [
      l('BoE duty separator: CD/RD/SD to IAS 2 stock vs. VAT/AT to Mushak 9.1', 'বিওই শুল্ক বিভাজন: আইএএস ২ মজুদে CD/RD/SD বনাম মূসক ৯.১ এ VAT/AT'),
      l('PO -> GRN -> Supplier Bill 3-Way Match quantity & price tolerance guard', 'পিও -> জিআরএন -> সরবরাহকারী বিল ৩-ওয়ে ম্যাচ পরিমাণ ও মূল্য সহনশীলতা গার্ড'),
      l('Multi-godown weighted-average valuation & Mushak 6.5 branch transfer', 'বহু-গুদাম ভারিত গড় মূল্যায়ন ও মূসক ৬.৫ শাখা স্থানান্তর'),
    ],
  },
  {
    number: '04',
    tag: l('TREASURY & LIQUIDITY', 'ট্রেজারি ও তারল্য ব্যবস্থাপনা'),
    title: l(
      'Corporate Banking, MFS, Post-Dated Cheques & Imprest Float',
      'কর্পোরেট ব্যাংকিং, এমএফএস, পোস্ট-ডেটেড চেক ও ইমপ্রেস্ট ফ্লোট',
    ),
    description: l(
      'Reconcile commercial bank accounts and bKash/Nagad merchant wallets with 0.8%–1.85% settlement fee splitting, track Post-Dated Cheques (PDC) from receipt to clearance or dishonour reversal, and manage custodian imprest petty cash floats.',
      'বাণিজ্যিক ব্যাংক এবং বিকাশ/নগদ মার্চেন্ট ওয়ালেট (০.৮%–১.৮৫% ফি বিভাজনসহ) সমন্বয় করুন, পোস্ট-ডেটেড চেক (পিডিসি) গ্রহণ থেকে নগদায়ন বা বাউন্স পর্যন্ত ট্র্যাক করুন এবং ইমপ্রেস্ট পেটি ক্যাশ ফ্লোট পরিচালনা করুন।',
    ),
    highlights: [
      l('Automated bank & MFS statement matching with duplicate guard', 'ডুপ্লিকেট প্রতিরোধসহ স্বয়ংক্রিয় ব্যাংক ও এমএফএস স্টেটমেন্ট মিলকরণ'),
      l('PDC maturity vault: Received -> Deposited -> Cleared / Bounced GL flow', 'পিডিসি ভল্ট: প্রাপ্ত -> জমাকৃত -> নগদায়িত / বাউন্সড জিএল প্রবাহ'),
      l('Custodian imprest float caps, voucher disbursements & replenishment', 'কাস্টোডিয়ান ইমপ্রেস্ট ফ্লোট সীমা, ভাউচার ব্যয় ও পুনঃভরণ'),
    ],
  },
  {
    number: '05',
    tag: l('BANGLADESH LABOUR ACT 2006', 'বাংলাদেশ শ্রম আইন ২০০৬'),
    title: l(
      'Statutory Payroll, Salary TDS & Section 234 WPPF 80:10:10',
      'সংবিধিবদ্ধ পে-রোল, বেতন টিডিএস ও ধারা ২৩৪ ডব্লিউপিপিএফ ৮০:১০:১০',
    ),
    description: l(
      'Process monthly payroll with Basic/HRA/Medical/Conveyance splits, PF, Gratuity and Festival Bonus accruals, employee Salary TDS deduction, and the 5% Workers Profit Participation Fund (WPPF) split 80:10:10 across Participatory, Welfare and Govt funds.',
      'বেসিক/এইচআরএ/মেডিকেল/যাতায়াত বিভাজন, পিএফ, গ্র্যাচুইটি ও উৎসব বোনাস প্রভিশন, বেতন টিডিএস কর্তন এবং ৫% ডব্লিউপিপিএফ তহবিলের ৮০:১০:১০ অনুপাতে (অংশগ্রহণমূলক, কল্যাণ ও সরকারি তহবিল) বণ্টন পরিচালনা করুন।',
    ),
    highlights: [
      l('Salary sheet with Basic, HRA, Medical, Conveyance, PF & Salary TDS', 'বেসিক, এইচআরএ, মেডিকেল, যাতায়াত, পিএফ ও বেতন টিডিএসসহ বেতন শিট'),
      l('Section 234 5% WPPF provision split 80% : 10% : 10% automatically', 'ধারা ২৩৪ অনুযায়ী ৫% ডব্লিউপিপিএফ প্রভিশন স্বয়ংক্রিয় ৮০% : ১০% : ১০% বিভাজন'),
      l('BEFTN bank advice & MFS salary disbursement batch preparation', 'বিইএফটিএন ব্যাংক অ্যাডভাইস ও এমএফএস বেতন বিতরণ ব্যাচ প্রস্তুতি'),
    ],
  },
  {
    number: '06',
    tag: l('RJSC SCHEDULE XI & IAS/IFRS', 'আরজেএসসি তফসিল ১১ ও আইএএস/আইএফআরএস'),
    title: l(
      'Maker-Checker Close, SHA-256 Chain & 9-Tab CA Audit Pack',
      'নির্মাতা-পরীক্ষক সমাপনী, SHA-256 চেইন ও ৯-ট্যাব সিএ অডিট প্যাক',
    ),
    description: l(
      'Enforce segregation of duties on high-value postings and period locks, verify tamper-evident SHA-256 hash-chained journal records, and generate RJSC Schedule XI financial statements alongside a 9-Tab working-paper workbook for your external auditors.',
      'উচ্চ-মূল্যের পোস্টিং ও সময়কাল লকে নির্মাতা-পরীক্ষক অনুমোদন প্রয়োগ করুন, অপরিবর্তনীয় SHA-256 হ্যাশ-চেইন যাচাই করুন এবং আরজেএসসি তফসিল ১১ আর্থিক বিবরণী ও ৯-ট্যাব সিএ অডিট ওয়ার্কবুক প্রস্তুত করুন।',
    ),
    highlights: [
      l('RJSC Schedule XI Balance Sheet, P&L, IAS 7 Cash Flow & IAS 16 Fixed Assets', 'আরজেএসসি তফসিল ১১ ব্যালান্স শিট, লাভ-ক্ষতি, আইএএস ৭ নগদ প্রবাহ ও আইএএস ১৬ স্থায়ী সম্পদ'),
      l('Tamper-evident SHA-256 cryptographic hash chain across posted journals', 'পোস্টকৃত জার্নাল জুড়ে অপরিবর্তনীয় SHA-256 ক্রিপ্টোগ্রাফিক হ্যাশ চেইন'),
      l('1-Click 9-Tab CA Audit Pack export (TB, GL, AR/AP, VAT, WHT, Bank, FA)', '১-ক্লিকে ৯-ট্যাব সিএ অডিট প্যাক এক্সপোর্ট (টিবি, জিএল, এআর/এপি, ভ্যাট, ডব্লিউএইচটি, ব্যাংক, এফএ)'),
    ],
  },
];

export const statutoryCoverageMatrix: StatutoryMatrixRowCopy[] = [
  {
    code: 'Mushak 4.3',
    authority: l('NBR VAT & SD Act 2012 · Rule 21', 'এনবিআর মূসক আইন ২০১২ · বিধি ২১'),
    name: l('Input-Output Coefficient (BOM Price Declaration)', 'উপকরণ-উৎপাদ সহগ (মূল্য ঘোষণা ফরম)'),
    scope: l(
      'Raw material consumption norms, value addition breakdown, and >10% input cost variance alert.',
      'কাঁচামাল ব্যবহারের আদর্শ মান, মূল্য সংযোজন বিশ্লেষণ এবং >১০% উপকরণ ব্যয় বিচ্যুতি সতর্কতা।',
    ),
    statusLabel: l('Working Draft & Alert', 'খসড়া ও সতর্কতা'),
  },
  {
    code: 'Mushak 6.1',
    authority: l('NBR VAT & SD Act 2012 · Rule 40(1)(a)', 'এনবিআর মূসক আইন ২০১২ · বিধি ৪০(১)(ক)'),
    name: l('Purchase Register (Input Stock & Rebate Book)', 'ক্রয় হিসাব পুস্তক (উপকরণ মজুদ ও রেয়াত)'),
    scope: l(
      'Chronological local & import input purchases with opening/closing stock, supplier BIN, and rebatable VAT.',
      'প্রারম্ভিক/সমাপনী মজুদ, সরবরাহকারীর বিআইএন এবং রেয়াতযোগ্য মূসকসহ স্থানীয় ও আমদানি ক্রয় খতিয়ান।',
    ),
    statusLabel: l('Derived from Bills/BoE', 'বিল/বিওই থেকে উদ্ভূত'),
  },
  {
    code: 'Mushak 6.2',
    authority: l('NBR VAT & SD Act 2012 · Rule 40(1)(b)', 'এনবিআর মূসক আইন ২০১২ · বিধি ৪০(১)(খ)'),
    name: l('Sales Register (Finished Goods Output Book)', 'বিক্রয় হিসাব পুস্তক (উৎপাদিত পণ্য)'),
    scope: l(
      'Production output, buyer BIN/name, challan reference, assessable value, SD and output VAT.',
      'উৎপাদন, ক্রেতার বিআইএন/নাম, চালান সূত্র, করযোগ্য মূল্য, সম্পূরক শুল্ক ও উৎপাদ মূসক।',
    ),
    statusLabel: l('Derived from Invoices', 'ইনভয়েস থেকে উদ্ভূত'),
  },
  {
    code: 'Mushak 6.2.1',
    authority: l('NBR VAT & SD Act 2012 · Rule 40(1)(b-1)', 'এনবিআর মূসক আইন ২০১২ · বিধি ৪০(১)(খ-১)'),
    name: l('Combined Purchase-Sales Register (Commercial Traders)', 'ক্রয়-বিক্রয় হিসাব পুস্তক (বাণিজ্যিক আমদানিকারক/ট্রেডার)'),
    scope: l(
      'SKU-by-SKU commercial trading ledger linking purchase challan/BoE directly to sales challans.',
      'ক্রয় চালান বা বিল অব এন্ট্রিকে সরাসরি বিক্রয় চালানের সাথে সংযুক্ত করে ট্রেডিং খতিয়ান।',
    ),
    statusLabel: l('Derived from SKU Moves', 'এসকেইউ প্রবাহ থেকে উদ্ভূত'),
  },
  {
    code: 'Mushak 6.3',
    authority: l('NBR VAT & SD Act 2012 · Rule 40(1)(c)', 'এনবিআর মূসক আইন ২০১২ · বিধি ৪০(১)(গ)'),
    name: l('Tax Invoice (Kar Challanpatra)', 'কর চালানপত্র (মূসক ৬.৩)'),
    scope: l(
      '11-column statutory tax invoice with seller/buyer 13-digit BIN, vehicle no., SD/VAT breakdown & QR verification.',
      'বিক্রেতা/ক্রেতার ১৩-সংখ্যার বিআইএন, যানবাহনের নম্বর, এসডি/মূসক বিভাজন ও কিউআর কোডসহ ১১-কলামের কর চালানপত্র।',
    ),
    statusLabel: l('Printable Draft', 'মুদ্রণযোগ্য খসড়া'),
  },
  {
    code: 'Mushak 6.5',
    authority: l('NBR VAT & SD Act 2012 · Rule 40(1)(e)', 'এনবিআর মূসক আইন ২০১২ · বিধি ৪০(১)(ঙ)'),
    name: l('Central Unit to Branch Warehouse Transfer Challan', 'কেন্দ্রীয় ইউনিট হতে শাখা/গুদামে পণ্য স্থানান্তর চালান'),
    scope: l(
      'Inter-godown stock movement register without revenue recognition under central BIN registration.',
      'কেন্দ্রীয় বিআইএন নিবন্ধনের অধীনে রাজস্ব স্বীকৃতি ছাড়াই আন্তঃগুদাম পণ্য স্থানান্তর চালান।',
    ),
    statusLabel: l('Branch Transfer Linked', 'শাখা স্থানান্তর সংযুক্ত'),
  },
  {
    code: 'Mushak 6.6',
    authority: l('NBR VAT & SD Act 2012 · Rule 40(1)(f)', 'এনবিআর মূসক আইন ২০১২ · বিধি ৪০(১)(চ)'),
    name: l('Withholding VAT Certificate (Two-Stage VDS)', 'উৎসে কর কর্তন সনদপত্র (দ্বি-স্তরীয় ভিডিএস)'),
    scope: l(
      'Stage 1 accrues VDS Payable on supplier bill; Stage 2 unlocks certificate issue after TR-6 Treasury Challan deposit.',
      '১ম ধাপে বিলে ভিডিএস দায় সৃষ্টি হয়; ২য় ধাপে টিআর-৬ ট্রেজারি চালান জমার পর সনদ ইস্যু আনলক হয়।',
    ),
    statusLabel: l('TR-6 Gated Unlock', 'টিআর-৬ চালান নিয়ন্ত্রিত'),
  },
  {
    code: 'Mushak 6.7',
    authority: l('NBR VAT & SD Act 2012 · Rule 40(1)(g)', 'এনবিআর মূসক আইন ২০১২ · বিধি ৪০(১)(ছ)'),
    name: l('Credit Note (Decreasing Output VAT Adjustment)', 'ক্রেডিট নোট (হ্রাসকারী সমন্বয়)'),
    scope: l(
      'Sales return and price reduction note linked to original Mushak 6.3 challan; feeds Mushak 9.1 Part-5.',
      'মূল মূসক ৬.৩ চালানের সাথে সংযুক্ত বিক্রয় ফেরত নোট; মূসক ৯.১ পর্ব-৫ এ স্বয়ংক্রিয় সমন্বয়।',
    ),
    statusLabel: l('Linked Reversal', 'সংযুক্ত সমন্বয়'),
  },
  {
    code: 'Mushak 6.8',
    authority: l('NBR VAT & SD Act 2012 · Rule 40(1)(h)', 'এনবিআর মূসক আইন ২০১২ · বিধি ৪০(১)(জ)'),
    name: l('Debit Note (Purchase Return / Rebate Cancellation)', 'ডেবিট নোট (ক্রয় ফেরত ও বৃদ্ধিপ্রাপ্ত সমন্বয়)'),
    scope: l(
      'Purchase return note linked to supplier invoice/BoE; reverses input VAT credit on Mushak 9.1 Part-6.',
      'সরবরাহকারী চালান/বিওই সংযুক্ত ক্রয় ফেরত নোট; মূসক ৯.১ পর্ব-৬ এ ইনপুট ভ্যাট রেয়াত সমন্বয়।',
    ),
    statusLabel: l('Linked Reversal', 'সংযুক্ত সমন্বয়'),
  },
  {
    code: 'Mushak 6.10',
    authority: l('NBR VAT & SD Act 2012 · Rule 42(1)', 'এনবিআর মূসক আইন ২০১২ · বিধি ৪২(১)'),
    name: l('High-Value Purchase & Sales Statement (>BDT 2,00,000)', '২ (দুই) লক্ষ টাকার অধিক ক্রয়-বিক্রয় চালানপত্রের তথ্য'),
    scope: l(
      'Automatic extraction of all single invoices and bills above BDT 2,00,000 with counterparty BIN verification.',
      '২,০০,০০০ টাকার অধিক প্রতিটি একক ক্রয় ও বিক্রয় চালানের স্বয়ংক্রিয় তালিকা ও বিআইএন যাচাই।',
    ),
    statusLabel: l('Auto-Filtered >2L', 'স্বয়ংক্রিয় >২ লাখ ফিল্টার'),
  },
  {
    code: 'Mushak 9.1 (12-Part)',
    authority: l('NBR VAT & SD Act 2012 · Rule 47(1)', 'এনবিআর মূসক আইন ২০১২ · বিধি ৪৭(১)'),
    name: l('Monthly VAT & SD Return Working Schedule (Parts 1–12)', 'মাসিক মূসক ও সম্পূরক শুল্ক দাখিলপত্র (পর্ব ১–১২)'),
    scope: l(
      'Full 12-Part return compilation: Output VAT, Input Rebate, Increasing/Decreasing Adjustments, Treasury Deposits & Closing Balance.',
      'সম্পূর্ণ ১২-পর্বের রিটার্ন সংকলন: উৎপাদ কর, উপকরণ রেয়াত, বৃদ্ধিকারী/হ্রাসকারী সমন্বয়, ট্রেজারি জমা ও সমাপনী জের।',
    ),
    statusLabel: l('12-Part Working Draft', '১২-পর্বের খসড়া'),
  },
  {
    code: 'TR-6 Treasury Challan',
    authority: l('Bangladesh Bank / Automated Challan (A-Challan)', 'বাংলাদেশ ব্যাংক / অটোমেটেড চালান (এ-চালান)'),
    name: l('Treasury Deposit Challan Register (VAT, SD, VDS, TDS)', 'ট্রেজারি চালান রেজিস্টার (ভ্যাট, এসডি, ভিডিএস, টিডিএস)'),
    scope: l(
      'Economic code mapping (1/1133/...), bank/branch scroll tracking, and liability settlement for Mushak 9.1 Part-8 & 6.6 unlock.',
      'ইকোনমিক কোড ম্যাপিং, ব্যাংক স্ক্রল ট্র্যাকিং এবং মূসক ৯.১ পর্ব-৮ ও মূসক ৬.৬ সনদ আনলকের দায় নিষ্পত্তি।',
    ),
    statusLabel: l('Settlement Ledger', 'নিষ্পত্তি খতিয়ান'),
  },
  {
    code: 'ITA 2023 s.163 & s.177 WHT',
    authority: l('Income Tax Act 2023 · Sections 55, 86–140, 163, 177', 'আয়কর আইন ২০২৩ · ধারা ৫৫, ৮৬–১৪০, ১৬৩, ১৭৭'),
    name: l('Section 163 Minimum Tax & Corporate Withholding Engine', 'ধারা ১৬৩ ন্যূনতম কর ও কর্পোরেট উৎসে কর ইঞ্জিন'),
    scope: l(
      'Section 163 gross-receipt minimum tax floor vs. regular corporate tax, s.55 cash expense (>BDT 50k) disallowances, and 50% non-PSR penalty.',
      'ধারা ১৬৩ ন্যূনতম কর বনাম নিয়মিত কর, ধারা ৫৫ নগদ ব্যয় (>৫০ হাজার টাকা) অগ্রহণযোগ্যতা এবং ৫০% পিএসআর জরিমানা।',
    ),
    statusLabel: l('Tax Provision & WHT', 'কর প্রভিশন ও উৎসে কর'),
  },
  {
    code: 'Labour Act 2006 Payroll & WPPF',
    authority: l('Bangladesh Labour Act 2006 · Section 234', 'বাংলাদেশ শ্রম আইন ২০০৬ · ধারা ২৩৪'),
    name: l('Monthly Payroll, Festival Bonus, Gratuity & 5% WPPF (80:10:10)', 'মাসিক পে-রোল, উৎসব বোনাস, গ্র্যাচুইটি ও ৫% ডব্লিউপিপিএফ (৮০:১০:১০)'),
    scope: l(
      'Employee salary structure, Salary TDS, PF/Gratuity accruals, and 5% WPPF split 80% Participatory : 10% Welfare : 10% Govt Fund.',
      'কর্মীদের বেতন কাঠামো, বেতন টিডিএস, পিএফ/গ্র্যাচুইটি এবং ৫% ডব্লিউপিপিএফ (৮০% অংশগ্রহণমূলক : ১০% কল্যাণ : ১০% সরকারি তহবিল)।',
    ),
    statusLabel: l('Payroll & Provision', 'পে-রোল ও প্রভিশন'),
  },
  {
    code: 'RJSC Schedule XI & IAS 1/2/7/12/16',
    authority: l('Companies Act 1994 · ICAB Adopted IAS/IFRS', 'কোম্পানি আইন ১৯৯৪ · আইসিএবি গৃহীত আইএএস/আইএফআরএস'),
    name: l('Statutory Financial Statements & 9-Tab CA Audit Pack', 'সংবিধিবদ্ধ আর্থিক বিবরণী ও ৯-ট্যাব সিএ অডিট প্যাক'),
    scope: l(
      'Schedule XI Balance Sheet & P&L, IAS 7 Cash Flow, IAS 16 Fixed Asset & IAS 12 Deferred Tax schedules, plus SHA-256 hash-chained audit pack.',
      'তফসিল ১১ ব্যালান্স শিট ও লাভ-ক্ষতি, আইএএস ৭ নগদ প্রবাহ, আইএএস ১৬ স্থায়ী সম্পদ ও আইএএস ১২ বিলম্বিত কর এবং SHA-256 হ্যাশ-চেইন অডিট প্যাক।',
    ),
    statusLabel: l('Unaudited Draft Pack', 'অনিরীক্ষিত খসড়া প্যাক'),
  },
];

export const marketingCopy = {
  nav: {
    product: l('Product', 'পণ্য'),
    workflows: l('How it works', 'কীভাবে কাজ করে'),
    capabilities: l("What's included", 'যা অন্তর্ভুক্ত'),
    security: l('Controls', 'নিয়ন্ত্রণ'),
    faq: l('Questions', 'প্রশ্ন'),
  },
  actions: {
    signIn: l('Sign in', 'সাইন ইন'),
    requestDemo: l('Book a 30-minute walkthrough', '৩০ মিনিটের ওয়াকথ্রু বুক করুন'),
    seeHow: l('See how it works', 'কীভাবে কাজ করে দেখুন'),
    readSecurity: l('Read the security details', 'নিরাপত্তার বিস্তারিত দেখুন'),
    backHome: l('Back to the home page', 'হোম পেজে ফিরে যান'),
    contact: l('Contact', 'যোগাযোগ'),
    legal: l('Legal and privacy', 'আইন ও গোপনীয়তা'),
    switchLanguage: l('Bangla', 'English'),
    switchLanguageLabel: l('Switch to Bangla', 'Switch to English'),
    openMenu: l('Open menu', 'মেনু খুলুন'),
    closeMenu: l('Close menu', 'মেনু বন্ধ করুন'),
  },
  hero: {
    eyebrow: l('Accounting software for Bangladesh', 'বাংলাদেশের জন্য হিসাব সফটওয়্যার'),
    title: l(
      'Close the month without rebuilding it.',
      'মাস শেষ করুন, আবার সব নতুন করে বানানো ছাড়াই।',
    ),
    subtitle: l(
      'Fintuity keeps sales, purchases, VAT, banking, inventory, payroll provisions and reports in one server-backed system. The invoice, the receipt and the report finally tell the same story.',
      'ফিনটুইটি বিক্রয়, ক্রয়, ভ্যাট, ব্যাংকিং, ইনভেন্টরি, পে-রোল প্রভিশন ও প্রতিবেদন এক সার্ভার-ভিত্তিক সিস্টেমে রাখে। ইনভয়েস, রসিদ ও প্রতিবেদন শেষ পর্যন্ত একই কথা বলে।',
    ),
    note: l(
      'Start with one company. Sales, purchases, banking, Mushak 4.3–9.1 preparation, ITA 2023 tax schedules, inventory and controlled close are ready. Statutory filing remains with your team.',
      'এক কোম্পানি দিয়ে শুরু করুন। বিক্রয়, ক্রয়, ব্যাংকিং, মূসক ৪.৩–৯.১ প্রস্তুতি, আয়কর আইন ২০২৩ সিডিউল, ইনভেন্টরি ও নিয়ন্ত্রিত সমাপনী প্রস্তুত। সংবিধিবদ্ধ ফাইলিং আপনার টিমের হাতে থাকে।',
    ),
  },
  trust: [
    l('Built for BDT, lakh and crore', 'বিডিটি, লাখ ও কোটি জন্য তৈরি'),
    l('Bangla and English, properly', 'বাংলা ও ইংরেজি, যথাযথভাবে'),
    l('Server-checked permissions', 'সার্ভারে যাচাইকৃত অনুমতি'),
    l('SHA-256 hash-chained audit trail', 'SHA-256 হ্যাশ-চেইনযুক্ত অডিট ট্রেইল'),
  ],
  problem: {
    eyebrow: l('The problem', 'সমস্যাটি'),
    title: l(
      'When the books live in five places, month-end becomes a rebuild.',
      'যখন হিসাব পাঁচ জায়গায় থাকে, মাস শেষে সব আবার নতুন করে বানাতে হয়।',
    ),
    intro: l(
      'Most finance teams do not need another dashboard. They need the invoice, the receipt, the VAT register and the report to agree — without someone re-keying the difference at 11pm.',
      'অধিকাংশ ফাইন্যান্স টিমের আরেকটি ড্যাশবোর্ড দরকার নেই। তাদের দরকার—ইনভয়েস, রসিদ, ভ্যাট রেজিস্টার ও প্রতিবেদন যেন মিলে যায়, রাত ১১টায় কেউ আবার পার্থক্য টাইপ না করে।',
    ),
    items: [
      {
        title: l('Spreadsheets and disconnected tools', 'স্প্রেডশিট ও বিচ্ছিন্ন টুল'),
        description: l(
          'Invoices sit in one file, VAT in another and stock in a third. Someone re-keys the difference at month-end.',
          'ইনভয়েস এক ফাইলে, ভ্যাট আরেকটিতে, স্টক তৃতীয়টিতে। মাস শেষে কেউ আবার পার্থক্যটা টাইপ করে।',
        ),
      },
      {
        title: l('Tax returns assembled twice', 'দুইবার তৈরি করা ট্যাক্স রিটার্ন'),
        description: l(
          'The return is rebuilt from exports instead of being derived from the transactions that were already posted.',
          'আগে পোস্ট করা লেনদেন থেকে রিটার্ন তৈরি না করে এক্সপোর্ট থেকে আবার বানানো হয়।',
        ),
      },
      {
        title: l('Receipts that do not settle invoices', 'রসিদে ইনভয়েস নিষ্পত্তি হয় না'),
        description: l(
          'The bank balance moves, but the receivable stays open. Ageing and the ledger drift apart.',
          'ব্যাংক ব্যালেন্স বদলায়, কিন্তু প্রাপ্য খোলা থেকে যায়। বয়স বিশ্লেষণ ও লেজার আলাদা হয়ে যায়।',
        ),
      },
      {
        title: l('Corrections with no evidence', 'প্রমাণহীন সংশোধন'),
        description: l(
          'A figure is overwritten and the reason disappears. Nobody can prove who changed what.',
          'একটি সংখ্যা মুছে নতুনটি লেখা হয়, কারণ হারিয়ে যায়। কে কী বদলেছে তা আর প্রমাণ করা যায় না।',
        ),
      },
    ],
  },
  workflows: {
    eyebrow: l('How it works', 'কীভাবে কাজ করে'),
    title: l(
      'From document to report, without the re-keying.',
      'ডকুমেন্ট থেকে প্রতিবেদন—আবার টাইপ না করেই।',
    ),
    intro: l(
      'Every step below runs on the server. Drafts survive a refresh, posting is atomic, and a correction is a linked reversal with a reason — not a silent edit.',
      'নিচের প্রতিটি ধাপ সার্ভারে চলে। খসড়া রিফ্রেশেও থাকে, পোস্টিং পারমাণবিক, আর সংশোধন মানে কারণসহ সংযুক্ত বিপরীত এন্ট্রি—নীরব সম্পাদনা নয়।',
    ),
    items: [
      {
        id: 'invoice-to-receipt',
        title: l('Sell, collect, and see what is still owed', 'বিক্রি করুন, আদায় করুন, বাকি দেখুন'),
        description: l(
          'Raise a sales invoice with line-level tax, review the journal, post it, then allocate a customer receipt. The invoice stays open until the money is applied.',
          'লাইনভিত্তিক করসহ বিক্রয় ইনভয়েস তৈরি করুন, জার্নাল দেখুন, পোস্ট করুন, তারপর গ্রাহকের রসিদ বরাদ্দ করুন। টাকা প্রয়োগ না হওয়া পর্যন্ত ইনভয়েস খোলা থাকে।',
        ),
        details: [
          l('Draft, review and post with a tax and journal preview', 'কর ও জার্নাল প্রিভিউসহ খসড়া, পর্যালোচনা ও পোস্ট'),
          l('Partial and multiple receipts with allocation', 'আংশিক ও একাধিক রসিদ বরাদ্দ'),
          l('Credit notes (Mushak 6.7) linked to the original invoice', 'মূল ইনভয়েসের সঙ্গে সংযুক্ত ক্রেডিট নোট (মূসক ৬.৭)'),
          l('AR ageing and control-account proof', 'প্রাপ্য বয়স বিশ্লেষণ ও নিয়ন্ত্রণ হিসাবের প্রমাণ'),
        ],
      },
      {
        id: 'bill-to-payment',
        title: l('Buy, import, and keep withholding straight', 'কিনুন, আমদানি করুন, উৎসে কর ঠিক রাখুন'),
        description: l(
          'Record a supplier bill or Custom House Bill of Entry, keep input VAT and ITA 2023 s.177 withholding facts, then pay partially or fully. Payables and the TR-6 withholding queue update in the same transaction.',
          'সরবরাহকারীর বিল বা কাস্টম হাউস বিল অব এন্ট্রি লিখুন, ইনপুট ভ্যাট ও আয়কর আইন ২০২৩ ধারা ১৭৭ উৎসে করের তথ্য রাখুন, তারপর পরিশোধ করুন। একই লেনদেনে প্রদেয় ও টিআর-৬ তালিকা হালনাগাদ হয়।',
        ),
        details: [
          l('IAS 2 inventory or expense classification with BoE landed cost', 'বিওই ল্যান্ডেড কস্টসহ আইএএস ২ ইনভেন্টরি বা খরচের শ্রেণি'),
          l('50% missing-TIN/PSR surcharge and withholding in the posted amount', 'পোস্টকৃত অঙ্কে ৫০% টিআইএন/পিএসআর জরিমানা ও উৎসে করের প্রভাব'),
          l('PO -> GRN -> Bill 3-Way Match and AP ageing', 'পিও -> জিআরএন -> বিল ৩-ওয়ে ম্যাচ ও প্রদেয় বয়স বিশ্লেষণ'),
          l('Two-Stage Mushak 6.6 VDS certificates linked to TR-6 challans', 'টিআর-৬ চালানের সঙ্গে সংযুক্ত দ্বি-স্তরীয় মূসক ৬.৬ ভিডিএস সনদ'),
        ],
      },
      {
        id: 'bank-to-book',
        title: l('Match bank, MFS, PDC and imprest without spreadsheets', 'স্প্রেডশিট ছাড়াই ব্যাংক, এমএফএস, পিডিসি ও ইমপ্রেস্ট মিলান'),
        description: l(
          'Import a bank or bKash/Nagad MFS statement, track Post-Dated Cheques through clearance, and sign off the reconciliation. A mismatch stays visible instead of becoming a plug.',
          'ব্যাংক বা বিকাশ/নগদ এমএফএস স্টেটমেন্ট আমদানি করুন, পোস্ট-ডেটেড চেক নগদায়ন ট্র্যাক করুন এবং সমন্বয়ে স্বাক্ষর করুন। অমিল লুকানো না করে দৃশ্যমান থাকে।',
        ),
        details: [
          l('CSV/XLSX statement import with MFS fee splitting', 'এমএফএস ফি বিভাজনসহ সিএসভি/এক্সএলএসএক্স স্টেটমেন্ট আমদানি'),
          l('Post-Dated Cheque (PDC) maturity & bounce reversal flow', 'পোস্ট-ডেটেড চেক (পিডিসি) মেয়াদপূর্তি ও বাউন্স রিভার্সাল প্রবাহ'),
          l('Custodian imprest petty cash float & replenishment control', 'কাস্টোডিয়ান ইমপ্রেস্ট পেটি ক্যাশ ফ্লোট ও পুনঃভরণ নিয়ন্ত্রণ'),
          l('Reviewed reconciliation sign-off', 'পর্যালোচিত সমন্বয় স্বাক্ষর'),
        ],
      },
      {
        id: 'close-with-evidence',
        title: l('Close the month with Maker-Checker & CA Audit Pack', 'নির্মাতা-পরীক্ষক ও সিএ অডিট প্যাকসহ মাস শেষ করুন'),
        description: l(
          'Run control proofs, compute ITA 2023 s.163 minimum tax and Labour Act WPPF provisions, lock the period, and export the 9-Tab CA Audit Pack from SHA-256 hash-chained journals.',
          'নিয়ন্ত্রণ প্রমাণ চালান, আয়কর ধারা ১৬৩ ন্যূনতম কর ও শ্রম আইন ডব্লিউপিপিএফ প্রভিশন গণনা করুন, সময়কাল লক করুন এবং SHA-256 হ্যাশ-চেইনযুক্ত জার্নাল থেকে ৯-ট্যাব সিএ অডিট প্যাক এক্সপোর্ট করুন।',
        ),
        details: [
          l('RJSC Schedule XI Balance Sheet, P&L & IAS 7 Cash Flow', 'আরজেএসসি তফসিল ১১ ব্যালান্স শিট, লাভ-ক্ষতি ও আইএএস ৭ নগদ প্রবাহ'),
          l('ITA 2023 s.163 minimum tax floor & Labour Act 5% WPPF 80:10:10', 'আয়কর ধারা ১৬৩ ন্যূনতম কর ও শ্রম আইন ৫% ডব্লিউপিপিএফ ৮০:১০:১০'),
          l('Maker-checker close approval and period lock', 'নির্মাতা-পরীক্ষক সমাপনী অনুমোদন ও সময়কাল লক'),
          l('SHA-256 hash-chained audit log & 9-Tab CA Audit Pack export', 'SHA-256 হ্যাশ-চেইন অডিট লগ ও ৯-ট্যাব সিএ অডিট প্যাক এক্সপোর্ট'),
        ],
      },
    ] satisfies WorkflowCopy[],
  },
  screens: {
    eyebrow: l('Inside the product', 'পণ্যের ভেতরে'),
    title: l('A look inside the product.', 'পণ্যের ভেতরে এক নজর।'),
    intro: l(
      'A real sales invoice capture from the running application, plus an illustrative report layout in the current design system. The data is synthetic and clearly labelled.',
      'চলমান অ্যাপ্লিকেশনের আসল বিক্রয় ইনভয়েসের স্ক্রিন, সঙ্গে বর্তমান ডিজাইন সিস্টেমে একটি উদাহরণ প্রতিবেদন লেআউট। ডেটা কৃত্রিম ও স্পষ্টভাবে চিহ্নিত।',
    ),
    salesAlt: l(
      'Current Fintuity Accounting Suite sales invoice screen showing line-level tax, totals and synthetic test data.',
      'বর্তমান ফিনটুইটি অ্যাকাউন্টিং স্যুট বিক্রয় ইনভয়েস স্ক্রিন—লাইনভিত্তিক কর, মোট ও কৃত্রিম পরীক্ষামূলক ডেটা।',
    ),
    reportsAlt: l(
      'Current Fintuity Accounting Suite management accounts screen marked unaudited, with period controls and control proofs.',
      'বর্তমান ফিনটুইটি অ্যাকাউন্টিং স্যুট ব্যবস্থাপনা হিসাব স্ক্রিন—অনিরীক্ষিত হিসেবে চিহ্নিত, সময়কাল নিয়ন্ত্রণ ও প্রমাণসহ।',
    ),
    salesCaption: l(
      'Line-level tax, document totals and control evidence from a posted sales invoice.',
      'পোস্টকৃত বিক্রয় ইনভয়েস থেকে লাইনভিত্তিক কর, ডকুমেন্ট মোট ও নিয়ন্ত্রণ প্রমাণ।',
    ),
    reportsCaption: l(
      'An illustrative management-accounts layout: unaudited, with control proofs beside the figures. Synthetic amounts.',
      'একটি উদাহরণ ব্যবস্থাপনা-হিসাব লেআউট: অনিরীক্ষিত, সংখ্যার পাশে নিয়ন্ত্রণ প্রমাণ। কৃত্রিম অঙ্ক।',
    ),
  },
  capabilities: {
    eyebrow: l("What's included", 'যা অন্তর্ভুক্ত'),
    title: l('Everything the finance team needs to close.', 'হিসাব বন্ধ করতে ফাইন্যান্স টিমের যা যা দরকার।'),
    intro: l(
      'These are the six enterprise pillars in the current architecture. No half-finished module pretending to be live, and no fake filing button.',
      'এগুলো বর্তমান আর্কিটেকচারের ছয়টি মূল স্তম্ভ। অসম্পূর্ণ মডিউল চালু বলে দেখানো হয় না, কোনো ভুয়া ফাইলিং বোতামও নেই।',
    ),
    items: [
      {
        title: l('NBR Mushak 4.3–9.1 statutory suite', 'এনবিআর মূসক ৪.৩–৯.১ সংবিধিবদ্ধ স্যুট'),
        description: l(
          'Mushak 4.3 BOM coefficients, 6.1/6.2/6.2.1 registers, 6.3 challans, 6.5 transfers, Two-Stage 6.6 VDS, 6.7/6.8 notes, 6.10 (>2L) and 12-Part 9.1 drafts.',
          'মূসক ৪.৩ সহগ, ৬.১/৬.২/৬.২.১ পুস্তক, ৬.৩ চালান, ৬.৫ স্থানান্তর, দ্বি-স্তরীয় ৬.৬ ভিডিএস, ৬.৭/৬.৮ নোট, ৬.১০ (>২ লাখ) ও ১২-পর্বের ৯.১ খসড়া।',
        ),
      },
      {
        title: l('ITA 2023 s.163 minimum tax & s.177 WHT', 'আয়কর আইন ২০২৩ ধারা ১৬৩ ন্যূনতম কর ও ধারা ১৭৭ উৎসে কর'),
        description: l(
          'Regular tax vs. Section 163 minimum tax floor, Section 55 cash disallowance (>BDT 50,000), 50% missing-PSR surcharge and TR-6 challans.',
          'নিয়মিত কর বনাম ধারা ১৬৩ ন্যূনতম কর, ধারা ৫৫ নগদ ব্যয় (>৫০,০০০ টাকা) অগ্রহণযোগ্যতা, ৫০% পিএসআর জরিমানা ও টিআর-৬ চালান।',
        ),
      },
      {
        title: l('IAS 2 perpetual inventory & Import BoE landed cost', 'আইএএস ২ পারপেচুয়াল ইনভেন্টরি ও আমদানি বিওই ল্যান্ডেড কস্ট'),
        description: l(
          'Custom House BoE CD/RD/SD capitalized into stock while Import VAT/AT flow to Mushak 9.1 Part-4, with PO-GRN-Bill 3-Way Match.',
          'কাস্টম হাউস বিওই-এর CD/RD/SD মজুদে মূলধনীকরণ এবং আমদানি ভ্যাট/এটি মূসক ৯.১ পর্ব-৪ এ প্রবাহ, পিও-জিআরএন-বিল ৩-ওয়ে ম্যাচসহ।',
        ),
      },
      {
        title: l('Banking, MFS, PDC & imprest treasury', 'ব্যাংকিং, এমএফএস, পিডিসি ও ইমপ্রেস্ট ট্রেজারি'),
        description: l(
          'Bank and bKash/Nagad reconciliation, Post-Dated Cheque maturity vault, and custodian imprest petty cash float replenishment.',
          'ব্যাংক ও বিকাশ/নগদ সমন্বয়, পোস্ট-ডেটেড চেক মেয়াদপূর্তি ভল্ট এবং কাস্টোডিয়ান ইমপ্রেস্ট পেটি ক্যাশ ফ্লোট পুনঃভরণ।',
        ),
      },
      {
        title: l('Labour Act 2006 payroll & WPPF 80:10:10', 'শ্রম আইন ২০০৬ পে-রোল ও ডব্লিউপিপিএফ ৮০:১০:১০'),
        description: l(
          'Monthly salary sheet, Festival Bonus, Gratuity, Salary TDS and Section 234 5% WPPF split 80:10:10 across statutory funds.',
          'মাসিক বেতন শিট, উৎসব বোনাস, গ্র্যাচুইটি, বেতন টিডিএস এবং ধারা ২৩৪ অনুযায়ী ৫% ডব্লিউপিপিএফ ৮০:১০:১০ অনুপাতে বণ্টন।',
        ),
      },
      {
        title: l('Maker-Checker close, SHA-256 chain & 9-Tab CA Audit Pack', 'নির্মাতা-পরীক্ষক সমাপনী, SHA-256 চেইন ও ৯-ট্যাব সিএ অডিট প্যাক'),
        description: l(
          'RJSC Schedule XI statements, IAS 16/IAS 12 schedules, tamper-evident SHA-256 journal chain and 9-Tab CA Audit Pack export.',
          'আরজেএসসি তফসিল ১১ বিবরণী, আইএএস ১৬/আইএএস ১২ সিডিউল, অপরিবর্তনীয় SHA-256 জার্নাল চেইন ও ৯-ট্যাব সিএ অডিট প্যাক এক্সপোর্ট।',
        ),
      },
    ] satisfies CapabilityCopy[],
  },
  bangladesh: {
    eyebrow: l('Built for Bangladesh', 'বাংলাদেশের জন্য তৈরি'),
    title: l('Made for the way Bangladesh does finance.', 'বাংলাদেশ যেভাবে হিসাব করে, তার জন্যই তৈরি।'),
    intro: l(
      'BDT, Bangla and English, BIN/TIN, Mushak register preparation, ITA 2023 tax schedules and local bank/MFS reconciliation are part of the product — not a translation layer bolted on later.',
      'বিডিটি, বাংলা ও ইংরেজি, বিআইএন/টিআইএন, মূসক রেজিস্টার প্রস্তুতি, আয়কর আইন ২০২৩ সিডিউল এবং স্থানীয় ব্যাংক/এমএফএস সমন্বয়—সবই পণ্যের অংশ, পরে জোড়া দেওয়া অনুবাদ নয়।',
    ),
    items: [
      {
        title: l('Money in poisha', 'পয়সায় হিসাব'),
        description: l(
          'Authoritative amounts use integer poisha. Lakh and crore grouping, Bangla numerals and Taka in words are built in.',
          'প্রামাণ্য অঙ্ক পূর্ণসংখ্যা পয়সায় থাকে। লাখ ও কোটি গ্রুপিং, বাংলা সংখ্যা ও কথায় টাকা অন্তর্ভুক্ত।',
        ),
      },
      {
        title: l('Bilingual interface', 'দ্বিভাষিক ইন্টারফেস'),
        description: l(
          'Switch between Bangla and English without losing the accounting vocabulary or the figures.',
          'হিসাবের পরিভাষা বা সংখ্যা না হারিয়ে বাংলা ও ইংরেজির মধ্যে বদলান।',
        ),
      },
      {
        title: l('BIN, TIN and PSR fields', 'বিআইএন, টিআইএন ও পিএসআর ফিল্ড'),
        description: l(
          'Capture 13-digit e-BIN, 12-digit e-TIN and PSR status to enforce Section 177 withholding surcharges. Format checks are not a statutory validation service.',
          '১৩-সংখ্যার ই-বিআইএন, ১২-সংখ্যার ই-টিআইএন ও পিএসআর তথ্য সংরক্ষণ করুন। এই ফরম্যাট যাচাই সংবিধিবদ্ধ যাচাই সেবা নয়।',
        ),
      },
      {
        title: l('Mushak 4.3–9.1 preparation', 'মূসক ৪.৩–৯.১ প্রস্তুতি'),
        description: l(
          'Mushak 4.3, 6.1, 6.2, 6.2.1, 6.3, 6.5, 6.6, 6.7, 6.8, 6.10 registers and a 12-Part draft VAT 9.1 schedule are derived from posted transactions.',
          'মূসক ৪.৩, ৬.১, ৬.২, ৬.২.১, ৬.৩, ৬.৫, ৬.৬, ৬.৭, ৬.৮, ৬.১০ রেজিস্টার এবং ১২-পর্বের খসড়া ভ্যাট ৯.১ সিডিউল পোস্টকৃত লেনদেন থেকে তৈরি হয়।',
        ),
      },
      {
        title: l('Local banking, MFS and PDC', 'স্থানীয় ব্যাংকিং, এমএফএস ও পিডিসি'),
        description: l(
          'Import statements, match transactions, track Post-Dated Cheques and sign off reconciliations for bank, cash and MFS accounts.',
          'ব্যাংক, নগদ ও এমএফএস অ্যাকাউন্টের স্টেটমেন্ট আমদানি, লেনদেন মিলকরণ, পোস্ট-ডেটেড চেক ট্র্যাকিং ও সমন্বয়ে স্বাক্ষর করুন।',
        ),
      },
      {
        title: l('Professional review stays explicit', 'পেশাদার পর্যালোচনা স্পষ্ট থাকে'),
        description: l(
          'Draft statutory outputs are labelled as drafts. Filing and sign-off remain with your team and advisers.',
          'খসড়া সংবিধিবদ্ধ আউটপুট খসড়া হিসেবেই চিহ্নিত। ফাইলিং ও স্বাক্ষর আপনার টিম ও উপদেষ্টাদের কাছে থাকে।',
        ),
      },
    ],
    disclaimer: l(
      'Fintuity Accounting Suite prepares accounting records, registers and draft schedules. It does not file returns, issue audit opinions or replace a qualified accountant or tax adviser. Statutory positions must be reviewed against the current law and signed off by the responsible professional.',
      'ফিনটুইটি অ্যাকাউন্টিং স্যুট হিসাবের রেকর্ড, রেজিস্টার ও খসড়া সিডিউল প্রস্তুত করে। এটি রিটার্ন দাখিল করে না, অডিট মতামত দেয় না, বা যোগ্য হিসাবরক্ষক/কর উপদেষ্টার বিকল্প নয়। সংবিধিবদ্ধ অবস্থান বর্তমান আইনের সঙ্গে যাচাই করে দায়িত্বপ্রাপ্ত পেশাদারকে স্বাক্ষর করতে হবে।',
    ),
  },
  controls: {
    eyebrow: l('Controls and trust', 'নিয়ন্ত্রণ ও আস্থা'),
    title: l('Quiet controls that hold when the month gets busy.', 'মাস ব্যস্ত হলেও যে নিয়ন্ত্রণ টিকে থাকে।'),
    intro: l(
      'Permissions, approvals and period locks are enforced by the server, not by hiding a button in the browser.',
      'অনুমতি, অনুমোদন ও সময়কাল লক সার্ভারে প্রয়োগ হয়—ব্রাউজারে বোতাম লুকিয়ে নয়।',
    ),
    items: [
      {
        title: l('Company-scoped access', 'কোম্পানি-সীমাবদ্ধ প্রবেশ'),
        description: l(
          "Every company request checks membership and permission. Another company's records return not found.",
          'প্রতিটি কোম্পানি অনুরোধে সদস্যপদ ও অনুমতি যাচাই হয়। অন্য কোম্পানির রেকর্ড পাওয়া যায় না।',
        ),
      },
      {
        title: l('Maker-checker approvals', 'নির্মাতা-পরীক্ষক অনুমোদন'),
        description: l(
          'High-value invoices, bills, journals, payments and reversals require a different authorised user above your threshold.',
          'নির্ধারিত সীমার বেশি মূল্যের ইনভয়েস, বিল, জার্নাল, পরিশোধ ও বিপরীত এন্ট্রিতে ভিন্ন অনুমোদিত ব্যবহারকারী লাগে।',
        ),
      },
      {
        title: l('Explicit periods', 'স্পষ্ট সময়কাল'),
        description: l(
          'A period is OPEN, CLOSED or LOCKED. Posting outside an open period is rejected; reopening is permissioned and audited.',
          'সময়কাল OPEN, CLOSED বা LOCKED। খোলা সময়কালের বাইরে পোস্টিং প্রত্যাখ্যাত; পুনরায় খুলতে অনুমতি ও অডিট লাগে।',
        ),
      },
      {
        title: l('Immutable posted records', 'অপরিবর্তনীয় পোস্টকৃত রেকর্ড'),
        description: l(
          'Posted journals cannot be edited or deleted. Corrections create a linked reversal with a reason.',
          'পোস্টকৃত জার্নাল সম্পাদনা বা মুছে ফেলা যায় না। সংশোধনে কারণসহ সংযুক্ত বিপরীত এন্ট্রি তৈরি হয়।',
        ),
      },
      {
        title: l('SHA-256 append-only audit log', 'SHA-256 কেবল-সংযোজনযোগ্য অডিট লগ'),
        description: l(
          'Material actions record actor, session, request, before/after values and a cryptographic SHA-256 chain link. The log is queryable and exportable.',
          'গুরুত্বপূর্ণ কাজে ব্যবহারকারী, সেশন, অনুরোধ, আগের/পরের মান এবং SHA-256 হ্যাশ চেইন সংরক্ষিত হয়। লগ অনুসন্ধান ও এক্সপোর্ট করা যায়।',
        ),
      },
      {
        title: l('Honest boundaries', 'সৎ সীমারেখা'),
        description: l(
          'No audit opinion, no certification badge and no claim that a return was filed. Those are not software features.',
          'কোনো অডিট মতামত, সার্টিফিকেশন ব্যাজ বা রিটার্ন দাখিলের দাবি নেই। এগুলো সফটওয়্যারের বৈশিষ্ট্য নয়।',
        ),
      },
    ],
  },
  audience: {
    eyebrow: l('Who it is for', 'কাদের জন্য'),
    title: l('Built for the finance team that has to close the books.', 'যে ফাইন্যান্স টিমকে হিসাব বন্ধ করতে হয়, তাদের জন্য।'),
    intro: l(
      'Designed for commercial importers, manufacturers, service enterprises and multi-branch finance teams across Bangladesh.',
      'বাংলাদেশের বাণিজ্যিক আমদানিকারক, উৎপাদনকারী, সেবা প্রতিষ্ঠান ও বহু-শাখা ফাইন্যান্স টিমের জন্য তৈরি।',
    ),
    items: [
      {
        title: l('Commercial importers & traders', 'বাণিজ্যিক আমদানিকারক ও ট্রেডার'),
        description: l('Import BoE landed cost, Mushak 6.2.1 trading register, 6.3 challans and receivables in one flow.', 'আমদানি বিওই ল্যান্ডেড কস্ট, মূসক ৬.২.১ ট্রেডিং পুস্তক, ৬.৩ চালান ও প্রাপ্য এক প্রবাহে।'),
      },
      {
        title: l('Service & engineering firms', 'সেবা ও প্রকৌশল প্রতিষ্ঠান'),
        description: l('Milestone billing, client VDS reconciliation, expense vouchers and ITA 2023 s.177 WHT.', 'মাইলস্টোন বিলিং, গ্রাহক ভিডিএস সমন্বয়, খরচ ভাউচার ও আয়কর ধারা ১৭৭ উৎসে কর।'),
      },
      {
        title: l('Manufacturing enterprises', 'উৎপাদনকারী প্রতিষ্ঠান'),
        description: l('Mushak 4.3 BOM coefficients, 6.1/6.2 registers, IAS 2 weighted-average valuation and WPPF 80:10:10.', 'মূসক ৪.৩ সহগ, ৬.১/৬.২ পুস্তক, আইএএস ২ ভারিত গড় মূল্যায়ন ও ডব্লিউপিপিএফ ৮০:১০:১০।'),
      },
      {
        title: l('Finance teams of 10–500', '১০–৫০০ জনের ফাইন্যান্স টিম'),
        description: l('Role-scoped access for owners, CFOs, controllers, accountants, operators and external auditors.', 'মালিক, সিএফও, নিয়ন্ত্রক, হিসাবরক্ষক, অপারেটর ও বহিস্থ অডিটরের জন্য ভূমিকা-ভিত্তিক প্রবেশ।'),
      },
    ],
    later: l(
      'Direct NBR API e-filing submission remains manual until official taxpayer portal APIs are opened; working drafts export cleanly.',
      'সরকারি পোর্টাল এপিআই উন্মুক্ত না হওয়া পর্যন্ত এনবিআর-এ সরাসরি ই-ফাইলিং ম্যানুয়াল থাকে; খসড়া সিডিউল সহজে এক্সপোর্ট করা যায়।',
    ),
  },
  onboarding: {
    eyebrow: l('Implementation', 'বাস্তবায়ন'),
    title: l('Start with one company. Expand when the books are ready.', 'এক কোম্পানি দিয়ে শুরু করুন। হিসাব প্রস্তুত হলে বাড়ান।'),
    steps: [
      {
        title: l('Set up the company', 'কোম্পানি সেট আপ'),
        description: l('Legal identity, 13-digit BIN, 12-digit TIN, July–June fiscal year, chart of accounts and bank/MFS accounts.', 'আইনি পরিচয়, ১৩-সংখ্যার বিআইএন, ১২-সংখ্যার টিআইএন, জুলাই–জুন অর্থবছর, হিসাবের তালিকা এবং ব্যাংক/এমএফএস অ্যাকাউন্ট।'),
      },
      {
        title: l('Bring the opening position', 'প্রারম্ভিক অবস্থান আনুন'),
        description: l(
          'Prepare a balanced opening batch with account, party and item detail. It posts once through the same ledger.',
          'হিসাব, পক্ষ ও আইটেমের বিবরণসহ সুষম প্রারম্ভিক ব্যাচ তৈরি করুন। এটি একই লেজার দিয়ে একবার পোস্ট হয়।',
        ),
      },
      {
        title: l('Invite the team', 'টিমকে আমন্ত্রণ জানান'),
        description: l('Give each person a role and the companies they need. Auditors can read without writing.', 'প্রত্যেককে ভূমিকা ও প্রয়োজনীয় কোম্পানি দিন। অডিটর পড়তে পারেন, লিখতে পারেন না।'),
      },
      {
        title: l('Turn on the workflow', 'কর্মপ্রবাহ চালু করুন'),
        description: l(
          'Start with sales, purchases, banking, Mushak 4.3–9.1, ITA 2023 tax and reports. Close each month with control proofs.',
          'বিক্রয়, ক্রয়, ব্যাংকিং, মূসক ৪.৩–৯.১, আয়কর ২০২৩ ও প্রতিবেদন দিয়ে শুরু করুন। নিয়ন্ত্রণ প্রমাণসহ প্রতি মাস শেষ করুন।',
        ),
      },
    ],
  },
  contact: {
    eyebrow: l('Next step', 'পরবর্তী ধাপ'),
    title: l("Let's look at your month-end together.", 'আপনার মাস-শেষের কাজটা একসঙ্গে দেখি।'),
    description: l(
      "We don't publish a price list yet. In 30 minutes we'll walk through your company structure, VAT workflow, migration and the controls you need. You'll leave with a clear scope and a next step — no pressure.",
      'আমরা এখনো মূল্যতালিকা প্রকাশ করছি না। ৩০ মিনিটে আপনার কোম্পানির কাঠামো, ভ্যাট কর্মপ্রবাহ, মাইগ্রেশন ও প্রয়োজনীয় নিয়ন্ত্রণ দেখব। শেষে স্পষ্ট পরিধি ও পরবর্তী ধাপ থাকবে—কোনো চাপ নেই।',
    ),
    note: l(
      'Use a work email. Do not include financial records, passwords or sensitive personal data in the message.',
      'কর্মস্থলের ইমেইল ব্যবহার করুন। বার্তায় আর্থিক রেকর্ড, পাসওয়ার্ড বা সংবেদনশীল ব্যক্তিগত তথ্য দেবেন না।',
    ),
    privacy: l(
      'We use these details only to respond to your request. Read the legal and privacy notice.',
      'আমরা এই তথ্য শুধু আপনার অনুরোধের উত্তর দিতে ব্যবহার করি। আইন ও গোপনীয়তা বিজ্ঞপ্তি পড়ুন।',
    ),
    success: l(
      'Request received. We will contact you at the work email you provided.',
      'অনুরোধ পাওয়া গেছে। আপনার দেওয়া কর্মস্থলের ইমেইলে আমরা যোগাযোগ করব।',
    ),
    error: l(
      'The request could not be sent. Try again in a moment or contact your Fintuity Accounting Suite representative.',
      'অনুরোধ পাঠানো যায়নি। কিছুক্ষণ পরে আবার চেষ্টা করুন বা আপনার ফিনটুইটি প্রতিনিধির সঙ্গে যোগাযোগ করুন।',
    ),
    labels: {
      name: l('Your name', 'আপনার নাম'),
      email: l('Work email', 'কর্মস্থলের ইমেইল'),
      company: l('Company', 'কোম্পানি'),
      message: l('What would you like to cover? (optional)', 'কী নিয়ে আলোচনা করতে চান? (ঐচ্ছিক)'),
      submit: l('Request a walkthrough', 'ওয়াকথ্রু চান'),
      pending: l('Sending request…', 'অনুরোধ পাঠানো হচ্ছে…'),
    },
  },
  faq: {
    eyebrow: l('Questions', 'প্রশ্ন'),
    title: l('The questions finance teams ask us.', 'ফাইন্যান্স টিম যে প্রশ্নগুলো করে।'),
    items: [
      {
        question: l('Is Fintuity Accounting Suite a replacement for my accountant?', 'ফিনটুইটি অ্যাকাউন্টিং স্যুট কি আমার হিসাবরক্ষকের বিকল্প?'),
        answer: l(
          'No. It is software for the finance team and their advisers. Your accountant still reviews statutory positions and signs off filings.',
          'না। এটি ফাইন্যান্স টিম ও তাদের উপদেষ্টাদের জন্য সফটওয়্যার। সংবিধিবদ্ধ অবস্থান আপনার হিসাবরক্ষকই পর্যালোচনা ও ফাইলিংয়ে স্বাক্ষর করবেন।',
        ),
      },
      {
        question: l('Can we use Bangla?', 'আমরা কি বাংলা ব্যবহার করতে পারি?'),
        answer: l(
          'Yes. The interface, number formatting and Taka-in-words support Bangla and English.',
          'হ্যাঁ। ইন্টারফেস, সংখ্যা ফরম্যাটিং ও কথায় টাকা বাংলা ও ইংরেজি সমর্থন করে।',
        ),
      },
      {
        question: l('Does it file VAT returns?', 'এটি কি ভ্যাট রিটার্ন দাখিল করে?'),
        answer: l(
          'No. It prepares Mushak 4.3–6.10 registers and a 12-Part draft 9.1 schedule from posted transactions. Filing, verification and professional sign-off remain with your team.',
          'না। এটি পোস্টকৃত লেনদেন থেকে মূসক ৪.৩–৬.১০ রেজিস্টার ও ১২-পর্বের খসড়া ৯.১ সিডিউল তৈরি করে। দাখিল, যাচাই ও পেশাদার স্বাক্ষর আপনার টিমের কাছে থাকে।',
        ),
      },
      {
        question: l('How does Fintuity handle Import Bills of Entry and ITA 2023 Section 163?', 'ফিনটুইটি কীভাবে আমদানি বিল অব এন্ট্রি এবং আয়কর আইন ২০২৩-এর ধারা ১৬৩ পরিচালনা করে?'),
        answer: l(
          'Import BoE assessments split non-rebatable duties (CD, RD, SD) into IAS 2 inventory landed cost while routing Import VAT and AT to Mushak 9.1 Part-4 and AIT to Section 163 credit schedules.',
          'আমদানি বিওই শুল্কের CD, RD ও SD আইএএস ২ ইনভেন্টরি ল্যান্ডেড কস্টে যুক্ত হয় এবং আমদানি ভ্যাট ও এটি মূসক ৯.১ পর্ব-৪ এ ও এআইটি ধারা ১৬৩ ক্রেডিট সিডিউলে প্রবাহিত হয়।',
        ),
      },
      {
        question: l('Can we export our data and CA Audit Pack?', 'আমরা কি আমাদের তথ্য এবং সিএ অডিট প্যাক এক্সপোর্ট করতে পারি?'),
        answer: l(
          'Yes. Reports, Mushak registers and the 9-Tab CA Audit Pack export to CSV/XLSX; the SHA-256 hash-chained audit log exports to CSV.',
          'হ্যাঁ। প্রতিবেদন, মূসক রেজিস্টার এবং ৯-ট্যাব সিএ অডিট প্যাক সিএসভি/এক্সএলএসএক্সে এবং SHA-256 হ্যাশ-চেইন অডিট লগ সিএসভিতে এক্সপোর্ট হয়।',
        ),
      },
      {
        question: l('Is the product audited or certified?', 'পণ্যটি কি অডিটেড বা সার্টিফাইড?'),
        answer: l(
          'No. Fintuity Accounting Suite has not commissioned an audit or certification. It prepares records; it does not provide an audit opinion.',
          'না। ফিনটুইটি অ্যাকাউন্টিং স্যুট কোনো অডিট বা সার্টিফিকেশন করায়নি। এটি রেকর্ড প্রস্তুত করে; অডিট মতামত দেয় না।',
        ),
      },
    ] satisfies FaqCopy[],
  },
  finalCta: {
    title: l(
      'Bring the books, the tax registers and the reports back into agreement.',
      'হিসাব, কর রেজিস্টার ও প্রতিবেদনকে আবার একই সুরে ফিরিয়ে আনুন।',
    ),
    description: l(
      'Start with a walkthrough. We will show you the real screens, the controls behind them and the parts that are deliberately not in this release.',
      'ওয়াকথ্রু দিয়ে শুরু করুন। আসল স্ক্রিন, তার পেছনের নিয়ন্ত্রণ এবং এই সংস্করণে ইচ্ছাকৃতভাবে যা নেই—সব দেখাব।',
    ),
  },
  footer: {
    product: l('Product', 'পণ্য'),
    workflows: l('Workflows', 'কর্মপ্রবাহ'),
    capabilities: l('Capabilities', 'সক্ষমতা'),
    bangladesh: l('Bangladesh fit', 'বাংলাদেশ উপযোগী'),
    controls: l('Controls', 'নিয়ন্ত্রণ'),
    faq: l('FAQ', 'সাধারণ প্রশ্ন'),
    company: l('Company', 'প্রতিষ্ঠান'),
    security: l('Security', 'নিরাপত্তা'),
    legal: l('Legal and privacy', 'আইন ও গোপনীয়তা'),
    contact: l('Contact', 'যোগাযোগ'),
    signIn: l('Sign in', 'সাইন ইন'),
    line: l(
      'Accounting and finance operations for Bangladeshi businesses. Demo data is synthetic and labelled.',
      'বাংলাদেশি ব্যবসার জন্য হিসাব ও অর্থ পরিচালনা। ডেমো ডেটা কৃত্রিম ও চিহ্নিত।',
    ),
    disclaimer: l(
      'Fintuity Accounting Suite is accounting software, not an audit, legal or tax practice. Statutory outputs require professional review and sign-off.',
      'ফিনটুইটি অ্যাকাউন্টিং স্যুট হিসাব সফটওয়্যার, অডিট/আইন/কর প্রতিষ্ঠান নয়। সংবিধিবদ্ধ আউটপুট পেশাদার পর্যালোচনা ও স্বাক্ষর প্রয়োজন।',
    ),
  },
} as const;
