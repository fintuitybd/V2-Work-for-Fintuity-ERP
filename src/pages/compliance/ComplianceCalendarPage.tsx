import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Building2,
  CalendarCheck2,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileCheck2,
  Filter,
  Lock,
  RefreshCw,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { usePreferences } from '../../preferences/AppPreferences';
import { Dialog } from '../../components/ui/Dialog';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { ComplianceRingsSvg } from '../../components/svg/VaultVisuals';
import { PageHeader } from '../../shell/PageHeader';
import { formatPoisha } from '../../core/money';
import {
  complianceApi,
  type ComplianceCalendarEvent,
  type ComplianceCategory,
  type ComplianceStatus,
  type ComplianceSummary,
  type GazettedHoliday,
  type StatutoryBody,
} from '../../compliance/api';

type CalendarViewMode = 'TIMELINE' | 'MATRIX';

function getDeadlineAction(category: ComplianceCategory): {
  to: string;
  shortCode: string;
  en: string;
  bn: string;
} {
  switch (category) {
    case 'VAT_91':
      return { to: '/app/reports?report=VAT_RETURN_DRAFT', shortCode: '9.1', en: 'Open Mushak 9.1 Return', bn: 'মূসক ৯.১ রিটার্ন খুলুন' };
    case 'VDS_DEPOSIT':
      return { to: '/app/treasury', shortCode: 'VDS', en: 'Assemble A-Challan', bn: 'এ-চালান তৈরি করুন' };
    case 'TDS_MONTHLY':
      return { to: '/app/treasury', shortCode: 'TDS', en: 'Assemble A-Challan', bn: 'এ-চালান তৈরি করুন' };
    case 'TDS_177':
      return { to: '/app/reports?report=SECTION_177_RETURN', shortCode: 's.177', en: 'Open Sec 177 Return', bn: 'ধারা ১৭৭ রিটার্ন খুলুন' };
    case 'AIT_Q':
      return { to: '/app/reports?report=QUARTERLY_TAX_RETURN', shortCode: 'AIT', en: 'Open Quarterly Return', bn: 'ত্রৈমাসিক রিটার্ন খুলুন' };
    case 'ANNUAL_TAX':
      return { to: '/app/reports?report=CORPORATE_TAX', shortCode: 'CIT', en: 'Open Corporate Tax s.163', bn: 'কর্পোরেট কর ধারা ১৬৩' };
    case 'RJSC_ANNUAL':
      return { to: '/app/setup', shortCode: 'RJSC', en: 'Open Company Setup', bn: 'কোম্পানি সেটআপ খুলুন' };
  }
}

export default function ComplianceCalendarPage() {
  const auth = useAuth();
  const { locale, publishToast } = usePreferences();
  const L = useCallback((en: string, bn: string) => (locale === 'bn-BD' ? bn : en), [locale]);

  const [viewMode, setViewMode] = useState<CalendarViewMode>('TIMELINE');
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [events, setEvents] = useState<ComplianceCalendarEvent[]>([]);
  const [summary, setSummary] = useState<ComplianceSummary | null>(null);
  const [holidays, setHolidays] = useState<GazettedHoliday[]>([]);

  // Filters
  const [filterBody, setFilterBody] = useState<StatutoryBody | 'ALL'>('ALL');
  const [filterStatus, setFilterStatus] = useState<ComplianceStatus | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Calendar Matrix Month Navigation (defaults to current date: November 2026)
  const [matrixDate, setMatrixDate] = useState(() => new Date('2026-11-01T00:00:00Z'));

  // Filing Modal State
  const [filingModalEvent, setFilingModalEvent] = useState<ComplianceCalendarEvent | null>(null);
  const [filingAckRef, setFilingAckRef] = useState('');
  const [filingNotes, setFilingNotes] = useState('');
  const [filingLockPeriod, setFilingLockPeriod] = useState(true);
  const [filingSubmitting, setFilingSubmitting] = useState(false);

  const companyId = auth.activeCompany?.id;

  const loadData = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    try {
      const [sumRes, evtsRes, holsRes] = await Promise.all([
        complianceApi.getSummary(companyId).catch(() => ({ summary: null })),
        complianceApi.listEvents(companyId).catch(() => ({ events: [] })),
        complianceApi.listHolidays(companyId).catch(() => ({ holidays: [] })),
      ]);

      setSummary(sumRes.summary);
      setEvents(evtsRes.events);
      setHolidays(holsRes.holidays);

      // If no events generated yet, auto-trigger generation
      if (evtsRes.events.length === 0) {
        const genRes = await complianceApi.generateSchedule(companyId).catch(() => null);
        if (genRes?.events) {
          setEvents(genRes.events);
          const freshSum = await complianceApi.getSummary(companyId).catch(() => ({ summary: null }));
          setSummary(freshSum.summary);
        }
      }
    } catch (error) {
      publishToast({
        tone: 'error',
        title: L('Failed to load compliance calendar', 'সম্মতি ক্যালেন্ডার লোড করা যায়নি'),
        message: error instanceof Error ? error.message : L('Check network or permissions.', 'নেটওয়ার্ক বা অনুমতি পরীক্ষা করুন।'),
      });
    } finally {
      setLoading(false);
    }
  }, [companyId, publishToast, L]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleGenerate = async () => {
    if (!companyId) return;
    setGenerating(true);
    try {
      const res = await complianceApi.generateSchedule(companyId);
      setEvents(res.events);
      const sumRes = await complianceApi.getSummary(companyId);
      setSummary(sumRes.summary);
      publishToast({
        tone: 'success',
        title: L('Statutory schedule refreshed', 'সংবিধিবদ্ধ সময়সূচি রিফ্রেশ করা হয়েছে'),
        message: L(
          `Generated / updated ${res.generatedCount} statutory compliance deadlines with holiday advancement.`,
          `ছুটির সমন্বয়সহ ${res.generatedCount}টি সংবিধিবদ্ধ সম্মতি সময়সীমা হালনাগাদ করা হয়েছে।`,
        ),
      });
    } catch (error) {
      publishToast({
        tone: 'error',
        title: L('Failed to refresh schedule', 'সময়সূচি রিফ্রেশ ব্যর্থ'),
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setGenerating(false);
    }
  };

  const canExportCsv = auth.hasCompanyPermission('EXPORT_DATA');

  const handleExportCsv = async () => {
    if (!companyId || !canExportCsv) return;
    setExporting(true);
    try {
      const response = await complianceApi.exportEventsCsv(companyId, {
        ...(filterBody !== 'ALL' ? { statutoryBody: filterBody } : {}),
        ...(filterStatus !== 'ALL' && filterStatus !== 'OVERDUE' ? { status: filterStatus } : {}),
      });
      const blob = new Blob([response.text], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = response.filename ?? `compliance-calendar-${new Date().toISOString().slice(0, 10)}.csv`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      publishToast({
        tone: 'error',
        title: L('Failed to export compliance schedule', 'সম্মতি তফসিল রপ্তানি ব্যর্থ'),
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setExporting(false);
    }
  };

  const openFilingModal = (event: ComplianceCalendarEvent) => {
    setFilingModalEvent(event);
    setFilingAckRef(event.filingReference || '');
    setFilingNotes(event.notes || '');
    setFilingLockPeriod(event.autoLockPeriodOnExpiry);
  };

  const handleConfirmFiling = async () => {
    if (!companyId || !filingModalEvent) return;
    if (!filingAckRef.trim()) {
      publishToast({
        tone: 'warning',
        title: L('Filing reference required', 'দাখিল রেফারেন্স আবশ্যক'),
        message: L('Enter the official NBR acknowledgement / challan reference number.', 'অফিসিয়াল এনবিআর প্রাপ্তি স্বীকার / চালান নম্বর লিখুন।'),
      });
      return;
    }

    setFilingSubmitting(true);
    try {
      const res = await complianceApi.fileEvent(companyId, filingModalEvent.id, {
        filingReference: filingAckRef.trim(),
        notes: filingNotes.trim() || null,
        lockPeriod: filingLockPeriod,
      });

      setEvents((prev) => prev.map((e) => (e.id === res.event.id ? res.event : e)));
      const sumRes = await complianceApi.getSummary(companyId).catch(() => null);
      if (sumRes?.summary) setSummary(sumRes.summary);

      const periodLock = res.periodLock;
      const lockAttempted = Boolean(periodLock?.requested ?? (filingLockPeriod && filingModalEvent.periodId));
      const periodLocked = Boolean(periodLock ? periodLock.locked : filingLockPeriod && filingModalEvent.periodId);
      const alreadyLocked = periodLock?.reasonCode === 'PERIOD_ALREADY_LOCKED';

      const localizedPeriodLockNotice = (() => {
        switch (periodLock?.reasonCode) {
          case 'CLOSE_WORKFLOW_REQUIRED':
            return L(
              `Filing ACK #${filingAckRef} recorded; period stayed open because a submitted close run is required before locking.`,
              `প্রাপ্তি নম্বর #${filingAckRef} নথিভুক্ত হয়েছে; লক করার আগে একটি জমাকৃত ক্লোজ রান প্রয়োজন হওয়ায় হিসাবকাল খোলা রয়েছে।`,
            );
          case 'CLOSE_CHECKER_REQUIRED':
            return L(
              `Filing ACK #${filingAckRef} recorded; period stayed open because locking requires close-checker authorization.`,
              `প্রাপ্তি নম্বর #${filingAckRef} নথিভুক্ত হয়েছে; হিসাবকাল লক করতে ক্লোজ-চেকার অনুমোদন প্রয়োজন হওয়ায় এটি খোলা রয়েছে।`,
            );
          case 'CLOSE_SELF_APPROVAL':
            return L(
              `Filing ACK #${filingAckRef} recorded; period stayed open because the close maker cannot approve the same close run.`,
              `প্রাপ্তি নম্বর #${filingAckRef} নথিভুক্ত হয়েছে; ক্লোজ প্রস্তুতকারী নিজে অনুমোদন করতে পারেন না বলে হিসাবকাল খোলা রয়েছে।`,
            );
          case 'CLOSE_CHECKS_FAILED':
            return L(
              `Filing ACK #${filingAckRef} recorded; period stayed open because blocking close control checks failed.`,
              `প্রাপ্তি নম্বর #${filingAckRef} নথিভুক্ত হয়েছে; বাধ্যতামূলক ক্লোজ নিয়ন্ত্রণ যাচাই ব্যর্থ হওয়ায় হিসাবকাল খোলা রয়েছে।`,
            );
          case 'CLOSE_RUN_PERIOD_MISMATCH':
            return L(
              `Filing ACK #${filingAckRef} recorded; period stayed open because the specified close run belongs to another period.`,
              `প্রাপ্তি নম্বর #${filingAckRef} নথিভুক্ত হয়েছে; নির্ধারিত ক্লোজ রান অন্য হিসাবকালের হওয়ায় হিসাবকাল খোলা রয়েছে।`,
            );
          case 'NO_LINKED_PERIOD':
            return L(
              `Filing ACK #${filingAckRef} recorded; no accounting period is linked to this obligation.`,
              `প্রাপ্তি নম্বর #${filingAckRef} নথিভুক্ত হয়েছে; এই দায়বদ্ধতার সাথে কোনো হিসাবকাল সংযুক্ত নয়।`,
            );
          default:
            return L(
              `Filing ACK #${filingAckRef} recorded, but the accounting period remained open pending close approval.`,
              `প্রাপ্তি নম্বর #${filingAckRef} নথিভুক্ত হয়েছে, তবে ক্লোজ অনুমোদন বাকি থাকায় হিসাবকাল খোলা রয়েছে।`,
            );
        }
      })();

      publishToast({
        tone: periodLocked || alreadyLocked ? 'success' : lockAttempted ? 'warning' : 'success',
        title: periodLocked
          ? L('Filing confirmed & period locked', 'দাখিল নিশ্চিত ও হিসাবকাল লক হয়েছে')
          : alreadyLocked
            ? L('Filing recorded; period already locked', 'দাখিল নথিভুক্ত; হিসাবকাল আগে থেকেই লক রয়েছে')
            : lockAttempted
              ? L('Filing recorded; period kept open', 'দাখিল নথিভুক্ত; হিসাবকাল খোলা রাখা হয়েছে')
              : L('Filing confirmed & recorded', 'দাখিল নিশ্চিত ও নথিভুক্ত হয়েছে'),
        message: periodLocked
          ? L(
              `Filing ACK #${filingAckRef} recorded and accounting period locked.`,
              `প্রাপ্তি নম্বর #${filingAckRef} নথিভুক্ত এবং হিসাবকাল লক করা হয়েছে।`,
            )
          : alreadyLocked
            ? L(
                `Filing ACK #${filingAckRef} recorded; the linked accounting period was already locked.`,
                `প্রাপ্তি নম্বর #${filingAckRef} নথিভুক্ত হয়েছে; সংযুক্ত হিসাবকাল ইতিমধ্যেই লক করা ছিল।`,
              )
            : lockAttempted
              ? localizedPeriodLockNotice
              : L(
                  `Filing ACK #${filingAckRef} recorded successfully.`,
                  `প্রাপ্তি নম্বর #${filingAckRef} সফলভাবে নথিভুক্ত হয়েছে।`,
                ),
      });
      setFilingModalEvent(null);
    } catch (error) {
      publishToast({
        tone: 'error',
        title: L('Filing recording failed', 'দাখিল নথিভুক্তকরণ ব্যর্থ'),
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setFilingSubmitting(false);
    }
  };

  // Filtered Events
  const filteredEvents = useMemo(() => {
    return events.filter((e) => {
      if (filterBody !== 'ALL' && e.statutoryBody !== filterBody) return false;
      if (filterStatus !== 'ALL' && e.status !== filterStatus) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = e.titleEn.toLowerCase().includes(q) || e.titleBn.toLowerCase().includes(q);
        const matchesCategory = e.category.toLowerCase().includes(q);
        const matchesPeriod = e.periodLabel?.toLowerCase().includes(q);
        if (!matchesTitle && !matchesCategory && !matchesPeriod) return false;
      }
      return true;
    });
  }, [events, filterBody, filterStatus, searchQuery]);

  // Group events by Month for Timeline Grid
  const timelineGroups = useMemo(() => {
    const groups: Record<string, { labelEn: string; labelBn: string; events: ComplianceCalendarEvent[] }> = {};
    for (const evt of filteredEvents) {
      const [yearStr, monthStr] = evt.adjustedDeadline.split('-');
      const y = parseInt(yearStr || '2026', 10);
      const m = parseInt(monthStr || '1', 10) - 1;
      const key = `${y}-${String(m + 1).padStart(2, '0')}`;
      if (!groups[key]) {
        const d = new Date(Date.UTC(y, m, 1));
        const en = d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
        const bn = d.toLocaleDateString('bn-BD', { month: 'long', year: 'numeric', timeZone: 'UTC' });
        groups[key] = { labelEn: en, labelBn: bn, events: [] };
      }
      groups[key]!.events.push(evt);
    }
    return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b));
  }, [filteredEvents]);

  // Calendar Matrix Month Grid Computations
  const matrixYear = matrixDate.getUTCFullYear();
  const matrixMonth = matrixDate.getUTCMonth(); // 0-indexed
  const matrixMonthLabelEn = matrixDate.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const matrixMonthLabelBn = matrixDate.toLocaleDateString('bn-BD', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  const holidayDateMap = useMemo(() => {
    const map = new Map<string, GazettedHoliday>();
    for (const h of holidays) {
      map.set(h.holidayDate, h);
    }
    return map;
  }, [holidays]);

  const eventDateMap = useMemo(() => {
    const map = new Map<string, ComplianceCalendarEvent[]>();
    for (const e of events) {
      const existing = map.get(e.adjustedDeadline) ?? [];
      existing.push(e);
      map.set(e.adjustedDeadline, existing);
    }
    return map;
  }, [events]);

  const daysInMatrixMonth = useMemo(() => {
    const firstDay = new Date(Date.UTC(matrixYear, matrixMonth, 1));
    const startingDayOfWeek = firstDay.getUTCDay(); // 0 (Sun) to 6 (Sat)
    const daysInCurrent = new Date(Date.UTC(matrixYear, matrixMonth + 1, 0)).getUTCDate();

    const cells: Array<{
      dateIso: string;
      dayNumber: number;
      isCurrentMonth: boolean;
      isWeekend: boolean; // Friday (5) or Saturday (6)
      holiday: GazettedHoliday | null;
      events: ComplianceCalendarEvent[];
    }> = [];

    // Leading padding from prior month
    const prevMonthDays = new Date(Date.UTC(matrixYear, matrixMonth, 0)).getUTCDate();
    for (let i = startingDayOfWeek - 1; i >= 0; i--) {
      const dNum = prevMonthDays - i;
      const d = new Date(Date.UTC(matrixYear, matrixMonth - 1, dNum));
      const iso = d.toISOString().slice(0, 10);
      const isWeekend = d.getUTCDay() === 5 || d.getUTCDay() === 6;
      cells.push({
        dateIso: iso,
        dayNumber: dNum,
        isCurrentMonth: false,
        isWeekend,
        holiday: holidayDateMap.get(iso) ?? null,
        events: eventDateMap.get(iso) ?? [],
      });
    }

    // Days in current month
    for (let dNum = 1; dNum <= daysInCurrent; dNum++) {
      const d = new Date(Date.UTC(matrixYear, matrixMonth, dNum));
      const iso = d.toISOString().slice(0, 10);
      const isWeekend = d.getUTCDay() === 5 || d.getUTCDay() === 6;
      cells.push({
        dateIso: iso,
        dayNumber: dNum,
        isCurrentMonth: true,
        isWeekend,
        holiday: holidayDateMap.get(iso) ?? null,
        events: eventDateMap.get(iso) ?? [],
      });
    }

    // Trailing padding to fill 35 or 42 cells (7 columns)
    const totalNeeded = cells.length <= 35 ? 35 : 42;
    const remaining = totalNeeded - cells.length;
    for (let dNum = 1; dNum <= remaining; dNum++) {
      const d = new Date(Date.UTC(matrixYear, matrixMonth + 1, dNum));
      const iso = d.toISOString().slice(0, 10);
      const isWeekend = d.getUTCDay() === 5 || d.getUTCDay() === 6;
      cells.push({
        dateIso: iso,
        dayNumber: dNum,
        isCurrentMonth: false,
        isWeekend,
        holiday: holidayDateMap.get(iso) ?? null,
        events: eventDateMap.get(iso) ?? [],
      });
    }

    return cells;
  }, [matrixYear, matrixMonth, holidayDateMap, eventDateMap]);

  const bodyBadgeClass = (body: StatutoryBody) => {
    switch (body) {
      case 'NBR_VAT':
        return 'bg-ql-info-soft text-ql-ink border-ql-info/35';
      case 'NBR_TAX':
        return 'bg-ql-brand-soft text-ql-ink border-ql-brand/35';
      case 'RJSC':
        return 'bg-ql-warning-soft text-ql-ink border-ql-warning/35';
      default:
        return 'bg-ql-surface-muted text-ql-ink-muted border-ql-border';
    }
  };

  const statusBadge = (status: ComplianceStatus, daysRemaining: number) => {
    if (status === 'FILED') {
      return (
        <span className="ql-badge ql-badge-success flex items-center gap-1">
          <CheckCircle2 size={12} aria-hidden /> {L('Filed', 'দাখিলকৃত')}
        </span>
      );
    }
    if (status === 'PREPARED') {
      return (
        <span className="ql-badge ql-badge-info flex items-center gap-1">
          <Clock size={12} aria-hidden /> {L('Prepared', 'প্রস্তুত')}
        </span>
      );
    }
    if (status === 'OVERDUE' || daysRemaining < 0) {
      return (
        <span className="ql-badge ql-badge-danger flex items-center gap-1">
          <AlertTriangle size={12} aria-hidden /> {L('Overdue', 'বিলম্বিত')}
        </span>
      );
    }
    if (daysRemaining <= 7) {
      return (
        <span className="ql-badge ql-badge-warn flex items-center gap-1">
          <Clock size={12} aria-hidden /> {L('Due Soon', 'শীঘ্রই প্রদেয়')}
        </span>
      );
    }
    return (
      <span className="ql-badge ql-badge-neutral flex items-center gap-1">
        <Clock size={12} aria-hidden /> {L('Pending', 'অপেক্ষমান')}
      </span>
    );
  };

  const countdownBadge = (daysRemaining: number) => {
    if (daysRemaining > 7) {
      return (
        <span className="ql-badge ql-badge-success text-[12px]">
          {L(`Due in ${daysRemaining}d`, `${daysRemaining} দিনে বাকি`)}
        </span>
      );
    }
    if (daysRemaining > 0) {
      return (
        <span className="ql-badge ql-badge-warn text-[12px]">
          {L(`Due in ${daysRemaining}d`, `${daysRemaining} দিনে বাকি`)}
        </span>
      );
    }
    if (daysRemaining === 0) {
      return (
        <span className="ql-badge ql-badge-warn text-[12px] font-bold">
          {L('Due Today', 'আজকেই প্রদেয়')}
        </span>
      );
    }
    return (
      <span className="ql-badge ql-badge-danger text-[12px] font-bold">
        {L(`${Math.abs(daysRemaining)}d overdue`, `${Math.abs(daysRemaining)} দিন বিলম্বিত`)}
      </span>
    );
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* 1. Unified Terra Page Header */}
      <PageHeader
        eyebrow={L('Statutory Calendar · Ordinance 38/2026', 'সংবিধিবদ্ধ তফসিল · অধ্যাদেশ ৩৮/২০২৬')}
        title={L('Statutory Compliance Calendar', 'সংবিধিবদ্ধ সম্মতি ক্যালেন্ডার')}
        description={L(
          'Holiday-adjusted statutory deadlines for NBR VAT, Tax and RJSC.',
          'ছুটি সমন্বিত এনবিআর মূসক, আয়কর ও আরজেএসসি সময়সীমা।',
        )}
        meta={
          <>
            <span className="ql-badge ql-badge-brand text-[12px]">Ordinance 38/2026</span>
            {summary ? (
              <span className="ql-badge ql-badge-accent ql-num text-[12px]">
                {summary.counts.filed}/{summary.counts.total} {L('filed', 'দাখিলকৃত')}
              </span>
            ) : null}
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* Dual View Mode Switcher */}
            <div className="ql-seg flex items-center p-0.5">
              <button
                type="button"
                aria-pressed={viewMode === 'TIMELINE'}
                data-active={viewMode === 'TIMELINE'}
                onClick={() => setViewMode('TIMELINE')}
                className="ql-seg-item flex min-h-9 items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold"
              >
                <CalendarDays size={14} aria-hidden />
                <span>{L('Timeline Grid', 'টাইমলাইন গ্রিড')}</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'MATRIX'}
                data-active={viewMode === 'MATRIX'}
                onClick={() => setViewMode('MATRIX')}
                className="ql-seg-item flex min-h-9 items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold"
              >
                <CalendarCheck2 size={14} aria-hidden />
                <span>{L('Calendar Matrix', 'ক্যালেন্ডার ম্যাট্রিক্স')}</span>
              </button>
            </div>

            {/* Refresh / Generate Button */}
            <button
              type="button"
              onClick={handleGenerate}
              disabled={generating}
              aria-label={L('Recalculate statutory deadlines and holiday shifts', 'সংবিধিবদ্ধ সময়সীমা ও ছুটির সমন্বয় পুনঃগণনা')}
              className="ql-btn ql-btn-secondary min-h-10 text-[13px]"
            >
              <RefreshCw size={14} className={generating ? 'animate-spin' : ''} aria-hidden />
              <span className="hidden sm:inline">{L('Refresh Schedule', 'তফসিল রিফ্রেশ')}</span>
            </button>

            {canExportCsv ? (
              <button
                type="button"
                onClick={() => void handleExportCsv()}
                disabled={exporting || loading}
                aria-label={L('Export statutory compliance schedule CSV', 'সংবিধিবদ্ধ সম্মতি তফসিল সিএসভি রপ্তানি')}
                className="ql-btn ql-btn-secondary min-h-10 text-[13px]"
              >
                <Download size={14} aria-hidden />
                <span className="hidden sm:inline">{L('Export CSV', 'সিএসভি রপ্তানি')}</span>
              </button>
            ) : null}
          </div>
        }
      />

      {/* 2. Quick Return & Treasury Workbenches Strip */}
      <div className="ql-card flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <span className="text-[12px] font-semibold text-ql-ink-muted">
          {L('Direct Return & Challan Workbenches:', 'সরাসরি রিটার্ন ও চালান ওয়ার্কবেঞ্চ:')}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/app/reports?report=VAT_RETURN_DRAFT" className="ql-scenario-chip min-h-9 hover:border-ql-brand">
            <FileCheck2 size={12} aria-hidden /> {L('Mushak 9.1 Return', 'মূসক ৯.১ রিটার্ন')}
          </Link>
          <Link to="/app/reports?report=SECTION_177_RETURN" className="ql-scenario-chip min-h-9 hover:border-ql-brand">
            <Scale size={12} aria-hidden /> {L('Monthly TDS (s.177)', 'মাসিক টিডিএস (ধারা ১৭৭)')}
          </Link>
          <Link to="/app/reports?report=QUARTERLY_TAX_RETURN" className="ql-scenario-chip min-h-9 hover:border-ql-brand">
            <CalendarDays size={12} aria-hidden /> {L('Quarterly Return (Q1–Q4)', 'ত্রৈমাসিক রিটার্ন (Q1–Q4)')}
          </Link>
          <Link to="/app/treasury" className="ql-scenario-chip min-h-9 hover:border-ql-brand">
            <Building2 size={12} aria-hidden /> {L('Treasury Challans', 'ট্রেজারি চালান')}
          </Link>
        </div>
      </div>

      {/* 3. Terra Readiness Ring + 4-Card Executive KPI Strip */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(280px,0.9fr)_2.1fr]">
        <div className="ql-card flex items-center gap-4 p-4 sm:p-5">
          <div className="shrink-0">
            <ComplianceRingsSvg
              size={146}
              centerValue={`${summary?.filedOnTimeRate ?? 100}%`}
              centerLabel={L('On-Time', 'সম্মত')}
              items={[
                {
                  id: 'filed',
                  label: L('Filed', 'দাখিল'),
                  value: summary && summary.counts.total > 0
                    ? Math.round((summary.counts.filed / summary.counts.total) * 100)
                    : 100,
                  tone: '#0A8172',
                },
                {
                  id: 'prepared',
                  label: L('Prepared', 'প্রস্তুত'),
                  value: summary && summary.counts.total > 0
                    ? Math.round(((summary.counts.filed + summary.counts.prepared) / summary.counts.total) * 100)
                    : 100,
                  tone: '#0FAE9A',
                },
                {
                  id: 'current',
                  label: L('In Window', 'সময়সীমায়'),
                  value: summary && summary.counts.total > 0
                    ? Math.max(0, Math.round(((summary.counts.total - summary.counts.overdue) / summary.counts.total) * 100))
                    : 100,
                  tone: '#0A2B54',
                },
              ]}
            />
          </div>
          <div className="min-w-0 flex-1 space-y-2.5">
            <div>
              <p className="ql-terra-eyebrow">
                {L('Filing Readiness', 'দাখিল প্রস্তুতি')}
              </p>
              <p className="mt-0.5 text-[13px] font-medium text-ql-ink">
                {summary
                  ? L(
                      `${summary.counts.filed} of ${summary.counts.total} obligations filed`,
                      `${summary.counts.total}টির মধ্যে ${summary.counts.filed}টি দাখিলকৃত`,
                    )
                  : L('Calculating schedule…', 'তফসিল গণনা হচ্ছে…')}
              </p>
            </div>
            {[
              { label: L('Filed', 'দাখিলকৃত'), count: summary?.counts.filed ?? 0, tone: 'bg-ql-accent' },
              { label: L('Prepared', 'প্রস্তুত'), count: summary?.counts.prepared ?? 0, tone: 'bg-ql-brand' },
              { label: L('Pending', 'অপেক্ষমান'), count: summary?.counts.pending ?? 0, tone: 'bg-ql-warning' },
              { label: L('Overdue', 'বিলম্বিত'), count: summary?.counts.overdue ?? 0, tone: 'bg-ql-danger' },
            ].map((bar) => {
              const totalCount = Math.max(summary?.counts.total ?? 1, 1);
              const pct = Math.min(100, Math.round((bar.count / totalCount) * 100));
              return (
                <div key={bar.label} className="space-y-1">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="text-ql-ink-muted">{bar.label}</span>
                    <span className="ql-num font-semibold text-ql-ink">{bar.count}</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-ql-surface-muted">
                    <div className={`h-full rounded-full transition-all ${bar.tone}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {/* KPI Card 1: Next Statutory Deadline */}
        <div className="ql-card flex flex-col justify-between p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-ql-ink-muted">
              {L('Next Statutory Deadline', 'পরবর্তী সংবিধিবদ্ধ সময়সীমা')}
            </span>
            <span className="grid h-7 w-7 place-items-center rounded-full bg-ql-info-soft text-ql-info">
              <CalendarClock size={15} aria-hidden />
            </span>
          </div>
          <div className="mt-3">
            {summary?.nextDeadline ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-base font-bold text-ql-ink">
                    {summary.nextDeadline.titleEn.split('(')[0]?.trim()}
                  </span>
                  {countdownBadge(summary.nextDeadline.daysRemaining)}
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="ql-num text-sm font-semibold text-ql-brand">
                    {summary.nextDeadline.adjustedDeadline}
                  </span>
                  {summary.nextDeadline.isShifted ? (
                    <span className="rounded bg-ql-warning-soft px-1.5 py-0.5 text-[12px] font-bold text-ql-ink">
                      +{summary.nextDeadline.shiftDays}d {L('Shift', 'সমন্বিত')}
                    </span>
                  ) : null}
                </div>
                {summary.nextDeadline.shiftCallout ? (
                  <p className="mt-1 text-[12px] text-ql-warning">
                    {summary.nextDeadline.shiftCallout}
                  </p>
                ) : (
                  <p className="mt-1 text-[12px] text-ql-ink-muted">
                    {summary.nextDeadline.periodLabel ?? L('Current tax period', 'বর্তমান কর মেয়াদ')}
                  </p>
                )}
              </>
            ) : (
              <p className="text-[13px] text-ql-ink-muted">{L('All obligations up to date', 'সকল দায় হালনাগাদ রয়েছে')}</p>
            )}
          </div>
        </div>

        {/* KPI Card 2: Total Withheld TDS/VDS Pending Deposit (BDT) */}
        <div className="ql-card flex flex-col justify-between p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-ql-ink-muted">
              {L('Pending Withheld TDS/VDS (BDT)', 'জমা বাকি মোট উৎসে ভ্যাট ও কর')}
            </span>
            <span className="grid h-7 w-7 place-items-center rounded-full bg-ql-warning-soft text-ql-warning">
              <Scale size={15} aria-hidden />
            </span>
          </div>
          <div className="mt-3">
            <p className="ql-num text-xl font-bold tracking-tight text-ql-ink">
              {formatPoisha(BigInt(summary?.totalWithheldPendingDepositPoisha ?? '0'), {
                locale,
                showSymbol: true,
                grouping: 'LAKH_CRORE',
              })}
            </p>
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {L('Pending A-Challan deposit (GL 2130, 2140, 2141)', 'এ-চালান জমাকৃত ব্যতিরেকে (খতিয়ান ২১৩০, ২১৪০, ২১৪১)')}
            </p>
          </div>
        </div>

        {/* KPI Card 3: Holiday-Shifted Deadlines */}
        <div className="ql-card flex flex-col justify-between p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-ql-ink-muted">
              {L('Holiday-Shifted Deadlines', 'ছুটির কারণে স্থানান্তরিত সময়সীমা')}
            </span>
            <span className="grid h-7 w-7 place-items-center rounded-full bg-ql-success-soft text-ql-success">
              <ShieldCheck size={15} aria-hidden />
            </span>
          </div>
          <div className="mt-3">
            <div className="flex items-baseline gap-2">
              <span className="ql-num text-xl font-bold text-ql-ink">
                {summary?.holidayShiftedCount ?? 0}
              </span>
              <span className="text-[12px] text-ql-ink-muted">
                {L('obligations advanced', 'সময়সীমা সমন্বিত')}
              </span>
            </div>
            <p className="mt-1 text-[12px] text-ql-success">
              {L('Fri–Sat weekend & holiday shifts active.', 'শুক্র-শনি ও সরকারি ছুটি সমন্বিত।')}
            </p>
          </div>
        </div>

        {/* KPI Card 4: Filed On-Time Rate */}
        <div className="ql-card flex flex-col justify-between p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-ql-ink-muted">
              {L('Filed On-Time Rate', 'যথাসময়ে দাখিলের হার')}
            </span>
            <span className="grid h-7 w-7 place-items-center rounded-full bg-ql-success-soft text-ql-success">
              <CheckCircle2 size={15} aria-hidden />
            </span>
          </div>
          <div className="mt-3">
            <div className="flex items-baseline gap-2">
              <span className="ql-num text-xl font-bold text-ql-ink">
                {summary?.filedOnTimeRate ?? 100}%
              </span>
              <span className="ql-badge ql-badge-success text-[12px]">
                {L('On schedule', 'সম্মত')}
              </span>
            </div>
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {L(
                `${summary?.counts.filed ?? 0} of ${summary?.counts.total ?? 0} filed within adjusted deadlines.`,
                `${summary?.counts.total ?? 0}টির মধ্যে ${summary?.counts.filed ?? 0}টি যথাসময়ে দাখিল করা হয়েছে।`,
              )}
            </p>
          </div>
        </div>
      </div>
      </div>

      {/* 3. Filter Bar */}
      <div className="flex flex-col gap-3 rounded-ql border border-ql-border bg-ql-surface p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1 text-[12px] font-semibold text-ql-ink-muted">
            <Filter size={14} aria-hidden /> {L('Filters:', 'ফিল্টার:')}
          </span>

          {/* Authority Filter */}
          <select
            aria-label={L('Filter by statutory authority', 'কর্তৃপক্ষ অনুযায়ী ফিল্টার')}
            value={filterBody}
            onChange={(e) => setFilterBody(e.target.value as StatutoryBody | 'ALL')}
            className="min-h-11 rounded-ql-control border border-ql-border bg-ql-surface px-3 text-[13px] text-ql-ink hover:border-ql-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
          >
            <option value="ALL">{L('All Authorities', 'সকল কর্তৃপক্ষ')}</option>
            <option value="NBR_VAT">NBR VAT (মূসক)</option>
            <option value="NBR_TAX">NBR Tax (আয়কর)</option>
            <option value="RJSC">RJSC (আরজেএসসি)</option>
          </select>

          {/* Status Filter */}
          <select
            aria-label={L('Filter by filing status', 'অবস্থা অনুযায়ী ফিল্টার')}
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as ComplianceStatus | 'ALL')}
            className="min-h-11 rounded-ql-control border border-ql-border bg-ql-surface px-3 text-[13px] text-ql-ink hover:border-ql-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
          >
            <option value="ALL">{L('All Statuses', 'সকল অবস্থা')}</option>
            <option value="PENDING">{L('Pending', 'অপেক্ষমান')}</option>
            <option value="PREPARED">{L('Prepared', 'প্রস্তুত')}</option>
            <option value="FILED">{L('Filed', 'দাখিলকৃত')}</option>
            <option value="OVERDUE">{L('Overdue', 'বিলম্বিত')}</option>
          </select>
        </div>

        {/* Search Input */}
        <div className="w-full sm:w-64">
          <input
            type="text"
            aria-label={L('Search obligations or forms', 'দায় বা ফরম খুঁজুন')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={L('Search obligations, forms…', 'দায় বা ফরম খুঁজুন…')}
            className="min-h-11 w-full rounded-ql-control border border-ql-border bg-ql-surface px-3 text-[13px] text-ql-ink placeholder:text-ql-ink-subtle focus-visible:border-ql-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
          />
        </div>
      </div>

      {/* 4. Main Body: Timeline Grid or Calendar Matrix */}
      {loading ? (
        <div className="ql-card ql-card-pad space-y-3" aria-busy="true" aria-live="polite">
          <span className="sr-only">{L('Loading statutory compliance calendar…', 'সংবিধিবদ্ধ সম্মতি ক্যালেন্ডার লোড হচ্ছে…')}</span>
          <div className="ql-skeleton h-5 w-52" />
          <div className="ql-skeleton h-16 w-full" />
          <div className="ql-skeleton h-16 w-full" />
          <div className="ql-skeleton h-16 w-full" />
        </div>
      ) : viewMode === 'TIMELINE' ? (
        /* ======================== VIEW 1: STATUTORY TIMELINE GRID ======================== */
        <div className="space-y-6">
          {timelineGroups.length === 0 ? (
            <div className="grid h-48 place-items-center rounded-ql border border-dashed border-ql-border bg-ql-surface p-6 text-center">
              <p className="text-[13px] text-ql-ink-muted">
                {L('No compliance deadlines match the selected filter criteria.', 'নির্বাচিত ফিল্টারের সাথে কোনো সংবিধিবদ্ধ সময়সীমা মেলেনি।')}
              </p>
            </div>
          ) : (
            timelineGroups.map(([monthKey, group]) => (
              <div key={monthKey} className="overflow-hidden rounded-ql border border-ql-border bg-ql-surface shadow-sm">
                <div className="flex items-center justify-between border-b border-ql-border bg-ql-surface-muted/60 px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <CalendarDays size={16} className="text-ql-brand" />
                    <h2 className="text-sm font-bold text-ql-ink">{L(group.labelEn, group.labelBn)}</h2>
                  </div>
                  <span className="text-[12px] font-medium text-ql-ink-muted">
                    {group.events.length} {L('obligations', 'দায়')}
                  </span>
                </div>

                <div className="divide-y divide-ql-border">
                  {group.events.map((evt) => {
                    const action = getDeadlineAction(evt.category);
                    return (
                    <div
                      key={evt.id}
                      className="flex flex-col gap-3 p-4 transition-colors hover:bg-ql-surface-muted/30 lg:flex-row lg:items-center lg:justify-between"
                    >
                      {/* Left: Authority & Title */}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center rounded border px-2 py-0.5 text-[12px] font-semibold ${bodyBadgeClass(
                              evt.statutoryBody,
                            )}`}
                          >
                            {evt.statutoryBody === 'NBR_VAT'
                              ? 'NBR VAT'
                              : evt.statutoryBody === 'NBR_TAX'
                                ? 'NBR Tax'
                                : 'RJSC'}
                          </span>
                          <Link
                            to={action.to}
                            className="text-[13px] font-bold text-ql-ink hover:text-ql-brand hover:underline"
                          >
                            {L(evt.titleEn, evt.titleBn)}
                          </Link>
                          {evt.periodLabel ? (
                            <span className="rounded bg-ql-surface-muted px-1.5 py-0.5 text-[12px] text-ql-ink-muted">
                              {evt.periodLabel}
                            </span>
                          ) : null}
                          {statusBadge(evt.status, evt.daysRemaining)}
                        </div>

                        {/* Statutory vs Adjusted Dates & Holiday Shift Callout */}
                        <div className="flex flex-wrap items-center gap-2 text-[12px]">
                          {evt.isShifted ? (
                            <div className="flex flex-wrap items-center gap-1.5 rounded border border-ql-warning/35 bg-ql-warning-soft px-2 py-0.5 text-ql-ink">
                              <ShieldCheck size={13} className="text-ql-warning" aria-hidden />
                              <span className="font-semibold">{evt.shiftCallout}</span>
                              <span className="ql-num rounded bg-ql-surface/80 px-1.5 py-0.5 text-[12px] font-bold text-ql-ink">
                                +{evt.shiftDays}d {L('Shift', 'সমন্বিত')}
                              </span>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5 text-ql-ink-muted">
                              <span>
                                {L('Statutory Deadline:', 'সংবিধিবদ্ধ সময়সীমা:')}{' '}
                                <strong className="ql-num text-ql-ink">{evt.adjustedDeadline}</strong>
                              </span>
                            </div>
                          )}

                          {countdownBadge(evt.daysRemaining)}
                        </div>
                      </div>

                      {/* Middle: Period-Bounded GL Estimated Liability */}
                      <div className="shrink-0 text-left lg:text-right">
                        <div className="flex flex-wrap items-center gap-1.5 lg:justify-end">
                          <p className="text-[12px] font-medium text-ql-ink-muted">
                            {L('Estimated Liability', 'আনুমানিক প্রদেয় দায়')}
                          </p>
                          {evt.status === 'FILED' ? (
                            <span className="ql-badge ql-badge-success text-[12px]">
                              {L('Frozen at filing', 'দাখিলে স্থিরকৃত')}
                            </span>
                          ) : null}
                        </div>
                        <p className="ql-num ql-money text-sm font-bold text-ql-ink">
                          {formatPoisha(BigInt(evt.estimatedLiabilityPoisha), {
                            locale,
                            showSymbol: true,
                            grouping: 'LAKH_CRORE',
                          })}
                        </p>
                        {evt.liabilityWindow ? (
                          <p className="ql-num mt-0.5 text-[12px] text-ql-ink-muted">
                            {evt.liabilityWindow.from} – {evt.liabilityWindow.to}
                            {!evt.liabilityWindow.frozenAtFiling && evt.liabilityWindow.depositedPoisha !== '0'
                              ? ` · ${L('Deposited', 'জমাকৃত')} ${formatPoisha(BigInt(evt.liabilityWindow.depositedPoisha), {
                                  locale,
                                  showSymbol: true,
                                  grouping: 'LAKH_CRORE',
                                })}`
                              : ''}
                          </p>
                        ) : null}
                      </div>

                      {/* Right: Target Action Route & Filing ACK */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Link
                          to={action.to}
                          className="flex min-h-9 items-center gap-1.5 rounded-ql-control border border-ql-border px-3 text-[12px] font-medium text-ql-ink hover:bg-ql-surface-muted"
                        >
                          {evt.category === 'VAT_91' ? (
                            <FileCheck2 size={13} aria-hidden />
                          ) : evt.category === 'VDS_DEPOSIT' || evt.category === 'TDS_MONTHLY' || evt.category === 'RJSC_ANNUAL' ? (
                            <Building2 size={13} aria-hidden />
                          ) : evt.category === 'AIT_Q' ? (
                            <CalendarDays size={13} aria-hidden />
                          ) : (
                            <Scale size={13} aria-hidden />
                          )}
                          <span>{L(action.en, action.bn)}</span>
                        </Link>

                        {evt.status === 'FILED' ? (
                          <div className="flex min-h-9 items-center gap-1 rounded border border-ql-success/35 bg-ql-success-soft px-2.5 py-1 text-[12px] text-ql-ink">
                            <CheckCircle2 size={12} className="text-ql-success" aria-hidden />
                            <span className="ql-num font-semibold">ACK #{evt.filingReference}</span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openFilingModal(evt)}
                            className="flex min-h-9 items-center gap-1.5 rounded-ql-control bg-ql-brand px-3 text-[12px] font-medium text-ql-brand-ink shadow-sm hover:opacity-90"
                          >
                            <Lock size={13} aria-hidden />
                            <span>{L('Record NBR ACK # & Lock Period', 'এনবিআর রিসিট নথিভুক্ত ও লক')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        /* ======================== VIEW 2: INTERACTIVE CALENDAR MATRIX ======================== */
        <div className="overflow-hidden rounded-ql border border-ql-border bg-ql-surface shadow-sm">
          {/* Matrix Header Navigation */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ql-border bg-ql-surface-muted/60 px-4 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-base font-bold text-ql-ink">
                {L(matrixMonthLabelEn, matrixMonthLabelBn)}
              </h2>
              <span className="ql-badge ql-badge-neutral text-[12px]">
                {L('Friday & Saturday: Bangladesh Statutory Weekend', 'শুক্রবার ও শনিবার: সাপ্তাহিক সংবিধিবদ্ধ ছুটি')}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setMatrixDate(new Date(Date.UTC(matrixYear, matrixMonth - 1, 1)))}
                className="grid h-9 w-9 place-items-center rounded-ql-control border border-ql-border bg-ql-surface text-ql-ink hover:bg-ql-surface-muted"
                aria-label={L('Previous month', 'পূর্ববর্তী মাস')}
              >
                <ChevronLeft size={16} aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => setMatrixDate(new Date('2026-11-01T00:00:00Z'))}
                className="min-h-9 rounded-ql-control border border-ql-border bg-ql-surface px-3 py-1 text-[12px] font-medium text-ql-ink hover:bg-ql-surface-muted"
              >
                {L('Today', 'আজ')}
              </button>
              <button
                type="button"
                onClick={() => setMatrixDate(new Date(Date.UTC(matrixYear, matrixMonth + 1, 1)))}
                className="grid h-9 w-9 place-items-center rounded-ql-control border border-ql-border bg-ql-surface text-ql-ink hover:bg-ql-surface-muted"
                aria-label={L('Next month', 'পরবর্তী মাস')}
              >
                <ChevronRight size={16} aria-hidden />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <div className="min-w-[700px]">
              {/* Day of Week Headers */}
              <div className="grid grid-cols-7 border-b border-ql-border bg-ql-surface-muted/40 text-center text-[12px] font-bold text-ql-ink-muted">
                <div className="py-2">{L('Sun', 'রবি')}</div>
                <div className="py-2">{L('Mon', 'সোম')}</div>
                <div className="py-2">{L('Tue', 'মঙ্গল')}</div>
                <div className="py-2">{L('Wed', 'বুধ')}</div>
                <div className="py-2">{L('Thu', 'বৃহ')}</div>
                <div className="bg-ql-warning-soft py-2 text-ql-ink">
                  {L('Fri (Weekend)', 'শুক্র (সাপ্তাহিক ছুটি)')}
                </div>
                <div className="bg-ql-warning-soft py-2 text-ql-ink">
                  {L('Sat (Weekend)', 'শনি (সাপ্তাহিক ছুটি)')}
                </div>
              </div>

              {/* Matrix Cells */}
              <div className="grid grid-cols-7 divide-x divide-y divide-ql-border bg-ql-surface">
                {daysInMatrixMonth.map((cell) => {
                  const isToday = cell.dateIso === new Date().toISOString().slice(0, 10);
                  return (
                    <div
                      key={cell.dateIso}
                      className={`min-h-[112px] p-1.5 transition-colors ${
                        cell.isCurrentMonth ? 'bg-ql-surface' : 'bg-ql-surface-muted/30 text-ql-ink-subtle'
                      } ${cell.isWeekend ? 'bg-ql-warning-soft/35' : ''}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span
                          className={`ql-num grid h-6 w-6 place-items-center rounded-full text-[12px] font-semibold ${
                            isToday
                              ? 'bg-ql-brand font-bold text-ql-brand-ink'
                              : cell.isCurrentMonth
                                ? 'text-ql-ink'
                                : 'text-ql-ink-subtle'
                          }`}
                        >
                          {cell.dayNumber}
                        </span>

                        {cell.holiday ? (
                          <span className="rounded bg-ql-danger-soft px-1.5 py-0.5 text-[12px] font-semibold leading-tight text-ql-danger">
                            {L(cell.holiday.nameEn, cell.holiday.nameBn)}
                          </span>
                        ) : null}
                      </div>

                      {/* Obligations on this day */}
                      <div className="mt-1 space-y-1">
                        {cell.events.map((evt) => (
                          <button
                            key={evt.id}
                            type="button"
                            onClick={() => openFilingModal(evt)}
                            className={`w-full rounded border px-1.5 py-1 text-left text-[12px] font-medium leading-snug text-ql-ink transition-colors hover:border-ql-brand ${
                              evt.status === 'FILED'
                                ? 'border-ql-success/35 bg-ql-success-soft'
                                : evt.daysRemaining < 0
                                  ? 'border-ql-danger/35 bg-ql-danger-soft font-bold'
                                  : 'border-ql-info/35 bg-ql-info-soft'
                            }`}
                          >
                            <span className="mr-1 font-bold">
                              {getDeadlineAction(evt.category).shortCode}
                            </span>
                            <span>{L(evt.titleEn, evt.titleBn).split('(')[0]?.trim()}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 5. NBR Acknowledgement & Period Lock Modal */}
      {filingModalEvent ? (
        <Dialog
          open={Boolean(filingModalEvent)}
          onClose={() => setFilingModalEvent(null)}
          title={L('Record Statutory Filing & Acknowledgement', 'সংবিধিবদ্ধ দাখিল ও প্রাপ্তি স্বীকার নথিভুক্ত করুন')}
          description={L(
            'Enter the ACK reference and optionally lock the accounting period.',
            'প্রাপ্তি স্বীকার নম্বর লিখুন এবং প্রয়োজনে হিসাবকাল লক করুন।',
          )}
        >
          <div className="space-y-4 pt-2">
            {/* Obligation Summary Banner */}
            <div className="rounded-ql-card border border-ql-border bg-ql-surface-muted/50 p-3 text-[13px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-ql-ink">{L(filingModalEvent.titleEn, filingModalEvent.titleBn)}</span>
                <div className="flex items-center gap-2">
                  <Link
                    to={getDeadlineAction(filingModalEvent.category).to}
                    className="ql-badge ql-badge-neutral text-[12px] hover:border-ql-brand"
                  >
                    {L(getDeadlineAction(filingModalEvent.category).en, getDeadlineAction(filingModalEvent.category).bn)}
                  </Link>
                  <span className="ql-badge ql-badge-brand text-[12px]">{humanizeEnumLabel(filingModalEvent.category, locale)}</span>
                </div>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 text-[12px] text-ql-ink-muted">
                <div>
                  <span>{L('Adjusted Deadline:', 'সমন্বিত সময়সীমা:')}</span>{' '}
                  <strong className="ql-num text-ql-ink">{filingModalEvent.adjustedDeadline}</strong>
                </div>
                <div>
                  <span>{L('Estimated Liability:', 'আনুমানিক দায়:')}</span>{' '}
                  <strong className="ql-num ql-money text-ql-ink">
                    {formatPoisha(BigInt(filingModalEvent.estimatedLiabilityPoisha), {
                      locale,
                      showSymbol: true,
                      grouping: 'LAKH_CRORE',
                    })}
                  </strong>
                  {filingModalEvent.liabilityWindow ? (
                    <span className="ql-num mt-0.5 block text-[12px] text-ql-ink-muted">
                      {L('Window:', 'সময়সীমা:')} {filingModalEvent.liabilityWindow.from} – {filingModalEvent.liabilityWindow.to}
                    </span>
                  ) : null}
                </div>
              </div>
              {filingModalEvent.shiftCallout ? (
                <p className="mt-1.5 text-[12px] text-ql-warning">
                  {filingModalEvent.shiftCallout}
                </p>
              ) : null}
            </div>

            {/* Input: NBR ACK Number */}
            <div className="space-y-1">
              <label htmlFor="compliance-ack-ref" className="block text-[12px] font-semibold text-ql-ink">
                {L('NBR Acknowledgement / Filing Reference *', 'এনবিআর প্রাপ্তি স্বীকার / দাখিল রেফারেন্স নম্বর *')}
              </label>
              <input
                id="compliance-ack-ref"
                type="text"
                value={filingAckRef}
                onChange={(e) => setFilingAckRef(e.target.value)}
                placeholder="e.g. NBR-ACK-2026-11-0984"
                className="min-h-11 w-full rounded-ql-control border border-ql-border bg-ql-surface px-3 text-[13px] text-ql-ink focus-visible:border-ql-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
              />
            </div>

            {/* Checkbox: Lock Accounting Period */}
            {filingModalEvent.periodId ? (
              <label className="flex cursor-pointer items-start gap-2.5 rounded border border-ql-border p-3 text-[12px] text-ql-ink hover:bg-ql-surface-muted/40">
                <input
                  type="checkbox"
                  checked={filingLockPeriod}
                  onChange={(e) => setFilingLockPeriod(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-ql-border text-ql-brand focus:ring-ql-brand"
                />
                <div>
                  <span className="font-semibold text-ql-ink">
                    {L('Lock accounting period upon filing confirmation', 'দাখিল সাপেক্ষে হিসাবকাল লক করুন')}
                  </span>
                  <p className="text-[12px] text-ql-ink-muted">
                    {L(
                      'Attempts to lock this period through the close approval workflow after filing is recorded.',
                      'দাখিল নথিভুক্ত হওয়ার পর ক্লোজ অনুমোদন প্রক্রিয়ার মাধ্যমে হিসাবকাল লক করার চেষ্টা করবে।',
                    )}
                  </p>
                </div>
              </label>
            ) : null}

            {/* Input: Remarks / Notes */}
            <div className="space-y-1">
              <label htmlFor="compliance-notes" className="block text-[12px] font-medium text-ql-ink-muted">
                {L('Notes / Remarks (Optional)', 'মন্তব্য (ঐচ্ছিক)')}
              </label>
              <textarea
                id="compliance-notes"
                value={filingNotes}
                onChange={(e) => setFilingNotes(e.target.value)}
                placeholder={L('Any filing notes or treasury deposit details…', 'দাখিল বা ট্রেজারি চালান সংক্রান্ত বিবরণ…')}
                rows={2}
                className="w-full rounded-ql-control border border-ql-border bg-ql-surface p-2.5 text-[12px] text-ql-ink focus-visible:border-ql-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
              />
            </div>

            {/* Modal Actions */}
            <div className="mt-4 flex items-center justify-end gap-2 border-t border-ql-border pt-3">
              <button
                type="button"
                onClick={() => setFilingModalEvent(null)}
                className="min-h-11 rounded-ql-control border border-ql-border px-4 text-[13px] font-medium text-ql-ink hover:bg-ql-surface-muted"
              >
                {L('Cancel', 'বাতিল')}
              </button>
              <button
                type="button"
                onClick={handleConfirmFiling}
                disabled={filingSubmitting || !filingAckRef.trim()}
                className="flex min-h-11 items-center gap-1.5 rounded-ql-control bg-ql-brand px-4 text-[13px] font-medium text-ql-brand-ink shadow-sm hover:opacity-90 disabled:opacity-50"
              >
                {filingSubmitting ? <RefreshCw size={13} className="animate-spin" aria-hidden /> : <Lock size={13} aria-hidden />}
                <span>{L('Confirm & Lock', 'নিশ্চিত ও লক করুন')}</span>
              </button>
            </div>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
