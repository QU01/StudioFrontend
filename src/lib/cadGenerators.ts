// Cliente de generadores de geometría CadQuery (Fase 09; D-39/D-146/D-149/D-154/D-155/D-157/D-160).
//
// ÚNICO cliente API de la fase — eleva el patrón de `geometry.ts`:
//   - todas las llamadas vía fetchWithAuth (Bearer + refresh 401).
//   - lecturas tolerantes (sin token/errores → [] / null) para listas, estados y polling.
//   - NUNCA redefine el schema del backend: los tipos son espejo de los contratos de
//     `routers/cad_generators.py` (09-06/09-08) y `routers/designers.py` (09-09). El catálogo de
//     operaciones se lee de `GET /cad-generators/schema` (D-39): el frontend no lo duplica.
//   - el gate D-98 vive server-side (409 estructurado); el cliente sólo lo REFLEJA como
//     `gateErrors` sin reintento (D-155/D-103). El 503 de CadQuery ausente llega como
//     `unavailable` con la causa y el remedio LITERALES del backend (D-100/CAD-21).
//   - `previewCadDraft`/`selectInDraft`/`translateSelection` aceptan `AbortSignal` (molde:
//     `executePipeline` en `api.ts`) para cancelar la petición anterior cuando el árbol cambia.
//   - Las expresiones de binding NUNCA se evalúan en el navegador: `resolveCadBindings`
//     delega al AST-walker del backend y devuelve sus errores tipados por fila (T-09-14).

import type { CadDraftMaterials, CadSolidInfo } from "@/lib/cadMaterials";
import { fetchWithAuth, getAccessToken } from "./auth";
import { API_BASE } from "./api";
import type { ValidationError } from "./designers";
import { artifactFilename, type RetentionReason } from "./geometry";
import type { CadFingerprint, CadRef, CadRefRow } from "./cadRefs";

const CAD_BASE = `${API_BASE}/api/cad-generators`;
const DESIGNERS_BASE = `${API_BASE}/api/designers`;

// ── Espejo del spec `.cqgen.json` (09-04, cqgen/1.0) ──────────────────────────

/** Parámetro promovido de un generador (espejo de `ParamSpec`). */
export interface CadParamSpec {
  nombre: string;
  /** Unidad libre: mm, deg, - (adimensional). */
  unidad: string;
  min?: number | null;
  max?: number | null;
  default: number;
  requerido?: boolean;
  /** Campo aditivo futuro (09-09: los enteros se infieren en `integer_params`). */
  integer?: boolean;
  descripcion?: string;
}

/** Binding `param ← theta.<nombre> | constante | expresión` (espejo de `ParamBinding`). */
export interface CadBinding {
  param: string;
  source: "theta" | "const" | "expr";
  theta_name?: string | null;
  value?: number | null;
  expr?: string | null;
  unit?: string | null;
}

/** Fuente del generador: árbol de operaciones (derivado) o script libre (D-146/D-147). */
export interface CadSourceSpec {
  kind: "optree" | "script";
  optree?: OpTree | null;
  script?: string;
  script_sha256?: string | null;
}

/** Un paso del árbol de operaciones (`optree/1.0`). Los campos por `op` los fija el schema. */
export interface CadStep {
  step_id: string;
  op: string;
  enabled?: boolean;
  /** Campos promovidos a parámetro: nombre del campo → nombre del parámetro. */
  promotions?: Record<string, string>;
  [field: string]: unknown;
}

export interface OpTreeBody {
  name: string;
  steps: CadStep[];
}

export interface OpTree {
  optree_schema_version: string;
  bodies: OpTreeBody[];
  result_body: string;
  param_meta?: Record<string, Partial<CadParamSpec>>;
}

/** Diff de árboles calculado en el BACKEND (`optree_diff.diff_optrees`, 09-19): el frontend
 *  sólo lo pinta (`OpTreeDiff`). `modified` lleva una entrada por campo; `counts.modified`
 *  cuenta pasos distintos (movidos incluidos). `step_id`/`body` nulos = cambio de documento
 *  (`result_body`, `param_meta.<nombre>.<campo>`). */
export interface CadOpTreeDiff {
  added: Array<{ step_id: string; body: string; op: string; index: number }>;
  removed: Array<{ step_id: string; body: string; op: string }>;
  modified: Array<{
    step_id: string | null;
    body: string | null;
    field: string;
    before: unknown;
    after: unknown;
    unit?: string;
  }>;
  moved: Array<{ step_id: string; body: string; from: number; to: number }>;
  counts: { added: number; removed: number; modified: number };
  n_changes: number;
}

/** Propuesta de QUO sobre el borrador abierto (`cad_drafts/<id>.proposal.json`, D-153). */
export interface CadProposal {
  proposal_id: string;
  draft_id: string;
  /** `rev` del borrador sobre la que se calculó el diff: aceptar exige esa misma `rev`. */
  base_rev: number;
  optree: OpTree;
  diff: CadOpTreeDiff;
  note: string;
  source: string;
  status: "pending" | "accepted" | "rejected" | "superseded";
  created_at: string;
  resolved_at?: string | null;
  /** `rev` resultante cuando `status === "accepted"` (el editor converge con ella). */
  applied_rev?: number | null;
  /** CV-6: qué operaciones posteriores conservan su referencia (dato del backend; se valida al pintar). */
  ref_impact?: unknown;
  /** CV-6: bocetos vaciados porque QUO cambió los contornos sin sus entidades. */
  sketch_notes?: string[];
}

/** Entrada del índice del registry (GET /cad-generators/). */
export interface CadGeneratorSummary {
  name: string;
  version: string;
  sha256: string;
  path?: string;
  created_at?: string;
  description?: string;
  params_count?: number;
  outputs?: string[];
  source_kind?: "optree" | "script";
  cqgen_schema_version?: string;
}

/** Spec completo de un generador publicado (espejo de `CadGeneratorSpecV1`). */
export interface CadGeneratorSpec {
  cqgen_schema_version?: string;
  name: string;
  version: string;
  description?: string;
  params: CadParamSpec[];
  source: CadSourceSpec;
  outputs: string[];
  suggested_bindings?: CadBinding[];
  origin?: Record<string, unknown>;
  created_at?: string;
}

/** Respuesta de GET /cad-generators/{name}/{version}. */
export interface CadGeneratorDetail {
  name: string;
  version: string;
  ref: string;
  spec: CadGeneratorSpec;
  sha256: string;
}

/** Entrada del catálogo de operaciones (`x-cad-catalog`, D-39). */
export interface CadCatalogEntry {
  op: string;
  category: string;
  label_key?: string;
  category_key?: string;
  [extra: string]: unknown;
}

/** GET /cad-generators/schema. */
export interface CadSchemaResponse {
  optree_schema: Record<string, unknown>;
  optree_schema_version: string;
  cqgen_schema: Record<string, unknown>;
  cqgen_schema_version: string;
  catalog: CadCatalogEntry[];
}

// ── Borradores (09-06, D-149 disco=verdad) ─────────────────────────────────────

export interface CadDraft {
  draft_id: string;
  name: string;
  mode: "optree" | "script";
  optree?: OpTree | null;
  optree_frozen?: OpTree | null;
  script: string;
  script_sha256?: string | null;
  params: CadParamSpec[];
  origin: Record<string, unknown>;
  bindings: CadBinding[];
  /** Materiales por sólido (`{default, by_solid}`); ausente en borradores antiguos. */
  materials?: CadDraftMaterials | null;
  /** Nombres visibles por clave de sólido (renombrados desde el editor o por QUO). */
  solid_labels?: Record<string, string> | null;
  published_as?: string | null;
  suggested_version?: string | null;
  rev: number;
  created_at: string;
  updated_at: string;
}

export interface CadDraftSummary {
  draft_id: string;
  name: string;
  mode: "optree" | "script";
  n_steps: number;
  n_params: number;
  updated_at: string;
  created_at: string;
  origin: Record<string, unknown>;
  published_as?: string | null;
  suggested_version?: string | null;
  rev: number;
}

export interface CreateCadDraftBody {
  name?: string;
  optree?: OpTree | null;
  script?: string | null;
  origin?: Record<string, unknown> | null;
  params?: CadParamSpec[] | null;
  bindings?: CadBinding[] | null;
}

export type { CadDraftMaterials, CadSolidInfo } from "@/lib/cadMaterials";

// ── Preview / selección (09-08, CAD-17/CAD-19) ────────────────────────────────

export interface CadWorkplane {
  step_id: string;
  origin: [number, number, number];
  x_dir: [number, number, number];
  normal: [number, number, number];
}

/**
 * Estado GEOMÉTRICO de un paso según el worker (`_StepRecorder`, 09-08/09-25): `sketch` = aún
 * no hay sólido (workplane/boceto), `invalid` = OCCT `isValid` falso, `empty` = volumen 0 tras
 * el paso, `noop` = mismo volumen y caras que el paso anterior, `ok` = sólido sano. Es
 * independiente del estado de REGENERACIÓN del árbol (`StepState` del `OpTreePanel`).
 */
export type CadStepStatus = "ok" | "sketch" | "empty" | "noop" | "invalid";

export interface CadPreviewStep {
  step_id: string;
  status?: CadStepStatus | string;
  error?: CadRunError | null;
  [extra: string]: unknown;
}

/**
 * Desviación estructurada del worker (`checks.diff_deviations`): `causa` ∈ `solido_invalido` |
 * `solido_vacio` | `operacion_sin_efecto` (+ tolerancias); `detalle` es el texto español del
 * worker (respaldo cuando el editor no conoce la causa, D-162).
 */
export interface CadDeviation {
  step_id?: string;
  causa?: string;
  detalle?: string;
  [extra: string]: unknown;
}

export interface CadPreviewResult {
  status: "ok" | "retained" | "error" | string;
  draft_id?: string;
  nonce: string;
  stl_name: string | null;
  mesh_index_name: string | null;
  steps: CadPreviewStep[];
  workplanes?: CadWorkplane[];
  /** Ejes y puntos de referencia evaluados (`cad.datums`; se leen con `cadTransform.parseDatums`). */
  datums?: unknown;
  failed_step?: string | null;
  deviations: CadDeviation[];
  error?: CadRunError | null;
  duration_s: number;
  latency_hint_s: number;
  mode: string;
  tolerances: { linear_mm: number; angular_rad: number };
  preview?: unknown;
  params?: Record<string, number>;
  /** Inventario de sólidos del resultado (volumen, c.d.m., inercia con densidad 1, caja). */
  solids?: CadSolidInfo[];
  /** CV-2 (optree/1.1): estado del retroceso pedido con `preview_until`. */
  until?: { step_id: string; status: "ok" | "not_reached" | string; solid_fallback: boolean } | null;
  /** CV-2: tramos de los pasos de script en el script derivado (líneas 1-based). */
  source_map?: Array<{ step_id: string; kind: string; mode: string; first_line: number; last_line: number; marks: Array<{ mark: string; line: number }> }>;
  /** CV-2: sólido objetivo resuelto por cada operación detrás de un script de varios sólidos. */
  solid_targets?: Array<{ step_id: string; status: string; ambigua?: boolean; n_solids?: number }>;
  /** CV-2: aciertos de la caché del resultado de cada paso de script. */
  block_cache?: Array<{ step_id: string; hit: boolean }>;
  /** CV-3: aristas con identidad y vértices de la malla (`mesh_edges.json`). */
  mesh_edges_name?: string | null;
  /** CV-3: estado de cada referencia resuelta en el worker. */
  refs?: CadRefRow[];
  /** Resumen geométrico del resultado (sólidos, caja, volumen). */
  summary?: { n_solids: number; bbox: { min: number[]; max: number[] }; volume_mm3: number } | null;
}

export interface CadSelectionResult {
  count: number;
  kind: "faces" | "edges" | string | null;
  selector?: string;
  /** Índices de cara en el orden de `faces().vals()` (= `face` del mesh_index). */
  faces: number[];
  /** Polilíneas `[[x,y,z], …]` de las aristas capturadas (espejo de `describe_selection`). */
  edges: number[][][];
  vertices?: number[][];
  error?: CadRunError | string | null;
  nonce: string;
  status?: string;
}

export interface PreviewCadDraftBody {
  draft_id: string;
  session_id: string;
  source: CadSourceSpec;
  params?: Record<string, number>;
  nonce?: string | null;
  /** CV-2: retroceso hasta `<step_id>` o `<step_id>:<marca>` (marca de un paso de script). */
  preview_until?: string | null;
}

export interface SelectInDraftBody extends PreviewCadDraftBody {
  step_id: string;
  selector: string;
}

/** Picking 3D (09-18, D-159 slice final): la cara clicada, como índice del `mesh_index.json`. */
export interface TranslateSelectionBody extends PreviewCadDraftBody {
  step_id: string;
  /** Índice de cara (`face` del mesh_index) del preview del MISMO estado (`source` + `step_id`). */
  face_index?: number;
  /** CV-3: tipo de entidad e índice (`edge`/`vertex` de `mesh_edges.json`, `face` del mesh_index). */
  kind?: "face" | "edge" | "vertex";
  index?: number;
}

/** Espejo de `translate_in_draft`: el selector textual verificado o `null` con el motivo. */
export interface CadTranslationResult {
  /** Selector textual que captura EXACTAMENTE la cara (`faces(">Z")`…); null si no hay traducción. */
  selector: string | null;
  /** `cara_inexistente` · `sin_traduccion_unica` · `sin_traduccion_textual` · `selector_invalido` · código del worker. */
  reason: string | null;
  nonce: string;
  step_id?: string;
  status?: string;
  /** CV-3: la referencia que entra al paso (regla fija del ADR §5 aplicada por el backend). */
  ref?: CadRef | null;
  ref_reason?: string | null;
  kind?: string;
  scope?: "shape" | "solid";
  /** CV-5: huella medida de la entidad (aunque la referencia sea un selector); la usa Medir. */
  fp?: CadFingerprint | null;
}

// ── Ejecución suelta (09-08) ──────────────────────────────────────────────────

export interface CadRunError {
  code?: string;
  stage?: string;
  message?: string;
  [extra: string]: unknown;
}

export interface CadArtifact {
  kind: string | null;
  path: string;
  sha256: string | null;
  size_bytes?: number | null;
}

/** `status.json` de una invocación CAD (suelta o ligada): running | ok | retained | error. */
export interface CadRunStatus {
  invocation_id: string;
  status: "running" | "ok" | "retained" | "error";
  backend?: string | { name: string; version?: string; contract_version?: string };
  origin?: Record<string, unknown>;
  generator_ref?: string | null;
  draft_id?: string | null;
  artifacts?: CadArtifact[];
  fidelity?: Record<string, unknown> | null;
  cad?: Record<string, unknown> | null;
  retained?: boolean;
  reason?: RetentionReason | null;
  degraded?: string[] | null;
  error?: CadRunError | null;
  duration_s?: number | null;
  started_at?: string;
  completed_at?: string;
}

export interface CadEstimate {
  seconds_min: number;
  seconds_max: number;
  basis: "historial" | "manifest";
  n_samples: number;
  median_s?: number;
  backend?: string;
  outputs?: string[];
}

export interface RunCadGeneratorBody {
  params?: Record<string, number>;
  outputs?: string[];
  tolerance_mm?: number | null;
  origin?: Record<string, unknown> | null;
}

/** Cara elegida en el visor para el DXF: `face`, `center` y `area` del `mesh_index.json`
 *  del preview (el worker comprueba que el export ve la misma cara). */
export interface CadDxfFace {
  face: number;
  center?: number[];
  area?: number;
}

export interface ExportCadDraftBody {
  outputs?: string[];
  tolerance_mm?: number | null;
  params?: Record<string, number> | null;
  /** Caras planas a dibujar en el DXF; sin ellas, el DXF es la sección del workplane. */
  dxf_faces?: CadDxfFace[] | null;
}

// ── Campaña → CAD (09-09, D-154/D-155/D-157) ──────────────────────────────────

export interface CadCandidate {
  candidate_id: string;
  index?: number;
  theta: Record<string, number>;
  feasible?: boolean | null;
  fidelity?: string | null;
  confidence?: number | null;
}

export interface CadCandidatesResponse {
  run_id?: string;
  domain_model_ref?: string;
  /** null si la corrida no tiene recomendado (`no_se`). */
  recommended: CadCandidate | null;
  pareto: CadCandidate[];
  theta_units: Record<string, string>;
  bundle_sha256?: string | null;
}

/** `suggestion` de POST …/cad/bindings (espejo de `Suggestion.to_dict`). */
export interface CadBindingSuggestion {
  bindings: CadBinding[];
  /** param → true si el binding vino de la sugerencia (nombre/unidad o guardado). */
  suggested: Record<string, boolean>;
  unresolved: string[];
  conflicts: Array<{ param?: string; reason?: string; [extra: string]: unknown }>;
  notes: Record<string, string>;
}

/** Desviación por binding (espejo de `Resolved.deviations[i]`, causa estructurada). */
export interface CadBindingDeviation {
  param: string;
  /** conversion_unidad · redondeo_entero · fuera_de_rango */
  causa?: string;
  /** Texto del backend (`cm → mm`, `12.4 → 12`, `x ∉ [lo, hi]`). */
  detalle?: string;
  verified_value?: number;
  printable_value?: number;
  value?: number;
  min?: number | null;
  max?: number | null;
  clamped?: boolean;
  [extra: string]: unknown;
}

export interface CadBindingUnresolved {
  param: string;
  reason?: string;
  error?: ValidationError;
}

/** Espejo de `Resolved.to_dict` (valores, desviaciones, sin origen, `ok`). */
export interface CadBindingResolution {
  values: Record<string, number>;
  deviations: CadBindingDeviation[];
  unresolved: CadBindingUnresolved[];
  bindings_applied: CadBinding[];
  ok: boolean;
  /** `compatible` del envoltorio del backend (todos los requeridos resueltos). */
  compatible: boolean;
}

/** Respuesta de POST …/cad/bindings (sugerencia + resolución de la sugerencia). */
export interface CadBindingSuggestionResponse {
  run_id: string;
  generator_ref: string;
  candidate_id: string;
  bundle_sha256?: string | null;
  theta: Record<string, number>;
  theta_units: Record<string, string>;
  params: CadParamSpec[];
  integer_params: string[];
  suggestion: CadBindingSuggestion;
  candidate_fidelity?: string | null;
  candidate_feasible?: boolean | null;
  candidate_confidence?: number | null;
  candidate_source?: string | null;
  resolution: CadBindingResolution;
  fidelity_deviations: Array<Record<string, unknown>>;
}

export interface CadBindingsBody {
  generator_ref: string;
  candidate_id?: string;
  bindings?: CadBinding[];
}

export interface CadFromRunBody {
  generator_ref: string;
  candidate_id?: string;
  bindings?: CadBinding[];
  outputs?: string[];
  tolerance_mm?: number | null;
}

/**
 * Resultado discriminado de POST …/cad (CAD ligado):
 *   - 202 → { ok, invocation_id, candidate_id }
 *   - 409 → { gateErrors } (gate D-98 server-side, sin rastro; NUNCA se reintenta)
 *   - 503 → { unavailable } (CadQuery ausente: causa + remedio literales del backend)
 *   - 422 → { errors } (candidato / generador / outputs)
 *   - otro → { error }
 */
export type CadFromRunOutcome =
  | { ok: true; invocation_id: string; candidate_id: string }
  | { gateErrors: ValidationError[] }
  | { unavailable: { reason: string; remedy: string | null } }
  | { errors: ValidationError[] }
  | { error: string };

export interface CadExploreBody {
  generator_ref: string;
  family: string;
  index: number;
  bindings?: CadBinding[];
  outputs?: string[];
  tolerance_mm?: number | null;
}

export type CadExploreOutcome =
  | { ok: true; invocation_id: string; node_id: string }
  | { unavailable: { reason: string; remedy: string | null } }
  | { errors: ValidationError[] }
  | { error: string };

/** Resumen por nodo de GET …/cad/explore (`list_exploratory`). */
export interface ExploratoryNode {
  node_id: string;
  family: string | null;
  index: number | null;
  theta_sha256?: string | null;
  generator_ref: string | null;
  invocation_id?: string | null;
  status: "running" | "ok" | "retained" | "error" | string;
  created_at: string | null;
  artifacts: CadArtifact[];
  error?: CadRunError | null;
}

/** Resultado de una escritura con `expected_rev` (409 ⇒ conflicto de otra pestaña). */
export type CadDraftWriteOutcome<T> =
  | { ok: true; value: T }
  | { conflict: true; errors: ValidationError[] }
  | { errors: ValidationError[] }
  | { error: string };

// ── Helpers de errores ────────────────────────────────────────────────────────

interface DetailBody {
  detail?: unknown;
}

/** Extrae `{campo, regla, mensaje}[]` de un 409/422 estructurado (o un único detail-objeto). */
function structuredErrors(body: DetailBody | null | undefined): ValidationError[] {
  const detail = body?.detail;
  if (detail && typeof detail === "object") {
    const errs = (detail as { errors?: unknown }).errors;
    if (Array.isArray(errs)) {
      return errs.filter(
        (e): e is ValidationError => e != null && typeof e === "object" && "mensaje" in e,
      );
    }
    if ("mensaje" in (detail as object)) return [detail as ValidationError];
  }
  return [];
}

function detailMessage(body: DetailBody | null | undefined, fallback: string): string {
  const detail = body?.detail;
  if (typeof detail === "string" && detail) return detail;
  const errs = structuredErrors(body);
  if (errs.length > 0) return errs.map((e) => e.mensaje).join(" · ");
  return fallback;
}

async function readJson<T = DetailBody>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** 503 `{campo: "backend", regla: "cadquery_no_disponible", mensaje, remedy}` → causa + remedio. */
function unavailableFrom(body: DetailBody | null): { reason: string; remedy: string | null } {
  const detail = (body?.detail ?? {}) as { mensaje?: unknown; remedy?: unknown };
  return {
    reason:
      typeof detail.mensaje === "string" && detail.mensaje
        ? detail.mensaje
        : "CadQuery no está disponible en esta máquina",
    remedy: typeof detail.remedy === "string" && detail.remedy ? detail.remedy : null,
  };
}

const NETWORK_ERROR = "No se pudo contactar el backend. Verifica que esté activo.";

function jsonInit(method: string, body: unknown, signal?: AbortSignal): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  };
}

// ── Schema y registry (D-39, D-149) ───────────────────────────────────────────

/** JSON Schema del árbol + catálogo de operaciones (D-39). Tolerante → null. */
export async function getCadSchema(): Promise<CadSchemaResponse | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${CAD_BASE}/schema`);
    if (!res.ok) return null;
    return (await res.json()) as CadSchemaResponse;
  } catch {
    return null;
  }
}

/** Lectura de lista que DISTINGUE error de vacío (S1: «Notice err + Reintentar», 09-14). */
export interface CadListResult<T> {
  items: T[];
  /** null si la lectura fue bien (aunque la lista esté vacía). */
  error: string | null;
}

const NO_SESSION = "No hay sesión activa. Inicia sesión para leer el workspace.";

async function fetchList<T>(url: string, key: string, fallback: string): Promise<CadListResult<T>> {
  if (!getAccessToken()) return { items: [], error: NO_SESSION };
  let res: Response;
  try {
    res = await fetchWithAuth(url);
  } catch {
    return { items: [], error: NETWORK_ERROR };
  }
  const data = await readJson<Record<string, unknown>>(res);
  if (!res.ok) return { items: [], error: detailMessage(data, `${fallback} (HTTP ${res.status})`) };
  const list = data?.[key];
  return { items: Array.isArray(list) ? (list as T[]) : [], error: null };
}

/** Índice del registry inmutable con error explícito (S1). */
export function fetchCadGenerators(): Promise<CadListResult<CadGeneratorSummary>> {
  return fetchList<CadGeneratorSummary>(`${CAD_BASE}/`, "generators", "No se pudo leer el registry de generadores.");
}

/** Índice del registry inmutable. Tolerante → []. */
export async function listCadGenerators(): Promise<CadGeneratorSummary[]> {
  return (await fetchCadGenerators()).items;
}

/** Spec + sha256 de un generador publicado. null si no existe / integridad rota. */
export async function getCadGenerator(
  name: string,
  version: string,
): Promise<CadGeneratorDetail | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(
      `${CAD_BASE}/${encodeURIComponent(name)}/${encodeURIComponent(version)}`,
    );
    if (!res.ok) return null;
    return (await res.json()) as CadGeneratorDetail;
  } catch {
    return null;
  }
}

/** Versiones publicadas (más nueva primero) y `next_version` sugerida (MAJOR). */
export async function listCadVersions(
  name: string,
): Promise<{ name: string; versions: string[]; next_version: string } | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${CAD_BASE}/${encodeURIComponent(name)}/versions`);
    if (!res.ok) return null;
    return (await res.json()) as { name: string; versions: string[]; next_version: string };
  } catch {
    return null;
  }
}

export interface PublishCadGeneratorResult {
  status: "published" | "duplicate" | string;
  name: string;
  version: string;
  ref: string;
  sha256: string;
  path?: string | null;
}

/** POST /cad-generators/publish — 422 ⇒ {errors}; 409 (existe con otro contenido) ⇒ {conflict}. */
export async function publishCadGenerator(body: {
  name: string;
  version: string;
  spec: Partial<CadGeneratorSpec> & Record<string, unknown>;
}): Promise<CadDraftWriteOutcome<PublishCadGeneratorResult>> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${CAD_BASE}/publish`, jsonInit("POST", body));
  } catch {
    return { error: NETWORK_ERROR };
  }
  const data = await readJson(res);
  if (res.status === 409) {
    return {
      conflict: true,
      errors: structuredErrors(data).length
        ? structuredErrors(data)
        : [{ campo: "version", regla: "conflicto", mensaje: detailMessage(data, "ya existe") }],
    };
  }
  if (res.status === 422) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, "No se pudo publicar el generador.") };
  return { ok: true, value: data as unknown as PublishCadGeneratorResult };
}

export interface ValidateOptreeResult {
  ok: true;
  params: CadParamSpec[];
  script: string;
  script_sha256: string;
}

/** Valida y compila un árbol sin guardar (el editor valida en vivo). 422 ⇒ {errors}. */
export async function validateOptree(
  optree: OpTree,
): Promise<{ ok: true; value: ValidateOptreeResult } | { errors: ValidationError[] } | { error: string }> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${CAD_BASE}/validate-optree`, jsonInit("POST", { optree }));
  } catch {
    return { error: NETWORK_ERROR };
  }
  const data = await readJson(res);
  if (res.status === 422) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, "No se pudo validar el árbol.") };
  return { ok: true, value: data as unknown as ValidateOptreeResult };
}

// ── Borradores ────────────────────────────────────────────────────────────────

/** Resúmenes de borradores (más recientes primero) con error explícito (S1). */
export function fetchCadDrafts(): Promise<CadListResult<CadDraftSummary>> {
  return fetchList<CadDraftSummary>(`${CAD_BASE}/drafts`, "drafts", "No se pudieron leer los borradores.");
}

/** Resúmenes de borradores (más recientes primero). Tolerante → []. */
export async function listCadDrafts(): Promise<CadDraftSummary[]> {
  return (await fetchCadDrafts()).items;
}

/** Crea un borrador (201): del árbol por defecto, de un árbol dado o de un script libre. */
export async function createCadDraft(
  body: CreateCadDraftBody = {},
): Promise<{ ok: true; value: CadDraft } | { errors: ValidationError[] } | { error: string }> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${CAD_BASE}/drafts`, jsonInit("POST", body));
  } catch {
    return { error: NETWORK_ERROR };
  }
  const data = await readJson(res);
  if (res.status === 422) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, "No se pudo crear el borrador.") };
  return { ok: true, value: data as unknown as CadDraft };
}

/** Lee un borrador. null si no existe. */
export async function getCadDraft(draftId: string): Promise<CadDraft | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${CAD_BASE}/drafts/${encodeURIComponent(draftId)}`);
    if (!res.ok) return null;
    return (await res.json()) as CadDraft;
  } catch {
    return null;
  }
}

/** Autoguardado con `expected_rev`: 409 `conflicto_revision` ⇒ {conflict}. */
export async function saveCadDraft(
  draftId: string,
  patch: Partial<CadDraft> & Record<string, unknown>,
  expectedRev: number,
): Promise<CadDraftWriteOutcome<CadDraft>> {
  let res: Response;
  try {
    res = await fetchWithAuth(
      `${CAD_BASE}/drafts/${encodeURIComponent(draftId)}`,
      jsonInit("PUT", { patch, expected_rev: expectedRev }),
    );
  } catch {
    return { error: NETWORK_ERROR };
  }
  const data = await readJson(res);
  if (res.status === 409) return { conflict: true, errors: structuredErrors(data) };
  if (res.status === 422) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, "No se pudo guardar el borrador.") };
  return { ok: true, value: data as unknown as CadDraft };
}

/** Borra un borrador (204). false si falla. */
export async function deleteCadDraft(draftId: string): Promise<boolean> {
  try {
    const res = await fetchWithAuth(`${CAD_BASE}/drafts/${encodeURIComponent(draftId)}`, {
      method: "DELETE",
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * CV-2 (optree/1.1): borrador de script libre → árbol con un único paso `script` (idempotente: un
 * árbol vuelve tal cual). 422 ⇒ el script no cumple las reglas del paso y sigue en modo script.
 */
export async function migrateCadDraft(
  draftId: string,
  expectedRev?: number,
): Promise<CadDraftWriteOutcome<CadDraft>> {
  let res: Response;
  try {
    res = await fetchWithAuth(
      `${CAD_BASE}/drafts/${encodeURIComponent(draftId)}/migrate`,
      jsonInit("POST", expectedRev ? { expected_rev: expectedRev } : {}),
    );
  } catch {
    return { error: NETWORK_ERROR };
  }
  const data = await readJson(res);
  if (res.status === 409) return { conflict: true, errors: structuredErrors(data) };
  if (res.status === 422) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, "No se pudo abrir el script como árbol.") };
  return { ok: true, value: data as unknown as CadDraft };
}

/** Árbol → script libre. IRREVERSIBLE (D-147). 409 ⇒ {conflict}. */
export async function convertDraftToScript(
  draftId: string,
  expectedRev: number,
): Promise<CadDraftWriteOutcome<CadDraft>> {
  let res: Response;
  try {
    res = await fetchWithAuth(
      `${CAD_BASE}/drafts/${encodeURIComponent(draftId)}/convert-to-script`,
      jsonInit("POST", { expected_rev: expectedRev }),
    );
  } catch {
    return { error: NETWORK_ERROR };
  }
  const data = await readJson(res);
  if (res.status === 409) return { conflict: true, errors: structuredErrors(data) };
  if (res.status === 422) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, "No se pudo convertir el borrador.") };
  return { ok: true, value: data as unknown as CadDraft };
}

/** Publica el borrador como `name@version` (409 ⇒ {conflict}: «ya existe. Sube la versión»). */
export async function publishDraft(
  draftId: string,
  body: { name: string; version?: string | null; description?: string },
): Promise<CadDraftWriteOutcome<PublishCadGeneratorResult & Record<string, unknown>>> {
  let res: Response;
  try {
    res = await fetchWithAuth(
      `${CAD_BASE}/drafts/${encodeURIComponent(draftId)}/publish`,
      jsonInit("POST", body),
    );
  } catch {
    return { error: NETWORK_ERROR };
  }
  const data = await readJson(res);
  if (res.status === 409) {
    const errs = structuredErrors(data);
    return {
      conflict: true,
      errors: errs.length
        ? errs
        : [{ campo: "version", regla: "conflicto", mensaje: detailMessage(data, "ya existe") }],
    };
  }
  if (res.status === 422) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, "No se pudo publicar el borrador.") };
  return { ok: true, value: data as unknown as PublishCadGeneratorResult & Record<string, unknown> };
}

/** Abre un generador publicado como borrador NUEVO (201). */
export async function openGeneratorAsDraft(
  ref: string,
): Promise<{ ok: true; value: CadDraft } | { errors: ValidationError[] } | { error: string }> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${CAD_BASE}/drafts/from-generator`, jsonInit("POST", { ref }));
  } catch {
    return { error: NETWORK_ERROR };
  }
  const data = await readJson(res);
  if (res.status === 422) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, "No se pudo abrir el generador.") };
  return { ok: true, value: data as unknown as CadDraft };
}

// ── Propuestas de QUO sobre el borrador abierto (09-19, D-153, CAD-25) ────────

/** Última propuesta del borrador (cualquier estado) o `null` (204 / sin token / error). */
export async function getDraftProposal(draftId: string): Promise<CadProposal | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${CAD_BASE}/drafts/${encodeURIComponent(draftId)}/proposal`);
    if (res.status === 204 || !res.ok) return null;
    return (await res.json()) as CadProposal;
  } catch {
    return null;
  }
}

export type CadProposalOutcome<T> =
  | { ok: true; value: T }
  /** 409 `propuesta_obsoleta` (el borrador cambió desde que se calculó el diff). */
  | { stale: true; errors: ValidationError[] }
  /** 409 `propuesta_resuelta` (ya aceptada/rechazada, quizá desde el cockpit). */
  | { resolved: true; errors: ValidationError[] }
  | { errors: ValidationError[] }
  | { error: string };

function proposalOutcome<T>(res: Response, data: DetailBody | null, fallback: string): CadProposalOutcome<T> {
  if (res.status === 409) {
    const errs = structuredErrors(data);
    if (errs.some((e) => e.regla === "propuesta_obsoleta" || e.regla === "conflicto_revision")) return { stale: true, errors: errs };
    if (errs.some((e) => e.regla === "propuesta_resuelta")) return { resolved: true, errors: errs };
    return { errors: errs };
  }
  if (res.status === 422) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, fallback) };
  return { ok: true, value: data as unknown as T };
}

/** Aplica la propuesta al borrador EN DISCO (`rev + 1`). Única vía por la que un cambio de QUO cruza. */
export async function acceptProposal(
  draftId: string,
  proposalId: string,
  expectedRev: number,
): Promise<CadProposalOutcome<CadDraft>> {
  let res: Response;
  try {
    res = await fetchWithAuth(
      `${CAD_BASE}/drafts/${encodeURIComponent(draftId)}/proposal/${encodeURIComponent(proposalId)}/accept`,
      jsonInit("POST", { expected_rev: expectedRev }),
    );
  } catch {
    return { error: NETWORK_ERROR };
  }
  return proposalOutcome<CadDraft>(res, await readJson(res), "No se pudo aplicar la propuesta.");
}

/** Marca la propuesta `rejected`; el borrador queda intacto. */
export async function rejectProposal(draftId: string, proposalId: string): Promise<CadProposalOutcome<CadProposal>> {
  let res: Response;
  try {
    res = await fetchWithAuth(
      `${CAD_BASE}/drafts/${encodeURIComponent(draftId)}/proposal/${encodeURIComponent(proposalId)}/reject`,
      jsonInit("POST", {}),
    );
  } catch {
    return { error: NETWORK_ERROR };
  }
  return proposalOutcome<CadProposal>(res, await readJson(res), "No se pudo rechazar la propuesta.");
}

/** Preview del árbol PROPUESTO sin persistir (nonce `proposal-…`); 503 ⇒ unavailable. */
export async function previewProposal(
  draftId: string,
  proposalId: string,
  sessionId: string,
  signal?: AbortSignal,
): Promise<CadPreviewOutcome> {
  let res: Response;
  try {
    res = await fetchWithAuth(
      `${CAD_BASE}/drafts/${encodeURIComponent(draftId)}/proposal/${encodeURIComponent(proposalId)}/preview`,
      jsonInit("POST", { session_id: sessionId }, signal),
    );
  } catch (err) {
    if (signal?.aborted || (err instanceof DOMException && err.name === "AbortError")) {
      return { aborted: true };
    }
    return { error: NETWORK_ERROR };
  }
  const data = await readJson(res);
  if (res.status === 503) return { unavailable: unavailableFrom(data) };
  if (res.status === 422 || res.status === 409) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, "No se pudo regenerar el preview de la propuesta.") };
  return { ok: true, value: data as unknown as CadPreviewResult };
}

// ── Preview / selección con cancelación (CAD-17/CAD-19) ───────────────────────

export type CadPreviewOutcome =
  | { ok: true; value: CadPreviewResult }
  | { unavailable: { reason: string; remedy: string | null } }
  | { errors: ValidationError[] }
  | { aborted: true }
  | { error: string };

/**
 * Regenera el preview del borrador. 200 SIEMPRE con el dict (incluido `status: error` del
 * worker); 503 ⇒ unavailable; `signal` cancela la petición anterior al cambiar el árbol.
 */
export async function previewCadDraft(
  body: PreviewCadDraftBody,
  signal?: AbortSignal,
): Promise<CadPreviewOutcome> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${CAD_BASE}/preview`, jsonInit("POST", body, signal));
  } catch (err) {
    if (signal?.aborted || (err instanceof DOMException && err.name === "AbortError")) {
      return { aborted: true };
    }
    return { error: NETWORK_ERROR };
  }
  const data = await readJson(res);
  if (res.status === 503) return { unavailable: unavailableFrom(data) };
  if (res.status === 422) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, "No se pudo regenerar el preview.") };
  return { ok: true, value: data as unknown as CadPreviewResult };
}

export type CadSelectOutcome =
  | { ok: true; value: CadSelectionResult }
  | { unavailable: { reason: string; remedy: string | null } }
  | { errors: ValidationError[] }
  | { aborted: true }
  | { error: string };

/** Caras/aristas que captura un selector textual ANTES de aplicar (422 `sintaxis_selector`). */
export async function selectInDraft(
  body: SelectInDraftBody,
  signal?: AbortSignal,
): Promise<CadSelectOutcome> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${CAD_BASE}/select`, jsonInit("POST", body, signal));
  } catch (err) {
    if (signal?.aborted || (err instanceof DOMException && err.name === "AbortError")) {
      return { aborted: true };
    }
    return { error: NETWORK_ERROR };
  }
  const data = await readJson(res);
  if (res.status === 503) return { unavailable: unavailableFrom(data) };
  if (res.status === 422) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, "No se pudo evaluar el selector.") };
  return { ok: true, value: data as unknown as CadSelectionResult };
}

export type CadTranslateOutcome =
  | { ok: true; value: CadTranslationResult }
  | { unavailable: { reason: string; remedy: string | null } }
  | { errors: ValidationError[] }
  | { aborted: true }
  | { error: string };

/**
 * Picking 3D → selector textual (09-18, CAD-24, D-159 slice final). El índice de cara viaja
 * al backend y NUNCA vuelve: la respuesta es un selector verificado por igualdad exacta de
 * cara o `selector: null` + `reason` (el editor cae al selector textual). 422 `indice_cara`.
 */
export async function translateSelection(
  body: TranslateSelectionBody,
  signal?: AbortSignal,
): Promise<CadTranslateOutcome> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${CAD_BASE}/select/translate`, jsonInit("POST", body, signal));
  } catch (err) {
    if (signal?.aborted || (err instanceof DOMException && err.name === "AbortError")) {
      return { aborted: true };
    }
    return { error: NETWORK_ERROR };
  }
  const data = await readJson(res);
  if (res.status === 503) return { unavailable: unavailableFrom(data) };
  if (res.status === 422) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, "No se pudo traducir la selección.") };
  const value = data as unknown as CadTranslationResult;
  // Defensa en profundidad (T-09-15): sólo un selector textual entra en el árbol.
  const selector = typeof value?.selector === "string" && value.selector.trim() ? value.selector : null;
  return {
    ok: true,
    value: {
      ...value,
      selector,
      reason: selector ? null : (typeof value?.reason === "string" ? value.reason : "sin_traduccion_unica"),
    },
  };
}

/** CV-6 (criterio 3): resultado de «Convertir en operaciones» (no guarda nada). */
export interface CadScriptToOps {
  status: "ok";
  optree: OpTree;
  steps: string[];
  last_step: string;
  mapping: Record<string, string>;
  verification: { same: boolean; checks: Array<{ what: string; same: boolean; motivo: string | null }> };
}

export type CadScriptToOpsOutcome =
  | { ok: true; value: CadScriptToOps }
  | { unavailable: { reason: string; remedy: string | null } }
  | { errors: ValidationError[] }
  | { aborted: true }
  | { error: string };

/**
 * POST /drafts/{id}/script-steps/{step}/to-ops — reconoce el bloque por AST, construye el árbol
 * convertido y lo compara con el actual en el worker. 422 si no se reconoce o no da el mismo sólido.
 */
export async function scriptStepToOps(
  draftId: string,
  stepId: string,
  body: { session_id: string; optree: OpTree },
  signal?: AbortSignal,
): Promise<CadScriptToOpsOutcome> {
  let res: Response;
  try {
    res = await fetchWithAuth(
      `${CAD_BASE}/drafts/${encodeURIComponent(draftId)}/script-steps/${encodeURIComponent(stepId)}/to-ops`,
      jsonInit("POST", body, signal),
    );
  } catch (err) {
    if (signal?.aborted || (err instanceof DOMException && err.name === "AbortError")) return { aborted: true };
    return { error: NETWORK_ERROR };
  }
  const data = await readJson(res);
  if (res.status === 503) return { unavailable: unavailableFrom(data) };
  if (res.status === 422) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, "No se pudo convertir el script.") };
  return { ok: true, value: data as unknown as CadScriptToOps };
}

/** URL del STL / mesh_index del preview `<nonce>` (guard server-side, D-104). */
export function draftPreviewUrl(draftId: string, nonce: string, filename: string): string {
  return `${CAD_BASE}/drafts/${encodeURIComponent(draftId)}/preview/${encodeURIComponent(
    nonce,
  )}/${encodeURIComponent(filename)}`;
}

/** Cierra el worker persistente de la sesión del editor (204, idempotente). */
export async function closePreviewSession(sessionId: string): Promise<boolean> {
  try {
    const res = await fetchWithAuth(
      `${CAD_BASE}/preview-sessions/${encodeURIComponent(sessionId)}`,
      { method: "DELETE" },
    );
    return res.ok;
  } catch {
    return false;
  }
}

// ── Ejecución suelta (S1/S2: generador publicado o borrador) ──────────────────

export type CadRunOutcome =
  | { ok: true; invocation_id: string }
  | { unavailable: { reason: string; remedy: string | null } }
  | { errors: ValidationError[] }
  | { error: string };

async function launchOutcome(res: Response, fallback: string): Promise<CadRunOutcome> {
  const data = await readJson(res);
  if (res.status === 503) return { unavailable: unavailableFrom(data) };
  if (res.status === 422) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, fallback) };
  const inv = (data as { invocation_id?: unknown } | null)?.invocation_id;
  if (typeof inv !== "string" || !inv) return { error: "El backend no devolvió un invocation_id." };
  return { ok: true, invocation_id: inv };
}

/** Ejecuta un generador publicado (artefactos sueltos, sin procedencia de campaña). 202. */
export async function runCadGenerator(
  name: string,
  version: string,
  body: RunCadGeneratorBody = {},
): Promise<CadRunOutcome> {
  let res: Response;
  try {
    res = await fetchWithAuth(
      `${CAD_BASE}/${encodeURIComponent(name)}/${encodeURIComponent(version)}/run`,
      jsonInit("POST", body),
    );
  } catch {
    return { error: NETWORK_ERROR };
  }
  return launchOutcome(res, "No se pudo ejecutar el generador.");
}

/** Exporta un borrador (árbol o script libre por el MISMO sandbox, CAD-20). 202. */
export async function exportCadDraft(
  draftId: string,
  body: ExportCadDraftBody = {},
): Promise<CadRunOutcome> {
  let res: Response;
  try {
    res = await fetchWithAuth(
      `${CAD_BASE}/drafts/${encodeURIComponent(draftId)}/export`,
      jsonInit("POST", body),
    );
  } catch {
    return { error: NETWORK_ERROR };
  }
  return launchOutcome(res, "No se pudo exportar el borrador.");
}

/** `status.json` de una invocación suelta. null si no existe. */
export async function getCadRun(invocationId: string): Promise<CadRunStatus | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${CAD_BASE}/runs/${encodeURIComponent(invocationId)}`);
    if (!res.ok) return null;
    return (await res.json()) as CadRunStatus;
  } catch {
    return null;
  }
}

/** Invocaciones sueltas (filtrables por `origin.kind`). Tolerante → []. */
export async function listCadRuns(originKind?: string): Promise<CadRunStatus[]> {
  if (!getAccessToken()) return [];
  try {
    const qs = originKind ? `?${new URLSearchParams({ origin: originKind }).toString()}` : "";
    const res = await fetchWithAuth(`${CAD_BASE}/runs${qs}`);
    if (!res.ok) return [];
    const body = (await res.json()) as { invocations?: CadRunStatus[] };
    return Array.isArray(body?.invocations) ? body.invocations : [];
  } catch {
    return [];
  }
}

/** URL de un artefacto de invocación suelta (guard T-05-02). `filename` = nombre base. */
export function cadRunArtifactUrl(invocationId: string, filename: string): string {
  const params = new URLSearchParams({ filename });
  return `${CAD_BASE}/runs/${encodeURIComponent(invocationId)}/artifact?${params.toString()}`;
}

/** Duración estimada ANTES de ejecutar (D-107). null si falla. */
export async function getCadEstimate(outputs: string[] = ["step", "stl"]): Promise<CadEstimate | null> {
  if (!getAccessToken()) return null;
  try {
    const params = new URLSearchParams({ outputs: outputs.join(",") });
    const res = await fetchWithAuth(`${CAD_BASE}/estimate?${params.toString()}`);
    if (!res.ok) return null;
    return (await res.json()) as CadEstimate;
  } catch {
    return null;
  }
}

// ── Campaña → CAD ligado / exploratorio (D-154, D-155, D-157) ────────────────

function runBase(runId: string): string {
  return `${DESIGNERS_BASE}/design-runs/${encodeURIComponent(runId)}`;
}

/** Candidatos con id estable (`recommended` | `pf-NNN`) y θ nombrado. null si el run no existe. */
export async function getCadCandidates(runId: string): Promise<CadCandidatesResponse | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${runBase(runId)}/cad/candidates`);
    if (!res.ok) return null;
    return (await res.json()) as CadCandidatesResponse;
  } catch {
    return null;
  }
}

export type CadBindingSuggestionOutcome =
  | { ok: true; value: CadBindingSuggestionResponse }
  | { errors: ValidationError[] }
  | { error: string };

/** Sugerencia `param ← theta.<nombre>` por nombre y unidad para el candidato (D-154). */
export async function suggestCadBindings(
  runId: string,
  body: CadBindingsBody,
): Promise<CadBindingSuggestionOutcome> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${runBase(runId)}/cad/bindings`, jsonInit("POST", body));
  } catch {
    return { error: NETWORK_ERROR };
  }
  const data = await readJson(res);
  if (res.status === 422) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, "No se pudieron sugerir los bindings.") };
  const raw = data as unknown as Record<string, unknown>;
  const resolved = (raw.resolved ?? {}) as Partial<CadBindingResolution>;
  const value: CadBindingSuggestionResponse = {
    ...(raw as unknown as CadBindingSuggestionResponse),
    resolution: normalizeResolution(resolved, raw.compatible),
  };
  return { ok: true, value };
}

function normalizeResolution(
  resolved: Partial<CadBindingResolution>,
  compatible: unknown,
): CadBindingResolution {
  return {
    values: resolved.values ?? {},
    deviations: Array.isArray(resolved.deviations) ? resolved.deviations : [],
    unresolved: Array.isArray(resolved.unresolved) ? resolved.unresolved : [],
    bindings_applied: Array.isArray(resolved.bindings_applied) ? resolved.bindings_applied : [],
    ok: Boolean(resolved.ok),
    compatible: typeof compatible === "boolean" ? compatible : Boolean(resolved.ok),
  };
}

export type CadBindingResolutionOutcome =
  | { ok: true; value: CadBindingResolution; theta: Record<string, number>; theta_units: Record<string, string> }
  | { errors: ValidationError[] }
  | { error: string };

/**
 * Resuelve los bindings confirmados contra el candidato (tabla en vivo). Las expresiones las
 * evalúa el AST-walker del backend — 422 `bindings[i].expr` ⇒ {errors} por fila (T-09-14).
 */
export async function resolveCadBindings(
  runId: string,
  body: CadBindingsBody,
): Promise<CadBindingResolutionOutcome> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${runBase(runId)}/cad/bindings/resolve`, jsonInit("POST", body));
  } catch {
    return { error: NETWORK_ERROR };
  }
  const data = await readJson(res);
  if (res.status === 422) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, "No se pudieron resolver los bindings.") };
  const raw = data as unknown as Record<string, unknown>;
  return {
    ok: true,
    value: normalizeResolution((raw.resolved ?? {}) as Partial<CadBindingResolution>, raw.compatible),
    theta: (raw.theta ?? {}) as Record<string, number>,
    theta_units: (raw.theta_units ?? {}) as Record<string, string>,
  };
}

/**
 * CAD LIGADO del candidato (POST …/cad, gate D-98 server-side). 202 → ok; 409 → gateErrors
 * (íntegros, sin reintento); 503 → unavailable; 422 → errors. El estado se sondea con
 * `getGeometryStatus` (geometry.ts) porque vive en `provenance/<run>/geometry/<invocation_id>/`.
 */
export async function generateCadFromRun(
  runId: string,
  body: CadFromRunBody,
): Promise<CadFromRunOutcome> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${runBase(runId)}/cad`, jsonInit("POST", body));
  } catch {
    return { error: NETWORK_ERROR };
  }
  const data = await readJson(res);
  if (res.status === 409) {
    const gateErrors = structuredErrors(data);
    if (gateErrors.length > 0) return { gateErrors };
    return {
      error: detailMessage(data, "La geometría requiere un candidato con veredicto aprobado."),
    };
  }
  if (res.status === 503) return { unavailable: unavailableFrom(data) };
  if (res.status === 422) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, "No se pudo iniciar la generación CAD.") };
  const out = data as { invocation_id?: unknown; candidate_id?: unknown } | null;
  if (typeof out?.invocation_id !== "string" || !out.invocation_id) {
    return { error: "El backend no devolvió un invocation_id." };
  }
  return {
    ok: true,
    invocation_id: out.invocation_id,
    candidate_id: typeof out.candidate_id === "string" ? out.candidate_id : body.candidate_id ?? "recommended",
  };
}

/** CAD EXPLORATORIO de un nodo del árbol (POST …/cad/explore, SIN gate D-98). 422 `candidato_sin_theta` ⇒ errors. */
export async function exploreCad(runId: string, body: CadExploreBody): Promise<CadExploreOutcome> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${runBase(runId)}/cad/explore`, jsonInit("POST", body));
  } catch {
    return { error: NETWORK_ERROR };
  }
  const data = await readJson(res);
  if (res.status === 503) return { unavailable: unavailableFrom(data) };
  if (res.status === 422) return { errors: structuredErrors(data) };
  if (!res.ok) return { error: detailMessage(data, "No se pudo iniciar la geometría exploratoria.") };
  const out = data as { invocation_id?: unknown; node_id?: unknown } | null;
  if (typeof out?.invocation_id !== "string" || typeof out?.node_id !== "string") {
    return { error: "El backend no devolvió invocation_id/node_id." };
  }
  return { ok: true, invocation_id: out.invocation_id, node_id: out.node_id };
}

/** Artefactos exploratorios del run, un resumen por nodo. Tolerante → []. */
export async function listExploratory(runId: string): Promise<ExploratoryNode[]> {
  if (!getAccessToken()) return [];
  try {
    const res = await fetchWithAuth(`${runBase(runId)}/cad/explore`);
    if (!res.ok) return [];
    const body = (await res.json()) as { nodes?: ExploratoryNode[] };
    return Array.isArray(body?.nodes) ? body.nodes : [];
  } catch {
    return [];
  }
}

/** `status.json` del nodo exploratorio (running|ok|retained|error). null si no existe. */
export async function getExploratoryStatus(
  runId: string,
  nodeId: string,
): Promise<CadRunStatus | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(
      `${runBase(runId)}/cad/explore/${encodeURIComponent(nodeId)}`,
    );
    if (!res.ok) return null;
    return (await res.json()) as CadRunStatus;
  } catch {
    return null;
  }
}

/** URL de un artefacto EXPLORATORIO (GET …/cad-artifact con guard verbatim T-05-02). */
export function exploreArtifactUrl(runId: string, nodeId: string, filename: string): string {
  const params = new URLSearchParams({ node_id: nodeId, filename });
  return `${runBase(runId)}/cad-artifact?${params.toString()}`;
}

// ── Artefactos autenticados (hotfix 09: Bearer en STL, mesh_index y descargas) ──
//
// Todas las rutas `/api/cad-generators/*` y `/api/designers/*` exigen `Authorization: Bearer`
// a nivel de `include_router` (`verify_token`): una URL suelta en `STLLoader.load(url)`,
// `fetch(url)` o `<a href>` viaja SIN cabecera y el backend responde 422
// (`{"loc":["header","authorization"]}`) en vez del fichero. Los constructores de URL de
// arriba siguen siendo la FUENTE; estos helpers son el único camino para consumirlas desde
// el navegador (molde: `fetchPhyArtifactBlobUrl` en `phyModels.ts` y `ArtifactLink` en
// `phy/stages/common.tsx`).

/**
 * Motivo por el que no se pudo descargar un artefacto (09-24, G1): `no_token` = sin sesión
 * en `localStorage`; `http_<status>` = el backend respondió pero no 2xx (401/403 sin
 * autorización, 404 preview no encontrado, 422 sin cabecera Bearer…); `network` = `fetch`
 * lanzó (backend inaccesible, CORS, abort).
 */
export type CadBlobFailure = "no_token" | "network" | `http_${number}`;

/**
 * Descarga autenticada de un artefacto y lo expone como `blob:` URL (visores), reportando el
 * MOTIVO del fallo. El visor (`CadViewer.loadMesh`) usa esta función para mostrarlo en su
 * `Notice` (09-24, G1: el `null` silencioso de `fetchCadBlobUrl` hacía indistinguibles un
 * 401, un 404 y la ausencia de token). El llamador DEBE `URL.revokeObjectURL` al terminar.
 */
export async function fetchCadBlob(
  url: string,
): Promise<{ ok: true; blobUrl: string } | { ok: false; reason: CadBlobFailure }> {
  if (!getAccessToken()) return { ok: false, reason: "no_token" };
  try {
    const res = await fetchWithAuth(url);
    if (!res.ok) return { ok: false, reason: `http_${res.status}` };
    // Sin `res.blob()`: con el disco del perfil casi lleno, Chromium la rechaza por encima de unos
    // 50 MB y el visor mostraba `network` con el backend sano (medido: STL de 104 MB, 2,4 GB libres).
    const type = res.headers.get("content-type") ?? "";
    const blob = new Blob([await res.arrayBuffer()], { type });
    return { ok: true, blobUrl: URL.createObjectURL(blob) };
  } catch {
    return { ok: false, reason: "network" };
  }
}

/**
 * Descarga autenticada de un artefacto y lo expone como `blob:` URL (visores). null sin
 * token o si el backend no responde 2xx. El llamador DEBE `URL.revokeObjectURL` al terminar.
 * Conserva su contrato `string | null` para `CadArtifactDownload` y `downloadCadArtifact`;
 * delega en `fetchCadBlob` (que además reporta el motivo).
 */
export async function fetchCadBlobUrl(url: string): Promise<string | null> {
  const r = await fetchCadBlob(url);
  return r.ok ? r.blobUrl : null;
}

/** GET autenticado de un JSON de artefacto (p. ej. `mesh_index.json`). null si falla. */
export async function fetchCadJsonWithAuth<T = unknown>(url: string): Promise<T | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(url);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/**
 * Descarga autenticada al disco: blob → `<a download>` → click → revoke (30 s, margen para
 * que el navegador consuma el blob). false sin token / !ok / red: el llamador muestra el
 * estado fallido y NUNCA navega a la URL cruda.
 */
export async function downloadCadArtifact(url: string, filename: string): Promise<boolean> {
  const blobUrl = await fetchCadBlobUrl(url);
  if (!blobUrl) return false;
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000);
  return true;
}

// ── Helpers de presentación ───────────────────────────────────────────────────

/** Nombre base de la ruta de un artefacto (para la URL con guard y la descarga). */
export const cadArtifactFilename = artifactFilename;

/** `name@version` ← (name, version). */
export function cadGeneratorRef(g: { name: string; version: string }): string {
  return `${g.name}@${g.version}`;
}

/** (name, version) ← `name@version`. null si la ref no tiene la forma esperada. */
export function parseCadGeneratorRef(ref: string): { name: string; version: string } | null {
  const at = ref.lastIndexOf("@");
  if (at <= 0 || at === ref.length - 1) return null;
  return { name: ref.slice(0, at), version: ref.slice(at + 1) };
}
