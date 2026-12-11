"use client";

// CfdRotationPanel — bloque «Rotación» de la pantalla 3 (pantalla 12 «Rotor (MRF)», fase 19,
// `.planning/cfd/CFD-19-DESIGN.md`): modo (sin rotación, pared que gira R1 o región MRF), eje, origen y
// rpm, región giratoria, movimiento de cada pared, paredes del rotor y derivados en vivo. La lógica
// (avisos, bloqueos y petición) está en `lib/cfdRotation.ts`.

import { useState, type Dispatch, type SetStateAction } from "react";
import { freestream, type CfdCaseForm, type MeshZone, type Vec3 } from "@/lib/cfdNative";
import {
  AXIS_PRESETS, axisPreset, defaultRotation, isWallZone, rotationDerived, rotationWarnings, wallMotion,
  type CellZoneInfo, type RotationForm, type RotationMode, type WallMotion,
} from "@/lib/cfdRotation";
import { useT } from "@/lib/i18n";
import { periodicZone } from "@/lib/cfdPeriodic";
import { Fold, Note, NumberField, Pill, fmt, hint, mono, small } from "./cfdUi";

type SetForm = Dispatch<SetStateAction<CfdCaseForm>>;

function Vec({ id, label, unit, value, onChange }: { id: string; label: string; unit?: string; value: Vec3; onChange: (v: Vec3) => void }) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend style={hint}>{label}{unit ? ` [${unit}]` : ""}</legend>
      <div className="grid grid-cols-3 gap-1">
        {(["x", "y", "z"] as const).map((c, i) => (
          <input key={c} id={`${id}-${c}`} aria-label={`${label} ${c}`} type="number" step="any" value={Number.isFinite(value[i]) ? value[i] : ""} style={small}
            onChange={(e) => { const next: Vec3 = [...value]; next[i] = e.target.value === "" ? NaN : Number(e.target.value); onChange(next); }} />
        ))}
      </div>
    </fieldset>
  );
}

export interface CfdRotationPanelProps {
  form: CfdCaseForm;
  setForm: SetForm;
  zones: MeshZone[];
  cellZones: CellZoneInfo[];
  bodyLength: number | null;
}

export function CfdRotationPanel({ form, setForm, zones, cellZones, bodyLength }: CfdRotationPanelProps) {
  const t = useT();
  const rot = form.rotation ?? null;
  const [customAxis, setCustomAxis] = useState(false);
  const set = (patch: Partial<RotationForm>) => setForm((f) => ({ ...f, rotation: f.rotation ? { ...f.rotation, ...patch } : f.rotation }));
  const setMode = (mode: RotationMode | null) =>
    setForm((f) => ({ ...f, rotation: mode === null ? null : { ...(f.rotation ?? defaultRotation(mode)), mode } }));
  const walls = zones.filter(z => isWallZone(z) && !periodicZone(form, z.name));
  const fs = freestream(form, bodyLength);
  const d = rot ? rotationDerived(rot, fs.velocity, fs.sound) : null;
  const warnings = rot && d ? rotationWarnings(rot, d, form.physics, cellZones) : [];
  const preset = rot ? axisPreset(rot.axis) : null;
  const toggle = (list: string[], name: string) => (list.includes(name) ? list.filter((x) => x !== name) : [...list, name]);
  return (
    <Fold title={t("cad.cfd.rotation.title")} open={Boolean(rot)}>
      <div className="flex flex-col gap-3" data-testid="cfd-rotation-panel">
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t("cad.cfd.rotation.mode")}>
          <Pill on={!rot} onClick={() => setMode(null)}>{t("cad.cfd.rotation.mode_none")}</Pill>
          <Pill on={rot?.mode === "wall"} onClick={() => setMode("wall")}>{t("cad.cfd.rotation.mode_wall")}</Pill>
          <Pill on={rot?.mode === "mrf"} onClick={() => setMode("mrf")}>{t("cad.cfd.rotation.mode_mrf")}</Pill>
        </div>
        <span style={hint}>{t(`cad.cfd.rotation.mode_${rot?.mode ?? "none"}_help`)}</span>
        {rot && d ? (
          <>
            <div className="flex flex-wrap gap-1" role="group" aria-label={t("cad.cfd.rotation.axis")}>
              {Object.entries(AXIS_PRESETS).map(([k, v]) => (
                <Pill key={k} on={!customAxis && preset === k} onClick={() => { setCustomAxis(false); set({ axis: [...v] as Vec3 }); }}>{k}</Pill>
              ))}
              <Pill on={customAxis || preset === null} onClick={() => setCustomAxis(true)}>{t("cad.cfd.rotation.axisCustom")}</Pill>
            </div>
            {customAxis || preset === null ? <Vec id="rot-axis" label={t("cad.cfd.rotation.axisCustom")} value={rot.axis} onChange={(axis) => set({ axis })} /> : null}
            <Vec id="rot-origin" label={t("cad.cfd.rotation.origin")} unit="m" value={rot.origin} onChange={(origin) => set({ origin })} />
            <NumberField id="rot-rpm" label={t("cad.cfd.rotation.rpm")} unit="rpm" value={rot.rpm} onChange={(v) => set({ rpm: v ?? NaN })} />
            <span style={mono(11)} data-testid="cfd-rotation-omega">
              {t("cad.cfd.rotation.omega")} = {fmt(d.omega, 4)} rad/s · {t("cad.cfd.rotation.n")} = {fmt(d.n, 4)} rev/s
            </span>
            <span style={hint}>{t("cad.cfd.rotation.rightHand")}</span>

            {rot.mode === "mrf" ? (
              <fieldset className="flex flex-col gap-1">
                <legend style={hint}>{t("cad.cfd.rotation.region")}</legend>
                <span style={hint}>{t("cad.cfd.rotation.regionHelp")}</span>
                {cellZones.length === 0 ? <Note tone="warn">{t("cad.cfd.rotation.noCellZones")}</Note> : null}
                {cellZones.map((c) => (
                  <label key={c.name} className="flex items-center gap-2" style={mono(11.5)}>
                    <input type="checkbox" checked={rot.rotatingCellZones.includes(c.name)}
                      onChange={() => set({ rotatingCellZones: toggle(rot.rotatingCellZones, c.name) })} />
                    {c.name} <span style={{ color: "var(--ink-dim)" }}>{c.cells ? t("cad.cfd.rotation.cells", { n: c.cells.toLocaleString() }) : ""}</span>
                  </label>
                ))}
                <span style={hint}>{t("cad.cfd.rotation.interfaceNote")}</span>
              </fieldset>
            ) : null}

            <fieldset className="flex flex-col gap-1">
              <legend style={hint}>{t("cad.cfd.rotation.walls")}</legend>
              <span style={hint}>{t("cad.cfd.rotation.wallsHelp")}</span>
              {walls.map((z) => {
                const m = wallMotion(rot, z.name);
                const options: WallMotion[] = rot.mode === "mrf" ? ["region", "rotor", "absolute"] : ["absolute", "rotor"];
                return (
                  <label key={z.name} className="flex items-center justify-between gap-2" style={mono(11.5)}>
                    {z.name}
                    <select aria-label={`${t("cad.cfd.rotation.walls")} ${z.name}`} value={m} style={small}
                      onChange={(e) => {
                        const next = { ...rot.walls };
                        const v = e.target.value as WallMotion;
                        if (v === (rot.mode === "mrf" ? "region" : "absolute")) delete next[z.name];
                        else next[z.name] = v;
                        set({ walls: next });
                      }}>
                      {options.map((o) => <option key={o} value={o}>{t(`cad.cfd.rotation.motion_${o}`)}</option>)}
                    </select>
                  </label>
                );
              })}
            </fieldset>

            <fieldset className="flex flex-col gap-1">
              <legend style={hint}>{t("cad.cfd.rotation.rotor")}</legend>
              <span style={hint}>{t("cad.cfd.rotation.rotorHelp")}</span>
              {walls.map((z) => (
                <label key={z.name} className="flex items-center gap-2" style={mono(11.5)}>
                  <input type="checkbox" checked={rot.rotorZones.includes(z.name)} onChange={() => set({ rotorZones: toggle(rot.rotorZones, z.name) })} />
                  {z.name}
                </label>
              ))}
              <NumberField id="rot-diameter" label={t("cad.cfd.rotation.diameter")} unit="m" value={rot.diameter} nullable
                placeholder={t("cad.cfd.rotation.diameterAuto")} onChange={(v) => set({ diameter: v })} />
              <label className="flex items-center gap-2" style={hint}>
                <input type="checkbox" checked={rot.thrustDirection !== null} onChange={(e) => set({ thrustDirection: e.target.checked ? [...rot.axis] : null })} />
                {t("cad.cfd.rotation.thrust")}
              </label>
              {rot.thrustDirection ? <Vec id="rot-thrust" label={t("cad.cfd.rotation.thrust")} value={rot.thrustDirection} onChange={(thrustDirection) => set({ thrustDirection })} /> : <span style={hint}>{t("cad.cfd.rotation.thrustAuto")}</span>}
            </fieldset>

            <dl className="grid grid-cols-2 gap-x-3 gap-y-1" data-testid="cfd-rotation-derived">
              {[
                [t("cad.cfd.rotation.tipSpeed"), d.tipSpeed === null ? t("cad.cfd.rotation.needDiameter") : `${fmt(d.tipSpeed, 4)} m/s`],
                [t("cad.cfd.rotation.tipMach"), d.tipMach === null ? t("cad.cfd.rotation.needDiameter") : fmt(d.tipMach, 3)],
                [t("cad.cfd.rotation.advance"), d.static ? t("cad.cfd.rotation.static") : d.advance === null ? t("cad.cfd.rotation.needDiameter") : fmt(d.advance, 3)],
              ].map(([k, v]) => (
                <div key={k} className="flex items-baseline gap-2"><dt style={mono(11, "var(--ink-dim)")}>{k}</dt><dd style={mono(12)}>{v}</dd></div>
              ))}
            </dl>
            {rot.mode === "mrf" ? <><Note tone="info">{t("cad.cfd.rotation.frozen")}</Note>
            <span style={hint}>{t("cad.cfd.rotation.formulation")}</span></> : null}
            {warnings.map((w) => <Note key={w.key} tone="warn" testId="cfd-rotation-warning">{t(w.key, w.vars)}</Note>)}
          </>
        ) : null}
      </div>
    </Fold>
  );
}
