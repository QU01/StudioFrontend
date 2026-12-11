"use client";

import type { ChtReport, CircuitReport, ExchangerReport, NativeReport, ThermalReport } from "@/lib/cfdNative";
import { useT } from "@/lib/i18n";
import { Block, Note, fmt, hint, mono } from "./cfdUi";

/** Fase 20, T1: balance de energía con signos, potencia por pared y temperatura de mezcla. */
function ThermalSection({ thermal }: { thermal: ThermalReport }) {
  const t = useT();
  const eb = thermal.energy_balance;
  const mixed = Object.entries(thermal.mixed_temperature);
  return <section className="flex flex-col gap-2" data-testid="cfd-thermal-balance">
    <span style={hint}>{t("cad.cfd.thermal.balanceSign")}</span>
    <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
      <dt style={hint}>{t("cad.cfd.thermal.wallsIn")}</dt><dd style={mono(12)}>{fmt(eb.heat_in_walls_W, 5)} W</dd>
      <dt style={hint}>{t("cad.cfd.thermal.enthalpyRise")}</dt><dd style={mono(12)}>{fmt(eb.enthalpy_rise_W, 5)} W</dd>
      <dt style={hint}>{t("cad.cfd.thermal.imbalance")}</dt><dd style={mono(12)}>{fmt(eb.relative_imbalance, 3)}</dd>
      {eb.buoyancy_work_W !== undefined ? <><dt style={hint}>{t("cad.cfd.thermal.buoyancyWork")}</dt><dd style={mono(12)}>{fmt(eb.buoyancy_work_W, 4)} W</dd></> : null}
    </dl>
    {thermal.walls.length ? <table className="w-full" style={{ ...mono(11), borderCollapse: "collapse" }}>
      <thead><tr style={hint}>
        <th align="left">{t("cad.cfd.thermal.wall")}</th><th align="left">{t("cad.cfd.thermal.mode")}</th>
        <th align="right">Q [W]</th><th align="right">q̄ [W/m²]</th><th align="right">T̄ [K]</th>
      </tr></thead>
      <tbody>{thermal.walls.map(w => <tr key={w.zone}>
        <td>{w.zone}</td><td>{t(`cad.cfd.thermal.mode_${w.thermal}`)}</td>
        <td align="right">{fmt(w.heat_in_W, 4)}</td><td align="right">{fmt(w.heat_flux_mean, 4)}</td>
        <td align="right">{fmt(w.T_mean, 5)}</td>
      </tr>)}</tbody>
    </table> : null}
    {mixed.length ? <div className="flex flex-col gap-1" data-testid="cfd-thermal-mixed">
      <span style={hint}>{t("cad.cfd.thermal.mixed")}</span>
      {mixed.map(([zone, m]) => <span key={zone} style={mono(12)}>
        {zone}: {m.defined ? `${fmt(m.T_mixed, 6)} K` : t("cad.cfd.thermal.undefined")} · ṁ {fmt(m.mass_flow, 4)} kg/s
        {m.recirculation ? ` · ${t("cad.cfd.thermal.backflow", { pct: fmt(100 * m.backflow_mass_fraction, 3), out: fmt(m.T_mixed_out, 6), in: fmt(m.T_mixed_in, 6) })}` : ""}
      </span>)}
    </div> : null}
  </section>;
}

/** Fase 21: un circuito por componente del fluido y, con dos que intercambian calor, el intercambiador. */
function CircuitsSection({ circuits, exchanger }: { circuits: CircuitReport[]; exchanger?: ExchangerReport | null }) {
  const t = useT();
  return <section className="flex flex-col gap-2" data-testid="cfd-circuits">
    <span style={hint}>{t("cad.cfd.thermal.circuitsSign")}</span>
    <table className="w-full" style={{ ...mono(11), borderCollapse: "collapse" }}>
      <thead><tr style={hint}>
        <th align="left">{t("cad.cfd.thermal.circuit")}</th><th align="right">ṁ [kg/s]</th><th align="right">T in → out [K]</th>
        <th align="right">Δp [Pa]</th><th align="right">Q [W]</th><th align="right">{t("cad.cfd.thermal.closure")}</th>
      </tr></thead>
      <tbody>{circuits.map(c => <tr key={c.id}>
        <td>{c.id}</td><td align="right">{fmt(c.mass_flow, 4)}</td>
        <td align="right">{fmt(c.T_in, 5)} → {fmt(c.T_out, 5)}</td><td align="right">{fmt(c.dp_static, 4)}</td>
        <td align="right">{fmt(c.power_gained_W, 4)}</td><td align="right">{fmt(c.energy_closure_rel, 2)}</td>
      </tr>)}</tbody>
    </table>
    {exchanger ? exchanger.defined ? <dl className="grid grid-cols-2 gap-x-3 gap-y-1" data-testid="cfd-exchanger">
      <dt style={hint}>{t("cad.cfd.thermal.arrangement")}</dt><dd style={mono(12)}>{t(`cad.cfd.thermal.arr_${exchanger.arrangement}`)} ({exchanger.hot} → {exchanger.cold})</dd>
      <dt style={hint}>{t("cad.cfd.thermal.exchanged")}</dt><dd style={mono(12)}>{fmt(exchanger.power_W, 5)} W · {t("cad.cfd.thermal.imbalance")} {fmt(exchanger.power_imbalance_rel, 2)}</dd>
      <dt style={hint}>ε</dt><dd style={mono(12)}>{exchanger.effectiveness !== null && exchanger.effectiveness !== undefined ? fmt(exchanger.effectiveness, 4) : exchanger.effectiveness_reason}</dd>
      <dt style={hint}>UA · NTU</dt><dd style={mono(12)}>{exchanger.UA !== null && exchanger.UA !== undefined ? `${fmt(exchanger.UA, 4)} W/K · ${fmt(exchanger.NTU, 4)}` : exchanger.lmtd_reason}</dd>
      <dt style={hint}>C* = C_min/C_max</dt><dd style={mono(12)}>{fmt(exchanger.C_ratio, 4)}</dd>
    </dl> : <Note tone="info">{exchanger.reason}</Note> : null}
  </section>;
}

/** Fase 20, T2: acoplamiento CFD–FEM con las potencias de los dos lados de cada interfaz. */
function ChtSection({ cht }: { cht: ChtReport }) {
  const t = useT();
  return <section className="flex flex-col gap-2" data-testid="cfd-cht-results">
    <Note tone={cht.converged ? "info" : "warn"} testId="cfd-cht-status">
      {t(cht.converged ? "cad.cfd.thermal.chtConverged" : "cad.cfd.thermal.chtNotConverged", {
        n: String(cht.outer_iterations), scheme: t(`cad.cfd.thermal.scheme_${cht.scheme}`),
        mismatch: fmt(cht.power_mismatch_rel, 3), dT: fmt(cht.max_wall_temperature_change, 3) })}
    </Note>
    <span style={hint}>{t("cad.cfd.thermal.chtSign")}</span>
    {cht.interfaces.map(i => <div key={i.id} className="flex flex-col gap-1">
      <span style={mono(12)}>{i.id} · {i.solid_region} → {i.fluid_region}</span>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
        <dt style={hint}>{t("cad.cfd.thermal.powerSolid")}</dt><dd style={mono(12)}>{fmt(i.power_solid_W, 5)} W</dd>
        <dt style={hint}>{t("cad.cfd.thermal.powerFluid")}</dt><dd style={mono(12)}>{fmt(i.power_fluid_W, 5)} W</dd>
        <dt style={hint}>{t("cad.cfd.thermal.Tsolid")}</dt><dd style={mono(12)}>{fmt(i.T_solid.min, 5)} – {fmt(i.T_solid.max, 5)} K</dd>
        <dt style={hint}>{t("cad.cfd.thermal.Tfluid")}</dt><dd style={mono(12)}>{fmt(i.T_wall.min, 5)} – {fmt(i.T_wall.max, 5)} K</dd>
        <dt style={hint}>{t("cad.cfd.thermal.jump")}</dt><dd style={mono(12)}>{fmt(i.temperature_jump_max, 3)} K{i.resistance ? ` (R'' = ${fmt(i.resistance, 3)} m²·K/W)` : ""}</dd>
      </dl>
    </div>)}
    <span style={hint}>{t("cad.cfd.thermal.solidMesh", { nodes: String(cht.solid.nodes), elements: String(cht.solid.elements) })}</span>
    {cht.solid.regions_result.map(r => <span key={r.id} style={mono(12)}>
      {r.id}: T {fmt(r.T_min, 5)} – {fmt(r.T_max, 5)} K · T̄ {fmt(r.T_mean, 5)} K{r.heat_source_W ? ` · ${t("cad.cfd.thermal.source")} ${fmt(r.heat_source_W, 4)} W` : ""}
    </span>)}
    {cht.solid.boundaries_result.filter(b => b.kind !== "adiabatic").map(b => <span key={b.zone} style={hint}>
      {b.zone} ({t(`cad.cfd.thermal.mode_${b.kind}`)}): {fmt(b.heat_in_W, 5)} W
    </span>)}
    {cht.global_balance ? <span style={hint}>{t("cad.cfd.thermal.global", { rel: fmt(cht.global_balance.relative_imbalance, 3) })}</span> : null}
    {(cht.interface_coefficients ?? []).map(c => <span key={c.id} style={hint} data-testid="cfd-interface-coefficients">
      {c.h !== null ? t("cad.cfd.thermal.coefficients", { id: c.id, h: fmt(c.h, 4), nu: fmt(c.nusselt, 4), tref: fmt(c.T_ref, 5), len: fmt(c.length, 3) })
        : `${c.id}: ${c.reason}`}
    </span>)}
  </section>;
}

export function CfdThermalResults({ report }: { report: NativeReport }) {
  const t = useT();
  if (!report.thermal && !report.cht) return null;
  return <Block title={t("cad.cfd.thermal.title")}>
    <div className="flex flex-col gap-3" data-testid="cfd-thermal-results">
      {report.cht ? <ChtSection cht={report.cht} /> : null}
      {report.thermal?.circuits?.length ? <CircuitsSection circuits={report.thermal.circuits} exchanger={report.exchanger} /> : null}
      {report.thermal ? <ThermalSection thermal={report.thermal} /> : null}
    </div>
  </Block>;
}
