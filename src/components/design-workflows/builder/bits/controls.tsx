"use client";

// Controles compartidos del workflow builder (Campañas de Diseño, F4 §4.3).
// Calcados del lenguaje visual de DesignRunConfigurator/DomainModelsView:
// chips toggle, segmentados min/max, switch pequeño, inputs numéricos mono y
// estilos base (input/select/outline). Color y tipografía SIEMPRE por tokens.

import type { CSSProperties, ReactNode } from "react";

// ── Estilos base (espejo de DomainModelsView / DesignRunConfigurator) ─────────

export const inputStyle: CSSProperties = {
  background: "var(--surface-3)",
  border: "1px solid var(--border)",
  color: "var(--ink-primary)",
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "var(--text-xs)",
};

export const selectStyle: CSSProperties = {
  background: "var(--surface-3)",
  border: "1px solid var(--surface-3)",
  color: "var(--ink-primary)",
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "var(--text-sm)",
};

export const outlineButtonStyle: CSSProperties = {
  background: "transparent",
  color: "var(--ink-muted)",
  border: "1px solid var(--surface-3)",
};

export const cardStyle: CSSProperties = {
  background: "var(--surface-2)",
  border: "1px solid rgba(255,255,255,0.06)",
};

/** Label eyebrow: mono 11px uppercase, tracking ancho, tinta dim. */
export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <span
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: 11,
        textTransform: "uppercase",
        letterSpacing: "0.12em",
        color: "var(--ink-dim)",
      }}
    >
      {children}
    </span>
  );
}

/** Chip toggleable (objetivos, restricciones, familias de surrogate…). */
export function ToggleChip({
  active,
  label,
  unit,
  disabled = false,
  onClick,
}: {
  active: boolean;
  label: string;
  unit?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-2 rounded-md px-3 py-1.5 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
      style={{
        background: active ? "rgba(58,160,255,0.1)" : "var(--surface-3)",
        border: active ? "1px solid var(--electric)" : "1px solid rgba(255,255,255,0.06)",
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "var(--text-xs)",
        color: active ? "var(--ink-primary)" : "var(--ink-muted)",
      }}
    >
      {label}
      {unit ? <span style={{ color: "var(--ink-dim)" }}>{unit}</span> : null}
    </button>
  );
}

/** Segmentado de dos (o más) opciones; el activo se pinta eléctrico sólido. */
export function SegmentedToggle<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div
      className="inline-flex rounded-md overflow-hidden"
      style={{ border: "1px solid var(--surface-3)" }}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className="px-3 py-1 transition-all"
          style={{
            background: value === o.value ? "var(--electric)" : "transparent",
            color: value === o.value ? "var(--surface-0)" : "var(--ink-muted)",
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "var(--text-xs)",
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Toggle min/max de dirección de objetivo (espejo del configurador). */
export function DirectionToggle({
  direction,
  onChange,
}: {
  direction: "min" | "max";
  onChange: (d: "min" | "max") => void;
}) {
  return (
    <SegmentedToggle
      value={direction}
      options={[
        { value: "min", label: "min" },
        { value: "max", label: "max" },
      ]}
      onChange={onChange}
    />
  );
}

/** Switch pequeño on/off (restricciones, convergencia…). */
export function SmallSwitch({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="relative inline-flex flex-shrink-0 rounded-full transition-colors"
      style={{
        width: 34,
        height: 20,
        background: checked ? "var(--electric)" : "var(--surface-3)",
        border: "1px solid rgba(255,255,255,0.1)",
      }}
    >
      <span
        className="absolute rounded-full transition-all"
        style={{
          width: 14,
          height: 14,
          top: 2,
          left: checked ? 16 : 2,
          background: checked ? "var(--surface-0)" : "var(--ink-dim)",
        }}
      />
    </button>
  );
}

/**
 * Input numérico opcional: vacío ⇒ `null` (campo heredado / sin fijar).
 * El placeholder comunica el valor heredado o el default.
 */
export function NumberField({
  value,
  placeholder,
  min,
  step,
  widthClass = "w-28",
  onChange,
}: {
  value: number | null;
  placeholder?: string;
  min?: number;
  step?: number | "any";
  widthClass?: string;
  onChange: (n: number | null) => void;
}) {
  return (
    <input
      type="number"
      min={min}
      step={step ?? "any"}
      value={value ?? ""}
      placeholder={placeholder}
      onChange={(ev) => {
        const raw = ev.target.value;
        if (raw === "") {
          onChange(null);
          return;
        }
        const n = Number(raw);
        onChange(Number.isNaN(n) ? null : n);
      }}
      className={`${widthClass} rounded-md px-2 py-1.5 outline-none`}
      style={inputStyle}
    />
  );
}
