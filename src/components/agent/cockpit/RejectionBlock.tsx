"use client";

// RejectionBlock (D-89/D-86) — contrato DURO de 3 partes para TODO rechazo del
// trust spine que el agente comunique. La honestidad del motor llega intacta a la
// conversación (RQ-G-3): jamás se oculta un "No sé".
//
//   (1) Motivo estructurado  → badge/label mono reusando el vocabulario y colores
//       de ConfidenceBadge (no inventar sinónimos): fuera de envelope · cobertura
//       baja · sin calibración cercana · "No sé — {razón}" verbatim.
//   (2) Explicación NL (14/400) citando el artefacto: run_id/gate_verdict/coverage
//       como enlaces mono (D-86 — cero números sin fuente).
//   (3) Siguiente paso propuesto (una línea accionable).
//
// Seguridad: todo se renderiza como texto React (escape por defecto, T-04-09-02);
// las citaciones se construyen de identificadores saneados, no de HTML del agente.

import { ConfidenceBadge, type ConfidenceKind } from "@/components/designers/ConfidenceBadge";
import { useT } from "@/lib/i18n";

export interface RejectionCitation {
  /** etiqueta corta: "run", "gate", "coverage". */
  label: string;
  /** valor citado (run_id, veredicto de gate, cobertura) — mono. */
  value: string;
}

export interface RejectionBlockProps {
  /** motivo estructurado verbatim (p.ej. "fuera de envelope", "cobertura baja"). */
  motivo?: string;
  /** si está presente, se muestra como "No sé — {razón}" verbatim (Pitfall 4). */
  noSeReason?: string;
  /** explicación en lenguaje natural del agente. */
  explanation?: string;
  /** citaciones de artefacto (D-86) — enlaces mono, cero números sin fuente. */
  citations?: RejectionCitation[];
  /** siguiente paso propuesto, una línea accionable. */
  nextStep?: string;
  compact?: boolean;
}

// Mapea el motivo estructurado al kind de ConfidenceBadge cuando aplica; los
// motivos sin kind directo (cobertura baja / sin calibración cercana) usan un
// pill --warning con el MISMO lenguaje visual del badge (tokens compartidos).
function motivoToKind(motivo: string): ConfidenceKind | null {
  const m = motivo.toLowerCase();
  if (m.includes("envelope") || m.includes("envolvente")) return "out-of-envelope";
  if (m.includes("verific")) return "verify-fail";
  if (m.includes("research")) return "research";
  return null;
}

function WarningPill({ text }: { text: string }) {
  // Mismo tratamiento que ConfidenceBadge --warning (rgb 245,158,11) — no sinónimo.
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

function Citation({ label, value }: RejectionCitation) {
  return (
    <span
      title={`${label}: ${value}`}
      style={{
        display: "inline-flex",
        alignItems: "baseline",
        gap: 4,
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color: "var(--electric)",
        borderBottom: "1px dashed color-mix(in oklch, var(--electric) 45%, transparent)",
      }}
    >
      <span style={{ color: "var(--ink-dim)", textTransform: "uppercase", letterSpacing: "0.08em" }}>
        {label}
      </span>
      {value}
    </span>
  );
}

export function RejectionBlock({
  motivo,
  noSeReason,
  explanation,
  citations,
  nextStep,
  compact = false,
}: RejectionBlockProps) {
  const t = useT();
  const kind = motivo ? motivoToKind(motivo) : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: compact ? 8 : 10 }}>
      {/* (1) Motivo estructurado — vocabulario/colores de ConfidenceBadge. */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {noSeReason ? (
          // "No sé — {razón}" verbatim (RQ-G-3, nunca silencioso).
          <ConfidenceBadge kind="no-se" reason={noSeReason} compact={compact} />
        ) : null}
        {motivo && !noSeReason ? (
          kind ? (
            <ConfidenceBadge kind={kind} reason={motivo} compact={compact} />
          ) : (
            <WarningPill text={motivo} />
          )
        ) : null}
      </div>

      {/* (2) Explicación NL + citaciones de artefacto (D-86). */}
      {explanation ? (
        <p
          style={{
            margin: 0,
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            fontWeight: 400,
            lineHeight: 1.5,
            color: "var(--ink-muted)",
          }}
        >
          {explanation}
        </p>
      ) : null}
      {citations && citations.length > 0 ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          {citations.map((c, i) => (
            <Citation key={`${c.label}-${i}`} label={c.label} value={c.value} />
          ))}
        </div>
      ) : null}

      {/* (3) Siguiente paso propuesto — una línea accionable. */}
      {nextStep ? (
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            gap: 6,
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            lineHeight: 1.5,
            color: "var(--ink-primary)",
          }}
        >
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "11px",
              textTransform: "uppercase",
              letterSpacing: "0.12em",
              color: "var(--ink-dim)",
              flexShrink: 0,
            }}
          >
            {t("cards.hitl.rejection.nextStep")}
          </span>
          <span>{nextStep}</span>
        </div>
      ) : null}
    </div>
  );
}

export default RejectionBlock;
