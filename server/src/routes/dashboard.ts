import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { getAuth } from '../auth/context.ts';
import { isValidIsoDate } from '../company/dates.ts';
import { AppError } from '../errors.ts';
import { getDashboardSnapshot } from '../reports/dashboardSnapshotService.ts';
import { parseInput } from '../validation.ts';

const companyParams = z.object({
  companyId: z.string().uuid(),
});

const snapshotQuerySchema = z.object({
  asOf: z.string().min(10).max(10).optional(),
});

export const dashboardRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    '/companies/:companyId/dashboard/snapshot',
    { config: { auth: { mode: 'company' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(snapshotQuerySchema, request.query);
      if (query.asOf !== undefined && !isValidIsoDate(query.asOf)) {
        throw new AppError(400, 'INVALID_DATE', 'Use a real date in YYYY-MM-DD format.');
      }

      const auth = getAuth(request);
      const snapshot = await getDashboardSnapshot(app.db, {
        companyId,
        permissions: auth.permissions,
        pilotScopeProfile: app.pilotScopeProfile,
        nodeEnv: app.nodeEnv,
        ...(query.asOf !== undefined ? { asOf: query.asOf } : {}),
      });
      return { snapshot };
    },
  );
};
