"use client";

// HitlCard (D-93) — confirmación HITL por CLASE DE CONSECUENCIA. Card inline
// (nunca modal bloqueante, UI-SPEC §5): --surface-2, borde --warning, heading
// "Confirmación requerida", tool en mono electric, hint en Body 14. La variante
// se deriva del nombre de la tool + el hint del backend:
//
//   destructivo         → botón de aprobación en --error
//   costoso (D-03)      → botón neutro
//   set_session_mode    → advertencia verbatim del tinte research — sólo el
//                         usuario la aprueba (D-92)
//   hf_eval             → presupuesto visible en mono con unidad "{n} evaluaciones"
//   propose_residual_spec → spec/código en bloque mono + badge "INERTE hasta gate
//                         + verificación" (--warning, D-91)
//   recommend_candidate → EXIGE veredicto aprobado visible (run_id + badge success)
//                         antes de habilitar "Recomendar candidato" (T-04-09-01/D-79)
//
// Seguridad: todo se renderiza como texto React escapado (T-04-09-02/03).

import { CheckCircle, XCircle, ShieldAlert } from "lucide-react";
import type { AgentVerdict } from "@/lib/agent-api";

type HitlVariant = "destructive" | "costly" | "research" | "budget" | "residual" | "recommend";

interface HitlCardProps {
  confirmId: string;
  tool: string;
  hint: string;
  status: "pending" | "approved" | "rejected";
  /** Veredictos por run_id — gating de recommend_candidate (D-79). */
  verdicts: Record<string, AgentVerdict>;
  onRespond: (approved: boolean) => void;
  compact?: boolean;
}

// Copy verbatim del Copywriting Contract (UI-SPEC).
const RESEARCH_WARNING =
  "Cambiar a modo research: los overrides quedan auditados y tiñen la procedencia de las corridas. ¿Continuar?";
const INERT_BADGE = "INERTE hasta gate + verificación";
const RESIDUAL_HINT = "Propuesta del agente — INERTE hasta pasar quality gate y verificación independiente";

function classify(tool: string, hint: string): HitlVariant {
  const t = tool.toLowerCase();
  const h = hint.toLowerCase();
  if (t.includes("session_mode") || t.includes("research")) return "research";
  if (t.includes("residual")) return "residual";
  if (t.includes("recommend")) return "recommend";
  if (t.includes("hf_eval") || t.includes("hf") || (t.includes("eval") && h.includes("evalua"))) return "budget";
  if (
    h.includes("destruct") ||
    h.includes("borra") ||
    h.includes("elimina") ||
    h.includes("delete") ||
    h.includes("sobrescrib")
  ) {
    return "destructive";
  }
  return "costly";
}

/** Extrae el número de presupuesto del hint para "{n} evaluaciones". */
function extractBudget(hint: string): string | null {
  const m = hint.match(/(\d[\d.,]*)/);
  return m ? `${m[1]} evaluaciones` : null;
}

/** Busca un run_id citado en el hint; si no, cualquier veredicto aprobado. */
function findApprovedVerdict(
  hint: string,
  verdicts: Record<string, AgentVerdict>,
): AgentVerdict | null {
  for (const runId of Object.keys(verdicts)) {
    if (hint.includes(runId) && verdicts[runId].approved) return verdicts[runId];
  }
  const anyApproved = Object.values(verdicts).find((v) => v.approved);
  return anyApproved ?? null;
}

function SuccessBadge({ text }: { text: string }) {
  return (
    <span
      className="inline-flex items-center rounded-full whitespace-nowrap"
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color: "var(--success)",
        background: "rgba(34,197,94,0.12)",
        border: "1px solid rgba(34,197,94,0.35)",
        padding: "3px 12px",
      }}
    >
      {text}
    </span>
  );
}

function WarningBadge({ text }: { text: string }) {
  return (
    <span
      className="inline-flex items-center rounded-full whitespace-nowrap"
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color: "var(--warning)",
        background: "rgba(245,158,11,0.12)",
        border: "1px solid rgba(245,158,11,0.35)",
        padding: "3px 12px",
      }}
    >
      {text}
    </span>
  );
}

export function HitlCard({ tool, hint, status, verdicts, onRespond, compact = false }: HitlCardProps) {
  const variant = classify(tool, hint);
  const resolved = status !== "pending";

  // ── Estado resuelto: colapsada con badge (patrón Aprobado/Rechazado). ──
  if (resolved) {
    const ok = status === "approved";
    return (
      <div
        style={{
          padding: "12px",
          borderRadius: "var(--radius-md)",
          background: "var(--surface-2)",
          border: "1px solid rgba(255,255,255,0.06)",
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        {ok ? (
          <CheckCircle size={14} style={{ color: "var(--success)" }} />
        ) : (
          <XCircle size={14} style={{ color: "var(--error)" }} />
        )}
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--electric)" }}>{tool}</span>
        <span style={{ flex: 1 }} />
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: ok ? "var(--success)" : "var(--error)" }}>
          {ok ? "Aprobado" : "Rechazado"}
        </span>
      </div>
    );
  }

  // Gating de recommend_candidate (D-79): sin veredicto aprobado, botón deshabilitado.
  const approvedVerdict = variant === "recommend" ? findApprovedVerdict(hint, verdicts) : null;
  const recommendBlocked = variant === "recommend" && !approvedVerdict;

  const budget = variant === "budget" ? extractBudget(hint) : null;
  const approveLabel = variant === "recommend" ? "Recomendar candidato" : "Aprobar";
  const approveIsError = variant === "destructive";
  const approveDisabled = recommendBlocked;

  return (
    <div
      style={{
        borderRadius: "var(--radius-lg)",
        background: "var(--surface-2)",
        border: "1px solid color-mix(in oklch, var(--warning) 45%, transparent)",
        padding: compact ? "12px 14px" : "14px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <ShieldAlert size={16} style={{ color: "var(--warning)", flexShrink: 0, marginTop: 1 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "16px",
              fontWeight: 600,
              lineHeight: 1.15,
              color: "var(--ink-primary)",
            }}
          >
            Confirmación requerida
          </div>
          <div style={{ marginTop: 4, display: "flex", flexDirection: "column", gap: 8 }}>
            <div
              style={{
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "14px",
                lineHeight: 1.5,
                color: "var(--ink-muted)",
              }}
            >
              <span style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--electric)" }}>{tool}</span>
              {" — "}
              {/* Cambio a research: advertencia verbatim del tinte (D-92). */}
              {variant === "research" ? RESEARCH_WARNING : hint}
            </div>

            {/* Presupuesto HF visible en mono con unidad (D-93). */}
            {budget ? (
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "11px",
                    textTransform: "uppercase",
                    letterSpacing: "0.12em",
                    color: "var(--ink-dim)",
                  }}
                >
                  Presupuesto
                </span>
                <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "14px", color: "var(--ink-primary)" }}>
                  {budget}
                </span>
              </div>
            ) : null}

            {/* ResidualSpec/código INERTE en bloque mono sobre --surface-3 (D-91). */}
            {variant === "residual" ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <WarningBadge text={INERT_BADGE} />
                <pre
                  style={{
                    margin: 0,
                    padding: "10px 12px",
                    borderRadius: "var(--radius-sm)",
                    background: "var(--surface-3)",
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "12px",
                    color: "var(--ink-muted)",
                    whiteSpace: "pre-wrap",
                    wordBreak: "break-word",
                  }}
                >
                  {hint}
                </pre>
                <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12px", color: "var(--ink-dim)", lineHeight: 1.5 }}>
                  {RESIDUAL_HINT}
                </span>
              </div>
            ) : null}

            {/* recommend_candidate: veredicto aprobado visible o razón del bloqueo (D-79). */}
            {variant === "recommend" ? (
              approvedVerdict ? (
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <SuccessBadge text="veredicto aprobado" />
                  <span
                    title={approvedVerdict.run_id}
                    style={{
                      fontFamily: "var(--quasar-font-mono)",
                      fontSize: "12px",
                      color: "var(--electric)",
                      borderBottom: "1px dashed color-mix(in oklch, var(--electric) 45%, transparent)",
                    }}
                  >
                    run {approvedVerdict.run_id}
                  </span>
                </div>
              ) : (
                <div style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12px", color: "var(--warning)", lineHeight: 1.5 }}>
                  Requiere un veredicto aprobado del verificador antes de recomendar el candidato.
                </div>
              )
            ) : null}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8 }}>
        <button
          onClick={() => !approveDisabled && onRespond(true)}
          disabled={approveDisabled}
          className="hitl-focusable"
          style={{
            flex: 1,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            padding: "9px 12px",
            borderRadius: "var(--radius-md)",
            border: "none",
            cursor: approveDisabled ? "not-allowed" : "pointer",
            opacity: approveDisabled ? 0.4 : 1,
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            fontWeight: 600,
            color: approveIsError ? "#fff" : "#0A0E14",
            background: approveIsError ? "var(--error)" : "var(--electric)",
            boxShadow: approveIsError ? "none" : "var(--glow-electric)",
          }}
        >
          <CheckCircle size={15} /> {approveLabel}
        </button>
        <button
          onClick={() => onRespond(false)}
          className="hitl-focusable"
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            padding: "9px 14px",
            borderRadius: "var(--radius-md)",
            cursor: "pointer",
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            fontWeight: 600,
            color: "var(--error)",
            background: "transparent",
            border: "1px solid color-mix(in oklch, var(--error) 40%, transparent)",
          }}
        >
          <XCircle size={15} /> Rechazar
        </button>
      </div>
    </div>
  );
}

export default HitlCard;
