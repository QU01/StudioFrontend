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

import { useMemo, useState, type ReactNode } from "react";
import { MeshPreview } from "../mesh/MeshPreview";
import type { MeshPreview as MeshPreviewData } from "@/lib/meshing";
import type { CfdEngine } from "@/lib/cfdDomain";
import { caseWarnings, combinedRange, defaultVisibleZones, fieldRange, formIssues, freestream, isLive, runPhase } from "@/lib/cfdNative";
import { useT } from "@/lib/i18n";
import type { CaseStepsInput, CfdStepId } from "./CfdCaseSteps";
import { CfdPhysicsInspector, CfdZoneTable, effectiveCondition } from "./CfdPhysicsInspector";
import { CfdResultsInspector, useCfdResultsView, type CfdResultsView } from "./CfdResultsInspector";
import { CfdResultsViewer } from "./CfdResultsViewer";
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
  selectedZone: string | null;
  setSelectedZone: (z: string | null) => void;
  showPartial: boolean;
  setShowPartial: (v: boolean) => void;
  tetMesh: boolean;
  steps: NonNullable<CaseStepsInput["solve"]>;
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
  const view = useCfdResultsView(native.run?.run_id ?? null, native.surface);
  const [selectedZone, setSelectedZone] = useState<string | null>(null);
  const [showPartial, setShowPartial] = useState(false);
  const tetMesh = mostlyTets(input.elementsByType);
  const zones = useMemo(() => native.mesh?.zones ?? [], [native.mesh]);
  const fs = freestream(native.form, input.bodyLength);
  const warnings = caseWarnings(native.form, fs, { engine: input.engine, verdict: input.verdict, tetMesh });
  const issues = formIssues(native.form, zones, input.engine);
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
  return { input, native, view, selectedZone, setSelectedZone, showPartial, setShowPartial, tetMesh, steps };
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
    return (
      <>
        <CfdPhysicsInspector
          engine={input.engine}
          zones={native.mesh.zones}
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
            void native.start(input.direction).then((ok) => {
              if (ok) onStep("run");
            });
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
    <CfdResultsInspector
      runId={native.run?.run_id ?? null}
      report={native.report}
      surface={native.surface}
      view={stage.view}
      fluent={fluentCoefficients ?? null}
      onCompareFluent={onCompareFluent}
    />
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
  const { native, input, view } = stage;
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
      />
    );
  }
  const partial = step === "run";
  const surface = partial ? native.partial : native.surface;
  // La instantánea parcial tiene su propio rango y sus zonas por defecto (la superficie final aún no existe).
  const partialZones = partial && surface ? defaultVisibleZones(surface.index) : null;
  const range = partialZones && surface ? combinedRange([fieldRange(surface, view.surfaceField, partialZones)]) : view.range;
  const label = t(`cad.cfd.results.field_${view.field}`);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {partial ? (
        <div className="flex shrink-0 items-center gap-2 p-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
          <button type="button" onClick={() => stage.setShowPartial(false)} style={mono(12, "var(--electric)")}>
            ← {t("cad.cfd.solve.backToMonitor")}
          </button>
          <button type="button" onClick={() => void native.loadPartial()} style={mono(12, "var(--ink-muted)")}>
            {t("cad.cfd.solve.refreshPartial")}
          </button>
        </div>
      ) : null}
      <CfdResultsViewer
        active={active}
        surface={surface}
        surfaceField={view.surfaceField}
        visibleZones={partialZones ?? view.visibleZones}
        slice={partial ? null : view.slice}
        streamlines={partial ? null : view.lines}
        layers={partial ? { surface: true, slice: false, streamlines: false } : view.layers}
        range={range}
        label={label}
        unit={view.field === "pressure" || view.field === "shear" ? "Pa" : ""}
        banner={partial && surface ? t("cad.cfd.results.partialBanner", { it: surface.index.iteration }) : null}
      />
    </div>
  );
}
