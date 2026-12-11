"use client";

import { Notice } from "@/components/phy/ui";
import { FlaskConical } from "lucide-react";
import { StatusPill, type StatusPillProps } from "@/components/shell/StatusPill";
import { useLocale, useT } from "@/lib/i18n";
import type { Origin, PipelineListItem } from "@/lib/pipeline/contracts";
import { DemoRunBadge } from "../run/DemoRunBadge";
import { homeDuration } from "./TemplateCard";

export type HomeLoadStatus = "loading" | "ready" | "error";
export interface LegacyPipeline { remote_id: number; name: string; updated_at: string }
export type HomePipelineItem = PipelineListItem & { demo_nodes?: string[] };
type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** API supplies newest first; provenance is limited to the latest five versions. */
export function pipelineWho(origins: Origin[], t: Translate): string {
  const recent = new Set(origins.slice(0, 5));
  const you = recent.has("usuario"), quo = recent.has("quo");
  const agents = [...recent].filter(origin => origin.startsWith("mcp:")).map(origin => origin.slice(4));
  if (you && quo && agents.length) return t("pipeline.gallery.whoMany", { agent: agents.join(", ") });
  const people = [...(you ? [t("pipeline.gallery.whoYou")] : []), ...(quo ? [t("pipeline.gallery.whoQuo")] : []), ...agents];
  if (you && quo && !agents.length) return t("pipeline.gallery.whoYouAndQuo");
  return people.join(", ");
}

function editedAgo(at: string, now: number, locale: string) {
  const seconds = Math.max(0, Math.floor((now - Date.parse(at)) / 1000));
  if (!Number.isFinite(seconds)) return at;
  const [value, unit] = seconds < 60 ? [seconds, "second"] as const : seconds < 3600 ? [Math.floor(seconds / 60), "minute"] as const : seconds < 86400 ? [Math.floor(seconds / 3600), "hour"] as const : [Math.floor(seconds / 86400), "day"] as const;
  return new Intl.RelativeTimeFormat(locale, { style: "short", numeric: "always" }).format(-value, unit);
}

export interface PipelineListProps {
  items?: HomePipelineItem[];
  status: HomeLoadStatus;
  legacyItems?: LegacyPipeline[];
  onOpen(id: string): void;
  onOpenLegacy?(item: LegacyPipeline): void;
  onRetry(): void;
  now?: number;
}

export function PipelineList({ items = [], status, legacyItems = [], onOpen, onOpenLegacy, onRetry, now = Date.now() }: PipelineListProps) {
  const t = useT();
  const { locale } = useLocale();
  if (status === "loading") return <div aria-busy="true" className="flex flex-col gap-2">{Array.from({ length: 5 }, (_, index) => <div key={index} data-skeleton="pipeline-row" className="h-12 animate-pulse rounded-xl bg-[var(--surface-1)]" />)}</div>;
  if (status === "error") return <Notice tone="err"><div className="flex items-center gap-3">{t("pipeline.gallery.mineError")}<button type="button" className="hitl-focusable h-9 rounded-lg border border-[var(--border)] px-3 text-sm" onClick={onRetry}>{t("pipeline.gallery.retry")}</button></div></Notice>;
  const imported = new Set(items.map(item => item.legacy_remote_id));
  const rows = [
    ...items.map(item => ({ id: item.doc_id, name: item.name, updated_at: item.updated_at, item, legacy: undefined as LegacyPipeline | undefined })),
    ...legacyItems.filter(item => !imported.has(item.remote_id)).map(legacy => ({ id: `legacy:${legacy.remote_id}`, name: legacy.name, updated_at: legacy.updated_at, item: undefined, legacy })),
  ].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  if (!rows.length) return <p className="m-0 text-sm text-[var(--ink-muted)]">{t("pipeline.gallery.mineEmpty")}</p>;
  const lastRun = (item: HomePipelineItem) => {
    const run = item.last_run;
    let tone: StatusPillProps["tone"] = "neutral", text = t("pipeline.status.neverRun");
    if (run?.status === "success") { tone = "ok"; text = t("pipeline.status.succeeded", { duration: homeDuration((run.duration_ms ?? 0) / 1000, locale) }); }
    else if (run?.status === "error") { tone = "err"; text = t("pipeline.status.failedAt", { node: run.failed_node ?? "—" }); }
    else if (run?.status === "running" || run?.status === "queued") { tone = "info"; text = t("pipeline.node.running"); }
    else if (run?.status === "interrupted" || run?.status === "stopped") { tone = "warn"; text = t("pipeline.status.interrupted"); }
    return <div className="flex flex-wrap items-center gap-2"><StatusPill tone={tone}>{text}</StatusPill>{run?.con_nodos_demo && (item.demo_nodes?.length
      ? <DemoRunBadge nodes={item.demo_nodes} />
      : <StatusPill tone="neutral" dashed><FlaskConical size={14} aria-hidden="true" />{t("pipeline.demoRun.badge")}</StatusPill>)}</div>;
  };
  return <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
    <table className="w-full border-collapse text-left text-sm" style={{ minWidth: 680 }}>
      <thead className="bg-[var(--surface-1)] text-xs font-normal text-[var(--ink-muted)]"><tr>{["colName", "colProject", "colLastRun", "colVersion", "colEdited"].map(key => <th key={key} scope="col" className="px-4 py-3 font-normal">{t(`pipeline.gallery.${key}`)}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.id} data-pipeline={row.id} className="border-t border-[var(--border)]">
        <td className="px-4 py-3"><button type="button" disabled={Boolean(row.legacy && !onOpenLegacy)} className="hitl-focusable text-left font-semibold text-[var(--ink-primary)] underline-offset-4 hover:underline disabled:opacity-50" onClick={() => { if (row.legacy) onOpenLegacy?.(row.legacy); else onOpen(row.id); }}>{row.name}</button></td>
        <td className="px-4 py-3 text-[var(--ink-muted)]">{row.item?.project?.name ?? t("pipeline.gallery.noProject")}</td>
        <td className="px-4 py-3">{row.item ? lastRun(row.item) : <StatusPill tone="neutral">{t("pipeline.status.neverRun")}</StatusPill>}</td>
        <td className="px-4 py-3 font-mono text-xs">{row.legacy ? t("pipeline.gallery.legacyVersion") : `v${row.item?.version}`}</td>
        <td className="px-4 py-3 text-xs text-[var(--ink-muted)]"><time dateTime={row.updated_at} title={row.updated_at}>{t("pipeline.gallery.editedBy", { ago: editedAgo(row.updated_at, now, locale), who: pipelineWho(row.item?.last_origins ?? ["usuario"], t) })}</time></td>
      </tr>)}</tbody>
    </table>
  </div>;
}
