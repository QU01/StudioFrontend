// StatusDot and TrustBadge — status ALWAYS with a dot AND a text label.
//
// UI-SPEC accessibility rule: states are never communicated by color alone. There's also a
// deeper reason here: the difference between a `stopped` run (graceful stop, valid results)
// and a `killed` one (aborted, field half-written) MUST NOT come down to a shade of color,
// because whether someone trusts those numbers depends on it.

import type { ReactNode } from "react";

export type RunStatus =
  | "idle"
  | "queued" | "running" | "succeeded" | "stopped" | "failed" | "killed";

export type Trust = "good" | "suspect" | "invalid";

const RUN_STATUS: Record<RunStatus, { label: string; color: string; help: string }> = {
  // Nothing has been run yet. It is a real state and it deserves its own words:
  // showing "queued" here claimed a run existed.
  idle: { label: "No run yet", color: "var(--ink-dim)", help: "this case has not been run" },
  queued: { label: "Queued", color: "var(--ink-dim)", help: "waiting its turn" },
  running: { label: "Running", color: "var(--electric)", help: "the chain is under way" },
  succeeded: { label: "Finished", color: "var(--success)", help: "the chain reached the end" },
  // Stopping by hand is NOT a failure: MULTALL ends the run by writing flow_out.
  stopped: { label: "Stopped", color: "var(--success)", help: "stopped by hand; the results were kept" },
  failed: { label: "Failed", color: "var(--error)", help: "the chain could not complete" },
  killed: { label: "Aborted", color: "var(--error)", help: "aborted; the field may be half-written" },
};

const TRUST: Record<Trust, { label: string; color: string; help: string }> = {
  good: { label: "Trusted", color: "var(--success)", help: "converged and the mass flow closes" },
  suspect: {
    label: "Suspect", color: "var(--warning)",
    help: "finished, but there's reason not to trust it: check the flags",
  },
  invalid: {
    label: "Invalid", color: "var(--error)",
    help: "the mesh or the solver failed; the numbers mean nothing",
  },
};

function Dot({ color, pulse = false }: { color: string; pulse?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={pulse ? "animate-pulse" : undefined}
      style={{
        width: 8, height: 8, borderRadius: 999, background: color,
        display: "inline-block", flex: "0 0 auto",
      }}
    />
  );
}

function Chip({ color, label, help, pulse, children }: {
  color: string; label: string; help: string; pulse?: boolean; children?: ReactNode;
}) {
  return (
    <span
      title={help}
      className="inline-flex items-center gap-2"
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "var(--text-xs)",
        letterSpacing: "0.15em",
        textTransform: "uppercase",
        color: "var(--ink-muted)",
      }}
    >
      <Dot color={color} pulse={pulse} />
      {/* The text is ALWAYS shown: without it, a colorblind user can't tell "stopped" from "aborted". */}
      <span>{label}</span>
      {children}
    </span>
  );
}

export function StatusDot({ status }: { status: RunStatus | string }) {
  const s = RUN_STATUS[status as RunStatus] ?? {
    label: String(status), color: "var(--ink-dim)", help: "unknown status",
  };
  return <Chip color={s.color} label={s.label} help={s.help} pulse={status === "running"} />;
}

export function TrustBadge({ trust, flags = [] }: { trust: Trust | string; flags?: string[] }) {
  const t = TRUST[trust as Trust] ?? {
    label: String(trust), color: "var(--ink-dim)", help: "trust not computed",
  };
  const help = flags.length ? `${t.help} — ${flags.join(", ")}` : t.help;
  return (
    <Chip color={t.color} label={t.label} help={help}>
      {flags.length > 0 && (
        <span style={{ color: "var(--ink-dim)" }}>({flags.length})</span>
      )}
    </Chip>
  );
}

export default StatusDot;
