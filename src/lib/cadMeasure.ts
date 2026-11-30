// cadMeasure (CV-5) — medir en el visor a partir de las HUELLAS que mide el worker al traducir la
// selección (`/select/translate` devuelve `fp`: centro, dirección, radio y tamaño exactos de la
// entidad B-rep). Puro: sin React ni DOM.
//
// Qué es exacto y qué no (se dice en el resultado con `exact`):
//   · una entidad: longitud de arista, área de cara, radio/diámetro de arco o cilindro, posición de
//     un vértice → exactos;
//   · dos entidades: vértice–vértice, vértice–plano, vértice–recta, plano–plano paralelos,
//     recta–recta paralelas, recta–plano paralelos → distancia exacta (a la recta o plano
//     INFINITOS que contienen la entidad); ángulo entre planos, rectas o recta y plano → exacto;
//   · cualquier otro par → distancia entre centros (`exact: false`): no es la distancia mínima,
//     que necesitaría al worker (BRepExtrema) y no está en esta versión.

export interface MeasureFp {
  kind: "face" | "edge" | "vertex";
  geom: string;
  center: number[];
  dir?: number[] | null;
  size: number;
  radius?: number | null;
}

export type MeasureKind =
  | "length" | "area" | "radius" | "diameter" | "position"
  | "distance" | "distance_centers" | "angle";

export interface MeasureRow {
  kind: MeasureKind;
  /** mm, mm² o grados; `position` lleva `vector`. */
  value: number;
  vector?: [number, number, number];
  exact: boolean;
}

type V = [number, number, number];
const v3 = (a: number[]): V => [a[0] ?? 0, a[1] ?? 0, a[2] ?? 0];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V): number => Math.sqrt(dot(a, a));
const unit = (a: V): V | null => {
  const n = norm(a);
  return n < 1e-12 ? null : [a[0] / n, a[1] / n, a[2] / n];
};

/** Tolerancia angular de «paralelo» (grados). */
export const PARALLEL_DEG = 1e-3;

const isPlane = (f: MeasureFp) => f.kind === "face" && f.geom === "PLANE" && !!f.dir;
const isLine = (f: MeasureFp) => f.kind === "edge" && f.geom === "LINE" && !!f.dir;
const isPoint = (f: MeasureFp) => f.kind === "vertex";

/** Ángulo (0–90°) entre dos direcciones sin sentido. */
function lineAngle(a: V, b: V): number {
  const c = Math.min(1, Math.abs(dot(a, b)));
  return (Math.acos(c) * 180) / Math.PI;
}

function single(f: MeasureFp): MeasureRow[] {
  const out: MeasureRow[] = [];
  if (f.kind === "vertex") out.push({ kind: "position", value: 0, vector: v3(f.center), exact: true });
  if (f.kind === "edge") out.push({ kind: "length", value: f.size, exact: true });
  if (f.kind === "face") out.push({ kind: "area", value: f.size, exact: true });
  if (typeof f.radius === "number" && f.radius > 0) {
    out.push({ kind: "radius", value: f.radius, exact: true });
    out.push({ kind: "diameter", value: 2 * f.radius, exact: true });
  }
  return out;
}

function pointToLine(p: V, c: V, d: V): number {
  return norm(cross(sub(p, c), d));
}

function pair(a: MeasureFp, b: MeasureFp): MeasureRow[] {
  const ca = v3(a.center);
  const cb = v3(b.center);
  const da = a.dir ? unit(v3(a.dir)) : null;
  const db = b.dir ? unit(v3(b.dir)) : null;
  // Ordena para tratar cada combinación una vez: punto < recta < plano.
  const rank = (f: MeasureFp) => (isPoint(f) ? 0 : isLine(f) ? 1 : isPlane(f) ? 2 : 3);
  if (rank(a) > rank(b)) return pair(b, a);
  if (isPoint(a) && isPoint(b)) return [{ kind: "distance", value: norm(sub(cb, ca)), exact: true }];
  if (isPoint(a) && isLine(b) && db) return [{ kind: "distance", value: pointToLine(ca, cb, db), exact: true }];
  if (isPoint(a) && isPlane(b) && db) return [{ kind: "distance", value: Math.abs(dot(sub(ca, cb), db)), exact: true }];
  if (isLine(a) && isLine(b) && da && db) {
    const ang = lineAngle(da, db);
    if (ang <= PARALLEL_DEG) return [{ kind: "distance", value: pointToLine(ca, cb, db), exact: true }, { kind: "angle", value: 0, exact: true }];
    return [{ kind: "angle", value: ang, exact: true }, { kind: "distance_centers", value: norm(sub(cb, ca)), exact: false }];
  }
  if (isLine(a) && isPlane(b) && da && db) {
    const ang = 90 - lineAngle(da, db);
    if (Math.abs(ang) <= PARALLEL_DEG) return [{ kind: "distance", value: Math.abs(dot(sub(ca, cb), db)), exact: true }, { kind: "angle", value: 0, exact: true }];
    return [{ kind: "angle", value: ang, exact: true }];
  }
  if (isPlane(a) && isPlane(b) && da && db) {
    const ang = lineAngle(da, db);
    if (ang <= PARALLEL_DEG) return [{ kind: "distance", value: Math.abs(dot(sub(cb, ca), da)), exact: true }, { kind: "angle", value: 0, exact: true }];
    return [{ kind: "angle", value: ang, exact: true }];
  }
  return [{ kind: "distance_centers", value: norm(sub(cb, ca)), exact: false }];
}

/** Medidas de una o dos entidades (las de cada una por separado no se repiten con dos). */
export function measure(items: readonly MeasureFp[]): MeasureRow[] {
  if (items.length === 0) return [];
  if (items.length === 1) return single(items[0]);
  return pair(items[0], items[1]);
}

/** Texto del valor (mm con 3 decimales significativos, grados con 2). */
export function formatMeasure(row: MeasureRow): string {
  const r = (x: number, d: number) => String(Math.round(x * 10 ** d) / 10 ** d);
  if (row.kind === "position" && row.vector) return `(${row.vector.map((x) => r(x, 3)).join(", ")}) mm`;
  if (row.kind === "angle") return `${r(row.value, 2)}°`;
  if (row.kind === "area") return `${r(row.value, 3)} mm²`;
  return `${r(row.value, 3)} mm`;
}
