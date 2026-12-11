// Picking acelerado del visor de resultados CFD (plan CFD nativo, 17.4).
//
// Árbol de cajas (BVH) sobre los triángulos de una geometría (posiciones sin índice o con índice),
// construido una vez por topología. Particiona por la mediana del centroide en el eje más largo y
// guarda hojas de `LEAF` triángulos (la mediana se elige sin ordenar el tramo). El rayo recorre primero la caja más cercana y descarta las que
// empiezan más lejos que el mejor impacto. Möller–Trumbore por las dos caras, como `DoubleSide`.
// Devuelve el mismo triángulo que el Raycaster de three.js (lo comprueba el arnés), pero no recorre
// todos los triángulos en cada movimiento del ratón. Sólo sirve para elegir lo que hay bajo el
// cursor: nada de lo que se integra pasa por aquí.

export const LEAF = 8;

export interface TriBvh {
  /** Caja de cada nodo: min xyz, max xyz. */
  box: Float32Array;
  /** Hijo izquierdo (el derecho es el siguiente nodo creado tras su subárbol) o −1 en una hoja. */
  left: Int32Array;
  right: Int32Array;
  /** En una hoja: primer elemento de `order` y cuántos. */
  start: Int32Array;
  count: Int32Array;
  /** Triángulos en el orden de las hojas. */
  order: Uint32Array;
  nodes: number;
}

export interface TriHit { triangle: number; t: number; u: number; v: number; point: [number, number, number] }

function vertex(pos: ArrayLike<number>, index: ArrayLike<number> | null, tri: number, j: number): number {
  return index ? index[3 * tri + j] : 3 * tri + j;
}

/** Deja en `order[k]` el elemento k-ésimo por centroide en `axis` y a cada lado los menores/mayores
 * (selección de Hoare, O(n) de media: no hace falta ordenar todo el tramo). */
function selectMedian(order: Uint32Array, cen: Float32Array, axis: number, lo: number, hi: number, k: number): void {
  while (hi > lo) {
    const pivot = cen[3 * order[(lo + hi) >> 1] + axis];
    let i = lo, j = hi;
    while (i <= j) {
      while (cen[3 * order[i] + axis] < pivot) i++;
      while (cen[3 * order[j] + axis] > pivot) j--;
      if (i <= j) {
        const t = order[i]; order[i] = order[j]; order[j] = t;
        i++; j--;
      }
    }
    if (k <= j) hi = j;
    else if (k >= i) lo = i;
    else return;
  }
}

export function buildBvh(pos: ArrayLike<number>, index: ArrayLike<number> | null = null): TriBvh {
  const nTri = index ? Math.floor(index.length / 3) : Math.floor(pos.length / 9);
  const cen = new Float32Array(3 * nTri);
  const tmin = new Float32Array(3 * nTri);
  const tmax = new Float32Array(3 * nTri);
  for (let t = 0; t < nTri; t++) {
    for (let a = 0; a < 3; a++) {
      let lo = Infinity, hi = -Infinity, s = 0;
      for (let j = 0; j < 3; j++) {
        const x = pos[3 * vertex(pos, index, t, j) + a];
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
        s += x;
      }
      tmin[3 * t + a] = lo;
      tmax[3 * t + a] = hi;
      cen[3 * t + a] = s / 3;
    }
  }
  const maxNodes = Math.max(1, 2 * Math.ceil(nTri / LEAF) * 2);
  const box = new Float32Array(6 * maxNodes);
  const left = new Int32Array(maxNodes).fill(-1);
  const right = new Int32Array(maxNodes).fill(-1);
  const start = new Int32Array(maxNodes);
  const count = new Int32Array(maxNodes);
  const order = Uint32Array.from({ length: nTri }, (_, i) => i);
  let nodes = 0;
  // pila explícita: [nodo, desde, hasta)
  const stack: [number, number, number][] = [[nodes++, 0, nTri]];
  while (stack.length) {
    const [node, from, to] = stack.pop()!;
    const b = 6 * node;
    box[b] = box[b + 1] = box[b + 2] = Infinity;
    box[b + 3] = box[b + 4] = box[b + 5] = -Infinity;
    let cmin0 = Infinity, cmin1 = Infinity, cmin2 = Infinity, cmax0 = -Infinity, cmax1 = -Infinity, cmax2 = -Infinity;
    for (let i = from; i < to; i++) {
      const t = order[i];
      for (let a = 0; a < 3; a++) {
        if (tmin[3 * t + a] < box[b + a]) box[b + a] = tmin[3 * t + a];
        if (tmax[3 * t + a] > box[b + 3 + a]) box[b + 3 + a] = tmax[3 * t + a];
      }
      const c0 = cen[3 * t], c1 = cen[3 * t + 1], c2 = cen[3 * t + 2];
      if (c0 < cmin0) cmin0 = c0; if (c0 > cmax0) cmax0 = c0;
      if (c1 < cmin1) cmin1 = c1; if (c1 > cmax1) cmax1 = c1;
      if (c2 < cmin2) cmin2 = c2; if (c2 > cmax2) cmax2 = c2;
    }
    const n = to - from;
    const ext = [cmax0 - cmin0, cmax1 - cmin1, cmax2 - cmin2];
    const axis = ext[0] >= ext[1] && ext[0] >= ext[2] ? 0 : ext[1] >= ext[2] ? 1 : 2;
    if (n <= LEAF || ext[axis] <= 0 || nodes + 2 > maxNodes) {
      start[node] = from;
      count[node] = n;
      continue;
    }
    const mid = from + (n >> 1);
    selectMedian(order, cen, axis, from, to - 1, mid);
    const l = nodes++;
    const r = nodes++;
    left[node] = l;
    right[node] = r;
    stack.push([r, mid, to], [l, from, mid]);
  }
  return { box, left, right, start, count, order, nodes };
}

function slab(box: Float32Array, n: number, o: number[], inv: number[], best: number): number {
  const b = 6 * n;
  let t0 = 0, t1 = best;
  for (let a = 0; a < 3; a++) {
    let ta = (box[b + a] - o[a]) * inv[a];
    let tb = (box[b + 3 + a] - o[a]) * inv[a];
    if (ta > tb) [ta, tb] = [tb, ta];
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return Infinity;
  }
  return t0;
}

/** Impacto más cercano del rayo (origen, dirección; no hace falta normalizar) o null. */
export function raycastBvh(bvh: TriBvh, pos: ArrayLike<number>, index: ArrayLike<number> | null, o: number[], d: number[]): TriHit | null {
  if (!bvh.nodes || !bvh.order.length) return null;
  const inv = d.map((x) => (x !== 0 ? 1 / x : x >= 0 ? 1e300 : -1e300));
  let best = Infinity;
  let hit: TriHit | null = null;
  const stack: number[] = [0];
  while (stack.length) {
    const n = stack.pop()!;
    if (slab(bvh.box, n, o, inv, best) === Infinity) continue;
    if (bvh.left[n] < 0) {
      for (let i = bvh.start[n]; i < bvh.start[n] + bvh.count[n]; i++) {
        const tri = bvh.order[i];
        const a = 3 * vertex(pos, index, tri, 0), b = 3 * vertex(pos, index, tri, 1), c = 3 * vertex(pos, index, tri, 2);
        const e1x = pos[b] - pos[a], e1y = pos[b + 1] - pos[a + 1], e1z = pos[b + 2] - pos[a + 2];
        const e2x = pos[c] - pos[a], e2y = pos[c + 1] - pos[a + 1], e2z = pos[c + 2] - pos[a + 2];
        const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-30) continue;
        const id = 1 / det;
        const sx = o[0] - pos[a], sy = o[1] - pos[a + 1], sz = o[2] - pos[a + 2];
        const u = (sx * px + sy * py + sz * pz) * id;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const v = (d[0] * qx + d[1] * qy + d[2] * qz) * id;
        if (v < 0 || u + v > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * id;
        if (t > 0 && t < best) {
          best = t;
          hit = { triangle: tri, t, u, v, point: [o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2]] };
        }
      }
      continue;
    }
    const l = bvh.left[n], r = bvh.right[n];
    const tl = slab(bvh.box, l, o, inv, best), trr = slab(bvh.box, r, o, inv, best);
    // la más cercana se recorre primero (se apila la última)
    if (tl <= trr) {
      if (trr !== Infinity) stack.push(r);
      if (tl !== Infinity) stack.push(l);
    } else {
      if (tl !== Infinity) stack.push(l);
      if (trr !== Infinity) stack.push(r);
    }
  }
  return hit;
}
