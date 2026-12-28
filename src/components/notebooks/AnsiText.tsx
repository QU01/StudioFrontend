"use client";

import { memo, useMemo } from "react";
import { parseAnsi } from "@/lib/ansi";

/** Texto de terminal con sus colores. Siempre texto de React: nada de lo que imprime una celda es HTML. */
export const AnsiText = memo(function AnsiText({ text, tone }: { text: string; tone?: "stderr" }) {
  const chunks = useMemo(() => parseAnsi(text), [text]);
  return (
    <pre
      className="m-0 max-h-[60vh] overflow-auto whitespace-pre-wrap break-words px-3 py-2 text-[12.5px] leading-[1.55]"
      style={{
        fontFamily: "var(--quasar-font-mono)",
        color: "var(--ink-muted)",
        background: tone === "stderr" ? "var(--warning-bg)" : undefined,
        borderRadius: "var(--radius-md)",
      }}
    >
      {chunks.map((c, i) => (
        <span
          key={i}
          style={{
            color: c.color, backgroundColor: c.background, fontWeight: c.bold ? 600 : undefined, opacity: c.dim ? 0.7 : undefined,
            fontStyle: c.italic ? "italic" : undefined, textDecoration: c.underline ? "underline" : undefined,
          }}
        >
          {c.text}
        </span>
      ))}
    </pre>
  );
});
