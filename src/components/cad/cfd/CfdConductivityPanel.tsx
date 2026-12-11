"use client";
import type { Dispatch, SetStateAction } from "react";
import type { CfdCaseForm, ElectricalConductivitySpec } from "@/lib/cfdNative";
import { DEFAULT_CONDUCTIVITY, fluidConductivityAt } from "@/lib/cfdNative";
import { useT } from "@/lib/i18n";
import { Block, NumberField, button, fmt, hint, mono, small } from "./cfdUi";

type Model = ElectricalConductivitySpec["model"];

/** Propiedad del fluido (MHD): conductividad eléctrica constante, tabla σ(T) o gas débilmente ionizado (Saha). */
export function CfdConductivityPanel({ form, setForm }: { form: CfdCaseForm; setForm: Dispatch<SetStateAction<CfdCaseForm>> }) {
  const t = useT();
  const k = form.fluid.electrical_conductivity ?? null;
  const setK = (next: ElectricalConductivitySpec | null) =>
    setForm(f => ({ ...f, fluid: { ...f.fluid, electrical_conductivity: next },
      // Sin conductividad no hay con qué acoplar la bobina.
      induction: next ? f.induction : null }));
  const patch = (p: Partial<ElectricalConductivitySpec>) => setK({ ...(k ?? DEFAULT_CONDUCTIVITY), ...p });
  const table = k?.table ?? [];
  const setRow = (i: number, col: 0 | 1, v: number | null) =>
    patch({ table: table.map((row, j) => j === i ? (col === 0 ? [v ?? NaN, row[1]] : [row[0], v ?? NaN]) : row) });
  const sigmaInlet = k ? fluidConductivityAt(k, form.temperature) : null;
  return <Block title={t("cad.cfd.induction.fluidTitle")}>
    <label className="flex flex-col gap-1">
      <span style={hint}>{t("cad.cfd.induction.model")}</span>
      <select data-testid="cfd-conductivity-model" style={small} value={k?.model ?? "none"} onChange={e => {
        const model = e.target.value as Model | "none";
        if (model === "none") return setK(null);
        setK({ ...DEFAULT_CONDUCTIVITY, ...(k ?? {}), model,
          ...(model === "constant" ? { value: k?.value ?? 5 } : {}),
          ...(model === "table" ? { table: k?.table?.length ? k.table : [[300, 5], [3000, 5], [6000, 50], [10000, 3000]] } : {}) });
      }}>
        <option value="none">{t("cad.cfd.induction.modelNone")}</option>
        <option value="constant">{t("cad.cfd.induction.modelConstant")}</option>
        <option value="table">{t("cad.cfd.induction.modelTable")}</option>
        <option value="saha">{t("cad.cfd.induction.modelSaha")}</option>
      </select>
    </label>
    {k?.model === "constant" && <NumberField id="conductivity-value" label={t("cad.cfd.induction.value")} unit="S/m"
      value={k.value ?? 0} onChange={v => patch({ value: v ?? NaN })} />}
    {k?.model === "table" && <div className="flex flex-col gap-2" data-testid="cfd-conductivity-table">
      <span style={hint}>{t("cad.cfd.induction.tableHint")}</span>
      {table.map((row, i) => <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-1">
        <NumberField id={`conductivity-T-${i}`} label={i === 0 ? "T" : `T ${i + 1}`} unit="K" value={row[0]} onChange={v => setRow(i, 0, v)} />
        <NumberField id={`conductivity-s-${i}`} label={i === 0 ? "σ" : `σ ${i + 1}`} unit="S/m" value={row[1]} onChange={v => setRow(i, 1, v)} />
        <button type="button" style={button(false)} disabled={table.length <= 2} aria-label={`${t("cad.cfd.induction.removeRow")} ${i + 1}`}
          onClick={() => patch({ table: table.filter((_, j) => j !== i) })}>×</button>
      </div>)}
      <button type="button" style={button(false)} data-testid="cfd-conductivity-add" onClick={() => {
        const last = table[table.length - 1] ?? [300, 1];
        patch({ table: [...table, [last[0] + 1000, last[1]]] });
      }}>{t("cad.cfd.induction.addRow")}</button>
      <label className="flex flex-col gap-1">
        <span style={hint}>{t("cad.cfd.induction.interpolation")}</span>
        <select style={small} value={k.interpolation ?? "log"} onChange={e => patch({ interpolation: e.target.value as "log" | "linear" })}>
          <option value="log">{t("cad.cfd.induction.interpLog")}</option>
          <option value="linear">{t("cad.cfd.induction.interpLinear")}</option>
        </select>
      </label>
    </div>}
    {k?.model === "saha" && <div className="grid grid-cols-2 gap-2" data-testid="cfd-conductivity-saha">
      <NumberField id="conductivity-preion" label={t("cad.cfd.induction.preion")} unit="S/m" value={k.preion ?? 1}
        onChange={v => patch({ preion: v ?? NaN })} />
      <NumberField id="conductivity-ei" label={t("cad.cfd.induction.ionization")} unit="eV" value={k.ionization_eV ?? 14.5}
        onChange={v => patch({ ionization_eV: v ?? NaN })} />
      <NumberField id="conductivity-seed" label={t("cad.cfd.induction.seedFraction")} value={k.seed_fraction ?? 1}
        onChange={v => patch({ seed_fraction: v ?? NaN })} />
      <NumberField id="conductivity-max" label={t("cad.cfd.induction.sigmaMax")} unit="S/m" value={k.sigma_max ?? 3e4}
        onChange={v => patch({ sigma_max: v ?? NaN })} />
    </div>}
    {k && <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
      <dt style={hint}>{t("cad.cfd.induction.sigmaInlet")}</dt>
      <dd data-testid="cfd-conductivity-inlet" style={mono(12)}>{sigmaInlet !== null && Number.isFinite(sigmaInlet) ? `${fmt(sigmaInlet, 4)} S/m` : "—"}</dd>
    </dl>}
    <span style={hint}>{t(k ? `cad.cfd.induction.note_${k.model}` : "cad.cfd.induction.note_none")}</span>
  </Block>;
}
