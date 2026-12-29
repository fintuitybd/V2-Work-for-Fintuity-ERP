import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { loadUserById, resolveCompanyAccess } from '../auth/access.ts';
import { hasDimensions } from '../auth/permissions.ts';
import { isSandboxIdentity } from '../auth/sandbox.ts';
import { generateToken, hashToken } from '../auth/tokens.ts';
import type { CompanyAccess } from '../auth/types.ts';
import { withTenantContext, type TenantContext } from '../db/transaction.ts';
import { AppError } from '../errors.ts';

export const scopes = ['sales:read', 'journals:write'] as const;
type Scope = (typeof scopes)[number];
export const credentialInput = z.strictObject({
  kind: z.enum(['api_key', 'oauth_client']),
  scopes: z.array(z.enum(scopes)).min(1).max(scopes.length),
  rateLimit: z.number().int().min(1).max(120).default(60),
});
function requireScopes(company: CompanyAccess, requested: readonly Scope[]) {
  for (const scope of requested) {
    const permitted =
      scope === 'sales:read'
        ? company.permissions.includes('VIEW_REPORTS') && !hasDimensions(company.customRole)
        : scope === 'journals:write' && company.permissions.includes('POST_TO_GL');
    if (!permitted)
      throw new AppError(403, 'INSUFFICIENT_SCOPE', 'The current company grant does not permit this operation.');
  }
}

export async function issueCredential(
  client: PoolClient,
  company: CompanyAccess,
  userId: string,
  input: z.infer<typeof credentialInput>,
) {
  requireScopes(company, input.scopes);
  const secret = generateToken();
  const { rows } = await client.query<{ id: string }>(
    `
 INSERT INTO api_credentials(company_id,user_id,kind,secret_hash,scopes,rate_limit)
 VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
    [company.id, userId, input.kind, hashToken(secret), [...new Set(input.scopes)], input.rateLimit],
  );
  const id = rows[0]!.id;
  const clientId = [company.organisationId, company.id, id].join('.');
  return input.kind === 'api_key'
    ? { id, apiKey: 'fk_' + clientId + '.' + secret }
    : { id, clientId, clientSecret: secret };
}

const invalid = () => new AppError(401, 'INVALID_CREDENTIAL', 'A valid public API credential is required.');
const locator = z.tuple([z.uuid(), z.uuid(), z.uuid(), z.string().regex(/^[\w-]{43}$/)]);
interface Grant extends TenantContext {
  credentialId: string;
  userId: string;
  scopes: Scope[];
}

type Mode = 'api_key' | 'oauth_client' | 'bearer';
// A locator only selects the RLS context. Check the verifier, owner and live
// company grant before authorizing any operation. Bearers share the client quota.
async function consume(pool: Pool, mode: Mode, value: string): Promise<Grant> {
  const parsed = locator.safeParse(value.split('.'));
  if (!parsed.success) throw invalid();
  const [organisationId, companyId, credentialId, secret] = parsed.data;
  const ctx = { companyId, organisationId };
  return withTenantContext(pool, ctx, async (client) => {
    const result = await client.query<{ user_id: string; scopes: Scope[]; requests: number; rate_limit: number }>(
      `
 UPDATE api_credentials c SET
 window_start=CASE WHEN window_start <= statement_timestamp()-interval '1 minute' THEN statement_timestamp() ELSE window_start END,
 requests=CASE WHEN window_start <= statement_timestamp()-interval '1 minute' THEN 1 ELSE requests+1 END
 ${mode === 'bearer' ? 'FROM oauth_access_tokens t' : ''}
 WHERE c.company_id=$1 AND c.id=$2 AND c.kind=$3 AND c.revoked_at IS NULL
 AND ${
   mode === 'bearer'
     ? `t.company_id=c.company_id AND t.credential_id=c.id AND t.token_hash=$4
 AND t.expires_at>statement_timestamp() AND t.scopes <@ c.scopes`
     : 'c.secret_hash=$4'
 }
 RETURNING c.user_id,${mode === 'bearer' ? 't' : 'c'}.scopes,c.requests,c.rate_limit`,
      [companyId, credentialId, mode === 'bearer' ? 'oauth_client' : mode, hashToken(secret)],
    );
    const row = result.rows[0];
    if (!row) throw invalid();
    if (row.requests > row.rate_limit)
      throw new AppError(429, 'RATE_LIMITED', 'The credential minute quota was exhausted.');
    return { ...ctx, credentialId, userId: row.user_id, scopes: row.scopes };
  });
}

async function activeCompany(client: PoolClient, grant: Grant) {
  const user = await loadUserById(client, grant.userId);
  if (!user?.emailVerifiedAt || user.status !== 'ACTIVE' || isSandboxIdentity(user.email)) throw invalid();
  const company = await resolveCompanyAccess(client, grant.userId, grant.companyId);
  if (!company || company.organisationId !== grant.organisationId) throw invalid();
  return company;
}

export async function exchangeClientCredentials(pool: Pool, authorization: string | undefined, requested?: string) {
  const basic = /^Basic ([A-Za-z0-9+/]+=*)$/i.exec(authorization ?? '');
  if (!basic) throw invalid();
  const pair = Buffer.from(basic[1]!, 'base64').toString('utf8').split(':');
  if (pair.length !== 2 || pair[0]!.split('.').length !== 3 || pair[1]!.includes('.')) throw invalid();
  const grant = await consume(pool, 'oauth_client', pair.join('.'));
  const selected = requested === undefined ? grant.scopes : [...new Set(requested.split(' '))];
  if (!selected.every((scope): scope is Scope => grant.scopes.some((allowed) => allowed === scope)))
    throw new AppError(400, 'INVALID_SCOPE', 'Scope is not granted.');
  return withTenantContext(pool, grant, async (client) => {
    const company = await activeCompany(client, grant);
    requireScopes(company, selected);
    const secret = generateToken();
    await client.query('DELETE FROM oauth_access_tokens WHERE company_id=$1 AND expires_at<=now()', [grant.companyId]);
    await client.query(
      'INSERT INTO oauth_access_tokens(company_id,credential_id,token_hash,scopes) VALUES($1,$2,$3,$4)',
      [grant.companyId, grant.credentialId, hashToken(secret), selected],
    );
    return {
      access_token: 'ft_' + [grant.organisationId, grant.companyId, grant.credentialId, secret].join('.'),
      token_type: 'Bearer',
      expires_in: 3600,
      scope: selected.join(' '),
    };
  });
}

export async function withApiGrant<T>(
  pool: Pool,
  headers: { authorization?: string | undefined; 'x-api-key'?: string | string[] | undefined },
  companyId: string,
  scope: Scope,
  run: (client: PoolClient, company: CompanyAccess, grant: Grant) => Promise<T>,
) {
  const key = headers['x-api-key'];
  const bearer = /^Bearer ft_(\S+)$/i.exec(headers.authorization ?? '');
  if (key !== undefined && headers.authorization !== undefined) throw invalid();
  const grant =
    typeof key === 'string' && key.startsWith('fk_')
      ? await consume(pool, 'api_key', key.slice(3))
      : bearer
        ? await consume(pool, 'bearer', bearer[1]!)
        : null;
  if (!grant) throw invalid();
  if (grant.companyId !== companyId || !grant.scopes.includes(scope))
    throw new AppError(403, 'INSUFFICIENT_SCOPE', 'The credential does not grant this company and scope.');
  return withTenantContext(pool, grant, async (client) => {
    const company = await activeCompany(client, grant);
    requireScopes(company, [scope]);
    return run(client, company, grant);
  });
}
