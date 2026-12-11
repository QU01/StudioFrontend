import type { GraphOp } from "./contracts";

/** C-7: una entrada por acción del usuario, parámetros agrupados por campo a 500 ms, turno de QUO = 1, tope 100. */
export const UNDO_LIMIT = 100;
export const GROUP_WINDOW_MS = 500;

export interface UndoEntry {
  id: string;
  /** Texto ya traducido que pone la superficie (acciones del usuario). */
  label: string;
  /** Clave del diccionario para entradas que el store no puede traducir (turnos de QUO). */
  labelKey?: string;
  origin: "user" | "quo";
  forward: GraphOp[];
  /** Orden de aplicación: la inversa de la última operación va primero. */
  inverse: GraphOp[];
  /** Última revisión conocida de cada entidad que toca la entrada (guarda D-222). */
  expectRevs: Record<string, number>;
  turnId?: string;
  /** Agrupación de parámetros: mismo campo del mismo nodo dentro de la ventana. */
  field?: string;
  nodeId?: string;
  at: number;
}

export interface UndoStacks { undo: UndoEntry[]; redo: UndoEntry[] }
export const emptyStacks = (): UndoStacks => ({ undo: [], redo: [] });

let counter = 0;
/** Identificador de operación único; el servidor deduplica por op_id. */
export function newOpId(prefix = "op"): string {
  const c = globalThis.crypto;
  const rand = c && typeof c.randomUUID === "function"
    ? c.randomUUID()
    : `${Date.now().toString(36)}${(++counter).toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${rand}`;
}

/** Une los expect_revs de un conjunto de operaciones inversas (la última gana). */
export function collectExpectRevs(ops: GraphOp[]): Record<string, number> {
  const merged: Record<string, number> = {};
  for (const op of ops) Object.assign(merged, op.expect_revs ?? {});
  return merged;
}

/** Al unir pasos, las inversas antiguas deben esperar la revisión más reciente de lo que el paso nuevo ya tocó. */
function rebase(ops: GraphOp[], latest: Record<string, number>): GraphOp[] {
  return ops.map(op => {
    if (!op.expect_revs) return op;
    const next: Record<string, number> = {};
    for (const [key, rev] of Object.entries(op.expect_revs)) next[key] = key in latest ? latest[key] : rev;
    return { ...op, expect_revs: next } as GraphOp;
  });
}

function mergeInto(base: UndoEntry, next: UndoEntry): UndoEntry {
  return {
    ...base,
    forward: [...base.forward, ...next.forward],
    inverse: [...rebase(next.inverse, next.expectRevs), ...rebase(base.inverse, next.expectRevs)],
    expectRevs: { ...base.expectRevs, ...next.expectRevs },
    at: next.at,
  };
}

const cap = (undo: UndoEntry[]) => (undo.length > UNDO_LIMIT ? undo.slice(undo.length - UNDO_LIMIT) : undo);

/**
 * Registra una acción del usuario. Una edición nueva vacía «rehacer». Las ediciones del mismo
 * campo del mismo nodo con menos de 500 ms entre una y la siguiente forman una sola entrada.
 */
export function pushEntry(stacks: UndoStacks, entry: UndoEntry, now: number): UndoStacks {
  const stamped = { ...entry, at: now };
  const top = stacks.undo[stacks.undo.length - 1];
  const groups = top && top.origin === "user" && stamped.origin === "user"
    && stamped.field !== undefined && top.field === stamped.field && top.nodeId === stamped.nodeId
    && now - top.at <= GROUP_WINDOW_MS;
  const undo = groups ? [...stacks.undo.slice(0, -1), mergeInto(top, stamped)] : cap([...stacks.undo, stamped]);
  return { undo, redo: [] };
}

/** Un turno de QUO es UNA entrada, aunque llegue en varios eventos: los pasos nuevos se suman a la existente. */
export function mergeQuoTurn(stacks: UndoStacks, entry: UndoEntry): UndoStacks {
  const index = entry.turnId === undefined ? -1 : stacks.undo.findIndex(e => e.origin === "quo" && e.turnId === entry.turnId);
  if (index < 0) return { undo: cap([...stacks.undo, entry]), redo: [] };
  const undo = stacks.undo.slice();
  undo[index] = mergeInto(undo[index], entry);
  return { undo, redo: [] };
}

/** Saca la entrada más reciente de «deshacer» y la deja disponible en «rehacer». */
export function popUndo(stacks: UndoStacks): { stacks: UndoStacks; entry: UndoEntry | null } {
  const entry = stacks.undo[stacks.undo.length - 1];
  if (!entry) return { stacks, entry: null };
  return { stacks: { undo: stacks.undo.slice(0, -1), redo: [...stacks.redo, entry] }, entry };
}

export function popRedo(stacks: UndoStacks): { stacks: UndoStacks; entry: UndoEntry | null } {
  const entry = stacks.redo[stacks.redo.length - 1];
  if (!entry) return { stacks, entry: null };
  return { stacks: { undo: cap([...stacks.undo, entry]), redo: stacks.redo.slice(0, -1) }, entry };
}

/** Quita una entrada concreta (deshacer de un turno de QUO fuera de la cima). */
export function takeEntry(stacks: UndoStacks, id: string): { stacks: UndoStacks; entry: UndoEntry | null } {
  const entry = stacks.undo.find(e => e.id === id);
  if (!entry) return { stacks, entry: null };
  return { stacks: { undo: stacks.undo.filter(e => e.id !== id), redo: stacks.redo }, entry };
}

export interface ReplayRequest { ops: GraphOp[]; mode: "atomic" | "undo" }

/**
 * Operaciones a enviar para deshacer o rehacer una entrada, siempre con op_id nuevos (el servidor
 * ignora los repetidos). El turno de QUO se deshace en modo `undo` con expect_revs: lo que el
 * usuario tocó después se omite. El resto va como edición normal del usuario, que siempre gana.
 */
export function replayRequest(entry: UndoEntry, direction: "undo" | "redo"): ReplayRequest {
  const guarded = entry.origin === "quo" && direction === "undo";
  const source = direction === "undo" ? entry.inverse : entry.forward;
  const ops = source.map(op => {
    const { expect_revs: guard, ...rest } = op;
    const fresh = { ...rest, op_id: newOpId("rp") } as GraphOp;
    if (guarded) fresh.expect_revs = guard ?? entry.expectRevs;
    return fresh;
  });
  return { ops, mode: guarded ? "undo" : "atomic" };
}
