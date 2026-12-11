// Tareas asíncronas de agente (ADR 0008 · 11-07 backend, 11-15 UI; D-184, D-185, D-186, D-188,
// D-210; ARN-37..40).
//
// Tipos del registro de tareas del backend, cliente REST de sus endpoints y el reductor PURO que
// mantiene UNA entrada del stream por tarea (actualización en sitio por `task_id`, el mismo
// patrón que `run_progress`: una delegación de media hora emite un `task_update` por cada tool
// call y apilar una fila por evento ahogaría el timeline).
//
// El cliente degrada igual que el resto de `agent-api.ts`: nunca lanza; las acciones devuelven
// `{error}` con el `detail` legible del backend (p. ej. el 409 de reanudar sin runtime).

import { fetchWithAuth } from "./auth";
import { API_BASE, _detail } from "./agent-api";

// ── Tipos (espejo de `TaskRecord.snapshot()` del backend) ───────────────────────────────

export type TaskStatus =
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted"
  | "budget_exhausted"
  | "waiting";

export type TaskKind = "delegation" | "iterate" | "cycle";

/** Una fila de la lista de ciclos de una iteración (D-188). */
export interface TaskCycleRow {
  n: number;
  status: string;
  summary: string;
  task_id: string | null;
}

/** Estado de una iteración: ciclo actual, tope y condición de parada tal cual (D-188). */
export interface TaskCycle {
  k: number;
  max: number;
  stop_condition: string;
  /** `null` mientras no se ha evaluado tras un ciclo. */
  stop_met: boolean | null;
  cycles: TaskCycleRow[];
}

export interface TaskArtifact {
  kind: string;
  ref: string;
}

export interface TaskSnapshot {
  task_id: string;
  session_id: string;
  agent: string;
  kind: TaskKind;
  brief: string;
  mode: string;
  status: TaskStatus;
  created_at: string;
  updated_at: string;
  max_seconds: number;
  max_tool_calls: number;
  used_seconds: number;
  used_tool_calls: number;
  parent_id: string | null;
  resume_from: string | null;
  resumed_as: string | null;
  report: string | null;
  partial: boolean;
  reason: string | null;
  artifacts: TaskArtifact[];
  last_activity: { tool: string; ts: string } | null;
  moved_async_after_s: number | null;
  cycle: TaskCycle | null;
}

/** Un evento del diario `.quasar/tasks/<id>.jsonl` (D-185). Campos según `type`. */
export interface TaskLogEvent {
  seq?: number;
  ts?: string;
  /** `start` · `tool_call` · `text` · `artifact` · `end` · `resumed` · … */
  type: string;
  tool?: string;
  duration_s?: number;
  result?: unknown;
  text?: string;
  status?: string;
  reason?: string | null;
  [key: string]: unknown;
}

export interface TaskLogPage {
  events: TaskLogEvent[];
  /** `null` al final del diario. */
  next_offset: number | null;
  total: number;
}

/** Ajustes del chat que guarda el backend en `.quasar/settings.json` (D-210). */
export interface SessionAgentSettings {
  auto_resume_on_task_done: boolean;
  /** Modo auto EXPERIMENTAL: QUO encadena turnos sin aprobaciones durante `auto_mode_hours`. */
  auto_mode: boolean;
  auto_mode_hours: number;
  /** El backend lo permite (kill switch `QUASAR_AUTO_MODE`) y su tope de horas. */
  auto_mode_available: boolean;
  auto_mode_max_hours: number;
  auto_mode_status: AutoModeStatus | null;
}

/** Estado del objetivo en curso del modo auto (`GET …/settings` y evento `auto_mode_state`). */
export interface AutoModeStatus {
  enabled: boolean;
  active: boolean;
  hours: number;
  remaining_s: number | null;
  turns: number;
  approvals?: number;
  finished: string | null;
}

/** Aviso global de que el modo auto de un chat cambió (interruptores y franja se sincronizan). */
export const AUTO_MODE_SETTING_EVENT = "quasar:auto-mode-setting";

export function notifyAutoModeSetting(sessionId: string, on: boolean): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(AUTO_MODE_SETTING_EVENT, { detail: { sessionId, on } }));
}

/** Lo que se puede enviar en un PUT: sólo los campos que cambian. */
export type SessionAgentSettingsPatch = Partial<
  Pick<SessionAgentSettings, "auto_resume_on_task_done" | "auto_mode" | "auto_mode_hours">
>;

function _settingsFrom(data: Partial<SessionAgentSettings> | null | undefined): SessionAgentSettings {
  const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : d);
  return {
    auto_resume_on_task_done: data?.auto_resume_on_task_done === true,
    auto_mode: data?.auto_mode === true,
    auto_mode_hours: num(data?.auto_mode_hours, 4),
    auto_mode_available: data?.auto_mode_available === true,
    auto_mode_max_hours: num(data?.auto_mode_max_hours, 72),
    auto_mode_status: data?.auto_mode_status ?? null,
  };
}

/** Estados en los que la tarea ya no avanza sola (los del backend, `TERMINAL_STATUSES`). */
export const TERMINAL_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set<TaskStatus>([
  "completed",
  "failed",
  "cancelled",
  "interrupted",
  "budget_exhausted",
]);

/** Estados cuyo informe se construye desde el diario: «Informe parcial» (D-185). */
export const PARTIAL_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set<TaskStatus>([
  "cancelled",
  "interrupted",
  "budget_exhausted",
]);

/** Estados desde los que el usuario puede reanudar (D-185). */
export const RESUMABLE_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set<TaskStatus>([
  "interrupted",
  "budget_exhausted",
]);

/**
 * Validación mínima de un snapshot que llega de la red (WS o REST) antes de reducirlo: sin
 * `task_id`/`session_id`/`status` string no hay tarjeta posible y se descarta.
 */
export function isTaskSnapshot(x: unknown): x is TaskSnapshot {
  if (typeof x !== "object" || x === null) return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.task_id === "string" &&
    o.task_id.length > 0 &&
    typeof o.session_id === "string" &&
    typeof o.status === "string"
  );
}

/** Id corto citable: sin el prefijo `task_` que ponen todos los ids del registro. */
export function shortTaskId(id: string): string {
  return id.replace(/^task_/, "").slice(0, 8);
}

// ── Entradas del stream ─────────────────────────────────────────────────────────────────

/** Entrada del stream de una tarea: sólo apunta al mapa `tasks[taskId]`, que es el que cambia. */
export interface TaskStreamEntry {
  kind: "task";
  id: string;
  taskId: string;
  ts: number;
}

/**
 * Aviso de sistema de fin de tarea (S6.3). El agente va en `taskAgent` y NO en `agent` a
 * propósito: el filtro por agente del cockpit oculta toda entrada que lleve `agent`, y este
 * aviso es un evento de sistema que nunca se esconde (UI-SPEC §S6.1).
 */
export interface TaskNoticeEntry {
  kind: "task_notice";
  id: string;
  taskId: string;
  taskAgent: string;
  status: string;
  autoResume: boolean;
  ts: number;
}

function tsOf(snapshot: TaskSnapshot): number {
  const t = Date.parse(snapshot.created_at);
  return Number.isFinite(t) ? t : 0;
}

/**
 * Reductor PURO de un `task_update`: guarda el snapshot en el mapa y garantiza UNA entrada
 * `task` por `task_id` (búsqueda desde el final: la tarea viva es lo más reciente). Si ya
 * existe no se toca (su `id` estable evita que React remonte la tarjeta); si no, se añade al
 * final. No muta sus argumentos.
 */
export function applyTaskUpdate<E extends { kind: string }>(
  entries: readonly E[],
  tasks: Readonly<Record<string, TaskSnapshot>>,
  snapshot: TaskSnapshot,
): { entries: (E | TaskStreamEntry)[]; tasks: Record<string, TaskSnapshot> } {
  const nextTasks = { ...tasks, [snapshot.task_id]: snapshot };
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i] as unknown as Partial<TaskStreamEntry>;
    if (e.kind === "task" && e.taskId === snapshot.task_id) {
      return { entries: [...entries], tasks: nextTasks };
    }
  }
  const entry: TaskStreamEntry = {
    kind: "task",
    id: `task-${snapshot.task_id}`,
    taskId: snapshot.task_id,
    ts: tsOf(snapshot),
  };
  return { entries: [...entries, entry], tasks: nextTasks };
}

/**
 * ¿Cita esta salida de tool la tarea? La tool que la lanza (`delegate_task`, `iterate`, la
 * reanudación por QUO…) devuelve `{"task_id": …}`, y el historial reproyectado conserva esa
 * salida: es lo único que ata la tarjeta a su sitio, porque el replay no trae horas.
 */
export function outputCitesTask(output: unknown, taskId: string): boolean {
  return typeof output === "string" && taskId.length > 0 && output.includes(taskId);
}

/** Tarea de la que desciende (reanudación o ciclo de una iteración): su tarjeta es el ancla de reserva. */
function predecessorOf(snapshot: TaskSnapshot): string | null {
  return snapshot.resume_from ?? snapshot.parent_id ?? null;
}

/**
 * Índice de la entrada tras la que va la tarjeta de `snapshot`: la PRIMERA tool cuya salida cita
 * su `task_id` (las lecturas posteriores —`get_task_result`, `list_tasks`— también lo citan, pero
 * siempre después de la que la lanzó) o, si no la hay (reanudada desde la tarjeta, sin tool), la
 * tarjeta de la tarea de la que desciende. -1 sin ancla.
 */
function anchorIndex(entries: readonly { kind: string }[], snapshot: TaskSnapshot): number {
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i] as { kind: string; output?: unknown };
    if (e.kind === "tool" && outputCitesTask(e.output, snapshot.task_id)) return i;
  }
  const previa = predecessorOf(snapshot);
  if (previa) {
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i] as unknown as Partial<TaskStreamEntry>;
      if (e.kind === "task" && e.taskId === previa) return i;
    }
  }
  return -1;
}

/**
 * Reconstrucción al reabrir un chat (D-184): siembra las tarjetas desde el registro del
 * backend, no desde el replay del WS. Se ordenan por `created_at` y se descartan las de otra
 * sesión (defensa en profundidad: la ruta ya filtra por sesión). Cada tarjeta NUEVA va en su
 * sitio cronológico —justo tras la tool que la lanzó, detrás de las tarjetas ya ancladas ahí—
 * y no apilada al final del hilo; sin ancla, al final como antes. Las que ya existen no se
 * mueven (en vivo `applyTaskUpdate` sigue añadiendo al final, donde está el usuario).
 */
export function seedTasks<E extends { kind: string }>(
  entries: readonly E[],
  tasks: Readonly<Record<string, TaskSnapshot>>,
  snapshots: readonly TaskSnapshot[],
  sessionId: string,
): { entries: (E | TaskStreamEntry)[]; tasks: Record<string, TaskSnapshot> } {
  const ordenadas = snapshots
    .filter((s) => isTaskSnapshot(s) && s.session_id === sessionId)
    .slice()
    .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
  const nextEntries: (E | TaskStreamEntry)[] = [...entries];
  const nextTasks: Record<string, TaskSnapshot> = { ...tasks };
  for (const s of ordenadas) {
    nextTasks[s.task_id] = s;
    const existe = nextEntries.some(
      (e) => e.kind === "task" && (e as TaskStreamEntry).taskId === s.task_id,
    );
    if (existe) continue;
    const entry: TaskStreamEntry = {
      kind: "task",
      id: `task-${s.task_id}`,
      taskId: s.task_id,
      ts: tsOf(s),
    };
    const ancla = anchorIndex(nextEntries, s);
    if (ancla < 0) {
      nextEntries.push(entry);
      continue;
    }
    let at = ancla + 1;
    while (at < nextEntries.length && nextEntries[at].kind === "task") at++;
    nextEntries.splice(at, 0, entry);
  }
  return { entries: nextEntries, tasks: nextTasks };
}

/**
 * Drawer del chat (D-184): reparte las tarjetas entre los mensajes con la MISMA regla que
 * `seedTasks` —tras el mensaje cuya tool cita la tarea, o junto a la tarea de la que
 * desciende—. Clave = id del mensaje tras el que va; `null` = al final del hilo (sin ancla,
 * o la tool aún corriendo en vivo). Cada lista, por `created_at`.
 */
export function placeTasksAfterMessages(
  messages: readonly { id: string; toolCalls?: readonly { output: string }[] }[],
  tasks: readonly TaskSnapshot[],
): Map<string | null, TaskSnapshot[]> {
  const ordenadas = [...tasks].sort((a, b) =>
    a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0,
  );
  const anclaDe = new Map<string, string | null>();
  const out = new Map<string | null, TaskSnapshot[]>();
  for (const t of ordenadas) {
    const msg = messages.find((m) => m.toolCalls?.some((tc) => outputCitesTask(tc.output, t.task_id)));
    const previa = predecessorOf(t);
    const ancla = msg ? msg.id : previa && anclaDe.has(previa) ? anclaDe.get(previa)! : null;
    anclaDe.set(t.task_id, ancla);
    const lista = out.get(ancla);
    if (lista) lista.push(t);
    else out.set(ancla, [t]);
  }
  return out;
}

// ── Cliente REST (`/api/agent/sessions/{sid}/tasks…`, `/settings`) ──────────────────────

function base(sessionId: string): string {
  return `${API_BASE}/api/agent/sessions/${encodeURIComponent(sessionId)}`;
}

/** GET …/tasks — tareas del chat (más recientes primero en el backend). Degrada a []. */
export async function listSessionTasks(
  sessionId: string,
  opts: { status?: TaskStatus; limit?: number; offset?: number } = {},
): Promise<TaskSnapshot[]> {
  try {
    const q = new URLSearchParams();
    if (opts.status) q.set("status", opts.status);
    q.set("limit", String(opts.limit ?? 200));
    if (opts.offset) q.set("offset", String(opts.offset));
    const res = await fetchWithAuth(`${base(sessionId)}/tasks?${q.toString()}`);
    if (!res.ok) return [];
    const data = (await res.json()) as { tasks?: unknown[] };
    return Array.isArray(data?.tasks) ? data.tasks.filter(isTaskSnapshot) : [];
  } catch {
    return [];
  }
}

/** GET …/tasks/{tid}/log — diario paginado (D-185). */
export async function getTaskLog(
  sessionId: string,
  taskId: string,
  offset = 0,
  limit = 50,
): Promise<TaskLogPage | { error: string }> {
  try {
    const q = new URLSearchParams({ offset: String(offset), limit: String(limit) });
    const res = await fetchWithAuth(
      `${base(sessionId)}/tasks/${encodeURIComponent(taskId)}/log?${q.toString()}`,
    );
    if (!res.ok) return { error: await _detail(res, `HTTP ${res.status}`) };
    const data = (await res.json()) as Partial<TaskLogPage>;
    return {
      events: Array.isArray(data?.events) ? data.events : [],
      next_offset: typeof data?.next_offset === "number" ? data.next_offset : null,
      total: typeof data?.total === "number" ? data.total : 0,
    };
  } catch {
    return { error: "No connection with the backend" };
  }
}

async function postTaskAction(
  sessionId: string,
  taskId: string,
  action: "cancel" | "resume",
): Promise<TaskSnapshot | { error: string }> {
  try {
    const res = await fetchWithAuth(
      `${base(sessionId)}/tasks/${encodeURIComponent(taskId)}/${action}`,
      { method: "POST" },
    );
    if (!res.ok) return { error: await _detail(res, `HTTP ${res.status}`) };
    const data = (await res.json()) as unknown;
    return isTaskSnapshot(data) ? data : { error: "Unexpected response from the backend" };
  } catch {
    return { error: "No connection with the backend" };
  }
}

/** POST …/tasks/{tid}/cancel — 409 (con `detail`) si ya terminó. */
export function cancelTask(sessionId: string, taskId: string): Promise<TaskSnapshot | { error: string }> {
  return postTaskAction(sessionId, taskId, "cancel");
}

/**
 * POST …/tasks/{tid}/resume — lanza una tarea NUEVA con `resume_from` (D-185). Acción del
 * usuario, auditada en el backend; no escribe nada en el chat (C-9). 409 con `detail` si el
 * runtime no admite reanudar.
 */
export function resumeTask(sessionId: string, taskId: string): Promise<TaskSnapshot | { error: string }> {
  return postTaskAction(sessionId, taskId, "resume");
}

/** GET …/settings — `auto_resume_on_task_done` (false por defecto, D-210). Degrada a null. */
export async function getSessionSettings(sessionId: string): Promise<SessionAgentSettings | null> {
  try {
    const res = await fetchWithAuth(`${base(sessionId)}/settings`);
    if (!res.ok) return null;
    return _settingsFrom((await res.json()) as Partial<SessionAgentSettings>);
  } catch {
    return null;
  }
}

/** PUT …/settings — persiste los ajustes del chat. */
export async function putSessionSettings(
  sessionId: string,
  patch: SessionAgentSettingsPatch,
): Promise<SessionAgentSettings | { error: string }> {
  try {
    const res = await fetchWithAuth(`${base(sessionId)}/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) return { error: await _detail(res, `HTTP ${res.status}`) };
    return _settingsFrom((await res.json()) as Partial<SessionAgentSettings>);
  } catch {
    return { error: "No connection with the backend" };
  }
}
