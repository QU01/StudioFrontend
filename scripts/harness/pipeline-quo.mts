import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider } from "../../src/lib/i18n/index";
import { chrome } from "../../src/lib/ui/chrome";
import { mockOpenDocument } from "../../src/lib/pipeline/mocks";
import { createMockPipelineApi } from "../../src/lib/pipeline/api";
import { useAgentStream } from "../../src/stores/agentStream";
import { usePipelineStore } from "../../src/stores/pipeline";
import { PipelineQuoComposer, PipelineQuoComposerView, sendPipelineMessage, type PipelineComposerSendOptions } from "../../src/components/pipeline/quo/PipelineQuoComposer";
import { QuoReply } from "../../src/components/pipeline/quo/QuoReply";
import { QuoTurnBanner } from "../../src/components/pipeline/quo/QuoTurnBanner";

const h = React.createElement;
const render = (child: React.ReactNode, locale: "es" | "en" = "es") => {
  Object.assign(useAgentStream.getInitialState(), useAgentStream.getState());
  Object.assign(usePipelineStore.getInitialState(), usePipelineStore.getState());
  return renderToStaticMarkup(h(LocaleProvider, { defaultLocale: locale, children: child }));
};
type Element = React.ReactElement<Record<string, unknown>>;
function inspect<P>(Component: (props: P) => React.ReactNode, props: P): Element[] {
  let tree: React.ReactNode;
  function Capture() { tree = Component(props); return tree; }
  render(h(Capture));
  const elements: Element[] = [];
  function visit(node: React.ReactNode) {
    React.Children.forEach(node, child => {
      if (!React.isValidElement(child)) return;
      const el = child as Element;
      elements.push(el); visit(el.props.children as React.ReactNode);
    });
  }
  visit(tree); return elements;
}
const click = (el: Element) => (el.props.onClick as () => unknown)();
const agentBefore = { ...useAgentStream.getState() };
const pipelineBefore = { ...usePipelineStore.getState() };
try {
  let stops = 0;
  let submitted = 0;
  let outcome: "sent" | "queued" = "sent";
  const calls: { text: string; options: PipelineComposerSendOptions }[] = [];
  useAgentStream.setState({ messages: [], isStreaming: false, cancelTurn: () => { stops++; },
    sendMessage: async (text, options) => {
      calls.push({ text, options: options as PipelineComposerSendOptions });
      await Promise.resolve(); return outcome;
    },
  });
  usePipelineStore.setState({ doc: { ...mockOpenDocument, doc_id: "A", revision: 7 }, revision: 7, selection: [], quoTurn: null });
  const props = {
    value: "", onValueChange: (value: string) => { props.value = value; },
    onSend: (text: string) => sendPipelineMessage(text, () => { submitted++; props.value = ""; }),
    onStop: () => useAgentStream.getState().cancelTurn(),
    isStreaming: false, editing: false, selectedNodeName: null as string | null,
    approval: null as "save" | "other" | null, onReview: () => {},
  };
  let html = render(h(PipelineQuoComposer));
  for (const text of ["Mensaje para QUO", "Pídele un cambio a QUO", "Explícame este pipeline", "¿Qué le falta?", "Mejora el nodo seleccionado", "Selecciona un nodo primero", "QUO edita este mismo lienzo · Ctrl+Z deshace su turno", 'aria-label="Enviar a QUO"', 'aria-disabled="true"', "width:32px;height:32px", "max-width:760px", "padding:12px 12px 10px 14px", "gap:10px", "border-radius:14px", chrome.composer, chrome.composerLine, chrome.composerShadow]) assert.ok(html.includes(text), text);
  const viewElements = () => inspect(PipelineQuoComposerView, props);
  const action = (name: string) => viewElements().find(el => el.type === "button" && el.props["data-action"] === name)!;
  assert.equal(action("improve").props.disabled, true);
  await click(action("explain"));
  await click(action("missing"));
  props.selectedNodeName = "Vocabulario";
  await click(action("improve"));
  assert.deepEqual(calls.map(c => c.text), ["Explícame este pipeline", "¿Qué le falta?", "Mejora el nodo seleccionado «Vocabulario»"]);
  for (const call of calls) assert.deepEqual(call.options, { pipeline_target: { doc_id: "A", revision: 7 } });
  for (const result of ["sent", "queued"] as const) {
    outcome = result;
    const target = { doc_id: "A", revision: 7 };
    usePipelineStore.setState({ getAgentTarget: () => target });
    const pending = sendPipelineMessage("  Captura  ", () => { target.doc_id = "B"; target.revision = 2; });
    usePipelineStore.setState({ doc: { ...mockOpenDocument, doc_id: "B", revision: 2 }, revision: 2 });
    assert.deepEqual(calls.at(-1), { text: "Captura", options: { pipeline_target: { doc_id: "A", revision: 7 } } });
    assert.equal(await pending, result);
  }
  usePipelineStore.setState({ getAgentTarget: pipelineBefore.getAgentTarget, doc: null });
  const noDoc = sendPipelineMessage("Nuevo", () => usePipelineStore.setState({ doc: mockOpenDocument }));
  assert.equal(calls.at(-1)!.options.pipeline_target, null);
  await noDoc;
  const countBeforeEmpty = calls.length;
  await sendPipelineMessage("  ", () => { throw new Error("blank submit"); });
  assert.equal(calls.length, countBeforeEmpty);
  props.value = "Mensaje de teclado";
  const textarea = () => viewElements().find(el => el.props["data-action"] === "message")!;
  const target = { value: "Mensaje de teclado", scrollHeight: 210, style: { height: "" } };
  (textarea().props.onChange as (event: unknown) => void)({ target });
  assert.equal(props.value, target.value); assert.equal(target.style.height, "84px");
  let prevented = 0;
  const key = (shiftKey: boolean, isComposing = false) => (textarea().props.onKeyDown as (e: unknown) => void)({ key: "Enter", shiftKey, nativeEvent: { isComposing }, preventDefault: () => { prevented++; } });
  key(true); key(false, true);
  assert.equal(calls.length, countBeforeEmpty);
  key(false);
  assert.equal(calls.at(-1)!.text, "Mensaje de teclado");
  assert.equal(props.value, ""); assert.equal(prevented, 1); assert.equal(submitted, 4);
  props.value = "Con botón";
  await click(action("send"));
  assert.equal(calls.at(-1)!.text, "Con botón"); assert.equal(props.value, "");
  props.isStreaming = true;
  await click(action("stop")); assert.equal(stops, 1);
  useAgentStream.setState({ isStreaming: true });
  usePipelineStore.setState({ quoTurn: { turnId: "turn", nodeIds: [], edgeIds: [], changes: 0, editing: true, summaryVisible: false } });
  html = render(h(PipelineQuoComposer));
  assert.ok(html.includes("Detener a QUO") && !html.includes('aria-label="Enviar a QUO"'));
  assert.ok(html.includes("QUO está editando este lienzo… Puedes seguir trabajando.") && html.includes("var(--cyan)"));
  assert.ok(html.includes("data-quo-dots"), "dots while QUO edits");
  assert.ok(!render(h(PipelineQuoComposerView, { ...props, isStreaming: false, editing: false })).includes("data-quo-dots"));
  usePipelineStore.setState({ quoTurn: null });
  html = render(h(PipelineQuoComposer));
  for (const text of ['role="status"', 'aria-live="polite"', "data-quo-dots", "QUO está respondiendo"]) assert.ok(html.includes(text), text);
  assert.equal((html.match(/data-quo-dot="/g) ?? []).length, 3);
  assert.match(html, /prefers-reduced-motion/);
  assert.match(html, /prefers-reduced-motion: reduce\)\s*\{[^}]*\{[^}]*animation:\s*none/);
  assert.ok(!html.includes("QUO edita este mismo lienzo"));
  assert.ok(render(h(PipelineQuoComposer), "en").includes("QUO is responding"));
  useAgentStream.setState({ isStreaming: false });
  html = render(h(PipelineQuoComposer));
  assert.ok(!html.includes("data-quo-dots") && !html.includes("QUO está respondiendo"));
  assert.ok(html.includes("QUO edita este mismo lienzo"));
  const awaiting = (tool: string, status: "pending" | "approved" | "rejected" | "expired" = "pending") => ({ id: "confirm-1", tool, hint: "", status });
  const editingTurn = { turnId: "turn", nodeIds: [], edgeIds: [], changes: 0, editing: true, summaryVisible: false };
  for (const streaming of [false, true]) {
    useAgentStream.setState({ isStreaming: streaming, pendingConfirmation: awaiting("pipeline_save_version") });
    usePipelineStore.setState({ quoTurn: editingTurn });
    html = render(h(PipelineQuoComposer));
    for (const text of ["QUO espera tu aprobación para guardar la versión", 'data-action="review"', ">Revisar<", 'role="status"', 'aria-live="polite"', 'aria-label="Revisar la aprobación pendiente de QUO en el chat"']) assert.ok(html.includes(text), `${streaming}: ${text}`);
    for (const text of ["data-quo-dots", "QUO está editando este lienzo", "QUO está respondiendo", "QUO edita este mismo lienzo"]) assert.ok(!html.includes(text), `${streaming}: no ${text}`);
  }
  html = render(h(PipelineQuoComposer), "en");
  for (const text of ["QUO is waiting for your approval to save the version", ">Review<", 'aria-label="Review QUO&#x27;s pending approval in the chat"']) assert.ok(html.includes(text), text);
  useAgentStream.setState({ pendingConfirmation: awaiting("run_workspace_command") });
  html = render(h(PipelineQuoComposer));
  assert.ok(html.includes("QUO espera tu aprobación para continuar") && html.includes('data-action="review"') && !html.includes("guardar la versión"));
  for (const status of ["approved", "rejected", "expired"] as const) {
    useAgentStream.setState({ pendingConfirmation: awaiting("pipeline_save_version", status) });
    html = render(h(PipelineQuoComposer));
    assert.ok(!html.includes("QUO espera tu aprobación") && !html.includes('data-action="review"'), status);
    assert.ok(html.includes("QUO está editando este lienzo") && html.includes("data-quo-dots") === false, status);
  }
  useAgentStream.setState({ pendingConfirmation: null, isStreaming: false });
  usePipelineStore.setState({ quoTurn: null });
  html = render(h(PipelineQuoComposer));
  assert.ok(!html.includes("QUO espera tu aprobación") && html.includes("QUO edita este mismo lienzo"));
  let reviews = 0;
  const approvalProps = { ...props, isStreaming: false, approval: "save" as const, onReview: () => { reviews++; } };
  await click(inspect(PipelineQuoComposerView, approvalProps).find(el => el.props["data-action"] === "review")!);
  assert.equal(reviews, 1);
  useAgentStream.setState({ pendingConfirmation: awaiting("pipeline_save_version") });
  const reviewEvents: { type: string; detail: unknown }[] = [];
  const windowBeforeReview = globalThis.window;
  const customEventBeforeReview = globalThis.CustomEvent;
  Object.assign(globalThis, { window: { dispatchEvent: (event: { type: string; detail: unknown }) => { reviewEvents.push(event); } }, CustomEvent: class { constructor(public type: string, public detailOptions: { detail: unknown }) {} get detail() { return this.detailOptions.detail; } } });
  try {
    const liveProps = inspect(PipelineQuoComposer, {}).find(el => el.type === PipelineQuoComposerView)!.props;
    assert.equal(liveProps.approval, "save");
    await (liveProps.onReview as () => unknown)();
  } finally { Object.assign(globalThis, { window: windowBeforeReview, CustomEvent: customEventBeforeReview }); }
  assert.deepEqual(reviewEvents.map(({ type, detail }) => ({ type, detail })), [{ type: "agent:openChat", detail: {} }]);
  useAgentStream.setState({ pendingConfirmation: null, isStreaming: true });
  usePipelineStore.setState({ quoTurn: editingTurn });
  let closed = 0;
  const replyProps = { content: "**Respuesta** <script>alert(1)</script>", onClose: () => { closed++; } };
  html = render(h(QuoReply, replyProps));
  for (const text of ['aria-live="polite"', "Ver la conversación completa", "Cerrar respuesta", "Respuesta", "max-height:240px"]) assert.ok(html.includes(text), text);
  assert.match(html, /<strong\b[^>]*>Respuesta<\/strong>/);
  assert.ok(!html.includes("<script>"));
  const replyElements = inspect(QuoReply, replyProps);
  await click(replyElements.find(el => el.props["data-action"] === "close-reply")!);
  assert.equal(closed, 1);
  const events: { type: string; detail: unknown }[] = [];
  const previousWindow = globalThis.window;
  const previousCustomEvent = globalThis.CustomEvent;
  Object.assign(globalThis, { window: { dispatchEvent: (event: { type: string; detail: unknown }) => { events.push(event); } }, CustomEvent: class { constructor(public type: string, public detailOptions: { detail: unknown }) {} get detail() { return this.detailOptions.detail; } } });
  try { await click(replyElements.find(el => el.props["data-action"] === "open-chat")!); }
  finally { Object.assign(globalThis, { window: previousWindow, CustomEvent: previousCustomEvent }); }
  assert.deepEqual(events.map(({ type, detail }) => ({ type, detail })), [{ type: "agent:switchView", detail: { view: "agente" } }]);
  useAgentStream.setState({ isStreaming: false, messages: [{ id: "reply", role: "assistant", content: "Respuesta visible", timestamp: 1 }] });
  assert.ok(render(h(PipelineQuoComposer)).includes("Respuesta visible"));
  useAgentStream.setState({ messages: [...useAgentStream.getState().messages, { id: "user", role: "user", content: "Otra pregunta", timestamp: 2 }] });
  assert.ok(!render(h(PipelineQuoComposer)).includes("Respuesta visible"), "sending from the shared chat also hides old replies");
  const english = render(h(PipelineQuoComposer), "en");
  assert.ok(english.includes("Send to QUO") && !english.includes("Mensaje para QUO"));
  let undos = 0;
  let dismisses = 0;
  const turn = { turnId: "turn-3", nodeIds: ["a", "b"], edgeIds: ["e"], changes: 3, editing: false, summaryVisible: true };
  const undoCalls: (string | undefined)[] = [];
  usePipelineStore.setState({ quoTurn: turn, notice: null,
    undoQuoTurn: async (id) => { undos++; undoCalls.push(id); return true; },
    dismissQuoTurn: () => { dismisses++; usePipelineStore.setState({ quoTurn: null }); },
  });
  html = render(h(QuoTurnBanner));
  for (const text of ["QUO hizo 3 cambios en el pipeline.", "Deshacer los cambios de QUO", "Entendido", "border-radius:12px", "padding:8px 12px", "var(--cyan) 35%", chrome.composer]) assert.ok(html.includes(text), text);
  let banner = inspect(QuoTurnBanner, {});
  await Promise.all([click(banner.find(el => el.props["data-action"] === "undo-turn")!), click(banner.find(el => el.props["data-action"] === "undo-turn")!)]);
  assert.equal(undos, 1); assert.deepEqual(undoCalls, ["turn-3"]);
  await click(banner.find(el => el.props["data-action"] === "dismiss-turn")!);
  assert.equal(dismisses, 1); assert.equal(render(h(QuoTurnBanner)), "");
  usePipelineStore.setState({ quoTurn: { ...turn, changes: 1 } });
  assert.ok(render(h(QuoTurnBanner)).includes("QUO hizo 1 cambio en el pipeline."));
  usePipelineStore.setState({ quoTurn: { ...turn, summaryVisible: false, editing: true } });
  assert.equal(render(h(QuoTurnBanner)), "");
  usePipelineStore.setState({ quoTurn: null, notice: { key: "pipeline.quo.undoPartial", vars: { count: 1 } } });
  assert.ok(render(h(QuoTurnBanner)).includes("Algunos cambios de QUO no se deshicieron porque los editaste después."), "partial undo notice survives the store clearing the turn");
  usePipelineStore.setState({ notice: { key: "pipeline.save.noChanges", vars: { version: 1 } } });
  assert.equal(render(h(QuoTurnBanner)), "", "unrelated notices are not turn summaries");
  const css = readFileSync(new URL("../../src/app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.quo-touched\s*\{[^}]*outline:\s*2px solid var\(--cyan\);[^}]*outline-offset:\s*2px;/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.quo-touched\s*\{[^}]*animation:\s*none\s*!important;/);
  // Exercise the real singleton and mock API: the rendered button undoes all three
  // operations as one history entry and restores the authoritative graph.
  usePipelineStore.setState(pipelineBefore, true);
  const api = createMockPipelineApi();
  usePipelineStore.getState().setApi(api);
  const doc = await usePipelineStore.getState().openDocument();
  assert.ok(doc);
  const beforeGraph = structuredClone(usePipelineStore.getState().graph);
  const result = await api.simulateQuoOps(doc.doc_id, [
    { op: "set_params", op_id: "quo-params", node_id: "vocab", params: { min_freq: 9 } },
    { op: "rename_node", op_id: "quo-name", node_id: "source", label: "Fuente QUO" },
    { op: "add_node", op_id: "quo-add", node: { id: "quo-extra", kind: "tokenize", params: {}, position: { x: 400, y: 0 } } },
  ], "real-turn");
  assert.equal(result.applied, true);
  assert.equal(usePipelineStore.getState().undo.length, 1);
  usePipelineStore.getState().endQuoTurn("real-turn");
  assert.ok(render(h(QuoTurnBanner)).includes("QUO hizo 3 cambios"));
  banner = inspect(QuoTurnBanner, {});
  await click(banner.find(el => el.props["data-action"] === "undo-turn")!);
  assert.deepEqual(usePipelineStore.getState().graph, beforeGraph);
  assert.deepEqual((await api.getActiveDocument())?.graph, beforeGraph);
  assert.equal(usePipelineStore.getState().undo.length, 0);
  assert.equal(usePipelineStore.getState().redo.length, 1);
  assert.equal(usePipelineStore.getState().quoTurn, null);
  await usePipelineStore.getState().loadCatalog();
  usePipelineStore.getState().select(["vocab"]);
  const composerProps = inspect(PipelineQuoComposer, {}).find(el => el.type === PipelineQuoComposerView)!.props;
  assert.ok(composerProps.selectedNodeName);
  const actualChips = inspect(PipelineQuoComposerView, composerProps as never);
  const callsBefore = calls.length;
  await click(actualChips.find(el => el.props["data-action"] === "improve")!);
  assert.equal(calls.length, callsBefore + 1);
  assert.ok(calls.at(-1)!.text.includes(String(composerProps.selectedNodeName)));
  assert.deepEqual(calls.at(-1)!.options.pipeline_target, { doc_id: doc.doc_id, revision: usePipelineStore.getState().revision });
  usePipelineStore.getState().setApi(pipelineBefore.api);
  console.log("pipeline-quo: OK");
} finally {
  useAgentStream.setState(agentBefore, true);
  usePipelineStore.setState(pipelineBefore, true);
  Object.assign(useAgentStream.getInitialState(), agentBefore);
  Object.assign(usePipelineStore.getInitialState(), pipelineBefore);
}
