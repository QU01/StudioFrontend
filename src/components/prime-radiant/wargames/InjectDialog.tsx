"use client";
// Formulario «¿y si…?»: evento público, forzar una acción o información privada desde un turno de una
// corrida. Siempre se juega también la semilla del padre (b1); la revisión de costo la da el backend.
import { useState } from "react";
import type { Inject, InjectDelta, Scenario } from "@/lib/primeRadiant";
import { area, field, ghost, iconBtn, kicker, labelCls, pretty, primary, useWg } from "./shared";

export interface BranchRequest {
  turn: number;
  inject: Inject | null;
  runs: number;
}

const KINDS = ["event", "force_action", "private_intel"] as const;

export function InjectDialog({
  scenario, runId, turn: initialTurn, maxTurn, names, trackLabel, tracks, busy, disabled, onLaunch,
}: {
  scenario: Scenario | null;
  runId: string;
  turn: number;
  maxTurn: number;
  names: Record<string, string>;
  trackLabel: (id: string) => string;
  tracks: string[];
  busy: boolean;
  disabled: boolean;
  onLaunch: (req: BranchRequest) => void;
}) {
  const tr = useWg();
  const actors = scenario?.actors.map((a) => a.alias) ?? Object.keys(names);
  const menu = scenario?.action_menu ?? [];
  const events = [...new Set(menu.map((m) => m.event).filter((e): e is string => !!e))];
  const [turn, setTurn] = useState(Math.min(Math.max(1, initialTurn), maxTurn));
  const [kind, setKind] = useState<(typeof KINDS)[number] | "none">("event");
  const [text, setText] = useState(""), [actor, setActor] = useState(actors[0] ?? "");
  const [action, setAction] = useState(menu[0]?.id ?? ""), [target, setTarget] = useState("");
  const [event, setEvent] = useState(""), [deltas, setDeltas] = useState<InjectDelta[]>([]);
  const [runs, setRuns] = useState(2);
  const needsTarget = !!menu.find((m) => m.id === action)?.requires_target;
  const valid =
    kind === "none" ||
    (kind === "event" && (!!text.trim() || deltas.length > 0 || !!event)) ||
    (kind === "force_action" && !!actor && !!action && (!needsTarget || !!target)) ||
    (kind === "private_intel" && !!actor && !!text.trim());

  function build(): Inject | null {
    if (kind === "none") return null;
    if (kind === "event") return { turn, kind, text: text.trim(), deltas, event: event || null };
    if (kind === "force_action") return { turn, kind, actor, action, target: needsTarget ? target : null };
    return { turn, kind, actor, text: text.trim() };
  }

  return (
    <form
      className="min-w-0 space-y-4 rounded-[14px] border border-[var(--border)] bg-[var(--surface-1)] p-4"
      aria-label={tr("inject.title")}
      onSubmit={(e) => { e.preventDefault(); if (valid) onLaunch({ turn, inject: build(), runs }); }}
    >
      <div>
        <div className={kicker}>{tr("inject.origin", { run: runId, turn })}</div>
        <h3 className="mt-1 font-heading text-[20px] font-semibold tracking-[0.04em]">{tr("inject.title")}</h3>
        <p className="mt-1 text-[12.5px] text-[var(--ink-muted)]">{turn > 1 ? tr("inject.kept", { n: turn - 1, turn }) : tr("inject.fromStart")}</p>
      </div>
      <label className={labelCls}>
        {tr("inject.turn")}
        <select className={field} value={turn} onChange={(e) => setTurn(Number(e.target.value))}>
          {Array.from({ length: maxTurn }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <fieldset>
        <legend className={labelCls}>{tr("inject.kindLabel")}</legend>
        <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
          {[...KINDS, "none" as const].map((k) => (
            <label key={k} className={"flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border px-3 text-[13px] " + (kind === k ? "border-[var(--accent)] bg-[var(--surface-2)]" : "border-[var(--surface-3)]")}>
              <input type="radio" name="wr-inject-kind" className="h-4 w-4 accent-[var(--accent)]" checked={kind === k} onChange={() => setKind(k)} />
              {tr("inject.kind." + k)}
            </label>
          ))}
        </div>
      </fieldset>
      {(kind === "force_action" || kind === "private_intel") && (
        <label className={labelCls}>
          {tr("inject.actor")}
          <select className={field} value={actor} onChange={(e) => setActor(e.target.value)}>
            {actors.map((a) => <option key={a} value={a}>{names[a] ?? a}</option>)}
          </select>
        </label>
      )}
      {kind === "force_action" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelCls}>
            {tr("inject.action")}
            <select className={field} value={action} onChange={(e) => setAction(e.target.value)}>
              {menu.map((m) => <option key={m.id} value={m.id}>{pretty(m.id)}</option>)}
            </select>
          </label>
          {needsTarget && (
            <label className={labelCls}>
              {tr("inject.target")}
              <select className={field} value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value="">—</option>
                {actors.filter((a) => a !== actor).map((a) => <option key={a} value={a}>{names[a] ?? a}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
      {(kind === "event" || kind === "private_intel") && (
        <label className={labelCls}>
          {kind === "event" ? tr("inject.publicText") : tr("inject.privateText")}
          <textarea rows={3} maxLength={2000} className={area} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
      )}
      {kind === "event" && (
        <>
          {events.length > 0 && (
            <label className={labelCls}>
              {tr("inject.scenarioEvent")}
              <select className={field} value={event} onChange={(e) => setEvent(e.target.value)}>
                <option value="">—</option>
                {events.map((ev) => <option key={ev} value={ev}>{ev}</option>)}
              </select>
            </label>
          )}
          <fieldset>
            <legend className={labelCls}>{tr("inject.deltas")}</legend>
            <ul className="mt-1.5 space-y-2">
              {deltas.map((d, i) => (
                <li key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_76px_auto] gap-1.5">
                  <select aria-label={tr("inject.deltaActor", { n: i + 1 })} className={field + " mt-0"} value={d.actor} onChange={(e) => setDeltas(deltas.map((x, j) => (j === i ? { ...x, actor: e.target.value } : x)))}>
                    {actors.map((a) => <option key={a} value={a}>{names[a] ?? a}</option>)}
                  </select>
                  <select aria-label={tr("inject.deltaTrack", { n: i + 1 })} className={field + " mt-0"} value={d.track} onChange={(e) => setDeltas(deltas.map((x, j) => (j === i ? { ...x, track: e.target.value } : x)))}>
                    {tracks.map((t) => <option key={t} value={t}>{trackLabel(t)}</option>)}
                  </select>
                  <input aria-label={tr("inject.deltaValue", { n: i + 1 })} type="number" min={-3} max={3} step={0.5} className={field + " mt-0"} value={d.delta}
                    onChange={(e) => setDeltas(deltas.map((x, j) => (j === i ? { ...x, delta: Math.max(-3, Math.min(3, Number(e.target.value))) } : x)))} />
                  <button type="button" className={iconBtn} aria-label={tr("inject.removeDelta", { n: i + 1 })} onClick={() => setDeltas(deltas.filter((_, j) => j !== i))}>×</button>
                </li>
              ))}
            </ul>
            {deltas.length < 8 && actors.length > 0 && tracks.length > 0 && (
              <button type="button" className={ghost + " mt-2"} onClick={() => setDeltas([...deltas, { actor: actors[0], track: tracks[0], delta: -1 }])}>{tr("inject.addDelta")}</button>
            )}
          </fieldset>
        </>
      )}
      <label className={labelCls}>
        {tr("inject.newRuns")}
        <input type="number" min={0} max={10} className={field + " max-w-[120px]"} value={runs} onChange={(e) => setRuns(Math.max(0, Math.min(10, Number(e.target.value))))} />
        <span className="mt-1 block text-[11.5px] text-[var(--ink-dim)]">{tr("inject.sameSeedNote")}</span>
      </label>
      {!valid && <p className="text-[12px] text-[var(--warning)]">{tr("inject.incomplete." + kind)}</p>}
      <button type="submit" className={primary} disabled={busy || disabled || !valid}>{tr("inject.launch")}</button>
    </form>
  );
}
