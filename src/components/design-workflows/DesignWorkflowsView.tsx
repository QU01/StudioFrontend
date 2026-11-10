"use client";

// Vista "Campañas de Diseño" — drill-down interno SIN rutas (patrón
// DomainModelsView, D-21): tres niveles en un solo componente.
//   list    → hero + tabs custom (Campañas | Corridas | Artefactos)
//   builder → WorkflowBuilder (6 etapas) con breadcrumb ligero
//   run     → CampaignRunMonitor (polling sólo con `active`)
//
// Decisiones de integración (documentadas aquí a propósito):
//
// 1) Doble onPublished del WorkflowBuilder: tras publicar, su primary muta a
//    "Lanzar" y re-invoca onPublished. Esta vista sigue la vía recomendada:
//    al PRIMER onPublished guarda name@version como "campaña recién publicada",
//    vuelve al nivel de lista con un toast y resalta su card — el LANZAMIENTO
//    real lo hace SIEMPRE la vista con runWorkflow desde la card. Como el
//    builder se desmonta en ese primer callback, la segunda invocación nunca
//    llega a ocurrir; no hizo falta tocar WorkflowBuilder.
//
// 2) Tab "Artefactos": embebe <DesignersView embedded/> — la vista unificada
//    "Design" SUSTITUYE al panel Diseñadores del sidebar, así que el catálogo
//    de artefactos .qsd vive aquí como pestaña. La prop `embedded` suprime el
//    hero y el contenedor de página de DesignersView (este host ya aporta
//    cabecera, tabs y padding); antes esta pestaña era solo una card-enlace.
//
// Reglas de la pantalla: un ÚNICO primary eléctrico ("Nueva campaña"),
// estados loading/error/empty/populated, Tailwind sólo layout y color/tipo
// por tokens, copy vía i18n (useT), toasts con sonner.

import { useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { GraduationCap, Plus, Rocket, X } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import {
  deleteWorkflow,
  getWorkflow,
  listDesignRuns,
  listWorkflows,
  runWorkflow,
  type DesignRunListEntry,
  type DesignWorkflowSpec,
  type WorkflowIndexEntry,
  type WorkflowVersionDetail,
} from "@/lib/designWorkflows";
import { Skeleton } from "@/components/ui/skeleton";
import { DesignersView } from "@/components/designers/DesignersView";
import { useTourStore } from "@/store/tourStore";
import { useDesignRunNavigation } from "@/stores/designRunNavigation";
import { WorkflowBuilder, type StageId } from "./builder/WorkflowBuilder";
import { CampaignRunMonitor } from "./run/CampaignRunMonitor";
import { DesignTour, DESIGN_TOUR_ID } from "./DesignTour";
import { CampaignGallery, DesignQuoHero } from "./DesignHome";
import { ModuleHeader } from "@/components/shell/ModuleHeader";
import { ModuleTabs } from "@/components/shell/ModuleTabs";
import { STAGE_COLORS } from "@/components/pipeline/stages";

interface DesignWorkflowsViewProps {
  onNavigate?: (view: string) => void;
  /** Si false, la vista está oculta: el monitor de corridas no hace polling. */
  active?: boolean;
}

type Level =
  | { level: "list" }
  | { level: "builder"; initial: WorkflowVersionDetail | null }
  | { level: "run"; runId: string; workflowRef: string | null };

type ListTab = "campanas" | "corridas" | "artefactos";
type LoadState = "loading" | "error" | "ready";

const TOUR_BUILDER_STAGES: StageId[] = [
  "modelo",
  "datos",
  "aprendizaje",
  "mejora",
  "aceptacion",
  "pareto",
];

// ── Petición de pestaña inicial (cross-módulo, sin router) ─────────────────────
// Quien redirige hacia la vista unificada "Design" puede pedir en qué pestaña
// aterrizar (p. ej. el alias de navegación "designers" → pestaña Artefactos en
// page.tsx). Variable de módulo simple: la vista la consume (y limpia) cuando
// pasa a estar activa.
let pendingTab: ListTab | null = null;

/** Pide que la vista Design aterrice en `tab` la próxima vez que se active. */
export function requestDesignTab(tab: ListTab) {
  pendingTab = tab;
}

const outlineButtonStyle: CSSProperties = {
  background: "transparent",
  color: "var(--ink-muted)",
  border: "1px solid var(--surface-3)",
};

const PRIMARY =
  "inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]";
const GHOST =
  "inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-3)] px-3.5 text-sm font-semibold text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-[var(--electric)]";
const PAGE = "min-h-full bg-[var(--surface-0)] text-sm text-[var(--ink-primary)]";
const BODY = "mx-auto max-w-[1640px] px-6 pb-10 pt-5";

function truncate12(value: string | undefined | null): string {
  if (!value) return "—";
  return value.length > 12 ? value.slice(0, 12) : value;
}

/** Chip de status de corrida: SIEMPRE texto + color (nunca sólo color). */
function statusChip(status: string): { label: string; color: string } {
  switch (status) {
    case "running":
      return { label: "running", color: "var(--electric)" };
    case "done":
      return { label: "done", color: "var(--success)" };
    case "failed":
      return { label: "failed", color: "var(--error)" };
    case "stopped":
      return { label: "stopped", color: "var(--ink-dim)" };
    default:
      return { label: status || "—", color: "var(--ink-dim)" };
  }
}

export function DesignWorkflowsView({ onNavigate, active }: DesignWorkflowsViewProps) {
  const t = useT();
  const [level, setLevel] = useState<Level>({ level: "list" });
  const [tab, setTab] = useState<ListTab>("campanas");

  // ── Campañas (registry) ─────────────────────────────────────────────────────
  const [workflows, setWorkflows] = useState<WorkflowIndexEntry[]>([]);
  const [wfState, setWfState] = useState<LoadState>("loading");
  const [wfTick, setWfTick] = useState(0);

  // Spec de cada campaña publicada (cadena de etapas de su tarjeta), por name@version.
  const [specs, setSpecs] = useState<Record<string, DesignWorkflowSpec>>({});

  // ── Corridas ────────────────────────────────────────────────────────────────
  const [runs, setRuns] = useState<DesignRunListEntry[]>([]);
  const [runsState, setRunsState] = useState<LoadState>("loading");
  const [runsTick, setRunsTick] = useState(0);

  // ── Acciones en curso sobre cards ──────────────────────────────────────────
  const [launching, setLaunching] = useState<string | null>(null); // name@version
  const [opening, setOpening] = useState<string | null>(null); // name@version
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null); // name
  const [deleting, setDeleting] = useState<string | null>(null); // name

  // Campaña recién publicada desde el builder (resaltamos su card en la lista).
  const [recentlyPublished, setRecentlyPublished] = useState<string | null>(null);

  // Tour guiado (F5). Mismo patrón que DomainModelsView: hydrate() lee
  // localStorage y sólo puede hacerse desde un efecto (D-21, nunca en render).
  const startTour = useTourStore((s) => s.start);
  const activeTour = useTourStore((s) => s.activeTour);
  const tourStepIndex = useTourStore((s) => s.stepIndex);
  const tourCompleted = useTourStore((s) => s.completed);
  const hydrateTours = useTourStore((s) => s.hydrate);
  const [inviteDismissed, setInviteDismissed] = useState(false);

  useEffect(() => {
    hydrateTours();
  }, [hydrateTours]);

  const showTourInvite = !inviteDismissed && !tourCompleted.includes(DESIGN_TOUR_ID);

  // Corrida exacta pedida desde Sistemas (17-07, D-341): `openDesignRun(runId)`
  // deja el id en el store, `page.tsx` activa esta vista y aquí se consume y se
  // abre el nivel `run`. El setState va en el callback de la suscripción, no en
  // el cuerpo del efecto (mismo patrón que la de Phy en page.tsx).
  useEffect(() => {
    return useDesignRunNavigation.subscribe((state, prev) => {
      if (state.pendingRunId && state.pendingRunId !== prev.pendingRunId) {
        const runId = useDesignRunNavigation.getState().consumePending();
        if (runId) setLevel({ level: "run", runId, workflowRef: null });
      }
    });
  }, []);

  /**
   * Cada tramo del tour vive en una rama distinta de esta vista. El runner
   * avisa antes de cambiar el cursor para que la nueva ancla exista en el
   * mismo render que muestra el paso siguiente.
   */
  const navigateTour = useCallback((stepIndex: number) => {
    if (stepIndex === 0) {
      setLevel({ level: "list" });
      setTab("campanas");
      return;
    }
    if (stepIndex <= 7) {
      setLevel((current) =>
        current.level === "builder"
          ? current
          : { level: "builder", initial: null },
      );
      return;
    }
    setLevel({ level: "list" });
    setTab("corridas");
  }, []);

  const tourBuilderStage =
    activeTour === DESIGN_TOUR_ID && tourStepIndex >= 1 && tourStepIndex <= 7
      ? TOUR_BUILDER_STAGES[Math.min(tourStepIndex - 1, TOUR_BUILDER_STAGES.length - 1)]
      : undefined;

  // Consume la petición de pestaña inicial (requestDesignTab) cuando la vista
  // pasa a estar activa. Excepción documentada a la regla "sin setState síncrono
  // en cuerpo de useEffect": aquí sincronizamos con un sistema EXTERNO (la
  // variable de módulo pendingTab) en un one-shot condicional que se limpia al
  // consumirse — no hay riesgo de cascada de renders.
  useEffect(() => {
    if (!active || !pendingTab) return;
    const next = pendingTab;
    pendingTab = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTab(next);
    setLevel((l) => (l.level === "list" ? l : { level: "list" }));
  }, [active]);

  const reloadWorkflows = useCallback(() => {
    setWfState("loading");
    setWfTick((t) => t + 1);
  }, []);

  const reloadRuns = useCallback(() => {
    setRunsState("loading");
    setRunsTick((t) => t + 1);
  }, []);

  // Carga del registry (el setState vive en el callback async, no en el cuerpo
  // del efecto — patrón `let alive` del proyecto).
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const list = await listWorkflows();
        if (!alive) return;
        setWorkflows(list);
        setWfState("ready");
      } catch {
        if (alive) setWfState("error");
      }
    })();
    return () => {
      alive = false;
    };
  }, [wfTick]);

  // Detalle de las campañas aún sin spec en memoria (las versiones publicadas son inmutables,
  // así que basta pedir cada name@version una vez). El setState vive en el callback async.
  useEffect(() => {
    const missing = workflows.filter((wf) => !(`${wf.name}@${wf.version}` in specs));
    if (missing.length === 0) return;
    let alive = true;
    (async () => {
      const details = await Promise.all(missing.map((wf) => getWorkflow(wf.name, wf.version)));
      if (!alive) return;
      setSpecs((prev) => {
        const next = { ...prev };
        for (const d of details) if (d) next[`${d.name}@${d.version}`] = d.spec;
        return next;
      });
    })();
    return () => {
      alive = false;
    };
  }, [workflows, specs]);

  // Carga del listado de corridas.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const list = await listDesignRuns();
        if (!alive) return;
        setRuns(list);
        setRunsState("ready");
      } catch {
        if (alive) setRunsState("error");
      }
    })();
    return () => {
      alive = false;
    };
  }, [runsTick]);

  // ── Acciones ────────────────────────────────────────────────────────────────

  /** Lanza una campaña publicada; ok → nivel run. Errores → toast (sin throw). */
  const launch = useCallback(
    async (name: string, version: string) => {
      const key = `${name}@${version}`;
      setLaunching(key);
      const result = await runWorkflow(name, version);
      setLaunching(null);
      if ("validationErrors" in result) {
        toast.error(
          result.validationErrors[0]?.mensaje ??
            t("designWorkflows.list.toasts.validationFallback"),
        );
        return;
      }
      if ("error" in result) {
        toast.error(result.error);
        return;
      }
      setLevel({ level: "run", runId: result.run_id, workflowRef: result.workflow_ref || key });
    },
    [t],
  );

  /** Abre una versión publicada en el builder (nivel builder con initial). */
  const openInBuilder = useCallback(
    async (name: string, version: string) => {
      const key = `${name}@${version}`;
      setOpening(key);
      const detail = await getWorkflow(name, version);
      setOpening(null);
      if (!detail) {
        toast.error(t("designWorkflows.list.toasts.loadFailed", { key }));
        return;
      }
      setLevel({ level: "builder", initial: detail });
    },
    [t],
  );

  /** Elimina todas las versiones de una campaña (tras confirmación inline). */
  const removeWorkflow = useCallback(
    async (name: string) => {
      setDeleting(name);
      const ok = await deleteWorkflow(name);
      setDeleting(null);
      setConfirmDelete(null);
      if (!ok) {
        toast.error(t("designWorkflows.list.toasts.deleteFailed", { name }));
        return;
      }
      toast.success(t("designWorkflows.list.toasts.deleted", { name }));
      reloadWorkflows();
    },
    [reloadWorkflows, t],
  );

  const moduleHeader = (children?: React.ReactNode) => (
    <div data-tour="dw-hero">
      <ModuleHeader
        glyphColor={STAGE_COLORS.model}
        title={t("designWorkflows.nav.label")}
        subtitle={t("designWorkflows.layout.tagline")}
      >
        {children}
      </ModuleHeader>
    </div>
  );

  // ── Nivel builder ───────────────────────────────────────────────────────────
  if (level.level === "builder") {
    const crumbName = level.initial
      ? level.initial.name
      : t("designWorkflows.list.newCampaignCrumb");
    return (
      <div className={PAGE}>
        {moduleHeader(
          // Breadcrumb ligero: Campañas / {nombre}
          <nav aria-label={t("designWorkflows.list.breadcrumbRoot")} className="flex items-center gap-2 text-[13px]">
            <button
              type="button"
              onClick={() => setLevel({ level: "list" })}
              className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
            >
              {t("designWorkflows.list.breadcrumbRoot")}
            </button>
            <span aria-hidden="true" className="text-[var(--ink-dim)]">/</span>
            <span className="font-mono font-semibold">{crumbName}</span>
          </nav>,
        )}
        <div className={BODY}>
          <WorkflowBuilder
            initial={level.initial}
            tourStage={tourBuilderStage}
            onPublished={(name, version) => {
              // Primer (y único) callback: el builder se desmonta aquí, así que
              // su segunda invocación ("Lanzar") nunca ocurre — ver cabecera.
              setRecentlyPublished(`${name}@${version}`);
              setLevel({ level: "list" });
              setTab("campanas");
              reloadWorkflows();
              toast.success(
                t("designWorkflows.list.toasts.readyToLaunch", { name, version }),
              );
            }}
            onCancel={() => setLevel({ level: "list" })}
            onNavigate={onNavigate}
          />
        </div>
        <DesignTour onStepChange={navigateTour} />
      </div>
    );
  }

  // ── Nivel run ───────────────────────────────────────────────────────────────
  if (level.level === "run") {
    return (
      <div className={PAGE}>
        {moduleHeader(
          // Breadcrumb ligero: Campañas / {campaña o run}
          <nav aria-label={t("designWorkflows.list.breadcrumbRoot")} className="flex items-center gap-2 text-[13px]">
            <button
              type="button"
              onClick={() => {
                setLevel({ level: "list" });
                setTab("corridas");
                reloadRuns();
              }}
              className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
            >
              {t("designWorkflows.list.breadcrumbRoot")}
            </button>
            <span aria-hidden="true" className="text-[var(--ink-dim)]">/</span>
            <span className="font-mono font-semibold" title={level.runId}>
              {level.workflowRef ?? truncate12(level.runId)}
            </span>
          </nav>,
        )}
        <div className={BODY}>
          <CampaignRunMonitor
            runId={level.runId}
            active={active !== false}
            workflowRef={level.workflowRef}
            onBack={() => {
              setLevel({ level: "list" });
              setTab("corridas");
              reloadRuns();
            }}
          />
        </div>
        <DesignTour onStepChange={navigateTour} />
      </div>
    );
  }

  // ── Nivel lista ─────────────────────────────────────────────────────────────
  const tabs: { id: ListTab; label: string; count?: number }[] = [
    {
      id: "campanas",
      label: t("designWorkflows.list.tabs.campaigns"),
      ...(wfState === "ready" ? { count: workflows.length } : {}),
    },
    {
      id: "corridas",
      label: t("designWorkflows.list.tabs.runs"),
      ...(runsState === "ready" ? { count: runs.length } : {}),
    },
    { id: "artefactos", label: t("designWorkflows.list.tabs.artifacts") },
  ];

  return (
    <div className={PAGE}>
      {moduleHeader(
        <>
          <ModuleTabs
            ariaLabel={t("designWorkflows.layout.tabsLabel")}
            active={tab}
            onChange={(id) => setTab(id as ListTab)}
            tabs={tabs}
          />
          <div className="ml-auto flex flex-wrap items-center gap-3">
            {/* El primary eléctrico de la pantalla ("Nueva campaña") no cambia: el lanzador
                del tour es ghost. */}
            <button type="button" onClick={() => startTour(DESIGN_TOUR_ID)} className={GHOST}>
              <GraduationCap size={14} aria-hidden="true" />
              {t("designWorkflows.tour.launch")}
            </button>
            <button
              type="button"
              onClick={() => setLevel({ level: "builder", initial: null })}
              className={PRIMARY}
              style={{ background: "var(--electric)", color: "var(--surface-0)" }}
            >
              <Plus size={16} aria-hidden="true" />
              {t("designWorkflows.list.newCampaign")}
            </button>
          </div>
        </>,
      )}
      <div className={BODY}>
        {/* Invitación al tour: OFRECE, nunca autoarranca. Descartable. */}
        {showTourInvite && (
          <div
            className="mb-5 flex items-center gap-3 rounded-lg px-4 py-2.5"
            style={{
              background: "color-mix(in srgb, var(--electric) 8%, var(--surface-2))",
              border: "1px solid color-mix(in srgb, var(--electric) 25%, transparent)",
            }}
          >
            <GraduationCap size={16} style={{ color: "var(--electric)", flexShrink: 0 }} />
            <span
              className="text-[length:var(--text-sm)]"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
            >
              <strong style={{ color: "var(--ink-primary)" }}>
                {t("designWorkflows.tour.inviteTitle")}
              </strong>{" "}
              {t("designWorkflows.tour.inviteBody")}
            </span>
            <div className="ml-auto flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => startTour(DESIGN_TOUR_ID)}
                className="px-3 py-1.5 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
                style={{
                  background: "transparent",
                  color: "var(--electric)",
                  border: "1px solid rgba(58,160,255,0.45)",
                }}
              >
                {t("designWorkflows.tour.inviteStart")}
              </button>
              <button
                type="button"
                onClick={() => setInviteDismissed(true)}
                aria-label={t("designWorkflows.tour.inviteDismiss")}
                className="rounded p-1 transition-colors"
                style={{ color: "var(--ink-dim)" }}
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {/* ══ Tab Campañas ══ */}
        {tab === "campanas" && (
          <div className="flex flex-col gap-7">
            <DesignQuoHero />
            {/* Loading: 3 skeleton cards */}
            {wfState === "loading" && (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div
                    key={i}
                    className="rounded-xl p-6 flex flex-col gap-4"
                    style={{
                      background: "var(--surface-2)",
                      border: "1px solid rgba(255,255,255,0.06)",
                    }}
                  >
                    <Skeleton className="h-6 w-2/3" />
                    <Skeleton className="h-4 w-1/3" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-9 w-full mt-2" />
                  </div>
                ))}
              </div>
            )}

            {/* Error: alert inline + Reintentar (outline) */}
            {wfState === "error" && (
              <div
                className="rounded-xl p-5 flex flex-col gap-3"
                style={{
                  background: "var(--surface-2)",
                  border: "1px solid rgba(239,68,68,0.35)",
                }}
              >
                <p
                  className="text-[length:var(--text-sm)] font-semibold"
                  style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
                >
                  {t("designWorkflows.list.campaignsError")}
                </p>
                <p
                  className="text-[length:var(--text-sm)]"
                  style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
                >
                  {t("designWorkflows.list.campaignsErrorHint")}
                </p>
                <div>
                  <button
                    type="button"
                    onClick={reloadWorkflows}
                    className="px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
                    style={outlineButtonStyle}
                  >
                    {t("common.retry")}
                  </button>
                </div>
              </div>
            )}

            {/* Empty: estado centrado con CTA (el único primary de la pantalla) */}
            {wfState === "ready" && workflows.length === 0 && (
              <div
                className="flex flex-col items-center justify-center text-center"
                style={{ paddingTop: "48px", paddingBottom: "48px" }}
              >
                <Rocket size={48} style={{ color: "var(--ink-dim)" }} />
                <h2
                  className="mt-6 text-[length:var(--text-lg)] font-semibold"
                  style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
                >
                  {t("designWorkflows.list.empty.title")}
                </h2>
                <p
                  className="mt-2 max-w-md text-[length:var(--text-sm)]"
                  style={{
                    fontFamily: "var(--quasar-font-sans)",
                    color: "var(--ink-muted)",
                    lineHeight: 1.5,
                  }}
                >
                  {t("designWorkflows.list.empty.body")}
                </p>
                <button
                  type="button"
                  onClick={() => setLevel({ level: "builder", initial: null })}
                  className="mt-6 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-semibold transition-all"
                  style={{ background: "var(--electric)", color: "var(--surface-0)" }}
                >
                  <Plus size={14} />
                  {t("designWorkflows.list.newCampaign")}
                </button>
              </div>
            )}

            {/* Populated: galería con la cadena de etapas de cada campaña */}
            {wfState === "ready" && workflows.length > 0 && (
              <CampaignGallery
                workflows={workflows}
                specs={specs}
                recentlyPublished={recentlyPublished}
                launching={launching}
                opening={opening}
                confirmDelete={confirmDelete}
                deleting={deleting}
                onLaunch={(name, version) => void launch(name, version)}
                onOpen={(name, version) => void openInBuilder(name, version)}
                onAskDelete={setConfirmDelete}
                onDelete={(name) => void removeWorkflow(name)}
                onOpenRegistry={onNavigate ? () => onNavigate("domain-models") : undefined}
              />
            )}
          </div>
        )}

        {/* ══ Tab Corridas ══ */}
        {tab === "corridas" && (
          <div data-tour="dw-monitor">
            {runsState === "loading" && (
              <div className="flex flex-col gap-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            )}

            {runsState === "error" && (
              <div
                className="rounded-xl p-5 flex flex-col gap-3"
                style={{
                  background: "var(--surface-2)",
                  border: "1px solid rgba(239,68,68,0.35)",
                }}
              >
                <p
                  className="text-[length:var(--text-sm)] font-semibold"
                  style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
                >
                  {t("designWorkflows.list.runsError")}
                </p>
                <div>
                  <button
                    type="button"
                    onClick={reloadRuns}
                    className="px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
                    style={outlineButtonStyle}
                  >
                    {t("common.retry")}
                  </button>
                </div>
              </div>
            )}

            {runsState === "ready" && runs.length === 0 && (
              <p
                className="py-8 text-[length:var(--text-sm)]"
                style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
              >
                {t("designWorkflows.list.runsEmpty")}
              </p>
            )}

            {runsState === "ready" && runs.length > 0 && (
              <div
                className="rounded-xl overflow-hidden"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
              >
                <div className="overflow-x-auto">
                  <table style={{ borderCollapse: "collapse", width: "100%" }}>
                    <thead>
                      <tr>
                        {[
                          t("designWorkflows.list.runsTable.colRun"),
                          t("designWorkflows.list.runsTable.colStatus"),
                          t("designWorkflows.list.runsTable.colModel"),
                          t("designWorkflows.list.runsTable.colStrategy"),
                          t("designWorkflows.list.runsTable.colMode"),
                          "",
                        ].map(
                          (h, i) => (
                            <th
                              key={i}
                              className="px-4 py-2.5 text-left uppercase"
                              style={{
                                fontFamily: "var(--quasar-font-mono)",
                                fontSize: "var(--text-xs)",
                                letterSpacing: "0.15em",
                                color: "var(--ink-dim)",
                                borderBottom: "1px solid var(--border)",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {h}
                            </th>
                          ),
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {runs.map((run) => {
                        const chip = statusChip(run.status);
                        return (
                          <tr
                            key={run.run_id}
                            onClick={() =>
                              setLevel({ level: "run", runId: run.run_id, workflowRef: null })
                            }
                            className="cursor-pointer transition-colors hover:bg-[rgba(255,255,255,0.03)]"
                          >
                            <td
                              className="px-4 py-2.5"
                              style={{
                                fontFamily: "var(--quasar-font-mono)",
                                fontSize: "var(--text-sm)",
                                color: "var(--ink-primary)",
                                borderTop: "1px solid rgba(255,255,255,0.04)",
                                whiteSpace: "nowrap",
                              }}
                              title={run.run_id}
                            >
                              {truncate12(run.run_id)}
                            </td>
                            <td
                              className="px-4 py-2.5"
                              style={{ borderTop: "1px solid rgba(255,255,255,0.04)" }}
                            >
                              <span
                                className="inline-flex items-center rounded-full px-2.5 py-0.5"
                                style={{
                                  fontFamily: "var(--quasar-font-mono)",
                                  fontSize: "var(--text-xs)",
                                  color: chip.color,
                                  border: `1px solid color-mix(in srgb, ${chip.color} 35%, transparent)`,
                                }}
                              >
                                {chip.label}
                              </span>
                            </td>
                            <td
                              className="px-4 py-2.5"
                              style={{
                                fontFamily: "var(--quasar-font-mono)",
                                fontSize: "var(--text-sm)",
                                color: "var(--ink-muted)",
                                borderTop: "1px solid rgba(255,255,255,0.04)",
                                whiteSpace: "nowrap",
                              }}
                              title={run.domain_model_ref}
                            >
                              {run.domain_model_ref || "—"}
                            </td>
                            <td
                              className="px-4 py-2.5"
                              style={{
                                fontFamily: "var(--quasar-font-sans)",
                                fontSize: "var(--text-sm)",
                                color: "var(--ink-muted)",
                                borderTop: "1px solid rgba(255,255,255,0.04)",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {run.strategy || "—"}
                            </td>
                            <td
                              className="px-4 py-2.5"
                              style={{
                                fontFamily: "var(--quasar-font-sans)",
                                fontSize: "var(--text-sm)",
                                color: "var(--ink-muted)",
                                borderTop: "1px solid rgba(255,255,255,0.04)",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {run.mode || "—"}
                            </td>
                            <td
                              className="px-4 py-2.5"
                              style={{
                                fontFamily: "var(--quasar-font-sans)",
                                fontSize: "var(--text-xs)",
                                color: "var(--ink-dim)",
                                borderTop: "1px solid rgba(255,255,255,0.04)",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {run.persisted
                                ? t("designWorkflows.list.runsTable.persisted")
                                : ""}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ══ Tab Artefactos (catálogo embebido — ver decisión 2 en cabecera) ══ */}
        {tab === "artefactos" && <DesignersView embedded onNavigate={onNavigate} />}
      </div>
      <DesignTour onStepChange={navigateTour} />
    </div>
  );
}
