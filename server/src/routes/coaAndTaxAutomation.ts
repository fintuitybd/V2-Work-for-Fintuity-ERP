import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AppError } from '../errors.ts';
import { parseInput } from '../validation.ts';
import { getAuth } from '../auth/context.ts';
import { hasPermission, isRole } from '../auth/permissions.ts';
import { truncateUserAgent } from '../auth/tokens.ts';

function requireVerifiedEmail(auth: ReturnType<typeof getAuth>): void {
  if (!auth.user.emailVerifiedAt) {
    throw new AppError(
      403,
      'EMAIL_VERIFICATION_REQUIRED',
      'Verify your email address before modifying Chart of Accounts or tax rate configuration.',
    );
  }
}
import {
  ACCOUNT_SUB_CATEGORIES,
  ACCOUNT_TAX_CLASSIFICATIONS,
  ACCOUNT_TYPES,
  CONTROL_SUBLEDGERS,
  IFRS_CATEGORIES,
} from '../company/constants.ts';
import { COA_PRESET_CATALOG, resolvePresetKey } from '../company/defaultCoa.ts';
import {
  batchUpsertAccounts,
  preloadCoaForCompany,
  smartImportCoa,
  starterCoaCsvTemplate,
} from '../company/coaImportService.ts';
import {
  exportTaxRatesSampleCsv,
  getCompanyTaxRates,
  importCustomTaxRates,
  importLatestNbrTaxRates,
  parseTaxRatesCsv,
} from '../company/taxRateService.ts';

const companyParams = z.object({ companyId: z.string().uuid() });

const preloadSchema = z.object({
  preset: z
    .enum([
      'STANDARD_BD',
      'TRADING_DISTRIBUTION',
      'SERVICES_IT',
      'MANUFACTURING_RMG',
      'ECOMMERCE_FCOMMERCE',
      'PRACTICE_FIRM',
    ])
    .optional()
    .nullable(),
  autoActivateTaxPolicy: z.boolean().optional(),
});

const smartImportSchema = z.object({
  format: z.enum(['CSV', 'TSV', 'XLSX']),
  content: z.string().max(1_000_000).optional(),
  rows: z.array(z.record(z.string(), z.unknown())).max(1000).optional(),
  mode: z.enum(['SKIP_EXISTING', 'UPSERT', 'FAIL_ON_DUPLICATE']).optional(),
  dryRun: z.boolean().optional(),
  columnMap: z
    .object({
      code: z.string().optional(),
      nameEn: z.string().optional(),
      nameBn: z.string().optional(),
      accountType: z.string().optional(),
      subCategory: z.string().optional(),
      ifrsCategory: z.string().optional(),
      statementNoteRef: z.string().optional(),
      taxClassification: z.string().optional(),
      controlSubledger: z.string().optional(),
      parentCode: z.string().optional(),
      taxMapping: z.string().optional(),
      isActive: z.string().optional(),
    })
    .optional(),
});

const batchAccountsSchema = z.object({
  rows: z
    .array(
      z.object({
        id: z.string().uuid().optional().nullable(),
        code: z.string().trim().min(2).max(24),
        nameEn: z.string().trim().min(1).max(200),
        nameBn: z.string().trim().max(200).optional().nullable(),
        accountType: z.enum(ACCOUNT_TYPES),
        subCategory: z.enum(ACCOUNT_SUB_CATEGORIES),
        ifrsCategory: z.enum(IFRS_CATEGORIES).default('NA_BALANCE_SHEET'),
        statementNoteRef: z.string().trim().max(64).optional().nullable(),
        taxClassification: z.enum(ACCOUNT_TAX_CLASSIFICATIONS).optional(),
        parentId: z.string().uuid().optional().nullable(),
        parentCode: z.string().trim().max(32).optional().nullable(),
        controlSubledger: z.enum(CONTROL_SUBLEDGERS).default('NONE'),
        taxMapping: z.record(z.string(), z.string()).default({}),
        isActive: z.boolean().default(true),
      }),
    )
    .min(1)
    .max(500),
});

const importLatestTaxSchema = z.object({
  createMissingTaxAccounts: z.boolean().optional(),
});

const customTaxImportSchema = z.object({
  csvContent: z.string().max(200_000).optional(),
  rows: z
    .array(
      z.object({
        kind: z.enum(['VAT', 'VDS', 'TDS']),
        code: z.string().trim().min(1).max(80),
        ratePercent: z.union([z.string(), z.number()]),
        citation: z.string().trim().max(300).optional().nullable(),
        status: z.string().trim().max(32).optional().nullable(),
      }),
    )
    .optional(),
  sourceReference: z.string().trim().max(300).optional(),
  autoActivatePolicies: z.boolean().optional(),
});

export const coaAndTaxAutomationRoutes: FastifyPluginAsync = async (app) => {
  app.get('/companies/:companyId/coa/presets', { config: { auth: { mode: 'company' } } }, async (request) => {
    const params = parseInput(companyParams, request.params);
    const companyRes = await app.db.query<{ industry: string | null }>(`SELECT industry FROM companies WHERE id = $1`, [
      params.companyId,
    ]);
    return {
      presets: COA_PRESET_CATALOG,
      recommendedPreset: resolvePresetKey(undefined, companyRes.rows[0]?.industry ?? null),
    };
  });

  app.get(
    '/companies/:companyId/accounts/starter-template',
    { config: { auth: { mode: 'company' } } },
    async (request) => {
      parseInput(companyParams, request.params);
      const query = request.query as { preset?: string };
      return {
        filename: 'fintuity-bd-coa-starter-template.csv',
        content: starterCoaCsvTemplate(query?.preset),
      };
    },
  );

  app.post(
    '/companies/:companyId/accounts/preload',
    { config: { auth: { mode: 'company', permission: 'MANAGE_MASTERS_AND_COA' } } },
    async (request) => {
      const auth = getAuth(request);
      requireVerifiedEmail(auth);
      const params = parseInput(companyParams, request.params);
      const body = parseInput(preloadSchema, request.body ?? {});
      const companyRes = await app.db.query<{ industry: string | null }>(
        `SELECT industry FROM companies WHERE id = $1`,
        [params.companyId],
      );
      const canManageCompanySettings = Boolean(
        auth.role && isRole(auth.role) && hasPermission(auth.role, 'MANAGE_COMPANY_SETTINGS'),
      );
      return preloadCoaForCompany(app.db, {
        companyId: params.companyId,
        organisationId: auth.company!.organisationId,
        actorUserId: auth.user.id,
        actorRole: auth.role ?? null,
        actorName: auth.user.name,
        sessionId: auth.session.id,
        ip: request.ip,
        userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
        requestId: request.id,
        preset: body.preset ?? companyRes.rows[0]?.industry ?? 'STANDARD_BD',
        autoActivateTaxPolicy: canManageCompanySettings ? (body.autoActivateTaxPolicy ?? true) : false,
      });
    },
  );

  app.post(
    '/companies/:companyId/accounts/smart-import',
    { config: { auth: { mode: 'company', permission: 'MANAGE_MASTERS_AND_COA' } } },
    async (request) => {
      const auth = getAuth(request);
      requireVerifiedEmail(auth);
      const params = parseInput(companyParams, request.params);
      const body = parseInput(smartImportSchema, request.body);
      return smartImportCoa(app.db, {
        companyId: params.companyId,
        organisationId: auth.company!.organisationId,
        actorUserId: auth.user.id,
        sessionId: auth.session.id,
        ip: request.ip,
        userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
        requestId: request.id,
        format: body.format,
        ...(body.content !== undefined ? { content: body.content } : {}),
        ...(body.rows !== undefined ? { rows: body.rows } : {}),
        ...(body.mode !== undefined ? { mode: body.mode } : {}),
        ...(body.dryRun !== undefined ? { dryRun: body.dryRun } : {}),
        ...(body.columnMap !== undefined ? { columnMap: body.columnMap } : {}),
      });
    },
  );

  app.post(
    '/companies/:companyId/accounts/batch',
    { config: { auth: { mode: 'company', permission: 'MANAGE_MASTERS_AND_COA' } } },
    async (request) => {
      const auth = getAuth(request);
      requireVerifiedEmail(auth);
      const params = parseInput(companyParams, request.params);
      const body = parseInput(batchAccountsSchema, request.body);
      return batchUpsertAccounts(app.db, {
        companyId: params.companyId,
        organisationId: auth.company!.organisationId,
        actorUserId: auth.user.id,
        sessionId: auth.session.id,
        ip: request.ip,
        userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
        requestId: request.id,
        rows: body.rows,
      });
    },
  );

  app.get('/companies/:companyId/tax-rates', { config: { auth: { mode: 'company' } } }, async (request) => {
    const params = parseInput(companyParams, request.params);
    return { taxRates: await getCompanyTaxRates(app.db, params.companyId) };
  });

  app.get('/companies/:companyId/tax-rates/template', { config: { auth: { mode: 'company' } } }, async (request) => {
    parseInput(companyParams, request.params);
    return {
      filename: 'fintuity-nbr-tax-vat-rates-template.csv',
      content: exportTaxRatesSampleCsv(),
    };
  });

  app.post(
    '/companies/:companyId/tax-rates/import-latest',
    { config: { auth: { mode: 'company', permission: 'MANAGE_COMPANY_SETTINGS' } } },
    async (request) => {
      const auth = getAuth(request);
      requireVerifiedEmail(auth);
      const params = parseInput(companyParams, request.params);
      const body = parseInput(importLatestTaxSchema, request.body ?? {});
      return importLatestNbrTaxRates(app.db, {
        companyId: params.companyId,
        organisationId: auth.company!.organisationId,
        actorUserId: auth.user.id,
        sessionId: auth.session.id,
        ip: request.ip,
        userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
        requestId: request.id,
        createMissingTaxAccounts: body.createMissingTaxAccounts ?? true,
      });
    },
  );

  app.post(
    '/companies/:companyId/tax-rates/import',
    { config: { auth: { mode: 'company', permission: 'MANAGE_COMPANY_SETTINGS' } } },
    async (request) => {
      const auth = getAuth(request);
      requireVerifiedEmail(auth);
      const params = parseInput(companyParams, request.params);
      const body = parseInput(customTaxImportSchema, request.body);
      const rows = body.rows ?? (body.csvContent ? parseTaxRatesCsv(body.csvContent) : []);
      return importCustomTaxRates(app.db, {
        companyId: params.companyId,
        organisationId: auth.company!.organisationId,
        actorUserId: auth.user.id,
        sessionId: auth.session.id,
        ip: request.ip,
        userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
        requestId: request.id,
        rows,
        ...(body.sourceReference !== undefined ? { sourceReference: body.sourceReference } : {}),
        ...(body.autoActivatePolicies !== undefined ? { autoActivatePolicies: body.autoActivatePolicies } : {}),
      });
    },
  );
};
