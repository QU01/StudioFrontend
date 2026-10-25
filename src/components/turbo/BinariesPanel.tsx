"use client";

// BinariesPanel — the chain's Diagnostics panel.
//
// It's the app's first useful screen, and the one that heads off the entire class of
// "why won't this run" questions: it says which binaries are present, with which sha256,
// whether they're SELF-CONTAINED (if they drag along libgfortran they won't run on another
// PC), what mesh limits they were compiled with, and whether the radial path is blocked by
// the MEANGEN version.
//
// When the engine doesn't respond, that's said with the fix right next to it. No state is
// ever made up.

import { useEffect, useState } from "react";
import { api, ApiError, type BinariesReport } from "@/lib/turbo/api";
import { FieldLabel, Quantity } from "./Quantity";

const SEVERITY: Record<string, string> = {
  MISSING_BINARIES: "var(--error)",
  MEANGEN_17_4_MIX: "var(--error)",
  NOT_SELF_CONTAINED: "var(--warning)",
  NO_OBJDUMP: "var(--ink-dim)",
};

export function BinariesPanel() {
  const [data, setData] = useState<BinariesReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .binaries()
      .then((d) => alive && setData(d))
      .catch((e: ApiError) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, []);

  if (error) {
    return (
      <div
        className="rounded-lg p-4"
        style={{
          background: "var(--surface-2)",
          border: "1px solid rgba(255,255,255,0.06)",
          fontSize: "var(--text-sm)",
        }}
      >
        <div style={{ color: "var(--warning)" }}>The engine is not responding</div>
        <p style={{ color: "var(--ink-muted)", marginTop: "var(--space-2)" }}>{error}</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div style={{ color: "var(--ink-dim)", fontSize: "var(--text-sm)" }}>
        Querying the chain…
      </div>
    );
  }

  return (
    <div className="flex flex-col" style={{ gap: "var(--space-4)" }}>
      <div
        className="rounded-lg p-4"
        style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
      >
        <FieldLabel>Installed chain</FieldLabel>
        <div
          className="mt-3 grid gap-x-6 gap-y-2"
          style={{ gridTemplateColumns: "auto 1fr", fontSize: "var(--text-sm)" }}
        >
          {Object.entries(data.versions).map(([k, v]) => (
            <ContentRow key={k} label={k} value={v} />
          ))}
          <ContentRow label="folder" value={data.bin_dir ?? "not found"} mono />
        </div>
      </div>

      <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))" }}>
        {Object.entries(data.binaries).map(([name, b]) => (
          <div
            key={name}
            className="rounded-lg p-4"
            style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
          >
            <div className="flex items-center justify-between">
              <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "var(--text-sm)" }}>
                {name}
              </span>
              <SelfContained value={b?.self_contained ?? null} present={!!b} />
            </div>
            {b ? (
              <div className="mt-3 flex flex-col gap-1" style={{ fontSize: "var(--text-xs)" }}>
                <span style={{ color: "var(--ink-muted)" }}>
                  <Quantity value={b.bytes / 1024} unit="kB" decimals={0} />
                </span>
                <span
                  title={b.sha256}
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    color: "var(--ink-dim)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {b.sha256.slice(0, 16)}…
                </span>
              </div>
            ) : (
              <p style={{ color: "var(--error)", fontSize: "var(--text-xs)", marginTop: 8 }}>
                Not present. Without it there is no run.
              </p>
            )}
          </div>
        ))}
      </div>

      <div
        className="rounded-lg p-4"
        style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
      >
        <FieldLabel>Compiled mesh limits</FieldLabel>
        <p style={{ color: "var(--ink-muted)", fontSize: "var(--text-xs)", marginTop: 6 }}>
          The binary was compiled with these maximum dimensions. Exceeding them is not a
          warning: the solver stops. They are checked against <code>stage_new.dat</code>
          before launching it.
        </p>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2" style={{ fontSize: "var(--text-sm)" }}>
          {Object.entries(data.param_limits).map(([k, v]) => (
            <span key={k}>
              <span style={{ color: "var(--ink-dim)" }}>{k} </span>
              <Quantity value={v} decimals={0} />
            </span>
          ))}
        </div>
      </div>

      {data.warnings.length > 0 && (
        <ul className="flex flex-col gap-2">
          {data.warnings.map((w) => (
            <li
              key={w.code}
              className="rounded-lg p-3"
              style={{
                background: "var(--surface-2)",
                borderLeft: `3px solid ${SEVERITY[w.code] ?? "var(--warning)"}`,
                fontSize: "var(--text-sm)",
              }}
            >
              <span
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "var(--text-xs)",
                  letterSpacing: "0.15em",
                  color: SEVERITY[w.code] ?? "var(--warning)",
                }}
              >
                {w.code}
              </span>
              <p style={{ color: "var(--ink-muted)", marginTop: 4 }}>{w.detail}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ContentRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <>
      <span style={{ color: "var(--ink-dim)" }}>{label}</span>
      <span style={mono ? { fontFamily: "var(--quasar-font-mono)", fontSize: "var(--text-xs)" } : undefined}>
        {value}
      </span>
    </>
  );
}

function SelfContained({ value, present }: { value: boolean | null; present: boolean }) {
  if (!present) return <Chip color="var(--error)" label="Missing" />;
  if (value === null) return <Chip color="var(--ink-dim)" label="Not verified" />;
  return value ? (
    <Chip color="var(--success)" label="Self-contained" />
  ) : (
    <Chip color="var(--warning)" label="Depends on DLL" />
  );
}

function Chip({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-2" style={{ fontSize: "var(--text-xs)" }}>
      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: color, display: "inline-block" }} />
      <span style={{ color: "var(--ink-muted)" }}>{label}</span>
    </span>
  );
}

export default BinariesPanel;
