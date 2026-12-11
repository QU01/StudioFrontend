"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { diagnosticApi, diagnosticPath, queryString, type Diagnostics, type DiagnosticEntity, type DiagnosticQuery } from "@/lib/cfdDiagnostics";

export function useCfdDiagnostics(runId: string | null, hash: string | undefined, ready: boolean) {
  const key = `${runId}:${hash}`;
  const [query, setQuery] = useState<DiagnosticQuery>({});
  const [activatedKey, setActivatedKey] = useState<string | null>(null);
  const activate = useCallback(() => setActivatedKey(key), [key]);
  const [state, setState] = useState<{ key: string; data?: Diagnostics; entity?: DiagnosticEntity; error?: string }>({ key: "" });
  const selection = useRef<AbortController | null>(null);
  const load = useCallback(async (signal: AbortSignal) => {
    if (!runId || !ready || activatedKey !== key) return;
    try {
      const data = await diagnosticApi<Diagnostics>(`${diagnosticPath(runId)}/diagnostics?${queryString({ ...query, dataset_sha256: hash })}`, signal);
      if (!signal.aborted) setState((s) => ({ ...(s.key === key ? s : {}), key, data, error: undefined }));
    } catch (e) {
      if (!signal.aborted) setState({ key, error: String(e) });
    }
  }, [runId, ready, hash, query, key, activatedKey]);
  useEffect(() => {
    const ctrl = new AbortController();
    void load(ctrl.signal);
    return () => { ctrl.abort(); selection.current?.abort(); };
  }, [load]);
  const select = useCallback(async (id: number, face = false) => {
    let generation = state.key === key ? state.data?.generation : undefined;
    if (!runId || !ready) return;
    selection.current?.abort();
    const ctrl = new AbortController();
    selection.current = ctrl;
    try {
      if (!generation) {
        const data = await diagnosticApi<Diagnostics>(`${diagnosticPath(runId)}/diagnostics?${queryString({ dataset_sha256: hash })}`, ctrl.signal);
        if (ctrl.signal.aborted) return;
        generation = data.generation;
        setState((s) => ({ ...s, key, data }));
      }
      const entity = await diagnosticApi<DiagnosticEntity>(`${diagnosticPath(runId)}/diagnostics/${face ? "faces" : "entities"}/${id}?${queryString({ generation, dataset_sha256: hash })}`, ctrl.signal);
      if (!ctrl.signal.aborted) setState((s) => ({ ...s, key, entity, error: undefined }));
    } catch (e) {
      if (!ctrl.signal.aborted) setState((s) => ({ ...s, key, error: String(e), entity: undefined }));
    }
  }, [runId, ready, hash, state.key, state.data?.generation, key]);
  return { data: state.key === key ? state.data ?? null : null,
    entity: state.key === key ? state.entity ?? null : null, error: state.key === key ? state.error ?? null : null,
    query, setQuery, select, activate, clear: () => { selection.current?.abort(); setState((s) => ({ ...s, entity: undefined })); } };
}
export type CfdDiagnosticsState = ReturnType<typeof useCfdDiagnostics>;
