"use client";
import type { Dispatch, SetStateAction } from "react";
import type { CfdCaseForm, CfdInductionSpec } from "@/lib/cfdNative";
import { DEFAULT_CONDUCTIVITY, DEFAULT_INDUCTION, coldSkinRatio } from "@/lib/cfdNative";
import { useT } from "@/lib/i18n";
import { Block, NumberField, fmt, hint, mono } from "./cfdUi";

/** Bloque M (MHD): bobina de inducción exterior que calienta el gas (calor de Joule y fuerza de Lorentz). */
export function CfdInductionPanel({ form, setForm }: { form: CfdCaseForm; setForm: Dispatch<SetStateAction<CfdCaseForm>> }) {
  const t = useT();
  const ind = form.induction ?? null;
  const set = (patch: Partial<CfdInductionSpec>) =>
    setForm(f => ({ ...f, induction: { ...(f.induction ?? DEFAULT_INDUCTION), ...patch } }));
  const setCoil = (patch: Partial<CfdInductionSpec["coil"]>) => set({ coil: { ...(ind ?? DEFAULT_INDUCTION).coil, ...patch } });
  const vector = (id: string, label: string, value: number[], unit: string, onChange: (v: number[]) => void) =>
    <fieldset><legend style={hint}>{label}</legend>
      <div className="grid grid-cols-3 gap-1">{["x", "y", "z"].map((axis, i) =>
        <NumberField key={axis} id={`${id}-${axis}`} label={`${label} ${axis}`} unit={unit} value={value[i] ?? 0}
          onChange={n => { const next = [...value]; next[i] = n ?? NaN; onChange(next); }} />)}
      </div></fieldset>;
  const ratio = ind ? coldSkinRatio(ind, form.fluid.electrical_conductivity ?? null, form.temperature) : null;
  return <Block title={t("cad.cfd.induction.title")}>
    <label style={hint}><input type="checkbox" data-testid="cfd-induction-enable" checked={!!ind}
      onChange={e => setForm(f => ({ ...f, induction: e.target.checked ? { ...DEFAULT_INDUCTION } : null,
        // La bobina acopla con la conductividad del fluido: si no tiene, se le da una constante de partida.
        fluid: e.target.checked && !f.fluid.electrical_conductivity
          ? { ...f.fluid, electrical_conductivity: { ...DEFAULT_CONDUCTIVITY } } : f.fluid,
        // La inducción sólo corre en CPU: la GPU no lleva esta fuente.
        compute: e.target.checked && f.compute === "torch" ? "auto" : f.compute }))} /> {t("cad.cfd.induction.enable")}</label>
    {ind && <div className="flex flex-col gap-3" data-testid="cfd-induction-setup">
      <span style={hint}>{t("cad.cfd.induction.setupHint")}</span>
      <div className="grid grid-cols-2 gap-2">
        <NumberField id="induction-current" label={t("cad.cfd.induction.current")} unit="A" value={ind.current}
          onChange={v => set({ current: v ?? NaN })} />
        <NumberField id="induction-frequency" label={t("cad.cfd.induction.frequency")} unit="Hz" value={ind.frequency}
          onChange={v => set({ frequency: v ?? NaN })} />
        <NumberField id="induction-radius" label={t("cad.cfd.induction.ductRadius")} unit="m" value={ind.duct_radius}
          onChange={v => set({ duct_radius: v ?? NaN })} />
      </div>
      <span style={hint}>{t("cad.cfd.induction.coil")}</span>
      <div className="grid grid-cols-2 gap-2">
        <NumberField id="induction-turns" label={t("cad.cfd.induction.turns")} value={ind.coil.turns}
          onChange={v => setCoil({ turns: v ?? NaN })} />
        <NumberField id="induction-coil-radius" label={t("cad.cfd.induction.coilRadius")} unit="m" value={ind.coil.radius}
          onChange={v => setCoil({ radius: v ?? NaN })} />
        <NumberField id="induction-coil-length" label={t("cad.cfd.induction.coilLength")} unit="m" value={ind.coil.length}
          onChange={v => setCoil({ length: v ?? NaN })} />
        <NumberField id="induction-coil-center" label={t("cad.cfd.induction.coilCenter")} unit="m" value={ind.coil.center}
          onChange={v => setCoil({ center: v ?? NaN })} />
        <NumberField id="induction-wire" label={t("cad.cfd.induction.wireDiameter")} unit="m" value={ind.coil.wire_diameter ?? 0.004}
          onChange={v => setCoil({ wire_diameter: v ?? NaN })} />
      </div>
      <span style={hint}>{t("cad.cfd.induction.axis")}</span>
      {vector("induction-origin", t("cad.cfd.induction.axisOrigin"), ind.axis_origin ?? [0, 0, 0], "m", axis_origin => set({ axis_origin }))}
      {vector("induction-direction", t("cad.cfd.induction.axisDirection"), ind.axis_direction ?? [1, 0, 0], "", axis_direction => set({ axis_direction }))}
      <label style={hint}><input type="checkbox" checked={!!ind.lorentz_force}
        onChange={e => set({ lorentz_force: e.target.checked })} /> {t("cad.cfd.induction.lorentz")}</label>
      <label style={hint}><input type="checkbox" checked={!!ind.implicit_feedback}
        onChange={e => set({ implicit_feedback: e.target.checked })} /> {t("cad.cfd.induction.implicit")}</label>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1" data-testid="cfd-induction-derived">
        <dt style={hint}>{t("cad.cfd.induction.skinRatio")}</dt>
        <dd data-testid="cfd-induction-skin" style={mono(12)}>{ratio !== null && Number.isFinite(ratio) ? fmt(ratio, 3) : "—"}</dd>
      </dl>
      <span style={hint}>{t("cad.cfd.induction.skinHint")}</span>
      <span style={hint}>{t("cad.cfd.induction.usesFluid")}</span>
    </div>}
  </Block>;
}
