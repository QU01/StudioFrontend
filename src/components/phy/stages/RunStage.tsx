"use client";

// RunStage (08-13, UI-SPEC §S2.4) — etapa 2 · Corrida, genérica para los diez
// modelos: badge de estado con el mapa verbatim, progreso SIEMPRE visible
// (`Ronda n/m` + barra, o barra indeterminada + `{n} evaluaciones` cuando el
// modelo no reporta rondas), cancelación honesta con confirmación en dos pasos
// para fidelidades costosas (`requires_ack`, T-08-48), el log tal como lo
// imprimiría la CLI (sin filtrar, D-111) y el error del backend íntegro.
//
// El botón de cancelar es ghost `--warning` — nunca `--error` ni electric: es
// interruptivo, no destructivo (lo ya evaluado queda en el historial).
// `log_tail` y `error` son contenido no confiable: texto React escapado (T-08-46).

import { useCallback, useState } from "react";
import type { PhyRunSnapshot } from "@/lib/phyModels";
import { Badge, Notice, PanelHeader, ProgressBar, monoStyle } from "../ui";
import { BUTTON_CLASS } from "./common";

/** Etiqueta y tono del badge por estado de corrida (mapa verbatim, UI-SPEC §S2.4). */
export const RUN_STATUS: Record<string, { label: string; tone: "ok" | "warn" | "err" | "dim" }> = {
  running: { label: "optimizando…", tone: "warn" },
  cancelling: { label: "cancelando…", tone: "warn" },
  done: { label: "terminada", tone: "ok" },
  failed: { label: "falló", tone: "err" },
  cancelled: { label: "cancelada", tone: "dim" },
  interrupted: { label: "interrumpida (reinicio del backend)", tone: "dim" },
};

const CANCEL_CONFIRM_TITLE =
  "¿cancelar? confirma — se detiene la optimización; lo ya evaluado queda en el historial";

export interface RunStageProps {
  run: PhyRunSnapshot;
  /** La fidelidad de la corrida exigía confirmar el coste ⇒ cancelar también se confirma. */
  requiresAck: boolean;
  /** Cancelación en vuelo (la petición salió, el polling aún no refleja el estado final). */
  cancelling: boolean;
  onCancel: () => Promise<void>;
  /** Corrida reabierta desde el historial (S3): `Badge dim` `corrida guardada`. */
  reopened?: boolean;
}

export function RunStage({ run, requiresAck, cancelling, onCancel, reopened }: RunStageProps) {
  const isCancelling =
    cancelling || run.status === "cancelling" || run.progress?.stage === "cancelling";
  const running = run.status === "running" || run.status === "cancelling";
  const status = isCancelling && running ? RUN_STATUS.cancelling : RUN_STATUS[run.status];

  const rounds = run.progress?.rounds ?? 0;
  const round = run.progress?.round ?? 0;
  const evaluations = run.progress?.evaluations;
  const logTail = run.progress?.log_tail ?? [];

  return (
    <>
      <PanelHeader title="2 · Corrida">
        <Badge tone={status?.tone ?? "dim"}>{status?.label ?? String(run.status)}</Badge>
        {reopened ? <Badge tone="dim">corrida guardada</Badge> : null}
        {run.fidelity ? <Badge tone="dim">fidelidad {run.fidelity}</Badge> : null}
        {run.family ? <Badge tone="dim">{run.family}</Badge> : null}
        {run.search ? <Badge tone="dim">estrategia {run.search}</Badge> : null}
        <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
          run{" "}
          <span
            className="select-text"
            style={{ color: "var(--electric)", borderBottom: "1px dotted var(--electric)" }}
          >
            {run.run_id}
          </span>
        </span>
        {running ? (
          <span className="ml-auto">
            <CancelButton
              requiresAck={requiresAck}
              cancelling={isCancelling}
              onCancel={onCancel}
            />
          </span>
        ) : null}
      </PanelHeader>

      {/* Progreso VISUAL obligatorio mientras corre: nunca un panel sin señal de vida. */}
      {running ? (
        rounds > 0 ? (
          <div className="flex items-center gap-3">
            <span
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "13px",
                color: "var(--electric)",
                whiteSpace: "nowrap",
              }}
            >
              Ronda {round}/{rounds}
            </span>
            <ProgressBar value={round / rounds} />
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <span
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "13px",
                color: "var(--electric)",
                whiteSpace: "nowrap",
              }}
            >
              {typeof evaluations === "number" ? `${evaluations} evaluaciones` : "optimizando"}
            </span>
            {/* Barra indeterminada: el modelo no reporta rondas (Phy-HL, Phy-HX). */}
            <div className="flex flex-1 animate-pulse" aria-hidden="true">
              <ProgressBar value={0.4} />
            </div>
          </div>
        )
      ) : null}

      {/* Error del backend ÍNTEGRO (mensaje + cola del traceback si la hay). */}
      {run.error?.message ? (
        <Notice tone="err">
          {run.error.message}
          {run.error.traceback_tail ? `\n${run.error.traceback_tail}` : ""}
        </Notice>
      ) : null}

      {/* Log: el eco de lo que la CLI imprimiría — sin filtrar ni embellecer. */}
      {logTail.length ? (
        <pre
          className="max-h-56 overflow-y-auto rounded-lg px-4 py-3 whitespace-pre-wrap"
          style={{
            background: "var(--surface-0)",
            border: "1px solid rgba(255,255,255,0.06)",
            color: "var(--ink-muted)",
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            lineHeight: 1.6,
            margin: 0,
          }}
        >
          {logTail.join("\n")}
        </pre>
      ) : null}
    </>
  );
}

/**
 * Cancelar corrida — ghost `--warning`. Con `requiresAck`, confirmación en dos
 * pasos en el MISMO botón: 1er click → `¿cancelar? confirma`; 2º click ejecuta;
 * Esc o perder el foco vuelve al reposo. Tras cancelar, `cancelando…`.
 */
function CancelButton({
  requiresAck,
  cancelling,
  onCancel,
}: {
  requiresAck: boolean;
  cancelling: boolean;
  onCancel: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);

  const handleClick = useCallback(async () => {
    if (cancelling) return;
    if (requiresAck && !confirming) {
      setConfirming(true);
      return;
    }
    setConfirming(false);
    await onCancel();
  }, [cancelling, requiresAck, confirming, onCancel]);

  const label = cancelling ? "cancelando…" : confirming ? "¿cancelar? confirma" : "cancelar corrida";

  return (
    <button
      type="button"
      onClick={handleClick}
      onBlur={() => setConfirming(false)}
      onKeyDown={(e) => {
        if (e.key === "Escape") setConfirming(false);
      }}
      disabled={cancelling}
      aria-live="polite"
      title={
        confirming
          ? CANCEL_CONFIRM_TITLE
          : requiresAck
            ? "Cancelar pide confirmación: la fidelidad de esta corrida es costosa"
            : "Se detiene la optimización; lo ya evaluado queda en el historial"
      }
      className={BUTTON_CLASS}
      style={{
        ...monoStyle,
        fontSize: "12px",
        color: "var(--warning)",
        background: confirming ? "rgba(245,158,11,0.12)" : "transparent",
        border: "1px solid rgba(245,158,11,0.35)",
        cursor: cancelling ? "wait" : "pointer",
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </button>
  );
}

export default RunStage;
