"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { openInCad } from "@/stores/cadNavigation";
import { useT } from "@/lib/i18n";
import { api, apiBase, request, fetchBinary, type CaseSummary, type RunView } from "@/lib/turbo/api";
import { useDeckStore } from "@/lib/turbo/deckStore";
import { useRunSocket } from "@/lib/turbo/useRunSocket";
import { DeckPanel } from "@/components/turbo/DeckPanel";
import { RunControls } from "@/components/turbo/RunControls";
import { RunConsole } from "@/components/turbo/RunConsole";
import { ConvergenceChart } from "@/components/turbo/ConvergenceChart";
import { FieldViewer3D } from "@/components/turbo/FieldViewer3D";
import { ColorBar } from "@/components/turbo/ColorBar";
import { ExportPanel } from "@/components/turbo/ExportPanel";
import { SweepPanel } from "@/components/turbo/SweepPanel";
import { BinariesPanel } from "@/components/turbo/BinariesPanel";
import { ProvenancePanel } from "@/components/turbo/ProvenancePanel";
import { Quantity } from "@/components/turbo/Quantity";
import { StatusDot, TrustBadge } from "@/components/turbo/StatusDot";
import { StlViewer } from "@/components/geometry/StlViewer";
import type { Tsm1Header } from "@/lib/turbo/binpack";
import { CfdWorkspace, CfdWorkspaceHeader, cfdSlot } from "./CfdWorkspace";
import { CfdRunRegistry } from "./CfdRunRegistry";
import { TurboSliceViewer } from "./TurboSliceViewer";

export const TURBO_STEPS = ["meanline", "blades", "run", "results", "data"] as const;
type Step = typeof TURBO_STEPS[number];
const control = "rounded border border-[var(--surface-3)] bg-[var(--surface-2)] p-2 text-sm";
interface Meta { rows: {nblades: number}[]; variables: { key: string; label: string; unit: string; min: number; max: number; p01: number; p99: number }[]; warning: string }

export function TurboWorkspace({ part, onBack, initialCase, initialRun }: { part: string | null; onBack: () => void; initialCase?: string; initialRun?: string }) {
  const t = useT();
  const [step, setStep] = useState<Step>("meanline");
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [caseId, setCaseId] = useState(initialCase ?? "");
  const [name, setName] = useState("");
  const [flavor, setFlavor] = useState<"MIX" | "AXI">("MIX");
  const [runId, setRunId] = useState<string | null>(initialRun ?? null);
  const [caseRuns, setCaseRuns] = useState<{run_id: string; status: string}[]>([]);
  const [summary, setSummary] = useState<RunView | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [header, setHeader] = useState<Tsm1Header | null>(null);
  const [field, setField] = useState("MACH_REL");
  const [row, setRow] = useState(0);
  const [passages, setPassages] = useState(3);
  const [preparedRevision, setPreparedRevision] = useState<string | null>(null);
  const [layer, setLayer] = useState("surfaces");
  const [sliceIndex, setSliceIndex] = useState(0);
  const [steps, setSteps] = useState(400);
  const [busy, setBusy] = useState(false);
  const [preparedUrl, setPreparedUrl] = useState<string | null>(null);
  const [geometryUrl, setGeometryUrl] = useState<string | null>(null);
  const { text, reset } = useDeckStore();
  const { live, stop, kill } = useRunSocket(runId);
  const refresh = () => api.listCases().then(setCases);
  const task = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); } catch (e) { toast.error(String(e)); } finally { setBusy(false); }
  };
  useEffect(() => { void refresh().catch(e => toast.error(String(e))); }, []);
  useEffect(() => {
    if (!caseId) { reset(""); setCaseRuns([]); return; }
    let alive = true;
    void api.getCase(caseId).then(c => {
      if (!alive) return;
      setName(c.name); setFlavor(c.flavor); reset(c.deck_text); setCaseRuns(c.runs ?? []);
      void useDeckStore.getState().refresh();
    }).catch(e => toast.error(String(e)));
    return () => { alive = false; };
  }, [caseId, reset]);
  useEffect(() => {
    setSummary(null); setMeta(null); setHeader(null);
    if (!runId || !["succeeded", "stopped", "imported"].includes(live.status)) return;
    let alive = true;
    void api.getRun(runId).then(r => { if (alive) setSummary(r); }).catch(e => toast.error(String(e)));
    void api.fieldMeta<Meta>(runId).then(m => { if (alive) setMeta(m); }).catch(e => toast.error(String(e)));
    return () => { alive = false; };
  }, [runId, live.status]);
  useEffect(() => {
    setGeometryUrl(null);
    if (!runId || step !== "blades" || !summary) return;
    let alive = true; let url: string;
    void fetchBinary(`${apiBase()}/api/turbo/runs/${runId}/geometry.stl`).then(buf => {
      if (!alive) return;
      url = URL.createObjectURL(new Blob([buf])); setGeometryUrl(url);
    }).catch(e => toast.error(String(e)));
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [runId, step, summary]);

  useEffect(() => { setPreparedUrl(null); setPreparedRevision(null); }, [text, caseId]);
  useEffect(() => () => { if (preparedUrl) URL.revokeObjectURL(preparedUrl); }, [preparedUrl]);
  const prepare = () => task(async () => {
    await api.updateCase(caseId, {deck_text: text, flavor});
    const result = await request<{url: string; revision: string}>(`/cases/${caseId}/geometry`, {method: "POST"});
    const buf = await fetchBinary(`${apiBase()}${result.url}`);
    setPreparedUrl(URL.createObjectURL(new Blob([buf]))); setPreparedRevision(result.revision); setStep("blades");
  });
  const create = () => task(async () => {
    let deck = text;
    if (!deck.trim()) {
      try { deck = (await api.deckStarter(flavor)).deck_text; } catch { /* AXI: el texto del usuario sigue siendo válido. */ }
    }
    const c = await api.createCase({name: name || t("cad.turbo.title"), flavor, deck_text: deck});
    setRunId(null); setCaseId(c.id); await refresh();
  });
  const start = () => task(async () => {
    await api.updateCase(caseId, {deck_text: text, flavor});
    const r = await api.startRun(caseId, {n_steps: steps});
    setCaseRuns(rows => [{run_id: r.run_id, status: r.status}, ...rows]);
    setRunId(r.run_id); setStep("run");
  });
  const done = Boolean(summary);
  const current = meta?.variables.find(v => v.key === field);
  const url = done && runId ? `${apiBase()}/api/turbo/runs/${runId}/field/${layer === "surfaces" ? `surfaces?var=${field}&row=${row}` : `slice?var=${field}&kind=${layer}&index=${sliceIndex}`}` : null;
  const nav = <nav className="flex flex-col gap-3">
    <button type="button" onClick={onBack} className={control}>{t("cad.turbo.back")}</button>
    <ol>{TURBO_STEPS.map(s => <li key={s}><button type="button" data-step={s} aria-current={step === s ? "step" : undefined}
      className={`${control} my-1 w-full text-left`} onClick={() => setStep(s)}>
      {t(`cad.turbo.${s}`)} · {t(step === s ? "cad.cfd.steps.status_active" : "cad.cfd.steps.status_pending")}
    </button></li>)}</ol>
    <CfdRunRegistry onSelect={r => { if (r.engine === "multall") { setCaseId(r.case_id ?? ""); setRunId(r.run_id); setStep("results"); } else if (r.mesh_run_id) openInCad({kind: "mesh", runId: r.mesh_run_id, solveRunId: r.run_id, solveEngine: r.engine}); }} />
  </nav>;
  return <div className="flex h-full min-h-0 flex-col" data-testid="turbo-workspace">
    <header className="border-b border-[var(--surface-3)] p-3"><CfdWorkspaceHeader part={part} engine="multall" onEngine={() => {}} /></header>
    <CfdWorkspace steps={nav}>
      <main style={cfdSlot("viewer")} className="min-w-0 flex-1 overflow-auto p-4">
        {flavor === "AXI" && <p role="alert" className="mb-3 border-l-4 border-[var(--warning)] p-3">{t("cad.turbo.axial")}</p>}
        {step === "meanline" && <><p>{t("cad.turbo.empty")}</p><DeckPanel flavor={flavor} /></>}
        {step === "blades" && <><p>{t("cad.turbo.geometryHint")}</p>{preparedUrl || geometryUrl ? <StlViewer url={(preparedUrl || geometryUrl)!} filename="STAGEN" height="500px" /> : <p>{t("cad.turbo.needRun")}</p>}</>}
        {step === "run" && <div className="flex flex-col gap-4">
          <StatusDot status={live.status} /><Quantity value={live.phaseStep} unit="iterations" decimals={0} />
          <Quantity value={live.elapsed} unit="s" /><ConvergenceChart rows={live.rows} convLimit={summary?.quality?.convergence_limit} />
          {live.warnings.map(w => <p key={w.code} role="alert">{w.code}: {w.detail}</p>)}
          <RunConsole lines={live.lines} dropped={live.dropped} />
        </div>}
        {step === "results" && <>
          <p className="mb-3" role="note">{t("cad.turbo.meshOnly")}</p>
          {!done ? <p>{t("cad.turbo.needRun")}</p> : layer === "surfaces"
            ? <FieldViewer3D url={url} passages={passages} onHeader={setHeader} /> : <TurboSliceViewer url={url} onHeader={setHeader} />}
          {summary?.quality && <><TrustBadge trust={summary.quality.trust} flags={summary.quality.flags} />
            {summary.quality.flags.map(f => <p key={f}>{f}: {summary.quality?.flag_help[f]}</p>)}</>}
          {summary?.y && Object.entries(summary.y).map(([k,v]) => <p key={k}>{k}: <Quantity value={v} unit={summary.units?.[k]} /></p>)}
          {summary && <ProvenancePanel grid={summary.grid} mesh={summary.mesh} steps={summary.quality?.steps_run ?? null} />}
        </>}
        {step === "data" && <div className="flex flex-col gap-6"><ExportPanel /><SweepPanel /></div>}
      </main>
      <aside style={cfdSlot("inspector")} className="flex w-full shrink-0 flex-col gap-3 overflow-auto p-3 lg:w-[360px]">
        <label>{t("cad.turbo.case")}<select aria-label={t("cad.turbo.case")} value={caseId} onChange={e => { setRunId(null); setCaseId(e.target.value); }} className={`${control} w-full`}>
          <option value="">—</option>{cases.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <input aria-label={t("cad.turbo.name")} className={control} value={name} onChange={e => setName(e.target.value)} />
        <select aria-label="MEANGEN branch" value={flavor} onChange={e => setFlavor(e.target.value as "MIX" | "AXI")} className={control}><option>MIX</option><option>AXI</option></select>
        <button type="button" disabled={busy} onClick={create} className={control}>{t("cad.turbo.create")}</button>
        <button type="button" disabled={busy || !caseId} onClick={() => task(async () => { await api.updateCase(caseId, {deck_text: text, flavor, name}); await refresh(); })} className={control}>{t("cad.turbo.save")}</button>
        <button type="button" disabled={busy} onClick={() => task(async () => { const r = await api.importExample("radial-sample"); await refresh(); setCaseId(r.case.id); setRunId(r.run_id); })} className={control}>{t("cad.turbo.example")}</button>
        <label>{t("cad.turbo.runs")}<select aria-label={t("cad.turbo.runs")} value={runId ?? ""} onChange={e => setRunId(e.target.value || null)} className={`${control} w-full`}>
          <option value="">—</option>{caseRuns.map(r => <option key={r.run_id} value={r.run_id}>{r.run_id} · {r.status}</option>)}</select></label>
        <p>{t("cad.turbo.limits")}</p>
        <label>{t("cad.turbo.steps")}<input type="number" min={1} max={100000} value={steps} onChange={e => setSteps(Number(e.target.value))} className={`${control} w-full`} /></label>
        <RunControls phase={live.status === "queued" || live.status === "running" ? live.status : runId ? "done" : "idle"} onStart={start} onStop={stop} onKill={kill} disabled={busy || !caseId || !text.trim() || !Number.isInteger(steps) || steps < 1} />
        {step === "results" && <>
          <label>{t("cad.turbo.field")}<select aria-label={t("cad.turbo.field")} value={field} onChange={e => setField(e.target.value)} className={control}>
            {meta?.variables.map(v => <option key={v.key} value={v.key}>{v.key === "MACH_REL" ? "Mach RELATIVO" : v.label} ({v.unit})</option>)}</select></label>
          <label>{t("cad.turbo.row")}<select aria-label={t("cad.turbo.row")} value={row} onChange={e => setRow(Number(e.target.value))} className={control}>
            {meta?.rows.map((r,i) => <option key={i} value={i}>{i+1} · {r.nblades} blades</option>)}</select></label>
          <label>{t("cad.turbo.passages")}<input type="number" min={1} max={48} value={passages} onChange={e => setPassages(Math.max(1,Math.min(48,Number(e.target.value))))} className={control} /></label>
          <select aria-label="Layer" value={layer} onChange={e => setLayer(e.target.value)} className={control}><option value="surfaces">{t("cad.turbo.surfaces")}</option><option value="b2b">{t("cad.turbo.slice")} · B2B</option><option value="meridional">{t("cad.turbo.slice")} · meridional</option></select>
          <label>{t("cad.turbo.index")}<input aria-label={t("cad.turbo.index")} type="number" min={0} value={sliceIndex} onChange={e => setSliceIndex(Number(e.target.value))} className={control} /></label>
          {current && <ColorBar colormap="turbo" label={current.label} unit={current.unit} min={header?.var.p01 ?? current.p01} max={header?.var.p99 ?? current.p99} dataMin={current.min} dataMax={current.max} />}
          <button type="button" onClick={() => toast.warning(t("cad.turbo.meshOnly"))} className={control}>{t("cad.turbo.overlay")}</button>
        </>}
        <button type="button" disabled={!caseId || busy || !text.trim()} onClick={prepare} className={control}>{t("cad.turbo.prepare")}</button>
        <button type="button" disabled={(!done && !preparedRevision) || busy} onClick={() => task(async () => { await request(preparedRevision ? `/cases/${caseId}/geometry/${preparedRevision}/send-to-cad` : `/runs/${runId}/send-to-cad`, {method: "POST"}); toast.success(t("cad.turbo.cadSent")); })} className={control}>{t("cad.turbo.sendCad")}</button>
        <p className="text-xs">{t("cad.turbo.independent")}</p>
        {step === "data" && <BinariesPanel />}
      </aside>
    </CfdWorkspace>
  </div>;
}
