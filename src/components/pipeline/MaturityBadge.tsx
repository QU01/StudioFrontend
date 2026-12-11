"use client";

import { StatusPill } from "@/components/shell/StatusPill";
import { labelStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import type { Maturity } from "@/lib/pipeline/contracts";
import { chrome } from "@/lib/ui/chrome";

export interface MaturityBadgeProps {
  maturity: Maturity;
  /** `compact`: small mono label for cards and rows. `pill`: the full pill for the sheet, legend and picker. */
  variant: "compact" | "pill";
  /** Stable is the silent default: it only paints when asked (legend, sheet header). */
  showStable?: boolean;
}

/** D-224: Estable / Beta / Demo with the definition as tooltip. Stable never shows a compact badge on cards. */
export function MaturityBadge({ maturity, variant, showStable = false }: MaturityBadgeProps) {
  const t = useT();
  if (maturity === "stable" && !showStable) return null;
  const label = maturity === "stable" ? t("pipeline.maturity.stable") : maturity === "beta" ? t("pipeline.maturity.beta") : t("pipeline.maturity.demo");
  const hint = maturity === "stable" ? t("pipeline.maturity.stableHint") : maturity === "beta" ? t("pipeline.maturity.betaHint") : t("pipeline.maturity.demoHint");
  if (variant === "pill") {
    return (
      <span title={hint} className="inline-flex">
        <StatusPill tone={maturity === "stable" ? "ok" : maturity === "beta" ? "warn" : "neutral"} dashed={maturity === "demo"}>{label}</StatusPill>
      </span>
    );
  }
  const palette = maturity === "stable" ? chrome.pill.ok : maturity === "beta" ? chrome.pill.warn : { bg: chrome.chip, border: "rgba(255,255,255,0.16)", text: "var(--ink-muted)" };
  return (
    <span title={hint} style={{
      ...labelStyle, display: "inline-flex", alignItems: "center", borderRadius: 999, padding: "2px 8px",
      background: palette.bg, color: palette.text, border: `1px ${maturity === "demo" ? "dashed" : "solid"} ${palette.border}`,
    }}>{label}</span>
  );
}
