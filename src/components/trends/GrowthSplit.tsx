import { money } from "../../lib/ui/format";
import type { CSSProperties } from "react";
import { wholePercents } from "../../lib/ui/spendingBreakdown";

/** The hatched fill a lost part is drawn in: its own colour, so its identity holds. By year's rows and the card's bar both wear it. */
export function lossFill(color: string): CSSProperties {
  return {
    backgroundImage: `repeating-linear-gradient(135deg, ${color} 0 1.5px, transparent 1.5px 4px)`,
    boxShadow: `inset 0 0 0 1px ${color}`,
  };
}

/** A loss is never drawn thinner than this, or a small one beside a large gain is a sliver the hatch cannot show on. */
export const LOSS_MIN_PX = 6;

/**
 * Saved against markets: the two colours the By year bars use, named once
 * each. A swatch carries identity; the words beside it stay in ink.
 */
export function Swatch({ part }: { part: "saved" | "markets" }) {
  return (
    <span
      aria-hidden
      className={`inline-block h-[9px] w-[9px] shrink-0 rounded-[2px] ${part === "saved" ? "bg-chart1" : "bg-chart2"}`}
    />
  );
}

/**
 * What a span's growth was made of, as one bar with its two parts named
 * beneath it: the labels ARE the legend, so no figure is printed twice.
 *
 * The bar is always drawn, each part as long as its dollars. When both grew
 * it is one whole split in two, and each part carries its share. When one
 * shrank (saving that markets more than took back, operator 2026-11-28: the
 * bar simply vanished then) there is no whole to divide, so it DIVERGES from
 * a zero mark: what grew runs right of it, what shrank left, and no share is
 * printed.
 */
export function GrowthSplit({ saved, markets, joined = 0 }: { saved: number; markets: number; joined?: number }) {
  const both = saved > 0 && markets > 0;
  const [savedShare, marketShare] = both ? wholePercents([saved / (saved + markets), markets / (saved + markets)]) : [null, null];
  const has = (n: number) => Math.abs(n) >= 0.005;
  // Drawn as By year draws its rows (NetWorthYears SplitBar): saved always
  // beside the zero line, a loss hatched in its part's colour (lossFill) and
  // never thinner than LOSS_MIN_PX, so one reading serves both charts.
  const up = [
    ...(saved > 0 && has(saved) ? [{ key: "saved", value: saved, colour: "bg-chart1" }] : []),
    ...(markets > 0 && has(markets) ? [{ key: "markets", value: markets, colour: "bg-chart2" }] : []),
  ];
  const down = [
    ...(markets < 0 && has(markets) ? [{ key: "markets", value: markets, colour: "var(--chart2)" }] : []),
    ...(saved < 0 && has(saved) ? [{ key: "saved", value: saved, colour: "var(--chart1)" }] : []),
  ];
  return (
    <div className="mb-5 max-w-[560px]">
      {up.length + down.length > 0 &&
        (down.length === 0 ? (
          <div className="mb-2 flex h-2.5 gap-[2px]" aria-hidden>
            {up.map((p, i) => (
              <div
                key={p.key}
                className={`${p.colour} ${i === 0 ? "rounded-l-[4px]" : ""} ${i === up.length - 1 ? "rounded-r-[4px]" : ""}`}
                style={{ flexGrow: p.value }}
              />
            ))}
          </div>
        ) : (
          <div className="mb-2 flex h-2.5 items-stretch gap-[2px]" aria-hidden data-diverging="">
            {down.map((p, i) => (
              <div
                key={p.key}
                data-loss=""
                className={i === 0 ? "rounded-l-[4px]" : ""}
                style={{ flexGrow: -p.value, minWidth: `${LOSS_MIN_PX}px`, ...lossFill(p.colour) }}
              />
            ))}
            {/* Zero: what shrank lies left of it, what grew right. */}
            <div className="-my-1 w-[2px] shrink-0 bg-ink" />
            {up.map((p, i) => (
              <div key={p.key} className={`${p.colour} ${i === up.length - 1 ? "rounded-r-[4px]" : ""}`} style={{ flexGrow: p.value }} />
            ))}
          </div>
        ))}
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[0.78rem] text-faint">
        <span className="inline-flex items-center gap-1.5">
          <Swatch part="saved" />
          Saved <span className={`font-money font-semibold tabular ${saved < 0 ? "text-neg" : "text-ink"}`}>{money(saved)}</span>
          {savedShare !== null && <span>{savedShare}%</span>}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Swatch part="markets" />
          Markets <span className={`font-money font-semibold tabular ${markets < 0 ? "text-neg" : "text-ink"}`}>{money(markets)}</span>
          {marketShare !== null && <span>{marketShare}%</span>}
        </span>
      </div>
      {/* The key By year carries, word for word: one meaning for the hatch. */}
      {down.length > 0 && (
        <p className="inline-flex items-center gap-1 pt-1 text-[0.78rem] text-faint">
          <span aria-hidden className="inline-block h-[9px] w-[14px] rounded-[2px]" style={lossFill("var(--chart2)")} />
          A hatched bar, left of the line, is a loss.
        </p>
      )}
      {/* An account joining the total brings its whole balance: part of the
          change, and neither saved nor markets, so it is named apart. */}
      {Math.abs(joined) >= 0.5 && (
        <p className="pt-1 text-[0.78rem] text-faint">
          The rest, <span className="font-money tabular text-ink">{money(Math.abs(joined))}</span>, is accounts{" "}
          {joined > 0 ? "joining" : "leaving"} the total, not saving.
        </p>
      )}
    </div>
  );
}
