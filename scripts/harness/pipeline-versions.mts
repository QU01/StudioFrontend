import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider } from "../../src/lib/i18n/index";
import { createMockPipelineApi } from "../../src/lib/pipeline/api";
import { mockVersions, mockConflict } from "../../src/lib/pipeline/mocks";
import type { ConflictPayload } from "../../src/lib/pipeline/contracts";
import { createPipelineStore } from "../../src/stores/pipeline";
import { createVersionHistory, VersionsTabContent } from "../../src/components/pipeline/versions/VersionsTab";
import { VersionCard } from "../../src/components/pipeline/versions/VersionCard";
import { ConfirmDialog, ConfirmDialogContent } from "../../src/components/pipeline/dialogs/ConfirmDialog";
import { ConflictDialogContent, createConflictController } from "../../src/components/pipeline/dialogs/ConflictDialog";

const h = React.createElement;
const render = (child: React.ReactNode) => renderToStaticMarkup(h(LocaleProvider, { defaultLocale: "es", children: child }));
type Element = React.ReactElement<Record<string, unknown>>;
function inspect<P>(Component: (props: P) => React.ReactNode, props: P) {
  let tree: React.ReactNode;
  function Capture() { tree = Component(props); return tree; }
  render(h(Capture));
  const elements: Element[] = [];
  function visit(node: React.ReactNode) {
    React.Children.forEach(node, child => {
      if (!React.isValidElement(child)) return;
      const element = child as Element;
      elements.push(element);
      visit(element.props.children as React.ReactNode);
    });
  }
  visit(tree);
  return elements;
}
const click = (element: Element) => (element.props.onClick as () => void | Promise<void>)();
const inner = createMockPipelineApi();
const pageCalls: number[][] = [];
const diffCalls: number[][] = [];
let entries = [...mockVersions].reverse();
const api = { ...inner,
  async listVersions(_id: string, offset: number, limit: number) {
    pageCalls.push([offset, limit]); return { items: entries.slice(offset, offset + limit), total: entries.length };
  },
  async getVersionDiff(_id: string, version: number, against?: number) {
    diffCalls.push([version, against ?? -1]); return mockConflict.diff_sections;
  },
};
const store = createPipelineStore(api);
const doc = await store.getState().openDocument();
assert.ok(doc);
const history = createVersionHistory(store, doc.doc_id);
await history.load();
const props = () => ({ doc: store.getState().doc!, state: history.getSnapshot(), history });
const markup = () => render(h(VersionsTabContent, props()));
const html = markup();
for (const text of ["Versiones de «Clasificador de texto»", "Cada guardado crea una versión.", "Agente MCP · claude-desktop", "QUO", "Restaurada desde v1", "Importada del servidor", "actual", "var(--cyan)", mockVersions[0].sha256]) assert.ok(html.includes(text), text);
assert.deepEqual([...html.matchAll(/data-version="(\d+)"/g)].map(m => +m[1]), [4, 3, 2, 1]);
assert.deepEqual(pageCalls, [[0, 20]]);
assert.ok(!/aria-label="[^"]*(borrar|delete)|>\s*(Borrar|Delete)/i.test(html));
const card = inspect(VersionsTabContent, props()).find(el => el.type === VersionCard)!;
await (card.props.onViewDiff as () => Promise<void>)();
assert.deepEqual(diffCalls, [[4, 3]]);
let expanded = markup();
assert.ok(expanded.includes("Ocultar cambios"));
assert.equal((expanded.match(/data-diff-section=/g) ?? []).length, mockConflict.diff_sections.length);
for (const section of mockConflict.diff_sections) assert.ok(expanded.includes(`data-diff-section="${section.id}"`));
const openCard = inspect(VersionsTabContent, props()).find(el => el.type === VersionCard)!;
await (openCard.props.onViewDiff as () => Promise<void>)();
assert.ok(!markup().includes("data-diff-section="));
(card.props.onRestore as () => void)();
const confirm = inspect(VersionsTabContent, props()).find(el => el.type === ConfirmDialog)!;
assert.equal(confirm.props.kind, "restore");
assert.ok(render(h(ConfirmDialogContent, confirm.props as never)).includes("Restaurar como versión 5"));
history.cancelRestore();
entries = [];
await history.load();
assert.ok(markup().includes("Este pipeline aún no tiene versiones guardadas. Pulsa Ctrl+S para guardar la primera."));
entries = Array.from({ length: 25 }, (_, i) => ({ ...mockVersions[0], version: 25 - i }));
await history.load();
assert.equal((markup().match(/data-version=/g) ?? []).length, 20);
const more = inspect(VersionsTabContent, props()).find(el => el.type === "button" && el.props.children === "Ver 20 más")!;
await click(more);
assert.equal((markup().match(/data-version=/g) ?? []).length, 25);
assert.deepEqual(pageCalls.at(-1), [20, 20]);

// Real API/store restoration: a new immutable version, adopted graph and notice.
const realStore = createPipelineStore(inner);
await realStore.getState().openDocument(doc.doc_id);
const realHistory = createVersionHistory(realStore, doc.doc_id);
await realHistory.load();
realHistory.selectRestore(1);
const beforeTotal = (await inner.listVersions(doc.doc_id, 0, 50)).total;
await realHistory.restore();
assert.equal((await inner.listVersions(doc.doc_id, 0, 50)).total, beforeTotal + 1);
assert.equal(realStore.getState().doc?.base_version, 5);
assert.equal(realStore.getState().save.state, "saved");
assert.equal(realStore.getState().notice?.key, "pipeline.save.savedToast");
assert.equal((await inner.listVersions(doc.doc_id, 0, 1)).items[0].restored_from, 1);
await inner.simulateExternalSave(doc.doc_id, "quo");
realHistory.selectRestore(2);
await realHistory.restore();
assert.equal(realStore.getState().save.state, "conflict");
assert.equal(realStore.getState().save.conflict?.current_version, 6);

// Task 2: one conflict surface, full diff and the actual store operations.
const fixture = { ...mockConflict, origin: "quo" as const, base_version: 4, current_version: 5 };
const saveBases: number[] = [];
const copies: string[] = [];
const reloads: number[] = [];
let returnSecondConflict = true;
const conflictApi = { ...inner,
  async saveVersion(id: string, base: number) {
    saveBases.push(base);
    if (returnSecondConflict) { returnSecondConflict = false; return { kind: "conflict" as const, payload: { ...fixture, current_version: 6, origin: "mcp:claude" as const } }; }
    return inner.saveVersion(id, base);
  },
  async copyDocument(id: string, name: string) { copies.push(name); return inner.copyDocument(id, name); },
  async reloadVersion(id: string, version: number) { reloads.push(version); return inner.reloadVersion(id, version); },
};
const conflicted = createPipelineStore(conflictApi);
await conflicted.getState().openDocument(doc.doc_id);
const seedConflict = (payload: ConflictPayload = fixture) => conflicted.setState({ save: { state: "conflict", version: payload.base_version, conflict: payload } });
seedConflict();
const conflict = createConflictController(conflicted);
const conflictProps = () => ({ state: conflict.getSnapshot(), controller: conflict, titleId: "conflict-title" });
const conflictHtml = () => render(h(ConflictDialogContent, conflictProps()));
let conflictOutput = conflictHtml();
for (const text of ["Hay una versión más nueva de «Clasificador de texto»", 'tabindex="-1"', "Mientras editabas, QUO guardó la versión 5. Tus cambios parten de la versión 4. No se ha sobrescrito nada.", "Guardar la mía como versión 6", "Guardar la mía como copia", "Recargar la versión 5", "Tus cambios sin guardar se descartarán.", "Seguir editando"]) assert.ok(conflictOutput.includes(text), text);
const title = inspect(ConflictDialogContent, conflictProps()).find(el => el.type === "h2")!;
assert.equal(title.props.autoFocus, true);
assert.equal(title.props.id, "conflict-title");
const findButton = (text: string) => inspect(ConflictDialogContent, conflictProps()).find(el => el.type === "button" && el.props["data-action"] === text)!;
await click(findButton("diff"));
conflictOutput = conflictHtml();
assert.ok(conflictOutput.includes("Ocultar diferencias"));
assert.equal((conflictOutput.match(/data-diff-section=/g) ?? []).length, fixture.diff_sections.length);
assert.equal((conflictOutput.match(/data-diff-line=/g) ?? []).length, fixture.diff_sections.reduce((n, s) => n + s.diff.trimEnd().split("\n").length, 0));
await click(findButton("saveOnTop"));
assert.deepEqual(saveBases, [5]);
assert.equal(conflict.getSnapshot().open, true);
assert.equal(conflict.getSnapshot().conflict?.current_version, 6);
assert.ok(conflictHtml().includes("el agente MCP «claude»"));
assert.ok(conflictHtml().includes("Guardar la mía como versión 7"));
assert.ok(conflictHtml().includes("data-diff-section="), "a second 409 updates the already expanded dialog");
await click(findButton("saveOnTop"));
assert.deepEqual(saveBases, [5, 6]);
assert.equal(conflict.getSnapshot().open, false);
seedConflict({ ...fixture, origin: "usuario" });
assert.ok(conflictHtml().includes("otra pestaña o sesión tuya"));
const graphBeforeKeep = structuredClone(conflicted.getState().graph);
await click(findButton("keep"));
assert.equal(conflict.getSnapshot().open, false);
assert.deepEqual(conflicted.getState().graph, graphBeforeKeep);
assert.ok(conflicted.getState().save.conflict, "keep editing preserves the unresolved conflict");
seedConflict();
await click(findButton("reload"));
assert.deepEqual(reloads, [], "reload requires an explicit discard confirmation");
assert.equal(conflict.getSnapshot().confirmReload, true);
await click(findButton("confirmReload"));
assert.deepEqual(reloads, [5]);
assert.equal(conflicted.getState().doc?.base_version, 5);
assert.equal(conflicted.getState().save.state, "saved");
seedConflict();
await click(findButton("saveCopy"));
assert.deepEqual(copies, ["Clasificador de texto (copia)"]);
assert.notEqual(conflicted.getState().doc?.doc_id, doc.doc_id);
assert.equal(conflicted.getState().doc?.base_version, 1);
assert.equal(conflicted.getState().save.state, "saved");
assert.equal(conflict.getSnapshot().open, false);
await conflicted.getState().openDocument(doc.doc_id);
const longSections = Array.from({ length: 8 }, (_, i) => ({ id: `section-${i}`, status: "changed" as const, diff: Array.from({ length: 450 }, (_, line) => `+line-${i}-${line} <script>x</script>`).join("\n"), fullContent: "<script>full</script>" }));
seedConflict({ ...fixture, diff_sections: longSections });
await click(findButton("diff"));
const longOutput = conflictHtml();
assert.equal((longOutput.match(/data-diff-line=/g) ?? []).length, 3600);
assert.ok(longOutput.includes("line-7-449") && longOutput.includes("&lt;script&gt;x&lt;/script&gt;"));
assert.ok(!longOutput.includes("<script>"));
for (const diff_sections of [[], [{ id: "bad", status: "changed", diff: null }] as never]) {
  seedConflict({ ...fixture, diff_sections });
  for (const action of ["saveOnTop", "saveCopy"]) {
    assert.equal(findButton(action).props.disabled, true);
    const calls = saveBases.length + copies.length;
    await click(findButton(action));
    assert.equal(saveBases.length + copies.length, calls, "unreadable payload cannot be approved even before the effect runs");
  }
}
seedConflict();
conflict.markUnreadable(conflict.getSnapshot().conflict!);
assert.equal(findButton("saveOnTop").props.disabled, true);
seedConflict({ ...fixture, current_version: 6 });
assert.equal(findButton("saveOnTop").props.disabled, false, "a fresh readable payload clears only the old safety failure");
assert.ok(!/aria-label="[^"]*(borrar|delete)|>\s*(Borrar|Delete)/i.test(conflictHtml()));
console.log("pipeline-versions: OK");
