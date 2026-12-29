import { startSso, validateCallback } from '../auth/ssoService.ts';
import { directoryForBearer, provision } from '../auth/scimService.ts';
import { readCookie, serializeCookie } from '../auth/tokens.ts';
import type { FastifyPluginAsync, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { AppError } from '../errors.ts';
import { parseInput } from '../validation.ts';
import { withOrganisationContext } from '../db/transaction.ts';
import { writeAuditEvent } from '../auth/audit.ts';
import { getAuth } from '../auth/context.ts';
import { finishLogin } from '../auth/loginService.ts';
import { encryptionKey, enrollment, invalidFactor, mfaStatus } from '../auth/mfaService.ts';
import { isSandboxIdentity } from '../auth/sandbox.ts';
import { hashToken, truncateUserAgent } from '../auth/tokens.ts';
import { rateLimitOrThrow, setSessionCookies, type AuthRoutesOptions } from './auth.ts';

const session = { config: { auth: { mode: 'session' } } } as const;
const publicRoute = { config: { auth: { mode: 'public' } } } as const;
const challenge = z.string().min(32).max(100);
const code = z.string().trim().min(1).max(64);
const credential = z
  .object({ id: z.string().min(1).max(2048), response: z.record(z.string(), z.unknown()) })
  .passthrough();
function context(req: FastifyRequest) {
  return { ip: req.ip, userAgent: truncateUserAgent(req.headers['user-agent']) ?? null, requestId: req.id };
}

export const ssoAndMfaRoutes: FastifyPluginAsync<AuthRoutesOptions> = async (app, { config }) => {
  function personal(req: FastifyRequest) {
    const auth = getAuth(req);
    if (isSandboxIdentity(auth.user.email) || auth.user.id === config.sandbox?.userId)
      throw new AppError(403, 'FORBIDDEN', 'Security settings are unavailable in the sandbox.');
    return auth;
  }
  app.get('/api/v1/auth/mfa', session, async (req) => mfaStatus(app.db, personal(req).user.id));
  app.post('/api/v1/auth/mfa/enroll', session, async (req) => enrollment(app.db, config, personal(req), 'enroll'));
  app.post('/api/v1/auth/mfa/confirm', session, async (req, reply) => {
    const auth = personal(req);
    await rateLimitOrThrow(reply, app.db, 'mfa:confirm:' + auth.user.id, 10, 5);
    return enrollment(app.db, config, auth, 'enroll', parseInput(z.object({ challenge, code }), req.body));
  });
  app.post('/api/v1/auth/webauthn/register/options', session, async (req) =>
    enrollment(app.db, config, personal(req), 'register'),
  );
  app.post('/api/v1/auth/webauthn/register/verify', session, async (req) => {
    const body = parseInput(z.object({ challenge, credential }), req.body);
    return enrollment(app.db, config, personal(req), 'register', {
      challenge: body.challenge,
      credential: body.credential as unknown as RegistrationResponseJSON,
    });
  });

  // Password and SSO challenges carry authentication options when passkeys are available.
  app.post('/api/v1/auth/mfa/verify', publicRoute, async (req, reply) => {
    const body = parseInput(
      z.object({ challenge, code: code.optional(), credential: credential.optional() }),
      req.body,
    );
    await rateLimitOrThrow(reply, app.db, 'mfa:ip:' + req.ip, 60, 5);
    const {
      rows: [pending],
    } = await app.db.query<{ user_id: string }>(
      "SELECT user_id FROM identity_challenges WHERE token_hash=$1 AND purpose='login' AND expires_at>now()",
      [hashToken(body.challenge)],
    );
    if (!pending) throw invalidFactor();
    await rateLimitOrThrow(reply, app.db, 'mfa:verify:' + pending.user_id, 10, 5);
    const result = await finishLogin(app.db, config, pending.user_id, context(req), {
      proof: {
        challenge: body.challenge,
        code: body.code,
        credential: body.credential as unknown as AuthenticationResponseJSON | undefined,
      },
    });
    if (!('issued' in result)) throw invalidFactor();
    setSessionCookies(reply, config, result.issued);
    return { verified: true, recoveryCodes: result.recoveryCodes };
  });

  const policy = '/api/v1/organisations/:organisationId/mfa';
  app.get(policy, { config: { auth: { mode: 'organisation' } } }, async (req) => {
    const { organisationId } = personal(req).membership!;
    return withOrganisationContext(
      app.db,
      { organisationId },
      async (client) =>
        (await client.query('SELECT mfa_required AS required FROM organisations WHERE id=$1', [organisationId]))
          .rows[0],
    );
  });
  app.put(policy, { config: { auth: { mode: 'organisation', permission: 'MANAGE_USERS_AND_ORG' } } }, async (req) => {
    const auth = personal(req);
    const { organisationId } = auth.membership!;
    const { required } = parseInput(z.object({ required: z.boolean() }), req.body);
    if (required) encryptionKey(config);
    return withOrganisationContext(app.db, { organisationId }, async (client) => {
      await client.query('UPDATE organisations SET mfa_required=$2 WHERE id=$1', [organisationId, required]);
      await writeAuditEvent(client, {
        organisationId,
        actorUserId: auth.user.id,
        sessionId: auth.session.id,
        action: 'auth.mfa.policy',
        entityType: 'organisation',
        entityId: organisationId,
        after: { required },
      });
      return { required };
    });
  });

  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) =>
    done(null, Object.fromEntries(new URLSearchParams(String(body)))),
  );
  app.addContentTypeParser('application/scim+json', { parseAs: 'string' }, app.getDefaultJsonParser('error', 'error'));

  app.post('/api/v1/auth/sso/start', publicRoute, async (req, reply) => {
    await rateLimitOrThrow(reply, app.db, 'sso:start:' + req.ip, 30, 5);
    const input = parseInput(z.object({ email: z.email().max(320), protocol: z.enum(['saml', 'oidc']) }), req.body);
    const { browser, url } = await startSso(app.db, config, input.email, input.protocol);
    const cookie = serializeCookie('sso_browser', browser, {
      httpOnly: true,
      secure: config.cookieSecure,
      maxAgeSeconds: 300,
      sameSite: 'Lax',
    });
    reply.header(
      'set-cookie',
      input.protocol === 'saml' && config.cookieSecure ? cookie.replace('SameSite=Lax', 'SameSite=None') : cookie,
    );
    return { url };
  });
  async function callback(req: FastifyRequest, reply: FastifyReply, protocol: 'oidc' | 'saml') {
    const params = parseInput(z.record(z.string(), z.string()), protocol === 'saml' ? req.body : req.query);
    const state = parseInput(challenge, protocol === 'saml' ? params.RelayState : params.state);
    const ticket = await validateCallback(
      app.db,
      config,
      protocol,
      readCookie(req.headers.cookie, 'sso_browser'),
      state,
      params,
    );
    reply.header(
      'set-cookie',
      serializeCookie('sso_ticket', ticket, {
        httpOnly: true,
        secure: config.cookieSecure,
        maxAgeSeconds: 300,
        sameSite: 'Lax',
      }),
    );
    return reply.redirect(config.appOrigin + '/login?enterprise=1', 303);
  }
  app.get('/api/v1/auth/sso/oidc/callback', publicRoute, async (req, reply) => callback(req, reply, 'oidc'));
  app.post('/api/v1/auth/sso/saml/callback', publicRoute, async (req, reply) => callback(req, reply, 'saml'));
  app.post('/api/v1/auth/sso/complete', publicRoute, async (req, reply) => {
    const ticket = readCookie(req.headers.cookie, 'sso_ticket');
    if (!ticket) throw invalidFactor();
    const {
      rows: [record],
    } = await app.db.query(
      "DELETE FROM identity_challenges WHERE token_hash=$1 AND purpose='sso' AND user_id IS NOT NULL AND expires_at>now() RETURNING user_id,data",
      [hashToken(ticket)],
    );
    if (!record?.data.membershipId) throw invalidFactor();
    const result = await finishLogin(app.db, config, record.user_id, context(req), {
      membershipId: record.data.membershipId,
    });
    if ('challenge' in result) return reply.code(202).send(result);
    setSessionCookies(reply, config, result.issued);
    return { verified: true };
  });

  for (const resource of ['Users', 'Groups'] as const) {
    for (const single of [false, true]) {
      app.route({
        url: '/scim/v2/' + resource + (single ? '/:id' : ''),
        method: single ? ['GET', 'PUT', 'PATCH', 'DELETE'] : ['GET', 'POST'],
        ...publicRoute,
        async handler(req, reply) {
          reply.type('application/scim+json');
          try {
            const entry = directoryForBearer(config.enterpriseDirectory ?? [], req.headers.authorization);
            const id = single ? parseInput(z.object({ id: z.uuid() }), req.params).id : undefined;
            const result = await withOrganisationContext(app.db, { organisationId: entry.organisationId }, (client) =>
              provision(client, entry, resource, req.method, id, req.body, req.query),
            );
            if (req.method === 'DELETE') return reply.code(204).send();
            if (req.method === 'POST') reply.code(201);
            return result;
          } catch (error) {
            const duplicate = (error as { code?: string }).code === '23505';
            if (!(error instanceof AppError) && !duplicate) throw error;
            const status = error instanceof AppError ? error.statusCode : 409;
            if (status === 401) reply.header('www-authenticate', 'Bearer');
            return reply.code(status).send({
              schemas: ['urn:ietf:params:scim:api:messages:2.0:Error'],
              status: String(status),
              detail: error instanceof AppError ? error.message : 'Directory conflict.',
            });
          }
        },
      });
    }
  }
};
