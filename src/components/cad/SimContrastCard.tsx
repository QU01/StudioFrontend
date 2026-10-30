"use client";

// SimContrastCard — fase 31.4 del CFD: en los resultados de una corrida CFD/FEM que salió de un nivel de
// simulación de un Modelo de Dominio, la predicción del modelo barato en el mismo θ, al lado. Rotulada como
// CONTRASTE, no como validación: que coincidan no prueba nada de ninguno de los dos. Si la corrida no tiene
// modelo barato asociado (404), no se pinta nada.

import { useEffect, useState } from "react";
import { getSimContrast, type SimContrast } from "@/lib/designers";
import { useT } from "@/lib/i18n";

const fmt = (x: number | null) => {
  if (x == null) return "—";
  const a = Math.abs(x);
  return a !== 0 && (a >= 1e4 || a < 1e-3) ? x.toExponential(3) : Number(x.toPrecision(4)).toString();
};

export function SimContrastCard({ runId }: { runId: string }) {
  const t = useT();
  const [data, setData] = useState<{ runId: string; contrast: SimContrast | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getSimContrast(runId).then((c) => {
      if (!cancelled) setData({ runId, contrast: c });
    });
    return () => {
      cancelled = true;
    };
  }, [runId]);

  const c = data?.runId === runId ? data.contrast : null;
  if (!c) return null;
  const th = { textAlign: "left" as const, padding: "4px 10px 4px 0", fontSize: 11, color: "var(--ink-dim)" };
  const td = { padding: "4px 10px 4px 0", fontSize: 12, color: "var(--ink-muted)", fontFamily: "var(--quasar-font-mono)" };
  return (
    <div
      className="rounded-md p-3 flex flex-col gap-2"
      style={{ background: "var(--surface-2)", border: "1px dashed rgba(255,255,255,0.18)" }}
      data-testid="sim-contrast-card"
    >
      <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: 11, textTransform: "uppercase",
                     letterSpacing: "0.12em", color: "var(--ink-dim)" }}>
        {t("designWorkflows.sim.contrastEyebrow")}
      </span>
      <p style={{ fontSize: 12, color: "var(--ink-muted)", lineHeight: 1.4 }}>{t("designWorkflows.sim.contrastNote")}</p>
      <p style={{ fontSize: 12, color: "var(--ink-primary)", fontFamily: "var(--quasar-font-mono)" }}>
        {t("designWorkflows.sim.contrastModel", { model: c.model_ref, cheap: c.cheap_level, level: c.level })}
      </p>
      <p style={{ fontSize: 11, color: "var(--ink-dim)", fontFamily: "var(--quasar-font-mono)" }}>
        θ {Object.entries(c.theta).map(([k, v]) => `${k}=${fmt(v)}`).join(" · ")}
      </p>
      {c.out_of_envelope ? (
        <p style={{ fontSize: 12, color: "var(--warning)" }}>{t("designWorkflows.sim.contrastOutside")}</p>
      ) : null}
      <table style={{ borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={th}>{t("designWorkflows.sim.colQoi")}</th>
            <th style={th}>{t("designWorkflows.sim.colExpensive")}</th>
            <th style={th}>{t("designWorkflows.sim.colCheap")}</th>
            <th style={th}>{t("designWorkflows.sim.colDiff")}</th>
          </tr>
        </thead>
        <tbody>
          {c.rows.map((r) => (
            <tr key={r.qoi}>
              <td style={td}>{r.qoi}</td>
              <td style={td}>{fmt(r.expensive)}</td>
              <td style={td}>{fmt(r.cheap)}</td>
              <td style={td}>
                {fmt(r.diff)}
                {r.rel_diff != null ? ` (${(r.rel_diff * 100).toFixed(1)} %)` : ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
