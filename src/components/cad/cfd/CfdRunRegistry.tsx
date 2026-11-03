"use client";

import { useEffect, useState } from "react";
import { API_BASE } from "@/lib/api";
import { fetchWithAuth } from "@/lib/auth";
import { openInCad } from "@/stores/cadNavigation";
import { useT } from "@/lib/i18n";
import { CfdStudyBrowser } from "./CfdStudyBrowser";
import { SimBatchPanel } from "./SimBatchPanel";
import { SimDatasetPanel } from "./SimDatasetPanel";
import { NeuralModelsPanel } from "./NeuralModelsPanel";

export interface CfdRegistryRun {
  engine: "quasar" | "fluent" | "multall" | "cfx"; run_id: string; status: string;
  case_id?: string; mesh_run_id?: string; trust?: string | null; source_id?: string;
}
export function CfdRunRegistry({ onSelect }: { onSelect?: (run: CfdRegistryRun) => void }) {
  const t = useT();
  const open = onSelect ?? ((r: CfdRegistryRun) => {
    if (r.engine === "multall") openInCad({kind: "cfd_turbo", caseId: r.case_id, runId: r.run_id});
    else if (r.engine === "cfx") openInCad({kind: "cfd_turbo", engine: "cfx", cfxRunId: r.run_id, cfxSourceId: r.source_id});
    else if (r.mesh_run_id) openInCad({kind: "mesh", runId: r.mesh_run_id, solveRunId: r.run_id, solveEngine: r.engine});
  });
  const [runs, setRuns] = useState<CfdRegistryRun[]>([]);
  const [error, setError] = useState("");
  const refresh = async () => {
    try {
      const r = await fetchWithAuth(`${API_BASE}/api/cfd/registry`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setRuns(await r.json()); setError("");
    } catch (e) { setError(String(e)); }
  };
  useEffect(() => { void refresh(); }, []);
  return <section data-testid="cfd-run-registry" className="flex flex-col gap-2 text-xs">
    <CfdStudyBrowser />
    <SimBatchPanel engine="cfd-native" />
    <SimDatasetPanel engine="cfd-native" />
    <NeuralModelsPanel />
    <div className="flex justify-between"><strong>{t("cad.turbo.runs")}</strong><button type="button" onClick={refresh}>{t("cad.turbo.refresh")}</button></div>
    {error && <p role="alert">{error}</p>}
    {!runs.length && <p>{t("cad.turbo.noRuns")}</p>}
    {runs.map(r => <button key={`${r.engine}:${r.run_id}`} type="button" onClick={() => open(r)} className="rounded border border-[var(--surface-3)] p-2 text-left">
      <strong>{r.engine.toUpperCase()}</strong> · {r.run_id}<br />{t(`cad.turbo.${r.status}`)}{r.trust ? ` · trust: ${r.trust}` : ""}
    </button>)}
  </section>;
}
