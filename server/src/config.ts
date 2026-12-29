import { createHash } from 'node:crypto';
import { z } from 'zod';

const postgresUrl = z
  .string({ error: 'DATABASE_URL is required' })
  .min(1, 'DATABASE_URL is required')
  .superRefine((value, context) => {
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      context.addIssue({
        code: 'custom',
        message: 'must be a valid PostgreSQL connection URL',
      });
      return;
    }
    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
      context.addIssue({
        code: 'custom',
        message: 'must use the postgres:// or postgresql:// scheme',
      });
    }
    if (!parsed.hostname) {
      context.addIssue({
        code: 'custom',
        message: 'must include a database host',
      });
    }
    if (!parsed.pathname || parsed.pathname === '/') {
      context.addIssue({
        code: 'custom',
        message: 'must include a database name',
      });
    }
  });

const trustedUrl = z.string().url().startsWith('https://');
const enterpriseDirectory = z
  .array(
    z
      .object({
        organisationId: z.uuid(),
        verifiedDomain: z
          .string()
          .toLowerCase()
          .regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/),
        scimToken: z.string().min(32).optional(),
        oidc: z.object({ issuer: trustedUrl, clientId: z.string().min(1), clientSecret: z.string().min(1) }).optional(),
        saml: z.object({ issuer: z.string().min(1), entryPoint: trustedUrl, idpCert: z.string().min(1) }).optional(),
      })
      .strict(),
  )
  .refine((entries) => {
    const domains = entries.map((e) => e.verifiedDomain);
    const tokens = entries.flatMap((e) => (e.scimToken ? [e.scimToken] : []));
    return new Set(domains).size === domains.length && new Set(tokens).size === tokens.length;
  });
export type EnterpriseDirectory = z.infer<typeof enterpriseDirectory>[number];

const appOrigin = z
  .string({ error: 'APP_ORIGIN must be an absolute http(s) URL' })
  .url('APP_ORIGIN must be an absolute http(s) URL')
  .superRefine((value, context) => {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      context.addIssue({ code: 'custom', message: 'APP_ORIGIN must use http:// or https://' });
    }
  });

const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: postgresUrl,
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  TRUST_PROXY: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
  DB_SSL: z.enum(['disable', 'require']).default('disable'),
  DB_SSL_CA_FILE: z.string().min(1).optional(),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  DB_IDLE_TIMEOUT_MS: z.coerce.number().int().min(0).default(30_000),
  DB_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(1_000).default(5_000),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(60_000).default(10_000),

  // Browser/integration origin. Used for same-origin mutation checks and invitation links.
  WEBHOOK_SIGNING_KEY: z
    .string()
    .regex(/^[a-fA-F0-9]{64}$/)
    .optional(),
  WEBHOOK_ENDPOINTS: z
    .string()
    .default('')
    .transform((s) =>
      s
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean),
    )
    .pipe(
      z.array(
        z.url({ protocol: /^https$/ }).refine((value) => {
          const url = new URL(value);
          return !url.username && !url.password && !url.hash && !url.search && url.href === value;
        }, 'Use canonical HTTPS webhook URLs without credentials, fragments or query strings'),
      ),
    ),
  MFA_ENCRYPTION_KEY: z
    .string()
    .regex(/^[a-fA-F0-9]{64}$/)
    .optional(),
  ENTERPRISE_IDENTITY_JSON: z.string().optional(),
  APP_ORIGIN: appOrigin.default('http://localhost:3000'),

  // Sessions are opaque, server-side records. The idle window slides on authenticated activity;
  // the absolute window can never be extended.
  SESSION_COOKIE_NAME: z.string().min(1).max(64).default('lv_session'),
  CSRF_COOKIE_NAME: z.string().min(1).max(64).default('lv_csrf'),
  SESSION_IDLE_MINUTES: z.coerce.number().int().min(1).max(1_440).default(30),
  SESSION_ABSOLUTE_HOURS: z.coerce.number().int().min(1).max(720).default(12),
  SESSION_TOUCH_INTERVAL_SECONDS: z.coerce.number().int().min(0).max(3_600).default(60),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),

  // Authentication controls.
  ALLOW_SANDBOX_LOGIN: z.enum(['true', 'false']).default('false'),
  SANDBOX_USER_ID: z.string().uuid().optional(),
  SANDBOX_ORGANISATION_ID: z.string().uuid().optional(),
  SANDBOX_COMPANY_ID: z.string().uuid().optional(),
  PASSWORD_MIN_LENGTH: z.coerce.number().int().min(8).max(128).default(12),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(100).default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).max(1_440).default(15),
  AUTH_RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().int().min(1).max(1_440).default(15),
  AUTH_RATE_LIMIT_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10_000).default(20),
  INVITATION_EXPIRY_HOURS: z.coerce.number().int().min(1).max(720).default(168),
  PASSWORD_RESET_EXPIRY_MINUTES: z.coerce.number().int().min(5).max(1_440).default(60),
  EMAIL_VERIFICATION_EXPIRY_HOURS: z.coerce.number().int().min(1).max(720).default(24),

  // Argon2id parameters. Values follow the OWASP password-storage guidance for a 19 MiB memory
  // cost; tune only with a measured security/performance review.
  ARGON2_MEMORY_KIB: z.coerce.number().int().min(8_192).max(1_048_576).default(19_456),
  ARGON2_TIME_COST: z.coerce.number().int().min(1).max(10).default(2),
  ARGON2_PARALLELISM: z.coerce.number().int().min(1).max(16).default(1),

  // Pilot scope profile ('full' enables all modules; 'service_sme' enforces EXC-01..06 exclusions fail-closed)
  PILOT_SCOPE_PROFILE: z.enum(['full', 'service_sme']).default('full'),

  // Email delivery configuration (file, memory, or production SMTP / AWS SES)
  EMAIL_MODE: z.enum(['file', 'memory', 'smtp']).optional(),
  EMAIL_TRANSPORT: z.enum(['file', 'memory', 'smtp']).default('file'),
  EMAIL_OUTBOX_DIR: z.string().min(1).default('.tmp/mail'),
  EMAIL_FROM: z.string().min(1).max(320).default('Fintuity Accounting Suite <no-reply@ledgervault.local>'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  SMTP_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),

  // Background job queue (pg-boss) configuration.
  JOB_QUEUE_SCHEMA: z
    .string()
    .regex(/^[a-z_][a-z0-9_]{0,62}$/, 'JOB_QUEUE_SCHEMA must be a valid lowercase PostgreSQL identifier')
    .default('pgboss'),
  JOB_WORKER_ENABLED: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
  JOB_POLL_INTERVAL_MS: z.coerce.number().int().min(500).max(60_000).default(1_000),
  JOB_DEFAULT_RETRY_LIMIT: z.coerce.number().int().min(0).max(20).default(3),
  JOB_DEFAULT_RETRY_DELAY_SECONDS: z.coerce.number().int().min(1).max(3_600).default(5),

  // Document vault & object storage configuration.
  STORAGE_BACKEND: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_DIR: z.string().trim().min(1).default('.tmp/vault'),
  STORAGE_ENCRYPTION_KEY: z.string().optional(),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().trim().min(1).default('auto'),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_SSE_MODE: z.enum(['AES256', 'none']).default('AES256'),
});

export type NodeEnvironment = z.infer<typeof environmentSchema>['NODE_ENV'];
export type LogLevel = z.infer<typeof environmentSchema>['LOG_LEVEL'];

export type EmailTransportName = 'file' | 'memory' | 'smtp';
export type PilotScopeProfile = 'full' | 'service_sme';
export type StorageBackend = 'local' | 's3';
export type S3SseMode = 'AES256' | 'none';

export interface EmailConfig {
  mode: EmailTransportName;
  host?: string;
  port?: number;
  secure?: boolean;
  auth?: {
    user: string;
    pass: string;
  };
  from: string;
  outboxDir: string;
}

export interface AppConfig {
  nodeEnv: NodeEnvironment;
  host: string;
  port: number;
  databaseUrl: string;
  logLevel: LogLevel;
  trustProxy: boolean;
  dbSsl: 'disable' | 'require';
  dbSslCaFile?: string;
  dbPoolMax: number;
  dbIdleTimeoutMs: number;
  dbConnectionTimeoutMs: number;
  shutdownTimeoutMs: number;
  serviceName: string;
  serviceVersion: string;
  webhookSigningKey?: string | undefined;
  webhookEndpoints: string[];
  mfaEncryptionKey?: string | undefined;
  enterpriseDirectory?: EnterpriseDirectory[];
  appOrigin: string;
  sessionCookieName: string;
  csrfCookieName: string;
  sessionIdleMinutes: number;
  sessionAbsoluteHours: number;
  sessionTouchIntervalSeconds: number;
  cookieSecure: boolean;
  passwordMinLength: number;
  loginMaxAttempts: number;
  loginLockMinutes: number;
  authRateLimitWindowMinutes: number;
  authRateLimitMaxAttempts: number;
  sandbox?: { userId: string; organisationId: string; companyId: string };
  invitationExpiryHours: number;
  passwordResetExpiryMinutes: number;
  emailVerificationExpiryHours: number;
  argon2MemoryKib: number;
  argon2TimeCost: number;
  argon2Parallelism: number;
  emailTransport: EmailTransportName;
  emailOutboxDir: string;
  emailFrom: string;
  email: EmailConfig;
  pilotScopeProfile: PilotScopeProfile;
  jobQueueSchema: string;
  jobWorkerEnabled: boolean;
  jobPollIntervalMs: number;
  jobDefaultRetryLimit: number;
  jobDefaultRetryDelaySeconds: number;
  storageBackend: StorageBackend;
  storageLocalDir: string;
  storageEncryptionKey?: string;
  s3Endpoint?: string;
  s3Region: string;
  s3Bucket?: string;
  s3AccessKeyId?: string;
  s3SecretAccessKey?: string;
  s3SseMode: S3SseMode;
}

export class ConfigurationError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super('Invalid server configuration.');
    this.name = 'ConfigurationError';
    this.issues = issues;
  }
}

function resolveStorageEncryptionKey(
  rawKey: string | undefined,
  nodeEnv: NodeEnvironment,
  backend: StorageBackend,
  explicitStorageBackend: string | undefined,
): string | undefined {
  const trimmed = rawKey?.trim();
  if (trimmed) {
    if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
      return trimmed.toLowerCase();
    }
    if (/^[A-Za-z0-9+/]+=*$/.test(trimmed)) {
      const decoded = Buffer.from(trimmed, 'base64');
      if (decoded.length === 32) {
        return decoded.toString('hex');
      }
    }
    throw new ConfigurationError([
      'STORAGE_ENCRYPTION_KEY must be a 64-character hex string or a base64-encoded 32-byte key.',
    ]);
  }
  if (nodeEnv === 'production' && backend === 'local' && explicitStorageBackend === 'local') {
    throw new ConfigurationError(['STORAGE_ENCRYPTION_KEY is required when STORAGE_BACKEND=local in production.']);
  }
  if (nodeEnv !== 'production') {
    return createHash('sha256').update('fintuity-erp-dev-local-vault-encryption-key-v1').digest('hex');
  }
  return undefined;
}

/**
 * Validate the process environment. The error reports variable names and validation messages only;
 * it must never echo a connection string or another secret value.
 */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = environmentSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : 'environment';
      return `${path}: ${issue.message}`;
    });
    throw new ConfigurationError(issues);
  }

  const env = parsed.data;
  let directory: EnterpriseDirectory[];
  try {
    directory = enterpriseDirectory.parse(JSON.parse(env.ENTERPRISE_IDENTITY_JSON ?? '[]'));
  } catch {
    throw new ConfigurationError([
      'ENTERPRISE_IDENTITY_JSON must contain valid verified enterprise domains and unique tokens.',
    ]);
  }
  const sandboxEnabled = env.NODE_ENV !== 'production' && env.ALLOW_SANDBOX_LOGIN === 'true';
  const sandbox =
    env.SANDBOX_USER_ID && env.SANDBOX_ORGANISATION_ID && env.SANDBOX_COMPANY_ID
      ? { userId: env.SANDBOX_USER_ID, organisationId: env.SANDBOX_ORGANISATION_ID, companyId: env.SANDBOX_COMPANY_ID }
      : undefined;
  if (sandboxEnabled && !sandbox) {
    throw new ConfigurationError([
      'SANDBOX_USER_ID, SANDBOX_ORGANISATION_ID and SANDBOX_COMPANY_ID are required when enabling sandbox login.',
    ]);
  }
  const emailMode = (env.EMAIL_MODE ?? env.EMAIL_TRANSPORT) as EmailTransportName;
  if (env.NODE_ENV === 'production') {
    const origin = new URL(env.APP_ORIGIN);
    if (origin.hostname === 'localhost' || origin.hostname === '127.0.0.1' || origin.hostname === '[::1]') {
      throw new ConfigurationError([
        'APP_ORIGIN must be the public application origin in production, not a localhost address.',
      ]);
    }
    if (origin.protocol !== 'https:') {
      throw new ConfigurationError(['APP_ORIGIN must use https:// in production.']);
    }
    if (emailMode === 'smtp' && !env.SMTP_HOST?.trim()) {
      throw new ConfigurationError(['SMTP_HOST is required when EMAIL_TRANSPORT=smtp in production.']);
    }
  }

  const storageEncryptionKey = resolveStorageEncryptionKey(
    env.STORAGE_ENCRYPTION_KEY,
    env.NODE_ENV,
    env.STORAGE_BACKEND,
    source.STORAGE_BACKEND?.trim(),
  );
  const s3Endpoint = env.S3_ENDPOINT?.trim() || undefined;
  const s3Bucket = env.S3_BUCKET?.trim() || undefined;
  const s3AccessKeyId = env.S3_ACCESS_KEY_ID?.trim() || undefined;
  const s3SecretAccessKey = env.S3_SECRET_ACCESS_KEY?.trim() || undefined;

  if (s3Endpoint) {
    let parsedEndpoint: URL;
    try {
      parsedEndpoint = new URL(s3Endpoint);
    } catch {
      throw new ConfigurationError(['S3_ENDPOINT must be a valid http:// or https:// URL.']);
    }
    if (parsedEndpoint.protocol !== 'http:' && parsedEndpoint.protocol !== 'https:') {
      throw new ConfigurationError(['S3_ENDPOINT must use http:// or https://.']);
    }
  }

  if (env.NODE_ENV === 'production' && env.STORAGE_BACKEND === 's3') {
    const missing: string[] = [];
    if (!s3Endpoint) missing.push('S3_ENDPOINT is required when STORAGE_BACKEND=s3 in production.');
    if (!s3Bucket) missing.push('S3_BUCKET is required when STORAGE_BACKEND=s3 in production.');
    if (!s3AccessKeyId) missing.push('S3_ACCESS_KEY_ID is required when STORAGE_BACKEND=s3 in production.');
    if (!s3SecretAccessKey) missing.push('S3_SECRET_ACCESS_KEY is required when STORAGE_BACKEND=s3 in production.');
    if (missing.length > 0) {
      throw new ConfigurationError(missing);
    }
  }

  return {
    nodeEnv: env.NODE_ENV,
    ...(sandboxEnabled && sandbox ? { sandbox } : {}),
    host: env.HOST,
    port: env.PORT,
    databaseUrl: env.DATABASE_URL,
    logLevel: env.LOG_LEVEL,
    trustProxy: env.TRUST_PROXY,
    dbSsl: env.DB_SSL,
    ...(env.DB_SSL_CA_FILE?.trim() ? { dbSslCaFile: env.DB_SSL_CA_FILE.trim() } : {}),
    dbPoolMax: env.DB_POOL_MAX,
    dbIdleTimeoutMs: env.DB_IDLE_TIMEOUT_MS,
    dbConnectionTimeoutMs: env.DB_CONNECTION_TIMEOUT_MS,
    shutdownTimeoutMs: env.SHUTDOWN_TIMEOUT_MS,
    serviceName: 'ledgervault-api',
    serviceVersion: '0.1.0',
    enterpriseDirectory: directory,
    webhookSigningKey: env.WEBHOOK_SIGNING_KEY,
    webhookEndpoints: env.WEBHOOK_ENDPOINTS,
    mfaEncryptionKey: env.MFA_ENCRYPTION_KEY,
    appOrigin: env.APP_ORIGIN.replace(/\/+$/, ''),
    sessionCookieName: env.SESSION_COOKIE_NAME,
    csrfCookieName: env.CSRF_COOKIE_NAME,
    sessionIdleMinutes: env.SESSION_IDLE_MINUTES,
    sessionAbsoluteHours: env.SESSION_ABSOLUTE_HOURS,
    sessionTouchIntervalSeconds: env.SESSION_TOUCH_INTERVAL_SECONDS,
    cookieSecure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
    passwordMinLength: env.PASSWORD_MIN_LENGTH,
    loginMaxAttempts: env.LOGIN_MAX_ATTEMPTS,
    loginLockMinutes: env.LOGIN_LOCK_MINUTES,
    authRateLimitWindowMinutes: env.AUTH_RATE_LIMIT_WINDOW_MINUTES,
    authRateLimitMaxAttempts: env.AUTH_RATE_LIMIT_MAX_ATTEMPTS,
    invitationExpiryHours: env.INVITATION_EXPIRY_HOURS,
    passwordResetExpiryMinutes: env.PASSWORD_RESET_EXPIRY_MINUTES,
    emailVerificationExpiryHours: env.EMAIL_VERIFICATION_EXPIRY_HOURS,
    argon2MemoryKib: env.ARGON2_MEMORY_KIB,
    argon2TimeCost: env.ARGON2_TIME_COST,
    argon2Parallelism: env.ARGON2_PARALLELISM,
    emailTransport: (env.EMAIL_MODE ?? env.EMAIL_TRANSPORT) as EmailTransportName,
    emailOutboxDir: env.EMAIL_OUTBOX_DIR,
    emailFrom: env.EMAIL_FROM,
    email: {
      mode: (env.EMAIL_MODE ?? env.EMAIL_TRANSPORT) as EmailTransportName,
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: env.SMTP_USER && env.SMTP_PASS ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
      from: env.EMAIL_FROM,
      outboxDir: env.EMAIL_OUTBOX_DIR,
    },
    pilotScopeProfile: env.PILOT_SCOPE_PROFILE,
    jobQueueSchema: env.JOB_QUEUE_SCHEMA,
    jobWorkerEnabled: env.JOB_WORKER_ENABLED,
    jobPollIntervalMs: env.JOB_POLL_INTERVAL_MS,
    jobDefaultRetryLimit: env.JOB_DEFAULT_RETRY_LIMIT,
    jobDefaultRetryDelaySeconds: env.JOB_DEFAULT_RETRY_DELAY_SECONDS,
    storageBackend: env.STORAGE_BACKEND,
    storageLocalDir: env.STORAGE_LOCAL_DIR,
    ...(storageEncryptionKey ? { storageEncryptionKey } : {}),
    ...(s3Endpoint ? { s3Endpoint } : {}),
    s3Region: env.S3_REGION,
    ...(s3Bucket ? { s3Bucket } : {}),
    ...(s3AccessKeyId ? { s3AccessKeyId } : {}),
    ...(s3SecretAccessKey ? { s3SecretAccessKey } : {}),
    s3SseMode: env.S3_SSE_MODE,
  };
}
