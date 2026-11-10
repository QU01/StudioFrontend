"use client";

// Primitivas de la vista «Sistemas» (fase 17, UI-SPEC §Design System, §Spacing, §Typography,
// §Color, §Estados). Se crean una sola vez aquí para que S1–S10 no repitan estilos.
//
// - `SYS_VARS`: variables con ámbito `--sys-*` [C-1]; se declaran en la raíz de `SystemsView`
//   y no se añaden a `globals.css`.
// - `TONES`: paleta de estado (texto, fondo de chip y énfasis). Nada de colores de gráficas aquí
//   (esos van como hex literales en cada gráfica Plotly).
// - El estado nunca va sólo con color: icono lucide con `aria-hidden` + etiqueta como texto real.
// - Ninguna primitiva lleva copy propio: las etiquetas llegan siempre desde `useT()`.

import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from "react";
import {
  Circle,
  CircleAlert,
  CircleCheck,
  CircleX,
  Contrast,
  LoaderCircle,
  X,
  type LucideIcon,
} from "lucide-react";
import type { NodeStatus } from "@/lib/systemsModel";

// ── Variables con ámbito [C-1] ───────────────────────────────────────────────

export const SYS_VARS = {
  "--sys-rail": "#0D1219",
  "--sys-divider": "#1F2834",
  "--sys-line": "#2A3442",
  "--sys-control-border": "#2C3746",
  "--sys-link": "#5CB4FF",
  "--sys-link-hover": "#9AD0FF",
  "--sys-on-electric": "#06101C",
} as CSSProperties;

// ── Paleta de estado (§Color) ────────────────────────────────────────────────

export type Tone = "success" | "warning" | "error" | "info" | "neutral" | "removed";

export const TONES: Record<
  Tone,
  { text: string; chipBg: string; emphasis?: { bg?: string; border?: string; text?: string; rowTint?: string } }
> = {
  success: { text: "#4ADE80", chipBg: "rgba(34,197,94,0.14)" },
  warning: {
    text: "#FBBF24",
    chipBg: "rgba(245,158,11,0.14)",
    emphasis: { bg: "rgba(245,158,11,0.10)", border: "rgba(245,158,11,0.35)", text: "#FDE68A" },
  },
  error: {
    text: "#F87171",
    chipBg: "rgba(239,68,68,0.14)",
    emphasis: { bg: "rgba(239,68,68,0.12)", border: "rgba(239,68,68,0.5)", rowTint: "rgba(239,68,68,0.06)" },
  },
  info: { text: "#5CB4FF", chipBg: "rgba(58,160,255,0.16)" },
  neutral: { text: "#B0BEC5", chipBg: "rgba(120,144,156,0.16)", emphasis: { rowTint: "rgba(245,158,11,0.05)" } },
  removed: { text: "#CFD8DC", chipBg: "rgba(120,144,156,0.18)" },
};

/** Icono y tono de los cinco estados del árbol (§Estados y glifos). */
export const NODE_STATUS_VISUAL: Record<NodeStatus, { icon: LucideIcon; tone: Tone }> = {
  bloqueado: { icon: CircleX, tone: "error" },
  fuera_tol: { icon: CircleAlert, tone: "warning" },
  en_curso: { icon: Contrast, tone: "info" },
  verificado: { icon: CircleCheck, tone: "success" },
  sin_evidencia: { icon: Circle, tone: "neutral" },
};

/** Anillo de foco del contrato: 2 px `--ring` (#3AA0FF) desplazado 2 px. */
export const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]";

// ── Botón ────────────────────────────────────────────────────────────────────

export type SysButtonVariant = "primary" | "secondary" | "danger-outline" | "ghost";

type SysButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: SysButtonVariant;
  size?: "page" | "compact";
  icon?: LucideIcon;
  loading?: boolean;
};

const BUTTON_VARIANTS: Record<SysButtonVariant, CSSProperties> = {
  primary: { background: "var(--electric)", color: "var(--sys-on-electric)", border: "1px solid var(--electric)" },
  secondary: {
    background: "var(--surface-3)",
    color: "var(--ink-primary)",
    border: "1px solid var(--sys-control-border)",
  },
  "danger-outline": { background: "transparent", color: "#F87171", border: "1px solid var(--error)" },
  ghost: { background: "transparent", color: "var(--sys-link)", border: "1px solid transparent" },
};

/**
 * Botón de la vista: alturas 44 (página) y 36 (compacto), radio 12, 14/600. Un solo `primary`
 * (electric) por contexto. Con `loading` se deshabilita y gira `LoaderCircle`.
 */
export function SysButton({
  variant = "secondary",
  size = "page",
  icon: Icon,
  loading = false,
  disabled,
  className,
  style,
  children,
  type = "button",
  ...rest
}: SysButtonProps) {
  const off = disabled || loading;
  return (
    <button
      type={type}
      disabled={off}
      aria-busy={loading || undefined}
      className={`inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-colors ${FOCUS_RING} ${className ?? ""}`}
      style={{
        ...BUTTON_VARIANTS[variant],
        minHeight: size === "page" ? 44 : 36,
        padding: size === "page" ? "0 16px" : "0 12px",
        gap: 8,
        borderRadius: 12,
        fontFamily: "var(--quasar-font-sans)",
        fontSize: 14,
        fontWeight: 600,
        lineHeight: 1.5,
        cursor: off ? "not-allowed" : "pointer",
        opacity: off && !loading ? 0.5 : 1,
        ...style,
      }}
      {...rest}
    >
      {loading ? (
        <LoaderCircle size={16} strokeWidth={1.5} className="animate-spin" aria-hidden />
      ) : Icon ? (
        <Icon size={16} strokeWidth={1.5} aria-hidden />
      ) : null}
      {children}
    </button>
  );
}

// ── Estado: glifo y chip ─────────────────────────────────────────────────────

type GlyphSpec = { kind: NodeStatus } | { tone: Tone; icon: LucideIcon; spin?: boolean };

function resolveGlyph(spec: GlyphSpec): { icon: LucideIcon; tone: Tone; spin: boolean } {
  if ("kind" in spec) return { ...NODE_STATUS_VISUAL[spec.kind], spin: false };
  return { icon: spec.icon, tone: spec.tone, spin: spec.spin === true };
}

/** Sólo el icono del estado (p. ej. en el árbol, junto a una etiqueta visible o `sr-only`). */
export function StatusGlyph(props: GlyphSpec & { size?: number }) {
  const { icon: Icon, tone, spin } = resolveGlyph(props);
  // En el árbol el neutral usa el icono `--ink-dim` (#78909C), según §Color.
  const color = tone === "neutral" && "kind" in props ? "#78909C" : TONES[tone].text;
  return (
    <Icon
      size={props.size ?? 16}
      strokeWidth={1.5}
      color={color}
      className={spin ? "animate-spin" : undefined}
      aria-hidden
      style={{ flexShrink: 0 }}
    />
  );
}

/**
 * Chip de estado de 24 px (radio 9999, 12/600): icono 14 con `aria-hidden` y la etiqueta como texto
 * real. Para los estados del árbol pasa `kind`; para los demás vocabularios, `tone` e `icon`.
 */
export function StatusChip(props: GlyphSpec & { label: string; title?: string }) {
  const { icon: Icon, tone, spin } = resolveGlyph(props);
  const palette = TONES[tone];
  return (
    <span
      title={props.title}
      className="inline-flex items-center whitespace-nowrap"
      style={{
        height: 24,
        gap: 4,
        padding: "0 8px",
        borderRadius: 9999,
        background: palette.chipBg,
        color: palette.text,
        fontSize: 12,
        fontWeight: 600,
        lineHeight: 1.4,
      }}
    >
      <Icon size={14} strokeWidth={1.5} className={spin ? "animate-spin" : undefined} aria-hidden />
      <span>{props.label}</span>
    </span>
  );
}

// ── Tarjeta ──────────────────────────────────────────────────────────────────

/** Tarjeta de la vista: surface-1, borde surface-3, radio 16, padding 20. */
export function SysCard({
  children,
  padding = 20,
  borderColor,
  style,
}: {
  children: ReactNode;
  padding?: number | string;
  borderColor?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      style={{
        background: "var(--surface-1)",
        border: `1px solid ${borderColor ?? "var(--surface-3)"}`,
        borderRadius: 16,
        padding,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

// ── Chip de filtro ───────────────────────────────────────────────────────────

/** «Filtrado: …» / «Resaltado: …» con el acento info; `onClear` añade la × con su etiqueta. */
export function FilterChip({
  label,
  onClear,
  clearLabel,
}: {
  label: string;
  onClear?: () => void;
  clearLabel?: string;
}) {
  const palette = TONES.info;
  return (
    <span
      className="inline-flex items-center whitespace-nowrap"
      style={{
        height: 24,
        gap: 4,
        padding: onClear ? "0 4px 0 8px" : "0 8px",
        borderRadius: 9999,
        background: palette.chipBg,
        color: palette.text,
        fontSize: 12,
        fontWeight: 600,
        lineHeight: 1.4,
      }}
    >
      <span>{label}</span>
      {onClear ? (
        <button
          type="button"
          onClick={onClear}
          aria-label={clearLabel}
          title={clearLabel}
          className={`inline-flex items-center justify-center ${FOCUS_RING}`}
          style={{
            width: 16,
            height: 16,
            borderRadius: 9999,
            background: "transparent",
            border: "none",
            color: palette.text,
            cursor: "pointer",
            padding: 0,
          }}
        >
          <X size={14} strokeWidth={1.5} aria-hidden />
        </button>
      ) : null}
    </span>
  );
}
