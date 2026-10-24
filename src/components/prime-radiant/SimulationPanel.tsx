"use client";
import { useCallback, useEffect, useState } from "react";
import { GroupedModelPicker } from "@/components/agent/GroupedModelPicker";
import type { ProviderCatalogGroup } from "@/lib/agent-api";
import { useT } from "@/lib/i18n";
import {
  prApi,
  simulationCalls,
  type Forecast,
  type SimulationConfig,
  type SimulationDiagnostic,
  type SimulationTranscript,
  type ModelRef,
} from "@/lib/primeRadiant";
import { SimulationGraph, type Selection } from "./SimulationGraph";
import { SimulationDetail } from "./SimulationDetail";

const box =
  "min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4";
const input =
  "mt-1 w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] p-2 text-sm";
const button =
  "min-h-9 rounded-lg border border-[var(--border)] px-3 text-sm hover:bg-[var(--surface-3)] disabled:opacity-40";

export function SimulationSettings({
  value,
  onChange,
  groups,
  maxBudget,
}: {
  value?: SimulationConfig | null;
  onChange: (v: SimulationConfig | null) => void;
  groups: ProviderCatalogGroup[];
  maxBudget: number;
}) {
  const t = useT();
  const tr = (k: string, v?: Record<string, string | number>) =>
    t("primeRadiant.simulation." + k, v);
  const [query, setQuery] = useState("");
  const [picker, setPicker] = useState<"gm" | "actor" | null>(null);
  const ref = (provider: string, model_id: string): ModelRef => ({
    provider,
    model_id,
    training_cutoff: null,
  });
  const update = (patch: Partial<SimulationConfig>) =>
    value && onChange({ ...value, ...patch });
  return (
    <section className={box} aria-label={tr("title")}>
      <h3 className="font-semibold">{tr("title")}</h3>
      <p className="mt-2 text-xs text-[var(--ink-muted)]">
        {tr("exploratory")}
      </p>
      {!value ? (
        <button
          type="button"
          className={button + " mt-3"}
          onClick={() => {
            const gm = groups.flatMap((g) =>
              g.models.map((m) => ref(g.provider, m.id)),
            )[0];
            if (gm)
              onChange({
                enabled: false,
                game_master: gm,
                actor_pool: [],
                runs: 6,
                turns: 5,
                max_actors: 4,
                messages_per_turn: 2,
                budget_usd: Math.min(3, maxBudget),
              });
          }}
        >
          {tr("configure")}
        </button>
      ) : (
        <>
          <div className="mt-3 text-xs">{tr("gameMaster")}</div>
          <p className="mt-1 break-all text-xs">
            {value.game_master.provider}/{value.game_master.model_id}
          </p>
          <button
            type="button"
            className={button + " mt-2"}
            aria-expanded={picker === "gm"}
            onClick={() => {
              setQuery("");
              setPicker(picker === "gm" ? null : "gm");
            }}
          >
            {tr("changeGameMaster")}
          </button>
          <label className="mt-3 block text-xs">
            {tr("gameMaster") +
              " · " +
              tr("cutoff") +
              " · " +
              value.game_master.model_id}
            <input
              type="date"
              className={input}
              value={value.game_master.training_cutoff?.slice(0, 10) ?? ""}
              onChange={(e) =>
                update({
                  game_master: {
                    ...value.game_master,
                    training_cutoff: e.target.value
                      ? e.target.value + "T00:00:00+00:00"
                      : null,
                  },
                })
              }
            />
          </label>
          <div className="mt-3 text-xs">{tr("actorPool")}</div>
          <button
            type="button"
            className={button + " mt-2"}
            aria-expanded={picker === "actor"}
            onClick={() => {
              setQuery("");
              setPicker(picker === "actor" ? null : "actor");
            }}
          >
            {tr("addActor")}
          </button>
          {picker && (
            <div className="mt-3">
              <p className="text-xs">
                {tr(picker === "gm" ? "gameMaster" : "actorPool")}
              </p>
              <input
                aria-label={tr("search")}
                className={input}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <GroupedModelPicker
                groups={groups}
                query={query}
                provider={
                  picker === "gm" ? value.game_master.provider : undefined
                }
                model={picker === "gm" ? value.game_master.model_id : undefined}
                onSelect={(p, m) => {
                  if (picker === "gm") {
                    update({ game_master: ref(p, m) });
                    setPicker(null);
                  } else if (
                    !value.actor_pool.some(
                      (r) => r.provider === p && r.model_id === m,
                    )
                  )
                    update({ actor_pool: [...value.actor_pool, ref(p, m)] });
                }}
              />
              <button
                type="button"
                className={button + " mt-2"}
                onClick={() => setPicker(null)}
              >
                {tr("closePicker")}
              </button>
            </div>
          )}
          <ul className="mt-2 space-y-2">
            {value.actor_pool.map((m, i) => (
              <li
                key={m.provider + m.model_id}
                className="flex flex-wrap items-center gap-2 text-xs"
              >
                <span className="min-w-0 flex-1 break-all">
                  {m.provider}/{m.model_id}
                </span>
                <button
                  type="button"
                  className={button}
                  aria-label={tr("remove") + " " + m.model_id}
                  onClick={() =>
                    update({
                      actor_pool: value.actor_pool.filter((_, j) => j !== i),
                    })
                  }
                >
                  {tr("remove")}
                </button>
                <label className="w-full">
                  {tr("cutoff") + " · " + m.provider + "/" + m.model_id}
                  <input
                    type="date"
                    className={input}
                    value={m.training_cutoff?.slice(0, 10) ?? ""}
                    onChange={(e) =>
                      update({
                        actor_pool: value.actor_pool.map((r, j) =>
                          j === i
                            ? {
                                ...r,
                                training_cutoff: e.target.value
                                  ? e.target.value + "T00:00:00+00:00"
                                  : null,
                              }
                            : r,
                        ),
                      })
                    }
                  />
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            {[
              { key: "quick", max_actors: 3, turns: 4, runs: 4 },
              { key: "standard", max_actors: 4, turns: 5, runs: 6 },
              { key: "deep", max_actors: 5, turns: 6, runs: 10 },
            ].map(({ key, ...preset }) => (
              <button
                key={key}
                type="button"
                className={button}
                onClick={() => update(preset)}
              >
                {tr(key)}
              </button>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            {[
              ["runs", 2, 20],
              ["turns", 3, 8],
              ["max_actors", 2, 6],
              ["messages_per_turn", 0, 4],
              ["budget_usd", 0.01, maxBudget],
            ].map(([key, min, max]) => (
              <label key={key} className="text-xs">
                {tr(String(key))}
                <input
                  type="number"
                  className={input}
                  min={min}
                  max={max}
                  step={key === "budget_usd" ? 0.01 : 1}
                  value={value[key as keyof SimulationConfig] as number}
                  onChange={(e) => update({ [key]: Number(e.target.value) })}
                />
              </label>
            ))}
          </div>
          <p className="mt-3 text-xs">
            {tr("calls", {
              n: simulationCalls(value),
              budget: value.budget_usd,
            })}
          </p>
          {(new Set(value.actor_pool.map((m) => m.provider)).size < 2 ||
            value.actor_pool.some(
              (m) =>
                m.provider === value.game_master.provider &&
                m.model_id === value.game_master.model_id,
            )) && (
            <p className="mt-2 text-xs text-[var(--warning)]">
              {tr("diversity")}
            </p>
          )}
          <button
            type="button"
            className={button + " mt-3"}
            onClick={() => onChange(null)}
          >
            {tr("remove")}
          </button>
        </>
      )}
    </section>
  );
}

export function SimulationPanel({
  forecast,
  diagnostic,
}: {
  forecast: Forecast;
  diagnostic?: SimulationDiagnostic;
}) {
  const t = useT();
  const tr = (k: string, v?: Record<string, string | number>) =>
    t("primeRadiant.simulation." + k, v);
  const [transcript, setTranscript] = useState<SimulationTranscript | null>(
    null,
  );
  const [error, setError] = useState("");
  const [picked, setPicked] = useState(""),
    [selection, setSelection] = useState<Selection>(null);
  const [loading, setLoading] = useState(false);
  const id = forecast.simulation_run_id;
  const sim = forecast.simulation;
  const diag = forecast.simulation_diagnostics ?? diagnostic;
  useEffect(() => {
    setTranscript(null);
    setError("");
    setPicked("");
    setSelection(null);
  }, [id]);
  async function load() {
    if (!id) return;
    setLoading(true);
    setError("");
    try {
      setTranscript(await prApi<SimulationTranscript>("/simulations/" + id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }
  const outcomeLabel = useCallback(
    (o: string | null) =>
      !o
        ? "—"
        : (forecast.options?.find((x) => x.id === o)?.label ??
          (["yes", "no"].includes(o) ? t("primeRadiant.simulation." + o) : o)),
    [forecast.options, t],
  );
  const pickRun = useCallback((runId: string, turn: number) => {
    setPicked(runId);
    setSelection({ kind: "turn", turn });
  }, []);
  if (!sim && !diag) return null;
  const run =
    transcript?.runs.find((r) => r.id === picked) ?? transcript?.runs[0];
  const withsim =
    forecast.distribution_withsim ??
    (forecast.p_final_withsim === undefined
      ? {}
      : { yes: forecast.p_final_withsim });
  const nosim =
    forecast.distribution_nosim ??
    (forecast.p_final_nosim === undefined
      ? {}
      : { yes: forecast.p_final_nosim });
  return (
    <section className={box + " mt-4"} aria-label={tr("title")}>
      <h2 className="font-semibold">{tr("title")}</h2>
      <p className="mt-2 text-xs text-[var(--ink-muted)]">
        {tr("exploratory")}
      </p>
      {diag?.status === "simulation_skipped" && (
        <p
          role="status"
          className="mt-3 break-words text-sm text-[var(--warning)]"
        >
          {tr("skipped")} · {diag.code}: {diag.message}
        </p>
      )}
      {!!diag?.failures?.length && (
        <ul className="mt-2 text-xs text-[var(--warning)]">
          {diag.failures.map((f, i) => (
            <li key={i}>
              {f.code}: {f.message}
            </li>
          ))}
        </ul>
      )}
      {sim && (
        <>
          <p className="mt-3 text-xs">
            {tr("summary", {
              n: sim.runs,
              attempted: sim.attempted_runs,
              entropy: sim.entropy.toFixed(2),
              recognized: (100 * sim.recognized_rate).toFixed(0),
            })}
          </p>
          {sim.recognized_completed !== undefined && (
            <p className="mt-2 text-xs">
              {tr("recognizedExcluded", { n: sim.recognized_completed })}
            </p>
          )}
          <p className="mt-2 text-xs">
            {tr(forecast.simulation_feeds_d1 ? "validated" : "pending")}
          </p>
          <div className="mt-3 space-y-2">
            {Object.entries(sim.frequencies).map(([outcome, frequency]) => (
              <div key={outcome} className="text-xs">
                <div className="flex flex-wrap justify-between gap-2">
                  <span>
                    {forecast.options?.find((o) => o.id === outcome)?.label ??
                      (["yes", "no"].includes(outcome) ? tr(outcome) : outcome)}
                  </span>
                  <span>{(frequency * 100).toFixed(1)}%</span>
                </div>
                <div className="mt-1 h-2 rounded bg-[var(--surface-3)]">
                  <div
                    className="h-full rounded bg-[var(--accent)]"
                    style={{ width: frequency * 100 + "%" }}
                  />
                </div>
                {withsim[outcome] !== undefined && (
                  <p className="mt-1 text-[var(--ink-muted)]">
                    {tr("comparison", {
                      with: (withsim[outcome] * 100).toFixed(1),
                      without: ((nosim[outcome] ?? 0) * 100).toFixed(1),
                    })}
                  </p>
                )}
              </div>
            ))}
          </div>
          {sim.entropy < 0.05 && (
            <p className="mt-3 text-xs text-[var(--warning)]">
              {tr("convergence")}
            </p>
          )}
          <ul className="mt-4 space-y-3 text-sm">
            {sim.bifurcations.map((b, i) => (
              <li key={i} className="break-words">
                {b.text}
                <div className="mt-1 flex flex-wrap gap-2">
                  {b.citations.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={button}
                      onClick={() => {
                        setPicked(c.split(":")[0]);
                        setSelection({ kind: "turn", turn: Number(c.split(":")[1]) - 1 });
                        if (!transcript) void load();
                      }}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-3 break-all font-mono text-[10px]">
            SHA256 {sim.transcript_hash}
          </p>
        </>
      )}
      <button
        type="button"
        className={button + " mt-4"}
        disabled={loading || !id}
        onClick={() => void load()}
      >
        {tr("player")}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-sm text-[var(--warning)]">
          {error}
        </p>
      )}
      {transcript && (
        <div className="mt-4 space-y-4">
          <details>
            <summary className="cursor-pointer text-sm">
              {tr("aliases")}
            </summary>
            <ul className="mt-2 space-y-2 text-xs">
              {transcript.scenario?.aliases.map((a) => (
                <li key={a.real_name} className="break-words">
                  {a.alias} → {a.real_name} {a.variants.join(", ")}
                </li>
              ))}
            </ul>
          </details>
          <div className="grid gap-3 sm:grid-cols-2">
            {transcript.scenario?.actors.map((a) => (
              <details key={a.alias} className={box}>
                <summary className="cursor-pointer text-sm">{a.alias}</summary>
                <p className="mt-2 text-sm">{a.real_name}</p>
                <dl className="mt-2 space-y-2 break-words text-xs">
                  {Object.entries(a)
                    .filter(([k]) => !["alias", "real_name"].includes(k))
                    .map(([k, v]) => (
                      <div key={k}>
                        <dt className="text-[var(--ink-muted)]">{tr(k)}</dt>
                        <dd>{Array.isArray(v) ? v.join(" · ") : v}</dd>
                      </div>
                    ))}
                </dl>
              </details>
            ))}
          </div>
          <h3 className="text-sm">{tr("escalation")}</h3>
          <svg
            viewBox="0 0 400 140"
            className="w-full"
            role="img"
            aria-label={tr("escalation")}
          >
            {[0, 1, 2, 3, 4, 5].map((y) => (
              <g key={y}>
                <text x="0" y={124 - y * 22} fontSize="10" fill="currentColor">
                  {y}
                </text>
                <line
                  x1="20"
                  x2="390"
                  y1={120 - y * 22}
                  y2={120 - y * 22}
                  stroke="currentColor"
                  opacity=".15"
                />
              </g>
            ))}
            {transcript.runs.map((r, i) => (
              <polyline
                key={r.id}
                fill="none"
                stroke={`hsl(${i * 57},65%,60%)`}
                strokeWidth="2"
                points={r.turns
                  .map(
                    (t) =>
                      `${20 + ((t.turn - 1) * 370) / Math.max(1, Math.max(...transcript.runs.map((r) => r.turns.length)) - 1)},${120 - t.adjudication.escalation * 22}`,
                  )
                  .join(" ")}
              >
                <title>
                  {tr("run")} {r.id}
                </title>
              </polyline>
            ))}
          </svg>
          <div className="flex flex-wrap gap-3 text-xs">
            {transcript.runs.map((r, i) => (
              <span key={r.id} style={{ color: `hsl(${i * 57},65%,60%)` }}>
                {tr("run")} {r.id}
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-0 flex-1 text-xs">
              {tr("run")}
              <select
                className={input}
                value={run?.id ?? ""}
                onChange={(e) => {
                  setPicked(e.target.value);
                  setSelection(null);
                }}
              >
                {transcript.runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.id} · {outcomeLabel(r.outcome) === "—" ? tr("status." + r.status) : outcomeLabel(r.outcome)}
                    {r.recognized ? " · " + tr("recognizedTag") : ""}
                  </option>
                ))}
              </select>
            </label>
            {run && (
              <>
                <button
                  type="button"
                  className={button}
                  disabled={!selection || selection.kind === "outcome" || selection.turn <= 0}
                  onClick={() =>
                    selection &&
                    selection.kind !== "outcome" &&
                    setSelection({ ...selection, turn: selection.turn - 1 })
                  }
                >
                  {tr("previous")}
                </button>
                <button
                  type="button"
                  className={button}
                  disabled={selection?.kind === "outcome" || (!!selection && selection.turn >= run.turns.length - 1)}
                  onClick={() =>
                    setSelection(
                      !selection
                        ? { kind: "turn", turn: 0 }
                        : selection.kind === "outcome"
                          ? selection
                          : { ...selection, turn: selection.turn + 1 },
                    )
                  }
                >
                  {tr("next")}
                </button>
              </>
            )}
          </div>
          {run && (
            <p className="break-all font-mono text-xs text-[var(--ink-dim)]">
              {tr("seed")} {run.seed} · {run.variant}
            </p>
          )}
          {run && (
            <SimulationGraph
              transcript={transcript}
              run={run}
              selection={selection}
              onSelect={setSelection}
              onPickRun={pickRun}
              outcomeLabel={outcomeLabel}
            />
          )}
          {run && (
            <SimulationDetail
              transcript={transcript}
              run={run}
              selection={selection}
              outcomeLabel={outcomeLabel}
            />
          )}
        </div>
      )}
    </section>
  );
}
