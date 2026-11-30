"use client";

// CadRibbon (CV-1; CV-0-CONTRATO-VISUAL §3.2–§3.3) — pestañas y cinta GENERADAS del catálogo
// (`ribbonModel`). Ningún botón se declara aquí: si el schema no trae metadatos de comando, la
// cinta lo dice (aviso) y no pinta nada inventado. Botón apagado: `aria-disabled`, opacidad 0,45
// y el motivo en el tooltip (no sólo color). Variantes en el desplegable del botón; comandos sin
// hueco en «Más».

import { useState } from "react";
import type { CadCommand, CommandState, RibbonTab, CatalogStatus } from "@/lib/cadCommands";
import { useT } from "@/lib/i18n";
import { CadIcon } from "./CadIcon";
import { MenuRow, MONO, Popover, commandLabel, focusRing, shortcutText, tOrNull } from "./shellUi";

export interface CadRibbonProps {
  tabs: RibbonTab[];
  activeTab: string | null;
  onTab: (tab: string) => void;
  stateOf: (cmd: CadCommand) => CommandState;
  /** Comando de la herramienta activa (botón pulsado). */
  pressedId: string | null;
  onRun: (cmd: CadCommand) => void;
  status: CatalogStatus;
  opsWithoutCommand: number;
}

const SCRIPT_COLORED = new Set(["script", "quo"]);
const PRIMARY_COLORED = new Set(["sketch", "finish"]);

export function CadRibbon({ tabs, activeTab, onTab, stateOf, pressedId, onRun, status, opsWithoutCommand }: CadRibbonProps) {
  const t = useT();
  const [open, setOpen] = useState<string | null>(null);
  const current = tabs.find((x) => x.tab === activeTab) ?? tabs[0] ?? null;

  const tooltip = (cmd: CadCommand, st: CommandState): string => {
    const label = commandLabel(t, cmd);
    const sc = shortcutText(t, cmd.shortcut);
    const help = tOrNull(t, cmd.help_key);
    const head = sc ? `${label} (${sc})` : label;
    const reason = st.reasonKey ? (tOrNull(t, st.reasonKey) ?? st.reasonKey) : null;
    return [reason ? t("cad.ribbon.disabledTip", { label: head, reason }) : head, help].filter(Boolean).join("\n");
  };

  const button = (cmd: CadCommand) => {
    const st = stateOf(cmd);
    const pressed = pressedId === cmd.id;
    const color = !st.enabled
      ? "var(--ink-dim)"
      : pressed
        ? "var(--ink-primary)"
        : SCRIPT_COLORED.has(cmd.icon)
          ? "var(--script)"
          : PRIMARY_COLORED.has(cmd.icon)
            ? "var(--ink-primary)"
            : "var(--ink-muted)";
    const sc = shortcutText(t, cmd.shortcut);
    return (
      <button
        key={cmd.id}
        type="button"
        aria-pressed={pressed}
        aria-disabled={!st.enabled || undefined}
        title={tooltip(cmd, st)}
        onClick={() => (st.enabled ? onRun(cmd) : undefined)}
        className={`flex flex-col items-center hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)] ${focusRing}`}
        style={{
          gap: 5,
          minWidth: 58,
          padding: "7px 6px 5px",
          border: 0,
          borderRadius: "var(--radius-control)",
          background: pressed ? "var(--selection-bg)" : "transparent",
          boxShadow: pressed ? "inset 0 0 0 1px var(--electric-dim)" : undefined,
          color,
          opacity: st.enabled ? 1 : 0.45,
          fontSize: "11px",
          fontWeight: 500,
          lineHeight: 1.2,
          whiteSpace: "nowrap",
          cursor: st.enabled ? "pointer" : "default",
        }}
      >
        <CadIcon name={cmd.icon} size={20} />
        <span>{commandLabel(t, cmd)}</span>
        {sc ? <span style={{ fontFamily: MONO, fontSize: "9.5px", color: "var(--ink-dim)" }}>{sc}</span> : null}
      </button>
    );
  };

  if (tabs.length === 0) {
    return (
      <div role="status" className="flex shrink-0 items-center px-4" style={{ minHeight: 40, background: "var(--surface-1)", borderBottom: "1px solid var(--border)", color: "var(--warning)", fontSize: "12px", gap: 8 }}>
        <CadIcon name="warning" />
        <span>{t("cad.shell.degraded.missing")}</span>
      </div>
    );
  }

  return (
    <div className="flex shrink-0 flex-col" style={{ background: "var(--surface-1)", borderBottom: "1px solid var(--border)" }}>
      <div role="tablist" aria-label={t("cad.ribbon.label")} className="flex items-end" style={{ height: 34, padding: "0 12px", gap: 2 }}>
        {tabs.map((tab) => {
          const on = current?.tab === tab.tab;
          const accent = tab.contextual ? "var(--script)" : "var(--electric)";
          return (
            <button
              key={tab.tab}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => onTab(tab.tab)}
              className={focusRing}
              style={{
                height: 30,
                padding: "0 14px",
                border: 0,
                borderBottom: `2px solid ${on ? accent : "transparent"}`,
                background: "transparent",
                color: on ? "var(--ink-primary)" : tab.contextual ? "var(--script)" : "var(--ink-muted)",
                fontWeight: on ? 600 : 400,
                fontSize: "12.5px",
                cursor: "pointer",
              }}
            >
              {tOrNull(t, `cad.ribbon.tabs.${tab.tab}`) ?? tab.tab}
            </button>
          );
        })}
      </div>
      {current ? (
        <div
          role="toolbar"
          aria-label={tOrNull(t, `cad.ribbon.toolbar.${current.tab}`) ?? current.tab}
          className="flex overflow-x-auto"
          style={{ padding: "6px 2px 0" }}
        >
          {current.groups.map((g, gi) => (
            <div
              key={g.group}
              role="group"
              aria-label={tOrNull(t, `cad.ribbon.groups.${g.tab}_${g.group}`) ?? g.group}
              className="flex flex-col"
              style={{ gap: 2, padding: "0 10px", borderRight: gi === current.groups.length - 1 ? undefined : "1px solid var(--border)" }}
            >
              <div className="flex flex-1 items-start" style={{ gap: 2 }}>
                {g.buttons.map((b) =>
                  b.variants.length === 0 ? (
                    button(b.command)
                  ) : (
                    <div key={b.command.id} className="relative flex items-start">
                      {button(b.command)}
                      <button
                        type="button"
                        aria-haspopup="menu"
                        aria-expanded={open === b.command.id}
                        aria-label={t("cad.ribbon.variants", { label: commandLabel(t, b.command) })}
                        title={t("cad.ribbon.variants", { label: commandLabel(t, b.command) })}
                        onClick={() => setOpen((o) => (o === b.command.id ? null : b.command.id))}
                        className={`hover:bg-[var(--surface-3)] ${focusRing}`}
                        style={{ alignSelf: "stretch", width: 14, border: 0, borderRadius: "var(--radius-sm)", background: "transparent", color: "var(--ink-muted)", cursor: "pointer", padding: 0 }}
                      >
                        <CadIcon name="chevron-down" size={14} />
                      </button>
                      <Popover open={open === b.command.id} onClose={() => setOpen(null)} label={t("cad.ribbon.variants", { label: commandLabel(t, b.command) })}>
                        {[b.command, ...b.variants].map((v) => {
                          const st = stateOf(v);
                          return (
                            <MenuRow
                              key={v.id}
                              icon={<CadIcon name={v.icon} />}
                              label={commandLabel(t, v)}
                              shortcut={shortcutText(t, v.shortcut)}
                              disabled={!st.enabled}
                              reason={st.reasonKey ? (tOrNull(t, st.reasonKey) ?? st.reasonKey) : null}
                              onClick={() => {
                                setOpen(null);
                                onRun(v);
                              }}
                            />
                          );
                        })}
                      </Popover>
                    </div>
                  ),
                )}
                {g.more.length > 0 ? (
                  <div className="relative">
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={open === `more:${g.group}`}
                      onClick={() => setOpen((o) => (o === `more:${g.group}` ? null : `more:${g.group}`))}
                      className={`flex flex-col items-center hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)] ${focusRing}`}
                      style={{ gap: 5, minWidth: 58, padding: "7px 6px 5px", border: 0, borderRadius: "var(--radius-control)", background: "transparent", color: "var(--ink-muted)", fontSize: "11px", fontWeight: 500, lineHeight: 1.2, cursor: "pointer" }}
                    >
                      <CadIcon name="more" size={20} />
                      <span className="inline-flex items-center" style={{ gap: 2 }}>
                        {t("cad.ribbon.more")}
                        <CadIcon name="chevron-down" size={14} />
                      </span>
                    </button>
                    <Popover open={open === `more:${g.group}`} onClose={() => setOpen(null)} label={t("cad.ribbon.more")}>
                      {g.more.map((m) => {
                        const st = stateOf(m);
                        return (
                          <MenuRow
                            key={m.id}
                            icon={<CadIcon name={m.icon} />}
                            label={commandLabel(t, m)}
                            shortcut={shortcutText(t, m.shortcut)}
                            disabled={!st.enabled}
                            reason={st.reasonKey ? (tOrNull(t, st.reasonKey) ?? st.reasonKey) : null}
                            onClick={() => {
                              setOpen(null);
                              onRun(m);
                            }}
                          />
                        );
                      })}
                    </Popover>
                  </div>
                ) : null}
              </div>
              <div style={{ fontSize: "10px", letterSpacing: ".06em", textTransform: "uppercase", color: "var(--ink-dim)", textAlign: "center", paddingBottom: 5 }}>
                {tOrNull(t, `cad.ribbon.groups.${g.tab}_${g.group}`) ?? g.group}
              </div>
            </div>
          ))}
        </div>
      ) : null}
      {status === "partial" && opsWithoutCommand > 0 ? (
        <div role="status" className="flex items-center px-4" style={{ gap: 6, padding: "2px 16px 4px", color: "var(--warning)", fontSize: "11.5px" }}>
          <CadIcon name="warning" />
          {t("cad.shell.degraded.partial", { n: opsWithoutCommand })}
        </div>
      ) : null}
    </div>
  );
}
