"use client";
// @pipeline-ui-gate

import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  useReactFlow,
  type EdgeProps,
} from "@xyflow/react";
import { X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { chrome } from "@/lib/ui/chrome";

/** The remove button of a connection: named for assistive tech, drawn from tokens (S3/S4). */
export function EdgeDeleteButton({ selected, onDelete }: { selected: boolean; onDelete: () => void }) {
  const t = useT();
  const label = t("pipeline.canvas.deleteEdge");
  return (
    <button
      type="button"
      onClick={onDelete}
      aria-label={label}
      title={label}
      className="edge-delete-btn"
      style={{
        width: 24,
        height: 24,
        borderRadius: "50%",
        background: selected ? "var(--error)" : chrome.composer,
        border: `1px solid ${selected ? "var(--error)" : "rgba(255,255,255,0.16)"}`,
        color: selected ? "var(--surface-0)" : "var(--ink-muted)",
        cursor: "pointer",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        transition: "all 0.15s ease",
        opacity: selected ? 1 : 0,
      }}
    >
      <X size={12} aria-hidden="true" />
    </button>
  );
}

export function DeleteableEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style,
  markerEnd,
  selected,
  data,
}: EdgeProps) {
  const { setEdges } = useReactFlow();

  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const deleteEdge = () => {
    setEdges((eds) => eds.filter((e) => e.id !== id));
  };

  // Edges into a skipped node are dashed and quiet (S3); what QUO touched in its last turn is cyan, 2 px (D-219).
  const dashed = data?.dashed === true;
  const touched = data?.touchedByQuo === true;
  const stroke = touched ? "var(--cyan)" : dashed ? "var(--ink-dim)" : selected ? "var(--electric-bright)" : "var(--electric)";

  return (
    <>
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={20}
        className="react-flow__edge-interaction"
      />

      <BaseEdge
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          ...style,
          stroke,
          strokeWidth: touched || selected ? 2 : 1.5,
          strokeDasharray: dashed ? "4 4" : "6 3",
          ...(dashed ? {} : { animation: "dashdraw 0.5s linear infinite" }),
          filter: selected ? "drop-shadow(0 0 4px var(--electric))" : undefined,
        }}
      />

      <EdgeLabelRenderer>
        <div
          style={{
            position: "absolute",
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: "all",
          }}
          className="nodrag nopan"
        >
          <EdgeDeleteButton selected={Boolean(selected)} onDelete={deleteEdge} />
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
