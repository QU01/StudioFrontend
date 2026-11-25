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
  [key: string]: unknown;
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
  | "decisions";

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

export interface CampaignRequest {
  allocation_sha256: string;
  valores_iniciales?: Record<string, number>;
  tolerancias?: Record<string, unknown>;
  tol_por_defecto?: unknown;
  tope_iteraciones?: number | null;
  tope_corridas?: number | null;
  relajacion?: number;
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

export interface Gate {
  gate: string;
  nombre: string;
  estado: GateEstado;
  causas: Cause[];
  avisos: unknown[];
  dispensas: { campo: string; [key: string]: unknown }[];
  hojas?: unknown;
  geometria?: unknown;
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
