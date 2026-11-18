import { useCallback, useEffect, useId, useState } from 'react';
import { Clock, Download, FilterX, List, RefreshCcw, ShieldCheck, Table2 } from 'lucide-react';
import { localized, type Locale } from '../../core/i18n';
import { formatCount } from '../../core/money';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { useAuth } from '../../auth/AuthContext';
import { usePreferences } from '../../preferences/AppPreferences';
import { apiErrorMessage, ErrorBanner, INPUT_CLASS, Notice } from '../setup/setupUi';
import { PageHeader } from '../../shell/PageHeader';
import { auditApi, type AuditEvent } from '../../audit/api';

function formatInstant(value: string, locale: Locale): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
}

function downloadText(text: string, filename: string): void {
  if (typeof window === 'undefined') return;
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function formatScalar(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function SnapshotBlock({ label, value }: { label: string; value: Record<string, unknown> | null }) {
  if (!value || Object.keys(value).length === 0) return null;
  const pairs = Object.entries(value);
  return (
    <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted p-2">
      <p className="text-[12px] font-semibold text-ql-ink">{label}</p>
      <dl className="mt-1 space-y-1 text-[12px]">
        {pairs.map(([key, entry]) => (
          <div key={key} className="flex flex-wrap gap-x-2">
            <dt className="ql-num font-medium text-ql-ink-muted">{key}:</dt>
            <dd className="break-all ql-num text-ql-ink">{formatScalar(entry)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export default function AuditLogPage() {
  const { locale, numeralScript } = usePreferences();
  const auth = useAuth();
  const companyId = auth.activeCompany?.id ?? '';
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const canExport = auth.hasCompanyPermission('EXPORT_DATA');

  const fromId = useId();
  const toId = useId();
  const actionId = useId();
  const actorId = useId();
  const searchId = useId();

  const [entries, setEntries] = useState<AuditEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [action, setAction] = useState('');
  const [actorUserId, setActorUserId] = useState('');
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [viewMode, setViewMode] = useState<'TIMELINE' | 'TABLE'>('TIMELINE');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const limit = 50;

  const hasFilters = Boolean(from || to || action || actorUserId || q);

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const response = await auditApi.list(companyId, {
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(action ? { action } : {}),
        ...(actorUserId ? { actorUserId } : {}),
        ...(q ? { q } : {}),
        limit,
        offset,
      });
      setEntries(response.entries);
      setTotal(response.total);
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
    } finally {
      setLoading(false);
    }
  }, [action, actorUserId, companyId, from, locale, offset, q, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const clearFilters = (): void => {
    setFrom('');
    setTo('');
    setAction('');
    setActorUserId('');
    setQ('');
    setOffset(0);
  };

  const exportLog = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const exported = await auditApi.exportCsv(companyId, {
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(action ? { action } : {}),
        ...(actorUserId ? { actorUserId } : {}),
        ...(q ? { q } : {}),
      });
      downloadText(exported.text, exported.filename ?? `audit-log-${companyId}.csv`);
      setNotice(L('Audit log exported and the export was recorded.', 'অডিট লগ রপ্তানি হয়েছে এবং রপ্তানি কার্যক্রম নথিভুক্ত হয়েছে।'));
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
    } finally {
      setBusy(false);
    }
  };

  const page = Math.floor(offset / limit) + 1;
  const pages = Math.max(Math.ceil(total / limit), 1);
  const formattedTotal = formatCount(total, numeralScript);
  const formattedPage = formatCount(page, numeralScript);
  const formattedPages = formatCount(pages, numeralScript);

  if (!auth.hasCompanyPermission('VIEW_REPORTS')) {
    return (
      <div className="space-y-4">
        <PageHeader
          title={L('Audit trail', 'অডিট ইতিহাস')}
          description={L('Immutable log of company actions and statutory changes.', 'কোম্পানির কার্যক্রম ও বিধিবদ্ধ পরিবর্তনের স্থায়ী ইতিহাস।')}
        />
        <Notice
          tone="warning"
          message={L(
            'Your role cannot view the audit log. Ask a controller, owner, administrator or auditor for access.',
            'আপনার ভূমিকা অডিট লগ দেখতে পারে না। প্রবেশাধিকারের জন্য নিয়ন্ত্রক, মালিক, প্রশাসক বা নিরীক্ষকের কাছে জিজ্ঞাসা করুন।',
          )}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={L('Immutable Compliance Trail', 'অপরিবর্তনীয় সম্মতি ট্রেইল')}
        title={L('Append-only activity trail', 'সংযোজন-শুধু কার্যক্রমের ইতিহাস')}
        description={L(
          'Who did what, when, from where, why and what changed. Every workspace event is preserved permanently for review—covering identity, company setup, masters, documents, journals, payments, period close, approvals, and exports.',
          'কে কী করেছে, কখন, কোথা থেকে, কেন এবং কী পরিবর্তন হয়েছে। প্রতিটি ওয়ার্কস্পেস কার্যক্রম পর্যালোচনার জন্য স্থায়ীভাবে সংরক্ষিত থাকে—পরিচয়, কোম্পানি সেটআপ, মাস্টার ডেটা, নথি, জার্নাল, পেমেন্ট, হিসাবকাল সমাপনী, অনুমোদন ও রপ্তানি সহ।',
        )}
        actions={
          canExport ? (
            <button type="button" className="ql-btn ql-btn-secondary min-h-10" disabled={busy} onClick={() => void exportLog()}>
              <Download size={15} aria-hidden="true" /> {busy ? L('Exporting…', 'রপ্তানি হচ্ছে…') : L('Export CSV', 'সিএসভি রপ্তানি')}
            </button>
          ) : null
        }
      />

      {error ? <ErrorBanner message={error} locale={locale} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      <section className="ql-card p-4 sm:p-5">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          <div className="block">
            <label htmlFor={fromId} className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('From', 'থেকে')}
            </label>
            <input id={fromId} type="date" className={`${INPUT_CLASS} mt-1`} value={from} onChange={(event) => { setFrom(event.target.value); setOffset(0); }} />
          </div>
          <div className="block">
            <label htmlFor={toId} className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('To', 'পর্যন্ত')}
            </label>
            <input id={toId} type="date" className={`${INPUT_CLASS} mt-1`} value={to} onChange={(event) => { setTo(event.target.value); setOffset(0); }} />
          </div>
          <div className="block">
            <label htmlFor={actionId} className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('Action', 'কার্যক্রম')}
            </label>
            <input id={actionId} className={`${INPUT_CLASS} mt-1`} value={action} onChange={(event) => { setAction(event.target.value); setOffset(0); }} placeholder="journal.posted" />
          </div>
          <div className="block">
            <label htmlFor={actorId} className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('Actor user ID', 'ব্যবহারকারীর আইডি')}
            </label>
            <input id={actorId} className={`${INPUT_CLASS} mt-1`} value={actorUserId} onChange={(event) => { setActorUserId(event.target.value); setOffset(0); }} placeholder="UUID" />
          </div>
          <div className="block">
            <label htmlFor={searchId} className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('Search', 'অনুসন্ধান')}
            </label>
            <input id={searchId} className={`${INPUT_CLASS} mt-1`} value={q} onChange={(event) => { setQ(event.target.value); setOffset(0); }} placeholder={L('Entity, reason or action', 'সত্তা, কারণ বা কার্যক্রম')} />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-ql-border pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="ql-btn ql-btn-secondary min-h-9 text-[12px]" onClick={() => void load()} disabled={loading}>
              <RefreshCcw size={13} aria-hidden="true" /> {L('Refresh', 'রিফ্রেশ')}
            </button>
            {hasFilters ? (
              <button type="button" className="ql-btn ql-btn-secondary min-h-9 text-[12px]" onClick={clearFilters}>
                <FilterX size={13} aria-hidden="true" /> {L('Clear filters', 'ফিল্টার মুছুন')}
              </button>
            ) : null}
            <span className="ql-badge ql-badge-neutral ql-num text-[12px]">
              <ShieldCheck size={12} aria-hidden="true" /> {formattedTotal} {L('events', 'ঘটনা')}
            </span>
          </div>

          <div className="ql-seg flex items-center p-0.5" role="group" aria-label={L('Audit layout view', 'অডিট লেআউট')}>
            <button
              type="button"
              onClick={() => setViewMode('TIMELINE')}
              aria-pressed={viewMode === 'TIMELINE'}
              data-active={viewMode === 'TIMELINE'}
              className="ql-seg-item inline-flex items-center gap-1.5 px-3 py-1 text-[12px] font-semibold"
            >
              <List size={13} aria-hidden="true" />
              {L('Ledger Timeline', 'লেজার টাইমলাইন')}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('TABLE')}
              aria-pressed={viewMode === 'TABLE'}
              data-active={viewMode === 'TABLE'}
              className="ql-seg-item inline-flex items-center gap-1.5 px-3 py-1 text-[12px] font-semibold"
            >
              <Table2 size={13} aria-hidden="true" />
              {L('Compact Table', 'টেবিল ভিউ')}
            </button>
          </div>
        </div>
      </section>

      {viewMode === 'TIMELINE' ? (
        <section className="ql-card p-5 sm:p-6">
          {loading && entries.length === 0 ? (
            <div className="space-y-3" role="status" aria-label={L('Loading audit events', 'অডিট তথ্য লোড হচ্ছে')}>
              <div className="ql-skeleton h-20 w-full" />
              <div className="ql-skeleton h-20 w-full" />
              <div className="ql-skeleton h-20 w-full" />
            </div>
          ) : entries.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-ql-ink-muted">
              {L('No audit event matches these filters.', 'এই ফিল্টারে কোনো অডিট ঘটনা নেই।')}
            </p>
          ) : (
            <div className="relative pl-6">
              <div className="absolute bottom-2 left-2.5 top-2 w-px bg-ql-border" aria-hidden="true" />
              <ol className="space-y-3.5">
                {entries.map((event) => {
                  const hasDiff = Boolean(
                    (event.before && Object.keys(event.before).length > 0) ||
                      (event.after && Object.keys(event.after).length > 0),
                  );
                  const actionLower = event.action.toLowerCase();
                  const dotTone = /reject|void|delete|fail|lock|reopen/.test(actionLower)
                    ? 'bg-ql-danger'
                    : /approve|post|verify|submit|filed/.test(actionLower)
                      ? 'bg-ql-accent'
                      : 'bg-ql-brand';
                  const badgeTone = /reject|void|delete|fail/.test(actionLower)
                    ? 'ql-badge-danger'
                    : /lock|reopen/.test(actionLower)
                      ? 'ql-badge-warn'
                      : /approve|post|verify|submit|filed/.test(actionLower)
                        ? 'ql-badge-accent'
                        : 'ql-badge-brand';

                  return (
                    <li key={event.id} className="relative">
                      <span
                        className={`absolute -left-[19px] top-4 h-2.5 w-2.5 rounded-full ring-4 ring-ql-surface ${dotTone}`}
                        aria-hidden="true"
                      />
                      <div className="rounded-ql border border-ql-border bg-ql-surface-muted/45 p-4 transition-colors hover:border-ql-border-strong">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`ql-badge ${badgeTone} text-[12px]`}>
                              {humanizeEnumLabel(event.action.replaceAll('.', '_'), locale)}
                            </span>
                            <span className="ql-num text-[12px] font-medium text-ql-ink-muted">{event.action}</span>
                            <span className="ql-badge ql-badge-neutral text-[12px]">
                              {humanizeEnumLabel(event.entityType, locale)}
                              {event.entityId ? ` · ${event.entityId.slice(0, 12)}` : ''}
                            </span>
                          </div>
                          <span className="inline-flex items-center gap-1.5 ql-num text-[12px] text-ql-ink-muted">
                            <Clock size={12} aria-hidden="true" />
                            {formatInstant(event.createdAt, locale)}
                          </span>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[12.5px]">
                          <div>
                            <span className="font-semibold text-ql-ink">{event.actorName ?? L('System', 'সিস্টেম')}</span>
                            {event.actorUserId ? (
                              <span className="ql-num ml-1.5 text-[12px] text-ql-ink-subtle">#{event.actorUserId.slice(0, 8)}</span>
                            ) : null}
                            {event.reason ? (
                              <span className="ml-2 text-ql-ink-muted">— {event.reason}</span>
                            ) : null}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[12px] text-ql-ink-subtle">
                            {event.ip ? <span className="ql-num">IP {event.ip}</span> : null}
                          </div>
                        </div>

                        {hasDiff ? (
                          <details className="mt-2.5 border-t border-ql-border/70 pt-2">
                            <summary className="cursor-pointer text-[12px] font-semibold text-ql-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus">
                              {L('Inspect before / after snapshot', 'পূর্ববর্তী ও পরবর্তী পরিবর্তন দেখুন')}
                            </summary>
                            <div className="mt-2 grid gap-2 md:grid-cols-2">
                              <SnapshotBlock label={L('Before', 'আগে')} value={event.before} />
                              <SnapshotBlock label={L('After', 'পরে')} value={event.after} />
                            </div>
                          </details>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-ql-border pt-3">
            <span className="ql-num text-[12px] text-ql-ink-muted">
              {L('Page', 'পৃষ্ঠা')} {formattedPage} / {formattedPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                className="ql-btn ql-btn-secondary min-h-9 text-[12px]"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(offset - limit, 0))}
              >
                {L('Previous', 'আগের')}
              </button>
              <button
                type="button"
                className="ql-btn ql-btn-secondary min-h-9 text-[12px]"
                disabled={offset + limit >= total}
                onClick={() => setOffset(offset + limit)}
              >
                {L('Next', 'পরের')}
              </button>
            </div>
          </div>
        </section>
      ) : (
      <DataTableContainer
        className="shadow-card"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="ql-num text-[12px] text-ql-ink-muted">
              {L('Page', 'পৃষ্ঠা')} {formattedPage} / {formattedPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                className="ql-btn ql-btn-secondary min-h-9 text-[12px]"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(offset - limit, 0))}
              >
                {L('Previous', 'আগের')}
              </button>
              <button
                type="button"
                className="ql-btn ql-btn-secondary min-h-9 text-[12px]"
                disabled={offset + limit >= total}
                onClick={() => setOffset(offset + limit)}
              >
                {L('Next', 'পরের')}
              </button>
            </div>
          </div>
        }
      >
        {loading && entries.length === 0 ? (
          <div className="space-y-2.5 p-4" role="status" aria-label={L('Loading audit events', 'অডিট তথ্য লোড হচ্ছে')}>
            <div className="ql-skeleton h-10 w-full" />
            <div className="ql-skeleton h-10 w-full" />
            <div className="ql-skeleton h-10 w-full" />
            <div className="ql-skeleton h-10 w-full" />
          </div>
        ) : (
          <table className="ql-table w-full min-w-[780px]">
            <caption className="sr-only">{L('Audit activity events', 'অডিট কার্যক্রমের তালিকা')}</caption>
            <thead>
              <tr>
                <th scope="col">{L('Time', 'সময়')}</th>
                <th scope="col">{L('Actor', 'ব্যবহারকারী')}</th>
                <th scope="col">{L('Action', 'কার্যক্রম')}</th>
                <th scope="col">{L('Entity', 'সত্তা')}</th>
                <th scope="col">{L('Reason', 'কারণ')}</th>
                <th scope="col">{L('Source', 'উৎস')}</th>
                <th scope="col">{L('Changes', 'পরিবর্তন')}</th>
              </tr>
            </thead>
            <tbody>
              {entries.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[13px] text-ql-ink-muted">
                    {L('No audit event matches these filters.', 'এই ফিল্টারে কোনো অডিট ঘটনা নেই।')}
                  </td>
                </tr>
              ) : (
                entries.map((event) => {
                  const hasDiff = Boolean(
                    (event.before && Object.keys(event.before).length > 0) ||
                      (event.after && Object.keys(event.after).length > 0),
                  );
                  return (
                    <tr key={event.id} className="align-top">
                      <td className="ql-num whitespace-nowrap text-[12px] text-ql-ink-muted">
                        {formatInstant(event.createdAt, locale)}
                      </td>
                      <td className="text-[12px]">
                        <p className="font-semibold text-ql-ink">{event.actorName ?? '—'}</p>
                        <p className="ql-num text-[12px] text-ql-ink-subtle">{event.actorUserId?.slice(0, 8) ?? '—'}</p>
                      </td>
                      <td className="text-[12px]">
                        <p className="font-semibold text-ql-ink">{humanizeEnumLabel(event.action.replaceAll('.', '_'), locale)}</p>
                        <p className="ql-num text-[12px] text-ql-ink-subtle">{event.action}</p>
                      </td>
                      <td className="text-[12px]">
                        <p className="text-ql-ink">{humanizeEnumLabel(event.entityType, locale)}</p>
                        <p className="ql-num text-[12px] text-ql-ink-subtle">{event.entityId ?? '—'}</p>
                      </td>
                      <td className="max-w-[240px] text-[12px] text-ql-ink-muted">{event.reason ?? '—'}</td>
                      <td className="max-w-[200px] text-[12px] text-ql-ink-muted">
                        <p className="ql-num">{event.ip ?? '—'}</p>
                        {event.userAgent ? <p className="mt-0.5 break-words text-ql-ink-subtle">{event.userAgent}</p> : null}
                      </td>
                      <td className="max-w-[320px] text-[12px] text-ql-ink-muted">
                        {hasDiff ? (
                          <details>
                            <summary className="cursor-pointer text-[12px] font-semibold text-ql-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus">
                              {L('Inspect changes', 'পরিবর্তন দেখুন')}
                            </summary>
                            <div className="mt-2 space-y-2">
                              <SnapshotBlock label={L('Before', 'আগে')} value={event.before} />
                              <SnapshotBlock label={L('After', 'পরে')} value={event.after} />
                            </div>
                          </details>
                        ) : (
                          <span className="text-ql-ink-subtle">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        )}
      </DataTableContainer>
      )}
    </div>
  );
}
