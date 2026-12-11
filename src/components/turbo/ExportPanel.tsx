"use client";

// ExportPanel — a run, in the format a model eats.
//
// TWO THINGS THIS SCREEN HAS TO SAY, and they aren't decoration:
//
//   1. That an `invalid` run exports JUST THE SAME, with its mark inside the file. The
//      alternative — hiding the button — would force people to get the data out some other
//      way, and that way wouldn't carry the mark.
//   2. That the derived quantities are opt-in because they're a pure function of the
//      conserved ones: 2.6x the file (9.61 -> 25.42 MB measured on `multall/verify`) to
//      store something that recomputes in one line. The cost is written right next to the
//      checkbox.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, FileDown } from "lucide-react";
import { toast } from "sonner";
import { api, ApiError, downloadFile, type CaseSummary, type ExportReport } from "@/lib/turbo/api";
import { FieldLabel, Quantity } from "@/components/turbo/Quantity";
import { StatusDot, TrustBadge } from "@/components/turbo/StatusDot";

interface RunRow {
  runId: string;
  caseId: string;
  caseName: string;
  status: string;
  trust?: string;
  flags?: string[];
  hasField: boolean;
}

const TARGETS: { key: string; label: string; help: string; heavy?: boolean }[] = [
  { key: "field", label: "Field", help: "coordinates + conserved quantities (RO, ROVX, ROVR, ROVT, ROE)" },
  { key: "history", label: "History", help: "step-by-step convergence, with EMAX's indices" },
  { key: "summary", label: "Scalars", help: "performance, pressure ratio, power" },
  {
    key: "derived",
    label: "Derived",
    help: "the 17 from derive(). Pure function of the conserved quantities: 2.6x the file",
    heavy: true,
  },
  {
    key: "snapshots",
    label: "Pseudo-time",
    help: "snapshots captured in flight. They are NOT transient physics",
    heavy: true,
  },
];

function bytes(n: number | undefined): string {
  if (n === undefined) return "—";
  const u = ["B", "kB", "MB", "GB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${i === 0 ? v.toFixed(0) : v.toFixed(2)} ${u[i]}`;
}

export function ExportPanel() {
  const [runs, setRuns] = useState<RunRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [targets, setTargets] = useState<string[]>(["field", "history", "summary"]);
  const [withVts, setWithVts] = useState(false);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<ExportReport | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const cases: CaseSummary[] = await api.listCases();
        const rows: RunRow[] = [];
        for (const c of cases) {
          const detail = await api.getCase(c.id);
          for (const r of detail.runs ?? []) {
            rows.push({
              runId: r.run_id,
              caseId: c.id,
              caseName: c.name,
              status: r.status,
              trust: r.quality?.trust,
              flags: r.quality?.flags,
              hasField: r.has_field,
            });
          }
        }
        if (!alive) return;
        setRuns(rows);
        setSelected((s) => s ?? rows[0]?.runId ?? null);
      } catch (e) {
        if (alive) setError(e instanceof ApiError ? e.message : String(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const current = useMemo(
    () => runs?.find((r) => r.runId === selected) ?? null,
    [runs, selected],
  );

  const toggle = useCallback((key: string) => {
    setTargets((t) => (t.includes(key) ? t.filter((x) => x !== key) : [...t, key]));
    setReport(null);
  }, []);

  const doExport = useCallback(async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      setReport(
        await api.exportRun(selected, {
          targets,
          formats: withVts ? ["npz", "vts"] : ["npz"],
        }),
      );
    } catch (e) {
      setError(e instanceof ApiError ? String(e.message) : String(e));
      setReport(null);
    } finally {
      setBusy(false);
    }
  }, [selected, targets, withVts]);

  if (error && !runs) {
    return <p style={{ color: "var(--warning)", fontSize: "var(--text-sm)" }}>{error}</p>;
  }
  if (!runs) {
    return <p style={{ color: "var(--ink-dim)", fontSize: "var(--text-sm)" }}>Loading…</p>;
  }
  if (runs.length === 0) {
    return (
      <p style={{ color: "var(--ink-muted)", fontSize: "var(--text-sm)" }}>
        There isn’t a run yet. Import one from Cases or run the chain.
      </p>
    );
  }

  return (
    <div className="grid gap-6" style={{ gridTemplateColumns: "minmax(0,1.4fr) minmax(0,1fr)" }}>
      {/* --------------------------------------------------- the runs */}
      <div>
        <FieldLabel>Run</FieldLabel>
        <div
          className="mt-2 overflow-hidden rounded-lg"
          style={{ border: "1px solid var(--border)" }}
        >
          {runs.map((r) => {
            const active = r.runId === selected;
            return (
              <button
                key={r.runId}
                type="button"
                onClick={() => {
                  setSelected(r.runId);
                  setReport(null);
                }}
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left"
                style={{
                  background: active ? "var(--surface-3)" : "var(--surface-2)",
                  borderLeft: `3px solid ${active ? "var(--electric)" : "transparent"}`,
                  borderBottom: "1px solid var(--border)",
                  fontSize: "var(--text-sm)",
                }}
              >
                <span className="min-w-0">
                  <span className="block truncate">{r.caseName}</span>
                  <span
                    style={{
                      fontFamily: "var(--quasar-font-mono)",
                      fontSize: "var(--text-xs)",
                      color: "var(--ink-dim)",
                    }}
                  >
                    {r.runId}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <StatusDot status={r.status} />
                  {r.trust ? <TrustBadge trust={r.trust} flags={r.flags ?? []} /> : null}
                </span>
              </button>
            );
          })}
        </div>
        {current && !current.hasField && targets.includes("field") && (
          <p
            className="mt-3 rounded-md p-3"
            style={{
              background: "var(--surface-2)",
              borderLeft: "3px solid var(--warning)",
              fontSize: "var(--text-xs)",
              color: "var(--ink-muted)",
            }}
          >
            That run did not leave a <code>flow_out</code>: there is no field to export.
            Uncheck “Field” or pick another run.
          </p>
        )}
      </div>

      {/* ------------------------------------------------------ what comes out */}
      <div>
        <FieldLabel>What gets exported</FieldLabel>
        <div className="mt-2 flex flex-col gap-2">
          {TARGETS.map((t) => (
            <label
              key={t.key}
              className="flex cursor-pointer items-start gap-2"
              style={{ fontSize: "var(--text-sm)" }}
              title={t.help}
            >
              <input
                type="checkbox"
                checked={targets.includes(t.key)}
                onChange={() => toggle(t.key)}
                style={{ marginTop: 3, accentColor: "var(--electric)" }}
              />
              <span className="min-w-0">
                {t.label}
                {t.heavy && (
                  <span
                    style={{
                      fontFamily: "var(--quasar-font-mono)",
                      fontSize: "var(--text-xs)",
                      color: "var(--ink-dim)",
                    }}
                  >
                    {" "}
                    · optional
                  </span>
                )}
                <span
                  className="block"
                  style={{ fontSize: "var(--text-xs)", color: "var(--ink-dim)" }}
                >
                  {t.help}
                </span>
              </span>
            </label>
          ))}
          <label
            className="mt-1 flex cursor-pointer items-start gap-2"
            style={{ fontSize: "var(--text-sm)" }}
            title="VTK StructuredGrid, for looking at the field in ParaView"
          >
            <input
              type="checkbox"
              checked={withVts}
              onChange={() => {
                setWithVts((v) => !v);
                setReport(null);
              }}
              style={{ marginTop: 3, accentColor: "var(--electric)" }}
            />
            <span>
              Also <code>.vts</code> for ParaView
              <span
                className="block"
                style={{ fontSize: "var(--text-xs)", color: "var(--ink-dim)" }}
              >
                for looking, not for training; needs “Field”
              </span>
            </span>
          </label>
        </div>

        <button
          type="button"
          onClick={doExport}
          disabled={busy || !selected || targets.length === 0}
          className="mt-4 inline-flex items-center gap-2 rounded-md px-4"
          style={{
            height: 36,
            fontSize: "var(--text-sm)",
            background: busy || targets.length === 0 ? "var(--surface-3)" : "var(--electric)",
            color: busy || targets.length === 0 ? "var(--ink-dim)" : "var(--surface-0)",
            cursor: busy || targets.length === 0 ? "not-allowed" : "pointer",
          }}
        >
          <FileDown size={14} aria-hidden="true" />
          {busy ? "Writing…" : "Export"}
        </button>

        {error && runs && (
          <p className="mt-3" style={{ color: "var(--warning)", fontSize: "var(--text-xs)" }}>
            {error}
          </p>
        )}

        {report && (
          <div className="mt-4">
            <FieldLabel>Written</FieldLabel>
            <table className="mt-2 w-full" style={{ fontSize: "var(--text-xs)" }}>
              <tbody>
                {Object.entries(report.files).map(([kind, name]) => (
                  <tr key={kind}>
                    <td style={{ color: "var(--ink-dim)", paddingRight: 8 }}>{kind}</td>
                    <td>
                      <button
                        type="button"
                        onClick={() =>
                          downloadFile(`/runs/${selected}/export/${name}`, name).catch(
                            (e) => toast.error(e instanceof ApiError ? e.message : String(e)),
                          )
                        }
                        className="inline-flex items-center gap-1"
                        style={{
                          border: "none",
                          background: "transparent",
                          padding: 0,
                          cursor: "pointer",
                          fontFamily: "var(--quasar-font-mono)",
                          fontSize: "inherit",
                          color: "var(--ink-primary)",
                        }}
                      >
                        <Download size={11} aria-hidden="true" />
                        {name}
                      </button>
                    </td>
                    <td
                      style={{
                        textAlign: "right",
                        fontFamily: "var(--quasar-font-mono)",
                        color: "var(--ink-muted)",
                      }}
                    >
                      {bytes(report.bytes[kind])}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 flex items-center gap-3">
              <TrustBadge trust={report.trust ?? "unknown"} flags={report.flags ?? []} />
              <span style={{ fontSize: "var(--text-xs)", color: "var(--ink-dim)" }}>
                <Quantity value={report.n_history} unit="-" decimals={0} /> history rows
              </span>
            </p>
            {report.trust === "invalid" && (
              <p
                className="mt-2 rounded-md p-3"
                style={{
                  background: "var(--surface-2)",
                  borderLeft: "3px solid var(--error)",
                  fontSize: "var(--text-xs)",
                  color: "var(--ink-muted)",
                  lineHeight: 1.45,
                }}
              >
                This run is <strong>invalid</strong> and was exported anyway. The mark
                travels <em>inside</em> the <code>.npz</code> (<code>quality_trust</code>),
                not just in the manifest: copying the file to another machine doesn’t lose it.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default ExportPanel;
