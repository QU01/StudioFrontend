"use client";

// ConstraintRow (02-UI-SPEC §Screen 2). Una restricción SIEMPRE graduada
// (convención backend g<=0 ⇔ factible): nombre + descripción con dirección/umbral
// en texto + unidad opcional (mono). Tipografía por tokens, sin px inline.

import { Trash2 } from "lucide-react";
import type { ConstraintSpec } from "@/lib/domainModels";

interface ConstraintRowProps {
  constraint: ConstraintSpec;
  onChange: (next: ConstraintSpec) => void;
  onRemove: () => void;
}

const inputStyle: React.CSSProperties = {
  background: "var(--surface-3)",
  border: "1px solid var(--border)",
  color: "var(--ink-primary)",
  fontFamily: "var(--quasar-font-sans)",
};

export function ConstraintRow({ constraint, onChange, onRemove }: ConstraintRowProps) {
  return (
    <div
      className="flex items-start gap-2 rounded-lg p-3"
      style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
    >
      <div className="flex-1 min-w-0 flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <input
            value={constraint.nombre}
            onChange={(e) => onChange({ ...constraint, nombre: e.target.value })}
            placeholder="nombre"
            className="flex-1 min-w-0 rounded px-2 py-1 text-[length:var(--text-sm)] focus:outline-none"
            style={{ ...inputStyle, fontFamily: "var(--quasar-font-mono)" }}
          />
          <input
            value={constraint.unidad ?? ""}
            onChange={(e) =>
              onChange({ ...constraint, unidad: e.target.value || null })
            }
            placeholder="unidad"
            className="w-24 rounded px-2 py-1 text-[length:var(--text-xs)] focus:outline-none"
            style={{
              ...inputStyle,
              fontFamily: "var(--quasar-font-mono)",
              color: "var(--ink-muted)",
            }}
          />
        </div>
        <input
          value={constraint.descripcion ?? ""}
          onChange={(e) => onChange({ ...constraint, descripcion: e.target.value })}
          placeholder="dirección y umbral, p. ej. 'margen de bombeo ≥ 10%' (g ≤ 0 ⇔ factible)"
          className="w-full rounded px-2 py-1 text-[length:var(--text-sm)] focus:outline-none"
          style={{ ...inputStyle, color: "var(--ink-muted)" }}
        />
      </div>
      <button
        type="button"
        onClick={onRemove}
        aria-label="Eliminar restricción"
        className="mt-1 shrink-0 rounded p-1 transition-colors"
        style={{ color: "var(--ink-dim)" }}
      >
        <Trash2 size={14} />
      </button>
    </div>
  );
}
