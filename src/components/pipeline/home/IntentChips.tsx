"use client";

import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n";
import { chrome } from "@/lib/ui/chrome";
import { usePipelineStore } from "@/stores/pipeline";
import type { ActiveDataset } from "./HomeHero";

export async function createBlankPipeline(dataset: ActiveDataset) {
  const store = usePipelineStore.getState();
  const doc = await store.createDocument({ graph: { nodes: [{ id: "source", kind: "dataSource", params: dataset ? { dataset: "active" } : {}, position: { x: 0, y: 0 } }], edges: [] } });
  store.requestOpen("canvas", doc.doc_id);
  return doc;
}

type BlankKey = { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; repeat: boolean; target: unknown; preventDefault(): void };
export function handleBlankShortcut(event: BlankKey, electron: boolean, open: () => void) {
  const target = event.target as { tagName?: string; isContentEditable?: boolean } | null;
  if (!electron || !event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.repeat || event.key.toLowerCase() !== "n" || target?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "")) return;
  event.preventDefault(); open();
}

export interface IntentChipsProps {
  onIntent(text: string): void;
  onBlank?(): void;
}

export function IntentChips({ onIntent, onBlank }: IntentChipsProps) {
  const t = useT();
  const [electron, setElectron] = useState(false);
  const open = onBlank ?? (() => {
    void usePipelineStore.getState().api.getActiveDataset().then(createBlankPipeline).catch(error => {
      usePipelineStore.setState({ notice: { key: "pipeline.gallery.mineError" } });
      console.error(error);
    });
  });
  useEffect(() => {
    setElectron(Boolean(window.__quasar__));
    const key = (event: KeyboardEvent) => handleBlankShortcut(event, Boolean(window.__quasar__), open);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {(["intentPredict", "intentCluster", "intentSurrogate"] as const).map(key => <button key={key} data-intent={key} type="button" onClick={() => onIntent(t(`pipeline.gallery.${key}`))}
        className="hitl-focusable h-8 rounded-full px-3 text-xs text-[var(--ink-muted)]" style={{ background: chrome.aside, border: `1px solid ${chrome.composerLine}` }}>{t(`pipeline.gallery.${key}`)}</button>)}
      <button type="button" data-action="blank" onClick={open} title={electron ? t("pipeline.gallery.blankShortcut") : undefined} className="hitl-focusable h-8 rounded-full px-3 text-xs text-[var(--ink-muted)]"
        style={{ background: chrome.aside, border: "1px dashed rgba(255,255,255,0.16)" }}>{t("pipeline.gallery.blank")}</button>
    </div>
  );
}
