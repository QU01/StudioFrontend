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
  value: number;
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
  parameters: Record<string, { value: number; unit: string }>;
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

/** Parámetros que admite la corrida: α, Mach y la amplitud de cada deformación de diseño de la petición. */
export function adjointParameters(deformations: { name: string }[] | null | undefined): { id: string; label: string }[] {
  return [
    { id: "alpha", label: "α" },
    { id: "mach", label: "M∞" },
    ...(deformations ?? []).map((d, i) => ({ id: `deformations.${i}.amplitude`, label: d.name })),
  ];
}
