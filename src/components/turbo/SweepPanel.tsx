"use client";

// SweepPanel — the parametric sweep: input theta, output scalars, one row per run. It's
// the table a residual model eats.
//
// WHAT THIS SCREEN CANNOT STAY QUIET ABOUT:
//
//   · how many runs fell over and why. A dataset that doesn't say how many it rejected
//     cannot be audited, and `ct1_multall` — perfectly believable performance with mass
//     flow that never closes — is the proof that looking at `eta` alone isn't enough;
//   · that "Stop" pauses BETWEEN points: the one currently running finishes and is saved.
//     Killing it would throw that run away;
//   · that resuming doesn't repeat what's already done. The state lives on disk, not in
//     this tab.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Play, Square, Table2 } from "lucide-react";
import { toast } from "sonner";
import {
  api,
  ApiError,
  downloadFile,
  type CaseSummary,
  type DatasetManifest,
  type SweepRecord,
  type SweepSummary,
} from "@/lib/turbo/api";
import { FieldLabel, Quantity } from "@/components/turbo/Quantity";

const POLL_MS = 1500;

function TrustCounts({ t }: { t: { good: number; suspect: number; invalid: number } }) {
  // Never by color alone: every count carries its word next to it.
  const cells: [string, number, string][] = [
    ["Trusted", t.good, "var(--success)"],
    ["Suspect", t.suspect, "var(--warning)"],
    ["Invalid", t.invalid, "var(--error)"],
  ];
  return (
    <span className="flex items-center gap-4" style={{ fontSize: "var(--text-xs)" }}>
      {cells.map(([label, n, color]) => (
        <span key={label} className="flex items-center gap-2">
          <span
            aria-hidden="true"
            style={{ width: 8, height: 8, borderRadius: 999, background: color, display: "inline-block" }}
          />
          <span style={{ color: "var(--ink-muted)" }}>{label}</span>
          <Quantity value={n} unit="-" decimals={0} />
        </span>
      ))}
    </span>
  );
}

export function SweepPanel() {
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [list, setList] = useState<SweepSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<SweepRecord | null>(null);
  const [dataset, setDataset] = useState<DatasetManifest | null>(null);
  const [error, setError] = useState<string | null>(null);

  // creation form
  const [caseId, setCaseId] = useState("");
  const [name, setName] = useState("");
  const [slot, setSlot] = useState("rpm");
  const [values, setValues] = useState("9000, 10000, 11000");
  const [steps, setSteps] = useState("");
  const [preview, setPreview] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    try {
      setList(await api.listSweeps());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }, []);

  // Initial load via promise, not by calling `refresh()` directly: a synchronous setState
  // inside the effect chains renders, and the project's linter forbids it besides.
  useEffect(() => {
    let alive = true;
    api.listCases().then((c) => alive && setCases(c)).catch(() => alive && setCases([]));
    api.listSweeps().then((l) => alive && setList(l)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  // The real state lives on disk: it's reread while the sweep runs instead of assuming
  // this tab knows where things stand.
  useEffect(() => {
    if (!selected) return;
    let alive = true;
    const tick = async () => {
      try {
        const d = await api.getSweep(selected);
        if (!alive) return;
        setDetail(d);
        setDataset(await api.sweepDataset(selected));
        if (d.running) window.setTimeout(tick, POLL_MS);
      } catch (e) {
        if (alive) setError(e instanceof ApiError ? e.message : String(e));
      }
    };
    tick();
    return () => {
      alive = false;
    };
  }, [selected]);

  const parsedValues = values
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean)
    .map((v) => (Number.isNaN(Number(v)) ? v : Number(v)));

  // In a useMemo because it's a dependency of both callbacks: a new object on every
  // render would always recreate them.
  const spec = useMemo(
    () => ({
      method: "grid" as const,
      variables: [{ key: slot.trim(), values: parsedValues }],
      n_steps: steps.trim() ? Number(steps) : null,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [slot, values, steps],
  );

  const doPreview = useCallback(async () => {
    setError(null);
    setPreview(null);
    const chosen = cases.find((c) => c.id === caseId);
    if (!chosen) {
      setError("choose a case: its deck is the sweep's base");
      return;
    }
    try {
      const detailCase = await api.getCase(chosen.id);
      const p = await api.sweepPreview(spec, detailCase.deck_text);
      setPreview(p.n_points);
    } catch (e) {
      const d = e instanceof ApiError ? (e.detail as { detail?: { message?: string } }) : null;
      setError(d?.detail?.message ?? (e instanceof ApiError ? e.message : String(e)));
    }
  }, [cases, caseId, spec]);

  const doCreate = useCallback(async () => {
    setError(null);
    try {
      const rec = await api.createSweep(name || "sweep", caseId, spec);
      await refresh();
      setSelected(rec.id);
      setPreview(null);
    } catch (e) {
      const d = e instanceof ApiError ? (e.detail as { detail?: { message?: string } }) : null;
      setError(d?.detail?.message ?? (e instanceof ApiError ? e.message : String(e)));
    }
  }, [name, caseId, spec, refresh]);

  const doStart = useCallback(async () => {
    if (!selected) return;
    setError(null);
    try {
      await api.startSweep(selected);
      setDetail((d) => (d ? { ...d, running: true } : d));
      const d = await api.getSweep(selected);
      setDetail(d);
    } catch (e) {
      const d = e instanceof ApiError ? (e.detail as { detail?: { message?: string } }) : null;
      setError(d?.detail?.message ?? (e instanceof ApiError ? e.message : String(e)));
    }
  }, [selected]);

  const doStop = useCallback(async () => {
    if (!selected) return;
    await api.stopSweep(selected).catch(() => undefined);
    setDetail(await api.getSweep(selected).catch(() => detail));
  }, [selected, detail]);

  return (
    <div className="flex flex-col gap-6">
      {/* ------------------------------------------------------ define one */}
      <div className="rounded-lg p-4" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
        <FieldLabel>Define a sweep</FieldLabel>
        <div className="mt-3 grid gap-3" style={{ gridTemplateColumns: "repeat(5, minmax(0,1fr))" }}>
          <label className="flex flex-col gap-1" style={{ fontSize: "var(--text-xs)" }}>
            <span style={{ color: "var(--ink-dim)" }}>Base case</span>
            <select
              value={caseId}
              onChange={(e) => setCaseId(e.target.value)}
              style={{
                background: "var(--surface-3)",
                border: "1px solid var(--border)",
                borderRadius: 6,
                height: 32,
                padding: "0 8px",
                fontSize: "var(--text-sm)",
              }}
            >
              <option value="">— choose —</option>
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1" style={{ fontSize: "var(--text-xs)" }}>
            <span style={{ color: "var(--ink-dim)" }}>Name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="sweep"
              style={{
                background: "var(--surface-3)",
                border: "1px solid var(--border)",
                borderRadius: 6,
                height: 32,
                padding: "0 8px",
                fontSize: "var(--text-sm)",
              }}
            />
          </label>
          <label className="flex flex-col gap-1" style={{ fontSize: "var(--text-xs)" }}>
            <span style={{ color: "var(--ink-dim)" }}>Deck slot</span>
            <input
              value={slot}
              onChange={(e) => setSlot(e.target.value)}
              style={{
                background: "var(--surface-3)",
                border: "1px solid var(--border)",
                borderRadius: 6,
                height: 32,
                padding: "0 8px",
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "var(--text-sm)",
              }}
            />
          </label>
          <label className="flex flex-col gap-1" style={{ fontSize: "var(--text-xs)" }}>
            <span style={{ color: "var(--ink-dim)" }}>Values</span>
            <input
              value={values}
              onChange={(e) => setValues(e.target.value)}
              style={{
                background: "var(--surface-3)",
                border: "1px solid var(--border)",
                borderRadius: 6,
                height: 32,
                padding: "0 8px",
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "var(--text-sm)",
              }}
            />
          </label>
          <label className="flex flex-col gap-1" style={{ fontSize: "var(--text-xs)" }}>
            <span style={{ color: "var(--ink-dim)" }}>Steps per run</span>
            <input
              value={steps}
              onChange={(e) => setSteps(e.target.value)}
              placeholder="the deck's"
              style={{
                background: "var(--surface-3)",
                border: "1px solid var(--border)",
                borderRadius: 6,
                height: 32,
                padding: "0 8px",
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "var(--text-sm)",
              }}
            />
          </label>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <button
            type="button"
            onClick={doPreview}
            className="rounded-md px-3"
            style={{
              height: 32,
              fontSize: "var(--text-sm)",
              background: "var(--surface-3)",
              color: "var(--ink-primary)",
              border: "1px solid var(--border)",
            }}
          >
            Check
          </button>
          <button
            type="button"
            onClick={doCreate}
            disabled={!caseId}
            className="rounded-md px-3"
            style={{
              height: 32,
              fontSize: "var(--text-sm)",
              background: caseId ? "var(--electric)" : "var(--surface-3)",
              color: caseId ? "var(--surface-0)" : "var(--ink-dim)",
              cursor: caseId ? "pointer" : "not-allowed",
            }}
          >
            Create
          </button>
          {preview !== null && (
            <span style={{ fontSize: "var(--text-xs)", color: "var(--ink-muted)" }}>
              <Quantity value={preview} unit="-" decimals={0} /> points; the first was applied
              to the deck and came back as it was set
            </span>
          )}
        </div>
        <p className="mt-3" style={{ fontSize: "var(--text-xs)", color: "var(--ink-dim)", lineHeight: 1.5, maxWidth: "72ch" }}>
          The deck is rewritten and read back on every point. MEANGEN reads with{" "}
          <code>READ(5,*)</code>: one extra value doesn’t raise an error, it shifts the
          entire rest of the deck by one position and produces a different machine. If the
          value doesn’t come back as it was set, the point does not run.
        </p>
        {error && (
          <p className="mt-2" style={{ fontSize: "var(--text-xs)", color: "var(--warning)" }}>
            {error}
          </p>
        )}
      </div>

      {/* -------------------------------------------------------- existing ones */}
      <div className="grid gap-6" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1.3fr)" }}>
        <div>
          <FieldLabel>Sweeps</FieldLabel>
          {list.length === 0 ? (
            <p className="mt-2" style={{ fontSize: "var(--text-sm)", color: "var(--ink-muted)" }}>
              None yet.
            </p>
          ) : (
            <div className="mt-2 overflow-hidden rounded-lg" style={{ border: "1px solid var(--border)" }}>
              {list.map((s) => {
                const active = s.id === selected;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelected(s.id)}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left"
                    style={{
                      background: active ? "var(--surface-3)" : "var(--surface-2)",
                      borderLeft: `3px solid ${active ? "var(--electric)" : "transparent"}`,
                      borderBottom: "1px solid var(--border)",
                      fontSize: "var(--text-sm)",
                    }}
                  >
                    <span className="min-w-0 truncate">{s.name}</span>
                    <span
                      style={{
                        fontFamily: "var(--quasar-font-mono)",
                        fontSize: "var(--text-xs)",
                        color: "var(--ink-muted)",
                      }}
                    >
                      {s.n_done}/{s.n_points}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div>
          <FieldLabel>Status</FieldLabel>
          {!detail ? (
            <p className="mt-2" style={{ fontSize: "var(--text-sm)", color: "var(--ink-muted)" }}>
              Choose a sweep.
            </p>
          ) : (
            <div className="mt-2 flex flex-col gap-3">
              <div className="flex items-center gap-3">
                {detail.running ? (
                  <button
                    type="button"
                    onClick={doStop}
                    className="inline-flex items-center gap-2 rounded-md px-3"
                    style={{
                      height: 32,
                      fontSize: "var(--text-sm)",
                      background: "var(--surface-3)",
                      color: "var(--ink-primary)",
                      border: "1px solid var(--border)",
                    }}
                    title="The current point finishes and is saved; the sweep stops after that"
                  >
                    <Square size={13} aria-hidden="true" />
                    Stop between points
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={doStart}
                    className="inline-flex items-center gap-2 rounded-md px-3"
                    style={{
                      height: 32,
                      fontSize: "var(--text-sm)",
                      background: "var(--electric)",
                      color: "var(--surface-0)",
                    }}
                    title="Resumes: points already completed are not repeated"
                  >
                    <Play size={13} aria-hidden="true" />
                    {detail.n_done > 0 ? "Resume" : "Run"}
                  </button>
                )}
                <span
                  className="flex items-center gap-2"
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "var(--text-xs)",
                    textTransform: "uppercase",
                    letterSpacing: "0.15em",
                    color: "var(--ink-muted)",
                  }}
                >
                  <span
                    aria-hidden="true"
                    className={detail.running ? "animate-pulse" : undefined}
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 999,
                      display: "inline-block",
                      background: detail.running ? "var(--electric)" : "var(--ink-dim)",
                    }}
                  />
                  {detail.running ? "Running" : "Stopped"}
                </span>
                <span style={{ fontSize: "var(--text-xs)", color: "var(--ink-muted)" }}>
                  {detail.n_done}/{detail.n_points} points
                </span>
              </div>

              {detail.progress?.last?.point_id && (
                <p
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "var(--text-xs)",
                    color: "var(--ink-dim)",
                  }}
                >
                  last: {detail.progress.last.point_id} · {detail.progress.last.state ?? "—"}
                </p>
              )}

              {dataset && (
                <>
                  <TrustCounts t={dataset.summary_by_trust} />
                  <p style={{ fontSize: "var(--text-xs)", color: "var(--ink-muted)", lineHeight: 1.5 }}>
                    <strong>
                      <Quantity value={dataset.n_in_dataset} unit="-" decimals={0} />
                    </strong>{" "}
                    rows in <code>dataset.csv</code> out of {dataset.n_points} points.{" "}
                    {dataset.rejected.length > 0 ? (
                      <>
                        Rejected <Quantity value={dataset.rejected.length} unit="-" decimals={0} />:{" "}
                        {dataset.rejected
                          .slice(0, 6)
                          .map((r) => `${r.point_id} (${r.reason})`)
                          .join(", ")}
                        {dataset.rejected.length > 6 ? "…" : ""}
                      </>
                    ) : (
                      "None rejected."
                    )}
                  </p>
                  <p className="flex flex-wrap items-center gap-4">
                    {["dataset.csv", "index.csv", "dataset.json"].map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() =>
                          downloadFile(`/sweeps/${detail.id}/files/${f}`, f).catch((e) =>
                            toast.error(e instanceof ApiError ? e.message : String(e)),
                          )
                        }
                        className="inline-flex items-center gap-1"
                        style={{
                          border: "none",
                          background: "transparent",
                          padding: 0,
                          cursor: "pointer",
                          fontFamily: "var(--quasar-font-mono)",
                          fontSize: "var(--text-xs)",
                          color: "var(--ink-primary)",
                        }}
                      >
                        <Table2 size={11} aria-hidden="true" />
                        {f}
                      </button>
                    ))}
                  </p>
                  <p style={{ fontSize: "var(--text-xs)", color: "var(--ink-dim)", lineHeight: 1.5, maxWidth: "72ch" }}>
                    <code>index.csv</code> carries <em>every</em> point, including the ones
                    that failed: it’s the one to audit. <code>dataset.csv</code> is the
                    table ready for training and leaves out the invalid runs
                    {dataset.include_invalid ? " (here they are included by explicit request)" : ""}.
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default SweepPanel;
