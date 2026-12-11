"use client";

// Ficha flotante del sólido seleccionado (clic en el visor o en la lista de sólidos): en un
// ensamblaje de cientos de piezas deja claro CUÁL es, con su material y masa, y da las
// acciones para encontrarlo (aislar = los demás en fantasma, encuadrar, ocultar).

import type React from "react";
import { EyeOff, Focus, List, ScanSearch, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { formatMass, formatVolume, materialColor, solidMaterialId, type CadDraftMaterials, type CadSolidInfo, type MaterialLike } from "@/lib/cadMaterials";

export interface SolidChipProps {
  solid: CadSolidInfo;
  name: string;
  total: number;
  materials: CadDraftMaterials;
  library: MaterialLike[] | null;
  isolated: boolean;
  hidden: boolean;
  onIsolate: () => void;
  onFrame: () => void;
  onHide: () => void;
  onShowInList: () => void;
  onClose: () => void;
}

const rgbCss = (c: readonly [number, number, number]) =>
  `rgb(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)})`;

export function SolidChip({ solid, name, total, materials, library, isolated, hidden, onIsolate, onFrame, onHide, onShowInList, onClose }: SolidChipProps) {
  const t = useT();
  const matId = solidMaterialId(materials, solid.key);
  const mat = matId ? library?.find((m) => m.id === matId) ?? null : null;
  const vol = typeof solid.volume_mm3 === "number" ? solid.volume_mm3 : null;
  const mass = mat && vol !== null ? mat.density * vol * 1e-9 : null;
  const color = matId ? materialColor(matId, library) : null;
  return (
    <div role="status" aria-label={t("cad.solids.selected", { name })} className="flex flex-wrap items-center gap-3 rounded-xl px-3 py-2" style={chipStyle}>
      <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-sm" style={{ background: color ? rgbCss(color) : "var(--ink-muted)", border: "1px solid rgba(255,255,255,0.25)" }} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate" style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "13px", fontWeight: 600, color: "var(--ink-primary)", maxWidth: "320px" }} title={name}>
          {name}
        </span>
        <span style={metaStyle}>
          {t("cad.solids.position", { n: solid.index + 1, total })}
          {name !== solid.key ? ` · ${solid.key}` : ""}
        </span>
      </span>
      <span className="flex flex-col" style={metaStyle}>
        <span>{mat ? mat.name : matId ? t("cad.solids.unknownMaterial", { id: matId }) : t("cad.solids.noMaterial")}</span>
        <span>
          {vol !== null ? formatVolume(vol) : "—"}
          {mass !== null ? ` · ${formatMass(mass)}` : ""}
        </span>
      </span>
      <span className="flex items-center gap-1">
        <ChipButton label={t(isolated ? "cad.solids.unisolate" : "cad.solids.isolate")} pressed={isolated} onClick={onIsolate}>
          <Focus size={14} aria-hidden="true" />
        </ChipButton>
        <ChipButton label={t("cad.solids.frame")} onClick={onFrame} disabled={!solid.bbox}>
          <ScanSearch size={14} aria-hidden="true" />
        </ChipButton>
        <ChipButton label={t("cad.solids.hide", { name })} onClick={onHide} disabled={hidden}>
          <EyeOff size={14} aria-hidden="true" />
        </ChipButton>
        <ChipButton label={t("cad.solids.showInList")} onClick={onShowInList}>
          <List size={14} aria-hidden="true" />
        </ChipButton>
        <ChipButton label={t("cad.solids.clearSelection")} onClick={onClose}>
          <X size={14} aria-hidden="true" />
        </ChipButton>
      </span>
    </div>
  );
}

function ChipButton({ label, onClick, children, pressed, disabled = false }: { label: string; onClick: () => void; children: React.ReactNode; pressed?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-40"
      style={{ background: pressed ? "var(--surface-2)" : "transparent", border: `1px solid ${pressed ? "var(--electric)" : "transparent"}`, color: pressed ? "var(--electric-bright)" : "var(--ink-muted)", padding: 0 }}
    >
      {children}
    </button>
  );
}

const chipStyle: React.CSSProperties = {
  background: "rgba(24,29,35,0.95)",
  border: "1px solid var(--electric)",
  boxShadow: "0 12px 32px rgba(0,0,0,0.45)",
  backdropFilter: "blur(10px)",
  maxWidth: "min(720px, calc(100vw - 32px))",
};

const metaStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "11px",
  color: "var(--ink-muted)",
};

export default SolidChip;
