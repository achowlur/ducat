export interface TransferCandidate {
  id: string;
  accountId: string;
  date: Date;
  amount: number; // signed
  transferPairId: string | null;
}

export interface TransferPair {
  outId: string; // the negative side
  inId: string; // the positive side
}

const DAY_MS = 86_400_000;

/**
 * Links transfers between the user's own accounts: exact opposite amounts,
 * different accounts, dates within `windowDays` (banks post the two sides
 * on different days). Each transaction pairs at most once; already-paired
 * transactions never re-pair.
 *
 * The NEAREST pair wins across the whole set, not the nearest partner of
 * whichever outflow happens to be earliest. Money moved on through a middle
 * account (savings to checking one day, checking to a brokerage the next)
 * leaves two outflows and two inflows of one amount; taking outflows in date
 * order let the first one claim the far inflow before the outflow posted
 * beside it was asked, and the wrong two accounts were judged to have moved
 * the money. Ties go to the earlier outflow, then the earlier inflow, then
 * input order, so the result never depends on how the rows were fetched.
 */
export function detectTransferPairs(
  candidates: TransferCandidate[],
  windowDays = 4,
): TransferPair[] {
  const unpaired = candidates.filter((t) => t.transferPairId === null && t.amount !== 0);
  const outs = unpaired.filter((t) => t.amount < 0);
  const ins = unpaired.filter((t) => t.amount > 0);
  // Cents-exact matching — floating point must not decide money questions.
  const cents = (n: number) => Math.round(n * 100);

  const edges: { out: TransferCandidate; in: TransferCandidate; distance: number; order: number }[] = [];
  for (const out of outs) {
    for (const candidate of ins) {
      if (candidate.accountId === out.accountId) continue;
      if (cents(candidate.amount) !== -cents(out.amount)) continue;
      const distance = Math.abs(candidate.date.getTime() - out.date.getTime());
      if (distance > windowDays * DAY_MS) continue;
      edges.push({ out, in: candidate, distance, order: edges.length });
    }
  }
  edges.sort(
    (a, b) =>
      a.distance - b.distance ||
      a.out.date.getTime() - b.out.date.getTime() ||
      a.in.date.getTime() - b.in.date.getTime() ||
      a.order - b.order,
  );

  const used = new Set<string>();
  const pairs: TransferPair[] = [];
  for (const edge of edges) {
    if (used.has(edge.out.id) || used.has(edge.in.id)) continue;
    used.add(edge.out.id);
    used.add(edge.in.id);
    pairs.push({ outId: edge.out.id, inId: edge.in.id });
  }
  return pairs;
}
