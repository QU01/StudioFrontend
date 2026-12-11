import { useMemo } from "react";
import { DEFAULT_RENDER_META, type LayoutItem, type PublishedDashboardDoc, type PublishedWidget } from "./types";
import { useMediaQuery } from "./useMediaQuery";
import { WidgetCard } from "./WidgetCard";
import { RenderLangContext, pickRender, useRenderLang, type RenderLang } from "./lang";

const EMPTY_TEXT = {
  es: "Este dashboard no tiene widgets.",
  en: "This dashboard has no widgets.",
};

const GAP_PX = 12;
const STACK_QUERY = "(max-width: 639px)";

interface Cell {
  widget: PublishedWidget;
  item: LayoutItem;
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === "number" ? Math.trunc(v) : Number.NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** Casa layout ↔ widgets (por id) y sanea coordenadas a la rejilla. */
export function cellsOf(doc: PublishedDashboardDoc, cols: number): Cell[] {
  const byId = new Map<string, PublishedWidget>();
  for (const w of doc.widgets ?? []) if (w && typeof w.id === "string") byId.set(w.id, w);
  const cells: Cell[] = [];
  const seen = new Set<string>();
  for (const raw of doc.layout ?? []) {
    if (!raw || typeof raw.i !== "string" || seen.has(raw.i)) continue;
    const widget = byId.get(raw.i);
    if (!widget) continue;
    seen.add(raw.i);
    const w = clampInt(raw.w, 1, cols, Math.min(4, cols));
    const x = clampInt(raw.x, 0, cols - w, 0);
    const y = clampInt(raw.y, 0, 10_000, 0);
    const h = clampInt(raw.h, 1, 200, 4);
    cells.push({ widget, item: { i: raw.i, x, y, w, h } });
  }
  // Widgets sin entrada en el layout (no debería pasar: el servidor lo exige) van al final.
  let maxY = cells.reduce((m, c) => Math.max(m, c.item.y + c.item.h), 0);
  for (const w of byId.values()) {
    if (seen.has(w.id)) continue;
    cells.push({ widget: w, item: { i: w.id, x: 0, y: maxY, w: cols, h: 4 } });
    maxY += 4;
  }
  cells.sort((a, b) => a.item.y - b.item.y || a.item.x - b.item.x);
  return cells;
}

/**
 * Dashboard publicado como CSS grid estático (sin react-grid-layout): 12 columnas ×
 * filas de `row_height` px. Por debajo de 640 px los widgets se apilan a ancho completo.
 */
export function DashboardRenderer({
  doc,
  compact = false,
  lang,
}: {
  doc: PublishedDashboardDoc;
  compact?: boolean;
  /** Idioma de los textos fijos; si se omite, hereda el del padre (por defecto español). */
  lang?: RenderLang;
}) {
  const inherited = useRenderLang();
  const L = lang ?? inherited;
  const meta = doc.render_meta ?? DEFAULT_RENDER_META;
  const cols = clampInt(meta.cols, 1, 24, DEFAULT_RENDER_META.cols);
  const rowHeight = clampInt(meta.row_height, 20, 400, DEFAULT_RENDER_META.row_height);
  const stacked = useMediaQuery(STACK_QUERY);
  const cells = useMemo(() => cellsOf(doc, cols), [doc, cols]);

  if (cells.length === 0) {
    return (
      <RenderLangContext.Provider value={L}>
        <div className="rounded-xl border border-white/10 p-6 text-center text-sm text-ink-dim">
          {pickRender(L, EMPTY_TEXT)}
        </div>
      </RenderLangContext.Provider>
    );
  }

  const gridStyle = stacked
    ? { display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap: GAP_PX }
    : {
        display: "grid",
        gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
        gridAutoRows: `${rowHeight}px`,
        gap: GAP_PX,
      };

  return (
    <RenderLangContext.Provider value={L}>
      <div className={compact ? "" : "space-y-4"} data-dashboard-id={doc.id}>
        {!compact && (
          <header>
            <h2 className="text-xl font-semibold text-ink-primary">{doc.title}</h2>
            {doc.summary && <p className="mt-1 text-sm text-ink-muted">{doc.summary}</p>}
          </header>
        )}
        <div style={gridStyle}>
          {cells.map(({ widget, item }) => (
            <WidgetCard
              key={item.i}
              widget={widget}
              style={
                stacked
                  ? { height: Math.max(2, Math.min(item.h, 8)) * rowHeight + (Math.min(item.h, 8) - 1) * GAP_PX }
                  : { gridColumn: `${item.x + 1} / span ${item.w}`, gridRow: `${item.y + 1} / span ${item.h}` }
              }
            />
          ))}
        </div>
        {!compact && doc.description && (
          <p className="whitespace-pre-line text-sm leading-relaxed text-ink-muted">{doc.description}</p>
        )}
      </div>
    </RenderLangContext.Provider>
  );
}
