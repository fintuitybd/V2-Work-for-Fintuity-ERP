import { useId, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, Loader2, ShieldCheck } from 'lucide-react';
import { ApiError } from '../../auth/api';
import { useAuth } from '../../auth/AuthContext';
import { AuthError, AuthLayout, Field, useAuthUi } from './AuthLayout';

function safeReturnTo(value: string | null): string {
  if (!value) return '/app';
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/app';
  return value;
}

type LoginErrorState =
  | { kind: 'expired' }
  | { kind: 'loginFailed' }
  | { kind: 'sandboxFailed' }
  | { kind: 'server'; message: string }
  | null;

export default function LoginPage({ sandboxOnly = false }: { sandboxOnly?: boolean } = {}) {
  const sandboxAvailable = import.meta.env.VITE_ALLOW_SANDBOX_LOGIN === 'true';
  const ui = useAuthUi();
  const auth = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const returnTo = safeReturnTo(params.get('returnTo'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const passwordId = useId();
  const [errorState, setErrorState] = useState<LoginErrorState>(() =>
    params.get('expired') === '1' ? { kind: 'expired' } : null,
  );
  const [pending, setPending] = useState(false);
  const [sandboxPending, setSandboxPending] = useState(false);

  const errorMessage =
    errorState === null
      ? null
      : errorState.kind === 'expired'
        ? ui.L(
            'Your session expired. Sign in again to continue.',
            'আপনার সেশন শেষ হয়েছে। চালিয়ে যেতে আবার সাইন ইন করুন।',
          )
        : errorState.kind === 'loginFailed'
          ? ui.L('Sign-in could not be completed. Try again.', 'সাইন ইন সম্পন্ন হয়নি। আবার চেষ্টা করুন।')
          : errorState.kind === 'sandboxFailed'
            ? ui.L(
                'Practice workspace login could not be completed. Try again.',
                'অনুশীলনের কর্মক্ষেত্রে লগইন সম্পন্ন হয়নি। আবার চেষ্টা করুন।',
              )
            : errorState.message;

  if (auth.status === 'authenticated' && !sandboxOnly) {
    return <Navigate to={returnTo} replace />;
  }

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setErrorState(null);
    setPending(true);
    try {
      await auth.login(email.trim(), password);
      navigate(returnTo, { replace: true });
    } catch (caught) {
      setErrorState(caught instanceof ApiError ? { kind: 'server', message: caught.message } : { kind: 'loginFailed' });
    } finally {
      setPending(false);
    }
  };

  const enterSandbox = async (): Promise<void> => {
    setErrorState(null);
    setSandboxPending(true);
    try {
      await auth.sandboxLogin();
      navigate('/app', { replace: true });
    } catch (caught) {
      setErrorState(
        caught instanceof ApiError ? { kind: 'server', message: caught.message } : { kind: 'sandboxFailed' },
      );
    } finally {
      setSandboxPending(false);
    }
  };

  if (sandboxOnly) {
    return (
      <AuthLayout
        ui={ui}
        title={ui.L('Practice sandbox', 'অনুশীলন স্যান্ডবক্স')}
        subtitle={ui.L(
          'Use synthetic data in an isolated company workspace.',
          'একটি পৃথক কোম্পানির কার্যস্থানে কৃত্রিম ডেটা ব্যবহার করুন।',
        )}
        footer={<Link to="/login">{ui.L('Sign in', 'সাইন ইন')}</Link>}
      >
        {errorMessage ? <AuthError message={errorMessage} /> : null}
        {sandboxAvailable ? (
          <button
            type="button"
            onClick={() => void enterSandbox()}
            disabled={sandboxPending}
            className="ql-btn ql-btn-primary min-h-11 w-full justify-center"
          >
            {sandboxPending ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
            {ui.L('Open practice workspace', 'অনুশীলনের কর্মক্ষেত্র খুলুন')}
          </button>
        ) : (
          <p className="text-sm text-ql-ink-muted">
            {ui.L(
              'The practice sandbox is unavailable in this environment.',
              'এই পরিবেশে অনুশীলন স্যান্ডবক্স পাওয়া যাচ্ছে না।',
            )}
          </p>
        )}
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      ui={ui}
      title={ui.L('Welcome back to Fintuity', 'ফিনটুইটিতে স্বাগতম')}
      subtitle={ui.L(
        'Sign in with your work email to open your company workspace.',
        'আপনার কোম্পানির কার্যস্থানে প্রবেশ করতে কাজের ইমেইল দিয়ে সাইন ইন করুন।',
      )}
      footer={
        <span>
          {ui.L(
            'Need an account? Ask your company owner or finance admin for an invite.',
            'অ্যাকাউন্ট প্রয়োজন? আমন্ত্রণের জন্য কোম্পানির মালিক বা অ্যাডমিনকে বলুন।',
          )}
        </span>
      }
    >
      {errorMessage ? <AuthError message={errorMessage} /> : null}

      <form onSubmit={submit} className="space-y-4">
        <Field label={ui.L('Email address', 'ইমেইল ঠিকানা')}>
          <input
            className="ql-input min-h-11 w-full text-[14px]"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@company.com"
            disabled={pending || sandboxPending}
          />
        </Field>
        <Field label={ui.L('Password', 'পাসওয়ার্ড')} htmlFor={passwordId}>
          <div className="relative">
            <input
              id={passwordId}
              className="ql-input min-h-11 w-full pr-11 text-[14px]"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="••••••••••••"
              disabled={pending || sandboxPending}
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              disabled={pending || sandboxPending}
              aria-label={
                showPassword ? ui.L('Hide password', 'পাসওয়ার্ড লুকান') : ui.L('Show password', 'পাসওয়ার্ড দেখুন')
              }
              aria-pressed={showPassword}
              className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-ql-control text-ql-ink-subtle transition-colors hover:bg-ql-surface-muted hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus disabled:pointer-events-none disabled:opacity-40"
            >
              {showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
            </button>
          </div>
        </Field>

        <div className="flex items-center justify-between gap-3">
          <Link to="/forgot-password" className="ql-link text-[13px] font-semibold">
            {ui.L('Forgot password?', 'পাসওয়ার্ড ভুলে গেছেন?')}
          </Link>
          <span className="flex items-center gap-1 text-[12px] text-ql-ink-subtle">
            <ShieldCheck size={13} aria-hidden="true" /> {ui.L('Protected session', 'সুরক্ষিত সেশন')}
          </span>
        </div>

        <button
          type="submit"
          disabled={pending || sandboxPending}
          className="ql-btn ql-btn-primary min-h-11 w-full justify-center text-[14px]"
        >
          {pending ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
          {ui.L('Sign in', 'সাইন ইন')}
          {!pending ? <ArrowRight size={16} aria-hidden="true" /> : null}
        </button>
      </form>

      {sandboxAvailable ? (
        <Link to="/sandbox" className="ql-btn ql-btn-secondary mt-3 min-h-11 w-full justify-center">
          {ui.L('Open practice sandbox', 'অনুশীলন স্যান্ডবক্স খুলুন')}
        </Link>
      ) : null}
    </AuthLayout>
  );
}
