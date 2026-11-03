"use client";

// CfxWorkspace — CFD interno de turbomaquinaria con ANSYS CFX como solver, sobre las mallas
// TurboGrid que generan los modelos Phy (capa 5d, manifiesto `phy-mesh-1`) o un `.gtm` propio.
//
//   Malla (origen) → Condiciones (precargadas del diseño, editables) → Resolver (CFX, residuales
//   en vivo) → Resultados (PR/ER, η, gasto, potencia frente a la predicción L0).
//
// Acciones de Ansys en esta máquina: «Descargar malla», «Abrir en CFX» (CFX-Pre con la malla o
// con el caso armado) y «Abrir en CFD-Post» (resultados). El backend arma el CCL, lanza
// cfx5pre/cfx5solve/cfx5mondata y deja todo en disco; aquí sólo se pinta. Licencia Student:
// una sesión de Ansys a la vez y 512 000 nodos; los dos límites se declaran, no se esquivan.

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Download, ExternalLink, Play, Square } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import {
  cancelCfxRun, defaultCfxRequest, downloadCfxMesh, downloadCfxRun, getCfxAvailability, getCfxResiduals,
  getCfxRun, listCfxRuns, listCfxSources, openInCfx, rpmOf, startCfxRun,
  type CfxAvailability, type CfxDownload, type CfxResiduals, type CfxRun, type CfxRunRequest, type CfxSource,
} from "@/lib/cfxSolve";

const POLL_MS = 2000;
const mono = { fontFamily: "var(--quasar-font-mono)" } as const;
const control = "min-h-[36px] w-full rounded-lg border border-[var(--surface-3)] bg-[var(--surface-2)] px-2.5 text-[13px]";
const card = "flex flex-col gap-3 rounded-lg border border-[var(--surface-3)] bg-[var(--surface-1)] p-4";
const EQ_COLORS: Record<string, string> = {
  "P-Mass": "var(--electric)", "U-Mom": "var(--success)", "V-Mom": "var(--warning)",
  "W-Mom": "var(--ink-muted)", "H-Energy": "var(--error)",
};

const num = (v: number | null | undefined, d = 3) =>
  v === null || v === undefined || !Number.isFinite(v) ? "—" : v.toLocaleString(undefined, { maximumFractionDigits: d });
const pct = (v: number | null | undefined) =>
  v === null || v === undefined || !Number.isFinite(v) ? "—" : `${v >= 0 ? "+" : ""}${(100 * v).toFixed(1)} %`;

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span style={{ ...mono, fontSize: "11px", color: "var(--ink-dim)" }}>{label}</span>
      {children}
    </label>
  );
}

function ResidualChart({ data, label }: { data: CfxResiduals | null; label: string }) {
  const W = 520, H = 200, P = 28;
  const series = useMemo(() => {
    if (!data || !data.iterations.length) return [];
    return Object.entries(data.rms).filter(([eq]) => eq in EQ_COLORS);
  }, [data]);
  if (!data || !data.iterations.length) return null;
  const all = series.flatMap(([, v]) => v.filter((x): x is number => typeof x === "number" && x > 0));
  if (!all.length) return null;
  const lo = Math.floor(Math.log10(Math.min(...all))), hi = Math.ceil(Math.log10(Math.max(...all)));
  const n = data.iterations.length;
  const x = (i: number) => P + ((W - 2 * P) * i) / Math.max(1, n - 1);
  const y = (v: number) => H - P - ((H - 2 * P) * (Math.log10(v) - lo)) / Math.max(1, hi - lo);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="w-full">
      {Array.from({ length: hi - lo + 1 }, (_, k) => lo + k).map((e) => (
        <g key={e}>
          <line x1={P} x2={W - P} y1={y(10 ** e)} y2={y(10 ** e)} stroke="var(--surface-3)" strokeWidth={1} />
          <text x={2} y={y(10 ** e) + 4} fontSize={10} fill="var(--ink-dim)" style={mono}>{`1e${e}`}</text>
        </g>
      ))}
      {series.map(([eq, vals]) => (
        <polyline
          key={eq}
          fill="none"
          stroke={EQ_COLORS[eq]}
          strokeWidth={1.5}
          points={vals.map((v, i) => (typeof v === "number" && v > 0 ? `${x(i)},${y(v)}` : null)).filter(Boolean).join(" ")}
        />
      ))}
      {series.map(([eq], k) => (
        <text key={eq} x={W - P - 70} y={P + 12 * k} fontSize={10} fill={EQ_COLORS[eq]} style={mono}>{eq}</text>
      ))}
      <text x={W - P} y={H - 6} fontSize={10} textAnchor="end" fill="var(--ink-dim)" style={mono}>{`${data.iterations[n - 1]}`}</text>
    </svg>
  );
}

export function CfxWorkspace({ onBack, initialSource, initialRun }: { onBack: () => void; initialSource?: string; initialRun?: string }) {
  const t = useT();
  const c = (k: string, vars?: Record<string, string | number>) => t(`cad.cfx.${k}`, vars);
  const [avail, setAvail] = useState<CfxAvailability | null>(null);
  const [sources, setSources] = useState<CfxSource[]>([]);
  const [sourceId, setSourceId] = useState(initialSource ?? "");
  const [req, setReq] = useState<CfxRunRequest | null>(initialSource ? defaultCfxRequest(initialSource) : null);
  const [runs, setRuns] = useState<CfxRun[]>([]);
  const [runId, setRunId] = useState<string | null>(initialRun ?? null);
  const [run, setRun] = useState<CfxRun | null>(null);
  const [residuals, setResiduals] = useState<CfxResiduals | null>(null);
  const [errors, setErrors] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const source = useMemo(() => sources.find((s) => s.source_id === sourceId) ?? null, [sources, sourceId]);

  const refresh = useCallback(async () => {
    const [a, s] = await Promise.all([getCfxAvailability(), listCfxSources()]);
    setAvail(a);
    setSources(s);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  // La simulación abierta fija su origen (abrir desde el registro trae sólo el run_id).
  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    void getCfxRun(runId).then((r) => {
      if (cancelled || !r) return;
      setRun(r);
      if (!sourceId) setSourceId(r.source_id);
    });
    return () => { cancelled = true; };
  }, [runId, sourceId]);

  useEffect(() => {
    if (!sourceId) return;
    setReq((prev) => (prev && prev.source_id === sourceId ? prev : defaultCfxRequest(sourceId)));
    void listCfxRuns(sourceId).then(setRuns);
  }, [sourceId]);

  // Polling mientras resuelve: estado + residuales (el solver escribe run.out en disco).
  const running = run?.status === "running";
  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    const tick = async () => {
      const [r, res] = await Promise.all([getCfxRun(runId), getCfxResiduals(runId)]);
      if (cancelled) return;
      if (r) setRun(r);
      if (res) setResiduals(res);
    };
    void tick();
    if (!running) return () => { cancelled = true; };
    const id = setInterval(tick, POLL_MS);
    return () => { cancelled = true; clearInterval(id); };
  }, [runId, running]);

  // La lista de simulaciones refleja el final de la abierta.
  const runStatus = run?.status;
  useEffect(() => {
    if (sourceId && runStatus && runStatus !== "running") void listCfxRuns(sourceId).then(setRuns);
  }, [sourceId, runStatus]);

  const set = <K extends keyof CfxRunRequest>(k: K, v: CfxRunRequest[K]) => setReq((r) => (r ? { ...r, [k]: v } : r));
  const numOrNull = (s: string) => (s.trim() === "" ? null : Number(s));

  const launch = useCallback(async () => {
    if (!req) return;
    setErrors(null);
    setBusy(true);
    const out = await startCfxRun(req);
    setBusy(false);
    if ("errors" in out) { setErrors(out.errors.map((e) => `${e.campo}: ${e.mensaje}`).join(" · ")); return; }
    setRun(out.ok);
    setRunId(out.ok.run_id);
    setResiduals(null);
    void listCfxRuns(req.source_id).then(setRuns);
  }, [req]);

  const cancel = useCallback(async () => {
    if (!runId) return;
    const out = await cancelCfxRun(runId);
    if ("ok" in out) setRun(out.ok);
  }, [runId]);

  const open = useCallback(async (target: { run_id?: string; source_id?: string; what?: "case" | "results" }) => {
    const out = await openInCfx(target);
    if ("errors" in out) toast.error(out.errors.map((e) => e.mensaje).join(" · "));
    else toast.success(c("opening", { program: out.ok.program }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const download = useCallback(async (fmt: CfxDownload) => {
    if (runId && !(await downloadCfxRun(runId, fmt))) toast.error(c("downloadFailed"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);

  const inst = avail?.installations.find((i) => i.usable) ?? null;
  const maxPart = inst?.max_partitions ?? 64;
  const bc = source?.boundary_conditions;
  const summary = run?.summary;
  const compressor = source?.prediction?.machine_work === "absorbs" || (source?.machine ?? "").includes("compressor");

  return (
    <section data-testid="cfx-workspace" className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-[var(--surface-3)] px-4 py-3">
        <button type="button" onClick={onBack} aria-label={c("back")} className="flex items-center gap-1 text-[13px]">
          <ArrowLeft size={14} aria-hidden="true" />{c("back")}
        </button>
        <strong className="text-[14px]">{c("title")}</strong>
        <span style={{ ...mono, fontSize: "12px", color: "var(--ink-dim)" }}>
          {inst ? `ANSYS CFX ${inst.version}${inst.student ? " Student" : ""}` : c("noCfx")}
        </span>
        <button type="button" data-testid="cfx-open-multall" onClick={onBack} className="ml-auto text-[12px]" style={mono}>{c("toMultall")}</button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 lg:flex-row">
        <div className="flex w-full flex-col gap-4 lg:w-[420px] lg:shrink-0">
          {avail && !avail.available ? (
            <div role="alert" className={card}>
              <strong className="text-[13px]">{c("unavailable")}</strong>
              <span className="text-[13px]">{avail.reason}</span>
              {avail.remedy ? <code className="select-text text-[12px]" style={mono}>{avail.remedy}</code> : null}
            </div>
          ) : null}
          {avail?.license_holder ? (
            <div role="status" className={card}><span className="text-[13px]">{c("licenseBusy", { who: avail.license_holder.label ?? "?" })}</span></div>
          ) : null}
          {avail && avail.gui_sessions.length ? (
            <div role="status" className={card}>
              <span className="text-[13px]">{c("guiOpen", { list: avail.gui_sessions.map((g) => g.name).join(", ") })}</span>
            </div>
          ) : null}

          <div className={card}>
            <strong className="text-[13px]">{c("mesh")}</strong>
            <Field label={c("source")}>
              <select className={control} value={sourceId} onChange={(e) => { setSourceId(e.target.value); setRunId(null); setRun(null); setResiduals(null); }}>
                <option value="">{c("pickSource")}</option>
                {sources.map((s) => (
                  <option key={s.source_id} value={s.source_id}>{`${s.model ?? "?"} · ${s.source_id.split("--").pop()} · ${s.rows.map((r) => r.row_id).join("+")}`}</option>
                ))}
              </select>
            </Field>
            {!sources.length ? <span className="text-[12px]" style={{ color: "var(--ink-dim)" }}>{c("noSources")}</span> : null}
            {source ? (
              <>
                <table className="text-[12px]" style={mono}>
                  <thead><tr style={{ color: "var(--ink-dim)", textAlign: "left" }}>
                    <th className="pr-3">{c("row")}</th><th className="pr-3">{c("blades")}</th><th className="pr-3">{c("speed")}</th><th>{c("nodes")}</th>
                  </tr></thead>
                  <tbody>{source.rows.map((r) => (
                    <tr key={r.row_id}>
                      <td className="pr-3">{r.row_id}</td>
                      <td className="pr-3">{r.n_blades}</td>
                      <td className="pr-3">{r.rotating ? `${Math.round(rpmOf(r.omega_rad_s)).toLocaleString()} rpm` : c("stationary")}</td>
                      <td style={{ color: r.ok ? undefined : "var(--warning)" }}>{r.nodes?.toLocaleString() ?? "—"}</td>
                    </tr>))}</tbody>
                </table>
                {source.problems.length ? <span role="alert" className="text-[12px]" style={{ color: "var(--error)" }}>{source.problems.join(" · ")}</span> : null}
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={async () => { if (!(await downloadCfxMesh(source.source_id))) toast.error(c("downloadFailed")); }} className="flex items-center gap-1 rounded-lg border border-[var(--surface-3)] px-3 py-1.5 text-[12px]">
                    <Download size={13} aria-hidden="true" />{c("downloadMesh")}
                  </button>
                  <button type="button" disabled={!avail?.available} onClick={() => open({ source_id: source.source_id })} className="flex items-center gap-1 rounded-lg border border-[var(--surface-3)] px-3 py-1.5 text-[12px]">
                    <ExternalLink size={13} aria-hidden="true" />{c("openMesh")}
                  </button>
                </div>
              </>
            ) : null}
          </div>

          {req && source ? (
            <div className={card}>
              <strong className="text-[13px]">{c("conditions")}</strong>
              <div className="grid grid-cols-2 gap-2">
                <Field label={c("p0")}><input className={control} type="number" placeholder={String(bc?.inlet.P0_Pa ?? "")} value={req.P0_in_Pa ?? ""} onChange={(e) => set("P0_in_Pa", numOrNull(e.target.value))} /></Field>
                <Field label={c("t0")}><input className={control} type="number" placeholder={String(bc?.inlet.T0_K ?? "")} value={req.T0_in_K ?? ""} onChange={(e) => set("T0_in_K", numOrNull(e.target.value))} /></Field>
                <Field label={c("pOut")}><input className={control} type="number" placeholder={String(bc?.outlet.P_Pa ?? "")} value={req.p_out_Pa ?? ""} onChange={(e) => set("p_out_Pa", numOrNull(e.target.value))} /></Field>
                <Field label={c("speedFraction")}><input className={control} type="number" step={0.05} min={0.05} max={1.5} value={req.speed_fraction} onChange={(e) => set("speed_fraction", Number(e.target.value))} /></Field>
                <Field label={c("iterations")}><input className={control} type="number" min={1} value={req.iterations} onChange={(e) => set("iterations", Number(e.target.value))} /></Field>
                <Field label={c("partitions", { max: maxPart })}><input className={control} type="number" min={1} max={maxPart} value={req.partitions} onChange={(e) => set("partitions", Number(e.target.value))} /></Field>
                <Field label={c("advection")}>
                  <select className={control} value={req.advection} onChange={(e) => set("advection", e.target.value as CfxRunRequest["advection"])}>
                    <option value="High Resolution">{c("highRes")}</option>
                    <option value="Upwind">{c("upwind")}</option>
                  </select>
                </Field>
                <Field label={c("turbulence")}>
                  <select className={control} value={req.turbulence} onChange={(e) => set("turbulence", e.target.value as CfxRunRequest["turbulence"])}>
                    <option value="SST">{c("sst")}</option>
                    <option value="k epsilon">{c("kEpsilon")}</option>
                  </select>
                </Field>
              </div>
              <span className="text-[12px]" style={{ color: "var(--ink-dim)" }}>{c("conditionsHint")}</span>
              {errors ? <span role="alert" className="text-[12px]" style={{ color: "var(--error)" }}>{errors}</span> : null}
              <button type="button" data-testid="cfx-run" disabled={!avail?.available || busy || running || source.problems.length > 0} onClick={launch}
                className="flex min-h-[40px] items-center justify-center gap-2 rounded-lg px-4 text-[13px]"
                style={{ background: "var(--electric)", color: "var(--surface-0)" }}>
                <Play size={14} aria-hidden="true" />{c("solve")}
              </button>
              {runs.length ? (
                <Field label={c("runs")}>
                  <select className={control} value={runId ?? ""} onChange={(e) => { setRunId(e.target.value || null); setResiduals(null); }}>
                    <option value="">{c("pickRun")}</option>
                    {runs.map((r) => <option key={r.run_id} value={r.run_id}>{`${r.run_id} · ${r.status} · ${r.started_at ?? ""}`}</option>)}
                  </select>
                </Field>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {!run ? (
            <div className={card}><span className="text-[13px]" style={{ color: "var(--ink-muted)" }}>{c("empty")}</span></div>
          ) : (
            <>
              <div className={card}>
                <div className="flex flex-wrap items-center gap-3">
                  <strong className="text-[13px]" style={mono}>{run.run_id}</strong>
                  <span className="text-[12px]" style={{ ...mono, color: run.status === "error" ? "var(--error)" : run.status === "ok" ? "var(--success)" : "var(--electric)" }}>
                    {run.status === "running" ? (run.stage ?? c("running")) : run.status === "ok" ? c("done") : c("failed")}
                  </span>
                  {run.progress?.iteration ? <span className="text-[12px]" style={mono}>{c("iteration", { n: run.progress.iteration, max: run.iterations ?? "?" })}</span> : null}
                  {running ? (
                    <button type="button" onClick={cancel} className="ml-auto flex items-center gap-1 rounded-lg border border-[var(--surface-3)] px-3 py-1 text-[12px]">
                      <Square size={12} aria-hidden="true" />{c("stop")}
                    </button>
                  ) : null}
                </div>
                {(run.warnings ?? []).map((w) => <span key={w} className="text-[12px]" style={{ color: "var(--warning)" }}>{w}</span>)}
                {run.error ? (
                  <div role="alert" className="flex flex-col gap-1 text-[12px]" style={{ color: "var(--error)" }}>
                    <span>{`${run.error.code}: ${run.error.message}`}</span>
                    {(run.error.solver_errors ?? []).map((e) => <span key={e} style={mono}>{e}</span>)}
                    {run.error.log_tail ? <pre className="max-h-40 overflow-auto whitespace-pre-wrap" style={{ ...mono, fontSize: "11px", color: "var(--ink-dim)" }}>{run.error.log_tail}</pre> : null}
                  </div>
                ) : null}
                <ResidualChart data={residuals} label={c("residuals")} />
              </div>

              {summary ? (
                <div className={card}>
                  <strong className="text-[13px]">{c("results")}</strong>
                  {!summary.converged ? <span className="text-[12px]" style={{ color: "var(--warning)" }}>{c("notConverged", { n: summary.iterations_run ?? 0 })}</span> : null}
                  {(summary.flags ?? []).map((f) => <span key={f} className="text-[12px]" style={{ color: "var(--warning)" }}>{f}</span>)}
                  <table className="text-[12px]" style={mono}>
                    <thead><tr style={{ color: "var(--ink-dim)", textAlign: "left" }}>
                      <th className="pr-4">{c("quantity")}</th><th className="pr-4">{c("cfxValue")}</th><th className="pr-4">{c("l0Value")}</th><th>{c("delta")}</th>
                    </tr></thead>
                    <tbody>
                      {Object.entries(summary.vs_prediction ?? {}).map(([k, v]) => (
                        <tr key={k}><td className="pr-4">{k}</td><td className="pr-4">{num(v.cfx, 4)}</td><td className="pr-4">{num(v.l0, 4)}</td><td>{pct(v.delta_rel)}</td></tr>
                      ))}
                      {!Object.keys(summary.vs_prediction ?? {}).length ? (
                        <tr><td colSpan={4}>{c("noComparison")}</td></tr>
                      ) : null}
                    </tbody>
                  </table>
                  <span className="text-[12px]" style={{ ...mono, color: "var(--ink-dim)" }}>
                    {`${compressor ? "PR_tt" : "ER_tt"} ${num(compressor ? summary.PR_tt : summary.ER_tt, 4)} · η_tt ${num(summary.eta_tt, 4)}`
                      + `${summary.eta_ts !== undefined ? ` · η_ts ${num(summary.eta_ts, 4)}` : ""} · ṁ ${num(summary.massflow_kg_s, 4)} kg/s`
                      + ` · P ${num(summary.blade_power_W !== undefined && summary.blade_power_W !== null ? Math.abs(summary.blade_power_W) / 1000 : null, 2)} kW`}
                  </span>
                </div>
              ) : null}

              <div className={card}>
                <strong className="text-[13px]">{c("files")}</strong>
                <div className="flex flex-wrap gap-2">
                  {(["case", "def", "results", "residuals", "monitors", "ccl", "bundle", "res"] as CfxDownload[]).map((f) => (
                    <button key={f} type="button" onClick={() => download(f)} className="flex items-center gap-1 rounded-lg border border-[var(--surface-3)] px-3 py-1.5 text-[12px]">
                      <Download size={13} aria-hidden="true" />{c(`dl_${f}`)}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={!avail?.available || running} onClick={() => open({ run_id: run.run_id, what: "case" })} className="flex items-center gap-1 rounded-lg border border-[var(--surface-3)] px-3 py-1.5 text-[12px]">
                    <ExternalLink size={13} aria-hidden="true" />{c("openCase")}
                  </button>
                  <button type="button" disabled={!avail?.available || run.status !== "ok"} onClick={() => open({ run_id: run.run_id, what: "results" })} className="flex items-center gap-1 rounded-lg border border-[var(--surface-3)] px-3 py-1.5 text-[12px]">
                    <ExternalLink size={13} aria-hidden="true" />{c("openPost")}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

export default CfxWorkspace;
