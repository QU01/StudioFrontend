"use client";
// Paso 1 · Informe: describe la situación; crear la ficha no llama a modelos, diseñar sí
// (revisión de costo 409). `DraftPanel` es el mismo paso para una ficha ya creada.
import { useState } from "react";
import type { ProviderCatalogGroup } from "@/lib/agent-api";
import type { SimulationConfig, Wargame } from "@/lib/primeRadiant";
import { SimulationSettings } from "../SimulationPanel";
import {
  area, badChip, chip, field, ghost, iconBtn, JOB_ACTIVE, kicker, labelCls, mutedChip, panel, primary, useWg, warnChip,
} from "./shared";

export interface BriefBody {
  title: string;
  brief: string;
  horizon_days: number;
  kind: "real" | "hypothetical";
  domain: string;
  outcomes: string[] | null;
  use_evidence: boolean;
  anonymize: boolean;
  control: boolean;
}

function SimulatorBlock({
  value, onChange, groups, maxBudget,
}: { value: SimulationConfig | null; onChange: (v: SimulationConfig | null) => void; groups: ProviderCatalogGroup[]; maxBudget: number }) {
  const tr = useWg();
  return (
    <section className="min-w-0 space-y-2" aria-labelledby="wr-models">
      <h3 id="wr-models" className={kicker}>{tr("brief.models")}</h3>
      <SimulationSettings value={value} onChange={onChange} groups={groups} maxBudget={maxBudget} />
      <p className="text-[11.5px] text-[var(--ink-dim)]">{tr("brief.modelsNote")}</p>
    </section>
  );
}

function Toggle({ checked, onChange, title, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; title: string; hint: string; disabled?: boolean }) {
  return (
    <label className={"flex min-h-11 items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-3 " + (disabled ? "opacity-50" : "cursor-pointer")}>
      <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--accent)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0">
        <span className="block text-[13.5px] font-medium">{title}</span>
        <span className="mt-0.5 block text-[12px] text-[var(--ink-muted)]">{hint}</span>
      </span>
    </label>
  );
}

export function BriefForm({
  sim, onSimChange, groups, maxBudget, busy, enabled, onSubmit, onCancel,
}: {
  sim: SimulationConfig | null;
  onSimChange: (v: SimulationConfig | null) => void;
  groups: ProviderCatalogGroup[];
  maxBudget: number;
  busy: boolean;
  enabled: boolean;
  onSubmit: (body: BriefBody) => void;
  onCancel: () => void;
}) {
  const tr = useWg();
  const [title, setTitle] = useState(""), [brief, setBrief] = useState("");
  const [kind, setKind] = useState<"real" | "hypothetical">("real");
  const [horizon, setHorizon] = useState(30), [domain, setDomain] = useState("");
  const [outcomes, setOutcomes] = useState<string[]>([]);
  const [evidence, setEvidence] = useState(false), [control, setControl] = useState(false);
  // null = derived from the kind (real → aliases, hypothetical → real names).
  const [realNames, setRealNames] = useState<boolean | null>(null);
  const names = realNames ?? kind === "hypothetical";
  const filled = outcomes.map((o) => o.trim()).filter(Boolean);
  const outcomesOk = filled.length === 0 || (filled.length >= 2 && filled.length <= 6);
  const valid = title.trim().length >= 3 && brief.trim().length >= 10 && horizon > 0 && horizon <= 3650 && outcomesOk;

  return (
    <form
      className="flex flex-wrap gap-5"
      aria-label={tr("brief.title")}
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        onSubmit({
          title: title.trim(), brief: brief.trim(), horizon_days: horizon, kind, domain: domain.trim(),
          outcomes: filled.length ? filled : null, use_evidence: evidence, anonymize: !names, control,
        });
      }}
    >
      <div className={panel + " flex-[999_1_480px] space-y-4 p-5"}>
        <div>
          <h2 className="text-[20px] font-semibold">{tr("brief.title")}</h2>
          <p className="mt-1 text-[13px] text-[var(--ink-muted)]">{tr("brief.intro")}</p>
        </div>
        <label className={labelCls}>
          {tr("brief.name")}
          <input required minLength={3} maxLength={200} className={field} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className={labelCls}>
          {tr("brief.situation")}
          <textarea required minLength={10} maxLength={8000} rows={6} className={area} value={brief} placeholder={tr("brief.situationPlaceholder")} onChange={(e) => setBrief(e.target.value)} />
        </label>
        <fieldset>
          <legend className={labelCls}>{tr("brief.kind")}</legend>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
            {(["real", "hypothetical"] as const).map((k) => (
              <label key={k} className={"flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border px-3 " + (kind === k ? "border-[var(--accent)] bg-[var(--surface-1)]" : "border-[var(--surface-3)]")}>
                <input type="radio" name="wr-kind" className="h-4 w-4 accent-[var(--accent)]" checked={kind === k} onChange={() => setKind(k)} />
                <span className="text-[13.5px]">{tr("kind." + k)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelCls}>
            {tr("brief.horizon")}
            <input type="number" min={1} max={3650} required className={field} value={horizon} onChange={(e) => setHorizon(Number(e.target.value))} />
          </label>
          <label className={labelCls}>
            {tr("brief.domain")}
            <input maxLength={120} className={field} value={domain} placeholder={tr("brief.domainPlaceholder")} onChange={(e) => setDomain(e.target.value)} />
          </label>
        </div>
        <fieldset>
          <legend className={labelCls}>{tr("brief.outcomes")}</legend>
          <div className="mt-1.5 space-y-2">
            {outcomes.map((o, i) => (
              <div key={i} className="flex gap-2">
                <input aria-label={tr("brief.outcomeN", { n: i + 1 })} maxLength={200} className={field + " mt-0"} value={o} onChange={(e) => setOutcomes(outcomes.map((x, j) => (j === i ? e.target.value : x)))} />
                <button type="button" className={iconBtn} aria-label={tr("brief.removeOutcome", { n: i + 1 })} onClick={() => setOutcomes(outcomes.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
            {outcomes.length < 6 && (
              <button type="button" className={ghost} onClick={() => setOutcomes([...outcomes, ""])}>{tr("brief.addOutcome")}</button>
            )}
            {!outcomesOk && <p className="text-[12px] text-[var(--warning)]">{tr("brief.outcomesRange")}</p>}
          </div>
        </fieldset>
        <div className="grid gap-2">
          <Toggle checked={evidence} onChange={setEvidence} title={tr("brief.evidence")} hint={tr("brief.evidenceHint")} />
          <Toggle checked={names} onChange={setRealNames} title={tr("brief.realNames")} hint={tr("brief.realNamesHint")} />
          <Toggle checked={control} onChange={setControl} title={tr("brief.control")} hint={tr("brief.controlHint")} />
        </div>
      </div>
      <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-4">
        <SimulatorBlock value={sim} onChange={onSimChange} groups={groups} maxBudget={maxBudget} />
        <div className={panel}>
          <h3 className={kicker}>{tr("brief.costTitle")}</h3>
          <p className="mt-2 text-[13px]">{tr("brief.costDesign")}</p>
          <p className="mt-1.5 text-[12px] text-[var(--ink-muted)]">{tr("brief.costRuns")}</p>
          {!sim && <p className="mt-2 text-[12px] text-[var(--warning)]">{tr("brief.needSim")}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={ghost} disabled={busy} onClick={onCancel}>{tr("brief.cancel")}</button>
            <button type="submit" className={primary} disabled={busy || !valid || !sim || !enabled}>{tr("brief.submit")}</button>
          </div>
        </div>
      </aside>
    </form>
  );
}

/** Step 1 of an existing ficha: brief, design status and the design button. */
export function DraftPanel({
  wargame, sim, onSimChange, groups, maxBudget, busy, enabled, onDesign,
}: {
  wargame: Wargame;
  sim: SimulationConfig | null;
  onSimChange: (v: SimulationConfig | null) => void;
  groups: ProviderCatalogGroup[];
  maxBudget: number;
  busy: boolean;
  enabled: boolean;
  onDesign: () => void;
}) {
  const tr = useWg();
  const job = wargame.job;
  const designing = !!job && job.kind === "wargame_design" && JOB_ACTIVE.includes(job.status);
  const failed = job?.kind === "wargame_design" && (job.status === "failed" || job.status === "interrupted");
  return (
    <div className="flex flex-wrap gap-5">
      <section className={panel + " flex-[999_1_480px] space-y-3 p-5"} aria-label={tr("brief.title")}>
        <div className="flex flex-wrap gap-1.5">
          <span className={chip + " " + mutedChip}>{tr("kind." + wargame.kind)}</span>
          <span className={chip + " " + mutedChip}>{tr("room.horizon", { n: wargame.horizon_days })}</span>
          {wargame.domain && <span className={chip + " " + mutedChip}>{wargame.domain}</span>}
          <span className={chip + " " + mutedChip}>{wargame.anonymize ? tr("room.anonymized") : tr("room.realNames")}</span>
          {wargame.use_evidence && <span className={chip + " " + mutedChip}>{tr("brief.evidence")}</span>}
          {wargame.control && <span className={chip + " " + mutedChip}>{tr("brief.control")}</span>}
        </div>
        <p className="whitespace-pre-wrap text-[13.5px]">{wargame.brief}</p>
        {wargame.outcomes && (
          <ul className="flex flex-wrap gap-1.5" aria-label={tr("brief.outcomes")}>
            {wargame.outcomes.map((o) => <li key={o.id} className={chip + " " + mutedChip}>{o.label}</li>)}
          </ul>
        )}
        {designing && (
          <p role="status" className={"rounded-lg border px-3 py-2 text-[13px] " + warnChip}>
            {tr("brief.designing", { phase: tr("phase." + (job?.phase || "queued")) })}
          </p>
        )}
        {failed && (
          <p role="alert" className={"break-words rounded-lg border px-3 py-2 text-[13px] " + badChip}>
            {tr("status." + job!.status)} · {job!.failure?.code ?? ""} {job!.failure?.message ?? job!.error ?? ""}
          </p>
        )}
      </section>
      <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-4">
        <SimulatorBlock value={sim} onChange={onSimChange} groups={groups} maxBudget={maxBudget} />
        <div className={panel}>
          <p className="text-[13px]">{tr("brief.costDesign")}</p>
          {!sim && <p className="mt-2 text-[12px] text-[var(--warning)]">{tr("brief.needSim")}</p>}
          <button type="button" className={primary + " mt-3"} disabled={busy || designing || !sim || !enabled} onClick={onDesign}>
            {tr("brief.submit")}
          </button>
        </div>
      </aside>
    </div>
  );
}
