"use client";

// Nodo `artifactCard` (10-09): tarjeta de un artefacto publicado (dataset,
// pipeline, checkpoint, …). attrs = {schema: 1, kind, id, published_artifact_id,
// title, summary, meta}. `meta` son los metadatos públicos inocuos que devuelve
// el servidor (`artifact_public_meta`), pintados como pares clave/valor.

import { Node, mergeAttributes } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { Package, Settings2, Trash2 } from "lucide-react";
import { intAttr, jsonAttr, stringAttr } from "./attrs";
import type { UpdateAttrs } from "./WidgetEmbedNode";

/** Espejo de `ARTIFACT_KINDS` en core/publishing.py. */
export const ARTIFACT_KINDS = [
  "dataset",
  "pipeline",
  "checkpoint",
  "designer",
  "domain_model",
  "cad_generator",
  "design_workflow",
  "phy_run",
] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

export const ARTIFACT_KIND_LABELS: Record<ArtifactKind, string> = {
  dataset: "Dataset",
  pipeline: "Pipeline",
  checkpoint: "Checkpoint",
  designer: "Diseñador",
  domain_model: "Modelo de dominio",
  cad_generator: "Generador CAD",
  design_workflow: "Flujo de diseño",
  phy_run: "Corrida Phy",
};

export interface ArtifactCardAttrs {
  schema: 1;
  kind: ArtifactKind | "";
  id: number | null;
  published_artifact_id: number | null;
  title: string;
  summary: string;
  meta: Record<string, unknown> | null;
}

export interface ArtifactCardOptions {
  HTMLAttributes: Record<string, unknown>;
  onConfigure?: (node: ProseMirrorNode, updateAttributes: UpdateAttrs) => void;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    artifactCard: {
      insertArtifactCard: (attrs: Omit<ArtifactCardAttrs, "schema">) => ReturnType;
    };
  }
}

function formatMetaValue(value: unknown): string {
  if (value == null) return "—";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : value.toFixed(3);
  if (typeof value === "string") return value.length > 80 ? `${value.slice(0, 77)}…` : value;
  if (Array.isArray(value)) return `${value.length} elementos`;
  return JSON.stringify(value).slice(0, 80);
}

function ArtifactCardView({ node, updateAttributes, deleteNode, selected, editor, extension }: NodeViewProps) {
  const attrs = node.attrs as ArtifactCardAttrs;
  const options = extension.options as ArtifactCardOptions;
  const editable = editor.isEditable;
  const kindLabel = attrs.kind && attrs.kind in ARTIFACT_KIND_LABELS ? ARTIFACT_KIND_LABELS[attrs.kind as ArtifactKind] : "Artefacto";
  const meta = attrs.meta && typeof attrs.meta === "object" ? Object.entries(attrs.meta).slice(0, 8) : [];
  return (
    <NodeViewWrapper className="qa-embed" data-selected={selected ? "true" : undefined}>
      <div className="qa-embed-card qa-embed-card--artifact" contentEditable={false}>
        <div className="qa-embed-head">
          <span className="qa-embed-kind">
            <Package size={13} />
            <span className="qa-badge">{kindLabel}</span>
          </span>
          <span className="qa-embed-meta">{attrs.published_artifact_id ? `#${attrs.published_artifact_id}` : "sin enlazar"}</span>
        </div>
        <div className="qa-embed-body">
          <strong>{attrs.title || "Artefacto sin título"}</strong>
          {attrs.summary && <span>{attrs.summary}</span>}
          {meta.length > 0 && (
            <dl className="qa-meta-grid">
              {meta.map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{formatMetaValue(value)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        {editable && (
          <div className="qa-embed-actions">
            <button
              type="button"
              onClick={() => options.onConfigure?.(node, updateAttributes)}
              disabled={!options.onConfigure}
              title={options.onConfigure ? "Elegir artefacto" : "Disponible en el siguiente paso"}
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
    </NodeViewWrapper>
  );
}

export const ArtifactCardNode = Node.create<ArtifactCardOptions>({
  name: "artifactCard",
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
      kind: stringAttr("data-kind"),
      id: intAttr("data-id"),
      published_artifact_id: intAttr("data-published-artifact-id"),
      title: stringAttr("data-title"),
      summary: stringAttr("data-summary"),
      meta: jsonAttr("data-meta"),
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="artifact-card"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-type": "artifact-card" }, this.options.HTMLAttributes, HTMLAttributes)];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ArtifactCardView);
  },

  addCommands() {
    return {
      insertArtifactCard:
        (attrs) =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs: { schema: 1, ...attrs } }),
    };
  },
});
