// cadRollback (CV-1; CV-0-MEDIDAS §3, CV-0-CONTRATO-VISUAL §3.4) — marcador de retroceso del
// historial: ver el diseño en un paso anterior.
//
// Reglas:
//   · Es estado de VISTA, no del documento: no entra en el `optree` ni en la historia.
//   · Para pasos del árbol basta con regenerar el árbol truncado (los pasos posteriores al
//     marcador deshabilitados), como ya hace el picking (CV-0-MEDIDAS §3). Las marcas dentro de
//     un paso de script necesitan `preview_until` (CV-2).
//   · El marcador se ancla al paso tras el que está (sobrevive a ediciones); si ese paso deja de
//     existir, el marcador vuelve al final.
//   · Puro, genérico sobre el árbol (`bodies[].steps[]` con `step_id`/`enabled`).

// CV-2: `{kind: "mark", stepId, mark}` para una marca `__step__` DENTRO de un paso de script. La
// fila del script cuenta como evaluada (en parte) y los pasos posteriores no; la vista previa la
// pide el backend con `preview_until = "<stepId>:<mark>"` (no basta con truncar el árbol).
export type Rollback =
  | { kind: "end" }
  | { kind: "start" }
  | { kind: "after"; stepId: string }
  | { kind: "mark"; stepId: string; mark: string };

export const ROLLBACK_END: Rollback = { kind: "end" };

/** `preview_until` del marcador: sólo para marcas de script (los pasos van por árbol truncado). */
export function previewUntil(rb: Rollback): string | null {
  return rb.kind === "mark" ? `${rb.stepId}:${rb.mark}` : null;
}

/** Fila del historial en orden de documento (subconjunto de `StepSummary`). */
export interface RollbackRow {
  step_id: string;
  n: number;
}

/** Número de filas evaluadas (por encima del marcador). */
export function evaluatedCount(rows: readonly RollbackRow[], rb: Rollback): number {
  if (rb.kind === "end") return rows.length;
  if (rb.kind === "start") return 0;
  const i = rows.findIndex((r) => r.step_id === rb.stepId);
  return i === -1 ? rows.length : i + 1;
}

export function isRolledBack(rows: readonly RollbackRow[], rb: Rollback): boolean {
  if (rb.kind === "mark") return rows.some((r) => r.step_id === rb.stepId);
  return evaluatedCount(rows, rb) < rows.length;
}

/** Marcador normalizado: si el paso ancla desapareció o es el último ⇒ final. */
export function normalizeRollback(rows: readonly RollbackRow[], rb: Rollback): Rollback {
  if (rb.kind === "mark") return rows.some((r) => r.step_id === rb.stepId) ? rb : ROLLBACK_END;
  const n = evaluatedCount(rows, rb);
  return n >= rows.length ? ROLLBACK_END : rollbackAt(rows, n);
}

/** Marcador tras las primeras `count` filas (0 = antes de todas; `rows.length` = final). */
export function rollbackAt(rows: readonly RollbackRow[], count: number): Rollback {
  const c = Math.max(0, Math.min(rows.length, Math.round(count)));
  if (c >= rows.length) return ROLLBACK_END;
  if (c === 0) return { kind: "start" };
  return { kind: "after", stepId: rows[c - 1].step_id };
}

/** Teclado sobre la etiqueta: ↑/↓ una fila, Inicio/Fin. */
export function moveRollback(rows: readonly RollbackRow[], rb: Rollback, move: "up" | "down" | "home" | "end"): Rollback {
  const n = evaluatedCount(rows, rb);
  if (move === "home") return rollbackAt(rows, 0);
  if (move === "end") return ROLLBACK_END;
  return rollbackAt(rows, move === "up" ? n - 1 : n + 1);
}

/** Ids de los pasos por debajo del marcador («sin evaluar»). */
export function notEvaluated(rows: readonly RollbackRow[], rb: Rollback): Set<string> {
  return new Set(rows.slice(evaluatedCount(rows, rb)).map((r) => r.step_id));
}

/**
 * «Sin evaluar» con una herramienta abierta: el paso que se crea o edita (y lo que hay por encima
 * de él) se evalúa siempre, aunque esté por debajo del marcador; si no, la herramienta editaría un
 * paso que la vista previa no muestra. Al Aceptar una creación el marcador baja tras el paso nuevo.
 */
export function notEvaluatedWithTool(rows: readonly RollbackRow[], rb: Rollback, toolStepId: string | null): Set<string> {
  const tool = toolStepId === null ? -1 : rows.findIndex((r) => r.step_id === toolStepId);
  const count = Math.max(evaluatedCount(rows, rb), tool + 1);
  return new Set(rows.slice(count).map((r) => r.step_id));
}

interface TreeLike {
  bodies: Array<{ steps: Array<{ step_id: string; enabled?: boolean }> }>;
}

/** Copia del árbol con los pasos indicados deshabilitados (lo que se manda a regenerar). */
export function truncateTree<T extends TreeLike>(tree: T, off: ReadonlySet<string>): T {
  return {
    ...tree,
    bodies: tree.bodies.map((b) => ({
      ...b,
      steps: b.steps.map((s) => (off.has(s.step_id) ? { ...s, enabled: false } : s)),
    })),
  };
}

/**
 * Dónde se inserta una operación nueva. Con el marcador retrocedido se inserta EN el marcador
 * (tras el último paso evaluado, como en los CAD de referencia) y el editor mueve el marcador
 * tras el paso nuevo; si no, tras el paso seleccionado o al final del cuerpo resultado.
 * null = no se puede insertar (marcador antes del primer paso).
 */
export function insertionPoint(
  rows: ReadonlyArray<RollbackRow & { body: string }>,
  rb: Rollback,
  selected: string | null,
  resultBody: string,
): { body: string; afterStepId: string | null } | null {
  if (isRolledBack(rows, rb)) {
    const n = evaluatedCount(rows, rb);
    // Marcador antes de todo: `addStep` sólo sabe insertar TRAS un paso o al final, así que
    // aquí no se inserta (el editor lo dice); basta con bajar el marcador una fila.
    if (n === 0) return null;
    const last = rows[n - 1];
    return { body: last.body, afterStepId: last.step_id };
  }
  const sel = selected ? rows.find((r) => r.step_id === selected) : undefined;
  if (sel) return { body: sel.body, afterStepId: sel.step_id };
  return { body: resultBody, afterStepId: null };
}
