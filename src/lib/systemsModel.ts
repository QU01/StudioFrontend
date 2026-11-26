// Modelo puro de la vista Sistemas (fase 17; D-288, D-336, D-337, D-339, D-344, D-346, D-347).
//
// Sólo `import type` de `./systemsTypes`: nada de `@/`, React ni red, para que
// `scripts/check-systems-model.sh` lo compile aislado. Aquí vive el mapeo de campos que el
// UI-SPEC (§Estados y glifos) deja al planner; el vocabulario y la precedencia son contrato.

import type {
  CampaignEstado,
  CampaignMonitor,
  CampaignStatus,
  Cause,
  Gate,
  NeedJson,
  QuantityJson,
  SystemSpecJson,
  TpmElement,
  VcrmCaseRow,
  ValidationNeedRow,
  VcrmRow,
  Verdict,
} from "./systemsTypes";

// ── Formato ──────────────────────────────────────────────────────────────────

/** `9f3a…c21e` (4 + «…» + 4); «—» si no hay huella. */
export function truncHash(sha: string | null | undefined): string {
  if (!sha) return "—";
  if (sha.length <= 9) return sha;
  return `${sha.slice(0, 4)}…${sha.slice(-4)}`;
}

/** Número con el formato del idioma de la UI; «—» si es nulo o no finito. */
export function formatNumber(
  value: number | null | undefined,
  locale: "es" | "en",
  maximumFractionDigits = 4,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat(locale === "es" ? "es-ES" : "en-US", { maximumFractionDigits }).format(value);
}

// ── Esquema 1.1 (fase 19) ────────────────────────────────────────────────────

/** ¿La spec tiene necesidades, casos y decisiones? Sin versión declarada es 1.0. */
export function isSpec11(spec: Pick<SystemSpecJson, "sys_schema_version"> | null | undefined): boolean {
  return (spec?.sys_schema_version || "1.0") !== "1.0";
}

// ── Esquema 2.0 (fase 20) ────────────────────────────────────────────────────

/**
 * ¿La spec tiene misión, interesados, MoE, escenarios y casos de validación? Una 2.0 también es 1.1
 * (`isSpec11` sigue siendo cierto): las vistas 2.0 se deciden siempre con esta función (D-414).
 */
export function isSpec20(spec: Pick<SystemSpecJson, "sys_schema_version"> | null | undefined): boolean {
  return (spec?.sys_schema_version || "1.0") === "2.0";
}

/** Claves de `metadatos` que en 2.0 tienen sección propia; G1 avisa mientras sigan ahí (D-418). */
export const LEGACY_METADATA_KEYS = ["mision", "interesados", "conops"] as const;

/** Claves legacy presentes en `metadatos` de una spec 2.0, en el orden de `LEGACY_METADATA_KEYS`. */
export function legacyMetadataKeys(spec: SystemSpecJson | null | undefined): string[] {
  if (!spec || !isSpec20(spec)) return [];
  const meta = spec.metadatos;
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return [];
  return LEGACY_METADATA_KEYS.filter((k) => k in meta);
}

/**
 * Filas de la matriz por necesidad en el orden de lectura [C-5]: acordadas sin validar (las que
 * bloquean G6) → resto sin validar → validadas → retiradas; dentro de cada grupo, por `id`
 * ascendente. No muta la lista recibida.
 */
export function sortValidationNeeds<T extends Pick<ValidationNeedRow, "id" | "estado" | "estado_declarado">>(
  rows: readonly T[],
): T[] {
  const rank = (r: T): number => {
    if (r.estado === "retirada") return 3;
    if (r.estado === "validada") return 2;
    return r.estado_declarado === "acordado" ? 0 : 1;
  };
  return [...rows].sort((a, b) => rank(a) - rank(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Cobertura de una necesidad (D-398): cubierta si la enlaza algún requisito no retirado; sin cubrir
 * bloquea G1 si está acordada y avisa en los demás estados (nulo cuenta como `propuesto`). Las
 * retiradas no cuentan.
 */
export type NeedCoverageKind = "covered" | "blocking" | "warning" | "retired";

export interface NeedCoverageRow {
  need: NeedJson;
  /** Requisitos no retirados que la listan en `need_ids`, en el orden de la spec. */
  requirementIds: string[];
  coverage: NeedCoverageKind;
}

/** Cada necesidad con los requisitos que la cubren, en el orden de la spec. */
export function needCoverage(spec: SystemSpecJson): NeedCoverageRow[] {
  const byNeed = new Map<string, string[]>();
  for (const r of spec.requirements ?? []) {
    if (r.estado === "retirado") continue;
    for (const id of new Set(r.need_ids ?? [])) {
      const list = byNeed.get(id) ?? [];
      list.push(r.id);
      byNeed.set(id, list);
    }
  }
  return (spec.needs ?? []).map((need) => {
    const requirementIds = [...(byNeed.get(need.id) ?? [])];
    let coverage: NeedCoverageKind;
    if (need.estado === "retirado") coverage = "retired";
    else if (requirementIds.length > 0) coverage = "covered";
    else coverage = need.estado === "acordado" ? "blocking" : "warning";
    return { need, requirementIds, coverage };
  });
}

/**
 * Requisitos vivos con cantidad del caso `caseId`, en el orden de la spec. Con más de uno, un valor
 * medido no dice de cuál es: el servidor lo rechaza (`valor_ambiguo_en_caso`) y decide el veredicto.
 */
export function measurableRequirements(spec: SystemSpecJson | null | undefined, caseId: string): string[] {
  const ids = new Set(spec?.verifications?.find((v) => v.id === caseId)?.requirement_ids ?? []);
  return (spec?.requirements ?? [])
    .filter((r) => ids.has(r.id) && r.estado !== "retirado" && r.quantity != null)
    .map((r) => r.id);
}

/**
 * Reglas y causas de la 1.1 que la vista puede recibir (gates, VCRM, avisos y 422), todas con texto en
 * `systems.rules`: `i18n/systems.ts` las exige por tipo en los dos idiomas.
 */
export const SYSTEM_RULES = [
  // G1 y validación.
  "sin_necesidades",
  "traza_necesidad_huerfana",
  "traza_requisito_huerfano",
  "traza_requisito_sin_metodo",
  "traza_requisito_sin_verificacion",
  "traza_verificacion_sin_requisito",
  "traza_enlace_a_retirado",
  "traza_enlace_roto",
  "decision_propuesta_con_referencias",
  "id_duplicado",
  // G3 de un incumplimiento que no recoge otro gate.
  "requisito_incumplido",
  // Avisos de la VCRM.
  "evidencia_no_aplica",
  "evidencia_de_caso_cambiado",
  "evidencia_sin_valor",
  "veredicto_humano_contradicho",
  "valor_ambiguo_en_caso",
  "margen_no_aplica_igualdad",
  "sin_qoi_propia",
  // Herencia de campaña.
  "asignacion_distinta",
  // Causas de una fila o de un caso.
  "sin_actividad",
  "sin_evidencia_humana",
  "sin_hash_de_evidencia",
  "incumplido",
  "margen_insuficiente",
  "margen_limite_cero",
  "hijo_incumplido",
  "hijo_abierto",
  "qoi_provisional",
  "qoi_ausente",
  "presupuesto_no_verificable",
  "sin_contrato",
  "sin_candidato",
  "ruta_no_declarada",
  "ruta_ausente",
  "valor_no_numerico",
  "unidad_no_convertible",
  // 422 de migrar, validar, publicar, evidencia y dispensa.
  "version_no_publicable",
  "version_esquema_desconocida",
  "migracion_origen_no_1_0",
  "destino_incompleto",
  "spec_demasiado_grande",
  "spec_demasiado_anidado",
  "texto_no_codificable",
  "objetivo_retirado",
  "evidencia_en_caso_de_verificacion",
  "evidencia_objetivo_inexistente",
  "dispensa_sin_aviso",
  // Guarda de autoridad sobre lo que propone un agente (D-399).
  "autoridad_humana",
  // Fase 20 (2.0): procedencia, G1 2.0, fases inactivas, MoE, validación y G6.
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
] as const;

export type SystemRule = (typeof SYSTEM_RULES)[number];

const RULE_SET: ReadonlySet<string> = new Set(SYSTEM_RULES);

/** Clave i18n del texto de una regla; `null` si no tiene (se enseña el código del servidor). */
export function ruleCopyKey(regla: string | null | undefined): string | null {
  return regla && RULE_SET.has(regla) ? `systems.rules.${regla}` : null;
}

// ── Estado de los nodos del árbol (D-336) ────────────────────────────────────

export type NodeStatus = "bloqueado" | "fuera_tol" | "en_curso" | "verificado" | "sin_evidencia";

/** De mayor a menor precedencia: un nodo muestra el primero que tengan él o sus descendientes. */
export const STATUS_PRECEDENCE: readonly NodeStatus[] = [
  "bloqueado",
  "fuera_tol",
  "en_curso",
  "verificado",
  "sin_evidencia",
];

/** Descendientes de `nodeId` (sin incluirlo), a prueba de ciclos. */
export function descendants(spec: SystemSpecJson, nodeId: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const n of spec.product_tree ?? []) {
    if (!n.parent_id) continue;
    const list = children.get(n.parent_id) ?? [];
    list.push(n.id);
    children.set(n.parent_id, list);
  }
  const out = new Set<string>();
  const stack = [...(children.get(nodeId) ?? [])];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    if (id === nodeId || out.has(id)) continue;
    out.add(id);
    stack.push(...(children.get(id) ?? []));
  }
  return out;
}

function rank(s: NodeStatus): number {
  return STATUS_PRECEDENCE.indexOf(s);
}

/** Interfaz de un `campo` `residuales[IF.var]`: lo que hay antes del último punto. */
function residualInterface(campo: string): string | null {
  const m = /^residuales\[([^\]]+)\]/.exec(campo);
  if (!m) return null;
  const inner = m[1];
  const dot = inner.lastIndexOf(".");
  return dot > 0 ? inner.slice(0, dot) : inner;
}

/**
 * Estado propio y mostrado de cada nodo (UI-SPEC §Estados):
 * - bloqueado: una fila VCRM con `falla` lo incluye en `nodos`, o una causa de un gate `blocked`
 *   apunta (vía `causeTargets`) a un requisito o derivado cuyos nodos lo incluyen;
 * - fuera_tol: una causa `interfaz_no_convergida` nombra una interfaz en la que participa;
 * - en_curso: la iteración viva lo trae `en_curso`;
 * - verificado: tiene al menos una fila VCRM y todas dan `pasa`;
 * - sin_evidencia: lo demás.
 * `shown` es el de mayor precedencia entre el propio y el de todos sus descendientes.
 */
export function nodeStatuses(
  spec: SystemSpecJson,
  verdict: Verdict | null,
  live: CampaignMonitor | null,
): Record<string, { own: NodeStatus; shown: NodeStatus }> {
  const rows = verdict?.vcrm?.filas ?? [];
  const gates = verdict?.gates ?? [];
  const nodeIds = new Set((spec.product_tree ?? []).map((n) => n.id));
  const reqNodes = new Map<string, string[]>();
  for (const r of spec.requirements ?? []) reqNodes.set(r.id, r.allocated_to ?? []);
  const rowNodes = new Map<string, string[]>();
  for (const r of rows) rowNodes.set(r.id, r.nodos ?? []);
  const ctx = {
    requirementIds: new Set(reqNodes.keys()),
    vcrmRowIds: new Set(rowNodes.keys()),
    nodeIds,
  };

  const blocked = new Set<string>();
  const outOfTol = new Set<string>();
  for (const r of rows) {
    if (r.estado === "falla") for (const n of r.nodos ?? []) blocked.add(n);
  }
  const interfaces = new Map((spec.interfaces ?? []).map((i) => [i.id, i]));
  for (const g of gates) {
    for (const c of g.causas ?? []) {
      if (c.regla === "interfaz_no_convergida") {
        const ifId = residualInterface(c.campo);
        const itf = ifId ? interfaces.get(ifId) : undefined;
        if (itf) {
          outOfTol.add(itf.from_node);
          outOfTol.add(itf.to_node);
        }
      }
      if (g.estado !== "blocked") continue;
      const t = causeTargets(c, ctx);
      for (const n of t.requirementId ? reqNodes.get(t.requirementId) ?? [] : []) blocked.add(n);
      for (const n of t.vcrmRowId ? rowNodes.get(t.vcrmRowId) ?? [] : []) blocked.add(n);
      if (t.requirementId && !t.vcrmRowId) {
        for (const n of rowNodes.get(t.requirementId) ?? []) blocked.add(n);
      }
    }
  }
  const running = new Set(
    (live?.iteracion_en_curso?.hojas ?? []).filter((h) => h.estado === "en_curso").map((h) => h.node_id),
  );

  const own: Record<string, NodeStatus> = {};
  for (const id of nodeIds) {
    if (blocked.has(id)) own[id] = "bloqueado";
    else if (outOfTol.has(id)) own[id] = "fuera_tol";
    else if (running.has(id)) own[id] = "en_curso";
    else {
      const mine = rows.filter((r) => (r.nodos ?? []).includes(id));
      own[id] = mine.length > 0 && mine.every((r) => r.estado === "pasa") ? "verificado" : "sin_evidencia";
    }
  }

  const out: Record<string, { own: NodeStatus; shown: NodeStatus }> = {};
  for (const id of nodeIds) {
    let shown = own[id];
    for (const d of descendants(spec, id)) {
      const s = own[d];
      if (s && rank(s) < rank(shown)) shown = s;
    }
    out[id] = { own: own[id], shown };
  }
  return out;
}

// ── Trazabilidad padre→hijo (D-337) ──────────────────────────────────────────

export interface TraceRow {
  id: string;
  texto: string;
  metodo: string | null;
  origen: "manual" | "derivado";
  nodos: string[];
  parentId: string | null;
  childIds: string[];
  vcrm: VcrmRow | null;
}

/** Requisitos de la spec más los derivados de la VCRM (`origen !== "manual"`), con sus hijos. */
export function requirementTrace(
  spec: SystemSpecJson,
  vcrmRows: VcrmRow[] | null,
): { rows: TraceRow[]; byId: Map<string, TraceRow> } {
  const vcrmById = new Map((vcrmRows ?? []).map((r) => [r.id, r]));
  const rows: TraceRow[] = [];
  const byId = new Map<string, TraceRow>();
  for (const r of spec.requirements ?? []) {
    if (byId.has(r.id)) continue;
    const row: TraceRow = {
      id: r.id,
      texto: r.texto,
      metodo: r.metodo ?? null,
      origen: "manual",
      nodos: [...(r.allocated_to ?? [])],
      parentId: r.parent_id ?? null,
      childIds: [],
      vcrm: vcrmById.get(r.id) ?? null,
    };
    rows.push(row);
    byId.set(row.id, row);
  }
  for (const v of vcrmRows ?? []) {
    if (v.origen === "manual" || byId.has(v.id)) continue;
    const row: TraceRow = {
      id: v.id,
      texto: v.texto,
      metodo: v.metodo ?? null,
      origen: "derivado",
      nodos: [...(v.nodos ?? [])],
      parentId: v.parent_id ?? null,
      childIds: [],
      vcrm: v,
    };
    rows.push(row);
    byId.set(row.id, row);
  }
  for (const row of rows) {
    if (row.parentId) byId.get(row.parentId)?.childIds.push(row.id);
  }
  return { rows, byId };
}

/** Filas de un nodo: todas en la raíz; si no, las que lo incluyen en `nodos`. */
export function rowsForNode(
  trace: { rows: TraceRow[] },
  nodeId: string,
  rootId: string | null,
): TraceRow[] {
  if (nodeId === rootId) return trace.rows;
  return trace.rows.filter((r) => r.nodos.includes(nodeId));
}

/** Nodo al que navegar desde una fila: el primero de `nodos`. */
export function homeNode(row: TraceRow): string | null {
  return row.nodos[0] ?? null;
}

// ── Destinos de las causas de un gate (D-344) ────────────────────────────────

/** Ids que existen; los de 1.1 son opcionales (sin ellos esas causas no tienen destino). */
export interface CauseContext {
  requirementIds: Set<string>;
  vcrmRowIds: Set<string>;
  nodeIds: Set<string>;
  needIds?: Set<string>;
  verificationIds?: Set<string>;
  decisionIds?: Set<string>;
  // 2.0 (opcionales: sin ellos esas causas no tienen destino de fila).
  stakeholderIds?: Set<string>;
  moeIds?: Set<string>;
  scenarioIds?: Set<string>;
  validationIds?: Set<string>;
}

/**
 * ¿El contexto es de una spec 2.0? Lo dice la presencia de algún conjunto de ids 2.0 (el llamador
 * sólo los pone bajo `isSpec20`), igual que los opcionales de la 1.1. Sin ellos, `mission`,
 * `metadatos` y las secciones 2.0 no tienen destino: una 1.1 no las emite.
 */
function isContext20(ctx: CauseContext): boolean {
  return !!(ctx.stakeholderIds || ctx.moeIds || ctx.scenarioIds || ctx.validationIds);
}

/** Sección 2.0 a abrir cuando la causa nombra la sección entera (`sin_interesados`, `sin_moes`…). */
export type CauseSection20 = "mission" | "stakeholders" | "moes" | "scenarios" | "validations" | "metadatos";

export interface CauseTargets {
  requirementId?: string;
  vcrmRowId?: string;
  nodeId?: string;
  needId?: string;
  verificationId?: string;
  decisionId?: string;
  // 2.0
  stakeholderId?: string;
  moeId?: string;
  scenarioId?: string;
  validationId?: string;
  section?: CauseSection20;
}

const SECTIONS_20: ReadonlySet<string> = new Set(["mission", "stakeholders", "moes", "scenarios", "validations", "metadatos"]);

/** Destinos de una causa; sólo los que existen en la spec o en la VCRM. */
export function causeTargets(cause: Pick<Cause, "campo"> & Partial<Cause>, ctx: CauseContext): CauseTargets {
  const campo = cause.campo ?? "";
  if (isContext20(ctx)) {
    // `mission`, `mission.source`, `stakeholders`, `metadatos`… : la sección entera.
    const head = /^([a-z_]+)(?:$|\.)/.exec(campo);
    if (head && SECTIONS_20.has(head[1])) return { section: head[1] as CauseSection20 };
    const m20 = /^(stakeholders|moes|scenarios|validations)\[([^\]]+)\]/.exec(campo);
    if (m20) {
      const [, kind20, id20] = m20;
      const t: CauseTargets = { section: kind20 as CauseSection20 };
      if (kind20 === "stakeholders" && ctx.stakeholderIds?.has(id20)) t.stakeholderId = id20;
      if (kind20 === "moes" && ctx.moeIds?.has(id20)) t.moeId = id20;
      if (kind20 === "scenarios" && ctx.scenarioIds?.has(id20)) t.scenarioId = id20;
      if (kind20 === "validations" && ctx.validationIds?.has(id20)) t.validationId = id20;
      return t;
    }
  }
  const m =
    /^(requirements|derivados|product_tree|hojas|tpm|needs|verifications|decisions)\[([^\]]+)\]/.exec(campo);
  if (!m) return {};
  const [, kind, id] = m;
  const out: CauseTargets = {};
  if (kind === "product_tree" || kind === "hojas") {
    if (ctx.nodeIds.has(id)) out.nodeId = id;
    return out;
  }
  if (kind === "needs") {
    if (ctx.needIds?.has(id)) out.needId = id;
    return out;
  }
  if (kind === "verifications") {
    if (ctx.verificationIds?.has(id)) out.verificationId = id;
    return out;
  }
  if (kind === "decisions") {
    if (ctx.decisionIds?.has(id)) out.decisionId = id;
    return out;
  }
  if (kind === "derivados") {
    if (ctx.vcrmRowIds.has(id)) out.vcrmRowId = id;
    return out;
  }
  if (ctx.requirementIds.has(id)) out.requirementId = id;
  // tpm[..]: un KPP es un requisito, pero un presupuesto sólo existe como fila de la VCRM.
  if (kind === "tpm" && ctx.vcrmRowIds.has(id)) out.vcrmRowId = id;
  return out;
}

// ── VCRM ─────────────────────────────────────────────────────────────────────

export type VcrmResultKind = "cumple" | "no_cumple" | "sin_evidencia" | "no_evaluable";

export function vcrmResultKind(row: Pick<VcrmRow, "estado">): VcrmResultKind {
  switch (row.estado) {
    case "pasa":
      return "cumple";
    case "falla":
      return "no_cumple";
    case "no_evaluable":
      return "no_evaluable";
    default:
      return "sin_evidencia";
  }
}

/** ¿El requisito de la fila tiene cantidad? Lo dice `op`, porque la fila no trae `quantity`. */
export function vcrmRowHasQuantity(row: Pick<VcrmRow, "quantity" | "op">): boolean {
  return row.quantity != null || row.op != null;
}

/** Métodos sin cantidad que se cierran con evidencia humana (inspección, ensayo, demostración). */
const HUMAN_METHODS = new Set(["I", "T", "D"]);

export type EvidenceAction = "record" | "replace" | "defaultOnly" | null;

/** ¿La fila ya se juzga con evidencia humana? Entonces una entrada nueva la sustituye (A8). */
export function hasHumanEvidence(row: Pick<VcrmRow, "actividad">): boolean {
  return (row.actividad ?? []).some((a) => a.tipo === "humana");
}

/**
 * ¿Se puede registrar evidencia humana sobre esta fila? (reconciliación 4 de 17-09).
 * Sí si está abierta o si no tiene cantidad y su método es I, T o D; nunca si tiene casos de
 * verificación, porque entonces va a uno de ellos (D-401) y el servidor da 422. Un derivado sólo es objetivo
 * válido con la asignación del veredicto sin `campaign_id` (D-313): con otra campaña elegida se
 * explica y se ofrece volver a la automática.
 *
 * Una fila ya cerrada con evidencia humana (cumple, no cumple o no evaluable) devuelve «replace»:
 * nada se borra, pero una entrada nueva sobre el mismo objetivo sustituye a la vigente (A8), y sin
 * esta acción un valor o una unidad mal escritos no tenían arreglo desde la interfaz.
 */
export function evidenceAction(
  row: Pick<VcrmRow, "estado" | "quantity" | "op" | "metodo" | "origen" | "casos" | "actividad">,
  campaigns: { evaluatedCampaignId: string | null; autoCampaignId: string | null },
): EvidenceAction {
  if (row.casos && row.casos.length > 0) return null;
  const method = (row.metodo ?? "").toUpperCase();
  const needs = row.estado === "abierto" || (!vcrmRowHasQuantity(row) && HUMAN_METHODS.has(method));
  const kind: EvidenceAction = needs ? "record" : hasHumanEvidence(row) ? "replace" : null;
  if (kind === null) return null;
  if (row.origen === "manual") return kind;
  const isDefault =
    campaigns.evaluatedCampaignId === null || campaigns.evaluatedCampaignId === campaigns.autoCampaignId;
  return isDefault ? kind : "defaultOnly";
}

/**
 * Objetivo de la evidencia humana de un caso (D-401): el propio caso si es `T`, `I` o `D`, o `A` sin
 * cantidad. Un caso `A` con cantidad lo juzgan los checks de la campaña: `null`.
 */
export function vcrmCaseEvidenceTarget(
  row: Pick<VcrmRow, "quantity" | "op">,
  caso: Pick<VcrmCaseRow, "id" | "metodo">,
): string | null {
  return caso.metodo === "A" && vcrmRowHasQuantity(row) ? null : caso.id;
}

/** ¿Alguna dispensa de los gates cita `[reqId]` en su `campo`? */
export function isWaivedRequirement(reqId: string, gates: Gate[]): boolean {
  const needle = `[${reqId}]`;
  return gates.some((g) => (g.dispensas ?? []).some((d) => typeof d.campo === "string" && d.campo.includes(needle)));
}

// ── TPM (D-288, D-339) ───────────────────────────────────────────────────────

export type TpmState = "sin_dato" | "fuera_limite" | "margen_bajo" | "en_margen";

/**
 * ¿`margen` es absoluto? `adapters.evaluate` lo da relativo al límite salvo cuando el límite vale 0:
 * entonces es absoluto, en la unidad de la cantidad (WR-06). El límite es `umbral` en un KPP y
 * `tope` en un presupuesto, ya en la unidad del elemento.
 */
export function tpmMarginIsAbsolute(t: Pick<TpmElement, "tipo" | "umbral" | "tope">): boolean {
  return (t.tipo === "kpp" ? t.umbral : t.tope) === 0;
}

export function tpmState(t: TpmElement, vcrmRows: VcrmRow[]): TpmState {
  if (t.en_banda === null || t.en_banda === undefined) return "sin_dato";
  if (t.en_banda === false) return "fuera_limite";
  const low = vcrmRows.some(
    (r) =>
      r.causa === "margen_insuficiente" &&
      (t.tipo === "presupuesto" ? r.budget_id === t.id || r.id === t.id : r.id === t.id),
  );
  return low ? "margen_bajo" : "en_margen";
}

// ── Gates ────────────────────────────────────────────────────────────────────

export function gateDisplay(g: Pick<Gate, "estado">): "pasa" | "bloqueado" | "pendiente" {
  if (g.estado === "pasa") return "pasa";
  if (g.estado === "blocked") return "bloqueado";
  return "pendiente";
}

export function firstNotGreen(gates: Gate[]): string | null {
  return gates.find((g) => g.estado !== "pasa")?.gate ?? null;
}

/** Resumen de un veredicto que el catálogo cachea por versión y campaña. */
export type VerdictSummary = {
  firstNotGreen: string | null;
  hasCampaign: boolean;
  aprobable: boolean;
};

export function summarizeVerdict(v: Verdict): VerdictSummary {
  return { firstNotGreen: firstNotGreen(v.gates ?? []), hasCampaign: v.campana != null, aprobable: v.aprobable === true };
}

// ── Firma (D-347) ────────────────────────────────────────────────────────────

export type SignReason =
  | null
  | { kind: "approved" }
  | { kind: "noCampaign" }
  | { kind: "gate"; gate: string }
  | { kind: "loading" };

/**
 * ¿Se puede firmar? Aprobada si hay una vigente; un gate no verde manda sobre la falta de campaña
 * que cierra; firmable sólo con `aprobable === true`. Un veredicto no aprobable con todos los gates
 * verdes y campaña que cierra (p. ej. uno simulado) sale con `canSign` falso y `reason` nulo.
 */
export function signAvailability(v: Verdict | null): { canSign: boolean; reason: SignReason } {
  if (!v) return { canSign: false, reason: { kind: "loading" } };
  if (v.aprobacion?.vigente) return { canSign: false, reason: { kind: "approved" } };
  const gate = firstNotGreen(v.gates ?? []);
  if (gate) return { canSign: false, reason: { kind: "gate", gate } };
  if (!v.campana || v.campana.rol !== "cierra") return { canSign: false, reason: { kind: "noCampaign" } };
  if (v.aprobable === true) return { canSign: true, reason: null };
  return { canSign: false, reason: null };
}

// ── Selector de campañas (D-346) ─────────────────────────────────────────────

export type CampaignEligibility = "valida" | "diagnostico" | "no_elegible";

export interface CampaignOption {
  id: string;
  estado: CampaignEstado;
  eligibility: CampaignEligibility;
  latestValid: boolean;
  disabled: boolean;
  reason: string | null;
}

/** Una campaña de diagnóstico se puede elegir para ver su veredicto, pero no firma. */
export function campaignOption(
  row: CampaignStatus,
  ctx: {
    autoCampaignId: string | null;
    autoRole: string | null;
    descartadas: { campaign_id: string; regla: string; mensaje: string }[];
  },
): CampaignOption {
  const base = {
    id: row.campaign_id,
    estado: row.estado,
    latestValid: row.campaign_id === ctx.autoCampaignId && ctx.autoRole === "cierra",
  };
  const discarded = ctx.descartadas.find((d) => d.campaign_id === row.campaign_id);
  if (discarded) {
    return { ...base, latestValid: false, eligibility: "no_elegible", disabled: true, reason: discarded.mensaje };
  }
  if (row.estado === "convergió") return { ...base, eligibility: "valida", disabled: false, reason: null };
  if (row.estado === "no_convergió") return { ...base, eligibility: "diagnostico", disabled: false, reason: null };
  return { ...base, latestValid: false, eligibility: "no_elegible", disabled: true, reason: null };
}

// ── Estado de una campaña ────────────────────────────────────────────────────

export type CampaignStateKind =
  | "en_curso"
  | "convergida"
  | "tope_iteraciones"
  | "tope_corridas"
  | "estancada"
  | "sin_candidato"
  | "no_convergida"
  | "interrumpida"
  | "cancelada"
  | "error";

const STOP_RULES = new Set(["tope_iteraciones", "tope_corridas", "estancada", "sin_candidato"]);

export function campaignStateKind(status: Pick<CampaignStatus, "estado" | "causas">): CampaignStateKind {
  switch (status.estado) {
    case "en_cola":
    case "en_marcha":
      return "en_curso";
    case "convergió":
      return "convergida";
    case "no_convergió": {
      const stop = (status.causas ?? []).find((c) => STOP_RULES.has(c.regla));
      return stop ? (stop.regla as CampaignStateKind) : "no_convergida";
    }
    case "interrumpida":
      return "interrumpida";
    case "cancelada":
      return "cancelada";
    default:
      return "error";
  }
}

export function isTerminalCampaign(estado: CampaignEstado): boolean {
  return estado !== "en_cola" && estado !== "en_marcha";
}

// ── Textos y tonos ───────────────────────────────────────────────────────────

/** «{qoi u output_path} {op} {valor} {unidad}» y «± {tol}» si hay tolerancia. */
export function quantityText(q: QuantityJson | null | undefined, locale: "es" | "en"): string {
  if (!q) return "—";
  const parts = [q.qoi || q.output_path || "", q.op, formatNumber(q.value, locale), q.unit ?? ""];
  let text = parts.filter((p) => p !== "").join(" ");
  if (q.tol !== null && q.tol !== undefined && Number.isFinite(q.tol)) {
    text += ` ± ${formatNumber(q.tol, locale)}`;
  }
  return text;
}

/** Residual normalizado (× tol): > 1 aviso, ≤ 1 bien, nulo neutro. */
export function residualTone(r: number | null | undefined): "warning" | "success" | "neutral" {
  if (r === null || r === undefined || !Number.isFinite(r)) return "neutral";
  return r > 1 ? "warning" : "success";
}
