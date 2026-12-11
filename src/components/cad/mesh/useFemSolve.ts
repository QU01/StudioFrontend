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
  thermalFaces,
  CYLINDER_DIRECTIONS,
  DISPLACEMENT_KEYS,
  SYSTEM_ID_RE,
  fromWireRequest,
  isEigenType,
  loadSourceOf,
  normalizeSolveRequest,
  usesInlineLoads,
  displacementFamily,
  systemOf,
  xAxisIsDegenerate,
  type FemCoordinateSystem,
  type FemSupport,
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

/** Valores impuestos de un apoyo de desplazamiento según su sistema (globales, locales o cilíndricos). */
function componentsOf(s: FemSupport, systems: FemCoordinateSystem[]): (number | null | undefined)[] {
  return DISPLACEMENT_KEYS[displacementFamily(s, systems)].map((k) => s[k]);
}

/** Problemas de los sistemas de coordenadas y de los apoyos que los usan (clave i18n) o null. */
function systemsIssue(req: FemSolveRequest): string | null {
  const systems = req.coordinate_systems ?? [];
  const finite3 = (v: number[] | null | undefined) => !!v && v.length === 3 && v.every((x) => Number.isFinite(x));
  if (systems.some((c) => !SYSTEM_ID_RE.test(c.id)) || new Set(systems.map((c) => c.id)).size !== systems.length) return "cad.solve.systemIdInvalid";
  if (systems.some((c) => !finite3(c.origin) || !finite3(c.axis))) return "cad.solve.systemValue";
  if (systems.some((c) => Math.hypot(...c.axis) < 1e-12)) return "cad.solve.systemAxisZero";
  if (systems.some((c) => c.type === "cartesian" && c.x_axis && (!finite3(c.x_axis) || xAxisIsDegenerate(c.axis, c.x_axis)))) {
    return "cad.solve.systemXAxisParallel";
  }
  for (const s of req.supports) {
    if (s.type === "displacement" && s.system && !systemOf(s, systems)) return "cad.solve.needSystem";
    if (s.type !== "cylindrical") continue;
    if (s.system) {
      const cs = systemOf(s, systems);
      if (!cs) return "cad.solve.needSystem";
      if (cs.type !== "cylindrical") return "cad.solve.needCylindricalSystem";
    } else if (s.axis_origin || s.axis_direction) {
      if (!finite3(s.axis_origin) || !finite3(s.axis_direction)) return "cad.solve.cylAxisValue";
      if (Math.hypot(...(s.axis_direction as number[])) < 1e-12) return "cad.solve.cylAxisZero";
    }
    if (CYLINDER_DIRECTIONS.every((d) => s[d] === "free")) return "cad.solve.cylAllFree";
  }
  return null;
}

const finiteNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Problemas propios del modal pretensado, el Campbell y el pandeo (clave i18n) o null. */
function eigenSettingsIssue(req: FemSolveRequest): string | null {
  const an = req.analysis;
  if (!isEigenType(an.type)) return null;
  if (!Number.isInteger(an.modes) || an.modes < 1 || an.modes > 50) return "cad.solve.modesRange";
  if (an.eigen_tolerance != null && !(finiteNum(an.eigen_tolerance) && an.eigen_tolerance >= 1e-12 && an.eigen_tolerance <= 1e-1)) {
    return "cad.solve.eigenToleranceInvalid";
  }
  if (an.type === "modal" && loadSourceOf(an.prestress) === "run" && !an.prestress?.run_id) return "cad.solve.needPrestressRun";
  if (an.type === "buckling") {
    if (loadSourceOf(an.reference_load) === "run" && !an.reference_load?.run_id) return "cad.solve.needReferenceRun";
  }
  if (an.type !== "campbell") return null;
  const c = an.campbell;
  if (!c) return "cad.solve.campbellRpmInvalid";
  const rpm = c.rpm ?? [];
  if (rpm.length < 2 || rpm.length > 64 || !rpm.every((v) => finiteNum(v) && v >= 0 && v <= 1e6)
    || rpm.some((v, i) => i > 0 && v <= rpm[i - 1]) || rpm[rpm.length - 1] <= 0) return "cad.solve.campbellRpmInvalid";
  const orders = c.orders ?? [];
  if (orders.length < 1 || orders.length > 64 || !orders.every((n) => Number.isInteger(n) && n >= 1 && n <= 2000)) return "cad.solve.campbellOrdersInvalid";
  if (c.blade_count != null && !(Number.isInteger(c.blade_count) && c.blade_count >= 2 && c.blade_count <= 2000)) return "cad.solve.campbellBladesInvalid";
  if (c.operating_rpm != null && !(finiteNum(c.operating_rpm) && c.operating_rpm > 0 && c.operating_rpm >= rpm[0] && c.operating_rpm <= rpm[rpm.length - 1])) {
    return "cad.solve.campbellOperatingInvalid";
  }
  if (!(finiteNum(c.margin_pct) && c.margin_pct > 0 && c.margin_pct <= 100)) return "cad.solve.campbellMarginInvalid";
  if (!c.axis_direction || c.axis_direction.length !== 3 || !c.axis_direction.every(finiteNum) || Math.hypot(...c.axis_direction) < 1e-12) return "cad.solve.needAxis";
  if (!c.axis_origin || c.axis_origin.length !== 3 || !c.axis_origin.every(finiteNum)) return "cad.solve.needAxis";
  return null;
}

/** Motivo por el que el caso aún no se puede lanzar (clave i18n) o null. */
export function blockingIssue(req: FemSolveRequest): string | null {
  const noFaces = (c: { group?: string | null; groups?: string[] | null }) => !(c.groups?.length || c.group);
  const customMaterials = req.materials.flatMap((a) => (typeof a.material === "string" ? [] : [a.material]));
  if (req.analysis.type === "thermal") {
    const bcs = req.thermal_bcs ?? [];
    if (bcs.some(noFaces)) return "cad.solve.needFaces";
    if (!bcs.some((b) => b.type === "temperature" || b.type === "convection")) return "cad.solve.needThermalAnchor";
    const faces = bcs.filter((b) => b.type !== "adiabatic").flatMap(thermalFaces);
    if (new Set(faces).size !== faces.length) return "cad.solve.thermalDuplicateFace";
    const num = (v: number | null | undefined) => typeof v === "number" && Number.isFinite(v);
    if (bcs.some((b) => (b.type === "temperature" && !num(b.temperature)) || (b.type === "heat_flux" && !num(b.flux))
      || (b.type === "convection" && (!num(b.t_inf) || !num(b.h) || (b.h as number) <= 0)))) return "cad.solve.needThermalValue";
    const sources = req.heat_sources ?? [];
    if (sources.some((h) => !num(h.power_density))) return "cad.solve.needThermalValue";
    const named = sources.flatMap((h) => h.bodies);
    if (new Set(named).size !== named.length) return "cad.solve.thermalDuplicateSource";
    if (customMaterials.some((m) => !(typeof m.k === "number" && m.k > 0))) return "cad.solve.needMaterialK";
    return null;
  }
  const type = req.analysis.type;
  const inline = usesInlineLoads(req);
  if (req.supports.some(noFaces) || (inline && req.loads.some(noFaces))) return "cad.solve.needFaces";
  const systems = req.coordinate_systems ?? [];
  const systemIssue = systemsIssue(req);
  if (systemIssue) return systemIssue;
  if (req.supports.some((s) => s.type === "displacement" && componentsOf(s, systems).every((v) => v == null))) {
    return "cad.solve.needDisplacement";
  }
  const eigenIssue = eigenSettingsIssue(req);
  if (eigenIssue) return eigenIssue;
  // Modal sin pretensión, o con la de un estático ya resuelto / carga de referencia de un estático: sin estático propio.
  if (!inline) return null;
  if (req.rotation && Math.hypot(...req.rotation.axis_direction) < 1e-12) return "cad.solve.needAxis";
  if (req.supports.length === 0 && req.stabilization !== "auto") {
    return req.rotation || type === "campbell" ? "cad.solve.needSupportOrStabilize" : "cad.solve.needSupport";
  }
  const load = req.thermal_load;
  if (load) {
    const byRun = load.run_id !== null && load.run_id !== undefined;
    if (byRun ? !load.run_id : !Number.isFinite(load.temperature ?? NaN)) return "cad.solve.needThermalLoad";
    if (!Number.isFinite(load.reference_temperature)) return "cad.solve.needThermalLoad";
    if (customMaterials.some((m) => typeof m.alpha !== "number")) return "cad.solve.needMaterialAlpha";
  }
  // Un desplazamiento impuesto es carga sólo en un estático; la pretensión / referencia inline pide cargas propiamente dichas.
  const imposed = type === "static" && req.supports.some((s) => s.type === "displacement" && componentsOf(s, systems).some((v) => v));
  // El Campbell ya tiene su carga: el giro de cada velocidad.
  if (type !== "campbell" && !req.loads.length && !req.gravity && !req.rotation && !imposed && !load) return "cad.solve.needLoad";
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
        const wire = await getFemRequest(last.run_id);
        if (mine !== seq.current) return;
        const saved = wire ? fromWireRequest(wire) : null;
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
        // El caso guardado viaja en forma de cable (con las cargas dentro de `analysis` en pretensión, Campbell y pandeo).
        const unchanged = JSON.stringify(req) === JSON.stringify(selectedCase.request)
          || JSON.stringify(normalizeSolveRequest(req)) === JSON.stringify(selectedCase.request);
        const saved = unchanged ? selectedCase : await saveFemCase(selectedCase.title, req, selectedCase);
        if (mine !== seq.current) return;
        submitted = unchanged ? req : fromWireRequest(saved.request);
        setSelectedCase(saved);
        setReq((current) => current === req && !unchanged ? fromWireRequest(saved.request) : current);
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
    const [wire, status] = await Promise.all([getFemRequest(id), getFemRun(id)]);
    if (mine !== seq.current || !wire) return;
    const saved = fromWireRequest(wire);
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
    setSelectedCase(saved); setReq(fromWireRequest(saved.request));
  }, []);
  const selectCaseRevision = useCallback(async (revision: number) => {
    if (!selectedCase) return;
    const mine = ++seq.current;
    const saved = await getFemCase(selectedCase.case_id, revision);
    if (mine === seq.current && saved) { setSelectedCase(saved); setReq(fromWireRequest(saved.request)); }
  }, [selectedCase]);
  const saveCase = useCallback(async (title: string, asNew = false): Promise<FemSavedCase | null> => {
    if (!req) return null;
    const mine = seq.current;
    try {
      const saved = await saveFemCase(title, req, asNew ? null : selectedCase);
      if (mine !== seq.current) return null;
      setSelectedCase(saved); setReq((current) => current === req ? fromWireRequest(saved.request) : current);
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
