import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { createFixedAsset } from '../../src/ledger/fixedAssetService.ts';

const date = new Date(2025, 0, 1);
const assetRow = {
  id: 'registered-asset',
  company_id: 'company',
  asset_code: 'IMPORT-2',
  name_en: 'Machine',
  acquisition_date: date,
  cost_poisha: '1200000',
  salvage_value_poisha: '0',
  accumulated_depreciation_poisha: '0',
  tax_wdv_poisha: '1200000',
  disposal_proceeds_poisha: null,
  created_at: date,
  updated_at: date,
};
const input = {
  organisationId: 'org',
  companyId: 'company',
  actorUserId: 'operator',
  sessionId: 'session',
  requestId: 'first-request',
  ip: '127.0.0.1',
  userAgent: null,
  importRow: true,
  assetCode: 'IMPORT-2',
  nameEn: 'Machine',
  assetCategory: 'PLANT_MACHINERY',
  acquisitionDate: '2025-01-01',
  originalCostBdt: '12000.00',
  usefulLifeMonths: 60,
  depreciationMethod: 'STRAIGHT_LINE',
  depreciationRateBps: 2000,
  assetAccountId: 'cost',
  accumulatedDepreciationAccountId: 'contra',
  depreciationExpenseAccountId: 'expense',
} as const;

describe('fixed asset import retry', () => {
  it('recovers the same row and rejects different facts without writing another registration', async () => {
    let auditFingerprint: string | undefined;
    const query = vi.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM fixed_assets fa')) {
        expect(params).toEqual([input.companyId, input.assetCode]);
        return { rows: auditFingerprint ? [{ ...assetRow, import_fingerprint: auditFingerprint }] : [] };
      }
      if (sql.includes('FROM accounts')) {
        return {
          rows: [
            { id: 'cost', account_type: 'ASSET', sub_category: 'NON_CURRENT_ASSET', control_subledger: 'NONE' },
            { id: 'contra', account_type: 'ASSET', sub_category: 'NON_CURRENT_ASSET', control_subledger: 'NONE' },
            { id: 'expense', account_type: 'EXPENSE', control_subledger: 'NONE' },
          ],
        };
      }
      if (sql.includes('INSERT INTO fixed_assets')) return { rows: [assetRow] };
      if (sql.includes('INSERT INTO audit_events')) {
        auditFingerprint = (params[8] as { importFingerprint?: string }).importFingerprint;
      }
      return { rows: [] };
    });
    const pool = { connect: async () => ({ query, release: vi.fn() }) } as unknown as Pool;

    const committed = await createFixedAsset(pool, input);
    expect(auditFingerprint).toMatch(/^[0-9a-f]{64}$/);
    const recovered = await createFixedAsset(pool, { ...input, originalCostBdt: '12000', requestId: 'retry' });
    expect(recovered).toEqual({ asset: committed.asset, replayed: true });
    await expect(createFixedAsset(pool, { ...input, originalCostBdt: '12001' })).rejects.toMatchObject({
      code: 'FIXED_ASSET_IMPORT_ROW_CONFLICT',
    });
    expect(query.mock.calls.filter(([sql]) => sql.includes('INSERT INTO fixed_assets'))).toHaveLength(1);
    expect(query.mock.calls.filter(([sql]) => sql.includes('INSERT INTO audit_events'))).toHaveLength(1);
    expect(query.mock.calls.filter(([sql]) => sql === 'ROLLBACK')).toHaveLength(1);
  });
});
