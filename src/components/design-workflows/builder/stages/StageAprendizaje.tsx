"use client";

// Etapa 3 · Aprendizaje — cómo aprende el surrogate: familia (heredada del
// Modelo de Dominio u override), ensemble_k, backend y el plan de fidelidad:
// fixed (un nivel de la escalera, o heredar = el más caro) vs staircase
// (entrena en init_level barato, verifica en verify_level caro). La escalera
// se pinta con marcas de qué nivel entrena y cuál verifica.

import type { FidelityPlan, LearningSpec } from "@/lib/designWorkflows";
import type { DomainModelSpec } from "@/lib/domainModels";
import { useT } from "@/lib/i18n";
import {
  Eyebrow,
  NumberField,
  SegmentedToggle,
  ToggleChip,
  cardStyle,
  selectStyle,
} from "../bits/controls";
import { InheritedPill } from "../bits/InheritedPill";
import { FidelityLadder } from "../bits/FidelityLadder";

interface StageAprendizajeProps {
  learning: LearningSpec;
  onChange: (l: LearningSpec) => void;
  modelSpec: DomainModelSpec | null;
}

/** Primer peldaño barato de la escalera (default de init_level). */
function firstCheap(spec: DomainModelSpec | null): string | undefined {
  if (!spec) return undefined;
  return (
    spec.fidelity_ladder.find((l) => l.costo === "barato")?.nombre ??
    spec.fidelity_ladder[0]?.nombre
  );
}

/** Último peldaño caro de la escalera (default de verify_level y de "heredar"). */
function lastExpensive(spec: DomainModelSpec | null): string | undefined {
  if (!spec) return undefined;
  const ladder = spec.fidelity_ladder;
  for (let i = ladder.length - 1; i >= 0; i--) {
    if (ladder[i].costo === "caro") return ladder[i].nombre;
  }
  return ladder[ladder.length - 1]?.nombre;
}

export function StageAprendizaje({ learning, onChange, modelSpec }: StageAprendizajeProps) {
  const t = useT();
  const defaults = modelSpec?.ml_defaults;
  const ladder = modelSpec?.fidelity_ladder ?? [];
  const fidelity = learning.fidelity;

  function patchFidelity(patch: Partial<FidelityPlan>) {
    onChange({ ...learning, fidelity: { ...fidelity, ...patch } });
  }

  function setMode(mode: FidelityPlan["mode"]) {
    if (mode === fidelity.mode) return;
    if (mode === "staircase" || mode === "residual") {
      onChange({
        ...learning,
        fidelity: {
          mode,
          init_level: fidelity.init_level ?? firstCheap(modelSpec),
          verify_level: fidelity.verify_level ?? lastExpensive(modelSpec),
          ...(mode === "residual" ? { expensive_evals: fidelity.expensive_evals ?? null } : {}),
        },
      });
    } else {
      onChange({ ...learning, fidelity: { mode: "fixed", level: fidelity.level } });
    }
  }

  // Marcas para la escalera: qué nivel entrena y cuál verifica.
  const trainLevel =
    fidelity.mode === "fixed"
      ? fidelity.level ?? lastExpensive(modelSpec) ?? null
      : fidelity.init_level ?? null;
  const verifyLevel = fidelity.mode !== "fixed" ? fidelity.verify_level ?? null : null;

  return (
    <div className="flex flex-col gap-4">
      {/* Familia de surrogate */}
      <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
        <div className="flex items-center gap-3 flex-wrap">
          <Eyebrow>surrogate_family</Eyebrow>
          <InheritedPill
            overridden={learning.surrogate_family != null}
            inheritedValue={defaults?.surrogate_family}
            onReset={() => onChange({ ...learning, surrogate_family: undefined })}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <ToggleChip
            active={learning.surrogate_family == null}
            label={t("designWorkflows.builder.aprendizaje.inheritChip")}
            unit={defaults ? `(${defaults.surrogate_family})` : undefined}
            onClick={() => onChange({ ...learning, surrogate_family: undefined })}
          />
          <ToggleChip
            active={learning.surrogate_family === "deep_ensemble"}
            label="deep_ensemble"
            onClick={() => onChange({ ...learning, surrogate_family: "deep_ensemble" })}
          />
          <ToggleChip
            active={learning.surrogate_family === "automl"}
            label="automl"
            onClick={() => onChange({ ...learning, surrogate_family: "automl" })}
          />
        </div>
      </div>

      {/* ensemble_k */}
      <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
        <div className="flex items-center gap-3 flex-wrap">
          <Eyebrow>ensemble_k</Eyebrow>
          <InheritedPill
            overridden={learning.ensemble_k != null}
            inheritedValue={defaults ? String(defaults.ensemble_k) : undefined}
            onReset={() => onChange({ ...learning, ensemble_k: undefined })}
          />
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <NumberField
            value={learning.ensemble_k ?? null}
            placeholder={
              defaults
                ? String(defaults.ensemble_k)
                : t("designWorkflows.builder.bits.inheritedPill")
            }
            min={2}
            step={1}
            onChange={(n) => onChange({ ...learning, ensemble_k: n ?? undefined })}
          />
          <span style={{ fontSize: "var(--text-sm)", color: "var(--ink-muted)" }}>
            {t("designWorkflows.builder.aprendizaje.ensembleHint")}
          </span>
        </div>
      </div>

      {/* Backend */}
      <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
        <div className="flex items-center gap-3 flex-wrap">
          <Eyebrow>backend</Eyebrow>
          <InheritedPill
            overridden={learning.backend != null}
            inheritedValue={defaults?.backend}
            onReset={() => onChange({ ...learning, backend: undefined })}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <ToggleChip
            active={learning.backend == null}
            label={t("designWorkflows.builder.aprendizaje.inheritChip")}
            unit={defaults ? `(${defaults.backend})` : undefined}
            onClick={() => onChange({ ...learning, backend: undefined })}
          />
          <ToggleChip
            active={learning.backend === "core"}
            label="core"
            onClick={() => onChange({ ...learning, backend: "core" })}
          />
          <ToggleChip
            active={learning.backend === "physicsnemo"}
            label="physicsnemo"
            onClick={() => onChange({ ...learning, backend: "physicsnemo" })}
          />
        </div>
      </div>

      {/* Plan de fidelidad */}
      <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
        <Eyebrow>{t("designWorkflows.builder.aprendizaje.fidelityPlanEyebrow")}</Eyebrow>
        <SegmentedToggle
          value={fidelity.mode}
          options={[
            { value: "fixed", label: "fixed" },
            { value: "staircase", label: "staircase" },
            { value: "residual", label: "residual" },
          ]}
          onChange={setMode}
        />

        {fidelity.mode === "fixed" ? (
          <div className="flex items-center gap-3 flex-wrap">
            <span
              style={{
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "var(--text-sm)",
                color: "var(--ink-muted)",
              }}
            >
              {t("designWorkflows.builder.aprendizaje.fixedLevelLabel")}
            </span>
            <select
              value={fidelity.level ?? ""}
              onChange={(ev) =>
                patchFidelity({ level: ev.target.value === "" ? undefined : ev.target.value })
              }
              className="rounded-md px-2 py-1.5 outline-none"
              style={{
                ...selectStyle,
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "var(--text-xs)",
              }}
            >
              <option value="">
                {t("designWorkflows.builder.aprendizaje.inheritExpensive")}
              </option>
              {ladder.map((l) => (
                <option key={l.nombre} value={l.nombre}>
                  {l.nombre} · {l.costo}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3 flex-wrap">
              <span
                className="min-w-[96px]"
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "var(--text-xs)",
                  color: "var(--ink-primary)",
                }}
              >
                init_level
              </span>
              <select
                value={fidelity.init_level ?? firstCheap(modelSpec) ?? ""}
                onChange={(ev) => patchFidelity({ init_level: ev.target.value })}
                className="rounded-md px-2 py-1.5 outline-none"
                style={{
                  ...selectStyle,
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "var(--text-xs)",
                }}
              >
                {ladder.map((l) => (
                  <option key={l.nombre} value={l.nombre}>
                    {l.nombre} · {l.costo}
                  </option>
                ))}
              </select>
              <span style={{ fontSize: "var(--text-xs)", color: "var(--ink-dim)" }}>
                {t("designWorkflows.builder.aprendizaje.trainsHint")}
              </span>
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <span
                className="min-w-[96px]"
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "var(--text-xs)",
                  color: "var(--ink-primary)",
                }}
              >
                verify_level
              </span>
              <select
                value={fidelity.verify_level ?? lastExpensive(modelSpec) ?? ""}
                onChange={(ev) => patchFidelity({ verify_level: ev.target.value })}
                className="rounded-md px-2 py-1.5 outline-none"
                style={{
                  ...selectStyle,
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "var(--text-xs)",
                }}
              >
                {ladder.map((l) => (
                  <option key={l.nombre} value={l.nombre}>
                    {l.nombre} · {l.costo}
                  </option>
                ))}
              </select>
              <span style={{ fontSize: "var(--text-xs)", color: "var(--ink-dim)" }}>
                {t("designWorkflows.builder.aprendizaje.verifiesHint")}
              </span>
            </div>
            {fidelity.mode === "residual" ? (
              <>
                <div className="flex items-center gap-3 flex-wrap">
                  <span
                    className="min-w-[96px]"
                    style={{
                      fontFamily: "var(--quasar-font-mono)",
                      fontSize: "var(--text-xs)",
                      color: "var(--ink-primary)",
                    }}
                  >
                    expensive_evals
                  </span>
                  <NumberField
                    value={fidelity.expensive_evals ?? null}
                    min={2}
                    step={1}
                    onChange={(n) =>
                      patchFidelity({ expensive_evals: n != null && n >= 2 ? Math.round(n) : null })
                    }
                  />
                  <span style={{ fontSize: "var(--text-xs)", color: "var(--ink-dim)" }}>
                    {t("designWorkflows.sim.expensiveEvalsHint")}
                  </span>
                </div>
                <p style={{ fontSize: "var(--text-sm)", color: "var(--ink-muted)", lineHeight: 1.5 }}>
                  {t("designWorkflows.sim.residualHint")}
                </p>
              </>
            ) : null}
          </div>
        )}

        {modelSpec == null ? (
          <p style={{ fontSize: "var(--text-sm)", color: "var(--ink-dim)" }}>
            {t("designWorkflows.builder.aprendizaje.needsModelLadder")}
          </p>
        ) : (
          <FidelityLadder ladder={ladder} trainLevel={trainLevel} verifyLevel={verifyLevel} />
        )}
      </div>
    </div>
  );
}
