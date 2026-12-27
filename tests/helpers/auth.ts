import { ALL_SERVER_PERMISSIONS } from '../../src/auth/api';
import type { AuthCompany, AuthMembership, AuthUser, MeResponse } from '../../src/auth/types';

const FIXTURE_USER: AuthUser = {
  id: 'DEMO-OWNER',
  email: 'demo.owner@example.invalid',
  name: 'Test Owner',
  status: 'ACTIVE',
  emailVerified: true,
  emailVerifiedAt: '2026-01-01T00:00:00.000Z',
  lastLoginAt: '2026-11-02T00:00:00.000Z',
};

const FIXTURE_ORGANISATION_ID = 'DEMO-ORG';
const FIXTURE_COMPANY_ID = 'DEMO-COMPANY';

const FIXTURE_MEMBERSHIP: AuthMembership = {
  membershipId: 'DEMO-MEMBERSHIP',
  organisationId: FIXTURE_ORGANISATION_ID,
  organisationName: 'Apex Group',
  role: 'OWNER',
  permissions: [...ALL_SERVER_PERMISSIONS],
};

const FIXTURE_COMPANY: AuthCompany = {
  id: FIXTURE_COMPANY_ID,
  organisationId: FIXTURE_ORGANISATION_ID,
  organisationName: 'Apex Group',
  legalName: 'Apex Group',
  tradeName: 'Apex Demo',
  entityType: 'PRIVATE_LIMITED',
  tin: 'DEMO-TIN',
  bin: 'DEMO-BIN',
  status: 'ACTIVE',
  role: 'OWNER',
  permissions: [...ALL_SERVER_PERMISSIONS],
  explicitScope: false,
};

export function createTestMe(): MeResponse {
  return {
    user: FIXTURE_USER,
    memberships: [FIXTURE_MEMBERSHIP],
    companies: [FIXTURE_COMPANY],
    activeCompanyId: FIXTURE_COMPANY_ID,
    session: {
      id: 'DEMO-SESSION',
      idleExpiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      absoluteExpiresAt: new Date(Date.now() + 12 * 3_600_000).toISOString(),
    },
  };
}
