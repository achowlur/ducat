/**
 * Overview answers WHERE THINGS STAND: what you hold, what it adds up to, and
 * what needs review. Trajectory — what changed, what it costs forward, what is
 * about to be charged — belongs to /insights, which now has a digest, a pace
 * call and a commitments panel built for exactly that.
 *
 * This page used to carry both. Its "signals" column and its subscriptions
 * block were the same findings the digest ranks, rendered a second way and
 * uncapped, so the two tabs answered one question twice and disagreed on
 * emphasis. The full recurring roster and its annualised total live on
 * /insights now; nothing was dropped.
 */
import { isoDate, localToday } from "./format";
import { endedCashEntries } from "./cashHistory";
import {
  ACCOUNT_NAMES_KEY,
  HIDDEN_ON_OVERVIEW_KEY,
  parseAccountNames,
  parseHiddenOnOverview,
  withAccountLabels,
  withHiddenLabel,
} from "../accountDisplay";
import type { DetectedCharge } from "../health/detectedSubscriptions";
import type { NetWorthGrowthPayload, SpendingByCategoryPayload } from "../../types/contracts";
import { growthBetween } from "./netWorthGrowth";
import { isP2P } from "../p2p";
import { prisma } from "../prisma";
import { DEFAULT_HEALTH_OPTIONS, getProviderHealth, pollsForBalances, withHiddenAccounts } from "../health/health";
import { pendingPackRules } from "../sync/rulePack";
import type { ProviderHealth } from "../health/types";
import {
  computeRunway,
  cashIdsOn,
  countsAsCash,
  readCashEntries,
  summariseBalances,
  type BalanceSummary,
  type Runway,
} from "./liquidity";
import { monthKeyBack, periodKey } from "../insights/periods";
import { recentMonths, type RecentMonths } from "../insights/recentMonths";
import { accountCoverageFrom, firstRecords } from "./coverage";
import { monthLabel, shortLocalDay } from "./format";
import { buildMonthRecap, recapPeriod, type MonthRecap } from "./monthRecap";
import { monthlyRows, ofType } from "./insightRows";
import { OVERVIEW_SLICING, spendingBreakdown, type DonutSliceData } from "./spendingBreakdown";
import { parseGoals, SAVINGS_GOALS_KEY, shownGoals } from "../insights/goals";
import { goalInputs, netWorthGoalFrom, savingsGoalsFrom } from "./goalInputs";
import { NET_WORTH_GOAL_KEY, parseNetWorthGoal } from "./netWorthGoal";
import { NEW_PAY_KEY, parseNewPay } from "./payLevel";
import { parseDecisions, RECURRING_DECISIONS_KEY } from "./recurringDecisions";
import { recurringAlertsFor } from "./recurringAlerts";
import { staleAction } from "./staleAction";
import { nextAction, nudgeCandidates, NUDGES_DONE_KEY, parseDone, type DoneEntry, type NextAction, type Nudge } from "./nextAction";

export interface AccountRow {
  id: string;
  name: string;
  institution: string;
  type: string;
  connectorType: string;
  balance: number;
  snapshotBacked: boolean;
  snapshotDate: string | null;
  /**
   * How far behind this balance already was when we LAST SYNCED — not how long
   * ago that was. Measured against the sync rather than against now because
   * the two failures are different and only one belongs on a row: if nothing
   * has synced for a week every balance is a week old, which is the sync's
   * problem and the header already says so. What a row can say that the header
   * cannot is "the sync ran and this account did not move", which is exactly
   * how Chase looked while its connection was frozen — fresh everywhere else,
   * four days behind here.
   *
   * Shown from `STALE_DISPLAY_DAYS` up; that is a LEGIBILITY threshold, not a
   * health one. The alarm stays with health's tuned `staleBalanceDays`.
   */
  balanceLagDays: number;
  /** Health has flagged this balance as stale — the tuned threshold, not the display one. */
  stale: boolean;
  /** True when this balance is counted as spendable cash. */
  isCash: boolean;
  /** The day the balance is as of: what Mark done waits on (nextAction.ts). */
  balanceDate: Date;
  /** Left out of the account table by the reader's choice on /accounts; still in every total. */
  hidden: boolean;
}

/** Below this the lag is not worth printing; see AccountRow.balanceLagDays. */
export const STALE_DISPLAY_DAYS = 2;

/**
 * The latest COMPLETE month's NET_WORTH_GROWTH figures, carried as labeled
 * context under the live headline — never as the headline itself. Two instants
 * presented as one state was the bug: a July insight figure rendered above
 * today's balances, and the two drifted apart all month.
 */
export interface MonthContext {
  period: string; // "2026-07"
  /** "July 2026" — the label every context line must carry. */
  label: string;
  /** "July" — for prose that names the month mid-sentence. */
  monthName: string;
  growthRate: number | null;
  marketGains: number | null;
  /**
   * What moved the month, as /trends splits it (growthBetween, the month before
   * as the base): markets, saved, accounts joining, adding up to the net
   * change. Null with no month before it on record.
   */
  growth: { markets: number; saved: number; joined: number; net: number } | null;
  /** Accounts whose balance in THAT month's net worth was estimated (carried or reconstructed). */
  estimatedCount: number;
  /** Accounts THAT month's net worth leaves out, for having no value then. */
  leftOutCount: number;
}

export interface OverviewData {
  /**
   * The signed sum of current account balances — the sign convention's own
   * definition of net worth (CREDIT/LOAN negative), read live. No month label
   * belongs on it: it is an instant, not a period.
   */
  liveNetWorth: number;
  /** Null when no complete month has a NET_WORTH_GROWTH row — the live headline stands alone. */
  monthContext: MonthContext | null;
  /** The month being lived in ("2026-08") — the spending block's month. */
  currentPeriod: string;
  currentPeriodLabel: string; // "August 2026"
  accounts: AccountRow[];
  /** Donut for the lived-in month; null when it has no spending row or nothing drawable. */
  donut: { slices: DonutSliceData[]; total: number } | null;
  /**
   * Net totalSpending for the lived-in month (single source:
   * spendingBreakdown). Null means NO row yet — "nothing recorded", which is
   * a different claim from a $0.00 month.
   */
  spendingTotal: number | null;
  /** The latest complete month with a spending row — the quiet link out of an empty month. */
  priorSpending: { period: string; monthName: string; total: number } | null;
  /** Held, invested and owed, so the balance table does not have to be added up by eye. */
  balances: BalanceSummary;
  /** Months of cash at recent spending; null when the evidence refuses. */
  runway: Runway | null;
  /** The complete months the runway averages, and which were left out or lean short (insights/recentMonths.ts). */
  runwayWindow: RecentMonths;
  /**
   * False when a month in the window was stored before the everyday series
   * existed, so the runway divides by its total spending, travel and one-offs
   * in; the next sync regenerates every row with it.
   */
  runwayEveryday: boolean;
  /** How many months the runway's travel and one-offs are averaged over (up to LUMPY_MONTHS). */
  runwayLumpyMonths: number;
  health: ProviderHealth[];
  lastSyncAt: Date | null;
  /**
   * Non-transfer transactions with no category and no reimbursement link,
   * P2P payments excepted (p2pToConfirmCount).
   * The single loudest signal on launch: spending analytics are incomplete
   * until this is zero.
   */
  uncategorizedCount: number;
  /**
   * P2P payments awaiting confirmation, counted apart from uncategorizedCount
   * (which excludes them): they never categorize on their own, so this is a
   * queue to work rather than a backlog that rules might clear.
   */
  p2pToConfirmCount: number;
  /**
   * Pack rules the shipped code defines that this database does not have. A
   * pack change arrives with `git pull` and reaches the data through nothing,
   * so without surfacing this an instance runs old categorization rules and
   * nothing anywhere says so.
   */
  pendingPackRules: number;
  /** "Do this next": the lead, the two after it, and how many wait on newer data. */
  nextAction: NextAction;
  /** Every candidate today, unranked, and what Mark done recorded: the action checks a click against them. */
  nudges: Nudge[];
  nudgesDone: DoneEntry[];
  /** The month that just closed, on days 1 to 7 of a month only (ui/monthRecap.ts); null otherwise. */
  recap: MonthRecap | null;
}

const TYPE_ORDER: Record<string, number> = { DEPOSITORY: 0, INVESTMENT: 1, CREDIT: 2, LOAN: 3 };

/**
 * Months of insight rows Overview reads: the runway takes the middle of six
 * complete months and spreads travel and one-offs over twelve (LUMPY_MONTHS),
 * and the context line wants the latest complete one: twelve complete months
 * and the one being lived in.
 */
const OVERVIEW_MONTHS_BACK = 13;
/** Months travel and one-off purchases are averaged over for the runway: a year, so a yearly trip counts once. */
export const LUMPY_MONTHS = 12;

/**
 * Months of net worth and cash-flow rows "Do this next" reads for the goals:
 * the keeping-up check compares the deposit (the middle of three month-ends)
 * with the same a year earlier, fifteen complete months, and the pace window
 * is six. Two years leaves room for a gap. One row a month of each type.
 */
const GOAL_MONTHS_BACK = 24;

export async function getOverviewData(clock: Date = new Date()): Promise<OverviewData> {
  // The day the reader is on, in the display zone (format.ts localToday).
  const now = localToday(clock);
  // ONE `now` for the whole page: the rows read, the spending block's month,
  // the runway's complete-month cut and the context's "complete" boundary must
  // agree on which month is being lived in, or a render straddling UTC
  // midnight puts different months on one screen.
  // Everything this page needs, read once and in parallel. It used to issue
  // its queries one after another — four of them full scans of the Insight
  // table, with RECURRING_CHARGE fetched twice over.
  const [
    insightRows,
    feedAccountRows,
    snapshots,
    uncategorizedRows,
    lastOk,
    rawHealth,
    cashEntries,
    packDrift,
    firsts,
    settingRows,
    recapReads,
  ] = await Promise.all([
      // Only the two types this page draws, over the months it draws: the
      // table holds every type for every month of the history, and the
      // anomalies and recurring charges among them are the bulk of it.
      // "Do this next" adds the goals' months of net worth and cash flow and
      // this month's recurring charges, in the same statement.
      prisma.insight.findMany({
        where: {
          OR: [
            { type: "SPENDING_BY_CATEGORY", period: { gte: monthKeyBack(now, OVERVIEW_MONTHS_BACK) } },
            { type: { in: ["NET_WORTH_GROWTH", "CASH_FLOW_TREND"] }, period: { gte: monthKeyBack(now, GOAL_MONTHS_BACK) } },
            { type: "RECURRING_CHARGE", period: periodKey(now, "MONTH") },
          ],
        },
      }),
      prisma.account.findMany(),
      prisma.balanceSnapshot.groupBy({ by: ["accountId"], _max: { date: true } }),
      // Two narrow columns rather than a COUNT: the P2P split is a regex SQL
      // cannot express, and the set is small by construction — the same
      // round trip, not a second one.
      prisma.transaction.findMany({
        where: { categoryId: null, flow: { not: "TRANSFER" }, reimbursesId: null },
        select: { normalizedMerchant: true, description: true, importedAt: true },
      }),
      prisma.syncLog.findFirst({ where: { ok: true }, orderBy: { finishedAt: "desc" } }),
      // Overview reads only per-account staleness from this — 'accounts'
      // skips the FRED card's Setting read, a round trip it never renders.
      getProviderHealth(prisma, { ...DEFAULT_HEALTH_OPTIONS, scope: "accounts" }),
      readCashEntries(prisma),
      pendingPackRules(prisma),
      // Where each account's records begin, for which months the runway can
      // average: joins the concurrent group, no round trip of its own.
      firstRecords(),
      // Everything "Do this next" reads from Settings in ONE statement.
      prisma.setting.findMany({
        where: {
          key: {
            in: [
              SAVINGS_GOALS_KEY,
              NET_WORTH_GOAL_KEY,
              NEW_PAY_KEY,
              RECURRING_DECISIONS_KEY,
              NUDGES_DONE_KEY,
              ACCOUNT_NAMES_KEY,
              HIDDEN_ON_OVERVIEW_KEY,
            ],
          },
        },
      }),
      // The recap's own read, only on the days it speaks, INSIDE this group
      // so it costs no round trip of its own: every month's cash flow (the pay
      // the goal's pace is projected from). Its goal settings come from the
      // Settings read above.
      recapPeriod(now) === null ? Promise.resolve(null) : prisma.insight.findMany({ where: { type: "CASH_FLOW_TREND" } }),
    ]);

  // Printed names and the reader's hidden rows (accountDisplay.ts), from the Settings read above.
  const settingAt = (key: string) => settingRows.find((r) => r.key === key)?.value ?? null;
  // Cash as of today, and what counted as cash until a day now past (cashHistory.ts).
  const cashAccountIds = cashIdsOn(cashEntries, isoDate(now));
  const cashEnded = endedCashEntries(cashEntries, isoDate(now));
  const accountRows = withAccountLabels(feedAccountRows, parseAccountNames(settingAt(ACCOUNT_NAMES_KEY)));
  // What the goals and "Do this next" name: a hidden account under the shared label (accountDisplay.ts).
  const goalAccountRows = withHiddenLabel(accountRows, parseHiddenOnOverview(settingAt(HIDDEN_ON_OVERVIEW_KEY)));
  const hiddenIds = parseHiddenOnOverview(settingAt(HIDDEN_ON_OVERVIEW_KEY));
  // The SimpleFIN strip quotes health's reasons: a hidden account's under the shared label.
  const health = withHiddenAccounts(rawHealth, hiddenIds);
  const p2pRows = uncategorizedRows.filter(isP2P);
  const p2pToConfirmCount = p2pRows.length;
  const uncategorizedCount = uncategorizedRows.length - p2pToConfirmCount;

  const monthly = monthlyRows(insightRows);
  // UTC via periodKey, like every period bound in the app.
  const currentPeriod = periodKey(now, "MONTH");
  // ofType is oldest-first, the order charts plot in. This page reads the
  // latest COMPLETE month for context, so it takes from the end rather than
  // flipping the shared default out from under Trends. Strictly before the
  // lived-in month: a partial month's growth figure drifts all month, and the
  // context's job is to be a settled fact under a live headline.
  const netWorthAll = ofType<NetWorthGrowthPayload>(monthly, "NET_WORTH_GROWTH").filter(
    (r) => r.period < currentPeriod,
  );
  const latestComplete = netWorthAll[netWorthAll.length - 1] ?? null;
  const snapshotByAccount = new Map(snapshots.map((s) => [s.accountId, s._max.date]));
  // Health already decided which balances are stale, on its own tuned bar.
  // Re-deriving it here would be a second threshold to keep in step.
  const staleIds = new Set(health.flatMap((h) => h.staleAccounts.map((s) => s.accountId)));
  const syncedAt = lastOk?.finishedAt?.getTime() ?? null;
  const accounts: AccountRow[] = accountRows
    .map((a) => {
      const snapDate = snapshotByAccount.get(a.id) ?? null;
      const balance = Number(a.balance);
      return {
        id: a.id,
        name: a.name,
        institution: a.institution,
        type: a.type,
        connectorType: a.connectorType,
        balance,
        snapshotBacked: snapDate !== null,
        snapshotDate: snapDate === null ? null : shortLocalDay(snapDate),
        // No sync keeps a statement-only balance current, so it is never behind one.
        balanceLagDays:
          syncedAt === null || !pollsForBalances(a.connectorType)
            ? 0
            : Math.max(0, Math.floor((syncedAt - a.balanceDate.getTime()) / 86_400_000)),
        stale: staleIds.has(a.id),
        isCash: countsAsCash({ id: a.id, type: a.type, balance }, cashAccountIds),
        balanceDate: a.balanceDate,
        hidden: hiddenIds.has(a.id),
      };
    })
    .sort((a, b) => (TYPE_ORDER[a.type] ?? 9) - (TYPE_ORDER[b.type] ?? 9) || b.balance - a.balance);

  const balances = summariseBalances(accounts, cashAccountIds);
  // The headline: the plain sum of the signed balances the table below prints.
  // Live by definition — no insight row stands between the accounts and their
  // own total, so the figure cannot lag a sync the way the old (latest
  // NET_WORTH_GROWTH row) headline did.
  const liveNetWorth = accounts.reduce((sum, a) => sum + a.balance, 0);
  // Complete months only, and the app's OWN spending figure — the same
  // totalSpending /trends and /insights print, so no third definition appears.
  const spendingSeries = ofType<SpendingByCategoryPayload>(monthly, "SPENDING_BY_CATEGORY");
  // Comparable months only: a month from before a card's records began holds
  // none of its spending, and averaged in it makes the cash last longer.
  const runwayWindow = recentMonths(
    spendingSeries.filter((s) => s.period < currentPeriod).map((s) => s.period),
    accountCoverageFrom(accountRows, firsts).map((a) => a.firstTransaction),
  );
  // Cash AFTER the cards, which it pays, at a typical month's EVERYDAY
  // spending: a trip or a one-off purchase is not a month's burn.
  const runwayMonths = spendingSeries.filter((s) => runwayWindow.used.includes(s.period));
  const runwayEveryday = runwayMonths.every((s) => (s.payload.everydayAfterDay?.length ?? 0) > 0);
  // Travel and one-off purchases are still spending, only in bulk: spread
  // over the last LUMPY_MONTHS comparable months and added back, never
  // dropped. Each month's share is what its total holds beyond its everyday
  // spending, from the same payload, so no second definition appears.
  const lumpyWindow = recentMonths(
    spendingSeries.filter((s) => s.period < currentPeriod).map((s) => s.period),
    accountCoverageFrom(accountRows, firsts).map((a) => a.firstTransaction),
    LUMPY_MONTHS,
  );
  const lumpyMonths = spendingSeries.filter(
    (s) => lumpyWindow.used.includes(s.period) && (s.payload.everydayAfterDay?.length ?? 0) > 0,
  );
  const lumpy =
    runwayEveryday && lumpyMonths.length > 0
      ? lumpyMonths.reduce((sum, s) => sum + Math.max(0, s.payload.totalSpending - s.payload.everydayAfterDay![0]), 0) /
        lumpyMonths.length
      : 0;
  const runway = computeRunway(
    balances.cash + balances.cards,
    runwayMonths.map((s) => (runwayEveryday ? s.payload.everydayAfterDay![0] : s.payload.totalSpending)),
    lumpy,
  );

  // The spending block shows the month being LIVED IN — never a past month
  // under a "this month" caption. Both figures go through spendingBreakdown,
  // the single source of every printed total, so no second summation appears.
  const currentSpending = spendingSeries.find((s) => s.period === currentPeriod) ?? null;
  const breakdown = currentSpending === null ? null : spendingBreakdown(currentSpending.payload, OVERVIEW_SLICING);
  const priorRows = spendingSeries.filter((s) => s.period < currentPeriod);
  const priorRow = priorRows[priorRows.length - 1] ?? null;
  const currentYear = currentPeriod.slice(0, 4);

  const settingValue = (key: string) => settingRows.find((r) => r.key === key)?.value ?? null;
  const recap =
    recapReads === null
      ? null
      : buildMonthRecap({
          now,
          rows: [...monthly, ...monthlyRows(recapReads)],
          accounts: accounts.map((a) => ({ id: a.id, name: a.name, type: a.type, balance: a.balance })),
          cashAccountIds: new Set(accounts.filter((a) => a.isCash).map((a) => a.id)),
          cashEnded,
          firstRecords: accountCoverageFrom(accountRows, firsts).map((a) => a.firstTransaction),
          settings: {
            netWorthGoal: settingValue(NET_WORTH_GOAL_KEY),
            savingsGoals: settingValue(SAVINGS_GOALS_KEY),
            newPay: settingValue(NEW_PAY_KEY),
          },
        });

  const contextLabel = latestComplete === null ? null : monthLabel(latestComplete.period);

  // "Do this next": each candidate from the code its own page runs, over rows
  // this page already read (goalInputs, recurringAlertsFor, staleAction).
  const inputs = goalInputs({
    monthly,
    period: currentPeriod,
    accounts: goalAccountRows,
    cashIds: cashAccountIds,
    cashEnded,
    firstTransactions: accountCoverageFrom(accountRows, firsts).map((a) => a.firstTransaction),
    newPay: parseNewPay(settingValue(NEW_PAY_KEY)),
  });
  const declaredGoals = shownGoals(parseGoals(settingValue(SAVINGS_GOALS_KEY)));
  const declaredNetWorthGoal = parseNetWorthGoal(settingValue(NET_WORTH_GOAL_KEY));
  const decisions = parseDecisions(settingValue(RECURRING_DECISIONS_KEY));
  const alerts = recurringAlertsFor(
    monthly
      .filter((r) => r.type === "RECURRING_CHARGE" && r.period === currentPeriod && !r.dismissed)
      .map((r) => r.payload as unknown as DetectedCharge),
    decisions,
    now,
    now,
  );
  const newestImport = (rows: { importedAt: Date }[]) =>
    rows.reduce<Date | null>((top, t) => (top === null || t.importedAt > top ? t.importedAt : top), null);
  const savingsGoals = declaredGoals.length === 0 ? [] : savingsGoalsFrom(inputs, declaredGoals, goalAccountRows, now);
  const netWorthGoal = declaredNetWorthGoal === null ? null : netWorthGoalFrom(inputs, declaredNetWorthGoal, goalAccountRows);
  const nudges = nudgeCandidates({
    recurring: [...alerts.shown, ...alerts.folded],
    savingsGoals,
    netWorthGoal,
    // A hidden account is named nowhere outside /accounts, a stale warning included.
    stale: staleAction(
      accounts.filter((a) => !a.hidden).map((a) => ({
        name: a.name,
        connectorType: a.connectorType,
        balanceLagDays: a.balanceLagDays,
        behind: a.stale || a.balanceLagDays >= STALE_DISPLAY_DAYS,
      })),
    ),
    uncategorized: {
      count: uncategorizedCount,
      newestImport: newestImport(uncategorizedRows.filter((t) => !isP2P(t))),
    },
    p2p: { count: p2pToConfirmCount, newestImport: newestImport(p2pRows) },
    accounts: accounts.map((a) => ({ id: a.id, name: a.name, balanceDate: a.balanceDate })),
    fundIds: (g) => (g.goal.cash === true ? inputs.cashFundIds : g.goal.accountIds),
  });
  const nudgesDone = parseDone(settingValue(NUDGES_DONE_KEY));
  const next = nextAction(nudges, nudgesDone);

  return {
    liveNetWorth,
    monthContext:
      latestComplete === null || contextLabel === null
        ? null
        : {
            period: latestComplete.period,
            label: contextLabel,
            monthName: contextLabel.split(" ")[0],
            growthRate: latestComplete.payload.growthRate,
            marketGains: latestComplete.payload.marketGains,
            growth: (() => {
              const points = inputs.netWorthMonths;
              const last = points.findIndex((p) => p.period === latestComplete.period);
              if (last < 1) return null;
              const g = growthBetween(points, last - 1, last);
              return { markets: g.markets, saved: g.saved, joined: g.joined, net: g.change };
            })(),
            estimatedCount: latestComplete.payload.estimatedAccountIds.length,
            leftOutCount: latestComplete.payload.excludedAccountIds?.length ?? 0,
          },
    currentPeriod,
    currentPeriodLabel: monthLabel(currentPeriod),
    accounts,
    donut: breakdown?.donut ?? null,
    spendingTotal: breakdown === null ? null : breakdown.total,
    priorSpending:
      priorRow === null
        ? null
        : {
            period: priorRow.period,
            // Name alone within the lived-in year; a link into another year
            // carries it, or "December" under an August header would read as
            // four months ago.
            monthName:
              priorRow.period.slice(0, 4) === currentYear
                ? monthLabel(priorRow.period).split(" ")[0]
                : monthLabel(priorRow.period),
            total: spendingBreakdown(priorRow.payload).total,
          },
    balances,
    runway,
    runwayWindow,
    runwayEveryday,
    runwayLumpyMonths: lumpyMonths.length,
    health,
    lastSyncAt: lastOk?.finishedAt ?? null,
    uncategorizedCount,
    p2pToConfirmCount,
    pendingPackRules: packDrift,
    nextAction: next,
    nudges,
    nudgesDone,
    recap,
  };
}
