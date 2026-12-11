import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider, translate } from "../../src/lib/i18n/index";
import type { Locale } from "../../src/lib/i18n/index";
import type { Graph, ValidationIssue } from "../../src/lib/pipeline/contracts";
import { mockCatalog } from "../../src/lib/pipeline/mocks";
import { resolveShortcut, type ShortcutEvent } from "../../src/lib/pipeline/shortcuts";
import { mergeIssues } from "../../src/lib/pipeline/validation";
import { ConfirmDialogContent } from "../../src/components/pipeline/dialogs/ConfirmDialog";
import { ProblemsListView, gotoProblem, problemRows } from "../../src/components/pipeline/problems/ProblemsPopover";
import { PipelinesHeader, PipelinesHeaderView, SaveStatusLine, type PipelinesHeaderModel } from "../../src/components/pipeline/header/PipelinesHeader";
import { PipelineMenuView, RenameDialogContent, SaveCopyDialogContent, pipelineMenuEntries } from "../../src/components/pipeline/header/PipelineMenu";
import type { ProjectRef } from "../../src/lib/pipeline/contracts";
import type { SaveInfo } from "../../src/stores/pipeline";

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
assert.ok(englishProblems.includes("Before running, fix 2 problems"), "the list speaks English when asked");

// ---------------------------------------------------------------- 4. header shell: title, tabs and the runs counter
const NOW = Date.parse("2026-10-20T18:05:00Z");
const baseModel: PipelinesHeaderModel = {
  docName: "Turbina",
  tab: "canvas",
  save: { state: "saved", version: 3, savedAt: NOW - 120_000 },
  runCount: 14,
  issueCount: 0,
  graphEmpty: false,
  now: NOW,
};
const headerProps = {
  onTabChange: noop, onSave: noop, onRun: noop, onStop: noop, onUndo: noop, onRedo: noop, onOpenProblems: noop,
};
const renderHeader = (patch: Partial<PipelinesHeaderModel> = {}) =>
  render(h(PipelinesHeaderView, { ...headerProps, model: { ...baseModel, ...patch } }));
{
  const html = renderHeader();
  assert.ok(html.includes("PIPELINES"), "the module title is PIPELINES");
  assert.ok(html.includes("Construye, entiende y ejecuta flujos de datos"), "the tagline is shown");
  assert.match(html, /aria-label="Secciones del pipeline"/);
  for (const label of ["Lienzo", "Corridas", "Versiones", "Plantillas"]) assert.ok(html.includes(`>${label}<`), label);
  assert.match(html, /Corridas[\s\S]{0,200}>14</, "the runs tab carries its counter");
}

// ---------------------------------------------------------------- 5. save line: new, dirty, saving, saved, error, conflict
const saveLine = (save: SaveInfo) => render(h(SaveStatusLine, { save, locale: "es", now: NOW, onRetry: noop }));
{
  assert.ok(saveLine({ state: "new", version: 0 }).includes("Nuevo · sin guardar"));
  const dirty = saveLine({ state: "dirty", version: 3 });
  assert.ok(dirty.includes("v3 · cambios sin guardar"));
  assert.match(dirty, /var\(--warning\)/, "unsaved changes are a warning");
  assert.ok(saveLine({ state: "saving", version: 3 }).includes("Guardando…"));
  assert.ok(saveLine({ state: "saved", version: 3, savedAt: NOW - 120_000 }).includes("v3 · guardado hace 2 min"));
  const error = saveLine({ state: "error", version: 3, error: "boom" });
  assert.ok(error.includes("No se pudo guardar"));
  assert.match(error, /<button[^>]*>Reintentar<\/button>/, "Reintentar is a real button");
  assert.ok(saveLine({ state: "conflict", version: 3 }).includes("Hay una versión más nueva"));
}

// ---------------------------------------------------------------- 6. status pill, Ejecutar/Detener and the problem count
{
  assert.ok(renderHeader().includes("Grafo válido · listo para ejecutar"));
  const empty = renderHeader({ graphEmpty: true });
  assert.ok(empty.includes("Lienzo vacío"));

  const problems = renderHeader({ issueCount: 2 });
  assert.ok(problems.includes("2 problemas"));
  assert.match(problems, /<button[^>]*>2 problemas/, "the pill becomes a button when there are problems");
  assert.match(problems, /<button[^>]*data-cta="run"[^>]*aria-disabled="true"/, "Ejecutar stays focusable but blocked");
  assert.ok(!/data-cta="run"[^>]*\sdisabled=/.test(problems), "blocked is aria-disabled, not disabled");

  const open = renderHeader();
  assert.equal(count(open, /data-cta="run"/g), 1, "one CTA");
  const runButton = open.match(/<button[^>]*data-cta="run"[^>]*>/)?.[0] ?? "";
  assert.match(runButton, /var\(--electric\)/, "without problems it is the electric CTA");
  assert.ok(!runButton.includes("aria-disabled"), "and it is enabled");
  assert.ok(open.includes("Ctrl ↵"), "the shortcut travels next to Ejecutar");

  const running = renderHeader({ running: { current: 4, total: 6, elapsedMs: 42_000, stopping: false } });
  assert.ok(running.includes("Ejecutando · 4 de 6 · 00:42"));
  assert.match(running, /aria-live="polite"/);

  const stop = renderHeader({ tab: "runs", running: { current: 4, total: 6, elapsedMs: 42_000, stopping: false } });
  assert.ok(stop.includes("Detener"));
  assert.ok(!stop.includes('data-cta="run"'), "the runs tab has no electric CTA");
  assert.match(stop, /data-cta="stop"/);
  assert.ok(!/data-cta="stop"[^>]*var\(--electric\)/.test(stop), "Detener is neutral");

  const stopping = renderHeader({ tab: "runs", running: { current: 4, total: 6, elapsedMs: 42_000, stopping: true } });
  assert.ok(stopping.includes("Deteniendo…"));
  assert.match(stopping, /data-icon="LoaderCircle"/);
}

// ---------------------------------------------------------------- 7. undo/redo names the entry and says when there is nothing
{
  const named = renderHeader({ undoLabel: "cambios de QUO" });
  assert.ok(named.includes('aria-label="Deshacer: cambios de QUO (Ctrl+Z)"'));
  const empty = renderHeader();
  assert.match(empty, /<button[^>]*aria-label="Nada que deshacer"[^>]*aria-disabled="true"/);
  assert.match(empty, /<button[^>]*aria-label="Nada que rehacer"[^>]*aria-disabled="true"/);
}

// ---------------------------------------------------------------- 8. PipelineMenu: every Toolbar action and the two dialogs
const projects: ProjectRef[] = [{ remote_id: 1, name: "Turbina" }, { remote_id: 2, name: "Compresor" }];
{
  const tEs = (path: string, vars?: Record<string, string | number>) => translate("es", path, vars);
  const entries = pipelineMenuEntries(tEs, {
    rename: noop, saveCopy: noop, openOther: noop, autoML: noop, publish: noop, clear: noop,
  });
  assert.deepEqual(entries.map(entry => entry.label), [
    "Renombrar…", "Guardar como copia…", "Abrir otro pipeline",
    "Buscar el mejor modelo (AutoML)", "Publicar como Diseñador", "Limpiar el lienzo…",
  ]);
  assert.equal(entries.find(entry => entry.id === "clear")?.variant, "destructive", "Limpiar el lienzo is destructive");
  assert.deepEqual(entries.filter(entry => entry.separatorBefore).map(entry => entry.id), ["autoML", "clear"]);

  const menu = render(h(PipelineMenuView, {
    name: "Alpha", saveLine: h("span", null, "v3 · guardado"), projects, currentProject: null,
    onOpenOther: noop, onAutoML: noop, onPublish: noop, onClear: noop, onRename: noop, onSaveCopy: noop,
  }));
  assert.ok(menu.includes("Opciones de «Alpha»"), "the trigger names the pipeline");
  assert.ok(menu.includes("Alpha") && menu.includes("v3 · guardado"), "the button carries the name and the save line");

  const rename = render(h(RenameDialogContent, {
    name: "Alpha", project: null, projects,
    onNameChange: noop, onProjectChange: noop, onSubmit: noop, onCancel: noop,
  }));
  assert.ok(rename.includes("Nombre del pipeline"));
  assert.ok(rename.includes("Proyecto") && rename.includes("Sin proyecto"));
  assert.ok(rename.includes("Turbina") && rename.includes("Compresor"));

  const failed = render(h(RenameDialogContent, {
    name: "Alpha", project: null, projects: [], projectError: true,
    onNameChange: noop, onProjectChange: noop, onSubmit: noop, onCancel: noop,
  }));
  assert.ok(failed.includes("No se pudieron cargar tus proyectos."));

  const copy = render(h(SaveCopyDialogContent, {
    name: "Alpha (copia)", onNameChange: noop, onSubmit: noop, onCancel: noop,
  }));
  assert.ok(copy.includes("Guardar como copia") && copy.includes("Guardar copia"));
}

// ---------------------------------------------------------------- 9. connected header mounts without a document
{
  // tsx loads the components as CommonJS, so this render sees its own (empty) store instance: it proves the
  // connected wrapper resolves the model without crashing and hides the pipeline button when no doc is open.
  const empty = render(h(PipelinesHeader, {}));
  assert.ok(empty.includes("PIPELINES") && empty.includes("Lienzo"));
  assert.ok(!empty.includes("Opciones de «"), "without an open pipeline there is no pipeline button");
}

console.log("pipeline-header: OK");
