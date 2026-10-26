"use client";

// Editor de una escala de color (plan CFD nativo, 12.2): modo de rango, percentiles y su peso,
// paleta, inversión, centro, niveles, transformación, colores de NaN y fuera de rango, y vínculo de
// las capas que la comparten.

import { Lock } from "lucide-react";
import { PALETTE_IDS, PALETTES, fmtScale, legendGradient, type ScaleMode, type ScaleSpec, type ScaleTransform } from "@/lib/cfdScale";
import { useT } from "@/lib/i18n";
import { button, hint, mono, small } from "./cfdUi";
import type { ColorLayer, ScaleBar } from "./useCfdResultsView";

const MODES: ScaleMode[] = ["auto_global", "auto_visible", "manual", "locked", "percentile"];
const TRANSFORMS: ScaleTransform[] = ["linear", "log", "symlog"];

function Num({ label, value, onChange, step, testId }: { label: string; value: number | null; onChange: (v: number | null) => void; step?: number; testId?: string }) {
  return (
    <label className="flex items-center gap-1" style={mono(11, "var(--ink-muted)")}>
      {label}
      <input
        type="number"
        step={step ?? "any"}
        value={value ?? ""}
        data-testid={testId}
        onChange={(e) => {
          const v = e.target.value === "" ? null : Number(e.target.value);
          onChange(v === null || Number.isFinite(v) ? v : null);
        }}
        style={{ ...small, width: 92 }}
      />
    </label>
  );
}

export function CfdScaleEditor({ bar, title, onChange, onLock, unlinked, onUnlink }: {
  bar: ScaleBar;
  title: string;
  onChange: (patch: Partial<ScaleSpec>) => void;
  onLock: () => void;
  unlinked: Record<ColorLayer, boolean>;
  onUnlink: (layer: ColorLayer, on: boolean) => void;
}) {
  const t = useT();
  const r = bar.resolved;
  const s = r.spec;
  const diverging = PALETTES[s.palette].kind === "diverging";
  const nonPositive = r.extremes !== null && r.extremes.min <= 0;
  return (
    <div className="flex flex-col gap-2 rounded-md p-2" style={{ border: "1px solid rgba(255,255,255,0.08)" }} data-testid="cfd-scale-editor" data-key={bar.key}>
      <div className="flex items-center gap-2">
        <span aria-hidden="true" style={{ width: 60, height: 8, borderRadius: 2, background: legendGradient(r).replace("to top", "to right") }} />
        <span style={mono(11.5)}>
          {title}
          {bar.unit ? ` [${bar.unit}]` : ""}
        </span>
      </div>
      <span style={hint}>
        {t("cad.cfd.view.realExtremes", { min: fmtScale(r.extremes?.min), max: fmtScale(r.extremes?.max) })} · {t("cad.cfd.view.outside", { below: r.below, above: r.above, nan: r.nonfinite })}
      </span>
      <label className="flex items-center gap-1" style={mono(11, "var(--ink-muted)")}>
        {t("cad.cfd.view.mode")}
        <select value={s.mode} onChange={(e) => onChange({ mode: e.target.value as ScaleMode })} style={small} aria-label={t("cad.cfd.view.mode")} data-testid="cfd-scale-mode">
          {MODES.map((m) => (
            <option key={m} value={m}>
              {t(`cad.cfd.view.mode_${m}`)}
            </option>
          ))}
        </select>
        <button type="button" onClick={onLock} disabled={!r.range} title={t("cad.cfd.view.lockHint")} style={{ ...button(false), padding: "3px 8px" }} data-testid="cfd-scale-lock">
          <Lock size={12} aria-hidden="true" /> {t("cad.cfd.view.lock")}
        </button>
      </label>
      {s.mode === "manual" || s.mode === "locked" ? (
        <div className="flex flex-wrap gap-2">
          <Num label={t("cad.cfd.view.min")} value={s.min} onChange={(v) => onChange({ min: v, mode: "manual" })} testId="cfd-scale-min" />
          <Num label={t("cad.cfd.view.max")} value={s.max} onChange={(v) => onChange({ max: v, mode: "manual" })} testId="cfd-scale-max" />
        </div>
      ) : null}
      {s.mode === "percentile" ? (
        <div className="flex flex-wrap items-center gap-2">
          <Num label="P" value={s.percentiles[0]} onChange={(v) => onChange({ percentiles: [Math.max(0, Math.min(v ?? 0, s.percentiles[1] - 0.1)), s.percentiles[1]] })} step={0.5} />
          <Num label="P" value={s.percentiles[1]} onChange={(v) => onChange({ percentiles: [s.percentiles[0], Math.min(100, Math.max(v ?? 100, s.percentiles[0] + 0.1))] })} step={0.5} />
          <select value={s.percentile_weight} onChange={(e) => onChange({ percentile_weight: e.target.value as "entity" | "area" })} style={small} aria-label={t("cad.cfd.view.weight")}>
            <option value="entity">{t("cad.cfd.view.weight_entity")}</option>
            <option value="area">{t("cad.cfd.view.weight_area")}</option>
          </select>
          {r.unweighted ? <span style={hint}>{t("cad.cfd.view.unweighted")}</span> : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1" style={mono(11, "var(--ink-muted)")}>
          {t("cad.cfd.view.palette")}
          <select value={s.palette} onChange={(e) => onChange({ palette: e.target.value as ScaleSpec["palette"] })} style={small} data-testid="cfd-scale-palette">
            {PALETTE_IDS.map((p) => (
              <option key={p} value={p}>
                {t(`cad.cfd.view.palette_${p.replace("-", "_")}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1" style={mono(11, "var(--ink-muted)")}>
          <input type="checkbox" checked={s.invert} onChange={(e) => onChange({ invert: e.target.checked })} />
          {t("cad.cfd.view.invert")}
        </label>
        <Num label={t("cad.cfd.view.levels")} value={s.levels} onChange={(v) => onChange({ levels: Math.max(0, Math.min(64, Math.round(v ?? 0))) })} step={1} />
      </div>
      {diverging ? <Num label={t("cad.cfd.view.center")} value={s.center} onChange={(v) => onChange({ center: v })} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1" style={mono(11, "var(--ink-muted)")}>
          {t("cad.cfd.view.transform")}
          <select value={s.transform} onChange={(e) => onChange({ transform: e.target.value as ScaleTransform, ...(e.target.value === "symlog" && !s.symlog_threshold ? { symlog_threshold: 1 } : {}) })} style={small} data-testid="cfd-scale-transform">
            {TRANSFORMS.map((x) => (
              <option key={x} value={x}>
                {t(`cad.cfd.view.transform_${x}`)}
              </option>
            ))}
          </select>
        </label>
        {s.transform === "symlog" ? <Num label={t("cad.cfd.view.threshold")} value={s.symlog_threshold} onChange={(v) => onChange({ symlog_threshold: v && v > 0 ? v : null })} /> : null}
      </div>
      {s.transform === "log" && nonPositive ? <span style={mono(11, "#F59E0B")}>{t("cad.cfd.view.logDomain")}</span> : null}
      {r.error ? <span style={mono(11, "#F59E0B")} data-testid="cfd-scale-error">{t(`cad.cfd.view.scaleError_${r.error}`)}</span> : null}
      <div className="flex flex-wrap items-center gap-3" style={mono(11, "var(--ink-muted)")}>
        {(["nan_color", "below_color", "above_color"] as const).map((k) => (
          <label key={k} className="flex items-center gap-1">
            <input type="color" value={s[k]} onChange={(e) => onChange({ [k]: e.target.value.toUpperCase() } as Partial<ScaleSpec>)} style={{ width: 22, height: 18, padding: 0, border: "none", background: "none" }} />
            {t(`cad.cfd.view.${k}`)}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3" style={mono(11, "var(--ink-muted)")}>
        <span>{t("cad.cfd.view.sharedBy")}</span>
        {bar.layers.map((l) => (
          <label key={l} className="flex items-center gap-1">
            <input type="checkbox" checked={!unlinked[l]} onChange={(e) => onUnlink(l, !e.target.checked)} />
            {t(`cad.cfd.view.layer_${l}`)}
          </label>
        ))}
      </div>
    </div>
  );
}
