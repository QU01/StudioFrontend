// Resumen legible de una campaña por etapa: lo comparten las tarjetas de la lista (cadena
// fuentes → fidelidad → estrategia → objetivos) y el raíl del constructor. Los colores son
// los de etapa de Pipelines (UI-SPEC R-6): sólo puntos, nunca bordes ni fondos grandes.

import type { Translate } from "@/lib/i18n";
import type { DesignWorkflowSpec } from "@/lib/designWorkflows";
import { STAGE_COLORS } from "@/components/pipeline/stages";
import type { StageId } from "./builder/WorkflowBuilder";

export const CAMPAIGN_STAGE_TONES: Record<StageId, string> = {
  modelo: STAGE_COLORS.physics,
  datos: STAGE_COLORS.data,
  aprendizaje: STAGE_COLORS.model,
  mejora: STAGE_COLORS.prepare,
  aceptacion: STAGE_COLORS.advanced,
  pareto: STAGE_COLORS.results,
};

export const CAMPAIGN_STAGES: StageId[] = ["modelo", "datos", "aprendizaje", "mejora", "aceptacion", "pareto"];

export function strategyLabel(t: Translate, strategy: string): string {
  const key = `designWorkflows.layout.strategies.${strategy}`;
  const label = t(key);
  return label === key ? strategy : label;
}

export function fidelityLabel(t: Translate, spec: DesignWorkflowSpec): string {
  const plan = spec.aprendizaje.fidelity;
  const from = plan.init_level || "—";
  const to = plan.verify_level || "—";
  if (plan.mode === "staircase") return t("designWorkflows.layout.chain.staircase", { from, to });
  if (plan.mode === "residual") {
    return plan.expensive_evals
      ? t("designWorkflows.layout.chain.residualCount", { from, to, count: plan.expensive_evals })
      : t("designWorkflows.layout.chain.residual", { from, to });
  }
  return plan.level
    ? t("designWorkflows.layout.chain.fixed", { level: plan.level })
    : t("designWorkflows.layout.chain.fixedInherit");
}

export function objectivesLabel(spec: DesignWorkflowSpec): string {
  return spec.pareto.objectives.map((o) => `${o.direction} ${o.qoi}`).join(" · ") || "—";
}

export function budgetLabel(t: Translate, spec: DesignWorkflowSpec, locale: string): string {
  const { n_evals, wall_clock_s, solver_hours } = spec.presupuesto;
  const parts = [t("designWorkflows.layout.meta.evals", { n: n_evals })];
  if (wall_clock_s) parts.push(t("designWorkflows.layout.meta.minutes", { min: Math.round(wall_clock_s / 60) }));
  if (solver_hours) {
    parts.push(
      t("designWorkflows.layout.meta.solverHours", {
        hours: new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(solver_hours),
      }),
    );
  }
  return parts.join(" · ");
}

/** Una línea por etapa (la del modelo es su ref; las demás, el valor que decide la etapa). */
export function stageDigest(t: Translate, spec: DesignWorkflowSpec, locale: string): Record<StageId, string> {
  const sources = spec.datos.fuentes.length;
  const conv = spec.aceptacion.convergencia;
  return {
    modelo: spec.domain_model_ref || "—",
    datos:
      sources === 1
        ? t("designWorkflows.layout.chain.sourcesOne")
        : t("designWorkflows.layout.chain.sourcesOther", { count: sources }),
    aprendizaje: fidelityLabel(t, spec),
    mejora: t("designWorkflows.layout.chain.starts", {
      strategy: strategyLabel(t, spec.mejora.strategy),
      n: spec.mejora.n_starts,
    }),
    aceptacion: conv
      ? t("designWorkflows.layout.acceptanceHv", { rounds: conv.hv_stall_rounds })
      : t("designWorkflows.layout.acceptanceNone"),
    pareto: `${objectivesLabel(spec)} · ${budgetLabel(t, spec, locale)}`,
  };
}
