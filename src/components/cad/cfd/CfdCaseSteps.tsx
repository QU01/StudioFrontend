"use client";

// CfdCaseSteps — barra lateral de pasos del caso CFD (Geometría, Dominio, Malla, Contornos y física,
// Ejecutar, Resultados) con el estado de cada uno (hecho, activo, pendiente o con avisos; siempre
// con texto, nunca sólo por color) y un subtítulo con lo elegido. Al pie, la tarjeta de plantilla.
// `buildCaseSteps` es puro: lo prueba el arnés sin React.

import { useState, type CSSProperties } from "react";
import { Check, Circle, CircleDot, TriangleAlert } from "lucide-react";
import { CFD_TEMPLATES, type CfdTemplate } from "@/lib/cfdDomain";
import type { RunPhase } from "@/lib/cfdNative";
import { labelStyle, monoStyle } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";

export type CfdStepId = "geometry" | "domain" | "mesh" | "physics" | "run" | "results";
export type CfdStepStatus = "done" | "active" | "pending" | "warn";

export interface CfdStep {
  id: CfdStepId;
  status: CfdStepStatus;
  subtitle: string;
  enabled: boolean;
}

export interface CaseStepsInput {
  active: CfdStepId;
  geometry: string | null;
  domainSummary: string;
  domainWarnings: number;
  mesh: { status: "none" | "running" | "ok" | "error"; cells?: number | null; verdict?: string | null };
  /** Pasos 4–6 (fase 6): resumen del caso, la corrida abierta y sus resultados. */
  solve?: {
    summary: string;
    issues: number;
    warnings: number;
    phase: RunPhase | null;
    iteration?: number | null;
    maxIterations?: number | null;
    hasResults: boolean;
    cd?: number | null;
  };
}

const ORDER: CfdStepId[] = ["geometry", "domain", "mesh", "physics", "run", "results"];

export function buildCaseSteps(input: CaseStepsInput, t: Translate): CfdStep[] {
  const done: Record<CfdStepId, boolean> = {
    geometry: Boolean(input.geometry),
    domain: input.mesh.status === "ok" || input.active === "mesh",
    mesh: input.mesh.status === "ok",
    physics: Boolean(input.solve?.phase),
    run: input.solve?.phase === "converged" || input.solve?.phase === "unconverged",
    results: false,
  };
  const sv = input.solve;
  const runSub = !sv?.phase
    ? t("cad.cfd.steps.runNone")
    : sv.phase === "solving" || sv.phase === "queued"
      ? t("cad.cfd.steps.runSolving", { it: sv.iteration ?? 0, max: sv.maxIterations ?? "—" })
      : t(`cad.cfd.run.phase_${sv.phase}`);
  const resultsSub = sv?.hasResults ? (sv.cd !== null && sv.cd !== undefined ? `Cd ${Number(sv.cd.toPrecision(4))}` : t("cad.cfd.steps.resultsReady")) : t("cad.cfd.steps.resultsNone");
  const meshSub =
    input.mesh.status === "ok"
      ? t("cad.cfd.steps.meshOk", { cells: input.mesh.cells?.toLocaleString() ?? "—", verdict: input.mesh.verdict ?? "—" })
      : input.mesh.status === "running"
        ? t("cad.cfd.steps.meshRunning")
        : input.mesh.status === "error"
          ? t("cad.cfd.steps.meshError")
          : t("cad.cfd.steps.meshNone");
  const subtitle: Record<CfdStepId, string> = {
    geometry: input.geometry ?? t("cad.cfd.steps.noGeometry"),
    domain: input.domainSummary,
    mesh: meshSub,
    physics: input.mesh.status === "ok" && sv ? sv.summary : t("cad.cfd.steps.needMesh"),
    run: runSub,
    results: resultsSub,
  };
  return ORDER.map((id) => {
    const warn =
      (id === "domain" && input.domainWarnings > 0) ||
      (id === "mesh" && (input.mesh.status === "error" || input.mesh.verdict === "fail")) ||
      (id === "physics" && !!sv && input.mesh.status === "ok" && (sv.issues > 0 || sv.warnings > 0)) ||
      (id === "run" && (sv?.phase === "error" || sv?.phase === "unconverged"));
    const status: CfdStepStatus = id === input.active ? (warn ? "warn" : "active") : warn ? "warn" : done[id] ? "done" : "pending";
    // La geometría se elige fuera del caso; contornos y ejecución piden una malla, y resultados, una corrida terminada en «ok».
    const meshOk = input.mesh.status === "ok" && Boolean(sv);
    const enabled =
      id === "domain" ||
      (id === "mesh" && Boolean(input.geometry)) ||
      ((id === "physics" || id === "run") && meshOk) ||
      (id === "results" && meshOk && Boolean(sv?.hasResults));
    return { id, status, subtitle: subtitle[id], enabled };
  });
}

const ICON = { done: Check, active: CircleDot, pending: Circle, warn: TriangleAlert } as const;
const COLOR: Record<CfdStepStatus, string> = { done: "#5CC8E8", active: "var(--electric)", pending: "var(--ink-dim)", warn: "#F59E0B" };

export interface CfdCaseStepsProps {
  steps: CfdStep[];
  active: CfdStepId;
  onSelect: (id: CfdStepId) => void;
  template: CfdTemplate | null;
  onTemplate: (tp: CfdTemplate) => void;
  disabled?: boolean;
}

export function CfdCaseSteps({ steps, active, onSelect, template, onTemplate, disabled }: CfdCaseStepsProps) {
  const t = useT();
  const [choosing, setChoosing] = useState(false);
  return (
    <nav aria-label={t("cad.cfd.steps.label")} className="flex h-full min-h-0 flex-col gap-3">
      <ol className="flex flex-col gap-1">
        {steps.map((s, i) => {
          const Icon = ICON[s.status];
          const current = s.id === active;
          return (
            <li key={s.id}>
              <button
                type="button"
                data-step={s.id}
                data-status={s.status}
                aria-current={current ? "step" : undefined}
                disabled={!s.enabled || disabled}
                onClick={() => onSelect(s.id)}
                className="flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left transition-colors disabled:cursor-not-allowed"
                style={{
                  background: current ? "rgba(58,160,255,0.08)" : "transparent",
                  border: `1px solid ${current ? "rgba(58,160,255,0.35)" : "transparent"}`,
                  opacity: s.enabled ? 1 : 0.55,
                }}
              >
                <span style={{ ...monoStyle, fontSize: "11px", width: 14, color: "var(--ink-dim)" }}>{i + 1}</span>
                <Icon size={14} color={COLOR[s.status]} aria-hidden="true" style={{ marginTop: 2, flexShrink: 0 }} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-2">
                    <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "13px", color: "var(--ink-primary)" }}>{t(`cad.cfd.steps.${s.id}`)}</span>
                    <span style={{ ...monoStyle, fontSize: "10px", color: COLOR[s.status] }}>{t(`cad.cfd.steps.status_${s.status}`)}</span>
                  </span>
                  <span className="truncate" title={s.subtitle} style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
                    {s.subtitle}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <span className="flex-1" />
      <section style={card} data-testid="cfd-template-card">
        <span style={{ ...labelStyle, fontSize: "10px" }}>{t("cad.cfd.template.title")}</span>
        <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "13px", color: "var(--ink-primary)" }}>
          {template ? t(`cad.cfd.template.${template.id}`) : t("cad.cfd.template.custom")}
        </span>
        {template ? <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.45 }}>{t(`cad.cfd.template.${template.id}_hint`)}</span> : null}
        {choosing ? (
          <div className="flex flex-col gap-1" role="listbox" aria-label={t("cad.cfd.template.change")}>
            {CFD_TEMPLATES.map((tp) => (
              <button
                key={tp.id}
                type="button"
                role="option"
                aria-selected={template?.id === tp.id}
                onClick={() => {
                  setChoosing(false);
                  onTemplate(tp);
                }}
                className="rounded-md px-2 py-1 text-left"
                style={{ ...monoStyle, fontSize: "12px", background: template?.id === tp.id ? "rgba(58,160,255,0.10)" : "var(--surface-0)", border: "1px solid rgba(255,255,255,0.08)" }}
              >
                {t(`cad.cfd.template.${tp.id}`)}
              </button>
            ))}
          </div>
        ) : null}
        <button type="button" disabled={disabled} onClick={() => setChoosing((c) => !c)} className="self-start rounded-md px-2 py-1"
          style={{ ...monoStyle, fontSize: "11px", background: "transparent", border: "1px solid var(--surface-3)" }}>
          {t("cad.cfd.template.change")}
        </button>
      </section>
    </nav>
  );
}

const card: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 6,
  padding: "10px 12px",
  borderRadius: 10,
  background: "var(--surface-1)",
  border: "1px solid rgba(255,255,255,0.06)",
};
