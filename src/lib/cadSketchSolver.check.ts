// Harness ejecutable del boceto en el visor (CV-4): `cadSketchModel.ts`, `cadSketchSolver.ts` y
// `cadSketchEdit.ts`. Sin framework: `node:assert/strict`. Lo compila `scripts/check-cad-sketch.sh`
// con `tsc` a un directorio temporal y lo corre con `node`. Imprime `cad-sketch: OK (N comprobaciones)`.

import assert from "node:assert/strict";
import { contourFromStep } from "./cadDraw";
import {
  addArc3,
  addCircle,
  addLine,
  addRect,
  addSlot,
  constraintFor,
  dimensionFor,
  filletCorner,
  hitTest,
  mirror,
  offset,
  projectEdges,
  snapPoint,
  trim,
} from "./cadSketchEdit";
import {
  EMPTY_SKETCH,
  measureDimension,
  parseLinkInput,
  parseValueInput,
  pointOf,
  sketchContours,
  sketchFromContour,
  sketchFromStep,
  sketchStepFields,
  type P2,
  type SketchModel,
} from "./cadSketchModel";
import { dragPoint, isRedundant, sketchStatus, solveSketch } from "./cadSketchSolver";
import { applyLinks, isLinkTarget, sketchLinkValues, syncSketchLinks, type LinkTree } from "./cadSketchLinks";

let checks = 0;
const ok = (cond: unknown, msg: string) => {
  checks++;
  assert.ok(cond, msg);
};
const close = (a: number, b: number, msg: string, tol = 1e-5) => ok(Math.abs(a - b) <= tol, `${msg}: ${a} ≠ ${b}`);
const closeP = (a: P2 | null, b: P2, msg: string, tol = 1e-5) => {
  ok(!!a, `${msg}: sin punto`);
  close(a![0], b[0], `${msg} (u)`, tol);
  close(a![1], b[1], `${msg} (v)`, tol);
};

// 1. Rectángulo con 4 coincidentes y 2 horizontales + 2 verticales: 16 variables − 12 = 4 GDL.
const rect = addRect(EMPTY_SKETCH, [1, 2], [31, 22]);
const R = rect.model;
ok(R.entities.length === 4 && R.constraints.length === 8, "rectángulo: 4 líneas y 8 restricciones");
const st = sketchStatus(R);
ok(st.dof === 4, `rectángulo sin cotas: 4 GDL (da ${st.dof})`);
ok(st.conflicts.length === 0 && Object.values(st.entityState).every((s) => s === "free"), "rectángulo sin cotas: todo libre, sin conflicto");

// 2. Anchura, altura y esquina en el origen ⇒ 0 GDL y geometría exacta.
const [l1, l2] = rect.ids;
const dimmed: SketchModel = {
  ...R,
  constraints: [...R.constraints, { kind: "coincident", refs: [`${l1}.start`, "origin"] }],
  dimensions: [
    { kind: "distance", refs: [`${l1}.start`, `${l1}.end`], value: 40 },
    { kind: "distance", refs: [`${l2}.start`, `${l2}.end`], value: 25 },
  ],
};
let res = solveSketch(dimmed);
ok(res.status.ok, "rectángulo acotado: resuelve");
ok(res.status.dof === 0, `rectángulo acotado: 0 GDL (da ${res.status.dof})`);
ok(Object.values(res.status.entityState).every((s) => s === "fixed"), "rectángulo acotado: todas fijadas");
closeP(pointOf(res.model, `${l1}.start`), [0, 0], "esquina en el origen");
closeP(pointOf(res.model, `${l2}.end`), [40, 25], "esquina opuesta");
const fixedRect = res.model;

// 3. Conflicto: otra cota entre los mismos puntos con otro valor se detecta y se nombra.
const conflicted: SketchModel = { ...fixedRect, dimensions: [...fixedRect.dimensions, { kind: "distance", refs: [`${l1}.start`, `${l1}.end`], value: 50 }] };
res = solveSketch(conflicted);
ok(!res.status.ok, "cota incompatible: no resuelve");
ok(res.status.conflicts.some((o) => o.type === "dimension" && o.index === 2), `cota incompatible: se nombra la cota 2 (${JSON.stringify(res.status.conflicts)})`);
ok(res.status.entityState[l1] === "conflict", "cota incompatible: la línea queda en conflicto");
closeP(pointOf(res.model, `${l1}.end`), [40, 0], "cota incompatible: la geometría no se mueve");

// 4. Redundante pero compatible: NO es un conflicto y no cambia los GDL.
const redundant: SketchModel = { ...fixedRect, constraints: [...fixedRect.constraints, { kind: "horizontal", refs: [l1] }] };
res = solveSketch(redundant);
ok(res.status.ok && res.status.conflicts.length === 0, "redundante compatible: sin conflicto");
ok(res.status.dof === 0, "redundante compatible: sigue en 0 GDL");
ok(isRedundant(fixedRect, { constraint: { kind: "horizontal", refs: [l1] } }), "isRedundant: horizontal repetida");
ok(!isRedundant(R, { constraint: { kind: "coincident", refs: [`${l1}.start`, "origin"] } }), "isRedundant: fijar al origen sí determina");

// 5. Círculo: 3 GDL; con diámetro 2; con el centro en el origen 0.
let circ = addCircle(EMPTY_SKETCH, [5, 5], 3).model;
ok(sketchStatus(circ).dof === 3, "círculo libre: 3 GDL");
const cid = circ.entities[0].id;
const dC = dimensionFor(circ, [cid]);
ok(dC?.kind === "diameter" && Math.abs(dC.value - 6) < 1e-9, "cota de un círculo: diámetro");
circ = { ...circ, dimensions: [{ ...dC!, value: 10 }] };
ok(sketchStatus(circ).dof === 2, "círculo con diámetro: 2 GDL");
circ = { ...circ, constraints: [{ kind: "coincident", refs: [`${cid}.center`, "origin"] }] };
res = solveSketch(circ);
ok(res.status.ok && res.status.dof === 0, "círculo con diámetro y centro: 0 GDL");
close(res.model.entities[0].r!, 5, "radio 5");

// 6. Arco: 6 variables con |a−c| = |b−c| implícita ⇒ 5 GDL.
const arc = addArc3(EMPTY_SKETCH, [10, 0], [-10, 0], [0, 10]).model;
ok(sketchStatus(arc).dof === 5, `arco libre: 5 GDL (da ${sketchStatus(arc).dof})`);
ok(arc.entities[0].kind === "arc" && Math.abs(arc.entities[0].c![1]) < 1e-9, "arco por tres puntos: centro");

// 7. Tangente recta–círculo y perpendicular/paralela.
let tg = addLine(EMPTY_SKETCH, [-20, 7], [20, 9]).model;
tg = addCircle(tg, [0, 0], 5).model;
const tl = tg.entities[0].id;
const tc = tg.entities[1].id;
tg = { ...tg, constraints: [...tg.constraints, constraintFor(tg, "tangent", [tl, tc])!] };
res = solveSketch(tg);
ok(res.status.ok, "tangente recta–círculo: resuelve");
const lt = res.model.entities[0];
const cc = res.model.entities[1].c!;
const dLine = Math.abs(((lt.b![0] - lt.a![0]) * (cc[1] - lt.a![1]) - (lt.b![1] - lt.a![1]) * (cc[0] - lt.a![0])) / Math.hypot(lt.b![0] - lt.a![0], lt.b![1] - lt.a![1]));
close(dLine, res.model.entities[1].r!, "tangente: distancia del centro = radio", 1e-6);
let pp = addLine(EMPTY_SKETCH, [0, 0], [10, 1]).model;
pp = addLine(pp, [0, 5], [3, 15]).model;
const [pa, pb] = pp.entities.map((e) => e.id);
res = solveSketch({ ...pp, constraints: [constraintFor(pp, "perpendicular", [pa, pb])!] });
const da = [res.model.entities[0].b![0] - res.model.entities[0].a![0], res.model.entities[0].b![1] - res.model.entities[0].a![1]];
const db = [res.model.entities[1].b![0] - res.model.entities[1].a![0], res.model.entities[1].b![1] - res.model.entities[1].a![1]];
close(da[0] * db[0] + da[1] * db[1], 0, "perpendicular", 1e-6);
ok(constraintFor(pp, "symmetric", [`${pa}.start`, `${pb}.start`, "axis_y"])?.refs.length === 3, "simetría: dos puntos y un eje");
ok(constraintFor(pp, "tangent", [pa, pb]) === null, "tangente entre dos rectas: no aplica");

// 8. Contornos: rectángulo + círculo dentro = 2 contornos (el círculo es un hueco).
let plate = addRect(EMPTY_SKETCH, [0, 0], [100, 60]).model;
plate = addCircle(plate, [25, 30], 5).model;
plate = addLine(plate, [0, 30], [100, 30], { construction: true }).model;
let cs = sketchContours(plate);
ok(cs.problems.length === 0, `placa: sin problemas (${JSON.stringify(cs.problems)})`);
ok(cs.contours.length === 2 && cs.contours.filter((c) => c.kind === "circle").length === 1, "placa: un camino y un círculo; la construcción no cuenta");
const path = cs.contours.find((c) => c.kind === "path")!;
ok(path.kind === "path" && path.segments.length === 4, "placa: 4 tramos");
ok(path.kind === "path" && JSON.stringify(path.segments[3].to) === JSON.stringify(path.start), "placa: el último tramo cierra en el inicio");
const fields = sketchStepFields(plate, cs.contours, 4);
ok(fields.op === "sketch" && Array.isArray(fields.entities) && fields.dof === 4, "campos del paso");
const back = sketchFromStep(JSON.parse(JSON.stringify(fields)));
ok(back !== null && back.entities.length === plate.entities.length && back.constraints.length === plate.constraints.length, "paso ⇄ modelo: ida y vuelta");

// Abierto, ramificado, isla, cruce.
const openM = addLine(addLine(EMPTY_SKETCH, [0, 0], [10, 0]).model, [10, 0], [10, 10]).model;
// CV-5: una cadena de rectas abierta (sola) es un contorno abierto para un nervio, no un problema.
const openC = sketchContours(openM);
ok(openC.problems.length === 0 && openC.contours.length === 1 && openC.contours[0].kind === "path"
  && openC.contours[0].closed === false && openC.contours[0].segments.length === 2, "cadena de rectas abierta: contorno abierto (nervio)");
const mixed = addLine(addRect(EMPTY_SKETCH, [50, 50], [60, 60]).model, [0, 0], [10, 0]).model;
ok(sketchContours(mixed).problems.some((p) => p.kind === "abierto"), "abierta junto a un cerrado: problema «abierto»");
// Trayectoria de un barrido: un arco abierto (o rectas, arcos y splines encadenados) también es un
// contorno abierto; el nervio sólo admite rectas y eso lo dice el backend (`nervio_tramos`).
const openArc = addArc3(EMPTY_SKETCH, [0, 0], [5, 5], [10, 0]).model;
const openArcC = sketchContours(openArc);
ok(openArcC.problems.length === 0 && openArcC.contours.length === 1 && openArcC.contours[0].closed === false
  && openArcC.contours[0].kind === "path" && openArcC.contours[0].segments[0].kind === "arc", "arco abierto: contorno abierto con su tramo arc");
const pointsOnly: typeof EMPTY_SKETCH = { ...EMPTY_SKETCH, entities: [{ id: "p1", kind: "point", p: [3, 4] }] };
ok(sketchContours(pointsOnly).problems.length === 0 && sketchContours(pointsOnly).contours.length === 0, "boceto de sólo puntos: válido (taladro)");
let island = addRect(EMPTY_SKETCH, [0, 0], [100, 100]).model;
island = addRect(island, [20, 20], [80, 80]).model;
island = addRect(island, [40, 40], [60, 60]).model;
ok(sketchContours(island).problems.some((p) => p.kind === "isla"), "isla en un hueco: problema «isla»");
let crossing = addRect(EMPTY_SKETCH, [0, 0], [10, 10]).model;
crossing = addCircle(crossing, [10, 5], 3).model;
ok(sketchContours(crossing).problems.some((p) => p.kind === "cruce"), "contornos que se cortan: problema «cruce»");
ok(sketchContours(EMPTY_SKETCH).problems[0]?.kind === "vacio", "boceto vacío: problema «vacío»");

// Arco + líneas (ranura): un contorno con dos arcos.
const slot = addSlot(EMPTY_SKETCH, [0, 0], [30, 0], 5).model;
cs = sketchContours(slot);
ok(cs.problems.length === 0 && cs.contours.length === 1, "ranura: un contorno");
ok(cs.contours[0].kind === "path" && cs.contours[0].segments.filter((s) => s.kind === "arc").length === 2, "ranura: dos arcos");
res = solveSketch(slot);
ok(res.status.ok, "ranura: sus restricciones se cumplen");
ok(res.status.dof === 5, `ranura libre: 5 GDL (da ${res.status.dof})`);

// 9. «Dibujar» (criterio 8): un polyline con cotas se abre como boceto de un contorno.
const legacy = contourFromStep({ op: "polyline", points: [[0, 0], [20, 0], [20, 10], [0, 10]], close: true, dimensions: [{ kind: "horizontal", refs: [0, 1], value: 20 }, { kind: "distance", refs: [-1, 0], value: 0.0001 }] })!;
const lm = sketchFromContour(legacy);
ok(lm.entities.length === 4 && lm.constraints.filter((c) => c.kind === "coincident").length === 4, "Dibujar: 4 líneas y 4 coincidencias");
ok(lm.constraints.filter((c) => c.kind === "horizontal" || c.kind === "vertical").length === 4, "Dibujar: conserva horizontales y verticales");
ok(lm.dimensions.length === 2 && lm.dimensions[0].kind === "horizontal" && lm.dimensions[0].refs[0] === "l1.start" && lm.dimensions[1].refs[0] === "origin", "Dibujar: cotas traducidas a entidades");
cs = sketchContours(lm);
ok(cs.problems.length === 0 && cs.contours.length === 1, "Dibujar: un contorno cerrado");
const legacyProfile = contourFromStep({ op: "profile", start: [0, 0], segments: [{ kind: "line", to: [10, 0] }, { kind: "tangent_arc", to: [10, 10] }, { kind: "line", to: [0, 10] }], close: true })!;
const lp = sketchFromContour(legacyProfile);
ok(lp.entities.some((e) => e.kind === "arc") && lp.constraints.some((c) => c.kind === "tangent"), "Dibujar: arco tangente ⇒ arco + tangencia");
ok(sketchStatus(lp).conflicts.length === 0, "Dibujar: el arco tangente convertido cumple sus restricciones");
ok(sketchContours(lp).problems.length === 0, "Dibujar: el perfil con arco cierra");

// 10. Caja de valor: número o `nombre = valor`.
ok(JSON.stringify(parseValueInput("40")) === JSON.stringify({ value: 40, param: null }), "valor: 40");
ok(JSON.stringify(parseValueInput(" ancho = 40,5 mm")) === JSON.stringify({ value: 40.5, param: "ancho" }), "valor: ancho = 40,5 mm");
ok("error" in parseValueInput("ancho = alto * 2"), "valor: sin expresiones");
ok("error" in parseValueInput("class = 3"), "valor: palabra reservada");
ok("error" in parseValueInput("-3"), "valor: negativo");
ok("error" in parseValueInput("qs_x = 3"), "valor: prefijo reservado");

// 11. Arrastre: la esquina libre de un rectángulo anclado al origen se mueve y sigue siendo rectángulo.
const anchored: SketchModel = { ...R, constraints: [...R.constraints, { kind: "coincident", refs: [`${l1}.start`, "origin"] }] };
const settled = solveSketch(anchored).model;
const corner = `${rect.ids[1]}.end`;
const dr = dragPoint(settled, corner, [50, 30]);
ok(dr.status.ok, "arrastre: resuelve");
closeP(pointOf(dr.model, corner), [50, 30], "arrastre: la esquina llega", 1e-4);
closeP(pointOf(dr.model, `${l1}.start`), [0, 0], "arrastre: el origen no se mueve", 1e-6);
closeP(pointOf(dr.model, `${rect.ids[3]}.start`), [0, 30], "arrastre: sigue siendo un rectángulo", 1e-4);

// 12. Rendimiento: 25 rectángulos acotados (100 líneas); un arrastre sólo resuelve su componente.
let big: SketchModel = EMPTY_SKETCH;
for (let i = 0; i < 25; i++) {
  const r = addRect(big, [i * 50, 0], [i * 50 + 30, 20]);
  big = { ...r.model, dimensions: [...r.model.dimensions, { kind: "distance", refs: [`${r.ids[0]}.start`, `${r.ids[0]}.end`], value: 30 }] };
}
let t0 = performance.now();
const full = solveSketch(big);
const tFull = performance.now() - t0;
ok(full.status.ok && full.model.entities.length === 100, "100 entidades: resuelve");
ok(full.status.dof === 25 * 3, `100 entidades: 75 GDL (da ${full.status.dof})`);
t0 = performance.now();
const drBig = dragPoint(big, "l3.end", [100, 25]);
const tDrag = performance.now() - t0;
ok(drBig.status.ok, "100 entidades: arrastre");
ok(tDrag < 250, `100 entidades: arrastre en ${tDrag.toFixed(1)} ms (< 250 ms)`);

// 13. Recortar, equidistancia, simetría, redondeo, proyección, enganches y selección.
let tr = addLine(EMPTY_SKETCH, [0, 0], [30, 0]).model;
tr = addLine(tr, [10, -5], [10, 5]).model;
tr = addLine(tr, [20, -5], [20, 5]).model;
const trimmed = trim(tr, "l1", [15, 0])!;
ok(trimmed.entities.filter((e) => e.kind === "line").length === 4, "recortar el tramo central: la línea se parte en dos");
const xs = trimmed.entities.filter((e) => e.kind === "line" && Math.abs(e.a![1]) < 1e-9 && Math.abs(e.b![1]) < 1e-9).map((e) => [e.a![0], e.b![0]].sort((a, b) => a - b));
ok(xs.some(([a, b]) => a === 0 && Math.abs(b - 10) < 1e-9) && xs.some(([a, b]) => Math.abs(a - 20) < 1e-9 && b === 30), "recortar: quedan [0,10] y [20,30]");
const circTrim = trim(addLine(addCircle(EMPTY_SKETCH, [0, 0], 10).model, [-20, 0], [20, 0]).model, "c1", [0, 10])!;
ok(circTrim.entities.some((e) => e.id === "c1" && e.kind === "arc"), "recortar un círculo cortado por una recta: queda un arco");

const off = offset(R, rect.ids, 2);
ok(off.ids.length === 4, "equidistancia: 4 copias");
const offC = sketchContours({ ...off.model, entities: off.model.entities.filter((e) => off.ids.includes(e.id)), constraints: [] });
ok(offC.contours.length === 1 && offC.problems.length === 0, "equidistancia: las copias forman un contorno cerrado");

// Curva en S (recta + dos arcos tangentes de curvatura opuesta): toda la cadena sale por el MISMO
// lado, el de `toward`. Antes cada arco iba hacia «radio mayor» y la copia cruzaba de lado.
const sCurve: SketchModel = {
  entities: [
    { id: "l1", kind: "line", a: [-10, -10], b: [0, 0] },
    { id: "a1", kind: "arc", c: [0, 10], a: [0, 0], b: [0, 20] }, // panza a la derecha
    { id: "a2", kind: "arc", c: [0, 30], a: [0, 40], b: [0, 20] }, // panza a la izquierda
  ],
  constraints: [],
  dimensions: [],
};
const radiusOf = (mm: SketchModel, id: string) => {
  const e = mm.entities.find((x) => x.id === id)!;
  return Math.hypot(e.a![0] - e.c![0], e.a![1] - e.c![1]);
};
const sRight = offset(sCurve, ["l1", "a1", "a2"], 2, [15, 10]);
ok(sRight.ids.length === 3, "equidistancia en S: 3 copias");
const [rl, ra1, ra2] = sRight.ids;
ok(Math.abs(radiusOf(sRight.model, ra1) - 12) < 1e-9 && Math.abs(radiusOf(sRight.model, ra2) - 8) < 1e-9, "equidistancia en S a la derecha: el arco de panza derecha crece (12) y el otro mengua (8)");
const eA1 = sRight.model.entities.find((e) => e.id === ra1)!;
const eA2 = sRight.model.entities.find((e) => e.id === ra2)!;
const eL = sRight.model.entities.find((e) => e.id === rl)!;
closeP(eA1.b!, [0, 22], "equidistancia en S: el primer arco acaba en la unión desplazada");
closeP(eA2.b!, [0, 22], "equidistancia en S: el segundo arco empieza en la misma unión");
closeP(eL.b!, eA1.a!, "equidistancia en S: la recta se recorta hasta el arco");
ok(sRight.model.constraints.filter((c) => c.kind === "coincident").length === 2, "equidistancia en S: dos uniones coincidentes");
ok(sketchStatus(sRight.model).conflicts.length === 0, "equidistancia en S: las restricciones se cumplen sin mover nada");
const sLeft = offset(sCurve, ["l1", "a1", "a2"], 2, [-15, 10]);
ok(Math.abs(radiusOf(sLeft.model, sLeft.ids[1]) - 8) < 1e-9 && Math.abs(radiusOf(sLeft.model, sLeft.ids[2]) - 12) < 1e-9, "equidistancia en S a la izquierda: los radios se invierten (8 y 12)");
// El orden en que se eligen los tramos no cambia el lado.
const sShuffled = offset(sCurve, ["a2", "l1", "a1"], 2, [15, 10]);
const byOrig = (mm: SketchModel, orig: string) => mm.constraints.find((c) => c.kind === "concentric" && c.refs[0] === orig)!.refs[1];
ok(Math.abs(radiusOf(sShuffled.model, byOrig(sShuffled.model, "a1")) - 12) < 1e-9 && Math.abs(radiusOf(sShuffled.model, byOrig(sShuffled.model, "a2")) - 8) < 1e-9, "equidistancia en S: el lado no depende del orden de selección");
// Un círculo: fuera ⇒ mayor, dentro ⇒ menor.
const offCirc = addCircle(EMPTY_SKETCH, [0, 0], 10);
ok(Math.abs(offset(offCirc.model, offCirc.ids, 3, [20, 0]).model.entities[1].r! - 13) < 1e-9 && Math.abs(offset(offCirc.model, offCirc.ids, 3, [1, 0]).model.entities[1].r! - 7) < 1e-9, "equidistancia de un círculo: hacia fuera 13, hacia dentro 7");

const mir = mirror(addLine(EMPTY_SKETCH, [2, 1], [5, 4]).model, ["l1"], "axis_y");
const mm = mir.model.entities.find((e) => e.id === mir.ids[0])!;
closeP(mm.a!, [-2, 1], "simetría: reflejo del inicio");
ok(sketchStatus(mir.model).conflicts.length === 0, "simetría: las restricciones se cumplen");

const fil = filletCorner(fixedRect, `${l1}.end`, 5);
ok(fil !== null, "redondeo: esquina de dos líneas");
const fr = solveSketch(fil!.model);
ok(fr.status.ok, `redondeo: resuelve (${JSON.stringify(fr.status.conflicts)})`);
const fcs = sketchContours(fr.model);
ok(fcs.problems.length === 0 && fcs.contours[0].kind === "path" && fcs.contours[0].segments.length === 5, "redondeo: contorno de 5 tramos");
close(measureDimension(fr.model, fr.model.dimensions[fr.model.dimensions.length - 1])!, 5, "redondeo: radio 5");

const ring: P2[] = Array.from({ length: 25 }, (_, k) => [3 + 7 * Math.cos((2 * Math.PI * k) / 24), -1 + 7 * Math.sin((2 * Math.PI * k) / 24)]);
const pj = projectEdges(EMPTY_SKETCH, [{ points: ring, geom: "CIRCLE" }, { points: [[0, 0], [10, 0]], geom: "LINE" }, { points: [[1, 1], [1, 1]], geom: "LINE" }]);
ok(pj.ids.length === 2, "proyectar: la arista que cae en un punto se omite");
const pc = pj.model.entities[0];
ok(pc.kind === "circle" && pc.fixed === true && Math.abs(pc.r! - 7) < 1e-6 && Math.abs(pc.c![0] - 3) < 1e-6, "proyectar: circunferencia fija con su centro y radio");
ok(sketchStatus(pj.model).dof === 0, "proyectar: lo proyectado no tiene GDL");

const sn = snapPoint(fixedRect, [39.9, 0.2], { tol: 1, grid: 5 });
ok(sn.snap.kind === "endpoint" && sn.snap.ref !== undefined, "enganche: extremo");
const sm = snapPoint(fixedRect, [20.3, 0.4], { tol: 1, grid: null });
ok(sm.snap.kind === "midpoint", "enganche: punto medio");
const sg = snapPoint(fixedRect, [12.2, 13.1], { tol: 1, grid: 5 });
ok(sg.snap.kind === "grid" && sg.snap.p[0] === 10 && sg.snap.p[1] === 15, "enganche: rejilla");
const sGuide = snapPoint(fixedRect, [40.3, 40], { tol: 1, grid: null });
ok(sGuide.guides.some((g) => g.axis === "v") && sGuide.snap.p[0] === 40, "guía de alineación vertical");
const h = hitTest(fixedRect, [20, 0.3], 1);
ok(h.entity === l1 && h.point === null, "selección: la línea bajo el cursor");
ok(hitTest(fixedRect, [0.2, 0.1], 1).point !== null, "selección: el extremo gana a la línea");

// Cotas desde la selección.
ok(dimensionFor(fixedRect, [l1])?.kind === "distance", "cota de una recta: longitud");
ok(dimensionFor(fixedRect, [`${l1}.start`, `${l2}.end`], [20, 40])?.kind === "horizontal", "cota de dos puntos con la etiqueta encima: horizontal");
ok(dimensionFor(fixedRect, [`${l1}.start`, `${l2}.end`], [60, 10])?.kind === "vertical", "cota de dos puntos con la etiqueta al lado: vertical");
ok(dimensionFor(fixedRect, [l1, rect.ids[2]])?.kind === "distance", "cota de dos paralelas: distancia");
ok(dimensionFor(fixedRect, [l1, l2])?.kind === "angle", "cota de dos rectas que se cortan: ángulo");

// 14. Cotas ligadas a un parámetro existente (`dimensions[].link`, lib/cadSketchLinks).
ok(parseLinkInput("ancho") === "ancho" && parseLinkInput(" ancho ") === "ancho", "ligar: sólo un nombre es un enlace");
ok(parseLinkInput("ancho = 20") === null && parseLinkInput("20") === null && parseLinkInput("for") === null && parseLinkInput("qs_x") === null, "ligar: número, nombre = valor y reservadas no son un enlace");
const lkRect = addRect(EMPTY_SKETCH, [0, 0], [20, 10]);
const lkLine = lkRect.ids[0];
const lkBase: SketchModel = {
  ...lkRect.model,
  constraints: [...lkRect.model.constraints, { kind: "coincident", refs: [`${lkLine}.start`, "origin"] }],
  dimensions: [{ kind: "distance", refs: [`${lkLine}.start`, `${lkLine}.end`], value: 20, link: "ancho" }],
};
const lkSolved = solveSketch(lkBase);
ok(lkSolved.status.ok, "ligar: el boceto de partida es coherente");
const lkStepOf = (m: SketchModel) => ({ ...sketchStepFields(m, sketchContours(m).contours, 0), step_id: "sk" });
const lkTreeOf = (m: SketchModel, distance: number): LinkTree =>
  ({
    optree_schema_version: "1.1",
    result_body: "part",
    bodies: [{ name: "part", steps: [{ op: "workplane", step_id: "wp", plane: "XY" }, lkStepOf(m), { op: "extrude", step_id: "ex", distance, promotions: { distance: "ancho" } }] }],
  }) as unknown as LinkTree;
const lkLen = (tree: LinkTree) => {
  const m = sketchFromStep(tree.bodies[0].steps[1] as unknown as Record<string, unknown>)!;
  const e = m.entities.find((x) => x.id === lkLine)!;
  return Math.hypot(e.b![0] - e.a![0], e.b![1] - e.a![1]);
};
const lkDim = (tree: LinkTree) => (tree.bodies[0].steps[1] as unknown as { dimensions: Array<{ value: number; link?: string }> }).dimensions[0];
const lkTree = lkTreeOf(lkSolved.model, 20);
ok(sketchFromStep(lkTree.bodies[0].steps[1] as unknown as Record<string, unknown>)!.dimensions[0].link === "ancho", "ligar: el enlace viaja en el paso y vuelve al modelo");
ok(sketchLinkValues(lkTree, { ancho: 20 }).ancho === 20, "ligar: los promovidos son valores a los que ligarse");
const lkSame = syncSketchLinks(lkTree, { ancho: 20 });
ok(lkSame.tree === lkTree && lkSame.failed.length === 0, "ligar: con el parámetro sin cambiar no se toca el árbol");
const lkMoved = syncSketchLinks(lkTreeOf(lkSolved.model, 30), { ancho: 30 });
ok(lkMoved.failed.length === 0 && Math.abs(lkDim(lkMoved.tree).value - 30) < 1e-9 && Math.abs(lkLen(lkMoved.tree) - 30) < 1e-6, "ligar: al cambiar el parámetro el boceto se recalcula (cota y geometría a 30)");
const lkContour = (lkMoved.tree.bodies[0].steps[1] as unknown as { contours: Array<{ segments: Array<{ to: [number, number] }> }> }).contours[0];
ok(lkContour.segments.some((s) => Math.abs(Math.abs(s.to[0]) - 30) < 1e-6), "ligar: los contornos que compila el backend llevan el ancho nuevo");
// Un boceto que no admite el valor (otra cota fija la misma recta a 20) no se toca y se avisa.
const lkTight: SketchModel = { ...lkSolved.model, dimensions: [...lkSolved.model.dimensions, { kind: "distance", refs: [`${lkLine}.start`, `${lkLine}.end`], value: 20 }] };
const lkStuckTree = lkTreeOf(lkTight, 30);
const lkStuck = syncSketchLinks(lkStuckTree, { ancho: 30 });
ok(lkStuck.failed.length === 1 && lkStuck.failed[0].stepId === "sk" && lkStuck.failed[0].param === "ancho" && lkStuck.tree === lkStuckTree, "ligar: sin solución, el boceto queda como estaba y sale en `failed`");
// El parámetro desaparece (se despromueve): la cota conserva su valor y deja de estar ligada.
const lkGone = syncSketchLinks(lkTree, {});
ok(lkGone.failed.length === 0 && lkGone.tree !== lkTree && lkDim(lkGone.tree).link === undefined && lkDim(lkGone.tree).value === 20, "ligar: si el parámetro ya no existe la cota se suelta sin cambiar la geometría");
// Dentro de un boceto: la cota con nombre arrastra a la que la sigue.
const lkOwn: SketchModel = { ...lkSolved.model, dimensions: [{ kind: "distance", refs: [`${lkLine}.start`, `${lkLine}.end`], value: 25, param: "base" }, { kind: "distance", refs: [`${lkRect.ids[1]}.start`, `${lkRect.ids[1]}.end`], value: 10, link: "base" }] };
const lkApplied = applyLinks(lkOwn, {});
ok(lkApplied.changed && lkApplied.model.dimensions[1].value === 25 && lkApplied.unlinked.length === 0, "ligar: una cota con nombre del boceto mueve a la que la sigue");
ok(isLinkTarget(lkTree, "ancho") && !isLinkTarget(lkTree, "ancho", "sk") && !isLinkTarget(lkTree, "otro"), "ligar: se sabe quién sigue a un parámetro");

console.log(`cad-sketch: OK (${checks} comprobaciones) · resolver 100 entidades ${tFull.toFixed(1)} ms · arrastre ${tDrag.toFixed(1)} ms`);
