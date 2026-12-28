"use client";

// «Crear modelo desde un lazo aeroelástico»: qué variables se mueven y entre qué valores. No remalla nada.

import { useState } from "react";
import { createLoopModel, fromModel, show, toModel, withUnit, type LoopModelMade, type LoopOption, type LoopVariable } from "@/lib/mdaoScenarios";
import { useT } from "@/lib/i18n";
import { Notice, Panel, PanelHeader } from "@/components/phy/ui";
import { BUTTON, Field, ghostStyle, inputStyle, labelStyle, monoStyle } from "./parts";
import { named } from "./ScenarioViews";

type Row = { on: boolean; lo: string; hi: string };
const small = { ...monoStyle, fontSize: "13px" };
const K = "mdao.scen.loop";
const rowsOf = (job: LoopOption | undefined): Record<string, Row> =>
  Object.fromEntries((job?.variables ?? []).map((v) => [v.name, { on: true, lo: show(fromModel(v.lo, v.input), 4), hi: show(fromModel(v.hi, v.input), 4) }]));

export function LoopModelForm({ loops, onCreated }: { loops: LoopOption[]; onCreated: (made: LoopModelMade) => void }) {
  const t = useT();
  const [picked, setPicked] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, Row>>({});
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<LoopModelMade | null>(null);
  const [error, setError] = useState<string | null>(null);

  const job = loops.find((l) => l.job_id === picked) ?? loops.find((l) => !l.reason) ?? loops[0];
  const rows = { ...rowsOf(job), ...edits };
  const title = name ?? job?.title ?? "";
  const chosen = (job?.variables ?? []).filter((v) => rows[v.name].on);
  const ready = !!job && !job.reason && !!title.trim() && chosen.length > 0 && chosen.every((v) => rows[v.name].lo !== "" && rows[v.name].hi !== "");
  const set = (v: LoopVariable, patch: Partial<Row>) => setEdits((e) => ({ ...e, [v.name]: { ...rows[v.name], ...patch } }));

  const create = async () => {
    if (!job) return;
    setBusy(true);
    setError(null);
    setMade(null);
    try {
      const out = await createLoopModel({
        job_id: job.job_id,
        name: title,
        variables: Object.fromEntries(chosen.map((v) => [v.name, { lo: toModel(Number(rows[v.name].lo), v.input), hi: toModel(Number(rows[v.name].hi), v.input) }])),
      });
      setMade(out);
      onCreated(out);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel>
      <PanelHeader title={t(`${K}.title`)} />
      <span style={small}>{t(`${K}.hint`)}</span>
      {!job ? <Notice tone="info">{t(`${K}.none`)}</Notice> : (
        <>
          <Field id="scen-loop" label={t(`${K}.source`)}>
            <select id="scen-loop" style={inputStyle} value={job.job_id} onChange={(e) => { setPicked(e.target.value); setEdits({}); setName(null); setMade(null); }}>
              {loops.map((l) => <option key={l.job_id} value={l.job_id}>{`${l.title} · ${new Date(l.created_at).toLocaleString()}`}</option>)}
            </select>
          </Field>
          {job.reason ? <Notice tone="warn">{job.reason}</Notice> : null}
          <fieldset className="flex flex-col gap-2">
            <legend style={labelStyle}>{t(`${K}.variables`)}</legend>
            {job.variables.map((v) => {
              const label = named(t, "names", v.name), row = rows[v.name];
              return (
                <div key={v.name} className="flex flex-wrap items-center gap-2 pt-1.5" style={small}>
                  <label className="flex w-44 items-center gap-1.5">
                    <input type="checkbox" checked={row.on} onChange={(e) => set(v, { on: e.target.checked })} />
                    <span>{label}<span className="block" style={{ color: "var(--ink-dim)" }}>{t(`${K}.now`, { v: withUnit(show(fromModel(v.value, v.input), 4), v.input.unit) })}</span></span>
                  </label>
                  {(["lo", "hi"] as const).map((side) => (
                    <input key={side} type="number" step="any" aria-label={t(`mdao.scen.field.${side}`, { x: label })} style={{ ...inputStyle, width: "6.5rem" }} disabled={!row.on} value={row[side]} onChange={(e) => set(v, { [side]: e.target.value })} />
                  ))}
                  <span>{v.input.unit === "1" ? "" : v.input.unit === "deg" ? "°" : v.input.unit}</span>
                </div>
              );
            })}
            {Object.entries(job.blocked).map(([n, why]) => <span key={n} style={{ ...small, color: "var(--ink-dim)" }}>{t(`${K}.locked`, { x: named(t, "names", n), why })}</span>)}
          </fieldset>
          <Field id="scen-loop-name" label={t("mdao.aero.name")}>
            <input id="scen-loop-name" style={inputStyle} maxLength={80} value={title} onChange={(e) => setName(e.target.value)} />
          </Field>
          {error ? <Notice tone="err">{error}</Notice> : null}
          {made ? (
            <Notice tone={made.flat.length ? "warn" : "info"}>
              {[t(`${K}.${made.existing ? "existing" : "created"}`, { model: made.model }), made.flat.length ? t(`${K}.flat`) : "", made.neighbours.length ? t(`${K}.neighbours`, { n: made.neighbours.length }) : ""].filter(Boolean).join("\n")}
            </Notice>
          ) : null}
          <button type="button" data-testid="scen-loop-create" className={`${BUTTON} justify-center`} style={ghostStyle} disabled={busy || !ready} onClick={() => void create()}>{t(`${K}.create`)}</button>
        </>
      )}
    </Panel>
  );
}
