// Modelo puro de la vista Sistemas (fase 17; D-288, D-336, D-337, D-339, D-344, D-346, D-347).
//
// Sólo `import type` de `./systemsTypes`: nada de `@/`, React ni red, para que
// `scripts/check-systems-model.sh` lo compile aislado. Aquí vive el mapeo de campos que el
// UI-SPEC (§Estados y glifos) deja al planner; el vocabulario y la precedencia son contrato.

import type {
  ArchitectureAllocationJson,
  ArchitectureChainJson,
  ArchitectureCoverageSummary,
  ArchitectureNamedRef,
  ArchitectureRequirementTrace,
  AuditSeverity,
  BoundaryFunctionFlowJson,
  CampaignEstado,
  CampaignMonitor,
  CampaignStatus,
  CanonicalFunctionFlowJson,
  Cause,
  ExternalComponentJson,
  FunctionFlowJson,
  Gate,
  ImpactLabel,
  InterfaceJson,
  LogicalElementJson,
  NeedJson,
  PortJson,
  ProductNodeJson,
  QuantityJson,
  RelationType,
  RequirementJson,
  ResidualRow,
  SystemFunctionJson,
  SystemSpecJson,
  TipoFlujo,
  TpmElement,
  TraceEndpoint,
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
  // Fase 21 (2.0): arquitectura funcional y lógica — G2 no dispensable y P2.
  "funcion_sin_asignar",
  "componente_sin_funcion",
  "ciclo_jerarquia",
  "parent_inexistente",
  "flujo_autorreferencia",
  "asignacion_tipo_invalido",
  "asignacion_duplicada",
  // Fase 22 (2.0): puertos e interfaces tipadas, hojas sin modelo e integración (SYS-52..SYS-55).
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
  // Fase 23 (2.0): comportamiento por modos y estados, escenarios y campaña multipunto (SYS-56..SYS-59).
  // P2 y avisos de `app/systems/behavior.py` (23-01).
  "modo_inalcanzable",
  "transicion_sin_disparador",
  "modo_sin_requisitos",
  "funcion_activa_sin_componente",
  "modo_inicial_faltante",
  "modo_inicial_duplicado",
  "escenario_tramo_sin_camino",
  "funcion_modo_fuera_de_padre",
  "requisito_modo_sin_funcion",
  // Plan, puertas y veredicto multipunto (23-03/23-04, D-475, D-476, pregunta abierta 1 resuelta).
  "modo_sin_evidencia",
  "cobertura_parcial",
  "sin_modos_cuantitativos",
  // Fase 24 (2.0): traza tipada, contratos de hooks, auditoría e intercambio (SYS-60..SYS-63).
  // Relaciones (24-01); `traza_enlace_a_retirado` e `id_duplicado` ya están arriba.
  "relacion_extremo_inexistente",
  "relacion_extremo_ambiguo",
  "relacion_seccion_invalida",
  "relacion_autorreferencia",
  "relacion_duplicada",
  "relacion_inusual",
  "relacion_redundante",
  "ciclo_relaciones",
  // Contratos de hooks (24-02, 24-03).
  "hook_sin_contrato",
  "hook_contrato_incompleto",
  "hook_contrato_duplicado",
  "hook_senal_inexistente",
  "hook_contrato_sin_codigo",
  "hook_senal_probable_no_declarada",
  "hook_senal_sin_uso",
  "hook_senal_unidad_incompatible",
  // Auditoría de la traza (24-04, D-494).
  "auditoria_elemento_huerfano",
  "auditoria_cadena_incompleta",
  "auditoria_cobertura_insuficiente",
  "auditoria_ciclo_justificado",
  "auditoria_relacion_fuera_de_matriz",
  // Búsqueda del elemento en traza e impacto (24-04, 24-05) y nota de la vista de traza.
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
  // Exportación SysML v2 (24-08).
  "sysml_requiere_2_0",
  "baseline_sin_fecha",
] as const;

export type SystemRule = (typeof SYSTEM_RULES)[number];

const RULE_SET: ReadonlySet<string> = new Set(SYSTEM_RULES);

/** Clave i18n del texto de una regla; `null` si no tiene (se enseña el código del servidor). */
export function ruleCopyKey(regla: string | null | undefined): string | null {
  return regla && RULE_SET.has(regla) ? `systems.rules.${regla}` : null;
}

// ── Vocabularios de la fase 24 (traza, impacto y auditoría) ──────────────────

/** Los siete tipos de relación del esquema 2.0, en el orden de `TipoRelacion` (`qse_core/spec20.py`). */
export const RELATION_TYPES = ["deriva", "refina", "satisface", "verifica", "valida", "asigna", "traza"] as const satisfies readonly RelationType[];

/** Etiquetas de impacto de más a menos cierta (`impact.ETIQUETAS`, D-486). */
export const IMPACT_LABELS = ["directo", "indirecto", "potencial"] as const satisfies readonly ImpactLabel[];

/** Severidades de la auditoría de más a menos grave (`trace_view.SEVERIDADES`, D-495). */
export const AUDIT_SEVERITIES = ["bloquea", "aviso", "info"] as const satisfies readonly AuditSeverity[];

/**
 * Clave estable de un elemento de la traza: `(seccion, id)` como JSON de un par, así un id de pseudosección
 * con `:` o `.` (`'<nodo>:<ruta>'`) nunca choca con otra partición de sección e id.
 */
export function traceKey(seccion: string, id: string): string {
  return JSON.stringify([seccion, id]);
}

/**
 * Clave estable de una arista: `(tipo, origen, destino)`, la misma identidad que da
 * `relations.resolve_relations` (una arista por terna). No usa `id`: es `null` en las implícitas.
 */
export function relationKey(relation: { tipo: string; source: TraceEndpoint; target: TraceEndpoint }): string {
  return JSON.stringify([relation.tipo, relation.source.seccion, relation.source.id, relation.target.seccion, relation.target.id]);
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
  // 2.0, fase 21.
  functionIds?: Set<string>;
  logicalElementIds?: Set<string>;
}

/**
 * ¿El contexto es de una spec 2.0? Lo dice la presencia de algún conjunto de ids 2.0 (el llamador
 * sólo los pone bajo `isSpec20`), igual que los opcionales de la 1.1. Sin ellos, `mission`,
 * `metadatos` y las secciones 2.0 no tienen destino: una 1.1 no las emite.
 */
function isContext20(ctx: CauseContext): boolean {
  return !!(
    ctx.stakeholderIds ||
    ctx.moeIds ||
    ctx.scenarioIds ||
    ctx.validationIds ||
    ctx.functionIds ||
    ctx.logicalElementIds
  );
}

/**
 * Sección 2.0 a abrir cuando la causa nombra la sección entera (`sin_interesados`, `sin_moes`…).
 * `architecture` (fase 21) recoge `functions[..]`, `logical_elements[..]`, `allocations_arch[..]` y el
 * `componente_sin_funcion` de G2 sobre `product_tree[..]`.
 */
export type CauseSection20 =
  | "mission"
  | "stakeholders"
  | "moes"
  | "scenarios"
  | "validations"
  | "metadatos"
  | "architecture";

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
  functionId?: string;
  logicalElementId?: string;
  section?: CauseSection20;
}

const ARCH_SECTIONS_RE = /^(functions|logical_elements|allocations_arch)(?:\[([^\]]+)\])?(?:$|[.[])/;

const SECTIONS_20: ReadonlySet<string> = new Set(["mission", "stakeholders", "moes", "scenarios", "validations", "metadatos"]);

/** Destinos de una causa; sólo los que existen en la spec o en la VCRM. */
export function causeTargets(cause: Pick<Cause, "campo"> & Partial<Cause>, ctx: CauseContext): CauseTargets {
  const campo = cause.campo ?? "";
  if (isContext20(ctx)) {
    // Fase 21: lo de la arquitectura abre su pestaña, con la fila si existe.
    const arch = ARCH_SECTIONS_RE.exec(campo);
    if (arch) {
      const [, kindA, idA] = arch;
      const t: CauseTargets = { section: "architecture" };
      if (kindA === "functions" && idA !== undefined && ctx.functionIds?.has(idA)) t.functionId = idA;
      if (kindA === "logical_elements" && idA !== undefined && ctx.logicalElementIds?.has(idA)) {
        t.logicalElementId = idA;
      }
      return t;
    }
    if (cause.regla === "componente_sin_funcion") {
      const leaf = /^product_tree\[([^\]]+)\]/.exec(campo);
      if (leaf) {
        const t: CauseTargets = { section: "architecture" };
        if (ctx.nodeIds.has(leaf[1])) t.nodeId = leaf[1];
        return t;
      }
    }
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

// ── Arquitectura funcional y lógica (fase 21; SYS-48..SYS-50, D-431..D-438) ──
//
// Espejo en el cliente de `backend/app/services/systems/architecture.py`, para que el borrador
// enseñe lo mismo que dirá el servidor antes de validar:
// - funciones y elementos lógicos vigentes: sin `estado: "retirado"`; ante ids repetidos manda la
//   primera aparición (después de quitar los retirados);
// - un `parent_id` propio, inexistente o retirado cuenta como sin padre (raíz);
// - hoja funcional = función vigente sin hijas vigentes; hoja física = nodo con `component`;
// - sólo cubren las cadenas `function → logical_element → product_node` con el mismo elemento
//   lógico y el nodo hoja: asignar a un conjunto no cubre sus hojas (D-432).
// Todos los recorridos son iterativos con conjunto de visitados (T-21-16): un borrador puede traer
// ciclos de `parent_id` y no puede tumbar la pestaña con un desbordamiento de pila. Nada muta sus
// entradas.

function isRetiredState(x: { estado?: string | null }): boolean {
  return x.estado === "retirado";
}

function firstById<T extends { id: string }>(
  items: readonly T[] | null | undefined,
  keep: (x: T) => boolean = () => true,
): Map<string, T> {
  const out = new Map<string, T>();
  for (const it of items ?? []) {
    if (keep(it) && !out.has(it.id)) out.set(it.id, it);
  }
  return out;
}

function normFlowName(nombre: string): string {
  return nombre.trim().toLowerCase();
}

interface FunctionTree {
  byId: Map<string, SystemFunctionJson>;
  children: Map<string, string[]>;
  leaves: string[];
  leafSet: Set<string>;
}

function buildFunctionTree(functions: readonly SystemFunctionJson[] | null | undefined): FunctionTree {
  const byId = firstById(functions, (f) => !isRetiredState(f));
  const children = new Map<string, string[]>();
  for (const [id, f] of byId) {
    const p = f.parent_id;
    if (p !== null && p !== undefined && p !== id && byId.has(p)) {
      const list = children.get(p) ?? [];
      list.push(id);
      children.set(p, list);
    }
  }
  const leaves = [...byId.keys()].filter((id) => !children.has(id));
  return { byId, children, leaves, leafSet: new Set(leaves) };
}

function validParent(tree: FunctionTree, id: string): string | null {
  const p = tree.byId.get(id)?.parent_id;
  return p !== null && p !== undefined && p !== id && tree.byId.has(p) ? p : null;
}

/** Hojas vigentes de la rama de `fid` (`[fid]` si es hoja), en orden de declaración. */
function leavesOf(tree: FunctionTree, fid: string): string[] {
  if (!tree.byId.has(fid)) return [];
  if (tree.leafSet.has(fid)) return [fid];
  const seen = new Set([fid]);
  const found = new Set<string>();
  const stack = [fid];
  while (stack.length > 0) {
    const cur = stack.pop() as string;
    for (const kid of tree.children.get(cur) ?? []) {
      if (seen.has(kid)) continue;
      seen.add(kid);
      if (tree.leafSet.has(kid)) found.add(kid);
      else stack.push(kid);
    }
  }
  return tree.leaves.filter((h) => found.has(h));
}

/** Fila del árbol funcional que comparten el diagrama y la matriz (D-435, D-438). */
export interface FunctionTreeRow {
  fn: SystemFunctionJson;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
}

/**
 * Funciones visibles en orden DFS (D-438): sin nada expandido, sólo las de primer nivel; expandir una
 * rama enseña sus hijas directas y conserva el estado de las demás. Son raíz las funciones vigentes
 * sin padre válido; los miembros de un ciclo de `parent_id` guardado (que no cuelgan de ninguna raíz)
 * salen también como raíz, para que el borrador se pueda ver y arreglar.
 */
export function visibleFunctionsForTree(
  functions: readonly SystemFunctionJson[] | null | undefined,
  expandedIds: ReadonlySet<string>,
): FunctionTreeRow[] {
  const tree = buildFunctionTree(functions);
  const order = [...tree.byId.keys()];
  const reached = new Set<string>();
  const mark = (rootId: string) => {
    const stack = [rootId];
    while (stack.length > 0) {
      const id = stack.pop() as string;
      if (reached.has(id)) continue;
      reached.add(id);
      stack.push(...(tree.children.get(id) ?? []));
    }
  };
  const roots = new Set<string>();
  for (const id of order) {
    if (validParent(tree, id) === null) {
      roots.add(id);
      mark(id);
    }
  }
  for (const id of order) {
    if (!reached.has(id)) {
      roots.add(id);
      mark(id);
    }
  }

  const rows: FunctionTreeRow[] = [];
  const visited = new Set<string>();
  for (const rootId of order) {
    if (!roots.has(rootId) || visited.has(rootId)) continue;
    const stack: Array<[string, number]> = [[rootId, 0]];
    while (stack.length > 0) {
      const [id, depth] = stack.pop() as [string, number];
      if (visited.has(id)) continue;
      visited.add(id);
      const kids = tree.children.get(id) ?? [];
      const expanded = kids.length > 0 && expandedIds.has(id);
      rows.push({ fn: tree.byId.get(id) as SystemFunctionJson, depth, hasChildren: kids.length > 0, expanded });
      if (expanded) {
        for (let i = kids.length - 1; i >= 0; i--) {
          if (!visited.has(kids[i])) stack.push([kids[i], depth + 1]);
        }
      }
    }
  }
  return rows;
}

/** Descendientes vigentes de `rootId` (sin incluirlo), a prueba de ciclos. */
export function functionDescendants(
  functions: readonly SystemFunctionJson[] | null | undefined,
  rootId: string,
): Set<string> {
  const tree = buildFunctionTree(functions);
  const out = new Set<string>();
  const stack = [...(tree.children.get(rootId) ?? [])];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    if (id === rootId || out.has(id)) continue;
    out.add(id);
    stack.push(...(tree.children.get(id) ?? []));
  }
  return out;
}

/** Hojas vigentes de la rama de `functionId` (`[functionId]` si es hoja; `[]` si no es vigente). */
export function functionLeafIds(
  functions: readonly SystemFunctionJson[] | null | undefined,
  functionId: string,
): string[] {
  return leavesOf(buildFunctionTree(functions), functionId);
}

/** Flujo interno para el diagrama; `rolledUp` = viene de una rama plegada (no se borra desde aquí). */
export interface ClientFunctionFlow extends CanonicalFunctionFlowJson {
  rolledUp: boolean;
}

export interface ClientBoundaryFlow extends BoundaryFunctionFlowJson {
  rolledUp: boolean;
}

export interface ClientCanonicalFlows {
  flujos: ClientFunctionFlow[];
  flujos_frontera: ClientBoundaryFlow[];
}

function flowFields(flow: FunctionFlowJson) {
  return {
    nombre: flow.nombre,
    flujo: flow.flujo ?? null,
    unidad: flow.unidad ?? null,
    descripcion: flow.descripcion ?? "",
  };
}

type FlowGapFields = Pick<CanonicalFunctionFlowJson, "flujo" | "unidad" | "descripcion">;

function fillFlowGaps(prev: FlowGapFields, next: FlowGapFields): void {
  if (!prev.flujo && next.flujo) prev.flujo = next.flujo;
  if (!prev.unidad && next.unidad) prev.unidad = next.unidad;
  if (!prev.descripcion && next.descripcion) prev.descripcion = next.descripcion;
}

/**
 * Flujos canónicos (D-437, Pitfall 5), como `architecture.canonical_flows`: la arista dirigida
 * `(origen, destino, nombre sin espacios en minúsculas)` sale una vez aunque se declare en
 * `A.salidas` y en `B.entradas`, lo declarado en un solo lado cuenta y lo que falte en una
 * declaración se completa con la otra. Sólo entre funciones vigentes distintas; los de frontera
 * (`function_id` nulo) van aparte con su `direccion`.
 *
 * Con `expandedIds`, cada extremo sube a su antepasado visible más cercano (el de
 * `visibleFunctionsForTree`): los flujos internos de una rama plegada desaparecen y los que salen de
 * ella se agregan en la función plegada con `rolledUp: true`. Sin `expandedIds`, todo es visible.
 */
export function canonicalFunctionFlows(
  functions: readonly SystemFunctionJson[] | null | undefined,
  expandedIds?: ReadonlySet<string>,
): ClientCanonicalFlows {
  const tree = buildFunctionTree(functions);
  const internal = new Map<string, ClientFunctionFlow>();
  const boundary: ClientBoundaryFlow[] = [];
  const add = (source: string, target: string, flow: FunctionFlowJson) => {
    if (source === target || !tree.byId.has(source) || !tree.byId.has(target)) return;
    const key = `${source}\u0000${target}\u0000${normFlowName(flow.nombre)}`;
    const fields = flowFields(flow);
    const prev = internal.get(key);
    if (prev) fillFlowGaps(prev, fields);
    else internal.set(key, { source_id: source, target_id: target, ...fields, rolledUp: false });
  };
  for (const [fid, f] of tree.byId) {
    for (const flow of f.salidas ?? []) {
      if (flow.function_id === null || flow.function_id === undefined) {
        boundary.push({ function_id: fid, direccion: "salida", ...flowFields(flow), rolledUp: false });
      } else add(fid, flow.function_id, flow);
    }
    for (const flow of f.entradas ?? []) {
      if (flow.function_id === null || flow.function_id === undefined) {
        boundary.push({ function_id: fid, direccion: "entrada", ...flowFields(flow), rolledUp: false });
      } else add(flow.function_id, fid, flow);
    }
  }
  if (expandedIds === undefined) return { flujos: [...internal.values()], flujos_frontera: boundary };

  const visible = new Set(visibleFunctionsForTree(functions, expandedIds).map((r) => r.fn.id));
  const repCache = new Map<string, string | null>();
  const rep = (id: string): string | null => {
    const cached = repCache.get(id);
    if (cached !== undefined) return cached;
    const seen = new Set<string>();
    let cur: string | null = id;
    while (cur !== null && !visible.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      cur = validParent(tree, cur);
    }
    const out = cur !== null && visible.has(cur) ? cur : null;
    repCache.set(id, out);
    return out;
  };

  const folded = new Map<string, ClientFunctionFlow>();
  for (const f of internal.values()) {
    const rs = rep(f.source_id);
    const rt = rep(f.target_id);
    if (rs === null || rt === null || rs === rt) continue;
    const rolled = rs !== f.source_id || rt !== f.target_id;
    const key = `${rs}\u0000${rt}\u0000${normFlowName(f.nombre)}`;
    const prev = folded.get(key);
    if (prev) {
      prev.rolledUp = prev.rolledUp || rolled;
      fillFlowGaps(prev, f);
    } else folded.set(key, { ...f, source_id: rs, target_id: rt, rolledUp: rolled });
  }
  const foldedBoundary: ClientBoundaryFlow[] = [];
  const rolledBoundary = new Map<string, ClientBoundaryFlow>();
  for (const b of boundary) {
    const r = rep(b.function_id);
    if (r === null) continue;
    if (r === b.function_id) {
      foldedBoundary.push({ ...b });
      continue;
    }
    const key = `${r}\u0000${b.direccion}\u0000${normFlowName(b.nombre)}`;
    const prev = rolledBoundary.get(key);
    if (prev) fillFlowGaps(prev, b);
    else {
      const row = { ...b, function_id: r, rolledUp: true };
      rolledBoundary.set(key, row);
      foldedBoundary.push(row);
    }
  }
  return { flujos: [...folded.values()], flujos_frontera: foldedBoundary };
}

// ── Matriz de asignación bipartita F → L → C (D-436, Pitfall 3) ─────────────
//
// Una celda `(función, componente)` existe cuando hay `F → L` y `L → C` con el mismo elemento lógico.
// Como `L` es compartible, añadir o quitar una arista puede crear o borrar OTRAS celdas: estas
// funciones lo dicen siempre (`affectedCells`) y `clearMatrixCell` nunca decide por su cuenta cuando
// `L` enlaza varias funciones y varios componentes.

export interface MatrixCellRef {
  function_id: string;
  component_id: string;
}

function isFL(a: ArchitectureAllocationJson, fid: string, lid: string): boolean {
  return a.source_kind === "function" && a.target_kind === "logical_element" && a.source_id === fid && a.target_id === lid;
}

function isLP(a: ArchitectureAllocationJson, lid: string, cid: string): boolean {
  return (
    a.source_kind === "logical_element" && a.target_kind === "product_node" && a.source_id === lid && a.target_id === cid
  );
}

/** Elementos lógicos vigentes que realizan `functionId` en `componentId`, en orden de su sección. */
export function resolveMatrixCell(
  functionId: string,
  componentId: string,
  allocations: readonly ArchitectureAllocationJson[] | null | undefined,
  logicalElements: readonly LogicalElementJson[] | null | undefined,
): LogicalElementJson[] {
  const allocs = allocations ?? [];
  const out: LogicalElementJson[] = [];
  for (const [lid, le] of firstById(logicalElements, (l) => !isRetiredState(l))) {
    if (allocs.some((a) => isFL(a, functionId, lid)) && allocs.some((a) => isLP(a, lid, componentId))) out.push(le);
  }
  return out;
}

export type LogicalSharingMode = "clean" | "shared_functions" | "shared_components" | "shared_both";

export interface LogicalElementSharing {
  logicalElementId: string;
  mode: LogicalSharingMode;
  /** ¿Ya existe la celda con este elemento (las dos aristas)? */
  realized: boolean;
  /** Todas las funciones y nodos (también conjuntos) enlazados con el elemento, en orden de asignación. */
  functionIds: string[];
  componentIds: string[];
  otherFunctionIds: string[];
  otherComponentIds: string[];
  /** Otras celdas que se crean al asignar el elemento a esta celda. */
  selectAffectedCells: MatrixCellRef[];
  /** Otras celdas que se borran al desvincular la función del elemento (`F → L`). */
  unlinkFunctionCells: MatrixCellRef[];
  /** Otras celdas que se borran al desvincular el elemento del componente (`L → C`). */
  unlinkComponentCells: MatrixCellRef[];
}

/** ¿Qué otras celdas arrastra usar o quitar `logicalElementId` en `(functionId, componentId)`? */
export function inspectLogicalElementSharing(
  logicalElementId: string,
  functionId: string,
  componentId: string,
  allocations: readonly ArchitectureAllocationJson[] | null | undefined,
): LogicalElementSharing {
  const fnSet = new Set<string>();
  const compSet = new Set<string>();
  for (const a of allocations ?? []) {
    if (a.source_kind === "function" && a.target_kind === "logical_element" && a.target_id === logicalElementId) {
      fnSet.add(a.source_id);
    } else if (
      a.source_kind === "logical_element" &&
      a.target_kind === "product_node" &&
      a.source_id === logicalElementId
    ) {
      compSet.add(a.target_id);
    }
  }
  const functionIds = [...fnSet];
  const componentIds = [...compSet];
  const otherFunctionIds = functionIds.filter((f) => f !== functionId);
  const otherComponentIds = componentIds.filter((c) => c !== componentId);
  const hasFL = fnSet.has(functionId);
  const hasLP = compSet.has(componentId);
  const mode: LogicalSharingMode =
    otherFunctionIds.length > 0 && otherComponentIds.length > 0
      ? "shared_both"
      : otherFunctionIds.length > 0
        ? "shared_functions"
        : otherComponentIds.length > 0
          ? "shared_components"
          : "clean";
  return {
    logicalElementId,
    mode,
    realized: hasFL && hasLP,
    functionIds,
    componentIds,
    otherFunctionIds,
    otherComponentIds,
    selectAffectedCells: [
      ...(hasFL ? [] : otherComponentIds.map((c) => ({ function_id: functionId, component_id: c }))),
      ...(hasLP ? [] : otherFunctionIds.map((f) => ({ function_id: f, component_id: componentId }))),
    ],
    unlinkFunctionCells: hasFL ? otherComponentIds.map((c) => ({ function_id: functionId, component_id: c })) : [],
    unlinkComponentCells: hasLP ? otherFunctionIds.map((f) => ({ function_id: f, component_id: componentId })) : [],
  };
}

/** Resultado de editar una celda: asignaciones nuevas (copia) y qué cambió. */
export interface MatrixEditResult {
  allocations: ArchitectureAllocationJson[];
  changed: boolean;
  /** `clearMatrixCell(..., "auto")` con un elemento compartido por filas y columnas: hay que elegir. */
  requiresChoice: boolean;
  added: ArchitectureAllocationJson[];
  removed: ArchitectureAllocationJson[];
  /** Otras celdas que aparecen o desaparecen con el cambio. */
  affectedCells: MatrixCellRef[];
}

/** Primer id libre `AA-NNN` (convención de los ejemplos y de las pruebas del servidor). */
export function nextArchAllocationId(
  allocations: readonly ArchitectureAllocationJson[] | null | undefined,
  taken: ReadonlySet<string> = new Set(),
): string {
  const used = new Set([...(allocations ?? []).map((a) => a.id), ...taken]);
  for (let n = 1; ; n++) {
    const id = `AA-${String(n).padStart(3, "0")}`;
    if (!used.has(id)) return id;
  }
}

/**
 * Pone `logicalElementId` en la celda: añade `F → L` y `L → C` si faltan, sin duplicar el par
 * `(kind, source, kind, target)` (lo que P2 llama `asignacion_duplicada`). Nunca quita nada; si el
 * elemento es compartido, `affectedCells` lista las otras celdas que también aparecen.
 */
export function setMatrixCellLogicalElement(
  functionId: string,
  componentId: string,
  logicalElementId: string,
  allocations: readonly ArchitectureAllocationJson[] | null | undefined,
): MatrixEditResult {
  const base = [...(allocations ?? [])];
  const info = inspectLogicalElementSharing(logicalElementId, functionId, componentId, base);
  const added: ArchitectureAllocationJson[] = [];
  const taken = new Set<string>();
  if (!base.some((a) => isFL(a, functionId, logicalElementId))) {
    const id = nextArchAllocationId(base, taken);
    taken.add(id);
    added.push({
      id,
      source_id: functionId,
      source_kind: "function",
      target_id: logicalElementId,
      target_kind: "logical_element",
    });
  }
  if (!base.some((a) => isLP(a, logicalElementId, componentId))) {
    const id = nextArchAllocationId(base, taken);
    taken.add(id);
    added.push({
      id,
      source_id: logicalElementId,
      source_kind: "logical_element",
      target_id: componentId,
      target_kind: "product_node",
    });
  }
  return {
    allocations: [...base, ...added],
    changed: added.length > 0,
    requiresChoice: false,
    added,
    removed: [],
    affectedCells: added.length > 0 ? info.selectAffectedCells : [],
  };
}

export type ClearMatrixMode = "unlink_function" | "unlink_component" | "auto";

/**
 * Quita `logicalElementId` de la celda:
 * - `unlink_function`: borra `F → L` (y con ello la función en todos los componentes del elemento);
 * - `unlink_component`: borra `L → C` (y con ello el componente en todas las funciones del elemento);
 * - `auto`: sólo si es seguro — elemento limpio (borra las dos aristas), compartido sólo entre
 *   funciones (borra `F → L`) o sólo entre componentes (borra `L → C`). Compartido por filas y
 *   columnas no toca nada y devuelve `requiresChoice: true`.
 * Los duplicados guardados del mismo par se quitan todos. `affectedCells` dice qué otras celdas caen.
 */
export function clearMatrixCell(
  functionId: string,
  componentId: string,
  logicalElementId: string,
  allocations: readonly ArchitectureAllocationJson[] | null | undefined,
  mode: ClearMatrixMode,
): MatrixEditResult {
  const base = [...(allocations ?? [])];
  const info = inspectLogicalElementSharing(logicalElementId, functionId, componentId, base);
  const unchanged = (requiresChoice: boolean): MatrixEditResult => ({
    allocations: base,
    changed: false,
    requiresChoice,
    added: [],
    removed: [],
    affectedCells: [],
  });
  let dropFL = mode === "unlink_function";
  let dropLP = mode === "unlink_component";
  if (mode === "auto") {
    if (!info.realized) return unchanged(false);
    if (info.mode === "shared_both") return unchanged(true);
    dropFL = info.mode === "clean" || info.mode === "shared_functions";
    dropLP = info.mode === "clean" || info.mode === "shared_components";
  }
  const drop = (a: ArchitectureAllocationJson) =>
    (dropFL && isFL(a, functionId, logicalElementId)) || (dropLP && isLP(a, logicalElementId, componentId));
  const removed = base.filter(drop);
  if (removed.length === 0) return unchanged(false);
  const removedFL = removed.some((a) => isFL(a, functionId, logicalElementId));
  const removedLP = removed.some((a) => isLP(a, logicalElementId, componentId));
  return {
    allocations: base.filter((a) => !drop(a)),
    changed: true,
    requiresChoice: false,
    added: [],
    removed,
    affectedCells: [
      ...(removedFL ? info.unlinkFunctionCells : []),
      ...(removedLP ? info.unlinkComponentCells : []),
    ],
  };
}

// ── Cobertura de G2 y trazado en el cliente (D-431..D-434) ───────────────────
//
// Coste acotado (BE-CR-01, como `architecture.py`): el número de cadenas crece como Σ_L |F→L|·|L→P|
// y, dentro de los topes del esquema, llega a unos dos millones. La cobertura se calcula sobre las
// aristas, el total de cadenas por suma, la lista se corta en `ARCH_MAX_CHAINS` y cada lista de un
// trazado en `ARCH_MAX_TRACE_IDS`, con sus totales.

/** Tope de cadenas de la cobertura del cliente (el mismo que `MAX_CADENAS_VISTA` del servidor). */
export const ARCH_MAX_CHAINS = 5000;

/** Tope de cada lista de ids de un trazado (el mismo que `MAX_TRAZA_IDS` del servidor). */
export const ARCH_MAX_TRACE_IDS = 100;

/** Mismas claves que `architecture.compute_coverage`, más el resumen de `coverage_summary`. */
export interface ClientArchCoverage {
  /** Como mucho `ARCH_MAX_CHAINS`, en el orden del servidor. */
  chains: ArchitectureChainJson[];
  /** Número real de cadenas, aunque `chains` venga recortada. */
  chains_total: number;
  chains_truncated: boolean;
  leaf_function_ids: string[];
  leaf_component_ids: string[];
  funciones_sin_asignar: ArchitectureNamedRef[];
  componentes_sin_funcion: ArchitectureNamedRef[];
  covered_function_ids: string[];
  covered_component_ids: string[];
  covered_assembly_ids: string[];
  /** `null` fuera de 2.0 (como `coverage_summary` → `None`). */
  summary: ArchitectureCoverageSummary | null;
}

function emptyCoverage(): ClientArchCoverage {
  return {
    chains: [],
    chains_total: 0,
    chains_truncated: false,
    leaf_function_ids: [],
    leaf_component_ids: [],
    funciones_sin_asignar: [],
    componentes_sin_funcion: [],
    covered_function_ids: [],
    covered_component_ids: [],
    covered_assembly_ids: [],
    summary: null,
  };
}

function coveredAssemblies(spec: SystemSpecJson, leaves: ReadonlyMap<string, unknown>, covered: Set<string>): string[] {
  const nodes = firstById(spec.product_tree);
  const children = new Map<string, string[]>();
  for (const [nid, n] of nodes) {
    const p = n.parent_id;
    if (p !== null && p !== undefined && p !== nid && nodes.has(p)) {
      const list = children.get(p) ?? [];
      list.push(nid);
      children.set(p, list);
    }
  }
  const out: string[] = [];
  for (const nid of nodes.keys()) {
    if (leaves.has(nid) || !children.has(nid)) continue;
    const seen = new Set([nid]);
    const stack = [nid];
    const below: string[] = [];
    while (stack.length > 0) {
      for (const kid of children.get(stack.pop() as string) ?? []) {
        if (seen.has(kid)) continue;
        seen.add(kid);
        if (leaves.has(kid)) below.push(kid);
        stack.push(kid);
      }
    }
    if (below.length > 0 && below.every((h) => covered.has(h))) out.push(nid);
  }
  return out;
}

/**
 * Cobertura de G2 del borrador (D-431..D-433), con el mismo orden y las mismas reglas que el
 * servidor: una hoja funcional sin cadena da `funcion_sin_asignar`; una hoja física sin cadena da
 * `componente_sin_funcion` (asignar sólo al conjunto no la cubre); un padre o un conjunto quedan
 * cubiertos cuando lo están todas sus hojas. Fuera de 2.0 no hay arquitectura (todo vacío).
 */
/**
 * Índice de los dos saltos, en orden de declaración (como `_Grafo` del servidor): `fl` lleva por
 * función sus elementos lógicos en el orden de la sección y sólo los que llegan a algún componente
 * hoja; `lp`, por elemento, sus componentes hoja en el orden del árbol.
 */
interface ArchGraph {
  tree: FunctionTree;
  leaves: Map<string, ProductNodeJson>;
  fl: Map<string, string[]>;
  lp: Map<string, string[]>;
}

function buildArchGraph(spec: SystemSpecJson): ArchGraph {
  const tree = buildFunctionTree(spec.functions);
  const logical = firstById(spec.logical_elements, (l) => !isRetiredState(l));
  const leaves = firstById(spec.product_tree, (n) => n.component !== null && n.component !== undefined);
  const flSets = new Map<string, Set<string>>();
  const lpSets = new Map<string, Set<string>>();
  for (const a of spec.allocations_arch ?? []) {
    if (a.source_kind === "function" && a.target_kind === "logical_element") {
      if (tree.byId.has(a.source_id) && logical.has(a.target_id)) {
        flSets.set(a.source_id, (flSets.get(a.source_id) ?? new Set<string>()).add(a.target_id));
      }
    } else if (a.source_kind === "logical_element" && a.target_kind === "product_node") {
      if (logical.has(a.source_id) && leaves.has(a.target_id)) {
        lpSets.set(a.source_id, (lpSets.get(a.source_id) ?? new Set<string>()).add(a.target_id));
      }
    }
  }
  const orderL = new Map([...logical.keys()].map((id, i) => [id, i] as const));
  const orderP = new Map([...leaves.keys()].map((id, i) => [id, i] as const));
  const lp = new Map<string, string[]>();
  for (const [lid, comps] of lpSets) {
    lp.set(lid, [...comps].sort((x, y) => (orderP.get(x) as number) - (orderP.get(y) as number)));
  }
  const fl = new Map<string, string[]>();
  for (const [fid, lids] of flSets) {
    fl.set(
      fid,
      [...lids].filter((lid) => lp.has(lid)).sort((x, y) => (orderL.get(x) as number) - (orderL.get(y) as number)),
    );
  }
  return { tree, leaves, fl, lp };
}

/** Hojas vigentes de varias ramas con UN solo conjunto de visitados (como `hojas_bajo`). */
function leavesUnder(tree: FunctionTree, fids: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const found = new Set<string>();
  const stack: string[] = [];
  for (const fid of fids) {
    if (!tree.byId.has(fid)) continue;
    if (tree.leafSet.has(fid)) found.add(fid);
    else if (!seen.has(fid)) {
      seen.add(fid);
      stack.push(fid);
    }
  }
  while (stack.length > 0) {
    for (const kid of tree.children.get(stack.pop() as string) ?? []) {
      if (seen.has(kid)) continue;
      seen.add(kid);
      if (tree.leafSet.has(kid)) found.add(kid);
      else stack.push(kid);
    }
  }
  return found;
}

export function computeClientArchCoverage(spec: SystemSpecJson | null | undefined): ClientArchCoverage {
  if (!spec || !isSpec20(spec)) return emptyCoverage();
  const { tree, leaves, fl, lp } = buildArchGraph(spec);

  // Cobertura sobre las aristas: sólo cuentan las funciones HOJA (la asignación de una padre no cubre).
  // Coste lineal en las asignaciones: las cadenas sólo se recorren hasta llenar el tope.
  const coveredFns = new Set<string>();
  const usedLogical = new Set<string>();
  const chains: ArchitectureChainJson[] = [];
  let chainsTotal = 0;
  for (const fid of tree.leaves) {
    for (const lid of fl.get(fid) ?? []) {
      const comps = lp.get(lid) as string[];
      coveredFns.add(fid);
      usedLogical.add(lid);
      chainsTotal += comps.length;
      for (const cid of comps) {
        if (chains.length >= ARCH_MAX_CHAINS) break;
        chains.push({ function_id: fid, logical_element_id: lid, component_id: cid });
      }
    }
  }
  const coveredComps = new Set<string>();
  for (const lid of usedLogical) for (const cid of lp.get(lid) as string[]) coveredComps.add(cid);

  const funcionesSinAsignar = tree.leaves
    .filter((fid) => !coveredFns.has(fid))
    .map((fid) => ({ id: fid, nombre: (tree.byId.get(fid) as SystemFunctionJson).nombre }));
  const componentesSinFuncion = [...leaves.entries()]
    .filter(([cid]) => !coveredComps.has(cid))
    .map(([cid, n]) => ({ id: cid, nombre: n.nombre }));
  const coveredComponentIds = [...leaves.keys()].filter((cid) => coveredComps.has(cid));
  return {
    chains,
    chains_total: chainsTotal,
    chains_truncated: chains.length < chainsTotal,
    leaf_function_ids: [...tree.leaves],
    leaf_component_ids: [...leaves.keys()],
    funciones_sin_asignar: funcionesSinAsignar,
    componentes_sin_funcion: componentesSinFuncion,
    covered_function_ids: [...tree.byId.keys()].filter((fid) => {
      const branch = leavesOf(tree, fid);
      return branch.length > 0 && branch.every((h) => coveredFns.has(h));
    }),
    covered_component_ids: coveredComponentIds,
    covered_assembly_ids: coveredAssemblies(spec, leaves, coveredComps),
    summary: {
      ok: funcionesSinAsignar.length === 0 && componentesSinFuncion.length === 0,
      n_funciones_hoja: tree.leaves.length,
      n_funciones_cubiertas: tree.leaves.length - funcionesSinAsignar.length,
      n_componentes_hoja: leaves.size,
      n_componentes_cubiertos: coveredComponentIds.length,
      funciones_sin_asignar: funcionesSinAsignar,
      componentes_sin_funcion: componentesSinFuncion,
    },
  };
}

/**
 * Trazado de un requisito sobre un índice ya construido, sin recorrer sus cadenas (como `_traza`):
 * hojas en el orden del árbol, de cada una sus elementos lógicos en el orden de la sección; la
 * primera vez que aparece un elemento se añaden él y sus componentes aún no vistos. Da el mismo
 * orden de primera aparición que las cadenas. Cada lista se corta en `ARCH_MAX_TRACE_IDS`; si alguna
 * se corta, lleva `truncada` y los tres totales.
 */
function traceOnGraph(req: Pick<RequirementJson, "id" | "function_ids">, graph: ArchGraph): ArchitectureRequirementTrace {
  const linked = [...new Set(req.function_ids ?? [])];
  const under = leavesUnder(graph.tree, linked);
  const leaves = graph.tree.leaves.filter((h) => under.has(h));
  const logical = new Set<string>();
  const comps = new Set<string>();
  for (const h of leaves) {
    for (const lid of graph.fl.get(h) ?? []) {
      if (logical.has(lid)) continue;
      logical.add(lid);
      for (const cid of graph.lp.get(lid) as string[]) comps.add(cid);
    }
  }
  const trace: ArchitectureRequirementTrace = {
    requirement_id: req.id,
    function_ids: linked,
    leaf_function_ids: leaves.slice(0, ARCH_MAX_TRACE_IDS),
    logical_element_ids: [...logical].slice(0, ARCH_MAX_TRACE_IDS),
    component_ids: [...comps].slice(0, ARCH_MAX_TRACE_IDS),
  };
  if (Math.max(leaves.length, logical.size, comps.size) > ARCH_MAX_TRACE_IDS) {
    trace.truncada = true;
    trace.n_leaf_function_ids = leaves.length;
    trace.n_logical_element_ids = logical.size;
    trace.n_component_ids = comps.size;
  }
  return trace;
}

/**
 * Requisito → funciones → hojas → elementos lógicos → componentes (D-434), como
 * `architecture.requirement_trace`: desde cada función enlazada (puede ser la padre) se baja a sus
 * hojas vigentes y se siguen sus cadenas. Las funciones inexistentes o retiradas se conservan en
 * `function_ids` (sin repetir) y no aportan hojas. Para muchos requisitos, `traceAllRequirements`
 * construye el índice una sola vez.
 */
export function traceRequirementToComponents(
  req: Pick<RequirementJson, "id" | "function_ids">,
  spec: SystemSpecJson | null | undefined,
): ArchitectureRequirementTrace {
  const linked = [...new Set(req.function_ids ?? [])];
  if (!spec || !isSpec20(spec) || linked.length === 0) {
    return { requirement_id: req.id, function_ids: linked, leaf_function_ids: [], logical_element_ids: [], component_ids: [] };
  }
  return traceOnGraph(req, buildArchGraph(spec));
}

/**
 * Trazado de cada requisito con `function_ids` (también los retirados, como pide la pestaña
 * Requisitos; manda la primera aparición de cada id), con UN solo índice de aristas para toda la spec
 * (BE-CR-01). Vacío fuera de 2.0.
 */
export function traceAllRequirements(spec: SystemSpecJson | null | undefined): Map<string, ArchitectureRequirementTrace> {
  const out = new Map<string, ArchitectureRequirementTrace>();
  if (!spec || !isSpec20(spec)) return out;
  const graph = buildArchGraph(spec);
  for (const r of spec.requirements ?? []) {
    if ((r.function_ids ?? []).length > 0 && !out.has(r.id)) out.set(r.id, traceOnGraph(r, graph));
  }
  return out;
}

// ── Herencia de campaña (D-441, D-442) ───────────────────────────────────────

/** Valor crudo de `herencia_campana` (`antes`/`despues`) como texto plano; «—» si no hay. */
export function inheritanceValueText(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

// ── Diagrama de bloques interno y catálogo de interfaces (fase 22; D-455..D-458) ──
//
// Puro y acotado (T-22-25): todo recorrido del árbol lleva un conjunto `visited` y toda subida por
// `parent_id` se corta a `product_tree.length` pasos, así que un `parent_id` cíclico nunca congela la
// pestaña. Se respeta el orden de declaración de `product_tree` y de `interfaces`.

/** Asa del borde de un conjunto plegado por la que sale una interfaz cuyo origen es interno (D-457). */
export const IBD_BOUNDARY_OUT = "__boundary_out__";
/** Asa del borde de un conjunto plegado por la que entra una interfaz cuyo destino es interno (D-457). */
export const IBD_BOUNDARY_IN = "__boundary_in__";

export interface IbdBlockNode {
  id: string;
  node: ProductNodeJson;
  /** Bloque visible que lo contiene (un conjunto expandido) o `null` en el primer nivel del alcance. */
  parentBlockId: string | null;
  /** 0 en el primer nivel del alcance. */
  depth: number;
  /** Tiene hijos en el árbol de producto. */
  isAssembly: boolean;
  /** Conjunto expandido en la vista (D-456). Una hoja nunca lo está. */
  isExpanded: boolean;
  /** Hoja sin modelo: tiene una entrada en `external_components`. */
  isExternal: boolean;
  external: ExternalComponentJson | null;
  /**
   * Puertos propios del bloque, en orden de declaración, sólo en una hoja o en un conjunto expandido. Un
   * conjunto plegado no muestra puertos: sus líneas llegan a las asas del borde (D-457).
   */
  visiblePorts: PortJson[];
  /** Interfaces con los dos extremos dentro de este conjunto plegado: no se dibujan, se cuentan. */
  collapsedInternalLinksCount: number;
}

export interface IbdEdge {
  /** Id de la interfaz. */
  id: string;
  iface: InterfaceJson;
  source: string;
  /** Puerto real, o `IBD_BOUNDARY_OUT` si el origen está en un conjunto plegado (interno o él mismo) o no tiene puerto. */
  sourceHandle: string;
  target: string;
  /** Puerto real, o `IBD_BOUNDARY_IN` si el destino está en un conjunto plegado (interno o él mismo) o no tiene puerto. */
  targetHandle: string;
  /** El origen real está dentro del conjunto plegado `source` (marca de destino interno, D-457). */
  internalFrom: boolean;
  internalTo: boolean;
  realFromNode: string;
  realFromPort: string | null;
  realToNode: string;
  realToPort: string | null;
  flujo: TipoFlujo | null;
}

export interface IbdGraph {
  /** Nodo cuyo interior se muestra; `null` si el árbol tiene varias raíces y se muestran ellas. */
  scopeId: string | null;
  /** Orden previo de profundidad: un conjunto expandido va antes que sus hijos (sub-flujos). */
  blocks: IbdBlockNode[];
  edges: IbdEdge[];
  /** Interfaces con algún extremo fuera del alcance visible: no se dibujan aquí. */
  outOfScopeInterfaceIds: string[];
}

function optionalId(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

/**
 * Bloques e interfaces visibles del diagrama interno de `scopeNodeId` (D-456, D-457).
 *
 * Se ven los hijos directos del alcance y, dentro de cada conjunto de `expandedIds`, sus hijos directos,
 * recursivamente. Sin alcance válido: si el árbol tiene una sola raíz, sus hijos; si tiene varias, las
 * raíces. Cada interfaz sube desde `from_node` y `to_node` hasta el bloque visible más cercano:
 * - los dos extremos en el mismo conjunto plegado → no se dibuja y suma a `collapsedInternalLinksCount`;
 * - extremo visible → su puerto real (`internalFrom`/`internalTo` = `false`);
 * - extremo dentro de un conjunto plegado → asa del borde con la marca de interno y el nodo y el puerto
 *   reales, para que el catálogo los identifique y al expandir la línea llegue al puerto real.
 */
export function resolveIbdGraph(
  spec: SystemSpecJson,
  scopeNodeId: string | null,
  expandedIds: ReadonlySet<string>,
): IbdGraph {
  const tree = Array.isArray(spec.product_tree) ? spec.product_tree : [];
  const cap = tree.length;
  const byId = new Map<string, ProductNodeJson>();
  for (const n of tree) if (n && typeof n.id === "string" && !byId.has(n.id)) byId.set(n.id, n);
  const parentOf = (id: string): string | null => {
    const p = optionalId(byId.get(id)?.parent_id);
    return p !== null && p !== id && byId.has(p) ? p : null;
  };
  const children = new Map<string, string[]>();
  for (const n of byId.values()) {
    const p = parentOf(n.id);
    if (p === null) continue;
    const list = children.get(p);
    if (list) list.push(n.id);
    else children.set(p, [n.id]);
  }
  const portsOf = new Map<string, PortJson[]>();
  for (const port of Array.isArray(spec.ports) ? spec.ports : []) {
    if (!port || typeof port.node_id !== "string") continue;
    const list = portsOf.get(port.node_id);
    if (list) list.push(port);
    else portsOf.set(port.node_id, [port]);
  }
  const externalOf = new Map<string, ExternalComponentJson>();
  for (const ec of Array.isArray(spec.external_components) ? spec.external_components : []) {
    if (ec && typeof ec.node_id === "string" && !externalOf.has(ec.node_id)) externalOf.set(ec.node_id, ec);
  }

  let scopeId: string | null = scopeNodeId !== null && byId.has(scopeNodeId) ? scopeNodeId : null;
  let top: string[];
  if (scopeId !== null) {
    top = children.get(scopeId) ?? [];
  } else {
    const roots = [...byId.keys()].filter((id) => parentOf(id) === null);
    if (roots.length === 1) {
      scopeId = roots[0];
      top = children.get(roots[0]) ?? [];
    } else {
      top = roots;
    }
  }

  const blocks: IbdBlockNode[] = [];
  const blockById = new Map<string, IbdBlockNode>();
  const visited = new Set<string>(scopeId !== null ? [scopeId] : []);
  // Pila explícita (sin recursión) en orden previo, hermanos en orden de declaración.
  const stack: { id: string; parent: string | null; depth: number }[] = [...top]
    .reverse()
    .map((id) => ({ id, parent: null, depth: 0 }));
  while (stack.length > 0) {
    const item = stack.pop() as { id: string; parent: string | null; depth: number };
    if (visited.has(item.id)) continue;
    visited.add(item.id);
    const node = byId.get(item.id) as ProductNodeJson;
    const kids = children.get(item.id) ?? [];
    const isAssembly = kids.length > 0;
    const isExpanded = isAssembly && expandedIds.has(item.id);
    const external = externalOf.get(item.id) ?? null;
    const block: IbdBlockNode = {
      id: item.id,
      node,
      parentBlockId: item.parent,
      depth: item.depth,
      isAssembly,
      isExpanded,
      isExternal: external !== null,
      external,
      visiblePorts: isAssembly && !isExpanded ? [] : (portsOf.get(item.id) ?? []),
      collapsedInternalLinksCount: 0,
    };
    blocks.push(block);
    blockById.set(item.id, block);
    if (isExpanded) {
      for (let i = kids.length - 1; i >= 0; i -= 1) {
        stack.push({ id: kids[i], parent: item.id, depth: item.depth + 1 });
      }
    }
  }

  /** Bloque visible más cercano subiendo desde `nodeId` (acotado a `cap` pasos). */
  const resolve = (nodeId: string): IbdBlockNode | null => {
    let cur: string | null = byId.has(nodeId) ? nodeId : null;
    for (let steps = 0; cur !== null && steps <= cap; steps += 1) {
      const b = blockById.get(cur);
      if (b) return b;
      cur = parentOf(cur);
    }
    return null;
  };
  const collapsed = (b: IbdBlockNode): boolean => b.isAssembly && !b.isExpanded;

  const edges: IbdEdge[] = [];
  const outOfScopeInterfaceIds: string[] = [];
  for (const iface of Array.isArray(spec.interfaces) ? spec.interfaces : []) {
    if (!iface || typeof iface.id !== "string") continue;
    const from = typeof iface.from_node === "string" ? resolve(iface.from_node) : null;
    const to = typeof iface.to_node === "string" ? resolve(iface.to_node) : null;
    if (from === null || to === null) {
      outOfScopeInterfaceIds.push(iface.id);
      continue;
    }
    const internalFrom = from.id !== iface.from_node;
    const internalTo = to.id !== iface.to_node;
    if (from === to && from.isAssembly && !from.isExpanded && (internalFrom || internalTo)) {
      from.collapsedInternalLinksCount += 1;
      continue;
    }
    const realFromPort = optionalId(iface.from_port);
    const realToPort = optionalId(iface.to_port);
    edges.push({
      id: iface.id,
      iface,
      source: from.id,
      sourceHandle: !internalFrom && !collapsed(from) && realFromPort !== null ? realFromPort : IBD_BOUNDARY_OUT,
      target: to.id,
      targetHandle: !internalTo && !collapsed(to) && realToPort !== null ? realToPort : IBD_BOUNDARY_IN,
      internalFrom,
      internalTo,
      realFromNode: iface.from_node,
      realFromPort,
      realToNode: iface.to_node,
      realToPort,
      flujo: iface.flujo ?? null,
    });
  }
  return { scopeId, blocks, edges, outOfScopeInterfaceIds };
}

function finiteResidual(r: ResidualRow): number | null {
  return typeof r.residual === "number" && Number.isFinite(r.residual) ? r.residual : null;
}

/**
 * Variable a destacar de una interfaz (D-455): la de mayor residual relativo a su tolerancia.
 *
 * Compara los floats crudos, sin redondear antes (1,0004 queda por encima de 1,0001); un residual finito
 * gana a uno nulo o no finito; a igualdad gana la primera en orden de declaración (sólo `b > a` cambia).
 * Sin ningún residual finito no hay destacada. `others` conserva el orden de entrada.
 */
export function pickMaxResidual(rows: readonly ResidualRow[]): { highlight: ResidualRow | null; others: ResidualRow[] } {
  let best: ResidualRow | null = null;
  let bestValue = -Infinity;
  for (const r of rows) {
    const v = finiteResidual(r);
    if (v === null) continue;
    if (best === null || v > bestValue) {
      best = r;
      bestValue = v;
    }
  }
  return { highlight: best, others: rows.filter((r) => r !== best) };
}

export type CatalogInterfaceStatus = "pending_first_iteration" | "no_data" | "within_tolerance" | "out_of_tolerance";

export interface CatalogInterfaceRow {
  id: string;
  nombre: string;
  iface: InterfaceJson;
  /** Componente y puerto reales, aunque el diagrama dibuje la línea al borde de un conjunto (D-457). */
  from_node: string;
  from_port: string | null;
  to_node: string;
  to_port: string | null;
  flujo: TipoFlujo | null;
  /**
   * `pending_first_iteration`: aún no cerró ninguna iteración (D-458); `no_data`: cerró pero la interfaz
   * no tiene ningún residual finito; `within_tolerance`: el destacado es `<= 1`; `out_of_tolerance`: `> 1`.
   */
  status: CatalogInterfaceStatus;
  highlight: ResidualRow | null;
  others: ResidualRow[];
}

/**
 * Filas del catálogo de interfaces con los residuales de la última iteración cerrada (D-455, D-457,
 * D-458). `closedIterationResiduals === null` = todavía no cerró ninguna: toda fila queda pendiente.
 */
export function catalogInterfaceResiduals(
  spec: SystemSpecJson,
  closedIterationResiduals: readonly ResidualRow[] | null,
): CatalogInterfaceRow[] {
  const out: CatalogInterfaceRow[] = [];
  for (const iface of Array.isArray(spec.interfaces) ? spec.interfaces : []) {
    if (!iface || typeof iface.id !== "string") continue;
    const base = {
      id: iface.id,
      nombre: typeof iface.nombre === "string" && iface.nombre !== "" ? iface.nombre : iface.id,
      iface,
      from_node: iface.from_node,
      from_port: optionalId(iface.from_port),
      to_node: iface.to_node,
      to_port: optionalId(iface.to_port),
      flujo: iface.flujo ?? null,
    };
    if (closedIterationResiduals === null) {
      out.push({ ...base, status: "pending_first_iteration", highlight: null, others: [] });
      continue;
    }
    const mine = closedIterationResiduals.filter((r) => r.interfaz === iface.id);
    const { highlight, others } = pickMaxResidual(mine);
    let status: CatalogInterfaceStatus;
    if (highlight === null) status = "no_data";
    else status = (highlight.residual as number) <= 1.0 ? "within_tolerance" : "out_of_tolerance";
    out.push({ ...base, status, highlight, others });
  }
  return out;
}

// ── Bloques de revisión de `system_propose_draft` (22-19; FE-CR-02, D-115, D-464) ──────────

/** Bloques de revisión calculados en servidor de la tarjeta de `system_propose_draft`, en orden fijo. */
export type DraftReviewBlock = "conexiones" | "hoja_externa" | "integracion";

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function isRecordList(v: unknown): v is Record<string, unknown>[] {
  return Array.isArray(v) && v.every(isPlainRecord);
}

function isRecordListList(v: unknown): v is Record<string, unknown>[][] {
  return Array.isArray(v) && v.every(isRecordList);
}

/** `conexiones` (D-459, `_hitl_conexiones_summary`): `puertos_nuevos` e `interfaces`, listas de objetos. */
function readableConexiones(v: unknown): boolean {
  return isPlainRecord(v) && isRecordList(v.puertos_nuevos) && isRecordList(v.interfaces);
}

/**
 * `hoja_externa` (D-460, `_hitl_hoja_externa_summary`): `componentes` → `grupos` → `parametros`, cada nivel
 * una lista de objetos, y el `aviso_firma` del servidor como texto. El `artefacto_cad` de cada grupo, si
 * viene, es `null` o un objeto (el servidor no emite otra cosa): un texto, un número o una lista harían
 * desaparecer el artefacto CAD enlazado sin aviso, así que el bloque es ilegible (GFE-WR-01).
 */
function readableHojaExterna(v: unknown): boolean {
  if (!isPlainRecord(v) || typeof v.aviso_firma !== "string" || !isRecordList(v.componentes)) return false;
  const cadOk = (g: Record<string, unknown>) =>
    !("artefacto_cad" in g) || g.artefacto_cad === null || isPlainRecord(g.artefacto_cad);
  return v.componentes.every(
    (c) => isRecordList(c.grupos) && c.grupos.every((g) => isRecordList(g.parametros) && cadOk(g)),
  );
}

const INTEGRATION_DIFF_LISTS = [
  "pasos_anadidos",
  "pasos_eliminados",
  "predecesores_anadidos",
  "predecesores_eliminados",
  "cambios_etapa",
] as const;

/**
 * `integracion` (D-461, D-462, `integration_plan.hitl_integration_summary` / `diff_sequences`): `etapas`
 * obligatoria como lista de listas de objetos; cada lista de diff presente, lista de objetos; y
 * `diff_contra_propuesta_id` ausente, `null` o texto.
 */
function readableIntegracion(v: unknown): boolean {
  if (!isPlainRecord(v) || !isRecordListList(v.etapas)) return false;
  for (const key of INTEGRATION_DIFF_LISTS) {
    if (key in v && !isRecordList(v[key])) return false;
  }
  const against = v.diff_contra_propuesta_id;
  return against === undefined || against === null || typeof against === "string";
}

/**
 * Bloques de revisión de una tarjeta de `system_propose_draft` que llegan con una forma ilegible
 * (FE-CR-02, D-464), en el orden fijo `conexiones`, `hoja_externa`, `integracion`; lista vacía = todos
 * los presentes se pueden leer.
 *
 * Misma dirección segura del fallo que `sections` (D-115): una clave AUSENTE es válida (el servidor omite
 * el bloque que no tiene nada que enseñar), pero una clave PRESENTE (`key in payload`, también con
 * `null`) cuya forma no es la que emiten `_hitl_conexiones_summary`, `_hitl_hoja_externa_summary` e
 * `integration_plan.hitl_integration_summary` (22-09) es ilegible, para que el aviso de firma, el
 * artefacto CAD o el diff de integración nunca desaparezcan en silencio. La puerta de aprobación y el
 * cuerpo de la tarjeta usan esta misma función, así no pueden divergir. Pura: sin React, i18n ni DOM.
 */
export function unreadableDraftBlocks(payload: Record<string, unknown>): DraftReviewBlock[] {
  const out: DraftReviewBlock[] = [];
  if ("conexiones" in payload && !readableConexiones(payload.conexiones)) out.push("conexiones");
  if ("hoja_externa" in payload && !readableHojaExterna(payload.hoja_externa)) out.push("hoja_externa");
  if ("integracion" in payload && !readableIntegracion(payload.integracion)) out.push("integracion");
  return out;
}

// ── Comportamiento por modos y estados (fase 23; SYS-56..SYS-59, D-465..D-480) ──────────────

/** Nodo de la máquina de estados ya colocado: `layer` es la columna y `index` la fila dentro de ella. */
export interface StateMachineNode {
  id: string;
  layer: number;
  index: number;
  x: number;
  y: number;
  inicial: boolean;
}

/**
 * Arista entre dos modos colocados. `back` si vuelve a una columna anterior o a la misma (ciclos), `self`
 * si es un bucle sobre el mismo modo; la vista dibuja esas dos como curvas.
 */
export interface StateMachineEdge {
  id: string;
  from: string;
  to: string;
  back: boolean;
  self: boolean;
}

export interface StateMachineLayout {
  nodes: StateMachineNode[];
  edges: StateMachineEdge[];
  width: number;
  height: number;
}

export interface StateMachineLayoutOptions {
  colGap?: number;
  rowGap?: number;
  margin?: number;
}

/**
 * Coloca la máquina de estados de la Pantalla 5 por capas, sin dependencias y de forma determinista
 * (mismo spec → mismas coordenadas). Recorrido en anchura desde los modos iniciales (o desde el primero
 * declarado si no hay ninguno); los vecinos se visitan en el orden de declaración de las transiciones.
 * Lo que queda sin visitar (modos inalcanzables o componentes desconectados) se coloca después, empezando
 * por el primero declarado que falte, en columnas nuevas a la derecha: un ciclo nunca hace bucle infinito
 * porque cada modo se visita una vez. Ids repetidos: manda la primera aparición; una transición con un
 * extremo desconocido no se dibuja (el enlace roto lo juzga el validador).
 */
export function layoutStateMachine(
  modes: readonly { id: string; inicial?: boolean | null }[],
  transitions: readonly { id?: string; from_mode: string; to_mode: string }[],
  options: StateMachineLayoutOptions = {},
): StateMachineLayout {
  const colGap = options.colGap ?? 220;
  const rowGap = options.rowGap ?? 110;
  const margin = options.margin ?? 40;
  const order: string[] = [];
  const initial = new Map<string, boolean>();
  for (const m of modes) {
    if (typeof m.id !== "string" || initial.has(m.id)) continue;
    order.push(m.id);
    initial.set(m.id, m.inicial === true);
  }
  const known = new Set(order);
  const adjacency = new Map<string, string[]>(order.map((id) => [id, []]));
  const edges: StateMachineEdge[] = [];
  transitions.forEach((t, i) => {
    if (!known.has(t.from_mode) || !known.has(t.to_mode)) return;
    adjacency.get(t.from_mode)!.push(t.to_mode);
    edges.push({ id: typeof t.id === "string" && t.id !== "" ? t.id : `#${i}`, from: t.from_mode, to: t.to_mode, back: false, self: false });
  });
  const layerOf = new Map<string, number>();
  const layers: string[][] = [];
  const place = (id: string, layer: number) => {
    layerOf.set(id, layer);
    (layers[layer] ??= []).push(id);
  };
  const bfs = (seeds: string[], startLayer: number) => {
    const queue: string[] = [];
    for (const s of seeds) {
      if (layerOf.has(s)) continue;
      place(s, startLayer);
      queue.push(s);
    }
    for (let head = 0; head < queue.length; head += 1) {
      const cur = queue[head];
      const next = layerOf.get(cur)! + 1;
      for (const n of adjacency.get(cur) ?? []) {
        if (layerOf.has(n)) continue;
        place(n, next);
        queue.push(n);
      }
    }
  };
  const roots = order.filter((id) => initial.get(id));
  bfs(roots.length > 0 ? roots : order.slice(0, 1), 0);
  for (const id of order) {
    if (!layerOf.has(id)) bfs([id], layers.length);
  }
  const nodes: StateMachineNode[] = [];
  layers.forEach((ids, layer) => {
    ids.forEach((id, index) => {
      nodes.push({ id, layer, index, x: margin + layer * colGap, y: margin + index * rowGap, inicial: initial.get(id) === true });
    });
  });
  for (const e of edges) {
    e.self = e.from === e.to;
    e.back = !e.self && layerOf.get(e.to)! <= layerOf.get(e.from)!;
  }
  const rows = layers.reduce((mx, l) => Math.max(mx, l.length), 0);
  return {
    nodes,
    edges,
    width: layers.length === 0 ? 0 : margin * 2 + (layers.length - 1) * colGap,
    height: rows === 0 ? 0 : margin * 2 + (rows - 1) * rowGap,
  };
}

export type MultipointVerdictTone = "success" | "error" | "warning" | "neutral";

/**
 * Tono Studio del veredicto multipunto (D-475, D-476): «No cumple» manda (error) aunque falte evidencia;
 * «No evaluable» es aviso; «Cumple» sólo es verde sin cobertura parcial (con ella, aviso: nunca se
 * enseña en verde un veredicto incompleto). Cualquier otro valor, neutro.
 */
export function multipointVerdictTone(
  veredictoGlobal: string | null | undefined,
  coberturaParcial: boolean | null | undefined,
): MultipointVerdictTone {
  if (veredictoGlobal === "no_cumple") return "error";
  if (veredictoGlobal === "no_evaluable") return "warning";
  if (veredictoGlobal === "cumple") return coberturaParcial === true ? "warning" : "success";
  return "neutral";
}

const MULTIPOINT_ACTIONS: readonly string[] = ["ejecutar", "heredar", "reintentar"];

function nonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim() !== "";
}

function finiteNonNegative(v: unknown): boolean {
  return typeof v === "number" && Number.isFinite(v) && v >= 0;
}

function isStringList(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === "string");
}

function nullOrRecord(v: unknown): boolean {
  return v === undefined || v === null || isPlainRecord(v);
}

/** Motivo por el que una fila de `resumen.modos` no se puede enseñar, o `null`. */
function unreadableMultipointMode(m: unknown, i: number): string | null {
  const at = `resumen.modos[${i}]`;
  if (!isPlainRecord(m)) return at;
  if (!nonEmptyString(m.mode_id)) return `${at}.mode_id`;
  if (typeof m.accion !== "string" || !MULTIPOINT_ACTIONS.includes(m.accion)) return `${at}.accion`;
  if (!finiteNonNegative(m.coste_estimado)) return `${at}.coste_estimado`;
  // Un modo heredado tiene que decir de qué corrida sale (D-477, D-480); si no, la persona aprobaría a ciegas.
  if (m.accion === "heredar" && !isPlainRecord(m.origen)) return `${at}.origen`;
  if (!nullOrRecord(m.origen)) return `${at}.origen`;
  if (!nullOrRecord(m.intento_anterior)) return `${at}.intento_anterior`;
  if (m.historial_intentos !== undefined && !isRecordList(m.historial_intentos)) return `${at}.historial_intentos`;
  if (m.requisitos_incumplidos !== undefined && !isStringList(m.requisitos_incumplidos)) return `${at}.requisitos_incumplidos`;
  return null;
}

/**
 * Motivo (corto, la ruta del campo) por el que la carga de la tarjeta HITL de
 * `system_multipoint_campaign_run` (23-05, D-479) no se puede leer, o `null` si es legible. Contrato fijo:
 * `{kind, ref, plan_hash, request_sha256, resumen: {modos, coste_total, deriva_aceptada, avisos}}`, con el
 * resumen ANIDADO (unos `modos` en la raíz son ilegibles). Cada modo trae `mode_id`, una `accion` de
 * `ejecutar`/`heredar`/`reintentar` y un `coste_estimado` finito ≥ 0; `coste_total` también.
 *
 * Misma dirección segura del fallo que `unreadableDraftBlocks` (D-115, FE-CR-02): la puerta de aprobación y
 * el cuerpo de la tarjeta usan esta función, así que una forma rara bloquea la aprobación en vez de ocultar
 * el coste, el origen de lo heredado o la deriva. Pura: sin React, i18n ni DOM.
 */
export function unreadableMultipointHitl(payload: unknown): string | null {
  if (!isPlainRecord(payload)) return "payload";
  if (payload.kind !== "system_multipoint_campaign_run") return "kind";
  if (!nonEmptyString(payload.ref)) return "ref";
  if (!nonEmptyString(payload.plan_hash)) return "plan_hash";
  if (!nonEmptyString(payload.request_sha256)) return "request_sha256";
  const resumen = payload.resumen;
  if (!isPlainRecord(resumen)) return "resumen";
  if (!Array.isArray(resumen.modos) || resumen.modos.length === 0) return "resumen.modos";
  for (let i = 0; i < resumen.modos.length; i += 1) {
    const why = unreadableMultipointMode(resumen.modos[i], i);
    if (why) return why;
  }
  if (!finiteNonNegative(resumen.coste_total)) return "resumen.coste_total";
  if (!isStringList(resumen.deriva_aceptada)) return "resumen.deriva_aceptada";
  if (!Array.isArray(resumen.avisos) || !resumen.avisos.every((a) => typeof a === "string" || isPlainRecord(a))) {
    return "resumen.avisos";
  }
  return null;
}

/** Cambio de modos de una propuesta `system_risk_propose` (23-14, FE-CR-01). */
export type RiskModeChange =
  | { kind: "absent" }
  | { kind: "unreadable" }
  | { kind: "set"; after: string[]; before: string[] | null; widened: boolean };

function modeIdList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  if (!value.every((v) => typeof v === "string" && v.trim() !== "")) return null;
  return [...(value as string[])];
}

/**
 * Qué hace con los modos una propuesta de riesgo (FE-CR-01): `absent` si no trae `mode_ids`, `unreadable` si
 * `mode_ids` (o `riesgo.mode_ids_actual`) no es una lista de textos no en blanco, o `set` con el después, el
 * antes (los modos vigentes de un `puntuar`, si llegan) y si ensancha el riesgo a todos los modos. La lista
 * vacía es legítima («en todos los modos») y no es ilegible.
 *
 * Un solo predicado para la puerta de aprobación y el cuerpo de la tarjeta, como `unreadableDraftBlocks`
 * (D-115, FE-CR-02): lo ilegible bloquea en vez de ocultarse. Pura: sin React, i18n ni DOM.
 */
export function riskModeChange(payload: unknown): RiskModeChange {
  if (!isPlainRecord(payload) || !("mode_ids" in payload)) return { kind: "absent" };
  const after = modeIdList(payload.mode_ids);
  if (after === null) return { kind: "unreadable" };
  let before: string[] | null = null;
  const riesgo = payload.riesgo;
  if (isPlainRecord(riesgo) && "mode_ids_actual" in riesgo) {
    before = modeIdList(riesgo.mode_ids_actual);
    if (before === null) return { kind: "unreadable" };
  }
  const widened = after.length === 0 && payload.accion === "puntuar" && (before === null || before.length > 0);
  return { kind: "set", after, before, widened };
}
