"use client";
import { useEffect, useState } from "react";
import { useLocale } from "@/lib/i18n";
import { analysisApi, downloadAnalysisFile, type RegistryEntry, type StudyDoc, type StudyMember } from "@/lib/cfdAnalysis";
import { openInCad } from "@/stores/cadNavigation";
import type { ViewDoc } from "@/lib/cfdView";
import { CfdGridStudy } from "./CfdGridStudy";
let followedHash = "";

export function openStudyMember(member: StudyMember) {
  if (!member.mesh_run_id) return;
  openInCad({ kind: "mesh", runId: member.mesh_run_id, solveRunId: member.run_id, solveEngine: member.engine,
    solveViewId: member.view_id ?? undefined, solveViewSnapshot: member.view as ViewDoc | undefined,
    solveAnalysisId: member.analysis_id ?? undefined });
}

export function CfdStudyBrowser() {
  const { locale } = useLocale();
  const tr = (es: string, en: string) => locale === "es" ? es : en;
  const [query, setQuery] = useState("");
  const [docs, setDocs] = useState<StudyDoc[]>([]);
  const [error, setError] = useState("");
  const search = async () => {
    try { setDocs(await analysisApi<StudyDoc[]>(`/studies?q=${encodeURIComponent(query)}`)); setError(""); }
    catch (e) { setError(String(e)); }
  };
  useEffect(() => {
    const c = new AbortController();
    void analysisApi<StudyDoc[]>("/studies", undefined, c.signal).then(d => { if (!c.signal.aborted) setDocs(d); }).catch(e => { if (!c.signal.aborted) setError(String(e)); });
    const follow = async () => {
      if (followedHash === location.hash) return;
      const params = new URLSearchParams(location.hash.slice(1));
      const studyId = params.get("cfd-study"), runId = params.get("cfd-run");
      if (!studyId && !runId) return;
      followedHash = location.hash;
      try {
        if (studyId && /^s-[0-9a-f]{12}$/.test(studyId)) {
          const doc = await analysisApi<StudyDoc>(`/studies/${studyId}`, undefined, c.signal);
          if (!c.signal.aborted) { setDocs([doc]); setQuery(doc.title); if (doc.members[0]) openStudyMember(doc.members[0]); }
        } else if (runId && /^(cn|cfd)-[0-9a-f]{12}$/.test(runId)) {
          const runs = await analysisApi<RegistryEntry[]>("/registry?limit=500", undefined, c.signal);
          const run = runs.find(r => r.run_id === runId && r.engine !== "multall");
          if (!c.signal.aborted && run) openStudyMember({ ...run, engine: run.engine as "quasar" | "fluent", condition: "", view_id: params.get("cfd-view") });
        }
      } catch (e) { if (!c.signal.aborted) setError(String(e)); }
    };
    void follow(); window.addEventListener("hashchange", follow);
    return () => { c.abort(); window.removeEventListener("hashchange", follow); };
  }, []);
  return <section className="flex flex-col gap-2 text-xs" data-testid="cfd-study-browser">
    <strong>{tr("Estudios CFD", "CFD studies")}</strong>
    <div className="flex gap-2"><input aria-label={tr("Buscar estudio por nombre", "Search studies by name")} placeholder={tr("Nombre del estudio…", "Study name…")} value={query} onChange={e => setQuery(e.target.value)} className="min-w-0 flex-1 rounded border border-[var(--surface-3)] p-2" /><button type="button" onClick={() => void search()}>{tr("Buscar", "Search")}</button></div>
    {error && <p role="alert">{error}</p>}
    {docs.map(s => <article key={s.study_id} className="rounded border border-[var(--surface-3)] p-2">
      <a href={`#cfd-study=${s.study_id}`} className="text-[var(--electric)]">{s.title}</a>
      {s.members.map(m => <button type="button" key={`${m.engine}:${m.run_id}`} className="block p-1 text-left" onClick={() => openStudyMember(m)}>{m.condition || m.run_id} · {m.mesh_run_id} · {m.view_id ?? "—"}</button>)}
      <button type="button" onClick={() => void downloadAnalysisFile(`/studies/${s.study_id}/download`, `${s.study_id}.zip`).catch(e => setError(String(e)))}>{tr("Exportar paquete", "Export package")}</button>
      <CfdGridStudy runIds={s.members.filter(m => m.engine === "quasar").map(m => m.run_id)} />
    </article>)}
  </section>;
}
