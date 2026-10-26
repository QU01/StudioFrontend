"use client";

import { useEffect, useRef, useState } from "react";
import { diagnosticApi, diagnosticPath, queryString, type DiagnosticEntity, type MeshComparison, type RefinementProposal } from "@/lib/cfdDiagnostics";
import { startNativeSolve, type CfdNativeRequest, type NativeRunStatus } from "@/lib/cfdNative";
import { getCadRun } from "@/lib/cadGenerators";
import { useCadNavigation } from "@/stores/cadNavigation";
import { useT } from "@/lib/i18n";
import type { CfdDiagnosticsState } from "./useCfdDiagnostics";
import { Block, Note, button, fmt, mono, small } from "./cfdUi";

export function CfdDiagnosticsPanel({ runId, state }: { runId: string; state: CfdDiagnosticsState }) {
  const t = useT();
  const label = (k: string) => t(`cad.cfd.diagnostics.${k}`);
  const { data, entity, query, setQuery, activate } = state;
  useEffect(() => { activate(); }, [activate]);
  const patch = (key: string, value: string | number | undefined) => setQuery((q) => ({ ...q, offset: 0, [key]: value }));
  return <div className="flex flex-col gap-3" data-testid="cfd-diagnostics">
    <Block title={label("ledger")}>
      {state.error ? <Note tone="error">{state.error}</Note> : null}
      {!data ? <p style={mono(11)}>{label("loading")}</p> : <>
        <p style={mono(10)}>{data.rules.version} · {data.mesh.policy.version}<br />{label("generation")}: {data.generation.slice(0, 16)}</p>
        <div className="grid grid-cols-2 gap-2">
          <label>{label("field")}<select aria-label={label("field")} style={small} value={query.field ?? ""} onChange={(e) => patch("field", e.target.value)}><option value="">{label("all")}</option>
            {[...new Set(data.fields.map((f) => f.field))].map((f) => <option key={f}>{f}</option>)}</select></label>
          <label>{label("association")}<select aria-label={label("association")} style={small} value={query.association ?? ""} onChange={(e) => patch("association", e.target.value)}><option value="">{label("all")}</option><option>cell</option><option>boundary_face</option></select></label>
          <label>{label("zone")}<input aria-label={label("zone")} style={small} value={query.zone ?? ""} onChange={(e) => patch("zone", e.target.value)} /></label>
          <label>{label("rule")}<select aria-label={label("rule")} style={small} value={query.rule ?? ""} onChange={(e) => patch("rule", e.target.value)}>
            <option value="">{label("all")}</option>{[["nonfinite", "finite"], ["positive", "positive"], ["nonnegative", "nonnegative"], ["wall_traction_nonpositive", "wall"], ["sa_yplus", "yplus"], ["quality_fail", "quality"], ["quality_warn", "quality"], ["below", "below"]].map(([v, k]) => <option key={v} value={v}>{label(k)}{v.startsWith("quality_") ? ` (${v})` : ""}</option>)}
          </select></label>
          {query.rule === "below" ? <label>{label("threshold")}<input type="number" aria-label={label("threshold")} style={small} value={query.threshold ?? ""} onChange={(e) => patch("threshold", e.target.value === "" ? undefined : Number(e.target.value))} /></label> : null}
        </div>
        <p>{t("cad.cfd.diagnostics.total", { n: data.total })}</p>
        <div className="flex flex-wrap gap-2" style={mono(10)}>{Object.entries(data.groups).map(([zone, count]) => <button key={zone} style={button(false)} onClick={() => patch("zone", zone === "volume" ? "" : zone)}>{zone}: {count}</button>)}</div>
        <div className="overflow-auto" style={{ maxHeight: 260 }}><table style={mono(10)}><thead><tr><th>{label("field")}</th><th>{label("rule")}</th><th>{label("cell")} / {label("face")}</th><th>{label("zone")}</th><th>{label("value")}</th></tr></thead>
          <tbody>{data.anomalies.map((a, i) => <tr key={`${a.field}:${a.component}:${a.rule}:${a.entity_id}:${i}`}>
            <td>{a.field}{a.component ? `.${a.component}` : ""}</td><td>{a.rule}</td><td><button style={button(entity?.cell_id === a.cell_id)} onClick={() => void state.select(a.face_id ?? a.cell_id, a.face_id !== null)}>{a.cell_id} / {a.face_id ?? "—"}</button></td><td>{a.zone ?? "—"}</td><td>{fmt(a.value, 5)}</td>
          </tr>)}</tbody></table></div>
        {!data.total ? <p>{label("empty")}</p> : null}
        <div className="flex gap-2"><button style={button(false)} disabled={!data.offset} onClick={() => setQuery((q) => ({ ...q, offset: Math.max(0, data.offset - data.limit) }))}>{label("previous")}</button><button style={button(false)} disabled={data.offset + data.limit >= data.total} onClick={() => setQuery((q) => ({ ...q, offset: data.offset + data.limit }))}>{label("next")}</button></div>
        <details><summary>{label("fields")}</summary><div className="overflow-auto"><table style={mono(10)}><thead><tr><th>{label("field")}</th><th>{label("minMax")}</th><th>{label("nonfinite")}</th><th>{label("undefined")}</th><th>{label("violations")}</th></tr></thead><tbody>
          {data.fields.map((f) => <tr key={`${f.field}:${f.component}`}><td>{f.field}{f.component ? `.${f.component}` : ""} ({f.unit})</td><td>{fmt(f.min, 5)} / {fmt(f.max, 5)}</td><td>{f.nonfinite}</td><td>{f.undefined}</td><td>{Object.entries(f.violations).map(([k, n]) => `${k}: ${n}`).join(" · ")}</td></tr>)}
        </tbody></table></div></details>
        <details><summary>{label("policies")}</summary><pre className="overflow-auto text-xs">{JSON.stringify({ admissibility: data.rules, mesh: data.mesh.policy }, null, 2)}</pre></details>
        <Note tone="info">{label("historical")}</Note>
      </>}
    </Block>
    {data ? <Block title={label("aspects")}><dl style={mono(11)}>{(["orientation", "closure", "volumes", "transitions", "layers"] as const).map((k) => <div key={k}><dt>{label(k)}</dt><dd>{k === "layers" ? data.mesh.layers.quality_status ?? data.mesh.layers.status : data.mesh[k].status}{k !== "layers" ? ` · ${label("failed")}: ${data.mesh[k].failed} / ${data.mesh[k].warnings}` : ""}</dd></div>)}</dl>
      <p style={mono(11)}>{label("thickness")}: {fmt(data.mesh.layers.requested_thickness, 4)} / {fmt(data.mesh.layers.achieved_thickness_min, 4)}</p>
      <details><summary>{label("quality")}</summary><pre className="overflow-auto text-xs">{JSON.stringify(data.mesh.distribution, null, 2)}</pre></details>
    </Block> : null}
    {entity ? <Block title={label("selected")}><p style={mono(11)}>{label("cell")}: {entity.cell_id} · {label("adjacent")}: {entity.neighbours.join(", ")}</p>
      <p style={mono(10)}>{label("boundaryFaces")}: {entity.boundary_faces.map((f) => `${f.face_id} (${f.zone})`).join(", ") || "—"}</p>
      <p style={mono(11)}>{label("cad")}: {entity.cad.domain_faces.join(", ") || label("unavailable")}</p>
      <p className="break-all" style={mono(10)}>{entity.cad.geometry?.path ?? entity.cad.geometry?.cad_invocation_id}</p>
      <pre style={mono(10)}>{JSON.stringify(entity.quality, null, 2)}</pre>
      <button style={button(false)} onClick={state.clear}>{label("clear")}</button>
      <Refinement key={`${runId}:${entity.generation}:${entity.cell_id}`} runId={runId} entity={entity} />
    </Block> : null}
  </div>;
}

function Refinement({ runId, entity }: { runId: string; entity: DiagnosticEntity }) {
  const t = useT();
  const label = (k: string) => t(`cad.cfd.diagnostics.${k}`);
  const [factor, setFactor] = useState(0.5);
  const [proposal, setProposal] = useState<RefinementProposal | null>(null);
  const [meshId, setMeshId] = useState<string | null>(null);
  const [solverId, setSolverId] = useState<string | null>(null);
  const [comparison, setComparison] = useState<MeshComparison | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    const ctrl = new AbortController();
    void diagnosticApi<RefinementProposal[]>(`${diagnosticPath(runId)}/refinement-proposals`, ctrl.signal).then((proposals) => {
      if (ctrl.signal.aborted) return;
      const saved = proposals.find((p) => p.generation === entity.generation && p.cell_id === entity.cell_id);
      if (saved) {
        setProposal(saved);
        if (saved.runs?.[0]) { setMeshId(saved.runs[0].mesh_run_id); setSolverId(saved.runs[0].solver_run_id); }
      }
    }).catch((e) => { if (!ctrl.signal.aborted) setError(String(e)); });
    return () => ctrl.abort();
  }, [runId, entity.generation, entity.cell_id]);
  const action = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { if (alive.current) setError(String(e)); }
    finally { if (alive.current) setBusy(false); }
  };
  useEffect(() => {
    if (!meshId) return;
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await diagnosticApi<MeshComparison>(`${diagnosticPath(runId)}/mesh-comparison?${queryString({ mesh_run_id: meshId, solver_run_id: solverId ?? undefined })}`, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setComparison(result);
        const status = await diagnosticApi<{ status: string; error?: { message?: string } }>(solverId ? diagnosticPath(solverId) : `/api/meshing/runs/${meshId}`, ctrl.signal);
        if (ctrl.signal.aborted) return;
        if (["error", "cancelled", "interrupted"].includes(status.status)) { setError(status.error?.message ?? status.status); return; }
        if (result.status === "awaiting_mesh" || solverId && result.status !== "measured") timer = setTimeout(poll, 2000);
      } catch (e) { if (!ctrl.signal.aborted) setError(String(e)); }
    };
    void poll();
    return () => { ctrl.abort(); clearTimeout(timer); };
  }, [runId, meshId, solverId]);
  return <div className="mt-3 flex flex-col gap-2" data-testid="cfd-refinement">
    <label>{label("factor")} <input type="number" min={0.05} max={0.95} step={0.05} value={factor} style={small} onChange={(e) => { setFactor(Number(e.target.value)); setProposal(null); }} /></label>
    <button style={button(false)} disabled={busy || !!meshId || !(factor > 0 && factor < 1)} onClick={() => void action(async () => {
      const p = await diagnosticApi<RefinementProposal>(`${diagnosticPath(runId)}/refinement-proposals`, undefined, { generation: entity.generation, cell_id: entity.cell_id, factor });
      if (alive.current) setProposal(p);
    })}>{label("refine")}</button>
    {proposal ? <details open><summary>{label("proposal")}</summary><pre className="overflow-auto text-xs">{JSON.stringify(proposal.request.sizing.refinement_boxes, null, 2)}</pre>
      <button style={button(false)} disabled={busy || !!meshId} onClick={() => void action(async () => {
        const run = await diagnosticApi<{ run_id: string }>(`${diagnosticPath(runId)}/refinement-proposals/${proposal.proposal_id}/run`, undefined, {});
        if (alive.current) setMeshId(run.run_id);
      })}>{label("mesh")}</button>
    </details> : null}
    {meshId ? <>
      <p style={mono(10)}>{meshId} · {solverId ?? label("waiting")}</p>
      <button style={button(false)} onClick={() => useCadNavigation.getState().openInCad({ kind: "mesh", runId: meshId, ...(solverId ? { solveRunId: solverId } : {}) })}>{label("openMesh")}</button>
      <button style={button(false)} disabled={busy || !comparison?.after_quality || !!solverId} onClick={() => void action(async () => {
        const original = await diagnosticApi<CfdNativeRequest>(`${diagnosticPath(runId)}/request`);
        const response = await startNativeSolve({ ...original, mesh_run_id: meshId });
        if ("error" in response) throw new Error(response.error);
        if (alive.current) setSolverId((response.run as NativeRunStatus).run_id);
      })}>{label("solve")}</button>
    </> : null}
    {entity.cad.geometry?.cad_invocation_id ? <button style={button(false)} onClick={() => void action(async () => {
      const run = await getCadRun(entity.cad.geometry!.cad_invocation_id!);
      if (run?.draft_id) useCadNavigation.getState().openInCad({ kind: "draft", draftId: run.draft_id });
      else throw new Error(label("unavailable"));
    })}>{label("source")}</button> : null}
    {comparison ? <details open><summary>{label("beforeAfter")}</summary><p>{label(comparison.status === "measured" ? "measured" : "waiting")}</p>
      {comparison.comparable_solver === false ? <Note tone="warn">{label("solverChanged")}</Note> : null}
      {comparison.quality_changes ? <table style={mono(10)}><thead><tr><th>{label("quality")}</th><th>{label("before")}</th><th>{label("after")}</th></tr></thead><tbody>{Object.entries(comparison.quality_changes).map(([name, stats]) => <tr key={name}><td>{name}</td><td>{fmt(stats.before.min, 4)} / {fmt(stats.before.max, 4)}</td><td>{fmt(stats.after.min, 4)} / {fmt(stats.after.max, 4)}</td></tr>)}</tbody></table> : null}
      <pre className="overflow-auto text-xs" style={{ maxHeight: 300 }}>{JSON.stringify(comparison, null, 2)}</pre></details> : null}
    <Note tone="info">{label("original")}</Note>
    {error ? <Note tone="error">{error}</Note> : null}
  </div>;
}
