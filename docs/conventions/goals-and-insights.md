# Ducat — goals, subscriptions & insights conventions

> Figures in this file are not real. Those present at publication are scaled by one unrecorded constant, so their ratios are exact; any added since are invented. See [publishing.md](publishing.md).

Moved VERBATIM from CLAUDE.md on 2026-08-01 (the split). This file holds the
full evidence — what each rule cost and why alternatives failed. The one-line
enforceable rules live in CLAUDE.md and point here. Additions follow the same
contract: rule line in CLAUDE.md, evidence here, never both in one place.

- `Date.UTC` NORMALISES an impossible day rather than clamping, so a
  subscription billed on the 31st stepped Jan 31 → "Feb 31" → Mar 3, skipping
  February and drifting further every cycle. Clamp to the month's last day, and
  step from the ORIGIN each time — iterating on the clamped result walks the
  billing day backwards (Feb 28 → Mar 28 when the biller charges the 31st).
- Subscription charge matching is a SUBSTRING, so a $647.93 monitor became "Amazon
  Prime charged $647.93 vs $38.85 expected (+1567%)". Prefer charges near the
  expected amount, falling back to the newest so a real price change still
  surfaces. Detected subscriptions also lapse: the recurring detector has no
  recency bound, so a service cancelled years ago billed forever in the
  annualised total until charges older than two cadence cycles were dropped.
- NET WORTH GOAL (2026-10-16). Raised 2026-08-04 and held for discussion,
  because the design question was the whole feature: net worth grows for two
  reasons, saving (a decision, observed) and markets (not controlled, and only
  guessable forward). A single growth rate learned from the past blends the
  two, and in a strong stretch it projects that stretch forever, reading as a
  promise. So the goal prints TWO dates and refuses to blend them. By saving
  alone uses the "saved" half of the /trends split (growthBetween: change
  minus the months' own marketGains), so the pace is a figure the reader can
  find on another screen, not a second definition. With markets adds a yearly
  return the OPERATOR TYPES, after inflation: long-run US stock history is
  about 7% a year real, while the large firms' 10-15 year forecasts sit lower
  (roughly 6-7% nominal, so about 4% real), and the gap between those is
  exactly why the number is the operator's, carried behind the ASSUMED chip
  with the day it was typed, as the readiness rate is. Absent, there is no
  markets date and no default in code.
  Everything is in today's dollars: the target is buying power, the pace is
  held level in real terms, cash is assumed to keep pace with inflation, and
  of what is saved only a typical month's deposit into invested money
  compounds (below); the rest is counted as cash. The return applies to INVESTED
  money only, the investment accounts outside the operator's cash definition,
  so an account the operator counts as cash is never credited with a stock
  return. That split needs each account's month-end value, which the account
  type cannot give, so NET_WORTH_GROWTH rows now carry `byAccount`; a row
  stored before it prints no markets date until regeneration fills it in.
  The monthly deposit was added the same day, at the operator's ask: the
  first cut counted every new dollar as cash, ignoring a steady monthly
  deposit the history plainly shows, and lump sums must not pass for it. It
  is the MIDDLE of the last three complete months of money crossing into
  invested accounts (per account, so the cash definition draws the line;
  rows carry `investmentFlowsByAccount`). Not a mean: a history mixing a
  steady deposit with savings moved in from another bank, a yearly IRA
  contribution and a reshuffle between accounts worth many months of saving
  averages to a habit nobody has. Not a fixed cutoff, the first suggestion
  ("leave out anything over $5,000"): it throws away every month for a
  reader whose ordinary deposit is above it. And not the median of the
  twelve-month pace window, the second cut: the operator asked what happens
  when the deposit goes UP, and the answer was that the median would keep
  the old amount for about six months, saying nothing. Three months is the
  least that still has a middle: one month (a lump sum, a missed deposit, a
  first month at a new amount) never sets it, and two do, so a raise counts
  the moment it repeats. A deposit never changes silently: the anchor
  month's own deposit is named when it does not match ("a new amount counts
  once it repeats"), and a changed deposit says what it was a month before.
  On the history that prompted it the deposit landed exactly on the standing
  transfer.
  The target and the return became CONTROLS on the panel the same day, at
  the operator's ask, instead of numbers set from the command line: a
  slider for the return and a field for the target. The slider runs 0 to
  100% (the operator asked for the full range, for fun) on a SQUARE scale, so
  a quarter of its travel covers 0 to about 7% and 5% does not sit a few
  pixels from the edge of a phone; it snaps to half points below 20% and
  whole points above, with tick marks at the decade's forecasts, at a
  century of history and at 10% (added at the operator's ask). The
  dates re-project in the browser as they move, through projectGoal, the
  very function the server ran, from a serializable GoalBasis per month-end,
  so a slider never waits on a round trip and never disagrees with a reload.
  Each saves when it settles (the slider on release, the target on Enter or
  leaving the field) through one validation, nextNetWorthGoal: a CHANGED
  return is dated that day and an unchanged one keeps its day, so the as-of
  date stays the day the assumption was made. Zero clears the return, and an
  unset return puts the slider at zero, "no market growth assumed", which is
  not a rate, so still no return lives in code. A shift compares the same
  target and return a month apart, so dragging a control never reads as the
  data moving. The command still writes the same Setting.
  The AMOUNT INVESTED A MONTH became a third control (2026-10-16), at the
  operator's ask, defaulting to the measured deposit, so the panel answers
  "what if I invested more?". What a typed amount means had to be chosen.
  Read as a re-split of the same saving, investing more would only move
  money from cash into the market, and an amount above the whole pace would
  draw cash down every month: not what anyone typing a bigger number means.
  So the cash part of the pace holds as measured and the typed amount is
  added to it (withDeposit): investing $500 more a month is saving $500 more,
  and both dates move, the saving-alone one too. The pace and deposit the
  working-out prints stay the measured ones, with the amount set and the
  total beside them. Untouched, the amount follows the data as before; typed,
  it holds (stored as monthlyInvest in the Setting, kept by the goals
  command) behind the ASSUMED chip with a button back to the measured amount,
  and typing the measured amount clears it too. The month that did not match
  is not named while an amount is set: the panel is not using the measured
  one. On the demo, $2,500 a month in place of the measured $1,235 brought
  saving alone from 2052 to 2043 and the markets date from 2041 to 2037.
  INFLATION, SAID OUT LOUD (2026-10-17). Reading the working-out, the
  operator objected that $2,342 saved today is not $2,342 ten years from
  now. The dates are in today's dollars, so they never add nominal dollars to
  a real target; but that frame quietly ASSUMES the saving rises with
  inflation, a deposit held level in buying power being one that grows in
  actual dollars every year. Measured on the demo at 2.5%: cash losing its
  value moved the dates from 2052 / 2041 to 2059 / 2042, and a saving kept
  at the same dollar amount as well gave no saving-alone date inside fifty
  years and 2044 with markets. Dropping inflation altogether was asked about
  and refused: a nominal $1M with a nominal return of about 8% lands years
  sooner on a target that then buys what about $650k does today. So the
  frame stays, and what it asks is printed instead: at an ASSUMED 3% a year
  (ASSUMED_INFLATION_PCT, near the long-run US average; the dates do not use
  it), what the pace means in ten years and the target in the dollars of
  the date on screen, in whole dollars, since cents on a figure grown by an
  assumed rate claim a precision it lacks. And the operator asked to be TOLD
  when to raise the investing: the deposit is compared with the same
  deposit a year earlier (contributionYearAgo, the middle of the three
  months a year before the anchor), and anything under 3% growth reads in
  the warning ink with the amount that keeps up (keepingUp); at or above it
  says so plainly. The SAVING PACE became a field at the same time, beside
  the investing: typed, it is the whole of what is saved and the investing
  is its part; untouched, it follows the data, moved by a typed investing
  amount as before.
  CASH EARNS WHAT IT IS PAID (2026-10-17, the same day). Holding cash level
  in today's dollars was generous for a checking account that pays nothing,
  and the operator pointed out that the accounts are known. The account TYPE
  cannot tell checking from savings (both are DEPOSITORY) but the rows can:
  a checking account that pays nothing has no interest rows, a savings
  account or money market has one every month. An account's change in value
  beyond its deposits cannot be the measure: an account counted as cash
  today may once have held stock funds, whose gains pass for interest (the
  first cut read such an account as paying well above any money market),
  and a lump moved in mid-month reads as earnings. So a yield is read only
  from what an account was PAID: NET_WORTH_GROWTH rows now carry
  interestByAccount (interest and dividend rows by wording, a reinvestment
  and a card's interest CHARGE excluded, magnitude only since sources sign
  them oppositely), and an account's yield is the middle of its last three
  months against the balance it started each month with, so a lump moved in
  mid-month cannot set it. The operator also noted that money reaches a
  high-yield account in bulk, not monthly: the accounts are weighted by their
  AVERAGE month-end balance over the pace window, where the cash sat, never
  today's, which one lump would swing; new cash saving is assumed to land in
  the same mix. Less the assumed 3%, the mix is a real yield applied to
  positive cash only (cards and loans stand still), in both dates: "saving
  alone" means no market return, not cash frozen while prices rise. A row
  stored before the field holds cash level, as before, until the next sync
  regenerates it (every sync regenerates every period). The demo's savings
  interest was a fixed $24-31 a month and read as a high-yield account
  paying 0.6%; it now pays a rate on its balance (under 1% until four years
  ago, 4.2% since), and the demo reads checking at nothing, savings at 4.2%,
  cash losing about 0.6% a year.
  IDLE CASH (2026-10-17, the same day). The operator asked for the money
  market's counterpart of the keeping-up check. It is not the same check:
  money reaches a high-yield account in lumps, so there is no monthly habit
  to grow, and once there it about keeps its value. What loses value is
  money WAITING where nothing is paid. So the panel says when the cash
  accounts that pay nothing hold more than a month of spending, and what the
  best-paying cash account would earn on the rest, priced in months on the
  nearer date (withCashMoved: that share of cash earning the better rate from
  now on). The buffer was first to be what LEAVES checking in a month, and
  the rows refused it: card payments and a lump moved to savings both leave
  as unpaired transfers, so a month holding a lump read as five months of
  needs. A month of SPENDING (the cash-flow analyzer's, cards included,
  transfers out) is what checking has to cover; the middle of the last three
  complete months, so one heavy month cannot set it. Live balances, since it
  asks for an action today; quiet under IDLE_CASH_MIN (,000), after a move,
  and when no cash account pays anything.
  Dates are projected from the last COMPLETE month-end, not the live
  balance: a live anchor would move the date with every day's markets, and
  the shift since last month would compare a month-end with a Tuesday.
  Progress stays live, Overview's headline. The pace window is twelve
  complete months (a bonus or a big bill moves six too far; SIX since
  2026-10-17, once one-off pay was left out, below) and never crosses
  a change in which accounts are counted, since an account entering the sum
  is not saving; under six months there is no date.
  A FAR target is sensitive to pace: saving a tenth faster brings a
  twenty-year landing about two years nearer, and one month entering a
  twelve-month window can do that. That is honest, and a goal that moves
  its own date silently is worse than one that refuses, so each date says how
  far it moved since last month and the pace line says what the pace was a
  month before. The demo declares one, with a typed return, and its test
  asserts both dates land and the markets date comes first.
- ONE PLAN, SEVERAL DESCRIPTORS (2026-10-16). Banks rename a biller's
  descriptor mid-plan, and the detector keyed on the merchant string, so one
  monthly plan reached it as several merchants: each name long enough to pass
  the gates became its own subscription row, and a name only one charge long
  was listed nowhere. `brandOf` already folded such names for the yearly
  TOTAL, but by first word only, which cannot relate a product name to the
  brand that later replaced it, and never for the rows. The detector now
  follows a plan across names: a later name continues an earlier one when it
  starts after the earlier's last charge (overlapping names are two plans),
  on the same account, within the amount tolerance, sharing a word of the
  payee's NAME, and the joined series passes every gate with the handover gap
  inside the regular band (a pause and a restart are two plans). The first
  cut matched on ANY distinctive word, and `subs:audit` on a real history
  showed what that costs: a gas station and a restaurant in one town, a few
  months apart at a similar price, joined into a quarterly "plan" through the
  town's name. Two guards came out of it, and both stay. Words are the NAME
  words grouped review already settled on (its first two past the bank's
  bookkeeping, four letters or more, never a place; now shared from
  payeeWords.ts so the two cannot drift), and a chain is emitted only when one
  of its names is recurring on its own: following a plan never discovers one.
  On that history the audit's detections were otherwise unchanged. The plan
  keys on its NEWEST name, so a dismissal or a registered pattern written
  against the current descriptor still finds it, names the earlier ones in
  `aliases`, and its row says "billed under N names" so a charge count
  covering every name does not surprise beside one name. `subs:audit` reports
  such a plan once, under its newest name, as the detector does.
- MISSED BEFORE LAPSED (2026-10-16). Two cycles is the right wait for calling
  a plan gone, because billing dates wander, but it left a cancelled monthly
  plan reading as live for two months: weeks after its last charge, with the
  next billing date well past and the card syncing daily, the page
  still listed it as recurring, counted it in the next 30 days and billed it
  in the yearly total. Shortening the lapse was rejected: one late or skipped
  charge would then call a live plan cancelled and drop it from every total.
  Missed is the step between, and borrows its tolerance from the detector
  itself: absent for longer than the longest gap the detector still reads as
  the cadence (35 days for monthly), so there is no second threshold to tune.
  It is judged against how far the charging ACCOUNT's records reach
  (`accountThrough` on the payload, newest row of any kind), never the clock:
  a card imported from statements, or a feed that stopped syncing, has no rows
  past the date yet, and no charge in records that stop is not a missed one.
  Rows generated before the field existed are never called missed; the next
  sync's regeneration fills it in. A missed plan stays listed with its chip
  and "missed <date>", and leaves BOTH projections (commitments and the /yr),
  which must agree on what is still billing. A registered subscription for the
  same service is held out with it unless its own pattern found a NEWER
  charge (the bank changed the descriptor and the service still bills);
  without that a cancelled plan the operator had also registered came straight
  back as committed the moment its detected twin went quiet, and it did the
  same after a lapse, so the hold covers lapsed twins too.
- Two different notions of "the same service" exist and only one is right for
  matching a REGISTERED subscription to a charge. `brandOf` takes the leading
  word, which is correct for folding detector output ("verizon" vs "verizon
  paymentrec urring …") and wrong here: you register "Coursera" and the bank
  writes "coursera.org", sharing no first word. The subscription's own
  `merchantPattern` already decides which transactions are its charges, so it
  is the fold too — `matchesSubscription` in `health/subscriptions.ts`, used by
  `reconcileSubscription` itself so there is one definition. This matters
  because the commitments panel now totals detected and registered together:
  failing to relate them does not merely look untidy, it bills one service
  twice. Detected wins a tie (observed beats asserted) and a registered item is
  marked "declared", because the panel's stated premise is that cadence and
  amount are both observed and that is not true of one you typed in.
- Subscription thresholds are TUNED — `npm run subs:audit` before touching one,
  and expect the answer to be no. The audit reports every merchant with 2+
  charges that was NOT detected, grouped by the gate that rejected it and
  ranked by what it would cost a year if real. On 2638 real transactions, 59 of
  them, and almost every one deserves it: restaurants visited twice, TRC TAPGO
  at a 0.5-day median gap, "zelle transfer" with 1 of 9 gaps regular. Loosening
  any gate floods the list with dining, which is the same failure the anomaly
  pass already worked through. The one honest gap is ANNUAL plans — a $95 card
  fee sits at 2 occurrences because 3 yearly charges need 3 years of history —
  and closing it by admitting 2-occurrence yearlies also admits a tax payment
  and an ice cream shop visited twice a year, so it stays open deliberately.
  The merchant-string-shift blind spot is real but already handled downstream:
  Verizon arrives under three merchant strings and `brandOf` folds them.
  The audit RE-IMPLEMENTS the detector's gates so it can name which one bit, so
  any change to `recurring.ts` has to be mirrored there — it silently kept
  reporting Zego as detected after the category exclusion removed it.
- Recurring is NOT the same as subscribed. `NOT_SUBSCRIPTION_CATEGORIES`
  (`insights/recurring.ts`) drops Rent & Housing and Taxes before grouping:
  they have exactly the shape the detector hunts for — stable descriptor,
  stable amount, monthly cadence — and listing them buries the two or three
  things actually worth cancelling. Excluding by CATEGORY rather than by name
  is what demotes a rent PORTAL without enumerating portals. This reverses the
  earlier decision to ship no rent-portal rules: that objection was that a
  portal bills the convenience FEE for this operator and the whole rent for
  someone else and arithmetic cannot tell which, but that is about what the
  AMOUNT means, not where it belongs — Rent & Housing is correct under both
  readings. A `zego|paylease` rule now ships at priority 250. It does nothing
  for a database that already has user rules at ≤99 pointing elsewhere, which
  is the general lesson: a pack rule cannot fix an instance the operator has
  already hand-tuned, so simulate against the real rule set before assuming a
  pack change lands.
- "Counts as cash" is NOT the account type (`ui/liquidity.ts`). A brokerage
  account can hold a money-market balance that is spendable tomorrow, and one
  here does: it grows ~$142.55/month with no transaction behind it, which is
  interest. Retyping it DEPOSITORY is the obvious move and it is WRONG — cash
  and credit are exempt from the snapshot rule in `netWorth.ts` BECAUSE
  transactions fully explain them, and this account's do not, so net worth
  would start reconstructing it from trades and drift. Liquidity and
  market-valuation are two different questions about one account, and the
  override (`Setting` key `cash.additionalAccountIds`, set by
  `npm run accounts:cash`) answers only the first. It is a Setting and not a
  column because it is per-instance operator config and a schema change has to
  be applied to the cloud database by hand.
- An entry can END (2026-11-28): `{ id, until }` beside the plain ids,
  written by `accounts:cash -- --until=<account> --day=YYYY-MM-DD`. The case
  was an investment account counted as cash whose owner bought one stock with
  part of it and, days later, moved the rest of the cash to a new savings
  account at the same brokerage, cash by type. Left as it was, the stock
  counted as cash and its fall read as cash falling. Taken out
  (`--remove`), the definition being TODAY's rewrote every earlier month:
  the account's cash months turned invested, the cash goal's record lost
  them, and the month the cash moved read as money taken out of
  investments. Ended, it is cash through the day its cash LEFT and invested
  after, and every goal reads that through ids alone (ui/cashHistory.ts):
  months ending on or before the day carry it under a second id, its cash
  side, which joins the cash fund and the cash yield; the month the day
  falls in keeps its month-end value invested (the cash had gone) and puts
  its flows and earnings with the cash. Rejected: splitting the account into
  a fixed cash part and an invested rest from the purchase day. Every goal
  reads month-ends, which the end date already gets exactly right; the
  split would have taught every cash reader a dated partial balance to
  count one purchase in one month's "invested" figure, which the goal reads
  as the middle of three months anyway. Caught on the demo before it
  shipped: the idle-cash line chose from the yield's accounts, the ended one
  among them, and named it as cash "earning nothing" while it held none;
  idleCashAt now names, and suggests, only accounts that are cash today.
- `npm run goals -- --add` is NOT idempotent, and the duplicate it makes is
  quiet: slugs dedupe ("house-deposit-2") but CONTENT does not, so re-adding
  an existing goal doubles it and the same dollars count toward both. The
  read-only listing the command prints IS the guard — read it before adding.
  Paid for 2026-08-01: the cloud already held the goal (its data had been
  carried over when the feature shipped), the panel gave no sign of it (next
  bullet), and the re-add created a twin that had to be removed.
- The goals panel is gated to the month being LIVED IN, and the period
  selector clamps to the latest month that HAS insight rows — near a month
  boundary those disagree and the panel is reachable from neither. Verified
  2026-08-01: `?period=2026-08` clamped back to July until the first August
  sync wrote August rows. So a goal declared near the boundary is INVISIBLE on
  the deployment until the new month's first sync, and that absence reads
  exactly like "the data never reached this database" — the misread that
  caused the duplicate above. Check the Setting (`npm run goals` prints it)
  before concluding anything from the panel's absence.
  FIXED 2026-08-01, second half: the lived-in month is now admitted rowless
  (`selectPeriod` in `ui/periodNav.ts`, evidence in ui-and-pages.md), so the
  panel renders from day 1 and its absence once again means the Setting is
  missing, not the month. The first half stands: --add still duplicates.
- The RECONCILIATION LINE on cash goals (built 2026-08-01, the same day the
  operator caught the gap by reading their own panel): the projected landing
  divides the FUND's shortfall by the WHOLE savings rate, which silently
  assumes every saved dollar stays in cash. Measured over Feb-Jul 2026, the
  rate was $7,859.47/mo while cash itself grew $3,285.69/mo mean — the gap is
  a standing $3,628.42/mo transfer to the actively-invested brokerage
  (structural) plus card-payment timing (washes out; the structural pace is
  ~rate minus transfer, ~$4,232.29/mo). At the observed pace the $298.05k goal
  lands years later than the panel's headline date. The shared-rate footnote
  only renders with two or more projecting goals, so a SINGLE cash goal
  stated no assumption anywhere on screen — the reconciliation line is the
  only sentence that does, which is why the root rule says never to remove
  it. Computed by the caller (ui/insights.ts) as one gated aggregate over
  cash-account transactions across the rate's own window — transactions
  fully explain cash accounts (the netWorth exemption), so the signed sum IS
  the growth; nominated funds get null because theirs can hold investment
  accounts, where that arithmetic would fabricate. SUPERSEDED 2026-10-16,
  next entry: the cash definition can hold an investment account too.
- RECONCILIATION FROM BALANCES (2026-10-16). The cash definition admits an
  investment account the operator counts as cash (accounts:cash), and the
  transaction sum above then fabricated exactly as the entry warned for
  nominated funds: a money-market account books its trades and sweeps as
  rows, and the line read "Cash itself grew ~−$N/mo" for a fund whose
  balances had risen every month. Found by the Insights redesign, whose
  savings-goal chart drew the fund's month-end balances beside that line
  and contradicted it on the same screen. The growth is now read from the
  same balances the chart draws (goalFunds.ts, fundGrowthOver: month-end
  before the window to its last, per month, from NET_WORTH_GROWTH
  `byAccount`), which also spends one fewer round trip; the transaction sum
  remains only for rows stored before per-account values existed. The
  wording became "Cash itself grew / shrank ~$N/mo", never "~−$N".
  The same chart showed why a savings goal's record spans only its PACE
  WINDOW: the fund is the cash definition TODAY, and the account it now
  counts as cash held a brokerage's shares until a reshuffle, so a five-year
  line climbed to several times the fund and fell off a cliff that was never
  the fund's. Six months is the window the date is measured from, so the
  line shows exactly what the date stands on.
- The house-readiness panel (BUILT 2026-08-01, design in docs/backlog.md):
  `insights/readiness.ts` is a pure function over the same complete-month
  window goals and runway average (readiness.test.ts pins the parity), and
  its tests REPRODUCE the design's worked numbers within $5k — $6,465.61
  budget, ~$676k fund-limited, ~$880k through PMI, ~$999k/~$230k balanced —
  so any reformulation that cannot hit them is wrong, not the book. Paid for
  at build and review time: (1) PMI is strictly-below-threshold with a 1e-6
  epsilon, not 1e-9 — the fund-limited price is round2'd, a half-cent of
  rounding moves the down fraction ~4e-9 below the threshold, and at 1e-9
  the no-PMI path itself picked up $336.92/mo of PMI it does not owe. (2) The
  FLOOR_EXCEEDS_RESIDUAL refusal decides on the ROUNDED budget and folds −0
  to +0 — deciding on the raw float let a 5e-11 residue print "$0.00/mo"
  while claiming a budget exists. (3) The payment-limited price rounds DOWN,
  never to nearest: a budget landing inside the PMI jump makes the bisection
  converge to the supremum of the feasible set, and rounding UP by half a
  cent crossed the discontinuity — the returned price cost the full PMI
  increment more than the budget (adversarial review, reproduced at budget
  $4,535.53 in the jump $4,376.55→$4,714.64). (4) Non-finite series values
  refuse rather than compute — "NaN <= 0" is false, so NaN dodged the floor
  refusal and printed a NaN budget beside a $0 PAYMENT-bound ceiling;
  unreachable from JSON payloads today, guarded anyway. (5) The FUND is the
  first declared goal's assessed `saved`, and the caller gates on
  `refusal !== 'NO_ACCOUNTS'` — that refusal forces saved to 0 as BROKEN
  CONFIG, and feeding it through rendered "the $0.00 fund caps you at
  ~$0.00" as if it were a verdict. The housing subtraction matches the
  category by NAME "Rent & Housing" (case-insensitive; absent means $0
  housing, correct arithmetic) — the fixture seed names it plain "Rent", so
  seeded databases show non-housing equal to total spending unless renamed.
  Declaring is a DATA change: run `npm run readiness` once per database,
  like goals, and it requires a declared goal to exist as the fund.
- The readiness panel's PRESENTATION (two passes, 2026-08-01, operator-led):
  the healthy path renders NO prose — decision figures are a label-over-figure
  band (binding ceiling named IN its label), the budget's arithmetic is a
  LEDGER totalled at the foot (Overview's idiom applied to a derivation), and
  the five typed values collapse behind one native <details> disclosure with
  a title-attribute hover preview. The as-of date stays on the collapsed
  summary DELIBERATELY: it is the staleness alarm for a rate that would
  otherwise read current forever while hidden — do not fold it in. The goals
  rate line dropped its lowest/highest range from DISPLAY only; the analyzer
  still computes both (rateLow/rateHigh stay on GoalAssessment) so nothing
  downstream loses them. The goal's progress bar FLOORS its width to match
  the printed % — bar and figure disagreeing by a point is the two-totals
  bug class in miniature.
- The declared HOUSE PRICE is kept on the goal (`housePrice`, optional,
  2026-08-01 third pass) and renders as the readiness band's TARGET HOUSE
  cell — the operator noticed the $1295.86k the whole feature orbits appeared
  nowhere on screen. This does NOT reverse "the derivation is not kept":
  what stays out is the FORMULA (the percentages, re-run at render); the
  price is a declared aspiration stored like the target itself. The cell's
  "needs ~$X cash" sub is computed from the READINESS config's down+closing
  at render, so it tracks the panel's own assumptions rather than whatever
  the helper used at declaration time — the two can legitimately differ if
  the config changes, and the readiness assumptions are the ones every
  other number on that panel already leans on.
- The readiness RATE resolves typed-first (2026-08-02): resolveReadinessRate
  fills an absent typed rate from the stored FRED observation, stamping asOf
  with the OBSERVATION date — never fetchedAt, because the summary's as-of is
  the staleness alarm and a fetch time would make a stalled series read
  current. The stored config admits the rate pair wholly absent but never
  halved or out-of-range: a mangled typed rate is corruption and parses to
  null rather than silently falling through to the index. Rate-absence is
  entered ONLY through set-readiness's --fetched-rate flag — a first
  declaration that merely forgot --rate is refused, not opted in. With no
  typed rate and no stored observation the resolver returns null and the
  panel does not render, which is byte-for-byte the pre-fetcher behavior; the
  typed path returns the stored config verbatim, pinned by a test asserting
  toEqual on the book config, so an instance that never sets FRED_API_KEY
  cannot be changed by this feature at all. When the fetched rate IS
  operative the disclosure summary names the source and series ("rate (FRED
  OBMMIC30YF)") beside the observation date — and the FUND-limited ceiling
  does not move at all with the rate (verified to the cent across the
  swap), which is the design's own claim that a live rate refines only the
  non-binding side.
- Since 2026-08-02 the period selector also DEFAULTS to the lived-in month
  (evidence in ui-and-pages.md), so the goals and readiness panels are what
  bare /insights opens on — the gating itself is unchanged.
- A finding the DIGEST leads with is not printed again as a row below it
  (2026-08-03). The digest and the streams read the same insights, so a
  promoted one appeared twice about 400px apart, in different words and a
  different order: May's two anomalies led the page and then repeated
  verbatim-but-reworded under "Anomalies". For a CATEGORY it was worse than
  redundant — July's Groceries led with "$448.89, against $107.12 in comparable
  months" and reappeared as "total $448.89 — higher than all prior months
  (median $78.24)". Two medians for one category on one screen, 263px apart,
  both correct: the digest measures against COMPARABLE periods and the anomaly
  against ALL history. Nothing said so, which is what made it a contradiction
  rather than two facts.
  digest.ts had already decided this for the category case and only half
  applied it — "CATEGORY_TOTAL anomalies are left out: category movement is
  already covered above, and better" governed what ENTERED the digest and
  never reached what the stream PRINTED.
  Each item now carries the `dedupeKey` of what it was built from
  (`txn:<id>`, `cat:<categoryId|name:…>`), computed on both sides by the
  exported `anomalyDedupeKey` so the two cannot drift, and the page filters
  the Anomalies group by the keys the digest actually KEPT — after the stake
  floor and the four-item cap, so an anomaly that did not make the cut still
  appears below. Dismissed anomalies never enter the digest, so they are never
  suppressed by it.
  Nothing is lost in the promotion: the digest's ONE_OFF row now prints the
  RANK ("higher than 90% of your Shopping (median $132.46)") rather than its
  old "against $132.46 typical". The rank was the anomaly stream's whole
  contribution and the convention requires it — a ratio against a heavy-tailed
  median reads as a claim about what a dinner costs. Verified on real data:
  May and June promote both anomalies and the Anomalies heading disappears
  entirely; July suppresses only the Groceries CATEGORY_TOTAL and keeps the
  two transaction anomalies the four-item cap left out.

- A ONE-OFF IS NOT A TREND (2026-09-16). The demo data put a single $1,249
  electronics purchase in the current month, and /insights' digest led with it
  TWICE: as the ONE_OFF it is ("higher than all your Shopping"), and as
  "Shopping $1,249.00, against $97.24 in comparable months — $13,821.12/yr if it
  holds". The drift branch measured the category's TOTAL, which the one-off
  alone had lifted, and then annualised it — projecting a purchase that happened
  once as if it recurred every month, which is exactly what the digest's header
  says a one-off must never be. Real data had not shown it only because no
  single purchase had yet outweighed its category's median by that much.
  THE RULE: drift is measured on the category's spending MINUS this period's
  TRANSACTION anomalies in it. A category whose rise the one-off explains
  reports no drift; one that rose beyond it is scored only on the remainder,
  the part that could repeat. The one-off still reports at face value.
  CATEGORY_TOTAL anomalies are not subtracted: they describe the category, not
  a purchase inside it. Pinned in digest.test.ts: explained rise, drift beyond
  the one-off, and other categories untouched. One existing test's anomaly had
  defaulted into the very category it measured; its intent — a recurring drift
  outranking a bigger one-off — now places that one-off in another category.
- RECENT BASELINES (2026-10-16). The demo's history grew from two years to
  eleven, and two baselines that read ALL history went stale on it. Category
  drift took the median of every prior month with spending, so rent raised
  each January read "Rent & Housing $1,850, against $1,600 in comparable
  months, $3,000/yr if it holds" every month of the following year, and a
  real history of several years showed the same shape in utilities, rising
  with prices. The pace call took
  every prior year of the same month, so "a typical October ran" a figure from
  when rent and prices were far lower, and an ordinary month read as double
  its norm. Drift now measures against a category's most recent twelve
  periods with spending (digest.ts, DRIFT_BASELINE_PERIODS) and the pace call
  against the same month of the most recent three years (pace.ts,
  SAME_MONTH_YEARS). A year still holds a bounce; three Octobers still average
  one odd one out. Both read the priors OLDEST first, as ofType returns them.
- ONE-OFF PAY, AND WHAT THE INVESTING FIELD MEANS (2026-10-17). The operator
  read a saving pace far above what their pay less their spending allowed,
  and readiness income above their paychecks. Three causes, two of them
  code. (1) Bonuses: two extra payroll deposits beside paychecks in the
  pace window counted as income, and averaged in they read as a monthly
  habit. The operator's rule: pay that is not repeated over the next three
  paychecks is a bonus; flag it, and ask if unsure. Built as oneOffPay:
  REGULAR pay is the same amount (within 2%) from the same payer on three of
  the eight paydays around it, both sides counted together; a first cut
  that required three on ONE side left a raise's middle paychecks undecided,
  and a bonus that came back a month later must still not count. On real
  history the rule also caught interest (amounts that happened to repeat to
  the cent) and a lone paycheck at an odd amount: so interest and dividends
  are never judged, a payer is judged only when three in four of its
  deposits are regular, and only EXTRA pay is one-off (beside a paycheck, or
  between two paydays no further apart than usual); a deposit where a
  paycheck should be IS that paycheck. Income keeps it; every saving pace
  and readiness income leave it out and say so, and pay too recent to judge
  is left out and flagged in view ("Unexpected pay") until two more paydays
  pass without it, or it repeats and counts as regular. Every-two-weeks pay
  also means 26 paychecks a year, about 2.17 a month, which the 12-month
  pace already holds. (2) The investing field: the first cut let a typed
  investing amount change the TOTAL saved ("investing more is saving more"),
  and the operator, clearing it to zero, read their saving drop by the whole
  deposit. The saving is now the total and the investing only splits it.
  (3) Data: cards whose statements are not yet imported have no rows before
  the feed began, so older months in the window look cheaper than they
  were. That is an import to run, not code.
  (4) The window, the same day, at the operator's ask: SIX complete months,
  not twelve, and four the least to project from. Twelve was chosen so a
  bonus or a big bill moved the pace less (the entry above); with one-off
  pay left out that reason is gone, and twelve only reached back into
  older, cheaper months, pay before a raise and spending not yet imported.
  (5) Raises, the same day. The operator asked how to tell Ducat a new pay
  is the pay going forward, and noted two bonuses in consecutive months must
  never read as one. Two things changed. A raise's first paycheck had been
  left out as unsettled extra pay until it repeated: wrong, since a deposit
  where a paycheck should be IS the paycheck, so only EXTRA pay (beside or
  between paydays) is ever a one-off, settled at once, and the in-view
  "Unexpected pay" flag went with it. And a six-month average reflects a
  raise a sixth at a time, so the paces project from pay as it is NOW
  (payLevel.ts): CASH_FLOW_TREND rows carry each month's paychecks, and once
  the newest paycheck amount repeats, or the operator presses "This is my
  new pay" on the panel (Setting pay.newPay), every earlier paycheck counts
  at the new amount, its difference a TOP-UP in its month, for the net worth
  pace, the savings goal's pace and readiness income alike; a cut the same
  way. Until then a new amount counts as itself, and only a paycheck ever
  asks.
- CASH HELD vs NEW SAVING (2026-10-17). The cash line said a money market
  held about two-thirds of the cash when, at the month-end, it held nearly
  all of it: one mix,
  averaged over the pace window, weighed a lump moved in the window's last
  month as one month of seven. The average was there for NEW saving, which
  waits in checking until it moves in a lump; it was wrong for money already
  moved. So the projection keeps two cash pots: the cash held at the
  month-end earns at where it sits then, and what is saved from there earns
  at the window's average mix. The same day the operator asked for the
  inflation and cash notes to say less: one sentence each, the target priced
  in compact dollars (the demo's "~$1.65m in August 2043 dollars"), each account as its
  share and rate, and one clause for both pots when their real rates agree.
  The operator then asked for less again, with details on hover. Hover does
  not exist on the phone this is read on (CLAUDE.md), so it is a TAP: in
  view stay the four controls with a few words each, only the lines that ask
  for an ACTION (a new paycheck, idle cash, investing behind inflation), and
  ONE line of what to discount (the assumed inflation and what cash earns
  after it); everything that only explains (the pace and its one-offs and
  raises, the investing, the return's context, inflation's ten-year figure,
  cash by account, investing ahead of inflation) folds into the working-out.
  On the demo at phone width the panel below its chart went from about
  1,240px and 240 words to 890px and 100.
- THE REST OF THE MONTH (2026-10-17). The pace call projected a month as
  spent so far plus the remaining SHARE of a typical month's total. Rent
  lands in the first days, so by the 17th a typical month had already spent
  about four-fifths of itself, not half; the share counted the rent again,
  and on the operator's month the projection ran well above where
  their recent months said it would land. The rest of the month is now what
  typical months spent AFTER this day (SPENDING_BY_CATEGORY rows carry
  everydayAfterDay, index d = spending on days d+1 onward), median across the
  sample. EVERYDAY: the operator chose to count everything in the month's
  figure but to keep one-offs and travel out of "typical": what remained
  after the 17th was mostly a trip paid one month and a fare the next, and a
  month with no trip should not be projected one. Travel is left out by
  CATEGORY NAME, as the subscription exclusions are; one-off purchases are
  the transaction anomalies the page already flags, computed first in the
  engine and handed to the spending analyzer. Spending so far still counts
  everything, so a trip this month shows the moment it is spent. Rows stored
  before the series fall back to the share until the next sync. The copy
  says it in one line ("the rest of a typical month adds ~$X (your last 3
  months, travel and one-offs left out)"), and the coverage caveat reads
  "though those months miss an account, so it may run low".
- HOUSE READINESS LEADS WITH ITS VERDICT (2026-10-17). The operator found the
  house panel full of information but hard to read: five figures of equal
  weight (the budget, the ceiling today, what the payment carries, the
  balanced target, the target house), each to the cent, and the answer to
  the only question (can I buy the house I picked, and when?) left to be
  assembled from three of them. The target house's payment was never printed
  at all. It now leads with one sentence on the TARGET house: the cash it
  needs, when the fund's goal reaches it, and its monthly payment
  (monthlyPiti with the cash saved in full) against the budget, over in the
  warning ink; then what the plan affords today, binding ceiling named
  (fund-limited stays, the rule above), and where the two ceilings meet. The
  budget ledger and both ceilings are behind a tap; the ASSUMED disclosure
  keeps its as-of date in view. Estimated prices print as $k and payments in
  whole dollars. The savings goal's reconciliation, which must stay beside
  its date, now says the gap outright: "Your cash grew ~$460/mo, not the
  ~$1,965/mo this date assumes" (the demo's figures).
- INVESTING NO MORE THAN THERE IS (2026-10-17). The operator typed a saving
  of $0 and investing of $4,000 a month, expecting the goal to come sooner,
  and saw the saving-alone date vanish and the markets date move years
  later. By the fields' meaning that was right (nothing saved; $4,000 a
  month moved from cash into the market, which only adds the market's
  return) but nothing said so, and the projection kept investing after the
  cash ran out, cash going negative as if borrowed at 0%. Three changes:
  investing typed above the saving raises the saving to match ("I invest
  $4,000" means "I save at least $4,000"); a saving then lowered below the
  investing is named in the warning ink, the other part coming out of cash
  and how many months that cash lasts; and simulate never deposits more than
  the month's saving plus the cash on hand, drawing the shortfall from the
  cash held. On the demo, investing $4,000 brought both dates years nearer;
  saving lowered to $0 read "Investing $4,000/mo of $0 saved: the other
  $4,000/mo comes out of cash, which lasts about 24 months."
- COMPARABLE MONTHS ONLY (2026-10-17). The savings goal's pace, house
  readiness and Overview's runway each averaged the last six complete months
  whatever they held, and on a real history the oldest of them predated a
  card's records: it held none of that card's spending, so it read cheaper
  than it was. The pace call had refused to compare
  such months since it was built (pace.ts, isComparableBaseline: a month
  reaching back over fewer than two thirds of today's accounts), so the same
  month was "not comparable" in the pace sentence and averaged as whole two
  inches below it. The three projections now share one window
  (recentMonths.ts): the last six complete months, less any under that bar.
  It does not reach further back to make up the count: older months miss
  more accounts and hold older pay. A month KEPT that still predates some
  account's records entirely is named in text with the way it leans ("April
  and May predate an account's records, so the pace may run high"; the
  runway "may run long"), in view on the goal card and Overview, inside the
  working-out on readiness, which sits under the goal that already says it.
  A month an account merely STARTED in is not named: its spending is there
  from the first day (money-and-analytics.md, a mid-period start is complete
  data). Leaving a month out can move a figure either way: its spending was
  understated, but it may also hold a yearly bill, which then leaves the
  average with it. The month is not comparable either way, and the screens
  name it. The demo gained a second
  card opened four months back, taking the fuel from then on, so the two
  months before it are named on its screens; leaving a month OUT needs a
  third of the accounts missing, more than the demo's few accounts can show
  without rewriting its history, so the unit tests pin that wording instead.
- CASH AFTER CARDS, AN EVERYDAY MONTH (2026-10-17). Two more of the runway's
  assumptions did not hold. It divided raw cash, but a card balance is paid
  from that cash within the month, so a day with a large statement open
  read as more months than there were; a cash goal's fund the same. Both now
  count cash after the cards (loans are years of payments, not this
  month's), and say it beside the figure: "Cash after $X on cards" under the
  runway, "less $X on cards" beside the goal's accounts, whose record and
  reconciliation take the cards' month-end balances too. And it divided by
  the MEAN of six months' total spending, so a trip, a new laptop or a
  yearly bill counted a sixth of itself as every month's burn. It now takes
  each month's EVERYDAY spending (the pace call's series: travel and the
  month's one-off purchases left out) and the MIDDLE of the months, as the
  pace call and the idle-cash buffer do. The middle and not the mean
  because the series can still read one month far off: the anomaly pass
  can call a rent payment at a new high a one-off and leave it out while a
  credit filed under rent stays in, and the month reads below zero; a mean
  takes a sixth of that, the middle none. The
  credit leak that made it worse is fixed at the source: a repayment linked
  to a one-off now leaves everyday spending with the purchase it repays.
  The range the middle hides is behind the runway's tap, with the months
  it covers; in view stay the figure, one line of assumptions and anything
  to discount. Invented, from the tests: five months near $2,000 and one at
  $9,000 averaged $3,167 a month; the middle says $2,025.
- ONE-OFF INCOME, NOT ONLY PAY (2026-10-17). One-off pay caught a bonus
  beside a paycheck, and nothing else: a tax refund, a sale, money a person
  sent that was not linked to what it repaid, card rewards cashed out, all
  categorized Income, all counted in every saving pace and in readiness
  income as if they came monthly. On a real history they landed in most
  months of the window and moved the savings date by months. They are now one-off income (irregularIncome): an income
  inflow that is neither a paycheck nor extra pay, whose source paid in
  fewer than three of the seven months around it. Both sides are counted,
  as paychecks are, so a new monthly source (a lodger, a side job's
  invoice) counts from its first month once it continues. A payment rail
  is never a source: Zelle pools everyone who ever sent money, and three
  gifts from three people in three months read as a stream. That costs a
  reader paid monthly by Zelle their pace; it is the operator's to say
  (categorize it as a reimbursement or link it) and the screens list every
  deposit left out. Interest and dividends are still never judged: they are
  regular by nature. They stay in income and cash flow; the paces leave
  them out with the bonuses, under one name, one-off income.
  The house fund's own interest left readiness income at the same time: the
  purchase spends the fund, and what it earned goes with it. Read per
  account from what each month's income held (earnedByAccount), never from
  the net worth rows' interestByAccount, which also counts interest a rule
  filed as a transfer and so was never income to take back out. The demo
  gained a yearly tax refund in April, which the net worth panel's
  working-out names beside the March bonus.
- AUDIT THE FIGURES, NOT ONLY THE CODE (2026-10-17). Every projection bug in
  this file was found the same way: the operator read a figure, asked
  whether it made sense, and a session reconstructed by hand which months it
  averaged and what it had adjusted. `npm run audit:figures` makes that a
  command. It copies the newest verified backup into a temporary folder,
  regenerates insights there with the checked-out code (so a branch is
  audited as it would render), reads them through the page loaders
  themselves, and prints each headline (runway, savings goals, readiness,
  the net worth goal, the month's pace, the recurring total) beside the
  months it used, those it left out and why, their coverage, and the
  one-off income and pay top-ups it adjusted for. It never reads
  DATABASE_URL and refuses any file that is not a canonical backup name, so
  it cannot regenerate the live local database or reach the cloud. The
  report runs in a child process because the database client holds the
  copy until its process exits, and Windows will not delete an open file:
  the first cut left a copy of real data in the temp folder every run.
  Its output is real figures by definition, so it says so on its second
  line and belongs in the terminal, never in a commit or a pull request.
- RENT IS NEVER A ONE-OFF IN EVERYDAY SPENDING (2026-10-17). The runway
  entry above names the leak: the anomaly pass called a rent payment at a
  new high a one-off, everydayAfterDay left it out, and a credit filed under
  Rent & Housing in the same month stayed in, so the month read below zero.
  `audit:figures` on a real history showed one. The rent was flagged because
  the category is two populations (the rank gate's entry in
  money-and-analytics.md): a portal fee beside every rent, plus one small
  extra row, puts the median and its spread on the fee side, and a rent
  above every earlier one then ranks first at any z. Fixing that in the
  anomaly pass was not the choice: the rank gate keeps a rent genuinely
  above its history as a finding on purpose, and a rent rise is worth a
  look. The operator chose instead to keep RENT & HOUSING in everyday
  spending whatever the flag says (NEVER_ONE_OFF_CATEGORIES, by category
  name like the travel exclusion); the anomaly row still shows on /insights.
  Taxes stay out of it: a yearly tax bill IS lumpy, and a month that paid
  one should not be projected as typical. Treating any payee that bills
  monthly as never one-off was also considered and set aside: it needs new
  recurrence logic, with more ways to misjudge a payee, to fix a leak one
  category name closes. A credit linked to a flagged rent stays in with the
  rent, as a credit to a one-off leaves with it. Invented, from the test: six
  $1,475 rents with a $1.75 fee each and a $35 key fob, then a $1,590 rent
  and an $850 credit under rent; the month read -$765 everyday and now
  reads $825, its total.
- A NEW JOB IS A RAISE ACROSS PAYERS (2026-10-17). Pay is judged per payer,
  so after a job change the old salary stayed in the six-month window at its
  own level, read as today's, while a raise at the same employer would have
  been topped up. It did not reproduce inside the window on the real
  history, and the operator asked for it built anyway. A
  payer whose paychecks STOPPED (silent for two of its own cycles and at
  least 35 days before the newest paycheck on record, never the clock) and
  the ONE payer that started after its last payday make a change: each month
  the old payer paid and the new one did not counts at a MONTH of the new
  pay, the new paycheck times its paydays a month, since one may pay every
  two weeks and the other twice a month; the old payer's own raises and
  top-ups go. A single new paycheck is not yet a pattern and several new
  payers are not one choice, so both ask through the "This is my new pay"
  button the raise already had (the Setting it writes names the payer and
  day, which is all a job change needs). Two payers paying at once are two
  jobs and stay apart. Invented, from the tests: $2,000 every other Friday
  until June, then $2,800 every other Friday from another employer; April's
  two old paychecks count at $6,087.50, a top-up of $2,087.50. The demo
  changed employers three months back at a tenth more, so its net worth
  working-out names the change.
- A RENAMED PAYCHECK IS NOT A NEW JOB (2026-10-18). `npm run audit:figures`
  on the real history printed a job change the operator never made: the
  bank had renamed one employer's deposit descriptor (invented: "Acme
  Payroll direct dep" became "Acme Payroll"), so the old string read as a
  payer whose paychecks stopped and the new one as the job replacing it.
  The figures came out much like a raise, but the wording was false, and
  one-off pay judged the new string alone, so a renamed payer's first
  paychecks fell to income from no regular source. Pay now follows one
  payer across descriptors (insights/samePayer.ts, the recurring detector's
  `continues` rule for pay), in judgePay per account and again in
  payLevels over the stored paychecks: a shared NAME word (payeeWords.ts,
  with PAY_WORDS also set aside: "direct", "payroll", "salary" and the
  payroll services, which run many employers' pay under one name), the new
  name's first payday at least half a cycle after the old name's last (two
  payers in the same weeks stay two jobs), and its first paychecks within
  25% of the old name's last (one pay run, or a raise; further is not
  assumed). Every name maps to the newest, and the raise rule takes it from
  there. A different employer, or overlapping pay, is a job change exactly
  as before. On the real history the job-change line went and every other
  figure stayed put, the old name's months being outside the window.
- TODAY'S PRICE, AND A RISE THAT IS NEWS (2026-10-17). Three subscription
  figures leaned on the median of a plan's whole history. The yearly total
  billed a plan that rose a year ago at its old price until half of all its
  charges were at the new one. The price-rise flag compared the newest
  charge with that same median, so a rise stayed "Price up" for about two
  years on a monthly plan bought long ago, and a bill that moves (power
  peaking in summer and winter) read as a rise every month it climbed. A
  plan now has PRICE RUNS (recurring.ts, priceRuns): today's run is the
  newest charge and those before it within a band of it, the run before is
  the same walk from there, and the band is the plan's own wobble, twice the
  middle step between charges, never under the 2% threshold, so a fixed
  price still shows a $0.40 rise while a bill moving a tenth a month is one
  price. The /yr, the next charge and the digest's new commitment bill
  today's run (currentAmount, priceNow); a rise is flagged against the run
  before it, and only while the new price has billed three times or fewer:
  news, not a standing fact. Detection itself is untouched (no gate moved,
  so subs:audit has nothing to mirror). None of it reproduced on the real
  history's live plans, all at one price; the operator asked for it built
  anyway. The demo's streaming plan still reads raised; its power bill is
  pinned as not.
- ANSWERS TO THE RECURRING ALERTS (2026-10-18, enhancement E4). A price rise
  and a missed charge were facts on a row; nothing asked what to DO. Two
  alerts now lead Recurring charges and each button writes one decision. Three
  choices were made on purpose. (1) A decision names the plan by every
  merchant string it was folded from, because the surviving name is just the
  shortest one and changes when a sibling string appears. (2) "Still active"
  needs no date of its own: the next expected charge after a miss falls on
  the very day the detector lapses a plan (two cycles after its last charge),
  so a first draft that stored "until the next charge, plus the cadence's
  slack" could never fire before the plan left the list anyway; the answer
  now covers the last charge it was given for, and the lapse takes over from
  there. (3) "Cancelled" is the lapsed treatment, not a delete: the plan
  moves under "No longer charging", leaves the yearly total, the commitments
  and the pace's committed spend, silences a hand-declared twin the way a
  lapsed plan does, and returns on its own if a charge newer than the one it
  was cancelled at arrives. Invented, from the demo: Streamflix at $17.99
  cancelled takes $215.88 off the yearly total and $17.99 off the next 30
  days.
- SAVINGS GOAL BEHIND SCHEDULE (2026-10-19, enhancement E2). A savings goal
  could land after its target month and say only "6 months behind", with no
  way to ask what it would take. The card now does what the net worth goal
  does: a "Saved per month" field that starts as the measured pace, moves the
  date and the path as it is typed, and saves when it settles. Stored beside
  the goal as an optional `monthlyPace` in goals.savings, so every entry
  written before it reads as before and a build that predates it ignores the
  field; withGoalPace edits the RAW entries so a malformed entry or a field
  from a newer shape is written back untouched, and an unreadable Setting
  refuses rather than being overwritten. When the goal is behind, the one
  alert on the card is "Save ~$X/mo more to land on time": X comes from
  extraToLand, which inverts projectLanding (the same function assessGoals
  and the card run, so there is no second formula), rounded UP to $10 so the
  figure printed really does land on time, and the field inside the alert is
  pre-filled with the measured pace plus X. Two edges found by test: a target
  month already under way asked for about $2.2M a month, so under a month
  left asks for nothing; and leaving a field nobody edited must not accept
  the figure it was pre-filled with, so the field commits on leaving it only
  once touched (Enter always commits). ActionAlert's actions slot never wraps
  under its text, so on a phone the card gives the field the row's full
  width; a variant that wraps is for the component's owner. Invented, from the
  tests: $24,000 of $60,000 at $2,000 a month lands January 2028, so a June
  2027 target asks for about $1,300 more.
- SHARED PLANS (2026-10-18). A phone plan billed in full and split three
  ways was linked to its repayments, so SPENDING already netted them, while
  every subscription figure still counted the whole bill: the /yr, the next
  charge, the 30-day commitments, the pace call's committed spend, and with
  them the alerts' ranking and "Do this next". No share is typed anywhere:
  insights/sharedPlans.ts reads it from the links, in the detector, onto
  RecurringChargePayload.shared, and costNow is the one place a figure asks
  for it (priceNow stays the price, so a rise is still judged on the bill).
  The rules, all pinned by sharedPlans.test.ts: a bill's net is the bill
  less what reimbursementSources files against it (the same resolution
  spending uses, so the two cannot disagree on which repayments count); a
  bill is settled once something is linked, or once the next bill arrives;
  two settled bills in a row with links make a plan shared, one does not (a
  one-off reimbursement); the share is the middle of the last three settled
  nets, each as a PART of its own bill (the larger between two), times the
  newest bill. Review found three holes, each now pinned: dollars fixed at
  the old price read every bill after a rise as short (a $110 plan rising
  to $129, repaid $43 + $43, raised a false alert, and two of them ended
  the sharing); a newest bill linked only in part entered the sample, and
  between two the larger set the share near two thirds of the bill until
  the second repayment landed; and the reset after two short bills kept the
  last bill's "repaid", so one repaid bill re-shared the plan. The wording
  is literally true: only SPENDING counts an unsplit bill in full, while
  the subscription figures keep the share. Fail safe: the newest bill counts at the share while it waits, and
  once the next one is in, a bill repaid less than bill less share (within
  $1 or 2%) leaves the sample, counts at the bill less what WAS repaid, and
  raises "Not split" with Link repayments (the ledger's money in over that
  month and the next, where each row's picker ranks the bill by amount)
  and Not shared this month (recurring.decisions `unshared`, keyed by the
  BILL's day, so the next unsplit bill asks again). Two unsplit bills in a
  row end the sharing in the detector itself: full price, nothing to ask.
  Nothing is backfilled. Spending is untouched, pinned byte-identical after
  the detector runs. Invented, from the tests: a $110 bill with two $36.50
  links a month bills $37, $444 a year instead of $1,320.
- THE PACE CALL READS THE LAST SIX MONTHS (2026-10-19, the operator's
  decision; amends RECENT BASELINES above). "A typical rest of the month"
  was the same calendar month of the last three years, else the trailing
  three months. The operator's spending changed a lot within the year, so
  last year's months described an older way of living, and on their data the
  headline carried "may run low, earlier months miss an account": the old
  Octobers predated cards opened since. The reason for the same month was a
  trailing window "dominated by rent", blind to the months that differ; that
  stopped holding once the figure became EVERYDAY spending AFTER the day
  (THE REST OF THE MONTH, above), rent paid early never in it. So the pace
  call now reads the last six months less any under the comparability bar
  (BAND_MONTHS and isComparableBaseline, never back-filled from older ones,
  the recentMonths.ts rule), at least two of them, and takes the MIDDLE of
  their everydayAfterDay. It is the window the over-pace band, the goals and
  the runway already read: the headline and the OVER PACE alert used to
  disagree on "typical", one from three Octobers and one from six recent
  months. Seasonality is kept as an aside only: the working-out says "Last
  October: $X" (the same month a year ago, its whole spending, when
  comparable; Pace.lastYear), never folded into the baseline. The working-out
  names the window ("your last 6 months", or "5 of your last 6 months" when
  one was left out). Invented, from the tests: five quiet months whose rest
  ran near $500 and one at $3,000 project $505; a mean would say $917.

- TRAVEL AND ONE-OFFS ARE SPREAD, NEVER DROPPED (operator, 2026-10-19).
  The runway divided cash by a typical EVERYDAY month, travel (by category)
  and one-off purchases (the anomaly pass) left out, so it assumed no trip
  and no big purchase ever again, and a sofa was left out only if the pass
  happened to flag it. Now a month is the middle of the everyday months
  PLUS the window's travel and one-offs averaged over the last twelve
  comparable months, said in the working-out, with the months counted (under
  a year, one trip weighs more, and it says so). The month's own
  projection is unchanged:
  what is spent counts whatever it was, and a trip not yet taken is never
  forecast into the days left. Also: the daily axis no longer labels the
  29th at weekly and fortnightly steps, where it printed over the 1st.

- A SAVINGS GOAL CAN BE HIDDEN (2026-11-28). The operator wanted the house
  deposit off the screens for now, kept to reshape later. Deleting it loses
  its settings and needs the command line to bring it back, so the entry
  takes `hidden: true` ("Hide goal" on its card, written through
  withGoalHidden on the raw entries like the saved pace) and every reader
  takes shownGoals: /insights, house readiness (which needs a shown goal to
  be its fund, so it goes with it), Overview's "Do this next" and the
  recap. The Goals section names hidden goals on one line, each with Show.
- A DUE CHARGE STAYS DUE THROUGH THE POSTING LAG (2026-12-06). The next
  charge was stepped past yesterday, so a monthly plan due on a Saturday
  the 5th that the bank had not posted by Sunday the 6th read as "next: the
  5th of next month" and left the next 30 days' total, the pace's committed
  rest of the month and Overview's nudge. Now nextDueDate keeps a billing
  date gone by within DUE_GRACE_DAYS (POSTING_LAG_DAYS, 3) as the next
  charge, flagged overdue ("due Dec 5, not posted yet"), and only then rolls
  to the following cycle; it always steps at least once past the last
  charge, so one posted today is never its own next one. MISSED still
  outranks it once the account's records run past the longest gap.

- DRIFT NEEDS A MATERIAL RISE BOTH WAYS (2026-12-06). CATEGORY_DRIFT took
  any rise over the baseline, gated only by MIN_STAKE on the ANNUALISED
  figure, so a rent category up a few dollars (about $78/yr) was flagged.
  A rise now needs DRIFT_MIN_DELTA ($25) over the baseline AND
  DRIFT_MIN_SHARE (10%) of it: a dollar floor alone flags a big category's
  wobble, a share alone a small category's pocket change. Invented, from
  the tests: $1,406.50 on a $1,400 baseline is quiet, $520 on $400 is drift.
