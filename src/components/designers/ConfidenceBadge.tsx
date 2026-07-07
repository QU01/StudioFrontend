"use client";

// ConfidenceBadge (Fase 3, D-75/UX-3) — badge de CONFIANZA calibrada que pone la
// incertidumbre AL FRENTE (no enterrada). Compone tokens de marca (no hay tokens
// badge predefinidos), reusando el lenguaje visual de DeterminismBadge (D-44):
// pill mono, fondo/borde translúcido del color semántico, texto del color.
//
//   recommended     → --success   (verde: elegible + verificado)
//   out-of-envelope → --warning    (ámbar: fuera del envelope de calibración)
//   no-se           → --warning    (ámbar: retenido de "recomendado" con razón)
//   verify-fail     → --error       (rojo: la verificación independiente falló)
//   research        → --electric    (azul: linaje research, no producción)
//
// HONESTIDAD (UX-3): la `reason` SIEMPRE se muestra si existe — el "No sé" nunca
// es silencioso (Pitfall 4). Solo texto React escapado (T-02-34, cero HTML crudo).

export type ConfidenceKind =
  | "recommended"
  | "no-se"
  | "research"
  | "out-of-envelope"
  | "verify-fail";

interface ConfidenceBadgeProps {
  kind: ConfidenceKind;
  reason?: string;
  compact?: boolean;
}

// Color semántico + copy por defecto de cada kind (tokens de marca, sin hardcode).
const KIND: Record<
  ConfidenceKind,
  { color: string; rgb: string; label: string }
> = {
  recommended: { color: "var(--success)", rgb: "34,197,94", label: "recomendado" },
  "out-of-envelope": {
    color: "var(--warning)",
    rgb: "245,158,11",
    label: "fuera de confianza",
  },
  "no-se": { color: "var(--warning)", rgb: "245,158,11", label: "No sé" },
  "verify-fail": {
    color: "var(--error)",
    rgb: "239,68,68",
    label: "verificación falló",
  },
  research: { color: "var(--electric)", rgb: "58,160,255", label: "research" },
};

export function ConfidenceBadge({ kind, reason, compact = false }: ConfidenceBadgeProps) {
  const { color, rgb, label } = KIND[kind];
  // El texto compone label + razón: "No sé — frente agotado" (incertidumbre al frente).
  const text = reason ? `${label} — ${reason}` : label;

  return (
    <span
      className="inline-flex items-center rounded-full whitespace-nowrap"
      title={reason || undefined}
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color,
        background: `rgba(${rgb},0.12)`,
        border: `1px solid rgba(${rgb},0.35)`,
        padding: compact ? "1px 8px" : "3px 12px",
      }}
    >
      {text}
    </span>
  );
}
