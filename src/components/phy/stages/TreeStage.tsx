"use client";

// TreeStage (08-13, UI-SPEC §S2.6) — etapa 4 · Árbol del optimizador. Envuelve
// `OptimizerTree` SIN tocarlo (contrato `phy-trace/1.0`, D-134): aquí sólo se
// decide qué mostrar cuando el modelo no produce traza (`no aplica` con la
// causa exacta del backend), mientras carga (skeleton) o antes de que exista
// (`sin traza todavía`). Nunca un árbol vacío ni un spinner eterno. Los
// `warnings` de la traza ya los pinta `OptimizerTree` con `Notice`: no se
// duplican.

import type { PhyEvalResponse, PhySchema } from "@/lib/phyModels";
import type { PhyTrace } from "@/lib/phyTrace";
import { Badge, Notice, PanelHeader, monoStyle } from "../ui";
import { OptimizerTree } from "../OptimizerTree";
import { EvalResultPanel } from "./common";

export interface TreeStageProps {
  trace: PhyTrace | null;
  loading: boolean;
  schema: PhySchema;
  /** Reevaluar un θ desde la nube — sólo si `evaluate_theta ∈ capabilities`. */
  onEvaluateTheta?: (family: string, theta: number[]) => void;
  evaluating: boolean;
  /** Usar un candidato como diseño — sólo si el schema declara `candidates.available`. */
  onUseCandidate?: (index: number, theta: number[]) => void;
  usingIndex?: number | null;
  activeIndex?: number | null;
  useError?: string | null;
  /** Resultado/error de una evaluación pedida DESDE el árbol. */
  evalResult?: PhyEvalResponse | null;
  evalError?: string | null;
}

export function TreeStage({
  trace,
  loading,
  schema,
  onEvaluateTheta,
  evaluating,
  onUseCandidate,
  usingIndex,
  activeIndex,
  useError,
  evalResult,
  evalError,
}: TreeStageProps) {
  const available = schema.trace?.available !== false;
  const canEvaluate = Boolean(schema.capabilities?.includes("evaluate_theta"));

  if (!available) {
    return (
      <>
        <PanelHeader title="4 · Árbol del optimizador">
          <Badge tone="dim">no aplica</Badge>
        </PanelHeader>
        <Notice tone="info">
          Este modelo no persiste la historia del optimizador, así que no hay árbol que mostrar
          {schema.trace?.reason ? `: ${schema.trace.reason}` : ""}.
        </Notice>
      </>
    );
  }

  if (trace) {
    return (
      <>
        {/* El título numerado es de la etapa; OptimizerTree conserva su propio
            subtítulo interno (no se modifica, D-134). */}
        <PanelHeader title="4 · Árbol del optimizador">
          {trace.status === "running" ? (
            <Badge tone="warn">traza en vivo</Badge>
          ) : null}
        </PanelHeader>
        <OptimizerTree
          trace={trace}
          onEvaluateTheta={canEvaluate ? onEvaluateTheta : undefined}
          evaluating={evaluating}
          onUseCandidate={schema.candidates?.available ? onUseCandidate : undefined}
          usingIndex={usingIndex}
          activeIndex={activeIndex}
        />
        {useError ? <Notice tone="err">{useError}</Notice> : null}
        {evalError ? <Notice tone="err">{evalError}</Notice> : null}
        {evalResult ? <EvalResultPanel result={evalResult} /> : null}
      </>
    );
  }

  return (
    <>
      <PanelHeader title="4 · Árbol del optimizador" />
      {loading ? (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="cargando la traza">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-4 animate-pulse rounded"
              style={{ background: "var(--surface-3)", width: `${72 - i * 18}%` }}
            />
          ))}
        </div>
      ) : (
        <span style={{ ...monoStyle, fontSize: "13px" }}>sin traza todavía</span>
      )}
    </>
  );
}

export default TreeStage;
