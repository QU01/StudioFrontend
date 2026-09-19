/**
 * Publicación de dashboards y artículos en el perfil público (Fase 10, PUB-4/PUB-6).
 *
 * Frontera local-first (D-10.1): el servidor NUNCA lee datos de esta máquina. Todo lo
 * que un lector anónimo verá viaja dentro del payload de `publish/` como
 * `data_snapshot` por widget, resuelto AQUÍ con los mismos orígenes autenticados que
 * usa el builder para pintar. `snapshotReport()` es lo que el diálogo enseña antes
 * de enviar: origen, fuentes incluidas y bytes, widget por widget.
 *
 * Los caps son IDÉNTICOS a quasar_online/core/publishing.py (el servidor los vuelve a
 * imponer); `GET publish/preflight/` los devuelve por si divergieran.
 */
import { DJANGO_API_BASE, fetchWithAuth } from "./auth";
import { datasetPreview, datasetProfile, listRuns } from "./dashboardSources";
import {
  designRunOf,
  isComparisonWidget,
  resolveNested,
  type LayoutItem,
  type RunSummary,
  type Widget,
} from "@/components/dashboard-builder/types";

// ── Caps (espejo de core/publishing.py) ──────────────────────────────────────
export const SNAPSHOT_SCHEMA = 1;
export const MAX_WIDGET_SNAPSHOT_BYTES = 512 * 1024;
export const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;
export const MAX_TABLE_ROWS = 500;
export const MAX_COMPARISON_RUNS = 8;
export const MAX_PARETO_POINTS = 2000;
export const MAX_CUSTOMJS_SOURCES_BYTES = 1024 * 1024;
export const MAX_STRING_BYTES = 256 * 1024;
export const MAX_WIDGETS_PER_DASHBOARD = 24;
export const GRID_COLS = 12;
export const ROW_HEIGHT = 80;
export const MAX_ARTICLE_WIDGET_EMBEDS = 24;
export const MAX_ARTICLE_DASHBOARD_EMBEDS = 8;
export const MAX_ARTICLE_IMAGES = 50;
export const MAX_ARTICLE_ARTIFACT_CARDS = 20;

export type Visibility = "public" | "unlisted" | "private";

// ── Snapshot ─────────────────────────────────────────────────────────────────
export interface RunLite {
  id: number;
  status: string;
  started_at: string | null;
  finished_at: string | null;
  results: Record<string, unknown>;
}

export interface SnapshotSources {
  runs: RunLite[];
  dataset_preview: unknown | null;
  dataset_profile: unknown | null;
}

export interface DataSnapshot {
  schema: 1;
  captured_at: string;
  origin: { run_id: number | null; node_id: string; field_path: string; app_version?: string };
  value?: unknown;
  runs?: Record<string, RunLite>;
  sources?: SnapshotSources;
  bytes: number;
  truncated: { rows_dropped: number; candidates_dropped: number; sources_omitted: string[] };
}

export type PublishedWidget = Widget & { data_snapshot: DataSnapshot };

/** Qué fuentes congelar para un widget CustomJS (opt-in del autor en el diálogo). */
export interface SnapshotOptions {
  /** Corrida a la que está atado el widget (siempre, si `api.sources` aparece en el código). */
  boundRun?: boolean;
  datasetPreview?: boolean;
  datasetProfile?: boolean;
  designRuns?: boolean;
}

export interface SnapshotReportRow {
  id: string;
  title: string;
  type: Widget["type"];
  bytes: number;
  origin: string;
  sources_included: string[];
  truncated: string[];
  errors: string[];
}

export interface SnapshotReport {
  rows: SnapshotReportRow[];
  total_bytes: number;
  errors: string[];
}

const encoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

export function measureBytes(value: unknown): number {
  const json = JSON.stringify(value ?? null);
  return encoder ? encoder.encode(json).length : json.length;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MiB`;
}

/** `RunLite`: sólo lo que pinta el renderer público (nada de env/bundle_path). */
export function runLite(run: RunSummary, opts: { onlyDesign?: boolean } = {}): RunLite {
  let results: Record<string, unknown> = run.results ?? {};
  const dr = designRunOf(run);
  let candidatesDropped = 0;
  if (dr) {
    const front = Array.isArray(dr.pareto_front) ? dr.pareto_front : [];
    if (front.length > MAX_PARETO_POINTS) candidatesDropped = front.length - MAX_PARETO_POINTS;
    const trimmed = { ...dr, pareto_front: front.slice(0, MAX_PARETO_POINTS) };
    results = opts.onlyDesign ? { design_run: trimmed } : { ...results, design_run: trimmed };
  } else if (opts.onlyDesign) {
    results = {};
  }
  const lite: RunLite = {
    id: run.id,
    status: run.status,
    started_at: run.started_at,
    finished_at: run.finished_at,
    results,
  };
  (lite as RunLite & { _candidates_dropped?: number })._candidates_dropped = candidatesDropped;
  return lite;
}

function truncateTable(value: unknown): { value: unknown; dropped: number } {
  if (Array.isArray(value) && value.length > MAX_TABLE_ROWS) {
    return { value: value.slice(0, MAX_TABLE_ROWS), dropped: value.length - MAX_TABLE_ROWS };
  }
  if (value && typeof value === "object" && Array.isArray((value as { rows?: unknown[] }).rows)) {
    const rows = (value as { rows: unknown[] }).rows;
    if (rows.length > MAX_TABLE_ROWS) {
      return { value: { ...(value as object), rows: rows.slice(0, MAX_TABLE_ROWS) }, dropped: rows.length - MAX_TABLE_ROWS };
    }
  }
  return { value, dropped: 0 };
}

/** ¿El código del widget usa `api.sources`? Si no, no se congela ninguna fuente. */
export function usesSources(widget: Widget): boolean {
  if (widget.type !== "CustomJS") return false;
  const code = typeof widget.config.code === "string" ? widget.config.code : "";
  return /\bsources\b/.test(code);
}

/**
 * Resuelve el `data_snapshot` de un widget con los datos que el builder tiene a mano.
 * Nunca lanza: los problemas van en `errors` del reporte y el servidor los rechazará
 * igualmente si se envían.
 */
export async function buildWidgetSnapshot(
  widget: Widget,
  runs: RunSummary[],
  opts: SnapshotOptions = {},
): Promise<{ widget: PublishedWidget; row: SnapshotReportRow }> {
  const errors: string[] = [];
  const truncatedNotes: string[] = [];
  const sourcesIncluded: string[] = [];
  const binding = widget.binding ?? { run_id: null, node_id: "", field_path: "" };
  const boundRun = runs.find((r) => r.id === binding.run_id) ?? runs[0];

  const snapshot: DataSnapshot = {
    schema: SNAPSHOT_SCHEMA,
    captured_at: new Date().toISOString(),
    origin: { run_id: boundRun?.id ?? null, node_id: binding.node_id, field_path: binding.field_path },
    bytes: 0,
    truncated: { rows_dropped: 0, candidates_dropped: 0, sources_omitted: [] },
  };
  let origin = "—";

  if (isComparisonWidget(widget.type)) {
    const ids = Array.isArray(widget.config.run_ids) ? (widget.config.run_ids as number[]) : [];
    const chosen = ids.map((id) => runs.find((r) => r.id === id)).filter((r): r is RunSummary => !!r);
    if (chosen.length < 2) errors.push("El widget de comparación necesita ≥ 2 corridas de diseño disponibles.");
    const capped = chosen.slice(0, MAX_COMPARISON_RUNS);
    if (chosen.length > MAX_COMPARISON_RUNS) truncatedNotes.push(`${chosen.length - MAX_COMPARISON_RUNS} corridas omitidas (máx. ${MAX_COMPARISON_RUNS})`);
    snapshot.runs = {};
    for (const r of capped) {
      const lite = runLite(r, { onlyDesign: true });
      const dropped = (lite as RunLite & { _candidates_dropped?: number })._candidates_dropped ?? 0;
      delete (lite as RunLite & { _candidates_dropped?: number })._candidates_dropped;
      snapshot.truncated.candidates_dropped += dropped;
      snapshot.runs[String(r.id)] = lite;
    }
    if (snapshot.truncated.candidates_dropped > 0) truncatedNotes.push(`${snapshot.truncated.candidates_dropped} candidatos Pareto recortados`);
    origin = `corridas ${capped.map((r) => `#${r.id}`).join(", ")}`;
  } else if (widget.type === "Markdown") {
    snapshot.value = null;
    origin = "texto del widget";
  } else {
    const node = boundRun?.results?.[binding.node_id];
    let value: unknown = binding.field_path ? resolveNested(node, binding.field_path) : node;
    if (value === undefined) {
      if (widget.type === "CustomJS") value = null;
      else errors.push("Sin datos: el binding no resuelve en la corrida seleccionada.");
    }
    if (widget.type === "DataTable") {
      const t = truncateTable(value);
      value = t.value;
      snapshot.truncated.rows_dropped = t.dropped;
      if (t.dropped) truncatedNotes.push(`${t.dropped} filas recortadas (máx. ${MAX_TABLE_ROWS})`);
    }
    snapshot.value = value ?? null;
    origin = boundRun ? `corrida #${boundRun.id} · ${binding.node_id}${binding.field_path ? "." + binding.field_path : ""}` : "sin corrida";
  }

  if (widget.type === "CustomJS" && usesSources(widget)) {
    const sources: SnapshotSources = { runs: [], dataset_preview: null, dataset_profile: null };
    if (opts.boundRun !== false && boundRun) {
      sources.runs.push(stripDropped(runLite(boundRun)));
      sourcesIncluded.push(`corrida #${boundRun.id}`);
    }
    if (opts.designRuns) {
      const all = (await listRuns()).filter((r) => designRunOf(r) !== undefined).slice(0, MAX_COMPARISON_RUNS);
      for (const r of all) {
        if (!sources.runs.some((x) => x.id === r.id)) sources.runs.push(stripDropped(runLite(r, { onlyDesign: true })));
      }
      sourcesIncluded.push(`${all.length} corridas de diseño`);
    }
    if (opts.datasetPreview) {
      sources.dataset_preview = await datasetPreview();
      sourcesIncluded.push("vista previa del dataset");
    }
    if (opts.datasetProfile) {
      sources.dataset_profile = await datasetProfile();
      sourcesIncluded.push("perfil del dataset");
    }
    const bytes = measureBytes(sources);
    if (bytes > MAX_CUSTOMJS_SOURCES_BYTES) {
      errors.push(`Las fuentes congeladas pesan ${formatBytes(bytes)} (máx. ${formatBytes(MAX_CUSTOMJS_SOURCES_BYTES)}); quita alguna.`);
    }
    for (const key of ["designRuns", "datasetPreview", "datasetProfile"] as const) {
      if (!opts[key]) snapshot.truncated.sources_omitted.push(key);
    }
    snapshot.sources = sources;
  }

  snapshot.bytes = measureBytes(snapshot);
  if (snapshot.bytes > MAX_WIDGET_SNAPSHOT_BYTES) {
    errors.push(`El snapshot pesa ${formatBytes(snapshot.bytes)} (máx. ${formatBytes(MAX_WIDGET_SNAPSHOT_BYTES)}).`);
  }
  const published: PublishedWidget = { ...widget, data_snapshot: snapshot };
  return {
    widget: published,
    row: {
      id: widget.id,
      title: (widget.config.title as string) || widget.type,
      type: widget.type,
      bytes: snapshot.bytes,
      origin,
      sources_included: sourcesIncluded,
      truncated: truncatedNotes,
      errors,
    },
  };
}

function stripDropped(lite: RunLite): RunLite {
  delete (lite as RunLite & { _candidates_dropped?: number })._candidates_dropped;
  return lite;
}

export async function buildDashboardSnapshot(
  widgets: Widget[],
  runs: RunSummary[],
  optsById: Record<string, SnapshotOptions> = {},
): Promise<{ widgets: PublishedWidget[]; report: SnapshotReport }> {
  const out: PublishedWidget[] = [];
  const rows: SnapshotReportRow[] = [];
  const errors: string[] = [];
  if (widgets.length === 0) errors.push("El dashboard no tiene widgets.");
  if (widgets.length > MAX_WIDGETS_PER_DASHBOARD) errors.push(`Más de ${MAX_WIDGETS_PER_DASHBOARD} widgets.`);
  for (const w of widgets) {
    const { widget, row } = await buildWidgetSnapshot(w, runs, optsById[w.id] ?? {});
    out.push(widget);
    rows.push(row);
  }
  const total = measureBytes(out);
  if (total > MAX_DOCUMENT_BYTES) errors.push(`El documento pesa ${formatBytes(total)} (máx. ${formatBytes(MAX_DOCUMENT_BYTES)}).`);
  return { widgets: out, report: { rows, total_bytes: total, errors: [...errors, ...rows.flatMap((r) => r.errors)] } };
}

// ── Slugs ────────────────────────────────────────────────────────────────────
export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;

// ── API ──────────────────────────────────────────────────────────────────────
export interface PublishDashboardPayload {
  slug: string;
  title: string;
  summary?: string;
  description?: string;
  visibility: Exclude<Visibility, "private">;
  license?: string;
  layout: LayoutItem[];
  widgets: PublishedWidget[];
}

export interface PublishedDashboardSummary {
  id: number;
  source_dashboard: number | null;
  title: string;
  slug: string;
  summary: string;
  description: string;
  visibility: Visibility;
  license: string;
  snapshot_bytes: number;
  version: number;
  published_at: string | null;
  updated_at: string;
}

export interface PublishedDashboardFull extends PublishedDashboardSummary {
  layout: LayoutItem[];
  widgets: PublishedWidget[];
  render_meta: { schema: number; cols: number; row_height: number };
}

export class PublishError extends Error {
  errors: string[];
  status: number;
  constructor(status: number, errors: string[]) {
    super(errors.join("\n"));
    this.errors = errors;
    this.status = status;
  }
}

async function readErrors(res: Response): Promise<string[]> {
  try {
    const data = (await res.json()) as unknown;
    if (data && typeof data === "object") {
      const d = data as Record<string, unknown>;
      if (Array.isArray(d.errors)) return d.errors.map(String);
      if (typeof d.detail === "string") return [d.detail];
      return Object.entries(d).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`);
    }
  } catch {
    /* sin cuerpo */
  }
  return [`HTTP ${res.status}`];
}

export async function publishDashboard(dashboardId: number, payload: PublishDashboardPayload): Promise<PublishedDashboardFull> {
  const res = await fetchWithAuth(`${DJANGO_API_BASE}/dashboards/${dashboardId}/publish/`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new PublishError(res.status, await readErrors(res));
  return (await res.json()) as PublishedDashboardFull;
}

export async function listPublishedDashboards(): Promise<PublishedDashboardSummary[]> {
  const res = await fetchWithAuth(`${DJANGO_API_BASE}/published-dashboards/`);
  if (!res.ok) return [];
  const data = (await res.json()) as unknown;
  return Array.isArray(data) ? (data as PublishedDashboardSummary[]) : [];
}

export async function getPublishedDashboard(id: number): Promise<PublishedDashboardFull | null> {
  const res = await fetchWithAuth(`${DJANGO_API_BASE}/published-dashboards/${id}/`);
  return res.ok ? ((await res.json()) as PublishedDashboardFull) : null;
}

export async function unpublishDashboard(id: number): Promise<void> {
  const res = await fetchWithAuth(`${DJANGO_API_BASE}/published-dashboards/${id}/unpublish/`, { method: "POST" });
  if (!res.ok) throw new PublishError(res.status, await readErrors(res));
}

// ── Artefactos publicados (PUB-7; 10-10 los usa desde el selector del artículo) ──
// `GET/POST published-artifacts/`. `meta` lo rellena el servidor con
// `artifact_public_meta` (sólo campos inocuos) y es lo que pinta la tarjeta.
export type PublishedArtifactKind =
  | "dataset"
  | "pipeline"
  | "checkpoint"
  | "designer"
  | "domain_model"
  | "cad_generator"
  | "design_workflow"
  | "phy_run";

export interface PublishedArtifact {
  id: number;
  kind: PublishedArtifactKind;
  object_id: number | null;
  external_ref: string;
  title: string;
  slug: string;
  summary: string;
  visibility: Visibility;
  license: string;
  meta: Record<string, unknown>;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublishedArtifactCreate {
  kind: PublishedArtifactKind;
  object_id: number;
  slug: string;
  title: string;
  summary?: string;
  visibility?: Exclude<Visibility, "private">;
  license?: string;
}

export async function listPublishedArtifacts(filter: { kind?: PublishedArtifactKind; object_id?: number } = {}): Promise<PublishedArtifact[]> {
  const params = new URLSearchParams();
  if (filter.kind) params.set("kind", filter.kind);
  if (filter.object_id != null) params.set("object_id", String(filter.object_id));
  const qs = params.toString();
  const res = await fetchWithAuth(`${DJANGO_API_BASE}/published-artifacts/${qs ? `?${qs}` : ""}`);
  if (!res.ok) throw new PublishError(res.status, await readErrors(res));
  const data = (await res.json()) as unknown;
  if (Array.isArray(data)) return data as PublishedArtifact[];
  const results = (data as { results?: unknown })?.results;
  return Array.isArray(results) ? (results as PublishedArtifact[]) : [];
}

export async function createPublishedArtifact(payload: PublishedArtifactCreate): Promise<PublishedArtifact> {
  const res = await fetchWithAuth(`${DJANGO_API_BASE}/published-artifacts/`, {
    method: "POST",
    body: JSON.stringify({ visibility: "public", summary: "", ...payload }),
  });
  if (!res.ok) throw new PublishError(res.status, await readErrors(res));
  return (await res.json()) as PublishedArtifact;
}

export interface PublishPreflight {
  caps: Record<string, number>;
  media_prefix: string;
  public_site_base: string;
  counts: { articles_published: number; dashboards_published: number; artifacts_published: number };
}

export async function publishPreflight(): Promise<PublishPreflight | null> {
  const res = await fetchWithAuth(`${DJANGO_API_BASE}/publish/preflight/`);
  return res.ok ? ((await res.json()) as PublishPreflight) : null;
}

/** URL pública de un dashboard publicado. */
export function publicDashboardUrl(siteBase: string, username: string, slug: string): string {
  return `${siteBase.replace(/\/+$/, "")}/u/${username}/d/${slug}`;
}

export function publicArticleUrl(siteBase: string, username: string, slug: string): string {
  return `${siteBase.replace(/\/+$/, "")}/u/${username}/${slug}`;
}
