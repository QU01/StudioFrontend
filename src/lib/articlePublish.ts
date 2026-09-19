/**
 * Congelación de un artículo para publicarlo (10-10, PUB-6).
 *
 * El documento del editor (JSON tiptap) lleva en cada `widgetEmbed` el widget del
 * builder SIN datos. Para publicar, cada widget se resuelve AQUÍ con las corridas
 * autenticadas (`buildWidgetSnapshot`, la misma frontera local-first que los
 * dashboards) y el documento congelado (`published_json`) es una copia profunda con
 * `attrs.widget` sustituido por el widget + `data_snapshot`. El servidor vuelve a
 * exigirlo (validate_article(frozen=True)).
 *
 * También sirve a la vista previa: es el mismo documento que verá un lector.
 */
import type { JSONContent } from "@tiptap/core";
import type { RunSummary, Widget } from "@/components/dashboard-builder/types";
import {
  MAX_ARTICLE_ARTIFACT_CARDS,
  MAX_ARTICLE_DASHBOARD_EMBEDS,
  MAX_ARTICLE_IMAGES,
  MAX_ARTICLE_WIDGET_EMBEDS,
  MAX_DOCUMENT_BYTES,
  buildWidgetSnapshot,
  formatBytes,
  measureBytes,
  type PublishedWidget,
  type SnapshotOptions,
  type SnapshotReport,
  type SnapshotReportRow,
} from "./publishing";

export interface ArticleEmbedCounts {
  widgets: number;
  dashboards: number;
  images: number;
  artifacts: number;
}

/** Recorre el documento en profundidad (pre-orden). */
export function walkDoc(node: JSONContent | null | undefined, visit: (n: JSONContent) => void): void {
  if (!node || typeof node !== "object") return;
  visit(node);
  if (Array.isArray(node.content)) for (const child of node.content) walkDoc(child, visit);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/** ¿`attrs.widget` tiene la forma mínima de un widget del builder? */
export function isWidgetLike(v: unknown): v is Widget {
  return isRecord(v) && typeof v.id === "string" && typeof v.type === "string" && isRecord(v.config);
}

/** Widgets de los `widgetEmbed` del documento (en orden; los inválidos se saltan). */
export function collectWidgetEmbeds(doc: JSONContent | null | undefined): Widget[] {
  const out: Widget[] = [];
  walkDoc(doc, (n) => {
    if (n.type === "widgetEmbed" && isWidgetLike(n.attrs?.widget)) out.push(n.attrs.widget);
  });
  return out;
}

/** ids de dashboards publicados referenciados por `dashboardEmbed` (sin repetir). */
export function collectDashboardIds(doc: JSONContent | null | undefined): number[] {
  const ids = new Set<number>();
  walkDoc(doc, (n) => {
    const id = n.type === "dashboardEmbed" ? n.attrs?.published_dashboard_id : null;
    if (typeof id === "number" && Number.isInteger(id) && id > 0) ids.add(id);
  });
  return [...ids];
}

export function countEmbeds(doc: JSONContent | null | undefined): ArticleEmbedCounts {
  const c: ArticleEmbedCounts = { widgets: 0, dashboards: 0, images: 0, artifacts: 0 };
  walkDoc(doc, (n) => {
    if (n.type === "widgetEmbed") c.widgets++;
    else if (n.type === "dashboardEmbed") c.dashboards++;
    else if (n.type === "image") c.images++;
    else if (n.type === "artifactCard") c.artifacts++;
  });
  return c;
}

/** Errores de caps del artículo (espejo de validate_article en core/publishing.py). */
export function capErrors(counts: ArticleEmbedCounts, bytes: number): string[] {
  const errors: string[] = [];
  if (counts.widgets > MAX_ARTICLE_WIDGET_EMBEDS) errors.push(`Más de ${MAX_ARTICLE_WIDGET_EMBEDS} widgets embebidos (${counts.widgets}).`);
  if (counts.dashboards > MAX_ARTICLE_DASHBOARD_EMBEDS) errors.push(`Más de ${MAX_ARTICLE_DASHBOARD_EMBEDS} dashboards embebidos (${counts.dashboards}).`);
  if (counts.images > MAX_ARTICLE_IMAGES) errors.push(`Más de ${MAX_ARTICLE_IMAGES} imágenes (${counts.images}).`);
  if (counts.artifacts > MAX_ARTICLE_ARTIFACT_CARDS) errors.push(`Más de ${MAX_ARTICLE_ARTIFACT_CARDS} tarjetas de artefacto (${counts.artifacts}).`);
  if (bytes > MAX_DOCUMENT_BYTES) errors.push(`El artículo pesa ${formatBytes(bytes)} (máx. ${formatBytes(MAX_DOCUMENT_BYTES)}).`);
  return errors;
}

export interface FrozenArticle {
  /** Copia profunda del documento con cada `widgetEmbed.attrs.widget` congelado. */
  published_json: JSONContent;
  report: SnapshotReport;
  counts: ArticleEmbedCounts;
  /** Widgets congelados indexados por id (para la vista previa). */
  frozen: Record<string, PublishedWidget>;
}

/**
 * Congela el documento: un `buildWidgetSnapshot` por widgetEmbed (con las opciones
 * opt-in de `api.sources` por id) y el reporte de lo que saldrá del equipo. Nunca
 * lanza: los problemas van a `report.errors`.
 */
export async function freezeArticleDoc(
  doc: JSONContent,
  runs: RunSummary[],
  optsById: Record<string, SnapshotOptions> = {},
): Promise<FrozenArticle> {
  const published_json = JSON.parse(JSON.stringify(doc)) as JSONContent;
  const rows: SnapshotReportRow[] = [];
  const frozen: Record<string, PublishedWidget> = {};
  const errors: string[] = [];

  const nodes: JSONContent[] = [];
  walkDoc(published_json, (n) => {
    if (n.type === "widgetEmbed") nodes.push(n);
  });
  for (const node of nodes) {
    const attrs = (node.attrs ??= {});
    const widget = attrs.widget;
    if (!isWidgetLike(widget)) {
      errors.push("Hay un widget embebido sin configurar; configúralo o quítalo.");
      continue;
    }
    // Siempre se vuelve a congelar desde el binding actual (nunca se reutiliza un snapshot viejo).
    const { data_snapshot: _stale, ...draft } = widget as Widget & { data_snapshot?: unknown };
    void _stale;
    const { widget: published, row } = await buildWidgetSnapshot(draft, runs, optsById[widget.id] ?? {});
    attrs.widget = published;
    frozen[published.id] = published;
    rows.push(row);
  }

  const counts = countEmbeds(published_json);
  const total_bytes = measureBytes(published_json);
  const all = [...errors, ...capErrors(counts, total_bytes), ...rows.flatMap((r) => r.errors)];
  return { published_json, report: { rows, total_bytes, errors: all }, counts, frozen };
}
