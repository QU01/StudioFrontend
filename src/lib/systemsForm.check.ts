// Arnés ejecutable de `lib/systemsForm.ts` (17-11 Tarea 1; D-333, D-334, D-335; 19-05 para la 1.1).
//
// Sin framework de tests: aserciones con `node:assert/strict` sobre una spec de juguete inline que
// trae TODOS los campos que el formulario no edita (owner, base_cfg y huella de la hoja, rationale,
// source.doi, regla y asignaciones[].unidad, metadatos, qois_sistema, hooks, margins_policy y
// risks). Lo compila `scripts/check-systems-form.sh` con `tsc` a un directorio temporal y lo corre
// con `node`; NO se importa desde la app. Imprime `systems-form: OK` al final.

import assert from "node:assert/strict";
import type { Finding, SystemDiff, SystemSpecJson } from "./systemsTypes";
import {
  FORM_STEPS,
  REVIEW_STEP,
  SECTION_STEP,
  blankDecisionValues,
  blankNeedValues,
  blankRequirementValues,
  blankVerificationValues,
  changesByStep,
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
  type FormSection,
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

/** Spec 1.1 con las tres secciones, enlaces, atributos de gestión y campos que no se editan. */
function toySpec11(): SystemSpecJson {
  const s = toySpec();
  return {
    ...s,
    sys_schema_version: "1.1",
    requirements: [
      {
        ...s.requirements[0],
        need_ids: ["NEED-1", "NEED-2"],
        estado: "acordado",
        prioridad: "alta",
        estabilidad: "estable",
        owner: "Ana",
      },
      { ...s.requirements[1], tipo: "calidad", metodo: null, need_ids: [], estado: null, prioridad: null, estabilidad: null, owner: null },
    ],
    needs: [
      {
        id: "NEED-1",
        texto: "Empuje suficiente",
        stakeholder: "Integrador",
        rationale: "Sin empuje no hay misión",
        estado: "acordado",
        prioridad: "alta",
        source: { cita: "SRD §1", doi: "10.1000/n", url: null },
      },
      { id: "NEED-2", texto: "Consumo", stakeholder: "Operador", rationale: "", estado: null, prioridad: null, source: null },
    ],
    verifications: [
      {
        id: "VER-1",
        requirement_ids: ["REQ-SYS"],
        metodo: "A",
        descripcion: "Ciclo",
        estado: "planificada",
        owner: "Ingeniería",
      },
      { id: "VER-2", requirement_ids: [], metodo: "T", descripcion: "", estado: "retirada", owner: null },
    ],
    decisions: [
      {
        id: "DEC-1",
        titulo: "Hojas en L0",
        texto: "Se modelan con Phy",
        rationale: "D-15",
        fecha: "2026-11-03",
        estado: "acordada",
        ref_ids: ["comp_a", "REQ-A"],
      },
      { id: "DEC-2", titulo: "Otra", texto: "Texto", rationale: "", fecha: null, estado: "propuesta", ref_ids: [] },
    ],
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

  // Pasar por el borrador (JSON) sólo cambia la versión de esquema: lo que se va a publicar es 1.1.
  const back = parseDraft(serializeDraft(form));
  assert.ok(back);
  assert.equal(canon(specFromForm(back)), canon({ ...toySpec(), sys_schema_version: "1.1" }));
}

// ── Ida y vuelta 1.1 (SYS-40) ────────────────────────────────────────────────

{
  const form = load(toySpec11());
  assert.equal(form.sysSchemaVersion, "1.1");
  assert.equal(canon(specFromForm(form)), canon(toySpec11()), "ida y vuelta 1.1 sin cambios");
  const back = parseDraft(serializeDraft(form));
  assert.ok(back);
  assert.equal(canon(specFromForm(back)), canon(toySpec11()));

  // Spec 1.1 escueta: los campos con valor por defecto que no traía no aparecen.
  const sparse: SystemSpecJson = {
    sys_schema_version: "1.1",
    nombre: "Escueta",
    product_tree: [],
    requirements: [{ id: "R1", texto: "t", tipo: "funcional", source: { cita: "c" } }],
    interfaces: [],
    needs: [{ id: "N1", texto: "t", stakeholder: "s" }],
    verifications: [{ id: "V1", metodo: "I" }],
    decisions: [{ id: "D1", titulo: "t", texto: "x" }],
  };
  const fs11 = load(sparse);
  assert.equal(canon(specFromForm(fs11)), canon(sparse), "spec 1.1 escueta sin claves añadidas");
  assert.equal(fs11.verifications[0].values.estado, "planificada", "la vista enseña el valor por defecto");
  assert.equal(fs11.decisions[0].values.estado, "propuesta");
  fs11.verifications[0].values.estado = "retirada";
  fs11.decisions[0].values.estado = "acordada";
  assert.equal(specFromForm(fs11).verifications![0].estado, "retirada");
  assert.equal(specFromForm(fs11).decisions![0].estado, "acordada");

  // Una migrada por el servidor, con las secciones vacías, las conserva vacías.
  const migrada = { ...toySpec(), sys_schema_version: "1.1", needs: [], verifications: [], decisions: [] };
  assert.equal(canon(specFromForm(load(migrada))), canon(migrada));
}

// ── Edición 1.1: nulos, estados por defecto y fuente de una necesidad ────────

{
  const form = load(toySpec11());
  form.requirements[0].values.metodo = "";
  form.requirements[0].values.estado = "";
  form.requirements[0].values.prioridad = "";
  form.requirements[0].values.estabilidad = "";
  form.requirements[0].values.owner = "";
  form.requirements[0].values.need_ids = ["NEED-2"];
  form.needs[0].values.estado = "";
  form.needs[0].values.prioridad = "";
  form.needs[0].values.rationale = "";
  form.verifications[0].values.owner = "";
  form.verifications[0].values.descripcion = "";
  form.decisions[0].values.fecha = "";
  form.decisions[0].values.rationale = "";
  const out = specFromForm(form);
  const { metodo, estado, prioridad, estabilidad, owner, need_ids, rationale } = out.requirements[0];
  assert.deepEqual(
    { metodo, estado, prioridad, estabilidad, owner, need_ids, rationale },
    {
      metodo: null,
      estado: null,
      prioridad: null,
      estabilidad: null,
      owner: null,
      need_ids: ["NEED-2"],
      rationale: "Lo pide la misión",
    },
  );
  // Las cadenas que el esquema no admite nulas salen vacías.
  assert.equal(out.needs![0].estado, null);
  assert.equal(out.needs![0].prioridad, null);
  assert.equal(out.needs![0].rationale, "");
  assert.equal(out.verifications![0].owner, null);
  assert.equal(out.verifications![0].descripcion, "");
  assert.equal(out.decisions![0].fecha, null);
  assert.equal(out.decisions![0].rationale, "");

  // Fuente de una necesidad: conserva doi al cambiar la cita; sin contenido, nula (nunca `{cita: ""}`).
  form.needs[0].values.cita = "SRD §2";
  assert.deepEqual(specFromForm(form).needs![0].source, { cita: "SRD §2", doi: "10.1000/n", url: null });
  form.needs[0].values.cita = "";
  assert.deepEqual(specFromForm(form).needs![0].source, { cita: "", doi: "10.1000/n", url: null });
  form.needs[1].values.cita = "Entrevista";
  assert.deepEqual(specFromForm(form).needs![1].source, { cita: "Entrevista" });
  const solo = toySpec11();
  solo.needs = [{ ...solo.needs![0], source: { cita: "SRD §1" } }];
  const fSolo = load(solo);
  fSolo.needs[0].values.cita = "";
  assert.equal(specFromForm(fSolo).needs![0].source, null);

  // Filas nuevas con los valores en blanco.
  const nuevo = emptyForm();
  nuevo.needs = [{ key: "n", original: null, values: { ...blankNeedValues(), id: "N", texto: "t", stakeholder: "s" } }];
  nuevo.requirements = [{ key: "r", original: null, values: { ...blankRequirementValues(), id: "R", texto: "t", metodo: "" } }];
  nuevo.verifications = [{ key: "v", original: null, values: { ...blankVerificationValues(), id: "V", metodo: "T" } }];
  nuevo.decisions = [{ key: "d", original: null, values: { ...blankDecisionValues(), id: "D", titulo: "t", texto: "x" } }];
  const spec = specFromForm(nuevo);
  assert.deepEqual(spec.needs, [
    { id: "N", texto: "t", stakeholder: "s", rationale: "", estado: "propuesto", prioridad: null, source: null },
  ]);
  assert.deepEqual(spec.verifications, [
    { id: "V", requirement_ids: [], metodo: "T", descripcion: "", estado: "planificada", owner: null },
  ]);
  assert.deepEqual(spec.decisions, [
    { id: "D", titulo: "t", texto: "x", rationale: "", fecha: null, estado: "propuesta", ref_ids: [] },
  ]);
  assert.equal(spec.requirements[0].metodo, null);
  assert.deepEqual(spec.requirements[0].need_ids, []);
  assert.equal(spec.requirements[0].estado, null);
  assert.equal(spec.sys_schema_version, "1.1");

  // Un formulario 1.0 no añade campos 1.1 ni a una fila nueva: el esquema 1.0 los rechaza.
  const viejo = load();
  viejo.requirements.push({ key: "r9", original: null, values: { ...blankRequirementValues(), id: "R9" } });
  const fila = specFromForm(viejo).requirements[2];
  for (const k of ["need_ids", "estado", "prioridad", "estabilidad", "owner"]) assert.ok(!(k in fila), k);
  assert.ok(!("needs" in specFromForm(viejo)));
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
  // Secciones 1.1: lo que se edita no se lista; `source.doi` de una necesidad sí.
  const f11 = load({
    ...toySpec11(),
    verifications: [{ ...toySpec11().verifications![0], extra: "x" }],
    decisions: [{ ...toySpec11().decisions![0], otra: 1 }],
  });
  const p11 = preservedFields(f11);
  assert.deepEqual(p11.needs, { [f11.needs[0].key]: ["source.doi"] });
  assert.deepEqual(p11.verifications, { [f11.verifications[0].key]: ["extra"] });
  assert.deepEqual(p11.decisions, { [f11.decisions[0].key]: ["otra"] });
  for (const k of ["need_ids", "estado", "owner"]) assert.ok(!p11.requirements[f11.requirements[0].key].includes(k), k);
  for (const k of ["needs", "verifications", "decisions", "sys_schema_version"]) assert.ok(!p11.spec.includes(k), k);
  // Un formulario nuevo no conserva nada.
  assert.deepEqual(preservedFields(emptyForm()).spec, []);
}

// ── Localizar hallazgos ──────────────────────────────────────────────────────

{
  const form = load();
  const a = locateField("requirements.1.source", form);
  assert.ok(a);
  assert.equal(a.step, 3);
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
  assert.equal(d.step, 4);
  assert.equal(d.rowKey, form.interfaces[0].key);
  assert.equal(d.subRowKey, form.interfaces[0].values.variables[0].key);
  assert.equal(d.field, "unit");
  assert.equal(d.domId, fieldDomId("interfaces", form.interfaces[0].values.variables[0].key, "unit"));

  const e = locateField("name", form);
  assert.ok(e);
  assert.equal(e.step, 1);
  assert.equal(e.section, "general");
  assert.equal(e.field, "registryName");

  assert.equal(locateField("version", form)?.step, REVIEW_STEP);
  assert.equal(locateField("budgets.0.asignaciones.1.valor", form)?.subRowKey, form.budgets[0].values.asignaciones[1].key);
  assert.equal(locateField("budgets[BUD-M].asignaciones[comp_b].valor", form)?.field, "valor");
  assert.equal(locateField("hooks.x", form), null);
  assert.equal(locateField("requirements[NO-EXISTE].texto", form), null);
  assert.equal(locateField("requirements.9.texto", form), null);
}

// Pasos y localización 1.1 (19-05).
{
  assert.equal(REVIEW_STEP, 8);
  assert.deepEqual([...FORM_STEPS], [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(SECTION_STEP, {
    general: 1,
    tree: 1,
    needs: 2,
    requirements: 3,
    interfaces: 4,
    budgets: 5,
    verifications: 6,
    decisions: 7,
  });
  const form = load(toySpec11());
  const at = (campo: string) => {
    const l = locateField(campo, form);
    return l ? [l.step, l.section, l.rowKey, l.field, l.domId] : null;
  };
  const [n0, n1] = form.needs.map((r) => r.key);
  const v0 = form.verifications[0].key;
  const d0 = form.decisions[0].key;
  const r0 = form.requirements[0].key;
  assert.deepEqual(at("needs[NEED-1].texto"), [2, "needs", n0, "texto", fieldDomId("needs", n0, "texto")]);
  assert.deepEqual(at("needs.0.stakeholder"), [2, "needs", n0, "stakeholder", fieldDomId("needs", n0, "stakeholder")]);
  assert.deepEqual(at("spec.needs.1.source.cita"), [2, "needs", n1, "cita", fieldDomId("needs", n1, "cita")]);
  assert.deepEqual(at("needs[NEED-1].source"), [2, "needs", n0, "cita", fieldDomId("needs", n0, "cita")]);
  // `id_duplicado` y la traza nombran la fila sin campo: el foco va al id.
  assert.deepEqual(at("needs[NEED-1]"), [2, "needs", n0, null, fieldDomId("needs", n0, "id")]);
  for (const k of ["id", "rationale", "estado", "prioridad"]) assert.equal(at(`needs[NEED-1].${k}`)?.[3], k);
  assert.deepEqual(at("verifications[VER-1].metodo"), [
    6,
    "verifications",
    v0,
    "metodo",
    fieldDomId("verifications", v0, "metodo"),
  ]);
  for (const k of ["id", "requirement_ids", "descripcion", "estado", "owner"]) {
    assert.equal(at(`verifications[VER-1].${k}`)?.[3], k);
  }
  assert.equal(at("verifications.0.requirement_ids.0")?.[3], "requirement_ids");
  assert.deepEqual(at("decisions[DEC-1].ref_ids"), [7, "decisions", d0, "ref_ids", fieldDomId("decisions", d0, "ref_ids")]);
  for (const k of ["id", "titulo", "texto", "rationale", "fecha", "estado"]) assert.equal(at(`decisions[DEC-1].${k}`)?.[3], k);
  for (const k of ["need_ids", "estado", "prioridad", "estabilidad", "owner"]) {
    assert.deepEqual(at(`requirements[REQ-SYS].${k}`), [3, "requirements", r0, k, fieldDomId("requirements", r0, k)]);
  }
  assert.equal(at("requirements.0.need_ids.1")?.[3], "need_ids");
  assert.equal(locateField("needs[NEED-1].texto", form)?.label, "NEED-1 › texto");
  for (const campo of ["needs", "needs[NEED-9].texto", "verifications[REQ-A]", "decisions.5.texto", "sys_schema_version"]) {
    assert.equal(locateField(campo, form), null, campo);
  }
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

// Forma 1.1 (19-05): `metodo` de un requisito ya no es obligatorio y las secciones nuevas tienen forma mínima.
{
  const form = load(toySpec11());
  assert.deepEqual(shapeErrors(form), {}, "la 1.1 copiada, con un requisito sin método, no tiene errores de forma");
  const e = (section: FormSection, key: string, field: string) => shapeErrors(form)[fieldDomId(section, key, field)];
  const n = form.needs[0];
  const v = form.verifications[0];
  const d = form.decisions[0];
  n.values = { ...blankNeedValues(), stakeholder: "  " };
  for (const k of ["id", "texto", "stakeholder"]) assert.equal(e("needs", n.key, k), "required", k);
  for (const k of ["rationale", "estado", "prioridad", "cita"]) assert.equal(e("needs", n.key, k), undefined, k);
  v.values = { ...blankVerificationValues(), metodo: "" };
  for (const k of ["id", "metodo"]) assert.equal(e("verifications", v.key, k), "required", k);
  // Un caso sin requisitos es un aviso de G1, no un error de forma.
  assert.equal(e("verifications", v.key, "requirement_ids"), undefined);
  d.values = blankDecisionValues();
  for (const k of ["id", "titulo", "texto"]) assert.equal(e("decisions", d.key, k), "required", k);
  assert.equal(e("decisions", d.key, "fecha"), undefined, "una fecha vacía vale");
  for (const mala of ["2026-1-3", "03/11/2026", "mañana", "2026-11-03T00:00", " 2026-11-03"]) {
    d.values.fecha = mala;
    assert.equal(e("decisions", d.key, "fecha"), "date", mala);
  }
  d.values.fecha = "2026-11-03";
  assert.equal(e("decisions", d.key, "fecha"), undefined);
  // El primer error es el del paso más temprano.
  assert.equal(Object.keys(shapeErrors(form))[0], fieldDomId("needs", n.key, "id"));
}

// ── Borrador ─────────────────────────────────────────────────────────────────

{
  assert.equal(draftKey(null, null), "quasar.systems.draft.v1:__new__:scratch");
  assert.equal(draftKey("toy", "1.0.0"), "quasar.systems.draft.v1:toy:1.0.0");
  const form = load();
  assert.equal(formDraftKey(form), "quasar.systems.draft.v1:toy:1.0.0");
  assert.equal(formDraftKey({ ...emptyForm(), registryName: "nuevo" }), "quasar.systems.draft.v1:__new__:scratch");
  for (const schema of [0, 3, "2", null]) assert.equal(parseDraft(JSON.stringify({ schema, form })), null);
  assert.equal(parseDraft("{no es json"), null);
  assert.equal(parseDraft("null"), null);
  assert.equal(parseDraft("[]"), null);
  for (const schema of [1, 2]) assert.equal(parseDraft(JSON.stringify({ schema, form: { nada: true } })), null);

  // Se guarda en `schema: 2`; un borrador 1.1 vuelve idéntico.
  const form11 = load(toySpec11());
  assert.equal(JSON.parse(serializeDraft(form11)).schema, 2);
  assert.deepEqual(parseDraft(serializeDraft(form11)), form11);
  assert.deepEqual(parseDraft(serializeDraft(emptyForm())), emptyForm());
  // Un borrador es siempre de una versión por publicar: uno 1.0 pasa a 1.1 (D-394).
  assert.deepEqual(parseDraft(serializeDraft(form)), { ...form, sysSchemaVersion: "1.1" });
}

// Borradores `schema: 1` (T-19-16): se migran al leer, sin perder nada.
{
  const REQ11 = ["need_ids", "estado", "prioridad", "estabilidad", "owner"];
  /** Un cambio en el JSON de un borrador: ruta con puntos y valor (sin valor, borra la clave). */
  type Poke = [path: string, value?: unknown];
  const poke = (root: unknown, pokes: Poke[]): unknown => {
    for (const [path, value] of pokes) {
      const parts = path.split(".");
      const last = parts.pop() as string;
      let node = root as Record<string, unknown>;
      for (const p of parts) node = node[p] as Record<string, unknown>;
      if (value === undefined) delete node[last];
      else node[last] = value;
    }
    return root;
  };
  /** El borrador que habría guardado la vista anterior: sin secciones ni campos 1.1, todo en `specExtras`. */
  const v1 = (spec: SystemSpecJson, pokes: Poke[] = []): string => {
    const f: unknown = JSON.parse(JSON.stringify(load(spec)));
    const before: Poke[] = [
      ...["sys_schema_version", "needs", "verifications", "decisions"].map((k): Poke => [`specExtras.${k}`, spec[k]]),
      ...["sysSchemaVersion", "needs", "verifications", "decisions"].map((k): Poke => [k]),
      ...spec.requirements.flatMap((_, i) => REQ11.map((k): Poke => [`requirements.${i}.values.${k}`])),
    ];
    return JSON.stringify({ schema: 1, form: poke(f, [...before, ...pokes]) });
  };

  // Copia de una 1.0, con una edición a medias y una fila nueva.
  const values = poke({ ...blankRequirementValues(), id: "REQ-N", texto: "Nuevo" }, REQ11.map((k): Poke => [k]));
  const m = parseDraft(
    v1(toySpec(), [
      ["requirements.0.values.texto", "Empuje editado"],
      ["requirements.2", { key: "rn1", original: null, values }],
    ]),
  );
  assert.ok(m);
  assert.equal(m.sysSchemaVersion, "1.1");
  assert.deepEqual([m.needs, m.verifications, m.decisions], [[], [], []]);
  assert.ok(!("sys_schema_version" in m.specExtras));
  assert.deepEqual(m.origin, ORIGIN);
  const out = specFromForm(m);
  assert.equal(out.sys_schema_version, "1.1");
  assert.equal(out.requirements[0].texto, "Empuje editado");
  assert.deepEqual(out.requirements[0].source, { cita: "SRD §3", doi: "10.1000/xyz", url: null });
  assert.deepEqual(out.requirements[2].need_ids, []);
  assert.equal(out.requirements[2].estado, null);
  assert.deepEqual(out.metadatos, toySpec().metadatos);
  assert.deepEqual(m.requirements[2].values, { ...blankRequirementValues(), id: "REQ-N", texto: "Nuevo" });
  assert.deepEqual(shapeErrors(m), { [fieldDomId("requirements", "rn1", "cita")]: "required" });
  // Sin tocar nada más que la versión, la copia migrada es la misma spec.
  assert.equal(canon(specFromForm(parseDraft(v1(toySpec()))!)), canon({ ...toySpec(), sys_schema_version: "1.1" }));

  // Copia de una 1.1 hecha con la vista anterior: lo que iba en `specExtras` y en las filas originales
  // pasa a las secciones y a los campos nuevos, no se borra.
  const m11 = parseDraft(v1(toySpec11()));
  assert.ok(m11);
  assert.deepEqual(m11, load(toySpec11()));
  assert.equal(canon(specFromForm(m11)), canon(toySpec11()));

  // Sistema nuevo sin publicar.
  const nuevo = poke({ ...emptyForm(), registryName: "nuevo" }, [["sysSchemaVersion"], ["needs"], ["verifications"], ["decisions"]]);
  assert.deepEqual(parseDraft(JSON.stringify({ schema: 1, form: nuevo })), { ...emptyForm(), registryName: "nuevo" });

  // Corrupto: `null` sin lanzar, en los dos esquemas.
  const malos: Poke[] = [
    ["requirements", {}],
    ["requirements", [null]],
    ["requirements.0.values"],
    ["requirements.0.key"],
    ["requirements.0.original", "x"],
    ["requirements.0.values.texto", 3],
    ["requirements.0.values.allocated_to", "sis"],
    ["requirements.0.values.allocated_to", [1]],
    ["requirements.0.values.hasQuantity", "sí"],
    ["interfaces.0.values.variables", [{ key: "x" }]],
    ["budgets.0.values.asignaciones", null],
    ["general", { nombre: 1, descripcion: "" }],
    ["origin", { version: 1 }],
    ["specKeys", [1]],
    ["specExtras", []],
    ["version", null],
  ];
  for (const malo of malos) assert.equal(parseDraft(v1(toySpec(), [malo])), null, `schema 1: ${malo[0]}`);
  const v2 = (pokes: Poke[]): string => {
    const d: unknown = JSON.parse(serializeDraft(load(toySpec11())));
    return JSON.stringify(poke(d, pokes.map(([p, value]): Poke => [`form.${p}`, value])));
  };
  const malos2: Poke[] = [
    ...malos,
    ["needs"],
    ["verifications", {}],
    ["decisions.0.values.ref_ids", [2]],
    ["needs.0.values.estado", null],
    ["sysSchemaVersion"],
    ["sysSchemaVersion", 1.1],
  ];
  for (const malo of malos2) assert.equal(parseDraft(v2([malo])), null, `schema 2: ${malo[0]}`);
  assert.ok(parseDraft(v2([])));
}

// ── Hallazgos por paso ───────────────────────────────────────────────────────

{
  const form = load();
  const f = (campo: string): Finding => ({ campo, regla: "r", mensaje: "m" });
  const by = findingsByStep({ errors: [f("requirements[REQ-A].parent_id"), f("hooks.x")], warnings: [f("product_tree.1.trl")] }, form);
  assert.deepEqual(by[3], { errors: 1, warnings: 0 });
  assert.deepEqual(by[REVIEW_STEP], { errors: 1, warnings: 0 });
  assert.deepEqual(by[1], { errors: 0, warnings: 1 });
  assert.deepEqual(by[2], { errors: 0, warnings: 0 });

  const by11 = findingsByStep(
    {
      errors: [f("needs[NEED-1].texto"), f("decisions[DEC-1].ref_ids"), f("sys_schema_version")],
      warnings: [f("verifications.0.requirement_ids"), f("needs")],
    },
    load(toySpec11()),
  );
  assert.deepEqual(Object.keys(by11).map(Number), [...FORM_STEPS]);
  assert.deepEqual(by11[2], { errors: 1, warnings: 0 });
  assert.deepEqual(by11[6], { errors: 0, warnings: 1 });
  assert.deepEqual(by11[7], { errors: 1, warnings: 0 });
  assert.deepEqual(by11[5], { errors: 0, warnings: 0 });
  assert.deepEqual(by11[REVIEW_STEP], { errors: 1, warnings: 1 });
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
    "las cinco secciones editables siempre, en orden: una 1.0 no tiene las nuevas",
  );
  assert.deepEqual(changesByStep(rows), { 3: 3 });
  const tree = rows.find((r) => r.section === "tree");
  assert.equal(tree?.added.length, 0);
}

// Diff de una 1.0 a su copia en 1.1 con contenido nuevo.
{
  const base = toySpec();
  const draft = toySpec11();
  const cambio = { campo: "/estado", antes: "propuesta", despues: "acordada", unidad: null };
  const diff: SystemDiff = {
    secciones: {
      needs: { added: ["NEED-1"], removed: [], modified: [] },
      verifications: { added: ["VER-1"], removed: [], modified: [] },
      decisions: { added: [], removed: ["DEC-9"], modified: [{ id: "DEC-1", cambios: [cambio] }] },
      risks: { added: ["RSK-2"], removed: [], modified: [] },
      general: { cambios: [{ campo: "/sys_schema_version", antes: "1.0", despues: "1.1", unidad: null }] },
    },
    resumen: { added: 3, removed: 1, modified: 2 },
    sin_cambios: false,
  };
  const rows = diffRowsBySection(diff, base, draft);
  assert.deepEqual(
    rows.map((r) => r.section),
    ["general", "tree", "needs", "requirements", "interfaces", "budgets", "verifications", "decisions", "risks"],
    "las ocho secciones editables en el orden de los pasos",
  );
  const of = (s: string) => rows.find((r) => r.section === s)!;
  assert.deepEqual(of("needs").added, [{ id: "NEED-1", text: "Empuje suficiente" }]);
  assert.deepEqual(of("verifications").added, [{ id: "VER-1", text: "Ciclo" }]);
  assert.deepEqual(of("decisions").modified, [{ id: "DEC-1", text: "Hojas en L0", changes: [cambio] }]);
  assert.deepEqual(of("decisions").removed, [{ id: "DEC-9", text: "" }]);
  assert.deepEqual(changesByStep(rows), { 1: 1, 2: 1, 6: 1, 7: 2, [REVIEW_STEP]: 1 });
}

// ── Formulario vacío ─────────────────────────────────────────────────────────

{
  const out = specFromForm(emptyForm());
  assert.deepEqual(out, {
    sys_schema_version: "1.1",
    nombre: "",
    descripcion: "",
    product_tree: [],
    needs: [],
    requirements: [],
    interfaces: [],
    budgets: [],
    verifications: [],
    decisions: [],
  });
}

console.log("systems-form: OK");
