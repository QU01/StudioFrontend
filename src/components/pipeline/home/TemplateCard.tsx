"use client";

import { FlaskConical } from "lucide-react";
import { StatusPill } from "@/components/shell/StatusPill";
import { useLocale, useT } from "@/lib/i18n";
import { pickL10n, specOf } from "@/lib/pipeline/catalogText";
import type { CatalogResponse, Stage, TemplateSpec } from "@/lib/pipeline/contracts";
import { chrome } from "@/lib/ui/chrome";
import { usePipelineStore } from "@/stores/pipeline";
import { STAGE_COLORS } from "../stages";

export function homeDuration(seconds: number, locale: string) {
  const unit = seconds >= 3600 ? "hour" : seconds >= 60 ? "minute" : "second";
  return new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "short", maximumFractionDigits: 1 }).format(Math.max(0, seconds) / (unit === "hour" ? 3600 : unit === "minute" ? 60 : 1));
}

export interface TemplateCardProps {
  template: TemplateSpec;
  catalog?: CatalogResponse;
  onUse(sample: boolean): void;
  disabled?: boolean;
}

export function TemplateCard({ template, catalog: suppliedCatalog, onUse, disabled = false }: TemplateCardProps) {
  const t = useT();
  const { locale } = useLocale();
  const liveCatalog = usePipelineStore(s => s.catalog.data);
  const catalog = suppliedCatalog ?? liveCatalog;
  const specs = template.nodes.map(node => specOf(catalog, node.kind));
  const stage: Stage = template.category === "text" ? "prepare" : template.category === "tables" ? "data" : "physics";
  const category = t(`pipeline.gallery.${template.category === "text" ? "filterText" : template.category === "tables" ? "filterTables" : "filterPhysics"}`);
  return (
    <article className={`${chrome.card} flex flex-col gap-3 p-4`}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-2 rounded-full px-3 py-1" style={{ border: "1px solid rgba(255,255,255,0.16)" }}><span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: STAGE_COLORS[stage] }} />{category}</span>
        {template.is_new && <StatusPill tone="ok">{t("pipeline.gallery.tagNew")}</StatusPill>}
        {specs.some(spec => spec?.maturity === "beta") && <StatusPill tone="warn">{t("pipeline.gallery.includesBeta")}</StatusPill>}
        {specs.some(spec => spec?.maturity === "demo") && <StatusPill tone="neutral" dashed><FlaskConical size={12} aria-hidden="true" />{t("pipeline.gallery.includesDemo")}</StatusPill>}
        <span className="font-mono text-[var(--ink-muted)]" title={t("pipeline.gallery.durationHint")}>{t("pipeline.gallery.nodesAndTime", { nodes: new Intl.NumberFormat(locale).format(template.nodes.length), duration: homeDuration(template.estimated_duration_s, locale) })}</span>
      </div>
      <h3 className="m-0 text-base font-semibold text-[var(--ink-primary)]">{pickL10n(template.title, locale)}</h3>
      <p className="m-0 text-sm text-[var(--ink-muted)]">{pickL10n(template.description, locale)}</p>
      <div aria-label={t("pipeline.gallery.stepsAria")} className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--surface-1)] p-2">
        {template.nodes.slice(0, 5).map((node, index) => <span key={node.id} className="contents">
          {index > 0 && <span aria-hidden="true" className="text-[var(--ink-dim)]">→</span>}
          <span className="inline-flex items-center gap-2 rounded-lg bg-[var(--surface-2)] px-2 py-1 text-xs"><span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: STAGE_COLORS[specs[index]?.stage ?? stage] }} />{node.label || (specs[index] ? pickL10n(specs[index].label, locale) : node.kind)}</span>
        </span>)}
        {template.nodes.length > 5 && <span aria-hidden="true" className="text-[var(--ink-dim)]">…</span>}
      </div>
      <p className="m-0 text-xs text-[var(--ink-muted)]"><span className="text-[var(--ink-primary)]">{t("pipeline.gallery.needs")}</span>{" "}{pickL10n(template.needs, locale)}</p>
      <div className="mt-auto flex flex-wrap gap-2">
        <button type="button" disabled={disabled} onClick={() => onUse(false)} className="hitl-focusable h-10 rounded-xl border border-[var(--border)] bg-[var(--surface-3)] px-3 text-sm font-semibold disabled:opacity-50">{t("pipeline.gallery.useWithMyData")}</button>
        {template.sample_dataset && <button type="button" disabled={disabled} onClick={() => onUse(true)} className="hitl-focusable h-10 rounded-xl px-3 text-sm text-[var(--ink-muted)] disabled:opacity-50">{t("pipeline.gallery.viewWithExample")}</button>}
      </div>
    </article>
  );
}
