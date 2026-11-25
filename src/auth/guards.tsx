import { useEffect, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from './AuthContext';
import { FintuityLoader } from '../components/brand/FintuityBrand';
import { loadPreferredLocale } from '../core/storage/preferences';
import { localized } from '../core/i18n';

export function AuthLoading({ label = 'Checking your session…' }: { label?: string }) {
  const locale = loadPreferredLocale();
  return (
    <div className="ql-theme grid min-h-screen place-items-center bg-ql-paper px-4">
      <div className="rounded-ql border border-ql-border bg-ql-surface px-6 py-5 shadow-ql-card">
        <FintuityLoader
          size={40}
          label={label}
          labelBn="আপনার সেশন যাচাই করা হচ্ছে…"
          locale={locale}
        />
      </div>
    </div>
  );
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const location = useLocation();
  const locale = loadPreferredLocale();
  const isError = auth.status === 'error';

  useEffect(() => {
    if (!isError || typeof document === 'undefined') return;
    document.documentElement.lang = locale;
    document.documentElement.dataset.locale = locale;
  }, [isError, locale]);

  if (auth.status === 'loading') return <AuthLoading />;
  if (isError) {
    const L = (en: string, bn: string) => localized(locale, en, bn);
    const genericError =
      !auth.error ||
      auth.error === 'Unable to reach the identity service.' ||
      auth.error === 'Failed to fetch';
    const message = genericError
      ? L(
          'The server could not be reached. No financial data has been loaded.',
          'সার্ভারের সাথে সংযোগ করা যায়নি। কোনো আর্থিক তথ্য লোড করা হয়নি।',
        )
      : auth.error!;
    const retryLabel = L('Try again', 'আবার চেষ্টা করুন');

    return (
      <div className="ql-theme grid min-h-screen place-items-center bg-ql-paper px-4 text-ql-ink">
        <div
          role="alert"
          className="max-w-md rounded-ql border border-ql-border bg-ql-surface p-6 text-center shadow-ql-card"
        >
          <ShieldAlert size={28} className="mx-auto text-ql-danger" aria-hidden="true" />
          <h1 className="mt-3 text-[20px] font-semibold text-ql-ink">
            {L(
              'Sign-in is temporarily unavailable. Try again.',
              'আপাতত সাইন ইন করা যাচ্ছে না। আবার চেষ্টা করুন।',
            )}
          </h1>
          <p className="mt-2 text-[14px] leading-6 text-ql-ink-muted">{message}</p>
          <button
            type="button"
            onClick={() => void auth.refresh().catch(() => undefined)}
            aria-label={retryLabel}
            className="ql-btn ql-btn-primary mt-4 min-h-11 justify-center text-[14px]"
          >
            {retryLabel}
          </button>
        </div>
      </div>
    );
  }
  if (auth.status === 'expired') {
    const returnTo = `${location.pathname}${location.search}`;
    return <Navigate to={`/session-expired?returnTo=${encodeURIComponent(returnTo)}`} replace />;
  }
  if (auth.status !== 'authenticated') {
    const returnTo = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?returnTo=${encodeURIComponent(returnTo)}`} replace />;
  }
  return <>{children}</>;
}

export function PublicOnly({ children }: { children: ReactNode }) {
  const auth = useAuth();
  if (auth.status === 'loading') return <AuthLoading />;
  if (auth.status === 'authenticated') return <Navigate to="/app" replace />;
  return <>{children}</>;
}
