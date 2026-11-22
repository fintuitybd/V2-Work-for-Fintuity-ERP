import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { createLogger } from '../../src/logger.ts';
import { hashToken } from '../../src/auth/tokens.ts';
import { compareAccessAndAuditShadow } from '../../src/auth/shadowComparison.ts';
import { migrateUp } from '../../src/migrations/runner.ts';
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from '../helpers/testDatabase.ts';
import {
  TEST_PASSWORD,
  authHeaders,
  cookiesFromResponse,
  login,
  seedAccount,
  seedCompany,
  seedCompanyMembership,
  seedMembership,
  seedOrganisation,
  seedUser,
  testConfig,
  tokenFromEmail,
  type AppInstance,
} from '../helpers/identity.ts';
import { MemoryEmailSender } from '../../src/auth/email.ts';

const databaseAvailable = Boolean(testDatabaseUrl());

describe.skipIf(!databaseAvailable)('identity, sessions, invitations and authorization', () => {
  let database: TestDatabase;
  let app: AppInstance;
  let sender: MemoryEmailSender;
  let config: ReturnType<typeof testConfig>;
  let suffix = 0;

  const email = (prefix: string): string => `${prefix}.${++suffix}@example.test`;

  beforeAll(async () => {
    database = await createTestDatabase();
    await migrateUp({ pool: database.pool, nodeEnv: 'test' });
    config = testConfig(database.url);
    sender = new MemoryEmailSender();
    app = await buildApp({
      config,
      pool: database.pool,
      logger: createLogger(config),
      emailSender: sender,
    });
  });

  afterAll(async () => {
    await app?.close();
    await database?.cleanup();
  });

  it('returns only companies the signed-in user belongs to and rejects cross-company access', async () => {
    const org = await seedOrganisation(database.pool, 'Tenant A');
    const companyA = await seedCompany(database.pool, org, 'Tenant A One');
    const companyB = await seedCompany(database.pool, org, 'Tenant A Two');
    const otherOrg = await seedOrganisation(database.pool, 'Tenant B');
    const otherCompany = await seedCompany(database.pool, otherOrg, 'Tenant B One');

    const userEmail = email('tenant-a');
    const userId = await seedUser(database.pool, { email: userEmail, name: 'Tenant A User' });
    const membership = await seedMembership(database.pool, org, userId, 'ACCOUNTANT');
    await seedCompanyMembership(database.pool, org, companyA, membership);

    const otherEmail = email('tenant-b');
    const otherUser = await seedUser(database.pool, { email: otherEmail, name: 'Tenant B User' });
    const otherMembership = await seedMembership(database.pool, otherOrg, otherUser, 'OWNER');
    await seedCompanyMembership(database.pool, otherOrg, otherCompany, otherMembership);

    const session = await login(app, userEmail);
    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: authHeaders(session.cookies),
    });
    expect(me.statusCode).toBe(200);
    const body = me.json();
    expect(body.companies.map((company: { id: string }) => company.id)).toEqual([companyA]);
    expect(body.memberships).toHaveLength(1);
    expect(body.user.email).toBe(userEmail);

    const allowed = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${companyA}`,
      headers: authHeaders(session.cookies),
    });
    expect(allowed.statusCode).toBe(200);

    for (const id of [companyB, otherCompany]) {
      const denied = await app.inject({
        method: 'GET',
        url: `/api/v1/companies/${id}`,
        headers: authHeaders(session.cookies),
      });
      expect(denied.statusCode).toBe(404);
      expect(denied.json()).toMatchObject({ code: 'COMPANY_NOT_FOUND' });
    }

    const prohibitedSwitch = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/active-company',
      headers: authHeaders(session.cookies),
      payload: { companyId: companyB },
    });
    expect(prohibitedSwitch.statusCode).toBe(404);

    const allowedSwitch = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/active-company',
      headers: authHeaders(session.cookies),
      payload: { companyId: companyA },
    });
    expect(allowedSwitch.statusCode).toBe(200);

    // Malformed identifiers fail closed rather than reaching PostgreSQL as an invalid uuid.
    for (const url of ['/api/v1/companies/not-a-uuid', `/api/v1/companies/${'0'.repeat(36)}`]) {
      const malformed = await app.inject({
        method: 'GET',
        url,
        headers: authHeaders(session.cookies),
      });
      expect(malformed.statusCode).toBe(404);
    }
    const malformedOrganisation = await app.inject({
      method: 'GET',
      url: '/api/v1/organisations/not-a-uuid/members',
      headers: authHeaders(session.cookies),
    });
    // The route-level permission guard resolves the organisation first; an invalid id is not found.
    expect(malformedOrganisation.statusCode).toBe(404);

    // The other tenant cannot see or mutate this organisation.
    const otherSession = await login(app, otherEmail);
    for (const url of [
      `/api/v1/organisations/${org}/members`,
      `/api/v1/organisations/${org}/invitations`,
      `/api/v1/organisations/${org}/companies`,
    ]) {
      const denied = await app.inject({
        method: 'GET',
        url,
        headers: authHeaders(otherSession.cookies),
      });
      expect(denied.statusCode).toBe(404);
    }
  });

  it('enforces auditor read-only access at the API', async () => {
    const account = await seedAccount(database.pool, {
      organisationName: 'Auditor Organisation',
      companyNames: ['Auditor Company'],
      email: email('auditor'),
      name: 'Auditor User',
      role: 'AUDITOR',
      scope: [0],
    });
    const auditorEmail = (
      await database.pool.query<{ email: string }>(`SELECT email FROM users WHERE id = $1`, [account.userId])
    ).rows[0]!.email;
    const auditorSession = await login(app, auditorEmail);

    const read = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${account.companyIds[0]}`,
      headers: authHeaders(auditorSession.cookies),
    });
    expect(read.statusCode).toBe(200);

    const write = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${account.organisationId}/invitations`,
      headers: authHeaders(auditorSession.cookies),
      payload: {
        email: email('auditor-invite'),
        role: 'ACCOUNTANT',
        companyIds: [account.companyIds[0]],
      },
    });
    expect(write.statusCode).toBe(403);
    expect(write.json()).toMatchObject({ code: 'FORBIDDEN' });

    const members = await app.inject({
      method: 'GET',
      url: `/api/v1/organisations/${account.organisationId}/members`,
      headers: authHeaders(auditorSession.cookies),
    });
    expect(members.statusCode).toBe(403);

    const deniedAudit = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM audit_events
        WHERE action = 'auth.access.denied' AND actor_user_id = $1`,
      [account.userId],
    );
    expect(Number(deniedAudit.rows[0]?.count ?? '0')).toBeGreaterThan(0);
  });

  it('creates, accepts, expires and rotates single-use invitations', async () => {
    const account = await seedAccount(database.pool, {
      organisationName: 'Invitation Organisation',
      companyNames: ['Invitation Company'],
      email: email('invite-owner'),
      name: 'Invitation Owner',
      role: 'OWNER',
      scope: 'all',
    });
    const ownerEmail = (
      await database.pool.query<{ email: string }>(`SELECT email FROM users WHERE id = $1`, [account.userId])
    ).rows[0]!.email;
    const ownerSession = await login(app, ownerEmail);

    const inviteeEmail = email('invitee');
    const before = sender.messages.length;
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${account.organisationId}/invitations`,
      headers: authHeaders(ownerSession.cookies),
      payload: { email: inviteeEmail, role: 'ACCOUNTANT', companyIds: [account.companyIds[0]] },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ reused: false, emailDelivered: true });
    expect(sender.messages.length).toBe(before + 1);
    const token = tokenFromEmail(sender.messages.at(-1)!.text, 'accept-invitation');

    const stored = await database.pool.query<{ token_hash: string; email: string }>(
      `SELECT token_hash, email FROM invitations WHERE email = $1`,
      [inviteeEmail],
    );
    expect(stored.rows[0]!.token_hash).toBe(hashToken(token));
    expect(stored.rows[0]!.token_hash).not.toBe(token);

    const publicDetails = await app.inject({ method: 'GET', url: `/api/v1/auth/invitations/${token}` });
    expect(publicDetails.statusCode).toBe(200);
    expect(publicDetails.json()).toMatchObject({
      role: 'ACCOUNTANT',
      status: 'PENDING',
      organisationName: 'Invitation Organisation',
    });
    expect(publicDetails.json().emailMasked).not.toBe(inviteeEmail);

    const accepted = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/invitations/accept',
      payload: { token, name: 'Invited Accountant', password: TEST_PASSWORD },
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toMatchObject({ accepted: true });
    expect(accepted.json().companies).toHaveLength(1);
    const invitedCookies = cookiesFromResponse(accepted.headers);

    const invitedMe = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: authHeaders(invitedCookies),
    });
    expect(invitedMe.statusCode).toBe(200);
    expect(invitedMe.json().user.email).toBe(inviteeEmail);
    expect(invitedMe.json().companies[0].role).toBe('ACCOUNTANT');

    const reused = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/invitations/accept',
      payload: { token, name: 'Again', password: TEST_PASSWORD },
    });
    expect(reused.statusCode).toBe(410);
    expect(reused.json()).toMatchObject({ code: 'INVITATION_USED' });

    // Expired invitation.
    const expiredEmail = email('expired');
    const expiredCreated = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${account.organisationId}/invitations`,
      headers: authHeaders(ownerSession.cookies),
      payload: { email: expiredEmail, role: 'ACCOUNTANT', companyIds: [account.companyIds[0]] },
    });
    expect(expiredCreated.statusCode).toBe(201);
    const expiredToken = tokenFromEmail(sender.messages.at(-1)!.text, 'accept-invitation');
    await database.pool.query(`UPDATE invitations SET expires_at = now() - interval '1 day' WHERE token_hash = $1`, [
      hashToken(expiredToken),
    ]);
    const expiredAccept = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/invitations/accept',
      payload: { token: expiredToken, name: 'Expired User', password: TEST_PASSWORD },
    });
    expect(expiredAccept.statusCode).toBe(410);
    expect(expiredAccept.json()).toMatchObject({ code: 'INVITATION_EXPIRED' });

    // Resend rotates the token: the old link stops working.
    const resendEmail = email('resend');
    const resendCreated = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${account.organisationId}/invitations`,
      headers: authHeaders(ownerSession.cookies),
      payload: { email: resendEmail, role: 'ACCOUNTANT', companyIds: [account.companyIds[0]] },
    });
    expect(resendCreated.statusCode).toBe(201);
    const firstToken = tokenFromEmail(sender.messages.at(-1)!.text, 'accept-invitation');
    const invitationId = resendCreated.json().invitation.id as string;
    const resent = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${account.organisationId}/invitations/${invitationId}/resend`,
      headers: authHeaders(ownerSession.cookies),
    });
    expect(resent.statusCode).toBe(200);
    const secondToken = tokenFromEmail(sender.messages.at(-1)!.text, 'accept-invitation');
    expect(secondToken).not.toBe(firstToken);

    const stale = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/invitations/${firstToken}`,
    });
    expect(stale.statusCode).toBe(404);
    const fresh = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/invitations/accept',
      payload: { token: secondToken, name: 'Resent User', password: TEST_PASSWORD },
    });
    expect(fresh.statusCode).toBe(200);

    // A signed-in user cannot accept an invitation addressed to another email.
    const mismatchEmail = email('mismatch');
    const mismatchCreated = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${account.organisationId}/invitations`,
      headers: authHeaders(ownerSession.cookies),
      payload: { email: mismatchEmail, role: 'ACCOUNTANT', companyIds: [account.companyIds[0]] },
    });
    expect(mismatchCreated.statusCode).toBe(201);
    const mismatchToken = tokenFromEmail(sender.messages.at(-1)!.text, 'accept-invitation');
    const mismatch = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/invitations/accept',
      headers: authHeaders(ownerSession.cookies),
      payload: { token: mismatchToken },
    });
    expect(mismatch.statusCode).toBe(409);
    expect(mismatch.json()).toMatchObject({ code: 'ACCOUNT_MISMATCH' });

    const selfInvite = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${account.organisationId}/invitations`,
      headers: authHeaders(ownerSession.cookies),
      payload: { email: ownerEmail, role: 'ADMIN', companyIds: [] },
    });
    expect(selfInvite.statusCode).toBe(400);
    expect(selfInvite.json()).toMatchObject({ code: 'CANNOT_INVITE_SELF' });

    const noScope = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${account.organisationId}/invitations`,
      headers: authHeaders(ownerSession.cookies),
      payload: { email: email('no-scope'), role: 'ACCOUNTANT', companyIds: [] },
    });
    expect(noScope.statusCode).toBe(400);
    expect(noScope.json()).toMatchObject({ code: 'COMPANY_SCOPE_REQUIRED' });
  });

  it('prevents self-role changes and protects the last owner', async () => {
    const account = await seedAccount(database.pool, {
      organisationName: 'Owner Protection Organisation',
      companyNames: ['Owner Protection Company'],
      email: email('owner-protect'),
      name: 'Protected Owner',
      role: 'OWNER',
      scope: 'all',
    });
    const ownerEmail = (
      await database.pool.query<{ email: string }>(`SELECT email FROM users WHERE id = $1`, [account.userId])
    ).rows[0]!.email;
    const ownerSession = await login(app, ownerEmail);

    const selfChange = await app.inject({
      method: 'PATCH',
      url: `/api/v1/organisations/${account.organisationId}/members/${account.userId}`,
      headers: authHeaders(ownerSession.cookies),
      payload: { role: 'ADMIN' },
    });
    expect(selfChange.statusCode).toBe(403);
    expect(selfChange.json()).toMatchObject({ code: 'CANNOT_CHANGE_OWN_ROLE' });

    const adminEmail = email('admin-protect');
    const adminId = await seedUser(database.pool, { email: adminEmail, name: 'Protected Admin' });
    await seedMembership(database.pool, account.organisationId, adminId, 'ADMIN');
    const adminSession = await login(app, adminEmail);

    const demoteLastOwner = await app.inject({
      method: 'PATCH',
      url: `/api/v1/organisations/${account.organisationId}/members/${account.userId}`,
      headers: authHeaders(adminSession.cookies),
      payload: { role: 'ADMIN' },
    });
    expect(demoteLastOwner.statusCode).toBe(409);
    expect(demoteLastOwner.json()).toMatchObject({ code: 'LAST_OWNER_PROTECTED' });

    const adminCannotGrantOwner = await app.inject({
      method: 'PATCH',
      url: `/api/v1/organisations/${account.organisationId}/members/${adminId}`,
      headers: authHeaders(ownerSession.cookies),
      payload: { role: 'OWNER' },
    });
    // The owner can grant owner. The admin identity is not the actor here; this checks the owner
    // path while the separate check below proves an admin cannot do the same.
    expect(adminCannotGrantOwner.statusCode).toBe(200);

    const secondAdminEmail = email('admin-two');
    const secondAdminId = await seedUser(database.pool, { email: secondAdminEmail, name: 'Second Admin' });
    await seedMembership(database.pool, account.organisationId, secondAdminId, 'ADMIN');
    const secondAdminSession = await login(app, secondAdminEmail);
    const forbiddenGrant = await app.inject({
      method: 'PATCH',
      url: `/api/v1/organisations/${account.organisationId}/members/${secondAdminId}`,
      headers: authHeaders(secondAdminSession.cookies),
      payload: { role: 'OWNER' },
    });
    expect(forbiddenGrant.statusCode).toBe(403);
  });

  it('revokes sessions on password reset and rejects reused or expired reset tokens', async () => {
    const userEmail = email('reset-user');
    const userId = await seedUser(database.pool, { email: userEmail, name: 'Reset User' });
    const session = await login(app, userEmail);
    const before = sender.messages.length;

    const forgot = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/forgot-password',
      payload: { email: userEmail },
    });
    expect(forgot.statusCode).toBe(202);
    expect(sender.messages.length).toBe(before + 1);
    const resetToken = tokenFromEmail(sender.messages.at(-1)!.text, 'reset-password');

    const neutral = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/forgot-password',
      payload: { email: 'missing@example.test' },
    });
    expect(neutral.statusCode).toBe(202);
    expect(sender.messages.length).toBe(before + 1);

    const newPassword = 'New-Correct-Horse-77';
    const reset = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      payload: { token: resetToken, password: newPassword },
    });
    expect(reset.statusCode).toBe(200);

    const oldSession = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: authHeaders(session.cookies),
    });
    expect(oldSession.statusCode).toBe(401);
    expect(oldSession.json()).toMatchObject({ code: 'SESSION_EXPIRED' });

    const oldLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: userEmail, password: TEST_PASSWORD },
      remoteAddress: '127.0.0.10',
    });
    expect(oldLogin.statusCode).toBe(401);

    const newLogin = await login(app, userEmail, newPassword, '127.0.0.11');
    expect(newLogin.body.user.email).toBe(userEmail);

    const reuse = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      payload: { token: resetToken, password: 'Another-Correct-Horse-88' },
    });
    expect(reuse.statusCode).toBe(400);
    expect(reuse.json()).toMatchObject({ code: 'PASSWORD_RESET_INVALID' });

    // Expired token.
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/forgot-password',
      payload: { email: userEmail },
    });
    const expiredToken = tokenFromEmail(sender.messages.at(-1)!.text, 'reset-password');
    await database.pool.query(
      `UPDATE password_reset_tokens SET expires_at = now() - interval '1 hour' WHERE token_hash = $1`,
      [hashToken(expiredToken)],
    );
    const expired = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      payload: { token: expiredToken, password: 'Another-Correct-Horse-99' },
    });
    expect(expired.statusCode).toBe(400);

    const stored = await database.pool.query<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE id = $1`,
      [userId],
    );
    expect(stored.rows[0]!.password_hash).toContain('$argon2id$');
    expect(stored.rows[0]!.password_hash).not.toContain(newPassword);
  });

  it('requires CSRF for authenticated mutations and rejects a mismatched token', async () => {
    const userEmail = email('csrf-user');
    await seedUser(database.pool, { email: userEmail, name: 'CSRF User' });
    const session = await login(app, userEmail);

    const noCsrf = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/active-company',
      headers: { cookie: `lv_session=${encodeURIComponent(session.cookies.session)}` },
      payload: { companyId: '00000000-0000-4000-8000-000000000000' },
    });
    // CSRF is checked before the company lookup, so the response is a CSRF failure.
    expect(noCsrf.statusCode).toBe(403);
    expect(noCsrf.json()).toMatchObject({ code: 'CSRF_FAILED' });

    const wrong = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/active-company',
      headers: {
        cookie: `lv_session=${encodeURIComponent(session.cookies.session)}; lv_csrf=${encodeURIComponent(session.cookies.csrf)}`,
        'x-csrf-token': 'not-the-right-token',
      },
      payload: { companyId: '00000000-0000-4000-8000-000000000000' },
    });
    expect(wrong.statusCode).toBe(403);

    const read = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: `lv_session=${encodeURIComponent(session.cookies.session)}` },
    });
    expect(read.statusCode).toBe(200);
  });

  it('lists and revokes sessions and enforces idle expiry', async () => {
    const userEmail = email('session-user');
    await seedUser(database.pool, { email: userEmail, name: 'Session User' });
    const first = await login(app, userEmail, TEST_PASSWORD, '127.0.0.20');
    const second = await login(app, userEmail, TEST_PASSWORD, '127.0.0.21');

    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/sessions',
      headers: authHeaders(first.cookies),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().sessions).toHaveLength(2);
    expect(list.json().sessions.filter((entry: { current: boolean }) => entry.current)).toHaveLength(1);

    const other = list.json().sessions.find((entry: { id: string; current: boolean }) => !entry.current);
    const revoke = await app.inject({
      method: 'DELETE',
      url: `/api/v1/auth/sessions/${other.id}`,
      headers: authHeaders(first.cookies),
    });
    expect(revoke.statusCode).toBe(200);

    const revoked = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: authHeaders(second.cookies),
    });
    expect(revoked.statusCode).toBe(401);

    const stillValid = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: authHeaders(first.cookies),
    });
    expect(stillValid.statusCode).toBe(200);

    const logout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: authHeaders(first.cookies),
    });
    expect(logout.statusCode).toBe(204);
    const afterLogout = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: authHeaders(first.cookies),
    });
    expect(afterLogout.statusCode).toBe(401);

    const third = await login(app, userEmail, TEST_PASSWORD, '127.0.0.22');
    await database.pool.query(
      `UPDATE sessions SET idle_expires_at = now() - interval '1 minute' WHERE token_hash = $1`,
      [hashToken(third.cookies.session)],
    );
    const idle = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: authHeaders(third.cookies),
    });
    expect(idle.statusCode).toBe(401);
    expect(idle.json()).toMatchObject({ code: 'SESSION_EXPIRED' });

    const fourth = await login(app, userEmail, TEST_PASSWORD, '127.0.0.23');
    await database.pool.query(
      `UPDATE sessions
          SET absolute_expires_at = created_at + interval '1 millisecond',
              idle_expires_at = created_at + interval '1 millisecond'
        WHERE token_hash = $1`,
      [hashToken(fourth.cookies.session)],
    );
    const absolute = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: authHeaders(fourth.cookies),
    });
    expect(absolute.statusCode).toBe(401);
    expect(absolute.json()).toMatchObject({ code: 'SESSION_EXPIRED' });
  });

  it('rate-limits repeated login attempts and locks an account after repeated failures', async () => {
    const rateConfig = testConfig(database.url, {
      AUTH_RATE_LIMIT_MAX_ATTEMPTS: '3',
      LOGIN_MAX_ATTEMPTS: '100',
    });
    const rateSender = new MemoryEmailSender();
    const rateApp = await buildApp({
      config: rateConfig,
      pool: database.pool,
      logger: createLogger(rateConfig),
      emailSender: rateSender,
    });
    try {
      const targetEmail = email('rate-user');
      await seedUser(database.pool, { email: targetEmail, name: 'Rate User' });
      let lastStatus = 0;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const response = await rateApp.inject({
          method: 'POST',
          url: '/api/v1/auth/login',
          payload: { email: targetEmail, password: 'wrong-password-value' },
          remoteAddress: '127.0.0.30',
        });
        lastStatus = response.statusCode;
      }
      expect(lastStatus).toBe(429);
    } finally {
      await rateApp.close();
    }

    const lockConfig = testConfig(database.url, {
      AUTH_RATE_LIMIT_MAX_ATTEMPTS: '100',
      LOGIN_MAX_ATTEMPTS: '2',
    });
    const lockSender = new MemoryEmailSender();
    const lockApp = await buildApp({
      config: lockConfig,
      pool: database.pool,
      logger: createLogger(lockConfig),
      emailSender: lockSender,
    });
    try {
      const lockEmail = email('lock-user');
      await seedUser(database.pool, { email: lockEmail, name: 'Lock User' });
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const response = await lockApp.inject({
          method: 'POST',
          url: '/api/v1/auth/login',
          payload: { email: lockEmail, password: 'wrong-password-value' },
          remoteAddress: `127.0.1.${attempt + 1}`,
        });
        expect(response.statusCode).toBe(401);
      }
      // Simulate the rate-limit window elapsing so this request reaches the account-lock check.
      await database.pool.query(`DELETE FROM rate_limit_counters WHERE bucket_key LIKE 'auth:login:email:%'`);
      const locked = await lockApp.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email: lockEmail, password: TEST_PASSWORD },
        remoteAddress: '127.0.1.9',
      });
      expect(locked.statusCode).toBe(401);
      expect(locked.json()).toMatchObject({ code: 'INVALID_CREDENTIALS' });
    } finally {
      await lockApp.close();
    }
  });

  it('verifies an email once and audits identity events without secrets', async () => {
    const userEmail = email('verify-user');
    await seedUser(database.pool, { email: userEmail, name: 'Verify User', verified: false });
    const session = await login(app, userEmail);
    const meBefore = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: authHeaders(session.cookies),
    });
    expect(meBefore.json().user.emailVerified).toBe(false);

    const before = sender.messages.length;
    const resend = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/resend-verification',
      headers: authHeaders(session.cookies),
    });
    expect(resend.statusCode).toBe(202);
    expect(sender.messages.length).toBe(before + 1);
    const token = tokenFromEmail(sender.messages.at(-1)!.text, 'verify-email');

    const verify = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email',
      payload: { token },
    });
    expect(verify.statusCode).toBe(200);
    const meAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: authHeaders(session.cookies),
    });
    expect(meAfter.json().user.emailVerified).toBe(true);

    const reuse = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email',
      payload: { token },
    });
    expect(reuse.statusCode).toBe(400);

    const audit = await database.pool.query<{ action: string; after_json: unknown }>(
      `SELECT action, after_json FROM audit_events
        WHERE action IN ('auth.login.succeeded', 'invitation.created', 'invitation.accepted',
                         'membership.updated', 'auth.password_reset.completed')
        ORDER BY created_at ASC`,
    );
    const actions = new Set(audit.rows.map((row) => row.action));
    for (const expected of [
      'auth.login.succeeded',
      'invitation.created',
      'invitation.accepted',
      'membership.updated',
      'auth.password_reset.completed',
    ]) {
      expect(actions.has(expected)).toBe(true);
    }
    const serialised = JSON.stringify(audit.rows);
    expect(serialised).not.toContain(TEST_PASSWORD);
    expect(serialised).not.toContain('Correct-Horse');
  });

  it('requires a verified actor, rejects duplicate members and gives unscoped non-admins no companies', async () => {
    const account = await seedAccount(database.pool, {
      organisationName: 'Verification Organisation',
      companyNames: ['Verification Company'],
      email: email('verified-owner'),
      name: 'Verified Owner',
      role: 'OWNER',
      scope: 'all',
    });
    const ownerEmail = (
      await database.pool.query<{ email: string }>(`SELECT email FROM users WHERE id = $1`, [account.userId])
    ).rows[0]!.email;
    const ownerSession = await login(app, ownerEmail);

    // Existing member in the organisation.
    const memberEmail = email('existing-member');
    const memberId = await seedUser(database.pool, { email: memberEmail, name: 'Existing Member' });
    await seedMembership(database.pool, account.organisationId, memberId, 'ACCOUNTANT');
    const duplicate = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${account.organisationId}/invitations`,
      headers: authHeaders(ownerSession.cookies),
      payload: { email: memberEmail, role: 'ACCOUNTANT', companyIds: [account.companyIds[0]] },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ code: 'ALREADY_MEMBER' });

    // Unverified administrator cannot invite.
    const unverifiedEmail = email('unverified-admin');
    const unverifiedId = await seedUser(database.pool, {
      email: unverifiedEmail,
      name: 'Unverified Admin',
      verified: false,
    });
    await seedMembership(database.pool, account.organisationId, unverifiedId, 'ADMIN');
    const unverifiedSession = await login(app, unverifiedEmail);
    const blocked = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${account.organisationId}/invitations`,
      headers: authHeaders(unverifiedSession.cookies),
      payload: { email: email('blocked-invite'), role: 'ACCOUNTANT', companyIds: [account.companyIds[0]] },
    });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json()).toMatchObject({ code: 'EMAIL_VERIFICATION_REQUIRED' });

    // An accountant with no explicit company scope gets no company access. Only owner/admin are
    // organisation-wide by default.
    const unscopedEmail = email('unscoped-accountant');
    const unscopedId = await seedUser(database.pool, { email: unscopedEmail, name: 'Unscoped Accountant' });
    await seedMembership(database.pool, account.organisationId, unscopedId, 'ACCOUNTANT');
    const unscopedSession = await login(app, unscopedEmail);
    const unscopedMe = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: authHeaders(unscopedSession.cookies),
    });
    expect(unscopedMe.statusCode).toBe(200);
    expect(unscopedMe.json().companies).toEqual([]);
    const denied = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${account.companyIds[0]}`,
      headers: authHeaders(unscopedSession.cookies),
    });
    expect(denied.statusCode).toBe(404);
  });

  it('refuses duplicate membership invitations and unknown-email login with generic errors', async () => {
    const account = await seedAccount(database.pool, {
      organisationName: 'Duplicate Organisation',
      companyNames: ['Duplicate Company'],
      email: email('duplicate-owner'),
      name: 'Duplicate Owner',
      role: 'OWNER',
      scope: 'all',
    });
    const ownerEmail = (
      await database.pool.query<{ email: string }>(`SELECT email FROM users WHERE id = $1`, [account.userId])
    ).rows[0]!.email;
    const ownerSession = await login(app, ownerEmail);

    const duplicate = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${account.organisationId}/invitations`,
      headers: authHeaders(ownerSession.cookies),
      payload: { email: ownerEmail, role: 'ADMIN', companyIds: [] },
    });
    // Self-invitation is rejected before the existing-member check.
    expect(duplicate.statusCode).toBe(400);

    const unknown = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: email('unknown'), password: 'some-password-value' },
      remoteAddress: '127.0.2.1',
    });
    const wrong = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: ownerEmail, password: 'some-password-value' },
      remoteAddress: '127.0.2.2',
    });
    expect(unknown.statusCode).toBe(401);
    expect(wrong.statusCode).toBe(401);
    expect(unknown.json().message).toBe(wrong.json().message);
  });

  it('freezes immutable audit scope on write, isolates sibling clients & reassigned staff, and restricts legacy company_id IS NULL rows (TEN-001)', async () => {
    const firm1 = await seedOrganisation(database.pool, 'CA Firm One');
    const alphaId = await seedCompany(database.pool, firm1, 'Client Alpha Ltd');
    const betaId = await seedCompany(database.pool, firm1, 'Client Beta Ltd');

    const firm2 = await seedOrganisation(database.pool, 'CA Firm Two');
    const gammaId = await seedCompany(database.pool, firm2, 'Client Gamma Ltd');

    const firm1OwnerEmail = email('firm1-owner');
    const firm1OwnerId = await seedUser(database.pool, { email: firm1OwnerEmail, name: 'Firm1 Owner' });
    const firm1OwnerMembership = await seedMembership(database.pool, firm1, firm1OwnerId, 'OWNER');
    await seedCompanyMembership(database.pool, firm1, alphaId, firm1OwnerMembership);
    await seedCompanyMembership(database.pool, firm1, betaId, firm1OwnerMembership);

    const firm2OwnerEmail = email('firm2-owner');
    const firm2OwnerId = await seedUser(database.pool, { email: firm2OwnerEmail, name: 'Firm2 Owner' });
    const firm2OwnerMembership = await seedMembership(database.pool, firm2, firm2OwnerId, 'OWNER');
    await seedCompanyMembership(database.pool, firm2, gammaId, firm2OwnerMembership);

    const firm1OwnerSession = await login(app, firm1OwnerEmail, TEST_PASSWORD, '127.0.5.1');
    const firm2OwnerSession = await login(app, firm2OwnerEmail, TEST_PASSWORD, '127.0.5.2');

    // Beta-only invitation must never leak into Alpha audit or CSV export.
    const betaOnlyEmail = email('beta-only-invitee');
    const betaInvite = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${firm1}/invitations`,
      headers: authHeaders(firm1OwnerSession.cookies),
      payload: { email: betaOnlyEmail, role: 'ACCOUNTANT', companyIds: [betaId] },
    });
    expect(betaInvite.statusCode).toBe(201);

    // Shared [Alpha, Beta] invitation must disclose only [Alpha] to Alpha and only [Beta] to Beta.
    const sharedInviteeEmail = email('shared-staff-invitee');
    const sharedInvite = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${firm1}/invitations`,
      headers: authHeaders(firm1OwnerSession.cookies),
      payload: { email: sharedInviteeEmail, role: 'AUDITOR', companyIds: [alphaId, betaId] },
    });
    expect(sharedInvite.statusCode).toBe(201);

    // Org-wide invitation (companyIds: []) must stay in organisation-level audit only.
    const orgWideEmail = email('org-wide-admin-invitee');
    const orgInvite = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${firm1}/invitations`,
      headers: authHeaders(firm1OwnerSession.cookies),
      payload: { email: orgWideEmail, role: 'ADMIN', companyIds: [] },
    });
    expect(orgInvite.statusCode).toBe(201);

    // Reassigned staff scenario: delegate starts on Alpha, acts, then is moved from Alpha -> Beta.
    const delegateEmail = email('reassigned-delegate');
    const delegateInvite = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${firm1}/invitations`,
      headers: authHeaders(firm1OwnerSession.cookies),
      payload: { email: delegateEmail, role: 'ACCOUNTANT', companyIds: [alphaId] },
    });
    expect(delegateInvite.statusCode).toBe(201);
    const delegateToken = tokenFromEmail(sender.messages.at(-1)!.text, 'accept-invitation');
    const delegateAccept = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/invitations/accept',
      payload: { token: delegateToken, name: 'Reassigned Staff', password: TEST_PASSWORD },
      remoteAddress: '127.0.5.3',
    });
    expect(delegateAccept.statusCode).toBe(200);
    const delegateId = delegateAccept.json().user.id as string;

    // Legacy ambiguous company_id IS NULL audit row (no company scope).
    await database.pool.query(
      `INSERT INTO audit_events (organisation_id, company_id, actor_user_id, action, entity_type, entity_id, after_json)
       VALUES ($1::uuid, NULL, $2::uuid, 'legacy.org_setting_changed', 'organisation', $1::text, $3::jsonb)`,
      [firm1, delegateId, JSON.stringify({ legacyMarker: 'ambiguous-legacy-null-company' })],
    );

    // Reassign delegate: revoke Alpha grant and grant Beta access.
    const revokeAlpha = await app.inject({
      method: 'DELETE',
      url: `/api/v1/organisations/${firm1}/members/${delegateId}/companies/${alphaId}`,
      headers: authHeaders(firm1OwnerSession.cookies),
    });
    expect(revokeAlpha.statusCode).toBe(200);

    const grantBeta = await app.inject({
      method: 'PUT',
      url: `/api/v1/organisations/${firm1}/members/${delegateId}/companies/${betaId}`,
      headers: authHeaders(firm1OwnerSession.cookies),
      payload: { roleOverride: null },
    });
    expect(grantBeta.statusCode).toBe(200);

    // Delegate now logs in on Beta.
    await login(app, delegateEmail, TEST_PASSWORD, '127.0.5.4');

    // Verify Alpha audit list & CSV export.
    const alphaAudit = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${alphaId}/audit-events?limit=200`,
      headers: authHeaders(firm1OwnerSession.cookies),
    });
    expect(alphaAudit.statusCode).toBe(200);
    const alphaText = JSON.stringify(alphaAudit.json().entries);
    expect(alphaText).not.toContain(betaOnlyEmail);
    expect(alphaText).not.toContain(betaId);
    expect(alphaText).not.toContain(orgWideEmail);
    expect(alphaText).not.toContain('legacy.org_setting_changed');
    expect(alphaText).not.toContain('ambiguous-legacy-null-company');
    expect(alphaText).toContain(sharedInviteeEmail);
    expect(alphaText).toContain(delegateEmail);
    expect(
      alphaAudit
        .json()
        .entries.some(
          (entry: { action: string; actorUserId: string | null }) =>
            entry.action === 'invitation.accepted' && entry.actorUserId === delegateId,
        ),
    ).toBe(true);

    const alphaSharedRow = alphaAudit
      .json()
      .entries.find(
        (entry: { action: string; after?: { email?: string } }) =>
          entry.action === 'invitation.created' && entry.after?.email === sharedInviteeEmail,
      );
    expect(alphaSharedRow?.after?.companyIds).toEqual([alphaId]);

    const alphaCsv = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${alphaId}/audit-events/export.csv`,
      headers: authHeaders(firm1OwnerSession.cookies),
    });
    expect(alphaCsv.statusCode).toBe(200);
    expect(alphaCsv.body).not.toContain(betaOnlyEmail);
    expect(alphaCsv.body).not.toContain(betaId);
    expect(alphaCsv.body).not.toContain(orgWideEmail);
    expect(alphaCsv.body).not.toContain('legacy.org_setting_changed');

    // Verify Beta audit list & CSV export never pull delegate's historical Alpha events or Alpha ID.
    const betaAudit = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${betaId}/audit-events?limit=200`,
      headers: authHeaders(firm1OwnerSession.cookies),
    });
    expect(betaAudit.statusCode).toBe(200);
    const betaEntries = betaAudit.json().entries as Array<{
      action: string;
      actorUserId: string | null;
      after?: { email?: string };
    }>;
    const betaText = JSON.stringify(betaEntries);
    expect(betaText).toContain(betaOnlyEmail);
    expect(betaText).toContain(sharedInviteeEmail);
    expect(betaText).not.toContain(alphaId);
    expect(betaText).not.toContain(orgWideEmail);
    expect(betaText).not.toContain('legacy.org_setting_changed');
    expect(
      betaEntries.some(
        (entry) =>
          (entry.action === 'invitation.accepted' && entry.actorUserId === delegateId) ||
          (entry.action === 'invitation.created' && entry.after?.email === delegateEmail),
      ),
    ).toBe(false);
    // Reassigned delegate's post-reassignment login on Beta is legitimately recorded in Beta.
    expect(
      betaEntries.some((entry) => entry.action === 'auth.login.succeeded' && entry.actorUserId === delegateId),
    ).toBe(true);

    // Firm 2 sees zero Firm 1 events.
    const gammaAudit = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${gammaId}/audit-events?limit=200`,
      headers: authHeaders(firm2OwnerSession.cookies),
    });
    expect(gammaAudit.statusCode).toBe(200);
    const gammaText = JSON.stringify(gammaAudit.json().entries);
    expect(gammaText).not.toContain(betaOnlyEmail);
    expect(gammaText).not.toContain(sharedInviteeEmail);
    expect(gammaText).not.toContain(delegateEmail);

    // Organisation-level audit view keeps org-wide & legacy company_id IS NULL rows for authorised org admins.
    const orgAudit = await app.inject({
      method: 'GET',
      url: `/api/v1/organisations/${firm1}/audit-events?limit=200`,
      headers: authHeaders(firm1OwnerSession.cookies),
    });
    expect(orgAudit.statusCode).toBe(200);
    const orgText = JSON.stringify(orgAudit.json().entries);
    expect(orgText).toContain(orgWideEmail);
    expect(orgText).toContain('legacy.org_setting_changed');
    expect(orgText).toContain('ambiguous-legacy-null-company');

    const delegateSession = await login(app, delegateEmail, TEST_PASSWORD, '127.0.5.5');
    const delegateOrgAudit = await app.inject({
      method: 'GET',
      url: `/api/v1/organisations/${firm1}/audit-events`,
      headers: authHeaders(delegateSession.cookies),
    });
    expect(delegateOrgAudit.statusCode).toBe(403);

    const crossFirmOrgAudit = await app.inject({
      method: 'GET',
      url: `/api/v1/organisations/${firm1}/audit-events`,
      headers: authHeaders(firm2OwnerSession.cookies),
    });
    expect(crossFirmOrgAudit.statusCode).toBe(404);

    // Shadow comparison against synthetic history verifies Old vs New audit & grant deltas.
    const shadow = await compareAccessAndAuditShadow(database.pool, {
      organisationId: firm1,
      companyIds: [alphaId, betaId],
    });
    expect(shadow.auditDeltas[alphaId]!.suppressedLegacyOrCrossClientEventIds.length).toBeGreaterThanOrEqual(2);
    expect(shadow.auditDeltas[betaId]!.suppressedLegacyOrCrossClientEventIds.length).toBeGreaterThanOrEqual(2);
  });

  it('mutates, updates and revokes per-client grants atomically and blocks final-grant NOT EXISTS escalation for ADMIN/OWNER (TEN-004)', async () => {
    const orgId = await seedOrganisation(database.pool, 'Firm Ten-004');
    const alphaId = await seedCompany(database.pool, orgId, 'Client A');
    const betaId = await seedCompany(database.pool, orgId, 'Client B');

    const ownerEmail = email('t004-owner');
    const ownerId = await seedUser(database.pool, { email: ownerEmail, name: 'Primary Owner' });
    await seedMembership(database.pool, orgId, ownerId, 'OWNER'); // implicit primary owner
    const ownerSession = await login(app, ownerEmail, TEST_PASSWORD, '127.0.6.1');

    // Active consultant starts scoped only to Alpha.
    const consultantEmail = email('t004-consultant');
    const consultantId = await seedUser(database.pool, { email: consultantEmail, name: 'Consultant' });
    const consultantMembership = await seedMembership(database.pool, orgId, consultantId, 'ACCOUNTANT');
    await seedCompanyMembership(database.pool, orgId, alphaId, consultantMembership, 'PAYROLL_OPERATOR');

    // Grant Beta with AUDITOR override and update Alpha override via PATCH.
    const grantBetaRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/organisations/${orgId}/members/${consultantId}/companies/${betaId}`,
      headers: authHeaders(ownerSession.cookies),
      payload: { roleOverride: 'AUDITOR' },
    });
    expect(grantBetaRes.statusCode).toBe(200);

    const patchAlphaRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/organisations/${orgId}/members/${consultantId}/companies/${alphaId}`,
      headers: authHeaders(ownerSession.cookies),
      payload: { roleOverride: 'ACCOUNTANT' },
    });
    expect(patchAlphaRes.statusCode).toBe(200);

    const consultantSession = await login(app, consultantEmail, TEST_PASSWORD, '127.0.6.2');
    const meBoth = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: authHeaders(consultantSession.cookies),
    });
    expect(meBoth.statusCode).toBe(200);
    expect(meBoth.json().companies.map((c: { id: string; role: string }) => ({ id: c.id, role: c.role }))).toEqual([
      { id: alphaId, role: 'ACCOUNTANT' },
      { id: betaId, role: 'AUDITOR' },
    ]);

    // Revoke Alpha while preserving Beta grant & keeping session valid for Beta.
    const revokeAlphaRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/organisations/${orgId}/members/${consultantId}/companies/${alphaId}`,
      headers: authHeaders(ownerSession.cookies),
    });
    expect(revokeAlphaRes.statusCode).toBe(200);

    const alphaReadAfter = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${alphaId}/audit-events`,
      headers: authHeaders(consultantSession.cookies),
    });
    expect(alphaReadAfter.statusCode).toBe(404);

    const alphaWriteAfter = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${alphaId}/branches`,
      headers: authHeaders(consultantSession.cookies),
      payload: { code: 'SUB', nameEn: 'Unauthorized Branch', isPrincipal: false },
    });
    expect(alphaWriteAfter.statusCode).toBe(404);

    const alphaExportAfter = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${alphaId}/audit-events/export.csv`,
      headers: authHeaders(consultantSession.cookies),
    });
    expect(alphaExportAfter.statusCode).toBe(404);

    // Beta remains fully accessible on the same session.
    const betaReadAfter = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${betaId}`,
      headers: authHeaders(consultantSession.cookies),
    });
    expect(betaReadAfter.statusCode).toBe(200);
    expect(betaReadAfter.json().role).toBe('AUDITOR');

    const meAfterPartial = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: authHeaders(consultantSession.cookies),
    });
    expect(meAfterPartial.statusCode).toBe(200);
    expect(meAfterPartial.json().companies.map((c: { id: string }) => c.id)).toEqual([betaId]);
    expect(meAfterPartial.json().activeCompanyId).toBe(betaId);

    // Explicit ADMIN & explicit OWNER scoped to [Alpha]: revoking their FINAL grant must NOT drop into implicit org-wide access.
    const scopedAdminEmail = email('t004-scoped-admin');
    const scopedAdminId = await seedUser(database.pool, { email: scopedAdminEmail, name: 'Scoped Admin' });
    const scopedAdminMembership = await seedMembership(database.pool, orgId, scopedAdminId, 'ADMIN');
    await seedCompanyMembership(database.pool, orgId, alphaId, scopedAdminMembership);

    const scopedOwnerEmail = email('t004-scoped-owner');
    const scopedOwnerId = await seedUser(database.pool, { email: scopedOwnerEmail, name: 'Scoped Owner' });
    const scopedOwnerMembership = await seedMembership(database.pool, orgId, scopedOwnerId, 'OWNER');
    await seedCompanyMembership(database.pool, orgId, alphaId, scopedOwnerMembership);

    // Admin cannot grant/revoke OWNER or assign OWNER roleOverride.
    const scopedAdminLoginBefore = await login(app, scopedAdminEmail, TEST_PASSWORD, '127.0.6.3');
    const adminMutateOwner = await app.inject({
      method: 'DELETE',
      url: `/api/v1/organisations/${orgId}/members/${scopedOwnerId}/companies/${alphaId}`,
      headers: authHeaders(scopedAdminLoginBefore.cookies),
    });
    expect(adminMutateOwner.statusCode).toBe(403);

    const adminAssignOwnerOverride = await app.inject({
      method: 'PUT',
      url: `/api/v1/organisations/${orgId}/members/${consultantId}/companies/${betaId}`,
      headers: authHeaders(scopedAdminLoginBefore.cookies),
      payload: { roleOverride: 'OWNER' },
    });
    expect(adminAssignOwnerOverride.statusCode).toBe(403);

    const scopedOwnerLoginBefore = await login(app, scopedOwnerEmail, TEST_PASSWORD, '127.0.6.4');

    // Primary owner revokes FINAL grant of scopedAdmin and scopedOwner.
    const revokeScopedAdmin = await app.inject({
      method: 'DELETE',
      url: `/api/v1/organisations/${orgId}/members/${scopedAdminId}/companies/${alphaId}`,
      headers: authHeaders(ownerSession.cookies),
    });
    expect(revokeScopedAdmin.statusCode).toBe(200);

    const revokeScopedOwner = await app.inject({
      method: 'DELETE',
      url: `/api/v1/organisations/${orgId}/members/${scopedOwnerId}/companies/${alphaId}`,
      headers: authHeaders(ownerSession.cookies),
    });
    expect(revokeScopedOwner.statusCode).toBe(200);

    // Existing sessions must be rejected immediately across reads, writes, and exports.
    for (const staleCookies of [scopedAdminLoginBefore.cookies, scopedOwnerLoginBefore.cookies]) {
      for (const targetId of [alphaId, betaId]) {
        const readRes = await app.inject({
          method: 'GET',
          url: `/api/v1/companies/${targetId}`,
          headers: authHeaders(staleCookies),
        });
        expect([401, 404]).toContain(readRes.statusCode);
        const exportRes = await app.inject({
          method: 'GET',
          url: `/api/v1/companies/${targetId}/audit-events/export.csv`,
          headers: authHeaders(staleCookies),
        });
        expect([401, 404]).toContain(exportRes.statusCode);
      }
    }

    // Even after fresh login, neither scopedAdmin nor scopedOwner regains implicit access to Alpha or Beta.
    for (const [label, addr] of [
      [scopedAdminEmail, '127.0.6.5'],
      [scopedOwnerEmail, '127.0.6.6'],
    ] as const) {
      const fresh = await login(app, label, TEST_PASSWORD, addr);
      expect(fresh.body.companies).toEqual([]);
      expect(fresh.body.activeCompanyId).toBeNull();
      for (const targetId of [alphaId, betaId]) {
        const read = await app.inject({
          method: 'GET',
          url: `/api/v1/companies/${targetId}/audit-events`,
          headers: authHeaders(fresh.cookies),
        });
        expect(read.statusCode).toBe(404);
        const write = await app.inject({
          method: 'POST',
          url: `/api/v1/companies/${targetId}/branches`,
          headers: authHeaders(fresh.cookies),
          payload: { code: 'BLK', nameEn: 'Blocked Branch', isPrincipal: false },
        });
        expect(write.statusCode).toBe(404);
        const exp = await app.inject({
          method: 'GET',
          url: `/api/v1/companies/${targetId}/audit-events/export.csv`,
          headers: authHeaders(fresh.cookies),
        });
        expect(exp.statusCode).toBe(404);
      }
    }

    // DB keeps REVOKED row (explicitScope = true) rather than deleting back into NOT EXISTS.
    const cmRows = await database.pool.query<{ membership_id: string; status: string; revoked_at: Date | null }>(
      `SELECT membership_id, status, revoked_at
         FROM company_memberships
        WHERE membership_id = ANY($1::uuid[])`,
      [[scopedAdminMembership, scopedOwnerMembership]],
    );
    expect(cmRows.rows).toHaveLength(2);
    expect(cmRows.rows.every((r) => r.status === 'REVOKED' && r.revoked_at !== null)).toBe(true);

    const membersRes = await app.inject({
      method: 'GET',
      url: `/api/v1/organisations/${orgId}/members`,
      headers: authHeaders(ownerSession.cookies),
    });
    expect(membersRes.statusCode).toBe(200);
    for (const uid of [scopedAdminId, scopedOwnerId]) {
      const summary = membersRes.json().members.find((m: { userId: string }) => m.userId === uid);
      expect(summary?.explicitScope).toBe(true);
      expect(summary?.companyScope).toEqual([]);
    }

    const shadowTen004 = await compareAccessAndAuditShadow(database.pool, {
      organisationId: orgId,
      companyIds: [alphaId, betaId],
    });
    for (const uid of [scopedAdminId, scopedOwnerId]) {
      const delta = shadowTen004.grantDeltas.find((d) => d.userId === uid);
      expect(delta?.hasRevokedGrant).toBe(true);
      expect(delta?.oldAccessibleCount).toBe(2);
      expect(delta?.newAccessibleCount).toBe(0);
      expect(delta?.escalationPrevented).toBe(true);
    }
  });

  it('clears stale role_override, revoked_at, revoked_by and updates granted_by when re-inviting a removed member', async () => {
    const orgId = await seedOrganisation(database.pool, 'Reinvite Safety Org');
    const alphaId = await seedCompany(database.pool, orgId, 'Reinvite Client Alpha');

    const ownerEmail = email('reinv-owner');
    const ownerId = await seedUser(database.pool, { email: ownerEmail, name: 'Primary Owner' });
    await seedMembership(database.pool, orgId, ownerId, 'OWNER');

    const secondAdminEmail = email('reinv-admin2');
    const secondAdminId = await seedUser(database.pool, { email: secondAdminEmail, name: 'Second Admin' });
    await seedMembership(database.pool, orgId, secondAdminId, 'ADMIN');

    const staffEmail = email('reinv-staff');
    const staffId = await seedUser(database.pool, { email: staffEmail, name: 'Former Controller' });
    const staffMembership = await seedMembership(database.pool, orgId, staffId, 'ACCOUNTANT');
    await seedCompanyMembership(database.pool, orgId, alphaId, staffMembership, 'CONTROLLER');

    const ownerSession = await login(app, ownerEmail, TEST_PASSWORD, '127.0.7.1');
    const secondAdminSession = await login(app, secondAdminEmail, TEST_PASSWORD, '127.0.7.2');

    // Remove the staff member from the organisation (marks company_memberships REVOKED with revoked_at/revoked_by).
    const removeRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/organisations/${orgId}/members/${staffId}`,
      headers: authHeaders(ownerSession.cookies),
      payload: { status: 'REMOVED' },
    });
    expect(removeRes.statusCode).toBe(200);

    // Second admin re-invites the removed member strictly as AUDITOR on Alpha.
    const reinviteRes = await app.inject({
      method: 'POST',
      url: `/api/v1/organisations/${orgId}/invitations`,
      headers: authHeaders(secondAdminSession.cookies),
      payload: { email: staffEmail, role: 'AUDITOR', companyIds: [alphaId] },
    });
    expect(reinviteRes.statusCode).toBe(201);
    const reinviteToken = tokenFromEmail(sender.messages.at(-1)!.text, 'accept-invitation');

    const staffSession = await login(app, staffEmail, TEST_PASSWORD, '127.0.7.3');
    const acceptRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/invitations/accept',
      headers: authHeaders(staffSession.cookies),
      payload: { token: reinviteToken },
      remoteAddress: '127.0.7.3',
    });
    expect(acceptRes.statusCode, acceptRes.body).toBe(200);
    expect(acceptRes.json().companies.map((c: { id: string; role: string }) => ({ id: c.id, role: c.role }))).toEqual([
      { id: alphaId, role: 'AUDITOR' },
    ]);

    // Stale CONTROLLER privilege escalation must be cleared in both runtime access & database metadata.
    const branchAttempt = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${alphaId}/branches`,
      headers: authHeaders(staffSession.cookies),
      payload: { code: 'ESC', nameEn: 'Escalation Branch', isPrincipal: false },
    });
    expect(branchAttempt.statusCode).toBe(403);

    const cmRow = await database.pool.query<{
      status: string;
      role_override: string | null;
      granted_by: string | null;
      revoked_at: Date | null;
      revoked_by: string | null;
    }>(
      `SELECT status, role_override, granted_by, revoked_at, revoked_by
         FROM company_memberships
        WHERE organisation_id = $1 AND company_id = $2 AND membership_id = $3`,
      [orgId, alphaId, staffMembership],
    );
    expect(cmRow.rows[0]?.status).toBe('ACTIVE');
    expect(cmRow.rows[0]?.role_override).toBeNull();
    expect(cmRow.rows[0]?.granted_by).toBe(secondAdminId);
    expect(cmRow.rows[0]?.revoked_at).toBeNull();
    expect(cmRow.rows[0]?.revoked_by).toBeNull();
  });

  it('revokes active Firm 1 sessions on final-grant revocation while preserving independent Firm 2 sessions', async () => {
    const firm1 = await seedOrganisation(database.pool, 'MultiFirm One');
    const alphaId = await seedCompany(database.pool, firm1, 'Firm1 Alpha');
    const firm2 = await seedOrganisation(database.pool, 'MultiFirm Two');
    const gammaId = await seedCompany(database.pool, firm2, 'Firm2 Gamma');

    const firm1OwnerEmail = email('mf-owner');
    const firm1OwnerId = await seedUser(database.pool, { email: firm1OwnerEmail, name: 'Firm1 Owner' });
    await seedMembership(database.pool, firm1, firm1OwnerId, 'OWNER');
    const firm1OwnerSession = await login(app, firm1OwnerEmail, TEST_PASSWORD, '127.0.8.1');

    const dualEmail = email('mf-dual');
    const dualId = await seedUser(database.pool, { email: dualEmail, name: 'Dual Firm Staff' });
    const f1Mem = await seedMembership(database.pool, firm1, dualId, 'ACCOUNTANT');
    await seedCompanyMembership(database.pool, firm1, alphaId, f1Mem);
    const f2Mem = await seedMembership(database.pool, firm2, dualId, 'ACCOUNTANT');
    await seedCompanyMembership(database.pool, firm2, gammaId, f2Mem);

    // Session 1 active on Firm 1 Alpha; Session 2 active on Firm 2 Gamma.
    const f1Session = await login(app, dualEmail, TEST_PASSWORD, '127.0.8.2');
    const f1Switch = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/active-company',
      headers: authHeaders(f1Session.cookies),
      payload: { companyId: alphaId },
    });
    expect(f1Switch.statusCode).toBe(200);

    const f2Session = await login(app, dualEmail, TEST_PASSWORD, '127.0.8.3');
    const f2Switch = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/active-company',
      headers: authHeaders(f2Session.cookies),
      payload: { companyId: gammaId },
    });
    expect(f2Switch.statusCode).toBe(200);

    // Firm 1 revokes user's final grant on Alpha.
    const revokeRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/organisations/${firm1}/members/${dualId}/companies/${alphaId}`,
      headers: authHeaders(firm1OwnerSession.cookies),
    });
    expect(revokeRes.statusCode).toBe(200);
    expect(revokeRes.json().remainingActiveGrants).toBe(0);
    expect(revokeRes.json().sessionsRevoked).toBeGreaterThanOrEqual(1);

    // Firm 1 session must be revoked immediately (401), while Firm 2 session continues working (200).
    const f1Me = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: authHeaders(f1Session.cookies),
    });
    expect(f1Me.statusCode).toBe(401);

    const f2CompanyRead = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${gammaId}`,
      headers: authHeaders(f2Session.cookies),
    });
    expect(f2CompanyRead.statusCode).toBe(200);
  });

  it('materializes sibling client grants instead of dropping them when assigning a role override to an implicit ADMIN/OWNER', async () => {
    const orgId = await seedOrganisation(database.pool, 'Implicit Admin Org');
    const alphaId = await seedCompany(database.pool, orgId, 'Client Alpha');
    const betaId = await seedCompany(database.pool, orgId, 'Client Beta');

    const ownerEmail = email('imp-owner');
    const ownerId = await seedUser(database.pool, { email: ownerEmail, name: 'Primary Owner' });
    await seedMembership(database.pool, orgId, ownerId, 'OWNER');
    const ownerSession = await login(app, ownerEmail, TEST_PASSWORD, '127.0.8.10');

    // Implicit ADMIN: zero rows in company_memberships initially -> org-wide access to Alpha and Beta.
    const implicitAdminEmail = email('imp-admin');
    const implicitAdminId = await seedUser(database.pool, { email: implicitAdminEmail, name: 'Implicit Admin' });
    const implicitAdminMembership = await seedMembership(database.pool, orgId, implicitAdminId, 'ADMIN');

    // Granting a roleOverride on Alpha MUST preserve Beta access by materializing sibling grants.
    const grantAlphaRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/organisations/${orgId}/members/${implicitAdminId}/companies/${alphaId}`,
      headers: authHeaders(ownerSession.cookies),
      payload: { roleOverride: 'CONTROLLER' },
    });
    expect(grantAlphaRes.statusCode).toBe(200);
    expect(grantAlphaRes.json().grant.effectiveRole).toBe('CONTROLLER');

    const adminSession = await login(app, implicitAdminEmail, TEST_PASSWORD, '127.0.8.11');
    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: authHeaders(adminSession.cookies),
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().companies.map((c: { id: string; role: string }) => ({ id: c.id, role: c.role }))).toEqual([
      { id: alphaId, role: 'CONTROLLER' },
      { id: betaId, role: 'ADMIN' },
    ]);

    const betaRead = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${betaId}`,
      headers: authHeaders(adminSession.cookies),
    });
    expect(betaRead.statusCode).toBe(200);

    const materializedRows = await database.pool.query<{
      company_id: string;
      status: string;
      granted_by: string | null;
    }>(
      `SELECT company_id, status, granted_by
         FROM company_memberships
        WHERE membership_id = $1`,
      [implicitAdminMembership],
    );
    expect(materializedRows.rows).toHaveLength(2);
    expect(materializedRows.rows.every((r) => r.status === 'ACTIVE' && r.granted_by === ownerId)).toBe(true);
  });
});
