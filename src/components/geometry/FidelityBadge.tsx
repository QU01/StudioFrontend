"use client";

// FidelityBadge (D-102/GEO-3) — comunica la relación de fidelidad con HONESTIDAD.
//   La geometría imprimible SIEMPRE desvía del óptimo verificado ⇒ badge --warning,
//   NUNCA --success (regla dura de color del 05-UI-SPEC). Sólo el diseño verificado
//   (parámetros) y el contrato completo 4/4 usan --success — jamás la aproximación.
//
// Mismo patrón visual que DeterminismBadge (mono 12px, color/bg/border por token, tooltip
// honesto). Copy EXACTO del Copywriting Contract del 05-UI-SPEC. Colores sólo vía var(--...).
//
// Extensión aditiva 09-12 (H-3, D-102, 09-UI-SPEC §S3 fidelidad): la geometría B-rep de
// CadQuery no discretiza por voxel — llega con `voxel_mm === 0` (centinela) y
// `process_tolerances.tessellation_mm`. En ese caso el tooltip dice `teselado STL {tol} mm`.
// Sigue siendo --warning SIEMPRE: la aproximación teselada tampoco es el óptimo verificado.

interface FidelityBadgeProps {
  /** Resolución de voxel a la que se discretizó (mm) — se muestra en µm en el tooltip. */
  voxelMm?: number;
  /** Tolerancia de teselado STL (mm) de una geometría B-rep (voxel_mm === 0, 09-12). */
  tessellationMm?: number;
  /** Cantidad de reglas DfM aplicadas por el backend. */
  dfmCount?: number;
  compact?: boolean;
}

const LABEL = "Aproximación imprimible — desvía del óptimo verificado";
const TESSELLATION_LABEL = "teselado STL {tol} mm";

/** Resumen honesto para el tooltip: "voxel {n} µm · {k} DfM aplicadas" o "teselado STL {tol} mm". */
function summarize(voxelMm?: number, dfmCount?: number, tessellationMm?: number): string | undefined {
  const bits: string[] = [];
  const isBrep = voxelMm === 0 || (typeof tessellationMm === "number" && Number.isFinite(tessellationMm));
  if (isBrep) {
    if (typeof tessellationMm === "number" && Number.isFinite(tessellationMm)) {
      bits.push(TESSELLATION_LABEL.replace("{tol}", String(tessellationMm)));
    }
  } else if (typeof voxelMm === "number" && Number.isFinite(voxelMm)) {
    bits.push(`voxel ${Math.round(voxelMm * 1000)} µm`);
  }
  if (typeof dfmCount === "number" && dfmCount > 0) {
    bits.push(`${dfmCount} DfM aplicadas`);
  }
  return bits.length > 0 ? bits.join(" · ") : undefined;
}

export function FidelityBadge({
  voxelMm,
  tessellationMm,
  dfmCount,
  compact = false,
}: FidelityBadgeProps) {
  const tooltip = summarize(voxelMm, dfmCount, tessellationMm);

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
