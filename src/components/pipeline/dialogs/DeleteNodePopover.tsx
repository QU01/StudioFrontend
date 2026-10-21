"use client";

import { useId } from "react";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { useT } from "@/lib/i18n";
import { chrome } from "@/lib/ui/chrome";

export interface DeleteNodePopoverProps {
  /** Names of the nodes about to be deleted (one for the floating bar, several for a multiple selection). */
  names: string[];
  /** Connections that go away with them. */
  edgeCount: number;
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** The element the popover hangs from (the floating bar's delete button). */
  anchor: Element | null;
}

export interface DeleteNodeConfirmContentProps {
  names: string[];
  edgeCount: number;
  onConfirm: () => void;
  onCancel: () => void;
}

/** S12 content: initial focus on the safe action, the destructive one in --error. Names go through React, never as HTML. */
export function DeleteNodeConfirmContent({ names, edgeCount, onConfirm, onCancel }: DeleteNodeConfirmContentProps) {
  const t = useT();
  const id = useId();
  const titleId = `${id}-title`;
  const bodyId = `${id}-body`;
  const one = names.length === 1;
  const title = one
    ? t("pipeline.confirm.deleteTitle", { name: names[0] })
    : t("pipeline.confirm.deleteManyTitle", { nodes: t("pipeline.count.nodesOther", { count: names.length }) });
  const edges = edgeCount === 1 ? t("pipeline.count.edgesOne") : t("pipeline.count.edgesOther", { count: edgeCount });
  const body = edgeCount > 0 ? t("pipeline.confirm.deleteBody", { edges }) : t("pipeline.confirm.deleteBodyNoEdges");
  const buttonStyle = { height: 36, borderRadius: 10, padding: "0 12px", fontSize: 14, fontWeight: 600, cursor: "pointer" } as const;
  return (
    <div role="alertdialog" aria-labelledby={titleId} aria-describedby={bodyId} style={{ display: "flex", flexDirection: "column", gap: 12, width: 320, padding: 16 }}>
      <h2 id={titleId} style={{ margin: 0, fontSize: 14, fontWeight: 600, color: "var(--ink-primary)" }}>{title}</h2>
      <p id={bodyId} style={{ margin: 0, fontSize: 14, color: "var(--ink-muted)" }}>{body}</p>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button type="button" autoFocus onClick={onCancel}
          style={{ ...buttonStyle, background: "transparent", border: "1px solid rgba(255,255,255,0.10)", color: "var(--ink-primary)" }}>{t("pipeline.confirm.cancel")}</button>
        <button type="button" onClick={onConfirm}
          style={{ ...buttonStyle, background: "var(--error)", border: "1px solid var(--error)", color: "var(--surface-0)" }}>{one ? t("pipeline.confirm.deleteConfirmOne") : t("pipeline.confirm.deleteConfirmOther")}</button>
      </div>
    </div>
  );
}

/** S12: deleting one or more nodes asks first, in a popover anchored to the floating bar. Esc and a click outside cancel. */
export function DeleteNodePopover({ names, edgeCount, open, onConfirm, onCancel, anchor }: DeleteNodePopoverProps) {
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={next => { if (!next) onCancel(); }}>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner anchor={anchor} side="top" align="start" sideOffset={8} className="z-50 outline-none">
          <PopoverPrimitive.Popup role="presentation" className="outline-none"
            style={{ borderRadius: 14, background: chrome.composer, border: "1px solid rgba(255,255,255,0.10)", boxShadow: "0 10px 24px rgba(0,0,0,0.4)" }}>
            <DeleteNodeConfirmContent names={names} edgeCount={edgeCount} onConfirm={onConfirm} onCancel={onCancel} />
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
