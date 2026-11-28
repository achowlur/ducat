import { describe, expect, it } from "vitest";
import { endedCashEntries, formerCashId, withCashEarnings, withCashHistory } from "./cashHistory";
import { goalInputs } from "./goalInputs";
import { cashIdsOn, parseCashEntries, serialiseCashEntries } from "./liquidity";
import type { InsightLike } from "./insightRows";

// An invented brokerage account counted as cash until its cash moved to a
// savings account on the 23rd of the month, the rest of it invested.
const MOVED = "brk";
const ended = [{ id: MOVED, until: "2026-03-23" }];

const month = (period: string, value: number, flow: number, interest: number) => ({
  period,
  value: 0,
  estimated: false,
  leftOut: [],
  marketGains: null,
  byAccount: { [MOVED]: value, chk: 100 },
  flowsByAccount: { [MOVED]: flow },
  interestByAccount: { [MOVED]: interest },
});

describe("stored cash entries", () => {
  it("reads plain ids and dated entries, and skips what is neither", () => {
    const entries = parseCashEntries(JSON.stringify(["a", { id: "b", until: "2026-03-23" }, { id: "c", until: "soon" }, 4, { until: "2026-01-01" }]));
    expect(entries).toEqual([
      { id: "a", until: null },
      { id: "b", until: "2026-03-23" },
      { id: "c", until: null },
    ]);
    expect(parseCashEntries("not json")).toEqual([]);
    expect(parseCashEntries(null)).toEqual([]);
  });

  it("writes back in the shape read: a plain id while it has no end", () => {
    const entries = [
      { id: "a", until: null },
      { id: "b", until: "2026-03-23" },
    ];
    expect(serialiseCashEntries(entries)).toBe(JSON.stringify(["a", { id: "b", until: "2026-03-23" }]));
    expect(parseCashEntries(serialiseCashEntries(entries))).toEqual(entries);
  });

  it("counts an entry as cash through its last day and not after", () => {
    const entries = [
      { id: "a", until: null },
      { id: "b", until: "2026-03-23" },
    ];
    expect(cashIdsOn(entries, "2026-03-23")).toEqual(["a", "b"]);
    expect(cashIdsOn(entries, "2026-03-24")).toEqual(["a"]);
    expect(endedCashEntries(entries, "2026-03-23")).toEqual([]);
    expect(endedCashEntries(entries, "2026-03-24")).toEqual([{ id: "b", until: "2026-03-23" }]);
  });
});

describe("withCashHistory", () => {
  const months = [month("2026-01", 5_300, 0, 10), month("2026-02", 5_100, 0, 11), month("2026-03", 900, -4_200, 6), month("2026-04", 950, 0, 0)];
  const read = withCashHistory(months, ended);

  it("puts the account's whole month on its cash side for every month ending on or before the day", () => {
    expect(read[0].byAccount).toEqual({ chk: 100, [formerCashId(MOVED)]: 5_300 });
    expect(read[1].interestByAccount).toEqual({ [formerCashId(MOVED)]: 11 });
  });

  it("keeps the month the day falls in at its invested month-end, its flows and earnings with the cash", () => {
    expect(read[2].byAccount).toEqual({ [MOVED]: 900, chk: 100 });
    expect(read[2].flowsByAccount).toEqual({ [formerCashId(MOVED)]: -4_200 });
    expect(read[2].interestByAccount).toEqual({ [formerCashId(MOVED)]: 6 });
  });

  it("leaves later months as they are, and every month alone with nothing ended", () => {
    expect(read[3]).toEqual(months[3]);
    expect(withCashHistory(months, [])).toEqual(months);
  });

  it("moves earnings on cash-flow rows by the same months", () => {
    const rows: { period: string; payload: { earnedByAccount: Record<string, number> } }[] = [
      { period: "2026-02", payload: { earnedByAccount: { [MOVED]: 11, chk: 1 } } },
      { period: "2026-03", payload: { earnedByAccount: { [MOVED]: 6 } } },
      { period: "2026-04", payload: { earnedByAccount: { [MOVED]: 2 } } },
    ];
    expect(withCashEarnings(rows, ended).map((r) => r.payload.earnedByAccount)).toEqual([
      { chk: 1, [formerCashId(MOVED)]: 11 },
      { [formerCashId(MOVED)]: 6 },
      { [MOVED]: 2 },
    ]);
  });
});

describe("goalInputs with an account that was cash until a past day", () => {
  const row = (period: string, byAccount: Record<string, number>, flows: Record<string, number>): InsightLike =>
    ({
      type: "NET_WORTH_GROWTH",
      period,
      granularity: "MONTH",
      dismissed: false,
      payload: {
        granularity: "MONTH",
        netWorth: Object.values(byAccount).reduce((s, v) => s + v, 0),
        previousNetWorth: null,
        growthRate: null,
        byAccountType: {},
        byAccount,
        marketGains: null,
        investmentNetFlows: 0,
        investmentFlowsByAccount: flows,
        interestByAccount: {},
        estimatedAccountIds: [],
        carriedAccountIds: [],
        excludedAccountIds: [],
      },
    }) as unknown as InsightLike;
  const accounts = [
    { id: MOVED, name: "Brokerage (0001)", type: "INVESTMENT", balance: 950 },
    { id: "sav", name: "Savings (0002)", type: "DEPOSITORY", balance: 4_200 },
    { id: "ira", name: "IRA (0003)", type: "INVESTMENT", balance: 9_000 },
  ];
  const g = goalInputs({
    monthly: [
      row("2026-02", { [MOVED]: 5_100, ira: 8_000 }, { ira: 500 }),
      row("2026-03", { [MOVED]: 900, sav: 4_200, ira: 8_600 }, { [MOVED]: -4_200, ira: 500 }),
    ],
    period: "2026-04",
    accounts,
    cashIds: [],
    cashEnded: ended,
    firstTransactions: [null, null, null],
    newPay: [],
  });

  it("counts it invested today and its cash months in the cash fund", () => {
    expect(g.cashAccounts.map((a) => a.id)).toEqual(["sav"]);
    expect([...g.investedIds].sort()).toEqual([MOVED, "ira"]);
    expect(g.formerCash).toEqual([{ id: formerCashId(MOVED), name: "Brokerage (0001)" }]);
    expect(g.cashFundIds).toEqual(["sav", formerCashId(MOVED)]);
  });

  it("reads the cash moving out as cash to cash, never as money taken out of investments", () => {
    const march = g.netWorthMonths[1];
    const investedFlow = [...g.investedIds].reduce((s, id) => s + (march.flowsByAccount?.[id] ?? 0), 0);
    expect(investedFlow).toBe(500);
    const fund = (m: (typeof g.netWorthMonths)[number]) => g.cashFundIds.reduce((s, id) => s + (m.byAccount?.[id] ?? 0), 0);
    expect(g.netWorthMonths.map(fund)).toEqual([5_100, 4_200]);
  });
});
