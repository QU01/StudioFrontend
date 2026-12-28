"use client";

// Etapa 4 · Mejora — estrategia de optimización de la campaña: nsga2 (global
// multiobjetivo), gradient (local, requiere backend core), chained (global →
// refinamiento local), custom (F3/F6: el humano — o QUO, bajo su revisión —
// aporta un script `propose_candidates(inputs)`; el motor conserva el loop,
// los gates y el presupuesto, el script sólo propone candidatos) o las dos de
// phycore (08-UI-SPEC §S4.1, D-138/D-141): phycore_nsga2 (motor de la familia
// Phy, determinista) y phycore_psl (búsqueda neuronal, investigación; requiere
// torch — el backend lo verifica y aquí se pregunta al probe de capacidades,
// nunca se asume). Con phycore elegido se declara el coste medido (F7b).
//
// SEGURIDAD: el editor Monaco es sólo texto. El script nunca se evalúa en el
// navegador — corre en el subprocess aislado del backend, igual que los hooks
// de Modelos de Dominio (HooksCodePanel).

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { Code2, Compass, GitBranch, Route, ShieldCheck, TrendingDown } from "lucide-react";
import type { ImprovementSpec } from "@/lib/designWorkflows";
import { useT } from "@/lib/i18n";
import { findBackend, getPhysicsCapabilities } from "@/lib/physicsCapabilities";
import { Eyebrow, NumberField, cardStyle } from "../bits/controls";
import { Section } from "../bits/Section";
import { QuoStrategyPanel } from "../bits/QuoStrategyPanel";

const MonacoEditor = dynamic(() => import("@/components/ui/MonacoEditor"), { ssr: false });

const MONACO_OPTIONS = {
  minimap: { enabled: false },
  fontSize: 13,
  fontFamily: "var(--quasar-font-mono), 'JetBrains Mono', monospace",
  lineNumbers: "on" as const,
  scrollBeyondLastLine: false,
  tabSize: 4,
  wordWrap: "off" as const,
  automaticLayout: true,
  renderLineHighlight: "all" as const,
  padding: { top: 10, bottom: 10 },
  scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
};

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
  /** Badge junto al título (sólo psl: "investigación"). */
  badgeKey?: string;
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
  {
    id: "custom",
    title: "custom",
    subtitleKey: "designWorkflows.builder.mejora.customSubtitle",
    icon: Code2,
  },
  {
    id: "phycore_nsga2",
    title: "phycore_nsga2",
    subtitleKey: "designWorkflows.builder.mejora.phycoreNsga2Subtitle",
    icon: Compass,
  },
  {
    id: "phycore_psl",
    title: "phycore_psl",
    subtitleKey: "designWorkflows.builder.mejora.phycorePslSubtitle",
    icon: Compass,
    badgeKey: "designWorkflows.builder.mejora.researchBadge",
  },
];

export function StageMejora({ improvement, onChange }: StageMejoraProps) {
  const t = useT();
  const showNStarts = improvement.strategy === "gradient" || improvement.strategy === "chained";
  const isCustom = improvement.strategy === "custom";
  const isPhycore = improvement.strategy.startsWith("phycore");

  // Disponibilidad de torch para `phycore_psl`: la única verdad es el backend.
  // `core` es CoreTorchBackend (importa torch) → `core.available` es el proxy
  // honesto; el backend rechaza psl sin torch con el mismo helper de todos modos.
  const [pslAvailable, setPslAvailable] = useState(true);
  useEffect(() => {
    let alive = true;
    getPhysicsCapabilities().then((caps) => {
      if (alive) setPslAvailable(findBackend(caps, "core")?.available ?? false);
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
        <Eyebrow>{t("designWorkflows.builder.mejora.strategyEyebrow")}</Eyebrow>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {STRATEGIES.map((s) => {
            const active = improvement.strategy === s.id;
            const Icon = s.icon;
            const disabled = s.id === "phycore_psl" && !pslAvailable;
            return (
              <button
                key={s.id}
                type="button"
                disabled={disabled}
                aria-disabled={disabled || undefined}
                onClick={() => {
                  if (!disabled) onChange({ ...improvement, strategy: s.id });
                }}
                className="flex flex-col items-start gap-2 rounded-lg p-4 text-left transition-all"
                style={{
                  background: active ? "rgba(58,160,255,0.1)" : "var(--surface-1)",
                  border: active
                    ? "1px solid var(--electric)"
                    : "1px solid rgba(255,255,255,0.06)",
                  opacity: disabled ? 0.55 : 1,
                  cursor: disabled ? "not-allowed" : "pointer",
                }}
              >
                <span className="inline-flex items-center gap-2 flex-wrap">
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
                  {s.badgeKey ? (
                    <span
                      className="inline-flex items-center rounded-full px-2 py-0.5"
                      style={{
                        fontFamily: "var(--quasar-font-mono)",
                        fontSize: "var(--text-xs)",
                        color: "var(--warning)",
                        background: "color-mix(in srgb, var(--warning) 12%, var(--surface-2))",
                        border: "1px solid color-mix(in srgb, var(--warning) 35%, transparent)",
                      }}
                    >
                      {t(s.badgeKey)}
                    </span>
                  ) : null}
                </span>
                <span
                  style={{
                    fontFamily: "var(--quasar-font-sans)",
                    fontSize: "var(--text-sm)",
                    color: "var(--ink-muted)",
                    lineHeight: 1.5,
                  }}
                >
                  {disabled ? t("designWorkflows.builder.mejora.pslNeedsTorch") : t(s.subtitleKey)}
                </span>
              </button>
            );
          })}
        </div>
        {/* Coste declarado de la estrategia phycore elegida (F7b): fila mono bajo el grid. */}
        {isPhycore ? (
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "var(--text-xs)",
              color: "var(--ink-dim)",
            }}
          >
            {t("designWorkflows.builder.mejora.phycoreCostNote")}
          </span>
        ) : null}
      </div>

      {isCustom && (
        <div className="flex flex-col gap-4">
          <Section title={t("designWorkflows.builder.mejora.custom.contractTitle")}>
            <div
              className="flex flex-col gap-2 text-[length:var(--text-xs)]"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)", lineHeight: 1.5 }}
            >
              <p>{t("designWorkflows.builder.mejora.custom.contractInputs")}</p>
              <p>{t("designWorkflows.builder.mejora.custom.contractOutputs")}</p>
              <p>{t("designWorkflows.builder.mejora.custom.contractEngineNote")}</p>
              {/* Los nombres del contrato, en mono: son identificadores, no copy. */}
              <code style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}>
                inputs = {"{"}bounds_lo, bounds_hi, theta_names, qoi_names, objectives,
                constraints, rng_seed, max_candidates{"}"} → outputs ={" "}
                {"{"}&quot;candidates&quot;: [[θ...]]{"}"}
              </code>
            </div>
          </Section>

          {/* Aviso de sandbox — siempre visible sobre el editor (patrón HooksCodePanel). */}
          <div
            className="flex items-center gap-2 px-3 py-2 rounded-md"
            style={{
              background: "color-mix(in srgb, var(--success) 10%, var(--surface-2))",
              border: "1px solid rgba(34,197,94,0.25)",
            }}
          >
            <ShieldCheck size={14} style={{ color: "var(--success)", flexShrink: 0 }} />
            <span
              className="text-[length:var(--text-xs)]"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
            >
              {t("designWorkflows.builder.mejora.custom.sandboxNote")}
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <Eyebrow>{t("designWorkflows.builder.mejora.custom.editorEyebrow")}</Eyebrow>
            <div
              className="rounded-md overflow-hidden"
              style={{ border: "1px solid var(--border)", height: 260 }}
            >
              <MonacoEditor
                height="100%"
                language="python"
                theme="vs-dark"
                value={improvement.custom_src ?? ""}
                onChange={(v) => onChange({ ...improvement, custom_src: v ?? "" })}
                options={MONACO_OPTIONS}
              />
            </div>
          </div>

          <QuoStrategyPanel onApply={(src) => onChange({ ...improvement, custom_src: src })} />
        </div>
      )}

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
