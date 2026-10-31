"use client";
import type { Dispatch, SetStateAction } from "react";
import type { CfdCaseForm, CfdMultiphaseSpec, CfdSystemSpec, VofInitialPatch } from "@/lib/cfdNative";
import { useT } from "@/lib/i18n";
import { Block, NumberField, button, hint, small } from "./cfdUi";

export function CfdVofPanel({ form, setForm }: { form: CfdCaseForm; setForm: Dispatch<SetStateAction<CfdCaseForm>> }) {
  const t = useT();
  const system = form.system, mp = system?.multiphase;
  const setMp = (patch: Partial<CfdMultiphaseSpec>) => setForm(f => ({ ...f,
    system: { ...f.system!, multiphase: { ...f.system!.multiphase!, ...patch } } }));
  const physical = system?.time?.physical;
  const setTime = (patch: Partial<NonNullable<NonNullable<CfdSystemSpec["time"]>["physical"]>>) =>
    setForm(f => ({ ...f, system: { ...f.system!, time: { mode: "transient",
      physical: { ...f.system!.time!.physical!, ...patch, order: 1 } } } }));
  const vector = (id: string, label: string, value: number[] | null | undefined, unit: string,
    onChange: (v: number[]) => void) => <fieldset><legend style={hint}>{label}</legend>
      <div className="grid grid-cols-3 gap-1">{["x", "y", "z"].map((axis, i) =>
        <NumberField key={axis} id={`${id}-${axis}`} label={`${label} ${axis}`} unit={unit}
          value={value?.[i] ?? 0} onChange={n => { const next = [...(value ?? [0, 0, 0])]; next[i] = n ?? NaN; onChange(next); }} />)}
      </div></fieldset>;
  const updatePatch = (i: number, patch: Partial<VofInitialPatch>) =>
    setMp({ initial: mp!.initial!.map((p, j) => j === i ? { ...p, ...patch } : p) });
  return <Block title={t("cad.cfd.vof.title")}>
    <label style={hint}><input type="checkbox" checked={!!mp} onChange={e => setForm(f => {
      if (!e.target.checked) return { ...f, system: null };
      return { ...f, physics: f.physics === "sa" ? "euler" : f.physics, speedMode: "velocity", velocity: 0,
        temperature: 293.15, numerics: { ...f.numerics, flux: "ausm" }, rotation: null, periodic: [],
        system: { regions: [{ id: "fluid", material: "water" }],
          materials: [{ id: "water", catalog: "water" }, { id: "air", catalog: "air" }],
          multiphase: { phases: ["water", "air"], gravity: [0, -9.81, 0], surface_tension: 0,
            background_alpha: 0, initial: [], compression: 1, reference_point: [0, 0, 0] },
          time: { mode: "transient", physical: { end_time: 0.1, dt: 0.001, order: 1,
            inner_orders: 3, inner_max_iterations: 80, save_every: 1 } } } };
    })} /> {t("cad.cfd.vof.enable")}</label>
    {mp && <div className="flex flex-col gap-3" data-testid="cfd-vof-setup">
      <span style={hint}>{t("cad.cfd.vof.setupHint")}</span>
      <div className="grid grid-cols-2 gap-2">{mp.phases.map((phase, i) => <label key={i} style={hint}>
        {t(i === 0 ? "cad.cfd.vof.phase1" : "cad.cfd.vof.phase2")}
        <select aria-label={t(i === 0 ? "cad.cfd.vof.phase1" : "cad.cfd.vof.phase2")} value={phase} style={small}
          onChange={e => setMp({ phases: mp.phases.map((p, j) => i === j ? e.target.value : p) })}>
          {!['water', 'air'].includes(phase) && <option value={phase}>{phase}</option>}
          <option value="water">{t("cad.cfd.vof.water")}</option><option value="air">{t("cad.cfd.vof.air")}</option>
        </select></label>)}</div>
      {vector("vof-gravity", t("cad.cfd.vof.gravity"), mp.gravity, "m/s²", gravity => setMp({ gravity }))}
      {vector("vof-reference", t("cad.cfd.vof.referencePoint"), mp.reference_point, "m", reference_point => setMp({ reference_point }))}
      <NumberField id="vof-sigma" label={t("cad.cfd.vof.sigma")} unit="N/m" value={mp.surface_tension ?? 0}
        onChange={v => setMp({ surface_tension: v ?? NaN })} />
      <NumberField id="vof-background" label={t("cad.cfd.vof.background")} value={mp.background_alpha ?? 0}
        onChange={v => setMp({ background_alpha: v ?? NaN })} />
      {(mp.initial ?? []).map((p, i) => <fieldset key={i} className="flex flex-col gap-2 rounded border border-[var(--surface-3)] p-2">
        <legend style={hint}>{t("cad.cfd.vof.initialRegion")} {i + 1}</legend>
        <label style={hint}>{t("cad.cfd.vof.shape")}<select style={small} aria-label={`${t("cad.cfd.vof.shape")} ${i + 1}`}
          value={p.shape} onChange={e => {
            const shape = e.target.value as VofInitialPatch["shape"];
            const next: VofInitialPatch = { shape, alpha: p.alpha ?? 1, ...(shape === "box" ? { min: [0, 0, 0], max: [.01, .01, .01] }
              : shape === "half_space" ? { point: [0, .01, 0], normal: [0, 1, 0] }
              : { center: [0, 0, 0], radius: .002, ...(shape === "cylinder" ? { axis: [0, 0, 1] } : {}) }) };
            setMp({ initial: mp.initial!.map((q, j) => j === i ? next : q) });
          }}>
          {(["box", "half_space", "sphere", "cylinder"] as const).map(s => <option key={s} value={s}>{t(`cad.cfd.vof.shape_${s}`)}</option>)}
        </select></label>
        <NumberField id={`vof-patch-${i}-alpha`} label={t("cad.cfd.vof.regionAlpha")} value={p.alpha ?? 1}
          onChange={v => updatePatch(i, { alpha: v ?? NaN })} />
        {(p.shape === "box" ? ["min", "max"] : p.shape === "half_space" ? ["point", "normal"]
          : p.shape === "cylinder" ? ["center", "axis"] : ["center"]).map(key =>
          <div key={key}>{vector(`vof-patch-${i}-${key}`, t(`cad.cfd.vof.coord_${key}`), p[key as keyof VofInitialPatch] as number[],
            key === "normal" || key === "axis" ? "" : "m", value => updatePatch(i, { [key]: value }))}</div>)}
        {(p.shape === "sphere" || p.shape === "cylinder") && <NumberField id={`vof-patch-${i}-radius`}
          label={t("cad.cfd.vof.radius")} unit="m" value={p.radius} onChange={v => updatePatch(i, { radius: v })} />}
        <button type="button" style={button(false)} onClick={() => setMp({ initial: mp.initial!.filter((_, j) => j !== i) })}>{t("cad.cfd.vof.removeRegion")}</button>
      </fieldset>)}
      <button type="button" style={button(false)} onClick={() => setMp({ initial: [...(mp.initial ?? []),
        { shape: "box", alpha: 1, min: [0, 0, 0], max: [.01, .01, .01] }] })}>{t("cad.cfd.vof.addRegion")}</button>
      <span style={hint}>{t("cad.cfd.vof.physicalTime")}</span>
      <div className="grid grid-cols-2 gap-2">
        <NumberField id="vof-end" label={t("cad.cfd.vof.endTime")} unit="s" value={physical?.end_time}
          onChange={v => setTime({ end_time: v ?? NaN })} />
        <NumberField id="vof-dt" label={t("cad.cfd.vof.dt")} unit="s" value={physical?.dt}
          onChange={v => setTime({ dt: v ?? NaN, cfl: null, steps_per_revolution: null })} />
        <NumberField id="vof-inner-orders" label={t("cad.cfd.vof.innerOrders")} value={physical?.inner_orders ?? 3}
          onChange={v => setTime({ inner_orders: v ?? NaN })} />
        <NumberField id="vof-inner-max" label={t("cad.cfd.vof.innerIterations")} value={physical?.inner_max_iterations ?? 80}
          onChange={v => setTime({ inner_max_iterations: v ?? NaN })} />
        <NumberField id="vof-save" label={t("cad.cfd.vof.saveEvery")} value={physical?.save_every ?? 1}
          onChange={v => setTime({ save_every: v ?? NaN })} />
      </div>
    </div>}
  </Block>;
}
