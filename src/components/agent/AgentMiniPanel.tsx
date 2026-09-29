"use client";

import { useEffect, useState } from "react";
import { useAgentStream } from "@/stores/agentStream";
import { useT } from "@/lib/i18n";
import { usePendingTitle } from "@/lib/attention";
import type { ConfirmationState } from "@/lib/pendingConfirmations";

// ── Pill de continuidad cross-vista (D-128, UI-SPEC §4) ─────────────────────────
//
// El ingeniero que lanza una corrida y se va a Pipeline pierde HOY toda visibilidad
// del agente: el stream sólo existe dentro de la vista Agente. Esta pill vive en el
// navbar —cromo persistente— y dice qué está pasando desde cualquier vista.
//
// La discreción está RESUELTA por el UI-SPEC §4 y NO se re-litiga aquí: pill en el
// top-navbar, ni franja ni pill flotante. Una franja robaría ~40px de alto a TODAS
// las vistas con layout shift; una flotante se superpondría a los canvases de React
// Flow (Pipeline/Neural usan controls y minimap en las esquinas) y a los dashboards.
//
// D-128 en una frase: **visibilidad sí, interrupción no.** Si el usuario salió a
// Pipeline fue por algo, así que el click ABRE EL DRAWER y jamás cambia la vista.
//
// AG-10: esta pill NO abre conexiones. Lee el store del WS único (05.1-03), que es
// de módulo y sobrevive al desmontaje de la vista Agente — que es justo lo que hace
// posible este componente. El dot --electric del botón QUO (D-88) se conserva tal
// cual: la pill lo ENRIQUECE, no lo sustituye.
//
// Seguridad (T-05.1-38): `agente` y `tool` son dato del evento (no confiable) y se
// pintan en cromo persistente. Van como texto React escapado y truncados — jamás
// markdown ni HTML.

/** Copy VERBATIM del UI-SPEC (tabla de Copywriting). En constantes de una línea: los
 *  gates que lo comparan son greps literales y un salto de línea del JSX los parte. */
const COPY_ARIA = "Actividad del agente — abrir chat";
const COPY_ESPERANDO = "esperando confirmación";

/** Milisegundos que la pill se queda en --success al completar antes de desvanecerse. */
const DESPEDIDA_MS = 2000;

function comoNumero(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/**
 * Pill de recuento (11-25 · §S6.4, D-187): con 2 o más confirmaciones `pending` el texto pasa a
 * «{agente} · pending: {n}»; con una (o ninguna) devuelve `null` y se conserva el copy existente.
 * El agente es el de la pendiente más reciente (la que acaba de pedir al usuario).
 */
export function pendingPill(
  confirmations: Readonly<Record<string, ConfirmationState>>,
): { agent: string; n: number } | null {
  const pendientes = Object.values(confirmations).filter((c) => c.status === "pending");
  if (pendientes.length < 2) return null;
  const masReciente = pendientes.reduce((a, b) => ((b.createdAt ?? "") > (a.createdAt ?? "") ? b : a));
  return { agent: masReciente.agent, n: pendientes.length };
}

interface AgentMiniPanelProps {
  /**
   * La vista Agente está activa → la pill NO se renderiza (sería redundante: el
   * stream entero está delante del usuario).
   *
   * Por defecto `false` — es decir, la pill SE VE. La dirección seca del fallo es la
   * que produce MÁS visibilidad: si un día alguien monta el navbar sin pasar el prop,
   * el peor caso es una pill de más en la vista Agente. El caso contrario —una
   * confirmación pendiente invisible desde otra vista— es el que D-128 prohíbe.
   */
  agentViewActive?: boolean;
  /**
   * Abre el drawer del chat. DEBE ser idempotente (abrir, no alternar): un toggle
   * cerraría el drawer al hacer click en la pill con el chat ya abierto — lo contrario
   * de lo que el usuario pide. No navega ni cambia la vista activa.
   */
  onOpen?: () => void;
}

export function AgentMiniPanel({ agentViewActive = false, onOpen }: AgentMiniPanelProps) {
  // Lecturas atómicas del store (zustand v5: un selector por campo evita recrear
  // objetos en cada render — el mismo patrón que ya usa AgentPage).
  const isStreaming = useAgentStream((s) => s.isStreaming);
  const activeAgent = useAgentStream((s) => s.activeAgent);
  const activeTool = useAgentStream((s) => s.activeTool);
  const activeRuns = useAgentStream((s) => s.activeRuns);
  const pendingConfirmation = useAgentStream((s) => s.pendingConfirmation);
  // Confirmaciones abiertas del chat (11-22/11-25 · D-187): también las de modo `pending`, que no
  // ocupan `pendingConfirmation` porque no bloquean el turno pero siguen esperando al usuario.
  const confirmations = useAgentStream((s) => s.confirmations);
  const t = useT();

  const [hover, setHover] = useState(false);
  const [despedida, setDespedida] = useState(false);
  const [activoPrevio, setActivoPrevio] = useState(false);

  const nPendientes = Object.values(confirmations).filter((c) => c.status === "pending").length;
  const pill = pendingPill(confirmations);
  // C-14: el título del documento se prefija con «({n}) » mientras haya pendientes. La pill vive en
  // el navbar, que está montado en todas las vistas: el efecto se mantiene aunque ella no se pinte.
  usePendingTitle(nPendientes);

  // Sólo `pending` cuenta: el store conserva el objeto con status approved/rejected
  // hasta que cierra el turno, y una confirmación YA resuelta no es actividad.
  const hitlPendiente = pendingConfirmation?.status === "pending" || nPendientes > 0;
  const corridas = Object.values(activeRuns);
  const hayCorrida = corridas.length > 0;

  // "Stream activo" (UI-SPEC §4) se lee de las CUATRO señales, no sólo de `isStreaming`.
  // `isStreaming` lo pone únicamente `sendMessage`/`sendConfirmation`: los eventos del
  // WS —`tool_start` incluido— NO lo tocan. Hoy el invariante se cumple (un tool_start
  // sólo llega dentro de un turno que el usuario arrancó, y ahí isStreaming ya es true),
  // así que esto no arregla un fallo vivo: quita la DEPENDENCIA de ese invariante.
  // Una tool corriendo es actividad se mire por donde se mire, y `activeTool` lo dicen
  // los propios eventos (tool_start lo pone, tool_end/done/error lo limpian) — así que
  // incluirlo no puede dejar la pill colgada. La dirección segura del fallo es la que
  // produce MÁS visibilidad: el modo de fallo que D-128 prohíbe es no ver nada.
  const activo = isStreaming || activeTool !== null || hayCorrida || hitlPendiente;

  // Al completar, la pill se queda 2 s en --success y se desvanece (UI-SPEC §4): un
  // corte seco deja al usuario sin saber si terminó o si se rompió algo.
  //
  // Ajuste de estado DURANTE EL RENDER (patrón oficial de React para "estado derivado
  // de un cambio"), no en un efecto: la regla `react-hooks/set-state-in-effect` de
  // React 19 rechaza un setState síncrono dentro de useEffect — el mismo muro que se
  // encontró 05.1-07 (deviación 5). React re-renderiza aquí mismo, antes de pintar, así
  // que no hay flash intermedio.
  if (activoPrevio !== activo) {
    setActivoPrevio(activo);
    // activo → inactivo: empieza la despedida. inactivo → activo: se CANCELA (hay
    // trabajo nuevo, y enseñar un --success de la corrida anterior sobre actividad
    // viva sería decir que terminó algo que sigue).
    setDespedida(!activo);
  }

  // El apagado sí vive en un efecto, pero el setState ocurre dentro del callback
  // asíncrono del timer — que es la forma que la regla admite.
  useEffect(() => {
    if (!despedida) return;
    const t = setTimeout(() => setDespedida(false), DESPEDIDA_MS);
    return () => clearTimeout(t);
  }, [despedida]);

  // Visibilidad (UI-SPEC §4): vista activa ≠ Agente Y (stream O corrida O HITL).
  // Sin actividad la pill NO EXISTE — el dot de D-88 basta.
  if (agentViewActive || (!activo && !despedida)) return null;

  // ── Progreso ────────────────────────────────────────────────────────────────
  // Con MÁS de una corrida viva no se pinta pct: un solo `{pct}%` no dice a cuál de
  // las dos pertenece, y un número sin fuente es justo lo que D-86/RQ-G-3 prohíben.
  // El caso real es una corrida a la vez (design_run es consecuente → HITL siempre),
  // así que esto no le quita progreso a nadie: le quita ambigüedad al caso raro.
  let pct: number | null = null;
  if (corridas.length === 1) {
    const hechas = comoNumero(corridas[0].progress.evals_done);
    const total = comoNumero(corridas[0].progress.n_evals);
    if (hechas !== null && total !== null && total > 0) {
      pct = Math.round(Math.min(100, Math.max(0, (hechas / total) * 100)));
    }
  }

  const colorDot = despedida
    ? "var(--success)"
    : hitlPendiente
      ? "var(--warning)"
      : "var(--electric)";

  // El pulse SÓLO mientras ejecuta: en `esperando confirmación` el dot es estático
  // (--warning) y al completar es un --success quieto. Nada parpadea sin motivo (E6).
  const pulsa = !despedida && !hitlPendiente;

  // Segmentos del contenido: "{agente} · {tool} · {pct}%" — con HITL pendiente,
  // "{agente} · esperando confirmación".
  //
  // Sin `activeAgent` el segmento del agente se OMITE en vez de inventar un nombre:
  // el turno puede estar arrancando (sendMessage marca isStreaming antes de que llegue
  // el primer evento con autor). Atribuir el trabajo a "QUO" por defecto sería el mismo
  // claim falso que 05.1-10 evitó al no colgarle un badge de modelo a los turnos viejos.
  const segmentos: React.ReactNode[] = [];
  if (pill) {
    // Dos o más pendientes (D-187): «{agente} · pending: {n}» en --warning; el agente es dato del
    // evento y va como texto escapado (T-05.1-38).
    segmentos.push(
      <span key="pendientes" style={{ color: "var(--warning)" }}>
        {t("agent.pending.pill", { agent: pill.agent, n: pill.n })}
      </span>,
    );
  } else if (activeAgent) {
    segmentos.push(
      <span key="agente" style={{ color: "var(--ink-muted)" }}>
        {activeAgent}
      </span>,
    );
  }
  // Con la pill de recuento (`pill`), ni tool ni progreso compiten con ella.
  if (!pill && hitlPendiente) {
    // Una confirmación pendiente JAMÁS es invisible desde otra vista (D-128): desplaza
    // a la tool y al progreso, porque es lo único que requiere al usuario.
    segmentos.push(
      <span key="hitl" style={{ color: "var(--warning)" }}>
        {COPY_ESPERANDO}
      </span>,
    );
  } else if (!pill) {
    if (activeTool) {
      // Tool en --electric: mismo tratamiento que en el stream (lista reservada del
      // accent, UI-SPEC §Color).
      segmentos.push(
        <span key="tool" style={{ color: "var(--electric)" }}>
          {activeTool}
        </span>,
      );
    }
    if (pct !== null) {
      segmentos.push(
        <span key="pct" style={{ color: "var(--ink-primary)" }}>
          {pct}%
        </span>,
      );
    }
  }

  return (
    <button
      type="button"
      className="hitl-focusable"
      aria-label={COPY_ARIA}
      title={COPY_ARIA}
      onClick={onOpen}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        height: "32px",
        maxWidth: "360px",
        padding: "4px 12px",
        borderRadius: "9999px",
        background: "var(--surface-2)",
        // El token de radius "full" que el UI-SPEC pide por su nombre NO existe en el
        // repo (sólo sm/md/lg/xl): usarlo dejaría la pill CUADRADA en silencio — el
        // mismo fallo mudo de --shadow-elevated (D-05.1-07-a). Ver D-05.1-13-a.
        border: hover
          ? "1px solid color-mix(in oklch, var(--electric) 35%, transparent)"
          : "1px solid rgba(255,255,255,0.08)",
        cursor: "pointer",
        transition: "border-color 0.15s ease, opacity 0.3s ease",
        opacity: despedida ? 0.65 : 1,
        overflow: "hidden",
      }}
    >
      <span
        className={pulsa ? "animate-status-pulse" : undefined}
        aria-hidden="true"
        style={{
          width: "8px",
          height: "8px",
          borderRadius: "9999px",
          background: colorDot,
          flexShrink: 0,
        }}
      />
      <span
        style={{
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "12px",
          lineHeight: 1.5,
          display: "inline-flex",
          alignItems: "center",
          gap: 8,
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {segmentos.map((seg, i) => (
          <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            {i > 0 && <span style={{ color: "var(--ink-dim)" }}>·</span>}
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {seg}
            </span>
          </span>
        ))}
      </span>
    </button>
  );
}

export default AgentMiniPanel;
