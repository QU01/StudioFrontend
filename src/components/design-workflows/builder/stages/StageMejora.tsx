"use client";

// Etapa 4 · Mejora — estrategia de optimización de la campaña: nsga2 (global
// multiobjetivo), gradient (local, requiere backend core) o chained (global →
// refinamiento local). n_starts solo aplica a gradient/chained. La card
// "Custom" queda deshabilitada: llega en F3.

import { GitBranch, Lock, Route, TrendingDown } from "lucide-react";
import type { ImprovementSpec } from "@/lib/designWorkflows";
import { useT } from "@/lib/i18n";
import { Eyebrow, NumberField, cardStyle } from "../bits/controls";

interface StageMejoraProps {
  improvement: ImprovementSpec;
  onChange: (i: ImprovementSpec) => void;
}

// Los `title` son valores de enum del backend (datos persistidos): verbatim.
const STRATEGIES: {
  id: ImprovementSpec["strategy"];
  title: string;
  subtitleKey: string;
  icon: typeof Route;
}[] = [
  {
    id: "nsga2",
    title: "nsga2",
    subtitleKey: "designWorkflows.builder.mejora.nsga2Subtitle",
    icon: Route,
  },
  {
    id: "gradient",
    title: "gradient",
    subtitleKey: "designWorkflows.builder.mejora.gradientSubtitle",
    icon: TrendingDown,
  },
  {
    id: "chained",
    title: "chained",
    subtitleKey: "designWorkflows.builder.mejora.chainedSubtitle",
    icon: GitBranch,
  },
];

export function StageMejora({ improvement, onChange }: StageMejoraProps) {
  const t = useT();
  const showNStarts = improvement.strategy === "gradient" || improvement.strategy === "chained";

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
        <Eyebrow>{t("designWorkflows.builder.mejora.strategyEyebrow")}</Eyebrow>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {STRATEGIES.map((s) => {
            const active = improvement.strategy === s.id;
            const Icon = s.icon;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onChange({ ...improvement, strategy: s.id })}
                className="flex flex-col items-start gap-2 rounded-lg p-4 text-left transition-all"
                style={{
                  background: active ? "rgba(58,160,255,0.1)" : "var(--surface-1)",
                  border: active
                    ? "1px solid var(--electric)"
                    : "1px solid rgba(255,255,255,0.06)",
                }}
              >
                <span className="inline-flex items-center gap-2">
                  <Icon
                    size={16}
                    style={{ color: active ? "var(--electric)" : "var(--ink-dim)" }}
                  />
                  <span
                    style={{
                      fontFamily: "var(--quasar-font-mono)",
                      fontSize: "var(--text-xs)",
                      color: active ? "var(--ink-primary)" : "var(--ink-muted)",
                    }}
                  >
                    {s.title}
                  </span>
                </span>
                <span
                  style={{
                    fontFamily: "var(--quasar-font-sans)",
                    fontSize: "var(--text-sm)",
                    color: "var(--ink-muted)",
                    lineHeight: 1.5,
                  }}
                >
                  {t(s.subtitleKey)}
                </span>
              </button>
            );
          })}

          {/* Custom — deshabilitada hasta F3 */}
          <div
            aria-disabled
            className="flex flex-col items-start gap-2 rounded-lg p-4 opacity-50 cursor-not-allowed"
            style={{
              background: "var(--surface-1)",
              border: "1px dashed var(--surface-3)",
            }}
          >
            <span className="inline-flex items-center gap-2">
              <Lock size={16} style={{ color: "var(--ink-dim)" }} />
              <span
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "var(--text-xs)",
                  color: "var(--ink-muted)",
                }}
              >
                custom
              </span>
            </span>
            <span
              style={{
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "var(--text-sm)",
                color: "var(--ink-dim)",
                lineHeight: 1.5,
              }}
            >
              {t("designWorkflows.builder.mejora.customSubtitle")}
            </span>
          </div>
        </div>
      </div>

      {showNStarts && (
        <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
          <Eyebrow>{t("designWorkflows.builder.mejora.multiStartEyebrow")}</Eyebrow>
          <div className="flex items-center gap-3 flex-wrap">
            <span
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "var(--text-xs)",
                color: "var(--ink-primary)",
              }}
            >
              n_starts
            </span>
            <NumberField
              value={improvement.n_starts}
              min={1}
              step={1}
              onChange={(n) =>
                onChange({
                  ...improvement,
                  n_starts: Math.max(1, Math.round(n ?? 1)),
                })
              }
            />
            <span style={{ fontSize: "var(--text-sm)", color: "var(--ink-muted)" }}>
              {t("designWorkflows.builder.mejora.nStartsHint")}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
