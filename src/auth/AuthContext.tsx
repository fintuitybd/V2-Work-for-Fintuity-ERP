import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { resetQueryCaches } from '../query/cacheReset';
import { ApiError, authApi, type MfaChallenge } from './api';
import type { AuthCompany, AuthMembership, AuthUser, MeResponse, PilotScopeProfile, ServerPermission } from './types';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'expired' | 'error';

interface AuthContextValue {
  status: AuthStatus;
  error: string | null;
  me: MeResponse | null;
  user: AuthUser | null;
  memberships: AuthMembership[];
  companies: AuthCompany[];
  activeCompany: AuthCompany | null;
  activeMembership: AuthMembership | null;
  hasCompany: boolean;
  pilotScopeProfile: PilotScopeProfile;
  excludedSections: readonly string[];
  login: (email: string, password: string) => Promise<MeResponse | MfaChallenge>;
  sandboxLogin: () => Promise<MeResponse>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  selectCompany: (companyId: string, requireExplicitScope?: boolean) => Promise<void>;
  hasCompanyPermission: (permission: ServerPermission) => boolean;
  hasOrganisationPermission: (permission: ServerPermission) => boolean;
  markExpired: () => void;
  markSignedOut: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  children,
  initialMe,
  initialStatus,
}: {
  children: ReactNode;
  /** Server-render test fixture. Application entry points fetch the session. */
  initialMe?: MeResponse | null;
  initialStatus?: AuthStatus;
}) {
  const initialResolvedMe = initialMe ?? null;
  const [status, setStatus] = useState<AuthStatus>(
    initialStatus ?? (initialMe ? 'authenticated' : initialMe === null ? 'unauthenticated' : 'loading'),
  );
  const [me, setMe] = useState<MeResponse | null>(initialResolvedMe);
  const currentUserIdRef = useRef<string | null>(initialResolvedMe?.user.id ?? null);
  const [error, setError] = useState<string | null>(
    initialStatus === 'error' ? 'Unable to reach the identity service.' : null,
  );

  const applyMe = useCallback((next: MeResponse | null): void => {
    currentUserIdRef.current = next?.user.id ?? null;
    setMe(next);
  }, []);

  useEffect(() => {
    if (initialMe !== undefined || initialStatus !== undefined) return;
    let cancelled = false;
    const load = async (): Promise<void> => {
      try {
        const response = await authApi.me();
        if (cancelled) return;
        applyMe(response);
        setStatus('authenticated');
      } catch (caught) {
        if (cancelled) return;
        if (caught instanceof ApiError && caught.status === 401) {
          resetQueryCaches();
          applyMe(null);
          setStatus('unauthenticated');
        } else {
          setError(caught instanceof Error ? caught.message : 'Unable to reach the identity service.');
          setStatus('error');
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [applyMe, initialMe, initialStatus]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onExpired = (): void => {
      resetQueryCaches();
      setStatus((current) => (current === 'authenticated' ? 'expired' : current));
    };
    window.addEventListener('fintuity:session-expired', onExpired);
    return () => window.removeEventListener('fintuity:session-expired', onExpired);
  }, []);

  const login = useCallback(
    async (email: string, password: string): Promise<MeResponse | MfaChallenge> => {
      const response = await authApi.login(email, password);
      if ('challenge' in response) return response;
      resetQueryCaches();
      applyMe(response);
      setStatus('authenticated');
      setError(null);
      return response;
    },
    [applyMe],
  );

  const sandboxLogin = useCallback(async (): Promise<MeResponse> => {
    const response = await authApi.sandboxLogin();
    resetQueryCaches();
    applyMe(response);
    setStatus('authenticated');
    setError(null);
    return response;
  }, [applyMe]);

  const logout = useCallback(async (): Promise<void> => {
    try {
      await authApi.logout();
    } catch (caught) {
      // If the CSRF cookie was lost, rotate it once and retry. Any other failure means the
      // server session may still be active; do not pretend the user is signed out.
      if (caught instanceof ApiError && caught.code === 'CSRF_FAILED') {
        try {
          await authApi.rotateCsrf();
          await authApi.logout();
        } catch (retry) {
          if (!(retry instanceof ApiError) || (retry.status !== 401 && retry.code !== 'SESSION_EXPIRED')) {
            throw retry;
          }
        }
      } else if (caught instanceof ApiError && (caught.status === 401 || caught.code === 'SESSION_EXPIRED')) {
        // Already revoked or expired server-side.
      } else {
        throw caught;
      }
    }
    resetQueryCaches();
    applyMe(null);
    setStatus('unauthenticated');
  }, [applyMe]);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const response = await authApi.me();
      if (currentUserIdRef.current && currentUserIdRef.current !== response.user.id) {
        resetQueryCaches();
      }
      applyMe(response);
      setStatus('authenticated');
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        resetQueryCaches();
        applyMe(null);
        setStatus('unauthenticated');
      } else {
        throw caught;
      }
    }
  }, [applyMe]);

  const selectCompany = useCallback(
    async (companyId: string, requireExplicitScope?: boolean): Promise<void> => {
      await authApi.setActiveCompany(companyId, requireExplicitScope);
      if (requireExplicitScope) {
        applyMe(await authApi.me());
        return;
      }
      setMe((current) => (current ? { ...current, activeCompanyId: companyId } : current));
    },
    [applyMe],
  );

  const memberships = useMemo(() => me?.memberships ?? [], [me?.memberships]);
  const companies = useMemo(() => me?.companies ?? [], [me?.companies]);
  const activeCompany = useMemo(
    () => companies.find((company) => company.id === me?.activeCompanyId) ?? companies[0] ?? null,
    [companies, me?.activeCompanyId],
  );
  const activeMembership = useMemo(
    () =>
      memberships.find((membership) => membership.organisationId === activeCompany?.organisationId) ??
      memberships[0] ??
      null,
    [memberships, activeCompany?.organisationId],
  );

  const hasCompanyPermission = useCallback(
    (permission: ServerPermission): boolean => Boolean(activeCompany?.permissions.includes(permission)),
    [activeCompany],
  );

  const hasOrganisationPermission = useCallback(
    (permission: ServerPermission): boolean => Boolean(activeMembership?.permissions.includes(permission)),
    [activeMembership],
  );

  const markExpired = useCallback(() => {
    resetQueryCaches();
    setStatus('expired');
  }, []);
  const markSignedOut = useCallback(() => {
    resetQueryCaches();
    applyMe(null);
    setStatus('unauthenticated');
  }, [applyMe]);

  const pilotScopeProfile: PilotScopeProfile = me?.pilotScopeProfile ?? 'full';
  const excludedSections = useMemo<readonly string[]>(() => {
    const sections = me?.excludedSections ?? [];
    return me?.user.email.toLowerCase().endsWith('@sandbox.invalid') ? [...sections, 'AUDIT'] : sections;
  }, [me?.excludedSections, me?.user.email]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      error,
      me,
      user: me?.user ?? null,
      memberships,
      companies,
      activeCompany,
      activeMembership,
      hasCompany: Boolean(activeCompany),
      pilotScopeProfile,
      excludedSections,
      login,
      sandboxLogin,
      logout,
      refresh,
      selectCompany,
      hasCompanyPermission,
      hasOrganisationPermission,
      markExpired,
      markSignedOut,
    }),
    [
      status,
      error,
      me,
      memberships,
      companies,
      activeCompany,
      activeMembership,
      pilotScopeProfile,
      excludedSections,
      login,
      sandboxLogin,
      logout,
      refresh,
      selectCompany,
      hasCompanyPermission,
      hasOrganisationPermission,
      markExpired,
      markSignedOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider.');
  return value;
}
