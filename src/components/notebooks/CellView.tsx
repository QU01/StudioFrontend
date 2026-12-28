"use client";

import { ArrowDown, ArrowUp, Code2, Pencil, Play, Square, Trash2, Type } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { isActive, shownSource, type Cell } from "@/lib/notebooks";
import { lineDiff } from "@/lib/notebookDiff";
import { useNotebook } from "@/stores/notebook";
import { caretFromPoint, CodeEditor, StaticCode, type EditorKeys } from "./CodeEditor";
import { NotebookMarkdown } from "./NotebookMarkdown";
import { OutputView } from "./OutputView";
import { btn, IconButton } from "./parts";

export type Step = (id: string, delta: -1 | 1, editing: boolean, create?: boolean) => void;

function elapsed(cell: Cell): string {
  const e = cell.execution;
  if (!e?.started_at || !e.finished_at) return "";
  const s = e.finished_at - e.started_at;
  return s < 1 ? `${Math.round(s * 1000)} ms` : s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
}

export const CellView = memo(function CellView({ cell, n, total, selected, editing, step }: {
  cell: Cell;
  n: number;
  total: number;
  selected: boolean;
  editing: boolean;
  step: Step;
}) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const entry = useNotebook((s) => (editing ? s.entry : "end"));
  const { select, write, run, kernel, remove, move, setType } = useNotebook.getState();
  const source = shownSource(cell);
  const code = cell.type === "code";
  const language = code ? "python" : "markdown";
  const busy = isActive(cell);
  const status = cell.execution?.status;
  const stale = Boolean(cell.execution && cell.execution.sha !== cell.sha) || (cell.execution !== null && cell.draft !== undefined);

  // En modo orden el foco es de la celda: así funcionan los atajos y un lector de pantalla la anuncia.
  useEffect(() => {
    if (selected && !editing && root.current && !root.current.contains(document.activeElement)) root.current.focus({ preventScroll: true });
    if (selected) root.current?.scrollIntoView({ block: "nearest" });
  }, [selected, editing]);

  const execute = (then: "stay" | "next" | "insert") => {
    if (code) void run([cell.id]);
    if (then === "stay") select(cell.id, false);
    else step(cell.id, 1, false, then === "insert" || n === total);
  };
  const keys: EditorKeys = { run: execute, leave: () => (setCaret(null), select(cell.id, false)), edge: (delta) => (delta === -1 ? n > 1 : n < total) && step(cell.id, delta, true) };
  const open = (e?: React.MouseEvent<HTMLElement>) => {
    setCaret(e ? caretFromPoint(e.currentTarget, e.clientX, e.clientY) : null);
    select(cell.id, true);
  };

  const label = t(code ? "notebooks.cell.code" : "notebooks.cell.text", { n });
  const counter = busy ? (status === "queued" ? "⋯" : "●") : (cell.execution_count ?? "");

  return (
    <div
      ref={root}
      role="group"
      aria-label={status ? `${label}, ${t(`notebooks.cell.status.${status}`)}` : label}
      tabIndex={selected ? 0 : -1}
      data-cell={cell.id}
      onMouseDown={() => !selected && select(cell.id, false)}
      className="group/cell relative grid grid-cols-[44px_minmax(0,1fr)] gap-x-2 rounded-lg py-1.5 pr-2 outline-none"
      style={{ background: selected ? "color-mix(in oklch, var(--electric) 7%, transparent)" : undefined }}
    >
      {/* Margen: número de ejecución y botón */}
      <div className="flex flex-col items-end gap-0.5 pt-1">
        {code ? (
          <button
            type="button"
            onClick={() => (busy ? void kernel("interrupt") : void run([cell.id]))}
            aria-label={busy ? t("notebooks.cell.interrupt") : t("notebooks.cell.run")}
            title={busy ? t("notebooks.cell.interrupt") : `${t("notebooks.cell.run")} (Shift+Enter)`}
            className="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
            style={{ color: busy ? "var(--warning)" : "var(--electric-bright)" }}
          >
            {busy ? <Square size={13} fill="currentColor" aria-hidden="true" /> : <Play size={14} fill="currentColor" aria-hidden="true" />}
          </button>
        ) : null}
        <span
          aria-hidden="true"
          title={stale ? t("notebooks.cell.stale") : status ? t(`notebooks.cell.status.${status}`) : undefined}
          className="min-w-7 text-center text-[11px] tabular-nums"
          style={{ fontFamily: "var(--quasar-font-mono)", color: busy ? "var(--warning)" : status === "error" ? "var(--error)" : "var(--ink-dim)", opacity: stale && !busy ? 0.55 : 1 }}
        >
          {counter}
          {stale && !busy && counter !== "" ? "*" : ""}
        </span>
      </div>

      <div className="min-w-0">
        {code || editing ? (
          <div className="overflow-hidden rounded-md" style={{ background: "#1E1E1E", boxShadow: editing ? "0 0 0 1px var(--electric)" : "0 0 0 1px rgba(255,255,255,0.07)" }}>
            {editing ? (
              <CodeEditor cellId={cell.id} language={language} value={source} label={label} caret={caret ?? (entry === "start" ? 0 : null)} onChange={(v) => write(cell.id, v)} keys={keys} />
            ) : (
              <div onClick={open} className="cursor-text">
                {source ? <StaticCode source={source} language={language} /> : <p className="px-3 py-2 text-[13px] leading-5" style={{ color: "var(--ink-dim)" }}>{t("notebooks.cell.emptyCode")}</p>}
              </div>
            )}
          </div>
        ) : (
          <div onDoubleClick={() => open()} className="px-3 py-0.5">
            {source.trim() ? <NotebookMarkdown>{source}</NotebookMarkdown> : <button type="button" onClick={() => open()} className="py-1 text-[13px]" style={{ color: "var(--ink-dim)" }}>{t("notebooks.cell.emptyText")}</button>}
          </div>
        )}

        {cell.conflict ? <Conflict cell={cell} /> : null}
        {cell.proposal ? <ProposalView cell={cell} /> : null}

        {cell.outputs.length > 0 ? (
          <div className="mt-1.5 space-y-1.5" aria-live="off">
            {cell.outputs.map((o, i) => <OutputView key={i} output={o} live={cell.execution !== null} n={n} />)}
          </div>
        ) : null}
        {code && (elapsed(cell) || cell.author === "quo") ? (
          <p className="mt-1 flex gap-3 px-3 text-[11px] tabular-nums" style={{ color: "var(--ink-dim)" }}>
            {elapsed(cell) ? <span>{elapsed(cell)}</span> : null}
            {cell.author === "quo" ? <span style={{ color: "var(--script)" }}>{t("notebooks.cell.byQuo")}</span> : null}
          </p>
        ) : null}
      </div>

      {/* Acciones de la celda: al seleccionarla o pasar por encima */}
      <div
        className="absolute -top-3 right-3 z-10 flex rounded-md opacity-0 transition-opacity group-hover/cell:opacity-100 group-focus-within/cell:opacity-100"
        style={{ background: "var(--surface-2)", boxShadow: "0 0 0 1px var(--border-strong)" }}
      >
        {!code && !editing ? <IconButton label={t("notebooks.cell.edit")} onClick={() => open()}><Pencil size={14} /></IconButton> : null}
        <IconButton label={t("notebooks.cell.up")} disabled={n === 1} onClick={() => move(cell.id, -1)}><ArrowUp size={14} /></IconButton>
        <IconButton label={t("notebooks.cell.down")} disabled={n === total} onClick={() => move(cell.id, 1)}><ArrowDown size={14} /></IconButton>
        <IconButton label={t(code ? "notebooks.cell.toText" : "notebooks.cell.toCode")} onClick={() => setType(cell.id, code ? "markdown" : "code")}>
          {code ? <Type size={14} /> : <Code2 size={14} />}
        </IconButton>
        <IconButton label={t("notebooks.cell.remove")} onClick={() => remove(cell.id)}><Trash2 size={14} /></IconButton>
      </div>
    </div>
  );
});

function Conflict({ cell }: { cell: Cell }) {
  const t = useT();
  const { settle } = useNotebook.getState();
  return (
    <div role="alert" className="mt-1.5 rounded-md p-3 text-[13px]" style={{ background: "var(--warning-bg)", color: "var(--warning-ink)" }}>
      <p>{t("notebooks.cell.conflict")}</p>
      <pre className="my-2 max-h-48 overflow-auto whitespace-pre-wrap rounded p-2 text-xs" style={{ background: "var(--surface-0)", fontFamily: "var(--quasar-font-mono)" }}>{cell.source}</pre>
      <div className="flex gap-2">
        <button type="button" className={btn.primary} onClick={() => settle(cell.id, "mine")}>{t("notebooks.cell.keepMine")}</button>
        <button type="button" className={btn.quiet} onClick={() => settle(cell.id, "theirs")}>{t("notebooks.cell.useTheirs")}</button>
      </div>
    </div>
  );
}

function ProposalView({ cell }: { cell: Cell }) {
  const t = useT();
  const proposal = cell.proposal!;
  const { resolve } = useNotebook.getState();
  const removing = proposal.kind === "delete";
  return (
    <section className="mt-1.5 rounded-md p-3" style={{ background: "var(--script-bg)", boxShadow: "0 0 0 1px var(--script-border)" }}>
      <p className="text-[13px] font-semibold" style={{ color: "var(--script)" }}>{t(removing ? "notebooks.cell.proposalDelete" : "notebooks.cell.proposal")}</p>
      {proposal.reason ? <p className="mt-0.5 text-[13px]" style={{ color: "var(--ink-muted)" }}>{proposal.reason}</p> : null}
      {removing ? null : <DiffLines before={cell.source} after={proposal.source} />}
      <div className="mt-2 flex gap-2">
        <button type="button" className={btn.primary} onClick={() => void resolve(cell.id, true)}>{t(removing ? "notebooks.cell.acceptDelete" : "notebooks.cell.accept")}</button>
        <button type="button" className={btn.quiet} onClick={() => void resolve(cell.id, false)}>{t("notebooks.cell.discard")}</button>
      </div>
    </section>
  );
}

export function DiffLines({ before, after }: { before: string; after: string }) {
  return (
    <pre className="mt-2 overflow-x-auto rounded text-[12.5px] leading-[1.6]" style={{ background: "var(--surface-0)", fontFamily: "var(--quasar-font-mono)" }}>
      {lineDiff(before, after).map((l, i) => (
        <div key={i} className="px-2" style={l.kind === "same" ? { color: "var(--ink-muted)" } : l.kind === "add" ? { background: "var(--diff-add-bg)", color: "var(--diff-add-ink)" } : { background: "var(--diff-del-bg)", color: "var(--diff-del-ink)" }}>
          {`${l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "} ${l.text}`}
        </div>
      ))}
    </pre>
  );
}
