"use client";

// OutputContractPanel (D-103/D-100/GEO-5, 05-UI-SPEC Screen 4) — el contrato de salida
// VISIBLE y HONESTO: las 4 partes obligatorias con check success por parte presente y
// badge "4/4" al completarse; retención honesta cuando el backend no entregó algo prometido
// (banda --error, el paquete NO se ofrece como descargable, sin reintento); degradación
// explícita de representaciones declaradas-como-no-soportadas (warning, sin bloquear el resto).
//
// Espeja el vocabulario "No sé"/retención del TrustSpinePanel. Estado nunca sólo por color:
// check + label textual siempre. Copys EXACTOS del Copywriting Contract. Cero hex (RQ-G-5).
// Texto React escapado — nunca dangerouslySetInnerHTML (T-05-14).

import type { GeometryInvocation, GeometryArtifact, FidelityBlock } from "@/lib/geometry";

interface OutputContractPanelProps {
  invocation: GeometryInvocation;
}

const HEADING_STYLE: React.CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "16px",
  fontWeight: 600,
  color: "var(--ink-primary)",
};

const BODY_STYLE: React.CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "14px",
  lineHeight: 1.5,
};

// Reconoce la representación de un artefacto por kind/path.
function matchesArtifact(art: GeometryArtifact, patterns: RegExp): boolean {
  const hay = `${art.kind ?? ""} ${art.path ?? ""}`.toLowerCase();
  return patterns.test(hay);
}

const MANUFACTURABLE_RE = /\.(stl|3mf|obj)\b|stl|3mf|manufactur|additive|\bam\b/;
const ANALYSIS_RE = /\.(step|stp|iges|igs|vtk|vtu|msh)\b|step|iges|mesh|analysis|cfd/;

/** Las 4 partes del contrato, cada una con su presencia derivada de datos reales. */
function contractParts(inv: GeometryInvocation): Array<{
  label: string;
  present: boolean;
  detail?: string;
}> {
  const fidelity = (inv.fidelity ?? null) as FidelityBlock | null;
  const artifacts = inv.artifacts ?? [];

  const paramsPresent =
    fidelity != null && Object.keys(fidelity.params_respected ?? {}).length > 0;
  const analysisPresent = artifacts.some((a) => matchesArtifact(a, ANALYSIS_RE));
  const manufacturablePresent = artifacts.some((a) => matchesArtifact(a, MANUFACTURABLE_RE));

  // Detalle de la parte manufacturable: proceso + tolerancias (D-103, honesto sobre lo que hay).
  const tolerances = fidelity?.process_tolerances ?? {};
  const tolBits = Object.entries(tolerances).map(([k, v]) => `${k}: ${String(v)}`);
  const dfmBits = fidelity?.dfm_applied ?? [];
  const detailBits: string[] = [];
  if (dfmBits.length > 0) detailBits.push(`proceso: ${dfmBits.join(" · ")}`);
  if (tolBits.length > 0) detailBits.push(`tolerancias: ${tolBits.join(" · ")}`);

  return [
    { label: "Parámetros verificados", present: paramsPresent },
    { label: "Geometría de análisis", present: analysisPresent },
    {
      label: "Geometría manufacturable",
      present: manufacturablePresent,
      detail: detailBits.length > 0 ? detailBits.join(" — ") : undefined,
    },
    { label: "Relación de fidelidad", present: fidelity != null },
  ];
}

/** Tooltip de degradación por representación no soportada (copy EXACTO del UI-SPEC). */
function degradationTooltip(rep: string): string {
  return `Este backend no declara la representación ${rep.toUpperCase()}. El round-trip continúa con las representaciones que sí soporta.`;
}

export function OutputContractPanel({ invocation }: OutputContractPanelProps) {
  const parts = contractParts(invocation);
  const presentCount = parts.filter((p) => p.present).length;
  const total = parts.length;
  const complete = invocation.status === "ok" && presentCount === total;
  const retained = invocation.status === "retained";
  const degraded = (invocation.degraded ?? []).filter((r) => typeof r === "string" && r.length > 0);

  // Lista de lo no entregado para el copy de retención (razón estructurada o partes faltantes).
  const missingLabels = parts.filter((p) => !p.present).map((p) => p.label);
  const retainedList =
    invocation.reason && String(invocation.reason).trim().length > 0
      ? String(invocation.reason)
      : missingLabels.length > 0
        ? missingLabels.join(", ")
        : "una parte del contrato";

  return (
    <div
      className="flex flex-col gap-4 rounded-lg p-6"
      style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h3 style={HEADING_STYLE}>Contrato de salida</h3>
        {complete ? (
          <span
            className="inline-flex items-center rounded-full whitespace-nowrap px-3 py-1"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: "var(--success)",
              background: "rgba(34,197,94,0.12)",
              border: "1px solid rgba(34,197,94,0.35)",
            }}
          >
            Contrato de salida completo — 4/4
          </span>
        ) : (
          <span
            className="inline-flex items-center rounded-full whitespace-nowrap px-3 py-1"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: "var(--ink-dim)",
              background: "var(--surface-3)",
              border: "1px solid rgba(255,255,255,0.06)",
            }}
          >
            {presentCount}/{total}
          </span>
        )}
      </div>

      {/* Retención honesta (D-103): banda error + razón; el paquete NO se ofrece (sin reintento). */}
      {retained ? (
        <div
          className="rounded-lg px-4 py-3"
          style={{
            background: "rgba(239,68,68,0.10)",
            border: "1px solid rgba(239,68,68,0.35)",
            color: "var(--error)",
            ...BODY_STYLE,
          }}
        >
          Paquete retenido — el backend no entregó: {retainedList}. No se presenta como entregable
          hasta completar el contrato.
        </div>
      ) : null}

      {/* Las 4 partes: check success si presente, dash si ausente. */}
      <div className="flex flex-col gap-2">
        {parts.map((part) => (
          <div
            key={part.label}
            className="flex flex-col gap-1 rounded-md px-3 py-2"
            style={{ background: "var(--surface-3)" }}
          >
            <div className="flex items-center gap-2">
              <span
                aria-hidden
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "12px",
                  color: part.present ? "var(--success)" : "var(--ink-dim)",
                }}
              >
                {part.present ? "✓" : "○"}
              </span>
              <span
                style={{
                  fontFamily: "var(--quasar-font-sans)",
                  fontSize: "14px",
                  color: part.present ? "var(--ink-primary)" : "var(--ink-muted)",
                }}
              >
                {part.label}
              </span>
              <span
                className="ml-auto"
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "12px",
                  color: part.present ? "var(--success)" : "var(--ink-dim)",
                }}
              >
                {part.present ? "presente" : "ausente"}
              </span>
            </div>
            {part.present && part.detail ? (
              <span
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "12px",
                  color: "var(--ink-muted)",
                  lineHeight: 1.5,
                }}
              >
                {part.detail}
              </span>
            ) : null}
          </div>
        ))}
      </div>

      {/* Degradación explícita (D-100): representaciones no soportadas — warning, sin bloquear. */}
      {degraded.length > 0 ? (
        <div className="flex flex-col gap-2">
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              textTransform: "uppercase",
              letterSpacing: "0.15em",
              color: "var(--ink-dim)",
            }}
          >
            Representaciones degradadas
          </span>
          <div className="flex flex-wrap gap-1.5">
            {degraded.map((rep) => (
              <span
                key={rep}
                title={degradationTooltip(rep)}
                className="inline-flex items-center rounded-full px-3 py-1"
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "12px",
                  color: "var(--warning)",
                  background: "rgba(245,158,11,0.12)",
                  border: "1px solid rgba(245,158,11,0.35)",
                }}
              >
                {rep.toUpperCase()} no disponible en este backend
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
