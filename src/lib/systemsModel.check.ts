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
  CampaignMonitor,
  CampaignStatus,
  Gate,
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
} from "./systemsModel";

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

console.log("systems-model: OK");
