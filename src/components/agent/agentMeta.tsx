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

// Paleta para los agentes SIN color propio (fase 16: 22 tipos de sub-agente que llegan por
// la topología). Tonos fríos y cálidos de contraste suficiente sobre las superficies oscuras,
// sin magenta (vetado por el manual de marca) ni el electric de QUO. El color de cada agente
// se elige por hash de su id: estable entre recargas y entre chats.
const DYNAMIC_PALETTE: ReadonlyArray<{ color: string; ink: string }> = [
  { color: "#4FD1A5", ink: "#6FE0B8" },
  { color: "#F2B84B", ink: "#F5C76E" },
  { color: "#8F9BFF", ink: "#A7B0FF" },
  { color: "#5FD3F3", ink: "#7EDCF6" },
  { color: "#F08A5D", ink: "#F4A07A" },
  { color: "#A3D65C", ink: "#B6E07A" },
  { color: "#C59BFF", ink: "#D2B2FF" },
  { color: "#5CB8B2", ink: "#7ACAC5" },
  { color: "#E8C35A", ink: "#EED07A" },
  { color: "#7FA8F5", ink: "#9BBCF8" },
];

function hashName(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Colores de un agente: los de la casa si los tiene; si no, uno estable de la paleta. */
function colorsOf(name: string): { color: string; ink: string } {
  return COLORS[name] ?? DYNAMIC_PALETTE[hashName(name) % DYNAMIC_PALETTE.length];
}

/** Id técnico → nombre legible: `requirements_engineer` → «Requirements Engineer». */
export function humanizeAgentName(name: string): string {
  const limpio = name.replace(/^se[_-]/i, "SE ").replace(/[_-]+/g, " ").trim();
  return limpio
    .split(/\s+/)
    .map((w) => (w.length <= 3 && w === w.toUpperCase() ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

/** Metadatos de un agente; uno sin entrada en el diccionario usa su id legible y un color estable. */
export function agentMeta(name: string, t: Translate): AgentMeta {
  if (isUserAgent(name)) {
    return { label: t("shell.agents.you"), role: "", description: "", color: "#9AA6B4", ink: "#9AA6B4" };
  }
  const c = COLORS[name];
  if (!c) {
    return {
      label: humanizeAgentName(name),
      role: name === "subagent" ? t("shell.agents.unknownRole") : t("shell.agents.subagentRole"),
      description: "",
      ...colorsOf(name),
    };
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
  return isUserAgent(name) ? "#9AA6B4" : colorsOf(name).color;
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
