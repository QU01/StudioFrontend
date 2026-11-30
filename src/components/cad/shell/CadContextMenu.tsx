"use client";

// CadContextMenu (CV-1; CV-0-CONTRATO-VISUAL §6.2, CV-0-CATALOGO §7) — menú contextual sobre una
// cara, un paso del árbol o el espacio vacío del visor. Las filas salen de `contextMenuModel`
// (catálogo, por `contexts`), nunca de una lista del cliente. Esc o clic fuera cierra; se
// recoloca para no salirse de la ventana; las flechas recorren las filas.

import { useEffect, useLayoutEffect, useRef } from "react";
import type { CadCommand, CommandState, ContextMenuModel } from "@/lib/cadCommands";
import { useT } from "@/lib/i18n";
import { CadIcon } from "./CadIcon";
import { MenuRow, MenuSeparator, commandLabel, floatBox, shortcutText, tOrNull } from "./shellUi";

export interface CadContextMenuProps {
  x: number;
  y: number;
  header?: string | null;
  model: ContextMenuModel;
  stateOf: (cmd: CadCommand) => CommandState;
  onRun: (cmd: CadCommand) => void;
  onClose: () => void;
}

export function CadContextMenu({ x, y, header, model, stateOf, onRun, onClose }: CadContextMenuProps) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);

  // Recolocación (mutación directa del estilo, sin estado): que no se salga de la ventana.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth || r.right;
    const vh = window.innerHeight || r.bottom;
    el.style.left = `${Math.max(8, Math.min(x, vw - r.width - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(y, vh - r.height - 8))}px`;
    el.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled])')?.focus();
  }, [x, y]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const rows = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
      if (rows.length === 0) return;
      e.preventDefault();
      const i = rows.indexOf(document.activeElement as HTMLElement);
      const next = e.key === "ArrowDown" ? (i + 1) % rows.length : (i - 1 + rows.length) % rows.length;
      rows[next]?.focus();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={t("cad.shell.context.label")}
      className="fixed z-50 flex flex-col"
      style={{ ...floatBox, left: x, top: y, minWidth: 220, maxWidth: 280, padding: 4 }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {header ? (
        <div className="truncate" style={{ height: 24, lineHeight: "24px", padding: "0 10px", fontSize: "11.5px", color: "var(--ink-dim)" }}>
          {header}
        </div>
      ) : null}
      {model.sections.map((section, i) => (
        <div key={i} className="flex flex-col">
          {i > 0 ? <MenuSeparator /> : null}
          {section.map((cmd) => {
            const st = stateOf(cmd);
            const destructive = cmd.action === "delete";
            return (
              <MenuRow
                key={cmd.id}
                icon={<CadIcon name={cmd.icon} />}
                label={commandLabel(t, cmd)}
                shortcut={shortcutText(t, cmd.shortcut)}
                disabled={!st.enabled}
                reason={st.reasonKey ? (tOrNull(t, st.reasonKey) ?? st.reasonKey) : null}
                tone={destructive ? "error" : cmd.icon === "script" || cmd.icon === "quo" ? "script" : undefined}
                onClick={() => {
                  onClose();
                  onRun(cmd);
                }}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}
