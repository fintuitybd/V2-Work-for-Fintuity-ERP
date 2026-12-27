import type { FastifyPluginAsync } from 'fastify';
import { getAuth } from '../auth/context.ts';
import { getPracticePortfolio } from '../company/practicePortfolioService.ts';

export const practiceRoutes: FastifyPluginAsync = async (app) => {
  app.get('/practice/portfolio', { config: { auth: { mode: 'session' } } }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    return getPracticePortfolio(app.db, getAuth(request).user.id, app.pilotScopeProfile === 'full');
  });
};
