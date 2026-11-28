import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GrowthSplit } from "./GrowthSplit";
import { spanLabel } from "./NetWorthCard";

// Invented figures.
const html = (saved: number, markets: number) => renderToStaticMarkup(createElement(GrowthSplit, { saved, markets }));
const widths = (markup: string) => [...markup.matchAll(/flex-grow:\s*([\d.]+)/g)].map((m) => Number(m[1]));

describe("GrowthSplit", () => {
  it("splits one whole when both parts grew, each with its share", () => {
    const out = html(3000, 1000);
    expect(out).not.toContain("data-diverging");
    expect(widths(out)).toEqual([3000, 1000]);
    expect(out).toContain("75%");
    expect(out).toContain("25%");
  });

  it("still draws the bar when markets fell: diverging from zero, sized by dollars, no shares", () => {
    const out = html(1500, -2000);
    expect(out).toContain("data-diverging");
    // Markets' loss left of zero, then saving right of it.
    expect(widths(out)).toEqual([2000, 1500]);
    expect(out).not.toMatch(/\d%/);
  });

  it("draws both left of zero when both shrank, and nothing for a part that is zero", () => {
    expect(widths(html(-200, -800))).toEqual([200, 800]);
    expect(widths(html(500, 0))).toEqual([500]);
    expect(html(0, 0)).not.toContain("flex-grow");
  });
});

describe("spanLabel", () => {
  it("names the days inside one year without it, and both years across New Year", () => {
    expect(spanLabel("2026-08-14", "2026-11-28", true)).toBe("Aug 14 to Nov 28");
    expect(spanLabel("2026-12-20", "2027-01-05", true)).toBe("Dec 20, 2026 to Jan 5, 2027");
    expect(spanLabel("2026-08", "2026-11", false)).toBe("Aug 2026 to Nov 2026");
  });
});
