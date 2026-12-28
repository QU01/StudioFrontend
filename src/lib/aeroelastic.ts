// Lazo aeroelástico estático desde la app (MDAO, MD-7): qué se puede acoplar, lanzar, seguir y parar.
// Espejo de `services/coupling/aeroelastic_jobs.py`. Lecturas tolerantes (null) para el sondeo.

import { API_BASE } from "./api";
import { fetchWithAuth, getAccessToken } from "./auth";
import { errorText } from "./cfdNative";

const BASE = `${API_BASE}/api/coupling/aeroelastic`;

export interface AeroFluid {
  run_id: string;
  title: string | null;
  mesh_run_id: string;
  geometry: string | null;
  started_at: string | null;
  physics: string | null;
  mach: number | null;
  alpha_deg: number;
  order: 1 | 2;
  /** Falso si una entrada fija la dirección: no se puede cambiar el ángulo. */
  alpha_free: boolean;
  cl: number | null;
}

export interface AeroSolid {
  run_id: string;
  geometry: string | null;
  started_at: string | null;
  elements: number | null;
  groups: { name: string; type: string | null }[];
}

export interface AeroOptions {
  fluids: AeroFluid[];
  solids: AeroSolid[];
}

export interface AeroRequest {
  title: string;
  cfd_run_id: string;
  fem_mesh_run_id: string;
  wet_group: string;
  fixed_groups: string[];
  material: string;
  alpha_deg: number | null;
  order: 1 | 2 | null;
  cpu: boolean;
  tolerance: number;
  max_iterations?: number;
}

export interface AeroLap {
  k: number;
  cfd_run_id: string;
  cl: number | null;
  cd: number | null;
  max_displacement_m: number;
  residual: number;
}

export type AeroStatusName = "queued" | "running" | "converged" | "not_converged" | "cancelled" | "interrupted" | "error";

export interface AeroJob {
  job_id: string;
  status: AeroStatusName;
  title: string;
  created_at: string;
  request: AeroRequest;
  /** En la lista sólo viene la última; `lap_count` dice cuántas hay. */
  laps: AeroLap[];
  lap_count?: number;
  current: { run_id: string; lap: number; iteration?: number | null; drop_orders?: number | null } | null;
  error: { code: string; stage?: string; message: string } | null;
  final?: {
    cfd_run_id: string;
    cfd_mesh_run_id: string;
    fem_run_id: string;
    fem_mesh_run_id: string;
    max_displacement_m: number;
    cl_rigid: number | null;
    cl: number | null;
    cd: number | null;
    max_von_mises: number | null;
    min_safety_factor: number | null;
    warnings: string[];
  };
}

export const isActive = (s: AeroStatusName) => s === "queued" || s === "running";

const sameGeometry = (a: string | null, b: string | null) => !!a && !!b && a.replace(/\\/g, "/").toLowerCase() === b.replace(/\\/g, "/").toLowerCase();

/** Mallas del sólido para una corrida: primero las de la misma pieza, que son las que encajan. */
export function solidsFor(fluid: AeroFluid | undefined, solids: AeroSolid[]): { solid: AeroSolid; same: boolean }[] {
  return solids
    .map((solid) => ({ solid, same: sameGeometry(fluid?.geometry ?? null, solid.geometry) }))
    .sort((a, b) => Number(b.same) - Number(a.same));
}

/** Partida sugerida: la corrida pedida (o la primera con malla del sólido de su pieza) y los grupos por su tipo. */
export function suggest(options: AeroOptions, cfdRunId?: string, meshRunId?: string): AeroRequest {
  const pick =
    options.fluids.find((f) => f.run_id === cfdRunId) ??
    options.fluids.find((f) => f.mesh_run_id === meshRunId) ??
    options.fluids.find((f) => f.geometry && options.solids.some((s) => s.run_id === meshRunId && sameGeometry(f.geometry, s.geometry))) ??
    options.fluids.find((f) => solidsFor(f, options.solids)[0]?.same) ??
    options.fluids[0];
  return {
    title: "Aeroelástico",
    cfd_run_id: pick?.run_id ?? "",
    alpha_deg: pick ? round(pick.alpha_deg) : null,
    order: pick?.order ?? 1,
    cpu: false,
    tolerance: 1e-3,
    material: "aluminum_6061_t6",
    ...solidDefaults(options.solids.find((s) => s.run_id === meshRunId) ?? solidsFor(pick, options.solids)[0]?.solid),
  };
}

export function solidDefaults(solid: AeroSolid | undefined): Pick<AeroRequest, "fem_mesh_run_id" | "wet_group" | "fixed_groups"> {
  const of = (type: string) => solid?.groups.filter((g) => g.type === type).map((g) => g.name) ?? [];
  const fixed = of("fixed");
  return { fem_mesh_run_id: solid?.run_id ?? "", wet_group: of("load")[0] ?? solid?.groups.find((g) => !fixed.includes(g.name))?.name ?? "", fixed_groups: fixed };
}

const round = (v: number) => Math.round(v * 1e4) / 1e4;

export function canLaunch(r: AeroRequest): boolean {
  return !!(r.title.trim() && r.cfd_run_id && r.fem_mesh_run_id && r.wet_group && r.fixed_groups.length && r.material && !r.fixed_groups.includes(r.wet_group));
}

/** Avance 0–1: el residuo baja desde 1 hasta la tolerancia en escala logarítmica. */
export function progress(job: AeroJob): number {
  if (job.status === "converged") return 1;
  const last = job.laps.at(-1);
  if (!last || !(last.residual > 0)) return 0;
  return Math.min(0.97, Math.max(0, Math.log(last.residual) / Math.log(job.request.tolerance)));
}

async function getJson<T>(url: string): Promise<T | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(url);
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export const getAeroOptions = () => getJson<AeroOptions>(`${BASE}/options`);
export const listAeroJobs = () => getJson<AeroJob[]>(BASE);
export const getAeroJob = (id: string) => getJson<AeroJob>(`${BASE}/${encodeURIComponent(id)}`);

async function post(url: string, body?: unknown): Promise<AeroJob> {
  const res = await fetchWithAuth(url, { method: "POST", ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error(errorText(data, `HTTP ${res.status}`));
  return data as AeroJob;
}

export const startAero = (r: AeroRequest) => post(BASE, r);
export const cancelAero = (id: string) => post(`${BASE}/${encodeURIComponent(id)}/cancel`);
