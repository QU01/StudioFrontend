"use client";

// Primitivas visuales compartidas por la vista Phy-CC y el reporte in-page.
// Extraídas de PhyccView al añadir PhyccReport (todo 05-09) para que ambos usen
// EXACTAMENTE los mismos tokens de marca — cero hex hardcodeados (RQ-G-5).

export const labelStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "11px",
  textTransform: "uppercase",
  letterSpacing: "0.12em",
  color: "var(--ink-dim)",
};

export const monoStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  color: "var(--ink-muted)",
};

export const inputStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  color: "var(--ink-primary)",
  background: "var(--surface-0)",
  border: "1px solid rgba(255,255,255,0.10)",
  borderRadius: "8px",
  padding: "8px 10px",
  width: "100%",
};

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2
      style={{
        fontFamily: "var(--quasar-font-display)",
        fontSize: "18px",
        fontWeight: 600,
        color: "var(--ink-primary)",
      }}
    >
      {children}
    </h2>
  );
}

export function Badge({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone: "ok" | "warn" | "err" | "dim";
}) {
  const palette = {
    ok: { color: "var(--success)", bg: "rgba(34,197,94,0.12)", border: "rgba(34,197,94,0.35)" },
    warn: { color: "var(--warning)", bg: "rgba(245,158,11,0.12)", border: "rgba(245,158,11,0.35)" },
    err: { color: "var(--error)", bg: "rgba(239,68,68,0.12)", border: "rgba(239,68,68,0.35)" },
    dim: { color: "var(--ink-muted)", bg: "var(--surface-2)", border: "rgba(255,255,255,0.10)" },
  }[tone];
  return (
    <span
      className="inline-flex items-center rounded-full px-3 py-1"
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color: palette.color,
        background: palette.bg,
        border: `1px solid ${palette.border}`,
      }}
    >
      {children}
    </span>
  );
}
