"use client";

// DeckIssues — the validator's warnings, and the banner that explains why the form is
// disabled.
//
// That banner is the important piece of the whole screen: without it, a deck the parser
// doesn't understand would leave the form dead with no explanation, and the user would
// think the app was broken. With it, they know their deck is valid, that it will run
// as-is, and that the only thing they lose is the convenience of the fields.

import type { DeckIssue } from "@/lib/turbo/api";

const COLOR: Record<string, string> = {
  error: "var(--error)",
  warning: "var(--warning)",
  info: "var(--ink-dim)",
};

export function ParseBanner({
  error,
}: {
  error: { message: string; line: number | null; help: string } | null;
}) {
  if (!error) return null;
  return (
    <div
      role="status"
      className="rounded-lg p-3"
      style={{
        background: "var(--surface-2)",
        borderLeft: "3px solid var(--warning)",
        fontSize: "var(--text-sm)",
      }}
    >
      <div style={{ color: "var(--warning)" }}>
        The deck does not match the known schema
        {error.line != null && (
          <span style={{ fontFamily: "var(--quasar-font-mono)" }}> (line {error.line})</span>
        )}
      </div>
      <p style={{ color: "var(--ink-muted)", marginTop: 4 }}>{error.message}</p>
      {/* What they really need to know: that their run is NOT blocked. */}
      <p style={{ color: "var(--ink-muted)", marginTop: 4 }}>{error.help}</p>
    </div>
  );
}

export function IssueList({ issues }: { issues: DeckIssue[] }) {
  if (!issues.length) return null;
  return (
    <ul className="flex flex-col gap-2" aria-label="Deck warnings">
      {issues.map((i, n) => (
        <li
          key={`${i.code}-${n}`}
          className="rounded-lg p-3"
          style={{
            background: "var(--surface-2)",
            borderLeft: `3px solid ${COLOR[i.severity] ?? "var(--ink-dim)"}`,
            fontSize: "var(--text-sm)",
          }}
        >
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "var(--text-xs)",
              letterSpacing: "0.15em",
              color: COLOR[i.severity] ?? "var(--ink-dim)",
            }}
          >
            {i.code}
          </span>
          <p style={{ color: "var(--ink-muted)", marginTop: 4 }}>{i.message}</p>
          {i.key && (
            <span style={{ color: "var(--ink-dim)", fontSize: "var(--text-xs)" }}>
              field <code style={{ fontFamily: "var(--quasar-font-mono)" }}>{i.key}</code>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

export default IssueList;
