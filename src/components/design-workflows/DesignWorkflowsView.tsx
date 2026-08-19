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
import { FolderOpen, GraduationCap, Plus, Rocket, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import {
  deleteWorkflow,
  getWorkflow,
  listDesignRuns,
  listWorkflows,
  runWorkflow,
  type DesignRunListEntry,
  type WorkflowIndexEntry,
  type WorkflowVersionDetail,
} from "@/lib/designWorkflows";
import { Skeleton } from "@/components/ui/skeleton";
import { DesignersView } from "@/components/designers/DesignersView";
import { useTourStore } from "@/store/tourStore";
import { WorkflowBuilder, type StageId } from "./builder/WorkflowBuilder";
import { CampaignRunMonitor } from "./run/CampaignRunMonitor";
import { DesignTour, DESIGN_TOUR_ID } from "./DesignTour";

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

const outlineDestructiveStyle: CSSProperties = {
  background: "transparent",
  color: "var(--error)",
  border: "1px solid rgba(239,68,68,0.45)",
};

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

  // ── Nivel builder ───────────────────────────────────────────────────────────
  if (level.level === "builder") {
    const crumbName = level.initial
      ? level.initial.name
      : t("designWorkflows.list.newCampaignCrumb");
    return (
      <div className="min-h-full" style={{ background: "var(--surface-1)" }}>
        <div className="max-w-7xl mx-auto px-8 pt-10 pb-12">
          {/* Breadcrumb ligero: Campañas / {nombre} */}
          <div className="mb-6 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLevel({ level: "list" })}
              className="text-[length:var(--text-sm)] transition-colors"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
            >
              {t("designWorkflows.list.breadcrumbRoot")}
            </button>
            <span style={{ color: "var(--ink-dim)", fontSize: "var(--text-sm)" }}>/</span>
            <span
              className="text-[length:var(--text-sm)]"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
            >
              {crumbName}
            </span>
          </div>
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
      <div className="min-h-full" style={{ background: "var(--surface-1)" }}>
        <div className="max-w-7xl mx-auto px-8 pt-10 pb-12">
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
  const tabs: { id: ListTab; label: string }[] = [
    { id: "campanas", label: t("designWorkflows.list.tabs.campaigns") },
    { id: "corridas", label: t("designWorkflows.list.tabs.runs") },
    { id: "artefactos", label: t("designWorkflows.list.tabs.artifacts") },
  ];

  return (
    <div className="min-h-full" style={{ background: "var(--surface-1)" }}>
      <div className="max-w-6xl mx-auto px-8 pt-10 pb-8">
        {/* Hero. El primary eléctrico de la pantalla ("Nueva campaña") no
            cambia: el lanzador del tour es ghost/outline. */}
        <div className="mb-8 flex items-start justify-between gap-6" data-tour="dw-hero">
          <div>
            <h1
              className="text-[length:var(--text-xl)] font-semibold leading-tight"
              style={{ fontFamily: "var(--quasar-font-display)", color: "var(--ink-primary)" }}
            >
              {t("designWorkflows.list.title")}
            </h1>
            <p
              className="mt-2 max-w-2xl text-[length:var(--text-sm)]"
              style={{
                fontFamily: "var(--quasar-font-sans)",
                color: "var(--ink-muted)",
                lineHeight: 1.5,
              }}
            >
              {t("designWorkflows.list.intro")}
            </p>
          </div>
          <div className="shrink-0 flex items-center gap-2">
            <button
              type="button"
              onClick={() => startTour(DESIGN_TOUR_ID)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
              style={outlineButtonStyle}
            >
              <GraduationCap size={14} />
              {t("designWorkflows.tour.launch")}
            </button>
          </div>
        </div>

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

        {/* Tabs custom con tokens (patrón DomainModelsView) */}
        <div
          className="flex items-center gap-1 mb-6"
          style={{ borderBottom: "1px solid var(--border)" }}
        >
          {tabs.map(({ id, label }) => {
            const isActive = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className="px-4 py-2 text-[length:var(--text-sm)] font-medium transition-colors"
                style={{
                  fontFamily: "var(--quasar-font-sans)",
                  color: isActive ? "var(--ink-primary)" : "var(--ink-dim)",
                  borderBottom: isActive ? "2px solid var(--electric)" : "2px solid transparent",
                  marginBottom: "-1px",
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* ══ Tab Campañas ══ */}
        {tab === "campanas" && (
          <>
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

            {/* Populated: toolbar (primary único) + grid de cards */}
            {wfState === "ready" && workflows.length > 0 && (
              <>
                <div className="mb-5 flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => setLevel({ level: "builder", initial: null })}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-semibold transition-all"
                    style={{ background: "var(--electric)", color: "var(--surface-0)" }}
                  >
                    <Plus size={14} />
                    {t("designWorkflows.list.newCampaign")}
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                  {workflows.map((wf) => {
                    const key = `${wf.name}@${wf.version}`;
                    const isRecent = recentlyPublished === key;
                    const isConfirming = confirmDelete === wf.name;
                    return (
                      <div
                        key={key}
                        className="rounded-xl p-5 flex flex-col gap-3"
                        style={{
                          background: "var(--surface-2)",
                          border: isRecent
                            ? "1px solid color-mix(in srgb, var(--electric) 45%, transparent)"
                            : "1px solid rgba(255,255,255,0.06)",
                        }}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <span
                            className="truncate text-[length:var(--text-sm)]"
                            style={{
                              fontFamily: "var(--quasar-font-mono)",
                              color: "var(--ink-primary)",
                            }}
                            title={key}
                          >
                            {key}
                          </span>
                          {isRecent && (
                            <span
                              className="shrink-0 rounded-full px-2 py-0.5 text-[length:var(--text-xs)]"
                              style={{
                                fontFamily: "var(--quasar-font-mono)",
                                color: "var(--electric)",
                                border: "1px solid color-mix(in srgb, var(--electric) 35%, transparent)",
                              }}
                            >
                              {t("designWorkflows.list.card.recentlyPublished")}
                            </span>
                          )}
                        </div>

                        {/* Chip del Modelo de Dominio ancla */}
                        <div>
                          <span
                            className="inline-flex max-w-full items-center rounded-full px-2.5 py-1 text-[length:var(--text-xs)]"
                            style={{
                              fontFamily: "var(--quasar-font-mono)",
                              color: "var(--ink-muted)",
                              background: "var(--surface-3)",
                              border: "1px solid var(--border)",
                            }}
                            title={wf.domain_model_ref}
                          >
                            <span className="truncate">{wf.domain_model_ref || "—"}</span>
                          </span>
                        </div>

                        <span
                          className="text-[length:var(--text-xs)]"
                          style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}
                          title={wf.sha256}
                        >
                          sha {truncate12(wf.sha256)}
                        </span>

                        {isConfirming ? (
                          <div className="mt-1 flex items-center gap-2 flex-wrap">
                            <span
                              className="text-[length:var(--text-sm)]"
                              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
                            >
                              {t("designWorkflows.list.card.deleteQuestion")}
                            </span>
                            <button
                              type="button"
                              disabled={deleting === wf.name}
                              onClick={() => void removeWorkflow(wf.name)}
                              className="px-3 py-1.5 rounded-lg text-[length:var(--text-sm)] font-medium transition-all disabled:opacity-60"
                              style={outlineDestructiveStyle}
                            >
                              {deleting === wf.name
                                ? t("designWorkflows.list.card.deleting")
                                : t("common.delete")}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(null)}
                              className="px-3 py-1.5 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
                              style={outlineButtonStyle}
                            >
                              {t("common.cancel")}
                            </button>
                          </div>
                        ) : (
                          <div className="mt-1 flex items-center gap-2">
                            <button
                              type="button"
                              disabled={launching === key}
                              onClick={() => void launch(wf.name, wf.version)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[length:var(--text-sm)] font-medium transition-all disabled:opacity-60"
                              style={{
                                background: "transparent",
                                color: "var(--electric)",
                                border: "1px solid color-mix(in srgb, var(--electric) 40%, transparent)",
                              }}
                            >
                              <Rocket size={14} />
                              {launching === key
                                ? t("designWorkflows.list.card.launching")
                                : t("designWorkflows.list.card.launch")}
                            </button>
                            <button
                              type="button"
                              disabled={opening === key}
                              onClick={() => void openInBuilder(wf.name, wf.version)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[length:var(--text-sm)] font-medium transition-all disabled:opacity-60"
                              style={outlineButtonStyle}
                            >
                              <FolderOpen size={14} />
                              {opening === key
                                ? t("designWorkflows.list.card.opening")
                                : t("designWorkflows.list.card.open")}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(wf.name)}
                              aria-label={t("designWorkflows.list.card.deleteAria", {
                                name: wf.name,
                              })}
                              className="ml-auto inline-flex items-center px-2.5 py-1.5 rounded-lg transition-all"
                              style={outlineDestructiveStyle}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </>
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
