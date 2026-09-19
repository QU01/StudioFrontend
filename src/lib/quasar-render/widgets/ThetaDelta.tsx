import type { PublishedWidget } from "../types";
import { ComparisonEmpty } from "./ComparisonEmpty";
import { EMPTY_COMPARISON, TABLE_CLASS, TD_CLASS, TH_CLASS, fmtNum, snapshotRuns, toColumns } from "./comparison";

/** Δθ — parámetros θ del candidato recomendado de cada run vs. la línea base (D-105). */
export function ThetaDelta({ widget }: { widget: PublishedWidget }) {
  const config = widget.config ?? {};
  const cols = toColumns(snapshotRuns(widget.data_snapshot, config));
  if (cols.length < 2) return <ComparisonEmpty message={EMPTY_COMPARISON} />;

  const base = cols[0];
  const baseTheta = Array.isArray(base.candidate?.theta) ? base.candidate.theta : [];
  const names = base.dr.theta_names ?? baseTheta.map((_, i) => `θ${i}`);
  if (names.length === 0) return <ComparisonEmpty message="La corrida base no declara parámetros θ." />;

  return (
    <div className="h-full w-full overflow-auto">
      <table className={TABLE_CLASS}>
        <thead className="sticky top-0">
          <tr>
            <th className={`${TH_CLASS} text-left text-ink-dim`}>θ</th>
            {cols.map((c, i) => (
              <th key={c.id} className={`${TH_CLASS} text-right text-ink-muted`}>
                Run #{c.id}
                {i === 0 ? " (base)" : ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {names.map((name, ti) => (
            <tr key={`${name}-${ti}`} className="border-b border-white/5">
              <td className={`${TD_CLASS} text-ink-muted`}>{name}</td>
              {cols.map((c, ci) => {
                const theta = Array.isArray(c.candidate?.theta) ? c.candidate.theta : [];
                const v = theta[ti];
                if (typeof v !== "number") {
                  return (
                    <td key={c.id} className={`${TD_CLASS} text-right text-amber-400`}>
                      No sé
                    </td>
                  );
                }
                const b = baseTheta[ti];
                const showDelta = ci > 0 && typeof b === "number" && b !== 0;
                const deltaPct = showDelta ? ((v - b) / b) * 100 : NaN;
                return (
                  <td key={c.id} className={`${TD_CLASS} text-right text-ink-primary`}>
                    {fmtNum(v)}
                    {showDelta && Number.isFinite(deltaPct) && (
                      <span className="text-ink-dim">
                        {" "}
                        ({deltaPct >= 0 ? "+" : ""}
                        {deltaPct.toFixed(1)}%)
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="px-2 py-1 text-[9px] text-ink-dim">
        θ del candidato recomendado; Δ% relativo a Run #{base.id} (línea base).
      </div>
    </div>
  );
}
