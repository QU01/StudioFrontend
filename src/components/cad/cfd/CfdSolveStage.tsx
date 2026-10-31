"use client";

// CfdSolveStage — las pantallas 3–5 del caso CFD (contornos y física, ejecución, resultados) reunidas
// para que `MeshStudio` las monte con un hook y dos componentes (plan CFD nativo, fase 6):
//
// - `useCfdSolveStage`: corrida del solver nativo (`useCfdRun`), zona elegida, vista de resultados y
//   el resumen de los pasos 4–6 para `CfdCaseSteps`.
// - `CfdSolveInspector`: el inspector de la pantalla abierta.
// - `CfdSolveViewer`: la columna del visor (zonas coloreadas y tabla; monitor en vivo; resultados).
//
// El selector de motor decide el contrato (6.4): con Quasar se envía `cfd-native/1.0` desde aquí; con
// Fluent la pantalla 3 enseña lo que aplicará y la ejecución va por su propio panel (`fluentSlot`).

import { useMemo, useRef, useState, type ReactNode } from "react";
import { MeshPreview } from "../mesh/MeshPreview";
import type { MeshPreview as MeshPreviewData } from "@/lib/meshing";
import type { CfdEngine } from "@/lib/cfdDomain";
import { caseWarnings, defaultVisibleZones, formIssues, freestream, isLive, runPhase } from "@/lib/cfdNative";
import { displayConversion, fallbackCatalog, fieldById, prettyUnit, surfaceValues } from "@/lib/cfdFields";
import { defaultScale, resolveScale, scaleKey } from "@/lib/cfdScale";
import { useT } from "@/lib/i18n";
import type { CaseStepsInput, CfdStepId } from "./CfdCaseSteps";
import { CfdPhysicsInspector, CfdZoneTable, effectiveCondition } from "./CfdPhysicsInspector";
import { CfdResultsInspector, fieldLabel, useCfdResultsView, type CfdResultsView } from "./CfdResultsInspector";
import { CfdSnapshotStrip, useCfdSnapshots } from "./CfdSnapshots";
import { CfdAdjointPanel, type AdjointMap } from "./CfdAdjointPanel";
import { CfdResultsViewer, type ViewerApi, type CfdResultsViewerProps } from "./CfdResultsViewer";
import { CfdQuantitativePanel, EMPTY_QUANTITATIVE, type QuantitativeState } from "./CfdQuantitativePanel";
import { CfdCompareViewer } from "./CfdCompareViewer";
import { CfdReviewPanel } from "./CfdReviewPanel";
import type { GlyphData } from "@/lib/cfdAnalysis";
import { CfdRunMonitor, CfdRunSide } from "./CfdRunPanel";
import { useCfdRun, type UseCfdRun } from "./useCfdRun";
import { Block, Note, conditionColor, fmt, hint, mono } from "./cfdUi";

export type SolveStep = Extract<CfdStepId, "physics" | "run" | "results">;
export const isSolveStep = (s: CfdStepId): s is SolveStep => s === "physics" || s === "run" || s === "results";

export interface CfdSolveStageInput {
  active: boolean;
  /** Corrida CFD del mallador terminada con salida fluent, o null. */
  meshRunId: string | null;
  engine: CfdEngine;
  bodyLength: number | null;
  verdict: string | null;
  /** Elementos por tipo del informe de malla (para avisar del 2.º orden en tetraedros). */
  elementsByType?: Record<string, number> | null;
  /** Dirección del flujo de la malla (eje o vector); el solver la toma por defecto si falta. */
  direction?: string | number[] | null;
}

export interface CfdSolveStage {
  input: CfdSolveStageInput;
  native: UseCfdRun;
  view: CfdResultsView;
  /** Visor de resultados montado (exportación PNG desde el inspector). */
  viewerApi: { current: ViewerApi | null };
  selectedZone: string | null;
  setSelectedZone: (z: string | null) => void;
  showPartial: boolean;
  setShowPartial: (v: boolean) => void;
  tetMesh: boolean;
  steps: NonNullable<CaseStepsInput["solve"]>;
  quantitative: QuantitativeState;
  setQuantitative: (patch: Partial<QuantitativeState>) => void;
  reviewing: boolean;
  setReviewing: (value: boolean) => void;
}

/** La malla es sobre todo de tetraedros (claves «tet…» del recuento por tipo). */
export function mostlyTets(byType: Record<string, number> | null | undefined): boolean {
  if (!byType) return false;
  let tets = 0;
  let total = 0;
  for (const [k, n] of Object.entries(byType)) {
    total += n;
    if (/tet/i.test(k)) tets += n;
  }
  return total > 0 && tets / total > 0.5;
}

export function useCfdSolveStage(input: CfdSolveStageInput): CfdSolveStage {
  const t = useT();
  const native = useCfdRun(input.active, input.meshRunId);
  const view = useCfdResultsView(native.run?.run_id ?? null, native.surface, native.catalog, native.report?.reference.length ?? null);
  const viewerApi = useRef<ViewerApi | null>(null);
  const quantitativeKey = `${native.run?.run_id ?? ""}:${native.surface?.index.sha256 ?? ""}`;
  const [quantitativeFor, setQuantitativeFor] = useState({ key: quantitativeKey, value: EMPTY_QUANTITATIVE });
  const quantitative = quantitativeFor.key === quantitativeKey ? quantitativeFor.value : EMPTY_QUANTITATIVE;
  const setQuantitative = (patch: Partial<QuantitativeState>) => setQuantitativeFor(prev => ({ key: quantitativeKey,
    value: { ...(prev.key === quantitativeKey ? prev.value : EMPTY_QUANTITATIVE), ...patch } }));
  const [reviewing, setReviewing] = useState(false);
  const [selectedZone, setSelectedZone] = useState<string | null>(null);
  const [showPartial, setShowPartial] = useState(false);
  const tetMesh = mostlyTets(input.elementsByType);
  const zones = useMemo(() => native.mesh?.zones ?? [], [native.mesh]);
  const fs = freestream(native.form, input.bodyLength);
  const warnings = caseWarnings(native.form, fs, { engine: input.engine, verdict: input.verdict, tetMesh });
  const issues = formIssues(native.form, zones, input.engine, native.mesh?.cell_zones ?? []);
  const live = native.run?.live ?? native.history[native.history.length - 1];
  const steps = {
    summary: t("cad.cfd.physics.summary", {
      model: t(`cad.cfd.physics.model_${native.form.physics}`),
      mach: fmt(fs.mach, 3),
      re: fs.reynolds === null ? "—" : fmt(fs.reynolds, 3),
    }),
    issues: issues.length,
    warnings: warnings.filter((w) => w.tone === "warn").length,
    phase: input.engine === "quasar" ? runPhase(native.run) : null,
    iteration: live?.iteration ?? null,
    maxIterations: native.form.convergence.max_iterations,
    hasResults: input.engine === "quasar" && native.report !== null,
    cd: native.report?.forces.cd ?? null,
  };
  return { input, native, view, viewerApi, selectedZone, setSelectedZone, showPartial, setShowPartial, tetMesh, steps, quantitative, setQuantitative, reviewing, setReviewing };
}

export interface CfdSolveInspectorProps {
  stage: CfdSolveStage;
  step: SolveStep;
  onStep: (s: CfdStepId) => void;
  /** Panel de Fluent (`cfd-solve/1.0`) para el motor Fluent, si está disponible en esta compilación. */
  fluentSlot?: ReactNode;
  fluentCoefficients?: { cd?: number | null; cl?: number | null; cm?: number | null } | null;
  onCompareFluent?: () => void;
}

export function CfdSolveInspector({ stage, step, onStep, fluentSlot, fluentCoefficients, onCompareFluent }: CfdSolveInspectorProps) {
  const t = useT();
  const { native, input } = stage;
  if (!input.meshRunId) return <Note tone="info">{t("cad.cfd.steps.needMesh")}</Note>;
  if (native.meshError) return <Note tone="error">{t("cad.cfd.solve.meshError")}</Note>;
  if (!native.mesh) return <span style={hint}>{t("cad.cfd.solve.loading")}</span>;
  const fluent = input.engine === "fluent";
  if (step === "physics") {
    if (stage.reviewing && !fluent) return <CfdReviewPanel stage={stage} onLaunched={() => { stage.setReviewing(false); onStep("run"); }} />;
    return (
      <>
        <CfdPhysicsInspector
          engine={input.engine}
          zones={native.mesh.zones}
          meshDirection={native.mesh.flow_direction}
          cellZones={native.mesh.cell_zones ?? []}
          form={native.form}
          setForm={native.setForm}
          selectedZone={stage.selectedZone}
          bodyLength={input.bodyLength}
          verdict={input.verdict}
          tetMesh={stage.tetMesh}
          busy={native.starting || isLive(native.run)}
          error={native.error}
          onReview={() => {
            if (fluent) {
              onStep("run");
              return;
            }
            stage.setReviewing(true);
          }}
        />
        {fluent ? <Note tone="info">{t("cad.cfd.physics.fluentNote")}</Note> : null}
        {fluent ? fluentSlot : null}
      </>
    );
  }
  if (fluent) {
    return (
      <>
        <Note tone="info">{t("cad.cfd.solve.fluentHere")}</Note>
        {fluentSlot ?? <Note tone="warn">{t("cad.cfd.solve.fluentMissing")}</Note>}
      </>
    );
  }
  if (step === "run") {
    return (
      <>
        <CfdRunSide run={native.run} history={native.history} directions={native.report?.reference.directions} />
        {native.runs.length > 1 ? (
          <Block title={t("cad.cfd.run.runs")}>
            <ul className="flex flex-col gap-1">
              {native.runs.slice(0, 8).map((r) => (
                <li key={r.run_id}>
                  <button type="button" onClick={() => native.openRun(r.run_id)} className="w-full text-left" style={mono(11, r.run_id === native.run?.run_id ? "var(--electric)" : "var(--ink-muted)")}>
                    {r.run_id} · {r.status}
                    {r.summary?.cd !== null && r.summary?.cd !== undefined ? ` · Cd ${fmt(r.summary.cd, 4)}` : ""}
                  </button>
                </li>
              ))}
            </ul>
          </Block>
        ) : null}
      </>
    );
  }
  return (
    <>
    {stage.quantitative.viewError && <Note tone="warn">{stage.quantitative.viewError}</Note>}
    <CfdResultsInspector
      runId={native.run?.run_id ?? null}
      report={native.report}
      surface={native.surface}
      view={stage.view}
      fluent={fluentCoefficients ?? null}
      onCompareFluent={onCompareFluent}
      viewerApi={stage.viewerApi}
      surfaceError={stage.native.surfaceError}
      quantitative={native.run?.run_id ? <CfdQuantitativePanel key={`${native.run.run_id}:${native.surface?.index.sha256}`} runId={native.run.run_id} state={stage.quantitative} setState={stage.setQuantitative} view={stage.view} /> : null}
    />
    </>
  );
}

export interface CfdSolveViewerProps {
  stage: CfdSolveStage;
  step: SolveStep;
  active: boolean;
  /** Vista previa de la malla (grupos de caras por zona) para la pantalla 3. */
  preview: MeshPreviewData | null;
}

export function CfdSolveViewer({ stage, step, active, preview }: CfdSolveViewerProps) {
  const t = useT();
  const { native, input } = stage;
  const zones = useMemo(() => native.mesh?.zones ?? [], [native.mesh]);
  const colors = useMemo(() => {
    const out: Record<string, string> = {};
    for (const z of zones) out[z.name] = conditionColor(effectiveCondition(native.form, z, input.engine).type);
    return out;
  }, [zones, native.form, input.engine]);

  if (step === "physics") {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="relative min-h-[320px] flex-1">
          {preview ? (
            <MeshPreview
              active={active}
              preview={preview}
              section={null}
              showSection={false}
              hidden={{}}
              colors={colors}
              worst={[]}
              showWorst={false}
              selectedGroup={stage.selectedZone}
              onPick={(g) => stage.setSelectedZone(g)}
            />
          ) : (
            <span className="absolute inset-0 flex items-center justify-center" style={mono(12, "var(--ink-dim)")}>
              {t("cad.cfd.solve.noPreview")}
            </span>
          )}
        </div>
        <div className="shrink-0 overflow-y-auto p-3" style={{ maxHeight: "40%", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
          <CfdZoneTable zones={zones} form={native.form} engine={input.engine} selected={stage.selectedZone} onSelect={stage.setSelectedZone} />
        </div>
      </div>
    );
  }
  if (input.engine === "fluent") {
    return (
      <span className="flex flex-1 items-center justify-center p-6 text-center" style={mono(12, "var(--ink-dim)")}>
        {t("cad.cfd.solve.fluentHere")}
      </span>
    );
  }
  if (step === "run" && !stage.showPartial) {
    return (
      <CfdRunMonitor
        run={native.run}
        history={native.history}
        convergence={native.form.convergence}
        partialAvailable={!!native.run && (native.run.status === "ok" || (isLive(native.run) && native.history.length > 0))}
        onPartial={() => {
          stage.setShowPartial(true);
          void native.loadPartial();
        }}
        onCancel={() => void native.cancel()}
        onResume={(mode) => void native.resume(mode, stage.input.direction)}
        resuming={native.starting}
        error={native.error}
      />
    );
  }
  const partial = step === "run";
  return <ResultsViewer stage={stage} partial={partial} active={active} />;
}

/** Visor de resultados: el dataset final con la vista completa, o la instantánea parcial con su propia escala. */
function ResultsViewer({ stage, partial, active }: { stage: CfdSolveStage; partial: boolean; active: boolean }) {
  const t = useT();
  const { native, view } = stage;
  const runId = native.run?.run_id ?? null;
  // 17.3: en la vista parcial se puede recorrer cualquier instantánea conservada (y la final).
  const snaps = useCfdSnapshots(runId, partial);
  // 39: mapa dJ/dn del adjunto (superficie propia, misma malla), sólo sobre el dataset final.
  const [adjState, setAdjState] = useState<{ runId: string; map: AdjointMap } | null>(null);
  const adjMap = !partial && runId && adjState?.runId === runId ? adjState.map : null;
  const surface = partial ? snaps.surface ?? native.partial : adjMap ? adjMap.surface : native.surface;
  const adjointView = useMemo(() => {
    if (!adjMap) return null;
    const values = adjMap.surface.fields[adjMap.field];
    if (!values) return null;
    const zones = defaultVisibleZones(adjMap.surface.index);
    const spec = { ...defaultScale("cp"), mode: "percentile" as const };
    const faceZone = adjMap.surface.faceZone;
    const resolved = resolveScale(spec, [{ values, visible: (f: number) => zones.has(faceZone[f]) && Number.isFinite(values[f]) }]);
    const label = { cd: "CD", cl: "CL", cm_pitch: "Cm" }[adjMap.objective];
    return { values, zones, resolved, label, unit: "1/m³", key: `adjoint.${adjMap.field}` };
  }, [adjMap]);
  // La instantánea parcial tiene sus zonas por defecto y su propia escala automática (la superficie final aún no existe).
  const partialView = useMemo(() => {
    if (!partial || !surface || !runId) return null;
    const cat = fallbackCatalog(surface, runId);
    const field = fieldById(cat, view.surfaceChoice.id) ?? fieldById(cat, "surface.cp");
    if (!field) return null;
    const zones = defaultVisibleZones(surface.index);
    const conv = displayConversion(field, null);
    const values = surfaceValues(surface, field, null, null, conv);
    if (!values) return null;
    const spec = defaultScale(field.definition);
    const resolved = resolveScale(spec, [{ values, visible: (f) => zones.has(surface.faceZone[f]) }]);
    return { field, zones, values, resolved, unit: conv.unit, key: scaleKey(field.definition, null, conv.unit) };
  }, [partial, surface, runId, view.surfaceChoice.id]);
  const unitOf = (u: string | undefined) => prettyUnit(u ?? "");
  const items = adjointView
    ? [{ key: adjointView.key, title: `dJ/dn · ${adjointView.label}`, unit: adjointView.unit, resolved: adjointView.resolved }]
    : partialView
    ? [{ key: partialView.key, title: fieldLabel(t, partialView.field), unit: unitOf(partialView.unit), resolved: partialView.resolved }]
    : view.bars.map((b) => ({ key: b.key, title: view.legend.title && view.bars.length === 1 ? view.legend.title : `${fieldLabel(t, b.field)}${b.component && b.component !== "magnitude" ? ` ${b.component}` : ""}`, unit: unitOf(b.unit), resolved: b.resolved }));
  const sBar = view.layerScale.surface;
  const vBar = view.layerScale.slice ?? view.layerScale.streamlines;
  const zoneShown = adjointView ? (z: number) => adjointView.zones.has(z) : partialView ? (z: number) => partialView.zones.has(z) : view.zoneShown;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {partial ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2 p-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
          <button type="button" onClick={() => stage.setShowPartial(false)} style={mono(12, "var(--electric)")}>
            ← {t("cad.cfd.solve.backToMonitor")}
          </button>
          <button type="button" onClick={() => void native.loadPartial()} style={mono(12, "var(--ink-muted)")}>
            {t("cad.cfd.solve.refreshPartial")}
          </button>
          {native.surfaceError ? <span style={mono(11, "#EF4444")}>{native.surfaceError}</span> : null}
          <CfdSnapshotStrip state={snaps} />
        </div>
      ) : runId && native.run?.status === "ok" ? (
        <div className="shrink-0 p-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
          <CfdAdjointPanel key={runId} runId={runId} onMap={(map) => setAdjState(map ? { runId, map } : null)} />
        </div>
      ) : null}
      <QuantitativeViewer stage={stage} partial={partial}
        active={active}
        surface={surface}
        surfaceValues={adjointView ? adjointView.values : partialView ? partialView.values : view.surfaceValues}
        surfaceScale={adjointView ? adjointView.resolved : partialView ? partialView.resolved : sBar?.resolved ?? null}
        zoneShown={zoneShown}
        selectedZone={partial ? null : view.selectedZone}
        onSelectZone={partial ? undefined : view.selectZone}
        onPickFace={partial ? undefined : (face) => void view.diagnostics.select(face, true)}
        diagnosticEntity={partial ? null : view.diagnostics.entity}
        slices={partial ? [] : view.sliceLayers}
        sliceScale={view.layerScale.slice?.resolved ?? null}
        planePreview={partial ? null : view.planePreview}
        onPlaneDrag={partial ? undefined : view.dragPlane}
        seedPoints={partial ? null : view.seedPoints}
        lines={partial ? null : view.lines}
        lineValues={partial ? null : view.lineValues}
        linesScale={view.layerScale.streamlines?.resolved ?? null}
        layers={partial ? { ...view.layers, slice: { ...view.layers.slice, visible: false }, streamlines: { ...view.layers.streamlines, visible: false } } : view.layers}
        legendItems={items}
        legend={view.legend}
        readout={{
          surface: adjointView ? `dJ/dn · ${adjointView.label}` : partialView ? fieldLabel(t, partialView.field) : fieldLabel(t, view.surfaceField),
          surfaceUnit: adjointView ? adjointView.unit : unitOf(partialView ? partialView.unit : sBar?.unit),
          volume: fieldLabel(t, view.volumeField),
          volumeUnit: unitOf(vBar?.unit),
        }}
        vertical={native.report?.reference.vertical ?? null}
        cameraCommand={view.cameraCommand}
        onCamera={view.onCamera}
        banner={adjointView ? t("cad.cfd.adjoint.mapBanner", { objective: adjointView.label })
          : partial && surface ? t(snaps.surface ? "cad.cfd.results.snapshotBanner" : "cad.cfd.results.partialBanner", { it: surface.index.iteration }) : null}
        annotation={runId ? `${runId} · ${surface?.index.sha256?.slice(0, 12) ?? surface?.index.format ?? ""} · ${fieldLabel(t, partialView?.field ?? view.surfaceField)}` : undefined}
        apiRef={stage.viewerApi}
      />
    </div>
  );
}

function QuantitativeViewer({ stage, partial, ...props }: CfdResultsViewerProps & { stage: CfdSolveStage; partial: boolean }) {
  const q = stage.quantitative;
  if (!partial && q.compareId && stage.native.run) return <CfdCompareViewer key={`${stage.native.run.run_id}:${q.compareId}`} a={stage.native.run.run_id} b={q.compareId} props={props} view={stage.view} />;
  const doc = partial ? null : q.selected;
  const glyphs = doc?.kind === "glyphs" ? doc.result as GlyphData : null;
  const row = doc?.kind === "probe" ? doc.result.rows?.[0] : null;
  return <CfdResultsViewer {...props} glyphs={glyphs} probePoint={row?.inside ? row.point : null}
    onPickFace={partial ? undefined : face => {
      if (q.picking) stage.setQuantitative({ pickedFace: face, picking: false });
      else props.onPickFace?.(face);
    }} />;
}
