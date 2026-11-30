"use client";

// CadCommandPalette (CV-1; CV-0-CONTRATO-VISUAL §6.1) — paleta de comandos (tecla S): busca en
// los comandos del catálogo, los pasos del diseño y los parámetros; recientes primero. Esc
// cierra, ↑/↓ mueven, Intro ejecuta, Tab cambia de sección. Un comando apagado se ve en
// `--ink-dim` con su motivo en lugar de la ruta y no se ejecuta. La búsqueda es `lib/cadPalette`.

import { useMemo, useState } from "react";
import { flattenSections, matchRanges, nextSectionStart, searchPalette, type PaletteItem } from "@/lib/cadPalette";
import { useT } from "@/lib/i18n";
import { CadIcon } from "./CadIcon";
import { MONO, floatBox, kbdStyle } from "./shellUi";

export interface CadCommandPaletteProps {
  items: PaletteItem[];
  recents: string[];
  activeTab: string | null;
  onClose: () => void;
  onRun: (item: PaletteItem) => void;
  /** Sin resultados: Intro abre QUO con el texto (si el editor puede). */
  onAskQuo?: (text: string) => void;
}

function Highlighted({ label, query }: { label: string; query: string }) {
  const r = matchRanges(label, query)[0];
  if (!r) return <>{label}</>;
  return (
    <>
      {label.slice(0, r[0])}
      <span style={{ fontWeight: 600, color: "var(--ink-primary)" }}>{label.slice(r[0], r[1])}</span>
      {label.slice(r[1])}
    </>
  );
}

export function CadCommandPalette({ items, recents, activeTab, onClose, onRun, onAskQuo }: CadCommandPaletteProps) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const sections = useMemo(() => searchPalette(items, query, recents, { activeTab }), [items, query, recents, activeTab]);
  const flat = useMemo(() => flattenSections(sections), [sections]);
  const current = Math.min(active, Math.max(flat.length - 1, 0));

  const run = (it: PaletteItem | undefined) => {
    if (!it || !it.enabled) return;
    onRun(it);
  };

  let row = -1;
  return (
    <div className="pointer-events-none absolute inset-x-0 z-40 flex justify-center px-4" style={{ top: 72 }}>
      <div
        role="dialog"
        aria-label={t("cad.shell.palette.label")}
        className="pointer-events-auto flex flex-col overflow-hidden"
        style={{ ...floatBox, width: 560, maxWidth: "calc(100vw - 32px)" }}
      >
        <label className="flex items-center" style={{ height: 40, gap: 8, padding: "0 12px", borderBottom: "1px solid var(--border)", color: "var(--ink-muted)" }}>
          <CadIcon name="search" />
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="cad-palette-list"
            aria-activedescendant={flat[current] ? `cad-pal-${current}` : undefined}
            aria-label={t("cad.shell.palette.placeholder")}
            placeholder={t("cad.shell.palette.placeholder")}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive(flat.length ? (current + 1) % flat.length : 0);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive(flat.length ? (current - 1 + flat.length) % flat.length : 0);
              } else if (e.key === "Tab") {
                e.preventDefault();
                setActive(nextSectionStart(sections, current));
              } else if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                if (flat.length) run(flat[current]);
                else if (query.trim() && onAskQuo) onAskQuo(query.trim());
              }
            }}
            className="min-w-0 flex-1 outline-none"
            style={{ background: "transparent", border: 0, color: "var(--ink-primary)", fontSize: "13px" }}
          />
          <span style={kbdStyle}>{t("cad.shell.keys.Escape")}</span>
        </label>
        <div id="cad-palette-list" role="listbox" aria-label={t("cad.shell.palette.label")} className="overflow-y-auto" style={{ maxHeight: 12 * 32 + 5 * 24, padding: "4px 0" }}>
          {flat.length === 0 ? (
            <div style={{ padding: "10px 12px", fontSize: "12.5px", color: "var(--ink-muted)" }}>
              {query.trim() && onAskQuo ? t("cad.shell.palette.empty", { q: query.trim() }) : t("cad.shell.palette.emptyNoQuo")}
            </div>
          ) : (
            sections.map((s) => (
              <div key={s.kind} role="group" aria-label={t(`cad.shell.palette.sections.${s.kind}`)}>
                <div style={{ padding: "6px 12px 2px", fontSize: "10px", letterSpacing: ".06em", textTransform: "uppercase", color: "var(--ink-dim)" }}>
                  {t(`cad.shell.palette.sections.${s.kind}`)}
                </div>
                {s.items.map((it) => {
                  row += 1;
                  const i = row;
                  const on = i === current;
                  return (
                    <div
                      key={`${s.kind}:${it.id}`}
                      id={`cad-pal-${i}`}
                      role="option"
                      aria-selected={on}
                      aria-disabled={!it.enabled || undefined}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => run(it)}
                      className="flex items-center"
                      style={{
                        height: 32,
                        gap: 10,
                        padding: "0 12px",
                        cursor: it.enabled ? "pointer" : "default",
                        background: on ? "var(--selection-bg)" : "transparent",
                        boxShadow: on ? "inset 2px 0 0 var(--electric)" : undefined,
                        color: it.enabled ? "var(--ink-muted)" : "var(--ink-dim)",
                      }}
                    >
                      <CadIcon name={it.icon ?? (it.kind === "param" ? "dimension" : "generic")} />
                      <span className="truncate" style={{ fontSize: "13px", fontFamily: it.kind === "param" ? MONO : undefined }}>
                        <Highlighted label={it.label} query={query} />
                      </span>
                      <span className="min-w-0 flex-1 truncate" style={{ fontSize: "11.5px", color: "var(--ink-dim)" }}>
                        {it.enabled ? it.path : it.reason}
                      </span>
                      {it.shortcut ? <span style={kbdStyle}>{it.shortcut}</span> : null}
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
