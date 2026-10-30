"use client";

import { useEffect, useState } from "react";
import { compareFemRuns, getFemStudy, listFemStudies, startFemStudy, cancelFemStudy, fluxFmt, mm, mpa, tempC, type FemComparison, type FemSavedCase, type FemStudy } from "@/lib/fem";
import type { useFemSolve } from "./useFemSolve";
import { Notice, monoStyle } from "@/components/phy/ui";
import { Section, smallInput } from "./MeshSetupForm";
import { useT } from "@/lib/i18n";
import { SimBatchPanel } from "../cfd/SimBatchPanel";
import { SimContrastCard } from "@/components/cad/SimContrastCard";
import { SimTemplateBuilder } from "@/components/cad/SimTemplateBuilder";
import { SimDatasetPanel } from "../cfd/SimDatasetPanel";

export function FemWorkspacePanel({ fem, onResults, onDraft, onCaseSaved }: { fem: ReturnType<typeof useFemSolve>; onResults: () => void; onDraft: () => void;
  onCaseSaved?: (saved: FemSavedCase) => void }) {
  const t = useT();
  const [title, setTitle] = useState("");
  const [other, setOther] = useState("");
  const [comparison, setComparison] = useState<FemComparison | null>(null);
  const [study, setStudy] = useState<FemStudy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tolerance, setTolerance] = useState(2);
  const [stressTolerance, setStressTolerance] = useState(5);
  const [budget, setBudget] = useState(200000);
  const [probe, setProbe] = useState("");
  const [body, setBody] = useState("");
  const [studyTimeout, setStudyTimeout] = useState(1800);
  const studyBusy = study?.status === "queued" || study?.status === "running";
  const metricLabel = (name: string) => t(({displacement_m:"cad.solve.maxDisp",von_mises_Pa:"cad.solve.maxVm",strain_energy_J:"cad.solve.strainEnergy",
    max_temperature:"cad.solve.maxTemp",max_heat_flux_W_m2:"cad.solve.maxFlux",
    first_frequency_hz:"cad.solve.freq",first_load_factor:"cad.solve.bucklingFirst",reaction_norm_N:"cad.solve.reactionForce",reaction_moment_norm_Nm:"cad.solve.reactionMoment",stress_Pa:"cad.solve.probeStress"} as Record<string,string>)[name] ?? name);
  const metricValue = (name: string, value: number | null) => value == null ? "—" : name === "displacement_m" ? mm(value)
    : name === "von_mises_Pa" ? mpa(value) : name === "max_temperature" ? tempC(value) : name === "max_heat_flux_W_m2" ? fluxFmt(value)
    : name === "first_load_factor" ? `λ = ${value.toPrecision(4)}`
    : `${value.toPrecision(4)} ${name === "strain_energy_J" ? "J" : "Hz"}`;
  useEffect(() => {
    let live = true;
    if (fem.runId) void listFemStudies(fem.runId).then((rows) => { if (live) setStudy(rows?.[0] ?? null); });
    return () => { live = false; };
  }, [fem.runId]);
  useEffect(() => {
    if (!studyBusy || !study) return;
    let live = true;
    const timer = setInterval(() => void getFemStudy(study.study_id).then((s) => { if (live && s) setStudy(s); }), 1000);
    return () => { live = false; clearInterval(timer); };
  }, [studyBusy, study?.study_id]); // eslint-disable-line react-hooks/exhaustive-deps
  const compare = async () => {
    if (!fem.runId || !other) return;
    setError(null);
    try { setComparison(await compareFemRuns([fem.runId, other])); } catch (e) { setError(String(e)); }
  };
  const start = async () => {
    if (!fem.runId) return;
    setError(null);
    const point = probe.trim() ? probe.split(/[,;\s]+/).map(Number).map((n) => n / 1000) : undefined;
    if (point && (point.length !== 3 || point.some((n) => !Number.isFinite(n)))) { setError(t("cad.solve.invalidProbe")); return; }
    try { setStudy(await startFemStudy(fem.runId, { tolerance: tolerance / 100, stress_tolerance: stressTolerance / 100,
      max_dof: budget, timeout_s: studyTimeout, ...(point ? { stress_point: point, ...(body ? { stress_body: body } : {}) } : {}) }));
    } catch (e) { setError(String(e)); }
  };
  const input = { ...smallInput, width: "100%" };
  const action = { ...smallInput, cursor: "pointer" };
  return <div className="flex flex-col gap-2" style={{ ...monoStyle, fontSize: 11 }}>
    <Section title={t("cad.solve.cases")}>
      <input aria-label={t("cad.solve.caseName")} placeholder={t("cad.solve.caseName")} style={input}
        value={title || fem.selectedCase?.title || ""} disabled={fem.running} onChange={(e) => setTitle(e.target.value)} />
      <div className="flex gap-2">
        <button type="button" style={action} disabled={fem.running || !(title || fem.selectedCase?.title)}
          onClick={() => void fem.saveCase(title || fem.selectedCase!.title).then((s) => { if (s) onCaseSaved?.(s); })}>{t("cad.solve.saveCase")}</button>
        <button type="button" style={action} disabled={fem.running || !title}
          onClick={() => void fem.saveCase(title, true).then((s) => { if (s) onCaseSaved?.(s); })}>{t("cad.solve.saveCopy")}</button>
      </div>
      <select aria-label={t("cad.solve.cases")} value={fem.selectedCase?.case_id ?? ""} style={input} disabled={fem.running}
        onChange={(e) => { const saved = fem.savedCases.find((c) => c.case_id === e.target.value); if (saved) { fem.loadCase(saved); setTitle(saved.title); onDraft(); } }}>
        <option value="">{t("cad.solve.draft")}</option>
        {fem.savedCases.map((c) => <option key={c.case_id} value={c.case_id}>{c.title} · r{c.revision}</option>)}
      </select>
      {fem.selectedCase ? <span>{`${fem.selectedCase.case_id} · r${fem.selectedCase.revision} · ${fem.selectedCase.mesh_sha256.slice(0, 12)}`}</span> : null}
      {fem.selectedCase ? <select aria-label={t("cad.solve.caseRevision")} style={input} value={fem.selectedCase.revision} disabled={fem.running}
        onChange={(e) => { void fem.selectCaseRevision(Number(e.target.value)); onDraft(); }}>
        {Array.from({ length: Math.max(fem.selectedCase.revision, fem.savedCases.find((c) => c.case_id === fem.selectedCase!.case_id)?.revision ?? 1) }, (_, i) => i + 1).map((r) => <option value={r} key={r}>{`r${r}`}</option>)}
      </select> : null}
      {fem.selectedCase?.source_state !== undefined && fem.selectedCase.source_state !== "unchanged" ? <Notice tone="warn">{t("cad.solve.archivedSource")}</Notice> : null}
    </Section>
    <Section title={t("cad.solve.history")}>
      <select aria-label={t("cad.solve.history")} style={input} value={fem.runId ?? ""} disabled={fem.running}
        onChange={(e) => { if (e.target.value) { void fem.selectRun(e.target.value); setComparison(null); onResults(); } }}>
        <option value="">{t("cad.solve.selectRun")}</option>
        {fem.runs.map((r) => <option key={r.run_id} value={r.run_id}>{r.run_id} · {t(`cad.solve.type_${r.kind}`)} · {r.status}{r.case_revision ? ` · r${r.case_revision}` : ""}</option>)}
      </select>
      {fem.report ? <>
        <select aria-label={t("cad.solve.compareRun")} value={other} onChange={(e) => setOther(e.target.value)} style={input}>
          <option value="">{t("cad.solve.compareRun")}</option>
          {fem.runs.filter((r) => r.status === "ok" && r.run_id !== fem.runId && r.kind === fem.report?.kind).map((r) => <option key={r.run_id} value={r.run_id}>{r.run_id}</option>)}
        </select>
        <button type="button" style={action} disabled={!other} onClick={() => void compare()}>{t("cad.solve.compare")}</button>
      </> : null}
      {comparison && comparison.rows[0]?.run_id === fem.runId ? <>
        <span>{t(comparison.same_mesh ? "cad.solve.sameMesh" : "cad.solve.differentMesh")}</span>
        <table><tbody>{Object.entries(comparison.rows[0].metrics).filter(([,v]) => v !== null).map(([key]) => <tr key={key}>
          <th className="text-left">{metricLabel(key)}</th>{comparison.rows.map((row) => <td key={row.run_id}>{metricValue(key,row.metrics[key])} {row.relative_to_first[key] == null ? "" : `(${(row.relative_to_first[key]!*100).toFixed(2)}%)`}</td>)}
        </tr>)}</tbody></table>
        <span>{t("cad.solve.compareNote")}</span>
      </> : null}
    </Section>
    {fem.report && (fem.report.kind === "static" || fem.report.kind === "modal") ? <Section title={t("cad.solve.convergence")}>
      <span>{t("cad.solve.convergenceHint")}</span>
      <label>{t("cad.solve.tolerance")}<input type="number" min={.01} max={50} value={tolerance} style={input} onChange={(e) => setTolerance(Number(e.target.value))} /></label>
      <label>{t("cad.solve.dofBudget")}<input type="number" min={12} max={3000000} value={budget} style={input} onChange={(e) => setBudget(Number(e.target.value))} /></label>
      <label>{t("cad.solve.timeBudget")}<input type="number" min={10} max={7200} value={studyTimeout} style={input} onChange={(e) => setStudyTimeout(Number(e.target.value))} /></label>
      {fem.report.kind === "static" ? <>
        <label>{t("cad.solve.stressTolerance")}<input type="number" min={.01} max={50} value={stressTolerance} style={input} onChange={(e) => setStressTolerance(Number(e.target.value))} /></label>
        <input aria-label={t("cad.solve.stressProbe")} placeholder={t("cad.solve.stressProbe")} value={probe} style={input} onChange={(e) => setProbe(e.target.value)} />
        <input aria-label={t("cad.solve.probeBody")} placeholder={t("cad.solve.probeBody")} value={body} style={input} onChange={(e) => setBody(e.target.value)} />
      </> : null}
      <button type="button" style={action} disabled={studyBusy || fem.running} onClick={() => void start()}>{t("cad.solve.startStudy")}</button>
      {studyBusy ? <button type="button" style={action} onClick={() => void cancelFemStudy(study!.study_id).then(setStudy).catch((e) => setError(String(e)))}>{t("cad.solve.cancel")}</button> : null}
      {study && study.base_run_id === fem.runId ? <>
        <span>{`${study.study_id} · ${study.status} · ${study.stage ?? ""}`}</span>
        {study.levels.map((l) => <button type="button" style={action} key={l.run_id} onClick={() => { void fem.selectRun(l.run_id); onResults(); }}>
          {`${l.size_factor} · ${l.dof} GDL · ${l.run_id}`}
        </button>)}
        {study.assessment ? <Notice tone={study.assessment.converged ? "info" : "warn"}>{t(study.assessment.converged ? "cad.solve.stableStudy" : "cad.solve.unstableStudy")}
          {!study.assessment.stress_checked ? ` ${t("cad.solve.stressNotChecked")}` : ""}
          {study.assessment.intervals.map((interval, i) => <div key={i}>{Object.entries(interval).map(([name, metric]) => `${metricLabel(name)}: ${(metric.relative_change*100).toFixed(2)}% / ${(metric.tolerance*100).toFixed(1)}%`).join(" · ")}</div>)}
        </Notice> : null}
        {study.error ? <Notice tone="err">{study.error.message}</Notice> : null}
      </> : null}
    </Section> : null}
    {fem.runId && fem.report ? <SimContrastCard runId={fem.runId} /> : null}
    {fem.runId && fem.report ? <Section title={t("designWorkflows.sim.builder.title")}>
      <SimTemplateBuilder engine="fem" runId={fem.runId} />
    </Section> : null}
    {fem.runId && fem.report ? <Section title={t("cad.cfd.batch.title")}>
      <SimBatchPanel engine="fem" sourceRunId={fem.runId} onOpenRun={(p) => { if (p.run_id) { void fem.selectRun(p.run_id); onResults(); } }} />
    </Section> : null}
    {fem.runId && fem.report ? <Section title={t("cad.cfd.dataset.title")}><SimDatasetPanel engine="fem" /></Section> : null}
    {error ? <Notice tone="err">{error}</Notice> : null}
  </div>;
}
