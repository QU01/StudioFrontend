"use client";

// ChoiceFamilySlot (08-12, UI-SPEC §S2.2 `choice_family`) — grupo de chips radio
// para la familia / mecanismo / régimen que el schema declara (Phy-RP bell·
// aerospike·both, Phy-HX mecanismo, Phy-Wing régimen). Borde `--electric` en la
// seleccionada sobre `--surface-2`; una familia no disponible se ofrece
// DESHABILITADA con su causa dentro del chip (se muestra, no se ofrece).
//
// Regla dura: cambiar de familia reconstruye el sub-formulario declarado para
// esa familia (lo hace el contenedor filtrando `field.family`) y RESETEA el
// opt-in de coste (`resetCostAck`): un "sí" al coste de una familia no vale
// para otra. Cero lógica por id de modelo: las opciones salen del slot, del
// campo que el slot nombra o de las claves de `design_vars`, en ese orden.

import type { PhySchema, PhySlot } from "@/lib/phyModels";
import { labelStyle, monoStyle } from "../ui";

export interface FamilyChoice {
  value: string;
  label: string;
  available?: boolean;
  reason?: string | null;
}

export type ChoiceFamilySlotSpec = PhySlot & {
  field: string;
  choices: FamilyChoice[];
};

/**
 * Opciones del slot, SIN inventar: `slot.choices` (objetos o strings) → las
 * `choices` del campo `slot.field` del schema → las claves de `design_vars`.
 */
export function familyChoices(slot: PhySlot, schema: PhySchema): FamilyChoice[] {
  const raw = slot.choices;
  if (Array.isArray(raw) && raw.length > 0) {
    return raw
      .map((c): FamilyChoice | null => {
        if (typeof c === "string") return { value: c, label: c, available: true };
        if (c && typeof c === "object" && typeof (c as FamilyChoice).value === "string") {
          const o = c as FamilyChoice;
          return {
            value: o.value,
            label: typeof o.label === "string" && o.label ? o.label : o.value,
            available: o.available !== false,
            reason: o.reason ?? null,
          };
        }
        return null;
      })
      .filter((c): c is FamilyChoice => c !== null);
  }
  const fieldName = typeof slot.field === "string" ? slot.field : "";
  const field = schema.fields.find((f) => f.name === fieldName);
  if (field?.choices?.length) {
    return field.choices.map((c) => ({ value: c, label: c, available: true }));
  }
  return Object.keys(schema.design_vars ?? {}).map((k) => ({ value: k, label: k, available: true }));
}

/** Familia inicial: el default del campo que el slot nombra, o la primera disponible. */
export function defaultFamily(slot: PhySlot, schema: PhySchema): string | null {
  const choices = familyChoices(slot, schema);
  const fieldName = typeof slot.field === "string" ? slot.field : "";
  const field = schema.fields.find((f) => f.name === fieldName);
  const def = typeof field?.default === "string" ? field.default : null;
  if (def && choices.some((c) => c.value === def && c.available !== false)) return def;
  return choices.find((c) => c.available !== false)?.value ?? choices[0]?.value ?? null;
}

export function ChoiceFamilySlot({
  slot,
  value,
  onChange,
  resetCostAck,
}: {
  slot: ChoiceFamilySlotSpec;
  value: string | null;
  onChange: (family: string) => void;
  resetCostAck: () => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <span style={labelStyle}>{slot.title}</span>
      <div role="radiogroup" aria-label={slot.title} className="flex flex-wrap gap-2">
        {slot.choices.map((c) => {
          const isSel = value === c.value;
          const available = c.available !== false;
          return (
            <button
              key={c.value}
              type="button"
              aria-pressed={isSel}
              disabled={!available}
              title={!available && c.reason ? c.reason : undefined}
              onClick={() => {
                if (!available || isSel) return;
                onChange(c.value);
                resetCostAck();
              }}
              className={`flex flex-col items-start gap-0.5 rounded-lg px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] ${
                available ? "cursor-pointer" : "cursor-not-allowed opacity-55"
              }`}
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "12px",
                color: available ? "var(--ink-primary)" : "var(--ink-dim)",
                background: isSel ? "var(--surface-2)" : "var(--surface-0)",
                border: `1px solid ${isSel ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
                maxWidth: "320px",
              }}
            >
              <span>{c.label}</span>
              {c.label !== c.value ? (
                <span style={{ color: "var(--ink-dim)", fontSize: "11px" }}>{c.value}</span>
              ) : null}
              {/* La causa vive DENTRO del chip, junto a lo que explica. */}
              {!available && c.reason ? (
                <span
                  style={{
                    color: "var(--warning)",
                    fontSize: "11px",
                    lineHeight: 1.45,
                    whiteSpace: "normal",
                  }}
                >
                  {c.reason}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {slot.note ? (
        <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{slot.note}</span>
      ) : null}
    </div>
  );
}

export default ChoiceFamilySlot;
