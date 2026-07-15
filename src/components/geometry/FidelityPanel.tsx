"use client";

// FidelityPanel (D-102/D-101/GEO-3, 05-UI-SPEC Screen 5) — panel expandible de fidelidad
// bajo el heading "Fidelidad — diseño verificado vs. imprimible". Materializa la relación
// machine-checkable del bloque `fidelity` del contrato del bridge:
//   - params_respected: parámetros del óptimo verificado respetados (mono + unidad, D-85).
//   - deviations: cada desviación con el copy EXACTO de DfM del UI-SPEC (warning, D-101).
//   - voxel_mm + process_tolerances: resolución y tolerancias del proceso (siempre con unidad).
//   - dfm_applied: reglas DfM aplicadas por el backend.
//
// El badge y el panel son SIEMPRE --warning: la aproximación imprimible nunca se pinta como
// diseño verificado (regla dura de color). Estado nunca sólo por color: badge + label textual.
// Copys EXACTOS del Copywriting Contract. Cero hex hardcodeados (RQ-G-5). Texto React escapado.

import { useState } from "react";
import type { FidelityBlock, FidelityDeviation } from "@/lib/geometry";
import { FidelityBadge } from "./FidelityBadge";

interface FidelityPanelProps {
  fidelity: FidelityBlock | null | undefined;
}

const LABEL_STYLE: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  textTransform: "uppercase",
  letterSpacing: "0.15em",
  color: "var(--ink-dim)",
};

const HEADING_STYLE: React.CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "16px",
  fontWeight: 600,
  color: "var(--ink-primary)",
};

/** Unidad inferida del sufijo del nombre del parámetro (honesta: no fabrica, deriva del nombre). */
function unitForParam(name: string): string {
  const n = name.toLowerCase();
  if (n.endsWith("_mm")) return "mm";
  if (n.endsWith("_um")) return "µm";
  if (n.endsWith("_deg") || n.endsWith("_angle")) return "°";
  if (n.endsWith("_mps") || n.endsWith("_ms")) return "m/s";
  if (n.endsWith("_rpm")) return "rpm";
  if (n.endsWith("_pa")) return "Pa";
  if (n.endsWith("_kpa")) return "kPa";
  if (n.endsWith("_k")) return "K";
  if (n.endsWith("_m")) return "m";
  return "";
}

/** Formatea un valor numérico/textual en mono con su unidad (vacía si no se puede inferir). */
function fmtValue(value: number | string | undefined, unit: string): string {
  if (value == null || value === "") return "—";
  const num = typeof value === "number" ? value : Number(value);
  const shown = Number.isFinite(num) ? String(num) : String(value);
  return unit ? `${shown} ${unit}` : shown;
}

/** Copy EXACTO del UI-SPEC para una desviación forzada por DfM (D-101). */
function deviationSentence(d: FidelityDeviation): string {
  const unit = unitForParam(d.param ?? "");
  const constraint = d.reason ?? "una restricción";
  const param = d.param ?? "un parámetro";
  const from = fmtValue(d.verified_value, unit);
  const to = fmtValue(d.printable_value, unit);
  return `La restricción ${constraint} desplazó ${param} de ${from} a ${to}.`;
}

export function FidelityPanel({ fidelity }: FidelityPanelProps) {
  const [expanded, setExpanded] = useState(false);

  const respected = fidelity?.params_respected ?? {};
  const respectedEntries = Object.entries(respected);
  const deviations = (fidelity?.deviations ?? []).filter(
    (d): d is FidelityDeviation => d != null && typeof d === "object",
  );
  const voxelMm = fidelity?.voxel_mm;
  const dfmApplied = fidelity?.dfm_applied ?? [];
  const tolerances = fidelity?.process_tolerances ?? {};
  const toleranceEntries = Object.entries(tolerances);

  return (
    <div
      className="flex flex-col gap-4 rounded-lg p-6"
      style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      <div className="flex flex-col gap-3">
        <h3 style={HEADING_STYLE}>Fidelidad — diseño verificado vs. imprimible</h3>
        <FidelityBadge voxelMm={voxelMm} dfmCount={dfmApplied.length} />
      </div>

      {fidelity == null ? (
        <span
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            color: "var(--ink-muted)",
            lineHeight: 1.5,
          }}
        >
          El backend no adjuntó la relación de fidelidad de esta invocación.
        </span>
      ) : (
        <>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="self-start rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors"
            style={{
              background: "transparent",
              color: "var(--ink-primary)",
              border: "1px solid var(--surface-3)",
            }}
          >
            {expanded ? "Ocultar detalle" : "Ver detalle de fidelidad"}
          </button>

          {expanded ? (
            <div className="flex flex-col gap-5">
              {/* Parámetros del óptimo verificado respetados (mono + unidad, D-85). */}
              {respectedEntries.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <span style={LABEL_STYLE}>Parámetros del óptimo respetados</span>
                  <div className="flex flex-col gap-1">
                    {respectedEntries.map(([name, value]) => (
                      <div
                        key={name}
                        className="flex items-center justify-between gap-3 rounded-md px-3 py-1.5"
                        style={{ background: "var(--surface-3)" }}
                      >
                        <span
                          style={{
                            fontFamily: "var(--quasar-font-mono)",
                            fontSize: "12px",
                            color: "var(--ink-muted)",
                          }}
                        >
                          {name}
                        </span>
                        <span
                          style={{
                            fontFamily: "var(--quasar-font-mono)",
                            fontSize: "12px",
                            color: "var(--ink-primary)",
                          }}
                        >
                          {fmtValue(value as number | string, unitForParam(name))}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Desviaciones forzadas por DfM — copy EXACTO del UI-SPEC, warning (D-101). */}
              {deviations.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <span style={LABEL_STYLE}>Desviaciones de la aproximación imprimible</span>
                  <div className="flex flex-col gap-1.5">
                    {deviations.map((d, i) => (
                      <p
                        key={`${d.param ?? "dev"}-${i}`}
                        style={{
                          fontFamily: "var(--quasar-font-mono)",
                          fontSize: "12px",
                          color: "var(--warning)",
                          lineHeight: 1.5,
                        }}
                      >
                        {deviationSentence(d)}
                      </p>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Voxel + tolerancias del proceso — SIEMPRE con unidad. */}
              <div className="flex flex-col gap-2">
                <span style={LABEL_STYLE}>Discretización y tolerancias del proceso</span>
                <div className="flex flex-col gap-1">
                  {typeof voxelMm === "number" && Number.isFinite(voxelMm) ? (
                    <span
                      style={{
                        fontFamily: "var(--quasar-font-mono)",
                        fontSize: "12px",
                        color: "var(--ink-primary)",
                      }}
                    >
                      voxel = {voxelMm} mm ({Math.round(voxelMm * 1000)} µm)
                    </span>
                  ) : null}
                  {toleranceEntries.map(([name, value]) => (
                    <span
                      key={name}
                      style={{
                        fontFamily: "var(--quasar-font-mono)",
                        fontSize: "12px",
                        color: "var(--ink-muted)",
                      }}
                    >
                      {name}: {String(value)}
                    </span>
                  ))}
                </div>
              </div>

              {/* DfM aplicadas por el backend (D-101). */}
              {dfmApplied.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <span style={LABEL_STYLE}>DfM aplicadas</span>
                  <div className="flex flex-wrap gap-1.5">
                    {dfmApplied.map((rule) => (
                      <span
                        key={rule}
                        className="inline-flex items-center rounded-full px-3 py-1"
                        style={{
                          fontFamily: "var(--quasar-font-mono)",
                          fontSize: "12px",
                          color: "var(--warning)",
                          background: "rgba(245,158,11,0.12)",
                          border: "1px solid rgba(245,158,11,0.35)",
                        }}
                      >
                        {rule}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
