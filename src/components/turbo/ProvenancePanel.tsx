"use client";

// ProvenancePanel — which binaries produced THIS run.
//
// A run whose producing binary is unknown is not reproducible, and that is not a slogan:
// MEANGEN 17.4 is broken on the radial path and returns eta = 1.0 without saying so, so
// "which MEANGEN made this number" is the difference between a result and a rumour.
//
// The export manifest has carried this from the start. What was missing was being able to
// SEE it from the app, without opening a `.json` next to a `.npz`.

import { useEffect, useState } from "react";
import { api, ApiError, type BinariesReport } from "@/lib/turbo/api";
import { FieldLabel, Quantity } from "@/components/turbo/Quantity";

export function ProvenancePanel({
  grid,
  mesh,
  steps,
}: {
  grid?: { IM?: number; JM?: number; KM?: number } | null;
  mesh?: Record<string, unknown> | null;
  /** Steps actually run, from the run's quality block. */
  steps?: number | null;
}) {
  const [bin, setBin] = useState<BinariesReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .binaries()
      .then((b) => alive && setBin(b))
      .catch((e: ApiError) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, []);

  const negVolumes = Number(mesh?.negative_volumes ?? 0);
  const gridNan = Number(mesh?.grid_expansion_nan ?? 0);

  return (
    <div
      className="rounded-lg p-4"
      style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
    >
      <FieldLabel>Provenance</FieldLabel>

      {error ? (
        <p className="mt-3" style={{ fontSize: "var(--text-xs)", color: "var(--warning)" }}>
          {error}
        </p>
      ) : !bin ? (
        <p className="mt-3" style={{ fontSize: "var(--text-xs)", color: "var(--ink-dim)" }}>
          Reading the chain…
        </p>
      ) : (
        <table className="mt-3 w-full" style={{ fontSize: "var(--text-xs)" }}>
          <tbody>
            {(["meangen", "stagen", "multall"] as const).map((k) => {
              const b = bin.binaries?.[k];
              return (
                <tr key={k}>
                  <td style={{ color: "var(--ink-dim)", paddingRight: 12 }}>{k}</td>
                  <td style={{ fontFamily: "var(--quasar-font-mono)", paddingRight: 12 }}>
                    {bin.versions?.[k] ?? "—"}
                  </td>
                  <td
                    style={{
                      fontFamily: "var(--quasar-font-mono)",
                      color: "var(--ink-muted)",
                    }}
                    title={b?.sha256 ?? "not installed"}
                  >
                    {/* Sixteen characters is enough to tell two builds apart by eye; the
                        whole hash is in the title and in the export manifest. */}
                    {b?.sha256 ? `${b.sha256.slice(0, 16)}…` : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <div
        className="mt-4 flex flex-wrap gap-x-6 gap-y-2"
        style={{ fontSize: "var(--text-xs)", color: "var(--ink-muted)" }}
      >
        {grid?.IM ? (
          <span>
            mesh{" "}
            <span style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-primary)" }}>
              {grid.IM}×{grid.JM}×{grid.KM}
            </span>
          </span>
        ) : null}
        {steps != null && (
          <span>
            steps run <Quantity value={steps} unit="-" decimals={0} />
          </span>
        )}
        {negVolumes > 0 && (
          <span style={{ color: "var(--error)" }}>
            negative volumes <Quantity value={negVolumes} unit="-" decimals={0} />
          </span>
        )}
        {gridNan > 0 && (
          <span style={{ color: "var(--error)" }}>
            mesh NaN <Quantity value={gridNan} unit="-" decimals={0} />
          </span>
        )}
      </div>

      <p
        className="mt-4"
        style={{ fontSize: "var(--text-xs)", color: "var(--ink-dim)", lineHeight: 1.5 }}
      >
        These same hashes travel inside the export manifest. A run whose producing binary
        is unknown is not reproducible.
      </p>
    </div>
  );
}

export default ProvenancePanel;
