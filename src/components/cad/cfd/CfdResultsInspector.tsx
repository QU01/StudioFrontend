"use client";

// Pantalla 5 «Resultados» del caso CFD (plan CFD nativo, 6.3 → 11 → 12.0): inspector.
//
// En vez de un panel único que crece sin fin, cuatro pestañas (diseño de la pantalla 7 del lienzo):
// - Capas: capas con opacidad, zonas (visibles, aislada y selección visual), cámara, vistas guardadas
//   y exportación PNG.
// - Campo y escala: campos de superficie y de volumen del catálogo de la corrida, con su ficha (unidad,
//   asociación, método, referencias), y una escala por campo y unidad.
// - Análisis: corte y líneas de corriente, coeficientes Quasar frente a Fluent, cargas, reproyección
//   y descargas.
// - Diagnóstico: la evaluación por dimensión de la fase 11.
// La cabecera, fija, muestra siempre el dataset activo y su diagnóstico; en ancho estrecho las
// pestañas se compactan y el cuerpo se pliega.
//
// El estado lo lleva `useCfdResultsView` (se reexporta aquí: el arnés lo importa de este módulo).

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Download, GitCompare, Image as ImageIcon, Loader2, Save } from "lucide-react";
import {
  coefficientRows,
  downloadNative,
  dragSplit,
  solutionQuality,
  reprojectReport,
  type NativeReport,
  type SurfaceData,
  type ReferenceSpec,
} from "@/lib/cfdNative";
import { colorFields, prettyUnit, type FieldComponent, type FieldDescriptor } from "@/lib/cfdFields";
import { LAYER_IDS, getView, listViews, putView, viewIdOf, type FieldChoice, type ViewSummary } from "@/lib/cfdView";
import { useT, type Translate } from "@/lib/i18n";
import { Block, Note, Pill, button, fmt, hint, mono, pct, small } from "./cfdUi";
import { CfdReferenceEditor } from "./CfdReferenceEditor";
import { CfdScaleEditor } from "./CfdScaleEditor";
import type { ViewerApi } from "./CfdResultsViewer";
import type { CameraPreset, CfdResultsView } from "./useCfdResultsView";

export { useCfdResultsView } from "./useCfdResultsView";
export type { CfdResultsView, SliceAxis } from "./useCfdResultsView";

export type InspectorTab = "layers" | "field" | "analysis" | "diagnosis";
const TABS: InspectorTab[] = ["layers", "field", "analysis", "diagnosis"];

/** Etiqueta de un campo del catálogo (clave i18n o, si falta, la etiqueta inglesa del backend). */
export function fieldLabel(t: Translate, f: FieldDescriptor | null): string {
  if (!f) return "—";
  const s = t(f.label_key);
  return s === f.label_key ? f.label : s;
}

export interface CfdResultsInspectorProps {
  runId: string | null;
  report: NativeReport | null;
  surface: SurfaceData | null;
  view: CfdResultsView;
  /** Coeficientes de una corrida de Fluent sobre la misma malla, si existe. */
  fluent: { cd?: number | null; cl?: number | null; cm?: number | null } | null;
  onCompareFluent?: () => void;
  /** Visor montado: exportación PNG. */
  viewerApi?: { current: ViewerApi | null };
  /** Error al leer la superficie (archivo corrupto o incoherente). */
  surfaceError?: string | null;
}

function FieldPicker({ title, fields, choice, onChange, t }: { title: string; fields: FieldDescriptor[]; choice: FieldChoice; onChange: (c: FieldChoice) => void; t: Translate }) {
  const f = fields.find((x) => x.id === choice.id) ?? null;
  return (
    <div className="flex flex-col gap-1">
      <label className="flex flex-wrap items-center gap-2" style={mono(11.5, "var(--ink-muted)")}>
        {title}
        <select value={choice.id} onChange={(e) => onChange({ id: e.target.value, component: null, display_unit: null })} style={{ ...small, maxWidth: "100%" }} data-testid={`cfd-field-${title}`}>
          {fields.map((x) => (
            <option key={x.id} value={x.id} disabled={!x.available}>
              {fieldLabel(t, x)}
              {x.available ? "" : ` — ${t(`cad.cfd.view.reason_${x.reason ?? "not_in_run"}`)}`}
            </option>
          ))}
        </select>
      </label>
      {f && f.components.length ? (
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t("cad.cfd.view.component")}>
          {(["magnitude", ...f.components] as FieldComponent[]).map((c) => (
            <Pill key={c} on={(choice.component ?? "magnitude") === c} onClick={() => onChange({ ...choice, component: c })}>
              {c === "magnitude" ? "|v|" : c}
            </Pill>
          ))}
        </div>
      ) : null}
      {f && f.display_units.length ? (
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t("cad.cfd.view.displayUnit")}>
          {f.display_units.map((u) => (
            <Pill key={u.unit} on={(choice.display_unit ?? f.unit) === u.unit} onClick={() => onChange({ ...choice, display_unit: u.unit })}>
              {u.unit}
            </Pill>
          ))}
        </div>
      ) : null}
      {f ? (
        <span style={hint} data-testid="cfd-field-card">
          {prettyUnit(f.unit) || t("cad.cfd.view.dimensionless")} · {t(`cad.cfd.view.assoc_${f.association}`)}
          {f.components.length ? ` · ${t("cad.cfd.view.vector")}` : ""} · {f.method}
          {f.references.length ? ` · ${t("cad.cfd.view.references")}: ${f.references.join(", ")}` : ""}
        </span>
      ) : (
        <Note tone="warn">{t("cad.cfd.view.reason_not_in_run")}</Note>
      )}
      {f && !f.available ? <Note tone="warn">{t(`cad.cfd.view.reason_${f.reason ?? "not_in_run"}`)}</Note> : null}
    </div>
  );
}

function ViewsBlock({ runId, view, viewerApi, t }: { runId: string | null; view: CfdResultsView; viewerApi?: { current: ViewerApi | null }; t: Translate }) {
  const [title, setTitle] = useState("");
  const [saved, setSaved] = useState<ViewSummary[]>([]);
  const [status, setStatus] = useState<{ tone: "info" | "warn" | "error"; text: string } | null>(null);
  const [conflict, setConflict] = useState<{ id: string; revision: number } | null>(null);
  const runRef = useRef(runId);
  useEffect(() => {
    runRef.current = runId;
  });
  const refresh = useCallback(() => {
    if (!runId) return;
    void listViews(runId).then((list) => {
      if (runRef.current === runId && list) setSaved(list);
    });
  }, [runId]);
  useEffect(refresh, [refresh]);

  const save = async (revisionOverride?: number) => {
    const body = view.toViewBody(title || t("cad.cfd.view.untitled"));
    if (!runId || !body) return;
    const id = viewIdOf(title || "vista");
    const known = saved.find((v) => v.view_id === id);
    const out = await putView(runId, id, body, revisionOverride ?? known?.revision ?? 0);
    if (runRef.current !== runId) return;
    if (out.ok) {
      setStatus({ tone: "info", text: t("cad.cfd.view.saved", { id, revision: out.doc.revision }) });
      setConflict(null);
      refresh();
    } else if (out.conflict !== null) {
      setConflict({ id, revision: out.conflict });
      setStatus({ tone: "warn", text: t("cad.cfd.view.conflict", { revision: out.conflict }) });
    } else setStatus({ tone: "error", text: out.error });
  };
  const open = async (id: string) => {
    if (!runId) return;
    try {
      const doc = await getView(runId, id);
      if (runRef.current !== runId) return;
      const notes = view.applyView(doc);
      setTitle(doc.title);
      const warn = [...(doc.warnings ?? []).map((w) => t(`cad.cfd.view.warn_${w.code}`, { field: w.field ?? "", zone: w.zone ?? "" })), ...notes.map((n) => n)];
      setStatus(warn.length ? { tone: "warn", text: warn.join(" · ") } : { tone: "info", text: t("cad.cfd.view.opened", { id }) });
    } catch (e) {
      setStatus({ tone: "error", text: String(e) });
    }
  };
  const exportPng = async () => {
    const blob = await viewerApi?.current?.exportPng();
    if (!blob) {
      setStatus({ tone: "error", text: t("cad.cfd.view.exportFailed") });
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${runId ?? "cfd"}-${viewIdOf(title || "vista")}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <Block title={t("cad.cfd.view.views")}>
      <div className="flex flex-wrap items-center gap-2">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("cad.cfd.view.titlePlaceholder")} aria-label={t("cad.cfd.view.titlePlaceholder")} maxLength={120} style={{ ...small, flex: 1, minWidth: 120 }} />
        <button type="button" disabled={!view.camera || !runId} onClick={() => void save()} className="flex items-center gap-1 disabled:opacity-50" style={button(false)} data-testid="cfd-view-save">
          <Save size={13} aria-hidden="true" /> {t("cad.cfd.view.save")}
        </button>
        <button type="button" disabled={!viewerApi} onClick={() => void exportPng()} className="flex items-center gap-1 disabled:opacity-50" style={button(false)} data-testid="cfd-export-png">
          <ImageIcon size={13} aria-hidden="true" /> PNG
        </button>
      </div>
      {conflict ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" style={button(false)} onClick={() => void open(conflict.id)}>{t("cad.cfd.view.reload")}</button>
          <button type="button" style={button(false)} onClick={() => void save(conflict.revision)}>{t("cad.cfd.view.overwrite")}</button>
        </div>
      ) : null}
      {status ? <Note tone={status.tone}>{status.text}</Note> : null}
      {saved.length ? (
        <ul className="flex flex-col gap-1" data-testid="cfd-views-list">
          {saved.map((v) => (
            <li key={v.view_id} className="flex items-center gap-2">
              <button type="button" onClick={() => void open(v.view_id)} style={mono(11.5, "var(--electric)")} className="text-left">
                {v.title || v.view_id}
              </button>
              <span style={mono(10.5, "var(--ink-dim)")}>r{v.revision} · {v.updated_at.slice(0, 16).replace("T", " ")}</span>
            </li>
          ))}
        </ul>
      ) : (
        <span style={hint}>{t("cad.cfd.view.noViews")}</span>
      )}
      {view.pendingAnalysis.length ? <Note tone="info">{t("cad.cfd.view.pendingAnalysis")}</Note> : null}
    </Block>
  );
}

export function CfdResultsInspector({ runId, report: originalReport, surface, view, fluent, onCompareFluent, viewerApi, surfaceError }: CfdResultsInspectorProps) {
  const t = useT();
  const [tab, setTab] = useState<InspectorTab>("field");
  const [collapsed, setCollapsed] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const [projection, setProjection] = useState<{ source: NativeReport | null; run: string | null; report: NativeReport | null; reference: ReferenceSpec; error: string | null; busy: boolean }>({ source: null, run: null, report: null, reference: { area: null, length: null }, error: null, busy: false });
  const latest = useRef({ runId, originalReport, sequence: 0 });
  if (latest.current.runId !== runId || latest.current.originalReport !== originalReport) latest.current = { runId, originalReport, sequence: latest.current.sequence + 1 };
  if (projection.source !== originalReport || projection.run !== runId) setProjection({ source: originalReport, run: runId, report: null, reference: { area: originalReport?.reference.area ?? null, length: originalReport?.reference.length ?? null, moment_center: originalReport?.reference.moment_center, vertical: [0, 0, 1] }, error: null, busy: false });
  const report = projection.source === originalReport && projection.run === runId ? projection.report ?? originalReport : originalReport;
  const reproject = async () => {
    if (!runId) return;
    const sequence = ++latest.current.sequence;
    setProjection((p) => ({ ...p, busy: true, error: null }));
    try {
      const derived = await reprojectReport(runId, projection.reference);
      if (sequence === latest.current.sequence) setProjection((p) => ({ ...p, report: derived, busy: false }));
    } catch (e) {
      if (sequence === latest.current.sequence) setProjection((p) => ({ ...p, error: String(e), busy: false }));
    }
  };
  if (!report) return surfaceError ? <Note tone="error">{surfaceError}</Note> : <Note tone="info">{t("cad.cfd.results.none")}</Note>;
  const rows = coefficientRows(report, fluent);
  const split = dragSplit(report);
  const quality = solutionQuality(report);
  const verdictColor = quality.verdict === "good" ? "#5CC8E8" : quality.verdict === "check" ? "#F59E0B" : "#EF4444";
  const download = async (format: "vtu" | "csv") => {
    if (!runId) return;
    const sequence = latest.current.sequence;
    const ok = await downloadNative(runId, format);
    if (sequence === latest.current.sequence) setDownloadError(!ok);
  };
  const downloadReport = async () => {
    if (!report.derived) {
      if (runId) {
        const sequence = latest.current.sequence;
        const ok = await downloadNative(runId, "report");
        if (sequence === latest.current.sequence) setDownloadError(!ok);
      }
      return;
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = `${runId}-derived-report.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const surfaceFields = colorFields(view.catalog, "boundary_face");
  const volumeFields = colorFields(view.catalog, "cell");
  const presets: CameraPreset[] = ["+x", "-x", "+y", "-y", "+z", "-z", "iso"];
  const dataset = view.catalog?.dataset;

  return (
    <div className="flex flex-col gap-3" data-testid="cfd-results-inspector">
      <div className="sticky top-0 z-10 flex flex-col gap-2 rounded-md p-2" style={{ background: "var(--surface-1, #10151C)", border: "1px solid rgba(255,255,255,0.08)" }} data-testid="cfd-dataset-header">
        <div className="flex flex-wrap items-center gap-2">
          <span style={mono(11.5)} data-testid="cfd-dataset">
            {runId} · {t(`cad.cfd.view.dataset_${dataset?.kind ?? "final"}`)}
            {dataset?.kind === "partial" && dataset.iteration !== null ? ` · it ${dataset.iteration}` : ""}
            {surface?.index.sha256 ? ` · ${surface.index.sha256.slice(0, 8)}` : ""}
          </span>
          <span data-testid="cfd-quality" data-verdict={quality.verdict} style={{ ...mono(11.5, verdictColor), border: `1px solid ${verdictColor}`, borderRadius: 4, padding: "0 6px" }}>
            {t(`cad.cfd.results.verdict_${quality.verdict}`)}
          </span>
          <button type="button" className="ml-auto lg:hidden" aria-expanded={!collapsed} onClick={() => setCollapsed((c) => !c)} style={mono(11, "var(--ink-muted)")} data-testid="cfd-inspector-toggle">
            {collapsed ? <ChevronRight size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
            <span className="sr-only">{t("cad.cfd.view.toggleInspector")}</span>
          </button>
        </div>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label={t("cad.cfd.view.inspector")}>
          {TABS.map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setCollapsed(false); }} style={{ ...mono(11.5, tab === k ? "var(--electric)" : "var(--ink-muted)"), borderBottom: tab === k ? "2px solid var(--electric)" : "2px solid transparent", padding: "2px 6px" }} data-testid={`cfd-tab-${k}`}>
              {t(`cad.cfd.view.tab_${k}`)}
            </button>
          ))}
        </div>
      </div>
      {surfaceError ? <Note tone="error" testId="cfd-surface-error">{surfaceError}</Note> : null}

      {collapsed ? null : tab === "layers" ? (
        <>
          <Block title={t("cad.cfd.results.layers")}>
            {LAYER_IDS.map((k) => {
              const needsData = (k === "slice" && !view.slice) || (k === "streamlines" && !view.lines);
              return (
                <div key={k} className="flex flex-wrap items-center gap-2" data-testid={`cfd-layer-${k}`}>
                  <label className="flex min-w-[130px] items-center gap-2" style={mono(12)}>
                    <input type="checkbox" checked={view.layers[k].visible} disabled={needsData} onChange={() => view.toggleLayer(k)} />
                    {t(`cad.cfd.view.layer_${k}`)}
                  </label>
                  <input type="range" min={0} max={1} step={0.05} value={view.layers[k].opacity} aria-label={t("cad.cfd.view.opacity", { layer: t(`cad.cfd.view.layer_${k}`) })} onChange={(e) => view.setLayer(k, { opacity: Number(e.target.value) })} style={{ accentColor: "var(--electric)", flex: 1, minWidth: 80 }} />
                  <span style={mono(11, "var(--ink-muted)")}>{view.layers[k].opacity.toFixed(2)}</span>
                </div>
              );
            })}
            <span style={hint}>{t("cad.cfd.view.contextHint")}</span>
          </Block>
          {surface ? (
            <Block title={t("cad.cfd.results.zones")}>
              <ul className="flex flex-col gap-1">
                {surface.index.zones.map((z) => (
                  <li key={z.index} className="flex flex-wrap items-center gap-2" style={mono(11, "var(--ink-muted)")}>
                    <label className="flex flex-1 items-center gap-1">
                      <input type="checkbox" checked={view.visibleZones.has(z.index)} onChange={() => view.toggleZone(z.index)} />
                      {z.name} <span style={{ color: "var(--ink-dim)" }}>({z.kind})</span>
                    </label>
                    <Pill on={view.isolatedZone === z.index} onClick={() => view.isolateZone(view.isolatedZone === z.index ? null : z.index)}>{t("cad.cfd.view.isolate")}</Pill>
                    <Pill on={view.selectedZone === z.index} onClick={() => view.selectZone(view.selectedZone === z.index ? null : z.index)}>{t("cad.cfd.view.select")}</Pill>
                  </li>
                ))}
              </ul>
              <span style={hint}>{t("cad.cfd.view.selectionHint")}</span>
            </Block>
          ) : null}
          <Block title={t("cad.cfd.view.camera")}>
            <div className="flex flex-wrap gap-1">
              {(["perspective", "orthographic"] as const).map((p) => (
                <Pill key={p} on={(view.camera?.projection ?? "perspective") === p} onClick={() => view.commandCamera({ kind: "projection", projection: p })}>{t(`cad.cfd.view.projection_${p}`)}</Pill>
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              {presets.map((p) => (
                <Pill key={p} on={false} onClick={() => view.commandCamera({ kind: "preset", preset: p })}>{p === "iso" ? t("cad.cfd.view.iso") : p.toUpperCase()}</Pill>
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              {(["body", "selection", "domain"] as const).map((f) => (
                <Pill key={f} on={false} onClick={() => view.commandCamera({ kind: "frame", target: f })}>{t(`cad.cfd.view.frame_${f}`)}</Pill>
              ))}
            </div>
            <span style={hint}>{t("cad.cfd.view.cameraHint")}</span>
          </Block>
          <ViewsBlock runId={runId} view={view} viewerApi={viewerApi} t={t} />
        </>
      ) : tab === "field" ? (
        <>
          <Block title={t("cad.cfd.results.field")}>
            <FieldPicker title={t("cad.cfd.view.surfaceField")} fields={surfaceFields} choice={view.surfaceChoice} onChange={view.setSurfaceChoice} t={t} />
            <FieldPicker title={t("cad.cfd.view.volumeField")} fields={volumeFields} choice={view.volumeChoice} onChange={view.setVolumeChoice} t={t} />
            {!view.catalog || view.catalog.physics === "" ? <span style={hint}>{t("cad.cfd.view.fallbackCatalog")}</span> : null}
          </Block>
          <Block title={t("cad.cfd.view.scales")}>
            {view.bars.length ? (
              view.bars.map((b) => (
                <CfdScaleEditor key={b.key} bar={b} title={fieldLabel(t, b.field)} onChange={(patch) => view.setScale(b.key, patch)} onLock={() => view.lockScale(b.key)} unlinked={view.unlinked} onUnlink={view.setUnlinked} />
              ))
            ) : (
              <span style={hint}>{t("cad.cfd.view.noScales")}</span>
            )}
          </Block>
          <Block title={t("cad.cfd.view.legend")}>
            <div className="flex flex-wrap items-center gap-2" style={mono(11, "var(--ink-muted)")}>
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={view.legend.show} onChange={(e) => view.setLegend({ show: e.target.checked })} />
                {t("cad.cfd.view.showLegend")}
              </label>
              <input value={view.legend.title ?? ""} onChange={(e) => view.setLegend({ title: e.target.value || null })} placeholder={t("cad.cfd.view.legendTitle")} aria-label={t("cad.cfd.view.legendTitle")} maxLength={80} style={{ ...small, width: 140 }} />
              <label className="flex items-center gap-1">
                {t("cad.cfd.view.ticks")}
                <input type="number" min={2} max={11} value={view.legend.ticks} onChange={(e) => view.setLegend({ ticks: Math.max(2, Math.min(11, Math.round(Number(e.target.value) || 5))) })} style={{ ...small, width: 60 }} />
              </label>
            </div>
          </Block>
        </>
      ) : tab === "analysis" ? (
        <>
          <Block title={t("cad.cfd.view.volumeAnalysis")}>
            <span style={hint}>{t("cad.cfd.view.volumeOf", { field: fieldLabel(t, view.volumeField) })}</span>
            <div className="flex flex-col gap-2" style={{ opacity: view.volumeReady ? 1 : 0.55 }}>
              <span style={mono(12)}>{t("cad.cfd.results.layer_slice")}</span>
              <div className="flex flex-wrap items-center gap-2 pl-5">
                {(["x", "y", "z"] as const).map((a) => (
                  <Pill key={a} on={view.axis === a} disabled={!view.volumeReady} onClick={() => view.setAxis(a)}>
                    {t("cad.cfd.results.normal", { axis: a })}
                  </Pill>
                ))}
                <input type="range" min={0} max={1} step={0.01} value={view.position} disabled={!view.volumeReady} aria-label={t("cad.cfd.results.position")} onChange={(e) => view.setPosition(Number(e.target.value))} style={{ accentColor: "var(--electric)", flex: 1, minWidth: 100 }} />
                <span style={mono(11, "var(--ink-muted)")}>{pct(view.position, 0)}</span>
                <button type="button" disabled={!view.volumeReady || view.busy !== null} onClick={view.computeSlice} className="flex items-center gap-1 disabled:opacity-50" style={{ ...button(false), padding: "4px 10px" }}>
                  {view.busy === "slice" ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
                  {t("cad.cfd.results.compute")}
                </button>
              </div>
              {view.slice ? <span style={{ ...hint, paddingLeft: 20 }}>{t("cad.cfd.results.sliceInfo", { cells: view.slice.cells_cut.toLocaleString() })}{view.slice.nonfinite ? ` · ${t("cad.cfd.view.undefinedCount", { n: view.slice.nonfinite })}` : ""}</span> : null}
              <span style={mono(12)}>{t("cad.cfd.results.layer_streamlines")}</span>
              <div className="flex flex-wrap items-center gap-2 pl-5">
                <label className="flex items-center gap-1" style={mono(11, "var(--ink-muted)")}>
                  {t("cad.cfd.results.seeds")}
                  <input type="number" min={1} max={400} value={view.seeds} disabled={!view.volumeReady} onChange={(e) => view.setSeeds(Math.max(1, Math.min(400, Math.round(Number(e.target.value) || 1))))} style={{ ...small, width: 70 }} />
                </label>
                <button type="button" disabled={!view.volumeReady || view.busy !== null} onClick={view.computeLines} className="flex items-center gap-1 disabled:opacity-50" style={{ ...button(false), padding: "4px 10px" }}>
                  {view.busy === "streamlines" ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
                  {t("cad.cfd.results.compute")}
                </button>
              </div>
              {view.lines ? <span style={{ ...hint, paddingLeft: 20 }}>{t("cad.cfd.results.linesInfo", { lines: view.lines.lines.length, seeds: view.lines.seeds })}</span> : null}
              {!view.volumeReady ? <span style={{ ...hint, paddingLeft: 20 }}>{t("cad.cfd.view.noVolumeOps")}</span> : null}
            </div>
            {view.error ? <Note tone="error">{view.error}</Note> : null}
          </Block>

          <Block title={t("cad.cfd.results.coefficients")}>
            {originalReport?.historical ? <Note tone="warn">{t("cad.cfd.reference.historical", { axis: JSON.stringify(originalReport.historical.cl_projection) })}</Note> : null}
            {report.derived ? <Note tone="info">{t("cad.cfd.reference.derived")} · {report.derived.source_report_sha256}</Note> : null}
            <span style={hint}>D {JSON.stringify(report.reference.directions?.drag)} · L {JSON.stringify(report.reference.directions?.lift)} · Y {JSON.stringify(report.reference.directions?.side)}</span>
            <table className="w-full" style={{ borderCollapse: "collapse" }} data-testid="cfd-coefficients">
              <thead>
                <tr>
                  <th scope="col" className="text-left" style={mono(10.5, "var(--ink-dim)")} />
                  <th scope="col" className="text-right" style={mono(10.5, "var(--ink-dim)")}>Quasar</th>
                  {fluent ? (
                    <>
                      <th scope="col" className="text-right" style={mono(10.5, "var(--ink-dim)")}>Fluent</th>
                      <th scope="col" className="text-right" style={mono(10.5, "var(--ink-dim)")}>Δ</th>
                    </>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                    <th scope="row" className="py-1 text-left" style={mono(12, "var(--ink-muted)")}>
                      {r.key === "cm" && typeof report.forces.c_pitch !== "number" ? t("cad.cfd.reference.historicalMoment") : t(`cad.cfd.results.coef_${r.key}`)}
                    </th>
                    <td className="py-1 text-right" style={mono(12)}>{fmt(r.quasar)}</td>
                    {fluent ? (
                      <>
                        <td className="py-1 text-right" style={mono(12)}>{fmt(r.fluent)}</td>
                        <td className="py-1 text-right" style={mono(12, "var(--ink-muted)")}>{r.delta === null ? "—" : `${r.delta >= 0 ? "+" : ""}${pct(r.delta, 1)}`}</td>
                      </>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
            <span style={hint}>{t("cad.cfd.results.reference", { area: fmt(report.reference.area, 4), length: fmt(report.reference.length, 4), q: fmt(report.freestream.dynamic_pressure, 4) })}</span>
            <span style={hint}>{t("cad.cfd.reference.source", { source: report.reference.provenance?.area?.source ?? "historical" })}</span>
            <span style={hint}>{t("cad.cfd.reference.comparison")}</span>
            {!fluent ? <span style={hint}>{t("cad.cfd.results.noFluent")}</span> : null}
          </Block>

          <Block title={t("cad.cfd.results.dragSplit")}>
            <span style={hint}>{t("cad.cfd.reference.signed")}</span>
            <span style={mono(12)}>Cd,p {fmt(report.forces.cd_pressure)} + Cd,ν {fmt(report.forces.cd_viscous)} = {fmt(report.forces.cd)}</span>
            {split ? (
              <>
                <div className="flex justify-between" data-testid="cfd-drag-split">
                  <span style={mono(11.5)}>{t("cad.cfd.results.pressureDrag")} {pct(split.pressure, 1)}</span>
                  <span style={mono(11.5)}>{t("cad.cfd.results.frictionDrag")} {pct(split.friction, 1)}</span>
                </div>
                {report.physics === "euler" ? <span style={hint}>{t("cad.cfd.results.eulerNoFriction")}</span> : null}
              </>
            ) : (
              <span style={hint}>{t("cad.cfd.results.noDrag")}</span>
            )}
          </Block>

          <Block title={t("cad.cfd.reference.loads")}>
            {(["force", "moment"] as const).map((key) => <div key={key} style={mono(12)}>{key === "force" ? "Fx, Fy, Fz [N]" : "Mx, My, Mz [N·m]"}: {JSON.stringify(report.forces[key])}</div>)}
            <span style={mono(12)}>CY {fmt(report.forces.cy as number)} · Croll {fmt(report.forces.c_roll as number)} · Cpitch {fmt(report.forces.c_pitch as number)} · Cyaw {fmt(report.forces.c_yaw as number)}</span>
          </Block>
          <Block title={t("cad.cfd.reference.derived")}>
            <CfdReferenceEditor value={projection.reference} zones={report.reference.zones} onChange={(reference) => { latest.current.sequence += 1; setProjection((p) => ({ ...p, reference, busy: false, error: null })); }} />
            <button type="button" style={button(false)} disabled={projection.busy || !runId} onClick={() => void reproject()}>{t("cad.cfd.reference.reproject")}</button>
            <button type="button" style={button(false)} onClick={() => { latest.current.sequence += 1; setProjection((p) => ({ ...p, report: null, busy: false, error: null })); }}>{t("cad.cfd.reference.original")}</button>
            {projection.error ? <Note tone="error">{projection.error}</Note> : null}
          </Block>

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void downloadReport()} style={button(false)}><Download size={13} aria-hidden="true" /> report.json</button>
            <button type="button" onClick={() => download("vtu")} className="flex items-center gap-1" style={button(false)}>
              <Download size={13} aria-hidden="true" />
              .vtu
            </button>
            <button type="button" onClick={() => download("csv")} className="flex items-center gap-1" style={button(false)}>
              <Download size={13} aria-hidden="true" />
              {t("cad.cfd.results.surfaceCsv")}
            </button>
            {onCompareFluent ? (
              <button type="button" onClick={onCompareFluent} className="flex items-center gap-1" style={button(false)}>
                <GitCompare size={13} aria-hidden="true" />
                {t("cad.cfd.results.compareFluent")}
              </button>
            ) : null}
          </div>
          {downloadError ? <Note tone="error">{t("cad.cfd.results.downloadFailed")}</Note> : null}
        </>
      ) : (
        <Block title={t("cad.cfd.results.quality")}>
          <dl style={mono(11)} data-testid="cfd-assessment">
            <dt>{t("cad.cfd.reference.termination_reason")}</dt><dd>{report.convergence.status}</dd>
            {report.assessment ? <>
              {(["residual_convergence", "force_stationarity", "conservation", "physical_admissibility", "mesh_quality"] as const).map((key) => <div key={key}><dt>{t(`cad.cfd.reference.${key}`)}</dt><dd>{report.assessment![key].status}</dd></div>)}
              <dt>{t("cad.cfd.reference.policy")}</dt><dd>{report.assessment.policy.version} · {report.assessment.policy.required.join(", ")} · Δṁ ≤ {report.assessment.policy.mass_tolerance}</dd>
            </> : <dd>{t("cad.cfd.reference.historical", { axis: JSON.stringify(report.reference.directions?.lift) })}</dd>}
          </dl>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
            <dt style={mono(11, "var(--ink-dim)")}>{t("cad.cfd.results.residualDrop")}</dt>
            <dd style={mono(11.5)}>
              {report.convergence.drop_orders ? t("cad.cfd.run.ordersValue", { n: fmt(Math.min(...Object.values(report.convergence.drop_orders)), 3) }) : "—"} / {fmt(report.convergence.criterion_orders, 3)}
            </dd>
            <dt style={mono(11, "var(--ink-dim)")}>{t("cad.cfd.results.iterations")}</dt>
            <dd style={mono(11.5)}>{report.convergence.iterations}</dd>
            <dt style={mono(11, "var(--ink-dim)")}>{t("cad.cfd.run.massBalance")}</dt>
            <dd style={mono(11.5)}>{pct(report.mass_imbalance, 3)}</dd>
            <dt style={mono(11, "var(--ink-dim)")}>{t("cad.cfd.results.meshVerdict")}</dt>
            <dd style={mono(11.5)}>{report.mesh.quality_verdict ?? "—"}</dd>
          </dl>
          {quality.reasons.map((r) => (
            <Note key={r} tone={r === "notConverged" || r === "massImbalance" || r === "meshFail" || r === "saYplus" ? "warn" : "info"}>
              {t(`cad.cfd.results.reason_${r}`)}
            </Note>
          ))}
          {report.turbulence ? (
            <Note tone={report.turbulence.yplus.max > 2 ? "warn" : "info"} testId="cfd-sa-yplus">
              {t("cad.cfd.results.saYplus", { max: fmt(report.turbulence.yplus.max, 3), mean: fmt(report.turbulence.yplus.mean, 3) })}
            </Note>
          ) : null}
        </Block>
      )}
    </div>
  );
}
