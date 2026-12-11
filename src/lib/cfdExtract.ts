// Extracción del volumen de fluido (plan CFD nativo, fase 5): cliente de `POST /api/meshing/extract-fluid`
// y lógica pura de la pantalla 2 (papeles de las bocas, intercambio, si se puede confirmar, formatos).
//
// Los tipos son ESPEJO del contrato `fluid-extract/1.0` (`backend/app/services/meshing/fluid_extract.py`)
// y del informe de `worker/fluid_worker.py`.

import { fetchWithAuth } from "./auth";
import { API_BASE } from "./api";
import type { FlowDirectionSpec, NamedSelection } from "./meshing";

export type MouthRole = "inlet" | "outlet" | "wall";
export const MOUTH_ROLES: readonly MouthRole[] = ["inlet", "outlet", "wall"];

export interface MouthShape {
  kind: "circle" | "ellipse" | "rectangle" | "polygon" | "other";
  diameter?: number;
  axes?: [number, number];
  sides?: number;
  extent?: [number, number];
  curves?: number;
}

export interface FluidMouth {
  /** `<cara>.<contorno>`: estable entre la vista previa y la confirmación de la misma pieza. */
  id: string;
  face: number;
  planar: boolean;
  manual: boolean;
  shape: MouthShape;
  area: number | null;
  centroid: [number, number, number];
  /** Normal hacia fuera del fluido. */
  normal: [number, number, number];
  proposed_role: MouthRole | null;
  role: MouthRole;
  selection: string | null;
  status: "ok" | "error";
  error: { code: string; message: string } | null;
}

export interface FluidPreview {
  units: "m";
  points: [number, number, number][];
  solid: number[];
  solid_faces: number[];
  fluid: number[];
  caps: Record<string, number[]>;
}

export interface FluidIssue {
  code: string;
  message: string;
  mouth?: string;
  face?: number;
}

export interface FluidPart {
  invocation_id: string;
  name: string;
  path: string;
}

export interface FluidExtractResult {
  status: "ok";
  action: "preview" | "confirm";
  units: "m";
  body: { box: number[]; length: number; volume: number };
  cavities: { id: number; volume: number }[];
  fluid_volume: number;
  mouths: FluidMouth[];
  ignored_openings: { id: string; face: number; shape: MouthShape }[];
  named_selections: NamedSelection[];
  errors: FluidIssue[];
  warnings: FluidIssue[];
  flow_vector: [number, number, number];
  preview?: FluidPreview;
  part?: FluidPart;
  geometry: string;
}

export interface FluidExtractRequest {
  contract?: "fluid-extract/1.0";
  action: "preview" | "confirm";
  geometry: { path: string };
  flow_direction: FlowDirectionSpec;
  mouth_faces: number[];
  roles: Record<string, MouthRole>;
  name?: string | null;
}

/** Vista previa o confirmación. Un error del worker (sin sólido, cara inexistente…) vuelve como `{error}`. */
export async function extractFluid(req: FluidExtractRequest): Promise<FluidExtractResult | { error: string; code?: string }> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/meshing/extract-fluid`, {
      method: "POST",
      body: JSON.stringify({ contract: "fluid-extract/1.0", ...req }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const detail = (data as { detail?: unknown } | null)?.detail;
      const errors = (detail as { errors?: { mensaje: string }[] } | undefined)?.errors;
      const msg = errors?.map((e) => e.mensaje).join(" · ") ?? (detail as { mensaje?: string } | undefined)?.mensaje ?? (typeof detail === "string" ? detail : null);
      return { error: msg ?? `HTTP ${res.status}` };
    }
    const body = data as FluidExtractResult | { status: "error"; error: { code: string; message: string } };
    if (body.status !== "ok") return { error: body.error.message, code: body.error.code };
    return body;
  } catch (e) {
    return { error: String(e) };
  }
}

/** Papel vigente: el que eligió el usuario o, si no, el del informe. */
export function roleOf(m: FluidMouth, roles: Record<string, MouthRole>): MouthRole {
  return roles[m.id] ?? m.role;
}

/** Intercambia entrada y salida en todas las bocas (las paredes no cambian). */
export function swapRoles(mouths: FluidMouth[], roles: Record<string, MouthRole>): Record<string, MouthRole> {
  const next = { ...roles };
  for (const m of mouths) {
    const r = roleOf(m, roles);
    if (r !== "wall") next[m.id] = r === "inlet" ? "outlet" : "inlet";
  }
  return next;
}

export function roleCounts(mouths: FluidMouth[], roles: Record<string, MouthRole>): Record<MouthRole, number> {
  const c: Record<MouthRole, number> = { inlet: 0, outlet: 0, wall: 0 };
  for (const m of mouths) c[roleOf(m, roles)] += 1;
  return c;
}

/** Bocas cuyo papel elegido cambia la geometría (una boca alabeada que pasa a pared): piden otra vista previa. */
export function needsRepreview(mouths: FluidMouth[], roles: Record<string, MouthRole>): boolean {
  return mouths.some((m) => m.status === "error" && roles[m.id] === "wall");
}

export type ConfirmBlock = "errors" | "no_cavity" | "pending" | null;

/** Por qué no se puede crear aún el sólido de fluido (o null si se puede). */
export function confirmBlock(result: FluidExtractResult | null, roles: Record<string, MouthRole>): ConfirmBlock {
  if (!result) return "pending";
  if (needsRepreview(result.mouths, roles)) return "pending";
  if (result.errors.length > 0) return result.errors.every((e) => e.code === "sin_cavidad") ? "no_cavity" : "errors";
  if (result.cavities.length === 0) return "no_cavity";
  return null;
}

/** Volumen con unidad legible: mm³, cm³, L o m³. */
export function fmtVolume(m3: number): string {
  const a = Math.abs(m3);
  if (a === 0) return "0 m³";
  if (a < 1e-6) return `${(m3 * 1e9).toPrecision(3)} mm³`;
  if (a < 1e-3) return `${(m3 * 1e6).toPrecision(3)} cm³`;
  if (a < 1) return `${(m3 * 1e3).toPrecision(3)} L`;
  return `${m3.toPrecision(3)} m³`;
}

export function fmtLength(m: number): string {
  return Math.abs(m) < 1 ? `${(m * 1e3).toFixed(1)} mm` : `${m.toFixed(3)} m`;
}

/** Forma del contorno en texto corto (las palabras las pone el que llama). */
export function shapeText(s: MouthShape, words: { circle: string; ellipse: string; rectangle: string; polygon: string; other: string }): string {
  if (s.kind === "circle" && s.diameter) return `${words.circle} Ø ${fmtLength(s.diameter)}`;
  if (s.kind === "ellipse" && s.axes) return `${words.ellipse} ${fmtLength(s.axes[0])} × ${fmtLength(s.axes[1])}`;
  if ((s.kind === "rectangle" || s.kind === "polygon") && s.extent) {
    return `${s.kind === "rectangle" ? words.rectangle : `${words.polygon} (${s.sides})`} ${fmtLength(s.extent[0])} × ${fmtLength(s.extent[1])}`;
  }
  return words.other;
}

/** Ids de cara escritos a mano («12, 15 18») → enteros únicos y positivos. */
export function parseFaceIds(text: string): number[] {
  const out: number[] = [];
  for (const tok of text.split(/[\s,;]+/)) {
    if (!/^\d+$/.test(tok)) continue;
    const n = Number(tok);
    if (n > 0 && !out.includes(n)) out.push(n);
  }
  return out;
}
