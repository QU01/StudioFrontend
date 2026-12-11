"use client";

import type { NativeReport, TransportBalance } from "@/lib/cfdNative";
import { useT } from "@/lib/i18n";
import { Block, Note, fmt, hint, mono } from "./cfdUi";

/** Tabla de balances de un grupo (especies o escalares) con el rango y la media de salida. */
function BalanceTable({ rows, head, unit }: { rows: TransportBalance[]; head: string; unit: (b: TransportBalance) => string }) {
  const t = useT();
  return <table className="w-full" style={{ ...mono(11), borderCollapse: "collapse" }}>
    <thead><tr style={hint}>
      <th align="left">{head}</th><th align="right">{t("cad.cfd.transport.range")}</th>
      <th align="right">{t("cad.cfd.transport.outlet")}</th><th align="right">{t("cad.cfd.transport.wall")}</th>
      <th align="right">{t("cad.cfd.transport.source")}</th><th align="right">{t("cad.cfd.transport.imbalance")}</th>
    </tr></thead>
    <tbody>{rows.map(b => <tr key={b.id}>
      <td>{b.label && b.label !== b.id ? `${b.id} (${b.label})` : b.id}{unit(b)}</td>
      <td align="right">{fmt(b.min, 4)} – {fmt(b.max, 4)}</td>
      <td align="right">{fmt(b.outlet_mean, 5)}</td>
      <td align="right">{fmt(b.boundary_diffusion + b.imposed_flux, 3)}</td>
      <td align="right">{b.source_kind ? `${t(`cad.cfd.transport.source_${b.source_kind}`)} ${fmt(b.source, 3)}` : t("cad.cfd.transport.source_none")}</td>
      <td align="right">{fmt(b.imbalance_rel, 2)}</td>
    </tr>)}</tbody>
  </table>;
}

/** Fase 22: especies miscibles y escalares pasivos con su balance, la suma de fracciones y la mezcla. */
export function CfdTransportResults({ report }: { report: NativeReport }) {
  const t = useT();
  const tr = report.transport;
  if (!tr) return null;
  const its = Math.max(0, ...Object.values(tr.solves ?? {}).map(s => s.iterations));
  const change = Math.max(0, ...Object.values(tr.solves ?? {}).map(s => s.max_change));
  const mix = tr.mixture;
  const zones = Object.entries(tr.zones ?? {});
  const ids = [...tr.species, ...tr.scalars].map(b => b.id);
  return <Block title={t("cad.cfd.transport.title")}>
    <div className="flex flex-col gap-3" data-testid="cfd-transport-results">
      <Note tone={tr.converged ? "info" : "warn"} testId="cfd-transport-status">
        {tr.converged ? t("cad.cfd.transport.converged", { order: String(tr.order), its: String(its) })
          : t("cad.cfd.transport.notConverged", { change: fmt(change, 2) })}
      </Note>
      <span style={hint}>{t("cad.cfd.transport.balanceSign")}</span>
      {tr.species.length ? <BalanceTable rows={tr.species} head={t("cad.cfd.transport.species")} unit={() => ""} /> : null}
      {tr.sum ? <span style={hint} data-testid="cfd-transport-sum">{t("cad.cfd.transport.sum", { err: fmt(tr.sum.max_abs_error, 2) })}</span> : null}
      {mix ? <span style={hint} data-testid="cfd-transport-mixture">
        {t("cad.cfd.transport.mixture", { rho: fmt(mix.mismatch.density, 3), cp: fmt(mix.mismatch.cp, 3) })}
        {mix.mismatch.viscosity !== undefined ? t("cad.cfd.transport.mixtureTransport", {
          mu: fmt(mix.mismatch.viscosity, 3), k: fmt(mix.mismatch.conductivity, 3) }) : ""}
      </span> : null}
      {mix && mix.enthalpy_diffusion.ratio_to_conduction !== null ? <span style={hint}>
        {t("cad.cfd.transport.enthalpy", { ratio: fmt(mix.enthalpy_diffusion.ratio_to_conduction, 3),
          tref: fmt(mix.enthalpy_diffusion.reference_temperature, 5) })}
      </span> : null}
      {tr.scalars.length ? <BalanceTable rows={tr.scalars} head={t("cad.cfd.transport.scalar")}
        unit={b => b.unit && b.unit !== "1" ? ` [${b.unit}]` : ""} /> : null}
      {tr.scalars.filter(b => b.outlet_index !== undefined).map(b => <span key={b.id} style={mono(12)}>
        {t("cad.cfd.transport.hemolysis", { id: b.id, index: fmt(b.outlet_index, 4) })}
      </span>)}
      {zones.length ? <div className="flex flex-col gap-1" data-testid="cfd-transport-zones">
        <span style={hint}>{t("cad.cfd.transport.zones")}</span>
        <table className="w-full" style={{ ...mono(11), borderCollapse: "collapse" }}>
          <thead><tr style={hint}><th align="left">{t("cad.cfd.transport.zone")}</th><th align="right">ṁ [kg/s]</th>
            {ids.map(id => <th key={id} align="right">{id}</th>)}</tr></thead>
          <tbody>{zones.map(([zone, z]) => <tr key={zone}>
            <td>{zone}</td><td align="right">{fmt(z.mass_flow, 4)}</td>
            {ids.map(id => <td key={id} align="right">{fmt(z.values[id], 4)}</td>)}
          </tr>)}</tbody>
        </table>
      </div> : null}
    </div>
  </Block>;
}
