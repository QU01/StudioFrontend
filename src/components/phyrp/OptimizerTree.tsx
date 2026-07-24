"use client";

// OptimizerTree — el árbol del optimizador de Phy-RP (contrato phy-trace/1.0).
//
// La capacidad nueva del encargo: "ver el árbol completo de cómo el optimizador
// llegó a la solución". Tres lecturas sobre la misma traza:
//
//   1. Trayectoria por ronda  — best_fitness / Isp_vac vs ronda, con las métricas
//      del surrogate de esa iteración en el tooltip.
//   2. Nube de candidatos     — TODOS los θ evaluados en 2 QoIs seleccionables,
//      coloreados por factibilidad y con forma según el desenlace de fidelidad.
//   3. Frente de Pareto       — resaltado sobre la nube; clic en un candidato abre
//      su θ nombrado y permite reevaluarlo (cierra el bucle de diseño custom).
//
// SVG plano y tokens de marca: sin librerías nuevas, sin hex hardcodeados.
//
// Degradación honesta: si `trace.warnings` trae el aviso de historia vacía (el gate
// del surrogate no pasó en ninguna ronda), la vista 1 se OCULTA y el aviso va
// encima — nunca un gráfico vacío sin explicación.

import { useMemo, useState } from "react";
import type { PhyrpTrace, PhyrpTraceCandidate } from "@/lib/phyrp";
import { Badge, labelStyle, monoStyle } from "../phycc/ui";

const PAD = { top: 18, right: 18, bottom: 38, left: 56 };
const W = 640;
const H = 300;

/** QoIs que se pueden poner en cada eje de la nube. */
const AXES = [
  { key: "Isp_vac", label: "Isp vacío [s]" },
  { key: "Isp_SL", label: "Isp nivel del mar [s]" },
  { key: "CF_vac", label: "CF vacío" },
  { key: "p_we", label: "Presión de pared salida [Pa]" },
  { key: "violation", label: "Violación de restricciones" },
] as const;

type AxisKey = (typeof AXES)[number]["key"];

function valueOf(c: PhyrpTraceCandidate, key: AxisKey): number | null {
  const v = c[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function useScale(values: number[]) {
  return useMemo(() => {
    const finite = values.filter((v) => Number.isFinite(v));
    if (!finite.length) return { min: 0, max: 1 };
    let min = Math.min(...finite);
    let max = Math.max(...finite);
    if (min === max) {
      // Rango degenerado (todos iguales): abre una banda para que el punto no
      // caiga sobre el eje y el gráfico siga siendo legible.
      const pad = Math.abs(min) * 0.05 || 0.5;
      min -= pad;
      max += pad;
    }
    return { min, max };
  }, [values]);
}

function fmt(v: number | null | undefined, digits = 4): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  const abs = Math.abs(v);
  if (abs !== 0 && (abs < 1e-3 || abs >= 1e6)) return v.toExponential(2);
  return Number(v.toPrecision(digits)).toString();
}

interface OptimizerTreeProps {
  trace: PhyrpTrace;
  /** Reevaluar un θ concreto — cierra el bucle desde la exploración del árbol. */
  onEvaluateTheta?: (family: string, theta: number[]) => void;
  evaluating?: boolean;
}

export function OptimizerTree({ trace, onEvaluateTheta, evaluating }: OptimizerTreeProps) {
  const [xKey, setXKey] = useState<AxisKey>("Isp_vac");
  const [yKey, setYKey] = useState<AxisKey>("p_we");
  const [selected, setSelected] = useState<PhyrpTraceCandidate | null>(null);

  const candidates = trace.candidates ?? [];
  const rounds = trace.rounds ?? [];
  const warnings = trace.warnings ?? [];
  const deg = trace.degradation;

  const paretoKeys = useMemo(
    () => new Set((trace.pareto ?? []).map((p) => JSON.stringify(p.theta))),
    [trace.pareto],
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-3 flex-wrap">
        <h3
          style={{
            fontFamily: "var(--quasar-font-display)",
            fontSize: "16px",
            fontWeight: 600,
            color: "var(--ink-primary)",
          }}
        >
          Árbol del optimizador
        </h3>
        <span style={{ ...monoStyle, fontSize: "12px" }}>
          {candidates.length} candidatos evaluados · {rounds.length} rondas registradas
        </span>
        <Badge tone="dim">{trace.contract}</Badge>
      </div>

      {/* Degradación honesta ANTES de cualquier gráfico. */}
      {warnings.length > 0 && (
        <div
          className="flex flex-col gap-1 rounded-lg px-4 py-3"
          style={{
            background: "rgba(245,158,11,0.08)",
            border: "1px solid rgba(245,158,11,0.35)",
          }}
        >
          {warnings.map((w, i) => (
            <span
              key={i}
              style={{ ...monoStyle, fontSize: "12px", color: "var(--warning)" }}
            >
              {w}
            </span>
          ))}
        </div>
      )}

      {/* Honestidad RQ-G-3: cuántos candidatos alcanzaron la fidelidad pedida. */}
      {deg && deg.total > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <span style={labelStyle}>fidelidad {trace.requested_fidelity}</span>
          <Badge tone="ok">{deg.reached} alcanzaron</Badge>
          {deg.diverged > 0 && <Badge tone="warn">{deg.diverged} divergieron</Badge>}
          {deg.not_attempted > 0 && (
            <Badge tone="dim">{deg.not_attempted} nunca se intentaron (infactibles en L0)</Badge>
          )}
        </div>
      )}

      {/* 1 · Trayectoria por ronda — oculta si no hay historia. */}
      {rounds.length > 0 && <RoundTrajectory rounds={rounds} />}

      {/* 2+3 · Nube de candidatos con el Pareto resaltado. */}
      {candidates.length > 0 ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <span style={labelStyle}>nube de candidatos</span>
            <AxisPicker label="eje X" value={xKey} onChange={setXKey} />
            <AxisPicker label="eje Y" value={yKey} onChange={setYKey} />
          </div>
          <CandidateCloud
            candidates={candidates}
            xKey={xKey}
            yKey={yKey}
            paretoKeys={paretoKeys}
            selected={selected}
            onSelect={setSelected}
          />
          <Legend />
        </div>
      ) : (
        <span style={monoStyle}>La corrida todavía no ha evaluado ningún candidato.</span>
      )}

      {selected && (
        <CandidatePanel
          candidate={selected}
          varNames={trace.var_names?.[selected.family] ?? []}
          onClose={() => setSelected(null)}
          onEvaluate={onEvaluateTheta}
          evaluating={evaluating}
        />
      )}
    </div>
  );
}

// ── 1 · Trayectoria por ronda ─────────────────────────────────────────────────

function RoundTrajectory({ rounds }: { rounds: PhyrpTrace["rounds"] }) {
  const [metric, setMetric] = useState<"Isp_vac" | "best_fitness">("Isp_vac");
  const values = rounds.map((r) => (metric === "Isp_vac" ? r.Isp_vac : r.best_fitness) ?? NaN);
  const { min, max } = useScale(values);
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;

  const x = (i: number) =>
    PAD.left + (rounds.length <= 1 ? innerW / 2 : (i / (rounds.length - 1)) * innerW);
  const y = (v: number) => PAD.top + innerH - ((v - min) / (max - min)) * innerH;

  const path = values
    .map((v, i) => (Number.isFinite(v) ? `${i === 0 ? "M" : "L"}${x(i)},${y(v)}` : ""))
    .join(" ");

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3 flex-wrap">
        <span style={labelStyle}>trayectoria por ronda</span>
        <select
          value={metric}
          onChange={(e) => setMetric(e.target.value as "Isp_vac" | "best_fitness")}
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            color: "var(--ink-primary)",
            background: "var(--surface-0)",
            border: "1px solid rgba(255,255,255,0.10)",
            borderRadius: "6px",
            padding: "4px 8px",
          }}
        >
          <option value="Isp_vac">Isp vacío</option>
          <option value="best_fitness">Mejor fitness</option>
        </select>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{ width: "100%", height: "auto", maxWidth: `${W}px` }}
        role="img"
        aria-label="Trayectoria del optimizador por ronda"
      >
        <Axes min={min} max={max} xLabel="ronda" />
        <path d={path} fill="none" stroke="var(--electric)" strokeWidth={2} />
        {values.map((v, i) =>
          Number.isFinite(v) ? (
            <g key={i}>
              <circle cx={x(i)} cy={y(v)} r={4} fill="var(--electric)" />
              <title>
                {`Ronda ${rounds[i].round ?? i + 1} · ${fmt(v)}`}
                {rounds[i].surrogate?.r2?.Isp_vac !== undefined
                  ? `\nSurrogate R² Isp_vac: ${fmt(rounds[i].surrogate?.r2?.Isp_vac, 3)}`
                  : ""}
                {rounds[i].surrogate?.coverage_2sigma !== undefined
                  ? `\nCobertura 2σ: ${fmt(rounds[i].surrogate?.coverage_2sigma, 3)}`
                  : ""}
                {rounds[i].n_evals !== null ? `\nEvaluaciones: ${rounds[i].n_evals}` : ""}
              </title>
            </g>
          ) : null,
        )}
        {rounds.map((r, i) => (
          <text
            key={i}
            x={x(i)}
            y={H - 12}
            textAnchor="middle"
            style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10px" }}
            fill="var(--ink-dim)"
          >
            {r.round ?? i + 1}
          </text>
        ))}
      </svg>
    </div>
  );
}

// ── 2+3 · Nube de candidatos + Pareto ─────────────────────────────────────────

function CandidateCloud({
  candidates,
  xKey,
  yKey,
  paretoKeys,
  selected,
  onSelect,
}: {
  candidates: PhyrpTraceCandidate[];
  xKey: AxisKey;
  yKey: AxisKey;
  paretoKeys: Set<string>;
  selected: PhyrpTraceCandidate | null;
  onSelect: (c: PhyrpTraceCandidate) => void;
}) {
  const xs = candidates.map((c) => valueOf(c, xKey) ?? NaN);
  const ys = candidates.map((c) => valueOf(c, yKey) ?? NaN);
  const sx = useScale(xs);
  const sy = useScale(ys);
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;

  const px = (v: number) => PAD.left + ((v - sx.min) / (sx.max - sx.min)) * innerW;
  const py = (v: number) => PAD.top + innerH - ((v - sy.min) / (sy.max - sy.min)) * innerH;

  const xLabel = AXES.find((a) => a.key === xKey)?.label ?? xKey;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      style={{ width: "100%", height: "auto", maxWidth: `${W}px` }}
      role="img"
      aria-label="Nube de candidatos evaluados"
    >
      <Axes min={sy.min} max={sy.max} xLabel={xLabel} />
      {candidates.map((c, i) => {
        const vx = xs[i];
        const vy = ys[i];
        if (!Number.isFinite(vx) || !Number.isFinite(vy)) return null;
        const feasible = c.violation !== null && c.violation <= 1e-9;
        const isPareto = paretoKeys.has(JSON.stringify(c.theta));
        const isSelected = selected === c;
        const color = feasible ? "var(--success)" : "var(--ink-dim)";
        // Forma por desenlace de fidelidad: alcanzó = círculo, divergió = rombo,
        // nunca intentado = cuadrado. La honestidad también es visual.
        const shape = c.fidelity_outcome;
        const r = isPareto ? 6 : 4;
        const common = {
          fill: isPareto ? "var(--electric)" : color,
          stroke: isSelected ? "var(--ink-primary)" : "none",
          strokeWidth: isSelected ? 2 : 0,
          style: { cursor: "pointer" as const },
          onClick: () => onSelect(c),
        };
        return (
          <g key={i}>
            {shape === "reached" ? (
              <circle cx={px(vx)} cy={py(vy)} r={r} {...common} />
            ) : shape === "diverged" ? (
              <rect
                x={px(vx) - r}
                y={py(vy) - r}
                width={r * 2}
                height={r * 2}
                transform={`rotate(45 ${px(vx)} ${py(vy)})`}
                {...common}
              />
            ) : (
              <rect x={px(vx) - r} y={py(vy) - r} width={r * 2} height={r * 2} {...common} />
            )}
            <title>
              {`${xKey}: ${fmt(vx)}\n${yKey}: ${fmt(vy)}\nviolación: ${fmt(c.violation)}\nsource: ${c.source}`}
            </title>
          </g>
        );
      })}
    </svg>
  );
}

function Axes({ min, max, xLabel }: { min: number; max: number; xLabel: string }) {
  return (
    <g>
      <line
        x1={PAD.left}
        y1={PAD.top}
        x2={PAD.left}
        y2={H - PAD.bottom}
        stroke="rgba(255,255,255,0.14)"
      />
      <line
        x1={PAD.left}
        y1={H - PAD.bottom}
        x2={W - PAD.right}
        y2={H - PAD.bottom}
        stroke="rgba(255,255,255,0.14)"
      />
      <text
        x={PAD.left - 6}
        y={PAD.top + 4}
        textAnchor="end"
        style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10px" }}
        fill="var(--ink-dim)"
      >
        {fmt(max, 3)}
      </text>
      <text
        x={PAD.left - 6}
        y={H - PAD.bottom}
        textAnchor="end"
        style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10px" }}
        fill="var(--ink-dim)"
      >
        {fmt(min, 3)}
      </text>
      <text
        x={(W + PAD.left) / 2}
        y={H - 2}
        textAnchor="middle"
        style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10px" }}
        fill="var(--ink-dim)"
      >
        {xLabel}
      </text>
    </g>
  );
}

function AxisPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: AxisKey;
  onChange: (k: AxisKey) => void;
}) {
  return (
    <label className="flex items-center gap-2">
      <span style={labelStyle}>{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as AxisKey)}
        style={{
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "12px",
          color: "var(--ink-primary)",
          background: "var(--surface-0)",
          border: "1px solid rgba(255,255,255,0.10)",
          borderRadius: "6px",
          padding: "4px 8px",
        }}
      >
        {AXES.map((a) => (
          <option key={a.key} value={a.key}>
            {a.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function Legend() {
  return (
    <div className="flex items-center gap-4 flex-wrap" style={{ ...monoStyle, fontSize: "11px" }}>
      <span>
        <span style={{ color: "var(--electric)" }}>●</span> frente de Pareto
      </span>
      <span>
        <span style={{ color: "var(--success)" }}>●</span> factible
      </span>
      <span>
        <span style={{ color: "var(--ink-dim)" }}>●</span> infactible
      </span>
      <span>● alcanzó fidelidad · ◆ divergió · ■ nunca se intentó</span>
    </div>
  );
}

// ── Panel del candidato seleccionado ──────────────────────────────────────────

function CandidatePanel({
  candidate,
  varNames,
  onClose,
  onEvaluate,
  evaluating,
}: {
  candidate: PhyrpTraceCandidate;
  varNames: string[];
  onClose: () => void;
  onEvaluate?: (family: string, theta: number[]) => void;
  evaluating?: boolean;
}) {
  const theta = candidate.theta ?? [];
  const feasible = candidate.violation !== null && candidate.violation <= 1e-9;

  return (
    <div
      className="flex flex-col gap-3 rounded-lg p-4"
      style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.08)" }}
    >
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <span style={labelStyle}>candidato seleccionado</span>
          <Badge tone={feasible ? "ok" : "dim"}>{feasible ? "factible" : "infactible"}</Badge>
          <Badge tone={candidate.fidelity_outcome === "reached" ? "ok" : "warn"}>
            {candidate.fidelity_outcome === "reached"
              ? "alcanzó la fidelidad pedida"
              : candidate.fidelity_outcome === "diverged"
                ? "divergió"
                : "nunca se intentó"}
          </Badge>
        </div>
        <button
          type="button"
          onClick={onClose}
          style={{
            ...monoStyle,
            fontSize: "12px",
            background: "transparent",
            border: "1px solid var(--surface-3)",
            borderRadius: "6px",
            padding: "4px 10px",
            cursor: "pointer",
          }}
        >
          cerrar
        </button>
      </div>

      <div className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4">
        <Metric label="Isp vacío" value={fmt(candidate.Isp_vac)} />
        <Metric label="Isp nivel mar" value={fmt(candidate.Isp_SL)} />
        <Metric label="CF vacío" value={fmt(candidate.CF_vac)} />
        <Metric label="violación" value={fmt(candidate.violation)} />
      </div>

      <div className="flex flex-col gap-1">
        <span style={labelStyle}>vector de diseño θ ({candidate.family})</span>
        <div className="grid grid-cols-2 gap-x-6 gap-y-0.5 sm:grid-cols-3">
          {theta.map((v, i) => (
            <span key={i} style={{ ...monoStyle, fontSize: "12px" }}>
              <span style={{ color: "var(--ink-dim)" }}>{varNames[i] ?? `θ[${i}]`}</span>{" "}
              {fmt(v)}
            </span>
          ))}
        </div>
      </div>

      <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
        source: {candidate.source}
      </span>

      {onEvaluate && theta.length > 0 && (
        <button
          type="button"
          disabled={evaluating}
          onClick={() => onEvaluate(candidate.family, theta)}
          className="self-start rounded-lg px-4 py-2 transition-colors"
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "13px",
            color: "var(--surface-0)",
            background: evaluating ? "var(--ink-dim)" : "var(--electric)",
            border: "none",
            cursor: evaluating ? "wait" : "pointer",
          }}
        >
          {evaluating ? "evaluando…" : "evaluar este θ"}
        </button>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <span style={labelStyle}>{label}</span>
      <span style={{ ...monoStyle, fontSize: "13px", color: "var(--ink-primary)" }}>{value}</span>
    </div>
  );
}

export default OptimizerTree;
