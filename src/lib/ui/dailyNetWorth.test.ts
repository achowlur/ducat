import { describe, expect, it } from "vitest";
import { CARRY_DAYS, dailyNetWorth, dayLabel } from "./dailyNetWorth";

const utcDay = (d: Date) => d.toISOString().slice(0, 10);
const at = (day: string, hour = 20) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00Z`);
const day = (n: number) => new Date(Date.UTC(2026, 7, 1 + n)).toISOString().slice(0, 10); // 2026-08-01 + n

const checking = { id: "chk", name: "Everyday Checking ...0001", type: "DEPOSITORY" };
const brokerage = { id: "brk", name: "Brokerage ...0003", type: "INVESTMENT" };

/** A balance every day 0..n-1 for each account, from a function of the day. */
function daily(n: number, id: string, value: (i: number) => number, skip: number[] = []) {
  return Array.from({ length: n }, (_, i) => i)
    .filter((i) => !skip.includes(i))
    .map((i) => ({ accountId: id, date: at(day(i)), balance: value(i) }));
}

describe("dailyNetWorth", () => {
  it("adds every account's balance per day, from the first full week", () => {
    const out = dailyNetWorth({
      accounts: [checking, brokerage],
      snapshots: [...daily(10, "chk", (i) => 1_000 + i), ...daily(10, "brk", (i) => 5_000 + 10 * i)],
      txns: [],
      dayOf: utcDay,
      today: day(9),
    });
    expect(out.points).toHaveLength(10);
    expect(out.points[0]).toMatchObject({ period: "2026-08-01", label: "Aug 1", value: 6_000, marketGains: null, leftOut: [] });
    expect(out.points[3]).toMatchObject({ value: 6_033, marketGains: 10 });
    expect(out.missing).toEqual([]);
  });

  it(`carries a bank's last balance up to ${CARRY_DAYS} days, and leaves out a day beyond`, () => {
    const out = dailyNetWorth({
      accounts: [checking, brokerage],
      // Checking posts nothing on days 9 to 12: 9, 10 and 11 carry day 8's; 12 is four days old.
      snapshots: [...daily(20, "chk", () => 1_000, [9, 10, 11, 12]), ...daily(20, "brk", () => 5_000)],
      txns: [],
      dayOf: utcDay,
      today: day(19),
    });
    expect(out.points.map((p) => p.period)).toContain(day(11));
    expect(out.missing).toEqual([day(12)]);
  });

  it("starts at the first run of seven whole days, never at a lone early balance", () => {
    const out = dailyNetWorth({
      accounts: [checking, brokerage],
      // A month-end import far back, then daily balances from day 30.
      snapshots: [
        { accountId: "chk", date: at("2025-12-31", 12), balance: 500 },
        { accountId: "brk", date: at("2025-12-31", 12), balance: 4_000 },
        ...daily(40, "chk", () => 1_000, Array.from({ length: 30 }, (_, i) => i)),
        ...daily(40, "brk", () => 5_000, Array.from({ length: 30 }, (_, i) => i)),
      ],
      txns: [],
      dayOf: utcDay,
      today: day(39),
    });
    expect(out.points[0].period).toBe(day(30));
    expect(out.missing).toEqual([]);
  });

  // A savings account opened on day 12 whose feed's first balance is day 15:
  // its deposits and their sweep into the core fund came first. Before, it
  // was left out and named on every earlier day of the record.
  const savings = { id: "sav", name: "Savings ...0002", type: "DEPOSITORY" };
  const opened = [
    { accountId: "sav", date: at(day(12), 12), amount: 2_400, description: "TRANSFERRED FROM VS 000-000001-1 (Cash)", flow: "TRANSFER" },
    { accountId: "sav", date: at(day(12), 12), amount: 600, description: "Electronic Funds Transfer Received (Cash)", flow: "TRANSFER" },
    { accountId: "sav", date: at(day(13), 12), amount: -3_000, description: "PURCHASE INTO CORE ACCOUNT EXAMPLE MONEY MARKET (Cash)", flow: "TRANSFER" },
  ];

  it("counts a cash account opened inside the record from its own rows before its first balance, never leaving it out", () => {
    const out = dailyNetWorth({
      accounts: [checking, savings],
      snapshots: [...daily(18, "chk", () => 1_000), ...daily(18, "sav", () => 3_000, Array.from({ length: 15 }, (_, i) => i))],
      txns: opened,
      dayOf: utcDay,
      today: day(17),
    });
    expect(out.points.every((p) => p.leftOut.length === 0)).toBe(true);
    expect(out.points.find((p) => p.period === day(11))?.value).toBe(1_000);
    expect(out.points.find((p) => p.period === day(12))?.value).toBe(4_000);
    expect(out.points.find((p) => p.period === day(13))?.value).toBe(4_000);
    expect(out.points.find((p) => p.period === day(15))?.value).toBe(4_000);
  });

  // The same move seen from both ends: a brokerage sends 6,000 of its cash to
  // that savings account on day 12, and its balance shows it leaving only on
  // day 13. Counted on the brokerage's day, the money sat in both accounts on
  // day 12, a spike its size in net worth and in that day's markets.
  it("counts a large transfer out of an investment account on the row's day when its balance shows it a day late", () => {
    const out = dailyNetWorth({
      accounts: [brokerage, savings],
      snapshots: [
        // 20,000 through day 12, 14,000 from day 13: the drop a day after the row.
        ...daily(18, "brk", (i) => (i <= 12 ? 20_000 : 14_000)),
        // The savings account's first balance is day 15.
        ...daily(18, "sav", () => 6_000, Array.from({ length: 15 }, (_, i) => i)),
      ],
      txns: [
        { accountId: "brk", date: at(day(12), 12), amount: -6_000, description: "TRANSFERRED TO VS 000-000002-1 (Cash)", flow: "TRANSFER" },
        { accountId: "sav", date: at(day(12), 12), amount: 6_000, description: "TRANSFERRED FROM VS 000-000003-1 (Cash)", flow: "TRANSFER" },
      ],
      dayOf: utcDay,
      today: day(17),
    });
    expect(out.points.find((p) => p.period === day(11))?.value).toBe(20_000);
    expect(out.points.find((p) => p.period === day(12))).toMatchObject({ value: 20_000, marketGains: 0 });
    expect(out.points.find((p) => p.period === day(13))).toMatchObject({ value: 20_000, marketGains: 0 });
  });

  it("leaves a transfer too small to tell from the market where the brokerage shows it", () => {
    const out = dailyNetWorth({
      accounts: [brokerage],
      snapshots: daily(18, "brk", (i) => (i <= 12 ? 10_000 : 8_000)),
      txns: [{ accountId: "brk", date: at(day(12), 12), amount: -2_000, description: "TRANSFERRED TO VS 000-000002-1 (Cash)", flow: "TRANSFER" }],
      dayOf: utcDay,
      today: day(17),
    });
    expect(out.points.find((p) => p.period === day(12))).toMatchObject({ value: 10_000, marketGains: 2_000 });
  });

  it("still leaves out a cash account whose rows do not reach back to zero", () => {
    const out = dailyNetWorth({
      accounts: [checking, savings],
      // Held 500 before its rows begin: what it held then is not on record.
      snapshots: [...daily(18, "chk", () => 1_000), ...daily(18, "sav", () => 3_500, Array.from({ length: 15 }, (_, i) => i))],
      txns: opened,
      dayOf: utcDay,
      today: day(17),
    });
    expect(out.points.find((p) => p.period === day(11))?.leftOut).toEqual(["Savings ...0002"]);
  });

  it("groups a balance by the LOCAL day it was stamped on", () => {
    // Stamped 01:45 UTC: the evening before, Eastern.
    const eastern = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const out = dailyNetWorth({
      accounts: [brokerage],
      snapshots: Array.from({ length: 8 }, (_, i) => ({ accountId: "brk", date: new Date(`${day(i + 1)}T01:45:00Z`), balance: 100 + i })),
      txns: [],
      dayOf: eastern,
      today: day(7),
    });
    expect(out.points[0]).toMatchObject({ period: day(0), value: 100 });
  });

  it("takes money moved into an investment account out of its market movement, on its own day", () => {
    // Posted on day 4; the brokerage's balance stamped on day 5 is day 4's close.
    const out = dailyNetWorth({
      accounts: [checking, { ...brokerage, priorClose: true }],
      snapshots: [...daily(9, "chk", (i) => (i < 4 ? 3_000 : 2_000)), ...daily(9, "brk", (i) => (i < 5 ? 10_000 : 11_050))],
      txns: [
        { accountId: "brk", date: new Date(`${day(4)}T00:00:00Z`), amount: 1_000, description: "Transferred from Everyday Checking" },
        { accountId: "brk", date: new Date(`${day(4)}T00:00:00Z`), amount: -900, description: "YOU BOUGHT INDEX FUND" },
      ],
      dayOf: utcDay,
      today: day(7),
    });
    const on = (k: number) => out.points.find((p) => p.period === day(k));
    expect(on(3)).toMatchObject({ value: 13_000, marketGains: 0 });
    expect(on(4)).toMatchObject({ value: 13_050, marketGains: 50 });
  });

  it("counts a closed account as zero, and names one with no balance yet", () => {
    const closed = { id: "old", name: "Old Savings", type: "DEPOSITORY" };
    const fresh = { id: "new", name: "New Card ...0007", type: "CREDIT" };
    const out = dailyNetWorth({
      accounts: [checking, closed, fresh],
      snapshots: [
        { accountId: "old", date: at("2026-01-15"), balance: 0 },
        ...daily(12, "chk", () => 1_000),
        ...daily(12, "new", () => -50, [0, 1, 2, 3, 4, 5, 6, 7]),
      ],
      txns: [],
      dayOf: utcDay,
      today: day(11),
    });
    expect(out.points[0]).toMatchObject({ value: 1_000, leftOut: ["New Card ...0007"] });
    expect(out.points[8]).toMatchObject({ value: 950, leftOut: [], marketGains: null });
  });

  it("is EMPTY with no run of whole days, and drops a gap that is only today not in yet", () => {
    expect(dailyNetWorth({ accounts: [checking], snapshots: daily(5, "chk", () => 1), txns: [], dayOf: utcDay, today: day(4) }).points).toEqual([]);
    const out = dailyNetWorth({ accounts: [checking], snapshots: daily(8, "chk", () => 1), txns: [], dayOf: utcDay, today: day(14) });
    expect(out.missing).toEqual([]);
    expect(out.points.at(-1)?.period).toBe(day(10));
  });

  it("dates a prior-close balance to its market day: an evening update on day 5 is day 4's close", () => {
    const out = dailyNetWorth({
      accounts: [{ ...brokerage, priorClose: true }],
      snapshots: daily(10, "brk", (i) => 100 * i),
      txns: [],
      dayOf: utcDay,
      today: day(8),
    });
    expect(out.points.find((p) => p.period === day(4))?.value).toBe(500);
  });

  it("dates an early-morning prior-close update two days back, as the monthly figures do", () => {
    // 3:20am Eastern on Thu Aug 6 (day 5): Tuesday Aug 4's close.
    const out = dailyNetWorth({
      accounts: [{ ...brokerage, priorClose: true }],
      snapshots: Array.from({ length: 13 }, (_, i) => ({ accountId: "brk", date: new Date(`${day(i)}T07:20:00Z`), balance: 100 * i })),
      txns: [],
      dayOf: utcDay,
      today: day(10),
    });
    expect(out.points.find((p) => p.period === day(3))?.value).toBe(500);
    // Sunday's, Monday's and Tuesday's morning updates all hold Friday Aug 7's
    // close: the newest of them stands for it, and Saturday carries it.
    expect(out.points.find((p) => p.period === day(6))?.value).toBe(1_000);
    expect(out.points.find((p) => p.period === day(7))?.value).toBe(1_000);
  });

  it("keeps a prior-close account's statement snapshot on its own day", () => {
    const out = dailyNetWorth({
      accounts: [{ ...brokerage, priorClose: true }],
      snapshots: Array.from({ length: 10 }, (_, i) => ({ accountId: "brk", date: at(day(i), 12), balance: 100 * i })),
      txns: [],
      dayOf: utcDay,
      today: day(9),
    });
    expect(out.points.find((p) => p.period === day(4))?.value).toBe(400);
  });

  // The bank's afternoon balance still holds money the brokerage's evening
  // balance already shows: for a day the transfer is in both accounts.
  it("counts a transfer once when the bank posts it a day after its date", () => {
    const transfer = [
      { accountId: "chk", date: at(day(5), 12), amount: -2_000, description: "ONLINE TRANSFER TO BROKERAGE", flow: "TRANSFER" },
      { accountId: "brk", date: at(day(5), 12), amount: 2_000, description: "Electronic Funds Transfer Received", flow: "TRANSFER" },
    ];
    const out = dailyNetWorth({
      accounts: [checking, brokerage],
      snapshots: [...daily(10, "chk", (i) => (i >= 6 ? 8_000 : 10_000)), ...daily(10, "brk", (i) => (i >= 5 ? 7_000 : 5_000))],
      txns: transfer,
      dayOf: utcDay,
      today: day(9),
    });
    expect(out.points.map((p) => p.value)).toEqual(Array(10).fill(15_000));
    expect(out.points[5].marketGains).toBe(0);
  });

  it("counts a transfer once when the bank posted it before its date, and over a weekend's carry", () => {
    const transfer = [
      { accountId: "chk", date: at(day(5), 12), amount: -2_000, description: "ONLINE TRANSFER TO BROKERAGE", flow: "TRANSFER" },
      { accountId: "brk", date: at(day(5), 12), amount: 2_000, description: "Electronic Funds Transfer Received", flow: "TRANSFER" },
    ];
    const early = dailyNetWorth({
      accounts: [checking, brokerage],
      snapshots: [...daily(10, "chk", (i) => (i >= 4 ? 8_000 : 10_000)), ...daily(10, "brk", (i) => (i >= 5 ? 7_000 : 5_000))],
      txns: transfer,
      dayOf: utcDay,
      today: day(9),
    });
    expect(early.points.map((p) => p.value)).toEqual(Array(10).fill(15_000));
    // The bank posts nothing on days 5 and 6; day 7's balance shows the transfer.
    const carried = dailyNetWorth({
      accounts: [checking, brokerage],
      snapshots: [...daily(10, "chk", (i) => (i >= 7 ? 8_000 : 10_000), [5, 6]), ...daily(10, "brk", (i) => (i >= 5 ? 7_000 : 5_000))],
      txns: transfer,
      dayOf: utcDay,
      today: day(9),
    });
    expect(carried.points.map((p) => p.value)).toEqual(Array(10).fill(15_000));
  });

  it("leaves a transfer under LAG_MIN as the banks show it", () => {
    const small = dailyNetWorth({
      accounts: [checking, brokerage],
      snapshots: [...daily(10, "chk", (i) => (i >= 6 ? 9_500 : 10_000)), ...daily(10, "brk", (i) => (i >= 5 ? 5_500 : 5_000))],
      txns: [
        { accountId: "chk", date: at(day(5), 12), amount: -500, description: "ONLINE TRANSFER TO BROKERAGE", flow: "TRANSFER" },
        { accountId: "brk", date: at(day(5), 12), amount: 500, description: "Electronic Funds Transfer Received", flow: "TRANSFER" },
      ],
      dayOf: utcDay,
      today: day(9),
    });
    expect(small.points[5].value).toBe(15_500);
  });

  it("leaves a purchase that posted late alone, and a transfer the day already shows", () => {
    const out = dailyNetWorth({
      accounts: [checking, brokerage],
      snapshots: [...daily(10, "chk", (i) => (i >= 6 ? 8_000 : 10_000)), ...daily(10, "brk", () => 5_000)],
      txns: [{ accountId: "chk", date: at(day(5), 12), amount: -2_000, description: "EXAMPLE APPLIANCE", flow: "OUTFLOW" }],
      dayOf: utcDay,
      today: day(9),
    });
    expect(out.points[5].value).toBe(15_000);
    expect(out.points[6].value).toBe(13_000);
    const shown = dailyNetWorth({
      accounts: [checking, brokerage],
      snapshots: [...daily(10, "chk", (i) => (i >= 5 ? 8_000 : 10_000)), ...daily(10, "brk", (i) => (i >= 5 ? 7_000 : 5_000))],
      txns: [
        { accountId: "chk", date: at(day(5), 12), amount: -2_000, description: "ONLINE TRANSFER TO BROKERAGE", flow: "TRANSFER" },
        { accountId: "brk", date: at(day(5), 12), amount: 2_000, description: "Electronic Funds Transfer Received", flow: "TRANSFER" },
      ],
      dayOf: utcDay,
      today: day(9),
    });
    expect(shown.points.map((p) => p.value)).toEqual(Array(10).fill(15_000));
  });

  it("labels a day as the axis prints it", () => {
    expect(dayLabel("2026-10-05")).toBe("Oct 5");
  });
});
