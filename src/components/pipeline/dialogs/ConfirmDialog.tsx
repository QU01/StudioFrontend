"use client";

import { useId } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useT } from "@/lib/i18n";

/**
 * S12 confirmations. One component for the four flows that are not the node-delete popover
 * (`DeleteNodePopover`, 11.5-15): clear the canvas, replace the canvas, leave with unsaved
 * changes and restore an old version. The initial focus is always the safe action.
 */
export type ConfirmKind = "clear" | "replace" | "leave" | "restore";

export interface ConfirmVars {
  nodes?: number;
  edges?: number;
  name?: string;
  version?: number;
  next?: number;
  dirty?: boolean;
}

export interface ConfirmDialogContentProps {
  kind: ConfirmKind;
  vars?: ConfirmVars;
  onPrimary: () => void;
  onSecondary?: () => void;
  onCancel: () => void;
}

export interface ConfirmDialogProps extends ConfirmDialogContentProps {
  open: boolean;
}

type ActionTone = "primary" | "danger" | "ghostDanger" | "cancel";

const BUTTON_STYLE = {
  height: 36,
  borderRadius: 10,
  padding: "0 12px",
  fontSize: 14,
  fontWeight: 600,
  cursor: "pointer",
} as const;

function toneStyle(tone: ActionTone): React.CSSProperties {
  switch (tone) {
    case "danger":
      return { ...BUTTON_STYLE, background: "var(--error)", border: "1px solid var(--error)", color: "var(--surface-0)" };
    case "ghostDanger":
      return { ...BUTTON_STYLE, background: "transparent", border: "1px solid transparent", color: "var(--error)" };
    case "cancel":
      return { ...BUTTON_STYLE, background: "transparent", border: "1px solid rgba(255,255,255,0.10)", color: "var(--ink-primary)" };
    default:
      return { ...BUTTON_STYLE, background: "var(--surface-3)", border: "1px solid rgba(255,255,255,0.10)", color: "var(--ink-primary)" };
  }
}

function countLabel(t: ReturnType<typeof useT>, value: number | undefined, one: string, other: string): string {
  return value === 1 ? t(one) : t(other, { count: value ?? 0 });
}

function copyOf(t: ReturnType<typeof useT>, kind: ConfirmKind, vars: ConfirmVars) {
  switch (kind) {
    case "clear":
      return {
        title: t("pipeline.confirm.clearTitle"),
        body: t("pipeline.confirm.clearBody", {
          nodes: countLabel(t, vars.nodes, "pipeline.count.nodesOne", "pipeline.count.nodesOther"),
          edges: countLabel(t, vars.edges, "pipeline.count.edgesOne", "pipeline.count.edgesOther"),
        }),
        primary: t("pipeline.confirm.clearConfirm"),
        primaryTone: "danger" as ActionTone,
        secondary: undefined,
        secondaryTone: "ghostDanger" as ActionTone,
      };
    case "replace":
      return {
        title: t("pipeline.confirm.replaceTitle"),
        body: t("pipeline.confirm.replaceBody", { name: vars.name ?? "" }),
        primary: t("pipeline.confirm.replaceSave"),
        primaryTone: "primary" as ActionTone,
        secondary: t("pipeline.confirm.replaceDiscard"),
        secondaryTone: "ghostDanger" as ActionTone,
      };
    case "leave":
      return {
        title: t("pipeline.confirm.leaveTitle"),
        body: t("pipeline.confirm.leaveBody", { name: vars.name ?? "" }),
        primary: t("pipeline.confirm.leaveSave"),
        primaryTone: "primary" as ActionTone,
        secondary: t("pipeline.confirm.leaveDiscard"),
        secondaryTone: "ghostDanger" as ActionTone,
      };
    default:
      return {
        title: t("pipeline.confirm.restoreTitle", { version: vars.version ?? 0 }),
        body: t("pipeline.confirm.restoreBody", { version: vars.version ?? 0, next: vars.next ?? 0 }) +
          (vars.dirty ? ` ${t("pipeline.confirm.restoreDirty")}` : ""),
        primary: t("pipeline.confirm.restoreConfirm", { next: vars.next ?? 0 }),
        primaryTone: "primary" as ActionTone,
        secondary: undefined,
        secondaryTone: "ghostDanger" as ActionTone,
      };
  }
}

/** S12 content: 480 px `chrome.card`, initial focus on «Seguir editando», destructive text in --error. */
export function ConfirmDialogContent({ kind, vars = {}, onPrimary, onSecondary, onCancel }: ConfirmDialogContentProps) {
  const t = useT();
  const id = useId();
  const titleId = `${id}-title`;
  const bodyId = `${id}-body`;
  const copy = copyOf(t, kind, vars);

  return (
    <div aria-labelledby={titleId} aria-describedby={bodyId} className="flex flex-col gap-3">
      <h2 id={titleId} className="text-sm font-semibold text-[var(--ink-primary)]" style={{ margin: 0 }}>{copy.title}</h2>
      <p id={bodyId} className="text-sm text-[var(--ink-muted)]" style={{ margin: 0 }}>{copy.body}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onPrimary} style={toneStyle(copy.primaryTone)}>{copy.primary}</button>
        {copy.secondary !== undefined && (
          <button type="button" onClick={onSecondary} style={toneStyle(copy.secondaryTone)}>{copy.secondary}</button>
        )}
        <button type="button" autoFocus onClick={onCancel} style={toneStyle("cancel")}>{t("pipeline.confirm.cancel")}</button>
      </div>
    </div>
  );
}

/** S12: the modal wrapper. Esc and a click outside cancel; the safe action keeps the initial focus. */
export function ConfirmDialog({ open, kind, vars, onPrimary, onSecondary, onCancel }: ConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onCancel(); }}>
      <DialogContent showCloseButton={false} role="alertdialog" aria-modal="true"
        className="max-w-[480px] gap-0 rounded-[14px] p-6 sm:max-w-[480px]"
        style={{ background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--ink-primary)" }}>
        <ConfirmDialogContent kind={kind} vars={vars} onPrimary={onPrimary} onSecondary={onSecondary} onCancel={onCancel} />
      </DialogContent>
    </Dialog>
  );
}
