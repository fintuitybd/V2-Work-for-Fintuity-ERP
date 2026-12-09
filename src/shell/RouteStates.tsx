import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CircleAlert, ShieldAlert } from 'lucide-react';
import { usePreferences } from '../preferences/AppPreferences';
import { FintuityLoader } from '../components/brand/FintuityBrand';

export function RouteLoading({ label, labelBn }: { label?: string; labelBn?: string }) {
  const { locale } = usePreferences();
  const text = locale === 'bn-BD' ? labelBn ?? 'কার্যস্থান লোড হচ্ছে…' : label ?? 'Loading workspace…';
  return (
    <div className="space-y-5">
      <FintuityLoader size={38} label={text} />
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-ql-card border border-ql-border bg-ql-surface px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="ql-skeleton h-9 w-52 rounded-ql-control" />
          <div className="ql-skeleton h-9 w-28 rounded-ql-control" />
          <div className="ql-skeleton h-9 w-28 rounded-ql-control" />
        </div>
        <div className="ql-skeleton h-9 w-32 rounded-ql-control" />
      </div>
      <div className="overflow-hidden rounded-ql-card border border-ql-border bg-ql-surface">
        <div className="grid grid-cols-4 gap-4 border-b border-ql-border bg-ql-surface-muted px-4 py-3">
          <div className="ql-skeleton h-3.5 w-24" />
          <div className="ql-skeleton h-3.5 w-28" />
          <div className="ql-skeleton h-3.5 w-20" />
          <div className="ql-skeleton ms-auto h-3.5 w-20" />
        </div>
        <div className="divide-y divide-ql-border/70">
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="grid grid-cols-4 items-center gap-4 px-4 py-3.5">
              <div className="ql-skeleton h-3.5 w-28" />
              <div className="ql-skeleton h-3.5 w-40" />
              <div className="ql-skeleton h-5 w-20 rounded-full" />
              <div className="ql-skeleton ms-auto h-3.5 w-24" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function NotFoundPage({ pathname }: { pathname: string }) {
  const { locale } = usePreferences();
  const L = (en: string, bn: string) => (locale === 'bn-BD' ? bn : en);
  return (
    <section className="mx-auto max-w-2xl py-10">
      <div className="ql-card p-6 sm:p-8">
        <p className="mb-1.5 text-[12px] font-medium uppercase tracking-[0.04em] text-ql-ink-subtle">
          404 · {L('Not found', 'পাওয়া যায়নি')}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[20px] font-semibold leading-7 tracking-[-0.015em] text-ql-ink">
            {L('This page does not exist', 'এই পৃষ্ঠাটি নেই')}
          </h1>
          <span className="ql-badge ql-badge-neutral ql-num">404</span>
        </div>
        <p className="mt-2.5 text-[14px] leading-6 text-ql-ink-muted">
          {L('The address', 'ঠিকানা')} <span className="ql-num rounded bg-ql-surface-muted px-1.5 py-0.5 text-[13px] font-medium text-ql-ink">{pathname}</span>{' '}
          {L(
            'is not a screen in this workspace. Nothing was changed.',
            'এই কার্যস্থানের কোনো স্ক্রিন নয়। কিছুই পরিবর্তন করা হয়নি।',
          )}
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <Link to="/app" className="ql-btn ql-btn-primary min-h-10">
            {L('Go to Home', 'হোমে যান')}
          </Link>
          <Link to="/app/reports" className="ql-btn ql-btn-secondary min-h-10">
            {L('Open reports', 'রিপোর্ট খুলুন')}
          </Link>
        </div>
      </div>
    </section>
  );
}

export function PermissionDeniedPage({ sectionLabel }: { sectionLabel?: string }) {
  const { locale } = usePreferences();
  const L = (en: string, bn: string) => (locale === 'bn-BD' ? bn : en);
  return (
    <section className="mx-auto max-w-2xl py-10">
      <div className="ql-card p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-3">
          <ShieldAlert size={24} className="text-ql-warning" aria-hidden />
          <h1 className="text-[20px] font-semibold leading-7 tracking-[-0.015em] text-ql-ink">
            {L('You do not have access to this screen', 'এই স্ক্রিনে আপনার প্রবেশাধিকার নেই')}
          </h1>
          <span className="ql-badge ql-badge-warning ql-num">403</span>
        </div>
        <p className="mt-2.5 text-[14px] leading-6 text-ql-ink-muted">
          {sectionLabel ? `${sectionLabel} ${L('requires additional permissions in your organisation. ', 'আপনার প্রতিষ্ঠানে অতিরিক্ত অনুমতির প্রয়োজন। ')}` : ''}
          {L(
            'Nothing was changed. Ask an organisation owner or administrator if you need access to this workspace.',
            'কিছুই পরিবর্তন করা হয়নি। প্রবেশাধিকারের জন্য আপনার প্রতিষ্ঠানের মালিক বা প্রশাসকের সাথে যোগাযোগ করুন।',
          )}
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <Link to="/app" className="ql-btn ql-btn-primary min-h-10">
            {L('Go to Home', 'হোমে যান')}
          </Link>
          <Link to="/app/account" className="ql-btn ql-btn-secondary min-h-10">
            {L('Account & sessions', 'অ্যাকাউন্ট ও সেশন')}
          </Link>
        </div>
      </div>
    </section>
  );
}

interface RouteErrorBoundaryProps {
  children: ReactNode;
  title?: string;
  message?: string;
  reloadLabel?: string;
}

interface RouteErrorBoundaryState {
  error: Error | null;
}

/**
 * Contains a rendering failure to the route area. The user sees a stable message and a reload
 * action; no stack trace, server detail or other company data is shown.
 */
export class RouteErrorBoundary extends Component<RouteErrorBoundaryProps, RouteErrorBoundaryState> {
  state: RouteErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): RouteErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Keep diagnostic detail in the browser console only. The server request id, if any, is shown by
    // the API error component rather than this boundary.
    console.error('Route rendering failed', error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <section className="mx-auto max-w-2xl py-10" role="alert">
          <CircleAlert size={28} className="text-ql-danger" aria-hidden />
          <h1 className="mt-3 text-[20px] font-semibold leading-7 tracking-[-0.015em] text-ql-ink">
            {this.props.title ?? 'This screen could not be displayed'}
          </h1>
          <p className="mt-2 text-[14px] leading-6 text-ql-ink-muted">
            {this.props.message ??
              'No financial action was submitted by this screen. Reload the page. If the problem continues, contact your administrator with the time it happened.'}
          </p>
          <button type="button" className="ql-btn ql-btn-primary mt-5" onClick={() => window.location.reload()}>
            {this.props.reloadLabel ?? 'Reload page'}
          </button>
        </section>
      );
    }
    return this.props.children;
  }
}
