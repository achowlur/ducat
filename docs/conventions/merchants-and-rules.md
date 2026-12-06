# Ducat — merchant & rule conventions

> Figures in this file are not real. Those present at publication are scaled by one unrecorded constant, so their ratios are exact; any added since are invented. See [publishing.md](publishing.md).

Moved VERBATIM from CLAUDE.md on 2026-08-01 (the split). This file holds the
full evidence — what each rule cost and why alternatives failed. The one-line
enforceable rules live in CLAUDE.md and point here. Additions follow the same
contract: rule line in CLAUDE.md, evidence here, never both in one place.

- A grouped-review key must be at least 3 characters. Keys become priority-50
  CONTAINS rules that outrank the whole pack and are exempt from the P2P guard,
  so a Fidelity dividend on Realty Income (ticker "o") produced MERCHANT
  CONTAINS "o" and recategorized costco, doordash and every Zelle.
- Rules match against RAW bank text, so anything derived from it must stay
  findable in it. Two bugs came from ignoring that, both making a rule the user
  had just created silently match nothing: (1) banks pad descriptions into
  fixed columns ("ZELLE TO  RECIPIENT", "WF Credit Card   AUTO PAY") while
  derived payee strings have whitespace collapsed — `rules.ts` collapses BOTH sides
  for CONTAINS/EQUALS (REGEX stays raw); (2) `payeeKey` deleted reference
  numbers mid-string, which only survives when the noise trails at the end as
  it does for Zelle — Venmo puts it between the verb and the name, so the key
  appeared nowhere in the description. It now TRUNCATES at the first noise
  marker, making the key a contiguous prefix by construction (regression-tested
  as an invariant: every derived key must be findable in its own description).
- A STATEMENT LAYOUT READS ITS OWN PAYEE (2026-10-15). The backlog's
  shattered-merchants entry named the trigger that would make Wells Fargo's
  "authorized on" layout worth fixing: a backfill of deeper history. The PDF
  statement import was that backfill, and every Wells Fargo statement row
  waiting for a category was its own payee group, since the description
  carries the card's S-number, a reference code or the holder's name around
  the payee. The fix is NOT a marker in the shared normalizer (the backlog
  records why: the merchant comes AFTER "authorized on" and a marker cuts it
  off). The layout reads its own payee (`wellsFargoPayee`: the merchant
  after the date and before the S-number, an ATM line's kind, a transfer
  without its reference, number and date, an ACH line up to its first code;
  Zelle left to `payeeKey`), sets `StatementRow.payee`, and the import reads
  the merchant key from it. `repair:merchants` re-reads stored Wells Fargo
  statement rows the same way. Measured on a copy of the real database before
  it ran: the waiting rows' payee groups roughly halved, and no category,
  flow, MANUAL row or rule changed. A payee rule needs no findability in the
  description here: a grouped decision writes a MERCHANT rule, matched against
  the stored key, which the reader now makes stable.
- Rules only ever WRITE, so deleting one does not undo it: every row it
  already categorized keeps that category, and a payee it marked TRANSFER
  stays out of spending. `reapplyRules` therefore returns each row as it was
  (`TxnRestore`), which is what the grouped review's undo writes back. Any
  future "remove this rule" path needs the same snapshot, or it silently
  leaves the rule's effects behind.
- Grouped review keys P2P by a payee string derived from the description, so
  two different recipients stay distinct instead of collapsing into the
  meaningless "zelle transfer" rail. Those rules match DESCRIPTION, which the
  P2P guard permits for user-priority rules. (Amended 2026-09-16: on a P2P row
  such a rule now SUGGESTS rather than writes — see P2P IS NEVER CATEGORIZED
  UNSEEN.)
- `installRulePack` recognizes an already-installed rule by
  `matchField|matchOperator|matchValue`, so EDITING a shipped rule's matchValue
  does not upgrade it — it installs a second rule and leaves the original
  enabled in every database that already ran the pack. Add a new rule at the
  next priority instead (why `901`/`911`/`951` exist beside `900`/`910`/`950`).
- CONTAINS never cuts a word (`containsAtLetterBoundary` in `rules.ts`), and
  the two edges are NOT symmetric. A letter BEFORE the value is always a
  coincidence — no merchant name starts half way through a brand — so
  "star|bucks", "grim|aldi", "gr|uber" and "bomb|shell" are refused
  outright. A letter AFTER is ambiguous, because "trader joe|s" is an
  inflection while "sage|brush" is a different word, so exactly ONE trailing
  letter is allowed: two lets "kohl" claim "kohler", one still reaches the
  "kohls" it was written for. LETTER and not alphanumeric is the whole design —
  banks decorate with DIGITS ("410a hanover food center", "heb #1234",
  "blizzard *us1000000001") and those must keep matching. Why it exists: the
  rule button derives its value from the merchant string, so a short merchant
  became a wildcard, and that failure is SILENT while the opposite one leaves a
  row shouting on Overview. Measured before shipping (`npm run rules:simulate`,
  which keeps both matchers so the comparison never drifts): one real row
  changed and no category moved — Starbucks simply stopped being claimed by
  a user's "bucks" rule — against 1,659 constructed collisions removed across
  579 rule values, and zero losses over 3,292 decorated-merchant probes.
  The consequence for `rulePack.ts`: a value that ENDS MID-WORD no longer
  reaches the longer spelling on its own, so the full form must be listed
  BESIDE it, never instead of it (`installRulePack` keys on matchValue, so
  editing one installs a second rule and leaves the original enabled). That is
  why `exxonmobil`, `amc theatre`, `delta airlines`, `cox communications` and
  `alamo rental` sit next to their truncated forms, pinned by their own describe
  block in `rulePack.test.ts`. Anyone adding a value that stops mid-word owes an
  entry there. `npm run rules:audit` reports any rule still matching mid-word;
  it should stay at zero.
- The pack's OWN corpus tests caught this, not the simulation against 1,030
  real transactions — three of them failed on plurals ("trader joes",
  "jimmy johns") when the rule was still symmetric. Real data cannot find this
  class: it only holds the spellings this operator has actually been billed
  under, and a merchant you have never visited cannot collide with anything.
  More months of the same data would not have helped either, since the
  ten-thousandth transaction is drawn from the same ~515 merchants as the
  first. Generated probes and the curated corpus are the instruments here;
  transaction volume is not one.
- Rule bands in `rulePack.ts`: `1-99` user, `200-299` structural (bank and
  brokerage bookkeeping descriptors — card payments, ATM cash, distributions,
  taxes), `500-529` brands, `900-999` generic words, `995` payment rail.
  Credit-card-payment patterns require a card token AND a payment token,
  because Wells Fargo appends "CARD 1234" to every debit-card purchase and
  matching `card` alone flags half a statement TRANSFER — hiding it from
  spending entirely. The ATM fee pattern is ordered ahead of the ATM
  withdrawal one ("ATM WITHDRAWAL FEE" is a fee, not cash), and short brand
  names are word-bounded regexes, not CONTAINS: "ulta" hides in "consultant",
  "avis" in "Davis", "rei" in "reinvestment", "culver" in "Culver City".
- `normalizeMerchant` also CUTS the bank's bookkeeping columns. A padded
  descriptor is MERCHANT, transaction type, reference, account holder, and
  everything after the type belongs to the bank and varies per charge — which
  shatters one payee into many merchants. Measured on 1018 real rows: "web
  pmts" made 18 distinct merchants out of one rent portal (one per reference
  code), Verizon arrived under three depending on whether the row came from the
  feed (clean payee) or a CSV (no payee at all), and 713 of 1381 merchants ran
  to four words or more. `TRANSACTION_TYPE` is evidence-based and deliberately
  short — every entry was observed — because guessing risks cutting a real name
  in half; `paymentrec urring` is not a typo, Wells Fargo splits "PAYMENT
  RECURRING" across a column boundary. It TRUNCATES, so the result stays a
  contiguous prefix, and it refuses when fewer than 3 characters precede the
  marker so a merchant that IS the marker survives ("Payroll Services Inc").
  Watch one thing when adding a marker: truncation can WIDEN an existing rule's
  matchValue, so check what the shorter value newly matches before applying the
  repair — `wf credit card auto pay` became `wf credit card`, which was safe
  only because it newly matched zero rows.
- `ABBREVIATIONS` (same file) holds exactly one entry, `crd` → `card`, and the
  bar for a second is that it MEASURABLY splits a payee. Chase's descriptor says
  "CHASE CREDIT CRD EPAY" while the feed reports the payee as "Chase Credit
  Card", so 67 rows for one card sat under two names with no prefix relating
  them — which is why the repair's prefix test correctly refused to merge them
  and an explicit expansion was needed instead. It runs BEFORE the truncation so
  an abbreviation next to a marker still expands. "fid bkg svc llc" was left alone on the
  grounds that every source spells it the same way — which is now FALSE for the
  payee and was measured so 2026-07-31: the live feed names it "Fidelity
  Brokerage Services" against the CSV's "fid bkg svc llc", 70 rows to 3. So it
  MEETS this list's own bar (it measurably splits a payee) and an expansion
  would use a name a source really does use. Still unfixed, and if that family
  is ever addressed an `ABBREVIATIONS` entry is the instrument, NOT a
  `moneyline` TRANSACTION_TYPE marker: measured, the marker collapses 27 strings
  to one and STILL leaves the payee split two ways, because `bestMerchant`'s
  prefix test correctly refuses to substitute across the two spellings.
- `repair:merchants` may fall back to the DESCRIPTION, but only when it carries
  a transaction-type marker AND yields a string that is both shorter than the
  stored merchant and a PREFIX of it. The prefix half is load-bearing and was
  added after a dry run caught the length-only version rewriting a clean "chase
  credit card" into the bank's own "chase credit crd" — one character shorter
  and plainly worse. Needed because a connector sometimes supplies a payee the
  bank already mangled ("HarborwayMgmt WEB BQXRT"), so the marker is not in the
  stored string and re-normalizing it is a no-op by construction.
- `normalizeMerchant` strips payment-processor prefixes (`tst*`, `sq *`,
  `slice*`, `dd *`, `py *`, `spo*`, `gdp*`, `fiv*`, `uep*`, `pl*`, `cl *`,
  `wl *`) so the real merchant is reachable by brand rules and groups by
  itself. The leading `\b` is what keeps "DD'S DISCOUNTS" intact, and
  stripping a PREFIX (not a middle) is what keeps the result a contiguous run
  of the original — the same property `payeeKey` needs. Only Toast, Slice and
  DoorDash also auto-categorize, via DESCRIPTION rules since the raw
  description keeps the prefix; Square and the rest bill salons and retail, so
  they get the strip and no category. Normalization runs at IMPORT, so
  `npm run repair:merchants` re-normalizes stored rows — and MERCHANT rule
  values too, or every rule still carrying a prefix silently stops matching.
- `inferAccountType` order is load-bearing: deposit words first (so "Platinum
  Savings" and "Investor Checking" at a broker stay DEPOSITORY), then LOAN
  before CREDIT (so "line of credit" is a loan), then card words, then
  investment names, and card PRODUCT names LAST — "gold" and "platinum" are
  fund names too. Without the product list "Chase Sapphire Preferred" carried
  no card word at all and counted as an asset.

- P2P IS NEVER CATEGORIZED UNSEEN (2026-09-16). One person can be paid for
  rent one month and dinner the next, so a payee rule applied silently gets
  P2P wrong without anything on screen saying so. The operator decided that
  every unconfirmed P2P payment waits for a tap, including repeats.
  THE RULE ENGINE: `applyRules` gives a P2P row only user-band rules that set
  flow TRANSFER. A transfer is not a spending decision, and holding one for
  review would count a real transfer as spending until someone tapped it. A
  user CATEGORY rule is instead looked up by `userCategoryRuleFor` and offered
  as a suggestion. Rows those rules categorized BEFORE this change were left
  exactly as they are — `reapplyRules` only ever writes matches, so it cannot
  un-categorize them, and re-confirming months of settled rows would have been
  labour that changed nothing.
  SUGGESTIONS (`sync/p2pSuggest.ts`), most specific first: a past payment to the
  same payee in the same direction for the same amount (within 5%), naming its
  date; then the payee's user rule; then the payee's CLEAR favourite — used at
  least twice and more than any other category. The favourite bar was added
  after the first draft showed "1 of 3 past payments" on real data: all three
  past payments differed and a tie picked one, which is a guess shown as
  evidence. Direction is part of the payee's identity — money a friend sends
  and money sent to them are rarely one category — and a test pins it with an
  identical description on both sides, because the first version of that test
  used "ZELLE FROM" against "ZELLE TO" and so passed without exercising
  direction at all (caught by a mutation that ignored the sign).
  They are computed at render for the rows on screen, never stored: two round
  trips, paid only when an unconfirmed P2P row is visible. The history query
  narrows in SQL by `P2P_PREFILTER_WORDS`, a SUPERSET of the rail pattern
  (pinned by a test that generates every spelling from P2P_PATTERN itself),
  and `isP2P` decides exactly.
  A PAYEE DECISION — grouped review, or the picker's rule mode on a P2P row —
  would otherwise do nothing to the rows the operator was looking at, since the
  rule it writes only suggests. `confirmP2PMatches` writes that payee's
  WAITING rows as MANUAL (a person decided) and returns them in the undo
  snapshot; rows already categorized are left alone, and future payments still
  arrive as suggestions.
  THE SLICE: `computeSpendingByCategory` relabels unconfirmed P2P OUTFLOWS as
  `p2p-unreviewed` / "P2P unreviewed" BEFORE totals or reimbursement credits
  read a category, so a repayment linked to one nets against the same bucket.
  Unconfirmed P2P INFLOWS are flagged on /transactions and Overview only,
  never counted. The slice is kept out of transaction anomalies (its only
  baseline is the rail, which pools every kind of payment) and out of the
  digest's drift (a growing backlog is not a spending trend). The id is also
  the `?category=` token, and Uncategorized EXCLUDES these rows, so each slice
  drills into exactly what it counts: verified on a scratch copy, a month's
  P2P drill-down summed to the slice to the cent and its Uncategorized list
  held no P2P row.
  SURFACES: Overview's review panel states "N P2P payments to confirm" apart
  from the uncategorized count; the ledger offers the suggestion on its own
  line under the picker. Beside the picker it widened a phone table that
  already scrolls, pushing the confirm button past the scroller's edge; on
  its own line the phone table came out narrower than the plain ledger.
  KNOWN LIMIT: `payeeKey` truncates at the first run of digits, and Venmo puts
  its reference number between the verb and the name, so every Venmo payee
  shares the key "venmo payment". Suggestions for Venmo therefore draw on all
  Venmo history at once — still only a suggestion, but weaker than for Zelle.

- AN OPERATOR CAN ADD CATEGORIES OF THEIR OWN (2026-09-27). Checked before
  building: no action, no script and no documented step created a category.
  The only writers were `installRulePack`, the demo generator and the tests,
  so `PACK_CATEGORIES` was the whole list.
  A ROW, SO IT IS LOCAL. A category made here lives in the database it was
  made in. It ships with no release and a release changes nothing about it,
  which keeps an instance's own list its own at no extra design.
  ONE MODULE (`src/lib/categories.ts`) holds the naming rules and the write,
  outside `ui/`, because two callers must agree to the character: the picker
  deciding whether to OFFER a name and the action deciding whether to WRITE
  it. The action does not take the picker's word.
  THE RULES. Whitespace collapsed and trimmed, so two names cannot differ by
  a space nobody can see. Capped at 40, which holds "Home improvement &
  repairs" and fits the ledger's category cell. Unique in ANY casing.
  RESERVED: the names the app prints for something that is NOT a category
  (Uncategorized, the P2P bucket's name, Other, Transfer, All, None). A real
  category called "Other" would sit beside the chart's Other in one legend,
  which is keyed by label.
  NO PACK NAME IS RESERVED, pinned by test: reserving one would stop the pack
  installing on an empty database.
  A COLLISION ADOPTS. `createUserCategory` returns the existing row when the
  name is taken, in its own casing and with its own `isIncome`, rather than
  refusing. The picker's list can be stale against another tab, and what
  must not happen is "groceries" beside "Groceries".
  THE PACK STILL INSTALLS. `installRulePack` finds categories by exact name
  and creates only what is missing, so an operator's categories survive a
  reinstall and `pendingPackRules` stays at zero. If a later pack ships a
  name an operator already made, the pack's rules point at the operator's
  row.
  CREATING ASSIGNS NOTHING. The action makes the row and returns its id; the
  picker follows with the same write an existing category gets
  (`setTransactionCategory`, or `createRuleFromMerchant` in rule mode). So a
  new category reaches a row by the one path that marks it MANUAL and
  regenerates insights, and reaches a rule by the one path that leaves
  MANUAL rows alone. Checked in the browser both ways: a rule to a new
  category moved an uncategorized merchant's row with source RULE, and left
  54 hand-categorized rows of another merchant exactly where they were.
  NO INSIGHT IS REGENERATED by the creation itself: a category with no
  transaction changes no total.
  NOT BUILT: renaming and deleting. A category made by mistake stays in the
  list until one of those exists, which is why bare Enter cannot make one.
  (Built 2026-10-04: the next entry. Bare Enter still makes nothing.)

- RENAMING AND DELETING A CATEGORY (2026-10-04). A page, /categories, not a
  tab: reached from the foot of the ledger's category picker, because the
  picker is where a category is made and where a mistaken one is noticed.
  It lists every category with the rows filed under it (a link into the
  ledger) and the rules that set it.
  ONLY THE OPERATOR'S OWN. Checked before building, by grepping for every
  category NAME the code compares against: installRulePack finds its
  categories by exact name and creates what is missing, so a renamed pack
  category comes back, empty, beside the renamed one on the next upgrade;
  readiness reads "Rent & Housing", the subscription detector excludes
  "Rent & Housing" and "Taxes", the reimbursement ranker's UNSPLITTABLE set
  is seven pack names, and "Income" is made isIncome by name. Every name the
  code compares against is a pack name, so the line is the pack list itself
  (`isPackCategory`). The page says why in one sentence rather than greying
  out controls with no reason.
  SERVER-ONLY MODULE. The writes live in `lib/categoryEdits.ts`, not beside
  creation in `categories.ts`, because the picker imports categories.ts into
  the browser and these reach the rule pack and the closed box. The naming
  rules stay in categories.ts, so a rename is held to exactly what a
  creation is: whitespace collapsed, 40 characters, reserved names refused.
  A RENAME NEVER MERGES. Renaming onto a name another category carries, in
  any casing, is refused with the way to do it instead (delete this one and
  move its rows there). The trip rename does merge, warned, but a category
  merge moves RULES as well as rows, and the page that says so before it
  writes is delete's. Changing only the casing of its own name is allowed.
  Insights regenerate on a rename: their payloads carry category NAMES.
  A DELETE MOVES EVERYTHING FIRST, in one batch, and asks where to when
  anything points at the category (no default: either would be a guess, and
  nothing undoes it). INTO A CATEGORY it is a merge: rows keep their source
  (a MANUAL row stays the operator's decision under the other name) and the
  rules retarget, so a row a rule put there is still that rule's. INTO
  UNCATEGORIZED each row is cleared by the write the picker's "none" makes
  (whenCleared): AGGREGATOR and back in the review queue, or, in a closed
  box, a transfer at once. A rule that set only this category is REMOVED and
  one that also sets a flow keeps the flow. The FOREIGN KEY is why: both
  references are ON DELETE SET NULL, and a rule left setting no category and
  no flow still matches FIRST in applyRules and writes "no category" over
  every row it reaches, shadowing the pack rule beneath it. Pinned by
  categories.test.ts: after a delete into Uncategorized, the next rule pass
  gives the cleared Whole Foods row to the pack's Groceries, which the
  orphaned rule would have blocked.
  Driven in the browser against invented demo data before shipping: a
  rename refused onto "GROCERIES" in the action's own words, a rename
  reaching the ledger (the P2P suggestion's ✓ included), a merge of 9 rows
  and 1 rule into Shopping (29 to 38 rows, 63 to 64 rules), and a category
  made in the picker and deleted into Uncategorized, its row read back as
  AGGREGATOR with no category and no rule left pointing at nothing.
- A CARD-NETWORK P2P PAYMENT KEYS ON ITS MERCHANT (2026-10-15). Venmo paid
  with a debit card reaches a statement as a card purchase: "Purchase
  authorized on 03/14 Venmo* VISA Direct NY S0000000000000001 Card 1234". It
  is P2P (the description names the rail), so the grouped review keyed it on
  `payeeKey(description)`, which cuts at the date and leaves "purchase
  authorized": the bank's bookkeeping, naming neither the rail nor anyone on
  it. The review showed those payments as one "Purchase Authorized" payee,
  and deciding it would have written DESCRIPTION CONTAINS "purchase
  authorized" at user priority: every debit card purchase on the account,
  past and future. The ledger's label read the same cut, so the row looked
  as it was keyed. Found before any decision was made on a real queue.
  The description's key now has to EARN its place: it is used when it names
  the rail (every Zelle and Venmo line that names a person does) or when the
  merchant names no one beyond the rail ("zelle transfer", where the person
  is only ever in the description). Otherwise the row keys on its merchant
  like any purchase: for a statement row that is the payee the layout read
  (wellsFargoPayee), "venmo* visa direct ny", a MERCHANT rule matching
  exactly those payments. One function, `keysOnDescription` in grouping.ts,
  answers for both groupByPayee and merchantLabel, so the row read and the
  group decided name the same payee (merchantLabel.test.ts pins the pair).
  `payeeKey` itself is unchanged: its truncate-not-delete is load-bearing.
  On the real queue only the card-network P2P rows changed key; every
  Zelle and every non-P2P row kept its own.
- COVERAGE IS MEASURED, AND AGREEMENT WITH IT (2026-10-16). The operator
  asked what a new user importing ten thousand rows would face, so the first
  question was how much the pack claims on its own. `npm run rules:coverage`
  answers it: the code's PACK_RULES (never the database's installed rules,
  which lag the code until `upgrade`, nor the operator's own) through the real
  matcher over every row that is not a transfer, not inside an investment
  account and not P2P (held for review by design, counted apart), as if none
  had been categorized. On one real history the shipped pack claimed about
  half of those rows and agreed with the operator's own choices almost every
  time: accurate, but too few names. Coverage alone would reward a greedy
  rule, so the same run reports AGREEMENT on the rows the operator has
  categorized since; a change that lifts coverage and drops agreement is a
  guess, not a rule. The output names the operator's payees and figures, so
  it stays on the machine that ran it.
  The second pass of names it led to: transit agencies by the short names
  their fare systems bill under (word-bounded; "marta" left out as a given
  name), game stores ("steamgames", not bare "steam", which is also a carpet
  cleaner), two subscription services, a grocery chain, the plurals the first
  Dining pass's word boundary shut out ("tacos", "bagels", "burgers"),
  "restaura" as fixed-width descriptor columns truncate "restaurant", and
  paychecks the bank abbreviated ("DIRECT DEP", "DIR DEP"). Interest stays
  unfiled on purpose: "INTEREST PAYMENT" is money in on a savings account and
  money out on a loan, and a pack rule cannot see the sign. Together they lift
  that history's coverage to about seven rows in ten, with agreement still
  high. Where an operator files a pack name differently, a judgment call the
  pack cannot know, their own rule outranks the pack and their rows do not
  move.
  Simulated as `npm run upgrade` on a copy of a verified backup: a handful of
  rows changed, every one previously uncategorized; `rules:audit` on that
  copy reports no rule matching mid-word.
  The ceiling is the long tail: most of the payees still missed appear once
  (a local bakery, a bar), with no word in the name a rule could read. Rules
  cannot reach those; making the review queue fast is the next lever.
- GROUPED REVIEW SUGGESTS, AND APPLIES IN ONE BATCH (2026-10-16). Rules end
  where a payee's name says nothing a rule can read, so for a new user the
  long tail is the review queue, and a queue decided one payee at a time is
  what turns a ten-thousand-row import into an afternoon. Each payee now
  opens with a suggested category and the words of its evidence, and "Apply
  all" writes every payee with a choice at once.
  SCORED BEFORE SHIPPING. Each candidate source was run over one operator's
  own categorized payees that the pack does not claim, with that payee's rows
  hidden from what it learns from, against the category the operator chose
  (from rows reviewed as they arrived, not a history categorized in bulk).
  Right every time it fired: the same payee categorized before; the same
  payee spelled another way, met on a SKELETON (its first two words of
  letters, so store numbers, punctuation and phone digits fall away);
  money IN described as interest or a deposit (Income; the pack cannot say
  this, as it cannot see the sign); the same amount every month
  (Subscriptions); and a P2P memo read by the pack's own generic words
  ("pizza"). These PRE-FILL the choice. Right about three times in four: a
  distinctive word of the payee's NAME shared with payees categorized one
  way. Right about six times in ten: a person's past payments, the per-row
  P2P suggestion, because a friend is paid back for dinner one month and a
  trip the next. Those two are GUESSES: a one-tap button beside the payee,
  never pre-filled, so "apply all" never applies a guess nobody looked at.
  WHAT FAILED FIRST. Shared words across the whole descriptor misfired on
  towns: a descriptor ends where it was bought, and a shared town name filed a
  dentist as Income. Words now come from the name only (its first two, past
  the bank's bookkeeping, never a place word). A skeleton shared by many
  payees is a generic phrase ("main street ..."), not one store: a twin needs
  at most two siblings. A P2P payee is never matched by spelling or by word,
  since a person's name says nothing about what they were paid for.
  ONE BATCH. `categorizeGroups` checks every decision as a single one is
  checked and refuses the whole batch naming the first bad payee, reads the
  existing rules once, creates the new ones in one write, confirms waiting
  P2P rows for every payee in ONE read (confirmP2PMatches takes a batch), and
  re-reads the stored rows ONCE; a single "Apply" is a batch of one. The undo
  (GroupUndo now lists every rule it wrote) restores each rule and every row,
  rows going back to the same values written together. Verified on a copy of
  a real backup: a batch of three applied, and undone, left every rule and
  every transaction identical to before.
  The queue also stopped opening zoomed out on a phone: five columns measured
  wider than 375px, so below md the flow and total ride under the payee name.
- A CARD'S TRAVEL BENEFIT CREDIT FILES UNDER TRAVEL (2026-12-06). A card's
  "ANNUAL HOTEL CREDIT" arrives as an inflow on the card; uncategorized, an
  inflow is income, so the benefit inflated income while the stay it paid for
  stayed whole in travel spending. A categorized inflow already nets against
  its category (insights/reimbursements.ts), so the fix is one DESCRIPTION
  regex at 260: a travel word (hotel, travel, airline, airline fee, airline
  incidental) standing right before "credit", and never "credit card",
  "credit crd" or "credit union" after it. Placed after the card-payment band
  (210) so "HOTEL CREDIT CARD PAYMENT" stays a transfer. A bare "statement
  credit" or "return credit" is a refund of anything and stays unfiled; a
  stay itself is untouched. The corpus pins both halves.
