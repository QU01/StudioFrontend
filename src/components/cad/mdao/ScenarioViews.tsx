"use client";

// Lo que se lee de un estudio MDO: el plan antes de aprobarlo y el seguimiento con sus resultados. Sin estado propio.

import type { ReactNode } from "react";
import { Play, Square, Wrench } from "lucide-react";
import { fineChange, isActive, progress, recommendedTheta, show, showTheta, withUnit, type ScenLink, type ScenModel, type ScenNote, type ScenPlan, type ScenPoint, type ScenStatus } from "@/lib/mdaoScenarios";
import { useT, type Translate } from "@/lib/i18n";
import { openInCad } from "@/stores/cadNavigation";
import { Badge, Notice, Panel, PanelHeader, ProgressBar } from "@/components/phy/ui";
import { BUTTON, ghostStyle, mainStyle, labelStyle, monoStyle } from "./parts";

const K = "mdao.scen";
const small = { ...monoStyle, fontSize: "13px" };
const line = { borderTop: "1px solid rgba(255,255,255,0.06)" };

/** Texto del diccionario o, si no lo tiene, el identificador tal cual. */
export function named(t: Translate, group: string, name: string): string {
  const key = `${K}.${group}.${name}`, found = t(key);
  return found === key ? name : found;
}
export const tone = (status: string) => (status === "done" ? "ok" : status === "error" || status === "missing" ? "err" : status === "interrupted" ? "warn" : "dim");

/** Campo del plan con nombre legible y su valor en la unidad en la que se escribió. */
export function planRow(row: ScenPlan["interpretation"][number], swept: string | undefined, m: ScenModel | null, t: Translate): { label: string; value: string } {
  const [head, name, side] = row.field.split(".");
  const theta = (n: string | undefined) => m?.theta.find((x) => x.name === n);
  const list = (v: typeof row.value, f: (x: unknown) => string) => (Array.isArray(v) ? v.map(f).join(" · ") : f(v));
  const plain = (x: unknown) => (typeof x === "string" ? x : withUnit(show(x), row.unit ?? "1"));
  const quantity = named(t, "names", name);
  if (head === "theta") return { label: quantity, value: showTheta(row.value, theta(name)) };
  if (head === "bounds") return { label: t(`${K}.field.${side}`, { x: quantity }), value: showTheta(row.value, theta(name)) };
  if (row.field === "sweep.theta") return { label: t(`${K}.field.sweepTheta`), value: named(t, "names", String(row.value)) };
  if (head === "sweep") return { label: t(`${K}.field.sweepValues`), value: list(row.value, (x) => showTheta(x, theta(swept))) };
  if (head === "objective") return { label: t(`${K}.field.goal`, { x: quantity }), value: t(`${K}.goal.${row.value}`) };
  if (head === "limit") return { label: t(`${K}.field.${side === "min" ? "atLeast" : "atMost"}`, { x: quantity }), value: plain(row.value) };
  const other: Record<string, string> = { "budget.n_evals": "evals", "budget.max_hours": "hours", "optimize.seed": "seed", "optimize.strategy": "strategy", "mesh.size_factors": "factors", "mesh.quantity": "quantity", "mesh.cell_ratio": "ratio" };
  return { label: other[row.field] ? t(`${K}.field.${other[row.field]}`) : row.field, value: list(row.value, plain) };
}

const Notes = ({ notes }: { notes: ScenNote[] }) => (notes.length ? <Notice tone="warn">{notes.map((w) => w.message).join("\n")}</Notice> : null);

export function PlanView({ plan, model, busy, onLaunch, onDiscard }: { plan: ScenPlan; model: ScenModel | null; busy: boolean; onLaunch: () => void; onDiscard: () => void }) {
  const t = useT();
  const b = plan.budget;
  const cost = [
    b.n_points !== null ? t(`${K}.plan.points`, { n: b.n_points }) : t(`${K}.plan.evals`, { n: b.n_evals ?? "—" }),
    b.max_runs !== null ? t(`${K}.plan.maxRuns`, { n: b.max_runs }) : t(`${K}.plan.runsByHours`),
    t(`${K}.plan.hours`, { n: show(b.max_hours, 3) }),
    b.estimated_s !== null ? t(`${K}.plan.estimate`, { n: Math.max(1, Math.round(b.estimated_s / 60)) }) : t(`${K}.plan.noEstimate`),
    t(`${K}.plan.timeout`, { n: show(b.run_timeout_s / 3600, 2) }),
  ];
  return (
    <Panel>
      <div data-testid="scen-plan" className="flex flex-col gap-4">
        <PanelHeader title={plan.correction ? t(`${K}.plan.correction`) : t(`${K}.plan.title`, { what: t(`${K}.scenario.${plan.request.scenario}`) })} />
        {plan.correction ? <span style={monoStyle}>{`${plan.correction.description} · ${plan.correction.points.join(", ")}`}</span> : null}
        <div>
          <span style={labelStyle}>{t(`${K}.plan.cost`)}</span>
          <ul style={{ ...monoStyle, lineHeight: 1.7 }}>{cost.map((c) => <li key={c}>{c}</li>)}</ul>
        </div>
        <Notes notes={plan.warnings} />
        <table className="w-full text-left" style={small}>
          <caption className="pb-1 text-left" style={labelStyle}>{t(`${K}.plan.given`)}</caption>
          <tbody>
            {plan.interpretation.map((r) => {
              const { label, value } = planRow(r, plan.request.sweep?.theta, model, t);
              return (
                <tr key={r.field} style={line}>
                  <th scope="row" className="py-1 pr-4 font-normal">{label}</th>
                  <td className="py-1 pr-4" style={{ color: "var(--ink-primary)" }}>{value}</td>
                  <td className="py-1" style={{ color: "var(--ink-dim)" }}>{named(t, "plan.origin", r.origin)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {plan.base.engine === "cfd-fem" ? <span style={small}>{t(`${K}.plan.${plan.base.aeroelastic ? "twoWay" : "oneWay"}`)}</span> : null}
        <div className="flex gap-2">
          <button type="button" data-testid="scen-launch" className={BUTTON} style={mainStyle} disabled={busy} onClick={onLaunch}>
            <Play size={14} aria-hidden="true" />
            {t(`${K}.plan.launch`)}
          </button>
          <button type="button" className={BUTTON} style={ghostStyle} disabled={busy} onClick={onDiscard}>{t(`${K}.plan.discard`)}</button>
        </div>
      </div>
    </Panel>
  );
}

function Links({ links }: { links: ScenLink[] }) {
  const t = useT();
  return links.map((l) => (
    <button key={l.run_id} type="button" title={l.run_id} className="mr-3 underline focus-visible:outline-2 focus-visible:outline-[var(--ring)]" style={{ color: "var(--electric)" }} onClick={() => openInCad({ kind: "mesh", runId: l.mesh_run_id, solveRunId: l.run_id })}>
      {t(`${K}.${l.kind === "cfd" ? "air" : "solid"}`)}
    </button>
  ));
}

/** Frase del veredicto y su tono. Una optimización habla de su recomendado; lo demás, de sus puntos. */
export function verdictText(st: ScenStatus, t: Translate): { text: string; tone: "info" | "warn" | "err" } | null {
  const v = st.verdict;
  if (!v) return null;
  const kind = v.status === "pass" ? "info" : v.status === "no_data" ? "err" : "warn";
  if (st.launched.kind === "design_run") {
    const key = { pass: "optPass", warn: v.verified ? "optWarn" : "optUnverified", broken: "optBroken", no_data: "optNoData" }[v.status];
    return { text: t(`${K}.verdict.${key}`), tone: kind };
  }
  if (v.status === "no_data" && !v.no_data.length) return { text: t(`${K}.verdict.studyError`, { why: st.study?.error ?? "—" }), tone: kind };
  return { text: t(`${K}.verdict.${v.status}`, { n: v.status === "broken" ? v.broken.length : v.no_data.length }), tone: kind };
}

function Points({ st, model }: { st: ScenStatus; model: ScenModel | null }) {
  const t = useT();
  const points = st.points ?? [];
  const study = st.scenario === "mesh_study";
  const columns = study ? ["size_factor"] : model ? model.theta.map((x) => x.name) : Object.keys(points[0]?.theta ?? {});
  const results = model ? [...model.qois.map((q) => q.name), ...model.extras] : Object.keys(points.find((p) => p.values)?.values ?? {});
  const unit = (n: string) => model?.qois.find((q) => q.name === n)?.unit ?? "1";
  const head = (text: string) => <th key={text} scope="col" className="whitespace-nowrap py-1 pr-4" style={labelStyle}>{text}</th>;
  const limits = (p: ScenPoint) => (p.broken === null ? "—" : p.broken.length ? t(`${K}.fails`, { what: p.broken.map((b) => named(t, "names", b)).join(", ") }) : t(`${K}.yes`));
  const showCells = points.some((p) => p.cells);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left" style={small}>
        <thead>
          <tr>
            {columns.map((c) => head(c === "size_factor" ? t(`${K}.meshFactor`) : named(t, "names", c)))}
            {showCells ? head(t(`${K}.cells`)) : null}
            {results.map((r) => head(named(t, "names", r)))}
            {head(t(`${K}.meets`))}
            <th aria-label={t(`${K}.result`)} />
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.point_id} style={line} data-state={p.state}>
              {columns.map((c) => <td key={c} className="whitespace-nowrap py-1 pr-4">{showTheta(p.theta?.[c], model?.theta.find((x) => x.name === c))}</td>)}
              {showCells ? <td className="py-1 pr-4">{p.cells ?? "—"}</td> : null}
              {p.values ? (
                <>
                  {results.map((r) => <td key={r} className="whitespace-nowrap py-1 pr-4" style={{ color: "var(--ink-primary)" }}>{withUnit(show(p.values?.[r]), unit(r))}</td>)}
                  <td className="py-1 pr-4" style={{ color: p.broken?.length ? "var(--warning)" : undefined }}>{limits(p)}</td>
                </>
              ) : (
                <td colSpan={results.length + 1} className="py-1 pr-4" style={{ color: p.reason ? "var(--warning)" : "var(--ink-dim)" }}>
                  {named(t, "state", p.state)}{p.reason?.message ? `: ${p.reason.message}` : ""}
                </td>
              )}
              <td className="whitespace-nowrap py-1"><Links links={p.links} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Fine({ st, model }: { st: ScenStatus; model: ScenModel | null }) {
  const t = useT();
  const fine = st.points?.[0]?.values;
  if (!fine || st.scenario !== "verify_fine" || isActive(st.status)) return null;
  if (!st.coarse) return <Notice tone="info">{t(`${K}.fine.none`)}</Notice>;
  const usual = st.coarse.values;
  return (
    <table className="w-full text-left" style={small}>
      <caption className="pb-1 text-left" style={labelStyle}>{t(`${K}.fine.title`)}</caption>
      <thead><tr><th />{["usual", "fine", "change"].map((k) => <th key={k} scope="col" className="py-1 pr-4" style={labelStyle}>{t(`${K}.fine.${k}`)}</th>)}</tr></thead>
      <tbody>
        {Object.keys(fine).map((q) => {
          const change = fineChange(fine[q], usual[q]), unit = model?.qois.find((x) => x.name === q)?.unit ?? "1";
          return (
            <tr key={q} style={line}>
              <th scope="row" className="py-1 pr-4 font-normal">{named(t, "names", q)}</th>
              <td className="py-1 pr-4">{withUnit(show(usual[q]), unit)}</td>
              <td className="py-1 pr-4">{withUnit(show(fine[q]), unit)}</td>
              <td className="py-1 pr-4">{change === null ? "—" : `${show(change * 100, 3)} %`}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Recommended({ st, model }: { st: ScenStatus; model: ScenModel | null }) {
  const t = useT();
  const theta = recommendedTheta(st);
  if (!Object.keys(theta).length) return null;
  const unit = (n: string) => model?.qois.find((q) => q.name === n)?.unit ?? "1";
  const rows: [string, string][] = [
    ...Object.entries(theta).map(([n, v]): [string, string] => [n, showTheta(v, model?.theta.find((x) => x.name === n))]),
    ...Object.entries(st.recommended ?? {}).filter(([n, v]) => n !== "theta" && typeof v === "number").map(([n, v]): [string, string] => [n, withUnit(show(v), unit(n))]),
  ];
  return (
    <div className="flex flex-col gap-2">
      <span style={labelStyle}>{t(`${K}.recommended`)}</span>
      <dl className="flex flex-wrap gap-6">
        {rows.map(([n, v]) => (
          <div key={n} className="flex flex-col">
            <dt style={labelStyle}>{named(t, "names", n)}</dt>
            <dd style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "18px", color: "var(--ink-primary)" }}>{v}</dd>
          </div>
        ))}
      </dl>
      <div style={small}><Links links={st.links ?? []} /></div>
    </div>
  );
}

export function StatusCard({ st, model, busy, onStop, onFix }: { st: ScenStatus; model: ScenModel | null; busy: boolean; onStop: () => void; onFix: () => void }) {
  const t = useT();
  const active = isActive(st.status), verdict = verdictText(st, t), p = st.progress ?? {};
  let now: ReactNode = null;
  if (active)
    now = st.points
      ? `${t(`${K}.progress`, { done: st.points.filter((x) => !["pending", "running"].includes(x.state)).length, total: st.points.length })}${st.remaining_s ? ` · ${t(`${K}.remaining`, { n: Math.max(1, Math.round(st.remaining_s / 60)) })}` : ""}`
      : t(`${K}.evalsDone`, { done: p.evals_done ?? 0, total: p.n_evals ?? "—" });
  return (
    <Panel>
      <PanelHeader title={st.title || t(`${K}.scenario.${st.scenario}`)}>
        <Badge tone={tone(st.status)}>{named(t, "status", st.status)}</Badge>
        <span style={small}>{st.model}</span>
        <span className="flex-1" />
        {active ? (
          <button type="button" className={BUTTON} style={ghostStyle} disabled={busy} onClick={onStop}>
            <Square size={12} aria-hidden="true" />
            {t(`${K}.stop`)}
          </button>
        ) : null}
      </PanelHeader>
      {active ? (
        <div className="flex flex-col gap-2">
          <div className="flex"><ProgressBar value={progress(st)} /></div>
          <span style={small} aria-live="polite">{now}</span>
        </div>
      ) : null}
      {st.error ? <Notice tone="err">{st.error}</Notice> : null}
      {verdict ? <Notice tone={verdict.tone}>{[verdict.text, ...(st.note ? [st.note] : []), ...(st.verdict?.notes ?? [])].join("\n")}</Notice> : null}
      <Notes notes={st.warnings ?? []} />
      {st.study?.verdict ? (
        <Notice tone={st.study.ok ? "info" : "warn"}>
          {[named(t, "study", st.study.verdict),
            typeof st.study.gci === "number" ? t(`${K}.study.gci`, { q: named(t, "names", st.study.quantity ?? ""), n: show(st.study.gci * 100, 2) }) : "",
            typeof st.study.change === "number" ? t(`${K}.study.change`, { n: show(st.study.change * 100, 2) }) : ""].filter(Boolean).join("\n")}
        </Notice>
      ) : null}
      <Fine st={st} model={model} />
      <Recommended st={st} model={model} />
      {st.points?.length ? <Points st={st} model={model} /> : null}
      {st.correction?.available ? (
        <div className="flex flex-wrap items-center gap-3">
          <span style={small}>{t(`${K}.fixAvailable`, { what: st.correction.description ?? "—" })}</span>
          <button type="button" className={BUTTON} style={ghostStyle} disabled={busy} onClick={onFix}>
            <Wrench size={12} aria-hidden="true" />
            {t(`${K}.fix`)}
          </button>
        </div>
      ) : null}
    </Panel>
  );
}
