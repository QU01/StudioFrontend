"use client";

// useCfdRun — estado de las pantallas 3–5 del caso CFD con el solver nativo (plan CFD nativo, fase 6).
//
// Sobre UNA malla CFD (`meshRunId`): lee sus zonas (`GET /api/cfd/mesh/{id}`) y, si la malla ya tiene
// corridas del solver nativo, abre la más reciente con su petición como formulario. «Ejecutar» lanza
// `POST /api/cfd/solve` y sondea `status.json` (con los monitores en vivo) cada segundo y el historial
// de residuos cada pocos segundos; al terminar en `ok` carga el informe, la superficie y el catálogo de
// campos (fase 12). Una superficie corrupta o incoherente deja `surfaceError`, no arrays truncados. El estado
// React se escribe sólo después de cada await y con una secuencia contra respuestas viejas (la regla
// de lint no permite `setState` síncrono en los efectos). `resume` (fase 15) crea una corrida hija desde
// el último checkpoint: reanudar manda sólo los criterios de parada del formulario; el arranque en
// caliente, la petición entera del formulario más las zonas de la madre que ya no están (`null`) y
// `compute: null` en automático (el backend fusiona). El historial se pide incremental (`?since=`) y un
// sondeo fallido se reintenta hasta MAX_POLL_FAILURES veces seguidas antes de dejar de seguir.

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { updatePeriodic } from "@/lib/cfdPeriodic";
import {
  appendResiduals,
  buildNativeRequest,
  cancelNativeRun,
  defaultCaseForm,
  formFromRequest,
  getNativeMesh,
  getNativeReport,
  getNativeRequest,
  getNativeResiduals,
  getNativeRun,
  isLive,
  listNativeRuns,
  loadNativeSurface,
  resumeNativeRun,
  startNativeSolve,
  warmStartChanges,
  type ResumeChanges,
  type ResumeMode,
  type CfdCaseForm,
  type LiveMonitor,
  type NativeMeshInfo,
  type NativeReport,
  type NativeRunStatus,
  type SurfaceData,
} from "@/lib/cfdNative";
import { getFieldCatalog, type FieldCatalog } from "@/lib/cfdFields";

const POLL_MS = 1000;
const RESIDUALS_EVERY = 3;
/** Sondeos fallidos seguidos antes de dejar de seguir la corrida (con un error visible). */
const MAX_POLL_FAILURES = 5;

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
  /** Catálogo de campos de la corrida (`GET .../fields`), o null si no responde. */
  catalog: FieldCatalog | null;
  /** Error al leer la superficie final o parcial (archivo corrupto o incoherente). */
  surfaceError: string | null;
  starting: boolean;
  error: string | null;
  start: (direction?: string | number[] | null) => Promise<boolean>;
  cancel: () => Promise<void>;
  resume: (mode: ResumeMode, direction?: string | number[] | null) => Promise<boolean>;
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
  const [catalog, setCatalog] = useState<FieldCatalog | null>(null);
  const [surfaceError, setSurfaceError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  /** Sondea una corrida hasta que termina y carga sus resultados. */
  const follow = useCallback(async (runId: string, mine: number) => {
    let tick = 0;
    let failures = 0;
    let hist: LiveMonitor[] = [];
    for (;;) {
      const st = await getNativeRun(runId);
      if (mine !== seq.current) return;
      if (!st) {
        // Un sondeo fallido (red, backend reiniciándose) no es una corrida terminada: se reintenta.
        failures += 1;
        if (failures >= MAX_POLL_FAILURES) {
          setError(`se perdió el contacto con la corrida ${runId} (${failures} sondeos fallidos seguidos)`);
          return;
        }
        await sleep(POLL_MS);
        if (mine !== seq.current) return;
        continue;
      }
      failures = 0;
      setRun(st);
      if (tick % RESIDUALS_EVERY === 0 || !isLive(st)) {
        // Sólo lo nuevo desde la última iteración recibida; entero si el historial se rehízo.
        const last = hist.length ? hist[hist.length - 1].iteration : null;
        let res = await getNativeResiduals(runId, last);
        if (mine !== seq.current) return;
        let next = res ? (last === null ? res.history : appendResiduals(hist, res)) : hist;
        if (next === null) {
          res = await getNativeResiduals(runId);
          if (mine !== seq.current) return;
          next = res ? res.history : hist;
        }
        if (next !== hist) {
          hist = next;
          setHistory(next);
        }
      }
      if (!isLive(st)) {
        if (st.status === "ok") {
          const surf = loadNativeSurface(runId).then(
            (data) => ({ data, error: null }),
            (e: unknown) => ({ data: null, error: e instanceof Error ? e.message : String(e) }),
          );
          const [rep, s, cat] = await Promise.all([getNativeReport(runId), surf, getFieldCatalog(runId)]);
          if (mine !== seq.current) return;
          setReport(rep);
          setSurface(s.data);
          setSurfaceError(s.error);
          setCatalog(cat);
        }
        const list = await listNativeRuns(st.mesh_run_id ?? "");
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
      setCatalog(null);
      setSurfaceError(null);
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
      setForm(f => updatePeriodic(f, info?.periodic ?? []));
      setRuns(list ?? []);
      setRun(null);
      setReport(null);
      setSurface(null);
      setPartial(null);
      setCatalog(null);
      setSurfaceError(null);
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
      const out = await startNativeSolve(buildNativeRequest(form, meshRunId, info.zones, direction, info.cell_zones ?? []));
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

  const resume = useCallback(
    async (mode: ResumeMode, direction?: string | number[] | null) => {
      const info = mesh?.id === meshRunId ? mesh?.info : null;
      if (!run || !meshRunId || !info) return false;
      const mine = ++seq.current;
      setStarting(true);
      setError(null);
      const req = buildNativeRequest(form, meshRunId, info.zones, direction, info.cell_zones ?? []);
      let changes: ResumeChanges = { convergence: req.convergence };
      if (mode === "warm_start") {
        // El backend fusiona con la petición madre: hay que decirle qué zonas ya no están.
        const parent = await getNativeRequest(run.run_id);
        if (mine !== seq.current) return false;
        changes = warmStartChanges(req, parent);
      }
      const out = await resumeNativeRun(run.run_id, mode, changes);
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
    [form, mesh, meshRunId, open, run],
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
    try {
      const s = await loadNativeSurface(run.run_id, isLive(run));
      if (mine === seq.current) setPartial(s);
    } catch (e) {
      if (mine === seq.current) setSurfaceError(e instanceof Error ? e.message : String(e));
    }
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
    catalog: active && run?.mesh_run_id === meshRunId ? catalog : null,
    surfaceError: active && run?.mesh_run_id === meshRunId ? surfaceError : null,
    starting,
    error,
    start,
    cancel,
    resume,
    loadPartial,
    runs: runs.filter((r) => r.mesh_run_id === meshRunId),
    openRun,
  };
}
