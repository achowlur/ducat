import type {
  AnomalyPayload,
  RecurringCadence,
  RecurringChargePayload,
  SpendingByCategoryPayload,
} from '../../types/contracts';
import { P2P_UNREVIEWED_ID } from '../p2p';
import { priceNow } from './recurring';
import { round2 } from './stats';

/**
 * The few things worth leading with this month, ranked by what they cost over
 * the next year.
 *
 * Two rules do all the work here, and both are deliberate reversals of how the
 * rest of the engine ranks things.
 *
 * FIRST: rank by DOLLARS AT STAKE FORWARD, not by how unusual something is.
 * The anomaly analyzer ranks by deviation, which is right for its job — but a
 * 4x deviation on a $31.1 charge matters less than a 3% drift on rent. Ranking
 * on forward dollars also attacks the flooding problem from a new angle: a wild
 * restaurant week loses to a quiet subscription rise, correctly, because one is
 * over and the other repeats.
 *
 * SECOND: a change has to carry a forward CONSEQUENCE to earn a place at all.
 * "Dining up 34%" is a number; "up 34%, ~$2,850.9/yr if it holds" is a decision.
 * That is why a one-off is scored at its own amount and never annualised — it
 * happened once, so once is what is at stake.
 */

export type DigestKind = 'CATEGORY_DRIFT' | 'PRICE_RISE' | 'NEW_COMMITMENT' | 'ONE_OFF';

export interface DigestItem {
  kind: DigestKind;
  /** Category, merchant, or the transaction's description. */
  subject: string;
  /** This period's figure: the spend, the new price, or the amount. */
  amount: number;
  /** What it is measured against; null for a one-off, which has no baseline. */
  baseline: number | null;
  /** Dollars over the next twelve months if it holds — the ranking key. */
  stake: number;
  /**
   * WHAT THIS WAS BUILT FROM, so the streams below can decline to print the
   * same finding a second time.
   *
   * The digest is the page's lead and the streams are its detail, but they
   * read the same rows, so a promoted finding appeared twice ~400px apart in
   * different words and a different order — and for a category, against a
   * different baseline entirely: July's Groceries led with "$448.89, against
   * $107.12 in comparable months" and reappeared as "total $448.89 — higher
   * than all prior months (median $78.24)". Two medians for one category on
   * one screen, because the digest measures against COMPARABLE periods and
   * the anomaly against ALL history. Both are correct; printing both without
   * saying so is not.
   *
   * Null for items with no single source row (a price rise and a new
   * commitment are read from the recurring stream, which is a separate
   * question and not touched here).
   */
  dedupeKey: string | null;
  /**
   * ONE_OFF only: the anomaly's RANK, carried so promotion does not silently
   * drop it. `higherThan` is the anomaly section's whole contribution — the
   * convention requires a rank rather than a ratio — and the digest's own
   * "against $X typical" states the median without it.
   */
  rank?: { percentileOfHistory: number | undefined; of: string };
}

/**
 * The identity a digest item and an insight row share, so the page can match
 * one against the other. Exported because BOTH sides must compute it the same
 * way, and two copies of this rule would drift.
 */
export function anomalyDedupeKey(a: {
  kind: 'TRANSACTION' | 'CATEGORY_TOTAL';
  transactionId: string | null;
  categoryId: string | null;
  categoryName: string | null;
}): string | null {
  if (a.kind === 'TRANSACTION') {
    return a.transactionId === null ? null : `txn:${a.transactionId}`;
  }
  return `cat:${keyOf(a)}`;
}

/**
 * The CATEGORY TOTAL anomalies a promoted one-off explains: the same money
 * told twice. Once /insights set the anomalies directly under the digest, a
 * one-off purchase sat on the line above "that category's total, higher
 * than all prior months", the total high only because of the purchase. A
 * total is explained when, without the one-offs the digest leads with in its
 * category, it is no higher than its median; a total still unusual without
 * them is a finding of its own and stays. Returns the explained anomalies'
 * ids.
 */
export function explainedByOneOffs(
  anomalies: { id: string; payload: AnomalyPayload }[],
  promoted: ReadonlySet<string>,
): Set<string> {
  const oneOffs = new Map<string, number>();
  for (const { payload: p } of anomalies) {
    const key = anomalyDedupeKey(p);
    if (p.kind === 'TRANSACTION' && p.categoryId !== null && key !== null && promoted.has(key)) {
      oneOffs.set(p.categoryId, (oneOffs.get(p.categoryId) ?? 0) + p.amount);
    }
  }
  return new Set(
    anomalies
      .filter(({ payload: p }) => {
        const promotedHere = p.categoryId === null ? undefined : oneOffs.get(p.categoryId);
        return p.kind === 'CATEGORY_TOTAL' && promotedHere !== undefined && p.amount - promotedHere <= p.typicalAmount;
      })
      .map(({ id }) => id),
  );
}

/** /insights reads monthly periods, so a period is a month. */
const PERIODS_PER_YEAR = 12;

const CADENCE_PER_YEAR: Record<RecurringCadence, number> = {
  WEEKLY: 52,
  BIWEEKLY: 26,
  MONTHLY: 12,
  QUARTERLY: 4,
  YEARLY: 1,
};

/**
 * Below this a finding cannot change a decision, so it is noise however
 * unusual it is. Deliberately LOW: the anomaly pass learned that a $100 floor
 * discarded a $95 annual card fee and a $186.6 advisory fee, both of which were
 * worth seeing.
 */
const MIN_STAKE = 60;

/** Hard cap, as a rule and not a default — `maxPerBaseline: 1` is the precedent. */
const MAX_ITEMS = 4;

/** A category needs this many prior periods with actual spending to have a baseline. */
const MIN_CATEGORY_SAMPLES = 2;

/**
 * Past periods a category's drift is measured against: its most recent
 * twelve with spending. A median over ALL history flagged anything that grows
 * with prices or pay as drifting every month of the year after it grew: on
 * eleven years of history, rent raised each January read "Rent & Housing
 * $1,850, against $1,600 in comparable months", and utilities did the same on
 * eight years of real data. A year is long enough to hold a bounce, short
 * enough that last year's prices are the comparison.
 */
const DRIFT_BASELINE_PERIODS = 12;

/**
 * A category's rise is news only when it is material BOTH ways: at least this
 * many dollars over its baseline in the month AND at least this share of the
 * baseline. MIN_STAKE alone annualises, so a rent category up $6.50 on a
 * large baseline read as ~$78/yr of drift and was flagged; a dollar floor
 * alone would flag a large category's ordinary wobble, a share alone a small
 * category's pocket change.
 */
export const DRIFT_MIN_DELTA = 25;
export const DRIFT_MIN_SHARE = 0.1;

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

function keyOf(c: { categoryId: string | null; categoryName: string | null }): string {
  return c.categoryId ?? `name:${c.categoryName ?? 'uncategorized'}`;
}

export function computeDigest(input: {
  spending: SpendingByCategoryPayload | null;
  /** Comparable prior periods only — the caller applies the coverage gate. */
  /** Comparable prior periods, OLDEST first: drift measures against the most recent of them. */
  priorSpending: SpendingByCategoryPayload[];
  recurring: RecurringChargePayload[];
  anomalies: AnomalyPayload[];
  /** Occurrences at which the detector first recognises a charge. */
  minOccurrences: number;
}): DigestItem[] {
  const { spending, priorSpending, recurring, anomalies, minOccurrences } = input;
  const items: DigestItem[] = [];

  // --- Categories drifting up against their own comparable history ----------
  // A median across several periods rather than last month's figure: a two-point
  // delta cannot tell a category rising four months running from one that
  // bounced once, and it is the difference that decides whether this repeats.
  if (spending !== null) {
    const history = new Map<string, number[]>();
    for (const prior of priorSpending) {
      for (const c of prior.categories) {
        // Only periods where the category actually had spending, the same rule
        // the anomaly baselines use — counting empty periods as $0 drags the
        // median toward zero for anything that started part-way through.
        if (c.spending <= 0) continue;
        const k = keyOf(c);
        history.set(k, [...(history.get(k) ?? []), c.spending]);
      }
    }

    // What this period's one-offs contribute to each category. A single big
    // purchase lifts its category's total too, and measured on the total it
    // read as a TREND — "Shopping $1,249, ~$13,821/yr if it holds" beside the
    // one-off that already reported the same purchase at face value. So drift
    // is measured on what is left once the one-offs are taken out: a category
    // whose rise the one-off explains is not drifting, and one that rose
    // beyond it is scored only on the part that could repeat.
    const oneOffByCategory = new Map<string, number>();
    for (const a of anomalies) {
      if (a.kind !== 'TRANSACTION' || a.categoryId === null) continue;
      oneOffByCategory.set(a.categoryId, (oneOffByCategory.get(a.categoryId) ?? 0) + a.amount);
    }

    for (const c of spending.categories) {
      if (c.spending <= 0) continue;
      // A review backlog is not a spending trend: "P2P unreviewed is up"
      // says only that fewer payments have been confirmed yet.
      if (c.categoryId === P2P_UNREVIEWED_ID) continue;
      const past = (history.get(keyOf(c)) ?? []).slice(-DRIFT_BASELINE_PERIODS);
      if (past.length < MIN_CATEGORY_SAMPLES) continue;
      const baseline = median(past);
      const oneOffs = c.categoryId === null ? 0 : (oneOffByCategory.get(c.categoryId) ?? 0);
      const delta = c.spending - oneOffs - baseline;
      // Increases only. A category falling is good news and does not need
      // attention; /trends already shows it either way.
      if (delta <= 0) continue;
      if (delta < DRIFT_MIN_DELTA || delta < baseline * DRIFT_MIN_SHARE) continue;
      items.push({
        kind: 'CATEGORY_DRIFT',
        subject: c.categoryName ?? 'Uncategorized',
        amount: round2(c.spending),
        baseline: round2(baseline),
        stake: round2(delta * PERIODS_PER_YEAR),
        dedupeKey: `cat:${keyOf(c)}`,
      });
    }
  }

  // --- Subscriptions that changed price, or just appeared ------------------
  for (const r of recurring) {
    const perYear = CADENCE_PER_YEAR[r.cadence];
    if (r.priceIncreased && r.previousAverageAmount !== null) {
      const delta = r.lastAmount - r.previousAverageAmount;
      if (delta > 0) {
        items.push({
          kind: 'PRICE_RISE',
          subject: r.merchant,
          amount: round2(r.lastAmount),
          baseline: round2(r.previousAverageAmount),
          stake: round2(delta * perYear),
          dedupeKey: null,
        });
      }
    } else if (r.occurrences <= minOccurrences) {
      // Only just enough charges to be recognised, so this is the first time
      // the app could have told you about it. The whole cost is at stake,
      // because the commitment itself is the news.
      items.push({
        kind: 'NEW_COMMITMENT',
        subject: r.merchant,
        amount: round2(priceNow(r)),
        baseline: null,
        stake: round2(priceNow(r) * perYear),
        dedupeKey: null,
      });
    }
  }

  // --- One-offs big enough to outweigh a small recurring change ------------
  // Scored at face value, never annualised. CATEGORY_TOTAL anomalies are left
  // out: category movement is already covered above, and better, against a
  // median of comparable periods rather than of all history.
  for (const a of anomalies) {
    if (a.kind !== 'TRANSACTION') continue;
    items.push({
      kind: 'ONE_OFF',
      subject: a.description ?? a.categoryName ?? 'Transaction',
      amount: round2(a.amount),
      baseline: round2(a.typicalAmount),
      stake: round2(a.amount),
      dedupeKey: anomalyDedupeKey(a),
      rank: {
        percentileOfHistory: a.percentileOfHistory,
        of: `your ${a.categoryName ?? 'spending here'}`,
      },
    });
  }

  return items
    .filter((i) => i.stake >= MIN_STAKE)
    .sort((a, b) => b.stake - a.stake || b.amount - a.amount)
    .slice(0, MAX_ITEMS);
}
