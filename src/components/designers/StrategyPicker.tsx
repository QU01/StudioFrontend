"use client";

// StrategyPicker (02-UI-SPEC Screen 5, D-52; 08-UI-SPEC §S4.1, D-138/D-141) —
// elección LIBRE de estrategia de búsqueda. Radio group con los labels EXACTOS
// del contrato: las 3 opciones originales más las 2 de phycore (motor de la
// familia Phy), añadidas AL FINAL sin tocar las existentes. La opción
// seleccionada usa el acento eléctrico (accent use 5). Nada de glow a densidad
// de formulario. Colores solo vía variables CSS de marca.
//
// Honestidad de coste antes de gastar (F7b): cuando la elegida es phycore, una
// fila mono declara el coste medido. `phycore_psl` requiere torch: el frontend
// NO lo asume — el contenedor consulta al backend y pasa `pslAvailable`; sin
// torch la opción se ve deshabilitada con el helper exacto del UI-SPEC (el
// backend la rechaza igualmente con la misma frase, T-08-95).

import type { DesignStrategy } from "@/lib/designers";

interface StrategyPickerProps {
  value: DesignStrategy;
  onChange: (v: DesignStrategy) => void;
  /** Disponibilidad de torch para PSL, según el backend. Por defecto se asume sí. */
  pslAvailable?: boolean;
}

interface StrategyOption {
  value: DesignStrategy;
  label: string;
  helper: string;
  /** Badge a la derecha del label (sólo psl: "investigación"). */
  badge?: string;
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
  {
    value: "phycore_nsga2",
    label: "phycore NSGA-II (motor de la familia Phy)",
    helper:
      "La misma búsqueda que usan los modelos Phy. Determinista con semilla; paridad bit a bit verificada contra Phy-HX.",
  },
  {
    value: "phycore_psl",
    label: "phycore PSL (investigación)",
    helper:
      "Búsqueda neuronal del conjunto de Pareto. Requiere torch y es más lenta: medido ≈ 60,9 s frente a ≈ 7,0 s del método actual en Phy-HX.",
    badge: "investigación",
  },
];

/** Helper exacto del UI-SPEC cuando torch no está (misma frase que el backend). */
const PSL_NEEDS_TORCH = "Instala torch para habilitar la búsqueda PSL";

/** Coste declarado de la estrategia phycore elegida (08-UI-SPEC §S4.1, fila mono). */
const PHYCORE_COST: Partial<Record<DesignStrategy, string>> = {
  phycore_nsga2: "medido: paridad bit a bit con Phy-HX; coste equivalente al NSGA-II del motor",
  phycore_psl: "medido: ≈ 60,9 s frente a ≈ 7,0 s del método actual en Phy-HX",
};

export function StrategyPicker({ value, onChange, pslAvailable = true }: StrategyPickerProps) {
  const costNote = value.startsWith("phycore") ? PHYCORE_COST[value] : undefined;

  return (
    <div className="flex flex-col gap-2">
      <div
        role="radiogroup"
        aria-label="Estrategia de búsqueda"
        className="flex flex-col gap-2"
      >
        {OPTIONS.map((opt) => {
          const selected = value === opt.value;
          const disabled = opt.value === "phycore_psl" && !pslAvailable;
          const helper = disabled ? PSL_NEEDS_TORCH : opt.helper;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-disabled={disabled || undefined}
              disabled={disabled}
              onClick={() => {
                if (!disabled) onChange(opt.value);
              }}
              className="flex items-start gap-3 rounded-lg px-4 py-3 text-left transition-all"
              style={{
                background: selected ? "rgba(58,160,255,0.08)" : "var(--surface-3)",
                border: selected
                  ? "1px solid var(--electric)"
                  : "1px solid rgba(255,255,255,0.06)",
                opacity: disabled ? 0.55 : 1,
                cursor: disabled ? "not-allowed" : "pointer",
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
                <span className="inline-flex items-center gap-2 flex-wrap">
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
                  {opt.badge ? (
                    <span
                      className="inline-flex items-center rounded-full px-2 py-0.5"
                      style={{
                        fontFamily: "var(--quasar-font-mono)",
                        fontSize: "11px",
                        color: "var(--warning)",
                        background: "color-mix(in srgb, var(--warning) 12%, var(--surface-3))",
                        border: "1px solid color-mix(in srgb, var(--warning) 35%, transparent)",
                      }}
                    >
                      {opt.badge}
                    </span>
                  ) : null}
                </span>
                <span
                  style={{
                    fontFamily: "var(--quasar-font-sans)",
                    fontSize: "13px",
                    color: "var(--ink-dim)",
                    lineHeight: 1.4,
                  }}
                >
                  {helper}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Coste declarado de la estrategia elegida — sólo para phycore (F7b). */}
      {costNote ? (
        <span
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            color: "var(--ink-dim)",
          }}
        >
          {costNote}
        </span>
      ) : null}
    </div>
  );
}
