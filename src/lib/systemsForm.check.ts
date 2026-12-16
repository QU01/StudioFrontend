// Arnés ejecutable de `lib/systemsForm.ts` (17-11 Tarea 1; D-333, D-334, D-335; 19-05 para la 1.1).
//
// Sin framework de tests: aserciones con `node:assert/strict` sobre una spec de juguete inline que
// trae TODOS los campos que el formulario no edita (owner, base_cfg y huella de la hoja, rationale,
// source.doi, regla y asignaciones[].unidad, metadatos, qois_sistema, hooks, margins_policy y
// risks). Lo compila `scripts/check-systems-form.sh` con `tsc` a un directorio temporal y lo corre
// con `node`; NO se importa desde la app. Imprime `systems-form: OK` al final.

import assert from "node:assert/strict";
import type { Finding, HookIoEntry, HookSignal, LifecycleGateRule, SystemDiff, SystemSpecJson } from "./systemsTypes";
import {
  FORM_STEPS,
  MISSION_ROW,
  PUBLISH_VERSION,
  REVIEW_STEP,
  SECTION_STEP,
  blankArchAllocationValues,
  blankDecisionValues,
  blankFunctionValues,
  blankLogicalElementValues,
  blankMissionValues,
  blankMoeValues,
  blankScenarioValues,
  blankStakeholderValues,
  blankValidationCaseValues,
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
  draftContentChanged,
  serializeDraft,
  shapeErrors,
  specFromForm,
  // Fase 22
  blankIntegrationStepValues,
  blankPortValues,
  nextExternalId,
  nextIntegrationStepId,
  nextPortId,
  parseOptionalInt,
  authoringStorageKey,
  serverDraftTarget,
  // 22-22 (FE-CR-01, D-464, D-463)
  isUntyped20,
  parseLocalDraft,
  reconcileLocalDraft,
  serializeLocalDraft,
  // Fase 23 (23-07)
  DRAFT_SCHEMA,
  blankModePointValues,
  blankModeValues,
  blankTransitionValues,
  draftV5toV6,
  nextModeId,
  nextTransitionId,
  // Fase 24 (24-15)
  blankHookContractValues,
  blankHookSignalValues,
  blankRelationValues,
  draftV6toV7,
  nextRelationId,
  // Fase 24 (24-16)
  applyHookProposal,
  hookCardDomId,
  hookContractGaps,
  mergeHookProposal,
  // Fase 25 (25-20)
  MANAGEMENT_STEP,
  blankDecisionAlternativeValues,
  blankDecisionCriterionValues,
  blankDecisionDatumValues,
  blankMeasureValues,
  blankVariantOriginValues,
  blankWorkPackageValues,
  draftV7toV8,
  isBaselineRef,
  joinBaselineRef,
  newRowKey,
  nextMeasureId,
  nextVariantId,
  nextWorkPackageId,
  splitBaselineRef,
  // Fase 26 (26-13)
  AS_BUILT_ROW,
  LIFECYCLE_ROW,
  LIFECYCLE_STEP,
  blankAsBuiltComponentValues,
  blankAsBuiltValues,
  blankDeliveryItemValues,
  blankDisposalTaskValues,
  blankIncidentValues,
  blankLifecycleCriterionValues,
  blankLifecycleGateValues,
  blankLifecycleStageValues,
  blankMaintenanceTaskValues,
  blankSupplierSpecValues,
  canMoveGate,
  draftV8toV9,
  isTemplateGate,
  moveGate,
  nextGateId,
  nextLifecycleId,
  orderGateIds,
  restoreTemplateGates,
  templateGatesBroken,
  type AuthoringMode,
  type FormSection,
  type LifecycleGateRow,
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

/**
 * Spec 2.0 con las cinco secciones de la fase 20, los campos 2.0 de necesidades y requisitos, fuentes
 * con `doi`/`pagina` y secciones de las fases 21–26 que el formulario no edita (D-412, D-415).
 */
function toySpec20(): SystemSpecJson {
  const s = toySpec11();
  return {
    ...s,
    sys_schema_version: "2.0",
    requirements: [
      { ...s.requirements[0], moe_ids: ["MOE-1"], function_ids: ["F-1"], mode_ids: ["MOD-1"], variant_tags: [] },
      { ...s.requirements[1], moe_ids: [] },
    ],
    needs: [
      { ...s.needs![0], stakeholder_ids: ["STK-1"], owner: "Ana" },
      { ...s.needs![1], stakeholder_ids: [], owner: null },
    ],
    mission: {
      problema: "Poner 5 kg en LEO",
      limites: "Sin propulsión eléctrica",
      objetivos: ["Coste bajo", "Lanzar en 2028"],
      supuestos: ["Hay plataforma"],
      restricciones: [],
      source: { cita: "", doi: "10.1000/mis", pagina: 4 },
    },
    stakeholders: [
      {
        id: "STK-1",
        nombre: "Operador",
        rol: "Explota el sistema",
        intereses: ["Disponibilidad"],
        prioridad: "alta",
        estado: "activo",
        source: { cita: "Entrevista 3", url: "https://ejemplo.org/e3" },
      },
      { id: "STK-2", nombre: "Regulador", rol: "", intereses: [], prioridad: null, estado: "retirado", source: null },
    ],
    moes: [
      {
        id: "MOE-1",
        nombre: "Masa en órbita",
        descripcion: "",
        qoi: "eta",
        op: ">=",
        unidad: "1",
        umbral: 0.3,
        objetivo: 0.4,
        tol: 0.01,
        need_ids: ["NEED-1"],
        estado: "acordado",
        source: { cita: "SRD §5" },
      },
      {
        id: "MOE-2",
        nombre: "A medias",
        descripcion: "",
        qoi: null,
        op: null,
        unidad: null,
        umbral: null,
        objetivo: null,
        tol: null,
        need_ids: [],
        estado: "retirado",
        source: null,
      },
    ],
    scenarios: [
      {
        id: "SCN-1",
        nombre: "Lanzamiento",
        descripcion: "Del pad a la órbita",
        actor_ids: ["STK-1"],
        pasos: ["Integrar", "Lanzar", "Separar"],
        need_ids: ["NEED-1"],
        mode_ids: ["MOD-1"],
        estado: "acordado",
        source: { cita: "ConOps §2" },
      },
    ],
    validations: [
      {
        id: "VAL-1",
        need_ids: ["NEED-1"],
        moe_ids: ["MOE-1"],
        scenario_ids: ["SCN-1"],
        metodo: "D",
        criterio: "Pasa la MoE",
        descripcion: "",
        estado: "planificada",
        owner: "Ana",
      },
    ],
    // Fases 21–26: se conservan intactas.
    functions: [{ id: "F-1", nombre: "Propulsar", entradas: [], salidas: [{ nombre: "F", unidad: "N" }] }],
    modes: [{ id: "MOD-1", nombre: "Ascenso", inicial: true, estado: "acordado" }],
    relations: [{ id: "REL-1", tipo: "deriva", source_id: "REQ-A", target_id: "REQ-SYS" }],
    lifecycle: { etapas: [{ id: "E1", nombre: "Diseño" }], gates: [] },
  };
}

/**
 * Spec 2.0 con la arquitectura de la fase 21 completa (SYS-48, SYS-49): árbol de funciones con flujos
 * en los dos extremos y de frontera, `mode_ids` (fase 23, no se edita), elementos lógicos, asignaciones
 * de los dos saltos con claves que el formulario no conoce y `function_ids` en los requisitos.
 */
function toySpec21(): SystemSpecJson {
  const s = toySpec20();
  return {
    ...s,
    requirements: [s.requirements[0], { ...s.requirements[1], function_ids: ["F-1.1", "F-1.2"] }],
    functions: [
      {
        id: "F-1",
        nombre: "Propulsar",
        descripcion: "Función raíz",
        parent_id: null,
        entradas: [{ nombre: "Propulsante", flujo: "material", unidad: "kg/s", function_id: null }],
        salidas: [{ nombre: "F", unidad: "N" }],
        mode_ids: ["MOD-1"],
        estado: "acordado",
      },
      {
        id: "F-1.1",
        nombre: "Bombear",
        parent_id: "F-1",
        entradas: [],
        salidas: [{ nombre: "LOX", flujo: "material", unidad: "kg/s", function_id: "F-1.2", descripcion: "", nota: "extra" }],
        mode_ids: [],
        estado: null,
      },
      {
        id: "F-1.2",
        nombre: "Quemar",
        parent_id: "F-1",
        entradas: [{ nombre: "LOX", flujo: "material", unidad: "kg/s", function_id: "F-1.1" }],
        salidas: [],
      },
    ],
    logical_elements: [
      { id: "LOG-1", nombre: "Turbobomba", descripcion: "", parent_id: null, owner: "Luis", estado: "propuesto" },
      { id: "LOG-2", nombre: "Cámara", owner: null },
    ],
    allocations_arch: [
      { id: "AA-001", source_id: "F-1.1", source_kind: "function", target_id: "LOG-1", target_kind: "logical_element", rationale: "Trade 3" },
      {
        id: "AA-002",
        source_id: "LOG-1",
        source_kind: "logical_element",
        target_id: "comp_a",
        target_kind: "product_node",
        rationale: "",
        revisado_por: "Ana",
      },
      { id: "AA-003", source_id: "F-1.2", source_kind: "function", target_id: "LOG-2", target_kind: "logical_element" },
    ],
  };
}

const ORIGIN = { version: "1.0.0", sha256: "b".repeat(64), publishedAt: "2026-11-01T10:00:00Z" };
const load = (s: SystemSpecJson = toySpec()): SystemForm => formFromSpec(s, ORIGIN, "toy", "1.1.0");

/**
 * Lo que guardaba una vista anterior a la fase 23 (borrador `schema` ≤ 5): `modes` y `mode_transitions`
 * en `specExtras` y ningún `mode_ids` en los valores de las filas (sólo en su original).
 */
function preFase23(f: Record<string, unknown>, spec: SystemSpecJson): void {
  preFase24(f, spec);
  const extras = f.specExtras as Record<string, unknown>;
  for (const k of ["modes", "mode_transitions"]) {
    if (k in spec) extras[k] = spec[k];
    delete f[k];
  }
  for (const k of ["scenarios", "requirements", "functions"]) {
    const rows = f[k];
    if (Array.isArray(rows)) for (const r of rows as { values: Record<string, unknown> }[]) delete r.values.mode_ids;
  }
}

/**
 * Lo que guardaba una vista anterior a la fase 25 (borrador `schema` ≤ 7): `work_packages`, `measures` y
 * `variants` en `specExtras` tal cual venían, ninguna de las tres listas de filas en el formulario y las
 * decisiones sin criterios, alternativas ni campos de quasar.6 en sus valores (sólo en su original).
 */
function preFase25(f: Record<string, unknown>, spec: SystemSpecJson): void {
  preFase26(f, spec);
  const extras = f.specExtras as Record<string, unknown>;
  for (const k of ["work_packages", "measures", "variants"]) {
    if (k in spec) extras[k] = spec[k];
    delete f[k];
  }
  const rows = f.decisions;
  if (Array.isArray(rows)) {
    for (const r of rows as { values: Record<string, unknown> }[]) {
      for (const k of ["criterios", "alternativas", "elegida", "criterioDeterminante", "datoPendiente", "sustituye"]) delete r.values[k];
    }
  }
}

/** Las siete secciones de la fase 26 (26-13), en el orden del esquema. */
const FASE26 = ["lifecycle", "as_built", "delivery_items", "incidents", "maintenance_tasks", "disposal_tasks", "supplier_specs"] as const;

/**
 * Lo que guardaba una vista anterior a la fase 26 (borrador `schema` ≤ 8): las siete secciones en
 * `specExtras` tal cual venían, ninguna de ellas en el formulario y los pasos de integración sin
 * `evidencia_esperada` en sus valores (sólo en su original).
 */
function preFase26(f: Record<string, unknown>, spec: SystemSpecJson): void {
  const extras = f.specExtras as Record<string, unknown>;
  for (const k of FASE26) {
    if (k in spec) extras[k] = spec[k];
    delete f[k];
  }
  const rows = f.integration_steps;
  if (Array.isArray(rows)) for (const r of rows as { values: Record<string, unknown> }[]) delete r.values.evidencia_esperada;
}

/**
 * Lo que guardaba una vista anterior a la fase 24 (borrador `schema` ≤ 6): `relations` y `hook_contracts`
 * en `specExtras` tal cual venían y ninguna de las dos listas de filas en el formulario.
 */
function preFase24(f: Record<string, unknown>, spec: SystemSpecJson): void {
  preFase25(f, spec);
  const extras = f.specExtras as Record<string, unknown>;
  for (const k of ["relations", "hook_contracts"]) if (k in spec) extras[k] = spec[k];
  delete f.relations;
  delete f.hookContracts;
}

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

  // Pasar por el borrador (JSON) sólo cambia la versión de esquema: lo que se va a publicar es 2.0.
  const back = parseDraft(serializeDraft(form));
  assert.ok(back);
  assert.equal(canon(specFromForm(back)), canon({ ...toySpec(), sys_schema_version: "2.0" }));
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
    {
      id: "N",
      texto: "t",
      stakeholder: "s",
      rationale: "",
      estado: "propuesto",
      prioridad: null,
      source: null,
      stakeholder_ids: [],
      owner: null,
    },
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
  assert.deepEqual(spec.requirements[0].moe_ids, []);
  assert.equal(spec.sys_schema_version, "2.0");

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
  assert.equal(a.step, 6);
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
  assert.equal(d.step, 8);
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

// Pasos (16 en 2.0 desde la fase 26, 26-13: «Ciclo de vida y acuerdos» en el 15; 15 desde la fase 25, 25-20:
// «Gestión» en el 14; 14 desde la fase 24, 24-15: «Trazabilidad» en el 13; 13 desde la fase 21; 12 en 20-06) y localización 1.1 (19-05).
{
  assert.equal(REVIEW_STEP, 16);
  assert.equal(LIFECYCLE_STEP, 15);
  assert.equal(MANAGEMENT_STEP, 14);
  assert.equal(PUBLISH_VERSION, "2.0");
  assert.deepEqual([...FORM_STEPS], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
  assert.deepEqual(SECTION_STEP, {
    general: 1,
    tree: 1,
    external_components: 1,
    mission: 2,
    stakeholders: 2,
    needs: 3,
    moes: 4,
    scenarios: 5,
    modes: 5,
    mode_transitions: 5,
    requirements: 6,
    functions: 7,
    logical_elements: 7,
    allocations_arch: 7,
    interfaces: 8,
    ports: 8,
    integration_steps: 8,
    budgets: 9,
    verifications: 10,
    validations: 11,
    decisions: 12,
    relations: 13,
    hook_contracts: 13,
    work_packages: 14,
    measures: 14,
    variants: 14,
    lifecycle: 15,
    as_built: 15,
    delivery_items: 15,
    incidents: 15,
    maintenance_tasks: 15,
    disposal_tasks: 15,
    supplier_specs: 15,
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
  assert.deepEqual(at("needs[NEED-1].texto"), [3, "needs", n0, "texto", fieldDomId("needs", n0, "texto")]);
  assert.deepEqual(at("needs.0.stakeholder"), [3, "needs", n0, "stakeholder", fieldDomId("needs", n0, "stakeholder")]);
  assert.deepEqual(at("spec.needs.1.source.cita"), [3, "needs", n1, "cita", fieldDomId("needs", n1, "cita")]);
  assert.deepEqual(at("needs[NEED-1].source"), [3, "needs", n0, "cita", fieldDomId("needs", n0, "cita")]);
  // `id_duplicado` y la traza nombran la fila sin campo: el foco va al id.
  assert.deepEqual(at("needs[NEED-1]"), [3, "needs", n0, null, fieldDomId("needs", n0, "id")]);
  for (const k of ["id", "rationale", "estado", "prioridad"]) assert.equal(at(`needs[NEED-1].${k}`)?.[3], k);
  assert.deepEqual(at("verifications[VER-1].metodo"), [
    10,
    "verifications",
    v0,
    "metodo",
    fieldDomId("verifications", v0, "metodo"),
  ]);
  for (const k of ["id", "requirement_ids", "descripcion", "estado", "owner"]) {
    assert.equal(at(`verifications[VER-1].${k}`)?.[3], k);
  }
  assert.equal(at("verifications.0.requirement_ids.0")?.[3], "requirement_ids");
  assert.deepEqual(at("decisions[DEC-1].ref_ids"), [12, "decisions", d0, "ref_ids", fieldDomId("decisions", d0, "ref_ids")]);
  for (const k of ["id", "titulo", "texto", "rationale", "fecha", "estado"]) assert.equal(at(`decisions[DEC-1].${k}`)?.[3], k);
  for (const k of ["need_ids", "estado", "prioridad", "estabilidad", "owner"]) {
    assert.deepEqual(at(`requirements[REQ-SYS].${k}`), [6, "requirements", r0, k, fieldDomId("requirements", r0, k)]);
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
  for (const schema of [0, 10, "5", "6", "7", "8", "9", null]) assert.equal(parseDraft(JSON.stringify({ schema, form })), null);
  assert.equal(parseDraft("{no es json"), null);
  assert.equal(parseDraft("null"), null);
  assert.equal(parseDraft("[]"), null);
  for (const schema of [1, 2, 3, 4, 5, 6, 7, 8, 9]) assert.equal(parseDraft(JSON.stringify({ schema, form: { nada: true } })), null);
  // Un `schema` de una vista más nueva (o que no es un entero) se descarta.
  for (const schema of [0, 10, 8.5, "9", null]) assert.equal(parseDraft(JSON.stringify({ schema, form: load(toySpec11()) })), null);

  // Se guarda en `schema: 9` (fase 26); un borrador 1.1 vuelve idéntico.
  const form11 = load(toySpec11());
  assert.equal(JSON.parse(serializeDraft(form11)).schema, 9);
  assert.deepEqual(parseDraft(serializeDraft(form11)), form11);
  assert.deepEqual(parseDraft(serializeDraft(emptyForm())), emptyForm());
  // Un borrador es siempre de una versión por publicar: uno 1.0 pasa a 2.0 (D-394, D-411).
  assert.deepEqual(parseDraft(serializeDraft(form)), { ...form, sysSchemaVersion: "2.0" });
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
  assert.equal(m.sysSchemaVersion, "2.0");
  assert.deepEqual([m.needs, m.verifications, m.decisions], [[], [], []]);
  assert.deepEqual([m.mission, m.stakeholders, m.moes, m.scenarios, m.validations], [null, [], [], [], []]);
  assert.ok(!("sys_schema_version" in m.specExtras));
  assert.deepEqual(m.origin, ORIGIN);
  const out = specFromForm(m);
  assert.equal(out.sys_schema_version, "2.0");
  assert.equal(out.requirements[0].texto, "Empuje editado");
  assert.deepEqual(out.requirements[0].source, { cita: "SRD §3", doi: "10.1000/xyz", url: null });
  assert.deepEqual(out.requirements[2].need_ids, []);
  assert.equal(out.requirements[2].estado, null);
  assert.deepEqual(out.metadatos, toySpec().metadatos);
  assert.deepEqual(m.requirements[2].values, { ...blankRequirementValues(), id: "REQ-N", texto: "Nuevo" });
  assert.deepEqual(shapeErrors(m), { [fieldDomId("requirements", "rn1", "cita")]: "required" });
  // Sin tocar nada más que la versión, la copia migrada es la misma spec.
  assert.equal(canon(specFromForm(parseDraft(v1(toySpec()))!)), canon({ ...toySpec(), sys_schema_version: "2.0" }));

  // Copia de una 1.1 hecha con la vista anterior: lo que iba en `specExtras` y en las filas originales
  // pasa a las secciones y a los campos nuevos, no se borra.
  const m11 = parseDraft(v1(toySpec11()));
  assert.ok(m11);
  assert.deepEqual(m11, { ...load(toySpec11()), sysSchemaVersion: "2.0" });
  assert.equal(canon(specFromForm(m11)), canon({ ...toySpec11(), sys_schema_version: "2.0" }));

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
  for (const malo of malos2) assert.equal(parseDraft(v2([malo])), null, `schema 3: ${malo[0]}`);
  assert.ok(parseDraft(v2([])));
  // Lo propio de `schema: 3`: secciones 2.0 y la misión, un bloque único.
  const malos3: Poke[] = [
    ["mission"],
    ["mission", []],
    ["mission", { key: "main", original: null }],
    ["stakeholders"],
    ["moes", {}],
    ["scenarios", [null]],
    ["validations", [{ key: "x" }]],
  ];
  for (const malo of malos3) assert.equal(parseDraft(v2([malo])), null, `schema 3: ${malo[0]}`);
  assert.equal(parseDraft(v2([["mission", { key: "main", original: null, values: { problema: 3 } }]])), null);
  assert.equal(parseDraft(v2([["needs.0.values.stakeholder_ids", "STK"]])), null);
  assert.equal(parseDraft(v2([["requirements.0.values.moe_ids", [1]]])), null);
}

// ── Hallazgos por paso ───────────────────────────────────────────────────────

{
  const form = load();
  const f = (campo: string): Finding => ({ campo, regla: "r", mensaje: "m" });
  const by = findingsByStep({ errors: [f("requirements[REQ-A].parent_id"), f("hooks.x")], warnings: [f("product_tree.1.trl")] }, form);
  assert.deepEqual(by[6], { errors: 1, warnings: 0 });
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
  assert.deepEqual(by11[3], { errors: 1, warnings: 0 });
  assert.deepEqual(by11[10], { errors: 0, warnings: 1 });
  assert.deepEqual(by11[12], { errors: 1, warnings: 0 });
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
  assert.deepEqual(changesByStep(rows), { 6: 3 });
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
  assert.deepEqual(changesByStep(rows), { 1: 1, 3: 1, 10: 1, 12: 2, [REVIEW_STEP]: 1 });
}

// ── Formulario vacío ─────────────────────────────────────────────────────────

{
  const out = specFromForm(emptyForm());
  // Sin misión (es un bloque opcional): no se escribe; las secciones 2.0 salen vacías.
  assert.deepEqual(out, {
    sys_schema_version: "2.0",
    nombre: "",
    descripcion: "",
    product_tree: [],
    needs: [],
    requirements: [],
    interfaces: [],
    budgets: [],
    verifications: [],
    decisions: [],
    stakeholders: [],
    moes: [],
    scenarios: [],
    validations: [],
    functions: [],
    logical_elements: [],
    allocations_arch: [],
    ports: [],
    external_components: [],
    integration_steps: [],
    modes: [],
    mode_transitions: [],
    // Fase 24: como los modos, salen vacías en un sistema nuevo.
    relations: [],
    hook_contracts: [],
  });
}

// ── Esquema 2.0 (20-06; SYS-44, SYS-45, D-411, D-412, D-415, D-420) ─────────────────────────────

// Ida y vuelta canónica 2.0 con secciones 21–26, `mode_ids`, `function_ids` y `ParamSource.doi`.
{
  const form = load(toySpec20());
  assert.equal(form.sysSchemaVersion, "2.0");
  assert.equal(form.mission?.key, MISSION_ROW);
  assert.deepEqual(form.mission?.values, {
    problema: "Poner 5 kg en LEO",
    limites: "Sin propulsión eléctrica",
    objetivos: ["Coste bajo", "Lanzar en 2028"],
    supuestos: ["Hay plataforma"],
    restricciones: [],
    cita: "",
  });
  assert.deepEqual(form.stakeholders.map((r) => r.values.id), ["STK-1", "STK-2"]);
  assert.deepEqual(form.moes[0].values, {
    id: "MOE-1",
    nombre: "Masa en órbita",
    descripcion: "",
    qoi: "eta",
    op: ">=",
    unidad: "1",
    umbral: "0.3",
    objetivo: "0.4",
    tol: "0.01",
    need_ids: ["NEED-1"],
    estado: "acordado",
    cita: "SRD §5",
  });
  assert.deepEqual(form.scenarios[0].values.pasos, ["Integrar", "Lanzar", "Separar"]);
  assert.deepEqual(form.validations[0].values, {
    id: "VAL-1",
    need_ids: ["NEED-1"],
    moe_ids: ["MOE-1"],
    scenario_ids: ["SCN-1"],
    metodo: "D",
    criterio: "Pasa la MoE",
    descripcion: "",
    estado: "planificada",
    owner: "Ana",
  });
  assert.deepEqual(form.needs[0].values.stakeholder_ids, ["STK-1"]);
  assert.equal(form.needs[0].values.owner, "Ana");
  assert.deepEqual(form.requirements[0].values.moe_ids, ["MOE-1"]);
  for (const k of ["mission", "stakeholders", "moes", "scenarios", "validations", "functions", "logical_elements", "allocations_arch"]) {
    assert.ok(!(k in form.specExtras), k);
  }
  assert.deepEqual(form.requirements[0].values.function_ids, ["F-1"]);
  assert.equal(canon(specFromForm(form)), canon(toySpec20()), "ida y vuelta 2.0 sin cambios");
  const back = parseDraft(serializeDraft(form));
  assert.ok(back);
  assert.deepEqual(back, form);
  assert.equal(canon(specFromForm(back)), canon(toySpec20()));
  assert.deepEqual(shapeErrors(form), {}, "la 2.0 copiada no tiene errores de forma");

  // Una migrada por el servidor (misión nula y secciones vacías) las conserva tal cual.
  const migrada = { ...toySpec11(), sys_schema_version: "2.0", mission: null, stakeholders: [], moes: [], scenarios: [], validations: [] };
  const fm = load(migrada);
  assert.equal(fm.mission, null);
  assert.equal(canon(specFromForm(fm)), canon(migrada));
  // Y una 2.0 escueta, sin las claves, tampoco las añade.
  const escueta = { ...toySpec11(), sys_schema_version: "2.0" };
  assert.equal(canon(specFromForm(load(escueta))), canon(escueta));
}

// Edición 2.0: listas, misión vacía, fuentes y campos nuevos.
{
  const form = load(toySpec20());
  const mission = form.mission!;
  mission.values.objetivos = ["Coste bajo", "  ", "", "Lanzar en 2028"];
  mission.values.restricciones = [""];
  mission.values.cita = "Carta del cliente";
  let out = specFromForm(form);
  assert.deepEqual(out.mission?.objetivos, ["Coste bajo", "Lanzar en 2028"], "los ítems en blanco se descartan");
  assert.deepEqual(out.mission?.restricciones, []);
  assert.deepEqual(out.mission?.source, { cita: "Carta del cliente", doi: "10.1000/mis", pagina: 4 }, "doi y página se conservan");

  // Vaciar la misión la quita: nula si la spec la traía.
  form.mission = { ...mission, values: blankMissionValues() };
  assert.equal(specFromForm(form).mission, null);
  form.mission = null;
  assert.equal(specFromForm(form).mission, null);

  // En una spec sin misión, una misión vacía no aparece y una nueva se escribe entera.
  const sinMision = load({ ...toySpec11(), sys_schema_version: "2.0" });
  sinMision.mission = { key: MISSION_ROW, original: null, values: blankMissionValues() };
  assert.ok(!("mission" in specFromForm(sinMision)));
  sinMision.mission.values = { ...blankMissionValues(), problema: "P", objetivos: ["O1", ""], cita: "Cliente" };
  assert.deepEqual(specFromForm(sinMision).mission, {
    problema: "P",
    limites: "",
    objetivos: ["O1"],
    supuestos: [],
    restricciones: [],
    source: { cita: "Cliente" },
  });

  // Interesado: cita borrada con url preservada conserva la fuente; sin nada, nula.
  const st = form.stakeholders[0];
  st.values.cita = "";
  assert.deepEqual(specFromForm(form).stakeholders![0].source, { cita: "", url: "https://ejemplo.org/e3" });
  st.values.intereses = ["", "Disponibilidad", " "];
  assert.deepEqual(specFromForm(form).stakeholders![0].intereses, ["Disponibilidad"]);

  // MoE: números, nulos y la QoI vacía como null.
  const moe = form.moes[0];
  moe.values = { ...moe.values, umbral: "0.35", objetivo: "", tol: "", qoi: "" };
  out = specFromForm(form);
  assert.equal(out.moes![0].umbral, 0.35);
  assert.equal(out.moes![0].objetivo, null);
  assert.equal(out.moes![0].tol, null);
  assert.equal(out.moes![0].qoi, null);

  // Escenario: `mode_ids` (fase 23) se conserva al editar los pasos, que guardan su orden.
  form.scenarios[0].values.pasos = ["Lanzar", "Integrar", ""];
  out = specFromForm(form);
  assert.deepEqual(out.scenarios![0].pasos, ["Lanzar", "Integrar"]);
  assert.deepEqual(out.scenarios![0].mode_ids, ["MOD-1"]);

  // Requisito: `function_ids`/`mode_ids` se conservan al editar `moe_ids`.
  form.requirements[0].values.moe_ids = [];
  out = specFromForm(form);
  assert.deepEqual(out.requirements[0].moe_ids, []);
  assert.deepEqual(out.requirements[0].function_ids, ["F-1"]);
  assert.deepEqual(out.requirements[0].mode_ids, ["MOD-1"]);
  // Necesidad: interesados enlazados y responsable vacío → null.
  form.needs[0].values.stakeholder_ids = ["STK-1", "STK-2"];
  form.needs[0].values.owner = "";
  out = specFromForm(form);
  assert.deepEqual(out.needs![0].stakeholder_ids, ["STK-1", "STK-2"]);
  assert.equal(out.needs![0].owner, null);
  // Secciones 21–26 intactas.
  for (const k of ["functions", "modes", "relations", "lifecycle"]) assert.deepEqual(out[k], toySpec20()[k], k);

  // Filas nuevas con los valores en blanco.
  const nuevo = emptyForm();
  nuevo.stakeholders = [{ key: "s", original: null, values: { ...blankStakeholderValues(), id: "STK-9", nombre: "N", cita: "c" } }];
  nuevo.moes = [{ key: "m", original: null, values: { ...blankMoeValues(), id: "MOE-9", nombre: "M", umbral: "1", unidad: "kg", qoi: "q", cita: "c" } }];
  nuevo.scenarios = [{ key: "c", original: null, values: { ...blankScenarioValues(), id: "SCN-9", nombre: "S", cita: "c" } }];
  nuevo.validations = [{ key: "v", original: null, values: { ...blankValidationCaseValues(), id: "VAL-9" } }];
  const spec = specFromForm(nuevo);
  assert.deepEqual(spec.stakeholders, [
    { id: "STK-9", nombre: "N", rol: "", intereses: [], prioridad: null, estado: "activo", source: { cita: "c" } },
  ]);
  assert.deepEqual(spec.moes, [
    {
      id: "MOE-9",
      nombre: "M",
      descripcion: "",
      qoi: "q",
      op: ">=",
      unidad: "kg",
      umbral: 1,
      objetivo: null,
      tol: null,
      need_ids: [],
      estado: "propuesto",
      source: { cita: "c" },
    },
  ]);
  assert.deepEqual(spec.scenarios, [
    {
      id: "SCN-9",
      nombre: "S",
      descripcion: "",
      actor_ids: [],
      pasos: [],
      need_ids: [],
      estado: "propuesto",
      source: { cita: "c" },
    },
  ]);
  assert.deepEqual(spec.validations, [
    {
      id: "VAL-9",
      need_ids: [],
      moe_ids: [],
      scenario_ids: [],
      metodo: "A",
      criterio: "",
      descripcion: "",
      estado: "planificada",
      owner: null,
    },
  ]);
  assert.deepEqual(shapeErrors(nuevo), {
    [fieldDomId("general", "main", "registryName")]: "required",
    [fieldDomId("general", "main", "nombre")]: "required",
  });
}

// Un formulario 1.1 no escribe nada de la 2.0, ni en una fila añadida (el esquema 1.1 lo rechaza).
{
  const f11 = load(toySpec11());
  f11.needs.push({ key: "n9", original: null, values: { ...blankNeedValues(), id: "N9", texto: "t", stakeholder: "s" } });
  f11.requirements.push({ key: "r9", original: null, values: { ...blankRequirementValues(), id: "R9" } });
  f11.stakeholders.push({ key: "s9", original: null, values: { ...blankStakeholderValues(), id: "STK-9" } });
  const out = specFromForm(f11);
  assert.equal(out.sys_schema_version, "1.1");
  for (const k of ["stakeholder_ids", "owner"]) assert.ok(!(k in out.needs![2]), k);
  assert.ok(!("moe_ids" in out.requirements[2]));
  assert.ok(!("function_ids" in out.requirements[2]));
  for (const k of ["mission", "stakeholders", "moes", "scenarios", "validations", "functions", "logical_elements", "allocations_arch"]) {
    assert.ok(!(k in out), k);
  }
}

// Campos que se conservan sin editar en las secciones 2.0.
{
  const form = load(toySpec20());
  const p = preservedFields(form);
  assert.deepEqual(p.mission, ["source.doi", "source.pagina"]);
  assert.deepEqual(p.stakeholders, { [form.stakeholders[0].key]: ["source.url"] });
  // Desde la fase 23 `mode_ids` de un escenario se edita (hitos ordenados): ya no se conserva aparte.
  assert.deepEqual(p.scenarios, {});
  assert.deepEqual(p.moes, {});
  assert.deepEqual(p.validations, {});
  // Desde la fase 21 `function_ids` se edita y desde la fase 23 también `mode_ids`.
  assert.ok(!(p.requirements[form.requirements[0].key] ?? []).includes("function_ids"));
  assert.ok(!(p.requirements[form.requirements[0].key] ?? []).includes("mode_ids"));
  assert.ok(!(p.requirements[form.requirements[0].key] ?? []).includes("moe_ids"));
  assert.ok(!(p.needs[form.needs[0].key] ?? []).includes("stakeholder_ids"));
  assert.ok(!p.spec.includes("lifecycle"), "desde la fase 26 las etapas y los gates se editan");
  assert.ok(!p.spec.includes("modes"), "desde la fase 23 los modos se editan");
  assert.ok(!p.spec.includes("relations"), "desde la fase 24 las relaciones se editan");
  assert.deepEqual(p.relations, {}, "REL-1 no trae nada que el formulario no edite");
  for (const k of ["mission", "stakeholders", "moes", "scenarios", "validations", "functions", "logical_elements", "allocations_arch"]) {
    assert.ok(!p.spec.includes(k), k);
  }
  assert.deepEqual(p.functions, {}, "F-1 no trae nada que el formulario no edite");
  assert.deepEqual(preservedFields(emptyForm()).mission, []);
}

// Errores de forma 2.0: procedencia obligatoria, MoE y casos de validación.
{
  const form = load(toySpec20());
  const e = (section: FormSection, key: string, field: string) => shapeErrors(form)[fieldDomId(section, key, field)];
  const mk = MISSION_ROW;
  // Misión con contenido: problema y fuente; la fuente vale con un doi preservado.
  form.mission!.values.problema = "";
  assert.equal(e("mission", mk, "problema"), "required");
  assert.equal(e("mission", mk, "cita"), undefined, "doi preservado = fuente válida");
  const sinFuente = load({ ...toySpec20(), mission: { problema: "P", source: { cita: "x" } } });
  sinFuente.mission!.values.cita = "  ";
  assert.equal(shapeErrors(sinFuente)[fieldDomId("mission", mk, "cita")], "required");
  // Misión vacía: sin error (se publica sin misión).
  form.mission!.values = blankMissionValues();
  assert.equal(e("mission", mk, "problema"), undefined);
  assert.equal(e("mission", mk, "cita"), undefined);

  // Interesado activo sin fuente; uno retirado no la necesita, pero id y nombre siempre.
  const [s0, s1] = form.stakeholders;
  s0.values.cita = "";
  s0.original = { ...s0.original, source: { cita: "x" } };
  assert.equal(e("stakeholders", s0.key, "cita"), "required");
  s1.values = { ...s1.values, nombre: "" };
  assert.equal(e("stakeholders", s1.key, "cita"), undefined, "retirado: sin procedencia");
  assert.equal(e("stakeholders", s1.key, "nombre"), "required");

  // MoE vigente: QoI, operador, umbral, unidad y procedencia; objetivo y tolerancia opcionales.
  const m0 = form.moes[0];
  m0.values = { ...m0.values, qoi: "", op: "<", umbral: "abc", unidad: " ", objetivo: "x", tol: "-1", cita: "" };
  assert.equal(e("moes", m0.key, "qoi"), "required");
  assert.equal(e("moes", m0.key, "op"), "required");
  assert.equal(e("moes", m0.key, "umbral"), "number");
  assert.equal(e("moes", m0.key, "unidad"), "required");
  assert.equal(e("moes", m0.key, "objetivo"), "number");
  assert.equal(e("moes", m0.key, "tol"), "number", "tolerancia negativa");
  assert.equal(e("moes", m0.key, "cita"), "required");
  m0.values = { ...m0.values, umbral: "", objetivo: "", tol: "0" };
  assert.equal(e("moes", m0.key, "umbral"), "required");
  assert.equal(e("moes", m0.key, "objetivo"), undefined);
  assert.equal(e("moes", m0.key, "tol"), undefined, "tol = 0 vale");
  for (const op of [">=", "<=", "=="]) {
    m0.values.op = op;
    assert.equal(e("moes", m0.key, "op"), undefined, op);
  }
  // MoE retirada a medias: sin errores de MoE incompleta.
  const m1 = form.moes[1];
  for (const k of ["qoi", "op", "umbral", "unidad", "cita"]) assert.equal(e("moes", m1.key, k), undefined, k);

  // Escenario vigente sin fuente.
  const c0 = form.scenarios[0];
  c0.values.cita = "";
  assert.equal(e("scenarios", c0.key, "cita"), "required");
  c0.values.estado = "retirado";
  assert.equal(e("scenarios", c0.key, "cita"), undefined);

  // Caso de validación: id y método T/A/I/D.
  const v0 = form.validations[0];
  v0.values = { ...v0.values, id: "", metodo: "X" };
  assert.equal(e("validations", v0.key, "id"), "required");
  assert.equal(e("validations", v0.key, "metodo"), "required");
  v0.values.metodo = "T";
  assert.equal(e("validations", v0.key, "metodo"), undefined);

  // Orden de los pasos: la misión (paso 2) va antes que las necesidades (3) y las MoE (4).
  const orden = load(toySpec20());
  orden.mission!.values.problema = "";
  orden.needs[0].values.texto = "";
  orden.moes[0].values.qoi = "";
  orden.validations[0].values.id = "";
  assert.deepEqual(Object.keys(shapeErrors(orden)), [
    fieldDomId("mission", MISSION_ROW, "problema"),
    fieldDomId("needs", orden.needs[0].key, "texto"),
    fieldDomId("moes", orden.moes[0].key, "qoi"),
    fieldDomId("validations", orden.validations[0].key, "id"),
  ]);
}

// Localizar hallazgos 2.0.
{
  const form = load(toySpec20());
  const at = (campo: string) => {
    const l = locateField(campo, form);
    return l ? [l.step, l.section, l.rowKey, l.field, l.domId] : null;
  };
  const mk = MISSION_ROW;
  assert.deepEqual(at("mission"), [2, "mission", mk, null, fieldDomId("mission", mk, "problema")]);
  assert.deepEqual(at("mission.source"), [2, "mission", mk, "cita", fieldDomId("mission", mk, "cita")]);
  assert.deepEqual(at("spec.mission.problema"), [2, "mission", mk, "problema", fieldDomId("mission", mk, "problema")]);
  assert.equal(at("mission.objetivos.1")?.[3], "objetivos");
  const [s0] = form.stakeholders.map((r) => r.key);
  assert.deepEqual(at("stakeholders[STK-1].source"), [2, "stakeholders", s0, "cita", fieldDomId("stakeholders", s0, "cita")]);
  assert.deepEqual(at("stakeholders.0.intereses.0"), [2, "stakeholders", s0, "intereses", fieldDomId("stakeholders", s0, "intereses")]);
  const m1 = form.moes[1].key;
  assert.deepEqual(at("moes[MOE-2]"), [4, "moes", m1, null, fieldDomId("moes", m1, "id")]);
  assert.deepEqual(at("moes[MOE-2].unidad"), [4, "moes", m1, "unidad", fieldDomId("moes", m1, "unidad")]);
  const c0 = form.scenarios[0].key;
  assert.deepEqual(at("scenarios.0.pasos.2"), [5, "scenarios", c0, "pasos", fieldDomId("scenarios", c0, "pasos")]);
  // Fase 23: `mode_ids` de un escenario se edita y lleva a su control.
  assert.deepEqual(at("scenarios[SCN-1].mode_ids"), [5, "scenarios", c0, "mode_ids", fieldDomId("scenarios", c0, "mode_ids")]);
  const v0 = form.validations[0].key;
  assert.deepEqual(at("validations[VAL-1].metodo"), [11, "validations", v0, "metodo", fieldDomId("validations", v0, "metodo")]);
  const n0 = form.needs[0].key;
  assert.deepEqual(at("needs[NEED-1].stakeholder_ids"), [3, "needs", n0, "stakeholder_ids", fieldDomId("needs", n0, "stakeholder_ids")]);
  assert.equal(at("needs[NEED-1].owner")?.[3], "owner");
  const r0 = form.requirements[0].key;
  assert.deepEqual(at("requirements[REQ-SYS].moe_ids"), [6, "requirements", r0, "moe_ids", fieldDomId("requirements", r0, "moe_ids")]);
  assert.equal(locateField("stakeholders[STK-1].nombre", form)?.label, "STK-1 › nombre");
  for (const campo of ["stakeholders[STK-9].nombre", "moes.7.qoi", "validations[NO]", "metadatos"]) {
    assert.equal(locateField(campo, form), null, campo);
  }
  // Sin misión en el formulario, `sin_mision` sigue llevando al paso 2.
  const sin = load({ ...toySpec11(), sys_schema_version: "2.0" });
  assert.equal(locateField("mission", sin)?.step, 2);

  const f = (campo: string): Finding => ({ campo, regla: "r", mensaje: "m" });
  const by = findingsByStep(
    {
      errors: [f("mission.source"), f("moes[MOE-1].qoi"), f("validations[VAL-1].metodo")],
      warnings: [f("mission"), f("needs[NEED-1].stakeholder_ids"), f("scenarios[SCN-1]"), f("metadatos")],
    },
    form,
  );
  assert.deepEqual(by[2], { errors: 1, warnings: 1 });
  assert.deepEqual(by[3], { errors: 0, warnings: 1 });
  assert.deepEqual(by[4], { errors: 1, warnings: 0 });
  assert.deepEqual(by[5], { errors: 0, warnings: 1 });
  assert.deepEqual(by[11], { errors: 1, warnings: 0 });
  assert.deepEqual(by[REVIEW_STEP], { errors: 0, warnings: 1 });
}

// Borradores `schema: 2` (antes de la 2.0): se migran a `schema: 3` sin perder nada.
{
  /** Lo que habría guardado la vista 1.1 de una copia 2.0: secciones 2.0 en `specExtras`, filas sin campos 2.0. */
  const v2De = (spec: SystemSpecJson, edit?: (f: Record<string, unknown>) => void): string => {
    const f = JSON.parse(JSON.stringify(load(spec))) as Record<string, unknown>;
    const extras = f.specExtras as Record<string, unknown>;
    // Las secciones de la fase 21 también iban en `specExtras` en un borrador `schema: 2`.
    for (const k of ["mission", "stakeholders", "moes", "scenarios", "validations", "functions", "logical_elements", "allocations_arch"]) {
      if (k in spec) extras[k] = spec[k];
      delete f[k];
    }
    preFase23(f, spec);
    for (const r of f.needs as { values: Record<string, unknown> }[]) {
      delete r.values.stakeholder_ids;
      delete r.values.owner;
    }
    for (const r of f.requirements as { values: Record<string, unknown> }[]) {
      delete r.values.moe_ids;
      delete r.values.function_ids;
    }
    edit?.(f);
    return JSON.stringify({ schema: 2, form: f });
  };
  const m = parseDraft(v2De(toySpec20()));
  assert.ok(m);
  assert.deepEqual(m, load(toySpec20()), "las secciones y campos 2.0 salen de specExtras y de las filas originales");
  assert.equal(canon(specFromForm(m)), canon(toySpec20()));

  // Copia de una 1.1 con una edición a medias: sube a 2.0 y conserva la edición.
  const m11 = parseDraft(
    v2De(toySpec11(), (f) => {
      (f.needs as { values: Record<string, unknown> }[])[0].values.texto = "Empuje editado";
    }),
  );
  assert.ok(m11);
  assert.equal(m11.sysSchemaVersion, "2.0");
  assert.equal(m11.needs[0].values.texto, "Empuje editado");
  assert.deepEqual(m11.needs[0].values.stakeholder_ids, []);
  assert.equal(m11.needs[0].values.owner, "");
  assert.deepEqual(m11.requirements[0].values.moe_ids, []);
  assert.deepEqual([m11.mission, m11.stakeholders, m11.moes, m11.scenarios, m11.validations], [null, [], [], [], []]);
  const out = specFromForm(m11);
  assert.equal(out.sys_schema_version, "2.0");
  assert.equal(out.needs![0].texto, "Empuje editado");
  assert.ok(!("stakeholder_ids" in out.needs![0]), "un campo 2.0 vacío que el original no traía no aparece");

  // Sistema nuevo sin publicar guardado en `schema: 2`.
  const nuevo = JSON.parse(JSON.stringify({ ...emptyForm(), registryName: "nuevo", sysSchemaVersion: "1.1" })) as Record<string, unknown>;
  for (const k of ["mission", "stakeholders", "moes", "scenarios", "validations", "functions", "logical_elements", "allocations_arch"]) {
    delete nuevo[k];
  }
  assert.deepEqual(parseDraft(JSON.stringify({ schema: 2, form: nuevo })), { ...emptyForm(), registryName: "nuevo" });

  // Una fila corrupta sigue descartando el borrador `schema: 2` entero (T-20-20).
  assert.equal(parseDraft(v2De(toySpec20(), (f) => ((f.needs as unknown[])[0] = null))), null);
  // Las secciones 2.0 de `specExtras` se leen como en formFromSpec: lo que no es un objeto se ignora.
  const raro = parseDraft(
    v2De(toySpec20(), (f) => {
      const extras = f.specExtras as Record<string, unknown>;
      extras.stakeholders = [null, ...(extras.stakeholders as unknown[])];
      extras.mission = "texto";
    }),
  );
  assert.ok(raro);
  assert.equal(raro.mission, null);
  assert.deepEqual(raro.stakeholders.map((r) => r.values.id), ["STK-1", "STK-2"]);
}

// Diff 2.0: la misión llega en `general` (es un objeto, no una sección por clave).
{
  const base = toySpec11();
  const draft = toySpec20();
  const general = [
    { campo: "/sys_schema_version", antes: "1.1", despues: "2.0", unidad: null },
    { campo: "/mission/problema", antes: null, despues: "Poner 5 kg en LEO", unidad: null },
    { campo: "/mission/objetivos", antes: null, despues: ["Coste bajo"], unidad: null },
  ];
  const diff: SystemDiff = {
    secciones: {
      stakeholders: { added: ["STK-1", "STK-2"], removed: [], modified: [] },
      moes: { added: ["MOE-1"], removed: [], modified: [] },
      validations: { added: ["VAL-1"], removed: [], modified: [] },
      general: { cambios: general },
    },
    resumen: { added: 4, removed: 0, modified: 1 },
    sin_cambios: false,
  };
  const rows = diffRowsBySection(diff, base, draft);
  assert.deepEqual(rows.map((r) => r.section), [
    "general",
    "tree",
    "external_components",
    "mission",
    "stakeholders",
    "needs",
    "moes",
    "scenarios",
    "modes",
    "mode_transitions",
    "requirements",
    "functions",
    "logical_elements",
    "allocations_arch",
    "ports",
    "interfaces",
    "integration_steps",
    "budgets",
    "verifications",
    "validations",
    "decisions",
    "relations",
    "hook_contracts",
    "work_packages",
    "measures",
    "variants",
    // Paso 15 (fase 26): ciclo de vida y acuerdos.
    ...FASE26,
  ]);
  const of = (s: string) => rows.find((r) => r.section === s)!;
  assert.deepEqual(of("general").modified.map((r) => r.id), ["/sys_schema_version"]);
  assert.deepEqual(of("mission").modified, [
    { id: "mission", text: "Poner 5 kg en LEO", changes: [general[1], general[2]] },
  ]);
  assert.deepEqual(of("stakeholders").added, [
    { id: "STK-1", text: "Operador" },
    { id: "STK-2", text: "Regulador" },
  ]);
  assert.deepEqual(of("validations").added, [{ id: "VAL-1", text: "Pasa la MoE" }], "un caso de validación se nombra por su criterio");
  assert.deepEqual(changesByStep(rows), { 1: 1, 2: 3, 4: 1, 11: 1 });
}

// ── Arquitectura funcional y lógica (21-10; SYS-48, SYS-49, SYS-50, D-434..D-438) ──────────────────

// Ida y vuelta canónica 2.1: funciones con flujos y `mode_ids`, elementos lógicos, asignaciones y
// `requirements[].function_ids`; las secciones de las fases 22–26 siguen en `specExtras`.
{
  const spec = toySpec21();
  const form = load(spec);
  assert.deepEqual(form.functions.map((r) => r.values.id), ["F-1", "F-1.1", "F-1.2"]);
  assert.deepEqual(form.functions[0].values, {
    id: "F-1",
    nombre: "Propulsar",
    descripcion: "Función raíz",
    parent_id: "",
    entradas: [{ nombre: "Propulsante", flujo: "material", unidad: "kg/s", function_id: null }],
    salidas: [{ nombre: "F", unidad: "N" }],
    estado: "acordado",
    mode_ids: ["MOD-1"],
  });
  assert.equal(form.functions[1].values.parent_id, "F-1");
  assert.equal(form.functions[1].values.estado, "", "estado nulo = sin estado");
  assert.deepEqual(form.logical_elements[1].values, {
    id: "LOG-2",
    nombre: "Cámara",
    descripcion: "",
    parent_id: "",
    owner: "",
    estado: "",
  });
  assert.deepEqual(form.allocations_arch[1].values, {
    id: "AA-002",
    source_id: "LOG-1",
    source_kind: "logical_element",
    target_id: "comp_a",
    target_kind: "product_node",
    rationale: "",
  });
  assert.deepEqual(form.requirements[1].values.function_ids, ["F-1.1", "F-1.2"]);
  assert.equal(form.functions[0].original?.mode_ids !== undefined, true, "mode_ids viaja en la fila original");
  for (const k of ["functions", "logical_elements", "allocations_arch"]) assert.ok(!(k in form.specExtras), k);
  assert.ok(!("lifecycle" in form.specExtras), "desde la fase 26 las etapas y los gates van en sus filas");
  assert.ok(!("modes" in form.specExtras), "desde la fase 23 los modos van en sus filas");
  assert.ok(!("relations" in form.specExtras), "desde la fase 24 las relaciones van en sus filas");

  assert.equal(canon(specFromForm(form)), canon(toySpec21()), "ida y vuelta 2.1 sin cambios");
  const back = parseDraft(serializeDraft(form));
  assert.ok(back);
  assert.deepEqual(back, form);
  assert.equal(canon(specFromForm(back)), canon(toySpec21()));
  assert.deepEqual(shapeErrors(form), {}, "la 2.1 copiada no tiene errores de forma");

  // Los flujos se copian: editar el formulario no toca la spec cargada, ni la spec publicada el formulario.
  form.functions[0].values.entradas[0].nombre = "Otro";
  assert.equal(spec.functions![0].entradas![0].nombre, "Propulsante");
  const out = specFromForm(form);
  out.functions![0].entradas![0].nombre = "Tercero";
  assert.equal(form.functions[0].values.entradas[0].nombre, "Otro");
}

// Edición 2.1: lo que el formulario no edita se conserva y los vacíos salen como null.
{
  const form = load(toySpec21());
  const [f0, f1, f2] = form.functions;
  f0.values.estado = "";
  f1.values = { ...f1.values, nombre: "Bombear LOX", parent_id: "" };
  // Conexión nueva F-1.2 → F-1.1 escrita en los dos extremos (convención de D-437).
  f2.values.salidas = [{ nombre: "Gas", flujo: "termico", unidad: "W", function_id: "F-1.1", descripcion: "" }];
  f1.values.entradas = [{ nombre: "Gas", flujo: "termico", unidad: "W", function_id: "F-1.2", descripcion: "" }];
  form.logical_elements[0].values.owner = "";
  form.allocations_arch[1].values.rationale = "Revisado";
  form.requirements[0].values.function_ids = ["F-1.1"];
  const out = specFromForm(form);
  assert.equal(out.functions![0].estado, null);
  assert.deepEqual(out.functions![0].mode_ids, ["MOD-1"], "mode_ids (fase 23) intacto al editar");
  assert.equal(out.functions![1].nombre, "Bombear LOX");
  assert.equal(out.functions![1].parent_id, null);
  assert.deepEqual(out.functions![1].mode_ids, []);
  assert.deepEqual(out.functions![1].salidas, toySpec21().functions![1].salidas, "claves propias de un flujo (nota) intactas");
  assert.deepEqual(out.functions![2].salidas, [{ nombre: "Gas", flujo: "termico", unidad: "W", function_id: "F-1.1", descripcion: "" }]);
  assert.deepEqual(out.functions![1].entradas, [{ nombre: "Gas", flujo: "termico", unidad: "W", function_id: "F-1.2", descripcion: "" }]);
  assert.ok(!("estado" in out.functions![2]), "un estado vacío que el original no traía no aparece");
  assert.equal(out.logical_elements![0].owner, null);
  assert.ok(!("descripcion" in out.logical_elements![1]));
  assert.deepEqual(out.allocations_arch![1], { ...toySpec21().allocations_arch![1], rationale: "Revisado" });
  assert.ok(!("rationale" in out.allocations_arch![2]));
  assert.deepEqual(out.requirements[0].function_ids, ["F-1.1"]);
  assert.deepEqual(out.requirements[0].mode_ids, ["MOD-1"]);
  for (const k of ["modes", "relations", "lifecycle"]) assert.deepEqual(out[k], toySpec21()[k], k);

  // Filas nuevas con los valores en blanco.
  const nuevo = emptyForm();
  nuevo.functions = [{ key: "f", original: null, values: { ...blankFunctionValues(), id: "F-9", nombre: "N" } }];
  nuevo.logical_elements = [{ key: "l", original: null, values: { ...blankLogicalElementValues(), id: "LOG-9", nombre: "L" } }];
  nuevo.allocations_arch = [
    { key: "a", original: null, values: { ...blankArchAllocationValues(), id: "AA-001", source_id: "F-9", target_id: "LOG-9" } },
  ];
  nuevo.requirements = [{ key: "r", original: null, values: { ...blankRequirementValues(), id: "R-9", function_ids: ["F-9"] } }];
  const spec = specFromForm(nuevo);
  assert.deepEqual(spec.functions, [
    { id: "F-9", nombre: "N", descripcion: "", parent_id: null, entradas: [], salidas: [], estado: "propuesto" },
  ]);
  assert.deepEqual(spec.logical_elements, [
    { id: "LOG-9", nombre: "L", descripcion: "", parent_id: null, owner: null, estado: "propuesto" },
  ]);
  assert.deepEqual(spec.allocations_arch, [
    {
      id: "AA-001",
      source_id: "F-9",
      source_kind: "function",
      target_id: "LOG-9",
      target_kind: "logical_element",
      rationale: "",
    },
  ]);
  assert.deepEqual(spec.requirements[0].function_ids, ["F-9"]);

  // Un formulario 1.1 no escribe la arquitectura ni `function_ids`, aunque tenga filas (el esquema 1.1 lo rechaza).
  const f11 = load(toySpec11());
  f11.functions = nuevo.functions;
  f11.logical_elements = nuevo.logical_elements;
  f11.allocations_arch = nuevo.allocations_arch;
  f11.requirements[0].values.function_ids = ["F-9"];
  const out11 = specFromForm(f11);
  for (const k of ["functions", "logical_elements", "allocations_arch"]) assert.ok(!(k in out11), k);
  assert.ok(!("function_ids" in out11.requirements[0]));
}

// Campos que se conservan sin editar en la arquitectura.
{
  const form = load(toySpec21());
  const p = preservedFields(form);
  // Desde la fase 23 `mode_ids` de una función se edita: ya no se conserva aparte.
  assert.deepEqual(p.functions, {});
  assert.deepEqual(p.logical_elements, {});
  assert.deepEqual(p.allocations_arch, { [form.allocations_arch[1].key]: ["revisado_por"] });
  assert.ok(!(p.requirements[form.requirements[1].key] ?? []).includes("function_ids"));
  const vacio = preservedFields(emptyForm());
  assert.deepEqual([vacio.functions, vacio.logical_elements, vacio.allocations_arch], [{}, {}, {}]);
}

// Errores de forma de la arquitectura, en el orden de los pasos (6 → 7 → 8).
{
  const form = load(toySpec21());
  const e = (section: FormSection, key: string, field: string) => shapeErrors(form)[fieldDomId(section, key, field)];
  const [f0] = form.functions;
  const [l0] = form.logical_elements;
  const [a0, a1] = form.allocations_arch;
  f0.values = { ...f0.values, id: "", nombre: " " };
  assert.equal(e("functions", f0.key, "id"), "required");
  assert.equal(e("functions", f0.key, "nombre"), "required");
  l0.values = { ...l0.values, nombre: "" };
  assert.equal(e("logical_elements", l0.key, "nombre"), "required");
  a0.values = { ...a0.values, source_id: "", target_id: "" };
  assert.equal(e("allocations_arch", a0.key, "source_id"), "required");
  assert.equal(e("allocations_arch", a0.key, "target_id"), "required");
  // Sólo dos pares de `kind` válidos: función → elemento lógico y elemento lógico → nodo de producto.
  a1.values = { ...a1.values, source_kind: "componente" };
  assert.equal(e("allocations_arch", a1.key, "source_kind"), "required");
  a1.values = { ...a1.values, source_kind: "logical_element", target_kind: "logical_element" };
  assert.equal(e("allocations_arch", a1.key, "source_kind"), undefined);
  assert.equal(e("allocations_arch", a1.key, "target_kind"), "required");
  a1.values = { ...a1.values, source_kind: "function" };
  assert.equal(e("allocations_arch", a1.key, "target_kind"), undefined);
  // Un `source_kind` que coincide con una clave del prototipo no cuela como par válido.
  for (const kind of ["constructor", "toString", "__proto__", ""]) {
    a1.values = { ...a1.values, source_kind: kind };
    assert.equal(e("allocations_arch", a1.key, "source_kind"), "required", kind);
  }

  const orden = load(toySpec21());
  orden.requirements[0].values.texto = "";
  orden.functions[1].values.nombre = "";
  orden.allocations_arch[0].values.id = "";
  orden.interfaces[0].values.id = "";
  assert.deepEqual(Object.keys(shapeErrors(orden)), [
    fieldDomId("requirements", orden.requirements[0].key, "texto"),
    fieldDomId("functions", orden.functions[1].key, "nombre"),
    fieldDomId("allocations_arch", orden.allocations_arch[0].key, "id"),
    fieldDomId("interfaces", orden.interfaces[0].key, "id"),
  ]);
}

// Localizar hallazgos de la arquitectura (paso 7) y de `requirements[].function_ids` (paso 6).
{
  const form = load(toySpec21());
  const at = (campo: string) => {
    const l = locateField(campo, form);
    return l ? [l.step, l.section, l.rowKey, l.field, l.domId] : null;
  };
  const [k0, k1, k2] = form.functions.map((r) => r.key);
  assert.deepEqual(at("functions[F-1.1].parent_id"), [7, "functions", k1, "parent_id", fieldDomId("functions", k1, "parent_id")]);
  assert.deepEqual(at("functions.2.entradas.0.function_id"), [7, "functions", k2, "entradas", fieldDomId("functions", k2, "entradas")]);
  assert.deepEqual(at("spec.functions[F-1].salidas"), [7, "functions", k0, "salidas", fieldDomId("functions", k0, "salidas")]);
  // `mode_ids` no se edita: el foco va al id de la fila.
  assert.deepEqual(at("functions[F-1].mode_ids"), [7, "functions", k0, "mode_ids", fieldDomId("functions", k0, "mode_ids")]);
  const l1 = form.logical_elements[1].key;
  assert.deepEqual(at("logical_elements[LOG-2].owner"), [7, "logical_elements", l1, "owner", fieldDomId("logical_elements", l1, "owner")]);
  assert.deepEqual(at("logical_elements.1"), [7, "logical_elements", l1, null, fieldDomId("logical_elements", l1, "id")]);
  const a1 = form.allocations_arch[1].key;
  assert.deepEqual(at("allocations_arch[AA-002].target_id"), [
    7,
    "allocations_arch",
    a1,
    "target_id",
    fieldDomId("allocations_arch", a1, "target_id"),
  ]);
  assert.equal(at("allocations_arch.0.source_kind")?.[3], "source_kind");
  const r1 = form.requirements[1].key;
  assert.deepEqual(at("requirements[REQ-A].function_ids"), [6, "requirements", r1, "function_ids", fieldDomId("requirements", r1, "function_ids")]);
  assert.equal(at("requirements.0.function_ids.0")?.[3], "function_ids");
  assert.equal(locateField("functions[F-1.1].nombre", form)?.label, "F-1.1 › nombre");
  for (const campo of ["functions[F-9].nombre", "allocations_arch.7", "logical_elements[NO]", "functions"]) {
    assert.equal(locateField(campo, form), null, campo);
  }
  const f = (campo: string): Finding => ({ campo, regla: "r", mensaje: "m" });
  const by = findingsByStep(
    {
      errors: [f("functions[F-1].nombre"), f("allocations_arch[AA-001].target_id"), f("interfaces[IF-1].id")],
      warnings: [f("logical_elements[LOG-1]"), f("requirements[REQ-A].function_ids")],
    },
    form,
  );
  assert.deepEqual(by[7], { errors: 2, warnings: 1 });
  assert.deepEqual(by[6], { errors: 0, warnings: 1 });
  assert.deepEqual(by[8], { errors: 1, warnings: 0 });
}

// Borradores `schema: 3` → 4 (`draftV3toV4`) y migración encadenada (1 → 4, 2 → 4, 3 → 4), sin perder
// `mode_ids` ni las secciones de las fases 22–26 (T-21-18).
{
  const ARCH = ["functions", "logical_elements", "allocations_arch"];
  const S20 = ["mission", "stakeholders", "moes", "scenarios", "validations"];
  const S11 = ["needs", "verifications", "decisions"];
  const REQ11 = ["need_ids", "estado", "prioridad", "estabilidad", "owner"];
  /** El borrador que habría guardado la vista del `schema` dado: lo que no editaba, en `specExtras`. */
  const oldDraft = (schema: 1 | 2 | 3, spec: SystemSpecJson, edit?: (f: Record<string, unknown>) => void): string => {
    const f = JSON.parse(JSON.stringify(load(spec))) as Record<string, unknown>;
    const extras = f.specExtras as Record<string, unknown>;
    const lifted = [...ARCH, ...(schema <= 2 ? S20 : []), ...(schema === 1 ? S11 : [])];
    for (const k of lifted) {
      if (k in spec) extras[k] = spec[k];
      delete f[k];
    }
    preFase23(f, spec);
    if (schema === 1) {
      extras.sys_schema_version = spec.sys_schema_version;
      delete f.sysSchemaVersion;
    }
    const reqDrop = ["function_ids", ...(schema <= 2 ? ["moe_ids"] : []), ...(schema === 1 ? REQ11 : [])];
    for (const r of f.requirements as { values: Record<string, unknown> }[]) for (const k of reqDrop) delete r.values[k];
    if (schema === 2) {
      for (const r of f.needs as { values: Record<string, unknown> }[]) {
        delete r.values.stakeholder_ids;
        delete r.values.owner;
      }
    }
    edit?.(f);
    return JSON.stringify({ schema, form: f });
  };

  for (const schema of [1, 2, 3] as const) {
    const m = parseDraft(oldDraft(schema, toySpec21()));
    assert.ok(m, `schema ${schema}`);
    assert.deepEqual(m, load(toySpec21()), `schema ${schema}: la arquitectura sale de specExtras y function_ids de la fila original`);
    assert.equal(canon(specFromForm(m)), canon(toySpec21()), `schema ${schema}`);
    assert.deepEqual(m.functions[0].original?.mode_ids, ["MOD-1"]);
    // Fase 26: las etapas salen de `specExtras` a sus filas (draftV8toV9) y vuelven intactas.
    assert.equal("lifecycle" in m.specExtras, false);
    assert.deepEqual(specFromForm(m).lifecycle, toySpec21().lifecycle, `${schema}: lifecycle`);
    // Fase 24: las relaciones salen de `specExtras` a sus filas (draftV6toV7) y vuelven intactas.
    assert.equal("relations" in m.specExtras, false);
    assert.deepEqual(specFromForm(m).relations, toySpec21().relations, `${schema}: relations`);
    // Fase 23: los modos salen de `specExtras` a sus filas (draftV5toV6) y vuelven intactos.
    assert.equal("modes" in m.specExtras, false);
    assert.deepEqual(specFromForm(m).modes, toySpec21().modes, `${schema}: modes`);
  }

  // Una edición a medias de un borrador `schema: 3` se conserva.
  const editado = parseDraft(
    oldDraft(3, toySpec21(), (f) => {
      (f.requirements as { values: Record<string, unknown> }[])[1].values.texto = "Masa editada";
    }),
  );
  assert.ok(editado);
  assert.equal(editado.requirements[1].values.texto, "Masa editada");
  assert.deepEqual(editado.requirements[1].values.function_ids, ["F-1.1", "F-1.2"]);

  // Una 2.0 sin arquitectura sigue sin ella (no se añaden claves) y las secciones quedan vacías.
  const escueta = { ...toySpec11(), sys_schema_version: "2.0" };
  const m3 = parseDraft(oldDraft(3, escueta));
  assert.ok(m3);
  assert.deepEqual([m3.functions, m3.logical_elements, m3.allocations_arch], [[], [], []]);
  assert.equal(canon(specFromForm(m3)), canon(escueta));

  // Sistema nuevo sin publicar guardado en `schema: 3`.
  const nuevo = JSON.parse(JSON.stringify({ ...emptyForm(), registryName: "nuevo" })) as Record<string, unknown>;
  for (const k of ARCH) delete nuevo[k];
  assert.deepEqual(parseDraft(JSON.stringify({ schema: 3, form: nuevo })), { ...emptyForm(), registryName: "nuevo" });

  // Lo de `specExtras` se lee como en formFromSpec: lo que no es un objeto se ignora.
  const raro = parseDraft(
    oldDraft(3, toySpec21(), (f) => {
      const extras = f.specExtras as Record<string, unknown>;
      extras.functions = [null, ...(extras.functions as unknown[])];
      extras.logical_elements = "texto";
    }),
  );
  assert.ok(raro);
  assert.deepEqual(raro.functions.map((r) => r.values.id), ["F-1", "F-1.1", "F-1.2"]);
  assert.deepEqual(raro.logical_elements, []);
  // Una fila corrupta sigue descartando el borrador `schema: 3` entero.
  assert.equal(parseDraft(oldDraft(3, toySpec21(), (f) => ((f.requirements as unknown[])[0] = null))), null);

  // `schema: 4` corrupto: `null` sin lanzar (T-21-18).
  const v4 = (path: string, value?: unknown): string => {
    const d = JSON.parse(serializeDraft(load(toySpec21()))) as { form: Record<string, unknown> };
    const parts = path.split(".");
    const last = parts.pop() as string;
    let node = d.form;
    for (const p of parts) node = node[p] as Record<string, unknown>;
    if (value === undefined) delete node[last];
    else node[last] = value;
    return JSON.stringify(d);
  };
  assert.ok(parseDraft(v4("registryName", "toy")));
  const malos4: [string, unknown?][] = [
    ["functions"],
    ["logical_elements", {}],
    ["allocations_arch", [null]],
    ["functions.0.values.entradas", "x"],
    ["functions.0.values.entradas", ["x"]],
    ["functions.0.values.salidas", [{ unidad: "N" }]],
    ["functions.0.values.salidas", [{ nombre: 3 }]],
    ["functions.0.values.estado", null],
    ["functions.1.original", "x"],
    ["logical_elements.0.values.owner", 3],
    ["allocations_arch.0.values.source_kind", 1],
    ["allocations_arch.0.key"],
    ["requirements.0.values.function_ids", [1]],
    ["requirements.0.values.function_ids", "F-1"],
  ];
  for (const [path, value] of malos4) assert.equal(parseDraft(v4(path, value)), null, `schema 4: ${path}`);
}

// Diff 2.1: las tres secciones van con el paso 7, cada fila con su nombre (o «origen → destino»).
{
  const base = toySpec20();
  const draft = toySpec21();
  const diff: SystemDiff = {
    secciones: {
      functions: {
        added: ["F-1.1", "F-1.2"],
        removed: [],
        modified: [{ id: "F-1", cambios: [{ campo: "/descripcion", antes: "", despues: "Función raíz", unidad: null }] }],
      },
      logical_elements: { added: ["LOG-1", "LOG-2"], removed: [], modified: [] },
      allocations_arch: { added: ["AA-001"], removed: [], modified: [] },
      requirements: { added: [], removed: [], modified: [{ id: "REQ-A", cambios: [{ campo: "/function_ids", antes: [], despues: ["F-1.1", "F-1.2"], unidad: null }] }] },
    },
    resumen: { added: 5, removed: 0, modified: 2 },
    sin_cambios: false,
  };
  const rows = diffRowsBySection(diff, base, draft);
  const of = (s: string) => rows.find((r) => r.section === s)!;
  assert.deepEqual(of("functions").added, [
    { id: "F-1.1", text: "Bombear" },
    { id: "F-1.2", text: "Quemar" },
  ]);
  assert.equal(of("functions").modified[0].text, "Propulsar");
  assert.deepEqual(of("logical_elements").added.map((r) => r.text), ["Turbobomba", "Cámara"]);
  assert.deepEqual(of("allocations_arch").added, [{ id: "AA-001", text: "F-1.1 → LOG-1" }]);
  assert.deepEqual(changesByStep(rows), { 6: 1, 7: 6 });

  // Entre dos 1.x las secciones de la arquitectura no salen si no traen cambios.
  const rows11 = diffRowsBySection({ secciones: {}, resumen: { added: 0, removed: 0, modified: 0 }, sin_cambios: true }, toySpec11(), toySpec11());
  for (const s of ["functions", "logical_elements", "allocations_arch"]) assert.ok(!rows11.some((r) => r.section === s), s);
}

// ── Fase 22 (22-12): puertos, hojas sin modelo, integración y borrador `schema: 5` ──

/** 2.1 con puertos, una interfaz tipada y otra migrada sin tipo, una hoja COTS y dos pasos de integración. */
function toySpec22(): SystemSpecJson {
  const s = toySpec21();
  return {
    ...s,
    interfaces: [
      { ...s.interfaces[0], from_port: "PRT-001", to_port: "PRT-002", flujo: "material" },
      { id: "IF-2", nombre: "Migrada", from_node: "comp_b", to_node: "comp_a", from_port: null, to_port: null, flujo: null, variables: [{ nombre: "q", from_output: "q", to_input: "q", unit: "W" }] },
    ],
    ports: [
      { id: "PRT-001", node_id: "comp_a", nombre: "salida LOX", direccion: "salida", flujo: "material", unidad: "kg/s", descripcion: "" },
      { id: "PRT-002", node_id: "comp_b", nombre: "entrada LOX", direccion: "entrada", flujo: "material", unidad: null, rotulo: "J1" },
      { id: "PRT-003", node_id: "comp_b", nombre: "calor", direccion: "bidireccional", flujo: null },
    ],
    external_components: [
      {
        id: "EC-001",
        node_id: "comp_b",
        kind: "cots",
        referencia: "M-100",
        proveedor: "ACME",
        parametros: { serie: "B", cantidad: 2, certificado: true },
        magnitudes: [
          {
            nombre: "masa",
            valor: 1.25,
            unidad: "kg",
            source: { cita: "", attachment_id: "a".repeat(64), research_file: "datasheet.pdf", pagina: 4, tabla: 2 },
          },
          { nombre: "empuje", valor: 1500.0000000001, unidad: "N", descripcion: "a nivel del mar", source: { cita: "Catálogo", figura: "3a" } },
        ],
        descripcion: "",
        source: { cita: "Hoja de datos", doi: "10.1/x", figura: 7 },
        revisado_por: "Ana",
      },
    ],
    integration_steps: [
      { id: "INT-001", nombre: "Montar", node_ids: ["comp_a"], interface_ids: ["IF-1"], predecesor_ids: [], descripcion: "", estado: "planificada" },
      { id: "INT-002", nombre: "Probar", predecesor_ids: ["INT-001"], lote: 3 },
    ],
  };
}

// Ida y vuelta canónica sin tocar nada (D-334): lo no editado viaja intacto, también en `source`.
{
  const form = load(toySpec22());
  assert.deepEqual(form.ports.map((r) => r.values.id), ["PRT-001", "PRT-002", "PRT-003"]);
  assert.equal(form.ports[2].values.flujo, "", "un flujo nulo se edita como vacío, sin inventar");
  assert.equal(form.external_components[0].values.magnitudes[0].values.pagina, "4");
  assert.deepEqual(form.external_components[0].values.parametros, [
    { clave: "serie", valor: "B" },
    { clave: "cantidad", valor: 2 },
    { clave: "certificado", valor: true },
  ]);
  assert.deepEqual(form.integration_steps.map((r) => r.values.id), ["INT-001", "INT-002"]);
  assert.equal(form.interfaces[0].values.from_port, "PRT-001");
  assert.equal(form.interfaces[1].values.flujo, "");
  for (const k of ["ports", "external_components", "integration_steps"]) assert.ok(!(k in form.specExtras), k);
  assert.ok(!("lifecycle" in form.specExtras), "desde la fase 26 las etapas y los gates van en sus filas");
  assert.ok(!("modes" in form.specExtras), "desde la fase 23 los modos van en sus filas");
  assert.ok(!("relations" in form.specExtras), "desde la fase 24 las relaciones van en sus filas");
  const out = specFromForm(form);
  assert.equal(canon(out), canon(toySpec22()));
  // Interfaz migrada (D-448): sigue con `flujo: null`, sin tipo inventado.
  assert.equal(out.interfaces[1].flujo, null);
  assert.equal(out.interfaces[1].from_port, null);
  const p = preservedFields(form);
  assert.deepEqual(p.ports[form.ports[1].key], ["rotulo"]);
  assert.deepEqual(p.external_components[form.external_components[0].key], ["revisado_por", "source.doi"]);
  assert.deepEqual(p.integration_steps[form.integration_steps[1].key], ["lote"]);
}

// `pagina` y `tabla` salen siempre como entero o `null` (`ParamSource`), `figura` entero o texto.
{
  const form = load(toySpec22());
  const ec = form.external_components[0];
  const [masa, empuje] = ec.values.magnitudes;
  masa.values.pagina = " 4 ";
  masa.values.tabla = "Tabla 2";
  empuje.values.pagina = "12";
  empuje.values.figura = "5";
  ec.values.tabla = "1.5";
  let out = specFromForm(form);
  let mags = out.external_components![0].magnitudes!;
  assert.equal(mags[0].source?.pagina, 4);
  assert.equal(typeof mags[0].source?.pagina, "number");
  assert.equal(mags[0].source?.tabla, null, "«Tabla 2» no es un entero: nunca sale como texto");
  assert.equal(mags[1].source?.pagina, 12);
  assert.equal(typeof mags[1].source?.pagina, "number");
  assert.equal(mags[1].source?.figura, 5);
  assert.ok(!("tabla" in (out.external_components![0].source ?? {})), "una tabla no entera sin clave original no aparece");

  // Fila nueva escrita a mano: `pagina: 4` y `tabla: 2` como números; texto en figura.
  form.external_components.push({
    key: "nueva",
    original: null,
    values: {
      id: "EC-002",
      node_id: "comp_a",
      kind: "black_box",
      referencia: "",
      proveedor: "",
      parametros: [{ clave: "modelo", valor: "X" }],
      magnitudes: [
        {
          key: "nm",
          original: null,
          values: { nombre: "masa", valor: "2", unidad: "kg", descripcion: "", cita: "Ensayo", attachment_id: "", research_file: "", pagina: "4", tabla: "2", figura: "Fig. 3" },
        },
      ],
      descripcion: "",
      cita: "",
      attachment_id: " " + "c".repeat(64) + " ",
      research_file: "",
      pagina: "",
      tabla: "",
      figura: "",
    },
  });
  out = specFromForm(form);
  const nueva = out.external_components![1];
  mags = nueva.magnitudes!;
  assert.equal(mags[0].source?.pagina, 4);
  assert.equal(typeof mags[0].source?.pagina, "number");
  assert.equal(mags[0].source?.tabla, 2);
  assert.equal(typeof mags[0].source?.tabla, "number");
  assert.equal(mags[0].source?.figura, "Fig. 3");
  assert.equal(mags[0].valor, 2);
  assert.equal(nueva.source?.attachment_id, "c".repeat(64), "attachment_id recortado");
  assert.deepEqual(nueva.parametros, { modelo: "X" });

  // Sólo página y tabla no bastan como procedencia: la fuente sale nula.
  form.external_components[1].values.magnitudes[0].values.cita = "";
  assert.equal(specFromForm(form).external_components![1].magnitudes![0].source, null);
}

// Puertos e integración nuevos; 1.0/1.1 sin ningún campo de la fase 22.
{
  const form = load(toySpec22());
  assert.equal(nextPortId(form.ports), "PRT-004");
  assert.equal(nextExternalId(form.external_components), "EC-002");
  assert.equal(nextIntegrationStepId(form.integration_steps), "INT-003");
  assert.equal(nextPortId([]), "PRT-001");
  assert.equal(parseOptionalInt(""), null);
  assert.equal(parseOptionalInt(" 7 "), 7);
  assert.equal(parseOptionalInt("-1"), null);
  assert.equal(parseOptionalInt("1e3"), null);
  form.ports.push({ key: "np", original: null, values: { ...blankPortValues(), id: "PRT-004", node_id: "comp_a", nombre: "nuevo" } });
  form.integration_steps.push({
    key: "ni",
    original: null,
    values: { ...blankIntegrationStepValues(), id: "INT-003", nombre: "Integrar", predecesor_ids: ["INT-002", " "] },
  });
  const out = specFromForm(form);
  assert.deepEqual(out.ports![3], { id: "PRT-004", node_id: "comp_a", nombre: "nuevo", direccion: "salida", flujo: null, unidad: null, descripcion: "" });
  assert.deepEqual(out.integration_steps![2], {
    id: "INT-003",
    nombre: "Integrar",
    node_ids: [],
    interface_ids: [],
    predecesor_ids: ["INT-002"],
    descripcion: "",
    estado: "planificada",
  });
  // Errores de forma de las filas nuevas.
  form.ports[3].values.direccion = "arriba";
  form.external_components[0].values.magnitudes[0].values.pagina = "cuatro";
  const errs = shapeErrors(form);
  assert.equal(errs[fieldDomId("ports", "np", "direccion")], "required");
  assert.equal(errs[fieldDomId("external_components", form.external_components[0].values.magnitudes[0].key, "pagina")], "number");

  for (const spec of [toySpec(), toySpec11()]) {
    const f = load(spec);
    f.ports.push({ key: "x", original: null, values: { ...blankPortValues(), id: "PRT-1" } });
    f.interfaces[0].values.flujo = "material";
    const o = specFromForm(f);
    for (const k of ["ports", "external_components", "integration_steps"]) assert.ok(!(k in o), `${spec.sys_schema_version ?? "1.0"}: ${k}`);
    for (const k of ["from_port", "to_port", "flujo"]) assert.ok(!(k in o.interfaces[0]), `${spec.sys_schema_version ?? "1.0"}: ${k}`);
  }
}

// Localización de los hallazgos del servidor (22-01): `ports[PRT]`, `interfaces[IF].from_port`…
{
  const form = load(toySpec22());
  const at = (campo: string) => {
    const l = locateField(campo, form);
    return l ? [l.step, l.section, l.rowKey, l.subRowKey, l.field] : null;
  };
  const pk = form.ports[1].key;
  assert.deepEqual(at("ports[PRT-002]"), [8, "ports", pk, null, null]);
  assert.deepEqual(at("ports[PRT-002].flujo"), [8, "ports", pk, null, "flujo"]);
  const ik = form.interfaces[0].key;
  assert.deepEqual(at("interfaces[IF-1].from_port"), [8, "interfaces", ik, null, "from_port"]);
  assert.deepEqual(at("interfaces[IF-1].flujo"), [8, "interfaces", ik, null, "flujo"]);
  const ek = form.external_components[0].key;
  const mk = form.external_components[0].values.magnitudes[0].key;
  assert.deepEqual(at("external_components[EC-001].kind"), [1, "external_components", ek, null, "kind"]);
  assert.deepEqual(at("external_components[EC-001].source.figura"), [1, "external_components", ek, null, "figura"]);
  assert.deepEqual(at("external_components[EC-001].magnitudes[masa].source.pagina"), [1, "external_components", ek, mk, "pagina"]);
  assert.deepEqual(at("external_components.0.magnitudes.0.valor"), [1, "external_components", ek, mk, "valor"]);
  const sk = form.integration_steps[1].key;
  assert.deepEqual(at("integration_steps[INT-002].predecesor_ids"), [8, "integration_steps", sk, null, "predecesor_ids"]);
  for (const campo of ["ports[NO]", "external_components[EC-9].kind", "integration_steps.7"]) assert.equal(locateField(campo, form), null, campo);
}

// Borrador del esquema actual (7 desde la fase 24): se escribe con 7 y vuelve idéntico sin migrarse otra vez.
{
  const form = load(toySpec22());
  // Filas editadas tras cargar: si el 5 pasara otra vez por draftV4toV5, se perderían.
  form.ports[0].values.nombre = "salida LOX editada";
  form.external_components[0].values.magnitudes[0].values.valor = "1.5";
  form.external_components[0].values.parametros.push({ clave: "nuevo", valor: null });
  form.integration_steps[1].values.predecesor_ids = [];
  form.interfaces[1].values.flujo = "termico";
  const text = serializeDraft(form);
  assert.equal(JSON.parse(text).schema, 9);
  assert.deepEqual(parseDraft(text), form);
  // Un 5 cuyas secciones siguen además en `specExtras` (manipulado) no se vuelve a levantar de ahí.
  const d = JSON.parse(text) as { form: Record<string, unknown> };
  (d.form.specExtras as Record<string, unknown>).ports = [{ id: "PRT-X", node_id: "comp_a", nombre: "x", direccion: "salida" }];
  assert.deepEqual(parseDraft(JSON.stringify(d))?.ports, form.ports);

  // Borrador 5 corrupto: `null` sin lanzar.
  const v5 = (edit: (f: Record<string, unknown>) => void): string => {
    const x = JSON.parse(text) as { form: Record<string, unknown> };
    edit(x.form);
    return JSON.stringify(x);
  };
  const malos5: ((f: Record<string, unknown>) => void)[] = [
    (f) => delete f.ports,
    (f) => (f.external_components = {}),
    (f) => (f.integration_steps = [null]),
    (f) => (((f.external_components as Record<string, unknown>[])[0].values as Record<string, unknown>).parametros = { a: 1 }),
    (f) => (((f.external_components as Record<string, unknown>[])[0].values as Record<string, unknown>).parametros = [{ clave: "a", valor: {} }]),
    (f) => (((f.external_components as Record<string, unknown>[])[0].values as Record<string, unknown>).magnitudes = [{ key: 1 }]),
    (f) => (((f.external_components as Record<string, unknown>[])[0].values as Record<string, unknown>).pagina = 4),
    (f) => (((f.ports as Record<string, unknown>[])[0].values as Record<string, unknown>).flujo = null),
    (f) => (((f.integration_steps as Record<string, unknown>[])[0].values as Record<string, unknown>).node_ids = [1]),
  ];
  malos5.forEach((edit, i) => assert.equal(parseDraft(v5(edit)), null, `schema 5 malo ${i}`));
}

// Borrador `schema: 4` escrito a mano: las tres secciones salen de `specExtras` y los puertos y el flujo
// de una interfaz salen de su fila original (si no, specFromForm los pisaría con `null`).
{
  const spec = toySpec22();
  const f = JSON.parse(JSON.stringify(load(spec))) as Record<string, unknown>;
  const extras = f.specExtras as Record<string, unknown>;
  for (const k of ["ports", "external_components", "integration_steps"]) {
    extras[k] = spec[k];
    delete f[k];
  }
  preFase23(f, spec);
  for (const r of f.interfaces as { values: Record<string, unknown> }[]) {
    delete r.values.from_port;
    delete r.values.to_port;
    delete r.values.flujo;
  }
  const m = parseDraft(JSON.stringify({ schema: 4, form: f }));
  assert.ok(m);
  assert.deepEqual(m.ports.map((r) => r.values.id), ["PRT-001", "PRT-002", "PRT-003"]);
  assert.equal(m.external_components[0].values.magnitudes.length, 2);
  assert.deepEqual(m.integration_steps.map((r) => r.values.id), ["INT-001", "INT-002"]);
  for (const k of ["ports", "external_components", "integration_steps"]) assert.ok(!(k in m.specExtras), `4: ${k}`);
  assert.equal(m.interfaces[0].values.from_port, "PRT-001");
  assert.equal(m.interfaces[0].values.flujo, "material");
  assert.deepEqual(m, load(spec));
  const out = specFromForm(m);
  assert.equal(out.interfaces[0].from_port, "PRT-001");
  assert.equal(canon(out), canon(spec));

  // Cadena completa 1 → 6: un borrador `schema: 1` de una copia 2.0 llega con las tres secciones.
  const v1 = JSON.parse(JSON.stringify(load(spec))) as Record<string, unknown>;
  const ex1 = v1.specExtras as Record<string, unknown>;
  for (const k of ["ports", "external_components", "integration_steps", "functions", "logical_elements", "allocations_arch", "mission", "stakeholders", "moes", "scenarios", "validations", "needs", "verifications", "decisions"]) {
    if (k in spec) ex1[k] = spec[k];
    delete v1[k];
  }
  preFase23(v1, spec);
  ex1.sys_schema_version = spec.sys_schema_version;
  delete v1.sysSchemaVersion;
  const m1 = parseDraft(JSON.stringify({ schema: 1, form: v1 }));
  assert.ok(m1);
  assert.deepEqual(m1.ports.map((r) => r.values.id), ["PRT-001", "PRT-002", "PRT-003"]);
  assert.equal(canon(specFromForm(m1)), canon(spec));
}

// Diff 2.2: puertos e integración con el paso 8, hojas sin modelo con el 1 (nombradas por su referencia).
{
  const draft = toySpec22();
  const diff: SystemDiff = {
    secciones: {
      ports: { added: ["PRT-003"], removed: [], modified: [] },
      external_components: { added: ["EC-001"], removed: [], modified: [] },
      integration_steps: { added: ["INT-001"], removed: [], modified: [] },
    },
    resumen: { added: 3, removed: 0, modified: 0 },
    sin_cambios: false,
  };
  const rows = diffRowsBySection(diff, toySpec21(), draft);
  const of = (s: string) => rows.find((r) => r.section === s)!;
  assert.deepEqual(of("ports").added, [{ id: "PRT-003", text: "calor" }]);
  assert.deepEqual(of("external_components").added, [{ id: "EC-001", text: "M-100" }]);
  assert.deepEqual(of("integration_steps").added, [{ id: "INT-001", text: "Montar" }]);
  assert.deepEqual(changesByStep(rows), { 1: 1, 8: 2 });
  const rows11 = diffRowsBySection({ secciones: {}, resumen: { added: 0, removed: 0, modified: 0 }, sin_cambios: true }, toySpec11(), toySpec11());
  for (const s of ["ports", "external_components", "integration_steps"]) assert.ok(!rows11.some((r) => r.section === s), s);
}

// Modos de autoría (22-14): clave local y borrador del servidor de `new`, `copy` y `draft-new`.
{
  const modeNew: AuthoringMode = { kind: "new" };
  const modeCopy: AuthoringMode = { kind: "copy", name: "demo", version: "1.2.0" };
  const modeDraftNew: AuthoringMode = { kind: "draft-new", name: "demo" };
  assert.equal(authoringStorageKey(modeNew), draftKey(null, null));
  assert.equal(authoringStorageKey(modeCopy), draftKey("demo", "1.2.0"));
  assert.equal(authoringStorageKey(modeDraftNew), draftKey("demo", null));
  // La clave de `draft-new` no pisa la del sistema nuevo sin nombre ni la de una copia.
  assert.notEqual(authoringStorageKey(modeDraftNew), authoringStorageKey(modeNew));
  assert.notEqual(authoringStorageKey(modeDraftNew), authoringStorageKey(modeCopy));
  assert.equal(serverDraftTarget(modeNew), null);
  assert.deepEqual(serverDraftTarget(modeCopy), { name: "demo", baseVersion: "1.2.0" });
  assert.deepEqual(serverDraftTarget(modeDraftNew), { name: "demo", baseVersion: null });
  // Un formulario sin origen siempre usa la clave del sistema nuevo: por eso ReviewView recibe
  // `draftStorageKey` en el modo `draft-new`.
  assert.notEqual(formDraftKey({ ...emptyForm(), registryName: "demo" }), authoringStorageKey(modeDraftNew));
}

// Modo `order` (25-18, D-515): el borrador propio de una orden aprobada, con su clave local y su carril.
{
  const order: AuthoringMode = { kind: "order", name: "s", version: "1.1.0", crId: "CR-001" };
  const otherOrder: AuthoringMode = { kind: "order", name: "s", version: "1.1.0", crId: "CR-002" };
  const copy: AuthoringMode = { kind: "copy", name: "s", version: "1.1.0" };
  const draftNew: AuthoringMode = { kind: "draft-new", name: "s" };
  const key = authoringStorageKey(order);
  // No pisa la copia de la misma base, ni el borrador `_new`, ni el sistema nuevo, ni otra orden.
  assert.notEqual(key, authoringStorageKey(copy));
  assert.notEqual(key, authoringStorageKey(draftNew));
  assert.notEqual(key, authoringStorageKey({ kind: "new" }));
  assert.notEqual(key, authoringStorageKey(otherOrder));
  // Una orden reevaluada sobre otra base tampoco reutiliza la clave de la base anterior.
  assert.notEqual(key, authoringStorageKey({ ...order, version: "1.2.0" }));
  assert.notEqual(key, formDraftKey({ ...emptyForm(), registryName: "s" }));
  assert.deepEqual(serverDraftTarget(order), { name: "s", baseVersion: "1.1.0", crId: "CR-001" });
  // Los demás modos no ganan `crId`: siguen yendo al borrador de la base.
  assert.deepEqual(serverDraftTarget(copy), { name: "s", baseVersion: "1.1.0" });
  assert.deepEqual(serverDraftTarget(draftNew), { name: "s", baseVersion: null });
  assert.equal(serverDraftTarget({ kind: "new" }), null);
}

// Sobre del borrador local con la revisión del servidor (22-22, FE-CR-01, D-464).
{
  const form = load(toySpec20());
  const con4 = parseLocalDraft(serializeLocalDraft(form, 4));
  assert.ok(con4);
  assert.deepEqual(con4.form, parseDraft(serializeDraft(form)), "el formulario sale igual que con parseDraft");
  assert.equal(con4.serverRev, 4);
  const sinRev = parseLocalDraft(serializeLocalDraft(form, null));
  assert.ok(sinRev);
  assert.equal(sinRev.serverRev, null);
  const cero = parseLocalDraft(serializeLocalDraft(form, 0));
  assert.ok(cero);
  assert.equal(cero.serverRev, 0);
  // Un borrador de antes de este cambio (sin `server_rev`) se lee con `serverRev: null`.
  const antiguo = parseLocalDraft(serializeDraft(form));
  assert.ok(antiguo);
  assert.equal(antiguo.serverRev, null);
  assert.equal(canon(specFromForm(antiguo.form)), canon(specFromForm(form)));
  // `server_rev` alterado: negativo, fraccionario o no numérico → `null`.
  for (const raw of [-1, 2.5, "3", true, null, {}]) {
    const r = parseLocalDraft(JSON.stringify({ schema: 9, form, server_rev: raw }));
    assert.ok(r, `server_rev=${JSON.stringify(raw)}`);
    assert.equal(r.serverRev, null, `server_rev=${JSON.stringify(raw)}`);
  }
  // Lo que parseDraft rechaza también lo rechaza parseLocalDraft.
  assert.equal(parseLocalDraft("no es json"), null);
  assert.equal(parseLocalDraft(JSON.stringify({ schema: 99, form, server_rev: 1 })), null);
  assert.equal(parseLocalDraft(JSON.stringify({ schema: 9, server_rev: 1 })), null);
  // serializeDraft no cambia: la comprobación de cambios sin guardar sigue comparando sólo el formulario.
  assert.equal(serializeDraft(form), JSON.stringify({ schema: 9, form }));
  assert.equal(serializeDraft(con4.form), serializeDraft(sinRev.form));
}

// Reconciliación con la revisión actual del borrador del servidor (22-22, FE-CR-01, D-464).
{
  assert.deepEqual(reconcileLocalDraft(3, 3), { status: "same", baseRev: 3 });
  assert.deepEqual(reconcileLocalDraft(3, 4), { status: "stale", baseRev: 3 });
  assert.deepEqual(reconcileLocalDraft(null, 2), { status: "stale", baseRev: 0 });
  assert.deepEqual(reconcileLocalDraft(5, 2), { status: "stale", baseRev: 5 });
  // Sin borrador del servidor no hay nada que pisar (y uno creado entre medias sigue dando 409).
  assert.deepEqual(reconcileLocalDraft(4, 0), { status: "same", baseRev: 0 });
  assert.deepEqual(reconcileLocalDraft(null, 0), { status: "same", baseRev: 0 });
  assert.deepEqual(reconcileLocalDraft(0, 1), { status: "stale", baseRev: 0 });
}

// 2.0 sin tipar (22-22, D-463, D-448): gemela de `spec.is_untyped_2_0`.
{
  const s20 = toySpec20();
  assert.ok(s20.interfaces.length > 0);
  const sinTipar: SystemSpecJson = { ...s20, ports: undefined, interfaces: s20.interfaces.map((i) => ({ ...i })) };
  delete sinTipar.ports;
  assert.equal(isUntyped20(sinTipar), true, "2.0 con interfaces y sin puertos");
  assert.equal(isUntyped20({ ...sinTipar, ports: [] }), true, "ports vacío cuenta como ausente");
  // El flujo de una interfaz no cambia el resultado.
  assert.equal(isUntyped20({ ...sinTipar, interfaces: sinTipar.interfaces.map((i) => ({ ...i, flujo: "material" })) }), true);
  assert.equal(isUntyped20({ ...sinTipar, interfaces: sinTipar.interfaces.map((i) => ({ ...i, from_port: null, to_port: null })) }), true);
  // 1.0 y 1.1 nunca.
  assert.equal(isUntyped20(toySpec()), false);
  assert.equal(isUntyped20(toySpec11()), false);
  // Un puerto o una interfaz cableada lo descartan.
  assert.equal(
    isUntyped20({ ...sinTipar, ports: [{ id: "P-001", nombre: "Salida", node_id: "comp_a", direccion: "out" } as never] }),
    false,
  );
  assert.equal(isUntyped20({ ...sinTipar, interfaces: [{ ...sinTipar.interfaces[0], from_port: "P-001" }] }), false);
  assert.equal(isUntyped20({ ...sinTipar, interfaces: [{ ...sinTipar.interfaces[0], to_port: "P-002" }] }), false);
}

// ── Fase 23 (23-07): modos, transiciones, hitos ordenados y borrador `schema: 6` ─────────────────

/** Spec 2.0 con modos (punto de operación, magnitudes con fuente), transiciones y hitos repetidos. */
function toySpec23(): SystemSpecJson {
  const s = toySpec20();
  return {
    ...s,
    requirements: [{ ...s.requirements[0], mode_ids: ["M-NOM"] }, s.requirements[1]],
    scenarios: [
      {
        id: "SCN-001",
        nombre: "Misión tipo",
        descripcion: "",
        actor_ids: [],
        pasos: ["Despegue", "Crucero"],
        need_ids: [],
        mode_ids: ["M-NOM", "M-ESP", "M-NOM"],
        estado: "acordado",
        source: { cita: "ConOps §3" },
      },
    ],
    modes: [
      {
        id: "MOD-001",
        nombre: "Arranque",
        descripcion: "Encendido en tierra",
        inicial: true,
        punto_operacion: { mach: 0.8, altitud: 10000.5, regimen: "despegue" },
        magnitudes: [{ nombre: "T_amb", valor: 216.65, unidad: "K", source: { cita: "ISA", doi: "10.1/isa" } }],
        estado: "acordado",
        revisado_por: "Ana",
      },
      { id: "M-NOM", nombre: "Nominal", estado: "acordado" },
      { id: "M-ESP", nombre: "Espera" },
    ],
    mode_transitions: [
      { id: "TRN-001", from_mode: "MOD-001", to_mode: "M-NOM", trigger: "ignición", guard: "", descripcion: "" },
      { id: "TRN-002", from_mode: "M-NOM", to_mode: "M-ESP", trigger: "orden de espera", guard: "T > 300 K" },
      { id: "TRN-003", from_mode: "M-ESP", to_mode: "M-NOM" },
    ],
  };
}

// Carga, ida y vuelta canónica y valores de los controles.
{
  const spec = toySpec23();
  const form = load(spec);
  assert.equal(canon(specFromForm(form)), canon(spec), "copiar sin tocar nada da el mismo JSON canónico (D-334)");
  assert.ok(!("modes" in form.specExtras) && !("mode_transitions" in form.specExtras));
  assert.ok(!("lifecycle" in form.specExtras), "desde la fase 26 las etapas van en sus filas");
  assert.ok(!("relations" in form.specExtras), "desde la fase 24 las relaciones van en sus filas");
  assert.deepEqual(form.scenarios[0].values.mode_ids, ["M-NOM", "M-ESP", "M-NOM"]);
  assert.deepEqual(form.requirements[0].values.mode_ids, ["M-NOM"]);
  assert.deepEqual(form.requirements[1].values.mode_ids, []);
  assert.deepEqual(form.functions[0].values.mode_ids, []);
  const m0 = form.modes[0];
  assert.equal(m0.key, "md0");
  assert.equal(m0.values.inicial, true);
  assert.deepEqual(
    m0.values.punto_operacion.map((r) => r.values),
    [
      { clave: "mach", valor: "0.8", numerico: true },
      { clave: "altitud", valor: "10000.5", numerico: true },
      { clave: "regimen", valor: "despegue", numerico: false },
    ],
  );
  assert.equal(m0.values.magnitudes[0].values.valor, "216.65");
  assert.equal(form.modes[1].values.inicial, false);
  assert.equal(form.modes[2].values.estado, "", "estado ausente = sin estado");
  assert.deepEqual(form.mode_transitions.map((r) => r.values.trigger), ["ignición", "orden de espera", ""]);
  assert.equal(nextModeId(form.modes), "MOD-002");
  assert.equal(nextTransitionId(form.mode_transitions), "TRN-004");
  // Un modo y una transición sin claves opcionales vuelven sin ganarlas.
  const out = specFromForm(form);
  assert.deepEqual(out.modes![2], { id: "M-ESP", nombre: "Espera" });
  assert.deepEqual(out.mode_transitions![2], { id: "TRN-003", from_mode: "M-ESP", to_mode: "M-NOM" });
  assert.ok(!("mode_ids" in out.requirements[1]), "mode_ids vacío no aparece si el original no lo traía");
}

// Hitos ordenados (D-466, D-467): nunca se deduplican ni se ordenan; sólo se quitan los blancos.
{
  const form = load(toySpec23());
  form.scenarios[0].values.mode_ids = ["M-NOM", "", "M-ESP", "M-NOM", "  ", "M-ESP"];
  assert.deepEqual(specFromForm(form).scenarios![0].mode_ids, ["M-NOM", "M-ESP", "M-NOM", "M-ESP"]);
  // Repetido inmediato (tramo de cero pasos, A7) también se conserva.
  form.scenarios[0].values.mode_ids = ["M-NOM", "M-NOM"];
  assert.deepEqual(specFromForm(form).scenarios![0].mode_ids, ["M-NOM", "M-NOM"]);
  // Vaciar los hitos de un escenario que los traía deja la clave (vacía).
  form.scenarios[0].values.mode_ids = [];
  assert.deepEqual(specFromForm(form).scenarios![0].mode_ids, []);
  // Una fila nueva sin hitos no gana la clave; con hitos, en su orden.
  form.scenarios.push({ key: "scN", original: null, values: { ...blankScenarioValues(), id: "SCN-002", nombre: "S2", cita: "c" } });
  form.scenarios.push({
    key: "scM",
    original: null,
    values: { ...blankScenarioValues(), id: "SCN-003", nombre: "S3", cita: "c", mode_ids: ["M-ESP", "M-NOM", "M-ESP"] },
  });
  const sc = specFromForm(form).scenarios!;
  assert.ok(!("mode_ids" in sc[1]));
  assert.deepEqual(sc[2].mode_ids, ["M-ESP", "M-NOM", "M-ESP"]);
  // Requisitos y funciones: lista editada; vacía se mantiene si el original la traía.
  form.requirements[0].values.mode_ids = [];
  form.requirements[1].values.mode_ids = ["M-ESP"];
  form.functions[0].values.mode_ids = ["M-NOM", "M-ESP"];
  const out = specFromForm(form);
  assert.deepEqual(out.requirements[0].mode_ids, []);
  assert.deepEqual(out.requirements[1].mode_ids, ["M-ESP"]);
  assert.deepEqual(out.functions![0].mode_ids, ["M-NOM", "M-ESP"]);
  // En una 1.1 no se escribe `mode_ids` de un requisito (el esquema 1.1 no lo admite).
  const f11 = load(toySpec11());
  f11.requirements[0].values.mode_ids = ["M-NOM"];
  assert.ok(!("mode_ids" in specFromForm(f11).requirements[0]));
}

// Punto de operación y magnitudes: crudo si no cambia, número no finito → `null`, texto tal cual.
{
  const form = load(toySpec23());
  const pts = form.modes[0].values.punto_operacion;
  pts[0].values.valor = "1e999"; // mach: no finito
  pts[2].values.valor = "crucero"; // texto editado
  pts.push({ key: "x1", original: null, values: { clave: "rpm", valor: "12000", numerico: true } });
  pts.push({ key: "x2", original: null, values: { clave: "nota", valor: "12", numerico: false } });
  pts.push({ key: "x3", original: null, values: { ...blankModePointValues(), valor: "3" } }); // sin clave: no sale
  pts.push({ key: "x4", original: null, values: { clave: "vacio", valor: "", numerico: true } });
  form.modes[0].values.magnitudes[0].values.valor = "abc";
  const m = specFromForm(form).modes![0];
  assert.deepEqual(m.punto_operacion, { mach: null, altitud: 10000.5, regimen: "crucero", rpm: 12000, nota: "12", vacio: null });
  assert.equal(m.magnitudes![0].valor, null, "magnitud no numérica → null para que la rechace el servidor");
  assert.deepEqual(m.magnitudes![0].source, { cita: "ISA", doi: "10.1/isa" });
  // Cambiar un número a texto con el mismo control también cambia el valor.
  const f2 = load(toySpec23());
  f2.modes[0].values.punto_operacion[0].values.numerico = false;
  assert.equal(specFromForm(f2).modes![0].punto_operacion!.mach, "0.8");
  // Sin entradas: la clave sólo se queda si el original la traía.
  const f3 = load(toySpec23());
  f3.modes[0].values.punto_operacion = [];
  f3.modes[1].values.inicial = true;
  const o3 = specFromForm(f3);
  assert.deepEqual(o3.modes![0].punto_operacion, {});
  assert.ok(!("punto_operacion" in o3.modes![1]));
  assert.equal(o3.modes![1].inicial, true);
  // Modo y transición nuevos.
  f3.modes.push({ key: "mdN", original: null, values: { ...blankModeValues(), id: "MOD-002", nombre: "Apagado" } });
  f3.mode_transitions.push({
    key: "trN",
    original: null,
    values: { ...blankTransitionValues(), id: "TRN-004", from_mode: "M-NOM", to_mode: "MOD-002" },
  });
  const o4 = specFromForm(f3);
  assert.deepEqual(o4.modes![3], {
    id: "MOD-002",
    nombre: "Apagado",
    descripcion: "",
    inicial: false,
    punto_operacion: {},
    magnitudes: [],
    estado: "propuesto",
  });
  assert.deepEqual(o4.mode_transitions![3], {
    id: "TRN-004",
    from_mode: "M-NOM",
    to_mode: "MOD-002",
    trigger: "",
    guard: "",
    descripcion: "",
  });
}

// Campos que se conservan, errores de forma y localización (paso 5).
{
  const form = load(toySpec23());
  const p = preservedFields(form);
  assert.deepEqual(p.modes, { md0: ["revisado_por", "magnitudes[T_amb].source.doi"] });
  assert.deepEqual(p.mode_transitions, {});
  assert.deepEqual(p.scenarios, {});

  assert.deepEqual(shapeErrors(form), {});
  form.modes[1].values.nombre = "";
  form.modes[0].values.punto_operacion[0].values.valor = "x";
  form.modes[0].values.punto_operacion[1].values.clave = "";
  form.modes[0].values.punto_operacion[2].values.valor = "texto libre";
  form.modes[0].values.magnitudes[0].values.valor = "";
  form.modes[0].values.magnitudes[0].values.unidad = "";
  form.mode_transitions[0].values.to_mode = "";
  form.mode_transitions[1].values.trigger = ""; // sin disparador: lo juzga el servidor (P2), no la forma
  const [p0, p1] = form.modes[0].values.punto_operacion.map((r) => r.key);
  const mk = form.modes[0].values.magnitudes[0].key;
  assert.deepEqual(shapeErrors(form), {
    [fieldDomId("modes", "md1", "nombre")]: "required",
    [fieldDomId("modes", p0, "valor")]: "number",
    [fieldDomId("modes", p1, "clave")]: "required",
    [fieldDomId("modes", mk, "valor")]: "required",
    [fieldDomId("modes", mk, "unidad")]: "required",
    [fieldDomId("mode_transitions", "tr0", "to_mode")]: "required",
  });

  const f = load(toySpec23());
  const at = (campo: string) => {
    const l = locateField(campo, f);
    return l ? [l.step, l.section, l.rowKey, l.subRowKey, l.field, l.domId] : null;
  };
  assert.deepEqual(at("modes[MOD-001]"), [5, "modes", "md0", null, null, fieldDomId("modes", "md0", "id")]);
  assert.deepEqual(at("modes.1.nombre"), [5, "modes", "md1", null, "nombre", fieldDomId("modes", "md1", "nombre")]);
  assert.deepEqual(at("modes[MOD-001].inicial"), [5, "modes", "md0", null, "inicial", fieldDomId("modes", "md0", "inicial")]);
  assert.deepEqual(at("spec.modes[MOD-001].punto_operacion.mach"), [
    5,
    "modes",
    "md0",
    null,
    "punto_operacion",
    fieldDomId("modes", "md0", "punto_operacion"),
  ]);
  const mag = f.modes[0].values.magnitudes[0].key;
  assert.deepEqual(at("modes[MOD-001].magnitudes[T_amb].valor"), [5, "modes", "md0", mag, "valor", fieldDomId("modes", mag, "valor")]);
  assert.deepEqual(at("modes[MOD-001].magnitudes.0.source.pagina"), [5, "modes", "md0", mag, "pagina", fieldDomId("modes", mag, "pagina")]);
  assert.deepEqual(at("modes[MOD-001].magnitudes.0"), [5, "modes", "md0", mag, null, fieldDomId("modes", mag, "nombre")]);
  assert.deepEqual(at("mode_transitions[TRN-001].trigger"), [
    5,
    "mode_transitions",
    "tr0",
    null,
    "trigger",
    fieldDomId("mode_transitions", "tr0", "trigger"),
  ]);
  assert.deepEqual(at("mode_transitions.2.from_mode")?.slice(0, 5), [5, "mode_transitions", "tr2", null, "from_mode"]);
  const sc = f.scenarios[0].key;
  assert.deepEqual(at("scenarios[SCN-001].mode_ids"), [5, "scenarios", sc, null, "mode_ids", fieldDomId("scenarios", sc, "mode_ids")]);
  const rq = f.requirements[0].key;
  assert.deepEqual(at("requirements[REQ-SYS].mode_ids")?.slice(0, 5), [6, "requirements", rq, null, "mode_ids"]);
  // `modo_inicial_faltante` sale sobre la sección entera: paso 5 sin fila ni control.
  assert.deepEqual(at("modes"), [5, "modes", null, null, null, null]);
  assert.deepEqual(at("mode_transitions"), [5, "mode_transitions", null, null, null, null]);
  for (const campo of ["modes[NO]", "mode_transitions[TRN-9].trigger", "modes.7", "modesx"]) assert.equal(locateField(campo, f), null, campo);
  const by = findingsByStep(
    { errors: [{ campo: "modes", regla: "modo_inicial_faltante", mensaje: "" }], warnings: [{ campo: "modes[M-ESP]", regla: "modo_sin_requisitos", mensaje: "" }] },
    f,
  );
  assert.deepEqual(by[5], { errors: 1, warnings: 1 });
}

// Borrador del esquema actual (9 desde la fase 26): ida y vuelta con filas de modos editadas, sin volver a migrarse.
{
  assert.equal(DRAFT_SCHEMA, 9);
  const form = load(toySpec23());
  form.modes[0].values.punto_operacion[0].values.valor = "0.85";
  form.modes[0].values.magnitudes[0].values.valor = "220";
  form.mode_transitions[2].values.trigger = "fin de espera";
  form.scenarios[0].values.mode_ids = ["M-NOM", "M-ESP", "M-NOM", "M-ESP"];
  const text = serializeDraft(form);
  assert.equal(JSON.parse(text).schema, 9);
  assert.deepEqual(parseDraft(text), form);
  assert.equal(JSON.parse(serializeLocalDraft(form, 3)).schema, 9);
  // Un 6 cuyas secciones siguen además en `specExtras` (manipulado) no se vuelve a levantar de ahí.
  const d = JSON.parse(text) as { form: Record<string, unknown> };
  (d.form.specExtras as Record<string, unknown>).modes = [{ id: "MOD-X", nombre: "x" }];
  assert.deepEqual(parseDraft(JSON.stringify(d))?.modes, form.modes);

  // Borrador 6 corrupto: `null` sin lanzar.
  const v6 = (edit: (f: Record<string, unknown>) => void): string => {
    const x = JSON.parse(text) as { form: Record<string, unknown> };
    edit(x.form);
    return JSON.stringify(x);
  };
  const values = (f: Record<string, unknown>, k: string, i = 0) => (f[k] as Record<string, unknown>[])[i].values as Record<string, unknown>;
  const malos6: ((f: Record<string, unknown>) => void)[] = [
    (f) => delete f.modes,
    (f) => (f.mode_transitions = {}),
    (f) => (f.modes = [null]),
    (f) => (values(f, "modes").inicial = "sí"),
    (f) => (values(f, "modes").punto_operacion = { mach: 1 }),
    (f) => (values(f, "modes").punto_operacion = [{ key: "p", original: null, values: { clave: 1 } }]),
    (f) => (values(f, "modes").punto_operacion = [{ key: "p", original: null, values: { clave: "a", valor: "1", numerico: "sí" } }]),
    (f) => (values(f, "modes").magnitudes = [{ key: 1 }]),
    (f) => (values(f, "mode_transitions").trigger = null),
    (f) => (values(f, "scenarios").mode_ids = ["M-NOM", 3]),
    (f) => (values(f, "requirements").mode_ids = "M-NOM"),
  ];
  malos6.forEach((edit, i) => assert.equal(parseDraft(v6(edit)), null, `schema 6 malo ${i}`));
}

// `draftV5toV6`: un borrador `schema: 5` con los modos en `specExtras` sube a 6 sin perder nada.
{
  const spec = toySpec23();
  const f = JSON.parse(JSON.stringify(load(spec))) as Record<string, unknown>;
  preFase23(f, spec);
  // Secciones de las fases 24–26 que esta vista todavía no edita: intactas.
  const extras = f.specExtras as Record<string, unknown>;
  extras.variants = [{ id: "VAR-1", nombre: "Base" }];
  assert.ok("modes" in extras && "mode_transitions" in extras);
  assert.ok(!("mode_ids" in (f.scenarios as { values: Record<string, unknown> }[])[0].values));

  const up = draftV5toV6(f);
  const upExtras = up.specExtras as Record<string, unknown>;
  assert.ok(!("modes" in upExtras) && !("mode_transitions" in upExtras));
  assert.deepEqual(upExtras.relations, spec.relations);
  assert.deepEqual(upExtras.lifecycle, spec.lifecycle);
  assert.deepEqual(upExtras.variants, [{ id: "VAR-1", nombre: "Base" }]);
  assert.deepEqual((up.modes as { values: { id: string } }[]).map((r) => r.values.id), ["MOD-001", "M-NOM", "M-ESP"]);
  assert.deepEqual((up.mode_transitions as { values: { id: string } }[]).map((r) => r.values.id), ["TRN-001", "TRN-002", "TRN-003"]);
  const upScn = (up.scenarios as { values: { mode_ids: string[] } }[])[0].values.mode_ids;
  assert.deepEqual(upScn, ["M-NOM", "M-ESP", "M-NOM"], "los hitos repetidos salen de la fila original en su orden");
  assert.deepEqual((up.requirements as { values: { mode_ids: string[] } }[]).map((r) => r.values.mode_ids), [["M-NOM"], []]);
  assert.deepEqual((up.functions as { values: { mode_ids: string[] } }[])[0].values.mode_ids, []);
  // Pura: no toca el borrador de entrada.
  assert.ok("modes" in (f.specExtras as Record<string, unknown>));

  // Por `parseDraft`: el mismo formulario que una carga directa; `variants` sale de specExtras a sus filas
  // (fase 25, draftV7toV8).
  const m = parseDraft(JSON.stringify({ schema: 5, form: f }));
  assert.ok(m);
  const expected = load(spec);
  expected.variants = load({ ...spec, variants: [{ id: "VAR-1", nombre: "Base" }] }).variants;
  assert.deepEqual(m, expected);
  assert.equal(canon(specFromForm(m)), canon({ ...spec, variants: [{ id: "VAR-1", nombre: "Base" }] }));
  // Una edición a medias de una fila nueva (sin original) conserva sus valores y sale sin hitos.
  const g = JSON.parse(JSON.stringify(f)) as Record<string, unknown>;
  (g.scenarios as unknown[]).push({ key: "scN", original: null, values: { id: "SCN-N", nombre: "Nuevo", cita: "c" } });
  const mg = parseDraft(JSON.stringify({ schema: 5, form: g }));
  assert.ok(mg);
  assert.deepEqual(mg.scenarios[1].values, { ...blankScenarioValues(), id: "SCN-N", nombre: "Nuevo", cita: "c" });
  // Sin `specExtras` de objeto, el borrador se descarta como antes.
  assert.equal(parseDraft(JSON.stringify({ schema: 5, form: { ...f, specExtras: null } })), null);
}

// Diff 2.3: modos y transiciones con el paso 5 (una transición se nombra por sus modos y su disparador).
{
  const base = toySpec20();
  const draft = toySpec23();
  const diff: SystemDiff = {
    secciones: {
      modes: { added: ["M-NOM", "M-ESP"], removed: ["MOD-1"], modified: [] },
      mode_transitions: { added: ["TRN-001"], removed: [], modified: [] },
    },
    resumen: { added: 3, removed: 1, modified: 0 },
    sin_cambios: false,
  };
  const rows = diffRowsBySection(diff, base, draft);
  const secs = rows.map((r) => r.section);
  assert.ok(secs.indexOf("scenarios") < secs.indexOf("modes") && secs.indexOf("modes") < secs.indexOf("mode_transitions"));
  assert.ok(secs.indexOf("mode_transitions") < secs.indexOf("requirements"));
  const of = (s: string) => rows.find((r) => r.section === s)!;
  assert.deepEqual(of("modes").added, [
    { id: "M-NOM", text: "Nominal" },
    { id: "M-ESP", text: "Espera" },
  ]);
  assert.deepEqual(of("modes").removed, [{ id: "MOD-1", text: "Ascenso" }]);
  assert.deepEqual(of("mode_transitions").added, [{ id: "TRN-001", text: "MOD-001 → M-NOM · ignición" }]);
  assert.equal(changesByStep(rows)[5], 4);
  // Una 1.1 sin cambios de modos no enseña las secciones 2.0.
  const r11 = diffRowsBySection({ secciones: {}, resumen: { added: 0, removed: 0, modified: 0 }, sin_cambios: true }, toySpec11(), toySpec11());
  assert.ok(!r11.some((r) => r.section === "modes" || r.section === "mode_transitions"));
}

// ── Fase 24 (24-15): relaciones tipadas, contratos de los hooks, paso 13 y borrador `schema: 7` ───────

/**
 * Spec 2.0 con relaciones explícitas (una con su sección de origen, otra con `target_section: null` y una
 * clave que el formulario no edita) y un contrato de hook con entradas y salidas.
 */
function toySpec24(): SystemSpecJson {
  const s = toySpec23();
  return {
    ...s,
    relations: [
      {
        id: "REL-1",
        tipo: "deriva",
        source_id: "REQ-A",
        target_id: "REQ-SYS",
        source_section: "requirements",
        target_section: null,
        rationale: "Flujo de masa",
      },
      { id: "REL-2", tipo: "satisface", source_id: "F-1", target_id: "REQ-SYS", revisado_por: "Ana" },
    ],
    hook_contracts: [
      {
        hook: "allocation_src",
        inputs: [
          { tipo: "parametro", ref: "masa", node_id: "comp_a", unidad: "kg", descripcion: "Masa seca" },
          { tipo: "qoi", ref: "isp", node_id: null },
        ],
        outputs: [{ tipo: "derivado", ref: "margen", node_id: null, unidad: null, descripcion: "" }],
        descripcion: "Reparte la masa",
      },
    ],
  };
}

// Carga e ida y vuelta: las dos secciones van en filas, no en `specExtras`, y vuelven iguales.
{
  const spec = toySpec24();
  const form = load(spec);
  assert.equal(canon(specFromForm(form)), canon(spec), "ida y vuelta con relaciones y contratos = JSON canónico original");
  assert.deepEqual(specFromForm(form).relations, spec.relations);
  assert.deepEqual(specFromForm(form).hook_contracts, spec.hook_contracts);
  assert.ok(!("relations" in form.specExtras) && !("hook_contracts" in form.specExtras));
  assert.ok(!("lifecycle" in form.specExtras), "desde la fase 26 las etapas van en sus filas");
  assert.deepEqual(form.relations[0].values, {
    id: "REL-1",
    tipo: "deriva",
    source_id: "REQ-A",
    source_section: "requirements",
    target_id: "REQ-SYS",
    target_section: "",
    rationale: "Flujo de masa",
  });
  assert.equal(form.relations[1].values.rationale, "");
  const hc = form.hookContracts[0];
  assert.equal(hc.values.hook, "allocation_src");
  assert.equal(hc.values.descripcion, "Reparte la masa");
  assert.deepEqual(
    hc.values.inputs.map((r) => r.values),
    [
      { tipo: "parametro", ref: "masa", node_id: "comp_a", unidad: "kg", descripcion: "Masa seca" },
      { tipo: "qoi", ref: "isp", node_id: "", unidad: "", descripcion: "" },
    ],
  );
  assert.deepEqual(hc.values.outputs.map((r) => r.values.ref), ["margen"]);
  assert.equal(nextRelationId(form.relations), "REL-003");
  // Claves que el formulario no edita: se conservan y se listan.
  const p = preservedFields(form);
  assert.deepEqual(p.relations, { [form.relations[1].key]: ["revisado_por"] });
  assert.deepEqual(p.hook_contracts, {});
  assert.ok(!p.spec.includes("relations") && !p.spec.includes("hook_contracts"));
  // Borrador: vuelve idéntico.
  assert.deepEqual(parseDraft(serializeDraft(form)), form);

  // Una 2.0 sin las secciones no las gana al serializar; una 1.1 tampoco.
  const sin: Record<string, unknown> = { ...toySpec23() };
  delete sin.relations;
  const outSin = specFromForm(load(sin as SystemSpecJson));
  assert.ok(!("relations" in outSin) && !("hook_contracts" in outSin));
  const out11 = specFromForm(load(toySpec11()));
  assert.ok(!("relations" in out11) && !("hook_contracts" in out11));
}

// Edición: secciones de extremo vacías ausentes, filas incompletas conservadas tal cual, señales opcionales.
{
  const form = load(toySpec24());
  const [r0, r1] = form.relations;
  r0.values.source_section = ""; // el original traía "requirements": vacía, no aparece
  r1.values.target_section = "requirements";
  r1.values.rationale = "Asignación directa";
  // Fila nueva con sólo el id y el origen (un borrador puede estar incompleto, D-488).
  form.relations.push({ key: "rlN", original: null, values: { ...blankRelationValues(), id: "REL-3", source_id: "F-1" } });
  // Fila nueva vacía del todo: se conserva y sale tal cual para que el servidor la juzgue.
  form.relations.push({ key: "rlM", original: null, values: { ...blankRelationValues(), tipo: "" } });
  const sig = form.hookContracts[0].values.inputs;
  sig[0].values.node_id = ""; // el original traía comp_a: vacío, no aparece
  sig[1].values.unidad = "s";
  sig.push({ key: "sgN", original: null, values: { ...blankHookSignalValues(), ref: "empuje" } });
  form.hookContracts.push({ key: "hcN", original: null, values: { ...blankHookContractValues(), hook: "integration_src" } });
  const out = specFromForm(form);
  assert.deepEqual(out.relations![0], { id: "REL-1", tipo: "deriva", source_id: "REQ-A", target_id: "REQ-SYS", target_section: null, rationale: "Flujo de masa" });
  assert.ok(!("source_section" in out.relations![0]), "una sección de extremo vacía no sale como cadena vacía");
  assert.deepEqual(out.relations![1], {
    id: "REL-2",
    tipo: "satisface",
    source_id: "F-1",
    target_id: "REQ-SYS",
    target_section: "requirements",
    rationale: "Asignación directa",
    revisado_por: "Ana",
  });
  assert.deepEqual(out.relations![2], { id: "REL-3", tipo: "deriva", source_id: "F-1", target_id: "" });
  assert.deepEqual(out.relations![3], { id: "", tipo: "", source_id: "", target_id: "" });
  assert.equal(form.relations.length, 4, "las filas incompletas siguen en el formulario");
  const inputs = out.hook_contracts![0].inputs;
  assert.deepEqual(inputs[0], { tipo: "parametro", ref: "masa", unidad: "kg", descripcion: "Masa seca" });
  assert.deepEqual(inputs[1], { tipo: "qoi", ref: "isp", node_id: null, unidad: "s" });
  assert.deepEqual(inputs[2], { tipo: "parametro", ref: "empuje" });
  assert.deepEqual(out.hook_contracts![0].outputs, toySpec24().hook_contracts![0].outputs, "una señal sin tocar sale igual (null se conserva)");
  assert.deepEqual(out.hook_contracts![1], { hook: "integration_src", inputs: [], outputs: [] });
  // Sin errores de forma propios: las relaciones y los contratos los juzga el servidor (A14, D-488).
  assert.deepEqual(
    Object.keys(shapeErrors(form)).filter((k) => k.includes("-relations-") || k.includes("-hook_contracts-")),
    [],
  );
}

// Paso 13 «Trazabilidad»: localizar hallazgos del servidor y contarlos para la insignia del paso.
{
  const form = load(toySpec24());
  const [k0, k1] = form.relations.map((r) => r.key);
  const hk = form.hookContracts[0].key;
  const s1 = form.hookContracts[0].values.inputs[1].key;
  const at = (campo: string) => {
    const l = locateField(campo, form);
    return l ? [l.step, l.section, l.rowKey, l.subRowKey, l.field, l.domId] : null;
  };
  assert.deepEqual(at("relations[REL-1].target_id"), [13, "relations", k0, null, "target_id", fieldDomId("relations", k0, "target_id")]);
  assert.deepEqual(at("relations[REL-1]"), [13, "relations", k0, null, null, fieldDomId("relations", k0, "id")]);
  assert.deepEqual(at("spec.relations[REL-2].source_section"), [13, "relations", k1, null, "source_section", fieldDomId("relations", k1, "source_section")]);
  assert.deepEqual(at("relations.1.tipo"), [13, "relations", k1, null, "tipo", fieldDomId("relations", k1, "tipo")]);
  assert.deepEqual(at("hook_contracts[allocation_src]"), [13, "hook_contracts", hk, null, null, fieldDomId("hook_contracts", hk, "hook")]);
  assert.deepEqual(at("hook_contracts[allocation_src].inputs.1.unidad"), [13, "hook_contracts", hk, s1, "unidad", fieldDomId("hook_contracts", s1, "unidad")]);
  assert.deepEqual(at("hook_contracts.0.descripcion"), [13, "hook_contracts", hk, null, "descripcion", fieldDomId("hook_contracts", hk, "descripcion")]);
  // La sección entera, sin fila.
  assert.deepEqual(at("relations"), [13, "relations", null, null, null, null]);
  assert.deepEqual(at("hook_contracts"), [13, "hook_contracts", null, null, null, null]);
  // Un id que no está en el formulario: el paso, sin fila.
  assert.deepEqual(at("relations[REL-9].target_id"), [13, "relations", null, null, null, null]);
  assert.deepEqual(at("hook_contracts[integration_src]"), [13, "hook_contracts", null, null, null, null]);
  assert.equal(locateField("relationsx", form), null);
  const by = findingsByStep(
    {
      errors: [{ campo: "relations[REL-1].target_id", regla: "relacion_extremo_inexistente", mensaje: "" }],
      warnings: [
        { campo: "relations[REL-2]", regla: "relacion_inusual", mensaje: "" },
        { campo: "hook_contracts[allocation_src]", regla: "hook_contrato_sin_confirmar", mensaje: "" },
      ],
    },
    form,
  );
  assert.deepEqual(by[13], { errors: 1, warnings: 2 });
  assert.deepEqual(by[REVIEW_STEP], { errors: 0, warnings: 0 });
}

// Borrador del esquema actual (era el 7 de la fase 24): ida y vuelta con filas editadas, sin volver a migrarse; corruptos → null.
{
  const form = load(toySpec24());
  form.relations[0].values.rationale = "Editada";
  form.hookContracts[0].values.inputs[0].values.ref = "masa_seca";
  const text = serializeDraft(form);
  assert.equal(JSON.parse(text).schema, 9);
  assert.deepEqual(parseDraft(text), form);
  // Un 7 cuyas secciones siguen además en `specExtras` (manipulado) no se vuelve a levantar de ahí.
  const d = JSON.parse(text) as { form: Record<string, unknown> };
  (d.form.specExtras as Record<string, unknown>).relations = [{ id: "REL-X", tipo: "refina", source_id: "a", target_id: "b" }];
  assert.deepEqual(parseDraft(JSON.stringify(d))?.relations, form.relations);
  const v7 = (edit: (f: Record<string, unknown>) => void): string => {
    const x = JSON.parse(text) as { form: Record<string, unknown> };
    edit(x.form);
    return JSON.stringify(x);
  };
  const values = (f: Record<string, unknown>, k: string, i = 0) => (f[k] as Record<string, unknown>[])[i].values as Record<string, unknown>;
  const malos7: ((f: Record<string, unknown>) => void)[] = [
    (f) => delete f.relations,
    (f) => delete f.hookContracts,
    (f) => (f.hookContracts = {}),
    (f) => (f.relations = [null]),
    (f) => (values(f, "relations").tipo = 3),
    (f) => (values(f, "relations").source_section = null),
    (f) => (values(f, "hookContracts").inputs = "masa"),
    (f) => (values(f, "hookContracts").inputs = [{ key: 1 }]),
    (f) => (values(f, "hookContracts").outputs = [{ key: "o", original: null, values: { ref: 7 } }]),
  ];
  malos7.forEach((edit, i) => assert.equal(parseDraft(v7(edit)), null, `schema 7 malo ${i}`));
}

// `draftV6toV7`: un borrador `schema: 6` con las dos secciones en `specExtras` sube a 7 sin perder nada.
{
  const spec = toySpec24();
  const f = JSON.parse(JSON.stringify(load(spec))) as Record<string, unknown>;
  preFase24(f, spec);
  const extras = f.specExtras as Record<string, unknown>;
  extras.variants = [{ id: "VAR-1", nombre: "Base" }];
  assert.ok("relations" in extras && "hook_contracts" in extras && !("relations" in f));

  const up = draftV6toV7(f);
  const upExtras = up.specExtras as Record<string, unknown>;
  assert.ok(!("relations" in upExtras) && !("hook_contracts" in upExtras));
  assert.deepEqual(upExtras.lifecycle, spec.lifecycle);
  assert.deepEqual(upExtras.variants, [{ id: "VAR-1", nombre: "Base" }]);
  assert.deepEqual((up.relations as { values: { id: string } }[]).map((r) => r.values.id), ["REL-1", "REL-2"]);
  assert.deepEqual((up.hookContracts as { values: { hook: string } }[]).map((r) => r.values.hook), ["allocation_src"]);
  // Pura: no toca el borrador de entrada.
  assert.ok("relations" in (f.specExtras as Record<string, unknown>));

  // Por `parseDraft`: el mismo formulario que una carga directa; `variants` sale de specExtras a sus filas
  // (fase 25, draftV7toV8).
  const m = parseDraft(JSON.stringify({ schema: 6, form: f }));
  assert.ok(m);
  const expected = load(spec);
  expected.variants = load({ ...spec, variants: [{ id: "VAR-1", nombre: "Base" }] }).variants;
  assert.deepEqual(m, expected);
  assert.equal(canon(specFromForm(m)), canon({ ...spec, variants: [{ id: "VAR-1", nombre: "Base" }] }));
  // Un 6 sin relaciones ni contratos sube con las dos listas vacías.
  const sin: Record<string, unknown> = { ...toySpec23() };
  delete sin.relations;
  const g = JSON.parse(JSON.stringify(load(sin as SystemSpecJson))) as Record<string, unknown>;
  preFase24(g, sin as SystemSpecJson);
  const mg = parseDraft(JSON.stringify({ schema: 6, form: g }));
  assert.ok(mg);
  assert.deepEqual(mg.relations, []);
  assert.deepEqual(mg.hookContracts, []);
  // La cadena entera sigue: un 5 (modos y relaciones en specExtras) llega a 7 igual que la carga directa.
  const h = JSON.parse(JSON.stringify(load(spec))) as Record<string, unknown>;
  preFase23(h, spec);
  const mh = parseDraft(JSON.stringify({ schema: 5, form: h }));
  assert.ok(mh);
  assert.deepEqual(mh, load(spec));
}

// Diff 2.4: relaciones y contratos con el paso 13, tras las decisiones y antes de los riesgos.
{
  const base = toySpec20();
  const draft = toySpec24();
  const diff: SystemDiff = {
    secciones: {
      relations: {
        added: ["REL-2"],
        removed: [],
        modified: [{ id: "REL-1", cambios: [{ campo: "rationale", antes: null, despues: "Flujo de masa" }] }],
      },
      hook_contracts: { added: ["allocation_src"], removed: [], modified: [] },
      risks: { added: ["RSK-2"], removed: [], modified: [] },
    },
    resumen: { added: 3, removed: 0, modified: 1 },
    sin_cambios: false,
  };
  const rows = diffRowsBySection(diff, base, draft);
  const secs = rows.map((r) => r.section);
  assert.ok(secs.indexOf("decisions") < secs.indexOf("relations"));
  assert.ok(secs.indexOf("relations") < secs.indexOf("hook_contracts"));
  assert.ok(secs.indexOf("hook_contracts") < secs.indexOf("risks"));
  const of = (s: string) => rows.find((r) => r.section === s)!;
  assert.deepEqual(of("relations").added, [{ id: "REL-2", text: "F-1 → REQ-SYS · satisface" }]);
  assert.deepEqual(of("relations").modified.map((r) => [r.id, r.text]), [["REL-1", "REQ-A → REQ-SYS · deriva"]]);
  assert.deepEqual(of("hook_contracts").added, [{ id: "allocation_src", text: "Reparte la masa" }]);
  assert.equal(changesByStep(rows)[13], 3);
  assert.equal(changesByStep(rows)[REVIEW_STEP], 1, "los riesgos siguen contando en la revisión");
}

// ── Fase 24 (24-16): propuesta del análisis de un hook → contrato declarado (D-487, D-488) ────────────

/**
 * Fila de `contract_status` de un hook con dos lecturas determinadas, una probable, una escritura y, con
 * `indet`, una lectura indeterminada (clave variable sobre los parámetros). La propuesta tiene la forma de
 * `hook_io.propose_contract`: las concretas más un comodín por contenedor indeterminado.
 */
function hookEntry(hook: string, indet = true): HookIoEntry {
  const lecturas: HookSignal[] = [
    { tipo: "parametro", ref: "masa", node_id: "comp_a", unidad: "kg", certeza: "determinada", lineas: [2] },
    { tipo: "parametro", ref: "pc", node_id: null, unidad: "Pa", certeza: "determinada", lineas: [3] },
    { tipo: "qoi", ref: "isp", node_id: null, unidad: "s", certeza: "probable", lineas: [5] },
  ];
  const escrituras: HookSignal[] = [
    { tipo: "derivado", ref: "margen", node_id: null, unidad: null, certeza: "determinada", lineas: [7] },
  ];
  const indeterminados = indet
    ? [{ linea: 4, contenedor: { tipo: "parametro", node_id: null }, motivo: "clave variable k", sentido: "entrada" as const }]
    : [];
  return {
    hook,
    tiene_codigo: true,
    tiene_contrato: false,
    estado: "sin_contrato",
    mensaje: null,
    faltan: [],
    indeterminados_sin_comodin: [],
    probables_no_declaradas: [],
    sin_uso: [],
    inexistentes: [],
    unidades_incompatibles: [],
    estructurales: [],
    analisis: { lecturas, escrituras, indeterminados, estructurales: [] },
    propuesta: {
      hook,
      inputs: [
        { tipo: "parametro", ref: "masa", node_id: "comp_a", unidad: "kg", descripcion: "determinada, línea 2" },
        { tipo: "parametro", ref: "pc", node_id: null, unidad: "Pa", descripcion: "determinada, línea 3" },
        { tipo: "qoi", ref: "isp", node_id: null, unidad: "s", descripcion: "probable, línea 5" },
        ...(indet ? [{ tipo: "parametro", ref: "*", node_id: null, unidad: null, descripcion: "indeterminado, línea 4: clave variable k" }] : []),
      ],
      outputs: [{ tipo: "derivado", ref: "margen", node_id: null, unidad: null, descripcion: "determinada, línea 7" }],
      descripcion: "Propuesta del análisis estático de Studio (D-487): revísala y confírmala",
    },
    contrato: null,
  };
}

const noGaps = { missingCertain: [], missingProbable: [], uncovered: [], notFound: [] };

// applyHookProposal: el contrato del hook queda con las señales de la propuesta; la clave de la fila y la
// descripción del ingeniero se conservan; nada más cambia y la entrada no se toca.
{
  const form = load(toySpec24());
  const before = JSON.stringify(form);
  const hk = form.hookContracts[0].key;
  const entry = hookEntry("allocation_src");
  const out = applyHookProposal(form, "allocation_src", entry.propuesta);
  assert.equal(JSON.stringify(form), before, "applyHookProposal no muta el formulario de entrada");
  assert.notEqual(out, form);
  assert.equal(out.hookContracts.length, 1);
  const row = out.hookContracts[0];
  assert.equal(row.key, hk, "se conserva la clave de la fila del contrato");
  assert.equal(row.values.hook, "allocation_src");
  assert.equal(row.values.descripcion, "Reparte la masa", "se conserva la descripción del ingeniero");
  assert.deepEqual(
    row.values.inputs.map((r) => [r.values.tipo, r.values.ref, r.values.node_id, r.values.unidad]),
    [
      ["parametro", "masa", "comp_a", "kg"],
      ["parametro", "pc", "", "Pa"],
      ["qoi", "isp", "", "s"],
      ["parametro", "*", "", ""],
    ],
  );
  assert.deepEqual(row.values.outputs.map((r) => [r.values.tipo, r.values.ref]), [["derivado", "margen"]]);
  // Las demás secciones son las mismas referencias.
  assert.equal(out.relations, form.relations);
  assert.equal(out.tree, form.tree);
  assert.equal(out.specExtras, form.specExtras);
  // Una señal nueva sale sin node_id ni unidad vacíos (nunca "").
  const spec = specFromForm(out);
  assert.deepEqual(spec.hook_contracts![0].inputs[3], { tipo: "parametro", ref: "*", descripcion: "indeterminado, línea 4: clave variable k" });
  assert.deepEqual(spec.hook_contracts![0].inputs[1], { tipo: "parametro", ref: "pc", unidad: "Pa", descripcion: "determinada, línea 3" });

  // Un hook sin contrato gana uno nuevo con la descripción de la propuesta; el otro contrato no cambia.
  const out2 = applyHookProposal(form, "integration_src", hookEntry("integration_src").propuesta);
  assert.equal(out2.hookContracts.length, 2);
  assert.equal(out2.hookContracts[0], form.hookContracts[0]);
  assert.equal(out2.hookContracts[1].values.hook, "integration_src");
  assert.equal(out2.hookContracts[1].original, null);
  assert.equal(out2.hookContracts[1].values.descripcion, hookEntry("integration_src").propuesta!.descripcion);
  assert.equal(out2.hookContracts[1].values.inputs.length, 4);

  // Sin código no hay propuesta: el formulario queda tal cual.
  assert.equal(applyHookProposal(form, "allocation_src", null), form);
}

// mergeHookProposal: sólo añade lo que falta (tipo, ref, nodo y sentido), nunca reescribe una fila
// editada, y aplicarlo dos veces no cambia nada la segunda.
{
  const form = load(toySpec24());
  const before = JSON.stringify(form);
  const entry = hookEntry("allocation_src");
  const masa = form.hookContracts[0].values.inputs[0];
  const once = mergeHookProposal(form, "allocation_src", entry.propuesta);
  assert.equal(JSON.stringify(form), before, "mergeHookProposal no muta el formulario de entrada");
  const ins = once.hookContracts[0].values.inputs;
  assert.deepEqual(ins.map((r) => r.values.ref), ["masa", "isp", "pc", "*"]);
  assert.equal(ins[0], masa, "la fila editada (descripción «Masa seca») queda intacta");
  assert.equal(ins[0].values.descripcion, "Masa seca");
  assert.deepEqual(once.hookContracts[0].values.outputs.map((r) => r.values.ref), ["margen"], "la salida ya declarada no se repite");
  assert.equal(once.hookContracts[0].key, form.hookContracts[0].key);
  assert.equal(once.hookContracts[0].values.descripcion, "Reparte la masa");
  const twice = mergeHookProposal(once, "allocation_src", entry.propuesta);
  assert.deepEqual(twice, once, "fusionar dos veces es idempotente");
  assert.equal(twice, once, "la segunda fusión devuelve el mismo formulario");
  // Un nodo distinto es otra señal: masa sin nodo no es masa de comp_a.
  const otro = load(toySpec24());
  otro.hookContracts[0].values.inputs[0].values.node_id = "";
  const m2 = mergeHookProposal(otro, "allocation_src", entry.propuesta);
  assert.deepEqual(m2.hookContracts[0].values.inputs.map((r) => `${r.values.ref}@${r.values.node_id}`), ["masa@", "isp@", "masa@comp_a", "pc@", "*@"]);
  // Sin contrato: crea uno con lo propuesto; sin propuesta: nada.
  const m3 = mergeHookProposal(form, "integration_src", hookEntry("integration_src").propuesta);
  assert.equal(m3.hookContracts.length, 2);
  assert.equal(m3.hookContracts[1].values.outputs.length, 1);
  assert.equal(mergeHookProposal(form, "allocation_src", null), form);
}

// hookContractGaps: lo que falta por declarar y lo declarado que el análisis no encuentra, con la misma
// cobertura que el servidor (un comodín cubre su contenedor; una señal sin nodo vale para cualquiera).
{
  const form = load(toySpec24());
  const full = hookEntry("allocation_src", false);
  const applied = applyHookProposal(form, "allocation_src", full.propuesta).hookContracts[0].values;
  assert.deepEqual(hookContractGaps(applied, full), noGaps, "contrato igual a una propuesta determinada: sin huecos");
  const withIndet = hookEntry("allocation_src");
  const appliedIndet = applyHookProposal(form, "allocation_src", withIndet.propuesta).hookContracts[0].values;
  assert.deepEqual(hookContractGaps(appliedIndet, withIndet), noGaps, "con el comodín propuesto el indeterminado queda reconocido");

  // Quitar una determinada y la probable, y declarar algo que el código no usa.
  const edited = {
    ...applied,
    inputs: [
      ...applied.inputs.filter((r) => r.values.ref !== "pc" && r.values.ref !== "isp"),
      { key: "x", original: null, values: { tipo: "qoi", ref: "empuje", node_id: "", unidad: "", descripcion: "" } },
    ],
  };
  const g = hookContractGaps(edited, full);
  assert.deepEqual(g.missingCertain.map((s) => [s.ref, s.sentido]), [["pc", "entrada"]]);
  assert.deepEqual(g.missingProbable.map((s) => s.ref), ["isp"]);
  assert.deepEqual(g.uncovered, []);
  assert.deepEqual(g.notFound.map((n) => [n.direction, n.row.values.ref]), [["inputs", "empuje"]]);

  // El contrato de toySpec24 frente al análisis con indeterminado: falta pc y el comodín.
  const g2 = hookContractGaps(form.hookContracts[0].values, withIndet);
  assert.deepEqual(g2.missingCertain.map((s) => s.ref), ["pc"]);
  assert.deepEqual(g2.missingProbable, []);
  assert.deepEqual(g2.uncovered.map((i) => [i.linea, i.contenedor.tipo]), [[4, "parametro"]]);
  assert.deepEqual(g2.notFound, []);

  // Un comodín de parámetros sin nodo cubre las lecturas concretas de parámetros (como `_cubre`).
  const wild = {
    ...applied,
    inputs: [
      { key: "w", original: null, values: { tipo: "parametro", ref: "*", node_id: "", unidad: "", descripcion: "" } },
      ...applied.inputs.filter((r) => r.values.tipo === "qoi"),
    ],
  };
  assert.deepEqual(hookContractGaps(wild, withIndet), noGaps);
  // Un comodín de otro nodo no cubre el contenedor sin nodo.
  const wrongNode = { ...wild, inputs: [{ ...wild.inputs[0], values: { ...wild.inputs[0].values, node_id: "comp_b" } }, ...wild.inputs.slice(1)] };
  const g3 = hookContractGaps(wrongNode, withIndet);
  assert.deepEqual(g3.missingCertain.map((s) => s.ref), ["masa", "pc"]);
  assert.equal(g3.uncovered.length, 1);
  // Sin contrato: todo lo concreto falta; sin código: nada que comparar.
  const g4 = hookContractGaps(null, withIndet);
  assert.deepEqual([g4.missingCertain.length, g4.missingProbable.length, g4.uncovered.length, g4.notFound.length], [3, 1, 1, 0]);
  const sinCodigo: HookIoEntry = { ...withIndet, tiene_codigo: false, estado: "sin_codigo", propuesta: null };
  assert.deepEqual(hookContractGaps(form.hookContracts[0].values, sinCodigo), noGaps);
}

// `hook_sin_contrato` nombra el hook a secas (`allocation_src`): lleva al paso 13 y a la tarjeta del hook.
{
  const form = load(toySpec24());
  const hk = form.hookContracts[0].key;
  const at = (campo: string) => {
    const l = locateField(campo, form);
    return l ? [l.step, l.section, l.rowKey, l.subRowKey, l.field, l.domId] : null;
  };
  assert.deepEqual(at("allocation_src"), [13, "hook_contracts", hk, null, null, hookCardDomId("allocation_src")]);
  assert.deepEqual(at("spec.integration_src"), [13, "hook_contracts", null, null, null, hookCardDomId("integration_src")]);
  assert.notEqual(hookCardDomId("allocation_src"), hookCardDomId("integration_src"));
  const by = findingsByStep({ errors: [{ campo: "integration_src", regla: "hook_sin_contrato", mensaje: "" }], warnings: [] }, form);
  assert.deepEqual(by[13], { errors: 1, warnings: 0 });
}

// ── Fase 25 (25-20): paso «Gestión», tabla de alternativas y borrador `schema: 8` ─────────────────────

/**
 * Spec 2.0 con las secciones de gestión (D-512, D-513, D-517) y una decisión con la tabla de alternativas
 * completa (D-506..D-509): un paquete con `entrega` y `estado`, uno retirado sin `entrega`, medidas de las
 * tres clases (una sin QoI), una variante con todo lo que no se edita, un dato `desconocido` sin valor y
 * una alternativa con `valoraciones` heredadas y `datos`. `review_items` y `change_requests` viajan en
 * specExtras.
 */
function toySpec25(): SystemSpecJson {
  const s = toySpec20();
  return {
    ...s,
    decisions: [
      {
        ...s.decisions![0],
        criterios: [
          { id: "C1", nombre: "Masa", descripcion: "", peso: 2, unidad: "kg" },
          { id: "C2", nombre: "Coste", descripcion: "Euros", peso: null, unidad: null },
        ],
        alternativas: [
          {
            id: "A1",
            nombre: "Acero",
            descripcion: "",
            valoraciones: { C1: 3 },
            source: null,
            datos: [{ criterio_id: "C1", valor: 12.5, unidad: "kg", tipo: "medido", source: { cita: "Banco 4" }, nota: "" }],
            ref_ids: ["comp_a"],
          },
          {
            id: "A2",
            nombre: "Titanio",
            descripcion: "Más cara",
            valoraciones: {},
            source: { cita: "Catálogo" },
            datos: [
              { criterio_id: "C1", valor: null, unidad: null, tipo: "desconocido", source: null, nota: "Falta el ensayo" },
              { criterio_id: "C2", valor: 900, unidad: "EUR", tipo: "estimado", source: null, nota: "" },
            ],
          },
        ],
        elegida: "A1",
        criterio_determinante: "C1",
        dato_pendiente: "El ensayo de A2 llega en marzo",
        sustituye: "DEC-2",
      },
      { ...s.decisions![1], criterios: [], alternativas: [], elegida: null },
    ],
    work_packages: [
      {
        id: "WP-001",
        nombre: "Motor",
        parent_id: null,
        node_ids: ["comp_a", "sis"],
        owner: "Ana",
        descripcion: "",
        estado: "en_curso",
        entrega: "Motor en banco",
      },
      { id: "WP-002", nombre: "Viejo", parent_id: "WP-001", node_ids: [], owner: null, descripcion: "Ya no", estado: "retirado" },
    ],
    measures: [
      { id: "MED-001", nombre: "Masa útil", clase: "moe", qoi: "eta", op: ">=", unidad: "1", umbral: 0.3, objetivo: 0.4, ref_id: "MOE-1", descripcion: "" },
      { id: "MED-002", nombre: "Empuje", clase: "kpp", qoi: null, op: null, unidad: null, umbral: null, objetivo: null, ref_id: "REQ-SYS", descripcion: "" },
      { id: "MED-003", nombre: "Isp", clase: "tpm", qoi: "isp", op: ">=", unidad: "s", umbral: 300, objetivo: 320.5, ref_id: "REQ-A", descripcion: "TPM" },
    ],
    variants: [
      {
        id: "VAR-001",
        nombre: "Ligera",
        descripcion: "",
        base_variant_id: null,
        baseline_ref: "turbojet@1.2.0",
        parametros: { masa: 3 },
        cambios: [{ campo: "/product_tree/0/trl", valor: 5 }],
        estado: "activo",
      },
    ],
    review_items: [{ id: "RID-1", gate: "PDR", titulo: "Margen", severidad: "mayor", estado: "abierto", ref_ids: ["REQ-A"] }],
    change_requests: [{ id: "CR-001", titulo: "Cambiar el motor", ref_ids: ["comp_a"], estado: "propuesta" }],
  };
}

// Ida y vuelta 2.0 con gestión y tabla de alternativas: JSON canónico idéntico (lo que contrasta la orden,
// 25-18); review_items y change_requests intactos en specExtras; el estado de un paquete no es un valor.
{
  const spec = toySpec25();
  const form = load(spec);
  assert.equal(canon(specFromForm(form)), canon(spec), "ida y vuelta con gestión = JSON canónico original");
  assert.deepEqual(form.specExtras.review_items, spec.review_items);
  assert.deepEqual(form.specExtras.change_requests, spec.change_requests);
  for (const k of ["work_packages", "measures", "variants"]) assert.ok(!(k in form.specExtras), k);
  assert.deepEqual(
    form.work_packages.map((r) => r.key),
    ["wp0", "wp1"],
  );
  assert.deepEqual(form.work_packages[0].values, {
    id: "WP-001",
    nombre: "Motor",
    owner: "Ana",
    entrega: "Motor en banco",
    node_ids: ["comp_a", "sis"],
    parent_id: "",
    descripcion: "",
  });
  assert.ok(!("estado" in form.work_packages[0].values), "el estado de un paquete no se edita (D-512)");
  assert.deepEqual(preservedFields(form).work_packages, { wp0: ["estado"], wp1: ["estado"] });
  assert.deepEqual(form.measures.map((r) => [r.values.clase, r.values.qoi, r.values.ref_id]), [
    ["moe", "eta", "MOE-1"],
    ["kpp", "", "REQ-SYS"],
    ["tpm", "isp", "REQ-A"],
  ]);
  assert.deepEqual(form.variants[0].values, { id: "VAR-001", nombre: "Ligera", descripcion: "", baseline_ref: "turbojet@1.2.0" });
  assert.deepEqual(preservedFields(form).variants, { vr0: ["parametros", "cambios", "estado"] });
  // Decisión: subfilas con clave única en la sección, campos de quasar.6 en camelCase.
  const d = form.decisions[0].values;
  assert.deepEqual(d.criterios.map((r) => r.key), ["d0c0", "d0c1"]);
  assert.deepEqual(d.criterios[0].values, { id: "C1", nombre: "Masa", descripcion: "", peso: "2", unidad: "kg" });
  assert.deepEqual(d.alternativas.map((r) => r.key), ["d0a0", "d0a1"]);
  assert.deepEqual(d.alternativas[1].values.datos.map((r) => r.key), ["d0a1x0", "d0a1x1"]);
  assert.deepEqual(d.alternativas[1].values.datos[0].values, { criterio_id: "C1", valor: "", unidad: "", tipo: "desconocido", nota: "Falta el ensayo" });
  assert.deepEqual(d.alternativas[0].values.refIds, ["comp_a"]);
  assert.deepEqual(d.alternativas[1].values.refIds, []);
  assert.deepEqual([d.elegida, d.criterioDeterminante, d.datoPendiente, d.sustituye], ["A1", "C1", "El ensayo de A2 llega en marzo", "DEC-2"]);
  assert.deepEqual(preservedFields(form).decisions, {}, "la tabla ya es campo editado de la decisión");
  // El borrador de ida y vuelta: mismo formulario y mismo JSON canónico.
  const back = parseDraft(serializeDraft(form));
  assert.ok(back);
  assert.deepEqual(back, form);
  assert.equal(canon(specFromForm(back)), canon(spec));
  // Sin el origen, la baseline no es una variante: `variants` queda vacía (la spec copiada traía la clave).
  const sinOrigen = load(spec);
  sinOrigen.variants = [];
  assert.deepEqual(specFromForm(sinOrigen).variants, []);
}

// Ediciones: el estado de un paquete viaja intacto, las claves de quasar.6 vacías nunca salen (tampoco en
// una fila nueva) y vaciar una que el original traía quita la clave.
{
  const spec = toySpec25();
  const form = load(spec);
  form.work_packages[0].values.entrega = "Motor calificado";
  form.work_packages[0].values.node_ids = ["comp_a", ""];
  form.work_packages.push({
    key: newRowKey("wp"),
    original: null,
    values: { ...blankWorkPackageValues(), id: nextWorkPackageId(form.work_packages), nombre: "Nuevo" },
  });
  form.measures.push({
    key: newRowKey("me"),
    original: null,
    values: { ...blankMeasureValues(), id: nextMeasureId(form.measures), nombre: "Coste", clase: "kpp", umbral: "1e3" },
  });
  const dv = form.decisions[0].values;
  dv.datoPendiente = "";
  dv.sustituye = "";
  dv.criterios[1].values.peso = "1.5";
  dv.alternativas[1].values.datos[0].values.valor = "11";
  dv.alternativas[1].values.datos[0].values.tipo = "estimado";
  dv.alternativas[0].values.refIds = [];
  dv.alternativas.push({
    key: newRowKey("d0a"),
    original: null,
    values: { ...blankDecisionAlternativeValues(), id: "A3", nombre: "Aluminio" },
  });
  const out = specFromForm(form);
  const wp = out.work_packages as Record<string, unknown>[];
  assert.deepEqual(wp[0], { ...(spec.work_packages as Record<string, unknown>[])[0], entrega: "Motor calificado", node_ids: ["comp_a"] }, "el estado del original viaja intacto");
  assert.deepEqual(wp[2], { id: "WP-003", nombre: "Nuevo" }, "un paquete nuevo no gana estado, entrega ni listas vacías");
  assert.deepEqual((out.measures as Record<string, unknown>[])[3], { id: "MED-004", nombre: "Coste", clase: "kpp", umbral: 1000 });
  const dec = (out.decisions as Record<string, unknown>[])[0];
  assert.ok(!("dato_pendiente" in dec) && !("sustituye" in dec), "vaciar una clave de quasar.6 la quita");
  assert.equal(dec.criterio_determinante, "C1");
  const alts = dec.alternativas as Record<string, unknown>[];
  assert.ok(!("ref_ids" in alts[0]), "ref_ids vacío no sale");
  assert.deepEqual(alts[0].valoraciones, { C1: 3 }, "las valoraciones heredadas viajan intactas");
  assert.deepEqual((alts[1].datos as Record<string, unknown>[])[0], { criterio_id: "C1", valor: 11, unidad: null, tipo: "estimado", source: null, nota: "Falta el ensayo" });
  assert.deepEqual(alts[1].source, { cita: "Catálogo" });
  assert.deepEqual(alts[2], { id: "A3", nombre: "Aluminio" }, "una alternativa nueva sin datos ni ref_ids");
  assert.equal((dec.criterios as Record<string, unknown>[])[1].peso, 1.5);
  // Un dato nuevo arranca como desconocido y sin valor (no se inventa); uno con sólo el tipo sale así.
  assert.deepEqual(blankDecisionDatumValues(), { criterio_id: "", valor: "", unidad: "", tipo: "desconocido", nota: "" });
  assert.deepEqual(blankDecisionCriterionValues(), { id: "", nombre: "", descripcion: "", peso: "", unidad: "" });
  assert.deepEqual(blankVariantOriginValues(), { id: "", nombre: "", descripcion: "", baseline_ref: "" });
  // Variante nueva en una baseline que no lo era: una entrada con su origen y nada más.
  const nueva = load(toySpec20());
  nueva.variants.push({
    key: newRowKey("vr"),
    original: null,
    values: { ...blankVariantOriginValues(), id: nextVariantId(nueva.variants), nombre: "Larga", baseline_ref: joinBaselineRef(" turbojet ", "2.0.0") },
  });
  assert.deepEqual(specFromForm(nueva).variants, [{ id: "VAR-001", nombre: "Larga", baseline_ref: "turbojet@2.0.0" }]);
}

// Una decisión nueva no gana claves 2.0 vacías; en un formulario 1.1 no sale ninguna clave de la tabla.
{
  const fresh = (form: SystemForm) =>
    form.decisions.push({ key: newRowKey("d"), original: null, values: { ...blankDecisionValues(), id: "DEC-9", titulo: "T", texto: "X" } });
  const f11 = load(toySpec11());
  fresh(f11);
  f11.decisions[0].values.criterios = [{ key: "z", original: null, values: { ...blankDecisionCriterionValues(), id: "C9", nombre: "n" } }];
  f11.decisions[0].values.elegida = "A9";
  const o11 = specFromForm(f11);
  const keys11 = (o11.decisions as Record<string, unknown>[]).map((x) => Object.keys(x).sort().join(","));
  assert.deepEqual(keys11, [
    "estado,fecha,id,rationale,ref_ids,texto,titulo",
    "estado,fecha,id,rationale,ref_ids,texto,titulo",
    "estado,fecha,id,rationale,ref_ids,texto,titulo",
  ], "la Decision de 1.1 es estricta: nada de la tabla");
  const f20 = load(toySpec20());
  fresh(f20);
  const nuevo = (specFromForm(f20).decisions as Record<string, unknown>[])[2];
  assert.deepEqual(Object.keys(nuevo).sort(), ["estado", "fecha", "id", "rationale", "ref_ids", "texto", "titulo"]);
  assert.equal(canon(specFromForm(load(toySpec11()))), canon(toySpec11()));
}

// locateField: paso 14 para gestión y la celda exacta de la tabla en el paso 12.
{
  const form = load(toySpec25());
  const at = (campo: string) => {
    const l = locateField(campo, form);
    return l ? [l.step, l.section, l.rowKey, l.subRowKey, l.field, l.domId] : null;
  };
  assert.deepEqual(at("work_packages[WP-001].entrega"), [14, "work_packages", "wp0", null, "entrega", fieldDomId("work_packages", "wp0", "entrega")]);
  assert.deepEqual(at("spec.work_packages[WP-001].estado"), [14, "work_packages", "wp0", null, null, fieldDomId("work_packages", "wp0", "id")]);
  assert.deepEqual(at("work_packages.1.parent_id")?.slice(0, 5), [14, "work_packages", "wp1", null, "parent_id"]);
  assert.deepEqual(at("measures[MED-002].ref_id")?.slice(0, 5), [14, "measures", "me1", null, "ref_id"]);
  assert.deepEqual(at("variants[VAR-001].baseline_ref"), [14, "variants", "vr0", null, "baseline_ref", fieldDomId("variants", "vr0", "baseline_ref")]);
  assert.deepEqual(at("variants"), [14, "variants", null, null, null, null], "variante_origen_multiple nombra la sección");
  assert.deepEqual(at("work_packages[WP-9]"), [14, "work_packages", null, null, null, null]);
  assert.equal(locateField("work_packagesx", form), null);
  assert.deepEqual(at("decisions[DEC-1].alternativas[A2].datos[C1].tipo"), [12, "decisions", "d0", "d0a1x0", "tipo", fieldDomId("decisions", "d0a1x0", "tipo")]);
  assert.equal(locateField("decisions[DEC-1].alternativas[A2].datos[C1].tipo", form)?.label, "DEC-1 › A2 › C1 › tipo");
  // 25-21: un dato no tiene `id`; sin campo, o con uno que no se edita (`source`), cae en su criterio.
  assert.deepEqual(at("decisions[DEC-1].alternativas[A2].datos[C1]"), [12, "decisions", "d0", "d0a1x0", "criterio_id", fieldDomId("decisions", "d0a1x0", "criterio_id")]);
  assert.deepEqual(at("decisions[DEC-1].alternativas[A2].datos[C1].source")?.slice(0, 5), [12, "decisions", "d0", "d0a1x0", "criterio_id"]);
  assert.deepEqual(at("decisions[DEC-1].criterios[C2].peso")?.slice(0, 5), [12, "decisions", "d0", "d0c1", "peso"]);
  assert.deepEqual(at("decisions[DEC-1].alternativas[A1].ref_ids")?.slice(0, 5), [12, "decisions", "d0", "d0a0", "refIds"]);
  assert.deepEqual(at("decisions[DEC-1].alternativas.0.datos[C9]")?.slice(0, 5), [12, "decisions", "d0", "d0a0", "datos"]);
  assert.deepEqual(at("decisions[DEC-1].criterio_determinante")?.slice(0, 5), [12, "decisions", "d0", null, "criterioDeterminante"]);
  assert.deepEqual(at("decisions[DEC-1].dato_pendiente")?.slice(0, 5), [12, "decisions", "d0", null, "datoPendiente"]);
  assert.deepEqual(at("decisions[DEC-1].sustituye")?.slice(0, 5), [12, "decisions", "d0", null, "sustituye"]);
  assert.deepEqual(at("decisions[DEC-1].titulo"), [12, "decisions", "d0", null, "titulo", fieldDomId("decisions", "d0", "titulo")]);
  const by = findingsByStep(
    {
      errors: [{ campo: "work_packages[WP-001].entrega", regla: "paquete_sin_entrega", mensaje: "" }],
      warnings: [{ campo: "variants", regla: "variante_origen_multiple", mensaje: "" }],
    },
    form,
  );
  assert.deepEqual(by[MANAGEMENT_STEP], { errors: 1, warnings: 1 });
  assert.deepEqual(by[REVIEW_STEP], { errors: 0, warnings: 0 });
}

// 25-21: el diff de la revisión enseña paquetes, medidas y variantes (paso 14) en 2.0, y una 1.1 no.
{
  const base = toySpec25();
  const draft = toySpec25();
  const cambio = { campo: "/umbral", antes: null, despues: 1, unidad: null };
  const diff: SystemDiff = {
    secciones: {
      work_packages: { added: ["WP-001"], removed: [], modified: [] },
      measures: { added: [], removed: [], modified: [{ id: "MED-002", cambios: [cambio] }] },
      variants: { added: [], removed: ["VAR-001"], modified: [] },
      risks: { added: ["RSK-2"], removed: [], modified: [] },
    },
    resumen: { added: 2, removed: 1, modified: 1 },
    sin_cambios: false,
  };
  const rows = diffRowsBySection(diff, base, draft);
  const secs = rows.map((r) => r.section);
  assert.ok(secs.indexOf("hook_contracts") < secs.indexOf("work_packages"));
  assert.deepEqual(secs.slice(secs.indexOf("work_packages")), ["work_packages", "measures", "variants", ...FASE26, "risks"]);
  const of = (s: string) => rows.find((r) => r.section === s)!;
  assert.deepEqual(of("work_packages").added, [{ id: "WP-001", text: "Motor" }]);
  assert.deepEqual(of("measures").modified, [{ id: "MED-002", text: "Empuje", changes: [cambio] }]);
  assert.deepEqual(of("variants").removed, [{ id: "VAR-001", text: "Ligera" }]);
  assert.equal(changesByStep(rows)[MANAGEMENT_STEP], 3);
  assert.equal(changesByStep(rows)[REVIEW_STEP], 1, "los riesgos siguen contando en la revisión");
  // Sin cambios, una 2.0 enseña las tres secciones vacías; una 1.1 no las enseña.
  const vacio: SystemDiff = { secciones: {}, resumen: { added: 0, removed: 0, modified: 0 }, sin_cambios: true };
  const secs20 = diffRowsBySection(vacio, base, draft).map((r) => r.section);
  const gestion = ["work_packages", "measures", "variants"] as const;
  assert.ok(gestion.every((s) => secs20.includes(s)));
  const secs11 = diffRowsBySection(vacio, toySpec11(), toySpec11()).map((r) => r.section);
  assert.ok(gestion.every((s) => !secs11.includes(s)));
}

// shapeErrors del paso 14 y de la tabla: entrega obligatoria salvo en un paquete retirado (25-12), clase de
// medida, origen legible y tipo de dato.
{
  const form = load(toySpec25());
  assert.deepEqual(shapeErrors(form), {}, "la spec completa no tiene errores de forma");
  form.work_packages[0].values.entrega = "";
  form.measures[0].values.clase = "otra";
  form.measures[1].values.umbral = "mucho";
  form.variants[0].values.baseline_ref = "turbojet";
  form.decisions[0].values.alternativas[1].values.datos[0].values.tipo = "";
  form.decisions[0].values.criterios[0].values.peso = "-1";
  const e = shapeErrors(form);
  assert.equal(e[fieldDomId("work_packages", "wp0", "entrega")], "required");
  assert.equal(e[fieldDomId("work_packages", "wp1", "entrega")], undefined, "un paquete retirado no necesita entrega");
  assert.equal(e[fieldDomId("measures", "me0", "clase")], "required");
  assert.equal(e[fieldDomId("measures", "me1", "umbral")], "number");
  assert.equal(e[fieldDomId("variants", "vr0", "baseline_ref")], "required");
  assert.equal(e[fieldDomId("decisions", "d0a1x0", "tipo")], "required");
  assert.equal(e[fieldDomId("decisions", "d0c0", "peso")], "number");
  // Utilidades del origen.
  assert.deepEqual(splitBaselineRef("turbojet@1.2.0"), { name: "turbojet", version: "1.2.0" });
  assert.deepEqual(splitBaselineRef("sin_version"), { name: "sin_version", version: "" });
  assert.equal(joinBaselineRef("", " "), "");
  assert.equal(isBaselineRef("a@1.0.0"), true);
  for (const bad of ["a", "a@", "@1", "a@b@c"]) assert.equal(isBaselineRef(bad), false, bad);
}

// `draftV7toV8`: un borrador `schema: 7` con las tres secciones en specExtras y las decisiones sin la tabla
// en sus valores sube a 8 sin perder nada; un 6 sigue la cadena entera (T-25-2001).
{
  const spec = toySpec25();
  const f = JSON.parse(JSON.stringify(load(spec))) as Record<string, unknown>;
  preFase25(f, spec);
  const extras = f.specExtras as Record<string, unknown>;
  assert.ok("work_packages" in extras && "measures" in extras && "variants" in extras && !("work_packages" in f));

  const up = draftV7toV8(f);
  const upExtras = up.specExtras as Record<string, unknown>;
  assert.ok(!("work_packages" in upExtras) && !("measures" in upExtras) && !("variants" in upExtras));
  assert.deepEqual(upExtras.review_items, spec.review_items);
  assert.deepEqual(upExtras.change_requests, spec.change_requests);
  assert.deepEqual(upExtras.lifecycle, spec.lifecycle);
  assert.deepEqual((up.work_packages as { values: { id: string } }[]).map((r) => r.values.id), ["WP-001", "WP-002"]);
  assert.deepEqual((up.measures as { values: { id: string } }[]).map((r) => r.values.id), ["MED-001", "MED-002", "MED-003"]);
  assert.deepEqual((up.variants as { values: { baseline_ref: string } }[]).map((r) => r.values.baseline_ref), ["turbojet@1.2.0"]);
  const upDec = (up.decisions as { values: Record<string, unknown> }[])[0].values;
  assert.deepEqual(upDec.criterios, load(spec).decisions[0].values.criterios, "la tabla sale de la fila original con sus claves");
  assert.equal(upDec.criterioDeterminante, "C1");
  // Pura: no toca el borrador de entrada.
  assert.ok("work_packages" in (f.specExtras as Record<string, unknown>));
  assert.ok(!("criterios" in (f.decisions as { values: Record<string, unknown> }[])[0].values));

  const m = parseDraft(JSON.stringify({ schema: 7, form: f }));
  assert.ok(m);
  assert.deepEqual(m, load(spec));
  assert.equal(canon(specFromForm(m)), canon(spec), "el borrador 7 da la misma spec al guardar");
  // Una decisión nueva de un borrador 7 (sin original) sube con la tabla vacía, sin inventar nada.
  const g = JSON.parse(JSON.stringify(f)) as Record<string, unknown>;
  (g.decisions as unknown[]).push({ key: "dN", original: null, values: { id: "DEC-N", titulo: "t", texto: "x" } });
  const mg = parseDraft(JSON.stringify({ schema: 7, form: g }));
  assert.ok(mg);
  assert.deepEqual(mg.decisions[2].values, { ...blankDecisionValues(), id: "DEC-N", titulo: "t", texto: "x" });
  // La cadena entera: un 6 (relaciones y gestión en specExtras) llega a 8 igual que la carga directa.
  const h = JSON.parse(JSON.stringify(load(spec))) as Record<string, unknown>;
  preFase24(h, spec);
  const mh = parseDraft(JSON.stringify({ schema: 6, form: h }));
  assert.ok(mh);
  assert.deepEqual(mh, load(spec));
  assert.equal(canon(specFromForm(mh)), canon(spec));
}

// Borrador 8 corrupto: `null` sin lanzar.
{
  const text = serializeDraft(load(toySpec25()));
  const v8 = (edit: (f: Record<string, unknown>) => void): string => {
    const x = JSON.parse(text) as { form: Record<string, unknown> };
    edit(x.form);
    return JSON.stringify(x);
  };
  const values = (f: Record<string, unknown>, k: string, i = 0) => (f[k] as Record<string, unknown>[])[i].values as Record<string, unknown>;
  const malos8: ((f: Record<string, unknown>) => void)[] = [
    (f) => delete f.work_packages,
    (f) => (f.measures = {}),
    (f) => (f.variants = [null]),
    (f) => (values(f, "work_packages").node_ids = "comp_a"),
    (f) => (values(f, "work_packages").entrega = 3),
    (f) => (values(f, "measures").umbral = 0.3),
    (f) => (values(f, "variants").baseline_ref = null),
    (f) => (values(f, "decisions").criterios = "C1"),
    (f) => (values(f, "decisions").alternativas = [{ key: 1 }]),
    (f) => (values(f, "decisions").elegida = null),
    (f) => {
      const alt = (values(f, "decisions").alternativas as Record<string, unknown>[])[1].values as Record<string, unknown>;
      alt.datos = [{ key: "x", original: null, values: { tipo: 1 } }];
    },
    (f) => {
      const alt = (values(f, "decisions").alternativas as Record<string, unknown>[])[0].values as Record<string, unknown>;
      alt.refIds = ["comp_a", 2];
    },
  ];
  malos8.forEach((edit, i) => assert.equal(parseDraft(v8(edit)), null, `schema 8 malo ${i}`));
  assert.ok(parseDraft(text));
}

// ── Fase 26 (26-13): paso «Ciclo de vida y acuerdos» y borrador `schema: 9` ───────────────────────────

/**
 * Spec 2.0 con las siete secciones de la fase 26, con la forma que vuelca el servidor: nulos y listas vacías
 * escritos, y los campos de quasar.7 (`obligatorio`, `owner`, `evidencia_esperada`) sólo si llevan algo. Trae
 * todo lo que el paso 15 no edita: estados, desviaciones, matriz de cumplimiento, hash de la baseline, número
 * de serie, lote y fechas.
 */
function toySpec26(): SystemSpecJson {
  const s = toySpec22();
  const gate = (n: number, extra: Partial<LifecycleGateRule> = {}): LifecycleGateRule => ({
    id: `G${n}`,
    nombre: `Gate ${n}`,
    plantilla: `G${n}` as LifecycleGateRule["plantilla"],
    criterios: [],
    margen_pct: null,
    ...extra,
  });
  return {
    ...s,
    integration_steps: [{ ...s.integration_steps![0], evidencia_esperada: "Par de apriete  y foto" }, ...s.integration_steps!.slice(1)],
    lifecycle: {
      etapas: [
        { id: "ET-001", nombre: "Desarrollo", descripcion: "", gate_ids: ["G0", "G1", "G2"] },
        { id: "ET-002", nombre: "Operación", descripcion: "Con el producto en marcha", gate_ids: ["G7"] },
      ],
      gates: [
        { id: "G0", nombre: "Arranque", plantilla: null, criterios: [{ id: "C1", momento: "entrada", texto: "Hay contrato", regla: null, efecto: "bloquea" }], margen_pct: null },
        gate(1, { margen_pct: 10.0 }),
        gate(2, { plantilla: null }),
        gate(3),
        gate(4),
        gate(5),
        gate(6),
        {
          id: "G7",
          nombre: "Entrega",
          plantilla: null,
          criterios: [
            { id: "C1", momento: "salida", texto: "Entregas cerradas", regla: "delivery.all_mandatory_closed", efecto: "bloquea" },
            { id: "C2", momento: "salida", texto: "Acta firmada", regla: null, efecto: "avisa" },
          ],
          margen_pct: null,
        },
      ],
    },
    as_built: {
      baseline_ref: "toy@1.0.0",
      baseline_sha256: "c".repeat(64),
      componentes: [
        {
          id: "AB-001",
          node_id: "comp_a",
          numero_serie: "SN-7",
          lote: "L2",
          fecha: "2026-11-02",
          magnitudes: [{ nombre: "masa", valor: 12.0, unidad: "kg", descripcion: "", source: { cita: "Plano 3", pagina: 2, tabla: null } }],
          descripcion: "",
        },
        { id: "AB-002", node_id: "comp_a", numero_serie: "", lote: "", fecha: null, magnitudes: [], descripcion: "Segunda" },
      ],
      desviaciones: [
        { id: "DEV-1", node_id: "comp_a", componente_id: "AB-001", campo: "masa", esperado: "12", real: "12.4", justificacion: "", ref_ids: ["REQ-A"], estado: "aceptada" },
      ],
      notas: "",
    },
    delivery_items: [
      { id: "ENT-001", titulo: "Manual", ref_ids: ["REQ-A"], estado: "cumplido", descripcion: "" },
      { id: "ENT-002", titulo: "Repuestos", ref_ids: [], estado: "pendiente", descripcion: "Si los pide", obligatorio: false, owner: "Ana" },
    ],
    incidents: [
      { id: "INC-001", titulo: "Vibración", descripcion: "", fecha: "2026-11-20", severidad: "mayor", ref_ids: [], mode_ids: ["MOD-1"], requirement_ids: ["REQ-A"], estado: "cerrado" },
      { id: "INC-002", titulo: "Ruido", descripcion: "", fecha: null, severidad: null, ref_ids: ["comp_a"], mode_ids: [], requirement_ids: [], estado: "abierto" },
    ],
    maintenance_tasks: [{ id: "MNT-001", nombre: "Engrase", node_ids: ["comp_a"], intervalo: "500 h", descripcion: "", estado: "hecho" }],
    disposal_tasks: [{ id: "RET-001", nombre: "Pasivar", node_ids: ["comp_a"], descripcion: "", normativa: "ISO 24113", estado: "pendiente" }],
    supplier_specs: [
      {
        id: "SPEC-001",
        proveedor: "ACME",
        node_ids: ["comp_a"],
        requirement_ids: ["REQ-A"],
        interface_ids: [],
        cumplimiento: [{ requirement_id: "REQ-A", estado: "cumple", evidencia: "Informe 4", comentario: "" }],
        descripcion: "",
        estado: "acordado",
      },
    ],
  };
}

const JSON_BYTES = (v: unknown): string => JSON.stringify(v);
/** Las siete secciones y los pasos de integración, con las claves en su orden: ni un byte distinto. */
const bytes26 = (s: SystemSpecJson): string => JSON_BYTES([...FASE26, "integration_steps"].map((k) => s[k]));

// Ida y vuelta sin tocar nada: el mismo JSON canónico y, en estas secciones, los mismos bytes (D-334).
{
  const spec = toySpec26();
  const form = load(spec);
  const out = specFromForm(form);
  assert.equal(canon(out), canon(spec), "ida y vuelta con las siete secciones = JSON canónico original");
  assert.equal(bytes26(out), bytes26(spec), "ni el orden de las claves cambia");
  for (const k of FASE26) assert.ok(!(k in form.specExtras), k);
  assert.equal(form.integration_steps[0].values.evidencia_esperada, "Par de apriete  y foto");
  assert.equal(form.integration_steps[1].values.evidencia_esperada, "");
  // Lo que gobiernan los registros firmados no es un valor del formulario.
  assert.ok(!("estado" in form.delivery_items[0].values) && !("estado" in form.incidents[0].values));
  assert.ok(!("cumplimiento" in form.supplier_specs[0].values) && !("estado" in form.supplier_specs[0].values));
  assert.ok(!("desviaciones" in form.as_built!.values) && !("baseline_sha256" in form.as_built!.values));
  const p = preservedFields(form);
  assert.deepEqual(p.lifecycle, {});
  assert.deepEqual(p.as_built, { [AS_BUILT_ROW]: ["baseline_sha256", "desviaciones"], ac0: ["numero_serie", "lote", "fecha"] });
  assert.deepEqual(p.delivery_items, { de0: ["estado"], de1: ["estado"] });
  assert.deepEqual(p.incidents, { in0: ["fecha", "estado"], in1: ["estado"] });
  assert.deepEqual([p.maintenance_tasks, p.disposal_tasks], [{ mt0: ["estado"] }, { dt0: ["estado"] }]);
  assert.deepEqual(p.supplier_specs, { sp0: ["cumplimiento", "estado"] });
  assert.equal(p.integration_steps.is0, undefined, "la evidencia esperada ya se edita");
  assert.equal(form.lifecycle?.key, LIFECYCLE_ROW);
  assert.deepEqual(form.lifecycle?.values.gates.map((g) => g.key), ["lg0", "lg1", "lg2", "lg3", "lg4", "lg5", "lg6", "lg7"]);
  assert.deepEqual(form.lifecycle?.values.gates[7].values.criterios.map((c) => c.key), ["lg7c0", "lg7c1"]);
  assert.deepEqual([form.delivery_items[0].values.obligatorio, form.delivery_items[0].values.owner], [true, ""]);
  assert.deepEqual([form.delivery_items[1].values.obligatorio, form.delivery_items[1].values.owner], [false, "Ana"]);
  // El borrador local de ida y vuelta: mismo formulario y mismos bytes.
  const back = parseDraft(serializeDraft(form));
  assert.deepEqual(back, form);
  assert.equal(bytes26(specFromForm(back!)), bytes26(spec));
}

// Los valores por defecto escritos a mano también vuelven tal cual (`obligatorio: true`, `owner: null`,
// `evidencia_esperada: ""`, textos con espacios), y las secciones nulas, vacías o ausentes no cambian de forma.
{
  const spec = toySpec26();
  const raro: SystemSpecJson = {
    ...spec,
    integration_steps: [{ ...spec.integration_steps![0], evidencia_esperada: "" }, { ...spec.integration_steps![1], evidencia_esperada: " " }],
    delivery_items: [
      { id: "E1", titulo: "a", obligatorio: true, owner: null },
      { id: "E2", titulo: "b", owner: "" },
      { id: "E3", titulo: "c", owner: "  " },
    ],
    incidents: [{ id: "I1", titulo: "sólo lo obligatorio" }],
    supplier_specs: [{ id: "S1" }],
    as_built: { baseline_ref: "toy@1.0.0" },
    lifecycle: { gates: [{ id: "G7", nombre: "x" }, { id: "G8", nombre: "y", criterios: [{ id: "C", texto: "t" }] }] },
  };
  assert.equal(bytes26(specFromForm(load(raro))), bytes26(raro));
  for (const vacio of [null, {}, { etapas: [], gates: [] }, { etapas: [{ id: "E1", nombre: "Diseño" }], gates: [] }]) {
    const v: SystemSpecJson = { ...spec, lifecycle: vacio };
    assert.equal(bytes26(specFromForm(load(v))), bytes26(v), JSON_BYTES(vacio));
    assert.equal(bytes26(specFromForm(parseDraft(serializeDraft(load(v)))!)), bytes26(v), `borrador ${JSON_BYTES(vacio)}`);
  }
  const nulos: SystemSpecJson = { ...spec, lifecycle: null, as_built: null, delivery_items: [], incidents: [], maintenance_tasks: [], disposal_tasks: [], supplier_specs: [] };
  assert.equal(canon(specFromForm(load(nulos))), canon(nulos));
  const sin: Record<string, unknown> = { ...spec };
  for (const k of FASE26) delete sin[k];
  const outSin = specFromForm(load(sin as SystemSpecJson));
  for (const k of FASE26) assert.ok(!(k in outSin), `${k} no aparece si la spec no la traía`);
  // Una 1.1 nunca gana secciones de la fase 26.
  const f11 = load(toySpec11());
  f11.delivery_items = [{ key: "z", original: null, values: { ...blankDeliveryItemValues(), id: "ENT-1", titulo: "t" } }];
  f11.lifecycle = { key: LIFECYCLE_ROW, original: null, values: { etapas: [], gates: restoreTemplateGates([], (g) => g) } };
  for (const k of FASE26) assert.ok(!(k in specFromForm(f11)), k);
}

// Ediciones: los estados, los cierres y los dictámenes viajan intactos; una fila nueva no gana claves vacías.
{
  const spec = toySpec26();
  const form = load(spec);
  form.delivery_items[0].values.owner = "Luis";
  form.delivery_items[0].values.obligatorio = false;
  form.delivery_items[1].values.owner = "";
  form.delivery_items[1].values.obligatorio = true;
  form.integration_steps[0].values.evidencia_esperada = "";
  form.integration_steps[1].values.evidencia_esperada = "Foto";
  form.supplier_specs[0].values.proveedor = "Otra";
  form.incidents[0].values.titulo = "Vibración alta";
  const gates = form.lifecycle!.values.gates;
  gates[7].values.criterios[0].values.regla = "";
  gates[7].values.criterios[1].values.regla = "vcrm.all_pass";
  gates[1].values.margen_pct = "";
  gates[3].values.margen_pct = "7.5";
  const add = <T>(rows: { key: string; original: Record<string, unknown> | null; values: T }[], values: T) =>
    rows.push({ key: newRowKey("n"), original: null, values });
  add(gates[7].values.criterios, { ...blankLifecycleCriterionValues(), id: "C3", texto: "Firma" });
  add(form.lifecycle!.values.etapas, { ...blankLifecycleStageValues(), id: "ET-003", nombre: "Retiro" });
  add(gates, { ...blankLifecycleGateValues(), id: nextGateId(gates), nombre: "Retiro" });
  add(form.delivery_items, { ...blankDeliveryItemValues(), id: nextLifecycleId("ENT", form.delivery_items), titulo: "Acta" });
  add(form.incidents, { ...blankIncidentValues(), id: nextLifecycleId("INC", form.incidents), titulo: "Fuga" });
  add(form.maintenance_tasks, { ...blankMaintenanceTaskValues(), id: "MNT-002", nombre: "Filtro", node_ids: ["comp_a", ""] });
  add(form.disposal_tasks, { ...blankDisposalTaskValues(), id: "RET-002", nombre: "Vaciar", node_ids: ["comp_a"] });
  add(form.supplier_specs, { ...blankSupplierSpecValues(), id: "SPEC-002", node_ids: ["comp_a"] });
  add(form.as_built!.values.componentes, { ...blankAsBuiltComponentValues(), id: "AB-003", node_id: "comp_a" });
  const out = specFromForm(form);
  const list = (k: string) => out[k] as Record<string, unknown>[];
  const orig = (k: string) => spec[k] as Record<string, unknown>[];
  assert.deepEqual(list("delivery_items")[0], { ...orig("delivery_items")[0], owner: "Luis", obligatorio: false });
  assert.equal(list("delivery_items")[0].estado, "cumplido", "el estado no lo cambia el formulario");
  const limpio = { ...orig("delivery_items")[1] };
  delete limpio.owner;
  delete limpio.obligatorio;
  assert.deepEqual(list("delivery_items")[1], limpio, "sin responsable y obligatorio: las dos claves se omiten, nunca owner vacío");
  assert.deepEqual(list("delivery_items")[2], { id: "ENT-003", titulo: "Acta" });
  assert.deepEqual(list("incidents")[0], { ...orig("incidents")[0], titulo: "Vibración alta" });
  assert.deepEqual(list("incidents")[2], { id: "INC-003", titulo: "Fuga" }, "una incidencia se abre sin modo ni requisito (D-543)");
  assert.deepEqual(list("maintenance_tasks")[1], { id: "MNT-002", nombre: "Filtro", node_ids: ["comp_a"] });
  assert.deepEqual(list("disposal_tasks")[1], { id: "RET-002", nombre: "Vaciar", node_ids: ["comp_a"] });
  assert.deepEqual(list("supplier_specs")[0], { ...orig("supplier_specs")[0], proveedor: "Otra" }, "la matriz viaja intacta");
  assert.deepEqual(list("supplier_specs")[1], { id: "SPEC-002", node_ids: ["comp_a"] });
  assert.ok(!("evidencia_esperada" in list("integration_steps")[0]), "vaciarla quita la clave");
  assert.equal(list("integration_steps")[1].evidencia_esperada, "Foto");
  const ciclo = out.lifecycle as { etapas: Record<string, unknown>[]; gates: { criterios?: Record<string, unknown>[]; margen_pct?: unknown }[] };
  assert.deepEqual(ciclo.etapas[2], { id: "ET-003", nombre: "Retiro" });
  assert.equal(ciclo.gates[7].criterios![0].regla, null, "un criterio humano lleva regla nula, nunca una cadena vacía");
  assert.equal(ciclo.gates[7].criterios![1].regla, "vcrm.all_pass");
  assert.deepEqual(ciclo.gates[7].criterios![2], { id: "C3", momento: "salida", texto: "Firma", regla: null, efecto: "bloquea" });
  assert.deepEqual(ciclo.gates[8], { id: "G8", nombre: "Retiro", plantilla: null });
  assert.deepEqual([ciclo.gates[1].margen_pct, ciclo.gates[3].margen_pct], [undefined, 7.5]);
  const ficha = out.as_built as { componentes: unknown[]; desviaciones: unknown; baseline_sha256: unknown };
  assert.deepEqual(ficha.componentes[2], { id: "AB-003", node_id: "comp_a" });
  assert.deepEqual(ficha.desviaciones, (spec.as_built as { desviaciones: unknown }).desviaciones, "las desviaciones no se tocan");
  assert.equal(ficha.baseline_sha256, "c".repeat(64));
  // El hash es de la baseline anterior: si la referencia cambia, no puede quedarse.
  form.as_built!.values.baseline_ref = "toy@1.1.0";
  assert.equal((specFromForm(form).as_built as { baseline_sha256: unknown }).baseline_sha256, null);
  assert.deepEqual(preservedFields(form).as_built[AS_BUILT_ROW], ["desviaciones"]);
  // Una ficha o un ciclo nuevos y en blanco no se escriben; con algo, sí.
  const nuevo = emptyForm();
  nuevo.as_built = { key: AS_BUILT_ROW, original: null, values: blankAsBuiltValues() };
  nuevo.lifecycle = { key: LIFECYCLE_ROW, original: null, values: { etapas: [], gates: [] } };
  const on = specFromForm(nuevo);
  assert.ok(!("as_built" in on) && !("lifecycle" in on));
  assert.ok(!Object.keys(shapeErrors(nuevo)).some((k) => k.startsWith("sys-f-as_built")), "una ficha en blanco no pide nada");
  nuevo.as_built.values.baseline_ref = "toy@1.0.0";
  assert.deepEqual(specFromForm(nuevo).as_built, { baseline_ref: "toy@1.0.0" });
  // Quitar todos los gates de un ciclo copiado deja las listas vacías: valen los seis por defecto.
  const sinGates = load(spec);
  sinGates.lifecycle!.values.gates = [];
  assert.deepEqual((specFromForm(sinGates).lifecycle as { gates: unknown }).gates, []);
}

// Gates (D-536): los seis de la plantilla conservan id y orden; los añadidos se mueven delante, entre medias o detrás.
{
  const name = (g: string) => `N ${g}`;
  const seis = restoreTemplateGates([], name);
  assert.deepEqual(seis.map((r) => [r.values.id, r.values.plantilla, r.values.nombre]), ["G1", "G2", "G3", "G4", "G5", "G6"].map((g) => [g, g, `N ${g}`]));
  assert.equal(new Set(seis.map((r) => r.key)).size, 6);
  assert.equal(templateGatesBroken(seis), false);
  assert.equal(templateGatesBroken([]), false, "sin gates declarados valen los seis por defecto");
  assert.equal(nextGateId(seis), "G7");
  const row = (id: string, plantilla = ""): LifecycleGateRow => ({ key: `k-${id}-${plantilla}`, original: null, values: { ...blankLifecycleGateValues(), id, nombre: id, plantilla } });
  const ids = (rows: LifecycleGateRow[]) => rows.map((r) => r.values.id).join(" ");
  let rows = [...seis, row("G7")];
  assert.ok(isTemplateGate(rows, rows[0]) && !isTemplateGate(rows, rows[6]));
  assert.equal(canMoveGate(rows, rows[6].key, 1), false);
  for (let i = 0; i < 6; i++) rows = moveGate(rows, "k-G7-", -1);
  assert.equal(ids(rows), "G7 G1 G2 G3 G4 G5 G6", "un gate añadido llega delante de G1");
  assert.equal(canMoveGate(rows, "k-G7-", -1), false);
  assert.equal(canMoveGate(rows, rows[1].key, 1), false, "G1 no adelanta a G2");
  assert.equal(canMoveGate(rows, rows[1].key, -1), false, "un gate de la plantilla no se mueve; se mueve el añadido");
  assert.equal(moveGate(rows, rows[1].key, 1), rows);
  // Dentro de una etapa, los gates siguen el orden de la lista; los que no existen se quedan al final.
  assert.deepEqual(orderGateIds(["G2", "X", "G7", "G1"], rows), ["G7", "G1", "G2", "X"]);
  // Un borrador con la plantilla rota se repara sin perder lo añadido ni lo que llevaba cada gate.
  const roto = [row("G3", "G3"), row("PDR", "G4"), row("G1"), row("G9"), row("G6", "G6")];
  roto[2].values.criterios = [{ key: "c", original: null, values: { ...blankLifecycleCriterionValues(), id: "C1", texto: "t" } }];
  assert.equal(templateGatesBroken(roto), true);
  const sano = restoreTemplateGates(roto, name);
  assert.equal(templateGatesBroken(sano), false);
  assert.deepEqual(sano.filter((r) => /^G[1-6]$/.test(r.values.id)).map((r) => r.values.id), ["G1", "G2", "G3", "G4", "G5", "G6"]);
  assert.ok(sano.some((r) => r.values.id === "PDR" && r.values.plantilla === "") && sano.some((r) => r.values.id === "G9"));
  assert.equal(sano.find((r) => r.values.id === "G1")?.values.criterios.length, 1);
  assert.equal(ids(restoreTemplateGates(sano, name)), ids(sano), "repararlo otra vez no cambia nada");
  assert.equal(templateGatesBroken([...seis, row("G1", "G1")]), true, "un id repetido también la rompe");
  // Al escribir «G10» en un gate puesto delante se pasa por «G1»: el de la plantilla sigue siendo el suyo.
  const tecleando = [row("G1"), ...seis];
  assert.ok(!isTemplateGate(tecleando, tecleando[0]) && isTemplateGate(tecleando, tecleando[1]));
  assert.equal(templateGatesBroken(load(toySpec26()).lifecycle!.values.gates), false, "G2 sin plantilla vale por su id");
}

// `shapeErrors` del paso 15: gates y etapas sin id ni nombre, criterios sin texto, tareas sin nodos y puntos de
// entrega sin título se marcan antes de la revisión.
{
  const base = Object.keys(shapeErrors(load(toySpec22())));
  const form = load(toySpec26());
  assert.deepEqual(Object.keys(shapeErrors(form)), base, "la spec completa no añade errores de forma");
  const ciclo = form.lifecycle!.values;
  ciclo.gates[7].values.id = " ";
  ciclo.gates[7].values.nombre = "";
  ciclo.gates[0].values.criterios[0].values.texto = "";
  ciclo.gates[0].values.margen_pct = "mucho";
  ciclo.gates[3].values.margen_pct = "120";
  ciclo.etapas[0].values.nombre = "";
  form.as_built!.values.baseline_ref = "";
  form.as_built!.values.componentes[0].values.node_id = "";
  form.as_built!.values.componentes[0].values.magnitudes[0].values.valor = "";
  form.delivery_items[0].values.titulo = "  ";
  form.incidents[0].values.titulo = "";
  form.maintenance_tasks[0].values.node_ids = [];
  form.disposal_tasks[0].values.node_ids = [""];
  form.supplier_specs[0].values.node_ids = [];
  const e = shapeErrors(form);
  const esperados: [FormSection, string, string, string][] = [
    ["lifecycle", "ls0", "nombre", "required"],
    ["lifecycle", "lg0", "margen_pct", "number"],
    ["lifecycle", "lg0c0", "texto", "required"],
    ["lifecycle", "lg3", "margen_pct", "number"],
    ["lifecycle", "lg7", "id", "required"],
    ["lifecycle", "lg7", "nombre", "required"],
    ["as_built", AS_BUILT_ROW, "baseline_ref", "required"],
    ["as_built", "ac0", "node_id", "required"],
    ["as_built", "ac0m0", "valor", "required"],
    ["delivery_items", "de0", "titulo", "required"],
    ["incidents", "in0", "titulo", "required"],
    ["maintenance_tasks", "mt0", "node_ids", "required"],
    ["disposal_tasks", "dt0", "node_ids", "required"],
    ["supplier_specs", "sp0", "node_ids", "required"],
  ];
  for (const [s, r, f, why] of esperados) assert.equal(e[fieldDomId(s, r, f)], why, `${s} ${r} ${f}`);
  assert.equal(Object.keys(e).length, base.length + esperados.length);
}

// `locateField`: los campos que nombra `app/systems/lifecycle.py` llegan a su control del paso 15.
{
  const form = load(toySpec26());
  const at = (campo: string) => {
    const l = locateField(campo, form);
    return l ? [l.step, l.section, l.rowKey, l.subRowKey, l.field, l.domId] : null;
  };
  const dom = (s: FormSection, r: string, f: string) => fieldDomId(s, r, f);
  const M = LIFECYCLE_ROW;
  assert.deepEqual(at("lifecycle.gates"), [15, "lifecycle", M, null, "gates", dom("lifecycle", M, "gates")], "plantilla incompleta: no es de un gate");
  assert.deepEqual(at("lifecycle"), [15, "lifecycle", M, null, null, dom("lifecycle", M, "gates")]);
  assert.deepEqual(at("lifecycle.gates[G7].plantilla"), [15, "lifecycle", "lg7", null, "plantilla", dom("lifecycle", "lg7", "plantilla")]);
  assert.deepEqual(at("lifecycle.gates[G7].criterios[C1].regla"), [15, "lifecycle", "lg7", "lg7c0", "regla", dom("lifecycle", "lg7c0", "regla")]);
  assert.equal(locateField("lifecycle.gates[G7].criterios[C1].regla", form)?.label, "G7 › C1 › regla");
  assert.deepEqual(at("spec.lifecycle.gates.0.criterios.0.texto"), [15, "lifecycle", "lg0", "lg0c0", "texto", dom("lifecycle", "lg0c0", "texto")]);
  assert.deepEqual(at("lifecycle.gates[G7].criterios[C9]"), [15, "lifecycle", "lg7", null, "criterios", dom("lifecycle", "lg7", "criterios")]);
  assert.deepEqual(at("lifecycle.etapas[ET-001].gate_ids"), [15, "lifecycle", "ls0", null, "gate_ids", dom("lifecycle", "ls0", "gate_ids")]);
  assert.deepEqual(at("lifecycle.gates[G99].nombre"), [15, "lifecycle", M, null, null, dom("lifecycle", M, "gates")]);
  assert.deepEqual(at("as_built.baseline_ref"), [15, "as_built", M, null, "baseline_ref", dom("as_built", M, "baseline_ref")]);
  assert.deepEqual(at("as_built.componentes[AB-001].node_id"), [15, "as_built", "ac0", null, "node_id", dom("as_built", "ac0", "node_id")]);
  assert.deepEqual(at("as_built.componentes.0.magnitudes.0.unidad"), [15, "as_built", "ac0", "ac0m0", "unidad", dom("as_built", "ac0m0", "unidad")]);
  assert.deepEqual(at("as_built.componentes[AB-001].lote"), [15, "as_built", "ac0", null, null, dom("as_built", "ac0", "id")]);
  // Una desviación no se edita en el formulario: el hallazgo queda en la ficha, con su nombre.
  assert.deepEqual(at("as_built.desviaciones[DEV-1].componente_id"), [15, "as_built", M, null, null, dom("as_built", M, "baseline_ref")]);
  assert.equal(locateField("as_built.desviaciones[DEV-1].componente_id", form)?.label, "desviaciones[DEV-1].componente_id");
  assert.deepEqual(at("delivery_items[ENT-001].ref_ids"), [15, "delivery_items", "de0", null, "ref_ids", dom("delivery_items", "de0", "ref_ids")]);
  assert.deepEqual(at("incidents[INC-001].mode_ids")?.slice(0, 5), [15, "incidents", "in0", null, "mode_ids"]);
  assert.deepEqual(at("maintenance_tasks[MNT-001].node_ids")?.slice(0, 5), [15, "maintenance_tasks", "mt0", null, "node_ids"]);
  assert.deepEqual(at("disposal_tasks.0.normativa")?.slice(0, 5), [15, "disposal_tasks", "dt0", null, "normativa"]);
  assert.deepEqual(at("supplier_specs[SPEC-001].node_ids")?.slice(0, 5), [15, "supplier_specs", "sp0", null, "node_ids"]);
  assert.deepEqual(at("supplier_specs[SPEC-001].cumplimiento"), [15, "supplier_specs", "sp0", null, null, dom("supplier_specs", "sp0", "id")]);
  assert.deepEqual(at("supplier_specs"), [15, "supplier_specs", null, null, null, null]);
  assert.deepEqual(at("delivery_items[NO]"), [15, "delivery_items", null, null, null, null]);
  assert.deepEqual(at("integration_steps[INT-001].evidencia_esperada")?.slice(0, 5), [8, "integration_steps", "is0", null, "evidencia_esperada"]);
  for (const c of ["lifecyclex", "supplier_specsx", "as_built_"]) assert.equal(locateField(c, form), null, c);
  // Sin ficha ni ciclo en el formulario, el hallazgo sigue siendo del paso 15.
  assert.deepEqual(
    ["lifecycle.gates", "as_built.componentes[X].node_id"].map((c) => locateField(c, load(toySpec25()))?.step),
    [15, 15],
  );
  const by = findingsByStep(
    {
      errors: [{ campo: "maintenance_tasks[MNT-001].node_ids", regla: "tarea_nodo_inexistente", mensaje: "" }],
      warnings: [{ campo: "lifecycle.gates[G7].criterios[C1].regla", regla: "lifecycle_control_posterior_al_producto", mensaje: "" }],
    },
    form,
  );
  assert.deepEqual(by[LIFECYCLE_STEP], { errors: 1, warnings: 1 });
  assert.deepEqual(by[REVIEW_STEP], { errors: 0, warnings: 0 });
}

// Diff: `lifecycle` y `as_built` llegan dentro de `general` y salen en su fila; las cinco listas, por id.
{
  const base = toySpec25();
  const draft = toySpec26();
  const ch = (campo: string) => ({ campo, antes: null, despues: "x", unidad: null });
  const diff: SystemDiff = {
    secciones: {
      general: { cambios: [ch("/nombre"), ch("/lifecycle/gates/0/nombre"), ch("/as_built/baseline_ref"), ch("/as_built/notas"), ch("/mission/problema"), ch("/lifecycle"), ch("/lifecycle_x")] },
      delivery_items: { added: ["ENT-001"], removed: [], modified: [] },
      supplier_specs: { added: ["SPEC-001"], removed: [], modified: [] },
      risks: { added: ["RSK-2"], removed: [], modified: [] },
    },
    resumen: { added: 3, removed: 0, modified: 7 },
    sin_cambios: false,
  };
  const rows = diffRowsBySection(diff, base, draft);
  const of = (s: string) => rows.find((r) => r.section === s)!;
  assert.deepEqual(of("general").modified.map((m) => m.id), ["/nombre", "/lifecycle_x"]);
  assert.deepEqual(of("mission").modified.map((m) => m.changes.length), [1]);
  assert.deepEqual(of("lifecycle").modified.map((m) => [m.id, m.changes.map((c) => c.campo)]), [["lifecycle", ["/lifecycle/gates/0/nombre", "/lifecycle"]]]);
  assert.deepEqual(of("as_built").modified.map((m) => [m.id, m.text, m.changes.length]), [["as_built", "toy@1.0.0", 2]]);
  assert.deepEqual(of("delivery_items").added, [{ id: "ENT-001", text: "Manual" }]);
  assert.deepEqual(of("supplier_specs").added, [{ id: "SPEC-001", text: "ACME · comp_a" }]);
  assert.equal(changesByStep(rows)[LIFECYCLE_STEP], 4);
  assert.equal(changesByStep(rows)[REVIEW_STEP], 1);
  const vacio: SystemDiff = { secciones: {}, resumen: { added: 0, removed: 0, modified: 0 }, sin_cambios: true };
  const secs11 = diffRowsBySection(vacio, toySpec11(), toySpec11()).map((r) => r.section);
  assert.ok(FASE26.every((s) => !secs11.includes(s)));
  assert.ok(FASE26.every((s) => diffRowsBySection(vacio, base, draft).some((r) => r.section === s)));
}

// `draftV8toV9`: un borrador `schema: 8` con las siete secciones en specExtras sube a 9 sin perder nada.
{
  const spec = toySpec26();
  const f = JSON.parse(JSON.stringify(load(spec))) as Record<string, unknown>;
  preFase26(f, spec);
  const extras = f.specExtras as Record<string, unknown>;
  extras.review_items = [{ id: "RID-1" }];
  extras.change_requests = [{ id: "CR-1" }];
  assert.ok(FASE26.every((k) => k in extras && !(k in f)));
  const antes = JSON.stringify(f);
  const up = draftV8toV9(f);
  assert.equal(JSON.stringify(f), antes, "pura: no toca el borrador de entrada");
  const upExtras = up.specExtras as Record<string, unknown>;
  assert.ok(FASE26.every((k) => !(k in upExtras) && k in up));
  assert.deepEqual([upExtras.review_items, upExtras.change_requests], [[{ id: "RID-1" }], [{ id: "CR-1" }]]);
  delete extras.review_items;
  delete extras.change_requests;
  const m = parseDraft(JSON.stringify({ schema: 8, form: f }));
  assert.deepEqual(m, load(spec));
  assert.equal(canon(specFromForm(m!)), canon(spec));
  assert.equal(bytes26(specFromForm(m!)), bytes26(spec), "el borrador 8 guarda los mismos bytes");
  assert.equal(m!.integration_steps[0].values.evidencia_esperada, "Par de apriete  y foto", "sale de la fila original");
  // Con `lifecycle` y `as_built` nulos, y sin ninguna de las siete.
  const nulo = { ...spec, lifecycle: null, as_built: null } as SystemSpecJson;
  const g = JSON.parse(JSON.stringify(load(nulo))) as Record<string, unknown>;
  preFase26(g, nulo);
  assert.equal(canon(specFromForm(parseDraft(JSON.stringify({ schema: 8, form: g }))!)), canon(nulo));
  const h = JSON.parse(JSON.stringify(load(toySpec25()))) as Record<string, unknown>;
  preFase26(h, toySpec25());
  assert.equal(canon(specFromForm(parseDraft(JSON.stringify({ schema: 8, form: h }))!)), canon(toySpec25()));
  // La cadena entera: un 7 y un 5 llegan al mismo sitio.
  for (const [schema, pre] of [[7, preFase25], [6, preFase24], [5, preFase23]] as const) {
    const x = JSON.parse(JSON.stringify(load(spec))) as Record<string, unknown>;
    pre(x, spec);
    assert.deepEqual(parseDraft(JSON.stringify({ schema, form: x })), load(spec), `schema ${schema}`);
  }
  // Un 9 cuyas secciones siguen además en `specExtras` (manipulado) no se vuelve a levantar de ahí.
  const d = JSON.parse(serializeDraft(load(spec))) as { form: Record<string, unknown> };
  (d.form.specExtras as Record<string, unknown>).delivery_items = [{ id: "ENT-X", titulo: "x" }];
  assert.deepEqual(parseDraft(JSON.stringify(d))?.delivery_items, load(spec).delivery_items);
}

// Borrador 9 corrupto: `null` sin lanzar.
{
  const text = serializeDraft(load(toySpec26()));
  const v9 = (edit: (f: Record<string, unknown>) => void): string => {
    const x = JSON.parse(text) as { form: Record<string, unknown> };
    edit(x.form);
    return JSON.stringify(x);
  };
  const vals = (row: unknown) => (row as { values: Record<string, unknown> }).values;
  const first = (f: Record<string, unknown>, k: string) => vals((f[k] as unknown[])[0]);
  const gate0 = (f: Record<string, unknown>) => vals((vals(f.lifecycle).gates as unknown[])[0]);
  const malos9: ((f: Record<string, unknown>) => void)[] = [
    (f) => delete f.lifecycle,
    (f) => delete f.as_built,
    (f) => (f.lifecycle = []),
    (f) => (f.as_built = "x"),
    (f) => (vals(f.lifecycle).gates = {}),
    (f) => (vals(f.lifecycle).etapas = [null]),
    (f) => (gate0(f).criterios = "C1"),
    (f) => (gate0(f).criterios = [{ key: "c", original: null, values: { texto: 3 } }]),
    (f) => (gate0(f).margen_pct = 10),
    (f) => (vals(f.as_built).componentes = [{ key: 1 }]),
    (f) => delete f.delivery_items,
    (f) => (first(f, "delivery_items").obligatorio = "sí"),
    (f) => (first(f, "delivery_items").owner = null),
    (f) => (first(f, "incidents").mode_ids = [1]),
    (f) => (f.maintenance_tasks = {}),
    (f) => (first(f, "disposal_tasks").node_ids = "comp_a"),
    (f) => (f.supplier_specs = [null]),
    (f) => (first(f, "integration_steps").evidencia_esperada = null),
  ];
  malos9.forEach((edit, i) => assert.equal(parseDraft(v9(edit)), null, `schema 9 malo ${i}`));
  assert.ok(parseDraft(text));
}

// Bajo una orden, escribir la versión destino no es un cambio del borrador (D-531; UAT de la fase 26).
{
  const initial = load();
  assert.equal(draftContentChanged(initial, initial), false);
  assert.equal(draftContentChanged({ ...initial, version: "2.0.0" }, initial), false, "sólo cambia la versión");
  const edited: SystemForm = { ...initial, general: { ...initial.general, nombre: "Otro nombre" } };
  assert.equal(draftContentChanged(edited, initial), true);
  assert.equal(draftContentChanged({ ...edited, version: "2.0.0" }, initial), true);
}

console.log("systems-form: OK");
