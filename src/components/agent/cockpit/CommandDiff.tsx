"use client";

// CommandDiff (D-115) — "qué cambió desde la última vez que aprobaste esto".
//
// Es la MITAD del único control que D-117 deja vivo sobre el camino de comandos
// (ADR 0002): aprobar `python script.py` una vez no puede convertirse en aprobar
// todas sus versiones futuras. Sin diff, el segundo diálogo es indistinguible del
// primero y el humano releería 400 líneas — o, lo realista, no releería nada.
//
// Desde 11-05 (D-207) es un envoltorio FINO de `DiffView`, el diff común por secciones:
// una sola sección (`script`), `mode="since_approval"` y sin cabecera de sección, para que
// `HitlCard` (variante `command`) y `CadHitlContent` (variante `script`) no cambien de API
// ni de aspecto. El tono por línea, la regla de "nunca calcular el diff aquí" y el render
// como texto escapado viven ahora en `DiffView.tsx`; el copy, en `agent.diff.*` (D-162).

import { DiffView } from "./DiffView";

export interface CommandDiffProps {
  /** `diff_since_last_approval` del payload — unified diff ya calculado, o "". */
  diff: string;
  /**
   * `first_execution` del payload: deshace la ambigüedad de un diff vacío, que puede ser
   * "primera vez" o "no ha cambiado nada desde que lo aprobaste" (05.1-09).
   */
  firstExecution: boolean;
}

export function CommandDiff({ diff, firstExecution }: CommandDiffProps) {
  return (
    <DiffView
      mode="since_approval"
      sections={[{ id: "script", status: diff ? "changed" : "unchanged", diff }]}
      firstExecution={firstExecution}
      bareSingleSection
    />
  );
}

export default CommandDiff;
