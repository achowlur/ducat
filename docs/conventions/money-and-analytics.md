# Ducat — money & analytics conventions

> Figures in this file are not real. Those present at publication are scaled by one unrecorded constant, so their ratios are exact; any added since are invented. See [publishing.md](publishing.md).

Moved VERBATIM from CLAUDE.md on 2026-08-01 (the split). This file holds the
full evidence — what each rule cost and why alternatives failed. The one-line
enforceable rules live in CLAUDE.md and point here. Additions follow the same
contract: rule line in CLAUDE.md, evidence here, never both in one place.

- MANUAL categorization is sacred, and rules are not the only thing that can
  overwrite it. Transfer-pair detection rewrites flow to TRANSFER and nulls the
  category, so it EXCLUDES manually-categorized rows: a $139.95 dinner you
  categorized and a $139.95 repayment two days later look exactly like a transfer
  pair, and the expense would vanish from every spending total. Any future path
  that rewrites flow/category must make the same exclusion.
- Analyzers legitimately emit NOTHING (net worth refuses periods it can't know;
  a CSV-only import writes no BalanceSnapshot at all), so every consumer must
  survive an empty series. `/trends` returned a 500 on first run because
  `NetWorthChart` indexed `months[-1]` and took `Math.max()` of an empty array,
  and the page gated on SPENDING_BY_CATEGORY while net worth comes from a
  different insight type. Guard the series, don't assume the gate covers it.
- Reimbursements can push a category NEGATIVE (deliberate, and tested), and
  three money bugs grew out of that one fact. (1) Shares and arcs divide by
  `drawable`, the categories with net spending — a negative shrinks the
  denominator while drawing no arc, so slices summed past 100% and overlapped.
  (2) Every PRINTED total is the net `totalSpending` that /insights and the
  cash-flow row report; printing `drawable` as the donut headline gave June two
  totals ($3,535.25 on /trends, $3,125.52 on /insights). Both donuts now come
  from `ui/spendingBreakdown.ts` so the two screens cannot drift again.
  (3) `pctDelta` returns null when EITHER operand crosses zero — a sign flip is
  not a percentage change, but it rendered as one in the boldest style on the
  page ("Rent & Housing ×13.4", from June's −$409.73 refund). Category lists
  still show negatives honestly; a negative shows "—" for share, while
  "new" keeps its own meaning of no prior row at all.
  The guard shipped against the DIVISOR alone (`previous <= 0`) and the mirror
  case survived it for two months, because the fix was written from the example
  rather than from the arithmetic. A POSITIVE base with a NEGATIVE current is
  the same flip walked the other way: October 2025's Rent & Housing came to
  −$3,353.00 against a positive September and printed **−127.80%** — a spending
  cut of more than 100%, in `font-semibold text-pos`, the loudest green on the
  page, i.e. the strongest "improvement" signal on /trends sitting on a row
  whose own figure was negative. You cannot reduce spending by more than you
  spent. `current < 0` now returns null too (2026-08-03), which also covers
  `cashFlow.ts`'s income/spending deltas, where the same division was reachable
  in a net-refund month and would have read as prose.
  A third refusal needed a third WORD, not a third use of the dash. `vs prev`
  and `Share` sit in adjacent cells and "—" already meant "this category ended
  in credit" in the second; reusing it for "the current period ended in credit"
  in the first would have made one glyph mean three things across two columns
  with no key on the page. So /trends now distinguishes them in words: `new`
  (no prior row at all), `—` (prior base not positive, nothing to divide by),
  `refunded` (current period ended in credit). The em dash's own overload
  across the two columns is still open — see docs/backlog.md.
  SETTLED BY REMOVAL 2026-10-03: the Trends rebuild dropped the `vs prev` and
  `Share` columns, and a change is printed in DOLLARS ("$from → $to"), so the
  glyph no longer carries any of these meanings there.
- Net worth history requires SNAPSHOTS, not transactions. `balanceAt`
  (insights/netWorth.ts) returns `known:false` for an INVESTMENT account with no
  snapshot at/before the date, and `computeNetWorthGrowth` emits NOTHING for a
  period it can't fully know — a net worth missing an account is not a smaller
  net worth, it's a wrong one. Reason: market movement leaves no transaction and
  every "YOU BOUGHT" is cash leaving with no entry for what it bought, so
  rolling today's balance backward through trades fabricates the past (it once
  reported net worth DECLINING from $707.54k in 2024-06 to $684.22k today, the
  opposite of the truth). Rolling one FORWARD is the same fiction, so a
  snapshot only counts for a period if it falls INSIDE that period
  (`investmentSnapshotNotBefore`) — carrying an August month-end into September
  ignores a month of market movement. Cash/credit are exempt: transactions
  fully explain them. So ONE month-end snapshot per investment account unlocks
  exactly that month; `npm run import:balances -- --template` emits a fill-in
  template for every uncovered month (usage in the script's own header). History
  otherwise grows one snapshot per sync. `marketGains` only computes once two
  consecutive periods are snapshot-backed.
  ONE CARRY IS NO FICTION: ZERO. Adding a CLOSED brokerage account (from its
  statements) would otherwise have erased net worth for every month after it
  closed, since it never gets another snapshot. Rolling forward is a fiction
  because the market moves a holding; an empty account has none. So an
  investment account whose last snapshot is ZERO, with no transaction of its
  own since, is known to be zero; any money in since makes it unknown again.
- NET WORTH DRAWS WHAT IT KNOWS AND SAYS THE REST (2026-10-15, the
  operator's decision, AMENDING the entry above). Once statement history
  arrived, the all-or-nothing rule threw away most of it: a month appeared
  only if every account had a snapshot inside it, so one recently opened
  account hid every month before it, and a quiet month (a brokerage sends no
  statement for a month without activity) hid that month. Measured on a copy
  of the real database: most of the months the statements cover went
  undrawn under the old rule, and every one is drawn under the new, none
  leaving an account out. The new contract, in `balanceAt`:
  (1) an investment value with no snapshot in the period is CARRIED: the last
  snapshot plus the money that CROSSED the account since (`crossingAmount`,
  the same wording rules as the flows), flagged estimated and carried, so
  only that month's market movement goes unseen, which is the error the old
  rule existed to avoid and is now stated instead of avoided; (2) a last
  snapshot of ZERO with nothing since stays exactly zero (a closed account);
  (3) ANY account before an OPENING-ZERO snapshot (import:pdf writes one when
  a first statement opens at zero) is exactly zero, which also stopped a card
  opened years into the history being "reconstructed" before it; (4) anything else is
  unknown, and the month LEAVES IT OUT by name (`excludedAccountIds`) rather
  than being dropped. Growth and market gains compare two months only over
  the same accounts: an account entering the sum is neither growth nor gain.
  Still never: rolling a brokerage value through its TRADES. The demo is
  unchanged on purpose: it gives every account a value in every month (see
  ui-and-pages, THE DEMO DATA, item c), so none of these states appears there.
- `investmentNetFlows` counts ONLY money crossing an investment account's
  boundary. Buys, sells, dividends and reinvestments move nothing in or out, and
  counting them turned a real ~$2.5k month into a reported $64.79k one. Classified
  by excluding internal verbs (a small stable set) rather than listing transfer
  descriptors (which vary by institution), so anything unrecognised counts as a
  flow and understates gains rather than inflating them. DIRECTION comes from the
  wording, not the sign: the same monthly transfer arrives +1400 from Fidelity's
  CSV and -1400 from SimpleFIN, so only the magnitude is trusted.
  A STATED DIRECTION OUTRANKS A PURPOSE WORD (2026-10-15). Funding an IRA from
  a brokerage prints, on the brokerage's statement, "X00-000000-0PRIOR
  CONTRIBUTION Transferred To". Inbound wording was tested first, so
  "contribution" read it as money ARRIVING, and the IRA's own "Prior
  Contribution" line arrived too: one move between two of the operator's
  accounts counted as a deposit twice its size, and the month's market
  movement was charged the difference (a few thousand dollars of real loss
  printed as several times that). "Transferred to/from" is the statement's own
  account of which way the money went; "contribution", "distribution" and
  "deposit" name what it was FOR, which can sit on either side. The stated
  phrase now decides first, and the purpose words only when no direction is
  stated. Found by importing the statements that carried the move, before any
  of it reached the cloud; it was the only investment row of hundreds whose
  reading changed.
- Sources disagree, so never trust one connector's convention alone. Fidelity's
  CSV and SimpleFIN sign the identical transfer oppositely; SimpleFIN reports
  trades as plain OUTFLOWs while the CSV mapping flags them TRANSFER. Anything
  that reads transaction amounts for an investment account must be robust to
  both.
- The sweep into a Fidelity account's core money-market position is INTERNAL
  activity — not income, and not a transfer between accounts (2026-09-16).
  After every cash arrival the SimpleFIN feed adds a line "PURCHASE INTO CORE
  ACCOUNT <core fund> (Cash)", payee Fidelity, sometimes marked "MORNING
  TRADE", for the same total as the cash that arrived. It is the movement the
  pack already marks TRANSFER when it arrives worded "REINVESTMENT": cash
  changing form inside one account, crossing no boundary. The two wordings
  disagree on the SIGN between accounts — the reinvestment line arrives
  negative, the core purchase positive — so nothing about the sign identifies
  it, and nothing covered the second wording. Unmarked, each sweep did damage
  three ways: it counted as INCOME in the cash-flow trend; it counted as money
  CROSSING the boundary in the net-worth attribution, understating market
  gains; and it was a transfer-pair CANDIDATE, the same amount on the same day
  in another account from the funding debit, tying with the real deposit — so
  pairing could link the debit to the sweep and leave the deposit counted as
  income instead. Fixed by the WORDS: a flow-only DESCRIPTION rule beside the
  reinvestment one (whose shipped value is never edited), and "purchase into
  core" among netWorth's internal-activity verbs. Rules run before pairing and
  pairing skips rows already TRANSFER, so a sweep classified at import leaves
  the candidate set and the debit can only meet the deposit. History is only
  partly repaired by installing the rule: `npm run upgrade` reclassifies every
  sweep that sat unpaired, but reapplying rules never touches a transfer pair,
  so a debit already linked to a sweep stays linked and its deposit stays
  income until that pair is undone.
  The same sweep on a CASH account (2026-11-28): a savings account opened at
  the brokerage, typed DEPOSITORY, whose feed began a few days after its
  opening deposits and their sweep into the core fund. The balance the feed
  reports INCLUDES the core fund, so the sweep moves nothing, but a cash
  balance before its first snapshot is rolled back through its rows, and
  the sweep row read as the whole deposit leaving: the account held its
  opening balance in every month back to the start of the record, and twice
  it on the days between, so every past month's net worth rose by the
  account's size the night it first synced. Fixed by the words again:
  `isCoreSweep` (netWorth.ts, "purchase into core" and "redemption from
  core") is skipped when a cash balance rolls in either direction, and by
  the daily line's postingLag, which read the balance against the day's
  rows the same way. Market figures never moved: the account is not an
  investment account. Insights regenerate with the next sync.
  The sweep's reverse on that cash account (2026-12-06): "REDEMPTION FROM
  CORE ACCOUNT <core fund>" had no rule, and the fund's name ends "MONEY
  MARKET", so the generic `\bmarket\b` rule at 990 filed it as groceries. A
  flow-only pack rule at 202 now marks it TRANSFER, beside 201's purchase
  wording (never an edit of it). Pairing never sees it either way: its words
  are in the internal-activity pattern.
- PAIRING OFFERS A CASH ROW A RULE ALREADY MADE A TRANSFER (2026-12-06), and
  the NEAREST pair wins across the whole set. Observed on a copy of the real
  database: money moved savings to checking one evening and checking to a
  brokerage the next morning, one amount throughout. Checking's two legs
  carried the brokerage's ACH name, which an operator rule marks TRANSFER, so
  candidates were "not a transfer yet, or inside the box" and neither leg was
  offered. The savings outflow paired with the brokerage's deposit a day away:
  the wrong account was judged to fund the brokerage, and had the deposit been
  absent the savings outflow would have counted as spending. Offering a rule
  transfer cannot hide spending (it is excluded already) and the
  internal-activity words still keep sweeps out, on a cash account as in the
  box. Two guards came with it: a row already TRANSFER keeps what its rule
  wrote, only its partner is named; and a rule decision's UNDO skips a row
  paired since the snapshot, or it would write half a pair back to spending.
  Pairing was also order-dependent: outflows were taken in date order, each
  claiming its own nearest inflow, so an earlier outflow could take an inflow
  posted beside a later one. Every candidate edge is now sorted by distance
  (ties: earlier outflow, earlier inflow, input order). Measured over the
  copy's unpaired history (simulation only; a sync pairs inside its own window
  and history is not re-paired): the old candidate set found no pair left,
  the new one ~215, almost all a rule transfer meeting its other side (card
  payments, the monthly brokerage funding). Nine turned an ordinary row into a
  transfer, every one a card account's "ONLINE PAYMENT" inflow meeting the
  bank's rule-marked payment to it: card payments that had been counted as
  inflows. A pair already won stays won; a wrong one is released by hand.
- Anomaly baselines use only periods where the category actually had spending
  (`anomalies.ts`). Counting empty periods as $0 makes the median 0 for any
  category whose data starts partway through history — which, with accounts
  reaching back different distances, was everything — so every ordinary month
  scored as an infinite deviation and reported "vs $0 in a typical month".
  Rent, the most predictable expense there is, was flagged every month.
- Anomalies RANK, they don't threshold. `deviation` decides which one survives
  and the threshold only decides eligibility: `maxPerBaseline: 1` reports the
  most unusual transaction per category (per merchant when uncategorized) per
  period, ties broken on amount because a constant history caps every z at 99.
  Before that the analyzer emitted everything above the line, which on real data
  meant 114 of 132 transaction anomalies were Dining and one month had six
  restaurant meals. The composition was HONEST — 321 of 470 outflows were Dining
  — so no statistic fixed it: higher z, p90, p95 and absolute floors all left
  Dining at 76-86%, and the tighter ones destroyed the findings worth having
  (p95 dropped a $1707.95 one-off; a $100 floor dropped a $95 annual card fee AND a
  $186.6 advisory fee). Also: displayed magnitude is a RANK, not a ratio —
  `percentileOfHistory` renders as "higher than 96% of your Dining" via
  `higherThan()`, rounded DOWN. "4.3× typical" invited reading the median as what
  a dinner costs when 56% of Dining is under $51.83. Tried and failed, don't retry:
  preferring a transaction's own MERCHANT history over its category moved 51 to
  50, because dining spreads across many restaurants and almost none reaches
  five prior visits.
- Anomalies also need a RANK GATE, because a robust z-score assumes ONE
  population and a category can be two. Moving a rent portal's $7.78 convenience
  fee into Rent & Housing left 12 fees beside 11 rents; the median ($170.02)
  described neither, so every rent scored z=36 against a "typical" of $88.95
  and was reported as extraordinary — the exact symptom the active-period
  baseline rule was written to kill, arriving by a different route.
  `minPercentile: 0.85` is an ELIGIBILITY gate and changes no ranking: z still
  picks the winner per baseline, and anything both unusual AND rare is
  untouched. Measured over 2638 real transactions it takes rent from 9 findings
  to 1 — a $4,773.73 payment genuinely higher than 90% of its category — while
  keeping the $1707.95 one-off and the $186.6 advisory fee. 0.9 kills the advisory fee,
  which is why the bar is not higher. It is also self-consistency: the UI prints
  the percentile AS the justification, so a finding reading "higher than 67% of
  your Rent & Housing" was refuting its own headline. Tried and failed first,
  don't retry: LOG-SPACE median/MAD. It is the theoretically appealing fix for
  a heavy-tailed multiplicative quantity, and it destroys the good findings
  before it touches rent — at z>=2.5 rent goes but the $1707.95 one-off and the $186.6
  advisory fee go with it, and at z>=2.0 rent survives all 9 times.
- A coverage gap is TWO claims, not one, and `CoverageNotice` made only the
  harsher one. An account that STARTED MID-PERIOD is in the totals and known to
  the penny — nothing is missing, the period merely is not comparable with
  earlier ones. An account with NO DATA for the period understates it by an
  amount nobody can compute. The first version said "totals here exclude
  <account>", which was FALSE for the first case, and reported a COUNT of
  accounts rather than an amount — so a transit card holding $104.32 of a
  $11,009.59 month raised the same amber banner a missing mortgage would.
  `periodCoverage` now classifies each gap and sums the known contribution;
  only NO_DATA earns amber. Report dollars, not account counts: the magnitude
  is what tells the reader whether to care, and it needs no tuned threshold to
  decide for them.
- Data coverage (`src/lib/insights/coverage.ts`): accounts have different
  history depths (a 90-day feed vs an 18-month CSV vs 5 years of brokerage
  history), so periods before an account's first transaction are UNDERSTATED,
  and the month its history starts looks like a spending spike that never
  happened. `periodCoverage` quantifies this and `CoverageNotice`
  surfaces it on Trends/Insights — visibly incomplete beats silently wrong.
  An account counts as covering a period only if its first transaction is at
  or before the period START (mid-period starts are partial).
- Reimbursement suggestions lead with AMOUNT evidence (exact, clean 1/n, or a
  rounded ≈1/n — people send $62.2 for a $61.55 share); date proximity only breaks
  ties. Ranking by date alone put last night's rent above the dinner a $116.63 Zelle
  actually repaid. Categories in `UNSPLITTABLE` are denied split evidence:
  arithmetic can't tell "1/5 of a dinner" from "1/6 of a tax bill".
- Trip grouping (2026-08-02) exists to answer "what did the March trip cost"
  without any month lying, and the whole design is that it is a VIEW: one
  nullable `groupLabel` on Transaction — deliberately the exact shape
  `schema:push` can ADD to a populated table (nullable, no default; the
  delta classifies additive at any row count, twice-derived independently)
  — read by nothing in `insights/`. The spine test
  (`sync/groupLabel.test.ts`) seeds a database through runSync, snapshots
  generateInsights output and every spendingBreakdown, tags rows of every
  shape (RULE, MANUAL, both transfer sides, a linked reimbursement, a
  second month), regenerates, and asserts deep-equal — and it now STATES
  which analyzer types its fixture empirically pins (CASH_FLOW_TREND,
  NET_WORTH_GROWTH, SPENDING_BY_CATEGORY); the anomaly/recurring family is
  protected by the zero-reads grep discipline, and if that type set ever
  moves the boundary moved with it — re-decide, don't just update the list.
  The undo half was made testable by extracting `restoreTransactions` into
  rulePack.ts: the restore writes exactly categoryId/categorySource/flow,
  so the snapshot deliberately does NOT carry groupLabel — a tag applied
  between a bulk decision and its undo survives the undo, the
  MANUAL-is-sacred reasoning pointed the other way, and the adversarial
  review found no reachable sequence that loses a tag (the only writer is
  setTransactionGroup; dedup never touches an existing row). TRANSFER rows
  may carry a tag; the band and the TRIPS section sum the signed net of the
  rows their own view shows, transfers included, because a summary that
  disagrees with the table under it is the two-totals bug — and each says
  so in words while spending analytics keep excluding those rows entirely.

- A REPAYMENT CAN COME FIRST (2026-09-18). A friend Zelled their share of
  something before the operator paid for it, and the repayment could not be
  linked: the picker offered only expenses from 45 days before the inflow to
  3 days after it, and the ranker zeroed any expense more than 3 days after,
  so the later charge never appeared. The link action itself never checked
  dates — only the suggestions stood in the way.
  The lead is now REPAYMENT_LEAD_DAYS = 30, owned by the ranker
  (insights/suggestReimbursements.ts) and re-exported as REIMBURSE_LEAD_DAYS
  for the page's pool query and the on-open action, so what is fetched and
  what can score cannot drift apart — the wide-pool/narrow-pool equivalence
  test now includes a row past the lead to keep biting. The ordering the
  3-day version encoded is kept: an expense AFTER the repayment keeps 60% of
  its date score, so an equally matching expense before it still ranks
  first, and amount evidence still leads. Mutation-checked: restoring 3 days
  fails the new tests.

- THE LEAD WAS NOT THE PROBLEM, THE CAP WAS (2026-09-18, same day). The case
  that prompted the 30-day lead still would not link after it shipped: the
  repayment came ONE day before its expense, well inside even the old 3-day
  lead. Running the real finder over the real window (read-only, positions
  only) showed the expense WAS a candidate — ranked far below the dozen the
  picker offers. Two things put it there. Its amount was no clean share of
  the expense, so it earned only "part of $X", the weakest amount evidence;
  and being AFTER the repayment it kept 60% of its date score, which is meant
  for paying ahead but was hitting a charge that merely posted a day late. A
  pile of older, equally weak "part of" matches outranked it.
  TWO FIXES, for two different failures. (1) POSTING_LAG_DAYS = 3: within
  three days after the repayment there is no penalty — card posting lag is
  not paying ahead. On the real case this moved the expense into the offered
  list. (2) The picker gained a SEARCH box (searchCandidates, the
  searchReimbursable action): merchant, description or amount, over the same
  window, closest in time first, WITHOUT the amount rule. That is the actual
  guarantee — suggestions are ranked guesses and a cap will always hide
  something for someone, so no link may depend on the ranking. On the real
  case, searching the amount or the merchant's first word returned the
  expense first.
  A NOTE ON PUBLIC TEXT: the first draft's code comments quoted the real
  amounts and the real rank; both were replaced with invented figures before
  anything was committed. Diagnose with real data, describe with invented.

- AN INVESTMENT ACCOUNT IS A CLOSED BOX (2026-09-27). Found on a live feed:
  buying and selling shares showed up uncategorized, and a sale counted as
  income though it paid for the next purchase.
  THE CAUSE IS ONE LINE OF ARITHMETIC. Cash flow is "every inflow that is not
  a transfer is income, every outflow that is not a transfer is spending",
  and it never asked what KIND of account a row sat in.
  THE TWO IMPORT ROUTES DISAGREED. The Fidelity CSV mapping has flagged
  trades, contributions and journals TRANSFER at import since it was written.
  The feed had two phrases in the pack (`reinvestment`, `purchase into core
  account`). So the same trade was a transfer from a file and income from the
  feed, and which one an instance had depended on how its history arrived.
  WHY NOT MORE WORDING. Adding `you bought` and `you sold` to the pack was the
  small fix and was declined. It covers one brokerage's vocabulary, and a
  workplace plan can report a contribution or a loan repayment with the
  FUND'S NAME for a description and no verb at all, which no pattern can find.
  SO IT IS BY ACCOUNT TYPE (`sync/closedBox.ts`), decided inside `applyRules`
  before any rule is asked, and written as TRANSFER: the one flag every
  analyzer, the review queue and the ledger already honour, which is why the
  change is a classification and not a filter threaded through each reader.
  WHAT COUNTS, each decided before anything was built: dividends and interest paid inside the account are NOT income until
  the money reaches a bank account; a withdrawal to the bank stays a transfer
  and is NOT income, because deposits are not spending, and counting one
  direction alone makes money that went in and came back out look earned;
  payroll deductions into a plan are neither income nor spending, since
  take-home pay is already smaller by them and counting them again as
  spending subtracts them twice.
  THIS REVERSES A SHIPPED DECISION, deliberately. The pack filed brokerage
  dividends as Income on purpose ("arrive as cash and are income"), and
  `installRulePack.test.ts` asserted exactly that. The rule is untouched and
  still files a dividend paid into a BANK account; the test now pins both
  halves. What an investment account earns is not lost: it is the
  market-movement figure, computed from balances, never from these rows. A
  reinvested dividend counted as income was counted twice, once there and
  once in the gain it bought.
  USER RULES DO NOT OUTRANK IT, only MANUAL does. The box is a statement about
  the account; a rule that matched a dividend by wording would put it back in
  income one merchant at a time, and "is this account counted" would have two
  answers.
  PAIRING WAS THE PART THAT NEARLY BROKE. Candidates were "not yet a
  transfer", and an enclosed row is a transfer the moment it lands. So the
  bank's side of a brokerage deposit found nothing to pair with and became
  SPENDING, and only when the brokerage's side had arrived in an earlier
  sync, so it would have looked intermittent. Enclosed rows are offered again
  when they could cross the boundary. The test for "could" is the net-worth
  flows' own `internalActivity` pattern, exported unchanged rather than
  copied: a sale or a dividend is never offered, because one of exactly $640
  within four days of an unrelated $640 bill would pair with the bill and
  hide it. That is fewer candidates than before the box, not more.
  THE UNDO SNAPSHOT HOLDS ONLY THE RULE'S OWN ROWS. `reapplyRules` writes the
  enclosed rows in the same pass and returns them as a count (`enclosed`),
  outside `restore`. Otherwise the first rule created after an upgrade would
  carry a whole brokerage in its undo, and taking back "categorize this
  payee" would hand every trade back to income.
  NO RULES IS NO LONGER AN EARLY RETURN, in `reapplyRules`, the pipeline or
  the import preview. The box needs none. The preview is pinned against a
  real `runSync` over a fixture with two investment accounts.
  RETYPING OUT RELEASES. Rules only write, so an account corrected away from
  INVESTMENT would have kept its rows as transfers under a type that no
  longer said so. `releaseClosedBox` returns each unpaired, non-MANUAL
  transfer to the flow its own amount gives it and `reapplyRules` decides it
  afresh. A pair keeps its link. NOT restored: a row a CSV import flagged
  TRANSFER by wording, which no stored rule remembers.
  REACHING STORED ROWS. A sync encloses what it imports. History is reached
  by `npm run upgrade`, which now reapplies on every real run.
  COVERAGE NOTICES LEAVE INVESTMENT ACCOUNTS OUT: an account none of whose
  rows is spending cannot leave a spending total understated.
  PINNED through the whole pipeline in `closedBox.test.ts`: a payroll deposit,
  groceries and a water bill beside two investment accounts holding trades,
  a dividend, a fee, verbless plan rows and a deposit whose two sides arrive a
  sync apart. Income and spending come out as the bank rows alone, the
  deposit pairs, the $640 sale leaves the $640 bill alone, and a retype out
  and back in reproduces both states. The demo generator holds no trades, so
  its screens do not move. Before the first CLOUD run, the reapply was
  simulated read-only on a copy of the last verified backup, and what it
  would move was read row by row before anything was written.
  CLEARING A CATEGORY INSIDE THE BOX ENCLOSES THE ROW AT ONCE
  (`whenCleared`). MANUAL is the only thing that outranks the box, so a row
  categorized by hand inside an investment account goes on counting, and the
  way to release it is to clear its category. Clearing used to mean
  "uncategorized, until the next pass", and inside the box that put the row
  straight back into income until something happened to reapply. It is a
  transfer in the same write now. Outside the box clearing is unchanged.
  Driven on the real page: the Flow column read TRANSFER with no reload.

- /TRENDS READS ENTRIES, NOT A NEW DEFINITION (2026-10-03). Its questions
  cross the insight grid (twelve months against twelve, one merchant, one
  card, one day of the month), so it computes from transactions, and the
  danger is a second definition of spending. ui/report.ts turns each
  transaction into an ENTRY carrying the analyzers' semantics, and every
  figure is a sum of entries: an OUTFLOW is spending, a TRANSFER nothing, an
  INFLOW that reimburses is a NEGATIVE spending entry filed under the row it
  nets against, any other INFLOW is income, and an unconfirmed P2P outflow
  files under its own bucket BEFORE credits resolve, exactly as
  computeSpendingByCategory relabels it. Unconfirmed money IN groups under
  the same bucket's name only AFTER `isReimbursement` has read its real
  (absent) category: relabelling it first would have turned income into a
  credit. Sums run in whole cents; a year of rows drifts in floats.
  ONE RESOLUTION OF A CREDIT. `reimbursementSources` returns each
  reimbursement with the row it nets against: the linked bill, or itself when
  unlinked or when its target is gone. `reimbursementCredits` is now built on
  it, so the category, the month, and for /trends the merchant and the
  account of a credit all come from ONE row and cannot be filed two ways. A
  friend's repayment for a dinner lowers that restaurant, on the card the
  dinner was paid with, in the dinner's month.
  PINNED in report.test.ts against `computeSpendingByCategory` and
  `computeCashFlowTrend` themselves, on thirty months holding every shape the
  analyzers treat differently: same-month, later-month and over-repaid links,
  a link to a P2P payment, to a row that is gone and to one that is not an
  outflow, unconfirmed P2P both ways, and transfers. Every month's total and
  every category's figure agree to the cent.
- ACCOUNTS JOINING ARE NOT SAVING (2026-10-17). Trends split a span's
  change in net worth into markets and "saved", the rest. The month an
  account's statements begin (its value unknown before, so left out), its
  whole balance arrives in the total, and the split called it saved: an old
  workplace plan rolled in would read as a year of saving. The net worth
  goal's pace already refused to cross such a month (paceAt); the Trends
  figure did not. It did not reproduce on the real history, where every
  month counts the same accounts, and the operator asked for it built
  anyway. growthBetween now names a third part, joined: in each month that
  counts different accounts from the one before, its move less what markets
  did. That month's own saving goes with it, the price of not guessing which
  part was which. The three parts add up to the change exactly, the card
  says "The rest, $N, is accounts joining the total, not saving", and the
  By year table's saved column leaves it out with the years named under it.
  The demo gained a rollover IRA whose statements start two years back, so
  both show.

- A BROKERAGE'S MONTH END WAS A TRADING DAY BEHIND (2026-10-31). The operator
  proposed moving the sync to 11:50 PM so the month-end snapshot would stop
  being a day behind. The cron hour is not the lever: a snapshot carries the
  BANK's "as of" stamp, and the brokerage's evening update (about 10:30pm
  Eastern, the next day in UTC) values the PREVIOUS trading day's close, so
  the close of the 30th arrives only in the update of the 1st, stamped the
  2nd in UTC. balanceAt took the latest snapshot at or before the period's
  UTC end, so from the feed alone a month closed on its second-to-last
  trading day; the Fidelity report imports had been hiding this, since each
  writes the month end exactly at noon UTC and that snapshot won. Fix, in
  the engine before the analyzer: a polled brokerage's feed snapshot is
  dated to the end of the market day it values, the local day before its
  stamp, the dating the daily line already used (priorClose); a statement's
  noon-UTC snapshot is a day, not an instant, and is told apart by that
  convention (pdf/statement.ts noonUtc), since BalanceSnapshot carries no
  source. The month now closes with the sync that fetches the 1st's evening
  update. The zone and localDayKey moved to lib/displayZone.ts (ui/format.ts
  re-exports them) because the engine may not reach into the UI. Read back
  on a copy of the mirror: every month's investment close moved to its true
  last-day value where no statement snapshot existed, and audit:figures was
  run before shipping.

- "PARTLY ESTIMATED, 34 OF 95 MONTHS" AFTER EVERYTHING WAS IMPORTED
  (2026-10-31). The operator asked why Trends still called months estimated.
  Read from the payloads: 28 of the 34 came from a closed savings account
  whose history is a complete CSV export (its rows sum to its closing zero
  to the cent) and whose only snapshot is that closing zero. balanceAt had
  two cash sources, a snapshot at or before the instant rolled forward, else
  the account's LIVE balance rolled back and flagged estimated, so every
  month before an account's first snapshot was "estimated" however complete
  its rows. The flag was a precaution about the live balance (pending rows,
  a feed's gap), not about the arithmetic: a statement's close and the rows
  that led to it are one record read in either direction. Now a cash
  balance before its first snapshot rolls back from the EARLIEST later one,
  unflagged, and only an account with no snapshot at all stands on its live
  balance, estimated. 29 of the 34 months cleared (the savings account's 28
  and the first month of the checking history, before its first statement
  closed); the 5 left are months the brokerage has no statement for, said
  in text as carried, which only those statements can settle. The "one to
  categorize" the operator saw at the same time was the one fare the
  statement-text repair would not guess between two texts: nameless, so the
  payee grouping could not offer it; the ledger's Uncategorized filter shows
  it, the only outflow among linked repayments.

- A FEED STAMP'S MARKET DAY DRIFTS WITH ITS HOUR (2026-12-06). The fixed
  rule above (the local day before the stamp) was measured against the
  feed's own stamps on brokerage accounts, read only across quiet
  stretches where no row lies within days of either balance, so a balance
  moves only with the market. The feed's stamp is not one evening hour:
  some days it lands in the evening Eastern, some in the small hours of
  the morning. An evening stamp holds the previous trading day's close; a
  morning stamp (about 3am Eastern) holds the close of the trading day TWO
  calendar days back, the night's update not yet in, so the one-day rule
  put it a market day late, and a month end whose closing update arrived
  on the morning of the 2nd went to the wrong month. Across three
  accounts, a day-to-day move (or its absence) matched the market days a
  rule assigned for 138 of 140 evening stamps and 88 of 88 morning stamps
  under the rule below, against 91 of 140 and 64 of 88 under the one-day
  rule. ONE rule fits every stamp: the market day is the last NYSE trading
  day on or before the New York calendar day of the stamp less 30 hours
  (lib/marketDay.ts marketDayOf; trading days are weekdays less the
  exchange's full-day holidays, computed from its published rules, plus a
  short list of unscheduled closures). The monthly figures
  (marketDaySnapshots) and the daily line now call that one function, so
  the two cannot date a balance differently; the daily line had also
  shifted a statement's noon-UTC snapshot a day back, and now leaves it on
  its day as the engine always did. The market's zone is New York whatever
  DUCAT_TIMEZONE says: the reader's day and the market's are kept apart.
  Stored snapshots keep the bank's stamp; dating happens at read time.
  Read back on a copy of the mirror: one closed month's investment value
  and its markets figure moved (its saved figure did not), and the month
  before it was unchanged.
