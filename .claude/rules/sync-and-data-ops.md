---
paths:
  - "src/lib/sync/**"
  - "src/lib/connectors/**"
  - "src/lib/health/**"
  - "src/lib/rates/**"
  - "src/app/api/cron/**"
  - "src/app/providers/**"
  - "scripts/**"
  - "prisma/**"
  - "vercel.json"
  - "package.json"
---

# Rules: sync & data ops

Evidence: docs/conventions/sync-and-data-ops.md. Read it before changing
anything below; several entries record "tried and failed, don't retry".
Running any of these commands against a database: the `cloud-data-change`
skill; backups and the mirror: `backup-mirror`.

Import and sync:
- CSV running-balance ties break by FILE POSITION, not date alone.
- A SOURCE's own category (a card export's, `sourceCategory`) applies only
  where no rule matched, never to P2P, a transfer or a closed box, and only
  for names in a mapping's MEASURED `categoryMap`; the import and its dry run
  decide it through one function (sync/sourceCategory.ts).
- SimpleFIN timestamps are deliberately left alone — any "fix" moves
  correct dates too.
- CSV backfill: --external-id targets an existing account, --until stops at
  feed coverage AND is the only thing stopping an uncapped import rewriting a
  live balance BACKWARD; overlapping rows NEVER dedupe across sources;
  unroutable rows are skipped and reported.
- import:csv --dry-run is a READ-ONLY BRANCH of the writer, never a second
  pipeline: it shares sync.ts's account lookup and dedupe key, is pinned
  against a real runSync by test, and states what it cannot count (transfer
  pairs, insights) instead of implying zero.
- import:pdf refuses a statement WHOLE unless opening + rows (+ an investment
  statement's PRINTED market change) = closing to the cent and every printed
  total matches its rows; a file holding several accounts is refused whole if
  any fails, and a period OVERLAPPING another for the account is skipped;
  parsers read column
  POSITIONS (a deposit statement's amounts carry no sign), never OCR, never
  an LLM; a new layout starts from pdf:layout, masked by default, and is
  tested on INVENTED lines in its shape, never a real date or cycle. A SCAN
  is OCR'd OUTSIDE the import (pdf:ocr: Tesseract and Poppler, installed by
  the operator; one PDF per statement, pages regrouped by their own header);
  wells-fargo-card reads that text (amounts as a column of their own, paired
  to rows by order; one digit of a post date resolved only where the period
  leaves one possible) and the gate still refuses a misread amount. A date
  misread as another valid date is the one error no check sees: say so. A
  row stored with an EMPTY description (text the layout of the day lost) is
  refilled by repair:statement-text from the same file, by import batch +
  date + amount as a multiset, never a guess between two texts.
- A statement finds its account by the printed LAST FOUR first, then by the
  card's printed NAME (ParsedStatement.cardName, matchByCardName: exactly one
  account of that type at the institution carrying every product word), for
  a card reissued under a new number; two such accounts is no match.
- A statement row stored under ANOTHER source's id matches on account +
  amount + date window as a MULTISET (an INVESTMENT account's on the
  amount's MAGNITUDE: feeds sign its transfers oppositely); a surplus among rows on different days
  is AMBIGUOUS and never added; a row's year is the latest not after the
  closing date. A row dated over 7 days before its period is RE-DATED to the
  opening day (merchant date kept in the description, merchant key read from
  the printed text) and also matches anywhere inside that period.
  Dry run and write share ONE plan (statementImport.ts).
- A statement import never writes an EXISTING Account.balance (an account it
  creates, --create-account, takes its last close): closes become snapshots,
  an account's first statement opening at ZERO with nothing stored before it
  also writes that opening (the account held nothing before it existed); the
  snapshots land BEFORE the rows' sync, which regenerates insights from them,
  and ImportBatch is written LAST so a failed write can simply re-run.
- ONE SYNC AT A TIME: runSync claims Setting `sync.running` by
  compare-and-set with a 5-minute expiry (lock.ts); a refused run throws
  SyncAlreadyRunningError BEFORE it writes a SyncLog.
- Rules run over every WAITING row (AGGREGATOR, no category, no pair), not
  only fresh ones, one updateMany per outcome, so a run killed after its
  insert is finished by the next; a stored box row already TRANSFER is
  skipped, as reapplyRules skips it.
- A connector's `maxHistoryDays` caps the window it is asked for, and the cut
  is a feed warning naming the dates and the CSV import that fills them.
- A RECONNECT's fork is RE-LINKED, never auto-merged (sync/relink.ts): the
  sync records which accounts a polled feed listed (Setting
  sync.feedAccounts); a listed account and an unlisted OLDER one at the same
  institution with the same ACCOUNT NUMBER (the name's trailing digits, never
  its words, which a rename changes; words only for a name with no number), no other
  candidate either way, are OFFERED on /accounts (and accounts:relink). Merge
  keeps the older account, drops copies by overlap.ts (3 days, multiset;
  ambiguous rows kept), gives kept rows the copy's feed id, repoints settings,
  and stores an undo refused once a sync has run since.
- An account whose money moved to a NEW number at the same brokerage is
  COMBINED by the operator (accounts:combine, sync/combine.ts), never offered:
  every row moves (none is a copy; shared feed ids refuse), balances SUM by
  day, the old account's closing run of zeros is DROPPED so the gap carries
  its last real balance, settings repoint, and its feed id joins
  sync.ignoredFeedAccounts, which the sync passes over whole. The kept
  account's ARRIVAL of the old account's money (an unpaired inflow within 3
  days of the old account emptying, within 10% of what left it, exactly one)
  is marked an internal move; `--mark-move=<kept>` does it for a combine
  applied before marks existed.
- "Sync now" refuses from SIMPLEFIN_SYNC_NOW_CAP (20) requests counted today;
  the cron is never capped. Its failures return a sentence (databaseRefusal,
  settleAction), never driver text or the error boundary.
- Provider health derives from LOCAL signals only — no network call on
  launch, ever; staleBalanceDays: 5 is deliberate; a new connector owes a
  trust card in providers.ts.
- INVESTMENT accounts are exempt from transaction-gap detection; balance
  staleness covers them.
- A read-only external data fetch is NOT banned. It must: fetch on SYNC,
  store-then-render, gate on an env var that fails closed, key via env, and
  carry a trust card — and the data-locality invariant gets amended
  deliberately, in writing.
- The FRED rate fetcher is that rule's first instance: rides the sync just
  BEFORE insight regeneration (and skips when insights skip), fails closed
  on a missing FRED_API_KEY (zero calls, zero writes), and NEVER fails the
  sync — failures land in rates.mortgage beside the surviving last
  observation; health reads only the stored observation's age
  (RATE_STALE_DAYS: 7); Overview calls getProviderHealth at scope:
  'accounts' so the card costs it no round trip.
- NO fixed hour is tuned any more (each institution's refresh drifts minutes
  a day): ONE `?nightly=1` cron (04:00) always syncs and regenerates, never
  capped; `?check=HH` crons every two hours reach the feed only when an
  institution's last balance-date plus one cycle has passed (sync/schedule.ts),
  capped per day, under Sync now's cap and a Turso share, skipping
  regeneration when nothing changed. The demo acts on the nightly entry only;
  the 00:00 UTC hour stays free for the backup. Hobby fires ANYWHERE in the
  hour, never early, so a backup meant to hold the nightly sync sits AFTER
  its hour (05:30 UTC in DEPLOY.md).

Two databases (the one-line rule is in CLAUDE.md):
- LOCAL MIRRORS CLOUD, always. Anything touching Turso DATA lands on the cloud
  first and reaches local through the nightly mirror (or db:mirror), PROVED
  equal by fingerprint digests, never assumed. Cloud is the only writer; local
  is a mirror, not a second history — a local write makes the mirror refuse.
- The two databases differ in WHICH ROWS EXIST: before deleting a surface,
  check what the CLOUD has that reaches it.
- Never infer deploy state from the served page or the build id — ask the
  operator to read the Vercel dashboard.

Backups and the mirror:
- The nightly mirror writes local ONLY while local still matches the digests
  recorded after its last mirror (data/backups/mirror-state.json): ROWS in ONE
  transaction, never a file swap (local keeps its migration history), proved
  before commit. A refusal leaves local untouched and WARNs on /providers;
  only db:mirror --confirm replaces a changed local, keeping the old file.
- backup:scheduled (the 00:30 UTC Windows task) is the ONLY writer of Setting
  backup.lastRun: CLOUD first, then — after a successful mirror — to local;
  and only AFTER whole-database fingerprints MATCH;
  a failed run writes no row and deletes nothing, so /providers' backup age
  means nights since the last PROVEN copy. Manual cloud:backup never updates it.
- The canonical ducat-YYYY-MM-DD-HHMM.db name is EARNED by verification:
  both backup scripts copy onto .partial and rename only after checks pass;
  failures quarantine as .unverified. Retention prunes only exact canonical
  names — a failed or crashed run must never leave a file it would count.
- The backup wrapper reads .env.backup EXCLUSIVELY — never .env, never the
  shell. Retention keeps every file on the 14 newest backup DATES plus the
  newest per month beyond, and prunes only after the new backup verified.
- The fingerprint serialisation is PINNED (fingerprintDatabase.test.ts),
  its \x01/\x02 separators included; changing the pinned digest orphans every
  recorded digest, so it is done deliberately or never.

Upgrades and schema:
- Pack drift is counted by pendingPackRules and surfaced on Overview's
  review panel (npm run upgrade); rule changes are never auto-applied.
  Transactions with NO categories count the whole pack as pending.
- npm run upgrade regenerates insights on EVERY real run (MONTH only — what
  screens read) and installs the pack only when rules are pending: it always
  writes rows, Overview's silence speaks for RULES alone, and it runs against
  the CLOUD — a local run would make tonight's mirror refuse. It also
  REAPPLIES every rule and the closed box, pack or no pack.
- SCHEMA is the third upgrade axis: npm run schema:push diffs and only ever
  ADDS; one refusal blocks the whole run; an empty database goes to
  turso:push.
- A new TABLE joins copyDatabase.ts TABLES or every backup and mirror drops
  it; that moves the pinned OVERALL fingerprint, never a table's digest.
  UsageCount alone stays out ON PURPOSE: operational counts every page view
  writes, which a backup fingerprint would race.
- The 00:30 UTC backup builds from the MAIN checkout's schema and TABLES:
  schema work waits in a worktree; cloud AND demo take it BEFORE the merge;
  pull, local schema and one db:mirror --confirm land the same day.
- Whether ADD COLUMN is legal depends on the table having ROWS — the delta
  takes row counts before classifying; Prisma's own diff will DROP what
  schema:push refuses — read its script before running any of it.
- A commit adding a `package.json` script owes README's command table a row in
  the SAME commit — commandTable.test.ts fails otherwise, and its INTERNAL
  list, each entry carrying its reason, is the only exemption.
