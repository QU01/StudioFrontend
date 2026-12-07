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
  EvidenceEntry,
  ExternalBlobInfo,
  ExternalSignatureConfirm,
  ExternalSignatureGroupPreview,
  ExternalSignaturesResponse,
  Finding,
  HookIoResponse,
  ImpactPreflight,
  ImpactResponse,
  IterationSummary,
  LaunchRequest,
  MigrateSpecResponse,
  MirrorVersion,
  MultipointCampaignBundle,
  MultipointCampaignPlan,
  MultipointCampaignRequest,
  MultipointCampaignStatus,
  MultipointLaunchRequest,
  MultipointLaunchResponse,
  N2Response,
  PublishSuccess,
  ReqifApplyRequest,
  ReqifApplyResult,
  ReqifProposal,
  RiskEventEntry,
  RiskEventRequest,
  SysmlCoverage,
  SystemDraftRecord,
  SystemSchemaResponse,
  SystemSpecJson,
  SystemValidationResponse,
  SystemVersionResponse,
  TraceViewResponse,
  ValidateResponse,
  ValidationEntry,
  Verdict,
  WaiverEntry,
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

export type PublishSystemResult =
  | { ok: true; data: PublishSuccess }
  | { validationErrors: Finding[]; warnings: Finding[] }
  | { conflict: { code: "version_existente" | "conflicto" | "firma_externa_obsoleta"; detail: string } };

/**
 * Publica `name@version` inmutable. 409 por versión existente o por corrupción del registro.
 *
 * `options.externalSignatures` firma los grupos externos nuevos o cambiados (D-451) y viaja como
 * `external_signatures`, sin autor (sale del JWT). Las dos respuestas de firma del Plan 22-04 no se
 * pierden: 409 `firma_externa_obsoleta` (un grupo cambió tras confirmarlo) es
 * `conflict.code === "firma_externa_obsoleta"`, y 422 `firma_externa_incompleta` llega como `Finding`
 * dentro de `validationErrors`.
 */
export async function publishSystem(
  input: {
    name: string;
    version: string;
    spec: SystemSpecJson;
  },
  options: { externalSignatures?: ExternalSignatureConfirm[]; baseVersion?: string | null } = {},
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
  const res = await postJson(`${BASE}/publish`, body);
  if (res.status === 422) {
    const d = await readDetail(res);
    return { validationErrors: d.errors, warnings: d.warnings };
  }
  if (res.status === 409) {
    const d = await readDetail(res);
    if (d.errors[0]?.regla === "firma_externa_obsoleta") {
      return { conflict: { code: "firma_externa_obsoleta", detail: d.errors[0].mensaje } };
    }
    const detail = d.text ?? d.errors[0]?.mensaje ?? "";
    const code = detail.includes("ya está publicado") ? "version_existente" : "conflicto";
    return { conflict: { code, detail } };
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
