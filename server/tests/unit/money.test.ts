import { describe, expect, it } from 'vitest';
import { formatPoishaAsBdt, parseBdtToPoisha, parseSignedBdtToPoisha } from '../../src/company/money.ts';

describe('BDT and poisha conversion', () => {
  it('round-trips ledger poisha through a BDT amount without multiplying it again', () => {
    const formatted = formatPoishaAsBdt(1000000n);
    expect(formatted).toBe('10000.00');
    expect(parseBdtToPoisha(formatted)).toBe(1000000n);
  });

  it('parses signed BDT amounts including overdrafts, 1-decimal fractions, -0.00, and rejects malformed strings', () => {
    expect(parseSignedBdtToPoisha('5000.00')).toBe(500000n);
    expect(parseSignedBdtToPoisha('125.5')).toBe(12550n);
    expect(parseSignedBdtToPoisha('-5000.00')).toBe(-500000n);
    expect(parseSignedBdtToPoisha(' -0.00 ')).toBe(0n);
    expect(parseSignedBdtToPoisha('0')).toBe(0n);
    expect(parseSignedBdtToPoisha('+125.5')).toBeNull();
    expect(parseSignedBdtToPoisha('5,000.00')).toBeNull();
    expect(parseSignedBdtToPoisha('10.123')).toBeNull();
    expect(parseSignedBdtToPoisha('')).toBeNull();
    expect(parseSignedBdtToPoisha('abc')).toBeNull();
  });
});
