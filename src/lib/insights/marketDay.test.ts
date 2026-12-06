import { describe, expect, it } from 'vitest';
import { computeNetWorthGrowth, marketDaySnapshots } from './netWorth';
import type { AccountData, SnapshotData } from './types';

const at = (iso: string) => new Date(iso);

// Invented: a brokerage the feed polls, and one from statements only.
const brokerage: AccountData = { id: 'brk', type: 'INVESTMENT', balance: 10_300, balanceDate: at('2026-10-02T02:30:00Z'), priorClose: true };
const checking: AccountData = { id: 'chk', type: 'DEPOSITORY', balance: 1_000, balanceDate: at('2026-10-01T19:59:00Z') };

describe('marketDaySnapshots', () => {
  it("dates a polled brokerage's evening feed snapshot to the end of the previous trading day", () => {
    // Stamped 10:30pm Eastern on Thu Oct 1 (02:30 UTC Oct 2): the close of Sep 30.
    const [s] = marketDaySnapshots([{ accountId: 'brk', date: at('2026-10-02T02:30:00Z'), balance: 10_300 }], [brokerage]);
    expect(s.date.toISOString()).toBe('2026-09-30T23:59:59.999Z');
  });

  it('dates an early-morning stamp to the close two days back', () => {
    // Stamped 3:20am Eastern on Fri Oct 2: still the close of Sep 30.
    const [s] = marketDaySnapshots([{ accountId: 'brk', date: at('2026-10-02T07:20:00Z'), balance: 10_300 }], [brokerage]);
    expect(s.date.toISOString()).toBe('2026-09-30T23:59:59.999Z');
  });

  it("leaves a statement's noon-UTC snapshot, and every other account's, where it is", () => {
    const statement: SnapshotData = { accountId: 'brk', date: at('2026-09-30T12:00:00Z'), balance: 10_250 };
    const bank: SnapshotData = { accountId: 'chk', date: at('2026-10-02T02:30:00Z'), balance: 1_000 };
    expect(marketDaySnapshots([statement, bank], [brokerage, checking])).toEqual([statement, bank]);
  });
});

describe('a month closes on its last trading day', () => {
  // Evening updates stamped 02:30 UTC the next day, each the previous day's close.
  const feed = (day: string, balance: number): SnapshotData => ({ accountId: 'brk', date: at(`${day}T02:30:00Z`), balance });
  const bank: SnapshotData = { accountId: 'chk', date: at('2026-09-30T19:59:00Z'), balance: 1_000 };
  const snapshots = marketDaySnapshots([feed('2026-09-30', 10_000), feed('2026-10-01', 10_200), feed('2026-10-02', 10_300), bank], [brokerage, checking]);

  it("takes the first of the month's evening update as the month's close", () => {
    const september = computeNetWorthGrowth([brokerage, checking], snapshots, [], ['2026-09'], 'MONTH').get('2026-09');
    // The Oct 1 evening update (stamped Oct 2 UTC) holds Sep 30's close: 10,300.
    expect(september?.byAccount?.brk).toBe(10_300);
    expect(september?.estimatedAccountIds).toEqual([]);
  });

  it("gives an update stamped early on the 2nd to the month before, not the 1st's month", () => {
    // 3:20am Eastern on Oct 2 holds Sep 30's close; the old one-day rule dated it Oct 1.
    const morning = marketDaySnapshots(
      [feed('2026-09-30', 10_000), { accountId: 'brk', date: at('2026-10-02T07:20:00Z'), balance: 10_400 }, bank],
      [brokerage, checking],
    );
    const growth = computeNetWorthGrowth([brokerage, checking], morning, [], ['2026-09', '2026-10'], 'MONTH');
    expect(growth.get('2026-09')?.byAccount?.brk).toBe(10_400);
  });

  it('closes a month that ends on a weekend at its last trading day', () => {
    // Oct 31 2026 is a Saturday: Friday Oct 30's close arrives Saturday evening,
    // and the Sunday, Monday-morning and Monday-evening updates repeat it.
    const october = marketDaySnapshots(
      [
        { accountId: 'brk', date: at('2026-10-31T02:30:00Z'), balance: 11_000 }, // Fri evening: Thu's close
        { accountId: 'brk', date: at('2026-11-01T02:30:00Z'), balance: 11_100 }, // Sat evening: Fri's close
        { accountId: 'brk', date: at('2026-11-02T03:30:00Z'), balance: 11_100 }, // Sun evening
        { accountId: 'brk', date: at('2026-11-02T08:20:00Z'), balance: 11_100 }, // Mon 3:20am
        { accountId: 'brk', date: at('2026-11-03T03:30:00Z'), balance: 11_100 }, // Mon evening
        { accountId: 'brk', date: at('2026-11-04T03:30:00Z'), balance: 11_250 }, // Tue evening: Mon's close
        { accountId: 'chk', date: at('2026-10-30T19:59:00Z'), balance: 1_000 },
      ],
      [brokerage, checking],
    );
    expect(october.slice(0, 6).map((s) => s.date.toISOString().slice(0, 10))).toEqual([
      '2026-10-29',
      '2026-10-30',
      '2026-10-30',
      '2026-10-30',
      '2026-10-30',
      '2026-11-02',
    ]);
    const growth = computeNetWorthGrowth([brokerage, checking], october, [], ['2026-10'], 'MONTH');
    expect(growth.get('2026-10')?.byAccount?.brk).toBe(11_100);
  });

  it('read by the UTC stamp alone, the same month closed a trading day behind', () => {
    const undated = computeNetWorthGrowth(
      [{ ...brokerage, priorClose: false }, checking],
      [feed('2026-09-30', 10_000), feed('2026-10-01', 10_200), feed('2026-10-02', 10_300), bank],
      [],
      ['2026-09'],
      'MONTH',
    ).get('2026-09');
    expect(undated?.byAccount?.brk).toBe(10_000);
  });
});
