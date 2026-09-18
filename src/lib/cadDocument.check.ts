// Harness ejecutable de `lib/cadDocument.ts` (09-15 Task 1, D-146/D-148/D-149, D-162).
//
// Sin framework de tests (no hay vitest/jest en `frontend/`): aserciones con
// `node:assert/strict` sobre el árbol de juguete del backend (`tests/fixtures/cad/optree_toy.json`,
// copiado inline) y un schema mínimo con la forma de `GET /cad-generators/schema`
// (`optree_schema.$defs[op]["x-cad"].fields` + `catalog`). Lo compila `scripts/check-cad-document.sh`
// con `tsc` a un directorio temporal y lo corre con `node`; NO se importa desde la app.
// Imprime `cad-document: OK` al final; cualquier aserción rota sale con código ≠ 0.
// Desde 09-25 el Test 5 lee además la fixture REAL de `GET /schema`
// (`scripts/harness/fixtures/optree-schema.json`, relativa a `process.cwd()` = `frontend/`)
// para fijar el contrato `workplane.rotate: vector deg` de 09-22 (G5).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CadSchemaResponse, OpTree } from "./cadGenerators";
import {
  MAX_HISTORY,
  addBody,
  addStep,
  createDocument,
  defaultStepFor,
  demoteField,
  derivedParams,
  failureHint,
  findStep,
  hasPreviousStep,
  moveStep,
  nextStepId,
  opFields,
  paramValues,
  pickTarget,
  promoteField,
  redo,
  removeBody,
  removeStep,
  renameParam,
  replaceTree,
  selectStep,
  setParamMeta,
  setParamValue,
  setResultBody,
  setStepEnabled,
  stepSummary,
  stepsSummary,
  toPatch,
  undo,
  updateStep,
} from "./cadDocument";

// ── Fixtures ──────────────────────────────────────────────────────────────────

const TOY: OpTree = {
  optree_schema_version: "1.0",
  bodies: [
    {
      name: "box",
      steps: [
        { op: "workplane", step_id: "wp", plane: "XY" },
        { op: "rect", step_id: "sk1", x_len: 40, y_len: 20 },
        { op: "extrude", step_id: "ex1", distance: 10, promotions: { distance: "altura" } },
        { op: "fillet", step_id: "fi1", selector: 'edges("|Z")', radius: 2 },
      ],
    },
  ],
  result_body: "box",
  param_meta: {
    altura: { min: 5, max: 50, unidad: "mm", descripcion: "Altura de la caja" },
  },
};

function xcad(op: string, category: string, fields: Array<Record<string, unknown>>) {
  return {
    [op]: {
      type: "object",
      "x-cad": {
        category,
        label_key: `cad.ops.${op}`,
        category_key: `cad.categories.${category}`,
        fields,
      },
    },
  };
}

const SCHEMA: CadSchemaResponse = {
  optree_schema_version: "1.0",
  cqgen_schema_version: "1.0",
  cqgen_schema: {},
  catalog: [
    { op: "workplane", category: "workplane", label_key: "cad.ops.workplane", category_key: "cad.categories.workplane" },
    { op: "rect", category: "sketch", label_key: "cad.ops.rect", category_key: "cad.categories.sketch" },
    { op: "circle", category: "sketch", label_key: "cad.ops.circle", category_key: "cad.categories.sketch" },
    { op: "extrude", category: "solid", label_key: "cad.ops.extrude", category_key: "cad.categories.solid" },
    { op: "cut", category: "boolean", label_key: "cad.ops.cut", category_key: "cad.categories.boolean" },
    { op: "fillet", category: "modify", label_key: "cad.ops.fillet", category_key: "cad.categories.modify" },
    { op: "polar_array", category: "pattern", label_key: "cad.ops.polar_array", category_key: "cad.categories.pattern" },
  ],
  optree_schema: {
    $defs: {
      ...xcad("workplane", "workplane", [
        { name: "plane", type: "choice", choices: ["XY", "XZ", "YZ"], default: "XY" },
        { name: "offset", type: "number", unit: "mm", default: 0 },
        { name: "origin", type: "vector", default: null },
        { name: "rotate", type: "vector", unit: "deg", default: [0, 0, 0] },
      ]),
      ...xcad("rect", "sketch", [
        { name: "x_len", type: "number", unit: "mm", min: 0, required: true },
        { name: "y_len", type: "number", unit: "mm", min: 0, required: true },
        { name: "centered", type: "bool", default: true },
      ]),
      ...xcad("circle", "sketch", [{ name: "radius", type: "number", unit: "mm", min: 0, required: true }]),
      ...xcad("extrude", "solid", [
        { name: "distance", type: "number", unit: "mm", required: true },
        { name: "taper", type: "number", unit: "deg", default: null },
        { name: "both", type: "bool", default: false },
        { name: "mode", type: "choice", choices: ["add", "cut"], default: "add" },
      ]),
      ...xcad("cut", "boolean", [{ name: "other_body", type: "body_ref", required: true }]),
      ...xcad("fillet", "modify", [
        { name: "selector", type: "selector", required: true },
        { name: "radius", type: "number", unit: "mm", min: 0, required: true },
      ]),
      ...xcad("polar_array", "pattern", [
        { name: "radius", type: "number", unit: "mm", min: 0, required: true },
        { name: "start_angle", type: "number", unit: "deg", default: 0 },
        { name: "angle", type: "number", unit: "deg", min: 0, max: 360, default: 360 },
        { name: "count", type: "integer", unit: "-", min: 1, max: 1000, required: true },
        { name: "fill", type: "bool", default: true },
        { name: "rotate", type: "bool", default: true },
      ]),
    },
  },
};

const STEP_ID_RE = /^[a-z][a-z0-9_-]{0,31}$/;
const snapshot = (v: unknown) => JSON.parse(JSON.stringify(v));
const ids = (tree: OpTree, body = 0) => tree.bodies[body].steps.map((s) => s.step_id);

function expectKey(fn: () => unknown, key: string) {
  assert.throws(fn, (err: unknown) => err instanceof Error && err.message === key, `esperaba Error(${key})`);
}

// ── Test 1: createDocument + addStep ─────────────────────────────────────────

{
  const doc = createDocument(TOY);
  assert.deepEqual(doc.history, []);
  assert.deepEqual(doc.future, []);
  assert.equal(doc.selectedStepId, null);
  assert.deepEqual(snapshot(doc.tree), snapshot(TOY));
  assert.notEqual(doc.tree, TOY, "createDocument clona el árbol de entrada");

  const before = snapshot(doc);
  const d1 = addStep(doc, "box", { op: "circle", radius: 5 }, "sk1");
  assert.deepEqual(snapshot(doc), before, "addStep es pura");
  assert.deepEqual(ids(d1.tree), ["wp", "sk1", "circle1", "ex1", "fi1"]);
  assert.equal(d1.history.length, 1);
  assert.deepEqual(snapshot(d1.history[0]), snapshot(TOY));
  assert.deepEqual(d1.future, []);
  assert.equal(d1.selectedStepId, "circle1", "el paso añadido queda seleccionado");
  const added = findStep(d1.tree, "circle1");
  assert.ok(added && STEP_ID_RE.test(added.step.step_id));
  assert.equal(added?.step.enabled, true);

  // Al final si no hay `afterStepId`; ids incrementales por op.
  const d2 = addStep(d1, "box", { op: "circle", radius: 7 });
  assert.deepEqual(ids(d2.tree), ["wp", "sk1", "circle1", "ex1", "fi1", "circle2"]);
  assert.equal(nextStepId(d2.tree, "circle"), "circle3");
  assert.equal(nextStepId(d2.tree, "polar_array"), "polar_array1");
  assert.ok(STEP_ID_RE.test(nextStepId(d2.tree, "polar_array")));
  // No colisiona con ids existentes ("ex1" ya existe ⇒ extrude1 sigue libre, pero si existiera saltaría).
  const d3 = addStep(d2, "box", { op: "extrude", step_id: "extrude1", distance: 3 });
  assert.equal(nextStepId(d3.tree, "extrude"), "extrude2");
  // Cuerpo inexistente ⇒ error con clave.
  expectKey(() => addStep(doc, "nope", { op: "circle", radius: 1 }), "cad.tree.unknownBody");
  // `defaultStepFor` construye un paso con los defaults del schema y valores seguros para requeridos.
  const fillet = defaultStepFor(SCHEMA, "fillet", d3.tree);
  assert.equal(fillet.op, "fillet");
  assert.equal(typeof fillet.radius, "number");
  assert.equal(typeof fillet.selector, "string");
  const wp = defaultStepFor(SCHEMA, "workplane", d3.tree);
  assert.equal(wp.plane, "XY");
  assert.equal(wp.offset, 0);
  assert.ok(!("origin" in wp), "los opcionales sin valor no se emiten");
  const cut = defaultStepFor(SCHEMA, "cut", addBody(d3, "tool").tree, "box");
  assert.equal(cut.other_body, "tool", "body_ref toma otro cuerpo del documento");
  const pa = defaultStepFor(SCHEMA, "polar_array", d3.tree);
  assert.equal(pa.count, 1, "integer requerido ⇒ mínimo declarado");
  assert.equal(pa.angle, 360);
  assert.deepEqual(opFields(SCHEMA, "rect").map((f) => f.name), ["x_len", "y_len", "centered"]);
  assert.deepEqual(opFields(SCHEMA, "unknown_kind"), []);
}

// ── Test 2: moveStep / removeStep / updateStep / setStepEnabled / addBody / setResultBody (puras) ─

{
  const doc = createDocument(TOY);
  const before = snapshot(doc);

  const m = moveStep(doc, "fi1", 1);
  assert.deepEqual(ids(m.tree), ["wp", "fi1", "sk1", "ex1"]);
  assert.equal(m.history.length, 1);
  const m2 = moveStep(m, "wp", 99);
  assert.deepEqual(ids(m2.tree), ["fi1", "sk1", "ex1", "wp"], "índice fuera de rango se acota");
  assert.equal(moveStep(doc, "sk1", 1), doc, "mover a su propio índice no cambia nada ni empuja historia");

  const r = removeStep(doc, "sk1");
  assert.deepEqual(ids(r.tree), ["wp", "ex1", "fi1"]);
  assert.equal(r.selectedStepId, null);
  const rs = removeStep(selectStep(doc, "sk1"), "sk1");
  assert.equal(rs.selectedStepId, "wp", "al borrar el seleccionado, se selecciona el anterior");
  expectKey(() => removeStep(doc, "zzz"), "cad.tree.unknownStep");

  const u = updateStep(doc, "ex1", { distance: 25, both: true });
  const ex = findStep(u.tree, "ex1")?.step;
  assert.equal(ex?.distance, 25);
  assert.equal(ex?.both, true);
  assert.deepEqual(ex?.promotions, { distance: "altura" }, "updateStep no toca promociones");
  const u2 = updateStep(u, "ex1", { taper: null });
  assert.ok(!("taper" in (findStep(u2.tree, "ex1")?.step ?? {})), "patch null elimina el campo opcional");

  const e = setStepEnabled(doc, "fi1", false);
  assert.equal(findStep(e.tree, "fi1")?.step.enabled, false);
  assert.equal(setStepEnabled(e, "fi1", false), e, "sin cambio ⇒ mismo doc");

  const b = addBody(doc, "tool");
  assert.deepEqual(b.tree.bodies.map((x) => x.name), ["box", "tool"]);
  assert.equal(b.tree.bodies[1].steps.length, 1, "un cuerpo nunca está vacío: nace con un workplane");
  assert.equal(b.tree.bodies[1].steps[0].op, "workplane");
  assert.ok(STEP_ID_RE.test(b.tree.bodies[1].steps[0].step_id));
  assert.equal(b.tree.result_body, "box", "añadir cuerpo no cambia el resultado");
  expectKey(() => addBody(doc, "box"), "cad.tree.duplicateBodyName");
  expectKey(() => addBody(doc, "1tool"), "cad.tree.invalidBodyName");
  expectKey(() => addBody(doc, "result"), "cad.tree.reservedName");
  expectKey(() => addBody(doc, "class"), "cad.tree.reservedName");
  // 09-24: espejo de RESERVED_SCRIPT_NAMES de spec.py (09-22) — globals/int/float/__builtins__/__name__.
  expectKey(() => addBody(doc, "float"), "cad.tree.reservedName");
  expectKey(() => addBody(doc, "__name__"), "cad.tree.reservedName");
  expectKey(() => addBody(doc, "altura"), "cad.tree.duplicateBodyName");

  const rb = setResultBody(b, "tool");
  assert.equal(rb.tree.result_body, "tool");
  expectKey(() => setResultBody(b, "ghost"), "cad.tree.unknownBody");

  const rm = removeBody(rb, "tool");
  assert.deepEqual(rm.tree.bodies.map((x) => x.name), ["box"]);
  assert.equal(rm.tree.result_body, "box", "si el resultado era el cuerpo borrado, cae al último");
  expectKey(() => removeBody(doc, "box"), "cad.tree.lastBody");

  // Borrar el último paso de un cuerpo secundario elimina el cuerpo; del único cuerpo, deja un workplane.
  const onlyWp = removeStep(removeStep(removeStep(removeStep(doc, "fi1"), "ex1"), "sk1"), "wp");
  assert.equal(onlyWp.tree.bodies.length, 1);
  assert.equal(onlyWp.tree.bodies[0].steps.length, 1);
  assert.equal(onlyWp.tree.bodies[0].steps[0].op, "workplane");
  const toolId = b.tree.bodies[1].steps[0].step_id;
  const gone = removeStep(b, toolId);
  assert.deepEqual(gone.tree.bodies.map((x) => x.name), ["box"]);

  assert.deepEqual(snapshot(doc), before, "ninguna operación muta el documento de entrada");
  assert.deepEqual(snapshot(TOY), snapshot(createDocument(TOY).tree), "el árbol original sigue intacto");
}

// ── Test 3: undo / redo / MAX_HISTORY ────────────────────────────────────────

{
  const doc = createDocument(TOY);
  assert.equal(undo(doc), doc, "undo sin historia devuelve el mismo doc");
  assert.equal(redo(doc), doc, "redo sin futuro devuelve el mismo doc");

  const a = updateStep(doc, "ex1", { distance: 11 });
  const b = updateStep(a, "ex1", { distance: 12 });
  assert.equal(b.history.length, 2);
  const u1 = undo(b);
  assert.equal(findStep(u1.tree, "ex1")?.step.distance, 11);
  assert.equal(u1.history.length, 1);
  assert.equal(u1.future.length, 1);
  const u2 = undo(u1);
  assert.equal(findStep(u2.tree, "ex1")?.step.distance, 10);
  assert.equal(u2.history.length, 0);
  assert.equal(u2.future.length, 2);
  const r1 = redo(u2);
  assert.equal(findStep(r1.tree, "ex1")?.step.distance, 11);
  assert.equal(r1.future.length, 1);
  const r2 = redo(r1);
  assert.equal(findStep(r2.tree, "ex1")?.step.distance, 12);
  assert.deepEqual(snapshot(r2.tree), snapshot(b.tree));
  // Una edición nueva tras deshacer vacía el futuro.
  const branch = updateStep(u1, "ex1", { distance: 99 });
  assert.deepEqual(branch.future, []);
  // La selección no entra en la historia (no es una edición).
  const sel = selectStep(doc, "fi1");
  assert.equal(sel.history.length, 0);
  assert.equal(sel.selectedStepId, "fi1");
  assert.equal(selectStep(sel, "fi1"), sel);

  let d = doc;
  for (let i = 0; i < 20; i++) d = updateStep(d, "ex1", { distance: 10 + i + 1 });
  assert.equal(d.history.length, 20);
  assert.equal(MAX_HISTORY, 200);
  for (let i = 0; i < 250; i++) d = updateStep(d, "ex1", { distance: 100 + i });
  assert.equal(d.history.length, MAX_HISTORY, "MAX_HISTORY acota la historia");
  assert.equal(findStep(d.tree, "ex1")?.step.distance, 349);
}

// ── Test 3b: replaceTree = UNA entrada de historia (09-19, aceptar una propuesta) ──

{
  const doc = updateStep(createDocument(TOY), "ex1", { distance: 11 });
  const proposed: OpTree = JSON.parse(JSON.stringify(TOY));
  proposed.bodies[0].steps.splice(1, 1); // sin sk1
  proposed.bodies[0].steps[2] = { ...proposed.bodies[0].steps[2], radius: 3 }; // fillet r 3
  proposed.bodies[0].steps.push({ op: "chamfer", step_id: "ch1", selector: 'edges(">Z")', length: 1 });
  const sel = selectStep(doc, "sk1");
  const r = replaceTree(sel, proposed);
  assert.equal(r.history.length, doc.history.length + 1, "replaceTree añade UNA entrada de historia");
  assert.deepEqual(r.future, []);
  assert.deepEqual(snapshot(r.tree), snapshot(proposed));
  assert.notEqual(r.tree, proposed, "replaceTree clona el árbol");
  assert.equal(r.selectedStepId, null, "la selección cae si el paso ya no existe");
  assert.equal(replaceTree(selectStep(doc, "fi1"), proposed).selectedStepId, "fi1");
  const u = undo(r);
  assert.deepEqual(snapshot(u.tree), snapshot(sel.tree), "un solo undo devuelve el árbol anterior");
  assert.equal(findStep(u.tree, "ex1")?.step.distance, 11);
  assert.deepEqual(snapshot(redo(u).tree), snapshot(proposed));
}

// ── Test 4: promoteField / demoteField / derivedParams / meta ────────────────

{
  const doc = createDocument(TOY);
  const p = promoteField(doc, "fi1", "radius", { nombre: "r_borde", unidad: "mm", min: 1, max: 5, requerido: true });
  assert.deepEqual(findStep(p.tree, "fi1")?.step.promotions, { radius: "r_borde" });
  assert.deepEqual(p.tree.param_meta?.r_borde, { unidad: "mm", min: 1, max: 5, requerido: true });
  assert.equal(p.history.length, 1);
  assert.equal(findStep(p.tree, "fi1")?.step.radius, 2, "el valor actual se conserva como default");

  expectKey(() => promoteField(doc, "fi1", "radius", { nombre: "1x" }), "cad.params.invalidName");
  expectKey(() => promoteField(doc, "fi1", "radius", { nombre: "d ext" }), "cad.params.invalidName");
  expectKey(() => promoteField(doc, "fi1", "radius", { nombre: "" }), "cad.params.invalidName");
  expectKey(() => promoteField(doc, "fi1", "radius", { nombre: "altura" }), "cad.params.duplicateName");
  expectKey(() => promoteField(doc, "fi1", "radius", { nombre: "box" }), "cad.params.duplicateName");
  expectKey(() => promoteField(doc, "fi1", "radius", { nombre: "cq" }), "cad.params.reservedName");
  expectKey(() => promoteField(doc, "fi1", "radius", { nombre: "params" }), "cad.params.reservedName");
  expectKey(() => promoteField(doc, "fi1", "radius", { nombre: "lambda" }), "cad.params.reservedName");
  // 09-24: espejo de RESERVED_SCRIPT_NAMES de spec.py (09-22): el compilador emite globals()/int()/float.
  expectKey(() => promoteField(doc, "fi1", "radius", { nombre: "globals" }), "cad.params.reservedName");
  expectKey(() => promoteField(doc, "fi1", "radius", { nombre: "int" }), "cad.params.reservedName");
  expectKey(() => promoteField(doc, "fi1", "radius", { nombre: "float" }), "cad.params.reservedName");
  expectKey(() => promoteField(doc, "fi1", "radius", { nombre: "__builtins__" }), "cad.params.reservedName");
  expectKey(() => promoteField(doc, "fi1", "selector", { nombre: "sel" }), "cad.params.notNumeric");
  expectKey(() => promoteField(doc, "nope", "radius", { nombre: "x" }), "cad.tree.unknownStep");

  // derivedParams: promovidos de pasos habilitados, default = valor del campo, unidad por tipo de campo.
  const params = derivedParams(p, SCHEMA);
  assert.deepEqual(
    params.map((x) => [x.nombre, x.unidad, x.default, x.min ?? null, x.max ?? null, x.requerido]),
    [
      ["altura", "mm", 10, 5, 50, true],
      ["r_borde", "mm", 2, 1, 5, true],
    ],
  );
  assert.equal(params[0].descripcion, "Altura de la caja");
  assert.deepEqual(paramValues(p), { altura: 10, r_borde: 2 });
  // Deshabilitar el paso saca su promovido de la spec (espejo de derive_params).
  const off = setStepEnabled(p, "ex1", false);
  assert.deepEqual(derivedParams(off, SCHEMA).map((x) => x.nombre), ["r_borde"]);
  // Unidad por tipo de campo cuando param_meta no la fija (deg del taper).
  const t = promoteField(updateStep(doc, "ex1", { taper: 3 }), "ex1", "taper", { nombre: "desmoldeo" });
  const desm = derivedParams(t, SCHEMA).find((x) => x.nombre === "desmoldeo");
  assert.equal(desm?.unidad, "deg");
  assert.equal(desm?.default, 3);
  assert.equal(desm?.min ?? null, null, "sin rango ⇒ min/max nulos (Badge warn «sin rango»)");
  assert.equal(desm?.requerido, true, "requerido por defecto");

  // setParamValue escribe en todos los campos que promueven el nombre.
  const v = setParamValue(p, "altura", 33);
  assert.equal(findStep(v.tree, "ex1")?.step.distance, 33);
  assert.deepEqual(paramValues(v), { altura: 33, r_borde: 2 });
  expectKey(() => setParamValue(p, "ghost", 1), "cad.params.unknownParam");

  // setParamMeta actualiza rango/unidad/requerido; renameParam renombra promociones y meta.
  const meta = setParamMeta(p, "altura", { min: null, max: 80, requerido: false });
  assert.deepEqual(meta.tree.param_meta?.altura, { unidad: "mm", max: 80, requerido: false, descripcion: "Altura de la caja" });
  // 09-24: la unidad es un token de UNA línea (UNIT_RE, espejo de spec.py 09-22, CR-02): un salto de
  // línea o un espacio se rechazan en cliente con cad.params.invalidUnit, antes de tocar el árbol.
  expectKey(() => setParamMeta(p, "altura", { unidad: "mm\nx = 1" }), "cad.params.invalidUnit");
  expectKey(() => setParamMeta(p, "altura", { unidad: "m m" }), "cad.params.invalidUnit");
  expectKey(() => setParamMeta(p, "altura", { unidad: "" }), "cad.params.invalidUnit");
  expectKey(() => setParamMeta(p, "altura", { unidad: "a".repeat(17) }), "cad.params.invalidUnit");
  expectKey(() => setParamMeta(p, "altura", { unidad: "mm;" }), "cad.params.invalidUnit");
  assert.equal(setParamMeta(p, "altura", { unidad: "µm" }).tree.param_meta?.altura?.unidad, "µm");
  assert.equal(setParamMeta(p, "altura", { unidad: "kg/m^3" }).tree.param_meta?.altura?.unidad, "kg/m^3");
  assert.equal(setParamMeta(p, "altura", { unidad: "%" }).tree.param_meta?.altura?.unidad, "%");
  assert.equal(setParamMeta(p, "altura", { unidad: "N·m" }).tree.param_meta?.altura?.unidad, "N·m");
  assert.equal(setParamMeta(p, "altura", { unidad: "°" }).tree.param_meta?.altura?.unidad, "°");
  // null borra la unidad (no pasa por UNIT_RE).
  assert.ok(!("unidad" in (setParamMeta(p, "altura", { unidad: null }).tree.param_meta?.altura ?? {})));
  const rn = renameParam(p, "altura", "h_total");
  assert.deepEqual(findStep(rn.tree, "ex1")?.step.promotions, { distance: "h_total" });
  assert.ok(rn.tree.param_meta && "h_total" in rn.tree.param_meta && !("altura" in rn.tree.param_meta));
  assert.equal(renameParam(p, "altura", "altura"), p, "renombrar al mismo nombre no cambia nada");
  expectKey(() => renameParam(p, "altura", "r_borde"), "cad.params.duplicateName");
  expectKey(() => renameParam(p, "altura", "9"), "cad.params.invalidName");

  // demoteField deja el valor actual como constante y limpia la meta huérfana.
  const d = demoteField(v, "ex1", "distance");
  assert.deepEqual(findStep(d.tree, "ex1")?.step.promotions ?? {}, {});
  assert.equal(findStep(d.tree, "ex1")?.step.distance, 33);
  assert.ok(!("altura" in (d.tree.param_meta ?? {})));
  assert.deepEqual(derivedParams(d, SCHEMA).map((x) => x.nombre), ["r_borde"]);
  assert.equal(demoteField(doc, "fi1", "radius"), doc, "despromover un campo no promovido no cambia nada");
}

// ── Test 5: stepsSummary / toPatch ───────────────────────────────────────────

{
  const doc = createDocument(TOY);
  const rows = stepsSummary(doc, SCHEMA);
  assert.deepEqual(
    rows.map((r) => [r.step_id, r.op, r.label_key, r.category, r.summary]),
    [
      ["wp", "workplane", "cad.ops.workplane", "workplane", "XY"],
      ["sk1", "rect", "cad.ops.rect", "sketch", "40 mm × 20 mm"],
      ["ex1", "extrude", "cad.ops.extrude", "solid", "10 mm"],
      ["fi1", "fillet", "cad.ops.fillet", "modify", 'edges("|Z") · r 2 mm'],
    ],
  );
  assert.deepEqual(rows.map((r) => r.promoted), [0, 0, 1, 0]);
  assert.deepEqual(rows.map((r) => r.n), [1, 2, 3, 4]);
  assert.deepEqual(rows.map((r) => r.body), ["box", "box", "box", "box"]);
  assert.deepEqual(rows.map((r) => r.enabled), [true, true, true, true]);

  const circ = addStep(doc, "box", { op: "circle", radius: 12 }, "sk1");
  const circRow = stepsSummary(circ, SCHEMA).find((r) => r.op === "circle");
  assert.equal(circRow?.summary, "Ø 24 mm");
  const cutStep = addStep(addBody(circ, "tool"), "box", { op: "cut", other_body: "tool" });
  const cutRow = stepsSummary(cutStep, SCHEMA).find((r) => r.op === "cut");
  assert.equal(cutRow?.summary, "tool");
  const ext = updateStep(doc, "ex1", { mode: "cut", distance: -4.5 });
  assert.equal(stepsSummary(ext, SCHEMA).find((r) => r.op === "extrude")?.summary, "−4.5 mm · cut");
  // Op desconocido para esta versión: label_key/category del schema si existe, si no `cad.ops.<op>` y resumen genérico.
  const weird = addStep(doc, "box", { op: "helix_unknown", path: "p", scale: 2 });
  const wrow = stepsSummary(weird, SCHEMA).find((r) => r.op === "helix_unknown");
  assert.equal(wrow?.label_key, "cad.ops.helix_unknown");
  assert.equal(wrow?.category, null);
  assert.equal(wrow?.summary, "path p · scale 2");
  // Slice final (09-17, D-158): resúmenes de sweep · loft · spline · thread (unidades del schema, mm por defecto).
  const adv = addStep(
    addStep(
      addStep(
        addStep(doc, "box", { op: "sweep", path_plane: "XZ", path_points: [[0, 0], [20, 20], [40, 10]], is_frenet: true }),
        "box",
        { op: "loft", offset: 30, profile_kind: "rect", x_len: 20, y_len: 20, ruled: false },
      ),
      "box",
      { op: "spline", points: [[0, 0], [10, 5], [20, 0], [10, -8]], periodic: true },
    ),
    "box",
    { op: "thread", pitch: 2, height: 20, radius: 10, profile_sides: 3, profile_size: 1.6, lefthand: true },
  );
  const advRows = new Map(stepsSummary(adv, SCHEMA).map((r) => [r.op, r.summary]));
  assert.equal(advRows.get("sweep"), "XZ · 3 pts · frenet");
  assert.equal(advRows.get("loft"), "+30 mm · 20 mm × 20 mm");
  assert.equal(advRows.get("spline"), "4 pts · periodic");
  assert.equal(advRows.get("thread"), "p 2 mm · h 20 mm · r 10 mm · LH");
  const loftCircle = updateStep(adv, stepsSummary(adv, SCHEMA).find((r) => r.op === "loft")!.step_id, {
    profile_kind: "circle",
    radius: 5,
    ruled: true,
  });
  assert.equal(stepsSummary(loftCircle, SCHEMA).find((r) => r.op === "loft")?.summary, "+30 mm · Ø 10 mm · ruled");

  // 09-25 (G5, D-158): plano girado ⇒ `∠ (rx, ry, rz)°`; con cero o sin `rotate` el resumen es el de siempre.
  const wpBase = { op: "workplane", step_id: "wp", plane: "XY", offset: 5 };
  assert.equal(stepSummary(SCHEMA, wpBase), "XY · +5 mm");
  assert.equal(stepSummary(SCHEMA, { ...wpBase, rotate: [0, 0, 0] }), "XY · +5 mm", "rotate cero no cambia el resumen");
  assert.equal(stepSummary(SCHEMA, { ...wpBase, rotate: null }), "XY · +5 mm", "rotate null (VectorField vaciado) no cambia el resumen");
  const rotated = stepSummary(SCHEMA, { ...wpBase, rotate: [0, 90, 0] });
  assert.equal(rotated, "XY · +5 mm · ∠ (0, 90, 0)°");
  assert.ok(rotated.includes("∠") && rotated.includes("90"));
  assert.equal(stepSummary(SCHEMA, { op: "workplane", step_id: "wp", plane: "XZ", rotate: [-30, 0, 12.5] }), "XZ · ∠ (−30, 0, 12.5)°");
  assert.equal(stepSummary(null, { ...wpBase, rotate: [0, 90, 0] }), "XY · +5 mm · ∠ (0, 90, 0)°", "sin schema la unidad cae a °");

  // Fixture REAL de GET /schema (scripts/harness/fixtures/optree-schema.json, regenerada con
  // gen-optree-schema.py): el contrato backend → frontend de 09-22 queda bajo prueba aquí también.
  const real: CadSchemaResponse = JSON.parse(readFileSync(join(process.cwd(), "scripts/harness/fixtures/optree-schema.json"), "utf8"));
  const realRotate = opFields(real, "workplane").find((f) => f.name === "rotate");
  assert.ok(realRotate, "el schema real declara workplane.rotate");
  assert.equal(realRotate.type, "vector");
  assert.equal(realRotate.unit, "deg");
  assert.deepEqual(realRotate.default, [0, 0, 0]);
  const realWp = defaultStepFor(real, "workplane", doc.tree);
  assert.deepEqual(realWp.rotate, [0, 0, 0], "defaultStepFor con el schema real incluye rotate cero");
  assert.equal(stepSummary(real, { ...realWp, plane: "XY", offset: 5, rotate: [0, 90, 0] }), "XY · +5 mm · ∠ (0, 90, 0)°");
  assert.equal(stepSummary(real, realWp), "XY", "el default real (rotate cero) resume como antes");

  const patch = toPatch(doc);
  assert.deepEqual(Object.keys(patch), ["optree"]);
  assert.deepEqual(snapshot(patch.optree), snapshot(TOY));
  assert.notEqual(patch.optree, doc.tree, "toPatch entrega una copia");
}

// ── Test 7 (09-26, G3, CAD-24/D-159): pickTarget / hasPreviousStep ──────────────────────
// La affordance «Seleccionar cara» del visor deriva SIEMPRE de `pickTarget(doc, schema)`:
// una sola verdad, pura, sin DOM. Los cuatro estados y la regla «paso habilitado ANTES en su
// cuerpo» (movida aquí desde CadEditor) quedan fijados con el árbol de juguete.

{
  const doc = createDocument(TOY);
  assert.deepEqual(pickTarget(doc, SCHEMA), { kind: "no_step" }, "sin selección ⇒ no_step");
  assert.deepEqual(
    pickTarget({ ...doc, selectedStepId: "nope" }, SCHEMA),
    { kind: "no_step" },
    "paso seleccionado inexistente ⇒ no_step",
  );
  assert.deepEqual(
    pickTarget(selectStep(doc, "ex1"), SCHEMA),
    { kind: "no_selector", stepId: "ex1", op: "extrude" },
    "extrude no tiene campo selector",
  );
  assert.deepEqual(
    pickTarget(selectStep(doc, "wp"), SCHEMA),
    { kind: "no_selector", stepId: "wp", op: "workplane" },
    "workplane tampoco: no_selector gana a no_previous",
  );
  assert.deepEqual(
    pickTarget(selectStep(doc, "fi1"), SCHEMA),
    { kind: "ready", stepId: "fi1", field: "selector" },
    "fillet con extrude antes ⇒ ready",
  );
  assert.deepEqual(
    pickTarget(selectStep(doc, "fi1"), null),
    { kind: "no_selector", stepId: "fi1", op: "fillet" },
    "sin schema no se conocen los campos ⇒ no_selector",
  );
  assert.deepEqual(pickTarget(selectStep(doc, "fi1"), undefined), { kind: "no_selector", stepId: "fi1", op: "fillet" });

  // Un cuerpo cuyo ÚNICO paso es el fillet: no hay geometría previa que clicar.
  const lonely = selectStep(
    createDocument({
      optree_schema_version: "1.0",
      bodies: [{ name: "b", steps: [{ op: "fillet", step_id: "fi1", selector: 'edges("|Z")', radius: 1 }] }],
      result_body: "b",
      param_meta: {},
    }),
    "fi1",
  );
  assert.deepEqual(pickTarget(lonely, SCHEMA), { kind: "no_previous", stepId: "fi1", field: "selector" });

  // El paso previo deshabilitado no cuenta (y sin otro anterior ⇒ no_previous).
  const prevOff = selectStep(
    createDocument({
      optree_schema_version: "1.0",
      bodies: [
        {
          name: "b",
          steps: [
            { op: "extrude", step_id: "ex1", distance: 10, enabled: false },
            { op: "fillet", step_id: "fi1", selector: 'edges("|Z")', radius: 1 },
          ],
        },
      ],
      result_body: "b",
      param_meta: {},
    }),
    "fi1",
  );
  assert.deepEqual(pickTarget(prevOff, SCHEMA), { kind: "no_previous", stepId: "fi1", field: "selector" });
  assert.equal(hasPreviousStep(prevOff.tree, "fi1"), false, "un paso previo deshabilitado no es paso previo");
  // Deshabilitar el extrude del árbol de juguete deja `rect` como previo habilitado ⇒ sigue ready.
  const exOff = setStepEnabled(selectStep(doc, "fi1"), "ex1", false);
  assert.deepEqual(pickTarget(exOff, SCHEMA), { kind: "ready", stepId: "fi1", field: "selector" });

  assert.equal(hasPreviousStep(doc.tree, "fi1"), true);
  assert.equal(hasPreviousStep(doc.tree, "sk1"), true);
  assert.equal(hasPreviousStep(doc.tree, "wp"), false, "el primer paso no tiene previo");
  assert.equal(hasPreviousStep(doc.tree, "nope"), false, "paso inexistente ⇒ false");
  // El paso previo se busca en SU cuerpo, no en el documento entero.
  const twoBodies = createDocument({
    ...snapshot(TOY),
    bodies: [
      ...snapshot(TOY).bodies,
      { name: "other", steps: [{ op: "fillet", step_id: "fi2", selector: 'edges("|Z")', radius: 1 }] },
    ],
  });
  assert.equal(hasPreviousStep(twoBodies.tree, "fi2"), false, "el previo se busca dentro del mismo cuerpo");
  assert.deepEqual(pickTarget(selectStep(twoBodies, "fi2"), SCHEMA), { kind: "no_previous", stepId: "fi2", field: "selector" });
  assert.deepEqual(snapshot(doc), snapshot(createDocument(TOY)), "pickTarget/hasPreviousStep son puras");
}

// ── Test 8 (09-27, checkpoint 5.4/6/7: fillet/chamfer «BRep_API: command not done») ─────────
// Con el schema REAL, `defaultStepFor` daba radius/length/thickness = 10 mm a fillet/chamfer/shell
// (min 0 ⇒ fallback 10): sobre la caja del checkpoint (40×20×10) o la brida (10 de espesor) OCCT
// no puede construir un redondeo de 10 mm y el paso nace en rojo. Los ops `modify` nacen a 1 mm;
// los demás numéricos sin default siguen en 10 (extrude/circle/rect).
{
  const real: CadSchemaResponse = JSON.parse(readFileSync(join(process.cwd(), "scripts/harness/fixtures/optree-schema.json"), "utf8"));
  const doc = createDocument(TOY);
  assert.equal(defaultStepFor(real, "fillet", doc.tree).radius, 1, "fillet nace con 1 mm, no 10");
  assert.equal(defaultStepFor(real, "chamfer", doc.tree).length, 1, "chamfer nace con 1 mm");
  assert.ok(!("length2" in defaultStepFor(real, "chamfer", doc.tree)), "length2 opcional no se emite");
  assert.equal(defaultStepFor(real, "shell", doc.tree).thickness, 1, "shell nace con 1 mm");
  assert.equal(defaultStepFor(real, "extrude", doc.tree).distance, 10, "extrude sigue en 10");
  assert.equal(defaultStepFor(real, "circle", doc.tree).radius, 10, "circle sigue en 10");
  assert.equal(defaultStepFor(real, "rect", doc.tree).x_len, 10);
  assert.equal(defaultStepFor(real, "fillet", doc.tree).selector, 'faces(">Z")');

  // Pista accionable cuando OCCT rechaza un fillet/chamfer (radio demasiado grande para la
  // geometría o aristas de costura en el selector): sólo para los ops modify y sólo con los
  // mensajes de OCCT que significan eso.
  assert.equal(failureHint("fillet", "BRep_API: command not done"), "cad.editor.modifyHint");
  assert.equal(failureHint("chamfer", "OCP.OCP.StdFail.StdFail_NotDone: BRep_API: command not done"), "cad.editor.modifyHint");
  assert.equal(failureHint("fillet", "There are no suitable edges for chamfer or fillet"), "cad.editor.modifyHint");
  assert.equal(failureHint("shell", "BRep_API: command not done"), "cad.editor.modifyHint");
  assert.equal(failureHint("extrude", "BRep_API: command not done"), null, "sólo ops modify");
  assert.equal(failureHint("fillet", "name 'x' is not defined"), null, "sólo los mensajes de OCCT");
  assert.equal(failureHint("fillet", ""), null);
  assert.equal(failureHint(undefined, "BRep_API: command not done"), null);
}

console.log("cad-document: OK");
