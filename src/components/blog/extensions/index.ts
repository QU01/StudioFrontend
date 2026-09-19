// Conjunto de extensiones del editor de artículos (10-09).
//
// El esquema resultante es EXACTAMENTE la lista blanca del servidor
// (core/publishing.py: ALLOWED_NODES / ALLOWED_MARKS): StarterKit v3 trae
// paragraph/heading/lists/blockquote/codeBlock/horizontalRule/hardBreak y las
// marcas bold/italic/strike/code/underline/link; aquí se limitan los niveles de
// título a 1-4 y los enlaces a http(s)/mailto. Los cuatro nodos propios se
// añaden encima. `buildExtensions()` también sirve para `getSchema()` sin
// editor (articleMarkdown.ts y el harness).

import StarterKit from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extensions";
import type { Extensions } from "@tiptap/core";
import { ImageNode, type ImageNodeOptions } from "./ImageNode";
import { WidgetEmbedNode, type WidgetEmbedOptions } from "./WidgetEmbedNode";
import { DashboardEmbedNode, type DashboardEmbedOptions } from "./DashboardEmbedNode";
import { ArtifactCardNode, type ArtifactCardOptions } from "./ArtifactCardNode";
import { SlashCommand, type SlashCallbacks } from "./SlashCommand";

export { ImageNode, WidgetEmbedNode, DashboardEmbedNode, ArtifactCardNode, SlashCommand };
export type { ImageNodeOptions, WidgetEmbedOptions, DashboardEmbedOptions, ArtifactCardOptions, SlashCallbacks };
export { pickImageAndInsert, SLASH_ITEMS, filterSlashItems } from "./SlashCommand";
export { ARTIFACT_KINDS, ARTIFACT_KIND_LABELS } from "./ArtifactCardNode";
export { clampRows, MAX_EMBED_ROWS } from "./WidgetEmbedNode";
export type { ImageNodeAttrs } from "./ImageNode";
export type { WidgetEmbedAttrs, UpdateAttrs } from "./WidgetEmbedNode";
export type { DashboardEmbedAttrs, DashboardEmbedDisplay } from "./DashboardEmbedNode";
export type { ArtifactCardAttrs, ArtifactKind } from "./ArtifactCardNode";

/** Ganchos que 10-10 rellena (selectores de widget/dashboard/artefacto). */
export interface EditorCallbacks extends SlashCallbacks {
  onConfigureWidget?: WidgetEmbedOptions["onConfigure"];
  onConfigureDashboard?: DashboardEmbedOptions["onConfigure"];
  onConfigureArtifact?: ArtifactCardOptions["onConfigure"];
  onUploadError?: ImageNodeOptions["onUploadError"];
  placeholder?: string;
}

export const DEFAULT_PLACEHOLDER = "Escribe tu artículo… usa / para insertar";

/** ¿`href` pasa el filtro del servidor? Sólo http(s) y mailto (o sin esquema). */
export function isAllowedHref(url: string): boolean {
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(url.trim());
  if (!m) return true;
  const scheme = m[1].toLowerCase();
  return scheme === "http" || scheme === "https" || scheme === "mailto";
}

export function buildExtensions(callbacks: EditorCallbacks = {}): Extensions {
  const {
    onConfigureWidget,
    onConfigureDashboard,
    onConfigureArtifact,
    onUploadError,
    placeholder,
    ...slashCallbacks
  } = callbacks;
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4] },
      codeBlock: { HTMLAttributes: { class: "qa-code" } },
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        defaultProtocol: "https",
        isAllowedUri: (url, ctx) => ctx.defaultValidate(url) && isAllowedHref(url),
        HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank" },
      },
      // El documento siempre termina en un párrafo: se puede escribir después de un embed.
      trailingNode: { node: "paragraph" },
    }),
    Placeholder.configure({ placeholder: placeholder ?? DEFAULT_PLACEHOLDER }),
    ImageNode.configure({ onUploadError }),
    WidgetEmbedNode.configure({ onConfigure: onConfigureWidget }),
    DashboardEmbedNode.configure({ onConfigure: onConfigureDashboard }),
    ArtifactCardNode.configure({ onConfigure: onConfigureArtifact }),
    SlashCommand.configure({ callbacks: slashCallbacks }),
  ];
}
