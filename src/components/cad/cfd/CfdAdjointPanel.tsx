"use client";

// Sensibilidades por adjunto de una corrida terminada (fase 39): lanzar, seguir el trabajo, tabla de gradientes
// con unidades y lo congelado, y el mapa dJ/dn en la superficie (el visor lo pinta con `onMap`).

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useT } from "@/lib/i18n";
import {
  adjointParameters,
  gradientRows,
  getAdjoint,
  loadAdjointSurface,
  startAdjoint,
  type AdjointObjective,
  type AdjointStatus,
} from "@/lib/cfdAdjoint";
import { getNativeRequest, type SurfaceData } from "@/lib/cfdNative";
import { box, button, fmt, hint, mono } from "./cfdUi";

const OBJECTIVES: { id: AdjointObjective; label: string }[] = [
  { id: "cd", label: "CD" },
  { id: "cl", label: "CL" },
  { id: "cm_pitch", label: "Cm" },
];
const POLL_MS = 2000;

export interface AdjointMap {
  surface: SurfaceData;
  objective: AdjointObjective;
  field: string;
}

export function CfdAdjointPanel({ runId, onMap }: { runId: string; onMap: (map: AdjointMap | null) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<AdjointStatus | null>(null);
  const [objectives, setObjectives] = useState<AdjointObjective[]>(["cd"]);
  const [params, setParams] = useState<string[]>(["alpha", "mach"]);
  const [available, setAvailable] = useState(() => adjointParameters(null));
  const [error, setError] = useState("");
  const [mapped, setMapped] = useState<AdjointObjective | null>(null);

  const refresh = useCallback(async () => setStatus(await getAdjoint(runId)), [runId]);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    void getAdjoint(runId).then((s) => alive && setStatus(s));
    void getNativeRequest(runId).then((r) => alive && setAvailable(adjointParameters(r?.deformations)));
    return () => {
      alive = false;
    };
  }, [open, runId]);
  const live = status?.status === "queued" || status?.status === "running";
  useEffect(() => {
    if (!live) return;
    const timer = setTimeout(() => void refresh(), POLL_MS);
    return () => clearTimeout(timer);
  }, [live, status, refresh]);

  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const launch = async () => {
    setError("");
    try {
      setStatus(await startAdjoint(runId, { objectives, parameters: params, surface: true }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const showMap = async (objective: AdjointObjective) => {
    if (mapped === objective) {
      setMapped(null);
      onMap(null);
      return;
    }
    try {
      const surface = await loadAdjointSurface(runId);
      if (!surface) return;
      setMapped(objective);
      onMap({ surface, objective, field: `dJ_dn_${objective}` });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const g = status?.status === "done" ? status.gradients : undefined;
  return (
    <div className="flex flex-col gap-2" data-testid="cfd-adjoint">
      <button type="button" style={button(open)} onClick={() => setOpen(!open)} data-testid="cfd-adjoint-toggle">
        {t("cad.cfd.adjoint.button")}
      </button>
      {open ? (
        <div style={box} className="flex flex-col gap-2">
          <span style={hint}>{t("cad.cfd.adjoint.hint")}</span>
          <div className="flex flex-wrap items-center gap-3" style={mono(11)}>
            <span style={hint}>{t("cad.cfd.adjoint.objectives")}</span>
            {OBJECTIVES.map((o) => (
              <label key={o.id} className="flex items-center gap-1">
                <input type="checkbox" checked={objectives.includes(o.id)} onChange={() => setObjectives(toggle(objectives, o.id))} />
                {o.label}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3" style={mono(11)}>
            <span style={hint}>{t("cad.cfd.adjoint.parameters")}</span>
            {available.map((p) => (
              <label key={p.id} className="flex items-center gap-1">
                <input type="checkbox" checked={params.includes(p.id)} onChange={() => setParams(toggle(params, p.id))} />
                {p.label}
              </label>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" style={button(true)} disabled={live || !objectives.length} onClick={() => void launch()} data-testid="cfd-adjoint-launch">
              {t("cad.cfd.adjoint.launch")}
            </button>
            {live ? (
              <span className="flex items-center gap-1" style={mono(11, "var(--ink-muted)")}>
                <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                {status?.status === "queued" ? t("cad.cfd.adjoint.queued") : t("cad.cfd.adjoint.running", { stage: status?.stage ?? "…" })}
              </span>
            ) : null}
          </div>
          {error ? <p role="alert" style={mono(11, "#EF4444")}>{error}</p> : null}
          {status?.status === "error" ? (
            <p role="alert" style={mono(11, "#EF4444")}>{t("cad.cfd.adjoint.failed", { message: status.error?.message ?? "—" })}</p>
          ) : null}
          {g ? (
            <div className="flex flex-col gap-2" data-testid="cfd-adjoint-result">
              {g.frozen_limiter ? <span style={hint}>{t("cad.cfd.adjoint.frozenLimiter")}</span> : null}
              {g.frozen_turbulence ? <span style={hint}>{t("cad.cfd.adjoint.frozenTurbulence")}</span> : null}
              <span style={hint}>{t("cad.cfd.adjoint.primal", { value: fmt(g.primal_residual.max_abs, 3) })}</span>
              {Object.entries(g.objectives).map(([name, res]) => {
                if (!res) return null;
                const label = OBJECTIVES.find((o) => o.id === name)?.label ?? name;
                const { rows, hidden } = gradientRows(res.gradients, g.parameters);
                return (
                  <div key={name} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <span style={mono(12)}>{label} = {fmt(res.value, 5)}</span>
                      <button type="button" style={button(mapped === name)} onClick={() => void showMap(name as AdjointObjective)}>
                        {mapped === name ? t("cad.cfd.adjoint.hideMap") : t("cad.cfd.adjoint.showMap")}
                      </button>
                    </div>
                    <table style={mono(11)}>
                      <thead>
                        <tr style={{ color: "var(--ink-dim)" }}>
                          <th className="pr-3 text-left">{t("cad.cfd.adjoint.colParam")}</th>
                          <th className="pr-3 text-left">{t("cad.cfd.adjoint.colValue")}</th>
                          <th className="pr-3 text-left">{t("cad.cfd.adjoint.colGradient")}</th>
                          <th className="text-left">{t("cad.cfd.adjoint.colUnit")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r) => (
                          <tr key={r.key} title={r.method}>
                            <td className="pr-3">{`${available.find((a) => a.id === r.parameter)?.label ?? r.parameter}${r.index === null ? "" : ` [${r.index}]`}`}</td>
                            <td className="pr-3">{fmt(r.value, 4)}</td>
                            <td className="pr-3">{fmt(r.gradient, 4)}</td>
                            <td>{r.unit}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {hidden ? <span style={hint}>{t("cad.cfd.adjoint.hiddenRows", { count: String(hidden) })}</span> : null}
                    <span style={hint}>
                      {t("cad.cfd.adjoint.linear", { preconditioner: res.linear.preconditioner, iterations: String(res.linear.iterations),
                        residual: fmt(res.linear.residual, 2), seconds: fmt(res.linear.seconds, 3) })}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
