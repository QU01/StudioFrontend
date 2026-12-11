"use client";
// Pestaña «Simulador» (ADR 0017): lista de simulaciones independientes y flujo informe → escenario →
// sala de mando. Las tres acciones con costo pasan por la revisión 409 del backend. Mientras haya un
// trabajo activo se sondean la ficha y la transcripción abierta cada 2 s (el mismo mecanismo que el
// resto del módulo). Es exploración: nada de esto alimenta los pronósticos ni la calibración.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ProviderCatalogGroup } from "@/lib/agent-api";
import { useLocale } from "@/lib/i18n";
import {
  prApi, prApiReview, type Scenario, type SimulationConfig, type SwarmConfig, type Wargame, type WargameCostReview, type WargameSummary,
} from "@/lib/primeRadiant";
import { BriefForm, DraftPanel, type BriefBody } from "./BriefForm";
import { CostReview } from "./CostReview";
import type { BranchRequest } from "./InjectDialog";
import { ScenarioEditor, type LaunchOptions } from "./ScenarioEditor";
import { WarRoom } from "./WarRoom";
import { badChip, chip, ghost, JOB_ACTIVE, mutedChip, okChip, primary, useWg, warnChip, type Transcript } from "./shared";

type Step = "brief" | "scenario" | "room";
interface PendingReview {
  review: WargameCostReview;
  confirm: () => Promise<void>;
}

export function WarRoomView({
  config, groups, maxBudget, enabled,
}: {
  config: SwarmConfig | null;
  groups: ProviderCatalogGroup[];
  maxBudget: number;
  enabled: boolean;
}) {
  const tr = useWg();
  const { locale } = useLocale();
  const [list, setList] = useState<WargameSummary[]>([]);
  const [selected, setSelected] = useState("");
  const [wargame, setWargame] = useState<Wargame | null>(null);
  const [creating, setCreating] = useState(false);
  const [stepPick, setStepPick] = useState<Step | null>(null);
  const [simOverride, setSimOverride] = useState<SimulationConfig | null | undefined>(undefined);
  const [review, setReview] = useState<PendingReview | null>(null);
  const [transcripts, setTranscripts] = useState<Record<string, Transcript>>({});
  const [openPick, setOpenPick] = useState("");
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const sim = simOverride === undefined ? config?.simulation ?? null : simOverride;

  const refreshList = useCallback(async () => setList(await prApi<WargameSummary[]>("/wargames")), []);
  const load = useCallback(async (id: string) => setWargame(await prApi<Wargame>("/wargames/" + id)), []);
  const fetchTranscript = useCallback(async (simId: string) => {
    const t = await prApi<Transcript>("/simulations/" + simId);
    setTranscripts((prev) => ({ ...prev, [simId]: t }));
  }, []);

  const inflight = useRef(new Set<string>());
  const needTranscript = useCallback((simId: string) => {
    if (inflight.current.has(simId)) return;
    inflight.current.add(simId);
    void fetchTranscript(simId)
      .catch((e) => setError(String(e.message ?? e)))
      .finally(() => inflight.current.delete(simId));
  }, [fetchTranscript]);

  useEffect(() => {
    void refreshList().catch((e) => setError(String(e.message ?? e)));
  }, [refreshList]);

  const current = creating ? "" : selected || list[0]?.id || "";
  useEffect(() => {
    if (!current) return;
    void load(current).catch((e) => setError(String(e.message ?? e)));
  }, [current, load]);

  const shown = wargame && wargame.id === current ? wargame : null;
  const sims = [...(shown?.simulations ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const openSim = sims.find((s) => s.sim_id === openPick) ?? sims[sims.length - 1];
  const openId = openSim?.sim_id ?? "";
  const live = !!shown?.job && JOB_ACTIVE.includes(shown.job.status);
  const openRunning = openSim?.status === "running";
  const parentId = openSim?.parent?.sim_id ?? "";

  // Load the open transcript (and the parent of a branch, for the comparison).
  const haveOpen = !!transcripts[openId], haveParent = !!transcripts[parentId];
  useEffect(() => {
    if (openId && !haveOpen) void fetchTranscript(openId).catch((e) => setError(String(e.message ?? e)));
    if (parentId && !haveParent) void fetchTranscript(parentId).catch((e) => setError(String(e.message ?? e)));
  }, [openId, parentId, haveOpen, haveParent, fetchTranscript]);

  // Live job: poll the ficha and the open transcript every 2 s while it runs.
  useEffect(() => {
    if (!live || !current) return;
    const timer = setInterval(() => {
      void prApi<Wargame>("/wargames/" + current)
        .then((w) => {
          setWargame(w);
          if (!w.job || !JOB_ACTIVE.includes(w.job.status)) void refreshList();
        })
        .catch((e) => setError(e.message));
      if (openId && openRunning) void fetchTranscript(openId).catch((e) => setError(e.message));
    }, 2000);
    return () => clearInterval(timer);
  }, [live, current, openId, openRunning, refreshList, fetchTranscript]);
  // A run that just finished: one last read of its final transcript.
  const staleOpen = !!openId && !openRunning && transcripts[openId]?.status === "running";
  useEffect(() => {
    if (staleOpen) void fetchTranscript(openId).catch((e) => setError(String(e.message ?? e)));
  }, [staleOpen, openId, fetchTranscript]);

  async function action(fn: () => Promise<unknown>) {
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  /** Cost-gated launch: the first POST returns the 409 review, the second carries accept_cost. */
  async function costly<T>(path: string, body: Record<string, unknown>, started: (data: T) => Promise<void> | void) {
    const first = await prApiReview<T>(path, { ...body, accept_cost: false });
    if ("data" in first) return started(first.data);
    setReview({
      review: first.review,
      confirm: async () => {
        const second = await prApiReview<T>(path, { ...body, accept_cost: true });
        if ("review" in second) throw new Error(tr("cost.again"));
        setReview(null);
        await started(second.data);
      },
    });
  }

  const design = (id: string) =>
    costly<{ run_id: string }>("/wargames/" + id + "/design", { config: sim }, async () => {
      setStepPick(null);
      await load(id);
      await refreshList();
    });

  async function create(body: BriefBody) {
    const created = await prApi<Wargame>("/wargames", "POST", body);
    setCreating(false);
    setSelected(created.id);
    setWargame(created);
    setStepPick(null);
    await refreshList();
    await design(created.id);
  }

  async function saveScenario(s: Scenario) {
    if (!shown) return false;
    try {
      setError("");
      setBusy(true);
      setWargame(await prApi<Wargame>("/wargames/" + shown.id + "/scenario", "PUT", { scenario: s }));
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function launchRuns(opts: LaunchOptions, draft: Scenario | null) {
    if (!shown) return;
    if (draft && !(await saveScenario(draft))) return;
    await action(() =>
      costly<{ sim_id: string }>("/wargames/" + shown.id + "/runs", { config: sim, injects: [], anonymize: opts.anonymize, control: opts.control }, async (r) => {
        setOpenPick(r.sim_id);
        setStepPick("room");
        await load(shown.id);
        await refreshList();
      }),
    );
  }

  function branch(req: BranchRequest & { sim_id: string; run_id: string }) {
    if (!shown) return;
    void action(() =>
      costly<{ sim_id: string }>("/wargames/" + shown.id + "/branches", { config: sim, ...req }, async (r) => {
        setOpenPick(r.sim_id);
        await load(shown.id);
        await refreshList();
      }),
    );
  }

  const autoStep: Step = !shown?.scenario ? "brief" : shown.simulations.length ? "room" : "scenario";
  const step: Step = stepPick ?? autoStep;
  const fmt = (iso: string) => new Intl.DateTimeFormat(locale === "es" ? "es-MX" : "en-US", { dateStyle: "medium" }).format(new Date(iso));
  const stepAllowed = (s: Step) => s === "brief" || (s === "scenario" ? !!shown?.scenario : !!shown?.simulations.length);
  const canLaunch = enabled && !!sim && !live;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className={chip + " " + warnChip + " px-3 py-1.5 text-[12px]"}>{tr("exploration")}</p>
        {error && <p role="alert" className={"max-w-full break-words rounded-lg border px-3 py-2 text-[13px] " + badChip}>{error}</p>}
      </div>
      <div className="flex flex-wrap items-start gap-5">
        <aside aria-label={tr("list.label")} className="flex min-w-0 flex-[1_1_240px] flex-col gap-3 lg:max-w-[300px]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[17px] font-semibold">{tr("list.title")}</h2>
            <button type="button" className={primary} disabled={!enabled} onClick={() => { setCreating(true); setStepPick(null); }}>{tr("list.new")}</button>
          </div>
          <p className="text-[12.5px] text-[var(--ink-muted)]">{tr("list.intro")}</p>
          {!list.length && <p className="text-[12.5px] text-[var(--ink-dim)]">{tr("list.empty")}</p>}
          <ul className="flex flex-col gap-1.5">
            {list.map((w) => (
              <li key={w.id}>
                <button
                  type="button"
                  aria-current={w.id === current}
                  onClick={() => { setSelected(w.id); setCreating(false); setStepPick(null); setOpenPick(""); setConfirmDelete(false); }}
                  className={"block w-full rounded-xl border px-3.5 py-3 text-left " + (w.id === current ? "border-[var(--accent)] bg-[var(--surface-2)]" : "border-[var(--border)] hover:bg-[var(--surface-2)]")}
                >
                  <span className="block break-words text-[13.5px] font-medium">{w.title}</span>
                  <span className="mt-1.5 flex flex-wrap gap-1.5 text-[11.5px]">
                    <span className={chip + " " + (w.status === "designed" ? okChip : w.status === "failed" ? badChip : warnChip)}>{tr("wgStatus." + w.status)}</span>
                    <span className={chip + " " + mutedChip}>{tr("kind." + w.kind)}</span>
                    <span className={chip + " " + mutedChip}>{tr("list.sims", { n: w.simulations })}</span>
                    {w.job_status && JOB_ACTIVE.includes(w.job_status) && <span className={chip + " " + warnChip}>{tr("status." + w.job_status)}</span>}
                  </span>
                  <span className="mt-1 block text-[11.5px] text-[var(--ink-dim)]">{fmt(w.updated_at)}</span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <main className="min-w-0 flex-[999_1_640px]">
          {creating || (!shown && !list.length) ? (
            <div className="space-y-4">
              <Stepper step="brief" allowed={() => false} onPick={() => {}} />
              <BriefForm sim={sim} onSimChange={setSimOverride} groups={groups} maxBudget={maxBudget} busy={busy} enabled={enabled}
                onSubmit={(body) => void action(() => create(body))} onCancel={() => setCreating(false)} />
            </div>
          ) : shown ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Stepper step={step} allowed={stepAllowed} onPick={setStepPick} />
                <div className="flex gap-2">
                  {confirmDelete ? (
                    <>
                      <button type="button" className={ghost} onClick={() => setConfirmDelete(false)}>{tr("list.keep")}</button>
                      <button type="button" className={ghost + " border-[#7A2626] text-[#FCA5A5]"} disabled={busy || live}
                        onClick={() => void action(async () => {
                          await prApi("/wargames/" + shown.id, "DELETE");
                          setSelected("");
                          setWargame(null);
                          setConfirmDelete(false);
                          await refreshList();
                        })}>
                        {tr("list.confirmDelete")}
                      </button>
                    </>
                  ) : (
                    <button type="button" className={ghost} disabled={live} onClick={() => setConfirmDelete(true)}>{tr("list.delete")}</button>
                  )}
                </div>
              </div>
              {shown.job && JOB_ACTIVE.includes(shown.job.status) && step !== "brief" && (
                <p role="status" className={"rounded-lg border px-3 py-2 text-[13px] " + warnChip}>
                  {tr("job.live", { kind: tr("job.kind." + shown.job.kind), phase: tr("phase." + (shown.job.phase || "queued")) })}
                </p>
              )}
              {shown.job && ["failed", "interrupted"].includes(shown.job.status) && shown.job.kind !== "wargame_design" && (
                <p role="alert" className={"break-words rounded-lg border px-3 py-2 text-[13px] " + badChip}>
                  {tr("job.kind." + shown.job.kind)} · {tr("status." + shown.job.status)}
                  {shown.job.failure?.code ? " · " + shown.job.failure.code : ""}
                  {shown.job.failure?.message || shown.job.error ? ": " + (shown.job.failure?.message ?? shown.job.error) : ""}
                </p>
              )}
              {step === "brief" && (
                <DraftPanel wargame={shown} sim={sim} onSimChange={setSimOverride} groups={groups} maxBudget={maxBudget} busy={busy} enabled={enabled}
                  onDesign={() => void action(() => design(shown.id))} />
              )}
              {step === "scenario" && shown.scenario && (
                <ScenarioEditor
                  key={shown.id + shown.updated_at}
                  wargame={shown}
                  sim={sim}
                  onSimChange={setSimOverride}
                  groups={groups}
                  maxBudget={maxBudget}
                  busy={busy || live}
                  enabled={enabled}
                  onSave={saveScenario}
                  onLaunch={(opts, draft) => void launchRuns(opts, draft)}
                  onRedesign={() => void action(() => design(shown.id))}
                />
              )}
              {step === "room" && (
                <WarRoom
                  wargame={shown}
                  sim={openSim}
                  transcript={transcripts[openId]}
                  transcripts={transcripts}
                  onOpenSim={setOpenPick}
                  onOpenScenario={() => setStepPick("scenario")}
                  onBranch={branch}
                  onNeedTranscript={needTranscript}
                  busy={busy}
                  canLaunch={canLaunch}
                  phase={shown.job?.sim_id === openId && live ? shown.job.phase : null}
                />
              )}
            </div>
          ) : null}
        </main>
      </div>

      {review && (
        <CostReview review={review.review} busy={busy} onCancel={() => setReview(null)} onConfirm={() => void action(review.confirm)} />
      )}
    </div>
  );
}

function Stepper({ step, allowed, onPick }: { step: Step; allowed: (s: Step) => boolean; onPick: (s: Step) => void }) {
  const tr = useWg();
  const steps: Step[] = ["brief", "scenario", "room"];
  return (
    <nav aria-label={tr("steps.label")}>
      <ol className="flex flex-wrap gap-1.5">
        {steps.map((s, i) => (
          <li key={s}>
            <button
              type="button"
              aria-current={s === step ? "step" : undefined}
              disabled={s !== step && !allowed(s)}
              onClick={() => onPick(s)}
              className={"inline-flex min-h-11 items-center gap-2 rounded-[10px] border px-3 font-mono text-[12px] uppercase tracking-[0.12em] disabled:cursor-not-allowed disabled:opacity-40 " +
                (s === step ? "border-[var(--accent)] bg-[var(--surface-2)] text-[var(--ink-primary)]" : "border-[var(--surface-3)] text-[var(--ink-muted)] hover:bg-[var(--surface-2)]")}
            >
              <span className={"flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold " + (s === step ? "bg-[var(--accent)] text-[#06222C]" : "bg-[var(--surface-3)]")}>{i + 1}</span>
              {tr("steps." + s)}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
