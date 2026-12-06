import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Connector, NormalizedAccount, NormalizedTransaction } from '../../types/contracts';
import { PrismaClient } from '../../generated/prisma/client';
import { applyRules, userCategoryRuleFor, type RuleData, type RuleTxn } from './rules';
import { installRulePack, reapplyRules } from './rulePack';
import { runSync } from './sync';
import { detectTransferPairs } from './transfers';

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d, 12));

describe('applyRules', () => {
  const rule = (partial: Partial<RuleData>): RuleData => ({
    id: 'r1', priority: 10, matchField: 'MERCHANT', matchOperator: 'CONTAINS',
    matchValue: 'netflix', setCategoryId: 'cat-subs', setFlow: null, enabled: true,
    ...partial,
  });
  const txn = (partial: Partial<RuleTxn>): RuleTxn => ({
    id: 't1', amount: -15.99, description: 'NETFLIX.COM', normalizedMerchant: 'netflix',
    accountName: 'Checking', categorySource: 'AGGREGATOR',
    ...partial,
  });

  it('applies the highest-priority (lowest number) matching rule', () => {
    const rules = [
      rule({ id: 'low', priority: 20, setCategoryId: 'cat-low' }),
      rule({ id: 'high', priority: 5, setCategoryId: 'cat-high' }),
    ];
    expect(applyRules(rules, [txn({})])).toEqual([
      { txnId: 't1', ruleId: 'high', categoryId: 'cat-high', flow: null },
    ]);
  });

  it('never touches MANUAL categorizations and skips disabled rules', () => {
    expect(applyRules([rule({})], [txn({ categorySource: 'MANUAL' })])).toEqual([]);
    expect(applyRules([rule({ enabled: false })], [txn({})])).toEqual([]);
  });

  it('supports AMOUNT comparisons against the signed amount', () => {
    const bigSpend = rule({ matchField: 'AMOUNT', matchOperator: 'LT', matchValue: '-500', setCategoryId: 'cat-big' });
    expect(applyRules([bigSpend], [txn({ amount: -900 })])).toHaveLength(1);
    expect(applyRules([bigSpend], [txn({ amount: -100 })])).toHaveLength(0);
  });

  // Banks pad descriptions into fixed columns ("ZELLE TO  JANE DOE", "WF Credit
  // Card   AUTO PAY") while every payee string the app derives has its runs
  // collapsed. Matching literally meant a rule the user had just created
  // silently matched nothing.
  it('matches across bank column padding in the description', () => {
    // A TRANSFER rule, because it is the one kind a P2P payment still takes
    // on its own; a category rule only suggests (next block).
    const r = rule({ matchField: 'DESCRIPTION', matchValue: 'zelle to jane doe', setCategoryId: null, setFlow: 'TRANSFER' });
    const padded = txn({ description: 'ZELLE TO  JANE DOE ON 07/18 REF # WFCT0000000C' });
    expect(applyRules([r], [padded])[0]?.flow).toBe('TRANSFER');
  });

  describe('on a P2P payment', () => {
    const zelle = txn({ description: 'ZELLE TO JANE DOE ON 07/18', normalizedMerchant: 'zelle to jane doe' });

    it('never writes a user CATEGORY rule — that becomes a suggestion to confirm', () => {
      const r = rule({ matchField: 'DESCRIPTION', matchValue: 'zelle to jane doe', setCategoryId: 'cat-rent' });
      expect(applyRules([r], [zelle])).toEqual([]);
      expect(userCategoryRuleFor([r], zelle)?.setCategoryId).toBe('cat-rent');
    });

    it('still applies a user TRANSFER rule on its own', () => {
      const r = rule({ matchField: 'DESCRIPTION', matchValue: 'zelle to jane doe', setCategoryId: null, setFlow: 'TRANSFER' });
      expect(applyRules([r], [zelle])).toEqual([{ txnId: 't1', ruleId: 'r1', categoryId: null, flow: 'TRANSFER' }]);
      expect(userCategoryRuleFor([r], zelle)).toBeNull(); // a flow rule suggests no category
    });

    it('applies no pack-band rule, transfer or not', () => {
      const pack = rule({ priority: 250, matchField: 'DESCRIPTION', matchValue: 'zelle', setCategoryId: null, setFlow: 'TRANSFER' });
      expect(applyRules([pack], [zelle])).toEqual([]);
    });

    it('leaves a non-P2P row to category rules exactly as before', () => {
      const r = rule({ matchField: 'DESCRIPTION', matchValue: 'corner cafe', setCategoryId: 'cat-dining' });
      expect(applyRules([r], [txn({ description: 'CORNER CAFE', normalizedMerchant: 'corner cafe' })])[0]?.categoryId).toBe(
        'cat-dining',
      );
    });
  });

  it('still refuses a genuinely different payee', () => {
    const r = rule({ matchField: 'DESCRIPTION', matchValue: 'zelle to jane doe', setCategoryId: 'cat-dining' });
    expect(applyRules([r], [txn({ description: 'ZELLE TO  SMITH JOHN ON 07/19' })])).toEqual([]);
  });

  it('survives malformed user regexes', () => {
    expect(applyRules([rule({ matchOperator: 'REGEX', matchValue: '(' })], [txn({})])).toEqual([]);
  });

  it('can set flow (e.g. force TRANSFER for a known internal payee)', () => {
    const r = rule({ setFlow: 'TRANSFER' });
    expect(applyRules([r], [txn({})])[0].flow).toBe('TRANSFER');
  });

  // Same-account movements (a dividend reinvestment) have no counterparty for
  // transfer-pair detection to find, so classification is the only thing that
  // can keep them out of spending — and they carry no category by convention.
  it('supports flow-only rules that set no category', () => {
    const r = rule({ setCategoryId: null, setFlow: 'TRANSFER' });
    expect(applyRules([r], [txn({})])[0]).toMatchObject({ categoryId: null, flow: 'TRANSFER' });
  });
});

describe('detectTransferPairs', () => {
  const cand = (id: string, accountId: string, date: Date, amount: number) => ({
    id, accountId, date, amount, transferPairId: null,
  });

  it('pairs exact opposite amounts across accounts within the window', () => {
    const pairs = detectTransferPairs([
      cand('out', 'checking', utc(2026, 7, 3), -500),
      cand('in', 'savings', utc(2026, 7, 4), 500),
    ]);
    expect(pairs).toEqual([{ outId: 'out', inId: 'in' }]);
  });

  it('refuses same-account, amount-mismatched, and out-of-window pairs', () => {
    expect(detectTransferPairs([
      cand('a', 'checking', utc(2026, 7, 3), -500),
      cand('b', 'checking', utc(2026, 7, 3), 500),
    ])).toEqual([]);
    expect(detectTransferPairs([
      cand('a', 'checking', utc(2026, 7, 3), -500),
      cand('b', 'savings', utc(2026, 7, 3), 500.01),
    ])).toEqual([]);
    expect(detectTransferPairs([
      cand('a', 'checking', utc(2026, 7, 1), -500),
      cand('b', 'savings', utc(2026, 7, 9), 500),
    ])).toEqual([]);
  });

  it('greedily prefers the nearest date and pairs each side once', () => {
    const pairs = detectTransferPairs([
      cand('out1', 'checking', utc(2026, 7, 3), -500),
      cand('in-far', 'savings', utc(2026, 7, 6), 500),
      cand('in-near', 'savings', utc(2026, 7, 3), 500),
    ]);
    expect(pairs).toEqual([{ outId: 'out1', inId: 'in-near' }]);
  });

  // Two outflows of one amount, one inflow posted beside the LATER outflow.
  // Taking outflows in date order let the earlier one claim it a day away.
  it('lets the nearest pair win across the set, not the earliest outflow', () => {
    const at = (d: number, h: number) => new Date(Date.UTC(2026, 6, d, h));
    const pairs = detectTransferPairs([
      cand('early-out', 'savings', at(3, 5), -250),
      cand('late-out', 'checking', at(4, 12), -250),
      cand('in', 'brokerage', at(4, 5), 250),
    ]);
    expect(pairs).toEqual([{ outId: 'late-out', inId: 'in' }]);
  });

  it('breaks an equal distance on the earlier outflow, whatever order the rows arrive in', () => {
    const rows = [
      cand('out-b', 'savings', utc(2026, 7, 4), -250),
      cand('out-a', 'checking', utc(2026, 7, 2), -250),
      cand('in', 'brokerage', utc(2026, 7, 3), 250),
    ];
    expect(detectTransferPairs(rows)).toEqual([{ outId: 'out-a', inId: 'in' }]);
    expect(detectTransferPairs([...rows].reverse())).toEqual([{ outId: 'out-a', inId: 'in' }]);
  });
});

describe('runSync integration', () => {
  let dir: string;
  let prisma: PrismaClient;

  class FakeConnector implements Connector {
    readonly type = 'SIMPLEFIN';
    constructor(
      private accounts: NormalizedAccount[],
      private txns: NormalizedTransaction[],
    ) {}
    listAccounts(): Promise<NormalizedAccount[]> {
      return Promise.resolve(this.accounts);
    }
    fetchTransactions(since: Date): Promise<NormalizedTransaction[]> {
      return Promise.resolve(this.txns.filter((t) => t.date.getTime() >= since.getTime()));
    }
  }

  const accounts: NormalizedAccount[] = [
    {
      externalId: 'ext-checking', connectorType: 'SIMPLEFIN', institution: 'Test Bank',
      name: 'Checking', type: 'DEPOSITORY', currency: 'USD',
      balance: 4000, balanceDate: utc(2026, 7, 12), isStale: false,
    },
    {
      externalId: 'ext-savings', connectorType: 'SIMPLEFIN', institution: 'Test Bank',
      name: 'Savings', type: 'DEPOSITORY', currency: 'USD',
      balance: 9000, balanceDate: utc(2026, 7, 12), isStale: false,
    },
  ];
  const txn = (
    acct: string, externalId: string, date: Date, amount: number, merchant: string,
  ): NormalizedTransaction => ({
    accountExternalId: acct, externalId, date, amount,
    description: merchant.toUpperCase(), normalizedMerchant: merchant,
    flow: amount >= 0 ? 'INFLOW' : 'OUTFLOW', source: 'SIMPLEFIN',
  });
  const transactions = [
    txn('ext-checking', 't-salary', utc(2026, 7, 1), 3000, 'employer'),
    txn('ext-checking', 't-netflix', utc(2026, 7, 10), -15.99, 'netflix'),
    txn('ext-checking', 't-xfer-out', utc(2026, 7, 3), -500, 'transfer to savings'),
    txn('ext-savings', 't-xfer-in', utc(2026, 7, 4), 500, 'transfer from checking'),
  ];

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'ducat-sync-test-'));
    const url = `file:${join(dir, 'test.db').replace(/\\/g, '/')}`;
    const factory = new PrismaBetterSqlite3({ url });
    const conn = await factory.connect();
    const migrationsDir = join(process.cwd(), 'prisma', 'migrations');
    for (const name of readdirSync(migrationsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
      await conn.executeScript(readFileSync(join(migrationsDir, name, 'migration.sql'), 'utf8'));
    }
    await conn.dispose();
    prisma = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) });

    const subs = await prisma.category.create({ data: { name: 'Subscriptions' } });
    await prisma.rule.create({
      data: {
        priority: 10, matchField: 'MERCHANT', matchOperator: 'CONTAINS',
        matchValue: 'netflix', setCategoryId: subs.id, enabled: true,
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
    rmSync(dir, { recursive: true, force: true });
  });

  it('imports everything through the full pipeline', async () => {
    const result = await runSync(prisma, new FakeConnector(accounts, transactions), { since: utc(2026, 6, 1) });

    expect(result.accountsCreated).toBe(2);
    expect(result.transactionsImported).toBe(4);
    expect(result.snapshotsWritten).toBe(2);
    expect(result.rulesApplied).toBe(1);
    expect(result.transfersLinked).toBe(1);
    expect(result.insights?.created).toBeGreaterThan(0);

    const netflix = await prisma.transaction.findFirstOrThrow({ where: { externalId: 't-netflix' } });
    expect(netflix.categorySource).toBe('RULE');

    const out = await prisma.transaction.findFirstOrThrow({ where: { externalId: 't-xfer-out' } });
    const inn = await prisma.transaction.findFirstOrThrow({ where: { externalId: 't-xfer-in' } });
    expect(out.flow).toBe('TRANSFER');
    expect(out.transferPairId).toBe(inn.id);
    expect(inn.transferPairId).toBe(out.id);

    expect(await prisma.setting.findUnique({ where: { key: 'lastSync:SIMPLEFIN' } })).not.toBeNull();
  });

  // The cron's checks (schedule.ts) pass skipInsightsWhenUnchanged: a check
  // that finds the feed as it was must cost reads, not a regeneration.
  it('skips regeneration on an unchanged run only when asked, and regenerates on a newer balance', async () => {
    const since = utc(2026, 6, 1);
    const same = await runSync(prisma, new FakeConnector(accounts, transactions), { since, skipInsightsWhenUnchanged: true });
    expect(same.balancesAdvanced).toBe(0);
    expect(same.transactionsImported).toBe(0);
    expect(same.insights).toBeNull();

    const nightly = await runSync(prisma, new FakeConnector(accounts, transactions), { since });
    expect(nightly.insights).not.toBeNull();

    const newer = accounts.map((a, i) => (i === 0 ? { ...a, balance: 4100, balanceDate: utc(2026, 7, 13) } : a));
    const moved = await runSync(prisma, new FakeConnector(newer, transactions), { since, skipInsightsWhenUnchanged: true });
    expect(moved.balancesAdvanced).toBe(1);
    expect(moved.insights).not.toBeNull();
  });

  it('persists a SyncLog on success and on failure', async () => {
    const okLogs = await prisma.syncLog.findMany({ where: { ok: true } });
    expect(okLogs.length).toBeGreaterThan(0);

    class BrokenConnector implements Connector {
      readonly type = 'SIMPLEFIN';
      listAccounts(): Promise<NormalizedAccount[]> {
        return Promise.reject(new Error('feed exploded'));
      }
      fetchTransactions(): Promise<NormalizedTransaction[]> {
        return Promise.resolve([]);
      }
      feedWarnings(): string[] {
        return ['Connection to Test Bank may need attention'];
      }
    }
    await expect(runSync(prisma, new BrokenConnector())).rejects.toThrow('feed exploded');

    const failed = await prisma.syncLog.findFirstOrThrow({ where: { ok: false } });
    expect(failed.errorText).toBe('feed exploded');
    expect(failed.feedErrors).toEqual(['Connection to Test Bank may need attention']);
  });

  it('re-sync is idempotent: nothing duplicated, accounts updated in place', async () => {
    const result = await runSync(prisma, new FakeConnector(accounts, transactions), { since: utc(2026, 6, 1) });
    expect(result.accountsCreated).toBe(0);
    expect(result.accountsUpdated).toBe(2);
    expect(result.transactionsImported).toBe(0);
    expect(result.transactionsSkipped).toBe(4);
    expect(await prisma.transaction.count()).toBe(4);
    // Transfer pair intact, not re-linked or duplicated
    const out = await prisma.transaction.findFirstOrThrow({ where: { externalId: 't-xfer-out' } });
    expect(out.flow).toBe('TRANSFER');
    expect(result.transfersLinked).toBe(0);
  });

  // A CSV backfill targets an account a live connector already owns (same
  // externalId, different connectorType). It must fill in history WITHOUT
  // forking a second copy of the account or overwriting the live balance —
  // a no-balance-column export reports 0/isStale, which would zero net worth.
  it('backfills a CSV import into an existing account without clobbering it', async () => {
    class CsvBackfill implements Connector {
      readonly type = 'CSV';
      listAccounts(): Promise<NormalizedAccount[]> {
        return Promise.resolve([
          {
            externalId: 'ext-checking', connectorType: 'CSV', institution: 'Typo Bank',
            name: 'Renamed By Import', type: 'DEPOSITORY', currency: 'USD',
            balance: 0, balanceDate: utc(2026, 1, 31), isStale: true,
          },
        ]);
      }
      fetchTransactions(): Promise<NormalizedTransaction[]> {
        return Promise.resolve([
          { ...txn('ext-checking', 'csv-old-1', utc(2026, 2, 3), -42, 'old coffee'), source: 'CSV' },
        ]);
      }
    }

    const before = await prisma.account.findFirstOrThrow({ where: { externalId: 'ext-checking' } });
    const result = await runSync(prisma, new CsvBackfill(), { since: new Date(0) });

    expect(result.accountsCreated).toBe(0); // merged, not duplicated
    expect(await prisma.account.count({ where: { externalId: 'ext-checking' } })).toBe(1);

    const after = await prisma.account.findFirstOrThrow({ where: { externalId: 'ext-checking' } });
    expect(Number(after.balance)).toBe(Number(before.balance)); // live balance survives
    expect(after.name).toBe(before.name); // identity not renamed by the import
    expect(after.institution).toBe(before.institution);
    expect(after.connectorType).toBe('SIMPLEFIN'); // still owned by the live feed

    const backfilled = await prisma.transaction.findFirstOrThrow({ where: { externalId: 'csv-old-1' } });
    expect(backfilled.accountId).toBe(before.id); // history landed in the same account
  });

  // The FRED rate fetch rides the pipeline just before insight regeneration.
  // Two contracts: absent key means NO network call at all (the gate fails
  // closed), and a failing fetch NEVER fails the sync — it records itself in
  // the Setting the fetcher owns and the pipeline finishes green.
  describe('mortgage-rate fetch riding the sync', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    });

    it('makes no fetch at all without FRED_API_KEY', async () => {
      vi.stubEnv('FRED_API_KEY', '');
      const spy = vi.fn<typeof fetch>();
      vi.stubGlobal('fetch', spy);
      const result = await runSync(prisma, new FakeConnector(accounts, transactions), {
        since: utc(2026, 6, 1),
      });
      expect(result.insights).not.toBeNull();
      expect(spy).not.toHaveBeenCalled();
      expect(await prisma.setting.findUnique({ where: { key: 'rates.mortgage' } })).toBeNull();
    });

    it('a failing rate fetch records itself and leaves the sync green', async () => {
      vi.stubEnv('FRED_API_KEY', 'test-key');
      const failing = vi.fn<typeof fetch>(() => Promise.reject(new Error('network down')));
      vi.stubGlobal('fetch', failing);
      const result = await runSync(prisma, new FakeConnector(accounts, transactions), {
        since: utc(2026, 6, 1),
      });
      expect(result.insights).not.toBeNull(); // pipeline completed
      expect(failing).toHaveBeenCalledTimes(1);
      const row = await prisma.setting.findUniqueOrThrow({ where: { key: 'rates.mortgage' } });
      const stored = JSON.parse(row.value) as {
        observation: unknown;
        lastError: { message: string } | null;
      };
      expect(stored.observation).toBeNull();
      expect(stored.lastError?.message).toContain('network down');
      const log = await prisma.syncLog.findFirstOrThrow({ orderBy: { finishedAt: 'desc' } });
      expect(log.ok).toBe(true); // the failure never reached the SyncLog
    });

    it('skipInsights also skips the rate fetch — batched imports fetch once at the end', async () => {
      vi.stubEnv('FRED_API_KEY', 'test-key');
      const spy = vi.fn<typeof fetch>();
      vi.stubGlobal('fetch', spy);
      await runSync(prisma, new FakeConnector(accounts, transactions), {
        since: utc(2026, 6, 1),
        skipInsights: true,
      });
      expect(spy).not.toHaveBeenCalled();
    });
  });
});

// Fidelity sweeps every cash arrival into the account's core money-market
// position with a POSITIVE "PURCHASE INTO CORE ACCOUNT" line for the same total,
// on the same day. Unmarked, it tied with the real deposit for the funding
// account's debit and counted as income. The sweep is fed FIRST so that, without
// the pack rule, it is the candidate pairing reaches first — the full pack is
// installed so this exercises the rule exactly as it ships.
describe('runSync: the sweep into the core position', () => {
  let dir: string;
  let prisma: PrismaClient;

  const day = utc(2026, 7, 15);
  const accounts: NormalizedAccount[] = [
    {
      externalId: 'ext-checking', connectorType: 'SIMPLEFIN', institution: 'Test Bank',
      name: 'Checking', type: 'DEPOSITORY', currency: 'USD',
      balance: 4000, balanceDate: day, isStale: false,
    },
    {
      externalId: 'ext-brokerage', connectorType: 'SIMPLEFIN', institution: 'Fidelity Investments',
      name: 'Brokerage', type: 'INVESTMENT', currency: 'USD',
      balance: 9000, balanceDate: day, isStale: false,
    },
  ];
  const txn = (
    acct: string, externalId: string, amount: number, description: string, merchant: string,
  ): NormalizedTransaction => ({
    accountExternalId: acct, externalId, date: day, amount, description, normalizedMerchant: merchant,
    flow: amount >= 0 ? 'INFLOW' : 'OUTFLOW', source: 'SIMPLEFIN',
  });
  const transactions = [
    txn('ext-checking', 't-salary', 3000, 'EMPLOYER PAYROLL', 'employer'),
    txn('ext-brokerage', 't-core', 500, 'PURCHASE INTO CORE ACCOUNT FIDELITY GOVERNMENT CASH RESERVES (FDRXX) (Cash)', 'fidelity'),
    txn('ext-brokerage', 't-eft-in', 500, 'Electronic Funds Transfer Received (Cash)', 'fidelity'),
    txn('ext-checking', 't-eft-out', -500, 'EFT TO BROKERAGE', 'eft to brokerage'),
  ];

  class SweepConnector implements Connector {
    readonly type = 'SIMPLEFIN';
    listAccounts(): Promise<NormalizedAccount[]> {
      return Promise.resolve(accounts);
    }
    fetchTransactions(since: Date): Promise<NormalizedTransaction[]> {
      return Promise.resolve(transactions.filter((t) => t.date.getTime() >= since.getTime()));
    }
  }

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'ducat-sweep-test-'));
    const url = `file:${join(dir, 'test.db').replace(/\\/g, '/')}`;
    const factory = new PrismaBetterSqlite3({ url });
    const conn = await factory.connect();
    const migrationsDir = join(process.cwd(), 'prisma', 'migrations');
    for (const name of readdirSync(migrationsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
      await conn.executeScript(readFileSync(join(migrationsDir, name, 'migration.sql'), 'utf8'));
    }
    await conn.dispose();
    prisma = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) });
    await installRulePack(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
    rmSync(dir, { recursive: true, force: true });
  });

  it('pairs the deposit with its debit, leaves the sweep TRANSFER and unpaired, and keeps it out of income', async () => {
    const result = await runSync(prisma, new SweepConnector(), { since: utc(2026, 7, 1) });
    expect(result.transfersLinked).toBe(1);

    const byExternalId = (externalId: string) => prisma.transaction.findFirstOrThrow({ where: { externalId } });
    const debit = await byExternalId('t-eft-out');
    const deposit = await byExternalId('t-eft-in');
    const sweep = await byExternalId('t-core');

    expect(debit.transferPairId).toBe(deposit.id);
    expect(deposit.transferPairId).toBe(debit.id);
    expect(sweep.flow).toBe('TRANSFER');
    expect(sweep.categorySource).toBe('RULE');
    expect(sweep.transferPairId).toBeNull();

    const cashFlow = await prisma.insight.findFirstOrThrow({ where: { type: 'CASH_FLOW_TREND', period: '2026-07' } });
    expect((cashFlow.payload as { income: number }).income).toBe(3000); // the salary alone
  });
});

// Money moved on through a middle account: savings to checking one evening,
// checking to a brokerage the next morning, all of one amount. Checking's two
// legs carry the brokerage's ACH name, which a user rule marks TRANSFER. Left
// out of pairing, they let the savings outflow pair with the brokerage deposit,
// so the wrong account was judged to fund the brokerage. Offered, each leg
// meets the row posted beside it. A core sweep of the same amount on the
// savings account (a cash account the box does not cover) stays out.
describe('runSync: rule transfers on cash accounts are offered to pairing', () => {
  let dir: string;
  let prisma: PrismaClient;
  let movesId: string;

  const at = (d: number, h: number) => new Date(Date.UTC(2026, 7, d, h));
  const accounts: NormalizedAccount[] = [
    { externalId: 'ext-checking', connectorType: 'SIMPLEFIN', institution: 'Test Bank', name: 'Checking 0001', type: 'DEPOSITORY', currency: 'USD', balance: 2000, balanceDate: at(12, 12), isStale: false },
    { externalId: 'ext-savings', connectorType: 'SIMPLEFIN', institution: 'Test Brokerage', name: 'Savings 0002', type: 'DEPOSITORY', currency: 'USD', balance: 6000, balanceDate: at(12, 12), isStale: false },
    { externalId: 'ext-brokerage', connectorType: 'SIMPLEFIN', institution: 'Test Brokerage', name: 'Brokerage 0003', type: 'INVESTMENT', currency: 'USD', balance: 9000, balanceDate: at(12, 12), isStale: false },
  ];
  const txn = (acct: string, externalId: string, date: Date, amount: number, description: string): NormalizedTransaction => ({
    accountExternalId: acct, externalId, date, amount, description, normalizedMerchant: description.toLowerCase(),
    flow: amount >= 0 ? 'INFLOW' : 'OUTFLOW', source: 'SIMPLEFIN',
  });
  const transactions = [
    txn('ext-savings', 't-savings-out', at(3, 5), -375, 'Electronic Funds Transfer Paid (Cash)'),
    txn('ext-checking', 't-checking-in', at(3, 12), 375, 'ACME BKG SVC MONEYLINE 0002'),
    txn('ext-brokerage', 't-brokerage-in', at(4, 5), 375, 'Electronic Funds Transfer Received (Cash)'),
    txn('ext-checking', 't-checking-out', at(4, 12), -375, 'ACME BKG SVC MONEYLINE 0003'),
    // A sweep on the savings account in the same window, of the same amount.
    txn('ext-savings', 't-sweep', at(3, 12), 375, 'REDEMPTION FROM CORE ACCOUNT ANYFUND MONEY MARKET (Cash)'),
  ];

  class ChainConnector implements Connector {
    readonly type = 'SIMPLEFIN';
    constructor(private txns: NormalizedTransaction[]) {}
    listAccounts(): Promise<NormalizedAccount[]> {
      return Promise.resolve(accounts);
    }
    fetchTransactions(since: Date): Promise<NormalizedTransaction[]> {
      return Promise.resolve(this.txns.filter((t) => t.date.getTime() >= since.getTime()));
    }
  }

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'ducat-chain-test-'));
    const url = `file:${join(dir, 'test.db').replace(/\\/g, '/')}`;
    const factory = new PrismaBetterSqlite3({ url });
    const conn = await factory.connect();
    const migrationsDir = join(process.cwd(), 'prisma', 'migrations');
    for (const name of readdirSync(migrationsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
      await conn.executeScript(readFileSync(join(migrationsDir, name, 'migration.sql'), 'utf8'));
    }
    await conn.dispose();
    prisma = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) });
    await installRulePack(prisma);
    // The operator's own rule: a transfer that also files the moves together.
    movesId = (await prisma.category.create({ data: { name: 'Account moves' } })).id;
    await prisma.rule.create({
      data: {
        priority: 50, matchField: 'DESCRIPTION', matchOperator: 'CONTAINS',
        matchValue: 'moneyline', setCategoryId: movesId, setFlow: 'TRANSFER', enabled: true,
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
    rmSync(dir, { recursive: true, force: true });
  });

  const byExternalId = (externalId: string) => prisma.transaction.findFirstOrThrow({ where: { externalId } });

  it('pairs each leg with the one posted beside it', async () => {
    const result = await runSync(prisma, new ChainConnector(transactions), { since: at(1, 0) });
    expect(result.transfersLinked).toBe(2);

    const savingsOut = await byExternalId('t-savings-out');
    const checkingIn = await byExternalId('t-checking-in');
    const checkingOut = await byExternalId('t-checking-out');
    const brokerageIn = await byExternalId('t-brokerage-in');
    expect(savingsOut.transferPairId).toBe(checkingIn.id);
    expect(checkingIn.transferPairId).toBe(savingsOut.id);
    expect(checkingOut.transferPairId).toBe(brokerageIn.id);
    expect(brokerageIn.transferPairId).toBe(checkingOut.id);
    expect(savingsOut.flow).toBe('TRANSFER');

    // The rule's own writes stand: pairing only named the other side.
    expect([checkingIn.categoryId, checkingIn.categorySource]).toEqual([movesId, 'RULE']);
    expect([checkingOut.categoryId, checkingOut.categorySource]).toEqual([movesId, 'RULE']);

    // The sweep moves nothing and meets nothing.
    const sweep = await byExternalId('t-sweep');
    expect([sweep.flow, sweep.transferPairId]).toEqual(['TRANSFER', null]);
  });

  it('never undoes a pair it already won, on a later sync or a reapply of the rules', async () => {
    const result = await runSync(prisma, new ChainConnector(transactions), { since: at(1, 0) });
    expect(result.transfersLinked).toBe(0);
    await reapplyRules(prisma);
    const checkingIn = await byExternalId('t-checking-in');
    expect(checkingIn.transferPairId).toBe((await byExternalId('t-savings-out')).id);
    expect(checkingIn.flow).toBe('TRANSFER');
  });

  it('never offers a MANUAL row, rule transfer or not', async () => {
    const out = txn('ext-checking', 't-manual-out', at(8, 12), -180, 'ACME BKG SVC MONEYLINE 0002');
    const inn = txn('ext-savings', 't-manual-in', at(8, 14), 180, 'Electronic Funds Transfer Received (Cash)');
    await runSync(prisma, new ChainConnector([out]), { since: at(7, 0) });
    const decided = await byExternalId('t-manual-out');
    await prisma.transaction.update({ where: { id: decided.id }, data: { categorySource: 'MANUAL', flow: 'OUTFLOW', categoryId: null } });

    const result = await runSync(prisma, new ChainConnector([out, inn]), { since: at(7, 0) });
    expect(result.transfersLinked).toBe(0);
    const after = await byExternalId('t-manual-out');
    expect([after.flow, after.categorySource, after.transferPairId]).toEqual(['OUTFLOW', 'MANUAL', null]);
  });
});
