// Notebooks (ADR 0023): tipos del contrato y aplicación de eventos. Puro: sin React ni red, para poder comprobarlo
// con `scripts/check-notebooks.sh`.
//
// El backend manda: ejecuta, guarda las salidas y numera cada cambio. Aquí se guarda lo último que dijo y, por
// encima, lo que el usuario está escribiendo y aún no se ha enviado (`draft`). Un evento nunca pisa un borrador.

export type CellType = "code" | "markdown" | "raw";
export type ExecutionStatus = "queued" | "running" | "ok" | "error" | "aborted" | "interrupted";
export type KernelState = "off" | "starting" | "idle" | "busy" | "dead";

export type Output =
  | { output_type: "stream"; name: "stdout" | "stderr"; text: string }
  | { output_type: "error"; ename: string; evalue: string; traceback: string[] }
  | { output_type: "display_data" | "execute_result"; data: Record<string, unknown>; metadata?: Record<string, unknown> };

export interface Execution {
  id: string;
  cell_id: string;
  status: ExecutionStatus;
  origin: "user" | "quo" | "quo_auto";
  started_at: number | null;
  finished_at: number | null;
  count: number | null;
  sha: string;
}

export interface Proposal {
  kind: "replace" | "delete";
  source: string;
  reason: string;
}

export interface Cell {
  id: string;
  type: CellType;
  /** Código que tiene el servidor, con su hash: es la base de la siguiente edición. */
  source: string;
  sha: string;
  author: "quo" | null;
  proposal: Proposal | null;
  execution_count: number | null;
  execution: Execution | null;
  outputs: Output[];
  /** Lo que se está escribiendo aquí y todavía no tiene el servidor. */
  draft?: string;
  /** El servidor cambió la celda mientras había un borrador: el usuario decide. */
  conflict?: boolean;
}

export interface Kernel {
  state: KernelState;
  error: string | null;
  python: string | null;
  auto_session: string | null;
  running: string | null;
  queued: number;
}

export interface NotebookDoc {
  id: string;
  name: string;
  chatSessionId: string | null;
  cells: Cell[];
  kernel: Kernel;
  epoch: string;
  seq: number;
}

export interface NotebookRow {
  id: string;
  name: string;
  modified_at: number;
  size_bytes: number;
  kernel: KernelState;
}

export type NotebookOp =
  | { op: "edit"; id: string; source: string; base_sha: string }
  | { op: "insert"; after: string | null; type: CellType; source: string; id: string }
  | { op: "delete"; id: string }
  | { op: "move"; id: string; after: string | null }
  | { op: "type"; id: string; type: CellType }
  | { op: "clear"; id?: string }
  | { op: "resolve"; id: string; accept: boolean; base_sha?: string };

// ── Eventos ─────────────────────────────────────────────────────────────────────

export type RawCell = Omit<Cell, "draft" | "conflict" | "outputs"> & { outputs?: Output[] };

export interface RawSnapshot {
  seq: number;
  type: "snapshot";
  epoch: string;
  id: string;
  name: string;
  chat_session_id: string | null;
  cells: (RawCell & { outputs: Output[] })[];
  kernel: Kernel;
}

export type NotebookEvent = { seq: number } & (
  | RawSnapshot
  | { type: "structure"; order: string[]; cells: RawCell[]; client: string | null }
  | { type: "cell"; cell: RawCell; client: string | null }
  | { type: "outputs_clear"; cell_id: string }
  | { type: "output"; cell_id: string; index: number; output: Output }
  | { type: "output_set"; cell_id: string; index: number; output: Output }
  | { type: "stream"; cell_id: string; index: number; text: string }
  | { type: "exec"; execution: Execution }
  | { type: "kernel"; kernel: Kernel }
  | { type: "chat"; chat_session_id: string | null }
  | { type: "notice"; code: string; message?: string }
);

/** Lo que dice el servidor de una celda, sin perder lo que el usuario tiene a medias. `mine`: el cambio salió de
 *  esta ventana, así que seguir escribiendo mientras volvía el eco no es un conflicto. */
function merge(old: Cell | undefined, raw: RawCell, mine = false): Cell {
  const next: Cell = { ...raw, outputs: raw.outputs ?? old?.outputs ?? [] };
  if (old?.draft === undefined || old.draft === raw.source) return next;
  return { ...next, draft: old.draft, conflict: old.conflict || (!mine && raw.sha !== old.sha) };
}

function patchCell(doc: NotebookDoc, id: string, fn: (c: Cell) => Cell): Cell[] {
  let hit = false;
  const cells = doc.cells.map((c) => (c.id === id ? ((hit = true), fn(c)) : c));
  return hit ? cells : doc.cells;
}

function patchOutput(outputs: Output[], index: number, fn: (o: Output) => Output): Output[] {
  return outputs.map((o, i) => (i === index ? fn(o) : o));
}

/** Aplica un evento. Los ya vistos (`seq` menor o igual) se ignoran, así que reenviar no hace daño. */
export function applyEvent(doc: NotebookDoc | null, e: NotebookEvent, me: string): NotebookDoc | null {
  if (e.type === "snapshot") {
    const old = new Map((doc?.id === e.id ? doc.cells : []).map((c) => [c.id, c]));
    return {
      id: e.id, name: e.name, chatSessionId: e.chat_session_id, epoch: e.epoch, seq: e.seq, kernel: e.kernel,
      cells: e.cells.map((c) => merge(old.get(c.id), c)),
    };
  }
  if (!doc || !(e.seq > doc.seq)) return doc;
  const next: NotebookDoc = { ...doc, seq: e.seq };
  switch (e.type) {
    case "structure": {
      const known = new Map(doc.cells.map((c) => [c.id, c]));
      for (const c of e.cells) known.set(c.id, merge(known.get(c.id), c));
      next.cells = e.order.flatMap((id) => known.get(id) ?? []);
      break;
    }
    case "cell":
      next.cells = patchCell(doc, e.cell.id, (c) => merge(c, e.cell, e.client === me));
      break;
    case "outputs_clear":
      next.cells = patchCell(doc, e.cell_id, (c) => ({ ...c, outputs: [] }));
      break;
    case "output":
      next.cells = patchCell(doc, e.cell_id, (c) => ({ ...c, outputs: [...c.outputs.slice(0, e.index), e.output] }));
      break;
    case "output_set":
      next.cells = patchCell(doc, e.cell_id, (c) => ({ ...c, outputs: patchOutput(c.outputs, e.index, () => e.output) }));
      break;
    case "stream":
      next.cells = patchCell(doc, e.cell_id, (c) => ({
        ...c, outputs: patchOutput(c.outputs, e.index, (o) => (o.output_type === "stream" ? { ...o, text: o.text + e.text } : o)),
      }));
      break;
    case "exec":
      next.cells = patchCell(doc, e.execution.cell_id, (c) => ({
        ...c, execution: e.execution, execution_count: e.execution.status === "queued" ? c.execution_count : e.execution.count,
      }));
      break;
    case "kernel":
      next.kernel = e.kernel;
      break;
    case "chat":
      next.chatSessionId = e.chat_session_id;
      break;
  }
  return next;
}

export const shownSource = (c: Cell): string => c.draft ?? c.source;
export const isActive = (c: Cell): boolean => c.execution?.status === "queued" || c.execution?.status === "running";
export const newCellId = (): string => crypto.randomUUID().replaceAll("-", "").slice(0, 12);
