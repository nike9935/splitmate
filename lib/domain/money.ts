/**
 * Money is stored and computed as integer minor units (paise / cents).
 * Never use floating point for money. bigint everywhere inside the domain;
 * convert to `number` only at the database boundary (Postgres bigint is safe
 * below 2^53 and our sanity cap is ₹10 crore = 10_000_000_000 paise).
 */

export const MINOR_PER_MAJOR = 100n;

/** ₹10 crore — hard sanity cap on a single expense (see spec §8.3). */
export const MAX_AMOUNT_MINOR = 10_000_000_000n;

export class MoneyError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'MoneyError';
    this.code = code;
  }
}

const CLEAN_RE = /[\s,\u00a0\u202f]/g;
const SYMBOLS_RE = /[₹$€£¥]/g;
const NUMERIC_RE = /^\d+(\.\d{1,2})?$/;

/**
 * Parse user input into minor units without ever touching a float.
 * Accepts "1,234.50", "₹ 1,234.5", "1234", "0.05". Rejects >2 decimals.
 */
export function parseAmountToMinor(raw: string): bigint {
  if (typeof raw !== 'string') throw new MoneyError('invalid_amount', 'Amount must be text.');
  const cleaned = raw.replace(CLEAN_RE, '').replace(SYMBOLS_RE, '').trim();
  if (cleaned === '') throw new MoneyError('empty_amount', 'Enter an amount.');
  if (cleaned.startsWith('-')) throw new MoneyError('negative_amount', 'Amount must be positive.');
  if (!NUMERIC_RE.test(cleaned)) {
    throw new MoneyError('invalid_amount', 'Use digits with at most 2 decimal places, e.g. 1234.50.');
  }
  const [majorPart = '0', fracPart = ''] = cleaned.split('.');
  const major = BigInt(majorPart === '' ? '0' : majorPart);
  const frac = BigInt((fracPart + '00').slice(0, 2));
  return major * MINOR_PER_MAJOR + frac;
}

/** Convert a database value (number | string | bigint) to bigint minor units. */
export function toMinor(value: number | string | bigint | null | undefined): bigint {
  if (value === null || value === undefined) return 0n;
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new MoneyError('invalid_amount', 'Amount is not a finite number.');
    if (!Number.isInteger(value)) throw new MoneyError('invalid_amount', 'Minor units must be an integer.');
    return BigInt(value);
  }
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) throw new MoneyError('invalid_amount', `Not minor units: ${value}`);
  return BigInt(trimmed);
}

/** Convert minor units to a JSON/DB-safe number (safe under our cap). */
export function toMinorNumber(minor: bigint): number {
  if (minor > BigInt(Number.MAX_SAFE_INTEGER) || minor < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new MoneyError('amount_too_large', 'Amount exceeds the safe integer range.');
  }
  return Number(minor);
}

const symbolCache = new Map<string, string>();

function currencySymbol(currency: string, locale: string): string {
  const key = `${locale}:${currency}`;
  const cached = symbolCache.get(key);
  if (cached) return cached;
  let symbol = currency;
  try {
    const parts = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
    }).formatToParts(0);
    symbol = parts.find((p) => p.type === 'currency')?.value ?? currency;
  } catch {
    symbol = currency;
  }
  symbolCache.set(key, symbol);
  return symbol;
}

/** "₹1,23,456.50" — exact, no float maths, Indian grouping by default. */
export function formatMinor(minor: bigint, currency = 'INR', locale = 'en-IN'): string {
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const major = abs / MINOR_PER_MAJOR;
  const frac = (abs % MINOR_PER_MAJOR).toString().padStart(2, '0');
  const majorStr = new Intl.NumberFormat(locale, { useGrouping: true }).format(major);
  return `${negative ? '-' : ''}${currencySymbol(currency, locale)}${majorStr}.${frac}`;
}

/** "1234.50" — no symbol, no grouping. Use inside <input> values. */
export function formatMinorPlain(minor: bigint): string {
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  return `${negative ? '-' : ''}${abs / MINOR_PER_MAJOR}.${(abs % MINOR_PER_MAJOR).toString().padStart(2, '0')}`;
}

/** Signed amount for balances: "+₹400.00" / "-₹400.00". */
export function formatSignedMinor(minor: bigint, currency = 'INR', locale = 'en-IN'): string {
  const prefix = minor > 0n ? '+' : '';
  return `${prefix}${formatMinor(minor, currency, locale)}`;
}

/** Sum a list of minor amounts. */
export function sumMinor(values: Iterable<bigint>): bigint {
  let total = 0n;
  for (const v of values) total += v;
  return total;
}

export function assertWithinCap(minor: bigint): void {
  if (minor <= 0n) throw new MoneyError('amount_must_be_positive', 'Amount must be greater than zero.');
  if (minor > MAX_AMOUNT_MINOR) {
    throw new MoneyError('amount_too_large', 'That is above the ₹10 crore limit for a single expense.');
  }
}
