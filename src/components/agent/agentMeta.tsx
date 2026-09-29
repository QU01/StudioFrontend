"use client";

import { useT, type Translate } from "@/lib/i18n";

// ── Identidad visual de cada agente (rediseño 2026-09-29) ──────────────────────────
// Un color por agente y un diamante como marca: el mismo diamante que llevan los ojos
// de la mascota. El color NUNCA va solo — siempre acompaña al nombre (E8): el diamante
// ayuda a escanear, el nombre es lo que se lee. Nombre, rol y descripción salen del
// diccionario (`shell.agents.*`); el id técnico del agente nunca se traduce.
//
// `color` pinta la marca (diamante, barras); `ink` es la variante con contraste
// suficiente para TEXTO sobre las superficies oscuras.

export interface AgentMeta {
  /** Nombre visible. */
  label: string;
  /** Rol corto ("coordinador", "sub-agente · investigación"…). */
  role: string;
  /** Qué hace, en una frase: lo que responde "¿para qué sirve este agente?". */
  description: string;
  color: string;
  ink: string;
}

const COLORS: Record<string, { color: string; ink: string }> = {
  quo: { color: "#3AA0FF", ink: "#69B9FF" },
  design_copilot: { color: "#5CC8E8", ink: "#5CC8E8" },
  researcher: { color: "#E86BD0", ink: "#E86BD0" },
  verification_agent: { color: "#C4CDD6", ink: "#C4CDD6" },
};

const USER_NAMES = new Set(["usuario", "user"]);

export function isUserAgent(name: string): boolean {
  return USER_NAMES.has(name);
}

/** Metadatos de un agente; uno desconocido cae a su propio nombre en gris neutro. */
export function agentMeta(name: string, t: Translate): AgentMeta {
  if (isUserAgent(name)) {
    return { label: t("shell.agents.you"), role: "", description: "", color: "#9AA6B4", ink: "#9AA6B4" };
  }
  const c = COLORS[name];
  if (!c) {
    return { label: name, role: t("shell.agents.unknownRole"), description: "", color: "#9AA6B4", ink: "#B0BEC5" };
  }
  return {
    label: t(`shell.agents.${name}.label`),
    role: t(`shell.agents.${name}.role`),
    description: t(`shell.agents.${name}.description`),
    ...c,
  };
}

/** Color de marca de un agente, sin textos (no necesita traductor). */
export function agentColor(name: string): string {
  return COLORS[name]?.color ?? "#9AA6B4";
}

/** Diamante de marca de un agente (o cualquier color). `outline` = sólo contorno. */
export function Diamond({
  color,
  size = 8,
  outline = false,
  pulse = false,
  facet = false,
}: {
  color: string;
  size?: number;
  outline?: boolean;
  pulse?: boolean;
  /** Brillo de faceta, como los ojos de la mascota. */
  facet?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 12 16"
      aria-hidden="true"
      className={pulse ? "animate-quo-pulse" : undefined}
      style={{ width: size, height: (size * 16) / 12, flexShrink: 0, overflow: "visible" }}
    >
      <polygon
        points="6,0 12,8 6,16 0,8"
        fill={outline ? "none" : color}
        stroke={outline ? color : "none"}
        strokeWidth={outline ? 1.4 : 0}
      />
      {facet && !outline && <polygon points="6,0 12,8 6,8" fill="#FFFFFF" fillOpacity={0.45} />}
    </svg>
  );
}

/** Nombre del agente con su diamante, en su color de texto. */
export function AgentTag({
  agent,
  size = 12.5,
  weight = 500,
}: {
  agent: string;
  size?: number;
  weight?: number;
}) {
  const t = useT();
  const m = agentMeta(agent, t);
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        fontFamily: "var(--quasar-font-sans)",
        fontSize: size,
        fontWeight: weight,
        color: m.ink,
        whiteSpace: "nowrap",
      }}
    >
      {!isUserAgent(agent) && <Diamond color={m.color} size={7} />}
      {m.label}
    </span>
  );
}
