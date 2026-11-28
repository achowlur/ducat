import { describe, expect, it } from "vitest";
import {
  accountLabel,
  accountNumber,
  normalizeAccountName,
  parseAccountNames,
  HIDDEN_ACCOUNTS_LABEL,
  parseHiddenOnOverview,
  withAccountLabels,
  withHiddenLabel,
} from "./accountDisplay";
import { withHiddenAccounts } from "./health/health";
import { assessGoals } from "./insights/goals";

// Invented names and numbers.
describe("account display names", () => {
  it("prints a typed name with the feed's account number beside it", () => {
    const names = { a1: "Long-term", a2: "Travel 0007" };
    expect(accountLabel({ id: "a1", name: "Individual - TOD (0003)" }, names)).toBe("Long-term (0003)");
    // A typed name already carrying the number is not given it twice.
    expect(accountLabel({ id: "a2", name: "Rewards Visa ...0007 (0007)" }, names)).toBe("Travel 0007");
    // A feed name with no number: the typed name alone.
    expect(accountLabel({ id: "a1", name: "Brokerage" }, names)).toBe("Long-term");
    // Nothing typed: the feed's own name.
    expect(accountLabel({ id: "a9", name: "Savings (0002)" }, names)).toBe("Savings (0002)");
  });

  it("relabels rows without touching the ones it has no name for", () => {
    const rows = [{ id: "a1", name: "Individual - TOD (0003)", type: "INVESTMENT" }, { id: "a2", name: "Checking (0004)", type: "DEPOSITORY" }];
    const out = withAccountLabels(rows, { a1: "Long-term" });
    expect(out.map((r) => r.name)).toEqual(["Long-term (0003)", "Checking (0004)"]);
    expect(out[1]).toBe(rows[1]);
    expect(rows[0].name).toBe("Individual - TOD (0003)");
  });

  it("reads the number off the end, and tolerates bad settings", () => {
    expect(accountNumber("Everyday Checking ...0001 (0001)")).toBe("0001");
    expect(accountNumber("Brokerage")).toBeNull();
    expect(normalizeAccountName("  Long   term ")).toBe("Long term");
    expect(normalizeAccountName("   ")).toBeNull();
    expect(parseAccountNames('{"a1":"Long-term","a2":"  ","a3":4}')).toEqual({ a1: "Long-term" });
    expect(parseAccountNames("nope")).toEqual({});
    expect([...parseHiddenOnOverview('["a1",2]')]).toEqual(["a1"]);
    expect([...parseHiddenOnOverview(null)]).toEqual([]);
  });
});

describe("hidden accounts outside /accounts", () => {
  const accounts = [
    { id: "a1", name: "Old savings (0001)", type: "DEPOSITORY", balance: 0 },
    { id: "a2", name: "Checking (0002)", type: "DEPOSITORY", balance: 500 },
    { id: "a3", name: "Old brokerage (0003)", type: "INVESTMENT", balance: 0 },
  ];

  it("labels every hidden account with one shared label and leaves the rest, and their money, alone", () => {
    const out = withHiddenLabel(accounts, new Set(["a1", "a3"]));
    expect(out.map((a) => a.name)).toEqual([HIDDEN_ACCOUNTS_LABEL, "Checking (0002)", HIDDEN_ACCOUNTS_LABEL]);
    expect(out.map((a) => a.balance)).toEqual([0, 500, 0]);
    expect(withHiddenLabel(accounts, new Set())).toEqual(accounts);
  });

  it("keeps a hidden account's money in a goal fund and its name out of the fund's list", () => {
    const named = withHiddenLabel(
      [
        { id: "a1", name: "Old savings (0001)", balance: 250 },
        { id: "a2", name: "Checking (0002)", balance: 500 },
      ],
      new Set(["a1"]),
    );
    const [g] = assessGoals({
      goals: [{ id: "fund", name: "Fund", target: 10_000, cash: true, accountIds: [] }],
      accounts: named,
      cashAccounts: named,
      completeMonthlyNet: [1000, 1000, 1000],
      now: new Date(Date.UTC(2026, 6, 31, 12)),
    });
    expect(g.saved).toBe(750);
    expect(g.accountNames).toEqual(["Checking (0002)"]);
  });

  it("keeps a hidden account's health warning, under the shared label, with the same status", () => {
    const health = [
      {
        connectorType: "SIMPLEFIN" as const,
        trustCard: {} as never,
        status: "WARN" as const,
        reasons: ['"Old savings (0001)" balance hasn\'t updated in 9 days'],
        lastSync: { at: new Date(), ok: true, errorText: null, feedErrors: [] },
        lastSuccessfulSyncAt: new Date(),
        syncOverdue: false,
        accountCount: 2,
        staleAccounts: [{ accountId: "a1", accountName: "Old savings (0001)", balanceDate: new Date(), daysStale: 9 }],
        gappedAccounts: [],
      },
    ];
    const [h] = withHiddenAccounts(health, new Set(["a1"]));
    expect(h.status).toBe("WARN");
    expect(h.reasons).toEqual([`"${HIDDEN_ACCOUNTS_LABEL}" balance hasn't updated in 9 days`]);
    expect(withHiddenAccounts(health, new Set(["a2"]))).toEqual(health);
  });
});
