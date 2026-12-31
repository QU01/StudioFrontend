"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Database, GitBranch, Brain, LayoutPanelTop, Atom, Fan, Workflow, Cuboid, PenLine, Network, NotebookPen,
  Plus, Search, MoreHorizontal, Pencil, Trash2, ChevronDown,
  ExternalLink, LogOut, Settings2, X, Folder, FolderPlus, FolderInput,
  type LucideIcon,
} from "lucide-react";
import { useT, type Translate } from "@/lib/i18n";
import { useAuth } from "@/components/auth/AuthContext";
import { publicProfileUrl } from "@/lib/auth";
import { initialsFor } from "@/components/profile/AvatarUpload";
import {
  convertSessionToProject,
  createAgentProject,
  createAgentSession,
  deleteAgentProject,
  deleteAgentSession,
  hasActiveChatService,
  renameAgentProject,
  renameAgentSession,
  type AgentProject,
  type AgentSession,
} from "@/lib/agent-api";
import { filterGrouped, groupSessionsByProject } from "@/lib/agentProjects";
import { useAgentStream } from "@/stores/agentStream";
import { useAgentSessions } from "@/stores/agentSessions";
import { useAgentProjects } from "@/stores/agentProjects";

// ── Barra lateral ──────────────────────────────────────────────────────────────────
// Estructura (2026-09-29): el Agente es la entrada de la app, así que ya no hay botones
// "Dashboard" ni "Agente". Arriba «Nuevo chat» y «Buscar», después los chats (la lista
// REAL del backend, D-123) con sus opciones, debajo las herramientas y al pie la cuenta.
// Aspecto: el de siempre — logo de Quasar, tokens de superficie/tinta, cabeceras mono y
// la barra de acento del elemento activo.

interface NavItem {
  icon: LucideIcon;
  label: string;
  id: string;
  labelKey?: string;
}

interface SidebarProps {
  activeView: string;
  onViewChange: (view: string) => void;
  isOpen: boolean;
  /** Expande la barra (lo usan Buscar y Ctrl+K con la barra contraída). El control de
   *  contraer/expandir es la hamburguesa del navbar, presente en todas las vistas. */
  onToggle?: () => void;
  // Props conservadas como opcionales para no romper llamadas antiguas (D-88).
  chatOpen?: boolean;
  onToggleChat?: () => void;
}

const TOOLS: NavItem[] = [
  { icon: Brain, label: "Prime Radiant", id: "prime-radiant" },
  { icon: Database,       label: "Data",              id: "data" },
  { icon: GitBranch,      label: "Pipeline",          id: "pipeline" },
  { icon: Brain,          label: "Neural Net",        id: "neural" },
  { icon: NotebookPen,    label: "Notebooks",         id: "notebooks",        labelKey: "notebooks.nav.label" },
  { icon: LayoutPanelTop, label: "Dashboard Builder", id: "dashboard-builder" },
  // Entrada unificada "Design": campañas + corridas + catálogo de artefactos.
  { icon: Workflow,       label: "Design",            id: "design-workflows", labelKey: "designWorkflows.nav.label" },
  { icon: Atom,           label: "Modelos de Dominio",id: "domain-models",    labelKey: "domainModels.nav.label" },
  { icon: Network,        label: "Sistemas",          id: "systems",          labelKey: "systems.nav.label" },
  { icon: Fan,            label: "Phy Models",        id: "phy-models" },
  { icon: Cuboid,         label: "CAD",               id: "cad",              labelKey: "cad.nav.label" },
  { icon: PenLine,        label: "Blog",              id: "blog",             labelKey: "blog.nav.label" },
];

// Preferencia de UI (D-124 sólo prohíbe secretos en el cliente).
const LS_TOOLS_EXPANDED = "sidebar.tools.expanded";

const SECTION_HEADER: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "10px",
  fontWeight: 500,
  textTransform: "uppercase",
  letterSpacing: "0.20em",
  color: "var(--ink-dim)",
};

const MENU: React.CSSProperties = {
  background: "var(--surface-2)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius-md)",
  boxShadow: "0 10px 30px rgba(0,0,0,0.5)",
  padding: "6px 0",
};

/** `last_update_time` de ADK viene en segundos; se acepta también en milisegundos. */
function aMs(t: number): number {
  return t < 1e12 ? t * 1000 : t;
}

function haceCuanto(ts: number, t: Translate): string {
  const s = Math.max(0, (Date.now() - aMs(ts)) / 1000);
  if (s < 60) return t("shell.sidebar.agoNow");
  if (s < 3600) return t("shell.sidebar.agoMin", { n: Math.floor(s / 60) });
  if (s < 86400) return t("shell.sidebar.agoHours", { n: Math.floor(s / 3600) });
  if (s < 86400 * 7) return t("shell.sidebar.agoDays", { n: Math.floor(s / 86400) });
  if (s < 86400 * 60) return t("shell.sidebar.agoWeeks", { n: Math.floor(s / (86400 * 7)) });
  return t("shell.sidebar.agoMonths", { n: Math.floor(s / (86400 * 30)) });
}

/** Grupo de fecha de un chat, como clave del diccionario (`shell.sidebar.*`). */
type Grupo = "today" | "thisWeek" | "older";

function grupoDe(ts: number): Grupo {
  const d = new Date(aMs(ts));
  const hoy = new Date();
  const inicioHoy = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()).getTime();
  if (d.getTime() >= inicioHoy) return "today";
  if (d.getTime() >= inicioHoy - 6 * 86400000) return "thisWeek";
  return "older";
}

/** Barra de acento del elemento activo (la de siempre). */
function AccentBar() {
  return (
    <span
      className="absolute left-0 top-1/2 -translate-y-1/2 rounded-r"
      style={{ width: "3px", height: "18px", background: "var(--gradient-bar)", boxShadow: "var(--glow-electric)" }}
    />
  );
}

export function Sidebar({ activeView, onViewChange, isOpen, onToggle }: SidebarProps) {
  const t = useT();
  const sessionId = useAgentStream((s) => s.sessionId);
  const isStreaming = useAgentStream((s) => s.isStreaming);
  const switchSession = useAgentStream((s) => s.switchSession);
  const setSessionId = useAgentStream((s) => s.setSessionId);
  const clear = useAgentStream((s) => s.clear);
  const sessions = useAgentSessions((s) => s.sessions);
  const refreshSessions = useAgentSessions((s) => s.refresh);
  const projects = useAgentProjects((s) => s.projects);
  const refreshProjects = useAgentProjects((s) => s.refresh);
  // Chats y proyectos se refrescan juntos: el `project_id` de cada fila y los chats de cada
  // proyecto tienen que verse coherentes (ADR 0018).
  const refresh = useCallback(async () => {
    await Promise.all([refreshSessions(), refreshProjects()]);
  }, [refreshSessions, refreshProjects]);

  const [buscando, setBuscando] = useState(false);
  const [consulta, setConsulta] = useState("");
  // Menú abierto y renombrado en curso: id del chat, o `p:<id>` para un proyecto.
  const [menuDe, setMenuDe] = useState<string | null>(null);
  const [renombrando, setRenombrando] = useState<string | null>(null);
  const [borrador, setBorrador] = useState("");
  const [porBorrar, setPorBorrar] = useState<AgentSession | null>(null);
  const [proyectoPorBorrar, setProyectoPorBorrar] = useState<AgentProject | null>(null);
  const [plegados, setPlegados] = useState<ReadonlySet<string>>(() => new Set());
  const [creandoProyecto, setCreandoProyecto] = useState(false);
  const [nombreProyecto, setNombreProyecto] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);
  const [toolsAbiertas, setToolsAbiertas] = useState(true);
  const buscarRef = useRef<HTMLInputElement>(null);

  // Preferencia de herramientas plegadas: se lee tras montar (el SSR no ve localStorage).
  useEffect(() => {
    let guardado: string | null = null;
    try {
      guardado = window.localStorage.getItem(LS_TOOLS_EXPANDED);
    } catch {
      guardado = null;
    }
    if (guardado === "0") queueMicrotask(() => setToolsAbiertas(false));
  }, []);

  const alternarTools = useCallback(() => {
    setToolsAbiertas((v) => {
      try {
        window.localStorage.setItem(LS_TOOLS_EXPANDED, v ? "0" : "1");
      } catch {
        /* sin almacenamiento: la preferencia dura la sesión */
      }
      return !v;
    });
  }, []);

  // La lista se pide al montar, al cambiar de chat y cuando un turno termina (el backend
  // titula el chat con el primer mensaje).
  const streamingPrevio = useRef(isStreaming);
  useEffect(() => {
    void refresh();
  }, [sessionId, refresh]);
  // Y cada vez que el socket del agente (re)conecta: en un arranque en frío el backend puede
  // tardar más que la espera de Electron, y la petición del montaje falla y degrada a [] —
  // la barra se quedaba vacía hasta crear un chat. El socket conectado = backend arriba.
  const connected = useAgentStream((s) => s.connected);
  useEffect(() => {
    if (connected) void refresh();
  }, [connected, refresh]);
  useEffect(() => {
    const antes = streamingPrevio.current;
    streamingPrevio.current = isStreaming;
    if (antes && !isStreaming) void refresh();
  }, [isStreaming, refresh]);

  const nuevoChat = useCallback(async (projectId?: string) => {
    if (!(await hasActiveChatService())) {
      onViewChange("ai-setup");
      return;
    }
    onViewChange("agente");
    const creada = await createAgentSession(projectId);
    if (!creada) return; // el backend no respondió: no se finge un chat que no existe
    clear();
    setSessionId(creada.id);
    void refresh();
  }, [onViewChange, clear, setSessionId, refresh]);

  const crearProyecto = useCallback(async () => {
    const nombre = nombreProyecto.trim();
    setCreandoProyecto(false);
    setNombreProyecto("");
    if (!nombre) return;
    if (await createAgentProject(nombre)) void refresh();
    else setAviso(t("shell.sidebar.projectCreateFailed"));
  }, [nombreProyecto, refresh, t]);

  const convertir = useCallback(
    async (s: AgentSession) => {
      setMenuDe(null);
      const { error } = await convertSessionToProject(s.id);
      if (error) setAviso(t("shell.sidebar.convertFailed", { error }));
      await refresh();
    },
    [refresh, t],
  );

  const alternarProyecto = useCallback((id: string) => {
    setPlegados((prev) => {
      const sig = new Set(prev);
      if (sig.has(id)) sig.delete(id);
      else sig.add(id);
      return sig;
    });
  }, []);

  const abrirChat = useCallback(
    async (id: string) => {
      setMenuDe(null);
      if (!(await hasActiveChatService())) {
        onViewChange("ai-setup");
        return;
      }
      onViewChange("agente");
      if (id !== sessionId) await switchSession(id);
    },
    [onViewChange, sessionId, switchSession],
  );

  const abrirBusqueda = useCallback(() => {
    setBuscando(true);
    queueMicrotask(() => buscarRef.current?.focus());
  }, []);

  // Atajos: Ctrl/⌘+K busca; Ctrl/⌘+N (o Ctrl+Shift+O, que el navegador no reserva) abre
  // un chat nuevo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "k") {
        e.preventDefault();
        if (!isOpen) onToggle?.();
        abrirBusqueda();
      } else if (k === "n" || (k === "o" && e.shiftKey)) {
        e.preventDefault();
        void nuevoChat();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [abrirBusqueda, nuevoChat, isOpen, onToggle]);

  // Cerrar el menú de un chat al hacer click fuera o con Escape.
  useEffect(() => {
    if (!menuDe) return;
    const fuera = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (!el.closest?.("[data-chat-menu]")) setMenuDe(null);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuDe(null);
    };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", esc);
    };
  }, [menuDe]);

  const confirmarRenombrado = useCallback(
    async (id: string) => {
      const titulo = borrador.trim();
      setRenombrando(null);
      if (!titulo) return;
      const ok = id.startsWith("p:")
        ? await renameAgentProject(id.slice(2), titulo)
        : await renameAgentSession(id, titulo);
      if (ok) void refresh();
    },
    [borrador, refresh],
  );

  const eliminarProyecto = useCallback(async () => {
    const objetivo = proyectoPorBorrar;
    if (!objetivo) return;
    setProyectoPorBorrar(null);
    if (await deleteAgentProject(objetivo.id)) void refresh();
  }, [proyectoPorBorrar, refresh]);

  const eliminar = useCallback(async () => {
    const objetivo = porBorrar;
    if (!objetivo) return;
    setPorBorrar(null);
    if (!(await deleteAgentSession(objetivo.id))) return;
    await refresh();
    if (objetivo.id !== sessionId) return;
    // Se borró el chat ACTIVO: saltar al más reciente que quede o crear uno nuevo.
    const siguiente = (sessions ?? []).find((s) => s.id !== objetivo.id);
    if (siguiente) {
      await switchSession(siguiente.id);
      return;
    }
    const creada = await createAgentSession();
    clear();
    setSessionId(creada?.id ?? null);
    void refresh();
  }, [porBorrar, sessionId, sessions, refresh, switchSession, clear, setSessionId]);

  // ADR 0018: los chats de un proyecto van bajo su proyecto; los sueltos, por fecha como
  // siempre. La búsqueda filtra en los dos sitios.
  const agrupados = useMemo(
    () => groupSessionsByProject(sessions ?? [], projects ?? []),
    [sessions, projects],
  );
  const filtrados = useMemo(
    () => filterGrouped(agrupados, consulta, t("shell.sidebar.defaultTitle")),
    [agrupados, consulta, t],
  );
  const chatsDeProyecto = useMemo(
    () => new Map(agrupados.projects.map((g) => [g.project.id, g.sessions.length])),
    [agrupados],
  );

  const grupos = useMemo(() => {
    const orden: Grupo[] = ["today", "thisWeek", "older"];
    const mapa = new Map<Grupo, AgentSession[]>();
    for (const s of filtrados.loose) {
      const g = grupoDe(s.last_update_time || 0);
      mapa.set(g, [...(mapa.get(g) ?? []), s]);
    }
    return orden.filter((g) => mapa.has(g)).map((g) => ({ nombre: g, items: mapa.get(g)! }));
  }, [filtrados]);

  const estiloRenombrado: React.CSSProperties = {
    height: 34,
    background: "var(--surface-3)",
    border: "1px solid var(--electric)",
    outline: "none",
    color: "var(--ink-primary)",
    fontFamily: "var(--quasar-font-sans)",
    fontSize: "13.5px",
  };

  /** Fila de un chat (suelto o dentro de un proyecto, con sangría). */
  const filaChat = (s: AgentSession, sangria = 0) => {
    const activo = s.id === sessionId && activeView === "agente";
    const titulo = s.title || t("shell.sidebar.defaultTitle");
    if (renombrando === s.id) {
      return (
        <input
          key={s.id}
          autoFocus
          value={borrador}
          onChange={(e) => setBorrador(e.target.value)}
          onBlur={() => void confirmarRenombrado(s.id)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void confirmarRenombrado(s.id);
            if (e.key === "Escape") setRenombrando(null);
          }}
          aria-label={t("shell.sidebar.renameAria", { title: titulo })}
          className="rounded my-0.5 px-3"
          style={{ ...estiloRenombrado, marginLeft: sangria }}
        />
      );
    }
    const turnoEnCurso = s.id === sessionId && isStreaming;
    return (
      <div key={s.id} className="relative" data-chat-menu={menuDe === s.id ? "" : undefined}>
        <div
          className="sb-item relative flex items-center gap-2 rounded my-0.5"
          data-active={activo ? "true" : "false"}
          style={{ height: 34, paddingRight: 4, marginLeft: sangria }}
        >
          {activo && <AccentBar />}
          <button
            type="button"
            onClick={() => void abrirChat(s.id)}
            title={titulo}
            className="hitl-focusable"
            style={{
              flex: 1,
              minWidth: 0,
              height: "100%",
              padding: "0 0 0 12px",
              background: "transparent",
              border: "none",
              color: "inherit",
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "13.5px",
              fontWeight: "inherit",
              textAlign: "left",
              cursor: "pointer",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
              letterSpacing: "0.01em",
            }}
          >
            {titulo}
          </button>
          {turnoEnCurso && (
            <span
              title={t("shell.sidebar.runningTurn")}
              className="animate-status-pulse"
              style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--electric)", boxShadow: "var(--glow-electric)", flexShrink: 0 }}
            />
          )}
          <span
            className="sb-time"
            style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "11px", color: "var(--ink-dim)", flexShrink: 0, paddingRight: 6 }}
          >
            {s.last_update_time ? haceCuanto(s.last_update_time, t) : ""}
          </span>
          <MoreButton
            label={t("shell.sidebar.chatOptions", { title: titulo })}
            open={menuDe === s.id}
            onClick={() => setMenuDe((v) => (v === s.id ? null : s.id))}
          />
        </div>
        {menuDe === s.id && (
          <div
            role="menu"
            data-chat-menu=""
            className="absolute right-0 z-50 w-[200px] animate-fade-in-up"
            style={{ ...MENU, top: 38 }}
          >
            <MenuItem
              icon={<Pencil size={13} />}
              label={t("shell.sidebar.rename")}
              onClick={() => {
                setMenuDe(null);
                setBorrador(s.title || "");
                setRenombrando(s.id);
              }}
            />
            {!s.project_id && (
              <MenuItem
                icon={<FolderInput size={13} />}
                label={t("shell.sidebar.convertToProject")}
                disabled={turnoEnCurso}
                title={turnoEnCurso ? t("shell.sidebar.runningTurn") : undefined}
                onClick={() => void convertir(s)}
              />
            )}
            <div style={{ borderBottom: "1px solid rgba(255,255,255,0.08)", margin: "4px 0" }} />
            <MenuItem
              icon={<Trash2 size={13} />}
              label={t("shell.sidebar.delete")}
              danger
              onClick={() => {
                setMenuDe(null);
                setPorBorrar(s);
              }}
            />
          </div>
        )}
      </div>
    );
  };

  /** Cabecera de un proyecto: plegar, chat nuevo dentro y menú (renombrar, borrar). */
  const filaProyecto = (p: AgentProject, abierto: boolean) => {
    const clave = `p:${p.id}`;
    if (renombrando === clave) {
      return (
        <input
          autoFocus
          value={borrador}
          onChange={(e) => setBorrador(e.target.value)}
          onBlur={() => void confirmarRenombrado(clave)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void confirmarRenombrado(clave);
            if (e.key === "Escape") setRenombrando(null);
          }}
          aria-label={t("shell.sidebar.projectRenameAria", { name: p.name })}
          className="rounded my-0.5 px-3"
          style={estiloRenombrado}
        />
      );
    }
    const conChats = (chatsDeProyecto.get(p.id) ?? 0) > 0;
    return (
      <div className="relative" data-chat-menu={menuDe === clave ? "" : undefined}>
        <div className="sb-item relative flex items-center gap-1 rounded my-0.5" style={{ height: 32, paddingRight: 4 }}>
          <button
            type="button"
            onClick={() => alternarProyecto(p.id)}
            aria-expanded={abierto}
            title={p.name}
            className="hitl-focusable flex items-center gap-2"
            style={{
              flex: 1,
              minWidth: 0,
              height: "100%",
              padding: "0 0 0 8px",
              background: "transparent",
              border: "none",
              color: "var(--ink-muted)",
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "13px",
              fontWeight: 600,
              textAlign: "left",
              cursor: "pointer",
            }}
          >
            <ChevronDown size={11} style={{ flexShrink: 0, transform: abierto ? undefined : "rotate(-90deg)", transition: "transform 0.15s ease" }} />
            <Folder size={14} style={{ flexShrink: 0, color: "var(--ink-dim)" }} />
            <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</span>
          </button>
          <button
            type="button"
            className="sb-more hitl-focusable"
            aria-label={t("shell.sidebar.newChatInProject", { name: p.name })}
            title={t("shell.sidebar.newChatInProject", { name: p.name })}
            onClick={() => void nuevoChat(p.id)}
            style={MORE_BUTTON}
          >
            <Plus size={15} />
          </button>
          <MoreButton
            label={t("shell.sidebar.projectOptions", { name: p.name })}
            open={menuDe === clave}
            onClick={() => setMenuDe((v) => (v === clave ? null : clave))}
          />
        </div>
        {menuDe === clave && (
          <div
            role="menu"
            data-chat-menu=""
            className="absolute right-0 z-50 w-[200px] animate-fade-in-up"
            style={{ ...MENU, top: 36 }}
          >
            <MenuItem
              icon={<Pencil size={13} />}
              label={t("shell.sidebar.rename")}
              onClick={() => {
                setMenuDe(null);
                setBorrador(p.name);
                setRenombrando(clave);
              }}
            />
            <div style={{ borderBottom: "1px solid rgba(255,255,255,0.08)", margin: "4px 0" }} />
            <MenuItem
              icon={<Trash2 size={13} />}
              label={t("shell.sidebar.deleteProject")}
              danger
              disabled={conChats}
              title={conChats ? t("shell.sidebar.deleteProjectDisabled") : undefined}
              onClick={() => {
                setMenuDe(null);
                setProyectoPorBorrar(p);
              }}
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className={`fixed left-0 top-0 h-full z-50 flex flex-col transition-all duration-300 ${isOpen ? "w-[240px]" : "w-[70px]"}`}
      style={{ background: "var(--surface-0)", borderRight: "1px solid rgba(255,255,255,0.06)", fontFamily: "var(--quasar-font-sans)" }}
    >
      {/* ── Marca (el logo de siempre; gira al pasar el ratón) ── */}
      <div
        className={`relative flex items-center pb-5 pt-5 group flex-shrink-0 ${isOpen ? "justify-start pl-4 pr-2 gap-4" : "justify-center mx-auto"}`}
        style={{ borderBottom: "1px solid rgba(255,255,255,0.07)", width: "100%" }}
      >
        <Image
          src="/quasar-logo.svg"
          alt="Quasar Studio"
          width={isOpen ? 52 : 42}
          height={isOpen ? 52 : 42}
          className="object-contain flex-shrink-0 transition-all duration-700 group-hover:animate-[spin_2s_linear_infinite]"
          style={{ filter: "drop-shadow(0 0 10px rgba(58,160,255,0.65))" }}
          priority
        />
        {isOpen && (
          <div className="flex flex-col justify-center overflow-hidden leading-none gap-1">
            <span
              className="font-bold leading-none"
              style={{
                fontFamily: "var(--quasar-font-display)",
                fontSize: "20px",
                background: "linear-gradient(135deg, #F5F7FA 60%, #3AA0FF)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
                backgroundClip: "text",
                letterSpacing: "0.12em",
              }}
            >
              QUASAR
            </span>
            <span
              style={{
                fontFamily: "var(--quasar-font-display)",
                fontSize: "11px",
                color: "var(--electric)",
                letterSpacing: "0.30em",
                textTransform: "uppercase",
                fontWeight: 600,
              }}
            >
              Studio
            </span>
          </div>
        )}
      </div>

      {/* ── Acciones ── */}
      <nav className={`flex flex-col gap-0 pt-3 flex-shrink-0 ${isOpen ? "px-2.5" : "px-2"}`}>
        <NavButton isOpen={isOpen} icon={Plus} label={t("shell.sidebar.newChat")} hint="Ctrl N" onClick={() => void nuevoChat()} />
        {buscando && isOpen ? (
          <div
            className="flex items-center gap-3 px-3 my-0.5 rounded"
            style={{ height: 38, background: "var(--surface-3)", border: "1px solid rgba(255,255,255,0.06)" }}
          >
            <Search size={18} style={{ color: "var(--ink-dim)", flexShrink: 0 }} />
            <input
              ref={buscarRef}
              value={consulta}
              onChange={(e) => setConsulta(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setConsulta("");
                  setBuscando(false);
                }
              }}
              placeholder={t("shell.sidebar.searchPlaceholder")}
              aria-label={t("shell.sidebar.searchAria")}
              style={{
                flex: 1,
                minWidth: 0,
                background: "transparent",
                border: "none",
                outline: "none",
                color: "var(--ink-primary)",
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "14px",
              }}
            />
            <button
              type="button"
              aria-label={t("shell.sidebar.closeSearch")}
              onClick={() => {
                setConsulta("");
                setBuscando(false);
              }}
              className="hitl-focusable"
              style={{ background: "none", border: "none", cursor: "pointer", color: "var(--ink-dim)", padding: 0, display: "flex" }}
            >
              <X size={14} />
            </button>
          </div>
        ) : (
          <NavButton
            isOpen={isOpen}
            icon={Search}
            label={t("shell.sidebar.search")}
            hint="Ctrl K"
            onClick={() => {
              if (!isOpen) onToggle?.();
              abrirBusqueda();
            }}
          />
        )}
      </nav>

      {/* ── Chats ── */}
      {isOpen ? (
        <div className="flex flex-col" style={{ flex: 1, minHeight: 0 }}>
          <div className="px-5 pt-4 pb-1.5 flex-shrink-0" style={SECTION_HEADER}>
            {t("shell.sidebar.chats")}
          </div>
          <div className="px-2.5" style={{ flex: 1, minHeight: 0, overflowY: "auto", overflowX: "hidden" }}>
            {aviso && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded my-1 px-3 py-2"
                style={{ fontSize: 12, lineHeight: 1.45, color: "var(--error)", background: "color-mix(in oklch, var(--error) 10%, transparent)" }}
              >
                <span style={{ flex: 1 }}>{aviso}</span>
                <button
                  type="button"
                  aria-label={t("shell.sidebar.dismiss")}
                  onClick={() => setAviso(null)}
                  className="hitl-focusable"
                  style={{ background: "none", border: "none", cursor: "pointer", color: "inherit", padding: 0, display: "flex" }}
                >
                  <X size={13} />
                </button>
              </div>
            )}

            {/* ── Proyectos (ADR 0018) ── */}
            <div className="flex items-center justify-between px-3 pt-1 pb-1">
              <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10.5px", color: "var(--ink-dim)", letterSpacing: "0.04em" }}>
                {t("shell.sidebar.projects")}
              </span>
              <button
                type="button"
                aria-label={t("shell.sidebar.newProject")}
                title={t("shell.sidebar.newProject")}
                onClick={() => setCreandoProyecto(true)}
                className="hitl-focusable"
                style={MORE_BUTTON}
              >
                <FolderPlus size={14} />
              </button>
            </div>
            {creandoProyecto && (
              <input
                autoFocus
                value={nombreProyecto}
                placeholder={t("shell.sidebar.newProjectPlaceholder")}
                onChange={(e) => setNombreProyecto(e.target.value)}
                onBlur={() => void crearProyecto()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void crearProyecto();
                  if (e.key === "Escape") {
                    setCreandoProyecto(false);
                    setNombreProyecto("");
                  }
                }}
                aria-label={t("shell.sidebar.newProjectAria")}
                className="rounded my-0.5 px-3 w-full"
                style={estiloRenombrado}
              />
            )}
            {filtrados.projects.map((g) => {
              // Con búsqueda activa los proyectos coincidentes se muestran abiertos.
              const abierto = consulta.trim() !== "" || !plegados.has(g.project.id);
              return (
                <div key={g.project.id} className="flex flex-col">
                  {filaProyecto(g.project, abierto)}
                  {abierto &&
                    (g.sessions.length === 0 ? (
                      <div className="py-1" style={{ paddingLeft: 34, fontSize: 12, color: "var(--ink-dim)" }}>
                        {t("shell.sidebar.projectEmpty")}
                      </div>
                    ) : (
                      g.sessions.map((s) => filaChat(s, 14))
                    ))}
                </div>
              );
            })}

            {sessions === null ? (
              <div className="px-3 py-2" style={{ fontSize: 12, color: "var(--ink-dim)" }}>{t("shell.sidebar.loading")}</div>
            ) : grupos.length === 0 && filtrados.projects.length === 0 ? (
              <div className="px-3 py-2" style={{ fontSize: 12, lineHeight: 1.5, color: "var(--ink-dim)" }}>
                {consulta ? t("shell.sidebar.noMatch") : t("shell.sidebar.empty")}
              </div>
            ) : (
              grupos.map((g) => (
                <div key={g.nombre} className="flex flex-col">
                  <div
                    className="px-3 pt-2 pb-1"
                    style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10.5px", color: "var(--ink-dim)", letterSpacing: "0.04em" }}
                  >
                    {t(`shell.sidebar.${g.nombre}`)}
                  </div>
                  {g.items.map((s) => filaChat(s))}
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div style={{ flex: 1 }} />
      )}

      {/* ── Herramientas (la sección «App» de siempre) ── */}
      <div className="flex-shrink-0" style={{ borderTop: "1px solid rgba(255,255,255,0.05)", margin: isOpen ? "8px 12px 0" : "8px 8px 0" }} />
      {isOpen ? (
        <button
          type="button"
          onClick={alternarTools}
          aria-expanded={toolsAbiertas}
          className="hitl-focusable px-5 pt-4 pb-1.5 flex items-center gap-2 flex-shrink-0"
          style={{ ...SECTION_HEADER, background: "none", border: "none", cursor: "pointer", textAlign: "left" }}
        >
          {t("shell.sidebar.tools")}
          <ChevronDown size={11} style={{ transform: toolsAbiertas ? undefined : "rotate(-90deg)", transition: "transform 0.15s ease" }} />
        </button>
      ) : (
        <div className="h-3 flex-shrink-0" />
      )}
      {(toolsAbiertas || !isOpen) && (
        <nav aria-label={t("shell.sidebar.toolsAria")} className={`flex flex-col gap-0 flex-shrink-0 ${isOpen ? "px-2.5" : "px-2"}`}>
          {TOOLS.map((item) => (
            <NavButton
              key={item.id}
              isOpen={isOpen}
              icon={item.icon}
              label={item.labelKey ? t(item.labelKey) : item.label}
              active={activeView === item.id}
              onClick={() => onViewChange(item.id)}
            />
          ))}
        </nav>
      )}

      {/* ── Cuenta ── */}
      <AccountRow isOpen={isOpen} onOpenProfile={() => onViewChange("profile")} />

      {/* ── Confirmación de borrado ── */}
      {porBorrar && (
        <ConfirmDialog
          label={t("shell.sidebar.deleteDialog")}
          message={t(
            porBorrar.project_id ? "shell.sidebar.deleteConfirmProjectChat" : "shell.sidebar.deleteConfirm",
            { title: porBorrar.title || t("shell.sidebar.defaultTitle") },
          )}
          confirmLabel={t("shell.sidebar.delete")}
          cancelLabel={t("shell.sidebar.cancel")}
          onCancel={() => setPorBorrar(null)}
          onConfirm={() => void eliminar()}
        />
      )}
      {proyectoPorBorrar && (
        <ConfirmDialog
          label={t("shell.sidebar.deleteProjectDialog")}
          message={t("shell.sidebar.deleteProjectConfirm", { name: proyectoPorBorrar.name })}
          confirmLabel={t("shell.sidebar.delete")}
          cancelLabel={t("shell.sidebar.cancel")}
          onCancel={() => setProyectoPorBorrar(null)}
          onConfirm={() => void eliminarProyecto()}
        />
      )}
    </div>
  );
}

/** Diálogo modal de confirmación de borrado (chats y proyectos). */
function ConfirmDialog({
  label,
  message,
  confirmLabel,
  cancelLabel,
  onCancel,
  onConfirm,
}: {
  label: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={label}
          className="fixed inset-0 flex items-center justify-center"
          style={{ zIndex: 100, background: "rgba(5,8,12,0.6)" }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onCancel();
          }}
        >
          <div
            className="animate-fade-in-up flex flex-col gap-4"
            style={{
              width: 420,
              padding: 20,
              borderRadius: "var(--radius-lg)",
              background: "var(--surface-2)",
              border: "1px solid var(--border)",
              boxShadow: "0 20px 50px rgba(0,0,0,0.6)",
            }}
          >
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: "var(--ink-muted)" }}>
              {message}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={onCancel}
                className="hitl-focusable"
                style={{
                  height: 36,
                  padding: "0 14px",
                  borderRadius: "var(--radius-md)",
                  background: "transparent",
                  border: "1px solid var(--border)",
                  color: "var(--ink-muted)",
                  fontFamily: "var(--quasar-font-sans)",
                  fontSize: 14,
                  cursor: "pointer",
                }}
              >
                {cancelLabel}
              </button>
              <button
                type="button"
                onClick={onConfirm}
                className="hitl-focusable"
                style={{
                  height: 36,
                  padding: "0 14px",
                  borderRadius: "var(--radius-md)",
                  background: "color-mix(in oklch, var(--error) 14%, transparent)",
                  border: "1px solid color-mix(in oklch, var(--error) 55%, transparent)",
                  color: "var(--error)",
                  fontFamily: "var(--quasar-font-sans)",
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {confirmLabel}
              </button>
            </div>
          </div>
        </div>
  );
}

/** Estilo del botón cuadrado de 24 px de las filas (opciones, chat nuevo en proyecto). */
const MORE_BUTTON: React.CSSProperties = {
  width: 24,
  height: 24,
  flexShrink: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: "var(--radius-sm)",
  border: "none",
  background: "transparent",
  color: "var(--ink-muted)",
  cursor: "pointer",
  padding: 0,
};

/** Botón «…» que abre el menú de una fila. */
function MoreButton({ label, open, onClick }: { label: string; open: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className="sb-more hitl-focusable"
      aria-label={label}
      aria-haspopup="menu"
      aria-expanded={open}
      data-chat-menu=""
      onClick={onClick}
      style={{ ...MORE_BUTTON, background: open ? "var(--surface-2)" : "transparent" }}
    >
      <MoreHorizontal size={16} />
    </button>
  );
}

/** Elemento de navegación con el aspecto de siempre (14px, icono 18, barra de acento). */
function NavButton({
  isOpen,
  icon: Icon,
  label,
  hint,
  active = false,
  onClick,
}: {
  isOpen: boolean;
  icon: LucideIcon;
  label: string;
  hint?: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={!isOpen ? label : undefined}
      aria-current={active ? "page" : undefined}
      data-active={active ? "true" : "false"}
      className={`sb-item hitl-focusable w-full flex items-center ${isOpen ? "text-left px-3" : "justify-center px-0"} py-[9px] my-0.5 rounded relative`}
      style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "14px", border: "none", cursor: "pointer" }}
    >
      {active && <AccentBar />}
      <Icon
        size={18}
        className={`${isOpen ? "mr-3" : "mx-auto"} flex-shrink-0`}
        style={{ color: active ? "var(--electric)" : "var(--ink-dim)" }}
      />
      {isOpen && <span className="flex-1 whitespace-nowrap overflow-hidden text-ellipsis tracking-wide">{label}</span>}
      {isOpen && hint && (
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "11px", color: "var(--ink-dim)", flexShrink: 0 }}>{hint}</span>
      )}
    </button>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  danger = false,
  disabled = false,
  title,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      disabled={disabled}
      aria-disabled={disabled || undefined}
      title={title}
      data-danger={danger ? "true" : undefined}
      className="sb-menu-item hitl-focusable w-full text-left px-4 py-2 flex items-center gap-2"
      style={{
        fontFamily: "var(--quasar-font-sans)",
        fontSize: "13px",
        background: "none",
        border: "none",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.45 : 1,
      }}
    >
      {icon} {label}
    </button>
  );
}

/** Bloque de la cuenta al pie («Welcome, …» de siempre), con su menú hacia ARRIBA. */
function AccountRow({ isOpen, onOpenProfile }: { isOpen: boolean; onOpenProfile: () => void }) {
  const { user, logoutUser } = useAuth();
  const t = useT();
  const [open, setOpen] = useState(false);
  const [saliendo, setSaliendo] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const fuera = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const nombre = user ? user.profile.display_name || user.username : "Quasar User";
  const iniciales = user ? initialsFor(user.profile.display_name, user.username) : "Q";
  const avatar = user?.profile.avatar_url;

  return (
    <div
      ref={ref}
      className={`relative flex items-center flex-shrink-0 py-4 ${isOpen ? "px-3 gap-3" : "justify-center"}`}
      style={{ borderTop: "1px solid rgba(255,255,255,0.07)", marginTop: 8 }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("auth.menu.openMenu")}
        title={nombre}
        className="hitl-focusable flex items-center gap-3 min-w-0"
        style={{ flex: isOpen ? 1 : undefined, background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left" }}
      >
        <div
          className="w-9 h-9 rounded flex-shrink-0 overflow-hidden flex items-center justify-center font-bold text-[15px]"
          style={{
            background: "linear-gradient(135deg, var(--electric-dim), var(--electric))",
            color: "var(--ink-primary)",
            boxShadow: "var(--glow-subtle)",
          }}
        >
          {avatar ? (
            // eslint-disable-next-line @next/next/no-img-element -- URL remota del backend; next/image no aplica en export estático
            <img src={avatar} alt="" className="w-full h-full object-cover" />
          ) : (
            iniciales
          )}
        </div>
        {isOpen && (
          <div className="min-w-0">
            <div
              className="text-[11px] leading-tight"
              style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)", letterSpacing: "0.05em" }}
            >
              {t("shell.sidebar.welcome")}
            </div>
            <div
              className="flex items-center gap-1 mt-0.5"
              style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "13px", fontWeight: 600, color: "var(--ink-primary)" }}
            >
              <span className="truncate">{nombre}</span>
              <ChevronDown size={12} style={{ color: "var(--ink-dim)", marginLeft: "2px", flexShrink: 0 }} />
            </div>
          </div>
        )}
      </button>

      {open && user && (
        <div
          role="menu"
          className="absolute left-3 w-[220px] z-50 animate-fade-in-up"
          style={{ ...MENU, bottom: "calc(100% - 6px)" }}
        >
          <div className="px-4 py-2.5" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
            <div className="text-[13px] font-semibold truncate" style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}>
              {nombre}
            </div>
            <div className="text-[11px] truncate" style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}>
              @{user.username}
            </div>
          </div>
          <MenuItem
            icon={<ExternalLink size={13} />}
            label={t("auth.menu.publicProfile")}
            onClick={() => {
              setOpen(false);
              window.open(publicProfileUrl(user.username), "_blank", "noopener");
            }}
          />
          <MenuItem
            icon={<Settings2 size={13} />}
            label={t("auth.menu.profileSettings")}
            onClick={() => {
              setOpen(false);
              onOpenProfile();
            }}
          />
          <div style={{ borderBottom: "1px solid rgba(255,255,255,0.08)", margin: "4px 0" }} />
          <MenuItem
            icon={<LogOut size={13} />}
            label={t("auth.menu.logout")}
            danger
            onClick={() => {
              if (saliendo) return;
              setSaliendo(true);
              void logoutUser().finally(() => {
                setSaliendo(false);
                setOpen(false);
              });
            }}
          />
        </div>
      )}
    </div>
  );
}
