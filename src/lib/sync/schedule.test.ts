import { describe, expect, it } from 'vitest';
import vercelConfig from '../../../vercel.json';
import { SIMPLEFIN_DAILY_REQUESTS, SIMPLEFIN_SYNC_NOW_CAP, TURSO_FREE, type UsageReading } from '../usage/limits';
import {
  CHECK_FETCHES_PER_DAY,
  CHECK_TURSO_SHARE,
  checkDecision,
  DUE_MARGIN_MS,
  PREDICT_WITHIN_MS,
  PUBLISH_CYCLE_MS,
  RETRY_AFTER_MS,
  type CheckInput,
} from './schedule';

const H = 3_600_000;
const at = (iso: string) => new Date(iso);

// Three invented institutions, each refreshed by the aggregator at its own
// time of day, the way the feed behaves.
const accounts = [
  { institution: 'Bank A', balanceDate: at('2030-03-05T08:20:00Z') },
  { institution: 'Bank A', balanceDate: at('2030-03-05T08:21:00Z') },
  { institution: 'Bank B', balanceDate: at('2030-03-05T13:20:00Z') },
  { institution: 'Bank C', balanceDate: at('2030-03-05T19:00:00Z') },
];

function input(over: Partial<CheckInput> = {}): CheckInput {
  return {
    now: at('2030-03-05T20:10:00Z'),
    accounts,
    lastFetchAt: at('2030-03-05T19:20:00Z'),
    fetchesToday: 2,
    simplefinRequestsToday: 2,
    usage: null,
    ...over,
  };
}

function usage(rowsRead: number, rowsWritten = 0): UsageReading {
  return {
    month: '2030-03',
    monthly: { 'turso.rowsRead': rowsRead, 'turso.rowsWritten': rowsWritten },
    simplefinToday: 0,
    simplefinBusiestDay: 0,
    countedSince: null,
  } as UsageReading;
}

describe('checkDecision', () => {
  it('stays off the feed while no institution is due', () => {
    const d = checkDecision(input());
    expect(d).toMatchObject({ fetch: false, due: 0 });
    expect(d.reason).toContain('no institution is due');
  });

  it("fetches once an institution's last stamp plus one cycle and the margin has passed", () => {
    // Bank C alone: its next refresh is predicted for 19:00 the next day.
    const only = [accounts[3]];
    const dueAt = at('2030-03-05T19:00:00Z').getTime() + PUBLISH_CYCLE_MS + DUE_MARGIN_MS;
    expect(checkDecision(input({ accounts: only, now: new Date(dueAt - 60_000) })).fetch).toBe(false);
    const d = checkDecision(input({ accounts: only, now: new Date(dueAt + 60_000) }));
    expect(d).toMatchObject({ fetch: true, due: 1 });
    expect(d.reason).toContain('came due since');
  });

  it('keys an institution on its NEWEST account, so one quiet account does not keep it due', () => {
    const quiet = [...accounts, { institution: 'Bank B', balanceDate: at('2030-03-02T13:20:00Z') }];
    expect(checkDecision(input({ accounts: quiet })).fetch).toBe(false);
  });

  it('leaves an institution silent for days to the stale alert and the nightly run', () => {
    const dead = [{ institution: 'Bank D', balanceDate: at('2030-03-01T09:00:00Z') }];
    const now = new Date(at('2030-03-01T09:00:00Z').getTime() + PREDICT_WITHIN_MS + H);
    expect(checkDecision(input({ accounts: dead, now, lastFetchAt: null }))).toMatchObject({ fetch: false, due: 0 });
  });

  it('asks again for a refresh still missing only after RETRY_AFTER_MS', () => {
    // Bank A was due at 08:40 on the 6th; a run at 09:30 found nothing new.
    const missing = { now: at('2030-03-06T11:30:00Z'), lastFetchAt: at('2030-03-06T09:30:00Z') };
    const d = checkDecision(input(missing));
    expect(d).toMatchObject({ fetch: false, due: 1 });
    expect(d.reason).toContain('waiting');
    const later = new Date(at('2030-03-06T09:30:00Z').getTime() + RETRY_AFTER_MS);
    expect(checkDecision(input({ ...missing, now: later })).fetch).toBe(true);
  });

  it('fetches at once for an institution that came due AFTER a run that found another missing', () => {
    // Bank A still missing since 08:40; Bank B comes due at 13:40 on the 6th.
    const d = checkDecision(input({ now: at('2030-03-06T14:05:00Z'), lastFetchAt: at('2030-03-06T12:10:00Z') }));
    expect(d).toMatchObject({ fetch: true, due: 2 });
  });

  it('stops for the day at CHECK_FETCHES_PER_DAY feed runs, Sync now included', () => {
    const now = at('2030-03-06T20:00:00Z');
    expect(checkDecision(input({ now, fetchesToday: CHECK_FETCHES_PER_DAY - 1 })).fetch).toBe(true);
    expect(checkDecision(input({ now, fetchesToday: CHECK_FETCHES_PER_DAY })).fetch).toBe(false);
  });

  it('stops where Sync now does, so taps and checks together stay inside the bridge limit', () => {
    const now = at('2030-03-06T20:00:00Z');
    expect(checkDecision(input({ now, simplefinRequestsToday: SIMPLEFIN_SYNC_NOW_CAP - 2 })).fetch).toBe(true);
    expect(checkDecision(input({ now, simplefinRequestsToday: SIMPLEFIN_SYNC_NOW_CAP - 1 })).fetch).toBe(false);
    // The worst day: checks and taps to the cap, one tap in flight, then the
    // nightly run, which is never capped.
    expect(SIMPLEFIN_SYNC_NOW_CAP + 2 + 2).toBeLessThanOrEqual(SIMPLEFIN_DAILY_REQUESTS);
  });

  it('holds every check once the Turso month passes its share, read or written', () => {
    const now = at('2030-03-06T20:00:00Z');
    const under = TURSO_FREE.rowsRead * CHECK_TURSO_SHARE - 1;
    expect(checkDecision(input({ now, usage: usage(under) })).fetch).toBe(true);
    const read = checkDecision(input({ now, usage: usage(TURSO_FREE.rowsRead * CHECK_TURSO_SHARE) }));
    expect(read.fetch).toBe(false);
    expect(read.reason).toContain('rows read');
    const written = checkDecision(input({ now, usage: usage(0, TURSO_FREE.rowsWritten * CHECK_TURSO_SHARE) }));
    expect(written.reason).toContain('rows written');
  });

  it('names no institution in its reason, which Vercel logs', () => {
    for (const now of ['2030-03-05T20:10:00Z','2030-03-06T14:05:00Z', '2030-03-06T11:30:00Z']) {
      expect(checkDecision(input({ now: at(now) })).reason).not.toMatch(/Bank/);
    }
  });
});

describe('vercel.json', () => {
  const crons = vercelConfig.crons;

  it('has exactly one nightly run, and every other entry is a check of the same route', () => {
    expect(crons.filter((c) => c.path === '/api/cron/sync?nightly=1')).toHaveLength(1);
    for (const c of crons) expect(c.path).toMatch(/^\/api\/cron\/sync\?(nightly=1|check=\d{2})$/);
  });

  it('gives every entry its own path and a once-a-day schedule, as Hobby requires', () => {
    expect(new Set(crons.map((c) => c.path)).size).toBe(crons.length);
    for (const c of crons) expect(c.schedule).toMatch(/^0 \d{1,2} \* \* \*$/);
    const hours = crons.map((c) => Number(c.schedule.split(' ')[1]));
    expect(new Set(hours).size).toBe(hours.length);
  });

  it('keeps the 00:00 UTC hour free, so no check writes during the 00:30 local backup', () => {
    expect(crons.map((c) => c.schedule)).not.toContain('0 0 * * *');
  });
});
