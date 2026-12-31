"use client";

import { ArrowLeft, Bot, MoreHorizontal, Play, Plus, RotateCcw, Square, Undo2, X } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { StatusPill, type StatusPillProps } from "@/components/shell/StatusPill";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { agentOpenChat } from "@/lib/agent-events";
import { useT } from "@/lib/i18n";
import { notebooksApi, type KernelState } from "@/lib/notebooks";
import { useNotebook, type NotebookProblem } from "@/stores/notebook";
import { CellView, type Step } from "./CellView";
import { RepairDialog } from "./EnvPanel";
import { btn, IconButton } from "./parts";
import { useNotebookChat } from "./useNotebookChat";

const TONE: Record<KernelState, StatusPillProps["tone"]> = { off: "neutral", starting: "info", idle: "ok", busy: "warn", dead: "err" };
const KNOWN = new Set(["offline", "sin_entorno", "demasiados_kernels", "conflicto", "external_change", "save_failed", "no_existe"]);

export function NotebookEditor({ active, onBack, onOpen }: { active: boolean; onBack: () => void; onOpen: (id: string) => void }) {
  const t = useT();
  const doc = useNotebook((s) => s.doc);
  const connected = useNotebook((s) => s.connected);
  const activeId = useNotebook((s) => s.activeId);
  const editing = useNotebook((s) => s.editing);
  const problem = useNotebook((s) => s.problem);
  const canUndo = useNotebook((s) => s.trash.length > 0);
  const [repairing, setRepairing] = useState(false);
  const pendingD = useRef(0);
  useNotebookChat(active);

  const step = useCallback<Step>((id, delta, edit, create) => {
    const { doc: d, select, insert } = useNotebook.getState();
    if (create) return insert("code", id);
    const cells = d?.cells ?? [];
    const next = cells[cells.findIndex((c) => c.id === id) + delta];
    if (next) select(next.id, edit && next.type === "code", delta === 1 ? "start" : "end");
  }, []);

  // Modo orden de Jupyter: sólo con el foco en la celda, nunca mientras se escribe ni sobre un botón.
  const onKeyDown = (e: React.KeyboardEvent) => {
    const id = (e.target as HTMLElement).dataset.cell;
    const s = useNotebook.getState();
    const cells = s.doc?.cells ?? [];
    const at = cells.findIndex((c) => c.id === id);
    if (!id || s.editing || at < 0) return;
    const cell = cells[at];
    const runCell = () => void (cell.type === "code" && s.run([id]));
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    const key = e.key.toLowerCase();
    const isDoubleD = plain && key === "d" && e.timeStamp - pendingD.current < 700;
    pendingD.current = plain && key === "d" && !isDoubleD ? e.timeStamp : 0;
    if (e.key === "Enter") {
      if (e.shiftKey) {
        runCell();
        step(id, 1, false, at === cells.length - 1);
      } else if (e.ctrlKey || e.metaKey) runCell();
      else if (e.altKey) {
        runCell();
        step(id, 1, false, true);
      } else s.select(id, true);
    } else if (!plain) return;
    else if (key === "arrowup" || key === "k") step(id, -1, false);
    else if (key === "arrowdown" || key === "j") step(id, 1, false);
    else if (key === "a") s.insert("code", cells[at - 1]?.id ?? null, "", false);
    else if (key === "b") s.insert("code", id, "", false);
    else if (key === "m") s.setType(id, "markdown");
    else if (key === "y") s.setType(id, "code");
    else if (key === "z") s.undoRemove();
    else if (isDoubleD) s.remove(id);
    else return;
    e.preventDefault();
  };

  if (!doc) {
    return (
      <div className="space-y-3 p-6">
        <button type="button" className={btn.ghost} onClick={onBack}><ArrowLeft size={15} aria-hidden="true" />{t("notebooks.editor.back")}</button>
        {problem ? <Problem problem={problem} /> : <p role="status" className="px-3 text-[14px]" style={{ color: "var(--ink-dim)" }}>{t("notebooks.editor.loading")}</p>}
      </div>
    );
  }

  const { kernel } = doc;
  const { insert, run, kernel: act, clearOutputs, undoRemove } = useNotebook.getState();
  const alive = kernel.state === "idle" || kernel.state === "busy" || kernel.state === "starting";
  const dirty = doc.cells.some((c) => c.draft !== undefined);
  const save = async () => {
    await useNotebook.getState().flush();
    const { name, blob } = await notebooksApi.download(doc.id);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5" style={{ background: "#0D121A", borderBottom: "1px solid var(--border)" }}>
        <IconButton label={t("notebooks.editor.back")} onClick={onBack}><ArrowLeft size={16} /></IconButton>
        <NameField key={doc.id} name={doc.name} />
        <span role="status" className="text-xs" style={{ color: "var(--ink-dim)" }}>{t(dirty ? "notebooks.editor.saving" : "notebooks.editor.saved")}</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <StatusPill tone={TONE[kernel.state]} dot ariaLive="polite">
            {t(`notebooks.kernel.${kernel.state}`)}
            {kernel.queued ? ` · ${t("notebooks.kernel.queued", { n: kernel.queued })}` : ""}
          </StatusPill>
          {kernel.state === "busy" ? (
            <button type="button" className={btn.quiet} onClick={() => void act("interrupt")}><Square size={13} fill="currentColor" aria-hidden="true" />{t("notebooks.kernel.interrupt")}</button>
          ) : (
            <button type="button" className={btn.primary} onClick={() => void run(doc.cells.filter((c) => c.type === "code").map((c) => c.id))}><Play size={13} fill="currentColor" aria-hidden="true" />{t("notebooks.editor.runAll")}</button>
          )}
          <IconButton label={t(alive ? "notebooks.kernel.restart" : "notebooks.kernel.start")} onClick={() => void act(alive ? "restart" : "start")}><RotateCcw size={15} /></IconButton>
          <AutoSwitch />
          <IconButton label={t("notebooks.editor.askQuo")} onClick={() => agentOpenChat()}><Bot size={16} /></IconButton>
          <DropdownMenu>
            <DropdownMenuTrigger aria-label={t("notebooks.editor.menu")} title={t("notebooks.editor.menu")} className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-[var(--ring)]">
              <MoreHorizontal size={16} aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onClick={() => void save()}>{t("notebooks.editor.download")}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void useNotebook.getState().flush().then(() => notebooksApi.duplicate(doc.id)).then((r) => onOpen(r.id))}>{t("notebooks.editor.duplicate")}</DropdownMenuItem>
              <DropdownMenuItem onClick={clearOutputs}>{t("notebooks.editor.clearOutputs")}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={!alive} onClick={() => void act("stop")}>{t("notebooks.kernel.stop")}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setRepairing(true)}>{t("notebooks.editor.rebuildEnv")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {!connected ? <p role="status" className="px-6 py-2 text-[13px]" style={{ background: "var(--warning-bg)", color: "var(--warning-ink)" }}>{t("notebooks.editor.offline")}</p> : null}
      {problem ? <Problem problem={problem} /> : null}
      {kernel.state === "dead" && kernel.error ? <p role="alert" className="px-6 py-2 text-[13px]" style={{ background: "var(--diff-del-bg)", color: "var(--diff-del-ink)" }}>{kernel.error}</p> : null}

      <div onKeyDown={onKeyDown} className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-[35vh] pt-3">
        <div className="mx-auto max-w-[1040px]">
          <Inserter after={null} />
          {doc.cells.map((c, i) => (
            <div key={c.id}>
              <CellView cell={c} n={i + 1} total={doc.cells.length} selected={c.id === activeId} editing={editing && c.id === activeId} step={step} />
              <Inserter after={c.id} />
            </div>
          ))}
          <div className="flex flex-wrap gap-2 pl-[52px] pt-3">
            <button type="button" className={btn.quiet} onClick={() => insert("code", doc.cells.at(-1)?.id ?? null)}><Plus size={14} aria-hidden="true" />{t("notebooks.editor.addCode")}</button>
            <button type="button" className={btn.quiet} onClick={() => insert("markdown", doc.cells.at(-1)?.id ?? null)}><Plus size={14} aria-hidden="true" />{t("notebooks.editor.addText")}</button>
            {canUndo ? <button type="button" className={btn.ghost} onClick={undoRemove}><Undo2 size={14} aria-hidden="true" />{t("notebooks.editor.undoRemove")}</button> : null}
          </div>
        </div>
      </div>
      <RepairDialog open={repairing} onClose={() => setRepairing(false)} onStarted={onBack} />
    </div>
  );
}

/** Franja entre celdas: invisible hasta pasar por encima o llegar con el tabulador. */
function Inserter({ after }: { after: string | null }) {
  const t = useT();
  const { insert } = useNotebook.getState();
  const cls = "rounded px-2 py-0.5 text-[11px] text-[var(--ink-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-[var(--ring)]";
  return (
    <div className="flex h-4 items-center justify-center gap-1 opacity-0 transition-opacity focus-within:opacity-100 hover:opacity-100">
      <span aria-hidden="true" className="h-px flex-1" style={{ background: "var(--border-strong)" }} />
      <button type="button" aria-label={t("notebooks.editor.addCodeLabel")} className={cls} onClick={() => insert("code", after)}>+ {t("notebooks.editor.addCode")}</button>
      <button type="button" aria-label={t("notebooks.editor.addTextLabel")} className={cls} onClick={() => insert("markdown", after)}>+ {t("notebooks.editor.addText")}</button>
      <span aria-hidden="true" className="h-px flex-1" style={{ background: "var(--border-strong)" }} />
    </div>
  );
}

function NameField({ name }: { name: string }) {
  const t = useT();
  const [value, setValue] = useState(name);
  const commit = () => {
    const next = value.trim();
    if (!next) setValue(name);
    else if (next !== name) void useNotebook.getState().rename(next);
  };
  return (
    <input
      value={value}
      aria-label={t("notebooks.editor.name")}
      maxLength={120}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setValue(name);
      }}
      className="min-w-32 rounded-md bg-transparent px-2 py-1 text-[15px] font-semibold hover:bg-[var(--surface-2)] focus:bg-[var(--surface-2)] focus:outline-2 focus:outline-[var(--ring)]"
      style={{ width: `${Math.min(44, Math.max(14, value.length + 2))}ch` }}
    />
  );
}

function AutoSwitch() {
  const t = useT();
  const kernel = useNotebook((s) => s.doc?.kernel);
  const linked = useNotebook((s) => s.doc?.chatSessionId);
  const [asking, setAsking] = useState(false);
  const on = Boolean(kernel?.auto_session);
  const { setAuto, kernel: act } = useNotebook.getState();
  const enable = async () => {
    setAsking(false);
    if (kernel?.state === "off" || kernel?.state === "dead") await act("start");
    await setAuto(true);
  };
  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        disabled={!linked}
        title={linked ? (on ? t("notebooks.auto.on") : undefined) : t("notebooks.auto.needChat")}
        onClick={() => (on ? void setAuto(false) : setAsking(true))}
        className="inline-flex h-8 items-center gap-2 rounded-md px-2 text-xs transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-45"
        style={{ color: on ? "var(--warning-ink)" : "var(--ink-muted)" }}
      >
        <span aria-hidden="true" className="flex h-4 w-7 items-center rounded-full p-0.5 transition-colors" style={{ background: on ? "var(--warning)" : "var(--border-strong)" }}>
          <span className="h-3 w-3 rounded-full bg-white transition-transform motion-reduce:transition-none" style={{ transform: on ? "translateX(12px)" : undefined }} />
        </span>
        {t("notebooks.auto.label")}
      </button>
      <Dialog open={asking} onOpenChange={(v) => !v && setAsking(false)}>
        <DialogContent className="sm:max-w-lg">
          <DialogTitle>{t("notebooks.auto.title")}</DialogTitle>
          <DialogDescription>{t("notebooks.auto.body")}</DialogDescription>
          <p className="text-[13px]" style={{ color: "var(--ink-muted)" }}>{t("notebooks.auto.scope")}</p>
          <div className="flex justify-end gap-2">
            <button type="button" autoFocus className={btn.quiet} onClick={() => setAsking(false)}>{t("notebooks.auto.cancel")}</button>
            <button type="button" className={btn.danger} onClick={() => void enable()}>{t("notebooks.auto.confirm")}</button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Problem({ problem }: { problem: NotebookProblem }) {
  const t = useT();
  return (
    <div role="alert" className="flex items-center gap-3 px-6 py-2 text-[13px]" style={{ background: "var(--warning-bg)", color: "var(--warning-ink)" }}>
      <span className="min-w-0 flex-1">{t(`notebooks.problem.${KNOWN.has(problem.code) ? problem.code : "generic"}`, { message: problem.message })}</span>
      <IconButton label={t("notebooks.problem.dismiss")} onClick={() => useNotebook.getState().setProblem(null)}><X size={14} /></IconButton>
    </div>
  );
}
