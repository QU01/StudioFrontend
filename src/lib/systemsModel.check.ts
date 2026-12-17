// Arnés ejecutable de `lib/systemsModel.ts` (17-02 Tarea 2; D-336, D-337, D-339, D-344, D-346,
// D-347).
//
// Sin framework de tests (no hay vitest/jest en `frontend/`): aserciones con `node:assert/strict`
// sobre una spec de juguete inline (raíz `sis`, subsistema `sub`, componentes `comp_a` y `comp_b`,
// interfaz `IF-1` de `comp_a` a `comp_b`, requisito `REQ-SYS` en `sis` con el derivado `REQ-A` en
// `comp_a`). Lo compila `scripts/check-systems-model.sh` con `tsc` a un directorio temporal y lo
// corre con `node`; NO se importa desde la app. Imprime `systems-model: OK` al final.

import assert from "node:assert/strict";
import type {
  ArchitectureAllocationJson,
  ArchitectureRequirementTrace,
  CampaignMonitor,
  CampaignStatus,
  Gate,
  LogicalElementJson,
  ProductNodeJson,
  SystemFunctionJson,
  SystemSpecJson,
  TpmElement,
  ValidationNeedRow,
  VcrmCaseRow,
  VcrmRow,
  Verdict,
} from "./systemsTypes";
import {
  LEGACY_METADATA_KEYS,
  STATUS_PRECEDENCE,
  isSpec20,
  legacyMetadataKeys,
  sortValidationNeeds,
  campaignOption,
  campaignStateKind,
  causeTargets,
  evidenceAction,
  hasHumanEvidence,
  SYSTEM_RULES,
  descendants,
  firstNotGreen,
  formatNumber,
  gateDisplay,
  homeNode,
  isSpec11,
  isTerminalCampaign,
  isWaivedRequirement,
  measurableRequirements,
  needCoverage,
  nodeStatuses,
  quantityText,
  requirementTrace,
  residualTone,
  rowsForNode,
  ruleCopyKey,
  signAvailability,
  summarizeVerdict,
  tpmMarginIsAbsolute,
  tpmState,
  truncHash,
  vcrmCaseEvidenceTarget,
  vcrmResultKind,
  vcrmRowHasQuantity,
  // Fase 21
  canonicalFunctionFlows,
  clearMatrixCell,
  computeClientArchCoverage,
  functionDescendants,
  functionLeafIds,
  inheritanceValueText,
  inspectLogicalElementSharing,
  resolveMatrixCell,
  setMatrixCellLogicalElement,
  traceAllRequirements,
  traceRequirementToComponents,
  visibleFunctionsForTree,
  ARCH_MAX_CHAINS,
  ARCH_MAX_TRACE_IDS,
  // Fase 22
  IBD_BOUNDARY_IN,
  IBD_BOUNDARY_OUT,
  catalogInterfaceResiduals,
  pickMaxResidual,
  resolveIbdGraph,
  unreadableDraftBlocks,
  // Fase 23
  layoutStateMachine,
  multipointVerdictTone,
  unreadableMultipointHitl,
  riskModeChange,
  // Fase 24
  AUDIT_SEVERITIES,
  IMPACT_LABELS,
  RELATION_TYPES,
  THREAD_GROUP_LIMIT,
  cellKey,
  groupThreadBranches,
  impactPathHighlights,
  layoutTraceGraph,
  relationKey,
  reqifDecisionState,
  selectionFromCell,
  selectionFromNode,
  selectionFromRelation,
  selectionHighlights,
  sysmlCoverageTotals,
  threadGroupKey,
  traceKey,
  unreadableHookIo,
  unreadableImpact,
  unreadableReqifProposal,
  unreadableSysmlCoverage,
  unreadableTraceView,
  CHANGE_STATES,
  PUBLISH_GATE_CODES,
  changeStateTone,
  decisionTable,
  merge3ResolutionList,
  merge3Reducer,
  publishGateMessageKey,
  ridCausesForGate,
  trendSummary,
  unresolvedKeys,
  variantItemRows,
  authoringOrderPublishBlock,
  orderPublishBlock,
  orderPublishBlockKey,
  readHitlChangeImpact,
  readHitlChangeRefs,
  unreadableChangeProposal,
  // Fase 26
  gateCriterionWarnings,
  lifecycleGateCriteria,
  lifecycleGateIds,
  splitProductAndPostGates,
} from "./systemsModel";
import type { Merge3ResolutionState, OrderPublishBlock } from "./systemsModel";
import type {
  DecisionJson,
  MeasureTrend,
  Merge3Proposal,
  ReviewItemView,
  VariantView,
} from "./systemsTypes";
import type {
  ImpactResult,
  ReqifItem,
  ReqifProposal,
  SysmlCoverage,
  TraceRelation,
  TraceThread,
  TraceThreadNode,
  TraceView,
  TraceViewResponse,
} from "./systemsTypes";
import type { ResidualRow } from "./systemsTypes";

// ── Fixtures ─────────────────────────────────────────────────────────────────

const spec: SystemSpecJson = {
  sys_schema_version: "1.0",
  nombre: "Juguete",
  product_tree: [
    { id: "sis", nombre: "Sistema", nivel: "sistema", parent_id: null },
    { id: "sub", nombre: "Subsistema", nivel: "subsistema", parent_id: "sis" },
    { id: "comp_a", nombre: "A", nivel: "componente", parent_id: "sub" },
    { id: "comp_b", nombre: "B", nivel: "componente", parent_id: "sub" },
  ],
  requirements: [
    {
      id: "REQ-SYS",
      texto: "Masa total ≤ 10 kg",
      parent_id: null,
      allocated_to: ["sis"],
      metodo: "A",
      quantity: { qoi: "masa", op: "<=", value: 10, unit: "kg" },
      kpp: true,
    },
  ],
  interfaces: [
    {
      id: "IF-1",
      nombre: "A→B",
      from_node: "comp_a",
      to_node: "comp_b",
      variables: [{ nombre: "p", from_output: "p_out", to_input: "p_in", unit: "Pa", tol: 0.01 }],
    },
  ],
  budgets: [],
};

function vcrmRow(over: Partial<VcrmRow> & { id: string }): VcrmRow {
  return {
    origen: "manual",
    parent_id: null,
    budget_id: null,
    texto: "",
    metodo: "A",
    nodos: [],
    kpp: false,
    quantity: null,
    motivo: null,
    estado: "abierto",
    causa: null,
    margen: null,
    margen_exigido_pct: null,
    valor: null,
    limite: null,
    unidad: null,
    actividad: [],
    evidencia: null,
    origen_evidencia: null,
    ...over,
  };
}

function gate(over: Partial<Gate> & { gate: string }): Gate {
  return { nombre: over.gate, estado: "pasa", causas: [], avisos: [], dispensas: [], ...over };
}

function verdict(over: Partial<Verdict> = {}): Verdict {
  return {
    simulado: false,
    aprobable: false,
    baseline: { name: "juguete", version: "1.0.0", sha256: "a".repeat(64) },
    campana: null,
    campanas_descartadas: [],
    politica_margenes: null,
    vcrm: { filas: [], huerfanas: [], avisos: [], resumen: {} },
    tpm: [],
    gates: [],
    riesgos: null,
    dispensas: null,
    evidencia: null,
    avisos: [],
    veredicto_sha256: "b".repeat(64),
    aprobacion: { estado: "pendiente", vigente: null, historial: [], avisos: [] },
    ...over,
  };
}

function status(over: Partial<CampaignStatus> & { campaign_id: string }): CampaignStatus {
  return {
    baseline: { name: "juguete", version: "1.0.0", sha256: "a".repeat(64) },
    estado: "convergió",
    causas: [],
    iteracion_cerrada: 2,
    corridas_usadas: 6,
    creada_en: null,
    terminada_en: null,
    lanzada_por: "ana",
    plan_hash: "c".repeat(64),
    bundle_sha256: null,
    ...over,
  };
}

const cierra = {
  campaign_id: "cmp1",
  rol: "cierra" as const,
  estado: "convergió" as const,
  bundle_sha256: null,
  baseline: { name: "juguete", version: "1.0.0", sha256: "a".repeat(64) },
  heredada: false,
  cambios_herencia: null,
  lanzada_por: "ana",
  terminada_en: null,
};

// ── truncHash / formatNumber ─────────────────────────────────────────────────

const sha = "9f3a" + "0".repeat(56) + "c21e";
assert.equal(truncHash(sha), "9f3a…c21e");
assert.equal(truncHash(null), "—");
assert.equal(truncHash(""), "—");
assert.equal(formatNumber(null, "es"), "—");
assert.equal(formatNumber(Number.NaN, "en"), "—");
assert.equal(formatNumber(1234.5, "en"), "1,234.5");
assert.equal(formatNumber(0.5, "es"), "0,5");

// ── descendants / precedencia ────────────────────────────────────────────────

assert.deepEqual([...descendants(spec, "sis")].sort(), ["comp_a", "comp_b", "sub"]);
assert.deepEqual([...descendants(spec, "comp_a")], []);
assert.deepEqual(STATUS_PRECEDENCE, ["bloqueado", "fuera_tol", "en_curso", "verificado", "sin_evidencia"]);

// ── nodeStatuses ─────────────────────────────────────────────────────────────

{
  // comp_a con una fila que falla → bloqueado, y la raíz lo muestra; comp_b fuera de tolerancia.
  const v = verdict({
    vcrm: {
      filas: [vcrmRow({ id: "REQ-A", origen: "presupuesto", parent_id: "REQ-SYS", nodos: ["comp_a"], estado: "falla" })],
      huerfanas: [],
      avisos: [],
      resumen: {},
    },
    gates: [
      gate({
        gate: "G4",
        estado: "blocked",
        causas: [{ campo: "residuales[IF-1.p]", regla: "interfaz_no_convergida", mensaje: "IF-1.p fuera de tol" }],
      }),
    ],
  });
  const st = nodeStatuses(spec, v, null);
  assert.equal(st.comp_a.own, "bloqueado");
  assert.equal(st.comp_b.own, "fuera_tol");
  assert.equal(st.sis.own, "sin_evidencia");
  assert.equal(st.sis.shown, "bloqueado");
  assert.equal(st.sub.shown, "bloqueado");
}
{
  // Una causa de gate bloqueado que apunta a un requisito bloquea los nodos de ese requisito.
  const v = verdict({
    gates: [gate({ gate: "G1", estado: "blocked", causas: [{ campo: "requirements[REQ-SYS]", regla: "x", mensaje: "" }] })],
  });
  assert.equal(nodeStatuses(spec, v, null).sis.own, "bloqueado");
  // Un gate pendiente (no_evaluable) no bloquea a nadie.
  const pend = verdict({
    gates: [gate({ gate: "G1", estado: "no_evaluable", causas: [{ campo: "requirements[REQ-SYS]", regla: "x", mensaje: "" }] })],
  });
  assert.equal(nodeStatuses(spec, pend, null).sis.own, "sin_evidencia");
}
{
  // En curso en la iteración viva; verificado con todas sus filas en pasa; sin filas, sin evidencia.
  const live = {
    iteracion_en_curso: {
      k: 3,
      hojas: [
        { node_id: "comp_b", estado: "en_curso", run_id: null },
        { node_id: "comp_a", estado: "terminada", run_id: "r1" },
      ],
    },
  } as unknown as CampaignMonitor;
  const v = verdict({
    vcrm: {
      filas: [
        vcrmRow({ id: "REQ-A", origen: "presupuesto", nodos: ["comp_a"], estado: "pasa" }),
        vcrmRow({ id: "REQ-A2", origen: "presupuesto", nodos: ["comp_a"], estado: "pasa" }),
      ],
      huerfanas: [],
      avisos: [],
      resumen: {},
    },
  });
  const st = nodeStatuses(spec, v, live);
  assert.equal(st.comp_b.own, "en_curso");
  assert.equal(st.comp_a.own, "verificado");
  assert.equal(st.sub.own, "sin_evidencia");
  assert.equal(st.sub.shown, "en_curso");
  assert.equal(nodeStatuses(spec, null, null).comp_b.own, "sin_evidencia");
  // Una fila abierta junto a una que pasa no da verificado.
  const mixed = verdict({
    vcrm: {
      filas: [
        vcrmRow({ id: "R1", nodos: ["comp_a"], estado: "pasa" }),
        vcrmRow({ id: "R2", nodos: ["comp_a"], estado: "abierto" }),
      ],
      huerfanas: [],
      avisos: [],
      resumen: {},
    },
  });
  assert.equal(nodeStatuses(spec, mixed, null).comp_a.own, "sin_evidencia");
}

// ── requirementTrace / rowsForNode / homeNode ────────────────────────────────

{
  const rows = [
    vcrmRow({ id: "REQ-SYS", origen: "manual", nodos: ["sis"], estado: "pasa" }),
    vcrmRow({ id: "REQ-A", origen: "presupuesto", parent_id: "REQ-SYS", nodos: ["comp_a"], texto: "Masa A ≤ 4 kg" }),
  ];
  const trace = requirementTrace(spec, rows);
  assert.equal(trace.rows.length, 2);
  const sys = trace.byId.get("REQ-SYS");
  const der = trace.byId.get("REQ-A");
  assert.ok(sys && der);
  assert.equal(sys.origen, "manual");
  assert.deepEqual(sys.childIds, ["REQ-A"]);
  assert.equal(sys.vcrm?.estado, "pasa");
  const child = trace.byId.get(sys.childIds[0]);
  assert.ok(child);
  assert.equal(homeNode(child), "comp_a");
  assert.equal(der.origen, "derivado");
  assert.equal(der.parentId, "REQ-SYS");
  const parent = trace.byId.get(der.parentId ?? "");
  assert.ok(parent);
  assert.equal(homeNode(parent), "sis");
  assert.equal(rowsForNode(trace, "sis", "sis").length, 2);
  assert.deepEqual(rowsForNode(trace, "comp_a", "sis").map((r) => r.id), ["REQ-A"]);
  assert.deepEqual(rowsForNode(trace, "comp_b", "sis"), []);
  assert.equal(requirementTrace(spec, null).rows.length, 1);
}

// ── causeTargets ─────────────────────────────────────────────────────────────

{
  const ctx = {
    requirementIds: new Set(["REQ-1"]),
    vcrmRowIds: new Set(["REQ-1", "BUD-MASA@comp_a"]),
    nodeIds: new Set(["sis", "comp_a"]),
  };
  assert.equal(causeTargets({ campo: "requirements[REQ-1]", regla: "r", mensaje: "" }, ctx).requirementId, "REQ-1");
  assert.deepEqual(causeTargets({ campo: "requirements[REQ-9]", regla: "r", mensaje: "" }, ctx), {});
  assert.deepEqual(causeTargets({ campo: "hojas[comp_a]", regla: "r", mensaje: "" }, ctx), { nodeId: "comp_a" });
  assert.deepEqual(causeTargets({ campo: "hojas[comp_z]", regla: "r", mensaje: "" }, ctx), {});
  assert.deepEqual(causeTargets({ campo: "product_tree[sis].trl", regla: "r", mensaje: "" }, ctx), { nodeId: "sis" });
  assert.equal(
    causeTargets({ campo: "derivados[BUD-MASA@comp_a]", regla: "r", mensaje: "" }, ctx).vcrmRowId,
    "BUD-MASA@comp_a",
  );
  assert.equal(causeTargets({ campo: "tpm[REQ-1]", regla: "r", mensaje: "" }, ctx).requirementId, "REQ-1");
  assert.deepEqual(causeTargets({ campo: "campaign_id", regla: "r", mensaje: "" }, ctx), {});
  assert.deepEqual(causeTargets({ campo: "residuales[IF-1.p]", regla: "r", mensaje: "" }, ctx), {});
}

// Esquema 1.1 (19-05): necesidades, casos y decisiones, sólo si existen en la spec.
{
  const base = {
    requirementIds: new Set(["REQ-1"]),
    vcrmRowIds: new Set(["REQ-1"]),
    nodeIds: new Set(["sis"]),
  };
  const ctx = {
    ...base,
    needIds: new Set(["NEED-1"]),
    verificationIds: new Set(["VER-1"]),
    decisionIds: new Set(["DEC-1"]),
  };
  const of = (campo: string) => causeTargets({ campo, regla: "r", mensaje: "" }, ctx);
  assert.deepEqual(of("needs[NEED-1]"), { needId: "NEED-1" });
  assert.deepEqual(of("needs[NEED-1].texto"), { needId: "NEED-1" });
  assert.deepEqual(of("verifications[VER-1].requirement_ids"), { verificationId: "VER-1" });
  assert.deepEqual(of("decisions[DEC-1].ref_ids"), { decisionId: "DEC-1" });
  assert.deepEqual(of("requirements[REQ-1].need_ids"), { requirementId: "REQ-1" });
  // Ids que no existen, o que existen en otra sección.
  assert.deepEqual(of("needs[NEED-9]"), {});
  assert.deepEqual(of("needs[VER-1]"), {});
  assert.deepEqual(of("verifications[VER-9]"), {});
  assert.deepEqual(of("verifications[REQ-1]"), {});
  assert.deepEqual(of("decisions[DEC-9].ref_ids"), {});
  // `sin_necesidades` no nombra ninguna.
  assert.deepEqual(of("needs"), {});
  // Un llamador que no pasa los conjuntos 1.1 sigue valiendo: sin destino.
  for (const campo of ["needs[NEED-1]", "verifications[VER-1]", "decisions[DEC-1]"]) {
    assert.deepEqual(causeTargets({ campo, regla: "r", mensaje: "" }, base), {});
  }
}

// ── Esquema 1.1: isSpec11 y needCoverage (D-396, D-398) ──────────────────────

assert.equal(isSpec11(spec), false);
assert.equal(isSpec11(null), false);
assert.equal(isSpec11(undefined), false);
assert.equal(isSpec11({}), false, "sin versión declarada es 1.0");
assert.equal(isSpec11({ sys_schema_version: "" }), false);
assert.equal(isSpec11({ sys_schema_version: "1.1" }), true);
assert.equal(isSpec11({ sys_schema_version: "2.0" }), true);

{
  const need = (id: string, estado: "propuesto" | "por_confirmar" | "acordado" | "retirado" | null | undefined) => ({
    id,
    texto: id,
    stakeholder: "Operador",
    ...(estado === undefined ? {} : { estado }),
  });
  const s11: SystemSpecJson = {
    sys_schema_version: "1.1",
    product_tree: [],
    interfaces: [],
    requirements: [
      { id: "R1", texto: "", need_ids: ["N-OK", "N-OK", "N-RET"], estado: "acordado" },
      { id: "R2", texto: "", need_ids: ["N-OK", "N-HUERFANA"], estado: "retirado" },
      { id: "R3", texto: "", need_ids: ["N-OK"] },
      { id: "R4", texto: "" },
    ],
    needs: [
      need("N-OK", "acordado"),
      need("N-HUERFANA", "acordado"),
      need("N-PROP", "propuesto"),
      need("N-CONF", "por_confirmar"),
      need("N-NULA", null),
      need("N-SIN", undefined),
      need("N-RET", "retirado"),
    ],
  };
  const rows = needCoverage(s11);
  assert.deepEqual(
    rows.map((r) => [r.need.id, r.coverage, r.requirementIds]),
    [
      ["N-OK", "covered", ["R1", "R3"]],
      // Sólo la enlaza un requisito retirado: no la cubre.
      ["N-HUERFANA", "blocking", []],
      ["N-PROP", "warning", []],
      ["N-CONF", "warning", []],
      ["N-NULA", "warning", []],
      ["N-SIN", "warning", []],
      ["N-RET", "retired", ["R1"]],
    ],
  );
  assert.deepEqual(needCoverage(spec), [], "una 1.0 no tiene necesidades");
}

// ── Un valor no mide varias cantidades (CR-02) ───────────────────────────────

{
  const q = { qoi: "p", op: ">=" as const, value: 1, unit: "1" };
  const s11: SystemSpecJson = {
    sys_schema_version: "1.1",
    product_tree: [],
    interfaces: [],
    requirements: [
      { id: "R1", texto: "", quantity: q },
      { id: "R2", texto: "", quantity: q, estado: "acordado" },
      { id: "R3", texto: "", quantity: q, estado: "retirado" },
      { id: "R4", texto: "", quantity: null },
    ],
    verifications: [
      { id: "V-VARIAS", metodo: "T", requirement_ids: ["R2", "R1", "R4"] },
      { id: "V-UNA", metodo: "T", requirement_ids: ["R1", "R1", "R3", "R4"] },
      { id: "V-SIN", metodo: "T" },
    ],
  };
  assert.deepEqual(measurableRequirements(s11, "V-VARIAS"), ["R1", "R2"]);
  assert.deepEqual(measurableRequirements(s11, "V-UNA"), ["R1"], "ni retirados, ni repetidos, ni sin cantidad");
  assert.deepEqual(measurableRequirements(s11, "V-SIN"), []);
  assert.deepEqual(measurableRequirements(s11, "R1"), [], "un requisito no es un caso");
  assert.deepEqual(measurableRequirements(null, "V-VARIAS"), []);
  assert.deepEqual(measurableRequirements(spec, "REQ-A"), [], "una 1.0 no tiene casos");
  assert.equal(ruleCopyKey("valor_ambiguo_en_caso"), "systems.rules.valor_ambiguo_en_caso");
}

// ── Reglas con texto propio ──────────────────────────────────────────────────

assert.equal(new Set(SYSTEM_RULES).size, SYSTEM_RULES.length, "sin reglas repetidas");
assert.equal(ruleCopyKey("traza_necesidad_huerfana"), "systems.rules.traza_necesidad_huerfana");
assert.equal(ruleCopyKey("regla_que_no_existe"), null);
assert.equal(ruleCopyKey("constructor"), null);
assert.equal(ruleCopyKey(null), null);
assert.equal(ruleCopyKey(""), null);

// ── VCRM ─────────────────────────────────────────────────────────────────────

// Casos de verificación (D-401): la fila del servidor trae `op`, no `quantity`.
{
  const conCantidad = vcrmRow({ id: "R", op: "<=" });
  const sinCantidad = vcrmRow({ id: "R", op: null });
  assert.equal(vcrmRowHasQuantity(conCantidad), true);
  assert.equal(vcrmRowHasQuantity(sinCantidad), false);
  assert.equal(vcrmRowHasQuantity({ quantity: { op: "<=", value: 1 } }), true);
  for (const metodo of ["T", "I", "D"] as const) {
    assert.equal(vcrmCaseEvidenceTarget(conCantidad, { id: "VER-1", metodo }), "VER-1");
    assert.equal(vcrmCaseEvidenceTarget(sinCantidad, { id: "VER-1", metodo }), "VER-1");
  }
  assert.equal(vcrmCaseEvidenceTarget(conCantidad, { id: "VER-1", metodo: "A" }), null);
  assert.equal(vcrmCaseEvidenceTarget(sinCantidad, { id: "VER-1", metodo: "A" }), "VER-1");
}

assert.equal(vcrmResultKind(vcrmRow({ id: "x", estado: "pasa" })), "cumple");
assert.equal(vcrmResultKind(vcrmRow({ id: "x", estado: "falla" })), "no_cumple");
assert.equal(vcrmResultKind(vcrmRow({ id: "x", estado: "abierto" })), "sin_evidencia");
assert.equal(vcrmResultKind(vcrmRow({ id: "x", estado: "no_evaluable" })), "no_evaluable");
assert.equal(
  isWaivedRequirement("REQ-1", [gate({ gate: "G1", dispensas: [{ campo: "requirements[REQ-1].source" }] })]),
  true,
);
assert.equal(isWaivedRequirement("REQ-1", [gate({ gate: "G1", dispensas: [{ campo: "requirements[REQ-10]" }] })]), false);

// ── tpmState ─────────────────────────────────────────────────────────────────

{
  const base: TpmElement = {
    id: "REQ-SYS",
    tipo: "kpp",
    unidad: "kg",
    op: "<=",
    umbral: 10,
    objetivo: 8,
    tope: null,
    serie: [],
    final: null,
    en_banda: null,
    objetivo_cumplido: null,
    margen: null,
    avisos: [],
  };
  const bajo = [vcrmRow({ id: "REQ-SYS", causa: "margen_insuficiente", estado: "falla" })];
  assert.equal(tpmState(base, []), "sin_dato");
  assert.equal(tpmState({ ...base, en_banda: false }, bajo), "fuera_limite");
  assert.equal(tpmState({ ...base, en_banda: true }, bajo), "margen_bajo");
  assert.equal(tpmState({ ...base, en_banda: true }, []), "en_margen");
  const pres: TpmElement = { ...base, id: "BUD-MASA", tipo: "presupuesto", en_banda: true };
  assert.equal(
    tpmState(pres, [vcrmRow({ id: "BUD-MASA@comp_a", budget_id: "BUD-MASA", causa: "margen_insuficiente" })]),
    "margen_bajo",
  );
  // WR-06: con límite 0 el margen del servidor es absoluto (en la unidad), no relativo.
  assert.equal(tpmMarginIsAbsolute(base), false);
  assert.equal(tpmMarginIsAbsolute({ ...base, umbral: 0 }), true);
  assert.equal(tpmMarginIsAbsolute({ ...base, umbral: null }), false);
  assert.equal(tpmMarginIsAbsolute({ ...pres, tope: 60 }), false);
  assert.equal(tpmMarginIsAbsolute({ ...pres, umbral: 0, tope: 0 }), true);
  assert.equal(tpmMarginIsAbsolute({ ...pres, umbral: 0, tope: 5 }), false);
}

// ── gates, resumen y firma ───────────────────────────────────────────────────

{
  const verdes = ["G1", "G2", "G3", "G4", "G5", "G6"].map((g) => gate({ gate: g }));
  assert.equal(gateDisplay(gate({ gate: "G1", estado: "blocked" })), "bloqueado");
  assert.equal(gateDisplay(gate({ gate: "G1", estado: "no_evaluable" })), "pendiente");
  assert.equal(gateDisplay(gate({ gate: "G1" })), "pasa");
  assert.equal(firstNotGreen(verdes), null);

  const ok = verdict({ aprobable: true, campana: cierra, gates: verdes });
  assert.deepEqual(signAvailability(ok), { canSign: true, reason: null });
  assert.deepEqual(summarizeVerdict(ok), { firstNotGreen: null, hasCampaign: true, aprobable: true });

  const g3 = verdes.map((g) => (g.gate === "G3" ? { ...g, estado: "blocked" as const } : g));
  const bloq = verdict({ aprobable: false, campana: cierra, gates: g3 });
  assert.equal(firstNotGreen(g3), "G3");
  assert.deepEqual(signAvailability(bloq), { canSign: false, reason: { kind: "gate", gate: "G3" } });

  const sinCamp = verdict({ aprobable: false, campana: null, gates: verdes });
  assert.deepEqual(signAvailability(sinCamp), { canSign: false, reason: { kind: "noCampaign" } });
  const diag = verdict({ aprobable: false, campana: { ...cierra, rol: "diagnostico" }, gates: verdes });
  assert.deepEqual(signAvailability(diag), { canSign: false, reason: { kind: "noCampaign" } });
  // Sin campaña pero con un gate no verde: manda el gate.
  assert.deepEqual(signAvailability(verdict({ campana: null, gates: g3 })).reason, { kind: "gate", gate: "G3" });

  const aprobada = verdict({
    aprobable: false,
    campana: cierra,
    gates: verdes,
    aprobacion: {
      estado: "aprobado",
      vigente: {
        seq: 1,
        sha256: "d".repeat(64),
        autor: "ana",
        fecha: null,
        veredicto_sha256: "b".repeat(64),
        campana: "cmp1",
        nota: null,
        lanzada_por: "ana",
        misma_persona: true,
      },
      historial: [],
      avisos: [],
    },
  });
  assert.deepEqual(signAvailability(aprobada), { canSign: false, reason: { kind: "approved" } });
  assert.deepEqual(signAvailability(null), { canSign: false, reason: { kind: "loading" } });
}

// ── selector de campañas ─────────────────────────────────────────────────────

{
  const ctx = { autoCampaignId: "cmp1", autoRole: "cierra", descartadas: [] };
  const valida = campaignOption(status({ campaign_id: "cmp1", estado: "convergió" }), ctx);
  assert.equal(valida.eligibility, "valida");
  assert.equal(valida.latestValid, true);
  assert.equal(valida.disabled, false);

  const diag = campaignOption(status({ campaign_id: "cmp2", estado: "no_convergió" }), ctx);
  assert.equal(diag.eligibility, "diagnostico");
  assert.equal(diag.disabled, false);
  assert.equal(diag.latestValid, false);

  const canc = campaignOption(status({ campaign_id: "cmp3", estado: "cancelada" }), ctx);
  assert.equal(canc.eligibility, "no_elegible");
  assert.equal(canc.disabled, true);

  const desc = campaignOption(status({ campaign_id: "cmp4", estado: "convergió" }), {
    ...ctx,
    descartadas: [{ campaign_id: "cmp4", regla: "campana_no_heredable", mensaje: "cambió la hoja comp_a" }],
  });
  assert.equal(desc.eligibility, "no_elegible");
  assert.equal(desc.disabled, true);
  assert.equal(desc.reason, "cambió la hoja comp_a");

  // La elegida por defecto como diagnóstico no es «última válida».
  const autoDiag = campaignOption(status({ campaign_id: "cmp2", estado: "no_convergió" }), {
    ...ctx,
    autoCampaignId: "cmp2",
    autoRole: "diagnostico",
  });
  assert.equal(autoDiag.latestValid, false);
}

// ── estado de campaña ────────────────────────────────────────────────────────

assert.equal(
  campaignStateKind(
    status({
      campaign_id: "x",
      estado: "no_convergió",
      causas: [
        { campo: "residuales", regla: "otra_cosa", mensaje: "" },
        { campo: "iteraciones", regla: "estancada", mensaje: "" },
      ],
    }),
  ),
  "estancada",
);
assert.equal(campaignStateKind(status({ campaign_id: "x", estado: "no_convergió", causas: [] })), "no_convergida");
assert.equal(
  campaignStateKind(
    status({ campaign_id: "x", estado: "no_convergió", causas: [{ campo: "", regla: "tope_corridas", mensaje: "" }] }),
  ),
  "tope_corridas",
);
assert.equal(campaignStateKind(status({ campaign_id: "x", estado: "en_marcha" })), "en_curso");
// Una multipunto termina en «completada» (UAT de la fase 26: salía como «Error · no elegible» siendo la firmada).
{
  const mpc = status({ campaign_id: "mpc1", estado: "completada" });
  const cierra = campaignOption(mpc, { autoCampaignId: "mpc1", autoRole: "cierra", descartadas: [] });
  assert.equal(campaignStateKind(mpc), "completada");
  assert.deepEqual([cierra.eligibility, cierra.disabled, cierra.latestValid], ["valida", false, true]);
  const diagnostica = campaignOption(mpc, { autoCampaignId: "mpc1", autoRole: "diagnostica", descartadas: [] });
  assert.deepEqual([diagnostica.eligibility, diagnostica.latestValid], ["diagnostico", false]);
}
assert.equal(campaignStateKind(status({ campaign_id: "x", estado: "en_cola" })), "en_curso");
assert.equal(campaignStateKind(status({ campaign_id: "x", estado: "convergió" })), "convergida");
assert.equal(campaignStateKind(status({ campaign_id: "x", estado: "error" })), "error");
assert.equal(isTerminalCampaign("en_marcha"), false);
assert.equal(isTerminalCampaign("en_cola"), false);
assert.equal(isTerminalCampaign("interrumpida"), true);

// ── textos y tonos ───────────────────────────────────────────────────────────

assert.equal(quantityText({ qoi: "masa", op: "<=", value: 10, unit: "kg" }, "es"), "masa <= 10 kg");
assert.equal(quantityText({ output_path: "out.p", op: "==", value: 1.5, unit: "Pa", tol: 0.1 }, "es"), "out.p == 1,5 Pa ± 0,1");
assert.equal(quantityText(null, "en"), "—");
assert.equal(residualTone(1.2), "warning");
assert.equal(residualTone(1), "success");
assert.equal(residualTone(null), "neutral");

// --- Sustituir evidencia humana (A8): una fila cerrada con evidencia humana admite otra entrada ---
{
  const humana = {
    tipo: "humana" as const,
    objetivo_id: "BUD-MASA@turbina",
    autor: "fundador",
    fecha: "2026-11-26",
    seq: 2,
    version_origen: "1.1.0",
  };
  const auto = { evaluatedCampaignId: null, autoCampaignId: "cmp-1" };
  const otra = { evaluatedCampaignId: "cmp-2", autoCampaignId: "cmp-1" };
  // Abierta: se registra, como antes.
  assert.equal(evidenceAction(vcrmRow({ id: "R1", op: "<=", estado: "abierto" }), auto), "record");
  // Cerrada con evidencia humana (no cumple, no evaluable o cumple): se sustituye.
  for (const estado of ["falla", "no_evaluable", "pasa"] as const) {
    const fila = vcrmRow({ id: "BUD-MASA@turbina", op: "<=", estado, actividad: [humana] });
    assert.equal(hasHumanEvidence(fila), true);
    assert.equal(evidenceAction(fila, auto), "replace", estado);
  }
  // Cerrada por una corrida, sin evidencia humana: nada que sustituir.
  const corrida = {
    tipo: "corrida" as const,
    node_id: "turbina",
    modo: "phy" as const,
    run_id: "r1",
    iteracion: 2,
    ejecucion: null,
  };
  const porCorrida = vcrmRow({ id: "REQ-AT-001", op: ">=", estado: "pasa", actividad: [corrida] });
  assert.equal(hasHumanEvidence(porCorrida), false);
  assert.equal(evidenceAction(porCorrida, auto), null);
  // Con casos va al caso (D-401), aunque haya evidencia humana.
  assert.equal(
    evidenceAction(
      vcrmRow({
        id: "REQ-SYS-003",
        op: "<=",
        estado: "falla",
        actividad: [humana],
        casos: [{ id: "VER-005" } as VcrmCaseRow],
      }),
      auto,
    ),
    null,
  );
  // Un derivado con evidencia humana sólo se sustituye con la campaña automática (D-313).
  const derivado = vcrmRow({ id: "BUD-MASA@compresor", origen: "derivado", op: "<=", estado: "falla", actividad: [humana] });
  assert.equal(evidenceAction(derivado, auto), "replace");
  assert.equal(evidenceAction(derivado, otra), "defaultOnly");
}

// ── Esquema 2.0 (20-06): isSpec20, metadatos legacy, orden de la matriz, reglas y causas ───────────

{
  // Una 2.0 también es 1.1; sin versión es 1.0.
  assert.equal(isSpec20({ sys_schema_version: "2.0" }), true);
  assert.equal(isSpec11({ sys_schema_version: "2.0" }), true);
  assert.equal(isSpec20({ sys_schema_version: "1.1" }), false);
  assert.equal(isSpec20({ sys_schema_version: "1.0" }), false);
  assert.equal(isSpec20({}), false);
  assert.equal(isSpec20(null), false);
  assert.equal(isSpec20(undefined), false);
}

{
  const s20: SystemSpecJson = {
    ...spec,
    sys_schema_version: "2.0",
    metadatos: { programa: "X", conops: "texto", mision: "texto", otra: 1 },
  };
  // En el orden de LEGACY_METADATA_KEYS, no en el de la spec.
  assert.deepEqual(legacyMetadataKeys(s20), ["mision", "conops"]);
  assert.deepEqual([...LEGACY_METADATA_KEYS], ["mision", "interesados", "conops"]);
  assert.deepEqual(legacyMetadataKeys({ ...s20, metadatos: { programa: "X" } }), []);
  assert.deepEqual(legacyMetadataKeys({ ...s20, metadatos: null }), []);
  // En 1.1 los metadatos no son legacy: no se avisa.
  assert.deepEqual(legacyMetadataKeys({ ...s20, sys_schema_version: "1.1" }), []);
  assert.deepEqual(legacyMetadataKeys(null), []);
}

{
  type Row = Pick<ValidationNeedRow, "id" | "estado" | "estado_declarado">;
  const rows: Row[] = [
    { id: "NEED-5", estado: "retirada", estado_declarado: "retirado" },
    { id: "NEED-4", estado: "validada", estado_declarado: "acordado" },
    { id: "NEED-3", estado: "sin_validar", estado_declarado: "propuesto" },
    { id: "NEED-2", estado: "sin_validar", estado_declarado: "acordado" },
    { id: "NEED-1", estado: "validada", estado_declarado: "propuesto" },
    { id: "NEED-0", estado: "sin_validar", estado_declarado: null },
    { id: "NEED-6", estado: "sin_validar", estado_declarado: "acordado" },
  ];
  const before = rows.map((r) => r.id);
  assert.deepEqual(
    sortValidationNeeds(rows).map((r) => r.id),
    ["NEED-2", "NEED-6", "NEED-0", "NEED-3", "NEED-1", "NEED-4", "NEED-5"],
  );
  assert.deepEqual(rows.map((r) => r.id), before, "no muta la lista");
  assert.deepEqual(sortValidationNeeds([]), []);
}

{
  // Las 16 reglas nuevas de la fase 20, cada una con su clave de texto.
  const nuevas = [
    "procedencia_obligatoria",
    "sin_mision",
    "sin_interesados",
    "sin_moes",
    "sin_escenarios",
    "necesidad_sin_interesado",
    "metadatos_legacy_en_2_0",
    "seccion_fase_inactiva",
    "moe_incompleta",
    "moe_qoi_inexistente",
    "moe_unidad_incompatible",
    "validacion_sin_campana_cierra",
    "validacion_moe_incumplida",
    "validacion_de_alcance_cambiado",
    "necesidad_sin_validar",
    "sin_autor",
  ];
  const all: readonly string[] = SYSTEM_RULES;
  for (const r of nuevas) {
    assert.ok(all.includes(r), r);
    assert.equal(ruleCopyKey(r), `systems.rules.${r}`);
  }
  assert.equal(new Set(all).size, all.length, "sin reglas duplicadas");
}

{
  const ctx20 = {
    requirementIds: new Set(["REQ-1"]),
    vcrmRowIds: new Set(["REQ-1"]),
    nodeIds: new Set(["sis"]),
    needIds: new Set(["NEED-1"]),
    stakeholderIds: new Set(["STK-1"]),
    moeIds: new Set(["MOE-1"]),
    scenarioIds: new Set(["SCN-1"]),
    validationIds: new Set(["VAL-1"]),
  };
  const c = (campo: string) => causeTargets({ campo, regla: "r", mensaje: "" }, ctx20);
  // G6: necesidad acordada sin validar → la fila de la necesidad.
  assert.deepEqual(c("needs[NEED-1]"), { needId: "NEED-1" });
  assert.deepEqual(c("needs[NEED-1].stakeholder_ids"), { needId: "NEED-1" });
  assert.deepEqual(c("needs[NEED-9]"), {});
  // G1 2.0 de sección entera.
  assert.deepEqual(c("mission"), { section: "mission" });
  assert.deepEqual(c("mission.source"), { section: "mission" });
  assert.deepEqual(c("stakeholders"), { section: "stakeholders" });
  assert.deepEqual(c("moes"), { section: "moes" });
  assert.deepEqual(c("scenarios"), { section: "scenarios" });
  assert.deepEqual(c("validations"), { section: "validations" });
  assert.deepEqual(c("metadatos"), { section: "metadatos" });
  // Filas de las secciones 2.0, sólo si existen.
  assert.deepEqual(c("stakeholders[STK-1].source"), { section: "stakeholders", stakeholderId: "STK-1" });
  assert.deepEqual(c("moes[MOE-1].unidad"), { section: "moes", moeId: "MOE-1" });
  assert.deepEqual(c("moes[MOE-9].qoi"), { section: "moes" });
  assert.deepEqual(c("scenarios[SCN-1].need_ids"), { section: "scenarios", scenarioId: "SCN-1" });
  assert.deepEqual(c("validations[VAL-1].moe_ids"), { section: "validations", validationId: "VAL-1" });
  // Lo de 1.0/1.1 sigue igual.
  assert.equal(c("requirements[REQ-1].moe_ids").requirementId, "REQ-1");
  assert.deepEqual(c("hojas[sis]"), { nodeId: "sis" });
  // Sin los conjuntos de ids 2.0 (contexto de una 1.1), una causa 2.0 no tiene destino.
  const ctx11 = {
    requirementIds: ctx20.requirementIds,
    vcrmRowIds: ctx20.vcrmRowIds,
    nodeIds: ctx20.nodeIds,
    needIds: ctx20.needIds,
  };
  assert.deepEqual(causeTargets({ campo: "metadatos", regla: "r", mensaje: "" }, ctx11), {});
  assert.deepEqual(causeTargets({ campo: "mission", regla: "sin_mision", mensaje: "" }, ctx11), {});
  assert.deepEqual(causeTargets({ campo: "moes[MOE-1]", regla: "r", mensaje: "" }, ctx11), {});
}

// ── Fase 21: arquitectura funcional y lógica (SYS-48..SYS-50, D-431..D-438) ──
//
// Calco de `_con_compresor` de `backend/tests/test_systems_architecture_2_1.py`: «Comprimir aire»
// (padre) con «acelerar el aire en el rotor» y «difundir el aire en el estator», más «calentar aire»
// cubierta en `comp_b`. El conjunto «Compresor» tiene dos hojas físicas, `rotor` y `estator`. Los
// valores esperados de cobertura y trazado son los mismos que da el servidor (paridad cliente-servidor).

const fun = (id: string, nombre: string, extra: Partial<SystemFunctionJson> = {}): SystemFunctionJson => ({
  id,
  nombre,
  ...extra,
});
const log = (id: string, nombre: string, extra: Partial<LogicalElementJson> = {}): LogicalElementJson => ({
  id,
  nombre,
  ...extra,
});
const fl = (id: string, fid: string, lid: string): ArchitectureAllocationJson => ({
  id,
  source_id: fid,
  source_kind: "function",
  target_id: lid,
  target_kind: "logical_element",
});
const lp = (id: string, lid: string, nid: string): ArchitectureAllocationJson => ({
  id,
  source_id: lid,
  source_kind: "logical_element",
  target_id: nid,
  target_kind: "product_node",
});

const COMPRESOR_COMPLETO: ArchitectureAllocationJson[] = [
  fl("AA-1", "FUN-R", "LOG-R"),
  lp("AA-2", "LOG-R", "rotor"),
  fl("AA-3", "FUN-E", "LOG-E"),
  lp("AA-4", "LOG-E", "estator"),
];

function conCompresor(...allocs: ArchitectureAllocationJson[]): SystemSpecJson {
  return {
    sys_schema_version: "2.0",
    product_tree: [
      { id: "sis", nombre: "Sistema", nivel: "sistema", parent_id: null },
      { id: "sub", nombre: "Subsistema", nivel: "subsistema", parent_id: "sis" },
      { id: "comp_b", nombre: "Combustor", nivel: "componente", parent_id: "sub", component: { kind: "domain_model", ref: "b" } },
      { id: "compresor", nombre: "Compresor", nivel: "subsistema", parent_id: "sub" },
      { id: "rotor", nombre: "Rotor", nivel: "componente", parent_id: "compresor", component: { kind: "domain_model", ref: "r" } },
      { id: "estator", nombre: "Estator", nivel: "componente", parent_id: "compresor", component: { kind: "domain_model", ref: "e" } },
    ],
    requirements: [{ id: "REQ-SYS-1", texto: "Comprimir el aire", function_ids: ["FUN-CA"] }],
    interfaces: [],
    functions: [
      fun("FUN-CA", "comprimir aire"),
      fun("FUN-R", "acelerar el aire en el rotor", { parent_id: "FUN-CA" }),
      fun("FUN-E", "difundir el aire en el estator", { parent_id: "FUN-CA" }),
      fun("FUN-B", "calentar aire"),
    ],
    logical_elements: [
      log("LOG-C", "Compresor axial"),
      log("LOG-R", "Álabes móviles"),
      log("LOG-E", "Álabes fijos"),
      log("LOG-B", "Cámara de combustión"),
    ],
    allocations_arch: [fl("AA-B1", "FUN-B", "LOG-B"), lp("AA-B2", "LOG-B", "comp_b"), ...allocs],
  };
}

const ids = (rows: { fn: SystemFunctionJson }[]) => rows.map((r) => r.fn.id);

// visibleFunctionsForTree (D-438): primer nivel al abrir; expandir una rama no toca las demás.
{
  const funcs: SystemFunctionJson[] = [
    fun("A", "rama A"),
    fun("A1", "hija A1", { parent_id: "A" }),
    fun("A2", "hija A2", { parent_id: "A" }),
    fun("A11", "nieta A11", { parent_id: "A1" }),
    fun("B", "rama B"),
    fun("B1", "hija B1", { parent_id: "B" }),
    fun("R", "retirada", { estado: "retirado" }),
    fun("RH", "hija de retirada", { parent_id: "R" }),
    fun("H", "huérfana", { parent_id: "NO-EXISTE" }),
  ];
  const closed = visibleFunctionsForTree(funcs, new Set());
  // Una función con padre inexistente o retirado es raíz (como el árbol del servidor); la retirada no sale.
  assert.deepEqual(ids(closed), ["A", "B", "RH", "H"]);
  assert.ok(closed.every((r) => r.depth === 0 && !r.expanded));
  assert.deepEqual(
    closed.map((r) => r.hasChildren),
    [true, true, false, false],
  );
  const openA = visibleFunctionsForTree(funcs, new Set(["A"]));
  assert.deepEqual(ids(openA), ["A", "A1", "A2", "B", "RH", "H"]);
  assert.equal(openA[0].expanded, true);
  assert.equal(openA[1].depth, 1);
  assert.equal(openA[1].hasChildren, true);
  assert.equal(openA[1].expanded, false);
  assert.equal(openA[3].expanded, false); // B sigue plegada
  const deep = visibleFunctionsForTree(funcs, new Set(["A", "A1", "B"]));
  assert.deepEqual(ids(deep), ["A", "A1", "A11", "A2", "B", "B1", "RH", "H"]);
  assert.equal(deep[2].depth, 2);
  // Expandir una rama oculta no la muestra: A1 abierta con A plegada no enseña A11.
  assert.deepEqual(ids(visibleFunctionsForTree(funcs, new Set(["A1"]))), ["A", "B", "RH", "H"]);
  // Ciclo guardado (X ↔ Y): no recursa y los miembros siguen visibles para poder editarlos.
  const cyc = [fun("X", "x", { parent_id: "Y" }), fun("Y", "y", { parent_id: "X" }), fun("S", "s", { parent_id: "S" })];
  const rowsCyc = visibleFunctionsForTree(cyc, new Set(["X", "Y"]));
  assert.deepEqual(ids(rowsCyc).sort(), ["S", "X", "Y"]);
  assert.equal(new Set(ids(rowsCyc)).size, 3);
  // Id repetido: manda la primera aparición.
  assert.deepEqual(ids(visibleFunctionsForTree([fun("D", "uno"), fun("D", "dos")], new Set())), ["D"]);
  assert.equal(visibleFunctionsForTree([fun("D", "uno"), fun("D", "dos")], new Set())[0].fn.nombre, "uno");
  // Descendientes y hojas, a prueba de ciclos.
  assert.deepEqual([...functionDescendants(funcs, "A")].sort(), ["A1", "A11", "A2"]);
  assert.deepEqual([...functionDescendants(cyc, "X")], ["Y"]);
  // Hojas en orden de declaración, como `_Arbol.hojas_de` del servidor.
  assert.deepEqual(functionLeafIds(funcs, "A"), ["A2", "A11"]);
  assert.deepEqual(functionLeafIds(funcs, "A2"), ["A2"]);
  assert.deepEqual(functionLeafIds(funcs, "R"), []);
}

// canonicalFunctionFlows (D-437, Pitfall 5): una arista por flujo, frontera aparte y plegado.
{
  const funcs: SystemFunctionJson[] = [
    fun("P", "padre"),
    fun("P1", "hija 1", {
      parent_id: "P",
      salidas: [{ nombre: "Aire", function_id: "Q", flujo: "material" }, { nombre: "interno", function_id: "P2" }],
    }),
    fun("P2", "hija 2", { parent_id: "P", salidas: [{ nombre: "escape", function_id: null, unidad: "kg/s" }] }),
    fun("Q", "destino", {
      entradas: [
        { nombre: " aire ", function_id: "P1", unidad: "kg/s" },
        { nombre: "aire", function_id: "P2" },
        { nombre: "combustible", function_id: null },
      ],
      salidas: [{ nombre: "bucle", function_id: "Q" }, { nombre: "a nadie", function_id: "NO-EXISTE" }],
    }),
  ];
  const full = canonicalFunctionFlows(funcs);
  // P1 → Q «Aire» declarado en los dos lados = una arista; lo que falta en un lado se completa con el otro.
  assert.deepEqual(
    full.flujos.map((f) => [f.source_id, f.target_id, f.nombre, f.flujo, f.unidad, f.rolledUp]),
    [
      ["P1", "Q", "Aire", "material", "kg/s", false],
      ["P1", "P2", "interno", null, null, false],
      ["P2", "Q", "aire", null, null, false],
    ],
  );
  // Autorreferencia y destinos inexistentes no son flujos; los de frontera salen con su dirección.
  assert.deepEqual(
    full.flujos_frontera.map((f) => [f.function_id, f.direccion, f.nombre, f.rolledUp]),
    [
      ["P2", "salida", "escape", false],
      ["Q", "entrada", "combustible", false],
    ],
  );
  // Con P plegada, los flujos de sus hijas suben a P; el interno P1 → P2 desaparece.
  const folded = canonicalFunctionFlows(funcs, new Set());
  assert.deepEqual(
    folded.flujos.map((f) => [f.source_id, f.target_id, f.nombre, f.rolledUp]),
    [["P", "Q", "Aire", true]],
  );
  assert.deepEqual(
    folded.flujos_frontera.map((f) => [f.function_id, f.direccion, f.nombre, f.rolledUp]),
    [
      ["P", "salida", "escape", true],
      ["Q", "entrada", "combustible", false],
    ],
  );
  // Con P expandida, todo es directo.
  assert.ok(canonicalFunctionFlows(funcs, new Set(["P"])).flujos.every((f) => !f.rolledUp));
  assert.equal(canonicalFunctionFlows(funcs, new Set(["P"])).flujos.length, 3);
  // Ciclo de padres guardado: no cuelga.
  const cyc = [fun("X", "x", { parent_id: "Y", salidas: [{ nombre: "f", function_id: "Y" }] }), fun("Y", "y", { parent_id: "X" })];
  assert.ok(Array.isArray(canonicalFunctionFlows(cyc, new Set()).flujos));
}

// Álgebra bipartita de la matriz (D-436, Pitfall 3).
{
  const les: LogicalElementJson[] = [log("L1", "uno"), log("L2", "dos"), log("LR", "retirado", { estado: "retirado" })];
  const base: ArchitectureAllocationJson[] = [
    fl("AA-001", "F1", "L1"),
    lp("AA-002", "L1", "C1"),
    fl("AA-003", "F1", "L2"),
    lp("AA-004", "L2", "C1"),
    fl("AA-005", "F1", "LR"),
    lp("AA-006", "LR", "C1"),
  ];
  assert.deepEqual(
    resolveMatrixCell("F1", "C1", base, les).map((l) => l.id),
    ["L1", "L2"],
  );
  assert.deepEqual(resolveMatrixCell("F1", "C2", base, les), []);

  // Asignar un elemento limpio a una celda vacía añade F→L y L→C sin duplicar.
  const setRes = setMatrixCellLogicalElement("F2", "C2", "L3", base);
  assert.equal(setRes.changed, true);
  assert.deepEqual(
    setRes.added.map((a) => [a.id, a.source_id, a.target_id]),
    [
      ["AA-007", "F2", "L3"],
      ["AA-008", "L3", "C2"],
    ],
  );
  assert.equal(setRes.allocations.length, base.length + 2);
  assert.equal(base.length, 6); // no muta la entrada
  const again = setMatrixCellLogicalElement("F2", "C2", "L3", setRes.allocations);
  assert.equal(again.changed, false);
  assert.equal(again.allocations.length, setRes.allocations.length);

  // Compartido: L1 ya está en F1 y C1; usarlo en (F2, C2) también conecta (F1, C2) y (F2, C1).
  const shared = inspectLogicalElementSharing("L1", "F2", "C2", base);
  assert.equal(shared.mode, "shared_both");
  assert.deepEqual(shared.otherFunctionIds, ["F1"]);
  assert.deepEqual(shared.otherComponentIds, ["C1"]);
  assert.deepEqual(shared.selectAffectedCells, [
    { function_id: "F2", component_id: "C1" },
    { function_id: "F1", component_id: "C2" },
  ]);
  const setShared = setMatrixCellLogicalElement("F2", "C2", "L1", base);
  assert.deepEqual(setShared.affectedCells, shared.selectAffectedCells);

  // Limpio: L1 sólo enlaza F1 y C1.
  assert.equal(inspectLogicalElementSharing("L1", "F1", "C1", base).mode, "clean");
  const cleared = clearMatrixCell("F1", "C1", "L1", base, "auto");
  assert.equal(cleared.changed, true);
  assert.equal(cleared.requiresChoice, false);
  assert.deepEqual(cleared.removed.map((a) => a.id), ["AA-001", "AA-002"]);
  assert.deepEqual(cleared.affectedCells, []);
  assert.deepEqual(
    resolveMatrixCell("F1", "C1", cleared.allocations, les).map((l) => l.id),
    ["L2"],
  );

  // shared_functions: L1 realiza F1 y F2 sólo en C1 → «auto» quita F1→L1, no L1→C1 (F2 sigue en C1).
  const sf = [...base, fl("AA-010", "F2", "L1")];
  assert.equal(inspectLogicalElementSharing("L1", "F1", "C1", sf).mode, "shared_functions");
  const sfClear = clearMatrixCell("F1", "C1", "L1", sf, "auto");
  assert.deepEqual(sfClear.removed.map((a) => a.id), ["AA-001"]);
  assert.deepEqual(resolveMatrixCell("F2", "C1", sfClear.allocations, les).map((l) => l.id), ["L1"]);

  // shared_components: L1 en C1 y C2 para F1 sola → «auto» quita L1→C1, no F1→L1 (sigue en C2).
  const sc = [...base, lp("AA-011", "L1", "C2")];
  assert.equal(inspectLogicalElementSharing("L1", "F1", "C1", sc).mode, "shared_components");
  const scClear = clearMatrixCell("F1", "C1", "L1", sc, "auto");
  assert.deepEqual(scClear.removed.map((a) => a.id), ["AA-002"]);
  assert.deepEqual(resolveMatrixCell("F1", "C2", scClear.allocations, les).map((l) => l.id), ["L1"]);

  // shared_both: «auto» se niega y no toca nada; la elección explícita dice qué celdas arrastra.
  const sb = [...base, fl("AA-010", "F2", "L1"), lp("AA-011", "L1", "C2")];
  const sbInfo = inspectLogicalElementSharing("L1", "F1", "C1", sb);
  assert.equal(sbInfo.mode, "shared_both");
  assert.deepEqual(sbInfo.unlinkFunctionCells, [{ function_id: "F1", component_id: "C2" }]);
  assert.deepEqual(sbInfo.unlinkComponentCells, [{ function_id: "F2", component_id: "C1" }]);
  const refused = clearMatrixCell("F1", "C1", "L1", sb, "auto");
  assert.equal(refused.changed, false);
  assert.equal(refused.requiresChoice, true);
  assert.deepEqual(refused.allocations, sb);
  const byFn = clearMatrixCell("F1", "C1", "L1", sb, "unlink_function");
  assert.deepEqual(byFn.removed.map((a) => a.id), ["AA-001"]);
  assert.deepEqual(byFn.affectedCells, sbInfo.unlinkFunctionCells);
  const byComp = clearMatrixCell("F1", "C1", "L1", sb, "unlink_component");
  assert.deepEqual(byComp.removed.map((a) => a.id), ["AA-002"]);
  assert.deepEqual(byComp.affectedCells, sbInfo.unlinkComponentCells);
  // Una celda que L no realiza no cambia.
  assert.equal(clearMatrixCell("F9", "C9", "L1", sb, "auto").changed, false);
  // Duplicados guardados del mismo par se quitan todos.
  const dup = [...base, fl("AA-020", "F1", "L1")];
  assert.deepEqual(clearMatrixCell("F1", "C1", "L1", dup, "unlink_function").removed.map((a) => a.id), ["AA-001", "AA-020"]);
}

// Cobertura G2 en el cliente (D-431..D-433) con los mismos valores que el servidor.
{
  const solo = computeClientArchCoverage(
    conCompresor(fl("AA-1", "FUN-R", "LOG-C"), fl("AA-2", "FUN-E", "LOG-C"), lp("AA-3", "LOG-C", "compresor")),
  );
  // D-432: asignar sólo al conjunto no cubre rotor ni estator.
  assert.deepEqual(
    solo.funciones_sin_asignar.map((f) => f.id),
    ["FUN-R", "FUN-E"],
  );
  assert.deepEqual(
    solo.componentes_sin_funcion.map((c) => c.id),
    ["rotor", "estator"],
  );
  assert.ok(!solo.covered_assembly_ids.includes("compresor"));
  assert.ok(!solo.covered_function_ids.includes("FUN-CA"));

  const full = computeClientArchCoverage(conCompresor(...COMPRESOR_COMPLETO));
  assert.deepEqual(full.covered_function_ids, ["FUN-CA", "FUN-R", "FUN-E", "FUN-B"]);
  assert.deepEqual(full.covered_component_ids, ["comp_b", "rotor", "estator"]);
  assert.ok(full.covered_assembly_ids.includes("compresor"));
  assert.deepEqual(full.summary, {
    ok: true,
    n_funciones_hoja: 3,
    n_funciones_cubiertas: 3,
    n_componentes_hoja: 3,
    n_componentes_cubiertos: 3,
    funciones_sin_asignar: [],
    componentes_sin_funcion: [],
  });

  // D-431: una hoja sin cubrir deja al padre sin cubrir y se nombra.
  const half = computeClientArchCoverage(conCompresor(...COMPRESOR_COMPLETO.slice(0, 2)));
  assert.deepEqual(half.funciones_sin_asignar, [{ id: "FUN-E", nombre: "difundir el aire en el estator" }]);
  assert.deepEqual(half.componentes_sin_funcion, [{ id: "estator", nombre: "Estator" }]);
  assert.ok(!half.covered_function_ids.includes("FUN-CA"));

  // A1: el elemento lógico debe ser el mismo en los dos saltos.
  const a1 = conCompresor(fl("AA-1", "FUN-R", "LOG-C"), lp("AA-2", "LOG-R", "rotor"));
  assert.ok(computeClientArchCoverage(a1).funciones_sin_asignar.some((f) => f.id === "FUN-R"));

  // Padre con hijos retirados es hoja.
  const ret = conCompresor();
  for (const f of (ret.functions ?? []).slice(1, 3)) f.estado = "retirado";
  const retCov = computeClientArchCoverage(ret);
  assert.ok(retCov.funciones_sin_asignar.some((f) => f.id === "FUN-CA"));
  assert.ok(!retCov.funciones_sin_asignar.some((f) => f.id === "FUN-R"));

  // D-433: 2.0 con componentes y sin funciones bloquea cada hoja física.
  const empty = conCompresor();
  empty.functions = [];
  empty.allocations_arch = [];
  assert.deepEqual(
    computeClientArchCoverage(empty).componentes_sin_funcion.map((c) => c.id),
    ["comp_b", "rotor", "estator"],
  );

  // 1.x: sin arquitectura no hay cobertura (como `coverage_summary` → None).
  const v11 = computeClientArchCoverage({ ...conCompresor(), sys_schema_version: "1.1" });
  assert.equal(v11.summary, null);
  assert.deepEqual(v11.chains, []);
}

// Trazado requisito → función padre → hojas → componentes (D-434).
{
  const spec = conCompresor(...COMPRESOR_COMPLETO);
  assert.deepEqual(traceRequirementToComponents(spec.requirements[0], spec), {
    requirement_id: "REQ-SYS-1",
    function_ids: ["FUN-CA"],
    leaf_function_ids: ["FUN-R", "FUN-E"],
    logical_element_ids: ["LOG-R", "LOG-E"],
    component_ids: ["rotor", "estator"],
  });
  // Ids repetidos o inexistentes: se conservan deduplicados y no aportan hojas.
  const t = traceRequirementToComponents({ id: "REQ-X", function_ids: ["FUN-B", "FUN-B", "NO-EXISTE"] }, spec);
  assert.deepEqual(t.function_ids, ["FUN-B", "NO-EXISTE"]);
  assert.deepEqual(t.component_ids, ["comp_b"]);
  // Ciclo de padres guardado: no recursa.
  const cyc = conCompresor(...COMPRESOR_COMPLETO);
  (cyc.functions ?? [])[0].parent_id = "FUN-R";
  assert.ok(Array.isArray(traceRequirementToComponents(cyc.requirements[0], cyc).component_ids));
  // Todos a la vez, con un solo índice: lo mismo que uno a uno.
  const all = traceAllRequirements(spec);
  assert.deepEqual([...all.keys()], ["REQ-SYS-1"]);
  assert.deepEqual(all.get("REQ-SYS-1"), traceRequirementToComponents(spec.requirements[0], spec));
  assert.equal(traceAllRequirements({ ...spec, sys_schema_version: "1.1" }).size, 0);
  // Sin recorte no hay claves de totales.
  assert.equal(all.get("REQ-SYS-1")?.truncada, undefined);
  const cov = computeClientArchCoverage(spec);
  assert.equal(cov.chains_total, cov.chains.length);
  assert.equal(cov.chains_truncated, false);
}

// BE-CR-01: dos elementos lógicos compartidos por 1999 funciones hoja y ~500 componentes hoja dan
// unos dos millones de cadenas; el cliente las cuenta sin materializarlas y recorta lo que enseña.
{
  const big = conCompresor();
  const template = big.product_tree.find((n) => n.id === "rotor") as ProductNodeJson;
  for (let i = big.product_tree.length; i < 500; i++) {
    big.product_tree.push({ ...template, id: `hoja_${i}`, nombre: `Hoja ${i}` });
  }
  const compIds = big.product_tree.filter((n) => n.component).map((n) => n.id);
  big.functions = [fun("FUN-RAIZ", "Raíz")];
  for (let i = 0; i < 1999; i++) big.functions.push(fun(`FUN-${i}`, `Función ${i}`, { parent_id: "FUN-RAIZ" }));
  big.logical_elements = [log("LOG-1", "Compartido 1"), log("LOG-2", "Compartido 2")];
  big.allocations_arch = [];
  for (const f of big.functions.slice(1)) {
    for (const l of ["LOG-1", "LOG-2"]) big.allocations_arch.push(fl(`AA-${big.allocations_arch.length}`, f.id, l));
  }
  for (const l of ["LOG-1", "LOG-2"]) {
    for (const c of compIds) big.allocations_arch.push(lp(`AA-${big.allocations_arch.length}`, l, c));
  }
  big.requirements = Array.from({ length: 2000 }, (_, i) => ({ id: `REQ-${i}`, texto: "t", function_ids: ["FUN-RAIZ"] }));

  const start = Date.now();
  const bigCov = computeClientArchCoverage(big);
  const traces = traceAllRequirements(big);
  const elapsed = Date.now() - start;
  assert.ok(elapsed < 5000, `cobertura y trazado de 2000 requisitos en ${elapsed} ms`);
  assert.equal(bigCov.chains.length, ARCH_MAX_CHAINS);
  assert.equal(bigCov.chains_total, 1999 * 2 * compIds.length);
  assert.equal(bigCov.chains_truncated, true);
  assert.deepEqual(bigCov.chains[0], { function_id: "FUN-0", logical_element_id: "LOG-1", component_id: compIds[0] });
  assert.equal(bigCov.summary?.ok, true);
  assert.equal(traces.size, 2000);
  const tr = traces.get("REQ-0") as ArchitectureRequirementTrace;
  assert.equal(tr.leaf_function_ids.length, ARCH_MAX_TRACE_IDS);
  assert.equal(tr.component_ids.length, ARCH_MAX_TRACE_IDS);
  assert.deepEqual(tr.logical_element_ids, ["LOG-1", "LOG-2"]);
  assert.equal(tr.truncada, true);
  assert.deepEqual([tr.n_leaf_function_ids, tr.n_logical_element_ids, tr.n_component_ids], [1999, 2, compIds.length]);
}

// causeTargets: las causas de G2 de la arquitectura abren la pestaña «Arquitectura».
{
  const ctxArch = {
    requirementIds: new Set(["REQ-SYS-1"]),
    vcrmRowIds: new Set<string>(),
    nodeIds: new Set(["rotor"]),
    stakeholderIds: new Set<string>(),
    functionIds: new Set(["FUN-R"]),
    logicalElementIds: new Set(["LOG-R"]),
  };
  const c = (campo: string, regla = "r") => causeTargets({ campo, regla, mensaje: "" }, ctxArch);
  assert.deepEqual(c("functions[FUN-R]", "funcion_sin_asignar"), { section: "architecture", functionId: "FUN-R" });
  assert.deepEqual(c("functions[FUN-9].parent_id", "parent_inexistente"), { section: "architecture" });
  assert.deepEqual(c("logical_elements[LOG-R].parent_id", "ciclo_jerarquia"), {
    section: "architecture",
    logicalElementId: "LOG-R",
  });
  assert.deepEqual(c("allocations_arch[AA-1]", "asignacion_duplicada"), { section: "architecture" });
  assert.deepEqual(c("product_tree[rotor]", "componente_sin_funcion"), { section: "architecture", nodeId: "rotor" });
  // Otra regla sobre el mismo nodo sigue yendo al árbol de producto.
  assert.deepEqual(c("product_tree[rotor]", "id_duplicado"), { nodeId: "rotor" });
  assert.equal(c("requirements[REQ-SYS-1].function_ids").requirementId, "REQ-SYS-1");
  // Sin conjuntos 2.0 en el contexto (1.1), una causa de arquitectura no tiene destino.
  assert.deepEqual(
    causeTargets(
      { campo: "functions[FUN-R]", regla: "funcion_sin_asignar", mensaje: "" },
      { requirementIds: new Set(), vcrmRowIds: new Set(), nodeIds: new Set() },
    ),
    {},
  );
  // Reglas nuevas con texto.
  for (const r of [
    "funcion_sin_asignar",
    "componente_sin_funcion",
    "ciclo_jerarquia",
    "parent_inexistente",
    "flujo_autorreferencia",
    "asignacion_tipo_invalido",
    "asignacion_duplicada",
  ]) {
    assert.equal(ruleCopyKey(r), `systems.rules.${r}`);
  }
}

// ── Fase 21, bordes vigilados (EDGE_ABSENT: sin 21-SPEC.md, supuesto explícito de SYS-50) ──

// Rama plegada anidada con flujos hacia funciones externas: el flujo sube al antepasado visible
// más cercano, y al expandir sólo esa rama el resto conserva su estado.
{
  const funcs: SystemFunctionJson[] = [
    fun("M", "motor"),
    fun("M1", "compresión", { parent_id: "M" }),
    fun("M11", "etapa 1", { parent_id: "M1", salidas: [{ nombre: "aire", function_id: "N1" }] }),
    fun("M12", "etapa 2", { parent_id: "M1", salidas: [{ nombre: "sangrado", function_id: "M2" }] }),
    fun("M2", "combustión", { parent_id: "M", salidas: [{ nombre: "gases", function_id: "N" }] }),
    fun("N", "tobera"),
    fun("N1", "convergente", { parent_id: "N" }),
  ];
  const edges = (exp: Set<string>) =>
    canonicalFunctionFlows(funcs, exp).flujos.map((f) => `${f.source_id}>${f.target_id}:${f.nombre}:${f.rolledUp}`);
  // Todo plegado: M → N agrega «aire» (M11 → N1) y «gases» (M2 → N); «sangrado» es interno de M.
  assert.deepEqual(edges(new Set()), ["M>N:aire:true", "M>N:gases:true"]);
  // M abierta, M1 plegada: «aire» sale de M1 hacia N (plegada), «sangrado» va de M1 a M2.
  assert.deepEqual(edges(new Set(["M"])), ["M1>N:aire:true", "M1>M2:sangrado:true", "M2>N:gases:false"]);
  // Todo abierto: nada agregado.
  assert.deepEqual(edges(new Set(["M", "M1", "N"])), [
    "M11>N1:aire:false",
    "M12>M2:sangrado:false",
    "M2>N:gases:false",
  ]);
  // Expandir N no toca el estado de M (sigue plegada): «aire» llega a N1 desde M.
  assert.deepEqual(edges(new Set(["N"])), ["M>N1:aire:true", "M>N:gases:true"]);
  // Un flujo directo y uno agregado con el mismo nombre en la misma arista: una sola, marcada como
  // agregada (no se ofrece borrar desde el diagrama un flujo que mezcla dos declaraciones).
  const mixed = [
    ...funcs,
    fun("Z", "z", {
      salidas: [
        { nombre: "aire", function_id: "N" },
        { nombre: "Aire", function_id: "N1" },
      ],
    }),
  ];
  const zFlows = (exp: Set<string>) => canonicalFunctionFlows(mixed, exp).flujos.filter((f) => f.source_id === "Z");
  assert.deepEqual(
    zFlows(new Set()).map((f) => [f.target_id, f.nombre, f.rolledUp]),
    [["N", "aire", true]],
  );
  assert.deepEqual(
    zFlows(new Set(["N"])).map((f) => [f.target_id, f.nombre, f.rolledUp]),
    [
      ["N", "aire", false],
      ["N1", "Aire", false],
    ],
  );
}

// Elemento lógico compartido en varias filas y columnas, también con un conjunto como destino
// (la matriz y `diff_matrix_cells` muestran asignaciones a conjuntos aunque G2 no las cuente).
{
  const allocs: ArchitectureAllocationJson[] = [
    fl("AA-001", "F1", "LS"),
    fl("AA-002", "F2", "LS"),
    fl("AA-003", "F3", "LS"),
    lp("AA-004", "LS", "C1"),
    lp("AA-005", "LS", "C2"),
    lp("AA-006", "LS", "conjunto"),
  ];
  const les = [log("LS", "compartido")];
  for (const f of ["F1", "F2", "F3"]) {
    for (const c of ["C1", "C2", "conjunto"]) {
      assert.deepEqual(resolveMatrixCell(f, c, allocs, les).map((l) => l.id), ["LS"]);
    }
  }
  const info = inspectLogicalElementSharing("LS", "F2", "C1", allocs);
  assert.equal(info.mode, "shared_both");
  assert.equal(info.realized, true);
  assert.deepEqual(info.functionIds, ["F1", "F2", "F3"]);
  assert.deepEqual(info.componentIds, ["C1", "C2", "conjunto"]);
  // Ya realizada: asignarla otra vez no cambia nada ni arrastra celdas.
  const noop = setMatrixCellLogicalElement("F2", "C1", "LS", allocs);
  assert.equal(noop.changed, false);
  assert.deepEqual(noop.affectedCells, []);
  // Desvincular F2 arrastra (F2, C2) y (F2, conjunto); desvincular C1 arrastra (F1, C1) y (F3, C1).
  assert.deepEqual(clearMatrixCell("F2", "C1", "LS", allocs, "unlink_function").affectedCells, [
    { function_id: "F2", component_id: "C2" },
    { function_id: "F2", component_id: "conjunto" },
  ]);
  assert.deepEqual(clearMatrixCell("F2", "C1", "LS", allocs, "unlink_component").affectedCells, [
    { function_id: "F1", component_id: "C1" },
    { function_id: "F3", component_id: "C1" },
  ]);
  // «auto» nunca decide aquí, y las otras celdas siguen intactas.
  const auto = clearMatrixCell("F2", "C1", "LS", allocs, "auto");
  assert.equal(auto.requiresChoice, true);
  assert.equal(auto.allocations.length, allocs.length);
  // Un id libre intermedio se reutiliza (`AA-NNN`), sin chocar con los existentes.
  const gap = allocs.filter((a) => a.id !== "AA-002");
  assert.deepEqual(
    setMatrixCellLogicalElement("F9", "C9", "LN", gap).added.map((a) => a.id),
    ["AA-002", "AA-007"],
  );
}

// Cobertura con datos sucios de un borrador: pares inválidos, elementos lógicos retirados o
// repetidos, asignaciones a nodos inexistentes y ciclos de padres no cubren ni cuelgan.
{
  const spec = conCompresor(...COMPRESOR_COMPLETO);
  spec.logical_elements = [log("LOG-R", "Álabes móviles", { estado: "retirado" }), ...(spec.logical_elements ?? [])];
  // LOG-R: la primera aparición vigente es la segunda declaración, así que el rotor sigue cubierto.
  assert.ok(computeClientArchCoverage(spec).covered_component_ids.includes("rotor"));
  // Retirado de verdad (sin otra declaración): el rotor y su función quedan sin cubrir.
  spec.logical_elements = (spec.logical_elements ?? []).filter((l) => l.estado !== undefined || l.id !== "LOG-R");
  const sinR = computeClientArchCoverage(spec);
  assert.ok(sinR.componentes_sin_funcion.some((c) => c.id === "rotor"));
  assert.ok(sinR.funciones_sin_asignar.some((f) => f.id === "FUN-R"));

  const dirty = conCompresor(
    // Par inválido función → nodo: no cubre (P2 lo marca `asignacion_tipo_invalido`).
    { id: "AA-X1", source_id: "FUN-R", source_kind: "function", target_id: "rotor", target_kind: "product_node" },
    fl("AA-X2", "FUN-E", "LOG-E"),
    lp("AA-X3", "LOG-E", "NO-EXISTE"),
  );
  const dc = computeClientArchCoverage(dirty);
  assert.deepEqual(
    dc.funciones_sin_asignar.map((f) => f.id),
    ["FUN-R", "FUN-E"],
  );
  assert.deepEqual(dc.chains.map((c) => c.function_id), ["FUN-B"]);
  assert.equal(dc.summary?.ok, false);
  assert.equal(dc.summary?.n_funciones_hoja, 3);
  assert.equal(dc.summary?.n_funciones_cubiertas, 1);

  // Ciclo de padres en funciones y en el árbol de producto: termina y no inventa cobertura.
  const cyc = conCompresor(...COMPRESOR_COMPLETO);
  (cyc.functions ?? [])[1].parent_id = "FUN-E";
  (cyc.functions ?? [])[2].parent_id = "FUN-R";
  cyc.product_tree = cyc.product_tree.map((n) => (n.id === "sub" ? { ...n, parent_id: "compresor" } : n));
  const cc = computeClientArchCoverage(cyc);
  assert.ok(Array.isArray(cc.covered_assembly_ids));
  assert.ok(Array.isArray(visibleFunctionsForTree(cyc.functions, new Set(["FUN-R", "FUN-E"]))));
}

// Valores crudos de la herencia de campaña como texto (nunca HTML).
{
  assert.equal(inheritanceValueText(null), "—");
  assert.equal(inheritanceValueText(undefined), "—");
  assert.equal(inheritanceValueText("8 kg/s"), "8 kg/s");
  assert.equal(inheritanceValueText(9), "9");
  assert.equal(inheritanceValueText(true), "true");
  assert.equal(inheritanceValueText({ a: 1 }), '{"a":1}');
}

// ── Fase 22: reglas, diagrama de bloques interno y catálogo de interfaces (D-455..D-458) ──

{
  const fase22 = [
    "puerto_sin_conectar",
    "flujo_incompatible",
    "flujo_sin_declarar",
    "interfaz_sin_puerto",
    "puerto_nodo_invalido",
    "direccion_puerto_incompatible",
    "puerto_entrada_compartido",
    "puerto_fisico_compartido",
    "externo_no_componente",
    "componente_doble_modelo",
    "nodo_externo_duplicado",
    "evidencia_sin_localizador",
    "ciclo_integracion",
    "hoja_externa_sin_firma",
  ];
  const all: readonly string[] = SYSTEM_RULES;
  for (const r of fase22) {
    assert.ok(all.includes(r), `falta la regla ${r}`);
    assert.equal(ruleCopyKey(r), `systems.rules.${r}`);
  }
}

// Árbol: sis → {pwr (conjunto: bat, reg), avi (conjunto: cpu), mot (hoja externa)}.
const IBD_SPEC: SystemSpecJson = {
  sys_schema_version: "2.0",
  product_tree: [
    { id: "sis", nombre: "Sistema", nivel: "sistema", parent_id: null },
    { id: "pwr", nombre: "Potencia", nivel: "subsistema", parent_id: "sis" },
    { id: "avi", nombre: "Aviónica", nivel: "subsistema", parent_id: "sis" },
    { id: "mot", nombre: "Motor", nivel: "componente", parent_id: "sis" },
    { id: "bat", nombre: "Batería", nivel: "componente", parent_id: "pwr" },
    { id: "reg", nombre: "Regulador", nivel: "componente", parent_id: "pwr" },
    { id: "cpu", nombre: "CPU", nivel: "componente", parent_id: "avi" },
  ],
  requirements: [],
  ports: [
    { id: "PRT-001", node_id: "bat", nombre: "out", direccion: "salida", flujo: "electrico" },
    { id: "PRT-002", node_id: "reg", nombre: "in", direccion: "entrada", flujo: "electrico" },
    { id: "PRT-003", node_id: "reg", nombre: "out", direccion: "salida", flujo: "electrico" },
    { id: "PRT-004", node_id: "cpu", nombre: "in", direccion: "entrada", flujo: "electrico" },
    { id: "PRT-005", node_id: "mot", nombre: "in", direccion: "entrada", flujo: "electrico" },
    { id: "PRT-006", node_id: "avi", nombre: "bus", direccion: "bidireccional", flujo: null },
  ],
  external_components: [{ id: "EC-001", node_id: "mot", kind: "cots", referencia: "M-100" }],
  interfaces: [
    // Interna a pwr: con pwr plegado no se dibuja y se cuenta.
    { id: "IF-1", from_node: "bat", to_node: "reg", from_port: "PRT-001", to_port: "PRT-002", flujo: "electrico", variables: [] },
    // De dentro de pwr a dentro de avi.
    { id: "IF-2", from_node: "reg", to_node: "cpu", from_port: "PRT-003", to_port: "PRT-004", flujo: "electrico", variables: [] },
    // De dentro de pwr a la hoja visible mot.
    { id: "IF-3", from_node: "reg", to_node: "mot", from_port: "PRT-003", to_port: "PRT-005", flujo: null, variables: [] },
  ],
};

// Hijos directos del alcance (D-456), con el alcance implícito de la raíz única.
{
  const g = resolveIbdGraph(IBD_SPEC, null, new Set());
  assert.equal(g.scopeId, "sis");
  assert.deepEqual(g.blocks.map((b) => b.id), ["pwr", "avi", "mot"]);
  const pwr = g.blocks[0];
  assert.equal(pwr.isAssembly, true);
  assert.equal(pwr.isExpanded, false);
  assert.equal(pwr.collapsedInternalLinksCount, 1, "IF-1 queda dentro de pwr plegado");
  const mot = g.blocks[2];
  assert.equal(mot.isExternal, true);
  assert.equal(mot.external?.id, "EC-001");
  assert.deepEqual(mot.visiblePorts.map((p) => p.id), ["PRT-005"]);
  assert.deepEqual(g.blocks[1].visiblePorts, [], "un conjunto plegado no muestra puertos (asas del borde)");
  // IF-1 omitida; IF-2 y IF-3 en orden de declaración.
  assert.deepEqual(g.edges.map((e) => e.id), ["IF-2", "IF-3"]);
  const e2 = g.edges[0];
  assert.equal(e2.source, "pwr");
  assert.equal(e2.sourceHandle, IBD_BOUNDARY_OUT);
  assert.equal(e2.internalFrom, true);
  assert.equal(e2.target, "avi");
  assert.equal(e2.targetHandle, IBD_BOUNDARY_IN);
  assert.equal(e2.internalTo, true);
  assert.equal(e2.realFromNode, "reg");
  assert.equal(e2.realFromPort, "PRT-003");
  assert.equal(e2.realToNode, "cpu");
  assert.equal(e2.realToPort, "PRT-004");
  // Un extremo plegado y el otro visible (D-457).
  const e3 = g.edges[1];
  assert.equal(e3.sourceHandle, IBD_BOUNDARY_OUT);
  assert.equal(e3.internalFrom, true);
  assert.equal(e3.target, "mot");
  assert.equal(e3.targetHandle, "PRT-005");
  assert.equal(e3.internalTo, false);
  assert.equal(e3.flujo, null, "un flujo nulo no se inventa");
  assert.deepEqual(g.outOfScopeInterfaceIds, []);
}

// Expandir pwr: la línea llega al puerto real y IF-1 se dibuja.
{
  const g = resolveIbdGraph(IBD_SPEC, "sis", new Set(["pwr"]));
  assert.deepEqual(g.blocks.map((b) => b.id), ["pwr", "bat", "reg", "avi", "mot"]);
  assert.equal(g.blocks[1].parentBlockId, "pwr");
  assert.equal(g.blocks[1].depth, 1);
  assert.equal(g.blocks[0].isExpanded, true);
  assert.equal(g.blocks[0].collapsedInternalLinksCount, 0);
  assert.deepEqual(g.edges.map((e) => e.id), ["IF-1", "IF-2", "IF-3"]);
  const e1 = g.edges[0];
  assert.equal(e1.source, "bat");
  assert.equal(e1.sourceHandle, "PRT-001");
  assert.equal(e1.target, "reg");
  assert.equal(e1.targetHandle, "PRT-002");
  const e2 = g.edges[1];
  assert.equal(e2.source, "reg");
  assert.equal(e2.sourceHandle, "PRT-003");
  assert.equal(e2.internalFrom, false);
  assert.equal(e2.target, "avi");
  assert.equal(e2.internalTo, true);
  // Expandir una hoja no hace nada.
  const h = resolveIbdGraph(IBD_SPEC, "sis", new Set(["mot"]));
  assert.equal(h.blocks.find((b) => b.id === "mot")?.isExpanded, false);
}

// Interfaz en un puerto propio de un conjunto: plegado va al asa del borde (sin marca de interno), expandido
// al puerto real.
{
  const spec: SystemSpecJson = {
    ...IBD_SPEC,
    interfaces: [{ id: "IF-4", from_node: "avi", to_node: "mot", from_port: "PRT-006", to_port: "PRT-005", variables: [] }],
  };
  const plegado = resolveIbdGraph(spec, null, new Set());
  assert.equal(plegado.edges[0].sourceHandle, IBD_BOUNDARY_OUT);
  assert.equal(plegado.edges[0].internalFrom, false);
  assert.equal(plegado.edges[0].realFromPort, "PRT-006");
  assert.equal(plegado.blocks.find((b) => b.id === "avi")?.collapsedInternalLinksCount, 0);
  const abierto = resolveIbdGraph(spec, null, new Set(["avi"]));
  assert.equal(abierto.edges[0].sourceHandle, "PRT-006");
  assert.deepEqual(abierto.blocks.find((b) => b.id === "avi")?.visiblePorts.map((p) => p.id), ["PRT-006"]);
}

// Alcance dentro de un conjunto: lo de fuera no se dibuja.
{
  const g = resolveIbdGraph(IBD_SPEC, "pwr", new Set());
  assert.deepEqual(g.blocks.map((b) => b.id), ["bat", "reg"]);
  assert.deepEqual(g.edges.map((e) => e.id), ["IF-1"]);
  assert.deepEqual(g.outOfScopeInterfaceIds, ["IF-2", "IF-3"]);
}

// Vacío y ciclos (T-22-25): termina sin lanzar.
{
  const vacio = resolveIbdGraph({ product_tree: [], requirements: [], interfaces: [] }, null, new Set());
  assert.deepEqual(vacio.blocks, []);
  assert.deepEqual(vacio.edges, []);
  const ciclo: SystemSpecJson = {
    product_tree: [
      { id: "a", nombre: "A", nivel: "subsistema", parent_id: "b" },
      { id: "b", nombre: "B", nivel: "subsistema", parent_id: "a" },
      { id: "c", nombre: "C", nivel: "componente", parent_id: "a" },
    ],
    requirements: [],
    interfaces: [{ id: "IF-X", from_node: "c", to_node: "b", variables: [] }],
  };
  const g = resolveIbdGraph(ciclo, null, new Set(["a", "b"]));
  assert.ok(Array.isArray(g.blocks));
  const g2 = resolveIbdGraph(ciclo, "a", new Set(["a", "b", "c"]));
  assert.ok(g2.blocks.length <= 3);
  assert.equal(new Set(g2.blocks.map((b) => b.id)).size, g2.blocks.length, "ningún bloque repetido");
}

function resRow(interfaz: string, variable: string, residual: number | null): ResidualRow {
  return {
    interfaz,
    variable,
    clave: `${interfaz}.${variable}`,
    valor_from: null,
    valor_to: null,
    fuente_to: null,
    unidad: null,
    tol: null,
    residual,
    estado: residual === null ? "sin_dato" : residual <= 1 ? "ok" : "fuera_de_tol",
  };
}

// pickMaxResidual (D-455): frontera, empate, precisión cruda y nulos.
{
  assert.deepEqual(pickMaxResidual([]), { highlight: null, others: [] });
  const a = resRow("IF", "a", 1.0);
  const b = resRow("IF", "b", 0.0);
  assert.equal(pickMaxResidual([b, a]).highlight, a);
  // Empate: gana la primera declarada.
  const t1 = resRow("IF", "t1", 0.7);
  const t2 = resRow("IF", "t2", 0.7);
  const tie = pickMaxResidual([t1, t2]);
  assert.equal(tie.highlight, t1);
  assert.deepEqual(tie.others, [t2]);
  // Precisión: 1,0004 sobre 1,0001 sin redondear antes.
  const p1 = resRow("IF", "p1", 1.0001);
  const p2 = resRow("IF", "p2", 1.0004);
  assert.equal(pickMaxResidual([p1, p2]).highlight, p2);
  // Un finito gana a un nulo y a un no finito, aunque vaya después.
  const n = resRow("IF", "n", null);
  const nan = resRow("IF", "nan", Number.NaN);
  const f = resRow("IF", "f", 0.2);
  const mix = pickMaxResidual([n, nan, f]);
  assert.equal(mix.highlight, f);
  assert.deepEqual(mix.others, [n, nan]);
  assert.equal(pickMaxResidual([n, nan]).highlight, null);
}

// catalogInterfaceResiduals (D-455, D-457, D-458).
{
  // Sin iteración cerrada: todo pendiente.
  const pend = catalogInterfaceResiduals(IBD_SPEC, null);
  assert.deepEqual(pend.map((r) => r.id), ["IF-1", "IF-2", "IF-3"]);
  for (const r of pend) {
    assert.equal(r.status, "pending_first_iteration");
    assert.equal(r.highlight, null);
    assert.deepEqual(r.others, []);
  }
  // Componente y puerto reales siempre.
  assert.equal(pend[1].from_node, "reg");
  assert.equal(pend[1].from_port, "PRT-003");
  assert.equal(pend[1].to_node, "cpu");
  assert.equal(pend[1].to_port, "PRT-004");
  assert.deepEqual(catalogInterfaceResiduals({ product_tree: [], requirements: [], interfaces: [] }, null), []);
  assert.deepEqual(catalogInterfaceResiduals({ product_tree: [], requirements: [], interfaces: [] }, []), []);

  const rows = catalogInterfaceResiduals(IBD_SPEC, [
    resRow("IF-1", "v", 1.0),
    resRow("IF-1", "w", 0.5),
    resRow("IF-2", "v", 1.0001),
    resRow("IF-9", "v", 5),
  ]);
  assert.equal(rows[0].status, "within_tolerance", "1,0 exacto está dentro");
  assert.equal(rows[0].highlight?.variable, "v");
  assert.deepEqual(rows[0].others.map((r) => r.variable), ["w"]);
  assert.equal(rows[1].status, "out_of_tolerance", "1,0001 está fuera");
  // IF-3 sin ninguna fila en una iteración cerrada: sin dato, nunca pendiente.
  assert.equal(rows[2].status, "no_data");
  assert.equal(rows[2].highlight, null);

  // Sólo filas con residual nulo: sin dato.
  const nulos = catalogInterfaceResiduals(IBD_SPEC, [resRow("IF-1", "v", null), resRow("IF-1", "w", null)]);
  assert.equal(nulos[0].status, "no_data");
  assert.equal(nulos[0].highlight, null);
  assert.equal(nulos[0].others.length, 2);
  // 0,0 dentro de tolerancia.
  assert.equal(catalogInterfaceResiduals(IBD_SPEC, [resRow("IF-3", "v", 0.0)])[2].status, "within_tolerance");
}

// ── 22-19 (FE-CR-02, D-464): bloques de revisión ilegibles de `system_propose_draft` ─────────
//
// Formas válidas calcadas de `_hitl_conexiones_summary`, `_hitl_hoja_externa_summary`
// (`backend/app/services/systems/agent_tools.py`) e `integration_plan.hitl_integration_summary`.
{
  const conexiones = {
    puertos_nuevos: [{ id: "P-1", node_id: "comp_a", nombre: "Salida", direccion: "salida", flujo: "material", unidad: "kg/s" }],
    interfaces: [{
      id: "IF-1", nombre: "", from_node: "comp_a", from_port: "P-1", from_port_nuevo: true,
      to_node: "comp_b", to_port: null, to_port_nuevo: false, sentido: "unidireccional", flujo: "material",
      variables: [{ nombre: "m", from_output: "m_out", to_input: "m_in" }],
    }],
  };
  const hojaExterna = {
    componentes: [{
      id: "EC-1", node_id: "comp_b", kind: "cots", referencia: "X-100", proveedor: "ACME",
      grupos: [{
        doc_ref: "sha-doc", etiqueta_documento: "ficha.pdf", donde_verificar: { pagina: 3 }, artefacto_cad: null,
        parametros: [{ nombre: "masa", valor: 1.2, unidad: "kg", donde_verificar: { tabla: 2 } }],
      }],
    }],
    aviso_firma: "Revisa cada valor en su documento antes de firmar.",
  };
  const integracion = {
    etapas: [[{ id: "S1", nombre: "Montar", etapa: 1, predecesor_ids: [] }], [{ id: "S2", nombre: "Probar", etapa: 2, predecesor_ids: ["S1"] }]],
    pasos_anadidos: [{ step_id: "S2", nombre: "Probar", etapa_antes: null, etapa_despues: 2 }],
    pasos_eliminados: [],
    predecesores_anadidos: [{ step_id: "S2", predecesor_id: "S1" }],
    predecesores_eliminados: [],
    cambios_etapa: [{ step_id: "S1", nombre: "Montar", etapa_antes: 2, etapa_despues: 1 }],
    diff_contra_propuesta_id: "prop-anterior",
  };
  const base = { kind: "system_propose_draft", proposal_id: "p1", name: "sis", sha256: "abc", sections: [] };

  // Sin ninguna de las tres claves: nada ilegible (el servidor omite el bloque que no tiene nada que enseñar).
  assert.deepEqual(unreadableDraftBlocks(base), []);
  assert.deepEqual(unreadableDraftBlocks({}), []);
  // Formas válidas, también con listas vacías y sin propuesta anterior.
  assert.deepEqual(unreadableDraftBlocks({ ...base, conexiones, hoja_externa: hojaExterna, integracion }), []);
  assert.deepEqual(unreadableDraftBlocks({ ...base, conexiones: { puertos_nuevos: [], interfaces: [] } }), []);
  assert.deepEqual(unreadableDraftBlocks({ ...base, integracion: { ...integracion, etapas: [], diff_contra_propuesta_id: null } }), []);
  {
    const sinPrevia: Record<string, unknown> = { ...integracion };
    delete sinPrevia.diff_contra_propuesta_id;
    assert.deepEqual(unreadableDraftBlocks({ ...base, integracion: sinPrevia }), []);
  }
  assert.deepEqual(unreadableDraftBlocks({ ...base, integracion: { etapas: [[]] } }), [], "listas de diff ausentes: válidas");
  assert.deepEqual(unreadableDraftBlocks({ ...base, hoja_externa: { componentes: [], aviso_firma: "" } }), []);
  assert.deepEqual(
    unreadableDraftBlocks({ ...base, hoja_externa: { ...hojaExterna, componentes: [{ ...hojaExterna.componentes[0], grupos: [] }] } }),
    [],
  );

  // conexiones malformado.
  for (const bad of [
    null,
    "conexiones",
    [],
    { puertos_nuevos: [] },
    { interfaces: [] },
    { puertos_nuevos: [], interfaces: ["IF-1"] },
    { puertos_nuevos: [null], interfaces: [] },
    { puertos_nuevos: {}, interfaces: [] },
  ]) {
    assert.deepEqual(unreadableDraftBlocks({ ...base, conexiones: bad }), ["conexiones"], JSON.stringify(bad));
  }

  // hoja_externa malformado.
  const comp = hojaExterna.componentes[0];
  const grupo = comp.grupos[0];
  for (const bad of [
    null,
    "hoja",
    { aviso_firma: hojaExterna.aviso_firma },
    { componentes: {}, aviso_firma: hojaExterna.aviso_firma },
    { componentes: ["EC-1"], aviso_firma: hojaExterna.aviso_firma },
    { componentes: [{ ...comp, grupos: null }], aviso_firma: hojaExterna.aviso_firma },
    { componentes: [{ ...comp, grupos: [7] }], aviso_firma: hojaExterna.aviso_firma },
    { componentes: [{ ...comp, grupos: [{ ...grupo, parametros: "masa" }] }], aviso_firma: hojaExterna.aviso_firma },
    { componentes: [{ ...comp, grupos: [{ ...grupo, parametros: [null] }] }], aviso_firma: hojaExterna.aviso_firma },
    { componentes: hojaExterna.componentes },
    { componentes: hojaExterna.componentes, aviso_firma: null },
    { componentes: hojaExterna.componentes, aviso_firma: 3 },
    // GFE-WR-01: un `artefacto_cad` que no es `null` ni un objeto desaparecería en silencio.
    { componentes: [{ ...comp, grupos: [{ ...grupo, artefacto_cad: "cad.step" }] }], aviso_firma: hojaExterna.aviso_firma },
    { componentes: [{ ...comp, grupos: [{ ...grupo, artefacto_cad: 7 }] }], aviso_firma: hojaExterna.aviso_firma },
    { componentes: [{ ...comp, grupos: [{ ...grupo, artefacto_cad: [] }] }], aviso_firma: hojaExterna.aviso_firma },
    { componentes: [{ ...comp, grupos: [{ ...grupo, artefacto_cad: false }] }], aviso_firma: hojaExterna.aviso_firma },
  ]) {
    assert.deepEqual(unreadableDraftBlocks({ ...base, hoja_externa: bad }), ["hoja_externa"], JSON.stringify(bad));
  }
  // GFE-WR-01: `artefacto_cad` ausente, `null` o un objeto sigue siendo legible.
  {
    const sinCad: Record<string, unknown> = { ...grupo };
    delete sinCad.artefacto_cad;
    const cad = { nombre: "brida", source_invocation_id: "inv-1", artifact_sha256: "f".repeat(64) };
    for (const g of [sinCad, { ...grupo, artefacto_cad: null }, { ...grupo, artefacto_cad: cad }]) {
      const hoja = { componentes: [{ ...comp, grupos: [g] }], aviso_firma: hojaExterna.aviso_firma };
      assert.deepEqual(unreadableDraftBlocks({ ...base, hoja_externa: hoja }), [], JSON.stringify(g));
    }
  }

  // integracion malformado.
  const integracionSinEtapas: Record<string, unknown> = { ...integracion };
  delete integracionSinEtapas.etapas;
  for (const bad of [
    null,
    "integracion",
    [],
    integracionSinEtapas,
    { ...integracion, etapas: {} },
    { ...integracion, etapas: [{ id: "S1" }] },
    { ...integracion, etapas: [["S1"]] },
    { ...integracion, etapas: [[null]] },
    { ...integracion, pasos_anadidos: null },
    { ...integracion, pasos_eliminados: ["S9"] },
    { ...integracion, predecesores_anadidos: {} },
    { ...integracion, predecesores_eliminados: [1] },
    { ...integracion, cambios_etapa: "S1" },
    // D-550: un cambio de evidencia que no se pudiera leer no puede pasar sin verse.
    { ...integracion, evidencia_cambiada: null },
    { ...integracion, evidencia_cambiada: ["S1"] },
    { ...integracion, evidencia_cambiada: [{ step_id: "S1", nombre: "", antes: null, despues: "x" }] },
    { ...integracion, evidencia_cambiada: [{ nombre: "", antes: "", despues: "x" }] },
    { ...integracion, etapas: [[{ id: "S1", evidencia_esperada: 3 }]] },
    { ...integracion, diff_contra_propuesta_id: 12 },
    { ...integracion, diff_contra_propuesta_id: {} },
  ]) {
    assert.deepEqual(unreadableDraftBlocks({ ...base, integracion: bad }), ["integracion"], JSON.stringify(bad));
  }

  const conEvidencia = {
    ...integracion,
    etapas: [[{ id: "S1", nombre: "Montar", evidencia_esperada: "Foto" }, { id: "S2", nombre: "Probar" }]],
    evidencia_cambiada: [{ step_id: "S1", nombre: "Montar", antes: "", despues: "Foto" }],
  };
  assert.deepEqual(unreadableDraftBlocks({ ...base, integracion: conEvidencia }), []);

  // Varios bloques ilegibles: todos, en orden fijo conexiones, hoja_externa, integracion.
  assert.deepEqual(
    unreadableDraftBlocks({ ...base, integracion: { etapas: "x" }, hoja_externa: null, conexiones: 1 }),
    ["conexiones", "hoja_externa", "integracion"],
  );
  assert.deepEqual(unreadableDraftBlocks({ ...base, conexiones, integracion: null, hoja_externa: { componentes: 1 } }), [
    "hoja_externa",
    "integracion",
  ]);
}

// ── Fase 23: reglas, máquina de estados, tono multipunto y tarjeta HITL multipunto ──────────

{
  const fase23 = [
    "modo_inalcanzable",
    "transicion_sin_disparador",
    "modo_sin_requisitos",
    "funcion_activa_sin_componente",
    "modo_inicial_faltante",
    "modo_inicial_duplicado",
    "escenario_tramo_sin_camino",
    "funcion_modo_fuera_de_padre",
    "requisito_modo_sin_funcion",
    "modo_sin_evidencia",
    "cobertura_parcial",
    "sin_modos_cuantitativos",
    // Fase 27: por qué una MoE se queda sin punto, y el aviso que lo adelanta.
    "moes_sin_modo_unico",
    "escenario_de_otro_modo",
    "varios_modos_obligatorios",
    "punto_no_valido",
  ];
  const all: readonly string[] = SYSTEM_RULES;
  for (const r of fase23) {
    assert.ok(all.includes(r), `falta la regla ${r}`);
    assert.equal(ruleCopyKey(r), `systems.rules.${r}`);
  }
  assert.equal(new Set(SYSTEM_RULES).size, SYSTEM_RULES.length, "sin reglas repetidas tras la fase 23");
  // Las secciones de las fases 24–26 siguen avisando como inactivas.
  assert.ok(all.includes("seccion_fase_inactiva"));
}

{
  // Lineal con ciclo: INI → NOM → ESP → NOM (vuelta), y un bucle en ESP.
  const modes = [
    { id: "M-NOM" },
    { id: "M-INI", inicial: true },
    { id: "M-ESP" },
    { id: "M-NOM" }, // repetido: manda la primera aparición
  ];
  const transitions = [
    { id: "T1", from_mode: "M-INI", to_mode: "M-NOM" },
    { id: "T2", from_mode: "M-NOM", to_mode: "M-ESP" },
    { id: "T3", from_mode: "M-ESP", to_mode: "M-NOM" },
    { id: "T4", from_mode: "M-ESP", to_mode: "M-ESP" },
    { id: "T5", from_mode: "M-ESP", to_mode: "M-ROTO" }, // extremo desconocido: no se dibuja
  ];
  const a = layoutStateMachine(modes, transitions);
  const b = layoutStateMachine(modes, transitions);
  assert.deepEqual(a, b, "determinista");
  const at = (id: string) => a.nodes.find((n) => n.id === id)!;
  assert.equal(a.nodes.length, 3);
  assert.deepEqual([at("M-INI").layer, at("M-NOM").layer, at("M-ESP").layer], [0, 1, 2]);
  assert.equal(at("M-INI").inicial, true);
  assert.deepEqual({ x: at("M-INI").x, y: at("M-INI").y }, { x: 40, y: 40 });
  assert.deepEqual({ x: at("M-ESP").x, y: at("M-ESP").y }, { x: 40 + 2 * 220, y: 40 });
  assert.deepEqual(a.edges.map((e) => e.id), ["T1", "T2", "T3", "T4"]);
  const edge = (id: string) => a.edges.find((e) => e.id === id)!;
  assert.equal(edge("T3").back, true);
  assert.equal(edge("T3").self, false);
  assert.equal(edge("T4").self, true);
  assert.equal(edge("T4").back, false);
  assert.equal(edge("T1").back, false);
  assert.equal(a.width, 40 * 2 + 2 * 220);
  assert.equal(a.height, 40 * 2);

  // Desconectado e inalcanzable: sin iniciales arranca en el primero declarado; lo que falta va a la derecha.
  const d = layoutStateMachine(
    [{ id: "A" }, { id: "B" }, { id: "C" }, { id: "D" }],
    [
      { from_mode: "A", to_mode: "B" },
      { from_mode: "A", to_mode: "D" },
      { from_mode: "C", to_mode: "A" },
    ],
    { colGap: 100, rowGap: 50, margin: 10 },
  );
  const dl = (id: string) => d.nodes.find((n) => n.id === id)!;
  assert.deepEqual([dl("A").layer, dl("B").layer, dl("D").layer, dl("C").layer], [0, 1, 1, 2]);
  assert.deepEqual([dl("B").index, dl("D").index], [0, 1]);
  assert.deepEqual({ x: dl("D").x, y: dl("D").y }, { x: 110, y: 60 });
  assert.equal(d.edges.find((e) => e.from === "C")!.back, true, "C → A vuelve a una columna anterior");
  assert.deepEqual(layoutStateMachine([], []), { nodes: [], edges: [], width: 0, height: 0 });
  // Un anillo grande no se cuelga y cada modo sale una vez.
  const ring = Array.from({ length: 200 }, (_, i) => ({ id: `M${i}` }));
  const ringT = ring.map((m, i) => ({ from_mode: m.id, to_mode: ring[(i + 1) % ring.length].id }));
  const big = layoutStateMachine(ring, ringT);
  assert.equal(big.nodes.length, 200);
  assert.equal(new Set(big.nodes.map((n) => n.id)).size, 200);
  assert.equal(big.edges.filter((e) => e.back).length, 1);
}

{
  // D-475: un incumplimiento manda aunque haya cobertura parcial; D-476: falta evidencia → no evaluable.
  assert.equal(multipointVerdictTone("no_cumple", false), "error");
  assert.equal(multipointVerdictTone("no_cumple", true), "error");
  assert.equal(multipointVerdictTone("no_evaluable", true), "warning");
  assert.equal(multipointVerdictTone("no_evaluable", false), "warning");
  assert.equal(multipointVerdictTone("cumple", false), "success");
  assert.equal(multipointVerdictTone("cumple", true), "warning", "nunca verde con cobertura parcial");
  assert.equal(multipointVerdictTone(null, null), "neutral");
  assert.equal(multipointVerdictTone("otro", undefined), "neutral");
}

{
  const modo = (over: Record<string, unknown> = {}) => ({
    mode_id: "M-NOM",
    nombre: "Nominal",
    accion: "ejecutar",
    coste_estimado: 12,
    origen: null,
    veredicto_heredado: null,
    requisitos_incumplidos: [],
    intento_anterior: null,
    historial_intentos: [],
    ...over,
  });
  const valid = {
    kind: "system_multipoint_campaign_run",
    ref: "motor@1.2.0",
    plan_hash: "a".repeat(64),
    request_sha256: "b".repeat(64),
    resumen: {
      modos: [
        modo(),
        modo({
          mode_id: "M-ARR",
          accion: "heredar",
          coste_estimado: 0,
          origen: { multipoint_id: "mpc-0123456789ab", baseline: { name: "motor", version: "1.1.0" }, bundle_sha256: "c".repeat(64), mode_id: "M-ARR" },
          veredicto_heredado: "no_cumple",
          requisitos_incumplidos: ["REQ-T"],
        }),
        modo({
          mode_id: "M-ESP",
          accion: "reintentar",
          intento_anterior: { multipoint_id: "mpc-0123456789ab", baseline: { name: "motor", version: "1.1.0" }, estado: "interrumpida", causa: "sandbox caído" },
        }),
      ],
      coste_total: 24,
      deriva_aceptada: ["comp_a"],
      avisos: ["aviso", { regla: "x", mensaje: "y" }],
    },
  };
  assert.equal(unreadableMultipointHitl(valid), null);
  const without = (k: string) => Object.fromEntries(Object.entries(valid).filter(([key]) => key !== k));
  const withResumen = (over: Record<string, unknown>) => ({ ...valid, resumen: { ...valid.resumen, ...over } });
  const withMode = (over: Record<string, unknown>) => withResumen({ modos: [modo(over)] });
  const cases: [unknown, string][] = [
    [null, "payload"],
    [[], "payload"],
    [{ ...valid, kind: "system_campaign_run" }, "kind"],
    [{ ...valid, ref: "" }, "ref"],
    [without("plan_hash"), "plan_hash"],
    [{ ...valid, plan_hash: "  " }, "plan_hash"],
    [without("request_sha256"), "request_sha256"],
    [without("resumen"), "resumen"],
    // `modos` en la raíz, sin anidar: ilegible.
    [{ ...without("resumen"), modos: valid.resumen.modos, coste_total: 24 }, "resumen"],
    [{ ...valid, resumen: [] }, "resumen"],
    [withResumen({ modos: [] }), "resumen.modos"],
    [withResumen({ modos: "M-NOM" }), "resumen.modos"],
    [withResumen({ modos: [null] }), "resumen.modos[0]"],
    [withMode({ mode_id: "" }), "resumen.modos[0].mode_id"],
    [withMode({ accion: "saltar" }), "resumen.modos[0].accion"],
    [withMode({ accion: undefined }), "resumen.modos[0].accion"],
    [withMode({ coste_estimado: -1 }), "resumen.modos[0].coste_estimado"],
    [withMode({ coste_estimado: Number.NaN }), "resumen.modos[0].coste_estimado"],
    [withMode({ coste_estimado: "3" }), "resumen.modos[0].coste_estimado"],
    [withMode({ accion: "heredar", origen: null }), "resumen.modos[0].origen"],
    [withMode({ origen: "mpc-1" }), "resumen.modos[0].origen"],
    [withMode({ intento_anterior: "cayó" }), "resumen.modos[0].intento_anterior"],
    [withMode({ historial_intentos: [1] }), "resumen.modos[0].historial_intentos"],
    [withMode({ requisitos_incumplidos: [1] }), "resumen.modos[0].requisitos_incumplidos"],
    [withResumen({ coste_total: Number.POSITIVE_INFINITY }), "resumen.coste_total"],
    [withResumen({ coste_total: Number.NaN }), "resumen.coste_total"],
    [withResumen({ coste_total: -5 }), "resumen.coste_total"],
    [withResumen({ coste_total: undefined }), "resumen.coste_total"],
    [withResumen({ deriva_aceptada: "comp_a" }), "resumen.deriva_aceptada"],
    [withResumen({ avisos: null }), "resumen.avisos"],
    [withResumen({ avisos: [3] }), "resumen.avisos"],
  ];
  for (const [bad, why] of cases) assert.equal(unreadableMultipointHitl(bad), why, JSON.stringify(bad));
  // Un modo de coste cero y sin listas opcionales sigue siendo legible.
  assert.equal(unreadableMultipointHitl(withResumen({ modos: [{ mode_id: "M", accion: "ejecutar", coste_estimado: 0 }], coste_total: 0 })), null);
}

// ── 23-14 (FE-CR-01): riskModeChange, un solo predicado para el cuerpo y la puerta de la tarjeta de riesgo ──
{
  const puntuar = (extra: Record<string, unknown>, riesgo?: Record<string, unknown>) => ({
    kind: "system_risk_propose",
    accion: "puntuar",
    riesgo: { id: "RSK-900", ...(riesgo ?? {}) },
    ...extra,
  });
  // Sin objeto o sin la clave mode_ids: no hay cambio de modos que pintar.
  assert.deepEqual(riskModeChange(null), { kind: "absent" });
  assert.deepEqual(riskModeChange("x"), { kind: "absent" });
  assert.deepEqual(riskModeChange(puntuar({})), { kind: "absent" });
  // mode_ids que no es una lista de textos no en blanco: ilegible.
  for (const bad of ["CRU", null, 3, ["CRU", ""], ["  "], ["CRU", 3]]) {
    assert.deepEqual(riskModeChange(puntuar({ mode_ids: bad })), { kind: "unreadable" }, JSON.stringify(bad));
  }
  // [] en un puntuar sin los modos vigentes: ensancha (no se sabe si ya estaba en todos).
  assert.deepEqual(riskModeChange(puntuar({ mode_ids: [] })), { kind: "set", after: [], before: null, widened: true });
  // [] en un crear: no hay restricción que retirar.
  assert.deepEqual(
    riskModeChange({ kind: "system_risk_propose", accion: "crear", riesgo: { id: "RSK-900" }, mode_ids: [] }),
    { kind: "set", after: [], before: null, widened: false },
  );
  // [] con los modos vigentes ["CRU"]: antes → después y ensancha; con [] ya estaba en todos.
  assert.deepEqual(riskModeChange(puntuar({ mode_ids: [] }, { mode_ids_actual: ["CRU"] })), {
    kind: "set", after: [], before: ["CRU"], widened: true,
  });
  assert.deepEqual(riskModeChange(puntuar({ mode_ids: [] }, { mode_ids_actual: [] })), {
    kind: "set", after: [], before: [], widened: false,
  });
  // Cambio de un modo a otro: no ensancha.
  assert.deepEqual(riskModeChange(puntuar({ mode_ids: ["CRU"] }, { mode_ids_actual: ["DES"] })), {
    kind: "set", after: ["CRU"], before: ["DES"], widened: false,
  });
  // mode_ids_actual presente y mal formado: ilegible.
  for (const bad of ["CRU", null, [3], [""], ["DES", " "]]) {
    assert.deepEqual(riskModeChange(puntuar({ mode_ids: ["CRU"] }, { mode_ids_actual: bad })), { kind: "unreadable" }, JSON.stringify(bad));
  }
  // Devuelve copias, no las listas del payload.
  const after = ["CRU"];
  const before = ["DES"];
  const r = riskModeChange(puntuar({ mode_ids: after }, { mode_ids_actual: before }));
  assert.ok(r.kind === "set" && r.after !== after && r.before !== before);
}

// ── Fase 24: traza, impacto e intercambio (SYS-60..SYS-62, D-482..D-497) ──────────────────────

// Códigos de regla que la fase puede enseñar: todos con texto en `systems.rules` (24-01..24-08).
{
  const fase24 = [
    // Relaciones (24-01) y el aviso G1 de enlaces a retirados (ya existía desde la fase 17).
    "relacion_extremo_inexistente",
    "relacion_extremo_ambiguo",
    "relacion_seccion_invalida",
    "relacion_autorreferencia",
    "relacion_duplicada",
    "relacion_inusual",
    "relacion_redundante",
    "ciclo_relaciones",
    "traza_enlace_a_retirado",
    // Contratos de hooks (24-02, 24-03).
    "hook_sin_contrato",
    "hook_contrato_incompleto",
    "hook_contrato_duplicado",
    "hook_senal_inexistente",
    "hook_contrato_sin_codigo",
    "hook_senal_probable_no_declarada",
    "hook_senal_sin_uso",
    "hook_senal_unidad_incompatible",
    // Auditoría de la traza (24-04).
    "auditoria_elemento_huerfano",
    "auditoria_cadena_incompleta",
    "auditoria_cobertura_insuficiente",
    "auditoria_ciclo_justificado",
    "auditoria_relacion_fuera_de_matriz",
    // Búsqueda del elemento en traza e impacto (24-04, 24-05) y notas de la vista.
    "elemento_inexistente",
    "elemento_ambiguo",
    "elemento_requerido",
    "elemento_invalido",
    "seccion_invalida",
    "evidencia_no_disponible",
    // Importación ReqIF (24-06, 24-07).
    "reqif_anidamiento",
    "reqif_borrador_invalido",
    "reqif_codificacion",
    "reqif_copia_inexistente",
    "reqif_decision_invalida",
    "reqif_decision_pendiente",
    "reqif_demasiado_grande",
    "reqif_demasiados_requisitos",
    "reqif_dtd_no_permitido",
    "reqif_profundidad",
    "reqif_propuesta_obsoleta",
    "reqif_sin_requisitos",
    "reqif_texto_demasiado_largo",
    "reqif_xml_invalido",
    "reqif_zip_cifrado",
    "reqif_zip_invalido",
    "reqif_zip_miembros",
    "reqif_zip_ratio",
    "reqif_zip_ruta",
    "reqif_zip_tamano",
    "campo_no_permitido",
    // Reglas anteriores que devuelven las rutas de la fase (borrador, registro, ruta, tope del fichero).
    "baseline_inexistente",
    "borrador_inexistente",
    "borrador_ilegible",
    "borrador_conflicto",
    "registro_alterado",
    "path_component",
    "evidencia_demasiado_grande",
    "sin_autor",
    // Exportación SysML v2 (24-08).
    "sysml_requiere_2_0",
    "baseline_sin_fecha",
  ];
  const known = new Set<string>(SYSTEM_RULES);
  for (const code of fase24) {
    assert.ok(known.has(code), `falta ${code} en SYSTEM_RULES`);
    assert.equal(ruleCopyKey(code), `systems.rules.${code}`);
  }
  // Sin códigos repetidos en la tabla (un repetido rompería las dos tablas de textos).
  assert.equal(new Set(SYSTEM_RULES).size, SYSTEM_RULES.length);
}

// Vocabularios cerrados: el orden es contrato (TipoRelacion de qse_core, ETIQUETAS de impact, SEVERIDADES).
{
  assert.deepEqual([...RELATION_TYPES], ["deriva", "refina", "satisface", "verifica", "valida", "asigna", "traza"]);
  assert.deepEqual([...IMPACT_LABELS], ["directo", "indirecto", "potencial"]);
  assert.deepEqual([...AUDIT_SEVERITIES], ["bloquea", "aviso", "info"]);
}

// traceKey / relationKey: estables y sin confundir secciones ni ids con separadores.
{
  assert.equal(traceKey("requirements", "REQ-1"), traceKey("requirements", "REQ-1"));
  assert.notEqual(traceKey("requirements", "X"), traceKey("functions", "X"));
  // Un id de pseudosección lleva ':' y '.': la clave no puede colisionar con otra partición.
  assert.notEqual(traceKey("salida", "a:b.c"), traceKey("salida:a", "b.c"));
  const rel = {
    tipo: "satisface" as const,
    source: { seccion: "functions", id: "F-1" },
    target: { seccion: "requirements", id: "REQ-1" },
  };
  assert.equal(relationKey(rel), relationKey({ ...rel }));
  assert.notEqual(relationKey(rel), relationKey({ ...rel, tipo: "verifica" }));
  assert.notEqual(relationKey(rel), relationKey({ ...rel, source: rel.target, target: rel.source }));
  assert.notEqual(
    relationKey(rel),
    relationKey({ ...rel, source: { seccion: "product_tree", id: "F-1" } }),
  );
}

// ── Fase 24, capa pura: fixtures de traza ──
const rel24 = (
  tipo: TraceRelation["tipo"],
  source: [string, string],
  target: [string, string],
  extra: Partial<TraceRelation> = {},
): TraceRelation => ({
  id: null,
  tipo,
  source: { seccion: source[0], id: source[1] },
  target: { seccion: target[0], id: target[1] },
  origen: "implicita",
  procedencia: [{ campo: "x" }],
  rationale: null,
  inusual: null,
  ...extra,
});
const entry24 = (seccion: string, id: string, arista: number, directo = true, cuenta = true) => ({
  seccion,
  id,
  origen: "implicita" as const,
  relacion_id: null,
  campo: "x",
  arista,
  directo,
  cuenta,
});
const trace24: TraceView = {
  nodos: [
    { seccion: "needs", id: "N-1", nombre: "Necesidad", estado: null, retirado: false },
    { seccion: "requirements", id: "R-1", nombre: "R1", estado: "acordado", retirado: false },
    { seccion: "requirements", id: "R-2", nombre: "R2", estado: "propuesto", retirado: false },
    { seccion: "functions", id: "F-1", nombre: "F1", estado: null, retirado: false },
    { seccion: "verifications", id: "V-1", nombre: "V1", estado: null, retirado: false },
    { seccion: "validations", id: "VAL-1", nombre: "VAL1", estado: null, retirado: false },
  ],
  relaciones: [
    rel24("deriva", ["requirements", "R-1"], ["needs", "N-1"]),
    rel24("satisface", ["functions", "F-1"], ["requirements", "R-1"]),
    rel24("verifica", ["verifications", "V-1"], ["requirements", "R-1"]),
    rel24("valida", ["validations", "VAL-1"], ["needs", "N-1"]),
    rel24("deriva", ["requirements", "R-2"], ["requirements", "R-1"], { id: "REL-1", origen: "explicita", procedencia: [{ relacion: "REL-1" }] }),
  ],
  matriz: {
    filas: [
      {
        id: "R-1",
        texto: "R1",
        estado: "acordado",
        celdas: {
          origen: [entry24("needs", "N-1", 0)],
          satisface: [entry24("functions", "F-1", 1)],
          verifica: [entry24("verifications", "V-1", 2)],
          valida: [entry24("validations", "VAL-1", 3)],
        },
        huecos: [],
      },
      {
        id: "R-2",
        texto: "R2",
        estado: "propuesto",
        // Índice 99: arista recortada por el servidor; nunca se resuelve contra la lista devuelta.
        celdas: { origen: [entry24("needs", "N-1", 0, false)], satisface: [entry24("functions", "F-9", 99)], verifica: [], valida: [] },
        huecos: ["sin_verifica", "sin_valida"],
      },
    ],
    totales: {
      requisitos: 2,
      cubiertos: { origen: 2, satisface: 2, verifica: 1, valida: 1 },
      huecos: { sin_origen: 0, sin_satisface: 0, sin_verifica: 1, sin_valida: 1 },
      completos: 1,
    },
  },
  cobertura: {
    requisitos: 2,
    columnas: {
      origen: { cubiertos: 2, pct: 100 },
      satisface: { cubiertos: 2, pct: 100 },
      verifica: { cubiertos: 1, pct: 50 },
      valida: { cubiertos: 1, pct: 50 },
    },
    huecos: { sin_origen: 0, sin_satisface: 0, sin_verifica: 1, sin_valida: 1 },
    completos: 1,
    pct_completos: 50,
  },
  hooks: [
    {
      hook: "allocation_src",
      tiene_codigo: false,
      tiene_contrato: false,
      estado: "sin_codigo",
      mensaje: null,
      faltan: [],
      indeterminados_sin_comodin: [],
      probables_no_declaradas: [],
      sin_uso: [],
      inexistentes: [],
      unidades_incompatibles: [],
      estructurales: [],
      analisis: { lecturas: [], escrituras: [], indeterminados: [], estructurales: [] },
      propuesta: null,
      contrato: null,
    },
  ],
  hilo: null,
  truncado: { nodos: false, relaciones: false },
  total_nodos: 6,
  total_relaciones: 5,
};
const traceResponse24: TraceViewResponse = { ref: "toy@1.0.0", sys_schema_version: "2.0", traza: trace24, notas: [] };
const sortedKeys = (s: ReadonlySet<string>) => [...s].sort();
const rk = (i: number) => relationKey(trace24.relaciones[i]);

// unreadableTraceView: fallo cerrado ante cualquier forma que el cliente no sabe leer.
{
  assert.equal(unreadableTraceView(traceResponse24), null);
  assert.equal(
    unreadableTraceView({ ...traceResponse24, notas: [{ campo: "evidencia", regla: "evidencia_no_disponible", mensaje: "m" }] }),
    null,
  );
  // 1.x: cuerpo nulo con mensaje.
  assert.equal(unreadableTraceView({ ref: "toy@1.0.0", sys_schema_version: "1.1", traza: null, mensaje: "requiere 2.0", notas: [] }), null);
  const conTraza = (traza: Record<string, unknown>) => ({ ...traceResponse24, traza: { ...trace24, ...traza } });
  const bad: [unknown, string][] = [
    [null, "respuesta"],
    [{ ...traceResponse24, notas: undefined }, "notas"],
    [{ ...traceResponse24, traza: null }, "mensaje"],
    [conTraza({ relaciones: undefined }), "traza.relaciones"],
    [conTraza({ nodos: "x" }), "traza.nodos"],
    [conTraza({ relaciones: [{ ...trace24.relaciones[0], tipo: "contiene" }] }), "traza.relaciones[0].tipo"],
    [conTraza({ relaciones: [{ ...trace24.relaciones[0], origen: "inventada" }] }), "traza.relaciones[0].origen"],
    [conTraza({ relaciones: [{ ...trace24.relaciones[0], target: { seccion: "needs" } }] }), "traza.relaciones[0].target"],
    [conTraza({ nodos: [{ id: "N-1", nombre: "x", estado: null, retirado: false }] }), "traza.nodos[0]"],
    [conTraza({ matriz: { ...trace24.matriz, filas: [{ id: "R-1", texto: "", estado: null, huecos: [] }] } }), "traza.matriz.filas[0].celdas"],
    [conTraza({ truncado: undefined }), "traza.truncado"],
    [conTraza({ hooks: [{ ...trace24.hooks[0], estado: "raro" }] }), "traza.hooks[0].estado"],
  ];
  for (const [payload, why] of bad) assert.equal(unreadableTraceView(payload), why, why);
  // Auditoría con una severidad desconocida: ilegible.
  const auditoria = {
    hallazgos: [{ regla: "relacion_inusual", severidad: "aviso", campo: "relations[REL-1]", explicacion: "e", correccion: { descripcion: "d", patch: null }, fuente: "validador" }],
    resumen: { bloquea: 0, aviso: 1, info: 0 },
    truncado: false,
  };
  assert.equal(unreadableTraceView({ ...traceResponse24, auditoria }), null);
  assert.equal(
    unreadableTraceView({ ...traceResponse24, auditoria: { ...auditoria, hallazgos: [{ ...auditoria.hallazgos[0], severidad: "grave" }] } }),
    "auditoria.hallazgos[0].severidad",
  );
}

// D-484: selección compartida grafo ⇄ matriz, en los dos sentidos.
{
  const empty = selectionHighlights(trace24, null);
  assert.equal(empty.nodes.size + empty.relations.size + empty.cells.size, 0);

  // Un elemento: su nodo, las relaciones que lo tocan y las celdas de su fila y de las columnas donde sale.
  const r1 = selectionHighlights(trace24, { kind: "elemento", seccion: "requirements", id: "R-1" });
  assert.deepEqual(sortedKeys(r1.nodes), [traceKey("requirements", "R-1")]);
  assert.deepEqual(sortedKeys(r1.relations), [rk(0), rk(1), rk(2), rk(4)].sort());
  assert.deepEqual(
    sortedKeys(r1.cells),
    ["origen", "satisface", "verifica", "valida"].map((c) => cellKey("R-1", c as "origen")).sort(),
  );
  const n1 = selectionHighlights(trace24, { kind: "elemento", seccion: "needs", id: "N-1" });
  assert.deepEqual(sortedKeys(n1.relations), [rk(0), rk(3)].sort());
  assert.deepEqual(sortedKeys(n1.cells), [cellKey("R-1", "origen"), cellKey("R-2", "origen")].sort());

  // Una relación: ella, sus dos extremos y las celdas que la usan (la deriva hacia N-1 sale en dos filas).
  const s1 = selectionHighlights(trace24, { kind: "relacion", key: rk(1) });
  assert.deepEqual(sortedKeys(s1.relations), [rk(1)]);
  assert.deepEqual(sortedKeys(s1.nodes), [traceKey("functions", "F-1"), traceKey("requirements", "R-1")].sort());
  assert.deepEqual(sortedKeys(s1.cells), [cellKey("R-1", "satisface")]);
  const d0 = selectionHighlights(trace24, { kind: "relacion", key: rk(0) });
  assert.deepEqual(sortedKeys(d0.cells), [cellKey("R-1", "origen"), cellKey("R-2", "origen")].sort());

  // Una celda: ella, su requisito y cada relación y extremo que hay detrás; un índice recortado se ignora.
  const c1 = selectionHighlights(trace24, { kind: "celda", requisito: "R-1", columna: "satisface" });
  assert.deepEqual(sortedKeys(c1.cells), [cellKey("R-1", "satisface")]);
  assert.deepEqual(sortedKeys(c1.relations), [rk(1)]);
  assert.deepEqual(sortedKeys(c1.nodes), [traceKey("functions", "F-1"), traceKey("requirements", "R-1")].sort());
  const c2 = selectionHighlights(trace24, { kind: "celda", requisito: "R-2", columna: "satisface" });
  assert.deepEqual(sortedKeys(c2.relations), []);
  assert.deepEqual(sortedKeys(c2.nodes), [traceKey("functions", "F-9"), traceKey("requirements", "R-2")].sort());

  // Ida y vuelta: seleccionar en la matriz y leer el grafo da lo mismo que seleccionar en el grafo.
  for (const s of [c1, s1]) {
    assert.deepEqual(sortedKeys(s.nodes), sortedKeys(c1.nodes));
    assert.deepEqual(sortedKeys(s.relations), sortedKeys(s1.relations));
    assert.deepEqual(sortedKeys(s.cells), sortedKeys(s1.cells));
  }
  // La relación seleccionada en el grafo resalta la celda y la celda resalta esa relación.
  assert.ok(s1.cells.has(cellKey("R-1", "satisface")) && c1.relations.has(rk(1)));

  // Clic → selección; el mismo clic otra vez la quita.
  const sel = selectionFromNode(null, "requirements", "R-1");
  assert.deepEqual(sel, { kind: "elemento", seccion: "requirements", id: "R-1" });
  assert.equal(selectionFromNode(sel, "requirements", "R-1"), null);
  assert.deepEqual(selectionFromNode(sel, "needs", "N-1"), { kind: "elemento", seccion: "needs", id: "N-1" });
  const selR = selectionFromRelation(sel, trace24.relaciones[1]);
  assert.deepEqual(selR, { kind: "relacion", key: rk(1) });
  assert.equal(selectionFromRelation(selR, trace24.relaciones[1]), null);
  const selC = selectionFromCell(selR, "R-1", "satisface");
  assert.deepEqual(selC, { kind: "celda", requisito: "R-1", columna: "satisface" });
  assert.equal(selectionFromCell(selC, "R-1", "satisface"), null);
  // Un elemento y una celda del mismo id no se confunden.
  assert.deepEqual(selectionFromNode(selC, "requirements", "R-1"), sel);
}

// D-485: agrupación de ramas largas del hilo, cada grupo expandible por separado.
{
  const root = { seccion: "requirements", id: "REQ-R" };
  const node = (seccion: string, id: string, rol: TraceThreadNode["rol"], padre: { seccion: string; id: string } | null, nivel = 1): TraceThreadNode => ({
    seccion, id, nombre: id, nivel, rol, padre, arista: null, procedencia: [], evidencia: null, notas: [],
  });
  const nodos: TraceThreadNode[] = [
    node("requirements", "REQ-R", "raiz", null, 0),
    node("needs", "N-1", "origen", root, -1),
    // Doce verificaciones: evidencia, siempre a la vista aunque pasen del límite.
    ...Array.from({ length: 12 }, (_, i) => node("verifications", `V-${i + 1}`, "verifica", root)),
    // Nueve hijos: pasan del límite y se agrupan.
    ...Array.from({ length: 9 }, (_, i) => node("requirements", `D-${i + 1}`, "descendiente", root)),
    node("functions", "S-1", "satisface", { seccion: "requirements", id: "D-9" }, 2),
    // Ocho funciones que satisfacen a la raíz: otro grupo, independiente.
    ...Array.from({ length: 8 }, (_, i) => node("functions", `F-${i + 1}`, "satisface", root)),
  ];
  const hilo: TraceThread = { raiz: root, nodos, aristas: [], notas: [], truncado: false, total_nodos: nodos.length };
  const ids = (g: ReturnType<typeof groupThreadBranches>) => g.nodes.map((n) => n.id);
  const gDesc = threadGroupKey(root, "descendiente");
  const gSat = threadGroupKey(root, "satisface");

  assert.equal(THREAD_GROUP_LIMIT, 6);
  const collapsed = groupThreadBranches(hilo, new Set());
  for (let i = 1; i <= 12; i += 1) assert.ok(ids(collapsed).includes(`V-${i}`), `V-${i} visible`);
  assert.ok(ids(collapsed).includes("N-1") && ids(collapsed).includes("REQ-R"));
  assert.deepEqual(ids(collapsed).filter((id) => id.startsWith("D-")), ["D-1", "D-2", "D-3", "D-4", "D-5", "D-6"]);
  assert.ok(!ids(collapsed).includes("S-1"), "el hijo de un nodo oculto también se oculta");
  assert.deepEqual(ids(collapsed).filter((id) => id.startsWith("F-")), ["F-1", "F-2", "F-3", "F-4", "F-5", "F-6"]);
  const groups = new Map(collapsed.groups.map((g) => [g.key, g]));
  assert.equal(groups.get(gDesc)?.ocultos, 3);
  assert.equal(groups.get(gDesc)?.expandido, false);
  assert.equal(groups.get(gSat)?.ocultos, 2);
  assert.equal(collapsed.groups.length, 2, "las verificaciones no forman grupo");

  // Expandir un grupo no expande el otro.
  const open = groupThreadBranches(hilo, new Set([gDesc]));
  assert.deepEqual(ids(open).filter((id) => id.startsWith("D-")).length, 9);
  assert.ok(ids(open).includes("S-1"));
  assert.deepEqual(ids(open).filter((id) => id.startsWith("F-")).length, 6);
  assert.equal(open.groups.find((g) => g.key === gDesc)?.expandido, true);
  assert.equal(open.groups.find((g) => g.key === gSat)?.expandido, false);

  // El camino hasta el elemento seleccionado nunca queda dentro de un grupo.
  const toS1 = groupThreadBranches(hilo, new Set(), { selected: { seccion: "functions", id: "S-1" } });
  assert.ok(ids(toS1).includes("D-9") && ids(toS1).includes("S-1"));
  assert.equal(toS1.groups.find((g) => g.key === gDesc)?.ocultos, 2);

  // Una evidencia que cuelga de una rama agrupable mantiene visible esa rama.
  const conValidacion: TraceThread = {
    ...hilo,
    nodos: [...nodos, node("validations", "VAL-1", "valida", { seccion: "requirements", id: "D-8" }, 2)],
  };
  const ev = groupThreadBranches(conValidacion, new Set());
  assert.ok(ids(ev).includes("D-8") && ids(ev).includes("VAL-1"));

  // Hasta el límite no hay grupo; el aviso de recorte del servidor se conserva.
  const corto: TraceThread = { ...hilo, nodos: nodos.filter((n) => !n.id.startsWith("D-7") && !n.id.startsWith("D-8") && !n.id.startsWith("D-9") && n.id !== "S-1"), truncado: true, total_nodos: 999 };
  const g6 = groupThreadBranches(corto, new Set());
  assert.equal(g6.groups.find((g) => g.key === gDesc), undefined);
  assert.equal(g6.truncado, true);
  assert.equal(g6.total_nodos, 999);
}

// layoutTraceGraph: capas por dirección, ciclos sin bucle, determinista y acotado.
{
  const nodes = [
    { seccion: "functions", id: "F-1" },
    { seccion: "requirements", id: "R-1" },
    { seccion: "needs", id: "N-1" },
  ];
  const rels = [trace24.relaciones[0], trace24.relaciones[1]];
  const lay = layoutTraceGraph(nodes, rels);
  const layer = (l: ReturnType<typeof layoutTraceGraph>, s: string, id: string) => l.nodes.find((n) => n.key === traceKey(s, id))?.layer;
  // La necesidad a la izquierda, el requisito que deriva de ella y la función que lo satisface después.
  assert.equal(layer(lay, "needs", "N-1"), 0);
  assert.equal(layer(lay, "requirements", "R-1"), 1);
  assert.equal(layer(lay, "functions", "F-1"), 2);

  // Ciclo A→B→C→A más un nodo suelto y un extremo desconocido: todos colocados, sin bucle.
  const cyc = ["A", "B", "C", "D"].map((id) => ({ seccion: "requirements", id }));
  const cycRels = [
    rel24("deriva", ["requirements", "A"], ["requirements", "B"]),
    rel24("deriva", ["requirements", "B"], ["requirements", "C"]),
    rel24("deriva", ["requirements", "C"], ["requirements", "A"]),
    rel24("deriva", ["requirements", "C"], ["requirements", "ZZ"]),
  ];
  const l1 = layoutTraceGraph(cyc, cycRels);
  assert.equal(l1.nodes.length, 4);
  assert.equal(new Set(l1.nodes.map((n) => n.key)).size, 4);
  assert.deepEqual(layoutTraceGraph(cyc, cycRels), l1, "determinista");
  for (const n of l1.nodes) assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y));

  // 5.000 nodos en anillo con cuerdas: todos colocados y en tiempo acotado.
  const big = Array.from({ length: 5000 }, (_, i) => ({ seccion: "requirements", id: `R${i}` }));
  const bigRels: TraceRelation[] = [];
  for (let i = 0; i < 5000; i += 1) {
    bigRels.push(rel24("deriva", ["requirements", `R${i}`], ["requirements", `R${(i + 1) % 5000}`]));
    bigRels.push(rel24("refina", ["requirements", `R${i}`], ["requirements", `R${(i * 7) % 5000}`]));
  }
  const t0 = Date.now();
  const lb = layoutTraceGraph(big, bigRels);
  assert.ok(Date.now() - t0 < 3000, "layout acotado");
  assert.equal(lb.nodes.length, 5000);
  assert.equal(new Set(lb.nodes.map((n) => n.key)).size, 5000);
}

// D-486 / D-497: el camino de un resultado de impacto, listo para abrir en el grafo.
{
  const n1 = { seccion: "needs", id: "N-1" };
  const viaRelaciones: ImpactResult = {
    seccion: "functions",
    id: "F-1",
    nombre: "F1",
    retirado: false,
    etiqueta: "indirecto",
    saltos: 2,
    camino: [
      { seccion: "requirements", id: "R-1", arista: { tipo: "deriva", procedencia: [], cierta: true, motivo: null } },
      { seccion: "functions", id: "F-1", arista: { tipo: "satisface", procedencia: [], cierta: true, motivo: null } },
    ],
    incertidumbre: [],
  };
  const p1 = impactPathHighlights(viaRelaciones, n1, trace24.relaciones);
  assert.deepEqual(p1.nodes, [traceKey("needs", "N-1"), traceKey("requirements", "R-1"), traceKey("functions", "F-1")]);
  // La deriva viaja al revés (cambiar la necesidad afecta al requisito); la satisface, en el sentido que exista.
  assert.deepEqual(p1.relations, [rk(0), rk(1)]);
  assert.deepEqual(p1.uncertain, []);

  // Por un hook con comodín: el paso incierto lleva su motivo; los pasos sin relación del grafo no la inventan.
  const motivo = "comodín en inputs del contrato de integration_src (línea 4)";
  const viaHook: ImpactResult = {
    seccion: "salida",
    id: "motor:out.empuje",
    nombre: "motor:out.empuje",
    retirado: false,
    etiqueta: "potencial",
    saltos: 3,
    camino: [
      { seccion: "qoi", id: "empuje", arista: { tipo: "cantidad", procedencia: [], cierta: true, motivo: null } },
      { seccion: "hook", id: "integration_src", arista: { tipo: "comodin_hook", procedencia: [], cierta: false, motivo } },
      { seccion: "salida", id: "motor:out.empuje", arista: { tipo: "salida_hook", procedencia: [], cierta: true, motivo: null } },
    ],
    incertidumbre: [motivo],
  };
  const p2 = impactPathHighlights(viaHook, { seccion: "requirements", id: "R-1" }, trace24.relaciones);
  assert.equal(p2.nodes.length, 4);
  assert.deepEqual(p2.relations, []);
  assert.equal(p2.steps[1].relation, null);
  assert.deepEqual(p2.uncertain, [{ step: 1, node: traceKey("hook", "integration_src"), relation: null, motivo }]);

  const sinCamino = impactPathHighlights({ ...viaHook, camino: [], incertidumbre: [] }, n1, trace24.relaciones);
  assert.deepEqual(sinCamino, { nodes: [], relations: [], steps: [], uncertain: [] });
}

// unreadableImpact / unreadableHookIo / unreadableSysmlCoverage: fallo cerrado de cada carga.
{
  const impact = {
    ref: "toy@1.0.0",
    sys_schema_version: "2.0",
    elemento: { seccion: "needs", id: "N-1", nombre: "Necesidad" },
    resultados: [
      {
        seccion: "requirements", id: "R-1", nombre: "R1", retirado: false, etiqueta: "directo", saltos: 1,
        camino: [{ seccion: "requirements", id: "R-1", arista: { tipo: "deriva", procedencia: [], cierta: true, motivo: null } }],
        incertidumbre: [],
      },
    ],
    resumen: { directo: 1, indirecto: 0, potencial: 0 },
    evidencias_a_reevaluar: [],
    impacto_incompleto: [{ hook: "integration_src", motivo: "el hook no declara entradas y salidas", detalle: null }],
    truncado: { resultados: false, caminos: false, aristas: false },
    total: 1,
  };
  const preflight = { ref: "toy@1.0.0", modal: false, vigentes: [], repetir: [], revision_humana: [], modos: null, bloqueos: [], notas: [] };
  assert.equal(unreadableImpact(impact), null);
  assert.equal(unreadableImpact({ ref: "toy@1.0.0", preflight }), null, "sólo el prevuelo");
  assert.equal(unreadableImpact({ ...impact, preflight }), null);
  assert.equal(unreadableImpact({ ref: "toy@1.0.0" }), "resultados");
  assert.equal(unreadableImpact({ ...impact, resultados: [{ ...impact.resultados[0], etiqueta: "quizas" }] }), "resultados[0].etiqueta");
  assert.equal(unreadableImpact({ ...impact, impacto_incompleto: true }), "impacto_incompleto");
  assert.equal(unreadableImpact({ ...impact, truncado: { resultados: false, caminos: false } }), "truncado");
  assert.equal(unreadableImpact({ ...impact, preflight: { ...preflight, vigentes: null } }), "preflight.vigentes");

  const hookIo = { ref: "toy@1.0.0", sys_schema_version: "2.0", hooks: trace24.hooks, vocabulario: { parametros: 1, qois: 2, nodos: 3, salidas: 4 } };
  assert.equal(unreadableHookIo(hookIo), null);
  assert.equal(unreadableHookIo({ ...hookIo, hooks: [{ ...trace24.hooks[0], estado: "raro" }] }), "hooks[0].estado");
  assert.equal(
    unreadableHookIo({ ...hookIo, hooks: [{ ...trace24.hooks[0], indeterminados_sin_comodin: [{ linea: 3, contenedor: { tipo: "parametro", node_id: null }, motivo: "m", sentido: "arriba" }] }] }),
    "hooks[0].indeterminados_sin_comodin[0]",
  );
  assert.equal(unreadableHookIo({ ...hookIo, vocabulario: null }), "vocabulario");

  const cov: SysmlCoverage = {
    version_norma: "SysML v2.0",
    familias: [
      { familia: "requirements", elementos: 3, exportados: 2, con_perdida: 1, fuera: 0, estado: "con_perdida", nota: "n", fuera_detalle: [] },
      { familia: "hooks", elementos: 1, exportados: 0, con_perdida: 0, fuera: 1, estado: "fuera", nota: "n", fuera_detalle: [{ seccion: "x", id: "y", nota: "z" }] },
    ],
    totales: { elementos: 4, exportados: 2, con_perdida: 1, fuera: 1 },
    no_representable: [{ registro: "aprobaciones", nota: "n" }],
    notas: ["nota"],
  };
  assert.equal(unreadableSysmlCoverage(cov), null);
  assert.equal(unreadableSysmlCoverage({ ...cov, familias: [{ ...cov.familias[0], exportados: "2" }] }), "familias[0].exportados");
  assert.equal(unreadableSysmlCoverage({ ...cov, familias: [{ ...cov.familias[0], estado: "medio" }] }), "familias[0].estado");

  // sysmlCoverageTotals: suma las columnas y compara con los totales del servidor.
  const ok = sysmlCoverageTotals(cov);
  assert.deepEqual(ok.totals, { elementos: 4, exportados: 2, con_perdida: 1, fuera: 1 });
  assert.equal(ok.consistent, true);
  assert.deepEqual(ok.mismatches, []);
  const bad = sysmlCoverageTotals({ ...cov, totales: { ...cov.totales, exportados: 3 }, familias: [{ ...cov.familias[0], fuera: 1 }, cov.familias[1]] });
  assert.equal(bad.consistent, false);
  assert.ok(bad.mismatches.includes("totales.exportados"));
  assert.ok(bad.mismatches.includes("familias[0]"));
}

// ReqIF: lector de la propuesta y estado de las decisiones (D-490..D-492).
{
  const item = (clave: string, clase: ReqifItem["clase"], extra: Partial<ReqifItem> = {}): ReqifItem => {
    const defecto: Record<ReqifItem["clase"], ReqifItem["decision_por_defecto"]> = {
      nuevo: "crear", sin_cambios: null, solo_fuera: "adoptar_externo", solo_local: null,
      conflicto: null, sugerencia: null, retirada_propuesta: "conservar",
    };
    const permitidas: Record<ReqifItem["clase"], ReqifItem["decisiones_permitidas"]> = {
      nuevo: ["crear", "omitir"], sin_cambios: [], solo_fuera: ["adoptar_externo", "conservar_local"], solo_local: [],
      conflicto: ["adoptar_externo", "conservar_local"], sugerencia: ["confirmar_sugerencia", "crear", "omitir"],
      retirada_propuesta: ["retirar", "conservar"],
    };
    return {
      clave, clase, local_id: null, id_propuesto: null,
      externo: clase === "retirada_propuesta" ? null : { identifier: clave, campos: { texto: "t" } },
      local: null, base: null, campos_cambiados: [],
      coincidencia: { via: null, ratio: null, candidatos: [] },
      decision_por_defecto: defecto[clase], decisiones_permitidas: permitidas[clase], bloqueos: [],
      ...extra,
    };
  };
  const proposal: ReqifProposal = {
    file_sha256: "a".repeat(64),
    draft_rev: 3,
    fuente: { clave: "fuente", es_de_studio: false },
    resumen: { nuevo: 2, sin_cambios: 1, solo_fuera: 1, solo_local: 1, conflicto: 1, sugerencia: 1, retirada_propuesta: 1, no_adoptables: 1 },
    items: [
      item("N1", "nuevo", { id_propuesto: "REQ-IMP-1" }),
      item("N2", "nuevo", { id_propuesto: "REQ-IMP-2", bloqueos: ["reqif_texto_demasiado_largo"] }),
      item("S", "sin_cambios", { local_id: "REQ-1" }),
      item("SF", "solo_fuera", { local_id: "REQ-2" }),
      item("SL", "solo_local", { local_id: "REQ-3" }),
      item("C", "conflicto", { local_id: "REQ-4" }),
      item("G", "sugerencia", { coincidencia: { via: "contenido", ratio: 0.9, candidatos: [{ local_id: "REQ-9", ratio: 0.9 }] } }),
      item("local:REQ-5", "retirada_propuesta", { local_id: "REQ-5", impacto: null, impacto_omitido: true }),
    ],
    atributos_sin_correspondencia: [],
    contenido_perdido: [],
    sugerencias_truncadas: true,
    proposal_sha256: "b".repeat(64),
    copia: { sha256: "a".repeat(64) },
    base_version: "1.0.0",
  };
  assert.equal(unreadableReqifProposal(proposal), null);
  assert.equal(unreadableReqifProposal({ ...proposal, items: [{ ...proposal.items[0], clase: "rara" }] }), "items[0].clase");
  assert.equal(
    unreadableReqifProposal({ ...proposal, items: [{ ...proposal.items[0], decisiones_permitidas: ["crear", "borrar"] }] }),
    "items[0].decisiones_permitidas",
  );
  assert.equal(unreadableReqifProposal({ ...proposal, sugerencias_truncadas: undefined }), "sugerencias_truncadas");
  assert.equal(unreadableReqifProposal({ ...proposal, draft_rev: "3" }), "draft_rev");

  // Sin decisiones: conflicto y sugerencia pendientes; el nuevo bloqueado que se crearía sin truncar, inválido.
  const s0 = reqifDecisionState(proposal, {});
  assert.deepEqual(s0.pending, ["C", "G"]);
  assert.deepEqual(s0.invalid, ["N2"]);
  assert.equal(s0.canApply, false);
  assert.deepEqual(s0.retirements, []);
  assert.deepEqual(Object.keys(s0.body.decisiones).sort(), ["N1", "N2", "SF", "local:REQ-5"].sort());
  assert.deepEqual(s0.body.decisiones["local:REQ-5"], { decision: "conservar" });

  // Todo decidido: se puede aplicar, la retirada se lista y el cuerpo lleva hashes y revisión, nunca autor.
  const s1 = reqifDecisionState(proposal, {
    C: { decision: "conservar_local" },
    G: { decision: "confirmar_sugerencia", candidato: "REQ-9", resolucion: "conservar_local" },
    N2: { decision: "crear", truncar: true },
    "local:REQ-5": { decision: "retirar" },
  });
  assert.deepEqual(s1.pending, []);
  assert.deepEqual(s1.invalid, []);
  assert.equal(s1.canApply, true);
  assert.deepEqual(s1.retirements, ["REQ-5"]);
  assert.equal(s1.body.file_sha256, "a".repeat(64));
  assert.equal(s1.body.proposal_sha256, "b".repeat(64));
  assert.equal(s1.body.expected_rev, 3);
  assert.ok(!("autor" in s1.body));
  assert.deepEqual(s1.body.decisiones.N1, { decision: "crear" });
  assert.deepEqual(s1.body.decisiones.N2, { decision: "crear", truncar: true });
  assert.deepEqual(s1.body.decisiones.G, { decision: "confirmar_sugerencia", candidato: "REQ-9", resolucion: "conservar_local" });

  // Una decisión no permitida (sobre un item informativo, o un candidato que no está) es inválida y no viaja.
  const s2 = reqifDecisionState(proposal, {
    S: { decision: "conservar" },
    C: { decision: "omitir" },
    G: { decision: "confirmar_sugerencia", candidato: "REQ-0" },
    N2: { decision: "omitir" },
  });
  assert.deepEqual(s2.invalid, ["S", "C", "G"]);
  assert.ok(!("S" in s2.body.decisiones));
  assert.equal(s2.canApply, false);
  // Un bloqueado que confirma una sugerencia adoptando el texto externo sin truncar es inválido.
  const bloqueada: ReqifProposal = {
    ...proposal,
    items: proposal.items.map((it) => (it.clave === "G" ? { ...it, bloqueos: ["reqif_texto_demasiado_largo"] } : it)),
  };
  const s3 = reqifDecisionState(bloqueada, {
    C: { decision: "adoptar_externo" },
    G: { decision: "confirmar_sugerencia", candidato: "REQ-9", resolucion: "adoptar_externo" },
    N2: { decision: "omitir" },
  });
  assert.deepEqual(s3.invalid, ["G"]);
}

// ── Fase 25 (25-16): gestión técnica — órdenes, tres vías, variantes, tendencias, decisiones, RID y puerta ──
{
  // Estados de una orden y su tono; cada estado del servidor tiene uno.
  assert.deepEqual([...CHANGE_STATES], ["propuesta", "evaluada", "aprobada", "contrastada", "publicada", "rechazada", "devuelta"]);
  assert.equal(changeStateTone("publicada"), "success");
  assert.equal(changeStateTone("contrastada"), "success");
  assert.equal(changeStateTone("devuelta"), "warning");
  assert.equal(changeStateTone("rechazada"), "error");
  assert.equal(changeStateTone("propuesta"), "neutral");
  assert.equal(changeStateTone("otro"), "neutral");

  // Las reglas nuevas de la fase tienen texto (y por tanto entrada en SYSTEM_RULES).
  for (const regla of [
    "rid_bloqueante_abierto",
    "requiere_orden_de_cambio",
    "discrepancias_sin_resolver",
    "propuesta_truncada",
    "orden_no_editable",
    "baseline_retirada",
    "variante_cambios_ignorados",
    "predecesora_no_registrada",
    "medida_sin_campana",
    "decision_dato_pendiente_sin_justificar",
    "paquete_sin_entrega",
    "tendencia_desfavorable",
  ]) {
    assert.equal(ruleCopyKey(regla), `systems.rules.${regla}`, regla);
  }
}

// D-503: reductor de resoluciones a tres vías y claves sin resolver.
{
  const disc = (clave: string) => ({
    clave,
    seccion: "requirements",
    id: clave,
    campo: "/threshold",
    tipo: "modificado" as const,
    origen: 4.5,
    variante: 8.0,
    nueva: 6.0,
    unidad: "kN",
  });
  const proposal: Merge3Proposal = {
    compatibles: [],
    propias: [],
    coincidentes: [],
    discrepancias: [disc("a"), disc("b"), disc("c")],
    resumen: { compatibles: 0, propias: 0, coincidentes: 0, discrepancias: 3, excluidos: 0, total: 3 },
    truncado: false,
    version_esquema: "2.0",
    modo: "canonico",
    huellas: { variante: "v", nueva: "n" },
    proposal_sha256: "f".repeat(64),
  };
  let st: Merge3ResolutionState = {};
  assert.deepEqual(unresolvedKeys(proposal, st), ["a", "b", "c"]);
  st = merge3Reducer(st, { type: "choose", clave: "a", eleccion: "variante" });
  st = merge3Reducer(st, { type: "choose", clave: "b", eleccion: "nueva" });
  assert.deepEqual(unresolvedKeys(proposal, st), ["c"]);
  // Elegir `valor` sin introducirlo deja la clave abierta (como el servidor con `exclude_unset`).
  st = merge3Reducer(st, { type: "choose", clave: "c", eleccion: "valor" });
  assert.deepEqual(unresolvedKeys(proposal, st), ["c"]);
  assert.ok(!("valor" in st.c));
  // Un valor `0` o `null` sí es un valor.
  st = merge3Reducer(st, { type: "value", clave: "c", valor: 0 });
  assert.deepEqual(unresolvedKeys(proposal, st), []);
  assert.deepEqual(st.c, { clave: "c", eleccion: "valor", valor: 0 });
  st = merge3Reducer(st, { type: "value", clave: "c", valor: null });
  assert.deepEqual(unresolvedKeys(proposal, st), []);
  // Reemplazar una elección quita el valor anterior; limpiar la vuelve a abrir.
  st = merge3Reducer(st, { type: "choose", clave: "c", eleccion: "nueva" });
  assert.deepEqual(st.c, { clave: "c", eleccion: "nueva" });
  const antes = st;
  st = merge3Reducer(st, { type: "clear", clave: "a" });
  assert.deepEqual(unresolvedKeys(proposal, st), ["a"]);
  assert.ok("a" in antes, "el reductor no muta el estado anterior");
  // Una clave que no es discrepancia de la propuesta no viaja.
  st = merge3Reducer(st, { type: "choose", clave: "zz", eleccion: "variante" });
  assert.deepEqual(
    merge3ResolutionList(proposal, st).map((r) => r.clave),
    ["b", "c"],
  );
  assert.deepEqual(merge3Reducer(st, { type: "reset" }), {});
  assert.deepEqual(unresolvedKeys(null, {}), []);
}

// D-504: filas de la variante, modificados primero, con valores y unidades; orden de secciones del servidor.
{
  const diff: VariantView["diff"] = {
    items: [
      { seccion: "interfaces", id: "IF-9", tipo: "añadido", cambios: [] },
      {
        seccion: "requirements",
        id: "REQ-SYS-001",
        tipo: "modificado",
        cambios: [{ campo: "/threshold", antes: 4.5, despues: 8.0, unidad: "kN" }],
      },
      { seccion: "ports", id: "P-1", tipo: "eliminado", cambios: [] },
      {
        seccion: "interfaces",
        id: "IF-AC-AT",
        tipo: "modificado",
        cambios: [
          { campo: "/flujo", antes: null, despues: "mecanico", unidad: null },
          { campo: "/variables/0/tol", antes: 0.1, despues: 0.2, unidad: "K" },
        ],
      },
    ],
    general: [],
    hooks: [],
    resumen: { modificado: 2, añadido: 1, eliminado: 1 },
  };
  const rows = variantItemRows(diff);
  assert.deepEqual(
    rows.map((r) => [r.tipo, r.seccion, r.id, r.campo]),
    [
      ["modificado", "requirements", "REQ-SYS-001", "/threshold"],
      ["modificado", "interfaces", "IF-AC-AT", "/flujo"],
      ["modificado", "interfaces", "IF-AC-AT", "/variables/0/tol"],
      ["añadido", "interfaces", "IF-9", null],
      ["eliminado", "ports", "P-1", null],
    ],
  );
  assert.deepEqual(
    { antes: rows[0].antes, despues: rows[0].despues, unidad: rows[0].unidad },
    { antes: 4.5, despues: 8.0, unidad: "kN" },
  );
  assert.equal(rows[3].antes, null);
  assert.equal(new Set(rows.map((r) => r.key)).size, rows.length, "claves de fila únicas");
}

// D-513: resumen de una tendencia con los dos valores y su unidad, sentido y causas.
{
  const base: MeasureTrend = {
    id: "MED-001",
    nombre: "Empuje",
    clase: "kpp",
    ref_id: "REQ-SYS-001",
    qoi: null,
    unidad: "kN",
    op: ">=",
    umbral: 5,
    objetivo: 8,
    valor_actual: 7.2,
    valor_previo: 6.0,
    fuente: "campana",
    predecesora: { name: "turbojet", version: "1.1.0", inferida: false },
    inferida: false,
    sentido: "acerca",
    cumple_actual: true,
    cumple_previa: true,
    desfavorable: false,
    causa: null,
    lado: null,
    mensaje: null,
    causas: [],
  };
  const fav = trendSummary(base);
  assert.equal(fav.tone, "success");
  assert.equal(fav.directionKey, "systems.trend.acerca");
  assert.deepEqual([fav.actual, fav.previo], [{ valor: 7.2, unidad: "kN" }, { valor: 6.0, unidad: "kN" }]);
  assert.equal(fav.causeKey, null);
  assert.equal(fav.inferredKey, null);
  const mal = trendSummary({ ...base, sentido: "aleja", desfavorable: true });
  assert.equal(mal.tone, "warning");
  assert.equal(mal.directionKey, "systems.trend.aleja");
  assert.equal(trendSummary({ ...base, sentido: "igual" }).tone, "neutral");
  // Dejar de cumplir el umbral también es desfavorable aunque el sentido sea igual.
  assert.equal(trendSummary({ ...base, sentido: "igual", desfavorable: true }).tone, "warning");
  for (const causa of ["predecesora_no_registrada", "medida_sin_dato", "medida_unidad_incompatible", "medida_sin_campana"] as const) {
    const s = trendSummary({
      ...base,
      sentido: null,
      valor_previo: null,
      causa,
      lado: "previa",
      mensaje: "…",
      causas: [{ causa, lado: "previa", mensaje: "…" }],
    });
    assert.equal(s.causeKey, `systems.rules.${causa}`);
    assert.deepEqual(s.causeKeys, [`systems.rules.${causa}`]);
    assert.equal(s.tone, "neutral");
    assert.equal(s.directionKey, null);
  }
  const inferida = trendSummary({ ...base, inferida: true, predecesora: { name: "turbojet", version: "1.0.0", inferida: true } });
  assert.equal(inferida.inferredKey, "systems.trend.inferred");
}

// D-506..D-509: tabla de decisión, espejo de `decisions.decision_view` sobre el ejemplo de las especificaciones
// (`decision_especifica()` de backend/tests/test_systems_decisions_2_5.py).
{
  const especifica = (cambios: Partial<DecisionJson> = {}): DecisionJson => ({
    id: "DEC-010",
    titulo: "Tipo de compresor",
    texto: "Se elige el compresor axial.",
    rationale: "El empuje estimado del axial es mayor con una masa medida aceptable.",
    estado: "acordada",
    criterios: [
      { id: "C1", nombre: "Masa", peso: 0.4, unidad: "kg" },
      { id: "C2", nombre: "Empuje", peso: 0.6, unidad: "N" },
    ],
    alternativas: [
      {
        id: "A1",
        nombre: "Axial",
        datos: [
          { criterio_id: "C1", valor: 12.0, unidad: "kg", tipo: "medido" },
          { criterio_id: "C2", valor: 900.0, unidad: "N", tipo: "estimado" },
        ],
        ref_ids: ["comp_phy"],
      },
      {
        id: "A2",
        nombre: "Centrífugo",
        datos: [
          { criterio_id: "C1", tipo: "desconocido" },
          { criterio_id: "C2", valor: 0.85, unidad: "kN", tipo: "estimado" },
        ],
        ref_ids: ["comp_phy", "REQ-SYS-001"],
      },
    ],
    elegida: "A1",
    criterio_determinante: "C2",
    dato_pendiente: "La masa del centrífugo no se ha medido; el empuje decide y la masa no invierte el orden.",
    ...cambios,
  });
  const spec = (...decisions: DecisionJson[]): SystemSpecJson => ({
    sys_schema_version: "2.0",
    product_tree: [],
    requirements: [],
    interfaces: [],
    decisions,
  });
  const dec = decisionTable(spec(especifica()), "DEC-010");
  assert.ok(dec);
  assert.deepEqual(dec.criterios[0], { id: "C1", nombre: "Masa", descripcion: "", peso: 0.4, unidad: "kg" });
  const [a1, a2] = dec.alternativas;
  assert.equal(a1.elegida, true);
  assert.equal(a2.elegida, false);
  assert.deepEqual(a1.datosPorCriterio.C1, { valor: 12.0, unidad: "kg", tipo: "medido", source: null, nota: "", legado: false });
  assert.equal(a1.datosPorCriterio.C2?.tipo, "estimado");
  assert.equal(a2.datosPorCriterio.C1?.tipo, "desconocido");
  assert.equal(a2.datosPorCriterio.C1?.valor, null);
  assert.equal(a2.datosPorCriterio.C2?.unidad, "kN");
  assert.equal(a2.datosPorCriterio.C2?.legado, false);
  assert.equal(dec.criterioDeterminante, "C2");
  assert.deepEqual(dec.efectosElegida, ["comp_phy"]);
  assert.deepEqual(dec.efectosContemplados, ["REQ-SYS-001"]);
  assert.equal(dec.vigente, true);
  assert.deepEqual(dec.sustituidaPor, []);
  // Sin elegida, todo es contemplado (sin repetir); una valoración heredada es `legado` sin tipo.
  const sinElegir = decisionTable(
    spec(
      especifica({
        elegida: null,
        estado: "propuesta",
        alternativas: [
          { id: "A1", nombre: "Axial", valoraciones: { C1: 3 }, ref_ids: ["comp_phy"] },
          { id: "A2", nombre: "Centrífugo", ref_ids: ["comp_phy", "REQ-SYS-001"] },
          { id: "A1", nombre: "Repetida", ref_ids: ["otra"] },
        ],
      }),
    ),
    "DEC-010",
  );
  assert.ok(sinElegir);
  assert.deepEqual(sinElegir.efectosElegida, []);
  assert.deepEqual(sinElegir.efectosContemplados, ["comp_phy", "REQ-SYS-001"]);
  assert.equal(sinElegir.alternativas.length, 2, "manda la primera aparición de un id");
  assert.deepEqual(sinElegir.alternativas[0].datosPorCriterio.C1, {
    valor: 3,
    unidad: null,
    tipo: null,
    source: null,
    nota: "",
    legado: true,
  });
  assert.equal(sinElegir.alternativas[0].datosPorCriterio.C2, null);
  assert.equal(sinElegir.vigente, false, "una propuesta nunca es vigente");
  // Sustitución en los dos sentidos (test_sustitucion_enlaza_en_los_dos_sentidos_y_marca_la_vigente).
  const anterior = especifica({ id: "DEC-020" });
  const nueva = especifica({ id: "DEC-021", sustituye: "DEC-020", rationale: "La campaña 2 midió 15 kg en el axial." });
  const s1 = spec(anterior, nueva);
  assert.deepEqual(decisionTable(s1, "DEC-020")?.sustituidaPor, ["DEC-021"]);
  assert.equal(decisionTable(s1, "DEC-020")?.vigente, false);
  assert.equal(decisionTable(s1, "DEC-021")?.sustituye, "DEC-020");
  assert.deepEqual(decisionTable(s1, "DEC-021")?.sustituidaPor, []);
  assert.equal(decisionTable(s1, "DEC-021")?.vigente, true);
  // Una propuesta que sustituye no quita la vigencia; una retirada no cuenta como sucesora.
  const s2 = spec(anterior, { ...nueva, estado: "propuesta" });
  assert.equal(decisionTable(s2, "DEC-020")?.vigente, true);
  assert.deepEqual(decisionTable(s2, "DEC-020")?.sustituidaPor, ["DEC-021"]);
  assert.equal(decisionTable(s2, "DEC-021")?.vigente, false);
  const s3 = spec(anterior, { ...nueva, estado: "retirada" });
  assert.deepEqual(decisionTable(s3, "DEC-020")?.sustituidaPor, []);
  assert.equal(decisionTable(s3, "DEC-020")?.vigente, true);
  // Una 1.1, o un id que no está, no da tabla.
  assert.equal(decisionTable({ ...spec(especifica()), sys_schema_version: "1.1" }, "DEC-010"), null);
  assert.equal(decisionTable(spec(especifica()), "DEC-999"), null);
}

// D-510: causas `rid_bloqueante_abierto` de un gate con id, criterio y acción.
{
  const rid = (id: string, extra: Partial<ReviewItemView> = {}): ReviewItemView => ({
    id,
    gate: "G3",
    criterio: "CR-G3-01",
    titulo: "Margen térmico",
    descripcion: null,
    severidad: "bloqueante",
    accion_propuesta: "repetir la campaña con la malla fina",
    ref_ids: [],
    estado: "abierto",
    registrado: true,
    origen: "registro",
    version: "1.0.0",
    heredado: false,
    cierre: null,
    ultimo_evento: null,
    ...extra,
  });
  const verdict = {
    gates: [
      {
        gate: "G3",
        nombre: "Verificación",
        estado: "blocked",
        causas: [
          { campo: "requirements[REQ-1]", regla: "requisito_incumplido", mensaje: "…" },
          {
            campo: "review_items[RID-002]",
            regla: "rid_bloqueante_abierto",
            mensaje:
              "el hallazgo bloqueante RID-002 sigue abierto y afecta al criterio CR-G3-09: para cerrarlo, medir la holgura; lo cierra una persona con la acción realizada y evidencia (D-511)",
          },
          {
            campo: "review_items[RID-001]",
            regla: "rid_bloqueante_abierto",
            mensaje: "el hallazgo bloqueante RID-001 sigue abierto y afecta al criterio X: para cerrarlo, Y; lo cierra…",
          },
        ],
        avisos: [],
        dispensas: [],
      },
      {
        gate: "G1",
        nombre: "Requisitos",
        estado: "blocked",
        causas: [{ campo: "review_items[RID-009]", regla: "rid_bloqueante_abierto", mensaje: "…" }],
        avisos: [],
        dispensas: [],
      },
    ],
    hallazgos: { version: "1.0.0", versiones: ["1.0.0"], hallazgos: [rid("RID-001")], avisos: [] },
  } as unknown as Verdict;
  const causas = ridCausesForGate(verdict, "G3");
  // La vista de hallazgos del veredicto manda; sin fila, el texto de la causa.
  assert.deepEqual(causas, [
    { id: "RID-002", criterio: "CR-G3-09", accion: "medir la holgura", mensaje: verdict.gates[0].causas[1].mensaje },
    { id: "RID-001", criterio: "CR-G3-01", accion: "repetir la campaña con la malla fina", mensaje: verdict.gates[0].causas[2].mensaje },
  ]);
  assert.deepEqual(ridCausesForGate(verdict, "G1").map((c) => c.id), ["RID-009"]);
  assert.deepEqual(ridCausesForGate(verdict, "G6"), []);
  assert.deepEqual(ridCausesForGate(null, "G3"), []);
}

// D-498..D-501: cada regla de la puerta de orden de cambio tiene su mensaje traducido.
{
  assert.deepEqual([...PUBLISH_GATE_CODES].sort(), [
    "base_anterior_a_aprobacion",
    "contraste_obsoleto",
    "orden_de_otra_base",
    "reevaluacion_requerida",
    "requiere_orden_de_cambio",
    "revision_sin_base",
    "variante_origen_inexistente",
  ]);
  for (const code of PUBLISH_GATE_CODES) {
    assert.equal(publishGateMessageKey(code), `systems.publishGate.${code}`);
    assert.equal(ruleCopyKey(code), `systems.rules.${code}`);
  }
  assert.equal(publishGateMessageKey("version_existente"), null);
  assert.equal(publishGateMessageKey(null), null);
}

// 25-26 (D-524, D-526): los códigos nuevos del cierre de huecos tienen texto en las dos tablas.
{
  const known = new Set<string>(SYSTEM_RULES);
  for (const code of ["nombre_en_uso", "incertidumbre_sin_aceptar", "base_inexistente"]) {
    assert.ok(known.has(code), `falta ${code} en SYSTEM_RULES`);
    assert.equal(ruleCopyKey(code), `systems.rules.${code}`);
  }
  assert.equal(new Set(SYSTEM_RULES).size, SYSTEM_RULES.length, "sin reglas repetidas tras el cierre de la fase 25");
}

// 25-26 (D-531, FE-WR-01): por qué «Publicar» bajo una orden no puede salir todavía.
{
  const clear = { dirty: false, contrastStale: false, hasSavedDraft: true, draftBase: "1.1.0", effectiveBase: "1.1.0" };
  assert.equal(orderPublishBlock(clear), null);
  assert.equal(orderPublishBlock({ ...clear, hasSavedDraft: false }), "noDraft");
  assert.equal(orderPublishBlock({ ...clear, hasSavedDraft: false, dirty: true }), "noDraft", "sin borrador manda aunque haya cambios");
  assert.equal(orderPublishBlock({ ...clear, effectiveBase: "1.2.0" }), "otherBase");
  assert.equal(orderPublishBlock({ ...clear, dirty: true }), "unsaved");
  assert.equal(orderPublishBlock({ ...clear, contrastStale: true }), "contrastStale");
  assert.equal(
    orderPublishBlock({ dirty: true, contrastStale: true, hasSavedDraft: false, draftBase: "1.1.0", effectiveBase: "1.2.0" }),
    "noDraft",
  );
  assert.equal(orderPublishBlock({ ...clear, dirty: true, contrastStale: true, effectiveBase: "1.2.0" }), "otherBase");
  assert.equal(orderPublishBlock({ ...clear, dirty: true, contrastStale: true }), "unsaved");
  // Sin base del borrador (aún no hay) no hay «otra base».
  assert.equal(orderPublishBlock({ ...clear, draftBase: null, effectiveBase: "1.2.0" }), null);
  const reasons: OrderPublishBlock[] = ["noDraft", "otherBase", "unsaved", "contrastStale"];
  for (const r of reasons) assert.equal(orderPublishBlockKey(r), `systems.changes.orderDraft.publishBlocked.${r}`);
}

// 25-26 (D-531): del estado de la autoría al motivo de bloqueo de la revisión.
{
  // Fuera del modo `order` nunca bloquea: las 16 combinaciones, con `order` null y undefined.
  for (const order of [null, undefined]) {
    for (const dirty of [false, true]) {
      for (const contrastStale of [false, true]) {
        for (const serverDraft of [{ rev: 1 }, null]) {
          for (const sameBase of [true, false]) {
            void sameBase; // sin orden no hay bases; la combinación se cuenta igual
            assert.equal(authoringOrderPublishBlock({ order, dirty, contrastStale, serverDraft }), null);
          }
        }
      }
    }
  }
  // Cada causa bloquea sola, partiendo de un estado de orden al día.
  const order = { draftBase: "1.1.0", effectiveBase: "1.1.0" };
  const clear = { order, dirty: false, contrastStale: false, serverDraft: { rev: 1 } as unknown };
  assert.equal(authoringOrderPublishBlock(clear), null);
  assert.equal(authoringOrderPublishBlock({ ...clear, serverDraft: null }), "noDraft");
  assert.equal(authoringOrderPublishBlock({ ...clear, order: { ...order, effectiveBase: "1.2.0" } }), "otherBase");
  assert.equal(authoringOrderPublishBlock({ ...clear, dirty: true }), "unsaved");
  assert.equal(authoringOrderPublishBlock({ ...clear, contrastStale: true }), "contrastStale");
  assert.equal(authoringOrderPublishBlock({ ...clear, order: { ...order, draftBase: null } }), null);
  // La causa que se enseña es la esperada (prioridad noDraft, otherBase, unsaved, contrastStale).
  const cases: [Parameters<typeof authoringOrderPublishBlock>[0], OrderPublishBlock][] = [
    [{ ...clear, serverDraft: null }, "noDraft"],
    [{ ...clear, order: { ...order, effectiveBase: "1.2.0" } }, "otherBase"],
    [{ ...clear, dirty: true }, "unsaved"],
    [{ ...clear, contrastStale: true }, "contrastStale"],
    [{ order: { ...order, effectiveBase: "1.2.0" }, dirty: true, contrastStale: true, serverDraft: null }, "noDraft"],
    [{ ...clear, dirty: true, contrastStale: true }, "unsaved"],
    [{ ...clear, order: { ...order, effectiveBase: "1.2.0" }, dirty: true }, "otherBase"],
  ];
  for (const [state, expected] of cases) {
    const got = authoringOrderPublishBlock(state);
    assert.ok(got !== null, `bloquea con ${expected}`);
    assert.equal(orderPublishBlockKey(got), `systems.changes.orderDraft.publishBlocked.${expected}`);
  }
}

// 25-26 (D-532, FE-WR-04, D-115): la tarjeta `system_change_propose` sólo se acepta si se lee entera.
{
  const impacto = {
    total: 2,
    impacto_ids: ["requirements:REQ-1", "requirements:REQ-2"],
    resultados: [
      { seccion: "requirements", id: "REQ-1", etiqueta: "directo" },
      { seccion: "requirements", id: "REQ-2", etiqueta: "indirecto" },
    ],
    elementos_nuevos: [{ seccion: "requirements", id: "REQ-9" }, { seccion: 1, id: "X" }],
    ambiguos: [],
    impacto_incompleto: true,
  };
  const payload = {
    kind: "system_change_propose",
    cr_id: "CR-001",
    ref: "1.1.0",
    titulo: "Cambio",
    ref_ids: [
      { seccion: "requirements", id: "REQ-1" },
      { seccion: "general", id: "general" },
    ],
    impacto,
  };
  assert.equal(unreadableChangeProposal(payload), null);
  assert.equal(unreadableChangeProposal({ ...payload, ref_ids: undefined }), "ref_ids");
  assert.equal(unreadableChangeProposal({ ...payload, ref_ids: "REQ-1" }), "ref_ids");
  assert.equal(unreadableChangeProposal({ ...payload, ref_ids: [] }), "ref_ids");
  assert.equal(
    unreadableChangeProposal({ ...payload, ref_ids: [{ seccion: "requirements", id: "REQ-1" }, { seccion: 3, id: "X" }] }),
    "ref_ids[1]",
  );
  assert.equal(unreadableChangeProposal({ ...payload, ref_ids: [null] }), "ref_ids[0]");
  assert.equal(unreadableChangeProposal({ ...payload, impacto: { ...impacto, total: "2" } }), "impacto");
  assert.equal(unreadableChangeProposal({ ...payload, impacto: null }), "impacto");
  assert.equal(
    unreadableChangeProposal({ ...payload, impacto: { ...impacto, resultados: [{ seccion: "requirements" }] } }),
    "impacto.resultados[0]",
  );
  assert.equal(
    unreadableChangeProposal({ ...payload, impacto: { ...impacto, resultados: [impacto.resultados[0], "REQ-2"] } }),
    "impacto.resultados[1]",
  );
  assert.equal(unreadableChangeProposal(null), "ref_ids");

  // Los lectores movidos desde la tarjeta conservan su filtrado y sus valores por defecto.
  assert.deepEqual(readHitlChangeRefs([{ seccion: "a", id: "1", extra: true }, { seccion: "b" }, 7, null]), [{ seccion: "a", id: "1" }]);
  assert.deepEqual(readHitlChangeRefs("x"), []);
  assert.equal(readHitlChangeImpact(null), null);
  assert.equal(readHitlChangeImpact([]), null);
  assert.equal(readHitlChangeImpact({ total: 1, impacto_ids: [], resultados: {} }), null);
  assert.equal(readHitlChangeImpact({ total: Number.NaN, impacto_ids: [], resultados: [] }), null);
  assert.deepEqual(
    readHitlChangeImpact({ ...impacto, resultados: [...impacto.resultados, { seccion: "x", id: "y", etiqueta: 4 }, { id: "z" }] }),
    {
      resultados: [
        { seccion: "requirements", id: "REQ-1", etiqueta: "directo" },
        { seccion: "requirements", id: "REQ-2", etiqueta: "indirecto" },
        { seccion: "x", id: "y", etiqueta: "" },
      ],
      impacto_ids: impacto.impacto_ids,
      elementos_nuevos: [{ seccion: "requirements", id: "REQ-9" }],
      ambiguos: [],
      impacto_incompleto: true,
      truncado: false,
      total: 2,
    },
  );
}

// ── Fase 26: gates configurados, firma y bloques de ciclo de vida y acuerdos (SYS-69..SYS-73) ────

// D-538: un gate posterior a G6 no impide firmar el producto; uno anterior, sí.
{
  const plantilla = ["G1", "G2", "G3", "G4", "G5", "G6"].map((g) => gate({ gate: g, posicion: "plantilla" }));
  const g0 = gate({ gate: "G0", posicion: "pre_g6" });
  const g35 = gate({ gate: "G3.5", posicion: "pre_g6" });
  const g7 = gate({ gate: "G7", posicion: "post_g6", estado: "blocked" });
  const g8 = gate({ gate: "G8", posicion: "post_g6", estado: "no_evaluable" });
  const todos = [g0, ...plantilla.slice(0, 3), g35, ...plantilla.slice(3), g7, g8];

  const firmable = verdict({ aprobable: true, campana: cierra, gates: todos });
  assert.deepEqual(signAvailability(firmable), { canSign: true, reason: null }, "G7 y G8 sin cerrar no impiden firmar");
  assert.deepEqual(summarizeVerdict(firmable), { firstNotGreen: null, hasCampaign: true, aprobable: true });

  const previo = verdict({ aprobable: false, campana: cierra, gates: [{ ...g0, estado: "blocked" }, ...plantilla, g7] });
  assert.deepEqual(signAvailability(previo), { canSign: false, reason: { kind: "gate", gate: "G0" } });
  assert.equal(summarizeVerdict(previo).firstNotGreen, "G0");
  const entreMedias = verdict({ aprobable: false, campana: cierra, gates: todos.map((g) => (g.gate === "G3.5" ? { ...g, estado: "blocked" as const } : g)) });
  assert.deepEqual(signAvailability(entreMedias).reason, { kind: "gate", gate: "G3.5" });

  // Con los gates del producto en verde sigue mandando `aprobable`: filtrar G7 no hace firmable lo que no lo es.
  assert.deepEqual(signAvailability(verdict({ aprobable: false, campana: cierra, gates: todos })), { canSign: false, reason: null });
  assert.deepEqual(signAvailability(verdict({ aprobable: true, campana: null, gates: todos })).reason, { kind: "noCampaign" });

  const aprobada = verdict({
    aprobable: false,
    campana: cierra,
    gates: todos,
    aprobacion: {
      estado: "aprobado",
      vigente: {
        seq: 1,
        sha256: "d".repeat(64),
        autor: "ana",
        fecha: null,
        veredicto_sha256: "b".repeat(64),
        campana: "cmp1",
        nota: null,
        lanzada_por: "ana",
        misma_persona: true,
      },
      historial: [],
      avisos: [],
    },
  });
  assert.deepEqual(signAvailability(aprobada), { canSign: false, reason: { kind: "approved" } }, "la aprobación sigue vigente con G7 bloqueado");

  const { productGates, postGates } = splitProductAndPostGates(todos);
  assert.deepEqual(productGates.map((g) => g.gate), ["G0", "G1", "G2", "G3", "G3.5", "G4", "G5", "G6"]);
  assert.deepEqual(postGates.map((g) => g.gate), ["G7", "G8"]);
  assert.deepEqual(splitProductAndPostGates([]), { productGates: [], postGates: [] });
  // Sin `posicion` (una baseline sin ciclo configurado), todos son del producto.
  const deSiempre = ["G1", "G6"].map((g) => gate({ gate: g }));
  assert.deepEqual(splitProductAndPostGates(deSiempre), { productGates: deSiempre, postGates: [] });
}

// Gates que puede nombrar un hallazgo: el veredicto, la spec completa o la plantilla, en ese orden.
{
  const PLANTILLA = ["G1", "G2", "G3", "G4", "G5", "G6"];
  const conCiclo = (ids: string[]): SystemSpecJson => ({
    product_tree: [],
    requirements: [],
    interfaces: [],
    lifecycle: { gates: ids.map((id) => ({ id, nombre: id, criterios: [{ id: `C-${id}`, texto: `Criterio de ${id}` }] })) },
  });
  const completa = conCiclo(["G0", ...PLANTILLA, "G7"]);
  const delVeredicto = ["G0", ...PLANTILLA, "G7"].map((g) => gate({ gate: g }));
  assert.deepEqual(lifecycleGateIds(conCiclo([...PLANTILLA, "G9"]), delVeredicto), ["G0", ...PLANTILLA, "G7"], "manda el veredicto");
  assert.deepEqual(lifecycleGateIds(completa), ["G0", ...PLANTILLA, "G7"]);
  assert.deepEqual(lifecycleGateIds(completa, []), ["G0", ...PLANTILLA, "G7"], "un veredicto sin gates no cuenta");
  assert.deepEqual(lifecycleGateIds(conCiclo(["G1"])), PLANTILLA, "un marcador anterior a la fase no es un ciclo");
  assert.deepEqual(lifecycleGateIds({ ...completa, lifecycle: { etapas: [] } }), PLANTILLA);
  assert.deepEqual(lifecycleGateIds({ ...completa, lifecycle: null }), PLANTILLA);
  assert.deepEqual(lifecycleGateIds(null), PLANTILLA);
  assert.deepEqual(lifecycleGateIds(undefined, undefined), PLANTILLA);

  // Criterios que el servidor acepta en un hallazgo de ese gate; ninguno = texto libre.
  assert.deepEqual(lifecycleGateCriteria(completa, "G7").map((c) => c.id), ["C-G7"]);
  assert.deepEqual(lifecycleGateCriteria(completa, "G42"), []);
  assert.deepEqual(lifecycleGateCriteria(conCiclo(["G1"]), "G1"), [], "un marcador no declara criterios");
  assert.deepEqual(lifecycleGateCriteria(null, "G1"), []);
}

// Criterios que sólo avisan y no se cumplen: no bloquean, pero el rail los cuenta.
{
  const c = (id: string, efecto: "bloquea" | "avisa", estado: "pasa" | "pendiente" | "fallido" | "alterado") => ({
    id,
    momento: "salida" as const,
    texto: id,
    regla: null,
    efecto,
    estado,
    mensaje: "",
    confirmacion: null,
  });
  const g = gate({
    gate: "G7",
    criterios: [c("a", "avisa", "pendiente"), c("b", "bloquea", "pendiente"), c("d", "avisa", "pasa"), c("e", "avisa", "alterado")],
  });
  assert.deepEqual(gateCriterionWarnings(g).map((x) => x.id), ["a", "e"]);
  assert.deepEqual(gateCriterionWarnings(gate({ gate: "G1" })), []);
}

// D-551, D-115: `ciclo_vida` y `acuerdos`, ausentes o legibles; si no, la tarjeta no se puede aceptar.
{
  const bloque = {
    baseline: { ref: "sis@1.0.0", version: "1.0.0", sha256: "a".repeat(64) },
    cambios: [
      { seccion: "lifecycle.gates", id: "G7", accion: "anadido", resumen: "nombre: Entrada en servicio" },
      { seccion: "lifecycle.etapas", id: "", accion: "reordenado", resumen: "orden: ET-1, ET-2 → ET-2, ET-1" },
      { seccion: "", id: "", accion: "recortado", resumen: "3 cambios más: están en el diff por sección" },
    ],
    evidencia_referenciada: [
      { ref: "b".repeat(64), tipo: "evidencia", verificada: true, detalle: "consta en el registro de evidencia" },
      { ref: "acta-de-banco", tipo: "texto", verificada: false, detalle: "texto libre" },
    ],
  };
  const payload = { kind: "system_propose_draft", sections: [] };
  assert.deepEqual(unreadableDraftBlocks(payload), []);
  assert.deepEqual(unreadableDraftBlocks({ ...payload, ciclo_vida: bloque, acuerdos: bloque }), []);
  assert.deepEqual(unreadableDraftBlocks({ ...payload, ciclo_vida: { ...bloque, cambios: [], evidencia_referenciada: [] } }), []);

  for (const key of ["ciclo_vida", "acuerdos"] as const) {
    for (const bad of [
      null,
      undefined,
      "bloque",
      [],
      {},
      { ...bloque, baseline: null },
      { ...bloque, baseline: "sis@1.0.0" },
      { ...bloque, baseline: { ref: "sis@1.0.0", version: "1.0.0" } },
      { ...bloque, baseline: { ...bloque.baseline, ref: "" } },
      { ...bloque, baseline: { ...bloque.baseline, sha256: "corto" } },
      { ...bloque, cambios: null },
      { ...bloque, cambios: {} },
      { ...bloque, cambios: ["lifecycle"] },
      { ...bloque, cambios: [{ seccion: "lifecycle.gates", id: "G7", resumen: "x" }] },
      { ...bloque, cambios: [{ seccion: "lifecycle.gates", id: "G7", accion: "anadido" }] },
      { ...bloque, cambios: [{ seccion: "lifecycle.gates", id: 7, accion: "anadido", resumen: "x" }] },
      { ...bloque, evidencia_referenciada: [{ ref: "x", verificada: false, detalle: 3 }] },
      { ...bloque, evidencia_referenciada: undefined },
      { ...bloque, evidencia_referenciada: { ref: "x", verificada: true } },
      { ...bloque, evidencia_referenciada: ["x"] },
      { ...bloque, evidencia_referenciada: [{ ref: "x" }] },
      { ...bloque, evidencia_referenciada: [{ ref: "x", verificada: "true" }] },
      { ...bloque, evidencia_referenciada: [{ ref: 3, verificada: true }] },
      { ...bloque, evidencia_referenciada: [{ ref: "", verificada: true }] },
      { ...bloque, evidencia_referenciada: [bloque.evidencia_referenciada[0], null] },
    ]) {
      assert.deepEqual(unreadableDraftBlocks({ ...payload, [key]: bad }), [key], `${key}: ${JSON.stringify(bad)}`);
    }
  }
  assert.deepEqual(
    unreadableDraftBlocks({ ...payload, acuerdos: 1, ciclo_vida: null, integracion: null }),
    ["integracion", "ciclo_vida", "acuerdos"],
    "orden fijo, detrás de los tres bloques de la fase 22",
  );
}

// Las reglas nuevas de la fase tienen texto en los dos idiomas (entrada en SYSTEM_RULES).
{
  const known = new Set<string>(SYSTEM_RULES);
  for (const code of [
    // Spec y gates (26-02, 26-03, 26-16).
    "lifecycle_plantilla_faltante",
    "lifecycle_plantilla_duplicada",
    "lifecycle_orden_plantilla",
    "lifecycle_gate_inexistente",
    "lifecycle_gate_duplicado_en_etapas",
    "lifecycle_etapa_desordenada",
    "lifecycle_control_posterior_al_producto",
    "lifecycle_regla_desconocida",
    "tarea_sin_componente",
    "tarea_nodo_inexistente",
    "especificacion_sin_nodo",
    "especificacion_nodo_no_hoja",
    "criterio_gate_pendiente",
    "criterio_gate_fallido",
    "criterio_ya_confirmado",
    "criterio_sin_evidencia",
    "evidencia_no_valida",
    "sin_confirmacion_vigente",
    "gate_previo_no_verde",
    "hallazgo_criterio_inexistente",
    "hallazgo_gate_retirado",
    "hallazgo_gate_movido",
    // Unidades construidas (26-04).
    "baseline_no_aprobada",
    "unidad_duplicada",
    "unidad_no_convertible",
    "resolucion_requiere_ecr",
    "desviacion_ya_resuelta",
    "sin_medicion",
    // Entrega, incidencias y tareas (26-06).
    "entrega_obligatorios_pendientes",
    "entrega_ya_cerrada",
    "entrega_sin_items",
    "incidencia_sin_modos",
    "incidencia_sin_requisitos",
    "incidencia_ya_cerrada",
    "incidencia_invalida",
    "tarea_ya_cerrada",
    "cierre_sin_responsable",
    // Acuerdos con proveedores (26-05).
    "especificacion_sin_alcance",
    "revision_superada",
    "sistema_inexistente",
    "evidencia_vacia",
    "dictamen_sin_evidencia",
  ]) {
    assert.ok(known.has(code), `falta ${code} en SYSTEM_RULES`);
    assert.equal(ruleCopyKey(code), `systems.rules.${code}`);
  }
  assert.equal(new Set(SYSTEM_RULES).size, SYSTEM_RULES.length, "sin reglas repetidas tras la fase 26");
}

console.log("systems-model: OK");
