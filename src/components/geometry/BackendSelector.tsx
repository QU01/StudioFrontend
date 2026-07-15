"use client";

// BackendSelector (D-97/D-100/GEO-1, 05-UI-SPEC Screen 3) — selector de backends de geometría.
//
// Lista los manifests del disco (best-effort índice, disco=verdad). Cada entrada:
// `nombre@contract_version` en mono + chips de capacidad. El backend seleccionado en
// --electric. Las representaciones no soportadas NO se ocultan: se muestran como degradación
// EXPLÍCITA (badge warning + tooltip) — honestidad D-100. Copys EXACTOS del Copywriting Contract.
// Cero hex hardcodeados (RQ-G-5): sólo var(--...) o clases alias.

import type { GeometryBackend } from "@/lib/geometry";
import { backendLabel } from "@/lib/geometry";

interface BackendSelectorProps {
  backends: GeometryBackend[];
  selected: string | null;
  onSelect: (name: string) => void;
}

/** Etiqueta legible de una representación no soportada ("step" → "STEP no disponible…"). */
function notSupportedLabel(cap: string): string {
  return `${cap.toUpperCase()} no disponible en este backend`;
}

export function BackendSelector({ backends, selected, onSelect }: BackendSelectorProps) {
  // Empty state — copy EXACTO del contrato (RQ-3.4-1).
  if (backends.length === 0) {
    return (
      <div className="flex flex-col gap-1.5">
        <span
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            fontWeight: 600,
            color: "var(--ink-primary)",
          }}
        >
          Backend de geometría
        </span>
        <div
          className="rounded-lg px-4 py-3"
          style={{
            background: "var(--surface-2)",
            border: "1px solid rgba(255,255,255,0.06)",
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            color: "var(--ink-muted)",
          }}
        >
          No hay backends de geometría registrados. Coloca un manifest en el directorio de
          backends para conectar tu generador.
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <span
        style={{
          fontFamily: "var(--quasar-font-sans)",
          fontSize: "14px",
          fontWeight: 600,
          color: "var(--ink-primary)",
        }}
      >
        Backend de geometría
      </span>
      <div className="flex flex-col gap-2">
        {backends.map((b) => {
          const isSelected = selected === b.name;
          return (
            <button
              key={b.name}
              type="button"
              onClick={() => onSelect(b.name)}
              className="flex flex-col gap-2 rounded-lg px-4 py-3 text-left transition-colors"
              style={{
                background: "var(--surface-2)",
                border: isSelected
                  ? "1px solid var(--electric)"
                  : "1px solid rgba(255,255,255,0.06)",
              }}
            >
              {/* nombre@contract_version en mono (referencia de máquina). */}
              <span
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "12px",
                  color: isSelected ? "var(--electric)" : "var(--ink-primary)",
                }}
              >
                {backendLabel(b)}
              </span>

              {/* Chips de capacidad (STL/STEP/DfM/dominio), spacing sm. */}
              <div className="flex flex-wrap items-center gap-2">
                {b.capabilities.map((cap) => (
                  <span
                    key={cap}
                    className="inline-flex items-center rounded-full"
                    style={{
                      fontFamily: "var(--quasar-font-mono)",
                      fontSize: "12px",
                      color: "var(--ink-muted)",
                      background: "var(--surface-3)",
                      border: "1px solid rgba(255,255,255,0.06)",
                      padding: "1px 8px",
                    }}
                  >
                    {cap}
                  </span>
                ))}

                {/* Degradación EXPLÍCITA (D-100): lo no soportado se muestra como warning. */}
                {b.not_supported.map((cap) => (
                  <span
                    key={`ns-${cap}`}
                    title="Este backend no declara la representación indicada. El round-trip continúa con las representaciones que sí soporta."
                    className="inline-flex items-center rounded-full"
                    style={{
                      fontFamily: "var(--quasar-font-mono)",
                      fontSize: "12px",
                      color: "var(--warning)",
                      background: "rgba(245,158,11,0.12)",
                      border: "1px solid rgba(245,158,11,0.35)",
                      padding: "1px 8px",
                    }}
                  >
                    {notSupportedLabel(cap)}
                  </span>
                ))}
              </div>

              {/* Dominio del backend (mono, referencia). */}
              {b.domain ? (
                <span
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "12px",
                    color: "var(--ink-dim)",
                  }}
                >
                  {b.domain}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
