import type { PublishedWidget } from "../types";
import { ComparisonEmpty } from "./ComparisonEmpty";
import {
  EMPTY_COMPARISON,
  TABLE_CLASS,
  TD_CLASS,
  TH_CLASS,
  allQoisOf,
  fmtNum,
  numOf,
  sigmaOf,
  snapshotRuns,
  toColumns,
} from "./comparison";

/** Tabla comparativa de QoIs con bandas σ — filas = QoIs, columnas = runs (D-105). */
export function QoiComparisonTable({ widget }: { widget: PublishedWidget }) {
  const config = widget.config ?? {};
  const cols = toColumns(snapshotRuns(widget.data_snapshot, config));
  if (cols.length < 2) return <ComparisonEmpty message={EMPTY_COMPARISON} />;

  const requested = Array.isArray(config.qois) ? (config.qois as unknown[]).map(String) : [];
  const allQois = allQoisOf(cols);
  const qois = requested.length > 0 ? requested.filter((q) => allQois.includes(q)) : allQois;
  if (qois.length === 0) return <ComparisonEmpty message="Las corridas del snapshot no declaran QoIs." />;

  return (
    <div className="h-full w-full overflow-auto">
      <table className={TABLE_CLASS}>
        <thead className="sticky top-0">
          <tr>
            <th className={`${TH_CLASS} text-left text-ink-dim`}>QoI</th>
            {cols.map((c) => (
              <th key={c.id} className={`${TH_CLASS} text-right text-ink-muted`}>
                Run #{c.id}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {qois.map((q) => (
            <tr key={q} className="border-b border-white/5">
              <td className={`${TD_CLASS} text-ink-muted`}>{q}</td>
              {cols.map((c) => {
                if (!c.candidate) {
                  return (
                    <td key={c.id} className={`${TD_CLASS} text-right text-amber-400`}>
                      No sé
                    </td>
                  );
                }
                const val = numOf(c.candidate, q);
                const s = sigmaOf(c.candidate);
                return (
                  <td key={c.id} className={`${TD_CLASS} text-right text-ink-primary`}>
                    {fmtNum(val)}
                    {s ? (
                      <span className="text-quasar-glow">
                        {" "}
                        ± {fmtNum(2 * s.value)}
                        {s.calibrated ? "" : "*"}
                      </span>
                    ) : (
                      <span className="text-ink-dim"> · σ n/d</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="px-2 py-1 text-[9px] text-ink-dim">
        Valor del candidato recomendado ± 2σ calibrada. * = σ cruda (pre-Fase-3), no garantía.
      </div>
    </div>
  );
}
