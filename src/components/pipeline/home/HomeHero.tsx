"use client";

import { useId } from "react";
import { Database } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { useLocale, useT } from "@/lib/i18n";
import { chrome } from "@/lib/ui/chrome";
import { useAgentStream } from "@/stores/agentStream";
import { usePipelineStore } from "@/stores/pipeline";
import { sendPipelineMessage } from "../quo/PipelineQuoComposer";
import { QuoTypingDots } from "../quo/QuoTypingDots";

export type ActiveDataset = { filename: string; rows: number } | null;

/** Uses the existing shared chat and captures its pipeline target before navigation. */
export function submitHomePrompt(value: string) {
  if (!value.trim()) return;
  return sendPipelineMessage(value, () => usePipelineStore.getState().requestOpen("canvas"));
}

export interface HomeHeroProps {
  value: string;
  onValueChange(value: string): void;
  dataset: ActiveDataset;
  onSubmit?(text: string): void;
}

export function HomeHero({ value, onValueChange, dataset, onSubmit = submitHomePrompt }: HomeHeroProps) {
  const t = useT();
  const { locale } = useLocale();
  const id = useId();
  const busy = useAgentStream(s => s.isStreaming);
  const empty = !value.trim();
  const blocked = empty || busy;
  const submit = () => { if (!blocked) onSubmit(value); };
  return (
    <section className="relative flex flex-col items-center gap-4 text-center">
      <div aria-hidden="true" data-orbit="outer" style={{ position: "absolute", top: -32, left: "50%", transform: "translateX(-50%)", width: 720, height: 260, borderRadius: "50%", border: "1px solid color-mix(in srgb, var(--electric) 13%, transparent)", pointerEvents: "none" }} />
      <div aria-hidden="true" data-orbit="inner" style={{ position: "absolute", top: 8, left: "50%", transform: "translateX(-50%)", width: 480, height: 180, borderRadius: "50%", border: "1px dashed color-mix(in srgb, var(--ink-dim) 16%, transparent)", pointerEvents: "none" }} />
      <h1 className="relative m-0 text-[var(--ink-primary)]" style={{ fontSize: 20, fontWeight: 600 }}>{t("pipeline.gallery.title")}</h1>
      <p className="relative m-0 text-sm text-[var(--ink-muted)]" style={{ maxWidth: 540 }}>{t("pipeline.gallery.subtitle")}</p>
      <div className="relative w-full text-left" style={{ maxWidth: 720, display: "flex", flexDirection: "column", gap: 10, padding: "12px 12px 10px 14px", borderRadius: 14, background: chrome.composer, border: `1px solid ${chrome.composerLine}`, boxShadow: chrome.composerShadow }}>
        <label className="sr-only" htmlFor={id}>{t("pipeline.gallery.describeLabel")}</label>
        <Textarea id={id} rows={3} value={value} onChange={event => onValueChange(event.target.value)}
          placeholder={t("pipeline.gallery.describePlaceholder")}
          className="min-h-0 resize-none rounded-none border-0 bg-transparent p-0 text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
          style={{ color: "var(--ink-primary)", lineHeight: "21px" }}
          onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); } }} />
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex h-7 items-center gap-2 rounded-lg px-2 text-xs" style={{ background: chrome.chip, color: dataset ? "var(--ink-muted)" : "var(--ink-dim)" }}>
            <Database size={12} aria-hidden="true" />
            {dataset ? t("pipeline.gallery.datasetChip", { dataset: dataset.filename, rows: new Intl.NumberFormat(locale).format(dataset.rows) }) : t("pipeline.gallery.noDatasetChip")}
          </span>
          <span className="flex-1" />
          <button type="button" className="hitl-focusable inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            style={{ background: "var(--electric)", color: "var(--surface-0)" }} disabled={blocked} aria-disabled={blocked} aria-busy={busy || undefined} aria-describedby={empty ? `${id}-hint` : undefined}
            title={empty ? t("pipeline.gallery.quoEmpty") : undefined} onClick={submit}>
            {busy && <QuoTypingDots color="var(--surface-0)" />}
            {busy ? t("pipeline.gallery.quoCtaBusy") : t("pipeline.gallery.quoCta")}
          </button>
        </div>
        {empty && <p id={`${id}-hint`} className="m-0 text-xs text-[var(--ink-dim)]">{t("pipeline.gallery.quoEmpty")}</p>}
      </div>
    </section>
  );
}
