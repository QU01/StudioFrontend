"use client";

import type { ReferenceSpec } from "@/lib/cfdNative";
import { useT } from "@/lib/i18n";
import { NumberField, hint, small } from "./cfdUi";

export function CfdReferenceEditor({ value, onChange, zones }: { value: ReferenceSpec; onChange: (v: ReferenceSpec) => void; zones: string[] }) {
  const t = useT();
  const set = (patch: Partial<ReferenceSpec>) => onChange({ ...value, ...patch });
  return <div className="flex flex-col gap-2" data-testid="cfd-reference-editor">
    <label style={hint}>{t("cad.cfd.reference.axes")}
      <select style={small} value={value.axes ?? "wind"} onChange={(e) => set({ axes: e.target.value as "wind" | "body" })}>
        <option value="wind">{t("cad.cfd.reference.wind")}</option><option value="body">{t("cad.cfd.reference.body")}</option>
      </select>
    </label>
    <div className="grid grid-cols-2 gap-2">
      {(["area", "length", "pitch_length", "roll_length", "yaw_length"] as const).map((k) => <NumberField key={k} id={`reference-${k}`} label={t(`cad.cfd.reference.${k}`)} unit={k === "area" ? "m²" : "m"} value={value[k]} nullable placeholder={t("cad.cfd.physics.auto")} onChange={(v) => set({ [k]: v })} />)}
    </div>
    {(["vertical", "drag_direction", "lift_direction", "side_direction", "moment_center"] as const).map((k) => {
      const vector = value[k] ?? (k === "vertical" ? [0, 0, 1] : k === "moment_center" ? [0, 0, 0] : null);
      return <fieldset key={k}><legend style={hint}>{t(`cad.cfd.reference.${k}`)}</legend><div className="flex gap-1">
        {[0, 1, 2].map((i) => <input key={i} type="number" step="any" aria-label={`${t(`cad.cfd.reference.${k}`)} ${"xyz"[i]}`} style={{ ...small, width: "30%" }} value={vector?.[i] ?? ""} placeholder="auto" onChange={(e) => {
          if (e.target.value === "" && k !== "vertical" && k !== "moment_center") { set({ [k]: null }); return; }
          const next = [...(vector ?? [0, 0, 0])]; next[i] = Number(e.target.value); set({ [k]: next });
        }} />)}
      </div></fieldset>;
    })}
    <label style={hint}>{t("cad.cfd.reference.zones")}
      <select multiple style={small} value={value.zones ?? []} onChange={(e) => { const names = [...e.target.selectedOptions].map((o) => o.value); set({ zones: names.length ? names : null }); }}>
        {zones.map((z) => <option key={z} value={z}>{z}</option>)}
      </select>
    </label>
    <span style={hint}>{t("cad.cfd.reference.convention")}</span>
  </div>;
}
