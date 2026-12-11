"use client";
// Situaciones a largo plazo (ADR 0014): descomposición revisable, árbol de incertidumbres,
// ramas por la regla de la cadena, coherencia, trayectoria, seguimiento y evaluación.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useLocale, useT } from "@/lib/i18n";
import { DataSourcesPanel, SeriesEditor } from "./DataSourcesPanel";
import {
  prApi,
  simulationCalls,
  type DataSource,
  type SituationForecastResult,
  type Decomposition,
  type Question,
  type QuestionDraft,
  type Run,
  type SituationReport,
  type SituationSummary,
  type SituationView,
  type SwarmConfig,
  type TrajectoryPoint,
} from "@/lib/primeRadiant";

const card = "rounded-[14px] border border-[var(--border)] bg-[var(--surface-2)]";
const field =
  "mt-1.5 block h-10 w-full rounded-lg border border-[var(--surface-3)] bg-[var(--surface-1)] px-3 text-sm text-[var(--ink-primary)] [color-scheme:dark]";
const label = "block text-xs text-[var(--ink-muted)]";
const primary =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-[#06222C] hover:brightness-110 disabled:cursor-not-allowed disabled:bg-[var(--surface-3)] disabled:text-[var(--ink-dim)]";
const ghost =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[var(--surface-3)] px-4 text-sm text-[var(--ink-primary)] hover:bg-[var(--surface-3)] disabled:cursor-not-allowed disabled:opacity-40";
const chip = "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11.5px]";
const okChip = "border-[#1F3B2C] bg-[#0F1F17] text-[#86EFAC]";
const warnChip = "border-[#3A2E14] bg-[#1E1A12] text-[#E5D9B6]";
const badChip = "border-[#4A1F1F] bg-[#2A1515] text-[#FCA5A5]";
const mutedChip = "border-[var(--surface-3)] text-[var(--ink-muted)]";
// Una paleta fija para que cada rama conserve su color en barras y trayectoria.
const PALETTE = ["#38BDF8", "#86EFAC", "#FCD34D", "#FCA5A5", "#C4B5FD", "#93C5FD", "#F9A8D4", "#FDBA74", "#5EEAD4", "#E2E8F0", "#A3E635", "#F87171"];
const ACTIVE = ["queued", "running", "started"];

const pct = (p?: number | null) => (p === undefined || p === null ? "—" : (p * 100).toFixed(1) + "%");
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes());
};
const fromLocalInput = (value: string) => new Date(value).toISOString();

function useFormat() {
  const { locale } = useLocale();
  const tag = locale === "es" ? "es-MX" : "en-US";
  return {
    day: (iso?: string | null) =>
      iso ? new Intl.DateTimeFormat(tag, { day: "2-digit", month: "short", year: "numeric" }).format(new Date(iso)) : "—",
    date: (iso?: string | null) =>
      iso ? new Intl.DateTimeFormat(tag, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "—",
  };
}

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className={card + " p-5"}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[15px] font-semibold">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Outcome ids and labels of an uncertainty, as the real questions show them. */
function outcomesOf(draft: QuestionDraft, question: Question | undefined, yes: string, no: string) {
  if (draft.kind === "binary") return [{ id: "yes", label: yes }, { id: "no", label: no }];
  if (question?.options) return question.options.map((o) => ({ id: o.id, label: o.label }));
  if (draft.kind === "choice") return (draft.options ?? []).map((o) => ({ id: o.id, label: o.label }));
  return (draft.edges ?? []).concat([NaN]).map((_, i) => ({ id: "b" + i, label: "b" + i }));
}

function TrajectoryChart({ points, colors }: { points: TrajectoryPoint[]; colors: Record<string, string> }) {
  const usable = points.filter((p) => p.complete);
  if (usable.length < 2) return null;
  const width = 640, height = 200, pad = 28;
  const x = (i: number) => pad + (i * (width - 2 * pad)) / (usable.length - 1);
  const y = (p: number) => height - pad - p * (height - 2 * pad);
  const keys = usable[usable.length - 1].branches.map((b) => b.key);
  return (
    <svg viewBox={"0 0 " + width + " " + height} className="h-auto w-full" role="img" aria-label="trajectory">
      {[0, 0.25, 0.5, 0.75, 1].map((v) => (
        <g key={v}>
          <line x1={pad} x2={width - pad} y1={y(v)} y2={y(v)} stroke="var(--surface-3)" strokeWidth="1" />
          <text x={4} y={y(v) + 4} fontSize="10" fill="var(--ink-dim)">{Math.round(v * 100)}</text>
        </g>
      ))}
      {keys.map((key) => (
        <polyline
          key={key}
          fill="none"
          stroke={colors[key]}
          strokeWidth="2"
          points={usable
            .map((pt, i) => {
              const b = pt.branches.find((x) => x.key === key);
              return b && b.p !== null ? x(i) + "," + y(b.p) : "";
            })
            .filter(Boolean)
            .join(" ")}
        />
      ))}
    </svg>
  );
}

export function SituationsView({
  config,
  validSwarm,
  enabled,
  onOpenQuestion,
  onChanged,
}: {
  config: SwarmConfig | null;
  validSwarm: boolean;
  enabled: boolean;
  onOpenQuestion: (id: string) => void;
  onChanged: () => void;
}) {
  const t = useT();
  const tr = useCallback((k: string, v?: Record<string, string | number>) => t("primeRadiant.situations." + k, v), [t]);
  const fmt = useFormat();
  const [list, setList] = useState<SituationSummary[]>([]);
  const [selected, setSelected] = useState("");
  const [view, setView] = useState<SituationView | null>(null);
  const [trajectory, setTrajectory] = useState<TrajectoryPoint[]>([]);
  const [report, setReport] = useState<SituationReport | null>(null);
  const [job, setJob] = useState<Run | null>(null);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false),
    [title, setTitle] = useState(""),
    [description, setDescription] = useState(""),
    [horizon, setHorizon] = useState("");
  const [draft, setDraft] = useState<Decomposition | null>(null),
    [dirty, setDirty] = useState(false),
    [jsonText, setJsonText] = useState("");
  const [review, setReview] = useState<"decompose" | "forecast" | "tracking" | null>(null);
  const [cadence, setCadence] = useState<7 | 14 | 30>(14),
    [total, setTotal] = useState(20),
    [ends, setEnds] = useState(""),
    [scope, setScope] = useState<"all_open" | "tree_and_signposts">("all_open");
  const [values, setValues] = useState<Record<string, string>>({});
  const [proposeWithSim, setProposeWithSim] = useState(false);
  const [enabledSources, setEnabledSources] = useState<DataSource[]>([]);

  const refreshList = useCallback(async () => setList(await prApi<SituationSummary[]>("/situations")), []);
  const load = useCallback(async (id: string) => {
    const [v, traj, rep] = await Promise.all([
      prApi<SituationView>("/situations/" + id),
      prApi<TrajectoryPoint[]>("/situations/" + id + "/trajectory"),
      prApi<SituationReport>("/situations/" + id + "/report"),
    ]);
    setView(v);
    setTrajectory(traj);
    setReport(rep);
    setDraft(v.decomposition);
    setDirty(false);
    if (v.live_run_id) setJob((prev) => (prev?.run_id === v.live_run_id ? prev : { run_id: v.live_run_id!, status: "running" }));
  }, []);

  useEffect(() => {
    void refreshList().catch((e) => setError(String(e.message ?? e)));
  }, [refreshList]);

  const current = selected || list[0]?.id || "";
  useEffect(() => {
    if (!current) return;
    void load(current).catch((e) => setError(String(e.message ?? e)));
  }, [current, load]);

  // Sondeo del trabajo en curso (descomposición o pronóstico de la situación).
  useEffect(() => {
    if (!job || !ACTIVE.includes(job.status) || !current) return;
    const timer = setInterval(() => {
      void prApi<Run>("/forecasts/" + job.run_id)
        .then((r) => {
          setJob(r);
          if (!ACTIVE.includes(r.status)) {
            void load(current);
            void refreshList();
            onChanged();
          }
        })
        .catch((e) => setError(e.message));
    }, 2000);
    return () => clearInterval(timer);
  }, [job, current, load, refreshList, onChanged]);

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

  const questions = new Map((view?.questions ?? []).map((q) => [q.id, q]));
  const snapshot = view?.current;
  const branchColor: Record<string, string> = {};
  (view?.decomposition?.branches ?? []).forEach((b, i) => (branchColor[b.key] = PALETTE[i % PALETTE.length]));
  const branchName = (key: string) => view?.decomposition?.branches.find((b) => b.key === key)?.name ?? key;
  const live = !!job && ACTIVE.includes(job.status);
  const openTargets = (view?.questions ?? []).filter(
    (q) => q.outcome === null && q.condition_status !== "failed" && new Date(q.closes_at).getTime() > Date.now(),
  ).length;
  const perQuestion = config?.budget_usd ?? 0;

  function patchDraft(mutate: (d: Decomposition) => void) {
    if (!draft) return;
    const next = structuredClone(draft);
    mutate(next);
    setDraft(next);
    setDirty(true);
  }

  async function confirmReview() {
    if (!view || !config || !review) return;
    if (review === "decompose") {
      const simulate = proposeWithSim && !!config.simulation;
      const r = await prApi<{ run_id: string }>("/situations/" + view.id + "/decompose", "POST", { config, accept_cost: true, simulate });
      setJob({ run_id: r.run_id, status: "running", kind: "situation_decomposition" });
    } else if (review === "forecast") {
      const r = await prApi<{ run_id: string }>("/situations/" + view.id + "/forecast", "POST", { config, accept_cost: true });
      setJob({ run_id: r.run_id, status: "running", kind: "situation_forecast" });
    } else {
      await prApi("/situations/" + view.id + "/tracking", "PUT", {
        config, accept_cost: true, cadence_days: cadence, budget_total_usd: total, ends_at: fromLocalInput(ends), scope,
      });
      await load(view.id);
    }
    setReview(null);
  }

  async function resolve(key: string, outcome: string | number) {
    if (!view) return;
    const v = await prApi<SituationView>("/situations/" + view.id + "/resolve", "POST", {
      key, outcome, resolved_at: new Date().toISOString(),
    });
    setView(v);
    await load(view.id);
    onChanged();
  }

  const jobPhase = job?.phase === "forecast"
    ? tr("forecast.running", { done: job.completed ?? 0, n: job.n ?? openTargets, current: job.current ?? "" })
    : job?.phase === "snapshot"
      ? tr("forecast.snapshot")
      : tr("decompose.running", { phase: job?.phase ?? "…" });

  return (
    <div className="flex flex-wrap items-start gap-5">
      <aside aria-label={tr("list")} className="flex min-w-0 flex-[1_1_280px] flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[17px] font-semibold">{tr("title")}</h2>
          <button type="button" className={primary} disabled={!enabled} onClick={() => setCreating(true)}>{tr("new")}</button>
        </div>
        <p className="text-[12.5px] text-[var(--ink-muted)]">{tr("intro")}</p>
        <div className="flex flex-col gap-1.5">
          {list.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-current={s.id === current}
              onClick={() => { setSelected(s.id); setJob(null); }}
              className={"rounded-xl border px-3.5 py-3 text-left " + (s.id === current ? "border-[var(--accent)] bg-[var(--surface-2)]" : "border-[var(--border)] hover:bg-[var(--surface-2)]")}
            >
              <span className="block text-[13.5px] font-medium">{s.title}</span>
              <span className="mt-1.5 flex flex-wrap gap-1.5 text-[11.5px] text-[var(--ink-dim)]">
                <span className={chip + " " + (s.status === "approved" ? okChip : warnChip)}>{tr("status." + s.status)}</span>
                {s.tracking && <span className={chip + " " + mutedChip}>{tr("trackingStatus." + s.tracking)}</span>}
                <span>{tr("horizon", { date: fmt.day(s.horizon_end) })}</span>
              </span>
            </button>
          ))}
          {!list.length && <p className="p-2 text-sm text-[var(--ink-muted)]">{tr("empty")}</p>}
        </div>
      </aside>

      <main className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
        {error && (
          <div role="alert" className="rounded-lg border border-[var(--error)] bg-[#2A1515] p-3 text-sm text-[#FECACA]">{error}</div>
        )}
        <DataSourcesPanel onChanged={(st) => setEnabledSources(st.enabled)} />
        {!view ? (
          <p className={card + " p-6 text-[var(--ink-muted)]"}>{tr("select")}</p>
        ) : (
          <>
            <section className={card + " px-6 py-5"}>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-dim)]">
                <span className={chip + " " + (view.status === "approved" ? okChip : warnChip)}>{tr("status." + view.status)}</span>
                <span>{tr("horizon", { date: fmt.day(view.horizon_end) })}</span>
                {view.members.length > 0 && <span>· {tr("members", { n: view.members.length })}</span>}
              </div>
              <h2 className="mt-2 text-2xl font-semibold leading-tight tracking-tight">{view.title}</h2>
              <p className="mt-2 max-w-[80ch] whitespace-pre-wrap text-[13.5px] text-[var(--ink-muted)]">{view.description}</p>
              {view.warnings.includes("long_range") && (
                <p className={"mt-3 rounded-lg border px-3 py-2 text-[12.5px] " + warnChip}>{tr("longRange")}</p>
              )}
              {live && (
                <p role="status" className="mt-3 text-[13px] text-[#FCD34D]">{jobPhase}</p>
              )}
              {job?.status === "completed" && (() => {
                const failures = ((job.result as unknown as SituationForecastResult | undefined)?.forecasts ?? [])
                  .flatMap((f) => (f.data_failures ?? []).map((d) => f.key + " · " + d.series + " (" + d.code + ")"));
                return failures.length ? (
                  <p className="mt-3 text-[12.5px] text-[#FCD34D]">{tr("data.failures", { list: [...new Set(failures)].join("; ") })}</p>
                ) : null;
              })()}
              {job?.status === "failed" && (
                <p role="alert" className="mt-3 text-[13px] text-[#FCA5A5]">{tr("decompose.failed", { message: job.error ?? "" })}</p>
              )}
            </section>

            {view.status !== "approved" && (
              <Section title={tr("decompose.title")}>
                <p className="max-w-[80ch] text-[13px] text-[var(--ink-muted)]">{tr("decompose.body")}</p>
                <label className="mt-3 flex items-start gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                    disabled={!config?.simulation}
                    checked={proposeWithSim && !!config?.simulation}
                    onChange={(e) => setProposeWithSim(e.target.checked)}
                  />
                  <span>
                    {tr("proposer.use")}
                    <span className="block text-[11.5px] text-[var(--ink-dim)]">
                      {config?.simulation ? tr("proposer.useHint") : tr("proposer.needsConfig")}
                    </span>
                  </span>
                </label>
                <button
                  type="button"
                  className={(view.decomposition ? ghost : primary) + " mt-3"}
                  disabled={busy || live || !validSwarm || !enabled}
                  onClick={() => setReview("decompose")}
                >
                  {view.decomposition ? tr("decompose.again") : tr("decompose.action")}
                </button>
              </Section>
            )}

            {view.status === "proposed" && draft && (
              <>
                {view.simulation && (
                  <Section title={tr("proposer.title")}>
                    <p className="text-[12.5px] text-[var(--ink-muted)]">
                      {view.simulation.revised
                        ? tr("proposer.revised")
                        : view.simulation.code
                          ? tr("proposer.failed", { code: view.simulation.code })
                          : tr("proposer.notRevised")}
                    </p>
                    <ul className="mt-2 list-disc pl-5 text-[12.5px]">
                      {view.simulation.bifurcations.map((b, i) => <li key={i}>{b.text}</li>)}
                    </ul>
                  </Section>
                )}
                <Section title={tr("review.drivers")}>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {draft.drivers.map((d, i) => (
                      <li key={i} className="rounded-lg border border-[var(--surface-3)] p-3">
                        <div className="text-[13px] font-medium">{d.name}</div>
                        <p className="mt-1 text-[12.5px] text-[var(--ink-muted)]">{d.description}</p>
                      </li>
                    ))}
                  </ul>
                </Section>
                <Section title={tr("review.uncertainties")}>
                  <div className="flex flex-col gap-4">
                    {draft.uncertainties.map((u, i) => (
                      <div key={u.key} className="rounded-lg border border-[var(--surface-3)] p-3.5">
                        <div className="font-mono text-[11.5px] text-[var(--ink-dim)]">{i + 1} · {u.key} · {u.kind}</div>
                        <label className={label + " mt-2"}>
                          {tr("review.text")}
                          <input className={field} value={u.text} onChange={(e) => patchDraft((d) => (d.uncertainties[i].text = e.target.value))} />
                        </label>
                        <label className={label + " mt-2"}>
                          {tr("review.rules")}
                          <textarea rows={2} className={field + " h-auto py-2"} value={u.rules} onChange={(e) => patchDraft((d) => (d.uncertainties[i].rules = e.target.value))} />
                        </label>
                        <label className={label + " mt-2 max-w-xs"}>
                          {tr("review.closes")}
                          <input type="datetime-local" className={field} value={toLocalInput(u.closes_at)} onChange={(e) => e.target.value && patchDraft((d) => (d.uncertainties[i].closes_at = fromLocalInput(e.target.value)))} />
                        </label>
                        {u.kind === "choice" && (
                          <p className="mt-2 text-[12.5px] text-[var(--ink-muted)]">{(u.options ?? []).map((o) => o.label).join(" · ")}</p>
                        )}
                        {u.kind === "numeric" && (
                          <p className="mt-2 text-[12.5px] text-[var(--ink-muted)]">{tr("review.intervals", { unit: u.unit ?? "" })}: {(u.edges ?? []).join(" · ")}</p>
                        )}
                        <SeriesEditor
                          value={u.data_series ?? []}
                          enabled={enabledSources}
                          onChange={(next) => patchDraft((d) => (d.uncertainties[i].data_series = next))}
                        />
                      </div>
                    ))}
                  </div>
                </Section>
                <Section title={tr("review.branches")}>
                  <div className="grid gap-3 md:grid-cols-2">
                    {draft.branches.map((b, i) => (
                      <div key={b.key} className="rounded-lg border border-[var(--surface-3)] p-3.5" style={{ borderLeft: "3px solid " + branchColor[b.key] }}>
                        <div className="font-mono text-[11px] text-[var(--ink-dim)]">{b.outcomes.map((o) => o.uncertainty + "=" + o.outcome).join(" · ")}</div>
                        <label className={label + " mt-1.5"}>
                          {tr("review.name")}
                          <input className={field} value={b.name} onChange={(e) => patchDraft((d) => (d.branches[i].name = e.target.value))} />
                        </label>
                        <label className={label + " mt-2"}>
                          {tr("review.narrative")}
                          <textarea rows={3} className={field + " h-auto py-2"} value={b.narrative} onChange={(e) => patchDraft((d) => (d.branches[i].narrative = e.target.value))} />
                        </label>
                      </div>
                    ))}
                  </div>
                </Section>
                <Section title={tr("review.signposts") + " · " + tr("review.wildcards")}>
                  <ul className="flex flex-col gap-2">
                    {[...draft.signposts.map((s, i) => ({ s, i, kind: "signposts" as const })), ...draft.wildcards.map((s, i) => ({ s, i, kind: "wildcards" as const }))].map(({ s, i, kind }) => (
                      <li key={kind + s.key} className="flex flex-wrap items-start gap-3 rounded-lg border border-[var(--surface-3)] p-3">
                        <div className="min-w-0 flex-1">
                          <div className="font-mono text-[11px] text-[var(--ink-dim)]">
                            {kind === "signposts" ? tr("review.signposts") : tr("review.wildcards")} · {s.key}
                            {s.series ? " · " + tr("review.series", { name: s.series }) : ""} · {tr("signposts.closes", { date: fmt.day(s.closes_at) })}
                          </div>
                          <div className="mt-1 text-[13px]">{s.text}</div>
                          {"favors" in s && (
                            <div className="mt-1 text-[12px] text-[var(--ink-muted)]">
                              {tr("review.favors", { branches: (s as { favors: string[] }).favors.map(branchName).join(", ") })}
                            </div>
                          )}
                          <SeriesEditor
                            value={s.data_series ?? []}
                            enabled={enabledSources}
                            onChange={(next) => patchDraft((d) => (d[kind][i].data_series = next))}
                          />
                        </div>
                        <button
                          type="button"
                          className={ghost + " min-h-9"}
                          onClick={() => patchDraft((d) => { d[kind].splice(i, 1); })}
                        >
                          {tr("review.remove")}
                        </button>
                      </li>
                    ))}
                  </ul>
                </Section>
                <section className={card + " flex flex-col gap-3 p-5"}>
                  {(view.plan_problems ?? []).length > 0 && (
                    <div role="alert" className={"rounded-lg border p-3 text-[12.5px] " + badChip}>
                      <div className="font-medium">{tr("review.problems")}</div>
                      <ul className="mt-1 list-disc pl-5">{view.plan_problems!.map((p) => <li key={p}>{p}</li>)}</ul>
                    </div>
                  )}
                  <p className="text-[12.5px] text-[var(--ink-muted)]">{tr("review.planned", { n: view.planned_questions ?? 0 })}</p>
                  <details>
                    <summary className="cursor-pointer text-[13px] text-[var(--ink-muted)]" onClick={() => setJsonText(JSON.stringify(draft, null, 2))}>{tr("review.json")}</summary>
                    <textarea rows={14} className={field + " h-auto py-2 font-mono text-[12px]"} value={jsonText} onChange={(e) => setJsonText(e.target.value)} />
                    <button
                      type="button"
                      className={ghost + " mt-2"}
                      onClick={() => {
                        try {
                          setDraft(JSON.parse(jsonText) as Decomposition);
                          setDirty(true);
                        } catch {
                          setError(tr("review.jsonInvalid"));
                        }
                      }}
                    >
                      {tr("review.jsonApply")}
                    </button>
                  </details>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {dirty && <span className="mr-auto text-[12px] text-[#FCD34D]">{tr("review.unsaved")}</span>}
                    <button
                      type="button"
                      className={ghost}
                      disabled={busy || !dirty}
                      onClick={() => void action(async () => {
                        const v = await prApi<SituationView>("/situations/" + view.id + "/decomposition", "PUT", draft);
                        setView(v);
                        setDirty(false);
                      })}
                    >
                      {tr("review.save")}
                    </button>
                    <button
                      type="button"
                      className={primary}
                      disabled={busy || live || !enabled || (!dirty && (view.plan_problems ?? []).length > 0)}
                      onClick={() => void action(async () => {
                        if (dirty) await prApi("/situations/" + view.id + "/decomposition", "PUT", draft);
                        await prApi("/situations/" + view.id + "/approve", "POST", {});
                        await load(view.id);
                        await refreshList();
                        onChanged();
                      })}
                    >
                      {tr("review.approve", { n: view.planned_questions ?? 0 })}
                    </button>
                  </div>
                </section>
              </>
            )}

            {view.status === "approved" && view.decomposition && (
              <>
                <Section
                  title={tr("branches.title")}
                  aside={
                    <button
                      type="button"
                      className={primary}
                      disabled={busy || live || !validSwarm || !enabled || openTargets === 0}
                      onClick={() => setReview("forecast")}
                    >
                      {trajectory.length ? tr("forecast.again") : tr("forecast.action")}
                    </button>
                  }
                >
                  <p className="mb-3 text-[12px] text-[var(--ink-dim)]">{tr("branches.note")}</p>
                  {snapshot && !snapshot.complete && snapshot.missing.length > 0 && (
                    <p className="mb-3 text-[12.5px] text-[#FCD34D]">
                      {trajectory.length ? tr("branches.missing", { keys: snapshot.missing.join(", ") }) : tr("branches.none")}
                    </p>
                  )}
                  {openTargets === 0 && <p className="mb-3 text-[12.5px] text-[var(--ink-muted)]">{tr("forecast.noOpen")}</p>}
                  <ul className="flex flex-col gap-2.5">
                    {[...view.decomposition.branches]
                      .map((b) => ({ ...b, p: snapshot?.branches.find((x) => x.key === b.key)?.p ?? null }))
                      .sort((a, b) => (b.p ?? -1) - (a.p ?? -1))
                      .map((b) => (
                        <li key={b.key} className="rounded-lg border border-[var(--surface-3)] p-3.5">
                          <div className="flex items-baseline justify-between gap-3">
                            <div className="flex items-center gap-2">
                              <span className="h-2.5 w-2.5 rounded-full" style={{ background: branchColor[b.key] }} />
                              <span className="text-[14px] font-medium">{b.name}</span>
                              {snapshot?.realized_branch === b.key && <span className={chip + " " + okChip}>{tr("branches.realized")}</span>}
                            </div>
                            <span className="font-mono text-[15px] font-semibold">{pct(b.p)}</span>
                          </div>
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--surface-3)]">
                            <div className="h-full rounded-full" style={{ width: ((b.p ?? 0) * 100).toFixed(1) + "%", background: branchColor[b.key] }} />
                          </div>
                          <p className="mt-2 text-[12.5px] text-[var(--ink-muted)]">{b.narrative}</p>
                        </li>
                      ))}
                  </ul>
                </Section>

                <Section title={tr("tree.title")}>
                  <div className="flex flex-col gap-4">
                    {view.decomposition.uncertainties.map((u) => {
                      const rows = view.members.filter((m) => m.uncertainty === u.key);
                      const canonical = rows.find((m) => m.role === "uncertainty" || m.role === "check");
                      const canonicalQ = canonical ? questions.get(canonical.question_id) : undefined;
                      const outs = outcomesOf(u, canonicalQ, tr("tree.yes"), tr("tree.no"));
                      const label_ = (id: string) => outs.find((o) => o.id === id)?.label ?? id;
                      return (
                        <div key={u.key} className="rounded-lg border border-[var(--surface-3)] p-3.5">
                          <div className="text-[13.5px] font-medium">{u.text}</div>
                          <ul className="mt-2 flex flex-col divide-y divide-[var(--surface-3)]">
                            {rows.map((m) => {
                              const q = questions.get(m.question_id);
                              const s = snapshot?.members.find((x) => x.key === m.key);
                              const top = s?.distribution ? Object.entries(s.distribution).sort((a, b) => b[1] - a[1])[0] : null;
                              return (
                                <li key={m.key} className="flex flex-wrap items-center gap-2 py-2 text-[12.5px]">
                                  <span className={chip + " " + mutedChip}>{tr("tree.roles." + m.role)}</span>
                                  {m.path.length > 0 && (
                                    <span className="text-[var(--ink-muted)]">
                                      {tr("tree.if", {
                                        path: m.path.map((p) => {
                                          const prev = view.decomposition!.uncertainties.find((x) => x.key === p.uncertainty)!;
                                          const prevQ = questions.get(view.members.find((x) => x.uncertainty === p.uncertainty && (x.role === "uncertainty" || x.role === "check"))?.question_id ?? "");
                                          return prev.key + " = " + (outcomesOf(prev, prevQ, tr("tree.yes"), tr("tree.no")).find((o) => o.id === p.outcome)?.label ?? p.outcome);
                                        }).join(", "),
                                      })}
                                    </span>
                                  )}
                                  <span className="ml-auto flex items-center gap-2">
                                    {q?.condition_status === "failed" ? (
                                      <span className={chip + " " + mutedChip}>{tr("tree.void")}</span>
                                    ) : q && q.outcome !== null ? (
                                      <span className={chip + " " + okChip}>{tr("tree.resolved", { outcome: q.kind === "binary" || !q.kind ? (q.outcome === 1 ? tr("tree.yes") : tr("tree.no")) : label_(String(q.outcome)) })}</span>
                                    ) : s?.p !== null && s?.p !== undefined ? (
                                      <span className="font-mono font-semibold">{tr("tree.yes")} {pct(s.p)}</span>
                                    ) : top ? (
                                      <span className="font-mono font-semibold">{label_(top[0])} {pct(top[1])}</span>
                                    ) : (
                                      <span className="text-[var(--ink-dim)]">{tr("tree.noForecast")}</span>
                                    )}
                                    {s?.calibrator_guard && <span className={chip + " " + warnChip} title={tr("tree.guard")}>!</span>}
                                    <button type="button" className="text-[12px] text-[var(--accent)] hover:underline" onClick={() => onOpenQuestion(m.question_id)}>
                                      {tr("tree.open")}
                                    </button>
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                          {canonicalQ && canonicalQ.outcome === null && (
                            <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-[var(--surface-3)] pt-2.5">
                              <span className="text-[12px] text-[var(--ink-muted)]">{tr("tree.resolveAs", { key: u.key })}</span>
                              {u.kind === "numeric" ? (
                                <>
                                  <input
                                    type="number"
                                    aria-label={tr("tree.value")}
                                    placeholder={tr("tree.value")}
                                    className={field + " mt-0 h-9 w-36"}
                                    value={values[u.key] ?? ""}
                                    onChange={(e) => setValues({ ...values, [u.key]: e.target.value })}
                                  />
                                  <button type="button" className={ghost + " min-h-9"} disabled={busy || values[u.key] === undefined || values[u.key] === ""} onClick={() => void action(() => resolve(u.key, Number(values[u.key])))}>
                                    {tr("tree.resolve")}
                                  </button>
                                </>
                              ) : (
                                outs.map((o) => (
                                  <button key={o.id} type="button" className={ghost + " min-h-9"} disabled={busy} onClick={() => void action(() => resolve(u.key, o.id))}>
                                    {o.label}
                                  </button>
                                ))
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </Section>

                {view.members.some((m) => m.role === "signpost" || m.role === "wildcard") && (
                  <Section title={tr("signposts.title")}>
                    <ul className="flex flex-col divide-y divide-[var(--surface-3)]">
                      {view.members.filter((m) => m.role === "signpost" || m.role === "wildcard").map((m) => {
                        const q = questions.get(m.question_id);
                        const s = snapshot?.members.find((x) => x.key === m.key);
                        return (
                          <li key={m.key} className="flex flex-wrap items-center gap-2 py-2.5 text-[12.5px]">
                            <span className={chip + " " + mutedChip}>{tr("tree.roles." + m.role)}</span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-[13px]">{q?.text}</span>
                              <span className="text-[11.5px] text-[var(--ink-dim)]">
                                {tr("signposts.closes", { date: fmt.day(q?.closes_at) })}
                                {m.favors.length > 0 && " · " + tr("review.favors", { branches: m.favors.map(branchName).join(", ") })}
                              </span>
                            </span>
                            {q && q.outcome !== null ? (
                              <span className={chip + " " + okChip}>{tr("tree.resolved", { outcome: q.outcome === 1 ? tr("tree.yes") : tr("tree.no") })}</span>
                            ) : (
                              <>
                                <span className="font-mono font-semibold">{pct(s?.p)}</span>
                                <button type="button" className={ghost + " min-h-9"} disabled={busy} onClick={() => void action(() => resolve(m.key, "yes"))}>{tr("tree.yes")}</button>
                                <button type="button" className={ghost + " min-h-9"} disabled={busy} onClick={() => void action(() => resolve(m.key, "no"))}>{tr("tree.no")}</button>
                              </>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </Section>
                )}

                {snapshot && (
                  <Section title={tr("coherence.title")}>
                    {snapshot.coherence.conditional.length === 0 && Object.values(snapshot.coherence.series).every((s) => s.every((p) => Math.abs(p.adjustment) < 1e-9)) ? (
                      <p className="text-[12.5px] text-[var(--ink-muted)]">{tr("coherence.ok")}</p>
                    ) : (
                      <ul className="flex flex-col gap-2 text-[12.5px]">
                        {snapshot.coherence.conditional.map((c) => (
                          <li key={c.uncertainty} className={c.flagged ? "text-[#FCD34D]" : "text-[var(--ink-muted)]"}>
                            {tr("coherence.conditional", { key: c.uncertainty, gap: (c.gap * 100).toFixed(1) + " pp" })}
                            {c.flagged && <span className="block text-[11.5px]">{tr("coherence.flagged")}</span>}
                          </li>
                        ))}
                        {Object.entries(snapshot.coherence.series).map(([name, points]) =>
                          points.some((p) => Math.abs(p.adjustment) > 1e-9) ? (
                            <li key={name} className="text-[var(--ink-muted)]">
                              {tr("coherence.series", { name })}
                              <span className="block font-mono text-[11.5px]">
                                {points.map((p) => tr("coherence.adjusted", { key: p.key, raw: pct(p.raw), coherent: pct(p.coherent) })).join(" · ")}
                              </span>
                            </li>
                          ) : null,
                        )}
                      </ul>
                    )}
                  </Section>
                )}

                <Section title={tr("trajectory.title")}>
                  {trajectory.length === 0 ? (
                    <p className="text-[12.5px] text-[var(--ink-muted)]">{tr("trajectory.empty")}</p>
                  ) : (
                    <>
                      <TrajectoryChart points={trajectory} colors={branchColor} />
                      <ol className="mt-3 flex flex-col gap-1 text-[12px] text-[var(--ink-muted)]">
                        {[...trajectory].reverse().slice(0, 8).map((p) => (
                          <li key={p.run_id}>
                            <span className="font-mono">{fmt.date(p.computed_at)}</span> · {tr("trajectory." + p.origin)}
                            {p.alerts.length > 0 && (
                              <span className="text-[#FCD34D]">
                                {" · " + p.alerts.map((a) =>
                                  a.type === "branch_moved"
                                    ? tr("alerts.branch_moved", { branch: branchName(a.branch ?? ""), from: pct(a.from), to: pct(a.to) })
                                    : tr("alerts.signpost_resolved", { signpost: a.signpost ?? "" }),
                                ).join(" · ")}
                              </span>
                            )}
                          </li>
                        ))}
                      </ol>
                    </>
                  )}
                </Section>

                <Section title={tr("tracking.title")}>
                  <p className="max-w-[80ch] text-[12.5px] text-[var(--ink-muted)]">{tr("tracking.intro")}</p>
                  {view.tracking && (view.tracking.status === "active" || view.tracking.status === "paused") ? (
                    <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px]">
                      <span>
                        {tr("tracking.status", {
                          status: tr("trackingStatus." + view.tracking.status),
                          runs: view.tracking.runs,
                          spent: view.tracking.spent_reserved_usd.toFixed(2),
                          total: view.tracking.budget_total_usd.toFixed(2),
                        })}
                      </span>
                      {view.tracking.status === "active" && <span className="text-[var(--ink-muted)]">{tr("tracking.next", { date: fmt.date(view.tracking.next_run_at) })}</span>}
                      {view.tracking.reason && <span className="text-[#FCD34D]">{tr("tracking.reason", { reason: view.tracking.reason })}</span>}
                      <button type="button" className={ghost + " ml-auto"} disabled={busy} onClick={() => void action(async () => { await prApi("/situations/" + view.id + "/tracking", "DELETE"); await load(view.id); await refreshList(); })}>
                        {tr("tracking.revoke")}
                      </button>
                    </div>
                  ) : (
                    <div className="mt-3 flex flex-wrap items-end gap-3">
                      <label className={label}>
                        {tr("tracking.cadence")}
                        <select className={field + " w-32"} value={cadence} onChange={(e) => setCadence(Number(e.target.value) as 7 | 14 | 30)}>
                          {[7, 14, 30].map((d) => <option key={d} value={d}>{tr("tracking.days", { n: d })}</option>)}
                        </select>
                      </label>
                      <label className={label}>
                        {tr("tracking.total")}
                        <input type="number" min={1} step={1} className={field + " w-32"} value={total} onChange={(e) => setTotal(Number(e.target.value))} />
                      </label>
                      <label className={label}>
                        {tr("tracking.ends")}
                        <input type="datetime-local" className={field} value={ends} onChange={(e) => setEnds(e.target.value)} />
                      </label>
                      <label className={label}>
                        {tr("tracking.scope")}
                        <select className={field} value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
                          <option value="all_open">{tr("tracking.scopeAll")}</option>
                          <option value="tree_and_signposts">{tr("tracking.scopeTree")}</option>
                        </select>
                      </label>
                      <button type="button" className={primary} disabled={busy || !validSwarm || !enabled || !ends || total <= 0} onClick={() => setReview("tracking")}>
                        {tr("tracking.schedule")}
                      </button>
                    </div>
                  )}
                </Section>

                {report && (
                  <Section title={tr("evaluation.title")}>
                    <p className="text-[13px]">{tr("evaluation.body", { scored: report.resolved_scored, signposts: report.signposts_resolved, snapshots: report.snapshots })}</p>
                    {report.branch_score && (
                      <p className="mt-1.5 text-[13px]">
                        {tr("evaluation.branch", {
                          branch: branchName(report.branch_score.realized_branch),
                          brier: report.branch_score.brier.toFixed(3),
                          log: report.branch_score.log_score.toFixed(3),
                        })}
                      </p>
                    )}
                    <ul className="mt-2 text-[12.5px] text-[var(--ink-muted)]">
                      {report.members.filter((m) => m.brier_last !== undefined).map((m) => (
                        <li key={m.key}>
                          {tr("evaluation.member", {
                            key: m.key,
                            last: m.brier_last!.toFixed(3),
                            avg: m.brier_time_averaged === null || m.brier_time_averaged === undefined ? "—" : m.brier_time_averaged.toFixed(3),
                          })}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-2 text-[11.5px] text-[var(--ink-dim)]">{report.note}</p>
                  </Section>
                )}
              </>
            )}
          </>
        )}
      </main>

      {review && view && config && (
        <div role="dialog" aria-modal="true" aria-labelledby="pr-situation-review" onKeyDown={(e) => e.key === "Escape" && !busy && setReview(null)} className="fixed inset-0 z-[100] flex items-center justify-center bg-[rgba(5,8,12,0.85)] p-6">
          <div className="w-full max-w-lg rounded-2xl border border-[var(--surface-3)] bg-[var(--surface-2)] p-6 shadow-[0_24px_64px_rgba(0,0,0,0.5)]">
            <h2 id="pr-situation-review" className="text-xl font-semibold">{tr("cost." + review + "Title")}</h2>
            <p className="mt-3 text-[13.5px]">
              {review === "decompose"
                ? tr("cost.decompose", { model: config.analysts[0]?.provider + "/" + config.analysts[0]?.model_id, cap: perQuestion.toFixed(2) })
                : review === "forecast"
                  ? tr("cost.forecast", { n: openTargets, per: perQuestion.toFixed(2), cap: (openTargets * perQuestion).toFixed(2) })
                  : tr("cost.tracking", { cadence, ends: fmt.date(ends ? fromLocalInput(ends) : null), total: total.toFixed(2), run: (openTargets * perQuestion).toFixed(2) })}
            </p>
            {review === "decompose" && proposeWithSim && config.simulation && (
              <p className="mt-2 text-[13px]">
                {tr("proposer.cost", { calls: simulationCalls(config.simulation), cap: config.simulation.budget_usd.toFixed(2) })}
              </p>
            )}
            {review === "tracking" && (
              <>
                <p className={"mt-3 rounded-lg border px-3 py-2 text-[12.5px] " + warnChip}>{tr("cost.recurring")}</p>
                {config.analysts.some((a) => ["claude_code", "codex", "devin", "agy"].includes(a.provider)) && (
                  <p className="mt-2 text-[12px] text-[var(--ink-muted)]">{tr("tracking.cliNote")}</p>
                )}
              </>
            )}
            {!(review === "decompose" && proposeWithSim && config.simulation) && (
              <p className="mt-2 text-[12px] text-[var(--ink-dim)]">{tr("cost.noSimulation")}</p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" autoFocus className={ghost} disabled={busy} onClick={() => setReview(null)}>{t("common.cancel")}</button>
              <button type="button" className={primary} disabled={busy} onClick={() => void action(confirmReview)}>{tr("cost.confirm")}</button>
            </div>
          </div>
        </div>
      )}

      {creating && (
        <div role="dialog" aria-modal="true" aria-labelledby="pr-new-situation" onKeyDown={(e) => e.key === "Escape" && !busy && setCreating(false)} className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-[rgba(5,8,12,0.85)] p-6">
          <form
            className="w-full max-w-xl rounded-2xl border border-[var(--surface-3)] bg-[var(--surface-2)] p-6 shadow-[0_24px_64px_rgba(0,0,0,0.5)]"
            onSubmit={(e) => {
              e.preventDefault();
              void action(async () => {
                const created = await prApi<{ id: string }>("/situations", "POST", {
                  title, description, horizon_end: new Date(horizon + "T23:59:00").toISOString(),
                });
                setCreating(false);
                setTitle("");
                setDescription("");
                setHorizon("");
                await refreshList();
                setSelected(created.id);
              });
            }}
          >
            <h2 id="pr-new-situation" className="text-xl font-semibold">{tr("create.title")}</h2>
            <p className="mt-1.5 text-[13px] text-[var(--ink-muted)]">{tr("create.intro")}</p>
            <label className={label + " mt-4"}>
              {tr("create.name")}
              <input required autoFocus minLength={3} className={field + " h-11"} value={title} placeholder={tr("create.namePlaceholder")} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className={label + " mt-3"}>
              {tr("create.description")}
              <textarea required minLength={10} rows={4} className={field + " h-auto py-2.5"} value={description} placeholder={tr("create.descriptionPlaceholder")} onChange={(e) => setDescription(e.target.value)} />
            </label>
            <label className={label + " mt-3 max-w-xs"}>
              {tr("create.horizon")}
              <input required type="date" className={field + " h-11"} value={horizon} onChange={(e) => setHorizon(e.target.value)} />
              <span className="mt-1 block text-[11.5px] text-[var(--ink-dim)]">{tr("create.horizonHint")}</span>
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className={ghost} disabled={busy} onClick={() => setCreating(false)}>{t("common.cancel")}</button>
              <button type="submit" className={primary} disabled={busy || !enabled}>{tr("create.submit")}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

