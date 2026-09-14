"use client";

import { BarChart2, CreditCard, Table2, FileText, GitCompare, ScatterChart, Diff, Code2 } from "lucide-react";
import type { Widget } from "./types";

type PaletteEntry = {
  type: Widget["type"];
  label: string;
  icon: React.ElementType;
  /** Color del texto/ícono — hex legacy o var() de marca. */
  color: string;
  /** Fondo/borde explícitos (para entradas con tokens de marca). */
  bg?: string;
  border?: string;
  description: string;
};

const WIDGET_TYPES: PaletteEntry[] = [
  { type: "PlotlyChart", label: "Chart",       icon: BarChart2, color: "#007bff",  description: "Plotly chart from node output" },
  { type: "MetricCard",  label: "Metric",      icon: CreditCard, color: "#28a745", description: "Single metric value card" },
  { type: "DataTable",   label: "Data Table",  icon: Table2,    color: "#17C2D7",  description: "Tabular data preview" },
  { type: "Markdown",    label: "Markdown",    icon: FileText,  color: "#9367B4",  description: "Free text / notes" },
  // Artefacto parametrizable en JavaScript/Three.js (260913-dqw): lo escribe el ingeniero
  // en el editor o lo propone QUO. Electric porque es la acción primaria nueva del builder.
  {
    type: "CustomJS",
    label: "Custom JS",
    icon: Code2,
    color: "var(--electric)",
    bg: "color-mix(in srgb, var(--electric) 10%, transparent)",
    border: "color-mix(in srgb, var(--electric) 30%, transparent)",
    description: "Componente JavaScript / Three.js con parámetros",
  },
  // Widgets de comparación de design-runs (D-105, RQ-3.3-1). Cromo neutro con
  // tokens ink (electric queda reservado; cyan es sólo data-viz — UI-SPEC § Color).
  {
    type: "qoi_comparison_table",
    label: "Comparar QoIs",
    icon: GitCompare,
    color: "var(--ink-muted)",
    bg: "color-mix(in srgb, var(--ink-muted) 8%, transparent)",
    border: "color-mix(in srgb, var(--ink-muted) 24%, transparent)",
    description: "Tabla comparativa de QoIs con bandas σ entre corridas",
  },
  {
    type: "pareto_overlay",
    label: "Overlay de Pareto",
    icon: ScatterChart,
    color: "var(--ink-muted)",
    bg: "color-mix(in srgb, var(--ink-muted) 8%, transparent)",
    border: "color-mix(in srgb, var(--ink-muted) 24%, transparent)",
    description: "Superpone frentes de Pareto de varias corridas",
  },
  {
    type: "theta_delta",
    label: "Δθ candidatos",
    icon: Diff,
    color: "var(--ink-muted)",
    bg: "color-mix(in srgb, var(--ink-muted) 8%, transparent)",
    border: "color-mix(in srgb, var(--ink-muted) 24%, transparent)",
    description: "Delta de parámetros θ entre candidatos recomendados",
  },
];

export function WidgetPalette({ onAddWidget }: { onAddWidget: (type: Widget["type"]) => void }) {
  return (
    <div className="w-[160px] shrink-0 bg-[#1a2030] border-r border-white/5 flex flex-col gap-1 p-3">
      <div className="text-[10px] text-white/30 uppercase tracking-widest font-bold mb-2">Widgets</div>
      {WIDGET_TYPES.map(({ type, label, icon: Icon, color, bg, border, description }) => (
        <button
          key={type}
          onClick={() => onAddWidget(type)}
          title={description}
          className="flex items-center gap-2 px-3 py-2 rounded-md text-left transition-all hover:scale-105 active:scale-95"
          style={{ background: bg ?? `${color}14`, border: `1px solid ${border ?? `${color}33`}`, color }}
        >
          <Icon size={13} />
          <span className="text-[12px] font-medium">{label}</span>
        </button>
      ))}
    </div>
  );
}
