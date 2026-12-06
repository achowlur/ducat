import type { PrismaClient } from '../../generated/prisma/client';
import { pendingUsage, usageDay } from '../usage/meter';
import { readUsage, SIMPLEFIN_SYNC_NOW_CAP, TURSO_FREE, type UsageReading } from '../usage/limits';
import { ignoredFeedAccounts } from './combine';

/**
 * When the cron's CHECK runs fetch from the feed.
 *
 * The aggregator refreshes each institution about once every 24 hours, each at
 * its own time of day, and those times drift by minutes a day (evidence:
 * docs/conventions/sync-and-data-ops.md). One fixed sync hour therefore leaves
 * some bank's balance most of a day old, and the best hour moves within months.
 * So the cron fires every two hours (vercel.json) and each check asks: has an
 * institution's NEXT refresh come due since its last one, by its own last
 * stamp plus one cycle? Only then does it spend a feed request. The prediction
 * is each institution's own last balance-date, so it follows the drift with
 * nothing to re-tune.
 *
 * The NIGHTLY run (the `nightly` entry in vercel.json) is not decided here: it
 * syncs and regenerates every night as the single cron always did, never
 * capped, so a check that holds never costs the day its sync.
 */

/** How often the aggregator refreshes an institution. Measured median 23.9 to 24.0 hours. */
export const PUBLISH_CYCLE_MS = 24 * 3_600_000;
/** Past the predicted refresh before a check calls it due; the measured 90th percentile is about 24.4 hours. */
export const DUE_MARGIN_MS = 20 * 60_000;
/**
 * An institution silent for longer than this is not predicted at all: it is
 * the stale alert's to report (staleBalanceDays), and the nightly run still
 * asks for it, so a dead connection cannot keep every check fetching.
 */
export const PREDICT_WITHIN_MS = 4 * 86_400_000;
/** A refresh still missing after a fetch is asked for again only this much later. */
export const RETRY_AFTER_MS = 4 * 3_600_000;
/** Feed runs of any kind (Sync now included) after which no check fetches that UTC day. */
export const CHECK_FETCHES_PER_DAY = 6;
/** The most feed requests one sync costs (the account list, then a longer window). */
const REQUESTS_PER_SYNC = 2;
/**
 * Checks stop fetching once this month's Turso rows read or written reach this
 * share of the free plan, the demo reset's own threshold. The free plan is per
 * ACCOUNT and blocks every database on it at the limit; a check is an extra,
 * and the nightly run keeps the data current without it.
 */
export const CHECK_TURSO_SHARE = 0.25;

export interface FeedAccount {
  institution: string;
  balanceDate: Date;
}

export interface CheckInput {
  now: Date;
  accounts: FeedAccount[];
  /** When the feed was last asked, by any run (a failed one included). */
  lastFetchAt: Date | null;
  /** Feed runs logged since UTC midnight, Sync now's included. */
  fetchesToday: number;
  simplefinRequestsToday: number;
  usage: UsageReading | null;
}

export interface CheckDecision {
  fetch: boolean;
  /** For the cron's response, which Vercel's log keeps. Names no institution. */
  reason: string;
  /** How many institutions are due. */
  due: number;
}

/** Each institution's newest balance-date, those silent past PREDICT_WITHIN_MS left out. */
function latestByInstitution(accounts: FeedAccount[], now: Date): Map<string, number> {
  const latest = new Map<string, number>();
  for (const a of accounts) {
    const t = a.balanceDate.getTime();
    if (t > (latest.get(a.institution) ?? -Infinity)) latest.set(a.institution, t);
  }
  for (const [institution, t] of latest) {
    if (now.getTime() - t > PREDICT_WITHIN_MS) latest.delete(institution);
  }
  return latest;
}

export function tursoHold(usage: UsageReading | null): string | null {
  if (usage === null) return null;
  const checks: [string, number, number][] = [
    ['rows read', usage.monthly['turso.rowsRead'] ?? 0, TURSO_FREE.rowsRead],
    ['rows written', usage.monthly['turso.rowsWritten'] ?? 0, TURSO_FREE.rowsWritten],
  ];
  for (const [label, used, limit] of checks) {
    if (used >= limit * CHECK_TURSO_SHARE) {
      return `this month's Turso ${label} are past ${CHECK_TURSO_SHARE * 100}% of the free plan; checks hold and the nightly sync carries on`;
    }
  }
  return null;
}

export function checkDecision(input: CheckInput): CheckDecision {
  const { now } = input;
  const hold = tursoHold(input.usage);
  if (hold !== null) return { fetch: false, reason: hold, due: 0 };

  const dueAt = [...latestByInstitution(input.accounts, now).values()]
    .map((t) => t + PUBLISH_CYCLE_MS + DUE_MARGIN_MS)
    .filter((t) => t <= now.getTime());
  const due = dueAt.length;
  if (due === 0) return { fetch: false, reason: 'no institution is due a new balance yet', due };

  if (input.fetchesToday >= CHECK_FETCHES_PER_DAY) {
    return { fetch: false, reason: `${input.fetchesToday} feed runs today, the most a check adds to`, due };
  }
  if (input.simplefinRequestsToday + REQUESTS_PER_SYNC > SIMPLEFIN_SYNC_NOW_CAP) {
    return { fetch: false, reason: `${input.simplefinRequestsToday} feed requests today; checks stop where Sync now does`, due };
  }

  const last = input.lastFetchAt?.getTime() ?? null;
  if (last === null) return { fetch: true, reason: 'due, and the feed has never been asked', due };
  if (dueAt.some((t) => t > last)) return { fetch: true, reason: 'an institution came due since the feed was last asked', due };
  if (now.getTime() - last >= RETRY_AFTER_MS) return { fetch: true, reason: 'a due refresh was still missing; asking again', due };
  return { fetch: false, reason: 'a due refresh was missing at the last run; waiting before asking again', due };
}

/** What a check reads: a handful of rows, each statement on an index. */
export async function readCheckInput(prisma: PrismaClient, connectorType: string, now: Date): Promise<CheckInput> {
  const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const [accounts, ignored, last, fetchesToday, usage] = await Promise.all([
    prisma.account.findMany({
      where: { connectorType },
      select: { externalId: true, institution: true, balanceDate: true },
    }),
    ignoredFeedAccounts(prisma, connectorType),
    prisma.syncLog.findFirst({
      where: { connectorType },
      orderBy: { finishedAt: 'desc' },
      select: { finishedAt: true },
    }),
    prisma.syncLog.count({ where: { connectorType, finishedAt: { gte: midnight } } }),
    readUsage(prisma, now),
  ]);
  return {
    now,
    accounts: accounts.filter((a) => !ignored.has(a.externalId)),
    lastFetchAt: last?.finishedAt ?? null,
    fetchesToday,
    simplefinRequestsToday:
      (usage?.simplefinToday ?? 0) + (pendingUsage()[`${usageDay(now)}|simplefin.requests`] ?? 0),
    usage,
  };
}
