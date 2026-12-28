"use client";

import { Copy, FileUp, NotebookPen, Plus, Square, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ModuleHeader } from "@/components/shell/ModuleHeader";
import { StatusPill } from "@/components/shell/StatusPill";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useLocale, useT } from "@/lib/i18n";
import { NotebookApiError, notebooksApi, type NotebookRow } from "@/lib/notebooks";
import { EnvPanel, RepairDialog, useNotebookEnv } from "./EnvPanel";
import { btn, IconButton } from "./parts";

const REFRESH_MS = 10_000;

function ago(seconds: number, locale: string): string {
  const diff = seconds - Date.now() / 1000;
  const f = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const abs = Math.abs(diff);
  if (abs < 60) return f.format(0, "minute");
  if (abs < 3600) return f.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return f.format(Math.round(diff / 3600), "hour");
  if (abs < 30 * 86400) return f.format(Math.round(diff / 86400), "day");
  return new Date(seconds * 1000).toLocaleDateString(locale);
}

export function NotebookHome({ active, onOpen }: { active: boolean; onOpen: (id: string) => void }) {
  const t = useT();
  const { locale } = useLocale();
  const { env, refresh } = useNotebookEnv(active);
  const [rows, setRows] = useState<NotebookRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<NotebookRow | null>(null);
  const [repairing, setRepairing] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const message = useCallback((e: unknown) => (e instanceof NotebookApiError && e.code === "offline" ? t("notebooks.problem.offline") : e instanceof Error ? e.message : String(e)), [t]);
  const load = useCallback(async () => {
    try {
      setRows((await notebooksApi.list()).notebooks);
      setError(null);
    } catch (e) {
      setError(message(e));
    }
  }, [message]);
  useEffect(() => {
    if (!active) return;
    const first = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), REFRESH_MS); // el estado de los kernels cambia sin pasar por aquí
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [active, load]);

  const act = async (job: () => Promise<{ id: string } | unknown>, open = false) => {
    try {
      const out = await job();
      if (open) onOpen((out as { id: string }).id);
      else await load();
    } catch (e) {
      setError(message(e));
    }
  };

  return (
    <div className="flex min-h-full flex-col">
      <ModuleHeader title={t("notebooks.home.title")} subtitle={t("notebooks.home.subtitle")}>
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" className={btn.quiet} onClick={() => picker.current?.click()}><FileUp size={15} aria-hidden="true" />{t("notebooks.home.import")}</button>
          <button type="button" className={btn.primary} onClick={() => void act(() => notebooksApi.create(t("notebooks.home.untitled")), true)}><Plus size={15} aria-hidden="true" />{t("notebooks.home.create")}</button>
          <input
            ref={picker}
            type="file"
            accept=".ipynb"
            className="hidden"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void act(() => notebooksApi.import(file), true);
            }}
          />
        </div>
      </ModuleHeader>

      <div className="mx-auto w-full max-w-[960px] space-y-6 px-6 py-6">
        {env ? <EnvPanel env={env} refresh={refresh} onRepair={() => setRepairing(true)} /> : null}
        {error ? (
          <div role="alert" className="flex items-center gap-3 rounded-md p-3 text-[13px]" style={{ background: "var(--diff-del-bg)", color: "var(--diff-del-ink)" }}>
            <span className="min-w-0 flex-1">{t("notebooks.home.loadFailed", { reason: error })}</span>
            <button type="button" className={btn.quiet} onClick={() => void load()}>{t("notebooks.home.retry")}</button>
          </div>
        ) : null}

        {rows?.length === 0 ? (
          <div className="space-y-3 py-6">
            <h2 className="text-[17px] font-semibold">{t("notebooks.home.empty")}</h2>
            <p className="max-w-[62ch] text-[14px] leading-relaxed" style={{ color: "var(--ink-muted)" }}>{t("notebooks.home.emptyBody")}</p>
            <button type="button" className={btn.quiet} onClick={() => void act(notebooksApi.example, true)}>{t("notebooks.home.example")}</button>
          </div>
        ) : null}

        {rows?.length ? (
          <>
            <ul className="divide-y divide-[var(--border)]">
              {rows.map((r) => (
                <li key={r.id} className="group flex items-center gap-3 py-1">
                  <button type="button" onClick={() => onOpen(r.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-2.5 text-left transition-colors hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-[var(--ring)]">
                    <NotebookPen size={17} aria-hidden="true" className="shrink-0" style={{ color: "var(--electric-bright)" }} />
                    <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{r.name}</span>
                    <span className="shrink-0 text-xs tabular-nums" style={{ color: "var(--ink-dim)" }}>{t("notebooks.home.modified", { when: ago(r.modified_at, locale) })}</span>
                  </button>
                  {r.kernel !== "off" && r.kernel !== "dead" ? (
                    <>
                      <StatusPill tone={r.kernel === "busy" ? "warn" : "ok"} dot>{t(`notebooks.kernel.${r.kernel}`)}</StatusPill>
                      <IconButton label={t("notebooks.home.stopKernel", { name: r.name })} onClick={() => void act(() => notebooksApi.kernel(r.id, "stop"))}><Square size={14} /></IconButton>
                    </>
                  ) : null}
                  <IconButton label={t("notebooks.home.duplicate", { name: r.name })} onClick={() => void act(() => notebooksApi.duplicate(r.id))}><Copy size={15} /></IconButton>
                  <IconButton label={t("notebooks.home.remove", { name: r.name })} onClick={() => setRemoving(r)}><Trash2 size={15} /></IconButton>
                </li>
              ))}
            </ul>
            <button type="button" className={btn.ghost} onClick={() => void act(notebooksApi.example, true)}>{t("notebooks.home.example")}</button>
          </>
        ) : null}
      </div>

      <Dialog open={removing !== null} onOpenChange={(v) => !v && setRemoving(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogTitle>{t("notebooks.home.removeTitle")}</DialogTitle>
          <DialogDescription>{t("notebooks.home.removeBody", { name: removing?.name ?? "" })}</DialogDescription>
          <div className="flex justify-end gap-2">
            <button type="button" className={btn.quiet} onClick={() => setRemoving(null)}>{t("notebooks.home.cancel")}</button>
            <button
              type="button"
              className={btn.danger}
              onClick={() => {
                const id = removing?.id;
                setRemoving(null);
                if (id) void act(() => notebooksApi.remove(id));
              }}
            >
              {t("notebooks.home.confirmRemove")}
            </button>
          </div>
        </DialogContent>
      </Dialog>
      <RepairDialog open={repairing} onClose={() => setRepairing(false)} onStarted={() => void refresh()} />
    </div>
  );
}
