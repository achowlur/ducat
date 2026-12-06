/**
 * The MARKET DAY a brokerage's feed balance values, read from the bank's own
 * "as of" instant. One function for the monthly figures (insights/netWorth.ts
 * marketDaySnapshots) and the daily line (ui/dailyNetWorth.ts), so the two
 * can never date the same balance differently.
 *
 * The feed's stamp drifts across the day. Stamped in the evening Eastern, a
 * balance holds the PREVIOUS trading day's close; stamped in the early
 * morning, the close of the trading day two calendar days back, the night's
 * update not having arrived yet. One rule fits both: the market day is the
 * last trading day on or before the Eastern calendar day of the stamp less
 * PUBLICATION_LAG_HOURS (docs/conventions/money-and-analytics.md,
 * 2026-12-06). A fixed "the local day before" was a market day late for
 * every morning stamp.
 *
 * The market's zone is MARKET_TZ whatever the reader's display zone
 * (DUCAT_TIMEZONE, lib/displayZone.ts): the day a close belongs to is New
 * York's, while the day a reader lives in is their own. The two are never
 * substituted for one another.
 */

export const MARKET_TZ = "America/New_York";
/** How long after its stamp's instant a balance's close was struck, at most: evening stamps land a day back, morning ones two. */
export const PUBLICATION_LAG_HOURS = 30;

const DAY_MS = 86_400_000;
const keyOf = (d: Date) => d.toISOString().slice(0, 10);
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const weekday = (key: string) => new Date(`${key}T00:00:00Z`).getUTCDay();
const addDays = (key: string, n: number) => keyOf(new Date(Date.parse(`${key}T00:00:00Z`) + n * DAY_MS));

/**
 * A snapshot at the date convention's noon UTC is a STATEMENT's closing day
 * (pdf/statement.ts noonUtc), a date rather than an instant, already on the
 * day it values. A feed stamps its balance at the bank's own instant, which
 * is never that.
 */
export function isStatementDay(d: Date): boolean {
  return d.getUTCHours() === 12 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;
}

/** The nth (1-based) given weekday of a month; n = -1 for the last. */
function nthWeekday(year: number, month: number, dow: number, n: number): string {
  if (n > 0) {
    const first = utc(year, month, 1).getUTCDay();
    return keyOf(utc(year, month, 1 + ((dow - first + 7) % 7) + 7 * (n - 1)));
  }
  const last = utc(year, month + 1, 0);
  return keyOf(utc(year, month, last.getUTCDate() - ((last.getUTCDay() - dow + 7) % 7)));
}

/** Easter Sunday, Gregorian (the anonymous computus). */
function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return keyOf(utc(year, month, day));
}

/** A fixed-date holiday's weekday observance: Saturday to Friday, Sunday to Monday. */
function observed(year: number, month: number, day: number): string {
  const d = utc(year, month, day);
  const dow = d.getUTCDay();
  return keyOf(dow === 6 ? utc(year, month, day - 1) : dow === 0 ? utc(year, month, day + 1) : d);
}

/** Full-day closures the calendar rules cannot predict (a national day of mourning). */
const UNSCHEDULED_CLOSURES = new Set(["2025-01-09"]);

const holidayCache = new Map<number, Set<string>>();
/** The NYSE's full-day holidays of a year, by its published rules. */
export function nyseHolidays(year: number): Set<string> {
  const cached = holidayCache.get(year);
  if (cached !== undefined) return cached;
  const days = new Set<string>();
  // New Year's Day: a Sunday moves to Monday; a Saturday is not observed (the year before stays open).
  const newYear = utc(year, 1, 1).getUTCDay();
  if (newYear !== 6) days.add(observed(year, 1, 1));
  days.add(nthWeekday(year, 1, 1, 3)); // Martin Luther King Jr. Day
  days.add(nthWeekday(year, 2, 1, 3)); // Washington's Birthday
  days.add(addDays(easter(year), -2)); // Good Friday
  days.add(nthWeekday(year, 5, 1, -1)); // Memorial Day
  if (year >= 2022) days.add(observed(year, 6, 19)); // Juneteenth
  days.add(observed(year, 7, 4)); // Independence Day
  days.add(nthWeekday(year, 9, 1, 1)); // Labor Day
  days.add(nthWeekday(year, 11, 4, 4)); // Thanksgiving
  days.add(observed(year, 12, 25)); // Christmas
  holidayCache.set(year, days);
  return days;
}

/** A weekday the NYSE is open, "2026-11-27". */
export function isTradingDay(key: string): boolean {
  const dow = weekday(key);
  if (dow === 0 || dow === 6) return false;
  return !UNSCHEDULED_CLOSURES.has(key) && !nyseHolidays(Number(key.slice(0, 4))).has(key);
}

/** The last trading day on or before a calendar day. */
export function lastTradingDayOnOrBefore(key: string): string {
  let day = key;
  while (!isTradingDay(day)) day = addDays(day, -1);
  return day;
}

/** The calendar day of an instant in the MARKET's zone, never the reader's. */
export function marketZoneDay(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: MARKET_TZ });
}

/** The market day whose close a feed balance stamped at `stamp` holds: "2026-10-30". */
export function marketDayOf(stamp: Date): string {
  return lastTradingDayOnOrBefore(marketZoneDay(new Date(stamp.getTime() - PUBLICATION_LAG_HOURS * 3_600_000)));
}
