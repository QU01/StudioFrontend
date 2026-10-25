"use client";

// Pantalla 5 «Resultados» del caso CFD (plan CFD nativo, 6.3): inspector y estado de la vista.
//
// - `useCfdResultsView`: campo (Cp, presión, Mach o τ en pared), capas (superficie, corte y líneas de
//   corriente), zonas visibles, el corte y las líneas pedidas al backend, y el rango común de la barra
//   de color. Lo comparten el visor (`CfdResultsViewer`) y el inspector.
// - `CfdResultsInspector`: los controles anteriores, la tabla de coeficientes Quasar frente a Fluent
//   (la columna de Fluent sólo si existe su corrida sobre la misma malla), el reparto del arrastre, la
//   calidad de la solución y las descargas.

import { useCallback, useMemo, useRef, useState } from "react";
import { Download, GitCompare, Loader2 } from "lucide-react";
import {
  RESULT_FIELDS,
  coefficientRows,
  combinedRange,
  defaultVisibleZones,
  downloadNative,
  dragSplit,
  fieldRange,
  postSlice,
  postStreamlines,
  solutionQuality,
  reprojectReport,
  type NativeReport,
  type ResultField,
  type SliceResult,
  type StreamlinesResult,
  type SurfaceData,
  type ReferenceSpec,
} from "@/lib/cfdNative";
import { useT } from "@/lib/i18n";
import { Block, Note, Pill, button, fmt, hint, mono, pct, small } from "./cfdUi";
import { useCfdDataset } from "./useCfdDataset";
import { CfdReferenceEditor } from "./CfdReferenceEditor";

export type SliceAxis = "x" | "y" | "z";

export interface CfdResultsView {
  field: ResultField;
  setField: (f: ResultField) => void;
  layers: { surface: boolean; slice: boolean; streamlines: boolean };
  toggleLayer: (k: "surface" | "slice" | "streamlines") => void;
  visibleZones: Set<number>;
  toggleZone: (i: number) => void;
  axis: SliceAxis;
  setAxis: (a: SliceAxis) => void;
  position: number;
  setPosition: (p: number) => void;
  seeds: number;
  setSeeds: (n: number) => void;
  slice: SliceResult | null;
  lines: StreamlinesResult | null;
  busy: "slice" | "streamlines" | null;
  error: string | null;
  computeSlice: () => Promise<void>;
  computeLines: () => Promise<void>;
  range: [number, number] | null;
  surfaceField: string;
}

export function useCfdResultsView(runId: string | null, surface: SurfaceData | null): CfdResultsView {
  const [field, setFieldState] = useState<ResultField>("cp");
  const [layers, setLayers] = useState({ surface: true, slice: false, streamlines: false });
  const [zonesFor, setZonesFor] = useState<{ surface: SurfaceData | null; zones: Set<number> }>({ surface: null, zones: new Set() });
  const [axis, setAxis] = useState<SliceAxis>("z");
  const [position, setPosition] = useState(0.5);
  const [seeds, setSeeds] = useState(25);
  const [revision, setRevision] = useState({ surface, value: 0 });
  if (revision.surface !== surface) setRevision({ surface, value: revision.value + 1 });

  // Zonas visibles por defecto (las paredes) cada vez que llega otra superficie: ajuste en render.
  if (surface && zonesFor.surface !== surface) setZonesFor({ surface, zones: defaultVisibleZones(surface.index) });
  const visibleZones = zonesFor.zones;
  const spec = RESULT_FIELDS.find((f) => f.id === field)!;
  const key = JSON.stringify([runId, "surface", revision.value, field, axis, position, seeds, [...visibleZones].sort()]);
  const { state: dataset, request, invalidate } = useCfdDataset(key);
  const slice = dataset.slice.data as SliceResult | null;
  const lines = dataset.streamlines.data as StreamlinesResult | null;
  const busy = dataset.slice.busy ? "slice" : dataset.streamlines.busy ? "streamlines" : null;
  const error = dataset.slice.error ?? dataset.streamlines.error;

  const setField = (f: ResultField) => {
    setFieldState(f);
    // Los cortes y las líneas son de otro campo: se piden de nuevo.
    if (!RESULT_FIELDS.find((x) => x.id === f)?.volume) setLayers((l) => ({ ...l, slice: false, streamlines: false }));
  };

  const computeSlice = useCallback(async () => {
    if (!runId || !spec.volume) return;
    const ok = await request("slice", (signal) => postSlice(runId, { axis, position, field: spec.volume! }, signal));
    if (ok) setLayers((l) => ({ ...l, slice: true }));
  }, [runId, spec.volume, axis, position, request]);

  const computeLines = useCallback(async () => {
    if (!runId || !spec.volume) return;
    const ok = await request("streamlines", (signal) => postStreamlines(runId, { count: seeds, field: spec.volume! }, signal));
    if (ok) setLayers((l) => ({ ...l, streamlines: true }));
  }, [runId, spec.volume, seeds, request]);

  const range = useMemo(
    () =>
      combinedRange([
        layers.surface && surface ? fieldRange(surface, spec.surface, visibleZones) : null,
        layers.slice && slice && slice.min !== null && slice.max !== null ? [slice.min, slice.max] : null,
        layers.streamlines && lines && lines.min !== null && lines.max !== null ? [lines.min, lines.max] : null,
      ]),
    [layers, surface, spec.surface, visibleZones, slice, lines],
  );

  return {
    field,
    setField,
    layers,
    toggleLayer: (k) => { if (k !== "surface") invalidate(k); setLayers((l) => ({ ...l, [k]: !l[k] })); },
    visibleZones,
    toggleZone: (i) =>
      setZonesFor((z) => {
        const next = new Set(z.zones);
        if (next.has(i)) next.delete(i);
        else next.add(i);
        return { ...z, zones: next };
      }),
    axis,
    setAxis,
    position,
    setPosition,
    seeds,
    setSeeds,
    slice,
    lines,
    busy,
    error,
    computeSlice,
    computeLines,
    range,
    surfaceField: spec.surface,
  };
}

export interface CfdResultsInspectorProps {
  runId: string | null;
  report: NativeReport | null;
  surface: SurfaceData | null;
  view: CfdResultsView;
  /** Coeficientes de una corrida de Fluent sobre la misma malla, si existe. */
  fluent: { cd?: number | null; cl?: number | null; cm?: number | null } | null;
  onCompareFluent?: () => void;
}

export function CfdResultsInspector({ runId, report: originalReport, surface, view, fluent, onCompareFluent }: CfdResultsInspectorProps) {
  const t = useT();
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
  const spec = RESULT_FIELDS.find((f) => f.id === view.field)!;
  if (!report) return <Note tone="info">{t("cad.cfd.results.none")}</Note>;
  const rows = coefficientRows(report, fluent);
  const split = dragSplit(report);
  const quality = solutionQuality(report);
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
  return (
    <div className="flex flex-col gap-3" data-testid="cfd-results-inspector">
      <Block title={t("cad.cfd.results.field")}>
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t("cad.cfd.results.field")}>
          {RESULT_FIELDS.map((f) => (
            <Pill key={f.id} on={view.field === f.id} onClick={() => view.setField(f.id)}>
              {t(`cad.cfd.results.field_${f.id}`)}
            </Pill>
          ))}
        </div>
        <span style={hint}>{t(`cad.cfd.results.field_${view.field}_help`)}</span>
      </Block>

      <Block title={t("cad.cfd.results.layers")}>
        <label className="flex items-center gap-2" style={mono(12)}>
          <input type="checkbox" checked={view.layers.surface} onChange={() => view.toggleLayer("surface")} />
          {t("cad.cfd.results.layer_surface")}
        </label>
        {surface ? (
          <fieldset className="flex flex-wrap gap-x-3 gap-y-1 pl-5">
            <legend className="sr-only">{t("cad.cfd.results.zones")}</legend>
            {surface.index.zones.map((z) => (
              <label key={z.index} className="flex items-center gap-1" style={mono(11, "var(--ink-muted)")}>
                <input type="checkbox" checked={view.visibleZones.has(z.index)} onChange={() => view.toggleZone(z.index)} />
                {z.name} <span style={{ color: "var(--ink-dim)" }}>({z.kind})</span>
              </label>
            ))}
          </fieldset>
        ) : null}

        <div className="flex flex-col gap-2" style={{ opacity: spec.volume ? 1 : 0.55 }}>
          <label className="flex items-center gap-2" style={mono(12)}>
            <input type="checkbox" checked={view.layers.slice} disabled={!view.slice} onChange={() => view.toggleLayer("slice")} />
            {t("cad.cfd.results.layer_slice")}
          </label>
          <div className="flex flex-wrap items-center gap-2 pl-5">
            {(["x", "y", "z"] as const).map((a) => (
              <Pill key={a} on={view.axis === a} disabled={!spec.volume} onClick={() => view.setAxis(a)}>
                {t("cad.cfd.results.normal", { axis: a })}
              </Pill>
            ))}
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={view.position}
              disabled={!spec.volume}
              aria-label={t("cad.cfd.results.position")}
              onChange={(e) => view.setPosition(Number(e.target.value))}
              style={{ accentColor: "var(--electric)", flex: 1, minWidth: 100 }}
            />
            <span style={mono(11, "var(--ink-muted)")}>{pct(view.position, 0)}</span>
            <button type="button" disabled={!spec.volume || view.busy !== null} onClick={view.computeSlice} className="flex items-center gap-1 disabled:opacity-50" style={{ ...button(false), padding: "4px 10px" }}>
              {view.busy === "slice" ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
              {t("cad.cfd.results.compute")}
            </button>
          </div>
          {view.slice ? <span style={{ ...hint, paddingLeft: 20 }}>{t("cad.cfd.results.sliceInfo", { cells: view.slice.cells_cut.toLocaleString() })}</span> : null}

          <label className="flex items-center gap-2" style={mono(12)}>
            <input type="checkbox" checked={view.layers.streamlines} disabled={!view.lines} onChange={() => view.toggleLayer("streamlines")} />
            {t("cad.cfd.results.layer_streamlines")}
          </label>
          <div className="flex flex-wrap items-center gap-2 pl-5">
            <label className="flex items-center gap-1" style={mono(11, "var(--ink-muted)")}>
              {t("cad.cfd.results.seeds")}
              <input type="number" min={1} max={400} value={view.seeds} disabled={!spec.volume} onChange={(e) => view.setSeeds(Math.max(1, Math.min(400, Math.round(Number(e.target.value) || 1))))} style={{ ...small, width: 70 }} />
            </label>
            <button type="button" disabled={!spec.volume || view.busy !== null} onClick={view.computeLines} className="flex items-center gap-1 disabled:opacity-50" style={{ ...button(false), padding: "4px 10px" }}>
              {view.busy === "streamlines" ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
              {t("cad.cfd.results.compute")}
            </button>
          </div>
          {view.lines ? <span style={{ ...hint, paddingLeft: 20 }}>{t("cad.cfd.results.linesInfo", { lines: view.lines.lines.length, seeds: view.lines.seeds })}</span> : null}
          {!spec.volume ? <span style={{ ...hint, paddingLeft: 20 }}>{t("cad.cfd.results.noVolumeField")}</span> : null}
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
              <th scope="col" className="text-right" style={mono(10.5, "var(--ink-dim)")}>
                Quasar
              </th>
              {fluent ? (
                <>
                  <th scope="col" className="text-right" style={mono(10.5, "var(--ink-dim)")}>
                    Fluent
                  </th>
                  <th scope="col" className="text-right" style={mono(10.5, "var(--ink-dim)")}>
                    Δ
                  </th>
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
                <td className="py-1 text-right" style={mono(12)}>
                  {fmt(r.quasar)}
                </td>
                {fluent ? (
                  <>
                    <td className="py-1 text-right" style={mono(12)}>
                      {fmt(r.fluent)}
                    </td>
                    <td className="py-1 text-right" style={mono(12, "var(--ink-muted)")}>
                      {r.delta === null ? "—" : `${r.delta >= 0 ? "+" : ""}${pct(r.delta, 1)}`}
                    </td>
                  </>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
        <span style={hint}>
          {t("cad.cfd.results.reference", { area: fmt(report.reference.area, 4), length: fmt(report.reference.length, 4), q: fmt(report.freestream.dynamic_pressure, 4) })}
        </span>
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
              <span style={mono(11.5)}>
                {t("cad.cfd.results.pressureDrag")} {pct(split.pressure, 1)}
              </span>
              <span style={mono(11.5)}>
                {t("cad.cfd.results.frictionDrag")} {pct(split.friction, 1)}
              </span>
            </div>
            {report.physics === "euler" ? <span style={hint}>{t("cad.cfd.results.eulerNoFriction")}</span> : null}
          </>
        ) : (
          <span style={hint}>{t("cad.cfd.results.noDrag")}</span>
        )}
      </Block>

      <Block title={t("cad.cfd.results.quality")}>
        <dl style={mono(11)} data-testid="cfd-assessment">
          <dt>{t("cad.cfd.reference.termination_reason")}</dt><dd>{report.convergence.status}</dd>
          {report.assessment ? <>
            {(["residual_convergence", "force_stationarity", "conservation", "physical_admissibility", "mesh_quality"] as const).map((key) => <div key={key}><dt>{t(`cad.cfd.reference.${key}`)}</dt><dd>{report.assessment![key].status}</dd></div>)}
            <dt>{t("cad.cfd.reference.policy")}</dt><dd>{report.assessment.policy.version} · {report.assessment.policy.required.join(", ")} · Δṁ ≤ {report.assessment.policy.mass_tolerance}</dd>
          </> : <dd>{t("cad.cfd.reference.historical", { axis: JSON.stringify(report.reference.directions?.lift) })}</dd>}
        </dl>
        <span data-testid="cfd-quality" data-verdict={quality.verdict} style={mono(13, quality.verdict === "good" ? "#5CC8E8" : quality.verdict === "check" ? "#F59E0B" : "#EF4444")}>
          {t(`cad.cfd.results.verdict_${quality.verdict}`)}
        </span>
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
    </div>
  );
}
