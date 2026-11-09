import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { parseInput } from '../validation.ts';
import { getAuth } from '../auth/context.ts';
import { truncateUserAgent } from '../auth/tokens.ts';
import {
  createFixedAsset,
  disposeFixedAsset,
  listFixedAssets,
  runFixedAssetDepreciation,
} from '../ledger/fixedAssetService.ts';

const companyParams = z.object({ companyId: z.string().uuid() });
const assetParams = z.object({ companyId: z.string().uuid(), assetId: z.string().uuid() });

const createAssetSchema = z.object({
  assetCode: z.string().trim().min(1).max(60),
  nameEn: z.string().trim().min(1).max(200),
  nameBn: z.string().trim().max(200).optional().nullable(),
  assetCategory: z.enum([
    'BUILDING',
    'PLANT_MACHINERY',
    'OFFICE_EQUIPMENT',
    'FURNITURE',
    'VEHICLES',
    'COMPUTERS',
  ]),
  acquisitionDate: z.string().min(10).max(10),
  originalCostBdt: z.string().min(1).max(30),
  salvageValueBdt: z.string().max(30).optional(),
  usefulLifeMonths: z.number().int().min(1).max(1200),
  depreciationMethod: z.enum(['STRAIGHT_LINE', 'REDUCING_BALANCE']),
  depreciationRateBps: z.number().int().min(0).max(10000),
  taxWdvRateBps: z.number().int().min(0).max(10000).optional(),
  branchId: z.string().uuid().optional().nullable(),
  assetAccountId: z.string().uuid(),
  accumulatedDepreciationAccountId: z.string().uuid(),
  depreciationExpenseAccountId: z.string().uuid(),
});

const depreciationRunSchema = z.object({
  periodId: z.string().uuid(),
  runDate: z.string().min(10).max(10).optional(),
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
    '/companies/:companyId/fixed-assets',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      return listFixedAssets(app.db, companyId);
    },
  );

  app.post(
    '/companies/:companyId/fixed-assets',
    { config: { auth: { mode: 'company', permission: 'MANAGE_MASTERS_AND_COA' } } },
    async (request, reply) => {
      const auth = getAuth(request);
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
      return reply.code(201).send(created);
    },
  );

  app.post(
    '/companies/:companyId/fixed-assets/depreciation-run',
    { config: { auth: { mode: 'company', permission: 'POST_TO_GL' } } },
    async (request) => {
      const auth = getAuth(request);
      const { companyId } = parseInput(companyParams, request.params);
      const body = parseInput(depreciationRunSchema, request.body);
      return runFixedAssetDepreciation(app.db, {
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
    '/companies/:companyId/fixed-assets/:assetId/dispose',
    { config: { auth: { mode: 'company', permission: 'POST_TO_GL' } } },
    async (request) => {
      const auth = getAuth(request);
      const { companyId, assetId } = parseInput(assetParams, request.params);
      const body = parseInput(disposeAssetSchema, request.body);
      return disposeFixedAsset(app.db, {
        organisationId: auth.company!.organisationId,
        companyId,
        assetId,
        actorUserId: auth.user.id,
        sessionId: auth.session.id,
        ip: request.ip,
        userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
        requestId: request.id,
        ...body,
      });
    },
  );
};
