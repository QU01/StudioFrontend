"use client";

// Vista MDAO del CAD, interfaz manual: de la pregunta al resultado sin pasar por QUO. Aquí sólo se decide qué página se ve;
// los sistemas tienen su propio espacio de trabajo y se abre allí.

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { useT } from "@/lib/i18n";
import { getStudies, type StudyKind, type StudyList, type StudyRow } from "@/lib/mdaoStudies";
import { dispatchAgentEvent } from "@/lib/agent-events";
import { openInSystems } from "@/stores/systemsNavigation";
import { BUTTON, ghostStyle } from "./parts";
import { ScenarioPanel } from "./ScenarioPanel";
import { HomePage } from "./study/HomePage";
import { SensPage } from "./study/SensPage";
import { AeroStudy, ShapeStudy, type StudyPageProps } from "./study/StudyPage";
import { FOCUS, SANS, Title } from "./study/ui";

export interface MdaoPanelProps {
  active: boolean;
  cfdRunId?: string;
  meshRunId?: string;
}

export interface MdaoTarget {
  cfdRunId?: string;
  meshRunId?: string;
}

type Page = { kind: "home" } | ({ kind: Exclude<StudyKind, "system"> } & Pick<StudyPageProps, "jobId" | "cfdRunId" | "meshRunId">);

export function MdaoWorkspace({ active, target, onBack }: { active: boolean; target: MdaoTarget; onBack: () => void }) {
  const t = useT();
  // Desde una malla o una corrida del estudio se va derecho a acoplarla.
  const [page, setPage] = useState<Page>(target.cfdRunId || target.meshRunId ? { kind: "aero", ...target } : { kind: "home" });
  const [list, setList] = useState<StudyList | null | "error">(null);
  const load = useCallback(async () => setList((await getStudies()) ?? "error"), []);
  const home = page.kind === "home";
  useEffect(() => {
    if (!active || !home) return;
    void Promise.resolve().then(load);
    const id = setInterval(() => void load(), 8000);
    return () => clearInterval(id);
  }, [active, home, load]);

  const go = (kind: StudyKind, more: Omit<Page & object, "kind"> = {}) => (kind === "system" ? dispatchAgentEvent("switchView", { view: "systems" }) : setPage({ kind, ...more }));
  const open = (row: StudyRow) => {
    if (row.kind === "system") openInSystems({ kind: "workspace", name: String(row.data.name), version: String(row.data.version), tab: "campaigns" });
    else if (row.kind === "sens") setPage({ kind: "sens", jobId: row.id, meshRunId: String(row.data.source) });
    else setPage({ kind: row.kind, jobId: row.id });
  };
  const study: Omit<StudyPageProps, "jobId" | "cfdRunId" | "meshRunId"> = {
    active, onHome: () => setPage({ kind: "home" }), onAero: () => setPage({ kind: "aero" }), onScenario: () => setPage({ kind: "scenario" }),
    onSens: (loop) => setPage({ kind: "sens", meshRunId: loop ?? undefined }), onShape: (job) => setPage({ kind: "shape", meshRunId: job }),
  };
  const key = page.kind === "home" ? "home" : `${page.kind}:${page.jobId ?? ""}:${page.cfdRunId ?? ""}:${page.meshRunId ?? ""}`;

  return (
    <div className="flex h-full flex-col overflow-y-auto" data-testid="mdao-workspace" style={{ background: "var(--surface-0)" }}>
      <header className="flex flex-wrap items-center gap-3 px-5 py-3" style={{ borderBottom: "1px solid rgba(255,255,255,0.09)" }}>
        <button type="button" onClick={onBack} className={BUTTON} style={ghostStyle}><ArrowLeft size={14} aria-hidden="true" />{t("mdao.back")}</button>
        <nav className="flex flex-wrap items-center gap-2.5" style={{ fontFamily: SANS, fontSize: "14px", color: "var(--ink-primary)" }}>
          <button type="button" aria-current={home ? "page" : undefined} onClick={() => setPage({ kind: "home" })} className={FOCUS} style={{ fontFamily: "var(--quasar-font-display)", fontSize: "15px", fontWeight: 600 }}>MDAO</button>
          {home ? null : <><span aria-hidden="true" style={{ color: "#94A6B1" }}>/</span><span style={{ fontWeight: 500 }}>{t(`mdao.study.q.${page.kind}.name`)}</span></>}
        </nav>
      </header>
      <div className="p-4">
        {page.kind === "home" ? <HomePage list={list} onAsk={(kind) => go(kind)} onOpen={open} onRetry={() => void load()} /> : null}
        {page.kind === "aero" ? <AeroStudy key={key} {...study} {...page} /> : null}
        {page.kind === "shape" ? <ShapeStudy key={key} {...study} {...page} /> : null}
        {page.kind === "sens" ? <SensPage key={key} active={active} sourceId={page.meshRunId} jobId={page.jobId} onHome={study.onHome} onCheck={(cfd) => setPage({ kind: "aero", cfdRunId: cfd ?? undefined })} /> : null}
        {page.kind === "scenario" ? <div className="flex flex-col gap-4 px-2 py-2"><Title hint={t("mdao.study.q.scenario.what")}>{t("mdao.study.q.scenario.name")}</Title><ScenarioPanel key={key} active={active} jobId={page.jobId} /></div> : null}
      </div>
    </div>
  );
}
