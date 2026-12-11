"use client";

// Isosuperficies y filtros por umbral (plan CFD nativo, 17.1) y su barrido de valores (17.3), en la
// pestaña Análisis del inspector de resultados.
//
// Cada extracción se define con un campo de volumen que la admita (del catálogo, también los de
// gradiente de la 17.2) y se colorea con el campo de volumen vigente, así que comparte capa y escala
// con los cortes. La ficha muestra lo que declara el backend: muestreo, celdas, área o volumen y, en
// un campo de gradiente, su método, su tratamiento de contorno y las celdas enmascaradas. El barrido
// recorre valores del campo entre los extremos de la corrida. No es una animación temporal.

import { useState } from "react";
import { Loader2, Play, Plus, Square, Trash2 } from "lucide-react";
import { prettyUnit, type FieldComponent } from "@/lib/cfdFields";
import { MAX_EXTRACTS, extractReady, type ExtractDef } from "@/lib/cfdExtracts";
import { useLocale, useT } from "@/lib/i18n";
import { Note, NumberField, Pill, button, fmt, hint, mono, pct, small } from "./cfdUi";
import { fieldLabel } from "./CfdResultsInspector";
import type { CfdResultsView, ExtractState } from "./useCfdResultsView";

export function CfdExtractsPanel({ view }: { view: CfdResultsView }) {
  const t = useT();
  const { locale } = useLocale();
  const tr = (es: string, en: string) => (locale === "es" ? es : en);
  const [steps, setSteps] = useState(12);
  if (!view.volumeEnabled) return <Note tone="info">{tr("Las isosuperficies y umbrales usan la solución final: no están disponibles sobre una instantánea parcial.", "Isosurfaces and thresholds use the final solution: not available on a partial snapshot.")}</Note>;
  const full = view.extracts.length >= MAX_EXTRACTS;
  return (
    <div className="flex flex-col gap-2" data-testid="cfd-extracts">
      <span style={hint}>
        {tr("Definidas por cualquier campo de volumen; coloreadas con el campo de volumen elegido (misma escala que los cortes).",
          "Defined by any volume field; colored with the chosen volume field (same scale as the slices).")}
      </span>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={full} onClick={() => view.addExtract("isosurface")} className="flex items-center gap-1 disabled:opacity-50" style={{ ...button(false), padding: "4px 10px" }} data-testid="cfd-add-isosurface">
          <Plus size={12} aria-hidden="true" /> {tr("Isosuperficie", "Isosurface")}
        </button>
        <button type="button" disabled={full} onClick={() => view.addExtract("threshold")} className="flex items-center gap-1 disabled:opacity-50" style={{ ...button(false), padding: "4px 10px" }} data-testid="cfd-add-threshold">
          <Plus size={12} aria-hidden="true" /> {tr("Umbral", "Threshold")}
        </button>
      </div>
      {view.extracts.map((d) => (
        <ExtractCard key={d.id} d={d} st={view.extractStates[d.id]} view={view} steps={steps} setSteps={setSteps} tr={tr} t={t} />
      ))}
    </div>
  );
}

function ExtractCard({ d, st, view, steps, setSteps, tr, t }: {
  d: ExtractDef;
  st: ExtractState | undefined;
  view: CfdResultsView;
  steps: number;
  setSteps: (n: number) => void;
  tr: (es: string, en: string) => string;
  t: ReturnType<typeof useT>;
}) {
  const fields = (view.catalog?.fields ?? []).filter((f) => f.association === "cell" && f.operations.includes(d.kind));
  const f = fields.find((x) => x.id === d.field.id) ?? null;
  const unit = prettyUnit(f?.unit ?? "");
  const sweeping = view.isoSweep?.id === d.id;
  const s = st?.summary ?? null;
  const ready = extractReady(d) && !!st?.supported;
  return (
    <article className="flex flex-col gap-2 rounded-md p-2" style={{ border: "1px solid rgba(255,255,255,0.08)" }} data-testid={`cfd-extract-${d.id}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span style={mono(11, "var(--electric)")}>{d.kind === "isosurface" ? tr("Isosuperficie", "Isosurface") : tr("Umbral", "Threshold")}</span>
        <input aria-label={tr("Nombre", "Name")} value={d.name} placeholder={d.id} maxLength={60} onChange={(e) => view.updateExtract(d.id, { name: e.target.value })} className="min-w-0 flex-1" style={small} />
        <Pill on={d.visible} onClick={() => view.updateExtract(d.id, { visible: !d.visible })} title={tr("Visible", "Visible")}>{tr("visible", "visible")}</Pill>
        <button type="button" aria-label={tr("Quitar", "Remove")} onClick={() => view.removeExtract(d.id)} style={mono(11, "var(--ink-muted)")}>
          <Trash2 size={12} aria-hidden="true" />
        </button>
      </div>
      <label className="flex flex-wrap items-center gap-2" style={mono(11, "var(--ink-muted)")}>
        {tr("Campo", "Field")}
        <select value={d.field.id} onChange={(e) => view.updateExtract(d.id, { field: { id: e.target.value, component: null, display_unit: null }, value: null, lower: null, upper: null })} style={{ ...small, maxWidth: "100%" }} data-testid={`cfd-extract-field-${d.id}`}>
          {fields.map((x) => (
            <option key={x.id} value={x.id} disabled={!x.available}>
              {fieldLabel(t, x)}
              {x.available ? "" : ` — ${t(`cad.cfd.view.reason_${x.reason ?? "not_in_run"}`)}`}
            </option>
          ))}
        </select>
      </label>
      {f && f.components.length ? (
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t("cad.cfd.view.component")}>
          {(["magnitude", ...f.components] as FieldComponent[]).map((c) => (
            <Pill key={c} on={(d.field.component ?? "magnitude") === c} onClick={() => view.updateExtract(d.id, { field: { ...d.field, component: c } })}>
              {c === "magnitude" ? "|v|" : c}
            </Pill>
          ))}
        </div>
      ) : null}
      {f?.stats && (f.stats.min !== null || f.stats.max !== null) ? (
        <span style={hint}>{tr("Rango de la corrida", "Run range")}: {fmt(f.stats.min)} … {fmt(f.stats.max)} {unit}</span>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        {d.kind === "isosurface" ? (
          <NumberField id={`iso-${d.id}`} label={tr("Valor", "Value")} unit={unit} nullable value={d.value} onChange={(v) => view.updateExtract(d.id, { value: v })} />
        ) : (
          <>
            <NumberField id={`lo-${d.id}`} label={tr("Mínimo (vacío: sin límite)", "Lower (empty: none)")} unit={unit} nullable value={d.lower} onChange={(v) => view.updateExtract(d.id, { lower: v })} />
            <NumberField id={`hi-${d.id}`} label={tr("Máximo (vacío: sin límite)", "Upper (empty: none)")} unit={unit} nullable value={d.upper} onChange={(v) => view.updateExtract(d.id, { upper: v })} />
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={!ready || !!view.isoSweep} onClick={() => void view.computeExtract(d.id)} className="flex items-center gap-1 disabled:opacity-50" style={{ ...button(true), padding: "4px 10px" }} data-testid={`cfd-extract-compute-${d.id}`}>
          {st?.busy ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
          {tr("Calcular", "Compute")}
        </button>
        {d.kind === "isosurface" ? (
          sweeping ? (
            <>
              <span style={mono(11, "var(--electric)")}>{view.isoSweep!.step}/{view.isoSweep!.total} · {fmt(view.isoSweep!.value)} {unit}</span>
              <button type="button" onClick={view.stopSweep} className="flex items-center gap-1" style={mono(11, "var(--ink-muted)")}>
                <Square size={11} aria-hidden="true" /> {tr("Parar", "Stop")}
              </button>
            </>
          ) : (
            <span className="flex items-center gap-1">
              <input aria-label={tr("Pasos del barrido", "Sweep steps")} type="number" min={2} max={60} value={steps} onChange={(e) => setSteps(Math.max(2, Math.min(60, Number(e.target.value) || 2)))} style={{ ...small, width: 56 }} />
              <button type="button" disabled={!st?.supported || !!view.isoSweep || !!view.sweep} onClick={() => void view.startIsoSweep(d.id, steps)} className="flex items-center gap-1 disabled:opacity-50" style={mono(11, "var(--electric)")} data-testid={`cfd-extract-sweep-${d.id}`}>
                <Play size={11} aria-hidden="true" /> {tr("Barrer valores", "Sweep values")}
              </button>
            </span>
          )
        ) : null}
      </div>
      {d.kind === "isosurface" ? <span style={hint}>{tr("El barrido recorre valores del campo entre sus extremos; no es tiempo físico.", "The sweep walks field values between their extremes; it is not physical time.")}</span> : null}
      {!st?.supported && f ? <Note tone="warn">{tr("Este campo no admite esta operación en la corrida.", "This field does not support this operation in the run.")}</Note> : null}
      {st?.error ? <Note tone="error">{st.error}</Note> : null}
      {s ? (
        <div className="flex flex-col gap-1" style={hint} data-testid={`cfd-extract-summary-${d.id}`}>
          {st?.pending ? <span style={mono(11, "#F59E0B")}>{tr("Pendiente de actualizar: se ve lo calculado con otros parámetros.", "Pending update: showing the result computed with other parameters.")}</span> : null}
          {s.empty ? (
            <span>{tr("Sin superficie: el valor no está en el rango del campo", "No surface: the value is outside the field range")}{s.range ? ` (${fmt(s.range[0])} … ${fmt(s.range[1])} ${unit})` : ""}.</span>
          ) : (
            <span>
              {s.triangles} {tr("triángulos", "triangles")}
              {s.cells !== null ? ` · ${s.cells} ${d.kind === "isosurface" ? tr("celdas cruzadas", "cells crossed") : tr("celdas", "cells")}` : ""}
              {d.kind === "isosurface" ? ` · ${tr("área", "area")} ${fmt(s.area)} m²` : ` · ${tr("volumen", "volume")} ${fmt(s.volume)} m³ (${pct(s.volumeFraction)})`}
            </span>
          )}
          <span>{s.association === "point" ? tr("Interpolado por punto", "Interpolated per point") : tr("Valor de celda por triángulo", "Cell value per triangle")} · {s.method}</span>
          {s.masked ? <span>{tr("Celdas sin valor finito (no aportan)", "Cells without finite value (excluded)")}: {s.masked}</span> : null}
          {!st?.fieldMatches ? <span>{tr("En gris: calculado con otro campo de color.", "Grey: computed with another color field.")}</span> : null}
          {s.gradient ? (
            <span>
              {tr("Gradiente", "Gradient")}: {s.gradient.method} · {s.gradient.boundary} · {tr("celdas enmascaradas", "masked cells")} {s.gradient.invalid} ({s.gradient.mask})
            </span>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
