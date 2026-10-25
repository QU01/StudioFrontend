"use client";

// RunControls — start, stop, and abort.
//
// THE TWO STOP BUTTONS ARE NOT THE SAME THING, and the UI has to make that crystal clear:
//
//   "Stop and keep"  writes 1 to `stopit`. MULTALL reads it every 10 steps and ends the
//                    run by WRITING `flow_out` and the summary. The results are good:
//                    they can be viewed, exported, and used.
//   "Abort"          kills the process. The field can end up half-written and the run
//                    gets marked invalid.
//
// Presenting them as a plain "stop" would throw away ten minutes of computation every time
// someone wants to end things early. That's why the destructive one is set apart, in red,
// and behind a confirmation.

import { useState } from "react";
import { Play, Square, OctagonX } from "lucide-react";

export type RunPhase = "idle" | "queued" | "running" | "done";

export function RunControls({
  phase,
  onStart,
  onStop,
  onKill,
  disabled,
  disabledReason,
}: {
  phase: RunPhase;
  onStart: () => void;
  onStop: () => void;
  onKill: () => void;
  disabled?: boolean;
  disabledReason?: string;
}) {
  const [confirmKill, setConfirmKill] = useState(false);
  const live = phase === "running" || phase === "queued";

  if (!live) {
    return (
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onStart}
          disabled={disabled}
          title={disabled ? disabledReason : "Launches MEANGEN → STAGEN → MULTALL"}
          className="inline-flex items-center gap-2 rounded-md px-4"
          style={{
            height: 36,
            fontSize: "var(--text-sm)",
            // The electric accent is reserved; the primary CTA is one of its places.
            background: disabled ? "var(--surface-3)" : "var(--electric)",
            color: disabled ? "var(--ink-dim)" : "var(--surface-0)",
            cursor: disabled ? "not-allowed" : "pointer",
          }}
        >
          <Play size={14} aria-hidden="true" />
          Run
        </button>
        {disabled && disabledReason && (
          <span style={{ color: "var(--ink-muted)", fontSize: "var(--text-xs)" }}>
            {disabledReason}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={onStop}
        className="inline-flex items-center gap-2 rounded-md px-4"
        style={{
          height: 36,
          fontSize: "var(--text-sm)",
          background: "var(--surface-3)",
          color: "var(--ink-primary)",
          border: "1px solid rgba(255,255,255,0.12)",
        }}
        title="MULTALL ends the run by writing the results. Nothing is lost."
      >
        <Square size={14} aria-hidden="true" />
        Stop and keep
      </button>

      {confirmKill ? (
        <span className="inline-flex items-center gap-2">
          <span style={{ color: "var(--ink-muted)", fontSize: "var(--text-xs)" }}>
            Discard the run?
          </span>
          <button
            type="button"
            onClick={() => {
              setConfirmKill(false);
              onKill();
            }}
            className="rounded-md px-3"
            style={{
              height: 30,
              fontSize: "var(--text-xs)",
              background: "var(--error)",
              color: "var(--surface-0)",
            }}
          >
            Yes, abort
          </button>
          <button
            type="button"
            onClick={() => setConfirmKill(false)}
            className="rounded-md px-3"
            style={{
              height: 30,
              fontSize: "var(--text-xs)",
              background: "transparent",
              color: "var(--ink-muted)",
            }}
          >
            No
          </button>
        </span>
      ) : (
        <button
          type="button"
          onClick={() => setConfirmKill(true)}
          className="inline-flex items-center gap-2 rounded-md px-3"
          style={{
            height: 36,
            fontSize: "var(--text-sm)",
            background: "transparent",
            color: "var(--error)",
            border: "1px solid rgba(239,68,68,0.35)",
          }}
          title="Kills the process. The field can end up half-written and the run is discarded."
        >
          <OctagonX size={14} aria-hidden="true" />
          Abort
        </button>
      )}
    </div>
  );
}

export default RunControls;
