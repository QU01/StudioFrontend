// Escenarios MDO desde la app: elegir un modelo, ver el plan, lanzar lo aprobado y seguirlo.
// Espejo de `services/mdo_scenarios/app_api.py` y `loop_model.py`. Lecturas tolerantes (null) para el sondeo.

import { API_BASE } from "./api";
import { fetchWithAuth, getAccessToken } from "./auth";
import { errorText } from "./cfdNative";

const BASE = `${API_BASE}/api/mdao/scenarios`;

export const SCENARIOS = ["evaluate", "sweep", "mesh_study", "verify_fine", "optimize"] as const;
export type ScenarioName = (typeof SCENARIOS)[number];

/** Cómo se escribe un campo: `tan` = en grados, y al modelo va la tangente; `scale` = por un factor. */
export interface FieldInput { unit: string; kind: "scale" | "tan"; factor: number }

export interface ScenLevel { name: string; engine: string; description: string; reason: string | null; aeroelastic: boolean }
export interface ScenModelRow { model: string; domain: string | null; levels: ScenLevel[]; reason: string | null }

export interface ScenTheta { name: string; unit: string; min: number; max: number; start: number | null; input: FieldInput }
export interface ScenModel {
  model: string;
  level: string;
  description: string;
  base: Record<string, unknown>;
  warnings: ScenNote[];
  scenarios: Record<ScenarioName, string | null>;
  reason: string | null;
  theta: ScenTheta[];
  qois: { name: string; unit: string }[];
  extras: string[];
  constraints: { constraint: string; quantity: string; op: string; limit: number }[];
  defaults: { max_hours: number; n_evals: number; max_sweep: number; "mesh.cell_ratio": number; "mesh.quantity": string };
}

export interface ScenNote { code: string; message: string }
export interface ScenValue { field: string; value: number | string | number[]; unit?: string }
export type ScenRequest =
  | { scenario: ScenarioName; model: string; level: string; title: string; values: ScenValue[] }
  | { scenario: "correct"; scenario_id: string };

export interface ScenPlan {
  request: { scenario: ScenarioName; model: string; theta?: Record<string, number>; sweep?: { theta: string } };
  interpretation: { field: string; value: number | string | number[]; unit?: string; origin: string }[];
  warnings: ScenNote[];
  budget: { max_hours: number; n_points: number | null; max_runs: number | null; n_evals: number | null; estimated_s: number | null; run_timeout_s: number };
  base: Record<string, unknown>;
  correction: { description: string; points: string[]; of: string } | null;
  plan_hash: string;
}

export interface ScenLink { kind: "cfd" | "fem"; mesh_run_id: string; run_id: string }
export interface ScenPoint {
  point_id: string;
  state: string;
  theta: Record<string, number> | null;
  values?: Record<string, number | null>;
  reason?: { code?: string; message?: string; stage?: string } | null;
  broken: string[] | null;
  elapsed_s: number | null;
  cells?: number | null;
  links: ScenLink[];
}

export interface ScenVerdict { status: "pass" | "warn" | "broken" | "no_data"; no_data: string[]; broken: string[]; doubts: string[]; notes: string[]; verified?: boolean }

export interface ScenStatus {
  scenario_id: string;
  scenario: ScenarioName;
  model: string;
  level: string;
  title: string | null;
  created_at: string;
  status: string;
  /** Por qué no hay valores aunque la corrida terminara (el modelo ya no se puede leer). */
  note?: string;
  launched: { kind: "batch" | "design_run"; id: string };
  request: { sweep?: { theta: string }; bounds?: Record<string, [number, number]>; theta?: Record<string, number> };
  progress?: Record<string, number | string | null>;
  elapsed_s?: number | null;
  remaining_s?: number | null;
  points?: ScenPoint[];
  study?: { ok: boolean; verdict?: string; quantity?: string; gci?: number | null; change?: number | null; error?: string };
  coarse?: { scenario_id: string; values: Record<string, number | null> } | null;
  correction?: { available: boolean; reason?: string; description?: string; points?: string[] };
  warnings?: ScenNote[];
  verdict?: ScenVerdict;
  recommended?: Record<string, unknown> | null;
  links?: ScenLink[];
  error?: string;
}

export interface ScenRow { scenario_id: string; scenario: ScenarioName; model: string; title: string | null; created_at: string; origin: string | null; status: string }

export interface LoopVariable { name: string; unit: string; value: number; lo: number; hi: number; input: FieldInput }
export interface LoopOption { job_id: string; title: string; created_at: string; variables: LoopVariable[]; blocked: Record<string, string>; reason: string | null }
export interface LoopModelMade { model: string; level: string; existing: boolean; flat: string[]; neighbours: string[] }

export const isActive = (status: string) => status === "queued" || status === "running";

// ── unidades de pantalla ─────────────────────────────────────────────────────

export const toModel = (v: number, i: FieldInput) => (i.kind === "tan" ? Math.tan((v * Math.PI) / 180) : v * i.factor);
export const fromModel = (v: number, i: FieldInput) => (i.kind === "tan" ? (Math.atan(v) * 180) / Math.PI : v / i.factor);

/** Número corto y sin ceros de más; lo que no es un número se ve como «—». */
export function show(v: unknown, digits = 5): string {
  return typeof v === "number" && Number.isFinite(v) ? String(Number(v.toPrecision(digits))) : "—";
}
export const withUnit = (text: string, unit: string) => (unit === "1" || !unit ? text : unit === "deg" ? `${text}°` : `${text} ${unit}`);
export const showTheta = (v: unknown, th: ScenTheta | undefined) => (typeof v === "number" && th ? withUnit(show(fromModel(v, th.input)), th.input.unit) : show(v));

// ── formulario ───────────────────────────────────────────────────────────────

/** Todo como se escribe, en unidades de pantalla. Un texto vacío es «el valor por defecto». */
export interface ScenForm {
  scenario: ScenarioName;
  title: string;
  theta: Record<string, string>;
  sweep: { theta: string; lo: string; hi: string; n: string };
  objective: Record<string, "" | "min" | "max">;
  bounds: Record<string, { lo: string; hi: string }>;
  limits: Record<string, { min: string; max: string }>;
  maxHours: string;
  nEvals: string;
  cellRatio: string;
}

const text = (v: number | null, i: FieldInput) => (v === null ? "" : show(fromModel(v, i), 6));

export function initialForm(m: ScenModel, scenario: ScenarioName = "evaluate"): ScenForm {
  const range = (th: ScenTheta) => ({ lo: text(th.min, th.input), hi: text(th.max, th.input) });
  const first = m.theta[0];
  return {
    scenario,
    title: "",
    theta: Object.fromEntries(m.theta.map((x) => [x.name, text(x.start, x.input)])),
    sweep: { theta: first.name, ...range(first), n: "5" },
    objective: {},
    bounds: Object.fromEntries(m.theta.map((x) => [x.name, range(x)])),
    limits: {},
    maxHours: "",
    nEvals: String(m.defaults.n_evals),
    cellRatio: String(m.defaults["mesh.cell_ratio"]),
  };
}

export function pickSweep(m: ScenModel, form: ScenForm, theta: string): ScenForm {
  const th = m.theta.find((x) => x.name === theta) ?? m.theta[0];
  return { ...form, sweep: { theta: th.name, lo: text(th.min, th.input), hi: text(th.max, th.input), n: form.sweep.n } };
}

/** Redondear a seis cifras para enseñar un tope no puede dejarlo fuera del rango del modelo. */
function thetaValue(raw: string, th: ScenTheta): number {
  if (raw === text(th.min, th.input)) return th.min;
  if (raw === text(th.max, th.input)) return th.max;
  if (th.start !== null && raw === text(th.start, th.input)) return th.start;
  return toModel(Number(raw), th.input);
}

/** La petición, o la clave de lo que falta. Los rangos los comprueba el backend, que es quien tiene la última palabra. */
export function buildRequest(m: ScenModel, form: ScenForm): { request: ScenRequest } | { missing: string } {
  const values: ScenValue[] = [];
  const filled = (s: string) => s.trim() !== "" && Number.isFinite(Number(s));
  const s = form.scenario;
  if (s === "optimize") {
    const goals = Object.entries(form.objective).filter(([, d]) => d);
    if (goals.length < 1 || goals.length > 3) return { missing: "objective" };
    for (const [q, d] of goals) values.push({ field: `objective.${q}`, value: d });
    for (const th of m.theta) {
      const b = form.bounds[th.name];
      if (!filled(b.lo) || !filled(b.hi)) return { missing: "bounds" };
      values.push({ field: `bounds.${th.name}.lo`, value: thetaValue(b.lo, th) }, { field: `bounds.${th.name}.hi`, value: thetaValue(b.hi, th) });
    }
    for (const [q, l] of Object.entries(form.limits))
      for (const side of ["min", "max"] as const) if (filled(l[side])) values.push({ field: `limit.${q}.${side}`, value: Number(l[side]) });
    if (filled(form.nEvals)) values.push({ field: "budget.n_evals", value: Number(form.nEvals) });
  } else {
    for (const th of m.theta) {
      if (s === "sweep" && th.name === form.sweep.theta) continue;
      if (!filled(form.theta[th.name] ?? "")) return { missing: "theta" };
      values.push({ field: `theta.${th.name}`, value: thetaValue(form.theta[th.name], th) });
    }
    if (s === "sweep") {
      const th = m.theta.find((x) => x.name === form.sweep.theta);
      const n = Number(form.sweep.n);
      if (!th || !filled(form.sweep.lo) || !filled(form.sweep.hi) || !Number.isInteger(n) || n < 2 || n > m.defaults.max_sweep || Number(form.sweep.lo) >= Number(form.sweep.hi)) return { missing: "sweep" };
      const lo = Number(form.sweep.lo), step = (Number(form.sweep.hi) - lo) / (n - 1);
      // Repartidos en la unidad que se ve: en grados, no en tangentes.
      const at = Array.from({ length: n }, (_, k) => (k === 0 ? thetaValue(form.sweep.lo, th) : k === n - 1 ? thetaValue(form.sweep.hi, th) : toModel(lo + k * step, th.input)));
      values.push({ field: "sweep.theta", value: th.name }, { field: "sweep.values", value: at });
    }
    if (s === "verify_fine" && filled(form.cellRatio)) values.push({ field: "mesh.cell_ratio", value: Number(form.cellRatio) });
  }
  if (filled(form.maxHours)) values.push({ field: "budget.max_hours", value: Number(form.maxHours) });
  return { request: { scenario: s, model: m.model, level: m.level, title: form.title.trim(), values } };
}

// ── resultados ───────────────────────────────────────────────────────────────

/** Avance 0–1: puntos con resultado, o evaluaciones hechas en una optimización. */
export function progress(st: ScenStatus): number {
  if (!isActive(st.status)) return 1;
  if (st.points) return st.points.length ? st.points.filter((p) => !["pending", "running"].includes(p.state)).length / st.points.length : 0;
  const { evals_done: done, n_evals: total } = st.progress ?? {};
  return typeof done === "number" && typeof total === "number" && total > 0 ? Math.min(0.97, done / total) : 0;
}

/** θ del recomendado por nombre: la corrida de diseño la guarda como lista, en el orden de sus cotas. */
export function recommendedTheta(st: ScenStatus): Record<string, number> {
  const list = st.recommended?.theta;
  return Array.isArray(list) ? Object.fromEntries(Object.keys(st.request.bounds ?? {}).map((n, i) => [n, Number(list[i])])) : {};
}

/** Cambio relativo de la malla fina frente a la de la plantilla, en tanto por uno. */
export function fineChange(fine: number | null | undefined, coarse: number | null | undefined): number | null {
  return typeof fine === "number" && typeof coarse === "number" && coarse !== 0 ? fine / coarse - 1 : null;
}

// ── API ──────────────────────────────────────────────────────────────────────

async function getJson<T>(url: string): Promise<T | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(url);
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

async function post<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetchWithAuth(url, { method: "POST", ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error(errorText(data, `HTTP ${res.status}`));
  return data as T;
}

export const listScenModels = async () => (await getJson<{ models: ScenModelRow[] }>(`${BASE}/models`))?.models ?? null;
export const describeScenModel = (model: string, level?: string) =>
  getJson<ScenModel>(`${BASE}/describe?${new URLSearchParams({ model, ...(level ? { level } : {}) })}`);
export const listScenarios = () => getJson<ScenRow[]>(BASE);
export const getScenario = (id: string) => getJson<ScenStatus>(`${BASE}/${encodeURIComponent(id)}`);
export const planScenario = (r: ScenRequest) => post<ScenPlan>(`${BASE}/plan`, r);
export const launchScenario = (request: ScenRequest, plan_hash: string) => post<ScenStatus>(BASE, { request, plan_hash });
export const cancelScenario = (id: string) => post<ScenStatus>(`${BASE}/${encodeURIComponent(id)}/cancel`);
export const listLoopOptions = () => getJson<LoopOption[]>(`${BASE}/from-aeroelastic`);
export const createLoopModel = (body: { job_id: string; name: string; variables: Record<string, { lo: number; hi: number }> }) => post<LoopModelMade>(`${BASE}/from-aeroelastic`, body);
