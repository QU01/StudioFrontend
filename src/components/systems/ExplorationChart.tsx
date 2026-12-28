"use client";

// Gráfico de una exploración (MD-4), en SVG con los tokens de la casa.
//
// - Un objetivo: cada evaluación y la línea del mejor valor que cumple. Un punto sin dato no tiene valor: sale
//   como una marca en el eje, nunca como un punto malo.
// - Dos objetivos: los puntos con dato y el frente de los que cumplen. Los que no tienen dato se cuentan debajo.
// - Forma y color van juntos: lleno si cumple, hueco si incumple.

import type { ReactNode } from "react";
import { useLocale, useT } from "@/lib/i18n";
import { bestSoFar, formatSig, front, pointKind, sameX } from "@/lib/systemsExploration";
import type { ExplorationEvaluation, ExplorationObjective, ExplorationPoint } from "@/lib/systemsTypes";
import { TONES } from "./ui";

const W = 640, H = 240, LEFT = 72, RIGHT = 16, TOP = 24, BOTTOM = 40;
const BAD = TONES.error.text;
const TEXT = { fill: "var(--ink-muted)", fontSize: 12, fontFamily: "var(--quasar-font-mono)" };

/** Marcas redondas que cubren `[lo, hi]`. */
function ticks(lo: number, hi: number): number[] {
  const span = hi - lo || Math.abs(hi) || 1;
  const raw = span / 4, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? 10 * mag;
  const from = Math.floor(lo / step), to = Math.max(Math.ceil(hi / step), from + 1);
  return Array.from({ length: to - from + 1 }, (_, i) => Number(((from + i) * step).toPrecision(12)));
}

const scale = (t: number[], a: number, b: number) => (v: number) => a + ((v - t[0]) / (t[t.length - 1] - t[0])) * (b - a);

function Mark({ x, y, kind, strong, title }: { x: number; y: number; kind: "cumple" | "incumple"; strong?: boolean; title: string }) {
  return (
    <g data-chart-point={kind}>
      <title>{title}</title>
      <circle cx={x} cy={y} r={12} fill="transparent" />
      {kind === "cumple" ? (
        <circle cx={x} cy={y} r={strong ? 6 : 4} fill={strong ? "var(--electric)" : "var(--ink-muted)"} stroke="var(--surface-1)" strokeWidth={2} />
      ) : (
        <circle cx={x} cy={y} r={4} fill="var(--surface-1)" stroke={BAD} strokeWidth={2} />
      )}
    </g>
  );
}

function Key({ children, label }: { children: ReactNode; label: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <svg width={16} height={12} aria-hidden>{children}</svg>
      {label}
    </span>
  );
}

export function ExplorationChart({
  rows,
  objectives,
  sealedFront,
}: {
  rows: ExplorationEvaluation[];
  objectives: ExplorationObjective[];
  /** Frente del bundle; sin él se calcula con lo evaluado hasta ahora. */
  sealedFront: ExplorationPoint[] | null;
}) {
  const t = useT();
  const { locale } = useLocale();
  const withData = rows.filter((r) => pointKind(r) !== "sin_dato");
  const noData = rows.filter((r) => pointKind(r) === "sin_dato");
  const num = (v: number) => formatSig(v, locale, 4);
  const note = { margin: 0, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" };

  if (objectives.length > 2) return <p style={note}>{t("exploration.chart.three")}</p>;
  if (withData.length === 0) return null;

  const [a, b] = objectives;
  const single = b === undefined;
  const series = single ? bestSoFar(rows, a) : [];
  const values = (o: ExplorationObjective) => withData.map((r) => r.objetivos[o.qoi]);
  const extent = (v: number[]) => ticks(v.reduce((m, c) => Math.min(m, c)), v.reduce((m, c) => Math.max(m, c)));

  const yT = extent(values(single ? a : b));
  const lastN = rows.reduce((m, r) => Math.max(m, r.n), 1);
  const xT = single ? ticks(0, lastN).filter(Number.isInteger) : extent(values(a));
  const sx = scale(xT, LEFT, W - RIGHT), sy = scale(yT, H - BOTTOM, TOP);
  const xOf = (r: ExplorationEvaluation) => sx(single ? r.n : r.objetivos[a.qoi]);
  const yOf = (r: ExplorationEvaluation) => sy(r.objetivos[(single ? a : b).qoi]);

  const frontRows = single ? [] : sealedFront ? withData.filter((r) => sealedFront.some((p) => sameX(p.x, r.x))) : front(rows, objectives);
  const onFront = new Set(frontRows.map((r) => r.n));
  const reached = series.filter((p): p is { n: number; best: number } => p.best !== null);
  const line = single
    ? reached.map((p, i) => `${i === 0 ? "M" : "H"}${sx(p.n)}${i === 0 ? `,${sy(p.best)}` : `V${sy(p.best)}`}`).join("")
    : [...frontRows].sort((p, q) => xOf(p) - xOf(q)).map((r, i) => `${i === 0 ? "M" : "L"}${xOf(r)},${yOf(r)}`).join("");

  const heading = single ? t("exploration.chart.trend", { qoi: a.qoi }) : t("exploration.chart.front", { a: b.qoi, b: a.qoi });
  const aria = !single
    ? t("exploration.chart.frontAria", { n: frontRows.length, a: a.qoi, b: b.qoi })
    : reached.length
      ? t("exploration.chart.trendAria", { qoi: a.qoi, a: num(reached[0].best), b: num(reached[reached.length - 1].best), n: rows.length })
      : t("exploration.chart.trendNone");
  const titleOf = (r: ExplorationEvaluation) =>
    [`${r.n} · ${t(`exploration.kind.${pointKind(r)}`)}`, ...objectives.map((o) => `${o.qoi} = ${num(r.objetivos[o.qoi])}`)].join("\n");

  return (
    <figure style={{ margin: 0, display: "flex", flexDirection: "column", gap: 6, maxWidth: 760 }} data-exploration-chart={single ? "trend" : "front"}>
      <figcaption style={{ fontSize: 14, fontWeight: 600, color: "var(--ink-primary)" }}>{heading}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={aria} style={{ width: "100%", height: "auto" }}>
        {yT.map((v) => (
          <g key={v}>
            <line x1={LEFT} x2={W - RIGHT} y1={sy(v)} y2={sy(v)} stroke="var(--surface-3)" />
            <text x={LEFT - 8} y={sy(v) + 4} textAnchor="end" {...TEXT}>{num(v)}</text>
          </g>
        ))}
        {xT.map((v) => (
          <text key={v} x={sx(v)} y={H - BOTTOM + 16} textAnchor="middle" {...TEXT}>{num(v)}</text>
        ))}
        <text x={(LEFT + W - RIGHT) / 2} y={H - 6} textAnchor="middle" {...TEXT}>{single ? t("exploration.chart.evaluation") : a.qoi}</text>
        <text x={LEFT} y={12} {...TEXT}>{(single ? a : b).qoi}</text>
        {line ? <path d={line} fill="none" stroke="var(--electric)" strokeWidth={2} strokeLinejoin="round" /> : null}
        {single
          ? noData.map((r) => (
              <g key={r.n} data-chart-point="sin_dato">
                <title>{`${r.n} · ${t("exploration.kind.sin_dato")}`}</title>
                <line x1={sx(r.n)} x2={sx(r.n)} y1={H - BOTTOM - 8} y2={H - BOTTOM} stroke="var(--ink-dim)" strokeWidth={2} />
              </g>
            ))
          : null}
        {withData.map((r) => (
          <Mark key={r.n} x={xOf(r)} y={yOf(r)} kind={r.factible ? "cumple" : "incumple"} strong={onFront.has(r.n)} title={titleOf(r)} />
        ))}
      </svg>
      <div style={{ ...note, display: "flex", flexWrap: "wrap", gap: 16 }}>
        <Key label={t(single ? "exploration.chart.bestLine" : "exploration.chart.onFront")}>
          <line x1={0} x2={16} y1={6} y2={6} stroke="var(--electric)" strokeWidth={2} />
        </Key>
        <Key label={t("exploration.kind.cumple")}><circle cx={8} cy={6} r={4} fill="var(--ink-muted)" /></Key>
        <Key label={t("exploration.kind.incumple")}><circle cx={8} cy={6} r={4} fill="none" stroke={BAD} strokeWidth={2} /></Key>
        {single && noData.length ? (
          <Key label={t("exploration.kind.sin_dato")}><line x1={8} x2={8} y1={2} y2={10} stroke="var(--ink-dim)" strokeWidth={2} /></Key>
        ) : null}
        {!single && noData.length ? <span>{t("exploration.chart.noDataCount", { n: noData.length })}</span> : null}
      </div>
    </figure>
  );
}
