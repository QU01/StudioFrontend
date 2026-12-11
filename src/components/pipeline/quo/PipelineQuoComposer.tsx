"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { ArrowUp, Hourglass, Square } from "lucide-react";
import { QuoMark } from "@/components/agent/QuoMark";
import { Textarea } from "@/components/ui/textarea";
import type { SendMessageOptions } from "@/lib/agent-api";
import { agentOpenChat } from "@/lib/agent-events";
import { goToCardWhenReady } from "@/lib/attention";
import { useLocale, useT } from "@/lib/i18n";
import { pickL10n } from "@/lib/pipeline/catalogText";
import { chrome } from "@/lib/ui/chrome";
import { useAgentStream } from "@/stores/agentStream";
import { getAgentTarget, usePipelineStore } from "@/stores/pipeline";
import { QuoReply } from "./QuoReply";
import { QuoTypingDots } from "./QuoTypingDots";

export type PipelineComposerSendOptions = SendMessageOptions & {
  pipeline_target: { doc_id: string; revision: number } | null;
};

/** Capture before clearing UI or entering the shared store's asynchronous queue.
 * Plan 47 owns retaining these options through QueuedMessage and WS serialization. */
export function sendPipelineMessage(content: string, onSubmitted: () => void) {
  const text = content.trim();
  if (!text) return;
  const target = getAgentTarget();
  const options: PipelineComposerSendOptions = { pipeline_target: target ? { ...target } : null };
  onSubmitted();
  return useAgentStream.getState().sendMessage(text, options);
}

interface ComposerViewProps {
  value: string;
  onValueChange(value: string): void;
  onSend(text: string): void;
  onStop(): void;
  isStreaming: boolean;
  editing: boolean;
  /** Set while QUO waits for the user's confirmation; `save` is the version-save diff. */
  approval: "save" | "other" | null;
  onReview(): void;
  selectedNodeName: string | null;
}

export function PipelineQuoComposerView({ value, onValueChange, onSend, onStop, isStreaming, editing, approval, onReview, selectedNodeName }: ComposerViewProps) {
  const t = useT();
  const id = useId();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const send = (text: string) => {
    if (!text.trim()) return;
    onSend(text);
    if (textarea.current) textarea.current.style.height = "auto";
  };
  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send(value);
    }
  };
  const chips = [
    { action: "explain", text: t("pipeline.quo.chipExplain"), disabled: false },
    { action: "missing", text: t("pipeline.quo.chipMissing"), disabled: false },
    { action: "improve", text: t("pipeline.quo.chipImprove"), disabled: !selectedNodeName },
  ];
  const buttonStyle = { width: 32, height: 32, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0, borderRadius: 999, background: "var(--surface-3)", border: "1px solid rgba(255,255,255,0.10)", color: "var(--cyan)" } as const;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "12px 12px 10px 14px", borderRadius: 14, background: chrome.composer, border: `1px solid ${chrome.composerLine}`, boxShadow: chrome.composerShadow }}>
      <label className="sr-only" htmlFor={id}>{t("pipeline.quo.composerLabel")}</label>
      <Textarea ref={textarea} id={id} data-action="message" rows={1} value={value}
        placeholder={t("pipeline.quo.composerPlaceholder")}
        className="min-h-0 rounded-none border-0 bg-transparent p-0 text-[14px] shadow-none focus-visible:ring-0 dark:bg-transparent"
        style={{ minHeight: 24, maxHeight: 84, resize: "none", lineHeight: "21px", color: "var(--ink-primary)" }}
        onChange={event => {
          onValueChange(event.target.value);
          event.target.style.height = "auto";
          event.target.style.height = `${Math.min(event.target.scrollHeight, 84)}px`;
        }}
        onKeyDown={keyDown} />
      <div className="flex flex-wrap items-center gap-2">
        {chips.map(chip => <button key={chip.action} type="button" data-action={chip.action}
          className="hitl-focusable rounded-full px-3 text-[12px] disabled:cursor-not-allowed disabled:opacity-50"
          style={{ height: 32, border: `1px solid ${chrome.composerLine}`, color: "var(--ink-muted)", background: "transparent" }}
          disabled={chip.disabled} aria-disabled={chip.disabled}
          title={chip.disabled ? t("pipeline.quo.chipImproveDisabled") : chip.text}
          onClick={() => { if (!chip.disabled) send(chip.action === "improve" ? `${chip.text} «${selectedNodeName}»` : chip.text); }}>
          {chip.text}
        </button>)}
        <span className="flex-1" />
        <span role="status" className="flex items-center gap-2 text-[12px]" style={{ color: approval ? "var(--ink-primary)" : "var(--ink-muted)" }} aria-live="polite">
          {approval ? <Hourglass size={14} aria-hidden="true" className="shrink-0" style={{ color: "var(--cyan)" }} />
            : isStreaming ? <QuoTypingDots />
            : editing ? <span aria-hidden="true" className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: "var(--cyan)" }} />
            : <QuoMark size={20} color="var(--cyan)" />}
          {approval ? t(approval === "save" ? "pipeline.quo.awaitingSave" : "pipeline.quo.awaitingApproval")
            : editing ? t("pipeline.quo.editing") : isStreaming ? t("pipeline.quo.responding") : t("pipeline.quo.composerNote")}
        </span>
        {approval && <button type="button" data-action="review" className="hitl-focusable rounded-full px-3 text-[12px] font-semibold underline underline-offset-2"
          style={{ height: 32, border: "1px solid color-mix(in oklch, var(--cyan) 35%, transparent)", color: "var(--cyan)", background: "transparent" }}
          aria-label={t("pipeline.quo.reviewLabel")} onClick={onReview}>{t("pipeline.quo.review")}</button>}
        {isStreaming ? <button type="button" data-action="stop" className="hitl-focusable" style={buttonStyle} aria-label={t("pipeline.quo.stop")} title={t("pipeline.quo.stop")} onClick={onStop}><Square size={16} aria-hidden="true" /></button>
          : <button type="button" data-action="send" className="hitl-focusable disabled:opacity-50" style={buttonStyle} disabled={!value.trim()} aria-label={t("pipeline.quo.send")} title={t("pipeline.quo.send")} onClick={() => send(value)}><ArrowUp size={16} aria-hidden="true" /></button>}
      </div>
    </div>
  );
}

export function PipelineQuoComposer() {
  const [value, setValue] = useState("");
  const [closedReply, setClosedReply] = useState<string | null>(null);
  const isStreaming = useAgentStream(s => s.isStreaming);
  const cancelTurn = useAgentStream(s => s.cancelTurn);
  const messages = useAgentStream(s => s.messages);
  const pendingConfirmation = useAgentStream(s => s.pendingConfirmation);
  const approval = pendingConfirmation?.status !== "pending" ? null : pendingConfirmation.tool === "pipeline_save_version" ? "save" : "other";
  const editing = usePipelineStore(s => s.quoTurn?.editing ?? false);
  const graph = usePipelineStore(s => s.graph);
  const selection = usePipelineStore(s => s.selection);
  const catalog = usePipelineStore(s => s.catalog);
  const { locale } = useLocale();
  const selected = selection.length === 1 ? graph.nodes.find(n => n.id === selection[0]) : undefined;
  const spec = catalog.data?.nodes.find(n => n.kind === selected?.kind);
  const selectedNodeName = selected ? selected.label || (spec ? pickL10n(spec.label, locale) : selected.kind) : null;
  // A newer user message, including one from the main chat, hides the old reply.
  const latest = messages.at(-1);
  const reply = latest?.role === "assistant" && latest.content.trim() ? latest : null;
  const submit = (text: string) => {
    void sendPipelineMessage(text, () => { setValue(""); setClosedReply(reply?.id ?? null); });
  };
  const review = () => {
    agentOpenChat();
    if (pendingConfirmation) goToCardWhenReady({ confirmId: pendingConfirmation.id });
  };
  return (
    <div className="pointer-events-auto flex w-full flex-col gap-2" style={{ maxWidth: 760, margin: "16px auto" }}>
      {reply && reply.id !== closedReply && <QuoReply content={reply.content} onClose={() => setClosedReply(reply.id)} />}
      <PipelineQuoComposerView value={value} onValueChange={setValue} onSend={submit} onStop={cancelTurn} isStreaming={isStreaming} editing={editing} approval={approval} onReview={review} selectedNodeName={selectedNodeName} />
    </div>
  );
}
