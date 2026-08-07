"use client";

// TestBenchPanel (TB-5). Lo que la sección nunca tuvo: una forma de EJECUTAR el
// modelo desde la UI.
//
// SEGURIDAD: aquí no se ejecuta nada. El panel construye una matriz θ y la manda al
// endpoint del backend, cuya única vía de cómputo es `evaluate_batch` →
// `run_sandboxed` (subproceso, allow-list de módulos, tope de 120 s).
//
// Tres modos que producen la MISMA llamada: punto único, barrido 1-D y muestra
// aleatoria dentro del envelope. Tipografía por tokens, nunca px inline.

import { useMemo, useState } from "react";
import { Play, Download, ShieldCheck, AlertTriangle } from "lucide-react";
import {
  evaluateDomainModel,
  type DomainModelSpec,
  type EvaluateResponse,
  type ValidationError,
  type DomainModelFailure,
} from "@/lib/domainModels";
import { useT } from "@/lib/i18n";
import { ValidationPanel } from "@/components/designers/ValidationPanel";

interface TestBenchPanelProps {
  name: string;
  /** La versión PUBLICADA, no la sugerencia de publicación del editor. */
  version: string;
  spec: DomainModelSpec;
}

type Mode = "single" | "sweep" | "sample";

const MAX_POINTS = 64;

const inputStyle: React.CSSProperties = {
  background: "var(--surface-3)",
  border: "1px solid var(--border)",
  color: "var(--ink-primary)",
  fontFamily: "var(--quasar-font-mono)",
};

const outlineButtonStyle: React.CSSProperties = {
  background: "transparent",
  color: "var(--ink-muted)",
  border: "1px solid var(--surface-3)",
};

function midpoint(min: number, max: number): number {
  return (min + max) / 2;
}

/** PRNG determinista (mulberry32): la misma semilla reproduce la misma muestra. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toNumber(value: string, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function TestBenchPanel({ name, version, spec }: TestBenchPanelProps) {
  const t = useT();
  // Memoizado: `?? []` crearía un array nuevo en cada render y volvería inestable
  // la dependencia del useMemo que construye la matriz θ.
  const thetaVars = useMemo(() => spec.theta_vars ?? [], [spec.theta_vars]);

  const [mode, setMode] = useState<Mode>("single");
  const [single, setSingle] = useState<Record<string, number>>(() =>
    Object.fromEntries(thetaVars.map((v) => [v.nombre, midpoint(v.min, v.max)])),
  );
  const [sweepVar, setSweepVar] = useState(thetaVars[0]?.nombre ?? "");
  const [sweepPoints, setSweepPoints] = useState(11);
  const [samplePoints, setSamplePoints] = useState(16);
  const [fidelity, setFidelity] = useState<string>("");
  const [seed, setSeed] = useState(0);

  const [running, setRunning] = useState(false);
  const [data, setData] = useState<EvaluateResponse | null>(null);
  const [validationErrors, setValidationErrors] = useState<ValidationError[]>([]);
  const [failure, setFailure] = useState<DomainModelFailure | null>(null);

  /** Construye la matriz θ del modo activo. Los caps viven aquí (anti-DoS). */
  const buildThetas = useMemo(() => {
    return (): number[][] => {
      if (thetaVars.length === 0) return [];
      const mids = thetaVars.map((v) => midpoint(v.min, v.max));

      if (mode === "single") {
        return [thetaVars.map((v) => single[v.nombre] ?? midpoint(v.min, v.max))];
      }

      if (mode === "sweep") {
        const idx = Math.max(
          0,
          thetaVars.findIndex((v) => v.nombre === sweepVar),
        );
        const target = thetaVars[idx];
        const n = Math.min(MAX_POINTS, Math.max(2, sweepPoints));
        const rows: number[][] = [];
        for (let i = 0; i < n; i++) {
          const row = [...mids];
          row[idx] = target.min + ((target.max - target.min) * i) / (n - 1);
          rows.push(row);
        }
        return rows;
      }

      const n = Math.min(MAX_POINTS, Math.max(1, samplePoints));
      const rand = mulberry32(seed);
      const rows: number[][] = [];
      for (let i = 0; i < n; i++) {
        rows.push(thetaVars.map((v) => v.min + (v.max - v.min) * rand()));
      }
      return rows;
    };
  }, [mode, thetaVars, single, sweepVar, sweepPoints, samplePoints, seed]);

  async function run() {
    setRunning(true);
    setValidationErrors([]);
    setFailure(null);
    try {
      const result = await evaluateDomainModel(name, version, {
        thetas: buildThetas(),
        fidelity: fidelity || undefined,
        seed,
      });
      if ("validationErrors" in result) {
        setValidationErrors(result.validationErrors);
        setData(null);
        return;
      }
      if ("failed" in result) {
        setFailure(result.failed);
        setData(null);
        return;
      }
      setData(result.data);
    } finally {
      setRunning(false);
    }
  }

  function downloadCsv() {
    if (!data) return;
    const thetas = buildThetas();
    const header = [
      ...data.theta_names,
      ...data.qoi_names,
      ...data.constraint_names.map((c) => `g:${c}`),
      "feasible",
      "source",
    ];
    const lines = [header.join(",")];
    data.records.forEach((rec, i) => {
      const row = [
        ...(thetas[i] ?? []).map((v) => String(v)),
        ...data.qoi_names.map((q) => String(rec[q] ?? "")),
        ...(rec.g ?? []).map((v) => String(v)),
        String(rec.feasible),
        JSON.stringify(rec.source ?? ""),
      ];
      lines.push(row.join(","));
    });
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name}@${version}-evaluation.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const thetas = buildThetas();
  const hasOutput = Boolean(data && (data.stdout || data.stderr));

  if (!version) {
    return (
      <p
        className="py-8 text-[length:var(--text-sm)]"
        style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
      >
        {t("domainModels.testBench.noPublishedVersion")}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4" data-tour="dm-testbench">
      {/* Controles */}
      <div
        className="flex flex-col gap-4 rounded-xl p-5"
        style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
      >
        <div className="flex flex-col gap-1">
          <h3
            className="text-[length:var(--text-lg)] font-semibold leading-tight"
            style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
          >
            {t("domainModels.testBench.title")}
          </h3>
          <p
            className="text-[length:var(--text-sm)]"
            style={{
              fontFamily: "var(--quasar-font-sans)",
              color: "var(--ink-muted)",
              lineHeight: 1.5,
            }}
          >
            {t("domainModels.testBench.help")}
          </p>
        </div>

        {/* Selector de modo */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["single", "domainModels.testBench.modeSingle"],
              ["sweep", "domainModels.testBench.modeSweep"],
              ["sample", "domainModels.testBench.modeSample"],
            ] as [Mode, string][]
          ).map(([id, labelKey]) => {
            const active = mode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setMode(id)}
                className="px-3 py-1.5 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
                style={{
                  background: active
                    ? "color-mix(in srgb, var(--electric) 18%, var(--surface-3))"
                    : "var(--surface-3)",
                  border: active
                    ? "1px solid color-mix(in srgb, var(--electric) 50%, transparent)"
                    : "1px solid var(--border)",
                  color: active ? "var(--electric)" : "var(--ink-muted)",
                }}
              >
                {t(labelKey)}
              </button>
            );
          })}
        </div>
        <p
          className="text-[length:var(--text-xs)]"
          style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-dim)" }}
        >
          {t(
            mode === "single"
              ? "domainModels.testBench.modeSingleHelp"
              : mode === "sweep"
                ? "domainModels.testBench.modeSweepHelp"
                : "domainModels.testBench.modeSampleHelp",
          )}
        </p>

        {/* Controles del modo */}
        {mode === "single" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {thetaVars.map((v) => (
              <label key={v.nombre} className="flex flex-col gap-1">
                <span
                  className="text-[length:var(--text-xs)]"
                  style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}
                >
                  {v.nombre} · [{v.min}, {v.max}]
                </span>
                <span className="flex items-center gap-1.5">
                  <input
                    type="number"
                    value={single[v.nombre] ?? midpoint(v.min, v.max)}
                    onChange={(e) =>
                      setSingle((s) => ({
                        ...s,
                        [v.nombre]: toNumber(e.target.value, midpoint(v.min, v.max)),
                      }))
                    }
                    className="flex-1 min-w-0 rounded px-2 py-1 text-[length:var(--text-sm)] focus:outline-none"
                    style={inputStyle}
                  />
                  <span
                    className="text-[length:var(--text-xs)] shrink-0"
                    style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}
                  >
                    {v.unidad}
                  </span>
                </span>
              </label>
            ))}
          </div>
        )}

        {mode === "sweep" && (
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span
                className="text-[length:var(--text-xs)] uppercase"
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  letterSpacing: "0.20em",
                  color: "var(--ink-dim)",
                }}
              >
                {t("domainModels.testBench.variableLabel")}
              </span>
              <select
                value={sweepVar}
                onChange={(e) => setSweepVar(e.target.value)}
                className="rounded px-2 py-1.5 text-[length:var(--text-sm)] focus:outline-none"
                style={inputStyle}
              >
                {thetaVars.map((v) => (
                  <option key={v.nombre} value={v.nombre}>
                    {v.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span
                className="text-[length:var(--text-xs)] uppercase"
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  letterSpacing: "0.20em",
                  color: "var(--ink-dim)",
                }}
              >
                {t("domainModels.testBench.pointsLabel")}
              </span>
              <input
                type="number"
                min={2}
                max={MAX_POINTS}
                value={sweepPoints}
                onChange={(e) => setSweepPoints(toNumber(e.target.value, 11))}
                className="w-24 rounded px-2 py-1.5 text-[length:var(--text-sm)] focus:outline-none"
                style={inputStyle}
              />
            </label>
          </div>
        )}

        {mode === "sample" && (
          <label className="flex flex-col gap-1">
            <span
              className="text-[length:var(--text-xs)] uppercase"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                letterSpacing: "0.20em",
                color: "var(--ink-dim)",
              }}
            >
              {t("domainModels.testBench.pointsLabel")}
            </span>
            <input
              type="number"
              min={1}
              max={MAX_POINTS}
              value={samplePoints}
              onChange={(e) => setSamplePoints(toNumber(e.target.value, 16))}
              className="w-24 rounded px-2 py-1.5 text-[length:var(--text-sm)] focus:outline-none"
              style={inputStyle}
            />
          </label>
        )}

        {/* Controles compartidos + acción */}
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span
              className="text-[length:var(--text-xs)] uppercase"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                letterSpacing: "0.20em",
                color: "var(--ink-dim)",
              }}
            >
              {t("domainModels.testBench.fidelityLabel")}
            </span>
            <select
              value={fidelity}
              onChange={(e) => setFidelity(e.target.value)}
              className="rounded px-2 py-1.5 text-[length:var(--text-sm)] focus:outline-none"
              style={inputStyle}
            >
              <option value="">—</option>
              {(spec.fidelity_ladder ?? []).map((lv) => (
                <option key={lv.nombre} value={lv.nombre}>
                  {lv.nombre} · {lv.costo}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span
              className="text-[length:var(--text-xs)] uppercase"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                letterSpacing: "0.20em",
                color: "var(--ink-dim)",
              }}
            >
              {t("domainModels.testBench.seedLabel")}
            </span>
            <input
              type="number"
              value={seed}
              onChange={(e) => setSeed(toNumber(e.target.value, 0))}
              className="w-24 rounded px-2 py-1.5 text-[length:var(--text-sm)] focus:outline-none"
              style={inputStyle}
            />
          </label>

          <button
            type="button"
            onClick={() => void run()}
            disabled={running || thetas.length === 0}
            className="ml-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-semibold transition-all disabled:opacity-60"
            style={{ background: "var(--electric)", color: "var(--surface-0)" }}
          >
            <Play size={14} />
            {running
              ? t("domainModels.testBench.running")
              : `${t("domainModels.testBench.run")} · ${thetas.length}`}
          </button>
        </div>
      </div>

      {/* Errores estructurados (422) por el ValidationPanel compartido */}
      {validationErrors.length > 0 ? (
        <ValidationPanel errors={validationErrors} />
      ) : null}

      {/* Fallo de transporte / registro */}
      {failure ? (
        <div
          className="flex flex-col gap-1 rounded-lg px-4 py-3"
          style={{ background: "var(--surface-3)", border: "1px solid rgba(239,68,68,0.35)" }}
        >
          <span
            className="text-[length:var(--text-sm)] font-semibold"
            style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--error)" }}
          >
            {t(`domainModels.errors.${failure.code}`)}
          </span>
          {failure.detail ? (
            <span
              className="text-[length:var(--text-xs)]"
              style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}
            >
              {t("domainModels.client.technicalDetail")}: {failure.detail}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Degradación: persistente mientras haya resultados en pantalla */}
      {data?.degradation ? (
        <div
          className="flex items-start gap-2 rounded-lg px-4 py-3"
          style={{
            background: "color-mix(in srgb, var(--warning) 12%, var(--surface-2))",
            border: "1px solid color-mix(in srgb, var(--warning) 35%, transparent)",
          }}
        >
          <AlertTriangle
            size={16}
            style={{ color: "var(--warning)", flexShrink: 0, marginTop: 2 }}
          />
          <div className="flex flex-col gap-1">
            <span
              className="text-[length:var(--text-sm)] font-semibold"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--warning)" }}
            >
              {t("domainModels.testBench.degradationTitle")}
            </span>
            <span
              className="text-[length:var(--text-sm)]"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
            >
              {t("domainModels.testBench.degradationBody", {
                requested: data.degradation.requested,
                reason: data.degradation.reason,
              })}
            </span>
          </div>
        </div>
      ) : null}

      {/* Resultados */}
      {data ? (
        <div
          className="rounded-xl overflow-hidden"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
        >
          <div className="overflow-x-auto">
            <table className="w-full" style={{ borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  {[
                    ...data.theta_names,
                    ...data.qoi_names,
                    t("domainModels.testBench.colFeasible"),
                    t("domainModels.testBench.colSource"),
                  ].map((h, i) => (
                    <th
                      key={`${h}-${i}`}
                      className="px-3 py-2 text-[length:var(--text-xs)] uppercase text-right"
                      style={{
                        fontFamily: "var(--quasar-font-mono)",
                        letterSpacing: "0.20em",
                        color: "var(--ink-dim)",
                        borderBottom: "1px solid var(--border)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.records.map((rec, i) => (
                  <tr key={i} style={{ borderTop: "1px solid rgba(255,255,255,0.04)" }}>
                    {(thetas[i] ?? []).map((v, j) => (
                      <td
                        key={`th-${j}`}
                        className="px-3 py-2 text-[length:var(--text-sm)] text-right"
                        style={{
                          fontFamily: "var(--quasar-font-mono)",
                          color: "var(--ink-muted)",
                        }}
                      >
                        {Number(v).toPrecision(5)}
                      </td>
                    ))}
                    {data.qoi_names.map((q) => (
                      <td
                        key={`qoi-${q}`}
                        className="px-3 py-2 text-[length:var(--text-sm)] text-right"
                        style={{
                          fontFamily: "var(--quasar-font-mono)",
                          color: "var(--cyan)",
                        }}
                      >
                        {typeof rec[q] === "number"
                          ? (rec[q] as number).toPrecision(5)
                          : String(rec[q] ?? "—")}
                      </td>
                    ))}
                    <td className="px-3 py-2 text-right">
                      <span
                        title={`${
                          rec.feasible
                            ? t("domainModels.testBench.feasibleYes")
                            : t("domainModels.testBench.feasibleNo")
                        } · ${t("domainModels.testBench.marginsLabel")}: ${(
                          rec.g ?? []
                        ).join(", ")}`}
                        className="inline-block rounded-full"
                        style={{
                          width: 8,
                          height: 8,
                          background: rec.feasible ? "var(--success)" : "var(--error)",
                        }}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <span
                        className="inline-block rounded px-1.5 py-0.5 text-[length:var(--text-xs)]"
                        style={{
                          fontFamily: "var(--quasar-font-mono)",
                          background: "var(--surface-3)",
                          color: /unavailable|diverged/.test(rec.source ?? "")
                            ? "var(--warning)"
                            : "var(--ink-muted)",
                        }}
                      >
                        {rec.source}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center gap-3 px-4 py-3"
            style={{ borderTop: "1px solid var(--border)" }}
          >
            <button
              type="button"
              onClick={downloadCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
              style={outlineButtonStyle}
            >
              <Download size={14} />
              {t("domainModels.testBench.downloadCsv")}
            </button>
            <span
              className="inline-flex items-center gap-1.5 text-[length:var(--text-xs)]"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-dim)" }}
            >
              <ShieldCheck size={13} style={{ color: "var(--success)" }} />
              {t("domainModels.testBench.sandboxNote")}
            </span>
          </div>

          {/* stdout/stderr: un `print` dentro del hook tiene que ser descubrible. */}
          {hasOutput ? (
            <details style={{ borderTop: "1px solid var(--border)" }}>
              <summary
                className="cursor-pointer px-4 py-2.5 text-[length:var(--text-xs)] uppercase"
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  letterSpacing: "0.20em",
                  color: "var(--ink-muted)",
                }}
              >
                {t("domainModels.testBench.outputTitle")}
              </summary>
              <pre
                className="px-4 pb-3 text-[length:var(--text-xs)] overflow-x-auto"
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  color: "var(--ink-muted)",
                  whiteSpace: "pre-wrap",
                }}
              >
                {data.stdout}
                {data.stderr}
              </pre>
            </details>
          ) : null}
        </div>
      ) : (
        !running &&
        validationErrors.length === 0 &&
        !failure && (
          <div className="flex flex-col gap-1 py-6">
            <span
              className="text-[length:var(--text-sm)] font-semibold"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
            >
              {t("domainModels.testBench.emptyTitle")}
            </span>
            <span
              className="text-[length:var(--text-sm)]"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
            >
              {t("domainModels.testBench.emptyBody")}
            </span>
          </div>
        )
      )}
    </div>
  );
}
