// cadPick (CV-3) — elección de caras, aristas y vértices bajo el cursor, en pantalla.
//
// Lógica pura, sin three.js ni DOM (la usa `components/cad/viewer/useEntityPicking.ts`, que
// proyecta la geometría y lee la profundidad del impacto en la malla):
//   · distancia de un punto a una polilínea proyectada y vértice más cercano, con tolerancia en px;
//   · oclusión por profundidad: una arista o un vértice detrás de la primera cara que toca el rayo
//     no se puede elegir (salvo que esté en esa misma superficie);
//   · pila de lo que queda bajo el cursor («Seleccionar otra»): vértices, aristas y caras, cada
//     grupo de delante hacia atrás, filtrada por lo que acepta el filtro o el slot activo.

export type PickKind = "face" | "edge" | "vertex" | "body";

/** Punto proyectado: `x`, `y` en píxeles del lienzo y `d` = profundidad en vista (mm, > 0 delante). */
export interface ScreenPoint {
  x: number;
  y: number;
  d: number;
}

export interface Candidate {
  kind: PickKind;
  index: number;
  /** Profundidad en vista del punto elegido (mm). */
  depth: number;
  /** Distancia en píxeles al cursor (0 para caras). */
  dist: number;
  /** Sólido del inventario (caras) o null. */
  solid?: number | null;
  geom?: string | null;
}

/** Tolerancias por defecto en píxeles (preselección a 6 px de una arista, 8 px de un vértice). */
export const EDGE_TOL_PX = 6;
export const VERTEX_TOL_PX = 8;

/** Distancia al segmento AB y profundidad interpolada en el punto más cercano. */
export function segmentDistance(px: number, py: number, a: ScreenPoint, b: ScreenPoint): { dist: number; depth: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len2)) : 0;
  const x = a.x + t * dx;
  const y = a.y + t * dy;
  return { dist: Math.hypot(px - x, py - y), depth: a.d + t * (b.d - a.d) };
}

/** Distancia del cursor a una polilínea proyectada (puntos detrás de la cámara se ignoran). */
export function polylineDistance(px: number, py: number, pts: readonly ScreenPoint[]): { dist: number; depth: number } | null {
  let best: { dist: number; depth: number } | null = null;
  for (let i = 0; i + 1 < pts.length; i++) {
    if (pts[i].d <= 0 || pts[i + 1].d <= 0) continue;
    const r = segmentDistance(px, py, pts[i], pts[i + 1]);
    if (!best || r.dist < best.dist) best = r;
  }
  return best;
}

/**
 * ¿Visible? Delante de la primera cara del rayo, o sobre ella (una arista pertenece a la cara que
 * la limita): `depth ≤ faceDepth · (1 + rel) + abs`. Sin cara bajo el cursor, siempre visible.
 */
export function visibleAt(depth: number, faceDepth: number | null, rel = 0.01, abs = 0.05): boolean {
  if (faceDepth === null) return true;
  return depth <= faceDepth * (1 + rel) + abs;
}

export interface EdgeLike {
  index: number;
  pts: readonly ScreenPoint[];
  geom?: string | null;
}

export interface VertexLike {
  index: number;
  p: ScreenPoint;
}

export interface FaceHit {
  index: number;
  depth: number;
  solid: number | null;
  geom?: string | null;
}

/** Orden de la pila: vértices, aristas y caras; dentro de cada tipo, cercanía y luego profundidad. */
const KIND_ORDER: Record<PickKind, number> = { vertex: 0, edge: 1, face: 2, body: 3 };

export function sortCandidates(cands: Candidate[]): Candidate[] {
  return cands.slice().sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.dist - b.dist || a.depth - b.depth);
}

/**
 * Todo lo que queda bajo el cursor, ya ordenado. `faces` = impactos del rayo en la malla, de delante
 * a atrás (la primera da la oclusión de aristas y vértices). `accepts` filtra (filtro de selección o
 * slot activo); `body` se resuelve con el sólido de la cara.
 */
export function stackAt(
  px: number,
  py: number,
  edges: readonly EdgeLike[],
  vertices: readonly VertexLike[],
  faces: readonly FaceHit[],
  accepts: readonly PickKind[],
  tol: { edge?: number; vertex?: number } = {},
): Candidate[] {
  const front = faces.length ? faces[0].depth : null;
  const out: Candidate[] = [];
  if (accepts.includes("vertex")) {
    const t = tol.vertex ?? VERTEX_TOL_PX;
    for (const v of vertices) {
      if (v.p.d <= 0) continue;
      const dist = Math.hypot(px - v.p.x, py - v.p.y);
      if (dist <= t && visibleAt(v.p.d, front)) out.push({ kind: "vertex", index: v.index, depth: v.p.d, dist });
    }
  }
  if (accepts.includes("edge")) {
    const t = tol.edge ?? EDGE_TOL_PX;
    for (const e of edges) {
      const r = polylineDistance(px, py, e.pts);
      if (r && r.dist <= t && visibleAt(r.depth, front)) out.push({ kind: "edge", index: e.index, depth: r.depth, dist: r.dist, geom: e.geom ?? null });
    }
  }
  if (accepts.includes("face")) {
    for (const f of faces) out.push({ kind: "face", index: f.index, depth: f.depth, dist: 0, solid: f.solid, geom: f.geom ?? null });
  }
  if (accepts.includes("body")) {
    const seen = new Set<number>();
    for (const f of faces) {
      if (f.solid === null || seen.has(f.solid)) continue;
      seen.add(f.solid);
      out.push({ kind: "body", index: f.solid, depth: f.depth, dist: 0, solid: f.solid });
    }
  }
  return sortCandidates(out);
}

/** «Seleccionar otra»: siguiente de la pila (vuelve al principio al llegar al final). */
export function nextInStack(stack: readonly Candidate[], current: Candidate | null): Candidate | null {
  if (!stack.length) return null;
  if (!current) return stack[0];
  const i = stack.findIndex((c) => c.kind === current.kind && c.index === current.index);
  return stack[(i + 1) % stack.length];
}

/** Clave estable de un candidato (selección y preselección). */
export function candidateKey(c: Pick<Candidate, "kind" | "index"> | null): string | null {
  return c ? `${c.kind}:${c.index}` : null;
}

/** Cara del índice de malla que contiene el triángulo `tri` (búsqueda binaria en `[tri_start, tri_end)`). */
export function faceOfTriangle(index: ReadonlyArray<{ face: number; tri_start: number; tri_end: number }>, tri: number): number | null {
  let lo = 0;
  let hi = index.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const e = index[mid];
    if (tri < e.tri_start) hi = mid - 1;
    else if (tri >= e.tri_end) lo = mid + 1;
    else return e.face;
  }
  return null;
}
