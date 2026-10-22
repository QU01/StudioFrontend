import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider } from "../../src/lib/i18n/index";
import { createPipelineStore, type SaveStateName } from "../../src/stores/pipeline";
import { createLeaveGate, decideLeave, leaveSnapshot, watchCloseRequests, watchPipelineOpen, type LeaveSnapshot } from "../../src/components/pipeline/leaveGuard";
import { WidgetRenderer } from "../../src/components/dashboard-builder/WidgetRenderer";
import type { Widget } from "../../src/components/dashboard-builder/types";

const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));

// ---------------------------------------------------------------- D-220: QUO abre un pipeline
{
  const store = createPipelineStore();
  let view = "agente";
  const stop = watchPipelineOpen(store, () => { view = "pipeline"; });
  // 1. requestOpen("canvas", doc) desde otra vista lleva a Pipeline y deja el destino sin consumir
  store.getState().requestOpen("canvas", "doc-1");
  assert.equal(view, "pipeline");
  assert.deepEqual(store.getState().pendingOpen, { tab: "canvas", docId: "doc-1" });
  // doc.activated (QUO crea un pipeline nuevo) hace lo mismo
  view = "agente";
  store.getState().consumePendingOpen();
  store.getState().applyDocEvent({ type: "doc.activated", doc_id: "doc-2" } as never);
  assert.equal(view, "pipeline");
  // consumir el destino no es una petición nueva
  view = "cad";
  store.getState().consumePendingOpen();
  assert.equal(view, "cad");
  // tras desuscribirse ya no reacciona
  stop();
  store.getState().requestOpen("canvas", "doc-3");
  assert.equal(view, "cad");
}

// ---------------------------------------------------------------- decisión pura
{
  const unsaved: SaveStateName[] = ["dirty", "new", "error", "conflict"];
  for (const state of unsaved) {
    assert.equal(decideLeave(state, false), "confirm", `${state} con grafo`);
    assert.equal(decideLeave(state, true), "leave", `${state} vacío`);
  }
  assert.equal(decideLeave("saved", false), "leave");
  assert.equal(decideLeave("saving", false), "leave");
  const snap = leaveSnapshot({
    save: { state: "dirty", version: 2 },
    graph: { nodes: [{ id: "n1" } as never], edges: [] },
    doc: { name: "Mi pipeline" } as never,
  });
  assert.deepEqual(snap, { saveState: "dirty", graphEmpty: false, name: "Mi pipeline" });
  assert.deepEqual(
    leaveSnapshot({ save: { state: "new", version: 0 }, graph: { nodes: [], edges: [] }, doc: null }),
    { saveState: "new", graphEmpty: true, name: "" },
  );
}

// ---------------------------------------------------------------- guarda de salida del módulo
function gateWith(initial: LeaveSnapshot, saveResult: SaveStateName) {
  const log: string[] = [];
  let snapshot = initial;
  let savesRequested = 0;
  const gate = createLeaveGate({
    snapshot: () => snapshot,
    saveVersion: async () => { savesRequested++; snapshot = { ...snapshot, saveState: saveResult }; return saveResult; },
    onAsk: vars => log.push(`ask:${vars.name}`),
    onClose: () => log.push("close"),
  });
  return { gate, log, saves: () => savesRequested };
}
const dirty: LeaveSnapshot = { saveState: "dirty", graphEmpty: false, name: "P1" };
{
  // 2a. con cambios: se pide el diálogo y la vista no cambia
  const { gate, log } = gateWith(dirty, "saved");
  let view = "pipeline";
  assert.equal(gate.request(() => { view = "cad"; }), false);
  assert.equal(view, "pipeline");
  assert.deepEqual(log, ["ask:P1"]);
  assert.equal(gate.pending, true);
  // Seguir editando: nada cambia
  await gate.choose("cancel");
  assert.equal(view, "pipeline");
  assert.equal(gate.pending, false);
  assert.deepEqual(log, ["ask:P1", "close"]);
}
{
  // 2b. Salir sin guardar → cambia, sin guardar
  const { gate, saves } = gateWith(dirty, "saved");
  let view = "pipeline";
  gate.request(() => { view = "cad"; });
  await gate.choose("discard");
  assert.equal(view, "cad");
  assert.equal(saves(), 0);
}
{
  // 2c. Guardar versión y salir → guarda y cambia sólo si quedó guardado
  const ok = gateWith(dirty, "saved");
  let view = "pipeline";
  ok.gate.request(() => { view = "cad"; });
  await ok.gate.choose("save");
  assert.equal(ok.saves(), 1);
  assert.equal(view, "cad");

  const bad = gateWith(dirty, "conflict");
  let stayed = "pipeline";
  bad.gate.request(() => { stayed = "cad"; });
  await bad.gate.choose("save");
  assert.equal(bad.saves(), 1);
  assert.equal(stayed, "pipeline");
  assert.equal(bad.gate.pending, false);
}
{
  // 3. sin cambios: cambia sin diálogo; con grafo vacío también
  for (const snap of [{ saveState: "saved", graphEmpty: false, name: "P" }, { saveState: "new", graphEmpty: true, name: "" }] as LeaveSnapshot[]) {
    const { gate, log } = gateWith(snap, "saved");
    let view = "pipeline";
    assert.equal(gate.request(() => { view = "cad"; }), true);
    assert.equal(view, "cad");
    assert.deepEqual(log, []);
  }
  // elegir sin petición pendiente no hace nada
  const { gate } = gateWith(dirty, "saved");
  await gate.choose("discard");
  assert.equal(gate.pending, false);
}
{
  // una petición nueva con el diálogo abierto sustituye a la acción anterior sin reabrirlo
  const { gate, log } = gateWith(dirty, "saved");
  const applied: string[] = [];
  gate.request(() => applied.push("vista"));
  gate.request(() => applied.push("ventana"));
  assert.deepEqual(log, ["ask:P1"]);
  await gate.choose("discard");
  assert.deepEqual(applied, ["ventana"]);
}

// ---------------------------------------------------------------- S12: cierre de la ventana de Electron
function closeBridge() {
  let listener: (() => void) | null = null;
  let confirmed = 0;
  return {
    bridge: {
      onCloseRequested: (cb: () => void) => { listener = cb; return () => { listener = null; }; },
      confirmClose: () => { confirmed++; },
    },
    ask: () => listener?.(),
    confirmed: () => confirmed,
    listening: () => listener !== null,
  };
}
{
  // sin cambios: confirmClose se llama sin diálogo
  const clean = gateWith({ saveState: "saved", graphEmpty: false, name: "P" }, "saved");
  const b = closeBridge();
  const stop = watchCloseRequests(b.bridge, clean.gate);
  assert.equal(b.listening(), true);
  b.ask();
  assert.equal(b.confirmed(), 1);
  assert.deepEqual(clean.log, []);
  stop();
  assert.equal(b.listening(), false);
}
{
  // con cambios: el diálogo leave va primero y confirmClose sólo llega tras la elección
  for (const [choice, closes] of [["cancel", 0], ["discard", 1], ["save", 1]] as const) {
    const g = gateWith(dirty, "saved");
    const b = closeBridge();
    watchCloseRequests(b.bridge, g.gate);
    b.ask();
    assert.equal(b.confirmed(), 0, "antes de la elección");
    assert.deepEqual(g.log, ["ask:P1"]);
    await g.gate.choose(choice);
    assert.equal(b.confirmed(), closes, choice);
  }
  // guardar sin éxito no cierra
  const failed = gateWith(dirty, "error");
  const b = closeBridge();
  watchCloseRequests(b.bridge, failed.gate);
  b.ask();
  await failed.gate.choose("save");
  assert.equal(b.confirmed(), 0);
  // fuera de Electron no hay puente: no se registra nada
  const none = gateWith(dirty, "saved");
  watchCloseRequests(undefined, none.gate)();
  watchCloseRequests({ onCloseRequested: () => {} }, none.gate)();
  assert.deepEqual(none.log, []);
}

// ---------------------------------------------------------------- Electron: IPC y preload (T-11.5-48-01/02)
{
  const electronDir = new URL("../../../electron/", import.meta.url);
  for (const file of ["main.js", "preload.js"]) {
    execFileSync(process.execPath, ["--check", fileURLToPath(new URL(file, electronDir))]);
  }
  const main = readFileSync(new URL("main.js", electronDir), "utf8");
  const preload = readFileSync(new URL("preload.js", electronDir), "utf8");
  assert.match(main, /quasar:close-requested/);
  assert.match(main, /quasar:confirm-close/);
  assert.match(main, /CLOSE_REPLY_TIMEOUT_MS\s*=\s*3000/);
  assert.match(main, /fromMainWindow\(event\)/);
  assert.match(preload, /onCloseRequested/);
  assert.match(preload, /confirmClose/);
  assert.match(preload, /quasar:close-requested/);
  assert.match(preload, /quasar:confirm-close/);
  // el puente sólo expone funciones propias: ni ipcRenderer ni argumentos arbitrarios hacia main
  assert.doesNotMatch(preload, /^\s*ipcRenderer,?\s*$/m);
  assert.match(preload, /confirmClose:\s*\(\)\s*=>/);
}

// ---------------------------------------------------------------- S13: marca Demo en los widgets
{
  const widget: Widget = { id: "w1", type: "MetricCard", binding: { run_id: null, node_id: "n1", field_path: "" }, config: { title: "Pérdida" } };
  const render = (value: unknown) =>
    renderToStaticMarkup(React.createElement(LocaleProvider, { defaultLocale: "es", children: React.createElement(WidgetRenderer, { widget, value }) }));
  const demo = render({ run_id: "r1", con_nodos_demo: true, demo_nodes: ["Predictor demo"], value: 3 });
  assert.match(demo, /Con nodos Demo/);
  assert.match(demo, /Predictor demo/);
  const real = render({ run_id: "r1", con_nodos_demo: false, demo_nodes: [], value: 3 });
  assert.doesNotMatch(real, /Con nodos Demo/);
  assert.doesNotMatch(render(42), /Con nodos Demo/);
  assert.doesNotMatch(render(undefined), /Con nodos Demo/);
}

await tick();
console.log("pipeline-nav: OK");
