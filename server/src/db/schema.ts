import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  date,
  foreignKey,
  index,
  inet,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Identity, Phase 4 company-configuration and Phase 5 ledger tables. The SQL migrations remain
 * authoritative for constraints, triggers and composite tenant foreign keys; these bindings mirror
 * the column shape for typed ORM access.
 */

export const organisations = pgTable('organisations', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  country: text('country').notNull().default('BD'),
  timezone: text('timezone').notNull().default('Asia/Dhaka'),
  status: text('status').notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    passwordHash: text('password_hash'),
    name: text('name').notNull(),
    status: text('status').notNull().default('INVITED'),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true, mode: 'date' }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true, mode: 'date' }),
    failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true, mode: 'date' }),
    passwordChangedAt: timestamp('password_changed_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('users_email_lower_uidx').on(sql`lower(${table.email})`)],
);

export const memberships = pgTable(
  'memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organisationId: uuid('organisation_id')
      .notNull()
      .references(() => organisations.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    role: text('role').notNull(),
    status: text('status').notNull().default('INVITED'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('memberships_organisation_user_unique').on(table.organisationId, table.userId),
    index('memberships_organisation_idx').on(table.organisationId),
    index('memberships_user_idx').on(table.userId),
  ],
);

export const companies = pgTable(
  'companies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organisationId: uuid('organisation_id')
      .notNull()
      .references(() => organisations.id, { onDelete: 'restrict' }),
    legalName: text('legal_name').notNull(),
    tradeName: text('trade_name'),
    entityType: text('entity_type'),
    industry: text('industry'),
    tin: text('tin'),
    bin: text('bin'),
    rjscNo: text('rjsc_no'),
    address: text('address'),
    phone: text('phone'),
    email: text('email'),
    reportingFramework: text('reporting_framework'),
    baseCurrency: text('base_currency').notNull().default('BDT'),
    timezone: text('timezone').notNull().default('Asia/Dhaka'),
    status: text('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('companies_organisation_idx').on(table.organisationId),
    unique('companies_organisation_id_unique').on(table.organisationId, table.id),
  ],
);

export const roles = pgTable(
  'roles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    preset: text('preset').notNull(),
    allowedBranchIds: uuid('allowed_branch_ids').array(),
    allowedCostCenterIds: uuid('allowed_cost_center_ids').array(),
    maxApprovalAmountMinor: bigint('max_approval_amount_minor', { mode: 'bigint' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique().on(table.companyId, table.id),
    uniqueIndex('roles_name_idx').on(table.companyId, sql`lower(${table.name})`),
  ],
);

export const rolePermissions = pgTable(
  'role_permissions',
  {
    companyId: uuid('company_id').notNull(),
    roleId: uuid('role_id').notNull(),
    permission: text('permission').notNull(),
    granted: boolean('granted').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.companyId, table.roleId, table.permission] }),
    foreignKey({ columns: [table.companyId, table.roleId], foreignColumns: [roles.companyId, roles.id] }).onDelete(
      'cascade',
    ),
  ],
);

export const companyMemberships = pgTable(
  'company_memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organisationId: uuid('organisation_id')
      .notNull()
      .references(() => organisations.id, { onDelete: 'restrict' }),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    membershipId: uuid('membership_id')
      .notNull()
      .references(() => memberships.id, { onDelete: 'restrict' }),
    roleOverride: text('role_override'),
    customRoleId: uuid('custom_role_id'),
    status: text('status').notNull().default('ACTIVE'),
    grantedBy: uuid('granted_by').references(() => users.id, { onDelete: 'restrict' }),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'date' }),
    revokedBy: uuid('revoked_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'company_memberships_custom_role_fk',
      columns: [table.companyId, table.customRoleId],
      foreignColumns: [roles.companyId, roles.id],
    }),
    unique('company_memberships_membership_company_unique').on(table.membershipId, table.companyId),
    index('company_memberships_company_idx').on(table.companyId),
    index('company_memberships_organisation_idx').on(table.organisationId),
    index('company_memberships_active_lookup_idx')
      .on(table.membershipId, table.companyId)
      .where(sql`status = 'ACTIVE'`),
  ],
);

export const invitations = pgTable(
  'invitations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organisationId: uuid('organisation_id')
      .notNull()
      .references(() => organisations.id, { onDelete: 'restrict' }),
    email: text('email').notNull(),
    role: text('role').notNull(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true, mode: 'date' }),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'date' }),
    invitedBy: uuid('invited_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    resendCount: integer('resend_count').notNull().default(0),
    lastSentAt: timestamp('last_sent_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('invitations_token_hash_unique').on(table.tokenHash),
    index('invitations_organisation_idx').on(table.organisationId, table.createdAt),
    index('invitations_email_idx').on(sql`lower(${table.email})`),
  ],
);

export const invitationCompanies = pgTable(
  'invitation_companies',
  {
    invitationId: uuid('invitation_id')
      .notNull()
      .references(() => invitations.id, { onDelete: 'cascade' }),
    organisationId: uuid('organisation_id').notNull(),
    companyId: uuid('company_id').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.invitationId, table.companyId] }),
    index('invitation_companies_company_idx').on(table.companyId),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    tokenHash: text('token_hash').notNull(),
    csrfTokenHash: text('csrf_token_hash').notNull(),
    ip: inet('ip'),
    userAgent: text('user_agent'),
    activeOrganisationId: uuid('active_organisation_id').references(() => organisations.id, {
      onDelete: 'restrict',
    }),
    activeCompanyId: uuid('active_company_id').references(() => companies.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    idleExpiresAt: timestamp('idle_expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    absoluteExpiresAt: timestamp('absolute_expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'date' }),
    revokedReason: text('revoked_reason'),
  },
  (table) => [
    unique('sessions_token_hash_unique').on(table.tokenHash),
    index('sessions_user_idx').on(table.userId, table.createdAt),
  ],
);

export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true, mode: 'date' }),
    requestedIp: inet('requested_ip'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('password_reset_tokens_hash_unique').on(table.tokenHash),
    index('password_reset_tokens_user_idx').on(table.userId, table.createdAt),
  ],
);

export const emailVerificationTokens = pgTable(
  'email_verification_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('email_verification_tokens_hash_unique').on(table.tokenHash),
    index('email_verification_tokens_user_idx').on(table.userId, table.createdAt),
  ],
);

export const rateLimitCounters = pgTable('rate_limit_counters', {
  bucketKey: text('bucket_key').primaryKey(),
  windowStartedAt: timestamp('window_started_at', { withTimezone: true, mode: 'date' }).notNull(),
  counter: integer('counter').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true, mode: 'date' }),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const auditEvents = pgTable(
  'audit_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organisationId: uuid('organisation_id').references(() => organisations.id, { onDelete: 'restrict' }),
    companyId: uuid('company_id').references(() => companies.id, { onDelete: 'restrict' }),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'restrict' }),
    sessionId: uuid('session_id').references(() => sessions.id, { onDelete: 'restrict' }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    beforeJson: jsonb('before_json').$type<Record<string, unknown>>(),
    afterJson: jsonb('after_json').$type<Record<string, unknown>>(),
    reason: text('reason'),
    ip: inet('ip'),
    userAgent: text('user_agent'),
    requestId: text('request_id'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_events_organisation_created_idx').on(table.organisationId, table.createdAt),
    index('audit_events_company_created_idx').on(table.companyId, table.createdAt),
    index('audit_events_entity_idx').on(table.entityType, table.entityId),
    index('audit_events_actor_idx').on(table.actorUserId, table.createdAt),
  ],
);

export const auditEventScopes = pgTable(
  'audit_event_scopes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    auditEventId: uuid('audit_event_id')
      .notNull()
      .references(() => auditEvents.id, { onDelete: 'restrict' }),
    organisationId: uuid('organisation_id')
      .notNull()
      .references(() => organisations.id, { onDelete: 'restrict' }),
    companyId: uuid('company_id').references(() => companies.id, { onDelete: 'restrict' }),
    scopeKind: text('scope_kind').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('audit_event_scopes_event_company_uidx')
      .on(table.auditEventId, table.companyId)
      .where(sql`company_id IS NOT NULL`),
    uniqueIndex('audit_event_scopes_event_org_uidx')
      .on(table.auditEventId)
      .where(sql`company_id IS NULL`),
    index('audit_event_scopes_company_event_idx')
      .on(table.companyId, table.auditEventId)
      .where(sql`company_id IS NOT NULL`),
    index('audit_event_scopes_org_event_idx')
      .on(table.organisationId, table.auditEventId)
      .where(sql`scope_kind = 'ORGANISATION'`),
    index('audit_event_scopes_event_idx').on(table.auditEventId),
  ],
);

export const companyOnboarding = pgTable('company_onboarding', {
  companyId: uuid('company_id')
    .primaryKey()
    .references(() => companies.id, { onDelete: 'restrict' }),
  organisationId: uuid('organisation_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'restrict' }),
  currentStep: text('current_step').notNull().default('COMPANY'),
  completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const fiscalYears = pgTable(
  'fiscal_years',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    label: text('label').notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    status: text('status').notNull().default('OPEN'),
    closingJournalId: uuid('closing_journal_id'),
    closedAt: timestamp('closed_at', { withTimezone: true, mode: 'date' }),
    closedBy: uuid('closed_by').references(() => users.id, { onDelete: 'restrict' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('fiscal_years_company_id_unique').on(table.companyId, table.id),
    unique('fiscal_years_company_start_unique').on(table.companyId, table.startDate),
    index('fiscal_years_company_idx').on(table.companyId, table.startDate),
  ],
);

export const periods = pgTable(
  'periods',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    fiscalYearId: uuid('fiscal_year_id')
      .notNull()
      .references(() => fiscalYears.id, { onDelete: 'restrict' }),
    code: text('code').notNull(),
    label: text('label').notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    status: text('status').notNull().default('OPEN'),
    closedAt: timestamp('closed_at', { withTimezone: true, mode: 'date' }),
    closedBy: uuid('closed_by').references(() => users.id, { onDelete: 'restrict' }),
    lockedAt: timestamp('locked_at', { withTimezone: true, mode: 'date' }),
    lockedBy: uuid('locked_by').references(() => users.id, { onDelete: 'restrict' }),
    reopenedReason: text('reopened_reason'),
    reopenedBy: uuid('reopened_by').references(() => users.id, { onDelete: 'restrict' }),
    reopenedAt: timestamp('reopened_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('periods_company_id_unique').on(table.companyId, table.id),
    unique('periods_company_code_unique').on(table.companyId, table.code),
    unique('periods_company_start_unique').on(table.companyId, table.startDate),
    index('periods_company_dates_idx').on(table.companyId, table.startDate),
    index('periods_fiscal_year_idx').on(table.fiscalYearId),
  ],
);

export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    code: text('code').notNull(),
    nameEn: text('name_en').notNull(),
    nameBn: text('name_bn'),
    accountType: text('account_type').notNull(),
    subCategory: text('sub_category').notNull(),
    ifrsCategory: text('ifrs_category').notNull().default('NA_BALANCE_SHEET'),
    statementNoteRef: text('statement_note_ref'),
    taxClassification: text('tax_classification').notNull().default('NONE'),
    parentId: uuid('parent_id'),
    controlSubledger: text('control_subledger').notNull().default('NONE'),
    currency: text('currency').notNull().default('BDT'),
    taxMappingJson: jsonb('tax_mapping_json').$type<Record<string, string>>().notNull().default({}),
    isActive: boolean('is_active').notNull().default(true),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('accounts_company_id_unique').on(table.companyId, table.id),
    unique('accounts_company_code_unique').on(table.companyId, table.code),
    index('accounts_company_parent_idx').on(table.companyId, table.parentId),
    index('accounts_company_type_idx').on(table.companyId, table.accountType),
  ],
);

export const companySettings = pgTable(
  'company_settings',
  {
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    key: text('key').notNull(),
    valueJson: jsonb('value_json').$type<Record<string, unknown>>().notNull(),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'restrict' }),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.companyId, table.key] })],
);

export const numberSequences = pgTable(
  'number_sequences',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    fiscalYearId: uuid('fiscal_year_id')
      .notNull()
      .references(() => fiscalYears.id, { onDelete: 'restrict' }),
    docType: text('doc_type').notNull(),
    prefix: text('prefix').notNull(),
    nextValue: bigint('next_value', { mode: 'bigint' }).notNull().default(1n),
    pad: integer('pad').notNull().default(4),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('number_sequences_company_id_unique').on(table.companyId, table.id),
    unique('number_sequences_company_year_type_unique').on(table.companyId, table.fiscalYearId, table.docType),
    index('number_sequences_company_idx').on(table.companyId, table.fiscalYearId),
  ],
);

export const bankAccounts = pgTable(
  'bank_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    provider: text('provider'),
    maskedNumber: text('masked_number'),
    branch: text('branch'),
    currency: text('currency').notNull().default('BDT'),
    glAccountId: uuid('gl_account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    openingPoisha: bigint('opening_poisha', { mode: 'bigint' }).notNull().default(0n),
    status: text('status').notNull().default('ACTIVE'),
    isPrincipal: boolean('is_principal').notNull().default(false),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('bank_accounts_company_id_unique').on(table.companyId, table.id),
    unique('bank_accounts_company_gl_unique').on(table.companyId, table.glAccountId),
    index('bank_accounts_company_idx').on(table.companyId, table.status),
  ],
);

export const journals = pgTable(
  'journals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id'),
    journalNumber: text('journal_number'),
    bookType: text('book_type').notNull().default('STATUTORY_BD'),
    periodId: uuid('period_id')
      .notNull()
      .references(() => periods.id, { onDelete: 'restrict' }),
    documentDate: date('document_date').notNull(),
    postingDate: date('posting_date').notNull(),
    sourceModule: text('source_module').notNull(),
    sourceDocId: uuid('source_doc_id'),
    sourceDocRef: text('source_doc_ref'),
    narrationEn: text('narration_en').notNull(),
    narrationBn: text('narration_bn'),
    currency: text('currency').notNull().default('BDT'),
    status: text('status').notNull().default('DRAFT'),
    idempotencyKey: text('idempotency_key'),
    idempotencyOperation: text('idempotency_operation'),
    idempotencyRequestHash: text('idempotency_request_hash'),
    attachmentReference: text('attachment_reference'),
    reversalOfJournalId: uuid('reversal_of_journal_id'),
    reversedByJournalId: uuid('reversed_by_journal_id'),
    reversalReason: text('reversal_reason'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    submittedAt: timestamp('submitted_at', { withTimezone: true, mode: 'date' }),
    submittedBy: uuid('submitted_by').references(() => users.id, { onDelete: 'restrict' }),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'date' }),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'restrict' }),
    postedAt: timestamp('posted_at', { withTimezone: true, mode: 'date' }),
    postedBy: uuid('posted_by').references(() => users.id, { onDelete: 'restrict' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true, mode: 'date' }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'restrict' }),
    prevHash: text('prev_hash'),
    entryHash: text('entry_hash'),
    hashSeq: bigint('hash_seq', { mode: 'bigint' }),
    hashVersion: smallint('hash_version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('journals_company_id_unique').on(table.companyId, table.id),
    index('journals_company_date_idx').on(table.companyId, table.postingDate, table.createdAt),
    index('journals_company_status_idx').on(table.companyId, table.status, table.postingDate),
    index('journals_company_source_idx').on(table.companyId, table.sourceModule, table.postingDate),
    index('journals_company_branch_date_idx').on(table.companyId, table.branchId, table.postingDate, table.createdAt),
  ],
);

export const costCenters = pgTable(
  'cost_centers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    code: text('code').notNull(),
    nameEn: text('name_en').notNull(),
    nameBn: text('name_bn'),
    kind: text('kind').notNull().default('COST_CENTER'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('cost_centers_company_id_unique').on(table.companyId, table.id),
    unique('cost_centers_company_code_unique').on(table.companyId, table.code),
    index('cost_centers_company_active_idx').on(table.companyId, table.isActive, table.code),
  ],
);

export const accountBudgets = pgTable(
  'account_budgets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    fiscalYearId: uuid('fiscal_year_id')
      .notNull()
      .references(() => fiscalYears.id, { onDelete: 'restrict' }),
    periodId: uuid('period_id').references(() => periods.id, { onDelete: 'restrict' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    costCenterId: uuid('cost_center_id').references(() => costCenters.id, { onDelete: 'restrict' }),
    budgetPoisha: bigint('budget_poisha', { mode: 'bigint' }).notNull().default(0n),
    notes: text('notes'),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('account_budgets_company_id_unique').on(table.companyId, table.id),
    index('account_budgets_lookup_idx').on(table.companyId, table.fiscalYearId, table.accountId),
  ],
);

export const journalLines = pgTable(
  'journal_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    journalId: uuid('journal_id')
      .notNull()
      .references(() => journals.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    partyReference: text('party_reference'),
    partyName: text('party_name'),
    costCenter: text('cost_center'),
    costCenterId: uuid('cost_center_id').references(() => costCenters.id, { onDelete: 'restrict' }),
    projectCode: text('project_code'),
    debitPoisha: bigint('debit_poisha', { mode: 'bigint' }).notNull().default(0n),
    creditPoisha: bigint('credit_poisha', { mode: 'bigint' }).notNull().default(0n),
    memo: text('memo'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('journal_lines_company_id_unique').on(table.companyId, table.id),
    unique('journal_lines_journal_line_unique').on(table.companyId, table.journalId, table.lineNo),
    index('journal_lines_company_journal_idx').on(table.companyId, table.journalId),
    index('journal_lines_company_account_idx').on(table.companyId, table.accountId),
  ],
);

export const openingBalanceBatches = pgTable(
  'opening_balance_batches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    periodId: uuid('period_id')
      .notNull()
      .references(() => periods.id, { onDelete: 'restrict' }),
    batchDate: date('batch_date').notNull(),
    status: text('status').notNull().default('DRAFT'),
    currency: text('currency').notNull().default('BDT'),
    totalDebitPoisha: bigint('total_debit_poisha', { mode: 'bigint' }).notNull().default(0n),
    totalCreditPoisha: bigint('total_credit_poisha', { mode: 'bigint' }).notNull().default(0n),
    balanced: boolean('balanced').notNull().default(false),
    evidenceReference: text('evidence_reference'),
    evidenceNote: text('evidence_note'),
    evidenceChecksum: text('evidence_checksum'),
    submittedAt: timestamp('submitted_at', { withTimezone: true, mode: 'date' }),
    submittedBy: uuid('submitted_by').references(() => users.id, { onDelete: 'restrict' }),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'date' }),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'restrict' }),
    postedAt: timestamp('posted_at', { withTimezone: true, mode: 'date' }),
    postedBy: uuid('posted_by').references(() => users.id, { onDelete: 'restrict' }),
    journalId: uuid('journal_id').references(() => journals.id, { onDelete: 'restrict' }),
    postingIdempotencyKey: text('posting_idempotency_key'),
    reversedAt: timestamp('reversed_at', { withTimezone: true, mode: 'date' }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'restrict' }),
    reversalJournalId: uuid('reversal_journal_id').references(() => journals.id, { onDelete: 'restrict' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('opening_balance_batches_company_id_unique').on(table.companyId, table.id),
    index('opening_balance_batches_company_idx').on(table.companyId, table.createdAt),
  ],
);

export const openingBalanceLines = pgTable(
  'opening_balance_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => openingBalanceBatches.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    scheduleType: text('schedule_type').notNull().default('ACCOUNT'),
    scheduleJson: jsonb('schedule_json').$type<Record<string, unknown>>().notNull().default({}),
    debitPoisha: bigint('debit_poisha', { mode: 'bigint' }).notNull().default(0n),
    creditPoisha: bigint('credit_poisha', { mode: 'bigint' }).notNull().default(0n),
    memo: text('memo'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('opening_balance_lines_batch_line_unique').on(table.batchId, table.lineNo),
    unique('opening_balance_lines_company_id_unique').on(table.companyId, table.id),
    index('opening_balance_lines_company_batch_idx').on(table.companyId, table.batchId),
    index('opening_balance_lines_account_idx').on(table.companyId, table.accountId),
  ],
);

export const branches = pgTable('branches', {
  id: uuid('id').primaryKey().defaultRandom(),
  companyId: uuid('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'restrict' }),
  code: text('code').notNull(),
  nameEn: text('name_en').notNull(),
  nameBn: text('name_bn'),
  address: text('address'),
  bin: text('bin'),
  isPrincipal: boolean('is_principal').notNull().default(false),
  status: text('status').notNull().default('ACTIVE'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const parties = pgTable('parties', {
  id: uuid('id').primaryKey().defaultRandom(),
  companyId: uuid('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'restrict' }),
  code: text('code').notNull(),
  nameEn: text('name_en').notNull(),
  nameBn: text('name_bn'),
  type: text('type').notNull(),
  bin: text('bin'),
  tin: text('tin'),
  addressEn: text('address_en'),
  addressBn: text('address_bn'),
  phone: text('phone'),
  email: text('email'),
  creditDays: integer('credit_days').notNull().default(0),
  creditLimitPoisha: bigint('credit_limit_poisha', { mode: 'bigint' }).notNull().default(0n),
  isWithholdingBuyer: boolean('is_withholding_buyer').notNull().default(false),
  isGovernment: boolean('is_government').notNull().default(false),
  psrVerified: boolean('psr_verified').notNull().default(false),
  psrAssessmentYear: text('psr_assessment_year'),
  psrAcknowledgmentNo: text('psr_acknowledgment_no'),
  status: text('status').notNull().default('ACTIVE'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const partyOpeningItems = pgTable('party_opening_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  companyId: uuid('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'restrict' }),
  partyId: uuid('party_id').notNull(),
  documentType: text('document_type').notNull(),
  documentNo: text('document_no').notNull(),
  dueDate: date('due_date').notNull(),
  amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull(),
  basePoisha: bigint('base_poisha', { mode: 'bigint' }),
  memo: text('memo'),
  status: text('status').notNull().default('OPEN'),
  cancelReason: text('cancel_reason'),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true, mode: 'date' }),
  cancelledBy: uuid('cancelled_by').references(() => users.id, { onDelete: 'restrict' }),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const warehouses = pgTable('warehouses', {
  id: uuid('id').primaryKey().defaultRandom(),
  companyId: uuid('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'restrict' }),
  branchId: uuid('branch_id'),
  code: text('code').notNull(),
  nameEn: text('name_en').notNull(),
  nameBn: text('name_bn'),
  address: text('address'),
  status: text('status').notNull().default('ACTIVE'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const items = pgTable('items', {
  id: uuid('id').primaryKey().defaultRandom(),
  companyId: uuid('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'restrict' }),
  sku: text('sku').notNull(),
  hsCode: text('hs_code'),
  nameEn: text('name_en').notNull(),
  nameBn: text('name_bn'),
  unit: text('unit').notNull(),
  unitBn: text('unit_bn'),
  isStockItem: boolean('is_stock_item').notNull().default(true),
  defaultTaxCategory: text('default_tax_category').notNull().default('STANDARD_15'),
  inventoryAccountId: uuid('inventory_account_id'),
  expenseAccountId: uuid('expense_account_id'),
  reorderLevelQty: numeric('reorder_level_qty', { precision: 18, scale: 4 }).notNull().default('0'),
  status: text('status').notNull().default('ACTIVE'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const stockMovements = pgTable(
  'stock_movements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    commandId: uuid('command_id').notNull(),
    movementNo: integer('movement_no').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    movementType: text('movement_type').notNull(),
    movementDate: date('movement_date').notNull(),
    itemId: uuid('item_id').notNull(),
    warehouseId: uuid('warehouse_id').notNull(),
    quantity: numeric('quantity', { precision: 18, scale: 4 }).notNull(),
    unitCostPoisha: bigint('unit_cost_poisha', { mode: 'bigint' }).notNull(),
    valuePoisha: bigint('value_poisha', { mode: 'bigint' }).notNull(),
    balanceAfterQuantity: numeric('balance_after_quantity', { precision: 18, scale: 4 }).notNull(),
    balanceAfterValuePoisha: bigint('balance_after_value_poisha', { mode: 'bigint' }).notNull(),
    sourceType: text('source_type').notNull(),
    sourceRef: text('source_ref'),
    sourceDocId: uuid('source_doc_id'),
    journalId: uuid('journal_id').references(() => journals.id, { onDelete: 'restrict' }),
    reversalOfMovementId: uuid('reversal_of_movement_id'),
    reversalReason: text('reversal_reason'),
    negativeStockOverride: boolean('negative_stock_override').notNull().default(false),
    overrideReason: text('override_reason'),
    batchNo: text('batch_no'),
    expiryDate: date('expiry_date'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    index('stock_movements_company_item_wh_date_idx').on(
      t.companyId,
      t.itemId,
      t.warehouseId,
      t.movementDate,
      t.createdAt,
    ),
  ],
);

export const stockBalances = pgTable(
  'stock_balances',
  {
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    itemId: uuid('item_id').notNull(),
    warehouseId: uuid('warehouse_id').notNull(),
    quantity: numeric('quantity', { precision: 18, scale: 4 }).notNull().default('0'),
    valuePoisha: bigint('value_poisha', { mode: 'bigint' }).notNull().default(0n),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.companyId, table.itemId, table.warehouseId] })],
);

export const salesDocuments = pgTable(
  'sales_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id'),
    docType: text('doc_type').notNull(),
    status: text('status').notNull().default('DRAFT'),
    documentNo: text('document_no'),
    statutorySerial: text('statutory_serial'),
    statutorySeries: text('statutory_series'),
    partyId: uuid('party_id').notNull(),
    originalDocumentId: uuid('original_document_id'),
    originalDocumentNo: text('original_document_no'),
    convertedToInvoiceId: uuid('converted_to_invoice_id'),
    creditLimitOverride: boolean('credit_limit_override').notNull().default(false),
    creditLimitOverrideReason: text('credit_limit_override_reason'),
    paidAmountPoisha: bigint('paid_amount_poisha', { mode: 'bigint' }).notNull().default(0n),
    docDate: date('doc_date').notNull(),
    dueDate: date('due_date').notNull(),
    paymentTermsDays: integer('payment_terms_days').notNull().default(0),
    currency: text('currency').notNull().default('BDT'),
    narrationEn: text('narration_en').notNull(),
    narrationBn: text('narration_bn'),
    creditReason: text('credit_reason'),
    attachmentReference: text('attachment_reference'),
    subtotalPoisha: bigint('subtotal_poisha', { mode: 'bigint' }).notNull().default(0n),
    discountPoisha: bigint('discount_poisha', { mode: 'bigint' }).notNull().default(0n),
    vatPoisha: bigint('vat_poisha', { mode: 'bigint' }).notNull().default(0n),
    totalSdPoisha: bigint('total_sd_poisha', { mode: 'bigint' }).notNull().default(0n),
    grossPoisha: bigint('gross_poisha', { mode: 'bigint' }).notNull().default(0n),
    taxPackVersion: text('tax_pack_version'),
    taxDecisionState: text('tax_decision_state'),
    taxSnapshotJson: jsonb('tax_snapshot_json').$type<Record<string, unknown>>().notNull().default({}),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'restrict' }),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'date' }),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'restrict' }),
    postedAt: timestamp('posted_at', { withTimezone: true, mode: 'date' }),
    postedBy: uuid('posted_by').references(() => users.id, { onDelete: 'restrict' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true, mode: 'date' }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'restrict' }),
    reversalJournalId: uuid('reversal_journal_id'),
    postingIdempotencyKey: text('posting_idempotency_key'),
    createIdempotencyKey: text('create_idempotency_key'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('sales_documents_company_id_unique').on(table.companyId, table.id),
    index('sales_documents_company_date_idx').on(table.companyId, table.docDate),
    index('sales_documents_company_party_idx').on(table.companyId, table.partyId),
  ],
);

export const salesDocumentLines = pgTable(
  'sales_document_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => salesDocuments.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    itemId: uuid('item_id'),
    descriptionEn: text('description_en').notNull(),
    descriptionBn: text('description_bn'),
    quantity: numeric('quantity', { precision: 18, scale: 4 }).notNull(),
    unit: text('unit').notNull(),
    unitPricePoisha: bigint('unit_price_poisha', { mode: 'bigint' }).notNull(),
    discountPoisha: bigint('discount_poisha', { mode: 'bigint' }).notNull().default(0n),
    taxCategory: text('tax_category').notNull(),
    revenueAccountId: uuid('revenue_account_id').notNull(),
    warehouseId: uuid('warehouse_id'),
    originalLineId: uuid('original_line_id'),
    stockMovementId: uuid('stock_movement_id'),
    lineBasePoisha: bigint('line_base_poisha', { mode: 'bigint' }).notNull(),
    vatPoisha: bigint('vat_poisha', { mode: 'bigint' }).notNull(),
    sdRateBps: integer('sd_rate_bps').notNull().default(0),
    sdPoisha: bigint('sd_poisha', { mode: 'bigint' }).notNull().default(0n),
    grossPoisha: bigint('gross_poisha', { mode: 'bigint' }).notNull(),
    taxRateBps: integer('tax_rate_bps').notNull(),
    taxRuleId: text('tax_rule_id'),
    taxDecisionState: text('tax_decision_state').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('sales_document_lines_company_id_unique').on(table.companyId, table.id),
    unique('sales_document_lines_document_line_unique').on(table.companyId, table.documentId, table.lineNo),
    index('sales_document_lines_company_document_idx').on(table.companyId, table.documentId),
  ],
);

export const salesDocumentTaxes = pgTable(
  'sales_document_taxes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => salesDocuments.id, { onDelete: 'restrict' }),
    lineId: uuid('line_id')
      .notNull()
      .references(() => salesDocumentLines.id, { onDelete: 'restrict' }),
    taxType: text('tax_type').notNull().default('VAT'),
    taxCategory: text('tax_category').notNull(),
    rateBps: integer('rate_bps').notNull(),
    basePoisha: bigint('base_poisha', { mode: 'bigint' }).notNull(),
    amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull(),
    ruleId: text('rule_id'),
    rulePackVersion: text('rule_pack_version').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [index('sales_document_taxes_company_document_idx').on(table.companyId, table.documentId)],
);

export const salesTaxDecisions = pgTable(
  'sales_tax_decisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => salesDocuments.id, { onDelete: 'restrict' }),
    rulePackVersion: text('rule_pack_version').notNull(),
    rulePackStatus: text('rule_pack_status').notNull(),
    decisionState: text('decision_state').notNull(),
    traceId: text('trace_id').notNull(),
    inputJson: jsonb('input_json').$type<Record<string, unknown>>().notNull(),
    decisionJson: jsonb('decision_json').$type<Record<string, unknown>>().notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [unique('sales_tax_decisions_document_unique').on(table.companyId, table.documentId)],
);

export const salesDocumentEvents = pgTable(
  'sales_document_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => salesDocuments.id, { onDelete: 'restrict' }),
    action: text('action').notNull(),
    fromStatus: text('from_status'),
    toStatus: text('to_status'),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'restrict' }),
    reason: text('reason'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [index('sales_document_events_company_document_idx').on(table.companyId, table.documentId)],
);

export const salesReceipts = pgTable(
  'sales_receipts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id'),
    status: text('status').notNull().default('POSTED'),
    receiptNumber: text('receipt_number').notNull(),
    receiptDate: date('receipt_date').notNull(),
    partyId: uuid('party_id').notNull(),
    bankAccountId: uuid('bank_account_id').notNull(),
    amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull(),
    writeOffPoisha: bigint('write_off_poisha', { mode: 'bigint' }).notNull().default(0n),
    writeOffAccountId: uuid('write_off_account_id'),
    tdsDeductedPoisha: bigint('tds_deducted_poisha', { mode: 'bigint' }).notNull().default(0n),
    vdsDeductedPoisha: bigint('vds_deducted_poisha', { mode: 'bigint' }).notNull().default(0n),
    aitCertificateNo: text('ait_certificate_no'),
    aitCertificateDate: date('ait_certificate_date'),
    reference: text('reference'),
    attachmentReference: text('attachment_reference'),
    narrationEn: text('narration_en'),
    narrationBn: text('narration_bn'),
    journalId: uuid('journal_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    idempotencyRequestHash: text('idempotency_request_hash'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true, mode: 'date' }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'restrict' }),
    reversalJournalId: uuid('reversal_journal_id'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('sales_receipts_company_id_unique').on(table.companyId, table.id),
    unique('sales_receipts_number_unique').on(table.companyId, table.receiptNumber),
    unique('sales_receipts_idempotency_unique').on(table.companyId, table.idempotencyKey),
    foreignKey({
      name: 'sales_receipts_write_off_account_fk',
      columns: [table.companyId, table.writeOffAccountId],
      foreignColumns: [accounts.companyId, accounts.id],
    }).onDelete('restrict'),
    index('sales_receipts_company_date_idx').on(table.companyId, table.receiptDate),
  ],
);

export const salesReceiptAllocations = pgTable(
  'sales_receipt_allocations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    receiptId: uuid('receipt_id')
      .notNull()
      .references(() => salesReceipts.id, { onDelete: 'restrict' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => salesDocuments.id, { onDelete: 'restrict' }),
    allocationDate: date('allocation_date').notNull(),
    amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull().default(0n),
    writeOffPoisha: bigint('write_off_poisha', { mode: 'bigint' }).notNull().default(0n),
    idempotencyKey: text('idempotency_key'),
    idempotencyRequestHash: text('idempotency_request_hash'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('sales_receipt_allocations_company_idempotency_doc_unique')
      .on(table.companyId, table.idempotencyKey, table.documentId)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    index('sales_receipt_allocations_company_receipt_idx').on(table.companyId, table.receiptId),
    index('sales_receipt_allocations_company_document_idx').on(table.companyId, table.documentId),
    index('sales_receipt_allocations_company_doc_date_idx').on(table.companyId, table.documentId, table.allocationDate),
  ],
);

export const purchaseDocuments = pgTable(
  'purchase_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id'),
    docType: text('doc_type').notNull(),
    status: text('status').notNull().default('DRAFT'),
    documentNo: text('document_no'),
    supplierInvoiceNo: text('supplier_invoice_no').notNull(),
    supplierInvoiceDate: date('supplier_invoice_date').notNull(),
    supplierMushak63Serial: text('supplier_mushak63_serial'),
    supplierMushak63Date: date('supplier_mushak63_date'),
    reverseChargeChallanReference: text('reverse_charge_challan_reference'),
    attachmentReference: text('attachment_reference'),
    partyId: uuid('party_id').notNull(),
    docDate: date('doc_date').notNull(),
    dueDate: date('due_date').notNull(),
    paymentTermsDays: integer('payment_terms_days').notNull().default(0),
    currency: text('currency').notNull().default('BDT'),
    narrationEn: text('narration_en').notNull(),
    narrationBn: text('narration_bn'),
    paymentMethod: text('payment_method').notNull().default('BANK'),
    supplierBin: text('supplier_bin'),
    supplierTin: text('supplier_tin'),
    supplierTinMissing: boolean('supplier_tin_missing').notNull().default(false),
    vdsApplicable: boolean('vds_applicable').notNull().default(false),
    tdsNature: text('tds_nature').notNull().default('NONE'),
    withholdingEntity: boolean('withholding_entity').notNull().default(false),
    subtotalPoisha: bigint('subtotal_poisha', { mode: 'bigint' }).notNull().default(0n),
    discountPoisha: bigint('discount_poisha', { mode: 'bigint' }).notNull().default(0n),
    vatPoisha: bigint('vat_poisha', { mode: 'bigint' }).notNull().default(0n),
    supplierVatPoisha: bigint('supplier_vat_poisha', { mode: 'bigint' }).notNull().default(0n),
    reverseChargeVatPoisha: bigint('reverse_charge_vat_poisha', { mode: 'bigint' }).notNull().default(0n),
    vatClaimablePoisha: bigint('vat_claimable_poisha', { mode: 'bigint' }).notNull().default(0n),
    vatDisallowedPoisha: bigint('vat_disallowed_poisha', { mode: 'bigint' }).notNull().default(0n),
    costPoisha: bigint('cost_poisha', { mode: 'bigint' }).notNull().default(0n),
    grossPoisha: bigint('gross_poisha', { mode: 'bigint' }).notNull().default(0n),
    vdsPoisha: bigint('vds_poisha', { mode: 'bigint' }).notNull().default(0n),
    tdsPoisha: bigint('tds_poisha', { mode: 'bigint' }).notNull().default(0n),
    netPayablePoisha: bigint('net_payable_poisha', { mode: 'bigint' }).notNull().default(0n),
    taxPackVersion: text('tax_pack_version'),
    taxDecisionState: text('tax_decision_state'),
    taxSnapshotJson: jsonb('tax_snapshot_json').$type<Record<string, unknown>>().notNull().default({}),
    originalDocumentId: uuid('original_document_id'),
    mushak68Number: text('mushak_68_number'),
    debitReason: text('debit_reason'),
    poId: uuid('po_id'),
    grnId: uuid('grn_id'),
    customHouseCode: text('custom_house_code'),
    boeNumber: text('boe_number'),
    boeDate: date('boe_date'),
    assessableValuePoisha: bigint('assessable_value_poisha', { mode: 'bigint' }).notNull().default(0n),
    cdPoisha: bigint('cd_poisha', { mode: 'bigint' }).notNull().default(0n),
    rdPoisha: bigint('rd_poisha', { mode: 'bigint' }).notNull().default(0n),
    sdPoisha: bigint('sd_poisha', { mode: 'bigint' }).notNull().default(0n),
    importVatPoisha: bigint('import_vat_poisha', { mode: 'bigint' }).notNull().default(0n),
    aitImportPoisha: bigint('ait_import_poisha', { mode: 'bigint' }).notNull().default(0n),
    atImportPoisha: bigint('at_import_poisha', { mode: 'bigint' }).notNull().default(0n),
    paidAmountPoisha: bigint('paid_amount_poisha', { mode: 'bigint' }).notNull().default(0n),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'restrict' }),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'date' }),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'restrict' }),
    postedAt: timestamp('posted_at', { withTimezone: true, mode: 'date' }),
    postedBy: uuid('posted_by').references(() => users.id, { onDelete: 'restrict' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true, mode: 'date' }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'restrict' }),
    reversalJournalId: uuid('reversal_journal_id'),
    postingIdempotencyKey: text('posting_idempotency_key'),
    createIdempotencyKey: text('create_idempotency_key'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('purchase_documents_company_id_unique').on(table.companyId, table.id),
    index('purchase_documents_company_date_idx').on(table.companyId, table.docDate),
    index('purchase_documents_company_party_idx').on(table.companyId, table.partyId),
  ],
);

export const purchaseDocumentLines = pgTable(
  'purchase_document_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => purchaseDocuments.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    itemId: uuid('item_id'),
    descriptionEn: text('description_en').notNull(),
    descriptionBn: text('description_bn'),
    quantity: numeric('quantity', { precision: 18, scale: 4 }).notNull(),
    unit: text('unit').notNull(),
    unitPricePoisha: bigint('unit_price_poisha', { mode: 'bigint' }).notNull(),
    discountPoisha: bigint('discount_poisha', { mode: 'bigint' }).notNull().default(0n),
    taxCategory: text('tax_category').notNull(),
    accountId: uuid('account_id').notNull(),
    warehouseId: uuid('warehouse_id'),
    stockMovementId: uuid('stock_movement_id'),
    lineBasePoisha: bigint('line_base_poisha', { mode: 'bigint' }).notNull(),
    vatPoisha: bigint('vat_poisha', { mode: 'bigint' }).notNull(),
    vatClaimablePoisha: bigint('vat_claimable_poisha', { mode: 'bigint' }).notNull(),
    vatDisallowedPoisha: bigint('vat_disallowed_poisha', { mode: 'bigint' }).notNull(),
    nonRebatableVatPoisha: bigint('non_rebatable_vat_poisha', { mode: 'bigint' }).notNull().default(0n),
    costPoisha: bigint('cost_poisha', { mode: 'bigint' }).notNull(),
    supplierPayablePoisha: bigint('supplier_payable_poisha', { mode: 'bigint' }).notNull(),
    taxRateBps: integer('tax_rate_bps').notNull(),
    vdsRateBps: integer('vds_rate_bps').notNull().default(0),
    taxRuleId: text('tax_rule_id'),
    taxDecisionState: text('tax_decision_state').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('purchase_document_lines_company_id_unique').on(table.companyId, table.id),
    unique('purchase_document_lines_document_line_unique').on(table.companyId, table.documentId, table.lineNo),
    index('purchase_document_lines_company_document_idx').on(table.companyId, table.documentId),
  ],
);

export const purchaseDocumentTaxes = pgTable('purchase_document_taxes', {
  id: uuid('id').primaryKey().defaultRandom(),
  companyId: uuid('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'restrict' }),
  documentId: uuid('document_id')
    .notNull()
    .references(() => purchaseDocuments.id, { onDelete: 'restrict' }),
  lineId: uuid('line_id'),
  taxType: text('tax_type').notNull(),
  taxCategory: text('tax_category').notNull(),
  rateBps: integer('rate_bps').notNull(),
  basePoisha: bigint('base_poisha', { mode: 'bigint' }).notNull(),
  amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull(),
  claimablePoisha: bigint('claimable_poisha', { mode: 'bigint' }).notNull().default(0n),
  disallowedPoisha: bigint('disallowed_poisha', { mode: 'bigint' }).notNull().default(0n),
  psrPenaltyApplied: boolean('psr_penalty_applied').notNull().default(false),
  baseRateBps: integer('base_rate_bps'),
  ruleId: text('rule_id'),
  rulePackVersion: text('rule_pack_version').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const purchaseTaxDecisions = pgTable('purchase_tax_decisions', {
  id: uuid('id').primaryKey().defaultRandom(),
  companyId: uuid('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'restrict' }),
  documentId: uuid('document_id')
    .notNull()
    .references(() => purchaseDocuments.id, { onDelete: 'restrict' }),
  rulePackVersion: text('rule_pack_version').notNull(),
  rulePackStatus: text('rule_pack_status').notNull(),
  decisionState: text('decision_state').notNull(),
  traceId: text('trace_id').notNull(),
  inputJson: jsonb('input_json').$type<Record<string, unknown>>().notNull(),
  decisionJson: jsonb('decision_json').$type<Record<string, unknown>>().notNull(),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const purchaseDocumentEvents = pgTable('purchase_document_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  companyId: uuid('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'restrict' }),
  documentId: uuid('document_id')
    .notNull()
    .references(() => purchaseDocuments.id, { onDelete: 'restrict' }),
  action: text('action').notNull(),
  fromStatus: text('from_status'),
  toStatus: text('to_status'),
  actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'restrict' }),
  reason: text('reason'),
  metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const purchasePayments = pgTable(
  'purchase_payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id'),
    status: text('status').notNull().default('POSTED'),
    paymentNumber: text('payment_number').notNull(),
    paymentDate: date('payment_date').notNull(),
    partyId: uuid('party_id').notNull(),
    bankAccountId: uuid('bank_account_id').notNull(),
    amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull(),
    vdsPoisha: bigint('vds_poisha', { mode: 'bigint' }).notNull().default(0n),
    tdsPoisha: bigint('tds_poisha', { mode: 'bigint' }).notNull().default(0n),
    allocatedPoisha: bigint('allocated_poisha', { mode: 'bigint' }).notNull(),
    reference: text('reference'),
    attachmentReference: text('attachment_reference'),
    narrationEn: text('narration_en'),
    narrationBn: text('narration_bn'),
    journalId: uuid('journal_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    idempotencyRequestHash: text('idempotency_request_hash'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'restrict' }),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'date' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true, mode: 'date' }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'restrict' }),
    reversalJournalId: uuid('reversal_journal_id'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('purchase_payments_company_id_unique').on(table.companyId, table.id),
    unique('purchase_payments_number_unique').on(table.companyId, table.paymentNumber),
    unique('purchase_payments_idempotency_unique').on(table.companyId, table.idempotencyKey),
    index('purchase_payments_company_date_idx').on(table.companyId, table.paymentDate),
  ],
);

export const purchasePaymentAllocations = pgTable('purchase_payment_allocations', {
  id: uuid('id').primaryKey().defaultRandom(),
  companyId: uuid('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'restrict' }),
  paymentId: uuid('payment_id')
    .notNull()
    .references(() => purchasePayments.id, { onDelete: 'restrict' }),
  documentId: uuid('document_id')
    .notNull()
    .references(() => purchaseDocuments.id, { onDelete: 'restrict' }),
  amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull(),
  basePoisha: bigint('base_poisha', { mode: 'bigint' }).notNull(),
  vdsPoisha: bigint('vds_poisha', { mode: 'bigint' }).notNull().default(0n),
  tdsPoisha: bigint('tds_poisha', { mode: 'bigint' }).notNull().default(0n),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const purchaseWithholdingLiabilities = pgTable('purchase_withholding_liabilities', {
  id: uuid('id').primaryKey().defaultRandom(),
  companyId: uuid('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'restrict' }),
  sourceType: text('source_type').notNull(),
  billId: uuid('bill_id'),
  paymentId: uuid('payment_id'),
  allocationId: uuid('allocation_id'),
  partyId: uuid('party_id').notNull(),
  taxType: text('tax_type').notNull(),
  taxPeriod: text('tax_period').notNull(),
  basePoisha: bigint('base_poisha', { mode: 'bigint' }).notNull(),
  rateBps: integer('rate_bps').notNull(),
  amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull(),
  status: text('status').notNull().default('PENDING'),
  journalId: uuid('journal_id').notNull(),
  economicCode: text('economic_code'),
  challanId: uuid('challan_id'),
  depositedAt: timestamp('deposited_at', { withTimezone: true, mode: 'date' }),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  reversedAt: timestamp('reversed_at', { withTimezone: true, mode: 'date' }),
  reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const purchasePaymentApprovalRequests = pgTable(
  'purchase_payment_approval_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    status: text('status').notNull().default('PENDING'),
    requestJson: jsonb('request_json').notNull(),
    cashPoisha: bigint('cash_poisha', { mode: 'bigint' }).notNull(),
    vdsPoisha: bigint('vds_poisha', { mode: 'bigint' }).notNull().default(0n),
    tdsPoisha: bigint('tds_poisha', { mode: 'bigint' }).notNull().default(0n),
    allocatedPoisha: bigint('allocated_poisha', { mode: 'bigint' }).notNull().default(0n),
    requestedBy: uuid('requested_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    requestedAt: timestamp('requested_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'restrict' }),
    decidedAt: timestamp('decided_at', { withTimezone: true, mode: 'date' }),
    decisionReason: text('decision_reason'),
    paymentId: uuid('payment_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    idempotencyRequestHash: text('idempotency_request_hash'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('purchase_payment_approval_requests_company_unique').on(table.companyId, table.id),
    unique('purchase_payment_approval_requests_idempotency_unique').on(table.companyId, table.idempotencyKey),
  ],
);

export const treasuryChallans = pgTable(
  'treasury_challans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    challanNumber: text('challan_number').notNull(),
    status: text('status').notNull().default('POSTED'),
    depositDate: date('deposit_date').notNull(),
    bankAccountId: uuid('bank_account_id').notNull(),
    bankBranch: text('bank_branch').notNull(),
    depositReference: text('deposit_reference').notNull(),
    evidenceReference: text('evidence_reference').notNull(),
    totalPoisha: bigint('total_poisha', { mode: 'bigint' }).notNull(),
    journalId: uuid('journal_id').notNull(),
    reversalJournalId: uuid('reversal_journal_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    reversedAt: timestamp('reversed_at', { withTimezone: true, mode: 'date' }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'restrict' }),
  },
  (table) => [
    unique('treasury_challans_company_unique').on(table.companyId, table.id),
    unique('treasury_challans_number_unique').on(table.companyId, table.challanNumber),
    unique('treasury_challans_idempotency_unique').on(table.companyId, table.idempotencyKey),
  ],
);

export const treasuryChallanItems = pgTable(
  'treasury_challan_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    challanId: uuid('challan_id')
      .notNull()
      .references(() => treasuryChallans.id, { onDelete: 'restrict' }),
    liabilityId: uuid('liability_id')
      .notNull()
      .references(() => purchaseWithholdingLiabilities.id, { onDelete: 'restrict' }),
    taxType: text('tax_type').notNull(),
    amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull(),
    economicCode: text('economic_code').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('treasury_challan_items_company_unique').on(table.companyId, table.id),
    unique('treasury_challan_items_batch_unique').on(table.companyId, table.challanId, table.liabilityId),
  ],
);

export const treasuryCertificates = pgTable(
  'treasury_certificates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    certificateType: text('certificate_type').notNull(),
    certificateNumber: text('certificate_number').notNull(),
    direction: text('direction').notNull().default('ISSUED'),
    partyId: uuid('party_id').notNull(),
    originalDocumentId: uuid('original_document_id'),
    paymentId: uuid('payment_id'),
    liabilityId: uuid('liability_id'),
    challanId: uuid('challan_id'),
    certificateDate: date('certificate_date').notNull(),
    basePoisha: bigint('base_poisha', { mode: 'bigint' }).notNull(),
    taxPoisha: bigint('tax_poisha', { mode: 'bigint' }).notNull(),
    status: text('status').notNull().default('DRAFT'),
    evidenceReference: text('evidence_reference'),
    cancellationReason: text('cancellation_reason'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true, mode: 'date' }),
    cancelledBy: uuid('cancelled_by').references(() => users.id, { onDelete: 'restrict' }),
    reissuedFromId: uuid('reissued_from_id'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('treasury_certificates_company_unique').on(table.companyId, table.id),
    unique('treasury_certificates_number_unique').on(table.companyId, table.certificateNumber),
  ],
);

// ---------------------------------------------------------------------------------------------
// Phase 10 banking, MFS and reconciliation. SQL migrations remain authoritative for the triggers,
// composite tenant foreign keys and append-only rules; these bindings mirror the column shape.
// ---------------------------------------------------------------------------------------------

export const bankStatements = pgTable(
  'bank_statements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    bankAccountId: uuid('bank_account_id').notNull(),
    status: text('status').notNull().default('IMPORTED'),
    sourceFileName: text('source_file_name').notNull(),
    sourceMimeType: text('source_mime_type').notNull(),
    sourceFileHash: text('source_file_hash').notNull(),
    sourceContent: text('source_content').notNull(),
    mappingJson: jsonb('mapping_json').$type<Record<string, string>>().notNull().default({}),
    rowCount: integer('row_count').notNull().default(0),
    validCount: integer('valid_count').notNull().default(0),
    errorCount: integer('error_count').notNull().default(0),
    duplicateCount: integer('duplicate_count').notNull().default(0),
    errorRowsJson: jsonb('error_rows_json').$type<unknown[]>().notNull().default([]),
    idempotencyKey: text('idempotency_key').notNull(),
    importedBy: uuid('imported_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    importedAt: timestamp('imported_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('bank_statements_company_id_unique').on(table.companyId, table.id),
    unique('bank_statements_company_account_id_unique').on(table.companyId, table.id, table.bankAccountId),
    unique('bank_statements_company_file_unique').on(table.companyId, table.bankAccountId, table.sourceFileHash),
    unique('bank_statements_company_idempotency_unique').on(table.companyId, table.idempotencyKey),
    index('bank_statements_company_account_idx').on(table.companyId, table.bankAccountId, table.importedAt),
  ],
);

export const bankStatementLines = pgTable(
  'bank_statement_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    statementId: uuid('statement_id'),
    bankAccountId: uuid('bank_account_id').notNull(),
    lineNo: integer('line_no').notNull(),
    valueDate: date('value_date').notNull(),
    description: text('description').notNull(),
    reference: text('reference'),
    debitPoisha: bigint('debit_poisha', { mode: 'bigint' }).notNull().default(0n),
    creditPoisha: bigint('credit_poisha', { mode: 'bigint' }).notNull().default(0n),
    balancePoisha: bigint('balance_poisha', { mode: 'bigint' }),
    status: text('status').notNull().default('UNMATCHED'),
    fingerprint: text('fingerprint').notNull(),
    matchScore: integer('match_score'),
    matchReason: text('match_reason'),
    matchedJournalId: uuid('matched_journal_id'),
    exceptionOwnerId: uuid('exception_owner_id').references(() => users.id, { onDelete: 'restrict' }),
    exceptionNote: text('exception_note'),
    excludedReason: text('excluded_reason'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('bank_statement_lines_company_id_unique').on(table.companyId, table.id),
    unique('bank_statement_lines_statement_line_unique').on(table.companyId, table.statementId, table.lineNo),
    unique('bank_statement_lines_fingerprint_unique').on(table.companyId, table.bankAccountId, table.fingerprint),
    index('bank_statement_lines_company_account_date_idx').on(
      table.companyId,
      table.bankAccountId,
      table.valueDate,
      table.lineNo,
    ),
    index('bank_statement_lines_company_status_idx').on(table.companyId, table.bankAccountId, table.status),
  ],
);

export const bankStatementLineMatches = pgTable(
  'bank_statement_line_matches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    bankAccountId: uuid('bank_account_id').notNull(),
    statementLineId: uuid('statement_line_id').notNull(),
    journalId: uuid('journal_id').notNull(),
    journalLineId: uuid('journal_line_id').notNull(),
    amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull(),
    matchType: text('match_type').notNull(),
    matchScore: integer('match_score').notNull(),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('ACTIVE'),
    matchedBy: uuid('matched_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    matchedAt: timestamp('matched_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    reversedAt: timestamp('reversed_at', { withTimezone: true, mode: 'date' }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'restrict' }),
    reversalReason: text('reversal_reason'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('bank_statement_line_matches_company_id_unique').on(table.companyId, table.id),
    index('bank_statement_line_matches_line_idx').on(table.companyId, table.statementLineId, table.status),
    index('bank_statement_line_matches_journal_line_idx').on(table.companyId, table.journalLineId, table.status),
  ],
);

export const bankGlRequests = pgTable(
  'bank_gl_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    bankAccountId: uuid('bank_account_id').notNull(),
    statementLineId: uuid('statement_line_id').notNull(),
    status: text('status').notNull().default('DRAFT'),
    amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull(),
    taxPoisha: bigint('tax_poisha', { mode: 'bigint' }).notNull().default(0n),
    primaryAccountId: uuid('primary_account_id').notNull(),
    taxAccountId: uuid('tax_account_id'),
    partyId: uuid('party_id'),
    reason: text('reason').notNull(),
    evidenceReference: text('evidence_reference'),
    journalId: uuid('journal_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    submittedAt: timestamp('submitted_at', { withTimezone: true, mode: 'date' }),
    submittedBy: uuid('submitted_by').references(() => users.id, { onDelete: 'restrict' }),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'date' }),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'restrict' }),
    postedAt: timestamp('posted_at', { withTimezone: true, mode: 'date' }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true, mode: 'date' }),
    cancelledBy: uuid('cancelled_by').references(() => users.id, { onDelete: 'restrict' }),
    cancellationReason: text('cancellation_reason'),
    reversalJournalId: uuid('reversal_journal_id'),
    reversedAt: timestamp('reversed_at', { withTimezone: true, mode: 'date' }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'restrict' }),
    reversalReason: text('reversal_reason'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('bank_gl_requests_company_id_unique').on(table.companyId, table.id),
    unique('bank_gl_requests_company_idempotency_unique').on(table.companyId, table.idempotencyKey),
    index('bank_gl_requests_company_status_idx').on(table.companyId, table.status, table.createdAt),
    index('bank_gl_requests_company_line_idx').on(table.companyId, table.statementLineId),
  ],
);

export const bankFeeRules = pgTable(
  'bank_fee_rules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    bankAccountId: uuid('bank_account_id').notNull(),
    status: text('status').notNull().default('ACTIVE'),
    rateBps: integer('rate_bps').notNull().default(0),
    fixedPoisha: bigint('fixed_poisha', { mode: 'bigint' }).notNull().default(0n),
    feeAccountId: uuid('fee_account_id').notNull(),
    policyReference: text('policy_reference').notNull(),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('bank_fee_rules_company_id_unique').on(table.companyId, table.id),
    index('bank_fee_rules_company_account_idx').on(table.companyId, table.bankAccountId, table.effectiveFrom),
  ],
);

export const bankFeePostings = pgTable(
  'bank_fee_postings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    bankAccountId: uuid('bank_account_id').notNull(),
    statementLineId: uuid('statement_line_id').notNull(),
    feeRuleId: uuid('fee_rule_id'),
    feeAccountId: uuid('fee_account_id').notNull(),
    computedPoisha: bigint('computed_poisha', { mode: 'bigint' }),
    amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull(),
    overrideReason: text('override_reason'),
    evidenceReference: text('evidence_reference'),
    basisJson: jsonb('basis_json').$type<Record<string, unknown>>().notNull().default({}),
    journalId: uuid('journal_id').notNull(),
    status: text('status').notNull().default('POSTED'),
    reversalJournalId: uuid('reversal_journal_id'),
    reversedAt: timestamp('reversed_at', { withTimezone: true, mode: 'date' }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'restrict' }),
    reversalReason: text('reversal_reason'),
    idempotencyKey: text('idempotency_key').notNull(),
    postedBy: uuid('posted_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    postedAt: timestamp('posted_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('bank_fee_postings_company_id_unique').on(table.companyId, table.id),
    uniqueIndex('bank_fee_postings_one_posted_per_line')
      .on(table.companyId, table.statementLineId)
      .where(sql`status = 'POSTED'`),
    unique('bank_fee_postings_company_idempotency_unique').on(table.companyId, table.idempotencyKey),
    index('bank_fee_postings_company_account_idx').on(table.companyId, table.bankAccountId, table.postedAt),
  ],
);

export const bankTransfers = pgTable(
  'bank_transfers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    transferNumber: text('transfer_number').notNull(),
    fromBankAccountId: uuid('from_bank_account_id').notNull(),
    toBankAccountId: uuid('to_bank_account_id').notNull(),
    transferDate: date('transfer_date').notNull(),
    amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull(),
    reference: text('reference').notNull(),
    narration: text('narration'),
    status: text('status').notNull().default('POSTED'),
    journalId: uuid('journal_id').notNull(),
    reversalJournalId: uuid('reversal_journal_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true, mode: 'date' }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('bank_transfers_company_id_unique').on(table.companyId, table.id),
    unique('bank_transfers_number_unique').on(table.companyId, table.transferNumber),
    unique('bank_transfers_idempotency_unique').on(table.companyId, table.idempotencyKey),
    index('bank_transfers_company_date_idx').on(table.companyId, table.transferDate, table.createdAt),
  ],
);

export const bankReconciliations = pgTable(
  'bank_reconciliations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    bankAccountId: uuid('bank_account_id').notNull(),
    periodId: uuid('period_id').notNull(),
    status: text('status').notNull().default('DRAFT'),
    assuranceLevel: text('assurance_level').notNull().default('UNPROVED'),
    closingBalanceSource: text('closing_balance_source').notNull().default('NONE'),
    confirmedClosingBalancePoisha: bigint('confirmed_closing_balance_poisha', { mode: 'bigint' }),
    statementEvidenceReference: text('statement_evidence_reference'),
    snapshotJson: jsonb('snapshot_json').$type<Record<string, unknown>>().notNull().default({}),
    differencePoisha: bigint('difference_poisha', { mode: 'bigint' }).notNull().default(0n),
    preparedBy: uuid('prepared_by').references(() => users.id, { onDelete: 'restrict' }),
    preparedAt: timestamp('prepared_at', { withTimezone: true, mode: 'date' }),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'restrict' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true, mode: 'date' }),
    reviewNote: text('review_note'),
    evidenceReference: text('evidence_reference'),
    lockedAt: timestamp('locked_at', { withTimezone: true, mode: 'date' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('bank_reconciliations_company_id_unique').on(table.companyId, table.id),
    unique('bank_reconciliations_account_period_unique').on(table.companyId, table.bankAccountId, table.periodId),
    index('bank_reconciliations_company_period_idx').on(table.companyId, table.periodId, table.status),
  ],
);

export const closeRuns = pgTable(
  'close_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    periodId: uuid('period_id').notNull(),
    status: text('status').notNull().default('DRAFT'),
    preparedBy: uuid('prepared_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    preparedAt: timestamp('prepared_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    submittedBy: uuid('submitted_by').references(() => users.id, { onDelete: 'restrict' }),
    submittedAt: timestamp('submitted_at', { withTimezone: true, mode: 'date' }),
    decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'restrict' }),
    decidedAt: timestamp('decided_at', { withTimezone: true, mode: 'date' }),
    decisionReason: text('decision_reason'),
    evidenceReference: text('evidence_reference').notNull().default(''),
    evidenceNote: text('evidence_note'),
    checklistJson: jsonb('checklist_json').$type<unknown[]>().notNull().default([]),
    exceptionsJson: jsonb('exceptions_json').$type<unknown[]>().notNull().default([]),
    snapshotHash: text('snapshot_hash'),
    reopenedBy: uuid('reopened_by').references(() => users.id, { onDelete: 'restrict' }),
    reopenedAt: timestamp('reopened_at', { withTimezone: true, mode: 'date' }),
    reopenReason: text('reopen_reason'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('close_runs_company_id_unique').on(table.companyId, table.id),
    uniqueIndex('close_runs_one_active_idx')
      .on(table.companyId, table.periodId)
      .where(sql`status IN ('DRAFT', 'SUBMITTED', 'APPROVED')`),
    index('close_runs_company_period_idx').on(table.companyId, table.periodId, table.createdAt),
  ],
);

export const closeRunEvents = pgTable(
  'close_run_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    runId: uuid('run_id').notNull(),
    action: text('action').notNull(),
    fromStatus: text('from_status'),
    toStatus: text('to_status'),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'restrict' }),
    reason: text('reason'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [index('close_run_events_company_run_idx').on(table.companyId, table.runId, table.createdAt)],
);

export const suspenseResolutions = pgTable(
  'suspense_resolutions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    periodId: uuid('period_id').notNull(),
    sourceJournalId: uuid('source_journal_id').notNull(),
    sourceLineId: uuid('source_line_id').notNull(),
    suspenseAccountId: uuid('suspense_account_id').notNull(),
    amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull(),
    targetAccountId: uuid('target_account_id').notNull(),
    reason: text('reason').notNull(),
    attachmentReference: text('attachment_reference').notNull(),
    status: text('status').notNull().default('PENDING'),
    requestedBy: uuid('requested_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    requestedAt: timestamp('requested_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'restrict' }),
    decidedAt: timestamp('decided_at', { withTimezone: true, mode: 'date' }),
    decisionReason: text('decision_reason'),
    journalId: uuid('journal_id'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('suspense_resolutions_company_id_unique').on(table.companyId, table.id),
    uniqueIndex('suspense_resolutions_one_active_idx')
      .on(table.companyId, table.sourceLineId)
      .where(sql`status IN ('PENDING', 'APPROVED', 'POSTED')`),
    index('suspense_resolutions_company_status_idx').on(table.companyId, table.status, table.requestedAt),
    index('suspense_resolutions_company_period_idx').on(table.companyId, table.periodId, table.createdAt),
  ],
);

/**
 * Public walkthrough requests from the marketing site. Deliberately outside the organisation/company
 * scope: a lead is not a financial record. The API is write-only and never exposes these rows.
 */
export const demoRequests = pgTable(
  'demo_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    company: text('company').notNull(),
    message: text('message'),
    status: text('status').notNull().default('NEW'),
    source: text('source').notNull().default('landing'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('demo_requests_created_at_idx').on(table.createdAt),
    index('demo_requests_status_created_idx').on(table.status, table.createdAt),
  ],
);

/**
 * Bangladesh Gazetted Holidays and Compliance Calendar Events (Phase 17).
 */
export const bdGazettedHolidays = pgTable(
  'bd_gazetted_holidays',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id').references(() => companies.id, { onDelete: 'cascade' }),
    holidayDate: date('holiday_date').notNull(),
    nameEn: text('name_en').notNull(),
    nameBn: text('name_bn').notNull(),
    holidayType: text('holiday_type').notNull(), // 'NATIONAL' | 'EID' | 'RELIGIOUS' | 'BANK_HOLIDAY' | 'EXECUTIVE_ORDER'
    isConfirmed: boolean('is_confirmed').notNull().default(true),
  },
  (t) => [index('bd_holidays_date_idx').on(t.holidayDate)],
);

export const complianceCalendarEvents = pgTable(
  'compliance_calendar_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'restrict' }),
    periodId: uuid('period_id').references(() => periods.id, { onDelete: 'restrict' }),
    fiscalYearId: uuid('fiscal_year_id')
      .notNull()
      .references(() => fiscalYears.id, { onDelete: 'restrict' }),
    titleEn: text('title_en').notNull(),
    titleBn: text('title_bn').notNull(),
    statutoryBody: text('statutory_body').notNull(), // 'NBR_VAT' | 'NBR_TAX' | 'RJSC' | 'MOLE'
    category: text('category').notNull(), // 'VAT_91' | 'VDS_DEPOSIT' | 'TDS_MONTHLY' | 'TDS_177' | 'AIT_Q' | 'ANNUAL_TAX' | 'RJSC_ANNUAL'
    statutoryDeadline: date('statutory_deadline').notNull(),
    adjustedDeadline: date('adjusted_deadline').notNull(),
    estimatedLiabilityPoisha: bigint('estimated_liability_poisha', { mode: 'bigint' }).notNull().default(0n),
    status: text('status').notNull().default('PENDING'), // 'PENDING' | 'PREPARED' | 'FILED' | 'OVERDUE'
    autoLockPeriodOnExpiry: boolean('auto_lock_period_on_expiry').notNull().default(false),
    filedAt: timestamp('filed_at', { withTimezone: true, mode: 'date' }),
    filingReference: text('filing_reference'),
    challanId: uuid('challan_id').references(() => treasuryChallans.id, { onDelete: 'set null' }),
    assignedUserId: uuid('assigned_user_id').references(() => users.id, { onDelete: 'set null' }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    index('comp_cal_company_deadline_idx').on(t.companyId, t.adjustedDeadline),
    unique('comp_cal_company_period_cat_uniq').on(t.companyId, t.periodId, t.category),
  ],
);

/**
 * Phase 18: Document sequences, Section 177 Withholding Tax Returns, and Deductee Lines.
 */
export const documentSequences = pgTable(
  'document_sequences',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'restrict' }),
    fiscalYearId: uuid('fiscal_year_id')
      .notNull()
      .references(() => fiscalYears.id, { onDelete: 'restrict' }),
    docType: text('doc_type').notNull(), // 'MUSHAK_6_3' | 'MUSHAK_6_5' | 'MUSHAK_6_6' | 'MUSHAK_6_7' | 'MUSHAK_4_3' | 'CHALLAN' | 'TDS_CERTIFICATE'
    prefix: text('prefix').notNull(),
    currentValue: bigint('current_value', { mode: 'bigint' }).notNull().default(0n),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [unique('doc_seq_company_unique').on(t.companyId, t.id)],
);

export const withholdingTaxReturns = pgTable(
  'withholding_tax_returns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    fiscalYearId: uuid('fiscal_year_id')
      .notNull()
      .references(() => fiscalYears.id, { onDelete: 'restrict' }),
    returnType: text('return_type').notNull(), // 'MONTHLY_177' | 'HALF_YEARLY_177' | 'ANNUAL_177'
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),
    totalGrossPaidPoisha: bigint('total_gross_paid_poisha', { mode: 'bigint' }).notNull().default(0n),
    totalTdsDeductedPoisha: bigint('total_tds_deducted_poisha', { mode: 'bigint' }).notNull().default(0n),
    totalTdsDepositedPoisha: bigint('total_tds_deposited_poisha', { mode: 'bigint' }).notNull().default(0n),
    status: text('status').notNull().default('DRAFT'), // 'DRAFT' | 'VERIFIED' | 'SUBMITTED'
    submissionAckNumber: text('submission_ack_number'),
    submittedAt: timestamp('submitted_at', { withTimezone: true, mode: 'date' }),
    preparedBy: uuid('prepared_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    verifiedBy: uuid('verified_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('wht_returns_company_unique').on(t.companyId, t.id),
    unique('wht_returns_company_type_period_uniq').on(t.companyId, t.returnType, t.periodStart, t.periodEnd),
    index('wht_returns_company_period_idx').on(t.companyId, t.periodStart, t.periodEnd),
    index('wht_returns_company_status_idx').on(t.companyId, t.status),
  ],
);

export const withholdingReturnLines = pgTable(
  'withholding_return_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    returnId: uuid('return_id')
      .notNull()
      .references(() => withholdingTaxReturns.id, { onDelete: 'cascade' }),
    scheduleCode: text('schedule_code').notNull(), // 'SCHED_A_SALARY' | 'SCHED_B_GOODS' | 'SCHED_C_RENT' | 'SCHED_D_PROF'
    partyId: uuid('party_id').references(() => parties.id, { onDelete: 'restrict' }),
    sourceDocumentId: uuid('source_document_id'),
    deducteeName: text('deductee_name').notNull(),
    deducteeTin: text('deductee_tin'),
    deducteeBin: text('deductee_bin'),
    hasEtinPenaltyUpscale: boolean('has_etin_penalty_upscale').notNull().default(false),
    sectionCode: text('section_code').notNull(), // 'SEC_86' | 'SEC_89' | 'SEC_90' | 'SEC_91' | 'SEC_92' | 'SEC_109'
    economicCode: text('economic_code').notNull(), // 13-digit Bangladesh Bank code
    grossAmountPoisha: bigint('gross_amount_poisha', { mode: 'bigint' }).notNull(),
    paidAmountPoisha: bigint('paid_amount_poisha', { mode: 'bigint' }).notNull(),
    tdsRateBps: integer('tds_rate_bps').notNull(),
    tdsAmountPoisha: bigint('tds_amount_poisha', { mode: 'bigint' }).notNull(),
    paymentDate: date('payment_date').notNull(),
    challanId: uuid('challan_id').references(() => treasuryChallans.id, { onDelete: 'set null' }),
    challanNumber: text('challan_number'),
    challanDate: date('challan_date'),
    bankName: text('bank_name'),
    anomalyFlags: text('anomaly_flags'), // JSON array: ['MISSING_ETIN', 'LATE_CHALLAN_DEPOSIT', 'UNDEPOSITED_TDS']
  },
  (t) => [
    unique('wht_lines_company_unique').on(t.companyId, t.id),
    index('wht_lines_return_idx').on(t.companyId, t.returnId),
    index('wht_lines_schedule_idx').on(t.companyId, t.returnId, t.scheduleCode),
  ],
);

// 4. LABOUR ACT 2026 PAYROLL TABLES
export const payrollEmployees = pgTable(
  'payroll_employees',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'restrict' }),
    employeeCode: text('employee_code').notNull(),
    nameEn: text('name_en').notNull(),
    nameBn: text('name_bn'),
    workerClassification: text('worker_classification').notNull(), // 'PERMANENT' | 'PROBATIONARY' | 'CONTRACTUAL' | 'PIECE_RATE' | 'APPRENTICE'
    nidNumber: text('nid_number'),
    etin: text('etin'),
    joiningDate: date('joining_date').notNull(),
    separationDate: date('separation_date'),
    basicSalaryPoisha: bigint('basic_salary_poisha', { mode: 'bigint' }).notNull(),
    hraPoisha: bigint('hra_poisha', { mode: 'bigint' }).notNull(),
    medicalPoisha: bigint('medical_poisha', { mode: 'bigint' }).notNull(),
    conveyancePoisha: bigint('conveyance_poisha', { mode: 'bigint' }).notNull(),
    pfEnrolled: boolean('pf_enrolled').notNull().default(true),
    pfRateBps: integer('pf_rate_bps').notNull().default(1000),
    paymentChannel: text('payment_channel').notNull().default('BANK'), // 'BANK' | 'BKASH' | 'NAGAD' | 'CASH'
    bankName: text('bank_name'),
    bankAccountNumber: text('bank_account_number'),
    bankRoutingNumber: text('bank_routing_number'),
    mfsNumber: text('mfs_number'),
    status: text('status').notNull().default('ACTIVE'), // 'ACTIVE' | 'INACTIVE' | 'TERMINATED'
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('payroll_emp_company_unique').on(t.companyId, t.id),
    unique('payroll_emp_company_code_uniq').on(t.companyId, t.employeeCode),
    index('payroll_emp_company_status_idx').on(t.companyId, t.status),
    index('payroll_emp_company_branch_idx').on(t.companyId, t.branchId),
    index('payroll_emp_company_dates_idx').on(t.companyId, t.joiningDate, t.separationDate),
  ],
);

export const payrollTaxRuleVersions = pgTable(
  'payroll_tax_rule_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id').references(() => companies.id, { onDelete: 'restrict' }),
    versionCode: text('version_code').notNull(),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    exemptionCapPoisha: bigint('exemption_cap_poisha', { mode: 'bigint' }).notNull(),
    categoryThresholdsJson: jsonb('category_thresholds_json').notNull(),
    slabsJson: jsonb('slabs_json').notNull(),
    statutoryReference: text('statutory_reference').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('payroll_tax_rules_global_code_uniq')
      .on(t.versionCode, t.effectiveFrom)
      .where(sql`${t.companyId} IS NULL`),
    uniqueIndex('payroll_tax_rules_company_code_uniq')
      .on(t.companyId, t.versionCode, t.effectiveFrom)
      .where(sql`${t.companyId} IS NOT NULL`),
    index('payroll_tax_rules_effective_idx').on(t.companyId, t.effectiveFrom, t.effectiveTo),
  ],
);

export const payrollRuns = pgTable(
  'payroll_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    periodId: uuid('period_id')
      .notNull()
      .references(() => periods.id, { onDelete: 'restrict' }),
    batchDate: date('batch_date').notNull(),
    taxRuleVersion: text('tax_rule_version').notNull().default('bd-ita-2023-fa-2024'),
    taxRuleSnapshotJson: jsonb('tax_rule_snapshot_json'),
    prorationPolicy: text('proration_policy').notNull().default('CALENDAR_DAYS'),
    totalBasicPoisha: bigint('total_basic_poisha', { mode: 'bigint' }).notNull().default(0n),
    totalGrossPoisha: bigint('total_gross_poisha', { mode: 'bigint' }).notNull().default(0n),
    totalOtPoisha: bigint('total_ot_poisha', { mode: 'bigint' }).notNull().default(0n),
    totalBonusPoisha: bigint('total_bonus_poisha', { mode: 'bigint' }).notNull().default(0n),
    totalTdsPoisha: bigint('total_tds_poisha', { mode: 'bigint' }).notNull().default(0n),
    totalPfEmployeePoisha: bigint('total_pf_employee_poisha', { mode: 'bigint' }).notNull().default(0n),
    totalPfEmployerPoisha: bigint('total_pf_employer_poisha', { mode: 'bigint' }).notNull().default(0n),
    totalGratuityPoisha: bigint('total_gratuity_poisha', { mode: 'bigint' }).notNull().default(0n),
    netPayablePoisha: bigint('net_payable_poisha', { mode: 'bigint' }).notNull().default(0n),
    journalId: uuid('journal_id').references(() => journals.id, { onDelete: 'restrict' }),
    status: text('status').notNull().default('DRAFT'), // 'DRAFT' | 'APPROVED' | 'POSTED' | 'DISBURSED'
    payoutSnapshotStatus: text('payout_snapshot_status').notNull().default('UNFROZEN'), // 'UNFROZEN' | 'FROZEN' | 'HISTORIC_UNKNOWN' | 'HISTORIC_ACKNOWLEDGED'
    payoutSnapshotFrozenAt: timestamp('payout_snapshot_frozen_at', { withTimezone: true, mode: 'date' }),
    payoutSnapshotHash: text('payout_snapshot_hash'),
    historicExportAcknowledgedBy: uuid('historic_export_acknowledged_by').references(() => users.id, {
      onDelete: 'restrict',
    }),
    historicExportAcknowledgedAt: timestamp('historic_export_acknowledged_at', { withTimezone: true, mode: 'date' }),
    historicExportAcknowledgedNote: text('historic_export_acknowledged_note'),
    disbursementJournalId: uuid('disbursement_journal_id').references(() => journals.id, { onDelete: 'restrict' }),
    disbursedAt: timestamp('disbursed_at', { withTimezone: true, mode: 'date' }),
    disbursedBy: uuid('disbursed_by').references(() => users.id, { onDelete: 'restrict' }),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'restrict' }),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'date' }),
    postedBy: uuid('posted_by').references(() => users.id, { onDelete: 'restrict' }),
    postedAt: timestamp('posted_at', { withTimezone: true, mode: 'date' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('payroll_runs_company_unique').on(t.companyId, t.id),
    unique('payroll_runs_company_period_uniq').on(t.companyId, t.periodId),
    index('payroll_runs_company_status_idx').on(t.companyId, t.status),
  ],
);

export const payrollRunLines = pgTable(
  'payroll_run_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    runId: uuid('run_id')
      .notNull()
      .references(() => payrollRuns.id, { onDelete: 'cascade' }),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => payrollEmployees.id, { onDelete: 'restrict' }),
    periodDays: integer('period_days').notNull().default(30),
    eligibleDays: integer('eligible_days').notNull().default(30),
    prorationBasis: text('proration_basis').notNull().default('CALENDAR_DAYS'),
    effectiveStartDate: date('effective_start_date'),
    effectiveEndDate: date('effective_end_date'),
    basicPoisha: bigint('basic_poisha', { mode: 'bigint' }).notNull(),
    hraPoisha: bigint('hra_poisha', { mode: 'bigint' }).notNull(),
    medicalPoisha: bigint('medical_poisha', { mode: 'bigint' }).notNull(),
    conveyancePoisha: bigint('conveyance_poisha', { mode: 'bigint' }).notNull(),
    otHoursScaled: integer('ot_hours_scaled').notNull().default(0),
    otAmountPoisha: bigint('ot_amount_poisha', { mode: 'bigint' }).notNull().default(0n),
    festivalBonusPoisha: bigint('festival_bonus_poisha', { mode: 'bigint' }).notNull().default(0n),
    grossPayPoisha: bigint('gross_pay_poisha', { mode: 'bigint' }).notNull(),
    pfEmployeePoisha: bigint('pf_employee_poisha', { mode: 'bigint' }).notNull().default(0n),
    pfEmployerPoisha: bigint('pf_employer_poisha', { mode: 'bigint' }).notNull().default(0n),
    gratuityAccruedPoisha: bigint('gratuity_accrued_poisha', { mode: 'bigint' }).notNull().default(0n),
    tdsPoisha: bigint('tds_poisha', { mode: 'bigint' }).notNull().default(0n),
    netPayPoisha: bigint('net_pay_poisha', { mode: 'bigint' }).notNull(),
    snapshotEmployeeCode: text('snapshot_employee_code'),
    snapshotNameEn: text('snapshot_name_en'),
    snapshotNameBn: text('snapshot_name_bn'),
    snapshotWorkerClassification: text('snapshot_worker_classification'),
    snapshotBranchNameEn: text('snapshot_branch_name_en'),
    snapshotEtin: text('snapshot_etin'),
    snapshotPaymentChannel: text('snapshot_payment_channel'),
    snapshotBankName: text('snapshot_bank_name'),
    snapshotBankAccountNumber: text('snapshot_bank_account_number'),
    snapshotBankRoutingNumber: text('snapshot_bank_routing_number'),
    snapshotMfsNumber: text('snapshot_mfs_number'),
    snapshotStatus: text('snapshot_status').notNull().default('DRAFT_LIVE'), // 'DRAFT_LIVE' | 'FROZEN_AT_APPROVAL' | 'HISTORIC_UNKNOWN'
    snapshotFrozenAt: timestamp('snapshot_frozen_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    unique('payroll_run_lines_company_unique').on(t.companyId, t.id),
    index('payroll_lines_run_idx').on(t.companyId, t.runId),
    index('payroll_lines_employee_idx').on(t.companyId, t.employeeId),
  ],
);

export const payrollDisbursements = pgTable(
  'payroll_disbursements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    runId: uuid('run_id')
      .notNull()
      .references(() => payrollRuns.id, { onDelete: 'restrict' }),
    paymentChannel: text('payment_channel').notNull(), // 'BANK' | 'BKASH' | 'NAGAD' | 'CASH'
    bankAccountId: uuid('bank_account_id')
      .notNull()
      .references(() => bankAccounts.id, { onDelete: 'restrict' }),
    glAccountId: uuid('gl_account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    journalId: uuid('journal_id')
      .notNull()
      .references(() => journals.id, { onDelete: 'restrict' }),
    settlementDate: date('settlement_date').notNull(),
    amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull(),
    lineCount: integer('line_count').notNull(),
    evidenceReference: text('evidence_reference'),
    idempotencyKey: text('idempotency_key'),
    requestFingerprint: text('request_fingerprint'),
    disbursedBy: uuid('disbursed_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('payroll_disb_company_unique').on(t.companyId, t.id),
    unique('payroll_disb_run_channel_uniq').on(t.companyId, t.runId, t.paymentChannel),
    index('payroll_disb_company_run_idx').on(t.companyId, t.runId),
    index('payroll_disb_company_date_idx').on(t.companyId, t.settlementDate),
    uniqueIndex('payroll_disb_company_run_idem_uniq')
      .on(t.companyId, t.runId, t.idempotencyKey, t.paymentChannel)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
  ],
);

export const wppfAllocations = pgTable(
  'wppf_allocations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    fiscalYearId: uuid('fiscal_year_id')
      .notNull()
      .references(() => fiscalYears.id, { onDelete: 'restrict' }),
    netProfitBeforeTaxPoisha: bigint('net_profit_before_tax_poisha', { mode: 'bigint' }).notNull(),
    totalWppf5PctPoisha: bigint('total_wppf_5pct_poisha', { mode: 'bigint' }).notNull(),
    participatoryFund80PctPoisha: bigint('participatory_fund_80pct_poisha', { mode: 'bigint' }).notNull(),
    welfareFund10PctPoisha: bigint('welfare_fund_10pct_poisha', { mode: 'bigint' }).notNull(),
    govtWwf10PctPoisha: bigint('govt_wwf_10pct_poisha', { mode: 'bigint' }).notNull(),
    journalId: uuid('journal_id').references(() => journals.id, { onDelete: 'restrict' }),
    status: text('status').notNull().default('POSTED'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('wppf_allocations_company_id_unique').on(t.companyId, t.id),
    unique('wppf_allocations_company_fy_unique').on(t.companyId, t.fiscalYearId),
    index('wppf_allocations_company_fy_idx').on(t.companyId, t.fiscalYearId),
  ],
);

// 5. MANUFACTURING & MUSHAK 4.3 ENGINE
export const mushak43Declarations = pgTable(
  'mushak_43_declarations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    declarationNumber: text('declaration_number').notNull(),
    finishedItemId: uuid('finished_item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'restrict' }),
    outputQuantity: numeric('output_quantity', { precision: 16, scale: 4 }).notNull(),
    outputUnit: text('output_unit').notNull(),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    status: text('status').notNull().default('DRAFT'), // 'DRAFT' | 'SUBMITTED_TO_NBR' | 'APPROVED' | 'SUPERSEDED'
    nbrSubmissionDate: date('nbr_submission_date'),
    nbrDivisionOffice: text('nbr_division_office'),
    totalRawMaterialCostPoisha: bigint('total_rm_cost_poisha', { mode: 'bigint' }).notNull().default(0n),
    directLaborCostPoisha: bigint('direct_labor_cost_poisha', { mode: 'bigint' }).notNull().default(0n),
    manufacturingOverheadPoisha: bigint('overhead_cost_poisha', { mode: 'bigint' }).notNull().default(0n),
    packagingCostPoisha: bigint('packaging_cost_poisha', { mode: 'bigint' }).notNull().default(0n),
    targetProfitMarginBps: integer('target_profit_margin_bps').notNull().default(1500), // 15%
    declaredRetailPricePoisha: bigint('declared_price_poisha', { mode: 'bigint' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('mushak_43_company_unique').on(t.companyId, t.id),
    unique('mushak_43_company_number_unique').on(t.companyId, t.declarationNumber),
    index('mushak_43_item_idx').on(t.companyId, t.finishedItemId),
    index('mushak_43_status_idx').on(t.companyId, t.status),
  ],
);

export const mushak43Ingredients = pgTable(
  'mushak_43_ingredients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    declarationId: uuid('declaration_id')
      .notNull()
      .references(() => mushak43Declarations.id, { onDelete: 'cascade' }),
    rawItemId: uuid('raw_item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'restrict' }),
    netQuantity: numeric('net_quantity', { precision: 16, scale: 4 }).notNull(),
    wastagePercentageBps: integer('wastage_bps').notNull().default(0), // e.g. 500 = 5%
    grossQuantity: numeric('gross_quantity', { precision: 16, scale: 4 }).notNull(),
    unit: text('unit').notNull(),
    ratePerUnitPoisha: bigint('rate_per_unit_poisha', { mode: 'bigint' }).notNull(),
    totalCostPoisha: bigint('total_cost_poisha', { mode: 'bigint' }).notNull(),
    rebatableInputVat: boolean('rebatable_input_vat').notNull().default(true),
    isAbnormalWastage: boolean('is_abnormal_wastage').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('mushak_43_ingredients_company_unique').on(t.companyId, t.id),
    index('mushak_43_ingredients_declaration_idx').on(t.companyId, t.declarationId),
    index('mushak_43_ingredients_raw_item_idx').on(t.companyId, t.rawItemId),
  ],
);

export const productionBatches = pgTable(
  'production_batches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    batchNumber: text('batch_number').notNull(),
    declarationId: uuid('declaration_id')
      .notNull()
      .references(() => mushak43Declarations.id, { onDelete: 'restrict' }),
    finishedItemId: uuid('finished_item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'restrict' }),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id, { onDelete: 'restrict' }),
    batchDate: date('batch_date').notNull(),
    batchQuantity: numeric('batch_quantity', { precision: 16, scale: 4 }).notNull(),
    status: text('status').notNull().default('COMPLETED'), // 'DRAFT' | 'COMPLETED' | 'CANCELLED'
    totalRawMaterialCostPoisha: bigint('total_rm_cost_poisha', { mode: 'bigint' }).notNull().default(0n),
    directLaborCostPoisha: bigint('direct_labor_cost_poisha', { mode: 'bigint' }).notNull().default(0n),
    manufacturingOverheadPoisha: bigint('overhead_cost_poisha', { mode: 'bigint' }).notNull().default(0n),
    packagingCostPoisha: bigint('packaging_cost_poisha', { mode: 'bigint' }).notNull().default(0n),
    totalCostPoisha: bigint('total_cost_poisha', { mode: 'bigint' }).notNull().default(0n),
    unitCostPoisha: bigint('unit_cost_poisha', { mode: 'bigint' }).notNull().default(0n),
    hasAbnormalWastage: boolean('has_abnormal_wastage').notNull().default(false),
    abnormalWastageCostPoisha: bigint('abnormal_wastage_cost_poisha', { mode: 'bigint' }).notNull().default(0n),
    vatRebateClawbackPoisha: bigint('vat_rebate_clawback_poisha', { mode: 'bigint' }).notNull().default(0n),
    clawbackNote: text('clawback_note'),
    journalId: uuid('journal_id').references(() => journals.id, { onDelete: 'restrict' }),
    idempotencyKey: text('idempotency_key'),
    declaredRawMaterialCostPoisha: bigint('declared_rm_cost_poisha', { mode: 'bigint' }).notNull().default(0n),
    maxPriceDriftBps: integer('max_price_drift_bps').notNull().default(0),
    overallPriceDriftBps: integer('overall_price_drift_bps').notNull().default(0),
    priceDriftExceeded: boolean('price_drift_exceeded').notNull().default(false),
    priceDriftThresholdBps: integer('price_drift_threshold_bps').notNull().default(750),
    varianceSnapshotStatus: text('variance_snapshot_status').notNull().default('PERSISTED'),
    executedBy: uuid('executed_by').references(() => users.id, { onDelete: 'restrict' }),
    executedAt: timestamp('executed_at', { withTimezone: true, mode: 'date' }).defaultNow(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('production_batches_company_unique').on(t.companyId, t.id),
    unique('production_batches_company_number_unique').on(t.companyId, t.batchNumber),
    uniqueIndex('production_batches_company_idempotency_idx')
      .on(t.companyId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    index('production_batches_company_status_idx').on(t.companyId, t.status),
    index('production_batches_company_item_idx').on(t.companyId, t.finishedItemId),
    index('production_batches_company_date_idx').on(t.companyId, t.batchDate),
  ],
);

export const productionBatchIngredients = pgTable(
  'production_batch_ingredients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    batchId: uuid('batch_id').notNull(),
    lineNo: integer('line_no').notNull(),
    rawItemId: uuid('raw_item_id').notNull(),
    requiredNetQuantity: numeric('required_net_quantity', { precision: 16, scale: 4 }).notNull(),
    requiredGrossQuantity: numeric('required_gross_quantity', { precision: 16, scale: 4 }).notNull(),
    declaredUnitRatePoisha: bigint('declared_unit_rate_poisha', { mode: 'bigint' }).notNull(),
    declaredCostPoisha: bigint('declared_cost_poisha', { mode: 'bigint' }).notNull(),
    actualUnitCostPoisha: bigint('actual_unit_cost_poisha', { mode: 'bigint' }).notNull(),
    actualCostPoisha: bigint('actual_cost_poisha', { mode: 'bigint' }).notNull(),
    costVariancePoisha: bigint('cost_variance_poisha', { mode: 'bigint' }).notNull(),
    priceDriftBps: integer('price_drift_bps').notNull().default(0),
    priceDriftExceeded: boolean('price_drift_exceeded').notNull().default(false),
    hasAbnormalWastage: boolean('has_abnormal_wastage').notNull().default(false),
    abnormalCostPoisha: bigint('abnormal_cost_poisha', { mode: 'bigint' }).notNull().default(0n),
    vatClawbackPoisha: bigint('vat_clawback_poisha', { mode: 'bigint' }).notNull().default(0n),
    stockMovementId: uuid('stock_movement_id'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('production_batch_ing_company_id_unique').on(t.companyId, t.id),
    unique('production_batch_ing_line_unique').on(t.companyId, t.batchId, t.lineNo),
    unique('production_batch_ing_item_unique').on(t.companyId, t.batchId, t.rawItemId),
    index('production_batch_ing_batch_idx').on(t.companyId, t.batchId, t.lineNo),
  ],
);

// 6. MFS WEBHOOKS & PAYMENT GATEWAY SETTLEMENTS
export const mfsWebhookEvents = pgTable(
  'mfs_webhook_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    provider: text('provider').notNull(), // 'BKASH' | 'NAGAD' | 'SSLCOMMERZ' | 'AAMARPAY'
    externalTrxId: text('external_trx_id').notNull(),
    invoiceId: uuid('invoice_id').references(() => salesDocuments.id, { onDelete: 'restrict' }),
    grossAmountPoisha: bigint('gross_amount_poisha', { mode: 'bigint' }).notNull(),
    mdrFeeBps: integer('mdr_fee_bps').notNull(),
    mdrFeePoisha: bigint('mdr_fee_poisha', { mode: 'bigint' }).notNull(),
    netSettledPoisha: bigint('net_settled_poisha', { mode: 'bigint' }).notNull(),
    signatureVerified: boolean('signature_verified').notNull().default(false),
    journalId: uuid('journal_id').references(() => journals.id, { onDelete: 'restrict' }),
    settlementStatus: text('settlement_status').notNull().default('SUSPENSE_OPEN'),
    suspenseAccountId: uuid('suspense_account_id'),
    suspenseJournalLineId: uuid('suspense_journal_line_id'),
    bankAccountId: uuid('bank_account_id'),
    salesReceiptId: uuid('sales_receipt_id'),
    clearingJournalId: uuid('clearing_journal_id'),
    suspenseResolutionId: uuid('suspense_resolution_id'),
    pendingPartyId: uuid('pending_party_id'),
    pendingInvoiceId: uuid('pending_invoice_id'),
    pendingAllocationsJson: jsonb('pending_allocations_json'),
    pendingAllocationDate: date('pending_allocation_date'),
    allocationRequestedBy: uuid('allocation_requested_by').references(() => users.id, { onDelete: 'restrict' }),
    allocationRequestedAt: timestamp('allocation_requested_at', { withTimezone: true, mode: 'date' }),
    allocationReason: text('allocation_reason'),
    allocationEvidenceReference: text('allocation_evidence_reference'),
    allocationReviewedBy: uuid('allocation_reviewed_by').references(() => users.id, { onDelete: 'restrict' }),
    allocationReviewedAt: timestamp('allocation_reviewed_at', { withTimezone: true, mode: 'date' }),
    allocationReviewNote: text('allocation_review_note'),
    rawPayload: text('raw_payload').notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('mfs_webhook_provider_trx_uniq').on(t.companyId, t.provider, t.externalTrxId),
    index('mfs_webhook_events_company_invoice_idx').on(t.companyId, t.invoiceId),
    index('mfs_webhook_events_company_provider_idx').on(t.companyId, t.provider),
    index('mfs_webhook_events_company_status_idx').on(t.companyId, t.settlementStatus),
  ],
);

export const customerAdvances = pgTable(
  'customer_advances',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id'),
    advanceNumber: text('advance_number').notNull(),
    advanceDate: date('advance_date').notNull(),
    partyId: uuid('party_id').notNull(),
    bankAccountId: uuid('bank_account_id').notNull(),
    advanceAccountId: uuid('advance_account_id').notNull(),
    grossAmountPoisha: bigint('gross_amount_poisha', { mode: 'bigint' }).notNull(),
    aitDeductedPoisha: bigint('ait_deducted_poisha', { mode: 'bigint' }).notNull().default(0n),
    vdsWithheldPoisha: bigint('vds_withheld_poisha', { mode: 'bigint' }).notNull().default(0n),
    cashReceivedPoisha: bigint('cash_received_poisha', { mode: 'bigint' }).notNull(),
    allocatedPoisha: bigint('allocated_poisha', { mode: 'bigint' }).notNull().default(0n),
    reference: text('reference'),
    narrationEn: text('narration_en').notNull(),
    narrationBn: text('narration_bn'),
    status: text('status').notNull().default('OPEN'),
    journalId: uuid('journal_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('customer_advances_company_id_unique').on(t.companyId, t.id),
    unique('customer_advances_number_unique').on(t.companyId, t.advanceNumber),
    unique('customer_advances_idempotency_unique').on(t.companyId, t.idempotencyKey),
    index('customer_advances_company_party_idx').on(t.companyId, t.partyId, t.status, t.advanceDate),
  ],
);

export const customerAdvanceAllocations = pgTable(
  'customer_advance_allocations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    advanceId: uuid('advance_id').notNull(),
    documentId: uuid('document_id').notNull(),
    allocationDate: date('allocation_date').notNull(),
    amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull(),
    journalId: uuid('journal_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('customer_advance_allocations_company_id_unique').on(t.companyId, t.id),
    unique('customer_advance_allocations_idempotency_unique').on(t.companyId, t.idempotencyKey),
    index('customer_advance_allocations_doc_idx').on(t.companyId, t.documentId),
    index('customer_advance_allocations_advance_idx').on(t.companyId, t.advanceId),
  ],
);

export const purchaseOrders = pgTable(
  'purchase_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id'),
    poNumber: text('po_number').notNull(),
    poDate: date('po_date').notNull(),
    expectedDeliveryDate: date('expected_delivery_date'),
    partyId: uuid('party_id').notNull(),
    currency: text('currency').notNull().default('BDT'),
    subtotalPoisha: bigint('subtotal_poisha', { mode: 'bigint' }).notNull().default(0n),
    vatPoisha: bigint('vat_poisha', { mode: 'bigint' }).notNull().default(0n),
    grossPoisha: bigint('gross_poisha', { mode: 'bigint' }).notNull().default(0n),
    status: text('status').notNull().default('OPEN'),
    notes: text('notes'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('purchase_orders_company_id_unique').on(t.companyId, t.id),
    unique('purchase_orders_number_unique').on(t.companyId, t.poNumber),
    index('purchase_orders_company_date_idx').on(t.companyId, t.poDate),
  ],
);

export const purchaseOrderLines = pgTable(
  'purchase_order_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    poId: uuid('po_id')
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    itemId: uuid('item_id'),
    descriptionEn: text('description_en').notNull(),
    quantity: numeric('quantity', { precision: 18, scale: 4 }).notNull(),
    receivedQuantity: numeric('received_quantity', { precision: 18, scale: 4 }).notNull().default('0'),
    billedQuantity: numeric('billed_quantity', { precision: 18, scale: 4 }).notNull().default('0'),
    unit: text('unit').notNull().default('PCS'),
    unitPricePoisha: bigint('unit_price_poisha', { mode: 'bigint' }).notNull(),
    taxRateBps: integer('tax_rate_bps').notNull().default(1500),
    lineTotalPoisha: bigint('line_total_poisha', { mode: 'bigint' }).notNull().default(0n),
    warehouseId: uuid('warehouse_id'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('purchase_order_lines_company_id_unique').on(t.companyId, t.id),
    index('purchase_order_lines_po_idx').on(t.companyId, t.poId, t.lineNo),
  ],
);

export const goodsReceivedNotes = pgTable(
  'goods_received_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id'),
    grnNumber: text('grn_number').notNull(),
    grnDate: date('grn_date').notNull(),
    poId: uuid('po_id').references(() => purchaseOrders.id, { onDelete: 'restrict' }),
    partyId: uuid('party_id').notNull(),
    warehouseId: uuid('warehouse_id').notNull(),
    challanNo: text('challan_no'),
    status: text('status').notNull().default('RECEIVED'),
    notes: text('notes'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('goods_received_notes_company_id_unique').on(t.companyId, t.id),
    unique('goods_received_notes_number_unique').on(t.companyId, t.grnNumber),
    index('goods_received_notes_company_date_idx').on(t.companyId, t.grnDate),
  ],
);

export const goodsReceivedNoteLines = pgTable(
  'goods_received_note_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    grnId: uuid('grn_id')
      .notNull()
      .references(() => goodsReceivedNotes.id, { onDelete: 'cascade' }),
    poLineId: uuid('po_line_id').references(() => purchaseOrderLines.id, { onDelete: 'restrict' }),
    lineNo: integer('line_no').notNull(),
    itemId: uuid('item_id'),
    descriptionEn: text('description_en').notNull(),
    quantityReceived: numeric('quantity_received', { precision: 18, scale: 4 }).notNull(),
    quantityAccepted: numeric('quantity_accepted', { precision: 18, scale: 4 }).notNull(),
    unit: text('unit').notNull().default('PCS'),
    unitCostPoisha: bigint('unit_cost_poisha', { mode: 'bigint' }).notNull().default(0n),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('goods_received_note_lines_company_id_unique').on(t.companyId, t.id),
    index('goods_received_note_lines_grn_idx').on(t.companyId, t.grnId, t.lineNo),
  ],
);

export const inventoryBranchTransfers = pgTable(
  'inventory_branch_transfers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    mushak65Serial: text('mushak65_serial').notNull(),
    transferDate: date('transfer_date').notNull(),
    sourceWarehouseId: uuid('source_warehouse_id').notNull(),
    destinationWarehouseId: uuid('destination_warehouse_id').notNull(),
    vehicleNo: text('vehicle_no'),
    notes: text('notes'),
    totalValuePoisha: bigint('total_value_poisha', { mode: 'bigint' }).notNull(),
    commandId: uuid('command_id'),
    journalId: uuid('journal_id').references(() => journals.id, { onDelete: 'restrict' }),
    linesJson: jsonb('lines_json').$type<unknown[]>().notNull().default([]),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('inventory_branch_transfers_company_id_unique').on(t.companyId, t.id),
    unique('inventory_branch_transfers_serial_unique').on(t.companyId, t.mushak65Serial),
  ],
);

export const chequeInstruments = pgTable(
  'cheque_instruments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    direction: text('direction').notNull(),
    chequeNumber: text('cheque_number').notNull(),
    chequeDate: date('cheque_date').notNull(),
    issueOrReceiptDate: date('issue_or_receipt_date').notNull(),
    bankAccountId: uuid('bank_account_id').notNull(),
    clearingAccountId: uuid('clearing_account_id').notNull(),
    partyId: uuid('party_id').notNull(),
    amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull(),
    drawerBankName: text('drawer_bank_name').notNull(),
    drawerBranchName: text('drawer_branch_name'),
    routingNumber: text('routing_number'),
    bacpsBatchNo: text('bacps_batch_no'),
    status: text('status').notNull().default('IN_HAND'),
    initialJournalId: uuid('initial_journal_id').notNull(),
    clearingJournalId: uuid('clearing_journal_id'),
    bounceReversalJournalId: uuid('bounce_reversal_journal_id'),
    bouncedAt: date('bounced_at'),
    bounceReason: text('bounce_reason'),
    targetDocumentId: uuid('target_document_id'),
    settlementReceiptId: uuid('settlement_receipt_id').references(() => salesReceipts.id, { onDelete: 'restrict' }),
    settlementPaymentId: uuid('settlement_payment_id').references(() => purchasePayments.id, { onDelete: 'restrict' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('cheque_instruments_company_id_unique').on(t.companyId, t.id),
    index('idx_cheque_instruments_company_status').on(t.companyId, t.status, t.chequeDate),
  ],
);

export const fixedAssets = pgTable(
  'fixed_assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id'),
    assetCode: text('asset_code').notNull(),
    nameEn: text('name_en').notNull(),
    nameBn: text('name_bn'),
    category: text('category').notNull(),
    acquisitionDate: date('acquisition_date').notNull(),
    costPoisha: bigint('cost_poisha', { mode: 'bigint' }).notNull(),
    salvageValuePoisha: bigint('salvage_value_poisha', { mode: 'bigint' }).notNull().default(0n),
    usefulLifeMonths: integer('useful_life_months').notNull(),
    monthsDepreciated: integer('months_depreciated').notNull().default(0),
    depreciationMethod: text('depreciation_method').notNull().default('STRAIGHT_LINE'),
    depreciationRateBps: integer('depreciation_rate_bps').notNull().default(1000),
    taxThirdScheduleRateBps: integer('tax_third_schedule_rate_bps').notNull().default(1000),
    accumulatedDepreciationPoisha: bigint('accumulated_depreciation_poisha', { mode: 'bigint' }).notNull().default(0n),
    taxWdvPoisha: bigint('tax_wdv_poisha', { mode: 'bigint' }).notNull(),
    status: text('status').notNull().default('ACTIVE'),
    assetAccountId: uuid('asset_account_id').notNull(),
    accumulatedDeprAccountId: uuid('accumulated_depr_account_id').notNull(),
    deprExpenseAccountId: uuid('depr_expense_account_id').notNull(),
    disposedAt: date('disposed_at'),
    disposalProceedsPoisha: bigint('disposal_proceeds_poisha', { mode: 'bigint' }),
    disposalGainLossPoisha: bigint('disposal_gain_loss_poisha', { mode: 'bigint' }),
    disposalJournalId: uuid('disposal_journal_id'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('fixed_assets_company_id_unique').on(t.companyId, t.id),
    unique('fixed_assets_company_code_unique').on(t.companyId, t.assetCode),
    index('idx_fixed_assets_company_status').on(t.companyId, t.status),
  ],
);

export const fixedAssetDepreciationRuns = pgTable(
  'fixed_asset_depreciation_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    periodId: uuid('period_id').notNull(),
    postingDate: date('posting_date').notNull(),
    assetCount: integer('asset_count').notNull(),
    totalIfrsDeprPoisha: bigint('total_ifrs_depr_poisha', { mode: 'bigint' }).notNull(),
    totalTaxDeprPoisha: bigint('total_tax_depr_poisha', { mode: 'bigint' }).notNull(),
    temporaryDifferencePoisha: bigint('temporary_difference_poisha', { mode: 'bigint' }).notNull(),
    journalId: uuid('journal_id'),
    requestKey: text('request_key'),
    previewToken: text('preview_token'),
    reversedAt: timestamp('reversed_at', { withTimezone: true, mode: 'date' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('fixed_asset_depreciation_runs_company_id_unique').on(t.companyId, t.id),
    uniqueIndex('fixed_asset_active_run_per_period')
      .on(t.companyId, t.periodId)
      .where(sql`${t.reversedAt} is null`),
    uniqueIndex('fixed_asset_run_request_key')
      .on(t.companyId, t.requestKey)
      .where(sql`${t.requestKey} is not null`),
  ],
);

export const fixedAssetMovements = pgTable('fixed_asset_movements', {
  id: bigint('id', { mode: 'bigint' }).primaryKey().generatedAlwaysAsIdentity(),
  companyId: uuid('company_id').notNull(),
  assetId: uuid('asset_id').notNull(),
  effectiveDate: date('effective_date').notNull(),
  movementType: text('movement_type').notNull(),
  grossPoisha: bigint('gross_poisha', { mode: 'bigint' }).notNull(),
  accumulatedPoisha: bigint('accumulated_poisha', { mode: 'bigint' }).notNull(),
  taxWdvPoisha: bigint('tax_wdv_poisha', { mode: 'bigint' }).notNull(),
  monthsDepreciated: integer('months_depreciated').notNull(),
  bookDepreciationPoisha: bigint('book_depreciation_poisha', { mode: 'bigint' }).notNull().default(0n),
  taxDepreciationPoisha: bigint('tax_depreciation_poisha', { mode: 'bigint' }).notNull().default(0n),
  journalId: uuid('journal_id'),
  runId: uuid('run_id'),
  actorUserId: uuid('actor_user_id').notNull(),
  policy: jsonb('policy').notNull(),
  recordedAt: timestamp('recorded_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const fixedAssetRunJournals = pgTable(
  'fixed_asset_run_journals',
  {
    companyId: uuid('company_id').notNull(),
    runId: uuid('run_id').notNull(),
    journalId: uuid('journal_id').notNull(),
    batchNumber: integer('batch_number').notNull(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.runId, t.batchNumber] }), unique().on(t.companyId, t.journalId)],
);

export const pettyCashFunds = pgTable(
  'petty_cash_funds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id'),
    nameEn: text('name_en').notNull(),
    custodianUserId: uuid('custodian_user_id')
      .notNull()
      .references(() => users.id),
    glAccountId: uuid('gl_account_id').notNull(),
    imprestLimitPoisha: bigint('imprest_limit_poisha', { mode: 'bigint' }).notNull(),
    maxVoucherPoisha: bigint('max_voucher_poisha', { mode: 'bigint' }).notNull().default(5000000n),
    currentBalancePoisha: bigint('current_balance_poisha', { mode: 'bigint' }).notNull().default(0n),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [unique('petty_cash_funds_company_id_unique').on(t.companyId, t.id)],
);

export const pettyCashVouchers = pgTable(
  'petty_cash_vouchers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    fundId: uuid('fund_id').notNull(),
    voucherNo: text('voucher_no').notNull(),
    voucherDate: date('voucher_date').notNull(),
    expenseAccountId: uuid('expense_account_id').notNull(),
    payeeName: text('payee_name').notNull(),
    descriptionEn: text('description_en').notNull(),
    amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull(),
    journalId: uuid('journal_id').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('petty_cash_vouchers_company_id_unique').on(t.companyId, t.id),
    unique('petty_cash_vouchers_company_voucher_no_unique').on(t.companyId, t.voucherNo),
  ],
);

export const recurringJournalTemplates = pgTable(
  'recurring_journal_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id'),
    templateCode: text('template_code').notNull(),
    nameEn: text('name_en').notNull(),
    nameBn: text('name_bn'),
    scheduleKind: text('schedule_kind').notNull().default('RECURRING_JOURNAL'),
    frequency: text('frequency').notNull().default('MONTHLY'),
    startDate: date('start_date').notNull(),
    endDate: date('end_date'),
    nextRunDate: date('next_run_date').notNull(),
    totalOccurrences: integer('total_occurrences').notNull().default(12),
    completedOccurrences: integer('completed_occurrences').notNull().default(0),
    autoReverseNextPeriod: boolean('auto_reverse_next_period').notNull().default(false),
    totalAmountPoisha: bigint('total_amount_poisha', { mode: 'bigint' }).notNull(),
    installmentAmountPoisha: bigint('installment_amount_poisha', { mode: 'bigint' }).notNull(),
    linesJson: jsonb('lines_json').$type<unknown[]>().notNull().default([]),
    status: text('status').notNull().default('ACTIVE'),
    lastJournalId: uuid('last_journal_id'),
    lastReversalJournalId: uuid('last_reversal_journal_id'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('recurring_journal_templates_company_id_unique').on(t.companyId, t.id),
    unique('recurring_journal_templates_code_unique').on(t.companyId, t.templateCode),
    index('recurring_journal_templates_company_status_idx').on(t.companyId, t.status, t.nextRunDate),
  ],
);

export const supplierAdvances = pgTable(
  'supplier_advances',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id'),
    advanceNumber: text('advance_number').notNull(),
    advanceDate: date('advance_date').notNull(),
    partyId: uuid('party_id').notNull(),
    bankAccountId: uuid('bank_account_id').notNull(),
    advanceAccountId: uuid('advance_account_id').notNull(),
    grossAmountPoisha: bigint('gross_amount_poisha', { mode: 'bigint' }).notNull(),
    tdsPoisha: bigint('tds_poisha', { mode: 'bigint' }).notNull().default(0n),
    cashPaidPoisha: bigint('cash_paid_poisha', { mode: 'bigint' }).notNull(),
    allocatedPoisha: bigint('allocated_poisha', { mode: 'bigint' }).notNull().default(0n),
    tdsNature: text('tds_nature').notNull().default('NONE'),
    reference: text('reference'),
    narrationEn: text('narration_en').notNull(),
    narrationBn: text('narration_bn'),
    status: text('status').notNull().default('OPEN'),
    journalId: uuid('journal_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    idempotencyRequestHash: text('idempotency_request_hash'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('supplier_advances_company_id_unique').on(t.companyId, t.id),
    unique('supplier_advances_number_unique').on(t.companyId, t.advanceNumber),
    unique('supplier_advances_idempotency_unique').on(t.companyId, t.idempotencyKey),
    index('supplier_advances_company_party_idx').on(t.companyId, t.partyId, t.status, t.advanceDate),
  ],
);

export const supplierAdvanceAllocations = pgTable(
  'supplier_advance_allocations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    advanceId: uuid('advance_id').notNull(),
    documentId: uuid('document_id').notNull(),
    allocationDate: date('allocation_date').notNull(),
    amountPoisha: bigint('amount_poisha', { mode: 'bigint' }).notNull(),
    journalId: uuid('journal_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('supplier_advance_allocations_company_id_unique').on(t.companyId, t.id),
    unique('supplier_advance_allocations_idempotency_unique').on(t.companyId, t.idempotencyKey),
    index('supplier_advance_allocations_doc_idx').on(t.companyId, t.documentId),
    index('supplier_advance_allocations_advance_idx').on(t.companyId, t.advanceId),
  ],
);

export const stockCountSessions = pgTable(
  'stock_count_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    countNumber: text('count_number').notNull(),
    countDate: date('count_date').notNull(),
    cutoffAt: timestamp('cutoff_at', { withTimezone: true, mode: 'date' }),
    warehouseId: uuid('warehouse_id').notNull(),
    varianceAccountId: uuid('variance_account_id').notNull(),
    status: text('status').notNull().default('POSTED'),
    notes: text('notes'),
    totalSurplusPoisha: bigint('total_surplus_poisha', { mode: 'bigint' }).notNull().default(0n),
    totalShortagePoisha: bigint('total_shortage_poisha', { mode: 'bigint' }).notNull().default(0n),
    netVariancePoisha: bigint('net_variance_poisha', { mode: 'bigint' }).notNull().default(0n),
    commandId: uuid('command_id'),
    journalId: uuid('journal_id'),
    reversalCommandId: uuid('reversal_command_id'),
    reversalJournalId: uuid('reversal_journal_id'),
    reversalIdempotencyKey: text('reversal_idempotency_key'),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'restrict' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true, mode: 'date' }),
    reversalDate: date('reversal_date'),
    reversalReason: text('reversal_reason'),
    idempotencyKey: text('idempotency_key').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('stock_count_sessions_company_id_unique').on(t.companyId, t.id),
    unique('stock_count_sessions_number_unique').on(t.companyId, t.countNumber),
    unique('stock_count_sessions_idempotency_unique').on(t.companyId, t.idempotencyKey),
    uniqueIndex('stock_count_sessions_reversal_idempotency_unique')
      .on(t.companyId, t.reversalIdempotencyKey)
      .where(sql`${t.reversalIdempotencyKey} IS NOT NULL`),
    index('stock_count_sessions_company_date_idx').on(t.companyId, t.countDate, t.createdAt),
  ],
);

export const stockCountLines = pgTable(
  'stock_count_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    sessionId: uuid('session_id').notNull(),
    lineNo: integer('line_no').notNull(),
    itemId: uuid('item_id').notNull(),
    systemQty: numeric('system_qty', { precision: 18, scale: 4 }).notNull(),
    countedQty: numeric('counted_qty', { precision: 18, scale: 4 }).notNull(),
    varianceQty: numeric('variance_qty', { precision: 18, scale: 4 }).notNull(),
    unitCostPoisha: bigint('unit_cost_poisha', { mode: 'bigint' }).notNull(),
    cutoffValuePoisha: bigint('cutoff_value_poisha', { mode: 'bigint' }).notNull().default(0n),
    varianceValuePoisha: bigint('variance_value_poisha', { mode: 'bigint' }).notNull(),
    movementId: uuid('movement_id'),
    journalId: uuid('journal_id'),
    reversalMovementId: uuid('reversal_movement_id'),
    reversalJournalId: uuid('reversal_journal_id'),
  },
  (t) => [
    unique('stock_count_lines_company_id_unique').on(t.companyId, t.id),
    index('stock_count_lines_session_idx').on(t.companyId, t.sessionId, t.lineNo),
  ],
);

export const attachments = pgTable(
  'attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    organisationId: uuid('organisation_id')
      .notNull()
      .references(() => organisations.id, { onDelete: 'restrict' }),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'bigint' }).notNull(),
    sha256Hex: text('sha256_hex').notNull(),
    storageBackend: text('storage_backend').notNull(),
    storageKey: text('storage_key').notNull(),
    encryptionAlgorithm: text('encryption_algorithm').notNull().default('AES-256-GCM'),
    encryptionIv: text('encryption_iv'),
    encryptionAuthTag: text('encryption_auth_tag'),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('attachments_company_id_unique').on(t.companyId, t.id),
    unique('attachments_company_sha256_unique').on(t.companyId, t.sha256Hex),
    foreignKey({
      name: 'attachments_org_company_fk',
      columns: [t.organisationId, t.companyId],
      foreignColumns: [companies.organisationId, companies.id],
    }).onDelete('restrict'),
    index('attachments_company_created_idx').on(t.companyId, t.createdAt),
  ],
);

export const attachmentLinks = pgTable(
  'attachment_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    attachmentId: uuid('attachment_id').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    linkedBy: uuid('linked_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'attachment_links_attachment_fk',
      columns: [t.companyId, t.attachmentId],
      foreignColumns: [attachments.companyId, attachments.id],
    }).onDelete('cascade'),
    unique('attachment_links_unique').on(t.companyId, t.attachmentId, t.entityType, t.entityId),
    index('attachment_links_entity_idx').on(t.companyId, t.entityType, t.entityId, t.createdAt),
  ],
);

export const accountPeriodBalances = pgTable(
  'account_period_balances',
  {
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    periodId: uuid('period_id').notNull(),
    accountId: uuid('account_id').notNull(),
    bookType: text('book_type').notNull().default('STATUTORY_BD'),
    branchId: uuid('branch_id'),
    branchKey: uuid('branch_key').notNull(),
    debitPoisha: bigint('debit_poisha', { mode: 'bigint' }).notNull().default(0n),
    creditPoisha: bigint('credit_poisha', { mode: 'bigint' }).notNull().default(0n),
    lineCount: bigint('line_count', { mode: 'bigint' }).notNull().default(0n),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      columns: [t.companyId, t.periodId, t.accountId, t.bookType, t.branchKey],
    }),
    foreignKey({
      name: 'account_period_balances_period_fk',
      columns: [t.companyId, t.periodId],
      foreignColumns: [periods.companyId, periods.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'account_period_balances_account_fk',
      columns: [t.companyId, t.accountId],
      foreignColumns: [accounts.companyId, accounts.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'account_period_balances_branch_fk',
      columns: [t.companyId, t.branchId],
      foreignColumns: [branches.companyId, branches.id],
    }).onDelete('restrict'),
    index('account_period_balances_company_period_idx').on(t.companyId, t.periodId, t.branchId),
    index('account_period_balances_company_account_idx').on(t.companyId, t.accountId, t.periodId),
  ],
);
