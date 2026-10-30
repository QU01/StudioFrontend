"use client";

// CampaignRunMonitor — monitor de corridas de la vista Campañas de Diseño.
//
// Modo vivo (status running): header con workflowRef + run_id truncado, barra
// de progreso evals_done/n_evals con la fase mapeada a copy, serie de
// hipervolumen acumulada CLIENT-SIDE por ronda (HvSparkline) y chips de gate
// por ronda (✓/✗ con texto, nunca solo color). Stop con confirmación inline de
// una línea — parada LIMPIA, jamás copy de kill.
//
// Modo terminal: done|stopped → cards F2 (CampaignResultCards) ARRIBA y debajo
// el DesignRunDetail de Diseñadores REUTILIZADO tal cual; failed → card de
// error con el mensaje + Volver.
//
// Patrón de progreso del proyecto: POLLING (no WS) — setTimeout recursivo de
// 1500 ms con `let cancelled = false` + clearTimeout en el cleanup (patrón
// RunProgressPanel). El polling se detiene en estados terminales
// (done|stopped|failed) y también cuando `active === false` (vista oculta):
// cero trabajo escondido.

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import {
  getDesignRun,
  resumeDesignRun,
  stopDesignRun,
  type DesignRunProgress,
  type DesignRunSnapshot,
} from "@/lib/designers";
import { useT, type Translate } from "@/lib/i18n";
import { DesignRunDetail } from "@/components/designers/DesignRunDetail";
import { HvSparkline, type HvPoint } from "./HvSparkline";
import { CampaignResultCards } from "./CampaignResultCards";

interface CampaignRunMonitorProps {
  runId: string;
  /** Si false, la vista está oculta: NO se hace polling. */
  active: boolean;
  /** "name@version" del workflow para el header. */
  workflowRef?: string | null;
  onBack: () => void;
}

const POLL_MS = 1500;

// Mapea la fase del backend al copy del monitor (F1/F2).
function phaseLabel(t: Translate, phase: string, round: number): string {
  switch (phase) {
    case "init":
      return t("designWorkflows.run.phases.init");
    case "lhs":
      return t("designWorkflows.run.phases.lhs");
    case "gate":
      return t("designWorkflows.run.phases.gate");
    case "remediation":
      return t("designWorkflows.run.phases.remediation");
    case "round":
      return t("designWorkflows.run.phases.round", { round });
    case "verification":
      return t("designWorkflows.run.phases.verification");
    case "staircase_verify":
      return t("designWorkflows.run.phases.staircaseVerify");
    case "sim_verification":
      return t("designWorkflows.sim.phaseSimVerification");
    case "residual_ladder":
      return t("designWorkflows.sim.phaseResidual", { round });
    default:
      return t("designWorkflows.run.phases.fallback");
  }
}

// Lee los indicadores F1/F2 del progress con narrowing (el tipo del lib NO se
// modifica; `indicators`/`gate_passed` llegan por el index signature unknown).
function readRoundPoint(progress: DesignRunProgress): HvPoint | null {
  const ind = progress.indicators;
  if (typeof ind !== "object" || ind === null) return null;
  const rec = ind as Record<string, unknown>;
  const hv =
    typeof rec.hypervolume === "number" && Number.isFinite(rec.hypervolume)
      ? rec.hypervolume
      : null;
  const nFront = typeof rec.n_front === "number" ? rec.n_front : 0;
  const gate = typeof progress.gate_passed === "boolean" ? progress.gate_passed : null;
  return { round: progress.round, hypervolume: hv, n_front: nFront, gate_passed: gate };
}

export function CampaignRunMonitor({
  runId,
  active,
  workflowRef,
  onBack,
}: CampaignRunMonitorProps) {
  const t = useT();
  const [snap, setSnap] = useState<DesignRunSnapshot | null>(null);
  const [hvSeries, setHvSeries] = useState<HvPoint[]>([]);
  const [confirmStop, setConfirmStop] = useState(false);
  const [stopping, setStopping] = useState(false);
  // Fase 30: reanudar una corrida CFD/FEM interrumpida (el polling se reabre con `pollKey`).
  const [resuming, setResuming] = useState(false);
  const [resumeError, setResumeError] = useState<string | null>(null);
  const [pollKey, setPollKey] = useState(0);

  // Polling — setTimeout recursivo con cancelación (patrón RunProgressPanel).
  // Sin `active` no hay trabajo oculto; el estado terminal corta el ciclo.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      const s = await getDesignRun(runId);
      if (cancelled) return;
      if (s) {
        setSnap(s);
        // Serie de hipervolumen acumulada client-side: una entrada por ronda
        // nueva vista en progress.indicators (al cierre de cada ronda).
        const point = readRoundPoint(s.progress);
        if (point) {
          setHvSeries((prev) =>
            prev.some((p) => p.round === point.round) ? prev : [...prev, point],
          );
        }
        if (
          s.status === "done" ||
          s.status === "stopped" ||
          s.status === "failed" ||
          s.status === "interrupted"
        ) {
          return; // estado terminal: detener el polling.
        }
      }
      timer = setTimeout(tick, POLL_MS);
    };

    void tick();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [runId, active, pollKey]);

  const handleResume = useCallback(async () => {
    setResuming(true);
    setResumeError(null);
    const err = await resumeDesignRun(runId);
    setResuming(false);
    if (err) {
      setResumeError(err);
      return;
    }
    setSnap(null);
    setPollKey((k) => k + 1); // vuelve a sondear la corrida reanudada
  }, [runId]);

  const handleStop = useCallback(async () => {
    setStopping(true);
    await stopDesignRun(runId);
    setStopping(false);
    setConfirmStop(false);
    // El polling detectará el estado terminal 'stopped' con el best-so-far.
  }, [runId]);

  const status = snap?.status ?? "running";
  const progress = snap?.progress;
  const evalsDone = progress?.evals_done ?? 0;
  const nEvals = progress?.n_evals ?? 0;
  const pct = nEvals > 0 ? Math.min(100, Math.round((evalsDone / nEvals) * 100)) : 0;
  const result = snap?.result;

  // ── Fase 30: corrida CFD/FEM interrumpida (o fallida con checkpoint) → Reanudar ──
  if (status === "interrupted" || (status === "failed" && snap?.resumable)) {
    const solverS = typeof progress?.solver_s === "number" ? progress.solver_s : 0;
    return (
      <div className="flex flex-col gap-4">
        <div
          className="rounded-lg p-4 flex flex-col gap-2"
          style={{ background: "var(--surface-2)", border: "1px solid rgba(245,158,11,0.35)" }}
          data-testid="design-run-interrupted"
        >
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "11px",
              textTransform: "uppercase",
              letterSpacing: "0.15em",
              color: "var(--warning)",
            }}
          >
            {status === "failed"
              ? t("designWorkflows.run.failedEyebrow")
              : t("designWorkflows.sim.interruptedEyebrow")}
          </span>
          <p style={{ fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
            {status === "failed" && snap?.error ? snap.error : t("designWorkflows.sim.interruptedBody")}
          </p>
          <p style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-primary)" }}>
            {t("designWorkflows.sim.interruptedProgress", {
              round: progress?.round ?? 0,
              done: evalsDone,
              total: nEvals,
              hours: (solverS / 3600).toFixed(2),
            })}
          </p>
          {resumeError ? (
            <p style={{ fontSize: "13px", color: "var(--error)" }}>
              {t("designWorkflows.sim.resumeFailed", { reason: resumeError })}
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => void handleResume()}
            disabled={resuming}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium transition-all"
            style={{
              background: "transparent",
              color: "var(--ink-primary)",
              border: "1px solid rgba(245,158,11,0.5)",
              opacity: resuming ? 0.6 : 1,
            }}
          >
            {resuming ? <Loader2 size={14} className="animate-spin" /> : null}
            {resuming ? t("designWorkflows.sim.resuming") : t("designWorkflows.sim.resume")}
          </button>
          <button
            onClick={onBack}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium transition-all"
            style={{
              background: "transparent",
              color: "var(--ink-primary)",
              border: "1px solid var(--surface-3)",
            }}
          >
            <ArrowLeft size={14} />
            {t("common.back")}
          </button>
        </div>
      </div>
    );
  }

  // ── Modo terminal: failed → card de error + Volver ──────────────────────────
  if (status === "failed") {
    return (
      <div className="flex flex-col gap-4">
        <div
          className="rounded-lg p-4 flex flex-col gap-2"
          style={{ background: "var(--surface-2)", border: "1px solid rgba(239,68,68,0.35)" }}
        >
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "11px",
              textTransform: "uppercase",
              letterSpacing: "0.15em",
              color: "var(--error)",
            }}
          >
            {t("designWorkflows.run.failedEyebrow")}
          </span>
          <p style={{ fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
            {snap?.error ?? t("designWorkflows.run.failedUnknown")}
          </p>
        </div>
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 self-start px-4 py-2 rounded-lg text-[13px] font-medium transition-all"
          style={{
            background: "transparent",
            color: "var(--ink-primary)",
            border: "1px solid var(--surface-3)",
          }}
        >
          <ArrowLeft size={14} />
          {t("common.back")}
        </button>
      </div>
    );
  }

  // ── Modo terminal: done|stopped con result → cards F2 + DesignRunDetail ─────
  if ((status === "done" || status === "stopped") && result) {
    return (
      <div className="flex flex-col gap-6">
        {/* 08-33/08-34: snapshot rehidratado desde el bundle tras un reinicio — se
            declara (disco = verdad), no se finge dataset ni progreso vivo. */}
        {snap?.rehydrated_from === "bundle" ? (
          <p style={{ fontSize: "13px", color: "var(--ink-dim)", lineHeight: 1.5 }}>
            {t("designWorkflows.run.rehydratedFromBundle")}
          </p>
        ) : null}
        <CampaignResultCards result={result} />
        <DesignRunDetail result={result} config={undefined} onBack={onBack} />
      </div>
    );
  }

  // done|stopped sin result (snapshot incompleto) — degradación honesta.
  if (status === "done" || status === "stopped") {
    return (
      <div className="flex flex-col gap-4">
        <p style={{ fontSize: "13px", color: "var(--ink-dim)", lineHeight: 1.5 }}>
          {t("designWorkflows.run.doneNoResult")}
        </p>
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 self-start px-4 py-2 rounded-lg text-[13px] font-medium transition-all"
          style={{
            background: "transparent",
            color: "var(--ink-primary)",
            border: "1px solid var(--surface-3)",
          }}
        >
          <ArrowLeft size={14} />
          {t("common.back")}
        </button>
      </div>
    );
  }

  // ── Modo vivo (running) ─────────────────────────────────────────────────────
  return (
    <div className="flex flex-col gap-5" data-tour="dw-monitor">
      {/* Header: workflowRef + run_id truncado + Volver + Parar. */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 flex-wrap">
          <h2
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "18px",
              fontWeight: 600,
              color: "var(--ink-primary)",
            }}
          >
            {workflowRef ?? t("designWorkflows.run.fallbackTitle")}
          </h2>
          <span
            title={runId}
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: "var(--ink-dim)",
            }}
          >
            {runId.slice(0, 12)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium transition-all"
            style={{
              background: "transparent",
              color: "var(--ink-primary)",
              border: "1px solid var(--surface-3)",
            }}
          >
            <ArrowLeft size={14} />
            {t("common.back")}
          </button>
          {!confirmStop && (
            <button
              onClick={() => setConfirmStop(true)}
              className="px-4 py-2 rounded-lg text-[13px] font-semibold transition-all"
              style={{
                background: "transparent",
                color: "var(--error)",
                border: "1px solid rgba(239,68,68,0.45)",
              }}
            >
              {t("designWorkflows.run.stop")}
            </button>
          )}
        </div>
      </div>

      {/* Confirmación inline de una línea — parada LIMPIA. */}
      {confirmStop && (
        <div
          className="rounded-lg px-4 py-3 flex items-center justify-between gap-3 flex-wrap"
          style={{ background: "var(--surface-2)", border: "1px solid rgba(239,68,68,0.35)" }}
        >
          <span style={{ fontSize: "13px", color: "var(--ink-muted)" }}>
            {t("designWorkflows.run.stopConfirmBody")}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setConfirmStop(false)}
              className="px-3 py-1.5 rounded-lg text-[13px] font-medium transition-all"
              style={{
                background: "transparent",
                color: "var(--ink-muted)",
                border: "1px solid var(--surface-3)",
              }}
            >
              {t("designWorkflows.run.keepRunning")}
            </button>
            <button
              onClick={handleStop}
              disabled={stopping}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-[13px] font-semibold transition-all disabled:opacity-60"
              style={{ background: "var(--error)", color: "var(--surface-0)" }}
            >
              {stopping ? <Loader2 size={13} className="animate-spin" /> : null}
              {t("designWorkflows.run.confirmStop")}
            </button>
          </div>
        </div>
      )}

      {/* Barra de progreso + fase actual. */}
      <div
        className="rounded-lg p-4 flex flex-col gap-3"
        style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
      >
        <div className="flex items-center justify-between gap-3">
          <span
            className="inline-flex items-center gap-2"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "11px",
              textTransform: "uppercase",
              letterSpacing: "0.15em",
              color: "var(--ink-dim)",
            }}
          >
            <Loader2 size={13} className="animate-spin" style={{ color: "var(--electric)" }} />
            {phaseLabel(t, progress?.phase ?? "init", progress?.round ?? 0)}
          </span>
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: "var(--ink-muted)",
            }}
          >
            {t("designWorkflows.run.progress", { done: evalsDone, total: nEvals, pct })}
          </span>
        </div>
        <div className="h-2 w-full rounded-full overflow-hidden" style={{ background: "var(--surface-3)" }}>
          <div
            className="h-full rounded-full transition-all"
            style={{ width: `${pct}%`, background: "var(--electric)" }}
          />
        </div>

        {/* Serie de hipervolumen (o n_front con ≥3 objetivos) por ronda. */}
        {hvSeries.length > 0 && <HvSparkline points={hvSeries} />}

        {/* Chips de gate por ronda — símbolo + texto, nunca solo color. */}
        {hvSeries.some((p) => p.gate_passed != null) && (
          <div className="flex items-center gap-2 flex-wrap">
            {hvSeries
              .filter((p) => p.gate_passed != null)
              .map((p) => (
                <span
                  key={p.round}
                  className="inline-flex items-center rounded-full px-3 py-1"
                  style={
                    p.gate_passed
                      ? {
                          fontFamily: "var(--quasar-font-mono)",
                          fontSize: "12px",
                          color: "var(--success)",
                          background: "rgba(34,197,94,0.12)",
                          border: "1px solid rgba(34,197,94,0.35)",
                        }
                      : {
                          fontFamily: "var(--quasar-font-mono)",
                          fontSize: "12px",
                          color: "var(--warning)",
                          background: "rgba(245,158,11,0.12)",
                          border: "1px solid rgba(245,158,11,0.35)",
                        }
                  }
                >
                  {p.gate_passed
                    ? t("designWorkflows.run.gatePassed", { round: p.round })
                    : t("designWorkflows.run.gateFailed", { round: p.round })}
                </span>
              ))}
          </div>
        )}
      </div>

      {/* Conectando (aún sin snapshot). */}
      {!snap && (
        <p style={{ fontSize: "13px", color: "var(--ink-dim)" }}>
          {t("designWorkflows.run.connecting")}
        </p>
      )}
    </div>
  );
}
