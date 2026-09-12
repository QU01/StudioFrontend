"use client";

// Piezas compartidas por las etapas 2–6 de `PhyGenericView` (08-13): formato de
// números y duraciones, descarga autenticada de un entregable y el panel de
// resultado de la evaluación directa de θ. Generalizadas desde las vistas
// legacy de Phy-RP y Phy-CC (retiradas en 08-16) sin ninguna rama por id de
// modelo (V1) y sólo con tokens de marca
// (cero hex, RQ-G-5). Todo texto del backend se pinta como texto React escapado.

import { useCallback, useState, type ReactNode } from "react";
import type { PhyEvalResponse } from "@/lib/phyModels";
import { fetchPhyArtifactBlobUrl, phyArtifactUrl } from "@/lib/phyModels";
import { Badge, labelStyle, monoStyle } from "../ui";

export const HAIRLINE = "1px solid rgba(255,255,255,0.10)";

/** Botón ghost neutro (borde `--surface-3`, texto `--ink-muted`). */
export const ghostButtonStyle: React.CSSProperties = {
  ...monoStyle,
  fontSize: "12px",
  background: "transparent",
  color: "var(--ink-muted)",
  border: "1px solid var(--surface-3)",
  cursor: "pointer",
};

/** Botón secundario (`--surface-3`, nunca electric: hay un solo CTA electric por pantalla). */
export const secondaryButtonStyle: React.CSSProperties = {
  ...monoStyle,
  fontSize: "12px",
  color: "var(--ink-primary)",
  background: "var(--surface-3)",
  border: HAIRLINE,
  cursor: "pointer",
};

export const BUTTON_CLASS =
  "rounded-lg px-3 py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]";

/** Segundos → texto humano: "≈ 74 s" · "≈ 12 min" · "≈ 1 h 7 min". */
export function fmtDuration(s: number | null | undefined): string {
  if (s == null || !Number.isFinite(s)) return "coste sin medir";
  if (s < 90) return `≈ ${Math.round(s)} s`;
  const min = Math.round(s / 60);
  if (min < 60) return `≈ ${min} min`;
  const h = Math.floor(min / 60);
  return `≈ ${h} h ${min % 60} min`;
}

/** Número con 4 cifras significativas (exponencial fuera de [1e-3, 1e6)); texto tal cual; resto `—`. */
export function fmtNum(v: unknown, digits = 4): string {
  if (typeof v === "boolean") return v ? "sí" : "no";
  if (typeof v !== "number" || !Number.isFinite(v)) return typeof v === "string" ? v : "—";
  const abs = Math.abs(v);
  if (abs !== 0 && (abs < 1e-3 || abs >= 1e6)) return v.toExponential(3);
  return Number(v.toPrecision(digits)).toString();
}

/** Bytes → `{n} B` · `{n,n} KB` · `{n,n} MB`. */
export function fmtBytes(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Descarga autenticada de un entregable (blob → <a download>). El endpoint exige
 * Bearer: un <a href> directo abre la URL sin cabecera y el backend responde 422
 * en vez del archivo. El blob se revoca a los 30 s.
 */
export function ArtifactLink({
  modelId,
  runId,
  relPath,
  label,
}: {
  modelId: string;
  runId: string;
  relPath: string;
  label: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const handleClick = useCallback(async () => {
    setBusy(true);
    setFailed(false);
    const url = await fetchPhyArtifactBlobUrl(modelId, runId, relPath);
    setBusy(false);
    if (!url) {
      setFailed(true);
      return;
    }
    const a = document.createElement("a");
    a.href = url;
    a.download = relPath.split("/").pop() ?? relPath;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }, [modelId, runId, relPath]);

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={busy}
      title={
        failed
          ? "No se pudo descargar: vuelve a iniciar sesión"
          : phyArtifactUrl(modelId, runId, relPath)
      }
      className={BUTTON_CLASS}
      style={{
        ...ghostButtonStyle,
        color: failed ? "var(--error)" : "var(--ink-muted)",
        cursor: busy ? "wait" : "pointer",
        whiteSpace: "nowrap",
      }}
    >
      {busy ? "Descargando…" : failed ? "Error al descargar" : label}
    </button>
  );
}

/** Resultado de la evaluación directa de θ (diseño custom), mono, con su degradación. */
export function EvalResultPanel({ result }: { result: PhyEvalResponse }) {
  const theta = Array.isArray(result.theta)
    ? result.theta.map((v, i) => [`θ${i}`, v] as const)
    : Object.entries(result.theta ?? {});
  return (
    <div
      className="flex flex-col gap-3 rounded-lg p-4"
      style={{ background: "var(--surface-1)", border: "1px solid var(--electric)" }}
    >
      <div className="flex items-center gap-3 flex-wrap">
        <span style={labelStyle}>
          evaluación directa de θ{result.family ? ` · ${result.family}` : ""}
        </span>
        <Badge tone={result.degraded ? "warn" : "ok"}>
          {result.degraded ? "degradó de fidelidad" : "sin degradación"}
        </Badge>
        {result.honesty ? <Badge tone="warn">{result.honesty}</Badge> : null}
      </div>
      {theta.length ? (
        <div className="grid grid-cols-2 gap-x-6 gap-y-0.5 sm:grid-cols-3">
          {theta.map(([k, v]) => (
            <span key={k} style={{ ...monoStyle, fontSize: "12px" }}>
              <span style={{ color: "var(--ink-dim)" }}>{k}</span> {fmtNum(v)}
            </span>
          ))}
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
        {Object.entries(result.record ?? {})
          .filter(([, v]) => typeof v === "number" || typeof v === "string" || typeof v === "boolean")
          .slice(0, 16)
          .map(([k, v]) => (
            <div key={k} className="flex flex-col">
              <span style={labelStyle}>{k}</span>
              <span style={{ ...monoStyle, fontSize: "13px", color: "var(--ink-primary)" }}>
                {fmtNum(v)}
              </span>
            </div>
          ))}
      </div>
      <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
        source: {result.source}
      </span>
    </div>
  );
}
