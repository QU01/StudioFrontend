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
  GateCriterionStatus,
  HookContractStatus,
  ImpactLabel,
  ImpactResult,
  InterfaceJson,
  LifecycleCriterion,
  LifecycleGateRule,
  LogicalElementJson,
  NeedJson,
  PortJson,
  ProductNodeJson,
  QuantityJson,
  RelationType,
  ReqifApplyRequest,
  ReqifDecision,
  ReqifDecisionName,
  ReqifItemClass,
  ReqifProposal,
  RequirementJson,
  ResidualRow,
  SysmlCoverage,
  SysmlCoverageState,
  SystemFunctionJson,
  SystemSpecJson,
  TipoFlujo,
  TpmElement,
  TraceEndpoint,
  TraceMatrixColumn,
  TraceRelation,
  TraceThread,
  TraceThreadNode,
  TraceThreadRole,
  TraceView,
  VcrmCaseRow,
  ValidationNeedRow,
  VcrmRow,
  Verdict,
  ChangeRequestState,
  DecisionJson,
  DecisionTable,
  DecisionTableCell,
  MeasureTrend,
  Merge3Choice,
  Merge3ItemType,
  Merge3Proposal,
  Merge3Resolution,
  PublishGateCode,
  ReviewItemView,
  VariantDiffItem,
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
  // Fase 27: aviso del validador y razones de una MoE que no tiene un punto del que leerse.
  "moes_sin_modo_unico",
  "escenario_de_otro_modo",
  "varios_modos_obligatorios",
  "punto_no_valido",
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
  // Reglas anteriores a la fase que devuelven sus rutas (borrador, registro, ruta y tope del fichero).
  "baseline_inexistente",
  "borrador_inexistente",
  "borrador_ilegible",
  "borrador_conflicto",
  "registro_alterado",
  "path_component",
  "evidencia_demasiado_grande",
  // Exportación SysML v2 (24-08).
  "sysml_requiere_2_0",
  "baseline_sin_fecha",
  // Fase 25 (2.0): gestión técnica — cambios, variantes, decisiones, hallazgos, paquetes y medidas (SYS-64..SYS-68).
  // Reglas P2 de la gestión (25-03, `management.REGLAS_25`).
  "cambio_baseline_ref_invalida",
  "cambio_estado_sin_registro",
  "etiqueta_variante_desconocida",
  "variante_origen_invalido",
  "variante_origen_mismo_sistema",
  "variante_origen_multiple",
  "variante_cambios_ignorados",
  "hallazgo_cierre_en_spec",
  "hallazgo_gate_invalido",
  "hallazgo_sin_accion",
  "hallazgo_sin_criterio",
  "medida_clase_ref_incoherente",
  "medida_ref_inexistente",
  "medida_sin_umbral",
  "medida_unidad_invalida",
  "paquete_ciclo",
  "paquete_nodo_inexistente",
  "paquete_sin_responsable",
  "paquete_sin_entrega",
  // Registro de cambios ECR/ECO y sus rutas (25-04, 25-06, 25-07).
  "entrada_invalida",
  "solicitud_inexistente",
  "solicitud_duplicada",
  "solicitud_no_evaluable",
  "base_inexistente",
  "orden_no_aprobable",
  "impacto_obsoleto",
  "sha256_invalido",
  "alcance_vacio",
  "alcance_invalido",
  "alcance_demasiado_grande",
  "riesgo_aceptado_incompleto",
  // Cierre de huecos de la fase 25 (25-24, 25-25): nombre que sólo difiere en mayúsculas (D-524) y
  // aprobación con impacto incompleto o ambiguo sin riesgo aceptado (D-526).
  "nombre_en_uso",
  "incertidumbre_sin_aceptar",
  "orden_no_rechazable",
  "orden_no_devolvible",
  "orden_no_reevaluable",
  "reevaluacion_innecesaria",
  "orden_no_contrastable",
  "orden_no_editable",
  "orden_excedida",
  "orden_no_publicable",
  "orden_no_publicada",
  "seguimiento_inexistente",
  "seguimiento_cerrado",
  "seguimiento_sin_evidencia",
  "rebase_innecesario",
  "version_existente",
  // Puerta de orden de cambio de la publicación y linaje (25-05, D-498..D-501, D-517, D-520, D-521).
  "requiere_orden_de_cambio",
  "revision_sin_base",
  "base_anterior_a_aprobacion",
  "contraste_obsoleto",
  "reevaluacion_requerida",
  "orden_de_otra_base",
  "variante_origen_inexistente",
  "linaje_invalido",
  "linaje_duplicado",
  "predecesora_no_registrada",
  // Comparación a tres vías (25-02, los cinco códigos de `Merge3Error`).
  "discrepancias_sin_resolver",
  "propuesta_obsoleta",
  "resolucion_invalida",
  "propuesta_truncada",
  "esquema_incompatible",
  // Variantes (25-08).
  "variante_sin_origen",
  "variante_origen_retirado",
  "version_inexistente",
  "baseline_no_posterior",
  "baseline_retirada",
  // Hallazgos de revisión (25-09) y su causa en los gates.
  "rid_bloqueante_abierto",
  "hallazgos_ilegibles",
  "hallazgo_sin_registro",
  "hallazgo_cierre_sin_registro",
  "hallazgo_inexistente",
  "hallazgo_duplicado",
  "hallazgo_invalido",
  "hallazgo_no_abierto",
  "hallazgo_no_cerrado",
  "hallazgo_sin_motivo",
  "cierre_sin_accion",
  "cierre_sin_evidencia",
  "cierre_sin_confirmacion",
  "evidencia_inexistente",
  "riesgo_aceptado_no_es_evidencia",
  // Tendencia de medidas (25-10).
  "medida_sin_dato",
  "medida_unidad_incompatible",
  "medida_sin_campana",
  // Decisiones con alternativas (25-11).
  "decision_criterio_duplicado",
  "decision_alternativa_duplicada",
  "decision_criterio_inexistente",
  "decision_dato_duplicado",
  "decision_dato_tipo_incoherente",
  "decision_unidad_incompatible",
  "decision_elegida_inexistente",
  "decision_sin_criterio_determinante",
  "decision_dato_pendiente_sin_justificar",
  "decision_alternativa_ref_inexistente",
  "decision_sustituye_inexistente",
  "decision_sustitucion_ciclo",
  "decision_sustitucion_ambigua",
  "decision_sustitucion_sin_motivo",
  "decision_valoraciones_obsoletas",
  // Paquetes de trabajo y seguimiento (25-12).
  "paquete_invalido",
  "paquete_inexistente",
  "paquete_transicion_invalida",
  "paquete_estado_sin_registro",
  "paquete_pendiente",
  "tendencia_desfavorable",
  // Ciclo de vida configurado, tareas y especificaciones de la spec (26-02, `lifecycle.REGLAS_26`).
  "lifecycle_plantilla_faltante",
  "lifecycle_plantilla_duplicada",
  "lifecycle_orden_plantilla",
  "lifecycle_regla_desconocida",
  "lifecycle_gate_inexistente",
  "lifecycle_gate_duplicado_en_etapas",
  "lifecycle_etapa_desordenada",
  "lifecycle_control_posterior_al_producto",
  "tarea_sin_componente",
  "tarea_nodo_inexistente",
  "especificacion_sin_nodo",
  "especificacion_nodo_no_hoja",
  // Criterios de gate, su confirmación y los hallazgos de gates añadidos (26-03, 26-16).
  "criterio_gate_pendiente",
  "criterio_gate_fallido",
  "gate_previo_no_verde",
  "criterio_inexistente",
  "criterio_automatico",
  "criterio_ya_confirmado",
  "criterio_sin_evidencia",
  "sin_confirmacion_vigente",
  "revocacion_sin_motivo",
  "nota_demasiado_larga",
  "evidencia_ambigua",
  "evidencia_no_valida",
  "campana_no_heredable",
  "hallazgo_criterio_inexistente",
  "hallazgo_gate_retirado",
  "hallazgo_gate_movido",
  // Unidades construidas, mediciones y desviaciones (26-04).
  "baseline_no_aprobada",
  "aprobacion_revocada",
  "nodo_inexistente",
  "unidad_duplicada",
  "unidad_inexistente",
  "unidad_invalida",
  "valor_no_finito",
  "sin_evidencia",
  "estado_invalido",
  "desviacion_duplicada",
  "desviacion_inexistente",
  "desviacion_ya_resuelta",
  "resolucion_sin_justificacion",
  "resolucion_requiere_ecr",
  "sin_medicion",
  "sin_valor_esperado",
  "depende_del_modo",
  "unidad_esperada_sin_declarar",
  "no_comparable",
  "campana_no_disponible",
  "componente_externo_sin_firma",
  "asignacion_no_disponible",
  // Entrega, incidencias, mantenimiento y retiro (26-06).
  "entrega_ya_inicializada",
  "entrega_item_duplicado",
  "entrega_item_inexistente",
  "entrega_sin_responsable",
  "entrega_sin_items",
  "entrega_obligatorios_pendientes",
  "entrega_ya_cerrada",
  "incidencia_duplicada",
  "incidencia_invalida",
  "incidencia_sin_modos",
  "incidencia_sin_requisitos",
  "incidencia_inexistente",
  "incidencia_transicion_invalida",
  "incidencia_ya_cerrada",
  "modo_inexistente",
  "requisito_inexistente",
  "tarea_duplicada",
  "tarea_inexistente",
  "tarea_transicion_invalida",
  "tarea_ya_cerrada",
  "cierre_sin_responsable",
  // Especificaciones a proveedor y matriz de cumplimiento (26-05).
  "especificacion_inexistente",
  "especificacion_id_invalido",
  "especificacion_sin_alcance",
  "especificacion_de_otro_nodo",
  "especificacion_de_otro_proveedor",
  "proveedor_requerido",
  "item_inexistente",
  "item_fuera_de_alcance",
  "revision_inexistente",
  "revision_superada",
  "revision_concurrente",
  "revision_sin_cambios",
  "asignacion_invalida",
  "asignacion_ambigua",
  "asignacion_no_calculada",
  "dictamen_sin_evidencia",
  "fecha_invalida",
  "texto_invalido",
  "texto_demasiado_largo",
  // Comunes a las rutas HTTP de los registros nuevos (26-07).
  "sistema_inexistente",
  "evidencia_vacia",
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

/**
 * Gates de la aprobación del producto (los de la plantilla y los añadidos antes de G6) y gates posteriores a G6,
 * cada grupo en el orden del servidor (D-536, D-538). Sin `posicion`, un gate es del producto.
 */
export function splitProductAndPostGates(gates: readonly Gate[]): { productGates: Gate[]; postGates: Gate[] } {
  return {
    productGates: gates.filter((g) => g.posicion !== "post_g6"),
    postGates: gates.filter((g) => g.posicion === "post_g6"),
  };
}

const TEMPLATE_GATE_IDS = ["G1", "G2", "G3", "G4", "G5", "G6"] as const;

/**
 * Gates declarados en la spec si el ciclo de vida está completo: los seis de la plantilla presentes, como
 * exige `has_valid_lifecycle`. El orden y los controles los juzga el servidor. `[]` si no: el marcador
 * `lifecycle` de una baseline anterior a la fase 26 no configura nada.
 */
function declaredLifecycleGates(spec: Pick<SystemSpecJson, "lifecycle"> | null | undefined): LifecycleGateRule[] {
  const gates = spec?.lifecycle?.gates ?? [];
  const ids = new Set(gates.map((g) => g.id));
  return TEMPLATE_GATE_IDS.every((id) => ids.has(id)) ? gates : [];
}

/**
 * Ids de los gates del sistema: los del veredicto si los trae, los de la spec si su ciclo de vida está completo
 * y, si no, G1–G6 (D-536).
 */
export function lifecycleGateIds(
  spec: Pick<SystemSpecJson, "lifecycle"> | null | undefined,
  gates?: readonly Pick<Gate, "gate">[] | null,
): string[] {
  if (gates && gates.length > 0) return gates.map((g) => g.gate);
  const declared = declaredLifecycleGates(spec);
  return declared.length > 0 ? declared.map((g) => g.id) : [...TEMPLATE_GATE_IDS];
}

/**
 * Criterios que declara un gate. Con alguno, un hallazgo tiene que nombrar uno por su id
 * (`hallazgo_criterio_inexistente`); con ninguno, el criterio es texto libre.
 */
export function lifecycleGateCriteria(
  spec: Pick<SystemSpecJson, "lifecycle"> | null | undefined,
  gateId: string,
): LifecycleCriterion[] {
  return declaredLifecycleGates(spec).find((g) => g.id === gateId)?.criterios ?? [];
}

/** Criterios de un gate que no se cumplen y sólo avisan; los que bloquean ya son causas del gate (D-537). */
export function gateCriterionWarnings(g: Pick<Gate, "criterios">): GateCriterionStatus[] {
  return (g.criterios ?? []).filter((c) => c.efecto === "avisa" && c.estado !== "pasa");
}

/** Resumen de un veredicto que el catálogo cachea por versión y campaña; `firstNotGreen`, sólo del producto (D-538). */
export type VerdictSummary = {
  firstNotGreen: string | null;
  hasCampaign: boolean;
  aprobable: boolean;
};

export function summarizeVerdict(v: Verdict): VerdictSummary {
  const { productGates } = splitProductAndPostGates(v.gates ?? []);
  return { firstNotGreen: firstNotGreen(productGates), hasCampaign: v.campana != null, aprobable: v.aprobable === true };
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
 * verdes y campaña que cierra (p. ej. uno simulado) sale con `canSign` falso y `reason` nulo. Un gate
 * posterior a G6 no cuenta: bloquea el avance posterior, no la aprobación del producto (D-538).
 */
export function signAvailability(v: Verdict | null): { canSign: boolean; reason: SignReason } {
  if (!v) return { canSign: false, reason: { kind: "loading" } };
  if (v.aprobacion?.vigente) return { canSign: false, reason: { kind: "approved" } };
  const { productGates } = splitProductAndPostGates(v.gates ?? []);
  const gate = firstNotGreen(productGates);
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
  // Multipunto: que cierre la baseline lo decide el servidor con su veredicto global.
  if (row.estado === "completada") {
    return { ...base, eligibility: base.latestValid ? "valida" : "diagnostico", disabled: false, reason: null };
  }
  return { ...base, latestValid: false, eligibility: "no_elegible", disabled: true, reason: null };
}

// ── Estado de una campaña ────────────────────────────────────────────────────

export type CampaignStateKind =
  | "completada"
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
    case "completada":
      return "completada";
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
export type DraftReviewBlock = "conexiones" | "hoja_externa" | "integracion" | "ciclo_vida" | "acuerdos";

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
 * `diff_contra_propuesta_id` ausente, `null` o texto. La evidencia esperada de un paso y cada fila de
 * `evidencia_cambiada` (D-550), si están, son textos: si no, el cambio no se vería antes de aceptar.
 */
function readableIntegracion(v: unknown): boolean {
  if (!isPlainRecord(v) || !isRecordListList(v.etapas)) return false;
  if (v.etapas.some((etapa) => etapa.some((paso) => !isOptionalText(paso.evidencia_esperada)))) return false;
  if ("evidencia_cambiada" in v) {
    const cambiada = v.evidencia_cambiada;
    if (!isRecordList(cambiada)) return false;
    if (!cambiada.every((c) => isFilledText(c.step_id) && typeof c.antes === "string" && typeof c.despues === "string")) return false;
  }
  for (const key of INTEGRATION_DIFF_LISTS) {
    if (key in v && !isRecordList(v[key])) return false;
  }
  const against = v.diff_contra_propuesta_id;
  return against === undefined || against === null || typeof against === "string";
}

const SHA256_HEX = /^[0-9a-f]{64}$/;

function isFilledText(v: unknown): v is string {
  return typeof v === "string" && v.trim() !== "";
}

function isOptionalText(v: unknown): boolean {
  return v === undefined || typeof v === "string";
}

/**
 * Forma común de `ciclo_vida` y `acuerdos` (D-551, 26-08): la `baseline` completa (`ref`, `version`,
 * `sha256`), los `cambios` con `accion`, `seccion`, `id` y `resumen` de texto y la `evidencia_referenciada` con
 * `ref`, `verificada` booleana y `detalle` de texto si viene. Sin ese booleano, una ejecución sin registro real
 * pasaría por comprobada; un cambio sin acción ni resumen legibles se aceptaría sin verlo.
 */
function readableLifecycleBlock(v: unknown): boolean {
  if (!isPlainRecord(v) || !isPlainRecord(v.baseline)) return false;
  const { ref, version, sha256 } = v.baseline;
  return (
    isFilledText(ref) &&
    isFilledText(version) &&
    typeof sha256 === "string" &&
    SHA256_HEX.test(sha256) &&
    isRecordList(v.cambios) &&
    v.cambios.every(
      (c) => isFilledText(c.accion) && typeof c.seccion === "string" && typeof c.id === "string" && typeof c.resumen === "string",
    ) &&
    isRecordList(v.evidencia_referenciada) &&
    v.evidencia_referenciada.every(
      (e) => isFilledText(e.ref) && typeof e.verificada === "boolean" && isOptionalText(e.tipo) && isOptionalText(e.detalle),
    )
  );
}

/** `ciclo_vida`: gates, as-built, entrega, incidencias, mantenimiento y retiro. */
function readableCicloVida(v: unknown): boolean {
  return readableLifecycleBlock(v);
}

/** `acuerdos`: especificaciones a proveedor. */
function readableAcuerdos(v: unknown): boolean {
  return readableLifecycleBlock(v);
}

/**
 * Bloques de revisión de una tarjeta de `system_propose_draft` que llegan con una forma ilegible
 * (FE-CR-02, D-464), en el orden fijo `conexiones`, `hoja_externa`, `integracion`, `ciclo_vida`,
 * `acuerdos`; lista vacía = todos los presentes se pueden leer.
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
  if ("ciclo_vida" in payload && !readableCicloVida(payload.ciclo_vida)) out.push("ciclo_vida");
  if ("acuerdos" in payload && !readableAcuerdos(payload.acuerdos)) out.push("acuerdos");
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

// ── Tarjeta `system_change_propose` (25-17, 25-26; SYS-68, D-497, D-532, D-115) ─────────

/** Elemento de una solicitud de cambio: sección de la spec e id (`general` para la ficha general). */
export interface HitlChangeRef {
  seccion: string;
  id: string;
}

/** Impacto de la tarjeta (`changes.impact_union` de 25-14), ya leído. */
export interface HitlChangeImpact {
  resultados: { seccion: string; id: string; etiqueta: string }[];
  impacto_ids: unknown[];
  elementos_nuevos: HitlChangeRef[];
  ambiguos: HitlChangeRef[];
  impacto_incompleto: boolean;
  truncado: boolean;
  total: number;
}

function hitlFiniteNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function readableHitlChangeRef(v: unknown): v is HitlChangeRef & Record<string, unknown> {
  return isPlainRecord(v) && typeof v.seccion === "string" && typeof v.id === "string";
}

/** Elementos `{seccion, id}` legibles de una lista; descarta en silencio el resto (lo detecta `unreadableChangeProposal`). */
export function readHitlChangeRefs(v: unknown): HitlChangeRef[] {
  if (!Array.isArray(v)) return [];
  const out: HitlChangeRef[] = [];
  for (const item of v) {
    if (readableHitlChangeRef(item)) out.push({ seccion: item.seccion, id: item.id });
  }
  return out;
}

/**
 * Impacto de la tarjeta (`changes.impact_union` de 25-14) leído a la defensiva, o `null` si no tiene la forma
 * mínima (`total` numérico, `impacto_ids` y `resultados` como listas): la puerta y el cuerpo usan el mismo
 * predicado, así no pueden divergir. Movido tal cual desde `SystemHitlContent.tsx` (25-26).
 */
export function readHitlChangeImpact(v: unknown): HitlChangeImpact | null {
  if (!isPlainRecord(v)) return null;
  const total = hitlFiniteNumber(v.total);
  if (total === null || !Array.isArray(v.impacto_ids) || !Array.isArray(v.resultados)) return null;
  const resultados: HitlChangeImpact["resultados"] = [];
  for (const item of v.resultados) {
    if (readableHitlChangeRef(item)) {
      resultados.push({ seccion: item.seccion, id: item.id, etiqueta: typeof item.etiqueta === "string" ? item.etiqueta : "" });
    }
  }
  return {
    resultados,
    impacto_ids: v.impacto_ids,
    elementos_nuevos: readHitlChangeRefs(v.elementos_nuevos),
    ambiguos: readHitlChangeRefs(v.ambiguos),
    impacto_incompleto: v.impacto_incompleto === true,
    truncado: v.truncado === true,
    total,
  };
}

/**
 * Primera ruta ilegible de la carga de `system_change_propose`, o `null` si se lee entera (D-532, FE-WR-04):
 * `ref_ids` tiene que ser una lista NO vacía de `{seccion, id}` y cada fila de `impacto.resultados` también.
 * Los lectores descartan en silencio lo que no leen; este predicado lo convierte en bloqueo, así la persona no
 * acepta una solicitud con elementos que no ha visto (D-115). Lo comparten la puerta y el cuerpo de la tarjeta.
 * No mira `cr_id`, `ref` ni `titulo` (la puerta los comprueba aparte). Pura: sin React, i18n ni DOM.
 */
export function unreadableChangeProposal(payload: unknown): string | null {
  const p = isPlainRecord(payload) ? payload : {};
  const refs = p.ref_ids;
  if (!Array.isArray(refs) || refs.length === 0) return "ref_ids";
  for (let i = 0; i < refs.length; i += 1) {
    if (!readableHitlChangeRef(refs[i])) return `ref_ids[${i}]`;
  }
  if (readHitlChangeImpact(p.impacto) === null) return "impacto";
  const rows = (p.impacto as Record<string, unknown>).resultados as unknown[];
  for (let i = 0; i < rows.length; i += 1) {
    if (!readableHitlChangeRef(rows[i])) return `impacto.resultados[${i}]`;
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

// ── Fase 24: traza, impacto e intercambio (SYS-60..SYS-63; D-484, D-485, D-486, D-491, D-492, D-497) ──
//
// Todo puro: sin DOM, red, reloj ni azar. Los componentes de las Pantallas 6 y del editor sólo pintan lo
// que deciden estas funciones. Los textos que llegan del servidor o de un fichero se devuelven como
// cadenas, nunca como HTML (T-24-50).

const RELATION_ORIGINS: ReadonlySet<string> = new Set(["implicita", "explicita", "ambas"]);
const TRACE_COLUMNS = ["origen", "satisface", "verifica", "valida"] as const satisfies readonly TraceMatrixColumn[];
const THREAD_ROLES: ReadonlySet<string> = new Set([
  "origen",
  "ascendiente",
  "raiz",
  "descendiente",
  "satisface",
  "asignado",
  "verifica",
  "valida",
] satisfies TraceThreadRole[]);
const HOOK_STATUSES: ReadonlySet<string> = new Set([
  "sin_codigo",
  "sin_contrato",
  "incompleto",
  "completo",
  "no_aplica",
] satisfies HookContractStatus[]);
const REQIF_CLASSES: ReadonlySet<string> = new Set([
  "nuevo",
  "sin_cambios",
  "solo_fuera",
  "solo_local",
  "conflicto",
  "sugerencia",
  "retirada_propuesta",
] satisfies ReqifItemClass[]);
const REQIF_DECISIONS: ReadonlySet<string> = new Set([
  "adoptar_externo",
  "conservar_local",
  "crear",
  "omitir",
  "confirmar_sugerencia",
  "retirar",
  "conservar",
] satisfies ReqifDecisionName[]);
const SYSML_STATES: ReadonlySet<string> = new Set([
  "exportado",
  "con_perdida",
  "parcial",
  "fuera",
  "sin_elementos",
] satisfies SysmlCoverageState[]);
const RELATION_TYPE_SET: ReadonlySet<string> = new Set(RELATION_TYPES);
const IMPACT_LABEL_SET: ReadonlySet<string> = new Set(IMPACT_LABELS);
const AUDIT_SEVERITY_SET: ReadonlySet<string> = new Set(AUDIT_SEVERITIES);

const isStr = (v: unknown): v is string => typeof v === "string";
const isStrOrNull = (v: unknown): v is string | null => v === null || typeof v === "string";
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isEndpoint = (v: unknown): v is Record<string, unknown> & TraceEndpoint =>
  isPlainRecord(v) && isStr(v.seccion) && isStr(v.id);

/** Primer índice de `list` que no cumple `ok` con su motivo, o `null` si todos cumplen. */
function firstBad(list: readonly unknown[], path: string, check: (item: unknown, at: string) => string | null): string | null {
  for (let i = 0; i < list.length; i += 1) {
    const why = check(list[i], `${path}[${i}]`);
    if (why !== null) return why;
  }
  return null;
}

function unreadableStringList(v: unknown, path: string): string | null {
  if (!Array.isArray(v)) return path;
  return firstBad(v, path, (s, at) => (isStr(s) ? null : at));
}

function unreadableRelation(r: unknown, at: string): string | null {
  if (!isPlainRecord(r)) return at;
  if (!isStr(r.tipo) || !RELATION_TYPE_SET.has(r.tipo)) return `${at}.tipo`;
  if (!isStr(r.origen) || !RELATION_ORIGINS.has(r.origen)) return `${at}.origen`;
  if (!isEndpoint(r.source)) return `${at}.source`;
  if (!isEndpoint(r.target)) return `${at}.target`;
  if (!isStrOrNull(r.id)) return `${at}.id`;
  if (!Array.isArray(r.procedencia)) return `${at}.procedencia`;
  if (r.inusual !== undefined && !isStrOrNull(r.inusual)) return `${at}.inusual`;
  return null;
}

function unreadableMatrixRow(row: unknown, at: string): string | null {
  if (!isPlainRecord(row) || !isStr(row.id)) return at;
  if (!isPlainRecord(row.celdas)) return `${at}.celdas`;
  const celdas = row.celdas;
  for (const col of TRACE_COLUMNS) {
    const cell = celdas[col];
    if (!Array.isArray(cell)) return `${at}.celdas.${col}`;
    const why = firstBad(cell, `${at}.celdas.${col}`, (e, eat) =>
      isEndpoint(e) && isCount(e.arista) && isBool(e.cuenta) && isBool(e.directo) ? null : eat,
    );
    if (why !== null) return why;
  }
  return unreadableStringList(row.huecos, `${at}.huecos`);
}

function unreadableHookEntry(h: unknown, at: string): string | null {
  if (!isPlainRecord(h) || !isStr(h.hook)) return at;
  if (!isStr(h.estado) || !HOOK_STATUSES.has(h.estado)) return `${at}.estado`;
  if (!isBool(h.tiene_codigo) || !isBool(h.tiene_contrato)) return `${at}.tiene_codigo`;
  for (const k of ["faltan", "probables_no_declaradas", "sin_uso", "inexistentes", "unidades_incompatibles"] as const) {
    const list = h[k];
    if (!Array.isArray(list)) return `${at}.${k}`;
    const why = firstBad(list, `${at}.${k}`, (s, sat) => (isPlainRecord(s) && isStr(s.tipo) && isStr(s.ref) ? null : sat));
    if (why !== null) return why;
  }
  const indet = h.indeterminados_sin_comodin;
  if (!Array.isArray(indet)) return `${at}.indeterminados_sin_comodin`;
  const whyIndet = firstBad(indet, `${at}.indeterminados_sin_comodin`, (i, iat) =>
    isPlainRecord(i) && isPlainRecord(i.contenedor) && isStr(i.motivo) && (i.sentido === "entrada" || i.sentido === "salida")
      ? null
      : iat,
  );
  if (whyIndet !== null) return whyIndet;
  for (const k of ["propuesta", "contrato"] as const) {
    const c = h[k];
    if (c !== null && c !== undefined && !(isPlainRecord(c) && Array.isArray(c.inputs) && Array.isArray(c.outputs))) return `${at}.${k}`;
  }
  return null;
}

function unreadableThread(hilo: unknown, at: string): string | null {
  if (!isPlainRecord(hilo)) return at;
  if (!isEndpoint(hilo.raiz)) return `${at}.raiz`;
  if (!Array.isArray(hilo.nodos)) return `${at}.nodos`;
  const why = firstBad(hilo.nodos, `${at}.nodos`, (n, nat) => {
    if (!isEndpoint(n)) return nat;
    if (!isStr(n.rol) || !THREAD_ROLES.has(n.rol)) return `${nat}.rol`;
    if (!isNum(n.nivel)) return `${nat}.nivel`;
    if (n.padre !== null && !isEndpoint(n.padre)) return `${nat}.padre`;
    if (n.arista !== null && !isCount(n.arista)) return `${nat}.arista`;
    return unreadableStringList(n.notas, `${nat}.notas`);
  });
  if (why !== null) return why;
  if (!Array.isArray(hilo.aristas) || !hilo.aristas.every(isCount)) return `${at}.aristas`;
  if (!isBool(hilo.truncado)) return `${at}.truncado`;
  if (!isCount(hilo.total_nodos)) return `${at}.total_nodos`;
  return unreadableStringList(hilo.notas, `${at}.notas`);
}

function unreadableAudit(a: unknown, at: string): string | null {
  if (!isPlainRecord(a) || !Array.isArray(a.hallazgos)) return at;
  const why = firstBad(a.hallazgos, `${at}.hallazgos`, (f, fat) => {
    if (!isPlainRecord(f) || !isStr(f.regla) || !isStr(f.campo)) return fat;
    if (!isStr(f.severidad) || !AUDIT_SEVERITY_SET.has(f.severidad)) return `${fat}.severidad`;
    if (!isPlainRecord(f.correccion) || !isStr(f.correccion.descripcion)) return `${fat}.correccion`;
    return null;
  });
  if (why !== null) return why;
  if (!isPlainRecord(a.resumen)) return `${at}.resumen`;
  return isBool(a.truncado) ? null : `${at}.truncado`;
}

/**
 * Motivo por el que una respuesta de la traza (`GET/POST …/trace`) no se puede pintar, o `null` si se puede.
 * Fallo cerrado (T-24-49): una lista que falta, un tipo de relación, un origen, un rol o una severidad que el
 * cliente no conoce, un extremo sin sección o sin id o una fila de la matriz sin sus celdas son error; la
 * vista enseña el estado de error en vez de una traza parcial. La forma 1.x (`traza: null` con `mensaje`) es
 * legible.
 */
export function unreadableTraceView(payload: unknown): string | null {
  if (!isPlainRecord(payload) || !isStr(payload.ref)) return "respuesta";
  if (!Array.isArray(payload.notas)) return "notas";
  const whyNotas = firstBad(payload.notas, "notas", (n, at) => (isPlainRecord(n) && isStr(n.regla) && isStr(n.mensaje) ? null : at));
  if (whyNotas !== null) return whyNotas;
  if (payload.auditoria !== undefined) {
    const whyAudit = unreadableAudit(payload.auditoria, "auditoria");
    if (whyAudit !== null) return whyAudit;
  }
  const traza = payload.traza;
  if (traza === null) return isStr(payload.mensaje) ? null : "mensaje";
  if (!isPlainRecord(traza)) return "traza";
  if (!Array.isArray(traza.nodos)) return "traza.nodos";
  const whyNodes = firstBad(traza.nodos, "traza.nodos", (n, at) =>
    isEndpoint(n) && isStr(n.nombre) && isBool(n.retirado) ? null : at,
  );
  if (whyNodes !== null) return whyNodes;
  if (!Array.isArray(traza.relaciones)) return "traza.relaciones";
  const whyRels = firstBad(traza.relaciones, "traza.relaciones", unreadableRelation);
  if (whyRels !== null) return whyRels;
  if (!isPlainRecord(traza.matriz) || !Array.isArray(traza.matriz.filas)) return "traza.matriz";
  const whyRows = firstBad(traza.matriz.filas, "traza.matriz.filas", unreadableMatrixRow);
  if (whyRows !== null) return whyRows;
  if (!isPlainRecord(traza.cobertura) || !isPlainRecord(traza.cobertura.columnas)) return "traza.cobertura";
  if (!Array.isArray(traza.hooks)) return "traza.hooks";
  const whyHooks = firstBad(traza.hooks, "traza.hooks", unreadableHookEntry);
  if (whyHooks !== null) return whyHooks;
  if (traza.hilo !== null) {
    const whyThread = unreadableThread(traza.hilo, "traza.hilo");
    if (whyThread !== null) return whyThread;
  }
  const t = traza.truncado;
  if (!isPlainRecord(t) || !isBool(t.nodos) || !isBool(t.relaciones)) return "traza.truncado";
  if (!isCount(traza.total_nodos)) return "traza.total_nodos";
  if (!isCount(traza.total_relaciones)) return "traza.total_relaciones";
  return null;
}

/** Motivo por el que un prevuelo de campaña (`preflight`, D-489) no se puede pintar, o `null`. */
export function unreadablePreflight(p: unknown, at = "preflight"): string | null {
  if (!isPlainRecord(p)) return at;
  if (!isBool(p.modal)) return `${at}.modal`;
  for (const k of ["vigentes", "repetir", "revision_humana", "bloqueos"] as const) {
    const list = p[k];
    if (!Array.isArray(list) || !list.every(isPlainRecord)) return `${at}.${k}`;
  }
  if (p.modos !== null && !(Array.isArray(p.modos) && p.modos.every(isPlainRecord))) return `${at}.modos`;
  return unreadableStringList(p.notas, `${at}.notas`);
}

/**
 * Motivo por el que una respuesta de impacto (`GET/POST …/impact`) no se puede pintar, o `null`. Acepta la
 * respuesta de sólo prevuelo (`{ref, preflight}`). Una etiqueta desconocida, un camino sin forma, un
 * `impacto_incompleto` que no es lista o un `truncado` sin sus tres marcas son error (T-24-49). El `tipo` de
 * cada paso no se juzga contra `RELATION_TYPES`: el grafo de dependencias tiene más (contención, interfaz,
 * hooks…).
 */
export function unreadableImpact(payload: unknown): string | null {
  if (!isPlainRecord(payload) || !isStr(payload.ref)) return "respuesta";
  if (payload.preflight !== undefined) {
    const whyPre = unreadablePreflight(payload.preflight);
    if (whyPre !== null) return whyPre;
    if (payload.resultados === undefined) return null;
  }
  if (!Array.isArray(payload.resultados)) return "resultados";
  if (!isEndpoint(payload.elemento)) return "elemento";
  const whyRes = firstBad(payload.resultados, "resultados", (r, at) => {
    if (!isEndpoint(r)) return at;
    if (!isStr(r.etiqueta) || !IMPACT_LABEL_SET.has(r.etiqueta)) return `${at}.etiqueta`;
    if (!isCount(r.saltos)) return `${at}.saltos`;
    if (!Array.isArray(r.camino)) return `${at}.camino`;
    const whyStep = firstBad(r.camino, `${at}.camino`, (s, sat) => {
      if (!isEndpoint(s)) return sat;
      const a = s.arista;
      return isPlainRecord(a) && isStr(a.tipo) && isBool(a.cierta) && isStrOrNull(a.motivo) ? null : `${sat}.arista`;
    });
    if (whyStep !== null) return whyStep;
    return unreadableStringList(r.incertidumbre, `${at}.incertidumbre`);
  });
  if (whyRes !== null) return whyRes;
  if (!isPlainRecord(payload.resumen) || !IMPACT_LABELS.every((l) => isCount((payload.resumen as Record<string, unknown>)[l]))) {
    return "resumen";
  }
  const inc = payload.impacto_incompleto;
  if (!Array.isArray(inc) || !inc.every((i) => isPlainRecord(i) && isStr(i.hook) && isStr(i.motivo))) return "impacto_incompleto";
  const t = payload.truncado;
  if (!isPlainRecord(t) || !isBool(t.resultados) || !isBool(t.caminos) || !isBool(t.aristas)) return "truncado";
  if (!isCount(payload.total)) return "total";
  return null;
}

/** Motivo por el que una respuesta de `hook-io` no se puede pintar, o `null` (estado o sentido desconocido…). */
export function unreadableHookIo(payload: unknown): string | null {
  if (!isPlainRecord(payload) || !isStr(payload.ref)) return "respuesta";
  if (!Array.isArray(payload.hooks)) return "hooks";
  const why = firstBad(payload.hooks, "hooks", unreadableHookEntry);
  if (why !== null) return why;
  const v = payload.vocabulario;
  if (!isPlainRecord(v) || !["parametros", "qois", "nodos", "salidas"].every((k) => isCount(v[k]))) return "vocabulario";
  return null;
}

/**
 * Motivo por el que una propuesta de importación ReqIF no se puede pintar, o `null`. Una clase o una decisión
 * que el cliente no conoce, unos hashes que faltan, una revisión que no es entera o una marca
 * `sugerencias_truncadas` ausente son error: nunca se enseña una propuesta parcial como completa.
 */
export function unreadableReqifProposal(payload: unknown): string | null {
  if (!isPlainRecord(payload)) return "respuesta";
  if (!isStr(payload.file_sha256)) return "file_sha256";
  if (!isStr(payload.proposal_sha256)) return "proposal_sha256";
  if (!isCount(payload.draft_rev)) return "draft_rev";
  if (!isBool(payload.sugerencias_truncadas)) return "sugerencias_truncadas";
  if (!isPlainRecord(payload.resumen)) return "resumen";
  if (!Array.isArray(payload.contenido_perdido)) return "contenido_perdido";
  if (!Array.isArray(payload.atributos_sin_correspondencia)) return "atributos_sin_correspondencia";
  if (!Array.isArray(payload.items)) return "items";
  return firstBad(payload.items, "items", (it, at) => {
    if (!isPlainRecord(it) || !isStr(it.clave)) return at;
    if (!isStr(it.clase) || !REQIF_CLASSES.has(it.clase)) return `${at}.clase`;
    const d = it.decision_por_defecto;
    if (d !== null && !(isStr(d) && REQIF_DECISIONS.has(d))) return `${at}.decision_por_defecto`;
    const allowed = it.decisiones_permitidas;
    if (!Array.isArray(allowed) || !allowed.every((x) => isStr(x) && REQIF_DECISIONS.has(x))) return `${at}.decisiones_permitidas`;
    const whyBlocks = unreadableStringList(it.bloqueos, `${at}.bloqueos`);
    if (whyBlocks !== null) return whyBlocks;
    const c = it.coincidencia;
    if (!isPlainRecord(c) || !Array.isArray(c.candidatos) || !c.candidatos.every((k) => isPlainRecord(k) && isStr(k.local_id))) {
      return `${at}.coincidencia`;
    }
    if (it.externo !== null && !(isPlainRecord(it.externo) && isPlainRecord(it.externo.campos))) return `${at}.externo`;
    if (it.local !== null && !(isPlainRecord(it.local) && isStr(it.local.id))) return `${at}.local`;
    if (!isStrOrNull(it.local_id) || !isStrOrNull(it.id_propuesto)) return `${at}.local_id`;
    if (it.impacto !== undefined && it.impacto !== null && !(isPlainRecord(it.impacto) && isCount(it.impacto.total))) {
      return `${at}.impacto`;
    }
    if (it.impacto_omitido !== undefined && !isBool(it.impacto_omitido)) return `${at}.impacto_omitido`;
    return null;
  });
}

/** Motivo por el que un informe de cobertura SysML no se puede pintar, o `null` (cuenta no numérica, estado…). */
export function unreadableSysmlCoverage(payload: unknown): string | null {
  if (!isPlainRecord(payload)) return "respuesta";
  if (!isStr(payload.version_norma)) return "version_norma";
  if (!Array.isArray(payload.familias)) return "familias";
  const why = firstBad(payload.familias, "familias", (f, at) => {
    if (!isPlainRecord(f) || !isStr(f.familia)) return at;
    for (const k of ["elementos", "exportados", "con_perdida", "fuera"] as const) {
      if (!isCount(f[k])) return `${at}.${k}`;
    }
    if (!isStr(f.estado) || !SYSML_STATES.has(f.estado)) return `${at}.estado`;
    if (!isStr(f.nota)) return `${at}.nota`;
    return Array.isArray(f.fuera_detalle) ? null : `${at}.fuera_detalle`;
  });
  if (why !== null) return why;
  const t = payload.totales;
  if (!isPlainRecord(t) || !["elementos", "exportados", "con_perdida", "fuera"].every((k) => isCount(t[k]))) return "totales";
  if (!Array.isArray(payload.no_representable)) return "no_representable";
  return unreadableStringList(payload.notas, "notas");
}

// ── Selección compartida grafo ⇄ matriz (D-484) ──

/** Lo seleccionado en la Pantalla 6: un elemento, una relación (por `relationKey`) o una celda de la matriz. */
export type TraceSelection =
  | { kind: "elemento"; seccion: string; id: string }
  | { kind: "relacion"; key: string }
  | { kind: "celda"; requisito: string; columna: TraceMatrixColumn };

/** Lo que hay que resaltar en el grafo (nodos y aristas) y en la matriz (celdas). */
export interface TraceHighlights {
  nodes: ReadonlySet<string>;
  relations: ReadonlySet<string>;
  cells: ReadonlySet<string>;
}

/** Clave estable de una celda de la matriz: requisito y columna. */
export function cellKey(requisito: string, columna: TraceMatrixColumn): string {
  return JSON.stringify([requisito, columna]);
}

/**
 * Resaltado de una selección, el mismo para el grafo y para la matriz. Un elemento: su nodo, las relaciones
 * que lo tocan y las celdas de su fila (si es un requisito) y de las columnas donde sale. Una relación: ella,
 * sus dos extremos y las celdas que la usan. Una celda: ella, su requisito y cada relación y extremo que hay
 * detrás. Las celdas señalan relaciones por su índice en la lista COMPLETA del servidor: un índice que pasa de
 * la lista devuelta (traza recortada) no se resuelve, pero su extremo sí se resalta.
 */
export function selectionHighlights(view: TraceView, selection: TraceSelection | null): TraceHighlights {
  const nodes = new Set<string>();
  const relations = new Set<string>();
  const cells = new Set<string>();
  if (selection === null) return { nodes, relations, cells };
  const rels = view.relaciones;
  const addRelation = (r: TraceRelation) => {
    relations.add(relationKey(r));
    nodes.add(traceKey(r.source.seccion, r.source.id));
    nodes.add(traceKey(r.target.seccion, r.target.id));
  };
  if (selection.kind === "elemento") {
    const { seccion, id } = selection;
    nodes.add(traceKey(seccion, id));
    for (const r of rels) {
      const touches =
        (r.source.seccion === seccion && r.source.id === id) || (r.target.seccion === seccion && r.target.id === id);
      if (touches) relations.add(relationKey(r));
    }
    for (const row of view.matriz.filas) {
      for (const col of TRACE_COLUMNS) {
        const own = seccion === "requirements" && row.id === id;
        if (own || row.celdas[col].some((e) => e.seccion === seccion && e.id === id)) cells.add(cellKey(row.id, col));
      }
    }
  } else if (selection.kind === "relacion") {
    let index = -1;
    for (let i = 0; i < rels.length; i += 1) {
      if (relationKey(rels[i]) === selection.key) {
        index = i;
        break;
      }
    }
    if (index < 0) return { nodes, relations, cells };
    addRelation(rels[index]);
    for (const row of view.matriz.filas) {
      for (const col of TRACE_COLUMNS) {
        if (row.celdas[col].some((e) => e.arista === index)) cells.add(cellKey(row.id, col));
      }
    }
  } else {
    const row = view.matriz.filas.find((f) => f.id === selection.requisito);
    if (row === undefined) return { nodes, relations, cells };
    cells.add(cellKey(row.id, selection.columna));
    nodes.add(traceKey("requirements", row.id));
    for (const e of row.celdas[selection.columna]) {
      nodes.add(traceKey(e.seccion, e.id));
      const r = e.arista < rels.length ? rels[e.arista] : undefined;
      if (r !== undefined) addRelation(r);
    }
  }
  return { nodes, relations, cells };
}

/** Selección tras un clic en un nodo del grafo; el mismo nodo otra vez la quita. */
export function selectionFromNode(current: TraceSelection | null, seccion: string, id: string): TraceSelection | null {
  if (current?.kind === "elemento" && current.seccion === seccion && current.id === id) return null;
  return { kind: "elemento", seccion, id };
}

/** Selección tras un clic en una arista; la misma otra vez la quita. */
export function selectionFromRelation(
  current: TraceSelection | null,
  relation: { tipo: string; source: TraceEndpoint; target: TraceEndpoint },
): TraceSelection | null {
  const key = relationKey(relation);
  if (current?.kind === "relacion" && current.key === key) return null;
  return { kind: "relacion", key };
}

/** Selección tras un clic en una celda de la matriz; la misma otra vez la quita. */
export function selectionFromCell(
  current: TraceSelection | null,
  requisito: string,
  columna: TraceMatrixColumn,
): TraceSelection | null {
  if (current?.kind === "celda" && current.requisito === requisito && current.columna === columna) return null;
  return { kind: "celda", requisito, columna };
}

// ── Hilo con ramas agrupadas (D-485) ──

/** Hijos de un mismo rol por encima de los cuales un nodo del hilo agrupa el resto. */
export const THREAD_GROUP_LIMIT = 6;

/** Roles que nunca se esconden en un grupo: el camino hacia el origen y la evidencia de V&V. */
const THREAD_PROTECTED_ROLES: ReadonlySet<string> = new Set(["raiz", "origen", "ascendiente", "verifica", "valida"]);

/** Clave estable del grupo de hijos de `padre` con el rol `rol`. */
export function threadGroupKey(padre: TraceEndpoint, rol: TraceThreadRole): string {
  return JSON.stringify(["grupo", padre.seccion, padre.id, rol]);
}

/** Grupo de ramas: cuántos hijos esconde (`ocultos`) y si está expandido. */
export interface ThreadGroup {
  key: string;
  padre: TraceEndpoint;
  rol: TraceThreadRole;
  ocultos: number;
  expandido: boolean;
}

export interface GroupedThread {
  /** Nodos visibles, en el orden del servidor. */
  nodes: TraceThreadNode[];
  /** Grupos que existen (expandidos o no), en el orden en que aparece su primer hijo. */
  groups: ThreadGroup[];
  truncado: boolean;
  total_nodos: number;
}

/**
 * Agrupa las ramas largas del hilo (D-485). Un nodo con más de `limit` hijos de un mismo rol enseña los
 * primeros y un grupo con los demás; con su clave en `expanded` el grupo enseña todos y los demás grupos
 * siguen cerrados. Nunca se esconden la raíz, el camino hasta la necesidad de origen, la evidencia de
 * verificación y validación ni el camino hasta `selected`; tampoco un nodo del que cuelga algo de eso (así la
 * evidencia nunca queda sin su rama). Lo que cuelga de un nodo escondido también se esconde. Lineal en el
 * número de nodos; conserva la marca de recorte del servidor.
 */
export function groupThreadBranches(
  hilo: TraceThread,
  expanded: ReadonlySet<string>,
  options: { limit?: number; selected?: TraceEndpoint | null } = {},
): GroupedThread {
  const limit = options.limit ?? THREAD_GROUP_LIMIT;
  const nodes = hilo.nodos;
  const byKey = new Map<string, number>();
  nodes.forEach((n, i) => {
    const k = traceKey(n.seccion, n.id);
    if (!byKey.has(k)) byKey.set(k, i);
  });
  const parentIndex = nodes.map((n) => (n.padre ? (byKey.get(traceKey(n.padre.seccion, n.padre.id)) ?? -1) : -1));

  // Protegidos: roles fijos y el elemento seleccionado, con todos sus ascendientes (subida acotada).
  const keep = new Array<boolean>(nodes.length).fill(false);
  const protectUp = (start: number) => {
    let cur = start;
    let steps = 0;
    while (cur >= 0 && !keep[cur] && steps <= nodes.length) {
      keep[cur] = true;
      cur = parentIndex[cur];
      steps += 1;
    }
  };
  nodes.forEach((n, i) => {
    if (THREAD_PROTECTED_ROLES.has(n.rol)) protectUp(i);
  });
  const sel = options.selected;
  if (sel) {
    const i = byKey.get(traceKey(sel.seccion, sel.id));
    if (i !== undefined) protectUp(i);
  }

  // Hijos por (padre, rol) en orden; los que pasan del límite y no están protegidos se esconden.
  const buckets = new Map<string, number[]>();
  const bucketOrder: string[] = [];
  nodes.forEach((n, i) => {
    if (n.padre === null) return;
    const gk = threadGroupKey(n.padre, n.rol);
    let list = buckets.get(gk);
    if (list === undefined) {
      list = [];
      buckets.set(gk, list);
      bucketOrder.push(gk);
    }
    list.push(i);
  });
  const hidden = new Array<boolean>(nodes.length).fill(false);
  const groups: ThreadGroup[] = [];
  for (const gk of bucketOrder) {
    const members = buckets.get(gk)!;
    if (members.length <= limit) continue;
    const groupable = members.filter((i) => !keep[i]);
    const toHide = groupable.slice(limit);
    if (toHide.length === 0) continue;
    const first = nodes[members[0]];
    const isOpen = expanded.has(gk);
    groups.push({ key: gk, padre: first.padre!, rol: first.rol, ocultos: toHide.length, expandido: isOpen });
    if (!isOpen) for (const i of toHide) hidden[i] = true;
  }

  // Visible si no está escondido y su padre es visible (un padre que no llegó por el recorte cuenta como visible).
  const visible = new Array<boolean | undefined>(nodes.length).fill(undefined);
  const resolve = (start: number): boolean => {
    const chain: number[] = [];
    let cur = start;
    let result = true;
    while (cur >= 0) {
      const known = visible[cur];
      if (known !== undefined) {
        result = known;
        break;
      }
      if (hidden[cur]) {
        result = false;
        visible[cur] = false;
        break;
      }
      if (chain.length > nodes.length) break;
      chain.push(cur);
      cur = parentIndex[cur];
    }
    for (const c of chain) visible[c] = result;
    return visible[start] ?? result;
  };
  const out = nodes.filter((_, i) => resolve(i));
  return { nodes: out, groups, truncado: hilo.truncado, total_nodos: hilo.total_nodos };
}

// ── Layout del grafo de traza ──

export interface TraceGraphLayoutNode {
  key: string;
  seccion: string;
  id: string;
  layer: number;
  index: number;
  x: number;
  y: number;
}

export interface TraceGraphLayout {
  nodes: TraceGraphLayoutNode[];
  width: number;
  height: number;
}

export interface TraceGraphLayoutOptions {
  colGap?: number;
  rowGap?: number;
  margin?: number;
}

/**
 * Coloca el grafo de traza por capas de izquierda a derecha, sin dependencias y de forma determinista. Cada
 * arista va del destino al origen de la relación (la necesidad a la izquierda, lo que deriva de ella, lo que
 * lo satisface y lo que lo verifica después): orden de Kahn con capa = camino más largo desde las fuentes. Si
 * quedan nodos en un ciclo, se rompe por el primero declarado que falte y se sigue: cada nodo y cada arista se
 * procesan una vez (O(V+E)), así que nunca hace bucle. Ids repetidos: manda el primero; una relación con un
 * extremo desconocido o sobre sí misma no cuenta. Devuelve sólo posiciones.
 */
export function layoutTraceGraph(
  nodes: readonly TraceEndpoint[],
  relations: readonly { source: TraceEndpoint; target: TraceEndpoint }[],
  options: TraceGraphLayoutOptions = {},
): TraceGraphLayout {
  const colGap = options.colGap ?? 260;
  const rowGap = options.rowGap ?? 70;
  const margin = options.margin ?? 40;
  const order: TraceEndpoint[] = [];
  const indexOf = new Map<string, number>();
  for (const n of nodes) {
    const k = traceKey(n.seccion, n.id);
    if (indexOf.has(k)) continue;
    indexOf.set(k, order.length);
    order.push(n);
  }
  const count = order.length;
  const out: number[][] = Array.from({ length: count }, () => []);
  const indegree = new Array<number>(count).fill(0);
  for (const r of relations) {
    const from = indexOf.get(traceKey(r.target.seccion, r.target.id));
    const to = indexOf.get(traceKey(r.source.seccion, r.source.id));
    if (from === undefined || to === undefined || from === to) continue;
    out[from].push(to);
    indegree[to] += 1;
  }
  const layer = new Array<number>(count).fill(0);
  const done = new Array<boolean>(count).fill(false);
  const sequence: number[] = [];
  const queue: number[] = [];
  for (let i = 0; i < count; i += 1) if (indegree[i] === 0) queue.push(i);
  let head = 0;
  let scan = 0;
  while (sequence.length < count) {
    if (head === queue.length) {
      // Ciclo: se rompe por el primer nodo declarado que aún no se ha colocado.
      while (scan < count && done[scan]) scan += 1;
      queue.push(scan);
      indegree[scan] = 0;
    }
    const cur = queue[head];
    head += 1;
    if (done[cur]) continue;
    done[cur] = true;
    sequence.push(cur);
    for (const nxt of out[cur]) {
      if (done[nxt]) continue;
      if (layer[cur] + 1 > layer[nxt]) layer[nxt] = layer[cur] + 1;
      indegree[nxt] -= 1;
      if (indegree[nxt] === 0) queue.push(nxt);
    }
  }
  const rowsPerLayer: number[] = [];
  const placed: TraceGraphLayoutNode[] = [];
  let maxLayer = -1;
  for (const i of sequence) {
    const l = layer[i];
    const index = rowsPerLayer[l] ?? 0;
    rowsPerLayer[l] = index + 1;
    if (l > maxLayer) maxLayer = l;
    const n = order[i];
    placed.push({ key: traceKey(n.seccion, n.id), seccion: n.seccion, id: n.id, layer: l, index, x: margin + l * colGap, y: margin + index * rowGap });
  }
  const rows = rowsPerLayer.reduce((mx, v) => Math.max(mx, v ?? 0), 0);
  return {
    nodes: placed,
    width: maxLayer < 0 ? 0 : margin * 2 + maxLayer * colGap,
    height: rows === 0 ? 0 : margin * 2 + (rows - 1) * rowGap,
  };
}

// ── Camino de impacto en el grafo (D-486, D-497) ──

export interface ImpactPathStep {
  node: string;
  /** Arista del grafo de traza que corresponde al paso, o `null` si el paso no es una relación tipada. */
  relation: string | null;
  cierta: boolean;
  motivo: string | null;
}

export interface ImpactPathHighlight {
  /** Nodos en orden, empezando por el elemento cambiado. Pueden incluir pseudosecciones fuera del grafo. */
  nodes: string[];
  /** Aristas del grafo de traza del camino, en orden (sólo las que existen). */
  relations: string[];
  steps: ImpactPathStep[];
  /** Pasos inciertos con su motivo: `step` es su índice en `steps`. */
  uncertain: { step: number; node: string; relation: string | null; motivo: string }[];
}

const ONLY_TOWARDS_ORIGIN: ReadonlySet<string> = new Set(["deriva", "refina"]);

/**
 * Camino de un resultado de impacto listo para «abrir en el grafo» (D-497): las claves de nodo en orden
 * (desde `elemento`, que el camino no incluye) y las de las aristas de la traza por las que pasa. Cada paso
 * dice «un cambio en el anterior afecta a éste»: en `deriva` y `refina` la relación de la traza va del nodo
 * del paso al anterior; en el resto se busca la orientación que exista en `relations`. Un paso de contención,
 * interfaz, cantidad o hook no tiene arista en la traza (`relation: null`). Los pasos inciertos salen en
 * `uncertain` con su motivo. Sin camino, todo vacío.
 */
export function impactPathHighlights(
  result: ImpactResult,
  elemento: TraceEndpoint,
  relations: readonly { tipo: string; source: TraceEndpoint; target: TraceEndpoint }[],
): ImpactPathHighlight {
  if (result.camino.length === 0) return { nodes: [], relations: [], steps: [], uncertain: [] };
  const known = new Set(relations.map((r) => relationKey(r)));
  const nodes = [traceKey(elemento.seccion, elemento.id)];
  const relKeys: string[] = [];
  const steps: ImpactPathStep[] = [];
  const uncertain: ImpactPathHighlight["uncertain"] = [];
  let prev: TraceEndpoint = elemento;
  result.camino.forEach((step, i) => {
    const node = traceKey(step.seccion, step.id);
    const tipo = step.arista.tipo;
    let relation: string | null = null;
    if (RELATION_TYPE_SET.has(tipo)) {
      const here = { seccion: step.seccion, id: step.id };
      const reverse = relationKey({ tipo, source: here, target: prev });
      const forward = relationKey({ tipo, source: prev, target: here });
      if (known.has(reverse)) relation = reverse;
      else if (!ONLY_TOWARDS_ORIGIN.has(tipo) && known.has(forward)) relation = forward;
    }
    nodes.push(node);
    if (relation !== null) relKeys.push(relation);
    steps.push({ node, relation, cierta: step.arista.cierta, motivo: step.arista.motivo });
    if (!step.arista.cierta) uncertain.push({ step: i, node, relation, motivo: step.arista.motivo ?? "" });
    prev = { seccion: step.seccion, id: step.id };
  });
  return { nodes, relations: relKeys, steps, uncertain };
}

// ── Decisiones de la importación ReqIF (D-491, D-492) ──

export interface ReqifDecisionStateResult {
  /** Claves de conflictos y sugerencias sin decisión. */
  pending: string[];
  /** Claves con una decisión que el servidor rechazaría (no permitida, candidato ajeno, texto largo sin truncar). */
  invalid: string[];
  canApply: boolean;
  /** Ids locales que se retirarán: sólo las retiradas decididas como `retirar` (la ausencia nunca retira). */
  retirements: string[];
  /** Cuerpo de `applyReqifImport` con las decisiones por defecto rellenas; nunca lleva autor. */
  body: ReqifApplyRequest;
}

/**
 * Estado de las decisiones de una propuesta ReqIF. Cada item toma la decisión elegida o la de por defecto; un
 * conflicto o una sugerencia sin decisión está pendiente; es inválida una decisión fuera de
 * `decisiones_permitidas` (también en un item informativo, que no admite ninguna), una confirmación sin un
 * candidato de la lista y una que adoptaría un texto bloqueado (`reqif_texto_demasiado_largo`) sin
 * `truncar`. El cuerpo sólo lleva decisiones de items que admiten alguna, con los campos opcionales que cada
 * una admite. Límite conocido: si el contenido difiere, una confirmación sin `resolucion` sólo la detecta el
 * servidor (`reqif_decision_pendiente`), que la vista marca en su item.
 */
export function reqifDecisionState(
  proposal: ReqifProposal,
  decisions: Readonly<Record<string, ReqifDecision>>,
): ReqifDecisionStateResult {
  const pending: string[] = [];
  const invalid: string[] = [];
  const retirements: string[] = [];
  const decisiones: Record<string, ReqifDecision> = {};
  for (const item of proposal.items) {
    const chosen = Object.prototype.hasOwnProperty.call(decisions, item.clave) ? decisions[item.clave] : undefined;
    const allowed = item.decisiones_permitidas;
    if (chosen === undefined) {
      const fallback = item.decision_por_defecto;
      if (fallback === null) {
        if (item.clase === "conflicto" || item.clase === "sugerencia") pending.push(item.clave);
        continue;
      }
      const adoptsText = fallback === "crear" || fallback === "adoptar_externo";
      if (adoptsText && item.bloqueos.includes("reqif_texto_demasiado_largo")) invalid.push(item.clave);
      decisiones[item.clave] = { decision: fallback };
      if (fallback === "retirar" && item.local_id) retirements.push(item.local_id);
      continue;
    }
    const name = chosen.decision;
    if (!allowed.includes(name)) {
      invalid.push(item.clave);
      continue;
    }
    const clean: ReqifDecision = { decision: name };
    let bad = false;
    if (name === "confirmar_sugerencia") {
      const ids = item.coincidencia.candidatos.map((c) => c.local_id);
      if (!chosen.candidato || !ids.includes(chosen.candidato)) bad = true;
      else clean.candidato = chosen.candidato;
      if (chosen.resolucion !== undefined) clean.resolucion = chosen.resolucion;
    }
    if (name === "crear") {
      if (chosen.id !== undefined) clean.id = chosen.id;
      if (chosen.tipo !== undefined) clean.tipo = chosen.tipo;
    }
    if (chosen.truncar === true) clean.truncar = true;
    const adoptsText =
      name === "crear" || name === "adoptar_externo" || (name === "confirmar_sugerencia" && clean.resolucion === "adoptar_externo");
    if (adoptsText && item.bloqueos.includes("reqif_texto_demasiado_largo") && clean.truncar !== true) bad = true;
    if (bad) {
      invalid.push(item.clave);
      continue;
    }
    decisiones[item.clave] = clean;
    if (name === "retirar" && item.local_id) retirements.push(item.local_id);
  }
  return {
    pending,
    invalid,
    canApply: pending.length === 0 && invalid.length === 0,
    retirements,
    body: {
      file_sha256: proposal.file_sha256,
      proposal_sha256: proposal.proposal_sha256,
      expected_rev: proposal.draft_rev,
      decisiones,
    },
  };
}

// ── Cobertura SysML (D-493) ──

export interface SysmlCoverageTotalsResult {
  totals: { elementos: number; exportados: number; con_perdida: number; fuera: number };
  /** `true` si las columnas suman los totales del servidor y cada familia cuadra. */
  consistent: boolean;
  /** `totales.<columna>` que no coincide con la suma, o `familias[i]` cuyas tres cuentas no suman sus elementos. */
  mismatches: string[];
}

/** Suma las columnas del informe y las compara con los totales del servidor y con cada familia. */
export function sysmlCoverageTotals(coverage: SysmlCoverage): SysmlCoverageTotalsResult {
  const totals = { elementos: 0, exportados: 0, con_perdida: 0, fuera: 0 };
  const mismatches: string[] = [];
  coverage.familias.forEach((f, i) => {
    totals.elementos += f.elementos;
    totals.exportados += f.exportados;
    totals.con_perdida += f.con_perdida;
    totals.fuera += f.fuera;
    if (f.exportados + f.con_perdida + f.fuera !== f.elementos) mismatches.push(`familias[${i}]`);
  });
  for (const k of ["elementos", "exportados", "con_perdida", "fuera"] as const) {
    if (coverage.totales[k] !== totals[k]) mismatches.push(`totales.${k}`);
  }
  return { totals, consistent: mismatches.length === 0, mismatches };
}

// ── Fase 25: gestión técnica (SYS-64..SYS-68) ────────────────────────────────
//
// Ayudantes puros sobre lo que da el servidor (órdenes de cambio, comparación a tres vías, variantes,
// tendencias, tablas de decisión, RID y la puerta de orden de cambio). Devuelven cadenas planas y claves de
// i18n: los componentes las pintan como nodos de texto de React (T-25-1602).

/** Tono visual de un estado o de una tendencia. */
export type ManagementTone = "success" | "warning" | "error" | "info" | "neutral";

/** Estados de una orden de cambio en el orden del ciclo (`changes.ESTADOS`); `systems.changes.states.*`. */
export const CHANGE_STATES = [
  "propuesta",
  "evaluada",
  "aprobada",
  "contrastada",
  "publicada",
  "rechazada",
  "devuelta",
] as const satisfies readonly ChangeRequestState[];

const CHANGE_STATE_TONE: Record<ChangeRequestState, ManagementTone> = {
  propuesta: "neutral",
  evaluada: "info",
  aprobada: "info",
  contrastada: "success",
  publicada: "success",
  rechazada: "error",
  devuelta: "warning",
};

/** Tono de un estado de orden; un estado desconocido es neutro. */
export function changeStateTone(estado: string | null | undefined): ManagementTone {
  return estado && Object.hasOwn(CHANGE_STATE_TONE, estado)
    ? CHANGE_STATE_TONE[estado as ChangeRequestState]
    : "neutral";
}

// D-503: resolución de las discrepancias de una comparación a tres vías.

/** Elecciones de una persona por `clave` de discrepancia. */
export type Merge3ResolutionState = Readonly<Record<string, Merge3Resolution>>;

export type Merge3Action =
  /** Elige un lado, o `valor` aún sin introducir (la clave sigue abierta hasta `value`). */
  | { type: "choose"; clave: string; eleccion: Merge3Choice }
  /** Elección `valor` con el valor introducido (`null` también es un valor: quita el elemento). */
  | { type: "value"; clave: string; valor: unknown }
  | { type: "clear"; clave: string }
  | { type: "reset" };

/** Reductor puro de las elecciones: nunca muta el estado anterior. */
export function merge3Reducer(state: Merge3ResolutionState, action: Merge3Action): Merge3ResolutionState {
  switch (action.type) {
    case "choose":
      return { ...state, [action.clave]: { clave: action.clave, eleccion: action.eleccion } };
    case "value":
      // `undefined` no viaja en JSON: sería una elección `valor` sin valor, así que se guarda sin la clave.
      return {
        ...state,
        [action.clave]:
          action.valor === undefined
            ? { clave: action.clave, eleccion: "valor" }
            : { clave: action.clave, eleccion: "valor", valor: action.valor },
      };
    case "clear": {
      if (!Object.hasOwn(state, action.clave)) return state;
      const next: Record<string, Merge3Resolution> = { ...state };
      delete next[action.clave];
      return next;
    }
    case "reset":
      return {};
  }
}

/** `true` si la elección resuelve la discrepancia: un lado, o `valor` con la clave `valor` presente. */
function isResolved(r: Merge3Resolution | undefined): boolean {
  if (!r) return false;
  if (r.eleccion === "variante" || r.eleccion === "nueva") return true;
  return r.eleccion === "valor" && Object.hasOwn(r, "valor");
}

/**
 * Claves de las discrepancias de la propuesta sin una elección válida, en su orden. La UI sólo deja aplicar
 * con la lista vacía (T-25-1603); el servidor rechaza igual con `discrepancias_sin_resolver`.
 */
export function unresolvedKeys(
  proposal: Pick<Merge3Proposal, "discrepancias"> | null | undefined,
  resolutions: Merge3ResolutionState,
): string[] {
  return (proposal?.discrepancias ?? [])
    .map((d) => d.clave)
    .filter((clave) => !isResolved(Object.hasOwn(resolutions, clave) ? resolutions[clave] : undefined));
}

/** Resoluciones que viajan al servidor: sólo las de discrepancias de la propuesta, en su orden. */
export function merge3ResolutionList(
  proposal: Pick<Merge3Proposal, "discrepancias"> | null | undefined,
  resolutions: Merge3ResolutionState,
): Merge3Resolution[] {
  const out: Merge3Resolution[] = [];
  for (const d of proposal?.discrepancias ?? []) {
    if (Object.hasOwn(resolutions, d.clave)) out.push(resolutions[d.clave]);
  }
  return out;
}

// D-504: filas de la diferencia de una variante.

/** Fila de la variante: una por campo modificado, o una por elemento añadido o quitado (`campo` `null`). */
export interface VariantItemRow {
  key: string;
  seccion: string;
  id: string;
  tipo: Merge3ItemType;
  campo: string | null;
  antes: unknown;
  despues: unknown;
  unidad: string | null;
}

const VARIANT_TYPE_RANK: Record<Merge3ItemType, number> = { modificado: 0, "añadido": 1, eliminado: 2 };

/**
 * Filas de `diff.items`: modificados primero (con el valor original, el actual y la unidad), después añadidos
 * y al final quitados. Dentro de cada tipo se conserva el orden del servidor (el de las secciones del spec,
 * 25-08): la ordenación es estable y sólo por tipo.
 */
export function variantItemRows(diff: { items: readonly VariantDiffItem[] } | null | undefined): VariantItemRow[] {
  const items = [...(diff?.items ?? [])].sort(
    (a, b) => (VARIANT_TYPE_RANK[a.tipo] ?? 3) - (VARIANT_TYPE_RANK[b.tipo] ?? 3),
  );
  const rows: VariantItemRow[] = [];
  for (const it of items) {
    if (it.tipo === "modificado" && it.cambios.length > 0) {
      it.cambios.forEach((c, i) =>
        rows.push({
          key: `${it.seccion}|${it.id}|${c.campo}|${i}`,
          seccion: it.seccion,
          id: it.id,
          tipo: it.tipo,
          campo: c.campo,
          antes: c.antes,
          despues: c.despues,
          unidad: c.unidad ?? null,
        }),
      );
    } else {
      rows.push({
        key: `${it.seccion}|${it.id}|*`,
        seccion: it.seccion,
        id: it.id,
        tipo: it.tipo,
        campo: null,
        antes: null,
        despues: null,
        unidad: null,
      });
    }
  }
  return rows;
}

// D-513: resumen de la tendencia de una medida.

/** Lo que pinta una fila de tendencia: tono, sentido, los dos valores con su unidad y las causas. */
export interface TrendSummary {
  tone: ManagementTone;
  /** `systems.trend.<sentido>`, o `null` sin sentido (falta un valor). */
  directionKey: string | null;
  actual: { valor: number | null; unidad: string | null };
  previo: { valor: number | null; unidad: string | null };
  /** Texto de la causa principal (`systems.rules.<causa>`), o `null`. */
  causeKey: string | null;
  /** Texto de cada hueco, sin repetir, en el orden del servidor. */
  causeKeys: string[];
  /** `systems.trend.inferred` si la predecesora es inferida (sin registro de linaje, D-520). */
  inferredKey: string | null;
  /** Sólo se muestra: nunca bloquea (D-510). */
  desfavorable: boolean;
}

/**
 * Tono y textos de una tendencia: `acerca` es favorable, `aleja` (o dejar de cumplir el umbral) desfavorable,
 * `igual` neutro; las causas de un hueco (`predecesora_no_registrada`, `medida_sin_dato`,
 * `medida_unidad_incompatible`, `medida_sin_campana`) tienen su texto de regla.
 */
export function trendSummary(m: MeasureTrend): TrendSummary {
  const desfavorable = m.desfavorable === true;
  let tone: ManagementTone = "neutral";
  if (desfavorable || m.sentido === "aleja") tone = "warning";
  else if (m.sentido === "acerca") tone = "success";
  const causeKeys = [...new Set((m.causas ?? []).map((c) => c.causa))]
    .map((c) => ruleCopyKey(c))
    .filter((k): k is string => k !== null);
  return {
    tone,
    directionKey: m.sentido ? `systems.trend.${m.sentido}` : null,
    actual: { valor: m.valor_actual ?? null, unidad: m.unidad ?? null },
    previo: { valor: m.valor_previo ?? null, unidad: m.unidad ?? null },
    causeKey: ruleCopyKey(m.causa),
    causeKeys,
    inferredKey: m.inferida || m.predecesora?.inferida ? "systems.trend.inferred" : null,
    desfavorable,
  };
}

// D-506..D-509: tabla de alternativas por criterios (espejo de `backend/app/systems/decisions.py::decision_view`).

const RETIRED_DECISION_STATES: ReadonlySet<string> = new Set(["retirado", "retirada"]);

function uniqueById<T extends { id: string }>(items: readonly T[] | undefined): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const it of items ?? []) {
    if (!seen.has(it.id)) {
      seen.add(it.id);
      out.push(it);
    }
  }
  return out;
}

function decisionState(d: DecisionJson): string {
  return d.estado ?? "propuesta";
}

/**
 * Tabla de la decisión `decisionId` de una spec 2.0: criterios por alternativas con valor, unidad y tipo de
 * dato (`medido`, `estimado`, `desconocido`; una valoración heredada de quasar.5 sale con `tipo` `null` y
 * `legado`), los efectos de la elegida frente a los contemplados y la sustitución en los dos sentidos.
 * Reglas de `decision_view`: con ids repetidos manda la primera aparición; `sustituidaPor` son las decisiones
 * no retiradas que la declaran en `sustituye`; `vigente` sólo para una acordada que ninguna acordada sustituye;
 * sin elegida todo es contemplado. `null` en una 1.0/1.1 o si la decisión no está.
 */
export function decisionTable(spec: SystemSpecJson | null | undefined, decisionId: string): DecisionTable | null {
  if (!spec || !isSpec20(spec)) return null;
  const decisiones = spec.decisions ?? [];
  const dec = decisiones.find((d) => d.id === decisionId);
  if (!dec) return null;

  const estados = new Map<string, string>();
  const sucesoras = new Map<string, string[]>();
  const vistas = new Set<string>();
  for (const d of decisiones) {
    if (!estados.has(d.id)) estados.set(d.id, decisionState(d));
    if (vistas.has(d.id)) continue;
    vistas.add(d.id);
    if (RETIRED_DECISION_STATES.has(decisionState(d)) || !d.sustituye) continue;
    const lista = sucesoras.get(d.sustituye) ?? [];
    if (!lista.includes(d.id)) lista.push(d.id);
    sucesoras.set(d.sustituye, lista);
  }

  const criterios = uniqueById(dec.criterios);
  const alternativas = uniqueById(dec.alternativas).map((alt) => {
    const datos = new Map<string, NonNullable<typeof alt.datos>[number]>();
    for (const dato of alt.datos ?? []) {
      if (!datos.has(dato.criterio_id)) datos.set(dato.criterio_id, dato);
    }
    const datosPorCriterio: Record<string, DecisionTableCell | null> = {};
    for (const crit of criterios) {
      const dato = datos.get(crit.id);
      const legado = alt.valoraciones && Object.hasOwn(alt.valoraciones, crit.id) ? alt.valoraciones[crit.id] : undefined;
      if (dato) {
        datosPorCriterio[crit.id] = {
          valor: dato.valor ?? null,
          unidad: dato.unidad ?? null,
          tipo: dato.tipo,
          source: dato.source ?? null,
          nota: dato.nota ?? "",
          legado: false,
        };
      } else if (legado !== undefined) {
        datosPorCriterio[crit.id] = {
          valor: legado,
          unidad: null,
          tipo: null,
          source: alt.source ?? null,
          nota: "",
          legado: true,
        };
      } else {
        datosPorCriterio[crit.id] = null;
      }
    }
    return {
      id: alt.id,
      nombre: alt.nombre,
      descripcion: alt.descripcion ?? "",
      elegida: alt.id === dec.elegida,
      datosPorCriterio,
      refIds: [...new Set(alt.ref_ids ?? [])],
    };
  });

  const elegida = alternativas.find((a) => a.elegida) ?? null;
  const efectosElegida = elegida ? [...elegida.refIds] : [];
  const contemplados = new Set<string>();
  for (const a of alternativas) {
    if (a === elegida) continue;
    for (const r of a.refIds) if (!efectosElegida.includes(r)) contemplados.add(r);
  }
  const sustituidaPor = (sucesoras.get(dec.id) ?? []).filter((s) => s !== dec.id);
  const vigente = decisionState(dec) === "acordada" && !sustituidaPor.some((s) => estados.get(s) === "acordada");

  return {
    id: dec.id,
    titulo: dec.titulo,
    estado: decisionState(dec),
    rationale: dec.rationale ?? "",
    elegida: dec.elegida ?? null,
    vigente,
    sustituye: dec.sustituye ?? null,
    sustituidaPor,
    criterioDeterminante: dec.criterio_determinante ?? null,
    datoPendiente: dec.dato_pendiente ?? "",
    criterios: criterios.map((c) => ({
      id: c.id,
      nombre: c.nombre,
      descripcion: c.descripcion ?? "",
      peso: c.peso ?? null,
      unidad: c.unidad ?? null,
    })),
    alternativas,
    efectosElegida,
    efectosContemplados: [...contemplados],
  };
}

// D-510: RID bloqueantes abiertos de un gate.

/** Un RID que bloquea un gate, con el criterio que afecta y la acción que lo cierra. */
export interface RidCause {
  id: string;
  criterio: string | null;
  accion: string | null;
  /** El texto del servidor, tal cual. */
  mensaje: string;
}

const RID_CAMPO = /^review_items\[(.+)\]$/;
const RID_MENSAJE = /afecta al criterio (.*?): para cerrarlo, (.*?); lo cierra/;

function presentText(v: string | null | undefined): string | null {
  return v && v !== "None" ? v : null;
}

/**
 * Causas `rid_bloqueante_abierto` del gate `gateId`, en el orden del servidor. El id sale del `campo`
 * (`review_items[<id>]`); el criterio y la acción, de la vista de hallazgos del veredicto (`hallazgos`) y,
 * si la fila no está, del texto de la causa.
 */
export function ridCausesForGate(verdict: Pick<Verdict, "gates" | "hallazgos"> | null | undefined, gateId: string): RidCause[] {
  const gate = (verdict?.gates ?? []).find((g) => g.gate === gateId);
  if (!gate) return [];
  const vista = verdict?.hallazgos;
  const filas: readonly ReviewItemView[] = vista && "hallazgos" in vista ? vista.hallazgos : [];
  const out: RidCause[] = [];
  for (const causa of gate.causas ?? []) {
    if (causa.regla !== "rid_bloqueante_abierto") continue;
    const id = RID_CAMPO.exec(causa.campo ?? "")?.[1];
    if (!id) continue;
    const fila = filas.find((f) => f.id === id);
    const texto = RID_MENSAJE.exec(causa.mensaje ?? "");
    out.push({
      id,
      criterio: presentText(fila ? fila.criterio : texto?.[1]),
      accion: presentText(fila ? fila.accion_propuesta : texto?.[2]),
      mensaje: causa.mensaje,
    });
  }
  return out;
}

// D-498..D-501: mensajes de la puerta de orden de cambio de la publicación.

const PUBLISH_GATE_KEYS: Record<PublishGateCode, string> = {
  requiere_orden_de_cambio: "systems.publishGate.requiere_orden_de_cambio",
  revision_sin_base: "systems.publishGate.revision_sin_base",
  base_anterior_a_aprobacion: "systems.publishGate.base_anterior_a_aprobacion",
  contraste_obsoleto: "systems.publishGate.contraste_obsoleto",
  reevaluacion_requerida: "systems.publishGate.reevaluacion_requerida",
  orden_de_otra_base: "systems.publishGate.orden_de_otra_base",
  variante_origen_inexistente: "systems.publishGate.variante_origen_inexistente",
};

/** Reglas de la puerta de orden de cambio de `POST /publish` (P4b). */
export const PUBLISH_GATE_CODES = Object.keys(PUBLISH_GATE_KEYS) as PublishGateCode[];

/** Clave `systems.publishGate.*` de una regla de la puerta; `null` para cualquier otra. */
export function publishGateMessageKey(code: string | null | undefined): string | null {
  return code && Object.hasOwn(PUBLISH_GATE_KEYS, code) ? PUBLISH_GATE_KEYS[code as PublishGateCode] : null;
}

// D-531 (FE-WR-01): «Publicar» bajo una orden de cambio sólo con el borrador guardado y contrastado.

/** Motivo por el que la publicación bajo una orden no puede salir todavía (D-531). */
export type OrderPublishBlock = "noDraft" | "otherBase" | "unsaved" | "contrastStale";

/**
 * Motivo por el que «Publicar» bajo una orden acabaría en un 409 de la puerta P4b, o `null` si puede salir
 * (D-531). Prioridad fija: sin borrador guardado, borrador sobre otra base, cambios sin guardar y contraste
 * obsoleto tras el último guardado. «Otra base» sólo cuando el borrador declara su base y no es la efectiva
 * de la orden. La autoridad sigue en el servidor: esto sólo evita ofrecer un acto que no puede salir bien.
 */
export function orderPublishBlock(s: {
  dirty: boolean;
  contrastStale: boolean;
  hasSavedDraft: boolean;
  draftBase: string | null;
  effectiveBase: string;
}): OrderPublishBlock | null {
  if (!s.hasSavedDraft) return "noDraft";
  if (s.draftBase !== null && s.draftBase !== s.effectiveBase) return "otherBase";
  if (s.dirty) return "unsaved";
  if (s.contrastStale) return "contrastStale";
  return null;
}

/**
 * Motivo de bloqueo de la revisión a partir del estado de `AuthoringView` (D-531): `null` fuera del modo `order`
 * (`order` null o undefined) y, bajo una orden, `orderPublishBlock` con el borrador guardado (`serverDraft`
 * presente), las bases del borrador y efectiva de la orden, `dirty` y `contrastStale`. Sólo traduce el estado
 * a la entrada de `orderPublishBlock`; no añade ninguna regla.
 */
export function authoringOrderPublishBlock(s: {
  order: { draftBase: string | null; effectiveBase: string } | null | undefined;
  dirty: boolean;
  contrastStale: boolean;
  serverDraft: unknown;
}): OrderPublishBlock | null {
  if (s.order === null || s.order === undefined) return null;
  return orderPublishBlock({
    dirty: s.dirty,
    contrastStale: s.contrastStale,
    hasSavedDraft: s.serverDraft != null,
    draftBase: s.order.draftBase,
    effectiveBase: s.order.effectiveBase,
  });
}

/** Clave `systems.changes.orderDraft.publishBlocked.<motivo>` del aviso de la revisión (D-531). */
export function orderPublishBlockKey(reason: OrderPublishBlock): string {
  return `systems.changes.orderDraft.publishBlocked.${reason}`;
}
