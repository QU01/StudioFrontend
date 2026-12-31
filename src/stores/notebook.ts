// El notebook abierto (uno a la vez): documento, borradores, canal de eventos y órdenes.
//
// Las órdenes van en fila (`enqueue`): guardar lo escrito siempre ocurre antes de ejecutar, mover o borrar, y dos
// guardados no se cruzan. Los eventos se aplican agrupados cada 40 ms: una celda que imprime mucho no repinta la
// vista cientos de veces por segundo.
import { create } from "zustand";
import {
  applyEvent, newCellId, NotebookApiError, notebooksApi, shownSource,
  type Cell, type CellType, type Kernel, type NotebookDoc, type NotebookEvent, type NotebookOp,
} from "@/lib/notebooks";
import { pipelineWsUrl } from "@/lib/pipeline/ws";

const SAVE_MS = 700;
const APPLY_MS = 40;
const RETRY_MS = [500, 1000, 2000, 5000];

/** Identifica a esta ventana en sus propios cambios. */
export const CLIENT_ID = typeof crypto === "undefined" ? "ssr" : crypto.randomUUID();

export interface NotebookProblem {
  code: string;
  message: string;
}

interface NotebookState {
  openId: string | null;
  doc: NotebookDoc | null;
  connected: boolean;
  /** Celda seleccionada y si se está escribiendo en ella (modo edición de Jupyter). */
  activeId: string | null;
  editing: boolean;
  /** Por dónde entra el cursor al pasar de celda con las flechas. */
  entry: "start" | "end";
  problem: NotebookProblem | null;
  /** Últimas celdas borradas, para deshacer. */
  trash: { cell: Pick<Cell, "type" | "source">; after: string | null }[];

  open: (id: string) => void;
  close: () => Promise<void>;
  /** Con la vista oculta se suelta el canal; al volver llega sólo lo que falta. */
  setVisible: (visible: boolean) => void;
  select: (id: string | null, editing?: boolean, entry?: "start" | "end") => void;
  write: (id: string, source: string) => void;
  flush: () => Promise<void>;
  settle: (id: string, keep: "mine" | "theirs") => void;
  insert: (type: CellType, after: string | null, source?: string, editing?: boolean) => void;
  remove: (id: string) => void;
  undoRemove: () => void;
  move: (id: string, delta: -1 | 1) => void;
  setType: (id: string, type: CellType) => void;
  clearOutputs: () => void;
  resolve: (id: string, accept: boolean) => Promise<void>;
  run: (ids: string[]) => Promise<void>;
  kernel: (action: "start" | "stop" | "restart" | "interrupt") => Promise<void>;
  setAuto: (enabled: boolean) => Promise<boolean>;
  rename: (name: string) => Promise<void>;
  linkChat: (sessionId: string | null) => Promise<void>;
  setProblem: (problem: NotebookProblem | null) => void;
}

let socket: WebSocket | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let attempts = 0;
let wanted = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let applyTimer: ReturnType<typeof setTimeout> | null = null;
let inbox: NotebookEvent[] = [];
let chain: Promise<unknown> = Promise.resolve();

export const useNotebook = create<NotebookState>((set, get) => {
  const fail = (e: unknown) => {
    const known = e instanceof NotebookApiError;
    set({ problem: { code: known ? (e.code ?? String(e.status)) : "error", message: e instanceof Error ? e.message : String(e) } });
  };

  function enqueue<T>(job: () => Promise<T>): Promise<T | undefined> {
    const next = chain.then(job).catch((e) => {
      fail(e);
      return undefined;
    });
    chain = next;
    return next;
  }

  const applyInbox = () => {
    applyTimer = null;
    const events = inbox;
    inbox = [];
    set((s) => {
      let doc = s.doc;
      let problem = s.problem;
      for (const e of events) {
        if (e.type === "notice") problem = e.code !== "save_recovered" ? { code: e.code, message: e.message ?? "" } : problem?.code === "save_failed" ? null : problem;
        doc = applyEvent(doc, e, CLIENT_ID);
      }
      const stillThere = doc?.cells.some((c) => c.id === s.activeId);
      return { doc, problem, ...(stillThere ? {} : { activeId: doc?.cells[0]?.id ?? null, editing: false }) };
    });
  };

  const connect = () => {
    const id = get().openId;
    if (!wanted || !id || socket) return;
    let url: string;
    try {
      const doc = get().doc;
      url = pipelineWsUrl(`/api/notebooks/${id}/ws${doc ? `?epoch=${doc.epoch}&after=${doc.seq}` : ""}`);
    } catch {
      return; // sin sesión: `fetchWithAuth` ya manda al login
    }
    const ws = new WebSocket(url);
    socket = ws;
    ws.onopen = () => {
      attempts = 0;
      set({ connected: true });
    };
    ws.onmessage = (m) => {
      const e = JSON.parse(m.data as string) as NotebookEvent | { type: "ping" } | { type: "error"; code: string; message: string };
      if (e.type === "ping" || socket !== ws) return;
      if (e.type === "error") {
        set({ problem: { code: e.code, message: e.message } });
        wanted = false;
        return;
      }
      inbox.push(e as NotebookEvent);
      applyTimer ??= setTimeout(applyInbox, APPLY_MS);
    };
    ws.onclose = () => {
      if (socket !== ws) return;
      socket = null;
      set({ connected: false });
      if (!wanted) return;
      const wait = RETRY_MS[Math.min(attempts++, RETRY_MS.length - 1)];
      retry = setTimeout(() => {
        // Una lectura por REST antes de volver: renueva el token caducado y descubre si ya no existe.
        void notebooksApi.read(id).then(connect, (e) => {
          if (e instanceof NotebookApiError && e.status === 404) fail(e);
          else {
            socket = null;
            ws.onclose?.(new CloseEvent("close"));
          }
        });
      }, wait);
    };
  };

  const disconnect = () => {
    wanted = false;
    if (retry) clearTimeout(retry);
    retry = null;
    const ws = socket;
    socket = null;
    ws?.close();
    if (applyTimer) {
      clearTimeout(applyTimer);
      applyInbox();
    }
    set({ connected: false });
  };

  const patch = (id: string, fn: (c: Cell) => Cell) =>
    set((s) => (s.doc ? { doc: { ...s.doc, cells: s.doc.cells.map((c) => (c.id === id ? fn(c) : c)) } } : {}));

  /** Manda los borradores. Los que chocan se marcan y esperan al usuario: ni se pierden ni pisan nada. */
  const save = async () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    const doc = get().doc;
    const dirty = doc?.cells.filter((c) => c.draft !== undefined && c.draft !== c.source && !c.conflict) ?? [];
    if (!doc || dirty.length === 0) return;
    const sent = new Map(dirty.map((c) => [c.id, shownSource(c)]));
    const ops: NotebookOp[] = dirty.map((c) => ({ op: "edit", id: c.id, source: shownSource(c), base_sha: c.sha }));
    const out = await notebooksApi.ops(doc.id, ops, CLIENT_ID);
    const clash = new Map(out.conflicts.map((c) => [c.id, c]));
    for (const [id, source] of sent) {
      const theirs = clash.get(id);
      patch(id, (c) => {
        if (theirs) return { ...c, source: theirs.source, sha: theirs.sha, conflict: true };
        // Un evento posterior ya pudo traer otro código: entonces manda ése y no este eco.
        const saved = out.shas[id] ? { ...c, source, sha: out.shas[id] } : c;
        return saved.draft === source ? { ...saved, draft: undefined } : saved;
      });
    }
  };

  const command = (op: NotebookOp) =>
    enqueue(async () => {
      await save();
      const id = get().openId;
      if (id) await notebooksApi.ops(id, [op], CLIENT_ID);
    });

  return {
    openId: null, doc: null, connected: false, activeId: null, editing: false, entry: "end", problem: null, trash: [],

    open: (id) => {
      if (get().openId === id) return;
      disconnect();
      inbox = [];
      set({ openId: id, doc: null, activeId: null, editing: false, problem: null, trash: [] });
      wanted = true;
      attempts = 0;
      connect();
    },
    close: async () => {
      await enqueue(save);
      disconnect();
      set({ openId: null, doc: null, activeId: null, editing: false, problem: null, trash: [] });
    },
    setVisible: (visible) => {
      if (!get().openId) return;
      if (!visible) {
        void enqueue(save).then(disconnect);
      } else if (!wanted) {
        wanted = true;
        connect();
      }
    },

    select: (id, editing = false, entry = "end") => set({ activeId: id, editing, entry }),
    write: (id, source) => {
      patch(id, (c) => ({ ...c, draft: source === c.source ? undefined : source }));
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => void enqueue(save), SAVE_MS);
    },
    flush: async () => {
      await enqueue(save);
    },
    settle: (id, keep) => {
      patch(id, (c) => ({ ...c, conflict: false, draft: keep === "mine" ? c.draft : undefined }));
      if (keep === "mine") void enqueue(save);
    },

    insert: (type, after, source = "", editing = true) => {
      const id = newCellId();
      void command({ op: "insert", after, type, source, id }).then(() => {
        const settle = (tries: number) => {
          if (get().doc?.cells.some((c) => c.id === id)) set({ activeId: id, editing });
          else if (tries > 0) setTimeout(() => settle(tries - 1), 30);
        };
        settle(20);
      });
    },
    remove: (id) => {
      const cells = get().doc?.cells ?? [];
      const at = cells.findIndex((c) => c.id === id);
      if (at < 0) return;
      const cell = cells[at];
      const neighbour = cells[at + 1] ?? cells[at - 1];
      set((s) => ({
        activeId: neighbour?.id ?? null, editing: false,
        trash: shownSource(cell).trim()
          ? [...s.trash.slice(-9), { cell: { type: cell.type, source: shownSource(cell) }, after: cells[at - 1]?.id ?? null }]
          : s.trash,
      }));
      void command({ op: "delete", id });
    },
    undoRemove: () => {
      const last = get().trash.at(-1);
      if (!last) return;
      set((s) => ({ trash: s.trash.slice(0, -1) }));
      const after = get().doc?.cells.some((c) => c.id === last.after) ? last.after : null;
      get().insert(last.cell.type, after, last.cell.source, false);
    },
    move: (id, delta) => {
      const cells = get().doc?.cells ?? [];
      const at = cells.findIndex((c) => c.id === id);
      const to = at + delta;
      if (at < 0 || to < 0 || to >= cells.length) return;
      void command({ op: "move", id, after: delta === 1 ? cells[to].id : (cells[to - 1]?.id ?? null) });
    },
    setType: (id, type) => void command({ op: "type", id, type }),
    clearOutputs: () => void command({ op: "clear" }),
    resolve: async (id, accept) => {
      const proposal = get().doc?.cells.find((c) => c.id === id)?.proposal;
      if (!proposal) return;
      const sha = accept ? await sha256(proposal.source) : undefined;
      await command({ op: "resolve", id, accept, ...(sha ? { base_sha: sha } : {}) });
    },

    run: async (ids) => {
      await enqueue(async () => {
        await save();
        const { openId, doc } = get();
        if (!openId || !doc) return;
        if (doc.cells.some((c) => ids.includes(c.id) && c.conflict)) {
          throw new NotebookApiError("", 409, "conflicto");
        }
        await notebooksApi.run(openId, ids);
        set({ problem: null });
      });
    },
    kernel: async (action) => {
      const id = get().openId;
      if (!id) return;
      try {
        // Fuera de la fila: interrumpir no puede esperar detrás de un guardado.
        await notebooksApi.kernel(id, action);
        set({ problem: null });
      } catch (e) {
        fail(e);
      }
    },
    setAuto: async (enabled) => {
      const id = get().openId;
      if (!id) return false;
      try {
        const kernel: Kernel = await notebooksApi.auto(id, enabled);
        set((s) => (s.doc ? { doc: { ...s.doc, kernel }, problem: null } : {}));
        return true;
      } catch (e) {
        fail(e);
        return false;
      }
    },
    rename: async (name) => {
      const id = get().openId;
      if (!id) return;
      try {
        const out = await notebooksApi.patch(id, { name });
        set((s) => (s.doc ? { doc: { ...s.doc, name: out.name } } : {}));
      } catch (e) {
        fail(e);
      }
    },
    linkChat: async (sessionId) => {
      const id = get().openId;
      if (!id) return;
      const out = await notebooksApi.patch(id, { chat_session_id: sessionId });
      set((s) => (s.doc?.id === id ? { doc: { ...s.doc, chatSessionId: out.chat_session_id } } : {}));
    },
    setProblem: (problem) => set({ problem }),
  };
});

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
