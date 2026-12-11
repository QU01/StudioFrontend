"use client";

import type { Dispatch, SetStateAction } from "react";
import type { CfdCaseForm, MeshZone, NativeReport, Vec3 } from "@/lib/cfdNative";
import { updatePeriodic, type RotationalPeriodicSpec } from "@/lib/cfdPeriodic";
import { useT } from "@/lib/i18n";
import { Block, Fold, Note, NumberField, button, fmt, hint, mono, small } from "./cfdUi";

function Vector({ label, value, onChange }: { label: string; value: Vec3; onChange: (value: Vec3) => void }) {
  return <fieldset className="flex flex-col gap-1"><legend style={hint}>{label}</legend><div className="grid grid-cols-3 gap-1">
    {(["x", "y", "z"] as const).map((c, i) => <input key={c} aria-label={`${label} ${c}`} type="number" step="any" style={small}
      value={Number.isFinite(value[i]) ? value[i] : ""} onChange={e => { const v: Vec3 = [...value]; v[i] = e.target.value === "" ? NaN : Number(e.target.value); onChange(v); }} />)}
  </div></fieldset>;
}

export function CfdPeriodicPanel({ form, setForm, zones }: { form: CfdCaseForm; setForm: Dispatch<SetStateAction<CfdCaseForm>>; zones: MeshZone[] }) {
  const t = useT();
  const pairs = form.periodic ?? [];
  const set = (id: string, patch: Partial<RotationalPeriodicSpec>) => setForm(f => updatePeriodic(f,
    (f.periodic ?? []).map(p => p.id === id ? { ...p, ...patch } : p)));
  const add = () => setForm(f => {
    const list = f.periodic ?? [], used = new Set(list.flatMap(p => p.zones));
    const available = zones.filter(z => !used.has(z.name) && ["periodic", "patch", "symmetry", "interface"].includes(z.kind));
    let i = 1; while (list.some(p => p.id === `pitch-${i}`)) i++;
    return updatePeriodic(f, [...list, { id: `pitch-${i}`, zones: [available[0]?.name ?? "", available[1]?.name ?? ""],
      axis: [...(f.rotation?.axis ?? [1, 0, 0])] as Vec3, origin: [...(f.rotation?.origin ?? [0, 0, 0])] as Vec3, angle_deg: 90 }]);
  });
  return <Fold title={t("cad.cfd.periodic.title")} open={pairs.length > 0}>
    <div data-testid="cfd-periodic-panel" className="flex flex-col gap-3">
      <span style={hint}>{t("cad.cfd.periodic.help")}</span>
      <span style={hint}>{t("cad.cfd.periodic.mesh")}</span>
      {pairs.map(p => <fieldset key={p.id} className="flex flex-col gap-2 rounded border p-2" style={{ borderColor: "var(--surface-3)" }}>
        <legend style={mono(12)}>{p.id}</legend>
        {([0, 1] as const).map(side => <label key={side} className="flex flex-col gap-1" style={hint}>
          {t(`cad.cfd.periodic.zone${side === 0 ? "A" : "B"}`)}
          <select aria-label={`${p.id} ${t(`cad.cfd.periodic.zone${side === 0 ? "A" : "B"}`)}`} style={small} value={p.zones[side]}
            onChange={e => { const next: [string, string] = [...p.zones]; next[side] = e.target.value; set(p.id, { zones: next }); }}>
            <option value="">{t("cad.cfd.periodic.choose")}</option>
            {zones.map(z => <option key={z.name} value={z.name}>{z.name}</option>)}
          </select>
        </label>)}
        <Vector label={`${p.id} · ${t("cad.cfd.periodic.axis")}`} value={p.axis} onChange={axis => set(p.id, { axis })} />
        <Vector label={`${p.id} · ${t("cad.cfd.periodic.origin")} [m]`} value={p.origin} onChange={origin => set(p.id, { origin })} />
        <NumberField id={`${p.id}-n`} label={t("cad.cfd.periodic.blades")} value={p.angle_deg ? 360 / Math.abs(p.angle_deg) : null} step={1}
          onChange={v => set(p.id, { angle_deg: v && Number.isInteger(v) && v >= 2 && v <= 10000 ? Math.sign(p.angle_deg || 1) * 360 / v : NaN })} />
        <NumberField id={`${p.id}-angle`} label={t("cad.cfd.periodic.pitch")} unit="°" value={p.angle_deg} onChange={v => set(p.id, { angle_deg: v ?? NaN })} />
        <button type="button" style={button(false)} onClick={() => setForm(f => updatePeriodic(f, (f.periodic ?? []).filter(x => x.id !== p.id)))}>{t("cad.cfd.periodic.remove")}</button>
      </fieldset>)}
      <button type="button" style={button(false)} onClick={add}>{t("cad.cfd.periodic.add")}</button>
      {pairs.length ? <Note tone="info">{t("cad.cfd.periodic.loads")}</Note> : null}
    </div>
  </Fold>;
}

export function CfdPeriodicResults({ report }: { report: NativeReport }) {
  const t = useT();
  const pairs = report.system?.periodic ?? [];
  if (!pairs.length) return null;
  return <Block title={t("cad.cfd.periodic.title")}><div data-testid="cfd-periodic-results" className="flex flex-col gap-2">
    {pairs.map(p => <section key={p.id} className="flex flex-col gap-1">
      <span style={mono(12)}>{t("cad.cfd.periodic.summary", { id: p.id, a: p.zones[0], b: p.zones[1], angle: fmt(p.angle_deg, 6), n: p.sectors })}</span>
      <span style={hint}>{t("cad.cfd.periodic.matched", { n: p.pairs })}</span>
      <span style={hint}>{t("cad.cfd.periodic.pairingGap", { value: fmt(p.max_node_gap_rel, 4) })}</span>
      {(report.system?.periodic_balances ?? []).filter(b => b.id === p.id).map(b => <span key={b.id} style={hint}>{t("cad.cfd.periodic.defect", { value: fmt(b.max_rotated_flux_defect_rel, 4) })}</span>)}
    </section>)}
    <Note tone="info">{t("cad.cfd.periodic.loads")}</Note>
  </div></Block>;
}
