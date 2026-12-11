"use client";

import { useT } from "@/lib/i18n";
import type { SimulationTranscript } from "@/lib/primeRadiant";
import { ESCALATION_COLOR, pretty, type Selection } from "./SimulationGraph";

// Panel bajo el grafo: qué decidió el actor, por qué, qué se dijo y cómo se arbitró.

type Run = SimulationTranscript["runs"][number];
type Turn = Run["turns"][number];

const card = "rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-4 text-sm break-words";
const label = "text-[11px] uppercase tracking-wider text-[var(--ink-dim)]";

function Messages({ list }: { list: Turn["messages"] }) {
  if (!list.length) return <p className="mt-1 text-xs text-[var(--ink-dim)]">—</p>;
  return (
    <ul className="mt-1 space-y-1.5">
      {list.map((m, i) => (
        <li key={i} className="rounded-lg bg-[var(--surface-2)] px-3 py-2 text-[12.5px]">
          <span className="font-mono text-[11px] text-[var(--ink-dim)]">
            {m.from} → {m.to}
          </span>
          <p className="mt-0.5">{m.text}</p>
        </li>
      ))}
    </ul>
  );
}

// El dado cae a la izquierda del umbral = éxito.
function DiceBar({ roll, p, success }: { roll?: number; p: number; success?: boolean }) {
  if (roll === undefined) return null;
  return (
    <div className="relative mt-2 h-3 rounded bg-[color-mix(in_srgb,var(--error)_25%,transparent)]" aria-hidden>
      <div
        className="absolute inset-y-0 left-0 rounded-l bg-[color-mix(in_srgb,var(--success)_35%,transparent)]"
        style={{ width: p * 100 + "%" }}
      />
      <div
        className="absolute -top-0.5 h-4 w-1 rounded"
        style={{ left: "calc(" + roll * 100 + "% - 2px)", background: success ? "var(--success)" : "var(--error)" }}
      />
    </div>
  );
}

export function SimulationDetail({
  transcript,
  run,
  selection,
  outcomeLabel,
  trackLabel,
  tensionLabel,
}: {
  transcript: SimulationTranscript;
  run: Run;
  selection: Selection;
  outcomeLabel: (id: string | null) => string;
  /** Scenario-specific labels (protocol 3); default to the four fixed tracks and the Rivera scale. */
  trackLabel?: (id: string) => string;
  tensionLabel?: (level: number) => string;
}) {
  const t = useT();
  const tr = (k: string, v?: Record<string, string | number>) => t("primeRadiant.simulation." + k, v);
  if (!selection) return <p className="text-xs text-[var(--ink-muted)]">{tr("pickNode")}</p>;

  if (selection.kind === "outcome")
    return (
      <div className={card}>
        <div className={label}>{tr("outcome")}</div>
        <p className="mt-1 font-semibold">{run.outcome ? outcomeLabel(run.outcome) : tr("status." + run.status)}</p>
        {run.justification && <p className="mt-2 text-[var(--ink-muted)]">{run.justification}</p>}
        {run.failure && (
          <p className="mt-2 text-[var(--warning)]">
            {run.failure.code}: {run.failure.message}
          </p>
        )}
      </div>
    );

  const turn = run.turns[selection.turn];
  if (!turn) return null;

  if (selection.kind === "turn")
    return (
      <div className={card + " space-y-3"}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">
            {tr("turn")} {turn.turn}
          </span>
          <span
            className="rounded px-2 py-0.5 font-mono text-[11px] text-black"
            style={{ background: ESCALATION_COLOR[turn.adjudication.escalation] }}
          >
            {tensionLabel ? tensionLabel(turn.adjudication.escalation) : tr("escalationLevel." + turn.adjudication.escalation)}
          </span>
        </div>
        <div>
          <div className={label}>{tr("messages")}</div>
          <Messages list={turn.messages} />
        </div>
        <div>
          <div className={label}>{tr("consequences")}</div>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-[12.5px]">
            {turn.consequences.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </div>
        {turn.events.length > 0 && (
          <div>
            <div className={label}>{tr("events")}</div>
            <p className="mt-1 font-mono text-xs">{turn.events.join(", ")}</p>
          </div>
        )}
      </div>
    );

  const actor = selection.actor;
  const action = turn.actions[actor];
  if (!action) return null;
  const ruling = turn.adjudication.rulings.find((r) => r.actor === actor);
  const success = turn.successes[actor];
  const menu = transcript.scenario?.action_menu?.find((a) => a.id === action.action);
  const realName = transcript.scenario?.actors.find((a) => a.alias === actor)?.real_name;
  const model = run.models?.[actor];
  const before = turn.tracks_before[actor] ?? {};
  const after = turn.tracks[actor] ?? {};
  return (
    <div className={card + " space-y-3"}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span>
          <span className="font-semibold">{actor}</span>
          {realName && <span className="text-[var(--ink-muted)]"> · {realName}</span>}
          <span className="text-[var(--ink-dim)]">
            {" "}
            · {tr("turn")} {turn.turn}
          </span>
        </span>
        {model && (
          <span className="font-mono text-[11px] text-[var(--ink-dim)]">
            {model.provider}/{model.model_id}
          </span>
        )}
      </div>
      <div>
        <div className={label}>{tr("decision")}</div>
        <p className="mt-1 font-semibold capitalize">
          {pretty(action.action)}
          {action.target && <span className="normal-case text-[var(--ink-muted)]"> → {action.target}</span>}
        </p>
        {menu?.description && <p className="mt-0.5 text-xs text-[var(--ink-muted)]">{menu.description}</p>}
      </div>
      <div>
        <div className={label}>{tr("reasoning")}</div>
        <p className="mt-1 whitespace-pre-wrap text-[12.5px]">{action.reasoning}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <div className={label}>{tr("sent")}</div>
          <Messages list={turn.messages.filter((m) => m.from === actor)} />
        </div>
        <div>
          <div className={label}>{tr("received")}</div>
          <Messages list={turn.messages.filter((m) => m.to === actor)} />
        </div>
      </div>
      {ruling && (
        <div>
          <div className={label}>{tr("adjudication")}</div>
          <div className="mt-1 grid gap-2 text-[12.5px] sm:grid-cols-2">
            <p className="rounded-lg bg-[var(--surface-2)] px-3 py-2">
              <span className="text-[var(--success)]">+ </span>
              {ruling.arguments_for}
            </p>
            <p className="rounded-lg bg-[var(--surface-2)] px-3 py-2">
              <span className="text-[var(--error)]">− </span>
              {ruling.arguments_against}
            </p>
          </div>
          <DiceBar roll={turn.rolls[actor]} p={ruling.success_probability} success={success} />
          <p className="mt-1 text-xs" style={{ color: success ? "var(--success)" : "var(--error)" }}>
            {tr("roll", {
              roll: (turn.rolls[actor] ?? 0).toFixed(4),
              p: (100 * ruling.success_probability).toFixed(0),
              success: tr(success ? "success" : "failure"),
            })}
          </p>
          <p className="mt-1 text-[12.5px]">{success ? ruling.success_narrative : ruling.failure_narrative}</p>
        </div>
      )}
      <div>
        <div className={label}>{tr("tracks")}</div>
        <div className="mt-1 space-y-1.5">
          {Object.entries(after).map(([key, value]) => {
            const prev = before[key] ?? value;
            const d = Math.round((value - prev) * 10) / 10;
            return (
              <div key={key} className="grid grid-cols-[minmax(0,130px)_1fr_auto] items-center gap-2 text-xs">
                <span className="truncate text-[var(--ink-muted)]">{trackLabel ? trackLabel(key) : tr(key)}</span>
                <div className="relative h-2 rounded bg-[var(--surface-3)]">
                  <div className="absolute inset-y-0 left-0 rounded bg-[var(--ink-dim)]" style={{ width: prev * 10 + "%" }} />
                  <div
                    className="absolute inset-y-0 left-0 rounded"
                    style={{ width: value * 10 + "%", background: d < 0 ? "var(--error)" : "var(--accent)", opacity: 0.85 }}
                  />
                </div>
                <span className="whitespace-nowrap text-right font-mono">
                  {prev} → {value}
                  {d !== 0 && <span style={{ color: d > 0 ? "var(--success)" : "var(--error)" }}> {d > 0 ? "+" + d : d}</span>}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
