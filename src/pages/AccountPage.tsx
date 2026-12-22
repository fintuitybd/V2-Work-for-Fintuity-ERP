import { BadgeCheck, KeyRound, Loader2, LogOut, MonitorSmartphone, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ApiError, authApi } from '../auth/api';
import { useAuth } from '../auth/AuthContext';
import { ROLE_LABELS } from '../auth/roles';
import type { SessionSummary } from '../auth/types';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { localized } from '../core/i18n';
import { formatPoisha } from '../core/money';
import type { AppSettings } from '../core/types';
import { usePreferences } from '../preferences/AppPreferences';
import { PageHeader } from '../shell/PageHeader';
import { DisplayPreferences } from './DisplayPreferences';

function formatInstant(value: string, locale: AppSettings['locale']): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
}

export default function AccountPage() {
  const { pathname } = useLocation();
  const securityOnly = pathname === '/app/settings/security';
  const profileOnly = pathname === '/app/settings/account';
  const auth = useAuth();
  const { locale, setLocale, theme, setTheme, numeralScript, setNumeralScript, grouping, setGrouping } =
    usePreferences();
  const navigate = useNavigate();
  const currentPwId = useId();
  const newPwId = useId();
  const confirmPwId = useId();
  const L = useCallback((en: string, bn: string): string => localized(locale, en, bn), [locale]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [pendingRevoke, setPendingRevoke] = useState<SessionSummary | null>(null);
  const [revokingSession, setRevokingSession] = useState(false);

  const loadSessions = useCallback(async (): Promise<void> => {
    if (auth.demoMode) return;
    setLoadingSessions(true);
    try {
      const response = await authApi.sessions();
      setSessions(response.sessions);
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : L('Sessions could not be loaded.', 'সেশন লোড করা যায়নি।'),
      );
    } finally {
      setLoadingSessions(false);
    }
  }, [auth.demoMode, L]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const changePassword = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (newPassword !== confirmPassword) {
      setError(L('The two new passwords do not match.', 'নতুন দুইটি পাসওয়ার্ড মিলছে না।'));
      return;
    }
    setSavingPassword(true);
    try {
      const response = await authApi.changePassword(currentPassword, newPassword);
      setNotice(response.message);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await loadSessions();
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : L('The password could not be changed.', 'পাসওয়ার্ড পরিবর্তন করা যায়নি।'),
      );
    } finally {
      setSavingPassword(false);
    }
  };

  const confirmRevoke = async (): Promise<void> => {
    if (!pendingRevoke) return;
    setRevokingSession(true);
    setError(null);
    try {
      const result = await authApi.revokeSession(pendingRevoke.id);
      setPendingRevoke(null);
      if (result.current) {
        auth.markSignedOut();
        navigate('/login', { replace: true });
        return;
      }
      setNotice(L('Session revoked.', 'সেশন বাতিল হয়েছে।'));
      await loadSessions();
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : L('The session could not be revoked.', 'সেশন বাতিল করা যায়নি।'),
      );
      setPendingRevoke(null);
    } finally {
      setRevokingSession(false);
    }
  };

  const resendVerification = async (): Promise<void> => {
    setError(null);
    try {
      const response = await authApi.resendVerification();
      setNotice(response.message);
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : L('Verification could not be requested.', 'যাচাইয়ের অনুরোধ করা যায়নি।'),
      );
    }
  };

  const signOut = async (): Promise<void> => {
    setError(null);
    try {
      await auth.logout();
      navigate('/login', { replace: true });
    } catch {
      setError(
        L(
          'This session could not be signed out. Check your connection and try again, or avoid leaving this device unattended.',
          'এই সেশনটি সাইন আউট করা যায়নি। আপনার সংযোগ পরীক্ষা করে আবার চেষ্টা করুন এবং এই ডিভাইসটি অরক্ষিত রাখবেন না।',
        ),
      );
    }
  };

  const sampleMoney = formatPoisha(123456789n, {
    locale,
    numeral: numeralScript,
    grouping,
  });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={L('Personal Profile & Preferences', 'ব্যক্তিগত প্রোফাইল ও পছন্দ')}
        title={
          securityOnly
            ? L('Security', 'নিরাপত্তা')
            : profileOnly
              ? L('Account', 'অ্যাকাউন্ট')
              : L('Account & security', 'অ্যাকাউন্ট ও নিরাপত্তা')
        }
        description={L(
          'Manage your identity details, workspace theme, number format preferences, password, and active device sessions.',
          'আপনার প্রোফাইল পরিচয়, ওয়ার্কস্পেস থিম, সংখ্যা প্রদর্শন পছন্দ, পাসওয়ার্ড এবং সক্রিয় ডিভাইস সেশন পরিচালনা করুন।',
        )}
        actions={
          <button type="button" onClick={() => void signOut()} className="ql-btn ql-btn-secondary min-h-10 text-[13px]">
            <LogOut size={14} aria-hidden="true" /> {L('Sign out', 'সাইন আউট')}
          </button>
        }
      />

      {error ? (
        <div role="alert" className="ql-alert ql-alert-danger">
          <span>{error}</span>
        </div>
      ) : null}
      {notice ? (
        <div role="status" className="ql-alert ql-alert-success">
          <span>{notice}</span>
        </div>
      ) : null}

      {!securityOnly ? (
        <section className="ql-card p-5 sm:p-6">
          <div>
            <h2 className="text-[22px] font-semibold tracking-[-0.03em] text-ql-ink">{auth.user?.name}</h2>
            <p className="mt-1 text-[14px] text-ql-ink-muted">{auth.user?.email}</p>
          </div>
          <dl className="mt-5 grid gap-3 text-[13px] sm:grid-cols-3">
            <div className="rounded-ql border border-ql-border bg-ql-surface-muted p-3">
              <dt className="text-ql-ink-muted">{L('Organisation role', 'প্রতিষ্ঠানের ভূমিকা')}</dt>
              <dd className="mt-1 font-semibold text-ql-ink">
                {auth.activeMembership
                  ? L(
                      ROLE_LABELS[auth.activeMembership.role].label_en,
                      ROLE_LABELS[auth.activeMembership.role].label_bn,
                    )
                  : '—'}
              </dd>
            </div>
            <div className="rounded-ql border border-ql-border bg-ql-surface-muted p-3">
              <dt className="text-ql-ink-muted">{L('Company role', 'কোম্পানির ভূমিকা')}</dt>
              <dd className="mt-1 font-semibold text-ql-ink">
                {auth.activeCompany
                  ? L(ROLE_LABELS[auth.activeCompany.role].label_en, ROLE_LABELS[auth.activeCompany.role].label_bn)
                  : '—'}
              </dd>
            </div>
            <div className="rounded-ql border border-ql-border bg-ql-surface-muted p-3">
              <dt className="text-ql-ink-muted">{L('Email status', 'ইমেইলের অবস্থা')}</dt>
              <dd className="mt-1 flex flex-wrap items-center gap-2 font-semibold text-ql-ink">
                {auth.user?.emailVerified ? (
                  <>
                    <BadgeCheck size={15} className="text-ql-success" aria-hidden="true" />
                    {L('Verified', 'যাচাইকৃত')}
                  </>
                ) : (
                  <>
                    <span className="text-ql-warning">{L('Not verified', 'যাচাই হয়নি')}</span>
                    <button
                      type="button"
                      onClick={() => void resendVerification()}
                      className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12px]"
                    >
                      {L('Resend', 'আবার পাঠান')}
                    </button>
                  </>
                )}
              </dd>
            </div>
          </dl>
        </section>
      ) : null}

      <DisplayPreferences
        L={L}
        grouping={grouping}
        locale={locale}
        numeralScript={numeralScript}
        sampleMoney={sampleMoney}
        securityOnly={securityOnly}
        setGrouping={setGrouping}
        setLocale={setLocale}
        setNumeralScript={setNumeralScript}
        setTheme={setTheme}
        theme={theme}
      />

      {!profileOnly ? (
        <section className="ql-card p-5 sm:p-6">
          <h2 className="flex items-center gap-2 text-[17px] font-semibold text-ql-ink">
            <KeyRound size={17} aria-hidden="true" /> {L('Change password', 'পাসওয়ার্ড পরিবর্তন')}
          </h2>
          <p className="mt-1 text-[13px] text-ql-ink-muted">
            {L(
              'Changing your password signs out every other session. The current session stays active.',
              'পাসওয়ার্ড পরিবর্তনে অন্য সব সেশন সাইন আউট হয়। বর্তমান সেশন সক্রিয় থাকে।',
            )}
          </p>
          <form onSubmit={changePassword} className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="block">
              <label htmlFor={currentPwId} className="ql-label">
                {L('Current password', 'বর্তমান পাসওয়ার্ড')}
              </label>
              <input
                id={currentPwId}
                className="ql-input min-h-11 w-full text-[14px]"
                type="password"
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                disabled={savingPassword}
              />
            </div>
            <div className="block">
              <label htmlFor={newPwId} className="ql-label">
                {L('New password', 'নতুন পাসওয়ার্ড')}
              </label>
              <input
                id={newPwId}
                className="ql-input min-h-11 w-full text-[14px]"
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                disabled={savingPassword}
              />
            </div>
            <div className="block">
              <label htmlFor={confirmPwId} className="ql-label">
                {L('Confirm new password', 'নতুন পাসওয়ার্ড নিশ্চিত করুন')}
              </label>
              <input
                id={confirmPwId}
                className="ql-input min-h-11 w-full text-[14px]"
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                disabled={savingPassword}
              />
            </div>
            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={savingPassword}
                className="ql-btn ql-btn-primary min-h-11 justify-center text-[14px]"
              >
                {savingPassword ? (
                  <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                ) : (
                  <KeyRound size={16} aria-hidden="true" />
                )}
                {L('Update password', 'পাসওয়ার্ড আপডেট করুন')}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {!profileOnly ? (
        <section className="ql-card overflow-hidden">
          <div className="ql-card-header flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-[17px] font-semibold text-ql-ink">
                <MonitorSmartphone size={17} aria-hidden="true" /> {L('Active sessions', 'সক্রিয় সেশন')}
              </h2>
              <p className="mt-0.5 text-[13px] text-ql-ink-muted">
                {L(
                  'Active sessions sync across your devices. Signing one out takes effect right away.',
                  'সক্রিয় সেশন আপনার ডিভাইসজুড়ে সিঙ্ক থাকে। একটি সাইন আউট করলে সাথে সাথে কার্যকর হয়।',
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadSessions()}
              disabled={loadingSessions}
              className="ql-btn ql-btn-secondary min-h-10 text-[13px]"
            >
              {loadingSessions ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw size={14} aria-hidden="true" />
              )}{' '}
              {L('Refresh', 'রিফ্রেশ')}
            </button>
          </div>
          {auth.demoMode ? (
            <p className="px-4 py-6 text-[14px] text-ql-ink-muted">
              {L(
                'Session management is available when signed in to a live workspace.',
                'লাইভ ওয়ার্কস্পেসে সাইন ইন করা থাকলে সেশন পরিচালনা ব্যবহার করা যায়।',
              )}
            </p>
          ) : loadingSessions && sessions.length === 0 ? (
            <div className="space-y-3 p-4" role="status" aria-label={L('Loading sessions', 'সেশন লোড হচ্ছে')}>
              <div className="ql-skeleton h-12 w-full" />
              <div className="ql-skeleton h-12 w-full" />
            </div>
          ) : sessions.length === 0 ? (
            <p className="px-4 py-6 text-[14px] text-ql-ink-muted">
              {L('No sessions found.', 'কোনো সেশন পাওয়া যায়নি।')}
            </p>
          ) : (
            <div className="divide-y divide-ql-border">
              {sessions.map((session) => (
                <div
                  key={session.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[13px]"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-ql-ink">
                      {session.current
                        ? L('This device', 'এই ডিভাইস')
                        : (session.userAgent ?? L('Unknown device', 'অজানা ডিভাইস'))}
                      {session.current ? (
                        <span className="ql-badge ql-badge-success ml-2">{L('Current', 'বর্তমান')}</span>
                      ) : null}
                    </p>
                    <p className="ql-num mt-0.5 text-[12px] text-ql-ink-muted">
                      <span className="ql-num">{session.ip ?? L('No IP recorded', 'আইপি নেই')}</span> ·{' '}
                      {L('Last seen', 'শেষ দেখা')} {formatInstant(session.lastSeenAt, locale)} ·{' '}
                      {L('Expires', 'মেয়াদ')} {formatInstant(session.idleExpiresAt, locale)}
                    </p>
                  </div>
                  {session.revokedAt ? (
                    <span className="text-[12px] font-semibold text-ql-ink-subtle">{L('Revoked', 'বাতিল')}</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPendingRevoke(session)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-ql-control border border-ql-danger/40 px-3 text-[12px] font-semibold text-ql-danger transition hover:bg-ql-danger-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                    >
                      <LogOut size={13} aria-hidden="true" />{' '}
                      {session.current ? L('Sign out', 'সাইন আউট') : L('Revoke', 'বাতিল')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      <ConfirmDialog
        open={pendingRevoke !== null}
        locale={locale}
        tone="danger"
        loading={revokingSession}
        title={
          pendingRevoke?.current
            ? L('Sign out this session?', 'এই সেশন সাইন আউট করবেন?')
            : L('Revoke device session?', 'ডিভাইস সেশন বাতিল করবেন?')
        }
        description={
          pendingRevoke?.current
            ? L(
                'You will be signed out right away and returned to the login screen.',
                'আপনি সাথে সাথে সাইন আউট হয়ে লগইন স্ক্রিনে ফিরে যাবেন।',
              )
            : L(
                'That device will be signed out immediately and will need to sign in again.',
                'ওই ডিভাইসটি সাথে সাথে সাইন আউট হয়ে যাবে এবং আবার সাইন ইন করতে হবে।',
              )
        }
        confirmLabel={pendingRevoke?.current ? L('Sign out', 'সাইন আউট') : L('Revoke session', 'সেশন বাতিল')}
        onConfirm={() => void confirmRevoke()}
        onCancel={() => setPendingRevoke(null)}
      />
    </div>
  );
}
