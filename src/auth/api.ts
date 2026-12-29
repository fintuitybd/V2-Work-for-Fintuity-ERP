import type {
  InvitationDetails,
  MeResponse,
  SessionSummary,
  ServerPermission,
  ServerRole,
  TeamInvitation,
  TeamMember,
} from './types';

export const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/+$/, '');

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly traceId?: string;
  readonly fieldErrors?: Record<string, string[]>;
  readonly details?: unknown;

  constructor(
    status: number,
    code: string,
    message: string,
    options: { traceId?: string; fieldErrors?: Record<string, string[]>; details?: unknown } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.traceId = options.traceId;
    this.fieldErrors = options.fieldErrors;
    this.details = options.details;
  }
}

function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  for (const part of document.cookie.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return part.slice(separator + 1).trim();
    }
  }
  return undefined;
}

function dispatchAuthFailure(code: string): void {
  if (typeof window === 'undefined') return;
  if (code !== 'SESSION_EXPIRED' && code !== 'UNAUTHENTICATED') return;
  window.dispatchEvent(new CustomEvent('fintuity:session-expired', { detail: { code } }));
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Extra request headers, e.g. Idempotency-Key for posting commands. */
  headers?: Record<string, string>;
  /** Set false for the login endpoint, where 401 means bad credentials, not an expired session. */
  authFailureEvent?: boolean;
  /** Preserve binary responses and the standard auth/error handling. */
  responseType?: 'blob';
  signal?: AbortSignal;
}

const recentMutationKeys = new Map<string, { key: string; expiresAt: number }>();
const IDEMPOTENCY_TTL_MS = 60_000;

function computePayloadHash(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function getDeterministicIdempotencyKey(method: string, path: string, serializedBody: string): string {
  const now = Date.now();
  for (const [k, v] of recentMutationKeys.entries()) {
    if (v.expiresAt <= now) recentMutationKeys.delete(k);
  }
  const fingerprint = `${method}:${path}:${serializedBody}`;
  const existing = recentMutationKeys.get(fingerprint);
  if (existing && existing.expiresAt > now) {
    return existing.key;
  }
  const bucket = Math.floor(now / IDEMPOTENCY_TTL_MS).toString(36);
  const key = `idem-${computePayloadHash(fingerprint)}-${bucket}`;
  recentMutationKeys.set(fingerprint, { key, expiresAt: now + IDEMPOTENCY_TTL_MS });
  return key;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { accept: 'application/json', ...options.headers };
  const serializedBody = options.body === undefined ? '' : JSON.stringify(options.body);
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET') {
    const csrf = readCookie('lv_csrf');
    if (csrf) headers['x-csrf-token'] = csrf;
  }
  const autoIdemFingerprint =
    method === 'POST' && !path.startsWith('/auth/') && !headers['Idempotency-Key'] && !headers['idempotency-key']
      ? `${method}:${path}:${serializedBody}`
      : null;
  if (autoIdemFingerprint) {
    headers['Idempotency-Key'] = getDeterministicIdempotencyKey(method, path, serializedBody);
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method,
    credentials: 'include',
    headers,
    signal: options.signal,
    ...(options.body === undefined ? {} : { body: serializedBody }),
  });

  if (response.status === 204) return undefined as T;
  if (response.ok && options.responseType === 'blob') return (await response.blob()) as T;

  const contentType = response.headers.get('content-type') ?? '';
  const payload = contentType.includes('application/json') ? await response.json().catch(() => null) : null;

  if (!response.ok) {
    if (
      autoIdemFingerprint &&
      response.status >= 400 &&
      response.status < 500 &&
      response.status !== 408 &&
      response.status !== 409 &&
      response.status !== 429
    ) {
      recentMutationKeys.delete(autoIdemFingerprint);
    }
    const error = new ApiError(
      response.status,
      typeof payload?.code === 'string' ? payload.code : 'REQUEST_FAILED',
      typeof payload?.message === 'string' ? payload.message : 'The request could not be completed.',
      {
        ...(typeof payload?.traceId === 'string' ? { traceId: payload.traceId } : {}),
        ...(payload?.fieldErrors ? { fieldErrors: payload.fieldErrors as Record<string, string[]> } : {}),
        ...(payload?.details !== undefined ? { details: payload.details } : {}),
      },
    );
    if (options.authFailureEvent !== false) dispatchAuthFailure(error.code);
    throw error;
  }

  return payload as T;
}

export interface CreateInvitationPayload {
  email: string;
  role: ServerRole;
  companyIds: string[];
}

export interface MfaChallenge {
  mfaRequired: true;
  challenge: string;
  secret?: string;
  options?: import('@simplewebauthn/browser').PublicKeyCredentialRequestOptionsJSON;
}

export const authApi = {
  me: () => apiRequest<MeResponse>('/auth/me', { authFailureEvent: false }),
  login: (email: string, password: string) =>
    apiRequest<MeResponse | MfaChallenge>('/auth/login', {
      method: 'POST',
      body: { email, password },
      authFailureEvent: false,
    }),
  sandboxLogin: () =>
    apiRequest<MeResponse>('/auth/sandbox-login', {
      method: 'POST',
      authFailureEvent: false,
    }),
  logout: () => apiRequest<void>('/auth/logout', { method: 'POST' }),
  forgotPassword: (email: string) =>
    apiRequest<{ message: string }>('/auth/forgot-password', {
      method: 'POST',
      body: { email },
      authFailureEvent: false,
    }),
  resetPassword: (token: string, password: string) =>
    apiRequest<{ message: string }>('/auth/reset-password', {
      method: 'POST',
      body: { token, password },
      authFailureEvent: false,
    }),
  verifyEmail: (token: string) =>
    apiRequest<{ message: string }>('/auth/verify-email', {
      method: 'POST',
      body: { token },
      authFailureEvent: false,
    }),
  resendVerification: () => apiRequest<{ message: string }>('/auth/resend-verification', { method: 'POST' }),
  changePassword: (currentPassword: string, newPassword: string) =>
    apiRequest<{ message: string }>('/auth/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    }),
  invitationDetails: (token: string) =>
    apiRequest<InvitationDetails>(`/auth/invitations/${encodeURIComponent(token)}`, {
      authFailureEvent: false,
    }),
  acceptInvitation: (token: string, input: { name?: string; password?: string }) =>
    apiRequest<(MeResponse & { accepted: true }) | { accepted: true; signInRequired: true }>(
      '/auth/invitations/accept',
      {
        method: 'POST',
        body: { token, ...input },
        authFailureEvent: false,
      },
    ),
  sessions: () => apiRequest<{ sessions: SessionSummary[] }>('/auth/sessions'),
  revokeSession: (sessionId: string) =>
    apiRequest<{ revoked: boolean; current: boolean }>(`/auth/sessions/${sessionId}`, {
      method: 'DELETE',
    }),
  rotateCsrf: () => apiRequest<{ csrfToken: string }>('/auth/csrf', { method: 'POST', authFailureEvent: false }),
  setActiveCompany: (companyId: string, requireExplicitScope?: boolean) =>
    apiRequest<{ companyId: string; organisationId: string }>('/auth/active-company', {
      method: 'POST',
      body: { companyId, requireExplicitScope },
    }),
  members: (organisationId: string) =>
    apiRequest<{ members: TeamMember[] }>(`/organisations/${organisationId}/members`),
  updateMember: (organisationId: string, userId: string, input: { role?: ServerRole; status?: string }) =>
    apiRequest<{ updated: boolean }>(`/organisations/${organisationId}/members/${userId}`, {
      method: 'PATCH',
      body: input,
    }),
  grantCompanyAccess: (
    organisationId: string,
    userId: string,
    companyId: string,
    input: { roleOverride?: ServerRole | null } = {},
  ) =>
    apiRequest<{
      grant: { companyId: string; roleOverride: ServerRole | null; effectiveRole: ServerRole; status: string };
    }>(`/organisations/${organisationId}/members/${userId}/companies/${companyId}`, { method: 'PUT', body: input }),
  updateCompanyAccess: (
    organisationId: string,
    userId: string,
    companyId: string,
    input: { roleOverride?: ServerRole | null },
  ) =>
    apiRequest<{
      grant: { companyId: string; roleOverride: ServerRole | null; effectiveRole: ServerRole; status: string };
    }>(`/organisations/${organisationId}/members/${userId}/companies/${companyId}`, { method: 'PATCH', body: input }),
  revokeCompanyAccess: (organisationId: string, userId: string, companyId: string) =>
    apiRequest<{ revoked: true; companyId: string; remainingActiveGrants: number; sessionsRevoked: number }>(
      `/organisations/${organisationId}/members/${userId}/companies/${companyId}`,
      { method: 'DELETE' },
    ),
  invitations: (organisationId: string) =>
    apiRequest<{ invitations: TeamInvitation[] }>(`/organisations/${organisationId}/invitations`),
  createInvitation: (organisationId: string, input: CreateInvitationPayload) =>
    apiRequest<{
      invitation: { id: string; email: string; role: ServerRole; expiresAt: string };
      reused: boolean;
      emailDelivered: boolean;
      message: string;
    }>(`/organisations/${organisationId}/invitations`, { method: 'POST', body: input }),
  resendInvitation: (organisationId: string, invitationId: string) =>
    apiRequest<{ resend: boolean; expiresAt: string; emailDelivered: boolean; message: string }>(
      `/organisations/${organisationId}/invitations/${invitationId}/resend`,
      { method: 'POST' },
    ),
  revokeInvitation: (organisationId: string, invitationId: string) =>
    apiRequest<{ revoked: boolean }>(`/organisations/${organisationId}/invitations/${invitationId}`, {
      method: 'DELETE',
    }),
};

export const sandboxLogin = (): Promise<MeResponse> => authApi.sandboxLogin();

export const ALL_SERVER_PERMISSIONS: readonly ServerPermission[] = [
  'MANAGE_COMPANY_SETTINGS',
  'MANAGE_MASTERS_AND_COA',
  'CREATE_COMMERCIAL_DRAFT',
  'DISPATCH_OR_RECEIVE_STOCK',
  'POST_TO_GL',
  'APPROVE_HIGH_VALUE',
  'OVERRIDE_3WAY_VARIANCE',
  'REVERSE_POSTED_JOURNAL',
  'SUBMIT_CLOSE_MAKER',
  'APPROVE_CLOSE_CHECKER',
  'REOPEN_PERIOD',
  'MANAGE_USERS_AND_ORG',
  'VIEW_REPORTS',
  'VIEW_LIMITED_REPORTS',
  'EXPORT_DATA',
  'OVERRIDE_NEGATIVE_STOCK',
  'VIEW_PAYROLL_PII',
  'MANAGE_PAYROLL',
  'EXPORT_PAYROLL_BANK_FILES',
];
