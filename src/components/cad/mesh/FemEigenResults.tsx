"use client";

// FemEigenResults — resultados de los análisis de autovalores que añade `fem-solve/1.1`:
//   · Diagrama de Campbell (SVG propio): frecuencia de cada modo frente a la velocidad de giro, rectas
//     de orden n·rpm/60 desde el origen, cruces (ámbar si caen dentro del margen), banda de la rpm de
//     operación y curvas de seguimiento dudoso (MAC < 0,7) a trazo discontinuo; más las tablas de
//     cruces y del punto de operación.
//   · Pandeo lineal: factores de carga con el primero destacado y el aviso si λ₁ < 1.
//   · Pretensión aplicada a un modal / Campbell y la línea del eigensolver (método, iteraciones, error).
// Las curvas siguen al MODO por MAC, no al orden por frecuencia: pueden cruzarse entre sí.

import type { CSSProperties } from "react";
import { sig, type FemCampbellCrossing, type FemCampbellResult, type FemReport, mm, mpa } from "@/lib/fem";
import { Badge, Notice, labelStyle, monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";

const cell: CSSProperties = { ...monoStyle, fontSize: "11.5px", padding: "3px 8px", textAlign: "right" };
const head: CSSProperties = { ...cell, color: "var(--ink-dim)", fontWeight: 500 };
const kpiStyle: CSSProperties = { background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.06)" };
const dimStyle: CSSProperties = { ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 };
const AMBER = "#F59E0B";

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "ok" | "warn" | "err" }) {
  const color = tone === "err" ? "#EF4444" : tone === "warn" ? AMBER : "var(--ink-primary)";
  return (
    <div className="flex min-w-[140px] flex-1 flex-col gap-1 rounded-lg px-3 py-2" style={kpiStyle}>
      <span style={{ ...labelStyle, fontSize: "10.5px", color: "var(--ink-dim)" }}>{label}</span>
      <span style={{ fontFamily: "var(--quasar-font-display)", fontSize: "18px", fontWeight: 600, color }}>{value}</span>
    </div>
  );
}

// ── Campbell ──────────────────────────────────────────────────────────────────

/** Colores de las curvas por modo (sin ámbar: ese es el de los cruces dentro del margen). */
const MODE_COLORS = ["#38BDF8", "#34D399", "#A78BFA", "#F472B6", "#2DD4BF", "#F87171", "#818CF8", "#A3E635", "#22D3EE", "#E879F9"];
export const modeColor = (index: number) => MODE_COLORS[index % MODE_COLORS.length];

/** Marcas «redondas» de un eje de 0 a `max` (a lo sumo ~`count`). */
export function niceTicks(max: number, count = 5): number[] {
  if (!(max > 0)) return [0];
  const raw = max / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = 0; v <= max * 1.0001; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}

const fmtTick = (v: number) => (Math.abs(v) >= 1000 ? `${sig(v / 1000, 3)}k` : sig(v, 3));

const W = 640;
const H = 360;
const PAD = { l: 58, r: 22, t: 16, b: 46 };

/** Diagrama de Campbell: frecuencia (Hz) frente a rpm. */
export function CampbellDiagram({ campbell }: { campbell: FemCampbellResult }) {
  const t = useT();
  const speeds = campbell.speeds_rpm;
  const xMax = Math.max(...speeds, 1);
  const op = campbell.operating_rpm ?? xMax;
  const margin = campbell.margin_pct_threshold ?? 0;
  const freqs = campbell.curves.flatMap((c) => c.frequency_hz.filter(Number.isFinite));
  const yMax = (freqs.length ? Math.max(...freqs) : 1) * 1.08 || 1;
  const px = (rpm: number) => PAD.l + (rpm / xMax) * (W - PAD.l - PAD.r);
  const py = (hz: number) => H - PAD.b - (hz / yMax) * (H - PAD.t - PAD.b);
  const xTicks = niceTicks(xMax, 6);
  const yTicks = niceTicks(yMax, 5);
  const bandLo = Math.max(0, op * (1 - margin / 100));
  const bandHi = Math.min(xMax, op * (1 + margin / 100));
  const clip = "campbell-plot-clip";
  const dim = "var(--ink-dim)";

  return (
    <div className="flex flex-col gap-2" data-testid="fem-campbell">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={t("cad.solve.campbellChartLabel")}
        style={{ ...kpiStyle, borderRadius: 8, height: "auto", maxHeight: 420 }}>
        <defs>
          <clipPath id={clip}><rect x={PAD.l} y={PAD.t} width={W - PAD.l - PAD.r} height={H - PAD.t - PAD.b} /></clipPath>
        </defs>
        {yTicks.map((v) => (
          <g key={`y${v}`}>
            <line x1={PAD.l} x2={W - PAD.r} y1={py(v)} y2={py(v)} stroke="rgba(255,255,255,0.07)" />
            <text x={PAD.l - 6} y={py(v) + 3.5} textAnchor="end" fontSize="10" style={{ fill: dim }}>{fmtTick(v)}</text>
          </g>
        ))}
        {xTicks.map((v) => (
          <g key={`x${v}`}>
            <line x1={px(v)} x2={px(v)} y1={H - PAD.b} y2={H - PAD.b + 4} stroke={dim} />
            <text x={px(v)} y={H - PAD.b + 16} textAnchor="middle" fontSize="10" style={{ fill: dim }}>{fmtTick(v)}</text>
          </g>
        ))}
        <line x1={PAD.l} x2={W - PAD.r} y1={H - PAD.b} y2={H - PAD.b} stroke={dim} />
        <line x1={PAD.l} x2={PAD.l} y1={PAD.t} y2={H - PAD.b} stroke={dim} />
        <text x={(PAD.l + W - PAD.r) / 2} y={H - 8} textAnchor="middle" fontSize="11" style={{ fill: dim }}>{t("cad.solve.campbellAxisRpm")}</text>
        <text transform={`translate(13 ${(PAD.t + H - PAD.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize="11" style={{ fill: dim }}>
          {t("cad.solve.campbellAxisHz")}
        </text>

        {margin > 0 && bandHi > bandLo ? (
          <rect data-testid="fem-campbell-band" x={px(bandLo)} y={PAD.t} width={px(bandHi) - px(bandLo)} height={H - PAD.t - PAD.b}
            fill="rgba(245,158,11,0.10)">
            <title>{t("cad.solve.campbellMarginBand", { m: sig(margin) })}</title>
          </rect>
        ) : null}

        <g clipPath={`url(#${clip})`}>
          {campbell.orders.map((n) => {
            const slope = n / 60;
            return <line key={`o${n}`} data-testid="fem-campbell-order" x1={px(0)} y1={py(0)} x2={px(xMax)} y2={py(slope * xMax)}
              stroke={dim} strokeOpacity="0.55" strokeWidth="1"><title>{t("cad.solve.campbellOrderLine", { n })}</title></line>;
          })}
          {campbell.curves.map((c, i) => {
            const pts = c.frequency_hz.map((f, k) => [px(speeds[k] ?? 0), py(f)] as const).filter(([, y]) => Number.isFinite(y));
            const color = modeColor(i);
            return (
              <g key={`c${c.mode}`} data-testid="fem-campbell-curve" data-confident={c.confident ? "yes" : "no"}>
                <polyline points={pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")} fill="none" stroke={color} strokeWidth="2"
                  strokeLinejoin="round" strokeDasharray={c.confident ? undefined : "6 4"}>
                  <title>{t("cad.solve.campbellModeLine", { n: c.mode })}</title>
                </polyline>
                {pts.map(([x, y], k) => <circle key={k} cx={x} cy={y} r="2.4" fill={color} />)}
              </g>
            );
          })}
          <line data-testid="fem-campbell-operating" x1={px(op)} x2={px(op)} y1={PAD.t} y2={H - PAD.b} stroke="var(--electric)" strokeWidth="1.5" strokeDasharray="3 3">
            <title>{t("cad.solve.campbellOperating", { rpm: sig(op) })}</title>
          </line>
        </g>

        {campbell.orders.map((n) => {
          // Etiqueta de la recta donde sale del área de dibujo (arriba o a la derecha).
          const xTop = (yMax * 60) / n;
          const [x, y] = xTop <= xMax ? [px(xTop), PAD.t + 10] : [W - PAD.r - 4, py((n / 60) * xMax) - 3];
          return <text key={`ol${n}`} x={x} y={y} textAnchor={xTop <= xMax ? "middle" : "end"} fontSize="10" style={{ fill: dim }}>{`${n}×`}</text>;
        })}

        {campbell.crossings.map((c, i) => (
          <circle key={`x${i}`} data-testid="fem-campbell-crossing" data-within={c.within_margin ? "yes" : "no"}
            cx={px(c.rpm)} cy={py(c.frequency_hz)} r={c.within_margin ? 5 : 4}
            fill={c.within_margin ? AMBER : "var(--surface-1)"} stroke={c.within_margin ? AMBER : "var(--ink-primary)"} strokeWidth="1.5">
            <title>{t("cad.solve.crossingTitle", { mode: c.mode, order: c.order, rpm: sig(c.rpm, 4), f: sig(c.frequency_hz, 4) })}</title>
          </circle>
        ))}
      </svg>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1" style={dimStyle} data-testid="fem-campbell-legend">
        {campbell.curves.map((c, i) => (
          <span key={c.mode} className="inline-flex items-center gap-1">
            <svg width="22" height="8" aria-hidden="true">
              <line x1="0" x2="22" y1="4" y2="4" stroke={modeColor(i)} strokeWidth="2" strokeDasharray={c.confident ? undefined : "5 3"} />
            </svg>
            {t("cad.solve.campbellModeLine", { n: c.mode })}
          </span>
        ))}
        <span className="inline-flex items-center gap-1">
          <svg width="22" height="8" aria-hidden="true"><line x1="0" x2="22" y1="4" y2="4" stroke={dim} strokeOpacity="0.7" /></svg>
          {t("cad.solve.campbellLegendOrders")}
        </span>
        <span className="inline-flex items-center gap-1">
          <svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="4.5" fill={AMBER} stroke={AMBER} /></svg>
          {t("cad.solve.campbellLegendWithin")}
        </span>
        <span className="inline-flex items-center gap-1">
          <svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="4" fill="none" stroke="var(--ink-primary)" strokeWidth="1.5" /></svg>
          {t("cad.solve.campbellLegendOutside")}
        </span>
        <span className="inline-flex items-center gap-1">
          <svg width="22" height="8" aria-hidden="true"><line x1="0" x2="22" y1="4" y2="4" stroke="var(--electric)" strokeWidth="1.5" strokeDasharray="3 3" /></svg>
          {t("cad.solve.campbellOperating", { rpm: sig(op) })}
        </span>
      </div>
    </div>
  );
}

/** Texto del origen de un cruce: afinado con el problema propio exacto o interpolado en rpm². */
function crossingMethod(c: FemCampbellCrossing, t: ReturnType<typeof useT>): string {
  return c.refined ? t("cad.solve.crossRefined") : t("cad.solve.crossInterpolated");
}

const signed = (v: number | undefined) => (v === undefined || !Number.isFinite(v) ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(1)} %`);

/** Diagrama, KPIs, tabla de cruces y del punto de operación de un informe `kind: "campbell"`. */
export function CampbellResults({ report }: { report: FemReport }) {
  const t = useT();
  const campbell = report.results.campbell;
  if (!campbell) return <Notice tone="warn">{t("cad.solve.campbellMissing")}</Notice>;
  const within = campbell.crossings.filter((c) => c.within_margin).length;
  const lowConfidence = campbell.low_confidence_tracking?.length ?? 0;
  const confident = campbell.curves.every((c) => c.confident) && lowConfidence === 0;
  const op = campbell.operating_rpm ?? Math.max(...campbell.speeds_rpm);
  const threshold = campbell.margin_pct_threshold;
  return (
    <>
      <div className="flex flex-wrap gap-2" data-testid="fem-campbell-kpis">
        <Kpi label={t("cad.solve.crossingsKpi")} value={String(campbell.crossings.length)} />
        <Kpi label={t("cad.solve.withinMarginKpi")} value={String(within)} tone={within > 0 ? "warn" : "ok"} />
        <Kpi label={t("cad.solve.trackingKpi")} value={t(confident ? "cad.solve.trackingOk" : "cad.solve.trackingDoubtful")} tone={confident ? "ok" : "warn"} />
      </div>
      {!confident ? (
        <Notice tone="warn">{t("cad.solve.trackingWarn", { n: lowConfidence })}</Notice>
      ) : null}

      <CampbellDiagram campbell={campbell} />

      <div className="flex flex-col gap-1.5" data-testid="fem-campbell-crossings">
        <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t("cad.solve.crossingsTitle")}</span>
        {campbell.crossings.length ? (
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th style={{ ...head, textAlign: "left" }}>{t("cad.solve.mode")}</th>
                <th style={head}>{t("cad.solve.crossOrder")}</th>
                <th style={head}>rpm</th>
                <th style={head}>{t("cad.solve.freq")}</th>
                <th style={head}>{t("cad.solve.crossSeparation")}</th>
                <th style={head}>{t("cad.solve.crossStatus")}</th>
              </tr>
            </thead>
            <tbody>
              {campbell.crossings.map((c, i) => (
                <tr key={`${c.mode}-${c.order}-${i}`} data-within={c.within_margin ? "yes" : "no"}>
                  <td style={{ ...cell, textAlign: "left", color: "var(--ink-primary)" }}>{c.mode}</td>
                  <td style={cell}>{`${c.order}×`}</td>
                  <td style={cell} title={crossingMethod(c, t)}>{sig(c.rpm, 4)}</td>
                  <td style={cell}>{`${sig(c.frequency_hz, 4)} Hz`}</td>
                  <td style={cell}>{signed(c.margin_pct)}</td>
                  <td style={cell}>
                    <Badge tone={c.within_margin ? "warn" : "dim"}>{t(c.within_margin ? "cad.solve.crossWithin" : "cad.solve.crossOutside")}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <span style={dimStyle}>{t("cad.solve.crossingsNone")}</span>}
        <span style={dimStyle}>
          {t("cad.solve.crossingsNote", { rpm: sig(op, 4), m: threshold === undefined ? "—" : sig(threshold) })}
        </span>
      </div>

      {campbell.operating_point?.length ? (
        <div className="flex flex-col gap-1.5" data-testid="fem-campbell-operating">
          <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t("cad.solve.operatingTitle", { rpm: sig(op, 4) })}</span>
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th style={{ ...head, textAlign: "left" }}>{t("cad.solve.mode")}</th>
                <th style={head}>{t("cad.solve.freq")}</th>
                <th style={head}>{t("cad.solve.opOrder")}</th>
                <th style={head}>{t("cad.solve.opOrderFreq")}</th>
                <th style={head}>{t("cad.solve.opSeparation")}</th>
              </tr>
            </thead>
            <tbody>
              {campbell.operating_point.map((p) => {
                const close = threshold !== undefined && Math.abs(p.separation_pct) < threshold;
                return (
                  <tr key={p.mode} data-close={close ? "yes" : "no"}>
                    <td style={{ ...cell, textAlign: "left", color: "var(--ink-primary)" }}>{p.mode}</td>
                    <td style={cell}>{`${sig(p.frequency_hz, 5)} Hz`}</td>
                    <td style={cell}>{`${p.closest_order}×`}</td>
                    <td style={cell}>{`${sig(p.order_frequency_hz, 5)} Hz`}</td>
                    <td style={{ ...cell, color: close ? AMBER : undefined }}>{signed(p.separation_pct)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      <span style={dimStyle}>{t("cad.solve.campbellShapesNote", { rpm: sig(campbell.shapes_speed_rpm ?? Math.max(...campbell.speeds_rpm), 4) })}</span>
      <span style={dimStyle}>{t("cad.solve.noCoriolisNote")}</span>
    </>
  );
}

// ── Pandeo ────────────────────────────────────────────────────────────────────

/** Factores de carga de un informe `kind: "buckling"`; el primero (crítico) destacado y el aviso si λ₁ < 1. */
export function BucklingResults({ report }: { report: FemReport }) {
  const t = useT();
  const b = report.results.buckling;
  if (!b || !b.load_factors.length) return <Notice tone="warn">{t("cad.solve.bucklingMissing")}</Notice>;
  const first = b.first_load_factor ?? b.load_factors[0];
  const before = b.buckles_before_reference_load ?? first < 1;
  const residuals = b.relative_residuals ?? report.results.modes?.map((m) => m.relative_residual ?? NaN) ?? [];
  return (
    <>
      <div className="flex flex-wrap gap-2" data-testid="fem-buckling-kpis">
        <Kpi label={t("cad.solve.bucklingFirst")} value={sig(first, 4)} tone={before ? "err" : "ok"} />
        <Kpi label={t("cad.solve.bucklingFound")} value={`${b.found ?? b.load_factors.length} / ${b.requested ?? b.load_factors.length}`} />
      </div>
      <div data-testid="fem-buckling-verdict" data-before={before ? "yes" : "no"}>
        <Notice tone={before ? "err" : "info"}>
          {t(before ? "cad.solve.bucklingBefore" : "cad.solve.bucklingSafe", { l: sig(first, 4) })}
        </Notice>
      </div>
      <table className="w-full border-collapse" data-testid="fem-buckling-factors">
        <thead>
          <tr>
            <th style={{ ...head, textAlign: "left" }}>{t("cad.solve.mode")}</th>
            <th style={head}>{t("cad.solve.bucklingFactor")}</th>
            <th style={head}>{t("cad.solve.bucklingResidual")}</th>
          </tr>
        </thead>
        <tbody>
          {b.load_factors.map((l, i) => (
            <tr key={i} data-first={i === 0 ? "yes" : "no"} style={i === 0 ? { background: "rgba(255,255,255,0.04)" } : undefined}>
              <td style={{ ...cell, textAlign: "left", color: "var(--ink-primary)" }}>
                {i + 1}{i === 0 ? <> <Badge tone={before ? "err" : "ok"}>{t("cad.solve.bucklingCritical")}</Badge></> : null}
              </td>
              <td style={{ ...cell, color: i === 0 && before ? "#EF4444" : "var(--ink-primary)", fontWeight: i === 0 ? 600 : 400 }}>{`λ = ${sig(l, 5)}`}</td>
              <td style={cell}>{Number.isFinite(residuals[i]) ? residuals[i].toExponential(1) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {b.negative_load_factors?.length ? (
        <Notice tone="warn">{t("cad.solve.bucklingNegative", { list: b.negative_load_factors.map((l) => sig(l, 4)).join(", ") })}</Notice>
      ) : null}
      <span style={dimStyle}>{t("cad.solve.bucklingNote")}</span>
    </>
  );
}

// ── Pretensión y eigensolver ──────────────────────────────────────────────────

const METHODS = new Set(["lanczos_shift_invert", "lobpcg_amg", "arpack_regular_inverse"]);

/** Pretensión aplicada a un modal / Campbell: giro, ablandamiento y el estático previo (Von Mises máx.). */
export function PrestressBlock({ report }: { report: FemReport }) {
  const t = useT();
  const p = report.results.prestress;
  if (!p) return null;
  const rpm = p.rotation?.rpm;
  const st = p.static;
  return (
    <div className="flex flex-col gap-1.5 rounded-lg p-3" data-testid="fem-prestress" style={kpiStyle}>
      <div className="flex flex-wrap items-center gap-2">
        <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t("cad.solve.prestressApplied")}</span>
        <Badge tone="dim">{t(p.source === "run" ? "cad.solve.prestressSourceRun" : "cad.solve.prestressSourceInline", { run: p.run_id ?? "—" })}</Badge>
        {rpm ? <Badge tone="dim">{`${sig(rpm, 4)} rpm`}</Badge> : null}
        {rpm ? <Badge tone={p.spin_softening_applied ? "ok" : "dim"}>{t(p.spin_softening_applied ? "cad.solve.spinSofteningOn" : "cad.solve.spinSofteningOff")}</Badge> : null}
      </div>
      {st && (st.max_von_mises_Pa !== undefined || st.max_displacement_m !== undefined) ? (
        <span style={dimStyle}>
          {t("cad.solve.prestressStatic", { vm: mpa(st.max_von_mises_Pa), u: mm(st.max_displacement_m) })}
        </span>
      ) : null}
      <span style={dimStyle}>{t("cad.solve.noCoriolisNote")}</span>
    </div>
  );
}

/** Línea del eigensolver: método, iteraciones, error estimado del autovalor y tiempos de las fases. */
export function EigenSolverLine({ report }: { report: FemReport }) {
  const t = useT();
  const s = report.solver;
  const tm = report.timings_s ?? {};
  const phases = ["pretension", "rigidez_geometrica", "autovalores"].filter((k) => typeof tm[k] === "number");
  // Un modal de antes de `fem-solve/1.1` no trae estos datos del eigensolver.
  if (s.max_eigenvalue_error_estimate === undefined && !phases.length) return null;
  return (
    <span style={dimStyle} data-testid="fem-eigen-solver">
      {t("cad.solve.eigenSolverLine", {
        method: METHODS.has(s.method) ? t(`cad.solve.eigenMethod_${s.method}`) : s.method,
        it: s.iterations ?? "—",
        err: s.max_eigenvalue_error_estimate === undefined ? "—" : s.max_eigenvalue_error_estimate.toExponential(1),
      })}
      {phases.length ? ` ${phases.map((k) => `${t(`cad.solve.eigenPhase_${k}`)} ${tm[k].toFixed(2)} s`).join(" · ")}` : ""}
    </span>
  );
}
