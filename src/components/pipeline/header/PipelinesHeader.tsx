"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { LoaderCircle, Play, Redo2, Save, Square, Undo2 } from "lucide-react";
import { ModuleHeader } from "@/components/shell/ModuleHeader";
import { ModuleTabs } from "@/components/shell/ModuleTabs";
import { StatusPill } from "@/components/shell/StatusPill";
import { ConfirmDialog } from "@/components/pipeline/dialogs/ConfirmDialog";
import { PipelineMenu } from "@/components/pipeline/header/PipelineMenu";
import { formatDuration } from "@/components/pipeline/nodes/PipelineNode";
import { ProblemsPopover } from "@/components/pipeline/problems/ProblemsPopover";
import { translate, useLocale, useT, type Locale, type Translate } from "@/lib/i18n";
import { pickL10n, specOf } from "@/lib/pipeline/catalogText";
import { isRunActive, isTerminalNode, isTerminalRun } from "@/lib/pipeline/runReducer";
import { newOpId } from "@/lib/pipeline/undo";
import { mergeIssues } from "@/lib/pipeline/validation";
import { usePipelineStore, type PipelineTab, type SaveInfo } from "@/stores/pipeline";

export interface HeaderRunProgress {
  current: number;
  total: number;
  elapsedMs: number;
  stopping: boolean;
}

export interface HeaderTerminal {
  status: "success" | "error" | "stopped" | "interrupted";
  failedNode?: string;
  durationMs?: number;
}

export interface PipelinesHeaderModel {
  /** Null means no pipeline is open: the module header hides its pipeline button. */
  docName: string | null;
  tab: PipelineTab;
  save: SaveInfo;
  runCount?: number;
  issueCount: number;
  graphEmpty: boolean;
  running?: HeaderRunProgress;
  terminal?: HeaderTerminal;
  undoLabel?: string | null;
  redoLabel?: string | null;
  /** Injected clock so the harness can assert relative times. */
  now?: number;
}

export interface HeaderStatus {
  tone: "ok" | "err" | "warn" | "info" | "neutral";
  text: string;
  asButton: boolean;
  ariaLive?: "polite";
}

export type SaveTone = "muted" | "warning" | "error";

export interface SaveLineState {
  text: string;
  tone: SaveTone;
  retry: boolean;
}

/** S1 line under the pipeline name: it says what the server really did, never what the user hopes. */
export function saveLine(save: SaveInfo, locale: Locale, now = Date.now()): SaveLineState {
  switch (save.state) {
    case "new":
      return { text: translate(locale, "pipeline.save.new"), tone: "muted", retry: false };
    case "dirty":
      return { text: translate(locale, "pipeline.save.dirty", { version: save.version }), tone: "warning", retry: false };
    case "saving":
      return { text: translate(locale, "pipeline.save.saving"), tone: "muted", retry: false };
    case "error":
      return { text: translate(locale, "pipeline.save.error"), tone: "error", retry: true };
    case "conflict":
      return { text: translate(locale, "pipeline.save.conflict"), tone: "warning", retry: false };
    default:
      return {
        text: translate(locale, "pipeline.save.saved", {
          version: save.version,
          ago: relativeTime(save.savedAt ?? now, now, locale),
        }),
        tone: "muted",
        retry: false,
      };
  }
}

function relativeTime(at: number, now: number, locale: Locale): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (seconds < 60) return relative.format(-seconds, "second");
  if (seconds < 3600) return relative.format(-Math.floor(seconds / 60), "minute");
  if (seconds < 86_400) return relative.format(-Math.floor(seconds / 3600), "hour");
  return relative.format(-Math.floor(seconds / 86_400), "day");
}

export interface SaveStatusLineProps {
  save: SaveInfo;
  locale: Locale;
  now?: number;
  onRetry?: () => void;
}

/** The six save states; «Reintentar» stays a real button even inside the pipeline menu. */
export function SaveStatusLine({ save, locale, now = Date.now(), onRetry }: SaveStatusLineProps) {
  const line = saveLine(save, locale, now);
  const color = line.tone === "error" ? "var(--error)" : line.tone === "warning" ? "var(--warning)" : "var(--ink-muted)";
  const [head, tail] = line.text.split(" · ");
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs" style={{ color }}>
      {line.tone === "warning" && <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-current" />}
      {line.retry && tail ? (
        <>
          {head}
          {" · "}
          <button type="button" onClick={onRetry} className="underline underline-offset-2"
            style={{ padding: 0, border: "none", background: "transparent", color: "inherit", fontSize: "inherit", cursor: "pointer" }}>
            {tail}
          </button>
        </>
      ) : line.text}
    </span>
  );
}

export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** S1/S7/S8 pill: the graph is valid, has problems, is running, failed, stopped or the canvas is empty. */
export function headerStatus(model: PipelinesHeaderModel, t: Translate, locale: Locale): HeaderStatus {
  if (model.running) {
    return {
      tone: "info",
      text: t("pipeline.status.running", {
        current: model.running.current,
        total: model.running.total,
        elapsed: formatElapsed(model.running.elapsedMs),
      }),
      asButton: false,
      ariaLive: "polite",
    };
  }
  if (model.issueCount > 0) {
    return {
      tone: "warn",
      text: model.issueCount === 1
        ? t("pipeline.count.problemsOne")
        : t("pipeline.count.problemsOther", { count: model.issueCount }),
      asButton: true,
    };
  }
  if (model.graphEmpty) return { tone: "neutral", text: t("pipeline.status.empty"), asButton: false };
  if (model.terminal) {
    switch (model.terminal.status) {
      case "success":
        return { tone: "ok", text: t("pipeline.status.succeeded", { duration: formatDuration(model.terminal.durationMs ?? 0, locale) }), asButton: false };
      case "error":
        return { tone: "err", text: t("pipeline.status.failedAt", { node: model.terminal.failedNode ?? "" }), asButton: false };
      case "stopped":
        return { tone: "neutral", text: t("pipeline.status.stopped"), asButton: false };
      default:
        return { tone: "warn", text: t("pipeline.status.interrupted"), asButton: false };
    }
  }
  return { tone: "ok", text: t("pipeline.status.valid"), asButton: false };
}

export interface PipelinesHeaderViewProps {
  model: PipelinesHeaderModel;
  /** The pipeline button + menu (hidden on Plantillas and with no document open). */
  menu?: ReactNode;
  onTabChange: (tab: PipelineTab) => void;
  onSave: () => void;
  onRun: (anchor: Element | null) => void;
  onStop: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenProblems: (anchor: Element | null) => void;
}

const UNDO_BUTTON = "inline-flex h-10 w-10 items-center justify-center rounded-xl border text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]";
const NEUTRAL_BORDER = "1px solid rgba(255,255,255,0.10)";

/** S1 header over `ModuleHeader`: title, tabs, save state, undo/redo, Guardar, Ejecutar and Detener. */
export function PipelinesHeaderView({
  model, menu, onTabChange, onSave, onRun, onStop, onUndo, onRedo, onOpenProblems,
}: PipelinesHeaderViewProps) {
  const t = useT();
  const { locale } = useLocale();
  const status = headerStatus(model, t, locale);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const blocked = model.issueCount > 0;
  const showGroup = model.tab !== "templates";
  const showCanvasActions = model.tab === "canvas" || model.tab === "versions";
  const undoAria = model.undoLabel
    ? t("pipeline.header.undoNamed", { action: model.undoLabel })
    : t("pipeline.header.nothingToUndo");
  const redoAria = model.redoLabel ? t("pipeline.header.redo") : t("pipeline.header.nothingToRedo");

  return (
    <ModuleHeader title={t("pipeline.header.title")} subtitle={t("pipeline.header.tagline")}>
      {showGroup && model.docName !== null ? menu : null}
      <ModuleTabs
        ariaLabel={t("pipeline.header.tabsAria")}
        active={model.tab}
        onChange={id => onTabChange(id as PipelineTab)}
        tabs={[
          { id: "canvas", label: t("pipeline.header.tabCanvas") },
          { id: "runs", label: t("pipeline.header.tabRuns"), ...(model.runCount === undefined ? {} : { count: model.runCount }) },
          { id: "versions", label: t("pipeline.header.tabVersions") },
          { id: "templates", label: t("pipeline.header.tabTemplates") },
        ]}
      />
      {showGroup && (
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <span ref={pillRef} data-problems-pill={status.asButton ? "true" : undefined}>
            <StatusPill
              tone={status.tone}
              as={status.asButton ? "button" : "span"}
              onClick={status.asButton ? () => onOpenProblems(pillRef.current) : undefined}
              ariaLive={status.ariaLive}
            >
              {status.text}
            </StatusPill>
          </span>

          <div className="flex items-center gap-2">
            <button type="button" aria-label={undoAria} title={undoAria}
              aria-disabled={model.undoLabel ? undefined : true} onClick={onUndo}
              className={UNDO_BUTTON} style={{ background: "transparent", borderColor: "var(--border)", opacity: model.undoLabel ? 1 : 0.45 }}>
              <Undo2 size={16} aria-hidden="true" data-icon="Undo2" />
            </button>
            <button type="button" aria-label={redoAria} title={redoAria}
              aria-disabled={model.redoLabel ? undefined : true} onClick={onRedo}
              className={UNDO_BUTTON} style={{ background: "transparent", borderColor: "var(--border)", opacity: model.redoLabel ? 1 : 0.45 }}>
              <Redo2 size={16} aria-hidden="true" data-icon="Redo2" />
            </button>
          </div>

          {showCanvasActions && (
            <button type="button" onClick={onSave} aria-label={t("pipeline.header.saveVersionHint")} title={t("pipeline.header.saveVersionHint")}
              className={UNDO_BUTTON} style={{ background: "var(--surface-3)", borderColor: NEUTRAL_BORDER }}>
              <Save size={16} aria-hidden="true" data-icon="Save" />
            </button>
          )}

          {showCanvasActions && (
            <button type="button" data-cta="run" aria-disabled={blocked ? true : undefined} onClick={event => onRun(event.currentTarget)}
              className="inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
              style={blocked
                ? { background: "var(--surface-3)", border: `1px solid ${NEUTRAL_BORDER}`, color: "var(--ink-dim)", cursor: "not-allowed" }
                : { background: "var(--electric)", border: "1px solid var(--electric)", color: "var(--surface-0)" }}>
              <Play size={14} aria-hidden="true" data-icon="Play" />
              {t("pipeline.header.run")}
              <span className="font-mono text-xs opacity-60">{t("pipeline.header.runShortcut")}</span>
            </button>
          )}

          {model.tab === "runs" && model.running && (
            <button type="button" data-cta="stop" onClick={onStop} disabled={model.running.stopping}
              className="inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
              style={{ background: "var(--surface-3)", border: `1px solid ${NEUTRAL_BORDER}` }}>
              {model.running.stopping
                ? <LoaderCircle size={14} aria-hidden="true" data-icon="LoaderCircle" className="motion-safe:animate-spin" />
                : <Square size={14} aria-hidden="true" data-icon="Square" />}
              {model.running.stopping ? t("pipeline.header.stopping") : t("pipeline.header.stop")}
            </button>
          )}
        </div>
      )}
    </ModuleHeader>
  );
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), active ? 1000 : 30_000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

export interface PipelinesHeaderProps {
  onSave?: () => void;
  onRun?: () => void;
  /** Module shortcuts and 422 responses request the same pill-anchored S7 list as a header click. */
  problemsRequest?: number;
  onOpenOther?: () => void;
  onAutoML?: () => void;
  onPublish?: () => void;
  /** S7 «Ir al nodo» also frames the node on the canvas. */
  onFocusNode?: (nodeId: string) => void;
}

/** Connected header: resolves the store into the S1 model and owns the problems/clear dialogs. */
export function PipelinesHeader({ onSave, onRun, problemsRequest = 0, onOpenOther, onAutoML, onPublish, onFocusNode }: PipelinesHeaderProps = {}) {
  const t = useT();
  const { locale } = useLocale();
  const doc = usePipelineStore(s => s.doc);
  const save = usePipelineStore(s => s.save);
  const tab = usePipelineStore(s => s.tab);
  const graph = usePipelineStore(s => s.graph);
  const catalog = usePipelineStore(s => s.catalog.data);
  const issues = usePipelineStore(s => s.issues);
  const run = usePipelineStore(s => s.run);
  const undo = usePipelineStore(s => s.undo);
  const redo = usePipelineStore(s => s.redo);
  const setTab = usePipelineStore(s => s.setTab);
  const saveVersion = usePipelineStore(s => s.saveVersion);
  const performUndo = usePipelineStore(s => s.performUndo);
  const performRedo = usePipelineStore(s => s.performRedo);
  const startRun = usePipelineStore(s => s.startRun);
  const stopRun = usePipelineStore(s => s.stopRun);
  const applyUserOps = usePipelineStore(s => s.applyUserOps);
  const api = usePipelineStore(s => s.api);

  const [anchor, setAnchor] = useState<Element | null>(null);
  const [problemsOpen, setProblemsOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [runCount, setRunCount] = useState<number | undefined>(undefined);
  const active = isRunActive(run);
  const now = useNow(active);

  useEffect(() => {
    if (problemsRequest === 0) return;
    setAnchor(document.querySelector("[data-problems-pill]"));
    setProblemsOpen(true);
  }, [problemsRequest]);

  const issueCount = mergeIssues(issues.client, issues.server).length;
  const total = Object.keys(run.nodes).length;
  const current = Object.values(run.nodes).filter(node => isTerminalNode(node.status)).length;
  const failedId = Object.entries(run.nodes).find(([, node]) => node.status === "error")?.[0];
  const failedGraphNode = failedId ? graph.nodes.find(node => node.id === failedId) : undefined;
  const failedSpec = failedGraphNode ? specOf(catalog, failedGraphNode.kind) : undefined;
  const failedNode = failedGraphNode
    ? failedGraphNode.label?.trim() || (failedSpec ? pickL10n(failedSpec.label, locale) : failedGraphNode.id)
    : undefined;

  useEffect(() => {
    const docId = doc?.doc_id;
    if (!docId) {
      setRunCount(undefined);
      return;
    }
    let alive = true;
    api.listRuns(docId)
      .then(runs => { if (alive) setRunCount(runs.length); })
      .catch(() => { if (alive) setRunCount(undefined); });
    return () => { alive = false; };
  }, [api, doc?.doc_id, run.runId, run.status]);

  const lastUndo = undo[undo.length - 1];
  const model: PipelinesHeaderModel = {
    docName: doc ? doc.name : null,
    tab,
    save,
    ...(runCount === undefined ? {} : { runCount }),
    issueCount,
    graphEmpty: graph.nodes.length === 0 && graph.edges.length === 0,
    ...(active ? { running: { current, total, elapsedMs: run.startedAtMs ? now - run.startedAtMs : 0, stopping: run.stopping } } : {}),
    ...(run.status && isTerminalRun(run.status) ? {
      terminal: {
        status: run.status as HeaderTerminal["status"],
        ...(failedNode ? { failedNode } : {}),
        ...(run.finishedMs !== undefined
          ? { durationMs: run.finishedMs }
          : run.manifest?.duration_ms !== undefined ? { durationMs: run.manifest.duration_ms } : {}),
      },
    } : {}),
    undoLabel: lastUndo ? (lastUndo.labelKey ? t(lastUndo.labelKey) : lastUndo.label) : null,
    redoLabel: redo.length ? t("pipeline.header.redo") : null,
    now,
  };

  function openProblems(element: Element | null) {
    setAnchor(element);
    setProblemsOpen(true);
  }

  async function clearCanvas() {
    await applyUserOps(
      [{ op: "replace_graph", op_id: newOpId("clear"), graph: { nodes: [], edges: [] }, reason: "clear" }],
      t("pipeline.header.menuClear"),
    );
  }

  const menu = doc ? (
    <PipelineMenu
      name={doc.name}
      disabled={active}
      saveLine={<SaveStatusLine save={save} locale={locale} now={now} onRetry={() => { void saveVersion(); }} />}
      onOpenOther={() => { if (onOpenOther) onOpenOther(); else setTab("templates"); }}
      onAutoML={onAutoML}
      onPublish={onPublish}
      onClear={() => setClearOpen(true)}
    />
  ) : undefined;

  return (
    <>
      <PipelinesHeaderView
        model={model}
        menu={menu}
        onTabChange={setTab}
        onSave={onSave ?? (() => { void saveVersion(); })}
        onRun={element => { if (issueCount > 0) openProblems(document.querySelector("[data-problems-pill]") ?? element); else if (onRun) onRun(); else void startRun(); }}
        onStop={() => { void stopRun(); }}
        onUndo={() => { void performUndo(); }}
        onRedo={() => { void performRedo(); }}
        onOpenProblems={openProblems}
      />
      <ProblemsPopover open={problemsOpen} onOpenChange={setProblemsOpen} anchor={anchor} onFocusNode={onFocusNode} />
      <ConfirmDialog
        kind="clear"
        open={clearOpen}
        vars={{ nodes: graph.nodes.length, edges: graph.edges.length }}
        onPrimary={() => { setClearOpen(false); void clearCanvas(); }}
        onCancel={() => setClearOpen(false)}
      />
    </>
  );
}
