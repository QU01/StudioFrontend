"use client";

// StrategyPicker (02-UI-SPEC Screen 5, D-52) — elección LIBRE de estrategia de
// búsqueda. Radio group con los 3 labels EXACTOS del contrato. La opción
// seleccionada usa el acento eléctrico (accent use 5). Nada de glow a densidad
// de formulario. Colores solo vía variables CSS de marca.

import type { DesignStrategy } from "@/lib/designers";

interface StrategyPickerProps {
  value: DesignStrategy;
  onChange: (v: DesignStrategy) => void;
}

interface StrategyOption {
  value: DesignStrategy;
  label: string;
  helper: string;
}

// Labels EXACTOS del UI-SPEC — no reformular (checker gate).
const OPTIONS: StrategyOption[] = [
  {
    value: "nsga2",
    label: "NSGA-II (global)",
    helper: "Búsqueda multi-objetivo global sobre el surrogate.",
  },
  {
    value: "gradient",
    label: "Gradiente (L-BFGS + Lagrangiano aumentado)",
    helper: "Local y diferenciable — produce el Jacobiano ∂QoI/∂θ.",
  },
  {
    value: "chained",
    label: "Encadenado global → local",
    helper: "NSGA-II para explorar, luego refinamiento por gradiente.",
  },
];

export function StrategyPicker({ value, onChange }: StrategyPickerProps) {
  return (
    <div
      role="radiogroup"
      aria-label="Estrategia de búsqueda"
      className="flex flex-col gap-2"
    >
      {OPTIONS.map((opt) => {
        const selected = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(opt.value)}
            className="flex items-start gap-3 rounded-lg px-4 py-3 text-left transition-all"
            style={{
              background: selected ? "rgba(58,160,255,0.08)" : "var(--surface-3)",
              border: selected
                ? "1px solid var(--electric)"
                : "1px solid rgba(255,255,255,0.06)",
            }}
          >
            {/* Indicador radio */}
            <span
              className="mt-0.5 flex-shrink-0 rounded-full"
              style={{
                width: 14,
                height: 14,
                border: selected
                  ? "4px solid var(--electric)"
                  : "1.5px solid var(--ink-dim)",
                background: "var(--surface-0)",
              }}
            />
            <span className="flex flex-col gap-0.5 min-w-0">
              <span
                style={{
                  fontFamily: "var(--quasar-font-sans)",
                  fontSize: "14px",
                  fontWeight: 600,
                  color: selected ? "var(--ink-primary)" : "var(--ink-muted)",
                }}
              >
                {opt.label}
              </span>
              <span
                style={{
                  fontFamily: "var(--quasar-font-sans)",
                  fontSize: "13px",
                  color: "var(--ink-dim)",
                  lineHeight: 1.4,
                }}
              >
                {opt.helper}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
