"use client";

import { useEffect, useState } from "react";
import { getNativeRun, type NativeRunStatus } from "@/lib/cfdNative";
import { openInCad } from "@/stores/cadNavigation";
import { useT } from "@/lib/i18n";

export function nativeRunIdFrom(tool: string, output: string | null | undefined): string | null {
  if (!output || !["cfd_native_solve", "cfd_native_status"].includes(tool)) return null;
  try {
    const data = JSON.parse(output);
    return typeof data.run_id === "string" && /^cn-[0-9a-f]{12}$/.test(data.run_id) ? data.run_id : null;
  } catch { return null; }
}

export function CfdNativeRunChip({ runId }: { runId: string }) {
  const t = useT();
  const [run, setRun] = useState<NativeRunStatus | null>(null);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      const value = await getNativeRun(runId);
      if (!alive) return;
      setRun(value);
      if (value && ["queued", "running"].includes(value.status)) timer = setTimeout(refresh, 3000);
    };
    void refresh();
    return () => { alive = false; clearTimeout(timer); };
  }, [runId]);
  const state = run?.status === "ok" ? "completed" : run?.status === "error" ? "failed" : run?.status;
  return <div data-testid="cfd-native-run-chip" className="mt-2 flex flex-wrap items-center gap-3 rounded border border-[var(--surface-3)] p-3 text-xs">
    <strong>Quasar CFD</strong><span className="font-mono">{runId}</span>
    <span>{state ? t(`cad.turbo.${state}`) : t("cad.cfd.hitl.unknown")}</span>
    {run?.summary?.convergence_status && <span>{run.summary.convergence_status}</span>}
    <button type="button" disabled={!run?.mesh_run_id} onClick={() => {
      if (run?.mesh_run_id) openInCad({kind: "mesh", runId: run.mesh_run_id, solveRunId: runId, solveEngine: "quasar"});
    }} className="rounded bg-[var(--electric)] px-3 py-1 text-[var(--surface-0)] disabled:opacity-50">{t("cad.mesh.chip.open")}</button>
  </div>;
}
