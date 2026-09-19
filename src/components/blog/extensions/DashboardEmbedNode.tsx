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
  // Tarjeta de referencia (10-14): icono · DASHBOARD · título · ruta · abrir / configurar / quitar.
  return (
    <NodeViewWrapper className="qa-embed" data-selected={selected ? "true" : undefined}>
      <div className="qa-refcard qa-refcard--dashboard" contentEditable={false}>
        <span className="qa-refcard-icon">
          <LayoutDashboard size={20} />
        </span>
        <span className="qa-refcard-text">
          <span className="qa-refcard-kind">Dashboard · {attrs.display === "compact" ? "compacto" : "completo"}</span>
          <span className="qa-refcard-title">{attrs.title || "Dashboard sin título"}</span>
          <span className="qa-refcard-sub qa-mono">
            {attrs.username && attrs.slug ? `/u/${attrs.username}/d/${attrs.slug}` : "Sin enlazar · elige un dashboard publicado"}
            {attrs.published_dashboard_id ? ` · #${attrs.published_dashboard_id}` : ""}
          </span>
        </span>
        <span className="qa-refcard-side">
          <a
            className="qa-refcard-link"
            href={url ?? "#"}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={url ? undefined : "true"}
            onClick={(e) => {
              if (!url) e.preventDefault();
            }}
            title="Abrir el dashboard publicado"
          >
            Abrir dashboard
            <ExternalLink size={12} />
          </a>
          {editable && (
            <span className="qa-refcard-actions">
              <button
                type="button"
                onClick={() => options.onConfigure?.(node, updateAttributes)}
                disabled={!options.onConfigure}
                title={options.onConfigure ? "Elegir dashboard" : "Disponible en el siguiente paso"}
              >
                <Settings2 size={12} />
                Configurar
              </button>
              <button type="button" onClick={deleteNode} title="Quitar dashboard" aria-label="Quitar dashboard" className="qa-danger qa-embed-iconbtn">
                <Trash2 size={13} />
              </button>
            </span>
          )}
        </span>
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
