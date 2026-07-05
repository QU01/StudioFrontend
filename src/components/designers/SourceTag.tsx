"use client";

// SourceTag (02-UI-SPEC Screen 7, D-59/CMP-4/L2-1) — chip mono 12px que rotula
// la FUENTE/fidelidad de cada cantidad. La degradación nunca es silenciosa: cada
// candidato lleva su tag. 4 estilos semánticos del contrato:
//   alta fidelidad        → success tint
//   modelo barato / surrogate → warning tint
//   caché                 → neutral surface-3
// Colores solo vía variables CSS. Solo texto escapado (T-02-34).

interface SourceTagProps {
  source: string;
  /** Nivel de fidelidad crudo (fallback de clasificación si source es ambiguo). */
  fidelity?: string;
}

type TagStyle = { color: string; bg: string; border: string };

const SUCCESS: TagStyle = {
  color: "var(--success)",
  bg: "rgba(34,197,94,0.12)",
  border: "rgba(34,197,94,0.35)",
};
const WARNING: TagStyle = {
  color: "var(--warning)",
  bg: "rgba(245,158,11,0.12)",
  border: "rgba(245,158,11,0.35)",
};
const NEUTRAL: TagStyle = {
  color: "var(--ink-muted)",
  bg: "var(--surface-3)",
  border: "rgba(255,255,255,0.06)",
};

/** Etiqueta legible por cantidad (L2-1) — normaliza el source crudo del engine. */
export function sourceLabel(source: string, fidelity?: string): string {
  const s = (source || "").toLowerCase();
  if (s.includes("cach") || s.includes("cache")) return "caché";
  if (s.includes("surrogate") || s.includes("modelo")) return "surrogate";
  if (s.includes("barat") || s.includes("cheap")) return "modelo barato";
  if (s.includes("alta") || s.includes("high") || s.includes("caro")) return "alta fidelidad";
  // Fallback por nivel de fidelidad si el source no clasifica.
  if (fidelity) {
    const f = fidelity.toLowerCase();
    if (f.includes("caro") || f.includes("high")) return "alta fidelidad";
    if (f.includes("barat") || f.includes("low")) return "modelo barato";
  }
  return source || fidelity || "—";
}

function styleFor(label: string): TagStyle {
  switch (label) {
    case "alta fidelidad":
      return SUCCESS;
    case "modelo barato":
    case "surrogate":
      return WARNING;
    case "caché":
      return NEUTRAL;
    default:
      return NEUTRAL;
  }
}

export function SourceTag({ source, fidelity }: SourceTagProps) {
  const label = sourceLabel(source, fidelity);
  const st = styleFor(label);
  return (
    <span
      className="inline-flex items-center rounded-full whitespace-nowrap"
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color: st.color,
        background: st.bg,
        border: `1px solid ${st.border}`,
        padding: "1px 8px",
      }}
    >
      {label}
    </span>
  );
}
