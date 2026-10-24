"use client";

// FluentResults — lectura de una corrida de Ansys Fluent terminada (panel inferior de MeshStudio).
//
//   · Coeficientes (Cd, Cl) y fuerzas (arrastre, sustentación, Fx/Fy/Fz) de los report definitions,
//     con los valores de referencia con que se calcularon (área medida o pedida).
//   · Convergencia: iteraciones hechas frente al criterio y la gráfica de residuales (escala log).
//   · y+ de pared (mín/medio/máx) — dice si la primera capa casa con el modelo.
//   · Avisos del worker LITERALES y descargas: caso y datos (.cas.h5/.dat.h5) para abrir en Fluent,
//     transcript, residuales, campos de pared y paquete completo.

import type { CSSProperties } from "react";
import { Download } from "lucide-react";
import { downloadSolve, type ResidualHistory, type SolveDownload, type SolveReport, type SolveRunStatus } from "@/lib/cfdSolve";
import { Badge, Notice, labelStyle, monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";

const card: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 4,
  padding: "8px 10px",
  borderRadius: 8,
  background: "var(--surface-1)",
  border: "1px solid rgba(255,255,255,0.06)",
  minWidth: 110,
};
const SERIES = ["#22D3EE", "#3AA0FF", "#A3E635", "#F59E0B", "#F97316", "#EF4444", "#94A3B8", "#14B8A6"];

function num(v: number | null | undefined, digits = 4): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  return a !== 0 && (a < 1e-3 || a >= 1e5) ? v.toExponential(3) : v.toPrecision(digits);
}

function Metric({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div style={card}>
      <span style={{ ...monoStyle, fontSize: "10.5px", color: "var(--ink-dim)" }}>{label}</span>
      <span style={{ fontFamily: "var(--quasar-font-display)", fontSize: "18px", fontWeight: 600, color: "var(--ink-primary)" }}>
        {value}
        {unit ? <span style={{ ...monoStyle, fontSize: "11px", marginLeft: 4 }}>{unit}</span> : null}
      </span>
    </div>
  );
}

/** Residuales escalados en escala logarítmica (una serie por ecuación) y el criterio en discontinua. */
export function ResidualChart({ history, criterion }: { history: ResidualHistory; criterion?: number }) {
  const W = 560;
  const H = 200;
  const pad = { l: 46, r: 10, t: 8, b: 22 };
  const its = history.iterations;
  const series = Object.entries(history.residuals).filter(([, v]) => v.length === its.length);
  if (!its.length || !series.length) return null;
  const all = series.flatMap(([, v]) => v).filter((v) => v > 0 && Number.isFinite(v));
  if (criterion) all.push(criterion);
  const lo = Math.floor(Math.log10(Math.min(...all)));
  const hi = Math.ceil(Math.log10(Math.max(...all)));
  const x0 = its[0];
  const x1 = its[its.length - 1];
  const sx = (i: number) => pad.l + ((i - x0) / Math.max(1, x1 - x0)) * (W - pad.l - pad.r);
  const sy = (v: number) => pad.t + ((hi - Math.log10(Math.max(v, 10 ** lo))) / Math.max(1, hi - lo)) * (H - pad.t - pad.b);
  const decades = Array.from({ length: hi - lo + 1 }, (_, k) => lo + k);
  return (
    <div className="flex flex-col gap-1.5">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxWidth: W, background: "var(--surface-0)", borderRadius: 8 }} role="img" aria-label="residuals">
        {decades.map((d) => (
          <g key={d}>
            <line x1={pad.l} x2={W - pad.r} y1={sy(10 ** d)} y2={sy(10 ** d)} stroke="rgba(255,255,255,0.07)" />
            <text x={pad.l - 6} y={sy(10 ** d) + 3} textAnchor="end" fontSize="9" fill="var(--ink-dim)" fontFamily="var(--quasar-font-mono)">{`1e${d}`}</text>
          </g>
        ))}
        <text x={pad.l} y={H - 6} fontSize="9" fill="var(--ink-dim)" fontFamily="var(--quasar-font-mono)">{x0}</text>
        <text x={W - pad.r} y={H - 6} textAnchor="end" fontSize="9" fill="var(--ink-dim)" fontFamily="var(--quasar-font-mono)">{x1}</text>
        {criterion ? (
          <line x1={pad.l} x2={W - pad.r} y1={sy(criterion)} y2={sy(criterion)} stroke="var(--ink-dim)" strokeDasharray="4 3" />
        ) : null}
        {series.map(([name, v], k) => (
          <polyline
            key={name}
            fill="none"
            stroke={SERIES[k % SERIES.length]}
            strokeWidth={1.4}
            points={v.map((y, i) => `${sx(its[i]).toFixed(1)},${sy(y).toFixed(1)}`).join(" ")}
          />
        ))}
      </svg>
      <div className="flex flex-wrap gap-3">
        {series.map(([name], k) => (
          <span key={name} style={{ ...monoStyle, fontSize: "11px" }}>
            <span style={{ color: SERIES[k % SERIES.length] }}>■</span> {name}
          </span>
        ))}
      </div>
    </div>
  );
}

const DOWNLOADS: SolveDownload[] = ["case", "data", "transcript", "residuals", "wall_fields", "bundle"];

export function FluentResults({
  run,
  report,
  residuals,
  criterion,
}: {
  run: SolveRunStatus;
  report: SolveReport | null;
  residuals: ResidualHistory | null;
  criterion?: number;
}) {
  const t = useT();
  const s = run.summary;
  if (!s) return null;
  const force = s.force ?? [];
  const others = Object.entries(report?.reports ?? {}).filter(
    ([k]) => !["cd", "cl", "drag-force", "lift-force", "fx", "fy", "fz"].includes(k),
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t("cad.fluent.results")}</span>
        <Badge tone={s.converged ? "ok" : "warn"}>
          {s.converged ? t("cad.fluent.converged", { n: s.iterations_run ?? "—" }) : t("cad.fluent.notConverged", { n: s.iterations_run ?? "—" })}
        </Badge>
        <Badge tone="dim">{`Fluent ${s.fluent_version ?? run.fluent_version} · ${t(`cad.fluent.model_${run.model}`)}`}</Badge>
        {run.duration_s ? <Badge tone="dim">{`${Math.round(run.duration_s)} s`}</Badge> : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Metric label="Cd" value={num(s.cd)} />
        <Metric label="Cl" value={num(s.cl)} />
        <Metric label={t("cad.fluent.drag")} value={num(s.drag_force)} unit="N" />
        <Metric label={t("cad.fluent.lift")} value={num(s.lift_force)} unit="N" />
        <Metric label="Fx · Fy · Fz" value={force.map((f) => num(f, 3)).join(" · ")} unit="N" />
        {s.y_plus ? <Metric label={t("cad.fluent.yplus")} value={`${num(s.y_plus.min, 2)} · ${num(s.y_plus.mean, 2)} · ${num(s.y_plus.max, 2)}`} /> : null}
      </div>
      {s.reference ? (
        <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
          {t("cad.fluent.reference", {
            a: num(s.reference.area), src: s.reference.area_source, l: num(s.reference.length),
            u: num(s.reference.velocity), rho: num(s.reference.density),
          })}
        </span>
      ) : null}
      {others.length ? (
        <div className="flex flex-wrap gap-2">
          {others.map(([k, r]) => <Metric key={k} label={k} value={num(r.value)} unit={r.unit || undefined} />)}
        </div>
      ) : null}
      {residuals ? <ResidualChart history={residuals} criterion={criterion} /> : null}
      {s.warnings?.length ? (
        <Notice tone="warn">{s.warnings.join("\n")}</Notice>
      ) : null}
      <div className="flex flex-wrap gap-1.5">
        {DOWNLOADS.filter((f) => (f !== "case" && f !== "data") || s.files.length).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => void downloadSolve(run.run_id, f)}
            className="inline-flex h-7 items-center gap-1.5 rounded-md px-2"
            style={{ ...monoStyle, fontSize: "11px", background: "transparent", border: "1px solid var(--surface-3)" }}
          >
            <Download size={12} aria-hidden="true" />
            {t(`cad.fluent.download_${f}`)}
          </button>
        ))}
      </div>
    </div>
  );
}
