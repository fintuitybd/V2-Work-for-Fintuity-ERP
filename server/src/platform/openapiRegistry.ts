import { z } from 'zod';
import { scopes } from './apiKeyService.ts';
import { eventSchema, events } from './webhookService.ts';

export const tokenPath = '/oauth/token';
export const invoiceQuery = z.strictObject({
  after: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const tokenForm = z.strictObject({ grant_type: z.literal('client_credentials'), scope: z.string().optional() });
export const operations = {
  invoices: {
    path: '/companies/:companyId/invoices',
    method: 'GET',
    scope: 'sales:read',
    description: 'List posted invoices in UUID order. Pass nextCursor as after to fetch the next page.',
    params: z.strictObject({ companyId: z.uuid() }),
    response: z.strictObject({
      invoices: z.array(
        z.strictObject({
          id: z.uuid(),
          documentNumber: z.string(),
          date: z.iso.date(),
          currency: z.string(),
          grossMinor: z.string().regex(/^-?[0-9]+$/),
        }),
      ),
      nextCursor: z.uuid().nullable(),
    }),
  },
  postJournal: {
    path: '/companies/:companyId/journals/:journalId/post',
    method: 'POST',
    scope: 'journals:write',
    description:
      'Post an existing manual journal subject to company approvals and dimensions. Send no body and reuse the same Idempotency-Key only for the same journal.',
    params: z.strictObject({ companyId: z.uuid(), journalId: z.uuid() }),
    response: z.strictObject({ id: z.uuid(), journalNumber: z.string(), replayed: z.boolean() }),
  },
} as const;

function schema(value: z.ZodType) {
  const json = z.toJSONSchema(value);
  delete json.$schema;
  return json;
}
function jsonContent(value: z.ZodType) {
  return { 'application/json': { schema: schema(value) } };
}
const error = {
  description: 'Request rejected',
  content: jsonContent(
    z.object({
      code: z.string(),
      message: z.string(),
      traceId: z.string(),
      fieldErrors: z.record(z.string(), z.array(z.string())).optional(),
      details: z.unknown().optional(),
    }),
  ),
};

export function generateOpenApi() {
  const paths: Record<string, unknown> = {};
  for (const [operationId, op] of Object.entries(operations)) {
    const parameters: unknown[] = Object.keys(op.params.shape).map((name) => ({
      in: 'path',
      name,
      required: true,
      schema: schema(z.uuid()),
    }));
    if (op.method === 'GET')
      for (const [name, field] of Object.entries(invoiceQuery.shape))
        parameters.push({ in: 'query', name, schema: schema(field) });
    else
      parameters.push({
        in: 'header',
        name: 'Idempotency-Key',
        required: true,
        schema: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$' },
      });
    paths[op.path.replace(/:(\w+)/g, '{$1}')] = {
      [op.method.toLowerCase()]: {
        operationId,
        description: op.description,
        parameters,
        security: [{ apiKey: [] }, { oauth2: [op.scope] }],
        responses: {
          200: { description: 'Success', content: jsonContent(op.response) },
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
          429: error,
        },
      },
    };
  }
  paths[tokenPath] = {
    post: {
      operationId: 'exchangeCredentials',
      security: [{ clientBasic: [] }],
      requestBody: { required: true, content: { 'application/x-www-form-urlencoded': { schema: schema(tokenForm) } } },
      responses: {
        200: {
          description: 'One-hour access token',
          content: jsonContent(
            z.object({
              access_token: z.string(),
              token_type: z.literal('Bearer'),
              expires_in: z.number(),
              scope: z.string(),
            }),
          ),
        },
        default: { description: 'OAuth error', content: jsonContent(z.object({ error: z.string() })) },
      },
    },
  };
  return {
    openapi: '3.1.0',
    info: {
      title: 'Fintuity public API',
      version: '2.0.0',
      description:
        'Each key or OAuth client has a shared request quota per minute. API keys require the scope shown for OAuth. ' +
        'Use an authenticated session and CSRF token under /api/v1/companies/{companyId}/integrations to provision access. ' +
        'POST /credentials with kind (api_key or oauth_client), scopes and optional rateLimit (1–120, default 60). ' +
        'Administrators can POST /webhooks with an approved HTTPS endpoint and events. Save the returned id and one-time secret. ' +
        'POST /credentials/{id}/revoke or /webhooks/{id}/revoke to disable access.',
    },
    servers: [{ url: '/api/v2' }],
    paths,
    components: {
      securitySchemes: {
        apiKey: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
        clientBasic: { type: 'http', scheme: 'basic' },
        oauth2: {
          type: 'oauth2',
          flows: {
            clientCredentials: {
              tokenUrl: '/api/v2' + tokenPath,
              scopes: { [scopes[0]]: 'Read posted sales invoices', [scopes[1]]: 'Post manual journals' },
            },
          },
        },
      },
    },
    webhooks: Object.fromEntries(
      events.map((type) => [
        type,
        {
          post: {
            description:
              'Verify sha256= plus lowercase hex HMAC-SHA256 of the raw request body using the issued secret as UTF-8. Deduplicate deliveries by event id.',
            parameters: [
              {
                in: 'header',
                name: 'X-Fintuity-Signature',
                required: true,
                schema: { type: 'string', pattern: '^sha256=[a-f0-9]{64}$' },
              },
            ],
            requestBody: { required: true, content: jsonContent(eventSchema.extend({ type: z.literal(type) })) },
            responses: { '2XX': { description: 'Delivery accepted' } },
          },
        },
      ]),
    ),
  };
}
