"use client";

// Entorno de Python de los notebooks: prepararlo, seguir la instalación, actualizarlo y rehacerlo. Descarga de PyPI,
// así que nada empieza sin un clic.
import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/i18n";
import { NotebookApiError, notebooksApi, type EnvStatus } from "@/lib/notebooks";
import { btn } from "./parts";

const POLL_MS = 1200;

export function useNotebookEnv(active: boolean) {
  const [env, setEnv] = useState<EnvStatus | null>(null);
  const refresh = useCallback(async (recheck = false) => {
    try {
      setEnv(await notebooksApi.env(recheck));
    } catch {
      /* sin backend: la lista ya enseña el error */
    }
  }, []);
  const installing = env?.state === "installing";
  useEffect(() => {
    if (!active) return;
    const first = setTimeout(() => void refresh(), 0);
    const timer = installing ? setInterval(() => void refresh(), POLL_MS) : null;
    return () => {
      clearTimeout(first);
      if (timer) clearInterval(timer);
    };
  }, [active, installing, refresh]);
  return { env, refresh };
}

export function EnvPanel({ env, refresh, onRepair }: { env: EnvStatus; refresh: (recheck?: boolean) => Promise<void>; onRepair: () => void }) {
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const range = { min: env.supported[0], max: env.supported[1] };
  const job = env.job;

  const prepare = async (mode: "install" | "update") => {
    setBusy(true);
    setError(null);
    try {
      await notebooksApi.envPrepare(mode);
      await refresh();
    } catch (e) {
      setError(e instanceof NotebookApiError && e.code === "kernels_abiertos" ? t("notebooks.env.kernelsOpen") : e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };

  if (env.state === "ready") {
    return job?.failed_extras.length ? (
      <p role="status" className="rounded-md p-3 text-[13px]" style={{ background: "var(--warning-bg)", color: "var(--warning-ink)" }}>
        {t("notebooks.env.failedExtras", { names: job.failed_extras.map((x) => x.package).join(", ") })}
      </p>
    ) : null;
  }

  if (env.state === "installing" && job) {
    const pct = Math.round(job.progress * 100);
    return (
      <Box title={t("notebooks.env.installingTitle")}>
        <p aria-live="polite">
          {job.step ? t(`notebooks.env.step.${job.step}`) : ""}
          {job.detail ? <span style={{ color: "var(--ink-dim)", fontFamily: "var(--quasar-font-mono)" }}>{` ${job.detail}`}</span> : null}
        </p>
        <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t("notebooks.env.installingTitle")} className="h-1.5 overflow-hidden rounded-full" style={{ background: "var(--surface-3)" }}>
          <div className="h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${Math.max(3, pct)}%`, background: "var(--electric)" }} />
        </div>
      </Box>
    );
  }

  const failure = job?.status === "error" ? job : null;
  const noPython = env.state === "no_python" || env.state === "unsupported_python";
  const key = env.state === "no_python" ? "noPython" : env.state === "unsupported_python" ? "unsupported" : env.state === "outdated" ? "outdated" : env.state === "broken" && !failure ? "broken" : "missing";
  return (
    <Box title={t(`notebooks.env.${key}Title`)}>
      <p>{t(`notebooks.env.${key}Body`, range)}</p>
      {env.state === "unsupported_python" ? (
        <ul className="list-disc space-y-0.5 pl-5" style={{ color: "var(--ink-dim)" }}>
          {env.rejected.map((r) => <li key={r.command}>{t("notebooks.env.rejected", { command: r.command, version: r.version, reason: r.reason })}</li>)}
        </ul>
      ) : null}
      {(env.state === "missing" || env.state === "broken") && env.python_version ? <p style={{ color: "var(--ink-dim)" }}>{t("notebooks.env.pythonFound", { version: env.python_version })}</p> : null}
      {failure || error ? (
        <div role="alert" className="rounded-md p-3" style={{ background: "var(--diff-del-bg)", color: "var(--diff-del-ink)" }}>
          <p>{error ?? t("notebooks.env.failed", { reason: failure?.error ?? "" })}</p>
          {failure?.log ? (
            <details className="mt-1">
              <summary className="cursor-pointer text-xs">{t("notebooks.env.log")}</summary>
              <pre className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap text-[11.5px]" style={{ fontFamily: "var(--quasar-font-mono)" }}>{failure.log}</pre>
            </details>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2 pt-1">
        {noPython ? (
          <>
            <a href={env.python_url} target="_blank" rel="noreferrer noopener" className={btn.primary}>{t("notebooks.env.getPython")}<ExternalLink size={14} aria-hidden="true" /></a>
            <button type="button" className={btn.quiet} onClick={() => void refresh(true)}>{t("notebooks.env.recheck")}</button>
          </>
        ) : env.state === "outdated" ? (
          <>
            <button type="button" disabled={busy} className={btn.primary} onClick={() => void prepare("update")}>{t("notebooks.env.update")}</button>
            <button type="button" className={btn.ghost} onClick={onRepair}>{t("notebooks.env.repair")}</button>
          </>
        ) : (
          <>
            <button type="button" disabled={busy} className={btn.primary} onClick={() => void prepare("install")}>{t("notebooks.env.prepare")}</button>
            {env.state === "broken" ? <button type="button" className={btn.ghost} onClick={onRepair}>{t("notebooks.env.repair")}</button> : null}
          </>
        )}
      </div>
    </Box>
  );
}

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="max-w-[68ch] space-y-2.5 rounded-xl p-5 text-[14px] leading-relaxed" style={{ background: "var(--surface-2)", color: "var(--ink-muted)" }}>
      <h2 className="text-[17px] font-semibold leading-tight" style={{ color: "var(--ink-primary)", textWrap: "balance" }}>{title}</h2>
      {children}
    </section>
  );
}

/** Rehacer borra lo que el usuario instaló con `%pip`: se enseña antes y él elige qué vuelve. */
export function RepairDialog({ open, onClose, onStarted }: { open: boolean; onClose: () => void; onStarted: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">{open ? <RepairBody onClose={onClose} onStarted={onStarted} /> : null}</DialogContent>
    </Dialog>
  );
}

function RepairBody({ onClose, onStarted }: { onClose: () => void; onStarted: () => void }) {
  const t = useT();
  const [extras, setExtras] = useState<string[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let alive = true;
    void notebooksApi.envExtras().then(
      (r) => alive && (setExtras(r.extras), setChosen(new Set(r.extras))),
      () => alive && setExtras([]),
    );
    cancel.current?.focus();
    return () => {
      alive = false;
    };
  }, []);
  const go = async () => {
    try {
      await notebooksApi.envPrepare("repair", [...chosen]);
      onStarted();
      onClose();
    } catch (e) {
      setError(e instanceof NotebookApiError && e.code === "kernels_abiertos" ? t("notebooks.env.kernelsOpen") : e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <>
      <DialogTitle>{t("notebooks.env.repairTitle")}</DialogTitle>
      <DialogDescription>{t("notebooks.env.repairBody")}</DialogDescription>
      {extras?.length ? (
        <fieldset className="text-[13px]">
          <legend className="mb-1.5">{t("notebooks.env.repairExtras")}</legend>
          <div className="max-h-48 space-y-1 overflow-auto">
            {extras.map((x) => (
              <label key={x} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={chosen.has(x)}
                  onChange={(e) => setChosen((s) => {
                    const next = new Set(s);
                    if (e.target.checked) next.add(x);
                    else next.delete(x);
                    return next;
                  })}
                />
                <span style={{ fontFamily: "var(--quasar-font-mono)" }}>{x}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      {error ? <p role="alert" className="text-[13px]" style={{ color: "var(--diff-del-ink)" }}>{error}</p> : null}
      <div className="flex justify-end gap-2">
        <button ref={cancel} type="button" className={btn.quiet} onClick={onClose}>{t("notebooks.home.cancel")}</button>
        <button type="button" disabled={extras === null} className={btn.danger} onClick={() => void go()}>{t("notebooks.env.repairConfirm")}</button>
      </div>
    </>
  );
}
