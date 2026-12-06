import { prisma } from "../prisma";
import {
  BACKUP_SETTING_KEY,
  deriveBackupStatus,
  parseBackupRun,
  type BackupSignal,
} from "../health/backup";
import { getProviderHealth, withHiddenAccounts } from "../health/health";
import { HIDDEN_ON_OVERVIEW_KEY, parseHiddenOnOverview } from "../accountDisplay";
import { PROVIDER_TRUST_CARDS } from "../health/providers";
import type { ProviderHealth, ProviderId, ProviderStatusLevel } from "../health/types";
import { FRED_API_KEY_ENV, FRED_SERIES_ID } from "../rates/mortgageRate";

/**
 * ONE status→colour mapping for every surface that paints a provider status.
 *
 * Overview carried its own three-way expression whose fallback painted
 * UNKNOWN amber, while this module's table painted it grey — so one status
 * wore two colours on two pages. The three levels of specificity (provider
 * strip, account row, review panel) are escalation, and escalation only reads
 * as escalation when the levels agree about severity.
 */
export const STATUS_DOT: Record<string, string> = {
  OK: 'bg-pos',
  // The ring: a bright amber dot alone is ~1.9:1 against a light paper.
  WARN: 'bg-warn ring-1 ring-warn-ink',
  ERROR: 'bg-neg',
  UNKNOWN: 'bg-faint',
};

/**
 * WARN and UNKNOWN fell into the same `else` and wore an identical chip, so a
 * provider with a live problem looked exactly like one that was never set up.
 * WARN takes the amber it already had on its DOT; UNKNOWN keeps the neutral
 * chip, which is what "nothing to report yet" should look like.
 */
export const STATUS_CHIP: Record<string, string> = {
  OK: 'bg-pos text-paper',
  WARN: 'bg-warn text-on-warn',
  ERROR: 'bg-neg text-paper',
  UNKNOWN: 'bg-chip text-acc',
};

/**
 * The sync schedule, in words, read from `vercel.json` rather than retyped.
 *
 * /providers could not answer "how often" at all: `schedule`, `cron`,
 * `nightly` and `23:00` appeared zero times on the page, while the FRED trust
 * card's residual-risk line said FRED can see the key ask for the series "at
 * your sync times" — naming a fact the page never stated. The disclosure rule
 * for a read-only external fetch owes the reader the IP, the key, the series
 * AND, riding the sync, the instance's schedule; three of the four were there.
 *
 * Derived from the config so the sentence cannot drift from the cron that
 * actually fires. Only the shipped `0 H * * *` shape is put into words; any
 * other expression is printed verbatim rather than mistranslated.
 */
export function cronSummary(schedule: string): string {
  const daily = /^0 (\d{1,2}) \* \* \*$/.exec(schedule);
  if (daily === null) return `on the schedule \`${schedule}\` (UTC)`;
  return `once a day at ${daily[1].padStart(2, '0')}:00 UTC`;
}

export interface CronEntry {
  path: string;
  schedule: string;
}

/**
 * The whole cron list in words: the NIGHTLY entry's time, and how often the
 * CHECK entries look for a bank's next balance (lib/sync/schedule.ts). The
 * check interval is said only when the check hours are evenly spaced daily
 * entries; anything else falls back to each schedule verbatim, never to a
 * cadence the config does not have.
 */
export function syncScheduleSummary(crons: CronEntry[]): string {
  const nightly = crons.filter((c) => /[?&]nightly\b/.test(c.path));
  const checks = crons.filter((c) => /[?&]check\b/.test(c.path));
  const verbatim = `on the schedules ${crons.map((c) => `\`${c.schedule}\``).join(', ')} (UTC)`;
  if (nightly.length !== 1 || nightly.length + checks.length !== crons.length) return verbatim;
  const night = cronSummary(nightly[0].schedule);
  if (checks.length === 0) return night;
  const hours = checks.map((c) => /^0 (\d{1,2}) \* \* \*$/.exec(c.schedule)).map((m) => (m === null ? NaN : Number(m[1])));
  if (hours.some(Number.isNaN)) return verbatim;
  const sorted = [...hours].sort((a, b) => a - b);
  const steps = new Set(sorted.slice(1).map((h, i) => h - sorted[i]));
  const every = steps.size === 1 ? [...steps][0] : null;
  const cadence = every === null ? `${checks.length} times a day` : `every ${every} hours`;
  return `${night}, and again when a bank's next balance is due, checked ${cadence}`;
}

/**
 * The last verified local backup, as THIS database's Setting records it —
 * which is the point of the Setting's cloud placement: the phone reads the
 * cloud instance, whose filesystem could never see data/backups/. Null when
 * never recorded (fresh instance, or a local-only user with no cloud
 * database to back up), and then /providers renders no backup line at all —
 * the FRED precedent for a feature never opted into.
 */
export async function getBackupSignal(now: Date = new Date()): Promise<BackupSignal | null> {
  const row = await prisma.setting.findUnique({ where: { key: BACKUP_SETTING_KEY } });
  return deriveBackupStatus(parseBackupRun(row?.value ?? null), now);
}

export interface SyncLogRow {
  id: string;
  finishedAt: Date;
  durationMs: number;
  ok: boolean;
  errorText: string | null;
  feedErrors: string[];
  accountsSeen: number;
  transactionsImported: number;
  transactionsSkipped: number;
  rulesApplied: number;
  transfersLinked: number;
}

export interface ProviderView {
  health: ProviderHealth;
  /** SIMPLEFIN: access URL present in env. FRED: API key present in env.
   * CSV: always true (no standing credential). */
  configured: boolean;
  /** Shown when the provider isn't set up yet — the exact command to run. */
  setupHint: string | null;
  syncLogs: SyncLogRow[];
  /** Every log row this connector has, not just the page shown. */
  logsTotal: number;
  /** 1-based page the syncLogs slice is. */
  logsPage: number;
}

/**
 * Sync-history page size. Five rows answer "is it running and did last night
 * work"; everything older is a record you consult, one page at a time. The
 * old shape — `take: 20` with no way past 20 — was the capping-without-paging
 * bug /transactions shipped twice, latent here because SyncLog outgrows 20
 * within a month of nightly syncs.
 */
export const LOGS_PAGE_SIZE = 5;

const SETUP_HINTS: Record<ProviderId, string> = {
  // Deliberately says "this instance's environment" rather than ".env": the
  // claim script runs on your machine either way, but a cloud deployment reads
  // the access URL from the platform's variable store (see DEPLOY.md).
  SIMPLEFIN:
    "npm run simplefin:claim -- <setup-token>  →  set the printed SIMPLEFIN_ACCESS_URL in this instance's environment  →  npm run sync:simplefin",
  CSV: "npm run import:csv -- <file.csv> --mapping=<chase-checking|chase-credit|wells-fargo|fidelity> --name=<account> --type=<DEPOSITORY|CREDIT|INVESTMENT|LOAN> --institution=<bank>",
  PDF: "npm run import:pdf -- <statement.pdf or folder> --dry-run  →  read the report  →  run it again without --dry-run",
  FRED:
    `get a free API key at fredaccount.stlouisfed.org/apikeys  →  set ${FRED_API_KEY_ENV} in this instance's environment  →  the next sync stores the day's ${FRED_SERIES_ID} observation. ` +
    "Used by the /insights readiness panel only when its config declares no typed rate (npm run readiness -- --fetched-rate).",
};

/**
 * Whether /providers shows a provider's card.
 *
 * Every CONNECTOR renders, set up or not, so its trust card (data path,
 * residual risks, revocation) is readable BEFORE connecting, which is when it
 * matters most. FRED is the exception, by the operator's call (2026-10-15): it
 * is no source of transactions and turns on only through an environment
 * variable, so while unused its card is noise. It renders once the key is set
 * or a rate was ever stored (health then reports it), so an instance that opts
 * in sees the deal again.
 */
export function showsProvider(id: ProviderId, health: ProviderHealth | null, fredKeySet: boolean): boolean {
  return id !== "FRED" || health !== null || fredKeySet;
}

/**
 * The cards /providers renders: see showsProvider for which. The access URL
 * itself is a credential and is never read into page data, only its presence.
 *
 * `paging` selects which connector's history is being paged (from
 * `?logs=&logsPage=`); every other connector shows page 1. The page is
 * clamped into range, so a hand-typed `?logsPage=99` lands on the last
 * page rather than an empty table.
 */
export async function getProvidersData(
  paging: { connector?: string; page?: number } = {},
): Promise<ProviderView[]> {
  // A hidden account is named in no warning here (accountDisplay.ts); the
  // Setting rides beside the health read, costing no round trip of its own.
  const [rawHealth, hiddenRow] = await Promise.all([
    getProviderHealth(prisma),
    prisma.setting.findUnique({ where: { key: HIDDEN_ON_OVERVIEW_KEY } }),
  ]);
  const health = withHiddenAccounts(rawHealth, parseHiddenOnOverview(hiddenRow?.value ?? null));
  const byType = new Map(health.map((h) => [h.connectorType, h]));

  // ONE groupBy carries every connector's total: a count() inside the loop
  // would be three sequential round trips (one of them FRED's, which writes
  // no SyncLog and counts zero forever), and on Turso the COUNT of round
  // trips is the cost (performance.md). A zero total also skips that
  // connector's page query, so the whole pager costs the page nothing over
  // the pre-pagination shape.
  const totals = await prisma.syncLog.groupBy({ by: ["connectorType"], _count: true });
  const totalFor = new Map(totals.map((t) => [t.connectorType, t._count]));

  const views: ProviderView[] = [];
  const fredKeySet = (process.env[FRED_API_KEY_ENV] ?? "") !== "";
  for (const card of Object.values(PROVIDER_TRUST_CARDS)) {
    const existing = byType.get(card.connectorType) ?? null;
    if (!showsProvider(card.connectorType, existing, fredKeySet)) continue;
    const h: ProviderHealth =
      existing ?? {
        connectorType: card.connectorType,
        trustCard: card,
        status: "UNKNOWN",
        reasons: ["Not set up yet"],
        lastSync: null,
        lastSuccessfulSyncAt: null,
        syncOverdue: false,
        accountCount: 0,
        staleAccounts: [],
        gappedAccounts: [],
      };

    const logsTotal = totalFor.get(card.connectorType) ?? 0;
    const lastPage = Math.max(1, Math.ceil(logsTotal / LOGS_PAGE_SIZE));
    const requested =
      paging.connector === card.connectorType && Number.isInteger(paging.page) ? paging.page! : 1;
    const logsPage = Math.min(Math.max(1, requested), lastPage);
    const logs =
      logsTotal === 0
        ? []
        : await prisma.syncLog.findMany({
            where: { connectorType: card.connectorType },
            orderBy: { finishedAt: "desc" },
            take: LOGS_PAGE_SIZE,
            skip: (logsPage - 1) * LOGS_PAGE_SIZE,
          });

    const configured =
      card.connectorType === "SIMPLEFIN"
        ? (process.env.SIMPLEFIN_ACCESS_URL ?? "") !== ""
        : card.connectorType === "FRED"
          ? (process.env[FRED_API_KEY_ENV] ?? "") !== ""
          : true;

    views.push({
      health: h,
      configured,
      logsTotal,
      logsPage,
      setupHint:
        ((card.connectorType === "SIMPLEFIN" || card.connectorType === "FRED") && !configured) ||
        (existing === null && (card.connectorType === "CSV" || card.connectorType === "PDF"))
          ? SETUP_HINTS[card.connectorType]
          : null,
      syncLogs: logs.map((l) => ({
        id: l.id,
        finishedAt: l.finishedAt,
        durationMs: l.finishedAt.getTime() - l.startedAt.getTime(),
        ok: l.ok,
        errorText: l.errorText,
        feedErrors: Array.isArray(l.feedErrors) ? l.feedErrors.map(String) : [],
        accountsSeen: l.accountsSeen,
        transactionsImported: l.transactionsImported,
        transactionsSkipped: l.transactionsSkipped,
        rulesApplied: l.rulesApplied,
        transfersLinked: l.transfersLinked,
      })),
    });
  }
  return views;
}

export interface ProvidersVerdict {
  /** The worst level among the parts; the dot beside the line wears it. */
  level: ProviderStatusLevel;
  /** The line's parts, in reading order, joined with " · " on screen. */
  parts: string[];
}

/**
 * The one line /providers opens on: feeds, backup, free plan. A part that has
 * no signal at all (no backup ever recorded, local mode's absent allowance)
 * is left out rather than printed as a reassurance it has not earned; a part
 * that is not fine names who and what, so the line is a verdict and never
 * only a colour. Pure, so its wording is pinned by test.
 */
export function providersVerdict(input: {
  feeds: { name: string; status: ProviderStatusLevel }[];
  /** Calendar days since the last verified backup; null when none recorded. */
  backup: { status: ProviderStatusLevel; calendarDays: number } | null;
  /** The largest share of any free-plan allowance, as printed, and whether any line warns; null in local mode. */
  plan: { label: string; warn: boolean } | null;
}): ProvidersVerdict {
  const parts: string[] = [];
  let level: ProviderStatusLevel = 'OK';
  const worse = (s: ProviderStatusLevel) => {
    if (s === 'ERROR' || (s === 'WARN' && level === 'OK')) level = s;
  };

  const trouble = input.feeds.filter((f) => f.status === 'WARN' || f.status === 'ERROR');
  if (trouble.length > 0) {
    for (const f of trouble) worse(f.status);
    parts.push(`${trouble.map((f) => f.name).join(', ')} ${trouble.length === 1 ? 'needs' : 'need'} a look`);
  } else if (input.feeds.some((f) => f.status === 'OK')) {
    parts.push('All feeds OK');
  } else {
    parts.push('No feed signals yet');
  }

  if (input.backup !== null) {
    const { status, calendarDays } = input.backup;
    const when = calendarDays <= 0 ? 'today' : calendarDays === 1 ? 'yesterday' : `${calendarDays} days ago`;
    worse(status);
    parts.push(status === 'OK' ? `backup verified ${when}` : `backup needs a look (last verified ${when})`);
  }

  if (input.plan !== null) {
    if (input.plan.warn) worse('WARN');
    parts.push(`free plan ${input.plan.label}`);
  }
  return { level, parts };
}
