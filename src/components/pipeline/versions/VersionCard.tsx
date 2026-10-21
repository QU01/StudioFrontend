"use client";

import { useId } from "react";
import { GitCompare } from "lucide-react";
import { DiffView } from "@/components/agent/cockpit/DiffView";
import { StatusPill } from "@/components/shell/StatusPill";
import { useLocale, useT } from "@/lib/i18n";
import type { DiffSection, VersionEntry } from "@/lib/pipeline/contracts";
import { chrome } from "@/lib/ui/chrome";

export interface VersionCardProps {
  entry: VersionEntry;
  isCurrent: boolean;
  onViewDiff: () => void | Promise<void>;
  onRestore: () => void;
  expanded?: boolean;
  sections?: DiffSection[];
  loading?: boolean;
  error?: string;
  restoreDisabled?: boolean;
}

export function VersionCard({ entry, isCurrent, onViewDiff, onRestore, expanded = false, sections, loading, error, restoreDisabled }: VersionCardProps) {
  const t = useT();
  const { locale } = useLocale();
  const diffId = useId();
  const seconds = Math.max(0, Math.round((Date.now() - Date.parse(entry.created_at)) / 1000));
  const [value, unit] = seconds < 60 ? [seconds, "second"] as const : seconds < 3600 ? [Math.floor(seconds / 60), "minute"] as const : seconds < 86400 ? [Math.floor(seconds / 3600), "hour"] as const : [Math.floor(seconds / 86400), "day"] as const;
  const ago = Number.isFinite(value) ? new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-value, unit) : entry.created_at;
  const origin = entry.origin === "usuario" ? t("pipeline.versions.originUser") : entry.origin === "quo" ? t("pipeline.versions.originQuo") : t("pipeline.versions.originMcp", { agent: entry.origin.slice(4) });
  const button = "h-9 rounded-lg border border-[var(--border)] px-3 text-sm text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-[var(--electric)] disabled:opacity-50";

  return <article data-version={entry.version} className={`${chrome.card} flex flex-col gap-2 p-4`}>
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm font-semibold" style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-primary)" }}>{`v${entry.version}`}</span>
      {isCurrent && <StatusPill tone="ok">{t("pipeline.versions.current")}</StatusPill>}
      <StatusPill tone="neutral"><span style={entry.origin === "quo" ? { color: "var(--cyan)" } : undefined}>{origin}</span></StatusPill>
      <time dateTime={entry.created_at} title={entry.created_at} className="text-xs text-[var(--ink-muted)]">{ago}</time>
    </div>
    <code className="break-all text-xs text-[var(--ink-dim)]" style={{ fontFamily: "var(--quasar-font-mono)" }}>{entry.sha256}</code>
    {entry.restored_from !== undefined && <span className="text-xs text-[var(--ink-dim)]">{t("pipeline.versions.restoredFrom", { version: entry.restored_from })}</span>}
    {entry.imported && <span className="text-xs text-[var(--ink-dim)]">{t("pipeline.versions.imported")}</span>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={`${button} inline-flex items-center gap-2 bg-transparent`} aria-expanded={expanded} aria-controls={diffId} onClick={onViewDiff}><GitCompare size={16} aria-hidden="true" />{t(expanded ? "pipeline.versions.hideDiff" : "pipeline.versions.viewDiff")}</button>
      <button type="button" className={`${button} bg-[var(--surface-3)] font-semibold`} disabled={restoreDisabled} onClick={onRestore}>{t("pipeline.versions.restore")}</button>
    </div>
    {expanded && <div id={diffId} aria-busy={loading} className="flex flex-col gap-2">
      {loading && <p role="status" className="text-sm text-[var(--ink-muted)]">{t("common.loading")}</p>}
      {error && <p role="alert" className="text-sm text-[var(--error)]">{error}</p>}
      {sections && <DiffView sections={sections} mode="versions" baseLabel={`v${Math.max(0, entry.version - 1)}`} nextLabel={`v${entry.version}`} showFullContent />}
    </div>}
  </article>;
}
