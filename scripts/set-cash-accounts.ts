import 'dotenv/config';
import { prisma } from '../src/lib/prisma';
import {
  CASH_ACCOUNTS_KEY,
  readCashAccountIds,
  readCashEntries,
  serialiseCashEntries,
  type CashEntry,
} from '../src/lib/ui/liquidity';
import { databaseLabel } from './database-label';

/**
 * Which non-DEPOSITORY accounts count as spendable cash.
 *
 * A brokerage account can hold a money-market balance that is cash in every way
 * that matters for "how long does this last", while still needing to be typed
 * INVESTMENT so net worth keeps using its snapshots instead of reconstructing
 * it from transactions it does not have. Those are two different questions and
 * this answers only the first.
 *
 * Per-instance operator config, so it lives in `Setting` and has to be set once
 * per database — the same rule every other DATA change follows.
 *
 *   npm run accounts:cash
 *   npm run accounts:cash -- --add=<externalId or name fragment>
 *   npm run accounts:cash -- --remove=<externalId or name fragment>
 *   npm run accounts:cash -- --until=<externalId or name fragment> --day=YYYY-MM-DD [--apply]
 *
 * --until is for an account whose cash MOVED OUT (to an account that is cash
 * by type) and whose remainder is invested: it counts as cash through --day
 * and as invested after it, so the months before stay cash in every goal
 * (src/lib/ui/cashHistory.ts), where --remove would rewrite them as invested.
 * It prints what changes and writes only with --apply; --day=none takes the
 * end off again.
 */
function flag(name: string): string | null {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit === undefined ? null : hit.slice(name.length + 3);
}

async function main(): Promise<void> {
  console.log(`\nDatabase: ${databaseLabel()}\n`);

  const accounts = await prisma.account.findMany({ orderBy: { institution: 'asc' } });
  const entries = await readCashEntries(prisma);

  const add = flag('add');
  const remove = flag('remove');
  const until = flag('until');
  const needle = (add ?? remove ?? until)?.toLowerCase() ?? null;

  if (needle !== null) {
    const hits = accounts.filter(
      (a) => a.externalId.toLowerCase().includes(needle) || a.name.toLowerCase().includes(needle),
    );
    if (hits.length !== 1) {
      console.error(
        hits.length === 0
          ? `No account matches "${needle}".`
          : `"${needle}" matches ${hits.length} accounts: ${hits.map((h) => h.name).join(', ')}. Be more specific.`,
      );
      process.exitCode = 1;
      return;
    }
    const target = hits[0];
    if (until !== null) {
      const day = flag('day');
      if (day === null || (day !== 'none' && !/^\d{4}-\d{2}-\d{2}$/.test(day))) {
        console.error('--until needs --day=YYYY-MM-DD (the last day it counted as cash), or --day=none to take the end off.');
        process.exitCode = 1;
        return;
      }
      const entry = entries.find((e) => e.id === target.id);
      if (entry === undefined) {
        console.error(`${target.name} is not counted as cash, so it has nothing to end. --add it first.`);
        process.exitCode = 1;
        return;
      }
      const nextUntil = day === 'none' ? null : day;
      const next = entries.map((e) => (e.id === target.id ? { id: e.id, until: nextUntil } : e));
      console.log(
        `${target.institution} / ${target.name}: counted as cash ${entry.until === null ? 'with no end' : `through ${entry.until}`}` +
          ` -> ${nextUntil === null ? 'with no end' : `through ${nextUntil}, invested after`}`,
      );
      if (!process.argv.includes('--apply')) {
        console.log('\nDry run: nothing written. Add --apply to write it.\n');
      } else {
        await prisma.setting.update({ where: { key: CASH_ACCOUNTS_KEY }, data: { value: serialiseCashEntries(next) } });
        console.log('Written. The goals read it on their next page load; no insight needs regenerating.\n');
      }
    } else {
      const next: CashEntry[] =
        add !== null
          ? entries.some((e) => e.id === target.id)
            ? entries
            : [...entries, { id: target.id, until: null }]
          : entries.filter((e) => e.id !== target.id);
      await prisma.setting.upsert({
        where: { key: CASH_ACCOUNTS_KEY },
        create: { key: CASH_ACCOUNTS_KEY, value: serialiseCashEntries(next) },
        update: { value: serialiseCashEntries(next) },
      });
      console.log(`${add !== null ? 'Added' : 'Removed'}: ${target.institution} / ${target.name}\n`);
    }
  }

  const stored = await readCashEntries(prisma);
  const marked = new Set(await readCashAccountIds(prisma));
  const endOf = (id: string) => stored.find((e) => e.id === id)?.until ?? null;
  console.log('Counted as cash today:');
  for (const a of accounts) {
    const isCash = a.type === 'DEPOSITORY' || marked.has(a.id);
    const ended = endOf(a.id);
    const why =
      a.type === 'DEPOSITORY'
        ? 'by type'
        : marked.has(a.id)
          ? ended === null ? 'marked' : `marked, through ${ended}`
          : ended !== null
            ? `cash through ${ended}, invested since`
            : '';
    console.log(
      `  ${isCash ? '*' : ' '} ${a.type.padEnd(11)} ${String(a.balance).padStart(12)}  ${a.name.slice(0, 38).padEnd(40)} ${why}`,
    );
  }
  const total = accounts
    .filter((a) => a.type === 'DEPOSITORY' || marked.has(a.id))
    .reduce((s, a) => s + Number(a.balance), 0);
  console.log(`\nCash total: ${total.toFixed(2)}`);
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
