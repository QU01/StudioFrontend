"use client";

import { useId, useState } from "react";
import { useT } from "@/lib/i18n";
import {
  LEGEND_POSITIONS, PALETTE_NAMES, VIZ_DEFAULTS, VIZ_PALETTES, LIVE_KEYS,
  numberOrNull, type VizOptions,
} from "@/lib/pipeline/vizChart";

const K = "pipeline.config.visualizeOutput";

export const vizFieldClass =
  "h-8 w-full min-w-0 rounded-md border border-[var(--border-strong,#2E3948)] bg-[var(--surface-3)] px-2.5 text-[13px] text-[var(--ink-primary)] placeholder:text-[var(--ink-dim)] focus:border-[var(--electric)] focus:outline-none disabled:opacity-50";

/** Texto que se confirma al salir del campo o con Intro (un cambio = una operación deshacible). */
export function CommitText({
  value, onCommit, placeholder, disabled, ariaLabel, mono = false, numeric = false, id,
}: {
  value: string; onCommit: (value: string) => void; placeholder?: string; disabled?: boolean;
  ariaLabel?: string; mono?: boolean; numeric?: boolean; id?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  // Sigue al valor externo (QUO o deshacer): ajuste en render, sin efecto.
  if (seen !== value) { setSeen(value); setDraft(value); }
  const commit = () => { if (draft !== value) onCommit(draft); };
  return (
    <input
      id={id}
      type="text"
      inputMode={numeric ? "decimal" : undefined}
      aria-label={ariaLabel}
      className={`${vizFieldClass} ${mono ? "font-mono" : ""}`}
      value={draft}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") { e.currentTarget.blur(); } if (e.key === "Escape") { setDraft(value); } }}
    />
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex h-5 w-[34px] shrink-0 items-center rounded-full p-0.5 transition-colors disabled:opacity-50"
      style={{ background: checked ? "var(--electric)" : "var(--border-strong, #2E3948)", justifyContent: checked ? "flex-end" : "flex-start" }}
    >
      <span className="h-4 w-4 rounded-full bg-[var(--ink-primary)]" />
    </button>
  );
}

export function Segmented<T extends string>({
  value, options, onChange, label, disabled,
}: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string; disabled?: boolean }) {
  return (
    <div role="group" aria-label={label} className="grid gap-0.5 rounded-lg border border-[var(--border)] bg-[var(--surface-0)] p-[3px]"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`, opacity: disabled ? 0.5 : 1 }}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button key={opt.value} type="button" aria-pressed={active} disabled={disabled} onClick={() => onChange(opt.value)}
            className="h-7 truncate rounded-md px-1 text-[12px] transition-colors"
            style={{ background: active ? "var(--surface-3)" : "transparent", color: active ? "var(--ink-primary)" : "var(--ink-muted)" }}>
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/** Deslizador que confirma al soltar (no una operación por píxel). */
function CommitRange({ value, min, max, step, onCommit, label, format, disabled }: {
  value: number; min: number; max: number; step: number; onCommit: (v: number) => void; label: string;
  format: (v: number) => string; disabled?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) { setSeen(value); setDraft(value); }
  const commit = () => { if (draft !== value) onCommit(draft); };
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="flex justify-between text-[12px] text-[var(--ink-muted)]">
        {label}<span className="font-mono text-[var(--ink-primary)]">{format(draft)}</span>
      </label>
      <input id={id} type="range" min={min} max={max} step={step} value={draft} disabled={disabled}
        onChange={(e) => setDraft(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit}
        style={{ accentColor: "var(--electric)" }} />
    </div>
  );
}

export function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5 border-b border-[var(--border)] px-4 py-3.5 last:border-b-0">
      <div className="flex items-center justify-between">
        <h3 className="m-0 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--ink-dim)]">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-[12px] text-[var(--ink-muted)]">{label}</label>
      {children(id)}
    </div>
  );
}

export interface VizOptionsPanelProps {
  options: VizOptions;
  /** Parche de parámetros del nodo (sólo las claves cambiadas). */
  onChange: (patch: Record<string, unknown>) => void;
  disabled?: boolean;
  /** Aviso bajo la cabecera (sólo lectura, cambios que requieren ejecutar…). */
  note?: string;
}

/** Opciones de presentación del gráfico: etiquetas, leyenda, ejes y estilo. */
export function VizOptionsPanel({ options: o, onChange, disabled, note }: VizOptionsPanelProps) {
  const t = useT();
  const set = (key: keyof VizOptions) => (value: unknown) => onChange({ [key]: value });
  const num = (key: keyof VizOptions) => (raw: string) => onChange({ [key]: numberOrNull(raw.replace(",", ".")) });
  const fmt = (v: number | null) => (v == null ? "" : String(v));
  const isHist = o.chart_type === "histogram";
  const reset = () => onChange(Object.fromEntries(LIVE_KEYS.map((k) => [k, VIZ_DEFAULTS[k]])));

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between px-4 pb-2 pt-3.5">
        <span className="text-[13px] font-semibold text-[var(--ink-primary)]">{t(`${K}.optionsTitle`)}</span>
        <button type="button" onClick={reset} disabled={disabled}
          className="rounded px-1 py-1 text-[12px] text-[var(--cyan)] hover:underline disabled:opacity-40">
          {t(`${K}.reset`)}
        </button>
      </div>
      {note && <p className="mx-4 mb-2 rounded-md bg-[var(--surface-0)] px-3 py-2 text-[12px] text-[var(--ink-muted)]">{note}</p>}

      <Section title={t(`${K}.sectionLabels`)}>
        <Field label={t(`${K}.title`)}>{(id) => <CommitText id={id} value={o.title} onCommit={set("title")} placeholder={t(`${K}.noTitle`)} disabled={disabled} />}</Field>
        <Field label={t(`${K}.subtitle`)}>{(id) => <CommitText id={id} value={o.subtitle} onCommit={set("subtitle")} placeholder={t(`${K}.optional`)} disabled={disabled} />}</Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t(`${K}.xLabel`)}>{(id) => <CommitText id={id} value={o.x_label} onCommit={set("x_label")} placeholder={o.x_col || "x"} disabled={disabled} />}</Field>
          <Field label={t(`${K}.yLabel`)}>{(id) => <CommitText id={id} value={o.y_label} onCommit={set("y_label")} placeholder={isHist ? "Count" : o.y_col || "y"} disabled={disabled} />}</Field>
        </div>
      </Section>

      <Section title={t(`${K}.sectionLegend`)} action={<Switch checked={o.show_legend} onChange={set("show_legend")} label={t(`${K}.showLegend`)} disabled={disabled} />}>
        <Segmented
          label={t(`${K}.legendPosition`)}
          value={o.legend_position}
          disabled={disabled || !o.show_legend}
          onChange={(v) => onChange({ legend_position: v, show_legend: true })}
          options={LEGEND_POSITIONS.map((p) => ({ value: p, label: t(`${K}.legend_${p}`) }))}
        />
        <Field label={t(`${K}.legendTitle`)}>{(id) => <CommitText id={id} value={o.legend_title} onCommit={set("legend_title")} placeholder={o.color_col || t(`${K}.optional`)} disabled={disabled} />}</Field>
      </Section>

      <Section title={t(`${K}.sectionAxes`)}>
        {([["show_grid", "showGrid"], ["log_x", "logX"], ["log_y", "logY"]] as const).map(([key, label]) => (
          <div key={key} className="flex items-center justify-between gap-3 text-[12.5px] text-[var(--ink-muted)]">
            {t(`${K}.${label}`)}
            <Switch checked={o[key]} onChange={set(key)} label={t(`${K}.${label}`)} disabled={disabled} />
          </div>
        ))}
        <div className="grid grid-cols-[64px_1fr_1fr] items-center gap-2 text-[12.5px] text-[var(--ink-muted)]">
          <span>{t(`${K}.xRange`)}</span>
          <CommitText value={fmt(o.x_min)} onCommit={num("x_min")} placeholder="auto" ariaLabel={t(`${K}.xMin`)} mono numeric disabled={disabled} />
          <CommitText value={fmt(o.x_max)} onCommit={num("x_max")} placeholder="auto" ariaLabel={t(`${K}.xMax`)} mono numeric disabled={disabled} />
          <span>{t(`${K}.yRange`)}</span>
          <CommitText value={fmt(o.y_min)} onCommit={num("y_min")} placeholder="auto" ariaLabel={t(`${K}.yMin`)} mono numeric disabled={disabled} />
          <CommitText value={fmt(o.y_max)} onCommit={num("y_max")} placeholder="auto" ariaLabel={t(`${K}.yMax`)} mono numeric disabled={disabled} />
        </div>
      </Section>

      <Section title={t(`${K}.sectionStyle`)}>
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] text-[var(--ink-muted)]">{t(`${K}.palette`)}</span>
          <div role="group" aria-label={t(`${K}.palette`)} className="grid grid-cols-3 gap-1.5">
            {PALETTE_NAMES.map((name) => {
              const active = o.palette === name;
              const [c0, c1, c2] = VIZ_PALETTES[name];
              return (
                <button key={name} type="button" aria-pressed={active} disabled={disabled} onClick={() => onChange({ palette: name })}
                  className="flex h-10 items-center justify-center gap-1.5 rounded-lg border bg-[var(--surface-2)] text-[11.5px] text-[var(--ink-muted)] disabled:opacity-50"
                  style={{ borderColor: active ? "var(--electric)" : "var(--border)" }}>
                  <span className="flex">
                    {[c0, c1, c2].map((c, i) => <span key={c} className="h-2.5 w-2.5 rounded-full" style={{ background: c, marginLeft: i ? -3 : 0 }} />)}
                  </span>
                  {t(`${K}.palette_${name}`)}
                </button>
              );
            })}
          </div>
        </div>
        <CommitRange label={t(`${K}.markerSize`)} value={o.marker_size} min={1} max={20} step={1} onCommit={set("marker_size")} format={(v) => `${v} px`} disabled={disabled} />
        <CommitRange label={t(`${K}.opacity`)} value={o.opacity} min={0.1} max={1} step={0.05} onCommit={set("opacity")} format={(v) => `${Math.round(v * 100)} %`} disabled={disabled} />
      </Section>
    </div>
  );
}
