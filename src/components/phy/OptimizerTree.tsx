"use client";

// OptimizerTree — el árbol del optimizador, COMPARTIDO por todos los modelos Phy.
//
// "Ver el árbol completo de cómo el optimizador llegó a la solución", en tres
// lecturas sobre el contrato `phy-trace/1.0`:
//
//   1. Trayectoria por ronda  — una métrica del modelo vs ronda, con el surrogate
//      de esa iteración en el tooltip.
//   2. Nube de candidatos     — TODOS los θ evaluados en 2 QoIs seleccionables,
//      coloreados por factibilidad y con forma según el desenlace de fidelidad.
//   3. Frente de Pareto       — el mejor punto factible resaltado; clic en un
//      candidato abre su θ nombrado (y, si el modelo lo soporta, reevaluarlo).
//
// NADA es específico de un modelo: los ejes (`trace.axes`), las métricas de
// trayectoria (`trace.round_metrics`) y los QoIs de cada candidato (`c.qois`)
// vienen de la traza. Así Phy-RP (Isp/CF/…) y Phy-CC (PR/η/Mu) comparten UN
// componente — Decisión Abierta 5 de PHY-MODELS-EXPANSION.md.
//
// SVG plano y tokens de marca: sin librerías nuevas, sin hex hardcodeados.

import { useMemo, useState } from "react";
import { Cuboid } from "lucide-react";
import type { PhyTrace, PhyTraceCandidate, PhyTraceRound } from "@/lib/phyTrace";
import { Badge, Notice, labelStyle, monoStyle } from "./ui";

const PAD = { top: 18, right: 18, bottom: 38, left: 56 };
const W = 640;
const H = 300;

const VIOLATION_AXIS = { key: "violation", label: "Violación de restricciones" };

/** Lee un QoI del candidato, con `violation` como clave especial (universal). */
function valueOf(c: PhyTraceCandidate, key: string): number | null {
  const v = key === "violation" ? c.violation : c.qois?.[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function useScale(values: number[]) {
  return useMemo(() => {
    const finite = values.filter((v) => Number.isFinite(v));
    if (!finite.length) return { min: 0, max: 1 };
    let min = Math.min(...finite);
    let max = Math.max(...finite);
    if (min === max) {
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
  trace: PhyTrace;
  /** Reevaluar un θ (sólo Phy-RP lo soporta). Ausente ⇒ sin botón. */
  onEvaluateTheta?: (family: string, theta: number[]) => void;
  evaluating?: boolean;
  /**
   * Abrir un nodo del árbol en CAD (09-13, D-157b, CAD-13): recibe la familia, el θ
   * del candidato y su índice GLOBAL dentro de `trace.candidates` (el servidor resuelve
   * θ desde la traza persistida con `(family, index)`; el θ local sólo se muestra).
   * Ausente ⇒ sin botón. Un candidato sin θ no ofrece la acción y dice por qué (H-5).
   */
  onOpenInCad?: (family: string, theta: number[], index: number) => void;
  /** Usar un candidato como diseño de trabajo. Ausente ⇒ sin botón. */
  onUseCandidate?: (index: number, theta: number[]) => void;
  /** Índice del candidato que se está preparando (deshabilita el botón). */
  usingIndex?: number | null;
  /** Índice del candidato en uso; `null` si se trabaja con el recomendado. */
  activeIndex?: number | null;
}

export function OptimizerTree({
  trace,
  onEvaluateTheta,
  evaluating,
  onOpenInCad,
  onUseCandidate,
  usingIndex,
  activeIndex,
}: OptimizerTreeProps) {
  const candidates = useMemo(() => trace.candidates ?? [], [trace.candidates]);
  const rounds = trace.rounds ?? [];
  const warnings = trace.warnings ?? [];
  const deg = trace.degradation;

  // Ejes desde la traza; se garantiza la violación como opción universal.
  const axes = useMemo(() => {
    const list = trace.axes?.length ? trace.axes.slice() : [];
    if (!list.some((a) => a.key === "violation")) list.push(VIOLATION_AXIS);
    return list;
  }, [trace.axes]);

  // Sólo la elección EXPLÍCITA del usuario; el eje efectivo se DERIVA (no se
  // sincroniza por efecto) del primer/segundo QoI del modelo. Evita el setState
  // dentro de un efecto y funciona aunque los ejes lleguen tarde (traza en vivo).
  const [xOverride, setXOverride] = useState<string | null>(null);
  const [yOverride, setYOverride] = useState<string | null>(null);
  const [picked, setSelected] = useState<PhyTraceCandidate | null>(null);
  // Al recargar la traza los candidatos son objetos nuevos: se reengancha por θ.
  const selected = useMemo(() => {
    if (!picked || candidates.includes(picked)) return picked;
    const key = JSON.stringify(picked.theta);
    return (
      candidates.find((c) => c.family === picked.family && JSON.stringify(c.theta) === key) ?? picked
    );
  }, [picked, candidates]);

  const xKey =
    xOverride && axes.some((a) => a.key === xOverride) ? xOverride : (axes[0]?.key ?? "");
  const yKey =
    yOverride && axes.some((a) => a.key === yOverride)
      ? yOverride
      : ((axes[1] ?? axes[0])?.key ?? "");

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
        <Notice tone="warn">
          {warnings.map((w, i) => (
            <div key={i}>{w}</div>
          ))}
        </Notice>
      )}

      {/* Honestidad RQ-G-3: cuántos candidatos alcanzaron la fidelidad pedida. */}
      {deg && deg.total > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <span style={labelStyle}>fidelidad {trace.requested_fidelity}</span>
          <Badge tone="ok">{deg.reached} alcanzaron</Badge>
          {deg.diverged > 0 && <Badge tone="warn">{deg.diverged} divergieron</Badge>}
          {deg.not_attempted > 0 && (
            <Badge tone="dim">
              {deg.not_attempted} nunca se intentaron (infactibles en L0)
            </Badge>
          )}
        </div>
      )}

      {/* 1 · Trayectoria por ronda — oculta si no hay historia. */}
      {rounds.length > 0 && (
        <RoundTrajectory rounds={rounds} metrics={trace.round_metrics ?? []} />
      )}

      {/* 2+3 · Nube de candidatos con el Pareto resaltado. */}
      {candidates.length > 0 && xKey && yKey ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <span style={labelStyle}>nube de candidatos</span>
            <AxisPicker label="eje X" value={xKey} axes={axes} onChange={setXOverride} />
            <AxisPicker label="eje Y" value={yKey} axes={axes} onChange={setYOverride} />
          </div>
          <CandidateCloud
            candidates={candidates}
            xKey={xKey}
            yKey={yKey}
            axes={axes}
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
          axes={axes}
          varNames={trace.var_names?.[selected.family] ?? []}
          onClose={() => setSelected(null)}
          onEvaluate={onEvaluateTheta}
          evaluating={evaluating}
          index={candidates.indexOf(selected)}
          onOpenInCad={onOpenInCad}
          onUseCandidate={onUseCandidate}
          usingIndex={usingIndex}
          activeIndex={activeIndex}
        />
      )}
    </div>
  );
}

// ── 1 · Trayectoria por ronda ─────────────────────────────────────────────────

const SELECT_STYLE: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  color: "var(--ink-primary)",
  background: "var(--surface-0)",
  border: "1px solid rgba(255,255,255,0.10)",
  borderRadius: "6px",
  padding: "4px 8px",
};

function RoundTrajectory({
  rounds,
  metrics,
}: {
  rounds: PhyTraceRound[];
  metrics: { key: string; label: string }[];
}) {
  const opts = metrics.length ? metrics : [{ key: "best_fitness", label: "Mejor fitness" }];
  const [metric, setMetric] = useState(opts[0].key);
  const active = opts.some((o) => o.key === metric) ? metric : opts[0].key;

  const valueAt = (r: PhyTraceRound) =>
    (active === "best_fitness" ? r.best_fitness : r.metrics?.[active]) ?? NaN;

  const values = rounds.map(valueAt);
  const { min, max } = useScale(values);
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;

  const x = (i: number) =>
    PAD.left + (rounds.length <= 1 ? innerW / 2 : (i / (rounds.length - 1)) * innerW);
  const y = (v: number) => PAD.top + innerH - ((v - min) / (max - min)) * innerH;

  const path = values
    .map((v, i) => (Number.isFinite(v) ? `${i === 0 ? "M" : "L"}${x(i)},${y(v)}` : ""))
    .join(" ");

  // Primer QoI del surrogate.r2 para el tooltip (cambia por modelo).
  const r2Key = (r: PhyTraceRound) => {
    const r2 = r.surrogate?.r2;
    return r2 ? Object.keys(r2)[0] : null;
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3 flex-wrap">
        <span style={labelStyle}>trayectoria por ronda</span>
        <select value={active} onChange={(e) => setMetric(e.target.value)} style={SELECT_STYLE}>
          {opts.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label}
            </option>
          ))}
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
        {values.map((v, i) => {
          if (!Number.isFinite(v)) return null;
          const r = rounds[i];
          const k = r2Key(r);
          return (
            <g key={i}>
              <circle cx={x(i)} cy={y(v)} r={4} fill="var(--electric)" />
              <title>
                {`Ronda ${r.round ?? i + 1} · ${fmt(v)}`}
                {k && r.surrogate?.r2?.[k] !== undefined
                  ? `\nSurrogate R² ${k}: ${fmt(r.surrogate.r2[k], 3)}`
                  : ""}
                {r.surrogate?.coverage_2sigma !== undefined
                  ? `\nCobertura 2σ: ${fmt(r.surrogate.coverage_2sigma, 3)}`
                  : ""}
                {r.n_evals != null ? `\nEvaluaciones: ${r.n_evals}` : ""}
              </title>
            </g>
          );
        })}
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
  axes,
  paretoKeys,
  selected,
  onSelect,
}: {
  candidates: PhyTraceCandidate[];
  xKey: string;
  yKey: string;
  axes: { key: string; label: string }[];
  paretoKeys: Set<string>;
  selected: PhyTraceCandidate | null;
  onSelect: (c: PhyTraceCandidate) => void;
}) {
  const xs = candidates.map((c) => valueOf(c, xKey) ?? NaN);
  const ys = candidates.map((c) => valueOf(c, yKey) ?? NaN);
  const sx = useScale(xs);
  const sy = useScale(ys);
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;

  const px = (v: number) => PAD.left + ((v - sx.min) / (sx.max - sx.min)) * innerW;
  const py = (v: number) => PAD.top + innerH - ((v - sy.min) / (sy.max - sy.min)) * innerH;

  const xLabel = axes.find((a) => a.key === xKey)?.label ?? xKey;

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
        // Forma por desenlace: alcanzó = círculo, divergió = rombo, nunca
        // intentado = cuadrado. La honestidad también es visual.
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
      <line x1={PAD.left} y1={PAD.top} x2={PAD.left} y2={H - PAD.bottom} stroke="rgba(255,255,255,0.14)" />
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
  axes,
  onChange,
}: {
  label: string;
  value: string;
  axes: { key: string; label: string }[];
  onChange: (k: string) => void;
}) {
  return (
    <label className="flex items-center gap-2">
      <span style={labelStyle}>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} style={SELECT_STYLE}>
        {axes.map((a) => (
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
  axes,
  varNames,
  onClose,
  onEvaluate,
  evaluating,
  index,
  onOpenInCad,
  onUseCandidate,
  usingIndex,
  activeIndex,
}: {
  candidate: PhyTraceCandidate;
  axes: { key: string; label: string }[];
  varNames: string[];
  onClose: () => void;
  onEvaluate?: (family: string, theta: number[]) => void;
  evaluating?: boolean;
  /** Índice global del candidato en `trace.candidates` (-1 si no se encontró). */
  index?: number;
  onOpenInCad?: (family: string, theta: number[], index: number) => void;
  onUseCandidate?: (index: number, theta: number[]) => void;
  usingIndex?: number | null;
  activeIndex?: number | null;
}) {
  const inUse = index != null && index >= 0 && index === activeIndex;
  const theta = candidate.theta ?? [];
  const feasible = candidate.violation !== null && candidate.violation <= 1e-9;
  // Los QoIs del modelo (sin la violación, que va como métrica aparte), más ella.
  const qoiAxes = axes.filter((a) => a.key !== "violation").slice(0, 3);

  return (
    <div
      className="flex flex-col gap-3 rounded-lg p-4"
      style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.08)" }}
    >
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <span style={labelStyle}>
            candidato seleccionado{index != null && index >= 0 ? ` #${index}` : ""}
          </span>
          {inUse ? <Badge tone="ok">en uso</Badge> : null}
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
        {qoiAxes.map((a) => (
          <Metric key={a.key} label={a.label} value={fmt(candidate.qois?.[a.key])} />
        ))}
        <Metric label="violación" value={fmt(candidate.violation)} />
      </div>

      <div className="flex flex-col gap-1">
        <span style={labelStyle}>vector de diseño θ ({candidate.family})</span>
        <div className="grid grid-cols-2 gap-x-6 gap-y-0.5 sm:grid-cols-3">
          {theta.map((v, i) => (
            <span key={i} style={{ ...monoStyle, fontSize: "12px" }}>
              <span style={{ color: "var(--ink-dim)" }}>{varNames[i] ?? `θ[${i}]`}</span> {fmt(v)}
            </span>
          ))}
        </div>
      </div>

      <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
        source: {candidate.source}
      </span>

      <div className="flex items-center gap-2 flex-wrap">
        {/* Candidato → diseño de trabajo: geometría, CAD, malla y reporte pasan a ser los suyos. */}
        {onUseCandidate && theta.length > 0 && index != null && index >= 0 && !inUse && (
          <button
            type="button"
            disabled={usingIndex != null}
            onClick={() => onUseCandidate(index, theta)}
            className="rounded-lg px-4 py-2 transition-colors"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "13px",
              color: "var(--ink-primary)",
              background: "transparent",
              border: "1px solid var(--electric)",
              cursor: usingIndex != null ? "wait" : "pointer",
            }}
          >
            {usingIndex === index ? "preparando el diseño…" : "Usar este candidato"}
          </button>
        )}
        {onEvaluate && theta.length > 0 && (
          <button
            type="button"
            disabled={evaluating}
            onClick={() => onEvaluate(candidate.family, theta)}
            className="rounded-lg px-4 py-2 transition-colors"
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

        {/* Abrir en CAD (09-13, D-157b): ghost, hermano de «evaluar este θ» con la MISMA
            condición (θ presente). El índice global es el que el servidor usa para
            resolver θ desde la traza persistida; -1 ⇒ el candidato no está en la lista. */}
        {onOpenInCad && theta.length > 0 && index != null && index >= 0 && (
          <button
            type="button"
            onClick={() => onOpenInCad(candidate.family, theta, index)}
            className="inline-flex items-center gap-2 rounded-lg px-4 py-2 transition-colors"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "13px",
              color: "var(--ink-primary)",
              background: "transparent",
              border: "1px solid var(--surface-3)",
              cursor: "pointer",
            }}
          >
            <Cuboid size={14} aria-hidden />
            Abrir en CAD
          </button>
        )}
      </div>

      {/* H-5: un candidato sin θ registrado no ofrece la acción y muestra el motivo. */}
      {onOpenInCad && candidate.theta === null && (
        <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
          sin θ registrado — no se puede abrir en CAD
        </span>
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
