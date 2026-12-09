import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { z } from 'zod';
import { isValidIsoDate } from '../../company/dates.ts';
import { withTenantContext } from '../../db/transaction.ts';
import { AppError } from '../../errors.ts';
import type { ReportScopeInput } from '../../reports/common.ts';
import { exportReportCsv } from '../../reports/export.ts';
import { getBalanceSheetReport, getProfitAndLossReport, getTrialBalanceReport } from '../../reports/statements.ts';
import type { TenantJobEnvelope } from '../queue.ts';

export const EXPORT_JOB_QUEUE = 'report.export';
export const EXPORT_JOB_DLQ = 'report.export.dlq';

const isoDateSchema = z.string().refine((value) => isValidIsoDate(value), {
  message: 'Expected a valid YYYY-MM-DD calendar date.',
});

const exportJobScopeSchema = z
  .object({
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
    asOf: isoDateSchema.optional(),
    periodId: z.string().uuid().optional(),
    branchId: z.union([z.string().uuid(), z.literal('UNASSIGNED')]).optional(),
  })
  .optional();

export const exportJobPayloadSchema = z.object({
  reportKey: z.enum(['trial-balance', 'profit-and-loss', 'balance-sheet']),
  scope: exportJobScopeSchema,
  requestedBy: z.string().trim().min(1).max(320).optional(),
});

export type ExportJobPayload = z.infer<typeof exportJobPayloadSchema>;

export interface ExportJobResult {
  reportKey: ExportJobPayload['reportKey'];
  filename: string;
  mimeType: 'text/csv; charset=utf-8';
  sha256: string;
  byteSize: number;
  rowCount: number;
  generatedAt: string;
}

function buildScopeInput(scope: ExportJobPayload['scope']): ReportScopeInput {
  if (!scope) return {};
  return {
    ...(scope.from ? { from: scope.from } : {}),
    ...(scope.to ? { to: scope.to } : {}),
    ...(scope.asOf ? { asOf: scope.asOf } : {}),
    ...(scope.periodId ? { periodId: scope.periodId } : {}),
    ...(scope.branchId ? { branchId: scope.branchId } : {}),
  };
}

function sanitizeFilenamePart(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'report';
}

export async function runExportJob(pool: Pool, envelope: TenantJobEnvelope<unknown>): Promise<ExportJobResult> {
  const parsed = exportJobPayloadSchema.safeParse(envelope.payload);
  if (!parsed.success) {
    throw new AppError(
      400,
      'INVALID_EXPORT_JOB_PAYLOAD',
      `Invalid export job payload: ${parsed.error.issues.map((i) => i.message).join('; ')}`,
    );
  }

  const payload = parsed.data;
  const scopeInput = buildScopeInput(payload.scope);

  return withTenantContext(
    pool,
    { companyId: envelope.companyId, organisationId: envelope.organisationId },
    async (client) => {
      let csv: string;
      let rowCount: number;
      let generatedAt: string;
      let periodSuffix: string;

      if (payload.reportKey === 'trial-balance') {
        const report = await getTrialBalanceReport(client, envelope.companyId, scopeInput);
        csv = exportReportCsv('TRIAL_BALANCE', report, {
          ...(payload.requestedBy ? { issuerLabel: `Job Runner (requestedBy=${payload.requestedBy})` } : {}),
        });
        rowCount = report.lineCount;
        generatedAt = report.generatedAt;
        periodSuffix = report.scope.periodCode ?? report.scope.to ?? 'period';
      } else if (payload.reportKey === 'profit-and-loss') {
        const report = await getProfitAndLossReport(client, envelope.companyId, scopeInput);
        csv = exportReportCsv('PROFIT_AND_LOSS', report, {
          ...(payload.requestedBy ? { issuerLabel: `Job Runner (requestedBy=${payload.requestedBy})` } : {}),
        });
        rowCount = report.sections.reduce((acc, section) => acc + section.lines.length, 0);
        generatedAt = report.generatedAt;
        periodSuffix = report.scope.periodCode ?? report.scope.to ?? 'period';
      } else {
        const report = await getBalanceSheetReport(client, envelope.companyId, scopeInput);
        csv = exportReportCsv('BALANCE_SHEET', report, {
          ...(payload.requestedBy ? { issuerLabel: `Job Runner (requestedBy=${payload.requestedBy})` } : {}),
        });
        rowCount = report.sections.reduce((acc, section) => acc + section.lines.length, 0);
        generatedAt = report.generatedAt;
        periodSuffix = report.scope.periodCode ?? report.scope.asOf ?? 'as-of';
      }

      const buffer = Buffer.from(csv, 'utf8');
      const sha256 = createHash('sha256').update(buffer).digest('hex');
      const filename = `${payload.reportKey}-${envelope.companyId.slice(0, 8)}-${sanitizeFilenamePart(periodSuffix)}.csv`;

      return {
        reportKey: payload.reportKey,
        filename,
        mimeType: 'text/csv; charset=utf-8',
        sha256,
        byteSize: buffer.byteLength,
        rowCount,
        generatedAt,
      };
    },
  );
}
