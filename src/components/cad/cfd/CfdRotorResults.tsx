"use client";

import type { LiveMonitor, NativeReport, RotorLoads } from "@/lib/cfdNative";
import { useT } from "@/lib/i18n";
import { Block, Note, fmt, hint, mono } from "./cfdUi";

const LOADS = [
  { key: "thrust", symbol: "T", unit: "N", color: "#3AA0FF" },
  { key: "torque", symbol: "Q", unit: "N·m", color: "#5CC8E8" },
  { key: "power", symbol: "P", unit: "W", color: "#F59E0B" },
] as const;

/** One scale per quantity: torque and power must never share a dimensionless ordinate. */
function Trend({ points, label, color }: { points: [number, number][]; label: string; color: string }) {
  const valid = points.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  if (valid.length < 2) return null;
  const xs = valid.map(([x]) => x), ys = valid.map(([, y]) => y);
  const x0 = Math.min(...xs), dx = Math.max(...xs) - x0 || 1;
  const lo = Math.min(...ys), hi = Math.max(...ys), dy = hi - lo || Math.abs(hi) || 1;
  return <svg viewBox="0 0 300 64" role="img" aria-label={label} className="w-full" style={{ maxHeight: 80 }}>
    <title>{label}</title>
    <polyline fill="none" stroke={color} strokeWidth={1.5} points={valid.map(([x, y]) => `${4 + 292 * (x - x0) / dx},${58 - 50 * (y - lo) / dy}`).join(" ")} />
  </svg>;
}

export function CfdRotorMonitor({ live, history }: { live?: LiveMonitor | null; history: LiveMonitor[] }) {
  const t = useT();
  const last = live ?? history.at(-1);
  const rotors = Object.entries(last?.rotors ?? {});
  if (!rotors.length) return null;
  return <Block title={t("cad.cfd.rotation.run.title")}>
    <div data-testid="cfd-rotor-monitor" className="flex flex-col gap-3">
      {rotors.map(([id, loads]) => <section key={id} className="flex flex-col gap-2">
        <span style={mono(12)}>{id}</span>
        <span style={hint}>{t("cad.cfd.rotation.run.trends")}</span>
        {LOADS.map(({ key, symbol, unit, color }) => <div key={key}>
          <span style={mono(12, color)}>{symbol} {fmt(loads[key], 5)} {unit}</span>
          <Trend label={`${id} · ${t(`cad.cfd.rotation.results.${key}`)} [${unit}]`} color={color}
            points={history.slice(-200).flatMap(h => h.rotors?.[id] ? [[h.iteration, h.rotors[id][key]] as [number, number]] : [])} />
        </div>)}
      </section>)}
    </div>
  </Block>;
}

/** Separate ordinates with units; signed loads and radius are preserved. */
export function RotorRadialChart({ radial }: { radial: NonNullable<RotorLoads["radial"]> }) {
  const t = useT();
  const series = [
    { key: "dT_dr", label: "radialThrust", color: "#3AA0FF" },
    { key: "dQ_dr", label: "radialTorque", color: "#F59E0B" },
  ] as const;
  const panels = series.map(s => ({ ...s, points: radial.r.flatMap((r, i) => Number.isFinite(r) && Number.isFinite(radial[s.key][i]) ? [[r, radial[s.key][i]] as [number, number]] : []) }));
  const radii = panels.flatMap(s => s.points.map(([r]) => r));
  if (!radii.length) return null;
  const r0 = Math.min(...radii), r1 = Math.max(...radii);
  return <figure style={{ margin: 0 }} data-testid="cfd-rotor-radial">
    <figcaption style={hint}>{t("cad.cfd.rotation.results.radial")}</figcaption>
    <svg viewBox="0 0 360 260" role="img" aria-label={t("cad.cfd.rotation.results.radial")} className="w-full" style={{ maxWidth: 480 }}>
      {panels.map((s, i) => {
        if (!s.points.length) return null;
        const lo = Math.min(0, ...s.points.map(([, y]) => y)), hi = Math.max(0, ...s.points.map(([, y]) => y));
        const top = 25 + i * 115;
        const x = (r: number) => 65 + 280 * (r - r0) / (r1 - r0 || 1);
        const y = (v: number) => top + 70 - 65 * (v - lo) / (hi - lo || 1);
        return <g key={s.key}>
          <text x={65} y={top - 8} fill={s.color} fontSize={11}>{t(`cad.cfd.rotation.results.${s.label}`)}</text>
          <line x1={65} x2={345} y1={y(0)} y2={y(0)} stroke="var(--ink-dim)" strokeDasharray="3 3" />
          {[lo, hi].map((v, k) => <text key={k} x={60} y={y(v) + 4} textAnchor="end" fill="var(--ink-dim)" fontSize={10}>{fmt(v, 3)}</text>)}
          <polyline fill="none" stroke={s.color} strokeWidth={1.6} points={s.points.map(([r, v]) => `${x(r)},${y(v)}`).join(" ")} />
          {s.points.length === 1 ? <circle cx={x(s.points[0][0])} cy={y(s.points[0][1])} r={3} fill={s.color} /> : null}
          <text x={65} y={top + 87} fill="var(--ink-dim)" fontSize={10}>{fmt(r0, 3)}</text>
          <text x={345} y={top + 87} textAnchor="end" fill="var(--ink-dim)" fontSize={10}>{fmt(r1, 3)}</text>
        </g>;
      })}
      <text x={205} y={255} textAnchor="middle" fill="var(--ink-muted)" fontSize={11}>{t("cad.cfd.rotation.results.radius")}</text>
    </svg>
  </figure>;
}

export function CfdRotorResults({ report }: { report: NativeReport }) {
  const t = useT();
  const rotors = Object.entries(report.rotors ?? {});
  if (!rotors.length) return null;
  const motion = report.system?.motion;
  const itf = motion?.interface;
  return <Block title={t("cad.cfd.rotation.results.title")}>
    <div data-testid="cfd-rotor-results" className="flex flex-col gap-3">
      {rotors.map(([id, loads]) => <section key={id} className="flex flex-col gap-2">
        <span style={mono(13)}>{id} · {loads.zones?.join(", ")}</span>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
          {LOADS.map(({ key, unit }) => <div key={key} className="contents">
            <dt style={hint}>{t(`cad.cfd.rotation.results.${key}`)}</dt><dd style={mono(12)}>{fmt(loads[key], 5)} {unit}</dd>
          </div>)}
        </dl>
        <span style={hint}>{t("cad.cfd.rotation.results.conventions")}</span>
        <span style={hint}>Fx, Fy, Fz [N]: {loads.force.map(v => fmt(v, 4)).join(", ")} · Mx, My, Mz [N·m]: {loads.moment.map(v => fmt(v, 4)).join(", ")}</span>
        <span style={hint}>{t("cad.cfd.rotation.thrust")}: ({loads.thrust_direction.join(", ")}) · Ω {fmt(loads.omega, 5)} rad/s</span>
        {loads.diameter ? <span style={hint}>{t("cad.cfd.rotation.results.diameter", { d: fmt(loads.diameter.value, 5), source: t(`cad.cfd.rotation.results.${loads.diameter.source === "user" ? "diameterUser" : "diameterAuto"}`) })}</span> : null}
        {loads.coefficients ? <>
          <span style={hint}>{t("cad.cfd.rotation.results.coefficients")} · n = {fmt(loads.coefficients.n, 5)} rev/s</span>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
            {(["CT", "CQ", "CP", "J", "eta"] as const).map(key => <div key={key} className="contents">
              <dt style={hint}>{key === "eta" ? "η" : key === "J" ? "J" : `C_${key[1]}`}</dt><dd style={mono(12)}>{fmt(loads.coefficients![key], 5)}</dd>
            </div>)}
          </dl>
          {loads.coefficients.eta === null ? <span style={hint}>{t("cad.cfd.rotation.results.etaUndefined", { reason: t(`cad.cfd.rotation.results.${loads.coefficients.note?.startsWith("static") ? "etaStatic" : loads.coefficients.note?.startsWith("power") ? "etaPower" : "etaRotation"}`) })}</span> : null}
        </> : null}
        {loads.radial ? <RotorRadialChart radial={loads.radial} /> : null}
        {loads.frozen_rotor && motion ? <Note tone="info">{t("cad.cfd.rotation.frozen")}</Note> : null}
      </section>)}
      {itf ? <Note tone={itf.axisymmetric ? "info" : "warn"} testId="cfd-rotor-interface">
        {t(`cad.cfd.rotation.results.${itf.axisymmetric ? "interfaceOk" : "interfaceBad"}`, { rel: fmt(itf.normal_speed_rel, 4) })}
      </Note> : motion ? <span style={hint}>{t("cad.cfd.rotation.results.noInterface")}</span> : null}
    </div>
  </Block>;
}
