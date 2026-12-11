import type { PublishedWidget } from "../types";
import { useRenderT, type RenderDict } from "../lang";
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

const TEXT: RenderDict<{ noQois: string; dontKnow: string; nd: string; footer: string }> = {
  es: {
    noQois: "Las corridas del snapshot no declaran QoIs.",
    dontKnow: "No sé",
    nd: " · σ n/d",
    footer: "Valor del candidato recomendado ± 2σ calibrada. * = σ cruda (pre-Fase-3), no garantía.",
  },
  en: {
    noQois: "The snapshot runs declare no QoIs.",
    dontKnow: "Don't know",
    nd: " · σ n/a",
    footer: "Recommended candidate value ± 2σ calibrated. * = raw σ (pre-Phase 3), not a guarantee.",
  },
};

/** Tabla comparativa de QoIs con bandas σ — filas = QoIs, columnas = runs (D-105). */
export function QoiComparisonTable({ widget }: { widget: PublishedWidget }) {
  const tx = useRenderT(TEXT);
  const emptyMsg = useRenderT(EMPTY_COMPARISON);
  const config = widget.config ?? {};
  const cols = toColumns(snapshotRuns(widget.data_snapshot, config));
  if (cols.length < 2) return <ComparisonEmpty message={emptyMsg} />;

  const requested = Array.isArray(config.qois) ? (config.qois as unknown[]).map(String) : [];
  const allQois = allQoisOf(cols);
  const qois = requested.length > 0 ? requested.filter((q) => allQois.includes(q)) : allQois;
  if (qois.length === 0) return <ComparisonEmpty message={tx.noQois} />;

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
                      {tx.dontKnow}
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
                      <span className="text-ink-dim">{tx.nd}</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="px-2 py-1 text-[9px] text-ink-dim">
        {tx.footer}
      </div>
    </div>
  );
}
