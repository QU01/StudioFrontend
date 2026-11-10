"use client";

// RunLink (17-07, D-341, SYS-29) — enlace a la corrida exacta de una hoja de una campaña de
// sistema. Una hoja `motor` abre su corrida en Design (CampaignRunMonitor) con
// `openDesignRun(runId)`; una hoja `phy` abre el modelo en Phy Models con la corrida reabierta
// con `openPhyRun(modelId, runId)`. Una hoja `punto` (o sin `run_id`, o Phy sin `model_id`) no
// tiene corrida que abrir y se pinta como texto. Los ids se validan en el destino (T-17-23).

import { useState } from "react";
import { useT } from "@/lib/i18n";
import { openDesignRun } from "@/stores/designRunNavigation";
import { openPhyRun } from "@/stores/phyNavigation";
import { FOCUS_RING } from "./ui";

const MONO = "var(--quasar-font-mono)";

export interface RunLinkProps {
  /** Nombre visible del nodo del árbol de producto. */
  nodeName: string;
  /** Modo de la hoja en el plan: `motor`, `phy` o `punto`. */
  modo: string | null | undefined;
  /** `run_id` de la hoja en esa iteración (null si no dejó corrida). */
  runId: string | null | undefined;
  /** `component.model_id` del nodo cuando es un `phy_model`. */
  modelId?: string | null;
}

export function RunLink({ nodeName, modo, runId, modelId }: RunLinkProps) {
  const t = useT();
  const [hover, setHover] = useState(false);
  const short = runId ? runId.slice(0, 8) : "";

  let open: (() => void) | null = null;
  if (runId && modo === "motor") open = () => openDesignRun(runId);
  else if (runId && modo === "phy" && modelId) open = () => openPhyRun(modelId, runId);

  if (!open) {
    return (
      <span
        title={runId ?? undefined}
        style={{ fontFamily: MONO, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)", whiteSpace: "nowrap" }}
      >
        {runId ? `${nodeName} ${short}` : nodeName}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={open}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      title={t("systems.camp.openRun", { run: runId ?? "" })}
      className={`hover:underline ${FOCUS_RING}`}
      style={{
        padding: 0,
        border: "none",
        background: "transparent",
        color: hover ? "var(--sys-link-hover)" : "var(--sys-link)",
        fontFamily: MONO,
        fontSize: 12,
        lineHeight: 1.4,
        cursor: "pointer",
        textAlign: "left",
        whiteSpace: "nowrap",
      }}
    >
      {nodeName} {short}
    </button>
  );
}
