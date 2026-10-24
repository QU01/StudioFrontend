"use client";

// useFluentSolve — estado de la resolución en Ansys Fluent de una malla CFD (`/api/cfd-solve`).
//
// Mismo patrón que `useFemSolve`: al cambiar la malla se propone un caso nuevo o se recupera la
// última corrida de Fluent sobre ella (con su petición en el formulario); `follow` sondea el
// estado (etapa e iteración en vivo) y al terminar trae informe, residuales y campos de pared.
// Cada carga lleva un número de secuencia: una respuesta vieja nunca pisa a una nueva.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  cancelSolve,
  defaultSolveRequest,
  getFluentAvailability,
  getResiduals,
  getSolveReport,
  getSolveRequest,
  getSolveRun,
  getWallFields,
  listSolveRuns,
  startSolve,
  type CfdSolveRequest,
  type FluentAvailability,
  type ResidualHistory,
  type SolveReport,
  type SolveRunStatus,
  type WallFields,
} from "@/lib/cfdSolve";

const POLL_MS = 2000;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export function useFluentSolve(active: boolean, meshRunId: string | null) {
  const [avail, setAvail] = useState<FluentAvailability | null>(null);
  const [req, setReq] = useState<CfdSolveRequest | null>(null);
  const [runs, setRuns] = useState<SolveRunStatus[]>([]);
  const [runId, setRunId] = useState<string | null>(null);
  const [run, setRun] = useState<SolveRunStatus | null>(null);
  const [report, setReport] = useState<SolveReport | null>(null);
  const [residuals, setResiduals] = useState<ResidualHistory | null>(null);
  const [wall, setWall] = useState<WallFields | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (!active || !meshRunId) return;
    let cancelled = false;
    void getFluentAvailability().then((a) => {
      if (!cancelled) setAvail(a);
    });
    return () => {
      cancelled = true;
    };
  }, [active, meshRunId]);

  const follow = useCallback(async (id: string) => {
    const mine = ++seq.current;
    const stale = () => mine !== seq.current;
    for (;;) {
      const st = await getSolveRun(id);
      if (stale()) return;
      setRun(st);
      if (st) setRuns((old) => [st, ...old.filter((r) => r.run_id !== st.run_id)]);
      if (!st) return;
      if (st.status === "running") {
        await sleep(POLL_MS);
        if (stale()) return;
        continue;
      }
      const [rep, res, wf] = await Promise.all([
        getSolveReport(id),
        getResiduals(id),
        st.status === "ok" ? getWallFields(id) : Promise.resolve(null),
      ]);
      if (stale()) return;
      setReport(rep);
      setResiduals(res);
      setWall(wf);
      return;
    }
  }, []);

  // Malla nueva ⇒ última corrida de Fluent sobre ella (con su petición) o un caso por defecto.
  useEffect(() => {
    if (!active || !meshRunId) return;
    const mine = ++seq.current;
    setRun(null);
    setRunId(null);
    setReport(null);
    setResiduals(null);
    setWall(null);
    setError(null);
    void (async () => {
      const list = await listSolveRuns(meshRunId);
      if (mine !== seq.current) return;
      setRuns(list ?? []);
      const last = list?.[0];
      if (last) {
        const saved = await getSolveRequest(last.run_id);
        if (mine !== seq.current) return;
        setReq(saved ? { ...defaultSolveRequest(meshRunId), ...saved } : defaultSolveRequest(meshRunId));
        setRunId(last.run_id);
        void follow(last.run_id);
      } else {
        setReq(defaultSolveRequest(meshRunId));
      }
    })();
  }, [active, meshRunId, follow]);

  useEffect(() => () => {
    seq.current += 1;
  }, []);

  const solve = useCallback(async () => {
    if (!req) return;
    const mine = ++seq.current;
    setError(null);
    setReport(null);
    setResiduals(null);
    setWall(null);
    // `resolved` lo añade el backend: no se reenvía la petición normalizada de otra corrida.
    const { resolved: _resolved, ...body } = req as CfdSolveRequest & { resolved?: unknown };
    void _resolved;
    const res = await startSolve(body);
    if (mine !== seq.current) return;
    if ("error" in res) {
      setError(res.error);
      return;
    }
    setRunId(res.run.run_id);
    setRun(res.run);
    void follow(res.run.run_id);
  }, [req, follow]);

  const cancel = useCallback(async () => {
    if (!runId) return;
    const st = await cancelSolve(runId);
    if (st) setRun(st);
  }, [runId]);

  const selectRun = useCallback(async (id: string) => {
    const mine = ++seq.current;
    setReport(null);
    setResiduals(null);
    setWall(null);
    setError(null);
    const saved = await getSolveRequest(id);
    if (mine !== seq.current) return;
    if (saved && meshRunId) setReq({ ...defaultSolveRequest(meshRunId), ...saved });
    setRunId(id);
    void follow(id);
  }, [follow, meshRunId]);

  const refreshAvailability = useCallback(async () => {
    setAvail(await getFluentAvailability(true));
  }, []);

  return {
    avail,
    req,
    setReq,
    runs,
    runId,
    run,
    report,
    residuals,
    wall,
    error,
    running: run?.status === "running",
    solve,
    cancel,
    selectRun,
    refreshAvailability,
  };
}

export type FluentSolveState = ReturnType<typeof useFluentSolve>;
