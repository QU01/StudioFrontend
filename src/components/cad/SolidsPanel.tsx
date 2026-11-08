"use client";

// Lista de sólidos del último preview (también en script libre): visibilidad, sólido
// destacado, material por sólido (color de render) y propiedades másicas del conjunto (masa,
// peso, centro de masas, inercia). El inventario lo calcula el worker con el preview; la
// librería de materiales es la del solver FEM, y las asignaciones se guardan en el borrador.

import type React from "react";
import { Eye, EyeOff } from "lucide-react";
import { Badge, Notice, inputStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import {
  formatMass,
  formatVolume,
  massSummary,
  materialColor,
  solidMaterialId,
  trim,
  type CadDraftMaterials,
  type CadSolidInfo,
  type MaterialLike,
} from "@/lib/cadMaterials";

export interface SolidsPanelProps {
  solids: CadSolidInfo[];
  materials: CadDraftMaterials;
  /** Librería de materiales; null mientras carga. */
  library: MaterialLike[] | null;
  libraryError: boolean;
  hidden: ReadonlySet<number>;
  onToggleHidden: (index: number) => void;
  onShowAll: () => void;
  focus: number | null;
  onFocus: (index: number | null) => void;
  onChangeMaterials: (next: CadDraftMaterials) => void;
  readOnly?: boolean;
  /** El inventario es del último preview correcto, no del árbol actual. */
  outdated?: boolean;
  /** Borrador en script libre (pista para nombrar sólidos con `parts`). */
  freeMode?: boolean;
  saveError?: string | null;
}

const rgbCss = (c: readonly [number, number, number]) =>
  `rgb(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)})`;

export function solidLabel(t: ReturnType<typeof useT>, s: CadSolidInfo): string {
  return s.name ?? t("cad.solids.unnamed", { n: s.index + 1 });
}

export function SolidsPanel({
  solids,
  materials,
  library,
  libraryError,
  hidden,
  onToggleHidden,
  onShowAll,
  focus,
  onFocus,
  onChangeMaterials,
  readOnly = false,
  outdated = false,
  freeMode = false,
  saveError = null,
}: SolidsPanelProps) {
  const t = useT();
  const lib = library ?? [];
  const byId = new Map(lib.map((m) => [m.id, m]));
  const summary = massSummary(solids, materials, lib);
  const defaultName = materials.default ? byId.get(materials.default)?.name ?? materials.default : null;
  const materialOptions = (
    <>
      {lib.map((m) => (
        <option key={m.id} value={m.id}>
          {m.name}
        </option>
      ))}
    </>
  );

  if (solids.length === 0) {
    return (
      <div className="flex flex-col gap-3 p-4">
        <Notice tone="info">{t("cad.solids.empty")}</Notice>
        {freeMode ? <p style={hintStyle}>{t("cad.solids.namingHint")}</p> : null}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-col gap-3 overflow-y-auto p-3">
      {outdated ? <Notice tone="warn">{t("cad.solids.outdated")}</Notice> : null}
      {libraryError ? <Notice tone="err">{t("cad.solids.libraryError")}</Notice> : null}
      {saveError ? <Notice tone="err">{t("cad.solids.saveFailed", { error: saveError })}</Notice> : null}

      <div className="flex flex-col gap-1">
        <label htmlFor="cad-solids-default" style={microLabel}>
          {t("cad.solids.defaultMaterial")}
        </label>
        <select
          id="cad-solids-default"
          value={materials.default ?? ""}
          disabled={readOnly || library === null}
          title={t("cad.solids.libraryHint")}
          onChange={(e) => onChangeMaterials({ ...materials, default: e.target.value || null })}
          className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
          style={selectStyle}
        >
          <option value="">{t("cad.solids.noMaterial")}</option>
          {materials.default && !byId.has(materials.default) ? <option value={materials.default}>{materials.default}</option> : null}
          {materialOptions}
        </select>
      </div>

      <div className="flex items-center gap-2">
        <span style={microLabel}>{t("cad.solids.count", { n: solids.length })}</span>
        <span className="flex-1" />
        {hidden.size > 0 ? (
          <button type="button" onClick={onShowAll} style={linkButton}>
            {t("cad.solids.showAll")}
          </button>
        ) : null}
      </div>

      <ul className="flex flex-col gap-1" aria-label={t("cad.solids.title")}>
        {solids.map((s) => {
          const label = solidLabel(t, s);
          const own = materials.by_solid[s.key] ?? "";
          const effective = solidMaterialId(materials, s.key);
          const color = effective ? materialColor(effective, lib) : null;
          const row = summary.rows.find((r) => r.index === s.index);
          const isHidden = hidden.has(s.index);
          const isFocus = focus === s.index;
          return (
            <li
              key={`${s.index}-${s.key}`}
              className="flex flex-col gap-1 rounded-lg px-2 py-2"
              style={{
                background: isFocus ? "var(--surface-2)" : "transparent",
                border: `1px solid ${isFocus ? "var(--electric)" : "rgba(255,255,255,0.06)"}`,
                opacity: isHidden ? 0.55 : 1,
              }}
            >
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-pressed={!isHidden}
                  aria-label={t(isHidden ? "cad.solids.show" : "cad.solids.hide", { name: label })}
                  title={t(isHidden ? "cad.solids.show" : "cad.solids.hide", { name: label })}
                  onClick={() => onToggleHidden(s.index)}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                  style={{ background: "transparent", border: "none", padding: 0, color: isHidden ? "var(--ink-dim)" : "var(--ink-muted)" }}
                >
                  {isHidden ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                </button>
                <span
                  aria-hidden="true"
                  className="h-3 w-3 shrink-0 rounded-sm"
                  style={{ background: color ? rgbCss(color) : "var(--ink-muted)", border: "1px solid rgba(255,255,255,0.2)" }}
                />
                <button
                  type="button"
                  aria-pressed={isFocus}
                  title={t("cad.solids.focus", { name: label })}
                  onClick={() => onFocus(isFocus ? null : s.index)}
                  className="min-w-0 flex-1 truncate text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                  style={{ background: "transparent", border: "none", padding: 0, fontFamily: "var(--quasar-font-sans)", fontSize: "12px", fontWeight: 600, color: "var(--ink-primary)", cursor: "pointer" }}
                >
                  {label}
                </button>
                {s.valid === false ? <Badge tone="err">{t("cad.solids.invalid")}</Badge> : null}
              </div>
              <select
                value={own}
                disabled={readOnly || library === null}
                aria-label={t("cad.solids.materialOf", { name: label })}
                onChange={(e) => {
                  const by = { ...materials.by_solid };
                  if (e.target.value) by[s.key] = e.target.value;
                  else delete by[s.key];
                  onChangeMaterials({ ...materials, by_solid: by });
                }}
                className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
                style={{ ...selectStyle, padding: "4px 8px", fontSize: "12px" }}
              >
                <option value="">{defaultName ? t("cad.solids.inherit", { name: defaultName }) : t("cad.solids.noMaterial")}</option>
                {own && !byId.has(own) ? <option value={own}>{own}</option> : null}
                {materialOptions}
              </select>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5" style={metaStyle}>
                <span>
                  {t("cad.solids.volume")} {typeof s.volume_mm3 === "number" ? formatVolume(s.volume_mm3) : "—"}
                </span>
                {row?.massKg != null ? (
                  <>
                    <span style={{ color: "var(--ink-primary)" }}>
                      {t("cad.solids.mass")} {formatMass(row.massKg)}
                    </span>
                    <span>{t("cad.solids.density", { rho: trim(row.densityKgM3 ?? 0) })}</span>
                  </>
                ) : null}
                {row?.unknownMaterial && effective ? <span style={{ color: "var(--warning)" }}>{t("cad.solids.unknownMaterial", { id: effective })}</span> : null}
              </div>
            </li>
          );
        })}
      </ul>

      <section aria-label={t("cad.solids.totals")} className="flex flex-col gap-1 rounded-lg px-3 py-2" style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.08)" }}>
        <span style={microLabel}>{t("cad.solids.totals")}</span>
        <Metric label={t("cad.solids.totalVolume")} value={formatVolume(summary.totalVolumeMm3)} />
        {summary.totalMassKg > 0 ? (
          <>
            <Metric label={t("cad.solids.totalMass")} value={formatMass(summary.totalMassKg)} strong />
            <Metric label={t("cad.solids.totalWeight")} value={`${trim(summary.totalWeightN)} N`} />
            {summary.centerOfMassMm ? (
              <Metric label={t("cad.solids.com")} value={`(${summary.centerOfMassMm.map(trim).join(", ")}) mm`} />
            ) : null}
            {summary.principalKgM2 ? (
              <Metric label={t("cad.solids.principal")} value={summary.principalKgM2.map(trim).join(" · ")} />
            ) : null}
            {summary.inertiaKgM2 ? (
              <div className="flex flex-col gap-0.5">
                <span style={metaStyle}>{t("cad.solids.inertia")}</span>
                <table style={{ ...metaStyle, borderCollapse: "collapse" }}>
                  <tbody>
                    {summary.inertiaKgM2.map((rowI, i) => (
                      <tr key={i}>
                        {rowI.map((v, j) => (
                          <td key={j} style={{ padding: "1px 6px 1px 0", textAlign: "right", color: i === j ? "var(--ink-primary)" : "var(--ink-dim)" }}>
                            {trim(v)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </>
        ) : (
          <span style={hintStyle}>{t("cad.solids.noMass")}</span>
        )}
        {summary.unassigned > 0 && summary.totalMassKg > 0 ? <span style={{ ...hintStyle, color: "var(--warning)" }}>{t("cad.solids.unassigned", { n: summary.unassigned })}</span> : null}
      </section>
      {freeMode ? <p style={hintStyle}>{t("cad.solids.namingHint")}</p> : null}
    </div>
  );
}

function Metric({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline gap-2">
      <span style={metaStyle}>{label}</span>
      <span className="flex-1" />
      <span style={{ ...metaStyle, color: strong ? "var(--electric-bright)" : "var(--ink-primary)", fontWeight: strong ? 600 : 400 }}>{value}</span>
    </div>
  );
}

const microLabel: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "10px",
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: "var(--ink-dim)",
};

const metaStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "11px",
  color: "var(--ink-muted)",
};

const hintStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "11px",
  lineHeight: 1.45,
  color: "var(--ink-dim)",
  margin: 0,
};

const selectStyle: React.CSSProperties = { ...inputStyle, fontSize: "12px", padding: "6px 8px" };

const linkButton: React.CSSProperties = {
  background: "transparent",
  border: "none",
  padding: 0,
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "11px",
  color: "var(--electric-bright)",
  cursor: "pointer",
};

export default SolidsPanel;
