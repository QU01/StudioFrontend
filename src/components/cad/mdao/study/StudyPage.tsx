"use client";

// Un estudio de principio a fin: acoplar aire y estructura (`aero`) u optimizar la forma (`shape`). El borrador se guarda
// solo en este navegador; lo lanzado vive en el servidor.

import { useCallback, useEffect, useState } from "react";
import { useLocale, useT } from "@/lib/i18n";
import { cancelAero, getAeroJob, getAeroOptions, isActive as aeroActive, listAeroJobs, solidsFor, startAero, suggest as suggestAero, type AeroJob, type AeroOptions, type AeroRequest } from "@/lib/aeroelastic";
import { listFemMaterials, type LibraryMaterial } from "@/lib/fem";
import { cancelShape, estimate, getShapeJob, getShapeOptions, isActive as shapeActive, listShapeJobs, startDefaults, startShape, suggest as suggestShape, variables, type ShapeJob, type ShapeRequest, type ShapeStart } from "@/lib/mdaoShape";
import { aeroChecks, around, canStart, duration, getStudies, gradientSeconds, num, shapeChecks, type StepId } from "@/lib/mdaoStudies";
import { geometryLabel } from "@/lib/meshing";
import { Frame, Rail, StudyCard } from "./Frame";
import { AeroResult, AeroRun, ShapeResult, ShapeRun } from "./Follow";
import { AeroModel, Coupling, Review, ShapeMethod, ShapeModel, ShapeProblem, type PlanRow } from "./Prepare";
import { Button, Failure, FOCUS, body } from "./ui";

export interface StudyPageProps {
  active: boolean;
  jobId?: string;
  cfdRunId?: string;
  meshRunId?: string;
  onHome: () => void;
  onAero: () => void;
  onSens: (loopId: string | null) => void;
  onShape: (jobId: string) => void;
  onScenario: () => void;
}

const POLL_MS = 2500;
const read = <T,>(key: string): T | null => { try { return JSON.parse(window.localStorage.getItem(key) ?? "null") as T | null; } catch { return null; } };
const write = (key: string, value: unknown) => { try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* sin almacenamiento: el borrador dura lo que la página */ } };

/** Trabajo que se sigue: se abre el que se pide y se refresca mientras esté en marcha. */
function useJob<J extends { job_id: string }>(active: boolean, get: (id: string) => Promise<J | null>, live: (j: J) => boolean, first?: string) {
  const [job, setJob] = useState<J | null>(null);
  useEffect(() => { if (first) void get(first).then((j) => j && setJob(j)); }, [first, get]);
  const follow = job && live(job) ? job.job_id : null;
  useEffect(() => {
    if (!active || !follow) return;
    const id = setInterval(() => void get(follow).then((j) => j && setJob((now) => (now?.job_id === j.job_id ? j : now))), POLL_MS);
    return () => clearInterval(id);
  }, [active, follow, get]);
  return [job, setJob] as const;
}

const aeroLive = (j: AeroJob) => aeroActive(j.status);
const shapeLive = (j: ShapeJob) => shapeActive(j.status);

function Ends({ kind, step, onGo, onHome }: { kind: "aero" | "shape"; step: StepId; onGo: (s: StepId) => void; onHome: () => void }) {
  const t = useT();
  const { prev, next } = around(kind, step);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Button onClick={() => (prev ? onGo(prev) : onHome())}>{t(prev ? "mdao.study.back" : "mdao.study.backHome")}</Button>
      {next && step !== "review" ? <Button main data-testid="study-next" onClick={() => onGo(next)}>{t("mdao.study.next")}</Button> : null}
    </div>
  );
}

function Loading({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  const t = useT();
  if (!failed) return <p style={body} aria-busy="true">{t("mdao.aero.loading")}</p>;
  return <Failure>{t("mdao.aero.loadError")}{" "}<button type="button" className={FOCUS} style={{ textDecoration: "underline" }} onClick={onRetry}>{t("mdao.study.retry")}</button></Failure>;
}

const DRAFT = { aero: "quasar.mdao.draft.aero", shape: "quasar.mdao.draft.shape" };

export function AeroStudy({ active, jobId, cfdRunId, meshRunId, onHome, onSens, onShape }: StudyPageProps) {
  const t = useT();
  const { locale } = useLocale();
  const [options, setOptions] = useState<AeroOptions | null | "error">(null);
  const [materials, setMaterials] = useState<LibraryMaterial[]>([]);
  const [others, setOthers] = useState<AeroJob[]>([]);
  const [req, setReq] = useState<AeroRequest | null>(null);
  const [step, setStep] = useState<StepId>(jobId ? "result" : "model");
  const [job, setJob] = useJob(active, getAeroJob, aeroLive, jobId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [found, library, list] = await Promise.all([getAeroOptions(), listFemMaterials(), listAeroJobs()]);
    setOptions(found ?? "error");
    setMaterials(library);
    setOthers(list ?? []);
    if (!found) return;
    const saved = cfdRunId || meshRunId ? null : read<AeroRequest>(DRAFT.aero);
    const usable = saved && found.fluids.some((f) => f.run_id === saved.cfd_run_id) && found.solids.some((s) => s.run_id === saved.fem_mesh_run_id);
    setReq((r) => r ?? { max_iterations: 12, ...(usable ? saved : suggestAero(found, cfdRunId, meshRunId)) });
  }, [cfdRunId, meshRunId]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  useEffect(() => { if (req) write(DRAFT.aero, req); }, [req]);

  const act = async (work: () => Promise<AeroJob>, then?: StepId) => {
    setBusy(true); setError(null);
    try { setJob(await work()); if (then) setStep(then); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const shown: StepId = step === "result" && job && aeroLive(job) ? "run" : step;
  const rail = <Rail kind="aero" step={shown} reachable={(s) => (s === "run" || s === "result" ? !!job : true)} onGo={setStep} />;

  if (shown === "run" || shown === "result")
    return (
      <Frame rail={rail}>
        {!job ? <p style={body}>{t(jobId ? "mdao.study.loading" : "mdao.study.run.empty")}</p> : shown === "run"
          ? <AeroRun job={job} busy={busy} onStop={() => void act(() => cancelAero(job.job_id))} onResult={() => setStep("result")} />
          : <AeroResult job={job} onAgain={() => { setReq({ max_iterations: 12, ...job.request }); setStep("model"); }} onSens={onSens} onShape={onShape} />}
        {error ? <Failure>{error}</Failure> : null}
      </Frame>
    );
  if (!options || options === "error" || !req) return <Frame rail={rail}><Loading failed={options === "error"} onRetry={() => void load()} /></Frame>;

  const set = (patch: Partial<AeroRequest>) => setReq((r) => (r ? { ...r, ...patch } : r));
  const fluid = options.fluids.find((f) => f.run_id === req.cfd_run_id);
  const solid = solidsFor(fluid, options.solids).find((p) => p.solid.run_id === req.fem_mesh_run_id)?.solid;
  const part = geometryLabel(solid?.geometry ?? fluid?.geometry ?? "") || "—";
  const material = materials.find((m) => m.id === req.material)?.name ?? req.material;
  const live = others.some((j) => aeroLive(j)) && !(job && !aeroLive(job));
  const checks = aeroChecks(req, options, live);
  const tol = num(req.tolerance * 100, Math.max(0, Math.round(-Math.log10(req.tolerance)) - 2), locale);
  const last = others.find((j) => j.status === "converged") as (AeroJob & { started_at?: string; finished_at?: string }) | undefined;
  const took = last?.started_at && last.finished_at ? (Date.parse(last.finished_at) - Date.parse(last.started_at)) / 1000 : null;
  const card = (
    <StudyCard sentence={t("mdao.study.sentenceAero", { part, alpha: num(req.alpha_deg, 1, locale) })} checks={checks}
      facts={[[t("mdao.study.fact.part"), part], [t("mdao.study.fact.flight"), `M ${num(fluid?.mach, 2, locale)} · ${num(req.alpha_deg, 1, locale)}°`], [t("mdao.study.fact.material"), material], [t("mdao.study.fact.solid"), solid?.elements ? t("mdao.study.fact.elements", { n: solid.elements.toLocaleString(locale) }) : "—"]]}
      cost={took ? `≈ ${duration(took, locale)}` : "—"} costNote={t("mdao.study.review.costAero")} />
  );
  const rows: PlanRow[] = [
    { id: "part", step: "model", text: `${part}, ${material}` },
    { id: "goal", step: "model", text: t("mdao.study.review.goalAero") },
    { id: "compute", step: "model", text: `M ${num(fluid?.mach, 2, locale)}, ${num(req.alpha_deg, 1, locale)}°. ${t("mdao.study.review.air", { order: req.order ?? 1, where: t(req.cpu ? "mdao.study.review.cpuShort" : "mdao.study.review.gpu") })}` },
    { id: "coupling", step: "coupling", text: t("mdao.study.review.loops", { tol }) },
  ];
  return (
    <Frame rail={rail} card={card}>
      {shown === "model" ? <AeroModel req={req} set={set} options={options} materials={materials} /> : null}
      {shown === "coupling" ? <Coupling points={null} tolerance={req.tolerance} laps={req.max_iterations ?? 12} onTolerance={(v) => set({ tolerance: v })} onLaps={(v) => set({ max_iterations: v })} /> : null}
      {shown === "review" ? <Review rows={rows} checks={checks} name={req.title} onName={(v) => set({ title: v })} cpu={req.cpu} onCpu={(v) => set({ cpu: v })} costNote={`${t("mdao.study.review.costAero")}. ${took ? t("mdao.study.review.lastTook", { time: duration(took, locale) }) : ""}`} busy={busy} startable={canStart(checks)} error={error ? <Failure>{error}</Failure> : null} onGo={setStep} onLaunch={() => void act(() => startAero(req), "run")} /> : null}
      <Ends kind="aero" step={shown} onGo={setStep} onHome={onHome} />
    </Frame>
  );
}

export function ShapeStudy({ active, jobId, meshRunId: startJobId, onHome, onAero, onScenario }: StudyPageProps) {
  const t = useT();
  const { locale } = useLocale();
  const [starts, setStarts] = useState<ShapeStart[] | null | "error">(null);
  const [req, setReq] = useState<ShapeRequest | null>(null);
  const [from, setFrom] = useState<AeroJob | null>(null);
  const [taken, setTaken] = useState(false);
  const [materials, setMaterials] = useState<LibraryMaterial[]>([]);
  const [perGradient, setPerGradient] = useState<number | null>(null);
  const [step, setStep] = useState<StepId>(jobId ? "result" : "model");
  const [job, setJob] = useJob(active, getShapeJob, shapeLive, jobId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [found, shapes, loops, library] = await Promise.all([getShapeOptions(), listShapeJobs(), listAeroJobs(), listFemMaterials()]);
    setMaterials(library);
    void getStudies().then((s) => s && setPerGradient(gradientSeconds(s.studies)));
    setStarts(found?.starts ?? "error");
    setTaken((shapes ?? []).some((j) => shapeActive(j.status)) || (loops ?? []).some((j) => aeroActive(j.status)));
    if (!found) return;
    const saved = startJobId ? null : read<ShapeRequest>(DRAFT.shape);
    const fresh = suggestShape(found.starts, t("mdao.shape.defaultName"));
    const asked = found.starts.find((s) => s.job_id === startJobId);
    setReq((r) => r ?? (saved && found.starts.some((s) => s.job_id === saved.start_job_id) ? saved : asked ? { ...fresh, ...startDefaults(asked, "yield") } : fresh));
  }, [startJobId, t]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  useEffect(() => { if (req?.start_job_id) write(DRAFT.shape, req); }, [req]);
  const base = (step === "run" || step === "result" ? job?.request : req)?.start_job_id;
  useEffect(() => {
    let live = true;
    if (base) void getAeroJob(base).then((j) => live && setFrom(j));
    return () => { live = false; };
  }, [base]);

  const act = async (work: () => Promise<ShapeJob>, then?: StepId) => {
    setBusy(true); setError(null);
    try { setJob(await work()); if (then) setStep(then); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const rail = <Rail kind="shape" step={step} reachable={(s) => (s === "run" || s === "result" ? !!job : true)} onGo={setStep} />;

  if (step === "run" || step === "result") {
    const running = !!job && shapeLive(job) && (step === "run" || job.points.length < 2);
    return (
      <Frame rail={rail}>
        {!job ? <p style={body}>{t(jobId ? "mdao.study.loading" : "mdao.study.run.empty")}</p> : running || step === "run"
          ? <ShapeRun job={job} busy={busy} onStop={() => void act(() => cancelShape(job.job_id))} onResult={() => setStep("result")} />
          : <ShapeResult job={job} first={from?.request.order === 1} onAgain={() => { setReq({ ...job.request }); setStep("method"); }} />}
        {error ? <Failure>{error}</Failure> : null}
      </Frame>
    );
  }
  if (!starts || starts === "error" || !req) return <Frame rail={rail}><Loading failed={starts === "error"} onRetry={() => void load()} /></Frame>;

  const set = (patch: Partial<ShapeRequest>) => setReq((r) => (r ? { ...r, ...patch } : r));
  const start = starts.find((s) => s.job_id === req.start_job_id);
  const cost = estimate(start, req);
  const checks = shapeChecks(req, start, taken && !(job && !shapeLive(job)));
  // Sin ningún cálculo de sensibilidades medido, el tiempo es sólo el del aire: un mínimo.
  const time = cost ? cost.minutes * 60 + (perGradient ?? 0) * cost.adjoints : null;
  const timeText = time === null ? "—" : `${perGradient ? "≈" : "≥"} ${duration(time, locale)}`;
  const n = variables(req), stress = t(`mdao.study.stressLimit.${req.stress}`);
  const costNote = cost ? `${cost.cfd} ${t("mdao.study.method.air")}, ${cost.fem} ${t("mdao.study.method.solid")}, ${cost.adjoints} ${t("mdao.study.method.grads")}` : "—";
  const card = (
    <StudyCard sentence={t("mdao.study.sentenceShape", { goal: t(`mdao.study.goal.${req.objective}`), n, stress })} checks={checks}
      facts={[[t("mdao.study.fact.from"), start?.title ?? "—"], [t("mdao.study.fact.lift"), `CL ${num(start?.cl, 4, locale)}`], [t("mdao.study.fact.drag"), `Cd ${num(start?.cd, 5, locale)}`], [t("mdao.study.fact.material"), materials.find((m) => m.id === from?.request.material)?.name ?? from?.request.material ?? "—"]]}
      cost={timeText} costNote={costNote} />
  );
  const rows: PlanRow[] = [
    { id: "part", step: "model", text: start?.title ?? "—" },
    { id: "goal", step: "problem", text: t(`mdao.study.goal.${req.objective}`) },
    { id: "vars", step: "problem", text: t("mdao.study.review.varsShape", { n, mm: num(req.max_move_mm, req.max_move_mm < 10 ? 1 : 0, locale), axis: req.direction }) },
    { id: "limits", step: "problem", text: t("mdao.study.review.limitsShape", { cl: num(start?.cl, 4, locale), stress }) },
    { id: "coupling", step: "coupling", text: t("mdao.study.review.loops", { tol: num(0.001, 3, locale) }) },
    { id: "method", step: "method", text: t("mdao.study.review.methodShape", { n: req.steps }) },
  ];
  const props = { req, set, starts, from: from?.request ?? null };
  return (
    <Frame rail={rail} card={card}>
      {step === "model" ? <ShapeModel {...props} onAero={onAero} /> : null}
      {step === "problem" ? <ShapeProblem {...props} /> : null}
      {step === "coupling" ? <Coupling points={n} tolerance={1e-5} laps={30} /> : null}
      {step === "method" ? <ShapeMethod {...props} time={timeText} onScenario={onScenario} /> : null}
      {step === "review" ? <Review rows={rows} checks={checks} name={req.title} onName={(v) => set({ title: v })} costNote={`${timeText}: ${costNote}.`} busy={busy} startable={canStart(checks)} error={error ? <Failure>{error}</Failure> : null} onGo={setStep} onLaunch={() => void act(() => startShape(req), "run")} /> : null}
      <Ends kind="shape" step={step} onGo={setStep} onHome={onHome} />
    </Frame>
  );
}
