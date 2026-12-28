"use client";

// Tarjeta de `system_exploration_run` (MD-4): qué se busca, con qué se juega y cuánto se puede gastar. Si falta algo
// de eso, o tiene otra forma, no se puede aprobar (D-115). El texto del servidor va como nodos de React.

import type { ReactNode } from "react";
import { useLocale, useT, type Translate } from "@/lib/i18n";
import { asNum, asRec, asText, formatSig, readObjectives, readVariables, targetText, unitSuffix } from "@/lib/systemsExploration";

export const EXPLORATION_HITL_TOOL = "system_exploration_run";

/** Ids de una lista de textos u objetos, o de las claves de un mapa; `null` si no se entiende. */
function readIds(raw: unknown): string[] | null {
  const map = asRec(raw);
  if (map) return Object.keys(map);
  if (!Array.isArray(raw)) return null;
  const ids = raw.map((item) => asText(item) || asText(asRec(item)?.node_id) || asText(asRec(item)?.id));
  return ids.every(Boolean) ? ids : null;
}

function readWarnings(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  return raw.map((a) => asText(a) || asText(asRec(a)?.mensaje) || asText(asRec(a)?.regla) || JSON.stringify(a));
}

/** Objetivo agregado sobre modos: `null` si no lo hay, `undefined` si no se entiende. */
function readAggregate(raw: unknown): { worst: boolean; weights: [string, number][] } | null | undefined {
  if (raw === null) return null;
  const m = asRec(raw), weights = Object.entries(asRec(m?.pesos) ?? {}).map(([k, v]) => [k, asNum(v)] as const);
  if ((m?.agregado !== "ponderado" && m?.agregado !== "peor_caso") || !weights.length || weights.some(([, v]) => v === null)) return undefined;
  return { worst: m.agregado === "peor_caso", weights: weights as [string, number][] };
}

/** Resumen legible de la carga, o `null` si no lo es. */
export function readExplorationRun(payload: unknown) {
  const p = asRec(payload), s = asRec(p?.resumen), budget = asRec(s?.presupuesto);
  if (!p || !s || p.kind !== EXPLORATION_HITL_TOOL || !asText(p.ref) || !asText(p.plan_hash) || !asText(p.request_sha256)) return null;
  const objectives = readObjectives(s.objetivos), variables = readVariables(s.variables);
  const campaigns = asNum(budget?.max_campanas), hours = asNum(budget?.max_horas);
  const constraints = readIds(s.restricciones), drift = readIds(s.deriva_aceptada), warnings = readWarnings(s.avisos);
  const aggregate = readAggregate(s.multipunto), modes = readIds(s.modos), warningsTotal = asNum(s.avisos_total);
  if (!objectives || !variables || !constraints || !drift || !warnings) return null;
  // Con modos, cada punto gasta una campaña por modo: sin saber cuántos son no se puede juzgar el presupuesto.
  if (aggregate === undefined || !modes || (aggregate && !modes.length) || warningsTotal === null || warningsTotal < warnings.length) return null;
  if (campaigns === null || campaigns <= 0 || hours === null || hours <= 0) return null;
  const formulation = asText(s.formulacion), level = asText(s.escalon);
  if ((formulation !== "monolitica" && formulation !== "distribuida") || (level !== "S1" && level !== "S2")) return null;
  return {
    ref: asText(p.ref), hash: asText(p.plan_hash), objectives, variables, constraints, drift, warnings, campaigns, hours,
    formulation, level, start: asRec(s.referencia) ?? {}, leaves: readIds(s.hojas) ?? [],
    aggregate, modes, hiddenWarnings: warningsTotal - warnings.length,
  };
}

export function explorationBlockedReason(payload: unknown, t: Translate): string | null {
  return readExplorationRun(payload) ? null : t("exploration.hitl.unreadable");
}

export function ExplorationHitlContent({ payload }: { payload: unknown }): ReactNode {
  const t = useT();
  const { locale } = useLocale();
  const data = readExplorationRun(payload);
  if (!data) return <p role="alert" className="text-xs" style={{ color: "var(--warning)" }}>{t("exploration.hitl.unreadable")}</p>;
  const n = (v: number | null | undefined) => formatSig(v, locale);
  return (
    <div data-testid="exploration-hitl" className="flex flex-col gap-3 text-xs">
      <p>{t("exploration.hitl.body")}</p>
      <div>
        <strong className="block text-sm">
          {data.objectives.map((o) => `${t(`exploration.problem.${o.direccion}`)} ${o.qoi}`).join(" · ")}
        </strong>
        {data.aggregate ? (
          <span className="block break-words" data-testid="exploration-aggregate">
            {t(data.aggregate.worst ? "exploration.problem.worst" : "exploration.problem.weighted")}:{" "}
            <span className="font-mono">{data.aggregate.weights.map(([k, v]) => `${k} × ${n(v)}`).join(", ")}</span>
          </span>
        ) : null}
        <span className="break-words font-mono">{data.ref}</span>
      </div>
      <div data-testid="exploration-budget" className="rounded bg-[var(--surface-3)] p-3">
        <strong>{t("exploration.plan.budget")}</strong>
        <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
          <span><strong className="font-mono text-base">{n(data.campaigns)}</strong> {t("exploration.hitl.campaigns")}</span>
          <span><strong className="font-mono text-base">{n(data.hours)}</strong> {t("exploration.hitl.hours")}</span>
        </div>
        {data.modes.length > 1 ? (
          <p className="mt-1">{t("exploration.hitl.modes", { count: data.modes.length, names: data.modes.join(", ") })}</p>
        ) : null}
        <p className="mt-1 text-[var(--ink-dim)]">{t("exploration.plan.overrun")}</p>
      </div>
      {data.drift.length ? (
        <p role="note" data-testid="exploration-drift" className="rounded border-l-2 border-[var(--warning)] p-2">
          {t("exploration.hitl.drift")} <span className="font-mono">{data.drift.join(", ")}</span>
        </p>
      ) : null}
      {data.warnings.map((w, i) => (
        <p key={i} role="note" className="rounded border-l-2 border-[var(--warning)] p-2">{w}</p>
      ))}
      {data.hiddenWarnings ? <p role="note">{t("exploration.hitl.moreWarnings", { count: data.hiddenWarnings })}</p> : null}
      <div>
        <strong>{t("exploration.problem.variables")}</strong>
        <table className="w-full table-fixed border-collapse text-left">
          <thead className="text-[var(--ink-dim)]">
            <tr>
              {["name", "bounds", "initial", "targets"].map((k) => (
                <th key={k} scope="col" className="py-1 pr-2 font-normal">{t(`exploration.problem.${k}`)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.variables.map((v) => {
              const start = v.inicial ?? asNum(data.start[v.nombre]);
              return (
                <tr key={v.nombre} className="border-t border-[rgba(255,255,255,0.06)] align-top font-mono">
                  <td className="break-words py-1 pr-2">{v.nombre}</td>
                  <td className="break-words py-1 pr-2">{`${n(v.min)} – ${n(v.max)}${unitSuffix(v.unidad)}`}</td>
                  <td className="break-words py-1 pr-2">{start === null ? t("exploration.problem.initialAuto") : n(start)}</td>
                  <td className="break-words py-1">
                    {v.destinos.map((d) => targetText(t, d)).join(", ")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>
        <strong>{t("exploration.hitl.constraints")}:</strong>{" "}
        <span className="break-words font-mono">{data.constraints.join(", ") || t("exploration.hitl.none")}</span>
      </p>
      <ul>
        <li>{t(`exploration.plan.formulations.${data.formulation}`)}</li>
        <li>{t(`exploration.plan.levels.${data.level}`)}</li>
        {data.leaves.length ? <li>{t("exploration.plan.leaves")}: <span className="break-words font-mono">{data.leaves.join(", ")}</span></li> : null}
      </ul>
      <p className="break-words font-mono text-[var(--ink-dim)]">{t("exploration.plan.hash", { hash: data.hash.slice(0, 12) })}</p>
    </div>
  );
}
