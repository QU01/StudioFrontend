"use client";

// stepKinds (CV-1) — registro por `op` de cómo se pinta un tipo de paso en el árbol y en el panel
// de operación. CV-1 no registra ninguno: todos los ops del schema usan la fila y el panel
// genéricos (`ParamPanel` con `x-cad.fields`). CV-2 registra aquí `script` (fila turquesa con sus
// marcas `__step__` como hijos de sólo lectura y su panel de parámetros del script) sin tocar
// `CadDesignTree` ni `CadOperationPanel`. Un op que ni el schema ni el registro conocen se pinta
// con la fila genérica marcada «tipo no conocido» y no se puede editar (sí suprimir o borrar).

import type { ReactNode } from "react";
import type { CadStep } from "@/lib/cadGenerators";

export interface StepRowContext {
  step: CadStep;
  /** Nombre visible ya resuelto («Redondeo 2»). */
  name: string;
  selected: boolean;
  editing: boolean;
  notEvaluated: boolean;
  /** CV-2: estado del worker por id de estado (también `"<step_id>:<marca>"`). */
  stateOf?: (stateId: string) => string | undefined;
  /** CV-2: marca en la que está el marcador de retroceso dentro de este paso (o null). */
  rollbackMark?: string | null;
  /** CV-2: lleva el marcador a una marca de este paso (null = tras el paso entero). */
  onRollbackMark?: (mark: string | null) => void;
  /** CV-2: marca donde falló la última regeneración dentro de este paso (o null). */
  failedMark?: string | null;
}

export interface StepPanelContext {
  step: CadStep;
  readOnly: boolean;
  /** Aplica un parche al paso en la copia de trabajo de la herramienta. */
  onChange: (patch: Record<string, unknown>) => void;
}

export interface StepKind {
  /** Icono del juego `cadIcons` (si no, el del comando del catálogo o el genérico). */
  icon?: string;
  /** Pinta la fila en el color de script/QUO (`--script`). */
  tone?: "script";
  /** Hijos de la fila (p. ej. marcas del script), debajo de ella. */
  renderChildren?: (ctx: StepRowContext) => ReactNode;
  /** Etiqueta de origen a la derecha (p. ej. «QUO»). */
  renderBadge?: (ctx: StepRowContext) => ReactNode;
  /** Panel propio dentro de `CadOperationPanel` (si no, `ParamPanel`). */
  renderPanel?: (ctx: StepPanelContext) => ReactNode;
}

const REGISTRY = new Map<string, StepKind>();

export function registerStepKind(op: string, kind: StepKind): void {
  REGISTRY.set(op, kind);
}

export function stepKind(op: string): StepKind | null {
  return REGISTRY.get(op) ?? null;
}
