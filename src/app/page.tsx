"use client";

import "@/lib/monaco"; // antes que cualquier vista: fija de dónde se carga Monaco
import { useCallback, useEffect, useRef, useState, Suspense } from "react";
import dynamic from "next/dynamic";
import { Sidebar } from "@/components/layout/sidebar";
import { Navbar } from "@/components/layout/navbar";
import { DataView } from "@/components/data/DataView";
import { PipelineView } from "@/components/pipeline/PipelineView";
import { ConfirmDialog } from "@/components/pipeline/dialogs/ConfirmDialog";
import { createLeaveGate, leaveSnapshot, watchCloseRequests, watchPipelineOpen, type CloseBridge } from "@/components/pipeline/leaveGuard";
import { usePipelineStore } from "@/stores/pipeline";
import { DashboardBuilderView } from "@/components/dashboard-builder/DashboardBuilderView";
import { DomainModelsView } from "@/components/domain-models/DomainModelsView";
import { SystemsView } from "@/components/systems/SystemsView";
import {
  DesignWorkflowsView,
  requestDesignTab,
} from "@/components/design-workflows/DesignWorkflowsView";
import { AgentChatDrawer } from "@/components/agent/AgentView";
import { AgentPage } from "@/components/agent/AgentPage";
import { AiSetupGuideView } from "@/components/agent/AiSetupGuideView";
import { ExternalApprovalHost } from "@/components/agent/external/ExternalApprovalHost";
import { PhyModelsView } from "@/components/phy/PhyModelsView";
import { PrimeRadiantView } from "@/components/prime-radiant/PrimeRadiantView";
import { usePhyNavigation } from "@/stores/phyNavigation";
import { useDesignRunNavigation } from "@/stores/designRunNavigation";
import { CadStudioView } from "@/components/cad/CadStudioView";
import { useCadNavigation } from "@/stores/cadNavigation";
import { useSystemsNavigation } from "@/stores/systemsNavigation";
import { ProfileView } from "@/components/profile/ProfileView";
import { BlogView } from "@/components/blog/BlogView";
import { NotebooksView } from "@/components/notebooks/NotebooksView";

// NeuralNetView reads localStorage during initialization — skip SSR to avoid hydration mismatch
const NeuralNetView = dynamic(
  () => import("@/components/neural/NeuralNetView").then((m) => m.NeuralNetView),
  { ssr: false }
);
import { PerfBoundary } from "@/components/PerfBoundary"; // temporal (QUASAR_PERF)
import { onAgentEvent } from "@/lib/agent-events";
import { hasActiveChatService, restoreProviderFromBridge } from "@/lib/agent-api";
import { DemoAutoplay } from "@/components/demo/DemoAutoplay";
import { useDemoStore } from "@/store/demoStore";

export default function Home() {
  // El Agente es la entrada de la app (rediseño 2026-09-29): el antiguo Dashboard vive
  // ahora en órbita alrededor de la mascota, en el inicio del chat.
  const [activeView, setActiveViewRaw] = useState("agente");
  // Salir del módulo Pipelines con cambios sin guardar pide confirmación (C-19, S12): toda
  // navegación pasa por `setActiveView`, que consulta la guarda cuando la vista actual es Pipeline.
  const [leaveVars, setLeaveVars] = useState<{ name: string } | null>(null);
  const activeViewRef = useRef(activeView);
  useEffect(() => {
    activeViewRef.current = activeView;
  }, [activeView]);
  const [leaveGate] = useState(() =>
    createLeaveGate({
      snapshot: () => leaveSnapshot(usePipelineStore.getState()),
      saveVersion: async () => {
        await usePipelineStore.getState().saveVersion();
        return usePipelineStore.getState().save.state;
      },
      onAsk: setLeaveVars,
      onClose: () => setLeaveVars(null),
    }),
  );
  const setActiveView = useCallback(
    (view: string) => {
      if (activeViewRef.current === "pipeline" && view !== "pipeline") {
        leaveGate.request(() => setActiveViewRaw(view));
      } else {
        setActiveViewRaw(view);
      }
    },
    [leaveGate],
  );
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [chatOpen, setChatOpen] = useState(false);
  const { isDemoMode } = useDemoStore();

  // Alias defensivo (unificación Diseñadores → Design): "designers" ya no es una
  // vista propia — su catálogo vive embebido en la pestaña Artefactos de
  // "design-workflows". Cualquier navegación que aún llegue con "designers"
  // (switchView del agente, vistas antiguas) aterriza allí, en esa pestaña.
  const navigateTo = useCallback((view: string) => {
    // El Dashboard y Plantillas dejaron de ser vistas (Plantillas está obsoleta): quien aún
    // navegue a ellas —p. ej. un `switchView` del agente— aterriza en el Agente.
    if (view === "dashboard" || view === "templates") {
      setActiveView("agente");
      return;
    }
    if (view === "designers") {
      requestDesignTab("artefactos");
      setActiveView("design-workflows");
      return;
    }
    setActiveView(view);
  }, [setActiveView]);

  // Agent can request a view switch
  useEffect(() => {
    return onAgentEvent<{ view: string }>("switchView", ({ view }) => {
      if (view && view !== "agent") navigateTo(view);
    });
  }, [navigateTo]);

  // Re-apply saved provider on desktop startup before user activates chat.
  useEffect(() => {
    void restoreProviderFromBridge();
  }, []);

  const handleOpenChat = useCallback(() => {
    void hasActiveChatService().then((ok) => {
      if (ok) setChatOpen(true);
      else setActiveViewRaw("ai-setup");
    });
  }, []);

  const handleToggleChat = useCallback(() => {
    if (chatOpen) {
      setChatOpen(false);
      return;
    }
    handleOpenChat();
  }, [chatOpen, handleOpenChat]);

  // Un módulo pide ver el chat lateral (p. ej. QUO espera una aprobación) sin salir de su vista.
  useEffect(() => onAgentEvent("openChat", handleOpenChat), [handleOpenChat]);

  // "Abrir en Phy Models" desde un Modelo de Dominio derivado de Phy (08-28,
  // S4.2): `openPhyModel(id)` deja el id pendiente en el store; aquí sólo se
  // cambia la vista activa (suscripción al store externo, no setState en el
  // cuerpo del efecto). Quién selecciona el modelo (y consume el id) es
  // PhyModelsView.
  useEffect(() => {
    return usePhyNavigation.subscribe((state, prev) => {
      if (state.pendingModelId && state.pendingModelId !== prev.pendingModelId) {
        setActiveView("phy-models");
      }
    });
  }, [setActiveView]);

  // Corrida exacta de una hoja de dominio pedida desde Sistemas (17-07, D-341):
  // `openDesignRun(runId)` deja el id en el store; aquí sólo se activa la vista
  // Design (suscripción, sin setState en el cuerpo del efecto). Quién abre el
  // nivel `run` y consume el id es DesignWorkflowsView.
  useEffect(() => {
    return useDesignRunNavigation.subscribe((state, prev) => {
      if (state.pendingRunId && state.pendingRunId !== prev.pendingRunId) {
        setActiveView("design-workflows");
      }
    });
  }, [setActiveView]);

  // "Abrir en CAD" desde una corrida, un nodo del árbol o un generador publicado
  // (09-14, D-161): `openInCad(target)` deja el destino pendiente en el store; aquí
  // sólo se activa la vista. Quién lo consume (y abre el borrador) es la propia vista CAD.
  useEffect(() => {
    return useCadNavigation.subscribe((state, prev) => {
      if (state.pendingOpen && state.pendingOpen !== prev.pendingOpen) {
        setActiveView("cad");
      }
    });
  }, [setActiveView]);

  // «Abrir en el borrador» desde una tarjeta de `system_propose_draft` aprobada (22-16, SYS-55):
  // `openInSystems(target)` deja el destino pendiente; aquí sólo se activa la vista Sistemas. Quién
  // lo consume (y abre la autoría sobre el borrador del servidor) es `SystemsView`.
  useEffect(() => {
    return useSystemsNavigation.subscribe((state, prev) => {
      if (state.pendingOpen && state.pendingOpen !== prev.pendingOpen) {
        setActiveView("systems");
      }
    });
  }, [setActiveView]);

  // QUO crea o abre un pipeline (D-220): `requestOpen` deja el destino pendiente en el store; aquí
  // sólo se activa la vista Pipeline. Quién lo consume es PipelineView.
  useEffect(() => {
    return watchPipelineOpen(usePipelineStore, () => setActiveView("pipeline"));
  }, [setActiveView]);

  // Cerrar la ventana de Electron (S12): main pregunta por IPC y sólo cierra tras la confirmación;
  // la guarda decide si hay algo que perder. Sin el puente (navegador) no se registra nada.
  useEffect(() => {
    const bridge = (window as unknown as { __quasar__?: CloseBridge }).__quasar__;
    return watchCloseRequests(bridge, leaveGate);
  }, [leaveGate]);

  const drawerWidth = 420;
  const sidebarWidth = sidebarOpen ? 240 : 70;
  // La barra superior (con la hamburguesa de siempre) está en TODAS las vistas, también
  // en el Agente; sólo el modo demo la oculta.
  const showNavbar = !isDemoMode;

  return (
    <div className="h-screen overflow-hidden bg-[#181d23]">
      {/* Fixed left sidebar — el trigger del chat migró al navbar (D-88) */}
      <Sidebar
        activeView={activeView}
        onViewChange={navigateTo}
        isOpen={sidebarOpen}
        onToggle={() => setSidebarOpen((v) => !v)}
      />

      {/* Top Navbar — alberga el botón QUO que abre/cierra el chat (D-88) */}
      <div
        className={`fixed top-0 h-[62px] z-40 transition-all duration-300`}
        style={{
          left: sidebarWidth,
          // Con barra de título propia (Electron/Windows) el navbar ES la barra: llega
          // siempre al borde derecho y el drawer del chat empieza debajo. En navegador
          // --titlebar-chrome-h vale 0 y el navbar se detiene en el drawer como siempre.
          right: chatOpen ? `calc(${drawerWidth}px - min(${drawerWidth}px, var(--titlebar-h) * 1000))` : 0,
          display: showNavbar ? undefined : "none",
        }}
      >
        <Navbar
          onToggleSidebar={() => setSidebarOpen(!sidebarOpen)}
          chatOpen={chatOpen}
          onToggleChat={handleToggleChat}
          // ── Pill de continuidad cross-vista (D-128) ───────────────────────────
          // La pill vive en el navbar pero su visibilidad depende de la vista activa,
          // que sólo conoce este componente. Sin este prop la pill se pintaría también
          // DENTRO de la vista Agente, duplicando lo que el stream ya enseña.
          agentViewActive={activeView === "agente"}
          // ABRIR, no alternar: `onToggleChat` cerraría el drawer al hacer click en la
          // pill con el chat ya abierto — lo contrario de lo que el usuario pide. Y no
          // se toca `activeView`: si el usuario salió a Pipeline, fue por algo (D-128:
          // visibilidad sí, interrupción no).
          onOpenChat={handleOpenChat}
          // Menú de usuario (10-06): "Ajustes de perfil" cambia a la vista profile.
          onOpenProfile={() => navigateTo("profile")}
        />
      </div>

      {/* Scrollable main content */}
      <main
        className="relative overflow-hidden bg-[#181d23] transition-all duration-300"
        style={{
          height: showNavbar ? 'calc(100vh - 62px)' : '100vh',
          marginTop: showNavbar ? 62 : 0,
          marginLeft: isDemoMode ? 0 : sidebarWidth,
          marginRight: isDemoMode ? 0 : (chatOpen ? drawerWidth : 0),
        }}
      >
        <div style={{ display: activeView === "data"      ? "block" : "none", height: "100%", overflowY: "auto" }}><PerfBoundary id="DataView"><DataView /></PerfBoundary></div>
        <div style={{ display: activeView === "pipeline"  ? "flex" : "none", height: "100%", flexDirection: "column" }}><PerfBoundary id="PipelineView"><PipelineView activeView={activeView} /></PerfBoundary></div>
        <div style={{ display: activeView === "neural"    ? "flex" : "none", height: "100%", flexDirection: "column" }}><PerfBoundary id="NeuralNetView"><NeuralNetView activeView={activeView} /></PerfBoundary></div>
        <div style={{ display: activeView === "dashboard-builder" ? "flex" : "none", height: "100%", flexDirection: "column" }}><PerfBoundary id="DashboardBuilderView"><DashboardBuilderView /></PerfBoundary></div>
        <div style={{ display: activeView === "domain-models" ? "block" : "none", height: "100%", overflowY: "auto" }}>
          <PerfBoundary id="DomainModelsView"><DomainModelsView onNavigate={navigateTo} active={activeView === "domain-models"} /></PerfBoundary>
        </div>
        <div style={{ display: activeView === "systems" ? "block" : "none", height: "100%", overflowY: "auto" }}>
          <PerfBoundary id="SystemsView"><SystemsView active={activeView === "systems"} /></PerfBoundary>
        </div>
        <div style={{ display: activeView === "design-workflows" ? "block" : "none", height: "100%", overflowY: "auto" }}>
          <PerfBoundary id="DesignWorkflowsView"><DesignWorkflowsView onNavigate={navigateTo} active={activeView === "design-workflows"} /></PerfBoundary>
        </div>
        <div style={{ display: activeView === "agente" ? "flex" : "none", height: "100%", flexDirection: "column" }}>
          <PerfBoundary id="AgentPage"><AgentPage active={activeView === "agente"} onNavigate={navigateTo} /></PerfBoundary>
        </div>
        <div style={{ display: activeView === "ai-setup" ? "block" : "none", height: "100%", overflowY: "auto" }}>
          <AiSetupGuideView
            active={activeView === "ai-setup"}
            onActivated={() => {
              setActiveViewRaw("agente");
              setChatOpen(false);
            }}
            onBack={() => setActiveViewRaw("agente")}
          />
        </div>
        <div style={{ display: activeView === "phy-models" ? "block" : "none", height: "100%", overflowY: "auto" }}>
          <PerfBoundary id="PhyModelsView"><PhyModelsView active={activeView === "phy-models"} /></PerfBoundary>
        </div>
        {/* Vista CAD (09-14, D-161/H-7): montada oculta con `active` — el visor no crea WebGL a ciegas. */}
        <div style={{ display: activeView === "prime-radiant" ? "block" : "none", height: "100%", overflowY: "auto" }}>
          <PerfBoundary id="PrimeRadiantView"><PrimeRadiantView active={activeView === "prime-radiant"} /></PerfBoundary>
        </div>
        <div style={{ display: activeView === "cad" ? "flex" : "none", height: "100%", flexDirection: "column" }}>
          <PerfBoundary id="CadStudioView"><CadStudioView active={activeView === "cad"} /></PerfBoundary>
        </div>
        {/* Notebooks (ADR 0023): oculta suelta su canal de eventos; el kernel sigue en el backend. */}
        <div style={{ display: activeView === "notebooks" ? "block" : "none", height: "100%" }}>
          <NotebooksView active={activeView === "notebooks"} />
        </div>
        {/* Ajustes de perfil (10-06): página completa, misma convención de montaje oculto. */}
        <div style={{ display: activeView === "profile" ? "block" : "none", height: "100%", overflowY: "auto" }}>
          <PerfBoundary id="ProfileView"><ProfileView /></PerfBoundary>
        </div>
        {/* Blog (10-09): lista + editor de artículos; pide la lista la primera vez que se activa. */}
        <div style={{ display: activeView === "blog" ? "flex" : "none", height: "100%", flexDirection: "column", overflowY: "auto" }}>
          <PerfBoundary id="BlogView"><BlogView active={activeView === "blog"} /></PerfBoundary>
        </div>
      </main>

      {/* Agent chat drawer — fixed right panel */}
      {chatOpen && (
        <div
          className="fixed right-0 z-50 flex flex-col border-l"
          style={{
            // Bajo la barra de título propia (0 en navegador): ahí están los botones de ventana.
            top: "var(--titlebar-chrome-h)",
            height: "calc(100vh - var(--titlebar-chrome-h))",
            width: drawerWidth,
            backgroundColor: "#181d23",
            borderColor: "rgba(0,240,255,0.12)",
            boxShadow: "-4px 0 32px rgba(0,0,0,0.5), -1px 0 0 rgba(0,240,255,0.06)",
          }}
        >
          <AgentChatDrawer onClose={() => setChatOpen(false)} />
        </div>
      )}

      {/* Aprobaciones pedidas por agentes externos vía el servidor MCP local (ADR 0006):
          globales, no dentro del chat — el agente externo no sabe en qué vista está el usuario. */}
      <ExternalApprovalHost />

      <ConfirmDialog
        open={leaveVars !== null}
        kind="leave"
        vars={leaveVars ?? {}}
        onPrimary={() => void leaveGate.choose("save")}
        onSecondary={() => void leaveGate.choose("discard")}
        onCancel={() => void leaveGate.choose("cancel")}
      />

      {/* Demo mode: URL-based autoplay (needs Suspense for useSearchParams) */}
      <Suspense>
        <DemoAutoplay />
      </Suspense>
    </div>
  );
}
