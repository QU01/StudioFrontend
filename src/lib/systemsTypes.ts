// Tipos puros de las respuestas de `/api/systems` (fase 17, D-335).
//
// Sin imports a propósito: `scripts/check-systems-model.sh` compila este fichero aislado junto al
// modelo puro (`systemsModel.ts`). El esquema de la spec NO se redefine aquí como validación (D-39):
// estos tipos sólo describen la forma que devuelve el servidor, y los objetos abiertos de la spec
// llevan un índice `[key: string]: unknown` para no perder campos que el formulario no edita.
//
// Ningún cuerpo de acto humano (dispensa, evidencia, aprobación) lleva autor: sale del JWT (D-301,
// T-17-07). Los campos `autor` que aparecen abajo son de respuestas, nunca de peticiones.

// ── Spec (espejo de forma de qse_core/spec.py y qse_core/spec11.py) ──────────
//
// Las secciones y campos 1.1 (fase 19, SYS-40) son opcionales: una baseline 1.0 se sigue leyendo con
// los mismos tipos y sin ellos (D-394, D-396).

export type NodeLevel = "sistema" | "subsistema" | "componente";

export type ProductComponentJson =
  | { kind: "domain_model"; ref: string; [key: string]: unknown }
  | { kind: "phy_model"; model_id: string; base_cfg?: unknown; huella?: unknown; [key: string]: unknown };

export interface ProductNodeJson {
  id: string;
  nombre: string;
  nivel: NodeLevel;
  parent_id: string | null;
  component?: ProductComponentJson | null;
  trl?: number | null;
  owner?: string | null;
  [key: string]: unknown;
}

export interface QuantityJson {
  qoi?: string | null;
  output_path?: string | null;
  op: string;
  value: number;
  unit?: string | null;
  tol?: number | null;
  [key: string]: unknown;
}

export interface RequirementSourceJson {
  cita?: string;
  doi?: string | null;
  url?: string | null;
  [key: string]: unknown;
}

/** Estado de una necesidad o de un requisito 1.1; nulo cuenta como `propuesto`. */
export type EstadoRequisito = "propuesto" | "por_confirmar" | "acordado" | "retirado";
export type Prioridad = "alta" | "media" | "baja";
export type Estabilidad = "estable" | "inestable";
export type TipoRequisito11 = "funcional" | "rendimiento" | "interfaz" | "restriccion" | "calidad";
export type MetodoVerificacion = "T" | "A" | "I" | "D";
export type EstadoVerificacion = "planificada" | "retirada";
export type EstadoDecision = "propuesta" | "acordada" | "retirada";

export interface RequirementJson {
  id: string;
  texto: string;
  parent_id?: string | null;
  allocated_to?: string[];
  tipo?: TipoRequisito11 | string | null;
  quantity?: QuantityJson | null;
  /** Obligatorio en 1.0; en 1.1 puede faltar (lo avisa G1 si tampoco hay caso de verificación). */
  metodo?: MetodoVerificacion | string | null;
  rationale?: string | null;
  source?: RequirementSourceJson | null;
  kpp?: boolean;
  threshold?: number | null;
  objective?: number | null;
  // 1.1
  need_ids?: string[];
  estado?: EstadoRequisito | null;
  prioridad?: Prioridad | null;
  estabilidad?: Estabilidad | null;
  owner?: string | null;
  // 2.0: medidas de efectividad enlazadas (`mode_ids`… de fases 22–26 viajan por el índice).
  moe_ids?: string[];
  /** 2.0 (fase 21, D-434): funciones que lo cumplen; puede enlazarse a la función padre. */
  function_ids?: string[];
  /** 2.0 (fase 23, D-469): modos en que aplica; sin ellos, en todos los modos activos. */
  mode_ids?: string[];
  [key: string]: unknown;
}

/** Necesidad de una parte interesada (1.1). */
export interface NeedJson {
  id: string;
  texto: string;
  stakeholder: string;
  rationale?: string;
  estado?: EstadoRequisito | null;
  prioridad?: Prioridad | null;
  source?: RequirementSourceJson | null;
  // 2.0: interesados enlazados (ids de `stakeholders`) y responsable.
  stakeholder_ids?: string[];
  owner?: string | null;
  [key: string]: unknown;
}

// ── Esquema 2.0 (fase 20, SYS-44..47; espejo de forma de qse_core/spec20.py) ──
//
// Todo opcional y abierto con `[key: string]: unknown`: las secciones de las fases 24–26 (relations,
// variants…) y los campos que el formulario no edita (`doi` o `pagina` de una fuente) viajan intactos
// (D-412).

/** Estado de un interesado: nunca se borra, se retira. */
export type EstadoActivo = "activo" | "retirado";
export type OperadorMoe = ">=" | "<=" | "==";

/** Procedencia citable (`ParamSource`): al menos uno de `cita`, `doi`, `url`, `attachment_id` o `research_file`. */
export interface ParamSourceJson {
  cita?: string;
  doi?: string | null;
  url?: string | null;
  attachment_id?: string | null;
  research_file?: string | null;
  pagina?: number | null;
  tabla?: number | null;
  figura?: number | string | null;
  [key: string]: unknown;
}

/** Parte interesada (2.0). */
export interface StakeholderJson {
  id: string;
  nombre: string;
  rol?: string;
  intereses?: string[];
  prioridad?: Prioridad | null;
  /** Sin él, `activo`. */
  estado?: EstadoActivo;
  source?: ParamSourceJson | null;
  [key: string]: unknown;
}

/** Misión: un bloque único, opcional (2.0). */
export interface MissionJson {
  problema: string;
  limites?: string;
  objetivos?: string[];
  supuestos?: string[];
  restricciones?: string[];
  source?: ParamSourceJson | null;
  [key: string]: unknown;
}

/** Medida de efectividad, evaluable contra una QoI de sistema (2.0). */
export interface MoeJson {
  id: string;
  nombre: string;
  descripcion?: string;
  qoi?: string | null;
  op?: OperadorMoe | null;
  unidad?: string | null;
  umbral?: number | null;
  objetivo?: number | null;
  tol?: number | null;
  need_ids?: string[];
  estado?: EstadoRequisito | null;
  source?: ParamSourceJson | null;
  [key: string]: unknown;
}

/**
 * Escenario ConOps; el orden de `pasos` es significativo (2.0). `mode_ids` (fase 23, D-466..D-468) son
 * hitos ORDENADOS que pueden repetirse (`[M-NOM, M-ESP, M-NOM]`): nunca se ordenan ni se deduplican.
 */
export interface ScenarioJson {
  id: string;
  nombre: string;
  descripcion?: string;
  actor_ids?: string[];
  pasos?: string[];
  need_ids?: string[];
  mode_ids?: string[];
  estado?: EstadoRequisito | null;
  source?: ParamSourceJson | null;
  [key: string]: unknown;
}

/** Caso de validación planificado. Aceptarlo es un acto humano, fuera del spec (2.0). */
export interface ValidationCaseJson {
  id: string;
  need_ids?: string[];
  moe_ids?: string[];
  scenario_ids?: string[];
  metodo: MetodoVerificacion;
  criterio?: string;
  descripcion?: string;
  /** Sin él, `planificada`. */
  estado?: EstadoVerificacion;
  owner?: string | null;
  [key: string]: unknown;
}

/** Caso de verificación `VER-…` de uno o varios requisitos (1.1). */
export interface VerificationJson {
  id: string;
  requirement_ids?: string[];
  metodo: MetodoVerificacion;
  descripcion?: string;
  /** Sin él, `planificada`. */
  estado?: EstadoVerificacion;
  owner?: string | null;
  [key: string]: unknown;
}

/** Decisión registrada con los elementos a los que afecta (1.1). */
export interface DecisionJson {
  id: string;
  titulo: string;
  texto: string;
  rationale?: string;
  /** `AAAA-MM-DD`. */
  fecha?: string | null;
  /** Sin él, `propuesta`. */
  estado?: EstadoDecision;
  ref_ids?: string[];
  // 2.0 (fases 20 y 25, quasar.6): tabla de alternativas por criterios (D-506..D-509). El servidor no
  // vuelca `sustituye`, `criterio_determinante` ni `dato_pendiente` mientras están vacíos.
  criterios?: DecisionCriterionJson[];
  alternativas?: DecisionAlternativeJson[];
  elegida?: string | null;
  sustituye?: string | null;
  criterio_determinante?: string | null;
  dato_pendiente?: string;
  [key: string]: unknown;
}

/** Criterio de una decisión 2.0 (`DecisionCriterion`). */
export interface DecisionCriterionJson {
  id: string;
  nombre: string;
  descripcion?: string;
  peso?: number | null;
  unidad?: string | null;
  [key: string]: unknown;
}

/** Cuánto se sabe de un dato de una alternativa (`DecisionDatum.tipo`, D-507). */
export type DecisionDatumKind = "medido" | "estimado" | "desconocido";

/** Dato de una alternativa para un criterio (`DecisionDatum`, quasar.6). */
export interface DecisionDatumJson {
  criterio_id: string;
  valor?: number | null;
  unidad?: string | null;
  tipo: DecisionDatumKind;
  source?: Record<string, unknown> | null;
  nota?: string;
  [key: string]: unknown;
}

/** Alternativa de una decisión 2.0; `valoraciones` es la forma heredada de quasar.5. */
export interface DecisionAlternativeJson {
  id: string;
  nombre: string;
  descripcion?: string;
  valoraciones?: Record<string, number>;
  source?: Record<string, unknown> | null;
  datos?: DecisionDatumJson[];
  ref_ids?: string[];
  [key: string]: unknown;
}

export interface InterfaceVariableJson {
  nombre: string;
  from_output: string;
  to_input: string;
  unit?: string | null;
  tol?: number | null;
  [key: string]: unknown;
}

export interface InterfaceJson {
  id: string;
  nombre?: string;
  descripcion?: string | null;
  from_node: string;
  to_node: string;
  variables: InterfaceVariableJson[];
  // 2.0, fase 22 (SYS-52): los dos puertos que conecta y el tipo de flujo. `null` en un spec migrado
  // que aún no los ha elegido (D-448); nunca se inventan.
  from_port?: string | null;
  to_port?: string | null;
  flujo?: TipoFlujo | null;
  [key: string]: unknown;
}

export interface BudgetAllocationJson {
  node_id: string;
  valor: number;
  unidad?: string | null;
  [key: string]: unknown;
}

export interface BudgetJson {
  id: string;
  parametro: string;
  unit?: string | null;
  total: number;
  contingencia_pct?: number | null;
  regla?: string | null;
  asignaciones: BudgetAllocationJson[];
  [key: string]: unknown;
}

export interface SystemSpecJson {
  sys_schema_version?: string;
  nombre?: string;
  descripcion?: string | null;
  metadatos?: Record<string, unknown> | null;
  product_tree: ProductNodeJson[];
  requirements: RequirementJson[];
  interfaces: InterfaceJson[];
  budgets?: BudgetJson[];
  qois_sistema?: unknown[];
  allocation_src?: string | null;
  integration_src?: string | null;
  margins_policy?: unknown;
  risks?: unknown[];
  // 1.1
  needs?: NeedJson[];
  verifications?: VerificationJson[];
  decisions?: DecisionJson[];
  // 2.0
  mission?: MissionJson | null;
  stakeholders?: StakeholderJson[];
  moes?: MoeJson[];
  scenarios?: ScenarioJson[];
  validations?: ValidationCaseJson[];
  // 2.0, fase 21 (SYS-48, SYS-49): arquitectura funcional y lógica.
  functions?: SystemFunctionJson[];
  logical_elements?: LogicalElementJson[];
  allocations_arch?: ArchitectureAllocationJson[];
  // 2.0, fase 22 (SYS-52..SYS-55): puertos, hojas sin modelo y secuencia de integración.
  ports?: PortJson[];
  external_components?: ExternalComponentJson[];
  integration_steps?: IntegrationStepJson[];
  // 2.0, fase 23 (SYS-56): modos de operación y transiciones.
  modes?: SystemModeJson[];
  mode_transitions?: ModeTransitionJson[];
  // 2.0, fase 24 (SYS-60, SYS-61): relaciones tipadas explícitas y contratos de los hooks. Las
  // implícitas no se escriben nunca aquí: el servidor las deriva al leer (D-482).
  relations?: TypedRelationJson[];
  hook_contracts?: HookContractJson[];
  // 2.0, fase 26 (SYS-69..SYS-72): ciclo de vida posterior al producto y acuerdos.
  lifecycle?: LifecycleConfig | null;
  as_built?: AsBuiltRecord | null;
  delivery_items?: DeliveryCheckItem[];
  incidents?: OperationalIncident[];
  maintenance_tasks?: MaintenanceTask[];
  disposal_tasks?: DisposalTask[];
  supplier_specs?: SupplierSpec[];
  [key: string]: unknown;
}

/**
 * Relación tipada explícita (`TypedRelation` de `qse_core/spec20.py`). `source_section` y
 * `target_section` sólo hacen falta cuando dos secciones repiten el id; vacías no se escriben.
 */
export interface TypedRelationJson {
  id: string;
  tipo: RelationType | string;
  source_id: string;
  target_id: string;
  source_section?: string | null;
  target_section?: string | null;
  rationale?: string;
  [key: string]: unknown;
}

// ── Comportamiento por modos y estados (2.0, fase 23; espejo de qse_core/spec20.py y de
//    backend/app/services/systems/behavior.py::build_behavior_view) ──

/** Modo de operación (`SystemMode`). Las condiciones con unidad van en `magnitudes`. */
export interface SystemModeJson {
  id: string;
  nombre: string;
  descripcion?: string;
  /** Sin él, `false`. Exactamente un modo activo debe ser inicial (D-465). */
  inicial?: boolean;
  /** Escalares sin unidad (número finito o texto). */
  punto_operacion?: Record<string, number | string>;
  magnitudes?: NamedQuantityJson[];
  estado?: EstadoRequisito | null;
  [key: string]: unknown;
}

/** Transición entre modos (`ModeTransition`); `guard` es texto y no se evalúa. */
export interface ModeTransitionJson {
  id: string;
  from_mode: string;
  to_mode: string;
  /** Sin él, `""`: una transición activa sin disparador da `transicion_sin_disparador`. */
  trigger?: string;
  guard?: string;
  descripcion?: string;
  [key: string]: unknown;
}

/** Riesgo 2.0 (`Risk20`): el de 1.0 limitado a modos (fase 23, SYS-59) y ligado a funciones. */
export interface Risk20Json {
  id: string;
  descripcion?: string;
  p?: number;
  i?: number;
  node_id?: string | null;
  req_id?: string | null;
  estado?: string;
  /** Sin ellos (o vacíos), el riesgo aplica en todos los modos. */
  mode_ids?: string[];
  function_ids?: string[];
  [key: string]: unknown;
}

/**
 * Evento del registro de riesgos (`POST /risks`, `RiskEventRequest`; D-298). Sin autor: sale del JWT
 * (D-301). `mode_ids` (fase 23, SYS-59) sólo en `crear` o `puntuar` de una 2.0; una lista vacía cuenta
 * como enviada (deja el riesgo en todos los modos), así que se omite cuando no se quiere tocar.
 */
export interface RiskEventRequest {
  accion: string;
  riesgo_id: string;
  motivo: string;
  p?: number | null;
  i?: number | null;
  descripcion?: string | null;
  node_id?: string | null;
  req_id?: string | null;
  mode_ids?: string[];
}

/** Entrada del registro de riesgos tal cual la devuelve el servidor tras anotarla. */
export interface RiskEventEntry {
  seq?: number;
  sha256?: string;
  autor?: string | null;
  [key: string]: unknown;
}

export type BehaviorFunctionOrigin = "explicito" | "heredada" | "global";

/** Función activa en un modo: explícita, heredada de un antecesor o global (sin `mode_ids`). */
export interface BehaviorActiveFunction {
  id: string;
  nombre: string;
  origen: BehaviorFunctionOrigin;
  /** Función hoja activa sin cadena a un componente (aviso `funcion_activa_sin_componente`). */
  sin_componente: boolean;
}

/** Requisito que aplica en un modo: explícito (`mode_ids`) o global (sin `mode_ids`, D-469). */
export interface BehaviorApplicableRequirement {
  id: string;
  origen: "explicito" | "global";
  /** Tiene `quantity`: sólo estos hacen obligatorio el modo en la campaña multipunto. */
  cuantitativo: boolean;
}

/** Modo activo con lo que lo explica (`comportamiento.modos[]`). */
export interface BehaviorModeView {
  id: string;
  nombre: string;
  descripcion: string;
  inicial: boolean;
  estado: EstadoRequisito | null;
  punto_operacion: Record<string, number | string>;
  magnitudes: NamedQuantityJson[];
  funciones_activas: BehaviorActiveFunction[];
  requisitos_aplicables: BehaviorApplicableRequirement[];
  /** Escenarios vigentes que pasan por el modo como hito. */
  escenarios: string[];
  /** Riesgos vigentes que aplican en el modo (del registro de riesgos en una 2.0). */
  riesgos: string[];
  obligatorio_campana: boolean;
  /** Sólo si hay resumen multipunto con ese modo. */
  veredicto_modo?: unknown;
}

/** Transición tal cual en el spec más `activa` (sus dos extremos son modos activos). */
export interface BehaviorTransitionView extends ModeTransitionJson {
  activa: boolean;
}

export type BehaviorLegEstado = "ok" | "sin_camino" | "no_evaluable";

export interface BehaviorScenarioLeg {
  desde: string;
  hasta: string;
  estado: BehaviorLegEstado;
}

/** Tramos de un escenario sobre sus hitos CRUDOS (orden y repeticiones del spec). */
export interface BehaviorScenarioLegs {
  scenario_id: string;
  mode_ids: string[];
  tramos: BehaviorScenarioLeg[];
}

export interface BehaviorView {
  modos: BehaviorModeView[];
  transiciones: BehaviorTransitionView[];
  /** `null` salvo que haya exactamente un modo inicial activo. */
  modo_inicial: string | null;
  modos_obligatorios: string[];
  modos_inalcanzables: string[];
  escenarios_tramos: BehaviorScenarioLegs[];
  /** Resumen de la última campaña multipunto (forma de 23-03/23-04); `null` sin campaña. */
  campana_multipunto: MultipointVerdictSummary | Record<string, unknown> | null;
}

/**
 * `GET /api/systems/{name}/{version}/behavior` (23-01, SYS-56). En 1.0 y 1.1 `comportamiento` es
 * `null` y llega `mensaje`.
 */
export interface BehaviorViewResponse {
  ref: string;
  sys_schema_version: string | null;
  comportamiento: BehaviorView | null;
  mensaje?: string;
}

// ── Campaña multipunto (fase 23, SYS-57, D-473..D-480) ──
//
// Contrato JSON fijado entre olas (23-03, 23-04, 23-05): las claves son SIEMPRE `multipoint_id` y
// `modos` (nunca `mpid` ni `puntos`), y los errores de un plan van en `errores`.

export type MultipointModeAction = "ejecutar" | "heredar" | "reintentar";
export type MultipointVerdict = "cumple" | "no_cumple" | "no_evaluable";

/** Baseline de una campaña multipunto: `{name, version}` (el sha256 no es obligatorio aquí). */
export interface MultipointBaselineRef {
  name: string;
  version: string;
  sha256?: string;
}

/** Corrida de la que se hereda un modo (D-477, D-480: mismo `mode_id`). */
export interface MultipointModeOrigin {
  multipoint_id: string;
  baseline: MultipointBaselineRef;
  bundle_sha256: string;
  mode_id: string;
}

/** Intento anterior de un punto (D-479: el reintento conserva su causa). */
export interface MultipointAttemptRecord {
  multipoint_id: string;
  baseline: MultipointBaselineRef;
  estado: string;
  causa: string;
  terminada_en?: string | null;
}

/** Un modo del plan multipunto: qué se hará con él y cuánto cuesta. */
export interface MultipointModePlan {
  mode_id: string;
  nombre: string;
  accion: MultipointModeAction;
  motivo: string;
  coste_estimado: number;
  allocation_sha256?: string | null;
  origen?: MultipointModeOrigin | null;
  veredicto_heredado?: "cumple" | "no_cumple" | null;
  requisitos_incumplidos: string[];
  intento_anterior?: MultipointAttemptRecord | null;
  historial_intentos: MultipointAttemptRecord[];
  deriva?: unknown[];
}

/** `POST /multipoint-campaigns/plan`. Sale 200 aunque no sea lanzable (como `POST /campaigns/plan`). */
export interface MultipointCampaignPlan {
  schema: string;
  lanzable: boolean;
  plan_hash: string;
  baseline: MultipointBaselineRef;
  modos: MultipointModePlan[];
  coste_total: number;
  deriva: unknown[];
  /** Hallazgos que impiden lanzar (`sin_modos_cuantitativos`, `traza_enlace_roto`…). */
  errores: Finding[];
  avisos: Finding[];
}

/** Sobrescrituras de un modo (`ModeOverrideRequest`). */
export interface MultipointModeOverride {
  plantillas?: Record<string, unknown>;
  valores_iniciales?: Record<string, number>;
  tolerancias?: Record<string, number>;
}

/** Petición de plan (`MultipointCampaignRequest`): la de `CampaignRequest` más `por_modo`. */
export interface MultipointCampaignRequest extends Omit<CampaignRequest, "allocation_sha256"> {
  por_modo?: Record<string, MultipointModeOverride>;
  allocation_sha256?: string | null;
}

/** Lanzamiento con el hash del plan confirmado y la deriva aceptada (`MultipointLaunchRequest`). */
export interface MultipointLaunchRequest extends MultipointCampaignRequest {
  plan_hash: string;
  aceptar_deriva?: Record<string, string>;
}

/** Resultado de un modo en una campaña multipunto. */
export interface MultipointModeResult {
  mode_id: string;
  nombre: string;
  accion: MultipointModeAction;
  /** `cumple`, `no_cumple`, `no_evaluable`, o un estado de punto en marcha. */
  estado: string;
  causa?: string | null;
  requisitos_incumplidos: string[];
  origen?: MultipointModeOrigin | null;
  bundle_sha256?: string | null;
  historial_intentos: MultipointAttemptRecord[];
  [key: string]: unknown;
}

/** Veredicto agregado (D-475, D-476): `cobertura_parcial` si falta evidencia obligatoria. */
export interface MultipointVerdictSummary {
  veredicto_global: MultipointVerdict;
  cobertura_parcial: boolean;
  modos_obligatorios: string[];
  modos_cumple: string[];
  modos_no_cumple: string[];
  modos_pendientes: string[];
  requisitos_incumplidos: string[];
  [key: string]: unknown;
}

/** Estado de una campaña multipunto (`GET /multipoint-campaigns/{multipoint_id}`). */
export interface MultipointCampaignStatus {
  multipoint_id: string;
  baseline: MultipointBaselineRef;
  estado: string;
  plan_hash: string;
  lanzada_por?: string | null;
  creada_en: string;
  terminada_en?: string | null;
  modos: Record<string, MultipointModeResult>;
  resumen: MultipointVerdictSummary | null;
  [key: string]: unknown;
}

/** Respuesta 202 de `POST /multipoint-campaigns` (23-04). */
export interface MultipointLaunchResponse {
  multipoint_id: string;
  estado: string;
  plan_hash: string;
  modos: Record<string, MultipointModeResult> | MultipointModePlan[] | string[];
  [key: string]: unknown;
}

/** Bundle sellado de una campaña multipunto (`GET /multipoint-campaigns/{multipoint_id}/bundle`). */
export interface MultipointCampaignBundle {
  schema: string;
  multipoint_id: string;
  baseline: MultipointBaselineRef;
  plan_hash: string;
  lanzada_por?: string | null;
  estado: string;
  creada_en: string;
  terminada_en: string | null;
  modos: Record<string, MultipointModeResult>;
  resumen: MultipointVerdictSummary;
  sha256: string;
}

/**
 * Carga de la tarjeta HITL de `system_multipoint_campaign_run` (23-05, D-479): el resumen va ANIDADO en
 * `resumen`; nunca `modos` en la raíz. La valida `unreadableMultipointHitl` antes de aprobar.
 */
export interface MultipointRunHitlPayload {
  kind: "system_multipoint_campaign_run";
  ref: string;
  plan_hash: string;
  request_sha256: string;
  resumen: {
    modos: MultipointModePlan[];
    coste_total: number;
    deriva_aceptada: string[];
    avisos: Array<string | Record<string, unknown>>;
  };
}

// ── Puertos, hojas sin modelo e integración (2.0, fase 22; espejo de qse_core/spec20.py) ──

export type PortDirection = "entrada" | "salida" | "bidireccional";

/** Puerto de un nodo del árbol de producto (`Port`). */
export interface PortJson {
  id: string;
  node_id: string;
  nombre: string;
  direccion: PortDirection;
  /** `null` en un puerto implícito migrado de 1.0/1.1 que aún no tiene tipo (D-448). */
  flujo?: TipoFlujo | null;
  unidad?: string | null;
  descripcion?: string;
  [key: string]: unknown;
}

export type ClaseComponenteExterno = "cots" | "black_box" | "external_actor";

/** Magnitud con nombre, valor finito y unidad (`NamedQuantity`). */
export interface NamedQuantityJson {
  nombre: string;
  valor: number;
  unidad: string;
  descripcion?: string;
  source?: ParamSourceJson | null;
  [key: string]: unknown;
}

/** Nodo sin modelo ejecutable: COTS, caja negra o actor externo (`ExternalComponent`). */
export interface ExternalComponentJson {
  id: string;
  node_id: string;
  kind: ClaseComponenteExterno;
  referencia?: string;
  proveedor?: string;
  parametros?: Record<string, string | number | boolean | null>;
  magnitudes?: NamedQuantityJson[];
  descripcion?: string;
  source?: ParamSourceJson | null;
  [key: string]: unknown;
}

/** Paso de la secuencia de integración; el orden lo dan sus predecesores (`IntegrationStep`). */
export interface IntegrationStepJson {
  id: string;
  nombre: string;
  node_ids?: string[];
  interface_ids?: string[];
  predecesor_ids?: string[];
  descripcion?: string;
  /** Sin él, `planificada`. */
  estado?: EstadoVerificacion;
  /** Lo que hay que registrar al ejecutar el paso (fase 26, D-550); la spec no la vuelca vacía. */
  evidencia_esperada?: string;
  [key: string]: unknown;
}

// ── Ciclo de vida posterior al producto y acuerdos (2.0, fase 26, SYS-69..SYS-72; espejo de qse_core/spec20.py) ──
//
// Lo que se escribe en la spec es una plantilla o una semilla: las mediciones, los cierres y los dictámenes
// viven en registros firmados por personas (más abajo, «Registros posteriores al producto»).

/** Etapa del ciclo de vida; el orden de la lista es el de las etapas. */
export interface LifecycleStage {
  id: string;
  nombre: string;
  descripcion?: string;
  gate_ids?: string[];
  [key: string]: unknown;
}

/** Momento del gate en el que se juzga un criterio. */
export type LifecycleCriterionMoment = "entrada" | "salida";
/** `bloquea` para el gate; `avisa` sólo deja un aviso. */
export type LifecycleCriterionEffect = "bloquea" | "avisa";

/** Criterio de un gate. Con `regla` lo juzga ese control automático; sin ella lo confirma una persona (D-537). */
export interface LifecycleCriterion {
  id: string;
  /** Sin él, `salida`. */
  momento?: LifecycleCriterionMoment;
  texto: string;
  regla?: string | null;
  /** Sin él, `bloquea`. */
  efecto?: LifecycleCriterionEffect;
  [key: string]: unknown;
}

/** Gate configurado. Los seis de la plantilla conservan su id G1–G6 y su orden (D-536). */
export interface LifecycleGateRule {
  id: string;
  nombre: string;
  plantilla?: "G1" | "G2" | "G3" | "G4" | "G5" | "G6" | null;
  criterios?: LifecycleCriterion[];
  margen_pct?: number | null;
  [key: string]: unknown;
}

/** Etapas y gates del sistema. Sin gates declarados valen los seis por defecto. */
export interface LifecycleConfig {
  etapas?: LifecycleStage[];
  gates?: LifecycleGateRule[];
  [key: string]: unknown;
}

/** Unidad construida de un nodo, en la ficha as-built de la spec. */
export interface AsBuiltComponent {
  id: string;
  node_id: string;
  numero_serie?: string;
  lote?: string;
  fecha?: string | null;
  magnitudes?: NamedQuantityJson[];
  descripcion?: string;
  [key: string]: unknown;
}

export type AsBuiltDeviationState = "abierta" | "aceptada" | "corregida";

/** Diferencia declarada en la spec entre una unidad construida y la baseline. */
export interface AsBuiltDeviation {
  id: string;
  node_id: string;
  componente_id?: string | null;
  campo?: string;
  esperado?: string;
  real?: string;
  justificacion?: string;
  ref_ids?: string[];
  /** Sin él, `abierta`. */
  estado?: AsBuiltDeviationState;
  [key: string]: unknown;
}

/** Ficha as-built de la spec, frente a una baseline aprobada. */
export interface AsBuiltRecord {
  baseline_ref: string;
  baseline_sha256?: string | null;
  componentes?: AsBuiltComponent[];
  desviaciones?: AsBuiltDeviation[];
  notas?: string;
  [key: string]: unknown;
}

export type DeliveryItemState = "pendiente" | "cumplido" | "dispensado";

/** Punto de la lista de entrega. */
export interface DeliveryCheckItem {
  id: string;
  titulo: string;
  ref_ids?: string[];
  /** Sin él, `pendiente`. */
  estado?: DeliveryItemState;
  descripcion?: string;
  /** Sin él, `true`: la spec sólo lo vuelca en un punto opcional (D-542). */
  obligatorio?: boolean;
  /** Responsable; nunca una cadena vacía. */
  owner?: string | null;
  [key: string]: unknown;
}

export type IncidentSeverity = "bloqueante" | "mayor" | "menor" | "observacion";
export type IncidentState = "abierto" | "investigando" | "cerrado";

/** Incidencia de operación; puede abrirse sin modos ni requisitos (D-543). */
export interface OperationalIncident {
  id: string;
  titulo: string;
  descripcion?: string;
  fecha?: string | null;
  severidad?: IncidentSeverity | null;
  ref_ids?: string[];
  mode_ids?: string[];
  requirement_ids?: string[];
  /** Sin él, `abierto`. */
  estado?: IncidentState;
  [key: string]: unknown;
}

export type LifecycleTaskState = "pendiente" | "en_curso" | "hecho" | "bloqueado" | "retirado";

/** Tarea de mantenimiento de uno o varios nodos. */
export interface MaintenanceTask {
  id: string;
  nombre: string;
  node_ids?: string[];
  intervalo?: string;
  descripcion?: string;
  estado?: LifecycleTaskState;
  [key: string]: unknown;
}

/** Tarea de retiro de uno o varios nodos. */
export interface DisposalTask {
  id: string;
  nombre: string;
  node_ids?: string[];
  descripcion?: string;
  normativa?: string;
  estado?: LifecycleTaskState;
  [key: string]: unknown;
}

/** Lo que declara el proveedor de una fila (`supplier_specs.ESTADOS_DECLARACION`). */
export type SupplierDeclarationState = "pendiente" | "cumple" | "parcial" | "no_cumple" | "no_aplica";
/** Lo que dictamina una persona de la casa (`supplier_specs.ESTADOS_DICTAMEN`). */
export type SupplierVerdictState = "pendiente" | "verificado" | "parcial" | "rechazado" | "no_aplica";

/** Fila de cumplimiento escrita en la spec. */
export interface SupplierCompliance {
  requirement_id: string;
  estado?: SupplierDeclarationState;
  evidencia?: string;
  comentario?: string;
  [key: string]: unknown;
}

/** Especificación a proveedor declarada en la spec. */
export interface SupplierSpec {
  id: string;
  proveedor?: string;
  node_ids?: string[];
  requirement_ids?: string[];
  interface_ids?: string[];
  cumplimiento?: SupplierCompliance[];
  descripcion?: string;
  estado?: EstadoRequisito | null;
  [key: string]: unknown;
}

// ── Arquitectura funcional y lógica (2.0, fase 21; espejo de qse_core/spec20.py) ──
//
// Cadena de dos saltos función → elemento lógico → nodo de producto (D-431, D-432). Sólo hay dos
// pares de `kind` válidos (`VALID_ALLOC_KIND_PAIRS` de `app.systems.spec`); P2 exige que cada extremo
// exista en la sección de su `kind`.

export type TipoFlujo = "material" | "energia" | "informacion" | "mecanico" | "termico" | "electrico" | "otro";

/** Entrada o salida de una función. `function_id` nulo = flujo con la frontera del sistema. */
export interface FunctionFlowJson {
  nombre: string;
  flujo?: TipoFlujo | null;
  unidad?: string | null;
  function_id?: string | null;
  descripcion?: string;
  [key: string]: unknown;
}

export interface SystemFunctionJson {
  id: string;
  nombre: string;
  descripcion?: string;
  parent_id?: string | null;
  entradas?: FunctionFlowJson[];
  salidas?: FunctionFlowJson[];
  /**
   * Fase 23 (D-471, D-472): modos en que está activa. Sin ellos hereda los del antecesor más cercano que
   * los declare (o todos); los de una subfunción deben estar dentro de los efectivos del padre.
   */
  mode_ids?: string[];
  estado?: EstadoRequisito | null;
  [key: string]: unknown;
}

export interface LogicalElementJson {
  id: string;
  nombre: string;
  descripcion?: string;
  parent_id?: string | null;
  owner?: string | null;
  estado?: EstadoRequisito | null;
  [key: string]: unknown;
}

export type ArchAllocationSourceKind = "function" | "logical_element";
export type ArchAllocationTargetKind = "logical_element" | "product_node";

export interface ArchitectureAllocationJson {
  id: string;
  source_id: string;
  source_kind: ArchAllocationSourceKind;
  target_id: string;
  target_kind: ArchAllocationTargetKind;
  rationale?: string;
  [key: string]: unknown;
}

/** Flujo interno canónico: una sola vez aunque se declare en los dos extremos (Pitfall 5). */
export interface CanonicalFunctionFlowJson {
  source_id: string;
  target_id: string;
  nombre: string;
  flujo: TipoFlujo | null;
  unidad: string | null;
  descripcion: string;
}

/** Flujo con la frontera del sistema (`function_id` nulo en la declaración). */
export interface BoundaryFunctionFlowJson {
  function_id: string;
  direccion: "entrada" | "salida";
  nombre: string;
  flujo: TipoFlujo | null;
  unidad: string | null;
  descripcion: string;
}

/** Cadena completa de una función hoja hasta un componente hoja. */
export interface ArchitectureChainJson {
  function_id: string;
  logical_element_id: string;
  component_id: string;
}

export interface ArchitectureNamedRef {
  id: string;
  nombre: string;
}

/** `architecture.coverage_summary` (G2, D-431..D-433). */
export interface ArchitectureCoverageSummary {
  ok: boolean;
  n_funciones_hoja: number;
  n_funciones_cubiertas: number;
  n_componentes_hoja: number;
  n_componentes_cubiertos: number;
  funciones_sin_asignar: ArchitectureNamedRef[];
  componentes_sin_funcion: ArchitectureNamedRef[];
}

/**
 * Requisito → funciones → hojas → elementos lógicos → componentes (D-434). Cada lista llega con 100
 * ids como mucho (`MAX_TRAZA_IDS`, BE-CR-01); si alguna se corta, `truncada` y los totales `n_*`.
 */
export interface ArchitectureRequirementTrace {
  requirement_id: string;
  function_ids: string[];
  leaf_function_ids: string[];
  logical_element_ids: string[];
  component_ids: string[];
  truncada?: boolean;
  n_leaf_function_ids?: number;
  n_logical_element_ids?: number;
  n_component_ids?: number;
}

/**
 * `GET /api/systems/{name}/{version}/architecture`. En 1.0 y 1.1 llega `{ref, sys_schema_version,
 * arquitectura: null, mensaje}`; en 2.0, las vistas funcional, lógica y física con cadenas,
 * cobertura de G2 y trazado de requisitos (sólo los vigentes con `function_ids`).
 */
export interface ArchitectureViewResponse {
  ref: string;
  sys_schema_version: string;
  arquitectura?: null;
  mensaje?: string;
  funcional?: {
    funciones: SystemFunctionJson[];
    flujos: CanonicalFunctionFlowJson[];
    flujos_frontera: BoundaryFunctionFlowJson[];
  };
  logica?: { elementos: LogicalElementJson[] };
  fisica?: { nodos: ProductNodeJson[]; hojas: ProductNodeJson[] };
  asignaciones?: ArchitectureAllocationJson[];
  /** Como mucho `MAX_CADENAS_VISTA` (5000) cadenas; el número real va en `cadenas_total` (BE-CR-01). */
  cadenas?: ArchitectureChainJson[];
  cadenas_total?: number;
  cadenas_truncadas?: boolean;
  cobertura_g2?: ArchitectureCoverageSummary | null;
  requisitos?: ArchitectureRequirementTrace[];
}

// ── Herencia de campaña ante cambios de arquitectura (D-439..D-442) ──────────
//
// `antes` y `despues` de entradas y diferencias son valores JSON crudos del servidor (cadenas,
// números, objetos o `null`): se pintan con `inheritanceValueText` de `systemsModel.ts`, nunca como
// HTML.

export interface CampaignInheritanceComponentDiff {
  node_id: string;
  componente: string;
  campo: string;
  etiqueta: string;
  antes: unknown;
  despues: unknown;
  unidad: string | null;
}

export interface CampaignInheritanceMissingDatum {
  node_id: string;
  componente: string;
  /** Clave fija del dato que falta (`plan_hoja`, `huella`, `requisitos_hoja`…). */
  dato: string;
  motivo: string;
}

export interface CampaignInheritanceInput {
  campo: string;
  etiqueta: string;
  antes: unknown;
  despues: unknown;
  unidad: string | null;
  igual: boolean;
}

export interface CampaignInheritanceRequirement {
  id: string;
  etiqueta: string;
  /** «p >= 1.2 …»; `null` si el requisito no existe en ese lado. */
  antes: string | null;
  despues: string | null;
  unidad: string | null;
  igual: boolean;
}

export interface CampaignInheritanceComponentRow {
  node_id: string;
  nombre: string;
  coincide: boolean;
  entradas: CampaignInheritanceInput[];
  requisitos: CampaignInheritanceRequirement[];
  diferencias: CampaignInheritanceComponentDiff[];
  datos_ausentes: CampaignInheritanceMissingDatum[];
}

export interface CampaignInheritanceBlocker {
  campo: string;
  regla: string;
  mensaje: string;
}

/** `herencia_campana` de `POST /api/systems/validate` (D-441, D-442). */
export interface CampaignInheritancePreview {
  procede: boolean;
  campana_origen: { campaign_id: string; baseline: BaselineRef; rol: string } | null;
  verificados: number;
  total_componentes: number;
  componentes: CampaignInheritanceComponentRow[];
  bloqueos: CampaignInheritanceBlocker[];
}

// ── Revisión humana de una propuesta de arquitectura (D-443..D-446) ──────────

/** Celda `(función, nodo)` cuyo conjunto de elementos lógicos cambia; el nodo puede ser un conjunto. */
export interface HitlArchitectureCellDiff {
  function_id: string;
  function_nombre: string;
  component_id: string;
  component_nombre: string;
  antes: string[];
  despues: string[];
}

export interface HitlProposedDecision {
  id: string;
  titulo: string;
  estado: string;
  texto: string;
  rationale: string;
  ref_ids: string[];
}

/** `payload.arquitectura` de `system_propose_edit` (`architecture.hitl_summary`). */
export interface HitlArchitectureSummary {
  celdas_cambiadas: HitlArchitectureCellDiff[];
  /** `null` si la spec propuesta no es 2.0. */
  cobertura_g2: ArchitectureCoverageSummary | null;
  /** `null` en un sistema nuevo o si la base no es 2.0. */
  cobertura_g2_base: ArchitectureCoverageSummary | null;
  decisiones_propuestas: HitlProposedDecision[];
}

// ── Firma por grupo de las hojas sin modelo (fase 22, D-451..D-454; espejo de external_signatures.py) ──

/** Clase de un grupo externo frente a las firmas publicadas; el backend la manda en `estado`. */
export type ExternalSignatureStatus = "heredada" | "pendiente" | "valor_cambiado" | "documento_cambiado";

/** Una magnitud o parámetro que cambió frente al grupo firmado antes (D-452). `unidad` es `null` en un parámetro. */
export interface ExternalValueChange {
  nombre: string;
  antes: unknown;
  despues: unknown;
  unidad: string | null;
}

/** Magnitud de un grupo con su localizador (sólo las claves con contenido). */
export interface ExternalGroupMagnitude {
  nombre: string;
  valor: number;
  unidad: string | null;
  pagina?: number;
  tabla?: number;
  figura?: number | string;
  cita?: string;
}

/** Resumen de la firma previa de un grupo (`_resumen_firma`). */
export interface ExternalPriorSignature {
  version_origen: string | null;
  autor: string | null;
  fecha: string | null;
  group_id: string | null;
  grupo_sha256: string | null;
  evidencia_sha256: string | null;
}

/** Grupo `(nodo, documento)` de `POST /{name}/external-signatures/preview` con su clase en `estado`. */
export interface ExternalSignatureGroupPreview {
  /** `node_id` + `":"` + 12 hexadecimales del documento. */
  group_id: string;
  node_id: string;
  ec_id: string;
  /** SHA-256 de la copia verificable (el `attachment_id` que citan las magnitudes). */
  doc_ref: string;
  /** Etiqueta para la pantalla (`research_file` o `cita`); nunca compone una ruta. */
  etiqueta_documento: string | null;
  valores_sha256: string;
  evidencia_sha256: string;
  grupo_sha256: string;
  estado: ExternalSignatureStatus;
  blob_presente?: boolean;
  magnitudes: ExternalGroupMagnitude[];
  parametros: Record<string, string | number | boolean | null>;
  /** `heredada`: de qué versión viene la firma y quién la puso. */
  version_origen?: string | null;
  autor?: string | null;
  fecha?: string | null;
  /** `valor_cambiado` (D-452). */
  cambios_valores?: ExternalValueChange[];
  /** `documento_cambiado` (D-454): siempre `true`. */
  valores_coinciden?: boolean;
  documento_anterior?: string | null;
  documento_nuevo?: string | null;
  firma_previa?: ExternalPriorSignature;
  [key: string]: unknown;
}

/** Confirmación humana de un grupo al publicar. Sin `autor`: sale del JWT (T-22-06). */
export interface ExternalSignatureConfirm {
  group_id: string;
  node_id: string;
  grupo_sha256: string;
  evidencia_sha256: string;
  nota?: string | null;
}

/** Copia verificable guardada: `POST /{name}/external-blobs` y `/external-blobs/from-cad`. */
export interface ExternalBlobInfo {
  sha256: string;
  bytes?: number;
  nombre?: string | null;
  /** Sólo al enlazar un artefacto CAD. */
  source_invocation_id?: string | null;
  [key: string]: unknown;
}

/** `GET /{name}/{version}/external-signatures`. */
export interface ExternalSignaturesResponse {
  signatures: Record<string, unknown>[];
  grupos: Record<string, unknown>[];
  ok: boolean;
  errores: Finding[];
}

// ── Borrador del servidor y tarjetas HITL de system_propose_draft (fase 22, Plan 22-09) ──

/** Registro de `GET|PUT /{name}/{base_version}/draft` (contrato congelado del Plan 22-09). */
export interface SystemDraftRecord {
  name: string;
  /** `null` en un sistema nuevo (ruta `_new`). */
  base_version: string | null;
  base_sha256: string | null;
  rev: number;
  draft_schema_version: number;
  preparado_por: string[];
  last_proposal_id: string | null;
  created_at: string;
  updated_at: string;
  spec: SystemSpecJson;
}

/** Interfaz de la tarjeta de conexiones (D-459): los dos puertos, sentido y flujo; `*_nuevo` = se crea. */
export interface HitlConnectionItem {
  id: string;
  nombre: string;
  from_node: string;
  from_port: string | null;
  from_port_nuevo: boolean;
  to_node: string;
  to_port: string | null;
  to_port_nuevo: boolean;
  /** `"bidireccional"` si algún extremo lo es; si no, `"unidireccional"`. */
  sentido: string | null;
  flujo: TipoFlujo | null;
  /** Las `InterfaceVariable` del spec tal cual (22-09): nunca ids sueltos. */
  variables: InterfaceVariableJson[];
}

/** `payload.conexiones` de `system_propose_draft` (D-459). */
export interface HitlConnectionsSummary {
  /** Filas completas `{id, node_id, nombre, direccion, flujo, unidad}` de los puertos que se crean. */
  puertos_nuevos: PortJson[];
  interfaces: HitlConnectionItem[];
}

/**
 * Dónde verificar un valor externo: sólo los localizadores presentes (22-09). En un parámetro pueden
 * venir los seis; en un grupo, `cita`, `attachment_id` y `research_file`.
 */
export interface HitlVerifyLocator {
  pagina?: number | string;
  tabla?: number | string;
  figura?: number | string;
  cita?: string;
  attachment_id?: string;
  research_file?: string;
}

/** Procedencia de la copia de un documento que viene de un artefacto CAD (22-09). */
export interface HitlCadArtifactRef {
  sha256: string;
  source_invocation_id: string;
  artifact_sha256: string;
  nombre: string;
}

export interface HitlExternalParam {
  nombre: string;
  valor: unknown;
  unidad: string | null;
  donde_verificar: HitlVerifyLocator;
}

export interface HitlExternalGroup {
  doc_ref: string | null;
  etiqueta_documento: string | null;
  donde_verificar: HitlVerifyLocator;
  artefacto_cad: HitlCadArtifactRef | null;
  parametros: HitlExternalParam[];
}

export interface HitlExternalComponentItem {
  id: string;
  node_id: string;
  kind: ClaseComponenteExterno;
  referencia: string;
  proveedor: string;
  grupos: HitlExternalGroup[];
}

/** `payload.hoja_externa` de `system_propose_draft` (D-460). */
export interface HitlExternalLeafSummary {
  componentes: HitlExternalComponentItem[];
  aviso_firma: string;
}

/** Paso con su etapa paralela (1-based) de `integration_plan.compute_stages`. */
export interface HitlIntegrationStepSummary {
  id: string;
  nombre: string;
  node_ids: string[];
  interface_ids: string[];
  predecesor_ids: string[];
  estado: EstadoVerificacion | string;
  etapa: number;
  /** Lo que hay que registrar al ejecutarlo (D-550); sólo si el paso la declara. */
  evidencia_esperada?: string;
}

/**
 * Paso que cambia de etapa, se añade (`etapa_antes: null`) o se elimina (`etapa_despues: null`)
 * frente a la secuencia anterior (`integration_plan.diff_sequences`, 22-09).
 */
export interface HitlIntegrationStepChange {
  step_id: string;
  nombre: string;
  etapa_antes: number | null;
  etapa_despues: number | null;
}

/** Paso que sigue en la secuencia y cambia su `evidencia_esperada` (D-550); `""` = sin declarar. */
export interface HitlIntegrationEvidenceChange {
  step_id: string;
  nombre: string;
  antes: string;
  despues: string;
}

/** `payload.integracion` de `system_propose_draft` (D-461, D-462). */
export interface HitlIntegrationSummary {
  etapas: HitlIntegrationStepSummary[][];
  pasos_anadidos: HitlIntegrationStepChange[];
  pasos_eliminados: HitlIntegrationStepChange[];
  predecesores_anadidos: { step_id: string; predecesor_id: string }[];
  predecesores_eliminados: { step_id: string; predecesor_id: string }[];
  cambios_etapa: HitlIntegrationStepChange[];
  /** Sólo si alguna cambia. */
  evidencia_cambiada?: HitlIntegrationEvidenceChange[];
  /** Propuesta rechazada contra la que se compara una revisión (D-462). */
  diff_contra_propuesta_id?: string | null;
}

// ── Hallazgos y diff ─────────────────────────────────────────────────────────

/** Error o aviso del servidor `{campo, regla, mensaje}` (D-40). */
export interface Finding {
  campo: string;
  regla: string;
  mensaje: string;
  severidad?: string | null;
  [key: string]: unknown;
}

export interface DiffFieldChange {
  campo: string;
  antes: unknown;
  despues: unknown;
  unidad?: string | null;
}

export interface DiffSection {
  added: string[];
  removed: string[];
  modified: { id: string; cambios: DiffFieldChange[] }[];
}

export type DiffSectionName =
  | "product_tree"
  | "requirements"
  | "interfaces"
  | "budgets"
  | "risks"
  | "qois_sistema"
  | "needs"
  | "verifications"
  | "decisions"
  // 2.0
  | "stakeholders"
  | "mission"
  | "moes"
  | "scenarios"
  | "validations"
  // 2.0, fase 21
  | "functions"
  | "logical_elements"
  | "allocations_arch"
  // 2.0, fase 22
  | "ports"
  | "external_components"
  | "integration_steps"
  // 2.0, fase 23
  | "modes"
  | "mode_transitions"
  // 2.0, fase 24 (`qse_core.diff`: relaciones por id, contratos por hook)
  | "relations"
  | "hook_contracts"
  // 2.0, fase 25 (`qse_core.diff`: paquetes, medidas y variantes por id)
  | "work_packages"
  | "measures"
  | "variants"
  // 2.0, fase 26 (`lifecycle` y `as_built` son objetos: `qse_core.diff` lleva sus cambios a `general`)
  | "lifecycle"
  | "as_built"
  | "delivery_items"
  | "incidents"
  | "maintenance_tasks"
  | "disposal_tasks"
  | "supplier_specs";

export interface SystemDiff {
  /** `general` y `hooks` van dentro de `secciones`, con forma propia (`qse_core.diff`). */
  secciones: Partial<Record<DiffSectionName, DiffSection>> & {
    general?: { cambios: DiffFieldChange[] };
    hooks?: { allocation_src?: unknown; integration_src?: unknown };
  };
  resumen: { added: number; removed: number; modified: number };
  sin_cambios: boolean;
}

// ── Catálogo, versión, N2 ────────────────────────────────────────────────────

export type ApprovalCatalogState = "aprobado" | "pendiente" | "registro_alterado";

export interface CatalogLastCampaign {
  campaign_id: string;
  estado: CampaignEstado;
  iteraciones: number;
  creada_en: string | null;
  terminada_en: string | null;
}

export interface CatalogVersion {
  version: string;
  sha256: string;
  published_at: string | null;
  retired: boolean;
  retired_at: string | null;
  nombre: string | null;
  n_requisitos: number;
  aprobacion: { estado: ApprovalCatalogState; autor: string | null; fecha: string | null };
  ultima_campana: CatalogLastCampaign | null;
}

export interface CatalogSystem {
  name: string;
  nombre: string | null;
  versiones: CatalogVersion[];
}

export interface SystemSchemaResponse {
  sys_schema_version: string;
  schema: Record<string, unknown>;
}

export interface SystemVersionResponse {
  name: string;
  version: string;
  spec: SystemSpecJson;
  sha256: string;
  retired: boolean;
  retired_at: string | null;
  retired_reason: string | null;
}

export interface N2Cell {
  from: string;
  to: string;
  interfaces: string[];
  variables: string[];
}

export interface N2Response {
  nodos: string[];
  celdas: N2Cell[];
}

// ── Validación y publicación ─────────────────────────────────────────────────

export interface ValidateResponse {
  valido: boolean;
  errors: Finding[];
  warnings: Finding[];
  diff: SystemDiff | null;
  base_version: string | null;
  /** El servidor lo da nulo si se valida sin destino; esta vista siempre manda `name` y `version`. */
  next_version: string;
  sys_schema_version: string;
  /** Fase 21 (D-441, D-442): con destino, `base_version` y un borrador 2.0; si no, `null`. */
  herencia_campana?: CampaignInheritancePreview | null;
}

export interface PublishSuccess {
  status: string;
  name: string;
  version: string;
  sha256: string;
  path: string | null;
  spec: SystemSpecJson;
  warnings: Finding[];
}

/** `POST /migrate`: spec 1.0 convertida a 1.1 con las secciones nuevas vacías (D-394). */
export interface MigrateSpecResponse {
  from_version: string;
  to_version: string;
  spec: SystemSpecJson;
}

// ── Campañas ─────────────────────────────────────────────────────────────────

export type CampaignEstado =
  | "en_cola"
  | "en_marcha"
  | "convergió"
  | "no_convergió"
  /** Sólo multipunto: terminó todos sus modos; si cumple lo dice su veredicto, no el estado. */
  | "completada"
  | "cancelada"
  | "error"
  | "interrumpida";

export interface CampaignCause {
  campo: string;
  regla: string;
  mensaje: string;
  valores?: unknown;
}

export interface BaselineRef {
  name: string;
  version: string;
  sha256: string;
}

export interface CampaignStatus {
  campaign_id: string;
  baseline: BaselineRef;
  estado: CampaignEstado;
  causas: CampaignCause[];
  iteracion_cerrada: number | null;
  corridas_usadas: number;
  creada_en: string | null;
  terminada_en: string | null;
  lanzada_por: string | null;
  plan_hash: string | null;
  deriva_aceptada?: Record<string, string> | null;
  bundle_sha256: string | null;
  error?: string | null;
}

export type ResidualEstado = "ok" | "fuera_de_tol" | "sin_dato";

export interface ResidualRow {
  interfaz: string;
  variable: string;
  clave: string;
  valor_from: number | null;
  valor_to: number | null;
  fuente_to: string | null;
  unidad: string | null;
  tol: number | null;
  residual: number | null;
  estado: ResidualEstado;
}

export interface IterationLeaf {
  ejecucion: string | null;
  estado: string | null;
  razon: string | null;
  run_id: string | null;
  reutilizada_de: string | null;
  modo: string | null;
}

export interface IterationSummary {
  k: number;
  parcial: boolean;
  final: boolean;
  residual_max: number | null;
  residuales: ResidualRow[];
  n_residuales: number;
  n_fuera_de_tol: number;
  n_sin_dato: number;
  qois: Record<string, unknown>;
  asignacion_sha256: string | null;
  corridas_usadas: number;
  avisos_omitidos: number;
  hojas: Record<string, IterationLeaf>;
  incumplidos: unknown[];
}

export type LiveLeafEstado = "en_curso" | "terminada" | "pendiente" | "sin_corrida";

export interface LiveLeaf {
  node_id: string;
  estado: LiveLeafEstado;
  run_id: string | null;
}

export interface CampaignMonitor extends CampaignStatus {
  iteraciones: IterationSummary[];
  iteraciones_total: number;
  ventana: { desde: number; limite: number; hay_anteriores: boolean };
  serie: { k: number; residual_max: number | null; parcial: boolean; final: boolean }[];
  topes: { iteraciones: number; corridas: number };
  orden: string[];
  hojas_plan: Record<string, { kind: string; ref: string; modo: string | null }>;
  iteracion_en_curso: { k: number; hojas: LiveLeaf[] } | null;
  /** Sólo aparece (a `true`) si un `iNNNN.json` no se lee; entonces `iteraciones` y `serie` van vacías. */
  iteraciones_ilegibles?: boolean;
}

export interface AllocationRow {
  sha256: string;
  n_derivados: number;
  integro: boolean;
}

export type CampaignAcceleration = "ninguna" | "aitken" | "anderson";

export interface CampaignRequest {
  allocation_sha256: string;
  valores_iniciales?: Record<string, number>;
  tolerancias?: Record<string, unknown>;
  tol_por_defecto?: unknown;
  tope_iteraciones?: number | null;
  tope_corridas?: number | null;
  relajacion?: number;
  /** Aceleración del punto fijo; se omite sin ella («ninguna»), y el plan es entonces el de siempre. */
  aceleracion?: Exclude<CampaignAcceleration, "ninguna">;
  k_estancada?: number;
  semilla?: number;
}

export interface LaunchRequest extends CampaignRequest {
  plan_hash: string;
  aceptar_deriva: Record<string, string>;
}

export interface CutVariable {
  interfaz: string;
  nombre: string;
  clave: string;
  valor_inicial: number | null;
  unidad: string | null;
}

export interface DriftRow {
  node_id: string;
  cambios: string[];
  hash: string;
  [key: string]: unknown;
}

/** Coste orientativo de una hoja (`_leaf_cost`): `segundos` nulo si no hay estimación. */
export interface LeafCost {
  segundos: number | null;
  base?: string;
  [key: string]: unknown;
}

export interface CampaignPlan {
  lanzable: boolean;
  /** `null` cuando el plan no es lanzable (el servidor sólo sella planes sin errores). */
  plan_hash: string | null;
  errores: Finding[];
  avisos: Finding[];
  orden: string[];
  cortes: { from: string; to: string; variables: CutVariable[] }[];
  variables: unknown[];
  hojas: unknown;
  topes: { iteraciones: number; corridas: number };
  relajacion: number;
  k_estancada: number;
  semilla: number;
  coste: { corridas_max: number; hojas: Record<string, LeafCost> };
  deriva: DriftRow[];
}

// ── Exploración (MD-4): optimización de sistema sobre una baseline ───────────
//
// Contrato de `exploration_service.py` y `exploration.py`; el problema, de `app/systems/optimization.py`.

export type ExplorationDirection = "min" | "max";

export interface ExplorationObjective {
  qoi: string;
  direccion: ExplorationDirection;
}

/** Dónde se pone una variable: un parámetro de ciclo o una entrada de una hoja. */
export type ExplorationTarget = { parametro: string } | { hoja: string; entrada: string };

export interface ExplorationVariable {
  nombre: string;
  unidad: string;
  min: number;
  max: number;
  inicial?: number | null;
  destinos: ExplorationTarget[];
}

/** `metadatos.optimizacion` (`mdo-problem/1.0`). */
export interface ExplorationProblem {
  objetivos: ExplorationObjective[];
  variables: ExplorationVariable[];
  multipunto?: { agregado: "ponderado" | "peor_caso"; pesos: Record<string, number> } | null;
}

/** Los dos topes que se aprueban: al agotar cualquiera no empiezan puntos nuevos. */
export interface ExplorationBudget {
  max_campanas: number;
  max_horas: number;
}

export interface ExplorationRequest {
  presupuesto: ExplorationBudget;
  problema?: Record<string, unknown>;
  campana?: {
    plantillas?: Record<string, unknown>;
    valores_iniciales?: Record<string, number>;
    tope_iteraciones?: number;
    tope_corridas?: number;
    aceleracion?: CampaignAcceleration;
  };
  /** `confirmar`: semillas con las que se repiten la partida y el recomendado; sin él decide el servidor. */
  busqueda?: { n_inicial?: number; lote?: number; semilla?: number; confirmar?: number };
}

export interface ExplorationLaunchRequest extends ExplorationRequest {
  plan_hash: string;
  aceptar_deriva: Record<string, string>;
}

/** Un plan no lanzable sólo trae `errores` y `avisos`: todo lo demás es opcional. */
export interface ExplorationPlan {
  lanzable: boolean;
  plan_hash: string | null;
  errores: Finding[];
  avisos: Finding[];
  problema?: unknown;
  formulacion?: "monolitica" | "distribuida";
  escalon?: "S1" | "S2";
  /** Punto de partida: valor de cada variable. */
  referencia?: Record<string, number>;
  /** Ids de los requisitos con cantidad. */
  restricciones?: string[];
  /** Modos de operación de un problema multipunto; vacío si no lo es. */
  modos?: string[];
  presupuesto?: ExplorationBudget;
  busqueda?: Record<string, unknown>;
  coste?: { campanas_max: number; horas_max: number; corridas_por_campana_max: number; hojas?: Record<string, LeafCost> };
  hojas?: Record<string, { modo: string; ref: string | null; fijadas: string[]; libres: string[] }>;
  deriva?: DriftRow[];
}

/** Un punto del bundle; sólo hay puntos con dato. `g` = −margen relativo: positivo si incumple. */
export interface ExplorationPoint {
  n: number;
  x: Record<string, number>;
  objetivos: Record<string, number>;
  g: Record<string, number>;
}

export interface ExplorationEvaluation extends ExplorationPoint {
  estado: "dato" | "sin_dato";
  causa: string | null;
  detalle: string;
  /** También es `false` sin dato: hay que mirar antes `estado`. */
  factible: boolean;
  coste_s: number;
  corridas: number;
  ahorradas: number;
}

export type ExplorationEstado = "en_cola" | "en_marcha" | "completada" | "cancelada" | "interrumpida" | "error";

export interface ExplorationStatus {
  exploration_id: string;
  estado: ExplorationEstado;
  causa: string | null;
  progreso: { campanas: number; segundos: number; evaluaciones: number } | null;
  ronda: {
    ronda: number;
    evaluaciones: number;
    mejor: { x: Record<string, number>; objetivos: Record<string, number> } | null;
  } | null;
  mejor: ExplorationPoint | null;
  presupuesto: ExplorationBudget;
  escalon: "S1" | "S2";
  formulacion: "monolitica" | "distribuida";
  creada_en: string | null;
  terminada_en: string | null;
  /** Desenlace de la revisión: `pass`, `warn` o `fail`. */
  revision?: string | null;
}

export type ConfirmedPoint = Pick<ExplorationEvaluation, "estado" | "causa" | "detalle" | "objetivos" | "factible">;

/** La partida y el recomendado repetidos con otras semillas de las hojas, por parejas. */
export interface ExplorationConfirmation {
  objetivo: string;
  semillas: number[];
  pares: { semilla: number; partida: ConfirmedPoint; mejor: ConfirmedPoint; gana: boolean }[];
  confirmada: boolean;
  /** `presupuesto` si se acabó antes de repetir todas. */
  motivo: string | null;
  /** Cuánto cambia la partida sólo por la semilla, relativo a su valor. */
  dispersion_partida: number;
}

export interface ExplorationBundle {
  motivo: string;
  referencia: ExplorationPoint | null;
  mejor: ExplorationPoint | null;
  frente: ExplorationPoint[];
  /** Ausente en los bundles anteriores; `null` si no había nada que confirmar. */
  confirmacion?: ExplorationConfirmation | null;
  revision: { status: string; checks: { name: string; status: string; message?: string }[] } | null;
  sha256: string;
}

export interface ExplorationDetail extends ExplorationStatus {
  plan: ExplorationPlan | null;
  evaluaciones: ExplorationEvaluation[];
  bundle: ExplorationBundle | null;
}

// ── Veredicto ────────────────────────────────────────────────────────────────

export interface CauseWaiverHint {
  gate: string;
  regla: string;
  campo: string;
  termino: string | null;
}

export interface Cause {
  campo: string;
  regla: string;
  mensaje: string;
  aviso?: CauseWaiverHint;
}

export type GateEstado = "pasa" | "blocked" | "no_evaluable";

/** Sitio de un gate configurado respecto a G6 (D-538). */
export type GatePosicion = "pre_g6" | "plantilla" | "post_g6";

/** Resultado de un criterio de gate. Si uno que no pasa bloquea o sólo avisa lo dice su `efecto`. */
export type GateCriterionState = "pasa" | "pendiente" | "fallido" | "alterado";

/** Criterio de un gate tal y como se aplicó en una revisión (`gate_criteria.criterion_snapshot`). */
export interface AppliedGateCriterion {
  id: string;
  momento: LifecycleCriterionMoment;
  texto: string;
  /** Control automático que lo juzga; `null` si lo confirma una persona. */
  regla: string | null;
  efecto: LifecycleCriterionEffect;
}

/** Criterio evaluado de un gate, con el mensaje que explica su estado. */
export interface GateCriterionStatus extends AppliedGateCriterion {
  estado: GateCriterionState;
  mensaje: string;
  confirmacion: GateCriterionConfirmation | null;
}

export interface Gate {
  gate: string;
  nombre: string;
  estado: GateEstado;
  causas: Cause[];
  avisos: unknown[];
  dispensas: { campo: string; [key: string]: unknown }[];
  hojas?: unknown;
  geometria?: unknown;
  /** Sólo en un sistema con gates configurados (fase 26, D-538). */
  posicion?: GatePosicion;
  /** Criterios evaluados del gate; sólo en un sistema con gates configurados (D-537). */
  criterios?: GateCriterionStatus[];
}

export type VcrmActivity =
  | {
      tipo: "corrida";
      node_id: string;
      modo: "motor" | "phy" | "punto";
      run_id: string | null;
      iteracion: number | null;
      ejecucion: string | null;
    }
  | {
      tipo: "humana";
      objetivo_id: string;
      autor: string | null;
      fecha: string | null;
      seq: number | null;
      version_origen: string | null;
    }
  | { tipo: "qoi_sistema"; node_id: string; qoi: string; run_id: string | null; iteracion: number | null };

export type VcrmEstado = "pasa" | "falla" | "no_evaluable" | "abierto";

/** De dónde sale el juicio; `mixta` sólo en una fila con casos de orígenes distintos. */
export type OrigenEvidencia = "corrida" | "humana" | "hijos" | "mixta";

/** Juicio de un caso de verificación sobre el requisito de su fila (1.1, D-401 a D-403). */
export interface VcrmCaseRow {
  id: string;
  metodo: MetodoVerificacion;
  descripcion: string;
  owner: string | null;
  estado: VcrmEstado;
  causa: string | null;
  valor: number | null;
  limite: number | null;
  unidad: string | null;
  margen: number | null;
  margen_exigido_pct: number | null;
  actividad: VcrmActivity[];
  evidencia: unknown;
  origen_evidencia: OrigenEvidencia | null;
}

export interface VcrmRow {
  id: string;
  origen: string;
  parent_id: string | null;
  budget_id: string | null;
  texto: string;
  /** Con casos, los métodos de los casos unidos por `+` (`A+T`); el del requisito va en `metodo_previsto`. */
  metodo: string | null;
  nodos: string[];
  kpp: boolean;
  /** `vcrm.build` no la emite: `op` dice si el requisito tiene cantidad. */
  quantity: QuantityJson | null;
  /** Operador de la cantidad; nulo si el requisito no la tiene. */
  op?: string | null;
  motivo: string | null;
  estado: VcrmEstado;
  causa: string | null;
  margen: number | null;
  margen_exigido_pct: number | null;
  valor: number | null;
  limite: number | null;
  unidad: string | null;
  actividad: VcrmActivity[];
  evidencia: unknown;
  origen_evidencia: OrigenEvidencia | null;
  // Sólo en una baseline 1.1 (la fila de una 1.0 no lleva estas claves, D-396).
  metodo_previsto?: string | null;
  casos?: VcrmCaseRow[];
  /**
   * Sólo en una 2.0 con modos y campaña multipunto (23-04, D-469): el juicio de cada modo obligatorio en
   * que aplica el requisito; la fila lleva el peor (`falla` < `no_evaluable` < `abierto` < `pasa`).
   */
  por_modo?: VcrmModeCheck[];
}

/** Juicio de un requisito cuantitativo en un modo (`por_modo[]` de una fila de la VCRM, 23-04). */
export interface VcrmModeCheck {
  mode_id: string;
  estado: VcrmEstado;
  causa: string | null;
  valor: number | null;
  limite: number | null;
  margin: number | null;
  /** Corrida de la que sale el juicio si el modo se heredó (D-477). */
  origen: MultipointModeOrigin | Record<string, unknown> | null;
  [key: string]: unknown;
}

export interface TpmElement {
  id: string;
  tipo: "kpp" | "presupuesto";
  unidad: string | null;
  op: string | null;
  umbral: number | null;
  objetivo: number | null;
  tope: number | null;
  serie: { k: number; valor: number | null; provisional: boolean }[];
  final: { valor: number | null; origen: string | null } | null;
  en_banda: boolean | null;
  objetivo_cumplido: boolean | null;
  margen: number | null;
  avisos: unknown[];
}

export interface VerdictCampaign {
  campaign_id: string;
  rol: "cierra" | "diagnostico";
  estado: CampaignEstado;
  bundle_sha256: string | null;
  baseline: BaselineRef;
  heredada: boolean;
  cambios_herencia: unknown;
  lanzada_por: string | null;
  terminada_en: string | null;
}

export interface DiscardedCampaign {
  campaign_id: string;
  regla: string;
  mensaje: string;
}

export interface ApprovalEntry {
  seq: number;
  sha256: string;
  autor: string | null;
  fecha: string | null;
  veredicto_sha256: string | null;
  campana: string | null;
  nota: string | null;
  lanzada_por: string | null;
  misma_persona: boolean | null;
  [key: string]: unknown;
}

export interface ApprovalStatus {
  estado: string;
  vigente: ApprovalEntry | null;
  historial: unknown[];
  avisos: unknown[];
}

export interface Verdict {
  simulado: boolean;
  aprobable: boolean;
  baseline: BaselineRef;
  campana: VerdictCampaign | null;
  campanas_descartadas: DiscardedCampaign[];
  politica_margenes: unknown;
  vcrm: { filas: VcrmRow[]; huerfanas: unknown[]; avisos: unknown[]; resumen: Record<string, unknown> };
  tpm: TpmElement[];
  gates: Gate[];
  riesgos: unknown;
  dispensas: unknown;
  evidencia: unknown;
  avisos: unknown[];
  veredicto_sha256: string | null;
  aprobacion: ApprovalStatus;
  /** Matriz de Validación; sólo la trae una baseline 2.0 (en 1.0 y 1.1 la clave no existe). */
  validacion?: ValidationMatrix | null;
  /** Veredicto multipunto; sólo en una 2.0 con modos activos (23-04, D-475, D-476). */
  comportamiento?: MultipointVerdictSummary | null;
  /**
   * Hallazgos de revisión que valen para esta versión (25-09, D-510); sólo en una 2.0. `{error}` si el
   * registro no se pudo leer (entonces cada gate lleva `hallazgos_ilegibles`).
   */
  hallazgos?: ReviewsView | { error: string } | null;
  /** Gates configurados de esta revisión (fase 26, D-539); sólo con un ciclo de vida válido. Fuera del hash. */
  lifecycle?: VerdictLifecycle | null;
}

// ── Matriz de Validación (2.0; espejo de services/systems/validation_matrix.py) ──

export type MoeEvalEstado = "pasa" | "falla" | "no_evaluable";

/** Por qué una MoE no se evalúa (`razon`); `null` si se evaluó. Abierto: el servidor puede añadir más. */
export type MoeEvalRazon =
  | "sin_campana"
  | "campana_diagnostico"
  | "varios_modos_obligatorios"
  | "punto_no_valido"
  | "escenario_de_otro_modo"
  | "qoi_ausente"
  | "qoi_provisional"
  | "valor_no_numerico"
  | "moe_incompleta"
  | "unidad_no_convertible"
  | "valor_no_finito"
  | (string & {});

/** Fila de una MoE vigente evaluada contra el bundle de la campaña de cierre. */
export interface EvaluatedMoeRow {
  id: string;
  nombre: string;
  descripcion: string;
  qoi: string | null;
  op: OperadorMoe | null;
  unidad: string | null;
  umbral: number | null;
  objetivo: number | null;
  tol: number | null;
  need_ids: string[];
  estado_declarado: EstadoRequisito | null;
  valor: number | null;
  estado: MoeEvalEstado;
  razon: MoeEvalRazon | null;
  /** Sólo se informa: nunca decide si la MoE pasa. `null` sin objetivo o sin valor. */
  objetivo_cumplido: boolean | null;
}

/** Registro vigente de validación tal como lo enseña la matriz (filtrado por campaña y bundle). */
export interface ValidationRecordView {
  seq: number;
  sha256: string;
  objetivo_id: string;
  objetivo_tipo: "caso" | "necesidad";
  veredicto: "aceptada" | "rechazada";
  nota: string | null;
  fichero: { nombre: string; sha256: string; bytes: number } | null;
  campaign_id: string | null;
  bundle_sha256: string | null;
  autor: string | null;
  fecha: string | null;
  /** Versión que la escribió si no es la evaluada (aceptación heredada); `null` si es de ésta. */
  heredada_de: string | null;
  [key: string]: unknown;
}

/** Campos que comparten un caso y una necesidad sobre su registro humano vigente. */
interface ValidationTargetState {
  validacion: ValidationRecordView | null;
  alcance_cambiado: boolean;
  alcance_cambiado_mensaje: string | null;
  revocada_en: string | null;
  /** MoE enlazadas que no pasan: impiden aceptar. */
  moes_bloqueantes: string[];
  /** De las anteriores, las medidas en un modo que no es de este objetivo; sólo viene si hay alguna (fase 27). */
  moes_de_otro_modo?: string[];
}

export interface ValidationCaseStatusRow extends ValidationTargetState {
  id: string;
  metodo: MetodoVerificacion;
  criterio: string;
  descripcion: string;
  owner: string | null;
  estado_declarado: EstadoVerificacion;
  moe_ids: string[];
  scenario_ids: string[];
  need_ids: string[];
}

export type ValidationNeedEstado = "validada" | "sin_validar" | "retirada";

export interface ValidationNeedRow extends ValidationTargetState {
  id: string;
  texto: string;
  estado_declarado: EstadoRequisito | null;
  moe_ids: string[];
  /** Casos activos primero y luego los retirados, en el orden de la spec. */
  casos: ValidationCaseStatusRow[];
  n_casos_activos: number;
  n_casos_aceptados: number;
  estado: ValidationNeedEstado;
  bloquea_g6: boolean;
}

export interface ValidationSummary {
  n_moes_pasan: number;
  n_moes_fallan: number;
  n_moes_no_evaluables: number;
  n_moes_retiradas: number;
  n_acordadas: number;
  n_acordadas_validadas: number;
  n_bloquean_g6: number;
  n_heredadas: number;
}

export interface ValidationMatrix {
  moes: EvaluatedMoeRow[];
  necesidades: ValidationNeedRow[];
  resumen: ValidationSummary;
  avisos: Finding[];
}

/** `GET /{name}/{version}/validation`: `validacion` es `null` en 1.0 y 1.1. */
export interface SystemValidationResponse {
  ref: string;
  campana: VerdictCampaign | null;
  validacion: ValidationMatrix | null;
  avisos: Finding[];
}

// ── Actos humanos (respuestas) ───────────────────────────────────────────────

export interface WaiverEntry {
  seq: number;
  sha256: string;
  gate: string;
  regla: string;
  campo: string;
  termino: string | null;
  motivo: string;
  autor: string | null;
  fecha: string | null;
  baseline?: unknown;
  [key: string]: unknown;
}

export interface EvidenceEntry {
  seq: number;
  sha256: string;
  objetivo_id: string;
  veredicto: "pasa" | "falla";
  nota: string | null;
  fichero: { nombre: string; sha256: string; bytes: number } | null;
  valor: number | null;
  unidad: string | null;
  fuente: string | null;
  autor: string | null;
  fecha: string | null;
  baseline?: unknown;
  [key: string]: unknown;
}

/**
 * Entrada del registro de validaciones (`GET /validations`, respuesta de `POST /validations` y de
 * `POST /validations/revoke`). `tipo` distingue una aceptación o rechazo de una revocación. El autor
 * sale siempre del JWT: ninguna petición lo lleva (T-20-19).
 */
export interface ValidationEntry {
  seq: number;
  sha256: string;
  tipo: "validacion" | "revocacion";
  objetivo_id: string;
  autor: string | null;
  fecha: string | null;
  baseline?: unknown;
  // validacion
  objetivo_tipo?: "caso" | "necesidad";
  veredicto?: "aceptada" | "rechazada";
  nota?: string | null;
  fichero?: { nombre: string; sha256: string; bytes: number } | null;
  campaign_id?: string | null;
  bundle_sha256?: string | null;
  rol?: string | null;
  moes?: { id: string; estado: MoeEvalEstado; valor: number | null; razon: string | null }[];
  // revocacion
  validacion_seq?: number;
  validacion_sha256?: string;
  version_origen?: string | null;
  motivo?: string;
  [key: string]: unknown;
}

/** Alias con el nombre del contrato de 20-UI-SPEC. */
export type ValidationRecordEntry = ValidationEntry;

// ── Espejo Django (quasar_online/core) ───────────────────────────────────────

export interface MirrorVersion {
  system: number;
  name: string;
  version: string;
  sha256: string;
  sys_schema_version: string | null;
  spec_path: string | null;
  metadata: {
    origen?: { version: string; sha256: string } | null;
    cambios?: number | null;
    nombre?: string | null;
    [key: string]: unknown;
  };
}

// ── Fase 24: traza tipada, impacto, contratos de hooks e intercambio (SYS-60..SYS-63) ──
//
// Espejo de las rutas de 24-02 (`GET /{name}/{version}/hook-io`, `POST /{name}/hook-io`), 24-04
// (`GET /{name}/{version}/trace`, `POST /{name}/trace`), 24-05 (`GET /{name}/{version}/impact`,
// `POST /{name}/impact`), 24-07 (`POST /{name}/{base}/reqif-import/preview` y `/apply`) y 24-08
// (`GET /{name}/{version}/sysml-coverage`). Las claves son las del servidor, en español tal cual viajan.
// Ningún texto de aquí es HTML: son datos que la vista pinta como texto.

/** Los siete tipos de relación del esquema 2.0 (`TipoRelacion` de `qse_core/spec20.py`). */
export type RelationType = "deriva" | "refina" | "satisface" | "verifica" | "valida" | "asigna" | "traza";

/** De dónde sale una arista: un campo de enlace, una relación de `relations` o las dos a la vez. */
export type RelationOrigin = "implicita" | "explicita" | "ambas";

/** Extremo de una arista: un elemento se nombra por `(seccion, id)` (dos secciones pueden repetir id). */
export interface TraceEndpoint {
  seccion: string;
  id: string;
}

/** Procedencia de una arista: `{campo}`, `{relacion}` o `{hook: "allocation_src", allocation_sha256}`. */
export interface TraceProvenance {
  campo?: string;
  relacion?: string;
  hook?: string;
  allocation_sha256?: string;
  [key: string]: unknown;
}

/** Arista de `relations.resolve_relations` con el motivo de `inusual` (sólo en las que sostiene una explícita). */
export interface TraceRelation {
  /** Id de la primera relación explícita que la sostiene; `null` en una implícita. */
  id: string | null;
  tipo: RelationType;
  source: TraceEndpoint;
  target: TraceEndpoint;
  origen: RelationOrigin;
  procedencia: TraceProvenance[];
  rationale: string | null;
  inusual: string | null;
}

/** Nodo de la vista: un elemento del índice o un derivado del hook de asignación que es extremo de una arista. */
export interface TraceNode {
  seccion: string;
  id: string;
  nombre: string;
  estado: string | null;
  retirado: boolean;
}

/** Columnas de la matriz de trazabilidad, en su orden. */
export type TraceMatrixColumn = "origen" | "satisface" | "verifica" | "valida";

/** Entrada de una celda. `arista` indexa `traza.relaciones` (lista completa: puede pasar del recorte). */
export interface TraceMatrixEntry {
  seccion: string;
  id: string;
  origen: RelationOrigin;
  relacion_id: string | null;
  /** Campo de enlace de una implícita; `null` en una sólo explícita. */
  campo: string | null;
  arista: number;
  directo: boolean;
  /** A14: una relación sólo explícita satisface/verifica/valida o un retirado salen sin contar. */
  cuenta: boolean;
}

export interface TraceMatrixRow {
  id: string;
  texto: string;
  estado: string | null;
  celdas: Record<TraceMatrixColumn, TraceMatrixEntry[]>;
  /** Huecos propios de la fila (`sin_origen`, `sin_satisface`, `sin_verifica`, `sin_valida`). */
  huecos: string[];
}

export interface TraceMatrix {
  filas: TraceMatrixRow[];
  totales: {
    requisitos: number;
    cubiertos: Record<TraceMatrixColumn, number>;
    huecos: Record<string, number>;
    completos: number;
  };
}

export interface TraceCoverage {
  requisitos: number;
  /** `pct` es `null` sin requisitos vigentes. */
  columnas: Record<TraceMatrixColumn, { cubiertos: number; pct: number | null }>;
  huecos: Record<string, number>;
  completos: number;
  pct_completos: number | null;
}

/** Estado del contrato de un hook (`hook_io.contract_status`); `no_aplica` en una baseline 1.0/1.1. */
export type HookContractStatus = "sin_codigo" | "sin_contrato" | "incompleto" | "completo" | "no_aplica";

/** Tipo de señal de un contrato de hook. */
export type HookSignalKind = "parametro" | "qoi" | "salida" | "derivado";

/** Sentido de una señal respecto al hook. */
export type HookSignalDirection = "entrada" | "salida";

/** Señal leída o escrita por un hook (análisis estático), o declarada en un contrato. */
export interface HookSignal {
  tipo: HookSignalKind | string;
  ref: string;
  node_id: string | null;
  unidad?: string | null;
  certeza?: "determinada" | "probable" | string;
  lineas?: number[];
  sentido?: HookSignalDirection;
  descripcion?: string | null;
  [key: string]: unknown;
}

/** Acceso que el análisis no puede resolver (clave variable); lleva `sentido` desde 24-02. */
export interface HookIndeterminate {
  linea: number | null;
  contenedor: { tipo: string; node_id: string | null };
  motivo: string;
  sentido: HookSignalDirection;
}

/** Contrato de hook (forma de `HookContract`): lo que la propuesta sugiere y el ingeniero confirma. */
export interface HookContractJson {
  hook: string;
  inputs: HookSignal[];
  outputs: HookSignal[];
  descripcion: string;
}

/** Fila de `contract_status`: lo que lee y escribe un hook y lo que falta por confirmar. */
export interface HookIoEntry {
  hook: string;
  tiene_codigo: boolean;
  tiene_contrato: boolean;
  estado: HookContractStatus;
  mensaje: string | null;
  faltan: HookSignal[];
  indeterminados_sin_comodin: HookIndeterminate[];
  probables_no_declaradas: HookSignal[];
  sin_uso: HookSignal[];
  inexistentes: HookSignal[];
  unidades_incompatibles: HookSignal[];
  estructurales: { clave: string; lineas: number[] }[];
  analisis: {
    lecturas?: HookSignal[];
    escrituras?: HookSignal[];
    indeterminados?: HookIndeterminate[];
    estructurales?: { clave: string; lineas: number[] }[];
    [key: string]: unknown;
  };
  /** `null` sin código. */
  propuesta: HookContractJson | null;
  /** Contrato declarado de un hook sin código; `null` en el resto. */
  contrato: HookContractJson | null;
}

/** `GET /{name}/{version}/hook-io` y `POST /{name}/hook-io` (24-02, D-487). */
export interface HookIoResponse {
  ref: string;
  sys_schema_version: string | null;
  hooks: HookIoEntry[];
  vocabulario: { parametros: number; qois: number; nodos: number; salidas: number };
}

/** Roles de un nodo del hilo (`trace_view.ROLES_HILO`). */
export type TraceThreadRole =
  | "origen"
  | "ascendiente"
  | "raiz"
  | "descendiente"
  | "satisface"
  | "asignado"
  | "verifica"
  | "valida";

/** Nodo del hilo de un elemento: `padre` es el nodo del que cuelga; `arista` indexa `traza.relaciones`. */
export interface TraceThreadNode {
  seccion: string;
  id: string;
  nombre: string;
  nivel: number;
  rol: TraceThreadRole;
  padre: TraceEndpoint | null;
  arista: number | null;
  procedencia: TraceProvenance[];
  /** Copia de la VCRM o de la Matriz de Validación, `"sin_evaluar"` o `null` si el nodo no es un caso. */
  evidencia: Record<string, unknown> | string | null;
  notas: string[];
  /** Un caso de validación que llega por una MoE la nombra aquí. */
  via?: TraceEndpoint;
}

export interface TraceThread {
  raiz: TraceEndpoint;
  nodos: TraceThreadNode[];
  aristas: number[];
  notas: string[];
  truncado: boolean;
  total_nodos: number;
}

export interface TraceView {
  nodos: TraceNode[];
  relaciones: TraceRelation[];
  matriz: TraceMatrix;
  cobertura: TraceCoverage;
  hooks: HookIoEntry[];
  /** `null` sin `element_id`. */
  hilo: TraceThread | null;
  truncado: { nodos: boolean; relaciones: boolean };
  total_nodos: number;
  total_relaciones: number;
}

/** Severidades de la auditoría (`trace_view.SEVERIDADES`), de más a menos grave. */
export type AuditSeverity = "bloquea" | "aviso" | "info";

export interface AuditFinding {
  regla: string;
  severidad: AuditSeverity;
  campo: string;
  explicacion: string;
  /** `patch` es JSON Patch sólo para lo mecánico; nadie lo aplica sin una tarjeta (D-496). */
  correccion: { descripcion: string; patch: Record<string, unknown>[] | null };
  fuente: string;
}

export interface TraceAudit {
  hallazgos: AuditFinding[];
  resumen: Record<AuditSeverity, number>;
  truncado: boolean;
}

/** Nota de la respuesta de la traza (p. ej. `evidencia_no_disponible`). */
export interface TraceNote {
  campo: string;
  regla: string;
  mensaje: string;
}

/**
 * `GET /{name}/{version}/trace` y `POST /{name}/trace` (24-04, D-482..D-485, D-494). En 1.0 y 1.1
 * `traza` es `null` y llega `mensaje`; `auditoria` sólo con `auditoria=true`.
 */
export interface TraceViewResponse {
  ref: string;
  sys_schema_version: string | null;
  traza: TraceView | null;
  mensaje?: string;
  notas: TraceNote[];
  auditoria?: TraceAudit;
}

/** Etiqueta de un resultado de impacto, de más a menos cierta (`impact.ETIQUETAS`). */
export type ImpactLabel = "directo" | "indirecto" | "potencial";

/**
 * Paso de un camino de impacto: el nodo al que se llega y la arista «un cambio en el anterior afecta a
 * éste». `arista.tipo` puede ser un tipo de relación o uno del grafo de dependencias (`contencion`,
 * `interfaz`, `puerto`, `cantidad`, `presupuesto`, `entrada_hook`, `salida_hook`, `comodin_hook`,
 * `senal_no_declarada`, `hook_sin_contrato`, `lectura_estructural`…).
 */
export interface ImpactStep {
  seccion: string;
  id: string;
  arista: {
    tipo: string;
    procedencia: Record<string, unknown>[];
    cierta: boolean;
    /** Sólo en las inciertas. */
    motivo: string | null;
  };
}

export interface ImpactResult {
  seccion: string;
  id: string;
  nombre: string;
  retirado: boolean;
  etiqueta: ImpactLabel;
  saltos: number;
  /** Un paso por arista, sin el elemento de partida (va en `elemento`). */
  camino: ImpactStep[];
  incertidumbre: string[];
}

/** Hook cuyo impacto no se puede conocer entero (D-488): sin contrato o con el contrato incompleto. */
export interface ImpactIncomplete {
  hook: string;
  motivo: string;
  detalle: string | null;
}

/** Prevuelo de campaña (`impact.preflight`, D-489): qué sigue vigente, qué repetir y qué revisa una persona. */
export interface ImpactPreflight {
  ref: string;
  modal: boolean;
  vigentes: Record<string, unknown>[];
  repetir: Record<string, unknown>[];
  revision_humana: Record<string, unknown>[];
  /** `null` en una campaña de un punto; lista (quizá vacía) en una modal. */
  modos: Record<string, unknown>[] | null;
  bloqueos: Record<string, unknown>[];
  notas: string[];
}

/**
 * `GET /{name}/{version}/impact` y `POST /{name}/impact` (24-05, D-486, D-488, D-489). Con `campana=true`
 * llega `preflight`; sin `element_id` la respuesta es sólo `{ref, preflight}` y el resto falta.
 */
export interface ImpactResponse {
  ref: string;
  sys_schema_version?: string | null;
  elemento?: { seccion: string; id: string; nombre: string };
  resultados?: ImpactResult[];
  resumen?: Record<ImpactLabel, number>;
  evidencias_a_reevaluar?: { seccion: string; id: string; etiqueta: ImpactLabel }[];
  impacto_incompleto?: ImpactIncomplete[];
  truncado?: { resultados: boolean; caminos: boolean; aristas: boolean };
  total?: number;
  preflight?: ImpactPreflight;
}

/** Clase de un item de la propuesta ReqIF (`reqif_import.CLASES`). */
export type ReqifItemClass =
  | "nuevo"
  | "sin_cambios"
  | "solo_fuera"
  | "solo_local"
  | "conflicto"
  | "sugerencia"
  | "retirada_propuesta";

/**
 * Decisión sobre un item (`reqif_import.DECISIONES`). El servidor también admite `rechazar_sugerencia`
 * como alias de `omitir` en una sugerencia; la interfaz sólo ofrece `omitir` (24-07, D-24-06-1).
 */
export type ReqifDecisionName =
  | "adoptar_externo"
  | "conservar_local"
  | "crear"
  | "omitir"
  | "confirmar_sugerencia"
  | "retirar"
  | "conservar";

/** Las dos salidas de un contenido que difiere al confirmar una sugerencia (D-491). */
export type ReqifResolution = "adoptar_externo" | "conservar_local";

export interface ReqifCandidate {
  local_id: string;
  ratio?: number | null;
  [key: string]: unknown;
}

/** Impacto de retirar un requisito (resumen de `impact.analyze`); `null` si no se pudo calcular. */
export interface ReqifRetirementImpact {
  resumen: Record<ImpactLabel, number>;
  total: number;
  impacto_incompleto: ImpactIncomplete[];
  evidencias_a_reevaluar: { seccion: string; id: string; etiqueta: ImpactLabel }[] | null;
}

export interface ReqifItem {
  /** IDENTIFIER del fichero o `local:<id>` en una retirada. */
  clave: string;
  clase: ReqifItemClass;
  local_id: string | null;
  id_propuesto: string | null;
  /** Requisito del fichero con `campos` en términos de Studio; `null` en una retirada. */
  externo: ({ identifier: string; campos: Record<string, unknown>; texto?: string; texto_largo?: boolean } & Record<string, unknown>) | null;
  local: { id: string; estado: string | null; campos: Record<string, unknown> } | null;
  base: Record<string, unknown> | null;
  campos_cambiados: string[];
  coincidencia: { via: string | null; ratio: number | null; candidatos: ReqifCandidate[] };
  decision_por_defecto: ReqifDecisionName | null;
  decisiones_permitidas: ReqifDecisionName[];
  /** Reglas que impiden adoptar sin más (`reqif_texto_demasiado_largo`). */
  bloqueos: string[];
  /** Sólo en las retiradas de la vista previa. Pasado el tope de 200, `null` con `impacto_omitido`. */
  impacto?: ReqifRetirementImpact | null;
  impacto_omitido?: boolean;
}

/** `POST /{name}/{base}/reqif-import/preview` (24-06, 24-07, D-490). */
export interface ReqifProposal {
  file_sha256: string;
  draft_rev: number;
  fuente: Record<string, unknown> & { clave?: string; es_de_studio?: boolean };
  resumen: Record<ReqifItemClass | "no_adoptables", number>;
  items: ReqifItem[];
  atributos_sin_correspondencia: Record<string, unknown>[];
  contenido_perdido: Record<string, unknown>[];
  /** No se compararon todos los requisitos: hay que decirlo en la vista (D-24-06-3). */
  sugerencias_truncadas: boolean;
  proposal_sha256: string;
  copia: Record<string, unknown> & { sha256?: string };
  base_version: string;
}

/** Decisión enviada por item; sin autor (sale del token, T-24-52). */
export interface ReqifDecision {
  decision: ReqifDecisionName;
  candidato?: string;
  resolucion?: ReqifResolution;
  id?: string;
  tipo?: string;
  truncar?: boolean;
}

/** Cuerpo de `POST /{name}/{base}/reqif-import/apply` (`ReqifApplyRequest`). */
export interface ReqifApplyRequest {
  file_sha256: string;
  proposal_sha256: string;
  expected_rev: number;
  decisiones: Record<string, ReqifDecision>;
}

/** 200 de `POST /{name}/{base}/reqif-import/apply` (24-07, D-491, D-492). */
export interface ReqifApplyResult {
  draft_rev: number;
  draft_rev_antes: number;
  sin_cambios: boolean;
  cambios: Record<string, Record<string, unknown> & { decision?: string }>;
  resumen: Record<string, unknown>;
  impactos: Record<string, ReqifRetirementImpact | null>;
  entrada: { seq: number; sha256: string };
}

/** Estado de una familia en la cobertura SysML (`sysml_export.ESTADOS_COBERTURA`). */
export type SysmlCoverageState = "exportado" | "con_perdida" | "parcial" | "fuera" | "sin_elementos";

export interface SysmlCoverageRow {
  familia: string;
  /** `exportados + con_perdida + fuera === elementos`. */
  elementos: number;
  exportados: number;
  con_perdida: number;
  fuera: number;
  estado: SysmlCoverageState;
  nota: string;
  fuera_detalle: { seccion: string; id: string; nota: string }[];
}

/** `GET /{name}/{version}/sysml-coverage` (24-08, D-493). */
export interface SysmlCoverage {
  version_norma: string;
  familias: SysmlCoverageRow[];
  totales: { elementos: number; exportados: number; con_perdida: number; fuera: number };
  no_representable: { registro: string; nota: string }[];
  notas: string[];
}

// ── Gestión técnica (fase 25, SYS-64..SYS-68): cambios, variantes, decisiones, hallazgos, paquetes y medidas ──
// Espejo de las respuestas de `backend/app/routers/systems.py` (25-06..25-12) y de los servicios que las
// calculan (`changes.replay`, `variants.variant_view`, `merge3.merge3`, `reviews.review_view`,
// `work_packages.package_view`, `measures_trend.trend`, `decisions.decision_view`). Las claves en castellano
// son las del servidor. Ningún cuerpo de petición lleva autor: sale del JWT (D-301).

/** Estados que da `changes.replay` (A-25-06). */
export type ChangeRequestState =
  | "propuesta"
  | "evaluada"
  | "aprobada"
  | "contrastada"
  | "publicada"
  | "rechazada"
  | "devuelta";

/**
 * Reglas de la puerta de orden de cambio de `POST /publish` (P4b, `_change_order_gate`, D-498..D-501, D-517,
 * D-521): 409 salvo `revision_sin_base` y `variante_origen_inexistente`, que son 422.
 */
export type PublishGateCode =
  | "requiere_orden_de_cambio"
  | "revision_sin_base"
  | "base_anterior_a_aprobacion"
  | "contraste_obsoleto"
  | "reevaluacion_requerida"
  | "orden_de_otra_base"
  | "variante_origen_inexistente";

/** Tipos de entrada del registro de cambios (`changes.TIPOS`). */
export type ChangeLedgerType =
  | "solicitud"
  | "evaluacion"
  | "aprobacion_eco"
  | "rechazo"
  | "contraste"
  | "devolucion"
  | "reevaluacion"
  | "publicacion"
  | "seguimiento";

/** Un elemento `(seccion, id)` de una solicitud, de un alcance o de un diff; `id` es `""` en `general`. */
export interface ChangeElementRef {
  seccion: string;
  id: string;
}

/** Baseline publicada que cita una orden (`{name, version, sha256}`). */
export interface ChangeBaseRef {
  name: string;
  version: string;
  sha256: string;
}

/** Entrada de un registro firmado por sistema (`ledger.append`: cambios, hallazgos, paquetes), con `seq` y `sha256`. */
export interface SystemLedgerEntry {
  autor?: string | null;
  fecha?: string | null;
  seq: number;
  sha256: string;
  [key: string]: unknown;
}

/** Entrada del registro de cambios. */
export interface ChangeLedgerEntry extends SystemLedgerEntry {
  tipo: ChangeLedgerType;
  cr_id: string;
}

/** Riesgo aceptado al aprobar una orden (D-500); el servidor le da el id `RA-<n>`. */
export interface AcceptedRisk {
  id: string;
  descripcion: string;
  justificacion: string;
  /** Prueba pendiente tras publicar; `null` si no la hay. */
  seguimiento: string | null;
}

/** Riesgo aceptado en el cuerpo de `POST /changes/{cr_id}/approve` (sin id ni autor). */
export interface AcceptedRiskInput {
  descripcion: string;
  justificacion: string;
  seguimiento?: string | null;
}

/** Seguimiento de un riesgo aceptado con prueba pendiente (`seguimientos[RA-n]`). */
export interface ChangeFollowUp {
  prueba: string;
  estado: "pendiente" | "cerrado";
  cierre: {
    evidencia: { nombre?: string | null; sha256: string; bytes: number } | null;
    nota: string | null;
    autor: string | null;
    fecha: string | null;
    seq: number;
  } | null;
}

/** Estado reproducido de una solicitud (`changes.replay`), tal como lo dan `GET /changes` y `GET /changes/{cr_id}`. */
export interface ChangeSummary {
  cr_id: string;
  titulo: string | null;
  estado: ChangeRequestState;
  base: ChangeBaseRef | null;
  /** Base de la última reevaluación; la efectiva es ésta si existe, si no `base` (D-501). */
  base_reevaluada: ChangeBaseRef | null;
  ref_ids: ChangeElementRef[];
  impacto_sha256: string | null;
  /** Pares `[seccion, id]` impactados (la unión que calcula el servidor). */
  impacto_ids: [string, string][];
  elementos_nuevos: ChangeElementRef[];
  impacto_incompleto: boolean;
  impacto_aprobado: {
    impacto_ids: [string, string][];
    elementos_nuevos: ChangeElementRef[];
    impacto_incompleto: boolean;
  } | null;
  alcance: ChangeElementRef[];
  riesgos_aceptados: AcceptedRisk[];
  seguimientos: Record<string, ChangeFollowUp>;
  contraste: {
    candidato_sha256: string;
    diff_sha256: string;
    base_version: string;
    seq: number;
    sha256: string;
  } | null;
  devolucion: { motivo: string | null; elementos: ChangeElementRef[]; seq: number } | null;
  reevaluacion: {
    veredicto: "dentro_de_alcance" | "impacto_nuevo";
    base: ChangeBaseRef | null;
    nuevos: ChangeElementRef[];
    seq: number;
  } | null;
  version_publicada: { version: string; sha256: string } | null;
  ultimo_evento: { tipo: ChangeLedgerType; autor: string | null; fecha: string | null; seq: number; sha256: string };
}

/** `GET /{name}/changes`: las solicitudes y los avisos `cambio_estado_sin_registro`. */
export interface ChangesListResponse {
  name: string;
  solicitudes: ChangeSummary[];
  avisos: Finding[];
}

/** `GET /{name}/changes/{cr_id}`: la solicitud y sus entradas del registro. */
export interface ChangeDetail {
  name: string;
  solicitud: ChangeSummary;
  entradas: ChangeLedgerEntry[];
}

/** Fila del impacto de una evaluación (`changes.impact_union`). */
export interface ChangeImpactRow {
  seccion: string;
  id: string;
  nombre: string;
  etiqueta: ImpactLabel;
  saltos: number;
  desde: ChangeElementRef;
}

/** Entrada `evaluacion` que devuelve `POST /changes/{cr_id}/evaluate` (su `impacto_sha256` es el que se aprueba). */
export interface ChangeEvaluationEntry extends ChangeLedgerEntry {
  tipo: "evaluacion";
  base: ChangeBaseRef;
  ref_ids: ChangeElementRef[];
  impacto: { resultados: ChangeImpactRow[]; ambiguos: ChangeElementRef[]; truncado: boolean; total: number };
  impacto_ids: [string, string][];
  elementos_nuevos: ChangeElementRef[];
  impacto_incompleto: boolean;
  impacto_sha256: string;
}

/** Cuerpo de `POST /{name}/changes` (registrar una ECR). */
export interface ChangeFileRequest {
  cr_id: string;
  titulo: string;
  descripcion?: string | null;
  baseline_version: string;
  ref_ids: ChangeElementRef[];
  informe?: string | null;
}

/** Cuerpo de `POST /changes/{cr_id}/approve`: dos llaves con el `impacto_sha256` que vio la persona. */
export interface ChangeApproveRequest {
  impacto_sha256: string;
  alcance: ChangeElementRef[];
  riesgos_aceptados?: AcceptedRiskInput[];
  nota?: string | null;
}

/** Registro del borrador propio de una orden (`GET|PUT /changes/{cr_id}/draft`, D-515). */
export interface EcoDraftRecord {
  name: string;
  cr_id: string;
  base_version: string;
  rev: number;
  draft_schema_version: number;
  created_at: string;
  updated_at: string;
  spec: SystemSpecJson;
  /** Sólo en GET: la base efectiva de la orden; si no es `base_version`, toca rebasar. */
  base_efectiva?: string;
  /** Sólo en PUT: la orden estaba contrastada y hay que volver a contrastar. */
  contraste_obsoleto?: boolean;
  /** Sólo en `rebase/apply`: siempre `true`, hay que volver a contrastar antes de publicar. */
  requiere_contraste?: boolean;
}

/** `POST /changes/{cr_id}/contrast-preview`: candidato exacto de la publicación y su diff (D-499, D-518). */
export interface ContrastPreview {
  name: string;
  cr_id: string;
  version: string;
  base_version: string;
  rev: number;
  candidato_sha256: string;
  diff: SystemDiff;
  diff_sha256: string;
  alcance: ChangeElementRef[];
  fuera_de_alcance: ChangeElementRef[];
  warnings: Finding[];
  estado: ChangeRequestState;
}

/** Clase de un ítem de la comparación a tres vías (`merge3.CLASES_MERGE3`). */
export type Merge3Class = "compatible" | "propia" | "coincidente" | "discrepancia";

/** Tipo de cambio de un ítem (`merge3.TIPOS`). */
export type Merge3ItemType = "modificado" | "añadido" | "eliminado";

/** Ítem de `merge3`: `clave` es `"<seccion>|<id>|<campo o *>"`; con `campo` `null` los valores son el elemento entero. */
export interface Merge3Item {
  clave: string;
  seccion: string;
  id: string;
  campo: string | null;
  tipo: Merge3ItemType;
  origen: unknown;
  variante: unknown;
  nueva: unknown;
  unidad: string | null;
}

/** Discrepancia: los dos lados cambiaron lo mismo de forma distinta; la resuelve una persona (D-503). */
export type Merge3Discrepancy = Merge3Item;

/** Propuesta de `merge3.merge3`, intacta (su `proposal_sha256` es el de sus bytes). */
export interface Merge3Proposal {
  compatibles: Merge3Item[];
  propias: Merge3Item[];
  coincidentes: Merge3Item[];
  discrepancias: Merge3Discrepancy[];
  resumen: {
    compatibles: number;
    propias: number;
    coincidentes: number;
    discrepancias: number;
    excluidos: number;
    total: number;
  };
  /** Con `true` no se aplica (`propuesta_truncada`). */
  truncado: boolean;
  version_esquema: string;
  modo: string;
  huellas: { variante: string; nueva: string };
  proposal_sha256: string;
}

/** Elección de una persona para una discrepancia (`merge3.ELECCIONES`). */
export type Merge3Choice = "variante" | "nueva" | "valor";

/**
 * Resolución de una discrepancia. `valor` sólo viaja con la elección `valor`: sin la clave la discrepancia
 * sigue abierta (el servidor usa `exclude_unset`), y `valor: null` sí es un valor (quita el elemento).
 */
export interface Merge3Resolution {
  clave: string;
  eleccion: Merge3Choice;
  valor?: unknown;
}

/** `POST /changes/{cr_id}/draft/rebase` (D-501): `base_version` es la base vieja del borrador. */
export interface EcoRebaseProposal {
  name: string;
  cr_id: string;
  base_version: string;
  base_nueva: string;
  rev: number;
  propuesta: Merge3Proposal;
}

/** Cambio de un campo en la vista de variante. */
export interface VariantFieldChange {
  campo: string;
  antes: unknown;
  despues: unknown;
  unidad: string | null;
}

/** Ítem de la vista de variante: modificados (con sus `cambios`), añadidos y quitados (sin cuerpo). */
export interface VariantDiffItem {
  seccion: string;
  id: string;
  tipo: Merge3ItemType;
  cambios: VariantFieldChange[];
}

/** Baseline del sistema origen (`{name, version, sha256, retirada}`). */
export interface VariantOriginRef {
  name: string;
  version: string;
  sha256: string | null;
  retirada: boolean;
}

/** `GET /{name}/{version}/variant` (D-502, D-504): diferencia calculada al leer desde las dos baselines. */
export interface VariantView {
  name: string;
  version: string;
  sha256: string;
  retirada: boolean;
  variante: { id: string | null; nombre: string | null; descripcion: string | null; baseline_ref: string | null };
  origen: VariantOriginRef;
  diff: {
    items: VariantDiffItem[];
    general: VariantFieldChange[];
    hooks: { hook: string; diff: unknown }[];
    resumen: Record<Merge3ItemType, number>;
  };
  /** Baselines del origen posteriores a la de origen, en orden de versión; las retiradas marcadas. */
  posteriores: VariantOriginRef[];
  /** `variante_origen_retirado`, `variante_cambios_ignorados`. */
  avisos: Finding[];
}

/** `POST /{name}/{version}/variant/update-proposal` (D-503). */
export interface VariantUpdateProposal {
  name: string;
  version: string;
  origen: ChangeBaseRef;
  nueva: ChangeBaseRef;
  propuesta: Merge3Proposal;
}

/** Predecesora de una versión: la registrada (`inferida: false`) o la anterior por número (`inferida: true`). */
export interface LineagePredecessor {
  name: string;
  version: string;
  inferida: boolean;
}

/** Registro de linaje de una versión (`lineage.record`, D-520). */
export interface LineageRecord {
  version: string;
  base_version: string | null;
  base_sha256: string | null;
  tipo: "revision" | "variante";
  cr_id: string | null;
  origen: ChangeBaseRef | null;
  autor: string | null;
  fecha: string | null;
  seq?: number;
  sha256?: string;
  [key: string]: unknown;
}

/** `GET /{name}/{version}/lineage`: el registro o por qué no lo hay (D-520). */
export type LineageView =
  | { ref: string; registrado: true; linaje: LineageRecord; predecesora: LineagePredecessor | null }
  | {
      ref: string;
      registrado: false;
      causa: "predecesora_no_registrada";
      mensaje: string;
      inferida: LineagePredecessor | null;
    };

/** Severidades de un hallazgo de revisión (`reviews.SEVERIDADES`). */
export type ReviewSeverity = "bloqueante" | "mayor" | "menor" | "observacion";

/** Tipos de evidencia de un cierre (`reviews.TIPOS_EVIDENCIA`). */
export type ReviewEvidenceKind = "fichero" | "evidencia" | "validacion" | "campana";

/** Fila de la vista de hallazgos (`reviews._vista`): registrada o semilla de la spec sin registrar. */
export interface ReviewItemView {
  id: string;
  gate: string | null;
  /**
   * Gate en el que se abrió, sólo si esta versión ya no lo declara o lo ha movido detrás de G6 (fase 26).
   * Entonces `gate` es `G6`, donde pesa, o `null` si el gate retirado iba después de G6: sólo avisa (D-552).
   */
  gate_origen?: string;
  criterio: string | null;
  titulo: string | null;
  descripcion: string | null;
  severidad: ReviewSeverity | null;
  accion_propuesta: string | null;
  ref_ids: string[];
  estado: "abierto" | "cerrado";
  registrado: boolean;
  origen: "registro" | "spec";
  /** Versión en la que se abrió (registrado) o `null` (semilla). */
  version: string | null;
  /** Abierto en una versión antecesora por linaje (D-516). */
  heredado: boolean;
  cierre: {
    accion_realizada: string;
    evidencia: Record<string, unknown>;
    autor: string | null;
    fecha: string | null;
  } | null;
  ultimo_evento: Record<string, unknown> | null;
  /** Sólo en una semilla: el estado que dice la spec (no cuenta). */
  estado_spec?: string | null;
}

/** `GET /{name}/{version}/reviews` (D-510, D-516). */
export interface ReviewsView {
  version: string;
  versiones: string[];
  hallazgos: ReviewItemView[];
  /** `hallazgo_sin_registro`, `hallazgo_cierre_sin_registro`. */
  avisos: Finding[];
}

/** Cuerpo de `POST /{name}/{version}/reviews` (abrir o reabrir; cerrar va por `/close`). */
export interface ReviewEventRequest {
  accion: "abrir" | "reabrir";
  rid_id: string;
  gate?: string | null;
  criterio?: string | null;
  titulo?: string | null;
  descripcion?: string | null;
  severidad?: ReviewSeverity | null;
  accion_propuesta?: string | null;
  ref_ids?: string[] | null;
  motivo?: string | null;
}

/** Estados de un paquete de trabajo (`work_packages.ESTADOS_PAQUETE`). */
export type WorkPackageState = "pendiente" | "en_curso" | "hecho" | "bloqueado" | "retirado";

/** Paquete de la vista (`work_packages.package_view`): definición de la spec y estado del registro. */
export interface WorkPackageView {
  id: string;
  nombre: string;
  parent_id: string | null;
  node_ids: string[];
  owner: string | null;
  descripcion: string;
  entrega: string;
  estado: WorkPackageState;
  registrado: boolean;
  estado_spec: string | null;
  ultimo_evento: {
    estado: WorkPackageState;
    desde: WorkPackageState | null;
    autor: string | null;
    fecha: string | null;
    motivo: string | null;
    version: string | null;
    seq: number;
    sha256: string;
  } | null;
}

/** `GET /{name}/{version}/work-packages` (D-512). */
export interface WorkPackagesView {
  paquetes: WorkPackageView[];
  /** `paquete_pendiente`, `paquete_estado_sin_registro` (con `id`). */
  avisos: Finding[];
}

/** Causas de un hueco de tendencia (`measures_trend.CAUSAS_TENDENCIA`), por precedencia. */
export type MeasureTrendCause =
  | "predecesora_no_registrada"
  | "medida_sin_dato"
  | "medida_unidad_incompatible"
  | "medida_sin_campana";

/** Sentido frente al objetivo (`measures_trend.SENTIDOS`). */
export type MeasureTrendDirection = "acerca" | "aleja" | "igual";

/** Tendencia de una medida frente a la predecesora directa (`measures_trend.trend`, D-513). */
export interface MeasureTrend {
  id: string;
  nombre: string | null;
  clase: "moe" | "kpp" | "tpm" | string;
  ref_id: string | null;
  qoi: string | null;
  unidad: string | null;
  op: string | null;
  umbral: number | null;
  objetivo: number | null;
  /** Los dos valores en la unidad de la medida. */
  valor_actual: number | null;
  valor_previo: number | null;
  fuente: string | null;
  predecesora: LineagePredecessor | null;
  inferida: boolean;
  sentido: MeasureTrendDirection | null;
  cumple_actual: boolean | null;
  cumple_previa: boolean | null;
  /** Sólo visible: nunca llega a un gate ni a un hash (D-510). */
  desfavorable: boolean;
  causa: MeasureTrendCause | null;
  lado: "actual" | "previa" | null;
  mensaje: string | null;
  causas: { causa: MeasureTrendCause; lado: "actual" | "previa"; mensaje: string }[];
}

/** `GET /{name}/{version}/measures?inferir=` (D-513, D-520). */
export interface MeasuresView {
  ref: string;
  registrado: boolean;
  predecesora: LineagePredecessor | null;
  medidas: MeasureTrend[];
}

/** `GET /{name}/{version}/tracking` (D-510): RID, paquetes y tendencias, con sus avisos. */
export interface TrackingView {
  ref: string;
  predecesora: LineagePredecessor | null;
  hallazgos: ReviewItemView[];
  paquetes: WorkPackageView[];
  medidas: MeasureTrend[];
  /** Los de RID y paquetes más `tendencia_desfavorable` por medida, cada uno con `id`. */
  avisos: Finding[];
}

/** Dato de una celda de la tabla de decisión (espejo de `decisions._vista_dato` / `_vista_legado`). */
export interface DecisionTableCell {
  valor: number | null;
  unidad: string | null;
  /** `null` en una valoración heredada de quasar.5 (`legado: true`). */
  tipo: DecisionDatumKind | null;
  source: Record<string, unknown> | null;
  nota: string;
  legado: boolean;
}

/** Tabla de alternativas por criterios de una decisión (espejo de `decisions.decision_view`, D-506..D-509). */
export interface DecisionTable {
  id: string;
  titulo: string;
  estado: string;
  rationale: string;
  elegida: string | null;
  vigente: boolean;
  sustituye: string | null;
  sustituidaPor: string[];
  criterioDeterminante: string | null;
  datoPendiente: string;
  criterios: { id: string; nombre: string; descripcion: string; peso: number | null; unidad: string | null }[];
  alternativas: {
    id: string;
    nombre: string;
    descripcion: string;
    elegida: boolean;
    datosPorCriterio: Record<string, DecisionTableCell | null>;
    refIds: string[];
  }[];
  efectosElegida: string[];
  efectosContemplados: string[];
}

// ── Registros posteriores al producto y acuerdos (fase 26, SYS-69..SYS-72; respuestas) ───────────
//
// `autor` sale siempre del JWT y sólo aparece en respuestas. Las formas de as-built (26-04), proveedores
// (26-05) y criterios de gate (26-16) son las de sus servicios; las rutas HTTP que las sirven son de 26-07.

/** Sujeto del JWT que firmó una entrada, como lo guarda cada registro. */
export type LedgerAuthor = string | number | null;

/** Evidencia ya verificada que guarda una entrada: un fichero subido o una referencia a otro registro. */
export interface LifecycleEvidence {
  tipo: ReviewEvidenceKind;
  /** De un fichero, una evidencia o una validación. */
  sha256?: string;
  bytes?: number;
  /** Nombre original del fichero: un metadato, nunca una ruta ni el nombre de una descarga. */
  nombre?: string | null;
  campaign_id?: string;
  bundle_sha256?: string | null;
  [key: string]: unknown;
}

/** Evidencia de una entrada en las tres claves de `as_built` y `operations`. */
export interface LedgerEvidenceFields {
  evidencia: LifecycleEvidence | null;
  /** Hash del fichero, de la entrada citada o del bundle de la campaña. Sólo el de un fichero se descarga. */
  evidencia_sha256: string | null;
  evidencia_nombre: string | null;
}

/**
 * Evidencia que se manda al registrar algo: un fichero o una referencia, una de las dos (con las dos, el
 * servidor responde `evidencia_ambigua`). `evidencia_ref` es el SHA-256, o el id si es una campaña.
 */
export interface LifecycleEvidenceInput {
  fichero?: File | null;
  evidencia_tipo?: Exclude<ReviewEvidenceKind, "fichero"> | null;
  evidencia_ref?: string | null;
}

// Criterios de gate (SYS-69).

/** Control automático que puede nombrar un criterio (`GET /lifecycle/controls`, `gate_criteria.list_controls`). */
export interface LifecycleControlMeta {
  id: string;
  descripcion: string;
  /** `gate`: su resultado depende del gate del criterio. */
  alcance: "gate" | "sistema";
  /** Lee registros que sólo existen con el producto en marcha. */
  post_producto: boolean;
}

/** Confirmación humana de un criterio (`gate_criteria.confirm`). */
export interface GateCriterionConfirmation {
  tipo: "confirmacion";
  gate: string;
  criterio: string;
  evidencia: LifecycleEvidence;
  nota: string | null;
  autor: LedgerAuthor;
  fecha: string;
  baseline: BaselineRef;
  seq: number;
  sha256: string;
  [key: string]: unknown;
}

/** Revocación de una confirmación (`gate_criteria.revoke`). */
export interface GateCriterionRevocation {
  tipo: "revocacion";
  gate: string;
  criterio: string;
  confirmacion_seq: number;
  confirmacion_sha256: string;
  motivo: string;
  autor: LedgerAuthor;
  fecha: string;
  baseline: BaselineRef;
  seq: number;
  sha256: string;
  [key: string]: unknown;
}

/** Estado de un criterio que confirma una persona; `alterado`: su evidencia falta o no es la que se subió. */
export interface HumanGateCriterion {
  estado: "confirmado" | "pendiente" | "alterado";
  confirmacion: GateCriterionConfirmation | null;
  /** Fecha de la última revocación si no hay otra confirmación después. */
  revocada_en: string | null;
  /** Por qué una confirmación que citaba otra evidencia dejó de valer. */
  mensaje?: string;
}

/** `{gate: {criterio: fila}}`. */
export type HumanGateCriteria = Record<string, Record<string, HumanGateCriterion>>;

/** Criterios que se aplicaron a un gate en una revisión (D-539). */
export interface AppliedGateCriteria {
  gate: string;
  nombre: string;
  posicion: GatePosicion;
  criterios: AppliedGateCriterion[];
}

/** `veredicto.lifecycle`. Aquí `criterios_humanos` lleva una clave intermedia que `GateCriteriaResponse` no tiene. */
export interface VerdictLifecycle {
  etapas: LifecycleStage[];
  criterios_aplicados: AppliedGateCriteria[];
  criterios_humanos: { criterios: HumanGateCriteria } | { error: string } | null;
}

/** Gate evaluado de `GET /gate-criteria`, sin las causas ni los avisos del veredicto. */
export interface GateCriteriaGate {
  gate: string;
  nombre: string;
  posicion: GatePosicion;
  estado: GateEstado;
  criterios: GateCriterionStatus[];
}

/** `GET /{name}/{version}/gate-criteria` (26-16). Sin un ciclo de vida válido, las listas salen vacías. */
export interface GateCriteriaResponse {
  name: string;
  version: string;
  sha256: string;
  etapas: LifecycleStage[];
  gates: GateCriteriaGate[];
  criterios_aplicados: AppliedGateCriteria[];
  criterios_humanos: HumanGateCriteria;
  historial: (GateCriterionConfirmation | GateCriterionRevocation)[];
}

// Configuración as-built (SYS-70).

/** Baseline aprobada que autorizó una unidad; no cambia aunque se apruebe otra (D-540). */
export interface UnitAuthorization {
  baseline_ref: string;
  baseline_version: string;
  baseline_sha256: string;
  aprobacion_sha256: string;
  veredicto_sha256: string;
}

/** Entrada de alta de una unidad física (`as_built.register_unit`). */
export interface AsBuiltUnitEntry {
  tipo: "unidad";
  unit_id: string;
  node_id: string;
  autorizacion: UnitAuthorization;
  numero_serie: string;
  lote: string;
  fecha: string;
  nota: string;
  autor: LedgerAuthor;
  seq: number;
  sha256: string;
  [key: string]: unknown;
}

/** Medición de una unidad (`as_built.record_measurement`). */
export interface AsBuiltMeasurementEntry extends LedgerEvidenceFields {
  tipo: "medicion";
  unit_id: string;
  magnitud: { nombre: string; valor: number; unidad: string; descripcion: string };
  autor: LedgerAuthor;
  fecha: string;
  registrada_en: string;
  seq: number;
  sha256: string;
  [key: string]: unknown;
}

/** Desviación registrada por una persona (`as_built.log_deviation`). */
export interface AsBuiltDeviationEntry extends LedgerEvidenceFields {
  tipo: "desviacion";
  deviation_id: string;
  unit_id: string;
  campo: string;
  esperado: string;
  real: string;
  justificacion: string;
  ref_ids: string[];
  autor: LedgerAuthor;
  fecha: string;
  registrada_en: string;
  seq: number;
  sha256: string;
  [key: string]: unknown;
}

/** Resolución de una desviación; con `requiere_cambio_diseno`, `cr_id` es su solicitud de cambio (D-541). */
export interface AsBuiltResolutionEntry extends LedgerEvidenceFields {
  tipo: "resolucion";
  deviation_id: string;
  unit_id: string;
  estado: Exclude<AsBuiltDeviationState, "abierta">;
  justificacion: string;
  requiere_cambio_diseno: boolean;
  cr_id: string | null;
  autor: LedgerAuthor;
  fecha: string;
  registrada_en: string;
  seq: number;
  sha256: string;
  [key: string]: unknown;
}

/** Desviación de la vista: lo registrado con su estado y su resolución. */
export interface AsBuiltDeviationView extends AsBuiltDeviationEntry {
  estado: AsBuiltDeviationState;
  resolucion: AsBuiltResolutionEntry | null;
  /** Tuvo una resolución, pero se rechazó la solicitud de cambio que la amparaba: vuelve a estar abierta. */
  reapertura?: { cr_id: string; resolucion_seq: number; motivo: string } | null;
}

/** Con qué se juzga una fila; las cinco últimas dejan `cumple` en `null`. */
export type AsBuiltComparisonRule =
  | "<="
  | ">="
  | "=="
  | "nominal"
  | "unidad_no_convertible"
  | "valor_no_finito"
  | "sin_medicion"
  | "sin_valor_esperado"
  | "depende_del_modo"
  | "unidad_esperada_sin_declarar"
  | "no_comparable";

/**
 * Fila de previsto frente a real. Hay una por requisito que acota la magnitud: `magnitud` sola no vale como
 * clave. Una fila con `cumple` falso y `desviacion` nula no bloquea ningún gate: nadie la ha registrado.
 */
export interface AsBuiltComparisonRow {
  magnitud: string;
  origen_esperado: "campana" | "componente_externo" | "requisito" | null;
  esperado: number | null;
  unidad_esperada: string | null;
  /** Una campaña multipunto da un valor por modo; si cambian, `esperado` es `null`. */
  esperado_por_modo: Record<string, unknown> | null;
  requisito: { id: string; op: string; valor: number; unidad: string; tol: number | null; modos: string[] | null } | null;
  real: number | null;
  unidad_real: string | null;
  real_convertido: number | null;
  evidencia_sha256: string | null;
  evidencia_nombre: string | null;
  medicion_seq: number | null;
  cumple: boolean | null;
  margen: number | null;
  dentro_de_tol: boolean;
  regla_comparacion: AsBuiltComparisonRule;
  desviacion: { deviation_id: string; estado: AsBuiltDeviationState } | null;
}

/** Comparación de una unidad con una baseline. */
export interface AsBuiltReference {
  baseline_ref: string;
  baseline_version: string;
  baseline_sha256: string;
  aprobada: boolean;
  filas: AsBuiltComparisonRow[];
  avisos: Finding[];
}

/** Unidad de la vista. Las dos referencias son `null` si no se pide `unit_id` ni `compare_version`. */
export interface AsBuiltUnitView extends Omit<AsBuiltUnitEntry, "tipo"> {
  mediciones: AsBuiltMeasurementEntry[];
  desviaciones: AsBuiltDeviationView[];
  /** Frente a la baseline que la autorizó (D-540). */
  referencia_original: AsBuiltReference | null;
  /** Frente a la versión pedida; nunca sustituye a la original. */
  comparacion_solicitada: AsBuiltReference | null;
}

/** `GET /{name}/as-built` (`as_built.as_built_view`). `resumen` cuenta siempre todas las unidades. */
export interface AsBuiltViewResponse {
  sistema: string;
  unidades: AsBuiltUnitView[];
  resumen: { total_unidades: number; desviaciones_abiertas: number; desviaciones_resueltas: number };
}

/** `GET /{name}/as-built/units/{unit_id}/compare` (`as_built.compare_unit`). */
export interface AsBuiltComparisonResponse {
  unit_id: string;
  node_id: string;
  autorizacion: UnitAuthorization;
  desviaciones: AsBuiltDeviationView[];
  referencia_original: AsBuiltReference;
  comparacion_solicitada: AsBuiltReference | null;
}

// Entrega, incidencias, mantenimiento y retiro (SYS-71).

/** Punto de la lista de entrega de una unidad, con lo que confirmó una persona. */
export interface DeliveryItemView extends LedgerEvidenceFields {
  item_id: string;
  titulo: string;
  obligatorio: boolean;
  ref_ids: string[];
  descripcion: string;
  /** Responsable que propone su definición. */
  owner: string | null;
  /** De la baseline que autorizó la unidad o añadido sólo a ella. */
  origen: "baseline" | "unidad";
  /** `pendiente` hasta que una persona lo confirma, diga lo que diga la spec. */
  estado: DeliveryItemState;
  responsable: string | null;
  nota: string | null;
  confirmado_por: LedgerAuthor;
  fecha: string | null;
  confirmacion_seq: number | null;
  [key: string]: unknown;
}

/** Lista de entrega de una unidad (`operations.delivery_view`, D-542). */
export interface DeliveryChecklistView {
  unit_id: string;
  node_id: string;
  autorizacion: UnitAuthorization;
  estado: "pendiente" | "cerrada";
  items: DeliveryItemView[];
  /** Ids que faltan para poder cerrarla. */
  obligatorios_pendientes: string[];
  /** Ids opcionales sin confirmar; cerrar la lista no los da por cumplidos. */
  opcionales_abiertos: string[];
  cierre: SystemLedgerEntry | null;
  autor: LedgerAuthor;
  fecha: string;
  seq: number;
  sha256: string;
  [key: string]: unknown;
}

/** Lo que comparten una incidencia y una tarea de la vista: lo declarado en la spec y, encima, lo registrado. */
export interface OperationalRecordView {
  /** Unidad construida a la que toca; `null` si no es de ninguna. */
  unit_id: string | null;
  node_ids: string[];
  descripcion: string;
  responsable: string | null;
  fecha: string | null;
  baseline_version: string;
  /** `spec`: la declaró una baseline; su primer acto la pasa al registro. */
  origen: "registro" | "spec";
  /** Lo que declara la spec; nunca la cierra. */
  estado_spec: string | null;
  historial: SystemLedgerEntry[];
  /** Responsable, acción, evidencia y firma de quien la cerró. */
  cierre: OperationalClosureEntry | null;
  [key: string]: unknown;
}

/** Cierre de una incidencia o de una tarea (`operations._cierre`). */
export interface OperationalClosureEntry extends LedgerEvidenceFields {
  tipo: "cierre_incidencia" | "cierre_tarea";
  responsable: string;
  accion_realizada: string;
  desde: string;
  estado: string;
  autor: LedgerAuthor;
  fecha: string;
  registrada_en: string;
  seq: number;
  sha256: string;
  /** Sólo en una incidencia: por qué no aplica el modo o el requisito que falta. */
  justificacion_sin_modos?: string;
  justificacion_sin_requisitos?: string;
  [key: string]: unknown;
}

/** Incidencia de operación (`operations.incidents_view`, D-543). */
export interface OperationalIncidentView extends OperationalRecordView {
  incident_id: string;
  titulo: string;
  severidad: IncidentSeverity | null;
  mode_ids: string[];
  requirement_ids: string[];
  ref_ids: string[];
  /** `cerrado` sólo con el cierre de una persona en el registro. */
  estado: IncidentState;
}

/** Tarea de mantenimiento o de retiro, ligada a componentes (`operations.tasks_view`, D-543). */
export interface LifecycleTaskView extends OperationalRecordView {
  task_id: string;
  nombre: string;
  /** De mantenimiento. */
  intervalo: string | null;
  /** De retiro. */
  normativa: string | null;
  /** `hecho` sólo con el cierre de una persona en el registro; nunca sale `retirado`. */
  estado: LifecycleTaskState;
}

/**
 * `GET /{name}/operations` (`operations.operations_view`). Con una unidad, las listas llevan lo suyo y lo que no
 * es de ninguna; `resumen` y `unidades_sin_lista` son siempre de todo el sistema.
 */
export interface OperationsViewResponse {
  sistema: string;
  entregas: DeliveryChecklistView[];
  /** Unidades construidas que no han iniciado su lista, de todo el sistema; cuentan como entregas pendientes. */
  unidades_sin_lista: string[];
  incidencias: OperationalIncidentView[];
  mantenimiento: LifecycleTaskView[];
  retiro: LifecycleTaskView[];
  resumen: {
    entregas_cerradas: number;
    entregas_pendientes: number;
    incidencias_abiertas: number;
    incidencias_bloqueantes_abiertas: number;
    mantenimiento_pendiente: number;
    retiro_pendiente: number;
  };
}

// Especificaciones a proveedor y matriz de cumplimiento (SYS-72).

/** De dónde sale una fila del alcance (D-544). */
export interface SupplierItemSource {
  origen: "manual" | "hook" | "presupuesto" | "interfaz";
  ref_id: string | null;
  parent_id: string | null;
  budget_id: string | null;
  cita: string;
  baseline_ref: string;
}

/** Requisito o interfaz del alcance de una hoja. `item_key` es `requisito:<id>` o `interfaz:<id>`. */
export interface SupplierScopeItem {
  item_key: string;
  item_tipo: "requisito" | "interfaz";
  item_id: string;
  texto: string;
  fuente: SupplierItemSource;
  fuente_texto: string;
  criterio_aceptacion: string;
  metodo: string | null;
  modos: string[] | null;
  contenido: Record<string, unknown>;
  item_sha256: string;
  /** Sólo en una interfaz. */
  direccion?: "entrada" | "salida";
  nodo_externo?: string;
}

/** Asignación de la que salen los requisitos derivados. */
export interface SupplierAllocationSource {
  origen: "indicada" | "guardada" | "calculada" | "ninguna";
  sha256: string | null;
}

/** `GET /{name}/{version}/supplier-specs/preview/{node_id}` (`supplier_specs.preview_leaf_scope`). */
export interface SupplierScopePreview {
  sistema: string;
  node_id: string;
  nodo: string;
  baseline_ref: string;
  baseline_version: string;
  baseline_sha256: string;
  asignacion: SupplierAllocationSource;
  items: SupplierScopeItem[];
  avisos: Finding[];
}

/** Lo que declara el proveedor de una fila (D-545). */
export interface SupplierDeclaration {
  estado: SupplierDeclarationState;
  comentario: string;
  referencia_documento: string;
  autor: LedgerAuthor;
  fecha: string | null;
  /** `null` mientras nadie ha registrado nada. */
  entrada_sha256: string | null;
}

/** Lo que dictamina una persona de la casa, con su evidencia (D-545). */
export interface SupplierInternalVerdict {
  estado: SupplierVerdictState;
  nota: string;
  evidencia: LifecycleEvidence | null;
  autor: LedgerAuthor;
  fecha: string | null;
  entrada_sha256: string | null;
  /** `false` si el fichero falta o no es el que se subió (la fila vuelve a contar como pendiente); `null` sin fichero. */
  evidencia_integra: boolean | null;
}

/**
 * Estado que cuenta para una fila. La interfaz se apoya en él y no sólo en `dictamen_interno`: una fila sin
 * cambios conserva la verificación de la revisión anterior (`heredada`) aunque su dictamen propio nazca pendiente.
 */
export interface SupplierEffectiveVerification {
  estado: SupplierVerdictState;
  /** Revisión en la que se dictaminó. */
  revision: number;
  heredada: boolean;
}

/** Fila de la matriz de cumplimiento de una revisión emitida. */
export interface SupplierMatrixRow extends SupplierScopeItem {
  cambio: "nuevo" | "modificado" | "sin_cambio";
  /** La fila cambió desde la revisión anterior y aún no se ha vuelto a dictaminar (D-546). */
  requiere_reverificacion: boolean;
  antes_sha256: string | null;
  campos_cambiados: string[];
  declaracion_proveedor: SupplierDeclaration;
  dictamen_interno: SupplierInternalVerdict;
  verificacion_previa: {
    revision: number;
    declaracion_proveedor: SupplierDeclaration;
    dictamen_interno: SupplierInternalVerdict;
  } | null;
  verificacion_vigente: SupplierEffectiveVerification;
}

/** Cambios de una revisión frente a la anterior, por `item_key` (D-546). */
export interface SupplierRevisionDiff {
  nuevos: string[];
  modificados: string[];
  retirados: string[];
  sin_cambio: string[];
}

/** Cuentas de una matriz; `pendientes_verificacion` incluye las parciales. */
export interface SupplierMatrixCounts {
  pendientes_verificacion: number;
  requieren_reverificacion: number;
  rechazados: number;
  todos_verificados: boolean;
}

/** Declaración o dictamen registrado (`supplier_specs._registrar`). */
export interface SupplierLedgerEntry extends SystemLedgerEntry {
  tipo: string;
  spec_id: string;
  revision: number;
  item_key: string;
  estado: string;
}

/** Revisión emitida, inmutable, con su matriz (`supplier_specs.revision_view`). Una superada no admite más actos. */
export interface SupplierRevisionView {
  sistema: string;
  spec_id: string;
  revision: number;
  ultima_revision: number;
  /** Es la última: la única que admite declaraciones y dictámenes. */
  vigente: boolean;
  prev_revision: number | null;
  proveedor: string;
  node_id: string;
  nodo: string;
  baseline_ref: string;
  baseline_version: string;
  baseline_sha256: string;
  asignacion: SupplierAllocationSource;
  descripcion: string;
  nota: string;
  autor: LedgerAuthor;
  fecha: string;
  avisos: Finding[];
  /** `item_key` que el ingeniero dejó fuera al emitirla. */
  excluidos: string[];
  diff_resumen: SupplierRevisionDiff;
  entrada_sha256: string;
  items: SupplierMatrixRow[];
  resumen: SupplierMatrixCounts & { filas: number };
  historial: {
    seq: number;
    tipo: string;
    item_key: string;
    estado: string;
    autor: LedgerAuthor;
    fecha: string;
    registrada_en: string;
    sha256: string;
  }[];
}

/** Fila sin cerrar; aquí los tres estados son texto, no objetos. */
export interface SupplierGap {
  item_key: string;
  cambio: SupplierMatrixRow["cambio"];
  requiere_reverificacion: boolean;
  criterio_aceptacion: string;
  declaracion_proveedor: SupplierDeclarationState;
  dictamen_interno: SupplierVerdictState;
  verificacion_vigente: SupplierVerdictState;
}

/** Especificación emitida, juzgada por su última revisión. */
export interface SupplierSpecSummary {
  spec_id: string;
  revision: number;
  proveedor: string;
  node_id: string;
  nodo: string;
  baseline_ref: string;
  baseline_version: string;
  baseline_sha256: string;
  autor: LedgerAuthor;
  fecha: string;
  avisos: Finding[];
  diff_resumen: SupplierRevisionDiff;
  resumen: SupplierMatrixCounts & { filas: number };
  brechas: SupplierGap[];
  revisiones: { revision: number; baseline_ref: string; autor: LedgerAuthor; fecha: string }[];
}

/** `GET /{name}/supplier-specs` (`supplier_specs.supplier_specs_view`). Los filtros acotan también el resumen. */
export interface SupplierSpecsViewResponse {
  sistema: string;
  especificaciones: SupplierSpecSummary[];
  resumen: SupplierMatrixCounts & { total_especificaciones: number };
}

// Bloques de revisión de la tarjeta de QUO (D-551).

/**
 * `payload.ciclo_vida` y `payload.acuerdos` de `system_propose_draft` (`agent_tools._bloque_26`, 26-08). Sólo
 * vienen si cambian sus secciones y el sistema tiene alguna versión publicada.
 */
export interface HitlLifecycleBlock {
  /** La publicada, aunque la propuesta parta de un borrador o de una orden. */
  baseline: { ref: string; version: string; sha256: string };
  /**
   * `seccion` es `lifecycle.etapas`, `lifecycle.gates`, `as_built`, `as_built.componentes`,
   * `as_built.desviaciones` o el nombre de la lista. `accion`: `anadido`, `modificado`, `eliminado`,
   * `reordenado` (sin `id`) o, en la última fila de una lista con más de 200 cambios, `recortado`.
   */
  cambios: { seccion: string; id: string; accion: string; resumen: string; [key: string]: unknown }[];
  /**
   * `verificada` lo comprueba el servidor contra registros reales; `detalle` dice cuál la respalda o por qué
   * ninguno. `tipo: "sin_comprobar"` es la última fila de una lista con más de 200 citas.
   */
  evidencia_referenciada: { ref: string; tipo?: string; verificada: boolean; detalle?: string; [key: string]: unknown }[];
}
