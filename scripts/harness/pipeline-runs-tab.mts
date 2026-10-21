import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider, type Locale } from "../../src/lib/i18n/index";
import { mockManifests, mockRunScenario } from "../../src/lib/pipeline/mocks";
import type { CatalogResponse, Graph, Metric, RunEvent, RunManifest } from "../../src/lib/pipeline/contracts";
import { initialRunState, queuedRunState, reduceRunEvent, type RunState } from "../../src/lib/pipeline/runReducer";
import { RunSelector } from "../../src/components/pipeline/run/RunSelector";
import { RunPanel, type RunPanelProps } from "../../src/components/pipeline/run/RunPanel";
import { RepeatableCard } from "../../src/components/pipeline/run/RepeatableCard";
import { RunsTab, RunsTabView, nodeLabels, type RunsTabViewProps } from "../../src/components/pipeline/run/RunsTab";
import { RunLogDrawer } from "../../src/components/pipeline/run/RunLogDrawer";
import { NodeProgressTable } from "../../src/components/pipeline/run/NodeProgressTable";

const h = React.createElement;
const noop = () => {};
const render = (child: React.ReactNode, locale: Locale = "es") => renderToStaticMarkup(h(LocaleProvider, { defaultLocale: locale, children: child }));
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
const textOf = (node: React.ReactNode): string => {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  return textOf((node as Element).props.children as React.ReactNode);
};
const buttonWith = (elements: Element[], text: string) => {
  const found = elements.find(element => element.type === "button" && textOf(element).includes(text));
  assert.ok(found, `missing button «${text}»`);
  return found;
};
const click = (element: Element) => (element.props.onClick as () => void)();

// ---- fixtures: the backend scenario, replayed event by event through the real reducer ---------------------
const RUN_ID = "run_0123456789ab";
const NOW = Date.parse("2026-10-20T18:00:05Z");
const node = (id: string, kind: string, label?: string) => ({ id, kind, params: {}, position: { x: 0, y: 0 }, ...(label ? { label } : {}) });
const graph: Graph = {
  nodes: [node("source", "dataSource", "Cargar datos"), node("cached_source", "dataSource"), node("embeddings", "embeddings", "Cargar embeddings"), node("train", "trainingLoop"), node("independent", "dataSource", "Rama independiente")],
  edges: [],
};
const labels = { source: "Cargar datos", cached_source: "Datos en caché", embeddings: "Cargar embeddings", train: "Entrenar", independent: "Rama independiente" };
function replay(count: number, extra: RunEvent[] = []): RunState {
  let state = queuedRunState(RUN_ID, graph, NOW - 5000);
  for (const event of [...mockRunScenario.slice(0, count), ...extra]) state = reduceRunEvent(state, event);
  return state;
}
const manifestOf = (base: RunManifest, patch: Partial<RunManifest> = {}): RunManifest => ({
  ...base, run_number: 3, version: 4, draft: false, base_version: 4, started_at: "2026-10-20T18:00:00Z", ...patch,
});
const snapshotOf = (manifest: RunManifest): RunState => reduceRunEvent(initialRunState(), { type: "snapshot", manifest, last_seq: 99 });
const baseProps = (run: RunState, runs: RunManifest[] = []): RunPanelProps => ({
  run, runs, labels, nowMs: NOW, startRun: noop, onSelectRun: noop, onSelectNode: noop, onViewOnCanvas: noop, onViewResult: noop, onAskQuo: noop, onFixAction: noop,
});
const panel = (run: RunState, runs: RunManifest[] = [], locale: Locale = "es") => render(h(RunPanel, baseProps(run, runs)), locale);

// ---- obligation from 11.5-24: the reducer keeps event-time log metadata at the source ---------------------
{
  const progress = { current: 3, total: 5, unit: { es: "filas", en: "rows" } };
  const running: RunEvent = { seq: 40, run_id: RUN_ID, type: "node", t_ms: 100, node_id: "source", status: "running", progress, log_line: { t_ms: 100, text: { es: "Leyendo", en: "Reading" } } };
  const done: RunEvent = { seq: 41, run_id: RUN_ID, type: "node", t_ms: 200, node_id: "source", status: "success", duration_ms: 100, log_line: { t_ms: 200, text: { es: "Listo", en: "Done" } } };
  let state = queuedRunState(RUN_ID, graph, NOW);
  state = reduceRunEvent(state, running);
  state = reduceRunEvent(state, done);
  assert.equal(state.nodes.source.status, "success");
  assert.equal(state.logs.length, 2);
  assert.equal(state.logs[0].status, "running", "the first line keeps the status it had when it was emitted");
  assert.deepEqual(state.logs[0].progress, progress);
  assert.equal(state.logs[0].label, "Cargar datos");
  assert.equal(state.logs[1].status, "success");
  assert.equal(state.logs[1].progress, undefined, "no progress was sent with the second event: none is invented");
  const plain = reduceRunEvent(queuedRunState(RUN_ID, graph, NOW), { seq: 1, run_id: RUN_ID, type: "log", t_ms: 5, log_line: { t_ms: 5, text: { es: "x", en: "x" } } });
  assert.equal(plain.logs[0].status, undefined, "a plain log line carries no status");
  assert.equal(plain.logs[0].label, undefined);
  const fromManifest = reduceRunEvent(snapshotOf(mockManifests.ok), { seq: 100, run_id: mockManifests.ok.run_id, type: "node", t_ms: 1, node_id: "source", status: "success", log_line: { t_ms: 1, text: { es: "otra", en: "other" } } });
  assert.equal(fromManifest.logs.at(-1)?.label, "Datos", "labels of a snapshot come from the manifest");
}

// ---- RunSelector -------------------------------------------------------------------------------------------
{
  const runs = [manifestOf(mockManifests.withDemo, { run_id: "run_c", run_number: 3 }), manifestOf(mockManifests.withError, { run_id: "run_b", run_number: 2 }), manifestOf(mockManifests.ok, { run_id: "run_a", run_number: 1 })];
  const closed = render(h(RunSelector, { runs, currentRunId: "run_c", onSelect: noop }));
  assert.match(closed, /aria-label="Cambiar de corrida"/);
  assert.match(closed, /class="[^"]*\bh-9\b/);
  assert.ok(!closed.includes("run_b"), "a closed popover lists nothing");
  const open = render(h(RunSelector, { runs, currentRunId: "run_c", defaultOpen: true, onSelect: noop }));
  for (const text of ["Corrida #3", "Corrida #2", "Corrida #1", "Con nodos Demo", "Correcta", "Falló en"]) assert.ok(open.includes(text), `selector lacks «${text}»`);
  assert.ok(open.includes("2026"), "the persisted start date is shown");
  const picked: string[] = [];
  const elements = inspect(RunSelector, { runs, currentRunId: "run_c", defaultOpen: true, onSelect: (id: string) => picked.push(id) });
  click(elements.find(element => element.props["data-run-id"] === "run_b") as Element);
  assert.deepEqual(picked, ["run_b"]);
}

// ---- RunPanel ----------------------------------------------------------------------------------------------
{
  const empty = panel(initialRunState());
  assert.ok(empty.includes("Aún no hay corridas de este pipeline"));
  assert.ok(empty.includes("Pulsa «Ejecutar» para lanzar la primera."));

  const live = manifestOf(mockManifests.running, { run_id: RUN_ID, started_by: "quo", status: "running" });
  const metrics: Metric[] = [{ name: "train_loss", step: 1, value: 0.5 }, { name: "train_loss", step: 2, value: 0.4 }, { name: "val_loss", step: 2, value: 0.45 }];
  const running = { ...replay(2), manifest: live };
  const noChart = panel(running, [live]);
  for (const text of ["Corrida #3", "Iniciada por QUO", "versión v4 del grafo", 'role="table"', "Cargar datos", "Progreso por nodo"]) assert.ok(noChart.includes(text), `running panel lacks «${text}»`);
  assert.ok(!noChart.includes("· en vivo"), "no metrics, no chart");
  assert.ok(!noChart.includes("Se puede repetir igual"), "a run in progress cannot be repeated");
  const withChart = panel({ ...replay(2, [{ seq: 60, run_id: RUN_ID, type: "node", t_ms: 300, node_id: "source", status: "running", metrics }]), manifest: live }, [live]);
  assert.ok(withChart.includes("· en vivo"));
  assert.ok(withChart.includes("data-series=\"train\""));
  assert.ok(panel({ ...running, manifest: { ...live, started_by: "mcp:claude", draft: true } }, []).includes("el agente claude"));
  assert.ok(panel({ ...running, manifest: { ...live, started_by: "usuario", draft: true } }, []).includes("cambios sin guardar sobre v4"));

  // error in one node while an independent branch keeps going (seq 0..5 = until the embeddings failure + skipped train)
  const failing = { ...replay(7), manifest: manifestOf(mockManifests.withError, { run_id: RUN_ID, status: "running" }) };
  const failed = panel(failing);
  assert.equal((failed.match(/role="alert"/g) ?? []).length, 1, "one explained error card per failed node");
  assert.ok(failed.includes("«Cargar embeddings» no pudo terminar"));
  assert.ok(failed.includes("Omitido: depende de «Cargar embeddings», que falló"), "the dependent is shown as skipped");
  assert.equal(failing.nodes.independent.status, "queued");
  assert.ok(failed.includes("en cola"), "the independent branch is still waiting to run");
  const after = panel({ ...replay(9), manifest: manifestOf(mockManifests.withError, { run_id: RUN_ID }) });
  assert.ok(after.includes("Rama independiente"));
  assert.ok(after.includes("Falló «Cargar embeddings»"), "aria-live polite announces the failure");
  assert.ok(after.includes('aria-live="polite"'));

  // successful run
  const beta = manifestOf(mockManifests.withBeta, { run_id: "run_beta" });
  const okHtml = panel(snapshotOf(beta), [beta]);
  assert.ok(okHtml.includes("Ver resultado de «Rama independiente»"));
  assert.ok(okHtml.includes("Se puede repetir igual"));
  assert.ok(okHtml.includes("Incluye 1 nodo Beta · sin nodos Demo"));
  assert.ok(okHtml.includes("Ejecución completada en"));
  assert.ok(!okHtml.includes("Reintentar desde"));
  const viewed: string[] = [];
  click(buttonWith(inspect(RunPanel, { ...baseProps(snapshotOf(beta), [beta]), onViewResult: (id: string) => viewed.push(id) }), "Ver resultado de"));
  assert.deepEqual(viewed, ["independent"]);
  assert.ok(panel(snapshotOf(manifestOf(mockManifests.withDemo)), []).includes("Con nodos Demo"));

  // failed run: retry from the failed node, full width, calls startRun({ from_node_id })
  const withError = manifestOf(mockManifests.withError, { run_id: "run_err" });
  const errHtml = panel(snapshotOf(withError), [withError]);
  assert.ok(errHtml.includes("Reintentar desde «Cargar embeddings»"));
  assert.match(errHtml, /<button[^>]*class="[^"]*\bw-full\b[^"]*"[^>]*>Reintentar desde/);
  const started: unknown[] = [];
  const errElements = inspect(RunPanel, { ...baseProps(snapshotOf(withError), [withError]), startRun: (opts: unknown) => started.push(opts) });
  click(buttonWith(errElements, "Reintentar desde"));
  assert.deepEqual(started, [{ from_node_id: "embeddings" }]);
  (errElements.find(element => element.type === RepeatableCard)!.props.onRepeat as () => void)();
  assert.deepEqual(started[1], { repeat_of: "run_err" });

  // stopped / interrupted tell what was kept
  const stopped = manifestOf(mockManifests.stopped, { run_id: "run_stop" });
  const stoppedHtml = panel(snapshotOf(stopped), [stopped]);
  assert.match(stoppedHtml, /La detuviste en «[^»]+»\. Lo ya calculado se conserva y no se repetirá\./);
  const interrupted = manifestOf(mockManifests.interrupted, { run_id: "run_int" });
  const intHtml = panel(snapshotOf(interrupted), [interrupted]);
  assert.match(intHtml, /La app se cerró mientras se ejecutaba\. Se guardó lo calculado hasta «[^»]+»\./);
  assert.ok(intHtml.includes("Reintentar desde"));

  // transport errors
  const expired = panel({ ...running, transportError: "session_expired" });
  assert.ok(expired.includes("Tu sesión caducó. Vuelve a iniciar sesión para ejecutar."));
  assert.ok(panel({ ...running, transportError: "backend_down" }).includes("No hay conexión con el backend. La ejecución no ha empezado."));
  assert.match(panel({ ...running, transportError: "connection_lost" }), /Se perdió la conexión con la ejecución\. El servidor la detuvo; lo calculado hasta «[^»]+» se conserva\./);

  // old run, read only: no retry, still repeatable
  const old = { ...snapshotOf(withError), readOnlyRunId: "run_err" };
  const oldHtml = panel(old, [withError]);
  assert.ok(!oldHtml.includes("Reintentar desde"));
  assert.ok(oldHtml.includes("Repetir corrida"));
}


// ---- RunsTab (S8 composition) ------------------------------------------------------------------------------
{
  const canvasMarker = h("div", { "data-testid": "run-canvas" }, "CANVAS");
  const viewProps = (run: RunState, runs: RunManifest[] = [], extra: Partial<RunsTabViewProps> = {}): RunsTabViewProps => ({
    ...baseProps(run, runs), canvas: canvasMarker, onBackToLatest: noop, ...extra,
  });
  const view = (run: RunState, runs: RunManifest[] = [], extra: Partial<RunsTabViewProps> = {}) => render(h(RunsTabView, viewProps(run, runs, extra)));

  const live = manifestOf(mockManifests.running, { run_id: RUN_ID, status: "running" });
  const failing = { ...replay(7), manifest: live };
  const running = view(failing, [live]);
  assert.match(running, /<main[^>]*aria-label="Lienzo en ejecución"[^>]*>[\s\S]*CANVAS/);
  assert.ok(running.includes("Edición bloqueada mientras se ejecuta"));
  assert.ok(running.includes("Las ramas que no dependen del error siguen ejecutándose"), "an error while other branches have not finished");
  assert.ok(running.indexOf("Registro de la corrida") > running.indexOf("CANVAS"), "the log drawer sits under the canvas");
  assert.ok(running.indexOf("Corrida #3") > running.indexOf("Registro de la corrida"), "the run panel sits to the right of the drawer");

  const calm = view({ ...replay(2), manifest: live }, [live]);
  assert.ok(calm.includes("Edición bloqueada mientras se ejecuta"));
  assert.ok(!calm.includes("Las ramas que no dependen"), "no error, no branches chip");
  const finished = view({ ...replay(9), manifest: live }, [live]);
  assert.ok(!finished.includes("Edición bloqueada"), "the lock ends with the run");
  assert.ok(!finished.includes("Las ramas que no dependen"), "nothing continues once the run ended");

  // the drawer and the panel are the real components, wired to the run's own state
  const elements = inspect(RunsTabView, viewProps(failing, [live]));
  assert.ok(elements.some(element => element.type === RunLogDrawer));
  const tableSelected: string[] = [];
  const tableElements = inspect(RunPanel, { ...baseProps(failing, [live]), onSelectNode: (id: string) => tableSelected.push(id) });
  (tableElements.find(element => element.type === NodeProgressTable)!.props.onSelectNode as (id: string) => void)("train");
  assert.deepEqual(tableSelected, ["train"]);

  // historical log metadata from the reducer reaches the drawer (11.5-24 obligation)
  const withLogs = replay(3, [{ seq: 70, run_id: RUN_ID, type: "node", t_ms: 400, node_id: "independent", status: "running", progress: { current: 2, total: 5, unit: { es: "filas", en: "rows" } }, log_line: { t_ms: 400, text: { es: "Procesando", en: "Processing" } } }]);
  const lines = (inspect(RunsTabView, viewProps({ ...withLogs, manifest: live }, [live])).find(element => element.type === RunLogDrawer)!.props.logs as { status?: string; progress?: unknown; label?: string }[]);
  assert.ok(lines.some(line => line.status === "success" && line.label === "Cargar datos"));
  assert.ok(lines.some(line => line.status === "running" && line.progress !== undefined && line.label === "Rama independiente"));
  const plainLogs = (inspect(RunsTabView, viewProps({ ...initialRunState(), runId: RUN_ID, logs: [{ seq: 1, t_ms: 5, text: { es: "a", en: "a" } }] }, [])).find(element => element.type === RunLogDrawer)!.props.logs as { status?: string }[]);
  assert.equal(plainLogs[0].status, undefined, "the tab never infers a status for a line that has none");

  // old run: read only, with a way back
  const withError = manifestOf(mockManifests.withError, { run_id: "run_old", run_number: 2, version: 3, base_version: 3 });
  const latest = manifestOf(mockManifests.ok, { run_id: "run_new", run_number: 3 });
  const old = { ...snapshotOf(withError), readOnlyRunId: "run_old" };
  const oldHtml = view(old, [latest, withError]);
  assert.ok(oldHtml.includes("Mostrando la corrida #2 (v3)"));
  assert.ok(oldHtml.includes("Volver a la última"));
  assert.ok(!oldHtml.includes("Edición bloqueada"));
  let back = 0;
  click(buttonWith(inspect(RunsTabView, viewProps(old, [latest, withError], { onBackToLatest: () => { back += 1; } })), "Volver a la última"));
  assert.equal(back, 1);
  assert.ok(!view(snapshotOf(latest), [latest]).includes("Volver a la última"));

  // drawer states: collapsed keeps only the tab bar; the problems tab lists the failed node
  const collapsed = view(failing, [live], { defaultDrawerCollapsed: true });
  assert.ok(collapsed.includes("Desplegar registro"));
  assert.ok(view(failing, [live]).includes("Plegar registro"));
  assert.ok(view(failing, [live]).includes("Problemas"));

  // empty state and Detener: nothing in this tab uses the electric call-to-action style (Detener lives in the header)
  const empty = view(initialRunState(), []);
  assert.ok(empty.includes("Aún no hay corridas de este pipeline"));
  for (const html of [running, calm, finished, oldHtml, empty, view(snapshotOf(withError), [withError]), view(snapshotOf(manifestOf(mockManifests.stopped)), [])]) {
    assert.ok(!/bg-\[var\(--electric\)\]/.test(html), "no electric CTA button in the Corridas tab");
    assert.ok(!/<button[^>]*>\s*Detener/.test(html), "the Detener button is not part of this tab");
  }

  // connected tab: the same composition over the store (effects load the persisted runs after mount, so SSR shows the empty state)
  const connected = render(h(RunsTab, { canvas: canvasMarker, onViewOnCanvas: noop, onAskQuo: noop, onFixAction: noop }));
  assert.match(connected, /<main[^>]*aria-label="Lienzo en ejecución"[^>]*>[\s\S]*CANVAS/);
  assert.ok(connected.includes("Aún no hay corridas de este pipeline"));
  const spec = { kind: "embeddings", label: { es: "Embeddings", en: "Embeddings (en)" } } as unknown as CatalogResponse["nodes"][number];
  const named = nodeLabels(graph, { catalogVersion: "t", nodes: [spec] }, "es");
  assert.equal(named.embeddings, "Cargar embeddings", "an own label wins over the catalogue name");
  assert.equal(nodeLabels({ nodes: [node("e2", "embeddings")], edges: [] }, { catalogVersion: "t", nodes: [spec] }, "en").e2, "Embeddings (en)");
  assert.equal(nodeLabels({ nodes: [node("x", "mystery")], edges: [] }, undefined, "es").x, "mystery");
}

console.log("pipeline-runs-tab: OK");
