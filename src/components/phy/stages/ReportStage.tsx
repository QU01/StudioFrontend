"use client";

// ReportStage (08-13, UI-SPEC §S2.8) — etapa 6 · Reporte y entregables, genérica
// para los diez modelos. `PhyReport` se reutiliza SIN cambios (D-134) con
// `loadModel={() => getPhyReport(modelId, runId)}`; la lista de entregables sale
// de `listPhyArtifacts` (disco = verdad) y cada artefacto que el snapshot
// `deliverables` esperaba y no se produjo aparece como fila `--ink-dim`
// `{nombre} — no generado: {causa}` — la ausencia se declara, no desaparece.
// Si el modelo no expone `report` en sus capacidades, la etapa es `no aplica`
// con la causa (mismo patrón que la traza).

import { useCallback, useEffect, useMemo, useState } from "react";
import type { PhyArtifact, PhyRunSnapshot, PhySchema } from "@/lib/phyModels";
import { getPhyReport, listPhyArtifacts } from "@/lib/phyModels";
import { PhyReport } from "../PhyReport";
import { Badge, Notice, PanelHeader, labelStyle, monoStyle } from "../ui";
import { ArtifactLink, fmtBytes } from "./common";

export interface ReportStageProps {
  modelId: string;
  runId: string;
  run: PhyRunSnapshot;
  schema: PhySchema;
  active: boolean;
}

/** Nombres legibles de los entregables que declara el snapshot (claves del backend). */
const DELIVERABLE_LABELS: Record<string, string> = {
  report: "reporte HTML",
  report_json: "modelo del reporte (report.json)",
  checkpoint: "checkpoint del optimizador",
  dataset_csv: "dataset CSV",
  map_csv: "mapa off-design CSV",
  design_json: "design.json",
  geometry_contract: "contrato de geometría",
};

/** Entregables que el snapshot declara como NO producidos (valor `null`) con su causa. */
function missingDeliverables(run: PhyRunSnapshot): { name: string; cause: string }[] {
  const d = run.deliverables;
  if (!d || typeof d !== "object") return [];
  const out: { name: string; cause: string }[] = [];
  for (const [key, value] of Object.entries(d)) {
    if (key.endsWith("_error") || key.endsWith("_note") || key === "map" || key === "dataset_rows") {
      continue;
    }
    if (value !== null && value !== undefined && value !== false) continue;
    const declared = d[`${key}_error`] ?? d[`${key}_note`];
    const cause =
      typeof declared === "string" && declared
        ? declared
        : "la corrida no lo produjo (el resto de entregables sigue siendo válido)";
    out.push({ name: DELIVERABLE_LABELS[key] ?? key, cause });
  }
  return out;
}

/** El reporte primero: es el entregable que la gente busca. */
function orderOf(p: string): number {
  if (p === "report.html") return 0;
  if (p === "report.json") return 1;
  if (p.endsWith(".json")) return 2;
  if (p.endsWith(".csv")) return 3;
  return 4;
}

export function ReportStage({ modelId, runId, run, schema, active }: ReportStageProps) {
  const [artifacts, setArtifacts] = useState<PhyArtifact[]>([]);
  const [checkedFor, setCheckedFor] = useState<string | null>(null);
  const capabilities = schema.capabilities ?? [];
  const reportAvailable = capabilities.includes("report") || capabilities.length === 0;
  const done = run.status === "done";

  // Entregables descargables una vez la corrida termina (también al reabrir).
  useEffect(() => {
    if (!active || !done) return;
    let cancelled = false;
    (async () => {
      const list = await listPhyArtifacts(modelId, runId);
      if (cancelled) return;
      setArtifacts(list);
      setCheckedFor(runId);
    })();
    return () => {
      cancelled = true;
    };
  }, [active, done, modelId, runId]);

  // Cargador del reporte, estable por corrida: PhyReport lo tiene en sus dependencias.
  const loadReport = useCallback(() => getPhyReport(modelId, runId), [modelId, runId]);

  const list = useMemo(
    () => (checkedFor === runId ? [...artifacts] : []).sort((a, b) => orderOf(a.path) - orderOf(b.path)),
    [artifacts, checkedFor, runId],
  );
  const missing = useMemo(() => (done ? missingDeliverables(run) : []), [run, done]);
  const hasReportJson = list.some((a) => a.path === "report.json") || Boolean(run.deliverables?.report_json);

  if (!reportAvailable) {
    return (
      <>
        <PanelHeader title="6 · Reporte y entregables">
          <Badge tone="dim">no aplica</Badge>
        </PanelHeader>
        <Notice tone="info">
          Este modelo no produce reporte en Studio: su servicio no declara la capacidad de
          reporte. Los entregables que genere su CLI siguen en el directorio de la corrida.
        </Notice>
      </>
    );
  }

  if (!done) {
    return (
      <>
        <PanelHeader title="6 · Reporte y entregables" />
        <span style={{ ...monoStyle, fontSize: "13px" }}>
          {run.status === "running" || run.status === "cancelling"
            ? "Los entregables se producen al terminar la corrida."
            : "Sin entregables todavía. Lanza una corrida para producir reporte y dataset."}
        </span>
      </>
    );
  }

  return (
    <>
      <PanelHeader title="6 · Reporte y entregables">
        {list.length ? <Badge tone="dim">{list.length} archivos</Badge> : null}
      </PanelHeader>

      {/* Reporte in-page: el MISMO modelo que el HTML descargable. */}
      {hasReportJson ? <PhyReport loadModel={loadReport} /> : null}

      <div className="flex flex-col gap-2">
        <span style={labelStyle}>entregables</span>
        {list.length === 0 && missing.length === 0 ? (
          <span style={{ ...monoStyle, fontSize: "13px" }}>
            {checkedFor === runId
              ? "La corrida terminó sin entregables en disco."
              : "Cargando los entregables…"}
          </span>
        ) : (
          <ul className="flex flex-col" style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {list.map((a) => (
              <li
                key={a.path}
                className="flex items-center justify-between gap-3 py-2"
                style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}
              >
                <span className="flex min-w-0 items-baseline gap-3">
                  <span
                    className="truncate select-text"
                    style={{ ...monoStyle, fontSize: "13px", color: "var(--ink-primary)" }}
                  >
                    {a.path}
                  </span>
                  <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
                    {fmtBytes(a.size_bytes)}
                  </span>
                </span>
                <ArtifactLink modelId={modelId} runId={runId} relPath={a.path} label="Descargar" />
              </li>
            ))}
            {missing.map((m) => (
              <li
                key={`missing-${m.name}`}
                className="py-2"
                style={{ ...monoStyle, fontSize: "13px", color: "var(--ink-dim)", borderBottom: "1px solid rgba(255,255,255,0.05)" }}
              >
                {m.name} — no generado: {m.cause}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

export default ReportStage;
