"use client";

import { MaturityBadge } from "@/components/pipeline/MaturityBadge";
import { labelStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import type { Maturity } from "@/lib/pipeline/contracts";

const ROWS: { maturity: Maturity; hint: string }[] = [
  { maturity: "stable", hint: "pipeline.maturity.stableHint" },
  { maturity: "beta", hint: "pipeline.maturity.betaHint" },
  { maturity: "demo", hint: "pipeline.maturity.demoHint" },
];

/** Fixed foot of the library (D-224): the three maturity levels with their definitions. */
export function MaturityLegend() {
  const t = useT();
  return (
    <section className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-3 text-xs text-[var(--ink-muted)]">
      <h3 className="m-0" style={labelStyle}>{t("pipeline.maturity.legendTitle")}</h3>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {ROWS.map(row => (
          <li key={row.maturity} className="flex items-start gap-2">
            <span className="shrink-0"><MaturityBadge maturity={row.maturity} variant="compact" showStable /></span>
            <span>{t(row.hint)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
