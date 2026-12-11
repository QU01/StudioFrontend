// Harness ejecutable de las curvas del boceto (`cadCurves.ts`): generador NACA, lectura de ficheros,
// colocación, entidades y su paso por el modelo, contornos y coste del solver con perfiles. Sin
// framework: `node:assert/strict`. Lo compila y ejecuta `scripts/check-cad-sketch.sh`.

import assert from "node:assert/strict";
import {
  contourPointTotal,
  curveAt,
  curvePreview,
  insertCurve,
  MAX_CONTOUR_POINTS,
  MAX_FILE_BYTES,
  MAX_IMPORT_SIDE,
  MIN_CHORD,
  NACA5_CAMBER,
  NACA_DEFAULT_POINTS,
  NACA_LIBRARY,
  nacaCamber,
  nacaShape,
  nacaThickness,
  parseCurveFile,
  parseNaca,
  placeShape,
  replaceCurve,
  shapePointCount,
  unplaceShape,
  type CurveShape,
  type NacaSpec,
  type Placement,
} from "./cadCurves";
import { addRect, deleteEntities, hitTest } from "./cadSketchEdit";
import { contourPolygon, curvesOfModel, EMPTY_SKETCH, sketchContours, sketchFromStep, sketchStepFields, type P2, type SketchModel } from "./cadSketchModel";
import { applyLinks } from "./cadSketchLinks";
import { sketchFromContours } from "./cadSketchRebuild";
import { dragPoint, solveSketch, sketchStatus } from "./cadSketchSolver";

let checks = 0;
const ok = (cond: unknown, msg: string) => {
  assert.ok(cond, msg);
  checks++;
};
const near = (a: number, b: number, tol: number, msg: string) => ok(Math.abs(a - b) <= tol, `${msg} (da ${a}, se espera ${b} ± ${tol})`);

const spec = (code: string): NacaSpec => {
  const s = parseNaca(code);
  if ("error" in s) throw new Error(`${code}: ${s.error}`);
  return s;
};

// 1. Designaciones.
ok(!("error" in parseNaca("NACA 2412")) && !("error" in parseNaca(" naca23012 ")), "NACA: admite el prefijo y espacios");
for (const code of NACA_LIBRARY) ok(!("error" in parseNaca(code)), `NACA: ${code} de la biblioteca es válido`);
ok("error" in parseNaca("23112") && (parseNaca("23112") as { error: string }).error === "reflejo", "NACA: la línea media con reflexión (tercer dígito 1) no se admite");
ok((parseNaca("26012") as { error: string }).error === "posicion", "NACA 5 dígitos: P fuera de 1–5 se rechaza");
ok((parseNaca("2400") as { error: string }).error === "espesor", "NACA: espesor 0 se rechaza");
ok((parseNaca("2012") as { error: string }).error === "flecha", "NACA: flecha sin posición se rechaza");
ok((parseNaca("12a4") as { error: string }).error === "formato" && (parseNaca("123") as { error: string }).error === "formato", "NACA: formato");
// La tabla de la serie de 5 dígitos cumple p = m(1 − √(m/3)) (P/20).
for (const [P, { m }] of Object.entries(NACA5_CAMBER)) near(m * (1 - Math.sqrt(m / 3)), Number(P) / 20, 6e-4, `NACA 5 dígitos: posición de la flecha máxima de P=${P}`);

// 2. Geometría analítica.
const maxOf = (f: (x: number) => number) => {
  let best = { x: 0, v: -Infinity };
  for (let i = 0; i <= 20000; i++) {
    const x = i / 20000;
    const v = f(x);
    if (v > best.v) best = { x, v };
  }
  return best;
};
const th0012 = maxOf((x) => 2 * nacaThickness(0.12, x, false));
near(th0012.v, 0.12, 5e-4, "NACA 0012: espesor máximo 12 %");
near(th0012.x, 0.3, 0.01, "NACA 0012: espesor máximo cerca del 30 % de la cuerda");
const c2412 = maxOf((x) => nacaCamber(spec("2412"), x).yc);
near(c2412.v, 0.02, 1e-6, "NACA 2412: flecha máxima 2 %");
near(c2412.x, 0.4, 1e-4, "NACA 2412: flecha máxima al 40 %");
const c23012 = maxOf((x) => nacaCamber(spec("23012"), x).yc);
near(c23012.x, 0.15, 0.002, "NACA 23012: flecha máxima al 15 %");
near(c23012.v, 0.0184, 3e-4, "NACA 23012: flecha máxima ≈ 1,84 %");
near(nacaThickness(0.12, 1, true), 0, 1e-12, "borde de salida cerrado: espesor nulo en x = 1");
near(2 * nacaThickness(0.12, 1, false), 0.00252, 1e-5, "borde de salida romo (clásico): 0,252 % de cuerda en el 0012");

const sym = nacaShape(spec("0012"), 60, false);
ok(sym.upper.length === 61 && sym.lower.length === 61, "NACA: N vanos por cara ⇒ N+1 puntos");
ok(sym.upper.every((p, i) => {
  const q = sym.lower[sym.lower.length - 1 - i];
  return Math.abs(p[0] - q[0]) < 1e-12 && Math.abs(p[1] + q[1]) < 1e-12;
}), "NACA 00xx: extradós e intradós simétricos");
ok(sym.upper[sym.upper.length - 1][0] === 0 && sym.lower[0][1] === 0, "NACA: las dos caras se tocan en el borde de ataque (0, 0)");
const cl = nacaShape(spec("4415"), 60, true);
ok(cl.upper[0][0] === cl.lower[cl.lower.length - 1][0] && cl.upper[0][1] === cl.lower[cl.lower.length - 1][1], "borde de salida cerrado: las dos caras acaban en el mismo punto");

// 3. Colocación e inversa.
const pl: Placement = { chord: 120, origin: [10, -5], angle: 30, mirror: true };
const placed = placeShape(sym, pl) as CurveShape & { kind: "airfoil" };
near(placed.upper[placed.upper.length - 1][0], 10, 1e-12, "colocación: el borde de ataque va al punto de inserción");
// Punto medio del borde de salida romo del 0012 = (1, 0) sobre la cuerda.
const te: P2 = [(placed.upper[0][0] + placed.lower[placed.lower.length - 1][0]) / 2, (placed.upper[0][1] + placed.lower[placed.lower.length - 1][1]) / 2];
near(Math.hypot(te[0] - 10, te[1] + 5), 120, 1e-9, "colocación: la cuerda escala");
near((Math.atan2(te[1] + 5, te[0] - 10) * 180) / Math.PI, 30, 1e-9, "colocación: el giro");
const back = unplaceShape(placed, pl) as CurveShape & { kind: "airfoil" };
ok(back.upper.every((p, i) => Math.hypot(p[0] - sym.upper[i][0], p[1] - sym.upper[i][1]) < 1e-12), "colocación: la inversa recupera los puntos normalizados (espejo incluido)");

// 4. Entidades, contornos y paso.
const pl0: Placement = { chord: 100, origin: [0, 0], angle: 0, mirror: false };
const meta = (code: string, te: "blunt" | "closed") => ({ source: "naca" as const, name: code, trailing_edge: te, points: NACA_DEFAULT_POINTS });
for (const code of NACA_LIBRARY)
  for (const teMode of ["blunt", "closed"] as const)
    for (const p of [pl0, { chord: 80, origin: [5, 7] as P2, angle: -12, mirror: true }]) {
      const ins = insertCurve(EMPTY_SKETCH, nacaShape(spec(code), NACA_DEFAULT_POINTS, teMode === "closed"), p, meta(code, teMode));
      const out = sketchContours(ins.model);
      ok(out.problems.length === 0 && out.contours.length === 1, `contorno de NACA ${code} ${teMode}${p.mirror ? " girado y en espejo" : ""}: cerrado y sin problemas (${out.problems.map((x) => x.kind).join(",")})`);
    }
const blunt = insertCurve(EMPTY_SKETCH, nacaShape(spec("2412"), NACA_DEFAULT_POINTS, false), pl0, meta("2412", "blunt"));
ok(blunt.ids.length === 3 && blunt.model.entities.every((e) => e.fixed), "romo: extradós, intradós y recta del borde de salida, fijos");
const closed = insertCurve(EMPTY_SKETCH, nacaShape(spec("2412"), NACA_DEFAULT_POINTS, true), pl0, meta("2412", "closed"));
ok(closed.ids.length === 2, "cerrado: dos splines");
const bc = sketchContours(blunt.model).contours[0];
ok(bc.kind === "path" && bc.segments.length === 3 && bc.segments[0].kind === "spline" && bc.segments[1].kind === "spline" && bc.segments[2].kind === "line", "el contorno compila como spline + spline + recta");
const area = (poly: P2[]) => Math.abs(poly.reduce((s, p, i) => s + p[0] * poly[(i + 1) % poly.length][1] - poly[(i + 1) % poly.length][0] * p[1], 0)) / 2;
// Área de referencia: polígono analítico de 20 000 vanos por cara.
const ref = nacaShape(spec("2412"), 20000, false);
const aRef = area([...ref.upper, ...ref.lower.slice(1)]) * 100 * 100;
near(area(contourPolygon(bc)) / aRef, 1, 1e-4, "la vista previa del contorno (Catmull-Rom) encierra el área analítica (±0,01 %)");
const fields = sketchStepFields(blunt.model, sketchContours(blunt.model).contours, 0);
const fc = (fields as { curves?: Array<Record<string, unknown>> }).curves;
ok(fc?.length === 1 && fc[0].source === "naca" && fc[0].name === "2412" && (fc[0].entities as string[]).join() === blunt.ids.join() && fc[0].trailing_edge === "blunt", "el paso guarda la curva con sus entidades y colocación");
ok((fields.entities as Array<Record<string, unknown>>).every((e) => !("curve" in e)), "las entidades del paso salen sin la etiqueta del cliente");
ok(contourPointTotal(sketchContours(blunt.model).contours) === shapePointCount(nacaShape(spec("2412"), NACA_DEFAULT_POINTS, false)), "recuento de puntos: el del backend (n_points) coincide con el previsto");
const noCurves = sketchStepFields(addRect(EMPTY_SKETCH, [0, 0], [10, 5]).model, [], 0);
ok(!("curves" in noCurves), "un boceto sin curvas no lleva el campo `curves` (misma forma de siempre)");
const reopened = sketchFromStep({ ...fields, op: "sketch" })!;
const again = curveAt(reopened, blunt.ids[1]);
ok(again !== null && again.meta.name === "2412" && again.ids.join() === blunt.ids.join(), "al reabrir, la curva vuelve a ser reeditable");
// Borrar una parte: la curva deja de guardarse como curva; las entidades que quedan siguen.
const cut = deleteEntities(blunt.model, new Set([blunt.ids[2]]));
const cutFields = sketchStepFields(cut, [], 0);
ok(!("curves" in cutFields) && (cutFields.entities as unknown[]).length === 2, "una curva a la que le falta una parte no se guarda como curva");
// Un paso con una curva que nombra una entidad que no existe: se descarta al leer.
ok(sketchFromStep({ ...fields, op: "sketch", curves: [{ ...fc![0], entities: ["zz9"] }] })!.entities.every((e) => !e.curve), "una curva con una entidad que no está se descarta al leer");

// 5. Volver a colocar (mismos ids; restricciones a los extremos conservadas).
const withDim: SketchModel = { ...blunt.model, dimensions: [{ kind: "distance", refs: ["origin", `${blunt.ids[0]}.start`], value: 100 }] };
const moved = replaceCurve(withDim, "cv1", nacaShape(spec("2412"), NACA_DEFAULT_POINTS, false), { chord: 150, origin: [0, 0], angle: 0, mirror: false }, meta("2412", "blunt"));
ok(moved.ids.join() === blunt.ids.join() && moved.model.dimensions.length === 1, "recolocar conserva ids y cotas");
const toClosed = replaceCurve(withDim, "cv1", nacaShape(spec("2412"), NACA_DEFAULT_POINTS, true), pl0, meta("2412", "closed"));
ok(toClosed.ids.length === 2 && !toClosed.model.entities.some((e) => e.id === blunt.ids[2]), "pasar a borde de salida cerrado borra la recta del borde de salida");
ok(curveAt(moved.model, blunt.ids[0])!.meta.chord === 150, "la colocación nueva queda en la curva");

// 6. Ficheros.
const seligText = ["NACA 0012 de prueba (Selig)", ...[...sym.upper, ...sym.lower.slice(1)].map(([x, y]) => `  ${x.toFixed(6)}  ${y.toFixed(6)}`)].join("\n");
const sel = parseCurveFile(seligText);
ok(sel.ok && sel.format === "selig" && sel.shape.kind === "airfoil" && sel.title === "NACA 0012 de prueba (Selig)", "Selig: se lee como perfil con su título");
if (sel.ok && sel.shape.kind === "airfoil") {
  ok(sel.shape.upper.length === 61 && sel.shape.lower.length === 61, "Selig: se parte en el borde de ataque");
  ok(Math.max(...sel.shape.upper.map((p) => p[1])) > 0.05 && Math.min(...sel.shape.lower.map((p) => p[1])) < -0.05, "Selig: extradós arriba, intradós abajo");
}
const half = 40;
const led = nacaShape(spec("4412"), half, false);
const ledText = ["NACA 4412 (Lednicer)", `${half + 1}.  ${half + 1}.`, "", ...[...led.upper].reverse().map(([x, y]) => `${x.toFixed(6)} ${y.toFixed(6)}`), "", ...led.lower.map(([x, y]) => `${x.toFixed(6)} ${y.toFixed(6)}`)].join("\r\n");
const lr = parseCurveFile(ledText);
ok(lr.ok && lr.format === "lednicer" && lr.shape.kind === "airfoil", "Lednicer: se lee como perfil");
if (lr.ok && lr.shape.kind === "airfoil") {
  near(lr.shape.upper[0][0], 1, 1e-6, "Lednicer: el extradós empieza en el borde de salida");
  ok(lr.shape.upper.length === half + 1 && lr.shape.lower.length === half + 1, "Lednicer: recuentos de cada cara");
  const ins = insertCurve(EMPTY_SKETCH, lr.shape, pl0, { source: "file", name: "naca4412.dat" });
  ok(sketchContours(ins.model).problems.length === 0, "Lednicer: el perfil importado cierra contorno");
}
const csv = parseCurveFile("x,y\n0,0\n10,0\n10,5\n0,5\n0,0\n");
ok(csv.ok && csv.format === "points" && csv.shape.kind === "curve" && csv.shape.closed, "csv: una curva cerrada (acaba donde empieza)");
const open = parseCurveFile("0 0\n1 1\n2 0.5\n3 2\n");
ok(open.ok && open.shape.kind === "curve" && !open.shape.closed, "txt: una curva abierta");
ok(!parseCurveFile("título\n0 0\n1 1\nesto no es un punto\n2 2").ok, "malformado: texto tras los puntos se rechaza");
const bad = parseCurveFile("0 0\n1 1\n2 1e999\n3 2");
ok(!bad.ok && bad.error === "numero" && bad.line === 3, "malformado: un número no finito se rechaza con su línea");
ok(!parseCurveFile("0 0 0\n1 1 1\n").ok, "malformado: tres columnas no son un punto");
ok((parseCurveFile("x".repeat(MAX_FILE_BYTES + 1)) as { error: string }).error === "tamano", "demasiado grande: se rechaza por tamaño");
ok((parseCurveFile("0 0\n", MAX_FILE_BYTES + 1) as { error: string }).error === "tamano", "demasiado grande: se rechaza por los bytes del fichero antes de leerlo");
ok((parseCurveFile(Array.from({ length: 5002 }, (_, i) => `${i} ${i % 7}`).join("\n")) as { error: string }).error === "demasiados", "demasiados puntos: se rechaza");
ok((parseCurveFile("solo un título\n") as { error: string }).error === "sin_puntos", "sin puntos: se rechaza");
ok((parseCurveFile("t\n12. 12.\n0 0\n1 0\n") as { error: string }).error === "lednicer", "Lednicer con recuentos que no cuadran: se rechaza");
ok((parseCurveFile("0 0\n0 0\n0 0\n") as { error: string }).error === "degenerado", "todos los puntos iguales: se rechaza");
const dense = nacaShape(spec("0012"), 400, false);
const denseFile = parseCurveFile([...dense.upper, ...dense.lower.slice(1)].map(([x, y]) => `${x} ${y}`).join("\n"));
ok(denseFile.ok && denseFile.shape.kind === "airfoil" && denseFile.shape.upper.length === MAX_IMPORT_SIDE && denseFile.shape.lower.length === MAX_IMPORT_SIDE, "un perfil muy denso se aclara a 200 puntos por cara");
const dup = parseCurveFile("0 0\n1 0\n1 0\n2 1\n3 1\n");
ok(dup.ok && dup.shape.kind === "curve" && dup.shape.pts.length === 4, "los puntos repetidos seguidos se quitan (OCC no interpola por ellos)");
// La vista previa no toca el boceto.
ok(curvePreview(sym, pl0).length === 3 && curvePreview(nacaShape(spec("0012"), 60, true), pl0).length === 2, "vista previa: las entidades que se insertarían");
// Curva importada reeditable sin guardar el fichero: la inversa recupera los puntos normalizados.
if (lr.ok) {
  const ins = insertCurve(EMPTY_SKETCH, lr.shape, { chord: 50, origin: [3, 4], angle: 15, mirror: false }, { source: "file", name: "naca4412.dat" });
  const got = curveAt(ins.model, ins.ids[0]);
  ok(got !== null && got.shape.kind === "airfoil" && lr.shape.kind === "airfoil" && got.shape.upper.every((p, i) => Math.hypot(p[0] - (lr.shape as { upper: P2[] }).upper[i][0], p[1] - (lr.shape as { upper: P2[] }).upper[i][1]) < 1e-9), "curva importada: se recupera para recolocarla");
}

// 7. Coste: perfiles fijos y un rectángulo libre (resolver, arrastre, contornos y selección).
const bench: string[] = [];
for (const n of [1, 3, 9]) {
  let m = addRect(EMPTY_SKETCH, [-50, -50], [-20, -30]).model;
  for (let k = 0; k < n; k++) m = insertCurve(m, nacaShape(spec("2412"), NACA_DEFAULT_POINTS, false), { chord: 100, origin: [0, k * 30], angle: 0, mirror: false }, meta("2412", "blunt")).model;
  const pts = contourPointTotal(sketchContours(m).contours);
  let t = performance.now();
  const sol = solveSketch(m);
  const tSolve = performance.now() - t;
  t = performance.now();
  const dr = dragPoint(sol.model, "l1.end", [-15, -45]);
  const tDragR = performance.now() - t;
  t = performance.now();
  const sc = sketchContours(dr.model);
  const tCont = performance.now() - t;
  t = performance.now();
  hitTest(dr.model, [40, 3], 0.5);
  const tHit = performance.now() - t;
  t = performance.now();
  sketchStatus(dr.model);
  const tStat = performance.now() - t;
  ok(sol.status.ok && dr.status.ok && sc.problems.length === 0, `${n} perfil(es) + rectángulo: resuelve, arrastra y cierra contornos`);
  ok(sol.model.entities.filter((e) => e.fixed).every((e, i) => JSON.stringify(e.pts ?? [e.a, e.b]) === JSON.stringify(m.entities.filter((x) => x.fixed)[i].pts ?? [m.entities.filter((x) => x.fixed)[i].a, m.entities.filter((x) => x.fixed)[i].b])), `${n} perfil(es): el solver no deforma los perfiles`);
  bench.push(`${n} perfil(es) [${pts} pts]: resolver ${tSolve.toFixed(1)} ms · arrastre ${tDragR.toFixed(1)} ms · contornos ${tCont.toFixed(1)} ms · selección ${tHit.toFixed(1)} ms · estado ${tStat.toFixed(1)} ms`);
  if (n === 9) ok(pts <= MAX_CONTOUR_POINTS, `9 perfiles de ${NACA_DEFAULT_POINTS} puntos por cara caben en el boceto (${pts} ≤ ${MAX_CONTOUR_POINTS})`);
}

// 8. Las etiquetas de curva sobreviven a las ediciones normales (resolver, arrastrar otra cosa,
// cotas ligadas, borrar una entidad ajena), que rehacen el modelo sin un campo `curves`.
{
  let m = addRect(EMPTY_SKETCH, [-50, -50], [-20, -30]).model;
  m = insertCurve(m, nacaShape(spec("4412"), NACA_DEFAULT_POINTS, false), pl0, meta("4412", "blunt")).model;
  m = insertCurve(m, nacaShape(spec("0012"), 60, true), { chord: 50, origin: [0, 40], angle: 5, mirror: false }, meta("0012", "closed")).model;
  m = solveSketch(m).model;
  m = dragPoint(m, "l1.end", [-12, -48]).model;
  m = applyLinks(m, {}).model;
  m = deleteEntities(m, new Set(["l3"]));
  ok(curvesOfModel(m).length === 2, "las curvas siguen siendo curvas tras resolver, arrastrar, ligar y borrar otra entidad");
}

// 9. Cuerda mínima (1 mm) con el máximo de puntos: tras redondear a 1e-6 mm no se juntan puntos.
for (const teMode of [false, true]) {
  const ins = insertCurve(EMPTY_SKETCH, nacaShape(spec("0006"), 150, teMode), { chord: MIN_CHORD, origin: [0, 0], angle: 0, mirror: false }, meta("0006", teMode ? "closed" : "blunt"));
  const f = sketchStepFields(ins.model, sketchContours(ins.model).contours, 0) as unknown as { entities: Array<{ pts?: P2[] }> };
  const distinct = f.entities.every((e) => !e.pts || e.pts.every((p, i) => i === 0 || p[0] !== e.pts![i - 1][0] || p[1] !== e.pts![i - 1][1]));
  ok(distinct && sketchContours(ins.model).problems.length === 0, `NACA 0006 de 1 mm con 150 puntos por cara (${teMode ? "cerrado" : "romo"}): puntos distintos y contorno sin problemas`);
}

// 10. Boceto que llega sólo con contornos (QUO escribió el perfil sin entidades): el editor lo
// reconstruye con splines LIBRES. Se mide su coste; por eso el skill pide entidades fijas.
{
  const ins = insertCurve(EMPTY_SKETCH, nacaShape(spec("2412"), NACA_DEFAULT_POINTS, false), pl0, meta("2412", "blunt"));
  const raw = { op: "sketch", contours: sketchContours(ins.model).contours, entities: [], constraints: [], dimensions: [] };
  const rb = sketchFromContours(raw as unknown as Record<string, unknown>)!;
  let t = performance.now();
  const sol = solveSketch(rb);
  const tSolve = performance.now() - t;
  t = performance.now();
  const dr = dragPoint(sol.model, `${rb.entities[0].id}.start`, [101, 1]);
  const tDragR = performance.now() - t;
  t = performance.now();
  const sc = sketchContours(dr.model);
  const tCont = performance.now() - t;
  ok(rb.entities.some((e) => e.kind === "spline" && !e.fixed) && sol.status.ok && sc.problems.length === 0, "reconstruido desde contornos: splines libres que resuelven y cierran");
  bench.push(`perfil reconstruido desde contornos (splines libres, ${sol.status.dof} GDL): resolver ${tSolve.toFixed(1)} ms · arrastre ${tDragR.toFixed(1)} ms · contornos ${tCont.toFixed(1)} ms`);
}

console.log(`cad-curves: OK (${checks} comprobaciones)`);
for (const b of bench) console.log(`  ${b}`);
