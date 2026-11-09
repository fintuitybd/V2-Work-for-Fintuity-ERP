import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CalendarClock,
  ChevronDown,
  CircleHelp,
  Languages,
  LogOut,
  Menu,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  UserRound,
  Users,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { ROLE_LABELS } from '../auth/roles';
import { usePreferences } from '../preferences/AppPreferences';
import { Dialog } from '../components/ui/Dialog';
import { navigationGroup, resolveNavigationPath } from './navigation';
import { complianceApi, type ComplianceCalendarEvent } from '../compliance/api';

export interface AppTopBarProps {
  currentPath: string;
  onOpenMenu: () => void;
  onOpenPalette: () => void;
}

export function AppTopBar({ currentPath, onOpenMenu, onOpenPalette }: AppTopBarProps) {
  const auth = useAuth();
  const navigate = useNavigate();
  const { locale, setLocale, theme, toggleTheme, publishToast } = usePreferences();
  const L = useCallback((en: string, bn: string) => (locale === 'bn-BD' ? bn : en), [locale]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [nextDeadline, setNextDeadline] = useState<ComplianceCalendarEvent | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!auth.activeCompany?.id) return;
    let mounted = true;
    complianceApi
      .getSummary(auth.activeCompany.id)
      .then((res) => {
        if (mounted && res.summary?.nextDeadline) {
          setNextDeadline(res.summary.nextDeadline);
        }
      })
      .catch(() => {
        // silent fallback
      });
    return () => {
      mounted = false;
    };
  }, [auth.activeCompany?.id]);

  const shortObligationLabel = (cat: string) => {
    switch (cat) {
      case 'VAT_91':
        return 'Mushak 9.1';
      case 'VDS_DEPOSIT':
        return 'VDS Deposit';
      case 'TDS_MONTHLY':
        return 'Monthly TDS';
      case 'TDS_177':
        return 'Sec 177';
      case 'AIT_Q':
        return 'Quarterly AIT';
      case 'ANNUAL_TAX':
        return 'Tax Day Return';
      case 'RJSC_ANNUAL':
        return 'RJSC Form X';
      default:
        return 'Statutory Return';
    }
  };

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointer = (event: MouseEvent): void => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const resolved = resolveNavigationPath(currentPath);
  const section = resolved?.section;
  const group = section ? navigationGroup(section.group) : null;
  const role = auth.activeCompany ? ROLE_LABELS[auth.activeCompany.role] : null;

  const signOut = async () => {
    setSigningOut(true);
    try {
      await auth.logout();
      navigate('/login', { replace: true });
    } catch (error) {
      publishToast({
        tone: 'error',
        title: L('Sign-out failed', 'সাইন আউট ব্যর্থ'),
        message:
          error instanceof Error
            ? error.message
            : L('Your session was not ended. Try again.', 'আপনার সেশন শেষ হয়নি। আবার চেষ্টা করুন।'),
      });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-ql-border bg-ql-surface/95 backdrop-blur-md supports-[backdrop-filter]:bg-ql-surface/85">
      <div className="flex min-h-[63px] items-center gap-2.5 px-3 sm:px-5 lg:px-8">
        <button
          type="button"
          onClick={onOpenMenu}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-[9px] border border-ql-border text-ql-ink-muted hover:bg-ql-surface-muted hover:text-ql-ink lg:hidden"
          aria-label={L('Open navigation', 'নেভিগেশন খুলুন')}
        >
          <Menu size={20} aria-hidden />
        </button>

        <div className="hidden min-w-0 flex-1 items-center gap-2 text-[12.5px] font-semibold text-ql-ink-muted sm:flex">
          <Link
            to="/app"
            className="rounded-md px-1.5 py-1 text-ql-ink-subtle transition-colors hover:bg-ql-surface-muted hover:text-ql-ink"
          >
            {L('Workspace', 'কার্যস্থান')}
          </Link>
          {group && section && section.key !== 'HOME' ? (
            <>
              <span className="text-ql-border-strong" aria-hidden="true">
                /
              </span>
              <span className="text-ql-ink-subtle">{L(group.labelEn, group.labelBn)}</span>
              <span className="text-ql-border-strong" aria-hidden="true">
                /
              </span>
              <span
                className="truncate font-extrabold tracking-[-0.02em] text-ql-ink"
                aria-current="page"
              >
                {L(section.labelEn, section.labelBn)}
              </span>
            </>
          ) : (
            <>
              <span className="text-ql-border-strong" aria-hidden="true">
                /
              </span>
              <span
                className="truncate font-extrabold tracking-[-0.02em] text-ql-ink"
                aria-current="page"
              >
                {L('Executive Overview', 'নির্বাহী সারসংক্ষেপ')}
              </span>
            </>
          )}
        </div>

        <div className="ml-auto flex items-center gap-2">
          {nextDeadline ? (
            <Link
              to="/app/compliance"
              className={`hidden sm:inline-flex items-center gap-1.5 rounded-[9px] border px-2.5 py-1.5 text-[11.5px] font-bold tracking-[-0.01em] transition-all hover:opacity-90 ${
                nextDeadline.daysRemaining > 7
                  ? 'border-ql-accent/35 bg-ql-accent-soft/70 text-ql-ink'
                  : nextDeadline.daysRemaining >= 0
                    ? 'border-amber-300 bg-amber-50/90 text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200'
                    : 'border-rose-300 bg-rose-50/90 text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200'
              }`}
              title={L(
                `Next statutory deadline: ${nextDeadline.titleEn} due on ${nextDeadline.adjustedDeadline}`,
                `পরবর্তী সংবিধিবদ্ধ সময়সীমা: ${nextDeadline.titleBn} দাখিল ${nextDeadline.adjustedDeadline}`,
              )}
            >
              <CalendarClock size={13} aria-hidden className="text-ql-accent" />
              <span>{shortObligationLabel(nextDeadline.category)}</span>
              <span className="opacity-45">·</span>
              <span className="font-mono text-[11px]">
                {nextDeadline.daysRemaining > 0
                  ? L(`${nextDeadline.daysRemaining}d`, `${nextDeadline.daysRemaining} দিন`)
                  : nextDeadline.daysRemaining === 0
                    ? L('Today', 'আজ')
                    : L(`${Math.abs(nextDeadline.daysRemaining)}d late`, `${Math.abs(nextDeadline.daysRemaining)} দিন বিলম্বিত`)}
              </span>
            </Link>
          ) : null}

          <button
            type="button"
            onClick={onOpenPalette}
            className="flex h-9 items-center gap-2.5 rounded-[9px] border border-ql-border bg-ql-surface-muted/45 px-3 text-[12px] font-semibold text-ql-ink-muted transition-all hover:border-ql-border-strong hover:bg-ql-surface hover:text-ql-ink"
          >
            <Search size={14} aria-hidden className="shrink-0 text-ql-accent" />
            <span className="sr-only">{L('Search or jump to', 'খুঁজুন বা যান')}</span>
            <span className="hidden md:inline" aria-hidden>
              {L('Search entries, parties, Mushak…', 'এন্ট্রি, পক্ষ, মূসক খুঁজুন…')}
            </span>
            <kbd className="hidden rounded border border-ql-border bg-ql-surface px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-ql-ink-subtle sm:inline">
              ⌘K
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => setLocale(locale === 'bn-BD' ? 'en-BD' : 'bn-BD')}
            className="flex h-9 items-center gap-1.5 rounded-[9px] border border-ql-border bg-ql-surface px-2.5 text-[12px] font-bold text-ql-ink-muted transition-colors hover:border-ql-border-strong hover:bg-ql-surface-muted hover:text-ql-ink"
            aria-label={
              locale === 'bn-BD' ? 'বাংলা — ইংরেজিতে পরিবর্তন করুন' : 'English — switch to Bangla'
            }
          >
            <Languages size={15} aria-hidden className="text-ql-accent" />
            <span className="hidden sm:inline">{locale === 'bn-BD' ? 'বাংলা' : 'EN'}</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            className="grid h-9 w-9 place-items-center rounded-[9px] border border-ql-border bg-ql-surface text-ql-ink-muted transition-colors hover:border-ql-border-strong hover:bg-ql-surface-muted hover:text-ql-ink"
            aria-label={
              theme === 'DARK'
                ? L('Use light theme', 'হালকা থিম ব্যবহার করুন')
                : L('Use dark theme', 'গাঢ় থিম ব্যবহার করুন')
            }
          >
            {theme === 'DARK' ? <Sun size={15} aria-hidden /> : <Moon size={15} aria-hidden />}
          </button>

          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="grid h-9 w-9 place-items-center rounded-[9px] border border-ql-border bg-ql-surface text-ql-ink-muted transition-colors hover:border-ql-border-strong hover:bg-ql-surface-muted hover:text-ql-ink"
            aria-label={L('Help and keyboard shortcuts', 'সহায়তা ও কীবোর্ড শর্টকাট')}
          >
            <CircleHelp size={15} aria-hidden />
          </button>

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              className="flex h-9 items-center gap-2 rounded-[9px] border border-ql-border bg-ql-surface pl-1.5 pr-2.5 text-left transition-colors hover:border-ql-border-strong hover:bg-ql-surface-muted"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              <span className="grid h-6 w-6 place-items-center rounded-[6px] bg-gradient-to-br from-[#082d58] to-[#00b9a8] text-[10.5px] font-extrabold text-white shadow-sm">
                {initials(auth.user?.name ?? auth.user?.email ?? '?')}
              </span>
              <span className="hidden min-w-0 sm:block">
                <span className="block max-w-[136px] truncate text-[12px] font-extrabold leading-tight tracking-[-0.015em] text-ql-ink">
                  {auth.user?.name ?? L('Signed in', 'সাইন ইন করা')}
                </span>
              </span>
              <ChevronDown size={13} aria-hidden className="text-ql-ink-subtle" />
            </button>

            {menuOpen ? (
              <div
                role="menu"
                aria-label={L('Account menu', 'অ্যাকাউন্ট মেনু')}
                className="absolute right-0 mt-1.5 w-[264px] overflow-hidden rounded-ql border border-ql-border bg-ql-surface p-1.5 shadow-ql-popover"
              >
                <div className="border-b border-ql-border px-3 py-2.5">
                  <p className="truncate text-[13px] font-extrabold tracking-[-0.015em] text-ql-ink">
                    {auth.user?.name}
                  </p>
                  <p className="truncate text-[11.5px] text-ql-ink-muted">{auth.user?.email}</p>
                  {role ? (
                    <p className="mt-1.5 flex items-center gap-1.5 text-[11.5px] font-semibold text-ql-accent">
                      <ShieldCheck size={13} aria-hidden /> {L(role.label_en, role.label_bn)}
                    </p>
                  ) : null}
                </div>
                <Link
                  to="/app/account"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                  className="mt-1 flex min-h-9 items-center gap-2 rounded-ql-control px-2.5 text-[12.5px] font-semibold text-ql-ink hover:bg-ql-surface-muted"
                >
                  <UserRound size={15} aria-hidden className="text-ql-ink-muted" />{' '}
                  {L('Account & sessions', 'অ্যাকাউন্ট ও সেশন')}
                </Link>
                {auth.hasOrganisationPermission('MANAGE_USERS_AND_ORG') ? (
                  <Link
                    to="/app/team"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-9 items-center gap-2 rounded-ql-control px-2.5 text-[12.5px] font-semibold text-ql-ink hover:bg-ql-surface-muted"
                  >
                    <Users size={15} aria-hidden className="text-ql-ink-muted" />{' '}
                    {L('Team & access', 'টিম ও প্রবেশাধিকার')}
                  </Link>
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void signOut()}
                  disabled={signingOut}
                  className="flex min-h-9 w-full items-center gap-2 rounded-ql-control px-2.5 text-left text-[12.5px] font-semibold text-ql-danger hover:bg-ql-danger-soft disabled:opacity-60"
                >
                  <LogOut size={15} aria-hidden />{' '}
                  {signingOut ? L('Signing out…', 'সাইন আউট হচ্ছে…') : L('Sign out', 'সাইন আউট')}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <Dialog
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title={L('Help and keyboard shortcuts', 'সহায়তা ও কীবোর্ড শর্টকাট')}
        description={L(
          'Work from the navigation or the command palette. Every action is permission-checked by the server.',
          'নেভিগেশন বা কমান্ড প্যালেট থেকে কাজ করুন। প্রতিটি কার্যক্রম সার্ভার দ্বারা অনুমতি-যাচাইকৃত।',
        )}
      >
        <dl className="space-y-3 text-[13px] leading-6 text-ql-ink-muted">
          <div>
            <dt className="font-semibold text-ql-ink">Ctrl / ⌘ + K</dt>
            <dd>
              {L(
                'Search documents, parties, items and journals, or jump to a screen.',
                'ডকুমেন্ট, পক্ষ, আইটেম ও জার্নাল খুঁজুন বা স্ক্রিনে যান।',
              )}
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-ql-ink">Ctrl / ⌘ + B</dt>
            <dd>
              {L(
                'Collapse or expand the navigation rail on desktop.',
                'ডেস্কটপে নেভিগেশন রেল সংকুচিত বা প্রসারিত করুন।',
              )}
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-ql-ink">
              {L('Posting is irreversible', 'পোস্টিং অপরিবর্তনীয়')}
            </dt>
            <dd>
              {L(
                'Review the tax and journal preview before posting. Posted records can only be corrected through a linked reversal with a reason and the required permission.',
                'পোস্ট করার আগে কর ও জার্নাল প্রিভিউ পর্যালোচনা করুন। পোস্টকৃত রেকর্ড শুধুমাত্র কারণ ও প্রয়োজনীয় অনুমতিসহ সংযুক্ত রিভার্সালের মাধ্যমে সংশোধন করা যায়।',
              )}
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-ql-ink">
              {L('Data and statutory limits', 'ডেটা ও সংবিধিবদ্ধ সীমা')}
            </dt>
            <dd>
              {L(
                'Screens show server-backed records from the selected company. Tax and statutory outputs remain drafts until a qualified professional reviews the applicable rules; this build does not file returns.',
                'স্ক্রিনগুলো নির্বাচিত কোম্পানির সার্ভার-ভিত্তিক রেকর্ড দেখায়। যোগ্য পেশাদার প্রযোজ্য নিয়ম পর্যালোচনা না করা পর্যন্ত কর ও সংবিধিবদ্ধ আউটপুট খসড়া থাকে; এই সংস্করণ রিটার্ন দাখিল করে না।',
              )}
            </dd>
          </div>
        </dl>
      </Dialog>
    </header>
  );
}

function initials(value: string): string {
  return value
    .replace(/[^A-Za-z0-9\u0980-\u09FF ]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export default AppTopBar;
