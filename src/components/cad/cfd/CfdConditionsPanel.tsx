"use client";
import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useLocale } from "@/lib/i18n";
import { analysisApi, meshDirectionVector, type FlightConditions, type FlightPreview } from "@/lib/cfdAnalysis";
import type { CfdCaseForm } from "@/lib/cfdNative";
import { Block, Note, button, fmt, hint, small } from "./cfdUi";

export function CfdConditionsPanel({ form, setForm, meshDirection }: { form: CfdCaseForm; setForm: Dispatch<SetStateAction<CfdCaseForm>>; meshDirection?: string | number[] | null }) {
  const { locale } = useLocale();
  const tr = (es: string, en: string) => locale === "es" ? es : en;
  const [flight, setFlight] = useState<FlightConditions>(form.flightConditions ?? { model: "ISA-1976", altitude_m: 0, mach: form.mach, alpha_deg: 0, beta_deg: 0, pressure_temperature: "manual" });
  const [preview, setPreview] = useState<{ key: string; data: FlightPreview } | null>(null);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const base = meshDirectionVector(meshDirection);
  const reviewedFlight = { ...flight, ...(base ? { base_direction: base } : {}) };
  const key = JSON.stringify(reviewedFlight);
  const current = preview?.key === key ? preview.data : null;
  const update = (patch: Partial<FlightConditions>) => setFlight(f => ({ ...f, ...patch }));
  const review = async () => {
    const mine = ++sequence.current; setError("");
    try { const data = await analysisApi<FlightPreview>("/conditions/preview", reviewedFlight); if (mine === sequence.current) setPreview({ key, data }); }
    catch (e) { if (mine === sequence.current) setError(String(e)); }
  };
  return <Block title={tr("Nombre y condiciones", "Name and conditions")}>
    <label style={hint}>{tr("Título de la corrida", "Run title")}<input aria-label={tr("Título de la corrida", "Run title")} style={small} maxLength={200} value={form.title ?? ""} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} /></label>
    <details><summary style={hint}>{tr("Condiciones de vuelo · ISA", "Flight conditions · ISA")}</summary>
      <div className="grid grid-cols-2 gap-2 py-2">
        {([['altitude_m', tr('Altitud geopotencial (m)', 'Geopotential altitude (m)')], ['mach', 'Mach'], ['alpha_deg', 'α (°)'], ['beta_deg', 'β (°)']] as const).map(([k, label]) => <label key={k} style={hint}>{label}<input type="number" value={flight[k]} onChange={e => update({ [k]: Number(e.target.value) })} style={small} /></label>)}
      </div>
      <span style={hint}>ISA-1976 · {tr("aire seco · 0–20 km · α y β respecto al flujo de la malla; vertical +Z (o +Y si es vertical)", "dry air · 0–20 km · α and β relative to mesh flow; vertical +Z (or +Y near vertical)")}</span>
      <span style={hint}>{tr("Dirección de la malla", "Mesh direction")}: {base ? base.map(x => fmt(x, 5)).join(", ") : tr("no disponible", "unavailable")}</span>
      <label style={hint}>p, T <select style={small} value={flight.pressure_temperature} onChange={e => update({ pressure_temperature: e.target.value as "manual" | "isa" })}><option value="manual">{tr("Conservar valores manuales", "Keep manual values")}</option><option value="isa">{tr("Sustituir por ISA tras revisión", "Replace with ISA after review")}</option></select></label>
      <button type="button" style={button(false)} disabled={!base} onClick={() => void review()}>{tr("Revisar condiciones derivadas", "Review derived conditions")}</button>
      {current && <div className="flex flex-col gap-2" data-testid="cfd-isa-preview"><span style={hint}>ISA: p {fmt(current.isa_pressure)} Pa · T {fmt(current.isa_temperature)} K · ρ {fmt(current.density)} kg/m³ · U {fmt(current.speed)} m/s</span><span style={hint}>{tr("Dirección", "Direction")}: {current.direction.map(x => fmt(x, 5)).join(", ")}</span>
        {(flight.alpha_deg !== 0 || flight.beta_deg !== 0) && <Note tone="warn">{tr("La dirección resultante difiere de la usada para generar y etiquetar la malla. Revisa el recinto y sus contornos.", "The resulting direction differs from the mesh direction. Review the enclosure and boundaries.")}</Note>}
        <Note tone="info">{flight.pressure_temperature === "manual" ? tr(`Se conservarán p = ${form.pressure} Pa y T = ${form.temperature} K. La velocidad efectiva usará ese estado y el gas del caso.`, `Keeping p = ${form.pressure} Pa and T = ${form.temperature} K. Effective speed uses that state and the case gas.`) : tr(`Se sustituirán los valores manuales p = ${form.pressure} Pa y T = ${form.temperature} K por los de ISA.`, `Replacing manual p = ${form.pressure} Pa and T = ${form.temperature} K with ISA values.`)}</Note>
        <button type="button" style={button(true)} onClick={() => setForm(f => ({ ...f, flightConditions: reviewedFlight, flightDirection: current.direction, speedMode: "mach", mach: flight.mach,
          ...(flight.pressure_temperature === "isa" ? { pressure: current.isa_pressure, temperature: current.isa_temperature } : {}) }))}>{tr("Aplicar condiciones revisadas", "Apply reviewed conditions")}</button>
      </div>}
      {form.flightConditions && <><Note tone="info">{tr("Condiciones aplicadas. Si cambias Mach o p/T ISA, vuelve a revisarlas antes de lanzar.", "Conditions applied. If Mach or ISA p/T changes, review them again before launching.")}</Note><button type="button" onClick={() => setForm(f => ({ ...f, flightConditions: null }))}>{tr("Volver a condiciones manuales", "Return to manual conditions")}</button></>}
      {error && <Note tone="error">{error}</Note>}
    </details>
  </Block>;
}
