"use client";

// TurboWorkspace — caso CFD de turbomaquinaria con MULTALL (CFD-8), como recorrido guiado.
//
// Mapa → Línea media (MEANGEN) → Álabes y malla (STAGEN) → Resolver (MULTALL) → Resultados → Datos.
// Cada paso muestra su estado real (hecho, desactualizado, resolviendo, revisar), cada pantalla
// explica qué hace su programa y el inspector sólo lleva las acciones de ese paso. El visor de
// resultados dibuja la máquina COMPLETA: todas las filas con su número de álabes y sin la carcasa
// opaca que antes tapaba los álabes.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { openInCad } from "@/stores/cadNavigation";
import { useT } from "@/lib/i18n";
import { api, apiBase, request, fetchBinary, type CaseSummary, type DeckSlot, type RunView } from "@/lib/turbo/api";
import { useDeckStore } from "@/lib/turbo/deckStore";
import { useRunSocket } from "@/lib/turbo/useRunSocket";
import { DeckPanel } from "@/components/turbo/DeckPanel";
import { RunControls } from "@/components/turbo/RunControls";
import { RunConsole } from "@/components/turbo/RunConsole";
import { ConvergenceChart } from "@/components/turbo/ConvergenceChart";
import { FieldViewer3D, type PassageMode } from "@/components/turbo/FieldViewer3D";
import { ColorBar } from "@/components/turbo/ColorBar";
import { ExportPanel } from "@/components/turbo/ExportPanel";
import { SweepPanel } from "@/components/turbo/SweepPanel";
import { BinariesPanel } from "@/components/turbo/BinariesPanel";
import { ProvenancePanel } from "@/components/turbo/ProvenancePanel";
import { Quantity } from "@/components/turbo/Quantity";
import { StatusDot } from "@/components/turbo/StatusDot";
import { StlViewer } from "@/components/geometry/StlViewer";
import type { Tsm1Header } from "@/lib/turbo/binpack";
import { CfdWorkspaceHeader } from "./CfdWorkspace";
import { CfdRunRegistry } from "./CfdRunRegistry";
import { TurboSliceViewer } from "./TurboSliceViewer";
import {
  Card, CheckLine, DeckFieldHelp, Eyebrow, GuideButton, GuideGlossary, GuideOverview, GuideStepper,
  MeshBudget, Segmented, StepIntro, type GuideStep, type StepState, type StepView, GUIDE_STEPS,
} from "./TurboGuide";

export const TURBO_STEPS = GUIDE_STEPS;
const control = "min-h-[40px] w-full rounded-lg border border-[var(--surface-3)] bg-[var(--surface-2)] px-2.5 text-sm";
const mono = { fontFamily: "var(--quasar-font-mono)" } as const;
/** Geometría sin campo: la tobera en gris y el rotor en el azul de la app, como en el diseño. */
const ROW_TINTS = ["#8FA3B0", "#3AA0FF"];
const FINISHED = ["succeeded", "stopped", "imported"];
interface Meta { rows: {nblades: number}[]; variables: { key: string; label: string; unit: string; min: number; max: number; p01: number; p99: number }[]; warning: string }
type ResultsView = "machine" | "passage" | "cuts";
type BladesView = "machine" | "meridional" | "blade";

const fmt = (v: number | null | undefined, d = 4) =>
  v === null || v === undefined || !Number.isFinite(v) ? "—" : v.toLocaleString(undefined, { maximumFractionDigits: d });

export function TurboWorkspace({ part, onBack, initialCase, initialRun }: { part: string | null; onBack: () => void; initialCase?: string; initialRun?: string }) {
  const t = useT();
  const g = (k: string, vars?: Record<string, string | number>) => t(`cad.turboGuide.${k}`, vars);
  const [step, setStep] = useState<GuideStep>(initialRun ? "results" : "map");
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [caseId, setCaseId] = useState(initialCase ?? "");
  const [name, setName] = useState("");
  const [flavor, setFlavor] = useState<"MIX" | "AXI">("MIX");
  const [savedText, setSavedText] = useState("");
  const [runId, setRunId] = useState<string | null>(initialRun ?? null);
  const [caseRuns, setCaseRuns] = useState<{run_id: string; status: string}[]>([]);
  const [summary, setSummary] = useState<RunView | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [header, setHeader] = useState<Tsm1Header | null>(null);
  const [field, setField] = useState("MACH_REL");
  const [hiddenRows, setHiddenRows] = useState<number[]>([]);
  const [showCasing, setShowCasing] = useState(false);
  const [resultsView, setResultsView] = useState<ResultsView>("machine");
  const [bladesView, setBladesView] = useState<BladesView>("machine");
  const [preparedRevision, setPreparedRevision] = useState<string | null>(null);
  const [layer, setLayer] = useState<"meridional" | "b2b">("meridional");
  const [sliceIndex, setSliceIndex] = useState(18);
  const [steps, setSteps] = useState(400);
  const [busy, setBusy] = useState(false);
  const [preparedUrl, setPreparedUrl] = useState<string | null>(null);
  const [geometryUrl, setGeometryUrl] = useState<string | null>(null);
  const [focusSlot, setFocusSlot] = useState<DeckSlot | null>(null);
  const { text, issues, reset } = useDeckStore();
  const { live, stop, kill } = useRunSocket(runId);
  const refresh = () => api.listCases().then(setCases);
  const task = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); } catch (e) { toast.error(String(e)); } finally { setBusy(false); }
  };
  useEffect(() => { void refresh().catch(e => toast.error(String(e))); }, []);
  useEffect(() => {
    if (!caseId) { reset(""); setSavedText(""); setCaseRuns([]); return; }
    let alive = true;
    void api.getCase(caseId).then(c => {
      if (!alive) return;
      setName(c.name); setFlavor(c.flavor); reset(c.deck_text); setSavedText(c.deck_text); setCaseRuns(c.runs ?? []);
      void useDeckStore.getState().refresh();
    }).catch(e => toast.error(String(e)));
    return () => { alive = false; };
  }, [caseId, reset]);
  useEffect(() => {
    setSummary(null); setMeta(null); setHeader(null); setHiddenRows([]);
    if (!runId || !FINISHED.includes(live.status)) return;
    let alive = true;
    void api.getRun(runId).then(r => { if (alive) setSummary(r); }).catch(e => toast.error(String(e)));
    void api.fieldMeta<Meta>(runId).then(m => { if (alive) setMeta(m); }).catch(e => toast.error(String(e)));
    return () => { alive = false; };
  }, [runId, live.status]);
  useEffect(() => {
    setGeometryUrl(null);
    if (!runId || step !== "blades" || bladesView !== "blade" || !summary) return;
    let alive = true; let url: string;
    void fetchBinary(`${apiBase()}/api/turbo/runs/${runId}/geometry.stl`).then(buf => {
      if (!alive) return;
      url = URL.createObjectURL(new Blob([buf])); setGeometryUrl(url);
    }).catch(e => toast.error(String(e)));
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [runId, step, bladesView, summary]);

  useEffect(() => { setPreparedUrl(null); setPreparedRevision(null); }, [text, caseId]);
  useEffect(() => () => { if (preparedUrl) URL.revokeObjectURL(preparedUrl); }, [preparedUrl]);
  const save = async () => { await api.updateCase(caseId, {deck_text: text, flavor, name}); setSavedText(text); await refresh(); };
  const prepare = () => task(async () => {
    await save();
    const result = await request<{url: string; revision: string}>(`/cases/${caseId}/geometry`, {method: "POST"});
    const buf = await fetchBinary(`${apiBase()}${result.url}`);
    setPreparedUrl(URL.createObjectURL(new Blob([buf]))); setPreparedRevision(result.revision);
    setBladesView("blade"); setStep("blades");
  });
  const create = () => task(async () => {
    let deck = text;
    if (!deck.trim()) {
      try { deck = (await api.deckStarter(flavor)).deck_text; } catch { /* AXI: el texto del usuario sigue siendo válido. */ }
    }
    const c = await api.createCase({name: name || t("cad.turbo.title"), flavor, deck_text: deck});
    setRunId(null); setCaseId(c.id); await refresh(); setStep("meanline");
  });
  const importExample = () => task(async () => {
    const r = await api.importExample("radial-sample"); await refresh(); setCaseId(r.case.id); setRunId(r.run_id); setStep("results");
  });
  const start = () => task(async () => {
    await save();
    const r = await api.startRun(caseId, {n_steps: steps});
    setCaseRuns(rows => [{run_id: r.run_id, status: r.status}, ...rows]);
    setRunId(r.run_id); setStep("run");
  });
  const sendToCad = () => task(async () => {
    await request(preparedRevision ? `/cases/${caseId}/geometry/${preparedRevision}/send-to-cad` : `/runs/${runId}/send-to-cad`, {method: "POST"});
    toast.success(t("cad.turbo.cadSent"));
  });
  const onHeader = useCallback((h: Tsm1Header) => setHeader(h), []);

  const done = Boolean(summary);
  const running = live.status === "queued" || live.status === "running";
  const dirty = Boolean(caseId) && text !== savedText;
  const quality = summary?.quality;
  const current = meta?.variables.find(v => v.key === field);
  const base = runId ? `${apiBase()}/api/turbo/runs/${runId}/field` : "";
  const rowIdx = (meta?.rows ?? []).map((_, i) => i);
  const visibleRows = rowIdx.filter(i => !hiddenRows.includes(i));
  const surfaceUrls = (variable: string, rows: number[]) => done && runId ? rows.map(i => `${base}/surfaces?var=${variable}&row=${i}`) : [];
  const fieldUrls = surfaceUrls(field, visibleRows);
  const geometryUrls = surfaceUrls("MACH_REL", rowIdx);
  const sliceUrl = done && runId ? `${base}/slice?var=${field}&kind=${layer}&index=${sliceIndex}` : null;
  // MULTALL imprime un JM por fila; el resumen trae su suma como JM_total, no JM.
  const grid = summary?.grid ? { ...summary.grid, JM: summary.grid.JM ?? summary.grid.JM_total } : null;
  const km = grid?.KM ?? 37;
  const lastRow = live.rows.at(-1);
  const limit = quality?.convergence_limit ?? null;

  const states: StepView[] = useMemo(() => {
    const meanline: StepState = !caseId ? "todo" : dirty ? "edit" : issues.some(i => i.severity === "error") ? "warn" : "done";
    const blades: StepState = dirty && (preparedRevision || done) ? "stale" : preparedRevision || done ? "done" : "todo";
    const run: StepState = running ? "live" : live.status === "failed" || live.status === "cancelled" ? "failed"
      : dirty && done ? "stale" : done ? "done" : "todo";
    const results: StepState = !quality ? "todo" : dirty ? "stale" : quality.trust === "good" ? "done" : "warn";
    const s: Record<GuideStep, StepState> = { map: "todo", meanline, blades, run, results, data: "todo" };
    return GUIDE_STEPS.map(key => ({ key, state: s[key] }));
  }, [caseId, dirty, issues, preparedRevision, done, running, live.status, quality]);

  const legend = <><span>{g("results.axis")}</span><span>{g("results.orbit")}</span></>;
  const caseSelect = (
    <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--ink-dim)" }}>{g("overview.caseOpen")}
      <select aria-label={t("cad.turbo.case")} value={caseId} onChange={e => { setRunId(null); setCaseId(e.target.value); }} className={control}>
        <option value="">—</option>{cases.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
  );
  const runSelect = (
    <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--ink-dim)" }}>{t("cad.turbo.runs")}
      <select aria-label={t("cad.turbo.runs")} value={runId ?? ""} onChange={e => setRunId(e.target.value || null)} className={control}>
        <option value="">—</option>{caseRuns.map(r => <option key={r.run_id} value={r.run_id}>{r.run_id} · {r.status}</option>)}</select></label>
  );
  const next = (label: string, to: GuideStep, hint?: string, onClick?: () => void, disabled?: boolean) => (
    <Card>
      <GuideButton primary disabled={disabled || busy} onClick={onClick ?? (() => setStep(to))}>{label}<ArrowRight size={14} aria-hidden="true" /></GuideButton>
      {hint && <p className="m-0 text-xs leading-normal" style={{ color: "var(--ink-dim)" }}>{hint}</p>}
    </Card>
  );

  // ---------------------------------------------------------------- pantallas
  let main: ReactNode = null;
  let aside: ReactNode = null;

  if (step === "map") {
    main = <GuideOverview onGo={setStep} />;
    aside = <>
      <Card>
        <Eyebrow>{g("overview.caseTitle")}</Eyebrow>
        {caseSelect}
        {caseId ? <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          <CheckLine ok={!!text.trim() && !issues.length} warn={issues.length > 0}
            title={!text.trim() ? g("overview.deckEmpty") : issues.length ? g("overview.deckIssues", {n: issues.length}) : g("overview.deckOk")}
            detail={`MEANGEN · ${flavor}`} />
          <CheckLine ok={!!preparedRevision || done} title={preparedRevision || done ? g("overview.geomOk") : g("overview.geomTodo")}
            detail={meta ? meta.rows.map((r, i) => g("results.rowN", {n: i + 1, b: r.nblades})).join(" · ") : undefined} />
          <CheckLine ok={done && quality?.trust === "good"} warn={done && quality?.trust !== "good"}
            title={running ? g("overview.runLive") : runId ? g("overview.runDone", {status: live.status}) : g("overview.runNone")}
            detail={quality ? g(`results.trust.${quality.trust}`) : undefined} />
        </ul> : <p className="m-0 text-sm leading-relaxed" style={{ color: "var(--ink-muted)" }}>{g("overview.noCase")}</p>}
        {done && <GuideButton primary onClick={() => setStep("results")}>{g("overview.openResults")}</GuideButton>}
        <div className="flex flex-wrap gap-2">
          <GuideButton disabled={busy} onClick={() => { setRunId(null); setCaseId(""); setName(""); setStep("meanline"); }}>{g("overview.newCase")}</GuideButton>
          <GuideButton disabled={busy} onClick={importExample}>{g("overview.example")}</GuideButton>
        </div>
      </Card>
      <Card><CfdRunRegistry onSelect={r => { if (r.engine === "multall") { setCaseId(r.case_id ?? ""); setRunId(r.run_id); setStep("results"); } else if (r.engine === "cfx") openInCad({kind: "cfd_turbo", engine: "cfx", cfxRunId: r.run_id, cfxSourceId: r.source_id}); else if (r.mesh_run_id) openInCad({kind: "mesh", runId: r.mesh_run_id, solveRunId: r.run_id, solveEngine: r.engine}); }} /></Card>
      <GuideGlossary />
    </>;
  }

  if (step === "meanline") {
    main = <>
      {dirty && (preparedRevision || done) && <p role="status" className="m-0 rounded-lg p-3 text-sm leading-normal" style={{ background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.35)", color: "var(--ink-primary)" }}>{g("meanline.stale")}</p>}
      <StepIntro eyebrow={g("stepOf", {n: 1, prog: "MEANGEN"})} title={g("meanline.title")}>{g("meanline.intro")}</StepIntro>
      {!caseId && <p className="m-0 text-sm" style={{ color: "var(--ink-muted)" }}>{t("cad.turbo.empty")}</p>}
      <DeckPanel flavor={flavor} focusedKey={focusSlot?.key} onFocusSlot={setFocusSlot} />
    </>;
    aside = <>
      <Card>
        <Eyebrow>{g("overview.caseTitle")}</Eyebrow>
        {caseSelect}
        <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--ink-dim)" }}>{g("meanline.caseName")}
          <input aria-label={t("cad.turbo.name")} className={control} value={name} onChange={e => setName(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--ink-dim)" }}>{g("meanline.branch")}
          <select aria-label="MEANGEN branch" value={flavor} onChange={e => setFlavor(e.target.value as "MIX" | "AXI")} className={control}>
            <option value="MIX">{g("meanline.branchMix")}</option><option value="AXI">{g("meanline.branchAxi")}</option></select></label>
        {!caseId && <GuideButton primary disabled={busy} onClick={create}>{g("meanline.create")}</GuideButton>}
      </Card>
      <DeckFieldHelp slot={focusSlot} text={text} />
      <Card>
        <Eyebrow>{g("meanline.validation")}</Eyebrow>
        <ul className="m-0 list-none p-0">
          <CheckLine ok={!issues.length && !!text.trim()} warn={issues.length > 0}
            title={issues.length ? g("meanline.validIssues", {n: issues.length}) : g("meanline.validOk")} detail={g("meanline.validHint")} />
        </ul>
      </Card>
      <Card>
        <GuideButton primary disabled={!caseId || busy || !text.trim()} onClick={prepare} title={!caseId ? g("meanline.needCase") : undefined}>
          {g("meanline.next")}<ArrowRight size={14} aria-hidden="true" /></GuideButton>
        <p className="m-0 text-xs leading-normal" style={{ color: "var(--ink-dim)" }}>{g("meanline.nextHint")}</p>
        <GuideButton disabled={!caseId || busy} onClick={() => task(save)}>{g("meanline.save")}</GuideButton>
      </Card>
    </>;
  }

  if (step === "blades") {
    const helpKey = bladesView === "machine" ? "helpMachine" : bladesView === "meridional" ? "helpMeridional" : "helpBlade";
    const stl = preparedUrl || geometryUrl;
    main = <>
      <StepIntro eyebrow={g("stepOf", {n: 2, prog: "STAGEN"})} title={g("blades.title")}>{g("blades.intro")}</StepIntro>
      <Card className="gap-0 overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 p-3" style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
          <Segmented label={g("blades.title")} value={bladesView} onChange={setBladesView} options={[
            { value: "machine", label: g("blades.viewMachine") }, { value: "meridional", label: g("blades.viewMeridional") }, { value: "blade", label: g("blades.viewBlade") }]} />
          {meta && <div className="flex flex-wrap gap-3.5 text-[13px]" style={{ color: "var(--ink-primary)" }}>
            {meta.rows.map((r, i) => <span key={i} className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-3 rounded-sm" style={{ background: ROW_TINTS[i % ROW_TINTS.length] }} />{g("results.rowN", {n: i + 1, b: r.nblades})}</span>)}
          </div>}
        </div>
        <div className="flex flex-wrap">
          <div className="min-w-0 flex-1 basis-[460px] p-3">
            {bladesView === "machine" && (geometryUrls.length
              ? <FieldViewer3D urls={geometryUrls} tints={ROW_TINTS} height="480px" legend={legend} />
              : <p className="p-6 text-sm" style={{ color: "var(--ink-muted)" }}>{g("blades.needRun")}</p>)}
            {bladesView === "meridional" && (done && runId
              ? <TurboSliceViewer url={`${base}/slice?var=MACH_REL&kind=meridional&index=0`} onHeader={onHeader} flat="#5B6B78" />
              : <p className="p-6 text-sm" style={{ color: "var(--ink-muted)" }}>{g("blades.needRun")}</p>)}
            {bladesView === "blade" && (stl
              ? <><p className="m-0 mb-2 text-xs" style={{ color: "var(--ink-dim)" }}>{t("cad.turbo.geometryHint")}</p><StlViewer url={stl} filename="STAGEN" height="460px" /></>
              : <p className="p-6 text-sm" style={{ color: "var(--ink-muted)" }}>{g("blades.needGeometry")}</p>)}
          </div>
          <div className="flex flex-1 basis-[240px] flex-col gap-2.5 p-4" style={{ borderLeft: "1px solid rgba(255,255,255,0.08)", background: "var(--surface-0)" }}>
            <Eyebrow>{g("results.show")}</Eyebrow>
            <p className="m-0 text-sm leading-relaxed" style={{ color: "var(--ink-primary)" }}>{g(`blades.${helpKey}`)}</p>
          </div>
        </div>
      </Card>
      <Card>
        <h3 className="m-0 text-base font-semibold" style={{ color: "var(--ink-primary)" }}>{g("blades.meshTitle")}</h3>
        <p className="m-0 text-sm leading-normal" style={{ color: "var(--ink-muted)" }}>{g("blades.meshIntro")}</p>
        <MeshBudget grid={grid} />
        {!grid && <p className="m-0 text-xs" style={{ color: "var(--ink-dim)" }}>{g("blades.meshUnknown")}</p>}
      </Card>
    </>;
    aside = <>
      <Card>
        <Eyebrow>{g("blades.source")}</Eyebrow>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          <CheckLine ok={!!preparedRevision} title={g("blades.srcPrepared")} detail={preparedRevision ? `SHA-256 ${preparedRevision.slice(0, 12)}…` : undefined} />
          <CheckLine ok={done} title={runId ? g("blades.srcRun", {id: runId}) : g("overview.runNone")} />
        </ul>
        {runSelect}
      </Card>
      <Card>
        <Eyebrow>{g("blades.cadTitle")}</Eyebrow>
        <GuideButton disabled={(!done && !preparedRevision) || busy} onClick={sendToCad}>{t("cad.turbo.sendCad")}</GuideButton>
        <p className="m-0 text-[13px] leading-normal" style={{ color: "var(--ink-muted)" }}>{g("blades.cadHint")}</p>
        <p className="m-0 text-xs leading-normal" style={{ color: "var(--ink-dim)" }}>{t("cad.turbo.meshOnly")}</p>
      </Card>
      {next(g("blades.next"), "run", g("blades.nextHint"))}
    </>;
  }

  if (step === "run") {
    const phase = live.step;
    const chain = (["meangen", "stagen", "multall"] as const).map((p, i) => {
      const at = phase ? ["meangen", "stagen", "multall"].indexOf(phase) : -1;
      const state = FINISHED.includes(live.status) || (running && at > i) ? "done" : running && at === i ? "live" : "wait";
      return { p, state };
    });
    const now = running ? (live.status === "queued" ? "nowQueued" : phase === "meangen" ? "nowMeangen" : phase === "stagen" ? "nowStagen" : "nowMultall")
      : FINISHED.includes(live.status) ? "nowDone" : ["failed", "cancelled", "interrupted"].includes(live.status) ? "nowFailed" : "nowIdle";
    const pct = live.phaseStep && live.of ? Math.round((100 * live.phaseStep) / live.of) : null;
    const eavg = lastRow?.eavg ?? quality?.final_eavg ?? null;
    const rat = lastRow?.rat_flow ?? quality?.final_rat_flow ?? null;
    main = <>
      <StepIntro eyebrow={g("stepOf", {n: 3, prog: "MULTALL"})} title={g("run.title")}>{g("run.intro")}</StepIntro>
      <Card className="flex-row flex-wrap gap-2.5">
        {chain.map(({ p, state }) => (
          <div key={p} className="flex flex-1 basis-[180px] flex-col gap-2 rounded-lg p-3" style={{ background: state === "live" ? "rgba(58,160,255,0.08)" : "var(--surface-0)", border: `1px solid ${state === "live" ? "var(--electric)" : "rgba(255,255,255,0.06)"}` }}>
            <span className="flex items-center gap-2.5">
              <span aria-hidden="true" className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[13px]" style={{ ...mono,
                color: state === "done" ? "var(--success)" : state === "live" ? "var(--electric-bright)" : "var(--ink-dim)",
                border: `1px solid ${state === "done" ? "var(--success)" : state === "live" ? "var(--electric)" : "rgba(255,255,255,0.18)"}` }}>{state === "done" ? "✓" : p === "meangen" ? 1 : p === "stagen" ? 2 : 3}</span>
              <span className="flex flex-1 flex-col"><span className="text-[13px]" style={{ ...mono, color: "var(--ink-primary)" }}>{p.toUpperCase()}</span>
                <span className="text-xs" style={{ color: "var(--ink-dim)" }}>{g(state === "done" ? "run.chainDone" : state === "live" ? "run.chainLive" : "run.chainWait")}</span></span>
              {p === "multall" && pct !== null && <span className="text-lg" style={{ ...mono, color: "var(--ink-primary)" }}>{pct} %</span>}
            </span>
            {p === "multall" && pct !== null && <span role="progressbar" aria-valuemin={0} aria-valuemax={live.of ?? 0} aria-valuenow={live.phaseStep ?? 0} className="block h-1.5 rounded" style={{ background: "rgba(255,255,255,0.08)" }}>
              <span className="block h-1.5 rounded" style={{ width: `${pct}%`, background: "var(--electric)" }} /></span>}
          </div>
        ))}
      </Card>
      <Card style={{ borderColor: "rgba(58,160,255,0.45)" }}>
        <div className="flex flex-wrap items-center justify-between gap-2"><Eyebrow color="var(--electric-bright)">{g("run.nowTitle")}</Eyebrow>{runId && <StatusDot status={live.status} />}</div>
        <p className="m-0 max-w-[900px] text-[15px] leading-relaxed" style={{ color: "var(--ink-primary)" }}>{g(`run.${now}`)}</p>
      </Card>
      <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))" }}>
        <Card className="gap-1 p-3.5"><span className="text-xs" style={{ color: "var(--ink-dim)" }}>{g("run.step")}</span>
          <span className="text-[22px]" style={{ ...mono, color: "var(--ink-primary)" }}>{fmt(live.phaseStep, 0)} <span className="text-[13px]" style={{ color: "var(--ink-dim)" }}>/ {fmt(live.of ?? steps, 0)}</span></span></Card>
        <Card className="gap-1 p-3.5"><span className="text-xs" style={{ color: "var(--ink-dim)" }}>{g("run.eavg")}</span>
          <span className="text-[22px]" style={{ ...mono, color: "var(--ink-primary)" }}>{fmt(eavg)}</span>
          <span className="text-xs" style={{ color: limit && eavg !== null && eavg > limit ? "var(--warning)" : "var(--ink-dim)" }}>
            {limit && eavg !== null ? (eavg > limit ? g("run.ofCriterion", {x: fmt(eavg / limit, 1), c: fmt(limit)}) : g("run.belowCriterion", {c: fmt(limit)})) : g("run.noCriterion")}</span></Card>
        <Card className="gap-1 p-3.5"><span className="text-xs" style={{ color: "var(--ink-dim)" }}>{g("run.ratFlow")}</span>
          <span className="text-[22px]" style={{ ...mono, color: "var(--ink-primary)" }}>{fmt(rat)}</span>
          {rat !== null && <span className="text-xs" style={{ color: "var(--ink-dim)" }}>{g("run.flowCloses", {p: fmt(Math.abs(rat - 1) * 100, 1)})}</span>}</Card>
        <Card className="gap-1 p-3.5"><span className="text-xs" style={{ color: "var(--ink-dim)" }}>{g("run.elapsed")}</span>
          <Quantity value={runId ? live.elapsed : null} unit="s" /></Card>
      </div>
      <Card>
        <h3 className="m-0 text-base font-semibold" style={{ color: "var(--ink-primary)" }}>{g("run.chartTitle")}</h3>
        <ConvergenceChart rows={live.rows} convLimit={limit ?? undefined} />
        <p className="m-0 text-[13px] leading-normal" style={{ color: "var(--ink-muted)" }}>{g("run.chartHint")}</p>
        {live.warnings.map(w => <p key={w.code} role="alert" className="m-0 text-sm" style={{ color: "var(--warning)" }}>{w.code}: {w.detail}</p>)}
      </Card>
      <details className="rounded-xl px-4 py-1" style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.08)" }}>
        <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-semibold" style={{ color: "var(--ink-primary)" }}>{g("run.console")}</summary>
        <div className="flex flex-col gap-3 pb-4">
          <RunConsole lines={live.lines} dropped={live.dropped} />
          <dl className="m-0 grid gap-x-4 gap-y-2 text-xs leading-normal" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))" }}>
            {[["EAVG", "lEavg"], ["EMAX · I J K", "lEmax"], ["ECONT", "lEcont"], ["IN / OUT FLOW · RAT FLOW", "lFlow"]].map(([k, v]) => (
              <div key={k}><dt style={{ ...mono, color: "var(--ink-primary)" }}>{k}</dt><dd className="m-0" style={{ color: "var(--ink-dim)" }}>{g(`run.${v}`)}</dd></div>))}
          </dl>
        </div>
      </details>
    </>;
    aside = <>
      <Card>
        <Eyebrow>{g("run.config")}</Eyebrow>
        <label className="flex flex-col gap-1 text-[13px]" style={{ color: "var(--ink-primary)" }}>{t("cad.turbo.steps")}
          <input type="number" min={1} max={100000} value={steps} disabled={running} onChange={e => setSteps(Number(e.target.value))} className={control} style={mono} /></label>
        <p className="m-0 text-xs leading-normal" style={{ color: "var(--ink-dim)" }}>{g("run.stepsHelp")}</p>
        <p className="m-0 text-xs" style={{ color: "var(--ink-dim)" }}>{t("cad.turbo.limits")}</p>
        <RunControls phase={live.status === "queued" || live.status === "running" ? live.status : runId ? "done" : "idle"} onStart={start} onStop={stop} onKill={kill}
          disabled={busy || !caseId || !text.trim() || !Number.isInteger(steps) || steps < 1} disabledReason={!caseId ? g("meanline.needCase") : undefined} />
      </Card>
      <Card>
        <Eyebrow>{g("run.stopTitle")}</Eyebrow>
        <p className="m-0 text-xs leading-normal" style={{ color: "var(--ink-muted)" }}>{g("run.stopHelp")}</p>
        {runSelect}
      </Card>
      {done && next(g("run.goResults"), "results")}
      <p className="m-0 text-xs leading-normal" style={{ color: "var(--ink-dim)" }}>{t("cad.turbo.independent")}</p>
    </>;
  }

  if (step === "results") {
    const trust = quality?.trust ?? "suspect";
    const tone = trust === "good" ? "var(--success)" : trust === "invalid" ? "var(--error)" : "var(--warning)";
    const y = summary?.y ?? {};
    const imbalance = quality?.flow_imbalance ?? (quality?.final_rat_flow != null ? Math.abs(quality.final_rat_flow - 1) : null);
    main = <>
      <StepIntro eyebrow={g("stepOf", {n: 4, prog: g("progResults")})} title={g("results.title")} />
      {!done ? <p className="m-0 text-sm" style={{ color: "var(--ink-muted)" }}>{t("cad.turbo.needRun")} {g("results.needRun")}</p> : <>
        <Card className="gap-4 p-5" style={{ borderColor: tone, background: "var(--surface-1)" }}>
          <div className="flex flex-wrap items-center gap-3.5">
            <span className="rounded-full px-3 py-1.5 text-[13px] font-medium" style={{ ...mono, color: tone, border: `1px solid ${tone}` }}>{g(`results.trust.${trust}`)}</span>
            <span className="flex-1 basis-[360px] text-[15px] leading-normal" style={{ color: "var(--ink-primary)" }}>{g(`results.trust.${trust}Text`)}</span>
          </div>
          <ul className="m-0 grid list-none gap-2.5 p-0" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))" }}>
            <CheckLine ok={!!quality?.converged} warn={!quality?.converged} title={quality?.converged ? g("results.converged") : g("results.notConverged")}
              detail={g("results.convergedText", {e: fmt(quality?.final_eavg), c: fmt(quality?.convergence_limit)})} />
            <CheckLine ok={imbalance !== null && imbalance < 0.01} warn={!(imbalance !== null && imbalance < 0.01)}
              title={imbalance !== null && imbalance < 0.01 ? g("results.flowOk") : g("results.flowBad")}
              detail={g("results.flowText", {r: fmt(quality?.final_rat_flow), p: fmt(imbalance !== null ? imbalance * 100 : null, 2)})} />
            <CheckLine ok={!!quality?.mesh_valid} warn={!quality?.mesh_valid} title={quality?.mesh_valid ? g("results.meshOk") : g("results.meshBad")}
              detail={quality?.stopped_by_user ? g("results.stoppedByUser", {n: fmt(quality.steps_run, 0)}) : `${fmt(quality?.steps_run, 0)} / ${fmt(quality?.steps_max, 0)}`} />
          </ul>
          {quality?.flags.length ? <p className="m-0 text-xs" style={{ ...mono, color: "var(--ink-dim)" }}>{quality.flags.map(f => `${f}: ${quality.flag_help[f] ?? ""}`).join(" · ")}</p> : null}
          {trust !== "good" && <p className="m-0 text-[13px] leading-normal" style={{ color: "var(--ink-muted)" }}><strong style={{ color: "var(--ink-primary)" }}>{g("results.whatToDo")}:</strong> {g("results.whatToDoText")}</p>}
        </Card>
        <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))" }}>
          {([["eta_tt", "etaTT"], ["PR_tt", "prTT"], ["mdot_in", "mdot"]] as const).map(([k, label]) => (
            <Card key={k} className="gap-1 p-3.5">
              <span className="text-xs" style={{ color: "var(--ink-dim)" }}>{g(`results.${label}`)}</span>
              <span className="text-2xl" style={{ color: "var(--ink-primary)" }}><Quantity value={y[k] ?? null} unit={summary?.units?.[k] ?? undefined} /></span>
              <span className="text-xs leading-snug" style={{ color: "var(--ink-dim)" }}>{k === "mdot_in" ? g("results.mdotNote") : trust !== "good" ? g("results.indicative") : ""}</span>
            </Card>))}
        </div>
        <Card className="gap-0 overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3" style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
            <Segmented label={g("results.field")} value={resultsView} onChange={setResultsView} options={[
              { value: "machine", label: g("results.tabMachine") }, { value: "passage", label: g("results.tabPassage") }, { value: "cuts", label: g("results.tabCuts") }]} />
            <span className="text-[13px]" style={{ color: "var(--ink-primary)" }}>{current ? `${current.key === "MACH_REL" ? "Mach RELATIVO" : current.label} (${current.unit})` : field}</span>
          </div>
          <div className="flex flex-wrap">
            <div className="min-w-0 flex-1 basis-[460px] p-3">
              {resultsView !== "cuts"
                ? (fieldUrls.length ? <FieldViewer3D urls={fieldUrls} passages={(resultsView === "machine" ? "all" : "one") as PassageMode} showCasing={showCasing} onHeader={onHeader} legend={legend} height="500px" />
                  : <p className="p-6 text-sm" style={{ color: "var(--ink-muted)" }}>{g("results.needRun")}</p>)
                : <TurboSliceViewer url={sliceUrl} onHeader={onHeader} />}
              {current && <div className="mt-3"><ColorBar colormap="turbo" label={current.label} unit={current.unit} min={header?.var.p01 ?? current.p01} max={header?.var.p99 ?? current.p99} dataMin={current.min} dataMax={current.max} /></div>}
            </div>
            <div className="flex flex-1 basis-[240px] flex-col gap-2.5 p-4" style={{ borderLeft: "1px solid rgba(255,255,255,0.08)", background: "var(--surface-0)" }}>
              <Eyebrow>{g("results.show")}</Eyebrow>
              <p className="m-0 text-sm leading-relaxed" style={{ color: "var(--ink-primary)" }}>{g(resultsView === "machine" ? "results.helpMachine" : resultsView === "passage" ? "results.helpPassage" : "results.helpCuts")}</p>
              <p className="m-0 mt-auto text-xs leading-normal" role="note" style={{ color: "var(--ink-dim)" }}>{t("cad.turbo.meshOnly")}</p>
            </div>
          </div>
        </Card>
      </>}
    </>;
    aside = <>
      <Card>{runSelect}</Card>
      {done && <Card>
        <Eyebrow>{g("results.field")}</Eyebrow>
        <select aria-label={t("cad.turbo.field")} value={field} onChange={e => setField(e.target.value)} className={control}>
          {meta?.variables.map(v => <option key={v.key} value={v.key}>{v.key === "MACH_REL" ? "Mach RELATIVO" : v.label} ({v.unit})</option>)}</select>
        {resultsView !== "cuts" ? <>
          <Eyebrow>{g("results.show")}</Eyebrow>
          {meta?.rows.map((r, i) => (
            <label key={i} className="flex min-h-[36px] items-center gap-2.5 text-sm" style={{ color: "var(--ink-primary)" }}>
              <input type="checkbox" checked={!hiddenRows.includes(i)} style={{ accentColor: "var(--electric)" }}
                onChange={e => setHiddenRows(h => e.target.checked ? h.filter(x => x !== i) : [...h, i])} />{g("results.rowN", {n: i + 1, b: r.nblades})}</label>))}
          <label className="flex min-h-[36px] items-center gap-2.5 text-sm" style={{ color: "var(--ink-primary)" }}>
            <input type="checkbox" checked={showCasing} onChange={e => setShowCasing(e.target.checked)} style={{ accentColor: "var(--electric)" }} />{g("results.casing")}</label>
        </> : <>
          <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--ink-dim)" }}>{g("results.slice")}
            <select aria-label="Layer" value={layer} onChange={e => setLayer(e.target.value as "meridional" | "b2b")} className={control}>
              <option value="meridional">{g("results.sliceMeridional")}</option><option value="b2b">{g("results.sliceB2b")}</option></select></label>
          {layer === "b2b" && <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--ink-dim)" }}>{t("cad.turbo.index")} · {Math.round((100 * sliceIndex) / Math.max(km - 1, 1))} %
            <input aria-label={t("cad.turbo.index")} type="range" min={0} max={km - 1} value={Math.min(sliceIndex, km - 1)} onChange={e => setSliceIndex(Number(e.target.value))} /></label>}
        </>}
      </Card>}
      {summary && <ProvenancePanel grid={grid} mesh={summary.mesh} steps={quality?.steps_run ?? null} />}
      {done && next(g("results.next"), "data")}
    </>;
  }

  if (step === "data") {
    main = <>
      <StepIntro eyebrow={g("progData")} title={g("data.title")}>{g("data.intro")}</StepIntro>
      <ExportPanel /><SweepPanel />
    </>;
    aside = <><BinariesPanel /><p className="m-0 text-xs leading-normal" style={{ color: "var(--ink-dim)" }}>{t("cad.turbo.independent")}</p></>;
  }

  return <div className="flex h-full min-h-0 flex-col" data-testid="turbo-workspace">
    <header className="flex flex-wrap items-center gap-3 border-b border-[var(--surface-3)] px-4 py-2.5">
      <button type="button" onClick={onBack} className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 text-[13px]" style={{ color: "var(--ink-muted)", border: "1px solid rgba(255,255,255,0.10)" }}>
        <ArrowLeft size={14} aria-hidden="true" />{t("cad.turbo.back")}</button>
      <CfdWorkspaceHeader part={part} engine="multall" onEngine={() => {}} />
      <button type="button" data-testid="turbo-open-cfx" onClick={() => openInCad({kind: "cfd_turbo", engine: "cfx"})} title={t("cad.cfx.switchHint")} className="min-h-[32px] rounded-lg border border-[var(--surface-3)] px-3 text-[12px]" style={mono}>{t("cad.cfx.switch")}</button>
      {name && caseId && <span className="ml-auto text-[13px]" style={{ color: "var(--ink-muted)" }}>{name}</span>}
    </header>
    <GuideStepper steps={states} active={step} onSelect={setStep} />
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      {/* Los hijos no encogen: una tarjeta con overflow-hidden se aplastaba hasta caber y la
          columna dejaba de tener nada que desplazar. */}
      <main className="flex min-w-0 flex-1 flex-col gap-5 p-5 lg:min-h-0 lg:overflow-y-auto [&>*]:shrink-0">
        {flavor === "AXI" && <p role="alert" className="m-0 rounded-lg p-3 text-sm" style={{ border: "1px solid var(--warning)", color: "var(--ink-primary)" }}>{t("cad.turbo.axial")}</p>}
        {main}
      </main>
      <aside className="flex w-full shrink-0 flex-col gap-4 p-4 lg:min-h-0 lg:w-[380px] lg:overflow-y-auto [&>*]:shrink-0" style={{ borderLeft: "1px solid rgba(255,255,255,0.08)" }}>
        {aside}
      </aside>
    </div>
  </div>;
}
