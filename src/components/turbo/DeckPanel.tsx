"use client";

// DeckPanel — the deck in its two faces: form and raw text.
//
// The text rules. The form is generated from the schema the engine publishes
// (`GET /deck/schema`), so adding a field there makes it appear here without touching this
// file. When the text doesn't parse, the fields disable themselves and the banner explains
// why — and the run stays available regardless.

import { useCallback, useEffect, useState } from "react";
import Editor from "@/components/ui/MonacoEditor";
import { api, ApiError, type DeckSlot } from "@/lib/turbo/api";
import { formEnabled, useDeckStore } from "@/lib/turbo/deckStore";
import { FieldLabel } from "./Quantity";
import { IssueList, ParseBanner } from "./DeckIssues";

export function DeckPanel({
  flavor,
  focusedKey,
  onFocusSlot,
}: {
  flavor: "MIX" | "AXI";
  /** QSTUDIO: the field whose explanation the host is showing next to the deck. */
  focusedKey?: string | null;
  onFocusSlot?: (slot: DeckSlot) => void;
}) {
  const { text, model, parseError, issues, mode, busy, setText, setMode, setField } =
    useDeckStore();
  const [slots, setSlots] = useState<DeckSlot[]>([]);
  const [starterError, setStarterError] = useState<string | null>(null);
  const enabled = formEnabled({ model, parseError });
  // An EMPTY deck and an UNPARSEABLE one look the same to the form — it is disabled
  // either way — but they are not the same problem, and only one of them has a way
  // out. A new case landed on the second message and no exit at all.
  const blank = !text.trim();

  const loadStarter = useCallback(async () => {
    setStarterError(null);
    try {
      const d = await api.deckStarter(flavor);
      setText(d.deck_text);
    } catch (e) {
      const detail = e instanceof ApiError
        ? (e.detail as { detail?: { message?: string } })?.detail?.message
        : null;
      setStarterError(detail ?? (e instanceof ApiError ? e.message : String(e)));
    }
  }, [flavor, setText]);

  useEffect(() => {
    api.deckSchema(flavor).then(setSlots).catch(() => setSlots([]));
  }, [flavor]);

  const groups = slots.reduce<Record<string, DeckSlot[]>>((acc, s) => {
    (acc[s.group] ??= []).push(s);
    return acc;
  }, {});

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="flex gap-1" role="tablist" aria-label="Deck view">
          {(["form", "raw"] as const).map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              disabled={m === "form" && !enabled}
              className="rounded-md px-3"
              style={{
                height: 32,
                fontSize: "var(--text-sm)",
                color: mode === m ? "var(--electric)" : "var(--ink-muted)",
                background: mode === m ? "var(--surface-2)" : "transparent",
                cursor: m === "form" && !enabled ? "not-allowed" : "pointer",
                opacity: m === "form" && !enabled ? 0.5 : 1,
              }}
            >
              {m === "form" ? "Form" : "Text"}
            </button>
          ))}
        </div>
        {busy && (
          <span style={{ color: "var(--ink-dim)", fontSize: "var(--text-xs)" }}>
            validating…
          </span>
        )}
      </div>

      <ParseBanner error={parseError} />

      {blank && (
        <div
          className="rounded-lg p-4"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
        >
          <div style={{ fontSize: "var(--text-sm)", color: "var(--ink-primary)" }}>
            This case has no deck yet.
          </div>
          <p
            className="mt-2"
            style={{
              fontSize: "var(--text-xs)",
              color: "var(--ink-muted)",
              lineHeight: 1.55,
              maxWidth: "72ch",
            }}
          >
            The form is generated from a deck, so it stays off until there is one. Paste
            a deck below, or start from the one that ships with the sample run — a real
            machine that has actually been solved, not a set of made-up defaults.
          </p>
          <button
            type="button"
            onClick={loadStarter}
            className="mt-3 inline-flex items-center gap-2 rounded-md px-4"
            style={{
              height: 34,
              border: "1px solid var(--border)",
              background: "var(--surface-3)",
              color: "var(--ink-primary)",
              fontSize: "var(--text-sm)",
              cursor: "pointer",
            }}
          >
            Start from the sample deck
          </button>
          {starterError && (
            <p
              className="mt-3"
              style={{ fontSize: "var(--text-xs)", color: "var(--warning)", lineHeight: 1.5 }}
            >
              {starterError}
            </p>
          )}
        </div>
      )}

      {mode === "raw" || !enabled ? (
        <div
          className="overflow-hidden rounded-lg"
          style={{ border: "1px solid rgba(255,255,255,0.06)" }}
        >
          <Editor
            height="460px"
            defaultLanguage="plaintext"
            theme="vs-dark"
            value={text}
            onChange={(v) => setText(v ?? "")}
            options={{
              minimap: { enabled: false },
              fontSize: 12,
              fontFamily: "var(--quasar-font-mono)",
              lineNumbers: "on",
              scrollBeyondLastLine: false,
              renderWhitespace: "none",
              wordWrap: "off",
            }}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {Object.entries(groups).map(([group, gslots]) => (
            <section key={group}>
              <FieldLabel>{group}</FieldLabel>
              <div
                className="mt-2 grid gap-3"
                style={{ gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))" }}
              >
                {gslots.map((s) => (
                  <Field key={s.key} slot={s} model={model!} onChange={setField}
                    focused={focusedKey === s.key} onFocus={onFocusSlot} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      <IssueList issues={issues} />
    </div>
  );
}

function Field({
  slot,
  model,
  onChange,
  focused,
  onFocus,
}: {
  slot: DeckSlot;
  model: Record<string, unknown>;
  onChange: (name: string, value: unknown) => void;
  focused?: boolean;
  onFocus?: (slot: DeckSlot) => void;
}) {
  // A deck line can carry several values (rgas AND gamma; poin AND toin). It used to
  // render as one label over two boxes with one shared unit — "POIN [bar / K]" over a 1
  // and a 300 — and you had to guess which was which. Now every box carries its own
  // name and its own unit, which is the project's "no number without a unit" rule
  // applied where it was being broken the most.
  const boxes = slot.fields?.length
    ? slot.fields
    : slot.names.map((n) => ({ name: n, label: null, unit: slot.unit }));
  const multi = boxes.length > 1;

  return (
    // Focusing any box tells the host which line of the deck it is editing.
    <div
      className="flex flex-col gap-2 rounded-md p-2"
      data-deck-slot={slot.key}
      onFocusCapture={() => onFocus?.(slot)}
      onClick={() => onFocus?.(slot)}
      style={{ border: `1px solid ${focused ? "var(--electric)" : "transparent"}`,
               background: focused ? "rgba(58,160,255,0.08)" : undefined }}
    >
      <div className="flex flex-col gap-1">
        <label style={{ fontSize: "var(--text-sm)", color: "var(--ink-primary)" }}>
          {slot.title ?? slot.label}
        </label>
        {/* MEANGEN's own label, kept underneath: it is the authority, and anyone
            looking up `RPM` in Denton's manual has to be able to find it here. */}
        <span
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "var(--text-xs)",
            color: "var(--ink-dim)",
          }}
        >
          {slot.label.split(",")[0].slice(0, 44)}
        </span>
      </div>

      <div className={multi ? "grid gap-2" : "flex gap-2"}
           style={multi ? { gridTemplateColumns: `repeat(${Math.min(boxes.length, 2)}, minmax(0,1fr))` } : undefined}>
        {boxes.map((f) => {
          const value = model[f.name];
          const unitTag = f.unit && f.unit !== "-" ? f.unit : null;
          const control =
            slot.kind === "vector" ? (
              <span
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "var(--text-xs)",
                  color: "var(--ink-dim)",
                }}
              >
                {Array.isArray(value) ? `${value.length} points` : "—"} · edit it in Text
              </span>
            ) : slot.choices.length ? (
              <select
                value={String(value ?? "")}
                onChange={(e) => onChange(f.name, e.target.value)}
                className="w-full rounded-md px-2"
                style={{
                  height: 32,
                  background: "var(--surface-3)",
                  color: "var(--ink-primary)",
                  fontSize: "var(--text-sm)",
                  border: "1px solid var(--border)",
                }}
              >
                {/* MEANGEN takes 'y' and 'Y'; the form offers one of each pair so a
                    yes/no question does not come with four answers. But a deck that
                    already says 'Y' must still SHOW 'Y' — silently snapping it to 'y'
                    would rewrite the file the moment you looked at it. */}
                {(slot.choices.includes(String(value ?? ""))
                  ? slot.choices
                  : [...slot.choices, String(value ?? "")].filter(Boolean)
                ).map((c) => (
                  <option key={c} value={c}>
                    {slot.choice_help?.[c]
                      ? `${c} - ${slot.choice_help[c]}`
                      : slot.choice_help?.[c.toLowerCase()]
                        ? `${c} - ${slot.choice_help[c.toLowerCase()]}`
                        : c}
                  </option>
                ))}
              </select>
            ) : (
              <div className="relative">
                <input
                  type={slot.kind === "str" ? "text" : "number"}
                  value={String(value ?? "")}
                  onChange={(e) =>
                    onChange(
                      f.name,
                      slot.kind === "str" ? e.target.value : Number(e.target.value),
                    )
                  }
                  className="w-full rounded-md px-2"
                  style={{
                    height: 32,
                    paddingRight: unitTag ? 64 : undefined,
                    background: "var(--surface-3)",
                    color: "var(--ink-primary)",
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "var(--text-sm)",
                    border: "1px solid var(--border)",
                  }}
                />
                {unitTag && (
                  // The unit sits INSIDE the box, against the number it belongs to —
                  // not in a shared header that a second box could borrow.
                  <span
                    className="pointer-events-none absolute"
                    style={{
                      right: 10,
                      top: "50%",
                      transform: "translateY(-50%)",
                      fontFamily: "var(--quasar-font-mono)",
                      fontSize: "var(--text-xs)",
                      color: "var(--ink-dim)",
                    }}
                  >
                    {unitTag}
                  </span>
                )}
              </div>
            );

          return (
            <div key={f.name} className="flex min-w-0 flex-col gap-1">
              {f.label && (
                <span style={{ fontSize: "var(--text-xs)", color: "var(--ink-muted)" }}>
                  {f.label}
                </span>
              )}
              {control}
            </div>
          );
        })}
      </div>

      {slot.help && (
        // The help was a `title` tooltip, which on a form nobody hovers. Eighteen of the
        // thirty-three fields had no help at all.
        <p
          className="m-0"
          style={{
            fontSize: "var(--text-xs)",
            color: "var(--ink-dim)",
            lineHeight: 1.5,
          }}
        >
          {slot.help}
        </p>
      )}
    </div>
  );
}

export default DeckPanel;
