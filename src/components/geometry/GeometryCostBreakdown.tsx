"use client";

// GeometryCostBreakdown (CMP-5/D-107, 05-UI-SPEC Screen 6 / punto 9) — desglose de costo
// POSTERIOR (después de gastar) en el detalle del run. Lee `cost_breakdown` plegado al
// detalle del run (05-04 Task 3) vía getGeometryCostBreakdown y muestra las filas mono
// EXACTAS del Copywriting Contract con TODA duración en unidad (D-85):
//   "Design-run: {t}" · "Evaluaciones HF: {n} · {t}" · "Generación de geometría: {t}".
//
// Best-effort/honesto: si el bundle aún no existe, las cantidades ausentes muestran "—"
// (nunca inventa procedencia). Cero hex hardcodeados (RQ-G-5). Colores sólo vía var(--...).

import { useEffect, useState } from "react";
import type { CostBreakdown } from "@/lib/geometry";
import { getGeometryCostBreakdown } from "@/lib/geometry";

interface GeometryCostBreakdownProps {
  runId: string;
}

/** Formatea una duración (s) con unidad — mono, honesto ("—" si ausente). */
function fmtDuration(s: number | null | undefined): string {
  if (s == null || !Number.isFinite(s)) return "—";
  const sec = Math.round(s);
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60);
  const r = sec % 60;
  return r === 0 ? `${m} min` : `${m} min ${r} s`;
}

/** Suma las duraciones de las invocaciones de geometría (null si ninguna la registró). */
function geometryTotal(breakdown: CostBreakdown): number | null {
  const durations = breakdown.geometry
    .map((g) => g.duration_s)
    .filter((d): d is number => d != null && Number.isFinite(d));
  if (durations.length === 0) return null;
  return durations.reduce((a, b) => a + b, 0);
}

const LABEL_STYLE: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  textTransform: "uppercase",
  letterSpacing: "0.15em",
  color: "var(--ink-dim)",
};

const ROW_STYLE: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  color: "var(--ink-primary)",
};

export function GeometryCostBreakdown({ runId }: GeometryCostBreakdownProps) {
  const [breakdown, setBreakdown] = useState<CostBreakdown | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const b = await getGeometryCostBreakdown(runId);
      if (cancelled) return;
      setBreakdown(b);
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [runId]);

  const designRun = fmtDuration(breakdown?.design_run_duration_s);
  const hfEvals =
    breakdown?.hf_evals != null && Number.isFinite(breakdown.hf_evals)
      ? `${breakdown.hf_evals} evaluaciones`
      : "—";
  const geometry = breakdown ? fmtDuration(geometryTotal(breakdown)) : "—";

  return (
    <div
      className="flex flex-col gap-3 rounded-lg p-6"
      style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      <span style={LABEL_STYLE}>Desglose de costo</span>

      {loaded && breakdown == null ? (
        <span
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            color: "var(--ink-muted)",
            lineHeight: 1.5,
          }}
        >
          Sin desglose de costo para esta corrida todavía.
        </span>
      ) : (
        <div className="flex flex-col gap-1.5">
          <span style={ROW_STYLE}>Design-run: {designRun}</span>
          <span style={ROW_STYLE}>Evaluaciones HF: {hfEvals}</span>
          <span style={ROW_STYLE}>Generación de geometría: {geometry}</span>
        </div>
      )}
    </div>
  );
}
