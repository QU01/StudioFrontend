"use client";

// Monaco para UNA celda, la que se está editando; las demás se pintan con Prism (`StaticCode`). Un notebook de cien
// celdas con cien Monacos abiertos no se puede usar.
import dynamic from "next/dynamic";
import type { Monaco, OnMount } from "@monaco-editor/react";
import type { editor, Position } from "monaco-editor";
import Prism from "prismjs";
import "prismjs/components/prism-python";
import "prismjs/components/prism-markdown";
import { memo, useMemo, useRef, useState } from "react";
import { notebooksApi } from "@/lib/notebooks";
import { useNotebook } from "@/stores/notebook";

const MonacoEditor = dynamic(() => import("@/components/ui/MonacoEditor"), { ssr: false });

const FONT = 13;
const LINE = 20;
const PAD = 8;

export interface EditorKeys {
  run: (then: "stay" | "next" | "insert") => void;
  leave: () => void;
  /** Flecha en el borde del texto: pasa a la celda vecina. */
  edge: (delta: -1 | 1) => void;
}

const SCHEME = "notebook";
let registered = false;

/** Autocompletado y ayuda del kernel. El proveedor es global en Monaco: responde sólo a los modelos de una celda. */
function registerKernelHelp(monaco: Monaco) {
  if (registered) return;
  registered = true;
  const kernelOf = (model: { uri: { path: string } }) => (model.uri.path.startsWith(`/${SCHEME}/`) ? useNotebook.getState().openId : null);
  monaco.languages.registerCompletionItemProvider("python", {
    triggerCharacters: ["."],
    provideCompletionItems: async (model: editor.ITextModel, position: Position) => {
      const id = kernelOf(model);
      if (!id) return { suggestions: [] };
      const code = model.getValue();
      const reply = await notebooksApi.cursor(id, "complete", code, model.getOffsetAt(position)).catch(() => null);
      const matches = Array.isArray(reply?.matches) ? (reply.matches as string[]) : [];
      const start = model.getPositionAt(Number(reply?.cursor_start ?? 0));
      const end = model.getPositionAt(Number(reply?.cursor_end ?? 0));
      const kinds = new Map(((reply?.metadata as { _jupyter_types_experimental?: { text: string; type: string }[] } | undefined)?._jupyter_types_experimental ?? []).map((x) => [x.text, x.type]));
      const K = monaco.languages.CompletionItemKind;
      const kind: Record<string, number> = { function: K.Function, module: K.Module, class: K.Class, instance: K.Variable, statement: K.Variable, param: K.Property, keyword: K.Keyword, property: K.Property, path: K.File };
      return {
        suggestions: matches.slice(0, 300).map((label, i) => ({
          label, insertText: label, kind: kind[kinds.get(label) ?? ""] ?? K.Text, sortText: String(i).padStart(4, "0"),
          range: { startLineNumber: start.lineNumber, startColumn: start.column, endLineNumber: end.lineNumber, endColumn: end.column },
        })),
      };
    },
  });
  monaco.languages.registerHoverProvider("python", {
    provideHover: async (model: editor.ITextModel, position: Position) => {
      const id = kernelOf(model);
      if (!id || !model.getWordAtPosition(position)) return null;
      const reply = await notebooksApi.cursor(id, "inspect", model.getValue(), model.getOffsetAt(position)).catch(() => null);
      const plain = (reply?.data as Record<string, string> | undefined)?.["text/plain"];
      return plain ? { contents: [{ value: "```text\n" + plain.replace(/\u001b\[[0-9;]*m/g, "").slice(0, 3000).replaceAll("```", "ʼʼʼ") + "\n```" }] } : null;
    },
  });
}

export function CodeEditor({ cellId, language, value, label, caret, onChange, keys }: {
  cellId: string;
  language: "python" | "markdown";
  value: string;
  label: string;
  /** Posición del clic que abrió el editor; sin ella, el final. */
  caret: number | null;
  onChange: (value: string) => void;
  keys: EditorKeys;
}) {
  const [height, setHeight] = useState(Math.max(1, value.split("\n").length) * LINE + PAD * 2);
  const keysRef = useRef(keys);
  // eslint-disable-next-line react-hooks/refs -- los atajos de Monaco se registran una vez y leen lo último
  keysRef.current = keys;

  const onMount: OnMount = (editor, monaco) => {
    registerKernelHelp(monaco);
    const { KeyMod, KeyCode } = monaco;
    editor.addCommand(KeyMod.Shift | KeyCode.Enter, () => keysRef.current.run("next"));
    editor.addCommand(KeyMod.CtrlCmd | KeyCode.Enter, () => keysRef.current.run("stay"));
    editor.addCommand(KeyMod.Alt | KeyCode.Enter, () => keysRef.current.run("insert"));
    editor.onKeyDown((e) => {
      const node = editor.getDomNode();
      const popup = node?.querySelector(".suggest-widget.visible, .parameter-hints-widget.visible");
      if (e.keyCode === KeyCode.Escape && !popup && !e.shiftKey) {
        e.stopPropagation();
        keysRef.current.leave();
      }
      const selection = editor.getSelection();
      const model = editor.getModel();
      if (popup || !model || !selection?.isEmpty() || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.keyCode === KeyCode.UpArrow && selection.startLineNumber === 1) keysRef.current.edge(-1);
      if (e.keyCode === KeyCode.DownArrow && selection.startLineNumber === model.getLineCount()) keysRef.current.edge(1);
    });
    const fit = () => setHeight(Math.max(LINE + PAD * 2, editor.getContentHeight()));
    editor.onDidContentSizeChange(fit);
    fit();
    const model = editor.getModel();
    // En Windows Monaco usa CRLF: el .ipynb y el diff con lo que propone QUO van con LF.
    model?.setEOL(monaco.editor.EndOfLineSequence.LF);
    if (model) editor.setPosition(model.getPositionAt(caret ?? model.getValueLength()));
    editor.focus();
  };

  return (
    <div style={{ height }}>
      <MonacoEditor
        height="100%"
        path={`${SCHEME}/${cellId}.${language === "python" ? "py" : "md"}`}
        language={language}
        theme="vs-dark"
        value={value}
        onChange={(v) => onChange(v ?? "")}
        onMount={onMount}
        loading={<StaticCode source={value} language={language} />}
        options={{
          ariaLabel: label, fontSize: FONT, lineHeight: LINE, lineNumbers: "off", glyphMargin: false, folding: false, lineDecorationsWidth: 12,
          lineNumbersMinChars: 0, minimap: { enabled: false }, scrollBeyondLastLine: false, tabSize: 4, wordWrap: language === "markdown" ? "on" : "off",
          automaticLayout: true, renderLineHighlight: "none", overviewRulerLanes: 0, hideCursorInOverviewRuler: true, overviewRulerBorder: false,
          padding: { top: PAD, bottom: PAD }, fixedOverflowWidgets: true, contextmenu: false,
          scrollbar: { vertical: "hidden", handleMouseWheel: false, alwaysConsumeMouseWheel: false, horizontalScrollbarSize: 8 },
        }}
      />
    </div>
  );
}

const TOKEN: Record<string, string> = {
  comment: "#6A9955", string: "#CE9178", "triple-quoted-string": "#CE9178", keyword: "#C586C0", builtin: "#4EC9B0", function: "#DCDCAA",
  "class-name": "#4EC9B0", number: "#B5CEA8", boolean: "#569CD6", decorator: "#DCDCAA", operator: "#D4D4D4", title: "#569CD6", bold: "#D4D4D4",
};

function paint(token: string | Prism.Token, key: number): React.ReactNode {
  if (typeof token === "string") return token;
  const inner = Array.isArray(token.content) ? token.content.map(paint) : typeof token.content === "string" ? token.content : paint(token.content, 0);
  return <span key={key} style={{ color: TOKEN[token.type] }}>{inner}</span>;
}

/** Código sin editor, con las mismas medidas que Monaco para que no salte al pasar de uno a otro. */
export const StaticCode = memo(function StaticCode({ source, language }: { source: string; language: "python" | "markdown" }) {
  const tokens = useMemo(() => Prism.tokenize(source, Prism.languages[language]), [source, language]);
  return (
    <pre className="m-0 overflow-x-auto" style={{ padding: `${PAD}px 12px`, font: `${FONT}px/${LINE}px Consolas, "Courier New", monospace`, color: "#D4D4D4", tabSize: 4 }}>
      {tokens.map(paint)}
      {"\n"}
    </pre>
  );
});

/** Carácter del texto bajo el puntero, para que el cursor caiga donde se hizo clic. */
export function caretFromPoint(root: HTMLElement, x: number, y: number): number | null {
  const range = document.caretRangeFromPoint?.(x, y);
  if (!range || !root.contains(range.startContainer)) return null;
  const before = document.createRange();
  before.selectNodeContents(root);
  before.setEnd(range.startContainer, range.startOffset);
  return before.toString().length;
}
