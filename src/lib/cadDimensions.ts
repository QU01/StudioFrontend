// cadDimensions — cotas del dibujo libre del editor CAD (lienzo de `SketchDrawDialog`).
//
// Módulo PURO (sin React). Una cota es MOTRIZ: fijar su valor mueve los puntos del contorno hasta
// cumplirla junto con las demás cotas. El sistema se resuelve por Gauss-Newton de mínimo movimiento
// (paso de norma mínima ponderada, Jacobiano por diferencias finitas): de todas las geometrías que
// cumplen las cotas se queda con una cercana a la actual, con el primer vértice casi anclado para
// que la forma crezca desde él.
//
// Además de las cotas se conservan las relaciones que la geometría ya tiene (lo que en un boceto de
// CAD serían restricciones automáticas): rectas horizontales y verticales, rectas contiguas
// perpendiculares y arcos contiguos de la misma circunferencia (el círculo del dibujo son dos
// arcos). Si con ellas no hay solución, se reintenta sólo con las cotas.
//
// Numeración de puntos (la misma que documenta `SketchDimension` en el backend): `start`, y por
// cada tramo su `through` (arco), sus `via` (spline) y su `to`, salvo el `to` del tramo que cierra
// en `start`, que es el mismo punto. El índice `ORIGIN` (−1) es el origen (0, 0) del plano: fijo, sirve
// para acotar la posición del dibujo (distancia, horizontal o vertical de un punto al origen).

import { circleThrough, endTangent, samePoint, sampleContour, snap, tangentArc, type Contour, type Dim, type Pt, type Seg } from "./cadDraw";

export const ORIGIN = -1;
const ORIGIN_PT: Pt = [0, 0];

/** Punto `r` de la numeración (o el origen). */
export const pointAt = (pts: Pt[], r: number): Pt => (r === ORIGIN ? ORIGIN_PT : pts[r]);

const isClosingSeg = (c: Contour, i: number) => i === c.segs.length - 1 && c.segs.length >= 2 && samePoint(c.segs[i].to, c.start, 1e-9);

/** Puntos acotables del contorno en el orden de la numeración. */
export function contourPoints(c: Contour): Pt[] {
  const out: Pt[] = [c.start];
  c.segs.forEach((s, i) => {
    if (s.kind === "arc" && s.through) out.push(s.through);
    if (s.kind === "spline") out.push(...(s.via ?? []));
    if (!isClosingSeg(c, i)) out.push(s.to);
  });
  return out;
}

/** El contorno con sus puntos sustituidos por `pts` (misma numeración que `contourPoints`). */
export function withPoints(c: Contour, pts: Pt[]): Contour {
  let k = 1;
  const start = pts[0];
  const segs = c.segs.map((s, i) => {
    const through = s.kind === "arc" && s.through ? pts[k++] : undefined;
    const via = s.kind === "spline" ? (s.via ?? []).map(() => pts[k++]) : undefined;
    const to = isClosingSeg(c, i) ? start : pts[k++];
    return { ...s, to, ...(through ? { through } : {}), ...(via ? { via } : {}) };
  });
  return { ...c, start, segs };
}

/** Índices (en `contourPoints`) del punto inicial y final de cada tramo. */
export function segEnds(c: Contour): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let from = 0;
  let k = 1;
  c.segs.forEach((s, i) => {
    if (s.kind === "arc" && s.through) k++;
    if (s.kind === "spline") k += (s.via ?? []).length;
    const to = isClosingSeg(c, i) ? 0 : k++;
    out.push([from, to]);
    from = to;
  });
  return out;
}

/**
 * La misma cadena (abierta) recorrida al revés, para seguir dibujando desde su primer punto. Un arco
 * tangente pasa a arco por 3 puntos (por su punto medio: misma forma, ya sin depender del tramo
 * anterior) y las cotas se renumeran; null si algún tramo es imposible.
 */
export function reverseContour(c: Contour): Contour | null {
  const n = c.segs.length;
  if (n === 0) return c;
  // Índice nuevo de cada punto viejo; `to` de los tramos en orden inverso y sus controles al revés.
  const froms: Pt[] = c.segs.map((_, i) => (i === 0 ? c.start : c.segs[i - 1].to));
  const segs: Seg[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const s = c.segs[i];
    const to = froms[i];
    if (s.kind === "line") segs.push({ kind: "line", to });
    else if (s.kind === "arc") segs.push({ kind: "arc", through: s.through, to });
    else if (s.kind === "spline") segs.push({ kind: "spline", via: [...(s.via ?? [])].reverse(), to });
    else {
      const tin = endTangent({ start: c.start, segs: c.segs.slice(0, i) });
      const arc = tin ? tangentArc(froms[i], tin, s.to) : null;
      if (!arc) return null;
      const a0 = Math.atan2(froms[i][1] - arc.center[1], froms[i][0] - arc.center[0]);
      let a1 = Math.atan2(s.to[1] - arc.center[1], s.to[0] - arc.center[0]);
      if (arc.ccw && a1 <= a0) a1 += 2 * Math.PI;
      if (!arc.ccw && a1 >= a0) a1 -= 2 * Math.PI;
      const am = (a0 + a1) / 2;
      segs.push({ kind: "arc", through: snap([arc.center[0] + arc.r * Math.cos(am), arc.center[1] + arc.r * Math.sin(am)], null), to });
    }
  }
  const out: Contour = { start: c.segs[n - 1].to, segs };
  if (!c.dims?.length) return out;
  // Renumeración: se casa cada punto viejo con el nuevo por su papel (extremo o control de un tramo).
  const oldIdx = segEnds(c);
  const newIdx = segEnds(out);
  const map = new Map<number, number>([[ORIGIN, ORIGIN]]);
  const ctrl = (cc: Contour, i: number, ends: Array<[number, number]>): number[] => {
    const s = cc.segs[i];
    const k = s.kind === "arc" && s.through ? 1 : s.kind === "spline" ? (s.via ?? []).length : 0;
    return Array.from({ length: k }, (_, j) => ends[i][1] - k + j);
  };
  for (let i = 0; i < n; i++) {
    const j = n - 1 - i;
    map.set(oldIdx[i][0], newIdx[j][1]);
    map.set(oldIdx[i][1], newIdx[j][0]);
    const oc = ctrl(c, i, oldIdx);
    const nc = ctrl(out, j, newIdx).reverse();
    oc.forEach((o, k) => { if (nc[k] !== undefined && c.segs[i].kind !== "tangent_arc") map.set(o, nc[k]); });
  }
  const dims = c.dims.map((d): Dim => ({
    ...d,
    refs: d.kind === "radius" || d.kind === "angle" ? d.refs.map((r) => n - 1 - r) : d.refs.map((r) => map.get(r) ?? r),
  }));
  return { ...out, dims };
}

/** Radio del tramo `i` (arco por 3 puntos o tangente); null si no es un arco o es imposible. */
export function segRadius(c: Contour, i: number): number | null {
  const s = c.segs[i];
  if (!s) return null;
  const from = i === 0 ? c.start : c.segs[i - 1].to;
  if (s.kind === "arc") return s.through ? circleThrough(from, s.through, s.to)?.r ?? null : null;
  if (s.kind === "tangent_arc") {
    const tin = endTangent({ start: c.start, segs: c.segs.slice(0, i) });
    return tin ? tangentArc(from, tin, s.to)?.r ?? null : null;
  }
  return null;
}

/** Ángulo (grados, 0–180) entre las rectas `a` y `b`; con un vértice común, el que forman en él. */
export function lineAngle(c: Contour, a: number, b: number): number | null {
  const ends = segEnds(c);
  const pts = contourPoints(c);
  if (!ends[a] || !ends[b]) return null;
  let [a0, a1] = ends[a];
  let [b0, b1] = ends[b];
  const shared = [a0, a1].find((p) => p === b0 || p === b1);
  if (shared !== undefined) {
    // Rayos desde el vértice común hacia el otro extremo de cada recta.
    if (a1 === shared) [a0, a1] = [a1, a0];
    if (b1 === shared) [b0, b1] = [b1, b0];
  }
  const da: Pt = [pts[a1][0] - pts[a0][0], pts[a1][1] - pts[a0][1]];
  const db: Pt = [pts[b1][0] - pts[b0][0], pts[b1][1] - pts[b0][1]];
  if (Math.hypot(...da) < 1e-12 || Math.hypot(...db) < 1e-12) return null;
  const cross = da[0] * db[1] - da[1] * db[0];
  const dot = da[0] * db[0] + da[1] * db[1];
  return (Math.atan2(Math.abs(cross), dot) * 180) / Math.PI;
}

/** ¿Encaja la cota con el contorno (índices en rango, tramos del tipo que toca)? */
export function dimFits(c: Contour, d: Dim): boolean {
  const nPts = contourPoints(c).length;
  const isLine = (i: number) => c.segs[i]?.kind === "line";
  switch (d.kind) {
    case "distance":
    case "horizontal":
    case "vertical":
      return d.refs.length === 2 && d.refs.every((r) => r === ORIGIN || (r >= 0 && r < nPts)) && d.refs[0] !== d.refs[1];
    case "radius":
      return d.refs.length === 1 && d.refs[0] >= 0 && ["arc", "tangent_arc"].includes(c.segs[d.refs[0]]?.kind ?? "");
    case "angle":
      return d.refs.length === 2 && d.refs[0] !== d.refs[1] && d.refs.every((r) => r >= 0 && isLine(r));
  }
}

/** El contorno sin las cotas que ya no encajan (tras deshacer, o si el panel quitó vértices). */
export function pruneDims(c: Contour): Contour {
  if (!c.dims?.length) return c;
  const dims = c.dims.filter((d) => dimFits(c, d));
  if (dims.length === c.dims.length) return c;
  return dims.length ? { ...c, dims } : { start: c.start, segs: c.segs };
}

/** Valor actual de la magnitud acotada (mm o grados); null si no se puede medir. */
export function measureDim(c: Contour, d: Dim): number | null {
  if (!dimFits(c, d)) return null;
  if (d.kind === "radius") return segRadius(c, d.refs[0]);
  if (d.kind === "angle") return lineAngle(c, d.refs[0], d.refs[1]);
  const pts = contourPoints(c);
  const [a, b] = [pointAt(pts, d.refs[0]), pointAt(pts, d.refs[1])];
  if (d.kind === "horizontal") return Math.abs(b[0] - a[0]);
  if (d.kind === "vertical") return Math.abs(b[1] - a[1]);
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

/** ¿Cumple el contorno la cota (con tolerancia de dibujo: 1e-4 mm o 1e-4°)? */
export function dimSatisfied(c: Contour, d: Dim): boolean {
  const m = measureDim(c, d);
  return m !== null && Math.abs(m - d.value) <= 1e-4;
}

export type DimSolveError = "sobreacotado" | "tramoImposible";

type Residual = (c: Contour) => number;

/** Escala del dibujo (mm) para tolerancias y para pesar ángulos frente a longitudes. */
function scaleOf(pts: Pt[]): number {
  const us = pts.map((p) => p[0]);
  const vs = pts.map((p) => p[1]);
  return Math.max(Math.max(...us) - Math.min(...us), Math.max(...vs) - Math.min(...vs), 1);
}

function dimResiduals(c0: Contour, dims: Dim[], scale: number): Residual[] {
  const pts0 = contourPoints(c0);
  const bad = 10 * scale;
  return dims.map((d): Residual => {
    if (d.kind === "horizontal" || d.kind === "vertical") {
      // Con signo fijado en la geometría de partida: |Δ| no es derivable en 0 (cota 0 = alinear).
      const k = d.kind === "horizontal" ? 0 : 1;
      const delta0 = pointAt(pts0, d.refs[1])[k] - pointAt(pts0, d.refs[0])[k];
      const sign = delta0 < 0 ? -1 : 1;
      return (c) => {
        const p = contourPoints(c);
        return sign * (pointAt(p, d.refs[1])[k] - pointAt(p, d.refs[0])[k]) - d.value;
      };
    }
    if (d.kind === "angle") {
      return (c) => {
        const m = lineAngle(c, d.refs[0], d.refs[1]);
        return m === null ? bad : ((m - d.value) * Math.PI * scale) / 180;
      };
    }
    return (c) => {
      const m = measureDim(c, d);
      return m === null ? bad : m - d.value;
    };
  });
}

/** Relaciones que la geometría de partida ya cumple y que conviene conservar (ver cabecera). */
function autoRelations(c0: Contour, dims: Dim[], scale: number): Residual[] {
  const out: Residual[] = [];
  const ends = segEnds(c0);
  const tol = 1e-7 * scale;
  const dir = (c: Contour, i: number): Pt => {
    const p = contourPoints(c);
    const [a, b] = ends[i];
    return [p[b][0] - p[a][0], p[b][1] - p[a][1]];
  };
  const hv = new Set<number>();
  c0.segs.forEach((s, i) => {
    if (s.kind !== "line") return;
    const [du, dv] = dir(c0, i);
    if (Math.abs(dv) <= tol) out.push((c) => dir(c, i)[1]);
    else if (Math.abs(du) <= tol) out.push((c) => dir(c, i)[0]);
    else return;
    hv.add(i);
  });
  const angled = new Set(dims.filter((d) => d.kind === "angle").map((d) => [...d.refs].sort().join(",")));
  const n = c0.segs.length;
  const closed = n >= 2 && isClosingSeg(c0, n - 1);
  for (let i = 0; i < n; i++) {
    const j = i + 1 < n ? i + 1 : closed ? 0 : -1;
    if (j < 0 || j === i) continue;
    const [si, sj] = [c0.segs[i], c0.segs[j]];
    if (si.kind === "line" && sj.kind === "line" && !(hv.has(i) && hv.has(j)) && !angled.has([i, j].sort().join(","))) {
      const [a, b] = [dir(c0, i), dir(c0, j)];
      const na = Math.hypot(...a);
      const nb = Math.hypot(...b);
      if (na > 0 && nb > 0 && Math.abs(a[0] * b[0] + a[1] * b[1]) <= 1e-7 * na * nb) {
        out.push((c) => {
          const [p, q] = [dir(c, i), dir(c, j)];
          const np = Math.hypot(...p) || 1;
          const nq = Math.hypot(...q) || 1;
          return ((p[0] * q[0] + p[1] * q[1]) / (np * nq)) * scale;
        });
      }
    }
    if (si.kind === "arc" && sj.kind === "arc") {
      const circle = (c: Contour, k: number) => {
        const p = contourPoints(c);
        const [a, b] = ends[k];
        const s = c.segs[k];
        return s.through ? circleThrough(p[a], s.through, p[b]) : null;
      };
      const ci = circle(c0, i);
      const cj = circle(c0, j);
      if (ci && cj && Math.hypot(ci.center[0] - cj.center[0], ci.center[1] - cj.center[1]) <= 1e-6 * scale && Math.abs(ci.r - cj.r) <= 1e-6 * scale) {
        const bad = 10 * scale;
        out.push((c) => { const x = circle(c, i), y = circle(c, j); return x && y ? x.center[0] - y.center[0] : bad; });
        out.push((c) => { const x = circle(c, i), y = circle(c, j); return x && y ? x.center[1] - y.center[1] : bad; });
        out.push((c) => { const x = circle(c, i), y = circle(c, j); return x && y ? x.r - y.r : bad; });
      }
    }
  }
  return out;
}

/**
 * Resuelve A·y = b (A cuadrada) por eliminación gaussiana con pivoteo parcial; null si es singular.
 * CV-4: lo reutiliza el solver del boceto en el visor (`cadSketchSolver.ts`), que amplía este.
 */
export function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < 1e-300) return null;
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = col + 1; r < n; r++) {
      const f = M[r][col] / M[col][col];
      if (f === 0) continue;
      for (let k = col; k <= n; k++) M[r][k] -= f * M[col][k];
    }
  }
  const y = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * y[k];
    y[r] = s / M[r][r];
  }
  return y;
}

// Peso del primer vértice: en la práctica fijo (se mueve < 1e-6 mm si hay otra salida), pero el
// sistema sigue teniendo solución cuando sólo moviéndolo se cumple una cota.
const ANCHOR_WEIGHT = 1e9;

/** Gauss-Newton de norma mínima ponderada: x tal que F(x) = 0 cerca de x0; null si no converge. */
function gaussNewton(c0: Contour, residuals: Residual[], scale: number, anchor: number): Pt[] | null {
  const pts0 = contourPoints(c0);
  let x = pts0.flatMap((p) => [p[0], p[1]]);
  const n = x.length;
  const m = residuals.length;
  const winv = x.map((_, j) => (j >> 1 === anchor ? 1 / ANCHOR_WEIGHT : 1));
  const asPts = (v: number[]): Pt[] => pts0.map((_, i) => [v[2 * i], v[2 * i + 1]]);
  const F = (v: number[]) => {
    const c = withPoints(c0, asPts(v));
    return residuals.map((r) => r(c));
  };
  const norm2 = (r: number[]) => r.reduce((s, e) => s + e * e, 0);
  const tol = 1e-9 * scale;
  const h = 1e-7 * scale;
  let r = F(x);
  for (let it = 0; it < 80; it++) {
    if (r.some((e) => !Number.isFinite(e))) return null;
    if (Math.max(0, ...r.map(Math.abs)) <= tol) return asPts(x);
    const J: number[][] = Array.from({ length: m }, () => new Array<number>(n).fill(0));
    for (let j = 0; j < n; j++) {
      const xj = x[j];
      x[j] = xj + h;
      const rj = F(x);
      x[j] = xj;
      for (let i = 0; i < m; i++) J[i][j] = (rj[i] - r[i]) / h;
    }
    // (J W⁻¹ Jᵀ + μ I) y = r ;  dx = −W⁻¹ Jᵀ y  (μ pequeño: aguanta relaciones redundantes).
    const A: number[][] = Array.from({ length: m }, (_, i) =>
      Array.from({ length: m }, (_, k) => {
        let s = 0;
        for (let j = 0; j < n; j++) s += J[i][j] * winv[j] * J[k][j];
        return s;
      }),
    );
    const diag = Math.max(1e-30, ...A.map((row, i) => row[i]));
    for (let i = 0; i < m; i++) A[i][i] += 1e-12 * diag;
    const y = solveLinear(A, r);
    if (!y) return null;
    const dx = x.map((_, j) => {
      let s = 0;
      for (let i = 0; i < m; i++) s += J[i][j] * y[i];
      return -winv[j] * s;
    });
    // Búsqueda lineal: el residuo tiene que bajar.
    const before = norm2(r);
    let t = 1;
    let next = x.map((v, j) => v + dx[j]);
    let rn = F(next);
    while (!(norm2(rn) < before) && t > 1 / 1024) {
      t /= 2;
      next = x.map((v, j) => v + t * dx[j]);
      rn = F(next);
    }
    if (!(norm2(rn) < before)) return null;
    x = next;
    r = rn;
  }
  return Math.max(0, ...r.map(Math.abs)) <= tol ? asPts(x) : null;
}

/**
 * Contorno que cumple `dims` (que pasan a ser sus cotas) moviendo lo mínimo los puntos de `c`.
 * `anchor` es el punto casi fijo: el primer vértice, o el que se acaba de arrastrar.
 * Error si no hay solución (cotas incompatibles entre sí o imposibles) o si deja un tramo imposible.
 */
export function solveDims(c: Contour, dims: Dim[], anchor = 0): { contour: Contour } | { error: DimSolveError } {
  const valid = dims.filter((d) => dimFits(c, d));
  const base: Contour = { start: c.start, segs: c.segs, ...(valid.length ? { dims: valid } : {}) };
  if (!valid.length) return { contour: base };
  const scale = scaleOf(contourPoints(c));
  const own = dimResiduals(c, valid, scale);
  const pts = gaussNewton(c, [...own, ...autoRelations(c, valid, scale)], scale, anchor) ?? gaussNewton(c, own, scale, anchor);
  if (!pts) return { error: "sobreacotado" };
  // Fuera el ruido numérico (1e-6 mm, como el resto del dibujo).
  const out = withPoints(base, pts.map((p) => snap(p, null)));
  const ends = segEnds(out);
  const outPts = contourPoints(out);
  if (!sampleContour(out) || ends.some(([a, b]) => samePoint(outPts[a], outPts[b], 1e-9))) return { error: "tramoImposible" };
  return { contour: out };
}
