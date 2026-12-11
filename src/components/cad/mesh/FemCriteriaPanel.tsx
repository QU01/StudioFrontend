"use client";

// FemCriteriaPanel — editor de los criterios de aceptación del caso (FS mínimo, desplazamiento y
// Von Mises máximos, primera frecuencia). El veredicto lo pinta `FemResultsSummary`. Los criterios
// viven en el navegador (ver `lib/femCriteria.ts`): el contrato fem-solve/1.0 no los admite aún.

import type { CSSProperties } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { FemAnalysisType } from "@/lib/fem";
import { METRICS, METRIC_ORDER, newCriterion, type CriterionMetric, type FemCriterion } from "@/lib/femCriteria";
import { monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { Field, NumberInput, Section, smallInput } from "./MeshSetupForm";

const DEFAULT_LIMIT: Record<CriterionMetric, number> = {
  min_safety_factor: 1.5,
  max_displacement_mm: 1,
  max_von_mises_mpa: 250,
  first_frequency_hz: 100,
  max_temperature_c: 150,
  first_load_factor: 1.5,
  min_operating_separation_pct: 10,
};

const hintStyle: CSSProperties = { ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 };

export interface FemCriteriaPanelProps {
  criteria: FemCriterion[];
  onChange: (next: FemCriterion[]) => void;
  /** Restringe las magnitudes ofrecidas al tipo de análisis del caso. */
  analysis: FemAnalysisType;
  disabled?: boolean;
}

export function FemCriteriaPanel({ criteria, onChange, analysis, disabled }: FemCriteriaPanelProps) {
  const t = useT();
  const offered = METRIC_ORDER.filter((m) => METRICS[m].kind === analysis);
  const unused = offered.find((m) => !criteria.some((c) => c.metric === m)) ?? offered[0];
  const patch = (id: string, p: Partial<FemCriterion>) =>
    onChange(criteria.map((c) => (c.id === id ? { ...c, ...p } : c)));

  return (
    <Section title={t("cad.solve.criteria")}>
      <span style={hintStyle}>{t("cad.solve.criteriaHint")}</span>
      {criteria.map((c) => {
        const spec = METRICS[c.metric];
        return (
          <div key={c.id} className="flex flex-col gap-2 rounded-lg p-2" style={{ background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.06)" }}>
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <Field label={t("cad.solve.criterionMetric")}>
                  <select aria-label={t("cad.solve.criterionMetric")} value={c.metric} disabled={disabled} style={{ ...smallInput, width: "100%", minWidth: 0 }}
                    onChange={(e) => {
                      const metric = e.target.value as CriterionMetric;
                      patch(c.id, { metric, op: METRICS[metric].op, limit: DEFAULT_LIMIT[metric] });
                    }}>
                    {METRIC_ORDER.filter((m) => METRICS[m].kind === analysis || m === c.metric).map((m) =>
                      <option key={m} value={m}>{t(`cad.solve.metric_${m}`)}</option>)}
                  </select>
                </Field>
              </div>
              <button type="button" disabled={disabled} title={t("cad.solve.removeCriterion")} aria-label={t("cad.solve.removeCriterion")}
                style={{ ...smallInput, width: 32, height: 32, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", background: "transparent", cursor: "pointer" }}
                onClick={() => onChange(criteria.filter((x) => x.id !== c.id))}><Trash2 size={14} /></button>
            </div>
            <Field label={`${t("cad.solve.criterionLimit")} (${spec.op === ">=" ? "≥" : "≤"}${spec.unit ? ` ${spec.unit}` : ""})`}>
              <NumberInput value={c.limit} disabled={disabled}
                onChange={(v) => v !== null && Number.isFinite(v) && patch(c.id, { limit: v })} />
            </Field>
          </div>
        );
      })}
      <button type="button" disabled={disabled || !unused} className="inline-flex items-center gap-1"
        style={{ ...smallInput, width: "auto", alignSelf: "flex-start", background: "transparent", cursor: "pointer" }}
        onClick={() => onChange([...criteria, newCriterion(unused, DEFAULT_LIMIT[unused])])}>
        <Plus size={12} />{t("cad.solve.addCriterion")}
      </button>
      <span style={hintStyle}>{t("cad.solve.criteriaLocalNote")}</span>
    </Section>
  );
}

export default FemCriteriaPanel;
