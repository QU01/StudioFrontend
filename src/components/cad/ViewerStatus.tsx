"use client";

// ViewerStatus (09-25, 09-VERIFICATION G4; 09-UI-SPEC §S2.4; D-162, CAD-16, CAD-19) — el
// estado EXPLICATIVO del documento sobre el visor cuando no hay sólido que enseñar o el que
// hay está viciado: «boceto sin volumen: añade una extrusión o revolución tras «rect»»,
// «sólido vacío tras «cut»», «sin efecto», «sólido inválido». El worker ya lo sabía
// (`steps[].status` de `_StepRecorder`) pero el editor lo callaba y un `workplane → rect`
// dejaba el lienzo negro con «0 triangles» (observación del fundador, 2026-09-16).
//
// Vive FUERA de `CadViewer` a propósito: el visor sólo conoce `url`/`triangles` y su
// `showEmpty` sólo salta sin `url`; con 0 triángulos la `url` existe (STL vacío) y es el
// editor quien tiene `steps[].status`. Se monta en el `div.relative` que envuelve al visor,
// DESPUÉS de `<CadViewer/>` para quedar por encima del canvas, con la misma posición que los
// `Notice` absolutos del visor (`inset-x-0 bottom-0 p-3`) y `pointer-events-none` para no
// robar la órbita. Prioridades (prohibiciones del plan): NUNCA se muestra con `regen.notice`
// (error/timeout/422 mandan), con un `failedStep`, durante la regeneración ni sin `url`.
//
// `deriveViewerStatus` es pura (sin React) para que el harness SSR
// (`scripts/harness/cad-editor-status.mts`) la fije sin montar el editor.

import { Notice } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";

/** Estados del documento que merecen aviso (subconjunto de `CadStepStatus`, sin `ok`). */
export type ViewerStatusKind = "sketch" | "empty" | "noop" | "invalid";

export interface ViewerStatusInput {
  /** URL del STL del preview (`null` ⇒ el visor ya muestra su propio «sin geometría»). */
  url: string | null;
  /** Triángulos del preview (`null` = desconocido). */
  triangles: number | null;
  /** Aviso del editor en el visor (error/timeout/422): tiene prioridad sobre este estado. */
  notice: string | null;
  regenerating: boolean;
  failedStep: string | null;
  /** `step_id → status` del worker en la última regeneración (`CadStepStatus` o desconocido). */
  stepStatus: Record<string, string>;
  /** Ids de los pasos en el orden del árbol (el último EJECUTADO es el que explica el visor). */
  order: string[];
}

export interface ViewerStatusResult {
  kind: ViewerStatusKind;
  stepId: string;
}

const KINDS: ReadonlySet<string> = new Set<ViewerStatusKind>(["sketch", "empty", "noop", "invalid"]);

/**
 * Estado explicativo del visor, o `null` si no hay nada que explicar. Recorre `order` de atrás
 * hacia delante hasta el último paso con estado conocido (los deshabilitados no tienen): `invalid`
 * / `empty` / `noop` se avisan siempre; `sketch` sólo si no hay triángulos (0 o desconocido);
 * `ok` ⇒ nada. Sin ningún estado conocido y 0 triángulos ⇒ `sketch` sobre el último paso.
 */
export function deriveViewerStatus(input: ViewerStatusInput): ViewerStatusResult | null {
  const { url, triangles, notice, regenerating, failedStep, stepStatus, order } = input;
  if (!url || notice || regenerating || failedStep) return null;
  const noTriangles = triangles === null || triangles === 0;
  for (let i = order.length - 1; i >= 0; i--) {
    const stepId = order[i];
    const status = stepStatus[stepId];
    if (status === undefined) continue;
    if (status === "sketch") return noTriangles ? { kind: "sketch", stepId } : null;
    if (KINDS.has(status)) return { kind: status as ViewerStatusKind, stepId };
    return null; // `ok` (o un estado que esta versión no conoce): nada que explicar
  }
  if (triangles === 0 && order.length > 0) return { kind: "sketch", stepId: order[order.length - 1] };
  return null;
}

/** Aviso sobre el canvas: `info` para el boceto, `err` para el sólido inválido, `warn` el resto. */
export function ViewerStatus({ kind, label }: { kind: ViewerStatusKind; label: string }) {
  const t = useT();
  const tone = kind === "sketch" ? "info" : kind === "invalid" ? "err" : "warn";
  return (
    <div role="status" className="pointer-events-none absolute inset-x-0 bottom-0 p-3">
      <Notice tone={tone}>{t(`cad.viewer.status.${kind}`, { label })}</Notice>
    </div>
  );
}

export default ViewerStatus;
