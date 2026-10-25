"use client";

// RunConsole — the solver's output, live.
//
// 2000-line ring buffer: the full run leaves ~10,000, and keeping them all in the DOM adds
// nothing — the whole file is on disk and can be downloaded in full from the run's page.
// What's needed here is seeing WHAT is happening right now.
//
// `aria-live="polite"` so a screen reader announces progress without interrupting, and
// autoscroll that turns itself OFF only if the user scrolls up: nothing more annoying than
// a console that yanks you away from where you were reading.

import { useEffect, useRef, useState } from "react";

export const MAX_LINES = 2000;

export function RunConsole({
  lines,
  dropped = 0,
  height = 260,
}: {
  lines: string[];
  dropped?: number;
  height?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);

  useEffect(() => {
    if (!follow || !ref.current) return;
    ref.current.scrollTop = ref.current.scrollHeight;
  }, [lines, follow]);

  function onScroll() {
    const el = ref.current;
    if (!el) return;
    // 24px of margin: if it's essentially at the bottom, following keeps going.
    setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={ref}
        onScroll={onScroll}
        role="log"
        aria-live="polite"
        aria-label="Solver output"
        className="overflow-auto rounded-lg p-3"
        style={{
          height,
          background: "var(--surface-0)",
          border: "1px solid rgba(255,255,255,0.06)",
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "var(--text-xs)",
          color: "var(--ink-muted)",
          whiteSpace: "pre",
        }}
      >
        {lines.length === 0 ? (
          <span style={{ color: "var(--ink-dim)" }}>No output yet.</span>
        ) : (
          lines.map((l, i) => <div key={i}>{l}</div>)
        )}
      </div>
      <div className="flex items-center justify-between" style={{ fontSize: "var(--text-xs)" }}>
        <span style={{ color: "var(--ink-dim)" }}>
          {lines.length >= MAX_LINES && `showing the last ${MAX_LINES} lines · `}
          {/* If messages were dropped, it gets SAID how many: a log silently truncated
              reads as if nothing happened in between. */}
          {dropped > 0 && `${dropped} lines dropped for rate · `}
          the full output is in multall.stdout
        </span>
        {!follow && (
          <button
            type="button"
            onClick={() => setFollow(true)}
            style={{ color: "var(--electric)" }}
          >
            Jump to the end
          </button>
        )}
      </div>
    </div>
  );
}

export default RunConsole;
