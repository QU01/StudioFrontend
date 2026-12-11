"use client";

// CfdPhysicsInspector y CfdZoneTable — pantalla 3 «Contornos y física» del caso CFD (plan CFD nativo,
// 6.1). La tabla lista las zonas de la malla (nombre, etiqueta del mallador, condición del solver y
// valores) y el inspector edita la zona elegida, la corriente libre (Mach y Reynolds en vivo), el
// modelo físico y la numérica avanzada, con los avisos y los bloqueos de `lib/cfdNative.ts`.
//
// Con el motor Fluent (`cfd-solve/1.0`) las condiciones salen del tipo de zona del mallador: la tabla
// muestra lo que aplicará y la edición por zona queda desactivada con su explicación (6.4).

import type { Dispatch, SetStateAction } from "react";
import { Play } from "lucide-react";
import { CfdConditionsPanel } from "./CfdConditionsPanel";
import {
  BOUNDARY_TYPES,
  BOUNDARY_VALUES,
  WALL_THERMAL_VALUES,
  PHYSICS_MODELS,
  caseWarnings,
  defaultBoundary,
  engineLimit,
  engineModelLimit,
  formIssues,
  freestream,
  zoneCondition,
  type BoundarySpec,
  type BoundaryType,
  type CfdCaseForm,
  type MeshZone,
  type Vec3,
} from "@/lib/cfdNative";
import type { CfdEngine } from "@/lib/cfdDomain";
import { useT } from "@/lib/i18n";
import { Block, Fold, Note, NumberField, Pill, Swatch, button, fmt, hint, mono, small } from "./cfdUi";
import { CfdReferenceEditor } from "./CfdReferenceEditor";
import { CfdRotationPanel } from "./CfdRotationPanel";
import { CfdPeriodicPanel } from "./CfdPeriodicPanel";
import { CfdVofPanel } from "./CfdVofPanel";
import { CfdInductionPanel } from "./CfdInductionPanel";
import { CfdConductivityPanel } from "./CfdConductivityPanel";
import { periodicZone } from "@/lib/cfdPeriodic";
import { wallMotion, type CellZoneInfo } from "@/lib/cfdRotation";

type SetForm = Dispatch<SetStateAction<CfdCaseForm>>;

/** Condición que aplicará el motor a una zona (Fluent no admite condiciones por zona). */
export function effectiveCondition(form: CfdCaseForm, zone: MeshZone, engine: CfdEngine): BoundarySpec {
  return engine === "fluent" ? { type: defaultBoundary(zone.kind, "laminar") } : zoneCondition(form, zone);
}

function valuesText(b: BoundarySpec, t: ReturnType<typeof useT>): string {
  const parts: string[] = [];
  if (b.velocity) parts.push(`u = (${b.velocity.map((x) => fmt(x, 3)).join(", ")}) m/s`);
  if (b.mach) parts.push(`M = ${fmt(b.mach, 3)}`);
  if (b.pressure) parts.push(`p = ${fmt(b.pressure)} Pa`);
  if (b.temperature) parts.push(`T = ${fmt(b.temperature)} K`);
  if (b.total_pressure) parts.push(`p₀ = ${fmt(b.total_pressure)} Pa`);
  if (b.total_temperature) parts.push(`T₀ = ${fmt(b.total_temperature)} K`);
  if (parts.length) return parts.join(" · ");
  return BOUNDARY_VALUES[b.type].length ? t("cad.cfd.physics.fromFreestream") : "—";
}

export interface CfdZoneTableProps {
  zones: MeshZone[];
  form: CfdCaseForm;
  engine: CfdEngine;
  selected: string | null;
  onSelect: (name: string) => void;
}

export function CfdZoneTable({ zones, form, engine, selected, onSelect }: CfdZoneTableProps) {
  const t = useT();
  return (
    <div className="overflow-x-auto" data-testid="cfd-zone-table">
      <table className="w-full" style={{ borderCollapse: "collapse" }}>
        <caption className="sr-only">{t("cad.cfd.physics.zones")}</caption>
        <thead>
          <tr>
            {["zoneName", "zoneTag", "zoneCondition", "zoneValues"].map((k) => (
              <th key={k} scope="col" className="px-2 py-1 text-left" style={mono(10.5, "var(--ink-dim)")}>
                {t(`cad.cfd.physics.${k}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {zones.map((z) => {
            const b = effectiveCondition(form, z, engine);
            const on = selected === z.name;
            return (
              <tr
                key={z.name}
                data-zone={z.name}
                aria-selected={on}
                onClick={() => onSelect(z.name)}
                style={{ cursor: "pointer", background: on ? "rgba(58,160,255,0.10)" : "transparent", borderTop: "1px solid rgba(255,255,255,0.06)" }}
              >
                <td className="px-2 py-1.5">
                  <button type="button" onClick={() => onSelect(z.name)} className="flex items-center gap-2 text-left" style={mono(12)}>
                    <Swatch type={b.type} />
                    {z.name}
                  </button>
                </td>
                <td className="px-2 py-1.5" style={mono(11.5, "var(--ink-muted)")}>
                  {z.kind}
                </td>
                <td className="px-2 py-1.5" style={mono(11.5)} data-testid={`cond-${z.name}`}>
                  {engine === "quasar" && periodicZone(form, z.name) ? t("cad.cfd.periodic.tag") : t(`cad.cfd.physics.bc.${b.type}`)}
                  {engine === "quasar" && !periodicZone(form, z.name) && form.rotation && (b.type === "no_slip_wall" || b.type === "slip_wall") ? (
                    <span className="ml-2" style={mono(10.5, "var(--ink-muted)")} data-testid={`rotation-${z.name}`}>
                      {t(`cad.cfd.rotation.${wallMotion(form.rotation, z.name) === "rotor" ? "tagRotor" : wallMotion(form.rotation, z.name) === "absolute" ? "tagFixed" : "motion_region"}`)}
                    </span>
                  ) : null}
                </td>
                <td className="px-2 py-1.5" style={mono(11, "var(--ink-dim)")}>
                  {engine === "quasar" && periodicZone(form, z.name) ? `${periodicZone(form, z.name)!.id} · ${periodicZone(form, z.name)!.angle_deg}°` : valuesText(b, t)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function VectorField({ id, label, value, onChange, disabled }: { id: string; label: string; value: Vec3 | null | undefined; onChange: (v: Vec3 | null) => void; disabled?: boolean }) {
  const t = useT();
  const v = value ?? null;
  return (
    <fieldset className="flex flex-col gap-1" disabled={disabled}>
      <legend style={{ ...hint, color: "var(--ink-dim)" }}>{label} [m/s]</legend>
      <div className="grid grid-cols-3 gap-1">
        {(["x", "y", "z"] as const).map((c, i) => (
          <input
            key={c}
            id={`${id}-${c}`}
            aria-label={`${label} ${c}`}
            type="number"
            step="any"
            placeholder={t("cad.cfd.physics.freestreamShort")}
            value={v ? v[i] : ""}
            onChange={(e) => {
              const raw = e.target.value.trim();
              if (raw === "" && v === null) return;
              const next: Vec3 = v ? [...v] : [0, 0, 0];
              next[i] = raw === "" ? 0 : Number(raw);
              onChange(next.every((x) => x === 0) && raw === "" ? null : next);
            }}
            style={small}
          />
        ))}
      </div>
    </fieldset>
  );
}

function ZoneEditor({ zone, form, setForm, engine }: { zone: MeshZone; form: CfdCaseForm; setForm: SetForm; engine: CfdEngine }) {
  const t = useT();
  const b = effectiveCondition(form, zone, engine);
  const fluent = engine === "fluent";
  const set = (next: BoundarySpec | null) =>
    setForm((f) => {
      const boundaries = { ...f.boundaries };
      if (next === null) delete boundaries[zone.name];
      else boundaries[zone.name] = next;
      return { ...f, boundaries };
    });
  const setValue = <K extends keyof BoundarySpec>(k: K, v: BoundarySpec[K] | null) => set({ ...b, [k]: v });
  const limit = engineLimit(engine, b.type, form.physics);
  const custom = zone.name in form.boundaries;
  return (
    <div className="flex flex-col gap-3" data-testid="cfd-zone-editor">
      <div className="flex items-center gap-2">
        <Swatch type={b.type} />
        <span className="flex-1" style={mono(13)}>
          {zone.name}
        </span>
        <span style={mono(11, "var(--ink-dim)")}>{t("cad.cfd.physics.taggedAs", { kind: zone.kind })}</span>
      </div>
      <label className="flex flex-col gap-1">
        <span style={{ ...hint, color: "var(--ink-dim)" }}>{t("cad.cfd.physics.condition")}</span>
        <select
          aria-label={t("cad.cfd.physics.condition")}
          value={b.type}
          disabled={fluent}
          onChange={(e) => set({ type: e.target.value as BoundaryType })}
          style={small}
        >
          {BOUNDARY_TYPES.map((tp) => (
            <option key={tp} value={tp} disabled={!fluent && engineLimit(engine, tp, form.physics) !== null}>
              {t(`cad.cfd.physics.bc.${tp}`)}
            </option>
          ))}
        </select>
      </label>
      <span style={hint}>{t(`cad.cfd.physics.bc.${b.type}_help`)}</span>
      {limit ? <Note tone={fluent ? "info" : "warn"}>{t(limit, { zone: zone.name })}</Note> : null}
      {!fluent ? (
        <div className="flex flex-col gap-2">
          {BOUNDARY_VALUES[b.type].filter(k => !form.system?.multiphase || !WALL_THERMAL_VALUES.some(v => v === k)).map((k) =>
            k === "velocity" ? (
              <VectorField key={k} id={`bc-${zone.name}-velocity`} label={t("cad.cfd.physics.velocity")} value={b.velocity} onChange={(v) => setValue("velocity", v)} />
            ) : (
              <NumberField
                key={k}
                id={`bc-${zone.name}-${k}`}
                label={t(`cad.cfd.physics.value.${k}`)}
                unit={k.includes("temperature") ? "K" : k === "mach" ? undefined : k === "heat_flux" ? "W/m²" : k === "heat_transfer_coefficient" ? "W/(m²·K)" : "Pa"}
                value={b[k] as number | null | undefined}
                nullable
                placeholder={k === "total_pressure" || k === "total_temperature" ? t("cad.cfd.physics.required")
                  : b.type === "no_slip_wall" || b.type === "solid_wall" ? "—" : t("cad.cfd.physics.freestreamShort")}
                onChange={(v) => setValue(k, v)}
              />
            ),
          )}
          {form.system?.multiphase && ["velocity_inlet", "pressure_outlet"].includes(b.type) &&
            <NumberField id={`bc-${zone.name}-alpha`} label={t("cad.cfd.vof.boundaryAlpha")} value={b.volume_fraction}
              nullable onChange={v => setValue("volume_fraction", v)} />}
          {custom ? (
            <button type="button" onClick={() => set(null)} className="self-start" style={{ ...button(false), padding: "4px 10px", fontSize: "11px" }}>
              {t("cad.cfd.physics.resetZone", { condition: t(`cad.cfd.physics.bc.${defaultBoundary(zone.kind, form.physics)}`) })}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export interface CfdPhysicsInspectorProps {
  engine: CfdEngine;
  zones: MeshZone[];
  form: CfdCaseForm;
  setForm: SetForm;
  selectedZone: string | null;
  bodyLength: number | null;
  verdict: string | null;
  /** La malla tiene sobre todo tetraedros (el 2.º orden puede no converger). */
  tetMesh: boolean;
  busy?: boolean;
  error?: string | null;
  onReview: () => void;
  meshDirection?: string | number[] | null;
  /** Zonas de celda de la malla (fase 19: región giratoria del MRF). */
  cellZones?: CellZoneInfo[];
}

export function CfdPhysicsInspector({ engine, zones, form, setForm, selectedZone, bodyLength, verdict, tetMesh, busy, error, onReview, meshDirection, cellZones = [] }: CfdPhysicsInspectorProps) {
  const t = useT();
  const fs = freestream(form, bodyLength);
  const warnings = caseWarnings(form, fs, { engine, verdict, tetMesh });
  const issues = formIssues(form, zones, engine, cellZones);
  const zone = zones.find((z) => z.name === selectedZone) ?? null;
  const fluent = engine === "fluent";
  const num = form.numerics;
  const setNum = (patch: Partial<CfdCaseForm["numerics"]>) => setForm((f) => ({ ...f, numerics: { ...f.numerics, ...patch } }));
  const setConv = (patch: Partial<CfdCaseForm["convergence"]>) => setForm((f) => ({ ...f, convergence: { ...f.convergence, ...patch } }));
  return (
    <div className="flex flex-col gap-3" data-testid="cfd-physics-inspector">
      {!fluent && <CfdConditionsPanel form={form} setForm={setForm} meshDirection={meshDirection} />}
      <Block title={t("cad.cfd.physics.zone")}>
        {zone && !fluent && periodicZone(form, zone.name) ? <Note tone="info">{t("cad.cfd.periodic.help")}</Note> : zone ? <ZoneEditor zone={zone} form={form} setForm={setForm} engine={engine} /> : <span style={hint}>{t("cad.cfd.physics.pickZone")}</span>}
      </Block>

      <Block title={t("cad.cfd.physics.freestream")}>
        <div className="flex gap-1" role="radiogroup" aria-label={t("cad.cfd.physics.speedMode")}>
          <Pill on={form.speedMode === "velocity"} onClick={() => setForm((f) => ({ ...f, speedMode: "velocity" }))}>
            {t("cad.cfd.physics.byVelocity")}
          </Pill>
          <Pill on={form.speedMode === "mach"} disabled={!!form.system?.multiphase} onClick={() => setForm((f) => ({ ...f, speedMode: "mach" }))}>
            {t("cad.cfd.physics.byMach")}
          </Pill>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {form.speedMode === "velocity" ? (
            <NumberField id="fs-velocity" label={t("cad.cfd.physics.velocity")} unit="m/s" value={form.velocity} onChange={(v) => setForm((f) => ({ ...f, velocity: v ?? NaN }))} />
          ) : (
            <NumberField id="fs-mach" label="Mach" value={form.mach} onChange={(v) => setForm((f) => ({ ...f, mach: v ?? NaN }))} />
          )}
          <NumberField id="fs-temperature" label={t("cad.cfd.physics.temperature")} unit="K" value={form.temperature} onChange={(v) => setForm((f) => ({ ...f, temperature: v ?? NaN }))} />
          <NumberField id="fs-pressure" label={t("cad.cfd.physics.pressure")} unit="Pa" value={form.pressure} onChange={(v) => setForm((f) => ({ ...f, pressure: v ?? NaN }))} />
          <NumberField
            id="fs-length"
            label={t("cad.cfd.physics.refLength")}
            unit="m"
            value={form.refLength}
            nullable
            placeholder={bodyLength ? `L = ${fmt(bodyLength, 3)}` : t("cad.cfd.physics.auto")}
            onChange={(v) => setForm((f) => ({ ...f, refLength: v }))}
          />
        </div>
        {!form.system?.multiphase && <><dl className="grid grid-cols-2 gap-x-3 gap-y-1" data-testid="cfd-freestream-derived">
          {[
            ["Mach", fmt(fs.mach, 4), "fs-mach-out"],
            ["Re", fs.reynolds === null ? "—" : fmt(fs.reynolds, 3), "fs-re-out"],
            [t("cad.cfd.physics.speed"), `${fmt(fs.velocity, 4)} m/s`, "fs-u-out"],
            ["ρ", `${fmt(fs.density, 4)} kg/m³`, "fs-rho-out"],
            ["μ", `${fmt(fs.mu, 3)} Pa·s`, "fs-mu-out"],
            ["q∞", `${fmt(fs.dynamicPressure, 4)} Pa`, "fs-q-out"],
          ].map(([k, v, id]) => (
            <div key={id} className="flex items-baseline gap-2">
              <dt style={mono(11, "var(--ink-dim)")}>{k}</dt>
              <dd data-testid={id} style={mono(12)}>
                {v}
              </dd>
            </div>
          ))}
        </dl>
        <span style={hint}>{t(form.fluid.viscosity_law === "sutherland" ? "cad.cfd.physics.sutherlandNote" : "cad.cfd.physics.constantMuNote")}</span></>}
      </Block>

      {!fluent ? <Fold title={t("cad.cfd.reference.title")}>
        <CfdReferenceEditor value={{ ...form.reference, area: form.refArea, length: form.refLength }} zones={zones.filter(z => !periodicZone(form, z.name)).map((z) => z.name)} onChange={(reference) => setForm((f) => ({ ...f, reference, refArea: reference.area, refLength: reference.length }))} />
      </Fold> : null}
      <Block title={t("cad.cfd.physics.model")}>
        <div className="flex flex-wrap gap-1">
          {PHYSICS_MODELS.map((m) => {
            const lim = engineModelLimit(engine, m);
            return (
              <Pill key={m} on={form.physics === m} disabled={m === "sa" && (lim !== null || !!form.system?.multiphase)} title={lim ? t(lim) : undefined} onClick={() => setForm((f) => ({ ...f, physics: m }))}>
                {t(`cad.cfd.physics.model_${m}`)}
              </Pill>
            );
          })}
        </div>
        <span style={hint}>{t(`cad.cfd.physics.model_${form.physics}_help`)}</span>
      </Block>

      {!fluent ? <CfdVofPanel form={form} setForm={setForm} /> : null}
      {!fluent && !form.system?.multiphase ? <CfdConductivityPanel form={form} setForm={setForm} /> : null}
      {!fluent && !form.system?.multiphase ? <CfdInductionPanel form={form} setForm={setForm} /> : null}
      {!fluent && !form.system?.multiphase ? <CfdRotationPanel form={form} setForm={setForm} zones={zones} cellZones={cellZones} bodyLength={bodyLength} /> : null}
      {!fluent && !form.system?.multiphase ? <CfdPeriodicPanel form={form} setForm={setForm} zones={zones} /> : null}

      {!fluent ? (
        <Fold title={t("cad.cfd.physics.numerics")}>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span style={hint}>{t("cad.cfd.physics.flux")}</span>
              <select value={num.flux} onChange={(e) => setNum({ flux: e.target.value as typeof num.flux })} style={small}>
                <option value="ausm">AUSM+-up</option>
                <option value="roe" disabled={!!form.system?.multiphase}>Roe</option>
                <option value="rusanov">Rusanov</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span style={hint}>{t("cad.cfd.physics.order")}</span>
              <select value={num.order} onChange={(e) => setNum({ order: Number(e.target.value) as 1 | 2 })} style={small}>
                <option value={1}>{t("cad.cfd.physics.order1")}</option>
                <option value={2}>{t("cad.cfd.physics.order2")}</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span style={hint}>{t("cad.cfd.physics.limiter")}</span>
              <select value={num.limiter} disabled={num.order === 1} onChange={(e) => setNum({ limiter: e.target.value as typeof num.limiter })} style={small}>
                <option value="venkatakrishnan">Venkatakrishnan</option>
                <option value="none">{t("cad.cfd.physics.none")}</option>
              </select>
            </label>
            <NumberField id="num-k" label="K" value={num.venkat_k} disabled={num.order === 1 || num.limiter === "none"} onChange={(v) => setNum({ venkat_k: v ?? NaN })} />
            <label className="flex flex-col gap-1">
              <span style={hint}>{t("cad.cfd.physics.lowMach")}</span>
              <select value={num.preconditioning} onChange={(e) => setNum({ preconditioning: e.target.value as typeof num.preconditioning })} style={small}>
                <option value="auto">{t("cad.cfd.physics.auto")}</option>
                <option value="on">{t("cad.cfd.physics.on")}</option>
                <option value="off">{t("cad.cfd.physics.off")}</option>
              </select>
            </label>
            <label className="flex flex-col gap-1" title={t("cad.cfd.physics.computeHelp")}>
              <span style={hint}>{t("cad.cfd.physics.compute")}</span>
              <select data-testid="cfd-compute" value={form.compute ?? "auto"} onChange={(e) => setForm((f) => ({ ...f, compute: e.target.value as CfdCaseForm["compute"] }))} style={small}>
                <option value="auto">{t("cad.cfd.physics.computeAuto")}</option>
                <option value="numpy">{t("cad.cfd.physics.computeCpu")}</option>
                <option value="torch" disabled={!!form.induction}>{t("cad.cfd.physics.computeGpu")}</option>
              </select>
            </label>
            <label className="col-span-2 flex flex-col gap-1" title={t("cad.cfd.induction.fastHint")}>
              <span style={hint}>{t("cad.cfd.induction.fastTitle")}</span>
              <span style={hint}><input type="checkbox" data-testid="cfd-fast-cpu" checked={(num.jacobian_lag ?? 3) > 1}
                onChange={(e) => setNum(e.target.checked ? { jacobian_lag: 3, krylov: "native" } : { jacobian_lag: 1, krylov: "scipy" })} /> {t("cad.cfd.induction.fast")}</span>
            </label>
            <NumberField id="num-cfl0" label={t("cad.cfd.physics.cflStart")} value={num.cfl_start} onChange={(v) => setNum({ cfl_start: v ?? NaN })} />
            <NumberField id="num-cflmax" label={t("cad.cfd.physics.cflMax")} value={num.cfl_max} onChange={(v) => setNum({ cfl_max: v ?? NaN })} />
            <NumberField id="conv-orders" label={t("cad.cfd.physics.orders")} value={form.convergence.orders} onChange={(v) => setConv({ orders: v ?? NaN })} />
            <NumberField id="conv-maxit" label={t("cad.cfd.physics.maxIterations")} value={form.convergence.max_iterations} step={1} onChange={(v) => setConv({ max_iterations: Math.round(v ?? NaN) })} />
            <NumberField id="snap-keep" label={t("cad.cfd.physics.snapshotKeep")} value={form.snapshotKeep ?? 3} step={1} onChange={(v) => setForm((f) => ({ ...f, snapshotKeep: Math.max(1, Math.min(50, Math.round(v ?? 3))) }))} />
            <NumberField id="conv-force-relative" label={t("cad.cfd.reference.forceRelative")} value={form.convergence.force_relative_tolerance} nullable onChange={(v) => setConv({ force_relative_tolerance: v })} />
            <NumberField id="conv-force-window" label={t("cad.cfd.reference.forceWindow")} value={form.convergence.force_window ?? 50} step={1} onChange={(v) => setConv({ force_window: v ?? 50 })} />
            <label style={hint}>{t("cad.cfd.reference.forceComponents")}<select multiple style={small} value={form.convergence.force_components ?? ["cd", "cl", "cy", "c_roll", "c_pitch", "c_yaw"]} onChange={(e) => setConv({ force_components: [...e.target.selectedOptions].map((o) => o.value) })}>
              {["cd", "cl", "cy", "c_roll", "c_pitch", "c_yaw"].map((k) => <option key={k} value={k}>{k}</option>)}
            </select></label>
            <NumberField
              id="conv-forces"
              label={t("cad.cfd.physics.forceTolerance")}
              value={form.convergence.force_tolerance}
              nullable
              placeholder={t("cad.cfd.physics.none")}
              onChange={(v) => setConv({ force_tolerance: v })}
            />
          </div>
        </Fold>
      ) : null}

      <div className="flex flex-col gap-2" data-testid="cfd-physics-warnings">
        {warnings.map((w) => (
          <Note key={w.code} tone={w.tone} testId={`warn-${w.code}`}>
            {t(`cad.cfd.physics.warn.${w.code}`, w.vars)}
          </Note>
        ))}
        {issues.map((i, k) => (
          <Note key={`${i.key}-${k}`} tone="error" testId="cfd-physics-issue">
            {t(i.key, i.vars)}
          </Note>
        ))}
        {error ? <Note tone="error">{error}</Note> : null}
      </div>

      <button type="button" disabled={busy || issues.length > 0} onClick={onReview} className="flex items-center justify-center gap-2 disabled:opacity-50" style={button(true)} data-testid="cfd-review-run">
        <Play size={14} aria-hidden="true" />
        {t("cad.cfd.physics.reviewRun")}
      </button>
    </div>
  );
}
