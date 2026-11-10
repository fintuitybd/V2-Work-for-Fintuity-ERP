import { describe, expect, it } from 'vitest';
import { advanceRunDate, computeAmortizationInstallment } from '../../src/ledger/recurringService.ts';
import { computeSupplierAdvanceKnockOff } from '../../src/purchases/supplierAdvanceService.ts';
import { computeStockCountVariance } from '../../src/inventory/stockCountService.ts';
import { parseStoredQuantity } from '../../src/inventory/quantity.ts';

describe('Remediation Tracks Unit Suite (T-101, T-102, T-104)', () => {
  describe('Track 3: Recurring Journals, Accruals & Prepayment Amortization (T-104)', () => {
    it('absorbs integer division remainder on final installment so 100% of prepayment amortizes', () => {
      const totalPoisha = 100_000n; // BDT 1,000.00 across 12 months
      let sum = 0n;
      for (let i = 1; i <= 12; i++) {
        const inst = computeAmortizationInstallment(totalPoisha, 12, i);
        if (i < 12) {
          expect(inst).toBe(8333n);
        } else {
          expect(inst).toBe(8337n);
        }
        sum += inst;
      }
      expect(sum).toBe(totalPoisha);
    });

    it('advances run dates accurately across month-end boundaries and leap years', () => {
      expect(advanceRunDate('2026-01-31', 'MONTHLY')).toBe('2026-02-28');
      expect(advanceRunDate('2024-01-31', 'MONTHLY')).toBe('2024-02-29');
      expect(advanceRunDate('2026-11-15', 'QUARTERLY')).toBe('2027-02-15');
      expect(advanceRunDate('2026-07-01', 'ANNUAL')).toBe('2027-07-01');
    });
  });

  describe('Track 4: Supplier Advances & Purchase Bill Knock-Off (T-101)', () => {
    it('computes partial and full advance knock-off against an open supplier bill', () => {
      const partial = computeSupplierAdvanceKnockOff({
        advanceGrossPoisha: 5_000_000n,
        advanceAllocatedPoisha: 1_000_000n,
        billGrossPoisha: 3_500_000n,
        billAllocatedPoisha: 500_000n,
        requestedKnockOffPoisha: 2_000_000n,
      });
      expect(partial.unappliedBeforePoisha).toBe(4_000_000n);
      expect(partial.unappliedAfterPoisha).toBe(2_000_000n);
      expect(partial.billOpenBeforePoisha).toBe(3_000_000n);
      expect(partial.billOpenAfterPoisha).toBe(1_000_000n);
      expect(partial.nextAdvanceStatus).toBe('OPEN');

      const full = computeSupplierAdvanceKnockOff({
        advanceGrossPoisha: 5_000_000n,
        advanceAllocatedPoisha: 3_000_000n,
        billGrossPoisha: 3_500_000n,
        billAllocatedPoisha: 500_000n,
        requestedKnockOffPoisha: 2_000_000n,
      });
      expect(full.unappliedAfterPoisha).toBe(0n);
      expect(full.nextAdvanceStatus).toBe('FULLY_APPLIED');
    });

    it('rejects knock-off exceeding unapplied advance or open bill balance', () => {
      expect(() =>
        computeSupplierAdvanceKnockOff({
          advanceGrossPoisha: 1_000_000n,
          advanceAllocatedPoisha: 800_000n,
          billGrossPoisha: 2_000_000n,
          billAllocatedPoisha: 0n,
          requestedKnockOffPoisha: 300_000n,
        }),
      ).toThrow(/exceeds the unapplied supplier advance balance/i);

      expect(() =>
        computeSupplierAdvanceKnockOff({
          advanceGrossPoisha: 5_000_000n,
          advanceAllocatedPoisha: 0n,
          billGrossPoisha: 1_000_000n,
          billAllocatedPoisha: 600_000n,
          requestedKnockOffPoisha: 500_000n,
        }),
      ).toThrow(/exceeds the open payable balance/i);
    });
  });

  describe('Track 5: Physical Stock Count Reconciliation & Variance Valuation (T-102)', () => {
    it('computes shortage (ADJUSTMENT_OUT) and surplus (ADJUSTMENT_IN) at weighted-average cost', () => {
      const sysQty = parseStoredQuantity('100.0000');
      const sysVal = 5_000_000n; // BDT 50,000.00 -> BDT 500.00/unit (50,000 poisha)

      const shortage = computeStockCountVariance(sysQty, sysVal, parseStoredQuantity('92.0000'));
      expect(shortage.movementDirection).toBe('ADJUSTMENT_OUT');
      expect(shortage.varianceQty).toBe(parseStoredQuantity('-8.0000'));
      expect(shortage.unitCostPoisha).toBe(50_000n);
      expect(shortage.varianceValuePoisha).toBe(-400_000n);

      const surplus = computeStockCountVariance(sysQty, sysVal, parseStoredQuantity('105.0000'));
      expect(surplus.movementDirection).toBe('ADJUSTMENT_IN');
      expect(surplus.varianceQty).toBe(parseStoredQuantity('5.0000'));
      expect(surplus.unitCostPoisha).toBe(50_000n);
      expect(surplus.varianceValuePoisha).toBe(250_000n);

      const exact = computeStockCountVariance(sysQty, sysVal, sysQty);
      expect(exact.movementDirection).toBe('NONE');
      expect(exact.varianceQty).toBe(0n);
      expect(exact.varianceValuePoisha).toBe(0n);
    });
  });
});
