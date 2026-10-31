"use client";

// CampaignRunMonitor — monitor de corridas de la vista Campañas de Diseño.
//
// Modo vivo (status running): header con workflowRef + run_id truncado, barra
// de progreso evals_done/n_evals con la fase mapeada a copy, serie de
// hipervolumen acumulada CLIENT-SIDE por ronda (HvSparkline) y chips de gate
// por ronda (✓/✗ con texto, nunca solo color). Stop con confirmación inline de
// una línea — parada LIMPIA, jamás copy de kill.
//
// Modo terminal: done|stopped → cabecera de la corrida con cifras (RunHero, patrón
// Prime Radiant) y el DesignRunDetail de Diseñadores REUTILIZADO en `layout="split"`:
// frente, candidatos y geometría al centro; cards F2 (CampaignResultCards), presupuesto
// y procedencia en la columna lateral. failed → card de error con el mensaje + Volver.
//
// Patrón de progreso del proyecto: POLLING (no WS) — setTimeout recursivo de
// 1500 ms con `let cancelled = false` + clearTimeout en el cleanup (patrón
// RunProgressPanel). El polling se detiene en estados terminales
// (done|stopped|failed) y también cuando `active === false` (vista oculta):
// cero trabajo escondido.

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Loader2, Play, Square } from "lucide-react";
import {
  getDesignRun,
  resumeDesignRun,
  stopDesignRun,
  type DesignRunProgress,
  type DesignRunSnapshot,
} from "@/lib/designers";
import { useLocale, useT, type Translate } from "@/lib/i18n";
import { chrome } from "@/lib/ui/chrome";
import { StatusPill } from "@/components/shell/StatusPill";
import { DesignRunDetail } from "@/components/designers/DesignRunDetail";
import { HvSparkline, type HvPoint } from "./HvSparkline";
import { CampaignResultCards } from "./CampaignResultCards";
import { RunHero, type RunHeroStat } from "./RunHero";
import { CAMPAIGN_STAGE_TONES, strategyLabel } from "../campaignDigest";

interface CampaignRunMonitorProps {
  runId: string;
  /** Si false, la vista está oculta: NO se hace polling. */
  active: boolean;
  /** "name@version" del workflow para el header. */
  workflowRef?: string | null;
  onBack: () => void;
}

const POLL_MS = 1500;

const PRIMARY =
  "inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]";
const GHOST =
  "inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-3)] px-3.5 text-sm font-semibold text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-[var(--electric)] disabled:opacity-60";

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
  const { locale } = useLocale();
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
  const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });

  const backButton = (
    <button type="button" onClick={onBack} className={GHOST}>
      <ArrowLeft size={14} aria-hidden="true" />
      {t("designWorkflows.layout.run.back")}
    </button>
  );

  // ── Fase 30: corrida CFD/FEM interrumpida (o fallida con checkpoint) → Reanudar ──
  if (status === "interrupted" || (status === "failed" && snap?.resumable)) {
    const solverS = typeof progress?.solver_s === "number" ? progress.solver_s : 0;
    return (
      <div className="flex flex-col gap-4">
        <RunHero
          runId={runId}
          workflowRef={workflowRef}
          status={status === "failed" ? "failed" : "interrupted"}
          title={
            status === "failed"
              ? t("designWorkflows.run.failedEyebrow")
              : t("designWorkflows.sim.interruptedEyebrow")
          }
          actions={backButton}
        />
        <section
          className={chrome.card + " flex flex-col gap-2.5 p-5"}
          style={{ borderColor: "rgba(245,158,11,0.35)" }}
          data-testid="design-run-interrupted"
        >
          <p className="text-[13px] leading-normal text-[var(--ink-muted)]">
            {status === "failed" && snap?.error ? snap.error : t("designWorkflows.sim.interruptedBody")}
          </p>
          <p className="font-mono text-xs">
            {t("designWorkflows.sim.interruptedProgress", {
              round: progress?.round ?? 0,
              done: evalsDone,
              total: nEvals,
              hours: (solverS / 3600).toFixed(2),
            })}
          </p>
          {resumeError ? (
            <p className="text-[13px] text-[var(--error)]">
              {t("designWorkflows.sim.resumeFailed", { reason: resumeError })}
            </p>
          ) : null}
          <div>
            <button
              type="button"
              onClick={() => void handleResume()}
              disabled={resuming}
              className={PRIMARY + " disabled:opacity-60"}
              style={{ background: "var(--electric)", color: "var(--surface-0)" }}
            >
              {resuming ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
              {resuming ? t("designWorkflows.sim.resuming") : t("designWorkflows.sim.resume")}
            </button>
          </div>
        </section>
      </div>
    );
  }

  // ── Modo terminal: failed → card de error + Volver ──────────────────────────
  if (status === "failed") {
    return (
      <div className="flex flex-col gap-4">
        <RunHero
          runId={runId}
          workflowRef={workflowRef}
          status="failed"
          title={t("designWorkflows.run.failedEyebrow")}
          actions={backButton}
        />
        <p className={chrome.card + " p-5 text-[13px] leading-normal text-[var(--ink-muted)]"} style={{ borderColor: "rgba(239,68,68,0.35)" }}>
          {snap?.error ?? t("designWorkflows.run.failedUnknown")}
        </p>
      </div>
    );
  }

  // ── Modo terminal: done|stopped con result → cabecera con cifras + detalle dividido ──
  if ((status === "done" || status === "stopped") && result) {
    const front = result.pareto_front.length;
    const recommended = result.recommended ?? null;
    const budget = result.budget_consumed;
    const stats: RunHeroStat[] = [
      { value: num.format(front), label: t("designWorkflows.layout.run.statFront"), tone: CAMPAIGN_STAGE_TONES.pareto },
      {
        value: recommended != null ? `#${recommended + 1}` : t("designWorkflows.layout.run.recommendedNone"),
        label: t("designWorkflows.layout.run.statRecommended"),
        tone: CAMPAIGN_STAGE_TONES.modelo,
      },
      {
        value: num.format(budget?.n_evals ?? 0),
        label: t("designWorkflows.layout.run.statEvals"),
        tone: CAMPAIGN_STAGE_TONES.datos,
      },
      {
        value: budget?.wall_clock_s != null ? num.format(budget.wall_clock_s / 60) : "—",
        label: t("designWorkflows.layout.run.statTime"),
        tone: CAMPAIGN_STAGE_TONES.aceptacion,
      },
      {
        value: strategyLabel(t, result.strategy),
        label: t("designWorkflows.layout.run.statStrategy"),
        tone: CAMPAIGN_STAGE_TONES.mejora,
      },
    ];
    return (
      <div className="flex flex-col gap-5">
        <RunHero
          runId={runId}
          workflowRef={workflowRef}
          status={status}
          title={
            front === 1
              ? t("designWorkflows.layout.run.frontOne")
              : t("designWorkflows.layout.run.frontOther", { count: front })
          }
          stats={stats}
          actions={backButton}
        />
        {/* 08-33/08-34: snapshot rehidratado desde el bundle tras un reinicio — se
            declara (disco = verdad), no se finge dataset ni progreso vivo. */}
        {snap?.rehydrated_from === "bundle" ? (
          <p className="text-[13px] leading-normal text-[var(--ink-dim)]">
            {t("designWorkflows.run.rehydratedFromBundle")}
          </p>
        ) : null}
        <DesignRunDetail
          result={result}
          config={undefined}
          onBack={onBack}
          layout="split"
          aside={<CampaignResultCards result={result} />}
        />
      </div>
    );
  }

  // done|stopped sin result (snapshot incompleto) — degradación honesta.
  if (status === "done" || status === "stopped") {
    return (
      <div className="flex flex-col gap-4">
        <RunHero
          runId={runId}
          workflowRef={workflowRef}
          status={status}
          title={workflowRef ?? t("designWorkflows.run.fallbackTitle")}
          actions={backButton}
        />
        <p className="text-[13px] leading-normal text-[var(--ink-dim)]">{t("designWorkflows.run.doneNoResult")}</p>
      </div>
    );
  }

  // ── Modo vivo (running) ─────────────────────────────────────────────────────
  return (
    <div className="flex flex-col gap-5" data-tour="dw-monitor">
      <RunHero
        runId={runId}
        workflowRef={workflowRef}
        status="running"
        title={workflowRef ?? t("designWorkflows.layout.run.liveTitle")}
        stats={[
          {
            value: `${num.format(evalsDone)} / ${num.format(nEvals)}`,
            label: t("designWorkflows.layout.run.statEvals"),
            tone: CAMPAIGN_STAGE_TONES.datos,
          },
          { value: `${pct} %`, label: t("designWorkflows.layout.run.progressTitle"), tone: CAMPAIGN_STAGE_TONES.pareto },
        ]}
        actions={
          <>
            {backButton}
            {!confirmStop && (
              <button
                type="button"
                onClick={() => setConfirmStop(true)}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-[rgba(239,68,68,0.45)] px-3.5 text-sm font-semibold text-[var(--error)] focus-visible:outline-2 focus-visible:outline-[var(--electric)]"
              >
                <Square size={12} aria-hidden="true" />
                {t("designWorkflows.run.stop")}
              </button>
            )}
          </>
        }
      />

      {/* Confirmación inline de una línea — parada LIMPIA. */}
      {confirmStop && (
        <div
          className={chrome.card + " flex flex-wrap items-center justify-between gap-3 px-4 py-3"}
          style={{ borderColor: "rgba(239,68,68,0.35)" }}
        >
          <span className="text-[13px] text-[var(--ink-muted)]">{t("designWorkflows.run.stopConfirmBody")}</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setConfirmStop(false)} className={GHOST}>
              {t("designWorkflows.run.keepRunning")}
            </button>
            <button
              type="button"
              onClick={handleStop}
              disabled={stopping}
              className={PRIMARY + " disabled:opacity-60"}
              style={{ background: "var(--error)", color: "var(--surface-0)" }}
            >
              {stopping ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
              {t("designWorkflows.run.confirmStop")}
            </button>
          </div>
        </div>
      )}

      {/* Barra de progreso + fase actual + hipervolumen por ronda. */}
      <section className={chrome.card + " flex flex-col gap-3.5 px-5 py-[18px]"}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Loader2 size={14} className="animate-spin" style={{ color: "var(--electric)" }} aria-hidden="true" />
            {phaseLabel(t, progress?.phase ?? "init", progress?.round ?? 0)}
          </h3>
          <span className="font-mono text-xs text-[var(--ink-muted)]">
            {t("designWorkflows.run.progress", { done: evalsDone, total: nEvals, pct })}
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-3)]">
          <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: "var(--electric)" }} />
        </div>

        {/* Serie de hipervolumen (o n_front con ≥3 objetivos) por ronda. */}
        {hvSeries.length > 0 && <HvSparkline points={hvSeries} />}

        {/* Chips de gate por ronda — símbolo + texto, nunca solo color. */}
        {hvSeries.some((p) => p.gate_passed != null) && (
          <div className="flex flex-wrap items-center gap-2">
            {hvSeries
              .filter((p) => p.gate_passed != null)
              .map((p) => (
                <StatusPill key={p.round} tone={p.gate_passed ? "ok" : "warn"}>
                  {p.gate_passed
                    ? t("designWorkflows.run.gatePassed", { round: p.round })
                    : t("designWorkflows.run.gateFailed", { round: p.round })}
                </StatusPill>
              ))}
          </div>
        )}

        {/* Conectando (aún sin snapshot). */}
        {!snap && <p className="text-[13px] text-[var(--ink-dim)]">{t("designWorkflows.run.connecting")}</p>}
      </section>
    </div>
  );
}
