import type { Pool } from 'pg';
import { SAML, ValidateInResponseTo, type CacheProvider } from '@node-saml/node-saml';
import * as oidc from 'openid-client';
import { z } from 'zod';
import type { AppConfig, EnterpriseDirectory } from '../config.ts';
import { AppError } from '../errors.ts';
import { withOrganisationContext, withTransaction } from '../db/transaction.ts';
import { writeAuditEvent } from './audit.ts';
import { saveChallenge } from './mfaService.ts';
import { isSandboxIdentity } from './sandbox.ts';
import { generateToken, hashToken, normaliseEmail } from './tokens.ts';

function denied() {
  return new AppError(403, 'SSO_DENIED', 'Identity verification failed. Contact your administrator.');
}
export function verifiedEmail(entry: EnterpriseDirectory, value: unknown) {
  const parsed = z.email().max(320).safeParse(value);
  if (!parsed.success) throw denied();
  const email = normaliseEmail(parsed.data);
  if (email.split('@')[1] !== entry.verifiedDomain || isSandboxIdentity(email)) throw denied();
  return email;
}

type Protocol = 'oidc' | 'saml';
interface Flow {
  protocol: Protocol;
  domain: string;
  org: string;
  issuer: string;
  nonce: string;
  verifier: string;
}
const callback = (config: AppConfig, protocol: Protocol) =>
  config.appOrigin + '/api/v1/auth/sso/' + protocol + '/callback';
async function discover(provider: NonNullable<EnterpriseDirectory['oidc']>) {
  const client = await oidc.discovery(new URL(provider.issuer), provider.clientId, provider.clientSecret);
  oidc.enableNonRepudiationChecks(client);
  return client;
}

// A shared replay cache works across workers. Request IDs are additionally bound to the initiating browser flow.
function samlClient(pool: Pool, config: AppConfig, entry: EnterpriseDirectory, nonce: string) {
  const provider = entry.saml!;
  const keyFor = (key: string) => hashToken('saml:' + provider.issuer + ':' + key);
  const consume = async (key: string | null) => {
    if (!key) return null;
    const result = await pool.query(
      "DELETE FROM identity_challenges WHERE token_hash=$1 AND purpose='sso' AND data->>'nonce'=$2 AND expires_at>now() RETURNING data",
      [keyFor(key), nonce],
    );
    return result.rows[0]?.data.value ?? null;
  };
  const cacheProvider: CacheProvider = {
    async saveAsync(key, value) {
      await pool.query("INSERT INTO identity_challenges(token_hash,purpose,data) VALUES($1,'sso',$2)", [
        keyFor(key),
        { nonce, value },
      ]);
      return { value, createdAt: Date.now() };
    },
    async getAsync(key) {
      const result = await pool.query(
        "SELECT data FROM identity_challenges WHERE token_hash=$1 AND purpose='sso' AND data->>'nonce'=$2 AND expires_at>now()",
        [keyFor(key), nonce],
      );
      return result.rows[0]?.data.value ?? null;
    },
    removeAsync: consume,
    consumeAsync: consume,
    async saveIfAbsentAsync(key, value, expires) {
      const saved = await pool.query(
        "INSERT INTO identity_challenges(token_hash,purpose,data,expires_at) VALUES($1,'sso',$2,$3) ON CONFLICT DO NOTHING",
        [keyFor(key), { value }, new Date(expires)],
      );
      return Boolean(saved.rowCount);
    },
  };
  return new SAML({
    issuer: config.appOrigin,
    entryPoint: provider.entryPoint,
    idpIssuer: provider.issuer,
    idpCert: provider.idpCert,
    callbackUrl: callback(config, 'saml'),
    audience: config.appOrigin,
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: true,
    validateInResponseTo: ValidateInResponseTo.always,
    requestIdExpirationPeriodMs: 300000,
    maxAssertionAgeMs: 300000,
    rejectReplayedAssertions: true,
    cacheProvider,
  });
}

export async function startSso(pool: Pool, config: AppConfig, email: string, protocol: Protocol) {
  const entry = config.enterpriseDirectory?.find((e) => e.verifiedDomain === normaliseEmail(email).split('@')[1]);
  const provider = entry?.[protocol];
  if (!entry || !provider) throw denied();
  verifiedEmail(entry, email);
  const state = generateToken(),
    browser = generateToken();
  const flow: Flow = {
    protocol,
    domain: entry.verifiedDomain,
    org: entry.organisationId,
    issuer: provider.issuer,
    nonce: oidc.randomNonce(),
    verifier: oidc.randomPKCECodeVerifier(),
  };
  let url: string;
  try {
    if (protocol === 'oidc') {
      const client = await discover(entry.oidc!);
      url = oidc.buildAuthorizationUrl(client, {
        redirect_uri: callback(config, protocol),
        scope: 'openid email',
        response_type: 'code',
        state,
        nonce: flow.nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(flow.verifier),
        code_challenge_method: 'S256',
      }).href;
    } else url = await samlClient(pool, config, entry, flow.nonce).getAuthorizeUrlAsync(state, {});
  } catch {
    throw denied();
  }
  await withTransaction(pool, (client) => saveChallenge(client, state + ':' + browser, null, null, 'sso', flow));
  return { browser, url };
}

export async function bindIdentity(
  pool: Pool,
  entry: EnterpriseDirectory,
  identity: { email: unknown; issuer: string; subject: string },
) {
  const email = verifiedEmail(entry, identity.email);
  if (
    !identity.subject ||
    identity.subject.length > 512 ||
    !identity.issuer ||
    ![entry.oidc?.issuer, entry.saml?.issuer].includes(identity.issuer)
  )
    throw denied();
  const organisationId = entry.organisationId;
  return withOrganisationContext(pool, { organisationId }, async (client) => {
    if (
      !(await client.query("SELECT id FROM organisations WHERE id=$1 AND status='ACTIVE'", [organisationId])).rowCount
    )
      throw denied();
    const added = await client.query(
      `INSERT INTO users(email,name,status,email_verified_at) VALUES($1,$2,'ACTIVE',now()) ON CONFLICT DO NOTHING RETURNING id`,
      [email, email.split('@')[0]],
    );
    const {
      rows: [user],
    } = await client.query("SELECT id FROM users WHERE email=$1 AND status='ACTIVE' FOR UPDATE", [email]);
    if (!user) throw denied();
    if (added.rowCount)
      await client.query(
        "INSERT INTO memberships(organisation_id,user_id,role,status) VALUES($1,$2,'OPERATOR','ACTIVE')",
        [organisationId, user.id],
      );
    // A signed email is not authority to link an unrelated or pre-existing password account.
    const linked = await client.query(
      `UPDATE memberships SET sso_issuer=$3,sso_subject=$4
 WHERE organisation_id=$1 AND user_id=$2 AND status='ACTIVE'
 AND ((sso_subject IS NULL AND (scim_managed OR $5)) OR (sso_issuer=$3 AND sso_subject=$4))
 RETURNING id`,
      [organisationId, user.id, identity.issuer, identity.subject, Boolean(added.rowCount)],
    );
    if (!linked.rowCount) throw denied();
    await client.query('UPDATE users SET email_verified_at=coalesce(email_verified_at,now()) WHERE id=$1', [user.id]);
    await writeAuditEvent(client, {
      organisationId,
      actorUserId: user.id,
      entityType: 'membership',
      entityId: linked.rows[0].id,
      action: added.rowCount ? 'sso.provisioned' : 'sso.verified',
    });
    const ticket = generateToken();
    await saveChallenge(client, ticket, user.id, null, 'sso', { membershipId: linked.rows[0].id });
    return ticket;
  });
}

export async function validateCallback(
  pool: Pool,
  config: AppConfig,
  protocol: Protocol,
  browser: string | undefined,
  state: string,
  params: Record<string, string>,
) {
  if (!browser) throw denied();
  const {
    rows: [pending],
  } = await pool.query<{ data: Flow }>(
    "DELETE FROM identity_challenges WHERE token_hash=$1 AND purpose='sso' AND expires_at>now() RETURNING data",
    [hashToken(state + ':' + browser)],
  );
  const flow = pending?.data;
  if (!flow || flow.protocol !== protocol) throw denied();
  const entry = config.enterpriseDirectory?.find(
    (e) => e.verifiedDomain === flow.domain && e.organisationId === flow.org && e[protocol]?.issuer === flow.issuer,
  );
  if (!entry) throw denied();
  try {
    if (protocol === 'oidc') {
      const client = await discover(entry.oidc!);
      const url = new URL(callback(config, protocol));
      url.search = new URLSearchParams(params).toString();
      const tokens = await oidc.authorizationCodeGrant(client, url, {
        expectedState: state,
        expectedNonce: flow.nonce,
        pkceCodeVerifier: flow.verifier,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (!claims || claims.email_verified !== true || claims.iss !== flow.issuer) throw denied();
      return await bindIdentity(pool, entry, { email: claims.email, issuer: claims.iss, subject: claims.sub });
    }
    const { profile } = await samlClient(pool, config, entry, flow.nonce).validatePostResponseAsync(params);
    if (!profile || profile.issuer !== flow.issuer) throw denied();
    return await bindIdentity(pool, entry, {
      email: profile.email ?? profile.nameID,
      issuer: profile.issuer,
      subject: profile.nameID,
    });
  } catch {
    throw denied();
  }
}
