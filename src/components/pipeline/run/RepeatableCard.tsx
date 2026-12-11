"use client";

import { useId } from "react";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { Notice } from "@/components/phy/ui";
import { StatusPill } from "@/components/shell/StatusPill";
import { useLocale, useT } from "@/lib/i18n";
import type { RunManifest } from "@/lib/pipeline/contracts";
import { chrome } from "@/lib/ui/chrome";
import { DemoRunBadge } from "./DemoRunBadge";

export interface RepeatableCardProps { manifest: RunManifest; onRepeat: () => void }
const shortHash = (hash: string) => hash.length > 8 ? `${hash.slice(0, 4)}…${hash.slice(-3)}` : hash;

/** D-217/218: backend reproducibility is the only repeat gate; Demo never gates a run. */
export function RepeatableCard({ manifest, onRepeat }: RepeatableCardProps) {
  const t = useT();
  const { locale } = useLocale();
  const id = useId();
  const dataset = manifest.dataset;
  const reproducible = !dataset || dataset.reproducible === "yes";
  const reason = reproducible ? "" : t(dataset.reproducible === "changed" ? "pipeline.run.notReproducibleChanged" : "pipeline.run.notReproducibleMissing");
  const bytes = dataset?.size ?? 0;
  const unit = bytes >= 1e9 ? "GB" : bytes >= 1e6 ? "MB" : bytes >= 1e3 ? "kB" : "B";
  const divisor = unit === "GB" ? 1e9 : unit === "MB" ? 1e6 : unit === "kB" ? 1e3 : 1;
  const size = `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(bytes / divisor)} ${unit}`;
  const Icon = reproducible ? CircleCheck : TriangleAlert;
  const graph = t(manifest.draft ? "pipeline.run.graphDraft" : "pipeline.run.graphVersion", { version: manifest.version ?? manifest.base_version, hash: shortHash(manifest.graph_sha256) });
  return (
    <section aria-labelledby={`${id}-title`} className={`${chrome.card} flex flex-col gap-3 p-4`}>
      <h3 id={`${id}-title`} className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]"><Icon size={16} aria-hidden="true" style={{ color: reproducible ? chrome.pill.ok.text : chrome.pill.warn.text }} />{t(reproducible ? "pipeline.run.repeatableTitle" : "pipeline.run.notRepeatableTitle")}</h3>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-xs [&_dt]:text-[var(--ink-muted)] [&_dd]:break-words [&_dd]:font-mono [&_dd]:text-[var(--ink-primary)]">
        <dt>{t("pipeline.run.graph")}</dt><dd title={manifest.graph_sha256}>{graph}</dd>
        {dataset && <><dt>{t("pipeline.run.dataset")}</dt><dd title={`${dataset.path}\n${dataset.sha256}`}>{t(dataset.copied ? "pipeline.run.datasetCopied" : "pipeline.run.datasetNotCopied", { file: dataset.filename, hash: shortHash(dataset.sha256), size })}</dd></>}
        <dt>{t("pipeline.run.seed")}</dt><dd>{manifest.seed}</dd>
        <dt>{t("pipeline.run.engine")}</dt><dd>{manifest.torch_version ? t("pipeline.run.engineLine", { app: manifest.app_version, torch: manifest.torch_version }) : `Quasar ${manifest.app_version}`}<span className="block text-[var(--ink-muted)]">{manifest.engine_version}</span></dd>
      </dl>
      {manifest.beta_nodes.length > 0 && !manifest.con_nodos_demo && <div className="[&>span]:w-full"><StatusPill tone="warn">{t(manifest.beta_nodes.length === 1 ? "pipeline.run.betaOnlyOne" : "pipeline.run.betaOnlyOther", { count: manifest.beta_nodes.length })}</StatusPill></div>}
      {manifest.con_nodos_demo && <DemoRunBadge nodes={manifest.demo_nodes} />}
      {!reproducible && dataset && <div id={`${id}-reason`}><Notice tone="warn"><div className="flex flex-col gap-2"><p className="font-semibold">{reason}</p><p className="break-words">{t(dataset.reproducible === "changed" ? "pipeline.run.notReproducibleChangedBody" : "pipeline.run.notReproducibleMissingBody", { path: dataset.path, hash: dataset.sha256 })}</p>{dataset.reproducible === "missing" && <p className="break-all font-mono text-xs">{dataset.sha256}</p>}</div></Notice></div>}
      <button type="button" aria-disabled={!reproducible} aria-describedby={reproducible ? undefined : `${id}-reason`} title={reproducible ? t("pipeline.run.repeatHint", { version: manifest.version ?? manifest.base_version }) : t("pipeline.run.repeatBlocked", { reason })} onClick={() => { if (reproducible) onRepeat(); }} className="h-9 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] px-3 text-sm text-[var(--ink-primary)] aria-disabled:cursor-not-allowed aria-disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[var(--electric)]">{t("pipeline.run.repeat")}</button>
    </section>
  );
}
