"use client";

// GenerateGeometryDialog (D-98/D-107/NFR-5/UX-1, 05-UI-SPEC Screen 1/6) — confirmación HITL
// de clase COSTOSA (no destructiva — el UI-SPEC lo prohíbe explícitamente). Muestra el costo
// estimado ANTES de gastar (getGeometryEstimate) y, la PRIMERA vez que se usa un backend, el
// comando externo EXACTO del manifest (transparencia T-05-12 / Pitfall 7). Copys EXACTOS del
// Copywriting Contract. Cero hex hardcodeados (RQ-G-5).

import { useEffect, useState } from "react";
import type { GeometryBackend, GeometryEstimate } from "@/lib/geometry";
import { backendLabel, getGeometryEstimate } from "@/lib/geometry";

interface GenerateGeometryDialogProps {
  open: boolean;
  runId: string;
  backend: GeometryBackend | null;
  /** true si NO hay invocaciones previas con este backend → se muestra el comando del manifest. */
  isFirstUse: boolean;
  onConfirm: (voxelMm: number) => void;
  onCancel: () => void;
}

const DEFAULT_VOXEL_MM = 0.8;

/** Formatea un rango de segundos a un string legible con unidad (s o min). */
function fmtEstimateRange(est: GeometryEstimate): string {
  const useMin = est.seconds_max >= 90;
  const div = useMin ? 60 : 1;
  const unit = useMin ? "min" : "s";
  const fmt = (n: number) => (useMin ? (n / div).toFixed(1) : String(Math.round(n)));
  return `${fmt(est.seconds_min)}–${fmt(est.seconds_max)} ${unit}`;
}

/** Nota de la base de la estimación (mediana histórica vs. manifest declarado). */
function estimateBasisNote(est: GeometryEstimate): string {
  if (est.basis === "historial") {
    const median = est.median_s != null ? `${est.median_s} s` : "—";
    return `mediana ${median} · ${est.n_samples} muestras`;
  }
  return "estimación del manifest";
}

/** Proceso de fabricación derivado de las capacidades (voxel/DfM ⇒ AM). Honesto: "—" si no consta. */
function processLabel(backend: GeometryBackend | null): string {
  if (!backend) return "—";
  const isAM = backend.capabilities.some((c) => /dfm|voxel/i.test(c));
  return isAM ? "AM" : "—";
}

export function GenerateGeometryDialog({
  open,
  runId,
  backend,
  isFirstUse,
  onConfirm,
  onCancel,
}: GenerateGeometryDialogProps) {
  const [voxelMm, setVoxelMm] = useState<number>(DEFAULT_VOXEL_MM);
  const [estimate, setEstimate] = useState<GeometryEstimate | null>(null);
  const [estimating, setEstimating] = useState<boolean>(false);

  // Estimación previa (D-107/NFR-5): se recalcula al abrir o al cambiar backend/voxel.
  useEffect(() => {
    if (!open || !backend) return;
    let cancelled = false;
    setEstimating(true);
    getGeometryEstimate(runId, backend.name, voxelMm)
      .then((est) => {
        if (!cancelled) setEstimate(est);
      })
      .finally(() => {
        if (!cancelled) setEstimating(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, backend, runId, voxelMm]);

  // Cierre con Escape (patrón de diálogo del sistema).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open || !backend) return null;

  const timeStr = estimating
    ? "estimando…"
    : estimate
      ? `${fmtEstimateRange(estimate)} (${estimateBasisNote(estimate)})`
      : "no disponible";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.55)" }}
      onClick={onCancel}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Confirmar generación de geometría"
        className="flex w-full max-w-lg flex-col gap-4 rounded-xl p-6"
        style={{
          background: "var(--surface-2)",
          border: "1px solid rgba(255,255,255,0.06)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Heading — copy EXACTO. */}
        <h3
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "16px",
            fontWeight: 600,
            color: "var(--ink-primary)",
          }}
        >
          Confirmar generación de geometría
        </h3>

        {/* Cuerpo con estimación previa (D-107). */}
        <div className="flex flex-col gap-2">
          <p
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "14px",
              color: "var(--ink-muted)",
              lineHeight: 1.5,
            }}
          >
            Costo estimado:{" "}
            <span style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-primary)" }}>
              {timeStr}
            </span>{" "}
            · backend{" "}
            <span style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-primary)" }}>
              {backendLabel(backend)}
            </span>{" "}
            · proceso {processLabel(backend)}.
          </p>
          <p
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "14px",
              color: "var(--ink-muted)",
              lineHeight: 1.5,
            }}
          >
            Se generará la geometría del candidato verificado{" "}
            <span
              title={runId}
              style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-primary)" }}
            >
              {runId.slice(0, 12)}
            </span>
            .
          </p>
        </div>

        {/* Selector de voxel_mm (default 0.8) — cantidad de ingeniería en mono con unidad. */}
        <div className="flex flex-col gap-1.5">
          <label
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "14px",
              fontWeight: 600,
              color: "var(--ink-primary)",
            }}
          >
            Resolución (voxel){" "}
            <span
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "12px",
                color: "var(--ink-muted)",
                fontWeight: 400,
              }}
            >
              mm
            </span>
          </label>
          <input
            type="number"
            min={0.1}
            step={0.1}
            value={voxelMm}
            onChange={(e) => setVoxelMm(Math.max(0.1, Number(e.target.value) || DEFAULT_VOXEL_MM))}
            className="rounded-lg px-3 py-2 outline-none"
            style={{
              background: "var(--surface-3)",
              border: "1px solid var(--surface-3)",
              color: "var(--ink-primary)",
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
            }}
          />
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: "var(--ink-dim)",
            }}
          >
            menor voxel · más detalle · más tiempo
          </span>
        </div>

        {/* Transparencia T-05-12: la PRIMERA vez con un backend, mostrar el proceso externo. */}
        {isFirstUse && backend.command && backend.command.length > 0 ? (
          <div
            className="flex flex-col gap-1.5 rounded-lg p-3"
            style={{
              background: "var(--surface-0)",
              border: "1px solid rgba(245,158,11,0.35)",
            }}
          >
            <span
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "12px",
                textTransform: "uppercase",
                letterSpacing: "0.15em",
                color: "var(--warning)",
              }}
            >
              Primera vez con este backend
            </span>
            <span
              style={{
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "14px",
                color: "var(--ink-muted)",
              }}
            >
              Al confirmar se ejecutará este proceso externo declarado en su manifest. Revísalo si
              no registraste tú este backend.
            </span>
            <code
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "12px",
                color: "var(--ink-primary)",
                whiteSpace: "pre-wrap",
                wordBreak: "break-all",
              }}
            >
              {backend.command.join(" ")}
            </code>
          </div>
        ) : null}

        {/* Acciones — CTA electric + Cancelar (NO patrón destructivo). */}
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg px-4 py-2 text-[13px] font-medium transition-colors"
            style={{
              background: "transparent",
              color: "var(--ink-primary)",
              border: "1px solid var(--surface-3)",
            }}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => onConfirm(voxelMm)}
            className="rounded-lg px-4 py-2 text-[13px] font-medium transition-colors"
            style={{
              background: "var(--electric)",
              color: "var(--surface-0)",
              border: "1px solid var(--electric)",
            }}
          >
            Confirmar y generar
          </button>
        </div>
      </div>
    </div>
  );
}
