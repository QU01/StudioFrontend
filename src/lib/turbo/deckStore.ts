"use client";

// deckStore — the deck's state, with ONE rule that governs everything:
//
//   THE TEXT IS THE SOURCE OF TRUTH. ALWAYS.
//
// The form is a convenience layered over the text, never a toll gate. If the deck doesn't
// fit the known schema, the form disables itself **with the reason written out** and the
// raw text stays executable byte for byte. A parser that refuses to understand a valid
// MEANGEN file must not be allowed to block its use — MEANGEN accepts more than we know
// how to describe, and the user knows more about their machine than our schema does.
//
// The other reason is data safety: MEANGEN reads list-directed, so one extra value or one
// missing line of text does NOT raise an error — it shifts the entire rest of the deck by
// one position and produces a different machine that converges just as happily. Rewriting
// the text from the form on every keystroke would be the fastest way to introduce that
// failure without ever seeing it.

import { create } from "zustand";
import { api, ApiError, type DeckIssue } from "./api";

export type DeckMode = "form" | "raw";

export interface DeckState {
  /** The one source of truth. What gets written to `meangen.in`. */
  text: string;
  /** Parsed model, or null if the text doesn't fit the schema. */
  model: Record<string, unknown> | null;
  /** Why it doesn't fit. Null when the model is valid. */
  parseError: { message: string; line: number | null; help: string } | null;
  issues: DeckIssue[];
  mode: DeckMode;
  dirty: boolean;
  busy: boolean;

  setText: (text: string, opts?: { fromForm?: boolean }) => void;
  setMode: (mode: DeckMode) => void;
  /** Changes a form field and RE-EMITS the text from the model. */
  setField: (name: string, value: unknown) => Promise<void>;
  refresh: () => Promise<void>;
  reset: (text: string) => void;
}

/** The form can only be used if there's a model. */
export function formEnabled(s: Pick<DeckState, "model" | "parseError">): boolean {
  return s.model !== null && s.parseError === null;
}

export const useDeckStore = create<DeckState>((set, get) => ({
  text: "",
  model: null,
  parseError: null,
  issues: [],
  mode: "form",
  dirty: false,
  busy: false,

  setText: (text) => {
    set({ text, dirty: true });
    // Reparsed against the engine, not in the browser: the deck schema lives in one
    // place (`deck/schema.py`), and duplicating it in TypeScript would guarantee the
    // two copies drift apart.
    void get().refresh();
  },

  setMode: (mode) => set({ mode }),

  setField: async (name, value) => {
    const model = get().model;
    if (!model) return; // form disabled: nothing to touch
    const next = { ...model, [name]: value };
    set({ busy: true });
    try {
      const { text } = await api.renderDeck(next);
      set({ text, model: next, dirty: true });
      await get().refresh();
    } catch (e) {
      // Render failure = the model describes something we don't know how to write
      // (multistage, a vector with an inconsistent length). It's reported and the text
      // is NOT touched: better a field that doesn't change than a half-written deck.
      set({
        issues: [
          {
            severity: "error",
            code: "RENDER",
            message: e instanceof ApiError ? e.message : String(e),
            key: name,
          },
          ...get().issues.filter((i) => i.code !== "RENDER"),
        ],
      });
    } finally {
      set({ busy: false });
    }
  },

  refresh: async () => {
    const text = get().text;
    if (!text.trim()) {
      set({ model: null, parseError: null, issues: [] });
      return;
    }
    set({ busy: true });
    try {
      const [parsed, issues] = await Promise.allSettled([
        api.parseDeck(text),
        api.validateDeck(text),
      ]);
      if (parsed.status === "fulfilled") {
        set({ model: parsed.value.model, parseError: null });
      } else {
        const err = parsed.reason as ApiError;
        const d = (err.detail as { detail?: Record<string, unknown> })?.detail ?? {};
        set({
          model: null,
          parseError: {
            message: String(d.message ?? err.message),
            line: (d.line as number) ?? null,
            help:
              String(d.help ?? "") ||
              "The deck will run as-is; what's disabled is the form.",
          },
        });
      }
      set({ issues: issues.status === "fulfilled" ? issues.value : [] });
    } finally {
      set({ busy: false });
    }
  },

  reset: (text) => set({ text, dirty: false, issues: [], parseError: null, model: null }),
}));
