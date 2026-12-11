"use client";

import type { NativeReport } from "@/lib/cfdNative";
import { useT } from "@/lib/i18n";
import { Block, Note, fmt, hint, mono } from "./cfdUi";

/** Fase 23: reloj del transitorio, calidad del bucle interno y estadística de cada señal monitorizada. */
export function CfdTransientResults({ report }: { report: NativeReport }) {
  const t = useT();
  const tr = report.transient;
  if (!tr) return null;
  const policy = t(`cad.cfd.transient.policy_${tr.dt_policy.policy}`);
  const base = { scheme: tr.scheme, steps: String(tr.steps), t: fmt(tr.t, 5), dt: fmt(tr.dt, 4), policy,
    orders: fmt(tr.inner.orders, 3), n: String(tr.inner.unconverged_steps) };
  const signals = Object.entries(tr.statistics).filter(([, s]) => s.defined);
  return <Block title={t("cad.cfd.transient.title")}>
    <div className="flex flex-col gap-3" data-testid="cfd-transient-results">
      {tr.status !== "completed" ? <Note tone="warn" testId="cfd-transient-status">
        {t("cad.cfd.transient.stopped", { t: fmt(tr.t, 5), status: tr.status })}
      </Note> : <Note tone={tr.inner.unconverged_steps ? "warn" : "info"} testId="cfd-transient-status">
        {t(tr.inner.unconverged_steps ? "cad.cfd.transient.unconverged" : "cad.cfd.transient.completed", base)}
      </Note>}
      <span style={hint}>{t("cad.cfd.transient.inner", { mean: fmt(tr.inner.mean_iterations, 3),
        cfl0: fmt(tr.inner.cfl_start, 2), cfl1: fmt(tr.inner.cfl_max, 2) })}</span>
      {tr.revolutions !== null ? <span style={mono(12)}>{t("cad.cfd.transient.revolutions", {
        rev: fmt(tr.revolutions, 4), deg: fmt(tr.dt_policy.degrees_per_step ?? (tr.period ? 360 * tr.dt / tr.period : null), 3) })}</span> : null}
      {tr.moving_mesh ? <span style={mono(12)} data-testid="cfd-transient-moving">
        {tr.moving_mesh.kind === "sliding"
          ? t("cad.cfd.transient.sliding", { angle: fmt(tr.moving_mesh.angle_deg?.[0], 4), drift: fmt(tr.volume_drift, 2) })
          : t("cad.cfd.transient.deforming", { zones: (tr.moving_mesh.walls ?? []).flatMap(w => w.zones).join(", "),
            drift: fmt(tr.volume_drift, 2) })}
      </span> : null}
      {signals.length ? <div className="flex flex-col gap-1" data-testid="cfd-transient-signals">
        <span style={hint}>{t("cad.cfd.transient.signals")}</span>
        <table className="w-full" style={{ ...mono(11), borderCollapse: "collapse" }}>
          <thead><tr style={hint}>
            <th align="left">{t("cad.cfd.transient.signal")}</th><th align="right">{t("cad.cfd.transient.mean")}</th>
            <th align="right">{t("cad.cfd.transient.rms")}</th><th align="right">{t("cad.cfd.transient.amplitude")}</th>
            <th align="right">{t("cad.cfd.transient.frequency")}</th>
          </tr></thead>
          <tbody>{signals.map(([name, s]) => <tr key={name}>
            <td>{name}</td><td align="right">{fmt(s.mean, 5)}</td><td align="right">{fmt(s.rms, 3)}</td>
            <td align="right">{fmt(s.amplitude, 3)}</td>
            <td align="right">{s.spectrum ? fmt(s.spectrum.dominant_frequency, 4) : t("cad.cfd.transient.noSpectrum")}</td>
          </tr>)}</tbody>
        </table>
      </div> : null}
    </div>
  </Block>;
}
