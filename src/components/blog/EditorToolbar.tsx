"use client";

// Barra de herramientas del editor de artículos (10-09). Estado activo vía
// `useEditorState` (re-render sólo cuando cambia lo que se pinta).

import { type ReactNode } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import {
  Bold,
  Code,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  LayoutDashboard,
  LayoutPanelTop,
  Link2,
  List,
  ListOrdered,
  Minus,
  Package,
  Quote,
  Redo2,
  Strikethrough,
  Underline,
  Undo2,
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
  if (!editor) return <div className="qa-toolbar" aria-hidden />;
  return <ToolbarBody editor={editor} callbacks={callbacks} />;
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
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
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
        <Btn label={t("blog.toolbar.undo")} onClick={() => chain().undo().run()} disabled={!state.canUndo}>
          <Undo2 size={14} />
        </Btn>
        <Btn label={t("blog.toolbar.redo")} onClick={() => chain().redo().run()} disabled={!state.canRedo}>
          <Redo2 size={14} />
        </Btn>
      </Group>
      <Group>
        <Btn label={t("blog.toolbar.h1")} active={state.h1} onClick={() => chain().toggleHeading({ level: 1 }).run()}>
          <Heading1 size={14} />
        </Btn>
        <Btn label={t("blog.toolbar.h2")} active={state.h2} onClick={() => chain().toggleHeading({ level: 2 }).run()}>
          <Heading2 size={14} />
        </Btn>
        <Btn label={t("blog.toolbar.h3")} active={state.h3} onClick={() => chain().toggleHeading({ level: 3 }).run()}>
          <Heading3 size={14} />
        </Btn>
      </Group>
      <Group>
        <Btn label={t("blog.toolbar.bold")} active={state.bold} onClick={() => chain().toggleBold().run()}>
          <Bold size={14} />
        </Btn>
        <Btn label={t("blog.toolbar.italic")} active={state.italic} onClick={() => chain().toggleItalic().run()}>
          <Italic size={14} />
        </Btn>
        <Btn label={t("blog.toolbar.underline")} active={state.underline} onClick={() => chain().toggleUnderline().run()}>
          <Underline size={14} />
        </Btn>
        <Btn label={t("blog.toolbar.strike")} active={state.strike} onClick={() => chain().toggleStrike().run()}>
          <Strikethrough size={14} />
        </Btn>
        <Btn label={t("blog.toolbar.code")} active={state.code} onClick={() => chain().toggleCode().run()}>
          <Code size={14} />
        </Btn>
        <Btn label={t("blog.toolbar.link")} active={state.link} onClick={setLink}>
          <Link2 size={14} />
        </Btn>
      </Group>
      <Group>
        <Btn label={t("blog.toolbar.bulletList")} active={state.bulletList} onClick={() => chain().toggleBulletList().run()}>
          <List size={14} />
        </Btn>
        <Btn label={t("blog.toolbar.orderedList")} active={state.orderedList} onClick={() => chain().toggleOrderedList().run()}>
          <ListOrdered size={14} />
        </Btn>
        <Btn label={t("blog.toolbar.quote")} active={state.blockquote} onClick={() => chain().toggleBlockquote().run()}>
          <Quote size={14} />
        </Btn>
        <Btn label={t("blog.toolbar.codeBlock")} active={state.codeBlock} onClick={() => chain().toggleCodeBlock().run()}>
          <Code2 size={14} />
        </Btn>
        <Btn label={t("blog.toolbar.hr")} onClick={() => chain().setHorizontalRule().run()}>
          <Minus size={14} />
        </Btn>
      </Group>
      <Group>
        <Btn label={t("blog.toolbar.image")} onClick={() => pickImageAndInsert(editor)}>
          <ImageIcon size={14} />
        </Btn>
        <Btn
          label={t("blog.toolbar.widget")}
          onClick={() => (callbacks.onInsertWidget ? callbacks.onInsertWidget(editor) : callbacks.onUnavailable?.("Widget"))}
        >
          <LayoutPanelTop size={14} />
        </Btn>
        <Btn
          label={t("blog.toolbar.dashboard")}
          onClick={() => (callbacks.onInsertDashboard ? callbacks.onInsertDashboard(editor) : callbacks.onUnavailable?.("Dashboard"))}
        >
          <LayoutDashboard size={14} />
        </Btn>
        <Btn
          label={t("blog.toolbar.artifact")}
          onClick={() => (callbacks.onInsertArtifact ? callbacks.onInsertArtifact(editor) : callbacks.onUnavailable?.("Artefacto"))}
        >
          <Package size={14} />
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
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      data-active={active ? "true" : undefined}
      className="qa-toolbar-btn"
      // mousedown preventDefault: no robar el foco (ni la selección) al editor.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
