"use client";

// FidelityBadge (D-102/GEO-3) — comunica la relación de fidelidad con HONESTIDAD.
//   La geometría imprimible SIEMPRE desvía del óptimo verificado ⇒ badge --warning,
//   NUNCA --success (regla dura de color del 05-UI-SPEC). Sólo el diseño verificado
//   (parámetros) y el contrato completo 4/4 usan --success — jamás la aproximación.
//
// Mismo patrón visual que DeterminismBadge (mono 12px, color/bg/border por token, tooltip
// honesto). Copy EXACTO del Copywriting Contract del 05-UI-SPEC. Colores sólo vía var(--...).

interface FidelityBadgeProps {
  /** Resolución de voxel a la que se discretizó (mm) — se muestra en µm en el tooltip. */
  voxelMm?: number;
  /** Cantidad de reglas DfM aplicadas por el backend. */
  dfmCount?: number;
  compact?: boolean;
}

const LABEL = "Aproximación imprimible — desvía del óptimo verificado";

/** Resumen honesto para el tooltip: "voxel {n} µm · {k} DfM aplicadas". */
function summarize(voxelMm?: number, dfmCount?: number): string | undefined {
  const bits: string[] = [];
  if (typeof voxelMm === "number" && Number.isFinite(voxelMm)) {
    bits.push(`voxel ${Math.round(voxelMm * 1000)} µm`);
  }
  if (typeof dfmCount === "number" && dfmCount > 0) {
    bits.push(`${dfmCount} DfM aplicadas`);
  }
  return bits.length > 0 ? bits.join(" · ") : undefined;
}

export function FidelityBadge({ voxelMm, dfmCount, compact = false }: FidelityBadgeProps) {
  const tooltip = summarize(voxelMm, dfmCount);

  return (
    <span
      className="inline-flex items-center rounded-full whitespace-nowrap"
      title={tooltip}
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color: "var(--warning)",
        background: "rgba(245,158,11,0.12)",
        border: "1px solid rgba(245,158,11,0.35)",
        padding: compact ? "1px 8px" : "3px 12px",
      }}
    >
      {LABEL}
    </span>
  );
}
