"use client";

// FluentSolvePanel — caso `cfd-solve/1.0` sobre la malla CFD abierta y su ejecución en Ansys Fluent.
//
// Columna izquierda de MeshStudio cuando la corrida de mallado exportó `fluent`: versión de Fluent
// detectada (la del usuario, «trae tu propio Ansys»), modelo viscoso, fluido (densidad constante o
// gas ideal), velocidad y dirección, tratamiento del far-field, iteraciones, núcleos y valores de
// referencia. Mientras corre enseña la etapa, la iteración y los últimos residuales; «Detener»
// cierra el worker y Fluent.

import { Loader2, Square, Wind } from "lucide-react";
import {
  FARFIELD_TREATMENTS,
  FLUENT_MODELS,
  type CfdSolveRequest,
  type FarfieldTreatment,
} from "@/lib/cfdSolve";
import { Badge, Notice, ProgressBar, labelStyle, monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { Field, NumberInput, Toggle, smallInput } from "./MeshSetupForm";
import type { FluentSolveState } from "./useFluentSolve";

const ACCENT = "#22D3EE";
const hintStyle = { ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 } as const;

export interface FluentSolvePanelProps {
  fluent: FluentSolveState;
  meshMode: "internal" | "external";
  flowDirection: string;
  onShowResults: () => void;
}

function fmtRes(v: number) {
  return v.toExponential(2);
}

export function FluentSolvePanel({ fluent, meshMode, flowDirection, onShowResults }: FluentSolvePanelProps) {
  const t = useT();
  const { avail, req, run, running } = fluent;
  if (!req) return null;
  const set = (patch: Partial<CfdSolveRequest>) => fluent.setReq({ ...req, ...patch });
  const setFluid = (patch: Partial<CfdSolveRequest["fluid"]>) => set({ fluid: { ...req.fluid, ...patch } });
  const installs = (avail?.installations ?? []).filter((i) => i.supported);
  const install = installs.find((i) => i.version === (req.fluent_version ?? avail?.default_version)) ?? installs[0];
  const maxProc = install?.max_processors ?? 64;
  const ideal = req.fluid.density_model === "ideal-gas";
  const external = meshMode === "external";
  const unavailable = avail !== null && !avail.available;
  const progress = run?.status === "running" ? run.progress : undefined;
  const blocked = !avail?.available || running || (req.farfield === "pressure-far-field" && !ideal) || req.processors > maxProc;
  const dirText = req.direction ? req.direction.map((c) => +c.toFixed(4)).join(", ") : "";

  return (
    <section className="flex flex-col gap-3 rounded-xl p-3" style={{ background: "var(--surface-1)", border: `1px solid ${ACCENT}55` }}>
      <div className="flex items-center gap-2">
        <Wind size={14} color={ACCENT} aria-hidden="true" />
        <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t("cad.fluent.title")}</span>
        <span className="flex-1" />
        {install ? <Badge tone="dim">{`Fluent ${install.version}${install.student ? " Student" : ""}`}</Badge> : null}
      </div>

      {unavailable ? (
        <Notice tone="err">
          {t("cad.fluent.unavailable", { reason: avail?.reason ?? "—" })}
          {avail?.python ? "" : `\n${avail?.remedy ?? ""}`}
        </Notice>
      ) : null}
      {install?.student ? <span style={hintStyle}>{t("cad.fluent.studentNote")}</span> : null}

      {installs.length > 1 ? (
        <Field label={t("cad.fluent.version")}>
          <select value={req.fluent_version ?? ""} disabled={running} onChange={(e) => set({ fluent_version: e.target.value || null })} style={smallInput}>
            <option value="">{t("cad.fluent.versionAuto", { v: avail?.default_version ?? "—" })}</option>
            {installs.map((i) => <option key={i.version} value={i.version}>{i.version}</option>)}
          </select>
        </Field>
      ) : null}

      <Field label={t("cad.fluent.model")}>
        <div className="flex flex-wrap gap-1.5">
          {FLUENT_MODELS.map((m) => (
            <Toggle key={m} on={req.model === m} disabled={running} onClick={() => set({ model: m })}>{t(`cad.fluent.model_${m}`)}</Toggle>
          ))}
        </div>
      </Field>

      <Field label={t("cad.fluent.fluid")}>
        <div className="flex flex-wrap gap-1.5">
          {(["constant", "ideal-gas"] as const).map((d) => (
            <Toggle
              key={d}
              on={req.fluid.density_model === d}
              disabled={running}
              onClick={() => {
                // Al volver a incompresible, el far-field de presión deja de ser válido.
                const farfield = d === "constant" && req.farfield === "pressure-far-field" ? "symmetry" : req.farfield;
                fluent.setReq({ ...req, farfield, fluid: { ...req.fluid, density_model: d } });
              }}
            >
              {t(`cad.fluent.density_${d}`)}
            </Toggle>
          ))}
        </div>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        {ideal ? (
          <>
            <Field label={t("cad.fluent.temperature")}>
              <NumberInput value={req.fluid.temperature} disabled={running} onChange={(v) => setFluid({ temperature: v ?? 288.15 })} />
            </Field>
            <Field label={t("cad.fluent.pressure")}>
              <NumberInput value={req.fluid.pressure} disabled={running} onChange={(v) => setFluid({ pressure: v ?? 101325 })} />
            </Field>
          </>
        ) : (
          <Field label={t("cad.fluent.density")}>
            <NumberInput value={req.fluid.density} disabled={running} onChange={(v) => setFluid({ density: v ?? 1.225 })} />
          </Field>
        )}
        <Field label={t("cad.fluent.viscosity")}>
          <NumberInput value={req.fluid.viscosity} disabled={running} onChange={(v) => setFluid({ viscosity: v ?? 1.789e-5 })} />
        </Field>
        <Field label={t("cad.fluent.velocity")}>
          <NumberInput value={req.velocity} disabled={running} onChange={(v) => set({ velocity: v ?? 1 })} />
        </Field>
        {external ? (
          <Field label={t("cad.fluent.direction")} hint={t("cad.fluent.directionHint")}>
            <input
              defaultValue={dirText}
              key={dirText}
              disabled={running}
              placeholder={t("cad.fluent.directionAuto", { dir: flowDirection })}
              onBlur={(e) => {
                const nums = e.target.value.split(/[\s,;]+/).filter(Boolean).map(Number);
                set({ direction: nums.length === 3 && nums.every(Number.isFinite) ? [nums[0], nums[1], nums[2]] : null });
              }}
              style={smallInput}
            />
          </Field>
        ) : null}
      </div>

      {external ? (
        <Field label={t("cad.fluent.farfield")}>
          <select value={req.farfield} disabled={running} onChange={(e) => set({ farfield: e.target.value as FarfieldTreatment })} style={smallInput}>
            {FARFIELD_TREATMENTS.map((f) => (
              <option key={f} value={f} disabled={f === "pressure-far-field" && !ideal}>{t(`cad.fluent.farfield_${f}`)}</option>
            ))}
          </select>
        </Field>
      ) : (
        <span style={hintStyle}>{t("cad.fluent.internalHint")}</span>
      )}

      <div className="grid grid-cols-3 gap-2">
        <Field label={t("cad.fluent.iterations")}>
          <NumberInput value={req.iterations} disabled={running} onChange={(v) => set({ iterations: Math.max(1, Math.round(v ?? 200)) })} />
        </Field>
        <Field label={t("cad.fluent.criterion")}>
          <NumberInput value={req.residual_criterion} disabled={running} onChange={(v) => set({ residual_criterion: v ?? 1e-4 })} />
        </Field>
        <Field label={t("cad.fluent.processors", { max: maxProc })}>
          <NumberInput value={req.processors} disabled={running} onChange={(v) => set({ processors: Math.max(1, Math.round(v ?? 2)) })} />
        </Field>
        <Field label={t("cad.fluent.refArea")} hint={t("cad.fluent.refAreaHint")}>
          <NumberInput value={req.reference.area} placeholder={t("cad.fluent.auto")} disabled={running}
            onChange={(v) => set({ reference: { ...req.reference, area: v } })} />
        </Field>
        <Field label={t("cad.fluent.refLength")}>
          <NumberInput value={req.reference.length} placeholder={t("cad.fluent.auto")} disabled={running}
            onChange={(v) => set({ reference: { ...req.reference, length: v } })} />
        </Field>
      </div>
      {req.processors > maxProc ? <span style={hintStyle}>{t("cad.fluent.tooManyProcessors", { max: maxProc })}</span> : null}

      <button
        type="button"
        onClick={() => void fluent.solve()}
        disabled={blocked}
        className="inline-flex h-9 items-center justify-center gap-2 rounded-md px-3 disabled:opacity-50"
        style={{ ...monoStyle, fontSize: "12.5px", fontWeight: 600, color: "var(--surface-0)", background: ACCENT, border: `1px solid ${ACCENT}` }}
      >
        {running ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Wind size={14} aria-hidden="true" />}
        {t("cad.fluent.solve")}
      </button>

      {running && run ? (
        <div className="flex flex-col gap-1.5" role="status">
          <span style={{ ...monoStyle, fontSize: "11px" }}>
            {progress?.iteration !== undefined
              ? t("cad.fluent.iterating", { i: progress.iteration, n: run.iterations })
              : t("cad.fluent.stage", { stage: run.stage ?? "—" })}
          </span>
          <ProgressBar value={progress?.iteration !== undefined ? Math.min(1, progress.iteration / Math.max(1, run.iterations)) : 0.03} />
          {progress?.residuals ? (
            <span style={hintStyle}>
              {Object.entries(progress.residuals).map(([k, v]) => `${k} ${fmtRes(v)}`).join(" · ")}
            </span>
          ) : null}
          <button type="button" onClick={() => void fluent.cancel()}
            className="inline-flex h-7 items-center justify-center gap-1.5 rounded-md px-2"
            style={{ ...monoStyle, fontSize: "11px", background: "transparent", border: "1px solid var(--surface-3)" }}>
            <Square size={11} aria-hidden="true" />
            {t("cad.fluent.cancel")}
          </button>
        </div>
      ) : null}

      {fluent.error ? <Notice tone="err">{fluent.error}</Notice> : null}
      {run?.status === "error" ? (
        <Notice tone="err">{t("cad.fluent.failed", { code: run.error?.code ?? "—", message: run.error?.message ?? "—" })}</Notice>
      ) : null}
      {run?.status === "ok" ? (
        <button type="button" onClick={onShowResults}
          className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-2"
          style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-primary)", background: `${ACCENT}22`, border: `1px solid ${ACCENT}88` }}>
          {t("cad.fluent.showResults")}
        </button>
      ) : null}

      {fluent.runs.length > 1 ? (
        <Field label={t("cad.fluent.previousRuns")}>
          <select value={fluent.runId ?? ""} onChange={(e) => void fluent.selectRun(e.target.value)} style={smallInput}>
            {fluent.runs.map((r) => (
              <option key={r.run_id} value={r.run_id}>
                {`${r.run_id} · ${r.status}${r.summary?.cd != null ? ` · Cd ${r.summary.cd.toFixed(4)}` : ""}`}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
    </section>
  );
}
