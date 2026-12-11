// cadSketchModel (CV-4) — modelo del boceto en el visor: entidades, restricciones y cotas con ids
// estables (forma del paso `sketch` de `optree/1.1`, CV-0-ESQUEMA-OPTREE-1.1 §5).
//
// Módulo PURO (sin React ni DOM). Qué hay aquí:
//   · tipos del boceto y acceso a sus puntos (`l1.start`, `a2.center`, `origin`…);
//   · medida de cotas y restricciones (lo que el solver hace cumplir, `cadSketchSolver.ts`);
//   · contornos cerrados a partir de las entidades que no son de construcción (lo que se compila);
//   · paso ⇄ modelo: lectura del paso `sketch`, conversión de los `polyline`/`profile` de «Dibujar»
//     y campos del paso que se guardan;
//   · lectura de lo tecleado en la caja de valor (`40`, `ancho = 40`): ADR 0021 §6.
//
// Coordenadas (u, v) locales del plano del boceto, en mm. Un arco va de `a` a `b` en sentido
// antihorario alrededor de `c` (|a−c| = |b−c| lo impone el solver como restricción implícita).

import { circleThrough, endTangent, samePoint, segmentsIntersect, tangentArc, type Contour, type Pt } from "./cadDraw";
import { contourPoints, segEnds } from "./cadDimensions";

export type P2 = [number, number];
export type EntityKind = "point" | "line" | "circle" | "arc" | "spline" | "ellipse";

export interface SkEntity {
  id: string;
  kind: EntityKind;
  construction?: boolean;
  /** No la mueve el solver (aristas proyectadas). */
  fixed?: boolean;
  p?: P2;
  a?: P2;
  b?: P2;
  c?: P2;
  /** Radio (círculo) o semieje menor (elipse: `c` centro, `a` vértice del semieje mayor). */
  r?: number;
  pts?: P2[];
  /** Arista del modelo de la que sale una proyección (`{selector}` o `{fp}`, nunca un índice). */
  ref?: Record<string, unknown>;
  /**
   * Parte de una curva insertada (perfil NACA o fichero, `lib/cadCurves`). Va en la entidad, no en
   * el modelo, para que sobreviva a cualquier edición que copie entidades; al guardar se agrupa en
   * `curves` del paso (`sketchStepFields`) y la entidad sale sin ella.
   */
  curve?: CurveTag;
}

/** Cómo se colocó una curva insertada (lo que guarda `curves[]` del paso, salvo `entities`). */
export interface CurveMeta {
  source: "naca" | "file";
  /** Designación NACA (`2412`) o nombre del fichero. */
  name: string;
  /** Cuerda (perfil) o tamaño (curva genérica), mm. */
  chord: number;
  /** Punto de inserción: borde de ataque del perfil, primer punto de una curva genérica. */
  origin: P2;
  /** Giro en grados, antihorario. */
  angle: number;
  /** Simetría respecto a la cuerda antes de girar. */
  mirror: boolean;
  trailing_edge?: "blunt" | "closed";
  points?: number;
}

/** Etiqueta de entidad: grupo (una curva), parte (0 extradós o curva, 1 intradós, 2 borde de salida) y, en la parte 0, la colocación. */
export interface CurveTag {
  group: string;
  part: number;
  /** Partes que forman la curva (para no guardar una curva a medias). */
  parts: number;
  meta?: CurveMeta;
}

export type ConstraintKind =
  | "coincident" | "horizontal" | "vertical" | "parallel" | "perpendicular" | "tangent" | "equal"
  | "concentric" | "symmetric" | "fix" | "midpoint"
  // Herramientas de BOCETO-EXTRA: dos rectas en la misma portadora, y las copias de un patrón
  // (`[original, copia, dir.start, dir.end]` con `value` = múltiplo del paso; `[original, copia,
  // centro]` con `value` = giro en grados, antihorario).
  | "collinear" | "pattern_linear" | "pattern_circular";
export const CONSTRAINT_KINDS: readonly ConstraintKind[] = [
  "coincident", "horizontal", "vertical", "parallel", "perpendicular", "tangent", "equal", "concentric", "symmetric", "fix", "midpoint",
  "collinear", "pattern_linear", "pattern_circular",
];

export interface SkConstraint {
  kind: ConstraintKind;
  refs: string[];
  /** `tangent` entre circunferencias: 1 exterior, −1 interior. */
  value?: number;
}

export type DimKind = "distance" | "horizontal" | "vertical" | "radius" | "diameter" | "angle" | "angle_to_axis" | "point_line";
export const DIM_KINDS: readonly DimKind[] = ["distance", "horizontal", "vertical", "radius", "diameter", "angle", "angle_to_axis", "point_line"];

export interface SkDimension {
  kind: DimKind;
  refs: string[];
  value: number;
  /** Parámetro promovido al teclear `nombre = valor` (parámetro del editor: ver CV-4-RESUMEN §5.4). */
  param?: string;
  /**
   * Parámetro EXISTENTE al que la cota sigue (un promovido, uno de un bloque de script o la cota
   * con nombre de un boceto): `value` es su valor y el editor recalcula el boceto cuando cambia
   * (`lib/cadSketchLinks`). Excluye a `param`.
   */
  link?: string;
}

export interface SketchModel {
  entities: SkEntity[];
  constraints: SkConstraint[];
  dimensions: SkDimension[];
}

export const EMPTY_SKETCH: SketchModel = { entities: [], constraints: [], dimensions: [] };
export const PLANE_REFS = ["origin", "axis_x", "axis_y"] as const;
export const MAX_ENTITIES = 500;
export const MAX_CONSTRAINTS = 500;
export const MAX_DIMS = 200;
export const MAX_CONTOURS = 64;

// ── Geometría básica ─────────────────────────────────────────────────────────────

export const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]];
export const add = (a: P2, b: P2): P2 => [a[0] + b[0], a[1] + b[1]];
export const scale = (a: P2, k: number): P2 => [a[0] * k, a[1] * k];
export const dot = (a: P2, b: P2): number => a[0] * b[0] + a[1] * b[1];
export const cross = (a: P2, b: P2): number => a[0] * b[1] - a[1] * b[0];
export const len = (a: P2): number => Math.hypot(a[0], a[1]);
export const dist = (a: P2, b: P2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const round6 = (x: number): number => Math.round(x * 1e6) / 1e6 || 0;
export const r6 = (p: P2): P2 => [round6(p[0]), round6(p[1])];

/** Ángulo en [0, 2π) de `p` alrededor de `c`. */
export function angleOf(c: P2, p: P2): number {
  const a = Math.atan2(p[1] - c[1], p[0] - c[0]);
  return a < 0 ? a + 2 * Math.PI : a;
}

/** Barrido antihorario (0, 2π] de un arco de `a` a `b`. */
export function arcSweep(e: Pick<SkEntity, "a" | "b" | "c">): number {
  const s = angleOf(e.c!, e.b!) - angleOf(e.c!, e.a!);
  return s <= 1e-12 ? s + 2 * Math.PI : s;
}

export function arcRadius(e: SkEntity): number {
  return dist(e.c!, e.a!);
}

/** Punto medio (en ángulo) de un arco. */
export function arcMid(e: SkEntity): P2 {
  const r = arcRadius(e);
  const t = angleOf(e.c!, e.a!) + arcSweep(e) / 2;
  return [e.c![0] + r * Math.cos(t), e.c![1] + r * Math.sin(t)];
}

/** ¿Está el ángulo `t` dentro del barrido antihorario del arco? */
export function arcContainsAngle(e: SkEntity, t: number): boolean {
  let d = t - angleOf(e.c!, e.a!);
  while (d < 0) d += 2 * Math.PI;
  while (d >= 2 * Math.PI) d -= 2 * Math.PI;
  return d <= arcSweep(e) + 1e-9;
}

/**
 * Catmull-Rom centrípeto por los puntos (muestras incluidas las de los extremos). Sin `perSpan`,
 * 12 muestras por vano hasta 20 vanos y menos a partir de ahí (mínimo 3): una curva insertada de
 * cientos de puntos (perfil NACA) ya es densa, y 12 por vano hacía miles de vértices en cada
 * contorno, cruce y selección.
 */
export function splineSamples(pts: P2[], perSpan?: number): P2[] {
  if (perSpan === undefined) perSpan = Math.max(3, Math.min(12, Math.ceil(240 / Math.max(1, pts.length - 1))));
  if (pts.length < 3) return pts.map((p) => [p[0], p[1]] as P2);
  const first = pts[0];
  const last = pts[pts.length - 1];
  const P: P2[] = [sub(scale(first, 2), pts[1]), ...pts, sub(scale(last, 2), pts[pts.length - 2])];
  const out: P2[] = [[first[0], first[1]]];
  const tj = (a: P2, b: P2) => Math.max(Math.sqrt(dist(a, b)), 1e-9);
  for (let i = 1; i < P.length - 2; i++) {
    const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
    const t1 = tj(p0, p1);
    const t2 = t1 + tj(p1, p2);
    const t3 = t2 + tj(p2, p3);
    for (let k = 1; k <= perSpan; k++) {
      if (k === perSpan) {
        out.push([p2[0], p2[1]]);
        continue;
      }
      const t = t1 + ((t2 - t1) * k) / perSpan;
      const lerp = (a: P2, b: P2, ta: number, tb: number): P2 => {
        const w = (t - ta) / (tb - ta);
        return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w];
      };
      const a1 = lerp(p0, p1, 0, t1);
      const a2 = lerp(p1, p2, t1, t2);
      const a3 = lerp(p2, p3, t2, t3);
      out.push(lerp(lerp(a1, a2, 0, t2), lerp(a2, a3, t1, t3), t1, t2));
    }
  }
  return out;
}

/** Muestras de la vista previa de una elipse: con 96 el polígono se separa de la curva exacta menos
 * de un 0,06 % del semieje mayor (medido en `backend/validation/cad_convencional/ellipse_probe.py`). */
export const ELLIPSE_SAMPLES = 96;

/** Semiejes y giro (radianes) de una elipse (`c`, vértice mayor `a`, semieje menor `r`). */
export function ellipseAxes(e: Pick<SkEntity, "a" | "c" | "r">): { c: P2; major: number; minor: number; angle: number } {
  const d = sub(e.a!, e.c!);
  return { c: e.c!, major: len(d), minor: e.r!, angle: Math.atan2(d[1], d[0]) };
}

/** Punto de parámetro `t` de una elipse. */
export function ellipsePoint(e: Pick<SkEntity, "a" | "c" | "r">, t: number): P2 {
  const { c, major, minor, angle } = ellipseAxes(e);
  const x = major * Math.cos(t);
  const y = minor * Math.sin(t);
  return [c[0] + x * Math.cos(angle) - y * Math.sin(angle), c[1] + x * Math.sin(angle) + y * Math.cos(angle)];
}

/** Polilínea que dibuja una entidad (los círculos cerrados, con el primer punto repetido). */
export function entitySamples(e: SkEntity, n = 48): P2[] {
  switch (e.kind) {
    case "ellipse": {
      const k = Math.max(n, ELLIPSE_SAMPLES);
      return Array.from({ length: k + 1 }, (_, i) => (i === k ? ellipsePoint(e, 0) : ellipsePoint(e, (2 * Math.PI * i) / k)));
    }
    case "point":
      return [e.p!];
    case "line":
      return [e.a!, e.b!];
    case "circle": {
      const out: P2[] = [];
      for (let k = 0; k <= n; k++) {
        const t = (2 * Math.PI * k) / n;
        out.push([e.c![0] + e.r! * Math.cos(t), e.c![1] + e.r! * Math.sin(t)]);
      }
      return out;
    }
    case "arc": {
      const r = arcRadius(e);
      const t0 = angleOf(e.c!, e.a!);
      const sw = arcSweep(e);
      const k = Math.max(4, Math.ceil((n * sw) / (2 * Math.PI)));
      const out: P2[] = [];
      for (let i = 0; i <= k; i++) {
        const t = t0 + (sw * i) / k;
        out.push(i === 0 ? e.a! : i === k ? e.b! : [e.c![0] + r * Math.cos(t), e.c![1] + r * Math.sin(t)]);
      }
      return out;
    }
    case "spline":
      return splineSamples(e.pts ?? []);
  }
}

/** Punto más cercano de la entidad a `q` y su distancia. */
export function nearestOnEntity(e: SkEntity, q: P2): { p: P2; d: number } {
  if (e.kind === "point") return { p: e.p!, d: dist(e.p!, q) };
  if (e.kind === "line") {
    const p = closestOnSegment(e.a!, e.b!, q);
    return { p, d: dist(p, q) };
  }
  if (e.kind === "circle" || e.kind === "arc") {
    const r = e.kind === "circle" ? e.r! : arcRadius(e);
    const v = sub(q, e.c!);
    const l = len(v) || 1;
    const p: P2 = add(e.c!, scale(v, r / l));
    if (e.kind === "circle" || arcContainsAngle(e, angleOf(e.c!, q))) return { p, d: dist(p, q) };
    const da = dist(e.a!, q);
    const db = dist(e.b!, q);
    return da <= db ? { p: e.a!, d: da } : { p: e.b!, d: db };
  }
  const s = entitySamples(e);
  let best = { p: s[0], d: Infinity };
  for (let i = 0; i + 1 < s.length; i++) {
    const p = closestOnSegment(s[i], s[i + 1], q);
    const d = dist(p, q);
    if (d < best.d) best = { p, d };
  }
  return best;
}

export function closestOnSegment(a: P2, b: P2, q: P2): P2 {
  const d = sub(b, a);
  const l2 = dot(d, d);
  if (l2 <= 0) return a;
  const t = Math.max(0, Math.min(1, dot(sub(q, a), d) / l2));
  return add(a, scale(d, t));
}

/** Intersección de dos rectas infinitas (o null si son paralelas). */
export function lineLine(a1: P2, a2: P2, b1: P2, b2: P2): P2 | null {
  const d1 = sub(a2, a1);
  const d2 = sub(b2, b1);
  const den = cross(d1, d2);
  if (Math.abs(den) < 1e-12 * (len(d1) * len(d2) || 1)) return null;
  const t = cross(sub(b1, a1), d2) / den;
  return add(a1, scale(d1, t));
}

/** Intersecciones de la recta infinita a→b con la circunferencia (c, r). */
export function lineCircle(a: P2, b: P2, c: P2, r: number): P2[] {
  const d = sub(b, a);
  const f = sub(a, c);
  const A = dot(d, d);
  if (A <= 0) return [];
  const B = 2 * dot(f, d);
  const C = dot(f, f) - r * r;
  const disc = B * B - 4 * A * C;
  if (disc < -1e-12) return [];
  const s = Math.sqrt(Math.max(0, disc));
  const ts = disc <= 1e-12 ? [-B / (2 * A)] : [(-B - s) / (2 * A), (-B + s) / (2 * A)];
  return ts.map((t) => add(a, scale(d, t)));
}

/** Intersecciones de dos circunferencias. */
export function circleCircle(c1: P2, r1: number, c2: P2, r2: number): P2[] {
  const d = dist(c1, c2);
  if (d < 1e-12 || d > r1 + r2 + 1e-9 || d < Math.abs(r1 - r2) - 1e-9) return [];
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const u = scale(sub(c2, c1), 1 / d);
  const m = add(c1, scale(u, a));
  if (h < 1e-12) return [m];
  return [add(m, [-u[1] * h, u[0] * h]), add(m, [u[1] * h, -u[0] * h])];
}

// ── Referencias a puntos y entidades ─────────────────────────────────────────────

export function entityById(m: SketchModel, id: string): SkEntity | undefined {
  return m.entities.find((e) => e.id === id);
}

/** Sub-referencias válidas por tipo de entidad (las del backend: `_SUBREFS`). */
export const SUBREFS: Record<EntityKind, readonly string[]> = {
  point: [],
  line: ["start", "end"],
  arc: ["start", "end", "center"],
  circle: ["center"],
  spline: ["start", "end"],
  // `start` de una elipse = el vértice del semieje mayor (`a`).
  ellipse: ["center", "start"],
};

export function splitRef(ref: string): { id: string; sub: string | null } {
  const i = ref.indexOf(".");
  return i < 0 ? { id: ref, sub: null } : { id: ref.slice(0, i), sub: ref.slice(i + 1) };
}

/** Posición del punto que nombra `ref` (`origin`, `p1`, `l1.start`, `a1.center`…), o null. */
export function pointOf(m: SketchModel, ref: string): P2 | null {
  if (ref === "origin") return [0, 0];
  const { id, sub: s } = splitRef(ref);
  const e = entityById(m, id);
  if (!e) return null;
  if (e.kind === "point" && !s) return e.p!;
  if (s === "center" && (e.kind === "circle" || e.kind === "arc" || e.kind === "ellipse")) return e.c!;
  if (s === "start" && e.kind === "ellipse") return e.a!;
  if (s === "start") return e.kind === "spline" ? (e.pts ?? [])[0] ?? null : e.kind === "line" || e.kind === "arc" ? e.a! : null;
  if (s === "end") return e.kind === "spline" ? (e.pts ?? [])[(e.pts ?? []).length - 1] ?? null : e.kind === "line" || e.kind === "arc" ? e.b! : null;
  return null;
}

/** Refs de los puntos «con nombre» de una entidad (extremos y centro). */
export function entityPointRefs(e: SkEntity): string[] {
  if (e.kind === "point") return [e.id];
  return SUBREFS[e.kind].map((s) => `${e.id}.${s}`);
}

/** ¿Es un ref de punto? (un punto, un extremo, un centro o el origen) */
export function isPointRef(m: SketchModel, ref: string): boolean {
  return pointOf(m, ref) !== null;
}

/** ¿Es una recta (entidad línea o un eje del plano)? */
export function isLineRef(m: SketchModel, ref: string): boolean {
  return ref === "axis_x" || ref === "axis_y" || entityById(m, ref)?.kind === "line";
}

export function isCircleRef(m: SketchModel, ref: string): boolean {
  const k = entityById(m, ref)?.kind;
  return k === "circle" || k === "arc";
}

export function lineOf(m: SketchModel, ref: string): [P2, P2] | null {
  if (ref === "axis_x") return [[0, 0], [1, 0]];
  if (ref === "axis_y") return [[0, 0], [0, 1]];
  const e = entityById(m, ref);
  return e?.kind === "line" ? [e.a!, e.b!] : null;
}

export function circleOf(m: SketchModel, ref: string): { c: P2; r: number } | null {
  const e = entityById(m, ref);
  if (e?.kind === "circle") return { c: e.c!, r: e.r! };
  if (e?.kind === "arc") return { c: e.c!, r: arcRadius(e) };
  return null;
}

/** Ids de entidad que nombra una lista de refs (sin los fijos del plano). */
export function refEntities(refs: readonly string[]): string[] {
  return refs.filter((r) => !(PLANE_REFS as readonly string[]).includes(r)).map((r) => splitRef(r).id);
}

/** Id nuevo `<prefijo><n>` que no existe aún. */
export function newId(m: SketchModel, prefix: string, taken: ReadonlySet<string> = new Set()): string {
  const used = new Set([...m.entities.map((e) => e.id), ...taken]);
  for (let i = 1; ; i++) {
    const id = `${prefix}${i}`;
    if (!used.has(id)) return id;
  }
}

// ── Medida de cotas ──────────────────────────────────────────────────────────────

const DEG = 180 / Math.PI;

/** Ángulo (0–180°) entre dos rectas, o null. */
export function lineAngleDeg(l1: [P2, P2], l2: [P2, P2]): number | null {
  const d1 = sub(l1[1], l1[0]);
  const d2 = sub(l2[1], l2[0]);
  if (len(d1) < 1e-12 || len(d2) < 1e-12) return null;
  return Math.atan2(Math.abs(cross(d1, d2)), dot(d1, d2)) * DEG;
}

/** Distancia (con signo) del punto a la recta. */
export function pointLineSigned(p: P2, l: [P2, P2]): number {
  const d = sub(l[1], l[0]);
  const n = len(d) || 1;
  return cross(d, sub(p, l[0])) / n;
}

/** Valor actual de la cota (mm o grados), o null si sus refs no encajan. */
export function measureDimension(m: SketchModel, d: SkDimension): number | null {
  const [r0, r1] = d.refs;
  switch (d.kind) {
    case "distance": {
      const a = r0 ? pointOf(m, r0) : null;
      const b = r1 ? pointOf(m, r1) : null;
      if (a && b) return dist(a, b);
      if (a && r1 && lineOf(m, r1)) return Math.abs(pointLineSigned(a, lineOf(m, r1)!));
      if (b && r0 && lineOf(m, r0)) return Math.abs(pointLineSigned(b, lineOf(m, r0)!));
      const l0 = r0 ? lineOf(m, r0) : null;
      const l1 = r1 ? lineOf(m, r1) : null;
      if (l0 && l1) return Math.abs(pointLineSigned(l0[0], l1));
      return null;
    }
    case "horizontal":
    case "vertical": {
      const a = r0 ? pointOf(m, r0) : null;
      const b = r1 ? pointOf(m, r1) : null;
      if (!a || !b) return null;
      return Math.abs(d.kind === "horizontal" ? b[0] - a[0] : b[1] - a[1]);
    }
    case "point_line": {
      const a = r0 ? pointOf(m, r0) : null;
      const l = r1 ? lineOf(m, r1) : null;
      return a && l ? Math.abs(pointLineSigned(a, l)) : null;
    }
    case "radius":
    case "diameter": {
      // En una elipse, `radius` es su semieje menor (el mayor se acota como distancia centro–vértice).
      const el = r0 ? entityById(m, r0) : undefined;
      if (el?.kind === "ellipse") return d.kind === "radius" ? el.r! : null;
      const c = r0 ? circleOf(m, r0) : null;
      return c ? (d.kind === "radius" ? c.r : 2 * c.r) : null;
    }
    case "angle": {
      const l0 = r0 ? lineOf(m, r0) : null;
      const l1 = r1 ? lineOf(m, r1) : null;
      return l0 && l1 ? lineAngleDeg(l0, l1) : null;
    }
    case "angle_to_axis": {
      const l0 = r0 ? lineOf(m, r0) : null;
      if (!l0) return null;
      const dd = sub(l0[1], l0[0]);
      let a = Math.atan2(dd[1], dd[0]) * DEG;
      if (a < 0) a += 180;
      if (a >= 180) a -= 180;
      return a;
    }
  }
}

/** Punto (u, v) donde se ancla la caja de valor de una cota (centro de lo que mide). */
export function dimensionAnchor(m: SketchModel, d: SkDimension): P2 {
  const ps = d.refs.map((r) => pointOf(m, r) ?? (lineOf(m, r) ? mid2(lineOf(m, r)!) : circleOf(m, r)?.c ?? null)).filter((p): p is P2 => !!p);
  if (!ps.length) return [0, 0];
  return [ps.reduce((s, p) => s + p[0], 0) / ps.length, ps.reduce((s, p) => s + p[1], 0) / ps.length];
}

const mid2 = (l: [P2, P2]): P2 => [(l[0][0] + l[1][0]) / 2, (l[0][1] + l[1][1]) / 2];

/** Lo que dice una cota sobre sí misma: entidades a las que se aplica. */
export function dimensionEntities(d: SkDimension): string[] {
  return refEntities(d.refs);
}

// ── Contornos (lo que se compila) ────────────────────────────────────────────────

export interface ContourSegment {
  kind: "line" | "arc" | "spline";
  to: P2;
  through?: P2;
  via?: P2[];
}

export type SketchContourOut =
  | { kind: "path"; start: P2; segments: ContourSegment[]; closed: boolean }
  | { kind: "circle"; center: P2; radius: number; closed: true }
  /** Elipse completa: semieje mayor `radius`, menor `minor_radius` y giro `angle` en grados. */
  | { kind: "ellipse"; center: P2; radius: number; minor_radius: number; angle: number; closed: true };

export type ContourProblemKind = "abierto" | "ramificado" | "cruce" | "isla" | "vacio" | "demasiados" | "elipse";

export interface ContourProblem {
  kind: ContourProblemKind;
  /** Dónde (para marcarlo en el visor). */
  at?: P2;
  entities: string[];
}

interface CurveEnd {
  id: string;
  end: "start" | "end";
  p: P2;
}

function curveEnds(e: SkEntity): [P2, P2] | null {
  if (e.kind === "line" || e.kind === "arc") return [e.a!, e.b!];
  if (e.kind === "spline" && (e.pts?.length ?? 0) >= 2) return [e.pts![0], e.pts![e.pts!.length - 1]];
  return null;
}

/** Tramo de contorno que recorre `e` desde su extremo `from` ("start" o "end"). */
function segmentOf(e: SkEntity, from: "start" | "end"): ContourSegment {
  const fwd = from === "start";
  if (e.kind === "line") return { kind: "line", to: r6(fwd ? e.b! : e.a!) };
  if (e.kind === "arc") return { kind: "arc", through: r6(arcMid(e)), to: r6(fwd ? e.b! : e.a!) };
  const pts = fwd ? e.pts! : [...e.pts!].reverse();
  if (pts.length === 2) return { kind: "line", to: r6(pts[1]) };
  return { kind: "spline", via: pts.slice(1, -1).map(r6), to: r6(pts[pts.length - 1]) };
}

/** Escala del boceto (mm) para tolerancias. */
export function sketchScale(m: SketchModel): number {
  const pts = m.entities.flatMap((e) => [e.p, e.a, e.b, e.c, ...(e.pts ?? [])].filter((p): p is P2 => !!p));
  if (!pts.length) return 100;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1);
}

function insidePoly(p: P2, poly: P2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Polilínea muestreada de un contorno (sin repetir el primer punto al final). */
export function contourPolygon(c: SketchContourOut): P2[] {
  if (c.kind === "circle") return entitySamples({ id: "_", kind: "circle", c: c.center, r: c.radius }, 48).slice(0, -1);
  if (c.kind === "ellipse") {
    const t = (c.angle * Math.PI) / 180;
    const a: P2 = [c.center[0] + c.radius * Math.cos(t), c.center[1] + c.radius * Math.sin(t)];
    return entitySamples({ id: "_", kind: "ellipse", c: c.center, a, r: c.minor_radius }).slice(0, -1);
  }
  const out: P2[] = [c.start];
  let cur = c.start;
  for (const s of c.segments) {
    if (s.kind === "arc") {
      const circ = circleThrough(cur, s.through!, s.to);
      if (circ) {
        const ccw = cross(sub(s.through!, cur), sub(s.to, cur)) > 0;
        const arc: SkEntity = ccw ? { id: "_", kind: "arc", c: circ.center, a: cur, b: s.to } : { id: "_", kind: "arc", c: circ.center, a: s.to, b: cur };
        const smp = entitySamples(arc, 48);
        out.push(...(ccw ? smp.slice(1) : smp.reverse().slice(1)));
      } else out.push(s.to);
    } else if (s.kind === "spline") out.push(...splineSamples([cur, ...(s.via ?? []), s.to]).slice(1));
    else out.push(s.to);
    cur = s.to;
  }
  if (out.length > 1 && samePoint(out[0] as Pt, out[out.length - 1] as Pt, 1e-9)) out.pop();
  return out;
}

/**
 * Contornos cerrados de la geometría que no es de construcción, y los problemas que impiden
 * compilarla (extremo suelto, tres curvas en un punto, contornos que se cortan, isla en un hueco).
 */
export function sketchContours(m: SketchModel): { contours: SketchContourOut[]; problems: ContourProblem[] } {
  const tol = 1e-6 * sketchScale(m);
  const curves = m.entities.filter((e) => !e.construction && e.kind !== "point");
  const contours: SketchContourOut[] = [];
  const owners: string[][] = [];
  const problems: ContourProblem[] = [];
  for (const e of curves) {
    if (e.kind === "circle") {
      contours.push({ kind: "circle", center: r6(e.c!), radius: round6(e.r!), closed: true });
      owners.push([e.id]);
    } else if (e.kind === "ellipse") {
      const ax = ellipseAxes(e);
      // Una cota puede dejar el semieje menor más largo que el mayor: el backend rechazaría la
      // entidad (`boceto_entidad`), así que no se deja finalizar.
      if (ax.minor > ax.major * (1 + 1e-9)) problems.push({ kind: "elipse", at: e.c, entities: [e.id] });
      contours.push({ kind: "ellipse", center: r6(e.c!), radius: round6(ax.major), minor_radius: round6(Math.min(ax.minor, ax.major)), angle: round6((ax.angle * 180) / Math.PI), closed: true });
      owners.push([e.id]);
    }
  }
  // Splines cerradas (primer punto = último): un contorno propio partido en dos tramos.
  const open: SkEntity[] = [];
  for (const e of curves) {
    if (e.kind === "circle" || e.kind === "ellipse") continue;
    const ends = curveEnds(e);
    if (!ends) continue;
    if (e.kind === "spline" && dist(ends[0], ends[1]) <= tol && e.pts!.length >= 4) {
      const pts = e.pts!;
      const k = Math.floor((pts.length - 1) / 2);
      const seg = (from: number, to: number): ContourSegment =>
        to - from <= 1 ? { kind: "line", to: r6(pts[to % (pts.length - 1)]) } : { kind: "spline", via: pts.slice(from + 1, to).map(r6), to: r6(pts[to % (pts.length - 1)]) };
      contours.push({ kind: "path", start: r6(pts[0]), segments: [seg(0, k), seg(k, pts.length - 1)], closed: true });
      owners.push([e.id]);
      continue;
    }
    open.push(e);
  }
  // Grafo de extremos: cada nodo agrupa los extremos que coinciden (tolerancia relativa).
  const ends: CurveEnd[] = open.flatMap((e) => {
    const [a, b] = curveEnds(e)!;
    return [{ id: e.id, end: "start" as const, p: a }, { id: e.id, end: "end" as const, p: b }];
  });
  const node: number[] = [];
  const nodes: P2[] = [];
  for (const ce of ends) {
    let k = nodes.findIndex((p) => dist(p, ce.p) <= tol);
    if (k < 0) {
      k = nodes.length;
      nodes.push(ce.p);
    }
    node.push(k);
  }
  const degree = new Array<number>(nodes.length).fill(0);
  node.forEach((k) => degree[k]++);
  degree.forEach((d, k) => {
    const touching = ends.filter((_, i) => node[i] === k).map((ce) => ce.id);
    if (d === 1) problems.push({ kind: "abierto", at: nodes[k], entities: touching });
    else if (d > 2) problems.push({ kind: "ramificado", at: nodes[k], entities: touching });
  });
  // Recorrido de los lazos donde todos los nodos tienen grado 2.
  const used = new Set<string>();
  const byId = new Map(open.map((e) => [e.id, e]));
  for (const e of open) {
    if (used.has(e.id)) continue;
    const i0 = ends.findIndex((ce) => ce.id === e.id && ce.end === "start");
    if (degree[node[i0]] !== 2 || degree[node[i0 + 1]] !== 2) continue;
    const segs: ContourSegment[] = [];
    const ids: string[] = [];
    let cur = e;
    let from: "start" | "end" = "start";
    const startNode = node[i0];
    let ok = true;
    for (let guard = 0; guard <= open.length; guard++) {
      used.add(cur.id);
      ids.push(cur.id);
      segs.push(segmentOf(cur, from));
      const exitIdx = ends.findIndex((ce) => ce.id === cur.id && ce.end === (from === "start" ? "end" : "start"));
      const nk = node[exitIdx];
      if (degree[nk] !== 2) {
        ok = false;
        break;
      }
      if (nk === startNode) break;
      const nextIdx = ends.findIndex((ce, i) => node[i] === nk && i !== exitIdx);
      if (nextIdx < 0) {
        ok = false;
        break;
      }
      const next = byId.get(ends[nextIdx].id)!;
      if (used.has(next.id)) {
        ok = false;
        break;
      }
      cur = next;
      from = ends[nextIdx].end;
    }
    if (!ok || segs.length < 1) continue;
    const start = r6(nodes[startNode]);
    // El último tramo acaba exactamente en el inicio (el compilador hace `close()`).
    segs[segs.length - 1] = { ...segs[segs.length - 1], to: start };
    if (segs.length === 1 && segs[0].kind !== "spline") continue; // un tramo solo no cierra nada
    contours.push({ kind: "path", start, segments: segs, closed: true });
    owners.push(ids);
  }
  // Cruces y anidación (sobre polilíneas muestreadas).
  const polys = contours.map(contourPolygon);
  polys.forEach((poly, i) => {
    if (polySelfIntersects(poly)) problems.push({ kind: "cruce", at: poly[0], entities: owners[i] });
  });
  for (let i = 0; i < polys.length; i++) {
    for (let j = i + 1; j < polys.length; j++) {
      const hit = polysCross(polys[i], polys[j]);
      if (hit) problems.push({ kind: "cruce", at: hit, entities: [...owners[i], ...owners[j]] });
    }
  }
  polys.forEach((poly, i) => {
    const depth = polys.filter((q, j) => j !== i && insidePoly(poly[0], q)).length;
    if (depth >= 2) problems.push({ kind: "isla", at: poly[0], entities: owners[i] });
  });
  if (contours.length > MAX_CONTOURS) problems.push({ kind: "demasiados", entities: [] });
  // CV-5 · Nervio y trayectoria de un barrido: sin contornos cerrados y con sólo extremos sueltos, las
  // cadenas abiertas (rectas, arcos y splines) se guardan como contornos abiertos (`closed: false`).
  // Las consume un nervio (sólo rectas: el backend da `nervio_tramos`) o un barrido que nombra el
  // boceto en `path_sketch` (un solo contorno: `barrido_boceto`); si no, `boceto_contorno_abierto`.
  // Mezclar abiertos y cerrados sigue siendo un problema.
  if (contours.length === 0 && open.length > 0 && problems.every((x) => x.kind === "abierto")) {
    const chains = openChains(open, ends, node, degree, nodes);
    if (chains) return { contours: chains, problems: [] };
  }
  // CV-5 · Taladro: un boceto con sólo puntos (los centros) es válido y no lleva contornos.
  const hasPoints = m.entities.some((e) => e.kind === "point" && !e.construction);
  if (contours.length === 0 && problems.length === 0 && !hasPoints) problems.push({ kind: "vacio", entities: [] });
  return { contours, problems };
}

/**
 * Cadenas abiertas (cada una de un extremo suelto a otro) con rectas, arcos y splines; null si alguna
 * se cierra. Cada tramo acaba en el nodo compartido (no en el extremo de su entidad, que puede
 * diferir en la tolerancia): así la cadena es continua tal como la lee el backend.
 */
function openChains(open: SkEntity[], ends: CurveEnd[], node: number[], degree: number[], nodes: P2[]): SketchContourOut[] | null {
  const used = new Set<string>();
  const out: SketchContourOut[] = [];
  const byId = new Map(open.map((e) => [e.id, e]));
  for (let i = 0; i < ends.length; i++) {
    if (degree[node[i]] !== 1 || used.has(ends[i].id)) continue;
    const start = r6(nodes[node[i]]);
    const segs: ContourSegment[] = [];
    let idx = i;
    for (let guard = 0; guard <= open.length; guard++) {
      const ce = ends[idx];
      used.add(ce.id);
      const exitIdx = ends.findIndex((x) => x.id === ce.id && x.end !== ce.end);
      segs.push({ ...segmentOf(byId.get(ce.id)!, ce.end), to: r6(nodes[node[exitIdx]]) });
      if (degree[node[exitIdx]] === 1) break;
      const nextIdx = ends.findIndex((x, k) => node[k] === node[exitIdx] && k !== exitIdx);
      if (nextIdx < 0 || used.has(ends[nextIdx].id)) return null;
      idx = nextIdx;
    }
    out.push({ kind: "path", start, segments: segs, closed: false });
  }
  return used.size === open.length ? out : null;
}

interface SweepSeg {
  /** Polígono (0 o 1) e índice del lado. */
  poly: number;
  i: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

function sweepSegs(poly: P2[], tag: number): SweepSeg[] {
  return poly.map((p, i) => {
    const q = poly[(i + 1) % poly.length];
    return { poly: tag, i, x0: Math.min(p[0], q[0]), x1: Math.max(p[0], q[0]), y0: Math.min(p[1], q[1]), y1: Math.max(p[1], q[1]) };
  });
}

/**
 * Pares de lados cuyas cajas se solapan (barrido en x): las mismas parejas que el doble bucle, sin
 * mirar las que no pueden cortarse. Con perfiles NACA de cientos de puntos el doble bucle de cada
 * contorno y de cada par de contornos costaba decenas de ms en cada movimiento del boceto.
 */
function sweepPairs(segs: SweepSeg[], visit: (a: SweepSeg, b: SweepSeg) => boolean): boolean {
  const s = [...segs].sort((a, b) => a.x0 - b.x0);
  for (let k = 0; k < s.length; k++) {
    const a = s[k];
    for (let l = k + 1; l < s.length && s[l].x0 <= a.x1; l++) {
      const b = s[l];
      if (b.y0 > a.y1 || b.y1 < a.y0) continue;
      if (visit(a, b)) return true;
    }
  }
  return false;
}

/** ¿Se corta el polígono cerrado consigo mismo? (lo de `cadDraw.pathSelfIntersects(pts, true)`, por barrido). */
function polySelfIntersects(poly: P2[]): boolean {
  const n = poly.length;
  return sweepPairs(sweepSegs(poly, 0), (a, b) => {
    const i = Math.min(a.i, b.i);
    const j = Math.max(a.i, b.i);
    if (j - i < 2 || (i === 0 && j === n - 1)) return false; // lados vecinos
    return segmentsIntersect(poly[i] as Pt, poly[(i + 1) % n] as Pt, poly[j] as Pt, poly[(j + 1) % n] as Pt);
  });
}

function polysCross(a: P2[], b: P2[]): P2 | null {
  let hit: P2 | null = null;
  sweepPairs([...sweepSegs(a, 0), ...sweepSegs(b, 1)], (s, t) => {
    if (s.poly === t.poly) return false;
    const [sa, sb] = s.poly === 0 ? [s, t] : [t, s];
    if (segmentsIntersect(a[sa.i] as Pt, a[(sa.i + 1) % a.length] as Pt, b[sb.i] as Pt, b[(sb.i + 1) % b.length] as Pt)) {
      hit = a[sa.i];
      return true;
    }
    return false;
  });
  return hit;
}

// ── Paso ⇄ modelo ────────────────────────────────────────────────────────────────

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isP2 = (v: unknown): v is P2 => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]);
const ID_RE = /^[a-z][a-z0-9_]{0,23}$/;
const REF_RE = /^(?:origin|axis_x|axis_y|[a-z][a-z0-9_]{0,23}(?:\.(?:start|end|center))?)$/;

/** Modelo de un paso `sketch` (lo que no encaja se descarta, nunca se inventa). */
export function sketchFromStep(step: Record<string, unknown>): SketchModel | null {
  if (step.op !== "sketch") return null;
  const entities: SkEntity[] = [];
  for (const raw of Array.isArray(step.entities) ? (step.entities as Array<Record<string, unknown>>) : []) {
    if (!raw || typeof raw.id !== "string" || !ID_RE.test(raw.id)) continue;
    const kind = raw.kind as EntityKind;
    const e: SkEntity = { id: raw.id, kind };
    if (raw.construction === true) e.construction = true;
    if (raw.fixed === true) e.fixed = true;
    if (raw.ref && typeof raw.ref === "object") e.ref = raw.ref as Record<string, unknown>;
    if (kind === "point" && isP2(raw.p)) e.p = [raw.p[0], raw.p[1]];
    else if (kind === "line" && isP2(raw.a) && isP2(raw.b)) Object.assign(e, { a: [...raw.a], b: [...raw.b] });
    else if (kind === "circle" && isP2(raw.c) && isNum(raw.r) && raw.r > 0) Object.assign(e, { c: [...raw.c], r: raw.r });
    else if (kind === "arc" && isP2(raw.c) && isP2(raw.a) && isP2(raw.b)) Object.assign(e, { c: [...raw.c], a: [...raw.a], b: [...raw.b] });
    else if (kind === "spline" && Array.isArray(raw.pts) && raw.pts.length >= 2 && raw.pts.every(isP2)) e.pts = (raw.pts as P2[]).map((p) => [p[0], p[1]]);
    else if (kind === "ellipse" && isP2(raw.c) && isP2(raw.a) && isNum(raw.r) && raw.r > 0 && dist(raw.a, raw.c) > 0) Object.assign(e, { c: [...raw.c], a: [...raw.a], r: raw.r });
    else continue;
    entities.push(e);
  }
  const ids = new Set(entities.map((e) => e.id));
  const refOk = (r: unknown): r is string => typeof r === "string" && REF_RE.test(r) && ((PLANE_REFS as readonly string[]).includes(r) || ids.has(splitRef(r).id));
  const constraints: SkConstraint[] = [];
  for (const raw of Array.isArray(step.constraints) ? (step.constraints as Array<Record<string, unknown>>) : []) {
    if (!raw || !CONSTRAINT_KINDS.includes(raw.kind as ConstraintKind) || !Array.isArray(raw.refs) || !raw.refs.every(refOk)) continue;
    const c: SkConstraint = { kind: raw.kind as ConstraintKind, refs: [...(raw.refs as string[])] };
    if (isNum(raw.value)) c.value = raw.value;
    constraints.push(c);
  }
  const dimensions: SkDimension[] = [];
  for (const raw of Array.isArray(step.dimensions) ? (step.dimensions as Array<Record<string, unknown>>) : []) {
    if (!raw || !DIM_KINDS.includes(raw.kind as DimKind) || !Array.isArray(raw.refs) || !raw.refs.every(refOk) || !isNum(raw.value)) continue;
    const d: SkDimension = { kind: raw.kind as DimKind, refs: [...(raw.refs as string[])], value: raw.value };
    if (typeof raw.param === "string") d.param = raw.param;
    else if (typeof raw.link === "string") d.link = raw.link;
    dimensions.push(d);
  }
  // Curvas insertadas: la colocación vuelve a sus entidades (una curva con una entidad que no está,
  // o que ya es de otra curva, se descarta: sus entidades quedan como geometría normal).
  const byId = new Map(entities.map((e) => [e.id, e]));
  let g = 0;
  for (const raw of Array.isArray(step.curves) ? (step.curves as Array<Record<string, unknown>>) : []) {
    const meta = curveMetaOf(raw);
    const ids = Array.isArray(raw?.entities) ? (raw.entities as unknown[]) : [];
    if (!meta || !ids.length || ids.length > 3 || !ids.every((id) => typeof id === "string" && byId.has(id) && !byId.get(id)!.curve)) continue;
    const group = `cv${++g}`;
    ids.forEach((id, part) => {
      const e = byId.get(id as string)!;
      e.curve = { group, part, parts: ids.length, ...(part === 0 ? { meta } : {}) };
    });
  }
  return { entities, constraints, dimensions };
}

function curveMetaOf(raw: Record<string, unknown> | null | undefined): CurveMeta | null {
  if (!raw || (raw.source !== "naca" && raw.source !== "file") || typeof raw.name !== "string" || !isNum(raw.chord) || !(raw.chord > 0) || !isP2(raw.origin)) return null;
  const meta: CurveMeta = { source: raw.source, name: raw.name, chord: raw.chord, origin: [raw.origin[0], raw.origin[1]], angle: isNum(raw.angle) ? raw.angle : 0, mirror: raw.mirror === true };
  if (raw.trailing_edge === "blunt" || raw.trailing_edge === "closed") meta.trailing_edge = raw.trailing_edge;
  if (isNum(raw.points)) meta.points = raw.points;
  return meta;
}

/**
 * `curves` del paso desde las etiquetas de las entidades: sólo las curvas completas (todas sus
 * partes, una vez cada una, siguen en el boceto); las que perdieron una parte (borrada, recortada)
 * o se duplicaron (simetría de una copia) dejan de ser reeditables y sus entidades se quedan.
 */
export function curvesOfModel(m: SketchModel): Array<CurveMeta & { entities: string[] }> {
  const groups = new Map<string, SkEntity[]>();
  for (const e of m.entities) if (e.curve) groups.set(e.curve.group, [...(groups.get(e.curve.group) ?? []), e]);
  const out: Array<CurveMeta & { entities: string[] }> = [];
  for (const list of groups.values()) {
    const parts = list[0].curve!.parts;
    const sorted = [...list].sort((a, b) => a.curve!.part - b.curve!.part);
    const complete = sorted.length === parts && sorted.every((e, i) => e.curve!.part === i && e.curve!.parts === parts);
    const meta = sorted[0].curve!.meta;
    if (!complete || !meta || !sorted.some((e) => e.kind === "spline") || sorted.some((e) => e.kind !== "spline" && e.kind !== "line")) continue;
    out.push({ ...meta, origin: r6(meta.origin), chord: round6(meta.chord), angle: round6(meta.angle), entities: sorted.map((e) => e.id) });
  }
  return out;
}

/**
 * Modelo de un `polyline`/`profile` de «Dibujar» (criterio 8): un contorno con sus tramos como
 * entidades, coincidencias entre tramos, las horizontales/verticales y tangencias que el dibujo
 * ya conservaba, y las cotas cuya numeración de puntos se puede traducir a entidades.
 */
export function sketchFromContour(c: Contour): SketchModel {
  const entities: SkEntity[] = [];
  const constraints: SkConstraint[] = [];
  const ends: Array<{ from: string; to: string }> = []; // ref del punto inicial y final de cada tramo
  let cur: P2 = [c.start[0], c.start[1]];
  let tangent: P2 | null = null;
  c.segs.forEach((s, i) => {
    const to: P2 = [s.to[0], s.to[1]];
    if (s.kind === "line") {
      const id = `l${i + 1}`;
      entities.push({ id, kind: "line", a: cur, b: to });
      ends.push({ from: `${id}.start`, to: `${id}.end` });
      if (Math.abs(to[1] - cur[1]) <= 1e-9 * Math.max(1, dist(cur, to))) constraints.push({ kind: "horizontal", refs: [id] });
      else if (Math.abs(to[0] - cur[0]) <= 1e-9 * Math.max(1, dist(cur, to))) constraints.push({ kind: "vertical", refs: [id] });
      tangent = sub(to, cur);
    } else if (s.kind === "arc" || s.kind === "tangent_arc") {
      const id = `a${i + 1}`;
      let center: P2 | null = null;
      let ccw = true;
      if (s.kind === "arc" && s.through) {
        const circ = circleThrough(cur, s.through as Pt, to);
        if (circ) center = [circ.center[0], circ.center[1]];
        ccw = cross(sub(s.through as P2, cur), sub(to, cur)) > 0;
      } else {
        const tin = tangent ?? endTangent({ start: c.start, segs: c.segs.slice(0, i) });
        const arc = tin ? tangentArc(cur, tin as Pt, to) : null;
        if (arc) {
          center = [arc.center[0], arc.center[1]];
          ccw = arc.ccw;
        }
      }
      if (!center) {
        const idl = `l${i + 1}`;
        entities.push({ id: idl, kind: "line", a: cur, b: to });
        ends.push({ from: `${idl}.start`, to: `${idl}.end` });
      } else {
        entities.push(ccw ? { id, kind: "arc", c: center, a: cur, b: to } : { id, kind: "arc", c: center, a: to, b: cur });
        ends.push(ccw ? { from: `${id}.start`, to: `${id}.end` } : { from: `${id}.end`, to: `${id}.start` });
        if (s.kind === "tangent_arc" && i > 0) constraints.push({ kind: "tangent", refs: [entities[entities.length - 2].id, id] });
        const rv = sub(to, center);
        tangent = ccw ? [-rv[1], rv[0]] : [rv[1], -rv[0]];
      }
    } else {
      const id = `s${i + 1}`;
      const pts: P2[] = [cur, ...(s.via ?? []).map((p) => [p[0], p[1]] as P2), to];
      entities.push({ id, kind: "spline", pts });
      ends.push({ from: `${id}.start`, to: `${id}.end` });
      tangent = sub(to, pts[pts.length - 2]);
    }
    cur = to;
  });
  for (let i = 0; i < ends.length; i++) {
    const j = i + 1 < ends.length ? i + 1 : 0;
    if (j === i) continue;
    if (j === 0 && !samePoint(c.segs[c.segs.length - 1].to, c.start, 1e-9)) continue;
    constraints.push({ kind: "coincident", refs: [ends[i].to, ends[j].from] });
  }
  // Cotas de 1.0 (índices de puntos/tramos) → refs de entidad. Las que nombran un punto de paso
  // (`through`/`via`) no tienen equivalente y se descartan.
  const pts = contourPoints(c);
  const se = segEnds(c);
  const pointRef = (k: number): string | null => {
    if (k === -1) return "origin";
    if (k < 0 || k >= pts.length) return null;
    const i = se.findIndex(([a]) => a === k);
    if (i >= 0) return ends[i]?.from ?? null;
    const j = se.findIndex(([, b]) => b === k);
    return j >= 0 ? ends[j]?.to ?? null : null;
  };
  const dimensions: SkDimension[] = [];
  for (const d of c.dims ?? []) {
    if (d.kind === "radius") {
      const e = entities[d.refs[0]];
      if (e && e.kind === "arc") dimensions.push({ kind: "radius", refs: [e.id], value: d.value });
    } else if (d.kind === "angle") {
      const [e1, e2] = [entities[d.refs[0]], entities[d.refs[1]]];
      if (e1?.kind === "line" && e2?.kind === "line") dimensions.push({ kind: "angle", refs: [e1.id, e2.id], value: d.value });
    } else {
      const [a, b] = [pointRef(d.refs[0]), pointRef(d.refs[1])];
      if (a && b && a !== b) dimensions.push({ kind: d.kind, refs: [a, b], value: d.value });
    }
  }
  return { entities, constraints, dimensions };
}

/** Campos del paso `sketch` que se guardan (geometría redondeada a 1e-6 mm). */
export function sketchStepFields(m: SketchModel, contours: SketchContourOut[], dof: number | null): Record<string, unknown> & { op: "sketch" } {
  const ent = m.entities.map((e) => {
    const o: Record<string, unknown> = { id: e.id, kind: e.kind };
    if (e.construction) o.construction = true;
    if (e.fixed) o.fixed = true;
    if (e.p) o.p = r6(e.p);
    if (e.a) o.a = r6(e.a);
    if (e.b) o.b = r6(e.b);
    if (e.c) o.c = r6(e.c);
    if (e.r !== undefined) o.r = round6(e.r);
    if (e.pts) o.pts = e.pts.map(r6);
    if (e.ref) o.ref = e.ref;
    return o;
  });
  // Curvas insertadas (sin campo si no hay ninguna: un boceto sin curvas guarda la forma de siempre).
  const curves = curvesOfModel(m).map(({ source, name, entities, chord, origin, angle, mirror, trailing_edge, points }) => ({
    source, name, entities, chord, origin, angle,
    ...(mirror ? { mirror: true } : {}),
    ...(trailing_edge ? { trailing_edge } : {}),
    ...(points !== undefined ? { points } : {}),
  }));
  return {
    op: "sketch",
    contours: contours.map((c) => (c.kind === "path" ? { ...c, segments: c.segments.map((s) => ({ ...s })) } : { ...c })),
    entities: ent,
    constraints: m.constraints.map((c) => ({ kind: c.kind, refs: [...c.refs], ...(c.value !== undefined ? { value: c.value } : {}) })),
    dimensions: m.dimensions.map((d) => ({ kind: d.kind, refs: [...d.refs], value: round6(d.value), ...(d.param ? { param: d.param } : d.link ? { link: d.link } : {}) })),
    ...(dof !== null ? { dof } : {}),
    ...(curves.length ? { curves } : {}),
  };
}

// ── Caja de valor: `40`, `ancho = 40` ────────────────────────────────────────────

const PY_KEYWORDS = new Set([
  "False", "None", "True", "and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del", "elif", "else",
  "except", "finally", "for", "from", "global", "if", "import", "in", "is", "lambda", "nonlocal", "not", "or", "pass", "raise",
  "return", "try", "while", "with", "yield", "match", "case", "params", "result", "cq", "math",
]);

export type ValueInputError = "vacio" | "numero" | "nombre" | "negativo";

/**
 * Si lo tecleado es SÓLO un nombre (`ancho`), ese nombre: la cota se liga a un parámetro que ya
 * existe. null para un número, `nombre = valor` o cualquier otra cosa (lo trata `parseValueInput`).
 */
export function parseLinkInput(text: string): string | null {
  const t = text.trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(t) || PY_KEYWORDS.has(t) || t.startsWith("qs_") || t.startsWith("__")) return null;
  return t;
}

/**
 * Lo tecleado en la caja de valor. Número (con `,` o `.` decimal y unidad opcional `mm`/`°`) o
 * `nombre = número` (promoción a parámetro, ADR 0021 §6). No hay expresiones entre parámetros.
 */
export function parseValueInput(text: string): { value: number; param: string | null } | { error: ValueInputError } {
  const t = text.trim();
  if (!t) return { error: "vacio" };
  let name: string | null = null;
  let rhs = t;
  const eq = t.indexOf("=");
  if (eq >= 0) {
    name = t.slice(0, eq).trim();
    rhs = t.slice(eq + 1).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name) || PY_KEYWORDS.has(name) || name.startsWith("qs_") || name.startsWith("__")) return { error: "nombre" };
  }
  const num = rhs.replace(/\s*(mm|°|deg)$/i, "").replace(",", ".");
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(num)) return { error: "numero" };
  const value = Number(num);
  if (!Number.isFinite(value)) return { error: "numero" };
  if (value < 0) return { error: "negativo" };
  return { value, param: name };
}
