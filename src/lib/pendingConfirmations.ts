// Confirmaciones HITL persistentes (ADR 0008 · 11-13 backend, 11-22 UI; D-187, D-115, C-12,
// C-15, C-16; ARN-41).
//
// Tipos del registro de confirmaciones del backend (`<sesión>/.quasar/confirmations.json`), su
// cliente REST y las funciones PURAS con las que el store reconstruye las tarjetas al reabrir un
// chat y formatea la cuenta atrás.
//
// La regla que manda aquí es la misma que justificaba descartar `tool_confirmation` en replay:
// NUNCA se ofrece un botón que no puede funcionar. Una entrada del historial nace `legacy` (sin
// botones) y SÓLO pasa a viva si el registro dice `pending` para su `confirmation_id` (T-11-22-01).
// El cliente degrada como el resto de `agent-api.ts`: nunca lanza; sin registro legible, todo lo
// del historial sigue `legacy`, que es la dirección segura del fallo.

import { fetchWithAuth } from "./auth";
import { API_BASE } from "./agent-api";

// ── Tipos (espejo de `ConfirmationRecord.snapshot()` del backend) ───────────────────────

export type ConfirmationStatus = "pending" | "approved" | "denied" | "expired";

/** `foreground` bloquea el turno (la tool espera); `pending` no: el agente sigue trabajando. */
export type ConfirmationMode = "foreground" | "pending";

export interface ConfirmationSnapshot {
  confirmation_id: string;
  session_id: string;
  tool: string;
  agent: string;
  task_id: string | null;
  args_summary?: string;
  hint?: string;
  payload?: unknown;
  mode: ConfirmationMode;
  /** ISO-8601 UTC. */
  created_at: string;
  /** ISO-8601 UTC. */
  expires_at: string;
  status: ConfirmationStatus;
  decided_at?: string | null;
  result?: unknown;
}

/**
 * Metadatos de una confirmación en el store (mapa por id). `legacy` = vista en el historial pero
 * ausente del registro: no se puede responder.
 */
export interface ConfirmationState {
  id: string;
  tool: string;
  agent: string;
  taskId: string | null;
  mode: ConfirmationMode;
  createdAt: string | null;
  expiresAt: string | null;
  status: ConfirmationStatus | "legacy";
}

/** Estado de una entrada `hitl` del stream. */
export type HitlEntryStatus = "pending" | "approved" | "rejected" | "expired" | "legacy";
/** Estado de una entrada `plan_confirm` del stream (su aprobación se llama «confirmed»). */
export type PlanConfirmEntryStatus = "pending" | "confirmed" | "rejected" | "expired" | "legacy";

/** HITL por clase de consecuencia (D-93): `tool_confirmation` SIN `payload.plan`. */
export interface HitlStreamEntry {
  kind: "hitl";
  id: string;
  confirmId: string;
  tool: string;
  hint: string;
  status: HitlEntryStatus;
  /**
   * Payload crudo del tool_confirmation. Para `run_workspace_command` trae el comando, el cwd y
   * el fichero ÍNTEGRO que el humano debe leer antes de aprobar (D-115) — sin él, la card es un
   * "Aprobar" sin material que revisar, que es justo lo que D-117 deja como único riesgo.
   */
  payload?: Record<string, unknown>;
  ts: number;
}

/** Plan parseado editable (D-89): `tool_confirmation` CON `payload.plan`. */
export interface PlanConfirmStreamEntry {
  kind: "plan_confirm";
  id: string;
  confirmId: string;
  plan: Record<string, unknown>;
  status: PlanConfirmEntryStatus;
  ts: number;
}

export type ConfirmStreamEntry = HitlStreamEntry | PlanConfirmStreamEntry;

const STATUSES: ReadonlySet<string> = new Set(["pending", "approved", "denied", "expired"]);
/** Estados de ENTRADA que ya son una decisión: nunca retroceden a `pending`. */
const DECIDED_ENTRY: ReadonlySet<string> = new Set(["approved", "confirmed", "rejected", "expired"]);

export function isConfirmationStatus(x: unknown): x is ConfirmationStatus {
  return typeof x === "string" && STATUSES.has(x);
}

export function isConfirmationSnapshot(x: unknown): x is ConfirmationSnapshot {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.confirmation_id === "string" &&
    o.confirmation_id !== "" &&
    typeof o.tool === "string" &&
    isConfirmationStatus(o.status)
  );
}

function isConfirmEntry(e: { kind: string }): e is ConfirmStreamEntry {
  return e.kind === "hitl" || e.kind === "plan_confirm";
}

/** `payload.plan` objeto ⇒ la confirmación es un plan editable (misma regla que el reductor). */
export function planOf(payload: unknown): Record<string, unknown> | null {
  if (!payload || typeof payload !== "object") return null;
  const plan = (payload as Record<string, unknown>).plan;
  return plan && typeof plan === "object" && !Array.isArray(plan) ? (plan as Record<string, unknown>) : null;
}

function recordOf(payload: unknown): Record<string, unknown> | undefined {
  return payload && typeof payload === "object" && !Array.isArray(payload)
    ? (payload as Record<string, unknown>)
    : undefined;
}

/** Estado del registro ⇒ estado de la entrada del stream según su tipo. */
export function entryStatusFor(kind: "hitl", status: ConfirmationStatus): HitlEntryStatus;
export function entryStatusFor(kind: "plan_confirm", status: ConfirmationStatus): PlanConfirmEntryStatus;
export function entryStatusFor(
  kind: ConfirmStreamEntry["kind"],
  status: ConfirmationStatus,
): HitlEntryStatus | PlanConfirmEntryStatus;
export function entryStatusFor(
  kind: ConfirmStreamEntry["kind"],
  status: ConfirmationStatus,
): HitlEntryStatus | PlanConfirmEntryStatus {
  if (status === "denied") return "rejected";
  if (status === "approved") return kind === "plan_confirm" ? "confirmed" : "approved";
  return status;
}

export function stateFromSnapshot(s: ConfirmationSnapshot): ConfirmationState {
  return {
    id: s.confirmation_id,
    tool: s.tool,
    agent: s.agent || "quo",
    taskId: s.task_id ?? null,
    mode: s.mode === "pending" ? "pending" : "foreground",
    createdAt: s.created_at || null,
    expiresAt: s.expires_at || null,
    status: s.status,
  };
}

function entryFromSnapshot(s: ConfirmationSnapshot): ConfirmStreamEntry {
  const ts = Date.parse(s.created_at);
  const plan = planOf(s.payload);
  if (plan) {
    return {
      kind: "plan_confirm",
      id: `confirm-${s.confirmation_id}`,
      confirmId: s.confirmation_id,
      plan,
      status: entryStatusFor("plan_confirm", s.status),
      ts: Number.isFinite(ts) ? ts : 0,
    };
  }
  return {
    kind: "hitl",
    id: `confirm-${s.confirmation_id}`,
    confirmId: s.confirmation_id,
    tool: s.tool,
    hint: s.hint ?? "",
    status: entryStatusFor("hitl", s.status),
    payload: recordOf(s.payload),
    ts: Number.isFinite(ts) ? ts : 0,
  };
}

/**
 * Reconcilia las entradas del stream con el registro, por `confirmation_id` (D-187, S7.3). PURA.
 *
 * - Entrada presente en el registro ⇒ toma su estado real (`pending` ⇒ viva con botones;
 *   `approved`/`denied`/`expired` ⇒ colapsada). Una decisión ya tomada en este cliente no
 *   retrocede a `pending` por un registro leído antes de que llegara.
 * - Entrada ausente del registro ⇒ se queda como está: las del historial nacen `legacy` (sin
 *   botones) y las vivas del WS siguen vivas (p. ej. tarjetas de un runtime que aún no registra).
 * - `pending` del registro sin entrada (una tarea en segundo plano, D-187) ⇒ se añade al final.
 *   Las terminales sin entrada no se añaden: son historia que el chat no pintaba.
 */
export function reconcileConfirmations<E extends { kind: string }>(
  entries: readonly E[],
  snapshots: readonly ConfirmationSnapshot[],
  current: Readonly<Record<string, ConfirmationState>> = {},
): { entries: Array<E | ConfirmStreamEntry>; confirmations: Record<string, ConfirmationState> } {
  const byId = new Map<string, ConfirmationSnapshot>();
  for (const s of snapshots) if (isConfirmationSnapshot(s)) byId.set(s.confirmation_id, s);

  const confirmations: Record<string, ConfirmationState> = { ...current };
  for (const s of byId.values()) {
    const prev = confirmations[s.confirmation_id];
    if (prev && prev.status !== "pending" && prev.status !== "legacy" && s.status === "pending") continue;
    confirmations[s.confirmation_id] = stateFromSnapshot(s);
  }

  const seen = new Set<string>();
  const out: Array<E | ConfirmStreamEntry> = entries.map((e) => {
    if (!isConfirmEntry(e)) return e;
    seen.add(e.confirmId);
    const s = byId.get(e.confirmId);
    if (!s) return e;
    const next = entryStatusFor(e.kind, s.status);
    if (next === e.status) return e;
    if (DECIDED_ENTRY.has(e.status) && s.status === "pending") return e;
    return { ...e, status: next } as ConfirmStreamEntry;
  });
  for (const s of byId.values()) {
    if (s.status === "pending" && !seen.has(s.confirmation_id)) out.push(entryFromSnapshot(s));
  }
  return { entries: out, confirmations };
}

/**
 * Aplica un `confirmation_update` del WS (`{id, status}`) al mapa y a las entradas. PURA.
 * Un estado desconocido o un id que no está en ningún sitio no cambia nada.
 */
export function applyConfirmationUpdate<E extends { kind: string }>(
  entries: readonly E[],
  confirmations: Readonly<Record<string, ConfirmationState>>,
  id: string,
  status: ConfirmationStatus,
): { entries: Array<E | ConfirmStreamEntry>; confirmations: Record<string, ConfirmationState> } {
  const prev = confirmations[id];
  const nextMap: Record<string, ConfirmationState> = prev
    ? { ...confirmations, [id]: { ...prev, status } }
    : { ...confirmations };
  const out: Array<E | ConfirmStreamEntry> = entries.map((e) => {
    if (!isConfirmEntry(e) || e.confirmId !== id) return e;
    const next = entryStatusFor(e.kind, status);
    return next === e.status ? e : ({ ...e, status: next } as ConfirmStreamEntry);
  });
  return { entries: out, confirmations: nextMap };
}

// ── Cliente REST ─────────────────────────────────────────────────────────────────────────

/** GET /api/agent/sessions/{sid}/confirmations — registro de la sesión; `[]` si falla. */
export async function listSessionConfirmations(sessionId: string): Promise<ConfirmationSnapshot[]> {
  try {
    const res = await fetchWithAuth(
      `${API_BASE}/api/agent/sessions/${encodeURIComponent(sessionId)}/confirmations`,
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { confirmations?: unknown[] };
    return Array.isArray(data?.confirmations) ? data.confirmations.filter(isConfirmationSnapshot) : [];
  } catch {
    return [];
  }
}

// ── Cuenta atrás (S7.1) ──────────────────────────────────────────────────────────────────

const MIN_MS = 60_000;
const HOUR_MS = 60 * MIN_MS;

/** Duración con la plantilla de §S7.1, igual en en/es: `{h} h {m} min` · `{m} min` · `{s} s`. */
export function formatRemaining(ms: number): string {
  const v = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  if (v >= HOUR_MS) {
    const h = Math.floor(v / HOUR_MS);
    const m = Math.floor((v - h * HOUR_MS) / MIN_MS);
    return `${h} h ${m} min`;
  }
  if (v >= MIN_MS) return `${Math.floor(v / MIN_MS)} min`;
  return `${Math.floor(v / 1000)} s`;
}

export type RemainingTone = "dim" | "warn" | "err";

/** `--ink-dim` > 1 h · `--warning` ≤ 1 h · `--error` < 5 min. */
export function remainingTone(ms: number): RemainingTone {
  if (ms > HOUR_MS) return "dim";
  if (ms >= 5 * MIN_MS) return "warn";
  return "err";
}

/** Refresco de la cuenta atrás: 60 s si > 1 h, 15 s si ≤ 1 h, 1 s sólo en el último minuto. */
export function refreshIntervalMs(ms: number): number {
  if (ms > HOUR_MS) return 60_000;
  if (ms > MIN_MS) return 15_000;
  return 1_000;
}
