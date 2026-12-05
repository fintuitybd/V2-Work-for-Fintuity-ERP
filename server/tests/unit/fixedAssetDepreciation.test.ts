import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import {
  disposeFixedAsset,
  listFixedAssets,
  previewFixedAssetDepreciation,
  runFixedAssetDepreciation,
} from '../../src/ledger/fixedAssetService.ts';
import { postSystemJournalWithinTransaction } from '../../src/ledger/ledgerService.ts';

vi.mock('../../src/ledger/ledgerService.ts', () => ({
  MAX_JOURNAL_LINES: 2_000,
  postSystemJournalWithinTransaction: vi.fn(async () => ({ id: 'posted', journalNumber: 'J-1' })),
  reverseJournalWithinTransaction: vi.fn(),
}));

const input = {
  organisationId: 'org',
  companyId: 'company',
  periodId: 'january',
  runDate: '2025-01-31',
  actorUserId: 'operator',
  sessionId: 'session',
  ip: '127.0.0.1',
  userAgent: null,
  requestId: 'request',
};
const january1 = new Date(2025, 0, 1);

function fixture(assetCount?: number) {
  const straightLine = {
    id: 'sl',
    asset_code: 'SL',
    name_en: 'Straight line',
    acquisition_date: january1,
    cost_poisha: '100000',
    salvage_value_poisha: '10000',
    accumulated_depreciation_poisha: '77142',
    tax_wdv_poisha: '100000',
    tax_third_schedule_rate_bps: 500,
    useful_life_months: 7,
    months_depreciated: 6,
    depreciation_method: 'STRAIGHT_LINE',
    depreciation_rate_bps: 1000,
    status: 'ACTIVE',
    created_at: january1,
    updated_at: january1,
    disposal_proceeds_poisha: null,
    asset_account_id: 'cost',
    accumulated_depr_account_id: 'contra',
    depr_expense_account_id: 'expense',
  };
  const assetRows = [
    straightLine,
    {
      ...straightLine,
      id: 'wdv',
      asset_code: 'WDV',
      cost_poisha: '1000000',
      salvage_value_poisha: '0',
      accumulated_depreciation_poisha: '0',
      months_depreciated: 0,
      useful_life_months: 1,
      depreciation_rate_bps: 1200,
      tax_third_schedule_rate_bps: 0,
      tax_wdv_poisha: '1000000',
      depreciation_method: 'WRITTEN_DOWN_VALUE',
    },
    {
      ...straightLine,
      id: 'future',
      acquisition_date: new Date(2025, 1, 1),
      accumulated_depreciation_poisha: '0',
      months_depreciated: 0,
    },
    {
      ...straightLine,
      id: 'zero',
      asset_code: 'ZERO',
      depreciation_method: 'REDUCING_BALANCE',
      depreciation_rate_bps: 0,
      tax_third_schedule_rate_bps: 0,
      accumulated_depreciation_poisha: '0',
    },
    {
      ...straightLine,
      id: 'tiny',
      asset_code: 'TINY',
      cost_poisha: '2',
      salvage_value_poisha: '0',
      accumulated_depreciation_poisha: '0',
      tax_wdv_poisha: '2',
      tax_third_schedule_rate_bps: 0,
      months_depreciated: 0,
      useful_life_months: 12,
    },
  ];
  if (assetCount !== undefined) {
    assetRows.splice(
      0,
      assetRows.length,
      ...Array.from({ length: assetCount }, (_, index) => ({
        ...straightLine,
        id: 'asset-' + index,
        asset_code: 'ASSET-' + index,
        accumulated_depreciation_poisha: '0',
        months_depreciated: 0,
      })),
    );
  }
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('SELECT p.code FROM periods')) return { rows: [] };
    if (sql.includes('FROM periods'))
      return {
        rows: [
          {
            id: 'january',
            code: 'JAN',
            start_date: january1,
            end_date: new Date(2025, 0, 31),
            status: 'OPEN',
          },
        ],
      };
    if (sql.includes('FROM fixed_asset_depreciation_runs')) return { rows: [] };
    if (sql.includes('FROM fixed_assets')) {
      if (sql.includes('AND id = $2')) return { rows: assetRows.filter((asset) => asset.id === params[1]) };
      if (!sql.includes('acquisition_date <=')) return { rows: assetRows };
      expect(params).toEqual(['company', '2025-01-31']);
      return { rows: assetRows.filter((asset) => asset.acquisition_date <= new Date(2025, 0, 31)) };
    }
    if (sql.includes('FROM bank_accounts')) {
      return { rows: params[1] === 'bank-master' ? [{ gl_account_id: 'settlement-gl' }] : [] };
    }
    if (sql.includes('account_type = $3')) {
      const [id, type] = params.slice(1);
      const valid = (id === 'gain' && type === 'REVENUE') || (id === 'loss' && type === 'EXPENSE');
      return { rows: valid ? [{ id }] : [] };
    }
    if (sql.includes('FROM accounts'))
      return {
        rows: [
          {
            id: 'cost',
            code: '1571',
            account_type: 'ASSET',
            sub_category: 'NON_CURRENT_ASSET',
            control_subledger: 'FIXED_ASSETS',
          },
          {
            id: 'contra',
            code: '1572',
            account_type: 'ASSET',
            sub_category: 'NON_CURRENT_ASSET',
            control_subledger: 'FIXED_ASSETS',
          },
          {
            id: 'expense',
            code: '5377',
            account_type: 'EXPENSE',
            sub_category: 'OPERATING_EXPENSE',
            control_subledger: 'NONE',
          },
        ],
      };
    if (sql.includes('UPDATE fixed_assets')) {
      if (sql.includes("status = 'DISPOSED'")) {
        const asset = assetRows.find((row) => row.id === params[1])!;
        return {
          rows: [{ ...asset, status: 'DISPOSED', disposal_proceeds_poisha: params[3], disposal_journal_id: params[5] }],
        };
      }
      const assetIds = params[1] as string[];
      const bookDeprs = params[2] as string[];
      const taxDeprs = params[3] as string[];
      const nextStatuses = params[4] as string[];
      for (let index = 0; index < assetIds.length; index += 1) {
        const asset = assetRows.find((row) => row.id === assetIds[index])!;
        asset.accumulated_depreciation_poisha = (
          BigInt(asset.accumulated_depreciation_poisha) + BigInt(bookDeprs[index]!)
        ).toString();
        asset.tax_wdv_poisha = (BigInt(asset.tax_wdv_poisha) - BigInt(taxDeprs[index]!)).toString();
        asset.status = nextStatuses[index]!;
      }
    }
    if (sql.includes('INSERT INTO fixed_asset_depreciation_runs')) return { rows: [{ id: 'run' }] };
    return { rows: [] };
  });
  const client = { query, release: vi.fn() };
  const pool = { query, connect: async () => client } as unknown as Pool;
  return { pool, query, straightLine, assetRows };
}

describe('fixed asset depreciation', () => {
  it('posts 1,001 assets in one summarized journal and records chunked bulk movements', async () => {
    const { pool, query } = fixture(1001);
    const preview = await previewFixedAssetDepreciation(pool, input);
    expect(preview).toMatchObject({ journalBatchCount: 1, totalDeprPoisha: '12869857' });
    expect(preview.journalLines).toHaveLength(2);
    const posting = vi.mocked(postSystemJournalWithinTransaction);
    posting.mockResolvedValueOnce({ id: 'first', journalNumber: 'J-1' } as Awaited<
      ReturnType<typeof postSystemJournalWithinTransaction>
    >);
    const result = await runFixedAssetDepreciation(pool, { ...input, previewToken: preview.previewToken });
    expect(result).toMatchObject({ journalIds: ['first'], assetsProcessed: 1001 });
    expect(posting.mock.lastCall?.[1].lines).toHaveLength(2);
    expect(query.mock.calls.filter(([sql]) => sql.includes('INSERT INTO fixed_asset_movements'))).toHaveLength(3);
  });

  it('rolls back the run when a later journal fails', async () => {
    const { pool, query, assetRows } = fixture(1001);
    (assetRows[1000] as { branch_id?: string | null }).branch_id = 'branch-2';
    vi.mocked(postSystemJournalWithinTransaction)
      .mockResolvedValueOnce({ id: 'first', journalNumber: 'J-1' } as Awaited<
        ReturnType<typeof postSystemJournalWithinTransaction>
      >)
      .mockRejectedValueOnce(new Error('Second journal failed'));
    await expect(runFixedAssetDepreciation(pool, input)).rejects.toThrow('Second journal failed');
    expect(query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
    expect(query.mock.calls.some(([sql]) => sql.includes('INSERT INTO fixed_asset_depreciation_runs'))).toBe(false);
    expect(query.mock.calls.some(([sql]) => sql.includes('UPDATE fixed_assets'))).toBe(false);
  });

  it('records a tax-only run after book exhaustion without posting a journal', async () => {
    const { pool, assetRows, query } = fixture(1);
    assetRows[0]!.status = 'FULLY_DEPRECIATED';
    assetRows[0]!.accumulated_depreciation_poisha = '90000';
    const result = await runFixedAssetDepreciation(pool, input);
    expect(result).toMatchObject({
      totalDepreciationPoisha: '0',
      totalTaxDeprPoisha: '416',
      assetsProcessed: 1,
      journalIds: [],
    });
    const update = query.mock.calls.find(([sql]) => sql.includes('UPDATE fixed_assets'));
    expect(update?.[1]?.slice(1, 5)).toEqual([['asset-0'], ['0'], ['416'], ['FULLY_DEPRECIATED']]);
  });

  it('posts the same book and tax computations and summarized GL lines as the dated preview', async () => {
    const { pool, query } = fixture();
    const preview = await previewFixedAssetDepreciation(pool, input);
    expect(preview.list.map(({ id, bookDepr, taxDepr, newCarrying }) => [id, bookDepr, taxDepr, newCarrying])).toEqual([
      ['sl', '12858', '416', '10000'],
      ['wdv', '10000', '0', '990000'],
      ['tiny', '1', '0', '1'],
    ]);
    expect(query.mock.calls.some(([sql]) => sql.includes('UPDATE fixed_assets'))).toBe(false);
    expect(preview.journalLines.map((line) => [line.code, line.debit, line.credit])).toEqual([
      ['5377', '228.59', '0'],
      ['1572', '0', '228.59'],
    ]);
    const posted = await runFixedAssetDepreciation(pool, { ...input, previewToken: preview.previewToken });
    expect(posted).toMatchObject({
      totalDepreciationPoisha: '22859',
      totalTaxDeprPoisha: '416',
      temporaryDifferenceMovementPoisha: '-22443',
    });
    expect(postSystemJournalWithinTransaction).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ lines: preview.journalLines, date: preview.postingDate }),
    );
    const register = await listFixedAssets(pool, input.companyId);
    expect(register.taxRatePolicy).toMatchObject({
      effectiveFrom: '2023-06-22',
      ratesBps: { BUILDING: 500, PLANT_MACHINERY: 1000, VEHICLES: 1000, COMPUTERS: 2500 },
    });
    expect(register.assets.find((asset) => asset.id === 'sl')).toMatchObject({
      status: 'FULLY_DEPRECIATED',
      carryingAmountPoisha: '10000',
    });
    expect(register.summary).toMatchObject({
      grossCostPoisha: '1300002',
      accumulatedDepreciationPoisha: '100001',
      carryingAmountPoisha: '1200001',
      fullyDepreciatedAssetCount: 1,
      disposedAssetCount: 0,
    });
  });

  it('rejects a changed preview before updating any asset', async () => {
    const { pool, query, straightLine } = fixture();
    const preview = await previewFixedAssetDepreciation(pool, input);
    straightLine.tax_third_schedule_rate_bps = 1000;
    await expect(
      runFixedAssetDepreciation(pool, { ...input, previewToken: preview.previewToken }),
    ).rejects.toMatchObject({ code: 'DEPRECIATION_PREVIEW_CHANGED' });
    expect(query.mock.calls.some(([sql]) => sql.includes('UPDATE fixed_assets'))).toBe(false);
    expect(query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK');
  });
});

describe('fixed asset disposal', () => {
  const disposal = { ...input, assetId: 'sl', disposalDate: input.runDate, bankAccountId: 'bank-master' };

  it.each([
    ['300.00', { gainAccountId: 'gain' }, '7142', 'gain', '0', '71.42', '300.00'],
    ['200.00', { lossAccountId: 'loss' }, '-2858', 'loss', '28.58', '0', '200.00'],
    ['0.00', { lossAccountId: 'loss' }, '-22858', 'loss', '228.58', '0', '0'],
  ] as const)(
    'uses the linked GL and exact journal amounts for proceeds %s',
    async (proceedsBdt, account, net, pnl, debit, credit, settlement) => {
      const { pool } = fixture();
      const posted = await disposeFixedAsset(pool, { ...disposal, proceedsBdt, ...account });
      expect(posted).toMatchObject({ netDifferencePoisha: net, asset: { status: 'DISPOSED' } });
      const lines = vi.mocked(postSystemJournalWithinTransaction).mock.lastCall?.[1].lines;
      expect(lines?.map((line) => [line.accountId, line.debit, line.credit])).toEqual([
        ...(settlement === '0' ? [] : [['settlement-gl', settlement, '0']]),
        ['contra', '771.42', '0'],
        ['cost', '0', '1000.00'],
        [pnl, debit, credit],
      ]);
    },
  );

  it.each([
    [{ bankAccountId: 'settlement-gl', gainAccountId: 'gain' }, 'INVALID_BANK_ACCOUNT'],
    [{ gainAccountId: 'cost' }, 'INVALID_DISPOSAL_GAIN_ACCOUNT'],
    [{}, 'DISPOSAL_GAIN_ACCOUNT_REQUIRED'],
  ] as const)('rejects invalid disposal inputs with %s', async (overrides, code) => {
    const { pool, query } = fixture();
    await expect(disposeFixedAsset(pool, { ...disposal, proceedsBdt: '300.00', ...overrides })).rejects.toMatchObject({
      code,
    });
    expect(query.mock.calls.some(([sql]) => sql.includes('UPDATE fixed_assets'))).toBe(false);
    expect(query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK');
  });
});
