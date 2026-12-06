import type { NextRequest } from "next/server";
import { prisma } from "../../../../lib/prisma";
import { SimplefinConnector } from "../../../../lib/connectors/simplefin";
import { isDemo } from "../../../../lib/demo/mode";
import { reseedDemo } from "../../../../lib/demo/reseed";
import { demoResetDue, demoResetHold, recordDemoReset } from "../../../../lib/demo/resetDue";
import { readUsage } from "../../../../lib/usage/limits";
import { meterRequest } from "../../../../lib/usage/request";
import { SyncAlreadyRunningError } from "../../../../lib/sync/lock";
import { checkDecision, readCheckInput } from "../../../../lib/sync/schedule";
import { runSync } from "../../../../lib/sync/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Daily sync cron (Session 7). Vercel Cron GETs this with
 * `Authorization: Bearer ${CRON_SECRET}`. It pulls new SimpleFIN transactions
 * and regenerates insights via `runSync` — the sync window self-selects from
 * the `Setting` table, so no params are needed. No `prisma.$disconnect()`: the
 * warm singleton is reused across invocations. Middleware allow-lists
 * `/api/cron/*`, so this route does its own authorization.
 *
 * If insight regeneration ever exceeds the function budget, pass
 * `{ skipInsights: true }` here and run a separate insights cron.
 */
function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i += 1) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

export async function GET(request: NextRequest): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (secret === undefined || secret === "") {
    return new Response("CRON_SECRET is not configured.", { status: 503 });
  }
  const provided = request.headers.get("authorization") ?? "";
  if (!safeEqual(provided, `Bearer ${secret}`)) {
    return new Response("Unauthorized.", { status: 401 });
  }
  // vercel.json fires this every two hours: one entry is the NIGHTLY run,
  // which syncs (or resets the demo) as the single daily cron always did;
  // the rest are CHECKS, which reach the feed only when a bank is due
  // (lib/sync/schedule.ts).
  const nightly = request.nextUrl.searchParams.has("nightly");

  // The demo has no feed to check, and a reset at every check would spend the
  // Turso month its reset cap exists to protect: it answers before touching
  // the database or the meter.
  if (isDemo() && !nightly) return Response.json({ ok: true, demo: "checks are for a live feed" });
  meterRequest();

  // The public demo has no feed: its nightly job puts the invented data back
  // as of today instead, undoing whatever visitors changed and moving the
  // month being lived in forward so it is never empty. Only when that is
  // needed (lib/demo/resetDue.ts): a reseed rewrites every row, and an
  // untouched demo is left as it is.
  if (isDemo()) {
    try {
      const now = new Date();
      // Past a quarter of the free plan's month, the demo stops resetting: a
      // failed run (503) shows in Vercel's cron log, where a quiet skip would not.
      const hold = demoResetHold(await readUsage(prisma, now));
      if (hold !== null) return Response.json({ ok: false, demo: "held", reason: hold }, { status: 503 });
      const decision = await demoResetDue(prisma, now);
      if (!decision.due) return Response.json({ ok: true, demo: "unchanged", reason: decision.reason });
      const result = await reseedDemo(prisma, now);
      await recordDemoReset(prisma, now);
      return Response.json({ ok: true, demo: "reseeded", reason: decision.reason, ...result });
    } catch (e) {
      const error = e instanceof Error ? e.message : "reseed failed";
      return Response.json({ ok: false, error }, { status: 500 });
    }
  }

  const accessUrl = process.env.SIMPLEFIN_ACCESS_URL;
  if (accessUrl === undefined || accessUrl === "") {
    return Response.json({ ok: false, error: "SIMPLEFIN_ACCESS_URL is not configured." }, { status: 400 });
  }

  try {
    const connector = new SimplefinConnector(accessUrl);
    if (nightly) {
      const result = await runSync(prisma, connector, {});
      return Response.json({ ok: true, run: "nightly", ...result });
    }
    const decision = checkDecision(await readCheckInput(prisma, connector.type, new Date()));
    if (!decision.fetch) return Response.json({ ok: true, run: "check", fetched: false, ...decision });
    const result = await runSync(prisma, connector, { skipInsightsWhenUnchanged: true });
    return Response.json({ ok: true, run: "check", fetched: true, ...decision, ...result });
  } catch (e) {
    // A check landing on a Sync now in progress has nothing to add: that run
    // is fetching already. The nightly run still fails loudly, as it always has.
    if (!nightly && e instanceof SyncAlreadyRunningError) {
      return Response.json({ ok: true, run: "check", fetched: false, reason: "a sync was already running" });
    }
    const error = e instanceof Error ? e.message : "sync failed";
    return Response.json({ ok: false, error }, { status: 500 });
  }
}
