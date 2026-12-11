// cadSketchSolver (CV-4) — solver del boceto en el visor. Amplía el de `cadDimensions.ts` (ADR 0021
// §7): el mismo Gauss-Newton de MÍNIMO MOVIMIENTO ponderado (de todas las geometrías que cumplen
// las restricciones se queda con la más cercana a la actual) y el mismo `solveLinear`, ahora con:
//   · variables planas (coordenadas de todas las entidades) y Jacobiano disperso por diferencias
//     finitas: cada residuo sólo deriva respecto a las variables que toca;
//   · restricciones explícitas (coincidente, horizontal, vertical, paralela, perpendicular,
//     tangente, igual, concéntrica, simetría, fijar, punto medio) además de las cotas;
//   · amortiguación de Levenberg-Marquardt para que un sistema incompatible acabe en mínimos
//     cuadrados (y así se sabe QUÉ restricciones quedan sin cumplir: el conflicto se nombra);
//   · análisis del rango: grados de libertad restantes y estado por entidad (libre, fijada).
//
// Módulo PURO (sin React ni DOM). La caja: `solveSketch(model, opts)` → geometría nueva + estado.

import { solveLinear } from "./cadDimensions";
import {
  arcRadius,
  cross,
  dot,
  entityById,
  len,
  PLANE_REFS,
  splitRef,
  sub,
  type P2,
  type SkConstraint,
  type SkDimension,
  type SkEntity,
  type SketchModel,
} from "./cadSketchModel";

// ── Variables ─────────────────────────────────────────────────────────────────────

export interface Layout {
  /** Primera variable de cada entidad. */
  offset: Map<string, number>;
  x: Float64Array;
  /** 1 = el solver puede moverla. */
  free: Uint8Array;
}

function varCount(e: SkEntity): number {
  switch (e.kind) {
    case "point":
      return 2;
    case "line":
      return 4;
    case "circle":
      return 3;
    case "arc":
      return 6;
    case "spline":
      return 2 * (e.pts?.length ?? 0);
    case "ellipse":
      return 5; // centro, vértice del semieje mayor y semieje menor
  }
}

export function buildLayout(m: SketchModel): Layout {
  const offset = new Map<string, number>();
  let n = 0;
  for (const e of m.entities) {
    offset.set(e.id, n);
    n += varCount(e);
  }
  const x = new Float64Array(n);
  const free = new Uint8Array(n);
  for (const e of m.entities) {
    const o = offset.get(e.id)!;
    const vals: number[] =
      e.kind === "point" ? [...e.p!] : e.kind === "line" ? [...e.a!, ...e.b!] : e.kind === "circle" ? [...e.c!, e.r!] : e.kind === "arc" ? [...e.c!, ...e.a!, ...e.b!] : e.kind === "ellipse" ? [...e.c!, ...e.a!, e.r!] : (e.pts ?? []).flatMap((p) => [p[0], p[1]]);
    vals.forEach((v, i) => {
      x[o + i] = v;
      free[o + i] = e.fixed ? 0 : 1;
    });
  }
  // `fix`: las variables de la entidad o del punto fijado dejan de ser libres.
  for (const c of m.constraints) {
    if (c.kind !== "fix") continue;
    for (const ref of c.refs) {
      const pr = pointVars(m, { offset }, ref);
      if (pr && pr.k === "var") {
        free[pr.i] = 0;
        free[pr.i + 1] = 0;
        continue;
      }
      const e = entityById(m, ref);
      if (e) for (let i = 0; i < varCount(e); i++) free[offset.get(e.id)! + i] = 0;
    }
  }
  return { offset, x, free };
}

/** Modelo con las coordenadas de `x`. */
export function writeBack(m: SketchModel, layout: Layout, x: Float64Array): SketchModel {
  const entities = m.entities.map((e): SkEntity => {
    const o = layout.offset.get(e.id)!;
    const p = (i: number): P2 => [x[o + i], x[o + i + 1]];
    switch (e.kind) {
      case "point":
        return { ...e, p: p(0) };
      case "line":
        return { ...e, a: p(0), b: p(2) };
      case "circle":
        return { ...e, c: p(0), r: x[o + 2] };
      case "arc":
        return { ...e, c: p(0), a: p(2), b: p(4) };
      case "spline":
        return { ...e, pts: (e.pts ?? []).map((_, k) => p(2 * k)) };
      case "ellipse":
        return { ...e, c: p(0), a: p(2), r: x[o + 4] };
    }
  });
  return { ...m, entities };
}

type PVar = { k: "var"; i: number } | { k: "const"; p: P2 };

/** Variables del punto que nombra `ref` (índice de la x; la y es la siguiente) o una constante. */
export function pointVars(m: SketchModel, layout: Pick<Layout, "offset">, ref: string): PVar | null {
  if (ref === "origin") return { k: "const", p: [0, 0] };
  const { id, sub: s } = splitRef(ref);
  const e = entityById(m, id);
  const o = layout.offset.get(id);
  if (!e || o === undefined) return null;
  if (e.kind === "point" && !s) return { k: "var", i: o };
  if (s === "center" && (e.kind === "circle" || e.kind === "arc" || e.kind === "ellipse")) return { k: "var", i: o };
  if (s === "start") {
    if (e.kind === "ellipse") return { k: "var", i: o + 2 };
    if (e.kind === "line") return { k: "var", i: o };
    if (e.kind === "arc") return { k: "var", i: o + 2 };
    if (e.kind === "spline") return { k: "var", i: o };
  }
  if (s === "end") {
    if (e.kind === "line") return { k: "var", i: o + 2 };
    if (e.kind === "arc") return { k: "var", i: o + 4 };
    if (e.kind === "spline") return { k: "var", i: o + 2 * ((e.pts?.length ?? 1) - 1) };
  }
  return null;
}

const getP = (x: Float64Array, v: PVar): P2 => (v.k === "const" ? v.p : [x[v.i], x[v.i + 1]]);
const varsOf = (...vs: PVar[]): number[] => vs.flatMap((v) => (v.k === "var" ? [v.i, v.i + 1] : []));

function lineVars(m: SketchModel, layout: Layout, ref: string): [PVar, PVar] | null {
  if (ref === "axis_x") return [{ k: "const", p: [0, 0] }, { k: "const", p: [1, 0] }];
  if (ref === "axis_y") return [{ k: "const", p: [0, 0] }, { k: "const", p: [0, 1] }];
  const e = entityById(m, ref);
  const o = layout.offset.get(ref);
  if (e?.kind !== "line" || o === undefined) return null;
  return [{ k: "var", i: o }, { k: "var", i: o + 2 }];
}

interface CircleVars {
  c: PVar;
  /** Radio: variable propia (círculo) o |a − c| (arco). */
  r: (x: Float64Array) => number;
  vars: number[];
}

/** Variables de una elipse: [cx, cy, ax, ay, r] (centro, vértice del semieje mayor, semieje menor). */
function ellipseVars(m: SketchModel, layout: Layout, ref: string): number[] | null {
  const e = entityById(m, ref);
  const o = layout.offset.get(ref);
  return e?.kind === "ellipse" && o !== undefined ? [o, o + 1, o + 2, o + 3, o + 4] : null;
}

const major = (x: Float64Array, v: number[]) => Math.hypot(x[v[2]] - x[v[0]], x[v[3]] - x[v[1]]);

function circleVars(m: SketchModel, layout: Layout, ref: string): CircleVars | null {
  const e = entityById(m, ref);
  const o = layout.offset.get(ref);
  if (!e || o === undefined) return null;
  if (e.kind === "circle") return { c: { k: "var", i: o }, r: (x) => x[o + 2], vars: [o, o + 1, o + 2] };
  if (e.kind === "arc") return { c: { k: "var", i: o }, r: (x) => Math.hypot(x[o + 2] - x[o], x[o + 3] - x[o + 1]), vars: [o, o + 1, o + 2, o + 3] };
  return null;
}

// ── Residuos ──────────────────────────────────────────────────────────────────────

export type Owner = { type: "constraint"; index: number } | { type: "dimension"; index: number } | { type: "implicit"; entity: string };

export interface Residual {
  vars: number[];
  f: (x: Float64Array) => number;
  owner: Owner;
}

const unit = (v: P2): P2 => {
  const l = len(v);
  return l > 0 ? [v[0] / l, v[1] / l] : [0, 0];
};

/** Residuos de una restricción; vacío si sus refs no encajan con el tipo (se ignora y se avisa). */
function constraintResiduals(m: SketchModel, L: Layout, c: SkConstraint, owner: Owner, S: number): Residual[] | null {
  const R = (vars: number[], f: (x: Float64Array) => number): Residual => ({ vars: [...new Set(vars)], f, owner });
  const [r0, r1, r2] = c.refs;
  const P = (r: string | undefined) => (r ? pointVars(m, L, r) : null);
  const Ln = (r: string | undefined) => (r ? lineVars(m, L, r) : null);
  const C = (r: string | undefined) => (r ? circleVars(m, L, r) : null);
  switch (c.kind) {
    case "fix":
      return []; // se aplica quitando variables libres (buildLayout)
    case "coincident": {
      const a = P(r0);
      const b = P(r1);
      if (a && b) return [R(varsOf(a, b), (x) => getP(x, a)[0] - getP(x, b)[0]), R(varsOf(a, b), (x) => getP(x, a)[1] - getP(x, b)[1])];
      // Punto sobre una recta o una circunferencia.
      const [pt, other] = a ? [a, r1] : b ? [b, r0] : [null, undefined];
      if (!pt) return null;
      const l = Ln(other);
      if (l) return [R(varsOf(pt, ...l), (x) => { const p0 = getP(x, l[0]); const d = sub(getP(x, l[1]), p0); return cross(unit(d), sub(getP(x, pt), p0)); })];
      const ci = C(other);
      if (ci) return [R([...varsOf(pt, ci.c), ...ci.vars], (x) => len(sub(getP(x, pt), getP(x, ci.c))) - ci.r(x))];
      return null;
    }
    case "horizontal":
    case "vertical": {
      const k = c.kind === "horizontal" ? 1 : 0;
      const l = Ln(r0);
      if (l && c.refs.length === 1) return [R(varsOf(...l), (x) => getP(x, l[1])[k] - getP(x, l[0])[k])];
      const a = P(r0);
      const b = P(r1);
      if (a && b) return [R(varsOf(a, b), (x) => getP(x, b)[k] - getP(x, a)[k])];
      return null;
    }
    case "parallel":
    case "perpendicular": {
      const l1 = Ln(r0);
      const l2 = Ln(r1);
      if (!l1 || !l2) return null;
      return [R(varsOf(...l1, ...l2), (x) => {
        const d1 = unit(sub(getP(x, l1[1]), getP(x, l1[0])));
        const d2 = unit(sub(getP(x, l2[1]), getP(x, l2[0])));
        return (c.kind === "parallel" ? cross(d1, d2) : dot(d1, d2)) * S;
      })];
    }
    case "tangent": {
      const l = Ln(r0) ?? Ln(r1);
      const ci = C(r0) ?? C(r1);
      if (l && ci) {
        return [R([...varsOf(...l, ci.c), ...ci.vars], (x) => {
          const p0 = getP(x, l[0]);
          const d = unit(sub(getP(x, l[1]), p0));
          return Math.abs(cross(d, sub(getP(x, ci.c), p0))) - ci.r(x);
        })];
      }
      const c1 = C(r0);
      const c2 = C(r1);
      if (c1 && c2) {
        const inner = (c.value ?? 1) < 0;
        return [R([...varsOf(c1.c, c2.c), ...c1.vars, ...c2.vars], (x) => {
          const d = len(sub(getP(x, c1.c), getP(x, c2.c)));
          return inner ? d - Math.abs(c1.r(x) - c2.r(x)) : d - (c1.r(x) + c2.r(x));
        })];
      }
      return null;
    }
    case "equal": {
      const l1 = Ln(r0);
      const l2 = Ln(r1);
      if (l1 && l2) return [R(varsOf(...l1, ...l2), (x) => len(sub(getP(x, l1[1]), getP(x, l1[0]))) - len(sub(getP(x, l2[1]), getP(x, l2[0]))))];
      const c1 = C(r0);
      const c2 = C(r1);
      if (c1 && c2) return [R([...c1.vars, ...c2.vars], (x) => c1.r(x) - c2.r(x))];
      // Dos elipses: mismos semiejes (mayor |a − c| y menor r).
      const e1 = r0 ? ellipseVars(m, L, r0) : null;
      const e2 = r1 ? ellipseVars(m, L, r1) : null;
      if (e1 && e2) return [R([...e1, ...e2], (x) => major(x, e1) - major(x, e2)), R([e1[4], e2[4]], (x) => x[e1[4]] - x[e2[4]])];
      return null;
    }
    case "collinear": {
      // Los dos extremos de la segunda recta, sobre la portadora de la primera.
      const l1 = Ln(r0);
      const l2 = Ln(r1);
      if (!l1 || !l2 || c.refs.length !== 2) return null;
      return [0, 1].map((k) => R(varsOf(...l1, l2[k]), (x) => {
        const p0 = getP(x, l1[0]);
        return cross(unit(sub(getP(x, l1[1]), p0)), sub(getP(x, l2[k]), p0));
      }));
    }
    case "pattern_linear": {
      // copia = original + value·(dir.end − dir.start)
      const a = P(r0);
      const b = P(r1);
      const d0 = P(r2);
      const d1 = P(c.refs[3]);
      const k = c.value;
      if (!a || !b || !d0 || !d1 || k === undefined || !Number.isFinite(k)) return null;
      return [0, 1].map((j) => R(varsOf(a, b, d0, d1), (x) => getP(x, b)[j] - getP(x, a)[j] - k * (getP(x, d1)[j] - getP(x, d0)[j])));
    }
    case "pattern_circular": {
      // copia = centro + Rot(value°)·(original − centro)
      const a = P(r0);
      const b = P(r1);
      const cc = P(r2);
      const deg = c.value;
      if (!a || !b || !cc || deg === undefined || !Number.isFinite(deg)) return null;
      const co = Math.cos((deg * Math.PI) / 180);
      const si = Math.sin((deg * Math.PI) / 180);
      return [0, 1].map((j) => R(varsOf(a, b, cc), (x) => {
        const pc = getP(x, cc);
        const v = sub(getP(x, a), pc);
        const rot: P2 = [pc[0] + co * v[0] - si * v[1], pc[1] + si * v[0] + co * v[1]];
        return getP(x, b)[j] - rot[j];
      }));
    }
    case "concentric": {
      const c1 = C(r0);
      const c2 = C(r1);
      const a = c1?.c ?? P(r0);
      const b = c2?.c ?? P(r1);
      if (!a || !b || (!c1 && !c2)) return null;
      return [R(varsOf(a, b), (x) => getP(x, a)[0] - getP(x, b)[0]), R(varsOf(a, b), (x) => getP(x, a)[1] - getP(x, b)[1])];
    }
    case "midpoint": {
      const p = P(r0);
      const l = Ln(r1);
      if (!p || !l) return null;
      return [0, 1].map((k) => R(varsOf(p, ...l), (x) => getP(x, p)[k] - (getP(x, l[0])[k] + getP(x, l[1])[k]) / 2));
    }
    case "symmetric": {
      const a = P(r0);
      const b = P(r1);
      const l = Ln(r2);
      if (!a || !b || !l) return null;
      const vars = varsOf(a, b, ...l);
      return [
        // El punto medio está en el eje…
        R(vars, (x) => {
          const p0 = getP(x, l[0]);
          const d = unit(sub(getP(x, l[1]), p0));
          const pa = getP(x, a);
          const pb = getP(x, b);
          return cross(d, sub([(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2], p0));
        }),
        // …y el segmento es perpendicular al eje.
        R(vars, (x) => dot(unit(sub(getP(x, l[1]), getP(x, l[0]))), sub(getP(x, b), getP(x, a)))),
      ];
    }
  }
}

function dimensionResiduals(m: SketchModel, L: Layout, d: SkDimension, owner: Owner, S: number, x0: Float64Array): Residual[] | null {
  const R = (vars: number[], f: (x: Float64Array) => number): Residual => ({ vars: [...new Set(vars)], f, owner });
  const [r0, r1] = d.refs;
  const P = (r: string | undefined) => (r ? pointVars(m, L, r) : null);
  const Ln = (r: string | undefined) => (r ? lineVars(m, L, r) : null);
  const v = d.value;
  switch (d.kind) {
    case "distance": {
      const a = P(r0);
      const b = P(r1);
      if (a && b) return [R(varsOf(a, b), (x) => len(sub(getP(x, b), getP(x, a))) - v)];
      const pt = a ?? b;
      const l = a ? Ln(r1) : b ? Ln(r0) : null;
      if (pt && l) return pointLine(pt, l);
      const l0 = Ln(r0);
      const l1 = Ln(r1);
      if (l0 && l1) return pointLine(l0[0], l1);
      return null;
    }
    case "point_line": {
      const pt = P(r0);
      const l = Ln(r1);
      return pt && l ? pointLine(pt, l) : null;
    }
    case "horizontal":
    case "vertical": {
      const a = P(r0);
      const b = P(r1);
      if (!a || !b) return null;
      const k = d.kind === "horizontal" ? 0 : 1;
      // Signo fijado en la geometría de partida: |Δ| no es derivable en 0.
      const sign = getP(x0, b)[k] - getP(x0, a)[k] < 0 ? -1 : 1;
      return [R(varsOf(a, b), (x) => sign * (getP(x, b)[k] - getP(x, a)[k]) - v)];
    }
    case "radius":
    case "diameter": {
      // Elipse: `radius` = semieje menor (variable propia).
      const ev = r0 ? ellipseVars(m, L, r0) : null;
      if (ev) return d.kind === "radius" ? [R([ev[4]], (x) => x[ev[4]] - v)] : null;
      const ci = r0 ? circleVars(m, L, r0) : null;
      if (!ci) return null;
      return [R(ci.vars, (x) => (d.kind === "radius" ? ci.r(x) : 2 * ci.r(x)) - v)];
    }
    case "angle": {
      const l1 = Ln(r0);
      const l2 = Ln(r1);
      if (!l1 || !l2) return null;
      return [R(varsOf(...l1, ...l2), (x) => {
        const d1 = sub(getP(x, l1[1]), getP(x, l1[0]));
        const d2 = sub(getP(x, l2[1]), getP(x, l2[0]));
        return (Math.atan2(Math.abs(cross(d1, d2)), dot(d1, d2)) - (v * Math.PI) / 180) * S;
      })];
    }
    case "angle_to_axis": {
      const l = Ln(r0);
      if (!l) return null;
      return [R(varsOf(...l), (x) => {
        // Diferencia de ángulo envuelta a [−90°, 90°) (una recta no tiene sentido): antes el ángulo se
        // llevaba a [0, 180) y el residuo saltaba de 0 a π cuando una recta horizontal (0°) bajaba un
        // poco del eje; la búsqueda lineal rechazaba todos los pasos y el boceto daba conflicto.
        const dd = sub(getP(x, l[1]), getP(x, l[0]));
        const diff = Math.atan2(dd[1], dd[0]) - (v * Math.PI) / 180;
        return ((((diff % Math.PI) + 1.5 * Math.PI) % Math.PI) - Math.PI / 2) * S;
      })];
    }
  }

  function pointLine(pt: PVar, l: [PVar, PVar]): Residual[] {
    const p0 = getP(x0, l[0]);
    const sign = cross(sub(getP(x0, l[1]), p0), sub(getP(x0, pt), p0)) < 0 ? -1 : 1;
    return [R(varsOf(pt, ...l), (x) => {
      const q0 = getP(x, l[0]);
      return sign * cross(unit(sub(getP(x, l[1]), q0)), sub(getP(x, pt), q0)) - v;
    })];
  }
}

/** Escala (mm) para pesar ángulos frente a longitudes y para las tolerancias. */
function scaleOfX(x: Float64Array): number {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of x) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  return Number.isFinite(hi - lo) ? Math.max(hi - lo, 1) : 1;
}

export interface BuiltSystem {
  layout: Layout;
  residuals: Residual[];
  /** Restricciones y cotas cuyas refs no encajan (no entran en el sistema). */
  invalid: Owner[];
  scale: number;
}

export function buildSystem(m: SketchModel): BuiltSystem {
  const layout = buildLayout(m);
  const S = scaleOfX(layout.x);
  const residuals: Residual[] = [];
  const invalid: Owner[] = [];
  for (const e of m.entities) {
    if (e.kind !== "arc") continue;
    const o = layout.offset.get(e.id)!;
    residuals.push({
      vars: [o, o + 1, o + 2, o + 3, o + 4, o + 5],
      f: (x) => Math.hypot(x[o + 2] - x[o], x[o + 3] - x[o + 1]) - Math.hypot(x[o + 4] - x[o], x[o + 5] - x[o + 1]),
      owner: { type: "implicit", entity: e.id },
    });
  }
  m.constraints.forEach((c, index) => {
    const rs = constraintResiduals(m, layout, c, { type: "constraint", index }, S);
    if (rs === null) invalid.push({ type: "constraint", index });
    else residuals.push(...rs);
  });
  m.dimensions.forEach((d, index) => {
    const rs = dimensionResiduals(m, layout, d, { type: "dimension", index }, S, layout.x);
    if (rs === null) invalid.push({ type: "dimension", index });
    else residuals.push(...rs);
  });
  return { layout, residuals, invalid, scale: S };
}

// ── Gauss-Newton de mínimo movimiento con amortiguación ─────────────────────────

interface SparseRow {
  cols: number[];
  vals: number[];
}

function jacobian(res: Residual[], x: Float64Array, r: number[], free: Uint8Array, h: number): SparseRow[] {
  return res.map((rs, i) => {
    const cols: number[] = [];
    const vals: number[] = [];
    for (const j of rs.vars) {
      if (!free[j]) continue;
      const xj = x[j];
      x[j] = xj + h;
      const fj = rs.f(x);
      x[j] = xj;
      const dv = (fj - r[i]) / h;
      if (dv !== 0 && Number.isFinite(dv)) {
        cols.push(j);
        vals.push(dv);
      }
    }
    return { cols, vals };
  });
}

export interface SolveOptions {
  /** Inversa del peso por variable (1 = normal; ≈0 = casi fija: el punto arrastrado). */
  winv?: Float64Array;
  maxIter?: number;
}

export interface SolveCore {
  x: Float64Array;
  ok: boolean;
  r: number[];
  tol: number;
}

/** x tal que F(x) ≈ 0 moviendo lo mínimo (ponderado) desde x0; sin solución exacta, mínimos cuadrados. */
export function solveCore(res: Residual[], x0: Float64Array, free: Uint8Array, scale: number, opts: SolveOptions = {}): SolveCore {
  const x = Float64Array.from(x0);
  const tol = 1e-9 * scale;
  const h = 1e-7 * scale;
  const m = res.length;
  const evalR = (v: Float64Array) => res.map((rs) => rs.f(v));
  const norm2 = (r: number[]) => r.reduce((s, e) => s + e * e, 0);
  let r = evalR(x);
  if (m === 0) return { x, ok: true, r, tol };
  const winv = opts.winv ?? new Float64Array(x.length).fill(1);
  let lambda = 1e-12;
  const maxIter = opts.maxIter ?? 100;
  for (let it = 0; it < maxIter; it++) {
    if (r.some((e) => !Number.isFinite(e))) return { x: Float64Array.from(x0), ok: false, r: evalR(x0), tol };
    if (Math.max(0, ...r.map(Math.abs)) <= tol) return { x, ok: true, r, tol };
    const J = jacobian(res, x, r, free, h);
    // A = J W⁻¹ Jᵀ (m×m), acumulado por columnas para aprovechar la dispersión.
    const byCol = new Map<number, Array<[number, number]>>();
    J.forEach((row, i) => row.cols.forEach((c, k) => {
      let l = byCol.get(c);
      if (!l) byCol.set(c, (l = []));
      l.push([i, row.vals[k]]);
    }));
    const A: number[][] = Array.from({ length: m }, () => new Array<number>(m).fill(0));
    for (const [c, entries] of byCol) {
      const w = winv[c];
      for (const [i, vi] of entries) for (const [k, vk] of entries) A[i][k] += vi * w * vk;
    }
    const diag = Math.max(1e-30, ...A.map((row, i) => row[i]));
    const before = norm2(r);
    let accepted = false;
    for (let tries = 0; tries < 12 && !accepted; tries++) {
      const Ad = A.map((row, i) => row.map((v, k) => (i === k ? v + lambda * diag + 1e-14 * diag : v)));
      const y = solveLinear(Ad, r);
      if (!y) {
        lambda = Math.max(lambda * 10, 1e-9);
        continue;
      }
      const dx = new Float64Array(x.length);
      J.forEach((row, i) => row.cols.forEach((c, k) => {
        dx[c] -= winv[c] * row.vals[k] * y[i];
      }));
      // Búsqueda lineal corta: el residuo tiene que bajar.
      for (let t = 1; t >= 1 / 64; t /= 2) {
        const next = Float64Array.from(x, (v, j) => v + t * dx[j]);
        const rn = evalR(next);
        if (norm2(rn) < before) {
          x.set(next);
          r = rn;
          accepted = true;
          lambda = Math.max(lambda / 10, 1e-12);
          break;
        }
      }
      if (!accepted) lambda = Math.max(lambda * 10, 1e-9);
    }
    if (!accepted) break;
  }
  return { x, ok: Math.max(0, ...r.map(Math.abs)) <= tol, r, tol };
}

// ── Rango y estado ────────────────────────────────────────────────────────────────

/** Rango y columnas determinadas de un Jacobiano denso (filas normalizadas), por RREF. */
export function rankAnalysis(rows: SparseRow[], cols: number[], tolRel = 1e-8): { rank: number; determined: Set<number> } {
  const idx = new Map(cols.map((c, k) => [c, k]));
  const n = cols.length;
  const M: number[][] = [];
  for (const row of rows) {
    const dense = new Array<number>(n).fill(0);
    let nrm = 0;
    row.cols.forEach((c, k) => {
      const j = idx.get(c);
      if (j !== undefined) {
        dense[j] += row.vals[k];
      }
    });
    for (const v of dense) nrm = Math.max(nrm, Math.abs(v));
    if (nrm > 0) M.push(dense.map((v) => v / nrm));
  }
  const pivots: number[] = [];
  let rank = 0;
  for (let c = 0; c < n && rank < M.length; c++) {
    let piv = rank;
    for (let r = rank + 1; r < M.length; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) <= tolRel) continue;
    [M[rank], M[piv]] = [M[piv], M[rank]];
    const p = M[rank][c];
    for (let k = c; k < n; k++) M[rank][k] /= p;
    for (let r = 0; r < M.length; r++) {
      if (r === rank) continue;
      const f = M[r][c];
      if (f === 0) continue;
      for (let k = c; k < n; k++) M[r][k] -= f * M[rank][k];
    }
    pivots.push(c);
    rank++;
  }
  // Una variable pivote está determinada si su fila no depende de ninguna columna libre.
  const pivotSet = new Set(pivots);
  const freeCols = [...Array(n).keys()].filter((c) => !pivotSet.has(c));
  const determined = new Set<number>();
  pivots.forEach((c, r) => {
    if (freeCols.every((f) => Math.abs(M[r][f]) <= 1e-7)) determined.add(cols[c]);
  });
  return { rank, determined };
}

export type EntityState = "free" | "fixed" | "conflict";

export interface SketchStatus {
  /** Grados de libertad que quedan (variables libres − rango). */
  dof: number;
  /** Variables libres del sistema (total de la barra de grados de libertad). */
  total: number;
  entityState: Record<string, EntityState>;
  /** Restricciones y cotas que no se cumplen (en conflicto). */
  conflicts: Owner[];
  /** Restricciones y cotas que no encajan con sus refs. */
  invalid: Owner[];
  ok: boolean;
}

export interface SolveResult {
  model: SketchModel;
  status: SketchStatus;
}

export interface SolveSketchOptions {
  /** Puntos que se acaban de arrastrar (casi fijos en su nueva posición). */
  anchors?: readonly string[];
  /** Si no hay solución, devolver la geometría de entrada (true, por defecto) o la de mínimos cuadrados. */
  keepOnFail?: boolean;
}

const ANCHOR_WINV = 1e-9;

/** Resuelve el boceto (mínimo movimiento) y calcula su estado. */
export function solveSketch(m: SketchModel, opts: SolveSketchOptions = {}): SolveResult {
  const sys = buildSystem(m);
  const { layout, residuals } = sys;
  const winv = new Float64Array(layout.x.length).fill(1);
  for (const a of opts.anchors ?? []) {
    const pv = pointVars(m, layout, a);
    if (pv?.k === "var") {
      winv[pv.i] = ANCHOR_WINV;
      winv[pv.i + 1] = ANCHOR_WINV;
    } else {
      const e = entityById(m, a);
      const o = layout.offset.get(a);
      if (e && o !== undefined) for (let i = 0; i < varCount(e); i++) winv[o + i] = ANCHOR_WINV;
    }
  }
  let core = solveCore(residuals, layout.x, layout.free, sys.scale, { winv });
  // Arrastrando, si el punto no puede estar ahí se reintenta sin anclar (vuelve a donde pueda).
  if (!core.ok && opts.anchors?.length) core = solveCore(residuals, layout.x, layout.free, sys.scale);
  const conflicts: Owner[] = [];
  if (!core.ok) {
    const bad = new Set<string>();
    core.r.forEach((v, i) => {
      if (Math.abs(v) > Math.max(core.tol * 1e3, 1e-6 * sys.scale)) {
        const o = residuals[i].owner;
        const key = JSON.stringify(o);
        if (!bad.has(key)) {
          bad.add(key);
          conflicts.push(o);
        }
      }
    });
  }
  const x = core.ok || opts.keepOnFail === false ? core.x : layout.x;
  const model = writeBack(m, layout, x);
  const status = analyze(model, sys, x, conflicts);
  return { model, status: { ...status, ok: core.ok } };
}

/** Estado sin mover nada (para pintar al abrir). */
export function sketchStatus(m: SketchModel): SketchStatus {
  const sys = buildSystem(m);
  const r = sys.residuals.map((rs) => rs.f(sys.layout.x));
  const tol = Math.max(1e-6 * sys.scale, 1e-9);
  const conflicts: Owner[] = [];
  const seen = new Set<string>();
  r.forEach((v, i) => {
    if (Math.abs(v) > tol) {
      const k = JSON.stringify(sys.residuals[i].owner);
      if (!seen.has(k)) {
        seen.add(k);
        conflicts.push(sys.residuals[i].owner);
      }
    }
  });
  return { ...analyze(m, sys, sys.layout.x, conflicts), ok: conflicts.length === 0 };
}

function analyze(m: SketchModel, sys: BuiltSystem, x: Float64Array, conflicts: Owner[]): Omit<SketchStatus, "ok"> {
  const { layout, residuals } = sys;
  const r = residuals.map((rs) => rs.f(x));
  const freeCols = [...layout.free.keys()].filter((j) => layout.free[j]);
  const J = jacobian(residuals, Float64Array.from(x), r, layout.free, 1e-7 * sys.scale);
  const { rank, determined } = rankAnalysis(J, freeCols);
  const conflictEntities = new Set<string>();
  for (const o of conflicts) {
    const refs = o.type === "constraint" ? m.constraints[o.index]?.refs ?? [] : o.type === "dimension" ? m.dimensions[o.index]?.refs ?? [] : [o.entity];
    for (const ref of refs) if (!(PLANE_REFS as readonly string[]).includes(ref)) conflictEntities.add(splitRef(ref).id);
  }
  const entityState: Record<string, EntityState> = {};
  for (const e of m.entities) {
    if (conflictEntities.has(e.id)) {
      entityState[e.id] = "conflict";
      continue;
    }
    const o = layout.offset.get(e.id)!;
    let all = true;
    for (let i = 0; i < varCount(e); i++) {
      const j = o + i;
      if (layout.free[j] && !determined.has(j)) {
        all = false;
        break;
      }
    }
    entityState[e.id] = all ? "fixed" : "free";
  }
  return { dof: freeCols.length - rank, total: freeCols.length, entityState, conflicts, invalid: sys.invalid };
}

/** ¿Añadir esta restricción no cambia el rango? (redundante: ya estaba determinado) */
export function isRedundant(m: SketchModel, extra: { constraint?: SkConstraint; dimension?: SkDimension }): boolean {
  const before = sketchStatus(m).dof;
  const next: SketchModel = {
    ...m,
    constraints: extra.constraint ? [...m.constraints, extra.constraint] : m.constraints,
    dimensions: extra.dimension ? [...m.dimensions, extra.dimension] : m.dimensions,
  };
  return sketchStatus(next).dof === before;
}

/** Componente conexa (por restricciones y cotas) de una entidad: lo que un arrastre puede mover. */
export function connectedEntities(m: SketchModel, id: string): Set<string> {
  const adj = new Map<string, Set<string>>();
  const link = (refs: string[]) => {
    const ids = refs.filter((r) => !(PLANE_REFS as readonly string[]).includes(r)).map((r) => splitRef(r).id);
    for (const a of ids) for (const b of ids) if (a !== b) {
      let s = adj.get(a);
      if (!s) adj.set(a, (s = new Set()));
      s.add(b);
    }
  };
  m.constraints.forEach((c) => link(c.refs));
  m.dimensions.forEach((d) => link(d.refs));
  const out = new Set<string>([id]);
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const n of adj.get(cur) ?? []) if (!out.has(n)) {
      out.add(n);
      stack.push(n);
    }
  }
  return out;
}

/**
 * Arrastre: lleva el punto `ref` a `to` y resuelve SÓLO su componente conexa (el resto no se
 * toca), con el punto anclado. Sin red: no hay llamada al backend.
 */
export function dragPoint(m: SketchModel, ref: string, to: P2): SolveResult {
  const id = splitRef(ref).id;
  const comp = connectedEntities(m, id);
  const part: SketchModel = {
    entities: m.entities.filter((e) => comp.has(e.id)),
    constraints: m.constraints.filter((c) => c.refs.every((r) => (PLANE_REFS as readonly string[]).includes(r) || comp.has(splitRef(r).id))),
    dimensions: m.dimensions.filter((d) => d.refs.every((r) => (PLANE_REFS as readonly string[]).includes(r) || comp.has(splitRef(r).id))),
  };
  const moved = setPoint(part, ref, to);
  const res = solveSketch(moved, { anchors: [ref] });
  const byId = new Map(res.model.entities.map((e) => [e.id, e]));
  const model: SketchModel = { ...m, entities: m.entities.map((e) => byId.get(e.id) ?? e) };
  return { model, status: { ...sketchStatus(model), ok: res.status.ok } };
}

/** El modelo con el punto `ref` en `to` (o la entidad entera desplazada si `ref` es un id de curva). */
export function setPoint(m: SketchModel, ref: string, to: P2): SketchModel {
  const { id, sub: s } = splitRef(ref);
  return {
    ...m,
    entities: m.entities.map((e) => {
      if (e.id !== id) return e;
      if (e.kind === "point") return { ...e, p: to };
      if (e.kind === "ellipse" && (s === "center" || s === "start")) {
        if (s === "start") return { ...e, a: to };
        const d = sub(to, e.c!);
        return { ...e, c: to, a: [e.a![0] + d[0], e.a![1] + d[1]] };
      }
      if (s === "center") {
        if (e.kind === "circle") return { ...e, c: to };
        if (e.kind === "arc") {
          const d = sub(to, e.c!);
          return { ...e, c: to, a: [e.a![0] + d[0], e.a![1] + d[1]], b: [e.b![0] + d[0], e.b![1] + d[1]] };
        }
      }
      if (s === "start") {
        if (e.kind === "spline") return { ...e, pts: [to, ...(e.pts ?? []).slice(1)] };
        if (e.kind === "line") return { ...e, a: to };
        if (e.kind === "arc") return { ...e, a: to };
      }
      if (s === "end") {
        if (e.kind === "spline") return { ...e, pts: [...(e.pts ?? []).slice(0, -1), to] };
        if (e.kind === "line") return { ...e, b: to };
        if (e.kind === "arc") return { ...e, b: to };
      }
      return e;
    }),
  };
}

/** Radio de un arco o círculo (para la caja de valor). */
export function radiusOf(e: SkEntity): number | null {
  return e.kind === "circle" ? e.r! : e.kind === "arc" ? arcRadius(e) : null;
}
