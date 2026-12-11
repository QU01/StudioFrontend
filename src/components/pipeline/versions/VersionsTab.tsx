"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useT } from "@/lib/i18n";
import type { DiffSection, OpenDocument, VersionEntry } from "@/lib/pipeline/contracts";
import { isPipelineLocked, usePipelineStore } from "@/stores/pipeline";
import { ConfirmDialog } from "../dialogs/ConfirmDialog";
import { VersionCard } from "./VersionCard";

type PipelineStore = typeof usePipelineStore;
export interface VersionHistoryState {
  entries: VersionEntry[];
  total: number;
  loaded: boolean;
  loading: boolean;
  error?: string;
  expanded?: number;
  sections?: DiffSection[];
  diffLoading: boolean;
  diffError?: string;
  restoreVersion?: number;
  restoring: boolean;
}

/** Async history controller shared by the mounted tab and its deterministic interaction harness. */
export function createVersionHistory(store: PipelineStore, docId: string) {
  let state: VersionHistoryState = { entries: [], total: 0, loaded: false, loading: false, diffLoading: false, restoring: false };
  const listeners = new Set<() => void>();
  let request = 0;
  let diffRequest = 0;
  const update = (patch: Partial<VersionHistoryState>) => { state = { ...state, ...patch }; listeners.forEach(listener => listener()); };
  const active = () => store.getState().doc?.doc_id === docId;
  const controller = {
    getSnapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async load(more = false) {
      if (more && state.loading) return;
      const token = ++request;
      const offset = more ? state.entries.length : 0;
      update({ loading: true, error: undefined });
      try {
        const page = await store.getState().api.listVersions(docId, offset, 20);
        if (token !== request || !active()) return;
        const entries = [...(more ? state.entries : []), ...page.items];
        update({ entries: [...new Map(entries.map(entry => [entry.version, entry])).values()].sort((a, b) => b.version - a.version), total: page.total, loaded: true, loading: false });
      } catch (error) {
        if (token === request && active()) update({ error: String(error instanceof Error ? error.message : error), loading: false });
      }
    },
    async toggleDiff(version: number) {
      const token = ++diffRequest;
      if (state.expanded === version) { update({ expanded: undefined, sections: undefined, diffLoading: false, diffError: undefined }); return; }
      update({ expanded: version, sections: undefined, diffLoading: true, diffError: undefined });
      try {
        // v1 is compared against the empty graph by the API; every other version against its predecessor.
        const sections = await store.getState().api.getVersionDiff(docId, version, version > 1 ? version - 1 : undefined);
        if (token === diffRequest && active()) update({ sections, diffLoading: false });
      } catch (error) {
        if (token === diffRequest && active()) update({ diffLoading: false, diffError: String(error instanceof Error ? error.message : error) });
      }
    },
    selectRestore(version: number) { if (active() && !state.restoring && !isPipelineLocked(store.getState())) update({ restoreVersion: version }); },
    cancelRestore() { if (!state.restoring) update({ restoreVersion: undefined }); },
    async restore() {
      const version = state.restoreVersion;
      if (version === undefined || state.restoring || !active() || isPipelineLocked(store.getState())) return;
      update({ restoring: true, error: undefined });
      try {
        await store.getState().settle();
        const current = store.getState();
        if (!active() || !current.doc || isPipelineLocked(current)) return;
        const result = await current.api.restoreVersion(docId, version, current.doc.base_version);
        if (!active()) return;
        if (result.kind === "conflict") {
          store.setState({ save: { state: "conflict", version: current.doc.base_version, conflict: result.payload } });
        } else {
          await store.getState().openDocument(docId);
          if (!active()) return;
          const saved = result.kind === "saved" ? result.entry.version : result.version;
          store.setState({ notice: { key: result.kind === "saved" ? "pipeline.save.savedToast" : "pipeline.save.noChanges", vars: { version: saved } } });
          await controller.load();
        }
        update({ restoreVersion: undefined });
      } catch (error) { if (active()) update({ error: String(error instanceof Error ? error.message : error) }); }
      finally { update({ restoring: false }); }
    },
  };
  return controller;
}

export interface VersionsTabContentProps { doc: OpenDocument; state: VersionHistoryState; history: ReturnType<typeof createVersionHistory>; locked?: boolean }
export function VersionsTabContent({ doc, state, history, locked = false }: VersionsTabContentProps) {
  const t = useT();
  return <section className="mx-auto flex w-full max-w-[960px] flex-col gap-4 bg-[var(--surface-0)] p-8" aria-busy={state.loading || state.restoring}>
    <header className="flex flex-col gap-2">
      <h2 className="m-0 text-base font-semibold text-[var(--ink-primary)]">{t("pipeline.versions.title", { name: doc.name })}</h2>
      <p className="m-0 text-sm text-[var(--ink-muted)]">{t("pipeline.versions.intro")}</p>
    </header>
    {state.error && <div role="alert" className="text-sm text-[var(--error)]">{state.error}<button type="button" className="ml-2 h-9 rounded-lg border border-[var(--border)] px-3" onClick={() => history.load()}>{t("common.retry")}</button></div>}
    {state.loaded && !state.entries.length && <p className="text-sm text-[var(--ink-muted)]">{t("pipeline.versions.empty")}</p>}
    {state.entries.map(entry => <VersionCard key={entry.version} entry={entry} isCurrent={entry.version === doc.base_version} expanded={state.expanded === entry.version} sections={state.expanded === entry.version ? state.sections : undefined} loading={state.diffLoading} error={state.diffError} restoreDisabled={state.restoring || locked}
      onViewDiff={() => history.toggleDiff(entry.version)} onRestore={() => history.selectRestore(entry.version)} />)}
    {state.loading && <p role="status" className="text-sm text-[var(--ink-muted)]">{t("common.loading")}</p>}
    {state.entries.length < state.total && <button type="button" className="h-9 self-start rounded-lg border border-[var(--border)] px-3 text-sm text-[var(--ink-primary)]" disabled={state.loading} onClick={() => history.load(true)}>{t("pipeline.versions.more")}</button>}
    <ConfirmDialog open={state.restoreVersion !== undefined && !state.restoring} kind="restore" vars={{ version: state.restoreVersion, next: doc.head_version + 1, dirty: doc.dirty }} onPrimary={() => history.restore()} onCancel={() => history.cancelRestore()} />
  </section>;
}

export function VersionsTab() {
  const doc = usePipelineStore(s => s.doc);
  const api = usePipelineStore(s => s.api);
  const locked = usePipelineStore(isPipelineLocked);
  const docId = doc?.doc_id;
  const head = doc?.head_version;
  const history = useMemo(() => createVersionHistory(usePipelineStore, docId ?? ""), [api, docId]);
  const state = useSyncExternalStore(history.subscribe, history.getSnapshot, history.getSnapshot);
  useEffect(() => { if (docId) void history.load(); }, [history, docId, head]);
  return doc ? <VersionsTabContent doc={doc} state={state} history={history} locked={locked} /> : null;
}
