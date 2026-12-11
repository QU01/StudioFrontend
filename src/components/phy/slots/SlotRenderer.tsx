"use client";

// SlotRenderer (08-12, UI-SPEC §S2.2) — despacho por `slot.kind` a un componente
// por kind. Lo único de cada modelo se DECLARA en el schema (`slots[]`) y aquí
// no existe ninguna rama por id de modelo (V1 del UI-SPEC, D-134).
//
//   fixed_vars     → FixedVarsSlot
//   choice_family  → ChoiceFamilySlot   (reconstruye el sub-formulario + resetea el opt-in)
//   field_select   → FieldSelectSlot    (stage "result": el contenedor decide dónde va)
//   note           → NoteSlot
//   sibling_run    → SiblingRunSlot     (historial unificado S3 como selector; sólo {model_id, run_id})
//   world_explorer → WorldExplorer      (stage "explorer": globo 3D, grafo de la corrida y preguntas; World4, F10)
//   (otro)         → Notice info honesto: nunca pantalla en blanco ni `undefined`.

import dynamic from "next/dynamic";

import type { PhyDesignVar, PhyRunSnapshot, PhySchema, PhySlot } from "@/lib/phyModels";
import { Notice } from "../ui";
import { ChoiceFamilySlot, familyChoices } from "./ChoiceFamilySlot";
import { FieldSelectSlot } from "./FieldSelectSlot";
import { FixedVarsSlot } from "./FixedVarsSlot";
import { NoteSlot } from "./NoteSlot";
import { SiblingRunSlot, type SiblingRunValue } from "./SiblingRunSlot";

// three.js y @xyflow sólo en el cliente y sólo para el modelo que declara el slot.
const WorldExplorer = dynamic(() => import("@/components/world4/WorldExplorer"), { ssr: false });

/** Todo lo que un slot puede leer o mutar del estado de `PhyGenericView`. */
export interface SlotContext {
  modelId: string;
  schema: PhySchema;
  form: Record<string, string>;
  setField: (name: string, value: string) => void;
  fixedVars: Record<string, string>;
  setFixedVars: (next: Record<string, string>) => void;
  /** Variables de diseño de la familia activa (ya resueltas por el contenedor). */
  designVars: PhyDesignVar[];
  family: string | null;
  setFamily: (family: string | null) => void;
  /** Un "sí" al coste de una configuración no vale para otra (D-107). */
  resetCostAck: () => void;
  /** Valores de los slots de resultado (`field_select`), por clave de slot. */
  resultFields: Record<string, string>;
  setResultField: (key: string, value: string) => void;
  /** Corrida hermana elegida del historial (D-144): sólo ids; el backend acopla. */
  siblingRun: SiblingRunValue | null;
  setSiblingRun: (next: SiblingRunValue | null) => void;
  /** Nombres de modelo del índice (`id → nombre`) para el copy de los slots. */
  modelNames: Record<string, string>;
  /** Corrida abierta en la vista (la del explorador por defecto); null antes de lanzar. */
  run?: PhyRunSnapshot | null;
}

/** Clave estable de un slot dentro del schema (título + kind; sin ids de modelo). */
export function slotKey(slot: PhySlot, index: number): string {
  return `${slot.kind}:${slot.title || index}`;
}

export function SlotRenderer({
  slot,
  ctx,
  index = 0,
}: {
  slot: PhySlot;
  ctx: SlotContext;
  index?: number;
}) {
  switch (slot.kind) {
    case "fixed_vars":
      return (
        <FixedVarsSlot
          slot={slot}
          designVars={ctx.designVars}
          value={ctx.fixedVars}
          onChange={ctx.setFixedVars}
        />
      );
    case "choice_family": {
      const field = typeof slot.field === "string" && slot.field ? slot.field : "family";
      return (
        <ChoiceFamilySlot
          slot={{ ...slot, field, choices: familyChoices(slot, ctx.schema) }}
          value={ctx.family}
          onChange={ctx.setFamily}
          resetCostAck={ctx.resetCostAck}
        />
      );
    }
    case "field_select": {
      const key = slotKey(slot, index);
      return (
        <FieldSelectSlot
          slot={slot}
          value={ctx.resultFields[key] ?? ""}
          onChange={(v) => ctx.setResultField(key, v)}
        />
      );
    }
    case "note":
      return <NoteSlot slot={slot} />;
    case "world_explorer":
      return <WorldExplorer slot={slot} modelId={ctx.modelId} run={ctx.run ?? null} />;
    case "sibling_run":
      return (
        <SiblingRunSlot
          slot={slot}
          value={ctx.siblingRun}
          onChange={ctx.setSiblingRun}
          modelNames={ctx.modelNames}
        />
      );
    default:
      return (
        <Notice tone="info">
          {slot.title ? <span style={{ fontWeight: 600 }}>{slot.title}: </span> : null}
          Este modelo declara una capacidad que esta versión de Studio aún no sabe pintar:{" "}
          {String(slot.kind)}.
        </Notice>
      );
  }
}

export default SlotRenderer;
