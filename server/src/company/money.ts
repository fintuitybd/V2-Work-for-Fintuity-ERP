/**
 * Exact money parsing for Phase 4 APIs. Clients submit decimal BDT strings; the server converts
 * them to integer poisha with BigInt arithmetic. JavaScript floating point is never authoritative.
 */

const MAX_INTEGER_DIGITS = 16;

export const POISHA_PER_TAKA = 100n;

export function parseBdtToPoisha(value: unknown): bigint | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text) return null;
  if (!/^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,2})?$/.test(text)) return null;
  const [wholeRaw, fractionRaw = ''] = text.split('.');
  const whole = wholeRaw ?? '';
  if (whole.length > MAX_INTEGER_DIGITS) return null;
  const fraction = (fractionRaw + '00').slice(0, 2);
  return BigInt(whole) * POISHA_PER_TAKA + BigInt(fraction);
}

/**
 * Signed BDT string parser (supports optional leading minus sign for overdrawn bank statements)
 * that returns exact integer poisha using BigInt arithmetic and normalizes -0.00 to 0n.
 */
export function parseSignedBdtToPoisha(value: unknown): bigint | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text) return null;
  const negative = text.startsWith('-');
  const unsigned = negative ? text.slice(1).trimStart() : text;
  const parsed = parseBdtToPoisha(unsigned);
  if (parsed === null) return null;
  if (parsed === 0n) return 0n;
  return negative ? -parsed : parsed;
}

export function formatPoishaAsBdt(value: bigint | string): string {
  const poisha = typeof value === 'bigint' ? value : BigInt(value);
  const negative = poisha < 0n;
  const absolute = negative ? -poisha : poisha;
  const whole = absolute / POISHA_PER_TAKA;
  const fraction = absolute % POISHA_PER_TAKA;
  return `${negative ? '-' : ''}${whole.toString()}.${fraction.toString().padStart(2, '0')}`;
}

/** Parse a non-negative whole quantity with up to four decimals into ten-thousandths. */
export function parseQuantity(value: unknown): bigint | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text) return null;
  if (!/^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,4})?$/.test(text)) return null;
  const [wholeRaw, fractionRaw = ''] = text.split('.');
  const whole = wholeRaw ?? '';
  if (whole.length > 12) return null;
  return BigInt(whole) * 10_000n + BigInt((fractionRaw + '0000').slice(0, 4));
}
