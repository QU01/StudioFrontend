/**
 * S1 keyboard map (UI-SPEC L285). Pure: the surface reads the event and the focus owner, and decides what to do.
 * `metaKey` counts as Ctrl so a Mac keyboard resolves the same shortcuts.
 */
export type ShortcutAction = "undo" | "redo" | "save" | "run" | "addStep" | "delete" | "duplicate" | "escape";

/** Where the keyboard focus lives: the canvas, any text field, or QUO's composer. */
export type ShortcutFocus = "canvas" | "text" | "composer";

export interface ShortcutEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

const isMod = (event: ShortcutEvent) => event.ctrlKey || event.metaKey;

/**
 * Resolves one keydown into an action, or null when the focus owner must keep the event.
 * Ctrl+Z/Y, `/`, Del/Backspace and Ctrl+D never act inside a text field; Ctrl+S and Ctrl+Enter do,
 * except that in the composer Enter sends to QUO and Ctrl+Enter does not run the pipeline.
 */
export function resolveShortcut(event: ShortcutEvent, focus: ShortcutFocus): ShortcutAction | null {
  if (event.altKey) return null;
  if (event.key === "Escape") return "escape";

  if (isMod(event)) {
    const key = event.key.toLowerCase();
    if (key === "s") return "save";
    // The composer keeps Enter for QUO: Ctrl+Enter does not run the pipeline there.
    if (focus === "composer") return null;
    if (key === "z") return focus === "canvas" ? (event.shiftKey ? "redo" : "undo") : null;
    if (key === "y") return focus === "canvas" ? "redo" : null;
    if (event.key === "Enter") return "run";
    if (key === "d") return focus === "canvas" ? "duplicate" : null;
    return null;
  }

  if (focus !== "canvas") return null;
  if (event.key === "/") return "addStep";
  if (event.key === "Delete" || event.key === "Backspace") return "delete";
  return null;
}
