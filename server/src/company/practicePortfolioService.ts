import type { Pool } from 'pg';
import { listAccessibleCompanies, resolveCompanyAccess } from '../auth/access.ts';
import { hasDimensions } from '../auth/permissions.ts';
import type { CompanyAccess } from '../auth/types.ts';
import { runWithTenantAsyncContext, withReadOnlySnapshot } from '../db/transaction.ts';

interface CloseStatus {
  periodId: string;
  periodCode: string;
  periodEnd: string;
  periodStatus: 'OPEN' | 'CLOSED' | 'LOCKED';
  runId: string | null;
  runStatus: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'REOPENED' | null;
}

interface FilingStatus {
  configured: boolean;
  overdue: number;
  oldestOverdue: string | null;
}

interface PracticeClient {
  companyId: string;
  companyName: string;
  organisationName: string;
  role: CompanyAccess['role'];
  reporting: { close: CloseStatus | null; filings: FilingStatus | null } | null;
}

async function loadClient(
  pool: Pool,
  userId: string,
  candidate: CompanyAccess,
  asOf: string,
  includeFilings: boolean,
): Promise<PracticeClient | null> {
  return runWithTenantAsyncContext({ companyId: candidate.id, organisationId: candidate.organisationId }, () =>
    withReadOnlySnapshot(pool, async (client) => {
      // Recheck each grant within the same snapshot used for the financial reads.
      const company = await resolveCompanyAccess(client, userId, candidate.id);
      if (!company?.explicitScope || company.organisationId !== candidate.organisationId) return null;

      const base = {
        companyId: company.id,
        companyName: company.legalName,
        organisationName: company.organisationName,
        role: company.role,
      };
      if (hasDimensions(company.customRole) || !company.permissions.includes('VIEW_REPORTS'))
        return { ...base, reporting: null };

      const { rows: periods } = await client.query<CloseStatus>(
        `SELECT p.id AS "periodId", p.code AS "periodCode", p.end_date::text AS "periodEnd",
                p.status AS "periodStatus", r.id AS "runId", r.status AS "runStatus"
           FROM periods p
           LEFT JOIN LATERAL (
             SELECT id, status FROM close_runs
              WHERE company_id = p.company_id AND period_id = p.id
              ORDER BY created_at DESC, id DESC LIMIT 1
           ) r ON true
          WHERE p.company_id = $1 AND p.start_date <= $2::date
          ORDER BY (p.end_date <= $2::date) DESC, p.end_date DESC, p.id DESC
          LIMIT 1`,
        [company.id, asOf],
      );

      if (!includeFilings) return { ...base, reporting: { close: periods[0] ?? null, filings: null } };

      const { rows: filings } = await client.query<FilingStatus>(
        `WITH calendar AS (
           SELECT adjusted_deadline,
                  (status = 'OVERDUE' OR (status = 'PENDING' AND adjusted_deadline < $2::date)) AS overdue
             FROM compliance_calendar_events
            WHERE company_id = $1
         )
         SELECT COUNT(*) > 0 AS configured,
                COUNT(*) FILTER (WHERE overdue)::int AS overdue,
                MIN(adjusted_deadline) FILTER (WHERE overdue)::text AS "oldestOverdue"
           FROM calendar`,
        [company.id, asOf],
      );

      return { ...base, reporting: { close: periods[0] ?? null, filings: filings[0]! } };
    }),
  );
}

export async function getPracticePortfolio(pool: Pool, userId: string, includeFilings: boolean) {
  const asOf = new Date().toISOString().slice(0, 10);
  const companies = await listAccessibleCompanies(pool, userId);
  const clients: PracticeClient[] = [];
  for (const company of companies) {
    if (!company.explicitScope) continue;
    const client = await loadClient(pool, userId, company, asOf, includeFilings);
    if (client) clients.push(client);
  }
  return { clients, asOf };
}
