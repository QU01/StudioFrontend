"use client";

import { IO_PORT_COLORS } from "@/components/pipeline/nodeTypes";
import { labelStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { specOf } from "@/lib/pipeline/catalogText";
import { PORT_TYPES, type CatalogResponse, type Graph, type PortType } from "@/lib/pipeline/contracts";
import { chrome } from "@/lib/ui/chrome";
import { usePipelineStore } from "@/stores/pipeline";

/** Port types of the nodes in the graph (inputs and outputs), in the fixed contract order. Unknown kinds add none. */
export function presentPortTypes(graph: Graph, catalog: CatalogResponse): PortType[] {
  const present = new Set<PortType>();
  for (const node of graph.nodes) {
    const spec = specOf(catalog, node.kind);
    for (const port of [...(spec?.inputs ?? []), ...(spec?.outputs ?? [])]) present.add(port.type);
  }
  return PORT_TYPES.filter(type => present.has(type));
}

export interface TypeLegendViewProps { types: readonly PortType[] }

/** S4 · legend of the port types in use, with their localised names (NumpyArray reads «Tensor»). */
export function TypeLegendView({ types }: TypeLegendViewProps) {
  const t = useT();
  if (types.length === 0) return null;
  return (
    <aside aria-label={t("pipeline.canvas.legendAria")} className="nodrag nopan flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ink-muted)]"
      style={{ padding: "8px 12px", borderRadius: 12, border: "1px solid var(--border)", background: `color-mix(in srgb, ${chrome.aside} 92%, transparent)` }}>
      <span style={labelStyle}>{t("pipeline.canvas.legendTitle")}</span>
      {types.map(type => (
        <span key={type} data-port-type={type} className="inline-flex items-center gap-2">
          <span aria-hidden="true" style={{ width: 16, height: 2, borderRadius: 1, background: IO_PORT_COLORS[type] }} />
          <span>{t(`pipeline.portTypes.${type}`)}</span>
        </span>
      ))}
    </aside>
  );
}

/** The legend of the open pipeline: only the types its nodes actually use. */
export function TypeLegend() {
  const graph = usePipelineStore(s => s.graph);
  const catalog = usePipelineStore(s => s.catalog.data);
  if (!catalog) return null;
  return <TypeLegendView types={presentPortTypes(graph, catalog)} />;
}
