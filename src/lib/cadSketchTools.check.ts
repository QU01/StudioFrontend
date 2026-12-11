// Harness ejecutable de las herramientas de boceto de BOCETO-EXTRA (`cadSketchTools.ts` y lo que
// tocaron en `cadSketchModel.ts`, `cadSketchSolver.ts` y `cadSketchEdit.ts`): variantes de dibujo,
// elipse, colineal, extender, partir, chaflán, patrones, equidistancia de splines y selección por
// recuadro, más el banco de coste de los patrones. Sin framework: `node:assert/strict`. Lo compila y
// ejecuta `scripts/check-cad-sketch.sh`. Imprime `cad-sketch-tools: OK (N comprobaciones)` y el banco.

import assert from "node:assert/strict";
import { addCircle, addLine, addRect, addSpline, constraintFor, curveTangent, dimensionFor, mirror, offset, offsetSplinePoints, type Snap } from "./cadSketchEdit";
import {
  arcSweep,
  closestOnSegment,
  dist,
  ELLIPSE_SAMPLES,
  EMPTY_SKETCH,
  ellipsePoint,
  entitySamples,
  measureDimension,
  pointOf,
  sketchContours,
  sketchFromStep,
  sketchStepFields,
  splineSamples,
  type P2,
  type SketchModel,
} from "./cadSketchModel";
import { sketchFromContours } from "./cadSketchRebuild";
import { dragPoint, sketchStatus, solveSketch } from "./cadSketchSolver";
import {
  addArcCenter,
  addEllipse,
  addPolygonN,
  addRect3,
  addRectCenter,
  addTangentArc,
  boxSelect,
  chamferCorner,
  extendEntity,
  patternCircular,
  patternLinear,
  splitEntity,
  tangentOut,
  type PatternLink,
} from "./cadSketchTools";

let checks = 0;
// Medidas que se imprimen al final.
let ellipsePreviewError = 0;
let splineSplitDev = 0;
let splineOffsetErr = 0;
const ok = (cond: unknown, msg: string) => {
  checks++;
  assert.ok(cond, msg);
};
const close = (a: number, b: number, msg: string, tol = 1e-5) => ok(Math.abs(a - b) <= tol, `${msg}: ${a} ≠ ${b}`);
const ORIGIN: Snap = { p: [0, 0], kind: "origin", ref: "origin" };
const solved = (m: SketchModel, what: string): SketchModel => {
  const r = solveSketch(m);
  ok(r.status.ok, `${what}: el solver lo cumple (${JSON.stringify(r.status.conflicts)})`);
  return r.model;
};
const ent = (m: SketchModel, id: string) => m.entities.find((e) => e.id === id)!;
const withDims = (m: SketchModel, dims: SketchModel["dimensions"]): SketchModel => ({ ...m, dimensions: [...m.dimensions, ...dims] });
const lineLen = (m: SketchModel, id: string) => dist(ent(m, id).a!, ent(m, id).b!);

// ── 1. Rectángulo por centro ──────────────────────────────────────────────────────
{
  const rc = addRectCenter(EMPTY_SKETCH, [0, 0], [12, 7], { snapC: ORIGIN });
  ok(rc.ids.length === 6 && rc.model.entities.filter((e) => e.construction).length === 2, "rect. centro: 4 rectas + diagonal y punto de construcción");
  const [b, r] = rc.ids;
  const m = solved(withDims(rc.model, [
    { kind: "distance", refs: [`${b}.start`, `${b}.end`], value: 40 },
    { kind: "distance", refs: [`${r}.start`, `${r}.end`], value: 20 },
  ]), "rect. centro con ancho y alto");
  close(ent(m, b).a![0], -20, "rect. centro: esquina en −ancho/2");
  close(ent(m, b).a![1], -10, "rect. centro: esquina en −alto/2");
  ok(sketchStatus(m).dof === 0, `rect. centro en el origen con dos cotas: 0 GDL (da ${sketchStatus(m).dof})`);
  const cs = sketchContours(m);
  ok(cs.contours.length === 1 && cs.problems.length === 0, "rect. centro: un contorno sin problemas (lo de construcción no cuenta)");
}

// ── 2. Rectángulo por tres puntos ─────────────────────────────────────────────────
{
  const r3 = addRect3(EMPTY_SKETCH, [0, 0], [8, 6], [2, 12]);
  ok(r3.ids.length === 4, "rect. 3 puntos: 4 rectas");
  const [l1, l2] = r3.ids;
  ok(r3.model.constraints.some((c) => c.kind === "perpendicular") && !r3.model.constraints.some((c) => c.kind === "horizontal"), "rect. 3 puntos: perpendicular y paralelas, sin horizontal (lado inclinado)");
  close(lineLen(r3.model, l1), 10, "rect. 3 puntos: primer lado de p0 a p1");
  close(lineLen(r3.model, l2), Math.abs((-6 * 2 + 8 * 12) / 10), "rect. 3 puntos: ancho = distancia de p2 a la recta del primer lado");
  const m = solved(withDims(r3.model, [{ kind: "distance", refs: [`${l1}.start`, `${l1}.end`], value: 20 }]), "rect. 3 puntos alargado");
  const d1 = [ent(m, l1).b![0] - ent(m, l1).a![0], ent(m, l1).b![1] - ent(m, l1).a![1]];
  const d2 = [ent(m, l2).b![0] - ent(m, l2).a![0], ent(m, l2).b![1] - ent(m, l2).a![1]];
  close(d1[0] * d2[0] + d1[1] * d2[1], 0, "rect. 3 puntos: sigue siendo un rectángulo tras la cota", 1e-6);
  const h = addRect3(EMPTY_SKETCH, [0, 0], [10, 0.0001], [0, 5]);
  ok(h.model.constraints.some((c) => c.kind === "horizontal"), "rect. 3 puntos: primer lado casi horizontal ⇒ horizontal automática");
}

// ── 3. Polígono de N lados ────────────────────────────────────────────────────────
{
  for (const [n, inscribed] of [[5, true], [8, false], [3, true], [12, false]] as Array<[number, boolean]>) {
    const pg = addPolygonN(EMPTY_SKETCH, [0, 0], [10, 0], n, { inscribed, snapC: ORIGIN });
    ok(pg.ids.length === n + (inscribed ? 1 : 2), `polígono ${n}: ${n} lados y la(s) circunferencia(s) de construcción`);
    const cid = pg.ids[pg.ids.length - 1];
    const m = solved(withDims(pg.model, [{ kind: "radius", refs: [cid], value: 25 }]), `polígono ${n} ${inscribed ? "inscrito" : "circunscrito"} de radio 25`);
    const lines = pg.ids.slice(0, n).map((id) => ent(m, id));
    const rv = lines.map((l) => dist(l.a!, [0, 0]));
    const rm = lines.map((l) => dist([(l.a![0] + l.b![0]) / 2, (l.a![1] + l.b![1]) / 2], [0, 0]));
    const want = inscribed ? rv : rm;
    ok(want.every((x) => Math.abs(x - 25) < 1e-5), `polígono ${n}: ${inscribed ? "vértices" : "puntos medios de los lados"} a 25 del centro`);
    const lens = lines.map((l) => dist(l.a!, l.b!));
    ok(lens.every((x) => Math.abs(x - 2 * 25 * (inscribed ? Math.sin(Math.PI / n) : Math.tan(Math.PI / n))) < 1e-5), `polígono ${n}: regular (lados iguales)`);
    ok(sketchStatus(m).dof === 1, `polígono ${n} centrado y con radio: 1 GDL (el giro), da ${sketchStatus(m).dof}`);
  }
  ok(addPolygonN(EMPTY_SKETCH, [0, 0], [1, 0], 2).ids.length === 0 && addPolygonN(EMPTY_SKETCH, [0, 0], [1, 0], 65).ids.length === 0, "polígono: menos de 3 o más de 64 lados no se crea");
}

// ── 4. Arco por centro y arco tangente ────────────────────────────────────────────
{
  const big = addArcCenter(EMPTY_SKETCH, [0, 0], [10, 0], (3 * Math.PI) / 2);
  close(arcSweep(ent(big.model, big.ids[0])), (3 * Math.PI) / 2, "arco por centro: pasa de 180° si el cursor sigue girando");
  const cw = addArcCenter(EMPTY_SKETCH, [0, 0], [10, 0], -Math.PI / 2);
  const a = ent(cw.model, cw.ids[0]);
  ok(dist(a.b!, [10, 0]) < 1e-9 && dist(a.a!, [0, -10]) < 1e-9, "arco por centro horario: los extremos se intercambian (antihorario de a a b)");
  ok(cw.endRef === `${cw.ids[0]}.start`, "arco por centro horario: el extremo del cursor es `start`");
  ok(addArcCenter(EMPTY_SKETCH, [0, 0], [10, 0], 2 * Math.PI).ids.length === 0, "arco por centro: una vuelta entera no es un arco");

  const ln = addLine(EMPTY_SKETCH, [0, 0], [10, 0]);
  const l = ln.ids[0];
  ok(tangentOut(ln.model, `${l}.end`)![0] === 1 && tangentOut(ln.model, `${l}.start`)![0] === -1, "tangente de salida: hacia fuera de la recta en cada extremo");
  const ta = addTangentArc(ln.model, `${l}.end`, [20, 10]);
  ok(ta.ids.length === 1 && ta.model.constraints.some((c) => c.kind === "tangent"), "arco tangente: coincidente y tangente a la recta");
  const m = solved(ta.model, "arco tangente");
  const arc = ent(m, ta.ids[0]);
  close(arc.c![0], 10, "arco tangente: el centro está sobre la normal de la recta en su extremo", 1e-6);
  const ta2 = addTangentArc(m, ta.endRef!, [30, 0]);
  ok(ta2.ids.length === 1, "arco tangente encadenado desde el final del anterior");
  solved(ta2.model, "dos arcos tangentes encadenados");
  const sp = addSpline(EMPTY_SKETCH, [[0, 0], [5, 3], [10, 0]]);
  const ts = addTangentArc(sp.model, `${sp.ids[0]}.end`, [15, -5]);
  ok(ts.ids.length === 1 && !ts.model.constraints.some((c) => c.kind === "tangent"), "arco tangente desde una spline: coincide sin restricción de tangencia");
  ok(addTangentArc(ln.model, `${l}.end`, [20, 0]).ids.length === 0, "arco tangente: en la prolongación de la recta no hay arco");
}

// ── 5. Elipse ─────────────────────────────────────────────────────────────────────
{
  const el = addEllipse(EMPTY_SKETCH, [5, 5], [5 + 30 * Math.cos(0.5), 5 + 30 * Math.sin(0.5)], 12, { snapC: null });
  const e = el.ids[0];
  const cs = sketchContours(el.model);
  const c0 = cs.contours[0];
  ok(cs.problems.length === 0 && c0.kind === "ellipse", "elipse: un contorno `ellipse` cerrado");
  if (c0.kind === "ellipse") {
    close(c0.radius, 30, "elipse: semieje mayor en el contorno");
    close(c0.minor_radius, 12, "elipse: semieje menor en el contorno");
    close(c0.angle, (0.5 * 180) / Math.PI, "elipse: giro en grados", 1e-5);
  }
  const fields = sketchStepFields(el.model, cs.contours, 0);
  // La primera vez el vértice se guarda redondeado a 1e-6 mm (el giro del contorno puede moverse en
  // el sexto decimal); desde ahí, abrir y volver a guardar no cambia nada.
  const reopen = (f: Record<string, unknown>) => {
    const mm = sketchFromStep(JSON.parse(JSON.stringify({ ...f, step_id: "sk" })))!;
    return sketchStepFields(mm, sketchContours(mm).contours, 0);
  };
  const once = reopen(fields);
  ok(JSON.stringify(reopen(once)) === JSON.stringify(once), "elipse: el paso guardado vuelve igual al reabrirlo");
  const c1 = (once.contours as Array<{ angle: number }>)[0];
  ok(Math.abs(c1.angle - (0.5 * 180) / Math.PI) < 1e-4, "elipse: el giro guardado apenas se mueve al redondear");
  const rebuilt = sketchFromContours({ op: "sketch", contours: JSON.parse(JSON.stringify(cs.contours)) })!;
  ok(rebuilt.entities.length === 1 && rebuilt.entities[0].kind === "ellipse" && Math.abs(rebuilt.entities[0].r! - 12) < 1e-6, "elipse: se reconstruye desde el contorno (QUO)");
  // Cotas: primera vez el semieje mayor; con él puesto, el menor.
  const dMajor = dimensionFor(el.model, [e])!;
  ok(dMajor.kind === "distance" && dMajor.refs.join() === `${e}.center,${e}.start`, "elipse: la cota de la elipse es su semieje mayor…");
  const m1 = withDims(el.model, [{ ...dMajor, value: 40 }]);
  const dMinor = dimensionFor(m1, [e])!;
  ok(dMinor.kind === "radius" && Math.abs(measureDimension(m1, dMinor)! - 12) < 1e-9, "…y, con ella puesta, el semieje menor");
  const m2 = solved(withDims(m1, [{ ...dMinor, value: 8 }]), "elipse con sus dos semiejes");
  close(dist(ent(m2, e).a!, ent(m2, e).c!), 40, "elipse: el semieje mayor sigue a su cota");
  close(ent(m2, e).r!, 8, "elipse: el semieje menor sigue a su cota");
  const dragged = dragPoint(m2, `${e}.center`, [0, 0]).model;
  close(dist(ent(dragged, e).a!, [0, 0]), 40, "elipse: arrastrar el centro lleva el vértice con él");
  const mir = mirror(m2, [e], "axis_y");
  const mm = solved(mir.model, "simetría de una elipse");
  close(ent(mm, mir.ids[0]).r!, ent(mm, e).r!, "simetría de una elipse: mismo semieje menor");
  // Vista previa del cliente frente a la elipse exacta (polígono de ELLIPSE_SAMPLES).
  const ea = { c: [0, 0] as P2, a: [30, 0] as P2, r: 12 };
  const smp = entitySamples({ id: "x", kind: "ellipse", ...ea });
  let worst = 0;
  for (let i = 0; i + 1 < smp.length; i++) {
    const mid: P2 = [(smp[i][0] + smp[i + 1][0]) / 2, (smp[i][1] + smp[i + 1][1]) / 2];
    // Distancia a la elipse: búsqueda gruesa y refinado ternario del parámetro.
    const f = (tt: number) => dist(mid, ellipsePoint(ea, tt));
    let k0 = 0;
    for (let k = 1; k < 720; k++) if (f((2 * Math.PI * k) / 720) < f((2 * Math.PI * k0) / 720)) k0 = k;
    let lo = (2 * Math.PI * (k0 - 1)) / 720;
    let hi = (2 * Math.PI * (k0 + 1)) / 720;
    for (let it = 0; it < 60; it++) {
      const m1 = lo + (hi - lo) / 3;
      const m2 = hi - (hi - lo) / 3;
      if (f(m1) < f(m2)) hi = m2;
      else lo = m1;
    }
    worst = Math.max(worst, f((lo + hi) / 2));
  }
  ok(smp.length === ELLIPSE_SAMPLES + 1 && worst / 30 < 6e-4, `elipse: la vista previa se separa ${(worst / 30 * 100).toFixed(4)} % del semieje mayor (< 0,06 %)`);
  ellipsePreviewError = worst / 30;
  // Una cota que deja el semieje menor mayor que el mayor: problema que impide finalizar.
  const fixedMinor = { ...m2, dimensions: m2.dimensions.map((d) => (d.kind === "radius" ? { ...d, value: 50 } : d)) };
  const bad = solveSketch(fixedMinor).model;
  ok(sketchContours(bad).problems.some((p) => p.kind === "elipse") && !sketchContours(m2).problems.length, "elipse: semieje menor > mayor es un problema que impide finalizar");
}

// ── 6. Colineal y punto medio ─────────────────────────────────────────────────────
{
  const a = addLine(EMPTY_SKETCH, [0, 0], [10, 1]);
  const b = addLine(a.model, [15, 4], [25, 3]);
  const [l1, l2] = [a.ids[0], b.ids[0]];
  const c = constraintFor(b.model, "collinear", [l1, l2]);
  ok(c?.kind === "collinear", "colineal: dos rectas");
  ok(constraintFor(b.model, "collinear", ["axis_x", l1])!.refs[0] === "axis_x", "colineal: con un eje, el eje manda");
  ok(constraintFor(b.model, "collinear", ["axis_x", "axis_y"]) === null && constraintFor(b.model, "collinear", [l1]) === null, "colineal: no entre ejes ni con una sola recta");
  const before = sketchStatus(b.model).dof;
  const m = solved({ ...b.model, constraints: [...b.model.constraints, c!] }, "colineal");
  const L = ent(m, l1);
  const d: P2 = [L.b![0] - L.a![0], L.b![1] - L.a![1]];
  const off = (p: P2) => Math.abs(d[0] * (p[1] - L.a![1]) - d[1] * (p[0] - L.a![0])) / Math.hypot(d[0], d[1]);
  ok(off(ent(m, l2).a!) < 1e-6 && off(ent(m, l2).b!) < 1e-6, "colineal: los dos extremos de la segunda sobre la portadora de la primera");
  ok(sketchStatus(m).dof === before - 2, "colineal: quita 2 GDL");
  const p = { ...m, entities: [...m.entities, { id: "p1", kind: "point" as const, p: [3, 7] as P2 }] };
  const mp = solved({ ...p, constraints: [...p.constraints, constraintFor(p, "midpoint", ["p1", l1])!] }, "punto medio");
  close(dist(pointOf(mp, "p1")!, [(ent(mp, l1).a![0] + ent(mp, l1).b![0]) / 2, (ent(mp, l1).a![1] + ent(mp, l1).b![1]) / 2]), 0, "punto medio: el punto queda en el centro de la recta", 1e-6);
}

// ── 7. Extender ───────────────────────────────────────────────────────────────────
{
  const a = addLine(EMPTY_SKETCH, [0, 0], [5, 0]);
  const b = addLine(a.model, [10, -5], [10, 5]);
  const c = addCircle(b.model, [-20, 0], 4);
  const [l1] = a.ids;
  const ex = extendEntity(c.model, l1, [4.5, 0])!;
  ok(!!ex && ex.boundary === b.ids[0] && dist(ent(ex.model, l1).b!, [10, 0]) < 1e-9, "extender: el extremo cercano llega hasta la recta");
  ok(ex.model.constraints.some((k) => k.kind === "coincident" && k.refs.join() === `${l1}.end,${b.ids[0]}`), "extender: el extremo queda sobre la frontera");
  solved(ex.model, "línea extendida");
  const ex2 = extendEntity(c.model, l1, [0.5, 0])!;
  ok(dist(ent(ex2.model, l1).a!, [-16, 0]) < 1e-9 && ex2.boundary === c.ids[0], "extender: por el otro extremo, hasta el círculo");
  ok(extendEntity(a.model, l1, [5, 0]) === null, "extender: sin nada delante no se extiende");
  // Una cota de longitud que nombraba el extremo movido se va (describía la posición anterior).
  const withLen = withDims(c.model, [{ kind: "distance", refs: [`${l1}.start`, `${l1}.end`], value: 5 }]);
  ok(extendEntity(withLen, l1, [4.5, 0])!.model.dimensions.length === 0, "extender: se quitan las cotas del extremo movido");
  // Arco: hacia una recta, en su sentido.
  const ar = addArcCenter(EMPTY_SKETCH, [0, 0], [10, 0], Math.PI / 4);
  const wall = addLine(ar.model, [-20, 0], [20, 20]);
  const exa = extendEntity(wall.model, ar.ids[0], ent(ar.model, ar.ids[0]).b!);
  ok(!!exa && Math.abs(dist(ent(exa.model, ar.ids[0]).b!, [0, 0]) - 10) < 1e-9 && arcSweep(ent(exa.model, ar.ids[0])) > Math.PI / 4, "extender un arco: sigue su circunferencia hasta la recta");
  // Hasta una spline (por su polilínea).
  const sp = addSpline(a.model, [[12, -6], [13, 0], [12, 6]]);
  const exs = extendEntity(sp.model, l1, [4.9, 0])!;
  ok(!!exs && Math.abs(ent(exs.model, l1).b![0] - 13) < 0.1 && !exs.model.constraints.some((k) => k.refs.includes(sp.ids[0])), "extender hasta una spline: llega a su curva, sin restricción");
}

// ── 8. Partir ─────────────────────────────────────────────────────────────────────
{
  const a = addLine(EMPTY_SKETCH, [0, 0], [20, 0]);
  const l = a.ids[0];
  const base = solved(withDims({ ...a.model, constraints: [...a.model.constraints, { kind: "coincident", refs: [`${l}.start`, "origin"] }] }, [{ kind: "distance", refs: [`${l}.start`, `${l}.end`], value: 20 }]), "recta de 20");
  const dof0 = sketchStatus(base).dof;
  const sp = splitEntity(base, l, [6, 0.5])!;
  ok(!!sp && sp.ids.length === 2, "partir una recta: dos rectas");
  const [p1, p2] = sp.ids;
  ok(dist(ent(sp.model, p1).b!, [6, 0]) < 1e-9 && dist(ent(sp.model, p2).a!, [6, 0]) < 1e-9, "partir: por el punto de la recta más cercano al clic");
  ok(sp.model.constraints.some((k) => k.kind === "collinear") && sp.model.constraints.some((k) => k.kind === "coincident" && k.refs.join() === `${p1}.end,${p2}.start`), "partir: colineales y coincidentes");
  ok(sp.model.dimensions[0].refs.join() === `${p1}.start,${p2}.end`, "partir: la cota de longitud total pasa de la primera a la segunda");
  const m = solved(sp.model, "recta partida");
  close(dist(ent(m, p1).a!, ent(m, p2).b!), 20, "partir: la longitud total sigue en 20");
  ok(sketchStatus(m).dof === dof0 + 1, `partir: un GDL más (el punto de corte se desliza), ${dof0} → ${sketchStatus(m).dof}`);
  ok(splitEntity(base, l, [0, 0]) === null, "partir: en un extremo no se parte");
  const ci = addCircle(EMPTY_SKETCH, [0, 0], 5);
  ok(splitEntity(ci.model, ci.ids[0], [5, 0]) === null, "partir: un círculo no se parte (se recorta)");
  const ar = addArcCenter(EMPTY_SKETCH, [0, 0], [10, 0], Math.PI);
  const sa = splitEntity(ar.model, ar.ids[0], [0, 12])!;
  ok(!!sa && sa.model.constraints.some((k) => k.kind === "concentric") && sa.model.constraints.some((k) => k.kind === "equal"), "partir un arco: concéntricos e iguales");
  solved(sa.model, "arco partido");
  const spl = addSpline(EMPTY_SKETCH, [[0, 0], [10, 8], [20, 0], [30, -8], [40, 0]]);
  const ss = splitEntity(spl.model, spl.ids[0], [15, 6])!;
  ok(!!ss && ss.model.entities.length === 2, "partir una spline: dos splines");
  // Cuánto se aparta la forma partida de la original (Catmull-Rom con otras condiciones de extremo).
  const orig = splineSamples(spl.model.entities[0].pts!, 40);
  const parts = ss.model.entities.flatMap((e) => splineSamples(e.pts!, 40));
  let dev = 0;
  for (const p of parts) dev = Math.max(dev, Math.min(...orig.map((q) => dist(p, q))));
  ok(dev < 0.6, `partir una spline: la forma se aparta ${dev.toFixed(3)} mm (de 40 mm de largo)`);
  splineSplitDev = dev;
}

// ── 9. Chaflán ────────────────────────────────────────────────────────────────────
{
  const r = addRect(EMPTY_SKETCH, [0, 0], [30, 20]);
  const [l1] = r.ids;
  const ch = chamferCorner(r.model, `${l1}.end`, 5)!;
  ok(!!ch && ch.ids.length === 2, "chaflán: recta y punto del vértice");
  const pk = ch.ids[1];
  ok(ent(ch.model, pk).construction === true && dist(ent(ch.model, pk).p!, [30, 0]) < 1e-9, "chaflán: el vértice queda como punto de construcción");
  const m = solved(ch.model, "chaflán");
  ok(m.dimensions.length === 2 && m.dimensions.every((d) => Math.abs(d.value - 5) < 1e-9), "chaflán: dos cotas de retroceso de 5");
  const cs = sketchContours(m);
  ok(cs.contours.length === 1 && cs.problems.length === 0 && cs.contours[0].kind === "path" && cs.contours[0].segments.length === 5, "chaflán: el perfil sigue cerrado, con 5 tramos");
  const m8 = solved({ ...m, dimensions: m.dimensions.map((d) => ({ ...d, value: 8 })) }, "chaflán a 8");
  close(dist(ent(m8, ch.ids[0]).a!, ent(m8, ch.ids[0]).b!), 8 * Math.SQRT2, "chaflán: cambiar las cotas cambia el chaflán");
  ok(chamferCorner(r.model, `${l1}.end`, 40) === null, "chaflán: una distancia que no cabe no se aplica");
}

// ── 10. Patrones ──────────────────────────────────────────────────────────────────
{
  const c = addCircle(EMPTY_SKETCH, [0, 0], 3);
  const cid = c.ids[0];
  const pl = patternLinear(c.model, [cid], [0, 0], [10, 0], 4);
  ok(pl.ids.length === 4 && pl.stepDim !== null, "patrón lineal: 3 copias, la recta de dirección y la cota del paso");
  ok(pl.model.constraints.filter((k) => k.kind === "pattern_linear").length === 3 && pl.model.constraints.filter((k) => k.kind === "equal").length === 3, "patrón lineal: cada copia ligada (centro) e igual (radio)");
  let m = solved(withDims(pl.model, [{ kind: "radius", refs: [cid], value: 5 }]), "patrón lineal con el radio del original");
  const copies = pl.ids.filter((id) => ent(pl.model, id).kind === "circle");
  ok(copies.every((id) => Math.abs(ent(m, id).r! - 5) < 1e-6), "patrón lineal: el radio del original llega a las copias");
  m = solved({ ...m, dimensions: m.dimensions.map((d, i) => (i === pl.stepDim ? { ...d, value: 15 } : d)) }, "patrón lineal con otro paso");
  close(ent(m, copies[2]).c![0] - ent(m, cid).c![0], 45, "patrón lineal: la cota del paso mueve todas las copias", 1e-5);
  const dr = dragPoint(m, `${cid}.center`, [2, 3]).model;
  close(ent(dr, copies[0]).c![1], 3, "patrón lineal: arrastrar el original arrastra las copias", 1e-5);

  const r = addRect(EMPTY_SKETCH, [20, -2], [26, 2]);
  const pc = patternCircular(r.model, r.ids, [0, 0], 6, { snapC: ORIGIN });
  const lines = pc.model.entities.filter((e) => e.kind === "line" && !e.construction);
  ok(lines.length === 24, "patrón circular: 6 instancias de 4 rectas");
  const mc = solved(pc.model, "patrón circular");
  ok(sketchContours(mc).contours.length === 6, "patrón circular: seis contornos cerrados");
  const corner = pointOf(mc, `${r.ids[0]}.start`)!;
  const copy = pc.ids.find((id) => id !== r.ids[0] && ent(mc, id).kind === "line")!;
  close(Math.hypot(...pointOf(mc, `${copy}.start`)!), Math.hypot(...corner), "patrón circular: las copias a la misma distancia del centro", 1e-6);
  // Copias sueltas («N r»): no copian lo que nombra el origen o un eje; en un giro, las horizontales
  // y verticales pasan a paralelas y perpendiculares entre las rectas copiadas.
  const rr = addRect(EMPTY_SKETCH, [0, 0], [6, 4]);
  const anchored = solved(withDims({ ...rr.model, constraints: [...rr.model.constraints, { kind: "coincident", refs: [`${rr.ids[0]}.start`, "origin"] }] }, [
    { kind: "distance", refs: [`${rr.ids[0]}.start`, `${rr.ids[0]}.end`], value: 6, param: "ancho" },
    { kind: "distance", refs: [`${rr.ids[1]}.start`, `${rr.ids[1]}.end`], value: 4 },
  ]), "rectángulo anclado al origen");
  const li = patternLinear(anchored, rr.ids, [0, 0], [10, 0], 3, { link: "internal" });
  const lm = solved(li.model, "patrón lineal suelto de un original anclado al origen");
  ok(!li.model.constraints.some((k) => k.refs.includes("origin") && k.refs.some((r) => li.ids.includes(r.split(".")[0]))), "copias sueltas: nada que las pegue al origen");
  ok(li.model.dimensions.filter((d) => d.link === "ancho").length === 2, "copias sueltas: la cota con nombre pasa como cota que la sigue");
  const lcopy = li.ids.find((id) => ent(lm, id).kind === "line")!;
  close(ent(lm, lcopy).a![0], 10, "copias sueltas lineales: cada una en su sitio");
  const ci = patternCircular(anchored, rr.ids, [-5, -5], 6, { link: "internal" });
  ok(!ci.model.constraints.some((k) => (k.kind === "horizontal" || k.kind === "vertical") && ci.ids.includes(k.refs[0])), "copias sueltas giradas: sin horizontales ni verticales");
  const cm = solved(ci.model, "patrón circular suelto de un rectángulo");
  const copyLines = ci.ids.filter((id) => ent(cm, id).kind === "line");
  const dir = (id: string): P2 => [ent(cm, id).b![0] - ent(cm, id).a![0], ent(cm, id).b![1] - ent(cm, id).a![1]];
  ok(copyLines.length === 20 && [0, 4, 8, 12, 16].every((k) => Math.abs(dir(copyLines[k])[0] * dir(copyLines[k + 1])[0] + dir(copyLines[k])[1] * dir(copyLines[k + 1])[1]) < 1e-6), "copias sueltas giradas: siguen siendo rectángulos (lados perpendiculares)");
  ok(patternLinear(c.model, [cid], [0, 0], [1, 0], 300).error === "limit", "patrón: pasar de los topes del boceto se rechaza con su motivo");
  ok(patternCircular(c.model, [cid], [0, 0], 1).error === "empty", "patrón: hacen falta al menos 2 instancias");
}

// ── 11. Equidistancia de splines ─────────────────────────────────────────────────
{
  const pts: P2[] = [[0, 0], [20, 15], [40, 0], [60, -15], [80, 0]];
  const d = 4;
  const off = offsetSplinePoints(pts, d)!;
  ok(off.length === 8 * (pts.length - 1) + 1, "equidistancia de spline: 8 puntos por vano");
  // Equidistante «exacta» de la curva del cliente (muestras densas desplazadas sobre su normal).
  const dense = splineSamples(pts, 200);
  const exact = dense.map((p, i) => {
    const tg = curveTangent(dense, i);
    const l = Math.hypot(tg[0], tg[1]) || 1;
    return [p[0] - (tg[1] / l) * d, p[1] + (tg[0] / l) * d] as P2;
  });
  const approx = splineSamples(off, 40);
  // Distancia a la polilínea exacta por SEGMENTOS (a sus vértices daría la mitad de su espaciado).
  let worst = 0;
  for (const p of approx) {
    let best = Infinity;
    for (let i = 0; i + 1 < exact.length; i++) best = Math.min(best, dist(p, closestOnSegment(exact[i], exact[i + 1], p)));
    worst = Math.max(worst, best);
  }
  ok(worst / d < 0.02, `equidistancia de spline: error ${(worst / d * 100).toFixed(3)} % de la distancia (< 2 %)`);
  splineOffsetErr = worst / d;
  const s = addSpline(EMPTY_SKETCH, pts);
  const o = offset(s.model, s.ids, 4, [40, 10]);
  ok(o.ids.length === 1 && ent(o.model, o.ids[0]).kind === "spline", "equidistancia: crea la spline copia");
  const mid = ent(o.model, o.ids[0]).pts![4];
  ok(mid[1] > 0, "equidistancia de spline: hacia el lado del cursor");
}

// ── 12. Selección por recuadro ───────────────────────────────────────────────────
{
  const a = addLine(EMPTY_SKETCH, [0, 0], [10, 0]);
  const b = addCircle(a.model, [30, 0], 5);
  const c = addLine(b.model, [5, 5], [50, 5]);
  const box: P2[] = [[-1, -6], [36, -6], [36, 6], [-1, 6]];
  const win = boxSelect(c.model, box, false);
  ok(win.join() === [a.ids[0], b.ids[0]].join(), "recuadro de izquierda a derecha: sólo lo que queda entero dentro");
  const cross = boxSelect(c.model, box, true);
  ok(cross.length === 3, "recuadro de derecha a izquierda: también lo que cruza");
  const tilted: P2[] = [[-2, 0], [5, -7], [12, 0], [5, 7]];
  ok(boxSelect(c.model, tilted, false).join() === a.ids[0], "recuadro girado (tras orbitar): se prueba el polígono, no un rectángulo u-v");
}

// ── 13. Bocetos de siempre: se abren y guardan igual ─────────────────────────────
{
  const r = addRect(EMPTY_SKETCH, [0, 0], [30, 20]);
  const c = addCircle(r.model, [15, 10], 4);
  const old = solved(withDims(c.model, [{ kind: "diameter", refs: [c.ids[0]], value: 8 }]), "boceto clásico");
  const fields = sketchStepFields(old, sketchContours(old).contours, sketchStatus(old).dof);
  const text = JSON.stringify(fields);
  ok(!/minor_radius|"angle"|ellipse|collinear|pattern_/.test(text), "boceto sin piezas nuevas: el paso no lleva ningún campo nuevo");
  const back = sketchFromStep(JSON.parse(text))!;
  ok(JSON.stringify(sketchStepFields(back, sketchContours(back).contours, sketchStatus(back).dof)) === text, "boceto sin piezas nuevas: vuelve byte a byte igual");
}

// ── Banco: coste de los patrones en el solver ────────────────────────────────────
function bench(): string[] {
  const rows: string[] = [];
  const base = addRect(EMPTY_SKETCH, [0, 0], [6, 4]);
  const [b1, b2] = base.ids;
  const orig = withDims(base.model, [
    { kind: "distance", refs: [`${b1}.start`, `${b1}.end`], value: 6 },
    { kind: "distance", refs: [`${b2}.start`, `${b2}.end`], value: 4 },
  ]);
  const time = (f: () => void, n = 3) => {
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      const t = performance.now();
      f();
      best = Math.min(best, performance.now() - t);
    }
    return best;
  };
  for (const copies of [4, 16, 36]) {
    for (const link of ["none", "internal", "pattern"] as PatternLink[]) {
      // Patrón lineal de `copies + 1` instancias en fila (un lineal de N es lo que el banco quiere medir).
      const p = patternLinear(orig, base.ids, [0, 0], [10, 0], copies + 1, { link });
      if (p.error) {
        rows.push(`  ${String(copies).padStart(2)} copias · ${link.padEnd(8)} · ${p.error}`);
        continue;
      }
      const m = p.model;
      const tSolve = time(() => void solveSketch(m));
      const tDrag = time(() => void dragPoint(m, `${b1}.start`, [0.5, 0.25]));
      const tStatus = time(() => void sketchStatus(m));
      const st = sketchStatus(m);
      const nRes = m.constraints.length + m.dimensions.length;
      rows.push(
        `  ${String(copies).padStart(2)} copias · ${link.padEnd(8)} · ${m.entities.length} entidades, ${m.constraints.length} restricciones, ${m.dimensions.length} cotas (${nRes}) · ` +
          `GDL ${st.dof} · resolver ${tSolve.toFixed(1)} ms · arrastre ${tDrag.toFixed(1)} ms · estado ${tStatus.toFixed(1)} ms`,
      );
    }
  }
  return rows;
}

const rows = bench();
console.log(`cad-sketch-tools: OK (${checks} comprobaciones) · elipse: vista previa ${(ellipsePreviewError * 100).toFixed(4)} % del semieje mayor · equidistancia de spline ${(splineOffsetErr * 100).toFixed(3)} % de la distancia · spline partida ${splineSplitDev.toFixed(3)} mm`);
console.log("banco de patrones (rectángulo de 6 × 4 acotado, copias en fila, patrón lineal):");
for (const r of rows) console.log(r);
