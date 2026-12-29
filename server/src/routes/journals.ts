import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AppError } from '../errors.ts';
import { parseInput } from '../validation.ts';
import { assertDimensions } from '../auth/customRoles.ts';
import { withReadOnlySnapshot } from '../db/transaction.ts';
import { getAuth } from '../auth/context.ts';
import { truncateUserAgent } from '../auth/tokens.ts';
import { readIdempotencyKey } from '../idempotency.ts';
import {
  approveJournal,
  createJournalDraft,
  getTrialBalance,
  getTrialBalanceAccount,
  listJournals,
  loadJournal,
  postJournal,
  reverseJournal,
  submitJournal,
  updateJournalDraft,
  verifyCompanyJournalHashChain,
} from '../ledger/ledgerService.ts';
import {
  createRecurringTemplate,
  executeRecurringTemplate,
  listRecurringTemplates,
} from '../ledger/recurringService.ts';
import { JOURNAL_BOOK_TYPES, JOURNAL_SOURCE_MODULES, JOURNAL_STATUSES } from '../ledger/constants.ts';

const companyParams = z.object({ companyId: z.string().uuid() });
const journalParams = z.object({ companyId: z.string().uuid(), journalId: z.string().uuid() });
const recurringTemplateParams = z.object({ companyId: z.string().uuid(), templateId: z.string().uuid() });
const trialBalanceAccountParams = z.object({
  companyId: z.string().uuid(),
  accountId: z.string().uuid(),
});

const lineSchema = z.object({
  accountId: z.string().uuid(),
  debit: z.string().max(30),
  credit: z.string().max(30),
  partyReference: z.string().trim().max(200).optional().nullable(),
  partyName: z.string().trim().max(200).optional().nullable(),
  costCenter: z.string().trim().max(120).optional().nullable(),
  costCenterId: z.string().uuid().optional().nullable(),
  projectCode: z.string().trim().max(120).optional().nullable(),
  memo: z.string().trim().max(500).optional().nullable(),
});

const journalSchema = z.object({
  date: z.string().min(10).max(10),
  narration: z.string().trim().min(1).max(500),
  narrationBn: z.string().trim().max(500).optional().nullable(),
  bookType: z.enum(JOURNAL_BOOK_TYPES).optional(),
  branchId: z.string().uuid().optional().nullable(),
  attachmentReference: z.string().trim().max(500).optional().nullable(),
  lines: z.array(lineSchema).min(2).max(2000),
});

const listQuerySchema = z.object({
  from: z.string().min(10).max(10).optional(),
  to: z.string().min(10).max(10).optional(),
  status: z.enum(JOURNAL_STATUSES).optional(),
  sourceModule: z.enum(JOURNAL_SOURCE_MODULES).optional(),
  branchId: z.string().uuid().optional(),
  branchScope: z.enum(['ALL', 'UNASSIGNED']).optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

const trialBalanceQuerySchema = z
  .object({
    periodId: z.string().uuid().optional(),
    from: z.string().min(10).max(10).optional(),
    to: z.string().min(10).max(10).optional(),
    branchId: z.string().uuid().optional(),
    branchScope: z.enum(['ALL', 'UNASSIGNED']).optional(),
  })
  .superRefine((value, context) => {
    if (value.periodId) {
      if (value.from || value.to) {
        context.addIssue({
          code: 'custom',
          path: ['periodId'],
          message: 'Choose either an accounting period or a from/to range, not both.',
        });
      }
      return;
    }
    if (!value.from || !value.to) {
      context.addIssue({
        code: 'custom',
        path: ['from'],
        message: 'Choose an accounting period or provide both from and to dates.',
      });
    }
  });

const reverseSchema = z.object({
  date: z.string().min(10).max(10),
  reason: z.string().trim().min(3).max(500),
});

function requireVerifiedEmail(auth: ReturnType<typeof getAuth>): void {
  if (!auth.user.emailVerifiedAt) {
    throw new AppError(403, 'EMAIL_VERIFICATION_REQUIRED', 'Verify your email address before posting to the ledger.');
  }
}

function context(request: Parameters<typeof getAuth>[0]) {
  const auth = getAuth(request);
  if (!auth.company) throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found.');
  return {
    auth,
    audit: {
      scope: auth.company.customRole,
      organisationId: auth.company.organisationId,
      companyId: auth.company.id,
      actorUserId: auth.user.id,
      sessionId: auth.session.id,
      ip: request.ip,
      userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
      requestId: request.id,
    },
  };
}

export const journalRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    '/companies/:companyId/journals',
    { config: { auth: { mode: 'company', scope: 'journal', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(listQuerySchema, request.query);
      return listJournals(app.db, companyId, {
        scope: getAuth(request).company?.customRole,
        ...(query.from ? { from: query.from } : {}),
        ...(query.to ? { to: query.to } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.sourceModule ? { sourceModule: query.sourceModule } : {}),
        ...(query.branchId ? { branchId: query.branchId } : {}),
        ...(query.branchScope ? { branchScope: query.branchScope } : {}),
        ...(query.q ? { q: query.q } : {}),
        ...(query.limit ? { limit: query.limit } : {}),
        ...(query.offset ? { offset: query.offset } : {}),
      });
    },
  );

  app.get(
    '/companies/:companyId/journals/:journalId',
    { config: { auth: { mode: 'company', scope: 'journal', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const params = parseInput(journalParams, request.params);
      const scope = getAuth(request).company?.customRole;
      const journal = await withReadOnlySnapshot(app.db, (client) =>
        loadJournal(client, params.companyId, params.journalId),
      );
      assertDimensions(scope, journal.branchId, journal.lines);
      return { journal };
    },
  );

  app.post(
    '/companies/:companyId/journals',
    { config: { auth: { mode: 'company', scope: 'journal', permission: 'POST_TO_GL' } } },
    async (request, reply) => {
      const ctx = context(request);
      requireVerifiedEmail(ctx.auth);
      const { companyId } = parseInput(companyParams, request.params);
      const body = parseInput(journalSchema, request.body);
      const journal = await createJournalDraft(app.db, {
        ...ctx.audit,
        companyId,
        ...body,
      });
      reply.code(201);
      return { journal };
    },
  );

  app.patch(
    '/companies/:companyId/journals/:journalId',
    { config: { auth: { mode: 'company', scope: 'journal', permission: 'POST_TO_GL' } } },
    async (request) => {
      const ctx = context(request);
      requireVerifiedEmail(ctx.auth);
      const params = parseInput(journalParams, request.params);
      const body = parseInput(journalSchema, request.body);
      const journal = await updateJournalDraft(app.db, {
        ...ctx.audit,
        companyId: params.companyId,
        journalId: params.journalId,
        ...body,
      });
      return { journal };
    },
  );

  app.post(
    '/companies/:companyId/journals/:journalId/submit',
    { config: { auth: { mode: 'company', scope: 'journal', permission: 'POST_TO_GL' } } },
    async (request) => {
      const ctx = context(request);
      requireVerifiedEmail(ctx.auth);
      const params = parseInput(journalParams, request.params);
      return { journal: await submitJournal(app.db, { ...ctx.audit, ...params }) };
    },
  );

  app.post(
    '/companies/:companyId/journals/:journalId/approve',
    { config: { auth: { mode: 'company', scope: 'journal', permission: 'APPROVE_HIGH_VALUE' } } },
    async (request) => {
      const ctx = context(request);
      requireVerifiedEmail(ctx.auth);
      const params = parseInput(journalParams, request.params);
      return { journal: await approveJournal(app.db, { ...ctx.audit, ...params }) };
    },
  );

  app.post(
    '/companies/:companyId/journals/:journalId/post',
    { config: { auth: { mode: 'company', scope: 'journal', permission: 'POST_TO_GL' } } },
    async (request) => {
      const ctx = context(request);
      requireVerifiedEmail(ctx.auth);
      const params = parseInput(journalParams, request.params);
      const idempotencyKey = readIdempotencyKey(request.headers['idempotency-key']);
      const result = await postJournal(app.db, {
        ...ctx.audit,
        ...params,
        idempotencyKey,
      });
      return result;
    },
  );

  app.post(
    '/companies/:companyId/journals/:journalId/reverse',
    { config: { auth: { mode: 'company', permission: 'REVERSE_POSTED_JOURNAL' } } },
    async (request) => {
      const ctx = context(request);
      requireVerifiedEmail(ctx.auth);
      const params = parseInput(journalParams, request.params);
      const body = parseInput(reverseSchema, request.body);
      const idempotencyKey = readIdempotencyKey(request.headers['idempotency-key']);
      return reverseJournal(app.db, {
        ...ctx.audit,
        ...params,
        date: body.date,
        reason: body.reason,
        idempotencyKey,
      });
    },
  );

  app.get(
    '/companies/:companyId/trial-balance',
    { config: { auth: { mode: 'company', scope: 'branch', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(trialBalanceQuerySchema, request.query);
      assertDimensions(
        getAuth(request).company?.customRole,
        query.branchScope === 'UNASSIGNED' ? null : query.branchId,
      );
      return {
        trialBalance: await getTrialBalance(app.db, companyId, {
          ...(query.periodId ? { periodId: query.periodId } : {}),
          ...(query.from ? { from: query.from } : {}),
          ...(query.to ? { to: query.to } : {}),
          ...(query.branchId ? { branchId: query.branchId } : {}),
          ...(query.branchScope ? { branchScope: query.branchScope } : {}),
        }),
      };
    },
  );

  app.get(
    '/companies/:companyId/trial-balance/:accountId',
    { config: { auth: { mode: 'company', scope: 'branch', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const params = parseInput(trialBalanceAccountParams, request.params);
      const query = parseInput(trialBalanceQuerySchema, request.query);
      assertDimensions(
        getAuth(request).company?.customRole,
        query.branchScope === 'UNASSIGNED' ? null : query.branchId,
      );
      return getTrialBalanceAccount(app.db, params.companyId, params.accountId, {
        ...(query.periodId ? { periodId: query.periodId } : {}),
        ...(query.from ? { from: query.from } : {}),
        ...(query.to ? { to: query.to } : {}),
        ...(query.branchId ? { branchId: query.branchId } : {}),
        ...(query.branchScope ? { branchScope: query.branchScope } : {}),
      });
    },
  );

  app.get(
    '/companies/:companyId/journals/verify-chain',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      return verifyCompanyJournalHashChain(app.db, companyId);
    },
  );

  const createRecurringSchema = z.object({
    templateCode: z.string().trim().max(64).optional().nullable(),
    nameEn: z.string().trim().min(2).max(200),
    nameBn: z.string().trim().max(200).optional().nullable(),
    scheduleKind: z.enum(['RECURRING_JOURNAL', 'PREPAYMENT_AMORTIZATION', 'ACCRUAL_PROVISION', 'DEFERRED_REVENUE']),
    frequency: z.enum(['MONTHLY', 'QUARTERLY', 'ANNUAL']),
    startDate: z.string().min(10).max(10),
    totalOccurrences: z.coerce.number().int().min(1).max(120),
    autoReverseNextPeriod: z.boolean().optional(),
    totalAmountBdt: z.string().trim().min(1).max(30),
    debitAccountId: z.string().uuid(),
    creditAccountId: z.string().uuid(),
    branchId: z.string().uuid().optional().nullable(),
    memo: z.string().trim().max(500).optional().nullable(),
  });

  const executeRecurringSchema = z.object({
    runDate: z.string().min(10).max(10).optional().nullable(),
  });

  app.get(
    '/companies/:companyId/journals/recurring',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      return listRecurringTemplates(app.db, companyId);
    },
  );

  app.post(
    '/companies/:companyId/journals/recurring',
    { config: { auth: { mode: 'company', permission: 'POST_TO_GL' } } },
    async (request, reply) => {
      const ctx = context(request);
      requireVerifiedEmail(ctx.auth);
      const { companyId } = parseInput(companyParams, request.params);
      const body = parseInput(createRecurringSchema, request.body);
      const template = await createRecurringTemplate(app.db, {
        ...ctx.audit,
        companyId,
        ...body,
      });
      reply.code(201);
      return { template };
    },
  );

  app.post(
    '/companies/:companyId/journals/recurring/:templateId/execute',
    { config: { auth: { mode: 'company', permission: 'POST_TO_GL' } } },
    async (request) => {
      const ctx = context(request);
      requireVerifiedEmail(ctx.auth);
      const params = parseInput(recurringTemplateParams, request.params);
      const body = parseInput(executeRecurringSchema, request.body ?? {});
      const idempotencyKey =
        readIdempotencyKey(request.headers['idempotency-key']) ?? `REC-EXEC-${params.templateId}-${Date.now()}`;
      return executeRecurringTemplate(app.db, {
        ...ctx.audit,
        companyId: params.companyId,
        templateId: params.templateId,
        runDate: body.runDate ?? null,
        idempotencyKey,
      });
    },
  );
};
