"use client";

// Tarjeta de `mdo_scenario_start` (MD-12): el eco de lo interpretado, lo que fija la plantilla y el presupuesto.
// La comprobación de las citas es del backend, antes de pedir la aprobación; aquí se enseña qué salió de la
// persona, qué supuso QUO y qué quedó por defecto. Todo el texto va como nodos de React: ni markdown ni HTML.

import type { ReactNode } from "react";
import { useT, type Translate } from "@/lib/i18n";

export const MDO_SCENARIO_TOOL = "mdo_scenario_start";

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : null);
const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.map(rec).filter((r): r is Rec => r !== null) : []);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const text = (v: unknown): string => (typeof v === "string" ? v : "");

function show(v: unknown): string {
  if (Array.isArray(v)) return v.map(show).join(" · ");
  if (typeof v === "number") return String(Number(v.toPrecision(7)));
  return text(v) || "—";
}

/** Resumen legible del payload, o `null` si no lo es (entonces la aprobación queda deshabilitada, D-115). */
export function readMdoScenario(payload: unknown) {
  const p = rec(payload), s = rec(p?.summary), request = rec(s?.request), budget = rec(s?.budget);
  if (!p || p.kind !== "mdo_scenario" || !text(p.plan_sha256) || !s || !request || !budget) return null;
  if (!Array.isArray(s.interpretation) || !text(request.scenario) || !text(request.model)) return null;
  const rows = list(s.interpretation);
  if (rows.length !== s.interpretation.length || rows.some((r) => !text(r.field) || !("value" in r) || !text(r.origin))) return null;
  return { request, budget, rows, base: rec(s.base) ?? {}, warnings: list(s.warnings), correction: rec(s.correction) };
}

export function mdoScenarioBlockedReason(payload: unknown, t: Translate): string | null {
  return readMdoScenario(payload) ? null : t("cards.mdo.unreadable");
}

export function mdoScenarioApproveLabel(payload: unknown, t: Translate): string {
  return t(readMdoScenario(payload)?.correction ? "cards.mdo.approveCorrection" : "cards.mdo.approve");
}

function originLabel(origin: string, t: Translate): string {
  if (origin === "usuario") return t("cards.mdo.originUser");
  if (origin === "supuesto") return t("cards.mdo.originAssumed");
  if (origin === "defecto") return t("cards.mdo.originDefault");
  if (origin === "plantilla") return t("cards.mdo.originTemplate");
  if (origin === "modelo") return t("cards.mdo.originModel");
  return origin; // «de sc-…»: el id del que sale el valor
}

function OriginCell({ row, t }: { row: Rec; t: Translate }): ReactNode {
  const origin = text(row.origin), assumed = origin === "supuesto";
  const state = origin !== "usuario" ? null : row.verified === true ? "matched" : row.verified === false ? "unverified" : "unmatched";
  return (
    <>
      <span style={{ color: assumed ? "var(--warning)" : origin === "usuario" ? "var(--ink-primary)" : "var(--ink-dim)", fontWeight: assumed ? 600 : 400 }}>
        {originLabel(origin, t)}
      </span>
      {text(row.quote) ? <span className="block break-words">«{text(row.quote)}»</span> : null}
      {assumed && text(row.assumed) ? <span className="block break-words">{text(row.assumed)}</span> : null}
      {state ? (
        <span className="block" data-state={state} style={{ color: state === "matched" ? "var(--success)" : "var(--warning)" }}>
          {t(`cards.mdo.${state}`)}
        </span>
      ) : null}
      {(Array.isArray(row.notes) ? row.notes : []).map((n, i) => (
        <span key={i} className="block break-words" style={{ color: "var(--warning)" }}>{String(n)}</span>
      ))}
    </>
  );
}

export function MdoScenarioHitlContent({ payload }: { payload: unknown }): ReactNode {
  const t = useT();
  const data = readMdoScenario(payload);
  if (!data) return <p role="alert" className="text-xs" style={{ color: "var(--warning)" }}>{t("cards.mdo.unreadable")}</p>;
  const { request, budget, rows, base, warnings, correction } = data;
  // Lo que puso la persona o supuso QUO va primero; lo que quedó por defecto, detrás.
  const first = (r: Rec) => (r.origin === "supuesto" ? 0 : r.origin === "usuario" ? 1 : 2);
  const sorted = [...rows].sort((a, b) => first(a) - first(b));
  const points = num(budget.n_points), evals = num(budget.n_evals), runs = num(budget.max_runs);
  const hours = num(budget.max_hours), estimated = num(budget.estimated_s), timeout = num(budget.run_timeout_s);
  const fixed = [text(base.engine), text(base.physics), num(base.order) !== null ? `${t("cards.mdo.order")} ${base.order}` : "",
    num(base.mach) !== null ? `M ${show(base.mach)}` : "", num(base.velocity) !== null ? `${show(base.velocity)} m/s` : "",
    text(base.analysis), Array.isArray(base.materials) ? show(base.materials) : "", num(base.target_cl) !== null ? `cl ${show(base.target_cl)}` : ""];
  return (
    <div data-testid="mdo-scenario-hitl" className="flex flex-col gap-3 text-xs">
      <p>{t("cards.mdo.body")}</p>
      <div>
        <strong className="block text-sm">{t(`cards.mdo.scenario.${text(request.scenario)}`)}</strong>
        <span className="break-words font-mono">{text(request.model)}{text(request.level) ? ` · ${text(request.level)}` : ""}</span>
      </div>
      {warnings.map((w, i) => (
        <p key={i} role="note" className="rounded border-l-2 border-[var(--warning)] p-2">{text(w.message) || text(w.code) || "—"}</p>
      ))}
      {correction ? (
        <div data-testid="mdo-correction" className="rounded bg-[var(--surface-3)] p-3">
          <strong>{t("cards.mdo.correction")}</strong>
          <p>{text(correction.description)}</p>
          <p className="text-[var(--ink-dim)]">{t("cards.mdo.correctionOf", { points: show(correction.points), id: text(correction.of) })}</p>
          <pre className="whitespace-pre-wrap break-words font-mono">{JSON.stringify(correction.patch, null, 2)}</pre>
        </div>
      ) : null}
      <div>
        <strong>{t("cards.mdo.interpretation")}</strong>
        <table className="w-full table-fixed border-collapse text-left">
          <thead className="text-[var(--ink-dim)]">
            <tr>
              <th scope="col" className="py-1 pr-2 font-normal">{t("cards.mdo.field")}</th>
              <th scope="col" className="py-1 pr-2 font-normal">{t("cards.mdo.value")}</th>
              <th scope="col" className="py-1 font-normal">{t("cards.mdo.origin")}</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={text(r.field)} data-origin={text(r.origin)} className="border-t border-[rgba(255,255,255,0.06)] align-top">
                <td className="break-words py-1 pr-2 font-mono">{text(r.field)}</td>
                <td className="break-words py-1 pr-2 font-mono">{show(r.value)}{text(r.unit) && r.unit !== "1" ? ` ${text(r.unit)}` : ""}</td>
                <td className="py-1"><OriginCell row={r} t={t} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <strong>{t("cards.mdo.base")}</strong>
        <p className="break-words font-mono">{fixed.filter(Boolean).join(" · ")}</p>
        {base.engine === "cfd-fem" ? <p className="text-[var(--ink-dim)]">{t(base.aeroelastic === true ? "cards.mdo.twoWay" : "cards.mdo.oneWay")}</p> : null}
      </div>
      <div data-testid="mdo-budget" className="rounded bg-[var(--surface-3)] p-3">
        <strong>{t("cards.mdo.budget")}</strong>
        <ul>
          <li>{points !== null ? t("cards.mdo.points", { n: points }) : t("cards.mdo.evals", { n: evals ?? "—" })}</li>
          <li>{runs !== null ? t("cards.mdo.maxRuns", { n: runs }) : t("cards.mdo.runsByHours")}</li>
          <li>{t("cards.mdo.maxHours", { n: hours !== null ? show(hours) : "—" })}</li>
          <li>{estimated !== null ? t("cards.mdo.estimated", { n: Math.max(1, Math.round(estimated / 60)) }) : t("cards.mdo.noEstimate")}</li>
        </ul>
        {timeout !== null ? (
          <p className={points === 1 ? undefined : "text-[var(--ink-dim)]"}>
            {t(points === 1 ? "cards.mdo.singlePoint" : "cards.mdo.betweenPoints", { n: show(timeout / 3600) })}
          </p>
        ) : null}
      </div>
    </div>
  );
}
