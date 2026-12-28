// Adjunto discreto de una corrida CFD terminada (fase 39): lanzar, consultar y la superficie dJ/dn.
// Mismo patrón que `cfdNative.ts`: `fetchWithAuth`, lecturas tolerantes (null) para el sondeo.

import { API_BASE } from "./api";
import { fetchWithAuth, getAccessToken } from "./auth";
import { decodeSurface, errorText, type SurfaceData, type SurfaceIndex } from "./cfdNative";

const BASE = `${API_BASE}/api/cfd`;
const run = (id: string) => `${BASE}/runs/${encodeURIComponent(id)}`;

export type AdjointObjective = "cd" | "cl" | "cm_pitch";

export interface AdjointRequest {
  objectives: AdjointObjective[];
  parameters: string[];
  surface?: boolean;
  device?: "auto" | "cpu" | "cuda";
}

export interface AdjointGradient {
  /** Una lista con las amplitudes de una caja de forma (FFD). */
  value: number | number[];
  unit: string;
  partial_J?: number;
  lambda_dR?: number;
  fd_step?: number;
  method: string;
}

export interface AdjointObjectiveResult {
  value: number;
  gradients: Record<string, AdjointGradient>;
  linear: { preconditioner: string; iterations: number; info: number; residual: number; seconds: number; vjps: number };
  seconds: number;
}

export interface AdjointGradients {
  schema: "cfd-adjoint/1.0";
  run_id: string;
  device: string;
  backend_id: string;
  frozen_limiter: boolean;
  frozen_turbulence: boolean;
  primal_residual: { rms: number[]; max_abs: number };
  parameters: Record<string, { value: number | number[]; unit: string }>;
  objectives: Partial<Record<AdjointObjective, AdjointObjectiveResult>>;
  seconds: number;
}

export interface AdjointStatus {
  run_id: string;
  status: "queued" | "running" | "done" | "error";
  stage?: string | null;
  device?: string;
  objectives: AdjointObjective[];
  parameters: string[];
  error?: { campo?: string; regla?: string; message: string } | null;
  gradients?: AdjointGradients;
}

export async function getAdjoint(runId: string): Promise<AdjointStatus | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${run(runId)}/adjoint`);
    return res.ok ? ((await res.json()) as AdjointStatus) : null;
  } catch {
    return null;
  }
}

export async function startAdjoint(runId: string, body: AdjointRequest): Promise<AdjointStatus> {
  const res = await fetchWithAuth(`${run(runId)}/adjoint`, { method: "POST", body: JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(errorText(data, `HTTP ${res.status}`));
  return data as AdjointStatus;
}

/** Superficie del adjunto (`dJ_dn_<objetivo>` por cara de pared, NaN fuera de las paredes), o null si no hay. */
export async function loadAdjointSurface(runId: string, signal?: AbortSignal): Promise<SurfaceData | null> {
  if (!getAccessToken()) return null;
  const ires = await fetchWithAuth(`${run(runId)}/adjoint/surface`, { signal });
  if (ires.status === 404) return null;
  const index = (await ires.json()) as SurfaceIndex;
  const bres = await fetchWithAuth(`${run(runId)}/adjoint/surface.bin`, { signal });
  if (!bres.ok) return null;
  const buf = await bres.arrayBuffer();
  if (buf.byteLength !== index.bytes) throw new Error(`el binario del adjunto tiene ${buf.byteLength} bytes y el índice dice ${index.bytes}`);
  return decodeSurface(index, buf);
}

/** Parámetros que admite la corrida: α, Mach y la amplitud (o las amplitudes de la caja FFD) de cada deformación. */
export function adjointParameters(deformations: { name: string; kind?: string }[] | null | undefined): { id: string; label: string }[] {
  return [
    { id: "alpha", label: "α" },
    { id: "mach", label: "M∞" },
    ...(deformations ?? []).map((d, i) => ({ id: `deformations.${i}.${d.kind === "ffd" ? "amplitudes" : "amplitude"}`, label: d.name })),
  ];
}

export interface GradientRow { key: string; parameter: string; index: number | null; value: number | null; gradient: number; unit: string; method: string }

/** Filas de la tabla: una por escalar y, de una caja FFD, las `max` amplitudes con más gradiente. */
export function gradientRows(gradients: Record<string, AdjointGradient>, parameters: AdjointGradients["parameters"], max = 12): { rows: GradientRow[]; hidden: number } {
  let hidden = 0;
  const rows = Object.entries(gradients).flatMap(([parameter, g]): GradientRow[] => {
    const at = parameters[parameter]?.value ?? null, base = { parameter, unit: g.unit, method: g.method };
    if (!Array.isArray(g.value)) return [{ ...base, key: parameter, index: null, value: Array.isArray(at) ? null : at, gradient: g.value }];
    const all = g.value.map((gradient, index) => ({ ...base, key: `${parameter}.${index}`, index, value: Array.isArray(at) ? (at[index] ?? null) : null, gradient }));
    hidden += Math.max(0, all.length - max);
    return all.sort((a, b) => Math.abs(b.gradient) - Math.abs(a.gradient)).slice(0, max);
  });
  return { rows, hidden };
}
