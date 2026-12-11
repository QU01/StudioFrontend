"use client";
// Paso 3 · Sala de mando: mapa (o grafo) con los arcos del turno, escalera de tensión, transporte,
// teletipo e indicadores; a la derecha desenlaces con intervalo, rejilla de corridas, árbol de ramas
// y diagnóstico de sesgos. «Análisis» reutiliza el grafo y el detalle del reproductor; «¿Y si…?» abre
// la rama desde el turno elegido.
import { useEffect, useMemo, useState } from "react";
import type { Wargame, WargameSimulation } from "@/lib/primeRadiant";
import { SimulationGraph, type Selection } from "../SimulationGraph";
import { SimulationDetail } from "../SimulationDetail";
import { AlertLadder } from "./AlertLadder";
import { BOARD_CSS, type BoardArc } from "./ActionLayer";
import { BiasPanel } from "./BiasPanel";
import { BranchCompare } from "./BranchCompare";
import { BranchTree, statusChip } from "./BranchTree";
import { DyadMatrix } from "./DyadMatrix";
import { InjectDialog, type BranchRequest } from "./InjectDialog";
import { OutcomeBoard } from "./OutcomeBoard";
import { RelationBoard } from "./RelationBoard";
import { RunGrid } from "./RunGrid";
import { TrackBoard } from "./TrackBoard";
import { Teletype } from "./Teletype";
import { SPEEDS, Transport } from "./Transport";
import { WorldBoard, type Located } from "./WorldBoard";
import {
  actorColorMap, actorsOf, actorTension, badChip, chip, ESCALATION_COLOR, ghost, levelColor, mutedChip, outcomeCatalog, pretty,
  primary, turnLevel, useScenarioLabels, useWg, warnChip, type Transcript,
} from "./shared";

type Mode = "room" | "analysis" | "branch";

export function WarRoom({
  wargame, sim, transcript, transcripts, onOpenSim, onOpenScenario, onBranch, onNeedTranscript, busy, canLaunch, phase,
}: {
  wargame: Wargame;
  sim: WargameSimulation | undefined;
  transcript: Transcript | undefined;
  transcripts: Record<string, Transcript>;
  onOpenSim: (simId: string) => void;
  onOpenScenario: () => void;
  onBranch: (req: BranchRequest & { sim_id: string; run_id: string }) => void;
  /** Asks the parent to load a transcript the comparison needs. */
  onNeedTranscript: (simId: string) => void;
  busy: boolean;
  canLaunch: boolean;
  /** Phase of the live job when it belongs to this simulation. */
  phase: string | null;
}) {
  const tr = useWg();
  const [mode, setMode] = useState<Mode>("room");
  const [runPick, setRunPick] = useState("");
  const [turnPick, setTurnPick] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [boardPref, setBoardPref] = useState<"map" | "graph" | null>(null);
  const [selection, setSelection] = useState<Selection>(null);

  const scenario = transcript?.scenario ?? wargame.scenario;
  const labels = useScenarioLabels(scenario);
  const runs = useMemo(() => transcript?.runs ?? [], [transcript]);
  const run = runs.find((r) => r.id === runPick) ?? runs[0];
  const turns = run?.turns ?? [];
  const ti = Math.max(0, Math.min(turnPick, turns.length - 1));
  const turn = turns[ti];
  const aliases = actorsOf(scenario, run);
  const colors = actorColorMap(aliases);
  const names: Record<string, string> = {};
  for (const a of scenario?.actors ?? []) names[a.alias] = a.real_name || a.alias;
  const catalog = outcomeCatalog(wargame, scenario, Object.keys(transcript?.result?.frequencies ?? sim?.result?.frequencies ?? {}));
  const result = transcript?.result ?? sim?.result ?? null;
  const computed = !!turn?.tension && Object.keys(turn.tension).length > 0;

  // Autoplay: one turn per (1.6 s / speed); it stops by itself on the last turn.
  const isPlaying = playing && ti < turns.length - 1;
  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => setTurnPick((t) => t + 1), 1600 / speed);
    return () => clearInterval(timer);
  }, [isPlaying, speed]);

  const located: Located[] = useMemo(
    () => (scenario?.actors ?? []).filter((a) => a.location).map((a) => ({ alias: a.alias, lat: a.location!.lat, lon: a.location!.lon })),
    [scenario],
  );
  const useMap = boardPref ? boardPref === "map" && located.length >= 2 : located.length >= 2;

  const arcs: BoardArc[] = [];
  if (turn) {
    for (const [alias, act] of Object.entries(turn.actions))
      if (act.target && aliases.includes(act.target))
        arcs.push({ from: alias, to: act.target, kind: "action", color: levelColor(actorTension(turn, alias) ?? turnLevel(turn)), failed: turn.successes?.[alias] === false });
    for (const m of turn.messages ?? []) if (aliases.includes(m.from) && aliases.includes(m.to)) arcs.push({ from: m.from, to: m.to, kind: "message", color: "#9BE0F5" });
  }
  const receivers = new Set((turn?.messages ?? []).map((m) => m.to));
  const boardActors = aliases.map((a) => {
    const l = actorTension(turn, a);
    return { alias: a, name: a + (names[a] && names[a] !== a ? " · " + names[a] : ""), color: colors[a], ring: l === null ? null : ESCALATION_COLOR[l], pulse: receivers.has(a) };
  });
  const byActor: Record<string, number | null> = {};
  for (const a of aliases) byActor[a] = actorTension(turn, a);
  const day = turn && scenario?.days_per_turn ? Math.round(turn.turn * scenario.days_per_turn) : null;
  const headline = turn?.events?.[0] ? pretty(turn.events[0]) : turn ? labels.tensionLabel(turnLevel(turn) ?? 1) : "";
  const providers = new Set((transcript?.config?.actor_pool ?? []).map((m) => m.provider));
  const boardLabel = tr(useMap ? "board.mapLabel" : "board.graphLabel", { turn: turn?.turn ?? "—", n: arcs.filter((a) => a.kind === "action").length });
  const parentSim = sim?.parent ? wargame.simulations.find((s) => s.sim_id === sim.parent!.sim_id) : undefined;
  const branchOfThis = sim?.kind === "branch" ? sim : [...wargame.simulations].reverse().find((s) => s.parent?.sim_id === sim?.sim_id && s.parent?.run_id === run?.id);

  // The comparison needs both transcripts: the branch (b1) and its parent run.
  const needBranch = mode === "branch" && branchOfThis ? branchOfThis.sim_id : "";
  const needParent = mode === "branch" && branchOfThis?.parent ? branchOfThis.parent.sim_id : "";
  useEffect(() => {
    if (needBranch) onNeedTranscript(needBranch);
    if (needParent) onNeedTranscript(needParent);
  }, [needBranch, needParent, onNeedTranscript]);

  function pickTurn(i: number) {
    setTurnPick(Math.max(0, Math.min(i, turns.length - 1)));
    setSelection({ kind: "turn", turn: i });
  }

  return (
    <div className="space-y-4">
      <style>{BOARD_CSS}</style>
      <section className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="min-w-0 flex-[1_1_420px]">
          <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-muted)]">
            {tr("room.kicker", { id: (sim?.sim_id ?? "").slice(0, 8) || "—", kind: tr("simKind." + (sim?.kind ?? "runs")) })}
          </div>
          <h2 className="mt-1 break-words font-heading text-[22px] font-semibold tracking-[0.04em]">{wargame.title}</h2>
          <div className="mt-2 flex flex-wrap gap-1.5 text-[12px] text-[var(--ink-muted)]">
            <span className={chip + " " + mutedChip}>{tr("kind." + wargame.kind)} · {(transcript?.anonymized ?? sim?.anonymized ?? true) ? tr("room.anonymized") : tr("room.realNames")}</span>
            <span className={chip + " " + mutedChip}>{tr("room.size", { runs: runs.length || sim?.runs || 0, turns: scenario?.turns ?? turns.length, days: scenario?.days_per_turn ?? 1 })}</span>
            <span className={chip + " " + mutedChip}>{tr("room.actors", { n: aliases.length })}{providers.size ? " · " + tr("room.providers", { n: providers.size }) : ""}</span>
            {transcript?.sampling && (
              <span className={chip + " " + mutedChip}>
                {transcript.sampling.fixed && transcript.sampling.temperature != null ? tr("room.temperature", { t: transcript.sampling.temperature }) : tr("room.temperatureDefault")}
              </span>
            )}
            {sim && <span className={chip + " " + statusChip(sim.status)}>{tr("status." + sim.status)}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={ghost} onClick={onOpenScenario}>{tr("room.viewScenario")}</button>
          <div role="tablist" aria-label={tr("room.modes")} className="flex gap-1 rounded-[10px] border border-[var(--surface-3)] p-1">
            {(["room", "analysis"] as const).map((m) => (
              <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
                className={"min-h-10 rounded-lg px-3 text-sm " + (mode === m ? "bg-[var(--surface-3)] font-medium" : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]")}>
                {tr("room.mode." + m)}
              </button>
            ))}
          </div>
          <button type="button" className={primary} disabled={!run || !turns.length} onClick={() => setMode("branch")}>{tr("room.whatIf")}</button>
        </div>
      </section>

      {sim && sim.status === "running" && (
        <p role="status" className={"rounded-lg border px-3 py-2 text-[13px] " + warnChip}>
          {tr("room.running", { phase: tr("phase." + (phase ?? "simulation")), turns: turns.length })}
        </p>
      )}
      {sim && ["failed", "interrupted", "simulation_skipped"].includes(sim.status) && (
        <p role="alert" className={"break-words rounded-lg border px-3 py-2 text-[13px] " + badChip}>
          {tr("status." + sim.status)}{sim.code ? " · " + sim.code : ""}{sim.message ? ": " + sim.message : ""}
        </p>
      )}
      {!!transcript?.failures?.length && (
        <ul className={"rounded-lg border px-3 py-2 text-[12.5px] " + warnChip}>
          {transcript.failures.map((f, i) => <li key={i} className="break-words">{f.code}: {f.message}</li>)}
        </ul>
      )}
      {!transcript && sim && <p className="text-[13px] text-[var(--ink-muted)]">{tr("room.loading")}</p>}

      <div className="flex flex-wrap gap-4">
        <div className="flex min-w-0 flex-[999_1_620px] flex-col gap-4">
          {mode === "branch" && run && sim && (
            <div className="flex flex-wrap gap-4">
              <div className="min-w-0 flex-[1_1_340px]">
                <InjectDialog
                  key={sim.sim_id + run.id}
                  scenario={scenario}
                  runId={run.id}
                  turn={ti + 1}
                  maxTurn={Math.max(1, turns.length)}
                  names={names}
                  trackLabel={labels.trackLabel}
                  tracks={labels.tracks.map((d) => d.id)}
                  busy={busy}
                  disabled={!canLaunch || sim.status === "running"}
                  onLaunch={(req) => onBranch({ ...req, sim_id: sim.sim_id, run_id: run.id })}
                />
                <button type="button" className={ghost + " mt-3"} onClick={() => setMode("room")}>{tr("room.backToRoom")}</button>
              </div>
              <div className="min-w-0 flex-[2_1_420px]">
                {branchOfThis ? (
                  <BranchCompare
                    sim={branchOfThis}
                    parentSim={branchOfThis === sim ? parentSim : sim}
                    branchTranscript={transcripts[branchOfThis.sim_id]}
                    parentTranscript={transcripts[branchOfThis.parent?.sim_id ?? ""]}
                    names={names}
                    outcomeIds={catalog.ids}
                    outcomeLabel={catalog.label}
                    outcomeColor={catalog.color}
                  />
                ) : (
                  <p className="rounded-[14px] border border-dashed border-[var(--surface-3)] p-4 text-[13px] text-[var(--ink-muted)]">{tr("compare.empty")}</p>
                )}
              </div>
            </div>
          )}

          {mode !== "branch" && run && (
            <>
              <div className="flex flex-wrap overflow-hidden rounded-[14px] border border-[#1F3340] bg-[#070B10]">
                <div className="relative min-w-0 flex-[999_1_420px]" style={{ aspectRatio: "800 / 460" }}>
                  {useMap ? (
                    <WorldBoard located={located} actors={boardActors} arcs={arcs} label={boardLabel} />
                  ) : (
                    <RelationBoard actors={boardActors} arcs={arcs} label={boardLabel} />
                  )}
                  <div className="absolute left-2.5 top-2.5 rounded-lg border border-[#1F3340] bg-[rgba(7,11,16,0.86)] px-2.5 py-1.5 font-mono text-[11.5px] tracking-[0.08em] text-[var(--ink-muted)]">
                    {tr("board.overlay", { run: run.id, turn: turn?.turn ?? "—", total: scenario?.turns ?? turns.length })}
                    {day !== null && " · " + tr("board.day", { n: day })}
                  </div>
                  {located.length >= 2 && (
                    <button type="button" onClick={() => setBoardPref(useMap ? "graph" : "map")}
                      className="absolute right-2.5 top-2.5 min-h-11 rounded-lg border border-[#1F3340] bg-[rgba(7,11,16,0.86)] px-3 text-[12px] text-[var(--ink-primary)]">
                      {useMap ? tr("board.showGraph") : tr("board.showMap")}
                    </button>
                  )}
                </div>
                <AlertLadder scale={labels.scale} level={turnLevel(turn)} byActor={byActor} colors={colors} computed={computed} />
              </div>
              <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-[11.5px] text-[var(--ink-muted)]" aria-label={tr("board.legend")}>
                {labels.scale.map((s) => (
                  <span key={s.level} className="inline-flex items-center gap-1.5">
                    <span className="inline-block w-4 border-t-2 border-dashed" style={{ borderColor: ESCALATION_COLOR[s.level] }} />
                    {s.level}
                  </span>
                ))}
                <span className="inline-flex items-center gap-1.5"><span className="inline-block w-4 border-t-2 border-dotted border-[#9BE0F5]" />{tr("board.message")}</span>
                {located.length < 2 && <span>{tr("board.noMap")}</span>}
              </div>
              <Transport
                levels={turns.map((t) => turnLevel(t))}
                index={ti}
                onPick={pickTurn}
                playing={isPlaying}
                onToggle={() => { if (!isPlaying && ti >= turns.length - 1) setTurnPick(0); setPlaying(!isPlaying); }}
                speed={speed}
                onSpeed={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])}
                seed={run.seed}
                variant={run.variant}
                control={run.control || run.variant === "control"}
              />
              {mode === "room" ? (
                <div className="flex flex-wrap gap-4">
                  <Teletype run={run} turn={turn} last={ti === turns.length - 1} colors={colors} names={names} outcomeLabel={catalog.label} outcomeColor={catalog.color} headline={headline} />
                  <TrackBoard turn={turn} actors={aliases} colors={colors} names={names} tracks={labels.tracks} />
                </div>
              ) : (
                transcript && (
                  <div className="space-y-4">
                    <SimulationGraph transcript={transcript} run={run} selection={selection} onSelect={setSelection}
                      onPickRun={(id, t) => { setRunPick(id); pickTurn(t); }} outcomeLabel={catalog.label} trackShort={labels.trackShort} />
                    <SimulationDetail transcript={transcript} run={run} selection={selection} outcomeLabel={catalog.label}
                      trackLabel={labels.trackLabel} tensionLabel={labels.tensionLabel} />
                    <DyadMatrix dyads={result?.diagnostics?.dyads} names={names} />
                  </div>
                )
              )}
            </>
          )}
          {transcript && !runs.length && <p className="text-[13px] text-[var(--ink-muted)]">{tr("room.noRuns")}</p>}
        </div>

        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-4">
          <OutcomeBoard result={result} ids={catalog.ids} label={catalog.label} color={catalog.color} />
          {runs.length > 0 && (
            <RunGrid runs={runs} selected={run?.id ?? ""} onPick={(id) => { setRunPick(id); setPlaying(false); }} outcomeLabel={catalog.label} outcomeColor={catalog.color} />
          )}
          <BranchTree simulations={wargame.simulations} open={sim?.sim_id ?? ""} onOpen={onOpenSim} names={names} outcomeLabel={catalog.label} outcomeColor={catalog.color} />
          <BiasPanel result={result} scenario={scenario} reidentification={transcript?.reidentification} />
        </aside>
      </div>
    </div>
  );
}
