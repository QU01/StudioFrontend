// cadSketchEdit (CV-4) — operaciones de edición del boceto en el visor, puras (sin React ni DOM):
// crear entidades con sus restricciones (línea encadenada, rectángulo, círculo, arco por tres
// puntos, ranura, spline, polígono), enganches (extremo, punto medio, centro, intersección,
// rejilla) y guías de alineación, cotas y restricciones a partir de lo elegido, borrar,
// construcción, recortar, equidistancia, simetría, redondeo y proyección de aristas del modelo.
//
// Toda función devuelve un modelo NUEVO; ninguna resuelve: el llamador pasa el resultado por
// `solveSketch` (`cadSketchSolver.ts`).

import {
  add,
  angleOf,
  arcContainsAngle,
  arcRadius,
  circleCircle,
  circleOf,
  cross,
  dist,
  dot,
  entityById,
  entityPointRefs,
  isCircleRef,
  isLineRef,
  isPointRef,
  len,
  lineCircle,
  lineLine,
  lineOf,
  measureDimension,
  nearestOnEntity,
  newId,
  pointOf,
  scale,
  splineSamples,
  splitRef,
  sub,
  type ConstraintKind,
  type DimKind,
  type P2,
  type SkConstraint,
  type SkDimension,
  type SkEntity,
  type SketchModel,
} from "./cadSketchModel";

const EPS = 1e-9;

// ── Creación ────────────────────────────────────────────────────────────────────

export interface Snap {
  p: P2;
  kind: "endpoint" | "midpoint" | "center" | "intersection" | "origin" | "on_curve" | "grid" | "free";
  /** Punto con nombre al que se engancha (coincidencia automática). */
  ref?: string;
  /** Curva sobre la que cae (`on_curve`, `midpoint`): restricción punto-sobre-curva o punto medio. */
  entity?: string;
}

export interface Guide {
  /** Recta de la guía (u, v), de un punto existente al cursor. */
  from: P2;
  to: P2;
  axis: "h" | "v";
}

/** Restricciones automáticas al soltar un punto con un enganche. */
export function snapConstraints(snap: Snap | null, pointRef: string): SkConstraint[] {
  if (!snap) return [];
  if (snap.ref && (snap.kind === "endpoint" || snap.kind === "center" || snap.kind === "origin")) return [{ kind: "coincident", refs: [pointRef, snap.ref] }];
  if (snap.entity && snap.kind === "midpoint") return [{ kind: "midpoint", refs: [pointRef, snap.entity] }];
  if (snap.entity && snap.kind === "on_curve") return [{ kind: "coincident", refs: [pointRef, snap.entity] }];
  return [];
}

/** Horizontal/vertical automática de una línea casi alineada (tolerancia angular). */
export function hvConstraint(id: string, a: P2, b: P2, tolDeg = 0.5): SkConstraint[] {
  const d = sub(b, a);
  if (len(d) < EPS) return [];
  const ang = Math.abs((Math.atan2(d[1], d[0]) * 180) / Math.PI);
  if (Math.min(ang, 180 - ang) <= tolDeg) return [{ kind: "horizontal", refs: [id] }];
  if (Math.abs(ang - 90) <= tolDeg) return [{ kind: "vertical", refs: [id] }];
  return [];
}

export interface Created {
  model: SketchModel;
  /** Ids nuevos (para seleccionarlos o encadenar). */
  ids: string[];
}

function withAdded(m: SketchModel, entities: SkEntity[], constraints: SkConstraint[], dimensions: SkDimension[] = []): Created {
  return {
    model: { entities: [...m.entities, ...entities], constraints: [...m.constraints, ...constraints], dimensions: [...m.dimensions, ...dimensions] },
    ids: entities.map((e) => e.id),
  };
}

/** Línea de `a` a `b`; encadena con `prevEnd` (coincidente) y engancha sus extremos. */
export function addLine(m: SketchModel, a: P2, b: P2, o: { snapA?: Snap | null; snapB?: Snap | null; chainFrom?: string | null; construction?: boolean } = {}): Created {
  if (dist(a, b) < EPS) return { model: m, ids: [] };
  const id = newId(m, "l");
  const e: SkEntity = { id, kind: "line", a, b, ...(o.construction ? { construction: true } : {}) };
  const cs: SkConstraint[] = [];
  if (o.chainFrom) cs.push({ kind: "coincident", refs: [o.chainFrom, `${id}.start`] });
  else cs.push(...snapConstraints(o.snapA ?? null, `${id}.start`));
  cs.push(...snapConstraints(o.snapB ?? null, `${id}.end`));
  cs.push(...hvConstraint(id, a, b));
  return withAdded(m, [e], dedupe(cs));
}

function dedupe(cs: SkConstraint[]): SkConstraint[] {
  const seen = new Set<string>();
  return cs.filter((c) => {
    const k = `${c.kind}|${[...c.refs].sort().join(",")}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Rectángulo de esquinas opuestas: 4 líneas, coincidencias y 2 horizontales + 2 verticales. */
export function addRect(m: SketchModel, p: P2, q: P2, o: { snapA?: Snap | null; construction?: boolean } = {}): Created {
  if (Math.abs(p[0] - q[0]) < EPS || Math.abs(p[1] - q[1]) < EPS) return { model: m, ids: [] };
  const corners: P2[] = [p, [q[0], p[1]], q, [p[0], q[1]]];
  const taken = new Set<string>();
  const ids = [0, 1, 2, 3].map(() => {
    const id = newId(m, "l", taken);
    taken.add(id);
    return id;
  });
  const ents: SkEntity[] = ids.map((id, i) => ({ id, kind: "line", a: corners[i], b: corners[(i + 1) % 4], ...(o.construction ? { construction: true } : {}) }));
  const cs: SkConstraint[] = ids.map((id, i) => ({ kind: "coincident", refs: [`${id}.end`, `${ids[(i + 1) % 4]}.start`] }));
  cs.push({ kind: "horizontal", refs: [ids[0]] }, { kind: "vertical", refs: [ids[1]] }, { kind: "horizontal", refs: [ids[2]] }, { kind: "vertical", refs: [ids[3]] });
  cs.push(...snapConstraints(o.snapA ?? null, `${ids[0]}.start`));
  return withAdded(m, ents, cs);
}

/** Punto de boceto (CV-5): centro de un taladro (`hole.sketch_points`); no forma contornos. */
export function addPoint(m: SketchModel, p: P2, o: { snap?: Snap | null; construction?: boolean } = {}): Created {
  const id = newId(m, "p");
  return withAdded(m, [{ id, kind: "point", p, ...(o.construction ? { construction: true } : {}) }], snapConstraints(o.snap ?? null, id));
}

export function addCircle(m: SketchModel, c: P2, r: number, o: { snapC?: Snap | null; construction?: boolean } = {}): Created {
  if (!(r > EPS)) return { model: m, ids: [] };
  const id = newId(m, "c");
  return withAdded(m, [{ id, kind: "circle", c, r, ...(o.construction ? { construction: true } : {}) }], snapConstraints(o.snapC ?? null, `${id}.center`));
}

/** Arco por tres puntos (inicio, fin y uno intermedio); null si están alineados. */
export function addArc3(m: SketchModel, p0: P2, p1: P2, through: P2, o: { snapA?: Snap | null; snapB?: Snap | null; chainFrom?: string | null; construction?: boolean } = {}): Created {
  const d = 2 * (p0[0] * (through[1] - p1[1]) + through[0] * (p1[1] - p0[1]) + p1[0] * (p0[1] - through[1]));
  if (Math.abs(d) < 1e-9 * Math.max(dist(p0, p1), 1) ** 2) return { model: m, ids: [] };
  const a2 = p0[0] ** 2 + p0[1] ** 2;
  const b2 = through[0] ** 2 + through[1] ** 2;
  const c2 = p1[0] ** 2 + p1[1] ** 2;
  const c: P2 = [
    (a2 * (through[1] - p1[1]) + b2 * (p1[1] - p0[1]) + c2 * (p0[1] - through[1])) / d,
    (a2 * (p1[0] - through[0]) + b2 * (p0[0] - p1[0]) + c2 * (through[0] - p0[0])) / d,
  ];
  const ccw = cross(sub(through, p0), sub(p1, p0)) > 0;
  const id = newId(m, "a");
  const e: SkEntity = ccw ? { id, kind: "arc", c, a: p0, b: p1 } : { id, kind: "arc", c, a: p1, b: p0 };
  if (o.construction) e.construction = true;
  const startRef = ccw ? `${id}.start` : `${id}.end`;
  const endRef = ccw ? `${id}.end` : `${id}.start`;
  const cs: SkConstraint[] = [];
  if (o.chainFrom) cs.push({ kind: "coincident", refs: [o.chainFrom, startRef] });
  else cs.push(...snapConstraints(o.snapA ?? null, startRef));
  cs.push(...snapConstraints(o.snapB ?? null, endRef));
  return { ...withAdded(m, [e], cs), endRef } as Created & { endRef: string };
}

/** Ranura de centros `p`→`q` y radio `r`: dos líneas y dos semicírculos tangentes, radios iguales. */
export function addSlot(m: SketchModel, p: P2, q: P2, r: number): Created {
  const d = sub(q, p);
  const L = len(d);
  if (L < EPS || !(r > EPS)) return { model: m, ids: [] };
  const u = scale(d, 1 / L);
  const n: P2 = [-u[1] * r, u[0] * r];
  const taken = new Set<string>();
  const nid = (pre: string) => {
    const id = newId(m, pre, taken);
    taken.add(id);
    return id;
  };
  const l1 = nid("l");
  const l2 = nid("l");
  const a1 = nid("a");
  const a2 = nid("a");
  const ents: SkEntity[] = [
    { id: l1, kind: "line", a: sub(p, n), b: sub(q, n) },
    { id: a1, kind: "arc", c: q, a: sub(q, n), b: add(q, n) },
    { id: l2, kind: "line", a: add(q, n), b: add(p, n) },
    { id: a2, kind: "arc", c: p, a: add(p, n), b: sub(p, n) },
  ];
  const cs: SkConstraint[] = [
    { kind: "coincident", refs: [`${l1}.end`, `${a1}.start`] },
    { kind: "coincident", refs: [`${a1}.end`, `${l2}.start`] },
    { kind: "coincident", refs: [`${l2}.end`, `${a2}.start`] },
    { kind: "coincident", refs: [`${a2}.end`, `${l1}.start`] },
    { kind: "tangent", refs: [l1, a1] },
    { kind: "tangent", refs: [l2, a1] },
    { kind: "tangent", refs: [l2, a2] },
    { kind: "tangent", refs: [l1, a2] },
    { kind: "equal", refs: [a1, a2] },
  ];
  return withAdded(m, ents, cs);
}

export function addSpline(m: SketchModel, pts: P2[], o: { snapA?: Snap | null; snapB?: Snap | null; construction?: boolean } = {}): Created {
  const clean = pts.filter((p, i) => i === 0 || dist(p, pts[i - 1]) > EPS);
  if (clean.length < 2) return { model: m, ids: [] };
  const id = newId(m, "s");
  const cs = [...snapConstraints(o.snapA ?? null, `${id}.start`), ...snapConstraints(o.snapB ?? null, `${id}.end`)];
  return withAdded(m, [{ id, kind: "spline", pts: clean, ...(o.construction ? { construction: true } : {}) }], cs);
}

/** Polígono regular de `n` lados inscrito en la circunferencia (c, |v−c|), con un vértice en `v`. */
export function addPolygon(m: SketchModel, c: P2, v: P2, n: number): Created {
  const r = dist(c, v);
  if (!(r > EPS) || n < 3) return { model: m, ids: [] };
  const t0 = Math.atan2(v[1] - c[1], v[0] - c[0]);
  const pts: P2[] = Array.from({ length: n }, (_, k) => [c[0] + r * Math.cos(t0 + (2 * Math.PI * k) / n), c[1] + r * Math.sin(t0 + (2 * Math.PI * k) / n)]);
  const taken = new Set<string>();
  const ids = pts.map(() => {
    const id = newId(m, "l", taken);
    taken.add(id);
    return id;
  });
  const ents: SkEntity[] = ids.map((id, i) => ({ id, kind: "line", a: pts[i], b: pts[(i + 1) % n] }));
  const cid = newId(m, "c", taken);
  ents.push({ id: cid, kind: "circle", c, r, construction: true });
  const cs: SkConstraint[] = ids.map((id, i) => ({ kind: "coincident", refs: [`${id}.end`, `${ids[(i + 1) % n]}.start`] }));
  ids.forEach((id, i) => {
    cs.push({ kind: "coincident", refs: [`${id}.start`, cid] });
    if (i > 0) cs.push({ kind: "equal", refs: [ids[0], id] });
  });
  return withAdded(m, ents, cs);
}

// ── Enganches y guías ─────────────────────────────────────────────────────────────

export interface SnapOptions {
  /** Radio de captura en mm (lo da el visor a partir de los píxeles). */
  tol: number;
  grid: number | null;
  /** Entidades que no cuentan (la que se está dibujando). */
  exclude?: ReadonlySet<string>;
}

/** Enganche del cursor `q`: puntos con nombre > punto medio > intersección > sobre curva > rejilla. */
export function snapPoint(m: SketchModel, q: P2, o: SnapOptions): { snap: Snap; guides: Guide[] } {
  const ents = m.entities.filter((e) => !o.exclude?.has(e.id));
  let best: Snap | null = null;
  let bestD = o.tol;
  const consider = (s: Snap, d: number) => {
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  };
  consider({ p: [0, 0], kind: "origin", ref: "origin" }, dist(q, [0, 0]));
  for (const e of ents) {
    for (const ref of entityPointRefs(e)) {
      const p = pointOf(m, ref)!;
      consider({ p, kind: ref.endsWith(".center") ? "center" : "endpoint", ref }, dist(q, p));
    }
  }
  if (!best) {
    for (const e of ents) {
      if (e.kind === "line") {
        const mid: P2 = [(e.a![0] + e.b![0]) / 2, (e.a![1] + e.b![1]) / 2];
        consider({ p: mid, kind: "midpoint", entity: e.id }, dist(q, mid));
      }
    }
  }
  if (!best) {
    const curves = ents.filter((e) => e.kind !== "point" && e.kind !== "spline");
    for (let i = 0; i < curves.length; i++) {
      for (let j = i + 1; j < curves.length; j++) {
        for (const p of intersections(curves[i], curves[j])) consider({ p, kind: "intersection" }, dist(q, p));
      }
    }
  }
  if (!best) {
    for (const e of ents) {
      if (e.kind === "point") continue;
      const near = nearestOnEntity(e, q);
      consider({ p: near.p, kind: "on_curve", entity: e.id }, near.d * 1.5);
    }
  }
  const guides: Guide[] = [];
  let p: P2 = best ? (best as Snap).p : q;
  let kind: Snap["kind"] = best ? (best as Snap).kind : "free";
  if (!best) {
    // Guías de alineación: misma u o misma v que un punto con nombre (y el origen).
    const named: P2[] = [[0, 0], ...ents.flatMap((e) => entityPointRefs(e).map((r) => pointOf(m, r)!))];
    let gx: P2 | null = null;
    let gy: P2 | null = null;
    for (const np of named) {
      if (!gx && Math.abs(np[0] - q[0]) <= o.tol * 0.6 && Math.abs(np[1] - q[1]) > o.tol) gx = np;
      if (!gy && Math.abs(np[1] - q[1]) <= o.tol * 0.6 && Math.abs(np[0] - q[0]) > o.tol) gy = np;
    }
    if (o.grid && o.grid > 0) {
      p = [Math.round(q[0] / o.grid) * o.grid, Math.round(q[1] / o.grid) * o.grid];
      kind = "grid";
    }
    if (gx) p = [gx[0], p[1]];
    if (gy) p = [p[0], gy[1]];
    if (gx) guides.push({ from: gx, to: p, axis: "v" });
    if (gy) guides.push({ from: gy, to: p, axis: "h" });
  }
  const snap: Snap = best ? { ...(best as Snap) } : { p, kind };
  return { snap, guides };
}

/** Intersecciones entre dos curvas (líneas como segmentos, arcos con su barrido). */
export function intersections(e1: SkEntity, e2: SkEntity): P2[] {
  const onSeg = (e: SkEntity, p: P2) => {
    if (e.kind === "line") {
      const d = sub(e.b!, e.a!);
      const t = dot(sub(p, e.a!), d) / (dot(d, d) || 1);
      return t >= -1e-9 && t <= 1 + 1e-9;
    }
    if (e.kind === "arc") return arcContainsAngle(e, angleOf(e.c!, p));
    return true;
  };
  let pts: P2[] = [];
  const circ = (e: SkEntity) => ({ c: e.c!, r: e.kind === "circle" ? e.r! : arcRadius(e) });
  if (e1.kind === "line" && e2.kind === "line") {
    const p = lineLine(e1.a!, e1.b!, e2.a!, e2.b!);
    pts = p ? [p] : [];
  } else if (e1.kind === "line" && (e2.kind === "circle" || e2.kind === "arc")) pts = lineCircle(e1.a!, e1.b!, circ(e2).c, circ(e2).r);
  else if (e2.kind === "line" && (e1.kind === "circle" || e1.kind === "arc")) pts = lineCircle(e2.a!, e2.b!, circ(e1).c, circ(e1).r);
  else if ((e1.kind === "circle" || e1.kind === "arc") && (e2.kind === "circle" || e2.kind === "arc")) pts = circleCircle(circ(e1).c, circ(e1).r, circ(e2).c, circ(e2).r);
  return pts.filter((p) => onSeg(e1, p) && onSeg(e2, p));
}

// ── Elegir lo que hay bajo el cursor ──────────────────────────────────────────────

export interface Hit {
  /** Punto con nombre (`l1.start`, `c1.center`, `origin`) o null. */
  point: string | null;
  /** Entidad (curva o punto) o eje del plano. */
  entity: string | null;
}

/** Lo más cercano a `q` dentro de `tol` (los puntos ganan a las curvas). */
export function hitTest(m: SketchModel, q: P2, tol: number): Hit {
  let bestP: string | null = null;
  let bp = tol;
  for (const e of m.entities) {
    for (const ref of entityPointRefs(e)) {
      const d = dist(pointOf(m, ref)!, q);
      if (d < bp) {
        bp = d;
        bestP = ref;
      }
    }
  }
  if (dist(q, [0, 0]) < bp) bestP = "origin";
  let bestE: string | null = null;
  let be = tol;
  for (const e of m.entities) {
    if (e.kind === "point") continue;
    const d = nearestOnEntity(e, q).d;
    if (d < be) {
      be = d;
      bestE = e.id;
    }
  }
  if (!bestE) {
    if (Math.abs(q[1]) < be) bestE = "axis_x";
    else if (Math.abs(q[0]) < be) bestE = "axis_y";
  }
  if (bestP) {
    const { id } = splitRef(bestP);
    return { point: bestP, entity: bestP === "origin" ? null : entityById(m, id)?.kind === "point" ? id : bestE };
  }
  return { point: null, entity: bestE };
}

// ── Cotas desde lo elegido ────────────────────────────────────────────────────────

/**
 * Cota que corresponde a la selección (como en cualquier CAD): una recta ⇒ su longitud; un
 * círculo ⇒ diámetro; un arco ⇒ radio; dos puntos ⇒ distancia (horizontal/vertical según dónde
 * se suelte la etiqueta, `place`); punto y recta ⇒ distancia a la recta; dos rectas ⇒ ángulo, o
 * distancia si son paralelas. null si no hay cota para eso.
 */
export function dimensionFor(m: SketchModel, refs: string[], place?: P2): SkDimension | null {
  const [a, b] = refs;
  const mk = (kind: DimKind, rs: string[]): SkDimension | null => {
    const d: SkDimension = { kind, refs: rs, value: 0 };
    const v = measureDimension(m, d);
    return v === null ? null : { ...d, value: v };
  };
  if (refs.length === 1) {
    if (isLineRef(m, a) && a !== "axis_x" && a !== "axis_y") return mk("distance", [`${a}.start`, `${a}.end`]);
    const e = entityById(m, a);
    if (e?.kind === "circle") return mk("diameter", [a]);
    if (e?.kind === "arc") return mk("radius", [a]);
    if (e?.kind === "ellipse") {
      const hasMajor = m.dimensions.some((d) => d.kind === "distance" && d.refs.includes(`${a}.center`) && d.refs.includes(`${a}.start`));
      return hasMajor ? mk("radius", [a]) : mk("distance", [`${a}.center`, `${a}.start`]);
    }
    return null;
  }
  if (refs.length !== 2 || a === b) return null;
  if (isPointRef(m, a) && isPointRef(m, b)) {
    const pa = pointOf(m, a)!;
    const pb = pointOf(m, b)!;
    if (place) {
      const lo: P2 = [Math.min(pa[0], pb[0]), Math.min(pa[1], pb[1])];
      const hi: P2 = [Math.max(pa[0], pb[0]), Math.max(pa[1], pb[1])];
      const outY = place[1] > hi[1] || place[1] < lo[1];
      const outX = place[0] > hi[0] || place[0] < lo[0];
      if (outY && !outX) return mk("horizontal", [a, b]);
      if (outX && !outY) return mk("vertical", [a, b]);
    }
    if (Math.abs(pa[1] - pb[1]) < 1e-9) return mk("horizontal", [a, b]);
    if (Math.abs(pa[0] - pb[0]) < 1e-9) return mk("vertical", [a, b]);
    return mk("distance", [a, b]);
  }
  if (isPointRef(m, a) && isLineRef(m, b)) return mk("point_line", [a, b]);
  if (isPointRef(m, b) && isLineRef(m, a)) return mk("point_line", [b, a]);
  if (isLineRef(m, a) && isLineRef(m, b)) {
    const l1 = lineOf(m, a)!;
    const l2 = lineOf(m, b)!;
    const c = Math.abs(cross(unitOf(sub(l1[1], l1[0])), unitOf(sub(l2[1], l2[0]))));
    if (c < 1e-6) return mk("distance", [a, b]);
    if (b === "axis_x" || b === "axis_y") return mk("angle", [a, b]);
    return mk("angle", [a, b]);
  }
  return null;
}

const unitOf = (v: P2): P2 => {
  const l = len(v);
  return l > 0 ? [v[0] / l, v[1] / l] : [0, 0];
};

// ── Restricciones desde lo elegido ────────────────────────────────────────────────

/** Restricción del tipo `kind` con la selección, o null si no aplica a esa selección. */
export function constraintFor(m: SketchModel, kind: ConstraintKind, refs: string[]): SkConstraint | null {
  const [a, b, c] = refs;
  const P = (r?: string) => !!r && isPointRef(m, r);
  const L = (r?: string) => !!r && isLineRef(m, r);
  const C = (r?: string) => !!r && isCircleRef(m, r);
  switch (kind) {
    case "coincident":
      return refs.length === 2 && ((P(a) && P(b)) || (P(a) && (L(b) || C(b))) || (P(b) && (L(a) || C(a)))) ? { kind, refs: [a, b] } : null;
    case "horizontal":
    case "vertical":
      if (refs.length === 1 && L(a) && a !== "axis_x" && a !== "axis_y") return { kind, refs: [a] };
      return refs.length === 2 && P(a) && P(b) ? { kind, refs: [a, b] } : null;
    case "parallel":
    case "perpendicular":
      return refs.length === 2 && L(a) && L(b) ? { kind, refs: [a, b] } : null;
    case "tangent": {
      if (refs.length !== 2) return null;
      if ((L(a) && C(b)) || (C(a) && L(b))) return { kind, refs: [a, b] };
      if (C(a) && C(b)) {
        const c1 = circleOf(m, a)!;
        const c2 = circleOf(m, b)!;
        const d = dist(c1.c, c2.c);
        return { kind, refs: [a, b], value: Math.abs(d - (c1.r + c2.r)) <= Math.abs(d - Math.abs(c1.r - c2.r)) ? 1 : -1 };
      }
      return null;
    }
    case "equal":
      return refs.length === 2 && ((L(a) && L(b) && !["axis_x", "axis_y"].includes(a) && !["axis_x", "axis_y"].includes(b)) || (C(a) && C(b))) ? { kind, refs: [a, b] } : null;
    case "concentric":
      return refs.length === 2 && ((C(a) && C(b)) || (C(a) && P(b)) || (P(a) && C(b))) ? { kind, refs: [a, b] } : null;
    case "symmetric":
      return refs.length === 3 && P(a) && P(b) && L(c) ? { kind, refs: [a, b, c] } : null;
    case "fix":
      return refs.length === 1 && a !== "origin" && !["axis_x", "axis_y"].includes(a) ? { kind, refs: [a] } : null;
    case "midpoint":
      return refs.length === 2 && P(a) && L(b) ? { kind, refs: [a, b] } : refs.length === 2 && P(b) && L(a) ? { kind, refs: [b, a] } : null;
    case "collinear": {
      // Dos rectas (una puede ser un eje): la primera que no es un eje manda la portadora.
      if (refs.length !== 2 || !L(a) || !L(b) || a === b) return null;
      const axis = (r: string) => r === "axis_x" || r === "axis_y";
      if (axis(a) && axis(b)) return null;
      return { kind, refs: axis(b) ? [b, a] : [a, b] };
    }
    case "pattern_linear":
    case "pattern_circular":
      return null; // las crean los patrones (lib/cadSketchTools), no se eligen a mano
  }
}

// ── Borrar, construcción ─────────────────────────────────────────────────────────

/** Quita entidades y todo lo que las nombra. */
export function deleteEntities(m: SketchModel, ids: ReadonlySet<string>): SketchModel {
  const touches = (refs: string[]) => refs.some((r) => ids.has(splitRef(r).id));
  return {
    entities: m.entities.filter((e) => !ids.has(e.id)),
    constraints: m.constraints.filter((c) => !touches(c.refs)),
    dimensions: m.dimensions.filter((d) => !touches(d.refs)),
  };
}

export function toggleConstruction(m: SketchModel, ids: ReadonlySet<string>): SketchModel {
  return { ...m, entities: m.entities.map((e) => (ids.has(e.id) && e.kind !== "point" ? { ...e, construction: !e.construction || undefined } : e)) };
}

// ── Recortar ──────────────────────────────────────────────────────────────────────

/**
 * Recorta la entidad `id` por el tramo que contiene `q` entre sus intersecciones con las demás
 * curvas. Líneas y arcos se parten (y conservan las restricciones de los extremos que quedan);
 * un círculo pasa a arco. Spline: no se recorta (null).
 */
export function trim(m: SketchModel, id: string, q: P2): SketchModel | null {
  const e = entityById(m, id);
  if (!e || e.kind === "point" || e.kind === "spline" || e.kind === "ellipse" || e.fixed) return null;
  const others = m.entities.filter((o) => o.id !== id && o.kind !== "point");
  const cuts = others.flatMap((o) => intersections(e, o));
  if (e.kind === "line") {
    const d = sub(e.b!, e.a!);
    const L2 = dot(d, d);
    const ts = cuts.map((p) => dot(sub(p, e.a!), d) / L2).filter((t) => t > 1e-6 && t < 1 - 1e-6).sort((x, y) => x - y);
    const tq = dot(sub(q, e.a!), d) / L2;
    const lo = [0, ...ts].filter((t) => t <= tq).pop() ?? 0;
    const hi = [...ts, 1].find((t) => t >= tq) ?? 1;
    if (lo === 0 && hi === 1) return deleteEntities(m, new Set([id]));
    const at = (t: number): P2 => add(e.a!, scale(d, t));
    const parts: SkEntity[] = [];
    const base = deleteEntities(m, new Set([id]));
    const keep: SkConstraint[] = [];
    const nid1 = lo > 0 ? id : null;
    const nid2 = hi < 1 ? (nid1 ? newId(m, "l") : id) : null;
    if (nid1) parts.push({ ...e, id: nid1, a: e.a, b: at(lo) });
    if (nid2) parts.push({ ...e, id: nid2, a: at(hi), b: e.b });
    // Restricciones que nombraban los extremos que siguen existiendo.
    for (const c of m.constraints) {
      if (!c.refs.some((r) => splitRef(r).id === id)) continue;
      const map = (r: string): string | null => {
        const s = splitRef(r);
        if (s.id !== id) return r;
        if (s.sub === "start") return nid1 ? `${nid1}.start` : null;
        if (s.sub === "end") return nid2 ? `${nid2}.end` : null;
        return null; // la línea entera: horizontal/paralela… se conserva en las dos partes
      };
      const mapped = c.refs.map(map);
      if (mapped.every((r) => r !== null)) keep.push({ ...c, refs: mapped as string[] });
      else if (["horizontal", "vertical", "parallel", "perpendicular"].includes(c.kind) && c.refs.filter((r) => r === id).length) {
        for (const pid of [nid1, nid2]) if (pid) keep.push({ ...c, refs: c.refs.map((r) => (r === id ? pid : r)) });
      }
    }
    return { ...base, entities: [...base.entities, ...parts], constraints: [...base.constraints, ...keep] };
  }
  // Círculo o arco: ángulos de corte en el barrido.
  const c = e.c!;
  const r = e.kind === "circle" ? e.r! : arcRadius(e);
  const t0 = e.kind === "circle" ? 0 : angleOf(c, e.a!);
  const sweep = e.kind === "circle" ? 2 * Math.PI : (() => {
    const s = angleOf(c, e.b!) - t0;
    return s <= 1e-12 ? s + 2 * Math.PI : s;
  })();
  const rel = (p: P2) => {
    let d = angleOf(c, p) - t0;
    while (d < 0) d += 2 * Math.PI;
    while (d >= 2 * Math.PI) d -= 2 * Math.PI;
    return d;
  };
  // En un círculo no hay extremos: un corte en el ángulo 0 cuenta.
  const inside = (t: number) => (e.kind === "circle" ? t < 2 * Math.PI - 1e-9 : t > 1e-6 && t < sweep - 1e-6);
  const ts = [...new Set(cuts.map(rel).filter(inside).map((t) => Math.round(t * 1e9) / 1e9))].sort((x, y) => x - y);
  const tq = rel(q);
  const at = (t: number): P2 => [c[0] + r * Math.cos(t0 + t), c[1] + r * Math.sin(t0 + t)];
  const base = deleteEntities(m, new Set([id]));
  if (e.kind === "circle") {
    if (ts.length < 2) return ts.length === 0 ? base : null;
    // El tramo clicado está entre dos cortes consecutivos (cíclicos): queda el resto como arco.
    let lo = ts[ts.length - 1] - 2 * Math.PI;
    let hi = ts[0];
    for (let i = 0; i < ts.length; i++) {
      const a0 = ts[i];
      const a1 = ts[(i + 1) % ts.length] + (i + 1 === ts.length ? 2 * Math.PI : 0);
      const tqq = tq < a0 ? tq + 2 * Math.PI : tq;
      if (tqq >= a0 && tqq <= a1) {
        lo = a0;
        hi = a1;
        break;
      }
    }
    const arc: SkEntity = { id, kind: "arc", c, a: at(hi), b: at(lo + 2 * Math.PI), ...(e.construction ? { construction: true } : {}) };
    const keep = m.constraints.filter((k) => k.refs.some((x) => splitRef(x).id === id) && k.refs.every((x) => splitRef(x).id !== id || splitRef(x).sub === "center" || x === id));
    return { ...base, entities: [...base.entities, arc], constraints: [...base.constraints, ...keep] };
  }
  const lo = [0, ...ts].filter((t) => t <= tq).pop() ?? 0;
  const hi = [...ts, sweep].find((t) => t >= tq) ?? sweep;
  if (lo === 0 && hi === sweep) return base;
  const parts: SkEntity[] = [];
  const nid1 = lo > 0 ? id : null;
  const nid2 = hi < sweep ? (nid1 ? newId(m, "a") : id) : null;
  if (nid1) parts.push({ ...e, id: nid1, a: e.a, b: at(lo) });
  if (nid2) parts.push({ ...e, id: nid2, a: at(hi), b: e.b });
  const keep: SkConstraint[] = [];
  for (const k of m.constraints) {
    if (!k.refs.some((x) => splitRef(x).id === id)) continue;
    const mapped = k.refs.map((x) => {
      const s = splitRef(x);
      if (s.id !== id) return x;
      if (s.sub === "start") return nid1 ? `${nid1}.start` : null;
      if (s.sub === "end") return nid2 ? `${nid2}.end` : null;
      if (s.sub === "center") return `${(nid1 ?? nid2)!}.center`;
      return null;
    });
    if (mapped.every((x) => x !== null)) keep.push({ ...k, refs: mapped as string[] });
  }
  if (nid1 && nid2) keep.push({ kind: "concentric", refs: [nid1, nid2] }, { kind: "equal", refs: [nid1, nid2] });
  return { ...base, entities: [...base.entities, ...parts], constraints: [...base.constraints, ...keep] };
}

// ── Equidistancia ─────────────────────────────────────────────────────────────────

/** Un tramo de una cadena y el sentido en que se recorre (`fwd`: de `a` a `b`). */
interface ChainItem {
  e: SkEntity;
  fwd: boolean;
}

const JOIN_TOL = 1e-6;

function chainStart(it: ChainItem): P2 {
  return it.fwd ? it.e.a! : it.e.b!;
}

function chainEnd(it: ChainItem): P2 {
  return it.fwd ? it.e.b! : it.e.a!;
}

/** Agrupa rectas y arcos en cadenas por extremos comunes, con un sentido de recorrido coherente. */
function chainsOf(src: readonly SkEntity[]): ChainItem[][] {
  const left = src.filter((e) => e.kind === "line" || e.kind === "arc");
  const chains: ChainItem[][] = [];
  while (left.length) {
    const chain: ChainItem[] = [{ e: left.shift()!, fwd: true }];
    for (let grew = true; grew; ) {
      grew = false;
      const tail = chainEnd(chain[chain.length - 1]);
      const head = chainStart(chain[0]);
      for (let i = 0; i < left.length; i++) {
        const e = left[i];
        if (dist(e.a!, tail) < JOIN_TOL) chain.push({ e, fwd: true });
        else if (dist(e.b!, tail) < JOIN_TOL) chain.push({ e, fwd: false });
        else if (dist(e.b!, head) < JOIN_TOL) chain.unshift({ e, fwd: true });
        else if (dist(e.a!, head) < JOIN_TOL) chain.unshift({ e, fwd: false });
        else continue;
        left.splice(i, 1);
        grew = true;
        break;
      }
    }
    chains.push(chain);
  }
  return chains;
}

/** +1 si `q` queda a la izquierda del tramo según su recorrido; −1 si queda a la derecha. */
function sideOf(it: ChainItem, q: P2): 1 | -1 {
  const e = it.e;
  // Recta: producto vectorial con a→b. Arco (antihorario de a a b): dentro del radio = izquierda.
  const s = e.kind === "line" ? cross(sub(e.b!, e.a!), sub(q, e.a!)) : arcRadius(e) - dist(q, e.c!);
  const own = s >= 0 ? 1 : -1;
  return it.fwd ? own : own === 1 ? -1 : 1;
}

/** Copia de un tramo a distancia `s` (positiva = izquierda del recorrido); null si el arco se anula. */
function offsetItem(it: ChainItem, s: number): SkEntity | null {
  const e = it.e;
  const k = it.fwd ? s : -s; // con signo respecto al sentido propio a→b de la entidad
  if (e.kind === "line") {
    const u = unitOf(sub(e.b!, e.a!));
    const n: P2 = [-u[1] * k, u[0] * k];
    return { id: "", kind: "line", a: add(e.a!, n), b: add(e.b!, n) };
  }
  const r0 = arcRadius(e);
  const r = r0 - k; // la izquierda de un arco antihorario mira a su centro
  if (!(r > EPS)) return null;
  const f = r / r0;
  return { id: "", kind: "arc", c: e.c!, a: add(e.c!, scale(sub(e.a!, e.c!), f)), b: add(e.c!, scale(sub(e.b!, e.c!), f)) };
}

/** Cortes de las curvas portadoras (recta infinita, circunferencia completa) de dos copias. */
function carrierHits(a: SkEntity, b: SkEntity): P2[] {
  if (a.kind === "line" && b.kind === "line") {
    const p = lineLine(a.a!, a.b!, b.a!, b.b!);
    return p ? [p] : [];
  }
  if (a.kind === "line") return lineCircle(a.a!, a.b!, b.c!, arcRadius(b));
  if (b.kind === "line") return lineCircle(b.a!, b.b!, a.c!, arcRadius(a));
  return circleCircle(a.c!, arcRadius(a), b.c!, arcRadius(b));
}

/**
 * Copia equidistante de las entidades `ids` a distancia `d`.
 *
 * Las rectas y los arcos que comparten extremos forman una CADENA y se desplazan todos hacia el
 * MISMO lado del recorrido (antes cada arco iba hacia «radio mayor», y en una curva en S un tramo
 * salía por un lado y el siguiente por el contrario). El lado lo da `toward` —un punto del plano,
 * normalmente el cursor: la copia sale hacia donde está respecto al tramo más cercano—; sin
 * `toward` manda el signo de `d` (positivo = izquierda del recorrido; en un círculo, radio mayor).
 *
 * Los tramos contiguos se recortan o prolongan hasta su corte y quedan coincidentes; si las copias
 * no se cortan, se dejan sueltas en vez de forzar una unión imposible. Cada copia lleva paralela
 * (recta) o concéntrica (arco, círculo) con su original.
 */
export function offset(m: SketchModel, ids: readonly string[], d: number, toward?: P2): Created {
  const all = ids.map((id) => entityById(m, id)).filter((e): e is SkEntity => !!e && e.kind !== "point" && e.kind !== "ellipse");
  const src = all.filter((e) => e.kind !== "spline");
  const splines = all.filter((e) => e.kind === "spline" && (e.pts?.length ?? 0) >= 2);
  if (!all.length || Math.abs(d) < EPS) return { model: m, ids: [] };
  const taken = new Set<string>();
  const out: SkEntity[] = [];
  const cs: SkConstraint[] = [];
  let dimPair: [SkEntity, SkEntity] | null = null;
  const fresh = (kind: string): string => {
    const id = newId(m, kind === "line" ? "l" : kind === "arc" ? "a" : kind === "spline" ? "s" : "c", taken);
    taken.add(id);
    return id;
  };

  for (const chain of chainsOf(src)) {
    let s = d;
    if (toward) {
      let best = chain[0];
      let bd = Infinity;
      for (const it of chain) {
        const dd = nearestOnEntity(it.e, toward).d;
        if (dd < bd) {
          bd = dd;
          best = it;
        }
      }
      s = Math.abs(d) * sideOf(best, toward);
    }
    const made = chain.map((it): { it: ChainItem; n: SkEntity } | null => {
      const n = offsetItem(it, s);
      if (!n) return null;
      n.id = fresh(n.kind);
      out.push(n);
      cs.push({ kind: n.kind === "line" ? "parallel" : "concentric", refs: [it.e.id, n.id] });
      if (!dimPair && n.kind === "line") dimPair = [it.e, n];
      return { it, n };
    });
    const join = (A: { it: ChainItem; n: SkEntity } | null, B: { it: ChainItem; n: SkEntity } | null): void => {
      if (!A || !B) return;
      const pa = chainEnd({ e: A.n, fwd: A.it.fwd });
      const pb = chainStart({ e: B.n, fwd: B.it.fwd });
      let p: P2 | null = dist(pa, pb) < JOIN_TOL ? pa : null;
      if (!p) {
        const mid = scale(add(pa, pb), 0.5);
        let bd = Infinity;
        for (const h of carrierHits(A.n, B.n)) {
          const dd = dist(h, mid);
          if (dd < bd) {
            bd = dd;
            p = h;
          }
        }
      }
      if (!p) return;
      if (A.it.fwd) A.n.b = p;
      else A.n.a = p;
      if (B.it.fwd) B.n.a = p;
      else B.n.b = p;
      cs.push({ kind: "coincident", refs: [`${A.n.id}.${A.it.fwd ? "end" : "start"}`, `${B.n.id}.${B.it.fwd ? "start" : "end"}`] });
    };
    for (let i = 0; i + 1 < made.length; i++) join(made[i], made[i + 1]);
    // Cadena cerrada: el último tramo vuelve al primero.
    if (chain.length > 1 && dist(chainEnd(chain[chain.length - 1]), chainStart(chain[0])) < JOIN_TOL) join(made[made.length - 1], made[0]);
  }

  // Círculos: sin sentido de recorrido. `toward` fuera ⇒ mayor; dentro ⇒ menor.
  for (const e of src) {
    if (e.kind !== "circle") continue;
    const grow = toward ? (dist(toward, e.c!) >= e.r! ? Math.abs(d) : -Math.abs(d)) : d;
    const r = e.r! + grow;
    if (!(r > EPS)) continue;
    const n: SkEntity = { id: fresh("circle"), kind: "circle", c: e.c!, r };
    out.push(n);
    cs.push({ kind: "concentric", refs: [e.id, n.id] });
  }

  // Splines: copia por sus puntos (y los de mitad de vano) desplazados sobre la normal de la curva.
  for (const e of splines) {
    const pts = offsetSplinePoints(e.pts!, d, toward);
    if (pts) out.push({ id: fresh("spline"), kind: "spline", pts });
  }

  const res = withAdded(m, out, cs);
  const dp = dimPair as [SkEntity, SkEntity] | null;
  if (dp) res.model.dimensions.push({ kind: "distance", refs: [dp[0].id, dp[1].id], value: Math.abs(d) });
  return res;
}

/**
 * Puntos de una spline equidistante a `d` de la que pasa por `pts` (Catmull-Rom del cliente): se
 * muestrea la curva, se desplaza cada muestra sobre su normal y se interpola por las muestras que
 * caen en los puntos originales y en los octavos de cada vano (8(n − 1) + 1 puntos, menos si no caben
 * en los 500 de una spline). Lado: el de `toward` respecto
 * al punto más cercano de la curva; sin `toward`, `d` > 0 = izquierda del recorrido. Es una
 * APROXIMACIÓN (la equidistante de una spline no es una spline): su error frente a la equidistante
 * exacta lo mide `cadSketchTools.check.ts`. Si `|d|` supera el radio de curvatura la copia se pliega
 * (no se detecta). null si sale degenerada.
 */
/**
 * Tangente (sin normalizar) de una polilínea muestreada en su muestra `i`, con la diferencia para
 * PASO DESIGUAL: en las uniones de vanos de Catmull-Rom las muestras de cada lado no están igual de
 * separadas y la diferencia centrada simple daba la tangente con error de primer orden.
 */
export function curveTangent(smp: readonly P2[], i: number): P2 {
  if (i <= 0) return sub(smp[1], smp[0]);
  if (i >= smp.length - 1) return sub(smp[smp.length - 1], smp[smp.length - 2]);
  const u1 = sub(smp[i], smp[i - 1]);
  const u2 = sub(smp[i + 1], smp[i]);
  const h1 = len(u1) || 1;
  const h2 = len(u2) || 1;
  return add(scale(u1, h2 / h1), scale(u2, h1 / h2));
}

export function offsetSplinePoints(pts: readonly P2[], d: number, toward?: P2): P2[] | null {
  if (pts.length < 2) return null;
  const per = 48;
  const smp = pts.length === 2 ? [pts[0], pts[1]] : splineSamples([...pts], per);
  const normal = (i: number): P2 => {
    const u = unitOf(curveTangent(smp, i));
    return [-u[1], u[0]];
  };
  let s = d;
  if (toward) {
    let bi = 0;
    let bd = Infinity;
    smp.forEach((p, i) => {
      const dd = dist(p, toward);
      if (dd < bd) {
        bd = dd;
        bi = i;
      }
    });
    s = Math.abs(d) * (dot(normal(bi), sub(toward, smp[bi])) >= 0 ? 1 : -1);
  }
  const off = smp.map((p, i) => add(p, scale(normal(i), s)));
  if (pts.length === 2) return off;
  // Puntos por vano de la copia: 8 (con 2 el error era del 9,9 % de la distancia y con 4 del 2,5 %;
  // con 8, 0,73 %: cadSketchTools.check) mientras quepan en los 500 puntos de una spline.
  const perSpan = Math.max(1, Math.min(8, Math.floor(499 / (pts.length - 1))));
  const out: P2[] = [];
  for (let k = 0; k + 1 < pts.length; k++) for (let j = 0; j < perSpan; j++) out.push(off[k * per + Math.round((j * per) / perSpan)]);
  out.push(off[off.length - 1]);
  const clean = out.filter((p, i) => i === 0 || dist(p, out[i - 1]) > EPS);
  return clean.length >= 2 ? clean : null;
}

// ── Simetría ──────────────────────────────────────────────────────────────────────

function reflect(p: P2, a: P2, b: P2): P2 {
  const u = unitOf(sub(b, a));
  const v = sub(p, a);
  const proj = add(a, scale(u, dot(v, u)));
  return sub(scale(proj, 2), p);
}

/** Copia simétrica de `ids` respecto al eje `axis` (línea o eje del plano), con restricciones de simetría. */
export function mirror(m: SketchModel, ids: readonly string[], axis: string): Created {
  const ax = lineOf(m, axis);
  if (!ax) return { model: m, ids: [] };
  const [a, b] = ax;
  const taken = new Set<string>();
  const out: SkEntity[] = [];
  const cs: SkConstraint[] = [];
  const R = (p: P2) => reflect(p, a, b);
  for (const id of ids) {
    const e = entityById(m, id);
    if (!e || id === axis) continue;
    const nid = newId(m, e.kind === "line" ? "l" : e.kind === "arc" ? "a" : e.kind === "circle" ? "c" : e.kind === "spline" ? "s" : e.kind === "ellipse" ? "e" : "p", taken);
    taken.add(nid);
    let n: SkEntity;
    switch (e.kind) {
      case "point":
        n = { id: nid, kind: "point", p: R(e.p!) };
        cs.push({ kind: "symmetric", refs: [id, nid, axis] });
        break;
      case "line":
        n = { id: nid, kind: "line", a: R(e.a!), b: R(e.b!) };
        cs.push({ kind: "symmetric", refs: [`${id}.start`, `${nid}.start`, axis] }, { kind: "symmetric", refs: [`${id}.end`, `${nid}.end`, axis] });
        break;
      case "circle":
        n = { id: nid, kind: "circle", c: R(e.c!), r: e.r! };
        cs.push({ kind: "symmetric", refs: [`${id}.center`, `${nid}.center`, axis] }, { kind: "equal", refs: [id, nid] });
        break;
      case "arc":
        // La reflexión invierte el sentido: el inicio del reflejado es el reflejo del final.
        n = { id: nid, kind: "arc", c: R(e.c!), a: R(e.b!), b: R(e.a!) };
        cs.push(
          { kind: "symmetric", refs: [`${id}.center`, `${nid}.center`, axis] },
          { kind: "symmetric", refs: [`${id}.start`, `${nid}.end`, axis] },
          { kind: "symmetric", refs: [`${id}.end`, `${nid}.start`, axis] },
        );
        break;
      case "spline":
        n = { id: nid, kind: "spline", pts: (e.pts ?? []).map(R) };
        cs.push({ kind: "symmetric", refs: [`${id}.start`, `${nid}.start`, axis] }, { kind: "symmetric", refs: [`${id}.end`, `${nid}.end`, axis] });
        break;
      case "ellipse":
        // Centro y vértice mayor simétricos; el semieje menor, igual (`equal` entre elipses).
        n = { id: nid, kind: "ellipse", c: R(e.c!), a: R(e.a!), r: e.r! };
        cs.push({ kind: "symmetric", refs: [`${id}.center`, `${nid}.center`, axis] }, { kind: "symmetric", refs: [`${id}.start`, `${nid}.start`, axis] }, { kind: "equal", refs: [id, nid] });
        break;
    }
    if (e.construction) n.construction = true;
    out.push(n);
  }
  return withAdded(m, out, cs);
}

// ── Redondeo de boceto ────────────────────────────────────────────────────────────

/**
 * Redondea la esquina `corner` (punto con nombre donde se unen dos líneas) con radio `r`: acorta
 * las dos líneas, añade el arco tangente y la cota de radio. null si la esquina no es de dos líneas.
 */
export function filletCorner(m: SketchModel, corner: string, r: number): Created | null {
  const p = pointOf(m, corner);
  if (!p || !(r > EPS)) return null;
  const lines = m.entities.filter((e) => e.kind === "line" && !e.fixed && (dist(e.a!, p) < 1e-6 || dist(e.b!, p) < 1e-6));
  if (lines.length !== 2) return null;
  const [l1, l2] = lines;
  const far = (l: SkEntity): P2 => (dist(l.a!, p) < 1e-6 ? l.b! : l.a!);
  const u1 = unitOf(sub(far(l1), p));
  const u2 = unitOf(sub(far(l2), p));
  const cosT = dot(u1, u2);
  const theta = Math.acos(Math.max(-1, Math.min(1, cosT)));
  if (theta < 1e-3 || Math.PI - theta < 1e-3) return null;
  const t = r / Math.tan(theta / 2);
  if (t >= dist(p, far(l1)) || t >= dist(p, far(l2))) return null;
  const t1 = add(p, scale(u1, t));
  const t2 = add(p, scale(u2, t));
  const bis = unitOf(add(u1, u2));
  const c = add(p, scale(bis, r / Math.sin(theta / 2)));
  const ccw = cross(sub(t1, c), sub(t2, c)) > 0;
  const aid = newId(m, "a");
  const arc: SkEntity = ccw ? { id: aid, kind: "arc", c, a: t1, b: t2 } : { id: aid, kind: "arc", c, a: t2, b: t1 };
  const endOf = (l: SkEntity) => (dist(l.a!, p) < 1e-6 ? "start" : "end");
  const e1 = endOf(l1);
  const e2 = endOf(l2);
  const entities = m.entities.map((e) => {
    if (e.id === l1.id) return e1 === "start" ? { ...e, a: t1 } : { ...e, b: t1 };
    if (e.id === l2.id) return e2 === "start" ? { ...e, a: t2 } : { ...e, b: t2 };
    return e;
  });
  const cornerRefs = new Set([`${l1.id}.${e1}`, `${l2.id}.${e2}`]);
  // Las coincidencias de la esquina desaparecen; las demás restricciones de esos extremos también.
  const constraints = m.constraints.filter((k) => !k.refs.some((x) => cornerRefs.has(x)));
  const dimensions = m.dimensions.filter((k) => !k.refs.some((x) => cornerRefs.has(x)));
  const arcStartIsT1 = ccw;
  constraints.push(
    { kind: "coincident", refs: [`${l1.id}.${e1}`, `${aid}.${arcStartIsT1 ? "start" : "end"}`] },
    { kind: "coincident", refs: [`${l2.id}.${e2}`, `${aid}.${arcStartIsT1 ? "end" : "start"}`] },
    { kind: "tangent", refs: [l1.id, aid] },
    { kind: "tangent", refs: [l2.id, aid] },
  );
  dimensions.push({ kind: "radius", refs: [aid], value: r });
  return { model: { entities: [...entities, arc], constraints, dimensions }, ids: [aid] };
}

// ── Proyectar aristas del modelo ─────────────────────────────────────────────────

export interface ProjectedEdge {
  /** Polilínea de la arista ya llevada al plano del boceto (u, v). */
  points: P2[];
  /** `LINE`, `CIRCLE` u otra (de `mesh_edges.json`). */
  geom: string;
  /** Referencia de la arista (selector o huella), si se tradujo. */
  ref?: Record<string, unknown>;
}

/** Circunferencia que mejor pasa por los puntos (ajuste algebraico de Kåsa). */
export function fitCircle(pts: P2[]): { c: P2; r: number } | null {
  if (pts.length < 3) return null;
  let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0, sz = 0;
  for (const [x, y] of pts) {
    const z = x * x + y * y;
    sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; sxz += x * z; syz += y * z; sz += z;
  }
  const n = pts.length;
  const A = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]];
  const b = [sxz, syz, sz];
  const det = (M: number[][]) => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
  const D = det(A);
  if (Math.abs(D) < 1e-18) return null;
  const col = (k: number) => A.map((row, i) => row.map((v, j) => (j === k ? b[i] : v)));
  const [p, q, s] = [det(col(0)) / D, det(col(1)) / D, det(col(2)) / D];
  const c: P2 = [p / 2, q / 2];
  const r2 = s + c[0] ** 2 + c[1] ** 2;
  if (!(r2 > 0)) return null;
  const r = Math.sqrt(r2);
  const err = Math.max(...pts.map((pt) => Math.abs(dist(pt, c) - r)));
  return err <= 1e-3 * Math.max(r, 1) ? { c, r } : null;
}

/**
 * Entidades fijas a partir de aristas proyectadas: recta ⇒ línea; circunferencia completa ⇒
 * círculo; arco ⇒ arco; el resto ⇒ spline. No son de construcción (pueden cerrar un perfil) y
 * el solver no las mueve. Una arista que se proyecta en un punto (perpendicular al plano) se omite.
 */
export function projectEdges(m: SketchModel, edges: readonly ProjectedEdge[]): Created {
  const taken = new Set<string>();
  const out: SkEntity[] = [];
  for (const edge of edges) {
    const pts = edge.points.filter((p, i) => i === 0 || dist(p, edge.points[i - 1]) > 1e-9);
    if (pts.length < 2) continue;
    const span = Math.max(...pts.map((p) => dist(p, pts[0])));
    if (span < 1e-6) continue;
    const ref = edge.ref ? { ref: edge.ref } : {};
    const closed = dist(pts[0], pts[pts.length - 1]) < 1e-6 * Math.max(span, 1);
    const fit = pts.length >= 3 ? fitCircle(closed ? pts.slice(0, -1) : pts) : null;
    const nid = (pre: string) => {
      const id = newId(m, pre, taken);
      taken.add(id);
      return id;
    };
    const collinear = pts.every((p) => Math.abs(cross(unitOf(sub(pts[pts.length - 1], pts[0])), sub(p, pts[0]))) < 1e-6 * Math.max(span, 1));
    if (edge.geom === "LINE" || (collinear && !closed)) {
      out.push({ id: nid("l"), kind: "line", a: pts[0], b: pts[pts.length - 1], fixed: true, ...ref });
    } else if (fit && closed) {
      out.push({ id: nid("c"), kind: "circle", c: fit.c, r: fit.r, fixed: true, ...ref });
    } else if (fit) {
      const mid = pts[Math.floor(pts.length / 2)];
      const ccw = cross(sub(mid, pts[0]), sub(pts[pts.length - 1], pts[0])) > 0;
      const [a, b] = ccw ? [pts[0], pts[pts.length - 1]] : [pts[pts.length - 1], pts[0]];
      out.push({ id: nid("a"), kind: "arc", c: fit.c, a: add(fit.c, scale(unitOf(sub(a, fit.c)), fit.r)), b: add(fit.c, scale(unitOf(sub(b, fit.c)), fit.r)), fixed: true, ...ref });
    } else {
      const step = Math.max(1, Math.floor(pts.length / 12));
      const sample = pts.filter((_, i) => i % step === 0);
      if (dist(sample[sample.length - 1], pts[pts.length - 1]) > 1e-9) sample.push(pts[pts.length - 1]);
      out.push({ id: nid("s"), kind: "spline", pts: sample, fixed: true, ...ref });
    }
  }
  return withAdded(m, out, []);
}
