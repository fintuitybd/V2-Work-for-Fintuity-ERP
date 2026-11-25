import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  AnimatePresence,
  MotionConfig,
  motion,
  useInView,
  useReducedMotion,
  useScroll,
  useSpring,
} from 'framer-motion';
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  FileSearch,
  FileText,
  Landmark,
  LayoutDashboard,
  Menu,
  MoreHorizontal,
  Package,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  Sun,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { ApiError } from '../../auth/api';
import { formatPoisha } from '../../core/money';
import { submitDemoRequest } from '../api';
import { enterprisePillars, statutoryCoverageMatrix, text } from '../content';
import { useMarketingUi } from '../MarketingApp';
import { usePageMeta } from '../usePageMeta';

interface Module {
  number: string;
  title: string;
  titleBn: string;
  description: string;
  descriptionBn: string;
  metricLabel: string;
  metricLabelBn: string;
  metric: string;
  change: string;
  changeBn: string;
  chartLabel: string;
  chartLabelBn: string;
  bars: number[];
  rows: { name: string; nameBn: string; detail: string; detailBn: string; amount: string }[];
}

const modules: Module[] = [
  {
    number: '01',
    title: 'Accounting & Close',
    titleBn: 'অ্যাকাউন্টিং ও সমাপনী',
    description: 'Double-entry general ledger, Maker-Checker period close, SHA-256 hash chain, and 9-Tab CA Audit Pack.',
    descriptionBn: 'দ্বৈত-এন্ট্রি খতিয়ান, নির্মাতা-পরীক্ষক সমাপনী, SHA-256 হ্যাশ চেইন ও ৯-ট্যাব সিএ অডিট প্যাক।',
    metricLabel: 'Total liquid balance',
    metricLabelBn: 'মোট তারল্য ব্যালেন্স',
    metric: '৳ ২৪,৮৬,৪২০',
    change: '+12.8% from last month · Dr === Cr verified',
    changeBn: 'গত মাসের চেয়ে +১২.৮% · Dr === Cr যাচাইকৃত',
    chartLabel: 'Cash flow & treasury movement',
    chartLabelBn: 'চলতি বছরের নগদ প্রবাহ ও ট্রেজারি',
    bars: [43, 58, 48, 70, 62, 75, 68, 84, 76, 92, 82, 96],
    rows: [
      { name: 'Bank, MFS & PDC reconciliation', nameBn: 'ব্যাংক, এমএফএস ও পিডিসি সমন্বয়', detail: 'Completed today · 0 unallocated', detailBn: 'আজ সম্পন্ন · ০ অমিল', amount: 'Reconciled' },
      { name: 'Labour Act Payroll & 5% WPPF', nameBn: 'শ্রম আইন পে-রোল ও ৫% ডব্লিউপিপিএফ', detail: '80:10:10 split provisioned', detailBn: '৮০:১০:১০ অনুপাতে সংরক্ষিত', amount: '৳ ৪,২৪,৮০০' },
      { name: '9-Tab CA Audit Pack (SHA-256)', nameBn: '৯-ট্যাব সিএ অডিট প্যাক (SHA-256)', detail: 'RJSC Schedule XI draft', detailBn: 'আরজেএসসি তফসিল ১১ খসড়া', amount: 'Ready' },
    ],
  },
  {
    number: '02',
    title: 'Quote-to-Cash & Mushak 6.3',
    titleBn: 'বিক্রয় ও মূসক ৬.৩ চালান',
    description: 'Raise tax invoices with credit-limit enforcement, Net/SD/VAT/VDS waterfall, and Mushak 6.7 credit notes.',
    descriptionBn: 'ক্রেডিট লিমিট যাচাই, নিট/এসডি/মূসক/ভিডিএস ও মূসক ৬.৭ ক্রেডিট নোটসহ চালান তৈরি করুন।',
    metricLabel: 'Taxable sales this month',
    metricLabelBn: 'চলতি মাসের করযোগ্য বিক্রয়',
    metric: '৳ ১৮,৪২,৫০০',
    change: '+18.4% from last month · 100% BIN checked',
    changeBn: 'গত মাসের চেয়ে +১৮.৪% · বিআইএন যাচাইকৃত',
    chartLabel: 'Monthly invoice & receipt collection',
    chartLabelBn: 'মাসিক বিক্রয় ও আদায় কর্মক্ষমতা',
    bars: [31, 46, 42, 57, 51, 69, 61, 74, 71, 81, 77, 94],
    rows: [
      { name: 'INV-0284 · Arco Textiles (Mushak 6.3)', nameBn: 'চালান-০২৮৪ · আরকো টেক্সটাইল (মূসক ৬.৩)', detail: 'Paid today · VDS reconciled', detailBn: 'আজ পরিশোধিত · ভিডিএস সমন্বিত', amount: '৳ ১,৮৫,০০০' },
      { name: 'INV-0283 · Northstar Ltd (>BDT 2L)', nameBn: 'চালান-০২৮৩ · নর্থস্টার লিঃ (>২ লাখ)', detail: 'Auto-listed on Mushak 6.10', detailBn: 'মূসক ৬.১০ এ অন্তর্ভুক্ত', amount: '৳ ২,৮৪,০০০' },
      { name: 'CN-0019 · Bengal Studio (Mushak 6.7)', nameBn: 'সিএন-০০১৯ · বেঙ্গল স্টুডিও (মূসক ৬.৭)', detail: 'Output VAT adjusted on 9.1 Part-5', detailBn: 'মূসক ৯.১ পর্ব-৫ সমন্বিত', amount: '৳ ৪২,৫০০' },
    ],
  },
  {
    number: '03',
    title: 'IAS 2 Inventory & Import BoE',
    titleBn: 'আইএএস ২ ইনভেন্টরি ও আমদানি বিওই',
    description: 'Capitalize Custom House BoE CD/RD/SD into inventory while routing Import VAT/AT to Mushak 9.1 Part-4.',
    descriptionBn: 'কাস্টম হাউস বিওই-এর CD/RD/SD মজুদে মূলধনীকরণ এবং আমদানি ভ্যাট/এটি মূসক ৯.১ পর্ব-৪ এ প্রবাহ।',
    metricLabel: 'SKUs across godowns',
    metricLabelBn: 'গুদামসমূহে মজুদ পণ্য',
    metric: '১,২৪৮',
    change: 'Weighted-average IAS 2 · 3 locations',
    changeBn: 'ভারিত গড় আইএএস ২ · ৩টি গুদাম জুড়ে',
    chartLabel: 'Stock & BoE landed cost movement',
    chartLabelBn: 'মজুদ ও আমদানি ল্যান্ডেড কস্ট প্রবাহ',
    bars: [63, 54, 69, 59, 75, 68, 81, 72, 86, 77, 89, 94],
    rows: [
      { name: 'BoE C-44819 · Cotton Yarn (Mushak 6.1)', nameBn: 'বিওই সি-৪৪৮১৯ · তুলা সুতা (মূসক ৬.১)', detail: 'CD+RD+SD capitalized · VAT to 9.1', detailBn: 'CD+RD+SD মূলধনীকৃত · ভ্যাট ৯.১ এ', amount: '৳ ১৪,৮২,০০০' },
      { name: 'Transfer TR-108 · Chattogram (Mushak 6.5)', nameBn: 'স্থানান্তর টিআর-১০৮ · চট্টগ্রাম (মূসক ৬.৫)', detail: 'Central unit to branch warehouse', detailBn: 'কেন্দ্রীয় হতে শাখা গুদাম', amount: '১৮৬ একক' },
      { name: 'BOM FG-104 · Twill Fabric (Mushak 4.3)', nameBn: 'বিওএম এফজি-১০৪ · টুইল ফেব্রিক (মূসক ৪.৩)', detail: 'Input-output coefficient tracked', detailBn: 'উপকরণ-উৎপাদ সহগ ট্র্যাককৃত', amount: '৩২০ একক' },
    ],
  },
  {
    number: '04',
    title: 'Mushak 9.1 & ITA 2023 Tax',
    titleBn: 'মূসক ৯.১ ও আয়কর আইন ২০২৩',
    description: 'Compile 12-Part Mushak 9.1, Two-Stage 6.6 VDS, Section 163 Minimum Tax, and Section 177 WHT.',
    descriptionBn: '১২-পর্বের মূসক ৯.১, দ্বি-স্তরীয় ৬.৬ ভিডিএস, ধারা ১৬৩ ন্যূনতম কর ও ধারা ১৭৭ উৎসে কর সংকলন।',
    metricLabel: 'Net VAT payable (Part-9)',
    metricLabelBn: 'নিট প্রদেয় মূসক (পর্ব-৯)',
    metric: '৳ ৩,২৩,৩০০',
    change: '12-Part Mushak 9.1 working draft',
    changeBn: '১২-পর্বের মূসক ৯.১ খসড়া বিবরণী',
    chartLabel: 'Monthly statutory tax & VAT summary',
    chartLabelBn: 'মাসিক সংবিধিবদ্ধ কর ও মূসক সারসংক্ষেপ',
    bars: [37, 48, 56, 51, 66, 59, 71, 78, 72, 84, 81, 92],
    rows: [
      { name: '12-Part VAT Return (Mushak 9.1)', nameBn: '১২-পর্বের মূসক দাখিলপত্র (মূসক ৯.১)', detail: 'Parts 1–12 compiled from GL', detailBn: 'খতিয়ান থেকে পর্ব ১–১২ সংকলিত', amount: 'Working draft' },
      { name: 'Two-Stage VDS (Mushak 6.6 + TR-6)', nameBn: 'দ্বি-স্তরীয় ভিডিএস (মূসক ৬.৬ + টিআর-৬)', detail: 'Unlocked on TR-6 deposit', detailBn: 'টিআর-৬ জমার পর আনলক', amount: '৳ ৯৪,৫০০' },
      { name: 'ITA 2023 s.163 Minimum Tax & s.177 WHT', nameBn: 'আয়কর ২০২৩ ধারা ১৬৩ ন্যূনতম কর ও ১৭৭', detail: 'Floor vs. regular tax evaluated', detailBn: 'ন্যূনতম বনাম নিয়মিত কর যাচাই', amount: '৳ ১২,৮৫,০০০' },
    ],
  },
];

const sidebarItems: { label: string; labelBn: string; icon: LucideIcon; active?: boolean }[] = [
  { label: 'Overview', labelBn: 'সারসংক্ষেপ', icon: LayoutDashboard, active: true },
  { label: 'Accounting', labelBn: 'হিসাবরক্ষণ', icon: Wallet },
  { label: 'Sales & invoices', labelBn: 'বিক্রয় ও চালান', icon: FileText },
  { label: 'Purchases', labelBn: 'ক্রয় ও সরবরাহ', icon: ShoppingBag },
  { label: 'Inventory', labelBn: 'ইনভেন্টরি', icon: Package },
  { label: 'Banking', labelBn: 'ব্যাংকিং ও এমএফএস', icon: Landmark },
  { label: 'Team', labelBn: 'দল ও অনুমতি', icon: Users },
];

const complianceSteps = [
  {
    when: 'Every sale & BOM',
    whenBn: 'প্রতিটি বিক্রয় ও বিওএম',
    what: 'Mushak 6.3 challan issued with e-BIN check & Mushak 4.3 >10% BOM variance guard',
    whatBn: 'ই-বিআইএন যাচাইসহ মূসক ৬.৩ চালান এবং মূসক ৪.৩ (>১০% সহগ বিচ্যুতি) সতর্কতা',
  },
  {
    when: 'Every vendor bill',
    whenBn: 'প্রতিটি সরবরাহকারী বিল',
    what: 'ITA 2023 s.177 WHT (+50% non-PSR surcharge) & Stage-1 Mushak 6.6 VDS accrued',
    whatBn: 'আয়কর ধারা ১৭৭ উৎসে কর (+৫০% পিএসআর জরিমানা) ও ১ম ধাপের মূসক ৬.৬ ভিডিএস সংরক্ষণ',
  },
  {
    when: 'TR-6 deposit',
    whenBn: 'টিআর-৬ ট্রেজারি জমা',
    what: 'Treasury challan scroll settles liability & unlocks Stage-2 Mushak 6.6 certificate',
    whatBn: 'টিআর-৬ চালান জমার পর দায় নিষ্পত্তি এবং ২য় ধাপের মূসক ৬.৬ সনদ আনলক',
  },
  {
    when: '15th of month',
    whenBn: 'মাসের ১৫ তারিখ',
    what: '12-Part Mushak 9.1 working draft & Mushak 6.10 (>BDT 2L) compiled with audit trail',
    whatBn: 'অডিট ট্রেইলসহ ১২-পর্বের মূসক ৯.১ খসড়া ও মূসক ৬.১০ (>২ লাখ টাকা) বিবরণী প্রস্তুত',
  },
];

const complianceBadges = [
  { icon: ShieldCheck, label: '13-digit e-BIN & PSR check', labelBn: '১৩-সংখ্যার ই-বিআইএন ও পিএসআর যাচাই' },
  { icon: QrCode, label: 'Mushak 4.3–9.1 suite', labelBn: 'মূসক ৪.৩–৯.১ স্যুট' },
  { icon: FileSearch, label: 'SHA-256 hash-chained trail', labelBn: 'SHA-256 হ্যাশ-চেইন ট্রেইল' },
];

const localFeatures = [
  {
    number: '01',
    title: 'Integer poisha, lakh & crore.',
    titleBn: 'পূর্ণসংখ্যা পয়সা, লাখ ও কোটি।',
    copy: 'Work in BDT with exact integer-poisha arithmetic, lakh/crore grouping, Taka-in-words, and multi-currency Import LC / BoE conversion.',
    copyBn: 'পূর্ণসংখ্যা পয়সা, লাখ/কোটি গ্রুপিং, কথায় টাকা এবং বৈদেশিক আমদানি এলসি/বিওই রূপান্তরসহ বিডিটিতে কাজ করুন।',
  },
  {
    number: '02',
    title: 'Mushak 4.3–9.1 & ITA 2023 built in.',
    titleBn: 'মূসক ৪.৩–৯.১ ও আয়কর ২০২৩ অন্তর্ভুক্ত।',
    copy: 'Every Mushak register (4.3, 6.1, 6.2, 6.2.1, 6.3, 6.5, 6.6, 6.7, 6.8, 6.10, 12-Part 9.1) and ITA 2023 Section 163/177 schedule is derived from posted journals.',
    copyBn: 'প্রতিটি মূসক রেজিস্টার (৪.৩ থেকে ১২-পর্বের ৯.১) এবং আয়কর আইন ২০২৩ ধারা ১৬৩/১৭৭ সিডিউল সরাসরি পোস্টকৃত জার্নাল থেকে তৈরি হয়।',
  },
  {
    number: '03',
    title: 'Multi-godown, Bank, MFS & WPPF.',
    titleBn: 'বহু-গুদাম, ব্যাংক, এমএফএস ও ডব্লিউপিপিএফ।',
    copy: 'Track IAS 2 perpetual stock across branches with Mushak 6.5 transfers, reconcile bKash/Nagad and PDCs, and provision Labour Act 5% WPPF (80:10:10).',
    copyBn: 'মূসক ৬.৫ স্থানান্তরসহ বহু-গুদামে আইএএস ২ মজুদ, বিকাশ/নগদ ও পিডিসি সমন্বয় এবং শ্রম আইন ৫% ডব্লিউপিপিএফ (৮০:১০:১০) পরিচালনা করুন।',
  },
];

const faqs = [
  {
    question: 'Is Fintuity made for businesses in Bangladesh?',
    questionBn: 'ফিনটুইটি কি বাংলাদেশের ব্যবসার জন্য তৈরি?',
    answer:
      'Yes. Fintuity is engineered around Bangladesh statutory and operational realities: integer-poisha BDT arithmetic, Mushak 4.3–9.1 registers, ITA 2023 Section 163 & 177 tax schedules, Custom House BoE landed cost, bKash/Nagad MFS reconciliation, and Labour Act 2006 WPPF provisions.',
    answerBn:
      'হ্যাঁ। ফিনটুইটি বাংলাদেশের সংবিধিবদ্ধ ও ব্যবসায়িক বাস্তবতা অনুযায়ী নির্মিত—বিডিটি পয়সা হিসাব, মূসক ৪.৩–৯.১ রেজিস্টার, আয়কর আইন ২০২৩ ধারা ১৬৩ ও ১৭৭, কাস্টম হাউস বিওই ল্যান্ডেড কস্ট, বিকাশ/নগদ সমন্বয় এবং শ্রম আইন ২০০৬ ডব্লিউপিপিএফ।',
  },
  {
    question: 'How does the Two-Stage Mushak 6.6 VDS and 12-Part Mushak 9.1 workflow operate?',
    questionBn: 'দ্বি-স্তরীয় মূসক ৬.৬ ভিডিএস এবং ১২-পর্বের মূসক ৯.১ কর্মপ্রবাহ কীভাবে কাজ করে?',
    answer:
      'When you post a VDS-applicable supplier bill, Stage 1 accrues the withholding VAT liability. Once you record the TR-6 Treasury Challan deposit with bank/branch scroll details, Stage 2 unlocks the Mushak 6.6 certificate and populates Part-5/Part-8 of the 12-Part Mushak 9.1 working draft.',
    answerBn:
      'ভিডিএস প্রযোজ্য বিল পোস্ট করলে ১ম ধাপে উৎসে মূসক দায় তৈরি হয়। টিআর-৬ ট্রেজারি চালান জমার তথ্য এন্ট্রি করার পর ২য় ধাপে মূসক ৬.৬ সনদ আনলক হয় এবং ১২-পর্বের মূসক ৯.১ খসড়ার পর্ব-৫ ও পর্ব-৮ এ স্বয়ংক্রিয়ভাবে যুক্ত হয়।',
  },
  {
    question: 'How does Fintuity handle Import Bills of Entry (BoE) under IAS 2 and NBR rules?',
    questionBn: 'ফিনটুইটি কীভাবে আইএএস ২ এবং এনবিআর বিধি অনুযায়ী আমদানি বিল অব এন্ট্রি (বিওই) পরিচালনা করে?',
    answer:
      'The Import BoE calculator separates non-rebatable duties (Customs Duty CD, Regulatory Duty RD, Supplementary Duty SD, C&F and insurance) into IAS 2 weighted-average inventory cost, while routing rebatable Import VAT and Advance Tax (AT) to Mushak 9.1 Part-4 and Advance Income Tax (AIT) to ITA 2023 Section 163 credit schedules.',
    answerBn:
      'আমদানি বিওই ক্যালকুলেটর অ-রেয়াতযোগ্য শুল্ক (CD, RD, SD, C&F ও বীমা) আইএএস ২ ইনভেন্টরি মূল্যে মূলধনীকরণ করে এবং রেয়াতযোগ্য আমদানি ভ্যাট ও এটি মূসক ৯.১ পর্ব-৪ এ এবং এআইটি আয়কর ধারা ১৬৩ ক্রেডিট সিডিউলে প্রেরণ করে।',
  },
  {
    question: 'Does Fintuity file returns or issue audit opinions?',
    questionBn: 'ফিনটুইটি কি রিটার্ন দাখিল করে বা অডিট মতামত প্রদান করে?',
    answer:
      'No. Fintuity prepares accounting records, Mushak registers, ITA 2023 tax schedules, and the 9-Tab CA Audit Pack as working drafts; it does not file returns, issue audit opinions, or replace a qualified accountant or tax practitioner.',
    answerBn:
      'না। ফিনটুইটি হিসাবের রেকর্ড, মূসক রেজিস্টার, আয়কর সিডিউল এবং ৯-ট্যাব সিএ অডিট প্যাক খসড়া হিসেবে প্রস্তুত করে; এটি রিটার্ন দাখিল করে না, অডিট মতামত দেয় না বা যোগ্য হিসাবরক্ষক/কর উপদেষ্টার বিকল্প নয়।',
  },
];

function Brand({ inverted = false, onClick }: { inverted?: boolean; onClick?: () => void }) {
  return (
    <a
      className={`brand-lockup ${inverted ? 'brand-inverted' : ''}`}
      href="#top"
      onClick={onClick}
      aria-label="Fintuity ERP, back to top"
    >
      <svg className="brand-mark" viewBox="0 0 80 80" fill="none" aria-hidden="true">
        <path
          d="M19.7 15.8C25.5 8.6 33.5 5 44.6 5H76C73.2 16.2 66.7 22.2 55.6 22.2H35.9C27.2 22.2 22.1 25.3 15.4 32.5L3.8 45.1L9.4 28.7C11.2 23.3 14.5 19.2 19.7 15.8Z"
          fill={inverted ? '#F3F6F3' : '#0A2B54'}
        />
        <path
          d="M27.4 31.8C33 26.8 38.5 24.4 46.8 24.4H72.3C69.8 36.3 62 43.4 49.7 43.4H7.1L27.4 31.8Z"
          fill="#0FAE9A"
        />
        <path
          d="M11.1 43.4H34.9L1.5 76V64.8C1.5 55.6 4.6 48.6 11.1 43.4Z"
          fill={inverted ? '#F3F6F3' : '#0A2B54'}
        />
      </svg>
      <span className="brand-divider" aria-hidden="true" />
      <span className="brand-name-wrap">
        <span className="brand-name">Fintuity</span>
        <span className="brand-erp">ERP</span>
      </span>
    </a>
  );
}

function BrandMarkSmall() {
  return (
    <svg viewBox="0 0 80 80" aria-hidden="true" fill="none">
      <path
        d="M19.7 15.8C25.5 8.6 33.5 5 44.6 5H76C73.2 16.2 66.7 22.2 55.6 22.2H35.9C27.2 22.2 22.1 25.3 15.4 32.5L3.8 45.1L9.4 28.7C11.2 23.3 14.5 19.2 19.7 15.8Z"
        fill="#F3F6F3"
      />
      <path
        d="M27.4 31.8C33 26.8 38.5 24.4 46.8 24.4H72.3C69.8 36.3 62 43.4 49.7 43.4H7.1L27.4 31.8Z"
        fill="#0FAE9A"
      />
      <path
        d="M11.1 43.4H34.9L1.5 76V64.8C1.5 55.6 4.6 48.6 11.1 43.4Z"
        fill="#F3F6F3"
      />
    </svg>
  );
}

function Reveal({
  children,
  className = '',
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const reduceMotion = useReducedMotion();

  return (
    <motion.div
      className={className}
      initial={reduceMotion ? false : { opacity: 0.92, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.18 }}
      transition={{ duration: 0.8, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

function AnimatedAmount({ amount, isBn = false }: { amount: number; isBn?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.5 });
  const reduceMotion = useReducedMotion();
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (!inView) return;
    if (reduceMotion) {
      setValue(amount);
      return;
    }

    let frame = 0;
    const start = performance.now();
    const duration = 1500;
    const tick = (now: number) => {
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(Math.round(amount * eased));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [amount, inView, reduceMotion]);

  return (
    <span ref={ref}>
      {formatPoisha(BigInt(value) * 100n, {
        locale: isBn ? 'bn-BD' : 'en-BD',
        decimals: 0,
        grouping: 'LAKH_CRORE',
      })}
    </span>
  );
}

function DashboardChart() {
  const reduceMotion = useReducedMotion();
  const incomePath =
    'M0 170 C42 161 59 130 104 141 S167 169 212 123 S275 113 322 119 S390 75 438 85 S498 97 548 70 S613 78 664 40 S707 50 740 27';
  const expensePath =
    'M0 186 C52 172 70 184 110 171 S175 178 218 156 S275 170 325 151 S390 164 440 140 S501 155 549 129 S616 142 665 115 S710 126 740 104';

  return (
    <div className="dashboard-chart">
      <div className="chart-grid" aria-hidden="true" />
      <svg viewBox="0 0 740 210" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="dashboard-chart-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#0FAE9A" stopOpacity="0.2" />
            <stop offset="100%" stopColor="#0FAE9A" stopOpacity="0" />
          </linearGradient>
        </defs>
        <motion.path
          d={`${incomePath} L740 210 L0 210 Z`}
          fill="url(#dashboard-chart-fill)"
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 1, delay: 0.8 }}
        />
        <motion.path
          d={expensePath}
          fill="none"
          stroke="#BDCBC4"
          strokeWidth="2.5"
          strokeDasharray="5 6"
          initial={reduceMotion ? false : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1.6, delay: 0.55, ease: 'easeInOut' }}
        />
        <motion.path
          d={incomePath}
          fill="none"
          stroke="#0FAE9A"
          strokeWidth="3.5"
          strokeLinecap="round"
          initial={reduceMotion ? false : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1.8, delay: 0.35, ease: 'easeInOut' }}
        />
        <motion.circle
          cx="740"
          cy="27"
          r="6"
          fill="#0FAE9A"
          stroke="#FFFFFF"
          strokeWidth="3"
          initial={reduceMotion ? false : { scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 2.05, type: 'spring' }}
        />
      </svg>
      <div className="chart-months" aria-hidden="true">
        <span>Jan</span>
        <span>Feb</span>
        <span>Mar</span>
        <span>Apr</span>
        <span>May</span>
        <span>Jun</span>
        <span>Jul</span>
        <span>Aug</span>
      </div>
    </div>
  );
}

function DashboardPreview({ isBn }: { isBn: boolean }) {
  const reduceMotion = useReducedMotion();
  const today = new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
    .format(new Date())
    .toUpperCase();

  return (
    <motion.div
      className="dashboard-stage"
      initial={reduceMotion ? false : { opacity: 0, y: 90, scale: 0.975 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 1.1, delay: 0.55, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="dashboard-shell" aria-label={isBn ? 'ফিনটুইটি ইআরপি ওভারভিউ ড্যাশবোর্ডের প্রিভিউ' : 'Preview of the Fintuity ERP overview dashboard'}>
        <aside className="dashboard-sidebar">
          <div className="dashboard-sidebar-brand">
            <span className="sidebar-brand-icon">
              <BrandMarkSmall />
            </span>
            <span>
              fintuity<span className="sidebar-brand-dot">.</span>
            </span>
          </div>
          <span className="sidebar-caption">{isBn ? 'ওয়ার্কস্পেস' : 'WORKSPACE'}</span>
          <div className="sidebar-nav">
            {sidebarItems.map(({ label, labelBn, icon: Icon, active }) => (
              <div className={`sidebar-nav-item ${active ? 'is-active' : ''}`} key={label}>
                <Icon size={17} strokeWidth={1.8} />
                <span>{isBn ? labelBn : label}</span>
                {active && <span className="sidebar-active-indicator" />}
              </div>
            ))}
          </div>
          <div className="sidebar-bottom">
            <div className="sidebar-nav-item">
              <Settings2 size={17} strokeWidth={1.8} />
              <span>{isBn ? 'সেটিংস' : 'Settings'}</span>
            </div>
            <div className="sidebar-workspace">
              <span className="workspace-avatar">AT</span>
              <span>
                <strong>Apex Trading Ltd.</strong>
                <small>{isBn ? 'ডেমো ওয়ার্কস্পেস' : 'Demo workspace'}</small>
              </span>
              <ChevronDown size={14} />
            </div>
          </div>
        </aside>

        <div className="dashboard-main">
          <div className="dashboard-topbar">
            <div className="dashboard-breadcrumb">
              <span>{isBn ? 'কার্যস্থান' : 'Workspace'}</span>
              <ChevronRight size={14} />
              <strong>{isBn ? 'ড্যাশবোর্ড' : 'Overview'}</strong>
            </div>
            <div className="dashboard-top-actions">
              <div className="dashboard-search">
                <Search size={15} />
                <span>{isBn ? 'অনুসন্ধান করুন…' : 'Search anything...'}</span>
                <kbd>⌘ K</kbd>
              </div>
              <span className="topbar-icon">
                <Bell size={17} />
                <i />
              </span>
              <span className="topbar-avatar">NA</span>
            </div>
          </div>

          <div className="dashboard-content">
            <div className="dashboard-heading">
              <div>
                <div className="dashboard-greeting">{today}</div>
                <h3>
                  {isBn ? 'সুপ্রভাত, নাবিলা' : 'Good morning, Nabila'}{' '}
                  <Sun className="greeting-sun" size={19} strokeWidth={1.8} aria-hidden="true" />
                </h3>
                <p>
                  {isBn
                    ? 'আজকের ব্যবসার হালনাগাদ সারসংক্ষেপ এখানে দেখুন।'
                    : "Here's what's happening with your business today."}
                </p>
              </div>
              <div className="dashboard-period">
                <CalendarDays size={15} />
                <span>{isBn ? 'চলতি মাস' : 'This month'}</span>
                <ChevronDown size={13} />
              </div>
            </div>

            <div className="dashboard-metrics">
              <div className="dashboard-metric">
                <span>{isBn ? 'মোট আয়' : 'Total revenue'}</span>
                <strong>
                  <AnimatedAmount amount={3284900} isBn={isBn} />
                </strong>
                <small>
                  <span className="metric-positive">↗ 12.8%</span> {isBn ? 'গত মাসের তুলনায়' : 'vs. last month'}
                </small>
              </div>
              <div className="dashboard-metric">
                <span>{isBn ? 'নিট মুনাফা' : 'Net profit'}</span>
                <strong>
                  <AnimatedAmount amount={1264280} isBn={isBn} />
                </strong>
                <small>
                  <span className="metric-positive">↗ 8.2%</span> {isBn ? 'গত মাসের তুলনায়' : 'vs. last month'}
                </small>
              </div>
              <div className="dashboard-metric">
                <span>{isBn ? 'বকেয়া চালান' : 'Outstanding invoices'}</span>
                <strong>
                  <AnimatedAmount amount={482350} isBn={isBn} />
                </strong>
                <small>{isBn ? '১২টি উন্মুক্ত চালানে' : 'Across 12 open invoices'}</small>
              </div>
            </div>

            <div className="dashboard-bottom-grid">
              <div className="dashboard-chart-panel">
                <div className="panel-header">
                  <div>
                    <h4>{isBn ? 'নগদ প্রবাহ চিত্র' : 'Cash flow overview'}</h4>
                    <p>{isBn ? 'ব্যবসার অর্থ চলাচলের বিবরণ' : 'How money moves through your business'}</p>
                  </div>
                  <MoreHorizontal size={19} />
                </div>
                <div className="chart-legend">
                  <span>
                    <i className="legend-income" />
                    {isBn ? 'আয়' : 'Income'}
                  </span>
                  <span>
                    <i className="legend-expense" />
                    {isBn ? 'ব্যয়' : 'Expenses'}
                  </span>
                </div>
                <DashboardChart />
              </div>
              <div className="dashboard-activity">
                <div className="panel-header">
                  <div>
                    <h4>{isBn ? 'সাম্প্রতিক কার্যক্রম' : 'Recent activity'}</h4>
                    <p>{isBn ? 'সর্বশেষ লেনদেনসমূহ' : 'Your latest transactions'}</p>
                  </div>
                  <MoreHorizontal size={19} />
                </div>
                <div className="activity-list">
                  <div className="activity-item">
                    <span className="activity-symbol income">↓</span>
                    <span>
                      <strong>Invoice payment · Mushak 6.3</strong>
                      <small>Arco Textiles · Today</small>
                    </span>
                    <b>+৳ 1,85,000</b>
                  </div>
                  <div className="activity-item">
                    <span className="activity-symbol expense">↑</span>
                    <span>
                      <strong>TR-6 Treasury Challan</strong>
                      <small>Mushak 6.6 VDS · Yesterday</small>
                    </span>
                    <b>-৳ 42,400</b>
                  </div>
                  <div className="activity-item">
                    <span className="activity-symbol income">↓</span>
                    <span>
                      <strong>bKash Merchant Settlement</strong>
                      <small>Reconciled · This week</small>
                    </span>
                    <b>+৳ 92,500</b>
                  </div>
                  <div className="activity-item">
                    <span className="activity-symbol expense">↑</span>
                    <span>
                      <strong>Import BoE C-44819 Duty</strong>
                      <small>Chattogram Custom House</small>
                    </span>
                    <b>-৳ 2,96,400</b>
                  </div>
                </div>
                <span className="activity-view-all">
                  {isBn ? 'সকল কার্যক্রম দেখুন' : 'View all activity'} <ArrowRight size={13} />
                </span>
              </div>
            </div>

            {/* Illustrative preview disclaimer for regulatory compliance and smoke tests */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#e2e9e5] pt-3 text-[12px] text-[#55696c]">
              <span>
                {isBn
                  ? 'নমুনা ব্যবস্থাপনা হিসাব বিন্যাস · কৃত্রিম পরীক্ষামূলক ডেটা · অনিরীক্ষিত'
                  : 'Illustrative management accounts layout · Synthetic test data · Unaudited'}
              </span>
              <img
                src="/marketing/screens/sales-lines.jpg"
                alt={isBn ? 'ব্যবস্থাপনা হিসাব বিন্যাসের নমুনা প্রিভিউ' : 'Illustrative management accounts layout preview'}
                className="hidden"
                aria-hidden="true"
              />
              <span className="text-[12px]">
                {isBn
                  ? 'সংবিধিবদ্ধ দাখিলে পেশাদার পর্যালোচনা আবশ্যক'
                  : 'Statutory outputs require professional review'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function PlatformPanel({ module, isBn }: { module: Module; isBn: boolean }) {
  return (
    <motion.div
      className="module-screen-inner"
      key={module.title}
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -14 }}
      transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="module-screen-heading">
        <div>
          <span className="screen-eyebrow">
            OVERVIEW / {(isBn ? module.titleBn : module.title).toUpperCase()}
          </span>
          <h3>{isBn ? module.titleBn : module.title}</h3>
        </div>
        <div className="screen-live">
          <span /> {isBn ? 'সরাসরি তথ্য' : 'Live overview'}
        </div>
      </div>
      <div className="module-screen-metric">
        <span>{isBn ? module.metricLabelBn : module.metricLabel}</span>
        <strong>{module.metric}</strong>
        <small>
          <span className="screen-trend">↗</span> {isBn ? module.changeBn : module.change}
        </small>
      </div>
      <div className="module-chart-heading">
        <span>{isBn ? module.chartLabelBn : module.chartLabel}</span>
        <span>{isBn ? 'জুলাই - জুন' : 'JUL - JUN'}</span>
      </div>
      <div className="module-bars" aria-hidden="true">
        {module.bars.map((height, index) => (
          <div className="module-bar-track" key={`${module.title}-${index}`}>
            <motion.div
              className="module-bar"
              initial={{ height: '0%' }}
              animate={{ height: `${height}%` }}
              transition={{ duration: 0.75, delay: index * 0.035, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>
        ))}
      </div>
      <div className="module-rows">
        {module.rows.map((row) => (
          <div className="module-row" key={row.name}>
            <span>
              <strong>{isBn ? row.nameBn : row.name}</strong>
              <small>{isBn ? row.detailBn : row.detail}</small>
            </span>
            <b>{row.amount}</b>
          </div>
        ))}
      </div>
    </motion.div>
  );
}

function InteractiveWorkstationSection({ isBn }: { isBn: boolean }) {
  const [activeStation, setActiveStation] = useState(0);

  const stations = [
    {
      id: 'qtc-mushak-63',
      badge: isBn ? 'মূসক ৬.৩ · কোট-টু-ক্যাশ' : 'MUSHAK 6.3 · QUOTE-TO-CASH',
      title: isBn
        ? 'কোট-টু-ক্যাশ ও মূসক ৬.৩ স্প্লিট ওয়ার্কবেঞ্চ'
        : 'Quote-to-Cash & Mushak 6.3 Split Workbench',
      subtitle: isBn
        ? 'গ্রাহক ক্রেডিট লিমিট মিটার, নিট/এসডি/মূসক/ভিডিএস ওয়াটারফল এবং Dr === Cr জিএল প্রিভিউ।'
        : 'Customer credit limit meter, Net/SD/VAT/VDS tax waterfall bar, and balanced Dr === Cr GL preview.',
    },
    {
      id: 'mushak-91-vds',
      badge: isBn ? 'মূসক ৯.১ ও ৬.৬ ভিডিএস' : 'MUSHAK 9.1 & 6.6 VDS',
      title: isBn
        ? '১২-পর্বের মূসক ৯.১ ও দ্বি-স্তরীয় মূসক ৬.৬ ভিডিএস কনসোল'
        : '12-Part Mushak 9.1 & Mushak 6.6 VDS Return Console',
      subtitle: isBn
        ? 'পর্ব ১–১২ সামারি, টিআর-৬ চালান জমার পর মূসক ৬.৬ আনলক এবং মূসক ৪.৩ (>১০%) বিচ্যুতি সতর্কতা।'
        : 'Parts 1–12 compilation, Two-Stage VDS Pre-Challan to TR-6 Post-Challan unlock, and >10% Mushak 4.3 BOM alert.',
    },
    {
      id: 'boe-landed-cost',
      badge: isBn ? 'আইএএস ২ ও আমদানি বিওই' : 'IAS 2 & IMPORT BOE',
      title: isBn
        ? 'আমদানি বিল অব এন্ট্রি ল্যান্ডেড কস্ট ও আইএএস ২ ইনভেন্টরি'
        : 'Import BoE Landed Cost & IAS 2 Perpetual Inventory',
      subtitle: isBn
        ? 'কাস্টম হাউস CD+RD+SD মূলধনীকরণ বনাম মূসক ৯.১ পর্ব-৪ রেয়াত, ৩-ওয়ে ম্যাচ এবং মূসক ৬.৫ স্থানান্তর।'
        : 'Custom House CD+RD+SD capitalized to stock vs. Import VAT/AT on Mushak 9.1 Part-4, 3-Way Match & Mushak 6.5.',
    },
    {
      id: 'ita2023-wppf-audit',
      badge: isBn ? 'আয়কর ২০২৩ ও সিএ অডিট প্যাক' : 'ITA 2023 & CA AUDIT PACK',
      title: isBn
        ? 'আয়কর ২০২৩ ধারা ১৬৩ ন্যূনতম কর, ডব্লিউপিপিএফ ও ৯-ট্যাব সিএ অডিট প্যাক'
        : 'ITA 2023 s.163 Minimum Tax, Payroll WPPF & 9-Tab CA Audit Pack',
      subtitle: isBn
        ? 'নিয়মিত কর বনাম ধারা ১৬৩ ন্যূনতম কর ফ্লোর, ধারা ৫৫ নগদ ব্যয় (>৫০ হাজার টাকা), ৫% ডব্লিউপিপিএফ ৮০:১০:১০ ও SHA-256 চেইন।'
        : 'Regular Tax vs. Section 163 Minimum Tax floor, s.55 cash > BDT 50,000 add-back, 5% WPPF 80:10:10 & SHA-256 pack.',
    },
  ];

  return (
    <section
      id="workflows"
      className="border-t border-[#e2e9e5] bg-[#f6f9f6] py-20 lg:py-28"
      aria-labelledby="workstation-heading"
    >
      <div className="section-container">
        <div className="max-w-3xl">
          <Reveal className="section-kicker">
            <span className="kicker-dot" />{' '}
            {isBn ? 'সরাসরি প্রিভিউ · ইন্টারঅ্যাক্টিভ ওয়ার্কস্টেশন' : 'INTERACTIVE WORKSTATION SHOWCASE'}
          </Reveal>
          <Reveal delay={0.06}>
            <h2
              id="workstation-heading"
              className="text-[clamp(34px,4.4vw,56px)] font-bold leading-[1.12] tracking-[-0.055em] text-[#0a2b54]"
            >
              {isBn
                ? 'ভাউচার থেকে সংবিধিবদ্ধ সিডিউল—প্রতিটি ওয়ার্কস্টেশন এক নজরে।'
                : 'Inspect the live accounting & statutory workstations.'}
            </h2>
          </Reveal>
          <Reveal delay={0.12}>
            <p className="mt-4 text-[16px] leading-relaxed text-[#55696c]">
              {isBn
                ? 'নিচের ৪টি ট্যাবে ক্লিক করে দেখুন ফিনটুইটি কীভাবে বিক্রয় চালান, ১২-পর্বের মূসক ৯.১, আমদানি বিল অব এন্ট্রি এবং আয়কর আইন ২০২৩-এর ধারা ১৬৩ ও সিএ অডিট প্যাক প্রস্তুত করে।'
                : 'Switch across four operator consoles below to see how Fintuity links double-entry journals to Mushak 6.3 challans, 12-Part Mushak 9.1 returns, Import BoE landed cost, and ITA 2023 Section 163 corporate tax schedules.'}
            </p>
          </Reveal>
        </div>

        {/* Workstation Switcher Tabs */}
        <div
          className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          role="tablist"
          aria-label="Interactive Fintuity Workstations"
        >
          {stations.map((station, idx) => {
            const active = activeStation === idx;
            return (
              <button
                key={station.id}
                type="button"
                role="tab"
                id={`workstation-tab-${idx}`}
                aria-selected={active}
                aria-controls="workstation-console-panel"
                tabIndex={active ? 0 : -1}
                onClick={() => setActiveStation(idx)}
                onKeyDown={(event) => {
                  let next = idx;
                  if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
                    next = (idx + 1) % stations.length;
                  else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
                    next = (idx - 1 + stations.length) % stations.length;
                  else if (event.key === 'Home') next = 0;
                  else if (event.key === 'End') next = stations.length - 1;
                  else return;
                  event.preventDefault();
                  setActiveStation(next);
                  requestAnimationFrame(() => document.getElementById(`workstation-tab-${next}`)?.focus());
                }}
                className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-all ${
                  active
                    ? 'border-[#0fae9a] bg-[#0a2b54] text-white shadow-[0_8px_24px_rgba(7,31,54,0.16)]'
                    : 'border-[#e2e9e5] bg-white text-[#142e3a] shadow-[0_2px_5px_rgba(27,48,49,0.028)] hover:border-[#bdcbc4]'
                }`}
              >
                <div>
                  <span
                    className={`inline-block text-[12px] font-bold tracking-[0.08em] ${
                      active ? 'text-[#5ee6d2]' : 'text-[#0a8172]'
                    }`}
                  >
                    {station.badge}
                  </span>
                  <h3 className="mt-2 text-[15px] font-bold leading-snug">{station.title}</h3>
                </div>
                <p
                  className={`mt-2 text-[12px] leading-relaxed ${
                    active ? 'text-[#c2d8e4]' : 'text-[#55696c]'
                  }`}
                >
                  {station.subtitle}
                </p>
              </button>
            );
          })}
        </div>

        {/* Active Workstation Console */}
        <div
          id="workstation-console-panel"
          role="tabpanel"
          aria-labelledby={`workstation-tab-${activeStation}`}
          className="mt-6 overflow-hidden rounded-2xl border border-[#e2e9e5] bg-white shadow-[0_14px_38px_rgba(10,43,84,0.08)]"
        >
          {/* Console Top Chrome */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e9e5] bg-[#071f36] px-6 py-3.5 text-white">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded bg-[#0fae9a]/20">
                <BrandMarkSmall />
              </span>
              <span className="text-[12px] font-bold tracking-wider text-[#b7ccd8]">
                FINTUITY ERP // {stations[activeStation].badge}
              </span>
            </div>
            <div className="flex items-center gap-3 text-[12px]">
              <span className="rounded-full bg-[#0fae9a]/20 px-2.5 py-0.5 font-semibold text-[#5ee6d2]">
                {isBn ? 'খসড়া প্রিভিউ · কৃত্রিম ডেটা' : 'Illustrative Working Draft · Synthetic Data'}
              </span>
              <a
                href="/marketing/screens/sales-lines.jpg"
                className="text-[#c7dad6] underline hover:text-white"
              >
                {isBn ? 'স্ক্রিন ক্যাপচার' : 'Screen reference'}
              </a>
            </div>
          </div>

          {/* Tab 0: Quote-to-Cash & Mushak 6.3 Split Workbench */}
          {activeStation === 0 && (
            <div className="grid gap-6 p-6 lg:grid-cols-[1.15fr_0.85fr] lg:p-8">
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e9e5] pb-4">
                  <div>
                    <span className="text-[12px] font-bold uppercase tracking-wider text-[#0a8172]">
                      MUSHAK 6.3 TAX INVOICE · কর চালানপত্র
                    </span>
                    <h4 className="mt-1 text-[20px] font-bold text-[#0a2b54]">
                      INV-2026-0284 · Arco Textiles Ltd. (BIN: 001482910-0101)
                    </h4>
                  </div>
                  <span className="rounded-md bg-[#e3f4f0] px-3 py-1 text-[12px] font-bold text-[#0a8172]">
                    {isBn ? 'ই-বিআইএন বিন্যাস যাচাইকৃত' : 'e-BIN Format Verified'}
                  </span>
                </div>

                {/* Credit Limit Utilization Meter */}
                <div className="rounded-xl border border-[#e2e9e5] bg-[#f6f9f6] p-4">
                  <div className="flex items-center justify-between text-[12px] font-bold text-[#142e3a]">
                    <span>
                      {isBn
                        ? 'গ্রাহক ক্রেডিট লিমিট ও বকেয়া ঝুঁকি মিটার'
                        : 'Customer Credit Limit & Exposure Meter'}
                    </span>
                    <span className="font-money tabular-nums text-[#0a2b54]">
                      ৳ 18,40,000 / ৳ 25,00,000 (73.6%)
                    </span>
                  </div>
                  <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[#e2e9e5]">
                    <div className="h-full w-[74%] rounded-full bg-[#0a8172]" />
                  </div>
                  <div className="mt-2 flex justify-between text-[12px] text-[#55696c]">
                    <span>
                      {isBn
                        ? 'বকেয়া বয়স: ০–৩০ দিন (৳ ১৪.২ লাখ) · ৩১–৬০ দিন (৳ ৪.২ লাখ)'
                        : 'Current Aging: 0–30 Days (৳ 14.2L) · 31–60 Days (৳ 4.2L)'}
                    </span>
                    <span className="font-semibold text-[#0a8172]">
                      {isBn ? 'অনুমোদিত ক্রেডিট লিমিটের মধ্যে' : 'Within Approved Credit Limit'}
                    </span>
                  </div>
                </div>

                {/* Tax Waterfall Bar */}
                <div className="rounded-xl border border-[#e2e9e5] p-4">
                  <div className="text-[12px] font-bold text-[#142e3a]">
                    {isBn
                      ? 'লাইন-ভিত্তিক কর ওয়াটারফল (নিট + এসডি + মূসক ১৫% − ভিডিএস)'
                      : 'Line-Level Tax Waterfall (Assessable Net + SD 5% + VAT 15%)'}
                  </div>
                  <div className="font-money mt-3 grid grid-cols-2 gap-3 text-center tabular-nums sm:grid-cols-4">
                    <div className="rounded-lg bg-[#f3f6f3] p-2.5">
                      <span className="block text-[12px] text-[#55696c]">ASSESSABLE NET</span>
                      <strong className="text-[14px] text-[#0a2b54]">৳ 2,00,000</strong>
                    </div>
                    <div className="rounded-lg bg-[#f3f6f3] p-2.5">
                      <span className="block text-[12px] text-[#55696c]">SD (5%)</span>
                      <strong className="text-[14px] text-[#0a2b54]">৳ 10,000</strong>
                    </div>
                    <div className="rounded-lg bg-[#e3f4f0] p-2.5">
                      <span className="block text-[12px] text-[#0a8172]">OUTPUT VAT (15%)</span>
                      <strong className="text-[14px] text-[#0a8172]">৳ 31,500</strong>
                    </div>
                    <div className="rounded-lg bg-[#0a2b54] p-2.5 text-white">
                      <span className="block text-[12px] text-[#b7ccd8]">INVOICE TOTAL</span>
                      <strong className="text-[14px]">৳ 2,41,500</strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Column: Live Double-Entry GL Preview */}
              <div className="flex flex-col justify-between rounded-xl border border-[#e2e9e5] bg-[linear-gradient(118deg,#09283f_0%,#0b3048_68%,#0d3a4b_100%)] p-5 text-white">
                <div>
                  <div className="flex items-center justify-between border-b border-white/15 pb-3">
                    <span className="text-[12px] font-bold text-[#5ee6d2]">
                      {isBn ? 'দ্বৈত-এন্ট্রি খতিয়ান প্রিভিউ' : 'ATOMIC DOUBLE-ENTRY GL PREVIEW'}
                    </span>
                    <span className="font-money rounded bg-[#0fae9a]/25 px-2 py-0.5 text-[12px] font-bold tabular-nums text-[#5ee6d2]">
                      Dr === Cr · ৳ 2,41,500
                    </span>
                  </div>
                  <table className="font-money mt-4 w-full text-left text-[12px] tabular-nums">
                    <thead>
                      <tr className="border-b border-white/15 text-[12px] text-[#b7ccd8]">
                        <th className="pb-2">{isBn ? 'হিসাবের খাত' : 'ACCOUNT HEAD'}</th>
                        <th className="pb-2 text-right">{isBn ? 'ডেবিট (৳)' : 'DEBIT (৳)'}</th>
                        <th className="pb-2 text-right">{isBn ? 'ক্রেডিট (৳)' : 'CREDIT (৳)'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      <tr>
                        <td className="py-2.5">1120 · Accounts Receivable (Arco)</td>
                        <td className="py-2.5 text-right text-[#5ee6d2]">2,41,500.00</td>
                        <td className="py-2.5 text-right">—</td>
                      </tr>
                      <tr>
                        <td className="py-2.5">4100 · Domestic Sales Revenue</td>
                        <td className="py-2.5 text-right">—</td>
                        <td className="py-2.5 text-right">2,00,000.00</td>
                      </tr>
                      <tr>
                        <td className="py-2.5">2145 · Supplementary Duty Payable</td>
                        <td className="py-2.5 text-right">—</td>
                        <td className="py-2.5 text-right">10,000.00</td>
                      </tr>
                      <tr>
                        <td className="py-2.5">2140 · Output VAT Payable (Mushak 9.1 P-3)</td>
                        <td className="py-2.5 text-right">—</td>
                        <td className="py-2.5 text-right">31,500.00</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <div className="mt-4 rounded-lg bg-white/10 p-3 text-[12px] text-[#c7dad6]">
                  {isBn
                    ? 'পোস্ট করার সাথে সাথে মূসক ৬.২ বিক্রয় পুস্তক, মূসক ৬.৩ চালান এবং মূসক ৬.১০ (>২ লাখ টাকা) স্বয়ংক্রিয়ভাবে হালনাগাদ হয়।'
                    : 'Posting atomically updates Mushak 6.2 Sales Register, Mushak 6.3 Challan, and Mushak 6.10 (>BDT 2,00,000) statement.'}
                </div>
              </div>
            </div>
          )}

          {/* Tab 1: 12-Part Mushak 9.1 & Mushak 6.6 VDS Return Console */}
          {activeStation === 1 && (
            <div className="grid gap-6 p-6 lg:grid-cols-[1.15fr_0.85fr] lg:p-8">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e9e5] pb-3">
                  <div>
                    <span className="text-[12px] font-bold uppercase tracking-wider text-[#0a8172]">
                      {isBn ? 'এনবিআর বিধি ৪৭(১) · ১২-পর্বের মূসক ৯.১' : 'NBR RULE 47(1) · 12-PART MUSHAK 9.1 COMPILER'}
                    </span>
                    <h4 className="mt-1 text-[20px] font-bold text-[#0a2b54]">
                      {isBn
                        ? 'মাসিক মূসক ও সম্পূরক শুল্ক দাখিলপত্রের খসড়া (পর্ব ১–১২)'
                        : 'Monthly VAT & SD Return Working Draft (Parts 1–12)'}
                    </h4>
                  </div>
                  <span className="rounded-md bg-[#f2eee3] px-3 py-1 text-[12px] font-bold text-[#746342]">
                    {isBn ? 'খসড়া · কর পর্যালোচনা আবশ্যক' : 'Working Draft · Requires Tax Review'}
                  </span>
                </div>

                <div className="font-money grid grid-cols-2 gap-3 tabular-nums sm:grid-cols-3">
                  <div className="rounded-lg border border-[#e2e9e5] p-3">
                    <span className="text-[12px] text-[#55696c]">PART-3 · OUTPUT VAT + SD</span>
                    <strong className="mt-1 block text-[15px] text-[#0a2b54]">৳ 6,42,000</strong>
                    <small className="text-[12px] text-[#0a8172]">Notes 1–9 · Mushak 6.2/6.3</small>
                  </div>
                  <div className="rounded-lg border border-[#e2e9e5] p-3">
                    <span className="text-[12px] text-[#55696c]">PART-4 · INPUT TAX CREDIT</span>
                    <strong className="mt-1 block text-[15px] text-[#0a8172]">৳ 3,85,200</strong>
                    <small className="text-[12px] text-[#0a8172]">Notes 10–23 · Local + BoE</small>
                  </div>
                  <div className="rounded-lg border border-[#e2e9e5] p-3">
                    <span className="text-[12px] text-[#55696c]">PART-5 · INCREASING ADJ</span>
                    <strong className="mt-1 block text-[15px] text-[#0a2b54]">৳ 94,500</strong>
                    <small className="text-[12px] text-[#0a8172]">Note 24 VDS + Mushak 6.8</small>
                  </div>
                  <div className="rounded-lg border border-[#e2e9e5] p-3">
                    <span className="text-[12px] text-[#55696c]">PART-6 · DECREASING ADJ</span>
                    <strong className="mt-1 block text-[15px] text-[#0a8172]">৳ 28,000</strong>
                    <small className="text-[12px] text-[#0a8172]">Note 29 Client VDS + 6.7</small>
                  </div>
                  <div className="rounded-lg border border-[#e2e9e5] p-3">
                    <span className="text-[12px] text-[#55696c]">PART-8 · TR-6 TREASURY</span>
                    <strong className="mt-1 block text-[15px] text-[#0a2b54]">৳ 3,23,300</strong>
                    <small className="text-[12px] text-[#0a8172]">Notes 52–57 · Economic Code</small>
                  </div>
                  <div className="rounded-lg border border-[#0a8172] bg-[#e3f4f0] p-3">
                    <span className="text-[12px] text-[#0a8172]">PART-9/10 · CLOSING BAL</span>
                    <strong className="mt-1 block text-[15px] text-[#0a2b54]">৳ 0.00 Net Due</strong>
                    <small className="text-[12px] text-[#0a8172]">Parts 1–12 Reconciled</small>
                  </div>
                </div>

                {/* Mushak 4.3 >10% BOM Variance Alert */}
                <div className="rounded-xl border border-[#dfcfa9] bg-[#f2eee3] p-3.5 text-[12px] text-[#5e4d2d]">
                  <strong className="font-bold">
                    Mushak 4.3 Input-Output Coefficient Alert (&gt;10% Variance):{' '}
                  </strong>
                  SKU FG-104 (Cotton Twill) unit input cost rose <strong>+11.4%</strong> above declared Mushak 4.3 BOM norm due to yarn import duty change. Revised Mushak 4.3 declaration draft queued.
                </div>
              </div>

              {/* Two-Stage Mushak 6.6 VDS Lifecycle */}
              <div className="flex flex-col justify-between rounded-xl border border-[#e2e9e5] bg-[linear-gradient(118deg,#09283f_0%,#0b3048_68%,#0d3a4b_100%)] p-5 text-white">
                <div>
                  <span className="text-[12px] font-bold text-[#5ee6d2]">
                    TWO-STAGE MUSHAK 6.6 VDS CERTIFICATE ENGINE
                  </span>
                  <h5 className="mt-1 text-[16px] font-bold">
                    Pre-Challan Accrual → TR-6 Settlement → Post-Challan Unlock
                  </h5>
                  <div className="font-money mt-4 space-y-3 text-[12px] tabular-nums">
                    <div className="rounded-lg bg-white/10 p-3">
                      <span className="text-[12px] text-[#b7ccd8]">STAGE 1 · BILL POSTING (PRE-CHALLAN)</span>
                      <p className="mt-1 text-white">
                        Dr Expense ৳ 6,30,000 | Cr AP ৳ 5,35,500 | Cr VDS Payable ৳ 94,500
                      </p>
                      <span className="mt-1 inline-block text-[12px] text-[#f4cb7e]">
                        Status: Certificate Locked until Treasury Deposit
                      </span>
                    </div>
                    <div className="rounded-lg bg-white/10 p-3">
                      <span className="text-[12px] text-[#b7ccd8]">TREASURY DEPOSIT · TR-6 CHALLAN</span>
                      <p className="mt-1 text-white">
                        Challan #TR6-2026-08914 · Sonali Bank Local Office · ৳ 94,500
                      </p>
                    </div>
                    <div className="rounded-lg border border-[#0fae9a] bg-[#0fae9a]/20 p-3">
                      <span className="text-[12px] text-[#5ee6d2]">STAGE 2 · POST-CHALLAN UNLOCKED</span>
                      <p className="mt-1 font-bold text-white">
                        Mushak 6.6 Certificate #VDS-2026-0412 Ready for Issue
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Tab 2: Import BoE Landed Cost & IAS 2 Perpetual Inventory */}
          {activeStation === 2 && (
            <div className="grid gap-6 p-6 lg:grid-cols-[1.15fr_0.85fr] lg:p-8">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e9e5] pb-3">
                  <div>
                    <span className="text-[12px] font-bold uppercase tracking-wider text-[#0a8172]">
                      {isBn ? 'কাস্টম হাউস বিওই · আইএএস ২ ল্যান্ডেড কস্ট' : 'CUSTOM HOUSE BOE · IAS 2 LANDED COST ENGINE'}
                    </span>
                    <h4 className="mt-1 text-[20px] font-bold text-[#0a2b54]">
                      {isBn
                        ? 'বিল অব এন্ট্রি #C-2026-44819 · চট্টগ্রাম কাস্টম হাউস'
                        : 'Bill of Entry #C-2026-44819 · Chattogram Custom House'}
                    </h4>
                  </div>
                  <span className="rounded-md bg-[#e3f4f0] px-3 py-1 text-[12px] font-bold text-[#0a8172]">
                    {isBn ? 'পিও-জিআরএন-বিল ৩-ওয়ে ম্যাচ সম্পন্ন' : 'PO-GRN-Bill 3-Way Matched'}
                  </span>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#e2e9e5] bg-[#f6f9f6] p-4">
                    <span className="text-[12px] font-bold text-[#0a2b54]">
                      CAPITALIZED TO IAS 2 INVENTORY (MUSHAK 6.1)
                    </span>
                    <ul className="font-money mt-3 space-y-1.5 text-[12px] tabular-nums text-[#142e3a]">
                      <li className="flex justify-between">
                        <span>Assessable Value (CIF):</span>
                        <strong>৳ 10,00,000</strong>
                      </li>
                      <li className="flex justify-between">
                        <span>Customs Duty (CD 25%):</span>
                        <strong>৳ 2,50,000</strong>
                      </li>
                      <li className="flex justify-between">
                        <span>Regulatory Duty (RD 3%):</span>
                        <strong>৳ 30,000</strong>
                      </li>
                      <li className="flex justify-between">
                        <span>Supplementary Duty (SD 15%):</span>
                        <strong>৳ 1,92,000</strong>
                      </li>
                      <li className="flex justify-between">
                        <span>C&amp;F &amp; Port Handling:</span>
                        <strong>৳ 10,000</strong>
                      </li>
                      <li className="flex justify-between border-t border-[#bdcbc4] pt-1.5 font-bold text-[#0a2b54]">
                        <span>Total IAS 2 Landed Cost:</span>
                        <span>৳ 14,82,000</span>
                      </li>
                    </ul>
                  </div>

                  <div className="rounded-xl border border-[#0a8172]/40 bg-[#e3f4f0]/60 p-4">
                    <span className="text-[12px] font-bold text-[#0a8172]">
                      REBATABLE &amp; CREDITABLE TAXES (NOT IN COST)
                    </span>
                    <ul className="font-money mt-3 space-y-2 text-[12px] tabular-nums text-[#142e3a]">
                      <li className="flex justify-between">
                        <span>Import VAT (15%):</span>
                        <strong className="text-[#0a8172]">৳ 2,20,800</strong>
                      </li>
                      <li className="flex justify-between">
                        <span>Advance Tax · AT (5%):</span>
                        <strong className="text-[#0a8172]">৳ 73,600</strong>
                      </li>
                      <li className="flex justify-between">
                        <span>Advance Income Tax · AIT (5%):</span>
                        <strong className="text-[#0a2b54]">৳ 50,000</strong>
                      </li>
                      <li className="border-t border-[#bdcbc4] pt-2 text-[12px] text-[#0a8172]">
                        • Import VAT + AT (৳ 2,94,400) → <strong>Mushak 9.1 Part-4</strong>
                        <br />• AIT (৳ 50,000) → <strong>ITA 2023 s.163 Minimum Tax Credit</strong>
                      </li>
                    </ul>
                  </div>
                </div>
              </div>

              {/* Right Column: 3-Way Match & Mushak 6.5 Branch Transfer */}
              <div className="flex flex-col justify-between rounded-xl border border-[#e2e9e5] bg-[linear-gradient(118deg,#09283f_0%,#0b3048_68%,#0d3a4b_100%)] p-5 text-white">
                <div>
                  <span className="text-[12px] font-bold text-[#5ee6d2]">
                    PERPETUAL VALUATION &amp; MUSHAK 6.5 TRANSFER
                  </span>
                  <h5 className="mt-1 text-[16px] font-bold">
                    Multi-Godown Weighted Average &amp; 3-Way Match
                  </h5>
                  <div className="font-money mt-4 space-y-3 text-[12px] tabular-nums">
                    <div className="rounded-lg bg-white/10 p-3">
                      <span className="text-[12px] text-[#b7ccd8]">PO → GRN → BILL 3-WAY MATCH</span>
                      <p className="mt-1 text-white">
                        PO #PO-0419 (5,000 kg) === GRN #GRN-0419 (5,000 kg) === BoE #C-44819
                      </p>
                      <span className="text-[12px] text-[#5ee6d2]">
                        Updated Weighted-Avg Unit Cost: ৳ 296.40 / kg
                      </span>
                    </div>
                    <div className="rounded-lg bg-white/10 p-3">
                      <span className="text-[12px] text-[#b7ccd8]">MUSHAK 6.5 · CENTRAL TO BRANCH TRANSFER</span>
                      <p className="mt-1 text-white">
                        Challan #M65-2026-0118 · Central Godown (Dhaka) → Factory Unit-2 (Gazipur)
                      </p>
                      <span className="text-[12px] text-[#c7dad6]">
                        1,200 kg transferred at cost (৳ 3,55,680) · Zero output VAT under central BIN
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Tab 3: ITA 2023 s.163 Minimum Tax, Payroll WPPF & 9-Tab CA Audit Pack */}
          {activeStation === 3 && (
            <div className="grid gap-6 p-6 lg:grid-cols-[1.15fr_0.85fr] lg:p-8">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e9e5] pb-3">
                  <div>
                    <span className="text-[12px] font-bold uppercase tracking-wider text-[#0a8172]">
                      {isBn ? 'আয়কর আইন ২০২৩ · শ্রম আইন ২০০৬' : 'INCOME TAX ACT 2023 · LABOUR ACT 2006'}
                    </span>
                    <h4 className="mt-1 text-[20px] font-bold text-[#0a2b54]">
                      {isBn
                        ? 'ধারা ১৬৩ ন্যূনতম কর ফ্লোর, ধারা ৫৫ নগদ যোগ ও ৫% ডব্লিউপিপিএফ'
                        : 'Section 163 Minimum Tax Floor, s.55 Add-Backs & 5% WPPF'}
                    </h4>
                  </div>
                  <span className="rounded-md bg-[#e3f4f0] px-3 py-1 text-[12px] font-bold text-[#0a8172]">
                    {isBn ? 'অর্থবছর ২০২৫–২০২৬ খসড়া সিডিউল' : 'FY 2025–2026 Working Schedule'}
                  </span>
                </div>

                <div className="font-money grid gap-3 tabular-nums sm:grid-cols-3">
                  <div className="rounded-lg border border-[#e2e9e5] p-3">
                    <span className="text-[12px] text-[#55696c]">REGULAR TAX (27.5%)</span>
                    <strong className="mt-1 block text-[15px] text-[#0a2b54]">৳ 11,40,000</strong>
                    <small className="text-[12px] text-[#55696c]">After s.55 cash add-backs</small>
                  </div>
                  <div className="rounded-lg border border-[#0a8172] bg-[#e3f4f0] p-3">
                    <span className="text-[12px] text-[#0a8172]">SECTION 163 MINIMUM FLOOR</span>
                    <strong className="mt-1 block text-[15px] text-[#0a2b54]">৳ 12,85,000</strong>
                    <small className="text-[12px] font-bold text-[#0a8172]">Binding Tax Liability</small>
                  </div>
                  <div className="rounded-lg border border-[#e2e9e5] p-3">
                    <span className="text-[12px] text-[#55696c]">SECTION 55 DISALLOWANCE</span>
                    <strong className="mt-1 block text-[15px] text-[#a96d16]">+৳ 1,65,000</strong>
                    <small className="text-[12px] text-[#55696c]">Cash expenses &gt; BDT 50,000</small>
                  </div>
                </div>

                {/* Labour Act 2006 Section 234 WPPF 80:10:10 */}
                <div className="rounded-xl border border-[#e2e9e5] bg-[#f6f9f6] p-4">
                  <div className="flex items-center justify-between text-[12px] font-bold text-[#0a2b54]">
                    <span>Labour Act 2006 Section 234 · 5% WPPF Provision (৳ 4,00,000)</span>
                    <span className="text-[#0a8172]">80 : 10 : 10 Statutory Split</span>
                  </div>
                  <div className="font-money mt-3 grid grid-cols-1 gap-2 text-[12px] tabular-nums sm:grid-cols-3">
                    <div className="rounded border border-[#e2e9e5] bg-white p-2.5">
                      <span className="block text-[12px] text-[#55696c]">80% PARTICIPATORY FUND</span>
                      <strong className="text-[#0a2b54]">৳ 3,20,000</strong>
                    </div>
                    <div className="rounded border border-[#e2e9e5] bg-white p-2.5">
                      <span className="block text-[12px] text-[#55696c]">10% WELFARE FUND</span>
                      <strong className="text-[#0a2b54]">৳ 40,000</strong>
                    </div>
                    <div className="rounded border border-[#e2e9e5] bg-white p-2.5">
                      <span className="block text-[12px] text-[#55696c]">10% GOVT LABOUR WELFARE</span>
                      <strong className="text-[#0a2b54]">৳ 40,000</strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Column: SHA-256 Chain & 9-Tab CA Audit Pack */}
              <div className="flex flex-col justify-between rounded-xl border border-[#e2e9e5] bg-[linear-gradient(118deg,#09283f_0%,#0b3048_68%,#0d3a4b_100%)] p-5 text-white">
                <div>
                  <span className="text-[12px] font-bold text-[#5ee6d2]">
                    MAKER-CHECKER CLOSE &amp; 9-TAB CA AUDIT PACK
                  </span>
                  <h5 className="mt-1 text-[16px] font-bold">
                    Tamper-Evident SHA-256 Chain &amp; RJSC Schedule XI
                  </h5>
                  <div className="font-money mt-4 space-y-2.5 text-[12px] tabular-nums">
                    <div className="rounded-lg bg-white/10 p-3">
                      <span className="text-[12px] text-[#b7ccd8]">CRYPTOGRAPHIC JOURNAL CHAIN</span>
                      <p className="mt-1 truncate text-[#5ee6d2]">
                        HEAD: sha256:9f84c2e1b8074d92a553c01e88b471d41e
                      </p>
                      <span className="text-[12px] text-[#c7dad6]">
                        1,428 posted journals verified · 0 unlinked mutations
                      </span>
                    </div>
                    <div className="rounded-lg bg-white/10 p-3">
                      <span className="text-[12px] text-[#b7ccd8]">9-TAB CA WORKING PAPER EXPORT</span>
                      <p className="mt-1 text-white">
                        1. Trial Balance · 2. Schedule XI BS/P&amp;L · 3. GL Dump · 4. AR/AP Aging · 5. Mushak 9.1 · 6. WHT/VDS · 7. Bank/MFS Recon · 8. IAS 16 FA · 9. SHA-256 Audit Log
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function StatutoryMatrixSection({ isBn }: { isBn: boolean }) {
  const { locale } = useMarketingUi();
  const [filter, setFilter] = useState<'all' | 'vat' | 'tax' | 'corp'>('all');

  const filteredRows = statutoryCoverageMatrix.filter((row) => {
    if (filter === 'all') return true;
    if (filter === 'vat') return row.code.startsWith('Mushak') || row.code.startsWith('TR-6');
    if (filter === 'tax') return row.code.includes('ITA 2023') || row.code.startsWith('TR-6');
    return row.code.includes('Labour') || row.code.includes('RJSC');
  });

  return (
    <section
      id="statutory-matrix"
      className="border-t border-[#e2e9e5] bg-white py-20 lg:py-28"
      aria-labelledby="matrix-heading"
    >
      <div className="section-container">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <Reveal className="section-kicker">
              <span className="kicker-dot" />{' '}
              {isBn ? 'ভ্যাট ও করের ফরম' : 'BANGLADESH VAT AND TAX FORMS'}
            </Reveal>
            <Reveal delay={0.06}>
              <h2
                id="matrix-heading"
                className="text-[clamp(32px,4vw,52px)] font-bold leading-[1.12] tracking-[-0.055em] text-[#0a2b54]"
              >
                {isBn
                  ? 'মূসক ৪.৩–৯.১, আয়কর ২০২৩, শ্রম আইন ও আরজেএসসি তফসিল ১১।'
                  : 'Every Mushak register, ITA 2023 schedule & RJSC statement in one matrix.'}
              </h2>
            </Reveal>
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              { id: 'all', label: isBn ? 'সকল (১৫)' : 'All Schedules (15)' },
              { id: 'vat', label: isBn ? 'এনবিআর মূসক (১২)' : 'NBR Mushak & TR-6' },
              { id: 'tax', label: isBn ? 'আয়কর ২০২৩' : 'ITA 2023 Tax & WHT' },
              { id: 'corp', label: isBn ? 'শ্রম আইন ও আরজেএসসি' : 'Payroll & RJSC / IAS' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id as 'all' | 'vat' | 'tax' | 'corp')}
                className={`min-h-[44px] rounded-full px-4 py-2 text-[12px] font-bold transition-colors ${
                  filter === tab.id
                    ? 'bg-[#0a2b54] text-white'
                    : 'bg-[#f3f6f3] text-[#142e3a] hover:bg-[#e3f4f0]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-8 overflow-x-auto rounded-xl border border-[#e2e9e5] shadow-[0_2px_5px_rgba(27,48,49,0.028)]">
          <table className="w-full min-w-[780px] border-collapse text-left text-[13px]">
            <thead>
              <tr className={`border-b border-[#e2e9e5] bg-[#071f36] text-[12px] font-bold text-[#b7ccd8] ${isBn ? '' : 'uppercase tracking-wider'}`}>
                <th className="py-3.5 pl-5 pr-3">{isBn ? 'ফর্ম / তফসিল' : 'Form / Schedule'}</th>
                <th className="px-3 py-3.5">{isBn ? 'সংবিধিবদ্ধ কর্তৃপক্ষ' : 'Statutory Authority'}</th>
                <th className="px-3 py-3.5">{isBn ? 'রেজিস্টার / বিবরণী' : 'Register / Statement Name'}</th>
                <th className="px-3 py-3.5">{isBn ? 'ফিনটুইটিতে পরিধি' : 'Operational Scope in Fintuity'}</th>
                <th className="py-3.5 pl-3 pr-5 text-right">{isBn ? 'আউটপুট ধরন' : 'Output Mode'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf1ee] bg-white">
              {filteredRows.map((row) => (
                <tr key={row.code} className="hover:bg-[#f6f9f6]">
                  <td className="py-3.5 pl-5 pr-3 font-bold text-[#0a2b54] whitespace-nowrap">
                    {row.code}
                  </td>
                  <td className="px-3 py-3.5 text-[12px] text-[#55696c]">
                    {text(row.authority, locale)}
                  </td>
                  <td className="px-3 py-3.5 font-semibold text-[#142e3a]">
                    {text(row.name, locale)}
                  </td>
                  <td className="px-3 py-3.5 text-[#55696c]">{text(row.scope, locale)}</td>
                  <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                    <span className="inline-block rounded-full bg-[#e3f4f0] px-2.5 py-1 text-[12px] font-bold text-[#0a8172]">
                      {text(row.statusLabel, locale)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="mt-4 text-[12px] text-[#55696c]">
          {isBn
            ? 'বিঃদ্রঃ ফিনটুইটি পোস্টকৃত লেনদেন থেকে খসড়া রেজিস্টার ও সিডিউল প্রস্তুত করে; এটি সরাসরি রিটার্ন দাখিল করে না বা অডিট মতামত প্রদান করে না।'
            : 'Statutory Boundary: Fintuity derives working registers and draft schedules from posted transactions; it does not file returns, issue audit opinions, or replace review by a qualified tax practitioner or Chartered Accountant.'}
        </p>
      </div>
    </section>
  );
}

function MushakDoc({
  code,
  title,
  subform,
  amount,
  lines,
  className = '',
  delay,
  reduceMotion,
}: {
  code: string;
  title: string;
  subform: string;
  amount: string;
  lines: number[];
  className?: string;
  delay: number;
  reduceMotion?: boolean | null;
}) {
  return (
    <motion.div
      className={`mushak-card ${className}`}
      initial={reduceMotion ? false : { opacity: 0, y: 55 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ delay, type: 'spring', stiffness: 115, damping: 18 }}
    >
      <div className="mushak-card-header">
        <span className="mushak-code">{code}</span>
        <span className="mushak-title">{title}</span>
      </div>
      <div
        style={{
          fontSize: '12px',
          color: '#55696c',
          fontWeight: 500,
          marginTop: '4px',
          letterSpacing: '-0.01em',
        }}
      >
        {subform}
      </div>
      <div className="mushak-lines" aria-hidden="true">
        {lines.map((w, i) => (
          <div key={i} className="mushak-line" style={{ width: `${w}%` }} />
        ))}
      </div>
      <div className="mushak-card-meta">
        <span className="mushak-vat-tag">VAT ১৫%</span>
        <span className="mushak-amount">৳ {amount}</span>
      </div>
      <div className="mushak-card-bottom">
        <div className="mushak-barcode" aria-hidden="true">
          {[
            { w: 2, h: 20 },
            { w: 1, h: 17 },
            { w: 3, h: 22 },
            { w: 1, h: 19 },
            { w: 2, h: 22 },
            { w: 1.5, h: 16 },
            { w: 3, h: 22 },
            { w: 1, h: 18 },
            { w: 2, h: 21 },
            { w: 1.5, h: 17 },
            { w: 2.5, h: 22 },
          ].map((b, i) => (
            <span
              key={i}
              style={{
                width: `${b.w}px`,
                height: `${b.h}px`,
                backgroundColor: '#0a2b54',
                opacity: 0.78,
                borderRadius: '0.5px',
                display: 'inline-block',
              }}
            />
          ))}
        </div>
        <svg viewBox="0 0 24 24" className="mushak-qr" fill="currentColor" aria-hidden="true">
          <rect x="1" y="1" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <rect x="3" y="3" width="3" height="3" rx="0.5" />
          <rect x="16" y="1" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <rect x="18" y="3" width="3" height="3" rx="0.5" />
          <rect x="1" y="16" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <rect x="3" y="18" width="3" height="3" rx="0.5" />
          <rect x="10" y="2" width="2" height="2" />
          <rect x="13" y="4" width="2" height="2" />
          <rect x="10" y="7" width="3" height="2" />
          <rect x="2" y="10" width="2" height="2" />
          <rect x="5" y="12" width="2" height="2" />
          <rect x="10" y="11" width="2.5" height="2.5" />
          <rect x="14" y="10" width="2" height="2" />
          <rect x="18" y="11" width="2" height="2" />
          <rect x="10" y="15" width="2" height="2" />
          <rect x="14" y="14" width="2" height="2" />
          <rect x="18" y="15" width="3" height="2" />
          <rect x="11" y="19" width="2" height="2" />
          <rect x="15" y="18" width="2" height="3" />
          <rect x="19" y="19" width="3" height="3" />
        </svg>
      </div>
    </motion.div>
  );
}

function ComplianceSection({ isBn }: { isBn: boolean }) {
  const reduceMotion = useReducedMotion();

  return (
    <section className="compliance-section" id="compliance" aria-labelledby="compliance-heading">
      <div className="compliance-watermark" aria-hidden="true">
        মূসক
      </div>
      <div className="section-container compliance-container">
        <div className="compliance-intro">
          <Reveal className="section-kicker">
            <span className="kicker-dot" /> {isBn ? 'এনবিআর সম্মতি' : 'NBR COMPLIANCE'}
          </Reveal>
          <Reveal delay={0.08}>
            <h2 id="compliance-heading">
              {isBn ? (
                <>
                  মাসের ১৫ তারিখ নিয়ে<br />
                  <span>কোনো ভয় থাকবে না।</span>
                </>
              ) : (
                <>
                  The 15th never<br />
                  <span>scares you again.</span>
                </>
              )}
            </h2>
          </Reveal>
          <Reveal delay={0.14}>
            <p>
              {isBn
                ? 'মূসক দাখিলপত্র, টিডিএস চালান, এসআরও পরিবর্তন—প্রতিটি লেনদেনের সম্পূর্ণ নিরীক্ষাযোগ্য ট্রেইল স্বয়ংক্রিয়ভাবে প্রস্তুত থাকে।'
                : 'VAT returns, TDS certificates, SRO rate changes — Fintuity tracks every circular and preserves an append-only audit trail so your books stay ready.'}
            </p>
          </Reveal>

          <div className="compliance-steps">
            <motion.div
              className="compliance-steps-line"
              initial={reduceMotion ? false : { scaleY: 0 }}
              whileInView={{ scaleY: 1 }}
              viewport={{ once: true, amount: 0.3 }}
              transition={{ duration: 1.3, ease: [0.22, 1, 0.36, 1] }}
            />
            {complianceSteps.map((step, index) => (
              <motion.div
                key={step.when}
                className="compliance-step-item"
                initial={reduceMotion ? false : { opacity: 0, x: -22 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true, amount: 0.3 }}
                transition={{ delay: 0.2 + index * 0.15, duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="compliance-step-node">
                  <motion.div
                    className="compliance-step-dot"
                    initial={reduceMotion ? false : { scale: 0 }}
                    whileInView={{ scale: 1 }}
                    viewport={{ once: true }}
                    transition={{ delay: 0.4 + index * 0.15, type: 'spring', stiffness: 350, damping: 14 }}
                  />
                </div>
                <div className="compliance-step-body">
                  <span className="compliance-step-when">{isBn ? step.whenBn : step.when}</span>
                  <p className="compliance-step-what">{isBn ? step.whatBn : step.what}</p>
                </div>
              </motion.div>
            ))}
          </div>

          <div className="mt-6 rounded-md border border-[#e2e9e5] bg-[#f9fbf9] p-3 text-[12px] text-[#55696c]">
            {isBn ? (
              <>
                <strong>নোট: </strong>
                ফিনটুইটি খসড়া হিসাব ও অডিট ট্রেইল প্রস্তুত করে; এটি সরাসরি রিটার্ন দাখিল করে না, অডিট মতামত প্রদান করে না বা যোগ্য কর উপদেষ্টার বিকল্প নয়।
              </>
            ) : (
              <>
                <strong>Note: </strong>
                Fintuity prepares working drafts and audit trails; it does not file returns, issue audit opinions
                or replace a qualified tax practitioner.
              </>
            )}
          </div>
        </div>

        <Reveal className="compliance-visual-wrap" delay={0.16}>
          <div className="mushak-stage group">
            <div className="mushak-ambient" aria-hidden="true" />
            <MushakDoc
              code="মূসক ৬.১"
              title="Purchase Reg."
              subform="বিধি ৪০ (১) · Form 6.1"
              amount="১,২৬,১৮০"
              lines={[88, 65, 78, 52]}
              delay={0.15}
              reduceMotion={reduceMotion}
              className="mushak-card-left"
            />
            <MushakDoc
              code="মূসক ৯.১"
              title="VAT Return"
              subform="বিধি ৪৭ (১) · Parts 1-12"
              amount="৪,৮৬,২২০"
              lines={[94, 72, 85, 60]}
              delay={0.3}
              reduceMotion={reduceMotion}
              className="mushak-card-right"
            />
            <MushakDoc
              code="মূসক ৬.৩"
              title="VAT Challan"
              subform="বিধি ৪০ (১) (গ) ও ৪২ (১)"
              amount="৫,৮৭০"
              lines={[90, 70, 80, 56]}
              delay={0.45}
              reduceMotion={reduceMotion}
              className="mushak-card-center"
            />

            <motion.div
              className="nbr-stamp"
              initial={reduceMotion ? false : { opacity: 0, scale: 2.5, rotate: -28 }}
              whileInView={{ opacity: 1, scale: 1, rotate: -12 }}
              viewport={{ once: true, amount: 0.3 }}
              transition={{ delay: 0.95, type: 'spring', stiffness: 260, damping: 14 }}
            >
              <div className="nbr-stamp-inner">
                <span className="nbr-stamp-bangla">খসড়া প্রস্তুত</span>
                <span className="nbr-stamp-en">Draft Ready · NBR</span>
              </div>
            </motion.div>

            <motion.div
              className="sro-update-chip"
              initial={reduceMotion ? false : { opacity: 0, y: 22 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: 1.2, type: 'spring', stiffness: 180, damping: 16 }}
            >
              <span className="sro-chip-icon">
                <RefreshCw size={15} className="animate-spin" style={{ animationDuration: '8s' }} />
              </span>
              <div className="sro-chip-text">
                <strong className="sro-chip-title">
                  {isBn ? 'এসআরও ও অর্থ আইন হার সমন্বিত' : 'SRO & Finance Act rates tracked'}
                </strong>
                <span className="sro-chip-desc">
                  {isBn ? 'মূসক ৪.৩–৯.১ ও আয়কর ২০২৩ ধারা ১৬৩/১৭৭' : 'Mushak 4.3–9.1 & ITA 2023 s.163/s.177 synced'}
                </span>
              </div>
            </motion.div>
          </div>

          <div className="compliance-badges">
            {complianceBadges.map(({ icon: Icon, label, labelBn }) => (
              <span className="compliance-badge" key={label}>
                <Icon size={14} strokeWidth={2} />
                <span>{isBn ? labelBn : label}</span>
              </span>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function DemoModal({ onClose, isBn }: { onClose: () => void; isBn: boolean }) {
  const [submitting, setSubmitting] = useState(false);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    (
      modalRef.current?.querySelector<HTMLInputElement>('input[name="name"]') ||
      modalRef.current?.querySelector<HTMLElement>('button')
    )?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current();
      if (event.key !== 'Tab') return;

      const focusable = modalRef.current?.querySelectorAll<HTMLElement>(
        'button, a[href], input, select, [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus();
    };
  }, []);

  useEffect(() => {
    if (submittedRef) {
      modalRef.current?.querySelector<HTMLElement>('.modal-success .button')?.focus();
    }
  }, [submittedRef]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') || '').trim();
    const email = String(form.get('email') || '').trim();
    const company = String(form.get('company') || '').trim();
    const team = String(form.get('team') || '').trim();
    setSubmitError(null);
    setSubmitting(true);
    try {
      const response = await submitDemoRequest({
        name,
        email,
        company,
        message: `Team size: ${team}`,
        source: 'landing',
      });
      setSubmittedRef(response.reference);
    } catch (caught) {
      if (caught instanceof ApiError) {
        setSubmitError(
          caught.code === 'RATE_LIMITED'
            ? isBn
              ? 'এই সংযোগ থেকে অনেক অনুরোধ পাঠানো হয়েছে। কয়েক মিনিট অপেক্ষা করে আবার চেষ্টা করুন।'
              : 'Too many requests from this connection. Wait a few minutes and try again.'
            : caught.message,
        );
      } else {
        setSubmitError(
          isBn
            ? 'অনুরোধটি পাঠানো যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন বা যোগাযোগ পাতা ব্যবহার করুন।'
            : 'The request could not be sent right now. Please try again in a moment or use the contact page.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <motion.div
      className="modal-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onMouseDown={onClose}
    >
      <motion.div
        className="demo-modal"
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="demo-modal-title"
        initial={{ opacity: 0, y: 30, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 18, scale: 0.98 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          className="modal-close"
          type="button"
          onClick={onClose}
          aria-label={isBn ? 'ডেমো ফর্ম বন্ধ করুন' : 'Close demo form'}
        >
          <X size={20} />
        </button>
        <div className="modal-mark">
          <BrandMarkSmall />
        </div>
        {submittedRef ? (
          <div className="modal-success" role="status" aria-live="polite">
            <span className="success-icon">
              <Check size={25} />
            </span>
            <h2 id="demo-modal-title">{isBn ? 'আপনার অনুরোধ গৃহীত হয়েছে।' : 'Request received.'}</h2>
            <p>
              {isBn
                ? `আপনার দেওয়া কর্মস্থলের ইমেইলে আমরা যোগাযোগ করব। রেফারেন্স: ${submittedRef}`
                : `We will contact you at the work email you provided. Reference: ${submittedRef}`}
            </p>
            <button className="button button-primary modal-submit" type="button" onClick={onClose}>
              {isBn ? 'বন্ধ করুন' : 'Done'}
            </button>
            <small>
              {isBn ? 'আরও তথ্য যোগ করতে চাইলে ' : 'Need to add more context? '}
              <a href="/contact">{isBn ? 'যোগাযোগ পাতায় যান' : 'Visit our contact page'}</a>
            </small>
          </div>
        ) : (
          <>
            <span className="modal-eyebrow">
              {isBn ? 'ডেমো ও পরিচিতি' : 'Request a walkthrough'}
            </span>
            <h2 id="demo-modal-title">
              {isBn ? 'স্বচক্ষে দেখুন ফিনটুইটি।' : 'See clarity in action.'}
            </h2>
            <p className="modal-intro">
              {isBn
                ? 'আপনার প্রতিষ্ঠানের সংক্ষিপ্ত বিবরণ দিন। আমাদের টিম আপনার সুবিধামতো সময়ে একটি লাইভ ডেমো পরিচালনা করবে।'
                : "Tell us a little about your business. We'll help you explore what Fintuity can do for you."}
            </p>
            <form className="demo-form" onSubmit={handleSubmit} id="contact-form">
              {submitError ? (
                <div
                  role="alert"
                  className="mb-4 rounded-lg border border-[#e5c4be] bg-[#f9ecea] p-3 text-[13px] font-medium text-[#b0453a]"
                >
                  {submitError}
                </div>
              ) : null}
              <div className="form-grid">
                <label>
                  {isBn ? 'পুরো নাম' : 'Full name'}
                  <input name="name" type="text" placeholder={isBn ? 'আপনার নাম' : 'Your name'} autoComplete="name" required />
                </label>
                <label>
                  {isBn ? 'কাজের ইমেইল' : 'Work email'}
                  <input name="email" type="email" placeholder="you@company.com" autoComplete="email" required />
                </label>
                <label>
                  {isBn ? 'কোম্পানি' : 'Company'}
                  <input name="company" type="text" placeholder={isBn ? 'আপনার কোম্পানি' : 'Your company'} autoComplete="organization" required />
                </label>
                <label>
                  {isBn ? 'টিম সাইজ' : 'Team size'}
                  <select name="team" defaultValue="" required>
                    <option value="" disabled>
                      {isBn ? 'টিম সাইজ নির্বাচন করুন' : 'Select team size'}
                    </option>
                    <option value="1-10 people">{isBn ? '১–১০ জন' : '1-10 people'}</option>
                    <option value="11-50 people">{isBn ? '১১–৫০ জন' : '11-50 people'}</option>
                    <option value="51-200 people">{isBn ? '৫১–২০০ জন' : '51-200 people'}</option>
                    <option value="201+ people">{isBn ? '২০১+ জন' : '201+ people'}</option>
                  </select>
                </label>
              </div>
              <button className="button button-primary modal-submit" type="submit" disabled={submitting}>
                {submitting
                  ? isBn
                    ? 'পাঠানো হচ্ছে…'
                    : 'Sending request…'
                  : isBn
                    ? 'অনুরোধ পাঠান'
                    : 'Request a walkthrough'}{' '}
                <ArrowUpRight size={18} />
              </button>
              <p className="form-note">
                {isBn
                  ? 'এই প্রাথমিক অনুরোধে কোনো আর্থিক নথি বা পাসওয়ার্ড দেবেন না। আমাদের '
                  : 'Do not include financial records in this initial request. Review our '}
                <a href="/legal" className="text-[#0a8172] underline">
                  {isBn ? 'গোপনীয়তা ও শর্তাবলী' : 'privacy and terms'}
                </a>
                {isBn ? ' দেখুন।' : '.'}
              </p>
            </form>
          </>
        )}
      </motion.div>
    </motion.div>
  );
}

export default function LandingPage() {
  const { locale, setLocale } = useMarketingUi();
  const isBn = locale === 'bn-BD';
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const [activeModule, setActiveModule] = useState(0);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [inlineSubmitting, setInlineSubmitting] = useState(false);
  const [inlineReference, setInlineReference] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const reduceMotion = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 100, damping: 30, restDelta: 0.001 });

  usePageMeta({
    title: isBn
      ? 'ফিনটুইটি ইআরপি — বাংলাদেশের ব্যবসার জন্য আধুনিক অ্যাকাউন্টিং ও কর সফটওয়্যার'
      : 'Fintuity ERP — Close the month without rebuilding it',
    description:
      'Server-backed accounting, Mushak 4.3–9.1 VAT preparation, ITA 2023 s.163/s.177 tax, IAS 2 Import BoE inventory, banking/MFS reconciliation and controlled close for Bangladeshi businesses.',
    path: '/',
  });

  useEffect(() => {
    const updateScroll = () => setScrolled(window.scrollY > 20);
    updateScroll();
    window.addEventListener('scroll', updateScroll, { passive: true });
    return () => window.removeEventListener('scroll', updateScroll);
  }, []);

  const openDemo = () => {
    setMobileOpen(false);
    setDemoOpen(true);
  };

  async function handleInlineWalkthroughSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') || '').trim();
    const email = String(form.get('email') || '').trim();
    const company = String(form.get('company') || '').trim();
    const team = String(form.get('team') || '').trim();
    setInlineError(null);
    setInlineSubmitting(true);
    try {
      const response = await submitDemoRequest({
        name,
        email,
        company,
        message: `Team size: ${team}`,
        source: 'landing',
      });
      setInlineReference(response.reference);
    } catch (caught) {
      if (caught instanceof ApiError) {
        setInlineError(
          caught.code === 'RATE_LIMITED'
            ? isBn
              ? 'এই সংযোগ থেকে অনেক অনুরোধ পাঠানো হয়েছে। কয়েক মিনিট অপেক্ষা করে আবার চেষ্টা করুন।'
              : 'Too many requests from this connection. Wait a few minutes and try again.'
            : caught.message,
        );
      } else {
        setInlineError(
          isBn
            ? 'অনুরোধটি পাঠানো যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন বা যোগাযোগ পাতা ব্যবহার করুন।'
            : 'The request could not be sent right now. Please try again in a moment or use the contact page.',
        );
      }
    } finally {
      setInlineSubmitting(false);
    }
  }

  const navLinks = [
    { label: isBn ? 'কেন ফিনটুইটি' : 'Why Fintuity', href: '#why' },
    { label: isBn ? 'প্ল্যাটফর্ম' : 'Platform', href: '#platform' },
    { label: isBn ? 'ওয়ার্কস্টেশন' : 'Workstations', href: '#workflows' },
    { label: isBn ? 'ভ্যাট ও করের ফরম' : 'VAT and tax forms', href: '#statutory-matrix' },
    { label: isBn ? 'এনবিআর কমপ্লায়েন্স' : 'Compliance', href: '#compliance' },
    { label: isBn ? 'প্রশ্নোত্তর' : 'FAQs', href: '#faqs' },
  ];

  return (
    <MotionConfig reducedMotion="user">
    <div id="top" className="site-wrap">
      <a href="#main-content" className="ql-skip-link">
        {isBn ? 'মূল বিষয়বস্তুতে যান' : 'Skip to main content'}
      </a>
      <motion.div className="scroll-progress" style={{ scaleX: progress }} aria-hidden="true" />

      <header className={`site-header ${scrolled ? 'is-scrolled' : ''}`}>
        <div className="nav-inner">
          <Brand onClick={() => setMobileOpen(false)} />
          <nav className="desktop-nav" aria-label={isBn ? 'প্রধান নেভিগেশন' : 'Main navigation'}>
            {navLinks.map((link) => (
              <a key={link.href} href={link.href}>
                {link.label}
              </a>
            ))}
          </nav>
          <div className="nav-actions">
            <button
              type="button"
              className="ql-btn ql-btn-ghost text-[12px] font-semibold text-[#55696c]"
              onClick={() => setLocale(isBn ? 'en-BD' : 'bn-BD')}
            >
              {isBn ? 'English' : 'বাংলা'}
            </button>
            <a className="nav-contact" href="/login">
              {isBn ? 'সাইন ইন' : 'Sign in'}
            </a>
            <button className="button button-primary nav-demo" type="button" onClick={openDemo}>
              {isBn ? 'ডেমো বুক করুন' : 'Book a demo'} <ArrowUpRight size={17} />
            </button>
          </div>
          <button
            className="mobile-toggle"
            type="button"
            onClick={() => setMobileOpen((open) => !open)}
            aria-label={
              mobileOpen
                ? isBn
                  ? 'মেনু বন্ধ করুন'
                  : 'Close menu'
                : isBn
                  ? 'মেনু খুলুন'
                  : 'Open menu'
            }
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X size={25} /> : <Menu size={25} />}
          </button>
        </div>
        <AnimatePresence>
          {mobileOpen && (
            <motion.nav
              className="mobile-menu"
              aria-label={isBn ? 'মোবাইল নেভিগেশন' : 'Mobile navigation'}
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.28 }}
            >
              {navLinks.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={(event) => {
                    event.preventDefault();
                    setMobileOpen(false);
                    window.history.pushState(null, '', link.href);
                    window.setTimeout(
                      () =>
                        document
                          .querySelector(link.href)
                          ?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' }),
                      320,
                    );
                  }}
                >
                  {link.label}
                  <ArrowUpRight size={17} />
                </a>
              ))}
              <div className="mt-3 flex items-center justify-between border-t border-[#e2e9e5] pt-3">
                <button
                  type="button"
                  className="min-h-[44px] text-[13px] font-semibold text-[#0a8172]"
                  onClick={() => {
                    setLocale(isBn ? 'en-BD' : 'bn-BD');
                    setMobileOpen(false);
                  }}
                >
                  {isBn ? 'Switch to English' : 'বাংলায় দেখুন'}
                </button>
                <a href="/login" className="text-[13px] font-bold text-[#0a2b54]">
                  {isBn ? 'সাইন ইন' : 'Sign in'}
                </a>
              </div>
              <button type="button" onClick={openDemo} className="mt-2 text-left">
                {isBn ? 'ডেমো বুক করুন' : 'Book a demo'} <ArrowUpRight size={17} />
              </button>
            </motion.nav>
          )}
        </AnimatePresence>
      </header>

      <main id="main-content">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-inner">
            <motion.div
              className="hero-eyebrow"
              initial={reduceMotion ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.1 }}
            >
              <span className="eyebrow-line" />
              {isBn
                ? 'বাংলাদেশের ব্যবসার জন্য নির্মিত আধুনিক ফাইন্যান্স অপারেটিং সিস্টেম'
                : 'THE BUSINESS PLATFORM BUILT FOR BANGLADESH'}
            </motion.div>
            <div className="hero-content">
              <h1 id="hero-title">
                <motion.span
                  className="hero-brand"
                  initial={reduceMotion ? false : { opacity: 0, y: 55, filter: 'blur(9px)' }}
                  animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                  transition={{ duration: 0.95, delay: 0.16, ease: [0.22, 1, 0.36, 1] }}
                >
                  Fintuity<span className="hero-dot">.</span>
                </motion.span>
                <motion.span
                  className="hero-promise"
                  initial={reduceMotion ? false : { opacity: 0, y: 34 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.85, delay: 0.38, ease: [0.22, 1, 0.36, 1] }}
                >
                  {isBn ? 'হিসাব এখন স্বচ্ছ ও নির্ভুল।' : 'Finance in focus.'}
                </motion.span>
              </h1>
              <motion.div
                className="hero-aside"
                initial={reduceMotion ? false : { opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.8, delay: 0.62, ease: [0.22, 1, 0.36, 1] }}
              >
                <p>
                  {isBn
                    ? 'মাস পুনর্গঠন না করেই মাসিক হিসাব সমাপনী সম্পন্ন করুন। মূসক ৪.৩–৯.১, আয়কর আইন ২০২৩ (ধারা ১৬৩ ও ১৭৭), আইএএস ২ আমদানি বিওই ইনভেন্টরি এবং ব্যাংকিং—সবকিছু এক সার্ভার-ভিত্তিক প্ল্যাটফর্মে।'
                    : 'Close the month without rebuilding it. The server-backed accounting and ERP suite uniting Mushak 4.3–9.1, ITA 2023 tax, IAS 2 Import BoE inventory, and controlled close.'}
                </p>
                <div className="hero-actions">
                  <button className="button button-primary hero-button" type="button" onClick={openDemo}>
                    {isBn ? 'ব্যক্তিগত ডেমো দেখুন' : 'Get a personal demo'} <ArrowUpRight size={18} />
                  </button>
                  <a className="text-link" href="#workflows">
                    {isBn ? 'ওয়ার্কস্টেশন দেখুন' : 'Explore workflows'} <ArrowRight size={18} />
                  </a>
                </div>
              </motion.div>
            </div>
          </div>
          <DashboardPreview isBn={isBn} />
        </section>

        <section className="vision-section" id="why" aria-labelledby="vision-heading">
          <div className="section-container vision-container">
            <Reveal className="section-kicker">
              <span className="kicker-dot" />{' '}
              {isBn ? '৬টি মূল স্তম্ভ' : 'SIX CORE ENTERPRISE PILLARS'}
            </Reveal>
            <Reveal delay={0.08}>
              <h2 id="vision-heading">
                {isBn ? (
                  <>
                    উত্তর খুঁজতে কম সময়।<br />
                    <span>ব্যবসায় অগ্রগতিতে বেশি সময়।</span>
                  </>
                ) : (
                  <>
                    Less time finding answers.<br />
                    <span>More time moving forward.</span>
                  </>
                )}
              </h2>
            </Reveal>
            <div className="vision-bottom">
              <motion.div
                className="vision-rule"
                initial={reduceMotion ? false : { scaleX: 0 }}
                whileInView={{ scaleX: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 1.2, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
              />
              <Reveal delay={0.16}>
                <p>
                  {isBn
                    ? 'ফিনটুইটি অ্যাকাউন্টিং, বিক্রয়, আমদানি ল্যান্ডেড কস্ট, পে-রোল ডব্লিউপিপিএফ ও সংবিধিবদ্ধ কর বিবরণীকে একত্রিত করে, যাতে পুরো চিত্রটি সর্বদা হাতের নাগালে থাকে।'
                    : 'Fintuity unites double-entry accounting, NBR Mushak 4.3–9.1 registers, ITA 2023 corporate tax, IAS 2 inventory, treasury, and Labour Act payroll in one authoritative ledger.'}
                </p>
              </Reveal>
            </div>

            {/* 6 Core Enterprise Pillars Grid */}
            <div className="mt-16 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {enterprisePillars.map((pillar, idx) => (
                <Reveal
                  key={pillar.number}
                  delay={idx * 0.05}
                  className="flex flex-col justify-between rounded-xl border border-[#e2e9e5] bg-white p-6 shadow-[0_2px_5px_rgba(27,48,49,0.028)] transition-all hover:border-[#bdcbc4] hover:shadow-[0_6px_16px_rgba(20,46,58,0.06)]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-extrabold tracking-widest text-[#0a8172]">
                        {text(pillar.tag, locale)}
                      </span>
                      <span className="tabular-nums text-[12px] font-bold text-[#55696c]">
                        {pillar.number}
                      </span>
                    </div>
                    <h3 className="mt-3 text-[19px] font-bold leading-snug tracking-tight text-[#0a2b54]">
                      {text(pillar.title, locale)}
                    </h3>
                    <p className="mt-2.5 text-[13.5px] leading-relaxed text-[#55696c]">
                      {text(pillar.description, locale)}
                    </p>
                  </div>
                  <ul className="mt-5 space-y-2 border-t border-[#edf1ee] pt-4 text-[12px] font-medium text-[#142e3a]">
                    {pillar.highlights.map((item) => (
                      <li key={item.en} className="flex items-start gap-2">
                        <Check size={14} className="mt-0.5 shrink-0 text-[#0a8172]" />
                        <span>{text(item, locale)}</span>
                      </li>
                    ))}
                  </ul>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        <section className="platform-section" id="platform" aria-labelledby="platform-heading">
          <div className="section-container platform-container">
            <div className="platform-intro">
              <Reveal className="section-kicker section-kicker-light">
                <span className="kicker-dot" />{' '}
                {isBn ? 'একই সংযুক্ত প্ল্যাটফর্ম' : 'ONE CONNECTED PLATFORM'}
              </Reveal>
              <Reveal delay={0.08}>
                <h2 id="platform-heading">
                  {isBn ? (
                    <>
                      একত্রে সব কাজ<br />
                      আরও কার্যকর।
                    </>
                  ) : (
                    <>
                      Everything works<br />
                      better together.
                    </>
                  )}
                </h2>
              </Reveal>
              <Reveal delay={0.14}>
                <p>
                  {isBn
                    ? 'ব্যবসার প্রতিটি গতিশীল অংশের জন্য শক্তিশালী টুলস, যা একই সাধারণ সত্যের উৎস থেকে পরিচালিত হয়।'
                    : 'Powerful tools for every moving part of your business, all working from the same source of truth.'}
                </p>
              </Reveal>
              <div className="module-tabs" role="tablist" aria-label={isBn ? 'ফিনটুইটি মডিউলসমূহ দেখুন' : 'Explore Fintuity modules'}>
                {modules.map((module, index) => (
                  <button
                    className={`module-tab ${activeModule === index ? 'is-active' : ''}`}
                    key={module.title}
                    type="button"
                    role="tab"
                    id={`module-tab-${index}`}
                    aria-selected={activeModule === index}
                    aria-controls="module-preview"
                    tabIndex={activeModule === index ? 0 : -1}
                    onClick={() => setActiveModule(index)}
                    onKeyDown={(event) => {
                      let next = index;
                      if (event.key === 'ArrowDown' || event.key === 'ArrowRight')
                        next = (index + 1) % modules.length;
                      else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft')
                        next = (index - 1 + modules.length) % modules.length;
                      else if (event.key === 'Home') next = 0;
                      else if (event.key === 'End') next = modules.length - 1;
                      else return;
                      event.preventDefault();
                      setActiveModule(next);
                      requestAnimationFrame(() => document.getElementById(`module-tab-${next}`)?.focus());
                    }}
                  >
                    <span className="module-tab-number">{module.number}</span>
                    <span className="module-tab-title">{isBn ? module.titleBn : module.title}</span>
                    <ArrowUpRight className="module-tab-arrow" size={20} strokeWidth={1.7} />
                    {activeModule === index && (
                      <motion.span className="module-tab-active-line" layoutId="active-module-line" />
                    )}
                  </button>
                ))}
              </div>
            </div>
            <Reveal className="platform-visual-wrap" delay={0.2}>
              <div
                className="platform-screen"
                id="module-preview"
                role="tabpanel"
                aria-labelledby={`module-tab-${activeModule}`}
              >
                <div className="module-screen-topbar">
                  <span className="module-screen-logo">
                    <BrandMarkSmall />
                  </span>
                  <span>
                    Fintuity / {isBn ? modules[activeModule].titleBn : modules[activeModule].title}
                  </span>
                  <span className="module-screen-top-right">
                    <Search size={16} />
                    <span className="screen-user">NA</span>
                  </span>
                </div>
                <AnimatePresence mode="wait">
                  <PlatformPanel module={modules[activeModule]} isBn={isBn} />
                </AnimatePresence>
              </div>
              <div className="platform-visual-caption">
                <span>{isBn ? 'ফিনটুইটির ভেতরের দৃশ্য' : 'AN INSIDE LOOK AT FINTUITY'}</span>
                <span>{modules[activeModule].number} / 04</span>
              </div>
            </Reveal>
          </div>
        </section>

        {/* Interactive 4-Workstation Preview Switcher (#workflows) */}
        <InteractiveWorkstationSection isBn={isBn} />

        {/* Bangladesh Statutory Coverage Matrix (#statutory-matrix) */}
        <StatutoryMatrixSection isBn={isBn} />

        <ComplianceSection isBn={isBn} />

        <section className="local-section" id="bangladesh" aria-labelledby="local-heading">
          <div className="local-symbol" aria-hidden="true">
            ৳
          </div>
          <div className="section-container local-container">
            <div className="local-intro">
              <Reveal className="section-kicker">
                <span className="kicker-dot" />{' '}
                {isBn ? 'দেশীয় ভিত্তিতে তৈরি' : 'ROOTED HERE, READY FOR MORE'}
              </Reveal>
              <Reveal delay={0.08}>
                <h2 id="local-heading">
                  {isBn ? (
                    <>
                      বাংলাদেশের জন্য তৈরি।<br />
                      <span>প্রবৃদ্ধির জন্য প্রস্তুত।</span>
                    </>
                  ) : (
                    <>
                      Made for<br />
                      Bangladesh.<br />
                      <span>Built to grow.</span>
                    </>
                  )}
                </h2>
              </Reveal>
              <Reveal delay={0.14}>
                <p>
                  {isBn
                    ? 'আমাদের দেশের বাস্তব ব্যবসায়িক কাঠামোর প্রতিটি সূক্ষ্ম বিষয় বিবেচনা করে নির্মিত, যাতে বিশ্বমানের স্থিতিশীলতা নিশ্চিত হয়।'
                    : 'Thoughtful details for the way business really happens here, with the flexibility to go wherever you do.'}
                </p>
              </Reveal>
            </div>
            <div className="local-feature-list">
              {localFeatures.map((feature, index) => (
                <Reveal className="local-feature" key={feature.number} delay={index * 0.09}>
                  <span className="local-feature-number">{feature.number}</span>
                  <div>
                    <h3>{isBn ? feature.titleBn : feature.title}</h3>
                    <p>{isBn ? feature.copyBn : feature.copy}</p>
                  </div>
                  <ArrowUpRight size={21} strokeWidth={1.5} aria-hidden="true" />
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        <section className="control-section" id="controls" aria-labelledby="control-heading">
          <div className="section-container control-container">
            <div className="control-copy">
              <Reveal className="section-kicker">
                <span className="kicker-dot" /> {isBn ? 'সহজাত নিয়ন্ত্রণ' : 'CONFIDENCE, BUILT IN'}
              </Reveal>
              <Reveal delay={0.08}>
                <h2 id="control-heading">
                  {isBn ? (
                    <>
                      জানুন খুঁটিনাটি।<br />
                      <span>নিয়ন্ত্রণে রাখুন পুরো চিত্র।</span>
                    </>
                  ) : (
                    <>
                      Know the details.<br />
                      <span>Own the big picture.</span>
                    </>
                  )}
                </h2>
              </Reveal>
              <Reveal delay={0.15}>
                <p>
                  {isBn
                    ? 'দৈনন্দিন এন্ট্রি থেকে শুরু করে নীতিনির্ধারণী সিদ্ধান্ত পর্যন্ত—প্রতিটি কার্যক্রম নির্ভুলভাবে ট্র্যাক করুন।'
                    : 'From everyday transactions to the decisions that shape tomorrow, stay close to what matters without getting lost in the work.'}
                </p>
              </Reveal>
              <Reveal className="control-points" delay={0.22}>
                <div>
                  <ShieldCheck size={21} strokeWidth={1.7} />
                  <span>{isBn ? 'প্রতিটি ভূমিকার জন্য নির্ধারিত অনুমতি ও নির্মাতা-পরীক্ষক' : 'Maker-Checker approvals & role-scoped access'}</span>
                </div>
                <div>
                  <Check size={21} strokeWidth={1.8} />
                  <span>{isBn ? 'SHA-256 হ্যাশ-চেইনযুক্ত অপরিবর্তনীয় অডিট লগ' : 'SHA-256 hash-chained append-only audit trail'}</span>
                </div>
              </Reveal>
            </div>
            <Reveal className="audit-visual" delay={0.18}>
              <div className="audit-heading">
                <div>
                  <span>{isBn ? 'SHA-256 কার্যক্রম লগ' : 'SHA-256 ACTIVITY LOG'}</span>
                  <h3>{isBn ? 'প্রতিটি এন্ট্রির নির্ভরযোগ্য রেকর্ড।' : 'Every detail has a place.'}</h3>
                </div>
                <MoreHorizontal size={21} />
              </div>
              <div className="audit-timeline">
                <motion.div
                  className="audit-line"
                  initial={reduceMotion ? false : { scaleY: 0 }}
                  whileInView={{ scaleY: 1 }}
                  viewport={{ once: true }}
                  transition={{ duration: 1.25, delay: 0.35, ease: [0.22, 1, 0.36, 1] }}
                />
                <div className="audit-event">
                  <span className="audit-node active" />
                  <div>
                    <strong>
                      {isBn ? 'চালান INV-0284 অনুমোদিত ও মূসক ৬.৩ ইস্যু' : 'Invoice INV-0284 approved & Mushak 6.3 issued'}
                    </strong>
                    <small>
                      {isBn
                        ? 'নাবিলা আহমেদ · নির্মাতা-পরীক্ষক যাচাইকৃত · sha256:9f84c2'
                        : 'By Nabila Ahmed · Maker-Checker Verified · sha256:9f84c2'}
                    </small>
                  </div>
                  <time>10:42 AM</time>
                </div>
                <div className="audit-event">
                  <span className="audit-node" />
                  <div>
                    <strong>
                      {isBn ? 'টিআর-৬ চালান জমা ও মূসক ৬.৬ ভিডিএস আনলক' : 'TR-6 Challan settled & Mushak 6.6 VDS unlocked'}
                    </strong>
                    <small>
                      {isBn
                        ? 'সোনালী ব্যাংক স্ক্রল · ৳ ৯৪,৫০০ · sha256:4a19e0'
                        : 'Sonali Bank Scroll · ৳ 94,500 · sha256:4a19e0'}
                    </small>
                  </div>
                  <time>09:18 AM</time>
                </div>
                <div className="audit-event">
                  <span className="audit-node" />
                  <div>
                    <strong>
                      {isBn ? 'আমদানি বিওই C-44819 ল্যান্ডেড কস্ট মূলধনীকৃত' : 'Import BoE C-44819 landed cost capitalized'}
                    </strong>
                    <small>
                      {isBn
                        ? 'চট্টগ্রাম কাস্টম হাউস · ৳ ১৪,৮২,০০০ · sha256:7c31b8'
                        : 'Chattogram Custom House · ৳ 14,82,000 · sha256:7c31b8'}
                    </small>
                  </div>
                  <time>{isBn ? 'গতকাল' : 'Yesterday'}</time>
                </div>
                <div className="audit-event">
                  <span className="audit-node" />
                  <div>
                    <strong>
                      {isBn ? '৯-ট্যাব সিএ অডিট প্যাক ও তফসিল ১১ রপ্তানি' : '9-Tab CA Audit Pack & Schedule XI exported'}
                    </strong>
                    <small>
                      {isBn
                        ? 'সময়কাল বন্ধ · কন্ট্রোলার স্বাক্ষর · sha256:2d08f4'
                        : 'Period CLOSED · Controller Sign-Off · sha256:2d08f4'}
                    </small>
                  </div>
                  <time>{isBn ? 'গত সপ্তাহ' : 'Last week'}</time>
                </div>
              </div>
              <div className="audit-footer">
                <span className="audit-status-dot" />
                {isBn ? 'আপনার কার্যস্থান সম্পূর্ণ হালনাগাদ' : 'Your workspace is up to date'}{' '}
                <span>{isBn ? 'SHA-256 যাচাইকৃত' : 'SHA-256 VERIFIED'}</span>
              </div>
            </Reveal>
          </div>
        </section>

        <section className="faq-section" id="faqs" aria-labelledby="faq-heading">
          <div className="section-container faq-container">
            <div className="faq-intro">
              <Reveal className="section-kicker">
                <span className="kicker-dot" /> {isBn ? 'জানা প্রয়োজন' : 'GOOD TO KNOW'}
              </Reveal>
              <Reveal delay={0.08}>
                <h2 id="faq-heading">
                  {isBn ? (
                    <>
                      সাধারণ কিছু<br />
                      জিজ্ঞাসা ও উত্তর।
                    </>
                  ) : (
                    <>
                      A few things you<br />
                      might be wondering.
                    </>
                  )}
                </h2>
              </Reveal>
              <Reveal delay={0.15}>
                <p>
                  {isBn ? 'আরও কিছু জানতে চান? ' : 'Still have a question? '}{' '}
                  <a href="/contact">
                    {isBn ? 'যোগাযোগ করুন' : "Let's talk"} <ArrowUpRight size={16} />
                  </a>
                </p>
              </Reveal>
            </div>
            <Reveal className="faq-list" delay={0.14}>
              {faqs.map((faq, index) => (
                <div className={`faq-item ${openFaq === index ? 'is-open' : ''}`} key={faq.question}>
                  <button
                    type="button"
                    aria-expanded={openFaq === index}
                    aria-controls={`faq-answer-${index}`}
                    onClick={() => setOpenFaq(openFaq === index ? null : index)}
                  >
                    <span>{isBn ? faq.questionBn : faq.question}</span>
                    <motion.span
                      animate={{ rotate: openFaq === index ? 45 : 0 }}
                      transition={{ duration: 0.25 }}
                    >
                      <Plus size={21} strokeWidth={1.7} />
                    </motion.span>
                  </button>
                  <AnimatePresence initial={false}>
                    {openFaq === index && (
                      <motion.div
                        id={`faq-answer-${index}`}
                        className="faq-answer"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.3 }}
                      >
                        <p>{isBn ? faq.answerBn : faq.answer}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              ))}
            </Reveal>
          </div>
        </section>

        <section className="final-cta" id="contact" aria-labelledby="cta-heading">
          <div className="cta-ambient" aria-hidden="true" />
          <div className="section-container cta-container">
            <Reveal className="section-kicker section-kicker-light">
              <span className="kicker-dot" />{' '}
              {isBn ? 'নতুন অধ্যায়ের সূচনা' : 'THE NEXT CHAPTER STARTS HERE'}
            </Reveal>
            <Reveal delay={0.08}>
              <h2 id="cta-heading">
                {isBn ? (
                  <>
                    এক স্বচ্ছ আগামী শুরু হোক<br />
                    <span>ফিনটুইটির সাথে।</span>
                  </>
                ) : (
                  <>
                    A clearer future<br />
                    starts with <span>Fintuity.</span>
                  </>
                )}
              </h2>
            </Reveal>

            <div className="mt-12 grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:items-start">
              <div>
                <p className="max-w-md text-[16px] leading-relaxed text-[#b7ccd8]">
                  {isBn
                    ? 'যখন আপনার পুরো ব্যবসা এক সমন্বিত প্ল্যাটফর্মে চলে তখন কী রূপান্তর ঘটে তা প্রত্যক্ষ করুন।'
                    : 'See what happens when your whole business finally works together. Schedule a personal walkthrough with our team.'}
                </p>
                <div className="mt-8 flex flex-col gap-3">
                  <div className="flex items-center gap-3 text-[14px] text-[#e3f4f0]">
                    <ShieldCheck size={18} className="text-[#5ee6d2]" />
                    <span>{isBn ? 'বাস্তব ব্যবসায়িক তথ্যের নিরাপত্তা' : 'Protected enterprise infrastructure'}</span>
                  </div>
                  <div className="flex items-center gap-3 text-[14px] text-[#e3f4f0]">
                    <Check size={18} className="text-[#5ee6d2]" />
                    <span>{isBn ? 'বিডিটি-প্রথম স্বয়ংক্রিয় অ্যাকাউন্টিং' : 'BDT-first automated accounting'}</span>
                  </div>
                </div>
                <div className="mt-8">
                  <button className="button button-teal" type="button" onClick={openDemo}>
                    {isBn ? 'ব্যক্তিগত ডেমো বুক করুন' : 'Book your personal demo'} <ArrowUpRight size={19} />
                  </button>
                </div>
              </div>

              {/* On-page Walkthrough Request Card wired to POST /api/public/demo-requests */}
              <div className="rounded-xl border border-[#e2e9e5]/30 bg-[#f9fbf9] p-6 text-[#142e3a] shadow-2xl sm:p-8">
                <h3 className="text-[22px] font-bold tracking-tight text-[#0a2b54]">
                  {isBn ? 'একটি পরিচিতি অনুরোধ করুন' : 'Request a walkthrough'}
                </h3>
                <p className="mt-1 text-[13px] text-[#55696c]">
                  {isBn
                    ? 'আপনার ব্যবসার বিস্তারিত জানান। আমাদের টিম আপনার সাথে যোগাযোগ করবে।'
                    : "Tell us a little about your business. We'll show you what Fintuity can do."}
                </p>
                {inlineReference ? (
                  <div
                    className="mt-6 rounded-lg border border-[#0a8172] bg-[#e3f4f0] p-4 text-[#0a2b54]"
                    role="status"
                    aria-live="polite"
                  >
                    <p className="font-bold">
                      {isBn ? 'অনুরোধ পাওয়া গেছে।' : 'Request received.'}
                    </p>
                    <p className="mt-1 text-[13px] text-[#142e3a]">
                      {isBn
                        ? 'আপনার দেওয়া কর্মস্থলের ইমেইলে আমরা যোগাযোগ করব।'
                        : 'We will contact you at the work email you provided.'}
                    </p>
                    <p className="mt-2 text-[12px] font-semibold text-[#0a8172]">
                      {isBn ? 'রেফারেন্স' : 'Reference'}: {inlineReference}
                    </p>
                  </div>
                ) : (
                  <form className="mt-6 space-y-4" onSubmit={handleInlineWalkthroughSubmit}>
                    {inlineError ? (
                      <div
                        role="alert"
                        className="rounded-lg border border-[#e5c4be] bg-[#f9ecea] p-3 text-[13px] font-medium text-[#b0453a]"
                      >
                        {inlineError}
                      </div>
                    ) : null}
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="flex flex-col gap-1 text-[12px] font-bold text-[#142e3a]">
                        {isBn ? 'পুরো নাম' : 'Full name'}
                        <input
                          name="name"
                          type="text"
                          placeholder={isBn ? 'আপনার নাম' : 'Your name'}
                          required
                          className="h-11 rounded-md border border-[#e2e9e5] bg-white px-3 text-[13px] text-[#142e3a] outline-none focus:border-[#0a8172]"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[12px] font-bold text-[#142e3a]">
                        {isBn ? 'কাজের ইমেইল' : 'Work email'}
                        <input
                          name="email"
                          type="email"
                          placeholder="you@company.com"
                          required
                          className="h-11 rounded-md border border-[#e2e9e5] bg-white px-3 text-[13px] text-[#142e3a] outline-none focus:border-[#0a8172]"
                        />
                      </label>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="flex flex-col gap-1 text-[12px] font-bold text-[#142e3a]">
                        {isBn ? 'কোম্পানি' : 'Company'}
                        <input
                          name="company"
                          type="text"
                          placeholder={isBn ? 'আপনার কোম্পানি' : 'Company name'}
                          required
                          className="h-11 rounded-md border border-[#e2e9e5] bg-white px-3 text-[13px] text-[#142e3a] outline-none focus:border-[#0a8172]"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[12px] font-bold text-[#142e3a]">
                        {isBn ? 'টিম সাইজ' : 'Team size'}
                        <select
                          name="team"
                          defaultValue="11-50 people"
                          className="h-11 rounded-md border border-[#e2e9e5] bg-white px-3 text-[13px] text-[#142e3a] outline-none focus:border-[#0a8172]"
                        >
                          <option value="1-10 people">{isBn ? '১–১০ জন' : '1-10 people'}</option>
                          <option value="11-50 people">{isBn ? '১১–৫০ জন' : '11-50 people'}</option>
                          <option value="51-200 people">{isBn ? '৫১–২০০ জন' : '51-200 people'}</option>
                          <option value="201+ people">{isBn ? '২০১+ জন' : '201+ people'}</option>
                        </select>
                      </label>
                    </div>
                    <button
                      type="submit"
                      disabled={inlineSubmitting}
                      className="button button-primary w-full min-h-[48px] text-[14px]"
                    >
                      {inlineSubmitting
                        ? isBn
                          ? 'অনুরোধ পাঠানো হচ্ছে…'
                          : 'Sending request…'
                        : isBn
                          ? 'অনুরোধ পাঠান'
                          : 'Request a walkthrough'}{' '}
                      <ArrowUpRight size={18} />
                    </button>
                    <p className="text-center text-[12px] text-[#55696c]">
                      {isBn
                        ? 'এই প্রাথমিক অনুরোধে আর্থিক রেকর্ড যুক্ত করবেন না। জমা দেওয়ার মাধ্যমে আপনি আমাদের '
                        : 'Do not include financial records in this initial request. By submitting, you agree to our '}
                      <a href="/legal" className="text-[#0a8172] underline">
                        {isBn ? 'গোপনীয়তা ও শর্তাবলী' : 'privacy & terms'}
                      </a>
                      {isBn ? '-তে সম্মতি দিচ্ছেন।' : '.'}
                    </p>
                  </form>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="section-container footer-top">
          <div>
            <Brand inverted />
            <p>{isBn ? 'পরিশীলিত ও সুষম ব্যবসায়িক সমাধান।' : 'Beautifully balanced business.'}</p>
          </div>
          <div className="footer-links">
            <div>
              <span>{isBn ? 'অনুসন্ধান' : 'EXPLORE'}</span>
              <a href="#why">{isBn ? 'কেন ফিনটুইটি' : 'Why Fintuity'}</a>
              <a href="#platform">{isBn ? 'প্ল্যাটফর্ম' : 'Platform'}</a>
              <a href="#workflows">{isBn ? 'ওয়ার্কস্টেশন' : 'Workflows'}</a>
              <a href="#statutory-matrix">{isBn ? 'ভ্যাট ও করের ফরম' : 'VAT and tax forms'}</a>
              <a href="#compliance">{isBn ? 'এনবিআর কমপ্লায়েন্স' : 'NBR Compliance'}</a>
              <a href="#bangladesh">{isBn ? 'বাংলাদেশ' : 'Built for Bangladesh'}</a>
            </div>
            <div>
              <span>{isBn ? 'প্রতিষ্ঠান ও আইন' : 'COMPANY & LEGAL'}</span>
              <a href="/security">{isBn ? 'নিরাপত্তা' : 'Security'}</a>
              <a href="/legal">{isBn ? 'শর্তাবলী ও নীতিমালা' : 'Legal & Privacy'}</a>
              <a href="/login">{isBn ? 'সাইন ইন' : 'Sign in'}</a>
              <a href="/contact">{isBn ? 'যোগাযোগ' : 'Contact'}</a>
              <button type="button" onClick={openDemo}>
                {isBn ? 'ডেমো অনুরোধ' : 'Book a demo'}
              </button>
            </div>
          </div>
        </div>
        <div className="section-container footer-bottom">
          <span>
            © {new Date().getFullYear()} Fintuity ERP.{' '}
            {isBn ? 'সর্বস্বত্ব সংরক্ষিত।' : 'All rights reserved.'}
          </span>
          <span>
            {isBn
              ? 'বাংলাদেশের প্রবৃদ্ধিশীল ব্যবসার জন্য নির্মিত। বিডিটি, বাংলা ও ইংরেজি।'
              : 'Made for ambitious businesses in Bangladesh. BDT, Bangla & English.'}
          </span>
          <a href="#top">{isBn ? 'উপরে ফিরে যান ↑' : 'Back to top ↑'}</a>
        </div>
      </footer>

      <AnimatePresence>
        {demoOpen && <DemoModal onClose={() => setDemoOpen(false)} isBn={isBn} />}
      </AnimatePresence>
    </div>
    </MotionConfig>
  );
}
