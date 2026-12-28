"use client";

// SimulationLevelsCard — pantalla 17 (fase 30 del CFD): los niveles CFD/FEM de la escalera dentro del
// resultado de una campaña. Muestra los niveles con su coste medido, el presupuesto en horas de solver,
// los pares de calibración acumulados y su peldaño, qué candidatos se verificaron con una corrida real,
// los puntos «sin dato» con su causa y por qué cada punto pasó (o no) al nivel caro.
//
// `result.simulation` no existe en el tipo DesignRunResult: se lee con narrowing estricto (unknown →
// shapes locales). Sin el bloque, la card no se pinta.

import type { CSSProperties, ReactNode } from "react";
import type { DesignRunResult } from "@/lib/designers";
import { useT } from "@/lib/i18n";

// ── Tipos locales ─────────────────────────────────────────────────────────────

interface LevelStats {
  name: string;
  engine: string;
  evaluated: number;
  withData: number;
  noData: number;
  cacheHits: number;
  recovered: number;
  measuredCostS: number | null;
  costPriorS: number | null;
  batches: string[];
}

interface LadderRow {
  name: string;
  costo: string;
  simulation: boolean;
  engine: string | null;
}

interface CalibrationInfo {
  level: string;
  cheapLevel: string;
  nPairs: number;
  nPairsRun: number;
  lineage: number;
  perQoi: { qoi: string; stage: string; sigma: number | null }[];
}

interface Verification {
  theta: number[];
  level: string;
  passed: boolean;
  alreadyAtLevel: boolean;
  runId: string | null;
  reasons: string[];
}

interface NoDataRow {
  level: string;
  theta: number[];
  code: string;
  message: string;
}

interface SelectionRow {
  theta: number[];
  info: number | null;
  estCost: number | null;
  costBasis: string;
  score: number | null;
  chosen: boolean;
  why: string;
  whyCode: string | null;
}

interface ResidualQoi {
  qoi: string;
  ready: boolean;
  loo: number | null;
  naive: number | null;
  reduction: number | null;
  rho: number | null;
  rhoSd: number | null;
  verdict: string | null;
  reason: string | null;
}

/** Fase 31: escalera residual (``fidelity_schedule_report`` con ``mode: residual``). */
interface ResidualInfo {
  ready: boolean;
  reason: string | null;
  pairs: number;
  rounds: number;
  evals: number;
  perQoi: ResidualQoi[];
  envelope: { policy: string; outside: number; excluded: number } | null;
}

/** Fase 39.2: refinamiento adjunto de los candidatos verificados (``fidelity_schedule_report.adjoint_refine``). */
interface AdjointStepRow { k: number; q: number | null; accepted: boolean; gradient: number[]; radius: number | null;
  frozen: boolean; violates: boolean; runId: string | null }
interface AdjointCandidate { q0: number | null; qBest: number | null; improved: boolean; infeasible: boolean; stop: string | null;
  steps: AdjointStepRow[] }
interface AdjointInfo { qoi: string; sense: string; constraints: string[]; candidates: AdjointCandidate[] }

export interface SimulationReport {
  adjoint: AdjointInfo | null;
  residual: ResidualInfo | null;
  ladder: LadderRow[];
  levels: LevelStats[];
  hoursCap: number | null;
  spentHours: number;
  truncated: boolean;
  calibration: CalibrationInfo[];
  verifications: Verification[];
  noData: NoDataRow[];
  selection: SelectionRow[];
  checkpoint: { round: number; resumes: number } | null;
}

// ── Narrowing ────────────────────────────────────────────────────────────────

function rec(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function nums(v: unknown): number[] {
  return arr(v).map((x) => num(x) ?? NaN);
}

function reasonText(v: unknown): string {
  const r = rec(v);
  if (!r) return String(v ?? "");
  const code = str(r.code) ?? "";
  const msg = str(r.message);
  return msg ? `${code}: ${msg}` : code;
}

function readResidual(v: unknown): ResidualInfo | null {
  const fsr = rec(v);
  if (!fsr || fsr.mode !== "residual") return null;
  const res = rec(fsr.residual) ?? {};
  const env = rec(fsr.envelope);
  return {
    ready: res.ready === true,
    reason: str(res.reason),
    pairs: num(fsr.pairs) ?? 0,
    rounds: arr(fsr.rounds).length,
    evals: num(fsr.expensive_evals) ?? 0,
    perQoi: Object.entries(rec(res.per_qoi) ?? {}).map(([qoi, q]) => {
      const r = rec(q) ?? {};
      return { qoi, ready: r.ready === true, loo: num(r.loo_rmse), naive: num(r.loo_rmse_naive),
               reduction: num(r.error_reduction), rho: num(r.rho), rhoSd: num(r.rho_sd),
               verdict: str(r.verdict), reason: str(r.reason) };
    }),
    envelope: env ? { policy: str(env.policy) ?? "—", outside: num(env.outside) ?? 0, excluded: num(env.excluded) ?? 0 } : null,
  };
}

/** Lee `result.simulation` (fase 30). ``null`` si la corrida no tiene niveles de simulación. */
export function readSimulation(result: DesignRunResult): SimulationReport | null {
  const raw = rec((result as unknown as Record<string, unknown>).simulation);
  if (!raw) return null;
  const ladder: LadderRow[] = arr(raw.ladder).flatMap((x) => {
    const r = rec(x);
    return r ? [{ name: str(r.nombre) ?? "—", costo: str(r.costo) ?? "—", simulation: r.simulation === true,
                  engine: str(r.engine) }] : [];
  });
  const levelsRec = rec(raw.levels) ?? {};
  const levels: LevelStats[] = Object.entries(levelsRec).flatMap(([name, v]) => {
    const r = rec(v);
    if (!r) return [];
    return [{
      name, engine: str(r.engine) ?? "—", evaluated: num(r.evaluated) ?? 0, withData: num(r.with_data) ?? 0,
      noData: num(r.no_data) ?? 0, cacheHits: num(r.cache_hits) ?? 0, recovered: num(r.recovered) ?? 0,
      measuredCostS: num(r.measured_cost_s),
      costPriorS: num(r.cost_prior_s), batches: arr(r.batches).flatMap((b) => (str(b) ? [str(b) as string] : [])),
    }];
  });
  const budget = rec(raw.solver_budget) ?? {};
  const calibration: CalibrationInfo[] = Object.values(rec(raw.calibration) ?? {}).flatMap((v) => {
    const r = rec(v);
    if (!r) return [];
    const per = rec(r.per_qoi) ?? {};
    return [{
      level: str(r.level) ?? "—", cheapLevel: str(r.cheap_level) ?? "—", nPairs: num(r.n_pairs) ?? 0,
      nPairsRun: num(r.n_pairs_run) ?? 0, lineage: arr(r.lineage).length,
      perQoi: Object.entries(per).map(([qoi, q]) => {
        const qr = rec(q) ?? {};
        return { qoi, stage: str(qr.stage) ?? "identity", sigma: num(qr.sigma_cal) };
      }),
    }];
  });
  const verifications: Verification[] = arr(raw.verifications).flatMap((x) => {
    const r = rec(x);
    return r ? [{ theta: nums(r.theta), level: str(r.level) ?? "—", passed: r.passed === true,
                  alreadyAtLevel: r.already_at_level === true, runId: str(r.run_id),
                  reasons: arr(r.reasons).map(reasonText) }] : [];
  });
  const noData: NoDataRow[] = arr(raw.no_data).flatMap((x) => {
    const r = rec(x);
    const why = rec(r?.reason) ?? {};
    return r ? [{ level: str(r.level) ?? "—", theta: nums(r.theta), code: str(why.code) ?? "—",
                  message: str(why.message) ?? "" }] : [];
  });
  const selection: SelectionRow[] = arr(raw.selection).flatMap((x) => {
    const r = rec(x);
    return r ? [{ theta: nums(r.theta), info: num(r.info_nats), estCost: num(r.est_cost_s),
                  costBasis: str(r.cost_basis) ?? "", score: num(r.score), chosen: r.chosen === true,
                  why: str(r.why) ?? "", whyCode: str(r.why_code) }] : [];
  });
  const cp = rec(raw.checkpoint);
  const adj = rec(rec((result as unknown as Record<string, unknown>).fidelity_schedule_report)?.adjoint_refine);
  const adjoint: AdjointInfo | null = adj ? {
    qoi: str(adj.qoi) ?? "—", sense: str(adj.sense) ?? "min", constraints: arr(adj.constraints).flatMap((c) => str(c) ?? []),
    candidates: arr(adj.candidates).flatMap((c) => {
      const r = rec(c);
      return r ? [{ q0: num(r.q0), qBest: num(r.q_best), improved: r.improved === true, infeasible: r.feasible === false, stop: str(r.stop),
        steps: arr(r.steps).flatMap((s) => {
          const x = rec(s);
          return x ? [{ k: num(x.k) ?? 0, q: num(x.q), accepted: x.accepted === true, gradient: nums(x.gradient),
            radius: num(x.radius), frozen: x.frozen_limiter === true || x.frozen_turbulence === true,
            violates: x.feasible === false, runId: str(x.from_run) }] : [];
        }) }] : [];
    }),
  } : null;
  return {
    adjoint,
    residual: readResidual((result as unknown as Record<string, unknown>).fidelity_schedule_report),
    ladder, levels, hoursCap: num(budget.hours), spentHours: num(budget.spent_hours) ?? 0,
    truncated: budget.truncated === true, calibration, verifications, noData, selection,
    checkpoint: cp ? { round: num(cp.round) ?? 0, resumes: num(cp.resumes) ?? 0 } : null,
  };
}

// ── Primitivas ───────────────────────────────────────────────────────────────

const mono: CSSProperties = { fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-primary)" };
const th: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.1em",
  color: "var(--ink-dim)", textAlign: "left", padding: "6px 12px 6px 0",
  borderBottom: "1px solid rgba(255,255,255,0.06)", whiteSpace: "nowrap",
};
const td: CSSProperties = {
  fontSize: "13px", color: "var(--ink-muted)", padding: "6px 12px 6px 0",
  borderBottom: "1px solid rgba(255,255,255,0.04)", whiteSpace: "nowrap",
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span style={{ fontSize: "13px", fontWeight: 600, color: "var(--ink-primary)" }}>{title}</span>
      {children}
    </div>
  );
}

function Dim({ children }: { children: ReactNode }) {
  return <p style={{ fontSize: "13px", color: "var(--ink-dim)", lineHeight: 1.5 }}>{children}</p>;
}

function Pill({ ok, children }: { ok: boolean; children: ReactNode }) {
  const c = ok ? "34,197,94" : "245,158,11";
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5"
      style={{ ...mono, color: ok ? "var(--success)" : "var(--warning)", background: `rgba(${c},0.12)`,
               border: `1px solid rgba(${c},0.35)` }}
    >
      {children}
    </span>
  );
}

const fmt = (x: number | null, d = 3) => {
  if (x == null) return "—";
  const a = Math.abs(x);
  return a !== 0 && (a >= 1e4 || a < 1e-3) ? x.toExponential(d - 1) : Number(x.toPrecision(d)).toString();
};
const fmtTheta = (t: number[]) => `[${t.map((v) => fmt(v, 4)).join(", ")}]`;
const fmtS = (s: number | null) => (s == null ? "—" : s >= 3600 ? `${fmt(s / 3600)} h` : s >= 60 ? `${fmt(s / 60)} min` : `${fmt(s)} s`);

// ── Card ─────────────────────────────────────────────────────────────────────

export function SimulationLevelsCard({ report }: { report: SimulationReport }) {
  const t = useT();
  const stats = new Map(report.levels.map((l) => [l.name, l]));
  const basisLabel = (b: string) => {
    const key = `designWorkflows.sim.costBasis.${b}`;
    const label = t(key);
    return label === key ? b : label;
  };
  const whyLabel = (s: SelectionRow) => {
    if (!s.whyCode) return s.why;
    const key = `designWorkflows.sim.why.${s.whyCode}`;
    const label = t(key);
    return label === key ? s.why : label;
  };
  const stageLabel = (s: string) => {
    const key = `designWorkflows.sim.stages.${s}`;
    const label = t(key);
    return label === key ? s : label;
  };
  return (
    <div
      className="rounded-lg p-4 flex flex-col gap-4"
      style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
      data-testid="simulation-levels-card"
    >
      <span style={{ ...mono, fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.15em", color: "var(--ink-dim)" }}>
        {t("designWorkflows.sim.eyebrow")}
      </span>
      <Dim>{t("designWorkflows.sim.intro")}</Dim>

      <Section title={t("designWorkflows.sim.levelsTitle")}>
        <div className="overflow-x-auto">
          <table style={{ borderCollapse: "collapse", width: "100%" }}>
            <thead>
              <tr>
                {(["colLevel", "colCost", "colEngine", "colEvaluated", "colWithData", "colNoData", "colCache", "colMeasured"] as const)
                  .map((k) => <th key={k} style={th}>{t(`designWorkflows.sim.${k}`)}</th>)}
              </tr>
            </thead>
            <tbody>
              {report.ladder.map((l) => {
                const s = stats.get(l.name);
                return (
                  <tr key={l.name}>
                    <td style={{ ...td, ...mono }}>{l.name}</td>
                    <td style={td}>{l.costo === "caro" ? t("designWorkflows.sim.expensive") : t("designWorkflows.sim.cheap")}</td>
                    <td style={td}>{l.engine ?? t("designWorkflows.sim.analytic")}</td>
                    <td style={td}>{s ? s.evaluated : "—"}</td>
                    <td style={td}>{s ? s.withData : "—"}</td>
                    <td style={td}>{s ? s.noData : "—"}</td>
                    <td style={td} title={s && s.recovered > 0 ? t("designWorkflows.sim.recoveredHint") : undefined}>
                      {s ? s.cacheHits : "—"}
                      {s && s.recovered > 0 ? ` · ${s.recovered} ${t("designWorkflows.sim.recoveredShort")}` : ""}
                    </td>
                    <td style={td}>
                      {!s ? "—" : s.measuredCostS != null ? fmtS(s.measuredCostS)
                        : s.costPriorS != null ? t("designWorkflows.sim.prior", { s: fmtS(s.costPriorS) })
                        : t("designWorkflows.sim.notMeasured")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title={t("designWorkflows.sim.budgetTitle")}>
        <p style={{ fontSize: "13px", color: "var(--ink-muted)" }}>
          {report.hoursCap != null
            ? t("designWorkflows.sim.budgetOf", { spent: fmt(report.spentHours), cap: fmt(report.hoursCap) })
            : `${t("designWorkflows.sim.budgetSpent", { spent: fmt(report.spentHours) })} · ${t("designWorkflows.sim.budgetNoCap")}`}
        </p>
        {report.truncated ? <Pill ok={false}>{t("designWorkflows.sim.budgetTruncated")}</Pill> : null}
        {report.checkpoint ? (
          <Dim>{t("designWorkflows.sim.checkpoint", { round: report.checkpoint.round, n: report.checkpoint.resumes })}</Dim>
        ) : null}
      </Section>

      <Section title={t("designWorkflows.sim.pairsTitle")}>
        {report.calibration.every((c) => c.nPairs === 0) ? (
          <Dim>{t("designWorkflows.sim.pairsNone")}</Dim>
        ) : (
          report.calibration.map((c) => (
            <div key={c.level} className="flex flex-col gap-1">
              <p style={{ fontSize: "13px", color: "var(--ink-muted)" }}>
                {t("designWorkflows.sim.pairsSummary", { total: c.nPairs, run: c.nPairsRun, cheap: c.cheapLevel, level: c.level })}
                {c.lineage > 0 ? ` · ${t("designWorkflows.sim.pairsLineage", { n: c.lineage })}` : ""}
              </p>
              <div className="flex flex-wrap gap-x-5 gap-y-1">
                {c.perQoi.map((q) => (
                  <span key={q.qoi} style={mono}>
                    {t("designWorkflows.sim.pairsStage", { qoi: q.qoi, stage: stageLabel(q.stage), sigma: fmt(q.sigma) })}
                  </span>
                ))}
              </div>
            </div>
          ))
        )}
      </Section>

      {report.residual ? (
        <Section title={t("designWorkflows.sim.residualTitle")}>
          <p style={{ fontSize: "13px", color: "var(--ink-muted)" }}>
            {t("designWorkflows.sim.residualSummary", {
              pairs: report.residual.pairs, rounds: report.residual.rounds, evals: report.residual.evals,
            })}
          </p>
          {!report.residual.ready ? (
            <Dim>{t("designWorkflows.sim.residualNotReady", { reason: report.residual.reason ?? "—" })}</Dim>
          ) : (
            report.residual.perQoi.map((q) =>
              !q.ready ? (
                <Dim key={q.qoi}>{q.qoi}: {q.reason ?? "—"}</Dim>
              ) : (
                <div key={q.qoi} className="flex flex-col">
                  <span style={{ ...mono, color: q.reduction != null && q.reduction > 0 ? "var(--ink-primary)" : "var(--warning)" }}>
                    {q.reduction != null && q.reduction > 0
                      ? t("designWorkflows.sim.residualQoi", {
                          qoi: q.qoi, loo: fmt(q.loo), naive: fmt(q.naive),
                          pct: `${Math.round(q.reduction * 100)} %`, rho: fmt(q.rho), rhoSd: fmt(q.rhoSd, 2),
                        })
                      : t("designWorkflows.sim.residualWorse", { qoi: q.qoi, loo: fmt(q.loo), naive: fmt(q.naive) })}
                  </span>
                  {q.verdict ? (
                    <span style={{ fontSize: "12px", color: "var(--ink-dim)" }}>
                      {t("designWorkflows.sim.residualVerdict", { verdict: q.verdict })}
                    </span>
                  ) : null}
                </div>
              ),
            )
          )}
          {report.residual.envelope && report.residual.envelope.outside > 0 ? (
            <Pill ok={false}>
              {t("designWorkflows.sim.envelopeOutside", {
                n: report.residual.envelope.outside, policy: report.residual.envelope.policy,
                excluded: report.residual.envelope.excluded,
              })}
            </Pill>
          ) : null}
        </Section>
      ) : null}

      {report.adjoint && report.adjoint.candidates.length > 0 ? (
        <Section title={t("designWorkflows.sim.adjointTitle")}>
          <Dim>{t("designWorkflows.sim.adjointIntro")}</Dim>
          {report.adjoint.constraints.length ? (
            <Dim>{t("designWorkflows.sim.adjointConstraints", { names: report.adjoint.constraints.join(", ") })}</Dim>
          ) : null}
          {report.adjoint.candidates.map((c, i) => (
            <div key={i} className="flex flex-col gap-1" data-testid="sim-adjoint-refine">
              <Pill ok={c.improved}>
                {t("designWorkflows.sim.adjointCandidate", { qoi: report.adjoint!.qoi, sense: report.adjoint!.sense,
                  q0: fmt(c.q0), qbest: fmt(c.qBest), steps: c.steps.length })}
              </Pill>
              {c.steps.map((s) => (
                <span key={s.k} style={{ ...mono, color: "var(--ink-muted)" }} title={s.runId ?? undefined}>
                  {t("designWorkflows.sim.adjointStep", { k: s.k + 1, qoi: report.adjoint!.qoi, q: fmt(s.q),
                    grad: fmtTheta(s.gradient), radius: fmt(s.radius) })}
                  {" · "}{s.accepted ? t("designWorkflows.sim.adjointAccepted") : t("designWorkflows.sim.adjointRejected")}
                  {s.violates ? ` · ${t("designWorkflows.sim.adjointViolates")}` : ""}
                  {s.frozen ? ` · ${t("designWorkflows.sim.adjointFrozen")}` : ""}
                </span>
              ))}
              {c.infeasible ? <Dim>{t("designWorkflows.sim.adjointInfeasible")}</Dim> : null}
              {c.stop ? <Dim>{t("designWorkflows.sim.adjointStop", { reason: c.stop })}</Dim> : null}
            </div>
          ))}
        </Section>
      ) : null}

      <Section title={t("designWorkflows.sim.verifiedTitle")}>
        {report.verifications.length === 0 ? (
          <Dim>{t("designWorkflows.sim.verifiedNone")}</Dim>
        ) : (
          <div className="flex flex-col gap-1">
            {report.verifications.map((v, i) => (
              <div key={`${v.runId ?? "v"}-${i}`} className="flex items-center gap-2 flex-wrap">
                <Pill ok={v.passed}>{v.passed ? t("designWorkflows.sim.verifiedPass") : t("designWorkflows.sim.verifiedFail")}</Pill>
                <span style={mono}>{v.level} · θ {fmtTheta(v.theta)}</span>
                {v.runId ? <span style={{ ...mono, color: "var(--ink-dim)" }}>{t("designWorkflows.sim.openRun", { id: v.runId })}</span> : null}
                {v.alreadyAtLevel ? (
                  <span style={{ fontSize: "13px", color: "var(--ink-muted)" }}>
                    {t("designWorkflows.sim.alreadyAtLevel", { level: v.level })}
                  </span>
                ) : null}
                {v.reasons.length > 0 ? (
                  <span style={{ fontSize: "13px", color: "var(--ink-muted)" }}>
                    {t("designWorkflows.sim.verifiedReasons")}: {v.reasons.join("; ")}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title={t("designWorkflows.sim.noDataTitle")}>
        {report.noData.length === 0 ? (
          <Dim>{t("designWorkflows.sim.noDataNone")}</Dim>
        ) : (
          <div className="flex flex-col gap-1">
            {report.noData.map((n, i) => (
              <span key={i} style={{ fontSize: "13px", color: "var(--ink-muted)" }}>
                <span style={mono}>{n.level} · θ {fmtTheta(n.theta)}</span> — {n.code}{n.message ? `: ${n.message}` : ""}
              </span>
            ))}
          </div>
        )}
      </Section>

      {report.selection.length > 0 ? (
        <Section title={t("designWorkflows.sim.selectionTitle")}>
          <Dim>{t("designWorkflows.sim.selectionHint")}</Dim>
          <div className="overflow-x-auto">
            <table style={{ borderCollapse: "collapse", width: "100%" }}>
              <thead>
                <tr>
                  {(["colTheta", "colInfo", "colEstCost", "colScore", "colChosen", "colWhy"] as const)
                    .map((k) => <th key={k} style={th}>{t(`designWorkflows.sim.${k}`)}</th>)}
                </tr>
              </thead>
              <tbody>
                {report.selection.map((s, i) => (
                  <tr key={i}>
                    <td style={{ ...td, ...mono }}>{fmtTheta(s.theta)}</td>
                    <td style={td}>{fmt(s.info)}</td>
                    <td style={td} title={basisLabel(s.costBasis)}>{fmtS(s.estCost)} · {basisLabel(s.costBasis)}</td>
                    <td style={td}>{fmt(s.score)}</td>
                    <td style={td}>{s.chosen ? t("designWorkflows.sim.yes") : t("designWorkflows.sim.no")}</td>
                    <td style={td}>{whyLabel(s)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      ) : null}
    </div>
  );
}
