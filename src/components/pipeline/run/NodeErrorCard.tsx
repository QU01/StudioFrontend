"use client";

import { useId, useState } from "react";
import { Copy } from "lucide-react";
import { labelStyle } from "@/components/phy/ui";
import { useLocale, useT } from "@/lib/i18n";
import type { NodeError } from "@/lib/pipeline/contracts";
import { chrome } from "@/lib/ui/chrome";

export interface NodeErrorCardProps {
  nodeId: string;
  label: string;
  error: NodeError;
  onFixAction: (code: string) => void;
  onViewOnCanvas: () => void;
  onAskQuoFix: (text: string) => void;
}

/** SC-2: explanations and repair steps are backend text, never inferred from the code. */
export function NodeErrorCard({ nodeId, label, error, onFixAction, onViewOnCanvas, onAskQuoFix }: NodeErrorCardProps) {
  const t = useT();
  const { locale } = useLocale();
  const id = useId();
  const [copyFallback, setCopyFallback] = useState(false);
  const title = t("pipeline.run.errorTitle", { node: label });
  const message = locale === "es" ? error.message_es : error.message_en;
  const steps = locale === "es" ? error.fix_steps_es : error.fix_steps_en;
  const technical = `${error.detail}\n${t("pipeline.run.techCode", { code: error.code })}`;
  const fixKey = error.code === "FILE_NOT_FOUND" || error.code.endsWith("_FILE_MISSING")
    ? "pipeline.run.chooseFile"
    : ["REQUIRED_PARAM", "MISSING_COLUMN", "UNKNOWN_ALGORITHM"].includes(error.code) ? "pipeline.run.goToField" : null;
  const actionClass = "h-9 rounded-lg border border-[var(--border)] px-3 text-sm focus-visible:outline-2 focus-visible:outline-[var(--electric)]";
  async function copyDetail() {
    try { await navigator.clipboard.writeText(technical); setCopyFallback(false); }
    catch { setCopyFallback(true); }
  }
  return (
    <article role="alert" aria-labelledby={`${id}-title`} data-node-id={nodeId} className={`${chrome.card} flex flex-col gap-3 p-4`} style={{ borderColor: chrome.pill.err.border }}>
      <h3 id={`${id}-title`} className="text-sm font-semibold" style={{ color: chrome.pill.err.text }}>{title}</h3>
      <div className="flex flex-col gap-2">
        <h4 style={labelStyle}>{t("pipeline.run.whatHappened")}</h4>
        <p className="whitespace-pre-wrap break-words text-sm text-[var(--ink-primary)]">{error.file ? message.split(error.file).map((part, index) => <span key={index}>{index > 0 && <code className="font-mono">{error.file}</code>}{part}</span>) : message}</p>
      </div>
      <div className="flex flex-col gap-2">
        <h4 style={labelStyle}>{t("pipeline.run.howToFix")}</h4>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-[var(--ink-muted)]">{steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
      </div>
      <div className="flex flex-wrap gap-2">
        {fixKey && <button type="button" className={`${actionClass} bg-[var(--surface-1)] text-[var(--ink-primary)]`} onClick={() => onFixAction(error.code)}>{t(fixKey)}</button>}
        <button type="button" className={`${actionClass} text-[var(--ink-primary)]`} onClick={onViewOnCanvas}>{t("pipeline.run.viewOnCanvas")}</button>
        <button type="button" className={`${actionClass} text-[var(--cyan)]`} style={{ borderColor: "var(--cyan)" }} onClick={() => onAskQuoFix([t("pipeline.run.quoFix"), title, message, ...steps, technical].join("\n"))}>{t("pipeline.run.quoFix")}</button>
      </div>
      <details className="text-xs text-[var(--ink-muted)]">
        <summary className="cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-[var(--electric)]">{t("pipeline.run.techDetail")}</summary>
        <div className="mt-2 flex items-start gap-2">
          {copyFallback ? <textarea readOnly autoFocus aria-label={t("pipeline.run.copyDetail")} value={technical} onFocus={event => event.currentTarget.select()} className="min-w-0 flex-1 overflow-auto bg-[var(--surface-0)] p-3 text-xs" style={{ maxHeight: "45vh", height: "45vh", fontFamily: "var(--quasar-font-mono)" }} /> : <pre className="min-w-0 flex-1 overflow-auto bg-[var(--surface-0)] p-3 text-xs" style={{ maxHeight: "45vh", fontFamily: "var(--quasar-font-mono)" }}>{technical}</pre>}
          <button type="button" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] focus-visible:outline-2 focus-visible:outline-[var(--electric)]" aria-label={t("pipeline.run.copyDetail")} title={t("pipeline.run.copyDetail")} onClick={copyDetail}><Copy size={14} aria-hidden="true" /></button>
        </div>
      </details>
    </article>
  );
}
