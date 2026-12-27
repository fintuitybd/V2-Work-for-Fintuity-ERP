// Fintuity Accounting Suite route shell.
//
// Authentication pages are the only screens in this entry. The authenticated shell (providers,
// workspaces, ledger, layout and command palette) is a separate lazy chunk, so signing in does not
// download the financial application before the user is authenticated.
import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext';
import { RequireAuth } from './auth/guards';
import { FintuityLoader } from './components/brand/FintuityBrand';
import { loadStoredPreferences } from './core/storage/preferences';
import LoginPage from './pages/auth/LoginPage';
import ForgotPasswordPage from './pages/auth/ForgotPasswordPage';
import ResetPasswordPage from './pages/auth/ResetPasswordPage';
import AcceptInvitationPage from './pages/auth/AcceptInvitationPage';
import VerifyEmailPage from './pages/auth/VerifyEmailPage';
import SessionExpiredPage from './pages/auth/SessionExpiredPage';

const ErpShell = lazy(() => import('./ErpShell'));

function AppLoading() {
  const locale = loadStoredPreferences().locale === 'bn-BD' ? 'bn-BD' : 'en-BD';
  return (
    <div className="ql-theme flex min-h-screen items-center justify-center bg-ql-paper px-6 text-ql-ink">
      <FintuityLoader size={48} locale={locale} label="Loading workspace…" labelBn="কার্যস্থান লোড হচ্ছে…" />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<Navigate to="/app" replace />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/sandbox" element={<LoginPage sandboxOnly />} />
          <Route path="/demo" element={<Navigate to="/sandbox" replace />} />
          <Route path="/evaluation" element={<Navigate to="/sandbox" replace />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/accept-invitation/:token" element={<AcceptInvitationPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/session-expired" element={<SessionExpiredPage />} />
          <Route
            path="/app/*"
            element={
              <RequireAuth>
                <Suspense fallback={<AppLoading />}>
                  <ErpShell />
                </Suspense>
              </RequireAuth>
            }
          />
          <Route path="*" element={<Navigate to="/app" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
