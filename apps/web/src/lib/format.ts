function groupIndianInteger(digits: string): string {
  const clean = digits.replace(/^0+(?=\d)/, '');
  if (clean.length <= 3) return clean;
  const lastThree = clean.slice(-3);
  const rest = clean.slice(0, -3);
  const groups: string[] = [];
  for (let index = rest.length; index > 0; index -= 2) {
    groups.unshift(rest.slice(Math.max(0, index - 2), index));
  }
  return `${groups.join(',')},${lastThree}`;
}

/** Formats integer paise as INR using BigInt only (never JS floats). */
export function formatInrFromPaise(paise: string | bigint | null | undefined): string {
  if (paise === null || paise === undefined || paise === '') return '—';
  let value: bigint;
  try {
    value = typeof paise === 'bigint' ? paise : BigInt(paise);
  } catch {
    return '—';
  }
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const rupees = abs / 100n;
  const fraction = (abs % 100n).toString().padStart(2, '0');
  const grouped = groupIndianInteger(rupees.toString());
  const formatted = fraction === '00' ? grouped : `${grouped}.${fraction}`;
  return `${negative ? '-' : ''}₹${formatted}`;
}

export function formatBps(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) return '—';
  const sign = bps < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(bps));
  const whole = Math.floor(abs / 100);
  const fraction = String(abs % 100).padStart(2, '0');
  return `${sign}${whole}.${fraction}%`;
}

export function paiseFromRupeeInput(input: string): string | null {
  const clean = input.trim().replace(/,/g, '');
  if (!/^\d+$/.test(clean)) return null;
  return `${clean}00`;
}

/**
 * Parses a signed rupee input (integer or up to two decimals) into a signed
 * BIGINT paise string using string arithmetic only - never JS floats.
 */
export function signedPaiseFromRupeeInput(input: string): string | null {
  const clean = input.trim().replace(/,/g, '');
  const match = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match) return null;
  const negative = match[1] === '-';
  const whole = BigInt(match[2]);
  const fraction = BigInt((match[3] ?? '').padEnd(2, '0') || '0');
  const paise = whole * 100n + fraction;
  if (paise === 0n) return '0';
  return `${negative ? '-' : ''}${paise.toString()}`;
}

export function rupeeInputFromPaise(paise: string | null | undefined): string {
  if (!paise) return '';
  try {
    const value = BigInt(paise);
    const rupees = value / 100n;
    const fraction = value % 100n;
    return fraction === 0n ? rupees.toString() : `${rupees}.${fraction.toString().padStart(2, '0')}`;
  } catch {
    return '';
  }
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value.length === 10 ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function humanizeEnum(value: string | null | undefined): string {
  if (!value) return '—';
  return value
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}
