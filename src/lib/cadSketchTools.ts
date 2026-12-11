// cadSketchTools — herramientas de boceto que un usuario de SolidWorks o Fusion 360 echa en falta
// (BOCETO-EXTRA-RESUMEN): variantes de dibujo (rectángulo por centro y por tres puntos, polígono de
// N lados inscrito o circunscrito, arco por centro, arco tangente, elipse), edición (extender,
// partir, chaflán de esquina), patrones lineal y circular dentro del boceto y selección por recuadro.
//
// Módulo PURO (sin React ni DOM), como `cadSketchEdit.ts`: cada función devuelve un modelo NUEVO y
// no resuelve; el llamador lo pasa por `solveSketch`.

import { tangentArc, type Pt } from "./cadDraw";
import { constraintFor, hvConstraint, intersections, snapConstraints, type Created, type Snap } from "./cadSketchEdit";
import {
  add,
  angleOf,
  arcRadius,
  arcSweep,
  closestOnSegment,
  cross,
  dist,
  dot,
  entityById,
  entityPointRefs,
  entitySamples,
  len,
  lineCircle,
  MAX_CONSTRAINTS,
  MAX_DIMS,
  MAX_ENTITIES,
  nearestOnEntity,
  newId,
  pointOf,
  scale,
  sketchScale,
  splineSamples,
  splitRef,
  sub,
  type P2,
  type SkConstraint,
  type SkDimension,
  type SkEntity,
  type SketchModel,
} from "./cadSketchModel";

const EPS = 1e-9;
const TAU = 2 * Math.PI;

const unit = (v: P2): P2 => {
  const l = len(v);
  return l > 0 ? [v[0] / l, v[1] / l] : [0, 0];
};
const perp = (v: P2): P2 => [-v[1], v[0]];
const rot = (p: P2, c: P2, t: number): P2 => {
  const v = sub(p, c);
  return [c[0] + Math.cos(t) * v[0] - Math.sin(t) * v[1], c[1] + Math.sin(t) * v[0] + Math.cos(t) * v[1]];
};

/** Generador de ids nuevos que no se repiten entre sí. */
function ids(m: SketchModel): (prefix: string) => string {
  const taken = new Set<string>();
  return (prefix) => {
    const id = newId(m, prefix, taken);
    taken.add(id);
    return id;
  };
}

function withAdded(m: SketchModel, entities: SkEntity[], constraints: SkConstraint[], dimensions: SkDimension[] = []): Created {
  return {
    model: { entities: [...m.entities, ...entities], constraints: [...m.constraints, ...constraints], dimensions: [...m.dimensions, ...dimensions] },
    ids: entities.map((e) => e.id),
  };
}

const prefixOf = (k: SkEntity["kind"]): string => ({ point: "p", line: "l", circle: "c", arc: "a", spline: "s", ellipse: "e" })[k];

/** Cuatro rectas cerradas (esquinas en orden) con sus coincidencias; ids y entidades. */
function quad(corners: P2[], construction: boolean | undefined, nid: (p: string) => string): { lines: string[]; ents: SkEntity[]; cs: SkConstraint[] } {
  const lines = [0, 1, 2, 3].map(() => nid("l"));
  const ents: SkEntity[] = lines.map((id, i) => ({ id, kind: "line", a: corners[i], b: corners[(i + 1) % 4], ...(construction ? { construction: true } : {}) }));
  const cs: SkConstraint[] = lines.map((id, i) => ({ kind: "coincident", refs: [`${id}.end`, `${lines[(i + 1) % 4]}.start`] }));
  return { lines, ents, cs };
}

// ── Variantes de dibujo ───────────────────────────────────────────────────────────

/**
 * Rectángulo por centro y esquina: cuatro rectas horizontales y verticales, una diagonal de
 * construcción y un punto de construcción en su punto medio (el centro, que engancha con lo que
 * hubiera bajo el primer clic). `ids`: las cuatro rectas (abajo, derecha, arriba, izquierda), la
 * diagonal y el punto.
 */
export function addRectCenter(m: SketchModel, c: P2, corner: P2, o: { snapC?: Snap | null; construction?: boolean } = {}): Created {
  const w = Math.abs(corner[0] - c[0]);
  const h = Math.abs(corner[1] - c[1]);
  if (w < EPS || h < EPS) return { model: m, ids: [] };
  const nid = ids(m);
  const corners: P2[] = [[c[0] - w, c[1] - h], [c[0] + w, c[1] - h], [c[0] + w, c[1] + h], [c[0] - w, c[1] + h]];
  const q = quad(corners, o.construction, nid);
  const diag = nid("l");
  const pc = nid("p");
  q.ents.push({ id: diag, kind: "line", a: corners[0], b: corners[2], construction: true }, { id: pc, kind: "point", p: c, construction: true });
  q.cs.push(
    { kind: "horizontal", refs: [q.lines[0]] }, { kind: "vertical", refs: [q.lines[1]] }, { kind: "horizontal", refs: [q.lines[2]] }, { kind: "vertical", refs: [q.lines[3]] },
    { kind: "coincident", refs: [`${diag}.start`, `${q.lines[0]}.start`] },
    { kind: "coincident", refs: [`${diag}.end`, `${q.lines[2]}.start`] },
    { kind: "midpoint", refs: [pc, diag] },
    ...snapConstraints(o.snapC ?? null, pc),
  );
  return withAdded(m, q.ents, q.cs);
}

/**
 * Rectángulo por tres puntos: `p0`→`p1` es un lado (con su ángulo) y `p2` da el ancho. Lados
 * perpendiculares y paralelos (no horizontales/verticales), y la horizontal o vertical automática
 * del primer lado si está casi alineado.
 */
export function addRect3(m: SketchModel, p0: P2, p1: P2, p2: P2, o: { snapA?: Snap | null; snapB?: Snap | null; construction?: boolean } = {}): Created {
  const u = sub(p1, p0);
  if (len(u) < EPS) return { model: m, ids: [] };
  const n = perp(unit(u));
  const h = dot(sub(p2, p0), n);
  if (Math.abs(h) < EPS) return { model: m, ids: [] };
  const nid = ids(m);
  const corners: P2[] = [p0, p1, add(p1, scale(n, h)), add(p0, scale(n, h))];
  const q = quad(corners, o.construction, nid);
  const [l1, l2, l3, l4] = q.lines;
  q.cs.push(
    { kind: "perpendicular", refs: [l1, l2] }, { kind: "parallel", refs: [l1, l3] }, { kind: "parallel", refs: [l2, l4] },
    ...hvConstraint(l1, p0, p1),
    ...snapConstraints(o.snapA ?? null, `${l1}.start`),
    ...snapConstraints(o.snapB ?? null, `${l1}.end`),
  );
  return withAdded(m, q.ents, q.cs);
}

/** Lados del polígono regular: de 3 a este tope. */
export const POLYGON_MAX_SIDES = 64;

/**
 * Polígono regular de `n` lados alrededor de `c`. Inscrito: `v` es un vértice y los vértices van
 * sobre la circunferencia de construcción. Circunscrito: `v` es el punto medio de un lado y cada
 * lado es tangente a la circunferencia. Lados iguales y cerrados; el último id es la circunferencia
 * a la que se acota el radio (la de los vértices, o la interior si es circunscrito).
 */
export function addPolygonN(m: SketchModel, c: P2, v: P2, n: number, o: { inscribed?: boolean; snapC?: Snap | null; construction?: boolean } = {}): Created {
  const rr = dist(c, v);
  if (!(rr > EPS) || !Number.isInteger(n) || n < 3 || n > POLYGON_MAX_SIDES) return { model: m, ids: [] };
  const inscribed = o.inscribed !== false;
  const t0 = Math.atan2(v[1] - c[1], v[0] - c[0]);
  const R = inscribed ? rr : rr / Math.cos(Math.PI / n);
  const off = inscribed ? 0 : -Math.PI / n;
  const pts: P2[] = Array.from({ length: n }, (_, k) => [c[0] + R * Math.cos(t0 + off + (TAU * k) / n), c[1] + R * Math.sin(t0 + off + (TAU * k) / n)]);
  const nid = ids(m);
  const lines = pts.map(() => nid("l"));
  const ents: SkEntity[] = lines.map((id, i) => ({ id, kind: "line", a: pts[i], b: pts[(i + 1) % n], ...(o.construction ? { construction: true } : {}) }));
  // Vértices sobre una circunferencia de construcción y lados iguales: polígono regular (un polígono
  // equilátero con lados tangentes a una circunferencia NO lo es para n par: un rombo lo cumple).
  // Circunscrito: esa circunferencia es la exterior, concéntrica con la interior (la que se acota) y
  // con un lado tangente a ésta. La circunferencia acotable es siempre la última entidad.
  const outer = inscribed ? null : nid("c");
  const cid = nid("c");
  if (outer) ents.push({ id: outer, kind: "circle", c, r: R, construction: true });
  ents.push({ id: cid, kind: "circle", c, r: rr, construction: true });
  const ring = outer ?? cid;
  const cs: SkConstraint[] = lines.map((id, i) => ({ kind: "coincident", refs: [`${id}.end`, `${lines[(i + 1) % n]}.start`] }));
  lines.forEach((id, i) => {
    cs.push({ kind: "coincident", refs: [`${id}.start`, ring] });
    if (i > 0) cs.push({ kind: "equal", refs: [lines[0], id] });
  });
  if (outer) cs.push({ kind: "concentric", refs: [outer, cid] }, { kind: "tangent", refs: [lines[0], cid] });
  cs.push(...snapConstraints(o.snapC ?? null, `${cid}.center`));
  return withAdded(m, ents, cs);
}

/** Punto final del arco por centro: `start` girado `sweep` radianes (positivo = antihorario). */
export function arcCenterEnd(c: P2, start: P2, sweep: number): P2 {
  return rot(start, c, sweep);
}

/**
 * Arco por centro: centro `c`, inicio `start` (da el radio) y barrido con signo `sweep` (radianes;
 * positivo = antihorario, como lo recorre el cursor). La entidad sigue la convención del boceto
 * (antihoraria de `a` a `b`): en un barrido horario los extremos se intercambian. `endRef` es el
 * extremo donde acabó el cursor.
 */
export function addArcCenter(m: SketchModel, c: P2, start: P2, sweep: number, o: { snapC?: Snap | null; snapA?: Snap | null; construction?: boolean } = {}): Created & { endRef?: string } {
  const r = dist(c, start);
  if (!(r > EPS) || !(Math.abs(sweep) > 1e-6) || Math.abs(sweep) >= TAU - 1e-6) return { model: m, ids: [] };
  const end = arcCenterEnd(c, start, sweep);
  const id = newId(m, "a");
  const ccw = sweep > 0;
  const e: SkEntity = ccw ? { id, kind: "arc", c, a: start, b: end } : { id, kind: "arc", c, a: end, b: start };
  if (o.construction) e.construction = true;
  const startRef = ccw ? `${id}.start` : `${id}.end`;
  const cs = [...snapConstraints(o.snapC ?? null, `${id}.center`), ...snapConstraints(o.snapA ?? null, startRef)];
  return { ...withAdded(m, [e], cs), endRef: ccw ? `${id}.end` : `${id}.start` };
}

/**
 * Dirección con la que SALE la geometría por el extremo `ref` (`l1.end`, `a2.start`, `s1.end`…):
 * hacia fuera de la recta, siguiendo la tangente del arco o de la spline. null si no es un extremo.
 */
export function tangentOut(m: SketchModel, ref: string): P2 | null {
  const { id, sub: s } = splitRef(ref);
  const e = entityById(m, id);
  if (!e || (s !== "start" && s !== "end")) return null;
  if (e.kind === "line") return unit(s === "end" ? sub(e.b!, e.a!) : sub(e.a!, e.b!));
  if (e.kind === "arc") {
    // Antihorario de a a b: en b sigue antihorario; en a sale en sentido horario.
    return unit(s === "end" ? perp(sub(e.b!, e.c!)) : scale(perp(sub(e.a!, e.c!)), -1));
  }
  if (e.kind === "spline" && (e.pts?.length ?? 0) >= 2) {
    const p = e.pts!;
    return unit(s === "end" ? sub(p[p.length - 1], p[p.length - 2]) : sub(p[0], p[1]));
  }
  return null;
}

/**
 * Arco tangente que empieza en el extremo `fromRef` y acaba en `to`: coincide con ese extremo y es
 * tangente a la recta o al arco de la que sale (con una spline sólo coincide: no hay restricción de
 * tangencia con splines). `endRef` es su extremo libre, para encadenar otro.
 */
export function addTangentArc(m: SketchModel, fromRef: string, to: P2, o: { snapB?: Snap | null; construction?: boolean } = {}): Created & { endRef?: string } {
  const p = pointOf(m, fromRef);
  const tin = tangentOut(m, fromRef);
  if (!p || !tin || dist(p, to) < EPS) return { model: m, ids: [] };
  const arc = tangentArc(p as Pt, tin as Pt, to as Pt);
  if (!arc) return { model: m, ids: [] };
  const id = newId(m, "a");
  const c: P2 = [arc.center[0], arc.center[1]];
  const e: SkEntity = arc.ccw ? { id, kind: "arc", c, a: p, b: to } : { id, kind: "arc", c, a: to, b: p };
  if (o.construction) e.construction = true;
  const startRef = arc.ccw ? `${id}.start` : `${id}.end`;
  const endRef = arc.ccw ? `${id}.end` : `${id}.start`;
  const base = withAdded(m, [e], [{ kind: "coincident", refs: [fromRef, startRef] }, ...snapConstraints(o.snapB ?? null, endRef)]);
  const from = entityById(m, splitRef(fromRef).id)!;
  if (from.kind === "line" || from.kind === "arc") {
    const t = constraintFor(base.model, "tangent", [from.id, id]);
    if (t) base.model.constraints.push(t);
  }
  return { ...base, endRef };
}

/** Elipse por centro, vértice del semieje mayor y semieje menor (recortado a ≤ el mayor). */
export function addEllipse(m: SketchModel, c: P2, vertex: P2, minor: number, o: { snapC?: Snap | null; construction?: boolean } = {}): Created {
  const major = dist(c, vertex);
  if (!(major > EPS) || !(minor > EPS)) return { model: m, ids: [] };
  const id = newId(m, "e");
  const e: SkEntity = { id, kind: "ellipse", c, a: vertex, r: Math.min(minor, major), ...(o.construction ? { construction: true } : {}) };
  return withAdded(m, [e], snapConstraints(o.snapC ?? null, `${id}.center`));
}

/** Semieje menor que da el cursor `q`: su distancia a la recta del semieje mayor. */
export function ellipseMinorFrom(c: P2, vertex: P2, q: P2): number {
  const u = unit(sub(vertex, c));
  return Math.abs(cross(u, sub(q, c)));
}

// ── Extender, partir, chaflán ────────────────────────────────────────────────────

/** Cortes de la portadora `virt` (recta larga o circunferencia completa) con la entidad `o`. */
function carrierCuts(virt: SkEntity, o: SkEntity): P2[] {
  if (o.kind === "line" || o.kind === "arc" || o.kind === "circle") return intersections(virt, o);
  if (o.kind === "point") return [];
  // Spline o elipse: contra su polilínea muestreada.
  const smp = entitySamples(o);
  const out: P2[] = [];
  for (let i = 0; i + 1 < smp.length; i++) {
    const a = smp[i];
    const b = smp[i + 1];
    if (virt.kind === "line") {
      const d1 = sub(virt.b!, virt.a!);
      const d2 = sub(b, a);
      const den = cross(d1, d2);
      if (Math.abs(den) < 1e-15) continue;
      const t = cross(sub(a, virt.a!), d2) / den;
      const s = cross(sub(a, virt.a!), d1) / den;
      if (t >= 0 && t <= 1 && s >= -1e-12 && s <= 1 + 1e-12) out.push(add(virt.a!, scale(d1, t)));
    } else {
      for (const p of lineCircle(a, b, virt.c!, virt.r!)) {
        const d = sub(b, a);
        const t = dot(sub(p, a), d) / (dot(d, d) || 1);
        if (t >= -1e-12 && t <= 1 + 1e-12) out.push(p);
      }
    }
  }
  return out;
}

/** Restricciones y cotas sin las que nombran alguno de `refs`. */
function dropRefs(m: SketchModel, refs: ReadonlySet<string>): Pick<SketchModel, "constraints" | "dimensions"> {
  return {
    constraints: m.constraints.filter((k) => !k.refs.some((r) => refs.has(r))),
    dimensions: m.dimensions.filter((k) => !k.refs.some((r) => refs.has(r))),
  };
}

/**
 * Extiende la recta o el arco `id` por el extremo más cercano a `q` hasta la primera curva que
 * encuentra su portadora (recta prolongada, o la circunferencia del arco en su sentido). El extremo
 * movido pierde las restricciones y cotas que lo nombraban (describían su posición anterior) y queda
 * sobre la curva frontera (punto sobre recta o circunferencia; sobre una spline o una elipse no hay
 * restricción). null si no hay nada que alcanzar o la entidad no se extiende (splines, círculos,
 * elipses, geometría fija).
 */
export function extendEntity(m: SketchModel, id: string, q: P2): { model: SketchModel; boundary: string; ref: string } | null {
  const e = entityById(m, id);
  if (!e || e.fixed || (e.kind !== "line" && e.kind !== "arc")) return null;
  const others = m.entities.filter((o) => o.id !== id && o.kind !== "point");
  const span = 1e3 * sketchScale(m);
  const tol = 1e-7 * sketchScale(m);
  const useEnd = dist(q, e.b!) <= dist(q, e.a!);
  const ref = `${id}.${useEnd ? "end" : "start"}`;
  let best: { p: P2; key: number; boundary: string } | null = null;
  if (e.kind === "line") {
    const from = useEnd ? e.b! : e.a!;
    const dir = unit(useEnd ? sub(e.b!, e.a!) : sub(e.a!, e.b!));
    const virt: SkEntity = { id: "_", kind: "line", a: from, b: add(from, scale(dir, span)) };
    for (const o of others)
      for (const p of carrierCuts(virt, o)) {
        const k = dot(sub(p, from), dir);
        if (k > tol && (!best || k < best.key)) best = { p, key: k, boundary: o.id };
      }
  } else {
    const c = e.c!;
    const r = arcRadius(e);
    const sw = arcSweep(e);
    const virt: SkEntity = { id: "_", kind: "circle", c, r };
    for (const o of others)
      for (const p of carrierCuts(virt, o)) {
        // Ángulo recorrido desde el extremo hacia fuera (antihorario en b, horario en a).
        let d = useEnd ? angleOf(c, p) - angleOf(c, e.b!) : angleOf(c, e.a!) - angleOf(c, p);
        while (d < 0) d += TAU;
        while (d >= TAU) d -= TAU;
        if (d * r > tol && d < TAU - sw - 1e-9 && (!best || d < best.key)) best = { p, key: d, boundary: o.id };
      }
  }
  if (!best) return null;
  const hit = best;
  const kept = dropRefs(m, new Set([ref]));
  const entities = m.entities.map((x) => (x.id !== id ? x : useEnd ? { ...x, b: hit.p } : { ...x, a: hit.p }));
  const bnd = entityById(m, hit.boundary)!;
  if (bnd.kind === "line" || bnd.kind === "circle" || bnd.kind === "arc") kept.constraints.push({ kind: "coincident", refs: [ref, hit.boundary] });
  return { model: { entities, ...kept }, boundary: hit.boundary, ref };
}

/**
 * Parte la recta, el arco o la spline `id` por el punto de la curva más cercano a `p`. La primera
 * parte conserva el id (y lo que nombraba su inicio y la entidad entera); la segunda es nueva y se
 * queda con lo que nombraba el final. Quedan coincidentes, y colineales (rectas) o concéntricas e
 * iguales (arcos): una cota de la longitud total (`id.start`–`id.end`) pasa a medir de la primera a
 * la segunda y sigue valiendo. Se descartan `equal` y `midpoint` sobre la recta entera (ya no
 * describen ninguna de las dos mitades). null en círculos, elipses, geometría fija o en un extremo.
 */
export function splitEntity(m: SketchModel, id: string, p: P2): Created | null {
  const e = entityById(m, id);
  if (!e || e.fixed || (e.kind !== "line" && e.kind !== "arc" && e.kind !== "spline")) return null;
  const tol = 1e-6 * Math.max(1, sketchScale(m));
  let first: SkEntity;
  let second: SkEntity;
  const nid = newId(m, prefixOf(e.kind));
  const { curve: _curve, ...plain } = e; // partida, una curva insertada deja de ser reeditable
  void _curve;
  if (e.kind === "line") {
    const at = closestOnSegment(e.a!, e.b!, p);
    if (dist(at, e.a!) < tol || dist(at, e.b!) < tol) return null;
    first = { ...plain, b: at };
    second = { ...plain, id: nid, a: at };
  } else if (e.kind === "arc") {
    const c = e.c!;
    const r = arcRadius(e);
    let d = angleOf(c, p) - angleOf(c, e.a!);
    while (d < 0) d += TAU;
    if (d * r < tol || (arcSweep(e) - d) * r < tol || d > arcSweep(e)) return null;
    const at: P2 = [c[0] + r * Math.cos(angleOf(c, e.a!) + d), c[1] + r * Math.sin(angleOf(c, e.a!) + d)];
    first = { ...plain, b: at };
    second = { ...plain, id: nid, a: at };
  } else {
    const pts = e.pts!;
    // Vano más cercano (por las muestras del cliente) y punto de la curva.
    const per = 12;
    const smp = pts.length >= 3 ? splineSamples(pts, per) : [pts[0], pts[1]];
    let bi = 0;
    let bp: P2 = smp[0];
    let bd = Infinity;
    for (let i = 0; i + 1 < smp.length; i++) {
      const q = closestOnSegment(smp[i], smp[i + 1], p);
      const dd = dist(q, p);
      if (dd < bd) {
        bd = dd;
        bp = q;
        bi = i;
      }
    }
    if (dist(bp, pts[0]) < tol || dist(bp, pts[pts.length - 1]) < tol) return null;
    const k = pts.length >= 3 ? Math.floor(bi / per) : 0; // vano: entre pts[k] y pts[k+1]
    const onK = dist(bp, pts[k]) < tol;
    const onK1 = dist(bp, pts[k + 1]) < tol;
    const a = onK ? pts.slice(0, k + 1) : onK1 ? pts.slice(0, k + 2) : [...pts.slice(0, k + 1), bp];
    const b = onK ? pts.slice(k) : onK1 ? pts.slice(k + 1) : [bp, ...pts.slice(k + 1)];
    if (a.length < 2 || b.length < 2) return null;
    first = { ...plain, pts: a };
    second = { ...plain, id: nid, pts: b };
  }
  const map = (r: string, whole: (r: string) => string | null): string | null => {
    const s = splitRef(r);
    if (s.id !== id) return r;
    if (s.sub === "start") return `${id}.start`;
    if (s.sub === "end") return `${nid}.end`;
    if (s.sub === "center") return `${id}.center`;
    return whole(r);
  };
  const constraints: SkConstraint[] = [];
  for (const k of m.constraints) {
    if (!k.refs.some((r) => splitRef(r).id === id)) {
      constraints.push(k);
      continue;
    }
    const wholeRefs = k.refs.filter((r) => r === id).length;
    if (wholeRefs && (k.kind === "equal" || k.kind === "midpoint")) continue;
    const refs = k.refs.map((r) => map(r, () => id));
    if (refs.every((r): r is string => r !== null)) constraints.push({ ...k, refs });
  }
  const dimensions: SkDimension[] = m.dimensions.map((d) => ({ ...d, refs: d.refs.map((r) => map(r, () => id) ?? r) }));
  constraints.push({ kind: "coincident", refs: [`${id}.end`, `${nid}.start`] });
  if (e.kind === "line") constraints.push({ kind: "collinear", refs: [id, nid] });
  if (e.kind === "arc") constraints.push({ kind: "concentric", refs: [id, nid] }, { kind: "equal", refs: [id, nid] });
  const entities: SkEntity[] = [];
  for (const x of m.entities) {
    if (x.id === id) entities.push(first, second);
    else entities.push(x);
  }
  return { model: { entities, constraints, dimensions }, ids: [id, nid] };
}

/**
 * Chaflán de la esquina `corner` (dos rectas que se unen ahí) a distancia `d` por cada lado: acorta
 * las dos rectas, añade la recta del chaflán y conserva el vértice como punto de CONSTRUCCIÓN sobre
 * las dos portadoras, con dos cotas de distancia (vértice–extremo de cada recta) que valen `d` y se
 * pueden editar o ligar. `ids`: la recta del chaflán y el punto del vértice. null si la esquina no
 * es de dos rectas o `d` no cabe.
 */
export function chamferCorner(m: SketchModel, corner: string, d: number): Created | null {
  const p = pointOf(m, corner);
  if (!p || !(d > EPS)) return null;
  const lines = m.entities.filter((e) => e.kind === "line" && !e.fixed && (dist(e.a!, p) < 1e-6 || dist(e.b!, p) < 1e-6));
  if (lines.length !== 2) return null;
  const [l1, l2] = lines;
  const far = (l: SkEntity): P2 => (dist(l.a!, p) < 1e-6 ? l.b! : l.a!);
  const u1 = unit(sub(far(l1), p));
  const u2 = unit(sub(far(l2), p));
  if (Math.abs(cross(u1, u2)) < 1e-6) return null; // alineadas: no hay esquina
  if (d >= dist(p, far(l1)) - EPS || d >= dist(p, far(l2)) - EPS) return null;
  const t1 = add(p, scale(u1, d));
  const t2 = add(p, scale(u2, d));
  const endOf = (l: SkEntity) => (dist(l.a!, p) < 1e-6 ? "start" : "end");
  const e1 = endOf(l1);
  const e2 = endOf(l2);
  const nid = ids(m);
  const lc = nid("l");
  const pk = nid("p");
  const kept = dropRefs(m, new Set([`${l1.id}.${e1}`, `${l2.id}.${e2}`]));
  const entities = m.entities.map((e) => {
    if (e.id === l1.id) return e1 === "start" ? { ...e, a: t1 } : { ...e, b: t1 };
    if (e.id === l2.id) return e2 === "start" ? { ...e, a: t2 } : { ...e, b: t2 };
    return e;
  });
  const construction = l1.construction && l2.construction ? { construction: true } : {};
  entities.push({ id: lc, kind: "line", a: t1, b: t2, ...construction }, { id: pk, kind: "point", p, construction: true });
  kept.constraints.push(
    { kind: "coincident", refs: [`${l1.id}.${e1}`, `${lc}.start`] },
    { kind: "coincident", refs: [`${l2.id}.${e2}`, `${lc}.end`] },
    { kind: "coincident", refs: [pk, l1.id] },
    { kind: "coincident", refs: [pk, l2.id] },
  );
  kept.dimensions.push({ kind: "distance", refs: [pk, `${l1.id}.${e1}`], value: d }, { kind: "distance", refs: [pk, `${l2.id}.${e2}`], value: d });
  return { model: { entities, ...kept }, ids: [lc, pk] };
}

// ── Patrones ──────────────────────────────────────────────────────────────────────

/**
 * Cómo quedan ligadas las copias de un patrón:
 * - `pattern`: cada punto con nombre de la copia (extremos, centros, puntos) sigue a su original con
 *   una restricción `pattern_linear`/`pattern_circular` (lo que se mueve o se acota en el original
 *   se repite en las copias; los círculos y elipses llevan además `equal`). Es la elegida.
 * - `internal`: copias que repiten las restricciones internas del original (sus cotas con nombre,
 *   como cotas que las siguen), sin ligarse a él: lo que el usuario pide con «N r». El banco de
 *   `cadSketchTools.check.ts` mide que arrastrar un patrón ligado grande cuesta decenas o cientos de ms.
 * - `none`: copias sueltas sin nada (la vista previa y el banco).
 */
export type PatternLink = "pattern" | "internal" | "none";

export interface PatternResult extends Created {
  /** Índice en `dimensions` de la cota del paso (patrón lineal) o null. */
  stepDim: number | null;
  /** Motivo si no se creó: tope de entidades o restricciones. */
  error?: "limit" | "empty";
}

function copyEntity(e: SkEntity, id: string, f: (p: P2) => P2): SkEntity {
  const n: SkEntity = { id, kind: e.kind };
  if (e.construction) n.construction = true;
  if (e.p) n.p = f(e.p);
  if (e.a) n.a = f(e.a);
  if (e.b) n.b = f(e.b);
  if (e.c) n.c = f(e.c);
  if (e.r !== undefined) n.r = e.r;
  if (e.pts) n.pts = e.pts.map(f);
  return n;
}

const PLANE = new Set(["origin", "axis_x", "axis_y"]);

/**
 * Horizontales y verticales de las rectas del grupo como relaciones entre ellas (para una copia
 * girada): la primera recta orientada es la referencia y cada otra queda paralela (misma
 * orientación) o perpendicular. Así un rectángulo girado sigue siendo rectángulo.
 */
function orientationAsRelations(m: SketchModel, inGroup: ReadonlySet<string>): SkConstraint[] {
  const oriented: Array<{ id: string; o: "h" | "v" }> = [];
  for (const c of m.constraints) {
    if ((c.kind !== "horizontal" && c.kind !== "vertical") || c.refs.length !== 1 || !inGroup.has(c.refs[0])) continue;
    if (!oriented.some((x) => x.id === c.refs[0])) oriented.push({ id: c.refs[0], o: c.kind === "horizontal" ? "h" : "v" });
  }
  const [ref, ...rest] = oriented;
  return ref ? rest.map((x) => ({ kind: x.o === ref.o ? "parallel" : "perpendicular", refs: [ref.id, x.id] })) : [];
}

function patternCore(
  m: SketchModel,
  src: readonly string[],
  count: number,
  transform: (k: number) => (p: P2) => P2,
  linkOf: (orig: string, copy: string, k: number) => SkConstraint,
  link: PatternLink,
  extra: { entities: SkEntity[]; constraints: SkConstraint[]; dimensions: SkDimension[] },
  rotates = false,
): PatternResult {
  const group = src.map((id) => entityById(m, id)).filter((e): e is SkEntity => !!e);
  if (!group.length || !Number.isInteger(count) || count < 2) return { model: m, ids: [], stepDim: null, error: "empty" };
  const nid = ids(m);
  const reserve = new Set(extra.entities.map((e) => e.id));
  const fresh = (pre: string): string => {
    for (;;) {
      const id = nid(pre);
      if (!reserve.has(id)) return id;
    }
  };
  const entities: SkEntity[] = [...extra.entities];
  const constraints: SkConstraint[] = [...extra.constraints];
  const dimensions: SkDimension[] = [...extra.dimensions];
  const inGroup = new Set(group.map((e) => e.id));
  for (let k = 1; k < count; k++) {
    const f = transform(k);
    const map = new Map<string, string>();
    for (const e of group) {
      const id = fresh(prefixOf(e.kind));
      map.set(e.id, id);
      entities.push(copyEntity(e, id, f));
    }
    const remap = (r: string): string => {
      const s = splitRef(r);
      const to = map.get(s.id);
      return to ? (s.sub ? `${to}.${s.sub}` : to) : r;
    };
    if (link === "pattern") {
      for (const e of group) {
        const cid = map.get(e.id)!;
        for (const ref of entityPointRefs(e)) constraints.push(linkOf(ref, remap(ref), k));
        if (e.kind === "circle" || e.kind === "ellipse") constraints.push({ kind: "equal", refs: [e.id, cid] });
      }
    } else if (link === "internal") {
      // Sólo lo que relaciona entidades del grupo entre sí: lo que nombra el origen o un eje (que
      // pegaría todas las copias al mismo sitio) no se copia, y en un giro tampoco lo que depende de
      // la orientación (horizontal, vertical, cotas horizontales, verticales o de ángulo al eje), que
      // se cambia por paralelas y perpendiculares entre las rectas copiadas.
      const internal = (refs: readonly string[]) => refs.every((r) => !PLANE.has(r) && inGroup.has(splitRef(r).id));
      for (const c of m.constraints) {
        if (c.kind === "fix" || c.kind === "pattern_linear" || c.kind === "pattern_circular" || !internal(c.refs)) continue;
        if (rotates && (c.kind === "horizontal" || c.kind === "vertical")) continue;
        constraints.push({ ...c, refs: c.refs.map(remap) });
      }
      if (rotates) constraints.push(...orientationAsRelations(m, inGroup).map((c) => ({ ...c, refs: c.refs.map(remap) })));
      for (const d of m.dimensions) {
        if (!internal(d.refs) || (rotates && (d.kind === "horizontal" || d.kind === "vertical" || d.kind === "angle_to_axis"))) continue;
        const { param, ...rest } = d;
        dimensions.push({ ...rest, refs: d.refs.map(remap), ...(param ? { link: param } : {}) });
      }
    }
  }
  if (m.entities.length + entities.length > MAX_ENTITIES || m.constraints.length + constraints.length > MAX_CONSTRAINTS || m.dimensions.length + dimensions.length > MAX_DIMS) {
    return { model: m, ids: [], stepDim: null, error: "limit" };
  }
  const stepDim = extra.dimensions.length ? m.dimensions.length : null;
  return { ...withAdded(m, entities, constraints, dimensions), stepDim };
}

/**
 * Patrón lineal de `src`: `count` instancias en total (el original y `count − 1` copias), cada una
 * desplazada el vector `from`→`to`. Con `link: "pattern"` (por defecto) crea una recta de
 * construcción con ese vector (el paso y su ángulo, como dos cotas editables que mueven todas las
 * copias; empieza en `from` si el clic enganchó algo y si no en el primer punto del original) y liga
 * cada punto de cada copia a su original con `pattern_linear`.
 */
export function patternLinear(m: SketchModel, src: readonly string[], from: P2, to: P2, count: number, o: { link?: PatternLink; snapA?: Snap | null; snapB?: Snap | null } = {}): PatternResult {
  const v = sub(to, from);
  if (len(v) < EPS) return { model: m, ids: [], stepDim: null, error: "empty" };
  const link = o.link ?? "pattern";
  const dir = link === "pattern" ? newId(m, "l") : null;
  // La recta de dirección lleva el paso (distancia) y su ángulo como cotas editables: con el ángulo
  // libre, arrastrar el original giraba la dirección (mínimo movimiento) en vez de llevar las copias.
  // Si el primer clic no enganchó nada, la recta empieza en el primer punto del original y lo sigue.
  const seed = src.map((id) => entityById(m, id)).find((e): e is SkEntity => !!e);
  const seedRef = !o.snapA?.ref && !o.snapA?.entity && seed ? entityPointRefs(seed)[0] : null;
  const start = seedRef ? pointOf(m, seedRef) ?? from : from;
  const extra = dir
    ? {
        entities: [{ id: dir, kind: "line" as const, a: start, b: add(start, v), construction: true }],
        constraints: seedRef
          ? [{ kind: "coincident" as const, refs: [`${dir}.start`, seedRef] }]
          : [...snapConstraints(o.snapA ?? null, `${dir}.start`), ...snapConstraints(o.snapB ?? null, `${dir}.end`)],
        dimensions: [
          { kind: "distance" as const, refs: [`${dir}.start`, `${dir}.end`], value: len(v) },
          { kind: "angle_to_axis" as const, refs: [dir], value: (((Math.atan2(v[1], v[0]) * 180) / Math.PI) % 180 + 180) % 180 },
        ],
      }
    : { entities: [], constraints: [], dimensions: [] };
  return patternCore(
    m,
    src.filter((id) => id !== dir),
    count,
    (k) => (p) => add(p, scale(v, k)),
    (orig, copy, k) => ({ kind: "pattern_linear", refs: [orig, copy, `${dir}.start`, `${dir}.end`], value: k }),
    link,
    extra,
  );
}

/**
 * Patrón circular de `src` alrededor de `center`: `count` instancias repartidas en `total` grados
 * (360 = vuelta completa, sin repetir la primera). Con `link: "pattern"` crea un punto de
 * construcción en el centro y liga cada punto de cada copia a su original con `pattern_circular`
 * (el giro va en la restricción: no se edita como cota).
 */
export function patternCircular(m: SketchModel, src: readonly string[], center: P2, count: number, o: { link?: PatternLink; snapC?: Snap | null; total?: number } = {}): PatternResult {
  const link = o.link ?? "pattern";
  const total = o.total ?? 360;
  if (!Number.isInteger(count) || count < 2 || !(Math.abs(total) > 0) || Math.abs(total) > 360) return { model: m, ids: [], stepDim: null, error: "empty" };
  const step = Math.abs(Math.abs(total) - 360) < 1e-9 ? total / count : total / (count - 1);
  const pc = link === "pattern" ? newId(m, "p") : null;
  const extra = pc
    ? { entities: [{ id: pc, kind: "point" as const, p: center, construction: true }], constraints: snapConstraints(o.snapC ?? null, pc), dimensions: [] }
    : { entities: [], constraints: [], dimensions: [] };
  return patternCore(
    m,
    src.filter((id) => id !== pc),
    count,
    (k) => (p) => rot(p, center, (k * step * Math.PI) / 180),
    (orig, copy, k) => ({ kind: "pattern_circular", refs: [orig, copy, pc!], value: k * step }),
    link,
    extra,
    true,
  );
}

// ── Selección por recuadro ────────────────────────────────────────────────────────

function insidePoly(p: P2, poly: readonly P2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function segsCross(a: P2, b: P2, c: P2, d: P2): boolean {
  const o = (p: P2, q: P2, r: P2) => Math.sign(cross(sub(q, p), sub(r, p)));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
}

/**
 * Entidades dentro del recuadro `poly` (las cuatro esquinas de la pantalla llevadas al plano: tras
 * orbitar no es un rectángulo alineado con u, v). `crossing` = false (de izquierda a derecha en
 * pantalla): sólo lo que queda ENTERO dentro; true (de derecha a izquierda): también lo que lo corta.
 */
export function boxSelect(m: SketchModel, poly: readonly P2[], crossing: boolean): string[] {
  if (poly.length < 3) return [];
  const out: string[] = [];
  for (const e of m.entities) {
    const smp = entitySamples(e);
    const ins = smp.map((p) => insidePoly(p, poly));
    let hit = ins.every(Boolean);
    if (!hit && crossing) {
      hit = ins.some(Boolean);
      for (let i = 0; !hit && i + 1 < smp.length; i++)
        for (let j = 0; !hit && j < poly.length; j++) hit = segsCross(smp[i], smp[i + 1], poly[j], poly[(j + 1) % poly.length]);
    }
    if (hit) out.push(e.id);
  }
  return out;
}

/** Punto de la entidad más cercano a `q` (para partir por donde está el cursor). */
export function pointOnEntity(m: SketchModel, id: string, q: P2): P2 | null {
  const e = entityById(m, id);
  return e ? nearestOnEntity(e, q).p : null;
}
