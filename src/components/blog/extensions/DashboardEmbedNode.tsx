"use client";

// Nodo `dashboardEmbed` (10-09): referencia a un dashboard YA publicado del mismo
// autor. attrs = {schema: 1, published_dashboard_id, slug, username, title,
// display: "full" | "compact"}. Tarjeta de marcador en este plan; 10-10 enchufa
// el selector vía `options.onConfigure` y el render en vivo en la vista previa.

import { Node, mergeAttributes } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { ExternalLink, LayoutDashboard, Settings2, Trash2 } from "lucide-react";
import { PUBLIC_SITE_BASE } from "@/lib/auth";
import { publicDashboardUrl } from "@/lib/publishing";
import { intAttr, stringAttr } from "./attrs";
import type { UpdateAttrs } from "./WidgetEmbedNode";

export type DashboardEmbedDisplay = "full" | "compact";

export interface DashboardEmbedAttrs {
  schema: 1;
  published_dashboard_id: number | null;
  slug: string;
  username: string;
  title: string;
  display: DashboardEmbedDisplay;
}

export interface DashboardEmbedOptions {
  HTMLAttributes: Record<string, unknown>;
  onConfigure?: (node: ProseMirrorNode, updateAttributes: UpdateAttrs) => void;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    dashboardEmbed: {
      insertDashboardEmbed: (attrs: Omit<DashboardEmbedAttrs, "schema" | "display"> & { display?: DashboardEmbedDisplay }) => ReturnType;
    };
  }
}

function DashboardEmbedView({ node, updateAttributes, deleteNode, selected, editor, extension }: NodeViewProps) {
  const attrs = node.attrs as DashboardEmbedAttrs;
  const options = extension.options as DashboardEmbedOptions;
  const editable = editor.isEditable;
  const url = attrs.username && attrs.slug ? publicDashboardUrl(PUBLIC_SITE_BASE, attrs.username, attrs.slug) : null;
  return (
    <NodeViewWrapper className="qa-embed" data-selected={selected ? "true" : undefined}>
      <div className="qa-embed-card qa-embed-card--dashboard" contentEditable={false}>
        <div className="qa-embed-head">
          <span className="qa-embed-kind">
            <LayoutDashboard size={13} />
            Dashboard · {attrs.display === "compact" ? "compacto" : "completo"}
          </span>
          <span className="qa-embed-meta">{attrs.published_dashboard_id ? `#${attrs.published_dashboard_id}` : "sin enlazar"}</span>
        </div>
        <div className="qa-embed-body">
          <strong>{attrs.title || "Dashboard sin título"}</strong>
          <span className="qa-mono">{attrs.username && attrs.slug ? `/u/${attrs.username}/d/${attrs.slug}` : "—"}</span>
        </div>
        <div className="qa-embed-actions">
          <button
            type="button"
            disabled={!url}
            onClick={() => url && window.open(url, "_blank", "noopener")}
            title="Abrir el dashboard publicado"
          >
            <ExternalLink size={13} />
            Abrir dashboard
          </button>
          {editable && (
            <>
              <button
                type="button"
                onClick={() => options.onConfigure?.(node, updateAttributes)}
                disabled={!options.onConfigure}
                title={options.onConfigure ? "Elegir dashboard" : "Disponible en el siguiente paso"}
              >
                <Settings2 size={13} />
                Configurar
              </button>
              <button type="button" onClick={deleteNode} title="Quitar" className="qa-danger">
                <Trash2 size={13} />
                Quitar
              </button>
            </>
          )}
        </div>
      </div>
    </NodeViewWrapper>
  );
}

export const DashboardEmbedNode = Node.create<DashboardEmbedOptions>({
  name: "dashboardEmbed",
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
      published_dashboard_id: intAttr("data-published-dashboard-id"),
      slug: stringAttr("data-slug"),
      username: stringAttr("data-username"),
      title: stringAttr("data-title"),
      display: {
        default: "full",
        parseHTML: (el) => (el.getAttribute("data-display") === "compact" ? "compact" : "full"),
        renderHTML: (attrs) => ({ "data-display": attrs.display === "compact" ? "compact" : "full" }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="dashboard-embed"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-type": "dashboard-embed" }, this.options.HTMLAttributes, HTMLAttributes)];
  },

  addNodeView() {
    return ReactNodeViewRenderer(DashboardEmbedView);
  },

  addCommands() {
    return {
      insertDashboardEmbed:
        (attrs) =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs: { schema: 1, display: "full", ...attrs } }),
    };
  },
});
