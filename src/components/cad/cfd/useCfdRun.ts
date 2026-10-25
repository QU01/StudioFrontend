"use client";

// useCfdRun — estado de las pantallas 3–5 del caso CFD con el solver nativo (plan CFD nativo, fase 6).
//
// Sobre UNA malla CFD (`meshRunId`): lee sus zonas (`GET /api/cfd/mesh/{id}`) y, si la malla ya tiene
// corridas del solver nativo, abre la más reciente con su petición como formulario. «Ejecutar» lanza
// `POST /api/cfd/solve` y sondea `status.json` (con los monitores en vivo) cada segundo y el historial
// de residuos cada pocos segundos; al terminar en `ok` carga el informe y la superficie. El estado
// React se escribe sólo después de cada await y con una secuencia contra respuestas viejas (la regla
// de lint no permite `setState` síncrono en los efectos).

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  buildNativeRequest,
  cancelNativeRun,
  defaultCaseForm,
  formFromRequest,
  getNativeMesh,
  getNativeReport,
  getNativeRequest,
  getNativeResiduals,
  getNativeRun,
  getNativeSurface,
  isLive,
  listNativeRuns,
  startNativeSolve,
  type CfdCaseForm,
  type LiveMonitor,
  type NativeMeshInfo,
  type NativeReport,
  type NativeRunStatus,
  type SurfaceData,
} from "@/lib/cfdNative";

const POLL_MS = 1000;
const RESIDUALS_EVERY = 3;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface UseCfdRun {
  mesh: NativeMeshInfo | null;
  meshError: boolean;
  form: CfdCaseForm;
  setForm: Dispatch<SetStateAction<CfdCaseForm>>;
  run: NativeRunStatus | null;
  history: LiveMonitor[];
  report: NativeReport | null;
  surface: SurfaceData | null;
  partial: SurfaceData | null;
  starting: boolean;
  error: string | null;
  start: (direction?: string | number[] | null) => Promise<boolean>;
  cancel: () => Promise<void>;
  loadPartial: () => Promise<void>;
  runs: NativeRunStatus[];
  openRun: (runId: string) => void;
}

export function useCfdRun(active: boolean, meshRunId: string | null): UseCfdRun {
  const [mesh, setMesh] = useState<{ id: string; info: NativeMeshInfo | null } | null>(null);
  const [form, setForm] = useState<CfdCaseForm>(defaultCaseForm);
  const [run, setRun] = useState<NativeRunStatus | null>(null);
  const [runs, setRuns] = useState<NativeRunStatus[]>([]);
  const [history, setHistory] = useState<LiveMonitor[]>([]);
  const [report, setReport] = useState<NativeReport | null>(null);
  const [surface, setSurface] = useState<SurfaceData | null>(null);
  const [partial, setPartial] = useState<SurfaceData | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  /** Sondea una corrida hasta que termina y carga sus resultados. */
  const follow = useCallback(async (runId: string, mine: number) => {
    let tick = 0;
    for (;;) {
      const st = await getNativeRun(runId);
      if (mine !== seq.current) return;
      if (st) setRun(st);
      if (!st || tick % RESIDUALS_EVERY === 0 || !isLive(st)) {
        const res = await getNativeResiduals(runId);
        if (mine !== seq.current) return;
        if (res) setHistory(res.history);
      }
      if (!st || !isLive(st)) {
        if (st?.status === "ok") {
          const [rep, surf] = await Promise.all([getNativeReport(runId), getNativeSurface(runId)]);
          if (mine !== seq.current) return;
          setReport(rep);
          setSurface(surf);
        }
        const list = await listNativeRuns(st?.mesh_run_id ?? "");
        if (mine === seq.current && list) setRuns(list);
        return;
      }
      tick += 1;
      await sleep(POLL_MS);
      if (mine !== seq.current) return;
    }
  }, []);

  const open = useCallback(
    async (runId: string, mine: number, withForm: boolean) => {
      setReport(null);
      setSurface(null);
      setPartial(null);
      setHistory([]);
      if (withForm) {
        const req = await getNativeRequest(runId);
        if (mine !== seq.current) return;
        if (req) setForm(formFromRequest(req));
      }
      await follow(runId, mine);
    },
    [follow],
  );

  // Al abrir una malla: zonas y la corrida más reciente.
  useEffect(() => {
    if (!active || !meshRunId) return;
    const mine = ++seq.current;
    void (async () => {
      const [info, list] = await Promise.all([getNativeMesh(meshRunId), listNativeRuns(meshRunId)]);
      if (mine !== seq.current) return;
      setMesh({ id: meshRunId, info });
      setRuns(list ?? []);
      setRun(null);
      setReport(null);
      setSurface(null);
      setPartial(null);
      setHistory([]);
      setError(null);
      setStarting(false);
      if (list && list.length) await open(list[0].run_id, mine, true);
    })();
    return () => { seq.current += 1; };
  }, [active, meshRunId, open]);

  useEffect(
    () => () => {
      seq.current += 1;
    },
    [],
  );

  const start = useCallback(
    async (direction?: string | number[] | null) => {
      const info = mesh?.id === meshRunId ? mesh?.info : null;
      if (!meshRunId || !info) return false;
      const mine = ++seq.current;
      setStarting(true);
      setError(null);
      const out = await startNativeSolve(buildNativeRequest(form, meshRunId, info.zones, direction));
      if (mine !== seq.current) return false;
      setStarting(false);
      if ("error" in out) {
        setError(out.error);
        return false;
      }
      setRun(out.run);
      setRuns((rs) => [out.run, ...rs.filter((r) => r.run_id !== out.run.run_id)]);
      void open(out.run.run_id, mine, false);
      return true;
    },
    [form, mesh, meshRunId, open],
  );

  const cancel = useCallback(async () => {
    if (!run) return;
    try {
      await cancelNativeRun(run.run_id);
    } catch (e) {
      setError(String(e));
    }
  }, [run]);

  const loadPartial = useCallback(async () => {
    if (!run) return;
    const mine = seq.current;
    const s = await getNativeSurface(run.run_id, isLive(run));
    if (mine === seq.current) setPartial(s);
  }, [run]);

  const openRun = useCallback(
    (runId: string) => {
      const mine = ++seq.current;
      setRun({ run_id: runId, mesh_run_id: meshRunId ?? "", status: "running" });
      setError(null);
      setStarting(false);
      void open(runId, mine, true);
    },
    [open, meshRunId],
  );

  return {
    mesh: mesh?.id === meshRunId ? mesh.info : null,
    meshError: mesh?.id === meshRunId && mesh.info === null,
    form,
    setForm,
    run: active && run?.mesh_run_id === meshRunId ? run : null,
    history: active && run?.mesh_run_id === meshRunId ? history : [],
    report: active && run?.mesh_run_id === meshRunId ? report : null,
    surface: active && run?.mesh_run_id === meshRunId ? surface : null,
    partial: active && run?.mesh_run_id === meshRunId ? partial : null,
    starting,
    error,
    start,
    cancel,
    loadPartial,
    runs: runs.filter((r) => r.mesh_run_id === meshRunId),
    openRun,
  };
}
