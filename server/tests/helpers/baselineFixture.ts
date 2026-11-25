import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { Role } from '../../src/auth/permissions.ts';
import {
  TEST_PASSWORD,
  authHeaders,
  authed,
  login,
  seedCompanyMembership,
  seedMembership,
  seedOrganisation,
  seedUser,
  type AppInstance,
  type AuthCookies,
} from './identity.ts';

export interface BaselineFixtureOptions {
  suffix?: string;
  password?: string;
}

export interface BaselineUser {
  id: string;
  email: string;
  membershipId: string;
  role: Role;
  cookies: AuthCookies;
}

export interface BaselineCompanyFixture {
  id: string;
  legalName: string;
  branches: {
    hq: { id: string; code: string; isPrincipal: boolean };
    ctg: { id: string; code: string; isPrincipal: boolean };
  };
  fiscalYearId: string;
  periods: {
    jan: { id: string; code: string; status: string };
    feb: { id: string; code: string; status: string };
    all: Array<{ id: string; code: string; status: string }>;
  };
  accounts: {
    cash: { id: string; code: string };
    capital: { id: string; code: string };
    revenue: { id: string; code: string };
    expense: { id: string; code: string };
  };
  journals: Array<{ id: string; journalNumber: string; branchId: string; periodId: string }>;
}

export interface BaselineFixture {
  organisationId: string;
  companies: {
    alpha: BaselineCompanyFixture;
    beta: BaselineCompanyFixture;
  };
  users: {
    owner: BaselineUser;
    controller: BaselineUser;
    alphaAccountant: BaselineUser;
    alphaOperator: BaselineUser;
    alphaAuditor: BaselineUser;
    betaAccountant: BaselineUser;
  };
  closeRun: {
    id: string;
    companyId: string;
    periodId: string;
    status: string;
    periodStatus: string;
    preparedBy: string;
    submittedBy: string | null;
    decidedBy: string | null;
  };
}

export interface ControlSnapshot {
  migrations: Array<{ id: string; checksum: string }>;
  tables: Array<{ tableName: string; tableType: string }>;
  companies: Array<{ id: string; legalName: string; status: string }>;
  branches: Array<{
    companyId: string;
    legalName: string;
    code: string;
    nameEn: string;
    isPrincipal: boolean;
    status: string;
  }>;
  periods: Array<{ companyId: string; legalName: string; code: string; status: string }>;
  closeRuns: Array<{
    companyId: string;
    legalName: string;
    periodCode: string;
    status: string;
    preparedBy: string;
    submittedBy: string | null;
    decidedBy: string | null;
  }>;
  signedBalances: Array<{
    companyId: string;
    legalName: string;
    accountCode: string;
    accountType: string;
    debitPoisha: string;
    creditPoisha: string;
    signedNetPoisha: string;
  }>;
  companyTotals: Array<{
    companyId: string;
    legalName: string;
    debitPoisha: string;
    creditPoisha: string;
    signedNetPoisha: string;
  }>;
  grants: Array<{
    organisationId: string;
    userId: string;
    email: string;
    orgRole: string;
    orgStatus: string;
    companyId: string | null;
    legalName: string | null;
    roleOverride: string | null;
    effectiveRole: string | null;
    companyStatus: string | null;
  }>;
}

const BASELINE_ACCOUNTS = [
  {
    key: 'cash',
    code: '1010',
    nameEn: 'Cash in Hand',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
  },
  {
    key: 'capital',
    code: '3000',
    nameEn: 'Share Capital',
    accountType: 'EQUITY',
    subCategory: 'EQUITY_CAPITAL',
  },
  {
    key: 'revenue',
    code: '4000',
    nameEn: 'Service Revenue',
    accountType: 'REVENUE',
    subCategory: 'OPERATING_REVENUE',
  },
  {
    key: 'expense',
    code: '5000',
    nameEn: 'Office Expense',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
  },
] as const;

function expectStatus(
  response: { statusCode: number; body: string; json: <T = any>() => T },
  expected: number,
  step: string,
) {
  if (response.statusCode !== expected) {
    throw new Error(`${step} failed (${response.statusCode}, expected ${expected}): ${response.body}`);
  }
  return response.json();
}

async function createCompanySetup(
  app: AppInstance,
  organisationId: string,
  ownerCookies: AuthCookies,
  profile: {
    legalName: string;
    tradeName: string;
    industry: 'TRADING_DISTRIBUTION' | 'SERVICES_IT';
    tin: string;
    bin: string;
    rjscNo: string;
    address: string;
    phone: string;
    email: string;
  },
): Promise<Omit<BaselineCompanyFixture, 'journals'>> {
  const createdCompany = expectStatus(
    await authed(app, ownerCookies, 'POST', `/api/v1/organisations/${organisationId}/companies`, {
      legalName: profile.legalName,
      tradeName: profile.tradeName,
      entityType: 'PRIVATE_LIMITED',
      industry: profile.industry,
      tin: profile.tin,
      bin: profile.bin,
      rjscNo: profile.rjscNo,
      address: profile.address,
      phone: profile.phone,
      email: profile.email,
      reportingFramework: 'IFRS_FOR_SMES_BFRS',
    }),
    201,
    `create company ${profile.legalName}`,
  );
  const companyId = createdCompany.company.id as string;

  const hqBranch = expectStatus(
    await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/branches`, {
      code: 'HQ',
      nameEn: 'Head Office',
      isPrincipal: true,
    }),
    201,
    `create HQ branch for ${profile.legalName}`,
  ).branch as { id: string; code: string; isPrincipal: boolean };

  const ctgBranch = expectStatus(
    await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/branches`, {
      code: 'CTG',
      nameEn: 'Chattogram Branch',
      isPrincipal: false,
    }),
    201,
    `create CTG branch for ${profile.legalName}`,
  ).branch as { id: string; code: string; isPrincipal: boolean };

  const fy = expectStatus(
    await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/fiscal-years`, {
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      label: 'FY 2026',
    }),
    201,
    `create fiscal year for ${profile.legalName}`,
  ).fiscalYear as { id: string; periods: Array<{ id: string; code: string; status: string }> };

  const jan = fy.periods.find((period) => period.code === '2026-01');
  const feb = fy.periods.find((period) => period.code === '2026-02');
  if (!jan || !feb) {
    throw new Error(`Expected 2026-01 and 2026-02 periods for ${profile.legalName}`);
  }

  const accounts: Record<string, { id: string; code: string }> = {};
  for (const spec of BASELINE_ACCOUNTS) {
    const created = expectStatus(
      await authed(app, ownerCookies, 'POST', `/api/v1/companies/${companyId}/accounts`, {
        code: spec.code,
        nameEn: spec.nameEn,
        accountType: spec.accountType,
        subCategory: spec.subCategory,
        ifrsCategory: 'NA_BALANCE_SHEET',
        controlSubledger: 'NONE',
        taxMapping: {},
        isActive: true,
      }),
      201,
      `create account ${spec.code} for ${profile.legalName}`,
    ).account as { id: string; code: string };
    accounts[spec.key] = { id: created.id, code: created.code };
  }

  return {
    id: companyId,
    legalName: profile.legalName,
    branches: {
      hq: { id: hqBranch.id, code: hqBranch.code, isPrincipal: hqBranch.isPrincipal },
      ctg: { id: ctgBranch.id, code: ctgBranch.code, isPrincipal: ctgBranch.isPrincipal },
    },
    fiscalYearId: fy.id,
    periods: {
      jan,
      feb,
      all: fy.periods.map((period) => ({ id: period.id, code: period.code, status: period.status })),
    },
    accounts: {
      cash: accounts.cash!,
      capital: accounts.capital!,
      revenue: accounts.revenue!,
      expense: accounts.expense!,
    },
  };
}

async function postBalancedJournal(
  app: AppInstance,
  cookies: AuthCookies,
  companyId: string,
  input: {
    branchId: string;
    date: string;
    debitAccountId: string;
    creditAccountId: string;
    amountBdt: string;
    narration: string;
  },
): Promise<{ id: string; journalNumber: string; branchId: string; periodId: string }> {
  const draft = expectStatus(
    await authed(app, cookies, 'POST', `/api/v1/companies/${companyId}/journals`, {
      date: input.date,
      branchId: input.branchId,
      narration: input.narration,
      attachmentReference: 'BASELINE-FIXTURE-EVIDENCE',
      lines: [
        { accountId: input.debitAccountId, debit: input.amountBdt, credit: '0', memo: input.narration },
        { accountId: input.creditAccountId, debit: '0', credit: input.amountBdt, memo: input.narration },
      ],
    }),
    201,
    `create draft journal (${input.narration})`,
  ).journal as { id: string; periodId: string };

  expectStatus(
    await authed(app, cookies, 'POST', `/api/v1/companies/${companyId}/journals/${draft.id}/submit`),
    200,
    `submit journal (${input.narration})`,
  );

  const posted = expectStatus(
    await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${companyId}/journals/${draft.id}/post`,
      headers: {
        ...authHeaders(cookies),
        'idempotency-key': `baseline-post-${randomUUID()}`,
      },
    }),
    200,
    `post journal (${input.narration})`,
  ).journal as { id: string; journalNumber: string; periodId: string };

  return {
    id: posted.id,
    journalNumber: posted.journalNumber,
    branchId: input.branchId,
    periodId: posted.periodId,
  };
}

/**
 * Seed a reusable synthetic two-company, two-branch, two-period baseline through real Fastify
 * routes (`app.inject`) and verified identity helpers.
 */
export async function seedBaselineFixture(
  pool: Pool,
  app: AppInstance,
  options?: BaselineFixtureOptions,
): Promise<BaselineFixture> {
  const suffix = (options?.suffix ?? randomUUID().slice(0, 8))
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const password = options?.password ?? TEST_PASSWORD;

  const organisationId = await seedOrganisation(pool, `Baseline Organisation ${suffix}`);

  const createIdentity = async (slug: string, name: string, role: Role, remoteAddress: string) => {
    const email = `${slug}-${suffix}@example.test`;
    const id = await seedUser(pool, { email, name, password, verified: true });
    const membershipId = await seedMembership(pool, organisationId, id, role);
    return { id, email, membershipId, role, remoteAddress };
  };

  const ownerSeed = await createIdentity('owner', 'Baseline Owner', 'OWNER', '127.0.1.1');
  const controllerSeed = await createIdentity('controller', 'Baseline Controller', 'CONTROLLER', '127.0.1.2');
  const alphaAccountantSeed = await createIdentity('alpha-accountant', 'Alpha Accountant', 'ACCOUNTANT', '127.0.1.3');
  const alphaOperatorSeed = await createIdentity('alpha-operator', 'Alpha Operator', 'OPERATOR', '127.0.1.4');
  const alphaAuditorSeed = await createIdentity('alpha-auditor', 'Alpha Auditor', 'AUDITOR', '127.0.1.5');
  const betaAccountantSeed = await createIdentity('beta-accountant', 'Beta Accountant', 'ACCOUNTANT', '127.0.1.6');

  const ownerCookies = (await login(app, ownerSeed.email, password, ownerSeed.remoteAddress)).cookies;

  const alphaSetup = await createCompanySetup(app, organisationId, ownerCookies, {
    legalName: 'Company Alpha Ltd',
    tradeName: 'Alpha Trading',
    industry: 'TRADING_DISTRIBUTION',
    tin: '123456789',
    bin: '123456789-0101',
    rjscNo: 'C-10001/2026',
    address: 'Plot 12, Road 4, Banani, Dhaka 1213',
    phone: '+8801700000101',
    email: `alpha-finance-${suffix}@example.test`,
  });

  const betaSetup = await createCompanySetup(app, organisationId, ownerCookies, {
    legalName: 'Company Beta Ltd',
    tradeName: 'Beta Services',
    industry: 'SERVICES_IT',
    tin: '987654321',
    bin: '987654321-0101',
    rjscNo: 'C-10002/2026',
    address: 'Plot 22, Agrabad C/A, Chattogram 4100',
    phone: '+8801700000202',
    email: `beta-finance-${suffix}@example.test`,
  });

  await seedCompanyMembership(pool, organisationId, alphaSetup.id, controllerSeed.membershipId);
  await seedCompanyMembership(pool, organisationId, betaSetup.id, controllerSeed.membershipId);
  await seedCompanyMembership(pool, organisationId, alphaSetup.id, alphaAccountantSeed.membershipId);
  await seedCompanyMembership(pool, organisationId, alphaSetup.id, alphaOperatorSeed.membershipId);
  await seedCompanyMembership(pool, organisationId, alphaSetup.id, alphaAuditorSeed.membershipId);
  await seedCompanyMembership(pool, organisationId, betaSetup.id, betaAccountantSeed.membershipId);

  const controllerCookies = (await login(app, controllerSeed.email, password, controllerSeed.remoteAddress)).cookies;
  const alphaAccountantCookies = (
    await login(app, alphaAccountantSeed.email, password, alphaAccountantSeed.remoteAddress)
  ).cookies;
  const alphaOperatorCookies = (await login(app, alphaOperatorSeed.email, password, alphaOperatorSeed.remoteAddress))
    .cookies;
  const alphaAuditorCookies = (await login(app, alphaAuditorSeed.email, password, alphaAuditorSeed.remoteAddress))
    .cookies;
  const betaAccountantCookies = (await login(app, betaAccountantSeed.email, password, betaAccountantSeed.remoteAddress))
    .cookies;

  const alphaJournals = [
    await postBalancedJournal(app, alphaAccountantCookies, alphaSetup.id, {
      branchId: alphaSetup.branches.hq.id,
      date: '2026-01-10',
      debitAccountId: alphaSetup.accounts.cash.id,
      creditAccountId: alphaSetup.accounts.capital.id,
      amountBdt: '50000.00',
      narration: 'Alpha opening capital HQ',
    }),
    await postBalancedJournal(app, alphaAccountantCookies, alphaSetup.id, {
      branchId: alphaSetup.branches.ctg.id,
      date: '2026-01-15',
      debitAccountId: alphaSetup.accounts.cash.id,
      creditAccountId: alphaSetup.accounts.revenue.id,
      amountBdt: '12500.50',
      narration: 'Alpha Jan service revenue CTG',
    }),
    await postBalancedJournal(app, alphaAccountantCookies, alphaSetup.id, {
      branchId: alphaSetup.branches.hq.id,
      date: '2026-02-05',
      debitAccountId: alphaSetup.accounts.expense.id,
      creditAccountId: alphaSetup.accounts.cash.id,
      amountBdt: '3200.25',
      narration: 'Alpha Feb office expense HQ',
    }),
  ];

  const betaJournals = [
    await postBalancedJournal(app, betaAccountantCookies, betaSetup.id, {
      branchId: betaSetup.branches.hq.id,
      date: '2026-01-12',
      debitAccountId: betaSetup.accounts.cash.id,
      creditAccountId: betaSetup.accounts.capital.id,
      amountBdt: '25000.00',
      narration: 'Beta capital injection HQ',
    }),
    await postBalancedJournal(app, betaAccountantCookies, betaSetup.id, {
      branchId: betaSetup.branches.ctg.id,
      date: '2026-02-14',
      debitAccountId: betaSetup.accounts.cash.id,
      creditAccountId: betaSetup.accounts.revenue.id,
      amountBdt: '8000.75',
      narration: 'Beta Feb revenue CTG',
    }),
  ];

  const createdClose = expectStatus(
    await authed(app, alphaAccountantCookies, 'POST', `/api/v1/companies/${alphaSetup.id}/close-runs`, {
      periodId: alphaSetup.periods.jan.id,
    }),
    201,
    'create Alpha 2026-01 close run',
  ).closeRun as { id: string };

  expectStatus(
    await authed(
      app,
      alphaAccountantCookies,
      'POST',
      `/api/v1/companies/${alphaSetup.id}/close-runs/${createdClose.id}/submit`,
      {
        evidenceReference: 'CLOSE-ALPHA-2026-01',
        evidenceNote: 'Baseline fixture close evidence.',
      },
    ),
    200,
    'submit Alpha 2026-01 close run',
  );

  const approvedClose = expectStatus(
    await authed(
      app,
      controllerCookies,
      'POST',
      `/api/v1/companies/${alphaSetup.id}/close-runs/${createdClose.id}/decide`,
      {
        decision: 'APPROVE',
        reason: 'Baseline fixture controls verified by controller.',
      },
    ),
    200,
    'approve Alpha 2026-01 close run',
  ).closeRun as {
    id: string;
    companyId: string;
    periodId: string;
    status: string;
    periodStatus: string;
    preparedBy: string;
    submittedBy: string | null;
    decidedBy: string | null;
  };

  return {
    organisationId,
    companies: {
      alpha: {
        ...alphaSetup,
        periods: {
          ...alphaSetup.periods,
          jan: { ...alphaSetup.periods.jan, status: approvedClose.periodStatus },
          all: alphaSetup.periods.all.map((period) =>
            period.id === alphaSetup.periods.jan.id ? { ...period, status: approvedClose.periodStatus } : period,
          ),
        },
        journals: alphaJournals,
      },
      beta: {
        ...betaSetup,
        journals: betaJournals,
      },
    },
    users: {
      owner: { ...ownerSeed, cookies: ownerCookies },
      controller: { ...controllerSeed, cookies: controllerCookies },
      alphaAccountant: { ...alphaAccountantSeed, cookies: alphaAccountantCookies },
      alphaOperator: { ...alphaOperatorSeed, cookies: alphaOperatorCookies },
      alphaAuditor: { ...alphaAuditorSeed, cookies: alphaAuditorCookies },
      betaAccountant: { ...betaAccountantSeed, cookies: betaAccountantCookies },
    },
    closeRun: approvedClose,
  };
}

/**
 * Capture a deterministic snapshot of migrations, schema tables, companies, branches, periods,
 * close runs, signed integer-poisha balances, and tenant grants for upgrade/restore parity checks.
 */
export async function captureControlSnapshot(pool: Pool): Promise<ControlSnapshot> {
  const migrations = await pool.query<{ id: string; checksum: string }>(
    `SELECT id, checksum FROM schema_migrations ORDER BY id ASC`,
  );

  const tables = await pool.query<{ table_name: string; table_type: string }>(
    `SELECT table_name, table_type
       FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name ASC`,
  );

  const companies = await pool.query<{ id: string; legal_name: string; status: string }>(
    `SELECT id, legal_name, status FROM companies ORDER BY legal_name ASC, id ASC`,
  );

  const branches = await pool.query<{
    company_id: string;
    legal_name: string;
    code: string;
    name_en: string;
    is_principal: boolean;
    status: string;
  }>(
    `SELECT b.company_id, c.legal_name, b.code, b.name_en, b.is_principal, b.status
       FROM branches b
       JOIN companies c ON c.id = b.company_id
      ORDER BY c.legal_name ASC, b.code ASC`,
  );

  const periods = await pool.query<{ company_id: string; legal_name: string; code: string; status: string }>(
    `SELECT p.company_id, c.legal_name, p.code, p.status
       FROM periods p
       JOIN companies c ON c.id = p.company_id
      ORDER BY c.legal_name ASC, p.code ASC`,
  );

  const closeRuns = await pool.query<{
    company_id: string;
    legal_name: string;
    period_code: string;
    status: string;
    prepared_by: string;
    submitted_by: string | null;
    decided_by: string | null;
  }>(
    `SELECT cr.company_id, c.legal_name, p.code AS period_code, cr.status,
            cr.prepared_by, cr.submitted_by, cr.decided_by
       FROM close_runs cr
       JOIN companies c ON c.id = cr.company_id
       JOIN periods p ON p.company_id = cr.company_id AND p.id = cr.period_id
      ORDER BY c.legal_name ASC, p.code ASC`,
  );

  const signedBalances = await pool.query<{
    company_id: string;
    legal_name: string;
    account_code: string;
    account_type: string;
    debit_poisha: string;
    credit_poisha: string;
    signed_net_poisha: string;
  }>(
    `SELECT jl.company_id, c.legal_name, a.code AS account_code, a.account_type,
            COALESCE(SUM(jl.debit_poisha), 0)::text AS debit_poisha,
            COALESCE(SUM(jl.credit_poisha), 0)::text AS credit_poisha,
            COALESCE(SUM(jl.debit_poisha - jl.credit_poisha), 0)::text AS signed_net_poisha
       FROM journal_lines jl
       JOIN journals j ON j.company_id = jl.company_id AND j.id = jl.journal_id
       JOIN accounts a ON a.company_id = jl.company_id AND a.id = jl.account_id
       JOIN companies c ON c.id = jl.company_id
      WHERE j.status IN ('POSTED', 'REVERSED')
      GROUP BY jl.company_id, c.legal_name, a.code, a.account_type
      ORDER BY c.legal_name ASC, a.code ASC`,
  );

  const companyTotals = await pool.query<{
    company_id: string;
    legal_name: string;
    debit_poisha: string;
    credit_poisha: string;
    signed_net_poisha: string;
  }>(
    `SELECT jl.company_id, c.legal_name,
            COALESCE(SUM(jl.debit_poisha), 0)::text AS debit_poisha,
            COALESCE(SUM(jl.credit_poisha), 0)::text AS credit_poisha,
            COALESCE(SUM(jl.debit_poisha - jl.credit_poisha), 0)::text AS signed_net_poisha
       FROM journal_lines jl
       JOIN journals j ON j.company_id = jl.company_id AND j.id = jl.journal_id
       JOIN companies c ON c.id = jl.company_id
      WHERE j.status IN ('POSTED', 'REVERSED')
      GROUP BY jl.company_id, c.legal_name
      ORDER BY c.legal_name ASC`,
  );

  const grants = await pool.query<{
    organisation_id: string;
    user_id: string;
    email: string;
    org_role: string;
    org_status: string;
    company_id: string | null;
    legal_name: string | null;
    role_override: string | null;
    effective_role: string | null;
    company_status: string | null;
  }>(
    `SELECT m.organisation_id, m.user_id, u.email, m.role AS org_role, m.status AS org_status,
            cm.company_id, c.legal_name, cm.role_override,
            COALESCE(cm.role_override, m.role) AS effective_role,
            cm.status AS company_status
       FROM memberships m
       JOIN users u ON u.id = m.user_id
       LEFT JOIN company_memberships cm ON cm.membership_id = m.id
       LEFT JOIN companies c ON c.id = cm.company_id
      ORDER BY u.email ASC, c.legal_name ASC NULLS LAST`,
  );

  return {
    migrations: migrations.rows,
    tables: tables.rows.map((row) => ({ tableName: row.table_name, tableType: row.table_type })),
    companies: companies.rows.map((row) => ({
      id: row.id,
      legalName: row.legal_name,
      status: row.status,
    })),
    branches: branches.rows.map((row) => ({
      companyId: row.company_id,
      legalName: row.legal_name,
      code: row.code,
      nameEn: row.name_en,
      isPrincipal: row.is_principal,
      status: row.status,
    })),
    periods: periods.rows.map((row) => ({
      companyId: row.company_id,
      legalName: row.legal_name,
      code: row.code,
      status: row.status,
    })),
    closeRuns: closeRuns.rows.map((row) => ({
      companyId: row.company_id,
      legalName: row.legal_name,
      periodCode: row.period_code,
      status: row.status,
      preparedBy: row.prepared_by,
      submittedBy: row.submitted_by,
      decidedBy: row.decided_by,
    })),
    signedBalances: signedBalances.rows.map((row) => ({
      companyId: row.company_id,
      legalName: row.legal_name,
      accountCode: row.account_code,
      accountType: row.account_type,
      debitPoisha: row.debit_poisha,
      creditPoisha: row.credit_poisha,
      signedNetPoisha: row.signed_net_poisha,
    })),
    companyTotals: companyTotals.rows.map((row) => ({
      companyId: row.company_id,
      legalName: row.legal_name,
      debitPoisha: row.debit_poisha,
      creditPoisha: row.credit_poisha,
      signedNetPoisha: row.signed_net_poisha,
    })),
    grants: grants.rows.map((row) => ({
      organisationId: row.organisation_id,
      userId: row.user_id,
      email: row.email,
      orgRole: row.org_role,
      orgStatus: row.org_status,
      companyId: row.company_id,
      legalName: row.legal_name,
      roleOverride: row.role_override,
      effectiveRole: row.effective_role,
      companyStatus: row.company_status,
    })),
  };
}
