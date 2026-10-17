"use client";

// FemResultsSummary — lo que un ingeniero mira primero tras resolver: máximos (desplazamiento,
// Von Mises con y sin promediar, factor de seguridad), resultados por cuerpo, reacciones en cada
// apoyo frente a las cargas (equilibrio), el error estimado en energía y avisos. En modal: tabla
// de frecuencias con la masa efectiva por dirección. Descargas: VTU (ParaView) e informe JSON.

import { Download } from "lucide-react";
import { downloadFem, mm, mpa, type FemReport } from "@/lib/fem";
import { METRICS, evaluateCriteria, verdictOf, type CriterionResult, type FemCriterion } from "@/lib/femCriteria";
import { Badge, Notice, labelStyle, monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";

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

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t(`cad.solve.type_${report.kind}`)}</span>
        <Badge tone="dim">{`${report.mesh.element_type} · ${report.mesh.elements} el · ${report.mesh.nodes} n`}</Badge>
        <Badge tone="dim">{`${report.solver.method} · ${report.solver.dof_free} GDL`}</Badge>
        <span className="flex-1" />
        {(["vtu", "report"] as const).map((f) => (
          <button key={f} type="button" onClick={() => void downloadFem(runId, f)}
            className="inline-flex h-7 items-center gap-1 rounded-md px-2"
            style={{ ...monoStyle, fontSize: "11px", background: "transparent", border: "1px solid var(--surface-3)", cursor: "pointer" }}>
            <Download size={12} aria-hidden="true" />
            {t(`cad.solve.download_${f}`)}
          </button>
        ))}
      </div>

      {report.warnings.map((w) => <Notice key={w} tone="warn">{w}</Notice>)}

      <FemVerdict report={report} criteria={criteria} />

      {report.kind === "static" ? (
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
              {(r.body_groups ?? []).map((b) => (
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
              {(r.reactions ?? []).map((x) => (
                <tr key={x.group}>
                  <td style={{ ...cell, textAlign: "left", color: "var(--ink-primary)" }}>{`${x.group} · ${t(`cad.solve.cond_${x.type}`)}`}</td>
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
        </>
      ) : (
        <>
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
                  <td style={cell}>{`${m.frequency_hz.toPrecision(5)} Hz`}</td>
                  {m.effective_mass_ratio.map((v, i) => <td key={i} style={cell}>{pct(v)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 }}>
            {t("cad.solve.modalNote", { m: (r.model_mass ?? 0).toPrecision(4) })}
          </span>
        </>
      )}
    </div>
  );
}

export default FemResultsSummary;
