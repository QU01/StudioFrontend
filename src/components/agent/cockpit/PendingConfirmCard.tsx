"use client";

// PendingConfirmCard (11-22 · 11-UI-SPEC §S7.1, D-187, D-115, C-15) — marco de metadatos de una
// confirmación HITL viva. ENVUELVE a `HitlCard` / `PlanConfirmCard` sin tocar su cuerpo ni sus
// reglas de seguridad (contenido íntegro, aprobación neutra, sin foco inicial): sólo añade encima
// una fila con el origen («from {agent} · task {id}»), la antigüedad y el tiempo restante.
//
// - Cuenta atrás con `setTimeout` encadenado según `refreshIntervalMs` (60 s / 15 s / 1 s). Sin
//   anuncio por lector de pantalla en cada tick: el texto y el `title` son legibles y basta.
// - Modo `pending` (no bloquea el turno) ⇒ nota «The agent keeps working…».
// - Sin conexión (C-15): la tarjeta NO se cancela ni se colapsa; sus controles se deshabilitan con
//   un `<fieldset disabled>` nativo (cubre también a `PlanConfirmCard`, que no tiene prop propia) y
//   se muestra el aviso. Un clic perdido en un control de seguridad es peor que uno diferido.
// - Sólo pinta el marco mientras la confirmación está viva; en un estado terminal devuelve la
//   tarjeta colapsada tal cual.

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Hourglass } from "lucide-react";
import { useLocale, useT } from "@/lib/i18n";
import { Notice } from "@/components/phy/ui";
import { shortTaskId } from "@/lib/agentTasks";
import {
  formatRemaining,
  refreshIntervalMs,
  remainingTone,
  type ConfirmationState,
  type RemainingTone,
} from "@/lib/pendingConfirmations";

export interface PendingConfirmCardProps {
  /** Metadatos del mapa `confirmations` del store; sin ellos sólo se pinta la tarjeta. */
  confirmation: ConfirmationState | undefined;
  /** La entrada está viva (`pending`): sólo entonces hay marco, cuenta atrás y aviso. */
  live: boolean;
  /** WS caído: controles deshabilitados + aviso; la tarjeta sigue abierta (C-15). */
  offline?: boolean;
  /** Reloj inyectado (epoch ms) para el harness; sin él, reloj local. */
  now?: number;
  /** La `HitlCard` / `PlanConfirmCard` existente, intacta. */
  children?: ReactNode;
}

const TONE_COLOR: Record<RemainingTone, string> = {
  dim: "var(--ink-dim)",
  warn: "var(--warning)",
  err: "var(--error)",
};

const mono: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  lineHeight: 1.5,
};

function epoch(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const v = Date.parse(iso);
  return Number.isFinite(v) ? v : null;
}

/** Reloj local encadenado según el tramo de la cuenta atrás. Sin setState síncrono en el efecto. */
function useCountdownClock(active: boolean, expiresMs: number | null): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = () => {
      const n = Date.now();
      setNow(n);
      if (expiresMs === null) return;
      const left = expiresMs - n;
      if (left <= 0) return;
      timer = setTimeout(tick, refreshIntervalMs(left));
    };
    timer = setTimeout(tick, 0);
    return () => {
      if (timer !== null) clearTimeout(timer);
    };
  }, [active, expiresMs]);
  return now;
}

export function PendingConfirmCard({ confirmation, live, offline = false, now, children }: PendingConfirmCardProps) {
  const t = useT();
  const { locale } = useLocale();
  const createdMs = epoch(confirmation?.createdAt);
  const expiresMs = epoch(confirmation?.expiresAt);
  const localNow = useCountdownClock(live && now === undefined && confirmation !== undefined, expiresMs);
  const current = now ?? localNow;

  if (!live) return <>{children}</>;

  const origin = confirmation
    ? confirmation.taskId
      ? t("agent.pending.fromTask", { agent: confirmation.agent, id: shortTaskId(confirmation.taskId) })
      : t("agent.pending.from", { agent: confirmation.agent })
    : null;
  const age =
    current !== null && createdMs !== null
      ? t("agent.pending.age", { time: formatRemaining(current - createdMs) })
      : null;
  const left = current !== null && expiresMs !== null ? expiresMs - current : null;
  const tone = left !== null ? remainingTone(left) : "dim";
  const absolute =
    expiresMs !== null
      ? t("agent.pending.expiresAt", {
          date: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
            new Date(expiresMs),
          ),
        })
      : undefined;

  return (
    <div data-confirm-id={confirmation?.id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {confirmation ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 8,
            padding: "0 4px",
          }}
        >
          <span style={{ ...mono, color: "var(--ink-dim)", minWidth: 0 }}>
            <span title={confirmation.taskId ?? undefined}>{origin}</span>
            {age ? ` · ${age}` : null}
          </span>
          {left !== null ? (
            <span
              data-remaining-tone={tone}
              title={absolute}
              style={{ ...mono, color: TONE_COLOR[tone], display: "inline-flex", alignItems: "center", gap: 4 }}
            >
              <Hourglass size={14} aria-hidden="true" />
              {t("agent.pending.expiresIn", { time: formatRemaining(left) })}
            </span>
          ) : null}
        </div>
      ) : null}
      {confirmation?.mode === "pending" ? (
        <div
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "12px",
            lineHeight: 1.5,
            color: "var(--ink-dim)",
            padding: "0 4px",
          }}
        >
          {t("agent.pending.nonBlocking")}
        </div>
      ) : null}
      {offline ? <Notice tone="info">{t("agent.pending.offline")}</Notice> : null}
      <fieldset disabled={offline} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        {children}
      </fieldset>
    </div>
  );
}

export default PendingConfirmCard;
