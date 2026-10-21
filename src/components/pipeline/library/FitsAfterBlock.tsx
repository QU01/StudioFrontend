"use client";

import type { ReactNode } from "react";

import { LibraryRow } from "@/components/pipeline/library/LibraryRow";
import { useLocale, useT } from "@/lib/i18n";
import { pickL10n, specOf } from "@/lib/pipeline/catalogText";
import { suggestedAfter } from "@/lib/pipeline/compat";
import type { CatalogResponse, Graph, L10n, NodeSpec } from "@/lib/pipeline/contracts";

export interface FitsAfterBlockProps {
  catalog: CatalogResponse;
  graph: Graph;
  /** The single selected node, or null. */
  selectedNodeId: string | null;
  /** Row ids are `fits:<kind>`; the owner keeps one row open at a time across the block and the groups. */
  expandedId: string | null;
  onToggle: (id: string) => void;
  onAdd: (kind: string) => void;
  onAddConnected: (kind: string, anchorNodeId: string, viaOutput: string) => void;
  onOpenSheet: (kind: string) => void;
  disabled?: boolean;
}

const MAX_ROWS = 3;
/** Placeholder swapped for the node name so the dictionary sentence can wrap it in its own style. */
const NODE_MARK = "\u0001";

/**
 * «Encaja después de «X»» (cyan guidance block): up to 3 catalogue suggestions that accept the selected node's
 * outputs and are not already downstream. Without selection and on an empty canvas it becomes «Para empezar»
 * and lists the nodes with no inputs. Anything else renders nothing.
 */
export function FitsAfterBlock({ catalog, graph, selectedNodeId, expandedId, onToggle, onAdd, onAddConnected, onOpenSheet, disabled = false }: FitsAfterBlockProps) {
  const t = useT();
  const { locale } = useLocale();
  const selected = selectedNodeId === null ? undefined : graph.nodes.find(n => n.id === selectedNodeId);
  const selectedSpec = selected ? specOf(catalog, selected.kind) : undefined;

  let rows: { spec: NodeSpec; why?: L10n; viaOutput?: string }[] = [];
  let title: ReactNode;
  if (selected && selectedSpec) {
    rows = suggestedAfter(selectedSpec, catalog, graph, selected.id).slice(0, MAX_ROWS).map(s => ({ spec: s.spec, why: s.why, viaOutput: s.viaOutput }));
    const name = selected.label?.trim() || pickL10n(selectedSpec.label, locale);
    const [before, after] = t("pipeline.library.fitsAfter", { node: NODE_MARK }).split(NODE_MARK);
    title = <>{before}<span className="text-sm font-semibold text-[var(--ink-primary)]">{`«${name}»`}</span>{after}</>;
  } else if (selectedNodeId === null && graph.nodes.length === 0) {
    rows = catalog.nodes.filter(n => n.inputs.length === 0).slice(0, MAX_ROWS).map(spec => ({ spec }));
    title = t("pipeline.library.toStart");
  }
  if (rows.length === 0) return null;

  return (
    <section className="flex flex-col gap-2 rounded-xl border p-3"
      style={{ background: "color-mix(in oklch, var(--cyan) 8%, transparent)", borderColor: "color-mix(in oklch, var(--cyan) 22%, transparent)" }}>
      <h3 className="m-0 text-xs font-normal text-[var(--ink-muted)]">{title}</h3>
      <div className="flex flex-col gap-2">
        {rows.map(({ spec, why, viaOutput }) => {
          const id = `fits:${spec.kind}`;
          const anchor = selected && viaOutput !== undefined ? selected : undefined;
          return (
            <LibraryRow key={id} spec={spec} expanded={expandedId === id} disabled={disabled} why={why}
              onToggle={() => onToggle(id)} onAdd={() => onAdd(spec.kind)} onOpenSheet={() => onOpenSheet(spec.kind)}
              {...(anchor && viaOutput !== undefined ? {
                connectedTo: anchor.label?.trim() || pickL10n(selectedSpec?.label, locale),
                onAddConnected: () => onAddConnected(spec.kind, anchor.id, viaOutput),
              } : {})} />
          );
        })}
      </div>
    </section>
  );
}
