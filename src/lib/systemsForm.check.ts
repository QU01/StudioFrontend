// Arnés ejecutable de `lib/systemsForm.ts` (17-11 Tarea 1; D-333, D-334, D-335).
//
// Sin framework de tests: aserciones con `node:assert/strict` sobre una spec de juguete inline que
// trae TODOS los campos que el formulario no edita (owner, base_cfg y huella de la hoja, rationale,
// source.doi, regla y asignaciones[].unidad, metadatos, qois_sistema, hooks, margins_policy y
// risks). Lo compila `scripts/check-systems-form.sh` con `tsc` a un directorio temporal y lo corre
// con `node`; NO se importa desde la app. Imprime `systems-form: OK` al final.

import assert from "node:assert/strict";
import type { Finding, SystemDiff, SystemSpecJson } from "./systemsTypes";
import {
  diffRowsBySection,
  draftKey,
  emptyForm,
  fieldDomId,
  findingsByStep,
  formDraftKey,
  formFromSpec,
  locateField,
  parseDraft,
  preservedFields,
  serializeDraft,
  shapeErrors,
  specFromForm,
  type SystemForm,
} from "./systemsForm";

/** JSON canónico: claves ordenadas a cualquier profundidad (como el SHA-256 del registro). */
function canon(value: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v as Record<string, unknown>).sort()) out[k] = sort((v as Record<string, unknown>)[k]);
      return out;
    }
    return v;
  };
  return JSON.stringify(sort(value));
}

function toySpec(): SystemSpecJson {
  return {
    sys_schema_version: "1.0",
    nombre: "Sistema de juguete",
    descripcion: "Para el arnés",
    metadatos: { programa: "X", etiquetas: ["a", "b"] },
    product_tree: [
      { id: "sis", nombre: "Sistema", nivel: "sistema", parent_id: null, component: null, trl: 4, owner: "Ana" },
      {
        id: "comp_a",
        nombre: "Comp A",
        nivel: "componente",
        parent_id: "sis",
        component: { kind: "phy_model", model_id: "phy-rp", base_cfg: { p_c: 70 }, huella: { manifest_sha256: "a".repeat(64) } },
        trl: null,
        owner: null,
      },
      {
        id: "comp_b",
        nombre: "Comp B",
        nivel: "componente",
        parent_id: "sis",
        component: { kind: "domain_model", ref: "dm@1.0.0" },
        trl: 6,
        owner: "Luis",
      },
    ],
    requirements: [
      {
        id: "REQ-SYS",
        texto: "Empuje",
        parent_id: null,
        allocated_to: ["sis"],
        tipo: "rendimiento",
        quantity: { qoi: "F", output_path: null, op: ">=", value: 1200.5, unit: "N", tol: 0.01 },
        metodo: "A",
        rationale: "Lo pide la misión",
        source: { cita: "SRD §3", doi: "10.1000/xyz", url: null },
        kpp: true,
        threshold: 1000,
        objective: 1500,
      },
      {
        id: "REQ-A",
        texto: "Masa",
        parent_id: "REQ-SYS",
        allocated_to: ["comp_a"],
        tipo: "restriccion",
        quantity: null,
        metodo: "I",
        rationale: "",
        source: { cita: "derivado" },
        kpp: false,
        threshold: null,
        objective: null,
      },
    ],
    interfaces: [
      {
        id: "IF-1",
        nombre: "Gas",
        descripcion: "",
        from_node: "comp_a",
        to_node: "comp_b",
        variables: [
          { nombre: "p3", from_output: "out.p", to_input: "in.p", unit: "Pa", tol: 1e-3 },
          { nombre: "T3", from_output: "out.T", to_input: "in.T", unit: "K", tol: null },
        ],
      },
    ],
    budgets: [
      {
        id: "BUD-M",
        parametro: "masa",
        unit: "kg",
        total: 50,
        contingencia_pct: 10,
        regla: "suma",
        asignaciones: [
          { node_id: "comp_a", valor: 20, unidad: "kg" },
          { node_id: "comp_b", valor: 15.25, unidad: null },
        ],
      },
    ],
    qois_sistema: [{ nombre: "eta", unidad: "1", descripcion: "" }],
    allocation_src: "def allocate(spec):\n    return {}\n",
    integration_src: null,
    margins_policy: { defecto_pct: 5, por_trl: { "4": 10 }, por_gate: {} },
    risks: [{ id: "RSK-1", descripcion: "fuga", p: 2, i: 3, node_id: "comp_a", req_id: null, estado: "abierto" }],
  };
}

const ORIGIN = { version: "1.0.0", sha256: "b".repeat(64), publishedAt: "2026-11-01T10:00:00Z" };
const load = (s: SystemSpecJson = toySpec()): SystemForm => formFromSpec(s, ORIGIN, "toy", "1.1.0");

// ── Ida y vuelta canónica (T-17-39) ──────────────────────────────────────────

{
  const form = load();
  assert.equal(form.registryName, "toy");
  assert.equal(form.version, "1.1.0");
  assert.deepEqual(form.origin, ORIGIN);
  assert.equal(canon(specFromForm(form)), canon(toySpec()), "ida y vuelta sin cambios = JSON canónico original");

  // Spec escueta (sin descripcion ni budgets, requisito sin kpp/threshold/quantity, nodo sin trl):
  // tampoco añade claves.
  const sparse: SystemSpecJson = {
    nombre: "Escueto",
    product_tree: [{ id: "sis", nombre: "S", nivel: "sistema", parent_id: null }],
    requirements: [{ id: "R1", texto: "t", tipo: "rendimiento", metodo: "T", source: { cita: "c" } }],
    interfaces: [],
  };
  assert.equal(canon(specFromForm(load(sparse))), canon(sparse), "spec escueta sin claves añadidas");

  // Pasar por el borrador (JSON) no cambia nada.
  const back = parseDraft(serializeDraft(form));
  assert.ok(back);
  assert.equal(canon(specFromForm(back)), canon(toySpec()));
}

// ── Hoja: cambiar de tipo descarta base_cfg y huella; vacía → null ───────────

{
  const form = load();
  form.tree[1].values.leafKind = "domain_model";
  form.tree[1].values.leafRef = "motor@2.0.0";
  const out = specFromForm(form);
  assert.deepEqual(out.product_tree[1].component, { kind: "domain_model", ref: "motor@2.0.0" });
  assert.equal(out.product_tree[1].owner, null, "el resto de la fila se conserva");

  form.tree[1].values.leafKind = "";
  assert.equal(specFromForm(form).product_tree[1].component, null);

  // Mismo tipo y mismo model_id: conserva base_cfg y huella.
  const keep = load();
  const kept = specFromForm(keep).product_tree[1].component as Record<string, unknown>;
  assert.equal(kept.model_id, "phy-rp");
  assert.deepEqual(kept.base_cfg, { p_c: 70 });
  assert.deepEqual(kept.huella, { manifest_sha256: "a".repeat(64) });

  // Mismo tipo, otro model_id (CR-01): base_cfg y huella eran del modelo anterior → se descartan.
  const other = load();
  other.tree[1].values.leafRef = "phy-ct";
  assert.deepEqual(specFromForm(other).product_tree[1].component, { kind: "phy_model", model_id: "phy-ct" });
  // Ni siquiera pasando por otro tipo y volviendo a phy_model se recuperan.
  other.tree[1].values.leafKind = "domain_model";
  other.tree[1].values.leafKind = "phy_model";
  assert.deepEqual(specFromForm(other).product_tree[1].component, { kind: "phy_model", model_id: "phy-ct" });
  // Volver al model_id original sí recupera la hoja original intacta.
  other.tree[1].values.leafRef = "phy-rp";
  assert.deepEqual(specFromForm(other).product_tree[1].component, toySpec().product_tree[1].component);

  // domain_model: otro ref descarta los campos que dependían del anterior.
  const dmSpec = toySpec();
  dmSpec.product_tree[2] = { ...dmSpec.product_tree[2], component: { kind: "domain_model", ref: "dm@1.0.0", extra: 1 } };
  const dm = load(dmSpec);
  assert.deepEqual(specFromForm(dm).product_tree[2].component, { kind: "domain_model", ref: "dm@1.0.0", extra: 1 });
  dm.tree[2].values.leafRef = "dm@2.0.0";
  assert.deepEqual(specFromForm(dm).product_tree[2].component, { kind: "domain_model", ref: "dm@2.0.0" });
}

// ── Editar el id conserva el resto de la fila ────────────────────────────────

{
  const form = load();
  form.tree[2].values.id = "comp_c";
  form.requirements[0].values.id = "REQ-SYS-2";
  form.budgets[0].values.total = "60";
  const out = specFromForm(form);
  assert.deepEqual(out.product_tree[2], { ...toySpec().product_tree[2], id: "comp_c" });
  assert.equal(out.requirements[0].rationale, "Lo pide la misión");
  assert.deepEqual(out.requirements[0].source, { cita: "SRD §3", doi: "10.1000/xyz", url: null });
  assert.equal(out.budgets![0].regla, "suma");
  assert.equal(out.budgets![0].total, 60);
  assert.equal(out.budgets![0].asignaciones[0].unidad, "kg");

  // Sin cantidad → quantity null; cita nueva conserva doi.
  form.requirements[0].values.hasQuantity = false;
  form.requirements[0].values.cita = "SRD §4";
  const out2 = specFromForm(form);
  assert.equal(out2.requirements[0].quantity, null);
  assert.deepEqual(out2.requirements[0].source, { cita: "SRD §4", doi: "10.1000/xyz", url: null });
}

// ── Campos que se conservan sin editar ───────────────────────────────────────

{
  const form = load();
  const p = preservedFields(form);
  const [t0, t1] = form.tree.map((r) => r.key);
  assert.ok(p.tree[t0].includes("owner"));
  assert.ok(p.tree[t1].includes("component.base_cfg"));
  assert.ok(p.tree[t1].includes("component.huella"));
  const r0 = form.requirements[0].key;
  assert.ok(p.requirements[r0].includes("rationale"));
  assert.ok(p.requirements[r0].includes("source.doi"));
  assert.ok(p.budgets[form.budgets[0].key].includes("regla"));
  assert.ok(p.budgets[form.budgets[0].key].includes("asignaciones[comp_a].unidad"));
  for (const k of ["metadatos", "risks", "qois_sistema", "allocation_src", "margins_policy"]) {
    assert.ok(p.spec.includes(k), `spec conserva ${k}`);
  }
  assert.ok(!p.spec.includes("integration_src"), "un hook nulo no se lista");
  assert.ok(!p.spec.includes("nombre"), "lo que edita el formulario no se lista");
  // Al cambiar el model_id (mismo tipo), base_cfg y huella dejan de conservarse (CR-01).
  form.tree[1].values.leafRef = "phy-ct";
  assert.ok(!(preservedFields(form).tree[t1] ?? []).includes("component.base_cfg"));
  assert.ok(!(preservedFields(form).tree[t1] ?? []).includes("component.huella"));
  form.tree[1].values.leafRef = "phy-rp";
  assert.ok(preservedFields(form).tree[t1].includes("component.base_cfg"));
  // Al cambiar el tipo de hoja, base_cfg deja de conservarse.
  form.tree[1].values.leafKind = "domain_model";
  assert.ok(!(preservedFields(form).tree[t1] ?? []).includes("component.base_cfg"));
  // Un formulario nuevo no conserva nada.
  assert.deepEqual(preservedFields(emptyForm()).spec, []);
}

// ── Localizar hallazgos ──────────────────────────────────────────────────────

{
  const form = load();
  const a = locateField("requirements.1.source", form);
  assert.ok(a);
  assert.equal(a.step, 2);
  assert.equal(a.section, "requirements");
  assert.equal(a.rowKey, form.requirements[1].key);
  assert.equal(a.field, "cita");
  assert.equal(a.domId, fieldDomId("requirements", form.requirements[1].key, "cita"));

  const b = locateField("requirements[REQ-A].parent_id", form);
  assert.ok(b);
  assert.equal(b.rowKey, form.requirements[1].key);
  assert.equal(b.field, "parent_id");

  const c = locateField("product_tree[comp_a].component", form);
  assert.ok(c);
  assert.equal(c.step, 1);
  assert.equal(c.section, "tree");
  assert.equal(c.rowKey, form.tree[1].key);
  assert.equal(c.field, "leafKind");

  const d = locateField("interfaces[IF-1].variables[p3].unit", form);
  assert.ok(d);
  assert.equal(d.step, 3);
  assert.equal(d.rowKey, form.interfaces[0].key);
  assert.equal(d.subRowKey, form.interfaces[0].values.variables[0].key);
  assert.equal(d.field, "unit");
  assert.equal(d.domId, fieldDomId("interfaces", form.interfaces[0].values.variables[0].key, "unit"));

  const e = locateField("name", form);
  assert.ok(e);
  assert.equal(e.step, 1);
  assert.equal(e.section, "general");
  assert.equal(e.field, "registryName");

  assert.equal(locateField("version", form)?.step, 5);
  assert.equal(locateField("budgets.0.asignaciones.1.valor", form)?.subRowKey, form.budgets[0].values.asignaciones[1].key);
  assert.equal(locateField("budgets[BUD-M].asignaciones[comp_b].valor", form)?.field, "valor");
  assert.equal(locateField("hooks.x", form), null);
  assert.equal(locateField("requirements[NO-EXISTE].texto", form), null);
  assert.equal(locateField("requirements.9.texto", form), null);
}

// ── Errores de forma en el cliente ───────────────────────────────────────────

{
  const form = load();
  assert.deepEqual(shapeErrors(form), {}, "la baseline copiada no tiene errores de forma");
  form.general.nombre = "";
  form.budgets[0].values.total = "abc";
  form.tree[0].values.trl = "Infinity";
  form.requirements[1].values.value = "";
  const errs = shapeErrors(form);
  assert.equal(errs[fieldDomId("general", "main", "nombre")], "required");
  assert.equal(errs[fieldDomId("budgets", form.budgets[0].key, "total")], "number");
  assert.equal(errs[fieldDomId("tree", form.tree[0].key, "trl")], "number");
  assert.equal(errs[fieldDomId("requirements", form.requirements[1].key, "value")], undefined, "sin cantidad no se mira");

  form.requirements[1].values.hasQuantity = true;
  assert.equal(shapeErrors(form)[fieldDomId("requirements", form.requirements[1].key, "value")], "required");
  form.requirements[1].values.value = "x";
  assert.equal(shapeErrors(form)[fieldDomId("requirements", form.requirements[1].key, "value")], "number");

  // 17-12: una interfaz sin variables es un error de forma (el esquema exige al menos una).
  assert.ok(form.interfaces.length > 0, "la baseline de prueba trae interfaces");
  const ifKey = form.interfaces[0].key;
  assert.equal(shapeErrors(form)[fieldDomId("interfaces", ifKey, "variables")], undefined);
  form.interfaces[0].values.variables = [];
  assert.equal(shapeErrors(form)[fieldDomId("interfaces", ifKey, "variables")], "required");
}

// ── Borrador ─────────────────────────────────────────────────────────────────

{
  assert.equal(draftKey(null, null), "quasar.systems.draft.v1:__new__:scratch");
  assert.equal(draftKey("toy", "1.0.0"), "quasar.systems.draft.v1:toy:1.0.0");
  const form = load();
  assert.equal(formDraftKey(form), "quasar.systems.draft.v1:toy:1.0.0");
  assert.equal(formDraftKey({ ...emptyForm(), registryName: "nuevo" }), "quasar.systems.draft.v1:__new__:scratch");
  assert.equal(parseDraft(JSON.stringify({ schema: 2, form })), null);
  assert.equal(parseDraft("{no es json"), null);
  assert.equal(parseDraft(JSON.stringify({ schema: 1, form: { nada: true } })), null);
  assert.deepEqual(parseDraft(serializeDraft(form)), form);
}

// ── Hallazgos por paso ───────────────────────────────────────────────────────

{
  const form = load();
  const f = (campo: string): Finding => ({ campo, regla: "r", mensaje: "m" });
  const by = findingsByStep({ errors: [f("requirements[REQ-A].parent_id"), f("hooks.x")], warnings: [f("product_tree.1.trl")] }, form);
  assert.deepEqual(by[2], { errors: 1, warnings: 0 });
  assert.deepEqual(by[5], { errors: 1, warnings: 0 });
  assert.deepEqual(by[1], { errors: 0, warnings: 1 });
  assert.deepEqual(by[3], { errors: 0, warnings: 0 });
}

// ── Diff por sección ─────────────────────────────────────────────────────────

{
  const base = toySpec();
  const draft = toySpec();
  draft.requirements = [
    { ...draft.requirements[0], texto: "Empuje neto" },
    { id: "REQ-N", texto: "Nuevo", tipo: "rendimiento", metodo: "T", source: { cita: "c" } },
  ];
  const diff: SystemDiff = {
    secciones: {
      requirements: {
        added: ["REQ-N"],
        removed: ["REQ-A"],
        modified: [{ id: "REQ-SYS", cambios: [{ campo: "texto", antes: "Empuje", despues: "Empuje neto", unidad: null }] }],
      },
      product_tree: { added: [], removed: [], modified: [] },
    },
    resumen: { added: 1, removed: 1, modified: 1 },
    sin_cambios: false,
  };
  const rows = diffRowsBySection(diff, base, draft);
  const req = rows.find((r) => r.section === "requirements");
  assert.ok(req);
  assert.deepEqual(req.added, [{ id: "REQ-N", text: "Nuevo" }]);
  assert.deepEqual(req.removed, [{ id: "REQ-A", text: "Masa" }]);
  assert.equal(req.modified[0].id, "REQ-SYS");
  assert.equal(req.modified[0].text, "Empuje neto");
  assert.deepEqual(req.modified[0].changes, [{ campo: "texto", antes: "Empuje", despues: "Empuje neto", unidad: null }]);
  assert.deepEqual(
    rows.map((r) => r.section),
    ["general", "tree", "requirements", "interfaces", "budgets"],
    "las cinco secciones editables siempre, en orden",
  );
  const tree = rows.find((r) => r.section === "tree");
  assert.equal(tree?.added.length, 0);
}

// ── Formulario vacío ─────────────────────────────────────────────────────────

{
  const out = specFromForm(emptyForm());
  assert.deepEqual(out, { nombre: "", descripcion: "", product_tree: [], requirements: [], interfaces: [], budgets: [] });
}

console.log("systems-form: OK");
