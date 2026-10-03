"use client";
import { useCallback, useEffect, useState } from "react";
import {
  fetchProvidersCatalog,
  type ProviderCatalogGroup,
} from "@/lib/agent-api";
import { GroupedModelPicker } from "@/components/agent/GroupedModelPicker";
import {
  prApi,
  type Ablation,
  type AnalystConfig,
  type ModuleConfig,
  type Question,
  type Report,
  type Run,
  type SwarmConfig,
} from "@/lib/primeRadiant";

const panel =
  "rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-5";
const input =
  "w-full rounded border border-[var(--border)] bg-[var(--surface-3)] p-2 text-sm";
const button =
  "rounded border border-[var(--border)] px-3 py-2 text-sm hover:bg-[var(--surface-3)] disabled:opacity-40";
const percent = (p?: number) =>
  p === undefined ? "—" : (p * 100).toFixed(1) + "%";

export function CalibrationChart({ report }: { report: Ablation }) {
  const metrics = report.models.p_final;
  if (!metrics)
    return (
      <p className="text-sm text-[var(--ink-muted)]">
        Todavía no hay preguntas resueltas para esta configuración.
      </p>
    );
  return (
    <div>
      <svg
        viewBox="0 0 240 240"
        role="img"
        aria-label="Fiabilidad: probabilidad pronosticada frente a frecuencia observada"
        className="h-60 w-60"
      >
        <line
          x1="25"
          y1="215"
          x2="225"
          y2="15"
          stroke="currentColor"
          strokeDasharray="4 4"
          opacity=".4"
        />
        <line x1="25" y1="215" x2="225" y2="215" stroke="currentColor" />
        <line x1="25" y1="215" x2="25" y2="15" stroke="currentColor" />
        {metrics.reliability.map((bin, i) => (
          <circle
            key={i}
            cx={25 + bin.predicted * 200}
            cy={215 - bin.observed * 200}
            r={4}
            fill="var(--success)"
          >
            <title>
              {percent(bin.predicted) +
                " → " +
                percent(bin.observed) +
                " · N=" +
                bin.n}
            </title>
          </circle>
        ))}
        <text x="115" y="236" fill="currentColor" fontSize="10">
          Pronóstico
        </text>
        <text x="3" y="12" fill="currentColor" fontSize="10">
          Observado
        </text>
      </svg>
      <table className="w-full text-left text-xs">
        <thead>
          <tr>
            <th>Estimador</th>
            <th>N</th>
            <th>Brier</th>
            <th>IC 95%</th>
            <th>Log-score</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(report.models).map(([name, m]) => (
            <tr key={name}>
              <td className="py-2">{name}</td>
              <td>{m.n}</td>
              <td>{m.brier.toFixed(3)}</td>
              <td>{m.brier_ci95.map((v) => v.toFixed(3)).join(" – ")}</td>
              <td>{m.log_score.toFixed(3)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-[var(--ink-muted)]">{report.note}</p>
    </div>
  );
}

export function PrimeRadiantView({ active = true }: { active?: boolean }) {
  const [module, setModule] = useState<ModuleConfig | null>(null);
  const [editingSwarm, setEditingSwarm] = useState(true);
  const [questions, setQuestions] = useState<Question[]>([]),
    [runs, setRuns] = useState<Run[]>([]);
  const [groups, setGroups] = useState<ProviderCatalogGroup[]>([]),
    [config, setConfig] = useState<SwarmConfig | null>(null);
  const [selected, setSelected] = useState(""),
    [run, setRun] = useState<Run | null>(null),
    [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [query, setQuery] = useState("");
  const [lens, setLens] = useState("Negociación racionalista"),
    [cutoff, setCutoff] = useState(""),
    [text, setText] = useState(""),
    [rules, setRules] = useState(""),
    [deadline, setDeadline] = useState("");
  const [n, setN] = useState(20),
    [review, setReview] = useState<"forecast" | "calibration" | null>(null);
  const refresh = useCallback(async () => {
    const [q, r, metrics] = await Promise.all([
      prApi<Question[]>("/questions"),
      prApi<Run[]>("/forecasts"),
      prApi<Report>("/report"),
    ]);
    setQuestions(q);
    setRuns(r);
    setReport(metrics);
  }, []);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void Promise.all([prApi<ModuleConfig>("/config"), fetchProvidersCatalog()])
      .then(([m, catalog]) => {
        if (cancelled) return;
        setModule(m);
        setEditingSwarm(!m.swarm);
        setGroups(catalog);
        setConfig(
          m.swarm ?? {
            analysts: [],
            d1_model: m.d1_model,
            d1_training_cutoff: "2026-10-03T00:00:00+00:00",
            d1_runs: 3,
            budget_usd: m.max_budget_usd,
          },
        );
        return refresh();
      })
      .catch((e) => {
        if (!cancelled) setError(String(e.message ?? e));
      });
    return () => {
      cancelled = true;
    };
  }, [active, refresh]);
  useEffect(() => {
    if (
      !active ||
      !run ||
      !["queued", "running", "started"].includes(run.status)
    )
      return;
    const timer = setInterval(() => {
      void prApi<Run>("/forecasts/" + run.run_id)
        .then((result) => {
          setRun(result);
          if (!["queued", "running"].includes(result.status)) void refresh();
        })
        .catch((e) => setError(e.message));
    }, 2000);
    return () => clearInterval(timer);
  }, [active, run, refresh]);
  async function action(fn: () => Promise<unknown>) {
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function launchReviewed() {
    if (!config || !review) return;
    const path =
      review === "forecast"
        ? "/questions/" + selected + "/forecast"
        : "/calibration";
    const result = await prApi<{ run_id: string; status: string }>(
      path,
      "POST",
      { config, accept_cost: true, ...(review === "calibration" ? { n } : {}) },
    );
    setRun(result);
    setReview(null);
    await refresh();
  }
  const chosen = questions.find((q) => q.id === selected);
  const validSwarm = Boolean(
    config &&
      config.analysts.length >= 2 &&
      new Set(config.analysts.map((a) => a.provider)).size >= 2,
  );
  const result = run?.result;
  return (
    <div className="mx-auto max-w-7xl space-y-5 p-6 text-[var(--ink-primary)]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
        <h1 className="text-2xl font-semibold">Prime Radiant</h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">
          Preguntas resolubles, probabilidades y evidencia con fecha.
        </p>
        </div>
        {result?.p_final !== undefined && <div className="text-right">
          <p className="text-xs text-[var(--ink-muted)]">Probabilidad de Sí</p>
          <p className="text-4xl font-semibold">{percent(result.p_final)}</p>
        </div>}
      </div>
      {error && (
        <div
          role="alert"
          className="rounded border border-[var(--error)] p-3 text-sm"
        >
          {error}
        </div>
      )}
      {module && !module.enabled && (
        <p className={panel}>
          Prime Radiant está desactivado. Activa el módulo en la configuración
          del backend para crear pronósticos.
        </p>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className={panel}>
          <h2 className="mb-4 font-semibold">Preguntas</h2>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void action(async () => {
                const q = await prApi<Question>("/questions", "POST", {
                  text,
                  rules,
                  closes_at: new Date(deadline).toISOString(),
                });
                setSelected(q.id);
                setText("");
                setRules("");
                await refresh();
              });
            }}
          >
            <label className="block text-xs">
              Pregunta Sí/No
              <input
                required
                minLength={5}
                className={input}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="¿Ocurrirá X antes de la fecha T?"
              />
            </label>
            <label className="block text-xs">
              Reglas y fuente de resolución
              <textarea
                required
                minLength={5}
                className={input}
                value={rules}
                onChange={(e) => setRules(e.target.value)}
              />
            </label>
            <label className="block text-xs">
              Fecha límite
              <input
                required
                type="datetime-local"
                className={input}
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
            </label>
            <button className={button} disabled={busy || !module?.enabled}>
              Crear pregunta
            </button>
          </form>
          <div className="mt-4 space-y-2">
            {questions.map((q) => (
              <button
                key={q.id}
                type="button"
                className={button + " w-full text-left"}
                onClick={() => {
                  setSelected(q.id);
                  const existing = runs.find((r) => r.question_id === q.id);
                  setRun(existing ?? null);
                }}
              >
                {q.id === selected ? "✓ " : ""}
                {q.text}
                <span className="block text-xs text-[var(--ink-muted)]">
                  {new Date(q.closes_at).toLocaleString()} ·{" "}
                  {q.outcome === null
                    ? "Abierta"
                    : q.outcome
                      ? "Resuelta: Sí"
                      : "Resuelta: No"}
                </span>
              </button>
            ))}
            {!questions.length && (
              <p className="text-sm text-[var(--ink-muted)]">
                Crea la primera pregunta con reglas explícitas.
              </p>
            )}
          </div>
          {chosen && (
            <div className="mt-4 space-y-2">
              <button
                className={button}
                disabled={
                  busy ||
                  !validSwarm ||
                  chosen.outcome !== null ||
                  !module?.enabled
                }
                onClick={() => setReview("forecast")}
              >
                Pronosticar
              </button>
              {chosen.outcome === null && (
                <details>
                  <summary className="text-xs">Registrar resolución</summary>
                  <p className="my-2 text-xs">
                    La resolución es permanente. Confirma el desenlace contra
                    las reglas.
                  </p>
                  {[0, 1].map((outcome) => (
                    <button
                      key={outcome}
                      className={button}
                      disabled={busy}
                      onClick={() =>
                        void action(async () => {
                          await prApi(
                            "/questions/" + chosen.id + "/resolve",
                            "POST",
                            { outcome, resolved_at: new Date().toISOString() },
                          );
                          await refresh();
                        })
                      }
                    >
                      {outcome ? "Resolvió Sí" : "Resolvió No"}
                    </button>
                  ))}
                </details>
              )}
            </div>
          )}
        </section>
        <section className={panel}>
          <div className="mb-4 flex items-center justify-between"><h2 className="font-semibold">Enjambre</h2>
            <button className={button} onClick={() => setEditingSwarm(v => !v)}>{editingSwarm ? "Cerrar editor" : "Editar enjambre"}</button>
          </div>
          {!editingSwarm && config?.analysts.map(a => <p key={a.lens} className="mb-3 text-sm">{a.lens}<span className="block text-xs text-[var(--ink-muted)]">{a.provider}/{a.model_id}</span></p>)}
          {config && editingSwarm && (
            <>
              <p className="mb-3 text-xs text-[var(--ink-muted)]">
                Usa al menos dos proveedores y un lente distinto por analista.
                Fija versiones de modelo.
              </p>
              {config.analysts.map((a, i) => (
                <div
                  key={i}
                  className="mb-2 rounded bg-[var(--surface-3)] p-3 text-xs"
                >
                  <div>
                    {a.lens} · {a.provider}/{a.model_id}
                  </div>
                  <label>
                    Corte de entrenamiento
                    <input
                      aria-label={"Corte de " + a.lens}
                      className={input}
                      type="date"
                      value={a.training_cutoff?.slice(0, 10) ?? ""}
                      onChange={(e) => {
                        const analysts = [...config.analysts];
                        analysts[i] = {
                          ...a,
                          training_cutoff: e.target.value
                            ? e.target.value + "T00:00:00+00:00"
                            : null,
                        };
                        setConfig({ ...config, analysts });
                      }}
                    />
                  </label>
                  <button
                    className="mt-2 underline"
                    onClick={() =>
                      setConfig({
                        ...config,
                        analysts: config.analysts.filter((_, n) => n !== i),
                      })
                    }
                  >
                    Quitar analista
                  </button>
                </div>
              ))}
              {config.analysts.length < 5 && (
                <div className="mt-4 space-y-2">
                  <label className="block text-xs">
                    Lente del próximo analista
                    <input
                      className={input}
                      value={lens}
                      onChange={(e) => setLens(e.target.value)}
                    />
                  </label>
                  <label className="block text-xs">
                    Corte declarado del modelo
                    <input
                      type="date"
                      className={input}
                      value={cutoff}
                      onChange={(e) => setCutoff(e.target.value)}
                    />
                  </label>
                  <input
                    className={input}
                    aria-label="Buscar modelos del enjambre"
                    placeholder="Buscar modelos"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <GroupedModelPicker
                    groups={groups}
                    query={query}
                    onSelect={(provider, model_id) => {
                      const a: AnalystConfig = {
                        lens,
                        provider,
                        model_id,
                        training_cutoff: cutoff
                          ? cutoff + "T00:00:00+00:00"
                          : null,
                      };
                      setConfig({
                        ...config,
                        analysts: [...config.analysts, a],
                      });
                      setLens("");
                      setQuery("");
                    }}
                  />
                  <p className="text-xs">
                    Claude Code: usa un ID fijado en vez de opus/sonnet.
                  </p>
                  <label className="block text-xs">
                    ID fijado Claude Code
                    <input
                      className={input}
                      aria-label="ID fijado Claude Code"
                      placeholder="claude-… (ID completo)"
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && e.currentTarget.value.trim()) {
                          setConfig({
                            ...config,
                            analysts: [
                              ...config.analysts,
                              {
                                lens,
                                provider: "claude_code",
                                model_id: e.currentTarget.value.trim(),
                                training_cutoff: cutoff
                                  ? cutoff + "T00:00:00+00:00"
                                  : null,
                              },
                            ],
                          });
                          e.currentTarget.value = "";
                          setLens("");
                        }
                      }}
                    />
                  </label>
                </div>
              )}
              <label className="mt-4 block text-xs">
                Modelo d1
                <input
                  className={input}
                  value={config.d1_model}
                  onChange={(e) =>
                    setConfig({ ...config, d1_model: e.target.value })
                  }
                />
              </label>
              <label className="mt-3 block text-xs">
                Corte conservador de d1
                <input
                  className={input}
                  type="date"
                  value={config.d1_training_cutoff?.slice(0, 10) ?? ""}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      d1_training_cutoff: e.target.value
                        ? e.target.value + "T00:00:00+00:00"
                        : null,
                    })
                  }
                />
              </label>
              <label className="mt-3 block text-xs">
                Presupuesto máximo por corrida o lote (USD)
                <input
                  className={input}
                  type="number"
                  min=".01"
                  max={module?.max_budget_usd}
                  step=".01"
                  value={config.budget_usd}
                  onChange={(e) =>
                    setConfig({ ...config, budget_usd: Number(e.target.value) })
                  }
                />
              </label>
              <button
                className={button + " mt-3"}
                disabled={busy || !validSwarm || !module?.enabled}
                onClick={() =>
                  void action(async () => { await prApi("/config", "PUT", config); setEditingSwarm(false); })
                }
              >
                Guardar enjambre
              </button>
            </>
          )}
        </section>
      </div>
      <section className={panel}>
        <h2 className="mb-4 font-semibold">Pronóstico y rastro</h2>
        {!!runs.length && (
          <select
            className={input + " mb-3"}
            aria-label="Historial de corridas"
            value={run?.run_id ?? ""}
            onChange={(e) =>
              setRun(runs.find((r) => r.run_id === e.target.value) ?? null)
            }
          >
            <option value="">Selecciona una corrida</option>
            {runs.map((r) => (
              <option key={r.run_id} value={r.run_id}>
                {r.kind === "calibration"
                  ? "Calibración"
                  : (questions.find((q) => q.id === r.question_id)?.text ??
                    r.run_id.slice(0, 8))}{" "}
                · {r.status}
              </option>
            ))}
          </select>
        )}
        {run ? (
          <>
            <p role="status" className="text-sm">
              {run.status} · {run.phase}
            </p>
            {run.error && (
              <p role="alert" className="mt-2 text-[var(--error)]">
                {run.error}
              </p>
            )}
            {result?.p_final !== undefined && (
              <div className="mt-4">
                <p className="text-5xl font-semibold">
                  {percent(result.p_final)}
                </p>
                <p className="mt-1 text-xs">
                  Probabilidad de Sí · as_of {result.as_of}
                </p>
                <div className="my-4 flex gap-6 text-sm">
                  <span>d1 {percent(result.p_d1)}</span>
                  <span>Enjambre {percent(result.aggregate)}</span>
                  <span>Tasa base {percent(result.base_rate)}</span>
                </div>
                <p className="text-xs">
                  {result.calibrator?.method === "identity"
                    ? "Calibrador identidad: muestra insuficiente para un ajuste empírico."
                    : "Calibrador " + result.calibrator?.method}{" "}
                  · N={result.calibrator?.n}
                </p>
                <p className="mt-2 break-all text-xs text-[var(--ink-muted)]">
                  Ledger: {run.ledger_hash}
                </p>
                <div className="mt-4 grid gap-3 md:grid-cols-2">
                  {result.analysts?.map((a) => (
                    <details
                      key={a.lens}
                      className="rounded bg-[var(--surface-3)] p-3"
                    >
                      <summary className="text-sm">
                        {a.lens}: {percent(a.p)}
                      </summary>
                      <p className="mt-1 text-xs">
                        {a.provider}/{a.resolved_model}
                      </p>
                      <p className="mt-2 whitespace-pre-wrap text-sm">
                        {a.rationale}
                      </p>
                    </details>
                  ))}
                </div>
                <details className="mt-4">
                  <summary className="text-sm">Todas las llamadas</summary>
                  {result.traces?.map((t, i) => (
                    <p key={i} className="mt-1 text-xs">
                      {t.role} · {t.provider}/{t.resolved_model} ·{" "}
                      {t.latency_s.toFixed(1)}s ·{" "}
                      {t.cost_usd === null
                        ? "costo no reportado"
                        : "$" + t.cost_usd.toFixed(4)}
                    </p>
                  ))}
                </details>
              </div>
            )}
            {result?.groups &&
              Object.entries(result.groups).map(([signature, g]) => (
                <div key={signature} className="mt-4">
                  <p className="text-xs">
                    Entrenamiento: N={g.train_n} · Evaluación fuera de muestra:
                  </p>
                  <CalibrationChart report={g.holdout} />
                </div>
              ))}
          </>
        ) : (
          <p className="text-sm text-[var(--ink-muted)]">
            Selecciona una pregunta o una corrida del historial.
          </p>
        )}
      </section>
      <section className={panel}>
        <h2 className="mb-3 font-semibold">Calibración y evaluación</h2>
        <p className="mb-3 text-xs">
          Mercados binarios resueltos, separados por configuración y modelo. El
          precio solo se usa como referencia de evaluación.
        </p>
        <div className="flex gap-3">
          <input
            className={input + " max-w-24"}
            aria-label="Número de mercados"
            type="number"
            min={1}
            max={100}
            value={n}
            onChange={(e) => setN(Number(e.target.value))}
          />
          <button
            className={button}
            disabled={busy || !validSwarm || !module?.enabled}
            onClick={() => setReview("calibration")}
          >
            Calibrar con Polymarket
          </button>
        </div>
        {report?.n ? (
          Object.entries(report.groups).map(([signature, r]) => (
            <details key={signature} className="mt-4">
              <summary className="text-sm">
                Configuración {signature.slice(0, 10)} · N={r.n}
              </summary>
              <CalibrationChart report={r} />
            </details>
          ))
        ) : (
          <p className="mt-4 text-sm text-[var(--ink-muted)]">
            Todavía no hay desenlaces suficientes para evaluar.
          </p>
        )}
      </section>
      {review && config && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar costo de Prime Radiant"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-6"
        >
          <div className={panel + " max-w-lg"}>
            <h2 className="font-semibold">
              Confirmar {review === "forecast" ? "pronóstico" : "calibración"}
            </h2>
            <p className="mt-3 text-sm">
              Presupuesto máximo: USD {config.budget_usd}. Proveedores:{" "}
              {[
                ...new Set(config.analysts.map((a) => a.provider)),
                "OpenRouter (d1)",
              ].join(", ")}
              .
            </p>
            {config.analysts.some((a) =>
              ["codex", "claude_code"].includes(a.provider),
            ) && (
              <p className="mt-2 text-sm">
                Claude Code y Codex consumen el cupo de tu suscripción.
              </p>
            )}
            <p className="mt-2 text-xs">
              {review === "calibration"
                ? n +
                  " preguntas. Se rechazan mercados sin cortes de entrenamiento verificables."
                : chosen?.text}
            </p>
            <div className="mt-4 flex gap-3">
              <button
                className={button}
                disabled={busy}
                onClick={() => void action(launchReviewed)}
              >
                Confirmar y lanzar
              </button>
              <button
                className={button}
                disabled={busy}
                onClick={() => setReview(null)}
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
