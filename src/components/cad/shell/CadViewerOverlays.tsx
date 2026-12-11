"use client";

// CadViewerOverlays (CV-1; CV-0-CONTRATO-VISUAL §3.5) — lo que flota sobre el visor:
//   · chip de estado arriba a la izquierda (herramienta activa con «Intro acepta · Esc cancela»,
//     o la cara elegida);
//   · esquina de confirmación (✓ / ✕, 44×44) sólo con una herramienta activa;
//   · barra de navegación abajo al centro: Orbitar · Desplazar · Ajustar · Plano de sección |
//     modo de visualización | proyección.
// No contiene lógica de cámara: despacha acciones y el visor (`CadViewer` + `viewer/`) las aplica.

import { useState } from "react";
import { DISPLAY_MODES, PROJECTIONS, type DisplayMode, type LeftDrag, type Projection } from "@/lib/cadNavigation";
import { useT } from "@/lib/i18n";
import { CadIcon } from "./CadIcon";
import { MenuRow, Popover, focusRing, iconButton, kbdStyle } from "./shellUi";

export interface CadViewerOverlaysProps {
  tool: { name: string } | null;
  onAccept: () => void;
  onCancel: () => void;
  chip: string | null;
  leftDrag: LeftDrag;
  onLeftDrag: (m: LeftDrag) => void;
  onFit: () => void;
  sectionOn: boolean;
  sectionDisabled: boolean;
  onSection: () => void;
  display: DisplayMode;
  onDisplay: (d: DisplayMode) => void;
  projection: Projection;
  onProjection: (p: Projection) => void;
}

export function CadViewerOverlays(p: CadViewerOverlaysProps) {
  const t = useT();
  const [menu, setMenu] = useState<"display" | "projection" | null>(null);
  const navBtn = (label: string, icon: string, on: boolean, onClick: () => void, disabled = false) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={`hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)] disabled:opacity-40 ${focusRing}`}
      style={{ ...iconButton, background: on ? "var(--surface-3)" : "transparent", color: on ? "var(--ink-primary)" : "var(--ink-muted)" }}
    >
      <CadIcon name={icon} size={20} />
    </button>
  );
  const drop = (key: "display" | "projection", label: string, value: string) => (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={menu === key}
        aria-label={`${label}: ${value}`}
        onClick={() => setMenu((m) => (m === key ? null : key))}
        className={`inline-flex items-center hover:text-[var(--ink-primary)] ${focusRing}`}
        style={{ height: 30, padding: "0 10px", gap: 4, border: 0, background: "transparent", color: "var(--ink-muted)", fontSize: "12px", cursor: "pointer", borderRadius: "var(--radius-control)" }}
      >
        {value}
        <CadIcon name="chevron-down" />
      </button>
      <Popover open={menu === key} onClose={() => setMenu(null)} label={label} align="center" width={200} above>
        {key === "display"
          ? DISPLAY_MODES.map((d) => (
              <MenuRow key={d} icon={<CadIcon name={d === p.display ? "finish" : "display-shaded"} />} label={t(`cad.shell.viewer.displays.${d}`)} onClick={() => { setMenu(null); p.onDisplay(d); }} />
            ))
          : PROJECTIONS.map((x) => (
              <MenuRow key={x} icon={<CadIcon name={x === p.projection ? "finish" : "projection"} />} label={t(`cad.shell.viewer.projections.${x}`)} onClick={() => { setMenu(null); p.onProjection(x); }} />
            ))}
      </Popover>
    </div>
  );
  return (
    <>
      {p.tool || p.chip ? (
        <div className="pointer-events-none absolute flex items-center" style={{ left: 14, top: 12, zIndex: 16, padding: "5px 10px", gap: 6, background: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: "var(--radius-control)", fontSize: "12px", color: "var(--ink-muted)", maxWidth: "calc(100% - 140px)" }}>
          {p.tool ? (
            <>
              <span style={{ color: "var(--ink-primary)", fontWeight: 600 }}>{p.tool.name}</span>
              <span style={{ color: "var(--ink-dim)" }}>·</span>
              <span className="truncate">{t("cad.shell.viewer.chipTool")}</span>
              <span style={{ color: "var(--ink-dim)" }}>·</span>
              <span style={kbdStyle}>{t("cad.shell.keys.Enter")}</span>
              <span>{t("cad.shell.panel.accept")}</span>
              <span style={kbdStyle}>{t("cad.shell.keys.Escape")}</span>
              <span>{t("cad.shell.panel.cancel")}</span>
            </>
          ) : (
            <>
              <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 2, background: "var(--electric)" }} />
              <span className="truncate">{p.chip}</span>
            </>
          )}
        </div>
      ) : null}
      {p.tool ? (
        <div className="absolute flex flex-col" style={{ right: 16, top: 104, gap: 6, zIndex: 16 }}>
          <button type="button" onClick={p.onAccept} aria-label={t("cad.shell.viewer.accept", { tool: p.tool.name })} title={t("cad.shell.viewer.accept", { tool: p.tool.name })} className={focusRing} style={{ width: 44, height: 44, borderRadius: "var(--radius-md)", border: 0, background: "var(--electric)", color: "var(--surface-0)", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
            <CadIcon name="finish" size={20} style={{ strokeWidth: 2.2 }} />
          </button>
          <button type="button" onClick={p.onCancel} aria-label={t("cad.shell.viewer.cancel", { tool: p.tool.name })} title={t("cad.shell.viewer.cancel", { tool: p.tool.name })} className={focusRing} style={{ width: 44, height: 44, borderRadius: "var(--radius-md)", border: "1px solid var(--border-strong)", background: "var(--surface-2)", color: "var(--ink-primary)", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
            <CadIcon name="cancel" size={20} style={{ strokeWidth: 2 }} />
          </button>
        </div>
      ) : null}
      <div role="toolbar" aria-label={t("cad.shell.viewer.nav")} className="absolute flex items-center" style={{ left: "50%", transform: "translateX(-50%)", bottom: 14, zIndex: 16, padding: 3, gap: 2, background: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: "var(--radius-md)" }}>
        {navBtn(t("cad.shell.viewer.orbit"), "orbit", p.leftDrag === "orbit", () => p.onLeftDrag("orbit"))}
        {navBtn(t("cad.shell.viewer.pan"), "pan", p.leftDrag === "pan", () => p.onLeftDrag("pan"))}
        {navBtn(t("cad.shell.viewer.fit"), "fit", false, p.onFit)}
        {navBtn(t("cad.shell.viewer.section"), "section", p.sectionOn, p.onSection, p.sectionDisabled)}
        <span aria-hidden="true" style={{ width: 1, height: 18, background: "var(--border)", margin: "0 2px" }} />
        {drop("display", t("cad.shell.viewer.display"), t(`cad.shell.viewer.displays.${p.display}`))}
        {drop("projection", t("cad.shell.viewer.projectionLabel"), t(`cad.shell.viewer.projections.${p.projection}`))}
      </div>
    </>
  );
}
