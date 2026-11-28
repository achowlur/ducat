import { describe, expect, it } from "vitest";
import { encodeAccountParam, parseAccountParam } from "./accountFilter";
import { buildEntries, compare, compareSpans } from "./report";
import type { TxnData } from "../insights/types";

// Invented: two hidden accounts and one shown, each with one purchase in March.
const txn = (id: string, accountId: string, amount: number): TxnData => ({
  id,
  accountId,
  date: new Date(Date.UTC(2026, 2, 10, 12)),
  amount,
  description: "store",
  normalizedMerchant: "store",
  flow: "OUTFLOW",
  categoryId: "c1",
  categoryName: "Shopping",
  categoryIsIncome: false,
  reimbursesId: null,
});

describe("Trends by account with hidden accounts", () => {
  it("folds hidden accounts into one group keyed on the ledger's account list, the money kept", () => {
    const hiddenKey = encodeAccountParam(["h1", "h2"]);
    // As trends.ts builds them: a hidden account's entries carry the shared key.
    const entries = buildEntries([txn("t1", "h1", -40), txn("t2", "h2", -60), txn("t3", "s1", -25)]).map((e) =>
      e.accountId === "h1" || e.accountId === "h2" ? { ...e, accountId: hiddenKey } : e,
    );
    const names = new Map([
      ["s1", "Checking (0002)"],
      [hiddenKey, "Hidden accounts"],
    ]);
    const c = compare(entries, "spending", "account", compareSpans("1m", new Date(Date.UTC(2026, 3, 15, 12))), names);
    const rows = c.rows;
    expect(c.total.current).toBe(125);
    expect(rows.map((r) => [r.label, r.current])).toEqual([
      ["Hidden accounts", 100],
      ["Checking (0002)", 25],
    ]);
    // The group's link opens exactly the hidden accounts' rows.
    const link = new URL(rows[0].href, "http://x");
    expect(parseAccountParam(link.searchParams.get("account") ?? undefined)).toEqual(["h1", "h2"]);
  });
});
