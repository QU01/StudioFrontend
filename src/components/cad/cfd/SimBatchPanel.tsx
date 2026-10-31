"use client";

// SimBatchPanel — pantalla 15 del plan CFD nativo (fase 28): lotes de corridas CFD y FEM.
//
// - Lista de lotes (del caso de origen si lo hay, si no del motor) con su estado en texto.
// - «Crear lote desde este caso»: plantilla leída de la corrida, variables por ruta con unidad y rango,
//   muestreo (rejilla, barrido 1D, LHS con semilla, lista o frente de diseño pf-NNN), presupuesto,
//   concurrencia y arranque en caliente (apagado). Previsualizar enseña los puntos y la estimación; los
//   422 salen campo a campo.
// - Lote abierto: progreso, tiempo estimado frente al real, tabla de puntos con estado en texto, filtro por
//   estado, acceso a cada corrida, cancelar y reanudar (opcionalmente repitiendo los fallidos).

import { useCallback, useEffect, useState } from "react";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { useT } from "@/lib/i18n";
import { openInCad } from "@/stores/cadNavigation";
import {
  BATCH_INITIALIZATIONS, BatchCallError, POINT_STATES, batchActive, buildBatchRequest, canResume, cancelBatch, createBatch, duration, emptyForm,
  filterPoints, getBatch, getBatchTemplate, listBatches, previewBatch, resumeBatch, thetaText, variableName,
  type BatchEngine, type BatchError, type BatchForm, type BatchPoint, type BatchPreview, type BatchTemplate, type PointState,
  type BatchInitialization, type SamplingMethod, type SimBatch,
} from "@/lib/simBatch";
import { Block, Fold, Note, button, hint, mono, small } from "./cfdUi";

const METHODS: SamplingMethod[] = ["grid", "sweep1d", "lhs", "list", "design_front"];
const STATE_COLOR: Partial<Record<PointState, string>> = {
  done: "#10B981", failed: "#EF4444", unconverged: "#F59E0B", running: "var(--electric)", skipped_budget: "#F59E0B",
};

export interface SimBatchPanelProps {
  engine: BatchEngine;
  /** Corrida de origen: filtra la lista y habilita «Crear lote desde este caso». */
  sourceRunId?: string | null;
  onOpenRun?: (point: BatchPoint) => void;
}

function Errors({ errors }: { errors: BatchError[] }) {
  if (!errors.length) return null;
  return (
    <ul role="alert" style={mono(11, "#EF4444")} data-testid="sim-batch-errors">
      {errors.map((e, i) => <li key={i}>{e.campo}: {e.mensaje} ({e.regla})</li>)}
    </ul>
  );
}

function BatchForm_({ engine, tpl, onCreated }: { engine: BatchEngine; tpl: BatchTemplate; onCreated: (b: SimBatch) => void }) {
  const t = useT();
  const [form, setForm] = useState<BatchForm>(() => emptyForm(`${tpl.source_run_id} · ${t("cad.cfd.batch.title").toLowerCase()}`));
  const [preview, setPreview] = useState<BatchPreview | null>(null);
  const [errors, setErrors] = useState<BatchError[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<BatchForm>) => { setForm((f) => ({ ...f, ...patch })); setPreview(null); };
  const setVar = (i: number, patch: Partial<BatchForm["variables"][number]>) =>
    set({ variables: form.variables.map((v, j) => (j === i ? { ...v, ...patch } : v)) });
  const addVar = () => {
    const s = tpl.suggestions.find((x) => !form.variables.some((v) => v.path === x.path)) ?? tpl.suggestions[0];
    if (!s) return;
    set({ variables: [...form.variables, { path: s.path, name: variableName(s.path), unit: s.unit, lo: "", hi: "", values: String(s.value) }] });
  };
  const call = async (launch: boolean) => {
    setBusy(true); setErrors([]); setMessage("");
    try {
      const body = buildBatchRequest(engine, tpl, form);
      if (launch) onCreated(await createBatch(body));
      else setPreview(await previewBatch(body));
    } catch (e) {
      if (e instanceof BatchCallError && e.errors.length) setErrors(e.errors);
      else setMessage(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };
  const field = (label: string, value: string, onChange: (v: string) => void, width = 90, testId?: string) => (
    <label className="flex flex-col gap-0.5" style={mono(10.5, "var(--ink-dim)")}>
      {label}
      <input value={value} onChange={(e) => onChange(e.target.value)} style={{ ...small, width }} data-testid={testId} />
    </label>
  );
  return (
    <div className="flex flex-col gap-2" data-testid="sim-batch-form">
      <span style={hint}>{t("cad.cfd.batch.fromCaseHint")}</span>
      {tpl.notes.map((n) => <Note key={n} tone="info">{n}</Note>)}
      {field(t("cad.cfd.batch.name"), form.title, (v) => set({ title: v }), 260)}
      <Block title={t("cad.cfd.batch.variables")} right={
        <button type="button" onClick={addVar} disabled={!tpl.suggestions.length} className="flex items-center gap-1" style={button(false)} data-testid="sim-batch-add-variable">
          <Plus size={12} aria-hidden="true" />{t("cad.cfd.batch.addVariable")}
        </button>}>
        {form.variables.map((v, i) => {
          const s = tpl.suggestions.find((x) => x.path === v.path);
          return (
            <div key={i} className="flex flex-wrap items-end gap-1.5" data-testid="sim-batch-variable">
              <label className="flex flex-col gap-0.5" style={mono(10.5, "var(--ink-dim)")}>
                {t("cad.cfd.batch.path")}
                <select value={v.path} style={{ ...small, width: 220 }} onChange={(e) => {
                  const next = tpl.suggestions.find((x) => x.path === e.target.value);
                  setVar(i, { path: e.target.value, name: variableName(e.target.value), unit: next?.unit ?? v.unit });
                }}>
                  {tpl.suggestions.map((x) => <option key={x.path} value={x.path}>{x.path}</option>)}
                </select>
              </label>
              {field(t("cad.cfd.batch.varName"), v.name, (x) => setVar(i, { name: x }), 90)}
              {field(t("cad.cfd.batch.unit"), v.unit, (x) => setVar(i, { unit: x }), 60)}
              {field(t("cad.cfd.batch.lo"), v.lo, (x) => setVar(i, { lo: x }), 64)}
              {field(t("cad.cfd.batch.hi"), v.hi, (x) => setVar(i, { hi: x }), 64)}
              {field(t("cad.cfd.batch.values"), v.values, (x) => setVar(i, { values: x }), 150)}
              <button type="button" aria-label={t("cad.cfd.batch.removeVariable")} title={t("cad.cfd.batch.removeVariable")} style={button(false)}
                onClick={() => set({ variables: form.variables.filter((_, j) => j !== i) })}><Trash2 size={12} aria-hidden="true" /></button>
              {s ? <span style={hint}>{t("cad.cfd.batch.current", { value: s.value, unit: s.unit })}</span> : null}
            </div>
          );
        })}
        <span style={hint}>{t("cad.cfd.batch.valuesHint")}</span>
      </Block>
      <Block title={t("cad.cfd.batch.sampling")}>
        <div className="flex flex-wrap items-end gap-2">
          <select aria-label={t("cad.cfd.batch.sampling")} value={form.method} style={small} onChange={(e) => set({ method: e.target.value as SamplingMethod })} data-testid="sim-batch-method">
            {METHODS.map((m) => <option key={m} value={m}>{t(`cad.cfd.batch.method_${m}`)}</option>)}
          </select>
          {form.method === "lhs" || form.method === "sweep1d" ? field(t("cad.cfd.batch.n"), form.n, (x) => set({ n: x }), 60) : null}
          {form.method === "lhs" ? field(t("cad.cfd.batch.seed"), form.seed, (x) => set({ seed: x }), 60) : null}
          {form.method === "design_front" ? <>
            {field(t("cad.cfd.batch.designRun"), form.designRunId, (x) => set({ designRunId: x }), 160)}
            {field(t("cad.cfd.batch.candidates"), form.candidates, (x) => set({ candidates: x }), 180)}
          </> : null}
        </div>
        {form.method === "list" ? (
          <label className="flex flex-col gap-0.5" style={mono(10.5, "var(--ink-dim)")}>
            {t("cad.cfd.batch.listHint")}
            <textarea rows={4} value={form.points} onChange={(e) => set({ points: e.target.value })} style={{ ...small, width: "100%" }} />
          </label>
        ) : null}
      </Block>
      <Block title={t("cad.cfd.batch.budget")}>
        <div className="flex flex-wrap items-end gap-2">
          {field(t("cad.cfd.batch.maxPoints"), form.maxPoints, (x) => set({ maxPoints: x }), 70)}
          {field(t("cad.cfd.batch.maxSeconds"), form.maxSeconds, (x) => set({ maxSeconds: x }), 90)}
          {engine === "cfd-native" ? field(t("cad.cfd.batch.concurrency"), form.concurrency, (x) => set({ concurrency: x }), 60) : null}
        </div>
        <span style={hint}>{t("cad.cfd.batch.concurrencyHint")}</span>
        {engine === "cfd-native" ? (
          <label className="flex items-center gap-2" style={mono(11.5)} title={t("cad.cfd.batch.initializationHint")}>
            {t("cad.cfd.batch.initialization")}
            <select data-testid="sim-batch-initialization" value={form.initialization ?? (form.warmStart ? "neighbour" : "freestream")}
              onChange={(e) => set({ initialization: e.target.value as BatchInitialization, warmStart: e.target.value === "neighbour" })}>
              {BATCH_INITIALIZATIONS.map((m) => <option key={m} value={m}>{t(`cad.cfd.batch.init_${m}`)}</option>)}
            </select>
          </label>
        ) : (
          <label className="flex items-center gap-2" style={mono(11.5)} title={t("cad.cfd.batch.femX0Hint")}>
            <input type="checkbox" data-testid="sim-batch-fem-x0" checked={form.warmStart}
              onChange={(e) => set({ warmStart: e.target.checked, initialization: e.target.checked ? "neighbour" : "freestream" })} />
            {t("cad.cfd.batch.femX0")}
          </label>
        )}
      </Block>
      <div className="flex flex-wrap gap-2">
        <button type="button" style={button(false)} disabled={busy || !form.variables.length} onClick={() => void call(false)} data-testid="sim-batch-preview">{t("cad.cfd.batch.preview")}</button>
        <button type="button" style={button(true)} disabled={busy || !preview} onClick={() => void call(true)} data-testid="sim-batch-launch">{t("cad.cfd.batch.launch")}</button>
      </div>
      <Errors errors={errors} />
      {message ? <Note tone="error">{message}</Note> : null}
      {preview ? (
        <div className="flex flex-col gap-1" data-testid="sim-batch-preview-result">
          <span style={mono(12)}>{t("cad.cfd.batch.previewSummary", { n: preview.n_points,
            total: preview.estimate.total_s ? duration(preview.estimate.total_s) : t("cad.cfd.batch.noEstimate") })}</span>
          {preview.warnings.map((w, i) => <Note key={i} tone="warn">{w.message}</Note>)}
          <span style={hint}>{t("cad.cfd.batch.first")}</span>
          {preview.points.slice(0, 6).map((p) => <span key={p.point_id} style={mono(11)}>{p.point_id}{p.candidate_id ? ` (${p.candidate_id})` : ""} · {thetaText(p.theta, preview.variables)}</span>)}
        </div>
      ) : null}
    </div>
  );
}

function BatchView({ batch, onChange, onOpenRun }: { batch: SimBatch; onChange: (b: SimBatch) => void; onOpenRun?: (p: BatchPoint) => void }) {
  const t = useT();
  const [filter, setFilter] = useState<PointState | "all">("all");
  const [error, setError] = useState("");
  const act = async (fn: () => Promise<SimBatch>) => {
    setError("");
    try { onChange(await fn()); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const tm = batch.timing;
  const points = filterPoints(batch.points ?? [], filter);
  const counts = POINT_STATES.filter((s) => batch.progress.counts[s]).map((s) => `${t(`cad.cfd.batch.state_${s}`)} ${batch.progress.counts[s]}`).join(" · ");
  const a = batch.assessment;
  return (
    <div className="flex flex-col gap-2" data-testid="sim-batch-view">
      <div className="flex flex-wrap items-center gap-2">
        <strong style={mono(12)}>{batch.batch_id}</strong>
        <span style={mono(12)} data-testid="sim-batch-status">{t(`cad.cfd.batch.status_${batch.status}`)}</span>
        <span style={hint}>{batch.title}</span>
      </div>
      <div role="progressbar" aria-valuemin={0} aria-valuemax={batch.progress.total} aria-valuenow={batch.progress.finished}
        style={{ height: 6, borderRadius: 3, background: "var(--surface-3)" }}>
        <div style={{ width: `${Math.round(batch.progress.fraction * 100)}%`, height: "100%", borderRadius: 3, background: "var(--electric)" }} />
      </div>
      <span style={mono(11.5)}>{t("cad.cfd.batch.progress", { finished: batch.progress.finished, total: batch.progress.total })} · {counts}</span>
      <span style={mono(11.5)} data-testid="sim-batch-timing">
        {t("cad.cfd.batch.estimated", { value: duration(tm.estimated_total_s) })} · {t("cad.cfd.batch.real", { value: duration(tm.real_elapsed_s) })}
        {batchActive(batch) && tm.remaining_s ? ` · ${t("cad.cfd.batch.remaining", { value: duration(tm.remaining_s) })}` : ""}
        {tm.budget_s ? ` · ${t("cad.cfd.batch.budgetLine", { value: duration(tm.budget_s) })}` : ""}
      </span>
      {batch.stopped_reason ? <Note tone="warn">{t(`cad.cfd.batch.stopped_${batch.stopped_reason}`)}</Note> : null}
      {batch.error ? <Note tone="error">{batch.error.message}</Note> : null}
      {batch.warnings.map((w, i) => <Note key={i} tone="info">{w.message}</Note>)}
      {a ? (a.error ? <Note tone="warn">{t("cad.cfd.batch.assessmentError", { message: a.error.message })}</Note>
        : <Note tone={a.converged || a.verdict === "asymptotic" ? "info" : "warn"}>{t(a.converged || a.verdict === "asymptotic" ? "cad.cfd.batch.assessmentOk" : "cad.cfd.batch.assessmentNo")}{a.verdict ? ` (${a.verdict})` : ""}</Note>) : null}
      <div className="flex flex-wrap items-center gap-2">
        {batchActive(batch) ? <button type="button" style={button(false)} onClick={() => void act(() => cancelBatch(batch.batch_id))} data-testid="sim-batch-cancel">{t("cad.cfd.batch.cancel")}</button> : null}
        {canResume(batch) ? <>
          <button type="button" style={button(false)} onClick={() => void act(() => resumeBatch(batch.batch_id))} data-testid="sim-batch-resume">{t("cad.cfd.batch.resume")}</button>
          {(batch.progress.counts.failed || batch.progress.counts.unconverged) ? <button type="button" style={button(false)} onClick={() => void act(() => resumeBatch(batch.batch_id, { retry_failed: true }))}>{t("cad.cfd.batch.retryFailed")}</button> : null}
        </> : null}
        <label className="flex items-center gap-1" style={mono(11, "var(--ink-dim)")}>
          {t("cad.cfd.batch.filter")}
          <select value={filter} onChange={(e) => setFilter(e.target.value as PointState | "all")} style={small} data-testid="sim-batch-filter">
            <option value="all">{t("cad.cfd.batch.all")}</option>
            {POINT_STATES.map((s) => <option key={s} value={s}>{t(`cad.cfd.batch.state_${s}`)}</option>)}
          </select>
        </label>
      </div>
      {error ? <Note tone="error">{error}</Note> : null}
      <div className="overflow-x-auto">
        <table className="w-full" style={{ ...mono(11), borderCollapse: "separate", borderSpacing: "10px 3px", margin: "0 -10px" }} data-testid="sim-batch-points">
          <thead>
            <tr style={{ color: "var(--ink-dim)" }}>
              <th className="text-left">{t("cad.cfd.batch.point")}</th><th className="text-left">{t("cad.cfd.batch.theta")}</th>
              <th className="text-left">{t("cad.cfd.batch.state")}</th><th className="text-left">{t("cad.cfd.batch.run")}</th>
              <th className="text-right">{t("cad.cfd.batch.time")}</th><th className="text-left">{t("cad.cfd.batch.reason")}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.point_id} data-state={p.state}>
                <td className="whitespace-nowrap">{p.point_id}{p.candidate_id ? ` (${p.candidate_id})` : ""}</td>
                <td>{thetaText(p.theta, batch.variables)}</td>
                <td style={{ color: STATE_COLOR[p.state] ?? "var(--ink-primary)" }}>
                  {t(`cad.cfd.batch.state_${p.state}`)}{p.state === "running" && p.stage ? ` · ${t("cad.cfd.batch.stage", { stage: p.stage })}` : ""}
                </td>
                <td>{p.run_id ? (onOpenRun
                  ? <button type="button" className="text-[var(--electric)]" onClick={() => onOpenRun(p)}>{p.run_id}</button>
                  : p.run_id) : "—"}
                  {p.mesh_reused ? <span style={hint}> · {t("cad.cfd.batch.meshReused")}</span> : null}
                  {p.warm_start?.applied ? <span style={hint}> · {p.warm_start.from_run
                    ? t("cad.cfd.batch.x0From", { run: p.warm_start.from_run, its: String(p.warm_start.iterations ?? "—") })
                    : t("cad.cfd.batch.warmFrom", { run: p.warm_start.from ?? "" })}</span> : null}
                  {p.warm_start && !p.warm_start.applied && p.warm_start.from_run ? (
                    <span style={hint}> · {t("cad.cfd.batch.x0Ignored", { reason: typeof p.warm_start.reason === "string"
                      ? p.warm_start.reason : p.warm_start.reason?.message ?? "—" })}</span>) : null}
                </td>
                <td className="whitespace-nowrap text-right">{duration(p.estimate_s)} / {duration(p.elapsed_s)}</td>
                <td>{p.reason ? `${p.reason.message}${p.reason.stage ? ` [${p.reason.stage}]` : ""}` : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Abrir una corrida CFD del lote en su caso (malla + corrida), como el registro de corridas. */
const openCfdRun = (p: BatchPoint) => {
  if (p.run_id && p.mesh_ref) openInCad({ kind: "mesh", runId: p.mesh_ref, solveRunId: p.run_id, solveEngine: "quasar" });
};

export function SimBatchPanel({ engine, sourceRunId, onOpenRun = engine === "cfd-native" ? openCfdRun : undefined }: SimBatchPanelProps) {
  const t = useT();
  const [batches, setBatches] = useState<SimBatch[]>([]);
  const [open, setOpen] = useState<SimBatch | null>(null);
  const [tpl, setTpl] = useState<BatchTemplate | null | "loading" | "error">(null);
  const refresh = useCallback(async () => {
    const rows = await listBatches({ engine, sourceRunId });
    if (rows) setBatches(rows);
  }, [engine, sourceRunId]);
  useEffect(() => { void refresh(); }, [refresh]);
  const openId = open?.batch_id;
  const active = batchActive(open);
  useEffect(() => {
    if (!openId || !active) return;
    let live = true;
    const timer = setInterval(() => void getBatch(openId).then((b) => {
      if (!live || !b) return;
      setOpen(b);
      if (!batchActive(b)) void refresh();
    }), 2000);
    return () => { live = false; clearInterval(timer); };
  }, [openId, active, refresh]);
  const startFromCase = async () => {
    if (!sourceRunId) return;
    setTpl("loading");
    setTpl((await getBatchTemplate(engine, sourceRunId)) ?? "error");
  };
  const select = async (id: string) => setOpen((await getBatch(id)) ?? null);
  return (
    <section className="flex flex-col gap-2 text-xs" data-testid="sim-batch-panel">
      <div className="flex items-center justify-between gap-2">
        <strong>{t("cad.cfd.batch.title")}</strong>
        <div className="flex gap-2">
          {sourceRunId ? <button type="button" style={button(false)} onClick={() => void startFromCase()} data-testid="sim-batch-from-case">{t("cad.cfd.batch.fromCase")}</button> : null}
          <button type="button" aria-label={t("cad.cfd.batch.refresh")} title={t("cad.cfd.batch.refresh")} style={button(false)} onClick={() => void refresh()}><RefreshCw size={12} aria-hidden="true" /></button>
        </div>
      </div>
      {tpl === "loading" ? <span style={hint}>{t("cad.cfd.batch.loadingTemplate")}</span> : null}
      {tpl === "error" ? <Note tone="error">{t("cad.cfd.batch.noTemplate")}</Note> : null}
      {tpl && typeof tpl === "object" ? (
        <Fold title={t("cad.cfd.batch.fromCase")} open>
          <BatchForm_ engine={engine} tpl={tpl} onCreated={(b) => { setOpen(b); setTpl(null); void refresh(); }} />
        </Fold>
      ) : null}
      {!batches.length ? <span style={hint}>{t("cad.cfd.batch.none")}</span> : (
        <div className="flex flex-col gap-1">
          {batches.map((b) => (
            <button key={b.batch_id} type="button" onClick={() => void select(b.batch_id)} className="rounded border border-[var(--surface-3)] p-1.5 text-left"
              style={{ borderColor: b.batch_id === openId ? "var(--electric)" : undefined }} data-testid="sim-batch-row">
              <span style={mono(11.5)}>{b.batch_id} · {t(`cad.cfd.batch.status_${b.status}`)} · {t("cad.cfd.batch.progress", { finished: b.progress.finished, total: b.progress.total })}</span>
              <br /><span style={hint}>{b.title}{b.kind === "mesh_study" ? " · mesh study" : ""}</span>
            </button>
          ))}
        </div>
      )}
      {open ? <BatchView batch={open} onChange={(b) => { setOpen(b); void refresh(); }} onOpenRun={onOpenRun} /> : null}
    </section>
  );
}
