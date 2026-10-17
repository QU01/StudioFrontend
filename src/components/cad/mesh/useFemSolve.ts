"use client";

// useFemSolve — estado de la simulación estructural sobre UNA malla FEM (corrida del mallador).
//
// Al abrir una malla FEM: carga la librería de materiales, propone un caso (los grupos de caras
// marcados como apoyo/simetría al mallar salen ya como tales) y, si esa malla ya tiene corridas del
// solver, abre la más reciente con su petición. «Resolver» lanza `POST /api/fem/solve` y sondea el
// estado; el estado React se escribe sólo después de cada await (secuencia contra respuestas viejas).

import { useCallback, useEffect, useRef, useState } from "react";
import {
  defaultSolveRequest,
  getFemPreview,
  getFemReport,
  getFemRequest,
  getFemRun,
  listFemMaterials,
  listFemRuns,
  startFemSolve,
  cancelFemRun,
  listFemCases, saveFemCase, solveFemCase, getFemCase, replayFemRun, type FemSavedCase,
  type FemPreview,
  type FemReport,
  type FemRunStatus,
  type FemSolveRequest,
  type LibraryMaterial,
} from "@/lib/fem";

const POLL_MS = 1000;

export interface FemFaceGroup {
  name: string;
  type: string;
  face_id?: number;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Caso inicial: los grupos que el mallador ya marcó como apoyo o simetría entran como tales. */
export function proposeRequest(meshRunId: string, faceGroups: FemFaceGroup[]): FemSolveRequest {
  const req = defaultSolveRequest(meshRunId);
  for (const g of faceGroups) {
    if (g.type === "fixed") req.supports.push({ group: g.name, type: "fixed" });
    else if (g.type === "symmetry") req.supports.push({ group: g.name, type: "symmetry" });
  }
  return req;
}

/** Motivo por el que el caso aún no se puede lanzar (clave i18n) o null. */
export function blockingIssue(req: FemSolveRequest): string | null {
  const noFaces = (c: { group?: string | null; groups?: string[] | null }) => !(c.groups?.length || c.group);
  if (req.supports.some(noFaces) || (req.analysis.type !== "modal" && req.loads.some(noFaces))) return "cad.solve.needFaces";
  if (req.supports.some((s) => s.type === "displacement" && [s.ux, s.uy, s.uz].every((v) => v == null))) {
    return "cad.solve.needDisplacement";
  }
  if (req.analysis.type === "modal") return null;
  if (req.rotation && Math.hypot(...req.rotation.axis_direction) < 1e-12) return "cad.solve.needAxis";
  if (req.supports.length === 0) return "cad.solve.needSupport";
  const imposed = req.supports.some((s) => s.type === "displacement" && [s.ux, s.uy, s.uz].some((v) => v));
  if (!req.loads.length && !req.gravity && !req.rotation && !imposed) return "cad.solve.needLoad";
  return null;
}

export function useFemSolve(active: boolean, meshRunId: string | null, faceGroups: FemFaceGroup[] | null) {
  const [library, setLibrary] = useState<LibraryMaterial[]>([]);
  const [req, setReq] = useState<FemSolveRequest | null>(null);
  const [solvedRequest, setSolvedRequest] = useState<FemSolveRequest | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [run, setRun] = useState<FemRunStatus | null>(null);
  const [report, setReport] = useState<FemReport | null>(null);
  const [preview, setPreview] = useState<FemPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [runs, setRuns] = useState<FemRunStatus[]>([]);
  const [savedCases, setSavedCases] = useState<FemSavedCase[]>([]);
  const [selectedCase, setSelectedCase] = useState<FemSavedCase | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void listFemMaterials().then((m) => {
      if (!cancelled) setLibrary(m);
    });
    return () => {
      cancelled = true;
    };
  }, [active]);

  const follow = useCallback(async (id: string) => {
    const mine = ++seq.current;
    const stale = () => mine !== seq.current;
    for (;;) {
      const st = await getFemRun(id);
      if (stale()) return;
      setRun(st);
      if (st) setRuns((old) => [st, ...old.filter((r) => r.run_id !== st.run_id)]);
      if (!st || st.status === "running" || st.status === "queued") {
        if (!st) return;
        await sleep(POLL_MS);
        if (stale()) return;
        continue;
      }
      if (st.status !== "ok") return;
      const [rep, prev] = await Promise.all([getFemReport(id), getFemPreview(id)]);
      if (stale()) return;
      setReport(rep);
      setPreview(prev);
      return;
    }
  }, []);

  // Malla nueva ⇒ caso propuesto o la última corrida del solver sobre ella.
  const groupsKey = faceGroups ? faceGroups.map((g) => `${g.name}:${g.type}`).join("|") : null;
  useEffect(() => {
    if (!active || !meshRunId || groupsKey === null) return;
    const mine = ++seq.current;
    setReport(null);
    setPreview(null);
    setRun(null);
    setRunId(null);
    setError(null);
    setSolvedRequest(null);
    setSelectedCase(null);
    void (async () => {
      const [runs, cases] = await Promise.all([listFemRuns(100, meshRunId), listFemCases(meshRunId)]);
      if (mine !== seq.current) return;
      setRuns(runs ?? []);
      setSavedCases(cases ?? []);
      const last = runs?.find((r) => r.mesh?.mesh_run_id === meshRunId);
      if (last) {
        const saved = await getFemRequest(last.run_id);
        if (mine !== seq.current) return;
        setReq(saved ?? proposeRequest(meshRunId, faceGroups ?? []));
        setSolvedRequest(saved);
        setRunId(last.run_id);
        void follow(last.run_id);
      } else {
        setReq(proposeRequest(meshRunId, faceGroups ?? []));
      }
    })();
    // `groupsKey` resume `faceGroups`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, meshRunId, groupsKey, follow]);

  useEffect(() => () => {
    seq.current += 1;
  }, []);

  const solve = useCallback(async () => {
    if (!req) return;
    const mine = ++seq.current;
    setError(null);
    setReport(null);
    setPreview(null);
    let res: Awaited<ReturnType<typeof startFemSolve>>;
    let submitted = req;
    try {
      if (selectedCase) {
        const saved = JSON.stringify(req) === JSON.stringify(selectedCase.request) ? selectedCase
          : await saveFemCase(selectedCase.title, req, selectedCase);
        if (mine !== seq.current) return;
        submitted = saved.request;
        setSelectedCase(saved);
        setReq((current) => current === req ? saved.request : current);
        setSavedCases((old) => [saved, ...old.filter((c) => c.case_id !== saved.case_id)]);
        res = { run: await solveFemCase(saved) };
      } else if (runId && solvedRequest && JSON.stringify(req) === JSON.stringify(solvedRequest)) {
        res = { run: await replayFemRun(runId) };
      } else res = await startFemSolve(req);
    } catch (e) { if (mine === seq.current) setError(String(e)); return; }
    if (mine !== seq.current) return;
    if ("error" in res) {
      setError(res.error);
      return;
    }
    setRunId(res.run.run_id);
    setRun(res.run);
    setSolvedRequest(submitted);
    void follow(res.run.run_id);
  }, [req, follow, selectedCase, runId, solvedRequest]);

  const selectRun = useCallback(async (id: string) => {
    const mine = ++seq.current;
    setPreview(null); setReport(null); setSelectedCase(null); setError(null);
    const [saved, status] = await Promise.all([getFemRequest(id), getFemRun(id)]);
    if (mine !== seq.current || !saved) return;
    if (status?.case_id) {
      const archived = await getFemCase(status.case_id, status.case_revision);
      if (mine !== seq.current) return;
      setSelectedCase(archived);
    }
    setReq(saved); setSolvedRequest(saved); setRunId(id);
    void follow(id);
  }, [follow]);
  const loadCase = useCallback((saved: FemSavedCase) => {
    seq.current += 1;
    setSelectedCase(saved); setReq(saved.request);
  }, []);
  const selectCaseRevision = useCallback(async (revision: number) => {
    if (!selectedCase) return;
    const mine = ++seq.current;
    const saved = await getFemCase(selectedCase.case_id, revision);
    if (mine === seq.current && saved) { setSelectedCase(saved); setReq(saved.request); }
  }, [selectedCase]);
  const saveCase = useCallback(async (title: string, asNew = false): Promise<FemSavedCase | null> => {
    if (!req) return null;
    const mine = seq.current;
    try {
      const saved = await saveFemCase(title, req, asNew ? null : selectedCase);
      if (mine !== seq.current) return null;
      setSelectedCase(saved); setReq((current) => current === req ? saved.request : current);
      setSavedCases((old) => [saved, ...old.filter((c) => c.case_id !== saved.case_id)]);
      return saved;
    } catch (e) { if (mine === seq.current) setError(String(e)); return null; }
  }, [req, selectedCase]);

  const cancel = useCallback(async () => {
    if (!runId) return;
    try { await cancelFemRun(runId); } catch (e) { setError(String(e)); }
  }, [runId]);
  const modified = !!solvedRequest && JSON.stringify(req) !== JSON.stringify(solvedRequest);
  return { library, req, setReq, runId, run, report, preview, error, solve, cancel, modified, solvedRequest,
    runs, savedCases, selectedCase, loadCase, saveCase, selectRun, selectCaseRevision,
    running: run?.status === "running" || run?.status === "queued" };
}
