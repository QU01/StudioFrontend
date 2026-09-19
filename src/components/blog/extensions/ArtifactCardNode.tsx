"use client";

// Nodo `artifactCard` (10-09): tarjeta de un artefacto publicado (dataset,
// pipeline, checkpoint, …). attrs = {schema: 1, kind, id, published_artifact_id,
// title, summary, meta}. `meta` son los metadatos públicos inocuos que devuelve
// el servidor (`artifact_public_meta`), pintados como pares clave/valor.

import { Node, mergeAttributes } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { ExternalLink, Package, Settings2, Trash2 } from "lucide-react";
import { useAuth } from "@/components/auth/AuthContext";
import { PUBLIC_SITE_BASE } from "@/lib/auth";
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

/** Resumen compacto de los metadatos públicos: hasta 3 pares `clave: valor`. */
function metaSummary(meta: Record<string, unknown> | null): string {
  if (!meta || typeof meta !== "object") return "";
  return Object.entries(meta)
    .slice(0, 3)
    .map(([k, v]) => `${k}: ${formatMetaValue(v)}`)
    .join(" · ");
}

function ArtifactCardView({ node, updateAttributes, deleteNode, selected, editor, extension }: NodeViewProps) {
  const attrs = node.attrs as ArtifactCardAttrs;
  const options = extension.options as ArtifactCardOptions;
  const { user } = useAuth();
  const editable = editor.isEditable;
  const kindLabel = attrs.kind && attrs.kind in ARTIFACT_KIND_LABELS ? ARTIFACT_KIND_LABELS[attrs.kind as ArtifactKind] : "Artefacto";
  const sub = attrs.summary || metaSummary(attrs.meta) || (attrs.published_artifact_id ? `#${attrs.published_artifact_id} · publicado en tu perfil` : "Sin enlazar · elige un artefacto publicado");
  const profileUrl = user?.username ? `${PUBLIC_SITE_BASE.replace(/\/+$/, "")}/u/${user.username}` : null;
  // Tarjeta de referencia (10-14): acento magenta, icono de 44 px, KIND · título · resumen · "Ver en el perfil".
  return (
    <NodeViewWrapper className="qa-embed" data-selected={selected ? "true" : undefined}>
      <div className="qa-refcard qa-refcard--artifact" contentEditable={false}>
        <span className="qa-refcard-icon">
          <Package size={20} />
        </span>
        <span className="qa-refcard-text">
          <span className="qa-refcard-kind">{kindLabel}</span>
          <span className="qa-refcard-title">{attrs.title || "Artefacto sin título"}</span>
          <span className="qa-refcard-sub" title={sub}>{sub}</span>
        </span>
        <span className="qa-refcard-side">
          <a
            className="qa-refcard-link"
            href={profileUrl ?? "#"}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={profileUrl && attrs.published_artifact_id ? undefined : "true"}
            onClick={(e) => {
              if (!profileUrl || !attrs.published_artifact_id) e.preventDefault();
            }}
          >
            Ver en el perfil
            <ExternalLink size={12} />
          </a>
          {editable && (
            <span className="qa-refcard-actions">
              <button
                type="button"
                onClick={() => options.onConfigure?.(node, updateAttributes)}
                disabled={!options.onConfigure}
                title={options.onConfigure ? "Elegir artefacto" : "Disponible en el siguiente paso"}
              >
                <Settings2 size={12} />
                Configurar
              </button>
              <button type="button" onClick={deleteNode} title="Quitar artefacto" aria-label="Quitar artefacto" className="qa-danger qa-embed-iconbtn">
                <Trash2 size={13} />
              </button>
            </span>
          )}
        </span>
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
