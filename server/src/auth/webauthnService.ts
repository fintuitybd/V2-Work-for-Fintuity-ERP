import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import type { PoolClient } from 'pg';
import { AppError } from '../errors.ts';

function invalid() {
  return new AppError(401, 'INVALID_PASSKEY', 'Unable to verify this passkey.');
}
export async function passkeyOptions(client: PoolClient, origin: string, userId: string, email?: string) {
  const keys = await client.query<{ credential_id: string }>(
    'SELECT credential_id FROM user_passkeys WHERE user_id=$1',
    [userId],
  );
  const credentials = keys.rows.map((row) => ({ id: row.credential_id }));
  const rpID = new URL(origin).hostname;
  if (email)
    return generateRegistrationOptions({
      rpName: 'Fintuity',
      rpID,
      userID: new TextEncoder().encode(userId),
      userName: email,
      excludeCredentials: credentials,
      authenticatorSelection: { userVerification: 'required', residentKey: 'preferred' },
    });
  if (!credentials.length) return undefined;
  return generateAuthenticationOptions({ rpID, allowCredentials: credentials, userVerification: 'required' });
}

export async function registerPasskey(
  client: PoolClient,
  origin: string,
  userId: string,
  challenge: string,
  response: RegistrationResponseJSON,
) {
  const result = await verifyRegistrationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: origin,
    expectedRPID: new URL(origin).hostname,
    requireUserVerification: true,
  }).catch(() => {
    throw invalid();
  });
  if (!result.verified || !result.registrationInfo) throw invalid();
  const { id, publicKey, counter } = result.registrationInfo.credential;
  const saved = await client.query(
    'INSERT INTO user_passkeys(credential_id,user_id,public_key,counter) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
    [id, userId, Buffer.from(publicKey), counter],
  );
  if (!saved.rowCount) throw invalid();
}

export async function authenticatePasskey(
  client: PoolClient,
  origin: string,
  userId: string,
  challenge: string,
  response: AuthenticationResponseJSON,
) {
  const {
    rows: [key],
  } = await client.query<{ public_key: Buffer; counter: string }>(
    'SELECT public_key,counter FROM user_passkeys WHERE user_id=$1 AND credential_id=$2 FOR UPDATE',
    [userId, response.id],
  );
  if (!key) throw invalid();
  const result = await verifyAuthenticationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: origin,
    expectedRPID: new URL(origin).hostname,
    requireUserVerification: true,
    credential: { id: response.id, publicKey: new Uint8Array(key.public_key), counter: Number(key.counter) },
  }).catch(() => {
    throw invalid();
  });
  if (!result.verified) throw invalid();
  await client.query('UPDATE user_passkeys SET counter=$1 WHERE credential_id=$2 AND user_id=$3', [
    result.authenticationInfo.newCounter,
    response.id,
    userId,
  ]);
}
