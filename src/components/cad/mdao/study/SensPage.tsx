"use client";

// Sensibilidades de un lazo convergido en una tabla que se rellena a demanda: cada fila es un cálculo que da todas sus
// columnas. Lo que no cabe en la tabla (forma, corridas del sólido, CL fijo) sigue en el cálculo a medida.

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useT } from "@/lib/i18n";
import { cancelSens, functionValue, getSensJob, getSensOptions, isActive, listSensJobs, rows, startSens, type SensJob, type SensSource } from "@/lib/mdaoSensitivity";
import { cellJob, columns, duration, num } from "@/lib/mdaoStudies";
import { SensitivityPanel } from "../SensitivityPanel";
import { Button, Card, Failure, FOCUS, LINE, Title, Warning, body, figure, input, small, strong } from "./ui";

const size = (percent: string | null | undefined) => Math.abs(Number(percent ?? 0));

export function SensPage({ active, sourceId, jobId, onHome, onCheck }: { active: boolean; sourceId?: string; jobId?: string; onHome: () => void; onCheck: (cfdRunId: string | null) => void }) {
  const t = useT();
  const { locale } = useLocale();
  const [sources, setSources] = useState<SensSource[] | null | "error">(null);
  const [jobs, setJobs] = useState<SensJob[]>([]);
  const [chosen, setChosen] = useState<string>(sourceId ?? "");
  const [angle, setAngle] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [custom, setCustom] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [found, list] = await Promise.all([getSensOptions(), listSensJobs()]);
    setSources(found ? found.sources.filter((s) => s.kind === "coupled" && !s.blocked) : "error");
    const full = await Promise.all((list ?? []).filter((j) => j.source.kind === "coupled").slice(0, 40).map((j) => (j.status === "done" ? getSensJob(j.job_id) : Promise.resolve(j))));
    setJobs(full.filter((j): j is SensJob => j !== null));
  }, []);
  useEffect(() => { if (active) void Promise.resolve().then(load); }, [active, load]);
  const live = jobs.find((j) => isActive(j.status));
  const liveId = live?.job_id;
  useEffect(() => {
    if (!active || !liveId) return;
    const id = setInterval(() => void getSensJob(liveId).then((j) => j && setJobs((all) => all.map((x) => (x.job_id === j.job_id ? j : x)))), 3000);
    return () => clearInterval(id);
  }, [active, liveId]);

  const list = sources && sources !== "error" ? sources : [];
  const source = chosen ? list.find((s) => s.id === chosen) : list[0];
  const cols = useMemo(() => (source ? columns(source) : []), [source]);
  // Un cálculo que no cabe en la tabla (corrida del sólido, forma, CL fijo) se enseña en el cálculo a medida.
  const asked = jobs.find((j) => j.job_id === jobId);
  const outside = !!jobId && Array.isArray(sources) && (!source || !asked || asked.request.hold_lift || asked.request.parameters.some((p) => !cols.some((c) => c.id === p)));
  const shown = (text: string) => (locale === "es" ? text.replace(/(\d)\.(\d)/g, "$1,$2") : text);
  const colName = (p: { kind: string; name: string | null }) => t(`mdao.sens.param.${p.kind}`);
  const step = (kind: string) => shown(t(`mdao.sens.step.${kind}`, { direction: "" }));

  const cell = (fn: string, param: string) => {
    const job = source ? cellJob(jobs, source.id, fn, param) : null;
    const f = job?.result?.functions.find((x) => x.id === fn);
    const row = job?.result && f ? rows(f, job.result).rows.find((r) => r.param.id === param) : null;
    return row ? { change: row.change, weight: Math.min(1, size(row.change?.percent) / 20) } : null;
  };
  const compute = async (fn: string) => {
    if (!source) return;
    setBusy(true); setError(null);
    try { const j = await startSens({ source_id: source.id, functions: [fn], parameters: cols.map((c) => c.id), hold_lift: false }); setJobs((all) => [j, ...all]); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const stop = async () => {
    if (!live) return;
    try { const j = await cancelSens(live.job_id); setJobs((all) => all.map((x) => (x.job_id === j.job_id ? j : x))); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const top = useMemo(() => {
    let best: { fn: string; param: string; text: string; weight: number } | null = null;
    for (const f of source?.functions ?? []) for (const p of cols) {
      const job = source ? cellJob(jobs, source.id, f.id, p.id) : null, g = job?.result?.functions.find((x) => x.id === f.id);
      const change = job?.result && g ? rows(g, job.result).rows.find((r) => r.param.id === p.id)?.change : null;
      const weight = size(change?.percent);
      if (change && weight > (best?.weight ?? 0)) best = { fn: f.kind, param: p.kind, text: `${change.text}${change.percent ? ` (${change.percent} %)` : ""}`, weight };
    }
    return best;
  }, [source, cols, jobs]);
  const lift = source ? cellJob(jobs, source.id, "cl", "alpha")?.result : undefined;
  const cl = lift?.functions.find((f) => f.id === "cl"), slope = cl?.gradients.alpha, at = lift?.parameters.find((p) => p.id === "alpha")?.value;
  const tryable = cl && typeof slope === "number" && typeof at === "number" ? { cl: cl.value, slope, at } : null;
  const now = angle ?? tryable?.at ?? 0;
  const took = jobs.find((j) => j.result && j.request.functions.length === 1)?.result?.seconds;

  return (
    <div className="flex w-full flex-col gap-5 px-2 py-2">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <Title hint={t("mdao.study.sens.hint")}>{t("mdao.study.sens.title")}</Title>
        <div className="flex flex-wrap items-end gap-3">
          {list.length ? (
            <div className="flex flex-col gap-1.5"><label htmlFor="sens-source" style={{ ...strong, fontWeight: 500 }}>{t("mdao.sens.source")}</label>
              <select id="sens-source" style={{ ...input, minWidth: 300 }} value={source?.id ?? ""} onChange={(e) => { setChosen(e.target.value); setAngle(null); }}>{source ? null : <option value="" disabled>{t("mdao.study.sens.choose")}</option>}{list.map((s) => <option key={s.id} value={s.id}>{`${s.title ?? t("mdao.sens.loop")} · ${s.created_at ? new Date(s.created_at).toLocaleString() : s.id}`}</option>)}</select></div>
          ) : null}
          <Button onClick={onHome}>{t("mdao.study.backHome")}</Button>
        </div>
      </div>
      {sources === null ? <p style={body} aria-busy="true">{t("mdao.sens.loading")}</p> : null}
      {sources === "error" ? <Failure>{t("mdao.sens.loadError")}{" "}<button type="button" className={FOCUS} style={{ textDecoration: "underline" }} onClick={() => void load()}>{t("mdao.study.retry")}</button></Failure> : null}
      {Array.isArray(sources) && !source ? <Warning>{t(list.length ? "mdao.study.sens.notInTable" : "mdao.sens.noSources")}</Warning> : null}
      {error ? <Failure>{error}</Failure> : null}
      {source ? (
        <>
          {source.notes.map((n) => <Warning key={n.code}>{t(`mdao.sens.note.${n.code}`, { value: num(n.value, 1, locale) })}</Warning>)}
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-left" style={{ minWidth: 200 + cols.length * 150, borderCollapse: "separate", borderSpacing: 0 }}>
                <thead><tr><th scope="col" className="pb-2.5 pr-3" style={{ ...small, fontWeight: 500, minWidth: 190 }}>{t("mdao.sens.measure")}</th>{cols.map((c) => <th key={c.id} scope="col" className="px-1.5 pb-2.5 align-bottom" title={c.name ?? undefined}><span className="block" style={{ ...strong, fontWeight: 500 }}>{colName(c)}</span><span style={small}>{step(c.kind)}</span></th>)}</tr></thead>
                <tbody>
                  {source.functions.filter((f) => !f.blocked).map((f) => {
                    const running = live?.request.source_id === source.id && live.request.functions.includes(f.id);
                    const filled = cols.map((c) => cell(f.id, c.id));
                    const last = jobs.find((j) => j.request.source_id === source.id && !j.request.hold_lift && j.request.functions.includes(f.id));
                    const stopped = last && !isActive(last.status) && last.status !== "done" ? last : null;
                    const ask = (label: string) => <button type="button" data-testid={`sens-row-${f.id}`} aria-label={label} disabled={busy || !!live} onClick={() => void compute(f.id)} className={`w-full rounded-lg disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`} style={{ minHeight: 52, border: "1px dashed #3A4656", ...body }}>{t("mdao.study.sens.compute")}</button>;
                    const name = t(`mdao.sens.fn.${f.kind}`, { name: f.name ?? "" });
                    return (
                      <Fragment key={f.id}>
                        <tr>
                          <th scope="row" className="py-2 pr-3" style={{ borderTop: LINE }}><span className="block" style={strong}>{name}</span><span style={{ ...figure, fontSize: "13px", color: small.color }}>{shown(functionValue(f.unit, f.value))}</span></th>
                          {filled.some(Boolean) ? filled.map((v, i) => (
                            <td key={cols[i].id} className="px-1.5 py-2" style={{ borderTop: LINE }}>
                              {v ? <div className="flex flex-col justify-center rounded-lg px-3 py-1.5" style={{ minHeight: 52, background: v.change ? `rgba(58,160,255,${0.10 + 0.45 * v.weight})` : "var(--surface-2)" }}>{v.change ? <><span style={{ ...figure, fontSize: "14px", fontWeight: 600 }}>{shown(v.change.text)}</span>{v.change.percent ? <span style={{ ...small, color: "#D5E6F5" }}>{shown(v.change.percent)} %</span> : null}</> : <span style={small}>{t("mdao.study.sens.noEffect")}</span>}</div>
                                : ask(`${t("mdao.study.sens.compute")} ${name}, ${colName(cols[i])}`)}
                            </td>
                          )) : <td colSpan={cols.length} className="px-1.5 py-2" style={{ borderTop: LINE }}>{ask(`${t("mdao.study.sens.compute")} ${name}`)}</td>}
                        </tr>
                        {running || stopped ? (
                          <tr>
                            <td colSpan={cols.length + 1} className="pb-2">
                              {running ? <div data-testid="sens-running" className="flex flex-wrap items-center gap-4 rounded-lg px-4 py-1.5" style={{ background: "rgba(58,160,255,0.10)" }}><span aria-live="polite" style={{ ...body, color: "var(--ink-primary)" }}>{t("mdao.study.sens.computing")}{live?.stage ? `: ${live.stage}` : ""}</span><Button style={{ minHeight: 34 }} onClick={() => void stop()}>{t("mdao.sens.stop")}</Button></div>
                                : <p data-testid="sens-stopped" style={{ ...body, color: stopped?.status === "error" ? "#FF9B9B" : "var(--ink-muted)" }}>{t(`mdao.study.sens.last.${stopped?.status}`)}{stopped?.error ? ` ${stopped.error.message}` : ""}</p>}
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {took ? <p style={small}>{t("mdao.study.sens.rowTook", { time: duration(took, locale) })}</p> : null}
          </Card>
          <div className="flex flex-wrap gap-5">
            <div className="min-w-0" style={{ flex: "1.3 1 380px" }}><Card title={t("mdao.study.sens.read")}><p style={{ ...body, fontSize: "16px", lineHeight: "26px", color: "var(--ink-primary)" }}>{top ? t("mdao.study.sens.readTop", { step: step(top.param), fn: t(`mdao.sens.fn.${top.fn}`, { name: "" }).toLowerCase(), change: shown(top.text) }) : t("mdao.study.sens.readNone")}</p><p style={small}>{t("mdao.study.sens.linear")}</p></Card></div>
            <div className="min-w-0" style={{ flex: "1 1 300px" }}>
              <Card title={t("mdao.study.sens.try")}>
                {tryable ? (
                  <>
                    <label htmlFor="sens-angle" className="flex justify-between" style={{ ...strong, fontWeight: 500 }}>{t("mdao.study.sens.angle")} <span style={figure}>{num(now, 1, locale)}°</span></label>
                    <input id="sens-angle" type="range" min={tryable.at - 2} max={tryable.at + 2} step={0.5} value={now} onChange={(e) => setAngle(Number(e.target.value))} style={{ width: "100%", minHeight: 32, accentColor: "var(--electric)" }} />
                    <p><span style={body}>{t("mdao.study.sens.predicted")}</span><br /><span style={{ ...figure, fontSize: "24px", lineHeight: "34px", fontWeight: 600 }}>{num(tryable.cl + tryable.slope * (now - tryable.at), 3, locale)}</span></p>
                    <Button className="self-start" onClick={() => onCheck(source.cfd_run_id)}>{t("mdao.study.sens.check")}</Button>
                  </>
                ) : <p style={body}>{t("mdao.study.sens.tryNone")}</p>}
              </Card>
            </div>
          </div>
        </>
      ) : null}
      <details open={custom ?? outside} onToggle={(e) => setCustom((e.target as HTMLDetailsElement).open)}>
        <summary className={`cursor-pointer py-2 ${FOCUS}`} style={{ ...strong, fontWeight: 500 }}>{t("mdao.study.sens.custom")}</summary>
        {custom ?? outside ? <div className="pt-3"><SensitivityPanel active={active} jobId={jobId} /></div> : null}
      </details>
    </div>
  );
}
