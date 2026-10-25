"use client";

// readToken — the REAL color of a brand token.
//
// Exists because there are two consumers that don't understand `var(--...)`: Plotly and
// WebGL. Both need a resolved color. The alternative — writing the hex by hand — is
// exactly what the UI-SPEC forbids ("zero hardcoded hex"), and for good reason: the day
// the brand changes a shade, the charts would be left with the old one and nobody would
// remember them.
//
// Same pattern as QSTUDIO's `StlViewer.tsx`. The fallback is a NAMED color, not a hex,
// for the degenerate case where the token isn't resolved yet (SSR, prerender).

export function readToken(name: string, fallbackNamed: string): string {
  if (typeof window === "undefined") return fallbackNamed;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallbackNamed;
}

/** The tokens the charts use, resolved once. */
export function chartTokens() {
  return {
    electric: readToken("--electric", "dodgerblue"),
    cyan: readToken("--cyan", "skyblue"),
    warning: readToken("--warning", "orange"),
    success: readToken("--success", "green"),
    inkMuted: readToken("--ink-muted", "silver"),
    surface0: readToken("--surface-0", "black"),
  };
}
