// Comando `/` del editor de artículos (10-09), sobre @tiptap/suggestion.
//
// Bloques básicos (títulos, listas, cita, código, separador) e inserciones
// (imagen → selector de ficheros → `insertUploadedImage`). Widget/Dashboard/
// Artefacto delegan en `editor.storage.slash.callbacks` — el gancho que 10-10
// rellena con los selectores; sin callback avisan "Disponible en el siguiente
// paso" (vía `onUnavailable`, que la UI conecta al toast).

import { Extension, type Editor, type Range } from "@tiptap/core";
import { ReactRenderer } from "@tiptap/react";
import Suggestion, { type SuggestionOptions, type SuggestionProps } from "@tiptap/suggestion";
import { PluginKey } from "@tiptap/pm/state";
import {
  Code2,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  LayoutDashboard,
  LayoutPanelTop,
  List,
  ListOrdered,
  Minus,
  Package,
  Quote,
} from "lucide-react";
import { SlashMenu, type SlashItem, type SlashMenuHandle } from "./SlashMenu";

export interface SlashCallbacks {
  /** Abre el selector de widgets (10-10). El editor ya tiene el foco y el `/` borrado. */
  onInsertWidget?: (editor: Editor) => void;
  onInsertDashboard?: (editor: Editor) => void;
  onInsertArtifact?: (editor: Editor) => void;
  /** Aviso cuando una inserción no tiene callback todavía. */
  onUnavailable?: (what: string) => void;
}

export interface SlashCommandOptions {
  callbacks: SlashCallbacks;
  suggestion: Partial<SuggestionOptions<SlashItem, SlashItem>>;
}

export interface SlashCommandStorage {
  callbacks: SlashCallbacks;
}

const ACCEPT_IMAGES = "image/png,image/jpeg,image/webp";

/** Abre el selector nativo de ficheros y sube la primera imagen elegida. */
export function pickImageAndInsert(editor: Editor): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ACCEPT_IMAGES;
  input.style.display = "none";
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    input.remove();
    if (file) editor.commands.insertUploadedImage(file);
  });
  document.body.appendChild(input);
  input.click();
}

type Runner = (editor: Editor, range: Range, callbacks: SlashCallbacks) => void;

interface SlashDef extends SlashItem {
  run: Runner;
}

const clear = (editor: Editor, range: Range) => editor.chain().focus().deleteRange(range);

export const SLASH_ITEMS: SlashDef[] = [
  {
    id: "h1",
    title: "Título 1",
    description: "Encabezado principal",
    icon: Heading1,
    keywords: ["h1", "heading", "titulo"],
    run: (e, r) => clear(e, r).setNode("heading", { level: 1 }).run(),
  },
  {
    id: "h2",
    title: "Título 2",
    description: "Sección",
    icon: Heading2,
    keywords: ["h2", "heading", "titulo"],
    run: (e, r) => clear(e, r).setNode("heading", { level: 2 }).run(),
  },
  {
    id: "h3",
    title: "Título 3",
    description: "Subsección",
    icon: Heading3,
    keywords: ["h3", "heading", "titulo"],
    run: (e, r) => clear(e, r).setNode("heading", { level: 3 }).run(),
  },
  {
    id: "bullet",
    title: "Lista",
    description: "Lista con viñetas",
    icon: List,
    keywords: ["ul", "bullet", "lista"],
    run: (e, r) => clear(e, r).toggleBulletList().run(),
  },
  {
    id: "ordered",
    title: "Lista numerada",
    description: "Lista con números",
    icon: ListOrdered,
    keywords: ["ol", "ordered", "numerada"],
    run: (e, r) => clear(e, r).toggleOrderedList().run(),
  },
  {
    id: "quote",
    title: "Cita",
    description: "Bloque de cita",
    icon: Quote,
    keywords: ["blockquote", "cita"],
    run: (e, r) => clear(e, r).toggleBlockquote().run(),
  },
  {
    id: "code",
    title: "Código",
    description: "Bloque de código",
    icon: Code2,
    keywords: ["code", "codigo", "pre"],
    run: (e, r) => clear(e, r).toggleCodeBlock().run(),
  },
  {
    id: "hr",
    title: "Separador",
    description: "Línea horizontal",
    icon: Minus,
    keywords: ["hr", "divider", "separador"],
    run: (e, r) => clear(e, r).setHorizontalRule().run(),
  },
  {
    id: "image",
    title: "Imagen",
    description: "Subir una imagen (PNG, JPEG, WebP)",
    icon: ImageIcon,
    keywords: ["img", "imagen", "foto"],
    run: (e, r) => {
      clear(e, r).run();
      pickImageAndInsert(e);
    },
  },
  {
    id: "widget",
    title: "Widget",
    description: "Incrustar un widget del Dashboard Builder",
    icon: LayoutPanelTop,
    keywords: ["widget", "grafico", "chart"],
    run: (e, r, cb) => {
      clear(e, r).run();
      if (cb.onInsertWidget) cb.onInsertWidget(e);
      else cb.onUnavailable?.("Widget");
    },
  },
  {
    id: "dashboard",
    title: "Dashboard",
    description: "Incrustar un dashboard publicado",
    icon: LayoutDashboard,
    keywords: ["dashboard", "tablero"],
    run: (e, r, cb) => {
      clear(e, r).run();
      if (cb.onInsertDashboard) cb.onInsertDashboard(e);
      else cb.onUnavailable?.("Dashboard");
    },
  },
  {
    id: "artifact",
    title: "Artefacto",
    description: "Tarjeta de un artefacto publicado",
    icon: Package,
    keywords: ["artefacto", "artifact", "dataset", "pipeline", "checkpoint"],
    run: (e, r, cb) => {
      clear(e, r).run();
      if (cb.onInsertArtifact) cb.onInsertArtifact(e);
      else cb.onUnavailable?.("Artefacto");
    },
  },
];

function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

export function filterSlashItems(query: string): SlashDef[] {
  const q = normalize(query.trim());
  if (!q) return SLASH_ITEMS;
  return SLASH_ITEMS.filter(
    (item) => normalize(item.title).includes(q) || (item.keywords ?? []).some((k) => normalize(k).includes(q)),
  );
}

export const slashPluginKey = new PluginKey("quasarSlash");

export const SlashCommand = Extension.create<SlashCommandOptions, SlashCommandStorage>({
  name: "slash",

  addOptions() {
    return { callbacks: {}, suggestion: {} };
  },

  addStorage() {
    return { callbacks: this.options.callbacks };
  },

  addProseMirrorPlugins() {
    const storage = this.storage;
    return [
      Suggestion<SlashItem, SlashItem>({
        pluginKey: slashPluginKey,
        editor: this.editor,
        char: "/",
        startOfLine: false,
        allowSpaces: false,
        items: ({ query }) => filterSlashItems(query),
        command: ({ editor, range, props }) => {
          const def = SLASH_ITEMS.find((i) => i.id === props.id);
          def?.run(editor, range, storage.callbacks);
        },
        allow: ({ state, range }) => {
          // Sólo dentro de párrafos vacíos o texto plano; nunca en bloques de código.
          const $from = state.doc.resolve(range.from);
          return $from.parent.type.name !== "codeBlock";
        },
        render: () => {
          let component: ReactRenderer<SlashMenuHandle, { items: SlashItem[]; command: (item: SlashItem) => void }> | null = null;
          let unmount: (() => void) | null = null;
          return {
            onStart: (props: SuggestionProps<SlashItem, SlashItem>) => {
              component = new ReactRenderer(SlashMenu, {
                editor: props.editor,
                props: { items: props.items, command: props.command },
              });
              unmount = props.mount(component.element);
            },
            onUpdate: (props) => {
              component?.updateProps({ items: props.items, command: props.command });
            },
            // Escape lo gestiona el propio plugin (llama a onExit).
            onKeyDown: ({ event }) => component?.ref?.onKeyDown(event) ?? false,
            onExit: () => {
              unmount?.();
              unmount = null;
              component?.destroy();
              component = null;
            },
          };
        },
        ...this.options.suggestion,
      }),
    ];
  },
});
