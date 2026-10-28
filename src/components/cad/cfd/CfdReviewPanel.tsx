"use client";
import { useEffect, useState } from "react";
import { useLocale, useT } from "@/lib/i18n";
import { buildNativeRequest } from "@/lib/cfdNative";
import { analysisApi } from "@/lib/cfdAnalysis";
import type { CfdSolveStage } from "./CfdSolveStage";
import { Block, Note, button, hint } from "./cfdUi";

export function CfdReviewPanel({ stage, onLaunched }: { stage: CfdSolveStage; onLaunched: () => void }) {
  const { locale } = useLocale();
  const t = useT();
  const tr = (es: string, en: string) => locale === "es" ? es : en;
  const { native, input } = stage;
  const request = JSON.stringify(buildNativeRequest(native.form, input.meshRunId!, native.mesh!.zones, input.direction, native.mesh!.cell_zones ?? []));
  const [checked, setChecked] = useState<{ key: string; result: { warnings: { code: string; message: string }[]; estimated_bytes: number; cells?: number } } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const c = new AbortController();
    void analysisApi<{ warnings: { code: string; message: string }[]; estimated_bytes: number; cells?: number }>("/review", JSON.parse(request), c.signal)
      .then(result => { if (!c.signal.aborted) setChecked({ key: request, result }); })
      .catch(e => { if (!c.signal.aborted) setError(String(e)); });
    return () => c.abort();
  }, [request]);
  return <Block title={tr("Revisión del caso", "Case review")}>
    <span style={hint}>{tr("Revisa la petición efectiva antes de lanzar el cálculo.", "Review the effective request before launching the solver.")}</span>
    {native.form.rotation ? <span style={hint} data-testid="cfd-rotation-summary">
      {t("cad.cfd.rotation.summary", { mode: t(`cad.cfd.rotation.mode_${native.form.rotation.mode}`), rpm: native.form.rotation.rpm, axis: `(${native.form.rotation.axis.join(", ")})` })}
      {` · ${native.form.rotation.rotorZones.join(", ")}`}
      {native.form.rotation.mode === "mrf" ? ` · ${native.form.rotation.rotatingCellZones.join(", ")}` : ""}
    </span> : null}
    {(native.form.periodic ?? []).map(p => <span key={p.id} style={hint} data-testid="cfd-periodic-summary">
      {t("cad.cfd.periodic.summary", { id: p.id, a: p.zones[0], b: p.zones[1], angle: p.angle_deg, n: 360 / Math.abs(p.angle_deg) })}
    </span>)}
    <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap text-[11px]" data-testid="cfd-case-review">{JSON.stringify(JSON.parse(request), null, 2)}</pre>
    {checked?.key === request && <><span style={hint}>{checked.result.cells} {tr("celdas", "cells")} · {Math.round(checked.result.estimated_bytes / 1024 ** 2)} MiB</span>{checked.result.warnings.map((w, i) => <Note key={i} tone="warn">{w.message}</Note>)}</>}
    {(error || native.error) && <Note tone="error">{error || native.error}</Note>}
    <button type="button" style={button(false)} onClick={() => stage.setReviewing(false)}>{tr("Volver a editar", "Back to editing")}</button>
    <button type="button" style={button(true)} disabled={native.starting || checked?.key !== request} onClick={() => void native.start(input.direction).then(ok => { if (ok) onLaunched(); })} data-testid="cfd-launch-reviewed">{tr("Lanzar cálculo", "Launch solver")}</button>
  </Block>;
}
