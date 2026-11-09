"use client";

// Lista de sólidos del último preview (también en script libre): búsqueda, visibilidad,
// sólido destacado (también al hacer clic en el visor), nombre visible, material por sólido
// (color de render) y propiedades másicas del conjunto (masa, peso, centro de masas,
// inercia). Pensada para ensamblajes de cientos de piezas: filas compactas, el selector de
// material sólo en la fila seleccionada, asignación en lote a lo filtrado y «mostrar más».
// El inventario lo calcula el worker con el preview; la librería de materiales es la del
// solver FEM, y materiales y nombres se guardan en el borrador.

import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, EyeOff, ScanSearch, Search } from "lucide-react";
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
  type SolidMass,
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
  /** Nombres visibles por clave (`solid_labels` del borrador). */
  labels?: Record<string, string>;
  /** Renombrar (cadena vacía ⇒ quitar la etiqueta y volver al nombre del script). */
  onRename?: (key: string, name: string) => void;
  /** Encuadrar el sólido en el visor. */
  onFrame?: (index: number) => void;
  readOnly?: boolean;
  /** El inventario es del último preview correcto, no del árbol actual. */
  outdated?: boolean;
  /** Borrador en script libre (pista para nombrar sólidos con `solid_names`). */
  freeMode?: boolean;
  saveError?: string | null;
}

/** Filas que se pintan de golpe; el resto con «mostrar más» (ensamblajes de cientos). */
const PAGE = 150;
const NO_LABELS: Record<string, string> = {};

const rgbCss = (c: readonly [number, number, number]) =>
  `rgb(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)})`;

/** Nombre visible: etiqueta del borrador, nombre del script o «Sólido N». */
export function solidLabel(t: ReturnType<typeof useT>, s: CadSolidInfo, labels?: Record<string, string>): string {
  return labels?.[s.key] || s.name || t("cad.solids.unnamed", { n: s.index + 1 });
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
  labels = NO_LABELS,
  onRename,
  onFrame,
  readOnly = false,
  outdated = false,
  freeMode = false,
  saveError = null,
}: SolidsPanelProps) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  const rowRefs = useRef(new Map<number, HTMLLIElement>());
  const lib = useMemo(() => library ?? [], [library]);
  const byId = useMemo(() => new Map(lib.map((m) => [m.id, m])), [lib]);
  const summary = useMemo(() => massSummary(solids, materials, lib), [solids, materials, lib]);
  const massByIndex = useMemo(() => new Map<number, SolidMass>(summary.rows.map((r) => [r.index, r])), [summary]);
  const defaultName = materials.default ? byId.get(materials.default)?.name ?? materials.default : null;

  const needle = query.trim().toLowerCase();
  const filtered = useMemo(
    () => (needle ? solids.filter((s) => solidLabel(t, s, labels).toLowerCase().includes(needle) || s.key.toLowerCase().includes(needle)) : solids),
    [solids, labels, needle, t],
  );
  const visible = filtered.slice(0, shown);
  const focusRow = focus !== null ? solids.find((s) => s.index === focus) ?? null : null;
  // La fila seleccionada (p. ej. al hacer clic en el visor) siempre se pinta, aunque quede
  // fuera del filtro o de la página.
  const pinned = focusRow && !visible.some((s) => s.index === focusRow.index) ? focusRow : null;

  useEffect(() => {
    if (focus === null) return;
    rowRefs.current.get(focus)?.scrollIntoView({ block: "nearest" });
  }, [focus]);

  const materialOptions = lib.map((m) => (
    <option key={m.id} value={m.id}>
      {m.name}
    </option>
  ));

  if (solids.length === 0) {
    return (
      <div className="flex flex-col gap-3 p-4">
        <Notice tone="info">{t("cad.solids.empty")}</Notice>
        {freeMode ? <p style={hintStyle}>{t("cad.solids.namingHint")}</p> : null}
      </div>
    );
  }

  const assignAll = (keys: string[], id: string) => {
    const by = { ...materials.by_solid };
    for (const k of keys) {
      if (id) by[k] = id;
      else delete by[k];
    }
    onChangeMaterials({ ...materials, by_solid: by });
  };

  const renderRow = (s: CadSolidInfo) => {
    const label = solidLabel(t, s, labels);
    const own = materials.by_solid[s.key] ?? "";
    const effective = solidMaterialId(materials, s.key);
    const color = effective ? materialColor(effective, lib) : null;
    const row = massByIndex.get(s.index);
    const isHidden = hidden.has(s.index);
    const isFocus = focus === s.index;
    const matName = effective ? byId.get(effective)?.name ?? effective : t("cad.solids.noMaterial");
    return (
      <li
        key={`${s.index}-${s.key}`}
        ref={(el) => {
          if (el) rowRefs.current.set(s.index, el);
          else rowRefs.current.delete(s.index);
        }}
        className="flex flex-col gap-1 rounded-lg px-2 py-1"
        style={{
          background: isFocus ? "var(--surface-2)" : "transparent",
          border: `1px solid ${isFocus ? "var(--electric)" : "transparent"}`,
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
            className="flex min-w-0 flex-1 flex-col text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
            style={{ background: "transparent", border: "none", padding: 0, cursor: "pointer" }}
          >
            <span className="truncate" style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12px", fontWeight: 600, color: "var(--ink-primary)" }}>
              {label}
            </span>
            {!isFocus ? (
              <span className="truncate" style={metaStyle}>
                {matName}
                {row?.massKg != null ? ` · ${formatMass(row.massKg)}` : ""}
              </span>
            ) : null}
          </button>
          {s.valid === false ? <Badge tone="err">{t("cad.solids.invalid")}</Badge> : null}
          {onFrame && s.bbox ? (
            <button
              type="button"
              aria-label={t("cad.solids.frameNamed", { name: label })}
              title={t("cad.solids.frameNamed", { name: label })}
              onClick={() => {
                onFocus(s.index);
                onFrame(s.index);
              }}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
              style={{ background: "transparent", border: "none", padding: 0, color: "var(--ink-dim)" }}
            >
              <ScanSearch size={14} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        {isFocus ? (
          <div className="flex flex-col gap-1 pb-1 pl-8">
            {onRename ? (
              <input
                key={`${s.key}:${labels[s.key] ?? ""}`}
                defaultValue={label}
                maxLength={120}
                disabled={readOnly}
                aria-label={t("cad.solids.rename", { name: label })}
                title={t("cad.solids.renameHint")}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                }}
                onBlur={(e) => {
                  const value = e.target.value.trim();
                  if (value === label) return;
                  // El nombre del script (o «Sólido N») no se guarda como etiqueta.
                  onRename(s.key, value === (s.name || t("cad.solids.unnamed", { n: s.index + 1 })) ? "" : value);
                }}
                style={{ ...selectStyle, padding: "4px 8px" }}
              />
            ) : null}
            <select
              value={own}
              disabled={readOnly || library === null}
              aria-label={t("cad.solids.materialOf", { name: label })}
              onChange={(e) => assignAll([s.key], e.target.value)}
              className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
              style={{ ...selectStyle, padding: "4px 8px" }}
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
              {label !== s.key ? <span style={{ color: "var(--ink-dim)" }}>{s.key}</span> : null}
              {row?.unknownMaterial && effective ? <span style={{ color: "var(--warning)" }}>{t("cad.solids.unknownMaterial", { id: effective })}</span> : null}
            </div>
          </div>
        ) : null}
      </li>
    );
  };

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

      <label className="flex items-center gap-2 rounded-lg px-2" style={{ ...inputStyle, padding: "4px 8px" }}>
        <Search size={14} aria-hidden="true" style={{ color: "var(--ink-dim)" }} />
        <input
          type="search"
          value={query}
          placeholder={t("cad.solids.searchPlaceholder")}
          aria-label={t("cad.solids.search")}
          onChange={(e) => {
            setQuery(e.target.value);
            setShown(PAGE);
          }}
          className="min-w-0 flex-1 focus-visible:outline-none"
          style={{ background: "transparent", border: "none", color: "var(--ink-primary)", fontFamily: "var(--quasar-font-mono)", fontSize: "12px" }}
        />
      </label>

      <div className="flex items-center gap-2">
        <span style={microLabel}>
          {needle ? t("cad.solids.matches", { n: filtered.length, total: solids.length }) : t("cad.solids.count", { n: solids.length })}
        </span>
        <span className="flex-1" />
        {hidden.size > 0 ? (
          <button type="button" onClick={onShowAll} style={linkButton}>
            {t("cad.solids.showAll")}
          </button>
        ) : null}
      </div>

      {needle && filtered.length > 0 ? (
        <select
          value=""
          disabled={readOnly || library === null}
          aria-label={t("cad.solids.bulkAssign", { n: filtered.length })}
          onChange={(e) => {
            if (e.target.value === "__keep__") return;
            assignAll(filtered.map((s) => s.key), e.target.value === "__inherit__" ? "" : e.target.value);
          }}
          className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
          style={selectStyle}
        >
          <option value="">{t("cad.solids.bulkAssign", { n: filtered.length })}</option>
          <option value="__inherit__">{t("cad.solids.bulkInherit")}</option>
          {materialOptions}
        </select>
      ) : null}

      <ul className="flex flex-col gap-0.5" aria-label={t("cad.solids.title")}>
        {pinned ? renderRow(pinned) : null}
        {visible.map(renderRow)}
      </ul>
      {filtered.length > shown ? (
        <button type="button" onClick={() => setShown((n) => n + PAGE * 2)} style={{ ...linkButton, alignSelf: "flex-start" }}>
          {t("cad.solids.showMore", { n: Math.min(PAGE * 2, filtered.length - shown), rest: filtered.length - shown })}
        </button>
      ) : null}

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
