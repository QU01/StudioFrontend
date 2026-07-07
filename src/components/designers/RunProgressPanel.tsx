"use client";

// RunProgressPanel (02-UI-SPEC Screen 6) — progreso en vivo de una corrida de
// diseño con stop LIMPIO. Polling de getDesignRun cada ~1.5s (el plan 05 expone
// progreso por polling — determinista y suficiente, A5 de RESEARCH).
//
// Elementos: barra de progreso eléctrica (accent use 4), contadores mono
// "{k}/{n} evaluaciones · {mm:ss}", fase actual como eyebrow, botón "Detener
// corrida" (destructive OUTLINE) con dialog de confirmación (copy EXACTO del
// contrato) y confirm verbo+sustantivo "Detener corrida" / "Seguir corriendo".
//
// Estados terminales: done → recordDesignRun + callback al detalle; failed →
// copy de error del contrato; stopped/budget-exhausted → banner warning
// "Presupuesto agotado…". Cleanup del interval al desmontar (T-02-37).

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, X } from "lucide-react";
import {
  getDesignRun,
  stopDesignRun,
  recordDesignRun,
  type DesignRunConfig,
  type DesignRunSnapshot,
} from "@/lib/designers";

interface RunProgressPanelProps {
  runId: string;
  config: DesignRunConfig;
  designerVersionId: number;
  version: string;
  onClose: () => void;
  /** Se dispara cuando la corrida termina (done|stopped|failed) y ya se persistió. */
  onFinished: () => void;
}

const POLL_MS = 1500;

// Mapea la fase del backend (init|lhs|round) al vocabulario del contrato.
function phaseLabel(phase: string): string {
  switch (phase) {
    case "lhs":
      return "surrogate";
    case "round":
      return "active learning";
    case "init":
      return "inicializando";
    default:
      return "búsqueda";
  }
}

function fmtClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

export function RunProgressPanel({
  runId,
  config,
  designerVersionId,
  version,
  onClose,
  onFinished,
}: RunProgressPanelProps) {
  const [snap, setSnap] = useState<DesignRunSnapshot | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const persistedRef = useRef(false);
  const startRef = useRef<number | null>(null);

  // Reloj de pared local (solo para el contador mm:ss). El origen se fija en el
  // efecto (no en render) para no llamar Date.now() de forma impura.
  useEffect(() => {
    startRef.current = Date.now();
    const id = setInterval(() => {
      if (startRef.current != null) {
        setElapsed((Date.now() - startRef.current) / 1000);
      }
    }, 500);
    return () => clearInterval(id);
  }, []);

  // Persistencia al terminar (done|stopped) — una sola vez.
  const persistIfDone = useCallback(
    async (s: DesignRunSnapshot) => {
      if (persistedRef.current) return;
      if ((s.status === "done" || s.status === "stopped") && s.result) {
        persistedRef.current = true;
        await recordDesignRun(designerVersionId, version, config, s.result, runId);
        onFinished();
      } else if (s.status === "failed") {
        persistedRef.current = true;
        // El fallo NO persiste como corrida exitosa; solo cierra el panel.
      }
    },
    [config, designerVersionId, version, onFinished, runId],
  );

  // Polling del progreso — cleanup garantizado al desmontar (T-02-37).
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      const s = await getDesignRun(runId);
      if (cancelled) return;
      if (s) {
        setSnap(s);
        if (s.status === "done" || s.status === "stopped" || s.status === "failed") {
          await persistIfDone(s);
          return; // detener el polling en estados terminales.
        }
      }
      timer = setTimeout(tick, POLL_MS);
    };

    tick();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [runId, persistIfDone]);

  const handleStop = useCallback(async () => {
    setStopping(true);
    await stopDesignRun(runId);
    setStopping(false);
    setConfirmStop(false);
    // El polling detectará el estado terminal 'stopped' y persistirá el best-so-far.
  }, [runId]);

  const status = snap?.status ?? "running";
  const progress = snap?.progress;
  const evalsDone = progress?.evals_done ?? 0;
  const nEvals = progress?.n_evals ?? config.budget.n_evals;
  const pct = nEvals > 0 ? Math.min(100, Math.round((evalsDone / nEvals) * 100)) : 0;
  const budgetExhausted =
    snap?.result?.truncated_by_time || snap?.result?.truncated_by_user || status === "stopped";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.6)", backdropFilter: "blur(2px)" }}
    >
      <div
        className="w-full max-w-lg rounded-xl"
        style={{
          background: "var(--surface-2)",
          border: "1px solid rgba(255,255,255,0.08)",
          boxShadow: "var(--shadow-elevated)",
        }}
      >
        <div style={{ height: 3, background: "linear-gradient(90deg, var(--electric), var(--cyan))" }} />
        <div
          className="flex items-start justify-between gap-3 p-6"
          style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
        >
          <div>
            <h2
              style={{
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "20px",
                fontWeight: 600,
                color: "var(--ink-primary)",
              }}
            >
              Corrida en progreso
            </h2>
            <p
              className="mt-1"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "11px",
                textTransform: "uppercase",
                letterSpacing: "0.2em",
                color: "var(--ink-dim)",
              }}
            >
              {phaseLabel(progress?.phase ?? "init")}
            </p>
          </div>
          {status !== "running" && (
            <button
              onClick={onClose}
              aria-label="Cerrar"
              className="rounded-md p-1"
              style={{ color: "var(--ink-dim)" }}
            >
              <X size={18} />
            </button>
          )}
        </div>

        <div className="p-6 flex flex-col gap-5">
          {/* Estado failed — copy EXACTO del contrato. */}
          {status === "failed" ? (
            <div
              className="rounded-lg p-4"
              style={{ background: "var(--surface-3)", border: "1px solid rgba(239,68,68,0.35)" }}
            >
              <p style={{ fontSize: "14px", color: "var(--ink-primary)", lineHeight: 1.5 }}>
                La corrida de diseño falló: {snap?.error ?? "razón desconocida"}. Revisa la
                configuración o consulta el log del run en el historial.
              </p>
            </div>
          ) : (
            <>
              {/* Barra de progreso eléctrica (accent use 4). */}
              <div className="flex flex-col gap-2">
                <div
                  className="h-2 w-full rounded-full overflow-hidden"
                  style={{ background: "var(--surface-3)" }}
                >
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${pct}%`,
                      background: "var(--electric)",
                      boxShadow: status === "running" ? "var(--glow-electric)" : "none",
                    }}
                  />
                </div>
                {/* Contadores mono — copy del contrato. */}
                <div className="flex items-center justify-between">
                  <span
                    style={{
                      fontFamily: "var(--quasar-font-mono)",
                      fontSize: "12px",
                      color: "var(--ink-muted)",
                    }}
                  >
                    {evalsDone}/{nEvals} evaluaciones · {fmtClock(elapsed)}
                  </span>
                  <span
                    style={{
                      fontFamily: "var(--quasar-font-mono)",
                      fontSize: "12px",
                      color: "var(--cyan)",
                    }}
                  >
                    {pct}%
                  </span>
                </div>
              </div>

              {/* Banner presupuesto agotado / stop limpio — copy EXACTO. */}
              {budgetExhausted && (status === "stopped" || status === "done") && (
                <div
                  className="rounded-lg p-3"
                  style={{
                    background: "rgba(245,158,11,0.12)",
                    border: "1px solid rgba(245,158,11,0.35)",
                  }}
                >
                  <p style={{ fontSize: "13px", color: "var(--warning)", lineHeight: 1.5 }}>
                    Presupuesto agotado — se muestran los mejores candidatos hasta ahora,
                    etiquetados por fuente.
                  </p>
                </div>
              )}

              {/* Estado corriendo: spinner + botón Detener corrida (destructive outline). */}
              {status === "running" && (
                <div className="flex items-center justify-between gap-3">
                  <span
                    className="inline-flex items-center gap-2"
                    style={{ color: "var(--ink-muted)", fontSize: "14px" }}
                  >
                    <Loader2 size={16} className="animate-spin" style={{ color: "var(--electric)" }} />
                    Corriendo…
                  </span>
                  <button
                    onClick={() => setConfirmStop(true)}
                    className="px-4 py-2 rounded-lg text-[13px] font-semibold transition-all"
                    style={{
                      background: "transparent",
                      color: "var(--error)",
                      border: "1px solid rgba(239,68,68,0.45)",
                    }}
                  >
                    Detener corrida
                  </button>
                </div>
              )}

              {/* Terminal done/stopped: confirmación de cierre + botón ver resultado. */}
              {(status === "done" || status === "stopped") && (
                <button
                  onClick={onClose}
                  className="inline-flex items-center justify-center py-2.5 rounded-lg text-[14px] font-semibold transition-all"
                  style={{ background: "var(--electric)", color: "var(--surface-0)" }}
                >
                  Ver resultado en el historial
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Dialog de confirmación de stop (copy EXACTO, verbo+sustantivo). */}
      {confirmStop && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4"
          style={{ background: "rgba(0,0,0,0.6)", backdropFilter: "blur(2px)" }}
          onClick={() => setConfirmStop(false)}
        >
          <div
            className="w-full max-w-md rounded-xl p-6"
            style={{
              background: "var(--surface-2)",
              border: "1px solid rgba(255,255,255,0.08)",
              boxShadow: "var(--shadow-elevated)",
            }}
            onClick={(ev) => ev.stopPropagation()}
          >
            <h3
              style={{
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "18px",
                fontWeight: 600,
                color: "var(--ink-primary)",
              }}
            >
              Detener corrida
            </h3>
            <p
              className="mt-2"
              style={{ fontSize: "14px", color: "var(--ink-muted)", lineHeight: 1.5 }}
            >
              Se cierra limpiamente: los mejores candidatos hasta ahora se conservan etiquetados
              por fuente. El presupuesto consumido no se reembolsa.
            </p>
            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                onClick={() => setConfirmStop(false)}
                className="px-4 py-2 rounded-lg text-[13px] font-medium transition-all"
                style={{ background: "transparent", color: "var(--ink-muted)", border: "1px solid var(--surface-3)" }}
              >
                Seguir corriendo
              </button>
              <button
                onClick={handleStop}
                disabled={stopping}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-semibold transition-all disabled:opacity-60"
                style={{ background: "var(--error)", color: "var(--surface-0)" }}
              >
                {stopping ? <Loader2 size={14} className="animate-spin" /> : null}
                Detener corrida
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
