"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ChevronDown, Folder, FolderInput, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import {
  convertSessionToProject,
  createAgentSession,
  deleteAgentSession,
  listAgentSessions,
  renameAgentSession,
  type AgentSession,
} from "@/lib/agent-api";
import { groupSessionsByProject } from "@/lib/agentProjects";
import { useAgentProjects } from "@/stores/agentProjects";
import { useAgentStream } from "@/stores/agentStream";
import { Skeleton } from "@/components/ui/skeleton";

// ── Selector de chats (UI-SPEC §7 · D-122/D-123) ────────────────────────────────
// El MISMO componente se monta en el header del cockpit y en el del drawer: los dos
// leen el store del WS único, así que alternar de chat en una superficie se ve en la
// otra sin cablear nada (AG-10 real, 05.1-03).
//
// El UI NO guarda copia (D-123): la lista se pide al backend al montar y se REFRESCA
// tras crear/renombrar/borrar. Cero almacenamiento local en el navegador — ni de la
// lista, ni del historial, ni del chat activo. La verdad vive en `agent_sessions.db`,
// que es el punto entero de la fase: los chats sobreviven al reinicio porque los guarda
// el backend, no el navegador.

const TITULO_POR_DEFECTO = "Chat nuevo";

// ── Copy VERBATIM del UI-SPEC (§Copywriting) ────────────────────────────────────
// En constantes de una línea, no incrustado en el JSX: un salto de línea del JSX se
// colapsa al renderizar pero PARTE la frase en el fichero, y el gate que compara este
// copy contra el UI-SPEC es un grep literal. La frase vive entera en un sitio.
const COPY_BORRADO = (titulo: string) =>
  `Eliminar «${titulo}»: se borrará su historial y los archivos de su workspace. Los adjuntos citados en corridas se conservan en la procedencia. Esta acción no se puede deshacer.`;
// ADR 0018: en un chat de proyecto los archivos son del proyecto y se conservan.
const COPY_BORRADO_PROYECTO = (titulo: string) =>
  `Eliminar «${titulo}»: se borrará su historial. Sus archivos son del proyecto y se conservan. Esta acción no se puede deshacer.`;
const COPY_SIN_PROYECTO = "Sin proyecto";
const COPY_PROYECTO_VACIO = "Sin chats todavía.";
const COPY_CONVERTIR = "Convertir en proyecto";
const COPY_VACIO_HEADING = "Sin chats todavía";
const COPY_VACIO_CUERPO =
  "Crea un chat nuevo para empezar. Cada chat guarda su historial y su workspace de archivos.";

/**
 * `last_update_time` viene de ADK en SEGUNDOS epoch — `Session.last_update_time` lo
 * documenta como "Unix timestamp in seconds" (leído en el venv, no supuesto). Sin el
 * ×1000 `Date` lo interpretaría como milisegundos y TODOS los chats dirían "hace 56
 * años": el error no habría roto ningún build, sólo la fecha de cada fila.
 */
function fechaRelativa(segundosEpoch: number): string {
  if (!segundosEpoch) return "—";
  const segundos = Math.max(0, Math.floor(Date.now() / 1000 - segundosEpoch));
  if (segundos < 60) return "ahora";
  const minutos = Math.floor(segundos / 60);
  if (minutos < 60) return `hace ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  if (dias < 7) return `hace ${dias} d`;
  return new Date(segundosEpoch * 1000).toLocaleDateString("es", {
    day: "2-digit",
    month: "short",
  });
}

const FILA_MONO: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "11px",
  color: "var(--ink-dim)",
  flexShrink: 0,
};

interface SessionPickerProps {
  /**
   * Borde del trigger al que se ancla el dropdown. El cockpit tiene sitio de sobra
   * ("left"); el drawer mide 420px, así que un panel de 320px anclado a la izquierda
   * se saldría por su borde derecho — ahí se ancla a la derecha ("right").
   */
  align?: "left" | "right";
}

export function SessionPicker({ align = "left" }: SessionPickerProps = {}) {
  const sessionId = useAgentStream((s) => s.sessionId);
  const setSessionId = useAgentStream((s) => s.setSessionId);
  const switchSession = useAgentStream((s) => s.switchSession);
  const clear = useAgentStream((s) => s.clear);
  const isStreaming = useAgentStream((s) => s.isStreaming);

  const [abierto, setAbierto] = useState(false);
  /** `null` = aún cargando (skeleton). `[]` = el backend dice que no hay chats. */
  const [sesiones, setSesiones] = useState<AgentSession[] | null>(null);
  const [renombrando, setRenombrando] = useState<string | null>(null);
  const [borrador, setBorrador] = useState("");
  const [menuDe, setMenuDe] = useState<string | null>(null);
  const [porBorrar, setPorBorrar] = useState<AgentSession | null>(null);
  /** Se incrementa tras crear/renombrar/borrar para re-pedir la lista al backend. */
  const [refresco, setRefresco] = useState(0);
  const raizRef = useRef<HTMLDivElement>(null);
  const recargar = useCallback(() => setRefresco((n) => n + 1), []);
  // Foco + selección al ENTRAR en edición, una sola vez. Tiene que ser un callback ref
  // ESTABLE: uno inline es una función nueva en cada render, React lo re-invoca tras
  // cada tecla y `select()` dejaba todo el texto seleccionado — la siguiente letra lo
  // reemplazaba y sólo se podía escribir un carácter a la vez.
  const enfocarAlEditar = useCallback((el: HTMLInputElement | null) => {
    if (el) {
      el.focus();
      el.select();
    }
  }, []);

  // La lista se pide al backend al montar (hace falta para titular el chat activo),
  // al abrir el panel, tras cada mutación y cuando cambia el chat activo o un turno
  // empieza/termina: el backend autonombra el chat con su primer mensaje y el selector
  // debe mostrar ese título sin abrirlo. Nunca se parchea en memoria: el UI no
  // guarda copia (D-123) — mismo patrón de fetch con cancelación que la topología
  // en AgentPage.
  const proyectos = useAgentProjects((s) => s.projects);
  const refrescarProyectos = useAgentProjects((s) => s.refresh);
  useEffect(() => {
    let cancelado = false;
    void listAgentSessions().then((lista) => {
      // listAgentSessions degrada a [] por contrato — nunca lanza.
      if (!cancelado) setSesiones(lista);
    });
    // ADR 0018: los proyectos agrupan la lista; se piden con el mismo disparador.
    void refrescarProyectos();
    return () => {
      cancelado = true;
    };
  }, [abierto, refresco, sessionId, isStreaming, refrescarProyectos]);

  // Cerrar al hacer click fuera o con Escape.
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      if (raizRef.current && !raizRef.current.contains(e.target as Node)) {
        setAbierto(false);
        setMenuDe(null);
      }
    };
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setAbierto(false);
      setMenuDe(null);
    };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", escape);
    };
  }, [abierto]);

  const activa = sesiones?.find((s) => s.id === sessionId);
  // Un chat recién abierto aún no está en la lista (el backend lo materializa al primer
  // mensaje): el fallback del UI-SPEC es el título por defecto, no una fila en blanco.
  const tituloActivo = activa?.title ?? TITULO_POR_DEFECTO;

  const nuevoChat = useCallback(async (projectId?: string) => {
    const creada = await createAgentSession(projectId);
    if (!creada) return; // el backend no respondió: no se finge un chat que no existe
    clear();
    setSessionId(creada.id); // sin historial que re-proyectar → no se pide el GET
    recargar();
    setAbierto(false);
  }, [clear, setSessionId, recargar]);

  const convertir = useCallback(
    async (s: AgentSession) => {
      setMenuDe(null);
      await convertSessionToProject(s.id);
      recargar();
    },
    [recargar],
  );

  /** Chats agrupados por proyecto (ADR 0018); sin proyectos, la lista plana de siempre. */
  const pintarAgrupado = (lista: AgentSession[], fila: (s: AgentSession) => React.ReactNode) => {
    const { projects: grupos, loose } = groupSessionsByProject(lista, proyectos ?? []);
    if (grupos.length === 0) return loose.map(fila);
    return (
      <>
        {grupos.map((g) => (
          <div key={g.project.id}>
            <CabeceraGrupo
              titulo={g.project.name}
              icono
              onNuevo={() => void nuevoChat(g.project.id)}
            />
            {g.sessions.length ? (
              g.sessions.map(fila)
            ) : (
              <div style={{ ...FILA_MONO, padding: "4px 12px 8px 32px" }}>{COPY_PROYECTO_VACIO}</div>
            )}
          </div>
        ))}
        {loose.length > 0 && (
          <div>
            <CabeceraGrupo titulo={COPY_SIN_PROYECTO} />
            {loose.map(fila)}
          </div>
        )}
      </>
    );
  };

  const alternar = useCallback(
    async (id: string) => {
      setAbierto(false);
      setMenuDe(null);
      // El store re-proyecta el historial del chat. NO se toca el socket: mismo WS,
      // distinto session_id en el siguiente mensaje (AG-10).
      await switchSession(id);
    },
    [switchSession],
  );

  const confirmarRenombrado = useCallback(
    async (id: string) => {
      const titulo = borrador.trim();
      setRenombrando(null);
      if (!titulo) return;
      // Se refetchea en vez de parchear la fila en memoria: si el PATCH falló, la lista
      // sigue mostrando el título REAL del backend en vez de una mentira optimista.
      if (await renameAgentSession(id, titulo)) recargar();
    },
    [borrador, recargar],
  );

  const eliminar = useCallback(async () => {
    const objetivo = porBorrar;
    if (!objetivo) return;
    setPorBorrar(null);
    if (!(await deleteAgentSession(objetivo.id))) return;
    recargar();
    if (objetivo.id !== sessionId) return;
    // Se borró el chat ACTIVO: saltar al más reciente que quede (la lista ya viene
    // ordenada desc por el backend) o crear uno nuevo. El cockpit nunca se queda
    // apuntando a una sesión que ya no existe.
    const siguiente = (sesiones ?? []).find((s) => s.id !== objetivo.id);
    if (siguiente) {
      await switchSession(siguiente.id);
      return;
    }
    const creada = await createAgentSession();
    clear();
    // Si el POST tampoco responde se queda SIN chat (`null`, D-163): el siguiente envío
    // volverá a intentar crearlo vía `ensureSession`. Nunca un id inventado.
    setSessionId(creada?.id ?? null);
    recargar();
  }, [porBorrar, sessionId, sesiones, recargar, switchSession, clear, setSessionId]);

  return (
    // Encogible: en el drawer (420px) un título largo empujaba fuera «Abrir cockpit» y los ajustes.
    <div ref={raizRef} style={{ position: "relative", flexShrink: 1, minWidth: 0 }}>
      {/* ── Trigger: el título del chat activo ── */}
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        aria-haspopup="menu"
        aria-label="Cambiar de chat"
        className="hitl-focusable"
        style={{
          display: "flex",
          alignItems: "center",
          gap: "4px",
          minWidth: 0,
          maxWidth: "100%",
          padding: "4px 8px",
          borderRadius: "var(--radius-md)",
          background: abierto ? "var(--surface-3)" : "transparent",
          border: "none",
          cursor: "pointer",
          transition: "background 0.15s ease",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = "var(--surface-3)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = abierto ? "var(--surface-3)" : "transparent";
        }}
      >
        <span
          title={tituloActivo}
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            fontWeight: 600,
            lineHeight: 1.5,
            color: "var(--ink-primary)",
            maxWidth: "32ch",
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {tituloActivo}
        </span>
        <ChevronDown size={14} style={{ color: "var(--ink-dim)", flexShrink: 0 }} />
      </button>

      {/* ── Dropdown (patrón icon-menu-dropdown: --surface-2 + borde + sombra) ── */}
      {abierto && (
        <div
          className="icon-menu-dropdown animate-fade-in-up"
          role="menu"
          style={{
            width: "320px",
            marginTop: "4px",
            overflow: "visible",
            // `.icon-menu-dropdown` fija `left: 0`; el anclaje derecho lo revierte.
            ...(align === "right" ? { left: "auto", right: 0 } : null),
          }}
        >
          {/* CTA "Nuevo chat" — fila completa */}
          <button
            type="button"
            role="menuitem"
            onClick={() => void nuevoChat()}
            className="hitl-focusable"
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              width: "100%",
              padding: "12px",
              background: "transparent",
              border: "none",
              borderBottom: "1px solid rgba(255,255,255,0.06)",
              cursor: "pointer",
              textAlign: "left",
              transition: "background 0.15s ease",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = "var(--surface-3)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = "transparent";
            }}
          >
            <Plus size={14} style={{ color: "var(--ink-muted)", flexShrink: 0 }} />
            <span
              style={{
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "14px",
                fontWeight: 600,
                color: "var(--ink-primary)",
              }}
            >
              Nuevo chat
            </span>
          </button>

          <div style={{ maxHeight: "320px", overflowY: "auto" }}>
            {sesiones === null ? (
              // Cargando: 3 filas de skeleton (shimmer sobre --surface-3).
              <div style={{ display: "flex", flexDirection: "column", gap: "8px", padding: "12px" }}>
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} style={{ height: "20px", width: i === 1 ? "70%" : "90%" }} />
                ))}
              </div>
            ) : sesiones.length === 0 && !proyectos?.length ? (
              // Empty state: heading + cuerpo + siguiente paso (E4).
              <div style={{ padding: "24px 12px", textAlign: "center" }}>
                <div
                  style={{
                    fontFamily: "var(--quasar-font-sans)",
                    fontSize: "16px",
                    fontWeight: 600,
                    lineHeight: 1.15,
                    color: "var(--ink-primary)",
                    marginBottom: "8px",
                  }}
                >
                  {COPY_VACIO_HEADING}
                </div>
                <div
                  style={{
                    fontFamily: "var(--quasar-font-sans)",
                    fontSize: "14px",
                    lineHeight: 1.5,
                    color: "var(--ink-muted)",
                  }}
                >
                  {COPY_VACIO_CUERPO}
                </div>
              </div>
            ) : (
              pintarAgrupado(sesiones, (s) => {
                const esActiva = s.id === sessionId;
                const editando = renombrando === s.id;
                return (
                  <div
                    key={s.id}
                    style={{
                      position: "relative",
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      padding: "8px 12px",
                      background: esActiva ? "var(--surface-3)" : "transparent",
                    }}
                  >
                    {/* Barra izquierda de la fila activa — mismo tratamiento que el
                        ::before del nav-item activo (globals.css): --gradient-bar sobre
                        3px. El peso 600 del título la acompaña: el chat activo nunca se
                        distingue SÓLO por color (E8). */}
                    {esActiva && (
                      <span
                        aria-hidden="true"
                        style={{
                          position: "absolute",
                          left: 0,
                          top: "50%",
                          transform: "translateY(-50%)",
                          width: "3px",
                          height: "18px",
                          borderRadius: "0 2px 2px 0",
                          background: "var(--gradient-bar)",
                        }}
                      />
                    )}
                    {editando ? (
                      // Renombrado inline: Enter confirma, Esc cancela.
                      <input
                        // Foco por `ref`: enfocar un input de edición es correcto y
                        // esperable; enfocar una acción DESTRUCTIVA no lo es. El diálogo
                        // de borrado de abajo no recibe foco inicial — D-117/UI-SPEC §7.
                        ref={enfocarAlEditar}
                        value={borrador}
                        onChange={(e) => setBorrador(e.target.value)}
                        onKeyDown={(e: ReactKeyboardEvent<HTMLInputElement>) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void confirmarRenombrado(s.id);
                          }
                          if (e.key === "Escape") {
                            e.preventDefault();
                            e.stopPropagation();
                            setRenombrando(null);
                          }
                        }}
                        onBlur={() => setRenombrando(null)}
                        aria-label={`Renombrar «${s.title}»`}
                        className="hitl-focusable"
                        style={{
                          flex: 1,
                          minWidth: 0,
                          padding: "4px 8px",
                          borderRadius: "var(--radius-sm)",
                          background: "var(--surface-3)",
                          border: "1px solid rgba(255,255,255,0.08)",
                          outline: "none",
                          fontFamily: "var(--quasar-font-sans)",
                          fontSize: "14px",
                          color: "var(--ink-primary)",
                        }}
                      />
                    ) : (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => void alternar(s.id)}
                          aria-current={esActiva ? "true" : undefined}
                          className="hitl-focusable"
                          style={{
                            flex: 1,
                            minWidth: 0,
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "flex-start",
                            gap: "4px",
                            background: "transparent",
                            border: "none",
                            padding: 0,
                            cursor: "pointer",
                            textAlign: "left",
                          }}
                        >
                          <span
                            title={s.title}
                            style={{
                              fontFamily: "var(--quasar-font-sans)",
                              fontSize: "14px",
                              fontWeight: esActiva ? 600 : 400,
                              lineHeight: 1.5,
                              color: "var(--ink-primary)",
                              maxWidth: "100%",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {s.title}
                          </span>
                          <span style={FILA_MONO}>{fechaRelativa(s.last_update_time)}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setMenuDe((v) => (v === s.id ? null : s.id))}
                          aria-label={`Acciones de «${s.title}»`}
                          aria-expanded={menuDe === s.id}
                          className="hitl-focusable"
                          style={{
                            flexShrink: 0,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            width: "24px",
                            height: "24px",
                            borderRadius: "var(--radius-sm)",
                            background: "transparent",
                            border: "none",
                            cursor: "pointer",
                            color: "var(--ink-dim)",
                          }}
                        >
                          <MoreHorizontal size={14} />
                        </button>
                      </>
                    )}

                    {/* Menú contextual de la fila */}
                    {menuDe === s.id && !editando && (
                      <div
                        role="menu"
                        style={{
                          position: "absolute",
                          top: "100%",
                          right: "8px",
                          zIndex: 60,
                          minWidth: "150px",
                          borderRadius: "var(--radius-md)",
                          overflow: "hidden",
                          background: "var(--surface-2)",
                          border: "1px solid var(--border)",
                          boxShadow: "0 2px 20px 0 rgba(0,0,0,0.5)",
                        }}
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setBorrador(s.title);
                            setRenombrando(s.id);
                            setMenuDe(null);
                          }}
                          className="hitl-focusable"
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "8px",
                            width: "100%",
                            padding: "8px 12px",
                            background: "transparent",
                            border: "none",
                            cursor: "pointer",
                            textAlign: "left",
                            fontFamily: "var(--quasar-font-sans)",
                            fontSize: "14px",
                            color: "var(--ink-primary)",
                          }}
                        >
                          <Pencil size={14} style={{ color: "var(--ink-dim)" }} />
                          Renombrar
                        </button>
                        {!s.project_id && (
                          <button
                            type="button"
                            role="menuitem"
                            disabled={esActiva && isStreaming}
                            onClick={() => void convertir(s)}
                            className="hitl-focusable"
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "8px",
                              width: "100%",
                              padding: "8px 12px",
                              background: "transparent",
                              border: "none",
                              cursor: esActiva && isStreaming ? "not-allowed" : "pointer",
                              opacity: esActiva && isStreaming ? 0.45 : 1,
                              textAlign: "left",
                              fontFamily: "var(--quasar-font-sans)",
                              fontSize: "14px",
                              color: "var(--ink-primary)",
                            }}
                          >
                            <FolderInput size={14} style={{ color: "var(--ink-dim)" }} />
                            {COPY_CONVERTIR}
                          </button>
                        )}
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setPorBorrar(s);
                            setMenuDe(null);
                          }}
                          className="hitl-focusable"
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "8px",
                            width: "100%",
                            padding: "8px 12px",
                            background: "transparent",
                            border: "none",
                            borderTop: "1px solid rgba(255,255,255,0.06)",
                            cursor: "pointer",
                            textAlign: "left",
                            fontFamily: "var(--quasar-font-sans)",
                            fontSize: "14px",
                            color: "var(--error)",
                          }}
                        >
                          <Trash2 size={14} />
                          Eliminar
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ── Confirmación de borrado (acción destructiva — D-122/RQ-G-3) ──────────
          El copy dice la VERDAD completa: qué se pierde (historial + workspace) y qué
          sobrevive (los adjuntos citados, anclados en la procedencia por D-120). Sin
          foco inicial en "Eliminar" — un Enter reflejo no puede borrar un chat. */}
      {porBorrar && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar borrado del chat"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "24px",
            background: "color-mix(in oklch, var(--surface-0) 70%, transparent)",
          }}
        >
          <div
            style={{
              width: "100%",
              maxWidth: "420px",
              padding: "24px",
              borderRadius: "var(--radius-lg)",
              background: "var(--surface-2)",
              border: "1px solid rgba(255,255,255,0.06)",
              boxShadow: "0 2px 20px 0 rgba(0,0,0,0.5)",
            }}
          >
            <p
              style={{
                margin: 0,
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "14px",
                lineHeight: 1.5,
                color: "var(--ink-primary)",
              }}
            >
              {porBorrar.project_id ? COPY_BORRADO_PROYECTO(porBorrar.title) : COPY_BORRADO(porBorrar.title)}
            </p>
            <div
              style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "24px" }}
            >
              <button
                type="button"
                onClick={() => setPorBorrar(null)}
                className="hitl-focusable"
                style={{
                  padding: "8px 16px",
                  borderRadius: "var(--radius-md)",
                  background: "transparent",
                  border: "1px solid rgba(255,255,255,0.10)",
                  cursor: "pointer",
                  fontFamily: "var(--quasar-font-sans)",
                  fontSize: "14px",
                  color: "var(--ink-muted)",
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void eliminar()}
                className="hitl-focusable"
                style={{
                  padding: "8px 16px",
                  borderRadius: "var(--radius-md)",
                  background: "color-mix(in oklch, var(--error) 15%, transparent)",
                  border: "1px solid var(--error)",
                  cursor: "pointer",
                  fontFamily: "var(--quasar-font-sans)",
                  fontSize: "14px",
                  fontWeight: 600,
                  color: "var(--error)",
                }}
              >
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Cabecera de un grupo de la lista: un proyecto (con «+» para abrir un chat en él) o los
 * chats sin proyecto (ADR 0018). */
function CabeceraGrupo({ titulo, icono = false, onNuevo }: { titulo: string; icono?: boolean; onNuevo?: () => void }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "6px",
        padding: "8px 8px 2px 12px",
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "10.5px",
        letterSpacing: "0.04em",
        color: "var(--ink-dim)",
      }}
    >
      {icono && <Folder size={12} style={{ flexShrink: 0 }} />}
      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={titulo}>
        {titulo}
      </span>
      {onNuevo && (
        <button
          type="button"
          onClick={onNuevo}
          aria-label={`Nuevo chat en «${titulo}»`}
          title={`Nuevo chat en «${titulo}»`}
          className="hitl-focusable"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: "22px",
            height: "22px",
            borderRadius: "var(--radius-sm)",
            background: "transparent",
            border: "none",
            cursor: "pointer",
            color: "var(--ink-dim)",
          }}
        >
          <Plus size={13} />
        </button>
      )}
    </div>
  );
}

export default SessionPicker;
