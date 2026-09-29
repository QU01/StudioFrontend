"use client";

// VerdictCard (D-79/D-87) — el veredicto del verification_agent renderizado como
// DATO TIPADO, jamás sólo prosa. Card --surface-2 con banda lateral de 3px
// (--success aprobado / --error bloqueado); label mono "Veredicto —
// verification_agent"; estado APROBADO/BLOQUEADO (16/600 en el color semántico);
// razones estructuradas; run_id como enlace mono (--electric, citación D-86).
// Si está bloqueado, la explicación se entrega con el contrato de 3 partes
// (RejectionBlock). Copys exactos del Copywriting Contract de la UI-SPEC.

import type { AgentVerdict } from "@/lib/agent-api";
import { useT } from "@/lib/i18n";
import { RejectionBlock, type RejectionCitation } from "./RejectionBlock";

interface VerdictCardProps {
  verdict: AgentVerdict;
  compact?: boolean;
}

function str(v: unknown): string | undefined {
  if (v == null) return undefined;
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return undefined;
}

/** Deriva las 3 partes del rechazo de las razones estructuradas del veredicto,
 *  de forma tolerante (los nombres de campo del backend pueden variar). */
function extractRejection(reasons: Array<Record<string, unknown>>, runId: string): {
  motivo?: string;
  noSeReason?: string;
  explanation?: string;
  nextStep?: string;
  citations: RejectionCitation[];
} {
  let motivo: string | undefined;
  let noSeReason: string | undefined;
  let explanation: string | undefined;
  let nextStep: string | undefined;
  const citations: RejectionCitation[] = [{ label: "run", value: runId }];

  for (const r of reasons) {
    motivo = motivo ?? str(r.motivo) ?? str(r.code) ?? str(r.reason) ?? str(r.regla);
    noSeReason = noSeReason ?? str(r.no_se_reason) ?? str(r.no_se) ?? str(r.no_sé);
    explanation = explanation ?? str(r.explanation) ?? str(r.explicacion) ?? str(r.mensaje) ?? str(r.message);
    nextStep = nextStep ?? str(r.next_step) ?? str(r.siguiente_paso) ?? str(r.next);
    const gate = str(r.gate_verdict);
    if (gate) citations.push({ label: "gate", value: gate });
    const cov = str(r.coverage) ?? str(r.cobertura);
    if (cov) citations.push({ label: "coverage", value: cov });
  }
  return { motivo, noSeReason, explanation, nextStep, citations };
}

export function VerdictCard({ verdict, compact = false }: VerdictCardProps) {
  const t = useT();
  const { run_id, approved, reasons } = verdict;
  const color = approved ? "var(--success)" : "var(--error)";
  const rejection = approved ? null : extractRejection(reasons ?? [], run_id);

  return (
    <div
      style={{
        display: "flex",
        borderRadius: "var(--radius-lg)",
        background: "var(--surface-2)",
        border: "1px solid rgba(255,255,255,0.06)",
        overflow: "hidden",
      }}
    >
      {/* Banda lateral de 3px semántica (aprobado/bloqueado). */}
      <div style={{ width: 3, flexShrink: 0, background: color }} aria-hidden />

      <div
        style={{
          flex: 1,
          minWidth: 0,
          padding: compact ? "12px 14px" : "14px 16px",
          display: "flex",
          flexDirection: "column",
          gap: compact ? 8 : 10,
        }}
      >
        {/* Label mono + estado semántico. */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "11px",
              textTransform: "uppercase",
              letterSpacing: "0.15em",
              color: "var(--ink-dim)",
            }}
          >
            {t("cards.hitl.verdict.label")}
          </span>
          <span
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "16px",
              fontWeight: 600,
              lineHeight: 1.15,
              color,
            }}
          >
            {approved ? t("cards.hitl.verdict.approved") : t("cards.hitl.verdict.blocked")}
          </span>
        </div>

        {/* Copy exacto del contrato + run_id como enlace mono (citación D-86). */}
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            gap: 6,
            flexWrap: "wrap",
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            lineHeight: 1.5,
            color: "var(--ink-primary)",
          }}
        >
          <span>{approved ? t("cards.hitl.verdict.approvedLine") : t("cards.hitl.verdict.blockedLine")}</span>
          <span
            title={run_id}
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: "var(--electric)",
              borderBottom: "1px dashed color-mix(in oklch, var(--electric) 45%, transparent)",
            }}
          >
            {run_id}
          </span>
        </div>

        {/* Razones estructuradas (siempre visibles, mono). */}
        {reasons && reasons.length > 0 ? (
          <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 4 }}>
            {reasons.map((r, i) => (
              <li
                key={i}
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "12px",
                  color: "var(--ink-muted)",
                  lineHeight: 1.5,
                }}
              >
                {Object.entries(r)
                  .map(([k, v]) => `${k}: ${str(v) ?? JSON.stringify(v)}`)
                  .join(" · ")}
              </li>
            ))}
          </ul>
        ) : null}

        {/* Si está bloqueado: contrato de 3 partes (motivo + NL + siguiente paso). */}
        {rejection ? (
          <div
            style={{
              marginTop: 2,
              paddingTop: 10,
              borderTop: "1px solid rgba(255,255,255,0.06)",
            }}
          >
            <RejectionBlock
              motivo={rejection.motivo ?? t("cards.hitl.verdict.blockedMotivo")}
              noSeReason={rejection.noSeReason}
              explanation={rejection.explanation}
              citations={rejection.citations}
              nextStep={rejection.nextStep}
              compact={compact}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default VerdictCard;
