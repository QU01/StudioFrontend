// Diagnóstico de la plataforma (ADR 0008 · D-189, D-211; ARN-42; backend 11-19, UI 11-34).
//
// Cliente de `GET /api/system/platform-health` (informe en nueve grupos + evaluación de extremo a
// extremo de un modelo de juguete) y de `GET /api/system/ping`, lectura DEFENSIVA del informe y el
// pequeño motor de estados que usa *Ajustes → Diagnóstico de la plataforma*.
//
// Degrada igual que `pythonPackages.ts`: nunca lanza; los errores vuelven como datos con el
// `detail` del backend. El panel existe precisamente para cuando algo falla —incluido QUO—, así
// que no depende del agente ni del WS: sólo del REST del backend.
//
// D-189: la evaluación de extremo a extremo arranca el sandbox; nada de aquí se llama al montar.

import { fetchWithAuth } from "./auth";
import { API_BASE, _detail } from "./agent-api";

// ── Tipos del informe (espejo de `platform_health.collect_report`) ────────────────────────

export type HealthStatus = "ok" | "warn" | "err" | "missing";

export interface HealthItem {
  component: string;
  /** El backend manda texto o número; aquí siempre texto listo para pintar. */
  value: string;
  status: HealthStatus;
  /** Motivo literal del backend (se pinta íntegro y escapado). */
  reason: string | null;
}

export interface HealthGroup {
  id: string;
  /** Etiqueta del backend; la UI usa la suya traducida para los nueve ids conocidos. */
  label: string;
  items: HealthItem[];
}

export interface HealthE2e {
  /** `true` evaluó bien, `false` falló, `null` no se ejecutó en esta llamada. */
  ok: boolean | null;
  ms: number | null;
  error: string | null;
}

export interface PlatformHealthReport {
  generated_at: string | null;
  /** En el orden de `HEALTH_GROUP_ORDER` (los ids desconocidos, al final). */
  groups: HealthGroup[];
  packages_to_reinstall: string[];
  e2e: HealthE2e;
  /** El JSON tal cual llegó: es lo que copia `Copiar informe`. */
  raw: unknown;
}

/** Los nueve grupos en el orden del UI-SPEC §S9.2 (el mismo de `HEALTH_GROUPS` del backend). */
export const HEALTH_GROUP_ORDER = [
  "versions",
  "runtime",
  "interpreters",
  "modules",
  "packages",
  "engines",
  "services",
  "open_work",
  "e2e",
] as const;

export type HealthGroupId = (typeof HEALTH_GROUP_ORDER)[number];

// ── Lectura defensiva ────────────────────────────────────────────────────────────────────

function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

const STATUSES: ReadonlySet<string> = new Set(["ok", "warn", "err", "missing"]);

function valueText(v: unknown): string {
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v === null || v === undefined) return "—";
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

function parseItem(v: unknown): HealthItem | null {
  const r = asRecord(v);
  if (!r) return null;
  const component = str(r.component);
  if (!component) return null;
  const status = str(r.status);
  return {
    component,
    value: valueText(r.value),
    // Un estado que no conocemos no se disfraza de `ok`: se enseña como «revisar».
    status: status && STATUSES.has(status) ? (status as HealthStatus) : "warn",
    reason: str(r.reason),
  };
}

function groupRank(id: string): number {
  const i = (HEALTH_GROUP_ORDER as readonly string[]).indexOf(id);
  return i < 0 ? HEALTH_GROUP_ORDER.length : i;
}

/** Informe desde el JSON del REST, o `null` si no trae ni una lista de grupos legible. */
export function parsePlatformHealth(raw: unknown): PlatformHealthReport | null {
  const r = asRecord(raw);
  if (!r || !Array.isArray(r.groups)) return null;
  const groups: HealthGroup[] = [];
  for (const gRaw of r.groups) {
    const gr = asRecord(gRaw);
    const id = gr ? str(gr.id) : null;
    if (!gr || !id) continue;
    groups.push({
      id,
      label: str(gr.label) ?? id,
      items: Array.isArray(gr.items)
        ? gr.items.map(parseItem).filter((it): it is HealthItem => it !== null)
        : [],
    });
  }
  // Orden estable del UI-SPEC, dé el backend el orden que dé.
  groups.sort((a, b) => groupRank(a.id) - groupRank(b.id));
  const e2eRaw = asRecord(r.e2e);
  return {
    generated_at: str(r.generated_at),
    groups,
    packages_to_reinstall: strList(r.packages_to_reinstall),
    e2e: {
      ok: typeof e2eRaw?.ok === "boolean" ? e2eRaw.ok : null,
      ms: num(e2eRaw?.ms),
      error: str(e2eRaw?.error),
    },
    raw,
  };
}

// ── Cliente REST (`/api/system/platform-health`, `/api/system/ping`) ─────────────────────

const BASE = `${API_BASE}/api/system`;
const NO_BACKEND = "No connection with the backend";

/**
 * GET /platform-health — diagnóstico completo (tarda lo que tarde en arrancar un worker del
 * sandbox, ~2,5 s). Nunca lanza: `{error}` con el `detail` del backend o `NO_BACKEND`.
 */
export async function fetchPlatformHealth(): Promise<PlatformHealthReport | { error: string }> {
  try {
    const res = await fetchWithAuth(`${BASE}/platform-health`);
    if (!res.ok) return { error: await _detail(res, `HTTP ${res.status}`) };
    const report = parsePlatformHealth(await res.json().catch(() => null));
    return report ?? { error: "Unexpected response from the backend" };
  } catch {
    return { error: NO_BACKEND };
  }
}

export interface PingResult {
  ok: true;
  /** Tiempo de proceso en el backend. */
  latency_ms: number;
  /** Ida y vuelta medido aquí. */
  roundtrip_ms: number;
  ts: string | null;
  backend_version: string | null;
}

/** GET /ping — latido del backend; no toca el sandbox. Nunca lanza. */
export async function pingBackend(): Promise<PingResult | { error: string }> {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  try {
    const res = await fetchWithAuth(`${BASE}/ping`);
    if (!res.ok) return { error: await _detail(res, `HTTP ${res.status}`) };
    const data = asRecord(await res.json().catch(() => null));
    if (!data || data.ok !== true) return { error: "Unexpected response from the backend" };
    const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
    return {
      ok: true,
      latency_ms: num(data.latency_ms) ?? 0,
      roundtrip_ms: Math.max(0, t1 - t0),
      ts: str(data.ts),
      backend_version: str(data.backend_version),
    };
  } catch {
    return { error: NO_BACKEND };
  }
}

// ── Estados del panel ────────────────────────────────────────────────────────────────────

export interface HealthPanelState {
  /** `idle`: nunca ejecutado (sólo intro + botón) · `running` · `done` · `failed`. */
  phase: "idle" | "running" | "done" | "failed";
  report: PlatformHealthReport | null;
  /** Epoch ms de la última ejecución completada. */
  ranAt: number | null;
  error: string | null;
}

export const INITIAL_HEALTH_STATE: HealthPanelState = { phase: "idle", report: null, ranAt: null, error: null };

/**
 * Ejecuta el diagnóstico SOLO cuando se llama (el botón del panel, D-189): publica `running`
 * (con el informe anterior a la vista) y después `done` o `failed`. Un fallo de la llamada no
 * deja un informe viejo a la vista: diría que todo va bien cuando el backend ni responde.
 */
export async function runPlatformHealth(
  prev: HealthPanelState,
  onState: (state: HealthPanelState) => void,
  now: () => number = Date.now,
): Promise<HealthPanelState> {
  onState({ phase: "running", report: prev.report, ranAt: prev.ranAt, error: null });
  const res = await fetchPlatformHealth();
  const next: HealthPanelState =
    "error" in res
      ? { phase: "failed", report: null, ranAt: null, error: res.error }
      : { phase: "done", report: res, ranAt: now(), error: null };
  onState(next);
  return next;
}
