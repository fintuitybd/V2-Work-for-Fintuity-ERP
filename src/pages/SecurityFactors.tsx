import { useEffect, useState } from 'react';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { apiRequest, ApiError } from '../auth/api';
import { RecoveryCodes, type Translate } from './auth/RecoveryCodes';

type Status = { totp: boolean; passkeys: number; required: boolean };
type Enrollment = { challenge: string; secret: string };
type Recovery = { recoveryCodes: string[] };
export function SecurityFactors({ L }: { L: Translate }) {
  const auth = useAuth();
  const org = auth.activeMembership;
  const policy = org ? '/organisations/' + org.organisationId + '/mfa' : null;
  const manage = auth.hasOrganisationPermission('MANAGE_USERS_AND_ORG');
  const [status, setStatus] = useState<Status>();
  const [required, setRequired] = useState(false);
  const [setup, setSetup] = useState<Enrollment>();
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const opts = { signal: controller.signal };
    void Promise.all([
      apiRequest<Status>('/auth/mfa', opts),
      policy ? apiRequest<{ required: boolean }>(policy, opts) : null,
    ])
      .then(([personal, settings]) => {
        if (controller.signal.aborted) return;
        setStatus(personal);
        setRequired(Boolean(settings?.required));
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError(L('Could not load sign-in settings.', 'সাইন ইন সেটিংস লোড করা যায়নি।'));
      });
    return () => controller.abort();
  }, [L, policy, retry]);
  async function perform(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.message
          : L(
              'Verification was cancelled or failed. Try again.',
              'যাচাই বাতিল হয়েছে বা ব্যর্থ হয়েছে। আবার চেষ্টা করুন।',
            ),
      );
    } finally {
      setBusy(false);
    }
  }
  async function passkey() {
    const { startRegistration } = await import('@simplewebauthn/browser');
    const { challenge, options } = await apiRequest<{
      challenge: string;
      options: PublicKeyCredentialCreationOptionsJSON;
    }>('/auth/webauthn/register/options', { method: 'POST' });
    const credential = await startRegistration({ optionsJSON: options });
    const result = await apiRequest<Recovery>('/auth/webauthn/register/verify', {
      method: 'POST',
      body: { challenge, credential },
    });
    setCodes(result.recoveryCodes);
    setRetry((v) => v + 1);
  }
  async function confirm() {
    const result = await apiRequest<Recovery>('/auth/mfa/confirm', {
      method: 'POST',
      body: { challenge: setup?.challenge, code },
    });
    setCode('');
    setSetup(undefined);
    setCodes(result.recoveryCodes);
    setRetry((v) => v + 1);
  }
  async function toggle() {
    if (!policy) return;
    const result = await apiRequest<{ required: boolean }>(policy, { method: 'PUT', body: { required: !required } });
    setRequired(result.required);
    if (result.required && !status?.totp && !status?.passkeys) await auth.logout();
  }
  return (
    <section className="ql-card space-y-4 p-5 sm:p-6">
      <h2 className="flex items-center gap-2 text-[17px] font-semibold text-ql-ink">
        <ShieldCheck size={17} aria-hidden="true" />
        {L('Two-step verification', 'দুই ধাপে যাচাই')}
      </h2>
      {error ? (
        <div role="alert" className="text-[13px] text-ql-danger-ink">
          {error}{' '}
          {!status ? (
            <button
              type="button"
              className="ql-link"
              onClick={() => {
                setError('');
                setRetry((v) => v + 1);
              }}
            >
              {L('Retry', 'আবার চেষ্টা করুন')}
            </button>
          ) : null}
        </div>
      ) : null}
      {codes ? (
        <RecoveryCodes codes={codes} L={L} onDone={() => setCodes(undefined)} />
      ) : setup ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void perform(confirm);
          }}
        >
          <p className="text-[14px] text-ql-ink-muted">
            {L(
              'Enter this setup key in your authenticator app, then type its six-digit code.',
              'অথেনটিকেটর অ্যাপে এই কী যোগ করে ছয় সংখ্যার কোড লিখুন।',
            )}
          </p>
          <code className="block break-all text-ql-ink">{setup.secret}</code>
          <label className="ql-label">
            {L('Verification code', 'যাচাই কোড')}
            <input
              className="ql-input mt-1 block"
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              required
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="ql-btn ql-btn-primary" disabled={busy}>
              {L('Verify', 'যাচাই করুন')}
            </button>
            <button
              type="button"
              className="ql-btn ql-btn-secondary"
              disabled={busy}
              onClick={() => {
                setSetup(undefined);
                setCode('');
                setError('');
              }}
            >
              {L('Cancel', 'বাতিল')}
            </button>
          </div>
        </form>
      ) : status ? (
        <>
          <p className="text-[14px] text-ql-ink-muted">
            {status.totp
              ? L('Authenticator connected', 'অথেনটিকেটর যুক্ত')
              : L('No authenticator app', 'অথেনটিকেটর যুক্ত নেই')}{' '}
            · {L('Passkeys', 'পাসকি')} {status.passkeys}
          </p>
          <div className="flex flex-wrap gap-2">
            {!status.totp ? (
              <button
                type="button"
                className="ql-btn ql-btn-primary"
                disabled={busy}
                onClick={() =>
                  void perform(async () =>
                    setSetup(await apiRequest<Enrollment>('/auth/mfa/enroll', { method: 'POST' })),
                  )
                }
              >
                {L('Set up authenticator', 'অথেনটিকেটর সেট করুন')}
              </button>
            ) : null}
            <button
              type="button"
              className="ql-btn ql-btn-secondary"
              disabled={busy}
              onClick={() => void perform(passkey)}
            >
              {L('Add passkey', 'পাসকি যোগ করুন')}
            </button>
          </div>
          {org ? (
            <div className="space-y-1 border-t border-ql-border pt-4">
              <label className="flex items-center gap-2 text-[14px] font-semibold text-ql-ink">
                <input
                  type="checkbox"
                  checked={required}
                  disabled={busy || !manage}
                  onChange={() => void perform(toggle)}
                />
                {L('Require two-step verification for', 'দুই ধাপে যাচাই বাধ্যতামূলক করুন')} {org.organisationName}
              </label>
              {manage && !required ? (
                <p className="text-[13px] text-ql-ink-muted">
                  {L(
                    'Everyone without a second factor will need to sign in again and enroll, including you.',
                    'আপনিসহ যাদের দ্বিতীয় ধাপ নেই তাদের আবার সাইন ইন করে সেটি চালু করতে হবে।',
                  )}
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      ) : !error ? (
        <p role="status">{L('Loading…', 'লোড হচ্ছে…')}</p>
      ) : null}
    </section>
  );
}
