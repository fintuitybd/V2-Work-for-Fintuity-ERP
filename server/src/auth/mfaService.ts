import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Secret, TOTP } from 'otpauth';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import type { Pool, PoolClient } from 'pg';
import type { AppConfig } from '../config.ts';
import { AppError } from '../errors.ts';
import { getActiveTenantContext, withTransaction } from '../db/transaction.ts';
import { writeAuditEvent } from './audit.ts';
import { generateToken, hashToken } from './tokens.ts';
import { authenticatePasskey, passkeyOptions, registerPasskey } from './webauthnService.ts';
import type { AuthRequestContext } from './routeConfig.ts';

export function invalidFactor() {
  return new AppError(401, 'MFA_INVALID', 'Verification failed or expired. Try again.');
}
export function encryptionKey(config: AppConfig) {
  if (!config.mfaEncryptionKey)
    throw new AppError(503, 'MFA_UNAVAILABLE', 'Authenticator setup is unavailable. Contact your administrator.');
  return Buffer.from(config.mfaEncryptionKey, 'hex');
}
function seal(config: AppConfig, id: string, secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(config), iv);
  cipher.setAAD(Buffer.from(id));
  return Buffer.concat([iv, cipher.update(secret, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64');
}
function verifyOtp(config: AppConfig, id: string, encrypted: string, code: string, lastStep: string | null = null) {
  const data = Buffer.from(encrypted, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(config), data.subarray(0, 12));
  decipher.setAAD(Buffer.from(id));
  decipher.setAuthTag(data.subarray(-16));
  const secret = Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]).toString();
  const timestamp = Date.now();
  const delta = new TOTP({ secret: Secret.fromBase32(secret) }).validate({ token: code, window: 1, timestamp });
  if (delta === null) throw invalidFactor();
  const step = Math.floor(timestamp / 30000) + delta;
  if (lastStep !== null && step <= Number(lastStep)) throw invalidFactor();
  return step;
}

interface Pending {
  encrypted?: string;
  webChallenge?: string;
  membershipId?: string;
}
type Purpose = 'login' | 'enroll' | 'register';
export type Proof = {
  challenge: string;
  code?: string | undefined;
  credential?: AuthenticationResponseJSON | undefined;
};
export async function saveChallenge(
  client: PoolClient,
  token: string,
  userId: string | null,
  sessionId: string | null,
  purpose: Purpose | 'sso',
  data: object,
) {
  await client.query('DELETE FROM identity_challenges WHERE expires_at<=now()');
  await client.query(
    'INSERT INTO identity_challenges(token_hash,user_id,session_id,purpose,data) VALUES($1,$2,$3,$4,$5)',
    [hashToken(token), userId, sessionId, purpose, data],
  );
}
async function consume(client: PoolClient, userId: string, sessionId: string | null, purpose: Purpose, token: string) {
  const {
    rows: [entry],
  } = await client.query<{ data: Pending }>(
    `DELETE FROM identity_challenges WHERE token_hash=$1 AND user_id=$2
 AND session_id IS NOT DISTINCT FROM $3 AND purpose=$4 AND expires_at>now() RETURNING data`,
    [hashToken(token), userId, sessionId, purpose],
  );
  if (!entry) throw invalidFactor();
  return entry.data;
}
export async function mfaStatus(db: Pick<Pool, 'query'>, id: string) {
  const {
    rows: [status],
  } = await db.query<{ totp: boolean; passkeys: number; required: boolean }>(
    `SELECT
 EXISTS(SELECT 1 FROM user_mfa WHERE user_id=$1 AND totp_ciphertext IS NOT NULL) AS totp,
 (SELECT count(*)::int FROM user_passkeys WHERE user_id=$1) AS passkeys,
 EXISTS(SELECT 1 FROM memberships m JOIN organisations o ON o.id=m.organisation_id
 WHERE m.user_id=$1 AND m.status='ACTIVE' AND o.status='ACTIVE' AND o.mfa_required) AS required`,
    [id],
  );
  return status!;
}
export async function beginMfa(
  client: PoolClient,
  config: AppConfig,
  user: { id: string; email: string },
  purpose: Purpose,
  sessionId: string | null,
  membershipId?: string,
) {
  const { id, email } = user;
  const { totp, passkeys, required } = await mfaStatus(client, id);
  if (purpose === 'login' && !totp && !passkeys && !required) return null;
  if (purpose === 'enroll' && totp) throw new AppError(409, 'MFA_ENROLLED', 'An authenticator is already registered.');
  const secret =
    purpose === 'enroll' || (purpose === 'login' && !totp && !passkeys) ? new Secret({ size: 20 }).base32 : undefined;
  const options =
    purpose === 'register' || (purpose === 'login' && passkeys)
      ? await passkeyOptions(client, config.appOrigin, id, purpose === 'register' ? email : undefined)
      : undefined;
  const challenge = generateToken();
  await saveChallenge(client, challenge, id, sessionId, purpose, {
    encrypted: secret ? seal(config, id, secret) : undefined,
    webChallenge: options?.challenge,
    membershipId,
  });
  return { mfaRequired: true as const, challenge, secret, options };
}

async function activate(client: PoolClient, id: string, encrypted?: string, step?: number) {
  const codes = Array.from({ length: 8 }, () => generateToken(16));
  await client.query(
    `INSERT INTO user_mfa(user_id,totp_ciphertext,last_step,recovery_hashes) VALUES ($1,$2,$3,$4)
 ON CONFLICT(user_id) DO UPDATE SET totp_ciphertext=coalesce(excluded.totp_ciphertext,user_mfa.totp_ciphertext),
 last_step=coalesce(excluded.last_step,user_mfa.last_step),recovery_hashes=excluded.recovery_hashes`,
    [id, encrypted, step, codes.map(hashToken)],
  );
  await client.query('DELETE FROM identity_challenges WHERE user_id=$1', [id]);
  await writeAuditEvent(client, {
    ...getActiveTenantContext(),
    actorUserId: id,
    action: 'auth.mfa.enrolled',
    entityType: 'user',
    entityId: id,
    after: { method: encrypted ? 'totp' : 'passkey' },
  });
  return codes;
}
export function enrollment(
  pool: Pool,
  config: AppConfig,
  auth: AuthRequestContext,
  kind: 'enroll' | 'register',
  proof?: { challenge: string; code?: string; credential?: RegistrationResponseJSON },
) {
  return withTransaction(pool, async (client) => {
    const id = auth.user.id;
    const session = auth.session.id;
    const locked = await client.query(
      `SELECT u.id FROM users u JOIN sessions s ON s.user_id=u.id
 WHERE u.id=$1 AND s.id=$2 AND s.revoked_at IS NULL AND u.status='ACTIVE' FOR UPDATE OF u,s`,
      [id, session],
    );
    if (!locked.rowCount) throw invalidFactor();
    if (!proof) return beginMfa(client, config, auth.user, kind, session);
    const data = await consume(client, id, session, kind, proof.challenge);
    let step: number | undefined;
    if (kind === 'register' && data.webChallenge && proof.credential) {
      await registerPasskey(client, config.appOrigin, id, data.webChallenge, proof.credential);
    } else if (kind === 'enroll' && data.encrypted && proof.code) {
      step = verifyOtp(config, id, data.encrypted, proof.code);
    } else throw invalidFactor();
    const recoveryCodes = await activate(client, id, data.encrypted, step);
    await client.query('UPDATE sessions SET mfa_verified=true WHERE id=$1', [session]);
    return { recoveryCodes };
  });
}

export async function checkProof(client: PoolClient, config: AppConfig, id: string, proof: Proof) {
  const data = await consume(client, id, null, 'login', proof.challenge);
  if (data.encrypted && proof.code) {
    const step = verifyOtp(config, id, data.encrypted, proof.code);
    return { membershipId: data.membershipId, recoveryCodes: await activate(client, id, data.encrypted, step) };
  }
  if (data.webChallenge && proof.credential) {
    await authenticatePasskey(client, config.appOrigin, id, data.webChallenge, proof.credential);
  } else if (proof.code && /^\d{6}$/.test(proof.code)) {
    const {
      rows: [factor],
    } = await client.query<{ totp_ciphertext: string; last_step: string }>(
      'SELECT totp_ciphertext,last_step FROM user_mfa WHERE user_id=$1 FOR UPDATE',
      [id],
    );
    if (!factor?.totp_ciphertext) throw invalidFactor();
    const step = verifyOtp(config, id, factor.totp_ciphertext, proof.code, factor.last_step);
    await client.query('UPDATE user_mfa SET last_step=$2 WHERE user_id=$1', [id, step]);
  } else if (proof.code) {
    const spent = await client.query(
      'UPDATE user_mfa SET recovery_hashes=array_remove(recovery_hashes,$2) WHERE user_id=$1 AND $2=ANY(recovery_hashes)',
      [id, hashToken(proof.code)],
    );
    if (!spent.rowCount) throw invalidFactor();
    await writeAuditEvent(client, {
      ...getActiveTenantContext(),
      actorUserId: id,
      action: 'auth.mfa.recovered',
      entityType: 'user',
      entityId: id,
    });
  } else throw invalidFactor();
  return { membershipId: data.membershipId, recoveryCodes: undefined };
}
