"use client";

import { ArrowDown } from "lucide-react";
import { Notice, labelStyle } from "@/components/phy/ui";
import { IO_PORT_COLORS } from "@/components/pipeline/nodeTypes";
import { STAGE_COLORS } from "@/components/pipeline/stages";
import { translate, useLocale, useT } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n";
import { interpolateSteps, pickL10n } from "@/lib/pipeline/catalogText";
import type { NodeSchema, NodeSpec, OutputPreview, PortSpec } from "@/lib/pipeline/contracts";

/** The only data figures the sheet is allowed to paint: the persisted run's preview or the inferred schema (AG-1). */
export interface OutputFacts { figures: string | null; columns: string[] }

const count = (value: number, locale: Locale) => new Intl.NumberFormat(locale).format(value);

export function outputFacts(preview: OutputPreview | undefined, schema: NodeSchema | undefined, locale: Locale): OutputFacts {
  if (preview) {
    return {
      figures: translate(locale, "shell.home.rowsCols", { rows: count(preview.rows.length, locale), cols: count(preview.columns.length, locale) }),
      columns: preview.columns,
    };
  }
  if (schema?.status === "known" && schema.columns.length > 0) return { figures: null, columns: schema.columns.map(column => column.name) };
  return { figures: null, columns: [] };
}

function PortRow({ port }: { port: PortSpec }) {
  const { locale } = useLocale();
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span aria-hidden="true" className="shrink-0 rounded-[2px]" style={{ width: 4, height: 8, background: IO_PORT_COLORS[port.type] }} />
      <span className="shrink-0 text-xs font-semibold text-[var(--ink-primary)]">{translate(locale, `pipeline.portTypes.${port.type}`)}</span>
      <span className="min-w-0 truncate text-xs text-[var(--ink-muted)]" title={pickL10n(port.description, locale)}>
        {`→ ${pickL10n(port.description, locale)}`}
      </span>
    </span>
  );
}

function PortWell({ title, ports, figures, columns }: { title: string; ports: PortSpec[]; figures?: string | null; columns?: string[] }) {
  const t = useT();
  const extra = figures ?? (columns && columns.length > 0 ? columns.join(", ") : null);
  return (
    <div className="flex flex-col gap-1 rounded-xl border p-3" style={{ background: "var(--surface-2)", borderColor: "var(--border)" }}>
      <span style={labelStyle}>{title}</span>
      {ports.length === 0 ? (
        <span className="text-xs text-[var(--ink-muted)]">{t("pipeline.sheet.nothingIn")}</span>
      ) : (
        ports.map(port => <PortRow key={port.name} port={port} />)
      )}
      {extra && <span className="text-xs text-[var(--ink-dim)]">{extra}</span>}
    </div>
  );
}

function SuggestionChips({ kinds, labels, onOpenPreview }: { kinds: string[]; labels: Record<string, string>; onOpenPreview?: (kind: string) => void }) {
  const t = useT();
  if (kinds.length === 0) return <span className="text-xs text-[var(--ink-muted)]">{t("pipeline.sheet.none")}</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {kinds.map(kind => {
        const label = labels[kind] ?? kind;
        const className = "inline-flex items-center rounded-lg px-2 py-1 text-xs text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]";
        return onOpenPreview ? (
          <button key={kind} type="button" onClick={() => onOpenPreview(kind)} className={className} style={{ background: "var(--surface-2)" }}>{label}</button>
        ) : (
          <span key={kind} className={className} style={{ background: "var(--surface-2)" }}>{label}</span>
        );
      })}
    </span>
  );
}

export interface HowItWorksTabProps {
  spec: NodeSpec;
  /** The node's current values: the «QUÉ HACE» steps interpolate them (SC-4). */
  params?: Record<string, unknown>;
  /** From the persisted run's output_preview or the inferred schema; never the catalogue example. */
  facts?: OutputFacts;
  /** kind → catalogue label in the active language, for the «suele ir antes/después» chips. */
  labels?: Record<string, string>;
  onOpenPreview?: (kind: string) => void;
  onOpenTemplate?: (template: string) => void;
}

/** S6 · «Cómo funciona»: what it does, ENTRA → QUÉ HACE → SALE, usual neighbours and common mistakes. */
export function HowItWorksTab({ spec, params, facts, labels = {}, onOpenPreview, onOpenTemplate }: HowItWorksTabProps) {
  const t = useT();
  const { locale } = useLocale();
  const steps = interpolateSteps(spec, params ?? {}, locale);
  const missing = spec.howTo.missing ? pickL10n(spec.howTo.missing, locale) : "";
  const stageColor = STAGE_COLORS[spec.stage];
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-[var(--ink-muted)]">{pickL10n(spec.description, locale)}</p>
      {missing && (
        <Notice tone="warn">
          <span className="flex flex-col gap-1">
            <span style={labelStyle}>{t("pipeline.sheet.missing")}</span>
            <span className="text-sm">{missing}</span>
          </span>
        </Notice>
      )}
      <ol aria-label={t("pipeline.sheet.flowAria")} className="m-0 flex list-none flex-col gap-2 p-0">
        <li>
          <PortWell title={t("pipeline.sheet.enters")} ports={spec.inputs} />
          <div aria-hidden="true" className="flex justify-center pt-2 text-[var(--ink-dim)]"><ArrowDown size={12} /></div>
        </li>
        <li>
          <div className="flex flex-col gap-2 rounded-xl border p-3"
            style={{ background: `color-mix(in srgb, ${stageColor} 14%, transparent)`, borderColor: `color-mix(in srgb, ${stageColor} 35%, transparent)` }}>
            <span style={{ ...labelStyle, color: stageColor }}>{t("pipeline.sheet.whatItDoes")}</span>
            <ol className="m-0 flex list-decimal flex-col gap-1 pl-4">
              {steps.map((step, index) => <li key={index} className="text-xs text-[var(--ink-primary)]">{step}</li>)}
            </ol>
          </div>
          <div aria-hidden="true" className="flex justify-center pt-2 text-[var(--ink-dim)]"><ArrowDown size={12} /></div>
        </li>
        <li>
          <PortWell title={t("pipeline.sheet.exits")} ports={spec.outputs} figures={facts?.figures} columns={facts?.columns} />
        </li>
      </ol>
      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-1">
          <span className="text-xs text-[var(--ink-muted)]">{t("pipeline.sheet.usuallyAfter")}</span>
          <SuggestionChips kinds={spec.howTo.after} labels={labels} onOpenPreview={onOpenPreview} />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-[var(--ink-muted)]">{t("pipeline.sheet.usuallyBefore")}</span>
          <SuggestionChips kinds={spec.howTo.before} labels={labels} onOpenPreview={onOpenPreview} />
        </div>
      </div>
      {spec.howTo.commonErrors.length > 0 && (
        <details className="rounded-xl border p-3" style={{ background: "var(--surface-1)", borderColor: "var(--border)" }}>
          <summary className="cursor-pointer text-sm font-semibold text-[var(--ink-primary)]">{t("pipeline.sheet.commonErrors")}</summary>
          <div className="flex flex-col gap-2 pt-2">
            {spec.howTo.commonErrors.map((error, index) => (
              <div key={index} className="flex flex-col gap-1">
                <span className="text-sm text-[var(--ink-primary)]">{pickL10n(error.symptom, locale)}</span>
                <span className="text-sm text-[var(--ink-muted)]">{pickL10n(error.fix, locale)}</span>
              </div>
            ))}
          </div>
        </details>
      )}
      {spec.howTo.template && (
        <button type="button" onClick={() => onOpenTemplate?.(spec.howTo.template as string)}
          className="inline-flex h-8 w-fit items-center rounded-lg px-2 text-xs text-[var(--ink-muted)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]">
          {t("pipeline.sheet.openTemplate", { template: spec.howTo.template })}
        </button>
      )}
    </div>
  );
}
