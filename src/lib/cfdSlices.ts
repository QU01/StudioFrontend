// Cortes con nombre y líneas de corriente del visor de resultados CFD (plan CFD nativo, fase 13).
//
// Lógica pura, sin React (la prueba el arnés `scripts/harness/cfd-results-view.mts`):
// - `SliceDef`: un corte con nombre, plano tipado (`PlaneSpec`, espejo de `post_contract.py`), muestreo
//   y visibilidad. Se pueden duplicar, crear en familia con un espaciado y recorrer en barrido.
// - `resolvePlane`: el plano que pedirá el corte (normal, ecuación n·x = d, ámbito y su extensión),
//   calculado en el cliente con la superficie para mostrar la ecuación y la previsualización antes de
//   calcular. Usa los nodos de contorno: el backend usa los de la malla, que tienen la misma caja.
// - `requestKey`: lo que identifica una petición; si el resultado a la vista se calculó con otra clave
//   está «pendiente de actualizar» y conserva su procedencia.
// - `sliceGeometry`: con muestreo por celda, un vértice propio por triángulo (color plano, sin mezclar
//   celdas vecinas); interpolado, la malla indexada tal cual.

import type { LineDirection, Integrator, PlaneInfo, PlaneSpec, SeedingSpec, SliceResult, SliceSampling, SurfaceData } from "@/lib/cfdNative";

export interface SliceDef {
  id: string;
  name: string;
  plane: PlaneSpec;
  sampling: SliceSampling;
  visible: boolean;
}

export interface LineSettings {
  seeding: SeedingSpec;
  direction: LineDirection;
  max_steps: number;
  max_length: number | null;
  step_fraction: number;
  integrator: Integrator;
}

export const MAX_SLICES = 16;
export const DEFAULT_LINES: LineSettings = { seeding: { kind: "auto", count: 25 }, direction: "forward", max_steps: 2000, max_length: null, step_fraction: 0.3, integrator: "rk2" };

export function defaultSlice(n = 1): SliceDef {
  return { id: `s${n}`, name: "", plane: { axis: "z", position: 0.5, scope: "domain" }, sampling: "interpolated", visible: true };
}

export function nextSliceId(slices: SliceDef[]): string {
  let n = slices.length + 1;
  while (slices.some((s) => s.id === `s${n}`)) n++;
  return `s${n}`;
}

const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const;

function unit(v: number[]): number[] | null {
  const n = Math.hypot(v[0], v[1], v[2]);
  return v.length === 3 && Number.isFinite(n) && n > 1e-12 ? v.map((c) => c / n) : null;
}

const dot = (a: ArrayLike<number>, b: ArrayLike<number>, o = 0) => a[o] * b[0] + a[o + 1] * b[1] + a[o + 2] * b[2];

/** Normal unitaria del plano o null si la definición no la fija todavía (puntos alineados, vector nulo). */
export function planeNormal(plane: PlaneSpec): number[] | null {
  if (plane.points) {
    const [a, b, c] = plane.points;
    if (!a || !b || !c) return null;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    return unit([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
  }
  if (plane.normal) return unit(plane.normal);
  return [...AXES[plane.axis ?? "z"]];
}

/** Índices de los nodos del ámbito: paredes (cuerpo) o toda la superficie de contorno (dominio). */
export function scopeNodes(surface: SurfaceData, scope: "body" | "domain"): { nodes: number[] | null; scope: "body" | "domain" } {
  if (scope === "body") {
    const walls = new Set(surface.index.zones.filter((z) => z.kind === "wall" || z.kind === "patch").map((z) => z.index));
    const out = new Set<number>();
    for (let k = 0; k < surface.triFace.length; k++) {
      if (!walls.has(surface.faceZone[surface.triFace[k]])) continue;
      for (let j = 0; j < 3; j++) out.add(surface.triangles[3 * k + j]);
    }
    if (out.size) return { nodes: [...out], scope: "body" };
  }
  return { nodes: null, scope: "domain" };
}

/** Plano resuelto en el cliente (mismo criterio que `postprocess.resolve_plane`) o null. */
export function resolvePlane(plane: PlaneSpec, surface: SurfaceData | null, refLength: number | null): PlaneInfo | null {
  const n = planeNormal(plane);
  if (!n) return null;
  if (plane.points) {
    const d = dot(plane.points[0], n);
    return { origin: plane.points[0], normal: n, d, equation: planeEquation(n, d), placement: { points: plane.points } };
  }
  if (plane.origin) {
    const d = dot(plane.origin, n);
    return { origin: plane.origin, normal: n, d, equation: planeEquation(n, d), placement: { origin: plane.origin } };
  }
  if (plane.coordinate !== undefined && plane.coordinate !== null) {
    const info = rangeAlong(surface, plane.scope ?? "domain", n);
    const d = plane.coordinate;
    return { origin: info ? originOn(info.center, n, d) : n.map((c) => c * d), normal: n, d, equation: planeEquation(n, d), scope: info?.scope, scope_range: info?.range, placement: { coordinate: d } };
  }
  const info = rangeAlong(surface, plane.scope ?? "domain", n);
  if (!info) return null;
  const [smin, smax] = info.range;
  let d: number;
  if (plane.x_over_l !== undefined && plane.x_over_l !== null) {
    if (!refLength) return null;
    d = smin + plane.x_over_l * refLength;
  } else {
    d = smin + (plane.position ?? 0.5) * (smax - smin);
  }
  return { origin: originOn(info.center, n, d), normal: n, d, equation: planeEquation(n, d), scope: info.scope, scope_requested: plane.scope ?? "domain", scope_range: info.range, placement: plane.x_over_l !== undefined ? { x_over_l: plane.x_over_l } : { position: plane.position ?? 0.5 } };
}

function rangeAlong(surface: SurfaceData | null, scope: "body" | "domain", n: number[]) {
  if (!surface) return null;
  const { nodes, scope: used } = scopeNodes(surface, scope);
  const P = surface.points;
  let smin = Infinity, smax = -Infinity;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const visit = (i: number) => {
    const s = dot(P, n, 3 * i);
    if (s < smin) smin = s;
    if (s > smax) smax = s;
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], P[3 * i + k]);
      hi[k] = Math.max(hi[k], P[3 * i + k]);
    }
  };
  if (nodes) nodes.forEach(visit);
  else for (let i = 0; i < P.length / 3; i++) visit(i);
  if (!Number.isFinite(smin)) return null;
  return { range: [smin, smax] as [number, number], center: lo.map((l, k) => 0.5 * (l + hi[k])), size: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), scope: used };
}

/** Diagonal de la caja del ámbito: tamaño del cuadrado con que se dibuja el plano pendiente. */
export function scopeSize(surface: SurfaceData | null, scope: "body" | "domain"): number {
  return rangeAlong(surface, scope, [1, 0, 0])?.size ?? 1;
}

function originOn(center: number[], n: number[], d: number): number[] {
  const s = d - dot(center, n);
  return center.map((c, k) => c + s * n[k]);
}

export function planeEquation(n: number[], d: number): string {
  const f = (v: number) => (Math.abs(v) < 1e-12 ? "0" : Number(v.toPrecision(6)).toString());
  return `${f(n[0])}·x + ${f(n[1])}·y + ${f(n[2])}·z = ${f(d)} m`;
}

/** Clave de una petición: si cambia, lo que se ve está pendiente de actualizar. */
export function requestKey(parts: unknown[]): string {
  return JSON.stringify(parts);
}

/** Lo que necesita la geometría: también lo tienen las isosuperficies y los umbrales (fase 17). */
export type SliceGeometrySource = Pick<SliceResult, "points" | "triangles" | "sampling">;

/** Geometría para el visor: por celda, tres vértices propios por triángulo con el valor de su celda. */
export function sliceGeometry(r: SliceGeometrySource, values: (number | null)[]): { points: Float32Array; triangles: Uint32Array | null; values: (number | null)[] } {
  if (r.sampling?.association !== "triangle") return { points: Float32Array.from(r.points), triangles: Uint32Array.from(r.triangles), values };
  const nt = r.triangles.length / 3;
  const pts = new Float32Array(9 * nt);
  const vals: (number | null)[] = new Array(3 * nt);
  for (let k = 0; k < nt; k++) {
    for (let j = 0; j < 3; j++) {
      const p = r.triangles[3 * k + j];
      pts[9 * k + 3 * j] = r.points[3 * p];
      pts[9 * k + 3 * j + 1] = r.points[3 * p + 1];
      pts[9 * k + 3 * j + 2] = r.points[3 * p + 2];
      vals[3 * k + j] = values[k] ?? null;
    }
  }
  return { points: pts, triangles: null, values: vals };
}

/** Peso de cada valor del corte para los percentiles por área: por punto o por triángulo. */
export function sliceWeights(r: SliceGeometrySource): Float64Array {
  const P = r.points, T = r.triangles;
  const triArea = (k: number) => {
    const [a, b, c] = [T[3 * k], T[3 * k + 1], T[3 * k + 2]];
    const ux = P[3 * b] - P[3 * a], uy = P[3 * b + 1] - P[3 * a + 1], uz = P[3 * b + 2] - P[3 * a + 2];
    const vx = P[3 * c] - P[3 * a], vy = P[3 * c + 1] - P[3 * a + 1], vz = P[3 * c + 2] - P[3 * a + 2];
    return 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  };
  if (r.sampling?.association === "triangle") return Float64Array.from({ length: T.length / 3 }, (_, k) => triArea(k));
  const out = new Float64Array(P.length / 3);
  for (let k = 0; k < T.length / 3; k++) {
    const a = triArea(k) / 3;
    for (let j = 0; j < 3; j++) out[T[3 * k + j]] += a;
  }
  return out;
}

/** `count` cortes paralelos al dado, separados `spacing` metros a partir de su plano. */
export function sliceFamily(base: SliceDef, info: PlaneInfo, count: number, spacing: number, taken: SliceDef[]): SliceDef[] {
  const out: SliceDef[] = [];
  const all = [...taken];
  for (let k = 1; k <= count; k++) {
    const id = nextSliceId(all);
    const s: SliceDef = { ...base, id, name: `${base.name || base.id} +${k}`, plane: { normal: info.normal, coordinate: info.d + k * spacing, scope: base.plane.scope ?? "domain" } };
    all.push(s);
    out.push(s);
  }
  return out;
}

/** Posiciones (0–1 del ámbito) de un barrido de `steps` cortes. */
export function sweepPositions(steps: number): number[] {
  const n = Math.max(2, Math.round(steps));
  return Array.from({ length: n }, (_, k) => k / (n - 1));
}

/** Plano tras arrastrar el manipulador a la distancia `d`: misma normal, posición en metros. */
export function draggedPlane(plane: PlaneSpec, info: PlaneInfo, d: number): PlaneSpec {
  return { normal: info.normal, coordinate: d, scope: plane.scope ?? "domain" };
}
