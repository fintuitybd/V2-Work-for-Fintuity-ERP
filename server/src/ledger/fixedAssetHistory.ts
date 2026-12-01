import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { isValidIsoDate } from '../company/dates.ts';
import { escapeCsvCell } from '../company/csv.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;
interface AssetBalance {
  grossPoisha: string;
  accumulatedPoisha: string;
  taxWdvPoisha: string;
}
interface AssetMovement extends AssetBalance {
  id: string;
  type: string;
  effectiveDate: string;
  journalId: string | null;
  runId: string | null;
  actorUserId: string;
  policy: Record<string, unknown>;
  monthsDepreciated: number;
  bookDepreciationPoisha: string;
  taxDepreciationPoisha: string;
}
interface AssetRollforwardRow {
  assetId: string;
  assetCode: string;
  category: string;
  branchId: string | null;
  opening: AssetBalance | null;
  closing: AssetBalance | null;
  movements: AssetMovement[];
  hasVoucher: boolean;
}

export async function getFixedAssetRollforward(database: Queryable, companyId: string, from: string, to: string) {
  if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to) {
    throw new AppError(400, 'INVALID_FIXED_ASSET_RANGE', 'Provide a valid fixed asset reporting date range.');
  }
  const {
    rows: [proof],
  } = await database.query<{
    assets: AssetRollforwardRow[];
    accounts: { accountId: string; branchId: string | null; registerPoisha: string; glPoisha: string }[];
    missingVouchers: number;
    missingHistory: number;
    reviewedRunId: string | null;
  }>(
    `WITH opening AS (SELECT * FROM fixed_asset_balance_at($1, $2::date - 1)),
          closing AS (SELECT * FROM fixed_asset_balance_at($1, $3::date)),
          period_movements AS (
            SELECT asset_id, jsonb_agg(jsonb_build_object(
                     'id', id::text, 'type', movement_type, 'effectiveDate', effective_date, 'journalId', journal_id,
                     'runId', run_id, 'actorUserId', actor_user_id, 'policy', policy,
                     'grossPoisha', gross_poisha::text, 'accumulatedPoisha', accumulated_poisha::text,
                     'taxWdvPoisha', tax_wdv_poisha::text, 'monthsDepreciated', months_depreciated,
                     'bookDepreciationPoisha', book_depreciation_poisha::text,
                     'taxDepreciationPoisha', tax_depreciation_poisha::text
                   ) ORDER BY effective_date, id) AS events
              FROM fixed_asset_movements WHERE company_id = $1 AND effective_date BETWEEN $2::date AND $3::date
             GROUP BY asset_id
          ),
          asset_rows AS (
            SELECT a.id, a.asset_code, a.category, a.branch_id, a.acquisition_date, o.id AS opening_id, c.id AS closing_id,
                   coalesce(o.gross_poisha, 0) AS opening_gross, coalesce(o.accumulated_poisha, 0) AS opening_accum,
                   coalesce(o.tax_wdv_poisha, 0) AS opening_tax, coalesce(c.gross_poisha, 0) AS closing_gross,
                   coalesce(c.accumulated_poisha, 0) AS closing_accum, coalesce(c.tax_wdv_poisha, 0) AS closing_tax,
                   coalesce(m.events, '[]'::jsonb) AS events,
                   EXISTS (
                     SELECT 1 FROM fixed_asset_movements s JOIN journals j
                       ON j.company_id = s.company_id AND j.id = s.journal_id
                      WHERE s.company_id = a.company_id AND s.asset_id = a.id
                        AND s.movement_type IN ('ACQUISITION','OPENING') AND s.effective_date <= $3::date
                        AND j.status IN ('POSTED','REVERSED') AND NOT EXISTS (
                          SELECT 1 FROM journals rr WHERE rr.company_id = j.company_id
                            AND rr.reversal_of_journal_id = j.id AND rr.posting_date <= $3::date
                            AND rr.status IN ('POSTED','REVERSED')
                        )
                   ) AS has_voucher
              FROM fixed_assets a LEFT JOIN opening o ON o.asset_id = a.id
              LEFT JOIN closing c ON c.asset_id = a.id LEFT JOIN period_movements m ON m.asset_id = a.id
             WHERE a.company_id = $1 AND a.acquisition_date <= $3::date
               AND (o.gross_poisha > 0 OR c.gross_poisha > 0 OR m.events IS NOT NULL
                    OR (c.id IS NULL AND (a.disposed_at IS NULL OR a.disposed_at > $3::date)))
          ),
          register AS (
            SELECT a.branch_id, x.account_id, sum(x.amount) AS amount
              FROM closing c JOIN fixed_assets a ON a.company_id = c.company_id AND a.id = c.asset_id
              CROSS JOIN LATERAL (VALUES (a.asset_account_id, c.gross_poisha),
                (a.accumulated_depr_account_id, -c.accumulated_poisha)) x(account_id, amount)
             GROUP BY a.branch_id, x.account_id
          ),
          gl AS (
            SELECT j.branch_id, l.account_id, sum(l.debit_poisha - l.credit_poisha) AS amount
              FROM journals j JOIN journal_lines l ON l.company_id = j.company_id AND l.journal_id = j.id
              JOIN accounts a ON a.company_id = l.company_id AND a.id = l.account_id
             WHERE j.company_id = $1 AND j.status IN ('POSTED','REVERSED') AND j.posting_date <= $3::date
               AND (a.control_subledger = 'FIXED_ASSETS' AND a.account_type = 'ASSET'
                 OR EXISTS (SELECT 1 FROM fixed_assets f WHERE f.company_id = j.company_id
                      AND l.account_id IN (f.asset_account_id, f.accumulated_depr_account_id)))
             GROUP BY j.branch_id, l.account_id
          ),
          account_keys AS (SELECT branch_id, account_id FROM register UNION SELECT branch_id, account_id FROM gl)
     SELECT coalesce((SELECT jsonb_agg(jsonb_build_object(
                   'assetId', id, 'assetCode', asset_code, 'category', category, 'branchId', branch_id,
                   'opening', CASE WHEN opening_id IS NULL AND acquisition_date < $2::date THEN NULL
                     ELSE jsonb_build_object('grossPoisha', opening_gross::text,
                       'accumulatedPoisha', opening_accum::text, 'taxWdvPoisha', opening_tax::text) END,
                   'closing', CASE WHEN closing_id IS NULL THEN NULL ELSE jsonb_build_object(
                     'grossPoisha', closing_gross::text, 'accumulatedPoisha', closing_accum::text, 'taxWdvPoisha', closing_tax::text) END,
                   'movements', events, 'hasVoucher', has_voucher
                 ) ORDER BY asset_code) FROM asset_rows), '[]'::jsonb) AS assets,
            coalesce((SELECT jsonb_agg(jsonb_build_object(
                    'accountId', k.account_id, 'branchId', k.branch_id, 'registerPoisha', coalesce(r.amount,0)::text,
                    'glPoisha', coalesce(g.amount,0)::text) ORDER BY k.account_id, k.branch_id)
                 FROM account_keys k LEFT JOIN register r ON r.account_id = k.account_id AND r.branch_id IS NOT DISTINCT FROM k.branch_id
                 LEFT JOIN gl g ON g.account_id = k.account_id AND g.branch_id IS NOT DISTINCT FROM k.branch_id), '[]'::jsonb) AS accounts,
            (SELECT count(*)::int FROM asset_rows WHERE NOT has_voucher) AS "missingVouchers",
            (SELECT count(*)::int FROM asset_rows WHERE closing_id IS NULL) AS "missingHistory",
            (SELECT id FROM fixed_asset_depreciation_runs WHERE company_id = $1 AND posting_date = $3::date AND reversed_at IS NULL
             ORDER BY created_at DESC LIMIT 1) AS "reviewedRunId"`,
    [companyId, from, to],
  );
  return { from, to, ...proof! };
}

export function fixedAssetRollforwardCsv(report: Awaited<ReturnType<typeof getFixedAssetRollforward>>) {
  const rows = [
    [
      'From',
      'To',
      'Scope',
      'Class',
      'Asset',
      'Branch ID',
      'Event',
      'Effective date',
      'Gross poisha',
      'Accumulated depreciation poisha',
      'Tax WDV poisha',
      'Book charge poisha',
      'Tax charge poisha',
      'Voucher or journal ID',
      'Run ID',
      'Actor ID',
      'Policy',
    ],
  ];
  const balances = (balance: AssetBalance | null) =>
    balance ? [balance.grossPoisha, balance.accumulatedPoisha, balance.taxWdvPoisha] : ['', '', ''];
  const classes = new Map<string, AssetRollforwardRow[]>();
  for (const asset of report.assets) {
    const members = classes.get(asset.category) ?? [];
    members.push(asset);
    classes.set(asset.category, members);
  }
  const total = (assets: AssetRollforwardRow[], side: 'opening' | 'closing') => {
    const snapshots = assets.map((asset) => asset[side]);
    if (snapshots.some((snapshot) => snapshot === null)) return null;
    return {
      grossPoisha: snapshots.reduce((sum, snapshot) => sum + BigInt(snapshot!.grossPoisha), 0n).toString(),
      accumulatedPoisha: snapshots.reduce((sum, snapshot) => sum + BigInt(snapshot!.accumulatedPoisha), 0n).toString(),
      taxWdvPoisha: snapshots.reduce((sum, snapshot) => sum + BigInt(snapshot!.taxWdvPoisha), 0n).toString(),
    };
  };
  const charges = (movements: AssetMovement[], field: 'bookDepreciationPoisha' | 'taxDepreciationPoisha') =>
    movements.reduce((sum, movement) => sum + BigInt(movement[field]), 0n).toString();
  for (const [scope, category, assets] of [
    ['Company', '', report.assets] as const,
    ...Array.from(classes, ([category, assets]) => ['Class', category, assets] as const),
  ]) {
    const movements = assets.flatMap((asset) => asset.movements);
    rows.push([
      report.from,
      report.to,
      scope,
      category,
      '',
      '',
      'OPENING',
      report.from,
      ...balances(total(assets, 'opening')),
    ]);
    rows.push([
      report.from,
      report.to,
      scope,
      category,
      '',
      '',
      'CLOSING',
      report.to,
      ...balances(total(assets, 'closing')),
      charges(movements, 'bookDepreciationPoisha'),
      charges(movements, 'taxDepreciationPoisha'),
    ]);
  }
  for (const asset of report.assets) {
    const base = [report.from, report.to, 'Asset', asset.category, asset.assetCode, asset.branchId ?? ''];
    rows.push([...base, 'OPENING', report.from, ...balances(asset.opening)]);
    for (const movement of asset.movements) {
      rows.push([
        ...base,
        movement.type,
        movement.effectiveDate,
        ...balances(movement),
        movement.bookDepreciationPoisha,
        movement.taxDepreciationPoisha,
        movement.journalId ?? '',
        movement.runId ?? '',
        movement.actorUserId,
        JSON.stringify(movement.policy),
      ]);
    }
    rows.push([...base, 'CLOSING', report.to, ...balances(asset.closing)]);
  }
  return rows
    .map((row) => Array.from({ length: rows[0]!.length }, (_, index) => escapeCsvCell(row[index] ?? '')).join(','))
    .join('\r\n');
}
