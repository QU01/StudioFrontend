"use client";

// CadViewerHud — HUD del visor CAD (abajo a la izquierda), sacado de `CadViewer.tsx` en CV-1 sin
// cambiar su comportamiento: unidad · triángulos/tolerancia · avisos · planos de origen · planos
// de diseño · sección · Ajustar vista. Lo usan los visores «sueltos» (nodo CAD del pipeline). En
// el editor CAD (chrome `cad`) sólo quedan los controles de la sección y los avisos: el resto
// vive en la barra de navegación y en el árbol (`shell/`).

import { Maximize2, Scissors } from "lucide-react";
import type { CadSection } from "./cadSection";
import { useT } from "@/lib/i18n";
import { Badge } from "@/components/phy/ui";
import { SectionControls } from "./SectionControls";

export type HudPlane = "XY" | "XZ" | "YZ";
export const HUD_PLANES: ReadonlyArray<{ name: HudPlane; token: string }> = [
  { name: "XY", token: "--electric" },
  { name: "XZ", token: "--success" },
  { name: "YZ", token: "--warning" },
];

export interface CadViewerHudProps {
  /** `hud` = HUD completo (visor suelto); `cad` = sólo sección y avisos (editor CAD). */
  chrome: "hud" | "cad";
  section: CadSection | null;
  hasMesh: boolean;
  sectionMm: number | null;
  onSection: (s: CadSection | null) => void;
  onToggleSection: () => void;
  triangles: string;
  tolerance: string;
  slowSeconds: number | null;
  stale: boolean;
  degraded: boolean;
  visiblePlanes: Record<HudPlane, boolean>;
  onTogglePlane: (p: HudPlane) => void;
  showWorkplanes: boolean;
  onToggleWorkplanes: () => void;
  workplaneCount: number;
  canFit: boolean;
  onFit: () => void;
}

export function CadViewerHud(p: CadViewerHudProps) {
  const t = useT();
  const full = p.chrome === "hud";
  return (
    <div className="absolute flex items-center gap-2 flex-wrap" style={full ? { left: "16px", bottom: "16px", right: "168px" } : { left: "16px", bottom: "64px", right: "16px", pointerEvents: "none" }}>
      {/* Controles de la vista de sección: primera fila del HUD (siempre encima, aunque el HUD se parta). */}
      {p.section && p.hasMesh ? (
        <div className="w-full" style={{ pointerEvents: "auto", maxWidth: full ? undefined : "520px" }}>
          <SectionControls section={p.section} coordinateMm={p.sectionMm} onChange={p.onSection} onClose={() => p.onSection(null)} />
        </div>
      ) : null}
      {full ? (
        <>
          <span style={hudPillStyle}>
            <span style={{ color: "var(--electric-bright)" }}>{t("cad.viewer.unit")}</span>
          </span>
          <span style={hudPillStyle}>{t("cad.viewer.stats", { n: p.triangles, tol: p.tolerance })}</span>
        </>
      ) : null}
      {p.slowSeconds !== null ? <Badge tone="warn">{t("cad.viewer.slow", { t: p.slowSeconds })}</Badge> : null}
      {p.stale ? <Badge tone="warn">{t("cad.viewer.stale")}</Badge> : null}
      {p.degraded ? <Badge tone="err">{t("cad.degraded.viewerBadge")}</Badge> : null}
      {full ? (
        <>
          <div role="group" aria-label={t("cad.viewer.workPlanes")} className="flex items-center gap-1" style={{ ...hudPillStyle, padding: "0 6px 0 10px" }}>
            <span style={{ color: "var(--ink-dim)", marginRight: "4px" }}>{t("cad.viewer.workPlanes")}</span>
            {HUD_PLANES.map(({ name, token }) => (
              <button
                key={name}
                type="button"
                aria-pressed={p.visiblePlanes[name]}
                aria-label={t(p.visiblePlanes[name] ? "cad.viewer.hidePlane" : "cad.viewer.showPlane", { plane: name })}
                title={t(p.visiblePlanes[name] ? "cad.viewer.hidePlane" : "cad.viewer.showPlane", { plane: name })}
                onClick={() => p.onTogglePlane(name)}
                className="h-6 rounded-md px-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "11px",
                  color: p.visiblePlanes[name] ? `var(${token})` : "var(--ink-dim)",
                  background: p.visiblePlanes[name] ? "var(--surface-2)" : "transparent",
                  border: `1px solid ${p.visiblePlanes[name] ? `var(${token})` : "var(--surface-3)"}`,
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-pressed={p.showWorkplanes}
            aria-label={t(p.showWorkplanes ? "cad.viewer.hideWorkplanes" : "cad.viewer.showWorkplanes")}
            title={t("cad.viewer.workplanesHint")}
            onClick={p.onToggleWorkplanes}
            className="transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
            style={{ ...hudPillStyle, cursor: "pointer", color: p.showWorkplanes ? "var(--electric-bright)" : "var(--ink-dim)" }}
          >
            {t("cad.viewer.designWorkplanes", { n: p.workplaneCount })}
          </button>
          <button
            type="button"
            aria-pressed={p.section !== null}
            onClick={p.onToggleSection}
            disabled={!p.hasMesh}
            aria-label={t(p.section ? "cad.viewer.sectionOff" : "cad.viewer.sectionOn")}
            title={t(p.section ? "cad.viewer.sectionOff" : "cad.viewer.sectionOn")}
            className="transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
            style={{ ...hudPillStyle, cursor: "pointer", gap: "8px", color: p.section ? "var(--electric-bright)" : "var(--ink-muted)", border: p.section ? "1px solid var(--electric)" : hudPillStyle.border }}
          >
            <Scissors size={14} aria-hidden="true" />
            {t("cad.viewer.section")}
          </button>
          <button
            type="button"
            onClick={p.onFit}
            disabled={!p.canFit}
            aria-label={t("cad.viewer.fit")}
            title={t("cad.viewer.fit")}
            className="transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
            style={{ ...hudPillStyle, cursor: "pointer", gap: "8px" }}
          >
            <Maximize2 size={14} aria-hidden="true" />
            {t("cad.viewer.fit")}
          </button>
        </>
      ) : null}
    </div>
  );
}

/** Pill del HUD del visor: mono 11 sobre superficie translúcida (sin hex, RQ-G-5). */
export const hudPillStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  height: "30px",
  padding: "0 10px",
  borderRadius: "8px",
  background: "rgba(24,29,35,0.92)",
  border: "1px solid rgba(255,255,255,0.12)",
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "11px",
  color: "var(--ink-muted)",
  whiteSpace: "nowrap",
};
