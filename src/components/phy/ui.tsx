"use client";

// Kit ÚNICO de la superficie Phy (08-11, UI-SPEC §Design System): ningún
// componente nuevo re-inventa tarjeta, aviso, badge ni barra. Movido desde
// `components/phycc/ui.tsx` (re-export temporal retirado en 08-16).
//
// Primitivas visuales compartidas por las vistas de modelos Phy, el selector, el
// riel de etapas y el reporte in-page. Extraídas de la vista legacy de Phy-CC al añadir
// PhyccReport (todo 05-09) para que todas usen EXACTAMENTE los mismos tokens de
// marca — cero hex hardcodeados (RQ-G-5).
//
// `Panel`, `Notice` y `ProgressBar` se extrajeron al integrar Phy-RP: su vista
// apilaba secciones desnudas (sin la tarjeta que Phy-CC daba a cada bloque) y
// repetía el mismo `rgba(...)` de aviso en cinco sitios. Toda vista de modelo Phy
// nueva debe componerse con estas primitivas en vez de re-inventar el contenedor.
// `StatusPill` (duplicado de `Badge` a 11px que vivía en el selector) se eliminó:
// todo estado se pinta con `Badge`.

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

/**
 * Tarjeta de sección — el contenedor que da jerarquía a cada bloque de una vista
 * de modelo Phy. Sin esto las secciones flotan planas sobre el fondo y la página
 * se lee como un volcado continuo en vez de como pasos separados.
 */
export function Panel({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col gap-4 rounded-lg p-6 ${className}`}
      style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      {children}
    </div>
  );
}

/** Cabecera de un Panel: título + insignias/metadatos a su derecha. */
export function PanelHeader({
  title,
  children,
}: {
  title: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 flex-wrap">
      <SectionTitle>{title}</SectionTitle>
      {children}
    </div>
  );
}

/**
 * Aviso con tono. Reemplaza el `rgba(...)` repetido a mano en cada banner: la
 * honestidad (degradaciones, procedencia del gas, warnings de la traza) aparece
 * muchas veces y debe verse SIEMPRE igual.
 */
export function Notice({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone: "warn" | "err" | "info";
}) {
  const palette = {
    warn: { color: "var(--warning)", bg: "rgba(245,158,11,0.08)", border: "rgba(245,158,11,0.35)" },
    err: { color: "var(--error)", bg: "rgba(239,68,68,0.10)", border: "rgba(239,68,68,0.35)" },
    info: { color: "var(--ink-muted)", bg: "var(--surface-0)", border: "rgba(255,255,255,0.08)" },
  }[tone];
  return (
    <div
      className="rounded-lg px-4 py-3"
      style={{
        background: palette.bg,
        border: `1px solid ${palette.border}`,
        color: palette.color,
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        lineHeight: 1.6,
        whiteSpace: "pre-wrap",
      }}
    >
      {children}
    </div>
  );
}

/**
 * Barra de progreso 0–1. El ancho mínimo evita que una corrida recién lanzada
 * parezca congelada en cero.
 *
 * Excepción de espaciado DECLARADA (recomendación 3 del Checker Sign-Off del
 * 08-UI-SPEC): la barra se queda a 6px (1.5 en la escala de Tailwind, no múltiplo de 4) porque es la
 * primitiva verbatim que aparece en las capturas de las vistas legacy de Phy-CC/Phy-RP
 * contra las que 08-15 verifica la paridad visual exigida por D-134. La barra
 * de 4px del cockpit (05.1-UI-SPEC) es OTRO componente en OTRA superficie: los
 * dos valores quedan declarados en sus UI-SPEC respectivos. Normalizarla a 4/8px
 * es una tarea de una fase posterior al retiro de las vistas legacy (08-16), no
 * de esta: cambiar la clase o el alto aquí rompería la comparación de paridad.
 */
export function ProgressBar({ value }: { value: number }) {
  const frac = Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0;
  return (
    <div
      className="h-1.5 flex-1 overflow-hidden rounded-full"
      style={{ background: "var(--surface-3)" }}
    >
      <div
        className="h-full rounded-full transition-all"
        style={{ width: `${Math.max(frac * 100, 4)}%`, background: "var(--electric)" }}
      />
    </div>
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
