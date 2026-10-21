import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider } from "../../src/lib/i18n/index";
import type { Locale } from "../../src/lib/i18n/index";
import type { Graph, ValidationIssue } from "../../src/lib/pipeline/contracts";
import { mockCatalog } from "../../src/lib/pipeline/mocks";
import { resolveShortcut, type ShortcutEvent } from "../../src/lib/pipeline/shortcuts";
import { mergeIssues } from "../../src/lib/pipeline/validation";
import { ConfirmDialogContent } from "../../src/components/pipeline/dialogs/ConfirmDialog";
import { ProblemsListView, gotoProblem, problemRows } from "../../src/components/pipeline/problems/ProblemsPopover";

const h = React.createElement;
const noop = () => {};
const render = (child: React.ReactNode, locale: Locale = "es") =>
  renderToStaticMarkup(h(LocaleProvider, { defaultLocale: locale, children: child }));
const count = (haystack: string, needle: RegExp) => (haystack.match(needle) ?? []).length;
const key = (value: string, mods: Partial<ShortcutEvent> = {}): ShortcutEvent => ({
  key: value, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods,
});

// ---------------------------------------------------------------- 1. resolveShortcut honours the S1 focus rules
{
  assert.equal(resolveShortcut(key("z", { ctrlKey: true }), "canvas"), "undo");
  assert.equal(resolveShortcut(key("z", { ctrlKey: true }), "text"), null, "Ctrl+Z does not undo inside a text field");
  assert.equal(resolveShortcut(key("z", { ctrlKey: true }), "composer"), null, "nor inside the QUO composer");
  assert.equal(resolveShortcut(key("Z", { ctrlKey: true, shiftKey: true }), "canvas"), "redo");
  assert.equal(resolveShortcut(key("y", { ctrlKey: true }), "canvas"), "redo");
  assert.equal(resolveShortcut(key("z", { metaKey: true }), "canvas"), "undo", "metaKey behaves like Ctrl on macOS");

  assert.equal(resolveShortcut(key("s", { ctrlKey: true }), "canvas"), "save");
  assert.equal(resolveShortcut(key("s", { ctrlKey: true }), "text"), "save", "Ctrl+S does save inside a text field");
  assert.equal(resolveShortcut(key("s", { ctrlKey: true }), "composer"), "save");

  assert.equal(resolveShortcut(key("Enter", { ctrlKey: true }), "canvas"), "run");
  assert.equal(resolveShortcut(key("Enter", { ctrlKey: true }), "text"), "run");
  assert.equal(resolveShortcut(key("Enter", { ctrlKey: true }), "composer"), null, "the composer keeps Ctrl+Enter for QUO");

  assert.equal(resolveShortcut(key("/"), "canvas"), "addStep");
  assert.equal(resolveShortcut(key("/"), "text"), null);
  assert.equal(resolveShortcut(key("Delete"), "canvas"), "delete");
  assert.equal(resolveShortcut(key("Backspace"), "canvas"), "delete");
  assert.equal(resolveShortcut(key("Delete"), "text"), null);
  assert.equal(resolveShortcut(key("d", { ctrlKey: true }), "canvas"), "duplicate");
  assert.equal(resolveShortcut(key("d", { ctrlKey: true }), "text"), null);
  for (const focus of ["canvas", "text", "composer"] as const) {
    assert.equal(resolveShortcut(key("Escape"), focus), "escape", `Esc works from ${focus}`);
  }
  assert.equal(resolveShortcut(key("z", { ctrlKey: true, altKey: true }), "canvas"), null, "Alt is not a shortcut modifier");
}

// ---------------------------------------------------------------- 2. ConfirmDialog: copy, button order and safe focus
const clear = render(h(ConfirmDialogContent, { kind: "clear", vars: { nodes: 5, edges: 4 }, onPrimary: noop, onCancel: noop }));
assert.ok(clear.includes("¿Limpiar el lienzo?"));
assert.ok(clear.includes("Se quitará todo lo que hay en el lienzo (5 nodos · 4 conexiones). Puedes deshacerlo con Ctrl+Z."));
assert.ok(clear.includes("Limpiar lienzo") && clear.includes("Seguir editando"));
assert.match(clear, /autofocus/, "the safe action keeps the initial focus");
assert.match(clear, /background:var\(--error\)/, "Limpiar lienzo is the solid destructive action");
assert.ok(clear.indexOf("Limpiar lienzo") < clear.indexOf("Seguir editando"));

const replace = render(h(ConfirmDialogContent, { kind: "replace", vars: { name: "Turbina" }, onPrimary: noop, onSecondary: noop, onCancel: noop }));
assert.ok(replace.includes("¿Reemplazar el pipeline del lienzo?"));
assert.ok(replace.includes("Tiene cambios sin guardar en «Turbina». Si continúas, se perderán."));
const saveAndGo = replace.indexOf("Guardar versión y continuar");
const discardAndGo = replace.indexOf("Continuar sin guardar");
const stay = replace.indexOf("Seguir editando");
assert.ok(saveAndGo !== -1 && saveAndGo < discardAndGo && discardAndGo < stay, "three buttons in S12 order");
assert.match(replace, /color:var\(--error\)/, "Continuar sin guardar is the ghost error action");
assert.match(replace, /autofocus/);

const leave = render(h(ConfirmDialogContent, { kind: "leave", vars: { name: "Turbina" }, onPrimary: noop, onSecondary: noop, onCancel: noop }));
assert.ok(leave.includes("Tienes cambios sin guardar") && leave.includes("Salir sin guardar") && leave.includes("Guardar versión y salir"));

const restore = render(h(ConfirmDialogContent, { kind: "restore", vars: { version: 3, next: 4, dirty: true }, onPrimary: noop, onCancel: noop }));
assert.ok(restore.includes("¿Restaurar la versión 3?"));
assert.ok(restore.includes("Se creará la versión 4 con el contenido de la 3. No se borra ninguna versión."));
assert.ok(restore.includes("Tus cambios sin guardar se perderán."));
assert.ok(restore.includes("Restaurar como versión 4") && restore.includes("Seguir editando"));

// ---------------------------------------------------------------- 3. ProblemsPopover merges client + 422 and jumps to the field
const issuesGraph: Graph = {
  nodes: [{ id: "vocab", kind: "buildVocab", params: {}, position: { x: 0, y: 0 }, label: "Preparar texto" }],
  edges: [],
};
const clientIssue: ValidationIssue = {
  node_id: "vocab", param: "min_freq", code: "REQUIRED_PARAM",
  message_es: "Elige Frecuencia mínima antes de ejecutar.", message_en: "Pick Minimum frequency before running.",
};
const serverIssue: ValidationIssue = {
  node_id: "vocab", port: "vocab", code: "REQUIRED_INPUT",
  message_es: "Conecta la entrada Vocabulario.", message_en: "Connect the Vocabulary input.",
};
const rows = problemRows(mergeIssues([clientIssue], [serverIssue]), issuesGraph, mockCatalog, "es");
assert.equal(rows.length, 2, "client and 422 issues are merged without duplicates");
assert.equal(rows[0]?.nodeName, "Preparar texto");
assert.equal(rows[0]?.field, "min_freq");
assert.ok(rows.some(row => row.message === "Conecta la entrada Vocabulario."));

const problems = render(h(ProblemsListView, { rows, onGoToNode: noop }));
assert.ok(problems.includes("Antes de ejecutar, resuelve 2 problemas"));
assert.ok(problems.includes("<strong>Preparar texto:</strong>"), "the node name is bold and followed by the message");
assert.equal(count(problems, /Ir al nodo/g), 2, "one Ir al nodo per row");
assert.match(problems, /data-icon="TriangleAlert"/);

const calls: string[] = [];
gotoProblem(rows[0], {
  select: ids => calls.push(`select:${ids.join(",")}`),
  openSheet: sheet => calls.push(`sheet:${sheet.tab}:${sheet.focusField}`),
  onFocusNode: id => calls.push(`focus:${id}`),
});
assert.deepEqual(calls, ["select:vocab", "sheet:config:min_freq", "focus:vocab"]);

const englishProblems = render(h(ProblemsListView, { rows, onGoToNode: noop }), "en");
assert.ok(englishProblems.includes("Before running, resolve 2 problems"), "the list speaks English when asked");

console.log("pipeline-header: OK");
