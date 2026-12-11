// cadTool (CV-1; CV-0-CONTRATO-VISUAL §5, propuesta principio 6) — ciclo común de herramienta:
// empezar → elegir/ajustar → Aceptar o Cancelar.
//
// Reglas:
//   · Al empezar se guarda el documento BASE (el comprometido). Mientras la herramienta está
//     activa el editor edita una copia de trabajo (la vista previa la regenera; el autoguardado
//     no la ve).
//   · Aceptar = UNA sola entrada de deshacer: `history = base.history + [base.tree]`, sea cual sea
//     el número de ediciones intermedias. Si nada cambió, no se añade entrada.
//   · Cancelar = el documento base tal cual (mismo árbol, misma historia, mismo futuro): no crea
//     entrada de deshacer.
//   · Si mientras tanto el documento cambió por otra vía (una propuesta de QUO aceptada, una
//     recarga) la sesión queda «obsoleta»: Aceptar y Cancelar no tocan nada y lo dicen.
//   · Genérico sobre el documento (`tree`/`history`/`future`/`selectedStepId`, la forma de
//     `cadDocument.CadDocument`) para compilar sin dependencias en check-cad-shell.sh.

export interface DocLike<T> {
  tree: T;
  history: T[];
  future: T[];
  selectedStepId: string | null;
}

export type ToolKind = "create" | "edit";

export interface ToolSession<D extends DocLike<unknown>> {
  kind: ToolKind;
  /** Paso que la herramienta crea o edita. */
  stepId: string;
  /** Comando que la lanzó (`op.fillet`, `ui.edit_step`…), para la paleta y el chip del visor. */
  commandId: string | null;
  base: D;
}

/** Tope de historia (el mismo que `cadDocument.MAX_HISTORY`). */
export const TOOL_MAX_HISTORY = 200;

export function beginTool<D extends DocLike<unknown>>(base: D, kind: ToolKind, stepId: string, commandId: string | null = null): ToolSession<D> {
  return { kind, stepId, commandId, base };
}

/**
 * La copia de trabajo sigue derivando de la base: su historia empieza por la de la base (mismas
 * referencias). Si no, alguien sustituyó el documento durante la herramienta.
 */
export function isStale<D extends DocLike<unknown>>(session: ToolSession<D>, current: D): boolean {
  const h = session.base.history;
  if (current.history.length < h.length) return true;
  for (let i = 0; i < h.length; i++) if (current.history[i] !== h[i]) return true;
  if (current.history.length === h.length) return current.tree !== session.base.tree;
  return current.history[h.length] !== session.base.tree;
}

export interface ToolOutcome<D> {
  doc: D;
  /** El árbol cambió respecto a la base (Aceptar añadió una entrada de deshacer). */
  changed: boolean;
  /** La sesión estaba obsoleta: el documento se devuelve sin tocar. */
  stale: boolean;
}

export function acceptTool<D extends DocLike<unknown>>(session: ToolSession<D>, current: D): ToolOutcome<D> {
  if (isStale(session, current)) return { doc: current, changed: false, stale: true };
  const { base } = session;
  if (current.tree === base.tree) return { doc: { ...base, selectedStepId: current.selectedStepId }, changed: false, stale: false };
  const history = [...base.history, base.tree];
  if (history.length > TOOL_MAX_HISTORY) history.splice(0, history.length - TOOL_MAX_HISTORY);
  return { doc: { ...current, history, future: [], selectedStepId: current.selectedStepId }, changed: true, stale: false };
}

export function cancelTool<D extends DocLike<unknown>>(session: ToolSession<D>, current: D): ToolOutcome<D> {
  if (isStale(session, current)) return { doc: current, changed: false, stale: true };
  return { doc: session.base, changed: false, stale: false };
}

/**
 * Deshacer DENTRO de la herramienta sólo recorre las ediciones de la herramienta: nunca deshace
 * la creación del propio paso (eso es Cancelar) ni pasos anteriores a la base.
 */
export function canUndoInTool<D extends DocLike<unknown>>(session: ToolSession<D>, current: D): boolean {
  const floor = session.base.history.length + (session.kind === "create" ? 1 : 0);
  return current.history.length > floor;
}
