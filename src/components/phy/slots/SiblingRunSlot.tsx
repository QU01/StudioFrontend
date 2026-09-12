"use client";

// SiblingRunSlot (08-14, UI-SPEC §S2.2 `sibling_run` — D-144, PHYF-14) — acople
// a una corrida HERMANA de otro modelo (Phy-CB toma el compresor aguas arriba;
// Phy-Prop toma la misión del ala). El slot reutiliza el historial unificado
// (S3) como selector inline, filtrado por los modelos que el schema declara
// `compatible_models`, y sólo entrega `{model_id, run_id}` al contenedor.
//
// Regla dura (D-144): cero lógica de acople en el cliente. Aquí no se resuelve
// ningún directorio ni se lee ningún archivo de la corrida elegida: el backend
// valida los ids (`campo: "sibling_run"`, regla `modelo_incompatible` /
// `run_id_invalido`) y hace el acople igual que la CLI. Sin corridas
// compatibles → estado vacío con el siguiente paso, nunca un select vacío.

import { useState } from "react";
import type { PhyRunRow, PhySlot } from "@/lib/phyModels";
import { labelStyle, monoStyle } from "../ui";
import { BUTTON_CLASS, ghostButtonStyle } from "../stages/common";
import { PhyRunsHistory, fmtRelativeDate } from "../PhyRunsHistory";

export interface SiblingRunValue {
  model_id: string;
  run_id: string;
}

export type SiblingRunSlotSpec = PhySlot & {
  compatible_models?: string[];
  domain_hint?: string;
};

export interface SiblingRunSlotProps {
  slot: SiblingRunSlotSpec;
  value: SiblingRunValue | null;
  onChange: (next: SiblingRunValue | null) => void;
  /** Nombres de modelo del índice (`id → nombre`) para el copy; sin índice se usa el id. */
  modelNames: Record<string, string>;
}

export function SiblingRunSlot({ slot, value, onChange, modelNames }: SiblingRunSlotProps) {
  const [picking, setPicking] = useState(false);
  // Fila elegida (para el resumen `{modelo} · {run_id} · {fecha} · {resumen}`);
  // al reabrir una corrida guardada sólo hay ids y el resto se pinta `—`.
  const [chosen, setChosen] = useState<PhyRunRow | null>(null);

  const compatible = Array.isArray(slot.compatible_models)
    ? slot.compatible_models.filter((m): m is string => typeof m === "string")
    : [];
  const compatibleNames = compatible.length
    ? compatible.map((id) => modelNames[id] ?? id).join(" / ")
    : "modelos compatibles";
  const domain = typeof slot.domain_hint === "string" && slot.domain_hint ? slot.domain_hint : "modelo compatible";

  const pick = (row: PhyRunRow) => {
    setChosen(row);
    onChange({ model_id: row.model_id, run_id: row.run_id });
    setPicking(false);
  };

  const clear = () => {
    setChosen(null);
    onChange(null);
    setPicking(false);
  };

  const chosenMatches =
    chosen && value && chosen.model_id === value.model_id && chosen.run_id === value.run_id
      ? chosen
      : null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 flex-wrap">
        <span style={labelStyle}>corrida hermana (opcional)</span>
        {slot.title ? (
          <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>· {slot.title}</span>
        ) : null}
      </div>

      <span style={helpStyle}>
        Elige una corrida terminada de {compatibleNames} para tomar su geometría y condiciones,
        igual que hace la CLI.
      </span>

      {value ? (
        <div
          className="flex items-center gap-3 flex-wrap rounded-lg px-3 py-2"
          style={{
            background: "var(--surface-2)",
            border: "1px solid var(--electric)",
          }}
        >
          <span className="flex items-center gap-2 flex-wrap" style={monoStyle}>
            <span style={{ color: "var(--ink-primary)" }}>
              {chosenMatches?.model_name ?? modelNames[value.model_id] ?? value.model_id}
            </span>
            <span style={{ color: "var(--ink-dim)" }}>·</span>
            <span
              className="select-text"
              style={{ color: "var(--electric)", borderBottom: "1px dotted var(--electric)" }}
            >
              {value.run_id}
            </span>
            <span style={{ color: "var(--ink-dim)" }}>·</span>
            <span style={{ color: "var(--ink-dim)" }}>
              {chosenMatches ? fmtRelativeDate(chosenMatches.created_at) : "—"}
            </span>
            <span style={{ color: "var(--ink-dim)" }}>·</span>
            <span style={{ color: "var(--ink-dim)" }}>
              {chosenMatches?.spec_summary ? chosenMatches.spec_summary : "—"}
            </span>
          </span>
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => setPicking((p) => !p)}
            className={BUTTON_CLASS}
            style={ghostButtonStyle}
          >
            {picking ? "Cerrar" : "Cambiar"}
          </button>
          <button type="button" onClick={clear} className={BUTTON_CLASS} style={ghostButtonStyle}>
            Quitar
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setPicking((p) => !p)}
            className={BUTTON_CLASS}
            style={{ ...ghostButtonStyle, color: "var(--ink-primary)" }}
            aria-expanded={picking}
          >
            {picking ? "Cerrar el historial" : "Elegir del historial"}
          </button>
          <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
            sin corrida hermana: la CLI usa los valores del formulario
          </span>
        </div>
      )}

      {picking ? (
        <div
          className="rounded-lg p-3"
          style={{ background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.08)" }}
        >
          <PhyRunsHistory
            active
            mode="picker"
            compatibleModels={compatible}
            modelNames={modelNames}
            onUseAsSibling={pick}
            emptyMessage={
              <span style={helpStyle}>
                No hay corridas de {compatibleNames} todavía. Diseña primero un {domain} y vuelve
                aquí.
              </span>
            }
          />
        </div>
      ) : null}

      {slot.note ? (
        <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.6 }}>
          {slot.note}
        </span>
      ) : null}
    </div>
  );
}

const helpStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "12px",
  color: "var(--ink-muted)",
  lineHeight: 1.5,
};

export default SiblingRunSlot;
