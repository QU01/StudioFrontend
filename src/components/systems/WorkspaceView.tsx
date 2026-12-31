"use client";

// Espacio de trabajo de una baseline (fase 17, UI-SPEC §S4, D-336, D-346).
//
// Una versión exacta `name@version`: cabecera con «← Catálogo» y selector de versión, rail de
// gates con la campaña evaluada, pestañas y, debajo, árbol de producto + panel de la pestaña.
//
// - Carga en paralelo la versión, el catálogo (para el selector de versión) y las campañas.
// - Veredicto: `evaluateVerdict(name, version, evaluatedCampaignId)` cada vez que cambia la
//   campaña evaluada (`null` = automático, elige el servidor). La misma respuesta gobierna los
//   gates G3–G6, el estado de los nodos y el de los requisitos (D-346); G1 y G2 no dependen de ella.
// - Campaña viva: si hay una `en_cola`/`en_marcha` de esta versión, una lectura del monitor con
//   `limite: 1` al montar y en cada cambio de pestaña, sin intervalo (T-17-19).
// - Selección de nodo compartida entre Requisitos, Interfaces y Presupuestos; por defecto la raíz.
// - Tras cada veredicto automático listo, se guarda su resumen con la misma clave que usa el
//   catálogo, para que su chip de aprobación salga ya resuelto al volver.
// - Esquema 1.1 (fase 19, SYS-40, SYS-41): una baseline 1.1 tiene además Necesidades y Decisiones; una
//   1.0 conserva sus cinco pestañas (D-396). Con esas pestañas pedidas en una 1.0 se ve Requisitos.
// - Firma (17-10, D-347): el rail abre `SignBaselineDialog` con el veredicto listo; tras aprobar
//   se reevalúa con la misma campaña y el rail pinta la aprobación que devuelve el servidor.
// - Esquema 2.0 (fase 20, SYS-44..46, D-414): nueve pestañas con «Misión y ConOps» y «Validación»; la
//   matriz es `verdict.validacion`, la misma evaluación que decide G6 en el rail. Registrar o revocar
//   una validación recalcula el veredicto y resalta la fila 2 s. Una 1.1 conserva sus siete pestañas
//   y una 1.0 sus cinco, sin ningún control de esta fase.
// - Fase 21 (SYS-48..50): una 2.0 suma la décima pestaña «Arquitectura» tras «Requisitos» (sólo lectura:
//   diagrama de flujo funcional + matriz de asignación + cobertura G2 + trazado). Requisitos y las causas
//   de G2 llegan a ella enfocando la función o el componente (`archFocus`). 1.0 y 1.1 no cambian.
// - Fase 22 (SYS-54): en una 2.0, Interfaces apila el diagrama de bloques interno, el catálogo de
//   interfaces (residuales completos de la última iteración cerrada vía `readCampaignIteration`) y la N2.
//   1.0 y 1.1 siguen con sólo la N2.
// - Fase 25 (SYS-64): una 2.0 suma la pestaña «Gestión técnica» tras «Trazabilidad» (`ManagementView`: solicitudes
//   y órdenes de cambio con su tramitación humana). 1.0 y 1.1 no cambian. Desde 25-18 la pestaña recibe
//   `onEditOrderDraft` (abre la autoría sobre el borrador de una orden) y `managementFocus` (orden o registro
//   que se abre al llegar desde la autoría). Desde 25-22, «Abrir en Seguimiento» de un RID (rail de gates y
//   panel de causas) abre la pestaña en «Seguimiento» con el RID resaltado, y registrar algo allí reevalúa el
//   veredicto.
// - Fase 26 (SYS-69..72): una 2.0 suma la pestaña «Ciclo de vida y acuerdos» tras «Gestión técnica»
//   (`LifecycleView`: criterios de gate, unidades construidas, entrega, operación y proveedores). Recibe la misma
//   campaña que el veredicto, y registrar algo allí lo reevalúa. 1.0 y 1.1 no cambian.

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useT } from "@/lib/i18n";
import { toast } from "sonner";
import {
  downloadSystemReport,
  evaluateVerdict,
  getCampaignMonitor,
  getSystemVersion,
  getSystemsCatalog,
  listCampaigns,
  readCampaignIteration,
  rememberVerdictSummary,
  type MonitorRead,
} from "@/lib/systems";
import {
  homeNode,
  isSpec11,
  isSpec20,
  measurableRequirements,
  nodeStatuses,
  requirementTrace,
  summarizeVerdict,
  vcrmCaseEvidenceTarget,
} from "@/lib/systemsModel";
import type {
  CampaignMonitor,
  CampaignStatus,
  CatalogVersion,
  CauseWaiverHint,
  IterationSummary,
  SystemSpecJson,
  SystemVersionResponse,
  Verdict,
} from "@/lib/systemsTypes";
import { Skeleton } from "@/components/ui/skeleton";
import { ArchitecturePanel, type ArchitectureFocus } from "./ArchitecturePanel";
import { BehaviorPanel } from "./BehaviorPanel";
import { TraceabilityPanel } from "./TraceabilityPanel";
import { ManagementView, type ManagementFocus } from "./ManagementView";
import { LifecycleView } from "./LifecycleView";
import { GateRail, SYS_SELECT_STYLE, type AutoCampaign, type VerdictState } from "./GateRail";
import { BudgetsPanel } from "./BudgetsPanel";
import { CampaignLaunchWizard } from "./CampaignLaunchWizard";
import { CampaignsPanel } from "./CampaignsPanel";
import { CausesPanel, type ArchitectureCauseTarget } from "./CausesPanel";
import { DecisionsPanel } from "./DecisionsPanel";
import { InterfaceCatalog, type IterationReadError } from "./InterfaceCatalog";
import { InternalBlockDiagram } from "./InternalBlockDiagram";
import { N2Panel } from "./N2Panel";
import { MissionPanel, type MissionFocus } from "./MissionPanel";
import { NeedsPanel, type FocusRequest } from "./NeedsPanel";
import { ProductTree } from "./ProductTree";
import { RequirementsPanel } from "./RequirementsPanel";
import { RevokeValidationDialog, type RevokeTarget } from "./RevokeValidationDialog";
import { EvidenceDialog, type EvidenceTarget } from "./EvidenceDialog";
import { VcrmPanel, evidenceAction, type WaivableCause } from "./VcrmPanel";
import { SignBaselineDialog } from "./SignBaselineDialog";
import { ValidationDialog, validationTargetForNeed, type ValidationTarget } from "./ValidationDialog";
import { ValidationPanel, type ValidationFocus } from "./ValidationPanel";
import { WaiverDialog } from "./WaiverDialog";
import { FOCUS_RING, SysButton, SysCard } from "./ui";

export type WorkspaceTab =
  | "mission"
  | "needs"
  | "requirements"
  | "architecture"
  | "behavior"
  | "interfaces"
  | "budgets"
  | "campaigns"
  | "vcrm"
  | "validation"
  | "traceability"
  | "management"
  | "lifecycle"
  | "decisions";

/** Pestañas del espacio de trabajo; Necesidades y Decisiones, sólo en una baseline 1.1. */
const TABS: { id: WorkspaceTab; labelKey: string; tree: boolean }[] = [
  { id: "needs", labelKey: "systems.ws.tabs.needs", tree: false },
  { id: "requirements", labelKey: "systems.ws.tabs.requirements", tree: true },
  { id: "interfaces", labelKey: "systems.ws.tabs.interfaces", tree: true },
  { id: "budgets", labelKey: "systems.ws.tabs.budgets", tree: true },
  // Campañas oculta el árbol y da todo el ancho al monitor (UI-SPEC §S4, §S8).
  { id: "campaigns", labelKey: "systems.ws.tabs.campaigns", tree: false },
  // Verificación (VCRM) también da todo el ancho; el panel de causas se reparte con ella (§S9).
  { id: "vcrm", labelKey: "systems.ws.tabs.vcrm", tree: false },
  { id: "decisions", labelKey: "systems.ws.tabs.decisions", tree: false },
];
/**
 * «Gestión técnica» también en una baseline 1.0 o 1.1 (27-06b, D-498, D-521): revisar una versión aprobada exige
 * una orden de cambio sea cual sea su esquema, y su borrador sale ya en 2.0. En 1.x sólo trae el segmento
 * «Cambios» (`ManagementView`); qué se puede registrar, aprobar o publicar lo decide el servidor.
 */
const MANAGEMENT_TAB = { id: "management" as const, labelKey: "systems.ws.tabs.management", tree: false };
const TABS_1_0: typeof TABS = [...TABS.filter((x) => x.id !== "needs" && x.id !== "decisions"), MANAGEMENT_TAB];
const TABS_1_1: typeof TABS = TABS.flatMap((x) => (x.id === "decisions" ? [MANAGEMENT_TAB, x] : [x]));
/**
 * Pestañas de una baseline 2.0 en el orden del ciclo de la misión a la validación [C-3]; «Validación»
 * va justo detrás de «Verificación (VCRM)». Las dos nuevas ocultan el árbol (20-UI-SPEC §S4′).
 * «Arquitectura» (fase 21) va justo detrás de «Requisitos» y también oculta el árbol. «Comportamiento»
 * (fase 23, Pantalla 5: máquina de estados e inspector del modo) va detrás de «Arquitectura» y oculta
 * el árbol. «Trazabilidad» (fase 24, Pantalla 6: grafo tipado, matriz y hilo de un requisito) va justo
 * detrás de «Validación» y oculta el árbol. «Gestión técnica» (fase 25: solicitudes y órdenes de cambio) va justo
 * detrás de «Trazabilidad» y oculta el árbol. «Ciclo de vida y acuerdos» (fase 26) va justo detrás de «Gestión
 * técnica» y también lo oculta: 14 pestañas. Las de 1.0 (6) y 1.1 (8) llevan «Gestión técnica» desde 27-06b.
 */
const TABS_2_0: typeof TABS = [
  { id: "mission", labelKey: "systems.ws.tabs.mission", tree: false },
  ...TABS.filter((x) => x.id !== "decisions").flatMap((x) =>
    x.id === "requirements"
      ? [
          x,
          { id: "architecture" as const, labelKey: "systems.ws.tabs.architecture", tree: false },
          { id: "behavior" as const, labelKey: "systems.ws.tabs.behavior", tree: false },
        ]
      : [x],
  ),
  { id: "validation", labelKey: "systems.ws.tabs.validation", tree: false },
  { id: "traceability", labelKey: "systems.ws.tabs.traceability", tree: false },
  { id: "management", labelKey: "systems.ws.tabs.management", tree: false },
  { id: "lifecycle", labelKey: "systems.ws.tabs.lifecycle", tree: false },
  ...TABS.filter((x) => x.id === "decisions"),
];

/** Pestañas visibles de una spec según su esquema (2.0, 1.1 o 1.0); el arnés de 27-06b las comprueba. */
export function workspaceTabs(spec: SystemSpecJson | null): readonly { id: WorkspaceTab; labelKey: string; tree: boolean }[] {
  return isSpec20(spec) ? TABS_2_0 : isSpec11(spec) ? TABS_1_1 : TABS_1_0;
}

type LoadState =
  | { phase: "loading" }
  | { phase: "error" }
  | {
      phase: "ready";
      data: SystemVersionResponse;
      systemNombre: string | null;
      versions: CatalogVersion[] | null;
      campaigns: CampaignStatus[] | null;
    };

function isRunning(c: CampaignStatus): boolean {
  return c.estado === "en_cola" || c.estado === "en_marcha";
}

/** De la más nueva a la más antigua por fecha de publicación (estable si falta la fecha). */
function sortVersions(versions: CatalogVersion[]): CatalogVersion[] {
  return versions
    .map((v, i) => ({ v, i }))
    .sort((a, b) => {
      const ta = a.v.published_at ? Date.parse(a.v.published_at) : Number.NaN;
      const tb = b.v.published_at ? Date.parse(b.v.published_at) : Number.NaN;
      if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return tb - ta;
      return a.i - b.i;
    })
    .map((x) => x.v);
}

export function WorkspaceView({
  name,
  version,
  tab,
  onTabChange,
  active,
  onBack,
  onSwitchVersion,
  onPrepareVersion,
  onEditOrderDraft,
  managementFocus = null,
}: {
  name: string;
  version: string;
  tab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;
  active: boolean;
  onBack: () => void;
  onSwitchVersion: (version: string) => void;
  /** Abre el formulario de autoría precargado con esta versión exacta (D-334, 17-12). */
  onPrepareVersion: () => void;
  /** «Editar el borrador de la orden» de «Gestión técnica»: autoría en modo `order` (25-18, D-515). */
  onEditOrderDraft?: (crId: string, baseVersion: string) => void;
  /** Orden o registro que «Gestión técnica» abre al montar (vuelta desde la autoría, 25-18). */
  managementFocus?: ManagementFocus | null;
}) {
  const t = useT();
  const uid = useId();
  const [load, setLoad] = useState<LoadState>({ phase: "loading" });
  const [reloadTick, setReloadTick] = useState(0);
  const loadedTick = useRef(-1);
  const [evaluatedCampaignId, setEvaluatedCampaignId] = useState<string | null>(null);
  const [verdictState, setVerdictState] = useState<VerdictState>({ status: "loading" });
  const [verdictTick, setVerdictTick] = useState(0);
  const [auto, setAuto] = useState<AutoCampaign | null>(null);
  const [live, setLive] = useState<CampaignMonitor | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  // Interfaz que llega desde la N2 («Ver residuales»): filtra el detalle de la pestaña Campañas.
  const [residualFilter, setResidualFilter] = useState<string | null>(null);
  // 2.0 (fase 22): interfaz seleccionada que comparten el diagrama interno y el catálogo, y la única
  // lectura guardada de la última iteración cerrada (cargando y error se derivan de ella).
  const [selectedInterfaceId, setSelectedInterfaceId] = useState<string | null>(null);
  const [iterationRetry, setIterationRetry] = useState(0);
  const [iterationRead, setIterationRead] = useState<{ key: string; read: MonitorRead<IterationSummary> } | null>(
    null,
  );
  // Panel de causas (D-344): gate abierto y botón del rail que recupera el foco al cerrarlo.
  const [causesGate, setCausesGate] = useState<string | null>(null);
  const gateButtonRef = useRef<HTMLButtonElement | null>(null);
  // Peticiones de navegación entre pestañas y desde el panel de causas; el `nonce` repite la misma petición.
  const nonceRef = useRef(0);
  const [focusRequest, setFocusRequest] = useState<{ reqId: string; nonce: number } | null>(null);
  const [highlightRequest, setHighlightRequest] = useState<{ rowId: string; nonce: number } | null>(null);
  const [needRequest, setNeedRequest] = useState<FocusRequest | null>(null);
  const [decisionRequest, setDecisionRequest] = useState<FocusRequest | null>(null);
  // 2.0: foco en Misión y ConOps y en Validación; diálogos humanos de validación (D-422, D-425).
  const [missionFocus, setMissionFocus] = useState<MissionFocus | null>(null);
  const [validationFocus, setValidationFocus] = useState<ValidationFocus | null>(null);
  const [archFocus, setArchFocus] = useState<ArchitectureFocus | null>(null);
  // 25-22 (D-510): «Abrir en Seguimiento» desde el rail o el panel de causas, con el RID que bloquea.
  const [trackingRequest, setTrackingRequest] = useState<{ ridId: string; nonce: number } | null>(null);
  const [validationTarget, setValidationTarget] = useState<ValidationTarget | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<RevokeTarget | null>(null);
  // Registros humanos (D-345): se remontan en cada apertura para empezar limpios.
  const [evidenceTarget, setEvidenceTarget] = useState<EvidenceTarget | null>(null);
  const [waiverAviso, setWaiverAviso] = useState<CauseWaiverHint | null>(null);
  const [dialogKey, setDialogKey] = useState(0);
  // Firma (S10, D-347): el veredicto que se revisa queda fijado al abrir; se remonta en cada apertura.
  const [signVerdict, setSignVerdict] = useState<Verdict | null>(null);
  const [signOpen, setSignOpen] = useState(false);
  // Asistente de lanzamiento (S8b): se remonta en cada apertura para empezar limpio.
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardKey, setWizardKey] = useState(0);
  // Campaña recién lanzada: la pestaña Campañas la abre por defecto.
  const [launchedCid, setLaunchedCid] = useState<string | null>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const spec = load.phase === "ready" ? load.data.spec : null;
  const is20 = isSpec20(spec);
  const visibleTabs = useMemo(() => workspaceTabs(spec), [spec]);
  // Se deriva, no se guarda: al volver a una 1.1 (o 2.0) reaparece la pestaña pedida.
  const currentTab: WorkspaceTab = visibleTabs.some((x) => x.id === tab) ? tab : "requirements";
  const showTree = visibleTabs.find((x) => x.id === currentTab)?.tree ?? true;

  // Versión, catálogo y campañas: una vez por montaje (y con «Reintentar»), sólo con la vista activa.
  useEffect(() => {
    if (!active || loadedTick.current === reloadTick) return;
    let cancelled = false;
    (async () => {
      let next: LoadState;
      try {
        const [data, catalog, campaigns] = await Promise.all([
          getSystemVersion(name, version),
          getSystemsCatalog(),
          listCampaigns(name, version),
        ]);
        const entry = catalog?.find((s) => s.name === name) ?? null;
        next = data
          ? {
              phase: "ready",
              data,
              systemNombre: entry?.nombre ?? null,
              versions: entry ? entry.versiones : null,
              campaigns,
            }
          : { phase: "error" };
      } catch {
        next = { phase: "error" };
      }
      if (cancelled) return;
      loadedTick.current = reloadTick;
      setLoad(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [active, name, version, reloadTick]);

  // Veredicto con la campaña evaluada (D-346). El estado «loading» lo ponen los manejadores.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let next: VerdictState;
      try {
        const res = await evaluateVerdict(name, version, evaluatedCampaignId);
        if ("ok" in res) next = { status: "ready", verdict: res.verdict };
        else if ("notFound" in res) next = { status: "error", message: res.notFound };
        else next = { status: "error", message: res.conflict.map((f) => f.mensaje).filter(Boolean).join(" ") };
      } catch (e) {
        next = { status: "error", message: e instanceof Error ? e.message : "" };
      }
      if (cancelled) return;
      setVerdictState(next);
      if (next.status === "ready" && evaluatedCampaignId === null) {
        setAuto({ campana: next.verdict.campana, descartadas: next.verdict.campanas_descartadas ?? [] });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [name, version, evaluatedCampaignId, verdictTick]);

  // Resumen para el chip del catálogo: sólo el veredicto automático, que es el que pinta el catálogo.
  useEffect(() => {
    if (load.phase !== "ready" || load.campaigns === null) return;
    if (verdictState.status !== "ready" || evaluatedCampaignId !== null) return;
    const latest = load.campaigns[0];
    const campaignKey = latest ? `${latest.campaign_id}:${latest.estado}` : "none";
    rememberVerdictSummary(`${name}@${version}#${load.data.sha256}#${campaignKey}`, summarizeVerdict(verdictState.verdict));
  }, [load, verdictState, evaluatedCampaignId, name, version]);

  // Campaña viva: una lectura al montar y en cada cambio de pestaña; nunca en intervalo (T-17-19).
  const runningCid =
    load.phase === "ready" ? (load.campaigns?.find(isRunning)?.campaign_id ?? null) : null;
  useEffect(() => {
    if (!active || !runningCid) return;
    let cancelled = false;
    (async () => {
      const monitor = await getCampaignMonitor(name, version, runningCid, { limite: 1 });
      if (!cancelled) setLive(monitor);
    })();
    return () => {
      cancelled = true;
    };
  }, [active, name, version, runningCid, currentTab]);
  const liveNow = runningCid && live?.campaign_id === runningCid ? live : null;

  const rootId = useMemo(() => spec?.product_tree?.find((n) => !n.parent_id)?.id ?? null, [spec]);
  const selectedNodeId = selected ?? rootId;
  const verdict = verdictState.status === "ready" ? verdictState.verdict : null;
  // Campaña que eligió el servidor en el veredicto automático (sin `campaign_id`): la única con la
  // que la evidencia sobre un derivado no queda huérfana (D-313).
  const autoCampaignId = auto?.campana?.campaign_id ?? null;

  // ── 2.0 (fase 22): residuales de la última iteración cerrada para el catálogo (D-455, D-458) ──
  // Campaña: la evaluada, si no la del veredicto y si no la más reciente de esta baseline; siempre una
  // de `load.campaigns` (sólo ahí está `iteracion_cerrada`). Con la campaña viva se usa su monitor, que
  // puede llevar una iteración cerrada más nueva que la lista.
  const campaignList = load.phase === "ready" ? load.campaigns : null;
  const verdictCampaignId = verdict?.campana?.campaign_id ?? null;
  const iterationCampaign = useMemo(() => {
    if (!campaignList || campaignList.length === 0) return null;
    const byId = (cid: string | null) => (cid ? (campaignList.find((c) => c.campaign_id === cid) ?? null) : null);
    return byId(evaluatedCampaignId) ?? byId(verdictCampaignId) ?? campaignList[0];
  }, [campaignList, evaluatedCampaignId, verdictCampaignId]);
  const iterationCid = iterationCampaign?.campaign_id ?? null;
  const iterationK =
    iterationCampaign === null
      ? null
      : liveNow !== null && liveNow.campaign_id === iterationCid
        ? (liveNow.iteracion_cerrada ?? iterationCampaign.iteracion_cerrada)
        : iterationCampaign.iteracion_cerrada;
  // `null` = no hay nada que leer: sin campaña o sin iteración cerrada, es el estado pendiente (D-458).
  const iterationKey =
    active && is20 && currentTab === "interfaces" && iterationCid !== null && iterationK !== null && iterationK >= 1
      ? `${name}\u0000${version}\u0000${iterationCid}\u0000${iterationK}\u0000${iterationRetry}`
      : null;
  // La iteración completa (nunca la ventana del monitor, que quita los residuales `ok`). La bandera
  // descarta una respuesta vieja al cambiar de campaña, versión o pestaña (T-22-29).
  useEffect(() => {
    if (iterationKey === null || iterationCid === null || iterationK === null) return;
    let cancelled = false;
    readCampaignIteration(name, version, iterationCid, iterationK).then(
      (read) => {
        if (!cancelled) setIterationRead({ key: iterationKey, read });
      },
      () => {
        if (!cancelled) setIterationRead({ key: iterationKey, read: { offline: true } });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [iterationKey, name, version, iterationCid, iterationK]);
  const storedIterationRead = iterationKey !== null && iterationRead?.key === iterationKey ? iterationRead.read : null;
  const loadingIteration = iterationKey !== null && storedIterationRead === null;
  const closedIteration = storedIterationRead !== null && "ok" in storedIterationRead ? storedIterationRead.data : null;
  const iterationError: IterationReadError | null =
    storedIterationRead === null || "ok" in storedIterationRead
      ? null
      : "gone" in storedIterationRead
        ? "gone"
        : "unreadable" in storedIterationRead
          ? "unreadable"
          : "offline";
  // Sin veredicto no hay estado de nodo (T-17-18): el árbol pinta «—».
  const statuses = useMemo(
    () => (spec && verdict ? nodeStatuses(spec, verdict, liveNow) : null),
    [spec, verdict, liveNow],
  );
  /** «Volver al sistema completo»: la raíz en Requisitos, Interfaces y Presupuestos. */
  const onBackToSystem = () => setSelected(null);
  const selectNode = (nodeId: string | null) => {
    if (nodeId === null || nodeId === rootId) onBackToSystem();
    else setSelected(nodeId);
  };

  // El panel sólo se ve en Verificación; al volver a esa pestaña reaparece con el mismo gate.
  const causesOpenGate = currentTab === "vcrm" ? causesGate : null;
  /** Pulsar un gate: abre su panel (cambiando a Verificación) o lo cierra si ya estaba abierto. */
  const onOpenGate = (gateId: string, button: HTMLButtonElement) => {
    gateButtonRef.current = button;
    if (causesOpenGate === gateId) {
      setCausesGate(null);
      return;
    }
    setCausesGate(gateId);
    if (currentTab !== "vcrm") {
      setHighlightRequest(null);
      onTabChange("vcrm");
    }
  };
  const closeCauses = () => {
    setCausesGate(null);
    gateButtonRef.current?.focus();
  };
  /** Descarta las peticiones de navegación anteriores para no repetirlas al remontar un panel. */
  const clearRequests = () => {
    setFocusRequest(null);
    setHighlightRequest(null);
    setNeedRequest(null);
    setDecisionRequest(null);
    setMissionFocus(null);
    setValidationFocus(null);
    setArchFocus(null);
    setTrackingRequest(null);
  };
  /** «Abrir en Seguimiento» (25-22): Gestión técnica en el segmento «Seguimiento» con el RID resaltado. */
  const onOpenRid = (ridId: string) => {
    clearRequests();
    nonceRef.current += 1;
    setTrackingRequest({ ridId, nonce: nonceRef.current });
    onTabChange("management");
  };
  /** «Abrir requisito»: Requisitos con el nodo del requisito seleccionado y su fila resaltada. */
  const onOpenRequirement = (reqId: string) => {
    if (spec) {
      const row = requirementTrace(spec, verdict?.vcrm?.filas ?? null).byId.get(reqId);
      if (row) selectNode(homeNode(row) ?? rootId);
    }
    clearRequests();
    nonceRef.current += 1;
    setFocusRequest({ reqId, nonce: nonceRef.current });
    onTabChange("requirements");
  };
  /** «Abrir necesidad»: su fila de Necesidades, resaltada. */
  const onOpenNeed = (id: string) => {
    clearRequests();
    nonceRef.current += 1;
    setNeedRequest({ id, nonce: nonceRef.current });
    onTabChange("needs");
  };
  /** «Abrir decisión»: su fila de Decisiones, resaltada. */
  const onOpenDecision = (id: string) => {
    clearRequests();
    nonceRef.current += 1;
    setDecisionRequest({ id, nonce: nonceRef.current });
    onTabChange("decisions");
  };
  /** «Abrir caso de verificación»: su subfila de la VCRM, resaltada. */
  const onOpenVerification = (id: string) => {
    clearRequests();
    nonceRef.current += 1;
    setHighlightRequest({ rowId: id, nonce: nonceRef.current });
    onTabChange("vcrm");
  };
  /** Referencia de una decisión: abre el elemento con ese id; un nodo, en Requisitos. */
  const onOpenRef = (id: string) => {
    if (spec?.requirements?.some((r) => r.id === id)) onOpenRequirement(id);
    else if (spec?.needs?.some((n) => n.id === id)) onOpenNeed(id);
    else if (spec?.verifications?.some((v) => v.id === id)) onOpenVerification(id);
    else if (spec?.decisions?.some((d) => d.id === id)) onOpenDecision(id);
    else if (is20 && spec?.stakeholders?.some((s) => s.id === id)) openMission("stakeholder", id);
    else if (is20 && spec?.scenarios?.some((s) => s.id === id)) openMission("scenario", id);
    else if (is20 && spec?.moes?.some((m) => m.id === id)) openValidation("moe", id);
    else if (is20 && spec?.validations?.some((v) => v.id === id)) openValidation("validation", id);
    else if (spec?.product_tree?.some((n) => n.id === id)) {
      clearRequests();
      selectNode(id);
      onTabChange("requirements");
    }
  };
  /** Cambio de pestaña a mano. */
  const selectTab = (id: WorkspaceTab) => {
    clearRequests();
    onTabChange(id);
  };
  /** «Ver fila VCRM»: desplaza la VCRM a la fila y la resalta 2 s. */
  const onViewVcrmRow = (rowId: string) => {
    nonceRef.current += 1;
    setHighlightRequest({ rowId, nonce: nonceRef.current });
  };
  // ── 2.0 (fase 20) ──────────────────────────────────────────────────────────
  /** Abre Misión y ConOps en una tarjeta o fila y la resalta 2 s (un escenario se despliega). */
  function openMission(kind: MissionFocus["kind"], id = "") {
    clearRequests();
    nonceRef.current += 1;
    setMissionFocus({ kind, id, nonce: nonceRef.current });
    onTabChange("mission");
  }
  /** Abre Validación en el bloque A, una MoE, una necesidad (desplegada) o un caso `VAL-…`. */
  function openValidation(kind: ValidationFocus["kind"], id = "") {
    clearRequests();
    nonceRef.current += 1;
    setValidationFocus({ kind, id, nonce: nonceRef.current });
    onTabChange("validation");
  }
  // ── 2.0 (fase 21) ──────────────────────────────────────────────────────────
  /**
   * Abre Arquitectura enfocando una función (expande sus antepasados y la selecciona), un componente
   * hoja (resalta su columna) o un requisito (su fila del trazado); sin destino, sólo la pestaña.
   */
  function openArchitecture(kind: ArchitectureFocus["kind"] | null, id = "") {
    clearRequests();
    if (kind !== null && id) {
      nonceRef.current += 1;
      setArchFocus({ kind, id, nonce: nonceRef.current });
    }
    onTabChange("architecture");
  }
  /** Fila de la matriz por necesidad, si la necesidad está en la matriz del servidor. */
  const validationNeedRow = (needId: string) => verdict?.validacion?.necesidades?.find((n) => n.id === needId) ?? null;
  /**
   * «Registrar validación» desde una causa de G6: sin casos activos, el diálogo sobre la necesidad;
   * con casos, la fila de la necesidad desplegada, porque el acto va a cada caso (D-425).
   */
  const recordValidationForNeed = (needId: string) => {
    const row = validationNeedRow(needId);
    if (row && row.n_casos_activos === 0 && verdict?.campana) {
      setDialogKey((n) => n + 1);
      setValidationTarget(validationTargetForNeed(row));
    } else {
      openValidation("need", needId);
    }
  };
  const openValidationDialog = (target: ValidationTarget) => {
    setDialogKey((n) => n + 1);
    setValidationTarget(target);
  };
  const openRevokeDialog = (target: RevokeTarget) => {
    setDialogKey((n) => n + 1);
    setRevokeTarget(target);
  };
  /**
   * Tras registrar o revocar: se cierra el diálogo, se recalcula el veredicto con la misma campaña y
   * la fila del objetivo se resalta 2 s en cuanto la matriz vuelve a estar lista.
   */
  const onValidationWritten = (objetivoId: string) => {
    setValidationTarget(null);
    setRevokeTarget(null);
    retryVerdict();
    const isCase = spec?.validations?.some((v) => v.id === objetivoId) === true;
    openValidation(isCase ? "validation" : "need", objetivoId);
  };

  /**
   * ¿Aceptaría el servidor evidencia humana sobre `id`? (reconciliación 4 de 17-09): filas abiertas
   * o sin cantidad con método I/T/D, y derivados sólo con la campaña automática (D-313). Un
   * requisito de la spec sin fila VCRM se juzga con su propia cantidad y método. En 1.1, un requisito
   * con casos no la admite: va al caso, si alguna de sus filas no lo deja en manos de la campaña
   * (D-401). Lo retirado tampoco.
   */
  const canRecordFor = (id: string): boolean => {
    const campaigns = { evaluatedCampaignId, autoCampaignId };
    const rows = verdict?.vcrm?.filas ?? [];
    const row = rows.find((r) => r.id === id) ?? null;
    if (row) {
      // «replace»: la fila ya tiene evidencia humana y una entrada nueva la sustituye (A8).
      const action = evidenceAction(row, campaigns);
      return action === "record" || action === "replace";
    }
    if (spec?.verifications?.some((v) => v.id === id)) {
      return rows.some((r) => (r.casos ?? []).some((c) => c.id === id && vcrmCaseEvidenceTarget(r, c) !== null));
    }
    const req = spec?.requirements?.find((r) => r.id === id) ?? null;
    if (!req || req.estado === "retirado") return false;
    if (spec?.verifications?.some((v) => v.estado !== "retirada" && (v.requirement_ids ?? []).includes(id))) return false;
    return (
      evidenceAction(
        { estado: "abierto", quantity: req.quantity ?? null, metodo: req.metodo ?? null, origen: "manual", actividad: [] },
        campaigns,
      ) === "record"
    );
  };
  /** Objetivo de la evidencia a partir de un id: un caso de verificación o, si no, un requisito. */
  const evidenceTargetFor = (id: string): EvidenceTarget => {
    const caso = spec?.verifications?.find((v) => v.id === id);
    if (caso) return { objetivoId: id, texto: caso.descripcion || null, isVerificationCase: true };
    const row = verdict?.vcrm?.filas?.find((r) => r.id === id) ?? null;
    const texto = row?.texto ?? spec?.requirements?.find((r) => r.id === id)?.texto ?? null;
    const replaces = row !== null && evidenceAction(row, { evaluatedCampaignId, autoCampaignId }) === "replace";
    return { objetivoId: id, texto, isVerificationCase: false, replaces };
  };
  /** Abre «Registrar evidencia humana» con el objetivo precargado. */
  const openEvidence = (target: string | EvidenceTarget) => {
    setDialogKey((n) => n + 1);
    const base = typeof target === "string" ? evidenceTargetFor(target) : target;
    // Se calcula aquí, y no en cada botón, para que valga también para los de la VCRM.
    setEvidenceTarget({ ...base, medibles: measurableRequirements(spec, base.objetivoId) });
  };
  /** Abre «Solicitar dispensa» con el aviso exacto de la causa (gate, regla, campo, término). */
  const openWaiver = (cause: WaivableCause) => {
    setDialogKey((n) => n + 1);
    setWaiverAviso(cause.aviso);
  };
  /** Tras registrar: se cierra el diálogo y se recalcula el veredicto con la misma campaña. */
  const onHumanRecorded = () => {
    setEvidenceTarget(null);
    setWaiverAviso(null);
    retryVerdict();
  };

  /** «Descargar PDF» (D-304): con la campaña automática, el servidor imprime la foto aprobada si la hay. */
  const [downloadingReport, setDownloadingReport] = useState(false);
  const onDownloadReport = async () => {
    setDownloadingReport(true);
    const ok = await downloadSystemReport(name, version, evaluatedCampaignId);
    setDownloadingReport(false);
    if (!ok) toast.error(t("systems.gates.reportFailed"));
  };

  /** «Firmar baseline»: congela el veredicto listo y abre el diálogo limpio. */
  const openSign = () => {
    if (verdictState.status !== "ready") return;
    setDialogKey((n) => n + 1);
    setSignVerdict(verdictState.verdict);
    setSignOpen(true);
  };
  /** Cerrar sin firmar; si el diálogo recargó un veredicto distinto, el rail también se recalcula. */
  const onSignClosed = (verdictChanged: boolean) => {
    setSignOpen(false);
    if (verdictChanged) retryVerdict();
  };
  /**
   * Aprobación aceptada por el servidor: nueva evaluación con la misma campaña, para que
   * `aprobacion.vigente` llegue del servidor y el rail pinte el chip; con el veredicto automático,
   * el efecto de arriba vuelve a guardar el resumen del catálogo (`rememberVerdictSummary`).
   */
  const onApproved = () => {
    setSignOpen(false);
    retryVerdict();
  };

  const changeCampaign = (campaignId: string | null) => {
    setVerdictState({ status: "loading" });
    setEvaluatedCampaignId(campaignId);
  };
  const retryVerdict = () => {
    setVerdictState({ status: "loading" });
    setVerdictTick((n) => n + 1);
  };
  /** Tras detener o reanudar una campaña: relee la lista (selector, rail y estado vivo). */
  const refreshCampaigns = async () => {
    const campaigns = await listCampaigns(name, version);
    if (campaigns === null) return;
    setLoad((cur) => (cur.phase === "ready" ? { ...cur, campaigns } : cur));
  };
  /**
   * El monitor vio terminar `cid` (WR-03): relee la lista (selector, `runningCid` y estado vivo del
   * árbol) y recalcula el veredicto si es la campaña evaluada o si manda el automático, que puede
   * pasar a elegir la que acaba de terminar.
   */
  const onCampaignFinished = (cid: string) => {
    void refreshCampaigns();
    if (evaluatedCampaignId === null || evaluatedCampaignId === cid) retryVerdict();
  };
  const retired = load.phase === "ready" && load.data.retired;
  const openWizard = () => {
    if (retired) return;
    setWizardKey((n) => n + 1);
    setWizardOpen(true);
  };
  /** Tras un 202: relee la lista y abre Campañas con la campaña nueva. */
  const onLaunched = async (cid: string) => {
    await refreshCampaigns();
    setLaunchedCid(cid);
    onTabChange("campaigns");
  };
  const retryLoad = () => {
    setLoad({ phase: "loading" });
    setReloadTick((n) => n + 1);
    retryVerdict();
  };

  // Con nueve pestañas la barra desborda: la activa (por teclado o por un enlace) se trae a la vista.
  const activeTabIndex = visibleTabs.findIndex((x) => x.id === currentTab);
  useEffect(() => {
    if (activeTabIndex < 0) return;
    tabRefs.current[activeTabIndex]?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  }, [activeTabIndex]);

  const onTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    let next: number | null = null;
    if (e.key === "ArrowRight") next = (i + 1) % visibleTabs.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + visibleTabs.length) % visibleTabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = visibleTabs.length - 1;
    if (next === null) return;
    e.preventDefault();
    const el = tabRefs.current[next];
    el?.focus();
    el?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  };

  // ── Fallo de la versión ────────────────────────────────────────────────────
  if (load.phase === "error") {
    return (
      <div style={{ padding: 24 }}>
        <SysCard>
          <p style={{ margin: "0 0 16px", fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)" }}>
            {t("systems.ws.openFailed", { v: version })}
          </p>
          <div style={{ display: "flex", gap: 8 }}>
            <SysButton variant="secondary" onClick={retryLoad}>
              {t("systems.common.retry")}
            </SysButton>
            <SysButton variant="ghost" onClick={onBack}>
              {t("systems.ws.back")}
            </SysButton>
          </div>
        </SysCard>
      </div>
    );
  }

  // ── Cabecera ───────────────────────────────────────────────────────────────
  const title =
    (load.phase === "ready" ? load.data.spec.nombre || load.systemNombre : null) || name;
  const versionOptions = (() => {
    const list = load.phase === "ready" && load.versions ? sortVersions(load.versions) : [];
    const opts = list.map((v) => ({
      value: v.version,
      label:
        v.aprobacion.estado === "aprobado"
          ? t("systems.ws.versionOptionApproved", { v: v.version })
          : v.published_at
            ? t("systems.ws.versionOption", { v: v.version, date: v.published_at.slice(0, 10) })
            : v.version,
    }));
    if (!opts.some((o) => o.value === version)) opts.unshift({ value: version, label: version });
    return opts;
  })();

  const tabId = (id: WorkspaceTab) => `${uid}-tab-${id}`;
  const panelId = (id: WorkspaceTab) => `${uid}-panel-${id}`;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <header
        style={{
          padding: "12px 24px",
          borderBottom: "1px solid var(--sys-divider)",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 16,
        }}
      >
        <SysButton variant="ghost" size="compact" onClick={onBack} style={{ padding: "0 4px" }}>
          {t("systems.ws.back")}
        </SysButton>
        <h2
          title={title}
          style={{
            margin: 0,
            fontSize: 16,
            fontWeight: 600,
            lineHeight: 1.4,
            color: "var(--ink-primary)",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            maxWidth: 420,
          }}
        >
          {title}
        </h2>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" }}>
            {t("systems.ws.version")}
          </span>
          <select
            className={FOCUS_RING}
            style={SYS_SELECT_STYLE}
            value={version}
            onChange={(e) => {
              if (e.target.value !== version) onSwitchVersion(e.target.value);
            }}
          >
            {versionOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        {load.phase === "ready" ? (
          <div style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 8 }}>
            {retired ? (
              <span id={`${uid}-retired-reason`} style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
                {t("systems.ws.retiredNoLaunch")}
              </span>
            ) : null}
            <SysButton variant="secondary" size="compact" onClick={onPrepareVersion}>
              {t("systems.ws.prepare")}
            </SysButton>
            <SysButton
              variant="secondary"
              size="compact"
              disabled={retired}
              aria-describedby={retired ? `${uid}-retired-reason` : undefined}
              onClick={openWizard}
            >
              {t("systems.ws.launch")}
            </SysButton>
          </div>
        ) : null}
      </header>

      {load.phase === "ready" ? (
        <CampaignLaunchWizard
          key={wizardKey}
          open={wizardOpen}
          name={name}
          version={version}
          systemName={title}
          spec={load.data.spec}
          onClose={() => setWizardOpen(false)}
          onLaunched={(cid) => void onLaunched(cid)}
        />
      ) : null}

      <EvidenceDialog
        key={`evidence-${dialogKey}`}
        open={evidenceTarget !== null}
        name={name}
        version={version}
        systemName={title}
        target={evidenceTarget}
        onClose={() => setEvidenceTarget(null)}
        onRecorded={onHumanRecorded}
      />
      <WaiverDialog
        key={`waiver-${dialogKey}`}
        open={waiverAviso !== null}
        name={name}
        version={version}
        aviso={waiverAviso}
        onClose={() => setWaiverAviso(null)}
        onRecorded={onHumanRecorded}
      />
      {is20 ? (
        <>
          <ValidationDialog
            key={`validation-${dialogKey}`}
            open={validationTarget !== null}
            name={name}
            version={version}
            systemName={title}
            target={validationTarget}
            campaign={verdict?.campana ?? null}
            moes={verdict?.validacion?.moes ?? []}
            onClose={() => setValidationTarget(null)}
            onRecorded={onValidationWritten}
          />
          <RevokeValidationDialog
            key={`revoke-${dialogKey}`}
            open={revokeTarget !== null}
            name={name}
            version={version}
            target={revokeTarget}
            onClose={() => setRevokeTarget(null)}
            onRevoked={onValidationWritten}
          />
        </>
      ) : null}
      {signVerdict ? (
        <SignBaselineDialog
          key={`sign-${dialogKey}`}
          open={signOpen}
          name={name}
          version={version}
          systemName={title}
          verdict={signVerdict}
          onClose={onSignClosed}
          onApproved={onApproved}
        />
      ) : null}

      <GateRail
        verdictState={verdictState}
        campaigns={load.phase === "ready" ? load.campaigns : null}
        auto={auto}
        evaluatedCampaignId={evaluatedCampaignId}
        onEvaluatedCampaignChange={changeCampaign}
        onRetry={retryVerdict}
        openGate={causesOpenGate}
        onOpenGate={onOpenGate}
        onSign={openSign}
        onDownloadReport={() => void onDownloadReport()}
        downloadingReport={downloadingReport}
        onOpenRid={is20 ? onOpenRid : undefined}
      />

      <div
        role="tablist"
        aria-label={title}
        style={{
          display: "flex",
          gap: 24,
          padding: "0 24px",
          borderBottom: "1px solid var(--sys-divider)",
          overflowX: "auto",
          scrollbarWidth: "thin",
          flexShrink: 0,
        }}
      >
        {visibleTabs.map((x, i) => {
          const selectedTab = x.id === currentTab;
          return (
            <button
              key={x.id}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={tabId(x.id)}
              aria-selected={selectedTab}
              aria-controls={panelId(x.id)}
              tabIndex={selectedTab ? 0 : -1}
              onClick={() => selectTab(x.id)}
              onKeyDown={(e) => onTabKeyDown(e, i)}
              className={FOCUS_RING}
              style={{
                height: 44,
                padding: 0,
                background: "transparent",
                border: "none",
                borderBottom: `2px solid ${selectedTab ? "var(--electric)" : "transparent"}`,
                color: selectedTab ? "var(--ink-primary)" : "var(--ink-muted)",
                fontSize: 14,
                fontWeight: 600,
                lineHeight: 1.5,
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              {t(x.labelKey)}
            </button>
          );
        })}
      </div>

      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
        {showTree ? (
          <aside
            style={{
              width: 300,
              minWidth: 280,
              maxWidth: 340,
              flexShrink: 0,
              background: "var(--sys-rail)",
              borderRight: "1px solid var(--sys-divider)",
              display: "flex",
              flexDirection: "column",
              minHeight: 0,
            }}
          >
            {spec === null ? (
              <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
                {[0, 1, 2, 3, 4].map((k) => (
                  <Skeleton key={k} style={{ height: 36 }} />
                ))}
              </div>
            ) : (
              <ProductTree spec={spec} statuses={statuses} selectedNodeId={selectedNodeId} onSelect={selectNode} />
            )}
          </aside>
        ) : null}
        <section
          role="tabpanel"
          id={panelId(currentTab)}
          aria-labelledby={tabId(currentTab)}
          style={{ flex: 1, minWidth: 0, overflow: "auto", padding: 24 }}
        >
          {spec === null ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {[0, 1, 2, 3, 4].map((k) => (
                <Skeleton key={k} style={{ height: 44 }} />
              ))}
            </div>
          ) : currentTab === "mission" ? (
            <MissionPanel
              spec={spec}
              focus={missionFocus}
              onOpenNeed={onOpenNeed}
              onOpenStakeholder={(id) => openMission("stakeholder", id)}
              onOpenScenario={(id) => openMission("scenario", id)}
            />
          ) : currentTab === "validation" ? (
            <ValidationPanel
              name={name}
              version={version}
              verdict={verdict}
              verdictLoading={verdictState.status === "loading"}
              onRetry={retryVerdict}
              focus={validationFocus}
              scenarioIds={new Set((spec.scenarios ?? []).map((s) => s.id))}
              onFocus={(kind, id) => openValidation(kind, id)}
              onOpenNeed={onOpenNeed}
              onOpenScenario={(id) => openMission("scenario", id)}
              onRecord={openValidationDialog}
              onRevoke={openRevokeDialog}
            />
          ) : currentTab === "needs" ? (
            is20 ? (
              <NeedsPanel
                spec={spec}
                focusRequest={needRequest}
                onOpenRequirement={onOpenRequirement}
                verdict={verdict}
                verdictLoading={verdictState.status === "loading"}
                onRetryVerdict={retryVerdict}
                onOpenStakeholder={(id) => openMission("stakeholder", id)}
                onOpenMoe={(id) => openValidation("moe", id)}
                onOpenValidationNeed={(id) => openValidation("need", id)}
              />
            ) : (
              <NeedsPanel spec={spec} focusRequest={needRequest} onOpenRequirement={onOpenRequirement} />
            )
          ) : currentTab === "decisions" ? (
            <DecisionsPanel spec={spec} focusRequest={decisionRequest} onOpenRef={onOpenRef} />
          ) : currentTab === "requirements" ? (
            <RequirementsPanel
              spec={spec}
              verdict={verdict}
              verdictLoading={verdictState.status === "loading"}
              selectedNodeId={selectedNodeId}
              rootId={rootId}
              onSelectNode={selectNode}
              focusRequest={focusRequest}
              onOpenNeed={onOpenNeed}
              onOpenMoe={is20 ? (id) => openValidation("moe", id) : undefined}
              onOpenFunction={is20 ? (funcId) => openArchitecture("function", funcId) : undefined}
            />
          ) : currentTab === "architecture" && is20 ? (
            <ArchitecturePanel name={name} version={version} spec={spec} focus={archFocus} />
          ) : currentTab === "behavior" && is20 ? (
            <BehaviorPanel name={name} version={version} spec={spec} />
          ) : currentTab === "traceability" && is20 ? (
            <TraceabilityPanel name={name} version={version} spec={spec} />
          ) : currentTab === "management" ? (
            // En toda baseline (27-06b): en 1.x `ManagementView` sólo pinta «Cambios».
            <ManagementView
              // El foco sólo cuenta al montar: cada «Abrir en Seguimiento» remonta con su RID (25-22).
              key={!managementFocus && trackingRequest ? `tracking-${trackingRequest.nonce}` : "management"}
              name={name}
              version={version}
              spec={spec}
              onEditOrderDraft={onEditOrderDraft}
              focus={managementFocus ?? (trackingRequest ? { kind: "tracking", ridId: trackingRequest.ridId } : null)}
              onTrackingChanged={retryVerdict}
            />
          ) : currentTab === "lifecycle" && is20 ? (
            <LifecycleView
              name={name}
              version={version}
              spec={spec}
              versions={load.phase === "ready" ? load.versions : null}
              campaignId={evaluatedCampaignId}
              onLifecycleChanged={retryVerdict}
            />
          ) : currentTab === "interfaces" && is20 ? (
            // 2.0 (fase 22, SYS-54): una sola columna, sin subpestañas, para que diagrama y catálogo
            // estén a la vista a la vez y compartan la interfaz seleccionada; la N2 sigue debajo.
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <SysCard>
                <InternalBlockDiagram
                  spec={spec}
                  scopeNodeId={selectedNodeId}
                  selectedInterfaceId={selectedInterfaceId}
                  onSelectInterface={setSelectedInterfaceId}
                />
              </SysCard>
              <SysCard>
                <InterfaceCatalog
                  spec={spec}
                  closedIteration={closedIteration}
                  loadingIteration={loadingIteration}
                  iterationError={iterationError}
                  onRetryIteration={() => setIterationRetry((n) => n + 1)}
                  selectedInterfaceId={selectedInterfaceId}
                  onSelectInterface={setSelectedInterfaceId}
                />
              </SysCard>
              <N2Panel
                name={name}
                version={version}
                spec={spec}
                selectedNodeId={selectedNodeId}
                rootId={rootId}
                hasCampaigns={load.phase === "ready" && (load.campaigns?.length ?? 0) > 0}
                onBackToSystem={onBackToSystem}
                onViewResiduals={(ifId) => {
                  setResidualFilter(ifId);
                  onTabChange("campaigns");
                }}
              />
            </div>
          ) : currentTab === "interfaces" ? (
            <N2Panel
              name={name}
              version={version}
              spec={spec}
              selectedNodeId={selectedNodeId}
              rootId={rootId}
              hasCampaigns={load.phase === "ready" && (load.campaigns?.length ?? 0) > 0}
              onBackToSystem={onBackToSystem}
              onViewResiduals={(ifId) => {
                setResidualFilter(ifId);
                onTabChange("campaigns");
              }}
            />
          ) : currentTab === "budgets" ? (
            <BudgetsPanel
              spec={spec}
              verdict={verdict}
              verdictLoading={verdictState.status === "loading"}
              selectedNodeId={selectedNodeId}
              rootId={rootId}
              onBackToSystem={onBackToSystem}
            />
          ) : currentTab === "campaigns" ? (
            <CampaignsPanel
              // Remontar con la campaña recién lanzada descarta una elección anterior del selector.
              key={launchedCid ?? "auto"}
              name={name}
              version={version}
              spec={spec}
              active={active}
              visible={currentTab === "campaigns"}
              campaigns={load.phase === "ready" ? load.campaigns : null}
              initialCampaignId={launchedCid}
              residualFilter={residualFilter}
              onClearResidualFilter={() => setResidualFilter(null)}
              onCampaignsChanged={() => void refreshCampaigns()}
              onCampaignFinished={onCampaignFinished}
              onLaunch={retired ? undefined : openWizard}
            />
          ) : currentTab === "vcrm" ? (
            // Con el panel abierto se reparten el ancho: VCRM ≥ 620 px y panel 340–380 px (§S9).
            <div style={{ display: "flex", alignItems: "flex-start", gap: 16 }}>
              <div style={{ flex: 1, minWidth: causesOpenGate ? 620 : 0 }}>
                <VcrmPanel
                  spec={spec}
                  name={name}
                  version={version}
                  verdict={verdict}
                  verdictLoading={verdictState.status === "loading"}
                  evaluatedCampaignId={evaluatedCampaignId}
                  autoCampaignId={autoCampaignId}
                  highlightRequest={highlightRequest}
                  onRecordEvidence={openEvidence}
                  onRequestWaiver={openWaiver}
                  onUseDefaultCampaign={() => changeCampaign(null)}
                />
              </div>
              {causesOpenGate ? (
                // Las campañas de diagnóstico se evalúan igual: sus causas salen aquí (D-346).
                <CausesPanel
                  gate={causesOpenGate}
                  spec={spec}
                  verdict={verdict}
                  verdictLoading={verdictState.status === "loading"}
                  onClose={closeCauses}
                  onOpenRequirement={onOpenRequirement}
                  onViewVcrmRow={onViewVcrmRow}
                  onOpenNeed={onOpenNeed}
                  onOpenVerification={onOpenVerification}
                  onOpenDecision={onOpenDecision}
                  onRecordEvidence={openEvidence}
                  onRequestWaiver={openWaiver}
                  canRecordFor={canRecordFor}
                  {...(is20
                    ? {
                        onOpenMission: () => openMission("mission"),
                        onOpenStakeholder: (id: string | null) =>
                          id ? openMission("stakeholder", id) : openMission("stakeholders"),
                        onOpenScenario: (id: string | null) => (id ? openMission("scenario", id) : openMission("scenarios")),
                        onOpenMoe: (id: string | null) => (id ? openValidation("moe", id) : openValidation("moes")),
                        onViewValidation: (kind: "need" | "validation", id: string) => openValidation(kind, id),
                        onRecordValidationForNeed: recordValidationForNeed,
                        canRecordValidation: verdict?.campana != null,
                        onOpenArchitecture: (target: ArchitectureCauseTarget) =>
                          target ? openArchitecture(target.kind, target.id) : openArchitecture(null),
                        onOpenRid,
                      }
                    : {})}
                />
              ) : null}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
