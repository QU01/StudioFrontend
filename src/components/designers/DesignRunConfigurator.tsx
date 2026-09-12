"use client";

// DesignRunConfigurator (02-UI-SPEC Screen 5, D-49/D-50/D-52, RQ-2.3-1) —
// el RunForm de Fase 1 CRECE hasta el configurador de corrida de diseño.
//
// Extiende, no reescribe: mismo shell modal (overlay + surface-2), mismo
// lenguaje visual de ValidationPanel, mismo primary eléctrico ÚNICO. Reusa el
// vocabulario de inverse-design (bounds/constraints/n_starts) — RQ-2.3-1
// "extender, no crear".
//
// Secciones colapsables (space-6): Modelo de Dominio · Objetivos · Bounds de θ ·
// Restricciones · Multi-start · Estrategia · Presupuesto · Configuración ML.
// El Diseñador NO fija un domain_model_ref, así que el usuario selecciona uno del
// registro; objetivos/bounds/restricciones se generan de su spec.
//
// Validación client-side ESPEJO (errores en ValidationPanel); la autoridad es el
// 422 del backend (plan 05). Submit deshabilitado = ghost, nunca slab brillante.
// Al lanzar: POST → run_id → RunProgressPanel. Colores solo vía variables CSS.

import { useCallback, useEffect, useMemo, useState } from "react";
import { X, Loader2, ChevronDown, ChevronRight } from "lucide-react";
import {
  launchDesignRun,
  type DesignerVersion,
  type DesignRunConfig,
  type DesignObjective,
  type ExtraConstraint,
  type DesignStrategy,
  type DesignMLOverrides,
  type ValidationError,
} from "@/lib/designers";
import {
  listDomainModels,
  getDomainModelVersion,
  type DomainModelGroup,
  type DomainModelSpec,
} from "@/lib/domainModels";
import { findBackend, getPhysicsCapabilities } from "@/lib/physicsCapabilities";
import { ValidationPanel } from "./ValidationPanel";
import { StrategyPicker } from "./StrategyPicker";
import { BudgetField } from "./BudgetField";
import { MLOverridesSection } from "./MLOverridesSection";

interface DesignRunConfiguratorProps {
  designerName: string;
  version: DesignerVersion;
  onClose: () => void;
  /** Se dispara con el run_id lanzado (el detalle abre el RunProgressPanel). */
  onLaunched: (runId: string, config: DesignRunConfig, versionId: number, version: string) => void;
}

const DEFAULT_SEED = 71;
const DEFAULT_N_EVALS = 64;
const DEFAULT_N_STARTS = 8;

export function DesignRunConfigurator({
  designerName,
  version,
  onClose,
  onLaunched,
}: DesignRunConfiguratorProps) {
  const [models, setModels] = useState<DomainModelGroup[]>([]);
  const [loadingModels, setLoadingModels] = useState(true);
  const [modelRef, setModelRef] = useState<string>("");
  const [spec, setSpec] = useState<DomainModelSpec | null>(null);
  const [loadingSpec, setLoadingSpec] = useState(false);

  // Estado de configuración.
  const [objectives, setObjectives] = useState<DesignObjective[]>([]);
  const [bounds, setBounds] = useState<Record<string, [number, number]>>({});
  const [constraintsEnabled, setConstraintsEnabled] = useState<Record<string, boolean>>({});
  const [extraConstraints, setExtraConstraints] = useState<ExtraConstraint[]>([]);
  const [nStarts, setNStarts] = useState(DEFAULT_N_STARTS);
  const [strategy, setStrategy] = useState<DesignStrategy>("nsga2");
  const [nEvals, setNEvals] = useState(DEFAULT_N_EVALS);
  const [timeCapMin, setTimeCapMin] = useState<number | null>(null);
  const [mlOverrideOn, setMLOverrideOn] = useState(false);
  const [mlOverrides, setMLOverrides] = useState<DesignMLOverrides>({});
  const [seed, setSeed] = useState(DEFAULT_SEED);

  const [launching, setLaunching] = useState(false);
  const [serverErrors, setServerErrors] = useState<ValidationError[]>([]);
  const [launchError, setLaunchError] = useState<string>("");

  // Disponibilidad de torch para `phycore_psl` (08-28, S4.1). La ÚNICA verdad
  // es el backend: `GET /api/system/physics-capabilities` no reporta torch por
  // separado, pero el backend `core` ES CoreTorchBackend (importa torch), así
  // que `core.available` es el proxy honesto. Si torch faltara, el backend
  // rechaza psl de todos modos con el mismo helper (search_no_disponible).
  const [pslAvailable, setPslAvailable] = useState(true);
  useEffect(() => {
    let alive = true;
    getPhysicsCapabilities().then((caps) => {
      if (!alive) return;
      setPslAvailable(findBackend(caps, "core")?.available ?? false);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Cargar el registro de Modelos de Dominio.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list = await listDomainModels();
      if (cancelled) return;
      setModels(list);
      setLoadingModels(false);
      // Preselección: la versión más alta del primer modelo, si hay.
      const first = list[0];
      if (first && first.versions.length > 0) {
        const latest = first.versions[first.versions.length - 1];
        setModelRef(`${first.name}@${latest.version}`);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Cargar el spec del modelo seleccionado → generar objetivos/bounds/restricciones.
  useEffect(() => {
    const [name, ver] = splitRef(modelRef);
    let cancelled = false;
    (async () => {
      if (!name || !ver) {
        setSpec(null);
        return;
      }
      setLoadingSpec(true);
      const detail = await getDomainModelVersion(name, ver);
      if (cancelled) return;
      setLoadingSpec(false);
      if (!detail) {
        setSpec(null);
        return;
      }
      const s = detail.spec;
      setSpec(s);
      // Objetivos: primer QoI en min por defecto.
      setObjectives(
        s.qois.length > 0 ? [{ qoi: s.qois[0].nombre, direction: "min" }] : [],
      );
      // Bounds: pre-poblados del envelope (min/max de cada θ).
      const b: Record<string, [number, number]> = {};
      for (const v of s.theta_vars) b[v.nombre] = [v.min, v.max];
      setBounds(b);
      // Restricciones graduadas: todas ON por defecto.
      const ce: Record<string, boolean> = {};
      for (const c of s.constraints) ce[c.nombre] = true;
      setConstraintsEnabled(ce);
      setExtraConstraints([]);
    })();
    return () => {
      cancelled = true;
    };
  }, [modelRef]);

  const thetaVars = useMemo(() => spec?.theta_vars ?? [], [spec]);
  const qois = useMemo(() => spec?.qois ?? [], [spec]);
  const constraints = useMemo(() => spec?.constraints ?? [], [spec]);

  // ── Validación client-side ESPEJO (autoridad = 422 del backend) ──
  const clientErrors = useMemo<ValidationError[]>(() => {
    const errs: ValidationError[] = [];
    if (!modelRef) {
      errs.push({
        campo: "domain_model_ref",
        regla: "requerido",
        mensaje: "Selecciona un Modelo de Dominio para la corrida.",
      });
    }
    if (objectives.length === 0) {
      errs.push({
        campo: "objectives",
        regla: "min_length",
        mensaje: "Selecciona al menos un objetivo (QoI + dirección).",
      });
    }
    // Bounds dentro del envelope (espejo del gate within_envelope del backend).
    for (const v of thetaVars) {
      const b = bounds[v.nombre];
      if (!b) continue;
      const [lo, hi] = b;
      if (Number.isNaN(lo) || Number.isNaN(hi)) {
        errs.push({
          campo: `bounds.${v.nombre}`,
          regla: "numero",
          mensaje: `Los bounds de '${v.nombre}' deben ser numéricos.`,
        });
        continue;
      }
      if (lo > hi) {
        errs.push({
          campo: `bounds.${v.nombre}`,
          regla: "orden",
          mensaje: `El mínimo de '${v.nombre}' no puede superar al máximo.`,
        });
      }
      if (lo < v.min || hi > v.max) {
        errs.push({
          campo: `bounds.${v.nombre}`,
          regla: "within_envelope",
          mensaje: `Bounds de '${v.nombre}' fuera del envelope [${v.min}, ${v.max}].`,
        });
      }
    }
    if (nEvals < 16) {
      errs.push({
        campo: "budget.n_evals",
        regla: "min",
        mensaje: "El presupuesto mínimo es 16 evaluaciones.",
      });
    }
    if (nStarts < 1) {
      errs.push({
        campo: "n_starts",
        regla: "min",
        mensaje: "Multi-start requiere al menos 1 arranque.",
      });
    }
    for (const c of extraConstraints) {
      if (!c.qoi) {
        errs.push({
          campo: "extra_constraints",
          regla: "qoi_requerido",
          mensaje: "Cada restricción extra requiere una QoI.",
        });
      }
    }
    return errs;
  }, [modelRef, objectives, thetaVars, bounds, nEvals, nStarts, extraConstraints]);

  const valid = clientErrors.length === 0 && !loadingSpec && spec != null;
  const errors = serverErrors.length > 0 ? serverErrors : clientErrors;

  const buildConfig = useCallback((): DesignRunConfig => {
    return {
      domain_model_ref: modelRef,
      objectives,
      bounds,
      constraints_enabled: constraints
        .filter((c) => constraintsEnabled[c.nombre])
        .map((c) => c.nombre),
      extra_constraints: extraConstraints,
      strategy,
      n_starts: nStarts,
      budget: {
        n_evals: nEvals,
        wall_clock_s: timeCapMin != null && timeCapMin > 0 ? timeCapMin * 60 : null,
      },
      ml: mlOverrideOn ? mlOverrides : {},
      fidelity: null,
      seed,
    };
  }, [
    modelRef, objectives, bounds, constraints, constraintsEnabled,
    extraConstraints, strategy, nStarts, nEvals, timeCapMin, mlOverrideOn,
    mlOverrides, seed,
  ]);

  const handleLaunch = useCallback(async () => {
    setServerErrors([]);
    setLaunchError("");
    if (!valid) return;
    setLaunching(true);
    const config = buildConfig();
    const outcome = await launchDesignRun(config);
    setLaunching(false);
    if ("validationErrors" in outcome) {
      setServerErrors(outcome.validationErrors);
      return;
    }
    if ("error" in outcome) {
      setLaunchError(outcome.error);
      return;
    }
    onLaunched(outcome.run_id, config, version.id, version.version);
  }, [valid, buildConfig, onLaunched, version]);

  const selectedDefaults = spec?.ml_defaults;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.6)", backdropFilter: "blur(2px)" }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-xl"
        style={{
          background: "var(--surface-2)",
          border: "1px solid rgba(255,255,255,0.08)",
          boxShadow: "var(--shadow-elevated)",
        }}
        onClick={(ev) => ev.stopPropagation()}
      >
        {/* Header con top-bar de gradiente (lenguaje PublishModal). */}
        <div style={{ height: 3, background: "linear-gradient(90deg, var(--electric), var(--cyan))" }} />
        <div
          className="flex items-start justify-between gap-3 p-6"
          style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
        >
          <div className="min-w-0">
            <h2
              style={{
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "20px",
                fontWeight: 600,
                color: "var(--ink-primary)",
              }}
            >
              Corrida de diseño
            </h2>
            <p
              className="mt-1"
              style={{
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "14px",
                color: "var(--ink-muted)",
                lineHeight: 1.5,
              }}
            >
              {`${designerName}@${version.version} · configura objetivos, restricciones, presupuesto y estrategia.`}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Cerrar"
            className="flex-shrink-0 rounded-md p-1"
            style={{ color: "var(--ink-dim)" }}
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-6 flex flex-col gap-4">
          {errors.length > 0 && <ValidationPanel errors={errors} />}
          {launchError && (
            <div
              className="rounded-lg p-4"
              style={{ background: "var(--surface-3)", border: "1px solid rgba(239,68,68,0.35)" }}
            >
              <p style={{ fontSize: "14px", color: "var(--ink-primary)", lineHeight: 1.5 }}>
                {launchError}
              </p>
            </div>
          )}

          {/* Modelo de Dominio */}
          <Section title="Modelo de Dominio" defaultOpen>
            {loadingModels ? (
              <Loading label="Cargando registro…" />
            ) : models.length === 0 ? (
              <p style={{ fontSize: "13px", color: "var(--ink-muted)" }}>
                No hay Modelos de Dominio en el registro. Crea uno antes de lanzar una corrida.
              </p>
            ) : (
              <select
                value={modelRef}
                onChange={(ev) => setModelRef(ev.target.value)}
                className="w-full rounded-lg px-3 py-2 outline-none"
                style={{
                  background: "var(--surface-3)",
                  border: "1px solid var(--surface-3)",
                  color: "var(--ink-primary)",
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "12px",
                }}
              >
                {models.flatMap((m) =>
                  m.versions.map((v) => (
                    <option key={`${m.name}@${v.version}`} value={`${m.name}@${v.version}`}>
                      {`${m.name}@${v.version}`}
                    </option>
                  )),
                )}
              </select>
            )}
          </Section>

          {loadingSpec && <Loading label="Cargando spec del modelo…" />}

          {spec && !loadingSpec && (
            <>
              {/* Objetivos */}
              <Section title="Objetivos" defaultOpen>
                <div className="flex flex-col gap-2">
                  {qois.map((q) => {
                    const obj = objectives.find((o) => o.qoi === q.nombre);
                    return (
                      <div key={q.nombre} className="flex items-center justify-between gap-3">
                        <ToggleChip
                          active={obj != null}
                          label={q.nombre}
                          unit={q.unidad}
                          onClick={() =>
                            setObjectives((cur) =>
                              obj
                                ? cur.filter((o) => o.qoi !== q.nombre)
                                : [...cur, { qoi: q.nombre, direction: "min" }],
                            )
                          }
                        />
                        {obj && (
                          <DirectionToggle
                            direction={obj.direction}
                            onChange={(d) =>
                              setObjectives((cur) =>
                                cur.map((o) => (o.qoi === q.nombre ? { ...o, direction: d } : o)),
                              )
                            }
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </Section>

              {/* Bounds de θ */}
              <Section title="Bounds de θ">
                <div className="flex flex-col gap-3">
                  {thetaVars.map((v) => {
                    const b = bounds[v.nombre] ?? [v.min, v.max];
                    return (
                      <div key={v.nombre} className="flex items-center gap-3 flex-wrap">
                        <span
                          className="min-w-[96px]"
                          style={{
                            fontFamily: "var(--quasar-font-mono)",
                            fontSize: "12px",
                            color: "var(--ink-primary)",
                          }}
                        >
                          {v.nombre}
                          {v.unidad && v.unidad !== "-" ? (
                            <span style={{ color: "var(--ink-dim)" }}> {v.unidad}</span>
                          ) : null}
                        </span>
                        <BoundInput
                          value={b[0]}
                          onChange={(n) => setBounds((s) => ({ ...s, [v.nombre]: [n, b[1]] }))}
                        />
                        <span style={{ color: "var(--ink-dim)" }}>—</span>
                        <BoundInput
                          value={b[1]}
                          onChange={(n) => setBounds((s) => ({ ...s, [v.nombre]: [b[0], n] }))}
                        />
                        <span
                          style={{
                            fontFamily: "var(--quasar-font-mono)",
                            fontSize: "12px",
                            color: "var(--ink-dim)",
                          }}
                        >
                          envelope [{v.min}, {v.max}]
                        </span>
                      </div>
                    );
                  })}
                </div>
              </Section>

              {/* Restricciones */}
              <Section title="Restricciones">
                <div className="flex flex-col gap-3">
                  {constraints.length === 0 ? (
                    <p style={{ fontSize: "13px", color: "var(--ink-muted)" }}>
                      El modelo no declara restricciones graduadas.
                    </p>
                  ) : (
                    constraints.map((c) => (
                      <div key={c.nombre} className="flex items-center gap-3">
                        <SmallSwitch
                          checked={constraintsEnabled[c.nombre] ?? true}
                          onChange={(v) =>
                            setConstraintsEnabled((s) => ({ ...s, [c.nombre]: v }))
                          }
                        />
                        <span
                          style={{
                            fontFamily: "var(--quasar-font-mono)",
                            fontSize: "12px",
                            color: "var(--ink-muted)",
                          }}
                          title={c.descripcion}
                        >
                          {c.nombre}
                        </span>
                      </div>
                    ))
                  )}

                  {/* Restricciones extra del usuario sobre QoIs. */}
                  <div className="flex flex-col gap-2 pt-1">
                    {extraConstraints.map((ec, i) => (
                      <div key={i} className="flex items-center gap-2 flex-wrap">
                        <select
                          value={ec.qoi}
                          onChange={(ev) =>
                            setExtraConstraints((cur) =>
                              cur.map((x, j) => (j === i ? { ...x, qoi: ev.target.value } : x)),
                            )
                          }
                          className="rounded-md px-2 py-1.5 outline-none"
                          style={selectStyle}
                        >
                          <option value="">QoI…</option>
                          {qois.map((q) => (
                            <option key={q.nombre} value={q.nombre}>
                              {q.nombre}
                            </option>
                          ))}
                        </select>
                        <select
                          value={ec.op}
                          onChange={(ev) =>
                            setExtraConstraints((cur) =>
                              cur.map((x, j) =>
                                j === i ? { ...x, op: ev.target.value as "<=" | ">=" } : x,
                              ),
                            )
                          }
                          className="rounded-md px-2 py-1.5 outline-none"
                          style={selectStyle}
                        >
                          <option value="<=">≤</option>
                          <option value=">=">≥</option>
                        </select>
                        <input
                          type="number"
                          step="any"
                          value={Number.isFinite(ec.value) ? ec.value : ""}
                          onChange={(ev) =>
                            setExtraConstraints((cur) =>
                              cur.map((x, j) =>
                                j === i ? { ...x, value: Number(ev.target.value) } : x,
                              ),
                            )
                          }
                          className="w-28 rounded-md px-2 py-1.5 outline-none"
                          style={{ ...selectStyle, fontFamily: "var(--quasar-font-mono)" }}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setExtraConstraints((cur) => cur.filter((_, j) => j !== i))
                          }
                          style={{ color: "var(--ink-dim)", fontSize: "13px" }}
                        >
                          Quitar
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setExtraConstraints((cur) => [
                          ...cur,
                          { qoi: qois[0]?.nombre ?? "", op: "<=", value: 0 },
                        ])
                      }
                      className="self-start px-3 py-1.5 rounded-md text-[13px] transition-all"
                      style={{ color: "var(--ink-muted)", border: "1px solid var(--surface-3)" }}
                    >
                      + Restricción sobre QoI
                    </button>
                  </div>
                </div>
              </Section>

              {/* Multi-start */}
              <Section title="Multi-start">
                <div className="flex flex-col gap-1.5 max-w-[200px]">
                  <label
                    style={{
                      fontFamily: "var(--quasar-font-sans)",
                      fontSize: "14px",
                      fontWeight: 600,
                      color: "var(--ink-primary)",
                    }}
                  >
                    Arranques (n_starts)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={nStarts}
                    onChange={(ev) => setNStarts(Math.max(1, Math.round(Number(ev.target.value) || 1)))}
                    className="rounded-lg px-3 py-2 outline-none"
                    style={{
                      background: "var(--surface-3)",
                      border: "1px solid var(--surface-3)",
                      color: "var(--ink-primary)",
                      fontFamily: "var(--quasar-font-mono)",
                      fontSize: "12px",
                    }}
                  />
                </div>
              </Section>

              {/* Estrategia */}
              <Section title="Estrategia">
                <StrategyPicker value={strategy} onChange={setStrategy} pslAvailable={pslAvailable} />
              </Section>

              {/* Presupuesto */}
              <Section title="Presupuesto">
                <BudgetField
                  nEvals={nEvals}
                  timeCapMin={timeCapMin}
                  onNEvals={setNEvals}
                  onTimeCap={setTimeCapMin}
                />
              </Section>

              {/* Configuración ML */}
              {selectedDefaults && (
                <Section title="Configuración ML">
                  <MLOverridesSection
                    defaults={selectedDefaults}
                    enabled={mlOverrideOn}
                    overrides={mlOverrides}
                    onToggle={setMLOverrideOn}
                    onChange={setMLOverrides}
                  />
                </Section>
              )}

              {/* Semilla */}
              <Section title="Semilla">
                <input
                  type="number"
                  value={seed}
                  onChange={(ev) => setSeed(Math.round(Number(ev.target.value) || 0))}
                  className="max-w-[200px] rounded-lg px-3 py-2 outline-none"
                  style={{
                    background: "var(--surface-3)",
                    border: "1px solid var(--surface-3)",
                    color: "var(--ink-primary)",
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "12px",
                  }}
                />
              </Section>
            </>
          )}

          {/* Primary ÚNICO — eléctrico con glow (hero). Deshabilitado = ghost. */}
          {valid ? (
            <button
              onClick={handleLaunch}
              disabled={launching}
              className="mt-2 inline-flex items-center justify-center gap-2 py-2.5 rounded-lg text-[14px] font-semibold transition-all disabled:opacity-60"
              style={{
                background: "var(--electric)",
                color: "var(--surface-0)",
                boxShadow: "var(--glow-electric)",
              }}
            >
              {launching ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  Lanzando…
                </>
              ) : (
                "Lanzar corrida de diseño"
              )}
            </button>
          ) : (
            <button
              disabled
              className="mt-2 inline-flex items-center justify-center gap-2 py-2.5 rounded-lg text-[14px] font-semibold cursor-not-allowed"
              style={{
                background: "transparent",
                color: "var(--ink-dim)",
                border: "1px solid var(--surface-3)",
              }}
            >
              Lanzar corrida de diseño
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Helpers de UI ────────────────────────────────────────────────────────────

const selectStyle: React.CSSProperties = {
  background: "var(--surface-3)",
  border: "1px solid var(--surface-3)",
  color: "var(--ink-primary)",
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "13px",
};

function splitRef(ref: string): [string, string] {
  const at = ref.lastIndexOf("@");
  if (at < 0) return [ref, ""];
  return [ref.slice(0, at), ref.slice(at + 1)];
}

function Section({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div
      className="rounded-lg overflow-hidden"
      style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-4 py-3"
        style={{ background: "transparent" }}
      >
        {open ? (
          <ChevronDown size={16} style={{ color: "var(--ink-dim)" }} />
        ) : (
          <ChevronRight size={16} style={{ color: "var(--ink-dim)" }} />
        )}
        <span
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            fontWeight: 600,
            color: "var(--ink-primary)",
          }}
        >
          {title}
        </span>
      </button>
      {open && <div className="px-4 pb-4 pt-1">{children}</div>}
    </div>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2" style={{ color: "var(--ink-muted)", fontSize: "14px" }}>
      <Loader2 size={16} className="animate-spin" />
      {label}
    </div>
  );
}

function ToggleChip({
  active,
  label,
  unit,
  onClick,
}: {
  active: boolean;
  label: string;
  unit?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-2 rounded-md px-3 py-1.5 transition-all"
      style={{
        background: active ? "rgba(58,160,255,0.1)" : "var(--surface-3)",
        border: active ? "1px solid var(--electric)" : "1px solid rgba(255,255,255,0.06)",
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color: active ? "var(--ink-primary)" : "var(--ink-muted)",
      }}
    >
      {label}
      {unit ? <span style={{ color: "var(--ink-dim)" }}>{unit}</span> : null}
    </button>
  );
}

function DirectionToggle({
  direction,
  onChange,
}: {
  direction: "min" | "max";
  onChange: (d: "min" | "max") => void;
}) {
  return (
    <div className="inline-flex rounded-md overflow-hidden" style={{ border: "1px solid var(--surface-3)" }}>
      {(["min", "max"] as const).map((d) => (
        <button
          key={d}
          type="button"
          onClick={() => onChange(d)}
          className="px-3 py-1 transition-all"
          style={{
            background: direction === d ? "var(--electric)" : "transparent",
            color: direction === d ? "var(--surface-0)" : "var(--ink-muted)",
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
          }}
        >
          {d}
        </button>
      ))}
    </div>
  );
}

function BoundInput({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <input
      type="number"
      step="any"
      value={Number.isFinite(value) ? value : ""}
      onChange={(ev) => onChange(Number(ev.target.value))}
      className="w-24 rounded-md px-2 py-1.5 outline-none"
      style={{
        background: "var(--surface-3)",
        border: "1px solid var(--surface-3)",
        color: "var(--ink-primary)",
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
      }}
    />
  );
}

function SmallSwitch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="relative inline-flex flex-shrink-0 rounded-full transition-colors"
      style={{
        width: 34,
        height: 20,
        background: checked ? "var(--electric)" : "var(--surface-3)",
        border: "1px solid rgba(255,255,255,0.1)",
      }}
    >
      <span
        className="absolute rounded-full transition-all"
        style={{
          width: 14,
          height: 14,
          top: 2,
          left: checked ? 16 : 2,
          background: checked ? "var(--surface-0)" : "var(--ink-dim)",
        }}
      />
    </button>
  );
}
