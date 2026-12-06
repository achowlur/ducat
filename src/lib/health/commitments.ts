import type { RecurringCadence } from '../../types/contracts';
import { costNow } from '../insights/recurring';
import { round2 } from '../insights/stats';
import { isActive, missedCharge, nextDueDate, type DetectedSubscription } from './detectedSubscriptions';
import { matchesSubscription } from './subscriptions';
import type { SubscriptionStatus } from './types';

/**
 * What is already spoken for: the recurring charges due in the next N days.
 *
 * The one forward-looking number the app can state with almost no assumption —
 * the cadence and the amount are both observed, so this projects nothing about
 * behaviour, only that a biller which has charged monthly three times will
 * charge again. That is why it is the first projection built: it is where the
 * conventions for how a forecast is worded and when it refuses get set, and it
 * is the hardest one to get wrong.
 *
 * The date arithmetic is `projectNextPayment`, deliberately, because it already
 * carries two fixes this would otherwise have to rediscover: clamping to a
 * short month (`Date.UTC` normalises "Feb 31" into March) and stepping from the
 * ORIGIN so a clamp never walks the billing day backwards.
 */

export interface Commitment {
  merchant: string;
  cadence: RecurringCadence;
  /** What the next charge is expected to cost. */
  amount: number;
  /** Projected charge date, UTC-pinned like every other date in the app. */
  dueDate: Date;
  /** Whole days from `now`; 0 means today, or already due. */
  daysAway: number;
  /** Due before today and not posted yet, still inside the posting grace (nextDueDate). */
  overdue: boolean;
  /**
   * The price rose recently against the price run before it (insights/
   * recurring.ts, priceRuns); `amount` is today's price either way.
   */
  priceIncreased: boolean;
  /**
   * DETECTED means the analyzer inferred the cadence and the amount from real
   * charges. REGISTERED means the operator declared them by hand, which the
   * panel's blurb about "both observed" does not cover — so the two are told
   * apart here rather than silently blended.
   */
  source: 'DETECTED' | 'REGISTERED';
}

export interface UpcomingCommitments {
  items: Commitment[];
  /** Sum of `amount` across `items`. */
  total: number;
  windowDays: number;
}

const DAY_MS = 86_400_000;

/** Midnight UTC, so "days away" counts calendar days rather than hours elapsed. */
function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/**
 * Charges expected within `windowDays`, soonest first.
 *
 * Takes MERGED subscriptions: the same service reaches the detector under
 * several merchant strings ("verizon" and "verizon paymentrec urring …"), and
 * billing the window three times for one phone plan would be worse than
 * useless. Lapsed charges are excluded on the same rule the rest of the app
 * uses — a service cancelled last year is not a commitment — and so are
 * charges that MISSED their last billing date: the money this panel calls
 * spoken for is money a biller is still taking.
 *
 * `registered` is REQUIRED rather than defaulted, because forgetting it is not
 * a harmless omission: a subscription the operator declared by hand but which
 * the detector has never seen — too few charges, or a descriptor that shifts
 * every month — would be committed money that appears nowhere in the app. That
 * regression shipped for the length of one commit and is why the parameter
 * cannot be skipped.
 */
export function upcomingCommitments(
  subscriptions: DetectedSubscription[],
  registered: SubscriptionStatus[],
  now: Date,
  windowDays = 30,
  // Plans the operator marked cancelled (ui/recurringDecisions.ts): silenced
  // like a lapsed one, so a declared twin cannot bill the window in their place.
  stopped: (sub: DetectedSubscription) => boolean = () => false,
): UpcomingCommitments {
  const today = startOfUtcDay(now);
  const horizon = today.getTime() + windowDays * DAY_MS;
  const daysAway = (d: Date) =>
    Math.max(0, Math.round((startOfUtcDay(d).getTime() - today.getTime()) / DAY_MS));

  const items: Commitment[] = [];
  // Detected charges the detector has stopped expecting: lapsed, or past a
  // missed billing date. Kept so a declared subscription for the same service
  // cannot bill the window in their place (below).
  const silenced: DetectedSubscription[] = [];
  for (const sub of subscriptions) {
    if (!isActive(sub, now) || missedCharge(sub, now) !== null || stopped(sub)) {
      silenced.push(sub);
      continue;
    }

    const last = new Date(`${sub.lastDate}T12:00:00Z`);
    if (Number.isNaN(last.getTime())) continue;

    // Anchored on the last real charge, stepped to the billing date it is
    // waiting on: one gone by within the posting grace and not yet posted is
    // still due (and still in the window); one older than that projects the
    // FOLLOWING cycle rather than a date long past.
    const dueDate = nextDueDate(last, sub.cadence, now);
    if (dueDate.getTime() > horizon) continue;

    items.push({
      merchant: sub.merchant,
      cadence: sub.cadence,
      // What it bills now, never the median of its history: the next charge
      // is today's price, not the average of the old ones. A shared plan's is
      // the operator's share: the others pay theirs back.
      amount: round2(costNow(sub)),
      dueDate,
      daysAway: daysAway(dueDate),
      overdue: startOfUtcDay(dueDate).getTime() < today.getTime(),
      priceIncreased: sub.priceIncreased,
      source: 'DETECTED',
    });
  }

  // Declared subscriptions the detector has NOT already covered. Folded on the
  // subscription's own merchantPattern rather than on the two display names,
  // because those come from different places — one typed by hand ("Coursera"),
  // the other whatever the bank wrote ("coursera.org") — and no first-word fold
  // relates them. Detected wins the tie: its amount and cadence are observed,
  // where a registered one's are only asserted.
  const detectedMerchants = items.map((i) => i.merchant);
  for (const sub of registered) {
    if (!sub.enabled) continue;
    if (detectedMerchants.some((m) => matchesSubscription(sub.merchantPattern, m))) continue;
    // The detector stopped expecting this service, and the declared pattern
    // has found no charge newer than the one the detector last saw. Without
    // this a cancelled plan the operator had also registered came straight
    // back as committed the moment its detected twin went quiet. A NEWER
    // charge under the declared pattern means the bank changed the descriptor
    // and the service is still billing, so the declaration stands.
    const quiet = silenced.find((d) => matchesSubscription(sub.merchantPattern, d.merchant));
    if (quiet !== undefined && (sub.lastCharge === null || sub.lastCharge.date.getTime() <= new Date(`${quiet.lastDate}T23:59:59Z`).getTime())) continue;
    if (sub.nextPaymentDate.getTime() > horizon) continue;

    // Same rule as a detected rise: what you will pay next is the price it
    // actually charged, not the one on file.
    const drift = sub.priceDrift;
    const raised = drift !== null && drift.actual > drift.expected;
    items.push({
      merchant: sub.name,
      cadence: sub.cadence,
      amount: round2(raised && drift !== null ? drift.actual : sub.expectedAmount),
      dueDate: sub.nextPaymentDate,
      daysAway: daysAway(sub.nextPaymentDate),
      overdue: false,
      priceIncreased: raised,
      source: 'REGISTERED',
    });
  }

  items.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime() || b.amount - a.amount);
  return {
    items,
    total: round2(items.reduce((sum, i) => sum + i.amount, 0)),
    windowDays,
  };
}
