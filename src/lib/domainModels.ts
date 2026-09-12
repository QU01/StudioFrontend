// Cliente del registry de Modelos de Dominio (D-45/D-46/D-39/D-50).
//
// Espejo EXACTO del patrón de `lib/designers.ts`:
//   - token-gate con getAccessToken (tolerante: sin token → [] / null)
//   - todas las llamadas vía fetchWithAuth (Bearer + refresh 401)
//   - unión discriminada para publish (200 / 422 / 409) — gate de validación visible
//
// NUNCA se redefine el JSON Schema en el cliente (D-39): el editor se genera de
// getDomainModelSchema(). El backend es la única autoridad del esquema y de la
// validación (el ValidationPanel compartido pinta los errores {campo, regla, mensaje}).

import { fetchWithAuth, getAccessToken } from "./auth";
import { API_BASE } from "./api";
import type { ValidationError } from "./designers";
import {
  DomainModelApiError,
  classifyBackendDetail,
  type DomainModelErrorCode,
} from "./domainModelErrors";

export type { ValidationError };

// ── Spec tipada (espejo de app/domain_models/spec.py — D-45/D-46) ─────────────

export interface VarSpec {
  nombre: string;
  unidad: string;
  min: number;
  max: number;
}

export interface QoISpec {
  nombre: string;
  unidad?: string;
  transform: "none" | "log";
}

export interface ConstraintSpec {
  nombre: string;
  descripcion?: string;
  unidad?: string | null;
}

export interface FidelityLevel {
  nombre: string;
  costo: "barato" | "caro";
  descripcion?: string;
}

/** Defaults del motor de ML editables por el autor (D-50, overridables por corrida). */
export interface MLDefaults {
  surrogate_family: "deep_ensemble" | "automl";
  ensemble_k: number;
  backend: "core" | "physicsnemo";
}

export interface DomainModelSpec {
  dm_schema_version: "1.0";
  dominio: string;
  descripcion?: string;
  theta_vars: VarSpec[];
  qois: QoISpec[];
  constraints: ConstraintSpec[];
  fidelity_ladder: FidelityLevel[];
  envelope: Record<string, number[]>;
  forward_src: string;
  features_src?: string | null;
  residual_spec?: Record<string, unknown> | null;
  ml_defaults: MLDefaults;
  metadatos?: Record<string, unknown>;
}

// ── Contrato del schema del backend (D-39: la única verdad del esquema) ───────

export interface DomainModelSchema {
  schema: Record<string, unknown>;
  dm_schema_version: string;
}

// ── Fila del índice de disco (list_domain_models — una por name@version) ──────

export interface DomainModelIndexEntry {
  name: string;
  version: string;
  sha256: string;
  path?: string;
  dm_schema_version?: string;
  dominio?: string;
  /** Procedencia Phy (08-29/08-28): id del modelo Phy del que deriva el spec, si aplica. */
  phy_adapter?: string;
  /** Nombre legible del modelo Phy (ausente en phyrp@1.0.0 por byte-exactitud). */
  phy_model_name?: string;
}

/** Modelo de Dominio agrupado por nombre (varias versiones inmutables). */
export interface DomainModelGroup {
  name: string;
  dominio: string;
  versions: DomainModelIndexEntry[];
}

/** Detalle de una versión concreta (GET /{name}/{version}). */
export interface DomainModelVersionDetail {
  name: string;
  version: string;
  spec: DomainModelSpec;
  sha256: string;
}

/** Metadata de una plantilla first-party (GET /templates — D-47). */
export interface DomainModelTemplate {
  id: string;
  nombre: string;
  descripcion: string;
  dominio: string;
}

// ── Resultado discriminado de publish (200 / 422 / 409) ───────────────────────

export interface PublishSuccess {
  status: "published" | "duplicate";
  name: string;
  version: string;
  sha256: string;
  path?: string | null;
}

/** A failure carrying a translatable code plus the raw backend text (D-i18n-err). */
export interface DomainModelFailure {
  code: DomainModelErrorCode;
  detail: string;
}

export type PublishResult =
  | { ok: true; data: PublishSuccess }
  | { validationErrors: ValidationError[] }
  | { conflict: DomainModelFailure };

// ── Schema (FastAPI — D-39) ────────────────────────────────────────────────────

/** JSON Schema del spec del Modelo de Dominio. Jamás redefinirlo aquí (D-39). */
export async function getDomainModelSchema(): Promise<DomainModelSchema | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/domain-models/schema`);
    if (!res.ok) return null;
    return (await res.json()) as DomainModelSchema;
  } catch {
    return null;
  }
}

// ── Listado (FastAPI — índice de disco, D-30) ─────────────────────────────────

/** Lista el índice de disco crudo (una fila por name@version). Tolerante → []. */
export async function listDomainModelEntries(): Promise<DomainModelIndexEntry[]> {
  if (!getAccessToken()) return [];
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/domain-models/`);
    if (!res.ok) return [];
    const body = (await res.json()) as { domain_models?: DomainModelIndexEntry[] };
    const list = body?.domain_models;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * Lista Modelos de Dominio AGRUPADOS por nombre (la vista de registro muestra una
 * card por modelo, con su conjunto de versiones inmutables). Ordena versiones por
 * semver ascendente best-effort; el nombre agrupa.
 */
export async function listDomainModels(): Promise<DomainModelGroup[]> {
  const entries = await listDomainModelEntries();
  const byName = new Map<string, DomainModelGroup>();
  for (const e of entries) {
    let group = byName.get(e.name);
    if (!group) {
      group = { name: e.name, dominio: e.dominio ?? "—", versions: [] };
      byName.set(e.name, group);
    }
    group.versions.push(e);
    if (e.dominio) group.dominio = e.dominio;
  }
  for (const group of byName.values()) {
    group.versions.sort((a, b) => compareSemver(a.version, b.version));
  }
  return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
}

/** Compara dos semver best-effort (fallback lexicográfico ante formatos raros). */
export function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10));
  const pb = b.split(".").map((n) => Number.parseInt(n, 10));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = pa[i];
    const nb = pb[i];
    if (Number.isNaN(na) || Number.isNaN(nb)) return a.localeCompare(b);
    if (na !== nb) return na - nb;
  }
  return 0;
}

// ── Detalle de versión (FastAPI GET /{name}/{version}) ────────────────────────

/** Spec + sha256 de una versión concreta (404 → null). El editor genera del schema. */
export async function getDomainModelVersion(
  name: string,
  version: string,
): Promise<DomainModelVersionDetail | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(
      `${API_BASE}/api/domain-models/${encodeURIComponent(name)}/${encodeURIComponent(version)}`,
    );
    if (!res.ok) return null;
    return (await res.json()) as DomainModelVersionDetail;
  } catch {
    return null;
  }
}

// ── Publicación inmutable (FastAPI — D-40/D-37) ───────────────────────────────

/**
 * Publica un Modelo de Dominio como `name@version` inmutable. Unión discriminada:
 *   - 200 → { ok, data }
 *   - 422 → { validationErrors } (gate visible en el ValidationPanel, D-40)
 *   - 409 → { conflict } (inmutabilidad — subir versión, D-37)
 */
export async function publishDomainModel(
  name: string,
  version: string,
  spec: DomainModelSpec,
): Promise<PublishResult> {
  const res = await fetchWithAuth(`${API_BASE}/api/domain-models/publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, version, spec }),
  });

  if (res.status === 422) {
    const body = await res.json().catch(() => ({}));
    const errors = (body?.detail?.errors ?? []) as ValidationError[];
    return { validationErrors: Array.isArray(errors) ? errors : [] };
  }

  if (res.status === 409) {
    const body = await res.json().catch(() => ({}));
    const detail = typeof body?.detail === "string" ? body.detail : "";
    return { conflict: { code: classifyBackendDetail(409, detail), detail } };
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail = typeof body?.detail === "string" ? body.detail : "";
    throw new DomainModelApiError(
      classifyBackendDetail(res.status, detail, "publishFailed"),
      detail,
    );
  }

  const data = (await res.json()) as PublishSuccess;
  return { ok: true, data };
}

// ── Eliminar (FastAPI — borra todas las versiones) ────────────────────────────

/** Borra todas las versiones de un Modelo de Dominio del registry de disco. */
export async function removeDomainModel(name: string): Promise<number> {
  const res = await fetchWithAuth(
    `${API_BASE}/api/domain-models/${encodeURIComponent(name)}`,
    { method: "DELETE" },
  );
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail = typeof body?.detail === "string" ? body.detail : "";
    throw new DomainModelApiError(
      classifyBackendDetail(res.status, detail, "deleteFailed"),
      detail,
    );
  }
  const body = (await res.json().catch(() => ({}))) as { deleted_versions?: number };
  return body.deleted_versions ?? 0;
}

// ── Plantillas (FastAPI — D-47) ────────────────────────────────────────────────

/** Lista la galería de plantillas first-party. Tolerante → []. */
export async function listDomainModelTemplates(): Promise<DomainModelTemplate[]> {
  if (!getAccessToken()) return [];
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/domain-models/templates`);
    if (!res.ok) return [];
    const body = (await res.json()) as { templates?: DomainModelTemplate[] };
    return Array.isArray(body?.templates) ? body.templates : [];
  } catch {
    return [];
  }
}

/**
 * Instancia una plantilla como artefacto editable (D-47). Pasa por los MISMOS gates
 * que publish (semver/validación/conflicto). Unión discriminada idéntica a publish;
 * 404 (plantilla desconocida) → conflict con mensaje accionable.
 */
export async function instantiateTemplate(
  templateId: string,
  name: string,
  version: string,
): Promise<PublishResult> {
  const res = await fetchWithAuth(
    `${API_BASE}/api/domain-models/templates/${encodeURIComponent(templateId)}/instantiate`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, version }),
    },
  );

  if (res.status === 422) {
    const body = await res.json().catch(() => ({}));
    const errors = (body?.detail?.errors ?? []) as ValidationError[];
    return { validationErrors: Array.isArray(errors) ? errors : [] };
  }

  if (res.status === 409) {
    const body = await res.json().catch(() => ({}));
    const detail = typeof body?.detail === "string" ? body.detail : "";
    return { conflict: { code: classifyBackendDetail(409, detail), detail } };
  }

  // A 404 here means the template id is unknown (router L154). It is a
  // conflict-shaped outcome for the caller: actionable, not a thrown error.
  if (res.status === 404) {
    const body = await res.json().catch(() => ({}));
    const detail = typeof body?.detail === "string" ? body.detail : "";
    return { conflict: { code: classifyBackendDetail(404, detail), detail } };
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail = typeof body?.detail === "string" ? body.detail : "";
    throw new DomainModelApiError(
      classifyBackendDetail(res.status, detail, "instantiateFailed"),
      detail,
    );
  }

  const data = (await res.json()) as PublishSuccess;
  return { ok: true, data };
}

// ── Evaluación (banco de pruebas — POST /{name}/{version}/evaluate) ───────────

/** Un record devuelto por el hook forward, enriquecido por el backend. */
export interface EvaluateRecord {
  [qoi: string]: unknown;
  /** Márgenes graduados, uno por restricción declarada (g ≤ 0 ⇔ factible). */
  g: number[];
  /** Etiqueta de procedencia del valor (analítico, cfd, cfd_unavailable…). */
  source: string;
  /** Derivada por el backend a partir de `g` — la UI no reimplementa la regla. */
  feasible: boolean;
}

export interface EvaluateResponse {
  records: EvaluateRecord[];
  degradation: { requested: string; reason: string } | null;
  stdout: string;
  stderr: string;
  fidelity: string;
  theta_names: string[];
  qoi_names: string[];
  constraint_names: string[];
}

export type EvaluateResult =
  | { ok: true; data: EvaluateResponse }
  | { validationErrors: ValidationError[] }
  | { failed: DomainModelFailure };

/**
 * Evalúa un Modelo de Dominio PUBLICADO. Unión discriminada en el mismo estilo que
 * `publishDomainModel`. La ejecución ocurre íntegramente en el sandbox del backend
 * (subproceso, 120 s) — aquí sólo viaja la matriz θ.
 */
export async function evaluateDomainModel(
  name: string,
  version: string,
  body: { thetas: number[][]; fidelity?: string; seed?: number },
): Promise<EvaluateResult> {
  if (!getAccessToken()) {
    return { failed: { code: "networkFailed", detail: "" } };
  }

  let res: Response;
  try {
    res = await fetchWithAuth(
      `${API_BASE}/api/domain-models/${encodeURIComponent(name)}/${encodeURIComponent(
        version,
      )}/evaluate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );
  } catch (err) {
    // `fetch` lanzó: no hubo respuesta en absoluto (status 0 por convención).
    return {
      failed: {
        code: classifyBackendDetail(0, ""),
        detail: err instanceof Error ? err.message : "",
      },
    };
  }

  if (res.status === 422) {
    const bodyJson = await res.json().catch(() => ({}));
    const errors = (bodyJson?.detail?.errors ?? []) as ValidationError[];
    return { validationErrors: Array.isArray(errors) ? errors : [] };
  }

  if (!res.ok) {
    const bodyJson = await res.json().catch(() => ({}));
    const detail = typeof bodyJson?.detail === "string" ? bodyJson.detail : "";
    return { failed: { code: classifyBackendDetail(res.status, detail), detail } };
  }

  return { ok: true, data: (await res.json()) as EvaluateResponse };
}

// ── Generación con QUO (POST /api/domain-model-compiler — inerte, TB-4) ───────

export interface GeneratedProposal {
  /** Candidato INERTE. `null` si el proveedor no devolvió JSON parseable. */
  candidate: DomainModelSpec | null;
  validation: ValidationError[];
  /** El código propuesto no compiló dentro del namespace guardado del sandbox. */
  sandboxErrors: ValidationError[];
  /** Procedencia asignada por el SERVIDOR — el modelo no la controla (D-90). */
  origin: string;
  verificationStatus: string;
}

export type GenerateResult =
  | { ok: true; data: GeneratedProposal }
  | { failed: DomainModelFailure };

/**
 * Pide a QUO un borrador de spec desde texto libre. El backend devuelve el
 * candidato sellado como `origin: agent` / `verification_status: inerte`; no
 * ejecuta, no persiste y no publica nada. La clave de API es la ya configurada en
 * Ajustes y nunca vuelve al cliente (D-124).
 */
export async function generateDomainModelSpec(
  text: string,
  dominio = "",
): Promise<GenerateResult> {
  if (!getAccessToken()) {
    return { failed: { code: "networkFailed", detail: "" } };
  }

  let res: Response;
  try {
    res = await fetchWithAuth(`${API_BASE}/api/domain-model-compiler`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, dominio }),
    });
  } catch (err) {
    return {
      failed: {
        code: classifyBackendDetail(0, ""),
        detail: err instanceof Error ? err.message : "",
      },
    };
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail = typeof body?.detail === "string" ? body.detail : "";
    // Un 502 mapea a `providerFailed`: el proveedor no respondió.
    return { failed: { code: classifyBackendDetail(res.status, detail), detail } };
  }

  const body = (await res.json()) as {
    candidate: DomainModelSpec | null;
    validation?: ValidationError[];
    sandbox_errors?: ValidationError[];
    origin?: string;
    verification_status?: string;
  };

  return {
    ok: true,
    data: {
      candidate: body.candidate,
      validation: Array.isArray(body.validation) ? body.validation : [],
      sandboxErrors: Array.isArray(body.sandbox_errors) ? body.sandbox_errors : [],
      origin: body.origin ?? "agent",
      verificationStatus: body.verification_status ?? "inerte",
    },
  };
}

// ── Spec esqueleto mínimo válido (flujo "Crear desde cero" del empty state) ────

/**
 * Devuelve un spec esqueleto mínimo VÁLIDO contra DomainModelSpec (Pydantic):
 * ≥1 θ, ≥1 QoI, ≥1 nivel de fidelidad 'barato', forward_src no vacío. El autor lo
 * completa en el editor y publica la primera versión.
 */
export function skeletonSpec(dominio = "mi-dominio"): DomainModelSpec {
  return {
    dm_schema_version: "1.0",
    dominio,
    descripcion: "",
    theta_vars: [{ nombre: "x", unidad: "-", min: 0, max: 1 }],
    qois: [{ nombre: "y", unidad: "", transform: "none" }],
    constraints: [],
    fidelity_ladder: [
      { nombre: "barato", costo: "barato", descripcion: "Modelo analítico rápido." },
    ],
    envelope: {},
    forward_src:
      "def forward(theta):\n    # theta: dict {nombre: valor}. Devuelve dict de QoIs.\n    return {\"y\": theta[\"x\"]}\n",
    features_src: null,
    residual_spec: null,
    ml_defaults: { surrogate_family: "deep_ensemble", ensemble_k: 5, backend: "core" },
    metadatos: {},
  };
}
