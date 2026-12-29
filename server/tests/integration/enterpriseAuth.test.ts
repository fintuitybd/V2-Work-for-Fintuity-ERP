import { isoCBOR } from '@simplewebauthn/server/helpers';
import { bindIdentity } from '../../src/auth/ssoService.ts';
import { createHash, generateKeyPairSync, sign, randomBytes } from 'node:crypto';
import { TOTP, Secret } from 'otpauth';
import { afterAll, beforeAll, beforeEach, vi, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { createLogger } from '../../src/logger.ts';
import { migrateUp } from '../../src/migrations/runner.ts';
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from '../helpers/testDatabase.ts';
import {
  TEST_PASSWORD,
  authHeaders,
  cookiesFromResponse,
  login,
  seedCompany,
  seedCompanyMembership,
  seedMembership,
  seedOrganisation,
  seedUser,
  testConfig,
  type AppInstance,
} from '../helpers/identity.ts';

describe.skipIf(!testDatabaseUrl())('enterprise identity', () => {
  let db: TestDatabase, app: AppInstance, org: string;
  const oidc = {
    issuer: 'https://login.staff.test',
    clientId: 'example',
    clientSecret: randomBytes(16).toString('hex'),
  };
  const otherBearer = randomBytes(32).toString('hex');
  const bearer = randomBytes(32).toString('hex');
  const post = (path: string, payload: Record<string, unknown>, headers: Record<string, string> = {}) =>
    app.inject({ method: 'POST', url: '/api/v1/auth/' + path, headers, payload });
  const signIn = (email: string) => post('login', { email, password: TEST_PASSWORD });
  const otp = (secret: string) => new TOTP({ secret: Secret.fromBase32(secret) }).generate();
  beforeAll(async () => {
    db = await createTestDatabase();
    await migrateUp({ pool: db.pool, nodeEnv: 'test' });
    org = await seedOrganisation(db.pool, 'Enterprise');
    const config = testConfig(db.url, {
      MFA_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
      ENTERPRISE_IDENTITY_JSON: JSON.stringify([
        {
          organisationId: org,
          verifiedDomain: 'staff.test',
          scimToken: bearer,
          oidc,
          saml: { issuer: 'urn:staff', entryPoint: 'https://login.staff.test/saml', idpCert: 'fixture' },
        },
        {
          organisationId: await seedOrganisation(db.pool, 'Other'),
          verifiedDomain: 'other.test',
          scimToken: otherBearer,
        },
      ]),
    });
    app = await buildApp({ pool: db.pool, config, logger: createLogger(config) });
  });
  beforeEach(async () => {
    await db.pool.query('UPDATE organisations SET mfa_required=false WHERE id=$1', [org]);
  });
  afterAll(async () => {
    await app?.close();
    await db?.cleanup();
  });

  it('encrypts enrollment, rejects OTP reuse and spends each recovery code once', async () => {
    const email = 'owner@staff.test';
    const id = await seedUser(db.pool, { email, name: 'Owner' });
    await seedMembership(db.pool, org, id, 'OWNER');
    const company = await seedCompany(db.pool, org, 'Recovery company');
    const headers = authHeaders((await login(app, email)).cookies);
    const setup = await post('mfa/enroll', {}, headers);
    expect(setup.statusCode).toBe(200);
    const { secret, challenge } = setup.json();
    const code = otp(secret);
    const confirmed = await post('mfa/confirm', { challenge, code }, headers);
    expect(confirmed.statusCode).toBe(200);
    const recovery = confirmed.json().recoveryCodes[0];
    const storage = await db.pool.query('SELECT * FROM user_mfa WHERE user_id=$1', [id]);
    expect(JSON.stringify(storage.rows)).not.toContain(secret);
    expect(JSON.stringify(storage.rows)).not.toContain(recovery);
    const gate = await signIn(email);
    expect(gate.statusCode).toBe(202);
    expect(gate.headers['set-cookie']).toBeUndefined();
    const verify = (code: string, challenge = gate.json().challenge) => post('mfa/verify', { challenge, code });
    expect((await verify(code)).statusCode).toBe(401);
    const success = await verify(recovery);
    expect(success.statusCode).toBe(200);
    expect(cookiesFromResponse(success.headers).session).toBeTruthy();
    const audit = await db.pool.query(
      "SELECT company_id FROM audit_events WHERE actor_user_id=$1 AND action='auth.mfa.recovered'",
      [id],
    );
    expect(audit.rows[0].company_id).toBe(company);
    expect((await verify(recovery, (await signIn(email)).json().challenge)).statusCode).toBe(401);
  });

  it('requires enrollment before a mandatory-policy login and closes unverified sessions', async () => {
    const email = 'team@staff.test';
    const id = await seedUser(db.pool, { email, name: 'Staff' });
    await seedMembership(db.pool, org, id, 'OPERATOR');
    const headers = authHeaders((await login(app, email)).cookies);
    const url = '/api/v1/organisations/' + org + '/mfa';
    const toggle = (h: Record<string, string>) =>
      app.inject({ method: 'PUT', url, headers: h, payload: { required: true } });
    expect((await toggle(headers)).statusCode).toBe(403);
    const admin = 'admin@staff.test';
    await seedMembership(db.pool, org, await seedUser(db.pool, { email: admin, name: 'Admin' }), 'ADMIN');
    expect((await toggle(authHeaders((await login(app, admin)).cookies))).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/v1/auth/me', headers })).statusCode).toBe(401);
    const gate = await signIn(email);
    expect(gate.statusCode).toBe(202);
    expect(gate.headers['set-cookie']).toBeUndefined();
    const { secret, challenge } = gate.json();
    const result = await post('mfa/verify', { challenge, code: otp(secret) });
    expect(result.statusCode).toBe(200);
    expect(result.json().recoveryCodes).toHaveLength(8);
    expect(
      (await app.inject({ url: '/api/v1/auth/me', headers: authHeaders(cookiesFromResponse(result.headers)) }))
        .statusCode,
    ).toBe(200);
  });

  it('does not grant a session or workspace data on invitation into a mandatory organisation', async () => {
    const token = randomBytes(32).toString('hex');
    const inviter = await seedUser(db.pool, { name: 'Inviter', email: 'inviter@staff.test' });
    await db.pool.query('UPDATE organisations SET mfa_required=true WHERE id=$1', [org]);
    await db.pool.query(
      "INSERT INTO invitations(organisation_id,email,role,token_hash,expires_at,invited_by) VALUES($1,'invited@staff.test','OPERATOR',$2,now()+interval '1 day',$3)",
      [org, createHash('sha256').update(token).digest('hex'), inviter],
    );
    const result = await post('invitations/accept', { token, password: TEST_PASSWORD, name: 'Invitee' });
    expect(result.json()).toEqual({ accepted: true, signInRequired: true });
    expect(result.headers['set-cookie']).toBeUndefined();
    expect((await signIn('invited@staff.test')).statusCode).toBe(202);
  });
  it('binds JIT to a trusted issuer, exact domain and immutable subject, and denies unsolicited callbacks', async () => {
    const entry = { organisationId: org, verifiedDomain: 'staff.test', oidc };
    const claims = { issuer: oidc.issuer, email: 'jit@staff.test', subject: 'employee-1' };
    for (const email of ['a@staff.test.evil.test', 'a@sub.staff.test', 'a@other.test']) {
      await expect(bindIdentity(db.pool, entry, { ...claims, email })).rejects.toMatchObject({ code: 'SSO_DENIED' });
    }
    await expect(bindIdentity(db.pool, entry, { ...claims, issuer: 'https://other.test' })).rejects.toThrow();
    await bindIdentity(db.pool, entry, claims);
    await expect(bindIdentity(db.pool, entry, { ...claims, subject: 'reassigned' })).rejects.toThrow();
    const local = 'local@staff.test';
    await seedUser(db.pool, { email: local, name: 'Local' });
    await expect(bindIdentity(db.pool, entry, { ...claims, email: local, subject: 'local' })).rejects.toThrow();
    expect((await post('sso/saml/callback', { RelayState: bearer, SAMLResponse: 'invalid' })).statusCode).toBe(403);
    expect(
      (await app.inject({ url: '/api/v1/auth/sso/oidc/callback?state=' + bearer + '&code=invalid' })).statusCode,
    ).toBe(403);
  });

  it('scopes SCIM Users and Groups and invalidates active sessions and outstanding sign-ins on deactivation', async () => {
    await db.pool.query('UPDATE organisations SET mfa_required=true WHERE id=$1', [org]);
    const scim = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, payload?: object) =>
      app.inject({
        method,
        url: '/scim/v2/' + path,
        headers: { authorization: 'Bearer ' + bearer, ...(payload ? { 'content-type': 'application/scim+json' } : {}) },
        ...(payload ? { payload: JSON.stringify(payload) } : {}),
      });
    expect((await app.inject({ url: '/scim/v2/Users' })).statusCode).toBe(401);
    const email = 'managed@staff.test';
    const created = await scim('POST', 'Users', { userName: email, displayName: 'Managed' });
    expect(created.statusCode, created.body).toBe(201);
    const id = created.json().id;
    const company = await seedCompany(db.pool, org, 'Managed company');
    await seedCompanyMembership(db.pool, org, company, id);
    const grantStatus = async () =>
      (
        await db.pool.query('SELECT status FROM company_memberships WHERE membership_id=$1 AND company_id=$2', [
          id,
          company,
        ])
      ).rows[0].status;
    expect(
      (await scim('GET', 'Users?filter=' + encodeURIComponent('userName eq "' + email + '"'))).json().totalResults,
    ).toBe(1);
    const group = await scim('POST', 'Groups', { displayName: 'Finance', members: [{ value: id }] });
    expect(group.statusCode, group.body).toBe(201);
    const groupUrl = 'Groups/' + group.json().id;
    expect((await scim('GET', groupUrl)).json().members).toEqual([{ value: id }]);
    for (const path of ['Users/' + id, groupUrl]) {
      const other = await app.inject({ url: '/scim/v2/' + path, headers: { authorization: 'Bearer ' + otherBearer } });
      expect(other.statusCode).toBe(404);
    }
    const rename = await scim('PATCH', 'Users/' + id, {
      Operations: [{ op: 'replace', path: 'displayName', value: 'Renamed' }],
    });
    expect(rename.json().displayName).toBe('Renamed');
    const issue = () =>
      bindIdentity(
        db.pool,
        { organisationId: org, verifiedDomain: 'staff.test', oidc },
        { email, issuer: oidc.issuer, subject: 'managed' },
      );
    const complete = (ticket: string) => post('sso/complete', {}, { cookie: 'sso_ticket=' + ticket });
    const primary = await complete(await issue());
    expect(primary.statusCode, primary.body).toBe(202);
    const verified = await post('mfa/verify', {
      challenge: primary.json().challenge,
      code: otp(primary.json().secret),
    });
    expect(verified.statusCode, verified.body).toBe(200);
    const headers = authHeaders(cookiesFromResponse(verified.headers));
    const me = () => app.inject({ url: '/api/v1/auth/me', headers });
    expect((await me()).statusCode).toBe(200);
    const pending = await issue();
    const disabled = await scim('PATCH', 'Users/' + id, {
      Operations: [{ op: 'replace', path: 'active', value: false }],
    });
    expect(disabled.json().active).toBe(false);
    expect((await me()).statusCode).toBe(401);
    expect((await complete(pending)).statusCode).toBe(401);
    await expect(issue()).rejects.toThrow();
    expect((await scim('GET', groupUrl)).json().members).toEqual([]);
    expect((await scim('DELETE', groupUrl)).statusCode).toBe(204);
    expect(await grantStatus()).toBe('ACTIVE');
    expect((await scim('DELETE', 'Users/' + id)).statusCode).toBe(204);
    expect(await grantStatus()).toBe('REVOKED');
  });

  it('does not lock passwordless users out of SSO after password attempts', async () => {
    const email = 'sso-only@staff.test';
    const entry = { organisationId: org, verifiedDomain: 'staff.test', oidc };
    const identity = { email, issuer: oidc.issuer, subject: 'sso-only' };
    await bindIdentity(db.pool, entry, identity);
    for (let i = 0; i < 5; i++) expect((await signIn(email)).statusCode).toBe(401);
    const ticket = await bindIdentity(db.pool, entry, identity);
    const result = await post('sso/complete', {}, { cookie: 'sso_ticket=' + ticket });
    expect(result.statusCode).toBe(200);
    expect(cookiesFromResponse(result.headers).session).toBeTruthy();
    const account = await db.pool.query('SELECT failed_login_attempts,locked_until FROM users WHERE email=$1', [email]);
    expect(account.rows[0]).toEqual({ failed_login_attempts: 0, locked_until: null });
  });

  it('starts a SAML redirect and refuses an invalid assertion with matching RelayState', async () => {
    const start = await post('sso/start', { email: 'saml@staff.test', protocol: 'saml' });
    expect(start.statusCode, start.body).toBe(200);
    const params = new URL(start.json().url).searchParams;
    expect(params.get('SAMLRequest')).toBeTruthy();
    const form = new URLSearchParams({ RelayState: params.get('RelayState')!, SAMLResponse: 'invalid' });
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sso/saml/callback',
      headers: {
        origin: 'https://login.staff.test',
        'content-type': 'application/x-www-form-urlencoded',
        cookie: String(start.headers['set-cookie']).split(';')[0]!,
      },
      payload: form.toString(),
    });
    expect(response.statusCode).toBe(403);
  });
  it('validates a signed OIDC ID token through discovery, browser state, callback and JIT login', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const issuer = oidc.issuer;
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    let nonce = '';
    const now = Math.floor(Date.now() / 1000);
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/.well-known/openid-configuration'))
        return Response.json({
          issuer,
          authorization_endpoint: issuer + '/authorize',
          token_endpoint: issuer + '/token',
          jwks_uri: issuer + '/keys',
          id_token_signing_alg_values_supported: ['RS256'],
        });
      if (url === issuer + '/keys')
        return Response.json({
          keys: [{ ...publicKey.export({ format: 'jwk' }), alg: 'RS256', kid: 'fixture', use: 'sig' }],
        });
      if (url !== issuer + '/token') throw Error('Unexpected identity request');
      const claims = {
        iss: issuer,
        aud: oidc.clientId,
        sub: 'oidc-fixture',
        nonce,
        iat: now,
        exp: now + 180,
        email: 'oidc@staff.test',
        email_verified: true,
      };
      const jwt = encode({ alg: 'RS256', kid: 'fixture' }) + '.' + encode(claims);
      const signature = sign('sha256', Buffer.from(jwt), privateKey);
      return Response.json({
        access_token: 'fixture',
        token_type: 'Bearer',
        id_token: jwt + '.' + signature.toString('base64url'),
      });
    });
    try {
      const start = await post('sso/start', { protocol: 'oidc', email: 'oidc@staff.test' });
      expect(start.statusCode, start.body).toBe(200);
      const params = new URL(start.json().url).searchParams;
      nonce = params.get('nonce')!;
      expect(params.get('code_challenge_method')).toBe('S256');
      const url = '/api/v1/auth/sso/oidc/callback?code=test&state=' + params.get('state');
      const headers = { cookie: String(start.headers['set-cookie']).split(';')[0]! };
      const callback = await app.inject({ url, headers });
      expect(callback.statusCode, callback.body).toBe(303);
      expect((await app.inject({ url, headers })).statusCode).toBe(403);
      const complete = await post(
        'sso/complete',
        {},
        { cookie: String(callback.headers['set-cookie']).split(';')[0]! },
      );
      expect(complete.statusCode, complete.body).toBe(200);
      const me = await app.inject({
        url: '/api/v1/auth/me',
        headers: authHeaders(cookiesFromResponse(complete.headers)),
      });
      expect(me.json().user.email).toBe('oidc@staff.test');
      expect(me.json().companies).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('verifies a user-verified WebAuthn registration and assertion for the configured origin', async () => {
    const email = 'key@example.test';
    await seedUser(db.pool, { email, name: 'Passkey' });
    const headers = authHeaders((await login(app, email)).cookies);
    const options = (await post('webauthn/register/options', {}, headers)).json();
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const jwk = publicKey.export({ format: 'jwk' });
    const hash = (data: Buffer | string) => createHash('sha256').update(data).digest();
    const cbor = (map: Map<number | string, unknown>) =>
      Buffer.from(isoCBOR.encode(map as Parameters<typeof isoCBOR.encode>[0]));
    const key = cbor(
      new Map<number, unknown>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, new Uint8Array(Buffer.from(jwk.x!, 'base64url'))],
        [-3, new Uint8Array(Buffer.from(jwk.y!, 'base64url'))],
      ]),
    );
    const raw = randomBytes(32);
    const id = raw.toString('base64url');
    const client = (type: string, challenge: string) =>
      Buffer.from(JSON.stringify({ type, challenge, origin: 'http://localhost:5173' }));
    const common = { id, rawId: id, type: 'public-key', clientExtensionResults: {} };
    const authData = Buffer.concat([
      hash('localhost'),
      Buffer.from([69, 0, 0, 0, 0]),
      Buffer.alloc(16),
      Buffer.from([0, 32]),
      raw,
      key,
    ]);
    const attestationObject = cbor(
      new Map<string, unknown>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', new Uint8Array(authData)],
      ]),
    ).toString('base64url');
    const registered = await post(
      'webauthn/register/verify',
      {
        challenge: options.challenge,
        credential: {
          ...common,
          response: {
            attestationObject,
            clientDataJSON: client('webauthn.create', options.options.challenge).toString('base64url'),
          },
        },
      },
      headers,
    );
    expect(registered.statusCode, registered.body).toBe(200);
    const gate = (await signIn(email)).json();
    const data = client('webauthn.get', gate.options.challenge);
    const authenticator = Buffer.concat([hash('localhost'), Buffer.from([5, 0, 0, 0, 1])]);
    const signature = sign('sha256', Buffer.concat([authenticator, hash(data)]), privateKey).toString('base64url');
    const proof = {
      challenge: gate.challenge,
      credential: {
        ...common,
        response: {
          signature,
          authenticatorData: authenticator.toString('base64url'),
          clientDataJSON: data.toString('base64url'),
        },
      },
    };
    const verified = await post('mfa/verify', proof);
    expect(verified.statusCode, verified.body).toBe(200);
    expect((await post('mfa/verify', proof)).statusCode).toBe(401);
  });
});
