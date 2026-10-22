"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { CircleHelp, Copy, Eye, Trash2 } from "lucide-react";
import { QuoMark } from "@/components/agent/QuoMark";
import { useT } from "@/lib/i18n";
import { chrome } from "@/lib/ui/chrome";

export interface NodeToolbarProps {
  nodeIds: string[];
  onHowItWorks: () => void;
  onDuplicate: () => void;
  onAskQuo: () => void;
  onDelete: () => void;
  /** «Visualizar», primera acción, sólo cuando el nodo tiene salida en la corrida mostrada. */
  onView?: () => void;
}

/** Toolbar pattern: arrows move between buttons (wrapping), Home and End jump to the ends; anything else is ignored. */
export function toolbarNextIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  if (key === "ArrowRight") return (current + 1) % count;
  if (key === "ArrowLeft") return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

const BUTTON_CLASS = "nodrag nopan inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-3)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--electric)]";

/**
 * S3 floating bar of the selected node. It only draws and reports clicks: where it floats (8 px above the card, left
 * aligned) and when it is hidden (running, read-only views) belongs to whoever mounts it. With several nodes selected
 * the only action left is «Borrar {n} nodos».
 */
export function NodeToolbar({ nodeIds, onHowItWorks, onDuplicate, onAskQuo, onDelete, onView }: NodeToolbarProps) {
  const t = useT();
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  if (nodeIds.length === 0) return null;
  const single = nodeIds.length === 1;

  const actions = single
    ? [
        ...(onView ? [{ key: "view", label: t("pipeline.node.view"), onClick: onView, icon: <Eye size={16} aria-hidden="true" />, color: undefined }] : []),
        { key: "how", label: t("pipeline.node.howItWorks"), onClick: onHowItWorks, icon: <CircleHelp size={16} aria-hidden="true" />, color: undefined },
        { key: "duplicate", label: t("pipeline.node.duplicate"), onClick: onDuplicate, icon: <Copy size={16} aria-hidden="true" />, color: undefined },
        { key: "quo", label: t("pipeline.node.askQuoExplain"), onClick: onAskQuo, icon: <QuoMark size={18} color="var(--cyan)" />, color: "var(--cyan)" },
      ]
    : [];
  const deleteAction = {
    key: "delete", color: "var(--error)", onClick: onDelete, icon: <Trash2 size={16} aria-hidden="true" />,
    label: single ? t("pipeline.node.delete") : t("pipeline.node.deleteMany", { count: nodeIds.length }),
  };
  const all = [...actions, deleteAction];

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(ref.current?.querySelectorAll("button") ?? []);
    const current = buttons.findIndex(button => button === document.activeElement);
    const next = toolbarNextIndex(event.key, Math.max(current, 0), buttons.length);
    if (next === null) return;
    event.preventDefault();
    setActive(next);
    buttons[next]?.focus();
  };

  return (
    <div ref={ref} role="toolbar" aria-label={t("pipeline.node.toolbarAria")} aria-orientation="horizontal" onKeyDown={onKeyDown}
      className="nodrag nopan"
      style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: 4, borderRadius: 12, background: chrome.composer, pointerEvents: "all",
        border: "1px solid rgba(255,255,255,0.10)", boxShadow: "0 10px 24px rgba(0,0,0,0.4)" }}>
      {all.map((action, index) => (
        <span key={action.key} style={{ display: "contents" }}>
          {action.key === "delete" && single && (
            <span role="separator" aria-orientation="vertical" style={{ width: 1, height: 16, background: "rgba(255,255,255,0.10)" }} />
          )}
          {action.key === "view" ? (
            <button type="button" tabIndex={index === active ? 0 : -1} onFocus={() => setActive(index)} onClick={action.onClick}
              className="nodrag nopan inline-flex h-8 items-center gap-2 rounded-lg px-3 text-xs font-semibold hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--electric-bright)]"
              style={{ background: "var(--electric)", color: "var(--surface-0)" }}>
              {action.icon}
              {action.label}
            </button>
          ) : (
            <button type="button" aria-label={action.label} title={action.label} tabIndex={index === active ? 0 : -1}
              onFocus={() => setActive(index)} onClick={action.onClick} className={BUTTON_CLASS}
              style={action.color ? { color: action.color } : undefined}>
              {action.icon}
            </button>
          )}
        </span>
      ))}
    </div>
  );
}
