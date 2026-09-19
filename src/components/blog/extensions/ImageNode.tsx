"use client";

// Nodo `image` del artículo (10-09). Extiende @tiptap/extension-image con los
// atributos que el servidor valida (`upload_id`, `width`, `height`, `caption`):
// `src` DEBE ser la URL absoluta de un upload propio bajo `/media/`, así que la
// única vía de entrada es `insertUploadedImage(file)` (sube con `uploadImage` y
// luego inserta). Pegar o soltar ficheros de imagen en el editor pasa por ahí.

import Image, { type ImageOptions } from "@tiptap/extension-image";
import { mergeAttributes } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { Trash2 } from "lucide-react";
import { uploadImage, type UploadedImage } from "@/lib/profile";

export interface ImageNodeOptions extends ImageOptions {
  /** Sube el fichero y devuelve la URL/medidas; por defecto `uploadImage` (Django). */
  upload: (file: File) => Promise<UploadedImage>;
  /** Llamado cuando la subida falla (la UI muestra el toast). */
  onUploadError?: (error: unknown) => void;
}

export interface ImageNodeAttrs {
  src: string;
  upload_id: number;
  alt: string;
  width: number | null;
  height: number | null;
  caption: string;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    imageNode: {
      /** Sube `file` y, al terminar, inserta el nodo (en `pos` o en la selección). */
      insertUploadedImage: (file: File, pos?: number) => ReturnType;
    };
  }
}

const pluginKey = new PluginKey("quasarImageUpload");

function imageFiles(list: FileList | File[] | null | undefined): File[] {
  return Array.from(list ?? []).filter((f) => f.type.startsWith("image/"));
}

function ImageView({ node, updateAttributes, deleteNode, selected, editor }: NodeViewProps) {
  const attrs = node.attrs as ImageNodeAttrs;
  const editable = editor.isEditable;
  return (
    <NodeViewWrapper as="figure" className="qa-figure" data-selected={selected ? "true" : undefined}>
      <div className="qa-figure-frame">
        {/* eslint-disable-next-line @next/next/no-img-element -- upload del usuario, URL absoluta del Django */}
        <img
          src={attrs.src}
          alt={attrs.alt || ""}
          width={attrs.width ?? undefined}
          height={attrs.height ?? undefined}
          draggable={false}
        />
        {editable && (
          <button
            type="button"
            className="qa-figure-delete"
            title="Quitar imagen"
            aria-label="Quitar imagen"
            onClick={deleteNode}
            contentEditable={false}
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>
      {editable ? (
        <input
          className="qa-figcaption-input"
          value={attrs.caption ?? ""}
          placeholder="Pie de foto (opcional)"
          maxLength={300}
          onChange={(e) => updateAttributes({ caption: e.target.value })}
          // Sin esto ProseMirror se queda con el teclado y el input no recibe texto.
          onKeyDown={(e) => e.stopPropagation()}
        />
      ) : (
        attrs.caption && <figcaption>{attrs.caption}</figcaption>
      )}
    </NodeViewWrapper>
  );
}

export const ImageNode = Image.extend<ImageNodeOptions>({
  name: "image",

  addOptions() {
    const parent = this.parent?.();
    return {
      inline: false,
      allowBase64: false,
      HTMLAttributes: parent?.HTMLAttributes ?? {},
      resize: parent?.resize ?? false,
      upload: uploadImage,
      onUploadError: undefined,
    };
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      upload_id: {
        default: null,
        parseHTML: (el) => {
          const raw = el.getAttribute("data-upload-id");
          return raw ? Number(raw) : null;
        },
        renderHTML: (attrs) => (attrs.upload_id ? { "data-upload-id": String(attrs.upload_id) } : {}),
      },
      caption: {
        default: "",
        parseHTML: (el) => el.closest("figure")?.querySelector("figcaption")?.textContent ?? "",
        renderHTML: () => ({}),
      },
    };
  },

  parseHTML() {
    return [{ tag: "figure img[src]" }, { tag: "img[src]:not([src^=\"data:\"])" }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const caption = typeof node.attrs.caption === "string" ? node.attrs.caption : "";
    const img = ["img", mergeAttributes(this.options.HTMLAttributes, HTMLAttributes)] as const;
    return caption
      ? ["figure", { class: "qa-figure" }, img, ["figcaption", {}, caption]]
      : ["figure", { class: "qa-figure" }, img];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ImageView);
  },

  addCommands() {
    return {
      ...this.parent?.(),
      insertUploadedImage:
        (file, pos) =>
        ({ editor }) => {
          const { upload, onUploadError } = this.options;
          void (async () => {
            try {
              const up = await upload(file);
              const attrs: ImageNodeAttrs = {
                src: up.url,
                upload_id: up.id,
                alt: file.name.replace(/\.[^.]+$/, ""),
                width: up.width ?? null,
                height: up.height ?? null,
                caption: "",
              };
              const content = { type: this.name, attrs };
              if (editor.isDestroyed) return;
              if (typeof pos === "number") {
                editor.chain().focus().insertContentAt(pos, content).run();
              } else {
                editor.chain().focus().insertContent(content).run();
              }
            } catch (err) {
              onUploadError?.(err);
            }
          })();
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        key: pluginKey,
        props: {
          handlePaste: (_view, event) => {
            const files = imageFiles(event.clipboardData?.files);
            if (files.length === 0) return false;
            event.preventDefault();
            for (const file of files) editor.commands.insertUploadedImage(file);
            return true;
          },
          handleDrop: (view, event, _slice, moved) => {
            if (moved) return false;
            const files = imageFiles(event.dataTransfer?.files);
            if (files.length === 0) return false;
            event.preventDefault();
            const hit = view.posAtCoords({ left: event.clientX, top: event.clientY });
            for (const file of files) editor.commands.insertUploadedImage(file, hit?.pos);
            return true;
          },
        },
      }),
    ];
  },
});
