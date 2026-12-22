import Decimal from 'decimal.js';
import { MoneyError, parseAmountToMinor, sumMinor } from './money';

export type ProfileId = string;
export type ShareMap = Map<ProfileId, bigint>;

export class SplitError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'SplitError';
    this.code = code;
  }
}

export type WeightedEntry = { profileId: ProfileId; weight: Decimal.Value };

function assertUnique(ids: ProfileId[]): void {
  if (new Set(ids).size !== ids.length) {
    throw new SplitError('duplicate_participant', 'A person can only appear once in a split.');
  }
}

export function sumShares(shares: ShareMap): bigint {
  return sumMinor(shares.values());
}

/**
 * Largest-remainder rounding.
 * Exact shares are computed with Decimal, floored to whole minor units, then the
 * leftover minor units go to the largest fractional remainders (ties → lower
 * profileId) so the result is deterministic and sums EXACTLY to `total`.
 */
export function largestRemainder(totalMinor: bigint, entries: WeightedEntry[]): ShareMap {
  if (entries.length === 0) throw new SplitError('no_participants', 'Pick at least one person to split with.');
  assertUnique(entries.map((e) => e.profileId));

  const weights = entries.map((e) => {
    const w = new Decimal(e.weight);
    if (!w.isFinite() || w.isNegative()) {
      throw new SplitError('invalid_weight', 'Weights must be zero or positive numbers.');
    }
    return { profileId: e.profileId, weight: w };
  });

  const totalWeight = weights.reduce((acc, w) => acc.plus(w.weight), new Decimal(0));
  if (totalWeight.lte(0)) throw new SplitError('zero_weight', 'The split weights add up to zero.');

  const total = new Decimal(totalMinor.toString());
  const exact = weights.map((w) => ({
    profileId: w.profileId,
    value: total.times(w.weight).div(totalWeight),
  }));

  const floored = exact.map((e) => ({ profileId: e.profileId, base: e.value.floor(), frac: e.value.minus(e.value.floor()) }));
  const baseSum = floored.reduce((acc, f) => acc + BigInt(f.base.toString()), 0n);
  let remainder = totalMinor - baseSum;
  if (remainder < 0n) throw new SplitError('rounding_error', 'Internal rounding produced more than the total.');

  const order = [...floored].sort((a, b) => {
    const cmp = b.frac.comparedTo(a.frac);
    if (cmp !== 0) return cmp;
    return a.profileId < b.profileId ? -1 : a.profileId > b.profileId ? 1 : 0;
  });

  const result: ShareMap = new Map();
  for (const f of floored) result.set(f.profileId, BigInt(f.base.toString()));
  for (const f of order) {
    if (remainder === 0n) break;
    result.set(f.profileId, (result.get(f.profileId) ?? 0n) + 1n);
    remainder -= 1n;
  }
  return result;
}

/** Equal split; leftover minor units go one at a time to the first participants in the given order. */
export function splitEqual(totalMinor: bigint, participantIds: ProfileId[]): ShareMap {
  if (participantIds.length === 0) throw new SplitError('no_participants', 'Pick at least one person to split with.');
  assertUnique(participantIds);
  const n = BigInt(participantIds.length);
  const base = totalMinor / n;
  let remainder = totalMinor - base * n;
  const result: ShareMap = new Map();
  for (const id of participantIds) {
    let share = base;
    if (remainder > 0n) {
      share += 1n;
      remainder -= 1n;
    }
    result.set(id, share);
  }
  return result;
}

export type ExactEntry = { profileId: ProfileId; amountMinor: bigint };

/** Exact amounts typed by the user; must add up to the total. */
export function splitExact(totalMinor: bigint, entries: ExactEntry[]): ShareMap {
  if (entries.length === 0) throw new SplitError('no_participants', 'Pick at least one person to split with.');
  assertUnique(entries.map((e) => e.profileId));
  const result: ShareMap = new Map();
  for (const e of entries) {
    if (e.amountMinor < 0n) throw new SplitError('negative_share', 'A share cannot be negative.');
    result.set(e.profileId, e.amountMinor);
  }
  const diff = totalMinor - sumShares(result);
  if (diff !== 0n) {
    throw new SplitError(
      'shares_do_not_match_total',
      diff > 0n
        ? `${(Number(diff) / 100).toFixed(2)} left to assign.`
        : `${(Number(-diff) / 100).toFixed(2)} over the total.`,
    );
  }
  return result;
}

/** Percentages that must total 100, rounded with largest remainder. */
export function splitPercentage(totalMinor: bigint, entries: WeightedEntry[]): ShareMap {
  if (entries.length === 0) throw new SplitError('no_participants', 'Pick at least one person to split with.');
  const sum = entries.reduce((acc, e) => acc.plus(new Decimal(e.weight)), new Decimal(0));
  if (sum.minus(100).abs().gt('0.000001')) {
    throw new SplitError('percentages_do_not_total_100', `Percentages add up to ${sum.toFixed(2)}%, not 100%.`);
  }
  return largestRemainder(totalMinor, entries);
}

/** Weights like 2:1:1. */
export function splitShares(totalMinor: bigint, entries: WeightedEntry[]): ShareMap {
  if (entries.length === 0) throw new SplitError('no_participants', 'Pick at least one person to split with.');
  return largestRemainder(totalMinor, entries);
}

export type ItemLine = { label: string; amountMinor: bigint; participantIds: ProfileId[] };

/**
 * Itemised bill. Each line is split equally between the people who had it;
 * tax/tip (or any unassigned remainder) is spread proportionally over each
 * person's item subtotal with largest-remainder rounding.
 */
export function splitItems(totalMinor: bigint, items: ItemLine[], taxMinor?: bigint): ShareMap {
  if (items.length === 0) throw new SplitError('no_items', 'Add at least one item.');
  const itemsSum = items.reduce((acc, i) => acc + i.amountMinor, 0n);
  const tax = taxMinor === undefined ? totalMinor - itemsSum : taxMinor;
  if (tax < 0n) throw new SplitError('items_exceed_total', 'The items add up to more than the expense total.');
  if (itemsSum + tax !== totalMinor) {
    throw new SplitError('items_do_not_match_total', 'Items plus tax must equal the expense total.');
  }

  const subtotals: ShareMap = new Map();
  for (const item of items) {
    if (item.amountMinor < 0n) throw new SplitError('negative_share', 'An item cannot have a negative amount.');
    if (item.participantIds.length === 0) {
      throw new SplitError('item_without_participants', `"${item.label}" needs at least one person.`);
    }
    const parts = splitEqual(item.amountMinor, item.participantIds);
    for (const [profileId, amount] of parts) {
      subtotals.set(profileId, (subtotals.get(profileId) ?? 0n) + amount);
    }
  }

  if (tax === 0n) return subtotals;

  const taxShares = largestRemainder(
    tax,
    [...subtotals.entries()].map(([profileId, amount]) => ({ profileId, weight: amount.toString() })),
  );

  const result: ShareMap = new Map(subtotals);
  for (const [profileId, amount] of taxShares) {
    result.set(profileId, (result.get(profileId) ?? 0n) + amount);
  }
  return result;
}

export type SplitRequest =
  | { type: 'equal'; totalMinor: bigint; participantIds: ProfileId[] }
  | { type: 'exact'; totalMinor: bigint; entries: ExactEntry[] }
  | { type: 'percentage'; totalMinor: bigint; entries: WeightedEntry[] }
  | { type: 'shares'; totalMinor: bigint; entries: WeightedEntry[] }
  | { type: 'items'; totalMinor: bigint; items: ItemLine[]; taxMinor?: bigint };

/** Single entry point used by the form preview and by the server action. */
export function computeShares(request: SplitRequest): ShareMap {
  const { totalMinor } = request;
  if (totalMinor <= 0n) throw new SplitError('amount_must_be_positive', 'Amount must be greater than zero.');
  let shares: ShareMap;
  switch (request.type) {
    case 'equal':
      shares = splitEqual(totalMinor, request.participantIds);
      break;
    case 'exact':
      shares = splitExact(totalMinor, request.entries);
      break;
    case 'percentage':
      shares = splitPercentage(totalMinor, request.entries);
      break;
    case 'shares':
      shares = splitShares(totalMinor, request.entries);
      break;
    case 'items':
      shares = splitItems(totalMinor, request.items, request.taxMinor);
      break;
    default: {
      const exhaustive: never = request;
      throw new SplitError('unknown_split_type', `Unknown split type: ${String(exhaustive)}`);
    }
  }
  const diff = totalMinor - sumShares(shares);
  if (diff !== 0n) {
    throw new SplitError('shares_do_not_match_total', 'Shares must add up to the expense total.');
  }
  return shares;
}

/** Parse "1,234.50" style input into minor units, reusing the money parser's errors. */
export function parseShareInput(raw: string): bigint {
  try {
    return parseAmountToMinor(raw);
  } catch (error) {
    if (error instanceof MoneyError) throw new SplitError(error.code, error.message);
    throw error;
  }
}
