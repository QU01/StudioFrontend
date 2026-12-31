"use client";

// Sensibilidades por adjunto (MD-5 y MD-8): de un lazo aeroelástico o una corrida del sólido ya terminados, cuánto cambia
// cada magnitud al mover el ángulo, el material, las cargas o la forma. Se elige por nombre; los ids son del backend.

import { useCallback, useEffect, useState } from "react";
import { Play, Square } from "lucide-react";
import {
  cancelSens, defaults, directionName, functionValue, getSensJob, getSensOptions, holdLift, isActive, listSensJobs, number, resultNotes, rows, startSens, suggestSource,
  type SensItem, type SensJob, type SensParameter, type SensRequest, type SensResultFunction, type SensRow, type SensSource,
} from "@/lib/mdaoSensitivity";
import { duration } from "@/lib/simBatch";
import { useLocale, useT } from "@/lib/i18n";
import { openInCad } from "@/stores/cadNavigation";
import { Badge, Notice, Panel, PanelHeader } from "@/components/phy/ui";
import { BUTTON, Field, ghostStyle, mainStyle, inputStyle, labelStyle, monoStyle } from "./parts";

const TONE = { queued: "dim", running: "dim", done: "ok", cancelled: "dim", interrupted: "warn", error: "err" } as const;
const GROUPS = [
  { id: "conditions", kinds: ["alpha", "mach", "pressure", "temperature"] },
  { id: "material", kinds: ["young", "density", "poisson"] },
  { id: "loads", kinds: ["air_load", "load", "gravity", "rpm"] },
  { id: "shape", kinds: ["shape"] },
];
const small = { ...monoStyle, fontSize: "13px", lineHeight: 1.6 };

const toggled = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

export function SensitivityPanel({ active, jobId, cfdRunId, meshRunId }: { active: boolean; jobId?: string; cfdRunId?: string; meshRunId?: string }) {
  const t = useT();
  const [sources, setSources] = useState<SensSource[] | null | "error">(null);
  const [req, setReq] = useState<SensRequest>(() => defaults(undefined));
  const [jobs, setJobs] = useState<SensJob[]>([]);
  const [shown, setShown] = useState<SensJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [found, list] = await Promise.all([getSensOptions(), listSensJobs()]);
    setSources(found?.sources ?? "error");
    if (found) setReq((r) => (found.sources.some((s) => s.id === r.source_id) ? r : defaults(suggestSource(found.sources, cfdRunId, meshRunId))));
    setJobs(list ?? []);
    const first = jobId ?? list?.[0]?.job_id;
    if (first) {
      const full = await getSensJob(first);
      setShown((s) => s ?? full);
    }
  }, [jobId, cfdRunId, meshRunId]);

  useEffect(() => {
    if (active) void Promise.resolve().then(load);
  }, [active, load]);

  const following = shown && isActive(shown.status) ? shown.job_id : null;
  useEffect(() => {
    if (!active || !following) return;
    const id = setInterval(() => {
      void getSensJob(following).then((next) => {
        if (!next) return; // un fallo de red no borra lo que se ve
        setShown((s) => (s?.job_id === next.job_id ? next : s));
        setJobs((all) => all.map((j) => (j.job_id === next.job_id ? { ...j, status: next.status } : j)));
      });
    }, 2500);
    return () => clearInterval(id);
  }, [active, following]);

  const act = async (work: () => Promise<SensJob>) => {
    setBusy(true);
    setError(null);
    try {
      setShown(await work());
      setJobs((await listSensJobs()) ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (sources === null) return <span style={monoStyle} aria-busy="true">{t("mdao.sens.loading")}</span>;
  if (sources === "error")
    return (
      <Notice tone="err">
        {t("mdao.sens.loadError")}{" "}
        <button type="button" onClick={() => void load()} style={{ textDecoration: "underline" }}>{t("mdao.sens.retry")}</button>
      </Notice>
    );

  const source = sources.find((s) => s.id === req.source_id);
  const running = jobs.some((j) => isActive(j.status)) || !!following;
  const lists = [
    { label: "mdao.sens.loops", items: sources.filter((s) => s.kind === "coupled") },
    { label: "mdao.sens.solids", items: sources.filter((s) => s.kind !== "coupled" && !s.batch) },
    { label: "mdao.sens.batches", items: sources.filter((s) => s.kind !== "coupled" && s.batch) },
  ].filter((g) => g.items.length);
  const sourceName = (s: SensSource) =>
    [s.title ?? (s.kind === "coupled" ? t("mdao.sens.loop") : null), s.kind === "static" ? t("mdao.sens.staticRun") : s.kind === "modal" ? t("mdao.sens.modalRun") : null, s.created_at ? new Date(s.created_at).toLocaleDateString() : null, s.id].filter(Boolean).join(" · ");
  const paramName = (p: SensParameter) => (p.kind === "shape" ? `${p.name} (${t("mdao.sens.points", { count: p.count ?? 0 })})` : itemName(t, "param", p));

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[380px_minmax(0,1fr)]">
      <Panel>
        <span style={small}>{t("mdao.sens.hint")}</span>
        {sources.length === 0 ? <Notice tone="warn">{t("mdao.sens.noSources")}</Notice> : null}
        <Field id="sens-source" label={t("mdao.sens.source")}>
          <select id="sens-source" style={inputStyle} value={req.source_id} onChange={(e) => setReq(defaults(sources.find((s) => s.id === e.target.value)))}>
            {lists.map((g) => (
              <optgroup key={g.label} label={t(g.label)}>
                {g.items.map((s) => <option key={s.id} value={s.id}>{sourceName(s)}</option>)}
              </optgroup>
            ))}
          </select>
        </Field>
        {source?.blocked ? <Notice tone="err">{t("mdao.sens.blocked", { why: source.blocked })}</Notice> : null}
        {source?.notes.length ? <Notice tone="warn">{source.notes.map((n) => t(`mdao.sens.note.${n.code}`, { value: n.value ?? "" })).join("\n")}</Notice> : null}
        {source ? (
          <>
            <Checks
              title={t("mdao.sens.measure")}
              items={source.functions.map((f) => ({ id: f.id, text: itemName(t, "fn", f), off: !!f.blocked || (req.hold_lift && f.id === "cl"), why: f.blocked }))}
              chosen={req.functions}
              onToggle={(id) => setReq((r) => ({ ...r, functions: toggled(r.functions, id) }))}
            />
            {source.kind === "coupled" ? (
              <label className="flex items-start gap-2" style={small}>
                <input type="checkbox" className="mt-1" checked={req.hold_lift} disabled={source.parameters.some((p) => p.id === "alpha" && p.blocked)} onChange={(e) => setReq((r) => holdLift(r, e.target.checked))} />
                <span>{t("mdao.sens.holdLift")}<br /><span style={{ fontSize: "13px", color: "var(--ink-dim)" }}>{t("mdao.sens.holdLiftHint")}</span></span>
              </label>
            ) : null}
            <span style={labelStyle}>{t("mdao.sens.change")}</span>
            {GROUPS.map((g) => {
              const items = source.parameters.filter((p) => g.kinds.includes(p.kind));
              if (!items.length) return g.id === "shape" ? <span key={g.id} style={{ ...small, fontSize: "13px" }}>{t("mdao.sens.noShape")}</span> : null;
              return (
                <Checks
                  key={g.id}
                  title={t(`mdao.sens.${g.id}`)}
                  items={items.map((p) => ({ id: p.id, text: paramName(p), off: !!p.blocked || (req.hold_lift && p.id === "alpha"), why: p.blocked }))}
                  chosen={req.parameters}
                  onToggle={(id) => setReq((r) => ({ ...r, parameters: toggled(r.parameters, id) }))}
                />
              );
            })}
          </>
        ) : null}
        {error ? <Notice tone="err">{error}</Notice> : null}
        <button type="button" data-testid="sens-launch" className={`${BUTTON} justify-center`} style={{ ...mainStyle, height: 36 }} disabled={busy || running || !source || !!source.blocked || !req.functions.length || !req.parameters.length} onClick={() => void act(() => startSens(req))}>
          <Play size={14} aria-hidden="true" />
          {t("mdao.sens.launch")}
        </button>
      </Panel>

      <div className="flex min-w-0 flex-col gap-4">
        {shown ? <SensitivityResult job={shown} busy={busy} onStop={() => void act(() => cancelSens(shown.job_id))} /> : null}
        <Panel>
          <PanelHeader title={t("mdao.sens.history")} />
          {jobs.length === 0 ? <span style={monoStyle}>{t("mdao.sens.noHistory")}</span> : null}
          <ul className="flex flex-col gap-1">
            {jobs.map((j) => (
              <li key={j.job_id}>
                <button type="button" aria-pressed={shown?.job_id === j.job_id} onClick={() => void getSensJob(j.job_id).then((full) => full && setShown(full))} className="flex w-full flex-wrap items-center gap-3 rounded-lg px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-[var(--ring)]" style={{ background: shown?.job_id === j.job_id ? "var(--surface-2)" : "transparent" }}>
                  <span style={{ color: "var(--ink-primary)", fontSize: "13px" }}>{j.title}</span>
                  <Badge tone={TONE[j.status]}>{t(`mdao.sens.status.${j.status}`)}</Badge>
                  <span className="flex-1" />
                  <span style={{ ...monoStyle, fontSize: "13px" }}>{new Date(j.created_at).toLocaleString()}</span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

type T = ReturnType<typeof useT>;

/** Nombre legible: el del tipo y, si lo hay, lo que lo distingue (material, grupo, eje). */
function itemName(t: T, table: "fn" | "param", x: SensItem): string {
  const text = t(`mdao.sens.${table}.${x.kind}`, { name: x.name ?? "" });
  return x.name && table === "param" ? `${text} · ${x.name}` : text;
}

function Checks({ title, items, chosen, onToggle }: { title: string; items: { id: string; text: string; off?: boolean; why?: string | null }[]; chosen: string[]; onToggle: (id: string) => void }) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend style={labelStyle}>{title}</legend>
      {items.map((x) => (
        <label key={x.id} className="flex items-start gap-2 pt-1" style={{ ...small, opacity: x.off ? 0.5 : 1 }}>
          <input type="checkbox" className="mt-1" disabled={x.off} checked={chosen.includes(x.id)} onChange={() => onToggle(x.id)} />
          <span>{x.why ? `${x.text}: ${x.why}` : x.text}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function SensitivityResult({ job, busy, onStop }: { job: SensJob; busy: boolean; onStop: () => void }) {
  const t = useT();
  const live = isActive(job.status);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [live]);
  const r = job.result;
  const { cfd_run_id: air, cfd_mesh_run_id: airMesh, fem_run_id: solid, fem_mesh_run_id: solidMesh } = job.source;
  const time = duration(now === null ? null : Math.max(0, (now - Date.parse(job.started_at ?? job.created_at)) / 1000));
  return (
    <Panel>
      <PanelHeader title={job.title}>
        <Badge tone={TONE[job.status]}>{t(`mdao.sens.status.${job.status}`)}</Badge>
        <span className="flex-1" />
        {live ? (
          <button type="button" className={BUTTON} style={ghostStyle} disabled={busy} onClick={onStop}>
            <Square size={12} aria-hidden="true" />
            {t("mdao.sens.stop")}
          </button>
        ) : null}
      </PanelHeader>
      {live ? <span style={small}>{job.stage ? t("mdao.sens.stage", { stage: job.stage, time }) : t("mdao.sens.elapsed", { time })}</span> : null}
      {job.error ? <Notice tone={job.status === "error" ? "err" : "warn"}>{job.error.message}</Notice> : null}
      {r ? (
        <>
          {r.hold_lift ? <Notice tone="info">{t("mdao.sens.heldLift")}</Notice> : null}
          {r.functions.map((f) => <FunctionTable key={f.id} fn={f} job={job} />)}
          <Notice tone="warn">{[t("mdao.sens.linear"), ...resultNotes(job).map((n) => t(`mdao.sens.note.${n.code}`, { value: n.value ?? "" }))].join("\n")}</Notice>
          <div className="flex flex-wrap items-center gap-2">
            {air && airMesh ? <button type="button" className={BUTTON} style={ghostStyle} onClick={() => openInCad({ kind: "mesh", runId: airMesh, solveRunId: air })}>{t("mdao.sens.openAir")}</button> : null}
            {solidMesh ? <button type="button" className={BUTTON} style={ghostStyle} onClick={() => openInCad({ kind: "mesh", runId: solidMesh, solveRunId: solid })}>{t("mdao.sens.openSolid")}</button> : null}
            <span style={{ ...monoStyle, fontSize: "13px" }}>{t("mdao.sens.took", { time: duration(r.seconds) })}</span>
          </div>
        </>
      ) : null}
    </Panel>
  );
}

function FunctionTable({ fn, job }: { fn: SensResultFunction; job: SensJob }) {
  const t = useT();
  const { locale } = useLocale();
  const shown = (text: string) => (locale === "es" ? text.replace(/(\d)\.(\d)/g, "$1,$2") : text);
  if (!job.result) return null;
  const { rows: list, hidden } = rows(fn, job.result);
  const rowName = (x: SensRow) =>
    x.point ? t("mdao.sens.point", { name: x.param.name ?? "", point: x.point.index + 1, direction: shown(directionName(x.point.direction)) }) : itemName(t, "param", x.param);
  const reading = (x: SensRow) => {
    const step = t(`mdao.sens.step.${x.param.kind}`, { direction: shown(directionName(x.point?.direction)) });
    if (!x.change) return t("mdao.sens.noChange", { step });
    return t("mdao.sens.reading", { step, change: shown(x.change.percent === null ? x.change.text : `${x.change.text} (${x.change.percent} %)`) });
  };
  return (
    <section className="flex flex-col gap-1" aria-label={itemName(t, "fn", fn)}>
      <div className="flex flex-wrap items-baseline gap-3">
        <span style={{ color: "var(--ink-primary)", fontSize: "14px", fontWeight: 600 }}>{itemName(t, "fn", fn)}</span>
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "18px", color: "var(--ink-primary)" }}>{shown(functionValue(fn.unit, fn.value))}</span>
        {fn.actual !== null ? <span style={{ ...monoStyle, fontSize: "13px" }}>{t("mdao.sens.actual", { value: shown(functionValue(fn.unit, fn.actual)) })}</span> : null}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left" style={{ ...monoStyle, fontSize: "13px" }}>
          <thead>
            <tr>{["colParam", "colValue", "colDerivative", "colReading"].map((h) => <th key={h} className="py-1 pr-4" style={labelStyle}>{t(`mdao.sens.${h}`)}</th>)}</tr>
          </thead>
          <tbody>
            {list.map((x) => (
              <tr key={x.key} style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                <td className="py-1 pr-4" title={x.point?.position ? t("mdao.sens.pointAt", { position: shown(x.point.position.map((v) => number(v)).join("; ")) }) : undefined}>{rowName(x)}</td>
                <td className="whitespace-nowrap py-1 pr-4">{shown(x.value)}</td>
                <td className="whitespace-nowrap py-1 pr-4">{shown(x.derivative)}</td>
                <td className="py-1 pr-4" style={{ color: x.change ? "var(--ink-primary)" : undefined }}>{reading(x)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hidden ? <span style={{ ...monoStyle, fontSize: "13px" }}>{t("mdao.sens.hidden", { count: hidden })}</span> : null}
    </section>
  );
}
