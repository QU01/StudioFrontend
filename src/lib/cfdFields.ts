// Catálogo de campos de una corrida CFD nativa (`quasar-cfd-fields/1`, plan CFD nativo 12.1).
//
// El backend (`services/cfd/fields.py`) describe cada campo: unidad SI, asociación (cara de contorno o
// celda), componentes, definición, de dónde sale, disponibilidad y operaciones. Los selectores del
// visor salen de aquí: no hay una lista de campos escrita en el frontend.
//
// - `surfaceValues`: un escalar por cara de contorno para colorear (componente o módulo de un campo
//   vectorial, nunca el bloque aplanado; desplazamiento de referencia como p − p∞).
// - `displayConversion`: K → °C y similares, sólo de presentación: la escala se calcula ya convertida y
//   la unidad de la barra es la mostrada.

import { fetchWithAuth, getAccessToken } from "@/lib/auth";
import { API_BASE } from "@/lib/api";
import type { SurfaceData } from "@/lib/cfdNative";

export type FieldAssociation = "cell" | "boundary_face" | "interface_face" | "solid_node" | "solid_element" | "thermal_interface_face";
export type FieldComponent = "magnitude" | "x" | "y" | "z";
export type FieldOperation = "color" | "probe" | "slice" | "streamlines_color" | "isosurface" | "threshold" | "export";

export interface DisplayUnit {
  unit: string;
  scale: number;
  offset: number;
}

export interface FieldDescriptor {
  id: string;
  label: string;
  label_key: string;
  unit: string;
  association: FieldAssociation;
  definition: string;
  components: string[];
  source: { kind: "surface_block"; block: string; offset?: "-p_inf" } | { kind: "cell"; name: string }
    | { kind: "interface"; name: string } | { kind: "pending"; phase: number };
  method: string;
  references: string[];
  physics: string[];
  available: boolean;
  reason: "physics" | "not_in_run" | "not_saved" | "region" | "frame" | "material" | null;
  /** Fase 18: regiones donde existe, marco del que depende (null si no depende) y material. */
  regions?: string[];
  frame?: string | null;
  material?: { id: string; version: string } | null;
  operations: FieldOperation[];
  sign: "any" | "nonnegative" | "positive";
  display_units: DisplayUnit[];
  stats: { min: number | null; max: number | null; nonfinite?: number | null } | null;
}

export interface FieldCatalog {
  format: "quasar-cfd-fields/1";
  run_id: string;
  physics: string;
  dataset: { kind: "final" | "partial"; generation: number | null; iteration: number | null; surface_format: string | null; surface_sha256: string | null };
  references: { p_inf?: number | null; q_inf?: number | null; T_inf?: number | null; [k: string]: number | null | undefined };
  regions?: { id: string; index?: number; kind: "fluid" | "solid"; material: string; frame: string; cells?: number }[];
  frames?: { id: string; kind: string; origin?: number[] }[];
  fields: FieldDescriptor[];
}

const BASE = `${API_BASE}/api/cfd`;

export async function getFieldCatalog(runId: string, signal?: AbortSignal): Promise<FieldCatalog | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${BASE}/runs/${encodeURIComponent(runId)}/fields`, { signal });
    if (!res.ok) return null;
    return (await res.json()) as FieldCatalog;
  } catch {
    return null;
  }
}

export const isVector = (d: FieldDescriptor) => d.components.length > 0;

/** Campos que se pueden colorear en una asociación (disponibles o no: los no disponibles se muestran deshabilitados). */
export function colorFields(catalog: FieldCatalog | null, association: FieldAssociation): FieldDescriptor[] {
  return (catalog?.fields ?? []).filter((f) => f.association === association && f.operations.includes("color"));
}

export function fieldById(catalog: FieldCatalog | null, id: string | null | undefined): FieldDescriptor | null {
  return catalog?.fields.find((f) => f.id === id) ?? null;
}

/** Conversión de presentación a `unit` (o la SI si no se pide ninguna o no existe). */
export function displayConversion(d: FieldDescriptor, unit: string | null | undefined): DisplayUnit {
  return d.display_units.find((u) => u.unit === unit) ?? { unit: d.unit, scale: 1, offset: 0 };
}

/** Unidad SI legible (m2 → m², kg/m3 → kg/m³; «1» = adimensional, sin unidad). */
export function prettyUnit(unit: string): string {
  if (unit === "1") return "";
  return unit.replace(/m2(?![0-9])/g, "m²").replace(/m3(?![0-9])/g, "m³").replace("Pa s", "Pa·s");
}

/** Escalar por cara de contorno del campo, ya en la unidad de presentación. null si no hay bloque. */
export function surfaceValues(
  surface: SurfaceData,
  d: FieldDescriptor,
  component: FieldComponent | null | undefined,
  references: FieldCatalog["references"] | null,
  display?: DisplayUnit,
): Float32Array | null {
  if (d.source.kind !== "surface_block") return null;
  const block = surface.fields[d.source.block];
  const meta = surface.index.blocks[d.source.block];
  if (!block || !meta) return null;
  const n = surface.index.faces;
  const comps = meta.shape.length === 2 ? meta.shape[1] : 1;
  const offset0 = d.source.offset === "-p_inf" ? -(references?.p_inf ?? NaN) : 0;
  const conv = display ?? { unit: d.unit, scale: 1, offset: 0 };
  const out = new Float32Array(n);
  const k = component && component !== "magnitude" ? "xyz".indexOf(component) : -1;
  for (let f = 0; f < n; f++) {
    let v: number;
    if (comps === 1) v = block[f];
    else if (k >= 0) v = block[comps * f + k];
    else {
      let s = 0;
      for (let c = 0; c < comps; c++) s += block[comps * f + c] ** 2;
      v = Math.sqrt(s);
    }
    out[f] = (v + offset0) * conv.scale + conv.offset;
  }
  return out;
}

/** Área de cada cara de contorno (suma de sus triángulos): pesos del percentil ponderado por área. */
export function faceAreas(surface: SurfaceData): Float64Array {
  const { points: P, triangles: T, triFace } = surface;
  const out = new Float64Array(surface.index.faces);
  for (let k = 0; k < triFace.length; k++) {
    const a = 3 * T[3 * k];
    const b = 3 * T[3 * k + 1];
    const c = 3 * T[3 * k + 2];
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    out[triFace[k]] += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  }
  return out;
}

/** Área asociada a cada vértice de un corte (un tercio de sus triángulos). */
export function vertexAreas(points: ArrayLike<number>, triangles: ArrayLike<number>): Float64Array {
  const out = new Float64Array(points.length / 3);
  for (let k = 0; k < triangles.length; k += 3) {
    const [a, b, c] = [triangles[k], triangles[k + 1], triangles[k + 2]];
    const ux = points[3 * b] - points[3 * a], uy = points[3 * b + 1] - points[3 * a + 1], uz = points[3 * b + 2] - points[3 * a + 2];
    const vx = points[3 * c] - points[3 * a], vy = points[3 * c + 1] - points[3 * a + 1], vz = points[3 * c + 2] - points[3 * a + 2];
    const area = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 3;
    out[a] += area;
    out[b] += area;
    out[c] += area;
  }
  return out;
}

const FALLBACK_SURFACE: [string, string, string, string][] = [
  // [bloque, id, unidad, definición]
  ["cp", "surface.cp", "1", "cp"],
  ["p", "surface.wall_pressure_numeric", "Pa", "face_pressure_numeric"],
  ["mach", "surface.adjacent_cell_mach", "1", "mach"],
  ["T", "surface.temperature", "K", "temperature"],
  ["shear_magnitude", "surface.wall_shear_magnitude", "Pa", "wall_shear_magnitude"],
  ["heat_flux", "surface.heat_flux", "W/m2", "wall_heat_flux"],
  ["yplus", "surface.yplus", "1", "yplus"],
];
const FALLBACK_VOLUME: [string, string, string][] = [
  ["cp", "1", "cp"],
  ["pressure", "Pa", "pressure"],
  ["mach", "1", "mach"],
  ["temperature", "K", "temperature"],
  ["speed", "m/s", "speed"],
  ["density", "kg/m3", "density"],
];

/**
 * Catálogo de reserva si `GET .../fields` no responde (backend anterior a la fase 12): sólo los bloques
 * que de verdad trae `surface.bin` y los seis campos de volumen que ya existían. Sin estadísticas.
 */
export function fallbackCatalog(surface: SurfaceData, runId: string): FieldCatalog {
  const base = { method: "", references: [], physics: [], reason: null, sign: "any" as const, display_units: [], stats: null, components: [] };
  const fields: FieldDescriptor[] = [];
  for (const [block, id, unit, definition] of FALLBACK_SURFACE) {
    if (!surface.index.blocks[block]) continue;
    fields.push({ ...base, id, label: id, label_key: `cad.cfd.fields.${id.replace(".", "_")}`, unit, association: "boundary_face", definition, source: { kind: "surface_block", block }, available: true, operations: ["color", "probe"] });
  }
  for (const [name, unit, definition] of FALLBACK_VOLUME) {
    const id = `cell.${name}`;
    fields.push({ ...base, id, label: id, label_key: `cad.cfd.fields.cell_${name}`, unit, association: "cell", definition, source: { kind: "cell", name }, available: true, operations: ["color", "probe", "slice", "streamlines_color"] });
  }
  return {
    format: "quasar-cfd-fields/1",
    run_id: runId,
    physics: "",
    dataset: { kind: surface.index.partial ? "partial" : "final", generation: surface.index.generation ?? null, iteration: surface.index.iteration, surface_format: surface.index.format, surface_sha256: surface.index.sha256 ?? null },
    references: {},
    fields,
  };
}
