"use client";

import { X } from "lucide-react";
import { AgentMarkdown } from "@/components/agent/AgentMarkdown";
import { agentSwitchView } from "@/lib/agent-events";
import { useT } from "@/lib/i18n";
import { chrome } from "@/lib/ui/chrome";

export function QuoReply({ content, onClose }: { content: string; onClose(): void }) {
  const t = useT();
  return (
    <section aria-live="polite" aria-label={t("pipeline.quo.replyTitle")} style={{ background: chrome.composer, border: `1px solid ${chrome.composerLine}`, borderRadius: 14, padding: 12, maxHeight: 240, overflowY: "auto", color: "var(--ink-primary)" }}>
      <div className="mb-2 flex items-center gap-2">
        <span className="flex-1 text-[12px] font-semibold" style={{ color: "var(--ink-muted)" }}>{t("pipeline.quo.replyTitle")}</span>
        <button type="button" data-action="open-chat" className="hitl-focusable text-[12px]" style={{ color: "var(--cyan)" }} onClick={() => agentSwitchView("agente")}>{t("pipeline.quo.replyOpenChat")}</button>
        <button type="button" data-action="close-reply" className="hitl-focusable inline-flex h-8 w-8 items-center justify-center rounded-full" aria-label={t("pipeline.quo.replyClose")} onClick={onClose}><X size={16} aria-hidden="true" /></button>
      </div>
      <AgentMarkdown>{content}</AgentMarkdown>
    </section>
  );
}
