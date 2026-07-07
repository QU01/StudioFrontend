"use client";

// TrustSpinePanel (Fase 3, D-75/NFR-2/UX-3) — estado de la TRUST SPINE por corrida:
// resume de un vistazo por qué se puede (o no) confiar en el frente. Card sobre
// --surface-2 (patrón ParetoPanel). Expone, con la incertidumbre AL FRENTE:
//   (a) quality gate pass/fail + razones (NFR-3, no-anulable)
//   (b) cobertura 2σ vs banda objetivo — barra within_band verde/ámbar (NFR-2)
//   (c) verificación pass/fail AGREGADA del frente (cada candidato con veredicto)
//   (d) "No sé — [razón]" prominente si la corrida se retuvo (UX-3, Pitfall 4)
//
// Tokens de marca + fuente mono para los números. Solo texto React escapado
// (T-02-34, cero HTML crudo). Degradación honesta: campos ausentes → "—" / omite.

import type { DesignRunResult } from "@/lib/designers";

interface TrustSpinePanelProps {
  result: DesignRunResult;
}

const LABEL_STYLE: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "11px",
  textTransform: "uppercase",
  letterSpacing: "0.15em",
  color: "var(--ink-dim)",
};

// Verificación agregada del frente: cuántos candidatos pasan / fallan / sin dato.
function aggregateVerification(result: DesignRunResult): {
  passed: number;
  failed: number;
  unknown: number;
  total: number;
} {
  let passed = 0;
  let failed = 0;
  let unknown = 0;
  for (const c of result.pareto_front) {
    if (!c.verification) unknown += 1;
    else if (c.verification.passed) passed += 1;
    else failed += 1;
  }
  return { passed, failed, unknown, total: result.pareto_front.length };
}

export function TrustSpinePanel({ result }: TrustSpinePanelProps) {
  const gate = result.gate_verdict;
  const cov = result.coverage_report;
  const agg = aggregateVerification(result);
  const noSe = result.no_se_reason;

  return (
    <div
      className="rounded-lg p-5 flex flex-col gap-4"
      style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      <span style={LABEL_STYLE}>Trust spine — estado de confianza de la corrida</span>

      {/* (d) "No sé" prominente — PRIMERO si la corrida se retuvo (UX-3). */}
      {noSe ? (
        <div
          className="rounded-md px-4 py-3"
          style={{
            background: "rgba(245,158,11,0.12)",
            border: "1px solid rgba(245,158,11,0.35)",
          }}
        >
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "13px",
              color: "var(--warning)",
            }}
          >
            No sé — {noSe}
          </span>
        </div>
      ) : null}

      <div className="flex flex-col gap-4">
        {/* (a) Quality gate pass/fail + razones (NFR-3). */}
        <div className="flex flex-col gap-1.5">
          <span style={LABEL_STYLE}>Quality gate</span>
          {gate ? (
            <div className="flex items-center gap-2 flex-wrap">
              <StatusPill ok={gate.passed} okText="gate pasado" failText="gate rechazado" />
              {!gate.passed && gate.reasons && gate.reasons.length > 0 ? (
                <span
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "12px",
                    color: "var(--ink-muted)",
                  }}
                >
                  {gate.reasons.join(" · ")}
                </span>
              ) : null}
            </div>
          ) : (
            <Dash />
          )}
        </div>

        {/* (b) Cobertura 2σ vs banda objetivo — barra (NFR-2). */}
        <div className="flex flex-col gap-1.5">
          <span style={LABEL_STYLE}>Cobertura 2σ vs banda objetivo</span>
          {cov && typeof cov.coverage_2sigma === "number" ? (
            <CoverageBar
              coverage={cov.coverage_2sigma}
              band={cov.band}
              withinBand={cov.within_band}
            />
          ) : (
            <Dash />
          )}
        </div>

        {/* (c) Verificación agregada del frente. */}
        <div className="flex flex-col gap-1.5">
          <span style={LABEL_STYLE}>Verificación independiente del frente</span>
          {agg.total > 0 ? (
            <div
              className="flex items-center gap-3 flex-wrap"
              style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px" }}
            >
              <span style={{ color: "var(--success)" }}>{agg.passed} pasan</span>
              <span style={{ color: agg.failed > 0 ? "var(--error)" : "var(--ink-dim)" }}>
                {agg.failed} fallan
              </span>
              {agg.unknown > 0 ? (
                <span style={{ color: "var(--ink-dim)" }}>{agg.unknown} sin verificar</span>
              ) : null}
              <span style={{ color: "var(--ink-dim)" }}>/ {agg.total} candidatos</span>
            </div>
          ) : (
            <Dash />
          )}
        </div>
      </div>
    </div>
  );
}

// Pill de estado pass/fail (tokens de marca, lenguaje de DeterminismBadge).
function StatusPill({
  ok,
  okText,
  failText,
}: {
  ok: boolean;
  okText: string;
  failText: string;
}) {
  const color = ok ? "var(--success)" : "var(--error)";
  const rgb = ok ? "34,197,94" : "239,68,68";
  return (
    <span
      className="inline-flex items-center rounded-full whitespace-nowrap"
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color,
        background: `rgba(${rgb},0.12)`,
        border: `1px solid rgba(${rgb},0.35)`,
        padding: "3px 12px",
      }}
    >
      {ok ? okText : failText}
    </span>
  );
}

// Barra de cobertura 2σ con la banda objetivo sombreada; within_band verde/ámbar.
function CoverageBar({
  coverage,
  band,
  withinBand,
}: {
  coverage: number;
  band?: [number, number];
  withinBand?: boolean;
}) {
  const pct = Math.max(0, Math.min(1, coverage));
  const inBand = withinBand ?? (band ? coverage >= band[0] && coverage <= band[1] : undefined);
  const fill = inBand === false ? "var(--warning)" : "var(--success)";
  const bandLo = band ? Math.max(0, Math.min(1, band[0])) : null;
  const bandHi = band ? Math.max(0, Math.min(1, band[1])) : null;

  return (
    <div className="flex flex-col gap-1.5">
      <div
        style={{
          position: "relative",
          width: "100%",
          height: 12,
          background: "var(--surface-3)",
          borderRadius: "9999px",
          overflow: "hidden",
        }}
      >
        {/* Banda objetivo sombreada. */}
        {bandLo != null && bandHi != null ? (
          <div
            style={{
              position: "absolute",
              left: `${bandLo * 100}%`,
              width: `${(bandHi - bandLo) * 100}%`,
              top: 0,
              bottom: 0,
              background: "rgba(58,160,255,0.18)",
              borderLeft: "1px solid rgba(58,160,255,0.5)",
              borderRight: "1px solid rgba(58,160,255,0.5)",
            }}
          />
        ) : null}
        {/* Marcador de cobertura empírica. */}
        <div
          style={{
            position: "absolute",
            left: `calc(${pct * 100}% - 2px)`,
            top: 0,
            bottom: 0,
            width: 4,
            background: fill,
            borderRadius: "2px",
          }}
        />
      </div>
      <div
        className="flex items-center gap-3 flex-wrap"
        style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px" }}
      >
        <span style={{ color: fill }}>{(coverage * 100).toFixed(1)}% dentro de ±2σ</span>
        {band ? (
          <span style={{ color: "var(--ink-dim)" }}>
            banda objetivo {(band[0] * 100).toFixed(0)}–{(band[1] * 100).toFixed(0)}%
          </span>
        ) : null}
        {inBand != null ? (
          <span style={{ color: inBand ? "var(--success)" : "var(--warning)" }}>
            {inBand ? "dentro de banda" : "fuera de banda"}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function Dash() {
  return (
    <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-dim)" }}>
      — sin datos de esta corrida
    </span>
  );
}
