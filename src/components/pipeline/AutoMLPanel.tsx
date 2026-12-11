"use client";

// @pipeline-ui-gate

import { useId, useState } from "react";
import { X } from "lucide-react";
import { runAutoML, type AutoMLResult } from "@/lib/api";
import { useT } from "@/lib/i18n";

interface AutoMLPanelProps {
  isOpen: boolean;
  onClose: () => void;
  columnNames: string[];
}

const LABEL = "text-[12px] text-[var(--ink-dim)] uppercase tracking-widest font-semibold";
const FIELD = "rounded-md text-[12px] text-[var(--ink-primary)] px-3 py-2 outline-none disabled:opacity-50";
const FIELD_STYLE: React.CSSProperties = { background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.12)" };

/** Tabla de resultados: el mejor modelo en el resumen y la lista de modelos probados, de mejor a peor. */
export function AutoMLResults({ result }: { result: AutoMLResult }) {
  const t = useT();
  const sortedModels = [...result.models_tried].sort((a, b) => {
    const av = a.metric_value ?? -Infinity;
    const bv = b.metric_value ?? -Infinity;
    return bv - av;
  });

  return (
    <div className="flex flex-col gap-5">
      {/* Summary */}
      <div className="rounded-lg p-4" style={{ background: "color-mix(in oklch, var(--success) 8%, transparent)", border: "1px solid color-mix(in oklch, var(--success) 25%, transparent)" }}>
        <div className="text-[20px] font-semibold text-[var(--success)] mb-1">{result.best_estimator}</div>
        <div className="text-[12px] text-[var(--ink-muted)] mb-1">
          <span className="text-[var(--ink-dim)]">{result.metric}:</span>{" "}
          <span className="text-[var(--success)] font-semibold">{(1 - result.best_loss).toFixed(3)}</span>
        </div>
        <div className="text-[12px] text-[var(--ink-dim)] uppercase tracking-widest">{t("pipeline.modals.autoML.task", { task: result.task })}</div>
      </div>

      {/* Models tried table */}
      {sortedModels.length > 0 && (
        <div>
          <div className={`${LABEL} mb-2`}>{t("pipeline.modals.autoML.modelsTried")}</div>
          <table className="w-full text-[12px]" style={{ borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
                <th className="text-left py-2 pr-4 text-[var(--ink-dim)] font-semibold text-[12px] uppercase tracking-wide">{t("pipeline.modals.autoML.model")}</th>
                <th className="text-right py-2 text-[var(--ink-dim)] font-semibold text-[12px] uppercase tracking-wide">{t("pipeline.modals.autoML.score")}</th>
              </tr>
            </thead>
            <tbody>
              {sortedModels.map((m, i) => {
                const isBest = m.model === result.best_estimator;
                return (
                  <tr
                    key={`${m.model}-${i}`}
                    style={{
                      borderBottom: "1px solid rgba(255,255,255,0.04)",
                      background: isBest ? "color-mix(in oklch, var(--success) 8%, transparent)" : "transparent",
                    }}
                  >
                    <td className="py-2 pr-4" style={{ color: isBest ? "var(--success)" : "var(--ink-muted)" }}>
                      {isBest && <span className="mr-2 text-[var(--success)]" aria-hidden="true">★</span>}
                      {m.model}
                    </td>
                    <td className="py-2 text-right font-mono" style={{ color: isBest ? "var(--success)" : "var(--ink-dim)" }}>
                      {m.metric_value != null ? m.metric_value.toFixed(4) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function AutoMLPanel({ isOpen, onClose, columnNames }: AutoMLPanelProps) {
  const t = useT();
  const titleId = useId();
  const targetId = useId();
  const budgetId = useId();
  const [target, setTarget] = useState<string>(columnNames[0] ?? "");
  const [timeBudget, setTimeBudget] = useState<number>(60);
  const [isRunning, setIsRunning] = useState(false);
  const [result, setResult] = useState<AutoMLResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleRun = async () => {
    if (!target) return;
    setIsRunning(true);
    setResult(null);
    setError(null);
    try {
      const res = await runAutoML(target, timeBudget, []);
      setResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("pipeline.modals.autoML.failed"));
    } finally {
      setIsRunning(false);
    }
  };

  const spinner = (size: number) => (
    <svg className="animate-spin" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeDasharray="60" strokeDashoffset="20" strokeLinecap="round" />
    </svg>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: "rgba(0,0,0,0.55)", backdropFilter: "blur(4px)" }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex flex-col rounded-xl overflow-y-auto"
        style={{
          background: "var(--surface-2)",
          border: "1px solid rgba(255,255,255,0.1)",
          width: 640,
          maxHeight: "80vh",
          padding: "1.5rem",
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-5">
          <h2 id={titleId} className="text-[16px] font-semibold text-[var(--ink-primary)] tracking-wide">{t("pipeline.modals.autoML.title")}</h2>
          <button
            onClick={onClose}
            aria-label={t("pipeline.modals.autoML.close")}
            className="text-[var(--ink-dim)] hover:text-[var(--ink-primary)] transition-colors rounded p-1"
          >
            <X size={18} />
          </button>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-end gap-4 mb-5">
          <div className="flex flex-col gap-1">
            <label htmlFor={targetId} className={LABEL}>{t("pipeline.modals.autoML.targetColumn")}</label>
            <select
              id={targetId}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              disabled={isRunning}
              className={FIELD}
              style={{ ...FIELD_STYLE, minWidth: 160 }}
            >
              {columnNames.length === 0 && (
                <option value="">{t("pipeline.modals.autoML.noDataset")}</option>
              )}
              {columnNames.map((col) => (
                <option key={col} value={col}>{col}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={budgetId} className={LABEL}>{t("pipeline.modals.autoML.timeBudget")}</label>
            <input
              id={budgetId}
              type="number"
              value={timeBudget}
              min={10}
              max={300}
              disabled={isRunning}
              onChange={(e) => setTimeBudget(Number(e.target.value))}
              className={`${FIELD} w-24`}
              style={FIELD_STYLE}
            />
          </div>

          <button
            onClick={handleRun}
            disabled={isRunning || !target}
            className="flex items-center gap-2 px-4 py-2 rounded-md text-[12px] font-semibold text-[var(--surface-0)] transition-all hover:opacity-90 active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed"
            style={{ background: "var(--electric)", border: "1px solid var(--electric-bright)" }}
          >
            {isRunning ? (
              <>
                {spinner(14)}
                {t("pipeline.modals.autoML.running")}
              </>
            ) : (
              t("pipeline.modals.autoML.run")
            )}
          </button>
        </div>

        {/* Loading state */}
        {isRunning && (
          <div role="status" className="flex items-center gap-3 py-6 justify-center text-[var(--ink-muted)] text-[12px]">
            <span className="text-[var(--electric)]">{spinner(18)}</span>
            {t("pipeline.modals.autoML.searching", { seconds: timeBudget })}
          </div>
        )}

        {/* Error */}
        {error && !isRunning && (
          <div role="alert" className="rounded-lg px-4 py-3 text-[12px] text-[var(--error)] mb-4" style={{ background: "color-mix(in oklch, var(--error) 10%, transparent)", border: "1px solid color-mix(in oklch, var(--error) 25%, transparent)" }}>
            {error}
          </div>
        )}

        {/* Result */}
        {result && !isRunning && <AutoMLResults result={result} />}
      </div>
    </div>
  );
}
