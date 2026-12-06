import type {
  AccountType,
  Connector,
  NormalizedAccount,
  NormalizedTransaction,
} from '../../types/contracts';
import { normalizeMerchant, sanitizeBankText } from './normalize';
import { recordUsage } from '../usage/meter';

/**
 * SimpleFIN Bridge connector (https://www.simplefin.org/protocol.html).
 *
 * Auth model, per HARD RULES: bank credentials live exclusively with the
 * SimpleFIN Bridge — this app only ever holds the access URL (a revocable,
 * read-only feed credential), which comes from .env.
 *
 * Protocol notes:
 * - The access URL embeds basic-auth credentials. fetch() rejects URLs with
 *   embedded credentials, so they're extracted into an Authorization header.
 * - Amounts arrive as signed strings, negative = money out — already our
 *   convention. balance-date/posted are unix seconds.
 * - Pending transactions are skipped: they mutate or vanish, which would
 *   corrupt the (accountId, externalId) dedupe key.
 */

interface SimplefinOrg {
  name?: string;
  domain?: string;
}

interface SimplefinTransaction {
  id: string;
  posted: number;
  amount: string;
  description?: string;
  payee?: string;
  pending?: boolean;
}

interface SimplefinAccount {
  id: string;
  name: string;
  currency: string;
  balance: string;
  'balance-date': number;
  org?: SimplefinOrg;
  transactions?: SimplefinTransaction[];
}

export interface SimplefinResponse {
  errors?: string[];
  /**
   * The bridge's STRUCTURED errors, which its developer guide says every
   * response carries and every app must show its users. Read alongside
   * `errors`: until 2026-12 only `errors` was read, so anything the bridge put
   * here alone never reached /providers.
   */
  errlist?: unknown[];
  accounts?: SimplefinAccount[];
}

/** Every warning text the bridge sent, from both error fields, once each. */
export function feedErrorTexts(data: SimplefinResponse): string[] {
  const texts: string[] = [];
  for (const e of data.errors ?? []) if (typeof e === 'string' && e.trim() !== '') texts.push(e.trim());
  for (const e of Array.isArray(data.errlist) ? data.errlist : []) {
    if (typeof e === 'string') {
      if (e.trim() !== '') texts.push(e.trim());
      continue;
    }
    if (e === null || typeof e !== 'object') continue;
    const fields = e as Record<string, unknown>;
    const msg = [fields.msg, fields.message].find((m): m is string => typeof m === 'string' && m.trim() !== '');
    if (msg !== undefined) texts.push(msg.trim());
    else if (typeof fields.code === 'string' && fields.code !== '') texts.push(`SimpleFIN reported ${fields.code}`);
  }
  return [...new Set(texts)];
}

/**
 * A deposit account, whatever else its name says. "Platinum Savings" is a
 * Wells Fargo savings account and "Schwab Bank Investor Checking" is a
 * checking account at a broker — without settling these first, the card
 * products and broker names below would each claim one.
 */
const DEPOSIT_WORDS = /\b(checking|savings|money market|cash management|certificate of deposit|cd)\b/;
/** Before the card words, so a "Home Equity Line of Credit" is not a card. */
const LOAN_WORDS = /\b(loan|mortgage|heloc|line of credit)\b/;
const CARD_WORDS = /\b(credit|visa|mastercard|amex|american express|discover|card)\b/;
const INVESTMENT_WORDS =
  /\b(broker|invest|retirement|401k|401\(k\)|403b|roth|fidelity|vanguard|schwab|etrade|e\*trade|robinhood|merrill|betterment|wealthfront)|\b(ira|hsa)\b/;
/**
 * Card product names, for the statements that name the product and nothing
 * else: "Chase Sapphire Preferred" carries no card word at all, so it fell
 * through to DEPOSITORY and counted a credit-card balance as an asset.
 * Checked AFTER the investment names on purpose — "gold" and "platinum" are
 * fund names too, and a Fidelity Gold fund is not an Amex.
 */
const CARD_PRODUCTS =
  /\b(sapphire|freedom|slate|ink\b|platinum|gold|blue cash|skymiles|bonvoy|hilton honors|venture|quicksilver|savor|spark|active cash|autograph|reflect|bilt|double cash|custom cash|aadvantage|strata)/;

/**
 * SimpleFIN provides no account-type field, so type is inferred from
 * name/institution keywords. DEPOSITORY is the fallback; a wrong guess is
 * correctable in the DB and stays stable on re-sync (sync only sets type
 * at account creation).
 *
 * The order below is load-bearing — every list here collides with another,
 * and each guard's reason is on the constant it protects.
 */
export function inferAccountType(accountName: string, orgName: string): AccountType {
  const haystack = `${accountName} ${orgName}`.toLowerCase();
  if (DEPOSIT_WORDS.test(haystack)) return 'DEPOSITORY';
  if (LOAN_WORDS.test(haystack)) return 'LOAN';
  if (CARD_WORDS.test(haystack)) return 'CREDIT';
  if (INVESTMENT_WORDS.test(haystack)) return 'INVESTMENT';
  if (CARD_PRODUCTS.test(haystack)) return 'CREDIT';
  return 'DEPOSITORY';
}

/** Exchange a one-time setup token (base64 claim URL) for the access URL. */
export async function claimSetupToken(setupToken: string): Promise<string> {
  const trimmed = setupToken.trim();
  const claimUrl = trimmed.startsWith('http')
    ? trimmed
    : Buffer.from(trimmed, 'base64').toString('utf8').trim();
  if (!claimUrl.startsWith('https://')) {
    throw new Error('Setup token did not decode to an https claim URL');
  }
  const res = await fetch(claimUrl, { method: 'POST' });
  if (!res.ok) {
    throw new Error(`Claim failed (${res.status}): setup tokens are single-use. Generate a fresh one`);
  }
  return (await res.text()).trim();
}

export class SimplefinConnector implements Connector {
  readonly type = 'SIMPLEFIN';
  /** The bridge answers at most 90 days of transactions a request. */
  readonly maxHistoryDays = 90;

  private readonly baseUrl: string;
  private readonly authHeader: string;
  private cached: SimplefinResponse | null = null;
  private cachedSince: number | null = null;
  private warnings: string[] = [];

  constructor(accessUrl: string) {
    // Parse defensively: a malformed access URL must never reach an error
    // message or log, because it embeds basic-auth credentials (Node's
    // URL parse error would echo the raw string back).
    let url: URL;
    try {
      url = new URL(accessUrl);
    } catch {
      throw new Error('SIMPLEFIN_ACCESS_URL is not a valid URL (expected https://user:pass@host/simplefin)');
    }
    if (url.username === '' || url.password === '') {
      throw new Error('SimpleFIN access URL must embed credentials (https://user:pass@host/simplefin)');
    }
    const credentials = `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`;
    this.authHeader = `Basic ${Buffer.from(credentials).toString('base64')}`;
    url.username = '';
    url.password = '';
    this.baseUrl = url.toString().replace(/\/$/, '');
  }

  private async fetchData(since: Date): Promise<SimplefinResponse> {
    const sinceUnix = Math.floor(since.getTime() / 1000);
    if (this.cached !== null && this.cachedSince !== null && this.cachedSince <= sinceUnix) {
      return this.cached;
    }
    // The bridge expects at most 24 of these a day and disables a token that
    // keeps exceeding it; /providers shows today's count against that.
    recordUsage('simplefin.requests', 1);
    const res = await fetch(`${this.baseUrl}/accounts?start-date=${sinceUnix}`, {
      headers: { Authorization: this.authHeader },
    });
    if (!res.ok) {
      throw new Error(`SimpleFIN request failed: ${res.status} ${res.statusText}`);
    }
    const data = (await res.json()) as SimplefinResponse;
    const reported = feedErrorTexts(data);
    if (reported.length > 0) {
      // SimpleFIN uses errors for warnings too (e.g. "connect a bank");
      // surface them without failing the sync. The sync pipeline persists
      // them to SyncLog via feedWarnings().
      this.warnings = [...new Set([...this.warnings, ...reported])];
      console.warn('SimpleFIN reported:', reported.join('; '));
    }
    this.cached = data;
    this.cachedSince = sinceUnix;
    return data;
  }

  feedWarnings(): string[] {
    return [...this.warnings];
  }

  async listAccounts(): Promise<NormalizedAccount[]> {
    // One API call serves both listAccounts and fetchTransactions — the
    // /accounts endpoint returns everything. 30 days back is plenty for
    // the account listing; fetchTransactions refetches if it needs more.
    const data = await this.fetchData(new Date(Date.now() - 30 * 86_400_000));
    return (data.accounts ?? []).map((a) => ({
      externalId: a.id,
      connectorType: this.type,
      institution: sanitizeBankText(a.org?.name ?? a.org?.domain ?? 'Unknown'),
      name: sanitizeBankText(a.name),
      type: inferAccountType(a.name, a.org?.name ?? ''),
      currency: a.currency,
      balance: Number(a.balance),
      balanceDate: new Date(a['balance-date'] * 1000),
      isStale: false,
    }));
  }

  async fetchTransactions(since: Date): Promise<NormalizedTransaction[]> {
    const data = await this.fetchData(since);
    const txns: NormalizedTransaction[] = [];
    for (const account of data.accounts ?? []) {
      for (const t of account.transactions ?? []) {
        if (t.pending === true || t.posted === 0) continue;
        const date = new Date(t.posted * 1000);
        if (date.getTime() < since.getTime()) continue;
        const amount = Number(t.amount);
        const description = sanitizeBankText(t.description ?? '');
        txns.push({
          accountExternalId: account.id,
          externalId: t.id,
          date,
          amount,
          description,
          normalizedMerchant: normalizeMerchant(t.payee !== undefined && t.payee !== '' ? t.payee : description),
          flow: amount >= 0 ? 'INFLOW' : 'OUTFLOW',
          source: this.type,
        });
      }
    }
    return txns;
  }
}
