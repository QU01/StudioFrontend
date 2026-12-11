"use client";

import type { NativeReport } from "@/lib/cfdNative";
import { useT } from "@/lib/i18n";
import { Block, fmt, hint, mono } from "./cfdUi";

/** Bloque M (MHD): potencias, eficiencia de acoplamiento y parámetros de acoplamiento de la corrida. */
export function CfdInductionResults({ report }: { report: NativeReport }) {
  const t = useT();
  const ind = report.induction;
  if (!ind) return null;
  const row = (label: string, value: string) => <><dt style={hint}>{label}</dt><dd style={mono(12)}>{value}</dd></>;
  return <Block title={t("cad.cfd.induction.results")}>
    <dl className="grid grid-cols-2 gap-x-3 gap-y-1" data-testid="cfd-induction-results">
      {row(t("cad.cfd.induction.gasPower"), `${fmt(ind.gas_power_W / 1e3, 5)} kW`)}
      {row(t("cad.cfd.induction.coilLoss"), `${fmt(ind.coil_loss_W / 1e3, 4)} kW`)}
      {row(t("cad.cfd.induction.efficiency"), `${fmt(100 * ind.coupling_efficiency, 4)} %`)}
      {row(t("cad.cfd.induction.coilResistance"), `${fmt(ind.coil_resistance_ohm, 4)} Ω`)}
      {row(t("cad.cfd.induction.wallField"), `${fmt(ind.wall_field_max_T, 4)} T`)}
      {row(t("cad.cfd.induction.sigmaRange"), `${fmt(ind.sigma_min_S_m, 4)} – ${fmt(ind.sigma_max_S_m, 4)} S/m`)}
      {row(t("cad.cfd.induction.skinRange"), `${fmt(ind.skin_ratio_min, 3)} – ${fmt(ind.skin_ratio_max, 3)}`)}
      {row(t("cad.cfd.induction.coreField"), fmt(ind.core_field_min, 4))}
      {row(t("cad.cfd.induction.heatingMax"), `${fmt(ind.heating_max_W_m3, 4)} W/m³`)}
      {ind.T_max_K !== undefined ? row(t("cad.cfd.induction.tMax"), `${fmt(ind.T_max_K, 5)} K`) : null}
      {row(t("cad.cfd.induction.deposition"), fmt(ind.deposition_mismatch, 2))}
    </dl>
    <span style={hint}>{t("cad.cfd.induction.skinHint")}</span>
    <span style={hint}>{t("cad.cfd.induction.fieldsHint")}</span>
  </Block>;
}
