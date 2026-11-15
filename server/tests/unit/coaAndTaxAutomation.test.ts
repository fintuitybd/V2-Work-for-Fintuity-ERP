import { describe, expect, it } from 'vitest';
import {
  COA_PRESET_CATALOG,
  getDefaultCoaPack,
  resolvePresetKey,
  type CoaPresetKey,
} from '../../src/company/defaultCoa.ts';
import { starterCoaCsvTemplate } from '../../src/company/coaImportService.ts';
import {
  buildMergedRatesList,
  exportTaxRatesSampleCsv,
  parsePercentToBps,
  parseTaxRatesCsv,
  type StoredTaxRateOverrides,
} from '../../src/company/taxRateService.ts';
import { calculateSalesTax } from '../../src/sales/tax.ts';
import { calculatePurchaseTax } from '../../src/purchases/tax.ts';

describe('default Bangladesh Chart of Accounts presets', () => {
  it('provides all 6 presets with valid unique codes, parent links, and statutory tax control accounts', () => {
    expect(COA_PRESET_CATALOG).toHaveLength(6);
    for (const preset of COA_PRESET_CATALOG) {
      const pack = getDefaultCoaPack(preset.key);
      expect(pack.length).toBe(preset.accountCount);
      const codes = new Set(pack.map((a) => a.code));
      expect(codes.size).toBe(pack.length);

      for (const account of pack) {
        if (account.parentCode) {
          expect(codes.has(account.parentCode), `${preset.key} missing parent ${account.parentCode}`).toBe(true);
        }
      }

      // Every preset includes Bangladesh statutory VAT / VDS / TDS / AR / AP control codes
      const requiredSubledgers = ['AR', 'AP', 'VAT_CURRENT_ACCOUNT', 'VDS_PAYABLE', 'TDS_PAYABLE'];
      for (const subledger of requiredSubledgers) {
        expect(
          pack.some((a) => a.controlSubledger === subledger),
          `${preset.key} missing ${subledger}`,
        ).toBe(true);
      }
    }
  });

  it('resolves recommended presets from company industry and exports a populated starter CSV', () => {
    expect(resolvePresetKey(null, 'SERVICES_IT')).toBe('SERVICES_IT');
    expect(resolvePresetKey(null, 'MANUFACTURING_RMG')).toBe('MANUFACTURING_RMG');
    expect(resolvePresetKey('ECOMMERCE_FCOMMERCE', 'TRADING_DISTRIBUTION')).toBe('ECOMMERCE_FCOMMERCE');
    expect(resolvePresetKey(undefined, undefined)).toBe('STANDARD_BD');

    const csv = starterCoaCsvTemplate('SERVICES_IT' satisfies CoaPresetKey);
    const lines = csv.split('\n');
    expect(lines[0]).toContain('code,name_en,name_bn,account_type');
    expect(lines.length).toBeGreaterThan(20);
    expect(csv).toContain('VAT_CURRENT_ACCOUNT');
  });
});

describe('NBR tax rate service & engine override integration', () => {
  it('parses percentages to basis points and rejects negative or >100% rates', () => {
    expect(parsePercentToBps('15')).toBe(1500);
    expect(parsePercentToBps('7.5%')).toBe(750);
    expect(parsePercentToBps('0')).toBe(0);
    expect(parsePercentToBps('100')).toBe(10000);
    expect(() => parsePercentToBps('-5')).toThrow();
    expect(() => parsePercentToBps('105')).toThrow();
  });

  it('parses exported sample tax rate CSV cleanly and supports custom SRO rate overrides', () => {
    const sample = exportTaxRatesSampleCsv();
    const parsed = parseTaxRatesCsv(sample);
    expect(parsed.some((r) => r.kind === 'VAT' && r.code === 'STANDARD_15')).toBe(true);
    expect(parsed.some((r) => r.kind === 'TDS' && r.code === 'PROFESSIONAL_OR_TECHNICAL_SERVICES')).toBe(true);

    const overrides: StoredTaxRateOverrides = {
      version: 'nbr-sro-override-test',
      packTitle: 'Custom SRO Override',
      source: 'CUSTOM_IMPORT',
      feedStatus: 'CUSTOM_UPLOAD',
      sourceReference: 'SRO Test 2026',
      syncedAt: '2026-11-01T00:00:00.000Z',
      effectiveFrom: '2026-07-01',
      vatCategories: {
        STANDARD_15: { rateBps: 1200, citation: 'Custom SRO 12%', status: 'ACTIVE' },
      },
      vdsRates: {
        STANDARD_15: { rateBps: 1200, citation: 'Custom VDS 12%', status: 'ACTIVE' },
      },
      tdsRates: {
        SUPPLY_OF_GOODS: { rateBps: 400, citation: 'Custom TDS 4%', status: 'ACTIVE' },
      },
    };

    const merged = buildMergedRatesList(overrides);
    const stdVat = merged.find((r) => r.kind === 'VAT' && r.code === 'STANDARD_15');
    expect(stdVat?.rateBps).toBe(1200);
    expect(stdVat?.isCustomized).toBe(true);

    const salesDecision = calculateSalesTax({
      docDate: '2026-11-01',
      partyBin: '1234567890123',
      overrides,
      lines: [
        {
          lineId: 'l1',
          quantity: 10_000n,
          unitPricePoisha: 100_000n,
          discountPoisha: 0n,
          taxCategory: 'STANDARD_15',
        },
      ],
    });
    expect(salesDecision.vatPoisha).toBe(12_000n);

    const purchaseDecision = calculatePurchaseTax({
      overrides,
      facts: {
        docDate: '2026-11-01',
        supplierBin: '1234567890123',
        supplierTin: '123456789012',
        supplierTinMissing: false,
        hasMushak63: true,
        paymentMethod: 'BANK',
        isWithholdingEntity: true,
        vdsApplicable: true,
        tdsNature: 'SUPPLY_OF_GOODS',
        reverseChargeChallanHeld: false,
      },
      lines: [
        {
          lineId: 'p1',
          quantity: 10_000n,
          unitPricePoisha: 100_000n,
          discountPoisha: 0n,
          taxCategory: 'STANDARD_15',
        },
      ],
    });
    expect(purchaseDecision.vatPoisha).toBe(12_000n);
    expect(purchaseDecision.vdsPoisha).toBe(12_000n);
    expect(purchaseDecision.tdsPoisha).toBe(4_000n);
  });
});
