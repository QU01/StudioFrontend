"use client";

import type { NativeReport } from "@/lib/cfdNative";
import { useT } from "@/lib/i18n";
import { Block, Note, fmt, hint, mono } from "./cfdUi";

/** Fase 24: masas por fase integradas desde α y su balance, cotas de α, interfaz y velocidad máxima. */
export function CfdVofResults({ report }: { report: NativeReport }) {
  const t = useT();
  const v = report.vof;
  if (!v) return null;
  const m = v.mass;
  const numerics = v.numerics as { interface_compression?: { coefficient?: number } };
  return <Block title={t("cad.cfd.vof.title")}>
    <div className="flex flex-col gap-3" data-testid="cfd-vof-results">
      <span style={hint}>{t("cad.cfd.vof.model", { p1: v.phases[0], p2: v.phases[1], T: fmt(v.model.temperature, 5),
        c: fmt(numerics.interface_compression?.coefficient ?? null, 2) })}</span>
      <table className="w-full" style={{ ...mono(11), borderCollapse: "collapse" }} data-testid="cfd-vof-mass">
        <thead><tr style={hint}>
          <th align="left">{t("cad.cfd.vof.phase")}</th><th align="right">{t("cad.cfd.vof.massInitial")}</th>
          <th align="right">{t("cad.cfd.vof.massFinal")}</th><th align="right">{t("cad.cfd.vof.outflow")}</th>
          <th align="right">{t("cad.cfd.vof.imbalance")}</th>
        </tr></thead>
        <tbody>{v.phases.map((name, k) => <tr key={name}>
          <td>{name}</td><td align="right">{fmt(m.initial?.[k] ?? null, 6)}</td><td align="right">{fmt(m.final[k], 6)}</td>
          <td align="right">{fmt(m.outflow?.[k] ?? null, 4)}</td><td align="right">{fmt(m.imbalance_rel?.[k] ?? null, 2)}</td>
        </tr>)}</tbody>
      </table>
      <Note tone={v.alpha.min < -1e-6 || v.alpha.max > 1 + 1e-6 ? "warn" : "info"} testId="cfd-vof-alpha">
        {t("cad.cfd.vof.alpha", { min: fmt(v.alpha.min, 3), max: fmt(v.alpha.max, 7) })}
      </Note>
      <span style={mono(12)}>{t("cad.cfd.vof.interface", { level: fmt(v.interface.level, 2),
        cells: String(v.interface.band_cells), area: fmt(v.interface.area, 4) })}</span>
      <span style={hint}>{t("cad.cfd.vof.speed", { max: fmt(v.speed.max, 3), final: fmt(v.speed.final_max, 3) })}</span>
      <span style={hint}>{t("cad.cfd.vof.scale", { u: fmt(v.velocity_scale, 3) })}
        {v.capillary_time_step !== null ? " " + t("cad.cfd.vof.capillary", { dt: fmt(v.capillary_time_step, 3) }) : ""}</span>
    </div>
  </Block>;
}
