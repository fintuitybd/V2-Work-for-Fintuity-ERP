import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { resetQueryCaches } from '../query/cacheReset';
import { ApiError, authApi, ALL_SERVER_PERMISSIONS } from './api';
import type { AuthCompany, AuthMembership, AuthUser, MeResponse, PilotScopeProfile, ServerPermission } from './types';

export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'expired' | 'error';

const DEMO_USER: AuthUser = {
  id: 'DEMO-OWNER',
  email: 'demo.owner@example.invalid',
  name: 'Demo Owner',
  status: 'ACTIVE',
  emailVerified: true,
  emailVerifiedAt: '2026-01-01T00:00:00.000Z',
  lastLoginAt: '2026-11-02T00:00:00.000Z',
};

const DEMO_ORGANISATION_ID = 'DEMO-ORG';
const DEMO_COMPANY_ID = 'DEMO-COMPANY';

const DEMO_MEMBERSHIP: AuthMembership = {
  membershipId: 'DEMO-MEMBERSHIP',
  organisationId: DEMO_ORGANISATION_ID,
  organisationName: 'Apex Group (synthetic demo)',
  role: 'OWNER',
  permissions: [...ALL_SERVER_PERMISSIONS],
};

const DEMO_COMPANY: AuthCompany = {
  id: DEMO_COMPANY_ID,
  organisationId: DEMO_ORGANISATION_ID,
  organisationName: 'Apex Group (synthetic demo)',
  legalName: 'Apex Group (synthetic demo)',
  tradeName: 'Apex Demo',
  entityType: 'PRIVATE_LIMITED',
  tin: 'DEMO-TIN',
  bin: 'DEMO-BIN',
  status: 'ACTIVE',
  role: 'OWNER',
  permissions: [...ALL_SERVER_PERMISSIONS],
  explicitScope: false,
};

export function createDemoMe(): MeResponse {
  return {
    user: DEMO_USER,
    memberships: [DEMO_MEMBERSHIP],
    companies: [DEMO_COMPANY],
    activeCompanyId: DEMO_COMPANY_ID,
    session: {
      id: 'DEMO-SESSION',
      idleExpiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      absoluteExpiresAt: new Date(Date.now() + 12 * 3_600_000).toISOString(),
    },
  };
}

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
  demoMode: boolean;
  pilotScopeProfile: PilotScopeProfile;
  excludedSections: readonly string[];
  login: (email: string, password: string) => Promise<MeResponse>;
  sandboxLogin: () => Promise<MeResponse>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  selectCompany: (companyId: string) => Promise<void>;
  hasCompanyPermission: (permission: ServerPermission) => boolean;
  hasOrganisationPermission: (permission: ServerPermission) => boolean;
  markExpired: () => void;
  markSignedOut: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  children,
  demoModeOverride,
  initialMe,
  initialStatus,
}: {
  children: ReactNode;
  /** Test harness override. Production uses the VITE_DEMO_MODE build flag. */
  demoModeOverride?: boolean;
  initialMe?: MeResponse | null;
  initialStatus?: AuthStatus;
}) {
  const demoMode = demoModeOverride ?? DEMO_MODE;
  const initialResolvedMe = demoMode ? (initialMe === undefined ? createDemoMe() : initialMe) : null;
  const [status, setStatus] = useState<AuthStatus>(
    initialStatus ?? (demoMode ? (initialMe === null ? 'unauthenticated' : 'authenticated') : 'loading'),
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
    if (demoMode || initialStatus !== undefined) return;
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
  }, [applyMe, demoMode, initialStatus]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onExpired = (): void => {
      resetQueryCaches();
      setStatus((current) => (current === 'authenticated' ? 'expired' : current));
    };
    window.addEventListener('fintuity:session-expired', onExpired);
    return () => window.removeEventListener('fintuity:session-expired', onExpired);
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<MeResponse> => {
    const response = demoMode ? createDemoMe() : await authApi.login(email, password);
    resetQueryCaches();
    applyMe(response);
    setStatus('authenticated');
    setError(null);
    return response;
  }, [applyMe, demoMode]);

  const sandboxLogin = useCallback(async (): Promise<MeResponse> => {
    const response = demoMode ? createDemoMe() : await authApi.sandboxLogin();
    resetQueryCaches();
    applyMe(response);
    setStatus('authenticated');
    setError(null);
    return response;
  }, [applyMe, demoMode]);

  const logout = useCallback(async (): Promise<void> => {
    if (!demoMode) {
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
    }
    resetQueryCaches();
    applyMe(null);
    setStatus('unauthenticated');
  }, [applyMe, demoMode]);

  const refresh = useCallback(async (): Promise<void> => {
    if (demoMode) {
      applyMe(createDemoMe());
      setStatus('authenticated');
      return;
    }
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
  }, [applyMe, demoMode]);

  const selectCompany = useCallback(
    async (companyId: string): Promise<void> => {
      if (demoMode) {
        setMe((current) => (current ? { ...current, activeCompanyId: companyId } : current));
        return;
      }
      await authApi.setActiveCompany(companyId);
      setMe((current) => (current ? { ...current, activeCompanyId: companyId } : current));
    },
    [demoMode],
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
  const excludedSections = useMemo<readonly string[]>(() => me?.excludedSections ?? [], [me?.excludedSections]);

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
      demoMode,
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
      demoMode,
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

