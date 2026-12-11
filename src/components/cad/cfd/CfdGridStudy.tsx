"use client";

// Estudio de convergencia de malla (plan CFD nativo, 17.6) sobre las corridas Quasar de un estudio.
//
// Pide `POST /api/cfd/grid-convergence` con tres o más corridas y una cantidad con historial (Cd o Cl).
// Muestra los requisitos comprobados (misma petición, mismo dominio, razón de refinamiento y error
// iterativo), las mallas usadas y el veredicto. El orden observado sale sólo con convergencia monótona.
// El GCI y el valor extrapolado salen sólo en régimen asintótico; si no lo hay, la tarjeta da el motivo.
// La sensibilidad al dominio se estudia aparte, y la tarjeta lo dice.

import { useState } from "react";
import { postGridConvergence, type GridStudy } from "@/lib/cfdNative";
import { useLocale } from "@/lib/i18n";
import { fmt, pct } from "./cfdUi";

const VERDICTS: Record<GridStudy["verdict"], [string, string]> = {
  asymptotic: ["Régimen asintótico: orden observado y GCI válidos para esta cantidad", "Asymptotic range: observed order and GCI valid for this quantity"],
  not_asymptotic: ["Convergencia monótona pero sin régimen asintótico: no se da GCI", "Monotonic convergence but not asymptotic: no GCI is given"],
  oscillatory: ["Convergencia oscilatoria: orden y GCI no definidos", "Oscillatory convergence: order and GCI undefined"],
  divergent: ["Diverge al refinar: orden y GCI no definidos", "Diverges under refinement: order and GCI undefined"],
  unmeasurable: ["Diferencias entre mallas por debajo del redondeo", "Grid differences below round-off"],
  prerequisites_not_met: ["Requisitos no cumplidos: no se calcula el orden", "Prerequisites not met: the order is not computed"],
};

export function CfdGridStudy({ runIds }: { runIds: string[] }) {
  const { locale } = useLocale();
  const tr = (es: string, en: string) => (locale === "es" ? es : en);
  const [quantity, setQuantity] = useState<"cd" | "cl">("cd");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [study, setStudy] = useState<GridStudy | null>(null);
  if (runIds.length < 3) return null;
  const run = async () => {
    setBusy(true);
    setError("");
    try {
      setStudy(await postGridConvergence({ run_ids: runIds.slice(0, 8), quantity }));
    } catch (e) {
      setStudy(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const r = study?.result ?? null;
  return (
    <div className="mt-1 flex flex-col gap-1 rounded border border-[var(--surface-3)] p-2" data-testid="cfd-grid-study">
      <div className="flex flex-wrap items-center gap-2">
        <strong>{tr("Estudio de malla", "Grid study")}</strong>
        <select aria-label={tr("Cantidad", "Quantity")} value={quantity} onChange={(e) => setQuantity(e.target.value as "cd" | "cl")}>
          <option value="cd">Cd</option>
          <option value="cl">Cl</option>
        </select>
        <button type="button" disabled={busy} onClick={() => void run()} className="text-[var(--electric)] disabled:opacity-50">
          {busy ? tr("Calculando…", "Computing…") : tr(`Analizar ${runIds.length} corridas`, `Analyze ${runIds.length} runs`)}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {study && (
        <>
          <p data-testid="cfd-grid-verdict" style={{ color: study.verdict === "asymptotic" ? "#10B981" : "#F59E0B" }}>
            {tr(...VERDICTS[study.verdict])}
          </p>
          <table className="w-full">
            <thead>
              <tr><th className="text-left">{tr("Malla", "Grid")}</th><th className="text-right">{tr("celdas", "cells")}</th><th className="text-right">h [m]</th><th className="text-right">{study.quantity}</th><th className="text-right">{tr("err. iterativo", "iter. error")}</th></tr>
            </thead>
            <tbody>
              {study.grids.map((g) => (
                <tr key={g.label} style={{ opacity: study.used.includes(g.label) ? 1 : 0.55 }}>
                  <td>{g.label}</td><td className="text-right">{g.cells ?? "—"}</td><td className="text-right">{fmt(g.h)}</td><td className="text-right">{fmt(g.value, 6)}</td><td className="text-right">{fmt(g.iterative_error)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul>
            {study.prerequisites.map((c) => (
              <li key={c.check} style={{ color: c.ok ? "var(--ink-muted)" : "#EF4444" }}>{c.ok ? "✓" : "✗"} {c.check}: {c.detail}</li>
            ))}
          </ul>
          {r && (
            <p>
              r21 {fmt(r.r21)} · r32 {fmt(r.r32)} · R {fmt(r.R)} · {tr("orden observado", "observed order")} {fmt(r.observed_order, 3)} ({tr("formal", "formal")} {study.p_formal})
              {r.asymptotic ? ` · φ_ext ${fmt(r.extrapolated, 6)} · GCI ${pct(r.gci_fine)} · GCI32 ${pct(r.gci_medium)} · ${tr("razón", "ratio")} ${fmt(r.asymptotic_ratio, 4)}` : ""}
            </p>
          )}
          {r?.reasons.map((m) => <p key={m} style={{ color: "#F59E0B" }}>{m}</p>)}
          <p style={{ color: "var(--ink-dim)" }}>{study.method}. {study.domain_note}. {study.scope}.</p>
        </>
      )}
    </div>
  );
}
