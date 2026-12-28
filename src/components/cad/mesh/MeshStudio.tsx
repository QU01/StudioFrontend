"use client";

// MeshStudio — mallado CFD (`cfd-mesh/1.1`) o estructural FEM (`fem-mesh/1.0`) y simulación FEM.
//
// Dos montajes: dentro del editor CAD (`embedded`), como etapas «Mallado» (`focus="mesh"`) y
// «Simulación» (`focus="solve"`) del borrador abierto — una sola instancia para las dos, así la
// malla recién hecha es la que se simula —, o suelto en `CadStudioView` (`focus="all"`, con
// «Volver») para las corridas que no nacen de un borrador (pestaña «Mallado», QUO, workspace).
//
// El conmutador CFD/FEM de la cabecera elige formulario (`MeshSetupForm` / `FemSetupForm`); cada
// análisis guarda su propia petición, así cambiar de uno a otro no pierde la configuración. Al
// abrir una corrida existente el análisis sale del `contract` de su petición.
//
// Tres entradas (`CadStudioView` resuelve el destino de `useCadNavigation`):
//   · `mesh_new` con `draftId`  ⇒ desde el editor: al mallar se EXPORTA primero el STEP del
//     borrador (mismo `exportCadDraft` que «Exportar CAD») y la malla usa ese artefacto.
//   · `mesh_new` con `geometryPath` ⇒ geometría ya en el workspace (subida o artefacto CAD).
//   · `mesh` con `runId` ⇒ corrida existente (la lanzara la UI o QUO con `mesh_cfd`): se recarga
//     su petición en el formulario y se muestran resultados, visor y descargas.
//
// Columna izquierda: formulario + CTA «Mallar» + panel de QUO. Derecha: visor
// (`MeshPreview`: contorno por selección, corte con las capas, peores celdas) y resultados
// (`MeshResults`). El sondeo de estado escribe el estado React sólo tras cada await.
//
// Simulación estructural (malla FEM ya hecha): `useFemSolve` propone el caso desde los grupos de
// caras, `FemSolvePanel` lo edita en la columna izquierda y «Resolver» lanza `fem-solve/1.0`. El
// visor alterna entre la malla y los resultados (`FemResultViewer` + `FemResultsSummary`).
//
// QUO: el composer envía la petición por el WS único del agente con el CONTEXTO del panel
// (geometría y configuración JSON). Si QUO lanza `mesh_cfd`/`mesh_fem`, la confirmación aparece en su chat
// y, en cuanto la corrida existe, este panel la detecta (sondeo de `GET /meshing/runs`) y la abre.
// En la etapa Simulación el contexto es la malla y el caso abiertos: si QUO lanza `fem_solve`, la
// corrida `f-…` nueva se detecta igual (sondeo de `GET /fem/runs` de esa malla) y abre sus resultados.

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Activity, ArrowLeft, Layers, Loader2, Move3d, Send, Sparkles, Target } from "lucide-react";
import {
  defaultFemRequest,
  defaultMeshRequest,
  geometryLabel,
  isFemRequest,
  getMeshAvailability,
  getMeshPreview,
  getMeshReport,
  getMeshRequest,
  getMeshRun,
  getMeshSection,
  inspectMeshDomain,
  listMeshRuns,
  startCfdMesh,
  isInterruptedRun,
  meshStageLabel,
  startFemMesh,
  type CfdMeshRequest,
  type FemMeshRequest,
  type FemQuality,
  type MeshAnalysis,
  type MeshAvailability,
  type MeshDomainReport,
  type MeshQuality,
  type MeshPreview as MeshPreviewData,
  type MeshReport,
  type MeshRunStatus,
  type MeshSection,
  type WorstCell,
} from "@/lib/meshing";
import { exportCadDraft, getCadRun } from "@/lib/cadGenerators";
import { retentionReasonText } from "@/lib/geometry";
import { Badge, Notice, ProgressBar, labelStyle, monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { useAgentStream } from "@/stores/agentStream";
import { FemResultViewer, COLORMAP_CSS } from "./FemResultViewer";
import { FemWorkspacePanel } from "./FemWorkspacePanel";
import { FemInspectionPanel } from "./FemInspectionPanel";
import { useFemPostprocess } from "./useFemPostprocess";
import { FemResultsSummary } from "./FemResultsSummary";
import { FemSetupForm } from "./FemSetupForm";
import { FemSolvePanel, type FemPickKind } from "./FemSolvePanel";
import { FemNamingPanel } from "./FemNamingPanel";
import { FemCriteriaPanel } from "./FemCriteriaPanel";
import { GLYPH_TOKENS, type ConditionSet, type GlyphKind } from "./femConditionGlyphs";
import { criteriaKey, saveCriteria, useFemCriteria } from "@/lib/femCriteria";
import { groupsOf, targetPatch, toggleFace, useFemSelections, useSectionAliases } from "@/lib/femSelections";
import { MeshPreview } from "./MeshPreview";
import { MeshResults } from "./MeshResults";
import { MeshSetupForm } from "./MeshSetupForm";
import { blockingIssue, useFemSolve, type FemFaceGroup } from "./useFemSolve";
import { FluentSolvePanel } from "./FluentSolvePanel";
import { TurboWorkspace } from "../cfd/TurboWorkspace";
import { CfdRunRegistry } from "../cfd/CfdRunRegistry";
import { getView, type ViewDoc } from "@/lib/cfdView";
import { analysisApi, type AnalysisDoc } from "@/lib/cfdAnalysis";
import { CfdWorkspace, CfdWorkspaceHeader, cfdSlot } from "../cfd/CfdWorkspace";
import { CfdCaseSteps, buildCaseSteps, type CfdStepId } from "../cfd/CfdCaseSteps";
import { CfdDomainInspector } from "../cfd/CfdDomainInspector";
import { CfdDomainViewer } from "../cfd/CfdDomainViewer";
import { CfdExtractInspector } from "../cfd/CfdExtractInspector";
import { CfdExtractViewer } from "../cfd/CfdExtractViewer";
import { useFluidExtract } from "../cfd/useFluidExtract";
import { CfdSolveInspector, CfdSolveViewer, isSolveStep, useCfdSolveStage, type SolveStep } from "../cfd/CfdSolveStage";
import { roleCounts, type FluidExtractResult } from "@/lib/cfdExtract";
import {
  applyDomain,
  domainSummary,
  domainWarnings,
  flowVector,
  fmtVec,
  matchTemplate,
  readFlow,
  specVector,
  type CfdEngine,
  type CfdTemplate,
} from "@/lib/cfdDomain";
import { FluentResults } from "./FluentResults";
import { useFluentSolve } from "./useFluentSolve";
import { WALL_FIELDS, type WallField } from "@/lib/cfdSolve";
import type { FemPreview } from "@/lib/fem";
import { openInCad } from "@/stores/cadNavigation";
import { fluxFmt, listFemRuns, stabilizationPins, tempC, usesInlineLoads, type FemField, type FemSolveRequest } from "@/lib/fem";

/** Cuerpo del estudio: en el caso CFD, el armazón de tres columnas (`CfdWorkspace`); si no, dos. */
function StudioBody({ cfd, steps, children }: { cfd: boolean; steps: ReactNode; children: ReactNode }) {
  return cfd ? <CfdWorkspace steps={steps}>{children}</CfdWorkspace> : <div className="flex min-h-0 flex-1">{children}</div>;
}

export type MeshStudioTarget =
  | { kind: "mesh"; runId: string; solveRunId?: string; solveEngine?: "quasar" | "fluent"; solveViewId?: string; solveViewSnapshot?: ViewDoc; solveAnalysisId?: string }
  | { kind: "mesh_new"; draftId?: string; draftName?: string; geometryPath?: string; analysis?: MeshAnalysis };

/** Qué parte del estudio se enseña: todo (vista suelta) o una etapa del editor CAD. */
export type MeshStudioFocus = "all" | "mesh" | "solve";

export interface MeshStudioProps {
  active: boolean;
  target: MeshStudioTarget;
  /** Vista suelta: botón «Volver». Embebido en el editor no hay a dónde volver. */
  onBack?: () => void;
  /** Dentro del editor CAD: sin «Volver» ni título propio (la etapa ya lo dice). */
  embedded?: boolean;
  /** `mesh` = etapa Mallado (sin el panel del solver); `solve` = etapa Simulación (FEM). */
  focus?: MeshStudioFocus;
  /** Motivo por el que el borrador no se puede exportar ahora (sin guardar, paso en error…). */
  exportBlockedReason?: string | null;
  /** Etapa Mallado → Simulación con la malla FEM recién hecha. */
  onFocusSolve?: () => void;
  /** Etapa Simulación → Mallado cuando aún no hay malla FEM. */
  onFocusMesh?: () => void;
  /** Cada cambio abre la pantalla «Extraer volumen de fluido» (botón «Extraer fluido» del editor CAD). */
  extractSignal?: number;
}

type Phase =
  | { kind: "setup" }
  | { kind: "exporting"; since: number }
  | { kind: "running"; since: number }
  | { kind: "error"; message: string };

const POLL_MS = 1500;
const QUO_WATCH_MS = 3000;
const QUO_WATCH_LIMIT_MS = 15 * 60 * 1000;

/** Paleta por tipo de patch (sin magenta, manual de marca); varias del mismo tipo se aclaran. */
const PATCH_COLORS: Record<string, string[]> = {
  wall: ["#8FA3B8", "#B6C4D3", "#6F8499"],
  inlet: ["#3AA0FF", "#7CC0FF"],
  outlet: ["#F59E0B", "#FBBF24"],
  farfield: ["#22C55E", "#4ADE80"],
  symmetry: ["#A78BFA", "#C4B5FD"],
  patch: ["#14B8A6", "#5EEAD4", "#0D9488"],
  // FEM: apoyos, cargas, contacto, grupos genéricos, caras libres e interfaces entre cuerpos.
  fixed: ["#3AA0FF", "#7CC0FF"],
  load: ["#F59E0B", "#FBBF24"],
  contact: ["#22C55E", "#4ADE80"],
  group: ["#14B8A6", "#5EEAD4", "#0D9488"],
  free: ["#8FA3B8"],
  interface: ["#6F8499"],
};

const ctaStyle: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  fontWeight: 600,
  background: "var(--electric)",
  color: "var(--surface-0)",
  border: "1px solid var(--electric)",
  cursor: "pointer",
};

const ghostStyle: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  background: "transparent",
  color: "var(--ink-muted)",
  border: "1px solid var(--surface-3)",
  cursor: "pointer",
};

const BUTTON = "inline-flex h-8 items-center gap-2 rounded-lg px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50";

const FEM_FIELDS: FemField[] = ["von_mises", "displacement_magnitude", "sigma1", "sigma3", "safety_factor", "temperature", "heat_flux_magnitude"];

/** Condición (apoyo, carga o térmica) que se está eligiendo en el visor. */
function conditionAt(req: FemSolveRequest | null | undefined, pick: { kind: FemPickKind; index: number }) {
  if (!req) return undefined;
  return pick.kind === "thermal_bcs" ? req.thermal_bcs?.[pick.index] : req[pick.kind][pick.index];
}
const fieldSelect: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  background: "var(--surface-0)",
  border: "1px solid var(--surface-3)",
  borderRadius: 6,
  padding: "3px 6px",
};

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export function MeshStudio({
  active,
  target,
  onBack,
  embedded = false,
  focus = "all",
  exportBlockedReason = null,
  onFocusSolve,
  onFocusMesh,
  extractSignal = 0,
}: MeshStudioProps) {
  const t = useT();
  const initialPath = target.kind === "mesh_new" ? target.geometryPath ?? "" : "";
  const [chosenAnalysis, setAnalysis] = useState<MeshAnalysis>(target.kind === "mesh_new" ? target.analysis ?? "cfd" : "cfd");
  // La etapa Simulación sólo tiene sentido sobre una malla FEM: fuerza el formulario FEM sin
  // perder la configuración CFD (cada análisis guarda su propia petición).
  const analysis: MeshAnalysis = focus === "solve" ? "fem" : chosenAnalysis;
  const [turbo, setTurbo] = useState(false);
  const [cfdReq, setCfdReq] = useState<CfdMeshRequest>(() => defaultMeshRequest(initialPath));
  const [femReq, setFemReq] = useState<FemMeshRequest>(() => defaultFemRequest(initialPath));
  const req = analysis === "fem" ? femReq : cfdReq;
  const isFem = analysis === "fem";
  const [phase, setPhase] = useState<Phase>({ kind: "setup" });
  const [avail, setAvail] = useState<MeshAvailability | null>(null);
  const [runId, setRunId] = useState<string | null>(target.kind === "mesh" ? target.runId : null);
  const [run, setRun] = useState<MeshRunStatus | null>(null);
  const [report, setReport] = useState<MeshReport | null>(null);
  const [preview, setPreview] = useState<MeshPreviewData | null>(null);
  const [section, setSection] = useState<MeshSection | null>(null);
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [showSection, setShowSection] = useState(false);
  const [showWorst, setShowWorst] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const draftId = target.kind === "mesh_new" ? target.draftId : undefined;
  const draftName = target.kind === "mesh_new" ? target.draftName : undefined;
  const loadSeq = useRef(0);
  // Caso CFD (plan CFD nativo, fase 4): motor elegido, paso abierto y cuerpo medido antes de mallar.
  const [engine, setEngine] = useState<CfdEngine>("quasar");
  const [cfdStep, setCfdStep] = useState<CfdStepId | null>(null);
  const [measuredBody, setMeasuredBody] = useState<{ path: string; domain: MeshDomainReport } | null>(null);
  // Pantalla 2 (fase 5): extracción del volumen de fluido y la pieza que deja (con la geometría de origen).
  const [extracting, setExtracting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [fluidPart, setFluidPart] = useState<{ name: string; path: string; source: string; inlet: number; outlet: number; selections: string[] } | null>(null);
  const [seenExtractSignal, setSeenExtractSignal] = useState(0);
  if (extractSignal !== seenExtractSignal) {
    // Ajuste durante el render (no en un efecto): el editor pide abrir la extracción.
    setSeenExtractSignal(extractSignal);
    setAnalysis("cfd");
    setCfdStep("domain");
    setExtracting(true);
    setCfdReq((r) => applyDomain(r, { kind: "internal", flow: readFlow(r.domain.flow_direction), orientation: r.domain.enclosure.orientation ?? "axis", margins: { upstream: r.domain.enclosure.upstream, downstream: r.domain.enclosure.downstream, lateral: r.domain.enclosure.lateral } }));
  }

  // Disponibilidad de Gmsh (causa y remedio literales si falta).
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void getMeshAvailability().then((a) => {
      if (!cancelled) setAvail(a);
    });
    return () => {
      cancelled = true;
    };
  }, [active]);

  /** Petición guardada de una corrida → formulario y análisis que le corresponden. */
  const applyRequest = useCallback((r: Awaited<ReturnType<typeof getMeshRequest>>) => {
    if (!r) return;
    if (isFemRequest(r)) {
      setFemReq({ ...defaultFemRequest(), ...r });
      setAnalysis("fem");
    } else {
      setCfdReq({ ...defaultMeshRequest(), ...r });
      setAnalysis("cfd");
    }
  }, []);

  /** Carga estado + informe + vista previa + corte de una corrida; sondea mientras corre. */
  const loadRun = useCallback(async (id: string, reloadRequest: boolean) => {
    const seq = ++loadSeq.current;
    const stale = () => seq !== loadSeq.current;
    if (reloadRequest) {
      const r = await getMeshRequest(id);
      if (stale()) return;
      applyRequest(r);
    }
    for (;;) {
      const status = await getMeshRun(id);
      if (stale()) return;
      setRun(status);
      if (!status) {
        setPhase({ kind: "error", message: t("cad.mesh.studio.runNotFound", { id }) });
        return;
      }
      if (status.status === "running") {
        setPhase((p) => (p.kind === "running" ? p : { kind: "running", since: Date.now() }));
        await sleep(POLL_MS);
        if (stale()) return;
        continue;
      }
      setPhase({ kind: "setup" });
      if (status.status === "error") return;
      const [rep, prev, sec] = await Promise.all([getMeshReport(id), getMeshPreview(id), getMeshSection(id)]);
      if (stale()) return;
      setReport(rep);
      setPreview(prev);
      setSection(sec);
      // Externo: el recinto taparía el cuerpo — se ocultan entrada, salida y campo lejano. FEM:
      // las interfaces entre cuerpos quedan dentro del sólido.
      const hide: Record<string, boolean> = {};
      for (const s of rep?.selections ?? []) {
        if (rep?.domain?.mode === "external" && ["farfield", "inlet", "outlet"].includes(s.type)) hide[s.name] = true;
        if (s.type === "interface") hide[s.name] = true;
      }
      setHidden(hide);
      return;
    }
  }, [t, applyRequest]);

  // Borrador del editor: la última malla de ESTE borrador se recuerda (navegador) y se recupera
  // al volver a entrar, en vez de arrancar siempre con el formulario vacío.
  const restoredDraft = useRef<string | null>(null);
  useEffect(() => {
    if (!active || !draftId || runId || restoredDraft.current === draftId) return;
    restoredDraft.current = draftId;
    let id: string | null = null;
    try { id = window.localStorage.getItem(`quasar.mesh.lastRun.${draftId}`); } catch { /* sin almacenamiento */ }
    if (!id) return;
    const wanted = id;
    void (async () => {
      const status = await getMeshRun(wanted);
      if (!status || status.status === "error") return;
      applyRequest(await getMeshRequest(wanted));
      setRunId((cur) => cur ?? wanted);
    })();
  }, [active, draftId, runId, applyRequest]);
  useEffect(() => {
    if (!draftId || !runId) return;
    try { window.localStorage.setItem(`quasar.mesh.lastRun.${draftId}`, runId); } catch { /* sin almacenamiento */ }
  }, [draftId, runId]);

  useEffect(() => {
    if (!active || !runId) return;
    void loadRun(runId, target.kind === "mesh" && runId === target.runId);
    // `target` sólo decide si se recarga la petición la primera vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, runId, loadRun]);

  useEffect(() => () => {
    loadSeq.current += 1;
  }, []);

  // Reloj para los tiempos transcurridos mientras se exporta/malla.
  const busy = phase.kind === "exporting" || phase.kind === "running";
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [busy]);

  const startMesh = useCallback(async () => {
    let geometryPath = req.geometry.path;
    // Con un sólido de fluido extraído (fase 5) se malla esa pieza, no el borrador del editor.
    const fluidActive = !isFem && fluidPart !== null && cfdReq.geometry.path === fluidPart.path;
    if (draftId && !fluidActive) {
      // Desde el editor: exportar el STEP del borrador y usar ese artefacto.
      setPhase({ kind: "exporting", since: Date.now() });
      const out = await exportCadDraft(draftId, { outputs: ["step", "stl"] });
      if (!("ok" in out)) {
        const msg =
          "unavailable" in out
            ? `${out.unavailable.reason}${out.unavailable.remedy ? `\n${out.unavailable.remedy}` : ""}`
            : "errors" in out
              ? out.errors.map((e) => e.mensaje).join(" · ")
              : out.error;
        setPhase({ kind: "error", message: t("cad.mesh.studio.exportFailed", { error: msg }) });
        return;
      }
      let cad = await getCadRun(out.invocation_id);
      while (cad && cad.status === "running") {
        await sleep(POLL_MS);
        cad = await getCadRun(out.invocation_id);
      }
      const step = cad?.artifacts?.find((a) => a.kind === "step");
      if (!cad || cad.status !== "ok" || !step) {
        const why = cad?.error ? `${cad.error.code ?? ""} ${cad.error.message ?? ""}` : retentionReasonText(cad?.reason) ?? cad?.status ?? "—";
        setPhase({ kind: "error", message: t("cad.mesh.studio.exportFailed", { error: why }) });
        return;
      }
      geometryPath = step.path;
      if (isFem) setFemReq((r) => ({ ...r, geometry: { ...r.geometry, path: step.path } }));
      else setCfdReq((r) => ({ ...r, geometry: { ...r.geometry, path: step.path } }));
    }
    if (!geometryPath) {
      setPhase({ kind: "error", message: t("cad.mesh.studio.noGeometry") });
      return;
    }
    setPhase({ kind: "running", since: Date.now() });
    setReport(null);
    setPreview(null);
    setSection(null);
    const res = isFem
      ? await startFemMesh({ ...femReq, geometry: { ...femReq.geometry, path: geometryPath } })
      : await startCfdMesh({ ...cfdReq, geometry: { ...cfdReq.geometry, path: geometryPath } });
    if ("error" in res) {
      setPhase({ kind: "error", message: res.error });
      return;
    }
    setRunId(res.run.run_id);
  }, [req, cfdReq, femReq, isFem, draftId, fluidPart, t]);

  // Malla FEM abierta y su simulación (antes de QUO: el contexto y la vigilancia de `fem_solve` la usan).
  const femFaceGroups = useMemo((): FemFaceGroup[] | null => {
    if (report?.kind !== "fem") return null;
    return [...(report.selections ?? [])
      .filter((s) => s.type !== "free" && s.type !== "interface")
      .map((s) => ({ name: s.name, type: s.type })),
      ...(report.selectable_faces ?? []).map((s) => ({ name: s.name, type: "group", face_id: s.face_id }))];
  }, [report]);
  const femBodies = useMemo(() => (report?.body_groups ?? []).map((g) => g.name), [report]);
  const solveMeshId = report?.kind === "fem" && run?.status === "ok" ? runId : null;
  const fem = useFemSolve(active, solveMeshId, femFaceGroups);
  const [view, setView] = useState<"mesh" | "results">("results");

  // ── QUO ────────────────────────────────────────────────────────────────────
  const [ask, setAsk] = useState("");
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [quoNotice, setQuoNotice] = useState<string | null>(null);
  const messages = useAgentStream((s) => s.messages);
  const connected = useAgentStream((s) => s.connected);
  const connect = useAgentStream((s) => s.connect);
  const sendMessage = useAgentStream((s) => s.sendMessage);
  const reply = useMemo(() => {
    if (sentAt === null) return null;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role === "assistant" && m.timestamp >= sentAt) return m;
    }
    return null;
  }, [messages, sentAt]);

  const sendToQuo = useCallback(
    async (text: string) => {
      const body = text.trim();
      if (!body) return;
      if (!connected) connect();
      const geometry = draftId
        ? t("cad.mesh.quo.geometryDraft", { id: draftId, name: draftName ?? draftId })
        : req.geometry.path || "—";
      // Etapa Simulación con malla lista: QUO recibe la malla y el caso que se está editando.
      const context =
        focus === "solve" && solveMeshId && fem.req
          ? t("cad.solve.contextPrefix", { run: solveMeshId, setup: JSON.stringify(fem.req) })
          : t(isFem ? "cad.mesh.fem.contextPrefix" : "cad.mesh.quo.contextPrefix", {
              geometry,
              run: runId ?? "—",
              setup: JSON.stringify({ ...req, geometry: { ...req.geometry, path: req.geometry.path || geometry } }),
            });
      setSentAt(Date.now());
      setQuoNotice(null);
      await sendMessage(`${context}\n\n${body}`);
      setAsk("");
    },
    [connected, connect, draftId, draftName, req, isFem, runId, focus, solveMeshId, fem.req, sendMessage, t],
  );

  // Tras pedir algo a QUO: si lanza `mesh_cfd`/`mesh_fem`, la corrida nueva se abre aquí sola.
  useEffect(() => {
    if (!active || sentAt === null) return;
    let cancelled = false;
    const known = new Set<string>();
    const tick = async () => {
      const runs = await listMeshRuns(10);
      if (cancelled || !runs) return;
      const fresh = runs.find(
        (r) => r.origin === "quo" && r.started_at && Date.parse(r.started_at) >= sentAt - 2000 && r.run_id !== runId,
      );
      if (fresh && !known.has(fresh.run_id)) {
        known.add(fresh.run_id);
        setQuoNotice(t("cad.mesh.quo.runDetected", { id: fresh.run_id }));
        setRunId(fresh.run_id);
        setPhase({ kind: "running", since: Date.now() });
        const r = await getMeshRequest(fresh.run_id);
        if (!cancelled) applyRequest(r);
      }
    };
    const id = setInterval(() => void tick(), QUO_WATCH_MS);
    const stop = setTimeout(() => clearInterval(id), QUO_WATCH_LIMIT_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
      clearTimeout(stop);
    };
  }, [active, sentAt, runId, t, applyRequest]);

  // Ídem para `fem_solve` sobre la malla abierta: la corrida `f-…` nueva de QUO abre sus
  // resultados aquí (sondeo de `GET /fem/runs` filtrado por esta malla).
  const femSelectRun = fem.selectRun;
  const femRunId = fem.runId;
  useEffect(() => {
    if (!active || sentAt === null || focus === "mesh" || !solveMeshId) return;
    let cancelled = false;
    const known = new Set<string>();
    const tick = async () => {
      const runs = await listFemRuns(10, solveMeshId);
      if (cancelled || !runs) return;
      // La lista viene de más reciente a más antigua: sólo cuenta la última corrida de QUO.
      const fresh = runs.find((r) => r.origin === "quo" && r.started_at && Date.parse(r.started_at) >= sentAt - 2000);
      if (fresh && fresh.run_id !== femRunId && !known.has(fresh.run_id)) {
        known.add(fresh.run_id);
        setQuoNotice(t("cad.solve.quoRunDetected", { id: fresh.run_id }));
        setView("results");
        void femSelectRun(fresh.run_id);
      }
    };
    const id = setInterval(() => void tick(), QUO_WATCH_MS);
    const stop = setTimeout(() => clearInterval(id), QUO_WATCH_LIMIT_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
      clearTimeout(stop);
    };
  }, [active, sentAt, focus, solveMeshId, femRunId, femSelectRun, t]);

  // ── Derivados ──────────────────────────────────────────────────────────────
  const colors = useMemo(() => {
    const out: Record<string, string> = {};
    const used: Record<string, number> = {};
    for (const s of report?.selections ?? []) {
      const pal = PATCH_COLORS[s.type] ?? PATCH_COLORS.patch;
      const i = used[s.type] ?? 0;
      used[s.type] = i + 1;
      out[s.name] = pal[i % pal.length];
    }
    return out;
  }, [report]);
  const worst = useMemo((): WorstCell[] => {
    if (report?.kind === "fem") {
      const w = (report.quality as FemQuality | undefined)?.worst_elements;
      if (!w) return [];
      return [...w.sicn.slice(0, 5), ...w.min_scaled_jacobian.slice(0, 5)].map((e) => ({
        cell: e.element,
        type: "tetra",
        centroid: e.centroid,
        orthogonal_quality: e.sicn,
        skewness: 1 - e.min_scaled_jacobian,
      }));
    }
    const w = (report?.quality as MeshQuality | undefined)?.worst_cells;
    return w ? [...w.orthogonal_quality.slice(0, 5), ...w.skewness.slice(0, 5)] : [];
  }, [report]);
  // ── Simulación estructural ─────────────────────────────────────────────────
  const [selection, setSelection] = useState<{ meshId: string | null; group: string | null;
    pick?: { kind: FemPickKind; index: number } | "origin" }>({ meshId: null, group: null });
  const currentSelection = selection.meshId === solveMeshId ? selection : null;
  // Nombrar caras (etapa Mallado): caras que se están marcando para la selección nueva.
  const [naming, setNaming] = useState<{ meshId: string | null; faces: string[] } | null>(null);
  const currentNaming = naming && naming.meshId === solveMeshId && focus === "mesh" ? naming : null;
  const [namedSelections, setNamedSelections] = useFemSelections(solveMeshId);
  const [sectionAliases, setSectionAliases] = useSectionAliases(solveMeshId);
  const selectGroup = (group: string) => {
    setSelection({ meshId: solveMeshId, group });
    setView("mesh");
    setShowSection(false);
    setHidden((h) => {
      const parents = group.split("+").map((g) => preview?.groups.find((x) => x.name === g)?.selection);
      return { ...h, ...Object.fromEntries(group.split("+").map((g) => [g, false])),
        ...Object.fromEntries(parents.filter((p): p is string => !!p).map((p) => [p, false])) };
    });
  };
  const pickTarget = (pick: { kind: FemPickKind; index: number } | "origin") => {
    setView("mesh");
    setShowSection(false);
    setSelection({ meshId: solveMeshId, group: null, pick });
  };
  const pickFace = (group: string, point: [number, number, number]) => {
    if (currentNaming) {
      // Nombrar: sólo caras individuales de la CAD; clic suma o quita.
      if (!femFaceGroups?.some((g) => g.name === group && g.face_id !== undefined)) return;
      setNaming({ meshId: solveMeshId, faces: toggleFace(currentNaming.faces, group) });
      return;
    }
    if (!fem.req || fem.running) return;
    const pick = currentSelection?.pick;
    if (pick === "origin") {
      const campbell = fem.req.analysis.campbell;
      if (fem.req.analysis.type === "campbell" && campbell) {
        fem.setReq({ ...fem.req, analysis: { ...fem.req.analysis, campbell: { ...campbell, axis_origin: point } } });
      } else if (fem.req.rotation) fem.setReq({ ...fem.req, rotation: { ...fem.req.rotation, axis_origin: point } });
      setSelection({ meshId: solveMeshId, group });
    } else if (pick) {
      if (!femFaceGroups?.some((g) => g.name === group)) return;
      // Selección múltiple: cada clic suma o quita la cara de la condición; sigue eligiendo hasta «Listo».
      const cond = conditionAt(fem.req, pick);
      if (!cond) return;
      const patch = targetPatch(toggleFace(groupsOf(cond), group));
      if (pick.kind === "supports") fem.setReq({ ...fem.req,
        supports: fem.req.supports.map((s, i) => i === pick.index ? { ...s, ...patch } : s) });
      else if (pick.kind === "loads") fem.setReq({ ...fem.req, loads: fem.req.loads.map((l, i) => i === pick.index ? { ...l, ...patch } : l) });
      else fem.setReq({ ...fem.req, thermal_bcs: (fem.req.thermal_bcs ?? []).map((b, i) => i === pick.index ? { ...b, ...patch } : b) });
    } else setSelection({ meshId: solveMeshId, group });
  };
  const pickedCondition = currentSelection?.pick && currentSelection.pick !== "origin" ? conditionAt(fem.req, currentSelection.pick) : undefined;
  const pickedFaces = useMemo(() => (pickedCondition ? groupsOf(pickedCondition) : []), [pickedCondition]);
  const [highlight, setHighlight] = useState<string[]>([]);
  const namingFaces = currentNaming?.faces;
  const litGroups = useMemo(
    () => namingFaces ?? (currentSelection?.pick ? pickedFaces : currentSelection?.group ? currentSelection.group.split("+") : highlight),
    [namingFaces, currentSelection?.pick, currentSelection?.group, pickedFaces, highlight],
  );
  const [field, setField] = useState<FemField>("von_mises");
  const [modeIdx, setModeIdx] = useState(0);
  const [scaleMult, setScaleMult] = useState(1);
  const [animate, setAnimate] = useState(true);
  const [ghost, setGhost] = useState(true);
  const [showConditions, setShowConditions] = useState(true);
  // Criterios de aceptación: sólo en el navegador, ligados al caso guardado o a la malla (borrador).
  const criteriaStoreKey = criteriaKey(fem.selectedCase?.case_id, solveMeshId);
  const [criteria, setCriteria] = useFemCriteria(criteriaStoreKey);
  const femReqSupports = fem.req?.supports;
  const femReqLoads = fem.req?.loads;
  const femReqGravity = fem.req?.gravity;
  // Un modal sin pretensión propia (o con la de un estático terminado) y un pandeo con referencia de un estático
  // no usan las cargas de la petición (la UI las conserva pero no se envían): no se dibujan.
  const femReqOwnLoads = fem.req ? usesInlineLoads(fem.req) : false;
  const femReqThermal = fem.req?.analysis.type === "thermal";
  const femReqNoPins = femReqThermal || (fem.req?.analysis.type === "modal" && !femReqOwnLoads);
  const femReqThermalBcs = fem.req?.thermal_bcs;
  // El térmico no tiene apoyos ni cargas (la UI los conserva pero no se envían): sólo se dibujan sus condiciones.
  const femReqSystems = fem.req?.coordinate_systems;
  // Pines de la estabilización automática: sólo mientras el caso no se haya tocado desde esa corrida.
  const femReport = fem.report;
  const femModified = fem.modified;
  const femPins = useMemo(() => (femModified ? [] : stabilizationPins(femReport)), [femReport, femModified]);
  // Eje de giro que dibuja la malla: el giro del estático, el de un modal / pandeo con carga propia o el eje del Campbell.
  const femReqRotation = fem.req?.rotation ?? null;
  const femReqCampbell = fem.req?.analysis.type === "campbell" ? fem.req.analysis.campbell ?? null : null;
  const spinAxis = useMemo(() => {
    if (femReqCampbell) return { rpm: Math.max(...femReqCampbell.rpm, 0), axis_origin: femReqCampbell.axis_origin, axis_direction: femReqCampbell.axis_direction };
    return femReqOwnLoads ? femReqRotation : null;
  }, [femReqCampbell, femReqRotation, femReqOwnLoads]);
  const conditionSet = useMemo((): ConditionSet | null => femReqSupports && femReqLoads
    ? { supports: femReqThermal ? [] : femReqSupports, loads: femReqOwnLoads ? femReqLoads : [],
      gravity: femReqOwnLoads ? femReqGravity ?? null : null,
      thermal: femReqThermal ? femReqThermalBcs ?? [] : [],
      systems: femReqThermal ? [] : femReqSystems ?? [],
      pins: femReqNoPins ? [] : femPins } : null,
  [femReqSupports, femReqLoads, femReqGravity, femReqOwnLoads, femReqNoPins, femReqThermal, femReqThermalBcs, femReqSystems, femPins]);
  const glyphKinds = useMemo((): GlyphKind[] => {
    if (!conditionSet) return [];
    const kinds = new Set<GlyphKind>(conditionSet.supports.map((s) => s.type));
    if (conditionSet.systems?.length) kinds.add("system");
    if (conditionSet.pins?.length) kinds.add("stabilization");
    conditionSet.loads.forEach((l) => kinds.add(l.type === "normal_force" ? "pressure" : l.type));
    if (conditionSet.gravity) kinds.add("gravity");
    (conditionSet.thermal ?? []).forEach((b) => { if (b.type !== "adiabatic") kinds.add(b.type); });
    return (Object.keys(GLYPH_TOKENS) as GlyphKind[]).filter((k) => kinds.has(k));
  }, [conditionSet]);
  // Sondas y cortes leen tensiones: un térmico no las tiene (`sin_campos`), igual que el modal.
  const femIsThermal = fem.report?.kind === "thermal";
  // Modal, Campbell y pandeo muestran formas (`preview.modes`), no campos de tensión: sin sondas ni cortes.
  const femKind = fem.report?.kind;
  const femIsModal = femKind === "modal" || femKind === "campbell" || femKind === "buckling";
  const inspection = useFemPostprocess(fem.runId, fem.preview, femIsModal || femIsThermal);
  const thermalRuns = useMemo(
    () => fem.runs.filter((r) => r.kind === "thermal" && r.status === "ok" && r.mesh?.mesh_run_id === solveMeshId),
    [fem.runs, solveMeshId],
  );
  // Estáticos terminados de ESTA malla: pretensión del modal / carga de referencia del pandeo.
  const staticRuns = useMemo(
    () => fem.runs.filter((r) => r.kind === "static" && r.status === "ok" && r.mesh?.mesh_run_id === solveMeshId),
    [fem.runs, solveMeshId],
  );
  const resultPreview = inspection.preview;
  // La etapa Mallado enseña siempre la malla; los resultados viven en la etapa Simulación.
  const showResults = focus !== "mesh" && view === "results" && resultPreview !== null && fem.report !== null && fem.runId !== null;
  const femMeshReady = report?.kind === "fem" && solveMeshId !== null;
  const femVectors = useMemo(() => {
    const p = resultPreview;
    if (!p) return null;
    if (femIsModal) return p.modes?.[Math.min(modeIdx, (p.modes?.length ?? 1) - 1)]?.shape ?? null;
    return p.fields.displacement ?? null;
  }, [resultPreview, femIsModal, modeIdx]);
  const femActiveField: FemField = resultPreview?.fields[field] ? field : FEM_FIELDS.find((f) => resultPreview?.fields[f]) ?? "von_mises";
  const femValues = useMemo(() => {
    if (!resultPreview) return null;
    if (femIsModal) return femVectors ? femVectors.map((v) => Math.hypot(v[0], v[1], v[2])) : null;
    return resultPreview.fields[femActiveField] ?? null;
  }, [resultPreview, femIsModal, femVectors, femActiveField]);
  const femRange = useMemo((): [number, number] => {
    if (!femValues?.length) return [0, 1];
    if (!femIsModal && femActiveField === "safety_factor") return [15, 0];
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of femValues) {
      if (v === null || !Number.isFinite(v)) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
    // Factor de seguridad: lo bajo es lo peligroso ⇒ escala invertida (rojo = mínimo).
    return !femIsModal && femActiveField === "safety_factor" ? [hi, lo] : [lo, hi];
  }, [femValues, femIsModal, femActiveField]);
  const femAutoScale = useMemo(() => {
    if (!resultPreview || !femVectors?.length) return 0;
    let m = 0;
    for (const v of femVectors) m = Math.max(m, Math.hypot(v[0], v[1], v[2]));
    return m > 0 ? ((femIsModal ? 0.08 : 0.05) * resultPreview.length) / m : 0;
  }, [resultPreview, femVectors, femIsModal]);
  const femBlock = fem.req ? blockingIssue(fem.req) : null;
  const legendFmt = (v: number) => {
    if (!femIsModal && femActiveField === "temperature") return tempC(v);
    if (!femIsModal && femActiveField === "heat_flux_magnitude") return fluxFmt(v);
    if (femIsModal || femActiveField === "safety_factor") return v.toFixed(2);
    if (femActiveField === "displacement_magnitude") return `${(v * 1e3).toPrecision(3)} mm`;
    return `${(v / 1e6).toPrecision(3)} MPa`;
  };

  // Ansys Fluent sobre la malla CFD abierta (si exportó `fluent`): caso, corrida y campos de pared.
  const cfdMeshId = !isFem && focus !== "solve" && run?.status === "ok" && run.run_id === runId && report?.kind !== "fem"
    && report?.files?.some((f) => f.format === "fluent") ? runId : null;
  const fluent = useFluentSolve(active, cfdMeshId);
  const [fluentView, setFluentView] = useState(false);
  const [wallField, setWallField] = useState<WallField>("pressure");
  const fluentOpen = !showResults && fluentView && cfdMeshId !== null && fluent.run?.status === "ok";
  const showFluent = fluentOpen && fluent.wall !== null;
  const wallActive: WallField = fluent.wall?.fields[wallField] ? wallField : WALL_FIELDS.find((f) => fluent.wall?.fields[f]) ?? "pressure";
  const wallValues = fluent.wall?.fields[wallActive] ?? null;
  const wallRange: [number, number] = fluent.wall?.ranges[wallActive] ?? [0, 1];
  const wallFmt = (v: number) => (wallActive === "pressure" || wallActive === "wall_shear" ? `${v.toPrecision(3)} Pa` : v.toPrecision(3));

  const fluidActive = !isFem && fluidPart !== null && cfdReq.geometry.path === fluidPart.path;
  const geometryText = fluidActive
    ? fluidPart.name
    : draftId
      ? t("cad.mesh.studio.fromDraft", { name: draftName ?? draftId })
      : geometryLabel(req.geometry.path);
  const unavailable = avail !== null && !avail.available;
  const exportBlocked = exportBlockedReason !== null;

  // ── Caso CFD: pasos, pantalla «Dominio» y su visor ─────────────────────────
  const cfdCase = !isFem && focus !== "solve";
  const cfdFlow = readFlow(cfdReq.domain.flow_direction);
  const cfdOrientation = cfdReq.domain.enclosure.orientation ?? "axis";
  const cfdMargins = {
    upstream: cfdReq.domain.enclosure.upstream,
    downstream: cfdReq.domain.enclosure.downstream,
    lateral: cfdReq.domain.enclosure.lateral,
  };
  const step: CfdStepId = cfdStep ?? (runId ? "mesh" : "domain");
  const domainStep = cfdCase && step === "domain";
  const cfdWarnings = domainWarnings({
    kind: cfdReq.domain.mode,
    engine,
    axis: cfdFlow.axis,
    v: flowVector(cfdFlow.axis, cfdFlow.alpha, cfdFlow.beta, cfdFlow.up),
    orientation: cfdOrientation,
  });
  const cfdPath = cfdReq.geometry.path;
  const cfdStlUnits = cfdReq.geometry.stl_units;
  // La longitud L del cuerpo se mide en el CAD con una inspección (sin mallar ni recinto).
  useEffect(() => {
    if (!active || !cfdCase || !cfdPath || measuredBody?.path === cfdPath) return;
    let cancelled = false;
    const probe = defaultMeshRequest(cfdPath);
    void inspectMeshDomain({ ...probe, geometry: { ...probe.geometry, stl_units: cfdStlUnits }, domain: { ...probe.domain, mode: "internal" } }).then((out) => {
      if (!cancelled && "domain" in out) setMeasuredBody({ path: cfdPath, domain: out.domain });
    });
    return () => {
      cancelled = true;
    };
  }, [active, cfdCase, cfdPath, cfdStlUnits, measuredBody?.path]);
  const body = report?.domain?.body_box ? report.domain : measuredBody?.path === cfdPath ? measuredBody.domain : null;
  const meshDisabled = busy || unavailable || (!draftId && !req.geometry.path) || (draftId !== undefined && exportBlocked);
  // Pantallas 3–5 (fase 6): contornos y física, ejecución y resultados. Con Fluent, la ejecución y sus
  // resultados siguen en su panel y en el visor de siempre.
  const nativeMeshId =
    !isFem && run?.status === "ok" && run.run_id === runId && report?.kind !== "fem" && report?.files?.some((f) => f.format === "fluent") ? runId : null;
  const solve = useCfdSolveStage({
    active: active && cfdCase,
    meshRunId: nativeMeshId,
    engine,
    bodyLength: body?.body_length ?? null,
    verdict: (report?.quality as MeshQuality | undefined)?.verdict ?? null,
    elementsByType: report?.elements?.by_type ?? null,
  });
  const openedRegistry = useRef("");
  const openNativeRun = solve.native.openRun;
  const selectFluentRun = fluent.selectRun;
  useEffect(() => {
    if (target.kind !== "mesh" || !target.solveRunId || !nativeMeshId || openedRegistry.current === target.solveRunId) return;
    openedRegistry.current = target.solveRunId;
    setEngine(target.solveEngine ?? "quasar"); setCfdStep("results");
    if (target.solveEngine === "fluent") void selectFluentRun(target.solveRunId);
    else openNativeRun(target.solveRunId);
  }, [target, nativeMeshId, selectFluentRun, openNativeRun]);
  const restoredStudyView = useRef("");
  const restoreActions = useRef({ applyView: solve.view.applyView, setQuantitative: solve.setQuantitative });
  useEffect(() => { restoreActions.current = { applyView: solve.view.applyView, setQuantitative: solve.setQuantitative }; });
  const restoreRunId = solve.native.run?.run_id;
  const restoreSurface = solve.native.surface;
  const restoreCatalogId = solve.native.catalog?.run_id;
  useEffect(() => {
    if (target.kind !== "mesh" || !target.solveViewId || !target.solveRunId ||
        restoreRunId !== target.solveRunId || !restoreSurface || restoreCatalogId !== target.solveRunId) return;
    const key = `${target.solveRunId}:${target.solveViewId}:${target.solveViewSnapshot?.revision ?? "current"}:${target.solveAnalysisId ?? ""}`;
    if (restoredStudyView.current === key) return;
    let cancelled = false;
    void Promise.all([
      target.solveViewSnapshot ? Promise.resolve(target.solveViewSnapshot) : getView(target.solveRunId, target.solveViewId),
      target.solveAnalysisId ? analysisApi<AnalysisDoc>(`/runs/${target.solveRunId}/analyses/${target.solveAnalysisId}`) : Promise.resolve(null),
    ]).then(([doc, analysisDoc]) => {
      if (!cancelled) {
        if (doc.dataset.run_id !== target.solveRunId || (doc.dataset.surface_sha256 && doc.dataset.surface_sha256 !== restoreSurface.index.sha256)) {
          throw new Error("La vista del estudio pertenece a otro dataset / study view belongs to a different dataset");
        }
        const warnings = restoreActions.current.applyView(doc);
        restoreActions.current.setQuantitative({ selected: analysisDoc, viewError: warnings.length ? warnings.join(" · ") : null });
        restoredStudyView.current = key;
      }
    }).catch(e => {
      if (!cancelled) { restoredStudyView.current = key; restoreActions.current.setQuantitative({ viewError: String(e) }); }
    });
    return () => { cancelled = true; };
  }, [target, restoreRunId, restoreSurface, restoreCatalogId]);
  const solveInspector = cfdCase && isSolveStep(step);
  const solveViewer = solveInspector && (engine === "quasar" || step === "physics");
  const caseSteps = buildCaseSteps(
    {
      active: step,
      geometry: draftId || cfdPath ? geometryText : null,
      domainSummary: domainSummary(cfdReq.domain.mode, cfdFlow, { external: t("cad.cfd.domain.external"), internal: t("cad.cfd.domain.internal") }),
      domainWarnings: cfdWarnings.filter((w) => w.tone !== "info").length,
      mesh: {
        status: busy ? "running" : run?.status === "ok" && report ? "ok" : run?.status === "error" ? "error" : "none",
        cells: report?.elements?.total ?? null,
        verdict: (report?.quality as MeshQuality | undefined)?.verdict ?? null,
      },
      solve: solve.steps,
    },
    t,
  );
  const applyTemplate = (tp: CfdTemplate) => {
    setCfdReq((r) => applyDomain(r, { kind: tp.kind, flow: readFlow(r.domain.flow_direction), orientation: r.domain.enclosure.orientation ?? "axis", margins: tp.margins }));
    setCfdStep("domain");
  };
  // ── Pantalla 2: extraer el volumen de fluido ──────────────────────────────
  const extractOpen = domainStep && extracting;
  const extractSource = fluidActive ? fluidPart.source : cfdReq.geometry.path;
  const fluidEx = useFluidExtract({
    active: active && extractOpen,
    source: { path: extractSource || null, draftId: extractSource ? undefined : draftId },
    flowDirection: cfdFlow.axis,
  });
  const setExtractAxis = (axis: typeof cfdFlow.axis) =>
    setCfdReq((r) => applyDomain(r, { kind: "internal", flow: { axis, alpha: 0, beta: 0 }, orientation: cfdOrientation, margins: cfdMargins }));
  const onFluidCreated = (res: FluidExtractResult) => {
    if (!res.part) return;
    const part = res.part;
    const counts = roleCounts(res.mouths, {});
    const names = res.named_selections.map((n) => n.name);
    setFluidPart({ name: part.name, path: part.path, source: extractSource, inlet: counts.inlet, outlet: counts.outlet, selections: names });
    // La pieza nueva se malla en interno; sus tapas son las selecciones inlet / outlet (las anteriores
    // con el mismo nombre se sustituyen).
    setCfdReq((r) => ({
      ...r,
      geometry: { ...r.geometry, path: part.path, cad_invocation_id: null },
      named_selections: [...r.named_selections.filter((n) => !names.includes(n.name)), ...res.named_selections],
    }));
    setExtracting(false);
    setPicking(false);
  };
  const leaveExtract = () => {
    setExtracting(false);
    setPicking(false);
    if (fluidActive) {
      const drop = fluidPart.selections;
      setCfdReq((r) => ({ ...r, geometry: { ...r.geometry, path: draftId ? "" : fluidPart.source }, named_selections: r.named_selections.filter((n) => !drop.includes(n.name)) }));
      setFluidPart(null);
    }
    setCfdReq((r) => applyDomain(r, { kind: "external", flow: readFlow(r.domain.flow_direction), orientation: cfdOrientation, margins: cfdMargins }));
  };
  const fluidSummary = fluidActive ? t("cad.cfd.extract.fluidPart", { name: fluidPart.name, inlet: fluidPart.inlet, outlet: fluidPart.outlet }) : null;
  const since = phase.kind === "exporting" || phase.kind === "running" ? phase.since : null;
  const elapsed = since !== null ? Math.max(0, Math.round((now - since) / 1000)) : 0;
  // Etapa del worker (sólo la trae la corrida viva; la de una corrida anterior ya no es «running»).
  const stageLabel = run?.status === "running" && run.run_id === runId ? meshStageLabel(run.stage, t) : null;

  if (turbo && !isFem) return <TurboWorkspace part={geometryText} onBack={() => setTurbo(false)} />;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-3 px-4 py-2.5" style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
        {!embedded && onBack ? (
          <button type="button" onClick={onBack} className={BUTTON} style={ghostStyle}>
            <ArrowLeft size={14} aria-hidden="true" />
            {t("cad.mesh.studio.back")}
          </button>
        ) : null}
        {focus === "solve" ? (
          <Activity size={16} color="#F59E0B" aria-hidden="true" />
        ) : (
          <Layers size={16} color="var(--electric)" aria-hidden="true" />
        )}
        <span style={{ fontFamily: "var(--quasar-font-display)", fontSize: embedded ? "14px" : "16px", fontWeight: 600, color: "var(--ink-primary)" }}>
          {focus === "solve" ? t("cad.solve.title") : isFem ? t("cad.mesh.fem.title") : t("cad.mesh.studio.title")}
        </span>
        {focus === "solve" ? null : (
        <div className="flex gap-1" role="group" aria-label={t("cad.mesh.fem.analysis")}>
          {(["cfd", "fem"] as const).map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={analysis === a}
              disabled={busy}
              onClick={() => setAnalysis(a)}
              className="rounded-full px-3 py-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:opacity-50"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "12px",
                color: analysis === a ? "var(--ink-primary)" : "var(--ink-muted)",
                background: analysis === a ? "rgba(58,160,255,0.10)" : "var(--surface-2)",
                border: `1px solid ${analysis === a ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
                cursor: busy ? "not-allowed" : "pointer",
              }}
            >
              {t(`cad.mesh.fem.analysis_${a}`)}
            </button>
          ))}
        </div>
        )}
        {cfdCase ? (
          <CfdWorkspaceHeader part={draftId || cfdPath ? geometryText : null} engine={engine} onEngine={setEngine} disabled={busy} />
        ) : (
          <span className="truncate" style={{ ...monoStyle, fontSize: "12px" }} title={req.geometry.path}>
            {geometryText}
          </span>
        )}
        <span className="flex-1" />
        {runId ? (
          <button type="button" onClick={() => openInCad({ kind: "mdao", meshRunId: runId })} className={BUTTON} style={{ ...ghostStyle, color: "var(--ink-primary)" }}>
            {t("mdao.aero.tab")}
          </button>
        ) : null}
        {runId ? <Badge tone="dim">{runId}</Badge> : null}
        {avail?.available ? <Badge tone="ok">{`Gmsh ${avail.gmsh_version ?? ""}`}</Badge> : null}
      </header>

      <StudioBody
        cfd={cfdCase}
        steps={
          <div className="flex flex-col gap-4"><CfdCaseSteps
            steps={caseSteps}
            active={step}
            onSelect={setCfdStep}
            template={matchTemplate(cfdReq.domain.mode, cfdMargins)}
            onTemplate={applyTemplate}
            disabled={busy}
          /><CfdRunRegistry /></div>
        }
      >
        {/* Configuración + QUO (en el caso CFD, el inspector de la derecha) */}
        <aside
          className={`flex min-h-0 shrink-0 flex-col gap-3 overflow-y-auto p-3 ${cfdCase ? "w-full lg:w-[400px]" : ""}`}
          style={{ width: cfdCase ? undefined : 400, borderRight: "1px solid rgba(255,255,255,0.08)", ...(cfdCase ? cfdSlot("inspector") : null) }}
        >
          {unavailable ? (
            <Notice tone="err">
              {t("cad.mesh.studio.unavailable", { reason: avail?.reason ?? "—" })}
              {avail?.remedy ? `\n${avail.remedy}` : ""}
            </Notice>
          ) : null}
          {focus === "solve" ? null : (
            <>
              {isFem ? (
                <FemSetupForm value={femReq} onChange={setFemReq} disabled={busy} />
              ) : solveInspector ? (
                <CfdSolveInspector
                  stage={solve}
                  step={step as SolveStep}
                  onStep={setCfdStep}
                  fluentSlot={
                    cfdMeshId && fluent.req ? (
                      <FluentSolvePanel
                        fluent={fluent}
                        meshMode={report?.domain?.mode === "internal" ? "internal" : "external"}
                        flowDirection={typeof cfdReq.domain.flow_direction === "string" ? cfdReq.domain.flow_direction : fmtVec(specVector(cfdReq.domain.flow_direction))}
                        onShowResults={() => setFluentView(true)}
                      />
                    ) : null
                  }
                  fluentCoefficients={fluent.run?.status === "ok" && fluent.run.summary ? { cd: fluent.run.summary.cd, cl: fluent.run.summary.cl } : null}
                  onCompareFluent={() => setEngine("fluent")}
                />
              ) : extractOpen ? (
                <CfdExtractInspector
                  ex={fluidEx}
                  flowAxis={cfdFlow.axis}
                  onFlowAxis={setExtractAxis}
                  picking={picking}
                  onPicking={setPicking}
                  partName={draftId && !extractSource ? (draftName ?? draftId) : geometryLabel(extractSource)}
                  disabled={busy}
                  onBack={leaveExtract}
                  onCreated={onFluidCreated}
                />
              ) : domainStep ? (
                <CfdDomainInspector
                  req={cfdReq}
                  onChange={setCfdReq}
                  engine={engine}
                  bodyLength={body?.body_length ?? null}
                  onInternal={() => setExtracting(true)}
                  onTurbo={() => setTurbo(true)}
                  fluidPart={fluidSummary}
                  disabled={busy}
                  meshDisabled={meshDisabled}
                  meshTitle={draftId && exportBlockedReason ? exportBlockedReason : undefined}
                  onMesh={() => {
                    setCfdStep("mesh");
                    void startMesh();
                  }}
                />
              ) : (
                <MeshSetupForm
                  value={cfdReq}
                  onChange={setCfdReq}
                  disabled={busy}
                  bodyLength={report?.domain?.body_length ?? null}
                  domainSlot={cfdCase ? null : undefined}
                />
              )}
              {domainStep || solveInspector ? null : (
              <button
                type="button"
                onClick={() => void startMesh()}
                disabled={busy || unavailable || (!draftId && !req.geometry.path) || (draftId !== undefined && exportBlocked)}
                title={draftId && exportBlockedReason ? exportBlockedReason : undefined}
                className={`${BUTTON} justify-center`}
                style={{ ...ctaStyle, height: 36 }}
              >
                {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Layers size={14} aria-hidden="true" />}
                {draftId ? t("cad.mesh.studio.exportAndMesh") : t("cad.mesh.studio.mesh")}
              </button>
              )}
              {draftId && exportBlockedReason ? (
                <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{exportBlockedReason}</span>
              ) : null}
              {focus === "mesh" && isFem && femMeshReady ? (
                <FemNamingPanel
                  selections={namedSelections}
                  onChange={setNamedSelections}
                  draftFaces={currentNaming?.faces ?? []}
                  marking={currentNaming !== null}
                  onToggleMarking={() => {
                    setHighlight([]);
                    setShowSection(false);
                    setNaming(currentNaming ? null : { meshId: solveMeshId, faces: [] });
                  }}
                  onHighlight={(faces) => {
                    setNaming(null);
                    setHighlight(faces);
                    setHidden((h) => ({ ...h, ...Object.fromEntries(faces.map((f) => [f, false])) }));
                  }}
                  bodies={femBodies}
                  aliases={sectionAliases}
                  onAliases={setSectionAliases}
                />
              ) : null}
              {cfdMeshId && fluent.req && !solveInspector ? (
                <FluentSolvePanel
                  fluent={fluent}
                  meshMode={report?.domain?.mode === "internal" ? "internal" : "external"}
                  flowDirection={typeof cfdReq.domain.flow_direction === "string" ? cfdReq.domain.flow_direction : fmtVec(specVector(cfdReq.domain.flow_direction))}
                  onShowResults={() => setFluentView(true)}
                />
              ) : null}
              {focus === "mesh" && isFem && femMeshReady && onFocusSolve ? (
                <button
                  type="button"
                  onClick={onFocusSolve}
                  className={`${BUTTON} justify-center`}
                  style={{ ...ghostStyle, height: 34, color: "var(--ink-primary)", borderColor: "rgba(245,158,11,0.55)" }}
                >
                  <Activity size={14} color="#F59E0B" aria-hidden="true" />
                  {t("cad.solve.simulateMesh")}
                </button>
              ) : null}
            </>
          )}

          {focus === "solve" && !femMeshReady ? (
            <section className="flex flex-col gap-3 rounded-xl p-3" style={{ background: "var(--surface-1)", border: "1px solid rgba(245,158,11,0.30)" }}>
              <span style={{ ...monoStyle, fontSize: "12px", lineHeight: 1.55 }}>
                {busy ? t("cad.solve.meshInProgress") : t("cad.solve.needsMesh")}
              </span>
              {onFocusMesh ? (
                <button type="button" onClick={onFocusMesh} className={`${BUTTON} justify-center`} style={{ ...ghostStyle, height: 34, color: "var(--ink-primary)" }}>
                  <Layers size={14} aria-hidden="true" />
                  {t("cad.solve.goToMesh")}
                </button>
              ) : null}
            </section>
          ) : null}

          {focus !== "mesh" && isFem && fem.req && femMeshReady ? (
            <section className="flex flex-col gap-3 rounded-xl p-3" style={{ background: "var(--surface-1)", border: "1px solid rgba(245,158,11,0.30)" }}>
              <div className="flex items-center gap-2">
                <Activity size={14} color="#F59E0B" aria-hidden="true" />
                <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t("cad.solve.title")}</span>
              </div>
              <FemWorkspacePanel fem={fem} onResults={() => setView("results")} onDraft={() => setView("mesh")}
                onCaseSaved={(saved) => {
                  // Un caso nuevo (borrador guardado o copia) hereda los criterios que se están viendo.
                  const key = criteriaKey(saved.case_id, solveMeshId);
                  if (key && key !== criteriaStoreKey) saveCriteria(key, criteria);
                }} />
              {fem.report?.kind === "static" ? <FemInspectionPanel inspection={inspection} onResults={() => setView("results")} /> : null}
              <FemSolvePanel
                value={fem.req}
                onChange={(next) => {
                  fem.setReq(next);
                  setView("mesh");
                  setSelection({ meshId: solveMeshId, group: currentSelection?.group ?? null });
                }}
                bodyGroups={femBodies}
                faceGroups={femFaceGroups ?? []}
                library={fem.library}
                disabled={fem.running}
                onSelectGroup={selectGroup}
                thermalRuns={thermalRuns}
                staticRuns={staticRuns}
                onPickCondition={(kind, index) => pickTarget({ kind, index })}
                picking={currentSelection?.pick && currentSelection.pick !== "origin" ? currentSelection.pick : null}
                onStopPick={() => setSelection({ meshId: solveMeshId, group: null })}
                selections={namedSelections}
                sectionAliases={sectionAliases}
                onPickOrigin={() => pickTarget("origin")}
                onEditFaces={onFocusMesh}
                hasIndividualFaces={!!report?.selectable_faces?.length}
              />
              <FemCriteriaPanel criteria={criteria} onChange={setCriteria} analysis={fem.req.analysis.type} disabled={fem.running} />
              {fem.modified ? <Notice tone="warn">{t("cad.solve.modified")}
                <button type="button" className={BUTTON} style={ghostStyle} onClick={() => fem.setReq(fem.solvedRequest)}>
                  {t("cad.solve.restoreCase")}
                </button>
              </Notice> : null}
              {femBlock ? <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{t(femBlock)}</span> : null}
              <button
                type="button"
                onClick={() => {
                  setView("results");
                  void fem.solve();
                }}
                disabled={fem.running || femBlock !== null}
                className={`${BUTTON} justify-center`}
                style={{ ...ctaStyle, height: 36, background: "#F59E0B", borderColor: "#F59E0B" }}
              >
                {fem.running ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Activity size={14} aria-hidden="true" />}
                {t("cad.solve.solve")}
              </button>
              {fem.running ? (
                <div className="flex flex-col gap-1">
                  <span style={{ ...monoStyle, fontSize: "11px" }}>{t("cad.solve.running", { stage: fem.run?.stage ?? "—" })}</span>
                  <ProgressBar value={fem.run?.progress ?? 0} />
                  <button type="button" className={BUTTON} style={ghostStyle} onClick={() => void fem.cancel()}>{t("cad.solve.cancel")}</button>
                </div>
              ) : null}
              {fem.error ? <Notice tone="err">{fem.error}</Notice> : null}
              {fem.run && ["error", "interrupted", "cancelled"].includes(fem.run.status) ? (
                <Notice tone="err">{t("cad.solve.failed", { code: fem.run.error?.code ?? "—", message: fem.run.error?.message ?? "—" })}</Notice>
              ) : null}
            </section>
          ) : null}

          <section className="flex flex-col gap-2 rounded-xl p-3" style={{ background: "var(--surface-1)", border: "1px solid rgba(58,160,255,0.25)" }}>
            <div className="flex items-center gap-2">
              <Sparkles size={14} color="var(--electric-bright)" aria-hidden="true" />
              <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t("cad.mesh.quo.title")}</span>
            </div>
            <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 }}>{t("cad.mesh.quo.hint")}</span>
            <div className="flex flex-wrap gap-1.5">
              {(["setup", "review", "fix"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => void sendToQuo(t(isFem ? `cad.mesh.fem.quick.${k}.prompt` : `cad.mesh.quo.quick.${k}.prompt`))}
                  disabled={k !== "setup" && !report}
                  className="rounded-full px-2.5 py-1 disabled:opacity-40"
                  style={{ ...ghostStyle, fontSize: "11px" }}
                >
                  {t(`cad.mesh.quo.quick.${k}.label`)}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <textarea
                value={ask}
                onChange={(e) => setAsk(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void sendToQuo(ask);
                  }
                }}
                rows={2}
                placeholder={t("cad.mesh.quo.placeholder")}
                className="flex-1 resize-none rounded-md px-2 py-1.5"
                style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12.5px", color: "var(--ink-primary)", background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.10)" }}
              />
              <button
                type="button"
                onClick={() => void sendToQuo(ask)}
                disabled={!ask.trim()}
                aria-label={t("cad.mesh.quo.send")}
                className="flex w-9 items-center justify-center rounded-md disabled:opacity-40"
                style={{ background: "var(--electric)", color: "var(--surface-0)", border: "none" }}
              >
                <Send size={14} aria-hidden="true" />
              </button>
            </div>
            {sentAt !== null ? (
              <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{t(focus === "solve" ? "cad.solve.quoConfirmHint" : "cad.mesh.quo.confirmHint")}</span>
            ) : null}
            {quoNotice ? <Badge tone="ok">{quoNotice}</Badge> : null}
            {reply ? (
              <div
                className="max-h-64 overflow-y-auto rounded-md px-3 py-2"
                style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12.5px", lineHeight: 1.55, color: "var(--ink-muted)", background: "var(--surface-0)", whiteSpace: "pre-wrap" }}
              >
                {reply.content}
              </div>
            ) : null}
          </section>
        </aside>

        {/* Visor + resultados */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col" style={cfdCase ? cfdSlot("viewer") : undefined}>
          {solveViewer ? (
            <CfdSolveViewer stage={solve} step={step as SolveStep} active={active} preview={preview} />
          ) : (
          <>
          <div className="relative min-h-0" style={{ flex: "3 1 0" }}>
            {extractOpen ? (
              <CfdExtractViewer
                active={active}
                result={fluidEx.result}
                roles={fluidEx.roles}
                picking={picking}
                onPick={(face) => fluidEx.addFaces([face])}
              />
            ) : domainStep ? (
              <CfdDomainViewer
                active={active}
                kind={cfdReq.domain.mode}
                flow={cfdFlow}
                orientation={cfdOrientation}
                margins={cfdMargins}
                bodyBox={body?.body_box ?? null}
                bodyLength={body?.body_length ?? null}
                reference={solve.native.form.reference}
              />
            ) : showResults && resultPreview ? (
              <FemResultViewer
                active={active}
                preview={resultPreview}
                values={femValues}
                range={femRange}
                vectors={femVectors}
                scale={femAutoScale * scaleMult}
                animate={femIsModal && animate}
                showUndeformed={ghost}
                pins={femPins}
                onProbe={inspection.picking && !femIsModal && !femIsThermal ? (point, reference) => void inspection.inspect(point, undefined, reference) : undefined}
              />
            ) : showFluent && fluent.wall ? (
              <FemResultViewer
                active={active}
                preview={fluent.wall as unknown as FemPreview}
                values={wallValues}
                range={wallRange}
                vectors={null}
                scale={0}
                animate={false}
                showUndeformed={false}
              />
            ) : preview ? (
              <MeshPreview
                active={active}
                preview={preview}
                section={section}
                showSection={currentSelection?.pick || currentNaming ? false : showSection}
                hidden={hidden}
                colors={colors}
                worst={worst}
                meshRunId={report?.kind !== "fem" ? runId : null}
                meshGeneration={report?.entity_map?.generation}
                showWorst={showWorst}
                selectedGroups={litGroups}
                onPick={solveMeshId && (focus !== "mesh" || currentNaming) && !fem.running ? pickFace : undefined}
                rotation={focus !== "mesh" ? spinAxis : null}
                diagnosticBounds={!fem.modified ? fem.run?.error?.components?.map((c) => c.bounds_m) : undefined}
                conditions={focus !== "mesh" && femMeshReady ? conditionSet : null}
                showConditions={showConditions}
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                {busy ? (
                  <>
                    <span style={{ ...monoStyle, fontSize: "13px", color: "var(--ink-primary)" }}>
                      {phase.kind === "exporting"
                        ? t("cad.mesh.studio.exporting", { s: elapsed })
                        : stageLabel
                          ? t("cad.mesh.studio.meshingStage", { stage: stageLabel, s: elapsed })
                          : t("cad.mesh.studio.meshing", { s: elapsed })}
                    </span>
                    <div className="w-64">
                      <ProgressBar value={Math.min(0.95, elapsed / 60)} />
                    </div>
                  </>
                ) : phase.kind === "error" ? (
                  <Notice tone="err">{phase.message}</Notice>
                ) : isInterruptedRun(run) ? (
                  <>
                    <Notice tone="err">{t("cad.mesh.studio.interrupted")}</Notice>
                    <button
                      type="button"
                      onClick={() => void startMesh()}
                      disabled={unavailable || (!draftId && !req.geometry.path) || (draftId !== undefined && exportBlocked)}
                      className={BUTTON}
                      style={ghostStyle}
                    >
                      <Layers size={14} aria-hidden="true" />
                      {t("cad.mesh.studio.remesh")}
                    </button>
                  </>
                ) : run?.status === "error" ? (
                  <Notice tone="err">
                    {t("cad.mesh.studio.runFailed", { code: run.error?.code ?? "—", message: run.error?.message ?? "—" })}
                  </Notice>
                ) : (
                  <span className="max-w-md" style={{ ...monoStyle, fontSize: "12.5px", lineHeight: 1.6 }}>
                    {isFem ? t("cad.mesh.fem.emptyViewer") : t("cad.mesh.studio.emptyViewer")}
                  </span>
                )}
              </div>
            )}
            {!showResults && (currentSelection?.pick || currentNaming) ? (
              <div role="status" className="absolute bottom-3 left-3 right-3 flex items-center gap-2 rounded-md px-3 py-2"
                style={{ ...monoStyle, fontSize: "12px", background: "var(--surface-1)", border: "1px solid var(--electric)" }}>
                <span className="flex-1">{currentNaming
                  ? t("cad.solve.nameSelected", { n: currentNaming.faces.length })
                  : currentSelection?.pick === "origin" ? t("cad.solve.pickOriginHint")
                  : t("cad.solve.pickMultiBar", { n: pickedFaces.length })}</span>
                <button type="button" style={ghostStyle}
                  onClick={() => (currentNaming ? setNaming(null) : setSelection({ meshId: solveMeshId, group: null }))}>
                  {t(currentNaming || currentSelection?.pick === "origin" ? "cad.solve.cancelPick" : "cad.solve.pickDone")}
                </button>
              </div>
            ) : null}
            {showResults && resultPreview ? (
              <>
                <div className="absolute left-3 top-3 flex flex-wrap items-center gap-2 rounded-md px-2 py-1.5" style={{ background: "rgba(11,15,20,0.8)" }}>
                  {femIsModal ? (
                    <select aria-label={t("cad.solve.mode")} value={modeIdx} onChange={(e) => setModeIdx(Number(e.target.value))} style={fieldSelect}>
                      {(resultPreview.modes ?? []).map((m, i) => (
                        <option key={m.mode} value={i}>
                          {m.frequency_hz === undefined && m.load_factor !== undefined
                            ? t("cad.solve.bucklingOption", { n: m.mode, l: m.load_factor.toPrecision(4) })
                            : t("cad.solve.modeOption", { n: m.mode, f: (m.frequency_hz ?? 0).toPrecision(4) })}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select aria-label={t("cad.solve.field")} value={femActiveField} onChange={(e) => setField(e.target.value as FemField)} style={fieldSelect}>
                      {FEM_FIELDS.filter((f) => resultPreview?.fields[f]).map((f) => (
                        <option key={f} value={f}>{t(`cad.solve.field_${f}`)}</option>
                      ))}
                    </select>
                  )}
                  {femIsThermal ? null : (
                    <label className="flex items-center gap-1.5" style={{ ...monoStyle, fontSize: "11px" }}>
                      {t("cad.solve.scale", { k: (femAutoScale * scaleMult).toPrecision(3) })}
                      <input
                        type="range"
                        min={0}
                        max={3}
                        step={0.1}
                        value={scaleMult}
                        onChange={(e) => setScaleMult(Number(e.target.value))}
                        aria-label={t("cad.solve.scaleLabel")}
                      />
                    </label>
                  )}
                  {femIsModal ? (
                    <button type="button" aria-pressed={animate} onClick={() => setAnimate((v) => !v)} className={BUTTON} style={{ ...ghostStyle, height: 26 }}>
                      {t("cad.solve.animate")}
                    </button>
                  ) : null}
                  {femIsThermal ? null : (
                    <button type="button" aria-pressed={ghost} onClick={() => setGhost((v) => !v)} className={BUTTON} style={{ ...ghostStyle, height: 26 }}>
                      {t("cad.solve.undeformed")}
                    </button>
                  )}
                  <button type="button" onClick={() => setView("mesh")} className={BUTTON} style={{ ...ghostStyle, height: 26 }}>
                    <Layers size={12} aria-hidden="true" />
                    {t("cad.solve.showMesh")}
                  </button>
                  {resultPreview.decimated ? <Badge tone="dim">{t("cad.mesh.studio.decimated")}</Badge> : null}
                  {!femIsModal && femActiveField === "safety_factor" ? <Badge tone="dim">{t("cad.solve.safetyLegend")}</Badge> : null}
                </div>
                <div className="absolute right-3 top-3 flex items-stretch gap-2 rounded-md px-2 py-2" style={{ background: "rgba(11,15,20,0.8)" }}>
                  <div style={{ width: 12, height: 180, borderRadius: 3, background: COLORMAP_CSS }} aria-hidden="true" />
                  <div className="flex flex-col justify-between" style={{ ...monoStyle, fontSize: "11px" }}>
                    <span>{legendFmt(femRange[1])}</span>
                    <span>{legendFmt((femRange[0] + femRange[1]) / 2)}</span>
                    <span>{legendFmt(femRange[0])}</span>
                  </div>
                </div>
              </>
            ) : showFluent && fluent.wall ? (
              <>
                <div className="absolute left-3 top-3 flex flex-wrap items-center gap-2 rounded-md px-2 py-1.5" style={{ background: "rgba(11,15,20,0.8)" }}>
                  <select aria-label={t("cad.fluent.field")} value={wallActive} onChange={(e) => setWallField(e.target.value as WallField)} style={fieldSelect}>
                    {WALL_FIELDS.filter((f) => fluent.wall?.fields[f]).map((f) => (
                      <option key={f} value={f}>{t(`cad.fluent.field_${f}`)}</option>
                    ))}
                  </select>
                  <button type="button" onClick={() => setFluentView(false)} className={BUTTON} style={{ ...ghostStyle, height: 26 }}>
                    <Layers size={12} aria-hidden="true" />
                    {t("cad.solve.showMesh")}
                  </button>
                </div>
                <div className="absolute right-3 top-3 flex items-stretch gap-2 rounded-md px-2 py-2" style={{ background: "rgba(11,15,20,0.8)" }}>
                  <div style={{ width: 12, height: 180, borderRadius: 3, background: COLORMAP_CSS }} aria-hidden="true" />
                  <div className="flex flex-col justify-between" style={{ ...monoStyle, fontSize: "11px" }}>
                    <span>{wallFmt(wallRange[1])}</span>
                    <span>{wallFmt((wallRange[0] + wallRange[1]) / 2)}</span>
                    <span>{wallFmt(wallRange[0])}</span>
                  </div>
                </div>
              </>
            ) : preview ? (
              <div className="absolute left-3 top-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={showSection}
                  onClick={() => setShowSection((v) => !v)}
                  className={BUTTON}
                  style={{ ...ghostStyle, background: showSection ? "rgba(58,160,255,0.14)" : "rgba(11,15,20,0.75)", color: "var(--ink-primary)" }}
                  title={section ? t("cad.mesh.studio.sectionTitle", { axis: section.axis, v: section.value.toPrecision(4) }) : undefined}
                >
                  <Layers size={13} aria-hidden="true" />
                  {t("cad.mesh.studio.section")}
                </button>
                <button
                  type="button"
                  aria-pressed={showWorst}
                  onClick={() => setShowWorst((v) => !v)}
                  className={BUTTON}
                  style={{ ...ghostStyle, background: showWorst ? "rgba(239,68,68,0.14)" : "rgba(11,15,20,0.75)", color: "var(--ink-primary)" }}
                >
                  <Target size={13} aria-hidden="true" />
                  {t("cad.mesh.studio.worst")}
                </button>
                {focus !== "mesh" && femMeshReady && conditionSet ? (
                  <button
                    type="button"
                    aria-pressed={showConditions}
                    onClick={() => setShowConditions((v) => !v)}
                    className={BUTTON}
                    style={{ ...ghostStyle, background: showConditions ? "rgba(58,160,255,0.14)" : "rgba(11,15,20,0.75)", color: "var(--ink-primary)" }}
                    title={t("cad.solve.glyphsTitle")}
                  >
                    <Move3d size={13} aria-hidden="true" />
                    {t("cad.solve.glyphs")}
                  </button>
                ) : null}
                {preview.decimated ? <Badge tone="dim">{t("cad.mesh.studio.decimated")}</Badge> : null}
                {cfdMeshId && fluent.run?.status === "ok" ? (
                  <button
                    type="button"
                    aria-pressed={fluentOpen}
                    onClick={() => setFluentView((v) => !v)}
                    className={BUTTON}
                    style={{ ...ghostStyle, background: "rgba(34,211,238,0.14)", color: "var(--ink-primary)" }}
                  >
                    <Activity size={13} aria-hidden="true" />
                    {t(fluentOpen ? "cad.fluent.showMeshReport" : "cad.fluent.showResults")}
                  </button>
                ) : null}
                {resultPreview && fem.report && (focus !== "mesh" || onFocusSolve) ? (
                  <button
                    type="button"
                    onClick={() => {
                      setView("results");
                      if (focus === "mesh") onFocusSolve?.();
                    }}
                    className={BUTTON}
                    style={{ ...ghostStyle, background: "rgba(245,158,11,0.14)", color: "var(--ink-primary)" }}
                  >
                    <Activity size={13} aria-hidden="true" />
                    {t("cad.solve.showResults")}{fem.modified ? ` · ${t("cad.solve.modifiedShort")}` : ""}
                  </button>
                ) : null}
              </div>
            ) : null}
            {!showResults && preview && focus !== "mesh" && femMeshReady && showConditions && glyphKinds.length ? (
              <div className="absolute bottom-3 right-3 flex flex-col gap-1 rounded-md px-3 py-1.5" style={{ background: "rgba(11,15,20,0.8)" }}
                role="group" aria-label={t("cad.solve.glyphLegend")}>
                {glyphKinds.map((k) => (
                  <span key={k} style={{ ...monoStyle, fontSize: "11px" }}>
                    <span style={{ color: `var(${GLYPH_TOKENS[k][0]})` }}>■</span> {t(`cad.solve.glyph_${k}`)}
                  </span>
                ))}
              </div>
            ) : null}
            {!showResults && !showFluent && preview && showSection ? (
              <div className="absolute bottom-3 left-3 flex gap-3 rounded-md px-3 py-1.5" style={{ background: "rgba(11,15,20,0.8)" }}>
                {report?.kind === "fem" ? null : (
                  <span style={{ ...monoStyle, fontSize: "11px" }}>
                    <span style={{ color: "#22D3EE" }}>■</span> {t("cad.mesh.cell.wedge")}
                  </span>
                )}
                <span style={{ ...monoStyle, fontSize: "11px" }}>
                  <span style={{ color: "#7A8797" }}>■</span> {t("cad.mesh.cell.tetra")}
                </span>
              </div>
            ) : null}
          </div>
          {showResults && fem.report && fem.runId ? (
            <div className="min-h-0 overflow-y-auto p-3" style={{ flex: "2 1 0", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
              <FemResultsSummary runId={fem.runId} report={fem.report} criteria={criteria} />
            </div>
          ) : fluentOpen && fluent.run ? (
            <div className="min-h-0 overflow-y-auto p-3" style={{ flex: "2 1 0", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
              <FluentResults run={fluent.run} report={fluent.report} residuals={fluent.residuals} criterion={fluent.req?.residual_criterion} />
            </div>
          ) : report && runId ? (
            <div className="min-h-0 overflow-y-auto p-3" style={{ flex: "2 1 0", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
              <MeshResults
                runId={runId}
                report={report}
                colors={colors}
                hidden={hidden}
                onToggle={(name) => setHidden((h) => ({ ...h, [name]: !h[name] }))}
              />
            </div>
          ) : null}
          </>
          )}
        </div>
      </StudioBody>
    </div>
  );
}

export default MeshStudio;
