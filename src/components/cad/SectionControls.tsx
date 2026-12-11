"use client";

// Controles de la vista de sección del visor CAD: eje del corte, posición del plano (fracción
// de la caja de la malla, con la coordenada en mm), lado conservado y tapas rellenas. El
// estado vive en el visor (`CadViewer`); aquí sólo se edita.

import type React from "react";
import { FlipHorizontal2, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { CadSection, SectionAxis } from "./cadSection";

const AXES: { axis: SectionAxis; token: string }[] = [
  // Color del plano de origen perpendicular a cada eje (X ⟂ YZ, Y ⟂ XZ, Z ⟂ XY).
  { axis: "x", token: "--warning" },
  { axis: "y", token: "--success" },
  { axis: "z", token: "--electric" },
];

export interface SectionControlsProps {
  section: CadSection;
  /** Coordenada del plano en mm (null si aún no hay caja de malla). */
  coordinateMm: number | null;
  onChange: (next: CadSection) => void;
  onClose: () => void;
}

function fmtMm(v: number): string {
  return String(Number(v.toPrecision(5)));
}

export function SectionControls({ section, coordinateMm, onChange, onClose }: SectionControlsProps) {
  const t = useT();
  const label = t("cad.viewer.sectionPanel.label");
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-wrap items-center gap-3 rounded-xl px-3 py-2"
      style={panelStyle}
    >
      <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12px", fontWeight: 600, color: "var(--ink-primary)" }}>{label}</span>
      <div className="flex items-center gap-1" role="radiogroup" aria-label={t("cad.viewer.sectionPanel.axis")}>
        <span style={{ ...monoSmall, color: "var(--ink-dim)", marginRight: "4px" }}>{t("cad.viewer.sectionPanel.axis")}</span>
        {AXES.map(({ axis, token }) => {
          const on = section.axis === axis;
          return (
            <button
              key={axis}
              type="button"
              role="radio"
              aria-checked={on}
              title={t("cad.viewer.sectionPanel.axisHint", { axis: axis.toUpperCase() })}
              onClick={() => onChange({ ...section, axis })}
              className="h-6 rounded-md px-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
              style={{
                ...monoSmall,
                color: on ? `var(${token})` : "var(--ink-dim)",
                background: on ? "var(--surface-2)" : "transparent",
                border: `1px solid ${on ? `var(${token})` : "var(--surface-3)"}`,
              }}
            >
              {axis.toUpperCase()}
            </button>
          );
        })}
      </div>
      <label className="flex items-center gap-2">
        <span className="sr-only">{t("cad.viewer.sectionPanel.position")}</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.001}
          value={section.t}
          aria-label={t("cad.viewer.sectionPanel.position")}
          aria-valuetext={coordinateMm !== null ? t("cad.viewer.sectionPanel.at", { axis: section.axis.toUpperCase(), mm: fmtMm(coordinateMm) }) : undefined}
          onChange={(e) => onChange({ ...section, t: Number(e.target.value) })}
          style={{ width: "160px", accentColor: "var(--electric)" }}
        />
        <span style={{ ...monoSmall, color: "var(--ink-primary)", minWidth: "96px" }}>
          {coordinateMm !== null ? t("cad.viewer.sectionPanel.at", { axis: section.axis.toUpperCase(), mm: fmtMm(coordinateMm) }) : "—"}
        </span>
      </label>
      <button
        type="button"
        aria-pressed={section.flip}
        title={t("cad.viewer.sectionPanel.flipHint")}
        onClick={() => onChange({ ...section, flip: !section.flip })}
        className="flex h-6 items-center gap-1 rounded-md px-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
        style={{ ...monoSmall, color: section.flip ? "var(--electric-bright)" : "var(--ink-muted)", background: "transparent", border: "1px solid var(--surface-3)" }}
      >
        <FlipHorizontal2 size={12} aria-hidden="true" />
        {t("cad.viewer.sectionPanel.flip")}
      </button>
      <label className="flex items-center gap-1" title={t("cad.viewer.sectionPanel.capsHint")} style={{ ...monoSmall, color: "var(--ink-muted)" }}>
        <input
          type="checkbox"
          checked={section.caps}
          onChange={(e) => onChange({ ...section, caps: e.target.checked })}
          style={{ accentColor: "var(--electric)" }}
        />
        {t("cad.viewer.sectionPanel.caps")}
      </label>
      <button
        type="button"
        onClick={onClose}
        aria-label={t("cad.viewer.sectionPanel.close")}
        title={t("cad.viewer.sectionPanel.close")}
        className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
        style={{ background: "transparent", border: "none", color: "var(--ink-dim)", padding: 0 }}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

const panelStyle: React.CSSProperties = {
  background: "rgba(24,29,35,0.94)",
  border: "1px solid rgba(255,255,255,0.12)",
  boxShadow: "0 12px 32px rgba(0,0,0,0.45)",
  backdropFilter: "blur(10px)",
  width: "fit-content",
  maxWidth: "100%",
};

const monoSmall: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "11px",
};

export default SectionControls;
