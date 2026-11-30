"use client";

// CadStatusBar (CV-1; CV-0-CONTRATO-VISUAL §3.10) — unidades · filtro de selección · resumen
// contextual · estado de regeneración (con icono y texto, no sólo color) · preajuste de ratón.
// Es cromo fijo del lienzo que despacha acciones del editor (`select.filter.*`, `nav.preset`);
// aristas y vértices se ven apagados con su motivo hasta CV-3.

import { useState } from "react";
import { filterSupported, NAV_PRESETS, SELECTION_FILTERS, type NavPreset, type SelectionFilter } from "@/lib/cadNavigation";
import { useT } from "@/lib/i18n";
import { CadIcon } from "./CadIcon";
import { MenuRow, MONO, Popover, focusRing } from "./shellUi";

export type RegenStatus = { kind: "ok" } | { kind: "running" } | { kind: "error"; label: string } | { kind: "stale" } | { kind: "none" };

export interface CadStatusBarProps {
  filter: SelectionFilter;
  onFilter: (f: SelectionFilter) => void;
  preset: NavPreset;
  onPreset: (p: NavPreset) => void;
  regen: RegenStatus;
  /** Resumen contextual (herramienta activa, retroceso…). */
  summary?: string | null;
  notice?: string | null;
}

export function CadStatusBar({ filter, onFilter, preset, onPreset, regen, summary, notice }: CadStatusBarProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <footer
      aria-label={t("cad.shell.status.label")}
      className="flex shrink-0 flex-wrap items-center"
      style={{ minHeight: 26, padding: "0 12px", gap: 14, background: "var(--surface-0)", borderTop: "1px solid var(--border)", fontSize: "11.5px", color: "var(--ink-muted)" }}
    >
      <span style={{ fontFamily: MONO }}>{t("cad.shell.status.units")}</span>
      <div role="group" aria-label={t("cad.shell.status.filter")} className="flex items-center" style={{ gap: 4 }}>
        <span style={{ color: "var(--ink-dim)", marginRight: 2 }}>{t("cad.shell.status.select")}</span>
        {SELECTION_FILTERS.map((f) => {
          const on = filter === f;
          const ok = filterSupported(f);
          return (
            <button
              key={f}
              type="button"
              aria-pressed={on}
              aria-disabled={!ok || undefined}
              title={ok ? undefined : t("cad.shell.status.filterLater")}
              onClick={() => (ok ? onFilter(f) : undefined)}
              className={focusRing}
              style={{ height: 20, padding: "0 8px", border: 0, borderRadius: "var(--radius-sm)", background: on ? "var(--surface-3)" : "transparent", color: on ? "var(--ink-primary)" : ok ? "var(--ink-muted)" : "var(--ink-dim)", opacity: ok ? 1 : 0.6, fontSize: "11.5px", cursor: ok ? "pointer" : "default" }}
            >
              {t(`cad.shell.status.filters.${f}`)}
            </button>
          );
        })}
      </div>
      {summary ? <span className="truncate" style={{ color: "var(--ink-muted)" }}>{summary}</span> : null}
      {notice ? (
        <span className="inline-flex items-center truncate" style={{ gap: 4, color: "var(--warning)" }}>
          <CadIcon name="warning" />
          {notice}
        </span>
      ) : null}
      <span role="status" className="inline-flex items-center" style={{ marginLeft: "auto", gap: 5 }}>
        {regen.kind === "ok" ? (
          <>
            <CadIcon name="finish" style={{ color: "var(--success)" }} />
            {t("cad.shell.status.regenerated")}
          </>
        ) : regen.kind === "running" ? (
          <>
            <span aria-hidden="true" className="inline-block h-3 w-3 animate-spin rounded-full" style={{ border: "1.5px solid var(--ink-dim)", borderTopColor: "var(--electric)" }} />
            {t("cad.shell.status.regenerating")}
          </>
        ) : regen.kind === "error" ? (
          <>
            <CadIcon name="cancel" style={{ color: "var(--error)" }} />
            <span style={{ color: "var(--error)" }}>{t("cad.shell.status.errorIn", { label: regen.label })}</span>
          </>
        ) : regen.kind === "stale" ? (
          <>
            <CadIcon name="warning" style={{ color: "var(--warning)" }} />
            {t("cad.shell.status.stale")}
          </>
        ) : null}
      </span>
      <div className="relative">
        <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={`inline-flex items-center ${focusRing}`} style={{ gap: 4, border: 0, background: "transparent", color: "var(--ink-muted)", fontSize: "11.5px", cursor: "pointer", height: 22 }}>
          {t("cad.shell.status.mouse", { preset: t(`cad.shell.status.presets.${preset}`) })}
          <CadIcon name="chevron-down" />
        </button>
        <Popover open={open} onClose={() => setOpen(false)} label={t("cad.ui.nav.preset")} align="right" width={180} above>
            {NAV_PRESETS.map((p) => (
              <MenuRow
                key={p}
                icon={<CadIcon name={p === preset ? "finish" : "mouse"} />}
                label={t(`cad.shell.status.presets.${p}`)}
                onClick={() => {
                  setOpen(false);
                  onPreset(p);
                }}
              />
            ))}
        </Popover>
      </div>
    </footer>
  );
}
