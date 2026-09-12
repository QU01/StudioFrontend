"use client";

// CandidateStage (08-13, UI-SPEC §S2.5, PHYF-4, PHYF-13) — etapa 3 · Candidato
// preliminar, genérica para los diez modelos y dirigida por el snapshot:
//   - fila OBLIGATORIA `fidelidad pedida {X} · alcanzada {Y}` (success si
//     coinciden, warning si no) — PHYF-13;
//   - TRES desenlaces POR CANDIDATO en el frente de Pareto (alcanzada /
//     divergió — se reporta {F-1} / no se intentó), nunca un booleano global
//     (RQ-G-3); el desenlace sale de la traza `phy-trace/1.0` cuando la hay y,
//     si no, de los marcadores de `source` con el mismo criterio del backend;
//   - release BLOQUEADA del autor cuando el manifest la declara, con los
//     criterios literales;
//   - QoIs y θ por nombre en mono; comparación de familias si el modelo corrió
//     varias;
//   - `Evaluar θ` SOLO si `evaluate_theta ∈ capabilities` (botón secundario
//     `--surface-3`, nunca electric: hay un solo CTA electric por pantalla).
// Las columnas de la tabla salen de las propias filas del snapshot (los QoIs
// difieren por modelo y no se hardcodean aquí, V1).

import { useMemo, useState, type ReactNode } from "react";
import type {
  PhyDesignVar,
  PhyEvalResponse,
  PhyRunSnapshot,
  PhySchema,
} from "@/lib/phyModels";
import type { PhyFidelityOutcome, PhyTrace } from "@/lib/phyTrace";
import { Badge, Notice, PanelHeader, inputStyle, labelStyle, monoStyle } from "../ui";
import {
  BUTTON_CLASS,
  EvalResultPanel,
  HAIRLINE,
  fmtDuration,
  fmtNum,
  secondaryButtonStyle,
} from "./common";

type ParetoRow = Record<string, number | string | boolean | null | undefined>;

/** Claves de fila que no son QoIs. */
const NON_QOI_KEYS = new Set(["feasible", "source", "fidelity_outcome", "fidelity_used", "theta"]);

/** Desenlace `reached | diverged | not_attempted` de una fila del frente. */
function outcomeOf(
  row: ParetoRow,
  index: number,
  frontLength: number,
  trace: PhyTrace | null,
  requested: string,
  ladder: string[],
): PhyFidelityOutcome {
  // 1) Declarado en la propia fila (contrato futuro): manda.
  const declared = row.fidelity_outcome;
  if (declared === "reached" || declared === "diverged" || declared === "not_attempted") {
    return declared;
  }
  // 2) La traza clasifica cada punto del frente con los marcadores del modelo
  //    (mismo frente ⇒ misma longitud; si no coincide, no se cruza por índice).
  const fromTrace = trace?.pareto?.[index]?.fidelity_outcome;
  if (fromTrace && trace && trace.pareto.length === frontLength) return fromTrace;
  // 3) Sin traza: el mismo criterio de tres vías sobre `source`. El suelo de la
  //    escalera siempre se alcanza; un marcador de fallo ⇒ divergió; el marcador
  //    de la fidelidad pedida ⇒ alcanzada; nada ⇒ no se intentó.
  if (!ladder.length || requested === ladder[0]) return "reached";
  const source = String(row.source ?? "");
  if (/diverg|unavailable|fail/i.test(source)) return "diverged";
  if (source.includes(requested)) return "reached";
  return "not_attempted";
}

function outcomeBadge(outcome: PhyFidelityOutcome, requested: string, ladder: string[]): ReactNode {
  const idx = ladder.indexOf(requested);
  const lower = idx > 0 ? ladder[idx - 1] : ladder[0] ?? requested;
  switch (outcome) {
    case "reached":
      return <Badge tone="ok">{requested} alcanzada</Badge>;
    case "diverged":
      return (
        <Badge tone="warn">
          {requested} divergió — se reporta {lower}
        </Badge>
      );
    default:
      return <Badge tone="dim">{requested} no se intentó</Badge>;
  }
}

export interface CandidateStageProps {
  modelId: string;
  modelName: string;
  run: PhyRunSnapshot;
  schema: PhySchema;
  /** Traza `phy-trace/1.0` (si el modelo la produce): da el desenlace por candidato. */
  trace: PhyTrace | null;
  /** Evaluación directa de θ — sólo se cablea si `evaluate_theta ∈ capabilities`. */
  onEvaluate?: (family: string | null, theta: Record<string, number>, fidelity: string) => void;
  evaluating?: boolean;
  evalResult?: PhyEvalResponse | null;
  evalError?: string | null;
  /** Slots de la etapa `result` (los pinta el contenedor con su contexto). */
  children?: ReactNode;
}

export function CandidateStage({
  modelName,
  run,
  schema,
  trace,
  onEvaluate,
  evaluating,
  evalResult,
  evalError,
  children,
}: CandidateStageProps) {
  const result = run.result;
  const ladder = useMemo(
    () => (schema.fidelity?.options ?? []).map((o) => o.value),
    [schema],
  );
  const requested = result?.fidelity_requested ?? run.fidelity ?? ladder[0] ?? "—";
  const reached = result?.fidelity_reached ?? null;
  const fidelityOk = reached != null && reached === requested;
  const canEvaluate = Boolean(schema.capabilities?.includes("evaluate_theta")) && Boolean(onEvaluate);
  const releaseBlocked = schema.release_blocked ?? null;
  const criteria = Array.isArray(releaseBlocked?.criteria) ? releaseBlocked.criteria : [];
  const family = result?.family ?? run.family ?? null;

  if (!result) return null;

  const record = result.record ?? {};
  const theta = result.theta ?? {};
  const front = (result.pareto_front ?? []) as ParetoRow[];
  const comparison = result.comparison ?? [];

  return (
    <>
      <PanelHeader title="3 · Candidato preliminar">
        {typeof result.feasible === "boolean" ? (
          <Badge tone={result.feasible ? "ok" : "err"}>
            {result.feasible ? "factible" : "infactible"}
          </Badge>
        ) : null}
        {result.honesty ? <Badge tone="warn">{result.honesty}</Badge> : null}
        {family ? <Badge tone="dim">{family}</Badge> : null}
        {releaseBlocked ? (
          <Badge tone="warn">
            release {releaseBlocked.version ?? "—"} BLOQUEADA
          </Badge>
        ) : null}
      </PanelHeader>

      {/* Fila OBLIGATORIA: fidelidad pedida frente a alcanzada (PHYF-13). */}
      <span
        style={{
          ...monoStyle,
          fontSize: "13px",
          color: fidelityOk ? "var(--success)" : "var(--warning)",
        }}
      >
        fidelidad pedida {requested} · alcanzada {reached ?? "—"}
        {typeof result.wall_clock_s === "number"
          ? ` · coste real ${fmtDuration(result.wall_clock_s)}`
          : ""}
      </span>

      {/* Franja de honestidad RQ-G-3 — el agregado de tres vías, completo. */}
      {result.degradation?.note ? <Notice tone="warn">{result.degradation.note}</Notice> : null}

      {/* Release bloqueada por el autor del modelo (PHYF-13): criterios literales. */}
      {releaseBlocked ? (
        <Notice tone="warn">
          El autor de {modelName} declara su release bloqueada por {criteria.length}{" "}
          {criteria.length === 1 ? "criterio" : "criterios"}. Los resultados son candidatos
          preliminares, no un diseño validado.
          {criteria.length ? (
            <ul className="mt-2 list-disc pl-5">
              {criteria.map((c, i) => (
                <li key={`${i}-${c}`}>{c}</li>
              ))}
            </ul>
          ) : null}
          {releaseBlocked.note ? `\n${releaseBlocked.note}` : ""}
        </Notice>
      ) : null}

      {children}

      {/* QoIs del candidato: tabla mono 13 (label + valor). */}
      <QoiTable record={record} trace={trace} />

      {Object.keys(theta).length ? (
        <div className="flex flex-col gap-1">
          <span style={labelStyle}>vector de diseño θ{family ? ` (${family})` : ""}</span>
          <div className="grid grid-cols-2 gap-x-6 gap-y-0.5 sm:grid-cols-3">
            {Object.entries(theta).map(([k, v]) => (
              <span key={k} style={{ ...monoStyle, fontSize: "12px" }}>
                <span style={{ color: "var(--ink-dim)" }}>{k}</span> {fmtNum(v)}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {comparison.length > 1 ? (
        <div className="flex flex-col gap-2">
          <span style={labelStyle}>familias comparadas</span>
          <div className="flex flex-wrap gap-2">
            {comparison.map((c) => (
              <span
                key={c.family}
                className="rounded-lg px-3 py-1.5"
                style={{
                  ...monoStyle,
                  fontSize: "12px",
                  color: c.winner ? "var(--ink-primary)" : "var(--ink-muted)",
                  background: "var(--surface-0)",
                  border: `1px solid ${c.winner ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
                }}
              >
                {c.family}
                {c.winner ? " · ganadora" : ""} · fitness {fmtNum(c.fitness)} ·{" "}
                {c.feasible ? "factible" : "infactible"}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      <ParetoTable
        front={front}
        total={result.pareto?.total ?? front.length}
        feasible={result.pareto?.feasible ?? front.filter((r) => r.feasible).length}
        trace={trace}
        requested={requested}
        ladder={ladder}
      />

      {canEvaluate ? (
        <EvaluateThetaBlock
          schema={schema}
          family={family}
          initialTheta={theta}
          defaultFidelity={ladder[0] ?? requested}
          onEvaluate={onEvaluate!}
          evaluating={Boolean(evaluating)}
          evalResult={evalResult ?? null}
          evalError={evalError ?? null}
        />
      ) : null}
    </>
  );
}

// ── QoIs ──────────────────────────────────────────────────────────────────────

function QoiTable({
  record,
  trace,
}: {
  record: Record<string, number | string | boolean>;
  trace: PhyTrace | null;
}) {
  const labels = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of trace?.axes ?? []) m.set(a.key, a.label);
    for (const a of trace?.round_metrics ?? []) if (!m.has(a.key)) m.set(a.key, a.label);
    return m;
  }, [trace]);
  const rows = Object.entries(record).filter(
    ([k, v]) =>
      !NON_QOI_KEYS.has(k) &&
      (typeof v === "number" || typeof v === "string" || typeof v === "boolean"),
  );
  if (!rows.length) return null;
  return (
    <div className="flex flex-col gap-2">
      <span style={labelStyle}>cantidades de interés</span>
      <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3 lg:grid-cols-4">
        {rows.map(([k, v]) => (
          <div key={k} className="flex flex-col">
            <span style={labelStyle} title={k}>
              {labels.get(k) ?? k}
            </span>
            <span
              className="select-text"
              style={{ ...monoStyle, fontSize: "13px", color: "var(--ink-primary)" }}
            >
              {fmtNum(v)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Frente de Pareto con desenlace POR CANDIDATO ──────────────────────────────

function ParetoTable({
  front,
  total,
  feasible,
  trace,
  requested,
  ladder,
}: {
  front: ParetoRow[];
  total: number;
  feasible: number;
  trace: PhyTrace | null;
  requested: string;
  ladder: string[];
}) {
  // Columnas: las claves de QoI de las propias filas, en orden de aparición.
  const cols = useMemo(() => {
    const seen: string[] = [];
    for (const row of front) {
      for (const k of Object.keys(row)) {
        if (!NON_QOI_KEYS.has(k) && !seen.includes(k)) seen.push(k);
      }
    }
    return seen;
  }, [front]);
  const shown = front.slice(0, 12);

  return (
    <div className="flex flex-col gap-2">
      <span style={labelStyle}>
        frente de Pareto — {total} puntos ({feasible} factibles)
      </span>
      {shown.length === 0 ? (
        <span style={monoStyle}>La corrida no produjo frente.</span>
      ) : (
        <div className="overflow-x-auto">
          <table
            style={{
              borderCollapse: "collapse",
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              minWidth: "520px",
            }}
          >
            <thead>
              <tr>
                {["#", ...cols, "desenlace", "source"].map((c) => (
                  <th
                    key={c}
                    style={{
                      textAlign: "left",
                      padding: "6px 12px 6px 0",
                      color: "var(--ink-dim)",
                      fontWeight: 500,
                      borderBottom: HAIRLINE,
                      whiteSpace: "nowrap",
                    }}
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((p, i) => (
                <tr key={i}>
                  <td style={{ padding: "5px 12px 5px 0", color: "var(--ink-dim)" }}>
                    {p.feasible ? "✓" : "·"}
                  </td>
                  {cols.map((c) => (
                    <td
                      key={c}
                      style={{
                        padding: "5px 12px 5px 0",
                        color: p.feasible ? "var(--ink-primary)" : "var(--ink-muted)",
                      }}
                    >
                      {fmtNum(p[c])}
                    </td>
                  ))}
                  <td style={{ padding: "5px 12px 5px 0", whiteSpace: "nowrap" }}>
                    {outcomeBadge(
                      outcomeOf(p, i, front.length, trace, requested, ladder),
                      requested,
                      ladder,
                    )}
                  </td>
                  <td style={{ padding: "5px 0", color: "var(--ink-dim)" }}>
                    {String(p.source ?? "—")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {front.length > shown.length ? (
        <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
          mostrando {shown.length} de {front.length} — el frente completo está en el
          checkpoint descargable
        </span>
      ) : null}
    </div>
  );
}

// ── Evaluar θ (capacidad `evaluate_theta`) ────────────────────────────────────

function EvaluateThetaBlock({
  schema,
  family,
  initialTheta,
  defaultFidelity,
  onEvaluate,
  evaluating,
  evalResult,
  evalError,
}: {
  schema: PhySchema;
  family: string | null;
  initialTheta: Record<string, number>;
  defaultFidelity: string;
  onEvaluate: NonNullable<CandidateStageProps["onEvaluate"]>;
  evaluating: boolean;
  evalResult: PhyEvalResponse | null;
  evalError: string | null;
}) {
  const designVars = useMemo<PhyDesignVar[]>(() => {
    const dv = schema.design_vars;
    if (!dv) return [];
    if (family && Array.isArray(dv[family])) return dv[family];
    const first = Object.values(dv).find((rows) => Array.isArray(rows));
    return first ?? [];
  }, [schema, family]);
  const names = designVars.length ? designVars.map((v) => v.name) : Object.keys(initialTheta);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(names.map((n) => [n, initialTheta[n] != null ? String(initialTheta[n]) : ""])),
  );
  const fidelities = (schema.fidelity?.options ?? []).filter((o) => o.available);
  const [fidelity, setFidelity] = useState(defaultFidelity);

  const parsed: Record<string, number> = {};
  let invalid = 0;
  for (const n of names) {
    const v = Number(values[n] ?? "");
    if ((values[n] ?? "") === "" || !Number.isFinite(v)) invalid += 1;
    else parsed[n] = v;
  }

  if (!names.length) return null;

  return (
    <div
      className="flex flex-col gap-3 rounded-lg p-4"
      style={{ background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      <span style={labelStyle}>evaluar un θ concreto{family ? ` · ${family}` : ""}</span>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {names.map((n) => {
          const dv = designVars.find((v) => v.name === n);
          return (
            <label key={n} className="flex min-w-0 flex-col gap-1">
              <span style={{ ...labelStyle, textTransform: "none", letterSpacing: 0 }}>{n}</span>
              <input
                type="number"
                step="any"
                inputMode="decimal"
                value={values[n] ?? ""}
                onChange={(e) => setValues((prev) => ({ ...prev, [n]: e.target.value }))}
                style={inputStyle}
              />
              {dv ? (
                <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
                  {fmtNum(dv.lo)} … {fmtNum(dv.hi)}
                </span>
              ) : null}
            </label>
          );
        })}
      </div>
      <div className="flex items-center gap-3 flex-wrap">
        {fidelities.length > 1 ? (
          <label className="flex items-center gap-2">
            <span style={labelStyle}>fidelidad</span>
            <select
              value={fidelity}
              onChange={(e) => setFidelity(e.target.value)}
              style={{ ...inputStyle, width: "auto", padding: "6px 8px" }}
            >
              {fidelities.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button
          type="button"
          disabled={evaluating || invalid > 0}
          onClick={() => onEvaluate(family, parsed, fidelity)}
          title={
            invalid > 0
              ? `${invalid} ${invalid === 1 ? "variable sin valor" : "variables sin valor"}`
              : "Evalúa este θ sin optimizar; el resultado declara su fidelidad real"
          }
          className={BUTTON_CLASS}
          style={{
            ...secondaryButtonStyle,
            cursor: evaluating ? "wait" : invalid > 0 ? "not-allowed" : "pointer",
            opacity: invalid > 0 ? 0.55 : 1,
          }}
        >
          {evaluating ? "evaluando…" : "Evaluar θ"}
        </button>
      </div>
      {evalError ? <Notice tone="err">{evalError}</Notice> : null}
      {evalResult ? <EvalResultPanel result={evalResult} /> : null}
    </div>
  );
}

export default CandidateStage;
