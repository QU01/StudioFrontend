"use client";

// ParetoPanel (02-UI-SPEC Screen 7, D-51) — scatter 2D del frente de Pareto con
// Plotly (react-plotly.js, import dinámico ssr:false — patrón TrainingMonitor).
//   - Ejes = 2 objetivos del run seleccionables (selects encima).
//   - Puntos coloreados por tag de FUENTE (tints semánticos del contrato).
//   - Candidato seleccionado con ring eléctrico; click ↔ tabla sincronizada.
//   - Layout dark sobre --surface-2. Plotly recibe SOLO arrays numéricos + labels
//     de texto (T-02-34: cero HTML crudo).
// Números/labels mono. Colores semánticos por fuente.

import { useMemo } from "react";
import dynamic from "next/dynamic";
import type { ParetoCandidate } from "@/lib/designers";
import { sourceLabel } from "./SourceTag";

const Plot = dynamic(() => import("react-plotly.js"), { ssr: false });

interface ParetoPanelProps {
  candidates: ParetoCandidate[];
  qoiNames: string[];
  xAxis: string;
  yAxis: string;
  selectedIndex: number | null;
  onAxisChange: (axis: "x" | "y", qoi: string) => void;
  onSelect: (index: number) => void;
}

// Colores semánticos por tag de fuente (RGB de las variables de marca).
function colorForSource(source: string, fidelity?: string): string {
  const label = sourceLabel(source, fidelity);
  switch (label) {
    case "alta fidelidad":
      return "#22C55E"; // --success
    case "modelo barato":
    case "surrogate":
      return "#F59E0B"; // --warning
    case "caché":
      return "#78909C"; // --ink-dim (neutral)
    default:
      return "#5CC8E8"; // --cyan
  }
}

function numOf(c: ParetoCandidate, name: string): number {
  const v = c[name];
  return typeof v === "number" ? v : NaN;
}

// σ CALIBRADA por candidato (D-75): usa `sigma_calibrated` (Fase 3), NUNCA la
// cruda como confianza; fallback a `sigma` solo si aún no hay calibrada (pre-F3).
function sigmaCalibrated(c: ParetoCandidate): number {
  const s = c.sigma_calibrated ?? c.sigma;
  return typeof s === "number" && Number.isFinite(s) ? s : 0;
}

// Un candidato NO es elegible como "recomendado" si su confianza calibrada lo
// retiene (fuera de envelope / verificación fallida / "No sé"). Se marca distinto.
function isEligible(c: ParetoCandidate): boolean {
  return c.confidence?.recommended_eligible !== false;
}

export function ParetoPanel({
  candidates,
  qoiNames,
  xAxis,
  yAxis,
  selectedIndex,
  onAxisChange,
  onSelect,
}: ParetoPanelProps) {
  const { trace, selectedTrace, layout } = useMemo(() => {
    const xs: number[] = [];
    const ys: number[] = [];
    const colors: string[] = [];
    const texts: string[] = [];
    // Barras de error 2σ (D-75): SOLO arrays numéricos (T-02-34). El eje Y lleva
    // la σ calibrada del candidato ×2 (2σ). Los no elegibles se marcan con un
    // símbolo distinto (círculo abierto) para que la retención sea visible.
    const sigma2Array: number[] = [];
    const symbols: string[] = [];
    const lineWidths: number[] = [];
    for (const c of candidates) {
      xs.push(numOf(c, xAxis));
      ys.push(numOf(c, yAxis));
      colors.push(colorForSource(c.source, c.fidelity));
      texts.push(sourceLabel(c.source, c.fidelity));
      sigma2Array.push(2 * sigmaCalibrated(c));
      const eligible = isEligible(c);
      symbols.push(eligible ? "circle" : "circle-open");
      lineWidths.push(eligible ? 0 : 2);
    }

    const dataTrace = {
      x: xs,
      y: ys,
      mode: "markers" as const,
      type: "scattergl" as const,
      marker: {
        size: 9,
        color: colors,
        opacity: 0.85,
        symbol: symbols,
        line: { color: "#EF4444", width: lineWidths },
      },
      // error_y = 2σ CALIBRADA por candidato (Plotly-native, D-75). Solo números.
      error_y: {
        type: "data" as const,
        array: sigma2Array,
        visible: true,
        color: "#78909C",
        thickness: 1,
        width: 3,
      },
      text: texts,
      hovertemplate: `${xAxis}: %{x:.4g}<br>${yAxis}: %{y:.4g} ±%{error_y.array:.3g} (2σ)<br>%{text}<extra></extra>`,
    };

    // Ring eléctrico para el candidato seleccionado.
    const sel =
      selectedIndex != null && selectedIndex >= 0 && selectedIndex < candidates.length
        ? {
            x: [numOf(candidates[selectedIndex], xAxis)],
            y: [numOf(candidates[selectedIndex], yAxis)],
            mode: "markers" as const,
            type: "scattergl" as const,
            marker: {
              size: 16,
              color: "rgba(0,0,0,0)",
              line: { color: "#3AA0FF", width: 2.5 },
            },
            hoverinfo: "skip" as const,
            showlegend: false,
          }
        : null;

    const lay = {
      paper_bgcolor: "transparent",
      plot_bgcolor: "transparent",
      font: { color: "#B0BEC5", size: 11, family: "monospace" },
      margin: { l: 56, r: 16, t: 12, b: 44 },
      showlegend: false,
      hovermode: "closest" as const,
      xaxis: {
        title: { text: xAxis, font: { size: 11 } },
        gridcolor: "#ffffff12",
        zerolinecolor: "#ffffff12",
        tickfont: { size: 10 },
      },
      yaxis: {
        title: { text: yAxis, font: { size: 11 } },
        gridcolor: "#ffffff12",
        zerolinecolor: "#ffffff12",
        tickfont: { size: 10 },
      },
    };

    return { trace: dataTrace, selectedTrace: sel, layout: lay };
  }, [candidates, xAxis, yAxis, selectedIndex]);

  const plotData = selectedTrace ? [trace, selectedTrace] : [trace];

  return (
    <div
      className="rounded-lg p-4 flex flex-col gap-3"
      style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      {/* Selects de ejes (2 objetivos del run). */}
      <div className="flex items-center gap-3 flex-wrap">
        <AxisSelect
          label="Eje X"
          value={xAxis}
          options={qoiNames}
          onChange={(v) => onAxisChange("x", v)}
        />
        <AxisSelect
          label="Eje Y"
          value={yAxis}
          options={qoiNames}
          onChange={(v) => onAxisChange("y", v)}
        />
      </div>

      <div style={{ width: "100%", height: 340 }}>
        <Plot
          data={plotData}
          layout={layout}
          config={{ displModeBar: false, responsive: true } as unknown as Record<string, unknown>}
          style={{ width: "100%", height: "100%" }}
          useResizeHandler
          onClick={(ev: Readonly<{ points?: Array<{ pointIndex?: number; curveNumber?: number }> }>) => {
            const p = ev.points?.[0];
            if (p && p.curveNumber === 0 && typeof p.pointIndex === "number") {
              onSelect(p.pointIndex);
            }
          }}
        />
      </div>

      {/* Leyenda de tags de fuente + honestidad (barras 2σ, no elegibles). */}
      <div className="flex items-center gap-4 flex-wrap">
        <LegendDot color="#22C55E" label="alta fidelidad" />
        <LegendDot color="#F59E0B" label="modelo barato / surrogate" />
        <LegendDot color="#78909C" label="caché" />
        <span
          className="inline-flex items-center gap-1.5"
          style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-muted)" }}
        >
          <span style={{ width: 14, height: 1.5, background: "#78909C", display: "inline-block" }} />
          barras 2σ (calibrada)
        </span>
        <span
          className="inline-flex items-center gap-1.5"
          style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-muted)" }}
        >
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: "9999px",
              border: "2px solid #EF4444",
              display: "inline-block",
            }}
          />
          fuera de confianza
        </span>
      </div>
    </div>
  );
}

function AxisSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span
        style={{
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "11px",
          textTransform: "uppercase",
          letterSpacing: "0.15em",
          color: "var(--ink-dim)",
        }}
      >
        {label}
      </span>
      <select
        value={value}
        onChange={(ev) => onChange(ev.target.value)}
        className="rounded-md px-2 py-1 outline-none"
        style={{
          background: "var(--surface-3)",
          border: "1px solid var(--surface-3)",
          color: "var(--ink-primary)",
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "12px",
        }}
      >
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </div>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        style={{ width: 9, height: 9, borderRadius: "9999px", background: color, display: "inline-block" }}
      />
      <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-muted)" }}>
        {label}
      </span>
    </span>
  );
}
