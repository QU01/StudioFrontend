// Modelos de arranque neural del CFD (fase 38): `/api/neural-models`.
import { API_BASE } from "@/lib/api";
import { fetchWithAuth } from "@/lib/auth";

export type ModelState = "inerte" | "verificada" | "retirada";

export interface NeuralModelCard {
  id: string;
  created_at: string;
  state: ModelState;
  family: { physics: string; zone_kinds: string[]; geometry_tag?: string | null };
  architecture: string;
  hyper: Record<string, number>;
  envelope: Record<string, [number, number]>;
  training: { dataset_id?: string | null; runs_train: string[]; runs_val: string[]; seed: number; epochs: number;
    torch?: string; cuda?: string | null; device?: string; code_sha256?: string };
  weights: { sha256: string; bytes: number };
  metrics: { final_train_mse?: number | null; final_val_mse?: number | null } | null;
  gate: { passed: boolean; measured: Record<string, number | null>; criteria: Record<string, number>;
    checks: Record<string, boolean>; at: string } | null;
  approval: { by: string; at: string; note?: string | null } | null;
}

export interface TrainJob {
  job_id: string; status: "queued" | "running" | "done" | "error"; stage?: string | null;
  progress?: { epoch: number; train_mse: number; val_mse?: number }; model_id?: string;
  error?: { message: string };
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetchWithAuth(`${API_BASE}/api/neural-models${path}`, init);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    const d = (body as { detail?: { message?: string } | string }).detail;
    throw new Error(typeof d === "string" ? d : d?.message ?? `HTTP ${r.status}`);
  }
  return body as T;
}

const post = (body: unknown): RequestInit => ({
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

export const listModels = () => call<{ models: NeuralModelCard[] }>("").then((r) => r.models);
export const runGate = (id: string) => call<NeuralModelCard["gate"]>(`/${id}/gate`, post({}));
export const approveModel = (id: string, by: string, note?: string) => call<NeuralModelCard>(`/${id}/approve`, post({ by, note }));
export const retireModel = (id: string, by: string, note?: string) => call<NeuralModelCard>(`/${id}/retire`, post({ by, note }));
export const trainModel = (body: Record<string, unknown>) => call<TrainJob>("/train", post(body));
export const trainStatus = (job: string) => call<TrainJob>(`/train/${job}`);
