"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale } from "@/lib/i18n";
import { analysisApi, downloadAnalysisFile, saveBlob, vec, type AnalysisDoc, type AnalysisKind, type AnalysisRow, type ComparisonDoc, type RegistryEntry, type StudyDoc } from "@/lib/cfdAnalysis";
import { getView, listViews } from "@/lib/cfdView";
import type { CfdResultsView } from "./useCfdResultsView";
import { Block, Note, button, fmt, hint, small } from "./cfdUi";

export interface QuantitativeState {
  pickedFace: number | null; picking: boolean; selected: AnalysisDoc | null; compareId: string | null;
  viewError: string | null;
}
export const EMPTY_QUANTITATIVE: QuantitativeState = { pickedFace: null, picking: false, selected: null, compareId: null, viewError: null };

export function ProfilePlot({ rows, unit, second }: { rows: AnalysisRow[]; unit: string; second?: AnalysisRow[] }) {
  const all = [...rows, ...(second ?? [])].filter(r => r.value !== null && r.value !== undefined && Number.isFinite(r.value));
  if (!all.length) return null;
  const x = (r: AnalysisRow, i: number) => r.x_over_c ?? r.distance ?? i;
  const xs = all.map(x), ys = all.map(r => r.value!);
  const loX = Math.min(...xs), hiX = Math.max(...xs), loY = Math.min(...ys), hiY = Math.max(...ys);
  const path = (data: AnalysisRow[]) => {
    let pen = false;
    return data.map((r, i) => {
      if (r.value == null || r.inside === false) { pen = false; return ""; }
      const xy = `${35 + 310 * (x(r, i) - loX) / (hiX - loX || 1)},${150 - 125 * (r.value - loY) / (hiY - loY || 1)}`;
      const segment = `${pen ? "L" : "M"}${xy}`; pen = true; return segment;
    }).join(" ");
  };
  return <svg viewBox="0 0 370 180" role="img" aria-label={`Perfil / profile (${unit})`} className="w-full min-w-0">
    <path d="M35 15V150H350" fill="none" stroke="#667080" />
    <path d={path(rows)} fill="none" stroke="#3AA0FF" strokeWidth="2" />
    {second && <path d={path(second)} fill="none" stroke="#F59E0B" strokeWidth="2" />}
    <text x="3" y="16" fill="#B0BEC5" fontSize="9">{fmt(hiY, 4)} {unit}</text>
    <text x="3" y="149" fill="#B0BEC5" fontSize="9">{fmt(loY, 4)}</text>
    <text x="35" y="170" fill="#B0BEC5" fontSize="10">{fmt(loX, 3)} — {fmt(hiX, 3)} {rows[0]?.x_over_c !== undefined ? "x/c" : "m"}</text>
  </svg>;
}

export function CfdQuantitativePanel({ runId, state, setState, view }: {
  runId: string; state: QuantitativeState; setState: (patch: Partial<QuantitativeState>) => void; view: CfdResultsView;
}) {
  const { locale } = useLocale();
  const tr = (es: string, en: string) => locale === "es" ? es : en;
  const [kind, setKind] = useState<AnalysisKind>("probe");
  const [name, setName] = useState("P1");
  const [association, setAssociation] = useState("volume");
  const [point, setPoint] = useState("0, 0, 0");
  const [end, setEnd] = useState("1, 0, 0");
  const [field, setField] = useState("pressure");
  const [component, setComponent] = useState("magnitude");
  const [zones, setZones] = useState("");
  const [probeZone, setProbeZone] = useState("");
  const [count, setCount] = useState(100);
  const [plane, setPlane] = useState("z");
  const [coordinate, setCoordinate] = useState(0);
  const [origin, setOrigin] = useState("0, 0, 0");
  const [chordDirection, setChordDirection] = useState("1, 0, 0");
  const [chord, setChord] = useState(1);
  const [cut, setCut] = useState(false);
  const [length, setLength] = useState(.01);
  const [docs, setDocs] = useState<AnalysisDoc[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [compare, setCompare] = useState<ComparisonDoc | null>(null);
  const [deltaField, setDeltaField] = useState(false);
  const [includeB, setIncludeB] = useState(false);
  const [b, setB] = useState("");
  const [registry, setRegistry] = useState<RegistryEntry[]>([]);
  const [title, setTitle] = useState("");
  const [condition, setCondition] = useState("");
  const [studyId, setStudyId] = useState("");
  const [studies, setStudies] = useState<StudyDoc[]>([]);
  const [savedView, setSavedView] = useState("");
  const [views, setViews] = useState<{ view_id: string; title: string }[]>([]);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    const c = new AbortController(); controller.current = c;
    void Promise.all([
      analysisApi<AnalysisDoc[]>(`/runs/${runId}/analyses`, undefined, c.signal),
      analysisApi<RegistryEntry[]>("/registry", undefined, c.signal),
      analysisApi<StudyDoc[]>("/studies", undefined, c.signal),
      listViews(runId),
    ]).then(([a, r, s, v]) => { if (!c.signal.aborted) { setDocs(a); setRegistry(r); setStudies(s); setViews(v ?? []); } })
      .catch(e => { if (!c.signal.aborted) setError(String(e)); });
    return () => c.abort();
  }, [runId]);
  const work = async (fn: (signal: AbortSignal) => Promise<void>) => {
    const signal = controller.current!.signal;
    setBusy(true); setError("");
    try { await fn(signal); } catch (e) { if (!signal.aborted) setError(e instanceof Error ? e.message : String(e)); }
    finally { if (!signal.aborted) setBusy(false); }
  };
  const compute = () => work(async signal => {
    const zoneList = zones.split(",").map(s => s.trim()).filter(Boolean);
    const planeSpec = { axis: plane, coordinate };
    let spec: Record<string, unknown>;
    if (kind === "probe") {
      if (association === "surface" && probeZone.includes(",")) throw new Error(tr("La sonda admite una sola zona.", "A probe accepts one zone."));
      spec = { association, field, component, ...(association === "surface" && state.pickedFace !== null ? { face_id: state.pickedFace } : { point: vec(point) }), ...(association === "surface" && probeZone.trim() ? { zone: probeZone.trim() } : {}) };
    }
    else if (kind === "profile") spec = { start: vec(point), end: vec(end), count, field, component, sampling: "linear" };
    else if (kind === "section") spec = { plane: planeSpec, zones: zoneList, chord, chord_origin: vec(origin), chord_direction: vec(chordDirection) };
    else if (kind === "integral") spec = { field, ...(!cut && zoneList.length ? { zones: zoneList } : {}), ...(cut ? { plane: planeSpec } : {}) };
    else spec = { field: field === "shear" ? "shear" : "velocity", ...(field === "shear" && zoneList.length ? { zones: zoneList } : {}), limit: count, length_per_unit: length };
    const doc = await analysisApi<AnalysisDoc>(`/runs/${runId}/analyses`, { kind, name, spec, dataset: { run_id: runId } }, signal);
    if (signal.aborted) return;
    setDocs(ds => [...ds, doc]); setState({ selected: doc, picking: false });
  });
  const compareRuns = () => work(async signal => {
    const entry = registry.find(r => r.run_id === b);
    const out = await analysisApi<ComparisonDoc>("/comparisons", { a: runId, b, engine_b: entry?.engine ?? "quasar",
      ...(deltaField && entry?.engine === "quasar" ? { field: ["pressure", "cp", "temperature", "mach", "speed", "density", "velocity"].includes(field) ? field : "pressure", component } : {}),
      ...(kind === "profile" ? { profile: { start: vec(point), end: vec(end), count, field, component, sampling: "linear" } } : {}) }, signal);
    if (!signal.aborted) { setCompare(out); setState({ compareId: entry?.engine === "quasar" ? b : null }); }
  });
  const saveStudy = () => work(async signal => {
    const known = studies.find(s => s.study_id === studyId);
    const snapshot = view.toViewBody(name || "Análisis");
    let viewId = savedView;
    if (!viewId && !snapshot) throw new Error(tr("Espera a que el visor esté listo para guardar la vista.", "Wait for the viewer before saving its view."));
    if (snapshot && !viewId) {
      const { putView } = await import("@/lib/cfdView");
      viewId = `study-${Date.now().toString(36)}`;
      const saved = await putView(runId, viewId, snapshot, 0);
      if (!saved.ok) throw new Error(saved.error);
    }
    const members = (known?.members ?? []).filter(m => m.run_id !== runId).map(m => ({ run_id: m.run_id, engine: m.engine, condition: m.condition, view_id: m.view_id, analysis_id: m.analysis_id }));
    const runB = registry.find(r => r.run_id === b && r.engine !== "multall");
    if (includeB && runB && !members.some(m => m.run_id === b)) members.push({ run_id: b, engine: runB.engine as "quasar" | "fluent", condition: "B", view_id: null, analysis_id: null });
    const body = { title: title || known?.title || name, revision: known?.revision ?? 0,
      members: [...members, { run_id: runId, engine: "quasar", condition, view_id: viewId || null, analysis_id: state.selected?.analysis_id ?? null }] };
    const doc = await analysisApi<StudyDoc>(known ? `/studies/${known.study_id}` : "/studies", body, signal, known ? "PUT" : "POST");
    if (!signal.aborted) { setStudyId(doc.study_id); setStudies(ss => [...ss.filter(s => s.study_id !== doc.study_id), doc]); }
  });
  const selected = state.selected;
  const input = (label: string, value: string, change: (v: string) => void) => <label className="flex flex-col gap-1" style={hint}>{label}<input value={value} onChange={e => change(e.target.value)} style={small} /></label>;
  return <div className="flex flex-col gap-3" data-testid="cfd-quantitative">
    <Block title={tr("Análisis cuantitativo", "Quantitative analysis")}>
      <select aria-label={tr("Tipo de análisis", "Analysis type")} value={kind} onChange={e => { setKind(e.target.value as AnalysisKind); setField(e.target.value === "glyphs" ? "velocity" : "pressure"); setComponent("magnitude"); setState({ picking: false }); }} style={small}>
        {([['probe', tr('Sonda', 'Probe')], ['profile', tr('Perfil volumétrico', 'Volume profile')], ['section', tr('Sección Cp', 'Cp section')], ['integral', tr('Integral', 'Integral')], ['glyphs', tr('Glifos', 'Glyphs')]]).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      {input(tr("Nombre", "Name"), name, setName)}
      {kind === "probe" && <><label style={hint}>{tr("Asociación explícita", "Explicit association")}<select style={small} value={association} onChange={e => { setAssociation(e.target.value); setState({ pickedFace: null, picking: false }); }}><option value="volume">{tr("Volumen", "Volume")}</option><option value="surface">{tr("Superficie", "Surface")}</option></select></label>
        {association === "surface" && <><button type="button" style={button(state.picking)} onClick={() => setState({ picking: !state.picking })}>{tr("Fijar sonda por clic", "Pin probe by click")}</button><span style={hint}>{tr("Cara elegida", "Selected face")}: {state.pickedFace ?? "—"}</span><button type="button" onClick={() => setState({ pickedFace: null })}>{tr("Usar coordenadas", "Use coordinates")}</button></>}
      </>}
      {(kind === "probe" || kind === "profile") && input(tr("Punto inicial x, y, z (m)", "Start point x, y, z (m)"), point, setPoint)}
      {kind === "profile" && input(tr("Punto final x, y, z (m)", "End point x, y, z (m)"), end, setEnd)}
      {kind !== "section" && <label style={hint}>{tr("Campo", "Field")}<select style={small} value={field} onChange={e => { setField(e.target.value); setComponent("magnitude"); }}>{(kind === "glyphs" ? ["velocity", "shear"] : kind === "integral" ? ["pressure", "cp", "temperature", "mach", "heat_flux"] : kind === "probe" && association === "surface" ? ["pressure", "cp", "temperature", "mach", "shear", "heat_flux"] : ["pressure", "temperature", "cp", "mach", "speed", "density", "velocity"]).map(f => <option key={f}>{f}</option>)}</select></label>}
      {(field === "velocity" || field === "shear") && kind !== "glyphs" && <select aria-label="component" value={component} onChange={e => setComponent(e.target.value)} style={small}>{["magnitude", "x", "y", "z"].map(c => <option key={c}>{c}</option>)}</select>}
      {kind === "probe" && association === "surface" && input(tr("Zona de la sonda (una sola, opcional)", "Probe zone (one, optional)"), probeZone, setProbeZone)}
      {(kind === "section" || (kind === "integral" && !cut) || (kind === "glyphs" && field === "shear")) && input(tr("Zonas (nombres separados por coma)", "Zones (comma-separated names)"), zones, setZones)}
      {kind === "integral" && <label style={hint}><input type="checkbox" checked={cut} onChange={e => setCut(e.target.checked)} /> {tr("Corte: integral muestreada", "Cut: sampled integral")}</label>}
      {(kind === "section" || (kind === "integral" && cut)) && <div className="flex gap-2"><select aria-label="plane axis" value={plane} onChange={e => setPlane(e.target.value)} style={small}>{["x", "y", "z"].map(a => <option key={a}>{a}</option>)}</select><label style={hint}>d (m)<input type="number" value={coordinate} onChange={e => setCoordinate(Number(e.target.value))} style={small} /></label></div>}
      {kind === "section" && <>{input(tr("Origen de cuerda (m)", "Chord origin (m)"), origin, setOrigin)}{input(tr("Dirección de cuerda", "Chord direction"), chordDirection, setChordDirection)}<label style={hint}>c (m)<input type="number" min={1e-9} value={chord} onChange={e => setChord(Number(e.target.value))} style={small} /></label></>}
      {(kind === "profile" || kind === "glyphs") && <label style={hint}>{tr("Muestras / límite", "Samples / limit")}<input type="number" min={2} max={2000} value={count} onChange={e => setCount(Number(e.target.value))} style={small} /></label>}
      {kind === "glyphs" && <label style={hint}>{tr("Longitud por unidad de campo", "Length per field unit")}<input type="number" min={1e-9} value={length} onChange={e => setLength(Number(e.target.value))} style={small} /></label>}
      <button type="button" style={button(true)} disabled={busy || !name.trim()} onClick={compute}>{tr("Calcular y fijar", "Compute and pin")}</button>
      <span style={hint}>{tr("Las sondas fuera del ámbito no toman el valor de otra región. Perfil lineal por celdas; puede suavizar discontinuidades.", "Outside probes never sample another region. Cell-linear profiles may smooth discontinuities.")}</span>
      <ul>{docs.map(d => <li key={d.analysis_id}><button type="button" style={{ color: selected?.analysis_id === d.analysis_id ? "var(--electric)" : "var(--ink-muted)" }} onClick={() => setState({ selected: d })}>{d.name} · {d.kind}</button></li>)}</ul>
      {selected && <div data-testid="cfd-analysis-result" className="flex flex-col gap-2">
        <strong>{selected.name}</strong><span style={hint}>{selected.precision} · {selected.result.method} · {selected.dataset.solution_sha256.slice(0, 12)}</span>
        {selected.result.rows?.length && selected.kind === "profile" ? <ProfilePlot rows={selected.result.rows} unit={selected.result.unit ?? ""} /> : null}
        {selected.result.branches?.map(b => <div key={b.branch}><span style={hint}>{tr("Rama", "Branch")} {b.branch} · {b.closed ? tr("cerrada", "closed") : tr("abierta", "open")}</span><ProfilePlot rows={b.rows} unit="Cp" /></div>)}
        {selected.result.rows && <div className="max-h-44 overflow-auto"><table className="w-full text-xs"><thead><tr><th>ID</th><th>{tr("Zona / estado", "Zone / state")}</th><th>{selected.result.unit}</th></tr></thead><tbody>{selected.result.rows.map((r, i) => <tr key={i}><td title={JSON.stringify(r.point)}>{r.face_id ?? r.cell_id ?? "—"}</td><td>{r.inside ? r.zone ?? tr("Dentro", "Inside") : r.reason}</td><td>{fmt(r.value)}</td></tr>)}</tbody></table></div>}
        {selected.kind === "integral" && <><span style={hint}>A = {fmt(selected.result.area)} m² · {tr("Promedio", "Mean")} = {fmt(selected.result.mean)} {selected.result.unit}</span><span style={hint}>F = {JSON.stringify(selected.result.force)} N<br />Fp = {JSON.stringify(selected.result.force_pressure)} N<br />Fν = {JSON.stringify(selected.result.force_viscous)} N<br />M = {JSON.stringify(selected.result.moment)} N m</span><span style={hint}>{selected.result.discrete_balance ? tr("Flujo de cara discreto", "Discrete face flux") : tr("Flujo muestreado / no disponible en históricas", "Sampled flux / unavailable in historical runs")}: {fmt(selected.result.mass_flow)} kg/s</span></>}
        {selected.result.moment_reason && <Note tone="warn">{tr("El centro de momentos no está disponible; no se pueden calcular momentos.", "Moment center is unavailable; moments cannot be calculated.")}</Note>}
        {selected.kind === "glyphs" && <><span style={hint}>{selected.result.instances} · 1 {selected.result.unit} ↔ {selected.result.length_per_unit} m</span><button type="button" onClick={() => setState({ selected: null })}>{tr("Ocultar glifos", "Hide glyphs")}</button></>}
        <div className="flex gap-2"><button type="button" onClick={() => saveBlob(new Blob([JSON.stringify(selected, null, 2)], { type: "application/json" }), `${selected.analysis_id}.json`)}>JSON</button><button type="button" onClick={() => void work(async () => downloadAnalysisFile(`/runs/${runId}/analyses/${selected.analysis_id}?format=csv`, `${selected.analysis_id}.csv`))}>CSV</button></div>
      </div>}
    </Block>
    <Block title={tr("Comparación A/B", "A/B comparison")}>
      <span style={hint}>A · {runId}</span><select aria-label="Run B" value={b} onChange={e => { setB(e.target.value); setCompare(null); setState({ compareId: null }); }} style={small}><option value="">B…</option>{registry.filter(r => r.run_id !== runId && r.engine !== "multall").map(r => <option key={r.run_id} value={r.run_id}>{r.engine} · {r.run_id} · {r.status}</option>)}</select>
      <label style={hint}><input type="checkbox" checked={deltaField} onChange={e => setDeltaField(e.target.checked)} /> {tr("Delta de campo volumétrico por IDs (misma malla, máximo 200000 celdas)", "Volume field delta by IDs (same mesh, 200000 cell limit)")}</label>
      <button type="button" disabled={!b || busy} style={button(false)} onClick={compareRuns}>{tr("Comparar", "Compare")}</button>
      {state.compareId && <button type="button" onClick={() => setState({ compareId: null })}>{tr("Cerrar visor A/B", "Close A/B viewer")}</button>}
      {compare && <><Note tone={compare.compatible ? "info" : "warn"}>{compare.compatible ? tr("Referencias y física compatibles. Revisa también ambos diagnósticos.", "References and physics compatible. Review both assessments too.") : compare.reasons.join(" · ")}</Note>
        {compare.compatible && <span style={hint}>{compare.controlled ? tr("Condiciones y malla coincidentes: comparación controlada.", "Matching conditions and mesh: controlled comparison.") : tr("Las condiciones o la malla difieren: comparación no controlada.", "Conditions or mesh differ: comparison is not controlled.")}</span>}
        {compare.mapping?.reason && <span style={hint}>{compare.mapping.reason}</span>}
        <span style={hint}>{tr("Cámara y escala vinculadas en el visor A/B; diferencia B − A.", "Camera and scale linked in A/B view; difference B − A.")}</span>
        <table className="w-full text-xs"><thead><tr><th></th><th>A</th><th>B</th><th>Δ</th><th>%</th></tr></thead><tbody>{compare.deltas.map(r => <tr key={r.quantity}><th>{r.quantity}</th><td>{fmt(r.a)}</td><td>{fmt(r.b)}</td><td>{fmt(r.delta)}</td><td>{fmt(r.percent)}</td></tr>)}</tbody></table>
        {compare.deltas.some(r => r.reason === "moment_center_unavailable") && <Note tone="warn">{tr("Sin centro de momentos no se comparan los coeficientes de momento.", "Moment coefficients cannot be compared without a moment center.")}</Note>}
        {compare.profiles && <><span style={hint}>{tr("Cobertura común", "Common coverage")}: {fmt(100 * compare.profiles.common_coverage)} %</span><ProfilePlot rows={compare.profiles.a.rows} second={compare.profiles.b.rows} unit={compare.profiles.a.unit} /></>}
        {compare.field_delta && <span style={hint}>Δ {compare.field_delta.field} · {compare.field_delta.values.length} {tr("celdas por ID; valores completos en JSON", "cells by ID; full values in JSON")} · {compare.field_delta.unit}</span>}
        <details><summary>{tr("Configuración y diagnósticos", "Configuration and assessments")}</summary><pre className="max-h-64 overflow-auto whitespace-pre-wrap text-[10px]">{JSON.stringify({ differences: compare.configuration_differences, assessment_a: compare.assessment_a, assessment_b: compare.assessment_b, integrals_a: compare.integrals_a, integrals_b: compare.integrals_b, metadata_b: compare.metadata_b }, null, 2)}</pre></details>
        <button type="button" onClick={() => saveBlob(new Blob([JSON.stringify(compare, null, 2)], { type: "application/json" }), "comparison.json")}>JSON</button>
      </>}
    </Block>
    <Block title={tr("Estudios y vistas reproducibles", "Studies and reproducible views")}>
      <select aria-label="study" style={small} value={studyId} onChange={e => { setStudyId(e.target.value); setTitle(studies.find(s => s.study_id === e.target.value)?.title ?? ""); }}><option value="">{tr("Nuevo estudio", "New study")}</option>{studies.map(s => <option key={s.study_id} value={s.study_id}>{s.title}</option>)}</select>
      {input(tr("Título del estudio", "Study title"), title, setTitle)}{input(tr("Etiqueta de condición", "Condition label"), condition, setCondition)}
      <select aria-label="saved view" value={savedView} onChange={e => setSavedView(e.target.value)} style={small}><option value="">{tr("Guardar vista actual", "Save current view")}</option>{views.map(v => <option key={v.view_id} value={v.view_id}>{v.title}</option>)}</select>
      {b && <label style={hint}><input type="checkbox" checked={includeB} onChange={e => setIncludeB(e.target.checked)} /> {tr("Incluir también corrida B", "Also include run B")}</label>}
      <button type="button" disabled={busy} onClick={saveStudy} style={button(false)}>{tr("Añadir corrida y vista", "Add run and view")}</button>
      {studyId && <><a href={`#cfd-study=${studyId}`} style={hint}>{studyId}</a><button type="button" onClick={() => void work(async () => downloadAnalysisFile(`/studies/${studyId}/download`, `${studyId}.zip`))}>{tr("Exportar paquete", "Export package")}</button>
        {studies.find(s => s.study_id === studyId)?.members.filter(m => m.run_id === runId && m.view_id).map(m => <button type="button" key={m.run_id} onClick={() => void work(async () => {
          const doc = m.view ?? await getView(runId, m.view_id!);
          if (doc && typeof doc === "object") view.applyView(doc as Parameters<typeof view.applyView>[0]);
        })}>{tr("Restaurar vista del estudio", "Restore study view")}</button>)}
      </>}
    </Block>
    {busy && <span role="status" style={hint}>{tr("Calculando…", "Computing…")}</span>}
    {error && <Note tone="error">{error}</Note>}
  </div>;
}
