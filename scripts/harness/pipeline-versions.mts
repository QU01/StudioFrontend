import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider } from "../../src/lib/i18n/index";
import { createMockPipelineApi } from "../../src/lib/pipeline/api";
import { mockVersions, mockConflict } from "../../src/lib/pipeline/mocks";
import { createPipelineStore } from "../../src/stores/pipeline";
import { createVersionHistory, VersionsTabContent } from "../../src/components/pipeline/versions/VersionsTab";
import { VersionCard } from "../../src/components/pipeline/versions/VersionCard";
import { ConfirmDialog, ConfirmDialogContent } from "../../src/components/pipeline/dialogs/ConfirmDialog";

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
console.log("pipeline-versions: OK");
