"use client";

// Nodo `widgetEmbed` (10-09): un widget del Dashboard Builder incrustado en el
// artículo. attrs = {schema: 1, h (filas de 80 px, 1-40), caption, widget: Widget}.
// El borrador puede carecer de `data_snapshot`; al publicar (10-10) se congela.
//
// En este plan la vista es una TARJETA DE MARCADOR: muestra tipo/título/alto y
// dos acciones. "Configurar" delega en `options.onConfigure` — el gancho por el
// que 10-10 enchufa el selector real sin tocar el esquema.

import { Node, mergeAttributes } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { LayoutPanelTop, Settings2, Trash2 } from "lucide-react";
import type { Widget } from "@/components/dashboard-builder/types";
import { ROW_HEIGHT } from "@/lib/publishing";
import { jsonAttr, stringAttr } from "./attrs";

export type UpdateAttrs = (attrs: Record<string, unknown>) => void;

export interface WidgetEmbedAttrs {
  schema: 1;
  h: number;
  caption: string;
  widget: Widget | null;
}

export interface WidgetEmbedOptions {
  HTMLAttributes: Record<string, unknown>;
  /** Abre el configurador del widget (10-10). Recibe el nodo y `updateAttributes`. */
  onConfigure?: (node: ProseMirrorNode, updateAttributes: UpdateAttrs) => void;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    widgetEmbed: {
      insertWidgetEmbed: (attrs: Partial<WidgetEmbedAttrs> & { widget: Widget }) => ReturnType;
    };
  }
}

export const MAX_EMBED_ROWS = 40;

export function clampRows(h: unknown, fallback = 4): number {
  const n = typeof h === "number" && Number.isFinite(h) ? Math.round(h) : fallback;
  return Math.min(MAX_EMBED_ROWS, Math.max(1, n));
}

function widgetTitle(widget: Widget | null): string {
  if (!widget) return "Sin widget";
  const title = widget.config?.title;
  return typeof title === "string" && title.trim() ? title : widget.type;
}

function WidgetEmbedView({ node, updateAttributes, deleteNode, selected, editor, extension }: NodeViewProps) {
  const attrs = node.attrs as WidgetEmbedAttrs;
  const options = extension.options as WidgetEmbedOptions;
  const editable = editor.isEditable;
  const rows = clampRows(attrs.h);
  return (
    <NodeViewWrapper className="qa-embed" data-selected={selected ? "true" : undefined}>
      <div className="qa-embed-card" style={{ minHeight: rows * ROW_HEIGHT }} contentEditable={false}>
        <div className="qa-embed-head">
          <span className="qa-embed-kind">
            <LayoutPanelTop size={13} />
            Widget · {attrs.widget?.type ?? "—"}
          </span>
          <span className="qa-embed-meta">
            {rows} {rows === 1 ? "fila" : "filas"} · {rows * ROW_HEIGHT}px
          </span>
        </div>
        <div className="qa-embed-body">
          <strong>{widgetTitle(attrs.widget)}</strong>
          <span>El widget se renderiza en la vista previa y al publicar.</span>
        </div>
        {editable && (
          <div className="qa-embed-actions">
            <button
              type="button"
              onClick={() => options.onConfigure?.(node, updateAttributes)}
              disabled={!options.onConfigure}
              title={options.onConfigure ? "Configurar widget" : "Disponible en el siguiente paso"}
            >
              <Settings2 size={13} />
              Configurar
            </button>
            <button type="button" onClick={deleteNode} title="Quitar" className="qa-danger">
              <Trash2 size={13} />
              Quitar
            </button>
          </div>
        )}
      </div>
      {editable ? (
        <input
          className="qa-figcaption-input"
          value={attrs.caption ?? ""}
          placeholder="Pie del widget (opcional)"
          maxLength={300}
          onChange={(e) => updateAttributes({ caption: e.target.value })}
          onKeyDown={(e) => e.stopPropagation()}
        />
      ) : (
        attrs.caption && <figcaption className="qa-embed-caption">{attrs.caption}</figcaption>
      )}
    </NodeViewWrapper>
  );
}

export const WidgetEmbedNode = Node.create<WidgetEmbedOptions>({
  name: "widgetEmbed",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { HTMLAttributes: {}, onConfigure: undefined };
  },

  addAttributes() {
    return {
      schema: { default: 1 },
      h: {
        default: 4,
        parseHTML: (el) => clampRows(Number(el.getAttribute("data-h"))),
        renderHTML: (attrs) => ({ "data-h": String(clampRows(attrs.h)) }),
      },
      caption: stringAttr("data-caption"),
      widget: jsonAttr("data-widget"),
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="widget-embed"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-type": "widget-embed" }, this.options.HTMLAttributes, HTMLAttributes)];
  },

  addNodeView() {
    return ReactNodeViewRenderer(WidgetEmbedView);
  },

  addCommands() {
    return {
      insertWidgetEmbed:
        (attrs) =>
        ({ commands }) =>
          commands.insertContent({
            type: this.name,
            attrs: { schema: 1, h: clampRows(attrs.h), caption: attrs.caption ?? "", widget: attrs.widget },
          }),
    };
  },
});
