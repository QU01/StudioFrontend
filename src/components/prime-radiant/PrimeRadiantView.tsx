"use client";
import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import {
  fetchProvidersCatalog,
  type ProviderCatalogGroup,
} from "@/lib/agent-api";
import { GroupedModelPicker } from "@/components/agent/GroupedModelPicker";
import { SimulationPanel, SimulationSettings } from "./SimulationPanel";
import { SituationsView } from "./SituationsView";
import { WarRoomView } from "./wargames/WarRoomView";
import { isDistributional, simulationCalls } from "@/lib/primeRadiant";
import { useLocale, useT, type Translate } from "@/lib/i18n";
import {
  prApi,
  type Ablation,
  type AnalystConfig,
  type EvidenceDoc,
  type Forecast,
  type ModuleConfig,
  type Question,
  type Report,
  type Run,
  type RunFailure,
  type PartialJudgment,
  type RunPartial,
  type SwarmConfig,
} from "@/lib/primeRadiant";

type Tab = "forecasts" | "situations" | "wargames" | "swarm" | "calibration";

const ACTIVE = ["queued", "running", "started"];
const CLAUDE_ALIASES = ["opus", "sonnet", "haiku", "default"];
const D1_FLOOR = "2026-10-03";
const PHASES = [
  { key: "resolution", roles: ["resolution"], parallel: false },
  { key: "base_rate", roles: ["baserate"], parallel: false },
  { key: "evidence", roles: [], parallel: false },
  { key: "simulation", roles: [], parallel: true },
  { key: "independent_analysts", roles: ["analyst"], parallel: true },
  { key: "red_team", roles: ["redteam"], parallel: false },
  { key: "delphi", roles: ["delphi"], parallel: true },
  { key: "system_one", roles: [], parallel: false },
  { key: "calibration", roles: [], parallel: false },
] as const;
const ESTIMATORS = ["p_final", "aggregate", "p_d1", "base_rate", "market", "p_simulation", "p_final_nosim", "p_final_withsim"];

const card = "rounded-[14px] border border-[var(--border)] bg-[var(--surface-2)]";
const field =
  "mt-1.5 block h-10 w-full rounded-lg border border-[var(--surface-3)] bg-[var(--surface-1)] px-3 text-sm text-[var(--ink-primary)] [color-scheme:dark]";
const label = "block text-xs text-[var(--ink-muted)]";
const primary =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-[#06222C] hover:brightness-110 disabled:cursor-not-allowed disabled:bg-[var(--surface-3)] disabled:text-[var(--ink-dim)]";
const ghost =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[var(--surface-3)] px-4 text-sm text-[var(--ink-primary)] hover:bg-[var(--surface-3)] disabled:cursor-not-allowed disabled:opacity-40";
const okChip = "border-[#1F3B2C] bg-[#0F1F17] text-[#D1FAE5]";
const warnChip = "border-[#3A2E14] bg-[#1E1A12] text-[#E5D9B6]";

const pct = (p?: number | null, digits = 1) =>
  p === undefined || p === null ? "—" : (p * 100).toFixed(digits) + "%";
const usd = (v: number) => "$" + v.toFixed(2);
const toCutoff = (date: string) => (date ? date + "T00:00:00+00:00" : null);
const latestFor = (runs: Run[], questionId: string) =>
  runs.find((r) => r.question_id === questionId);
const formatAsOf = (iso?: string) =>
  iso ? iso.slice(0, 16).replace("T", " ") + " UTC" : "—";

function useFormat() {
  const { locale } = useLocale();
  const tag = locale === "es" ? "es-MX" : "en-US";
  return {
    day: (iso?: string) =>
      iso
        ? new Intl.DateTimeFormat(tag, { day: "2-digit", month: "short" }).format(new Date(iso))
        : "—",
    date: (iso?: string) =>
      iso
        ? new Intl.DateTimeFormat(tag, { dateStyle: "medium", timeStyle: "short" }).format(
            new Date(iso),
          )
        : "—",
  };
}

function seconds(t: Translate, s: number) {
  const total = Math.max(0, Math.round(s));
  return total < 60
    ? t("primeRadiant.time.seconds", { s: total })
    : t("primeRadiant.time.minutes", { m: Math.floor(total / 60), s: total % 60 });
}

function Check({ ok = true }: { ok?: boolean }) {
  return ok ? (
    <svg width="15" height="15" viewBox="0 0 14 14" fill="none" aria-hidden="true" className="mt-0.5 flex-none">
      <path d="M3 7.5 5.8 10 11 4" stroke="var(--success)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ) : (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="mt-0.5 flex-none text-[var(--warning)]">
      <path d="M8 1.8 14.5 13.5h-13L8 1.8Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M8 6.5v3M8 11.5v.1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function Section({
  title,
  aside,
  children,
  className = "",
  ariaLabel,
}: {
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <section aria-label={ariaLabel} className={card + " p-5 " + className}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {aside && <span className="text-xs text-[var(--ink-dim)]">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

// ── Calibración ────────────────────────────────────────────────────────────

export function CalibrationChart({ report }: { report: Ablation }) {
  const t = useT();
  const tr = (k: string, v?: Record<string, string | number>) => t("primeRadiant.chart." + k, v);
  const names = ESTIMATORS.filter((k) => report.models[k]?.reliability.length);
  const [picked, setPicked] = useState("p_final");
  const metrics = report.models.p_final;
  if (!metrics) return <p className="text-sm text-[var(--ink-muted)]">{tr("empty")}</p>;
  const current = report.models[names.includes(picked) ? picked : "p_final"];
  const nameOf = (key: string) =>
    key.startsWith("analyst:") ? key.slice(8).split(":")[0] : tr("estimators." + key);
  const rows = Object.entries(report.models).sort(
    ([a], [b]) =>
      (ESTIMATORS.indexOf(a) + 1 || 99) - (ESTIMATORS.indexOf(b) + 1 || 99),
  );
  const max = Math.max(0.3, ...rows.map(([, m]) => m.brier_ci95[1] ?? m.brier));
  return (
    <div className="flex flex-wrap items-start gap-6">
      <div className="min-w-0 flex-[1_1_320px]">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold">{tr("reliability")}</h3>
          <span className="text-xs text-[var(--ink-dim)]">{tr("pointSize")}</span>
        </div>
        <div role="radiogroup" aria-label={tr("estimator")} className="mt-3 flex flex-wrap gap-1.5">
          {names.map((key) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={current === report.models[key]}
              onClick={() => setPicked(key)}
              className={
                "min-h-9 rounded-full border px-3.5 text-[13px] " +
                (current === report.models[key]
                  ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--ink-primary)]"
                  : "border-[var(--surface-3)] text-[var(--ink-muted)] hover:bg-[var(--surface-3)]")
              }
            >
              {nameOf(key)}
            </button>
          ))}
        </div>
        <div className="mt-4 flex gap-2.5">
          <div className="rotate-180 text-center text-[11px] text-[var(--ink-muted)] [writing-mode:vertical-rl]">
            {tr("observed")}
          </div>
          <div className="min-w-0 max-w-[420px] flex-1">
            <div
              role="img"
              aria-label={tr("reliabilityAria")}
              className="relative aspect-square w-full border-b border-l border-[#3A4656] [background-image:linear-gradient(#1C2430_1px,transparent_1px),linear-gradient(90deg,#1C2430_1px,transparent_1px)] [background-size:25%_25%]"
            >
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 h-full w-full">
                <line x1="0" y1="100" x2="100" y2="0" stroke="var(--ink-dim)" strokeWidth="1" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
              </svg>
              <span className="absolute right-[8%] top-[14%] -rotate-45 text-[11px] text-[var(--ink-dim)]">
                {tr("perfect")}
              </span>
              {current.reliability.map((bin, i) => {
                const size = Math.min(34, 8 + bin.n * 1.4);
                return (
                  <span
                    key={i}
                    title={tr("bin", { predicted: pct(bin.predicted, 0), observed: pct(bin.observed, 0), n: bin.n })}
                    className="absolute rounded-full bg-[var(--accent)] opacity-85 shadow-[0_0_0_2px_var(--surface-2)]"
                    style={{
                      left: bin.predicted * 100 + "%",
                      bottom: bin.observed * 100 + "%",
                      width: size,
                      height: size,
                      marginLeft: -size / 2,
                      marginBottom: -size / 2,
                    }}
                  />
                );
              })}
            </div>
            <div className="mt-1.5 flex justify-between font-mono text-[10.5px] text-[var(--ink-dim)]">
              <span>0%</span><span>25%</span><span>50%</span><span>75%</span><span>100%</span>
            </div>
            <div className="mt-0.5 text-center text-[11px] text-[var(--ink-muted)]">{tr("predicted")}</div>
          </div>
        </div>
      </div>
      <div className="min-w-0 flex-[1.3_1_420px]">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold">{tr("brierBy")}</h3>
          <span className="text-xs text-[var(--ink-dim)]">{tr("brierSub")}</span>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[480px] border-collapse text-[13px]">
            <thead>
              <tr className="text-left text-[11.5px] text-[var(--ink-dim)]">
                <th className="pb-2 font-medium">{tr("estimator")}</th>
                <th className="w-[38%] pb-2 font-medium">Brier</th>
                <th className="pb-2 text-right font-medium">N</th>
                <th className="pb-2 text-right font-medium">Brier</th>
                <th className="pb-2 text-right font-medium">{tr("delta")}</th>
                <th className="pb-2 text-right font-medium">{tr("log")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([key, m]) => {
                const final = key === "p_final";
                const market = key === "market";
                const color = final ? "var(--accent)" : market ? "var(--warning)" : "var(--ink-muted)";
                const delta = report.paired_comparisons?.[key];
                return (
                  <tr key={key} className="border-t border-[var(--border)]">
                    <td className={"py-3 pr-3 font-medium " + (final ? "text-[var(--accent)]" : "")}>
                      {nameOf(key)}
                      {key.startsWith("analyst:") && (
                        <span className="block font-mono text-[11px] font-normal text-[var(--ink-dim)]">
                          {key.slice(8).split(":").slice(1).join(":")}
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-3">
                      <div className="relative h-4">
                        <div className="absolute inset-x-0 top-[7px] h-0.5 bg-[#1C2430]" />
                        <div
                          className="absolute top-[5px] h-1.5 rounded-full opacity-30"
                          style={{
                            left: (m.brier_ci95[0] / max) * 100 + "%",
                            width: ((m.brier_ci95[1] - m.brier_ci95[0]) / max) * 100 + "%",
                            background: color,
                          }}
                        />
                        <div
                          className={"absolute top-0.5 -ml-1.5 h-3 w-3 " + (market ? "rotate-45 rounded-[2px]" : "rounded-full")}
                          style={{ left: (m.brier / max) * 100 + "%", background: color }}
                        />
                      </div>
                    </td>
                    <td className="py-3 text-right font-mono text-[var(--ink-muted)]">{m.n}</td>
                    <td className="py-3 text-right font-mono">{m.brier.toFixed(3)}</td>
                    <td className={"py-3 text-right font-mono " + (delta && delta.brier_delta < 0 ? "text-[#86EFAC]" : "text-[var(--ink-muted)]")}>
                      {delta ? (delta.brier_delta > 0 ? "+" : "") + delta.brier_delta.toFixed(3) : "—"}
                    </td>
                    <td className="py-3 text-right font-mono text-[var(--ink-muted)]">{m.log_score.toFixed(3)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-[var(--ink-dim)]">{tr("deltaNote")}</p>
        {report.note && <p className="mt-1 text-xs text-[var(--ink-dim)]">{report.note}</p>}
      </div>
    </div>
  );
}

// ── Diagnóstico de una corrida fallida ─────────────────────────────────────

const FAILURE_CODES = [
  "resolution_rejected", "no_evidence", "evidence_unavailable", "invalid_citation",
  "invalid_output", "provider_error", "budget_exceeded", "no_pricing",
  "d1_guardrail", "d1_model_changed", "d1_error", "rejected", "internal_error",
];

export function FailurePanel({ failure }: { failure: RunFailure }) {
  const t = useT();
  const fmt = useFormat();
  const tr = (k: string, v?: Record<string, string | number>) => t("primeRadiant.diagnosis." + k, v);
  const code = FAILURE_CODES.includes(failure.code) ? failure.code : "internal_error";
  const d = failure.details ?? {};
  const str = (k: string) => (typeof d[k] === "string" ? (d[k] as string) : "");
  const list = (k: string) => (Array.isArray(d[k]) ? (d[k] as unknown[]).map(String) : []);
  const num = (k: string) => (typeof d[k] === "number" ? (d[k] as number) : 0);
  const who = [str("lens"), [str("provider"), str("model")].filter(Boolean).join(" / ")].filter(Boolean);
  const near = (d.near_matches ?? {}) as Record<string, string[]>;
  const runs = Array.isArray(d.runs)
    ? (d.runs as { p?: number; injection?: number; ambiguity?: number; resolved_model?: string }[])
    : [];
  const row = "grid grid-cols-[minmax(0,140px)_1fr] gap-x-3 gap-y-1 text-[12.5px]";
  return (
    <section aria-label={tr("title")} className={card + " border-[#4A1F1F] p-5"}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold text-[#FCA5A5]">{tr("codes." + code + ".title")}</h2>
        <span className="text-xs text-[var(--ink-dim)]">
          {tr("stage", { stage: t("primeRadiant.pipeline.phases." + (failure.stage || "setup")) })}
        </span>
      </div>
      <p className="mt-1.5 text-[13px] text-[var(--ink-primary)]">{failure.message}</p>

      {code === "resolution_rejected" && (
        <div className="mt-3 space-y-3">
          <ul className="flex flex-col gap-1.5 text-[13px]">
            {list("reasons").map((r) => (
              <li key={r} className="flex gap-2">
                <Check ok={false} />
                {tr("reasons." + r, { got: fmt.date(str("got_closes_at")), expected: fmt.date(str("expected_closes_at")) })}
              </li>
            ))}
          </ul>
          {list("edge_cases").length > 0 && (
            <div>
              <div className="text-xs text-[var(--ink-muted)]">{tr("edgeCases")}</div>
              <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-[12.5px] text-[#E5D9B6]">
                {list("edge_cases").map((c, i) => <li key={i}>{c}</li>)}
              </ul>
            </div>
          )}
          {d.options && typeof d.options === "object" ? (
            <div>
              <div className="text-xs text-[var(--ink-muted)]">{tr("optionsCriteria")}</div>
              <dl className={row + " mt-1"}>
                {Object.entries(d.options as Record<string, string>).map(([id, criterion]) => (
                  <div key={id} className="contents">
                    <dt className="break-all font-mono text-[var(--ink-dim)]">{id}</dt>
                    <dd className="text-[var(--ink-muted)]">{criterion}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
          <dl className={row}>
            {(["yes", "no", "source"] as const).map((k) =>
              str(k) ? (
                <div key={k} className="contents">
                  <dt className="text-[var(--ink-dim)]">{tr(k)}</dt>
                  <dd className="text-[var(--ink-muted)]">{str(k)}</dd>
                </div>
              ) : null,
            )}
            {str("model") && (
              <>
                <dt className="text-[var(--ink-dim)]">{tr("model")}</dt>
                <dd className="font-mono text-[var(--ink-muted)]">{str("model")}</dd>
              </>
            )}
          </dl>
        </div>
      )}

      {code === "invalid_citation" && (
        <div className="mt-3 space-y-2">
          <dl className={row}>
            <dt className="text-[var(--ink-dim)]">{tr("analyst")}</dt>
            <dd className="break-all text-[var(--ink-muted)]">{who.join(" · ")}</dd>
          </dl>
          <p className="text-[12.5px] text-[var(--ink-muted)]">
            {tr("citedSummary", {
              invalid: list("invalid_ids").length,
              cited: num("cited"),
              valid: num("valid_ids"),
              window: num("window_ids"),
            })}
          </p>
          <div className="text-xs text-[var(--ink-muted)]">{tr("invalidIds")}</div>
          <ul className="flex flex-col gap-1">
            {list("invalid_ids").map((id) => (
              <li key={id} className="break-all font-mono text-[12px] text-[#FCA5A5]">
                {id}
                {near[id]?.length ? (
                  <span className="ml-2 font-sans text-[var(--ink-dim)]">{tr("nearMatch", { id: near[id][0].slice(0, 16) + "…" })}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      )}

      {code === "no_evidence" && (
        <p className="mt-3 text-[12.5px] text-[var(--ink-muted)]">
          {tr("evidenceCount", { collected: num("collected"), asOf: fmt.date(str("as_of")) })}
        </p>
      )}

      {code === "budget_exceeded" && (
        <p className="mt-3 text-[12.5px] text-[var(--ink-muted)]">
          {tr("budget", { reserved: usd(num("reserved")), limit: usd(num("limit")) })}
        </p>
      )}

      {runs.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <div className="text-xs text-[var(--ink-muted)]">{tr("d1Runs")}</div>
          <table className="mt-1 w-full min-w-[360px] text-[12.5px]">
            <thead>
              <tr className="text-left text-[var(--ink-dim)]">
                <th className="py-1 font-medium">p</th>
                <th className="py-1 font-medium">{tr("injection")}</th>
                <th className="py-1 font-medium">{tr("ambiguity")}</th>
                <th className="py-1 font-medium">{tr("model")}</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {runs.map((r, i) => (
                <tr key={i} className="border-t border-[var(--border)]">
                  <td className="py-1">{pct(r.p)}</td>
                  <td className={"py-1 " + ((r.injection ?? 0) >= 0.5 ? "text-[#FCA5A5]" : "")}>{r.injection?.toFixed(2) ?? "—"}</td>
                  <td className={"py-1 " + ((r.ambiguity ?? 0) >= 1.5 ? "text-[#FCA5A5]" : "")}>{r.ambiguity?.toFixed(2) ?? "—"}</td>
                  <td className="py-1 break-all">{r.resolved_model ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {["provider_error", "invalid_output", "no_pricing", "evidence_unavailable", "internal_error"].includes(code) && (
        <div className="mt-3 space-y-2">
          {who.length > 0 && (
            <dl className={row}>
              <dt className="text-[var(--ink-dim)]">{str("role") || tr("model")}</dt>
              <dd className="break-all text-[var(--ink-muted)]">{who.join(" · ")}</dd>
            </dl>
          )}
          {str("error") && (
            <div>
              <div className="text-xs text-[var(--ink-muted)]">{tr("error")}</div>
              <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-md border border-[var(--border)] bg-[var(--surface-0)] p-2.5 font-mono text-[11.5px] text-[var(--ink-muted)]">
                {str("error")}
              </pre>
            </div>
          )}
        </div>
      )}

      <div className={"mt-4 flex gap-2.5 rounded-[10px] border px-3.5 py-3 text-[12.5px] " + warnChip}>
        <Check ok={false} />
        <span>
          <span className="font-semibold text-[#FCD34D]">{tr("whatToDo")}: </span>
          {tr("codes." + code + (code === "resolution_rejected" && d.options ? ".hintChoice" : ".hint"))}
        </span>
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-xs text-[var(--ink-dim)]">{tr("technical")}</summary>
        <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-md border border-[var(--border)] bg-[var(--surface-0)] p-2.5 font-mono text-[11px] text-[var(--ink-muted)]">
          {JSON.stringify(failure, null, 2)}
        </pre>
      </details>
    </section>
  );
}

function partialForecast(p?: RunPartial): Forecast | undefined {
  if (!p) return undefined;
  const present = (items?: RunPartial["independent"]) =>
    items?.filter((x): x is PartialJudgment => x !== null);
  const view = (items?: RunPartial["independent"]) =>
    present(items)?.map((x) => ({ ...x, resolved_model: x.model_id }));
  return {
    as_of: p.as_of,
    simulation: p.simulation?.result,
    simulation_run_id: p.simulation?.run_id,
    simulation_diagnostics: p.simulation,
    base_rate: p.base_rate,
    distribution_base: p.distribution_base,
    distribution_aggregate: p.aggregate?.distribution,
    base_rate_proposal: p.base_rate_proposal,
    evidence: p.evidence,
    analysts: view(p.revised ?? p.independent),
    // Alineado por índice con `analysts`; un hueco es un analista que no llegó a responder.
    independent: p.revised ? (p.independent as Forecast["independent"]) : undefined,
    red_team: p.red_team,
    aggregate: p.aggregate?.p,
    dispersion: p.aggregate?.dispersion,
    traces: p.traces,
    citation_retries: p.citation_retries,
  };
}

// ── Citas de evidencia ─────────────────────────────────────────────────────

type EvidenceIndex = Map<string, { n: number; doc: EvidenceDoc }>;
// Los modelos citan con el hash completo: «[1ea3…]», «[a, b]» o el hash suelto.
const CITATION = /\[([a-f0-9]{8,64}(?:\s*[,;]\s*[a-f0-9]{8,64})*)\]|\b([a-f0-9]{40,64})\b/gi;

function CitedText({ text, index }: { text: string; index: EvidenceIndex }) {
  const parts: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(CITATION)) {
    parts.push(<Fragment key={key++}>{text.slice(last, match.index)}</Fragment>);
    for (const id of (match[1] ?? match[2]).split(/\s*[,;]\s*/)) {
      const lower = id.toLowerCase();
      const hit = index.get(lower) ?? [...index.entries()].find(([full]) => full.startsWith(lower))?.[1];
      parts.push(
        hit ? (
          <a
            key={key++}
            href={hit.doc.url}
            target="_blank"
            rel="noreferrer"
            title={hit.doc.source + " · " + hit.doc.summary.slice(0, 160)}
            className="mx-0.5 inline-block rounded bg-[var(--accent)]/15 px-1.5 font-mono text-[11px] leading-5 text-[var(--accent)] no-underline hover:bg-[var(--accent)]/25"
          >
            E{hit.n}
          </a>
        ) : (
          <span key={key++} title={id} className="mx-0.5 inline-block rounded bg-[var(--surface-3)] px-1.5 font-mono text-[11px] leading-5 text-[var(--ink-dim)]">
            {id.slice(0, 8)}…
          </span>
        ),
      );
    }
    last = (match.index ?? 0) + match[0].length;
  }
  parts.push(<Fragment key={key}>{text.slice(last)}</Fragment>);
  return <>{parts}</>;
}

// ── Opción múltiple ────────────────────────────────────────────────────────

type Dist = Record<string, number>;
const topOf = (d?: Dist): [string, number] | undefined =>
  d && Object.keys(d).length ? Object.entries(d).sort((a, b) => b[1] - a[1])[0] : undefined;
const optionLabel = (q: Question | undefined, id?: string) =>
  q?.options?.find((o) => o.id === id)?.label ?? id ?? "";
const choiceBrier = (d: Dist, outcome: string) =>
  Object.entries(d).reduce((s, [k, p]) => s + (p - (k === outcome ? 1 : 0)) ** 2, 0);

/** Last finished forecast of a question: p of Yes, or the top option for multiple choice. */
function lastForecast(runs: Run[], q: Question) {
  const r = runs.find(
    (x) => x.question_id === q.id && (x.result?.p_final !== undefined || x.result?.distribution),
  )?.result;
  if (!r) return undefined;
  if (r.distribution) {
    const [id, p] = topOf(r.distribution)!;
    return { p, label: optionLabel(q, id), distribution: r.distribution };
  }
  return { p: r.p_final!, label: "", distribution: undefined };
}

function DistributionChart({
  rows,
  labels,
}: {
  rows: { id: string; label: string; final?: number; swarm?: number; d1?: number; base?: number; won?: boolean }[];
  labels: { final: string; swarm: string; d1: string; base: string };
}) {
  const dot = (p: number | undefined, style: string) =>
    p === undefined ? null : (
      <span className={"absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full " + style} style={{ left: p * 100 + "%" }} />
    );
  return (
    <div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-[var(--ink-muted)]">
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-4 rounded-sm bg-[var(--accent)]" />{labels.final}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[var(--ink-muted)]" />{labels.swarm}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full border-2 border-[#E2E8F0]" />{labels.d1}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full border-2 border-[var(--ink-dim)]" />{labels.base}</span>
      </div>
      <ol className="mt-3 flex flex-col gap-3">
        {rows.map((r) => (
          <li key={r.id}>
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className={"min-w-0 truncate " + (r.won ? "font-semibold text-[#86EFAC]" : "")} title={r.label}>
                {r.won ? "✓ " : ""}
                {r.label}
              </span>
              <span className="font-mono font-semibold">{pct(r.final ?? r.swarm ?? r.base)}</span>
            </div>
            <div className="relative mt-1.5 h-3 rounded-full bg-[var(--surface-3)]">
              {r.final !== undefined && (
                <span className="absolute inset-y-0 left-0 rounded-full bg-[var(--accent)]/70" style={{ width: r.final * 100 + "%" }} />
              )}
              {dot(r.base, "border-2 border-[var(--ink-dim)] bg-[var(--surface-2)]")}
              {dot(r.swarm, "bg-[var(--ink-muted)] shadow-[0_0_0_2px_var(--surface-2)]")}
              {dot(r.d1, "border-2 border-[#E2E8F0] bg-transparent")}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

// ── Escala de estimadores ─────────────────────────────────────────────────

function ProbabilityScale({ markers, band }: {
  markers: { key: string; label: string; p: number; color: string; above: boolean; hollow?: boolean; big?: boolean }[];
  band?: [number, number];
}) {
  // Etiquetas que se acercan se anclan hacia fuera para no pisarse.
  const anchors = markers.map((m) => {
    const sameSide = markers.filter((o) => o.above === m.above && o !== m);
    const neighbour = sameSide.find((o) => Math.abs(o.p - m.p) < 0.22);
    return neighbour ? (m.p <= neighbour.p ? "right" : "left") : "center";
  });
  return (
    <div className="pt-6 pb-6">
      <div className="relative h-[34px]">
        <div className="absolute inset-x-0 top-[15px] h-1 rounded bg-[var(--surface-3)]" />
        {band && (
          <div
            className="absolute top-[9px] h-4 rounded border border-[var(--accent)]/35 bg-[var(--accent)]/15"
            style={{ left: band[0] * 100 + "%", width: Math.max(0.5, (band[1] - band[0]) * 100) + "%" }}
          />
        )}
        {markers.map((m, i) => {
          const size = m.big ? 20 : 14;
          return (
            <div key={m.key} className="absolute top-0 h-[34px] w-0" style={{ left: m.p * 100 + "%" }}>
              <span
                className="absolute whitespace-nowrap font-mono text-[11px]"
                style={{
                  color: m.color,
                  ...(m.above ? { bottom: 38 } : { top: 38 }),
                  left: 0,
                  transform:
                    anchors[i] === "right" ? "translateX(calc(-100% - 3px))" : anchors[i] === "left" ? "translateX(3px)" : "translateX(-50%)",
                }}
              >
                {m.label} {pct(m.p)}
              </span>
              <span
                className="absolute rounded-full"
                style={{
                  width: size,
                  height: size,
                  left: -size / 2,
                  top: 17 - size / 2,
                  ...(m.hollow
                    ? { border: "2px solid " + m.color, background: "var(--surface-2)" }
                    : { background: m.color, boxShadow: "0 0 0 3px var(--surface-2)" }),
                }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-[26px] flex justify-between font-mono text-[10.5px] text-[var(--ink-dim)]">
        <span>0%</span><span>25%</span><span>50%</span><span>75%</span><span>100%</span>
      </div>
    </div>
  );
}

// ── Vista ─────────────────────────────────────────────────────────────────

export function PrimeRadiantView({ active = true }: { active?: boolean }) {
  const t = useT();
  const tr = useCallback(
    (k: string, v?: Record<string, string | number>) => t("primeRadiant." + k, v),
    [t],
  );
  const fmt = useFormat();
  const [tab, setTab] = useState<Tab | null>(null);
  const [module, setModule] = useState<ModuleConfig | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]),
    [runs, setRuns] = useState<Run[]>([]);
  const [groups, setGroups] = useState<ProviderCatalogGroup[]>([]),
    [config, setConfig] = useState<SwarmConfig | null>(null);
  const [selected, setSelected] = useState(""),
    [picked, setPicked] = useState<Run | null>(null),
    [batch, setBatch] = useState<Run | null>(null),
    [report, setReport] = useState<Report | null>(null),
    [signature, setSignature] = useState("");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [nowMs, setNowMs] = useState(0);
  const [filter, setFilter] = useState<"open" | "resolved">("open"),
    [search, setSearch] = useState("");
  const [lens, setLens] = useState(""),
    [cutoff, setCutoff] = useState(""),
    [windowDays, setWindowDays] = useState(90),
    [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false),
    [text, setText] = useState(""),
    [rules, setRules] = useState(""),
    [source, setSource] = useState(""),
    [deadline, setDeadline] = useState(""),
    [qKind, setQKind] = useState<"binary" | "choice" | "numeric">("binary"),
    [qUnit, setQUnit] = useState(""),
    [qEdges, setQEdges] = useState(""),
    [premiseId, setPremiseId] = useState(""),
    [premiseOutcome, setPremiseOutcome] = useState(""),
    [observed, setObserved] = useState(""),
    [qOptions, setQOptions] = useState<{ label: string; description: string }[]>([
      { label: "", description: "" },
      { label: "", description: "" },
    ]),
    [includeNone, setIncludeNone] = useState(true);
  const [n, setN] = useState(20),
    [review, setReview] = useState<"forecast" | "calibration" | null>(null);
  const [simulate, setSimulate] = useState(false);
  const [openArgs, setOpenArgs] = useState<Record<string, boolean>>({}),
    [allEvidence, setAllEvidence] = useState(false),
    [copied, setCopied] = useState(false);

  const refresh = useCallback(async () => {
    const [q, r, metrics] = await Promise.all([
      prApi<Question[]>("/questions"),
      prApi<Run[]>("/forecasts"),
      prApi<Report>("/report"),
    ]);
    setQuestions(q);
    setRuns(r);
    setReport(metrics);
    setNowMs(Date.now());
  }, []);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void Promise.all([prApi<ModuleConfig>("/config"), fetchProvidersCatalog()])
      .then(([m, catalog]) => {
        if (cancelled) return;
        setModule(m);
        setGroups(catalog);
        setConfig(
          m.swarm ?? {
            analysts: [],
            d1_model: m.d1_model,
            d1_training_cutoff: D1_FLOOR + "T00:00:00+00:00",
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

  // Sondeo de la corrida elegida y del lote de calibración mientras sigan vivos.
  useEffect(() => {
    const live = [picked, batch].filter((r): r is Run => !!r && ACTIVE.includes(r.status));
    if (!active || !live.length) return;
    const timer = setInterval(() => {
      for (const target of live)
        void prApi<Run>("/forecasts/" + target.run_id)
          .then((result) => {
            const update = (prev: Run | null) =>
              prev?.run_id === result.run_id ? { ...prev, ...result } : prev;
            setPicked(update);
            setBatch(update);
            if (!ACTIVE.includes(result.status)) void refresh();
          })
          .catch((e) => setError(e.message));
    }, 2000);
    return () => clearInterval(timer);
  }, [active, picked, batch, refresh]);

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

  const activeTab: Tab = tab ?? (module && !module.swarm ? "swarm" : "forecasts");
  const openQuestions = questions.filter((q) => q.outcome === null);
  const resolvedQuestions = questions.filter((q) => q.outcome !== null);
  const selectedId = selected || openQuestions[0]?.id || questions[0]?.id || "";
  const chosen = questions.find((q) => q.id === selectedId);
  const run =
    picked && picked.question_id === selectedId ? picked : selectedId ? latestFor(runs, selectedId) ?? null : null;
  // Una corrida fallida enseña lo que alcanzó a calcular (backend `partial`).
  const result = run?.result ?? partialForecast(run?.partial);
  const enabled = !!module?.enabled;
  const providers = new Set(config?.analysts.map((a) => a.provider) ?? []);
  const lenses = config?.analysts.map((a) => a.lens.trim()) ?? [];
  const lensesOk = new Set(lenses).size === lenses.length && lenses.every(Boolean);
  const pinnedOk = !config?.analysts.some(
    (a) => a.provider === "claude_code" && CLAUDE_ALIASES.includes(a.model_id),
  );
  const countOk = !!config && config.analysts.length >= 2 && config.analysts.length <= 5;
  const validSwarm = countOk && providers.size >= 2 && lensesOk && pinnedOk;
  // Los alias de Claude Code (opus, sonnet…) cambian de versión: el enjambre sólo ofrece IDs fijados.
  const swarmGroups = groups.map((g) =>
    g.provider === "claude_code"
      ? { ...g, models: g.models.filter((m) => !CLAUDE_ALIASES.includes(m.id)) }
      : g,
  );
  const savedSwarm = module?.swarm ?? null;
  const dirty = !!config && JSON.stringify(config) !== JSON.stringify(savedSwarm);

  function pickQuestion(id: string) {
    setSelected(id);
    setPicked(null);
    setAllEvidence(false);
    setOpenArgs({});
  }

  async function launchReviewed() {
    if (!config || !review) return;
    const path = review === "forecast" ? "/questions/" + selectedId + "/forecast" : "/calibration";
    const launched = await prApi<{ run_id: string; status: string }>(path, "POST", {
      config,
      accept_cost: true,
      simulate,
      ...(review === "calibration" ? { n } : {}),
    });
    if (review === "forecast") setPicked({ ...launched, question_id: selectedId });
    else setBatch({ ...launched, kind: "calibration" });
    setReview(null);
    await refresh();
  }

  function addAnalyst(provider: string, model_id: string) {
    if (!config || !lens.trim() || lenses.includes(lens.trim())) return;
    const analyst: AnalystConfig = {
      lens: lens.trim(),
      provider,
      model_id,
      training_cutoff: toCutoff(cutoff),
      evidence_window_days: windowDays,
    };
    setConfig({ ...config, analysts: [...config.analysts, analyst] });
    setLens("");
    setQuery("");
  }

  function updateAnalyst(i: number, patch: Partial<AnalystConfig>) {
    if (!config) return;
    const analysts = [...config.analysts];
    analysts[i] = { ...analysts[i], ...patch };
    setConfig({ ...config, analysts });
  }

  const qStatus = (q: Question) => {
    const latest = latestFor(runs, q.id);
    if (latest && ACTIVE.includes(latest.status))
      return { text: tr("questions.statusForecasting"), color: "text-[#FCD34D]" };
    if (q.condition_status === "failed") return { text: tr("questions.statusVoid"), color: "text-[var(--ink-dim)]" };
    if (q.outcome === null) return { text: tr("questions.statusOpen"), color: "text-[var(--ink-muted)]" };
    if (isDistributional(q))
      return { text: tr("questions.statusOption", { option: optionLabel(q, String(q.outcome)) }), color: "text-[#86EFAC]" };
    return q.outcome
      ? { text: tr("questions.statusYes"), color: "text-[#86EFAC]" }
      : { text: tr("questions.statusNo"), color: "text-[#FCA5A5]" };
  };
  const qMeta = (q: Question) => {
    const last = lastForecast(runs, q);
    if (q.outcome !== null) {
      if (!last) return tr("questions.noForecast");
      if (last.distribution) {
        const outcome = String(q.outcome);
        return tr("questions.resolvedMeta", {
          p: pct(last.distribution[outcome] ?? 0),
          brier: choiceBrier(last.distribution, outcome).toFixed(3),
        });
      }
      return tr("questions.resolvedMeta", { p: pct(last.p), brier: ((last.p - Number(q.outcome)) ** 2).toFixed(3) });
    }
    if (!nowMs) return fmt.day(q.closes_at);
    const days = Math.ceil((new Date(q.closes_at).getTime() - nowMs) / 864e5);
    return days < 0
      ? tr("questions.closedPending")
      : days === 0
        ? tr("questions.closesToday")
        : tr("questions.closesIn", { days });
  };
  const listed = (filter === "open" ? openQuestions : resolvedQuestions).filter(
    (q) => !search.trim() || q.text.toLowerCase().includes(search.trim().toLowerCase()),
  );

  // Etapas del circuito: hechas, en curso o fallidas según la fase persistida.
  const phases = PHASES.filter(p => p.key !== "simulation" || result?.simulation || result?.simulation_diagnostics || run?.phase === "simulation");
  const phaseIndex = phases.findIndex((p) => p.key === run?.phase);
  const steps = phases.map((phase, i) => {
    const traces = (result?.traces ?? []).filter((x) => (phase.roles as readonly string[]).includes(x.role));
    const latency = traces.length
      ? phase.parallel
        ? Math.max(...traces.map((x) => x.latency_s))
        : traces.reduce((s, x) => s + x.latency_s, 0)
      : null;
    const state =
      run?.status === "completed"
        ? "done"
        : phaseIndex < 0
          ? "pending"
          : i < phaseIndex
            ? "done"
            : i > phaseIndex
              ? "pending"
              : ACTIVE.includes(run?.status ?? "")
                ? "active"
                : "failed";
    const details: Record<string, string | null> = {
      resolution: result ? tr("pipeline.details.resolution") : null,
      base_rate:
        result?.base_rate !== undefined
          ? tr("pipeline.details.base_rate", { p: pct(result.base_rate) })
          : topOf(result?.distribution_base)
            ? tr("pipeline.details.base_choice", {
                option: optionLabel(chosen, topOf(result?.distribution_base)![0]),
                p: pct(topOf(result?.distribution_base)![1]),
              })
            : null,
      evidence: result?.evidence ? tr("pipeline.details.evidence", { n: result.evidence.length }) : null,
      simulation: result?.simulation ? tr("simulation.stage", { n: result.simulation.runs, outcome: isDistributional(chosen) ? optionLabel(chosen, topOf(result.simulation.frequencies)?.[0]) : tr("simulation." + (topOf(result.simulation.frequencies)?.[0] ?? "no")) }) : result?.simulation_diagnostics ? tr("simulation.skipped") : null,
      independent_analysts: result?.analysts ? tr("pipeline.details.independent_analysts", { n: result.analysts.length }) : null,
      red_team: result?.red_team ? tr("pipeline.details.red_team", { n: result.red_team.counterevidence.length }) : null,
      delphi: result?.dispersion !== undefined ? tr("pipeline.details.delphi", { d: result.dispersion.toFixed(2) }) : null,
      system_one: result?.d1 ? tr("pipeline.details.system_one", { k: result.d1.runs.length }) : null,
      calibration: result?.calibrator
        ? tr("pipeline.details.calibration", {
            method: tr("calibrator.methods." + result.calibrator.method),
            n: result.calibrator.n,
          })
        : null,
    };
    const retried = (result?.citation_retries ?? []).filter(
      (r) => (r.role === "analyst" ? "independent_analysts" : "delphi") === phase.key,
    ).length;
    const detail = [state === "done" ? details[phase.key] : null, retried ? tr("pipeline.retries", { n: retried }) : null]
      .filter(Boolean)
      .join(" · ");
    return { key: phase.key, state, detail: detail || null, latency: phase.key === "simulation" ? result?.simulation?.elapsed_s ?? null : latency };
  });

  // Costos por proveedor: las suscripciones no reportan costo.
  const costRows = (() => {
    const rows = new Map<string, number | null>();
    for (const x of result?.traces ?? []) {
      const prev = rows.has(x.provider) ? rows.get(x.provider)! : 0;
      rows.set(x.provider, prev === null || x.cost_usd === null ? null : prev + x.cost_usd);
    }
    return [...rows.entries()];
  })();
  const d1Cost = result?.d1?.runs.reduce((s, r) => s + (r.cost_usd ?? 0), 0) ?? 0;
  const extraD1 = result?.simulation_feeds_d1 ? result?.d1_nosim : result?.d1_withsim;
  const extraD1Cost = extraD1?.runs.reduce((s, r) => s + (r.cost_usd ?? 0), 0) ?? 0;
  const reportedCost = costRows.reduce((s, [, v]) => s + (v ?? 0), 0) + d1Cost + extraD1Cost + (result?.simulation?.cost_usd ?? 0);
  const cap = config?.budget_usd ?? module?.max_budget_usd ?? 0;

  const isChoice = isDistributional(chosen);
  // En opción múltiple, la tarjeta sigue la opción favorita del analista (antes → después de Delphi).
  const analystsView = (result?.analysts ?? []).map((a, i) => {
    const open = openArgs[a.lens] ?? i === 0;
    if (a.probabilities) {
      const [id, p] = topOf(a.probabilities)!;
      return { ...a, p, before: result?.independent?.[i]?.probabilities?.[id], topLabel: optionLabel(chosen, id), open };
    }
    return { ...a, p: a.p ?? 0, before: result?.independent?.[i]?.p, topLabel: "", open };
  });
  const distributionRows = isChoice
    ? (chosen?.options ?? [])
        .map((o) => ({
          id: o.id,
          label: o.label,
          final: result?.distribution?.[o.id],
          swarm: result?.distribution_aggregate?.[o.id],
          d1: result?.distribution_d1?.[o.id],
          base: result?.distribution_base?.[o.id],
          won: chosen?.outcome === o.id,
        }))
        .sort((a, b) => (b.final ?? b.swarm ?? b.base ?? 0) - (a.final ?? a.swarm ?? a.base ?? 0))
    : [];
  const band = !isChoice && analystsView.length
    ? ([Math.min(...analystsView.map((a) => a.p)), Math.max(...analystsView.map((a) => a.p))] as [number, number])
    : undefined;
  const markers = [
    result?.base_rate !== undefined && { key: "base", label: tr("markers.base"), p: result.base_rate, color: "var(--ink-muted)", above: true, hollow: true },
    result?.aggregate !== undefined && { key: "swarm", label: tr("markers.swarm"), p: result.aggregate, color: "var(--ink-muted)", above: false },
    result?.p_d1 !== undefined && { key: "d1", label: tr("markers.d1"), p: result.p_d1, color: "#E2E8F0", above: false, hollow: true },
    result?.p_final !== undefined && { key: "final", label: tr("markers.final"), p: result.p_final, color: "var(--accent)", above: true, big: true },
  ].filter(Boolean) as Parameters<typeof ProbabilityScale>[0]["markers"];
  const d1Runs = result?.d1?.runs ?? [];
  const evidence = [...(result?.evidence ?? [])].sort((a, b) => a.known_time.localeCompare(b.known_time));
  const shownEvidence = allEvidence ? evidence : evidence.slice(-6);
  const evidenceIndex: EvidenceIndex = new Map(evidence.map((doc, i) => [doc.id.toLowerCase(), { n: i + 1, doc }]));
  const history = runs.filter((r) => r.question_id === selectedId);

  const reportGroups = Object.entries(report?.groups ?? {});
  const currentGroup = reportGroups.find(([sig]) => sig === signature) ?? reportGroups[0];
  const groupFinal = currentGroup?.[1].models.p_final;
  const best = currentGroup?.[1].best_observed_analyst;
  const batches = runs.filter((r) => r.kind === "calibration" || (!r.question_id && r.result?.groups));
  const shownBatch = batch ?? batches[0] ?? null;

  const statusChip = (status?: string) =>
    status === "completed"
      ? okChip.replace("text-[#D1FAE5]", "text-[#86EFAC]")
      : ACTIVE.includes(status ?? "")
        ? warnChip
        : "border-[#4A1F1F] bg-[#2A1515] text-[#FCA5A5]";

  const choiceOptions = [
    ...qOptions
      .filter((o) => o.label.trim())
      .map((o) => ({ label: o.label.trim(), description: o.description.trim() })),
    ...(includeNone ? [{ label: tr("newQuestion.noneLabel"), description: tr("newQuestion.noneDescription") }] : []),
  ];
  const optionsOk =
    choiceOptions.length >= 2 &&
    choiceOptions.length <= 12 &&
    new Set(choiceOptions.map((o) => o.label.toLowerCase())).size === choiceOptions.length;
  const edgeValues = qEdges.split(/[,;\s]+/).filter(Boolean).map(Number);
  const edgesOk =
    edgeValues.length >= 2 &&
    edgeValues.length <= 11 &&
    edgeValues.every((v, i) => Number.isFinite(v) && (i === 0 || v > edgeValues[i - 1]));
  const premise = questions.find((q) => q.id === premiseId);
  const premiseOutcomes = premise
    ? isDistributional(premise)
      ? (premise.options ?? []).map((o) => ({ value: o.id as string | number, text: o.label }))
      : [{ value: 1 as string | number, text: tr("actions.resolvedYes") }, { value: 0 as string | number, text: tr("actions.resolvedNo") }]
    : [];
  const newQuestionChecks = [
    {
      ok: /\?\s*$/.test(text.trim()) && (text.match(/\?/g) ?? []).length === 1,
      text: qKind === "binary" ? tr("newQuestion.checkQuestion") : tr("newQuestion.checkQuestionAny"),
    },
    ...(qKind === "choice" ? [{ ok: optionsOk, text: tr("newQuestion.checkOptions") }] : []),
    ...(qKind === "numeric" ? [{ ok: edgesOk, text: tr("newQuestion.checkEdges") }] : []),
    { ok: !!source.trim() || /fuente|source/i.test(rules), text: tr("newQuestion.checkSource") },
    { ok: !!deadline && !!nowMs && new Date(deadline).getTime() > nowMs, text: tr("newQuestion.checkDeadline") },
  ];

  return (
    <div className="min-h-full bg-[var(--surface-0)] text-sm text-[var(--ink-primary)]">
      {/* Barra superior */}
      <header className="flex flex-wrap items-center gap-x-7 gap-y-4 border-b border-[var(--border)] bg-[#0D121A] px-6 py-3.5">
        <div className="flex items-center gap-3">
          <svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true">
            <circle cx="13" cy="13" r="11.5" stroke="var(--accent)" strokeWidth="1.5" />
            <circle cx="13" cy="13" r="6" stroke="var(--accent)" strokeWidth="1.5" opacity=".55" />
            <circle cx="13" cy="13" r="2" fill="var(--accent)" />
          </svg>
          <div>
            <h1 className="font-heading text-[15px] font-bold tracking-[0.14em]">PRIME RADIANT</h1>
            <p className="text-[11px] text-[var(--ink-dim)]">{tr("tagline")}</p>
          </div>
        </div>
        <div role="tablist" aria-label={tr("tabs.label")} className="flex flex-wrap gap-1">
          {(["forecasts", "situations", "wargames", "swarm", "calibration"] as Tab[]).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={activeTab === key}
              onClick={() => setTab(key)}
              className={
                "min-h-10 rounded-lg px-3.5 text-sm " +
                (activeTab === key
                  ? "bg-[var(--surface-2)] font-medium text-[var(--ink-primary)]"
                  : "text-[var(--ink-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)]")
              }
            >
              {tr("tabs." + key)}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <span
            className={
              "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs " +
              (enabled ? "border-[#1F3B2C] bg-[#0F1F17] text-[#86EFAC]" : "border-[#4A1F1F] bg-[#2A1515] text-[#FCA5A5]")
            }
          >
            <span className={"h-[7px] w-[7px] rounded-full " + (enabled ? "bg-[var(--success)]" : "bg-[var(--error)]")} />
            {enabled ? tr("header.moduleOn") : tr("header.moduleOff")}
          </span>
          <span className="text-xs text-[var(--ink-muted)]">
            {savedSwarm
              ? tr("header.swarmSummary", {
                  analysts: savedSwarm.analysts.length,
                  providers: new Set(savedSwarm.analysts.map((a) => a.provider)).size,
                })
              : tr("header.swarmMissing")}
          </span>
          <button type="button" className={primary} disabled={!enabled} onClick={() => setCreating(true)}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            {tr("header.newQuestion")}
          </button>
        </div>
      </header>

      <div className="mx-auto max-w-[1640px] space-y-4 px-6 pb-10 pt-5">
        {error && (
          <div role="alert" className="rounded-lg border border-[var(--error)] bg-[#2A1515] p-3 text-sm text-[#FECACA]">
            {error}
          </div>
        )}
        {module && !enabled && <p className={card + " p-5 text-[var(--ink-muted)]"}>{tr("header.disabledNotice")}</p>}

        {activeTab === "forecasts" && (
          <div className="flex flex-wrap items-start gap-5">
            {/* Preguntas */}
            <aside aria-label={tr("questions.label")} className="flex min-w-0 flex-[1_1_290px] flex-col gap-3">
              <label className="relative block">
                <span className="sr-only">{tr("questions.search")}</span>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="absolute left-3 top-3 text-[var(--ink-dim)]">
                  <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M10.5 10.5 14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={tr("questions.search")}
                  className="h-10 w-full rounded-lg border border-[var(--surface-3)] bg-[var(--surface-1)] pl-9 pr-3 text-sm"
                />
              </label>
              <div role="tablist" aria-label={tr("questions.filter")} className="flex gap-1 rounded-[10px] border border-[var(--border)] bg-[var(--surface-1)] p-1">
                {(["open", "resolved"] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={filter === key}
                    onClick={() => setFilter(key)}
                    className={
                      "min-h-9 flex-1 rounded-[7px] text-[13px] " +
                      (filter === key ? "bg-[var(--surface-2)] font-medium" : "text-[var(--ink-muted)]")
                    }
                  >
                    {tr("questions." + key)}{" "}
                    <span className="text-[var(--ink-dim)]">
                      {key === "open" ? openQuestions.length : resolvedQuestions.length}
                    </span>
                  </button>
                ))}
              </div>
              <div className="flex flex-col gap-1.5">
                {listed.map((q) => {
                  const isSelected = q.id === selectedId;
                  const last = lastForecast(runs, q);
                  const p = last?.p;
                  const status = qStatus(q);
                  return (
                    <button
                      key={q.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => pickQuestion(q.id)}
                      className={
                        "w-full rounded-[10px] border p-3.5 text-left " +
                        (isSelected
                          ? "border-[var(--accent)] bg-[var(--surface-2)]"
                          : "border-[var(--border)] hover:bg-[#1F2937]")
                      }
                    >
                      <span className="block text-[13.5px] leading-snug">{q.text}</span>
                      {last?.label && (
                        <span className="mt-1.5 block truncate text-xs text-[var(--ink-muted)]">{last.label}</span>
                      )}
                      <span className="mt-2.5 flex items-center gap-2.5">
                        <span className="h-1 flex-1 overflow-hidden rounded-sm bg-[var(--surface-3)]">
                          <span
                            className={"block h-full rounded-sm " + (isSelected ? "bg-[var(--accent)]" : "bg-[#5B6B7A]")}
                            style={{ width: (p ?? 0) * 100 + "%" }}
                          />
                        </span>
                        <span className={"min-w-12 text-right font-mono text-[13px] font-semibold " + (isSelected ? "text-[var(--accent)]" : "")}>
                          {pct(p)}
                        </span>
                      </span>
                      <span className="mt-1.5 flex justify-between gap-2 text-[11.5px] text-[var(--ink-dim)]">
                        <span>{qMeta(q)}</span>
                        <span className={status.color}>{status.text}</span>
                      </span>
                    </button>
                  );
                })}
                {!questions.length && <p className="p-2 text-sm text-[var(--ink-muted)]">{tr("questions.empty")}</p>}
                {!!questions.length && !listed.length && (
                  <p className="p-2 text-sm text-[var(--ink-muted)]">{tr("questions.noMatch")}</p>
                )}
              </div>
            </aside>

            {/* Centro */}
            <main className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
              {!chosen ? (
                <p className={card + " p-6 text-[var(--ink-muted)]"}>{tr("detail.selectPrompt")}</p>
              ) : (
                <>
                  <section className={card + " px-6 py-5"}>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-dim)]">
                      <span className="font-mono">{chosen.id.slice(0, 8)}</span>
                      <span>·</span>
                      <span>{tr("detail.closes", { date: fmt.date(chosen.closes_at) })}</span>
                      <span>·</span>
                      <span className={qStatus(chosen).color}>{qStatus(chosen).text}</span>
                    </div>
                    <h2 className="mt-2 text-2xl font-semibold leading-tight tracking-tight">{chosen.text}</h2>
                    <details className="mt-3">
                      <summary className="cursor-pointer text-[13px] text-[var(--ink-muted)]">{tr("detail.rules")}</summary>
                      <p className="mt-2.5 max-w-[72ch] whitespace-pre-wrap text-[13px] text-[var(--ink-muted)]">{chosen.rules}</p>
                    </details>
                    {(chosen.conditions ?? []).map((c) => {
                      const base = questions.find((q) => q.id === c.question_id);
                      const outcome = base && isDistributional(base) ? optionLabel(base, String(c.outcome)) : c.outcome === 1 ? tr("actions.resolvedYes") : tr("actions.resolvedNo");
                      return (
                        <p key={c.question_id} className="mt-2 text-[12.5px] text-[#C4B5FD]">
                          {tr("detail.premise", { question: base?.text ?? c.question_id, outcome })}
                        </p>
                      );
                    })}
                    {chosen.condition_status === "failed" && <p className="mt-2 text-[12.5px] text-[#FCD34D]">{tr("detail.voidNotice")}</p>}
                    {result?.quantiles && (
                      <p className="mt-2 font-mono text-[12.5px] text-[var(--ink-muted)]">
                        {tr("detail.quantiles", {
                          p10: result.quantiles.values.p10.toPrecision(3) + " " + (result.unit ?? ""),
                          p50: result.quantiles.values.p50.toPrecision(3) + " " + (result.unit ?? ""),
                          p90: result.quantiles.values.p90.toPrecision(3) + " " + (result.unit ?? ""),
                        })}
                        {result.quantiles.extrapolated.length > 0 && <span className="block font-sans text-[11.5px] text-[var(--ink-dim)]">{tr("detail.extrapolated")}</span>}
                      </p>
                    )}
                    {result?.calibrator_guard && (
                      <p className="mt-2 text-[12.5px] text-[#FCD34D]">{tr("detail.guard", { message: result.calibrator_guard.message })}</p>
                    )}
                  </section>

                  <section aria-label={tr("detail.resultLabel")} className={card + " flex flex-wrap gap-x-10 gap-y-6 p-6"}>
                      <div className="min-w-0 flex-[1_1_200px]">
                      <div className="text-xs uppercase tracking-wider text-[var(--ink-muted)]">
                        {isChoice ? tr("detail.probTop") : tr("detail.probYes")}
                      </div>
                      {chosen.outcome !== null ? (
                        <>
                          <div className={"mt-3 text-[32px] font-semibold " + qStatus(chosen).color}>{qStatus(chosen).text}</div>
                          {result?.distribution && (
                            <div className="mt-1.5 text-[13px] text-[var(--ink-muted)]">
                              {tr("detail.lastForecast", {
                                p: pct(result.distribution[String(chosen.outcome)] ?? 0),
                                brier: choiceBrier(result.distribution, String(chosen.outcome)).toFixed(3),
                              })}
                            </div>
                          )}
                          {result?.p_final !== undefined && (
                            <div className="mt-1.5 text-[13px] text-[var(--ink-muted)]">
                              {tr("detail.lastForecast", {
                                p: pct(result.p_final),
                                brier: ((result.p_final - Number(chosen.outcome)) ** 2).toFixed(3),
                              })}
                            </div>
                          )}
                        </>
                      ) : run && ACTIVE.includes(run.status) ? (
                        <div role="status">
                          <div className="mt-3.5 text-[28px] font-semibold">{tr("detail.forecasting")}</div>
                          <div className="mt-1.5 text-[13px] text-[var(--ink-muted)]">
                            {phaseIndex >= 0
                              ? tr("detail.currentPhase", { phase: tr("pipeline.phases." + phases[phaseIndex].key) })
                              : tr("detail.queued")}
                          </div>
                        </div>
                      ) : result?.distribution ? (
                        <>
                          <div className="mt-3 max-w-xs text-2xl font-semibold leading-tight">
                            {optionLabel(chosen, topOf(result.distribution)![0])}
                          </div>
                          <div className="mt-1 font-mono text-6xl font-semibold leading-none tracking-tighter text-[var(--accent)]">
                            {(topOf(result.distribution)![1] * 100).toFixed(1)}
                            <span className="text-[28px] text-[var(--ink-muted)]">%</span>
                          </div>
                          <div className="mt-2.5 text-xs text-[var(--ink-dim)]">
                            as_of <span className="font-mono text-[var(--ink-muted)]">{formatAsOf(result.as_of)}</span>
                          </div>
                        </>
                      ) : result?.p_final !== undefined ? (
                        <>
                          <div className="mt-2 font-mono text-7xl font-semibold leading-none tracking-tighter text-[var(--accent)]">
                            {(result.p_final * 100).toFixed(1)}
                            <span className="text-[32px] text-[var(--ink-muted)]">%</span>
                          </div>
                          <div className="mt-2.5 text-xs text-[var(--ink-dim)]">
                            as_of <span className="font-mono text-[var(--ink-muted)]">{formatAsOf(result.as_of)}</span>
                          </div>
                        </>
                      ) : run && (run.status === "failed" || run.status === "interrupted") ? (
                        <div role="alert" className="mt-3 max-w-md">
                          <div className="text-xl font-semibold text-[#FCA5A5]">
                            {run.status === "failed" ? tr("detail.failedTitle") : tr("detail.interruptedTitle")}
                          </div>
                          {run.failure && (
                            <div className="mt-1 text-[13px] font-medium text-[var(--ink-primary)]">
                              {tr("diagnosis.codes." + (FAILURE_CODES.includes(run.failure.code) ? run.failure.code : "internal_error") + ".title")}
                            </div>
                          )}
                          {run.error && <p className="mt-1.5 text-[13px] text-[var(--ink-muted)]">{run.error}</p>}
                        </div>
                      ) : (
                        <>
                          <div className="mt-3 text-[28px] font-semibold">{tr("detail.noRunTitle")}</div>
                          <p className="mt-1.5 max-w-sm text-[13px] text-[var(--ink-muted)]">{tr("detail.noRunBody")}</p>
                        </>
                      )}
                    </div>
                    {(markers.length > 0 || distributionRows.some((r) => r.final ?? r.swarm ?? r.base)) && (
                      <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-2">
                        <div className="flex justify-between text-xs">
                          <span className="text-[var(--ink-muted)]">
                            {isChoice ? tr("detail.distribution") : tr("detail.scaleTitle")}
                          </span>
                          {band && <span className="text-[var(--ink-dim)]">{tr("detail.bandHint")}</span>}
                        </div>
                        {isChoice ? (
                          <DistributionChart
                            rows={distributionRows}
                            labels={{
                              final: tr("markers.final"),
                              swarm: tr("markers.swarm"),
                              d1: tr("markers.d1"),
                              base: tr("markers.base"),
                            }}
                          />
                        ) : (
                          <ProbabilityScale markers={markers} band={band} />
                        )}
                        {d1Runs.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {[
                              { label: tr("gates.injection"), value: Math.max(...d1Runs.map((r) => r.injection)), limit: 0.5 },
                              { label: tr("gates.ambiguity"), value: Math.max(...d1Runs.map((r) => r.ambiguity)), limit: 1.5 },
                            ].map((g) => (
                              <span key={g.label} className={"inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-[12.5px] " + (g.value < g.limit ? okChip : warnChip)}>
                                <Check ok={g.value < g.limit} />
                                {g.label}
                                <span className="font-mono">
                                  {g.value.toFixed(2)} {g.value < g.limit ? "<" : "≥"} {g.limit}
                                </span>
                              </span>
                            ))}
                            {(() => {
                              const model = result?.d1?.resolved_model;
                              const same = d1Runs.filter((r) => r.resolved_model === model).length;
                              return (
                                <span className={"inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-[12.5px] " + (same === d1Runs.length ? okChip : warnChip)}>
                                  <Check ok={same === d1Runs.length} />
                                  {tr("gates.stable")}
                                  <span className="font-mono">{tr("gates.stableValue", { same, total: d1Runs.length })}</span>
                                </span>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                    )}
                  </section>

                  {run?.failure && <FailurePanel failure={run.failure} />}

                  {run && (
                    <Section
                      ariaLabel={tr("pipeline.title")}
                      title={tr("pipeline.title")}
                      aside={tr("pipeline.progress", {
                        done: steps.filter((s) => s.state === "done").length,
                        total: steps.length,
                      })}
                    >
                      <ol className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(96px,1fr))] gap-2.5">
                        {steps.map((s) => (
                          <li
                            key={s.key}
                            aria-current={s.state === "active" ? "step" : undefined}
                            className={
                              "border-t-[3px] pt-3 " +
                              (s.state === "done"
                                ? "border-[var(--accent)]"
                                : s.state === "active"
                                  ? "animate-pulse border-[#FCD34D]"
                                  : s.state === "failed"
                                    ? "border-[var(--error)]"
                                    : "border-[var(--surface-3)] text-[var(--ink-dim)]")
                            }
                          >
                            <div className="text-[13px] font-semibold">{tr("pipeline.phases." + s.key)}</div>
                            {s.detail && <div className="mt-0.5 text-xs text-[var(--ink-muted)]">{s.detail}</div>}
                            {s.latency !== null && (
                              <div className="mt-1 font-mono text-[11px] text-[var(--ink-dim)]">{seconds(t, s.latency)}</div>
                            )}
                          </li>
                        ))}
                      </ol>
                    </Section>
                  )}

                  {(analystsView.length > 0 || evidence.length > 0) && (
                    <div className="flex flex-wrap items-start gap-4">
                      {analystsView.length > 0 && (
                        <Section
                          ariaLabel={tr("analysts.title")}
                          className="min-w-0 flex-[1_1_400px]"
                          title={tr("analysts.title")}
                          aside={
                            <span className="inline-flex gap-3.5 text-[11.5px] text-[var(--ink-muted)]">
                              {result?.independent && (
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="h-[9px] w-[9px] rounded-full border-[1.5px] border-[var(--ink-muted)]" />
                                  {tr("analysts.independent")}
                                </span>
                              )}
                              <span className="inline-flex items-center gap-1.5">
                                <span className="h-[9px] w-[9px] rounded-full bg-[var(--accent)]" />
                                {tr("analysts.afterDelphi")}
                              </span>
                            </span>
                          }
                        >
                          {result?.aggregate !== undefined && result.dispersion !== undefined && (
                            <p className="mt-1.5 text-[12.5px] text-[var(--ink-dim)]">
                              {tr("analysts.aggregate", { p: pct(result.aggregate), d: result.dispersion.toFixed(2) })}
                            </p>
                          )}
                          <div className="mt-3.5 flex flex-col gap-2.5">
                            {analystsView.map((a) => {
                              const lo = Math.min(a.p, a.before ?? a.p);
                              const hi = Math.max(a.p, a.before ?? a.p);
                              const delta = a.before === undefined ? null : Math.round((a.p - a.before) * 100);
                              return (
                                <article key={a.lens} className="rounded-[10px] border border-[var(--border)] bg-[var(--surface-1)] p-3.5">
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                      <div className="text-[13.5px] font-semibold">{a.lens}</div>
                                      <div className="mt-0.5 break-all font-mono text-[11.5px] text-[var(--ink-dim)]">
                                        {a.provider} / {a.resolved_model}
                                      </div>
                                      {a.topLabel && <div className="mt-1 text-xs text-[var(--accent)]">{a.topLabel}</div>}
                                    </div>
                                    <div className="font-mono text-xl font-semibold">{pct(a.p)}</div>
                                  </div>
                                  <div className="relative mt-3 h-3.5">
                                    <div className="absolute inset-x-0 top-1.5 h-0.5 bg-[var(--surface-3)]" />
                                    <div className="absolute top-1.5 h-0.5 bg-[var(--ink-dim)]" style={{ left: lo * 100 + "%", width: (hi - lo) * 100 + "%" }} />
                                    {a.before !== undefined && (
                                      <div
                                        className="absolute top-0.5 -ml-[5px] h-2.5 w-2.5 rounded-full border-[1.5px] border-[var(--ink-muted)] bg-[var(--surface-1)]"
                                        style={{ left: a.before * 100 + "%" }}
                                      />
                                    )}
                                    <div className="absolute top-0.5 -ml-[5px] h-2.5 w-2.5 rounded-full bg-[var(--accent)]" style={{ left: a.p * 100 + "%" }} />
                                  </div>
                                  <div className="mt-2.5 flex items-center justify-between gap-2">
                                    <span className="text-xs text-[var(--ink-muted)]">
                                      {a.before !== undefined && delta !== null
                                        ? tr("analysts.shift", { p: pct(a.before), delta: (delta > 0 ? "+" : "") + delta })
                                        : ""}
                                    </span>
                                    <button
                                      type="button"
                                      aria-expanded={a.open}
                                      onClick={() => setOpenArgs({ ...openArgs, [a.lens]: !a.open })}
                                      className="min-h-8 rounded-md border border-[var(--surface-3)] px-2.5 text-xs text-[var(--ink-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)]"
                                    >
                                      {a.open ? tr("analysts.hide") : tr("analysts.show")}
                                    </button>
                                  </div>
                                  {a.open && a.probabilities && (
                                    <ul className="mt-3 flex flex-col gap-1 border-t border-[var(--surface-3)] pt-3 text-xs">
                                      {Object.entries(a.probabilities)
                                        .sort((x, y) => y[1] - x[1])
                                        .map(([id, p]) => (
                                          <li key={id} className="flex justify-between gap-3">
                                            <span className="min-w-0 truncate text-[var(--ink-muted)]">{optionLabel(chosen, id)}</span>
                                            <span className="font-mono">{pct(p)}</span>
                                          </li>
                                        ))}
                                    </ul>
                                  )}
                                  {a.open && (
                                    <p className="mt-3 whitespace-pre-wrap border-t border-[var(--surface-3)] pt-3 text-[13px] leading-relaxed text-[#CFD8DC] [overflow-wrap:anywhere]">
                                      <CitedText text={a.rationale} index={evidenceIndex} />
                                    </p>
                                  )}
                                </article>
                              );
                            })}
                          </div>
                          {result?.red_team && (
                            <div className={"mt-3.5 rounded-[10px] border p-3.5 " + warnChip}>
                              <div className="flex items-center gap-2 text-[13px] font-semibold text-[#FCD34D]">
                                <Check ok={false} />
                                {tr("analysts.redTeam", { n: result.red_team.counterevidence.length })}
                              </div>
                              {result.red_team.alternative && (
                                <p className="mt-2 text-[12.5px] [overflow-wrap:anywhere]">
                                  <span className="font-medium">{tr("analysts.alternative")}: </span>
                                  <CitedText text={result.red_team.alternative} index={evidenceIndex} />
                                </p>
                              )}
                              <ul className="mt-2 flex list-disc flex-col gap-1 pl-[18px] text-[12.5px] [overflow-wrap:anywhere]">
                                {result.red_team.counterevidence.map((c, i) => (
                                  <li key={i}>
                                    <CitedText text={c} index={evidenceIndex} />
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </Section>
                      )}
                      {evidence.length > 0 && (
                        <Section
                          ariaLabel={tr("evidence.title")}
                          className="min-w-0 flex-[1_1_340px]"
                          title={tr("evidence.title")}
                          aside={tr("evidence.count", { n: evidence.length })}
                        >
                          <ol className="mt-4 flex flex-col gap-4">
                            {shownEvidence.map((doc) => (
                              <li key={doc.id} className="flex gap-3.5">
                                <div className="w-[62px] flex-none pt-0.5 font-mono text-[11px] text-[var(--ink-dim)]">
                                  <span className="mb-0.5 block w-fit rounded bg-[var(--accent)]/15 px-1.5 text-[var(--accent)]">
                                    E{evidenceIndex.get(doc.id.toLowerCase())?.n}
                                  </span>
                                  {fmt.day(doc.event_time)}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <a href={doc.url} target="_blank" rel="noreferrer" className="line-clamp-2 text-[13px] text-[var(--ink-primary)] [overflow-wrap:anywhere] hover:text-[var(--accent)]">
                                    {doc.summary || doc.url}
                                  </a>
                                  <div className="mt-0.5 truncate text-[11.5px] text-[var(--ink-dim)]">
                                    {doc.source} · {tr("evidence.known", { date: fmt.date(doc.known_time) })}
                                  </div>
                                </div>
                              </li>
                            ))}
                            <li className="flex items-center gap-2.5 font-mono text-[11px] text-[var(--accent)]">
                              <span className="flex-1 border-t border-dashed border-[var(--accent)]" />
                              as_of {formatAsOf(result?.as_of)}
                              <span className="flex-1 border-t border-dashed border-[var(--accent)]" />
                            </li>
                          </ol>
                          {evidence.length > 6 && (
                            <button type="button" onClick={() => setAllEvidence(!allEvidence)} className="mt-2 min-h-9 text-[13px] text-[var(--accent)] hover:underline">
                              {allEvidence ? tr("evidence.showFewer") : tr("evidence.showAll", { n: evidence.length })}
                            </button>
                          )}
                        </Section>
                      )}
                    </div>
                  )}
                </>
              )}
              {result && <SimulationPanel key={run?.run_id} forecast={result} diagnostic={run?.partial?.simulation} />}
            </main>

            {/* Corrida */}
            {chosen && (
              <aside aria-label={tr("run.title")} className="flex min-w-0 flex-[1_1_280px] flex-col gap-4">
                {run && (
                  <section className={card + " p-[18px]"}>
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold">{tr("run.title")}</h2>
                      <span className={"rounded-full border px-2.5 py-0.5 text-[11.5px] " + statusChip(run.status)}>
                        {tr("run.status." + (run.status in { completed: 1, running: 1, queued: 1, started: 1, failed: 1, interrupted: 1 } ? run.status : "failed"))}
                      </span>
                    </div>
                    <div className="mt-1.5 font-mono text-[11.5px] text-[var(--ink-dim)]">
                      run {run.run_id.slice(0, 8)}
                      {run.created_at ? " · " + fmt.date(run.created_at) : ""}
                    </div>
                    {result && (
                      <>
                        <div className="mt-4 flex justify-between text-[12.5px]">
                          <span className="text-[var(--ink-muted)]">{tr("run.cost")}</span>
                          <span className="font-mono">{usd(reportedCost)}</span>
                        </div>
                        {cap > 0 && (
                          <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-[var(--surface-3)]">
                            <span className="bg-[var(--accent)]" style={{ width: Math.min(100, ((reportedCost - d1Cost) / cap) * 100) + "%" }} />
                            <span className="bg-[#E2E8F0]" style={{ width: Math.min(100, (d1Cost / cap) * 100) + "%" }} />
                          </div>
                        )}
                        {result.budget_reserved_usd !== undefined && (
                          <div className="mt-1.5 text-[11.5px] text-[var(--ink-dim)]">
                            {tr("run.reserved", { reserved: usd(result.budget_reserved_usd), cap: usd(cap) })}
                          </div>
                        )}
                        <dl className="mt-3.5 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-[12.5px]">
                          {costRows.map(([provider, cost]) => (
                            <div key={provider} className="contents">
                              <dt className="flex items-center gap-2 text-[var(--ink-muted)]">
                                <span className="h-2 w-2 rounded-[2px] bg-[var(--accent)]" />
                                {provider}
                              </dt>
                              <dd className={"font-mono " + (cost === null ? "text-[var(--ink-dim)]" : "")}>
                                {cost !== null
                                  ? usd(cost)
                                  : ["claude_code", "codex", "devin", "agy"].includes(provider)
                                    ? tr("run.subscription")
                                    : tr("run.notReported")}
                              </dd>
                            </div>
                          ))}
                          {d1Runs.length > 0 && (
                            <>
                              <dt className="flex items-center gap-2 text-[var(--ink-muted)]">
                                <span className="h-2 w-2 rounded-[2px] bg-[#E2E8F0]" />
                                {tr("run.d1Runs", { n: d1Runs.length })}
                              </dt>
                              <dd className="font-mono">{usd(d1Cost)}</dd>
                            </>
                          )}
                        </dl>
                        {!!result.traces?.length && (
                          <details className="mt-3">
                            <summary className="cursor-pointer text-[12.5px] text-[var(--ink-muted)]">
                              {tr("run.calls", { n: result.traces.length })}
                            </summary>
                            <ul className="mt-2 flex flex-col gap-1">
                              {result.traces.map((x, i) => (
                                <li key={i} className="break-all text-[11.5px] text-[var(--ink-dim)]">
                                  {x.role} · {x.provider}/{x.resolved_model} · {seconds(t, x.latency_s)} ·{" "}
                                  {x.cost_usd === null ? tr("run.notReported") : tr("run.callCost", { cost: x.cost_usd.toFixed(4) })}
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </>
                    )}
                  </section>
                )}

                {result?.calibrator && (
                  <section className={card + " p-[18px]"}>
                    <h2 className="text-sm font-semibold">{tr("calibrator.title")}</h2>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="text-lg font-semibold">{tr("calibrator.methods." + result.calibrator.method)}</span>
                      <span className="font-mono text-xs text-[var(--ink-dim)]">N = {result.calibrator.n}</span>
                    </div>
                    <div className="relative mt-3.5 h-1.5 rounded-full bg-[var(--surface-3)]">
                      <span className="absolute inset-y-0 left-0 rounded-full bg-[var(--accent)]" style={{ width: Math.min(100, (result.calibrator.n / 200) * 100) + "%" }} />
                      <span className="absolute -top-1 left-[15%] h-3.5 w-0.5 bg-[var(--ink-muted)]" />
                    </div>
                    <div className="relative mt-1.5 h-[30px] text-[11px] text-[var(--ink-dim)]">
                      <span className="absolute left-0">0</span>
                      <span className="absolute left-[15%] -translate-x-1/2 text-center text-[var(--ink-muted)]">30<br />{tr("calibrator.methods.platt")}</span>
                      <span className="absolute right-0 text-right">200<br />{tr("calibrator.methods.isotonic")}</span>
                    </div>
                    <p className="mt-2 text-[12.5px] text-[var(--ink-muted)]">
                      {result.calibrator.method === "identity"
                        ? tr("calibrator.identity")
                        : result.calibrator.method === "platt"
                          ? tr("calibrator.platt", { left: Math.max(0, 200 - result.calibrator.n) })
                          : tr("calibrator.isotonic", { n: result.calibrator.n })}
                    </p>
                  </section>
                )}

                {run?.ledger_hash && (
                  <section className={card + " p-[18px]"}>
                    <h2 className="text-sm font-semibold">{tr("ledger.title")}</h2>
                    <div className="mt-2.5 flex items-center gap-2">
                      <code className="min-w-0 flex-1 truncate rounded-md border border-[var(--border)] bg-[var(--surface-0)] px-2.5 py-2 font-mono text-[11.5px] text-[var(--ink-muted)]">
                        {run.ledger_hash}
                      </code>
                      <button
                        type="button"
                        aria-label={tr("ledger.copy")}
                        title={copied ? tr("ledger.copied") : tr("ledger.copy")}
                        onClick={() => {
                          void navigator.clipboard?.writeText(run.ledger_hash ?? "").then(() => {
                            setCopied(true);
                            setTimeout(() => setCopied(false), 1500);
                          });
                        }}
                        className="grid h-10 w-10 flex-none place-items-center rounded-lg border border-[var(--surface-3)] text-[var(--ink-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)]"
                      >
                        {copied ? (
                          <Check />
                        ) : (
                          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                            <rect x="5" y="5" width="8.5" height="8.5" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
                            <path d="M3 10.5V3.8C3 3.36 3.36 3 3.8 3h6.7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                          </svg>
                        )}
                      </button>
                    </div>
                    <p className="mt-2.5 text-xs text-[var(--ink-dim)]">{tr("ledger.note")}</p>
                  </section>
                )}

                {history.length > 1 && (
                  <section className={card + " p-[18px]"}>
                    <h2 className="text-sm font-semibold">{tr("history.title")}</h2>
                    <ul className="mt-2 flex flex-col">
                      {history.map((h) => (
                        <li key={h.run_id}>
                          <button
                            type="button"
                            onClick={() => setPicked(h)}
                            aria-pressed={h.run_id === run?.run_id}
                            className="flex min-h-9 w-full items-center justify-between gap-2 rounded-md px-1.5 text-left text-[12.5px] hover:bg-[var(--surface-3)]"
                          >
                            <span className="text-[var(--ink-muted)]">
                              {fmt.day(h.created_at)}
                              {h.run_id === run?.run_id ? " · " + tr("history.current") : ""}
                            </span>
                            {h.result?.distribution ? (
                              <span className="min-w-0 truncate font-mono">
                                {optionLabel(chosen, topOf(h.result.distribution)![0])} {pct(topOf(h.result.distribution)![1])}
                              </span>
                            ) : h.result?.p_final !== undefined ? (
                              <span className={"font-mono " + (h.run_id === run?.run_id ? "text-[var(--accent)]" : "")}>{pct(h.result.p_final)}</span>
                            ) : (
                              <span className={ACTIVE.includes(h.status) ? "text-[#FCD34D]" : "text-[#FCA5A5]"}>
                                {tr("run.status." + (h.status in { running: 1, queued: 1, started: 1, interrupted: 1 } ? h.status : "failed"))}
                              </span>
                            )}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {chosen.outcome === null && (
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      className={primary + " min-h-11"}
                      disabled={busy || !validSwarm || !enabled || (!!run && ACTIVE.includes(run.status))}
                      onClick={() => { setSimulate(false); setReview("forecast"); }}
                    >
                      {run?.result ? tr("actions.forecastAgain") : tr("actions.forecast")}
                    </button>
                    {!validSwarm && <p className="text-center text-[11.5px] text-[#FCD34D]">{tr("actions.needsSwarm")}</p>}
                    <details className="rounded-lg border border-[var(--surface-3)]">
                      <summary className="flex min-h-11 cursor-pointer items-center justify-center text-sm">{tr("actions.resolve")}</summary>
                      <div className="px-3 pb-3">
                        <p className="text-xs text-[var(--ink-muted)]">{tr("actions.resolveWarning")}</p>
                        {chosen.kind === "numeric" && (
                          <div className="mt-2.5 flex flex-wrap gap-2">
                            <input
                              type="number"
                              aria-label={tr("detail.resolveValue")}
                              placeholder={tr("detail.resolveValue") + (chosen.unit ? " (" + chosen.unit + ")" : "")}
                              className={field + " mt-0 flex-[1_1_140px]"}
                              value={observed}
                              onChange={(e) => setObserved(e.target.value)}
                            />
                            <button
                              type="button"
                              className={ghost + " flex-[1_1_120px]"}
                              disabled={busy || !enabled || observed === "" || !Number.isFinite(Number(observed))}
                              onClick={() =>
                                void action(async () => {
                                  await prApi("/questions/" + chosen.id + "/resolve", "POST", {
                                    outcome: Number(observed),
                                    resolved_at: new Date().toISOString(),
                                  });
                                  setObserved("");
                                  await refresh();
                                })
                              }
                            >
                              {tr("detail.resolveValueAction")}
                            </button>
                          </div>
                        )}
                        <div className={"mt-2.5 flex flex-wrap gap-2" + (chosen.kind === "numeric" ? " hidden" : "")}>
                          {(isChoice
                            ? (chosen.options ?? []).map((o) => ({ value: o.id as string | number, text: o.label }))
                            : [
                                { value: 1, text: tr("actions.resolvedYes") },
                                { value: 0, text: tr("actions.resolvedNo") },
                              ]
                          ).map(({ value: outcome, text: outcomeText }) => (
                            <button
                              key={String(outcome)}
                              type="button"
                              className={ghost + " flex-[1_1_120px]"}
                              disabled={busy || !enabled}
                              onClick={() =>
                                void action(async () => {
                                  await prApi("/questions/" + chosen.id + "/resolve", "POST", {
                                    outcome,
                                    resolved_at: new Date().toISOString(),
                                  });
                                  await refresh();
                                })
                              }
                            >
                              {outcomeText}
                            </button>
                          ))}
                        </div>
                      </div>
                    </details>
                  </div>
                )}
              </aside>
            )}
          </div>
        )}

        {activeTab === "situations" && (
          <SituationsView
            config={config}
            validSwarm={validSwarm}
            enabled={enabled}
            onChanged={() => void refresh()}
            onOpenQuestion={(id) => {
              const q = questions.find((x) => x.id === id);
              setFilter(q && q.outcome !== null ? "resolved" : "open");
              setTab("forecasts");
              pickQuestion(id);
            }}
          />
        )}

        {activeTab === "wargames" && (
          <WarRoomView config={config} groups={swarmGroups} maxBudget={module?.max_budget_usd ?? 5} enabled={enabled} />
        )}

        {activeTab === "swarm" && config && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-[26px] font-semibold tracking-tight">{tr("swarm.title")}</h2>
                <p className="mt-1.5 max-w-[70ch] text-[var(--ink-muted)]">{tr("swarm.intro")}</p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className={ghost + " min-h-11"}
                  disabled={!dirty || !savedSwarm}
                  onClick={() => savedSwarm && setConfig(savedSwarm)}
                >
                  {tr("swarm.discard")}
                </button>
                <button
                  type="button"
                  className={primary + " min-h-11"}
                  disabled={busy || !validSwarm || !enabled}
                  onClick={() =>
                    void action(async () => {
                      await prApi("/config", "PUT", config);
                      setModule(module ? { ...module, swarm: config } : module);
                      setTab("forecasts");
                    })
                  }
                >
                  {tr("swarm.save")}
                </button>
              </div>
            </div>

            <ul aria-label={tr("swarm.requirements")} className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-2.5">
              {[
                { ok: countOk, title: tr("swarm.ruleCount", { n: config.analysts.length }), detail: tr("swarm.ruleCountDetail") },
                { ok: providers.size >= 2, title: tr("swarm.ruleProviders", { n: providers.size }), detail: tr("swarm.ruleProvidersDetail") },
                { ok: lensesOk, title: tr("swarm.ruleLenses"), detail: tr("swarm.ruleLensesDetail") },
                { ok: pinnedOk, title: tr("swarm.rulePinned"), detail: tr("swarm.rulePinnedDetail") },
              ].map((r) => (
                <li key={r.title} className={"flex items-start gap-2.5 rounded-[10px] border px-3.5 py-3 " + (r.ok ? okChip : warnChip)}>
                  <Check ok={r.ok} />
                  <span>
                    <span className="block text-[13px] font-semibold text-[var(--ink-primary)]">{r.title}</span>
                    <span className="mt-0.5 block text-xs text-[var(--ink-muted)]">{r.detail}</span>
                  </span>
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-start gap-5">
              <section aria-label={tr("analysts.title")} className="min-w-0 flex-[999_1_600px]">
                <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
                  {config.analysts.map((a, i) => (
                    <article key={a.lens + i} className={card + " flex flex-col gap-3 p-4"}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="grid h-7 w-7 flex-none place-items-center rounded-[7px] border border-[var(--surface-3)] bg-[var(--surface-1)] font-mono text-xs text-[var(--accent)]">
                            {i + 1}
                          </span>
                          <span className="text-sm font-semibold">{a.lens}</span>
                        </div>
                        <button
                          type="button"
                          aria-label={tr("swarm.remove", { lens: a.lens })}
                          onClick={() => setConfig({ ...config, analysts: config.analysts.filter((_, k) => k !== i) })}
                          className="grid h-9 w-9 flex-none place-items-center rounded-lg text-[var(--ink-dim)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)]"
                        >
                          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                            <path d="M3.5 3.5l7 7M10.5 3.5l-7 7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                          </svg>
                        </button>
                      </div>
                      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[12.5px]">
                        <dt className="text-[var(--ink-dim)]">{tr("swarm.provider")}</dt>
                        <dd><span className="rounded bg-[var(--surface-3)] px-2 py-px text-xs">{a.provider}</span></dd>
                        <dt className="text-[var(--ink-dim)]">{tr("swarm.model")}</dt>
                        <dd className={"break-all font-mono text-xs " + (a.provider === "claude_code" && CLAUDE_ALIASES.includes(a.model_id) ? "text-[#FCD34D]" : "")}>{a.model_id}</dd>
                      </dl>
                      <div className="flex gap-2.5">
                        <label className={label + " flex-[1_1_120px]"}>
                          {tr("swarm.cutoff")}
                          <input
                            type="date"
                            aria-label={tr("swarm.cutoff") + " · " + a.lens}
                            className={field}
                            value={a.training_cutoff?.slice(0, 10) ?? ""}
                            onChange={(e) => updateAnalyst(i, { training_cutoff: toCutoff(e.target.value) })}
                          />
                        </label>
                        <label className={label + " flex-[1_1_90px]"}>
                          {tr("swarm.window")}
                          <input
                            type="number"
                            min={1}
                            max={3650}
                            className={field}
                            value={a.evidence_window_days ?? 90}
                            onChange={(e) => updateAnalyst(i, { evidence_window_days: Number(e.target.value) })}
                          />
                        </label>
                      </div>
                    </article>
                  ))}

                  {config.analysts.length < 5 && (
                    <article className="col-span-full rounded-xl border border-dashed border-[var(--accent)] bg-[var(--surface-1)] p-[18px]">
                      <h3 className="text-[15px] font-semibold">
                        {tr("swarm.addTitle", { n: config.analysts.length + 1 })}
                        {config.analysts.length >= 2 && (
                          <span className="font-normal text-[var(--ink-dim)]"> · {tr("swarm.optional")}</span>
                        )}
                      </h3>
                      <div className="mt-3.5 flex flex-wrap gap-4">
                        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-3">
                          <label className={label}>
                            {tr("swarm.lens")}
                            <input className={field} value={lens} placeholder={tr("swarm.lensPlaceholder")} onChange={(e) => setLens(e.target.value)} />
                          </label>
                          <div className="flex flex-wrap gap-3">
                            <label className={label + " flex-[1_1_140px]"}>
                              {tr("swarm.declaredCutoff")}
                              <input type="date" className={field} value={cutoff} onChange={(e) => setCutoff(e.target.value)} />
                            </label>
                            <label className={label + " flex-[1_1_110px]"}>
                              {tr("swarm.window")}
                              <input type="number" min={1} max={3650} className={field} value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value))} />
                            </label>
                          </div>
                          {(!lens.trim() || lenses.includes(lens.trim())) && (
                            <p className={"rounded-lg border p-3 text-[12.5px] " + warnChip}>{tr("swarm.lensRequired")}</p>
                          )}
                          <label className={label}>
                            {tr("swarm.pinnedId")}
                            <input
                              className={field + " font-mono"}
                              placeholder={tr("swarm.pinnedPlaceholder")}
                              onKeyDown={(e) => {
                                const value = e.currentTarget.value.trim();
                                if (e.key === "Enter" && value) {
                                  addAnalyst("claude_code", value);
                                  e.currentTarget.value = "";
                                }
                              }}
                            />
                          </label>
                          <p className="text-[11.5px] text-[var(--ink-dim)]">{tr("swarm.pinnedHint")}</p>
                        </div>
                        <div className="min-w-0 flex-[1_1_320px]">
                          <label className={label + " relative"}>
                            {tr("swarm.model")}
                            <input
                              className={field + " pl-9"}
                              aria-label={tr("swarm.searchModels")}
                              placeholder={tr("swarm.searchModels")}
                              value={query}
                              onChange={(e) => setQuery(e.target.value)}
                            />
                            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="absolute left-3 top-[34px] text-[var(--ink-dim)]">
                              <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.5" />
                              <path d="M10.5 10.5 14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                            </svg>
                          </label>
                          <div className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)]">
                            <GroupedModelPicker
                              groups={swarmGroups}
                              query={query}
                              disabled={!lens.trim() || lenses.includes(lens.trim())}
                              onSelect={addAnalyst}
                            />
                          </div>
                        </div>
                      </div>
                    </article>
                  )}
                </div>
              </section>

              <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-4">
                <section className={card + " p-[18px]"}>
                  <h3 className="text-[15px] font-semibold">{tr("swarm.d1Title")}</h3>
                  <p className="mb-3.5 mt-1 text-[12.5px] text-[var(--ink-muted)]">{tr("swarm.d1Intro")}</p>
                  <label className={label}>
                    {tr("swarm.model")}
                    <input className={field + " font-mono"} value={config.d1_model} onChange={(e) => setConfig({ ...config, d1_model: e.target.value })} />
                  </label>
                  <label className={label + " mt-3"}>
                    {tr("swarm.d1Cutoff")}
                    <input
                      type="date"
                      min={D1_FLOOR}
                      className={field}
                      value={config.d1_training_cutoff?.slice(0, 10) ?? ""}
                      onChange={(e) => setConfig({ ...config, d1_training_cutoff: toCutoff(e.target.value) })}
                    />
                  </label>
                  <p className="mt-1.5 text-[11.5px] text-[var(--ink-dim)]">{tr("swarm.d1CutoffNote")}</p>
                  <div className="mt-3.5">
                    <div id="pr-k-label" className="text-xs text-[var(--ink-muted)]">{tr("swarm.d1Runs")}</div>
                    <div role="radiogroup" aria-labelledby="pr-k-label" className="mt-1.5 flex gap-1 rounded-[10px] border border-[var(--border)] bg-[var(--surface-1)] p-1">
                      {[1, 2, 3].map((k) => (
                        <button
                          key={k}
                          type="button"
                          role="radio"
                          aria-checked={config.d1_runs === k}
                          onClick={() => setConfig({ ...config, d1_runs: k })}
                          className={"min-h-9 flex-1 rounded-[7px] font-mono text-[13px] " + (config.d1_runs === k ? "bg-[var(--surface-2)]" : "text-[var(--ink-muted)]")}
                        >
                          {k}
                        </button>
                      ))}
                    </div>
                  </div>
                </section>
                <section className={card + " p-[18px]"}>
                  <h3 className="text-[15px] font-semibold">{tr("swarm.budgetTitle")}</h3>
                  <label className={label + " mt-3"}>
                    {tr("swarm.budget")}
                    <span className="mt-2 flex items-center gap-3">
                      <input
                        type="range"
                        min={0.5}
                        max={module?.max_budget_usd ?? 10}
                        step={0.5}
                        value={config.budget_usd}
                        onChange={(e) => setConfig({ ...config, budget_usd: Number(e.target.value) })}
                        className="flex-1 accent-[var(--accent)]"
                      />
                      <input
                        type="number"
                        min={0.01}
                        max={module?.max_budget_usd}
                        step={0.01}
                        aria-label={tr("swarm.budget")}
                        value={config.budget_usd}
                        onChange={(e) => setConfig({ ...config, budget_usd: Number(e.target.value) })}
                        className="h-10 w-24 rounded-lg border border-[var(--surface-3)] bg-[var(--surface-1)] px-2 text-right font-mono text-sm text-[var(--ink-primary)]"
                      />
                    </span>
                  </label>
                  <p className="mt-3 text-[11.5px] text-[var(--ink-dim)]">{tr("swarm.budgetNote", { max: module?.max_budget_usd ?? "—" })}</p>
                </section>
                <SimulationSettings value={config.simulation} maxBudget={module?.max_budget_usd ?? 5} groups={swarmGroups} onChange={simulation => setConfig({ ...config, simulation })} />
                {config.analysts.length > 0 && (
                  <section className={card + " p-[18px]"}>
                    <h3 className="text-[15px] font-semibold">{tr("swarm.diversity")}</h3>
                    <div className="mt-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full">
                      {[...providers].map((p, i) => (
                        <span
                          key={p}
                          style={{
                            flex: config.analysts.filter((a) => a.provider === p).length,
                            background: ["var(--accent)", "#E2E8F0", "var(--warning)", "#A78BFA", "var(--success)"][i % 5],
                          }}
                        />
                      ))}
                    </div>
                    <ul className="mt-2.5 flex flex-col gap-1 text-[12.5px] text-[var(--ink-muted)]">
                      {[...providers].map((p, i) => {
                        const count = config.analysts.filter((a) => a.provider === p).length;
                        return (
                          <li key={p} className="flex justify-between">
                            <span className="flex items-center gap-2">
                              <span className="h-2 w-2 rounded-[2px]" style={{ background: ["var(--accent)", "#E2E8F0", "var(--warning)", "#A78BFA", "var(--success)"][i % 5] }} />
                              {p}
                            </span>
                            <span>{count === 1 ? tr("swarm.analystOne") : tr("swarm.analystMany", { n: count })}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}
              </aside>
            </div>
          </div>
        )}

        {activeTab === "calibration" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-[26px] font-semibold tracking-tight">{tr("calibration.title")}</h2>
                <p className="mt-1.5 max-w-[74ch] text-[var(--ink-muted)]">{tr("calibration.intro")}</p>
                {currentGroup?.[1].kind === "choice" && (
                  <p className="mt-1.5 max-w-[74ch] text-[13px] text-[var(--ink-dim)]">{tr("calibration.choiceNote")}</p>
                )}
              </div>
              {reportGroups.length > 0 && (
                <label className={label}>
                  {tr("calibration.config")}
                  <select
                    className={field + " min-w-[260px] font-mono"}
                    value={currentGroup?.[0] ?? ""}
                    onChange={(e) => setSignature(e.target.value)}
                  >
                    {reportGroups.map(([sig, g]) => (
                      <option key={sig} value={sig}>
                        {tr("calibration.configOption", { sig: sig.slice(0, 8), n: g.n }) +
                          (g.kind === "choice" ? " · " + tr("calibration.kindChoice") : "")}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            {currentGroup ? (
              <>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(210px,1fr))] gap-3">
                  <div className={card + " px-[18px] py-4"}>
                    <div className="text-xs text-[var(--ink-muted)]">{tr("calibration.pairs")}</div>
                    <div className="mt-1 font-mono text-[30px] font-semibold">{currentGroup[1].n}</div>
                  </div>
                  {groupFinal && (
                    <>
                      <div className={card + " px-[18px] py-4"}>
                        <div className="text-xs text-[var(--ink-muted)]">{tr("calibration.brierFinal")}</div>
                        <div className="mt-1 font-mono text-[30px] font-semibold text-[var(--accent)]">{groupFinal.brier.toFixed(3)}</div>
                        <div className="text-xs text-[var(--ink-dim)]">
                          {tr("calibration.ci", { lo: groupFinal.brier_ci95[0].toFixed(3), hi: groupFinal.brier_ci95[1].toFixed(3) })}
                        </div>
                      </div>
                      <div className={card + " px-[18px] py-4"}>
                        <div className="text-xs text-[var(--ink-muted)]">{tr("calibration.logScore")}</div>
                        <div className="mt-1 font-mono text-[30px] font-semibold">{groupFinal.log_score.toFixed(3)}</div>
                        <div className="text-xs text-[var(--ink-dim)]">{tr("calibration.logHint")}</div>
                      </div>
                    </>
                  )}
                  {best && (
                    <div className={card + " px-[18px] py-4"}>
                      <div className="text-xs text-[var(--ink-muted)]">{tr("calibration.best")}</div>
                      <div className="mt-2 text-lg font-semibold">{best.slice(8).split(":")[0]}</div>
                      <div className="text-xs text-[var(--ink-dim)]">{tr("calibration.bestHint")}</div>
                    </div>
                  )}
                </div>
                <section className={card + " p-6"}>
                  <CalibrationChart key={currentGroup[0]} report={currentGroup[1]} />
                </section>
              </>
            ) : (
              <p className={card + " p-6 text-[var(--ink-muted)]"}>{tr("calibration.empty")}</p>
            )}

            <div className="flex flex-wrap items-start gap-5">
              <Section title={tr("calibration.batchTitle")} className="min-w-0 flex-[1_1_380px]">
                <ul className="mt-3 flex flex-col gap-1.5 text-[12.5px] text-[var(--ink-muted)]">
                  {["filterBinary", "filterCutoffs", "filterHorizon"].map((k) => (
                    <li key={k} className="flex gap-2"><Check />{tr("calibration." + k)}</li>
                  ))}
                </ul>
                <div className="mt-4 flex flex-wrap items-end gap-2.5">
                  <label className={label}>
                    {tr("calibration.markets")}
                    <input
                      type="number"
                      min={1}
                      max={100}
                      className={field + " w-24 font-mono"}
                      value={n}
                      onChange={(e) => setN(Number(e.target.value))}
                    />
                  </label>
                  <button
                    type="button"
                    className={primary + " min-h-10 flex-1"}
                    disabled={busy || !validSwarm || !enabled || (!!batch && ACTIVE.includes(batch.status))}
                    onClick={() => { setSimulate(false); setReview("calibration"); }}
                  >
                    {tr("calibration.launch")}
                  </button>
                </div>
                {!validSwarm && <p className="mt-2 text-[11.5px] text-[#FCD34D]">{tr("actions.needsSwarm")}</p>}
                <p className="mt-2.5 text-[11.5px] text-[var(--ink-dim)]">{tr("calibration.batchNote", { budget: cap })}</p>
              </Section>
              {shownBatch && (
                <Section
                  title={tr("calibration.recent")}
                  className="min-w-0 flex-[1.3_1_520px]"
                  aside={
                    <span className={"rounded-full border px-2.5 py-0.5 text-[11.5px] " + statusChip(shownBatch.status)}>
                      {tr("run.status." + (shownBatch.status in { completed: 1, running: 1, queued: 1, started: 1, interrupted: 1 } ? shownBatch.status : "failed"))}
                    </span>
                  }
                >
                  <div className="mt-1 font-mono text-[11.5px] text-[var(--ink-dim)]">
                    run {shownBatch.run_id.slice(0, 8)}
                    {shownBatch.created_at ? " · " + fmt.date(shownBatch.created_at) : ""}
                    {shownBatch.phase ? " · " + shownBatch.phase : ""}
                  </div>
                  {shownBatch.error && <p role="alert" className="mt-2 text-[13px] text-[#FCA5A5]">{shownBatch.error}</p>}
                  {Object.entries(shownBatch.result?.groups ?? {}).map(([sig, g]) => (
                    <div key={sig} className="mt-4">
                      <p className="mb-3 text-xs text-[var(--ink-muted)]">{tr("calibration.holdout", { train: g.train_n })}</p>
                      <CalibrationChart report={g.holdout} />
                    </div>
                  ))}
                </Section>
              )}
            </div>
          </div>
        )}
      </div>

      {review && config && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tr("review.label")}
          onKeyDown={(e) => e.key === "Escape" && !busy && setReview(null)}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-[rgba(5,8,12,0.85)] p-6"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--surface-3)] bg-[var(--surface-2)] shadow-[0_24px_64px_rgba(0,0,0,0.5)]">
            <div className="px-6 pt-5">
              <div className="text-xs uppercase tracking-wider text-[var(--ink-dim)]">{tr("review.eyebrow")}</div>
              <h2 className="mt-1.5 text-xl font-semibold">
                {review === "forecast" ? tr("review.forecastTitle") : tr("review.calibrationTitle")}
              </h2>
              <p className="mt-2 text-[13.5px] text-[var(--ink-muted)]">
                {review === "calibration" ? tr("review.calibrationBody", { n }) : chosen?.text}
              </p>
            </div>
            <div className="mx-6 mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-4">
              <label className="mb-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={simulate} disabled={!config.simulation} onChange={e => setSimulate(e.target.checked)} />{tr("simulation.enable")}</label>
              {simulate && config.simulation && <p className="mb-3 text-xs">{tr("simulation.calls", { n: simulationCalls(config.simulation) * (review === "calibration" ? n : 1), budget: config.simulation.budget_usd })}</p>}
              <div className="text-lg font-semibold">{tr("review.cap", { budget: config.budget_usd + (simulate ? config.simulation?.budget_usd ?? 0 : 0) })}</div>
              <p className="mt-1 text-xs text-[var(--ink-dim)]">{tr("review.capNote")}</p>
              <div className="mt-3 text-xs text-[var(--ink-muted)]">{tr("review.providers")}</div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {[...new Set([...providers, "openrouter (d1)", ...(simulate && config.simulation ? [config.simulation.game_master, ...config.simulation.actor_pool].map(m => m.provider) : [])])].map((p) => (
                  <span key={p} className="rounded bg-[var(--surface-3)] px-2 py-0.5 font-mono text-xs">{p}</span>
                ))}
              </div>
            </div>
            {[...config.analysts, ...(simulate && config.simulation ? [config.simulation.game_master, ...config.simulation.actor_pool] : [])].some((a) => ["codex", "claude_code", "devin", "agy"].includes(a.provider)) && (
              <div className={"mx-6 mt-3 flex gap-2.5 rounded-[10px] border px-3.5 py-3 text-[12.5px] " + warnChip}>
                <Check ok={false} />
                <div className="min-w-0"><p>{tr("review.subscription")}</p>
                  {simulate && <p className="mt-1">{tr("simulation.cli")}</p>}
                </div>
              </div>
            )}
            {review === "forecast" && (
              <ul className="mx-6 mt-3 flex list-disc flex-col gap-1 pl-4 text-[12.5px] text-[var(--ink-muted)]">
                <li>{tr("review.guardAsOf")}</li>
                <li>{tr("review.guardGates")}</li>
              </ul>
            )}
            <div className="mt-5 flex justify-end gap-2 border-t border-[var(--border)] px-6 py-4">
              <button type="button" autoFocus className={ghost + " min-h-11"} disabled={busy} onClick={() => setReview(null)}>
                {t("common.cancel")}
              </button>
              <button type="button" className={primary + " min-h-11"} disabled={busy} onClick={() => void action(launchReviewed)}>
                {tr("review.confirm")}
              </button>
            </div>
          </div>
        </div>
      )}

      {creating && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pr-new-question"
          onKeyDown={(e) => e.key === "Escape" && !busy && setCreating(false)}
          className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-[rgba(5,8,12,0.85)] p-6"
        >
          <form
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--surface-3)] bg-[var(--surface-2)] shadow-[0_24px_64px_rgba(0,0,0,0.5)]"
            onSubmit={(e) => {
              e.preventDefault();
              void action(async () => {
                const q = await prApi<Question>("/questions", "POST", {
                  text,
                  rules: source.trim() ? rules.trim() + "\n\n" + tr("newQuestion.sourcePrefix", { source: source.trim() }) : rules,
                  closes_at: new Date(deadline).toISOString(),
                  ...(qKind === "choice" ? { options: choiceOptions } : {}),
                  ...(qKind === "numeric" ? { numeric: { unit: qUnit.trim(), edges: edgeValues } } : {}),
                  ...(premiseId && premiseOutcome !== ""
                    ? { conditions: [{ question_id: premiseId, outcome: premiseOutcome === "1" ? 1 : premiseOutcome === "0" ? 0 : premiseOutcome }] }
                    : {}),
                });
                setText("");
                setRules("");
                setSource("");
                setDeadline("");
                setQOptions([{ label: "", description: "" }, { label: "", description: "" }]);
                setQUnit("");
                setQEdges("");
                setPremiseId("");
                setPremiseOutcome("");
                setCreating(false);
                setFilter("open");
                await refresh();
                pickQuestion(q.id);
              });
            }}
          >
            <div className="px-6 pt-5">
              <h2 id="pr-new-question" className="text-xl font-semibold">{tr("newQuestion.title")}</h2>
              <p className="mt-1.5 text-[13px] text-[var(--ink-muted)]">{tr("newQuestion.intro")}</p>
            </div>
            <div className="flex flex-col gap-3.5 px-6 pt-4">
              <div>
                <div id="pr-q-kind" className="text-xs text-[var(--ink-muted)]">{tr("newQuestion.kind")}</div>
                <div role="radiogroup" aria-labelledby="pr-q-kind" className="mt-1.5 flex gap-1 rounded-[10px] border border-[var(--border)] bg-[var(--surface-1)] p-1">
                  {(["binary", "choice", "numeric"] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={qKind === k}
                      onClick={() => setQKind(k)}
                      className={"min-h-9 flex-1 rounded-[7px] text-[13px] " + (qKind === k ? "bg-[var(--surface-2)] font-medium" : "text-[var(--ink-muted)]")}
                    >
                      {k === "binary" ? tr("newQuestion.kindBinary") : k === "choice" ? tr("newQuestion.kindChoice") : tr("newQuestion.kindNumeric")}
                    </button>
                  ))}
                </div>
                {qKind === "choice" && <p className="mt-1.5 text-[11.5px] text-[var(--ink-dim)]">{tr("newQuestion.choiceHint")}</p>}
                {qKind === "numeric" && <p className="mt-1.5 text-[11.5px] text-[var(--ink-dim)]">{tr("newQuestion.numericHint")}</p>}
              </div>
              <label className={label}>
                {tr("newQuestion.question")}
                <input
                  required
                  autoFocus
                  minLength={5}
                  className={field + " h-11"}
                  value={text}
                  placeholder={tr("newQuestion.questionPlaceholder")}
                  onChange={(e) => setText(e.target.value)}
                />
              </label>
              <label className={label}>
                {tr("newQuestion.rules")}
                <textarea
                  required
                  minLength={5}
                  rows={4}
                  className={field + " h-auto resize-y py-2.5"}
                  value={rules}
                  placeholder={tr("newQuestion.rulesPlaceholder")}
                  onChange={(e) => setRules(e.target.value)}
                />
              </label>
              {qKind === "choice" && (
                <fieldset className="min-w-0">
                  <legend className="text-xs text-[var(--ink-muted)]">{tr("newQuestion.options")}</legend>
                  <ol className="mt-1.5 flex flex-col gap-2">
                    {qOptions.map((o, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-2.5 w-5 flex-none text-right font-mono text-xs text-[var(--ink-dim)]">{i + 1}</span>
                        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                          <input
                            aria-label={tr("newQuestion.optionPlaceholder", { n: i + 1 })}
                            placeholder={tr("newQuestion.optionPlaceholder", { n: i + 1 })}
                            className={field + " mt-0"}
                            value={o.label}
                            onChange={(e) => setQOptions(qOptions.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))}
                          />
                          <input
                            aria-label={tr("newQuestion.optionDescription")}
                            placeholder={tr("newQuestion.optionDescription")}
                            className={field + " mt-0 h-9 text-[13px]"}
                            value={o.description}
                            onChange={(e) => setQOptions(qOptions.map((x, k) => (k === i ? { ...x, description: e.target.value } : x)))}
                          />
                        </div>
                        <button
                          type="button"
                          aria-label={tr("newQuestion.removeOption", { n: i + 1 })}
                          disabled={qOptions.length <= 2}
                          onClick={() => setQOptions(qOptions.filter((_, k) => k !== i))}
                          className="grid h-10 w-10 flex-none place-items-center rounded-lg text-[var(--ink-dim)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)] disabled:opacity-30"
                        >
                          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                            <path d="M3.5 3.5l7 7M10.5 3.5l-7 7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                          </svg>
                        </button>
                      </li>
                    ))}
                  </ol>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      className={ghost + " min-h-9"}
                      disabled={qOptions.length + (includeNone ? 1 : 0) >= 12}
                      onClick={() => setQOptions([...qOptions, { label: "", description: "" }])}
                    >
                      {tr("newQuestion.addOption")}
                    </button>
                    <label className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px]">
                      <input type="checkbox" checked={includeNone} onChange={(e) => setIncludeNone(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
                      {tr("newQuestion.includeNone")}
                    </label>
                  </div>
                </fieldset>
              )}
              {qKind === "numeric" && (
                <div className="flex flex-wrap gap-3">
                  <label className={label + " flex-[1_1_120px]"}>
                    {tr("newQuestion.unit")}
                    <input className={field + " h-11"} maxLength={40} value={qUnit} placeholder={tr("newQuestion.unitPlaceholder")} onChange={(e) => setQUnit(e.target.value)} />
                  </label>
                  <label className={label + " flex-[2_1_220px]"}>
                    {tr("newQuestion.edges")}
                    <input className={field + " h-11 font-mono"} value={qEdges} placeholder={tr("newQuestion.edgesPlaceholder")} onChange={(e) => setQEdges(e.target.value)} />
                  </label>
                </div>
              )}
              <div className="flex flex-wrap gap-3">
                <label className={label + " flex-[2_1_220px]"}>
                  {tr("newQuestion.condition")}
                  <select className={field + " h-11"} value={premiseId} onChange={(e) => { setPremiseId(e.target.value); setPremiseOutcome(""); }}>
                    <option value="">{tr("newQuestion.conditionNone")}</option>
                    {questions
                      .filter((q) => !q.conditions?.length && q.condition_status !== "failed")
                      .map((q) => (
                        <option key={q.id} value={q.id}>{q.text.slice(0, 90)}</option>
                      ))}
                  </select>
                </label>
                {premise && (
                  <label className={label + " flex-[1_1_180px]"}>
                    {tr("newQuestion.conditionOutcome")}
                    <select required className={field + " h-11"} value={premiseOutcome} onChange={(e) => setPremiseOutcome(e.target.value)}>
                      <option value="" disabled>—</option>
                      {premiseOutcomes.map((o) => (
                        <option key={String(o.value)} value={String(o.value)}>{o.text}</option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {premise && <p className="-mt-2 text-[11.5px] text-[var(--ink-dim)]">{tr("newQuestion.conditionHint")}</p>}
              <div className="flex flex-wrap gap-3">
                <label className={label + " flex-[2_1_220px]"}>
                  {tr("newQuestion.source")}
                  <input className={field + " h-11"} value={source} placeholder={tr("newQuestion.sourcePlaceholder")} onChange={(e) => setSource(e.target.value)} />
                </label>
                <label className={label + " flex-[1_1_180px]"}>
                  {tr("newQuestion.deadline")}
                  <input required type="datetime-local" className={field + " h-11"} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
                </label>
              </div>
            </div>
            <div className="mx-6 mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-1)] px-4 py-3.5">
              <div className="text-[12.5px] font-semibold">{tr("newQuestion.checksTitle")}</div>
              <ul className="mt-2 flex flex-col gap-1.5 text-[12.5px] text-[var(--ink-muted)]">
                {newQuestionChecks.map((c) => (
                  <li key={c.text} className="flex gap-2.5"><Check ok={c.ok} />{c.text}</li>
                ))}
              </ul>
              <p className="mt-2.5 text-[11.5px] text-[var(--ink-dim)]">{tr("newQuestion.checksNote")}</p>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-[var(--border)] px-6 py-4">
              <button type="button" className={ghost + " min-h-11"} disabled={busy} onClick={() => setCreating(false)}>
                {t("common.cancel")}
              </button>
              <button type="submit" className={primary + " min-h-11"} disabled={busy || !enabled || (qKind === "choice" && !optionsOk) || (qKind === "numeric" && !edgesOk) || (!!premiseId && premiseOutcome === "")}>
                {tr("newQuestion.create")}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
