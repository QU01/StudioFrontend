// Isosuperficies y filtros por umbral del visor de resultados CFD (plan CFD nativo, fase 17.1).
//
// Lógica pura, sin React (la prueba el arnés `scripts/harness/cfd-advanced17.mts`):
// - `ExtractDef`: una isosuperficie (campo = valor) o un umbral (lower ≤ campo ≤ upper) con nombre.
//   El campo que la define puede ser otro que el de color: el color es siempre el campo de volumen
//   elegido, para compartir escala con los cortes.
// - `extractSpec`: la petición del trabajo (`post_contract.IsosurfaceSpec` / `ThresholdSpec`).
// - `isoSweepValues`: valores de una animación de exploración entre dos extremos. Recorre valores del
//   campo, no tiempo: el solver es estacionario.
// - `extractSummary`: lo que el resultado declara (muestreo, celdas, área o volumen y máscara de un
//   campo de gradiente) para mostrarlo sin inventar nada.

import type { ExtractResult, IsosurfaceSpec, ThresholdSpec, VolumeField } from "@/lib/cfdNative";
import type { FieldChoice } from "@/lib/cfdView";

export type ExtractKind = "isosurface" | "threshold";

export interface ExtractDef {
  id: string;
  kind: ExtractKind;
  name: string;
  /** Campo que define la superficie o el filtro (del catálogo, con componente si es vectorial). */
  field: FieldChoice;
  value: number | null;
  lower: number | null;
  upper: number | null;
  visible: boolean;
}

export const MAX_EXTRACTS = 8;

export function defaultExtract(kind: ExtractKind, taken: ExtractDef[], field: FieldChoice): ExtractDef {
  return { id: nextExtractId(taken), kind, name: "", field, value: null, lower: null, upper: null, visible: true };
}

export function nextExtractId(taken: ExtractDef[]): string {
  const used = new Set(taken.map((x) => x.id));
  for (let k = 1; ; k++) if (!used.has(`x${k}`)) return `x${k}`;
}

/** Límites válidos: valor finito en una isosuperficie; al menos un límite y lower ≤ upper en un umbral. */
export function extractReady(d: ExtractDef): boolean {
  const fin = (v: number | null) => v !== null && Number.isFinite(v);
  if (d.kind === "isosurface") return fin(d.value);
  if (!fin(d.lower) && !fin(d.upper)) return false;
  return !(fin(d.lower) && fin(d.upper) && (d.lower as number) > (d.upper as number));
}

/**
 * Petición del trabajo. `name` es el nombre de volumen del campo (`source.name` del catálogo) y
 * `component` su componente si es vectorial; el color es el campo de volumen vigente.
 */
export function extractSpec(
  d: ExtractDef,
  name: VolumeField,
  component: string | null,
  color: { name: VolumeField; component: string | null } | null,
): IsosurfaceSpec | ThresholdSpec | null {
  if (!extractReady(d)) return null;
  const base = {
    field: name,
    ...(component ? { component: component as IsosurfaceSpec["component"] } : {}),
    ...(color ? { color_field: color.name, ...(color.component ? { color_component: color.component as IsosurfaceSpec["component"] } : {}) } : {}),
  };
  if (d.kind === "isosurface") return { ...base, value: d.value as number };
  return { ...base, ...(d.lower !== null && Number.isFinite(d.lower) ? { lower: d.lower } : {}), ...(d.upper !== null && Number.isFinite(d.upper) ? { upper: d.upper } : {}) };
}

/** `steps` valores entre `lo` y `hi` (incluidos), sin repetir los extremos; vacío si el rango no sirve. */
export function isoSweepValues(lo: number | null | undefined, hi: number | null | undefined, steps: number): number[] {
  if (lo === null || lo === undefined || hi === null || hi === undefined || !Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return [];
  const n = Math.max(2, Math.min(60, Math.round(steps)));
  // los extremos exactos dan una superficie degenerada (sólo la celda del máximo): se recorre el interior
  return Array.from({ length: n }, (_, k) => lo + ((k + 0.5) / n) * (hi - lo));
}

export interface ExtractSummary {
  triangles: number;
  method: string;
  association: "point" | "triangle";
  area: number;
  cells: number | null;
  volume: number | null;
  volumeFraction: number | null;
  /** Celdas sin valor (máscara del gradiente o valores no finitos) que no aportan. */
  masked: number | null;
  gradient: { method: string; boundary: string; invalid: number; mask: string } | null;
  empty: boolean;
  range: [number | null, number | null] | null;
}

export function extractSummary(r: ExtractResult): ExtractSummary {
  const info = (r.kind === "isosurface" ? r.iso?.field_info : r.filter?.field_info) ?? null;
  const triangles = r.triangles.length / 3;
  return {
    triangles,
    method: r.sampling?.method ?? "",
    association: r.sampling?.association ?? "point",
    area: r.area,
    cells: r.kind === "isosurface" ? r.cells_crossed ?? null : r.selected_cells ?? null,
    volume: r.kind === "threshold" ? r.volume ?? null : null,
    volumeFraction: r.kind === "threshold" ? r.volume_fraction ?? null : null,
    masked: r.kind === "isosurface" ? r.nonfinite_cells ?? null : null,
    gradient: info ? { method: info.method, boundary: info.boundary, invalid: info.invalid_cells, mask: info.mask } : null,
    empty: triangles === 0,
    range: r.kind === "isosurface" ? r.iso_range ?? null : null,
  };
}
