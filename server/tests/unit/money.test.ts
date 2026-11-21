import { describe, expect, it } from 'vitest';
import { formatPoishaAsBdt, parseBdtToPoisha } from '../../src/company/money.ts';

describe('BDT and poisha conversion', () => {
  it('round-trips ledger poisha through a BDT amount without multiplying it again', () => {
    const formatted = formatPoishaAsBdt(1000000n);
    expect(formatted).toBe('10000.00');
    expect(parseBdtToPoisha(formatted)).toBe(1000000n);
  });
});
