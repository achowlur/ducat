import type { CashEntry } from "./liquidity";

/**
 * An account the operator counted as cash UNTIL a day (liquidity.ts
 * CashEntry.until), seen month by month. Its cash moved out, to an account
 * that is cash by type, and what it still holds is invested: today it is an
 * investment account like any other, but the month-ends before that day held
 * cash, and a goal measuring how cash grew, what it earned and what was
 * invested must read them as cash.
 *
 * Every goal reads its months through account ids (NetWorthMonth.byAccount,
 * flowsByAccount, interestByAccount; CashFlowTrendPayload.earnedByAccount),
 * so those months carry the account under a SECOND id, its cash side
 * (formerCashId), and the readers count that id among the cash and the real
 * one among the invested, unchanged. A month whose END is on or before the
 * day moves everything; the month the day falls in keeps its month-end value
 * on the invested side (the cash had left by then) and moves its flows and
 * earnings to the cash side, since the rows up to the day were the cash's.
 * Rows after the day in that month are counted with the cash too: a month's
 * flows are one figure per account, and the day is chosen as the day the
 * cash LEFT, so in practice none follow it.
 */

export const formerCashId = (id: string): string => `${id}:cash`;

/** Entries that have ended by `today`: their accounts are invested now and cash in the months before. */
export function endedCashEntries(entries: readonly CashEntry[], today: string): (CashEntry & { until: string })[] {
  return entries.filter((e): e is CashEntry & { until: string } => e.until !== null && e.until < today);
}

/** The last day of a "YYYY-MM" period, or null for any other key. */
function monthEnd(period: string): string | null {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (m === null) return null;
  const last = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
  return `${period}-${String(last).padStart(2, "0")}`;
}

/** Which of a month's figures an ended entry moves to its cash side: all, flows only, or none. */
function sideOf(period: string, until: string): "all" | "flows" | "none" {
  const end = monthEnd(period);
  if (end === null) return "none";
  if (end <= until) return "all";
  return period === until.slice(0, 7) ? "flows" : "none";
}

function moveKey(record: Record<string, number> | null | undefined, id: string): Record<string, number> | null | undefined {
  if (record == null || !(id in record)) return record;
  const { [id]: value, ...rest } = record;
  return { ...rest, [formerCashId(id)]: value };
}

/** Net worth months with each ended entry's cash months under its cash side. */
export function withCashHistory<
  M extends {
    period: string;
    byAccount: Record<string, number> | null;
    flowsByAccount: Record<string, number> | null;
    interestByAccount?: Record<string, number> | null;
  },
>(months: readonly M[], ended: readonly (CashEntry & { until: string })[]): M[] {
  if (ended.length === 0) return [...months];
  return months.map((m) => {
    let next: M = m;
    for (const e of ended) {
      const side = sideOf(m.period, e.until);
      if (side === "none") continue;
      next = {
        ...next,
        byAccount: side === "all" ? (moveKey(next.byAccount, e.id) ?? null) : next.byAccount,
        flowsByAccount: moveKey(next.flowsByAccount, e.id) ?? null,
        interestByAccount: moveKey(next.interestByAccount, e.id),
      };
    }
    return next;
  });
}

/** Cash-flow months with each ended entry's earnings, in its cash months, under its cash side. */
export function withCashEarnings<R extends { period: string; payload: { earnedByAccount?: Record<string, number> } }>(
  rows: readonly R[],
  ended: readonly (CashEntry & { until: string })[],
): R[] {
  if (ended.length === 0) return [...rows];
  return rows.map((r) => {
    let earned = r.payload.earnedByAccount;
    for (const e of ended) {
      if (sideOf(r.period, e.until) !== "none") earned = moveKey(earned, e.id) ?? undefined;
    }
    return earned === r.payload.earnedByAccount ? r : { ...r, payload: { ...r.payload, earnedByAccount: earned } };
  });
}
