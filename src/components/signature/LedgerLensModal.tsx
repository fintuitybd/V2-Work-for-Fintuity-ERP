// Fintuity Accounting Suite — Signature component #3: the Ledger Lens.
//
// A high-contrast slide-over microscope over one posted journal. It flips in 3D between a classic
// T-account and the underlying journal voucher, proves the SHA-256 hash chain, and is the only place
// in the product that can reverse an entry — always with a mandatory audit reason.
//
// Nothing is deleted from a ledger. A reversal is a new, linked journal with the opposite Dr/Cr; the
// original stays in the chain marked REVERSED and both entries point at each other.

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import {
  ArrowLeftRight,
  ArrowRight,
  Ban,
  BookMarked,
  Check,
  CheckCircle2,
  CircleAlert,
  Clock,
  Copy,
  FileText,
  Fingerprint,
  GitBranch,
  Hash,
  Layers,
  Link2,
  Lock,
  RotateCcw,
  Scale,
  ShieldCheck,
  Sigma,
  TriangleAlert,
  User,
  X,
} from 'lucide-react';

import { LINKED_REVERSAL_NOTE, useVault } from '../../context/VaultContext';
import { computeAuditHash, shortHash } from '../../core/ledger/ledgerEngine';
import type { BookType, DocumentLifecycleStatus, JournalEntry, JournalLine } from '../../core/types';

type LensTab = 'ENTRY' | 'INTEGRITY' | 'REVERSAL';
type LensView = 'T_ACCOUNT' | 'VOUCHER';

const BOOK_LABEL: Record<BookType, { en: string; bn: string; className: string }> = {
  STATUTORY_BD: { en: 'STATUTORY_BD', bn: 'সংবিধিবদ্ধ বিডি', className: 'bg-ql-success-soft text-ql-success border border-ql-success/25' },
  IFRS_GROUP_ADJ: { en: 'IFRS_GROUP_ADJ', bn: 'আইএফআরএস গ্রুপ', className: 'bg-ql-info-soft text-ql-info border border-ql-info/25' },
  TAX_COMPUTATION: { en: 'TAX_COMPUTATION', bn: 'কর হিসাব', className: 'bg-ql-warning-soft text-ql-warning border border-ql-warning/25' },
  MANAGEMENT_MIS: { en: 'MANAGEMENT_MIS', bn: 'ব্যবস্থাপনা', className: 'bg-ql-brand-soft text-ql-brand border border-ql-brand/25' },
};

const STATUS_TONE: Record<DocumentLifecycleStatus, string> = {
  DRAFT: 'bg-ql-surface-muted text-ql-ink-muted border border-ql-border',
  SUBMITTED: 'bg-ql-warning-soft text-ql-warning border border-ql-warning/25',
  APPROVED: 'bg-ql-accent-soft text-ql-accent border border-ql-accent/25',
  POSTED: 'bg-ql-brand-soft text-ql-brand border border-ql-brand/25',
  SETTLED: 'bg-ql-info-soft text-ql-info border border-ql-info/25',
  RECONCILED: 'bg-ql-info-soft text-ql-info border border-ql-info/25',
  REVERSED: 'bg-ql-danger-soft text-ql-danger border border-ql-danger/25',
  PERIOD_CLOSED: 'bg-ql-surface-muted text-ql-ink border border-ql-border-strong',
};

const REASON_PRESETS: Array<{ en: string; bn: string }> = [
  { en: 'Wrong counterparty posted', bn: 'ভুল প্রতিপক্ষ পোস্ট হয়েছে' },
  { en: 'Duplicate posting of the same bill', bn: 'একই বিল দুইবার পোস্ট হয়েছে' },
  { en: 'Incorrect VAT / TDS category', bn: 'ভুল ভ্যাট / টিডিএস শ্রেণি' },
  { en: 'Wrong period — cut-off correction', bn: 'ভুল সময়কাল — কাট-অফ সংশোধন' },
  { en: 'Amount or quantity typo', bn: 'অঙ্ক বা পরিমাণে ভুল' },
];

export interface LedgerLensModalProps {
  journal: JournalEntry | null;
  onClose: () => void;
  open?: boolean;
  initialTab?: LensTab;
  onReversed?: (reversal: JournalEntry) => void;
  className?: string;
  /** e.g. "Invoice INV-2026-10-0014 · Mushak 6.3" so the lens shows where it was opened from. */
  contextLabel?: string;
}

export function LedgerLensModal({
  journal,
  onClose,
  open,
  initialTab = 'ENTRY',
  onReversed,
  className = '',
  contextLabel,
}: LedgerLensModalProps) {
  const vault = useVault();
  const { money, locale, journals, auditChain } = vault;
  const isBn = locale === 'bn-BD';
  const L = (en: string, bn: string): string => (isBn ? bn : en);

  const isOpen = open ?? Boolean(journal);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [tab, setTab] = useState<LensTab>(initialTab);
  const [view, setView] = useState<LensView>('T_ACCOUNT');
  const [flipped, setFlipped] = useState(false);
  const [viewing, setViewing] = useState<JournalEntry | null>(journal);
  const [reason, setReason] = useState('');
  const [reversing, setReversing] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const journalId = journal?.id ?? '';

  useEffect(() => {
    setViewing(journal);
    setTab(initialTab);
    setView('T_ACCOUNT');
    setFlipped(false);
    setReason('');
    setFeedback(null);
    setReversing(false);
  }, [journal, journalId, initialTab]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusFirst = () => {
      const root = dialogRef.current;
      if (!root) return;
      const first = root.querySelector<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      (first ?? root).focus();
    };
    const frame = window.requestAnimationFrame(focusFirst);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const root = dialogRef.current;
      if (!root) return;
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);
      if (focusable.length === 0) {
        event.preventDefault();
        root.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey) {
        if (document.activeElement === first || !root.contains(document.activeElement)) {
          event.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !root.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, [isOpen, onClose]);

  const current = viewing ?? journal;

  const totals = useMemo(() => {
    if (!current) return { debit: 0n, credit: 0n, balanced: true, debitLines: [] as JournalLine[], creditLines: [] as JournalLine[] };
    const debit = current.lines.reduce((sum, line) => sum + line.debit_poisha, 0n);
    const credit = current.lines.reduce((sum, line) => sum + line.credit_poisha, 0n);
    return {
      debit,
      credit,
      balanced: debit === credit,
      debitLines: current.lines.filter((line) => line.debit_poisha > 0n),
      creditLines: current.lines.filter((line) => line.credit_poisha > 0n),
    };
  }, [current]);

  const chainIndex = useMemo(() => {
    if (!current) return -1;
    return journals.findIndex((entry) => entry.id === current.id);
  }, [journals, current]);

  const predecessor = chainIndex > 0 ? journals[chainIndex - 1] : null;
  const successor = chainIndex >= 0 && chainIndex < journals.length - 1 ? journals[chainIndex + 1] : null;

  const reversalEntry = useMemo(() => {
    if (!current?.reversed_by_journal_id) return null;
    return journals.find((entry) => entry.id === current.reversed_by_journal_id) ?? null;
  }, [journals, current]);

  const selfHashValid = useMemo(() => {
    if (!current) return false;
    return computeAuditHash(current.prev_audit_hash, current) === current.audit_hash;
  }, [current]);
  const linkValid = Boolean(
    current &&
      (!successor || successor.prev_audit_hash === current.audit_hash) &&
      (!predecessor || predecessor.audit_hash === current.prev_audit_hash),
  );
  const chainValid = selfHashValid && linkValid && auditChain.valid;

  if (!isOpen) return null;

  const canReverse =
    current !== null &&
    !current.reversed_by_journal_id &&
    !current.reversal_of_journal_id &&
    current.status !== 'REVERSED' &&
    reason.trim().length >= 8 &&
    !reversing;

  const handleReverse = (): void => {
    if (!current || !canReverse) return;
    setReversing(true);
    const outcome = vault.reverseJournal(current.id, reason.trim());
    setReversing(false);
    if (!outcome.ok) {
      setFeedback({ ok: false, message: outcome.error ?? L('The ledger rejected the reversal.', 'লেজার রিভার্সাল প্রত্যাখ্যান করেছে।') });
      return;
    }
    const reversal = outcome.data;
    if (reversal) {
      setViewing(reversal);
      setTab('ENTRY');
      setView('T_ACCOUNT');
      setFlipped(false);
      setFeedback({
        ok: true,
        message: L(
          `Reversal ${reversal.journal_number} posted and linked back to ${current.journal_number}.`,
          `রিভার্সাল ${reversal.journal_number} পোস্ট হয়েছে এবং ${current.journal_number}-এর সঙ্গে লিংকড।`,
        ),
      });
      if (onReversed) onReversed(reversal);
    } else {
      setFeedback({ ok: true, message: L('Reversal posted.', 'রিভার্সাল পোস্ট হয়েছে।') });
    }
    setReason('');
  };

  const flip = (next?: LensView): void => {
    const target = next ?? (view === 'T_ACCOUNT' ? 'VOUCHER' : 'T_ACCOUNT');
    setView(target);
    setFlipped(target === 'VOUCHER');
  };

  const content = (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-stretch justify-end bg-black/50 outline-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <motion.div
        initial={{ x: '100%', opacity: 0.4 }}
        animate={{ x: 0, opacity: 1 }}
        exit={{ x: '100%', opacity: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 32, mass: 0.8 }}
        className={`relative flex h-full w-full max-w-6xl flex-col overflow-hidden border-l border-ql-border bg-ql-paper shadow-ql-popover ${className}`}
      >
        {/* -------------------------------------------------------------------------------- */}
        {/* Header                                                                            */}
        {/* -------------------------------------------------------------------------------- */}
        <header className="border-b border-ql-border bg-ql-surface px-5 py-4 text-ql-ink">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-ql-brand/20 bg-ql-brand-soft text-ql-brand">
                <Fingerprint size={20} strokeWidth={1.8} />
              </span>
              <div className="min-w-0">
                <h2 id={titleId} className="flex flex-wrap items-center gap-2 text-base font-semibold tracking-tight text-ql-ink">
                  <span className="font-mono">{current?.journal_number ?? '—'}</span>
                  {current ? (
                    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_TONE[current.status]}`}>
                      {current.status.replaceAll('_', ' ')}
                    </span>
                  ) : null}
                  {current ? (
                    <span className={`inline-flex rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold ${BOOK_LABEL[current.book_type].className}`}>
                      {isBn ? BOOK_LABEL[current.book_type].bn : BOOK_LABEL[current.book_type].en}
                    </span>
                  ) : null}
                </h2>
                <p className="mt-0.5 truncate text-xs text-ql-ink-muted">
                  {L('Immutable journal', 'অপরিবর্তনীয় জার্নাল')}
                  {contextLabel || current ? ` · ${contextLabel ?? (current ? (isBn ? current.narration_bn : current.narration_en) : '')}` : ''}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTab('REVERSAL')}
                disabled={!current || Boolean(current.reversed_by_journal_id) || current.status === 'REVERSED'}
                className="hidden items-center gap-1.5 rounded-lg border border-ql-danger/30 bg-ql-danger-soft px-3 py-1.5 text-xs font-semibold text-ql-danger transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 sm:inline-flex"
              >
                <RotateCcw size={13} /> {L('Reverse', 'রিভার্স')}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-ql-border bg-ql-surface-muted text-ql-ink-muted transition hover:border-ql-border-strong hover:text-ql-ink sm:h-9 sm:w-9"
                aria-label={L('Close', 'বন্ধ করুন')}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <ChainBadge valid={chainValid} checked={auditChain.checkedCount} isBn={isBn} />
            <span className="inline-flex items-center gap-1 rounded-full border border-ql-border bg-ql-surface-muted px-2.5 py-0.5 text-xs font-medium text-ql-ink-muted">
              <Lock size={12} /> {current?.rule_pack_version ?? 'bd-2026-v1'}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-ql-border bg-ql-surface-muted px-2.5 py-0.5 text-xs font-medium text-ql-ink-muted">
              <BookMarked size={12} /> {current?.period_code ?? '—'}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-ql-border bg-ql-surface-muted px-2.5 py-0.5 text-xs font-medium text-ql-ink-muted">
              <Clock size={12} /> {current?.posting_date ?? '—'}
            </span>
            <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${totals.balanced ? 'border-ql-success/25 bg-ql-success-soft text-ql-success' : 'border-ql-danger/25 bg-ql-danger-soft text-ql-danger'}`}>
              <Scale size={12} /> {totals.balanced ? L('Debits = Credits', 'ডেবিট = ক্রেডিট') : L('Out of balance', 'অসমতাবদ্ধ')}
            </span>
            <span className="ml-auto hidden font-mono text-xs text-ql-ink-subtle sm:inline">
              {shortHash(current?.audit_hash ?? '', 20)}
            </span>
          </div>
        </header>

        {/* Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ql-border bg-ql-surface px-4 py-2">
          <div className="ql-seg">
            <TabButton active={tab === 'ENTRY'} onClick={() => setTab('ENTRY')} icon={<FileText size={13} />}>
              {L('Entry', 'এন্ট্রি')}
            </TabButton>
            <TabButton active={tab === 'INTEGRITY'} onClick={() => setTab('INTEGRITY')} icon={<ShieldCheck size={13} />}>
              {L('Integrity', 'অখণ্ডতা')}
            </TabButton>
            <TabButton active={tab === 'REVERSAL'} onClick={() => setTab('REVERSAL')} icon={<RotateCcw size={13} />}>
              {L('Reverse entry', 'রিভার্স এন্ট্রি')}
            </TabButton>
          </div>
          {tab === 'ENTRY' ? (
            <div className="flex items-center gap-1.5">
              <ViewButton active={view === 'T_ACCOUNT'} onClick={() => flip('T_ACCOUNT')}>
                <Layers size={12} /> T-account
              </ViewButton>
              <ViewButton active={view === 'VOUCHER'} onClick={() => flip('VOUCHER')}>
                <FileText size={12} /> Voucher
              </ViewButton>
              <button
                type="button"
                onClick={() => flip()}
                className="inline-flex items-center gap-1 rounded-lg border border-ql-border bg-ql-surface px-2.5 py-1 text-xs font-semibold text-ql-ink-muted transition hover:border-ql-border-strong hover:text-ql-ink"
              >
                <ArrowLeftRight size={12} /> {L('Flip', 'ফ্লিপ')}
              </button>
            </div>
          ) : (
            <span className="text-xs font-medium text-ql-ink-subtle">
              {current?.lines.length ?? 0} {L('lines', 'লাইন')}
            </span>
          )}
        </div>

        {/* Meta strip */}
        {current ? (
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 border-b border-ql-border bg-ql-surface-muted px-4 py-2 text-xs sm:grid-cols-3 lg:grid-cols-6">
            <Meta label={L('Document date', 'ডকুমেন্ট তারিখ')} value={current.document_date} />
            <Meta label={L('Posting date', 'পোস্টিং তারিখ')} value={current.posting_date} />
            <Meta label={L('Tax point', 'কর পয়েন্ট')} value={current.tax_point_date} />
            <Meta label={L('Source', 'উৎস')} value={current.source_module.replaceAll('_', ' ')} />
            <Meta label={L('BIN unit', 'বিআইএন ইউনিট')} value={current.bin_unit_id} />
            <Meta label={L('Created by', 'তৈরি করেছেন')} value={current.created_by} />
          </div>
        ) : null}

        {/* -------------------------------------------------------------------------------- */}
        {/* Body                                                                              */}
        {/* -------------------------------------------------------------------------------- */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {!current ? (
            <div className="flex flex-col items-center gap-2 py-16 text-center">
              <Layers size={28} className="text-ql-ink-subtle" />
              <p className="text-sm font-semibold text-ql-ink">{L('No journal selected', 'কোনো জার্নাল নির্বাচিত হয়নি')}</p>
              <p className="ql-hint max-w-sm">
                {L('Open the Ledger Lens from any invoice, bill, challan, bank line or journal row.', 'যেকোনো চালান, বিল, চালান, ব্যাংক লাইন বা জার্নাল সারি থেকে লেজার লেন্স খুলুন।')}
              </p>
            </div>
          ) : tab === 'ENTRY' ? (
            <div className="space-y-3">
              <div className="relative h-[430px]" style={{ perspective: '1800px' }}>
                <motion.div
                  className="absolute inset-0"
                  style={{ transformStyle: 'preserve-3d' }}
                  animate={{ rotateY: flipped ? 180 : 0 }}
                  transition={{ type: 'spring', stiffness: 170, damping: 22, mass: 0.9 }}
                >
                  {/* Front — T account */}
                  <div
                    className="absolute inset-0 overflow-hidden rounded-2xl border border-ql-border bg-ql-surface shadow-ql-card"
                    style={{ backfaceVisibility: 'hidden' }}
                  >
                    <TAccountCard
                      journal={current}
                      totals={totals}
                      money={money}
                      isBn={isBn}
                      onFlip={() => flip('VOUCHER')}
                    />
                  </div>
                  {/* Back — voucher */}
                  <div
                    className="absolute inset-0 overflow-hidden rounded-2xl border border-ql-border bg-ql-surface shadow-ql-card"
                    style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
                  >
                    <VoucherCard
                      journal={current}
                      totals={totals}
                      money={money}
                      isBn={isBn}
                      onFlip={() => flip('T_ACCOUNT')}
                    />
                  </div>
                </motion.div>
              </div>

              {!totals.balanced ? (
                <p className="flex items-start gap-2 rounded-xl border border-ql-danger/25 bg-ql-danger-soft p-3 text-xs text-ql-danger">
                  <TriangleAlert size={14} className="mt-0.5 shrink-0" />
                  {L('Debit and credit totals differ — the ledger engine refuses to post this state. Investigate before reversing.', 'ডেবিট ও ক্রেডিট মোট সমান নয় — লেজার ইঞ্জিন এই অবস্থায় পোস্ট করে না। রিভার্স করার আগে তদন্ত করুন।')}
                </p>
              ) : null}

              <div className="rounded-xl border border-ql-border bg-ql-surface p-3">
                <p className="mb-1 text-xs font-semibold text-ql-ink-muted">{L('Narration', 'বিবরণ')}</p>
                <p className="text-[13px] leading-relaxed text-ql-ink">{current.narration_en}</p>
                <p className="mt-1 font-bangla text-[13px] leading-relaxed text-ql-ink-muted">{current.narration_bn}</p>
              </div>
            </div>
          ) : tab === 'INTEGRITY' ? (
            <div className="space-y-3">
              <div className={`flex items-start gap-3 rounded-xl border p-3 ${chainValid ? 'border-ql-success/25 bg-ql-success-soft' : 'border-ql-danger/25 bg-ql-danger-soft'}`}>
                {chainValid ? <ShieldCheck size={18} className="mt-0.5 shrink-0 text-ql-success" /> : <TriangleAlert size={18} className="mt-0.5 shrink-0 text-ql-danger" />}
                <div className="min-w-0">
                  <p className={`text-[13px] font-semibold ${chainValid ? 'text-ql-success' : 'text-ql-danger'}`}>
                    {chainValid ? L('SHA-256 hash chain verified', 'SHA-256 হ্যাশ চেইন যাচাইকৃত') : L('Hash chain break detected', 'হ্যাশ চেইনে ব্যাঘাত পাওয়া গেছে')}
                  </p>
                  <p className={`mt-0.5 text-xs leading-relaxed ${chainValid ? 'text-ql-ink' : 'text-ql-danger'}`}>
                    {L(
                      `Each journal seals its own content plus the previous hash. ${auditChain.checkedCount} journals checked; editing any booked amount or account would break this link.`,
                      `প্রতিটি জার্নাল নিজের বিষয়বস্তু ও পূর্ববর্তী হ্যাশ সিল করে। ${auditChain.checkedCount}টি জার্নাল যাচাই হয়েছে; কোনো বুকড অঙ্ক বা হিসাব সম্পাদনা করলে এই লিংক ভেঙে যাবে।`,
                    )}
                  </p>
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <HashBlock label={L('audit_hash', 'অডিট হ্যাশ')} value={current.audit_hash} accent copyLabel={L('Copy', 'কপি')} copiedLabel={L('Copied', 'কপি')} />
                <HashBlock label={L('prev_audit_hash', 'পূর্ববর্তী হ্যাশ')} value={current.prev_audit_hash} copyLabel={L('Copy', 'কপি')} copiedLabel={L('Copied', 'কপি')} />
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <ChainLink label={L('Chained from', 'চেইন উৎস')} value={predecessor ? `${predecessor.journal_number} · ${predecessor.posting_date}` : L('Genesis entry', 'জেনেসিস এন্ট্রি')} icon={<GitBranch size={14} />} />
                <ChainLink label={L('Chained into', 'চেইন গন্তব্য')} value={successor ? `${successor.journal_number} · ${successor.posting_date}` : L('Chain tip', 'চেইনের শেষ')} icon={<Link2 size={14} />} />
                <ChainLink label={L('Idempotency key', 'আইডেম্পোটেন্সি কী')} value={current.idempotency_key} icon={<Hash size={14} />} mono />
                <ChainLink label={L('Rule pack', 'রুল প্যাক')} value={current.rule_pack_version ?? 'bd-2026-v1'} icon={<BookMarked size={14} />} mono />
              </div>

              {current.reversal_of_journal_id || current.reversed_by_journal_id ? (
                <div className="rounded-xl border border-ql-warning/25 bg-ql-warning-soft p-3">
                  <p className="flex items-center gap-1.5 text-[13px] font-semibold text-ql-warning">
                    <ArrowLeftRight size={14} /> {L('Linked reversal', 'লিংকড রিভার্সাল')}
                  </p>
                  {current.reversal_of_journal_id ? (
                    <p className="mt-1 text-xs text-ql-ink">
                      {L('This entry reverses', 'এই এন্ট্রি রিভার্স করে')}: <span className="font-mono">{current.reversal_of_journal_id}</span>
                    </p>
                  ) : null}
                  {current.reversed_by_journal_id ? (
                    <p className="mt-1 text-xs text-ql-ink">
                      {L('Reversed by', 'রিভার্স করেছে')}: <span className="font-mono">{current.reversed_by_journal_id}</span>
                      {reversalEntry ? ` · ${reversalEntry.journal_number}` : ''}
                    </p>
                  ) : null}
                  {current.reversal_reason ? <p className="mt-1 text-xs italic text-ql-ink-muted">“{current.reversal_reason}”</p> : null}
                </div>
              ) : null}

              <p className="flex items-start gap-1.5 text-xs leading-relaxed text-ql-ink-muted">
                <CircleAlert size={13} className="mt-0.5 shrink-0" />
                {L(
                  'The hash is computed over the ordered journal lines, dates, book type and the previous hash. Re-running verification over the whole array must return the same head.',
                  'হ্যাশটি নির্ধারিত ক্রমে জার্নাল লাইন, তারিখ, বুক টাইপ ও পূর্ববর্তী হ্যাশের উপর গণনা করা হয়। সম্পূর্ণ অ্যারের উপর পুনঃযাচাই একই হেড দিতে হবে।',
                )}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl border border-ql-danger/25 bg-ql-danger-soft p-3">
                <p className="flex items-center gap-1.5 text-[13px] font-semibold text-ql-danger">
                  <Ban size={14} /> {L('Reversal, not deletion', 'রিভার্সাল, ডিলিট নয়')}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-ql-ink">{LINKED_REVERSAL_NOTE}</p>
                <p className="mt-1 text-xs leading-relaxed text-ql-ink-muted">
                  {L(
                    'The reversal gets its own journal number, its own hash and the opposite Dr/Cr, and the period lock still applies.',
                    'রিভার্সালের নিজস্ব জার্নাল নম্বর, নিজস্ব হ্যাশ এবং বিপরীত ডেবিট/ক্রেডিট থাকে; পিরিয়ড লকও প্রযোজ্য থাকে।',
                  )}
                </p>
              </div>

              {current.reversed_by_journal_id || current.status === 'REVERSED' ? (
                <div className="flex items-start gap-2 rounded-xl border border-ql-warning/25 bg-ql-warning-soft p-3 text-xs text-ql-warning">
                  <TriangleAlert size={14} className="mt-0.5 shrink-0" />
                  <span>
                    {L(
                      'This journal is already reversed. A reversal of a reversal is not allowed — post a fresh correcting entry instead.',
                      'এই জার্নাল ইতিমধ্যে রিভার্স হয়েছে। রিভার্সালের রিভার্সাল অনুমোদিত নয় — বরং নতুন সংশোধনী এন্ট্রি পোস্ট করুন।',
                    )}
                  </span>
                </div>
              ) : (
                <>
                  <div className="rounded-xl border border-ql-border bg-ql-surface p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="ql-label">{L('Mandatory audit reason', 'বাধ্যতামূলক অডিট কারণ')}</span>
                      <span className={`font-mono text-xs ${reason.trim().length >= 8 ? 'text-ql-success' : 'text-ql-ink-muted'}`}>
                        {reason.trim().length}/8 {L('chars', 'অক্ষর')}
                      </span>
                    </div>
                    <textarea
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      rows={3}
                      placeholder={L('e.g. Vendor TIN was wrong; the bill was re-entered against the correct supplier.', 'যেমন: ভেন্ডরের টিআইএন ভুল ছিল; বিলটি সঠিক সরবরাহকারীর বিরুদ্ধে পুনঃএন্ট্রি করা হয়েছে।')}
                      className="ql-input mt-1.5 min-h-[84px] resize-y text-xs leading-relaxed"
                    />
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {REASON_PRESETS.map((preset) => (
                        <button
                          key={preset.en}
                          type="button"
                          onClick={() => setReason(isBn ? preset.bn : preset.en)}
                          className="rounded-full border border-ql-border bg-ql-surface-muted px-2.5 py-1 text-xs font-medium text-ql-ink-muted transition hover:border-ql-border-strong hover:text-ql-ink"
                        >
                          {isBn ? preset.bn : preset.en}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-3">
                    <div className="rounded-xl border border-ql-border bg-ql-surface-muted p-2.5">
                      <p className="text-xs font-medium text-ql-ink-muted">{L('Original entry', 'মূল এন্ট্রি')}</p>
                      <p className="mt-1 font-mono text-xs font-semibold text-ql-ink">{current.journal_number}</p>
                    </div>
                    <div className="rounded-xl border border-ql-border bg-ql-surface-muted p-2.5">
                      <p className="text-xs font-medium text-ql-ink-muted">{L('Debit total', 'ডেবিট মোট')}</p>
                      <p className="font-money mt-1 text-xs font-semibold text-ql-ink">{money(totals.debit)}</p>
                    </div>
                    <div className="rounded-xl border border-ql-border bg-ql-surface-muted p-2.5">
                      <p className="text-xs font-medium text-ql-ink-muted">{L('Reversal date', 'রিভার্সাল তারিখ')}</p>
                      <p className="mt-1 font-mono text-xs font-semibold text-ql-ink">{new Date().toISOString().slice(0, 10)}</p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleReverse}
                    disabled={!canReverse}
                    className="ql-btn w-full bg-ql-danger text-ql-ink-inverse hover:opacity-95 disabled:opacity-45"
                  >
                    <RotateCcw size={14} />
                    {reversing ? L('Reversing…', 'রিভার্স হচ্ছে…') : L('Reverse entry with mandatory audit reason', 'বাধ্যতামূলক অডিট কারণসহ এন্ট্রি রিভার্স করুন')}
                  </button>
                  <p className="text-center text-xs text-ql-ink-muted">
                    {L('This action is audited against your user id and cannot be undone.', 'এই কাজটি আপনার ইউজার আইডির বিরুদ্ধে অডিট হয় এবং ফিরিয়ে নেওয়া যায় না।')}
                  </p>
                </>
              )}

              {feedback ? (
                <div className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${feedback.ok ? 'border-ql-success/25 bg-ql-success-soft text-ql-success' : 'border-ql-danger/25 bg-ql-danger-soft text-ql-danger'}`}>
                  {feedback.ok ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" /> : <CircleAlert size={14} className="mt-0.5 shrink-0" />}
                  <span>{feedback.message}</span>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-ql-border bg-ql-surface-muted px-5 py-3">
          <div className="flex min-w-0 items-center gap-2 text-xs text-ql-ink-muted">
            <Sigma size={13} />
            <span className="font-money truncate">
              {money(totals.debit)} {L('debit', 'ডেবিট')} · {money(totals.credit)} {L('credit', 'ক্রেডিট')}
            </span>
            <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-semibold ${totals.balanced ? 'bg-ql-success-soft text-ql-success' : 'bg-ql-danger-soft text-ql-danger'}`}>
              {totals.balanced ? L('Balanced', 'সমতাবদ্ধ') : L('Break', 'ব্যবধান')}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="ql-btn ql-btn-ghost !py-1.5">
              {L('Close lens', 'লেন্স বন্ধ')} <ArrowRight size={13} />
            </button>
          </div>
        </footer>
      </motion.div>
    </div>
  );

  return createPortal(content, document.body);
}

// ---------------------------------------------------------------------------------------------
// Flip-card faces
// ---------------------------------------------------------------------------------------------

function TAccountCard({
  journal,
  totals,
  money,
  isBn,
  onFlip,
}: {
  journal: JournalEntry;
  totals: { debit: bigint; credit: bigint; balanced: boolean; debitLines: JournalLine[]; creditLines: JournalLine[] };
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
  isBn: boolean;
  onFlip: () => void;
}) {
  const L = (en: string, bn: string): string => (isBn ? bn : en);
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-ql-border bg-ql-surface-muted px-4 py-2.5 text-ql-ink">
        <div>
          <p className="text-xs font-medium text-ql-ink-muted">T-account</p>
          <p className="font-mono text-[13px] font-semibold text-ql-ink">{journal.journal_number}</p>
        </div>
        <button type="button" onClick={onFlip} className="inline-flex items-center gap-1 rounded-lg border border-ql-border bg-ql-surface px-2.5 py-1 text-xs font-semibold text-ql-ink transition hover:border-ql-border-strong">
          <ArrowLeftRight size={12} /> {L('See voucher', 'ভাউচার দেখুন')}
        </button>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-2 divide-x divide-ql-border">
        <TAccountSide
          title={L('Debit', 'ডেবিট')}
          subtitle="Dr"
          lines={totals.debitLines}
          total={totals.debit}
          money={money}
          isBn={isBn}
          tone="debit"
        />
        <TAccountSide
          title={L('Credit', 'ক্রেডিট')}
          subtitle="Cr"
          lines={totals.creditLines}
          total={totals.credit}
          money={money}
          isBn={isBn}
          tone="credit"
        />
      </div>
      <div className={`flex items-center justify-between gap-2 border-t px-4 py-2 text-xs font-semibold ${totals.balanced ? 'border-ql-success/25 bg-ql-success-soft text-ql-success' : 'border-ql-danger/25 bg-ql-danger-soft text-ql-danger'}`}>
        <span>{totals.balanced ? L('Balanced double entry', 'সমতাবদ্ধ দ্বৈত এন্ট্রি') : L('Out of balance', 'অসমতাবদ্ধ')}</span>
        <span className="font-money">{money(totals.debit)} = {money(totals.credit)}</span>
      </div>
    </div>
  );
}

function TAccountSide({
  title,
  subtitle,
  lines,
  total,
  money,
  isBn,
  tone,
}: {
  title: string;
  subtitle: string;
  lines: JournalLine[];
  total: bigint;
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
  isBn: boolean;
  tone: 'debit' | 'credit';
}) {
  return (
    <div className="flex min-h-0 flex-col">
      <div className={`flex items-center justify-between border-b border-ql-border px-3 py-1.5 ${tone === 'debit' ? 'bg-ql-brand-soft text-ql-brand' : 'bg-ql-surface-muted text-ql-ink'}`}>
        <span className="text-xs font-semibold">{title}</span>
        <span className="font-mono text-xs opacity-75">{subtitle}</span>
      </div>
      <div className="min-h-0 flex-1 divide-y divide-ql-border/70 overflow-y-auto">
        {lines.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-ql-ink-subtle">—</p>
        ) : (
          lines.map((line) => (
            <div key={line.id} className="px-3 py-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5">
                    <span className="rounded border border-ql-border bg-ql-surface-muted px-1.5 py-0.5 font-mono text-xs text-ql-ink">{line.account_code}</span>
                    <span className="truncate text-xs font-semibold text-ql-ink">
                      {isBn ? line.account_name_bn : line.account_name_en}
                    </span>
                  </p>
                  <p className="mt-0.5 truncate text-xs text-ql-ink-muted">
                    {isBn ? line.account_name_en : line.account_name_bn}
                  </p>
                  {line.memo ? <p className="mt-0.5 line-clamp-2 text-xs italic text-ql-ink-subtle">{line.memo}</p> : null}
                  {line.party_name ? (
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-ql-brand">
                      <User size={12} className="shrink-0" />
                      <span>{line.party_name}</span>
                    </p>
                  ) : null}
                </div>
                <span className="font-money shrink-0 text-xs font-semibold text-ql-ink">
                  {money(tone === 'debit' ? line.debit_poisha : line.credit_poisha, { symbol: false })}
                </span>
              </div>
            </div>
          ))
        )}
      </div>
      <div className="flex items-center justify-between border-t border-ql-border bg-ql-surface-muted px-3 py-1.5 text-xs font-semibold text-ql-ink">
        <span>{isBn ? 'মোট' : 'Total'}</span>
        <span className="font-money">{money(total, { symbol: false })}</span>
      </div>
    </div>
  );
}

function VoucherCard({
  journal,
  totals,
  money,
  isBn,
  onFlip,
}: {
  journal: JournalEntry;
  totals: { debit: bigint; credit: bigint; balanced: boolean };
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
  isBn: boolean;
  onFlip: () => void;
}) {
  const L = (en: string, bn: string): string => (isBn ? bn : en);
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ql-border bg-ql-surface px-4 py-2.5">
        <div>
          <p className="text-xs font-medium text-ql-ink-muted">Journal voucher</p>
          <p className="font-mono text-[13px] font-semibold text-ql-ink">{journal.journal_number}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-ql-ink-muted">{journal.document_date}</span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${journal.book_type === 'STATUTORY_BD' ? 'bg-ql-brand-soft text-ql-brand' : 'bg-ql-info-soft text-ql-info'}`}>
            {journal.book_type}
          </span>
          <button type="button" onClick={onFlip} className="inline-flex items-center gap-1 rounded-lg border border-ql-border bg-ql-surface-muted px-2.5 py-1 text-xs font-semibold text-ql-ink transition hover:border-ql-border-strong">
            <ArrowLeftRight size={12} /> {L('See T-account', 'টি-হিসাব দেখুন')}
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="ql-table">
          <thead>
            <tr>
              <th className="w-8">#</th>
              <th className="w-24">{L('Code', 'কোড')}</th>
              <th>{L('Account', 'হিসাব')}</th>
              <th className="w-28 text-right">{L('Debit', 'ডেবিট')}</th>
              <th className="w-28 text-right">{L('Credit', 'ক্রেডিট')}</th>
            </tr>
          </thead>
          <tbody>
            {journal.lines.map((line) => (
              <tr key={line.id}>
                <td className="font-mono text-xs text-ql-ink-muted">{line.line_no}</td>
                <td className="font-mono text-xs text-ql-ink-muted">{line.account_code}</td>
                <td>
                  <p className="text-xs font-semibold text-ql-ink">{isBn ? line.account_name_bn : line.account_name_en}</p>
                  <p className="text-xs text-ql-ink-muted">{isBn ? line.account_name_en : line.account_name_bn}</p>
                  {line.memo ? <p className="mt-0.5 text-xs italic text-ql-ink-subtle">{line.memo}</p> : null}
                </td>
                <td className="font-money text-right text-xs text-ql-ink">{line.debit_poisha > 0n ? money(line.debit_poisha, { symbol: false }) : '—'}</td>
                <td className="font-money text-right text-xs text-ql-ink">{line.credit_poisha > 0n ? money(line.credit_poisha, { symbol: false }) : '—'}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-ql-brand-soft">
              <td colSpan={3} className="px-3 py-2 text-right text-xs font-semibold text-ql-brand">{L('Totals', 'মোট')}</td>
              <td className="font-money px-3 py-2 text-right text-xs font-semibold text-ql-ink">{money(totals.debit, { symbol: false })}</td>
              <td className="font-money px-3 py-2 text-right text-xs font-semibold text-ql-ink">{money(totals.credit, { symbol: false })}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="border-t border-ql-border bg-ql-surface-muted px-4 py-2 text-xs text-ql-ink-muted">
        {isBn ? journal.narration_bn : journal.narration_en}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Small building blocks
// ---------------------------------------------------------------------------------------------

function TabButton({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} data-active={active ? 'true' : 'false'} className="ql-seg-item">
      {icon} {children}
    </button>
  );
}

function ViewButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
        active ? 'border-ql-brand bg-ql-brand text-ql-brand-ink' : 'border-ql-border bg-ql-surface text-ql-ink-muted hover:border-ql-border-strong hover:text-ql-ink'
      }`}
    >
      {children}
    </button>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium text-ql-ink-subtle">{label}</p>
      <p className="truncate text-xs font-medium text-ql-ink" title={value}>{value || '—'}</p>
    </div>
  );
}

function ChainBadge({ valid, checked, isBn }: { valid: boolean; checked: number; isBn: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${valid ? 'border-ql-success/25 bg-ql-success-soft text-ql-success' : 'border-ql-danger/25 bg-ql-danger-soft text-ql-danger'}`}>
      {valid ? <ShieldCheck size={12} /> : <TriangleAlert size={12} />}
      {valid ? (isBn ? `হ্যাশ যাচাই · ${checked}` : `Hash verified · ${checked}`) : isBn ? 'হ্যাশ ব্যাঘাত' : 'Hash break'}
    </span>
  );
}

function ChainLink({ label, value, icon, mono = false }: { label: string; value: string; icon: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-ql-border bg-ql-surface p-2.5">
      <span className="mt-0.5 shrink-0 text-ql-ink-muted">{icon}</span>
      <div className="min-w-0">
        <p className="text-xs font-medium text-ql-ink-muted">{label}</p>
        <p className={`truncate text-xs font-medium text-ql-ink ${mono ? 'font-mono' : ''}`} title={value}>{value || '—'}</p>
      </div>
    </div>
  );
}

function HashBlock({ label, value, accent = false, copyLabel, copiedLabel = 'Copied' }: { label: string; value: string; accent?: boolean; copyLabel: string; copiedLabel?: string }) {
  return (
    <div className={`rounded-xl border p-3 ${accent ? 'border-ql-brand/25 bg-ql-brand-soft' : 'border-ql-border bg-ql-surface'}`}>
      <div className="flex items-center justify-between gap-2">
        <p className={`text-xs font-semibold ${accent ? 'text-ql-brand' : 'text-ql-ink-muted'}`}>{label}</p>
        <CopyButton value={value} label={copyLabel} copiedLabel={copiedLabel} accent={accent} />
      </div>
      <p className="mt-1 break-all font-mono text-xs leading-relaxed text-ql-ink">{value || '—'}</p>
    </div>
  );
}

function CopyButton({ value, label, copiedLabel = 'Copied', accent = false }: { value: string; label: string; copiedLabel?: string; accent?: boolean }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };
  return (
    <button
      type="button"
      onClick={copy}
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold transition ${accent ? 'border-ql-brand/25 bg-ql-surface text-ql-brand hover:border-ql-brand/50' : 'border-ql-border bg-ql-surface-muted text-ql-ink-muted hover:text-ql-ink'}`}
      title={label}
    >
      {copied ? <Check size={12} /> : <Copy size={12} />}
      {copied ? copiedLabel : label}
    </button>
  );
}

export default LedgerLensModal;
