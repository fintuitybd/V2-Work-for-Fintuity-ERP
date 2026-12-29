import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { writeAuditEvent } from '../auth/audit.ts';
import { getAuth, withRequestTenantContext } from '../auth/context.ts';
import { isSandboxIdentity } from '../auth/sandbox.ts';
import { truncateUserAgent } from '../auth/tokens.ts';
import type { AppConfig } from '../config.ts';
import { AppError } from '../errors.ts';
import { readIdempotencyKey } from '../idempotency.ts';
import { postJournalWithinTransaction } from '../ledger/ledgerService.ts';
import {
  credentialInput,
  exchangeClientCredentials,
  issueCredential,
  withApiGrant,
} from '../platform/apiKeyService.ts';
import { generateOpenApi, invoiceQuery, operations, tokenForm, tokenPath } from '../platform/openapiRegistry.ts';
import { subscribe, subscriptionInput } from '../platform/webhookService.ts';

const base = '/api/v1/companies/:companyId/integrations';
const publicRoute = { config: { auth: { mode: 'public' } } } as const;
const self = { config: { auth: { mode: 'company', scope: 'journal' } } } as const;
const admin = { config: { auth: { mode: 'company', permission: 'MANAGE_USERS_AND_ORG' } } } as const;

export const publicApiV2: FastifyPluginAsync<{ config: AppConfig }> = async (app, { config }) => {
  function actor(request: FastifyRequest) {
    const { user, session, company } = getAuth(request);
    if (!company || !user.emailVerifiedAt || isSandboxIdentity(user.email) || config.sandbox?.userId === user.id)
      throw new AppError(403, 'FORBIDDEN', 'Verified company access is required.');
    return {
      company,
      audit: {
        actorUserId: user.id,
        companyId: company.id,
        organisationId: company.organisationId,
        sessionId: session.id,
        requestId: request.id,
        ip: request.ip,
      },
    };
  }

  app.post(base + '/credentials', self, async (request, reply) => {
    const { company, audit } = actor(request);
    const input = credentialInput.parse(request.body);
    const result = await withRequestTenantContext(request, app.db, async (client) => {
      const issued = await issueCredential(client, company, audit.actorUserId, input);
      await writeAuditEvent(client, {
        ...audit,
        action: 'api.credential_created',
        entityType: 'api_credential',
        entityId: issued.id,
        after: input,
      });
      return issued;
    });
    return reply.code(201).send(result);
  });
  app.post(base + '/webhooks', admin, async (request, reply) => {
    const { audit } = actor(request);
    const input = subscriptionInput.parse(request.body);
    const result = await withRequestTenantContext(request, app.db, async (client) => {
      const sub = await subscribe(client, config, audit.companyId, audit.actorUserId, input);
      await writeAuditEvent(client, {
        ...audit,
        action: 'api.webhook_created',
        entityType: 'webhook',
        entityId: sub.id,
        after: { events: input.events },
      });
      return sub;
    });
    return reply.code(201).send(result);
  });

  for (const kind of ['credentials', 'webhooks'] as const) {
    const credentials = kind === 'credentials';
    const table = credentials ? 'api_credentials' : 'webhook_subscriptions';
    app.post(
      base + '/' + kind + '/:id/revoke',
      { config: { auth: credentials ? self.config.auth : admin.config.auth } },
      async (request, reply) => {
        const { company, audit } = actor(request);
        const { id } = z.object({ id: z.uuid() }).parse(request.params);
        await withRequestTenantContext(request, app.db, async (client) => {
          const updated = await client.query(
            `UPDATE ${table} SET revoked_at=now() WHERE company_id=$1 AND id=$2 AND revoked_at IS NULL AND (user_id=$3 OR $4)`,
            [company.id, id, audit.actorUserId, company.permissions.includes('MANAGE_USERS_AND_ORG')],
          );
          if (!updated.rowCount) throw new AppError(404, 'NOT_FOUND', 'Integration not found.');
          await writeAuditEvent(client, {
            ...audit,
            action: credentials ? 'api.credential_revoked' : 'api.webhook_revoked',
            entityType: credentials ? 'api_credential' : 'webhook',
            entityId: id,
          });
        });
        return reply.code(204).send();
      },
    );
  }

  const spec = generateOpenApi();
  app.get('/api/v2/openapi.json', publicRoute, async () => spec);
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_request, body, done) =>
    done(null, new URLSearchParams(String(body))),
  );
  app.post('/api/v2' + tokenPath, { ...publicRoute, bodyLimit: 4096 }, async (request, reply) => {
    reply.header('Pragma', 'no-cache');
    const form = request.body;
    if (
      request.headers['x-api-key'] !== undefined ||
      !(form instanceof URLSearchParams) ||
      new Set(form.keys()).size !== form.size
    )
      return reply.code(400).send({ error: 'invalid_request' });
    if (form.get('grant_type') !== 'client_credentials')
      return reply.code(400).send({ error: 'unsupported_grant_type' });
    const parsed = tokenForm.safeParse(Object.fromEntries(form));
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' });
    try {
      return await exchangeClientCredentials(app.db, request.headers.authorization, parsed.data.scope);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      if (error.statusCode === 401)
        return reply.header('WWW-Authenticate', 'Basic realm="Fintuity"').code(401).send({ error: 'invalid_client' });
      if (error.statusCode === 429) return reply.code(429).send({ error: 'temporarily_unavailable' });
      return reply.code(400).send({ error: 'invalid_scope' });
    }
  });

  app.addHook('onSend', async (request, reply, payload) => {
    if (reply.statusCode === 401 && request.routeOptions.url?.startsWith('/api/v2/companies/')) {
      reply.header('WWW-Authenticate', 'Bearer realm="Fintuity"');
    }
    return payload;
  });
  const { invoices, postJournal } = operations;
  app.route({
    ...publicRoute,
    method: invoices.method,
    url: '/api/v2' + invoices.path,
    handler: async (request) => {
      const { companyId } = invoices.params.parse(request.params);
      const { after, limit } = invoiceQuery.parse(request.query);
      return withApiGrant(app.db, request.headers, companyId, invoices.scope, async (client) => {
        const { rows } = await client.query(
          `SELECT id,document_no AS "documentNumber",to_char(doc_date,'YYYY-MM-DD') AS date,currency,gross_poisha::text AS "grossMinor"
 FROM sales_documents WHERE company_id=$1 AND doc_type='SALES_INVOICE' AND status='POSTED' AND ($2::uuid IS NULL OR id>$2)
 ORDER BY id LIMIT $3`,
          [companyId, after ?? null, limit + 1],
        );
        return invoices.response.parse({
          invoices: rows.slice(0, limit),
          nextCursor: rows.length > limit ? rows[limit - 1].id : null,
        });
      });
    },
  });
  app.route({
    ...publicRoute,
    method: postJournal.method,
    url: '/api/v2' + postJournal.path,
    handler: async (request) => {
      const params = postJournal.params.parse(request.params);
      return withApiGrant(
        app.db,
        request.headers,
        params.companyId,
        postJournal.scope,
        async (client, company, grant) => {
          if (request.body !== undefined || Object.keys(request.query as object).length)
            throw new AppError(400, 'INVALID_REQUEST', 'Send only the journal path and headers.');
          const key = readIdempotencyKey(request.headers['idempotency-key']);
          if (!key) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Provide an Idempotency-Key.');
          try {
            const result = await postJournalWithinTransaction(client, {
              ...params,
              organisationId: company.organisationId,
              actorUserId: grant.userId,
              sessionId: null,
              ip: request.ip,
              userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
              requestId: request.id,
              scope: company.customRole,
              enforceApproval: true,
              restrictToManualJournal: true,
              idempotencyKey: key,
            });
            if (!result.replayed)
              await writeAuditEvent(client, {
                ...params,
                organisationId: company.organisationId,
                actorUserId: grant.userId,
                action: 'api.journal_posted',
                entityType: 'api_credential',
                entityId: grant.credentialId,
                after: { journalId: params.journalId },
                requestId: request.id,
              });
            return postJournal.response.parse({
              id: result.journal.id,
              journalNumber: result.journal.journalNumber,
              replayed: result.replayed,
            });
          } catch (error) {
            if (error instanceof AppError && error.code === 'IDEMPOTENCY_KEY_REUSED')
              throw new AppError(409, 'IDEMPOTENCY_KEY_CONFLICT', 'That key was already used for another journal.');
            throw error;
          }
        },
      );
    },
  });
};
