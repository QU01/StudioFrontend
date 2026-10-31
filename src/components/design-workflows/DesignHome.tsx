"use client";

// Pestaña Campañas de Design con el patrón del inicio de Pipelines: compositor de QUO con
// órbitas arriba, tarjetas con la cadena de etapas de cada campaña y, al lado, cómo se
// arma una campaña y qué Modelos de Dominio anclan las publicadas.
//
// El compositor manda el texto al chat compartido de QUO (el mismo `sendMessage` que usa
// Pipelines); la respuesta se sigue en el mini panel del chat. Nada se publica desde aquí.

import { useId, useMemo, useState } from "react";
import { FolderOpen, Play, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { useLocale, useT } from "@/lib/i18n";
import { chrome } from "@/lib/ui/chrome";
import { useAgentStream } from "@/stores/agentStream";
import type { DesignWorkflowSpec, WorkflowIndexEntry } from "@/lib/designWorkflows";
import { QuoTypingDots } from "@/components/pipeline/quo/QuoTypingDots";
import { Segmented } from "@/components/shell/Segmented";
import { StatusPill } from "@/components/shell/StatusPill";
import {
  CAMPAIGN_STAGES,
  CAMPAIGN_STAGE_TONES,
  budgetLabel,
  fidelityLabel,
  strategyLabel,
} from "./campaignDigest";

type FilterKey = "all" | "multi" | "phy";

function Dot({ color, size = 8 }: { color: string; size?: number }) {
  return (
    <span aria-hidden="true" className="shrink-0 rounded-full" style={{ width: size, height: size, background: color }} />
  );
}

// ── Compositor de QUO ────────────────────────────────────────────────────────────

export function DesignQuoHero() {
  const t = useT();
  const id = useId();
  const [value, setValue] = useState("");
  const busy = useAgentStream((s) => s.isStreaming);
  const empty = !value.trim();
  const blocked = empty || busy;
  const submit = () => {
    if (blocked) return;
    const text = `${t("designWorkflows.layout.hero.messagePrefix")} ${value.trim()}`;
    void useAgentStream.getState().sendMessage(text);
    setValue("");
    toast.info(t("designWorkflows.layout.hero.sent"));
  };
  return (
    <section className="relative flex flex-col items-center gap-3.5 overflow-hidden pb-1 pt-2 text-center">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-[-32px] h-[260px] w-[720px] -translate-x-1/2 rounded-[50%]"
        style={{ border: "1px solid color-mix(in srgb, var(--electric) 13%, transparent)" }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-2 h-[180px] w-[480px] -translate-x-1/2 rounded-[50%]"
        style={{ border: "1px dashed color-mix(in srgb, var(--ink-dim) 16%, transparent)" }}
      />
      <h2 className="relative m-0 text-xl font-semibold">{t("designWorkflows.layout.hero.title")}</h2>
      <p className="relative m-0 max-w-[560px] text-sm leading-normal text-[var(--ink-muted)]">
        {t("designWorkflows.layout.hero.subtitle")}
      </p>
      <div
        className="relative flex w-full max-w-[720px] flex-col gap-2.5 text-left"
        style={{
          padding: "12px 12px 10px 14px",
          borderRadius: 14,
          background: chrome.composer,
          border: `1px solid ${chrome.composerLine}`,
          boxShadow: chrome.composerShadow,
        }}
      >
        <label className="sr-only" htmlFor={id}>
          {t("designWorkflows.layout.hero.label")}
        </label>
        <Textarea
          id={id}
          rows={3}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={t("designWorkflows.layout.hero.placeholder")}
          className="min-h-0 resize-none rounded-none border-0 bg-transparent p-0 text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
          style={{ color: "var(--ink-primary)", lineHeight: "21px" }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
        />
        <div className="flex flex-wrap items-center gap-2">
          {empty ? (
            <p id={`${id}-hint`} className="m-0 text-xs text-[var(--ink-dim)]">
              {t("designWorkflows.layout.hero.empty")}
            </p>
          ) : null}
          <span className="flex-1" />
          <button
            type="button"
            className="hitl-focusable inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            style={{ background: "var(--electric)", color: "var(--surface-0)" }}
            disabled={blocked}
            aria-busy={busy || undefined}
            aria-describedby={empty ? `${id}-hint` : undefined}
            onClick={submit}
          >
            {busy && <QuoTypingDots color="var(--surface-0)" />}
            {busy ? t("designWorkflows.layout.hero.ctaBusy") : t("designWorkflows.layout.hero.cta")}
          </button>
        </div>
      </div>
    </section>
  );
}

// ── Tarjeta de campaña ───────────────────────────────────────────────────────────

function CampaignCard({
  wf,
  spec,
  recent,
  launching,
  opening,
  confirming,
  deleting,
  onLaunch,
  onOpen,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: {
  wf: WorkflowIndexEntry;
  spec: DesignWorkflowSpec | undefined;
  recent: boolean;
  launching: boolean;
  opening: boolean;
  confirming: boolean;
  deleting: boolean;
  onLaunch: () => void;
  onOpen: () => void;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const chain = spec
    ? [
        {
          tone: CAMPAIGN_STAGE_TONES.datos,
          text:
            spec.datos.fuentes.length === 1
              ? t("designWorkflows.layout.chain.sourcesOne")
              : t("designWorkflows.layout.chain.sourcesOther", { count: spec.datos.fuentes.length }),
        },
        { tone: CAMPAIGN_STAGE_TONES.aprendizaje, text: fidelityLabel(t, spec) },
        {
          tone: CAMPAIGN_STAGE_TONES.mejora,
          text: t("designWorkflows.layout.chain.starts", {
            strategy: strategyLabel(t, spec.mejora.strategy),
            n: spec.mejora.n_starts,
          }),
        },
        {
          tone: CAMPAIGN_STAGE_TONES.pareto,
          text:
            spec.pareto.objectives.length === 1
              ? t("designWorkflows.layout.chain.objectivesOne")
              : t("designWorkflows.layout.chain.objectivesOther", { count: spec.pareto.objectives.length }),
        },
      ]
    : [];
  const objectives = spec?.pareto.objectives ?? [];
  return (
    <article
      className={chrome.card + " flex flex-col gap-3 p-4"}
      style={recent ? { borderColor: "var(--accent)" } : undefined}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className="inline-flex max-w-full items-center gap-2 rounded-full px-2.5 py-1 font-mono"
          style={{ border: "1px solid rgba(255,255,255,0.16)" }}
          title={wf.domain_model_ref}
        >
          <Dot color={CAMPAIGN_STAGE_TONES.modelo} />
          <span className="truncate">{wf.domain_model_ref || "—"}</span>
        </span>
        {spec ? (
          <span className="font-mono text-[var(--ink-muted)]">
            {budgetLabel(t, spec, locale)} · {t("designWorkflows.layout.meta.seed", { seed: spec.seed })}
          </span>
        ) : null}
        <span className="ml-auto">
          {recent ? (
            <StatusPill tone="ok">{t("designWorkflows.list.card.recentlyPublished")}</StatusPill>
          ) : (
            <span className="font-mono text-[var(--ink-dim)]" title={wf.sha256}>
              v{wf.version}
            </span>
          )}
        </span>
      </div>
      <div className="min-w-0">
        <h3 className="m-0 truncate font-mono text-base font-semibold" title={`${wf.name}@${wf.version}`}>
          {wf.name}
        </h3>
        {objectives.length > 0 ? (
          <p className="m-0 mt-1 text-[13px] text-[var(--ink-muted)]">
            {objectives.map((o, i) => (
              <span key={`${o.qoi}-${i}`}>
                {i > 0 ? " · " : ""}
                <span className="text-[var(--ink-primary)]">
                  {o.direction} {o.qoi}
                </span>
              </span>
            ))}
          </p>
        ) : null}
      </div>
      {spec ? (
        <ol
          aria-label={t("designWorkflows.layout.chainLabel")}
          className="m-0 flex list-none flex-wrap items-center gap-1.5 rounded-xl bg-[var(--surface-1)] p-2"
        >
          {chain.map((step, i) => (
            <li key={i} className="contents">
              {i > 0 ? (
                <span aria-hidden="true" className="text-[var(--ink-dim)]">
                  →
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--surface-2)] px-2 py-1 text-[11.5px]">
                <Dot color={step.tone} size={7} />
                {step.text}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <Skeleton className="h-10 w-full" />
      )}
      {confirming ? (
        <div className="mt-auto flex flex-wrap items-center gap-2">
          <span className="text-sm text-[var(--ink-muted)]">{t("designWorkflows.list.card.deleteQuestion")}</span>
          <button
            type="button"
            disabled={deleting}
            onClick={onDelete}
            className="h-10 rounded-xl border border-[rgba(239,68,68,0.45)] px-3 text-sm font-medium text-[var(--error)] disabled:opacity-60"
          >
            {deleting ? t("designWorkflows.list.card.deleting") : t("common.delete")}
          </button>
          <button type="button" onClick={onCancelDelete} className="h-10 rounded-xl px-3 text-sm text-[var(--ink-muted)]">
            {t("common.cancel")}
          </button>
        </div>
      ) : (
        <div className="mt-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={launching}
            onClick={onLaunch}
            className="hitl-focusable inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-3)] px-3.5 text-sm font-semibold disabled:opacity-50"
            style={recent ? { background: "var(--electric)", borderColor: "var(--electric)", color: "var(--surface-0)" } : undefined}
          >
            <Play size={12} aria-hidden="true" />
            {launching ? t("designWorkflows.list.card.launching") : t("designWorkflows.list.card.launch")}
          </button>
          <button
            type="button"
            disabled={opening}
            onClick={onOpen}
            className="hitl-focusable inline-flex h-10 items-center gap-2 rounded-xl px-3 text-sm text-[var(--ink-muted)] disabled:opacity-50"
          >
            <FolderOpen size={14} aria-hidden="true" />
            {opening ? t("designWorkflows.list.card.opening") : t("designWorkflows.list.card.open")}
          </button>
          <button
            type="button"
            onClick={onAskDelete}
            aria-label={t("designWorkflows.list.card.deleteAria", { name: wf.name })}
            className="hitl-focusable ml-auto inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-dim)] hover:bg-[var(--surface-3)] hover:text-[var(--error)]"
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </div>
      )}
    </article>
  );
}

// ── Pestaña completa (lista poblada) ─────────────────────────────────────────────

export interface CampaignGalleryProps {
  workflows: WorkflowIndexEntry[];
  specs: Record<string, DesignWorkflowSpec>;
  recentlyPublished: string | null;
  launching: string | null;
  opening: string | null;
  confirmDelete: string | null;
  deleting: string | null;
  onLaunch: (name: string, version: string) => void;
  onOpen: (name: string, version: string) => void;
  onAskDelete: (name: string | null) => void;
  onDelete: (name: string) => void;
  onOpenRegistry?: () => void;
}

export function CampaignGallery({
  workflows,
  specs,
  recentlyPublished,
  launching,
  opening,
  confirmDelete,
  deleting,
  onLaunch,
  onOpen,
  onAskDelete,
  onDelete,
  onOpenRegistry,
}: CampaignGalleryProps) {
  const t = useT();
  const [filter, setFilter] = useState<FilterKey>("all");
  const [query, setQuery] = useState("");

  const isMulti = (key: string) => {
    const mode = specs[key]?.aprendizaje.fidelity.mode;
    return mode === "staircase" || mode === "residual";
  };
  const isPhy = (key: string) => specs[key]?.mejora.strategy.startsWith("phycore") ?? false;
  const keyOf = (wf: WorkflowIndexEntry) => `${wf.name}@${wf.version}`;
  const counts = {
    all: workflows.length,
    multi: workflows.filter((wf) => isMulti(keyOf(wf))).length,
    phy: workflows.filter((wf) => isPhy(keyOf(wf))).length,
  };
  const q = query.trim().toLowerCase();
  const visible = workflows.filter((wf) => {
    const key = keyOf(wf);
    if (filter === "multi" && !isMulti(key)) return false;
    if (filter === "phy" && !isPhy(key)) return false;
    return !q || wf.name.toLowerCase().includes(q) || wf.domain_model_ref.toLowerCase().includes(q);
  });

  // Modelos ancla: nombre del Modelo de Dominio → nº de campañas que lo usan.
  const anchors = useMemo(() => {
    const byModel = new Map<string, number>();
    for (const wf of workflows) {
      const model = wf.domain_model_ref.split("@")[0] || "—";
      byModel.set(model, (byModel.get(model) ?? 0) + 1);
    }
    return [...byModel.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [workflows]);

  return (
    <div className="flex flex-wrap items-start gap-5">
      <div className="flex min-w-0 flex-[999_1_640px] flex-col gap-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-2 text-[15px] font-semibold">{t("designWorkflows.layout.publishedTitle")}</h2>
          <Segmented
            ariaLabel={t("designWorkflows.layout.filterLabel")}
            mode="pressed"
            size={32}
            value={filter}
            onChange={(id) => setFilter(id as FilterKey)}
            options={[
              { id: "all", label: t("designWorkflows.layout.filterAll", { count: counts.all }) },
              { id: "multi", label: t("designWorkflows.layout.filterMulti", { count: counts.multi }) },
              { id: "phy", label: t("designWorkflows.layout.filterPhy", { count: counts.phy }) },
            ]}
          />
          <label className="relative ml-auto block min-w-[200px] flex-[0_1_260px]">
            <span className="sr-only">{t("designWorkflows.layout.searchPlaceholder")}</span>
            <Search size={16} aria-hidden="true" className="absolute left-3 top-2.5 text-[var(--ink-dim)]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("designWorkflows.layout.searchPlaceholder")}
              className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-1)] pl-9 pr-3 text-[13px] focus-visible:outline-2 focus-visible:outline-[var(--electric)]"
            />
          </label>
        </div>
        {visible.length === 0 ? (
          <p className="py-6 text-sm text-[var(--ink-muted)]">{t("designWorkflows.layout.noMatch")}</p>
        ) : (
          <div className="grid gap-3.5" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 360px), 1fr))" }}>
            {visible.map((wf) => {
              const key = keyOf(wf);
              return (
                <CampaignCard
                  key={key}
                  wf={wf}
                  spec={specs[key]}
                  recent={recentlyPublished === key}
                  launching={launching === key}
                  opening={opening === key}
                  confirming={confirmDelete === wf.name}
                  deleting={deleting === wf.name}
                  onLaunch={() => onLaunch(wf.name, wf.version)}
                  onOpen={() => onOpen(wf.name, wf.version)}
                  onAskDelete={() => onAskDelete(wf.name)}
                  onCancelDelete={() => onAskDelete(null)}
                  onDelete={() => onDelete(wf.name)}
                />
              );
            })}
          </div>
        )}
      </div>

      <aside aria-label={t("designWorkflows.layout.asideLabel")} className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
        <section className={chrome.card + " p-[18px]"}>
          <h2 className="text-sm font-semibold">{t("designWorkflows.layout.stagesTitle")}</h2>
          <ol className="mt-3.5 flex flex-col gap-2.5 text-[13px]">
            {CAMPAIGN_STAGES.map((stage, i) => (
              <li key={stage} className="flex items-center gap-2.5">
                <span className="w-[22px] font-mono text-xs text-[var(--ink-dim)]">{String(i + 1).padStart(2, "0")}</span>
                <Dot color={CAMPAIGN_STAGE_TONES[stage]} />
                {t(`designWorkflows.builder.stages.${stage}`)}
                <span className="ml-auto text-right text-xs text-[var(--ink-dim)]">
                  {t(`designWorkflows.layout.stageHints.${stage}`)}
                </span>
              </li>
            ))}
          </ol>
        </section>
        {anchors.length > 0 ? (
          <section className={chrome.card + " p-[18px]"}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">{t("designWorkflows.layout.anchorsTitle")}</h2>
              {onOpenRegistry ? (
                <button type="button" onClick={onOpenRegistry} className="text-[12.5px] text-[var(--electric-bright)] hover:underline">
                  {t("designWorkflows.layout.anchorsLink")}
                </button>
              ) : null}
            </div>
            <ul className="mt-3 flex flex-col gap-1.5">
              {anchors.map(([model, n]) => (
                <li key={model} className="flex items-center gap-2.5 rounded-[10px] bg-[var(--surface-1)] px-3 py-2.5 text-[13px]">
                  <span className="min-w-0 truncate font-mono font-semibold">{model}</span>
                  <span className="ml-auto shrink-0 font-mono text-xs text-[var(--ink-muted)]">
                    {n === 1
                      ? t("designWorkflows.layout.campaignsOne")
                      : t("designWorkflows.layout.campaignsOther", { count: n })}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </aside>
    </div>
  );
}
