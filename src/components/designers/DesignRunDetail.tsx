"use client";

// DesignRunDetail (02-UI-SPEC Screen 7, D-51/D-59/D-60, RQ-2.3-2) — layout
// top-down EXACTO del detalle de una corrida de diseño, dentro del historial de
// Fase 1. Orden:
//   1. Banner de degradación (si existe) — PRIMERO.
//   2. Pareto scatter 2D (ParetoPanel) con ejes seleccionables.
//   3. Tabla de candidatos (CandidateTable) — sync con el scatter.
//   3b. Árbol del optimizador phycore (08-34) — sólo corridas `phycore_*`:
//       `result.phycore_trace` (phy-trace/1.0) con el `OptimizerTree` compartido.
//   4. Sensibilidad (Jacobiano) — solo estrategia gradient.
//   4b. Geometría (GeometrySection, 05-06) — visor STL post-veredicto.
//   4c. CAD paramétrico (CadFromRunSection, 09-12) — candidato ligado → generador
//       CadQuery → bindings → CAD bajo el bundle con badge heredado (D-154/D-157a).
//   4d. Geometría exploratoria (ExploratoryGeometryPanel, 09-13) — artefactos SUELTOS
//       de nodos del árbol (3b → `Abrir en CAD` → ExploreCadDialog), borde discontinuo,
//       sin badge de fidelidad ni bundle (D-157b). Sólo si existe alguno.
//   5. Footer: presupuesto consumido, "Descargar dataset (CSV)", badge
//      "Candidato preliminar", DeterminismBadge, procedencia ML (D-50/T-02-35).
//
// `layout="split"` (resultados de una campaña, patrón Prime Radiant): las secciones 1–4d
// van en la columna principal y el footer (5) pasa a una columna lateral junto a `aside`
// (las cards de la campaña). El orden y el contenido de cada sección no cambian.
//
// HONESTIDAD (RQ-G-3): σ cruda; las palabras vetadas del contrato (02-UI-SPEC
// Copywriting) NO aparecen en ninguna superficie. Solo texto escapado (T-02-34).
// Colores solo vía variables CSS.

import { useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, Download } from "lucide-react";
import type { DesignRunResult, DesignRunConfig } from "@/lib/designers";
import { readPhyTrace } from "@/lib/phyTrace";
import { OptimizerTree } from "@/components/phy/OptimizerTree";
import { DegradationBanner } from "./DegradationBanner";
import { TrustSpinePanel } from "./TrustSpinePanel";
import { ParetoPanel } from "./ParetoPanel";
import { CandidateTable } from "./CandidateTable";
import { JacobianMatrix } from "./JacobianMatrix";
import { DeterminismBadge } from "./DeterminismBadge";
import { ReplayButton } from "./ReplayButton";
import { GeometrySection } from "../geometry/GeometrySection";
import { CadFromRunSection } from "../geometry/CadFromRunSection";
import { ExploreCadDialog } from "../geometry/ExploreCadDialog";
import { ExploratoryGeometryPanel } from "../geometry/ExploratoryGeometryPanel";

interface DesignRunDetailProps {
  result: DesignRunResult;
  config?: DesignRunConfig;
  onBack: () => void;
  /** "stacked" (historial de Diseñadores, por defecto) o "split" (resultados de campaña). */
  layout?: "stacked" | "split";
  /** Columna lateral extra en `split`, encima del footer. */
  aside?: ReactNode;
}

// Deriva θ/QoI names del resultado (adjuntos client-side o inferidos del frente).
function deriveNames(result: DesignRunResult, config?: DesignRunConfig): {
  qoiNames: string[];
  thetaNames: string[];
} {
  if (result.qoi_names && result.theta_names) {
    return { qoiNames: result.qoi_names, thetaNames: result.theta_names };
  }
  const first = result.pareto_front[0];
  const reserved = new Set(["theta", "g", "sigma", "source", "fidelity", "feasible"]);
  const qoiNames = first
    ? Object.keys(first).filter((k) => !reserved.has(k) && typeof first[k] === "number")
    : (config?.objectives.map((o) => o.qoi) ?? []);
  const thetaLen = first?.theta?.length ?? 0;
  const thetaNames = Array.from({ length: thetaLen }, (_, i) => `θ${i + 1}`);
  return { qoiNames, thetaNames };
}

function toCSV(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return "";
  const cols = Array.from(
    rows.reduce((set, r) => {
      Object.keys(r).forEach((k) => set.add(k));
      return set;
    }, new Set<string>()),
  );
  const escape = (v: unknown): string => {
    if (v == null) return "";
    const s = Array.isArray(v) ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = cols.join(",");
  const body = rows.map((r) => cols.map((c) => escape(r[c])).join(",")).join("\n");
  return `${header}\n${body}`;
}

export function DesignRunDetail({ result, config, onBack, layout = "stacked", aside }: DesignRunDetailProps) {
  const { qoiNames, thetaNames } = useMemo(
    () => deriveNames(result, config),
    [result, config],
  );

  const [selectedIndex, setSelectedIndex] = useState<number | null>(
    result.pareto_front.length > 0 ? 0 : null,
  );
  const [xAxis, setXAxis] = useState<string>(qoiNames[0] ?? "");
  const [yAxis, setYAxis] = useState<string>(qoiNames[1] ?? qoiNames[0] ?? "");

  // Divulgación progresiva (UX-5): novato (default) ve spec + recomendación + geometría;
  // experto abre además sensibilidad (pérdidas), historia de búsqueda y θ crudo. Las secciones
  // expertas NO se montan hasta abrir el toggle.
  const [showAdvanced, setShowAdvanced] = useState(false);

  const isGradient = result.strategy === "gradient" || result.strategy === "chained";
  // 08-34 (SC-3/PHYF-9): rama por ESTRATEGIA (phycore_nsga2, phycore_psl…), nunca por
  // id de modelo. La traza sólo se pinta si cumple el contrato phy-trace/1.0
  // (`readPhyTrace` → null en caso contrario: T-08-123, nunca un árbol vacío).
  const isPhycore = typeof result.strategy === "string" && result.strategy.startsWith("phycore");
  const phyTrace = useMemo(() => readPhyTrace(result.phycore_trace), [result.phycore_trace]);
  const hasDatasetRows = Boolean(result.dataset_rows?.length);
  const budget = result.budget_consumed;
  const timeMin = budget?.wall_clock_s != null ? (budget.wall_clock_s / 60).toFixed(1) : "—";

  const handleDownloadCSV = () => {
    const csv = toCSV(result.dataset_rows ?? []);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `design-run-${(result.fingerprint || "dataset").slice(0, 12)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const mlEffective = result.ml_effective ?? {};

  // Geometría (05-06): habilitación 2ª capa (D-98) — el candidato recomendado tiene
  // verificación aprobada. El enforcement DURO es server-side (409); esto sólo evita el gasto
  // obvio. La sección se monta sólo si hay run_id (clave del bundle de procedencia) y candidatos.
  const recommendedIdx = result.recommended ?? null;
  const recommendedCandidate =
    recommendedIdx != null ? result.pareto_front[recommendedIdx] : null;
  const hasApprovedVerdict = recommendedCandidate?.verification?.passed === true;

  // Geometría exploratoria (09-13, D-157b/CAD-13): el nodo elegido en el árbol (3b) y el
  // contador que hace re-listar al panel 4d tras un 202 de `POST …/cad/explore`.
  const [exploreTarget, setExploreTarget] = useState<{
    family: string;
    theta: number[];
    index: number;
  } | null>(null);
  const [exploreRefresh, setExploreRefresh] = useState(0);
  const exploreCandidate =
    exploreTarget && phyTrace ? (phyTrace.candidates[exploreTarget.index] ?? null) : null;
  // `round` por candidato no es parte de PhyTraceCandidate (phy_trace.build_trace puede no
  // emitirlo): se lee defensivamente y el diálogo pinta «ronda —» si falta.
  const exploreRound = (() => {
    const r = (exploreCandidate as { round?: unknown } | null)?.round;
    return typeof r === "number" && Number.isFinite(r) ? r : null;
  })();
  const exploreFeasible =
    exploreCandidate == null || exploreCandidate.violation == null
      ? null
      : exploreCandidate.violation <= 1e-9;

  const split = layout === "split";
  const cardRadius = split ? "rounded-[14px]" : "rounded-lg";

  const sections = (
    <>
      {/* 1. Banner de degradación — PRIMERO (D-59). */}
      {result.degradation ? <DegradationBanner degradation={result.degradation} /> : null}

      {/* 1b. Trust spine — resumen de confianza de la corrida (D-75/NFR-2/UX-3),
          arriba del scatter para que la incertidumbre entre primero. */}
      <TrustSpinePanel result={result} />

      {/* 2. Pareto scatter 2D. */}
      {qoiNames.length > 0 && result.pareto_front.length > 0 && (
        <ParetoPanel
          candidates={result.pareto_front}
          qoiNames={qoiNames}
          xAxis={xAxis || qoiNames[0]}
          yAxis={yAxis || qoiNames[qoiNames.length > 1 ? 1 : 0]}
          selectedIndex={selectedIndex}
          onAxisChange={(axis, qoi) => (axis === "x" ? setXAxis(qoi) : setYAxis(qoi))}
          onSelect={setSelectedIndex}
        />
      )}

      {/* 3. Tabla de candidatos — sync con el scatter. Frente COMPLETO (UX-2). */}
      <CandidateTable
        candidates={result.pareto_front}
        qoiNames={qoiNames}
        selectedIndex={selectedIndex}
        onSelect={setSelectedIndex}
        recommendedIndex={result.recommended ?? null}
      />

      {/* 3b. Árbol del optimizador phycore (08-34, SC-3/PHYF-9, D-134): el MISMO
          OptimizerTree de la superficie Phy (contrato phy-trace/1.0), sin cambios. Va
          FUERA del toggle experto (UX-5) a propósito: en la superficie Phy el árbol es
          una etapa de primer nivel (S2.6) y aquí es el entregable de SC-3. Sin
          `onEvaluateTheta`: una campaña no expone evaluar θ desde el árbol. */}
      {phyTrace || isPhycore ? (
        <div
          className={cardRadius + " p-5 flex flex-col gap-3"}
          style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
        >
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "11px",
              textTransform: "uppercase",
              letterSpacing: "0.15em",
              color: "var(--ink-dim)",
            }}
          >
            Árbol del optimizador · phycore
          </span>
          {phyTrace ? (
            <>
              <p
                style={{
                  fontSize: "13px",
                  lineHeight: 1.5,
                  color: "var(--ink-muted)",
                  fontFamily: "var(--quasar-font-sans)",
                }}
              >
                Traza phy-trace/1.0 de la campaña: candidatos evaluados, frente y desenlace de
                fidelidad por candidato — el mismo árbol que la superficie Phy.{" "}
                El reporte Phy no aplica a una campaña: no hay reporter del CLI; este detalle es
                el reporte de la corrida.
              </p>
              {/* `onOpenInCad` (09-13, D-157b): cualquier nodo con θ se abre en CAD o se genera
                  suelto — sólo con run_id (los artefactos exploratorios viven bajo el run). */}
              <OptimizerTree
                trace={phyTrace}
                onOpenInCad={
                  result.run_id
                    ? (family, theta, index) => setExploreTarget({ family, theta, index })
                    : undefined
                }
              />
            </>
          ) : (
            <p
              style={{
                fontSize: "13px",
                lineHeight: 1.5,
                color: "var(--warning)",
                fontFamily: "var(--quasar-font-sans)",
              }}
            >
              Esta corrida phycore no trae traza phy-trace/1.0 (bundle anterior a la persistencia
              de la traza): reabre una corrida nueva para ver el árbol.
            </p>
          )}
        </div>
      ) : null}

      {/* Divulgación progresiva (UX-5): toggle novato⇄experto. Default = novato. */}
      <button
        type="button"
        onClick={() => setShowAdvanced((v) => !v)}
        aria-expanded={showAdvanced}
        className="inline-flex items-center gap-2 self-start rounded-lg px-4 py-2 text-[13px] font-medium transition-colors"
        style={{
          background: "transparent",
          color: "var(--ink-primary)",
          border: "1px solid var(--surface-3)",
          fontFamily: "var(--quasar-font-sans)",
        }}
      >
        {showAdvanced ? "Ocultar detalle" : "Ver detalle avanzado"}
      </button>

      {/* Secciones expertas (UX-5): sensibilidad + θ crudo — sólo montadas con el toggle abierto. */}
      {showAdvanced && (
        <>
          {/* 4. Jacobiano — solo estrategia gradient/chained. */}
          {isGradient && result.jacobian && result.jacobian.length > 0 && (
            <JacobianMatrix
              jacobian={result.jacobian}
              qoiNames={qoiNames}
              thetaNames={thetaNames}
            />
          )}

          {/* θ crudo del candidato seleccionado (experto) — mono con nombre y valor. */}
          {selectedIndex != null && result.pareto_front[selectedIndex]?.theta ? (
            <div
              className="rounded-lg p-5 flex flex-col gap-3"
              style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
            >
              <span
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "11px",
                  textTransform: "uppercase",
                  letterSpacing: "0.15em",
                  color: "var(--ink-dim)",
                }}
              >
                θ crudo — candidato seleccionado
              </span>
              <div className="flex flex-wrap gap-x-6 gap-y-1.5">
                {(result.pareto_front[selectedIndex].theta ?? []).map((val, i) => (
                  <span
                    key={i}
                    style={{
                      fontFamily: "var(--quasar-font-mono)",
                      fontSize: "12px",
                      color: "var(--ink-primary)",
                    }}
                  >
                    {thetaNames[i] ?? `θ${i + 1}`} = {val}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </>
      )}

      {/* 4b. Geometría (05-06, D-104): visor STL + acción post-veredicto + descarga de
          artefactos. Visible sólo con run_id (bundle de procedencia) y candidatos. */}
      {result.run_id && result.pareto_front.length > 0 && (
        <GeometrySection runId={result.run_id} hasApprovedVerdict={hasApprovedVerdict} />
      )}

      {/* 4c. CAD paramétrico (09-12, D-154/D-155/D-157a): candidato recomendado o punto del
          frente seleccionado arriba → generador CadQuery compatible → bindings → CAD bajo el
          bundle. Card hermana de Geometría (D-161), mismas condiciones de montaje. */}
      {result.run_id && result.pareto_front.length > 0 && (
        <CadFromRunSection
          runId={result.run_id}
          hasApprovedVerdict={hasApprovedVerdict}
          selectedIndex={selectedIndex}
          recommendedIndex={recommendedIdx}
        />
      )}

      {/* 4d. Geometría exploratoria (09-13, D-157b/CAD-13): sólo si hay artefactos sueltos.
          Estructuralmente distinta de 4c: borde discontinuo, sin badge de fidelidad ni bundle. */}
      {result.run_id ? (
        <ExploratoryGeometryPanel runId={result.run_id} refreshKey={exploreRefresh} />
      ) : null}

      {/* Diálogo «Geometría exploratoria» del nodo elegido en 3b. */}
      {exploreTarget && result.run_id && phyTrace ? (
        <ExploreCadDialog
          open
          runId={result.run_id}
          family={exploreTarget.family}
          theta={exploreTarget.theta}
          index={exploreTarget.index}
          varNames={phyTrace.var_names?.[exploreTarget.family] ?? []}
          round={exploreRound}
          feasible={exploreFeasible}
          onClose={() => setExploreTarget(null)}
          onGenerated={() => setExploreRefresh((n) => n + 1)}
        />
      ) : null}

    </>
  );

  const footer = (
    <div
      className={cardRadius + " p-5 flex flex-col gap-4"}
      style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      <div className="flex items-center justify-between gap-4 flex-wrap">
        {/* Presupuesto consumido. */}
        <div className="flex flex-col gap-1">
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "11px",
              textTransform: "uppercase",
              letterSpacing: "0.15em",
              color: "var(--ink-dim)",
            }}
          >
            Presupuesto consumido
          </span>
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "14px",
              color: "var(--ink-primary)",
            }}
          >
            {budget?.n_evals ?? 0}/{config?.budget.n_evals ?? budget?.n_evals ?? 0} evaluaciones · {timeMin} min
          </span>
        </div>

        {/* Descargar dataset (CSV) — outline. Deshabilitado sin `dataset_rows` (08-34): una
            corrida rehidratada desde el bundle no trae el dataset y no se ofrece un CSV vacío. */}
        <div className={"flex flex-col gap-1 " + (split ? "items-start" : "items-end")}>
          <button
            onClick={handleDownloadCSV}
            disabled={!result.dataset_rows?.length}
            aria-disabled={!hasDatasetRows}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium transition-all"
            style={{
              background: "transparent",
              color: "var(--ink-primary)",
              border: "1px solid var(--surface-3)",
              opacity: hasDatasetRows ? 1 : 0.55,
              cursor: hasDatasetRows ? "pointer" : "not-allowed",
            }}
          >
            <Download size={14} />
            Descargar dataset (CSV)
          </button>
          <span style={{ fontSize: "12px", color: "var(--ink-dim)", fontFamily: "var(--quasar-font-sans)" }}>
            {hasDatasetRows
              ? "θ, QoIs, fidelidad y σ de cada evaluación de esta corrida."
              : "dataset no disponible en una corrida reabierta desde el bundle de procedencia"}
          </span>
        </div>
      </div>

      {/* Procedencia (T-02-35): badge preliminar + determinismo + ml_effective + fingerprint. */}
      <div className="flex items-center gap-2 flex-wrap">
        <span
          className="inline-flex items-center rounded-full px-3 py-1"
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            color: "var(--warning)",
            background: "rgba(245,158,11,0.12)",
            border: "1px solid rgba(245,158,11,0.35)",
          }}
        >
          Candidato preliminar
        </span>
        <DeterminismBadge determinism="cpu-bit-exacta" seed={result.seed} compact />
        <span
          title={result.fingerprint}
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            color: "var(--ink-muted)",
          }}
        >
          fingerprint {result.fingerprint?.slice(0, 12) ?? "—"}
        </span>
        {/* Replay (D-62/D-63): prueba la reproducibilidad — verde/rojo + aviso de
            entorno divergente. Solo si hay run_id persistido (clave del bundle). */}
        {result.run_id ? <ReplayButton runId={result.run_id} /> : null}
        <span
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            color: "var(--ink-dim)",
          }}
        >
          ml {String(mlEffective.surrogate_family ?? "—")} · backend{" "}
          {String(mlEffective.backend ?? "—")} · estrategia {result.strategy}
        </span>
      </div>
    </div>
  );

  if (split) {
    return (
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[999_1_620px] flex-col gap-5">{sections}</div>
        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
          {aside}
          {footer}
        </aside>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Volver al historial */}
      <button
        onClick={onBack}
        className="inline-flex items-center gap-2 self-start text-[13px] transition-colors"
        style={{ color: "var(--ink-muted)", fontFamily: "var(--quasar-font-sans)" }}
      >
        <ArrowLeft size={14} />
        Historial de runs
      </button>
      {sections}
      {/* 5. Footer. */}
      {footer}
    </div>
  );
}
