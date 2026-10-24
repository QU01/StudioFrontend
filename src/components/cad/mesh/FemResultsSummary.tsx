"use client";

// FemResultsSummary — lo que un ingeniero mira primero tras resolver: máximos (desplazamiento,
// Von Mises con y sin promediar, factor de seguridad), resultados por cuerpo, reacciones en cada
// apoyo frente a las cargas (equilibrio), el error estimado en energía y avisos. En modal: tabla
// de frecuencias con la masa efectiva por dirección. En térmico: temperaturas extremas, flujo
// máximo, calor por condición y por cuerpo y el balance de calor (debe sumar ~0). Con apoyos locales
// o cilíndricos añade las reacciones en su base (y el eje ajustado de la cara); con estabilización
// automática, su resultado (pines, reacción residual, alivio de inercia y aviso si no equilibra).
// Descargas: VTU
// (ParaView) e informe JSON.

import { Download } from "lucide-react";
import { downloadFem, fluxFmt, mm, mpa, sig, staticBodies, tempC, thermalBodies, watts, type FemReaction, type FemReactionFrame, type FemReport,
  type FemStabilization, type FemThermalBoundary } from "@/lib/fem";
import { METRICS, evaluateCriteria, verdictOf, type CriterionResult, type FemCriterion } from "@/lib/femCriteria";
import { Badge, Notice, labelStyle, monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { BucklingResults, CampbellResults, EigenSolverLine, PrestressBlock } from "./FemEigenResults";

const cell = { ...monoStyle, fontSize: "11.5px", padding: "3px 8px", textAlign: "right" as const };
const head = { ...cell, color: "var(--ink-dim)", fontWeight: 500 };
const kpiStyle = { background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.06)" };

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "ok" | "warn" | "err" }) {
  const color = tone === "err" ? "#EF4444" : tone === "warn" ? "#F59E0B" : "var(--ink-primary)";
  return (
    <div className="flex min-w-[140px] flex-1 flex-col gap-1 rounded-lg px-3 py-2" style={kpiStyle}>
      <span style={{ ...labelStyle, fontSize: "10.5px", color: "var(--ink-dim)" }}>{label}</span>
      <span style={{ fontFamily: "var(--quasar-font-display)", fontSize: "18px", fontWeight: 600, color }}>{value}</span>
    </div>
  );
}

const fmtN = (v: number) => (Math.abs(v) < 1e-9 ? "0" : v.toPrecision(4));
const pct = (v: number) => `${(v * 100).toFixed(1)} %`;

const fmtMeasured = (c: CriterionResult): string => {
  if (c.value === null) return "—";
  if (c.value === Infinity) return "∞";
  const unit = METRICS[c.criterion.metric].unit;
  return `${c.criterion.metric === "min_safety_factor" ? c.value.toFixed(2) : c.value.toPrecision(4)}${unit ? ` ${unit}` : ""}`;
};

const VERDICT_TONE = { pass: "ok", fail: "err", incomplete: "warn" } as const;

/** Valor impuesto de una condición térmica, en las unidades de la UI. */
function boundaryValue(b: FemThermalBoundary): string {
  switch (b.type) {
    case "temperature": return tempC(b.temperature);
    case "heat_flux": return fluxFmt(b.flux);
    case "convection": return `h ${b.h === undefined ? "—" : sig(b.h)} W/(m²·K) · T∞ ${tempC(b.t_inf)}`;
    default: return "—";
  }
}

/** Temperaturas de la cara de una condición (mín – máx) si el solver las da. */
function boundaryTemps(b: FemThermalBoundary): string {
  if (b.min_temperature === undefined || b.max_temperature === undefined) return b.temperature !== undefined ? tempC(b.temperature) : "—";
  return `${sig(b.min_temperature, 4)} – ${sig(b.max_temperature, 4)} °C`;
}

const micron = (m: number) => `${sig(m * 1e6)} µm`;

/** Etiqueta de una reacción: el apoyo y su tipo (la entrada de estabilización ya se nombra sola). */
function reactionLabel(x: FemReaction, t: ReturnType<typeof useT>): string {
  return x.type === "stabilization" ? x.group : `${x.group} · ${t(`cad.solve.cond_${x.type}`)}`;
}

/** De dónde sale el eje de un apoyo cilíndrico: dado, ajustado a la cara o de un sistema. */
function axisSourceText(frame: FemReactionFrame, t: ReturnType<typeof useT>): string {
  const src = frame.axis_source;
  if (src === "fitted") return t("cad.solve.axisSource_fitted");
  if (src?.startsWith("system:")) return t("cad.solve.axisSource_system", { id: src.slice("system:".length) });
  return t("cad.solve.axisSource_given");
}

/** Reacciones en la base local de cada apoyo con sistema o cilíndrico (fuerzas por componente y par/momento). */
function LocalReactions({ reactions }: { reactions: FemReaction[] }) {
  const t = useT();
  const local = reactions.filter((x) => x.frame && x.force_local);
  const cyl = local.filter((x) => x.frame?.kind === "cylindrical");
  const cart = local.filter((x) => x.frame?.kind === "cartesian");
  if (!local.length) return null;
  const fitted = cyl.filter((x) => x.frame?.axis_source === "fitted" && x.frame.fit);
  return (
    <div className="flex flex-col gap-2" data-testid="fem-local-reactions">
      <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t("cad.solve.reactionsLocal")}</span>
      {cyl.length ? (
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th style={{ ...head, textAlign: "left" }}>{t("cad.solve.reactions")}</th>
              <th style={head}>{t("cad.solve.frameAxis")}</th>
              <th style={head}>{t("cad.solve.fRadial")}</th>
              <th style={head}>{t("cad.solve.fTangential")}</th>
              <th style={head}>{t("cad.solve.fAxial")}</th>
              <th style={head}>{t("cad.solve.torqueAxis")}</th>
            </tr>
          </thead>
          <tbody>
            {cyl.map((x, i) => (
              <tr key={`${x.group}-${i}`}>
                <td style={{ ...cell, textAlign: "left", color: "var(--ink-primary)" }}>{reactionLabel(x, t)}</td>
                <td style={cell}>{x.frame ? axisSourceText(x.frame, t) : "—"}</td>
                {["radial", "tangential", "axial"].map((k) => <td key={k} style={cell}>{fmtN(x.force_local?.[k] ?? 0)}</td>)}
                <td style={cell}>{fmtN(x.torque_about_axis_Nm ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {cart.length ? (
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th style={{ ...head, textAlign: "left" }}>{t("cad.solve.reactions")}</th>
              <th style={head}>{t("cad.solve.frameSystem")}</th>
              {["F1 (N)", "F2 (N)", "F3 (N)", "M1 (N·m)", "M2 (N·m)", "M3 (N·m)"].map((h) => <th key={h} style={head}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {cart.map((x, i) => (
              <tr key={`${x.group}-${i}`}>
                <td style={{ ...cell, textAlign: "left", color: "var(--ink-primary)" }}>{reactionLabel(x, t)}</td>
                <td style={cell}>{x.frame?.system ?? "—"}</td>
                {["u1", "u2", "u3"].map((k) => <td key={k} style={cell}>{fmtN(x.force_local?.[k] ?? 0)}</td>)}
                {["u1", "u2", "u3"].map((k) => <td key={k} style={cell}>{fmtN(x.moment_local_Nm?.[k] ?? 0)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {fitted.map((x, i) => {
        const fit = x.frame!.fit!;
        const poor = fit.max_deviation_m > 0.01 * fit.radius;
        return (
          <span key={`${x.group}-${i}`} data-testid="fem-fitted-axis" style={{ ...monoStyle, fontSize: "11px", color: poor ? "#F59E0B" : "var(--ink-dim)", lineHeight: 1.5 }}>
            {t("cad.solve.axisFit", { group: x.group, r: mm(fit.radius), rms: micron(fit.rms_m), dev: micron(fit.max_deviation_m), n: fit.nodes })}
          </span>
        );
      })}
    </div>
  );
}

/** Resultado de la estabilización automática: qué se fijó, cuánto reaccionó y si la carga estaba equilibrada. */
export function StabilizationBlock({ stab }: { stab: FemStabilization }) {
  const t = useT();
  if (!stab.applied) {
    return (
      <div className="flex flex-col gap-1.5 rounded-lg p-3" data-testid="fem-stabilization-result" data-applied="no" style={kpiStyle}>
        <div className="flex flex-wrap items-center gap-2">
          <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t("cad.solve.stabTitle")}</span>
          <Badge tone="dim">{t("cad.solve.stabNotNeededBadge")}</Badge>
        </div>
        <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 }}>{t("cad.solve.stabNotNeeded")}</span>
      </div>
    );
  }
  const balanced = stab.balanced !== false;
  const tol = stab.tolerance ?? 1e-3;
  const rel = stab.force_relative ?? 0;
  const force = Math.hypot(...(stab.reaction_force_N ?? [0]));
  const moment = Math.hypot(...(stab.reaction_moment_Nm ?? [0]));
  const nodes = new Set(stab.components.flatMap((c) => c.constraints.map((k) => k.node_index))).size;
  const relief = (stab.inertia_relief?.components ?? []).filter((c) => c.applied);
  const dim = { ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 };
  return (
    <div className="flex flex-col gap-1.5 rounded-lg p-3" data-testid="fem-stabilization-result" data-applied="yes" data-balanced={balanced ? "yes" : "no"} style={kpiStyle}>
      <div className="flex flex-wrap items-center gap-2">
        <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t("cad.solve.stabTitle")}</span>
        <Badge tone="ok">{t("cad.solve.stabApplied")}</Badge>
        <Badge tone={balanced ? "ok" : "warn"}>{t(balanced ? "cad.solve.stabBalanced" : "cad.solve.stabUnbalanced")}</Badge>
      </div>
      <span style={dim}>{t("cad.solve.stabSummary", { dofs: stab.constrained_dofs, nodes })}</span>
      <span style={dim}>
        {t("cad.solve.stabResidual", { f: sig(force), m: sig(moment), rel: sig(rel * 100, 2), tol: sig(tol * 100, 2) })}
      </span>
      {relief.length ? (
        <span style={dim} data-testid="fem-inertia-relief">
          {t("cad.solve.stabRelief", {
            f: sig(relief.reduce((a, c) => a + c.net_force_N, 0)), m: sig(relief.reduce((a, c) => a + c.net_moment_Nm, 0)),
            rel: sig(Math.max(...relief.map((c) => c.force_relative)) * 100, 2) })}
        </span>
      ) : null}
      {!balanced ? <Notice tone="warn">{t("cad.solve.stabUnbalancedWarn", { f: sig(force), m: sig(moment), rel: sig(rel * 100, 2), tol: sig(tol * 100, 2) })}</Notice> : null}
    </div>
  );
}

/** Veredicto CUMPLE / NO CUMPLE por criterio con el valor medido y el límite del usuario. */
export function FemVerdict({ report, criteria }: { report: FemReport; criteria: FemCriterion[] }) {
  const t = useT();
  const results = evaluateCriteria(criteria, report);
  const verdict = verdictOf(results);
  if (verdict === "none") return null;
  const passed = results.filter((r) => r.status === "pass").length;
  return (
    <div className="flex flex-col gap-2 rounded-lg p-3" data-testid="fem-verdict" data-verdict={verdict} style={kpiStyle}>
      <div className="flex flex-wrap items-center gap-2">
        <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t("cad.solve.verdict")}</span>
        <Badge tone={VERDICT_TONE[verdict]}>{t(`cad.solve.verdict_${verdict}`)}</Badge>
        <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{t("cad.solve.verdictSummary", { pass: passed, total: results.length })}</span>
      </div>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th style={{ ...head, textAlign: "left" }}>{t("cad.solve.verdictCriterion")}</th>
            <th style={head}>{t("cad.solve.verdictLimit")}</th>
            <th style={head}>{t("cad.solve.verdictMeasured")}</th>
            <th style={head}>{t("cad.solve.verdict")}</th>
          </tr>
        </thead>
        <tbody>
          {results.map((r) => {
            const spec = METRICS[r.criterion.metric];
            return (
              <tr key={r.criterion.id} data-status={r.status}>
                <td style={{ ...cell, textAlign: "left", color: "var(--ink-primary)" }}>{t(`cad.solve.metric_${r.criterion.metric}`)}</td>
                <td style={cell}>{`${r.criterion.op === ">=" ? "≥" : "≤"} ${r.criterion.limit}${spec.unit ? ` ${spec.unit}` : ""}`}</td>
                <td style={cell} title={r.status === "na" ? t("cad.solve.verdictNotEvaluable") : r.partial ? t("cad.solve.verdictPartial") : undefined}>
                  {fmtMeasured(r)}{r.partial ? " *" : ""}
                </td>
                <td style={cell}>
                  {r.status === "na" ? <Badge tone="dim">{t("cad.solve.verdict_na")}</Badge>
                    : <Badge tone={r.status === "pass" ? "ok" : "err"}>{t(`cad.solve.verdict_${r.status}`)}</Badge>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {results.some((r) => r.partial) ? <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{`* ${t("cad.solve.verdictPartial")}`}</span> : null}
    </div>
  );
}

export function FemResultsSummary({ runId, report, criteria = [] }: { runId: string; report: FemReport; criteria?: FemCriterion[] }) {
  const t = useT();
  const r = report.results;
  const sf = r.min_safety_factor;
  const err = r.energy_error_percent;
  const bal = r.heat_balance;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t(`cad.solve.type_${report.kind}`)}</span>
        <Badge tone="dim">{`${report.mesh.element_type} · ${report.mesh.elements} el · ${report.mesh.nodes} n`}</Badge>
        <Badge tone="dim">{`${report.solver.method} · ${report.solver.dof_free} GDL`}</Badge>
        <span className="flex-1" />
        {(["html", "csv", "vtu", "report", "bundle"] as const).map((f) => (
          <button key={f} type="button" onClick={() => void downloadFem(runId, f)}
            className="inline-flex h-7 items-center gap-1 rounded-md px-2"
            style={{ ...monoStyle, fontSize: "11px", background: "transparent", border: "1px solid var(--surface-3)", cursor: "pointer" }}>
            <Download size={12} aria-hidden="true" />
            {t(`cad.solve.download_${f}`)}
          </button>
        ))}
      </div>

      {report.warnings.map((w) => <Notice key={w} tone="warn">{w}</Notice>)}

      <FemVerdict report={report} criteria={report.kind === "thermal" ? [] : criteria} />

      {report.kind === "thermal" ? (
        <>
          <div className="flex flex-wrap gap-2" data-testid="fem-thermal-kpis">
            <Kpi label={t("cad.solve.maxTemp")} value={tempC(r.max_temperature?.value)} />
            <Kpi label={t("cad.solve.minTemp")} value={tempC(r.min_temperature?.value)} />
            <Kpi label={t("cad.solve.maxFlux")} value={fluxFmt(r.max_heat_flux?.value)} />
            <Kpi label={t("cad.solve.heatBalance")}
              value={bal ? bal.relative_error.toExponential(1) : "—"}
              tone={bal ? (bal.balanced ? "ok" : "err") : undefined} />
          </div>
          {bal ? (
            <span data-testid="fem-heat-balance" data-balanced={bal.balanced ? "yes" : "no"}
              style={{ ...monoStyle, fontSize: "11px", color: bal.balanced ? "var(--ink-dim)" : "#EF4444", lineHeight: 1.5 }}>
              {t(bal.balanced ? "cad.solve.heatBalanceOk" : "cad.solve.heatBalanceBad", {
                e: bal.relative_error.toExponential(1), in: watts(bal.heat_in_W), out: watts(bal.heat_out_W) })}
            </span>
          ) : null}

          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th style={{ ...head, textAlign: "left" }}>{t("cad.solve.thermalCondition")}</th>
                <th style={head}>{t("cad.solve.boundaryValue")}</th>
                <th style={head}>{t("cad.solve.boundaryTemps")}</th>
                <th style={head}>{t("cad.solve.boundaryArea")}</th>
                <th style={head}>{t("cad.solve.boundaryHeat")}</th>
              </tr>
            </thead>
            <tbody>
              {(r.boundaries ?? []).map((b, i) => (
                <tr key={`${b.group}-${i}`}>
                  <td style={{ ...cell, textAlign: "left", color: "var(--ink-primary)" }}>{`${b.group} · ${t(`cad.solve.tcond_${b.type}`)}`}</td>
                  <td style={cell}>{boundaryValue(b)}</td>
                  <td style={cell}>{boundaryTemps(b)}</td>
                  <td style={cell}>{b.area === undefined ? "—" : `${sig(b.area * 1e6, 4)} mm²`}</td>
                  <td style={cell}>{watts(b.heat_in)}</td>
                </tr>
              ))}
              {(bal?.sources ?? []).filter((s) => typeof s.power === "number").length ? (
                <tr>
                  <td style={{ ...cell, textAlign: "left", color: "var(--ink-dim)" }}>{t("cad.solve.heatSources")}</td>
                  <td style={cell} colSpan={3} />
                  <td style={{ ...cell, color: "var(--ink-dim)" }}>{watts((bal?.sources ?? []).reduce((a, s) => a + (typeof s.power === "number" ? s.power : 0), 0))}</td>
                </tr>
              ) : null}
            </tbody>
          </table>

          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th style={{ ...head, textAlign: "left" }}>{t("cad.solve.body")}</th>
                <th style={head}>{t("cad.solve.material")}</th>
                <th style={head}>k</th>
                <th style={head}>{t("cad.solve.boundaryTemps")}</th>
                <th style={head}>{t("cad.solve.sourceShort")}</th>
                <th style={head}>{t("cad.solve.maxFlux")}</th>
              </tr>
            </thead>
            <tbody>
              {thermalBodies(r).map((b) => (
                <tr key={b.name}>
                  <td style={{ ...cell, textAlign: "left", color: "var(--ink-primary)" }}>{b.name}</td>
                  <td style={cell}>{b.material}</td>
                  <td style={cell}>{b.k === null || b.k === undefined ? "—" : `${sig(b.k)} W/(m·K)`}</td>
                  <td style={cell}>{`${sig(b.min_temperature, 4)} – ${sig(b.max_temperature, 4)} °C`}</td>
                  <td style={cell}>{b.power_density === null || b.power_density === undefined ? "—" : `${sig(b.power_density / 1e3)} kW/m³`}</td>
                  <td style={cell}>{fluxFmt(b.max_heat_flux)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 }}>{t("cad.solve.thermalResultNote")}</span>
        </>
      ) : report.kind === "static" ? (
        <>
          <div className="flex flex-wrap gap-2">
            <Kpi label={t("cad.solve.maxDisp")} value={mm(r.max_displacement?.value)} />
            <Kpi label={t("cad.solve.maxVm")} value={mpa(r.max_von_mises?.value)} />
            <Kpi label={`${t("cad.solve.minSf")}${r.safety_coverage?.complete === false ? ` (${t("cad.solve.partial")})` : ""}`} value={r.safety_unbounded ? "∞" : sf === null || sf === undefined ? t("cad.solve.notEvaluable") : sf.toFixed(2)}
              tone={sf === null || sf === undefined ? undefined : sf < 1 ? "err" : sf < 1.5 ? "warn" : "ok"} />
            <Kpi label={t("cad.solve.energyError")} value={err === undefined ? "—" : `${err.toFixed(1)} %`}
              tone={err === undefined ? undefined : err > 10 ? "warn" : "ok"} />
          </div>
          <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 }}>
            {t("cad.solve.vmNote", { avg: mpa(r.max_von_mises?.averaged), raw: mpa(r.max_von_mises?.value) })}
          </span>
          {r.thermal ? (
            <div className="flex flex-col gap-1.5" data-testid="fem-static-thermal">
              <div className="flex flex-wrap gap-2">
                <Kpi label={t("cad.solve.maxTemp")} value={tempC(r.thermal.max_temperature)} />
                <Kpi label={t("cad.solve.minTemp")} value={tempC(r.thermal.min_temperature)} />
                <Kpi label={t("cad.solve.maxDeltaT")} value={r.thermal.max_delta_t === undefined ? "—" : `${sig(r.thermal.max_delta_t, 4)} K`} />
              </div>
              <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 }}>
                {t(r.thermal.source === "run" ? "cad.solve.thermalFieldRun" : "cad.solve.thermalFieldUniform",
                  { run: r.thermal.run_id ?? "—", ref: tempC(r.thermal.reference_temperature) })}
              </span>
            </div>
          ) : null}

          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th style={{ ...head, textAlign: "left" }}>{t("cad.solve.body")}</th>
                <th style={head}>{t("cad.solve.material")}</th>
                <th style={head}>{t("cad.solve.mass")}</th>
                <th style={head}>{t("cad.solve.maxVm")}</th>
                <th style={head}>{t("cad.solve.minSf")}</th>
              </tr>
            </thead>
            <tbody>
              {staticBodies(r).map((b) => (
                <tr key={b.name}>
                  <td style={{ ...cell, textAlign: "left", color: "var(--ink-primary)" }}>{b.name}</td>
                  <td style={cell}>{b.material}</td>
                  <td style={cell}>{`${b.mass.toPrecision(4)} kg`}</td>
                  <td style={cell}>{mpa(b.max_von_mises)}</td>
                  <td style={cell}>{b.safety_unbounded ? "∞" : b.min_safety_factor === null ? t("cad.solve.notEvaluable") : b.min_safety_factor.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th style={{ ...head, textAlign: "left" }}>{t("cad.solve.reactions")}</th>
                <th style={head}>Fx (N)</th>
                <th style={head}>Fy (N)</th>
                <th style={head}>Fz (N)</th>
              </tr>
            </thead>
            <tbody>
              {(r.reactions ?? []).map((x, i) => (
                <tr key={`${x.group}-${i}`}>
                  <td style={{ ...cell, textAlign: "left", color: "var(--ink-primary)" }}>{reactionLabel(x, t)}</td>
                  {x.force.map((v, i) => <td key={i} style={cell}>{fmtN(v)}</td>)}
                </tr>
              ))}
              {r.total_applied ? (
                <tr>
                  <td style={{ ...cell, textAlign: "left", color: "var(--ink-dim)" }}>{t("cad.solve.applied")}</td>
                  {r.total_applied.map((v, i) => <td key={i} style={{ ...cell, color: "var(--ink-dim)" }}>{fmtN(v)}</td>)}
                </tr>
              ) : null}
            </tbody>
          </table>
          <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
            {t("cad.solve.equilibrium", { e: (r.equilibrium_error ?? 0).toExponential(1) })}
            {r.equilibrium ? ` ${t("cad.solve.momentEquilibrium", { e: r.equilibrium.moment_relative_error.toExponential(1) })}` : ""}
          </span>
          <LocalReactions reactions={r.reactions ?? []} />
          {r.stabilization ? <StabilizationBlock stab={r.stabilization} /> : null}
        </>
      ) : report.kind === "buckling" ? (
        <>
          <EigenSolverLine report={report} />
          <BucklingResults report={report} />
          {r.stabilization ? <StabilizationBlock stab={r.stabilization} /> : null}
        </>
      ) : (
        <>
          {report.kind === "campbell" ? <CampbellResults report={report} /> : null}
          <PrestressBlock report={report} />
          <EigenSolverLine report={report} />
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th style={{ ...head, textAlign: "left" }}>{t("cad.solve.mode")}</th>
                <th style={head}>{t("cad.solve.freq")}</th>
                <th style={head}>{t("cad.solve.massX")}</th>
                <th style={head}>{t("cad.solve.massY")}</th>
                <th style={head}>{t("cad.solve.massZ")}</th>
              </tr>
            </thead>
            <tbody>
              {(r.modes ?? []).map((m) => (
                <tr key={m.mode}>
                  <td style={{ ...cell, textAlign: "left", color: "var(--ink-primary)" }}>{m.mode}</td>
                  <td style={cell}>{m.frequency_hz === undefined ? "—" : `${m.frequency_hz.toPrecision(5)} Hz`}</td>
                  {(m.effective_mass_ratio ?? []).map((v, i) => <td key={i} style={cell}>{pct(v)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 }}>
            {t("cad.solve.modalNote", { m: (r.model_mass ?? 0).toPrecision(4) })}
          </span>
          {r.stabilization ? <StabilizationBlock stab={r.stabilization} /> : null}
        </>
      )}
    </div>
  );
}

export default FemResultsSummary;
