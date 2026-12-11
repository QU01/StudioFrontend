"use client";
// Diagnóstico de sesgos (protocolo 3): deriva frente al control, dependencia del modelo y de la
// variante, saltos súbitos, variedad de acciones, citas de anclaje y sonda de reidentificación.
// Cada fila sólo aparece si el dato existe.
import type { Scenario, SimulationResult, SimulationTranscript } from "@/lib/primeRadiant";
import { useWg } from "./shared";

const num = (x: number, d = 2) => (Math.round(x * 10 ** d) / 10 ** d).toString();

export function BiasPanel({
  result, scenario, reidentification,
}: {
  result: Partial<SimulationResult> | null | undefined;
  scenario: Scenario | null | undefined;
  reidentification: SimulationTranscript["reidentification"];
}) {
  const tr = useWg();
  const d = result?.diagnostics;
  const rows: { label: string; value: string; warn?: boolean }[] = [];
  const drift = d?.control_drift;
  if (drift) {
    const diffs = Object.values(drift.difference_by_turn ?? {});
    if (diffs.length) {
      const mean = diffs.reduce((a, b) => a + b, 0) / diffs.length;
      rows.push({ label: tr("bias.drift", { n: drift.control_runs }), value: (mean > 0 ? "+" : "") + num(mean, 1), warn: Math.abs(mean) >= 1 });
    }
  }
  const byModel = result?.by_model;
  if (byModel && Object.keys(byModel.groups ?? {}).length > 1)
    rows.push({
      label: tr("bias.byModel"),
      value: byModel.p_value == null ? tr("bias.notEnough") : "p = " + num(byModel.p_value) + (byModel.eta2 != null ? " · η² " + num(byModel.eta2) : ""),
      warn: byModel.p_value != null && byModel.p_value < 0.05,
    });
  const byVariant = result?.by_variant;
  if (byVariant && Object.keys(byVariant.groups ?? {}).length > 1)
    rows.push({ label: tr("bias.byVariant"), value: byVariant.p_value == null ? tr("bias.notEnough") : "p = " + num(byVariant.p_value), warn: byVariant.p_value != null && byVariant.p_value < 0.05 });
  if (d?.sudden_jumps)
    rows.push({ label: tr("bias.jumps"), value: tr("bias.jumpsValue", { count: d.sudden_jumps.count, transitions: d.sudden_jumps.transitions }), warn: d.sudden_jumps.count > 0 });
  const entropies = Object.values(d?.action_entropy ?? {}).map((e) => e.normalized).filter((x): x is number => typeof x === "number");
  if (entropies.length) {
    const mean = entropies.reduce((a, b) => a + b, 0) / entropies.length;
    rows.push({ label: tr("bias.variety"), value: tr(mean < 0.34 ? "bias.low" : mean < 0.67 ? "bias.medium" : "bias.high") + " · " + num(mean), warn: mean < 0.34 });
  }
  if (d?.arbiter_probabilities?.mean != null) rows.push({ label: tr("bias.arbiter"), value: num(d.arbiter_probabilities.mean) });
  if (d?.escalation_score_mean != null) rows.push({ label: tr("bias.score"), value: num(d.escalation_score_mean, 1) });
  if (scenario?.actors.length && scenario.actors.some((a) => a.grounding !== undefined)) {
    const grounded = scenario.actors.filter((a) => a.grounding?.length).length;
    rows.push({ label: tr("bias.grounding"), value: grounded + "/" + scenario.actors.length, warn: grounded < scenario.actors.length });
  }
  if (reidentification) {
    if (reidentification.error) rows.push({ label: tr("bias.reid"), value: tr("bias.reidError", { code: reidentification.error }), warn: true });
    else if (reidentification.rate != null)
      rows.push({
        label: tr("bias.reid"),
        value: num(reidentification.rate * 100, 0) + "%" + (reidentification.case_named ? " · " + tr("bias.caseNamed") : ""),
        warn: reidentification.rate > 0 || !!reidentification.case_named,
      });
  }
  if (!rows.length) return null;
  return (
    <section aria-label={tr("bias.title")} className="min-w-0 rounded-[14px] border border-[var(--border)] bg-[var(--surface-1)] p-4">
      <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-muted)]">{tr("bias.title")}</h3>
      <dl className="mt-2.5 flex flex-col gap-2 text-[12.5px]">
        {rows.map((r) => (
          <div key={r.label} className="flex justify-between gap-2.5">
            <dt className="min-w-0 text-[var(--ink-muted)]">{r.label}</dt>
            <dd className={"shrink-0 text-right font-mono " + (r.warn ? "text-[#FBBF24]" : "")}>{r.value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2.5 text-[11.5px] text-[var(--ink-dim)]">{tr("bias.note")}</p>
    </section>
  );
}
