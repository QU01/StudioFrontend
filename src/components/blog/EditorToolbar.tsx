"use client";

// Barra de herramientas del editor de artículos (10-09). Estado activo vía
// `useEditorState` (re-render sólo cuando cambia lo que se pinta).
//
// 10-14: píldora flotante centrada (sticky en la columna de escritura), botones
// con `aria-pressed` y separadores por grupo; el orden sigue el mockup (formato en
// línea · bloques · inserciones) y el botón Widget lleva el acento cian. Deshacer/
// rehacer salen de la barra (Ctrl+Z / Ctrl+Shift+Z siguen funcionando) para que la
// píldora quepa en una fila junto a la barra lateral de la app.

import { type ReactNode } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import {
  Bold,
  Code,
  Code2,
  Image as ImageIcon,
  Italic,
  LayoutDashboard,
  Link2,
  List,
  ListOrdered,
  Minus,
  Package,
  Quote,
  Strikethrough,
  Underline,
} from "lucide-react";
import { useT } from "@/lib/i18n";
import { isAllowedHref, pickImageAndInsert, type SlashCallbacks } from "./extensions";

interface EditorToolbarProps {
  editor: Editor | null;
  callbacks: SlashCallbacks;
}

/**
 * Con `immediatelyRender: false` el editor llega `null` en el primer render y
 * `useEditorState` no refresca su snapshot hasta la primera transacción: la barra
 * real sólo se monta cuando ya hay editor, así el estado inicial es correcto.
 */
export function EditorToolbar({ editor, callbacks }: EditorToolbarProps) {
  if (!editor) return <div className="qa-toolbar" aria-hidden="true" />;
  return <ToolbarBody editor={editor} callbacks={callbacks} />;
}

/** Icono de widget del mockup (línea quebrada sobre una base). */
function WidgetGlyph() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M4 20h16" />
      <path d="m6 16 4-9 4 6 2-3 2 6" />
    </svg>
  );
}

function ToolbarBody({ editor, callbacks }: { editor: Editor; callbacks: SlashCallbacks }) {
  const t = useT();
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      link: e.isActive("link"),
      h1: e.isActive("heading", { level: 1 }),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      bulletList: e.isActive("bulletList"),
      orderedList: e.isActive("orderedList"),
      blockquote: e.isActive("blockquote"),
      codeBlock: e.isActive("codeBlock"),
    }),
  });

  const chain = () => editor.chain().focus();

  const setLink = () => {
    const previous = (editor.getAttributes("link").href as string | undefined) ?? "";
    // Prompt nativo: suficiente para el borrador; 10-10 puede sustituirlo por un popover.
    const url = window.prompt(t("blog.toolbar.linkPrompt"), previous);
    if (url === null) return;
    const href = url.trim();
    if (!href) {
      chain().extendMarkRange("link").unsetLink().run();
      return;
    }
    if (!isAllowedHref(href)) return;
    const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(href) ? href : `https://${href}`;
    chain().extendMarkRange("link").setLink({ href: withScheme }).run();
  };

  return (
    <div className="qa-toolbar" role="toolbar" aria-label="Formato">
      <Group>
        <Btn label={t("blog.toolbar.bold")} active={state.bold} onClick={() => chain().toggleBold().run()}>
          <Bold size={15} />
        </Btn>
        <Btn label={t("blog.toolbar.italic")} active={state.italic} onClick={() => chain().toggleItalic().run()}>
          <Italic size={15} />
        </Btn>
        <Btn label={t("blog.toolbar.underline")} active={state.underline} onClick={() => chain().toggleUnderline().run()}>
          <Underline size={15} />
        </Btn>
        <Btn label={t("blog.toolbar.strike")} active={state.strike} onClick={() => chain().toggleStrike().run()}>
          <Strikethrough size={15} />
        </Btn>
        <Btn label={t("blog.toolbar.code")} active={state.code} onClick={() => chain().toggleCode().run()}>
          <Code size={15} />
        </Btn>
        <Btn label={t("blog.toolbar.link")} active={state.link} onClick={setLink}>
          <Link2 size={15} />
        </Btn>
      </Group>
      <Group>
        <Btn label={t("blog.toolbar.h1")} active={state.h1} onClick={() => chain().toggleHeading({ level: 1 }).run()}>
          <span className="qa-toolbar-h">H1</span>
        </Btn>
        <Btn label={t("blog.toolbar.h2")} active={state.h2} onClick={() => chain().toggleHeading({ level: 2 }).run()}>
          <span className="qa-toolbar-h">H2</span>
        </Btn>
        <Btn label={t("blog.toolbar.h3")} active={state.h3} onClick={() => chain().toggleHeading({ level: 3 }).run()}>
          <span className="qa-toolbar-h">H3</span>
        </Btn>
        <Btn label={t("blog.toolbar.quote")} active={state.blockquote} onClick={() => chain().toggleBlockquote().run()}>
          <Quote size={15} />
        </Btn>
        <Btn label={t("blog.toolbar.bulletList")} active={state.bulletList} onClick={() => chain().toggleBulletList().run()}>
          <List size={15} />
        </Btn>
        <Btn label={t("blog.toolbar.orderedList")} active={state.orderedList} onClick={() => chain().toggleOrderedList().run()}>
          <ListOrdered size={15} />
        </Btn>
        <Btn label={t("blog.toolbar.codeBlock")} active={state.codeBlock} onClick={() => chain().toggleCodeBlock().run()}>
          <Code2 size={15} />
        </Btn>
        <Btn label={t("blog.toolbar.hr")} onClick={() => chain().setHorizontalRule().run()}>
          <Minus size={15} />
        </Btn>
      </Group>
      <Group>
        <Btn label={t("blog.toolbar.image")} onClick={() => pickImageAndInsert(editor)}>
          <ImageIcon size={15} />
        </Btn>
        <Btn
          label={t("blog.toolbar.widget")}
          accent
          onClick={() => (callbacks.onInsertWidget ? callbacks.onInsertWidget(editor) : callbacks.onUnavailable?.("Widget"))}
        >
          <WidgetGlyph />
        </Btn>
        <Btn
          label={t("blog.toolbar.dashboard")}
          onClick={() => (callbacks.onInsertDashboard ? callbacks.onInsertDashboard(editor) : callbacks.onUnavailable?.("Dashboard"))}
        >
          <LayoutDashboard size={15} />
        </Btn>
        <Btn
          label={t("blog.toolbar.artifact")}
          onClick={() => (callbacks.onInsertArtifact ? callbacks.onInsertArtifact(editor) : callbacks.onUnavailable?.("Artefacto"))}
        >
          <Package size={15} />
        </Btn>
      </Group>
    </div>
  );
}

function Group({ children }: { children: ReactNode }) {
  return <div className="qa-toolbar-group">{children}</div>;
}

function Btn({
  label,
  active,
  accent,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  accent?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active ? "true" : "false"}
      disabled={disabled}
      className={accent ? "qa-toolbar-btn qa-toolbar-btn--accent" : "qa-toolbar-btn"}
      // mousedown preventDefault: no robar el foco (ni la selección) al editor.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
