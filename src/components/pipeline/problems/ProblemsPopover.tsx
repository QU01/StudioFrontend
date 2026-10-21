"use client";

import { useMemo } from "react";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { TriangleAlert } from "lucide-react";
import { useLocale, useT } from "@/lib/i18n";
import { pickL10n, specOf } from "@/lib/pipeline/catalogText";
import type { CatalogResponse, Graph, ValidationIssue } from "@/lib/pipeline/contracts";
import { mergeIssues } from "@/lib/pipeline/validation";
import { chrome } from "@/lib/ui/chrome";
import { usePipelineStore, type SheetState } from "@/stores/pipeline";

export interface ProblemRow {
  id: string;
  nodeId: string;
  nodeName: string;
  message: string;
  /** Param or port to focus in Configurar. */
  field?: string;
}

/** Client issues first, then the server's 422 items the client did not already report (S7). */
export function problemRows(
  issues: readonly ValidationIssue[],
  graph: Graph,
  catalog: CatalogResponse | undefined,
  locale: "es" | "en",
): ProblemRow[] {
  return issues.flatMap((issue, index) => {
    const node = graph.nodes.find(candidate => candidate.id === issue.node_id);
    if (!node) return [];
    const spec = specOf(catalog, node.kind);
    const nodeName = node.label?.trim() || (spec ? pickL10n(spec.label, locale) : node.id);
    const field = issue.param ?? issue.port;
    return [{
      id: `${node.id}-${issue.code}-${field ?? index}`,
      nodeId: node.id,
      nodeName,
      message: locale === "es" ? issue.message_es : issue.message_en,
      ...(field ? { field } : {}),
    }];
  });
}

export interface ProblemHost {
  select(ids: string[]): void;
  openSheet(sheet: SheetState): void;
  onFocusNode?: (nodeId: string) => void;
}

/** S7 «Ir al nodo»: select, frame (host callback) and open Configurar on the offending field. */
export function gotoProblem(row: ProblemRow, host: ProblemHost): void {
  host.select([row.nodeId]);
  host.openSheet({ mode: "node", tab: "config", ...(row.field ? { focusField: row.field } : {}) });
  host.onFocusNode?.(row.nodeId);
}

export interface ProblemsListViewProps {
  rows: ProblemRow[];
  onGoToNode: (row: ProblemRow) => void;
}

/** S7 content: 360 px, `chrome.composer`, one `--surface-2` row per merged problem. */
export function ProblemsListView({ rows, onGoToNode }: ProblemsListViewProps) {
  const t = useT();
  const title = rows.length === 1
    ? t("pipeline.problems.titleOne")
    : t("pipeline.problems.titleOther", { count: rows.length });
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold text-[var(--ink-primary)]" style={{ margin: 0 }}>{title}</h2>
      <ul className="flex flex-col gap-2" style={{ margin: 0, padding: 0, listStyle: "none" }}>
        {rows.map(row => (
          <li key={row.id} className="flex flex-col gap-2 rounded-lg p-3" style={{ background: "var(--surface-2)" }}>
            <span className="flex items-start gap-2">
              <TriangleAlert size={16} aria-hidden="true" data-icon="TriangleAlert" style={{ color: "var(--warning)", flexShrink: 0, marginTop: 2 }} />
              <span className="text-sm text-[var(--ink-primary)]">
                <strong>{row.nodeName}:</strong>{" "}{row.message}
              </span>
            </span>
            <button type="button" onClick={() => onGoToNode(row)}
              className="inline-flex h-8 w-fit items-center rounded-lg border px-2 text-xs font-semibold text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
              style={{ background: "var(--surface-3)", borderColor: "rgba(255,255,255,0.10)" }}>
              {t("pipeline.problems.goToNode")}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface ProblemsPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The status pill the popover hangs from. */
  anchor: Element | null;
  onFocusNode?: (nodeId: string) => void;
}

/** Connected S7 list: merged client + server issues, anchored to the header pill. */
export function ProblemsPopover({ open, onOpenChange, anchor, onFocusNode }: ProblemsPopoverProps) {
  const t = useT();
  const { locale } = useLocale();
  const issues = usePipelineStore(s => s.issues);
  const graph = usePipelineStore(s => s.graph);
  const catalog = usePipelineStore(s => s.catalog.data);
  const select = usePipelineStore(s => s.select);
  const openSheet = usePipelineStore(s => s.openSheet);

  const rows = useMemo(
    () => problemRows(mergeIssues(issues.client, issues.server), graph, catalog, locale),
    [issues.client, issues.server, graph, catalog, locale],
  );
  const title = rows.length === 1
    ? t("pipeline.problems.titleOne")
    : t("pipeline.problems.titleOther", { count: rows.length });

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner anchor={anchor} side="bottom" align="end" sideOffset={8} className="z-50 outline-none">
          <PopoverPrimitive.Popup role="dialog" aria-label={title} className="outline-none"
            style={{ width: 360, padding: 12, borderRadius: 12, background: chrome.composer, border: "1px solid rgba(255,255,255,0.10)", boxShadow: chrome.composerShadow }}>
            <ProblemsListView rows={rows} onGoToNode={row => {
              gotoProblem(row, { select, openSheet, ...(onFocusNode ? { onFocusNode } : {}) });
              onOpenChange(false);
            }} />
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
