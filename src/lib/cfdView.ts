// Vistas guardadas del visor de resultados CFD (`quasar-cfd-view/1`, plan CFD nativo 12.8).
//
// Espejo de `services/cfd/views.py`: cámara, capas, zonas (por nombre), campos y escalas. Se guardan
// fuera del manifiesto científico con `PUT .../views/{id}` y la revisión que el cliente cree vigente:
// si otra pestaña la cambió, el backend responde 409 con la revisión vigente y no escribe nada.

import { fetchWithAuth, getAccessToken } from "@/lib/auth";
import { API_BASE } from "@/lib/api";
import { errorText } from "@/lib/cfdNative";
import type { FieldComponent } from "@/lib/cfdFields";
import type { ScaleSpec } from "@/lib/cfdScale";
import type { LineSettings, SliceDef } from "@/lib/cfdSlices";
import type { ExtractDef } from "@/lib/cfdExtracts";

export const VIEW_SCHEMA = "quasar-cfd-view/1";

export interface CameraState {
  projection: "perspective" | "orthographic";
  position: [number, number, number];
  target: [number, number, number];
  up: [number, number, number];
  fov: number;
  zoom: number;
}

export interface LayerState {
  visible: boolean;
  opacity: number;
}

export type LayerId = "surface" | "context" | "edges" | "wireframe" | "slice" | "streamlines";
export const LAYER_IDS: LayerId[] = ["surface", "context", "edges", "wireframe", "slice", "streamlines"];
export type Layers = Record<LayerId, LayerState>;

export const DEFAULT_LAYERS: Layers = {
  surface: { visible: true, opacity: 1 },
  context: { visible: false, opacity: 0.25 },
  edges: { visible: false, opacity: 1 },
  wireframe: { visible: false, opacity: 1 },
  slice: { visible: false, opacity: 1 },
  streamlines: { visible: false, opacity: 1 },
};

export interface FieldChoice {
  id: string;
  component?: FieldComponent | null;
  display_unit?: string | null;
}

export interface LegendState {
  show: boolean;
  title: string | null;
  ticks: number;
}

export interface ViewBody {
  schema: typeof VIEW_SCHEMA;
  title: string;
  dataset: { run_id: string; kind: "final" | "partial"; surface_sha256?: string | null; generation?: number | null };
  camera: CameraState;
  layers: Layers;
  zones: { visible: string[]; isolated: string | null; selected: string | null };
  /** Fase 18 (opcional): filtro por región de volumen; sin él se ven todas. */
  regions?: { visible: string[]; isolated: string | null } | null;
  surface_field: FieldChoice | null;
  volume_field: FieldChoice | null;
  scales: Record<string, ScaleSpec>;
  slice: { axis: "x" | "y" | "z"; position: number };
  streamlines: { count: number };
  /** Fase 13: cortes con nombre y parámetros de las líneas (los resultados no se guardan). */
  slices?: SliceDef[] | null;
  active_slice?: string | null;
  line_params?: LineSettings | null;
  /** Fase 17: isosuperficies y umbrales con nombre (los resultados no se guardan). */
  extracts?: ExtractDef[] | null;
  legend: LegendState;
}

export interface ViewWarning {
  code: "campo_no_disponible" | "zona_desconocida" | "dataset_distinto" | string;
  field?: string;
  zone?: string;
  reason?: string | null;
}

export interface ViewDoc extends ViewBody {
  view_id: string;
  revision: number;
  created_at: string;
  updated_at: string;
  migrated_from: string | null;
  warnings?: ViewWarning[];
}

export interface ViewSummary {
  view_id: string;
  title: string;
  revision: number;
  updated_at: string;
}

const runUrl = (id: string) => `${API_BASE}/api/cfd/runs/${encodeURIComponent(id)}`;

export async function listViews(runId: string): Promise<ViewSummary[] | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${runUrl(runId)}/views`);
    return res.ok ? ((await res.json()) as ViewSummary[]) : null;
  } catch {
    return null;
  }
}

export async function getView(runId: string, viewId: string): Promise<ViewDoc> {
  const res = await fetchWithAuth(`${runUrl(runId)}/views/${encodeURIComponent(viewId)}`);
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(errorText(data, `HTTP ${res.status}`));
  return data as ViewDoc;
}

export type PutViewResult = { ok: true; doc: ViewDoc } | { ok: false; conflict: number | null; error: string };

export async function putView(runId: string, viewId: string, view: ViewBody, revision: number): Promise<PutViewResult> {
  try {
    const res = await fetchWithAuth(`${runUrl(runId)}/views/${encodeURIComponent(viewId)}`, {
      method: "PUT",
      body: JSON.stringify({ revision, view }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok) return { ok: true, doc: data as ViewDoc };
    const current = (data as { detail?: { current_revision?: number } } | null)?.detail?.current_revision;
    return { ok: false, conflict: res.status === 409 ? current ?? null : null, error: errorText(data, `HTTP ${res.status}`) };
  } catch (e) {
    return { ok: false, conflict: null, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Id de vista a partir de un título: minúsculas, dígitos y guiones (como exige el backend). */
export function viewIdOf(title: string): string {
  const id = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return id || "vista";
}
