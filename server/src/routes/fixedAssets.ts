import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AppError } from '../errors.ts';
import { parseInput } from '../validation.ts';
import { getAuth } from '../auth/context.ts';
import { truncateUserAgent } from '../auth/tokens.ts';
import { fixedAssetRollforwardCsv, getFixedAssetRollforward } from '../ledger/fixedAssetHistory.ts';
import {
  createFixedAsset,
  disposeFixedAsset,
  listFixedAssets,
  previewFixedAssetDepreciation,
  runFixedAssetDepreciation,
  reverseFixedAssetEvent,
} from '../ledger/fixedAssetService.ts';

function requireVerifiedEmail(auth: ReturnType<typeof getAuth>): void {
  if (!auth.user.emailVerifiedAt) {
    throw new AppError(
      403,
      'EMAIL_VERIFICATION_REQUIRED',
      'Verify your email address before modifying fixed assets or posting depreciation.',
    );
  }
}

function optionalIdempotencyKey(header: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(header) ? header[0] : header;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

const companyParams = z.object({ companyId: z.string().uuid() });
const assetParams = z.object({ companyId: z.string().uuid(), assetId: z.string().uuid() });

const createAssetSchema = z.object({
  assetCode: z.string().trim().min(1).max(60),
  nameEn: z.string().trim().min(1).max(200),
  nameBn: z.string().trim().max(200).optional().nullable(),
  assetCategory: z.enum(['BUILDING', 'PLANT_MACHINERY', 'OFFICE_EQUIPMENT', 'FURNITURE', 'VEHICLES', 'COMPUTERS']),
  acquisitionDate: z.string().min(10).max(10),
  originalCostBdt: z.string().min(1).max(30),
  salvageValueBdt: z.string().max(30).optional(),
  usefulLifeMonths: z.number().int().min(1).max(1200),
  depreciationMethod: z.enum(['STRAIGHT_LINE', 'REDUCING_BALANCE', 'WRITTEN_DOWN_VALUE']),
  depreciationRateBps: z.number().int().min(0).max(10000),
  taxWdvRateBps: z.number().int().min(0).max(10000).optional(),
  branchId: z.string().uuid().optional().nullable(),
  assetAccountId: z.string().uuid(),
  accumulatedDepreciationAccountId: z.string().uuid(),
  depreciationExpenseAccountId: z.string().uuid(),
  importRow: z.literal(true).optional(),
  voucherJournalId: z.string().uuid().optional(),
  opening: z
    .object({
      accumulatedBdt: z.string().min(1).max(30),
      taxWdvBdt: z.string().min(1).max(30),
      monthsDepreciated: z.number().int().min(0).max(1200),
    })
    .optional(),
});

const depreciationRunSchema = z.object({
  periodId: z.string().uuid(),
  runDate: z.string().min(10).max(10).optional(),
  previewToken: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});

const disposeAssetSchema = z.object({
  disposalDate: z.string().min(10).max(10),
  proceedsBdt: z.string().min(1).max(30),
  bankAccountId: z.string().uuid(),
  gainAccountId: z.string().uuid().optional(),
  lossAccountId: z.string().uuid().optional(),
  notes: z.string().max(500).optional(),
});

export const fixedAssetRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    '/companies/:companyId/fixed-assets/rollforward',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request, reply) => {
      const { companyId } = parseInput(companyParams, request.params);
      const { from, to, format } = parseInput(
        z.object({
          from: z.string(),
          to: z.string(),
          format: z.enum(['csv']).optional(),
        }),
        request.query,
      );
      const report = await getFixedAssetRollforward(app.db, companyId, from, to);
      if (format === 'csv') {
        return reply
          .type('text/csv; charset=utf-8')
          .header('Content-Disposition', `attachment; filename="fixed-asset-rollforward-${from}-${to}.csv"`)
          .send(fixedAssetRollforwardCsv(report));
      }
      return report;
    },
  );

  app.get(
    '/companies/:companyId/fixed-assets',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      return listFixedAssets(app.db, companyId);
    },
  );

  app.post(
    '/companies/:companyId/fixed-assets/reverse',
    { config: { auth: { mode: 'company', permission: 'REVERSE_POSTED_JOURNAL' } } },
    async (request) => {
      const auth = getAuth(request);
      requireVerifiedEmail(auth);
      const { companyId } = parseInput(companyParams, request.params);
      const body = parseInput(
        z.object({
          eventId: z.string().uuid(),
          kind: z.enum(['DEPRECIATION', 'DISPOSAL']),
          reason: z.string().trim().min(3).max(500),
        }),
        request.body,
      );
      return reverseFixedAssetEvent(app.db, {
        organisationId: auth.company!.organisationId,
        companyId,
        actorUserId: auth.user.id,
        sessionId: auth.session.id,
        ip: request.ip,
        userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
        requestId: request.id,
        ...body,
      });
    },
  );

  app.post(
    '/companies/:companyId/fixed-assets',
    { config: { auth: { mode: 'company', permission: 'MANAGE_MASTERS_AND_COA' } } },
    async (request, reply) => {
      const auth = getAuth(request);
      requireVerifiedEmail(auth);
      const { companyId } = parseInput(companyParams, request.params);
      const body = parseInput(createAssetSchema, request.body);
      const created = await createFixedAsset(app.db, {
        organisationId: auth.company!.organisationId,
        companyId,
        actorUserId: auth.user.id,
        sessionId: auth.session.id,
        ip: request.ip,
        userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
        requestId: request.id,
        ...body,
      });
      return reply.code(created.replayed ? 200 : 201).send(created);
    },
  );

  app.post(
    '/companies/:companyId/fixed-assets/depreciation-preview',
    { config: { auth: { mode: 'company', permission: 'POST_TO_GL' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const { periodId, runDate } = parseInput(depreciationRunSchema, request.body);
      return previewFixedAssetDepreciation(app.db, { companyId, periodId, ...(runDate ? { runDate } : {}) });
    },
  );

  app.post(
    '/companies/:companyId/fixed-assets/depreciation-run',
    { config: { auth: { mode: 'company', permission: 'POST_TO_GL' } } },
    async (request) => {
      const auth = getAuth(request);
      requireVerifiedEmail(auth);
      const { companyId } = parseInput(companyParams, request.params);
      const body = parseInput(depreciationRunSchema, request.body);
      const idempotencyKey = optionalIdempotencyKey(request.headers['idempotency-key']);
      return runFixedAssetDepreciation(app.db, {
        organisationId: auth.company!.organisationId,
        companyId,
        actorUserId: auth.user.id,
        sessionId: auth.session.id,
        ip: request.ip,
        userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
        requestId: request.id,
        ...(idempotencyKey ? { idempotencyKey } : {}),
        ...body,
      });
    },
  );

  app.post(
    '/companies/:companyId/fixed-assets/:assetId/dispose',
    { config: { auth: { mode: 'company', permission: 'POST_TO_GL' } } },
    async (request) => {
      const auth = getAuth(request);
      requireVerifiedEmail(auth);
      const { companyId, assetId } = parseInput(assetParams, request.params);
      const body = parseInput(disposeAssetSchema, request.body);
      const idempotencyKey = optionalIdempotencyKey(request.headers['idempotency-key']);
      return disposeFixedAsset(app.db, {
        organisationId: auth.company!.organisationId,
        companyId,
        assetId,
        actorUserId: auth.user.id,
        sessionId: auth.session.id,
        ip: request.ip,
        userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
        requestId: request.id,
        ...(idempotencyKey ? { idempotencyKey } : {}),
        ...body,
      });
    },
  );
};
