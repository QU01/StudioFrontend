"use client";

// Etapa 6 · Pareto y presupuesto — objetivos (QoI + dirección, al menos 1),
// restricciones del modelo activables (null = todas), restricciones extra
// sobre QoIs, bounds por θ (divulgación progresiva: "Ajustes finos", con
// placeholder = envelope y validación dentro del envelope), presupuesto
// (n_evals ≥ 16, wall clock opcional) y semilla.

import { X } from "lucide-react";
import type { ParetoSpec } from "@/lib/designWorkflows";
import type { DomainModelSpec } from "@/lib/domainModels";
import { useT } from "@/lib/i18n";
import {
  DirectionToggle,
  Eyebrow,
  NumberField,
  SmallSwitch,
  ToggleChip,
  cardStyle,
  outlineButtonStyle,
  selectStyle,
} from "../bits/controls";
import { InheritedPill } from "../bits/InheritedPill";
import { Section } from "../bits/Section";

interface StageParetoPresupuestoProps {
  pareto: ParetoSpec;
  onPareto: (p: ParetoSpec) => void;
  bounds: Record<string, [number, number]>;
  onBounds: (b: Record<string, [number, number]>) => void;
  presupuesto: { n_evals: number; wall_clock_s?: number | null; solver_hours?: number | null };
  onPresupuesto: (p: {
    n_evals: number;
    wall_clock_s?: number | null;
    solver_hours?: number | null;
  }) => void;
  seed: number;
  onSeed: (s: number) => void;
  modelSpec: DomainModelSpec | null;
}

export function StageParetoPresupuesto({
  pareto,
  onPareto,
  bounds,
  onBounds,
  presupuesto,
  onPresupuesto,
  seed,
  onSeed,
  modelSpec,
}: StageParetoPresupuestoProps) {
  const t = useT();
  const qois = modelSpec?.qois ?? [];
  const constraints = modelSpec?.constraints ?? [];
  const thetaVars = modelSpec?.theta_vars ?? [];
  const allConstraints = pareto.constraints_enabled == null;

  function toggleObjective(qoi: string) {
    const existing = pareto.objectives.find((o) => o.qoi === qoi);
    onPareto({
      ...pareto,
      objectives: existing
        ? pareto.objectives.filter((o) => o.qoi !== qoi)
        : [...pareto.objectives, { qoi, direction: "min" }],
    });
  }

  function toggleConstraint(nombre: string) {
    const enabled = pareto.constraints_enabled ?? constraints.map((c) => c.nombre);
    onPareto({
      ...pareto,
      constraints_enabled: enabled.includes(nombre)
        ? enabled.filter((n) => n !== nombre)
        : [...enabled, nombre],
    });
  }

  function patchBound(nombre: string, side: 0 | 1, value: number | null) {
    const envelope = thetaVars.find((v) => v.nombre === nombre);
    if (!envelope) return;
    const current = bounds[nombre] ?? [envelope.min, envelope.max];
    const next: [number, number] = side === 0
      ? [value ?? envelope.min, current[1]]
      : [current[0], value ?? envelope.max];
    onBounds({ ...bounds, [nombre]: next });
  }

  function resetBound(nombre: string) {
    const next = { ...bounds };
    delete next[nombre];
    onBounds(next);
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Objetivos */}
      <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
        <Eyebrow>{t("designWorkflows.builder.pareto.objectivesEyebrow")}</Eyebrow>
        {modelSpec == null ? (
          <p style={{ fontSize: "var(--text-sm)", color: "var(--ink-dim)" }}>
            {t("designWorkflows.builder.pareto.needsModelObjectives")}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {qois.map((q) => {
              const obj = pareto.objectives.find((o) => o.qoi === q.nombre);
              return (
                <div key={q.nombre} className="flex items-center justify-between gap-3">
                  <ToggleChip
                    active={obj != null}
                    label={q.nombre}
                    unit={q.unidad}
                    onClick={() => toggleObjective(q.nombre)}
                  />
                  {obj && (
                    <DirectionToggle
                      direction={obj.direction}
                      onChange={(d) =>
                        onPareto({
                          ...pareto,
                          objectives: pareto.objectives.map((o) =>
                            o.qoi === q.nombre ? { ...o, direction: d } : o,
                          ),
                        })
                      }
                    />
                  )}
                </div>
              );
            })}
            {pareto.objectives.length === 0 && (
              <p style={{ fontSize: "var(--text-sm)", color: "var(--warning)" }}>
                {t("designWorkflows.builder.pareto.objectivesWarning")}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Restricciones del modelo */}
      <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
        <Eyebrow>{t("designWorkflows.builder.pareto.modelConstraintsEyebrow")}</Eyebrow>
        {constraints.length === 0 ? (
          <p style={{ fontSize: "var(--text-sm)", color: "var(--ink-muted)" }}>
            {t("designWorkflows.builder.pareto.noConstraints")}
          </p>
        ) : (
          <>
            <div className="flex items-center gap-3">
              <SmallSwitch
                checked={allConstraints}
                onChange={(on) =>
                  onPareto({
                    ...pareto,
                    constraints_enabled: on ? null : constraints.map((c) => c.nombre),
                  })
                }
              />
              <span style={{ fontSize: "var(--text-sm)", color: "var(--ink-muted)" }}>
                {t("designWorkflows.builder.pareto.applyAll")}
              </span>
            </div>
            {!allConstraints && (
              <div className="flex flex-wrap gap-2">
                {constraints.map((c) => (
                  <ToggleChip
                    key={c.nombre}
                    active={(pareto.constraints_enabled ?? []).includes(c.nombre)}
                    label={c.nombre}
                    onClick={() => toggleConstraint(c.nombre)}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Restricciones extra sobre QoIs */}
      <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
        <Eyebrow>{t("designWorkflows.builder.pareto.extraEyebrow")}</Eyebrow>
        <div className="flex flex-col gap-2">
          {pareto.extra_constraints.map((ec, i) => (
            <div key={i} className="flex items-center gap-2 flex-wrap">
              <select
                value={ec.qoi}
                onChange={(ev) =>
                  onPareto({
                    ...pareto,
                    extra_constraints: pareto.extra_constraints.map((x, j) =>
                      j === i ? { ...x, qoi: ev.target.value } : x,
                    ),
                  })
                }
                className="rounded-md px-2 py-1.5 outline-none"
                style={selectStyle}
              >
                <option value="">{t("designWorkflows.builder.pareto.qoiPlaceholder")}</option>
                {qois.map((q) => (
                  <option key={q.nombre} value={q.nombre}>
                    {q.nombre}
                  </option>
                ))}
              </select>
              <select
                value={ec.op}
                onChange={(ev) =>
                  onPareto({
                    ...pareto,
                    extra_constraints: pareto.extra_constraints.map((x, j) =>
                      j === i ? { ...x, op: ev.target.value as "<=" | ">=" } : x,
                    ),
                  })
                }
                className="rounded-md px-2 py-1.5 outline-none"
                style={selectStyle}
              >
                <option value="<=">≤</option>
                <option value=">=">≥</option>
              </select>
              <NumberField
                value={Number.isFinite(ec.value) ? ec.value : null}
                onChange={(n) =>
                  onPareto({
                    ...pareto,
                    extra_constraints: pareto.extra_constraints.map((x, j) =>
                      j === i ? { ...x, value: n ?? 0 } : x,
                    ),
                  })
                }
              />
              <button
                type="button"
                onClick={() =>
                  onPareto({
                    ...pareto,
                    extra_constraints: pareto.extra_constraints.filter((_, j) => j !== i),
                  })
                }
                aria-label={t("designWorkflows.builder.pareto.removeConstraintAria")}
                className="rounded-md p-1"
                style={{ color: "var(--ink-dim)" }}
              >
                <X size={14} />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              onPareto({
                ...pareto,
                extra_constraints: [
                  ...pareto.extra_constraints,
                  { qoi: qois[0]?.nombre ?? "", op: "<=", value: 0 },
                ],
              })
            }
            className="self-start rounded-md px-3 py-1.5 transition-all"
            style={{ ...outlineButtonStyle, fontSize: "var(--text-sm)" }}
          >
            {t("designWorkflows.builder.pareto.addExtraConstraint")}
          </button>
        </div>
      </div>

      {/* Bounds por θ — divulgación progresiva */}
      <Section title={t("designWorkflows.builder.pareto.boundsTitle")}>
        <div className="flex flex-col gap-3">
          {thetaVars.length === 0 ? (
            <p style={{ fontSize: "var(--text-sm)", color: "var(--ink-dim)" }}>
              {t("designWorkflows.builder.pareto.needsModelBounds")}
            </p>
          ) : (
            thetaVars.map((v) => {
              const b = bounds[v.nombre];
              const overridden = b != null;
              const outOfEnvelope =
                overridden && (b[0] < v.min || b[1] > v.max || b[0] > b[1]);
              return (
                <div key={v.nombre} className="flex flex-col gap-1">
                  <div className="flex items-center gap-3 flex-wrap">
                    <span
                      className="min-w-[96px]"
                      style={{
                        fontFamily: "var(--quasar-font-mono)",
                        fontSize: "var(--text-xs)",
                        color: "var(--ink-primary)",
                      }}
                    >
                      {v.nombre}
                      {v.unidad && v.unidad !== "-" ? (
                        <span style={{ color: "var(--ink-dim)" }}> {v.unidad}</span>
                      ) : null}
                    </span>
                    <NumberField
                      value={b?.[0] ?? null}
                      placeholder={String(v.min)}
                      widthClass="w-24"
                      onChange={(n) => patchBound(v.nombre, 0, n)}
                    />
                    <span style={{ color: "var(--ink-dim)" }}>—</span>
                    <NumberField
                      value={b?.[1] ?? null}
                      placeholder={String(v.max)}
                      widthClass="w-24"
                      onChange={(n) => patchBound(v.nombre, 1, n)}
                    />
                    <span
                      style={{
                        fontFamily: "var(--quasar-font-mono)",
                        fontSize: "var(--text-xs)",
                        color: "var(--ink-dim)",
                      }}
                    >
                      {t("designWorkflows.builder.pareto.envelopeTag", {
                        min: v.min,
                        max: v.max,
                      })}
                    </span>
                    <InheritedPill
                      overridden={overridden}
                      onReset={() => resetBound(v.nombre)}
                    />
                  </div>
                  {outOfEnvelope && (
                    <p style={{ fontSize: "var(--text-xs)", color: "var(--error)" }}>
                      {t("designWorkflows.builder.pareto.boundsError")}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      </Section>

      {/* Presupuesto */}
      <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
        <Eyebrow>{t("designWorkflows.builder.pareto.budgetEyebrow")}</Eyebrow>
        <div className="flex items-center gap-3 flex-wrap">
          <span
            className="min-w-[96px]"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "var(--text-xs)",
              color: "var(--ink-primary)",
            }}
          >
            n_evals
          </span>
          <NumberField
            value={presupuesto.n_evals}
            min={16}
            step={1}
            widthClass="w-24"
            onChange={(n) =>
              onPresupuesto({ ...presupuesto, n_evals: Math.round(n ?? 0) })
            }
          />
          <span style={{ fontSize: "var(--text-xs)", color: "var(--ink-dim)" }}>
            {t("designWorkflows.builder.pareto.nEvalsHint")}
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
            wall_clock
          </span>
          <NumberField
            value={
              presupuesto.wall_clock_s != null && presupuesto.wall_clock_s > 0
                ? Math.round(presupuesto.wall_clock_s / 60)
                : null
            }
            min={1}
            step={1}
            widthClass="w-24"
            onChange={(n) =>
              onPresupuesto({
                ...presupuesto,
                wall_clock_s: n != null && n > 0 ? Math.round(n) * 60 : null,
              })
            }
          />
          <span style={{ fontSize: "var(--text-xs)", color: "var(--ink-dim)" }}>
            {t("designWorkflows.builder.pareto.wallClockHint")}
          </span>
        </div>
        {/* Fase 30 del CFD: tope en horas de solver de los niveles CFD/FEM. */}
        <div className="flex items-center gap-3 flex-wrap">
          <span
            className="min-w-[96px]"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "var(--text-xs)",
              color: "var(--ink-primary)",
            }}
          >
            {t("designWorkflows.sim.solverHours")}
          </span>
          <NumberField
            value={presupuesto.solver_hours ?? null}
            min={0}
            step={0.5}
            widthClass="w-24"
            onChange={(n) =>
              onPresupuesto({
                ...presupuesto,
                solver_hours: n != null && n > 0 ? n : null,
              })
            }
          />
          <span style={{ fontSize: "var(--text-xs)", color: "var(--ink-dim)" }}>
            {t("designWorkflows.sim.solverHoursHint")}
          </span>
        </div>
      </div>

      {/* Semilla */}
      <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
        <Eyebrow>{t("designWorkflows.builder.pareto.seedEyebrow")}</Eyebrow>
        <div className="flex items-center gap-3 flex-wrap">
          <NumberField
            value={seed}
            step={1}
            widthClass="w-28"
            onChange={(n) => onSeed(Math.round(n ?? 71))}
          />
          <span style={{ fontSize: "var(--text-sm)", color: "var(--ink-muted)" }}>
            {t("designWorkflows.builder.pareto.seedHint")}
          </span>
        </div>
      </div>
    </div>
  );
}
