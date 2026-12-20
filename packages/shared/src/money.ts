export const BPS_DENOMINATOR = 10_000n;
export const BPS_ROUNDING_OFFSET = 5_000n;

/**
 * Exact BigInt basis-point multiplication with round-half-up semantics.
 * Never converts currency values to JavaScript numbers.
 */
export function mulBps(amountPaise: bigint, bps: number): bigint {
  if (typeof amountPaise !== 'bigint' || amountPaise < 0n) {
    throw new RangeError('amountPaise must be a non-negative bigint');
  }
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) {
    throw new RangeError('bps must be an integer between 0 and 10000');
  }
  return (amountPaise * BigInt(bps) + BPS_ROUNDING_OFFSET) / BPS_DENOMINATOR;
}

export function paiseToInrString(amountPaise: bigint): string {
  if (typeof amountPaise !== 'bigint') {
    throw new TypeError('amountPaise must be a bigint');
  }
  const negative = amountPaise < 0n;
  const absolute = negative ? -amountPaise : amountPaise;
  const rupees = absolute / 100n;
  const paise = (absolute % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${rupees.toString()}.${paise}`;
}

/** Parses a strict base-10 integer paise string (optionally signed) into a bigint. */
export function parsePaiseString(value: string): bigint {
  if (typeof value !== 'string' || !/^-?\d+$/.test(value.trim())) {
    throw new RangeError('Paise value must be a base-10 integer string');
  }
  const parsed = BigInt(value.trim());
  if (parsed < -9_223_372_036_854_775_808n || parsed > 9_223_372_036_854_775_807n) {
    throw new RangeError('Paise value is outside BIGINT range');
  }
  return parsed;
}
