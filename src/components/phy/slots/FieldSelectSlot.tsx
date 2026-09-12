"use client";

// FieldSelectSlot (08-12, UI-SPEC §S2.2 `field_select`) — select mono del campo
// a pintar (Mach/p/T/v/ρ en Phy-RP) con su unidad. Vive donde el schema lo
// marque (`stage: "result"`): el contenedor decide dónde montarlo. Regla dura:
// cambiar el campo NO re-lanza la corrida, sólo cambia lo que se pinta.

import type { PhySlot } from "@/lib/phyModels";
import { inputStyle, labelStyle, monoStyle } from "../ui";

export type FieldSelectSlotSpec = PhySlot & {
  choices?: string[];
  units?: Record<string, string>;
};

export function FieldSelectSlot({
  slot,
  value,
  onChange,
}: {
  slot: FieldSelectSlotSpec;
  value: string;
  onChange: (value: string) => void;
}) {
  const choices = Array.isArray(slot.choices) ? slot.choices.map(String) : [];
  const selected = value || choices[0] || "";
  const unit = slot.units?.[selected];
  return (
    <label className="flex flex-col gap-1.5" style={{ maxWidth: "320px" }}>
      <span style={labelStyle}>{slot.title}</span>
      <span className="flex items-center gap-2">
        <select
          value={selected}
          onChange={(e) => onChange(e.target.value)}
          style={{ ...inputStyle, width: "auto", minWidth: "160px" }}
        >
          {choices.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        {unit ? (
          <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>[{unit}]</span>
        ) : null}
      </span>
      {slot.note ? (
        <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{slot.note}</span>
      ) : null}
    </label>
  );
}

export default FieldSelectSlot;
