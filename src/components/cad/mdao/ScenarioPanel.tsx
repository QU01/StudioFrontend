"use client";

// Estudios MDO desde la app (MD-12 sin QUO): modelo → qué hacer → plan con su coste → lanzar lo que se vio → seguirlo.
// El plan se invalida en cuanto se toca el formulario: sólo se lanza lo que está en pantalla.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  SCENARIOS, buildRequest, cancelScenario, describeScenModel, fromModel, getScenario, initialForm, isActive, launchScenario, listLoopOptions, listScenModels, listScenarios,
  pickSweep, planScenario, show, withUnit, type LoopOption, type ScenForm, type ScenModel, type ScenModelRow, type ScenPlan, type ScenRequest, type ScenRow, type ScenStatus, type ScenTheta,
} from "@/lib/mdaoScenarios";
import { useT } from "@/lib/i18n";
import { Badge, Notice, Panel, PanelHeader } from "@/components/phy/ui";
import { LoopModelForm } from "./LoopModelForm";
import type { MdaoPanelProps } from "./MdaoWorkspace";
import { PlanView, StatusCard, named, tone } from "./ScenarioViews";
import { BUTTON, Field, mainStyle, inputStyle, labelStyle, monoStyle } from "./parts";

const K = "mdao.scen";
const small = { ...monoStyle, fontSize: "13px" };
/** Cada nivel utilizable es una opción: un modelo con dos niveles de simulación sale dos veces. */
const choicesOf = (rows: ScenModelRow[]) => rows.flatMap((r) => r.levels.filter((l) => !l.reason).map((l) => ({ key: `${r.model}|${l.name}`, model: r.model, level: l })));

export function ScenarioPanel({ active, jobId }: MdaoPanelProps & { jobId?: string }) {
  const t = useT();
  const [models, setModels] = useState<ScenModelRow[] | null | "error">(null);
  const [loops, setLoops] = useState<LoopOption[]>([]);
  const [known, setKnown] = useState<Record<string, ScenModel>>({});
  const [choice, setChoice] = useState("");
  const [form, setForm] = useState<ScenForm | null>(null);
  const [plan, setPlan] = useState<{ request: ScenRequest; plan: ScenPlan; model: string } | null>(null);
  const [rows, setRows] = useState<ScenRow[]>([]);
  const [shown, setShown] = useState<ScenStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const learn = useCallback(async (model: string, level: string) => {
    const found = await describeScenModel(model, level);
    if (found) setKnown((k) => ({ ...k, [`${model}|${level}`]: found }));
    return found;
  }, []);

  // Lo último que se pidió: una respuesta que llega tarde no pisa el modelo ni el plan que ya se cambiaron.
  const wanted = useRef("");
  const drafts = useRef(0);

  const pick = useCallback(async (key: string) => {
    wanted.current = key;
    drafts.current += 1;
    setChoice(key);
    setForm(null);
    setPlan(null);
    const [model, level] = key.split("|");
    const found = await learn(model, level);
    if (wanted.current !== key) return;
    if (found) setForm(initialForm(found));
    else setError(t(`${K}.loadError`));
  }, [learn, t]);

  const open = useCallback(async (id: string) => {
    const st = await getScenario(id);
    if (!st) return;
    setShown(st);
    await learn(st.model, st.level);
  }, [learn]);

  const load = useCallback(async () => {
    const [found, list, options] = await Promise.all([listScenModels(), listScenarios(), listLoopOptions()]);
    setModels((m) => found ?? (Array.isArray(m) ? m : "error"));
    setLoops(options ?? []);
    setRows(list ?? []);
    return { found, list };
  }, []);

  // Volver a la pestaña refresca las listas (puede haber un lazo nuevo) sin tocar lo rellenado.
  const started = useRef(false);
  useEffect(() => {
    if (!active) return;
    void Promise.resolve().then(load).then(({ found, list }) => {
      if (started.current || !found) return;
      started.current = true;
      const first = choicesOf(found)[0];
      if (first) void pick(first.key);
      const latest = jobId ?? list?.[0]?.scenario_id;
      if (latest) void open(latest);
    });
  }, [active, jobId, load, open, pick]);

  const following = shown && isActive(shown.status) ? shown.scenario_id : null;
  useEffect(() => {
    if (!active || !following) return;
    const id = setInterval(() => {
      void getScenario(following).then((next) => {
        if (!next) return; // un fallo de red no borra lo que se ve
        setShown((s) => (s?.scenario_id === next.scenario_id ? next : s));
        setRows((all) => all.map((r) => (r.scenario_id === next.scenario_id ? { ...r, status: next.status } : r)));
      });
    }, 4000);
    return () => clearInterval(id);
  }, [active, following]);

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const refresh = async (st: ScenStatus) => {
    setShown(st);
    setRows((await listScenarios()) ?? []);
  };
  const see = (request: ScenRequest, model: string) => act(async () => {
    setPlan(null);
    const draft = drafts.current;
    const made = await planScenario(request);
    if (draft === drafts.current) setPlan({ request, plan: made, model });
  });

  if (models === null) return <span style={monoStyle} aria-busy="true">{t(`${K}.loading`)}</span>;
  if (models === "error")
    return (
      <Notice tone="err">
        {t(`${K}.loadError`)}{" "}
        <button type="button" onClick={() => void load()} style={{ textDecoration: "underline" }}>{t(`${K}.retry`)}</button>
      </Notice>
    );

  const choices = choicesOf(models);
  const useless = models.filter((r) => !r.levels.some((l) => !l.reason));
  const model = known[choice] ?? null;
  const built = model && form ? buildRequest(model, form) : null;
  const edit = (patch: Partial<ScenForm>) => {
    drafts.current += 1;
    setForm((f) => (f ? { ...f, ...patch } : f));
    setPlan(null);
  };

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[400px_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        <Panel>
          <span style={{ ...small, lineHeight: 1.6 }}>{t(`${K}.hint`)}</span>
          {choices.length === 0 ? <Notice tone="warn">{`${t(`${K}.none`)}\n${t(`${K}.noneHow`)}`}</Notice> : (
            <Field id="scen-model" label={t(`${K}.model`)} hint={model?.description}>
              <select id="scen-model" style={inputStyle} value={choice} onChange={(e) => void pick(e.target.value)}>
                {choices.map((c) => <option key={c.key} value={c.key}>{`${c.model} · ${c.level.name} · ${named(t, "engine", c.level.engine)}${c.level.aeroelastic ? ` · ${t(`${K}.engine.twoWay`)}` : ""}`}</option>)}
              </select>
            </Field>
          )}
          {useless.length ? (
            <details style={small}>
              <summary className="cursor-pointer">{t(`${K}.unusable`, { n: useless.length })}</summary>
              <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto pt-2">
                {useless.map((r) => <li key={r.model}><span style={{ color: "var(--ink-primary)" }}>{r.model}</span>{` — ${r.reason ?? r.levels.map((l) => l.reason).join("; ")}`}</li>)}
              </ul>
            </details>
          ) : null}
          {model && form ? <ScenarioForm model={model} form={form} edit={edit} /> : null}
          {built && "missing" in built ? <span style={{ ...small, color: "var(--ink-dim)" }}>{t(`${K}.missing.${built.missing}`)}</span> : null}
          {error ? <Notice tone="err">{error}</Notice> : null}
          {choices.length ? (
            <button type="button" data-testid="scen-plan-button" className={`${BUTTON} justify-center`} style={{ ...mainStyle, height: 36 }} disabled={busy || !built || "missing" in built || !!model?.scenarios[form?.scenario ?? "evaluate"]} onClick={() => built && "request" in built && void see(built.request, choice)}>
              {t(`${K}.see`)}
            </button>
          ) : null}
        </Panel>
        <LoopModelForm loops={loops} onCreated={(made) => void load().then(() => pick(`${made.model}|${made.level}`))} />
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        {plan ? (
          <PlanView plan={plan.plan} model={known[plan.model] ?? null} busy={busy} onDiscard={() => setPlan(null)} onLaunch={() => void act(async () => {
            const st = await launchScenario(plan.request, plan.plan.plan_hash);
            setPlan(null);
            await refresh(st);
          })} />
        ) : null}
        {shown ? (
          <StatusCard st={shown} model={known[`${shown.model}|${shown.level}`] ?? null} busy={busy} onStop={() => void act(async () => refresh(await cancelScenario(shown.scenario_id)))} onFix={() => void see({ scenario: "correct", scenario_id: shown.scenario_id }, `${shown.model}|${shown.level}`)} />
        ) : null}
        <Panel>
          <PanelHeader title={t(`${K}.history`)} />
          {rows.length === 0 ? <span style={monoStyle}>{t(`${K}.noHistory`)}</span> : null}
          <ul className="flex flex-col gap-1">
            {rows.map((r) => (
              <li key={r.scenario_id}>
                <button type="button" aria-pressed={shown?.scenario_id === r.scenario_id} onClick={() => void open(r.scenario_id)} className="flex w-full flex-wrap items-center gap-3 rounded-lg px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-[var(--ring)]" style={{ background: shown?.scenario_id === r.scenario_id ? "var(--surface-2)" : "transparent" }}>
                  <span style={{ color: "var(--ink-primary)", fontSize: "13px" }}>{r.title || t(`${K}.scenario.${r.scenario}`)}</span>
                  <Badge tone={tone(r.status)}>{named(t, "status", r.status)}</Badge>
                  <span style={{ ...monoStyle, fontSize: "13px" }}>{r.model}{r.origin === "quo" ? ` · ${t(`${K}.byQuo`)}` : ""}</span>
                  <span className="flex-1" />
                  <span style={{ ...monoStyle, fontSize: "13px" }}>{new Date(r.created_at).toLocaleString()}</span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

const unitText = (unit: string) => (unit === "1" ? "" : unit === "deg" ? " (°)" : ` (${unit})`);

export function ScenarioForm({ model, form, edit }: { model: ScenModel; form: ScenForm; edit: (patch: Partial<ScenForm>) => void }) {
  const t = useT();
  const s = form.scenario;
  const blocked = model.scenarios[s];
  const label = (th: ScenTheta) => `${named(t, "names", th.name)}${unitText(th.input.unit)}`;
  const range = (th: ScenTheta) => t(`${K}.range`, { lo: show(fromModel(th.min, th.input), 4), hi: withUnit(show(fromModel(th.max, th.input), 4), th.input.unit) });
  const number = (id: string, value: string, set: (v: string) => void, more: { placeholder?: string; "aria-label"?: string } = {}) => <input id={id} type="number" step="any" style={inputStyle} value={value} onChange={(e) => set(e.target.value)} {...more} />;
  const swept = model.theta.find((x) => x.name === form.sweep.theta) ?? model.theta[0];
  return (
    <>
      <Field id="scen-what" label={t(`${K}.what`)} hint={t(`${K}.scenarioHint.${s}`)}>
        <select id="scen-what" style={inputStyle} value={s} onChange={(e) => edit({ scenario: e.target.value as ScenForm["scenario"] })}>
          {SCENARIOS.map((x) => <option key={x} value={x} disabled={!!model.scenarios[x]}>{t(`${K}.scenario.${x}`)}{model.scenarios[x] ? ` — ${model.scenarios[x]}` : ""}</option>)}
        </select>
      </Field>
      {blocked ? <Notice tone="warn">{blocked}</Notice> : null}
      {model.warnings.length ? <Notice tone="warn">{model.warnings.map((w) => w.message).join("\n")}</Notice> : null}

      {s === "sweep" ? (
        <>
          <Field id="scen-swept" label={t(`${K}.swept`)} hint={range(swept)}>
            <select id="scen-swept" style={inputStyle} value={swept.name} onChange={(e) => edit({ sweep: pickSweep(model, form, e.target.value).sweep })}>
              {model.theta.map((x) => <option key={x.name} value={x.name}>{label(x)}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-3 gap-2">
            <Field id="scen-lo" label={t(`${K}.from`)}>{number("scen-lo", form.sweep.lo, (v) => edit({ sweep: { ...form.sweep, lo: v } }))}</Field>
            <Field id="scen-hi" label={t(`${K}.to`)}>{number("scen-hi", form.sweep.hi, (v) => edit({ sweep: { ...form.sweep, hi: v } }))}</Field>
            <Field id="scen-n" label={t(`${K}.points`)}>{number("scen-n", form.sweep.n, (v) => edit({ sweep: { ...form.sweep, n: v } }))}</Field>
          </div>
        </>
      ) : null}

      {s !== "optimize" ? model.theta.filter((x) => s !== "sweep" || x.name !== swept.name).map((x) => (
        <Field key={x.name} id={`scen-${x.name}`} label={label(x)} hint={range(x)}>{number(`scen-${x.name}`, form.theta[x.name] ?? "", (v) => edit({ theta: { ...form.theta, [x.name]: v } }))}</Field>
      )) : (
        <>
          <fieldset className="flex flex-col gap-2">
            <legend style={labelStyle}>{t(`${K}.goals`)}</legend>
            {model.qois.map((q) => (
              <label key={q.name} className="flex items-center justify-between gap-3 pt-1" style={small}>
                {named(t, "names", q.name)}
                <select style={{ ...inputStyle, width: "10rem" }} value={form.objective[q.name] ?? ""} onChange={(e) => edit({ objective: { ...form.objective, [q.name]: e.target.value as "" | "min" | "max" } })}>
                  {(["", "min", "max"] as const).map((d) => <option key={d} value={d}>{t(`${K}.goal.${d || "none"}`)}</option>)}
                </select>
              </label>
            ))}
          </fieldset>
          <fieldset className="flex flex-col gap-2">
            <legend style={labelStyle}>{t(`${K}.limits`)}</legend>
            {model.qois.map((q) => {
              const l = form.limits[q.name] ?? { min: "", max: "" }, name = named(t, "names", q.name);
              return (
                <div key={q.name} className="grid grid-cols-[1fr_6.5rem_6.5rem] items-center gap-2 pt-1" style={small}>
                  <span>{name}{unitText(q.unit)}</span>
                  {(["min", "max"] as const).map((side) => (
                    <span key={side}>{number(`scen-${q.name}-${side}`, l[side], (v) => edit({ limits: { ...form.limits, [q.name]: { ...l, [side]: v } } }), { placeholder: t(`${K}.${side === "min" ? "atLeast" : "atMost"}`), "aria-label": t(`${K}.field.${side === "min" ? "atLeast" : "atMost"}`, { x: name }) })}</span>
                  ))}
                </div>
              );
            })}
          </fieldset>
          <fieldset className="flex flex-col gap-2">
            <legend style={labelStyle}>{t(`${K}.searchRange`)}</legend>
            {model.theta.map((x) => (
              <div key={x.name} className="grid grid-cols-[1fr_6.5rem_6.5rem] items-center gap-2 pt-1" style={small}>
                <span>{label(x)}</span>
                {(["lo", "hi"] as const).map((side) => (
                  <span key={side}>{number(`scen-${x.name}-${side}`, form.bounds[x.name][side], (v) => edit({ bounds: { ...form.bounds, [x.name]: { ...form.bounds[x.name], [side]: v } } }), { "aria-label": t(`${K}.field.${side}`, { x: named(t, "names", x.name) }) })}</span>
                ))}
              </div>
            ))}
          </fieldset>
          <Field id="scen-evals" label={t(`${K}.evals`)}>{number("scen-evals", form.nEvals, (v) => edit({ nEvals: v }))}</Field>
        </>
      )}
      {s === "verify_fine" ? <Field id="scen-ratio" label={t(`${K}.cellRatio`)}>{number("scen-ratio", form.cellRatio, (v) => edit({ cellRatio: v }))}</Field> : null}
      <Field id="scen-hours" label={t(`${K}.hours`)} hint={t(`${K}.hoursHint`)}>{number("scen-hours", form.maxHours, (v) => edit({ maxHours: v }), { placeholder: t(`${K}.hoursAuto`) })}</Field>
      <Field id="scen-name" label={t(`${K}.name`)}>
        <input id="scen-name" style={inputStyle} maxLength={120} value={form.title} onChange={(e) => edit({ title: e.target.value })} />
      </Field>
    </>
  );
}
