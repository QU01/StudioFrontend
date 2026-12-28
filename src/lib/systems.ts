// Cliente de `/api/systems` para la vista Sistemas (fase 17, D-235, D-335).
//
// Mismo patrón que `lib/domainModels.ts` y `lib/designers.ts`:
//   - lecturas tolerantes: sin token o con un fallo devuelven `null` (o colección vacía);
//   - escrituras con uniones discriminadas: 200 → `{ok}`, 422 → `{validationErrors, warnings}`,
//     409 → `{conflict}`; cualquier otro estado lanza `SystemsApiError`;
//   - errores y avisos del servidor se devuelven por separado, tal cual (D-335).
//
// El esquema de la spec nunca se redefine aquí: se pide a `GET /schema` (D-39). Todo segmento de
// ruta pasa por `encodeURIComponent` (T-17-06); el backend además valida cada componente. Ningún
// cuerpo de dispensa, evidencia o aprobación lleva autor: sale del JWT (D-301, T-17-07).

import { DJANGO_API_BASE, fetchWithAuth, getAccessToken } from "./auth";
import { API_BASE } from "./api";
import type {
  AllocationRow,
  ApprovalEntry,
  ArchitectureViewResponse,
  ApprovalStatus,
  BehaviorViewResponse,
  CampaignMonitor,
  CampaignPlan,
  CampaignRequest,
  CampaignStatus,
  CatalogSystem,
  ChangeApproveRequest,
  ChangeDetail,
  ChangeElementRef,
  ChangeEvaluationEntry,
  ChangeFileRequest,
  ChangeLedgerEntry,
  ChangesListResponse,
  ContrastPreview,
  EcoDraftRecord,
  EcoRebaseProposal,
  EvidenceEntry,
  ExternalBlobInfo,
  ExternalSignatureConfirm,
  ExternalSignatureGroupPreview,
  ExternalSignaturesResponse,
  ExplorationDetail,
  ExplorationLaunchRequest,
  ExplorationPlan,
  ExplorationRequest,
  ExplorationStatus,
  Finding,
  HookIoResponse,
  ImpactPreflight,
  ImpactResponse,
  IterationSummary,
  LaunchRequest,
  LineageView,
  MeasuresView,
  Merge3Resolution,
  MigrateSpecResponse,
  MirrorVersion,
  MultipointCampaignBundle,
  MultipointCampaignPlan,
  MultipointCampaignRequest,
  MultipointCampaignStatus,
  MultipointLaunchRequest,
  MultipointLaunchResponse,
  N2Response,
  PublishGateCode,
  PublishSuccess,
  ReqifApplyRequest,
  ReqifApplyResult,
  ReqifProposal,
  ReviewEventRequest,
  ReviewEvidenceKind,
  ReviewsView,
  RiskEventEntry,
  RiskEventRequest,
  SysmlCoverage,
  SystemDraftRecord,
  SystemLedgerEntry,
  SystemSchemaResponse,
  SystemSpecJson,
  SystemValidationResponse,
  SystemVersionResponse,
  TraceViewResponse,
  TrackingView,
  ValidateResponse,
  ValidationEntry,
  VariantUpdateProposal,
  VariantView,
  Verdict,
  WaiverEntry,
  WorkPackagesView,
  WorkPackageState,
  // Fase 26
  AsBuiltComparisonResponse,
  AsBuiltDeviationEntry,
  AsBuiltDeviationState,
  AsBuiltMeasurementEntry,
  AsBuiltResolutionEntry,
  AsBuiltUnitEntry,
  AsBuiltViewResponse,
  DeliveryItemState,
  GateCriteriaResponse,
  GateCriterionConfirmation,
  GateCriterionRevocation,
  IncidentSeverity,
  IncidentState,
  LifecycleControlMeta,
  LifecycleEvidenceInput,
  OperationsViewResponse,
  SupplierDeclarationState,
  SupplierLedgerEntry,
  SupplierRevisionView,
  SupplierScopePreview,
  SupplierSpecsViewResponse,
  SupplierVerdictState,
} from "./systemsTypes";
import type { VerdictSummary } from "./systemsModel";

const BASE = `${API_BASE}/api/systems`;

/** `${BASE}/{name}/{version}` con los dos segmentos escapados. */
function versionUrl(name: string, version: string): string {
  return `${BASE}/${encodeURIComponent(name)}/${encodeURIComponent(version)}`;
}

function campaignUrl(name: string, version: string, cid: string): string {
  return `${versionUrl(name, version)}/campaigns/${encodeURIComponent(cid)}`;
}

// ── Errores ──────────────────────────────────────────────────────────────────

/** Fallo no previsto por la unión de la llamada (500, 404 donde no se espera, red...). */
export class SystemsApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail: unknown;

  constructor(status: number, code: string, message: string, detail: unknown = null) {
    super(message);
    this.name = "SystemsApiError";
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

interface DetailRead {
  errors: Finding[];
  warnings: Finding[];
  text: string | null;
  raw: unknown;
}

function asFindings(value: unknown): Finding[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (f): f is Finding =>
      typeof f === "object" && f !== null && typeof (f as Finding).regla === "string",
  );
}

/** Lee `detail` de una respuesta de error: objeto `{errors, warnings}` o cadena. */
async function readDetail(res: Response): Promise<DetailRead> {
  const body: unknown = await res.json().catch(() => null);
  const detail =
    body && typeof body === "object" && "detail" in body
      ? (body as { detail: unknown }).detail
      : body;
  if (typeof detail === "string") {
    return { errors: [], warnings: [], text: detail, raw: detail };
  }
  if (detail && typeof detail === "object" && !Array.isArray(detail)) {
    const d = detail as { errors?: unknown; warnings?: unknown };
    return { errors: asFindings(d.errors), warnings: asFindings(d.warnings), text: null, raw: detail };
  }
  return { errors: [], warnings: [], text: null, raw: detail };
}

/** Primer error como `Finding`; si el detalle era texto, uno sintético con `regla` `conflicto`. */
function firstFinding(d: DetailRead, status: number): Finding {
  if (d.errors.length > 0) return d.errors[0];
  return { campo: "", regla: status === 409 ? "conflicto" : `http_${status}`, mensaje: d.text ?? "" };
}

async function apiError(res: Response, fallback?: DetailRead): Promise<SystemsApiError> {
  const d = fallback ?? (await readDetail(res));
  const code = d.errors[0]?.regla ?? `http_${res.status}`;
  const message = d.errors[0]?.mensaje ?? d.text ?? `HTTP ${res.status}`;
  return new SystemsApiError(res.status, code, message, d.raw);
}

/** GET tolerante: `null` sin token, con un estado no 2xx o con un fallo de red. */
async function getJson<T>(url: string): Promise<T | null> {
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
 * Lectura discriminada para el monitor (WR-01): distingue lo que no va a cambiar reintentando
 * (`gone`: 404/422, la campaña no existe o es de otra baseline; `unreadable`: 409
 * `estado_ilegible`) de un fallo transitorio (`offline`: sin token, red, 5xx u otro estado).
 */
export type MonitorRead<T> =
  | { ok: true; data: T }
  | { gone: true; mensaje: string }
  | { unreadable: true; mensaje: string }
  | { offline: true };

async function readJson<T>(url: string): Promise<MonitorRead<T>> {
  if (!getAccessToken()) return { offline: true };
  let res: Response;
  try {
    res = await fetchWithAuth(url);
  } catch {
    return { offline: true };
  }
  if (res.ok) {
    try {
      return { ok: true, data: (await res.json()) as T };
    } catch {
      return { offline: true };
    }
  }
  if (res.status === 404 || res.status === 422 || res.status === 409) {
    const d = await readDetail(res);
    const mensaje = d.errors[0]?.mensaje ?? d.text ?? "";
    return res.status === 409 ? { unreadable: true, mensaje } : { gone: true, mensaje };
  }
  return { offline: true };
}

function postJson(url: string, body: unknown): Promise<Response> {
  return fetchWithAuth(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
}

// ── Lecturas de la baseline ──────────────────────────────────────────────────

/**
 * JSON Schema del SystemSpec. Jamás redefinirlo en el cliente (D-39). Sin `version`, el servidor da
 * el de la versión de publicación.
 */
export function getSystemSchema(version?: string): Promise<SystemSchemaResponse | null> {
  const qs = version ? `?version=${encodeURIComponent(version)}` : "";
  return getJson<SystemSchemaResponse>(`${BASE}/schema${qs}`);
}

/** Catálogo con aprobación y última campaña por versión (17-01). */
export async function getSystemsCatalog(includeRetired = false): Promise<CatalogSystem[] | null> {
  const qs = includeRetired ? "?include_retired=true" : "";
  const body = await getJson<{ systems?: CatalogSystem[] }>(`${BASE}/catalog${qs}`);
  if (!body) return null;
  return Array.isArray(body.systems) ? body.systems : [];
}

export function getSystemVersion(name: string, version: string): Promise<SystemVersionResponse | null> {
  return getJson<SystemVersionResponse>(versionUrl(name, version));
}

export function getSystemN2(name: string, version: string): Promise<N2Response | null> {
  return getJson<N2Response>(`${versionUrl(name, version)}/n2`);
}

/**
 * Arquitectura funcional, lógica y física con cadenas, cobertura de G2 y trazado (fase 21, SYS-48..
 * SYS-50). En 1.0 y 1.1 llega `arquitectura: null` con `mensaje`. `null` si no hay sesión o falla.
 */
export function getSystemArchitecture(name: string, version: string): Promise<ArchitectureViewResponse | null> {
  return getJson<ArchitectureViewResponse>(`${versionUrl(name, version)}/architecture`);
}

/**
 * Comportamiento por modos y estados (fase 23, SYS-56; `GET /behavior` de 23-01): modos con funciones y
 * requisitos efectivos, transiciones, tramos de escenario, riesgos por modo y resumen multipunto. En 1.0
 * y 1.1 llega `comportamiento: null` con `mensaje`. `null` si no hay sesión o falla (también el 409
 * `registro_alterado` del registro de riesgos).
 */
export function getSystemBehavior(name: string, version: string): Promise<BehaviorViewResponse | null> {
  return getJson<BehaviorViewResponse>(`${versionUrl(name, version)}/behavior`);
}

// ── Traza, impacto y contratos de hooks (fase 24, SYS-60, SYS-61, SYS-63) ─────────────────────
//
// Lecturas tolerantes como `getSystemBehavior`: el cuerpo tipado o `null` (sin sesión, red o un estado no
// 2xx, también 404 `elemento_inexistente` y 422 `elemento_ambiguo`). La vista comprueba la forma con los
// lectores `unreadable*` de `systemsModel.ts` antes de pintar nada (fallo cerrado, T-24-49). Ningún
// cuerpo lleva autor; ningún texto que devuelven es HTML.

/** Opciones de la búsqueda de un elemento: `section` sólo hace falta si el id está en varias secciones. */
export interface TraceQuery {
  elementId?: string;
  section?: string;
  auditoria?: boolean;
}

function traceQueryString(params: Record<string, string | boolean | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === "" || v === false) continue;
    qs.set(k, v === true ? "true" : v);
  }
  const s = qs.toString();
  return s ? `?${s}` : "";
}

/**
 * Vista de traza de una baseline (`GET /{name}/{version}/trace`, 24-04): nodos, relaciones tipadas, matriz,
 * cobertura, contratos de hooks y, con `elementId`, el hilo hasta la evidencia; `auditoria` añade los
 * hallazgos. En 1.0 y 1.1 llega `traza: null` con `mensaje`. Estados: 200; 404 baseline o
 * `elemento_inexistente`; 422 `path_component`, `elemento_invalido`, `seccion_invalida`, `elemento_ambiguo`
 * (todos dan `null`).
 */
export function getSystemTrace(name: string, version: string, query: TraceQuery = {}): Promise<TraceViewResponse | null> {
  const qs = traceQueryString({ element_id: query.elementId, section: query.section, auditoria: query.auditoria });
  return getJson<TraceViewResponse>(`${versionUrl(name, version)}/trace${qs}`);
}

/** POST tolerante: el cuerpo tipado o `null` (sin sesión, red o cualquier estado no 2xx). */
async function postJsonTolerant<T>(url: string, body: unknown): Promise<T | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await postJson(url, body);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/**
 * La misma vista de traza sobre un borrador (`POST /{name}/trace`, 24-04): `{spec, element_id, section,
 * auditoria}`; sin evidencia ni derivados. Estados: 200; 404 `elemento_inexistente`; 422 de forma, de tope,
 * `elemento_invalido`, `seccion_invalida` o `elemento_ambiguo` (todos dan `null`).
 */
export function postDraftTrace(name: string, spec: SystemSpecJson, query: TraceQuery = {}): Promise<TraceViewResponse | null> {
  return postJsonTolerant<TraceViewResponse>(`${BASE}/${encodeURIComponent(name)}/trace`, {
    spec,
    element_id: query.elementId ?? "",
    section: query.section ?? "",
    auditoria: query.auditoria === true,
  });
}

/**
 * Impacto de cambiar un elemento (`GET /{name}/{version}/impact`, 24-05): resultados directo / indirecto /
 * potencial con su camino e incertidumbre, `impacto_incompleto` y `truncado`. `section` admite también
 * `derivados` y las pseudosecciones `parametro`, `qoi`, `salida` y `hook`. Estados: 200; 404 baseline o
 * `elemento_inexistente`; 422 `elemento_requerido`, `elemento_invalido`, `seccion_invalida`,
 * `elemento_ambiguo` (todos dan `null`).
 */
export function getSystemImpact(
  name: string,
  version: string,
  elementId: string,
  section = "",
): Promise<ImpactResponse | null> {
  const qs = traceQueryString({ element_id: elementId, section });
  return getJson<ImpactResponse>(`${versionUrl(name, version)}/impact${qs}`);
}

/**
 * Impacto sobre un borrador (`POST /{name}/impact`, 24-05): `{spec, element_id, section}`, sin prevuelo ni
 * derivados. Estados: 200; 404 `elemento_inexistente`; 422 de forma, de tope, `elemento_requerido`,
 * `elemento_invalido`, `seccion_invalida` o `elemento_ambiguo` (todos dan `null`).
 */
export function postDraftImpact(
  name: string,
  spec: SystemSpecJson,
  elementId: string,
  section = "",
): Promise<ImpactResponse | null> {
  return postJsonTolerant<ImpactResponse>(`${BASE}/${encodeURIComponent(name)}/impact`, {
    spec,
    element_id: elementId,
    section,
  });
}

/**
 * Prevuelo de campaña (`GET /{name}/{version}/impact?campana=true` sin elemento, 24-05, D-489): qué evidencia
 * sigue vigente, qué hay que repetir y qué revisa una persona. Devuelve el bloque `preflight` o `null` (sin
 * sesión, fallo o una respuesta sin el bloque). Sólo informa: no decide ni bloquea el lanzamiento.
 */
export async function getCampaignPreflight(name: string, version: string): Promise<ImpactPreflight | null> {
  const body = await getJson<ImpactResponse>(`${versionUrl(name, version)}/impact?campana=true`);
  const preflight = body?.preflight;
  return preflight && typeof preflight === "object" ? preflight : null;
}

/**
 * Qué lee y escribe cada hook de la baseline (`GET /{name}/{version}/hook-io`, 24-02, D-487): estado del
 * contrato, lo que falta, los indeterminados con su `sentido` y la propuesta; `no_aplica` en 1.0/1.1.
 * Estados: 200; 404; 422 `path_component` (dan `null`).
 */
export function getHookIo(name: string, version: string): Promise<HookIoResponse | null> {
  return getJson<HookIoResponse>(`${versionUrl(name, version)}/hook-io`);
}

/**
 * Lo mismo sobre un borrador (`POST /{name}/hook-io`, 24-02): `{spec}`. Estados: 200; 422 de forma, de tope o
 * con un campo de más (dan `null`).
 */
export function postDraftHookIo(name: string, spec: SystemSpecJson): Promise<HookIoResponse | null> {
  return postJsonTolerant<HookIoResponse>(`${BASE}/${encodeURIComponent(name)}/hook-io`, { spec });
}

// ── Validación y publicación ─────────────────────────────────────────────────

/** Validación en seco con los pasos de la publicación (17-01). Lanza si no es 200. */
export async function validateSystemDraft(input: {
  name: string;
  version: string;
  spec: SystemSpecJson;
  base_version?: string | null;
}): Promise<ValidateResponse> {
  const body: Record<string, unknown> = { name: input.name, version: input.version, spec: input.spec };
  if (input.base_version) body.base_version = input.base_version;
  const res = await postJson(`${BASE}/validate`, body);
  if (!res.ok) throw await apiError(res);
  return (await res.json()) as ValidateResponse;
}

/**
 * Spec convertida a `targetVersion` sin inventar contenido ni escribir nada (D-394, D-411). El
 * servidor encadena 1.0 → 1.1 → 2.0; por defecto se pide 2.0, la versión de publicación. Lanza si no
 * es 200.
 */
export async function migrateSpec(spec: SystemSpecJson, targetVersion = "2.0"): Promise<MigrateSpecResponse> {
  const res = await postJson(`${BASE}/migrate`, { spec, target_version: targetVersion });
  if (!res.ok) throw await apiError(res);
  return (await res.json()) as MigrateSpecResponse;
}

/** Compatibilidad (fase 19): spec 1.0 convertida a 1.1. La autoría 2.0 usa `migrateSpec(spec, "2.0")`. */
export function migrateSpec10To11(spec: SystemSpecJson): Promise<MigrateSpecResponse> {
  return migrateSpec(spec, "1.1");
}

/** Reglas 409 de la puerta de orden de cambio que `publishSystem` devuelve con su propio `code`. */
const PUBLISH_GATE_409: ReadonlySet<string> = new Set<PublishGateCode>([
  "requiere_orden_de_cambio",
  "base_anterior_a_aprobacion",
  "contraste_obsoleto",
  "reevaluacion_requerida",
  "orden_de_otra_base",
]);

export type PublishSystemResult =
  | { ok: true; data: PublishSuccess }
  | { validationErrors: Finding[]; warnings: Finding[] }
  | {
      conflict: {
        code: "version_existente" | "conflicto" | "firma_externa_obsoleta" | PublishGateCode;
        detail: string;
        /** Regla del servidor tal cual (`null` si el detalle era texto). */
        regla: string | null;
      };
    };

/**
 * Publica `name@version` inmutable. 409 por versión existente o por corrupción del registro.
 *
 * `options.externalSignatures` firma los grupos externos nuevos o cambiados (D-451) y viaja como
 * `external_signatures`, sin autor (sale del JWT). Las dos respuestas de firma del Plan 22-04 no se
 * pierden: 409 `firma_externa_obsoleta` (un grupo cambió tras confirmarlo) es
 * `conflict.code === "firma_externa_obsoleta"`, y 422 `firma_externa_incompleta` llega como `Finding`
 * dentro de `validationErrors`.
 *
 * `options.changeOrderId` publica bajo una orden de cambio contrastada (fase 25, D-498, D-499) y viaja como
 * `change_order_id`. Las reglas 409 de la puerta (P4b: `requiere_orden_de_cambio`,
 * `base_anterior_a_aprobacion`, `contraste_obsoleto`, `reevaluacion_requerida`, `orden_de_otra_base`) llegan
 * como `conflict.code` con esa regla; las 422 (`revision_sin_base`, `variante_origen_inexistente`), dentro de
 * `validationErrors`.
 */
export async function publishSystem(
  input: {
    name: string;
    version: string;
    spec: SystemSpecJson;
  },
  options: {
    externalSignatures?: ExternalSignatureConfirm[];
    baseVersion?: string | null;
    changeOrderId?: string | null;
  } = {},
): Promise<PublishSystemResult> {
  const body: Record<string, unknown> = {
    name: input.name,
    version: input.version,
    spec: input.spec,
  };
  if (options.externalSignatures && options.externalSignatures.length > 0) {
    // Sólo los campos del contrato: nunca un `autor` colado en la confirmación (T-22-06).
    body.external_signatures = options.externalSignatures.map((c) => ({
      group_id: c.group_id,
      node_id: c.node_id,
      grupo_sha256: c.grupo_sha256,
      evidencia_sha256: c.evidencia_sha256,
      ...(c.nota ? { nota: c.nota } : {}),
    }));
  }
  if (options.baseVersion !== undefined && options.baseVersion !== null) {
    body.base_version = options.baseVersion;
  }
  if (options.changeOrderId) {
    body.change_order_id = options.changeOrderId;
  }
  const res = await postJson(`${BASE}/publish`, body);
  if (res.status === 422) {
    const d = await readDetail(res);
    return { validationErrors: d.errors, warnings: d.warnings };
  }
  if (res.status === 409) {
    const d = await readDetail(res);
    const regla = d.errors[0]?.regla ?? null;
    if (regla === "firma_externa_obsoleta") {
      return { conflict: { code: "firma_externa_obsoleta", detail: d.errors[0].mensaje, regla } };
    }
    if (regla !== null && PUBLISH_GATE_409.has(regla)) {
      return { conflict: { code: regla as PublishGateCode, detail: d.errors[0].mensaje, regla } };
    }
    const detail = d.text ?? d.errors[0]?.mensaje ?? "";
    const code = detail.includes("ya está publicado") ? "version_existente" : "conflicto";
    return { conflict: { code, detail, regla } };
  }
  if (!res.ok) throw await apiError(res);
  return { ok: true, data: (await res.json()) as PublishSuccess };
}

// ── Espejo Django (D-235, D-334) ─────────────────────────────────────────────

interface MirrorSystemRow {
  id: number;
  name: string;
  description?: string;
  versions?: {
    system: number;
    version: string;
    sha256: string;
    sys_schema_version?: string | null;
    spec_path?: string | null;
    metadata?: Record<string, unknown> | null;
  }[];
}

async function listMirrorSystems(): Promise<MirrorSystemRow[]> {
  const res = await fetchWithAuth(`${DJANGO_API_BASE}/systems/`);
  if (!res.ok) return [];
  const body: unknown = await res.json();
  if (Array.isArray(body)) return body as MirrorSystemRow[];
  const results = (body as { results?: unknown } | null)?.results;
  return Array.isArray(results) ? (results as MirrorSystemRow[]) : [];
}

/**
 * Tras un 200 de publicación, refleja la versión en el índice Django por usuario.
 *
 * Best-effort: el registro en disco es la fuente de verdad (D-235), así que nunca lanza y un
 * fallo aquí jamás revierte la publicación. El espejo sólo aporta lo que el disco no sabe: la
 * versión de origen del borrador y el número de cambios (D-334). La aprobación no se refleja en
 * el espejo: se lee siempre del registro de disco.
 */
export async function mirrorSystemAfterPublish(
  result: PublishSuccess,
  meta: { origen: { version: string; sha256: string } | null; cambios: number | null },
): Promise<void> {
  try {
    if (!getAccessToken()) return;
    const existing = await listMirrorSystems();
    let system = existing.find((s) => s.name === result.name);
    if (!system) {
      const createRes = await fetchWithAuth(`${DJANGO_API_BASE}/systems/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: result.name, description: "" }),
      });
      if (!createRes.ok) return;
      system = (await createRes.json()) as MirrorSystemRow;
    }
    if (!system?.id) return;
    await fetchWithAuth(`${DJANGO_API_BASE}/system-versions/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system: system.id,
        version: result.version,
        sha256: result.sha256,
        sys_schema_version: result.spec?.sys_schema_version ?? "1.0",
        spec_path: result.path ?? "",
        metadata: { origen: meta.origen, cambios: meta.cambios, nombre: result.spec?.nombre ?? null },
      }),
    });
  } catch {
    // best-effort: el disco es la verdad (D-235).
  }
}

/** Filas del espejo por `"name@version"` (sólo para `origen` y `cambios`). Tolerante: vacío. */
export async function getSystemMirror(): Promise<Map<string, MirrorVersion>> {
  const out = new Map<string, MirrorVersion>();
  if (!getAccessToken()) return out;
  try {
    for (const s of await listMirrorSystems()) {
      for (const v of s.versions ?? []) {
        out.set(`${s.name}@${v.version}`, {
          system: s.id,
          name: s.name,
          version: v.version,
          sha256: v.sha256,
          sys_schema_version: v.sys_schema_version ?? null,
          spec_path: v.spec_path ?? null,
          metadata: (v.metadata ?? {}) as MirrorVersion["metadata"],
        });
      }
    }
  } catch {
    // tolerante
  }
  return out;
}

// ── Campañas ─────────────────────────────────────────────────────────────────

/** Campañas de la baseline, más reciente primero. Tolerante: `null`. */
export async function listCampaigns(name: string, version: string): Promise<CampaignStatus[] | null> {
  const body = await getJson<{ campaigns?: CampaignStatus[] }>(`${versionUrl(name, version)}/campaigns`);
  if (!body) return null;
  return Array.isArray(body.campaigns) ? body.campaigns : [];
}

function monitorUrl(name: string, version: string, cid: string, opts: { desde?: number; limite?: number }): string {
  const params = new URLSearchParams();
  if (opts.desde !== undefined) params.set("desde", String(opts.desde));
  if (opts.limite !== undefined) params.set("limite", String(opts.limite));
  const qs = params.toString();
  return `${campaignUrl(name, version, cid)}${qs ? `?${qs}` : ""}`;
}

/** Estado con la ventana de iteraciones y la iteración viva (17-03), discriminando el fallo (WR-01). */
export function readCampaignMonitor(
  name: string,
  version: string,
  cid: string,
  opts: { desde?: number; limite?: number } = {},
): Promise<MonitorRead<CampaignMonitor>> {
  return readJson<CampaignMonitor>(monitorUrl(name, version, cid, opts));
}

/** Como `readCampaignMonitor`, tolerante: `null` ante cualquier fallo. */
export async function getCampaignMonitor(
  name: string,
  version: string,
  cid: string,
  opts: { desde?: number; limite?: number } = {},
): Promise<CampaignMonitor | null> {
  return getJson<CampaignMonitor>(monitorUrl(name, version, cid, opts));
}

/** Una iteración con TODOS sus residuales (17-03), discriminando el fallo (WR-01). */
export function readCampaignIteration(
  name: string,
  version: string,
  cid: string,
  k: number,
): Promise<MonitorRead<IterationSummary>> {
  return readJson<IterationSummary>(`${campaignUrl(name, version, cid)}/iterations/${encodeURIComponent(String(k))}`);
}

export type CampaignActionResult = { ok: true; data: CampaignStatus } | { conflict: Finding };

async function campaignAction(url: string): Promise<CampaignActionResult> {
  const res = await postJson(url, {});
  if (res.status === 409 || res.status === 422) {
    return { conflict: firstFinding(await readDetail(res), res.status) };
  }
  if (!res.ok) throw await apiError(res);
  return { ok: true, data: (await res.json()) as CampaignStatus };
}

export function cancelCampaign(name: string, version: string, cid: string): Promise<CampaignActionResult> {
  return campaignAction(`${campaignUrl(name, version, cid)}/cancel`);
}

export function resumeCampaign(name: string, version: string, cid: string): Promise<CampaignActionResult> {
  return campaignAction(`${campaignUrl(name, version, cid)}/resume`);
}

// ── Asignaciones ─────────────────────────────────────────────────────────────

export async function listAllocations(name: string, version: string): Promise<AllocationRow[] | null> {
  const body = await getJson<{ allocations?: AllocationRow[] }>(`${versionUrl(name, version)}/allocations`);
  if (!body) return null;
  return Array.isArray(body.allocations) ? body.allocations : [];
}

export type GenerateAllocationResult =
  | { ok: true; sha256: string; warnings: Finding[] }
  | { validationErrors: Finding[]; warnings: Finding[] };

export async function generateAllocation(name: string, version: string): Promise<GenerateAllocationResult> {
  const res = await postJson(`${versionUrl(name, version)}/allocate`, {});
  if (res.status === 422) {
    const d = await readDetail(res);
    return { validationErrors: d.errors, warnings: d.warnings };
  }
  if (!res.ok) throw await apiError(res);
  const body = (await res.json()) as { sha256: string; warnings?: Finding[] };
  return { ok: true, sha256: body.sha256, warnings: asFindings(body.warnings) };
}

// ── Plan y lanzamiento ───────────────────────────────────────────────────────

export type PlanCampaignResult =
  | { ok: true; plan: CampaignPlan }
  | { validationErrors: Finding[]; warnings: Finding[] }
  | { conflict: Finding };

export async function planCampaign(
  name: string,
  version: string,
  req: CampaignRequest,
): Promise<PlanCampaignResult> {
  const res = await postJson(`${versionUrl(name, version)}/campaigns/plan`, req);
  if (res.status === 422) {
    const d = await readDetail(res);
    return { validationErrors: d.errors, warnings: d.warnings };
  }
  if (res.status === 409) return { conflict: firstFinding(await readDetail(res), 409) };
  if (!res.ok) throw await apiError(res);
  return { ok: true, plan: (await res.json()) as CampaignPlan };
}

export type LaunchCampaignResult =
  | { ok: true; status: CampaignStatus }
  | { conflict: Finding }
  | { validationErrors: Finding[]; warnings: Finding[] };

/** Lanza con el hash del plan confirmado y la deriva aceptada hoja por hoja (D-270). */
export async function launchCampaign(
  name: string,
  version: string,
  req: LaunchRequest,
): Promise<LaunchCampaignResult> {
  const res = await postJson(`${versionUrl(name, version)}/campaigns`, req);
  if (res.status === 409) return { conflict: firstFinding(await readDetail(res), 409) };
  if (res.status === 422) {
    const d = await readDetail(res);
    return { validationErrors: d.errors, warnings: d.warnings };
  }
  if (!res.ok) throw await apiError(res);
  return { ok: true, status: (await res.json()) as CampaignStatus };
}

// ── Campaña multipunto (fase 23, SYS-57; rutas de 23-04) ─────────────────────
//
// Contrato fijado entre olas: `multipoint_id` y `modos` (nunca `mpid` ni `puntos`); los errores de un
// plan no lanzable llegan en `errores` con 200, como `POST /campaigns/plan`.

function multipointUrl(name: string, version: string, multipointId?: string): string {
  const base = `${versionUrl(name, version)}/multipoint-campaigns`;
  return multipointId === undefined ? base : `${base}/${encodeURIComponent(multipointId)}`;
}

export type PlanMultipointCampaignResult =
  | { ok: true; plan: MultipointCampaignPlan }
  | { validationErrors: Finding[]; warnings: Finding[] }
  | { conflict: Finding };

/** Plan multipunto: qué modo se ejecuta, se hereda o se reintenta y cuánto cuesta (D-477..D-480). */
export async function planMultipointCampaign(
  name: string,
  version: string,
  req: MultipointCampaignRequest,
): Promise<PlanMultipointCampaignResult> {
  const res = await postJson(`${multipointUrl(name, version)}/plan`, req);
  if (res.status === 422) {
    const d = await readDetail(res);
    return { validationErrors: d.errors, warnings: d.warnings };
  }
  if (res.status === 409) return { conflict: firstFinding(await readDetail(res), 409) };
  if (!res.ok) throw await apiError(res);
  return { ok: true, plan: (await res.json()) as MultipointCampaignPlan };
}

export type LaunchMultipointCampaignResult =
  | { ok: true; launch: MultipointLaunchResponse }
  | { conflict: Finding }
  | { validationErrors: Finding[]; warnings: Finding[] };

/** Lanza (202) con el `plan_hash` confirmado y la deriva aceptada; un hash obsoleto da 409. */
export async function launchMultipointCampaign(
  name: string,
  version: string,
  req: MultipointLaunchRequest,
): Promise<LaunchMultipointCampaignResult> {
  const res = await postJson(multipointUrl(name, version), req);
  if (res.status === 409) return { conflict: firstFinding(await readDetail(res), 409) };
  if (res.status === 422) {
    const d = await readDetail(res);
    return { validationErrors: d.errors, warnings: d.warnings };
  }
  if (!res.ok) throw await apiError(res);
  return { ok: true, launch: (await res.json()) as MultipointLaunchResponse };
}

/** Campañas multipunto de la baseline. Tolerante: `null`. */
export async function listMultipointCampaigns(name: string, version: string): Promise<MultipointCampaignStatus[] | null> {
  const body = await getJson<{ campaigns?: MultipointCampaignStatus[] }>(multipointUrl(name, version));
  if (!body) return null;
  return Array.isArray(body.campaigns) ? body.campaigns : [];
}

/** Estado de una campaña multipunto, discriminando el fallo como el monitor (WR-01). */
export function getMultipointCampaign(
  name: string,
  version: string,
  multipointId: string,
): Promise<MonitorRead<MultipointCampaignStatus>> {
  return readJson<MultipointCampaignStatus>(multipointUrl(name, version, multipointId));
}

/** Bundle sellado: 409 `bundle_alterado` o `campana_en_marcha` llegan como `unreadable`. */
export function getMultipointCampaignBundle(
  name: string,
  version: string,
  multipointId: string,
): Promise<MonitorRead<MultipointCampaignBundle>> {
  return readJson<MultipointCampaignBundle>(`${multipointUrl(name, version, multipointId)}/bundle`);
}

export type MultipointActionResult<T> = { ok: true; data: T } | { conflict: Finding };

async function multipointAction<T>(url: string): Promise<MultipointActionResult<T>> {
  const res = await postJson(url, {});
  if (res.status === 409 || res.status === 422) {
    return { conflict: firstFinding(await readDetail(res), res.status) };
  }
  if (!res.ok) throw await apiError(res);
  return { ok: true, data: (await res.json()) as T };
}

/** Cancelación cooperativa: el punto en marcha para y los pendientes no corren. */
export function cancelMultipointCampaign(
  name: string,
  version: string,
  multipointId: string,
): Promise<MultipointActionResult<MultipointCampaignStatus>> {
  return multipointAction<MultipointCampaignStatus>(`${multipointUrl(name, version, multipointId)}/cancel`);
}

/** Verifica el bundle multipunto, cada bundle propio por modo y el origen de cada modo heredado. */
export function verifyMultipointCampaign(
  name: string,
  version: string,
  multipointId: string,
): Promise<MultipointActionResult<Record<string, unknown>>> {
  return multipointAction<Record<string, unknown>>(`${multipointUrl(name, version, multipointId)}/verify`);
}

// ── Exploraciones (MD-4) ─────────────────────────────────────────────────────

function explorationUrl(name: string, version: string, id?: string): string {
  const base = `${versionUrl(name, version)}/explorations`;
  return id === undefined ? base : `${base}/${encodeURIComponent(id)}`;
}

export type PlanExplorationResult =
  | { ok: true; plan: ExplorationPlan }
  | { validationErrors: Finding[]; warnings: Finding[] }
  | { conflict: Finding };

/** Plan de la exploración: no lanza ni gasta nada. Uno no lanzable llega con 200 y sus `errores`. */
export async function planExploration(
  name: string,
  version: string,
  req: ExplorationRequest,
): Promise<PlanExplorationResult> {
  const res = await postJson(`${explorationUrl(name, version)}/plan`, req);
  if (res.status === 422) {
    const d = await readDetail(res);
    return { validationErrors: d.errors, warnings: d.warnings };
  }
  if (res.status === 409) return { conflict: firstFinding(await readDetail(res), 409) };
  if (!res.ok) throw await apiError(res);
  return { ok: true, plan: (await res.json()) as ExplorationPlan };
}

export type LaunchExplorationResult =
  | { ok: true; status: ExplorationStatus }
  | { conflict: Finding }
  | { validationErrors: Finding[]; warnings: Finding[] };

/** Lanza (202) el plan aprobado; un hash obsoleto o una deriva sin aceptar dan 409. */
export async function launchExploration(
  name: string,
  version: string,
  req: ExplorationLaunchRequest,
): Promise<LaunchExplorationResult> {
  const res = await postJson(explorationUrl(name, version), req);
  if (res.status === 409) return { conflict: firstFinding(await readDetail(res), 409) };
  if (res.status === 422) {
    const d = await readDetail(res);
    return { validationErrors: d.errors, warnings: d.warnings };
  }
  if (!res.ok) throw await apiError(res);
  return { ok: true, status: (await res.json()) as ExplorationStatus };
}

/** Exploraciones de la baseline, la más reciente primero. Tolerante: `null`. */
export async function listExplorations(name: string, version: string): Promise<ExplorationStatus[] | null> {
  const body = await getJson<{ explorations?: ExplorationStatus[] }>(explorationUrl(name, version));
  if (!body) return null;
  return Array.isArray(body.explorations) ? body.explorations : [];
}

/** Estado, plan, evaluaciones y bundle, discriminando el fallo como el monitor (WR-01). */
export function getExploration(name: string, version: string, id: string): Promise<MonitorRead<ExplorationDetail>> {
  return readJson<ExplorationDetail>(explorationUrl(name, version, id));
}

/** Informe en Markdown; sólo existe con el bundle sellado. */
export function getExplorationReport(name: string, version: string, id: string): Promise<MonitorRead<{ markdown: string }>> {
  return readJson<{ markdown: string }>(`${explorationUrl(name, version, id)}/report`);
}

/** Parada cooperativa: la respuesta puede seguir `en_marcha` hasta que el punto en curso se corta. */
export function cancelExploration(name: string, version: string, id: string): Promise<MultipointActionResult<ExplorationStatus>> {
  return multipointAction<ExplorationStatus>(`${explorationUrl(name, version, id)}/cancel`);
}

/** Sigue una interrumpida o cancelada con lo que quede de su presupuesto. */
export function resumeExploration(name: string, version: string, id: string): Promise<MultipointActionResult<ExplorationStatus>> {
  return multipointAction<ExplorationStatus>(`${explorationUrl(name, version, id)}/resume`);
}

// ── Veredicto ────────────────────────────────────────────────────────────────

export type EvaluateVerdictResult =
  | { ok: true; verdict: Verdict }
  | { notFound: string }
  | { conflict: Finding[] };

/** Veredicto de la baseline; sin `campaignId` elige el servidor (D-286). */
export async function evaluateVerdict(
  name: string,
  version: string,
  campaignId?: string | null,
): Promise<EvaluateVerdictResult> {
  const res = await postJson(`${versionUrl(name, version)}/verdict`, campaignId ? { campaign_id: campaignId } : {});
  if (res.status === 404) {
    const d = await readDetail(res);
    return { notFound: d.text ?? d.errors[0]?.mensaje ?? "" };
  }
  if (res.status === 409) {
    const d = await readDetail(res);
    return { conflict: d.errors.length > 0 ? d.errors : [firstFinding(d, 409)] };
  }
  if (!res.ok) throw await apiError(res);
  return { ok: true, verdict: (await res.json()) as Verdict };
}

// ── Actos humanos: dispensas, evidencia, aprobación ──────────────────────────

export type HumanWriteResult<T> =
  | { ok: true; entry: T }
  | { validationErrors: Finding[] }
  | { conflict: Finding };

async function humanWrite<T>(res: Response): Promise<HumanWriteResult<T>> {
  if (res.status === 422) return { validationErrors: (await readDetail(res)).errors };
  if (res.status === 409 || res.status === 403) {
    return { conflict: firstFinding(await readDetail(res), res.status) };
  }
  if (!res.ok) throw await apiError(res);
  return { ok: true, entry: (await res.json()) as T };
}

export async function listWaivers(name: string, version: string): Promise<WaiverEntry[] | null> {
  const body = await getJson<{ waivers?: WaiverEntry[] }>(`${versionUrl(name, version)}/waivers`);
  if (!body) return null;
  return Array.isArray(body.waivers) ? body.waivers : [];
}

/** Dispensa un aviso exacto de G1/G2 (D-290). Sin autor: sale del JWT (D-301). */
export async function addWaiver(
  name: string,
  version: string,
  body: { gate: string; regla: string; campo: string; termino: string | null; motivo: string },
): Promise<HumanWriteResult<WaiverEntry>> {
  return humanWrite<WaiverEntry>(await postJson(`${versionUrl(name, version)}/waivers`, body));
}

/**
 * Anota un evento en el registro de riesgos (`POST /risks`, D-298). Sin autor: sale del JWT (D-301).
 * `mode_ids` (fase 23, SYS-59) sólo viaja si se pasa: una lista vacía cuenta como enviada en el servidor
 * (deja el riesgo en todos los modos), así que `undefined` no toca los modos del riesgo.
 */
export async function addRiskEvent(
  name: string,
  version: string,
  body: RiskEventRequest,
): Promise<HumanWriteResult<RiskEventEntry>> {
  const { mode_ids, ...rest } = body;
  const payload: RiskEventRequest = mode_ids === undefined ? rest : { ...rest, mode_ids: [...mode_ids] };
  return humanWrite<RiskEventEntry>(await postJson(`${versionUrl(name, version)}/risks`, payload));
}

export async function listEvidence(name: string, version: string): Promise<EvidenceEntry[] | null> {
  const body = await getJson<{ evidence?: EvidenceEntry[] }>(`${versionUrl(name, version)}/evidence`);
  if (!body) return null;
  return Array.isArray(body.evidence) ? body.evidence : [];
}

/** Evidencia humana en multipart; `fetchWithAuth` no fija Content-Type con `FormData`. */
export async function addEvidence(
  name: string,
  version: string,
  fields: {
    objetivo_id: string;
    veredicto: "pasa" | "falla";
    nota?: string | null;
    valor?: number | null;
    unidad?: string | null;
    fuente?: string | null;
    fichero?: File | null;
  },
): Promise<HumanWriteResult<EvidenceEntry>> {
  const form = new FormData();
  form.append("objetivo_id", fields.objetivo_id);
  form.append("veredicto", fields.veredicto);
  if (fields.nota) form.append("nota", fields.nota);
  if (fields.valor !== undefined && fields.valor !== null) form.append("valor", String(fields.valor));
  if (fields.unidad) form.append("unidad", fields.unidad);
  if (fields.fuente) form.append("fuente", fields.fuente);
  if (fields.fichero) form.append("fichero", fields.fichero, fields.fichero.name);
  const res = await fetchWithAuth(`${versionUrl(name, version)}/evidence`, { method: "POST", body: form });
  return humanWrite<EvidenceEntry>(res);
}

/** Descarga el fichero de una evidencia como binario (nunca se interpreta, T-15-45). */
export async function downloadEvidenceFile(name: string, version: string, sha256: string): Promise<boolean> {
  try {
    const res = await fetchWithAuth(`${versionUrl(name, version)}/evidence/${encodeURIComponent(sha256)}`);
    if (!res.ok) return false;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `evidencia-${sha256.slice(0, 12)}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}

// ── Hojas sin modelo: copias verificables y firmas por grupo (fase 22, D-451..D-454) ──

/**
 * Sube la copia verificable de un documento externo (`POST /{name}/external-blobs`, multipart con el
 * campo `fichero`, como `addEvidence`). No necesita versión publicada. `entry.sha256` es el
 * `attachment_id` que citan las magnitudes. Sin autor: sale del JWT (403 `sin_autor`).
 */
export async function uploadExternalBlob(name: string, file: File): Promise<HumanWriteResult<ExternalBlobInfo>> {
  const form = new FormData();
  form.append("fichero", file, file.name);
  const res = await fetchWithAuth(`${BASE}/${encodeURIComponent(name)}/external-blobs`, {
    method: "POST",
    body: form,
  });
  return humanWrite<ExternalBlobInfo>(res);
}

/**
 * Copia al almacén el artefacto `artifactSha256` de una invocación CAD terminada
 * (`POST /{name}/external-blobs/from-cad`). 404 `cad_artefacto_inexistente` lanza `SystemsApiError`.
 */
export async function linkExternalCadBlob(
  name: string,
  invocationId: string,
  artifactSha256: string,
): Promise<HumanWriteResult<ExternalBlobInfo>> {
  const res = await postJson(`${BASE}/${encodeURIComponent(name)}/external-blobs/from-cad`, {
    invocation_id: invocationId,
    artifact_sha256: artifactSha256,
  });
  return humanWrite<ExternalBlobInfo>(res);
}

/**
 * Grupos externos del borrador con su clase en `estado` (`POST /{name}/external-signatures/preview`).
 * No escribe nada. Cualquier estado distinto de 200 (422 de forma, 409 `registro_alterado`, 5xx) o un
 * fallo de red se lanza: la revisión lo muestra como `systems.external.previewFailed` y deja la
 * publicación deshabilitada, nunca como «sin grupos».
 *
 * Con `targetVersion` (la versión que se va a publicar, semver) se envía `version` y el servidor
 * compara sólo con sus antecesoras, la misma herencia que aplica `POST /publish` (Plan 22-21,
 * D-464/BE-CR-02); un `baseVersion` que no sea antecesora de ella responde 422 `base_no_antecesora`.
 * Sin `targetVersion` se conserva la comparación contra todas las publicadas.
 */
export async function previewExternalSignatures(
  name: string,
  spec: SystemSpecJson,
  baseVersion: string | null = null,
  targetVersion: string | null = null,
): Promise<ExternalSignatureGroupPreview[]> {
  const body: Record<string, unknown> = { spec };
  if (baseVersion !== null) body.base_version = baseVersion;
  if (targetVersion !== null) body.version = targetVersion;
  const res = await postJson(`${BASE}/${encodeURIComponent(name)}/external-signatures/preview`, body);
  if (!res.ok) throw await apiError(res);
  const data = (await res.json()) as { grupos?: ExternalSignatureGroupPreview[] };
  return Array.isArray(data.grupos) ? data.grupos : [];
}

/** Firmas verificadas de `name@version` y el estado de cada grupo (lectura tolerante: `null` si falla). */
export function getExternalSignatures(name: string, version: string): Promise<ExternalSignaturesResponse | null> {
  return getJson<ExternalSignaturesResponse>(`${versionUrl(name, version)}/external-signatures`);
}

/** Descarga la copia verificable `sha256` como binario (nunca se interpreta, T-22-08). */
export async function downloadExternalBlob(name: string, version: string, sha256: string): Promise<boolean> {
  try {
    const res = await fetchWithAuth(
      `${versionUrl(name, version)}/external-signatures/${encodeURIComponent(sha256)}`,
    );
    if (!res.ok) return false;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `documento-externo-${sha256.slice(0, 12)}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}

// ── Borrador del servidor (fase 22, Plan 22-09: GET/PUT/DELETE /{name}/{base_version}/draft) ──

/** Segmento de la versión base de un borrador: `_new` para un sistema sin versión publicada. */
function draftUrl(name: string, baseVersion: string | null): string {
  const base = baseVersion === null ? "_new" : baseVersion;
  return `${BASE}/${encodeURIComponent(name)}/${encodeURIComponent(base)}/draft`;
}

/**
 * Borrador del servidor de `name` sobre `baseVersion` (`null` = sistema nuevo, ruta `_new`).
 *
 * Contrato: 200 devuelve el registro; 404 (`borrador_inexistente`) devuelve `null`, y SÓLO 404. Cualquier
 * otro estado (sin sesión, 5xx…) se lanza como `SystemsApiError`, y un fallo de red se propaga tal cual:
 * no usa la lectura tolerante `getJson`, que confundiría un fallo con «no hay borrador» y abriría el
 * formulario vacío encima de un borrador que existe.
 */
export async function getSystemDraft(name: string, baseVersion: string | null): Promise<SystemDraftRecord | null> {
  const res = await fetchWithAuth(draftUrl(name, baseVersion));
  if (res.status === 404) return null;
  if (res.status !== 200) throw await apiError(res);
  return (await res.json()) as SystemDraftRecord;
}

/**
 * Guarda el borrador del servidor (`PUT`) y devuelve el registro guardado con su nuevo `rev`.
 *
 * `expectedRev` es OBLIGATORIO (contrato estricto del Plan 22-21, D-464) y viaja siempre como
 * `expected_rev`: la revisión del borrador del servidor de la que parte el formulario, o `0` si no partía
 * de ninguno (el GET dio 404). Si la revisión en disco (el `rev`, o `0` si no hay borrador) es otra, el
 * servidor responde 409 con la regla `borrador_conflicto` y no escribe nada; se lanza como
 * `SystemsApiError` con `status === 409` y `code === "borrador_conflicto"`. Quien llama distingue el
 * conflicto con `err instanceof SystemsApiError && err.status === 409 && err.code === "borrador_conflicto"`
 * (por regla, no por campo). Un 409 `borrador_ilegible` o un 422 con hallazgos se lanzan igual
 * (`code` = primera regla). Sin autor: `preparado_por` lo pone el servidor.
 */
export async function saveSystemDraft(
  name: string,
  baseVersion: string | null,
  spec: SystemSpecJson,
  expectedRev: number,
): Promise<SystemDraftRecord> {
  const body: Record<string, unknown> = { spec, expected_rev: expectedRev };
  const res = await fetchWithAuth(draftUrl(name, baseVersion), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.status !== 200) throw await apiError(res);
  return (await res.json()) as SystemDraftRecord;
}

/**
 * Borra el borrador del servidor sólo si sigue en la revisión `expectedRev` (FE-WR-01, Plan 22-21,
 * D-464). `expectedRev` es OBLIGATORIO y viaja como `?expected_rev=<n>`.
 *
 * Contrato: 200 `{deleted: true}` (borrado), 200 `{deleted: false}` (ya no había borrador, con cualquier
 * revisión), 204 y 404 resuelven. Un 409 `borrador_conflicto` (la revisión en disco es otra: QUO u otra
 * pestaña guardó entre medias) NO borra nada y se lanza como `SystemsApiError` con `status === 409` y
 * `code === "borrador_conflicto"`, igual que el PUT; el resto (`borrador_ilegible`, 422…) también lanza.
 */
export async function deleteSystemDraft(name: string, baseVersion: string | null, expectedRev: number): Promise<void> {
  const query = `?expected_rev=${encodeURIComponent(String(expectedRev))}`;
  const res = await fetchWithAuth(`${draftUrl(name, baseVersion)}${query}`, { method: "DELETE" });
  if (res.status === 200 || res.status === 204 || res.status === 404) return;
  throw await apiError(res);
}

// ── Validación (2.0, D-421, D-425) ───────────────────────────────────────────

export type SystemValidationRead =
  | { ok: true; data: SystemValidationResponse }
  | { notFound: string }
  | { conflict: Finding[] };

/**
 * Matriz de Validación de la baseline (`GET …/validation`); sin `campaignId` elige el servidor, igual
 * que el veredicto. `validacion` es `null` en 1.0 y 1.1. Lanza ante un estado no previsto.
 */
export async function getSystemValidation(
  name: string,
  version: string,
  campaignId?: string | null,
): Promise<SystemValidationRead> {
  const query = campaignId ? `?campaign_id=${encodeURIComponent(campaignId)}` : "";
  const res = await fetchWithAuth(`${versionUrl(name, version)}/validation${query}`);
  if (res.status === 404) {
    const d = await readDetail(res);
    return { notFound: d.text ?? d.errors[0]?.mensaje ?? "" };
  }
  if (res.status === 409) {
    const d = await readDetail(res);
    return { conflict: d.errors.length > 0 ? d.errors : [firstFinding(d, 409)] };
  }
  if (!res.ok) throw await apiError(res);
  return { ok: true, data: (await res.json()) as SystemValidationResponse };
}

/** Registro de aceptaciones, rechazos y revocaciones de la versión; `null` sin token o con un fallo. */
export async function listValidations(name: string, version: string): Promise<ValidationEntry[] | null> {
  const body = await getJson<{ validations?: ValidationEntry[] }>(`${versionUrl(name, version)}/validations`);
  if (!body) return null;
  return Array.isArray(body.validations) ? body.validations : [];
}

/**
 * Acepta o rechaza un caso de validación o una necesidad (acto humano, D-425) en multipart. NUNCA
 * lleva `autor`: sale del JWT y el servidor rechaza el campo con 422 `campo_no_permitido` (T-20-19).
 * Un adjunto demasiado grande (413) vuelve como error de validación, igual que el 422.
 */
export async function recordValidation(
  name: string,
  version: string,
  fields: {
    objetivo_id: string;
    veredicto: "aceptada" | "rechazada";
    nota?: string | null;
    campaign_id?: string | null;
    fichero?: File | null;
  },
): Promise<HumanWriteResult<ValidationEntry>> {
  const form = new FormData();
  form.append("objetivo_id", fields.objetivo_id);
  form.append("veredicto", fields.veredicto);
  if (fields.nota) form.append("nota", fields.nota);
  if (fields.campaign_id) form.append("campaign_id", fields.campaign_id);
  if (fields.fichero) form.append("fichero", fields.fichero, fields.fichero.name);
  const res = await fetchWithAuth(`${versionUrl(name, version)}/validations`, { method: "POST", body: form });
  if (res.status === 413) return { validationErrors: [firstFinding(await readDetail(res), 413)] };
  return humanWrite<ValidationEntry>(res);
}

/** Revoca la validación vigente de `objetivo_id` con motivo (D-425). Sin autor: sale del JWT (T-20-19). */
export async function revokeValidation(
  name: string,
  version: string,
  body: { objetivo_id: string; motivo: string },
): Promise<HumanWriteResult<ValidationEntry>> {
  const payload = { objetivo_id: body.objetivo_id, motivo: body.motivo };
  return humanWrite<ValidationEntry>(await postJson(`${versionUrl(name, version)}/validations/revoke`, payload));
}

/** Descarga el adjunto de una validación como binario (nunca se interpreta, como la evidencia). */
export async function downloadValidationFile(name: string, version: string, sha256: string): Promise<boolean> {
  try {
    const res = await fetchWithAuth(`${versionUrl(name, version)}/validations/${encodeURIComponent(sha256)}`);
    if (!res.ok) return false;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `validacion-${sha256.slice(0, 12)}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}

/**
 * Descarga el PDF del sistema (`GET …/report.pdf`, D-304). Sin `campaignId` y con una aprobación
 * vigente el servidor imprime la foto aprobada (D-302); con otra campaña, el veredicto recalculado
 * con NO APROBADO. El PDF sólo se guarda, nunca se interpreta.
 */
export async function downloadSystemReport(name: string, version: string, campaignId: string | null): Promise<boolean> {
  try {
    const query = campaignId ? `?campaign_id=${encodeURIComponent(campaignId)}` : "";
    const res = await fetchWithAuth(`${versionUrl(name, version)}/report.pdf${query}`);
    if (!res.ok) return false;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name}_${version}.pdf`.replace(/[^\w.@-]+/g, "_");
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}

// ── Intercambio: importación ReqIF y exportación SysML v2 (fase 24, SYS-62, D-490..D-493) ──────

/**
 * Resultado de la importación ReqIF: el cuerpo, o el rechazo del servidor con su estado y TODAS sus reglas
 * (`errors`: el 422 de decisiones trae una por item, con `clave`). `regla`/`mensaje` son los del primero.
 * 403 `sin_autor`; 404 `baseline_inexistente`, `borrador_inexistente`, `reqif_copia_inexistente`; 409
 * `reqif_propuesta_obsoleta`, `borrador_conflicto`, `borrador_ilegible`, `registro_alterado`; 413
 * `reqif_demasiado_grande`, `reqif_zip_tamano`; 422 cualquier otra regla `reqif_*`, `campo_no_permitido` o
 * `evidencia_demasiado_grande`. Otro estado lanza `SystemsApiError`.
 */
export type ReqifImportResult<T> =
  | { ok: true; data: T }
  | { rejected: true; status: number; regla: string; mensaje: string; errors: Finding[] };

const REQIF_REJECTED_STATUSES: ReadonlySet<number> = new Set([403, 404, 409, 413, 422]);

async function reqifResult<T>(res: Response): Promise<ReqifImportResult<T>> {
  if (REQIF_REJECTED_STATUSES.has(res.status)) {
    const d = await readDetail(res);
    const first = firstFinding(d, res.status);
    return { rejected: true, status: res.status, regla: first.regla, mensaje: first.mensaje, errors: d.errors };
  }
  if (!res.ok) throw await apiError(res);
  return { ok: true, data: (await res.json()) as T };
}

/** `{BASE}/{name}/{base}/reqif-import/{paso}`; `baseVersion === null` es un sistema nuevo (`_new`), como el borrador. */
function reqifImportUrl(name: string, baseVersion: string | null, paso: "preview" | "apply"): string {
  const base = baseVersion === null ? "_new" : baseVersion;
  return `${BASE}/${encodeURIComponent(name)}/${encodeURIComponent(base)}/reqif-import/${paso}`;
}

/**
 * Propuesta de importar un `.reqif`/`.reqifz` sobre el borrador del servidor
 * (`POST /{name}/{base}/reqif-import/preview`, 24-06/24-07, D-490). Multipart con el único campo `fichero`,
 * como `addEvidence`; sin autor (sale del token, T-24-52). Sólo guarda la copia del fichero.
 */
export async function previewReqifImport(
  name: string,
  baseVersion: string | null,
  file: File,
): Promise<ReqifImportResult<ReqifProposal>> {
  const form = new FormData();
  form.append("fichero", file, file.name);
  const res = await fetchWithAuth(reqifImportUrl(name, baseVersion, "preview"), { method: "POST", body: form });
  return reqifResult<ReqifProposal>(res);
}

/**
 * Aplica las decisiones (`POST /{name}/{base}/reqif-import/apply`, 24-07, D-491, D-492). El cuerpo lleva sólo
 * `file_sha256`, `proposal_sha256`, `expected_rev` y `decisiones` (un campo de más es 422; un autor, 422
 * `campo_no_permitido`). Un 409 se distingue por `regla` (`reqif_propuesta_obsoleta` frente a
 * `borrador_conflicto`).
 */
export async function applyReqifImport(
  name: string,
  baseVersion: string | null,
  body: ReqifApplyRequest,
): Promise<ReqifImportResult<ReqifApplyResult>> {
  const payload: ReqifApplyRequest = {
    file_sha256: body.file_sha256,
    proposal_sha256: body.proposal_sha256,
    expected_rev: body.expected_rev,
    decisiones: body.decisiones,
  };
  const res = await postJson(reqifImportUrl(name, baseVersion, "apply"), payload);
  return reqifResult<ReqifApplyResult>(res);
}

/**
 * Cobertura de la exportación SysML v2 (`GET /{name}/{version}/sysml-coverage`, 24-08, D-493). Estados: 200;
 * 404; 409 `baseline_sin_fecha`, `sysml_requiere_2_0` o registro alterado; 422 `path_component` (dan `null`).
 */
export function getSysmlCoverage(name: string, version: string): Promise<SysmlCoverage | null> {
  return getJson<SysmlCoverage>(`${versionUrl(name, version)}/sysml-coverage`);
}

/**
 * Descarga la baseline en SysML v2 (`GET …/model.sysml`, texto) o como archivo KerML (`GET …/model.kpar`,
 * ZIP), 24-08. Como `downloadSystemReport`: se guarda sin interpretar y el nombre del fichero va saneado.
 * `false` ante cualquier fallo (404, 409 `baseline_sin_fecha` o `sysml_requiere_2_0`, red).
 */
export async function downloadSysmlModel(name: string, version: string, kind: "sysml" | "kpar"): Promise<boolean> {
  try {
    const res = await fetchWithAuth(`${versionUrl(name, version)}/model.${kind}`);
    if (!res.ok) return false;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name}-${version}.${kind}`.replace(/[^\w.-]+/g, "_");
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}

export function getApproval(name: string, version: string): Promise<ApprovalStatus | null> {
  return getJson<ApprovalStatus>(`${versionUrl(name, version)}/approval`);
}

export type ApproveResult =
  | { ok: true; entry: ApprovalEntry }
  | { conflict: Finding }
  | { validationErrors: Finding[] };

/** Firma sobre el veredicto visto (D-300, D-301): sin autor ni política de márgenes. */
export async function approveBaseline(
  name: string,
  version: string,
  body: { veredicto_sha256: string; campaign_id: string; nota?: string | null },
): Promise<ApproveResult> {
  const payload: Record<string, unknown> = {
    veredicto_sha256: body.veredicto_sha256,
    campaign_id: body.campaign_id,
  };
  if (body.nota) payload.nota = body.nota;
  return humanWrite<ApprovalEntry>(await postJson(`${versionUrl(name, version)}/approval`, payload));
}

// ── Gestión técnica (fase 25, SYS-64..SYS-68): cambios, variantes, linaje, hallazgos, paquetes y medidas ──
//
// Las lecturas son tolerantes (`null` sin sesión o con un fallo). Los actos humanos devuelven la unión de
// `humanWrite` (200 `{ok, entry}`, 422 `{validationErrors}`, 409/403 `{conflict}`; el resto lanza
// `SystemsApiError`, también los 404 de una solicitud, un hallazgo o un paquete inexistentes). Los datos
// extra de un error viajan dentro del propio `Finding`: `elementos` en `orden_excedida`,
// `base_borrador`/`base_efectiva` en `orden_de_otra_base`, `claves` en los cinco códigos de `merge3` y
// `estado` en `orden_no_editable`/`orden_no_contrastable`. Ningún cuerpo lleva autor (D-301, T-25-1601):
// cada cuerpo se arma campo a campo con las claves del contrato.

/** `${BASE}/{name}/changes/{cr_id}` con los dos segmentos escapados. */
function changeUrl(name: string, crId: string): string {
  return `${BASE}/${encodeURIComponent(name)}/changes/${encodeURIComponent(crId)}`;
}

function refsBody(refs: readonly ChangeElementRef[]): ChangeElementRef[] {
  return refs.map((r) => ({ seccion: r.seccion, id: r.id }));
}

/**
 * Resoluciones de `merge3` para el servidor: `valor` sólo viaja con la elección `valor` y si la clave está
 * (el servidor usa `exclude_unset`: sin la clave la discrepancia sigue abierta; `valor: null` quita el
 * elemento). Se comprueba la clave, nunca la veracidad del valor (`0` y `null` son valores).
 */
function resolutionsBody(resoluciones: readonly Merge3Resolution[]): Merge3Resolution[] {
  return resoluciones.map((r) =>
    r.eleccion === "valor" && "valor" in r
      ? { clave: r.clave, eleccion: r.eleccion, valor: r.valor }
      : { clave: r.clave, eleccion: r.eleccion },
  );
}

/** `GET /{name}/changes`: solicitudes con su estado reproducido y los avisos `cambio_estado_sin_registro`. */
export function listChanges(name: string): Promise<ChangesListResponse | null> {
  return getJson<ChangesListResponse>(`${BASE}/${encodeURIComponent(name)}/changes`);
}

/** `GET /{name}/changes/{cr_id}`: la solicitud y sus entradas del registro. */
export function getChange(name: string, crId: string): Promise<ChangeDetail | null> {
  return getJson<ChangeDetail>(changeUrl(name, crId));
}

/**
 * Registra una solicitud de cambio (ECR) sobre una baseline publicada (`POST /{name}/changes`, D-498). 404
 * `base_inexistente` lanza; 409 `solicitud_duplicada`; 422 `entrada_invalida`, `path_component`.
 */
export async function fileChangeRequest(
  name: string,
  body: ChangeFileRequest,
): Promise<HumanWriteResult<ChangeLedgerEntry>> {
  const payload: Record<string, unknown> = {
    cr_id: body.cr_id,
    titulo: body.titulo,
    baseline_version: body.baseline_version,
    ref_ids: refsBody(body.ref_ids),
  };
  if (body.descripcion) payload.descripcion = body.descripcion;
  if (body.informe) payload.informe = body.informe;
  return humanWrite<ChangeLedgerEntry>(await postJson(`${BASE}/${encodeURIComponent(name)}/changes`, payload));
}

/**
 * Evalúa el impacto sobre la base efectiva (`POST /changes/{cr_id}/evaluate`): lo calcula el servidor; sólo
 * una orden devuelta puede traer otros `refIds` (A-25-07). 409 `solicitud_no_evaluable`.
 */
export async function evaluateChange(
  name: string,
  crId: string,
  refIds?: readonly ChangeElementRef[],
): Promise<HumanWriteResult<ChangeEvaluationEntry>> {
  const payload = refIds === undefined ? {} : { ref_ids: refsBody(refIds) };
  return humanWrite<ChangeEvaluationEntry>(await postJson(`${changeUrl(name, crId)}/evaluate`, payload));
}

/**
 * Aprueba la orden de cambio (ECO) sobre el impacto que vio la persona (`POST /changes/{cr_id}/approve`,
 * D-498, D-500, D-518): dos llaves con `impacto_sha256`. Acto humano: no hay ninguna tool de agente que llegue
 * aquí. 409 `orden_no_aprobable`, `impacto_obsoleto`; 422 `sha256_invalido`, `alcance_vacio`,
 * `alcance_invalido`, `alcance_demasiado_grande`, `riesgo_aceptado_incompleto`.
 */
export async function approveChangeOrder(
  name: string,
  crId: string,
  body: ChangeApproveRequest,
): Promise<HumanWriteResult<ChangeLedgerEntry>> {
  const payload: Record<string, unknown> = {
    impacto_sha256: body.impacto_sha256,
    alcance: refsBody(body.alcance),
    riesgos_aceptados: (body.riesgos_aceptados ?? []).map((r) => ({
      descripcion: r.descripcion,
      justificacion: r.justificacion,
      ...(r.seguimiento ? { seguimiento: r.seguimiento } : {}),
    })),
  };
  if (body.nota) payload.nota = body.nota;
  return humanWrite<ChangeLedgerEntry>(await postJson(`${changeUrl(name, crId)}/approve`, payload));
}

/** Rechaza la solicitud (terminal), con motivo opcional. 409 `orden_no_rechazable`. */
export async function rejectChange(
  name: string,
  crId: string,
  motivo: string | null = null,
): Promise<HumanWriteResult<ChangeLedgerEntry>> {
  return humanWrite<ChangeLedgerEntry>(await postJson(`${changeUrl(name, crId)}/reject`, motivo ? { motivo } : {}));
}

/** Devuelve a revisión una orden aprobada o contrastada; el motivo es obligatorio. 409 `orden_no_devolvible`. */
export async function returnChange(name: string, crId: string, motivo: string): Promise<HumanWriteResult<ChangeLedgerEntry>> {
  return humanWrite<ChangeLedgerEntry>(await postJson(`${changeUrl(name, crId)}/return`, { motivo }));
}

/**
 * Reevalúa la orden sobre la cabeza del linaje de su base efectiva (`POST /changes/{cr_id}/reevaluate`,
 * D-501); la cabeza la busca el servidor. 409 `reevaluacion_innecesaria`, `orden_no_reevaluable`.
 */
export async function reevaluateChange(name: string, crId: string): Promise<HumanWriteResult<ChangeLedgerEntry>> {
  return humanWrite<ChangeLedgerEntry>(await postJson(`${changeUrl(name, crId)}/reevaluate`, {}));
}

/**
 * Cierra la prueba pendiente de un riesgo aceptado tras publicar, con evidencia (multipart, como
 * `addEvidence`). 409 `orden_no_publicada`, `seguimiento_cerrado`; 422 `seguimiento_sin_evidencia`,
 * `evidencia_demasiado_grande`; 404 `seguimiento_inexistente` lanza.
 */
export async function closeFollowUp(
  name: string,
  crId: string,
  riesgoId: string,
  fields: { fichero: File | null; nota?: string | null },
): Promise<HumanWriteResult<ChangeLedgerEntry>> {
  const form = new FormData();
  if (fields.nota) form.append("nota", fields.nota);
  if (fields.fichero) form.append("fichero", fields.fichero, fields.fichero.name);
  const res = await fetchWithAuth(`${changeUrl(name, crId)}/follow-ups/${encodeURIComponent(riesgoId)}`, {
    method: "POST",
    body: form,
  });
  return humanWrite<ChangeLedgerEntry>(res);
}

/**
 * Borrador propio de la orden (`GET /changes/{cr_id}/draft`, D-515), con `base_efectiva`. Como el borrador de
 * la base: 404 `borrador_inexistente` da `null`, y SÓLO ése; cualquier otro estado (también 404
 * `solicitud_inexistente`) lanza `SystemsApiError`.
 */
export async function getEcoDraft(name: string, crId: string): Promise<EcoDraftRecord | null> {
  const res = await fetchWithAuth(`${changeUrl(name, crId)}/draft`);
  if (res.status === 200) return (await res.json()) as EcoDraftRecord;
  const d = await readDetail(res);
  if (res.status === 404 && d.errors[0]?.regla === "borrador_inexistente") return null;
  throw await apiError(res, d);
}

/**
 * Guarda el borrador de la orden sobre su base efectiva (`PUT`), con `expectedRev` obligatorio (el `rev`
 * leído, o `0`). Todo lo que no es 200 lanza `SystemsApiError` con la primera regla en `code`:
 * `orden_no_editable`, `orden_de_otra_base` (rebasar), `borrador_conflicto`, `borrador_ilegible`, 422 de forma.
 * `contraste_obsoleto: true` en la respuesta avisa de que hay que volver a contrastar.
 */
export async function saveEcoDraft(
  name: string,
  crId: string,
  spec: SystemSpecJson,
  expectedRev: number,
): Promise<EcoDraftRecord> {
  const res = await fetchWithAuth(`${changeUrl(name, crId)}/draft`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ spec, expected_rev: expectedRev }),
  });
  if (res.status !== 200) throw await apiError(res);
  return (await res.json()) as EcoDraftRecord;
}

/** Descarta el borrador de la orden si sigue en `expectedRev`; 409 `borrador_conflicto` lanza y no borra. */
export async function deleteEcoDraft(name: string, crId: string, expectedRev: number): Promise<void> {
  const query = `?expected_rev=${encodeURIComponent(String(expectedRev))}`;
  const res = await fetchWithAuth(`${changeUrl(name, crId)}/draft${query}`, { method: "DELETE" });
  if (res.status === 200 || res.status === 204) return;
  throw await apiError(res);
}

/**
 * Vista previa del contraste hacia `version` (`POST /changes/{cr_id}/contrast-preview`, D-499, D-518): el
 * candidato exacto de la publicación, su diff y lo que queda fuera del alcance; no escribe nada. 409
 * `orden_no_contrastable`, `orden_de_otra_base`, `version_existente`; 422 de la publicación.
 */
export async function contrastPreview(
  name: string,
  crId: string,
  version: string,
): Promise<HumanWriteResult<ContrastPreview>> {
  return humanWrite<ContrastPreview>(await postJson(`${changeUrl(name, crId)}/contrast-preview`, { version }));
}

/**
 * Confirma el contraste con los dos hashes de la vista previa (`POST /changes/{cr_id}/contrast`). 409
 * `contraste_obsoleto` (volver a previsualizar) u `orden_excedida` (con `elementos`; la orden ya quedó
 * devuelta); 422 `sha256_invalido`.
 */
export async function confirmContrast(
  name: string,
  crId: string,
  body: { version: string; candidato_sha256: string; diff_sha256: string },
): Promise<HumanWriteResult<ChangeLedgerEntry>> {
  const payload = { version: body.version, candidato_sha256: body.candidato_sha256, diff_sha256: body.diff_sha256 };
  return humanWrite<ChangeLedgerEntry>(await postJson(`${changeUrl(name, crId)}/contrast`, payload));
}

/**
 * Propuesta del rebase a tres vías del borrador de la orden sobre su base efectiva (`POST
 * /changes/{cr_id}/draft/rebase`, D-501); no escribe nada. 409 `orden_no_editable`, `rebase_innecesario`;
 * 422 `esquema_incompatible`.
 */
export async function rebaseProposal(name: string, crId: string): Promise<HumanWriteResult<EcoRebaseProposal>> {
  return humanWrite<EcoRebaseProposal>(await postJson(`${changeUrl(name, crId)}/draft/rebase`, {}));
}

/**
 * Aplica las elecciones al rebase y guarda el borrador sobre la base efectiva (`requiere_contraste: true`).
 * 409 `propuesta_obsoleta`, `borrador_conflicto`, `rebase_innecesario`; 422 `discrepancias_sin_resolver`
 * (con `claves`), `resolucion_invalida`, `propuesta_truncada`, `esquema_incompatible`, `sha256_invalido`.
 */
export async function applyRebase(
  name: string,
  crId: string,
  body: { proposal_sha256: string; resoluciones: readonly Merge3Resolution[]; expected_rev: number },
): Promise<HumanWriteResult<EcoDraftRecord>> {
  const payload = {
    proposal_sha256: body.proposal_sha256,
    resoluciones: resolutionsBody(body.resoluciones),
    expected_rev: body.expected_rev,
  };
  return humanWrite<EcoDraftRecord>(await postJson(`${changeUrl(name, crId)}/draft/rebase/apply`, payload));
}

/** La variante `name@version` contra su origen (`GET /{name}/{version}/variant`, D-502, D-504). */
export function getVariant(name: string, version: string): Promise<VariantView | null> {
  return getJson<VariantView>(`${versionUrl(name, version)}/variant`);
}

/**
 * Propuesta a tres vías de actualizar la variante a `nuevaVersion` de su origen (D-503); no escribe nada.
 * 409 `baseline_retirada`; 422 `baseline_no_posterior`, `esquema_incompatible`; 404 lanza.
 */
export async function variantUpdateProposal(
  name: string,
  version: string,
  nuevaVersion: string,
): Promise<HumanWriteResult<VariantUpdateProposal>> {
  return humanWrite<VariantUpdateProposal>(
    await postJson(`${versionUrl(name, version)}/variant/update-proposal`, { nueva_version: nuevaVersion }),
  );
}

/**
 * Aplica la actualización de la variante y la guarda como su borrador del servidor (D-503). Mismos códigos
 * que `applyRebase`, más `baseline_retirada` y `baseline_no_posterior`.
 */
export async function applyVariantUpdate(
  name: string,
  version: string,
  body: {
    nueva_version: string;
    proposal_sha256: string;
    resoluciones: readonly Merge3Resolution[];
    expected_rev: number;
  },
): Promise<HumanWriteResult<SystemDraftRecord>> {
  const payload = {
    nueva_version: body.nueva_version,
    proposal_sha256: body.proposal_sha256,
    resoluciones: resolutionsBody(body.resoluciones),
    expected_rev: body.expected_rev,
  };
  return humanWrite<SystemDraftRecord>(await postJson(`${versionUrl(name, version)}/variant/update`, payload));
}

/** Linaje de `name@version` o por qué no lo tiene (`predecesora_no_registrada`, D-520). */
export function getLineage(name: string, version: string): Promise<LineageView | null> {
  return getJson<LineageView>(`${versionUrl(name, version)}/lineage`);
}

/** Hallazgos de revisión que valen para `name@version` (`GET /reviews`, D-510, D-516). */
export function getReviews(name: string, version: string): Promise<ReviewsView | null> {
  return getJson<ReviewsView>(`${versionUrl(name, version)}/reviews`);
}

/**
 * Abre o reabre un hallazgo (`POST /reviews`, D-510); cerrar va por `closeReview`. 409 `baseline_retirada`,
 * `hallazgo_duplicado`, `hallazgo_no_cerrado`; 422 `hallazgo_gate_invalido`, `hallazgo_sin_criterio`,
 * `hallazgo_sin_accion`, `hallazgo_sin_motivo`, `hallazgo_invalido`.
 */
export async function addReviewEvent(
  name: string,
  version: string,
  body: ReviewEventRequest,
): Promise<HumanWriteResult<SystemLedgerEntry>> {
  const payload: Record<string, unknown> = { accion: body.accion, rid_id: body.rid_id };
  for (const campo of ["gate", "criterio", "titulo", "descripcion", "severidad", "accion_propuesta", "motivo"] as const) {
    const valor = body[campo];
    if (valor !== undefined && valor !== null) payload[campo] = valor;
  }
  if (body.ref_ids) payload.ref_ids = [...body.ref_ids];
  return humanWrite<SystemLedgerEntry>(await postJson(`${versionUrl(name, version)}/reviews`, payload));
}

/**
 * Cierra un hallazgo con un acto humano firmado (D-511): acción realizada, evidencia (un fichero o una
 * referencia `evidencia`/`validacion` por SHA, `campana` por id) y confirmación explícita. Multipart como
 * `addEvidence`; con fichero manda el fichero. 409 `hallazgo_no_abierto`, `baseline_retirada`; 422
 * `cierre_sin_accion`, `cierre_sin_evidencia`, `cierre_sin_confirmacion`, `evidencia_inexistente`,
 * `riesgo_aceptado_no_es_evidencia`, `evidencia_demasiado_grande`.
 */
export async function closeReview(
  name: string,
  version: string,
  ridId: string,
  fields: {
    accion_realizada: string;
    confirmo: boolean;
    evidencia_tipo?: Exclude<ReviewEvidenceKind, "fichero"> | null;
    evidencia_ref?: string | null;
    fichero?: File | null;
  },
): Promise<HumanWriteResult<SystemLedgerEntry>> {
  const form = new FormData();
  form.append("accion_realizada", fields.accion_realizada);
  form.append("confirmo", fields.confirmo ? "true" : "false");
  if (fields.evidencia_tipo) form.append("evidencia_tipo", fields.evidencia_tipo);
  if (fields.evidencia_ref) form.append("evidencia_ref", fields.evidencia_ref);
  if (fields.fichero) form.append("fichero", fields.fichero, fields.fichero.name);
  const res = await fetchWithAuth(`${versionUrl(name, version)}/reviews/${encodeURIComponent(ridId)}/close`, {
    method: "POST",
    body: form,
  });
  return humanWrite<SystemLedgerEntry>(res);
}

/** Paquetes de trabajo de `name@version` con su estado del registro (`GET /work-packages`, D-512). */
export function getWorkPackages(name: string, version: string): Promise<WorkPackagesView | null> {
  return getJson<WorkPackagesView>(`${versionUrl(name, version)}/work-packages`);
}

/**
 * Un paquete pasa a otro estado (`POST /work-packages`, D-512); avanzar sobre una baseline aprobada no pide
 * orden de cambio. 409 `paquete_transicion_invalida`, `baseline_retirada`; 422 `paquete_invalido`; 404
 * `paquete_inexistente` lanza.
 */
export async function addWorkPackageEvent(
  name: string,
  version: string,
  body: { wp_id: string; estado: WorkPackageState; motivo?: string | null },
): Promise<HumanWriteResult<SystemLedgerEntry>> {
  const payload: Record<string, unknown> = { wp_id: body.wp_id, estado: body.estado };
  if (body.motivo) payload.motivo = body.motivo;
  return humanWrite<SystemLedgerEntry>(await postJson(`${versionUrl(name, version)}/work-packages`, payload));
}

/**
 * Tendencia de cada medida frente a la predecesora directa (`GET /measures`, D-513). Sin registro de linaje,
 * `predecesora_no_registrada` salvo con `inferir` (marcada `inferida`, D-520).
 */
export function getMeasures(name: string, version: string, inferir = false): Promise<MeasuresView | null> {
  return getJson<MeasuresView>(`${versionUrl(name, version)}/measures${inferir ? "?inferir=true" : ""}`);
}

/** Seguimiento de `name@version` (`GET /tracking`, D-510): RID, paquetes, tendencias y sus avisos. */
export function getTracking(name: string, version: string, inferir = false): Promise<TrackingView | null> {
  return getJson<TrackingView>(`${versionUrl(name, version)}/tracking${inferir ? "?inferir=true" : ""}`);
}

// ── Ciclo de vida posterior al producto y acuerdos (fase 26, SYS-69..SYS-72) ─────────────────────
//
// Las rutas de criterios de gate (26-16) ya existen. Las de as-built, operación y proveedores son las fijadas
// en 26-07: donde ese contrato no nombra un campo del cuerpo se usa el del argumento del servicio («supuesto»).
//
// - Las lecturas lanzan `SystemsApiError` con la regla del servidor en vez de devolver `null`: un registro
//   alterado (409 `registro_alterado`) no se puede confundir con «no hay nada» ni con un fallo de red.
// - Las escrituras devuelven `HumanWriteResult`; 404 y 413 (`evidencia_demasiado_grande`) lanzan
//   `SystemsApiError`, como en el resto del cliente. Hay que mirar la regla (`code`), no el estado HTTP:
//   `evidencia_inexistente` es 404 en as-built y 422 en los demás.
// - Ninguna petición lleva autor: sale del JWT (D-301). Un responsable vacío va como `null`, nunca como "".

/** `${BASE}/{name}/{segmento}/…` con todos los segmentos escapados. */
function systemUrl(name: string, ...segments: (string | number)[]): string {
  return [BASE, ...[name, ...segments].map((s) => encodeURIComponent(String(s)))].join("/");
}

/** `?a=b&…` sólo con los filtros que traen valor. */
function queryOf(params: Record<string, string | null | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const text = query.toString();
  return text ? `?${text}` : "";
}

async function readOrThrow<T>(url: string): Promise<T> {
  const res = await fetchWithAuth(url);
  if (!res.ok) throw await apiError(res);
  return (await res.json()) as T;
}

function patchJson(url: string, body: unknown): Promise<Response> {
  return fetchWithAuth(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** El texto sin espacios en los extremos, o `null` si no queda nada. */
function textOrNull(value: string | null | undefined): string | null {
  return value?.trim() || null;
}

/**
 * Formulario de un acto con evidencia. Un campo nulo o en blanco no se manda; una lista va como un campo repetido
 * por elemento (supuesto 26-07: el router aún no tiene ningún formulario con listas).
 */
function evidenceForm(
  fields: Record<string, string | number | boolean | readonly string[] | null | undefined>,
  evidence: LifecycleEvidenceInput,
): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value === null || value === undefined) continue;
    if (typeof value === "object") for (const item of value) form.append(key, item);
    else if (typeof value !== "string") form.append(key, String(value));
    else if (value.trim()) form.append(key, value.trim());
  }
  if (evidence.evidencia_tipo) form.append("evidencia_tipo", evidence.evidencia_tipo);
  const ref = textOrNull(evidence.evidencia_ref);
  if (ref) form.append("evidencia_ref", ref);
  if (evidence.fichero) form.append("fichero", evidence.fichero, evidence.fichero.name);
  return form;
}

/** Guarda una descarga autenticada como fichero, sin interpretarla. `false` si no se pudo. */
async function saveBlob(url: string, filename: string): Promise<boolean> {
  try {
    const res = await fetchWithAuth(url);
    if (!res.ok) return false;
    const objectUrl = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = filename.replace(/[^\w.@-]+/g, "_");
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objectUrl);
    return true;
  } catch {
    return false;
  }
}

// Criterios de gate (SYS-69).

/** Controles automáticos que puede nombrar un criterio (D-537); lectura tolerante: `null` si falla. */
export async function getLifecycleControls(): Promise<LifecycleControlMeta[] | null> {
  const body = await getJson<{ controls?: LifecycleControlMeta[] }>(`${BASE}/lifecycle/controls`);
  return Array.isArray(body?.controls) ? body.controls : null;
}

/**
 * Etapas, gates y criterios evaluados de `name@version`, con sus confirmaciones y su historial (D-536..D-539).
 * `campaignId` tiene que ser el mismo que el de `/verdict`, o el panel y el rail pueden no coincidir. Cuesta
 * lo mismo que un veredicto.
 */
export function getGateCriteria(
  name: string,
  version: string,
  campaignId: string | null = null,
): Promise<GateCriteriaResponse> {
  return readOrThrow(`${systemUrl(name, version, "gate-criteria")}${queryOf({ campaign_id: campaignId })}`);
}

/**
 * Una persona confirma un criterio con evidencia (D-537). 409 `criterio_ya_confirmado`, `baseline_retirada`;
 * 422 `criterio_sin_evidencia`, `criterio_automatico`, `evidencia_ambigua`, `evidencia_inexistente`,
 * `riesgo_aceptado_no_es_evidencia`, `nota_demasiado_larga`.
 */
export async function confirmGateCriterion(
  name: string,
  version: string,
  gateId: string,
  criterionId: string,
  fields: LifecycleEvidenceInput & { nota?: string | null },
): Promise<HumanWriteResult<GateCriterionConfirmation>> {
  return humanWrite(
    await fetchWithAuth(systemUrl(name, version, "gate-criteria", gateId, criterionId, "confirm"), {
      method: "POST",
      body: evidenceForm({ nota: fields.nota }, fields),
    }),
  );
}

/** Revoca la confirmación vigente de un criterio. 409 `sin_confirmacion_vigente`; 422 `revocacion_sin_motivo`. */
export async function revokeGateCriterion(
  name: string,
  version: string,
  gateId: string,
  criterionId: string,
  motivo: string,
): Promise<HumanWriteResult<GateCriterionRevocation>> {
  return humanWrite(await postJson(systemUrl(name, version, "gate-criteria", gateId, criterionId, "revoke"), { motivo }));
}

// Configuración as-built (SYS-70).

/**
 * Unidades construidas con sus mediciones y desviaciones. La comparación sólo viene si se pide `unitId` o
 * `compareVersion` (D-540): sin ellos `referencia_original` es `null`.
 */
export function getAsBuilt(
  name: string,
  opts: { unitId?: string | null; compareVersion?: string | null } = {},
): Promise<AsBuiltViewResponse> {
  const query = queryOf({ unit_id: opts.unitId, compare_version: opts.compareVersion });
  return readOrThrow(`${systemUrl(name, "as-built")}${query}`);
}

/** Da de alta una unidad contra la baseline aprobada que la autoriza. 409 `baseline_no_aprobada`, `unidad_duplicada`. */
export async function registerAsBuiltUnit(
  name: string,
  body: {
    unit_id: string;
    node_id: string;
    baseline_version: string;
    numero_serie?: string | null;
    lote?: string | null;
    /** `AAAA-MM-DD`; sin ella, la de ahora. */
    fecha?: string | null;
    nota?: string | null;
  },
): Promise<HumanWriteResult<AsBuiltUnitEntry>> {
  // Supuesto 26-07: los argumentos de `as_built.register_unit`.
  return humanWrite(
    await postJson(systemUrl(name, "as-built", "units"), {
      unit_id: body.unit_id,
      node_id: body.node_id,
      baseline_version: body.baseline_version,
      numero_serie: textOrNull(body.numero_serie),
      lote: textOrNull(body.lote),
      fecha: textOrNull(body.fecha),
      nota: textOrNull(body.nota),
    }),
  );
}

/** Compara una unidad con la baseline que la autorizó y, si se pide, con otra al lado (D-540). */
export function compareAsBuiltUnit(
  name: string,
  unitId: string,
  compareVersion: string | null = null,
): Promise<AsBuiltComparisonResponse> {
  const query = queryOf({ compare_version: compareVersion });
  return readOrThrow(`${systemUrl(name, "as-built", "units", unitId, "compare")}${query}`);
}

/** Registra una medición con su evidencia. 422 `sin_evidencia`, `unidad_invalida`, `valor_no_finito`. */
export async function recordAsBuiltMeasurement(
  name: string,
  unitId: string,
  fields: LifecycleEvidenceInput & {
    nombre: string;
    valor: number;
    unidad: string;
    descripcion?: string | null;
    fecha?: string | null;
  },
): Promise<HumanWriteResult<AsBuiltMeasurementEntry>> {
  // Supuesto 26-07: los argumentos de `as_built.record_measurement`.
  const { nombre, valor, unidad, descripcion, fecha } = fields;
  return humanWrite(
    await fetchWithAuth(systemUrl(name, "as-built", "units", unitId, "measurements"), {
      method: "POST",
      body: evidenceForm({ nombre, valor, unidad, descripcion, fecha }, fields),
    }),
  );
}

/** Registra una desviación de una unidad; la evidencia es opcional al abrirla. 409 `desviacion_duplicada`. */
export async function logAsBuiltDeviation(
  name: string,
  unitId: string,
  fields: LifecycleEvidenceInput & {
    deviation_id: string;
    campo: string;
    esperado: string | number;
    real: string | number;
    justificacion?: string | null;
    ref_ids?: readonly string[];
    fecha?: string | null;
  },
): Promise<HumanWriteResult<AsBuiltDeviationEntry>> {
  // Supuesto 26-07: los argumentos de `as_built.log_deviation`.
  const { deviation_id, campo, esperado, real, justificacion, ref_ids, fecha } = fields;
  return humanWrite(
    await fetchWithAuth(systemUrl(name, "as-built", "units", unitId, "deviations"), {
      method: "POST",
      body: evidenceForm({ deviation_id, campo, esperado, real, justificacion, ref_ids, fecha }, fields),
    }),
  );
}

/**
 * Resuelve una desviación con justificación y evidencia. Si cambia el diseño aprobado (`requiere_cambio_diseno`)
 * hace falta `cr_id`: si esa solicitud de cambio ya existe se enlaza y, si no, se registra con `cr_titulo`
 * (D-541). 409 `desviacion_ya_resuelta`, `solicitud_duplicada`; 422 `resolucion_requiere_ecr`,
 * `resolucion_sin_justificacion`, `sin_evidencia`.
 */
export async function resolveAsBuiltDeviation(
  name: string,
  deviationId: string,
  fields: LifecycleEvidenceInput & {
    estado: Exclude<AsBuiltDeviationState, "abierta">;
    justificacion: string;
    requiere_cambio_diseno?: boolean;
    cr_id?: string | null;
    cr_titulo?: string | null;
    fecha?: string | null;
  },
): Promise<HumanWriteResult<AsBuiltResolutionEntry>> {
  // Supuesto 26-07: los argumentos de `as_built.resolve_deviation`.
  const { estado, justificacion, requiere_cambio_diseno = false, fecha } = fields;
  // El servidor rechaza una solicitud citada en una resolución que no cambia el diseño.
  const { cr_id, cr_titulo } = requiere_cambio_diseno ? fields : { cr_id: null, cr_titulo: null };
  return humanWrite(
    await fetchWithAuth(systemUrl(name, "as-built", "deviations", deviationId, "resolve"), {
      method: "POST",
      body: evidenceForm({ estado, justificacion, requiere_cambio_diseno, cr_id, cr_titulo, fecha }, fields),
    }),
  );
}

// Entrega, incidencias, mantenimiento y retiro (SYS-71).

/** Entregas, incidencias, mantenimiento y retiro; con `unitId`, lo de esa unidad y lo que no es de ninguna. */
export function getOperations(name: string, unitId: string | null = null): Promise<OperationsViewResponse> {
  return readOrThrow(`${systemUrl(name, "operations")}${queryOf({ unit_id: unitId })}`);
}

/** Punto que una persona añade a la lista de una unidad, además de los de su baseline. */
export interface DeliveryExtraItem {
  id: string;
  titulo: string;
  obligatorio?: boolean;
  ref_ids?: string[];
  descripcion?: string;
  owner?: string | null;
}

/** Inicia la lista de entrega de una unidad (D-542); una que quedó sin puntos admite otra alta. 409 `entrega_ya_inicializada`, `entrega_item_duplicado`. */
export async function initDeliveryChecklist(
  name: string,
  unitId: string,
  extraItems: readonly DeliveryExtraItem[] = [],
): Promise<HumanWriteResult<SystemLedgerEntry>> {
  const extra_items = extraItems.map((item) => ({ ...item, owner: textOrNull(item.owner) }));
  return humanWrite(await postJson(systemUrl(name, "deliveries", unitId, "init"), { extra_items }));
}

/** Confirma un punto con responsable y evidencia. 409 `entrega_ya_cerrada`; 422 `entrega_sin_responsable`, `sin_evidencia`. */
export async function confirmDeliveryItem(
  name: string,
  unitId: string,
  itemId: string,
  fields: LifecycleEvidenceInput & {
    responsable: string;
    estado?: Exclude<DeliveryItemState, "pendiente">;
    nota?: string | null;
  },
): Promise<HumanWriteResult<SystemLedgerEntry>> {
  const { responsable, estado = "cumplido", nota } = fields;
  return humanWrite(
    await fetchWithAuth(systemUrl(name, "deliveries", unitId, "items", itemId, "confirm"), {
      method: "POST",
      body: evidenceForm({ responsable, estado, nota }, fields),
    }),
  );
}

/**
 * Cierra la lista de entrega; los puntos opcionales abiertos se quedan como estaban (D-542). 409
 * `entrega_ya_cerrada`; 422 `entrega_sin_items`, `entrega_obligatorios_pendientes`.
 */
export async function closeDeliveryChecklist(
  name: string,
  unitId: string,
  nota: string | null = null,
): Promise<HumanWriteResult<SystemLedgerEntry>> {
  return humanWrite(await postJson(systemUrl(name, "deliveries", unitId, "close"), { nota: textOrNull(nota) }));
}

/**
 * Abre una incidencia; los modos y los requisitos pueden faltar (D-543). 409 `incidencia_duplicada`; 422
 * `incidencia_invalida` (severidad), `nodo_inexistente`, `modo_inexistente`, `requisito_inexistente`.
 */
export async function openOperationalIncident(
  name: string,
  body: {
    incident_id: string;
    titulo: string;
    descripcion?: string | null;
    severidad: IncidentSeverity;
    unit_id?: string | null;
    node_ids?: readonly string[];
    mode_ids?: readonly string[];
    requirement_ids?: readonly string[];
    ref_ids?: readonly string[];
    responsable?: string | null;
    fecha?: string | null;
  },
): Promise<HumanWriteResult<SystemLedgerEntry>> {
  // Supuesto 26-07: los argumentos de `operations.open_incident`.
  return humanWrite(
    await postJson(systemUrl(name, "incidents"), {
      incident_id: body.incident_id,
      titulo: body.titulo,
      descripcion: textOrNull(body.descripcion),
      severidad: body.severidad,
      unit_id: textOrNull(body.unit_id),
      node_ids: body.node_ids ?? [],
      mode_ids: body.mode_ids ?? [],
      requirement_ids: body.requirement_ids ?? [],
      ref_ids: body.ref_ids ?? [],
      responsable: textOrNull(body.responsable),
      fecha: textOrNull(body.fecha),
    }),
  );
}

/**
 * Cambia una incidencia abierta: sólo viajan los campos que se pasan, y los modos y requisitos se suman a los que
 * tenía. Cerrarla va por `closeOperationalIncident` (D-543). 409 `incidencia_ya_cerrada`,
 * `incidencia_transicion_invalida`.
 */
export async function updateOperationalIncident(
  name: string,
  incidentId: string,
  body: {
    estado?: Exclude<IncidentState, "cerrado">;
    mode_ids?: readonly string[];
    requirement_ids?: readonly string[];
    responsable?: string | null;
    nota?: string | null;
  },
): Promise<HumanWriteResult<SystemLedgerEntry>> {
  // Supuesto 26-07: los argumentos de `operations.update_incident`.
  const payload: Record<string, unknown> = {};
  if (body.estado) payload.estado = body.estado;
  if (body.mode_ids) payload.mode_ids = body.mode_ids;
  if (body.requirement_ids) payload.requirement_ids = body.requirement_ids;
  if (body.responsable !== undefined) payload.responsable = textOrNull(body.responsable);
  if (body.nota !== undefined) payload.nota = textOrNull(body.nota);
  return humanWrite(await patchJson(systemUrl(name, "incidents", incidentId), payload));
}

/**
 * Cierra una incidencia con responsable, acción y evidencia, y con sus modos y requisitos o el motivo por el que
 * no aplican (D-543). 409 `incidencia_ya_cerrada`; 422 `incidencia_sin_modos`, `incidencia_sin_requisitos`,
 * `cierre_sin_responsable`, `cierre_sin_accion`, `cierre_sin_evidencia`.
 */
export async function closeOperationalIncident(
  name: string,
  incidentId: string,
  fields: LifecycleEvidenceInput & {
    responsable: string;
    accion_realizada: string;
    mode_ids?: readonly string[];
    requirement_ids?: readonly string[];
    justificacion_sin_modos?: string | null;
    justificacion_sin_requisitos?: string | null;
    fecha?: string | null;
  },
): Promise<HumanWriteResult<SystemLedgerEntry>> {
  // Supuesto 26-07: los argumentos de `operations.close_incident`.
  const {
    responsable,
    accion_realizada,
    mode_ids,
    requirement_ids,
    justificacion_sin_modos,
    justificacion_sin_requisitos,
    fecha,
  } = fields;
  const datos = {
    responsable,
    accion_realizada,
    mode_ids,
    requirement_ids,
    justificacion_sin_modos,
    justificacion_sin_requisitos,
    fecha,
  };
  return humanWrite(
    await fetchWithAuth(systemUrl(name, "incidents", incidentId, "close"), {
      method: "POST",
      body: evidenceForm(datos, fields),
    }),
  );
}

/** Alta de una tarea; necesita al menos un componente del árbol (`tarea_sin_componente`, D-543). */
export interface LifecycleTaskInput {
  task_id: string;
  nombre: string;
  node_ids: readonly string[];
  unit_id?: string | null;
  descripcion?: string | null;
  responsable?: string | null;
}

/** Cambio de una tarea abierta: sólo viajan los campos que se pasan. */
export interface LifecycleTaskUpdate {
  /** Darla por hecha va por su cierre, con evidencia. */
  estado?: "en_curso" | "bloqueado";
  responsable?: string | null;
  nota?: string | null;
}

/** Cierre de una tarea: responsable, acción realizada y evidencia. */
export type LifecycleTaskClosure = LifecycleEvidenceInput & {
  responsable: string;
  accion_realizada: string;
  fecha?: string | null;
};

type TaskKind = "maintenance" | "disposal";

// Supuesto 26-07 en las tres: los argumentos de `operations.register_task`, `update_task` y `close_task`.
async function registerTask(
  name: string,
  kind: TaskKind,
  body: LifecycleTaskInput,
  propio: Record<string, string | null>,
): Promise<HumanWriteResult<SystemLedgerEntry>> {
  return humanWrite(
    await postJson(systemUrl(name, kind), {
      task_id: body.task_id,
      nombre: body.nombre,
      node_ids: body.node_ids,
      unit_id: textOrNull(body.unit_id),
      descripcion: textOrNull(body.descripcion),
      responsable: textOrNull(body.responsable),
      ...propio,
    }),
  );
}

async function updateTask(
  name: string,
  kind: TaskKind,
  taskId: string,
  body: LifecycleTaskUpdate,
): Promise<HumanWriteResult<SystemLedgerEntry>> {
  const payload: Record<string, unknown> = {};
  if (body.estado) payload.estado = body.estado;
  if (body.responsable !== undefined) payload.responsable = textOrNull(body.responsable);
  if (body.nota !== undefined) payload.nota = textOrNull(body.nota);
  return humanWrite(await patchJson(systemUrl(name, kind, taskId), payload));
}

async function closeTask(
  name: string,
  kind: TaskKind,
  taskId: string,
  fields: LifecycleTaskClosure,
): Promise<HumanWriteResult<SystemLedgerEntry>> {
  const { responsable, accion_realizada, fecha } = fields;
  return humanWrite(
    await fetchWithAuth(systemUrl(name, kind, taskId, "close"), {
      method: "POST",
      body: evidenceForm({ responsable, accion_realizada, fecha }, fields),
    }),
  );
}

/** Registra una tarea de mantenimiento. 409 `tarea_duplicada`; 422 `tarea_sin_componente`, `tarea_nodo_inexistente`. */
export function registerMaintenanceTask(name: string, body: LifecycleTaskInput & { intervalo?: string | null }) {
  return registerTask(name, "maintenance", body, { intervalo: textOrNull(body.intervalo) });
}

/** Cambia el estado, el responsable o la nota de una tarea de mantenimiento abierta. 409 `tarea_ya_cerrada`. */
export function updateMaintenanceTask(name: string, taskId: string, body: LifecycleTaskUpdate) {
  return updateTask(name, "maintenance", taskId, body);
}

/** Cierra una tarea de mantenimiento. 422 `cierre_sin_responsable`, `cierre_sin_accion`, `cierre_sin_evidencia`. */
export function closeMaintenanceTask(name: string, taskId: string, fields: LifecycleTaskClosure) {
  return closeTask(name, "maintenance", taskId, fields);
}

/** Registra una tarea de retiro; mismas reglas que una de mantenimiento. */
export function registerDisposalTask(name: string, body: LifecycleTaskInput & { normativa?: string | null }) {
  return registerTask(name, "disposal", body, { normativa: textOrNull(body.normativa) });
}

/** Cambia el estado, el responsable o la nota de una tarea de retiro abierta. 409 `tarea_ya_cerrada`. */
export function updateDisposalTask(name: string, taskId: string, body: LifecycleTaskUpdate) {
  return updateTask(name, "disposal", taskId, body);
}

/** Cierra una tarea de retiro; mismas reglas que una de mantenimiento. */
export function closeDisposalTask(name: string, taskId: string, fields: LifecycleTaskClosure) {
  return closeTask(name, "disposal", taskId, fields);
}

// Especificaciones a proveedor (SYS-72).

/** Especificaciones emitidas y sus brechas; los filtros acotan también el `resumen`. */
export function getSupplierSpecs(
  name: string,
  filters: { specId?: string | null; nodeId?: string | null } = {},
): Promise<SupplierSpecsViewResponse> {
  const query = queryOf({ spec_id: filters.specId, node_id: filters.nodeId });
  return readOrThrow(`${systemUrl(name, "supplier-specs")}${query}`);
}

/**
 * Alcance de una hoja antes de emitir: requisitos asignados y derivados e interfaces, cada uno con su fuente
 * (D-544). 404 `baseline_inexistente`; 422 `especificacion_nodo_no_hoja`, `asignacion_no_disponible`,
 * `asignacion_ambigua`.
 */
export function previewSupplierLeafScope(name: string, version: string, nodeId: string): Promise<SupplierScopePreview> {
  return readOrThrow(systemUrl(name, version, "supplier-specs", "preview", nodeId));
}

/**
 * Emite una revisión inmutable de `specId` y devuelve su vista (D-546). Sin `selected_item_keys` entra todo el
 * alcance. 409 `revision_sin_cambios`, `revision_concurrente`, `especificacion_de_otro_nodo`,
 * `especificacion_de_otro_proveedor`; 422 `especificacion_sin_alcance`, `item_fuera_de_alcance`.
 */
export async function emitSupplierSpecRevision(
  name: string,
  specId: string,
  body: {
    node_id: string;
    version: string;
    proveedor: string;
    selected_item_keys?: readonly string[] | null;
    descripcion?: string;
    nota?: string;
  },
): Promise<HumanWriteResult<SupplierRevisionView>> {
  // Supuesto 26-07: los argumentos de `supplier_specs.emit_revision`.
  return humanWrite(
    await postJson(systemUrl(name, "supplier-specs", specId, "emit"), {
      node_id: body.node_id,
      version: body.version,
      proveedor: body.proveedor,
      selected_item_keys: body.selected_item_keys ?? null,
      descripcion: body.descripcion ?? "",
      nota: body.nota ?? "",
    }),
  );
}

/** Una revisión emitida con su matriz; una anterior se lee como se quedó (D-546). */
export function getSupplierSpecRevision(name: string, specId: string, revision: number): Promise<SupplierRevisionView> {
  return readOrThrow(systemUrl(name, "supplier-specs", specId, "revisions", revision));
}

/** Registra lo que declara el proveedor de una fila; no toca el dictamen interno (D-545). 409 `revision_superada`. */
export async function recordSupplierDeclaration(
  name: string,
  specId: string,
  revision: number,
  body: {
    item_key: string;
    estado: SupplierDeclarationState;
    comentario?: string;
    referencia_documento?: string;
    /** Fecha de la respuesta (ISO 8601); sin ella, la del registro. */
    fecha?: string | null;
  },
): Promise<HumanWriteResult<SupplierLedgerEntry>> {
  // Supuesto 26-07: los argumentos de `supplier_specs.record_supplier_declaration`.
  return humanWrite(
    await postJson(systemUrl(name, "supplier-specs", specId, "revisions", revision, "declarations"), {
      item_key: body.item_key,
      estado: body.estado,
      comentario: body.comentario ?? "",
      referencia_documento: body.referencia_documento ?? "",
      fecha: textOrNull(body.fecha),
    }),
  );
}

/**
 * Registra el dictamen interno de una fila; sólo `pendiente` va sin evidencia (D-545). 409 `revision_superada`;
 * 422 `dictamen_sin_evidencia`, `evidencia_ambigua`, `riesgo_aceptado_no_es_evidencia`.
 */
export async function recordSupplierInternalVerdict(
  name: string,
  specId: string,
  revision: number,
  fields: LifecycleEvidenceInput & {
    item_key: string;
    estado: SupplierVerdictState;
    nota?: string | null;
    fecha?: string | null;
  },
): Promise<HumanWriteResult<SupplierLedgerEntry>> {
  // Supuesto 26-07: los argumentos de `supplier_specs.record_internal_verdict`.
  const { item_key, estado, nota, fecha } = fields;
  return humanWrite(
    await fetchWithAuth(systemUrl(name, "supplier-specs", specId, "revisions", revision, "verdicts"), {
      method: "POST",
      body: evidenceForm({ item_key, estado, nota, fecha }, fields),
    }),
  );
}

/** Descarga en PDF la revisión emitida de una especificación (D-547). */
export function downloadSupplierSpecPdf(name: string, specId: string, revision: number): Promise<boolean> {
  return saveBlob(
    systemUrl(name, "supplier-specs", specId, "revisions", revision, "pdf"),
    `${name}_${specId}_rev${revision}.pdf`,
  );
}

/** Descarga en CSV la matriz de cumplimiento de una revisión (D-547). */
export function downloadSupplierMatrixCsv(name: string, specId: string, revision: number): Promise<boolean> {
  return saveBlob(
    systemUrl(name, "supplier-specs", specId, "revisions", revision, "csv"),
    `${name}_${specId}_rev${revision}.csv`,
  );
}

/** Registro del que se descarga un fichero de evidencia. */
export type LifecycleEvidenceArea =
  | "as-built"
  | "deliveries"
  | "incidents"
  | "maintenance"
  | "disposal"
  | "supplier-specs"
  | "gate-criteria";

/**
 * Descarga el fichero `sha256` de un registro (`…/blobs/{sha256}`). `version` sólo hace falta en `gate-criteria`,
 * que es de una baseline. Sólo vale para una evidencia `fichero`: una referencia vive en otro registro. El
 * nombre es fijo: el original lo puso quien la subió.
 */
export async function downloadEvidenceBlob(
  name: string,
  area: LifecycleEvidenceArea,
  sha256: string,
  version?: string,
): Promise<boolean> {
  if (area === "gate-criteria" && !version) return false;
  const base = area === "gate-criteria" && version ? systemUrl(name, version, area) : systemUrl(name, area);
  return saveBlob(`${base}/blobs/${encodeURIComponent(sha256)}`, `evidencia-${area}-${sha256.slice(0, 12)}`);
}

// ── Caché de resúmenes de veredicto para el catálogo ─────────────────────────

// Memoria del proceso del navegador, sin persistencia (T-17-09). Clave
// `"name@version#sha256#campaign_id:estado"`: cambia sola si la baseline o la campaña cambian.
const verdictSummaries = new Map<string, VerdictSummary>();

export function rememberVerdictSummary(key: string, summary: VerdictSummary): void {
  verdictSummaries.set(key, summary);
}

export function getVerdictSummary(key: string): VerdictSummary | undefined {
  return verdictSummaries.get(key);
}
