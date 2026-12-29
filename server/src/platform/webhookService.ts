import { createHmac, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { loadUserById, resolveCompanyAccess } from '../auth/access.ts';
import type { AppConfig } from '../config.ts';
import { withTenantContext } from '../db/transaction.ts';
import { AppError } from '../errors.ts';
import { enqueueTenantJob } from '../jobs/queue.ts';
import type { TenantJobHandlerContext } from '../jobs/worker.ts';

export const WEBHOOK_QUEUE = 'webhook.delivery';
export const events = ['invoice.posted', 'payment.received', 'journal.posted', 'period.closed'] as const;
export const subscriptionInput = z.strictObject({
  endpoint: z.string().max(2048),
  events: z.array(z.enum(events)).min(1).max(events.length),
});
export const eventSchema = z.strictObject({
  id: z.uuid(),
  type: z.enum(events),
  companyId: z.uuid(),
  resourceId: z.uuid(),
  occurredAt: z.iso.datetime(),
});
const payloadSchema = z.strictObject({ subscriptionId: z.uuid(), event: eventSchema });

function signingSecret(config: AppConfig, companyId: string, id: string) {
  if (!config.webhookSigningKey) throw new AppError(503, 'WEBHOOK_DISABLED', 'Webhook signing is not configured.');
  return createHmac('sha256', Buffer.from(config.webhookSigningKey, 'hex'))
    .update('webhook-v1:' + companyId + ':' + id)
    .digest('base64url');
}

export async function subscribe(
  client: PoolClient,
  config: AppConfig,
  companyId: string,
  userId: string,
  input: z.infer<typeof subscriptionInput>,
) {
  if (!config.webhookEndpoints.includes(input.endpoint))
    throw new AppError(400, 'ENDPOINT_NOT_ALLOWED', 'Choose a configured webhook endpoint.');
  const schema = config.jobQueueSchema;
  // jobQueueSchema is validated by loadConfig before use as an identifier.
  const installed = await client.query('SELECT to_regclass($1) AS id', [schema + '.queue']);
  if (
    !installed.rows[0].id ||
    !(await client.query(`SELECT 1 FROM "${schema}".queue WHERE name=$1`, [WEBHOOK_QUEUE])).rowCount
  )
    throw new AppError(503, 'WEBHOOK_DISABLED', 'Start the webhook worker before subscribing.');
  const id = randomUUID();
  const secret = signingSecret(config, companyId, id);
  const result = await client.query(
    `INSERT INTO webhook_subscriptions(id,company_id,user_id,endpoint,events,queue_schema)
 VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
    [id, companyId, userId, input.endpoint, input.events, schema],
  );
  if (!result.rowCount)
    throw new AppError(409, 'ALREADY_SUBSCRIBED', 'This endpoint already has an active subscription.');
  return { id, secret };
}

// The producer passes its own transaction client. Rollbacks also remove jobs.
// A retry retains the event id, timestamp and body. Only identifiers leave the ERP.
export async function publishEvent(
  client: PoolClient,
  companyId: string,
  type: (typeof events)[number],
  resourceId: string,
) {
  const { rows } = await client.query<{ id: string; organisation_id: string; queue_schema: string }>(
    `
 SELECT s.id,c.organisation_id,s.queue_schema FROM webhook_subscriptions s
 JOIN companies c ON c.id=s.company_id WHERE s.company_id=$1 AND revoked_at IS NULL AND $2=ANY(events)`,
    [companyId, type],
  );
  const event = { id: randomUUID(), type, companyId, resourceId, occurredAt: new Date().toISOString() };
  for (const sub of rows) {
    const job = await enqueueTenantJob(
      client,
      {
        companyId,
        organisationId: sub.organisation_id,
        queue: WEBHOOK_QUEUE,
        payload: { subscriptionId: sub.id, event },
      },
      { schema: sub.queue_schema },
    );
    if (!job) throw new Error('Unable to queue webhook.');
  }
}

export async function deliverWebhook(
  { pool, companyId, organisationId, payload }: TenantJobHandlerContext,
  config: AppConfig,
) {
  const { subscriptionId, event } = payloadSchema.parse(payload);
  if (event.companyId !== companyId) throw new Error('Invalid webhook tenant.');
  const endpoint = await withTenantContext(pool, { companyId, organisationId }, async (client) => {
    const {
      rows: [sub],
    } = await client.query<{ user_id: string; endpoint: string }>(
      `
 SELECT user_id,endpoint FROM webhook_subscriptions WHERE company_id=$1 AND id=$2 AND revoked_at IS NULL AND $3=ANY(events)`,
      [companyId, subscriptionId, event.type],
    );
    if (!sub) return;
    const user = await loadUserById(client, sub.user_id);
    const company = await resolveCompanyAccess(client, sub.user_id, companyId);
    if (
      user?.status === 'ACTIVE' &&
      user.emailVerifiedAt &&
      company?.organisationId === organisationId &&
      company.permissions.includes('MANAGE_USERS_AND_ORG')
    )
      return sub.endpoint;
  });
  if (!endpoint) return;
  if (!config.webhookEndpoints.includes(endpoint)) throw new Error('Webhook endpoint is no longer configured.');
  const body = JSON.stringify(event);
  const signature = createHmac('sha256', signingSecret(config, companyId, subscriptionId))
    .update(body)
    .digest('hex');
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Fintuity-Signature': 'sha256=' + signature },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    await response.body?.cancel();
    if (response.ok) return;
  } catch {
    // Never leak the destination or response into worker logs or job status.
  }
  throw new Error('Webhook delivery failed.');
}
