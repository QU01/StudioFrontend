"use client";

// MeshRunChip — artefacto de las tools `mesh_cfd` / `mesh_fem` / `mesh_status` en el chat de QUO.
//
// El resultado de la tool trae `run_id` (`m-` + 12 hex): la ficha sondea el estado REAL de la
// corrida (no el texto de la tool, que se quedó en «running») y ofrece «Abrir en CAD», que salta a
// la vista CAD → Mallado con esa corrida (visor, calidad y descargas). Texto React escapado.

import { useEffect, useState } from "react";
import { ExternalLink, Layers, Loader2 } from "lucide-react";
import { getMeshRun, isInterruptedRun, meshStageLabel, type MeshRunStatus } from "@/lib/meshing";
import { openInCad } from "@/stores/cadNavigation";
import { Badge, monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";

const RUN_ID = /\bm-[0-9a-f]{12}\b/;

/** `run_id` del resultado de una tool de mallado, o null. */
export function meshRunIdFrom(tool: string, output: string | undefined | null): string | null {
  if (!["mesh_cfd", "mesh_fem", "mesh_status"].includes(tool) || !output) return null;
  try {
    const parsed = JSON.parse(output) as { run_id?: unknown };
    if (typeof parsed.run_id === "string" && RUN_ID.test(parsed.run_id)) return parsed.run_id;
  } catch {
    /* salida no JSON: se busca el id en el texto */
  }
  return RUN_ID.exec(output)?.[0] ?? null;
}

export function MeshRunChip({ runId }: { runId: string }) {
  const t = useT();
  const [run, setRun] = useState<MeshRunStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const r = await getMeshRun(runId);
      if (cancelled) return;
      setRun(r);
      if (r?.status === "running") timer = setTimeout(() => void poll(), 3000);
    };
    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [runId]);

  const verdict = run?.summary?.verdict;
  return (
    <div
      className="mt-2 flex flex-wrap items-center gap-2 rounded-lg px-3 py-2"
      style={{ background: "var(--surface-1)", border: "1px solid rgba(58,160,255,0.25)" }}
    >
      <Layers size={14} color="var(--electric)" aria-hidden="true" />
      <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-primary)" }}>{run?.kind === "fem" ? t("cad.mesh.fem.chipTitle") : t("cad.mesh.chip.title")}</span>
      <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{runId}</span>
      {run === null ? null : run.status === "running" ? (
        <span className="inline-flex items-center gap-1" style={{ ...monoStyle, fontSize: "11px" }}>
          <Loader2 size={12} className="animate-spin" aria-hidden="true" />
          {[t("cad.mesh.runs.running"), meshStageLabel(run.stage, t)].filter(Boolean).join(" · ")}
        </span>
      ) : run.status === "error" ? (
        <Badge tone="err">{t(isInterruptedRun(run) ? "cad.mesh.runs.interrupted" : "cad.mesh.runs.error")}</Badge>
      ) : verdict ? (
        <Badge tone={verdict === "pass" ? "ok" : verdict === "warn" ? "warn" : "err"}>{t(`cad.mesh.verdict.${verdict}`)}</Badge>
      ) : null}
      {run?.summary?.elements ? (
        <span style={{ ...monoStyle, fontSize: "11px" }}>
          {t(run.kind === "fem" ? "cad.mesh.fem.elementsN" : "cad.mesh.runs.cells", { n: run.summary.elements.total.toLocaleString() })}
        </span>
      ) : null}
      <span className="flex-1" />
      <button
        type="button"
        onClick={() => openInCad({ kind: "mesh", runId })}
        className="inline-flex h-7 items-center gap-1.5 rounded-md px-2.5"
        style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", background: "var(--electric)", color: "var(--surface-0)", border: "none", cursor: "pointer" }}
      >
        <ExternalLink size={12} aria-hidden="true" />
        {t("cad.mesh.chip.open")}
      </button>
    </div>
  );
}

export default MeshRunChip;
