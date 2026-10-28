"use client";

// Adaptador QSTUDIO: HTTP autenticado, sin un segundo canal de credenciales.
import { useCallback, useEffect, useState } from "react";
import { api, apiBase, request } from "./api";
import { fetchWithAuth } from "@/lib/auth";
import type { HistoryRow } from "@/components/turbo/ConvergenceChart";

const EMPTY = { status: "idle", step: null as string | null, phaseStep: null as number | null, of: null as number | null,
  elapsed: 0, eta: null as number | null, rows: [] as HistoryRow[], lines: [] as string[],
  dropped: 0, warnings: [] as {code: string; detail: string}[], connected: false };

export function useRunSocket(runId: string | null) {
  const [live, setLive] = useState(EMPTY);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    setLive(EMPTY);
    if (!runId) return;
    let failures = 0;
    const refresh = async () => {
      try {
        const [run, hist, log] = await Promise.all([
          api.getRun(runId), request<{columns: string[]; rows: number[][]}>(`/runs/${runId}/history`),
          fetchWithAuth(`${apiBase()}/api/turbo/runs/${runId}/log?tail=2000`).then(async r => {
            if (!r.ok) throw new Error(`Log HTTP ${r.status}`);
            return r.text();
          }),
        ]);
        if (cancelled) return;
        failures = 0;
        setLive({ status: run.status, step: run.step, phaseStep: run.phase_step, of: run.of,
          elapsed: run.elapsed_s ?? 0, eta: run.eta_seconds, warnings: run.warnings ?? [],
          rows: hist.rows.map(row => ({step: row[hist.columns.indexOf("step")], eavg: row[hist.columns.indexOf("eavg")], econt: row[hist.columns.indexOf("econt")], rat_flow: row[hist.columns.indexOf("rat_flow")]})),
          lines: log.split("\n"), dropped: 0, connected: true });
        if (["queued", "running"].includes(run.status)) timer = setTimeout(refresh, 1500);
      } catch (e) {
        if (!cancelled) setLive(s => ({ ...s, connected: false,
          warnings: [{code: "CONNECTION", detail: String(e)}] }));
        if (!cancelled && ++failures <= 3) timer = setTimeout(refresh, 5000);
      }
    };
    void refresh();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [runId]);
  const stop = useCallback(() => { if (runId) void api.stopRun(runId, "graceful"); }, [runId]);
  const kill = useCallback(() => { if (runId) void api.stopRun(runId, "kill"); }, [runId]);
  return { live, stop, kill };
}
