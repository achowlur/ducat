import { describe, expect, it } from "vitest";
import { isStatementDay, isTradingDay, lastTradingDayOnOrBefore, marketDayOf, nyseHolidays } from "./marketDay";

const at = (iso: string) => new Date(iso);

describe("nyseHolidays", () => {
  it("lists a year's full-day closures by the exchange's rules", () => {
    expect([...nyseHolidays(2026)].sort()).toEqual([
      "2026-01-01",
      "2026-01-19",
      "2026-02-16",
      "2026-04-03", // Good Friday
      "2026-05-25",
      "2026-06-19",
      "2026-07-03", // the 4th is a Saturday
      "2026-09-07",
      "2026-11-26",
      "2026-12-25",
    ]);
  });

  it("observes a weekend holiday on the nearest weekday, except a Saturday New Year's Day", () => {
    const y2022 = nyseHolidays(2022);
    expect(y2022.has("2022-06-20")).toBe(true); // Juneteenth on a Sunday
    expect(y2022.has("2022-12-26")).toBe(true); // Christmas on a Sunday
    expect(isTradingDay("2021-12-31")).toBe(true); // New Year's 2022 fell on a Saturday
    const y2027 = nyseHolidays(2027);
    expect(y2027.has("2027-06-18")).toBe(true);
    expect(y2027.has("2027-07-05")).toBe(true);
    expect(y2027.has("2027-12-24")).toBe(true);
  });

  it("has no Juneteenth before 2022, and Good Friday follows Easter", () => {
    expect(isTradingDay("2021-06-18")).toBe(true);
    expect(nyseHolidays(2025).has("2025-04-18")).toBe(true);
    expect(nyseHolidays(2024).has("2024-03-29")).toBe(true);
  });

  it("knows an unscheduled closure", () => {
    expect(isTradingDay("2025-01-09")).toBe(false);
  });
});

describe("lastTradingDayOnOrBefore", () => {
  it("steps back over a weekend and a holiday", () => {
    expect(lastTradingDayOnOrBefore("2026-11-25")).toBe("2026-11-25");
    expect(lastTradingDayOnOrBefore("2026-10-11")).toBe("2026-10-09");
    expect(lastTradingDayOnOrBefore("2026-11-26")).toBe("2026-11-25");
    expect(lastTradingDayOnOrBefore("2026-04-05")).toBe("2026-04-02");
  });
});

describe("marketDayOf", () => {
  it("dates an evening stamp to the previous trading day", () => {
    // Wed Oct 7, 10:30pm Eastern.
    expect(marketDayOf(at("2026-10-08T02:30:00Z"))).toBe("2026-10-06");
    // Sat Oct 10, 10pm Eastern: Friday's close.
    expect(marketDayOf(at("2026-10-11T02:00:00Z"))).toBe("2026-10-09");
  });

  it("dates an early-morning stamp two calendar days back", () => {
    // Thu Oct 8, 3:20am Eastern: Tuesday's close, the Wednesday close not in yet.
    expect(marketDayOf(at("2026-10-08T07:20:00Z"))).toBe("2026-10-06");
  });

  it("dates a Monday-morning stamp to the Friday before", () => {
    // Mon Oct 12, 3:20am Eastern, less 30 hours: Saturday, so Friday.
    expect(marketDayOf(at("2026-10-12T07:20:00Z"))).toBe("2026-10-09");
    // Mon Oct 12, 10pm Eastern: still Friday's.
    expect(marketDayOf(at("2026-10-13T02:00:00Z"))).toBe("2026-10-09");
  });

  it("steps over a market holiday", () => {
    // Fri Nov 27, 10pm Eastern: the previous day is Thanksgiving, so Wednesday.
    expect(marketDayOf(at("2026-11-28T03:00:00Z"))).toBe("2026-11-25");
    // Sat Apr 4, 10pm Eastern: Good Friday was closed, so Thursday.
    expect(marketDayOf(at("2026-04-05T02:00:00Z"))).toBe("2026-04-02");
  });

  it("reads the Eastern day across a daylight-saving change, never a fixed offset", () => {
    // Tue Nov 3, 5:30am EST; less 30 hours is 11:30pm EST on Sunday Nov 1 (a fixed EDT offset says Monday).
    expect(marketDayOf(at("2026-11-03T10:30:00Z"))).toBe("2026-10-30");
    // Wed Mar 11, 6:30am EDT; less 30 hours is 12:30am EDT on Tuesday Mar 10 (a fixed EST offset says Monday).
    expect(marketDayOf(at("2026-03-11T10:30:00Z"))).toBe("2026-03-10");
  });
});

describe("isStatementDay", () => {
  it("is noon UTC exactly", () => {
    expect(isStatementDay(at("2026-09-30T12:00:00Z"))).toBe(true);
    expect(isStatementDay(at("2026-09-30T12:00:01Z"))).toBe(false);
  });
});
