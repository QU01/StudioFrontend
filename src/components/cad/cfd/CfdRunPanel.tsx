"use client";

// Pantalla 4 «Ejecución en vivo» del caso CFD (plan CFD nativo, 6.2).
//
// - `CfdRunMonitor` (columna del visor): etiqueta de estado, «Ver campos parciales» y «Cancelar», los
//   cuatro indicadores (iteración / máximo, caída de residuos frente al criterio, CFL y s/iter) y la
//   gráfica de residuos escalados en escala logarítmica con la línea del criterio.
// - `CfdRunSide` (inspector): Cd/Cl con su variación en las últimas 50 iteraciones, balance de masa y
//   el registro (cola de los eventos de la corrida).
// - Fase 15: salud del solver (etapa, GMRES, celdas recortadas, pasos rechazados), linaje y, en una
//   corrida terminada con checkpoint, «Reanudar» y «Arranque en caliente».
// Las gráficas son SVG propio: pocas series y sin dependencias.

import { Ban, Eye, Flame, Play } from "lucide-react";
import {
  forceSpread,
  isLive,
  residualSeries,
  runIndicators,
  runPhase,
  type ConvergenceSpec,
  type LiveMonitor,
  type NativeRunStatus,
  type RunPhase,
  type ForceDirections,
  type ResumeMode,
} from "@/lib/cfdNative";
import { useT } from "@/lib/i18n";
import { CfdRotorMonitor } from "./CfdRotorResults";
import { Block, Note, box, button, fmt, hint, mono, pct } from "./cfdUi";

const PHASE_COLOR: Record<RunPhase, string> = {
  queued: "var(--ink-muted)",
  solving: "#3AA0FF",
  converged: "#5CC8E8",
  unconverged: "#F59E0B",
  cancelled: "var(--ink-muted)",
  error: "#EF4444",
};

export function PhaseTag({ run }: { run: NativeRunStatus | null }) {
  const t = useT();
  const phase = runPhase(run);
  if (!phase) return null;
  const c = PHASE_COLOR[phase];
  return (
    <span data-testid="cfd-run-phase" data-phase={phase} className="rounded-full px-2.5 py-0.5" style={{ ...mono(11.5, c), border: `1px solid ${c}`, background: "var(--surface-2)" }}>
      {phase === "solving" ? "● " : ""}
      {t(`cad.cfd.run.phase_${phase}`)}
    </span>
  );
}

const SERIES = [
  { key: "continuity", color: "#3AA0FF" },
  { key: "momentum", color: "#5CC8E8" },
  { key: "energy", color: "#F59E0B" },
  { key: "sa", color: "#B0BEC5" },
] as const;

/** Gráfica log₁₀ de residuos escalados (1 en las primeras iteraciones) con la línea del criterio. */
export function ResidualChart({ history, criterion, maxIterations }: { history: LiveMonitor[]; criterion: number; maxIterations: number }) {
  const t = useT();
  const W = 640;
  const H = 240;
  const pad = { l: 44, r: 12, t: 10, b: 26 };
  const data = residualSeries(history);
  const series = SERIES.filter((s) => s.key !== "sa" || history.some((h) => h.drop_orders.sa !== undefined));
  const last = data.length ? data[data.length - 1].iteration : 0;
  const xmax = Math.max(10, Math.min(maxIterations, Math.ceil(Math.max(last, 1) * 1.15)));
  const lows = data.flatMap((d) => series.map((s) => d[s.key])).filter((v) => v > 0);
  const ymin = Math.floor(Math.min(-criterion - 0.5, ...lows.map((v) => Math.log10(v))));
  const ymax = 1;
  const x = (it: number) => pad.l + ((W - pad.l - pad.r) * it) / xmax;
  const y = (lg: number) => pad.t + ((H - pad.t - pad.b) * (ymax - lg)) / (ymax - ymin);
  const ticks: number[] = [];
  for (let k = ymax; k >= ymin; k--) ticks.push(k);
  return (
    <figure className="flex flex-col gap-1" style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t("cad.cfd.run.chartLabel")} className="w-full" style={{ maxHeight: 300 }}>
        {ticks.map((k) => (
          <g key={k}>
            <line x1={pad.l} x2={W - pad.r} y1={y(k)} y2={y(k)} stroke="rgba(255,255,255,0.06)" />
            <text x={pad.l - 6} y={y(k) + 3} textAnchor="end" fontSize="10" fill="var(--ink-dim)" fontFamily="var(--quasar-font-mono)">
              1e{k}
            </text>
          </g>
        ))}
        <line x1={pad.l} x2={W - pad.r} y1={y(-criterion)} y2={y(-criterion)} stroke="#B0BEC5" strokeDasharray="5 4" />
        <text x={W - pad.r} y={y(-criterion) - 4} textAnchor="end" fontSize="10" fill="#B0BEC5" fontFamily="var(--quasar-font-mono)">
          {t("cad.cfd.run.criterionLine", { orders: fmt(criterion, 3) })}
        </text>
        {series.map((s) =>
          data.length > 1 ? (
            <polyline
              key={s.key}
              fill="none"
              stroke={s.color}
              strokeWidth={1.6}
              points={data.map((d) => `${x(d.iteration).toFixed(1)},${y(Math.log10(Math.max(d[s.key], 1e-300))).toFixed(1)}`).join(" ")}
            />
          ) : null,
        )}
        <text x={(W + pad.l) / 2} y={H - 6} textAnchor="middle" fontSize="10" fill="var(--ink-dim)" fontFamily="var(--quasar-font-mono)">
          {t("cad.cfd.run.iteration")} (0–{xmax})
        </text>
      </svg>
      <figcaption className="flex flex-wrap gap-3">
        {series.map((s) => (
          <span key={s.key} className="flex items-center gap-1" style={mono(11, "var(--ink-muted)")}>
            <span aria-hidden="true" style={{ width: 14, height: 2, background: s.color, display: "inline-block" }} />
            {t(`cad.cfd.run.res_${s.key}`)}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

function Indicator({ label, value, sub, testId }: { label: string; value: string; sub?: string; testId: string }) {
  return (
    <div style={{ ...box, gap: 4, padding: "10px 12px" }} data-testid={testId}>
      <span style={mono(10.5, "var(--ink-dim)")}>{label}</span>
      <span style={mono(18)}>{value}</span>
      {sub ? <span style={mono(10.5, "var(--ink-muted)")}>{sub}</span> : null}
    </div>
  );
}

export interface CfdRunMonitorProps {
  run: NativeRunStatus | null;
  history: LiveMonitor[];
  convergence: ConvergenceSpec;
  onPartial: () => void;
  onCancel: () => void;
  partialAvailable: boolean;
  /** Corrida hija desde el último checkpoint; sin él no se ofrece continuar. */
  onResume?: (mode: ResumeMode) => void;
  resuming?: boolean;
  /** Error de la última acción (p. ej. un 409 al reanudar). */
  error?: string | null;
}

/** Etapa, calidad de GMRES, celdas recortadas y pasos rechazados del último paso (15.1, 15.4). */
export function SolverHealth({ live, history }: { live: LiveMonitor | null; history: LiveMonitor[] }) {
  const t = useT();
  if (!live || live.linear_residual === undefined) return null;
  const rejected = history.reduce((n, h) => n + (h.rejections ?? 0), 0);
  return (
    <section style={box} data-testid="cfd-solver-health">
      <span style={mono(11, "var(--ink-muted)")}>{t("cad.cfd.run.numerics")}</span>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Indicator testId="ind-stage" label={t("cad.cfd.run.stage")} value={live.stage ? t(`cad.cfd.run.stage_${live.stage}`) : "—"} sub={live.flux} />
        <Indicator
          testId="ind-gmres"
          label={t("cad.cfd.run.gmres")}
          value={t("cad.cfd.run.gmresValue", { res: fmt(live.linear_residual, 2), n: String(live.krylov_iterations ?? "—") })}
          sub={live.krylov_info ? t("cad.cfd.run.gmresShort") : undefined}
        />
        <Indicator testId="ind-limited" label={t("cad.cfd.run.limited")} value={pct(live.limited_fraction, 2)} />
        <Indicator testId="ind-rejected" label={t("cad.cfd.run.rejections")} value={String(rejected)} sub={rejected ? t("cad.cfd.run.rejectionsHint") : undefined} />
      </div>
    </section>
  );
}

/** Insignia del arranque (fase 38). «Verificado por el solver» sólo con el modelo sellado y sin retroceso: la red
 * propone W₀ y el solver certifica; nunca se muestra una aceleración sin un par medido. */
export function initializationLabel(init: NonNullable<NativeRunStatus["initialization"]>, t: (k: string, v?: Record<string, string>) => string): string {
  if (init.fallback) {
    return init.kind === "neural"
      ? t("cad.cfd.run.init_neural_rejected", { reason: init.fallback.message })
      : t("cad.cfd.run.init_fallback", { reason: init.fallback.message });
  }
  if (init.kind === "interpolated") return t("cad.cfd.run.init_interpolated", { n: String(init.sources?.length ?? 0) });
  if (init.model_state !== "verificada") return `${t("cad.cfd.run.init_neural_unverified")} · ${t("cad.cfd.run.init_neural_experimental")}`;
  return t("cad.cfd.run.init_neural_verified");
}

/** Linaje, checkpoint y, si la corrida terminó con uno, las dos formas de continuarla (15.6, 15.8). */
export function RunRecovery({ run, onResume, resuming }: { run: NativeRunStatus | null; onResume?: (mode: ResumeMode) => void; resuming?: boolean }) {
  const t = useT();
  if (!run) return null;
  const rec = run.recovery;
  const canContinue = !isLive(run) && !!rec?.available && !!onResume;
  return (
    <>
      {run.orphaned ? <Note tone="warn">{t("cad.cfd.run.orphaned")}</Note> : null}
      {run.compute ? (
        <span style={hint} data-testid="cfd-run-compute" title={run.compute.backend_id}>
          {run.compute.backend === "torch"
            ? t("cad.cfd.run.computeGpu", { gpu: run.compute.gpu ?? run.compute.device ?? "GPU", precision: run.compute.jacobian_precision.toUpperCase() })
            : t("cad.cfd.run.computeCpu", { reason: run.compute.reason || "—" })}
          {run.compute.fallback ? ` · ${t("cad.cfd.run.computeFallback")}` : ""}
        </span>
      ) : null}
      {run.initialization ? (
        <span style={hint} data-testid="cfd-run-initialization" title={run.initialization.fallback?.message ?? undefined}>
          {initializationLabel(run.initialization, t)}
        </span>
      ) : null}
      {run.lineage ? (
        <span style={hint} data-testid="cfd-run-lineage">
          {t(`cad.cfd.run.lineage_${run.lineage.mode}`, { parent: run.lineage.parent_run_id, iteration: String(run.lineage.iteration) })}
        </span>
      ) : null}
      {run.checkpoint && isLive(run) ? (
        <span style={hint} data-testid="cfd-run-checkpoint">
          {t("cad.cfd.run.checkpoint", { iteration: String(run.checkpoint.iteration), reason: run.checkpoint.reason })}
        </span>
      ) : null}
      {canContinue ? (
        <section style={box} data-testid="cfd-run-recovery">
          <span style={mono(11, "var(--ink-muted)")}>{t("cad.cfd.run.recoveryTitle")}</span>
          <span style={hint}>{t("cad.cfd.run.recoveryHint", { iteration: String(rec?.iteration ?? "—") })}</span>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={resuming} onClick={() => onResume?.("resume")} className="flex items-center gap-1 disabled:opacity-50" style={button(true)}>
              <Play size={13} aria-hidden="true" />
              {t("cad.cfd.run.resume")}
            </button>
            <button type="button" disabled={resuming} onClick={() => onResume?.("warm_start")} className="flex items-center gap-1 disabled:opacity-50" style={button(false)}>
              <Flame size={13} aria-hidden="true" />
              {t("cad.cfd.run.warmStart")}
            </button>
          </div>
        </section>
      ) : !isLive(run) && rec && !rec.available && run.status === "interrupted" ? (
        <Note tone="info">{t("cad.cfd.run.relaunchHint")}</Note>
      ) : null}
    </>
  );
}

export function CfdRunMonitor({ run, history, convergence, onPartial, onCancel, partialAvailable, onResume, resuming, error }: CfdRunMonitorProps) {
  const t = useT();
  const live = run?.live ?? history[history.length - 1] ?? null;
  const ind = runIndicators(live, convergence);
  const running = isLive(run);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3" data-testid="cfd-run-monitor">
      <div className="flex flex-wrap items-center gap-2">
        <PhaseTag run={run} />
        {run ? <span style={mono(11, "var(--ink-dim)")}>{run.run_id}</span> : null}
        <span className="flex-1" />
        <button type="button" onClick={onPartial} disabled={!partialAvailable} className="flex items-center gap-1 disabled:opacity-50" style={button(false)}>
          <Eye size={13} aria-hidden="true" />
          {t("cad.cfd.run.partial")}
        </button>
        <button type="button" onClick={onCancel} disabled={!running} className="flex items-center gap-1 disabled:opacity-50" style={button(false)}>
          <Ban size={13} aria-hidden="true" />
          {t("cad.cfd.run.cancel")}
        </button>
      </div>
      {!run ? <Note tone="info">{t("cad.cfd.run.none")}</Note> : null}
      {run?.error ? <Note tone="error">{t("cad.cfd.run.failed", { message: run.error.message })}</Note> : null}
      <RunRecovery run={run} onResume={onResume} resuming={resuming} />
      {error ? <Note tone="error">{error}</Note> : null}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Indicator testId="ind-iteration" label={t("cad.cfd.run.iteration")} value={`${ind.iteration} / ${ind.maxIterations}`} />
        <Indicator
          testId="ind-drop"
          label={t("cad.cfd.run.drop")}
          value={ind.drop === null ? "—" : t("cad.cfd.run.ordersValue", { n: fmt(ind.drop, 3) })}
          sub={t("cad.cfd.run.criterion", { n: fmt(ind.criterion, 3) })}
        />
        <Indicator testId="ind-cfl" label="CFL" value={fmt(ind.cfl, 3)} />
        <Indicator testId="ind-spi" label={t("cad.cfd.run.sPerIter")} value={ind.sPerIter === null ? "—" : `${fmt(ind.sPerIter, 3)} s`} />
      </div>
      <section style={box}>
        <span style={mono(11, "var(--ink-muted)")}>{t("cad.cfd.run.residuals")}</span>
        <ResidualChart history={history} criterion={convergence.orders} maxIterations={convergence.max_iterations} />
      </section>
      <SolverHealth live={live} history={history} />
    </div>
  );
}

/** Serie simple (Cd o Cl) de las últimas iteraciones. */
function Spark({ values, color, label }: { values: number[]; color: string; label: string }) {
  const W = 300;
  const H = 70;
  if (values.length < 2) return <span style={hint}>—</span>;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || Math.abs(hi) || 1;
  const pts = values.map((v, i) => `${((W * i) / (values.length - 1)).toFixed(1)},${(H - 4 - ((H - 8) * (v - lo)) / span).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="w-full">
      <polyline fill="none" stroke={color} strokeWidth={1.5} points={pts} />
    </svg>
  );
}

export interface CfdRunSideProps {
  run: NativeRunStatus | null;
  history: LiveMonitor[];
  directions?: ForceDirections;
}

export function CfdRunSide({ run, history, directions }: CfdRunSideProps) {
  const t = useT();
  const recent = history.slice(-200);
  const spread = forceSpread(history, 50);
  const last = history[history.length - 1];
  const axes = last?.directions ?? run?.resolved?.reference?.directions ?? directions;
  const hasForces = recent.some((h) => h.cd !== null);
  const log = [
    run?.started_at ? `${run.started_at.slice(11, 19)} ${t("cad.cfd.run.logQueued")}` : null,
    run?.stage ? t("cad.cfd.run.logStage", { stage: run.stage }) : null,
    ...(run?.warnings ?? []).map((w) => `⚠ ${w.message}`),
    ...history.slice(-6).map((h) => `it ${h.iteration} · Δ ${fmt(Math.min(h.drop_orders.continuity, h.drop_orders.momentum, h.drop_orders.energy, h.drop_orders.sa ?? Infinity), 3)} · CFL ${fmt(h.cfl, 3)}`),
    run?.finished_at ? `${run.finished_at.slice(11, 19)} ${t(`cad.cfd.run.logEnd_${run.status}`)}` : null,
    run?.error ? `✕ ${run.error.message}` : null,
  ].filter(Boolean) as string[];
  return (
    <div className="flex flex-col gap-3" data-testid="cfd-run-side">
      <CfdRotorMonitor live={run?.live} history={history} />
      <Block title={t("cad.cfd.run.forces")}>
        <span style={hint}>D {JSON.stringify(axes?.drag ?? null)} · L {JSON.stringify(axes?.lift ?? null)} · Y {JSON.stringify(axes?.side ?? null)}</span>
        <span style={mono(11)}>CY {fmt(last?.cy, 4)} · Croll {fmt(last?.c_roll, 4)} · Cpitch {fmt(last?.c_pitch, 4)} · Cyaw {fmt(last?.c_yaw, 4)}</span>
        {hasForces ? (
          <>
            <div className="flex items-baseline gap-3">
              <span style={mono(12)}>Cd {fmt(last?.cd, 4)}</span>
              <span style={mono(12)}>Cl {fmt(last?.cl, 4)}</span>
            </div>
            <Spark values={recent.filter((h) => h.cd !== null).map((h) => h.cd as number)} color="#3AA0FF" label="Cd" />
            <Spark values={recent.filter((h) => h.cl !== null).map((h) => h.cl as number)} color="#F59E0B" label="Cl" />
            <span style={hint} data-testid="cfd-force-spread">
              {spread ? t("cad.cfd.run.spread", { cd: fmt(spread.cd, 3), cl: fmt(spread.cl, 3) }) : t("cad.cfd.run.spreadWait")}
            </span>
          </>
        ) : (
          <span style={hint}>{t("cad.cfd.run.noForces")}</span>
        )}
      </Block>
      <Block title={t("cad.cfd.run.massBalance")}>
        <span style={mono(14)} data-testid="cfd-mass-balance">
          {pct(last?.mass_imbalance, 3)}
        </span>
        <span style={hint}>{t("cad.cfd.run.massHint")}</span>
      </Block>
      <Block title={t("cad.cfd.run.log")}>
        <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap" style={{ ...mono(10.5, "var(--ink-muted)"), margin: 0 }} aria-live="polite">
          {log.join("\n") || "—"}
        </pre>
      </Block>
    </div>
  );
}
