// Paquetes de Python del sandbox (ADR 0010: D-197, D-198, D-201, D-211; ARN-13; backend 11-17,
// UI 11-28).
//
// Tipos del plan de resolución que el backend enseña ANTES de instalar nada
// (`ResolutionPlan.to_payload()` y la tarjeta `package_install` de la tool de QUO), lectura
// DEFENSIVA de ese plan (llega como `Record<string, unknown>` por el WS o como JSON del REST) y
// cliente de `/api/python-packages` (Ajustes → Paquetes de Python).
//
// El cliente degrada igual que `agentTasks.ts`: nunca lanza; los errores vuelven como datos con
// el `detail` del backend y, si pip falló, su `stderr` ÍNTEGRO (la tarjeta lo enseña entero).
//
// D-211: no existe ningún destino de CAD aquí; el único destino es el sandbox de Python.

import { fetchWithAuth } from "./auth";
import { API_BASE, _detail } from "./agent-api";

// ── Tipos del plan (espejo de `ResolvedDistribution` / `RejectedDistribution`) ─────────────

export type PackageWarningKind = "typosquat" | "young" | "no_wheel" | "http_client";

export interface PackageWarning {
  kind: string;
  detail?: string;
}

export interface ResolvedDistribution {
  name: string;
  version: string;
  /** `requested` · `dependency` */
  role: string;
  /** `new` · `installed` · `replaces` */
  status: string;
  installed_version: string | null;
  size: number | null;
  license: string | null;
  importables: string[];
  importables_estimated: boolean;
  project_url: string | null;
  first_release: string | null;
  last_release: string | null;
  yanked: string[];
  warnings: PackageWarning[];
}

export interface RejectedDistribution {
  name: string;
  version: string;
  /** `blocked` · `stdlib` · `build` */
  reason_kind: string;
  module: string;
}

export interface PackageInstallPlan {
  resolution_id: string;
  requested: string[];
  abi: string;
  index_url: string;
  hosts: string[];
  distributions: ResolvedDistribution[];
  rejected: RejectedDistribution[];
  totals: { n: number; size_bytes: number; new: number };
  needs_build: string[];
  http_clients: { name: string; client: string }[];
  /** Sólo en la tarjeta del chat: el motivo de QUO, íntegro. */
  reason: string | null;
  /** Sólo en la tarjeta del chat: sesión y momento del turno que la pidió. */
  origin: { session_id: string | null; turn_at: string | null; turn: number | null } | null;
}

/** Payload `package_uninstall` de la tool de QUO (`uninstall_preview`). */
export interface PackageUninstallPlan {
  name: string;
  version: string;
  dependents: string[];
}

// ── Lectura defensiva ────────────────────────────────────────────────────────────────────

function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function parseDistribution(v: unknown): ResolvedDistribution | null {
  const r = asRecord(v);
  if (!r) return null;
  const name = str(r.name);
  const version = str(r.version);
  if (!name || !version) return null;
  const warnings: PackageWarning[] = [];
  if (Array.isArray(r.warnings)) {
    for (const w of r.warnings) {
      const wr = asRecord(w);
      const kind = wr ? str(wr.kind) : null;
      if (wr && kind) warnings.push({ kind, detail: str(wr.detail) ?? undefined });
    }
  }
  return {
    name,
    version,
    role: str(r.role) ?? "dependency",
    status: str(r.status) ?? "new",
    installed_version: str(r.installed_version),
    size: num(r.size),
    license: str(r.license),
    importables: strList(r.importables),
    importables_estimated: r.importables_estimated === true,
    project_url: str(r.project_url),
    first_release: str(r.first_release),
    last_release: str(r.last_release),
    yanked: strList(r.yanked),
    warnings,
  };
}

function parseRejected(v: unknown): RejectedDistribution | null {
  const r = asRecord(v);
  if (!r) return null;
  const name = str(r.name);
  if (!name) return null;
  return {
    name,
    version: str(r.version) ?? "",
    reason_kind: str(r.reason_kind) ?? "",
    module: str(r.module) ?? "",
  };
}

/**
 * Orden de la lista (UI-SPEC §S5.1): pedidas primero (en el orden del backend), luego las
 * dependencias en orden alfabético por nombre.
 */
export function orderDistributions(dists: readonly ResolvedDistribution[]): ResolvedDistribution[] {
  const requested = dists.filter((d) => d.role === "requested");
  const deps = dists
    .filter((d) => d.role !== "requested")
    .slice()
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  return [...requested, ...deps];
}

/**
 * Plan de instalación desde un payload crudo. `null` si no hay ni un `resolution_id` ni una
 * lista de distribuciones legible: la tarjeta lo DICE y bloquea la aprobación (firmar a ciegas
 * no es una opción).
 */
export function parsePackagePlan(raw: unknown): PackageInstallPlan | null {
  const r = asRecord(raw);
  if (!r) return null;
  const resolutionId = str(r.resolution_id);
  if (!resolutionId || !Array.isArray(r.distributions)) return null;
  const distributions = r.distributions
    .map(parseDistribution)
    .filter((d): d is ResolvedDistribution => d !== null);
  const rejected = Array.isArray(r.rejected)
    ? r.rejected.map(parseRejected).filter((d): d is RejectedDistribution => d !== null)
    : [];
  const totalsRaw = asRecord(r.totals);
  const sizeSum = distributions.reduce((acc, d) => acc + (d.size ?? 0), 0);
  const httpClients: { name: string; client: string }[] = [];
  if (Array.isArray(r.http_clients)) {
    for (const h of r.http_clients) {
      const hr = asRecord(h);
      const name = hr ? str(hr.name) : null;
      const client = hr ? str(hr.client) : null;
      if (name && client) httpClients.push({ name, client });
    }
  }
  const originRaw = asRecord(r.origin);
  return {
    resolution_id: resolutionId,
    requested: strList(r.requested),
    abi: str(r.abi) ?? "",
    index_url: str(r.index_url) ?? "",
    hosts: strList(r.hosts),
    distributions,
    rejected,
    totals: {
      n: num(totalsRaw?.n) ?? distributions.length,
      size_bytes: num(totalsRaw?.size_bytes) ?? sizeSum,
      new: num(totalsRaw?.new) ?? distributions.filter((d) => d.status === "new").length,
    },
    needs_build: strList(r.needs_build),
    http_clients: httpClients,
    reason: str(r.reason),
    origin: originRaw
      ? {
          session_id: str(originRaw.session_id),
          turn_at: str(originRaw.turn_at),
          turn: num(originRaw.turn),
        }
      : null,
  };
}

/** Payload `package_uninstall` o `null` si no se puede leer. */
export function parseUninstallPlan(raw: unknown): PackageUninstallPlan | null {
  const r = asRecord(raw);
  if (!r) return null;
  const name = str(r.name);
  if (!name) return null;
  return { name, version: str(r.version) ?? "", dependents: strList(r.dependents) };
}

// ── Formato ──────────────────────────────────────────────────────────────────────────────

/**
 * Tamaño SIEMPRE con unidad (D-85): `512 B`, `38.4 KB`, `2.4 MB` (con la coma decimal del
 * idioma si se pasa `locale`). `null` si el backend no lo conoce: la tarjeta lo dice.
 */
export function formatBytes(bytes: number | null | undefined, locale = "en"): string | null {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return null;
  const fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  if (bytes < 1024) return `${fmt.format(bytes)} B`;
  if (bytes < 1024 * 1024) return `${fmt.format(bytes / 1024)} KB`;
  return `${fmt.format(bytes / (1024 * 1024))} MB`;
}

/**
 * Índice de paquetes válido (C-18): `https://` con host y SIN `usuario[:contraseña]@` — un
 * secreto no viaja en una URL visible ni en los logs. El servidor valida lo mismo.
 */
export function isValidIndexUrl(value: string): boolean {
  const text = value.trim();
  if (!text.toLowerCase().startsWith("https://")) return false;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || !url.hostname) return false;
  if (url.username || url.password) return false;
  // `new URL` normaliza; un `@` en la autoridad original también cuenta como credencial.
  const authority = text.slice("https://".length).split(/[/?#]/)[0];
  return !authority.includes("@");
}

/** Requisitos del formulario: separados por comas o saltos de línea, sin vacíos ni repetidos. */
export function parseRequirementsText(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(/[,\n]/)) {
    const req = part.trim();
    if (req && !out.includes(req)) out.push(req);
  }
  return out;
}

// ── Cliente REST (`/api/python-packages`) ────────────────────────────────────────────────

const BASE = `${API_BASE}/api/python-packages`;
const NO_BACKEND = "No connection with the backend";

/** Una entrada del registro (`registry.json`) tal como la devuelve `GET`. */
export interface InstalledPackage {
  name: string;
  version: string;
  importables: string[];
  /** `user` · `quo` */
  installed_by: string;
  session_id: string | null;
  installed_at: string | null;
  requested: boolean;
  requirement: string | null;
}

export interface PythonPackagesView {
  abi: string;
  index_url: string;
  hosts: string[];
  packages: InstalledPackage[];
  /** Cambio de intérprete: paquetes del ABI anterior que el actual no carga. */
  abi_change: { old: string; new: string; to_reinstall: string[] } | null;
}

function parseInstalled(v: unknown): InstalledPackage | null {
  const r = asRecord(v);
  if (!r) return null;
  const name = str(r.name);
  if (!name) return null;
  return {
    name,
    version: str(r.version) ?? "",
    importables: strList(r.importables),
    installed_by: str(r.installed_by) ?? "user",
    session_id: str(r.session_id),
    installed_at: str(r.installed_at),
    requested: r.requested === true,
    requirement: str(r.requirement),
  };
}

/** GET — instalados para el ABI actual, índice configurado y aviso de cambio de ABI. */
export async function listPythonPackages(): Promise<PythonPackagesView | { error: string }> {
  try {
    const res = await fetchWithAuth(BASE);
    if (!res.ok) return { error: await _detail(res, `HTTP ${res.status}`) };
    const data = asRecord(await res.json()) ?? {};
    const change = asRecord(data.abi_change);
    return {
      abi: str(data.abi) ?? "",
      index_url: str(data.index_url) ?? "",
      hosts: strList(data.hosts),
      packages: Array.isArray(data.packages)
        ? data.packages.map(parseInstalled).filter((p): p is InstalledPackage => p !== null)
        : [],
      abi_change:
        change && str(change.old) && str(change.new)
          ? { old: str(change.old)!, new: str(change.new)!, to_reinstall: strList(change.to_reinstall) }
          : null,
    };
  } catch {
    return { error: NO_BACKEND };
  }
}

export type ResolveResult =
  | { ok: true; plan: PackageInstallPlan }
  | { ok: false; kind: "resolve_failed"; message: string; stderr: string }
  | { ok: false; kind: "offline" };

/**
 * POST /resolve — resuelve SIN instalar. 422 ⇒ `resolve_failed` con el `detail` y el stderr de
 * pip íntegro; 503 ⇒ `offline` (PyPI inalcanzable).
 */
export async function resolvePackages(requirements: string[], allowBuild = false): Promise<ResolveResult> {
  try {
    const res = await fetchWithAuth(`${BASE}/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requirements, allow_build: allowBuild }),
    });
    if (res.status === 503) return { ok: false, kind: "offline" };
    const data = asRecord(await res.json().catch(() => null));
    if (!res.ok) {
      const detail = data?.detail;
      const message =
        typeof detail === "string"
          ? detail
          : Array.isArray(detail)
            ? detail
                .map((d) => str(asRecord(d)?.msg))
                .filter(Boolean)
                .join("; ") || `HTTP ${res.status}`
            : `HTTP ${res.status}`;
      return { ok: false, kind: "resolve_failed", message, stderr: str(data?.stderr) ?? "" };
    }
    const plan = parsePackagePlan(data);
    if (!plan) return { ok: false, kind: "resolve_failed", message: "Unexpected response from the backend", stderr: "" };
    return { ok: true, plan };
  } catch {
    return { ok: false, kind: "resolve_failed", message: NO_BACKEND, stderr: "" };
  }
}

/**
 * POST /install — instala EXACTAMENTE el plan `resolutionId`. `allowBuild` sólo es `true` si el
 * usuario marcó la casilla (C-5). Error ⇒ `{error, stderr}` (500 trae el stderr de pip íntegro).
 */
export async function installResolution(
  resolutionId: string,
  allowBuild: boolean,
): Promise<{ installed: string[] } | { error: string; stderr: string }> {
  try {
    const res = await fetchWithAuth(`${BASE}/install`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resolution_id: resolutionId, allow_build: allowBuild }),
    });
    const data = asRecord(await res.json().catch(() => null));
    if (!res.ok) {
      const detail = str(data?.detail) ?? `HTTP ${res.status}`;
      return { error: detail, stderr: str(data?.stderr) ?? "" };
    }
    return { installed: strList(data?.installed) };
  } catch {
    return { error: NO_BACKEND, stderr: "" };
  }
}

/** DELETE /{name} — devuelve los modelos de dominio que lo declaraban. */
export async function uninstallPackage(
  name: string,
): Promise<{ name: string; version: string; dependents: string[] } | { error: string }> {
  try {
    const res = await fetchWithAuth(`${BASE}/${encodeURIComponent(name)}`, { method: "DELETE" });
    if (!res.ok) return { error: await _detail(res, `HTTP ${res.status}`) };
    const data = asRecord(await res.json()) ?? {};
    return {
      name: str(data.name) ?? name,
      version: str(data.version) ?? "",
      dependents: strList(data.dependents),
    };
  } catch {
    return { error: NO_BACKEND };
  }
}

/** PUT /settings — guarda el índice. 422 con el copy del contrato si no es https sin credenciales. */
export async function putPackageSettings(indexUrl: string): Promise<{ index_url: string } | { error: string }> {
  try {
    const res = await fetchWithAuth(`${BASE}/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ index_url: indexUrl }),
    });
    if (!res.ok) return { error: await _detail(res, `HTTP ${res.status}`) };
    const data = asRecord(await res.json()) ?? {};
    return { index_url: str(data.index_url) ?? indexUrl };
  } catch {
    return { error: NO_BACKEND };
  }
}
