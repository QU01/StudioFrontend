import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider } from "../../src/lib/i18n/index";
import { chrome } from "../../src/lib/ui/chrome";
import { mockOpenDocument } from "../../src/lib/pipeline/mocks";
import { useAgentStream } from "../../src/stores/agentStream";
import { usePipelineStore } from "../../src/stores/pipeline";
import { PipelineQuoComposer, PipelineQuoComposerView, sendPipelineMessage, type PipelineComposerSendOptions } from "../../src/components/pipeline/quo/PipelineQuoComposer";
import { QuoReply } from "../../src/components/pipeline/quo/QuoReply";

const h = React.createElement;
const render = (child: React.ReactNode, locale: "es" | "en" = "es") => renderToStaticMarkup(h(LocaleProvider, { defaultLocale: locale, children: child }));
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
const agentBefore = useAgentStream.getState();
const pipelineBefore = usePipelineStore.getState();
const agentInitial = useAgentStream.getInitialState;
const pipelineInitial = usePipelineStore.getInitialState;
// Zustand's SSR snapshot intentionally reads initial state. Seed that snapshot too.
useAgentStream.getInitialState = useAgentStream.getState;
usePipelineStore.getInitialState = usePipelineStore.getState;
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
  let closed = 0;
  const replyProps = { content: "**Respuesta** <script>alert(1)</script>", onClose: () => { closed++; } };
  html = render(h(QuoReply, replyProps));
  for (const text of ['aria-live="polite"', "Ver la conversación completa", "Cerrar respuesta", "<strong>Respuesta</strong>", "max-height:240px"]) assert.ok(html.includes(text), text);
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
  console.log("pipeline-quo: OK");
} finally {
  useAgentStream.setState(agentBefore, true);
  usePipelineStore.setState(pipelineBefore, true);
  useAgentStream.getInitialState = agentInitial;
  usePipelineStore.getInitialState = pipelineInitial;
}
