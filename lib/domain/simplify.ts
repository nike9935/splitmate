import type { ProfileId } from './splits';

export type Transfer = { from: ProfileId; to: ProfileId; amountMinor: bigint };

function byId(a: ProfileId, b: ProfileId): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Greedy debt simplification: repeatedly match the largest creditor with the
 * largest debtor. Display-level projection only — never persisted.
 * Produces at most n-1 transfers, deterministically (ties broken by profileId).
 */
export function simplifyDebts(nets: Map<ProfileId, bigint>): Transfer[] {
  const creditors: { id: ProfileId; amount: bigint }[] = [];
  const debtors: { id: ProfileId; amount: bigint }[] = [];

  for (const [id, net] of nets) {
    if (net > 0n) creditors.push({ id, amount: net });
    else if (net < 0n) debtors.push({ id, amount: -net });
  }

  const largestFirst = (a: { id: ProfileId; amount: bigint }, b: { id: ProfileId; amount: bigint }) => {
    if (a.amount !== b.amount) return a.amount > b.amount ? -1 : 1;
    return byId(a.id, b.id);
  };

  const transfers: Transfer[] = [];
  for (;;) {
    creditors.sort(largestFirst);
    debtors.sort(largestFirst);
    const creditor = creditors.find((c) => c.amount > 0n);
    const debtor = debtors.find((d) => d.amount > 0n);
    if (!creditor || !debtor) break;

    const amount = creditor.amount < debtor.amount ? creditor.amount : debtor.amount;
    transfers.push({ from: debtor.id, to: creditor.id, amountMinor: amount });
    creditor.amount -= amount;
    debtor.amount -= amount;
  }
  return transfers;
}

/** Apply transfers to a copy of the net map — used by tests to prove simplification is lossless. */
export function applyTransfers(nets: Map<ProfileId, bigint>, transfers: Transfer[]): Map<ProfileId, bigint> {
  const result = new Map(nets);
  for (const t of transfers) {
    result.set(t.from, (result.get(t.from) ?? 0n) + t.amountMinor);
    result.set(t.to, (result.get(t.to) ?? 0n) - t.amountMinor);
  }
  return result;
}
