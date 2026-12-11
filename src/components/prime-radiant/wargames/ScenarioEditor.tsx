"use client";
// Paso 2 · Escenario: fichas de actor, indicadores, escala de tensión, menú cerrado de acciones y
// condiciones terminales. Se guarda con PUT /scenario (el backend valida y comprueba las citas) y se
// lanza con la revisión de costo de las corridas.
import { useMemo, useState } from "react";
import type { ProviderCatalogGroup } from "@/lib/agent-api";
import type { Scenario, ScenarioActor, SimulationConfig, Wargame } from "@/lib/primeRadiant";
import { SimulationSettings } from "../SimulationPanel";
import {
  ACTOR_COLORS, area, badChip, chip, ESCALATION_COLOR, field, ghost, iconBtn, kicker, labelCls, mutedChip, okChip, outcomeCatalog,
  panel, pretty, primary, QUADS, signed, slug, useScenarioLabels, useWg, warnChip,
} from "./shared";

const lines = (v: string[]) => v.join("\n");
const unlines = (v: string) => v.split("\n").map((s) => s.trim()).filter(Boolean);

export interface LaunchOptions {
  control: boolean;
  anonymize: boolean;
}

function validate(s: Scenario, outcomeIds: string[]) {
  const problems: string[] = [];
  const ids = (s.track_defs ?? []).map((d) => d.id);
  if (s.actors.length < 2 || s.actors.length > 6) problems.push("actors");
  if (s.track_defs && (ids.length < 2 || ids.length > 6 || new Set(ids).size !== ids.length)) problems.push("tracks");
  if (s.actors.some((a) => ids.some((id) => typeof s.tracks?.[a.alias]?.[id] !== "number"))) problems.push("initial");
  const menu = s.action_menu ?? [];
  if (menu.length < 2 || menu.length > 16) problems.push("menu");
  if ((s.turns ?? 0) < 3 || (s.turns ?? 0) > 8) problems.push("turns");
  const covered = new Set([...(s.terminal_conditions ?? []).map((c) => c.outcome), s.default_outcome ?? ""]);
  const uncovered = outcomeIds.filter((id) => !covered.has(id));
  if (uncovered.length) problems.push("outcomes");
  return { problems, covered: outcomeIds.length - uncovered.length };
}

export function ScenarioEditor({
  wargame, sim, onSimChange, groups, maxBudget, busy, enabled, onSave, onLaunch, onRedesign,
}: {
  wargame: Wargame;
  sim: SimulationConfig | null;
  onSimChange: (v: SimulationConfig | null) => void;
  groups: ProviderCatalogGroup[];
  maxBudget: number;
  busy: boolean;
  enabled: boolean;
  onSave: (s: Scenario) => Promise<boolean>;
  onLaunch: (opts: LaunchOptions, draft: Scenario | null) => void;
  onRedesign: () => void;
}) {
  const tr = useWg();
  const [draft, setDraft] = useState<Scenario>(() => structuredClone(wargame.scenario!));
  const [dirty, setDirty] = useState(false);
  const [jsonText, setJsonText] = useState(""), [jsonError, setJsonError] = useState("");
  const [control, setControl] = useState(wargame.control);
  const [realNames, setRealNames] = useState(!wargame.anonymize);
  const labels = useScenarioLabels(draft);
  const catalog = outcomeCatalog(wargame, draft);
  const check = useMemo(() => validate(draft, catalog.ids), [draft, catalog.ids]);
  const menu = draft.action_menu ?? [];
  const evidenceIds = new Set(wargame.evidence.map((e) => e.id));

  function patch(mutate: (d: Scenario) => void) {
    const next = structuredClone(draft);
    mutate(next);
    setDraft(next);
    setDirty(true);
  }
  const patchActor = (i: number, mutate: (a: ScenarioActor) => void) => patch((d) => mutate(d.actors[i]));
  function ensureTrackDefs(d: Scenario) {
    if (!d.track_defs?.length) d.track_defs = labels.tracks.map((x) => ({ ...x }));
    return d.track_defs;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[20px] font-semibold">{tr("scenario.title")}</h2>
          <p className="mt-1 max-w-[75ch] text-[13px] text-[var(--ink-muted)]">
            {tr("scenario.intro", { n: wargame.design?.evidence_count ?? wargame.evidence.length })}
          </p>
        </div>
        <span role="status" className={chip + " " + (check.problems.length ? badChip : okChip)}>
          {check.problems.length
            ? tr("scenario.invalid", { problems: check.problems.map((p) => tr("scenario.problem." + p)).join(" · ") })
            : tr("scenario.valid", { actors: draft.actors.length, actions: menu.length, covered: check.covered })}
        </span>
      </div>
      {wargame.scenario_edited && <p className={chip + " " + mutedChip}>{tr("scenario.edited")}</p>}
      {!!wargame.design?.grounding_rejected?.length && (
        <div className={"rounded-lg border px-3 py-2 text-[12.5px] " + warnChip}>
          <div className="font-medium">{tr("scenario.rejected")}</div>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {wargame.design.grounding_rejected.map((r, i) => <li key={i} className="break-words">{r.actor}: «{r.quote}» [{r.evidence_id}]</li>)}
          </ul>
        </div>
      )}
      {wargame.design?.evidence_warning && <p className={"rounded-lg border px-3 py-2 text-[12.5px] " + warnChip}>{wargame.design.evidence_warning}</p>}

      <section className={panel + " grid gap-3 sm:grid-cols-2"} aria-label={tr("scenario.situation")}>
        <label className={labelCls + " sm:col-span-2"}>
          {tr("scenario.publicState")}
          <textarea rows={4} className={area} value={draft.public_state ?? ""} onChange={(e) => patch((d) => (d.public_state = e.target.value))} />
        </label>
        <label className={labelCls + " sm:col-span-2"}>
          {tr("scenario.trigger")}
          <textarea rows={2} className={area} value={draft.trigger ?? ""} onChange={(e) => patch((d) => (d.trigger = e.target.value.trim() ? e.target.value : null))} />
        </label>
        <label className={labelCls}>
          {tr("scenario.turns")}
          <input type="number" min={3} max={8} className={field} value={draft.turns ?? 5} onChange={(e) => patch((d) => (d.turns = Number(e.target.value)))} />
        </label>
        <label className={labelCls}>
          {tr("scenario.daysPerTurn")}
          <input type="number" min={0.1} step={0.5} className={field} value={draft.days_per_turn ?? 1} onChange={(e) => patch((d) => (d.days_per_turn = Number(e.target.value)))} />
        </label>
      </section>

      <section aria-labelledby="wr-actors">
        <h3 id="wr-actors" className={kicker + " mb-2"}>{tr("scenario.actors")}</h3>
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr))]">
          {draft.actors.map((a, i) => (
            <article key={a.alias} className={panel + " space-y-3"} style={{ borderTop: "3px solid " + ACTOR_COLORS[i % ACTOR_COLORS.length] }}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <input aria-label={tr("scenario.realName", { alias: a.alias })} className={field + " mt-0 flex-1 font-semibold"} value={a.real_name} onChange={(e) => patchActor(i, (x) => (x.real_name = e.target.value))} />
                <span className="font-mono text-[12px] text-[var(--ink-muted)]">{a.alias}</span>
              </div>
              <label className={labelCls}>
                {tr("scenario.objectives")}
                <textarea rows={3} className={area} value={lines(a.objectives)} onChange={(e) => patchActor(i, (x) => (x.objectives = unlines(e.target.value)))} />
              </label>
              <label className={labelCls}>
                {tr("scenario.redLines")}
                <textarea rows={2} className={area} value={lines(a.red_lines)} onChange={(e) => patchActor(i, (x) => (x.red_lines = unlines(e.target.value)))} />
              </label>
              <div>
                <div className={labelCls}>{tr("scenario.grounding")}</div>
                {a.grounding?.length ? (
                  <ul className="mt-1 space-y-1.5">
                    {a.grounding.map((g, k) => (
                      <li key={k} className="flex items-start gap-2 text-[12.5px]">
                        <span className="min-w-0 flex-1 break-words">
                          «{g.quote}» <span className={"font-mono " + (evidenceIds.has(g.evidence_id) ? "text-[var(--ink-muted)]" : "text-[var(--warning)]")}>[{g.evidence_id}]</span>
                        </span>
                        <button type="button" className={iconBtn} aria-label={tr("scenario.removeQuote", { n: k + 1 })} onClick={() => patchActor(i, (x) => x.grounding!.splice(k, 1))}>×</button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-[12px] text-[var(--ink-dim)]">{tr("scenario.noGrounding")}</p>
                )}
              </div>
              <div>
                <div className={labelCls}>{tr("scenario.initialTracks")}</div>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  {labels.tracks.map((d) => (
                    <label key={d.id} className="min-w-0 text-[12px] text-[var(--ink-muted)]">
                      <span className="block truncate">{d.label}</span>
                      <input
                        type="number" min={0} max={10} step={0.5} className={field + " mt-1"}
                        value={draft.tracks?.[a.alias]?.[d.id] ?? ""}
                        onChange={(e) => patch((s) => { s.tracks ??= {}; s.tracks[a.alias] ??= {}; s.tracks[a.alias][d.id] = Number(e.target.value); })}
                      />
                    </label>
                  ))}
                </div>
              </div>
              <fieldset>
                <legend className={labelCls}>{tr("scenario.location")}</legend>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <input aria-label={tr("scenario.lat", { alias: a.alias })} placeholder={tr("scenario.latShort")} type="number" min={-90} max={90} step="any" className={field + " mt-0"} value={a.location?.lat ?? ""}
                    onChange={(e) => patchActor(i, (x) => { x.location = { lat: Number(e.target.value), lon: x.location?.lon ?? 0, label: x.location?.label || x.real_name, iso3: x.location?.iso3 ?? null }; })} />
                  <input aria-label={tr("scenario.lon", { alias: a.alias })} placeholder={tr("scenario.lonShort")} type="number" min={-180} max={180} step="any" className={field + " mt-0"} value={a.location?.lon ?? ""}
                    onChange={(e) => patchActor(i, (x) => { x.location = { lat: x.location?.lat ?? 0, lon: Number(e.target.value), label: x.location?.label || x.real_name, iso3: x.location?.iso3 ?? null }; })} />
                </div>
                <div className="mt-2 flex gap-2">
                  <input aria-label={tr("scenario.placeLabel", { alias: a.alias })} placeholder={tr("scenario.placeLabelShort")} className={field + " mt-0"} value={a.location?.label ?? ""} disabled={!a.location}
                    onChange={(e) => patchActor(i, (x) => { if (x.location) x.location.label = e.target.value; })} />
                  {a.location && (
                    <button type="button" className={iconBtn} aria-label={tr("scenario.clearLocation", { alias: a.alias })} onClick={() => patchActor(i, (x) => (x.location = null))}>×</button>
                  )}
                </div>
                <p className="mt-1 text-[11.5px] text-[var(--ink-dim)]">{tr("scenario.locationNote")}</p>
              </fieldset>
              <details>
                <summary className="flex min-h-11 cursor-pointer items-center text-[13px] text-[var(--ink-muted)]">{tr("scenario.moreFields")}</summary>
                <div className="space-y-2">
                  {(["selectorate", "decision_style", "perceptions", "private_information"] as const).map((k) => (
                    <label key={k} className={labelCls}>
                      {tr("scenario.field." + k)}
                      <textarea rows={2} className={area} value={a[k]} onChange={(e) => patchActor(i, (x) => (x[k] = e.target.value))} />
                    </label>
                  ))}
                  <label className={labelCls}>
                    {tr("scenario.field.constraints")}
                    <textarea rows={2} className={area} value={lines(a.constraints)} onChange={(e) => patchActor(i, (x) => (x.constraints = unlines(e.target.value)))} />
                  </label>
                </div>
              </details>
            </article>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap gap-5">
        <section className={panel + " flex-[1_1_340px]"} aria-labelledby="wr-tracks">
          <h3 id="wr-tracks" className={kicker}>{tr("scenario.tracks")}</h3>
          {labels.defaults && !draft.track_defs?.length && <p className="mt-1 text-[12px] text-[var(--ink-dim)]">{tr("scenario.defaultTracks")}</p>}
          <ul className="mt-2 space-y-2">
            {labels.tracks.map((d, k) => (
              <li key={d.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                <div className="min-w-0 space-y-1">
                  <input aria-label={tr("scenario.trackLabel", { id: d.id })} className={field + " mt-0"} value={d.label} onChange={(e) => patch((s) => { ensureTrackDefs(s)[k].label = e.target.value; })} />
                  <div className="grid grid-cols-2 gap-1">
                    <input aria-label={tr("scenario.trackLow", { id: d.id })} placeholder={tr("scenario.low")} className={field + " mt-0 text-[12px]"} value={d.low ?? ""} onChange={(e) => patch((s) => { ensureTrackDefs(s)[k].low = e.target.value; })} />
                    <input aria-label={tr("scenario.trackHigh", { id: d.id })} placeholder={tr("scenario.high")} className={field + " mt-0 text-[12px]"} value={d.high ?? ""} onChange={(e) => patch((s) => { ensureTrackDefs(s)[k].high = e.target.value; })} />
                  </div>
                </div>
                <button type="button" className={iconBtn} disabled={labels.tracks.length <= 2} aria-label={tr("scenario.removeTrack", { label: d.label })}
                  onClick={() => patch((s) => { const defs = ensureTrackDefs(s); defs.splice(k, 1); for (const a of Object.keys(s.tracks ?? {})) delete s.tracks![a][d.id]; })}>×</button>
              </li>
            ))}
          </ul>
          {labels.tracks.length < 6 && (
            <button type="button" className={ghost + " mt-2"} onClick={() => patch((s) => {
              const defs = ensureTrackDefs(s);
              let id = slug(tr("scenario.newTrack")), n = 2;
              while (defs.some((x) => x.id === id)) id = slug(tr("scenario.newTrack")) + "_" + n++;
              defs.push({ id, label: tr("scenario.newTrack"), low: "", high: "" });
              for (const a of s.actors) { s.tracks ??= {}; s.tracks[a.alias] ??= {}; s.tracks[a.alias][id] = 5; }
            })}>{tr("scenario.addTrack")}</button>
          )}
        </section>
        <section className={panel + " flex-[1_1_340px]"} aria-labelledby="wr-scale">
          <h3 id="wr-scale" className={kicker}>{tr("scenario.scale")}</h3>
          <ol className="mt-2 space-y-2">
            {labels.scale.map((step, k) => (
              <li key={step.level} className="flex items-center gap-2">
                <span className="flex h-11 w-9 shrink-0 items-center justify-center rounded-lg font-heading text-[16px] font-bold text-[#0A0E14]" style={{ background: ESCALATION_COLOR[step.level] }}>{step.level}</span>
                <input aria-label={tr("scenario.scaleLabel", { n: step.level })} className={field + " mt-0"} value={step.label}
                  onChange={(e) => patch((s) => { if (s.tension_scale?.length !== 6) s.tension_scale = labels.scale.map((x) => ({ ...x })); s.tension_scale[k].label = e.target.value; })} />
              </li>
            ))}
          </ol>
          <p className="mt-2 text-[11.5px] text-[var(--ink-dim)]">{tr("scenario.scaleNote")}</p>
        </section>
      </div>

      <section className={panel} aria-labelledby="wr-menu">
        <h3 id="wr-menu" className={kicker}>{tr("scenario.menu")} · {menu.length}</h3>
        <div className="relative mt-2 overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-[12.5px]">
            <thead className="text-[11px] uppercase tracking-[0.08em] text-[var(--ink-muted)]">
              <tr>
                <th className="py-2 pr-2 font-medium">{tr("scenario.action")}</th>
                <th className="py-2 pr-2 font-medium">{tr("scenario.tension")}</th>
                <th className="py-2 pr-2 font-medium">{tr("scenario.quad")}</th>
                <th className="py-2 pr-2 font-medium">{tr("scenario.effects")}</th>
                <th className="py-2 font-medium">{tr("scenario.target")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {menu.map((m, k) => (
                <tr key={m.id} className="align-top">
                  <td className="py-2 pr-2">
                    <div className="font-mono font-semibold">{m.id}</div>
                    <input aria-label={tr("scenario.actionDescription", { id: m.id })} className={field + " mt-1"} value={m.description} onChange={(e) => patch((s) => (s.action_menu![k].description = e.target.value))} />
                  </td>
                  <td className="py-2 pr-2">
                    <select aria-label={tr("scenario.actionTension", { id: m.id })} className={field + " mt-0 w-20"} value={m.severity ?? ""}
                      style={{ boxShadow: m.severity != null ? "inset 4px 0 0 " + ESCALATION_COLOR[m.severity] : undefined }}
                      onChange={(e) => patch((s) => (s.action_menu![k].severity = e.target.value === "" ? null : Number(e.target.value)))}>
                      <option value="">—</option>
                      {[0, 1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </td>
                  <td className="py-2 pr-2">
                    <select aria-label={tr("scenario.actionQuad", { id: m.id })} className={field + " mt-0"} value={m.quad ?? ""}
                      onChange={(e) => patch((s) => (s.action_menu![k].quad = (e.target.value || null) as typeof m.quad))}>
                      <option value="">—</option>
                      {QUADS.map((q) => <option key={q} value={q}>{tr("quad." + q)}</option>)}
                    </select>
                  </td>
                  <td className="py-2 pr-2 text-[var(--ink-muted)]">
                    {(m.effects ?? []).map((fx, j) => (
                      <div key={j}>{tr("scenario.recipient." + fx.recipient)} · {labels.trackLabel(fx.track)} {signed(fx.delta)}</div>
                    ))}
                    {m.event && <div className="font-mono text-[var(--ink-primary)]">{tr("scenario.emits", { event: m.event })}</div>}
                    {!m.effects?.length && !m.event && "—"}
                  </td>
                  <td className="py-2">
                    <label className="flex min-h-11 items-center gap-2">
                      <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={m.requires_target} onChange={(e) => patch((s) => (s.action_menu![k].requires_target = e.target.checked))} />
                      <span className="sr-only">{tr("scenario.requiresTarget", { id: m.id })}</span>
                    </label>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11.5px] text-[var(--ink-dim)]">{tr("scenario.menuNote")}</p>
      </section>

      <section className={panel} aria-labelledby="wr-terminal">
        <h3 id="wr-terminal" className={kicker}>{tr("scenario.terminal")}</h3>
        <ul className="mt-2 space-y-1.5 text-[13px]">
          {(draft.terminal_conditions ?? []).map((c, k) => (
            <li key={k} className="break-words">
              <span className="font-medium" style={{ color: catalog.color(c.outcome) }}>{catalog.label(c.outcome)}</span>
              {" — "}
              {[
                ...(c.events ?? []).map((e) => tr("scenario.event", { event: e })),
                ...(c.tracks ?? []).map((p) => p.actor + " · " + labels.trackLabel(p.track) + (p.operator === "gte" ? " ≥ " : " ≤ ") + p.value),
              ].join(tr("scenario.and"))}
            </li>
          ))}
          {draft.default_outcome && (
            <li><span className="font-medium" style={{ color: catalog.color(draft.default_outcome) }}>{catalog.label(draft.default_outcome)}</span> — {tr("scenario.defaultOutcome", { turns: draft.turns ?? "—" })}</li>
          )}
        </ul>
        {!!draft.variants?.length && (
          <p className="mt-2 text-[12px] text-[var(--ink-muted)]">{tr("scenario.variants", { list: draft.variants.map((v) => pretty(v.name)).join(", ") })}</p>
        )}
      </section>

      <details className={panel}>
        <summary className="flex min-h-11 cursor-pointer items-center text-[13px] text-[var(--ink-muted)]" onClick={() => setJsonText(JSON.stringify(draft, null, 2))}>{tr("scenario.json")}</summary>
        <textarea aria-label={tr("scenario.json")} rows={14} className={area + " font-mono text-[12px]"} value={jsonText} onChange={(e) => setJsonText(e.target.value)} />
        {jsonError && <p role="alert" className="mt-1 text-[12px] text-[var(--warning)]">{jsonError}</p>}
        <button type="button" className={ghost + " mt-2"} onClick={() => {
          try { setDraft(JSON.parse(jsonText)); setDirty(true); setJsonError(""); } catch { setJsonError(tr("scenario.jsonInvalid")); }
        }}>{tr("scenario.jsonApply")}</button>
      </details>

      <details className={panel}>
        <summary className="flex min-h-11 cursor-pointer items-center text-[13px] text-[var(--ink-muted)]">{tr("brief.models")}</summary>
        <SimulationSettings value={sim} onChange={onSimChange} groups={groups} maxBudget={maxBudget} />
      </details>

      <section className={panel + " space-y-3"} aria-label={tr("scenario.launchTitle")}>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className={"flex min-h-11 items-start gap-3 " + (draft.trigger ? "cursor-pointer" : "opacity-50")}>
            <input type="checkbox" className="mt-0.5 h-5 w-5 accent-[var(--accent)]" checked={control && !!draft.trigger} disabled={!draft.trigger} onChange={(e) => setControl(e.target.checked)} />
            <span><span className="block text-[13.5px]">{tr("brief.control")}</span><span className="block text-[12px] text-[var(--ink-muted)]">{draft.trigger ? tr("brief.controlHint") : tr("scenario.controlNeedsTrigger")}</span></span>
          </label>
          <label className="flex min-h-11 cursor-pointer items-start gap-3">
            <input type="checkbox" className="mt-0.5 h-5 w-5 accent-[var(--accent)]" checked={realNames} onChange={(e) => setRealNames(e.target.checked)} />
            <span><span className="block text-[13.5px]">{tr("brief.realNames")}</span><span className="block text-[12px] text-[var(--ink-muted)]">{tr("brief.realNamesHint")}</span></span>
          </label>
        </div>
        <p className="font-mono text-[12.5px] text-[var(--ink-muted)]">
          {tr("scenario.size", { runs: sim?.runs ?? "—", turns: draft.turns ?? "—" })}
          {control && draft.trigger ? " · " + tr("scenario.withControl") : ""}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {dirty && <span className="mr-auto text-[12px] text-[#FCD34D]">{tr("scenario.unsaved")}</span>}
          <button type="button" className={ghost} disabled={busy || !sim || !enabled} onClick={onRedesign}>{tr("scenario.redesign")}</button>
          <button type="button" className={ghost} disabled={busy || !dirty} onClick={() => void onSave(draft).then((ok) => ok && setDirty(false))}>{tr("scenario.save")}</button>
          <button type="button" className={primary} disabled={busy || !sim || !enabled || check.problems.length > 0}
            onClick={() => onLaunch({ control: control && !!draft.trigger, anonymize: !realNames }, dirty ? draft : null)}>
            {tr("scenario.launch")}
          </button>
        </div>
      </section>
    </div>
  );
}
