// Application entry point.
//
// `./core/money` MUST be the first import: it installs the BigInt.prototype.toJSON patch before any
// module can call JSON.stringify on poisha values (snapshots, audit exports, clipboard payloads).
//
// The public marketing site and the authenticated application are separate lazy entries. A visitor
// on `/` never downloads the workstations, providers or any financial screen; the
// app entry is fetched only for `/app` and the authentication routes.
import './core/money';
import '@fontsource-variable/inter';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource/hind-siliguri/400.css';
import '@fontsource/hind-siliguri/600.css';
import '@fontsource/hind-siliguri/700.css';
import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { loadPreferredLocale } from './core/storage/preferences';
import { getRootRecoveryCopy } from './core/rootRecovery';

const APP_ROUTE_PREFIXES = [
  '/app',
  '/login',
  '/sandbox',
  '/demo',
  '/evaluation',
  '/forgot-password',
  '/reset-password',
  '/accept-invitation',
  '/verify-email',
  '/session-expired',
];

function isApplicationRoute(pathname: string): boolean {
  return APP_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

const container = document.getElementById('root');

if (!container) {
  throw new Error('Fintuity Accounting Suite could not start: #root is missing from index.html.');
}

const root = createRoot(container);
const pathname = typeof window === 'undefined' ? '/' : window.location.pathname;

const entry = isApplicationRoute(pathname) ? import('./App') : import('./marketing/MarketingApp');

entry
  .then(({ default: Root }) => {
    root.render(
      <StrictMode>
        <Root />
      </StrictMode>,
    );
  })
  .catch(() => {
    const locale = loadPreferredLocale();
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
      document.documentElement.dataset.locale = locale;
    }
    const copy = getRootRecoveryCopy(locale);
    root.render(
      <div className="ql-theme flex min-h-screen items-center justify-center bg-ql-paper px-6 text-ql-ink">
        <div role="alert" className="max-w-md rounded-ql border border-ql-border bg-ql-surface p-6 text-center shadow-ql-card">
          <h1 className="text-[22px] font-semibold text-ql-ink">{copy.title}</h1>
          <p className="mt-2 text-[14px] leading-6 text-ql-ink-muted">{copy.body}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              aria-label={copy.retry}
              className="ql-btn ql-btn-primary min-h-11"
            >
              {copy.retry}
            </button>
            <a href="/" className="ql-btn ql-btn-secondary min-h-11">
              {copy.home}
            </a>
          </div>
        </div>
      </div>,
    );
  });
