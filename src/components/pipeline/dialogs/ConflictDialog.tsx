"use client";

import { useId, useMemo, useRef, useSyncExternalStore, type RefObject } from "react";
import { GitCompare, TriangleAlert } from "lucide-react";
import { DiffView } from "@/components/agent/cockpit/DiffView";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useT } from "@/lib/i18n";
import type { ConflictPayload } from "@/lib/pipeline/contracts";
import { chrome } from "@/lib/ui/chrome";
import { usePipelineStore, type ConflictChoice, type PipelineState } from "@/stores/pipeline";

/** Fail closed before DiffView's effect runs, including while the diff is collapsed (D-115).
 * Matches DiffView's wire-shape check; the shared renderer remains the only diff interpreter. */
function readableConflict(payload: ConflictPayload): boolean {
  const sections: unknown = payload.diff_sections;
  return Array.isArray(sections) && sections.length > 0 && sections.every(section => {
    if (!section || typeof section !== "object") return false;
    const s = section as Record<string, unknown>;
    return typeof s.id === "string" && ["changed", "unchanged", "added", "removed"].includes(s.status as string) && typeof s.diff === "string" &&
      (s.added == null || typeof s.added === "number") && (s.removed == null || typeof s.removed === "number") &&
      (s.fullContent == null || typeof s.fullContent === "string");
  });
}

export interface ConflictDialogState {
  open: boolean;
  name: string;
  conflict?: ConflictPayload;
  expanded: boolean;
  unreadable: boolean;
  confirmReload: boolean;
  busy: boolean;
}

/** One controller per mounted dialog. A new 409 replaces its payload, retaining the expanded diff. */
export function createConflictController(store: typeof usePipelineStore) {
  let dismissed: ConflictPayload | undefined;
  let payload: ConflictPayload | undefined;
  let docId: string | undefined;
  let expanded = false;
  let unreadable = false;
  let confirmReload = false;
  let busy = false;
  let previousSource: PipelineState | undefined;
  let snapshot: ConflictDialogState;
  const listeners = new Set<() => void>();
  const notify = () => { previousSource = undefined; listeners.forEach(listener => listener()); };
  const getSnapshot = () => {
    const source = store.getState();
    if (previousSource === source) return snapshot;
    if (source.doc?.doc_id !== docId) {
      docId = source.doc?.doc_id;
      dismissed = undefined; expanded = false; confirmReload = false;
    }
    if (source.save.conflict !== payload) {
      payload = source.save.conflict;
      unreadable = false; confirmReload = false;
    }
    previousSource = source;
    snapshot = { open: Boolean(source.doc && payload && payload !== dismissed && (source.save.state === "conflict" || (busy && source.save.state === "saving"))), name: source.doc?.name ?? "", conflict: payload, expanded, unreadable: unreadable || Boolean(payload && !readableConflict(payload)), confirmReload, busy };
    return snapshot;
  };
  const controller = {
    getSnapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      const unsubscribe = store.subscribe(listener);
      return () => { listeners.delete(listener); unsubscribe(); };
    },
    toggleDiff() { expanded = !expanded; notify(); },
    markUnreadable(forPayload: ConflictPayload) { if (getSnapshot().conflict === forPayload && !unreadable) { unreadable = true; notify(); } },
    async keepEditing() {
      dismissed = getSnapshot().conflict;
      confirmReload = false;
      await store.getState().setConflictChoice("keep");
      notify();
    },
    requestReload() { if (!busy) { confirmReload = true; notify(); } },
    cancelReload() { confirmReload = false; notify(); },
    async choose(choice: Exclude<ConflictChoice, "keep">, copyName?: string, label?: string) {
      const current = getSnapshot();
      if (!current.open || busy || ((choice === "saveOnTop" || choice === "saveCopy") && current.unreadable)) return;
      if (choice === "reload" && !confirmReload) { controller.requestReload(); return; }
      busy = true; notify();
      try { await store.getState().setConflictChoice(choice, { copyName, label }); }
      finally { busy = false; confirmReload = false; notify(); }
    },
  };
  return controller;
}

export interface ConflictDialogContentProps {
  state: ConflictDialogState;
  controller: ReturnType<typeof createConflictController>;
  titleId: string;
  titleRef?: RefObject<HTMLHeadingElement | null>;
}

export function ConflictDialogContent({ state, controller, titleId, titleRef }: ConflictDialogContentProps) {
  const t = useT();
  const diffId = useId();
  const payload = state.conflict;
  if (!payload) return null;
  const origin = payload.origin === "usuario" ? t("pipeline.conflict.originUser") : payload.origin === "quo" ? t("pipeline.conflict.originQuo") : t("pipeline.conflict.originMcp", { agent: payload.origin.slice(4) });
  const normal = "h-9 rounded-lg border border-[var(--border)] px-3 text-sm text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-[var(--electric)] disabled:opacity-50";
  const ghost = "h-9 rounded-lg px-3 text-sm focus-visible:outline-2 focus-visible:outline-[var(--electric)] disabled:opacity-50";
  const reloadLabel = t("pipeline.conflict.reloadTheirs", { theirs: payload.current_version });
  return <div className="flex min-h-0 flex-col gap-4" aria-busy={state.busy}>
    <div className="flex items-start gap-3">
      <TriangleAlert size={20} className="shrink-0 text-[var(--warning)]" aria-hidden="true" />
      <h2 id={titleId} ref={titleRef} tabIndex={-1} autoFocus className="m-0 text-base font-semibold text-[var(--ink-primary)] outline-none">{t("pipeline.conflict.title", { name: state.name })}</h2>
    </div>
    <p id={`${titleId}-body`} className="m-0 text-sm text-[var(--ink-muted)]">{t("pipeline.conflict.body", { origin, theirs: payload.current_version, base: payload.base_version })}</p>
    <button type="button" data-action="diff" className={`${normal} inline-flex items-center gap-2 self-start`} aria-expanded={state.expanded} aria-controls={diffId} onClick={() => controller.toggleDiff()}><GitCompare size={16} aria-hidden="true" />{t(state.expanded ? "pipeline.conflict.hideDiff" : "pipeline.conflict.viewDiff")}</button>
    {state.unreadable && <p role="alert" className="m-0 text-sm text-[var(--error)]">{t("agent.diff.unreadable")}</p>}
    {state.expanded && <div id={diffId} className="flex max-h-[45vh] flex-col gap-2 overflow-y-auto">
      <p className="m-0 text-sm text-[var(--ink-muted)]">{t("pipeline.conflict.diffCaption", { theirs: payload.current_version })}</p>
      <DiffView sections={payload.diff_sections} mode="versions" baseLabel={`v${payload.base_version}`} nextLabel={`v${payload.current_version}`} showFullContent onUnreadable={() => controller.markUnreadable(payload)} />
    </div>}
    <div className="flex flex-wrap gap-2">
      <button type="button" data-action="saveOnTop" className={`${normal} bg-[var(--surface-3)] font-semibold`} disabled={state.busy || state.unreadable} onClick={() => controller.choose("saveOnTop")}>{t("pipeline.conflict.saveOnTop", { next: payload.current_version + 1 })}</button>
      <button type="button" data-action="saveCopy" className={normal} disabled={state.busy || state.unreadable} onClick={() => controller.choose("saveCopy", t("pipeline.conflict.copyName", { name: state.name }))}>{t("pipeline.conflict.saveAsCopy")}</button>
      <div className="flex flex-col gap-2">
        <button type="button" data-action="reload" className={`${ghost} text-[var(--error)]`} disabled={state.busy} aria-describedby={`${titleId}-discard`} onClick={() => controller.requestReload()}>{reloadLabel}</button>
        <span id={`${titleId}-discard`} className="text-xs text-[var(--ink-muted)]">{t("pipeline.conflict.reloadWarn")}</span>
      </div>
      <button type="button" data-action="keep" className={`${ghost} text-[var(--ink-primary)]`} disabled={state.busy} onClick={() => controller.keepEditing()}>{t("pipeline.conflict.keepEditing")}</button>
    </div>
    {state.confirmReload && <div role="alert" className="flex flex-col gap-3 rounded-lg border border-[var(--border)] p-4">
      <p className="m-0 text-sm text-[var(--ink-primary)]">{t("pipeline.conflict.reloadWarn")}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" data-action="confirmReload" className={`${ghost} text-[var(--error)]`} disabled={state.busy} onClick={() => controller.choose("reload", undefined, reloadLabel)}>{reloadLabel}</button>
        <button type="button" data-action="cancelReload" autoFocus className={normal} disabled={state.busy} onClick={() => controller.cancelReload()}>{t("pipeline.conflict.keepEditing")}</button>
      </div>
    </div>}
  </div>;
}

export function ConflictDialog() {
  const controller = useMemo(() => createConflictController(usePipelineStore), []);
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  return <Dialog open={state.open} onOpenChange={open => { if (!open) void controller.keepEditing(); }}>
    <DialogContent showCloseButton={false} initialFocus={titleRef} role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={`${titleId}-body`}
      className={`${chrome.card} max-h-[90vh] max-w-[640px] gap-4 overflow-y-auto rounded-[14px] p-6 sm:max-w-[640px]`}>
      <ConflictDialogContent state={state} controller={controller} titleId={titleId} titleRef={titleRef} />
    </DialogContent>
  </Dialog>;
}
