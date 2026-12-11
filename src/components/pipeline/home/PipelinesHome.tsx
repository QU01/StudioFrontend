"use client";

import { useEffect, useState } from "react";
import { Notice } from "@/components/phy/ui";
import { Segmented } from "@/components/shell/Segmented";
import { useT } from "@/lib/i18n";
import type { PipelineApi } from "@/lib/pipeline/api";
import type { TemplateSpec } from "@/lib/pipeline/contracts";
import { usePipelineStore } from "@/stores/pipeline";
import { ConfirmDialog } from "../dialogs/ConfirmDialog";
import { HomeHero, type ActiveDataset } from "./HomeHero";
import { IntentChips, createBlankPipeline } from "./IntentChips";
import { PipelineList, type HomeLoadStatus, type LegacyPipeline, type HomePipelineItem } from "./PipelineList";
import { TemplateCard } from "./TemplateCard";

type Resource<T> = { status: HomeLoadStatus; items?: T[] };
export interface HomeResources {
  gallery: Resource<TemplateSpec>;
  list: Resource<HomePipelineItem>;
  dataset: { status: HomeLoadStatus; value: ActiveDataset };
}
const initialResources: HomeResources = { gallery: { status: "loading" }, list: { status: "loading" }, dataset: { status: "loading", value: null } };

/** Failures are independent: the user's list remains useful when the gallery is offline. */
export async function loadHomeResources(api: PipelineApi): Promise<HomeResources> {
  const [gallery, list, dataset] = await Promise.allSettled([api.listGallery(), api.listDocuments(), api.getActiveDataset()]);
  // The compact listing only carries a Demo boolean. Resolve names from the run
  // manifest for the shared badge's tooltip; retain a truthful generic badge offline.
  const items = list.status === "fulfilled" ? await Promise.all(list.value.map(async (item): Promise<HomePipelineItem> => {
    if (!item.last_run?.con_nodos_demo) return item;
    try {
      const manifest = await api.getRun(item.last_run.run_id);
      return { ...item, demo_nodes: manifest.demo_nodes };
    } catch { return item; }
  })) : undefined;
  return {
    gallery: gallery.status === "fulfilled" ? { status: "ready", items: gallery.value } : { status: "error" },
    list: list.status === "fulfilled" ? { status: "ready", items } : { status: "error" },
    dataset: dataset.status === "fulfilled" ? { status: "ready", value: dataset.value } : { status: "error", value: null },
  };
}

type PendingAction = () => Promise<unknown>;
/** A failed/conflicting save must keep the draft and the replacement dialog intact. */
export async function confirmHomeReplacement(action: PendingAction, save: boolean): Promise<boolean> {
  if (save) {
    await usePipelineStore.getState().saveVersion();
    if (usePipelineStore.getState().save.state !== "saved") return false;
  }
  await action();
  return true;
}

export function createHomeActions(options: { dataset(): ActiveDataset; confirm(action: PendingAction): void; noDataset(): void }) {
  const guard = async (action: PendingAction) => {
    const { doc, save, graph } = usePipelineStore.getState();
    const dirty = doc && (doc.dirty || save.state === "dirty" || save.state === "error" || save.state === "conflict" || save.state === "saving" || (save.state === "new" && graph.nodes.length > 0));
    if (dirty) { options.confirm(action); return; }
    return action();
  };
  return {
    useTemplate: async (template: TemplateSpec, sample: boolean) => {
      if (!sample && !options.dataset()) { options.noDataset(); return; }
      return guard(async () => {
        const store = usePipelineStore.getState();
        const doc = await store.api.instantiateTemplate(template.id, sample);
        await store.openDocument(doc.doc_id);
        store.requestOpen("canvas", doc.doc_id);
        return doc;
      });
    },
    blank: () => guard(() => createBlankPipeline(options.dataset())),
    open: (id: string) => guard(async () => { const store = usePipelineStore.getState(); await store.openDocument(id); store.requestOpen("canvas", id); }),
    legacy: (item: LegacyPipeline, open: (item: LegacyPipeline) => void) => guard(async () => open(item)),
  };
}

export interface PipelinesHomeViewProps {
  value: string;
  onValueChange(value: string): void;
  dataset: ActiveDataset;
  gallery: Resource<TemplateSpec>;
  list: Resource<HomePipelineItem>;
  filter: string;
  onFilter(filter: string): void;
  onRetryGallery(): void;
  onRetryList(): void;
  onUse(template: TemplateSpec, sample: boolean): void;
  onBlank(): void;
  onOpen(id: string): void;
  legacyItems?: LegacyPipeline[];
  onOpenLegacy?(item: LegacyPipeline): void;
  noDataset: boolean;
}

export function PipelinesHomeView(props: PipelinesHomeViewProps) {
  const t = useT();
  const filters = [{ id: "all", label: t("pipeline.gallery.filterAll") }, { id: "text", label: t("pipeline.gallery.filterText") }, { id: "tables", label: t("pipeline.gallery.filterTables") }, { id: "physics", label: t("pipeline.gallery.filterPhysics") }];
  const templates = (props.gallery.items ?? []).filter(item => props.filter === "all" || item.category === props.filter);
  return <main className="mx-auto flex w-full flex-col gap-8 overflow-x-hidden" style={{ maxWidth: 1200, padding: "64px 32px 48px" }}>
    <HomeHero value={props.value} onValueChange={props.onValueChange} dataset={props.dataset} />
    <IntentChips onIntent={props.onValueChange} onBlank={props.onBlank} />
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4"><h2 className="m-0 text-base font-semibold">{t("pipeline.gallery.templatesTitle")}</h2><Segmented ariaLabel={t("pipeline.gallery.filtersAria")} options={filters} value={props.filter} onChange={props.onFilter} size={32} mode="pressed" /></div>
      {props.noDataset && <Notice tone="info">{t("pipeline.gallery.noActiveDataset")}</Notice>}
      {props.gallery.status === "loading" ? <div aria-busy="true" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))", gap: 24 }}>{Array.from({ length: 3 }, (_, index) => <div key={index} data-skeleton="template" className="animate-pulse rounded-[14px] bg-[var(--surface-1)]" style={{ height: 240 }} />)}</div>
        : props.gallery.status === "error" ? <Notice tone="err"><div className="flex items-center gap-3">{t("pipeline.gallery.templatesError")}<button type="button" onClick={props.onRetryGallery} className="hitl-focusable h-9 rounded-lg border border-[var(--border)] px-3 text-sm">{t("pipeline.gallery.retry")}</button></div></Notice>
          : templates.length ? <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))", gap: 24 }}>{templates.map(template => <TemplateCard key={template.id} template={template} onUse={sample => props.onUse(template, sample)} />)}</div>
            : <p className="m-0 text-sm text-[var(--ink-muted)]">{t("pipeline.gallery.templatesEmptyFilter", { category: filters.find(filter => filter.id === props.filter)?.label ?? filters[0].label })}</p>}
    </section>
    <section className="flex flex-col gap-4"><h2 className="m-0 text-base font-semibold">{t("pipeline.gallery.mineTitle")}</h2><PipelineList items={props.list.items} status={props.list.status} legacyItems={props.legacyItems} onOpen={props.onOpen} onOpenLegacy={props.onOpenLegacy} onRetry={props.onRetryList} /></section>
  </main>;
}

export interface PipelinesHomeProps { legacyItems?: LegacyPipeline[]; onOpenLegacy?(item: LegacyPipeline): void }

/** App mounting lives in plans 32/48. This component uses whichever API the shell installs. */
export function PipelinesHome({ legacyItems, onOpenLegacy }: PipelinesHomeProps) {
  const api = usePipelineStore(s => s.api);
  const doc = usePipelineStore(s => s.doc);
  const [resources, setResources] = useState<HomeResources>(initialResources);
  const [value, setValue] = useState("");
  const [filter, setFilter] = useState("all");
  const [noDataset, setNoDataset] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [actionError, setActionError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const t = useT();
  useEffect(() => {
    let alive = true;
    setResources(initialResources);
    void loadHomeResources(api).then(next => { if (alive) setResources(next); });
    if (usePipelineStore.getState().catalog.status === "idle") void usePipelineStore.getState().loadCatalog();
    return () => { alive = false; };
  }, [api, reload]);
  const actions = createHomeActions({ dataset: () => resources.dataset.value, confirm: action => setPending(() => action), noDataset: () => setNoDataset(true) });
  const run = async (action: PendingAction) => {
    if (busy) return;
    setBusy(true); setActionError(false);
    try { await action(); } catch { setActionError(true); } finally { setBusy(false); }
  };
  const confirm = (save: boolean) => run(async () => {
    if (!pending) return;
    if (await confirmHomeReplacement(pending, save)) setPending(null);
    else setActionError(true);
  });
  return <>
    {actionError && <Notice tone="err">{t("pipeline.gallery.mineError")}</Notice>}
    {resources.dataset.status === "error" && <Notice tone="err"><button type="button" onClick={() => setReload(n => n + 1)} className="hitl-focusable h-9 px-3 text-sm">{t("pipeline.gallery.retry")}</button></Notice>}
    <div aria-busy={busy} inert={busy || undefined}>
      <PipelinesHomeView value={value} onValueChange={setValue} dataset={resources.dataset.value} gallery={resources.gallery} list={resources.list} filter={filter} onFilter={setFilter}
        onRetryGallery={() => setReload(n => n + 1)} onRetryList={() => setReload(n => n + 1)} onUse={(template, sample) => { void run(() => actions.useTemplate(template, sample)); }}
        onBlank={() => { void run(actions.blank); }} onOpen={id => { void run(() => actions.open(id)); }} legacyItems={legacyItems}
        onOpenLegacy={onOpenLegacy ? item => { void run(() => actions.legacy(item, onOpenLegacy)); } : undefined} noDataset={noDataset} />
    </div>
    <ConfirmDialog open={Boolean(pending)} kind="replace" vars={{ name: doc?.name }} onPrimary={() => { void confirm(true); }} onSecondary={() => { void confirm(false); }} onCancel={() => setPending(null)} />
  </>;
}
