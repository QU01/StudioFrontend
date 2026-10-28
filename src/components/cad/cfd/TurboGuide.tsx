"use client";

// TurboGuide — piezas del recorrido guiado de Turbomaquinaria (CFD-8, diseño «Interfaz guiada»).
//
// La pantalla anterior mezclaba todas las acciones en un inspector único y sus pasos sólo decían
// «activo/pendiente». Aquí cada paso dice qué programa corre, en qué estado está y qué entrega al
// siguiente; y cada pantalla abre explicando qué hace. Son piezas sin estado de servidor: el
// cableado con la API vive en `TurboWorkspace`.

import { useState, type CSSProperties, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { DeckSlot } from "@/lib/turbo/api";

export const GUIDE_STEPS = ["map", "meanline", "blades", "run", "results", "data"] as const;
export type GuideStep = typeof GUIDE_STEPS[number];
export type StepState = "done" | "warn" | "live" | "edit" | "todo" | "stale" | "failed";

const mono: CSSProperties = { fontFamily: "var(--quasar-font-mono)" };
const BORDER = "1px solid rgba(255,255,255,0.08)";

export const cardStyle: CSSProperties = {
  background: "var(--surface-1)", border: BORDER, borderRadius: 12,
};

export function Card({ children, className = "", style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return <section className={`flex flex-col gap-3 p-4 ${className}`} style={{ ...cardStyle, ...style }}>{children}</section>;
}

export function Eyebrow({ children, color }: { children: ReactNode; color?: string }) {
  return (
    <span style={{ fontSize: 11, letterSpacing: "0.09em", textTransform: "uppercase", fontWeight: 600, color: color ?? "var(--ink-dim)" }}>
      {children}
    </span>
  );
}

export function GuideButton({ children, onClick, disabled, primary, danger, title }: {
  children: ReactNode; onClick?: () => void; disabled?: boolean; primary?: boolean; danger?: boolean; title?: string;
}) {
  return (
    <button
      type="button" onClick={onClick} disabled={disabled} title={title}
      className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
      style={{
        background: primary ? "var(--electric)" : "var(--surface-2)",
        color: primary ? "var(--surface-0)" : danger ? "var(--error)" : "var(--ink-primary)",
        border: `1px solid ${primary ? "var(--electric)" : danger ? "var(--error)" : "rgba(255,255,255,0.12)"}`,
      }}
    >
      {children}
    </button>
  );
}

/** Cabecera de cada pantalla: en qué paso estás, qué programa corre y qué hace. */
export function StepIntro({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex max-w-[860px] flex-col gap-2">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 className="m-0 text-2xl font-bold" style={{ color: "var(--ink-primary)" }}>{title}</h2>
      {children && <p className="m-0 text-[15px] leading-relaxed" style={{ color: "var(--ink-muted)" }}>{children}</p>}
    </div>
  );
}

const DOT: Record<StepState, CSSProperties> = {
  done: { background: "rgba(34,197,94,0.14)", color: "var(--success)", border: "1px solid var(--success)" },
  warn: { background: "rgba(245,158,11,0.14)", color: "var(--warning)", border: "1px solid var(--warning)" },
  failed: { background: "rgba(239,68,68,0.14)", color: "var(--error)", border: "1px solid var(--error)" },
  live: { background: "rgba(58,160,255,0.16)", color: "var(--electric-bright)", border: "1px solid var(--electric)" },
  edit: { background: "rgba(58,160,255,0.16)", color: "var(--electric-bright)", border: "1px solid var(--electric)" },
  stale: { background: "transparent", color: "var(--ink-dim)", border: "1px dashed var(--warning)" },
  todo: { background: "transparent", color: "var(--ink-dim)", border: "1px solid rgba(255,255,255,0.18)" },
};

export interface StepView { key: GuideStep; state: StepState }

const PROG: Record<GuideStep, string> = {
  map: "", meanline: "MEANGEN", blades: "STAGEN", run: "MULTALL", results: "", data: "",
};
const HANDOFF: Partial<Record<GuideStep, string>> = { meanline: "stagen.dat", blades: "grid_out", run: "flow_out" };

/** Barra de pasos: programa, estado con texto y lo que pasa de un paso al siguiente. */
export function GuideStepper({ steps, active, onSelect }: { steps: StepView[]; active: GuideStep; onSelect: (s: GuideStep) => void }) {
  const t = useT();
  const title = (k: GuideStep) => (k === "map" ? t("cad.turboGuide.map") : t(`cad.turbo.${k}`));
  const prog = (k: GuideStep) =>
    PROG[k] || t(k === "map" ? "cad.turboGuide.progMap" : k === "results" ? "cad.turboGuide.progResults" : "cad.turboGuide.progData");
  return (
    <nav aria-label={t("cad.turbo.title")} className="flex flex-wrap items-center gap-1.5 px-4 py-2" style={{ borderBottom: BORDER, background: "var(--surface-0)" }}>
      {steps.map(({ key, state }, i) => {
        const on = key === active;
        const mark = state === "done" ? "✓" : state === "warn" || state === "failed" ? "!" : key === "map" ? "≡" : String(i);
        return (
          <div key={key} className="flex items-center gap-1.5">
            <button
              type="button" data-step={key} aria-current={on ? "step" : undefined} onClick={() => onSelect(key)}
              className="flex min-h-[44px] items-center gap-2.5 rounded-lg py-1.5 pl-1.5 pr-3 text-left focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
              style={{ background: on ? "rgba(58,160,255,0.10)" : "transparent", border: `1px solid ${on ? "var(--electric)" : "transparent"}` }}
            >
              <span aria-hidden="true" className="inline-flex h-7 w-7 flex-none items-center justify-center rounded-full text-[13px]" style={{ ...mono, ...DOT[state] }}>{mark}</span>
              <span className="flex flex-col leading-tight">
                <span className="text-[13px] font-semibold" style={{ color: "var(--ink-primary)" }}>{title(key)}</span>
                <span className="text-[11px]" style={{ ...mono, color: "var(--ink-dim)" }}>
                  {prog(key)} · {on && state === "todo" ? t("cad.turboGuide.state.here") : t(`cad.turboGuide.state.${state}`)}
                </span>
              </span>
            </button>
            {HANDOFF[key] && (
              <span className="hidden items-center gap-1 text-[11px] xl:inline-flex" style={{ ...mono, color: "var(--ink-dim)" }} title={t("cad.turboGuide.handoff")}>
                <span aria-hidden="true">→</span>{HANDOFF[key]}<span aria-hidden="true">→</span>
              </span>
            )}
          </div>
        );
      })}
    </nav>
  );
}

const STAGE_STEP: GuideStep[] = ["meanline", "blades", "run", "results", "data"];
const STAGE_PROG = ["MEANGEN", "STAGEN", "MULTALL", "Quasar", "Export"];

/** Mapa: la cadena de cálculo, con el detalle de cada paso al pulsarlo. */
export function GuideOverview({ onGo }: { onGo: (s: GuideStep) => void }) {
  const t = useT();
  const [picked, setPicked] = useState(0);
  const k = (i: number, f: string) => t(`cad.turboGuide.stage.s${i + 1}.${f}`);
  const box = (label: string, text: string, warn = false) => (
    <div className="flex flex-col gap-1.5 rounded-lg p-3.5" style={{ background: warn ? "rgba(245,158,11,0.07)" : "var(--surface-0)", border: `1px solid ${warn ? "rgba(245,158,11,0.35)" : "rgba(255,255,255,0.06)"}` }}>
      <Eyebrow color={warn ? "var(--warning)" : undefined}>{label}</Eyebrow>
      <span className="text-sm leading-relaxed" style={{ color: "var(--ink-primary)" }}>{text}</span>
    </div>
  );
  return (
    <div className="flex flex-col gap-6">
      <div className="flex max-w-[880px] flex-col gap-2.5">
        <Eyebrow>{t("cad.turboGuide.overview.eyebrow")}</Eyebrow>
        <h2 className="m-0 text-[28px] font-bold leading-tight" style={{ color: "var(--ink-primary)" }}>{t("cad.turboGuide.overview.title")}</h2>
        <p className="m-0 text-[15px] leading-relaxed" style={{ color: "var(--ink-muted)" }}>{t("cad.turboGuide.overview.intro")}</p>
      </div>
      <div className="flex flex-wrap gap-3" data-testid="turbo-pipeline">
        {STAGE_STEP.map((s, i) => {
          const on = i === picked;
          return (
            <button
              key={s} type="button" aria-pressed={on} onClick={() => setPicked(i)}
              className="flex min-h-[190px] min-w-[170px] flex-1 basis-[180px] flex-col gap-2.5 rounded-xl p-4 text-left focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
              style={{ background: on ? "rgba(58,160,255,0.10)" : "var(--surface-1)", border: `1px solid ${on ? "var(--electric)" : "rgba(255,255,255,0.08)"}` }}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-xs" style={{ ...mono, color: "var(--ink-dim)" }}>{i + 1}</span>
                <span className="rounded-full px-2 py-0.5 text-xs" style={{ ...mono, border: `1px solid ${on ? "var(--electric)" : "rgba(255,255,255,0.14)"}`, color: on ? "var(--electric-bright)" : "var(--ink-muted)" }}>{STAGE_PROG[i]}</span>
              </span>
              <span className="text-[17px] font-semibold" style={{ color: "var(--ink-primary)" }}>{k(i, "title")}</span>
              <span className="flex-1 text-[13px] leading-normal" style={{ color: "var(--ink-muted)" }}>{k(i, "short")}</span>
              <span className="pt-2 text-[11px]" style={{ ...mono, color: "var(--ink-dim)", borderTop: BORDER }}>
                {t("cad.turboGuide.overview.hands")} · <span style={{ color: "var(--ink-primary)" }}>{k(i, "out")}</span>
              </span>
            </button>
          );
        })}
      </div>
      <Card className="gap-4 p-5" style={{}}>
        <div aria-live="polite" className="flex flex-wrap items-baseline justify-between gap-3">
          <h3 className="m-0 text-xl font-semibold" style={{ color: "var(--ink-primary)" }}>
            {picked + 1} · {k(picked, "title")} <span className="text-sm font-medium" style={{ ...mono, color: "var(--electric-bright)" }}>{STAGE_PROG[picked]}</span>
          </h3>
          <GuideButton onClick={() => onGo(STAGE_STEP[picked])}>{t("cad.turboGuide.overview.goTo")}<ArrowRight size={14} aria-hidden="true" /></GuideButton>
        </div>
        <p className="m-0 max-w-[820px] text-[15px] leading-relaxed" style={{ color: "var(--ink-primary)" }}>{k(picked, "what")}</p>
        <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))" }}>
          {box(t("cad.turboGuide.overview.gives"), k(picked, "gives"))}
          {box(t("cad.turboGuide.overview.gets"), k(picked, "gets"))}
          {box(t("cad.turboGuide.overview.time"), k(picked, "time"))}
          {box(t("cad.turboGuide.overview.risk"), k(picked, "risk"), true)}
        </div>
      </Card>
    </div>
  );
}

export function GuideGlossary() {
  const t = useT();
  const items = ["Deck", "Row", "Passage", "Eavg", "Mach", "Cuts"];
  return (
    <Card>
      <Eyebrow>{t("cad.turboGuide.overview.glossary")}</Eyebrow>
      <dl className="m-0 flex flex-col gap-3 text-[13px] leading-normal">
        {items.map((i) => (
          <div key={i}>
            <dt className="font-semibold" style={{ color: "var(--ink-primary)" }}>{t(`cad.turboGuide.overview.g${i}`)}</dt>
            <dd className="m-0 mt-0.5" style={{ color: "var(--ink-muted)" }}>{t(`cad.turboGuide.overview.g${i}Text`)}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** Una línea de comprobación con marca y texto (nunca sólo color). */
export function CheckLine({ ok, warn, title, detail }: { ok: boolean; warn?: boolean; title: string; detail?: ReactNode }) {
  const color = ok ? "var(--success)" : warn ? "var(--warning)" : "var(--ink-dim)";
  return (
    <li className="flex items-start gap-2.5 text-sm">
      <span aria-hidden="true" className="w-4" style={{ ...mono, color }}>{ok ? "✓" : warn ? "!" : "○"}</span>
      <span style={{ color: "var(--ink-primary)" }}>
        {title}
        {detail && <><br /><span className="text-xs" style={{ color: "var(--ink-dim)" }}>{detail}</span></>}
      </span>
    </li>
  );
}

/** Límites compilados de MULTALL (`param_limits` del manifiesto de binarios). */
export const MESH_LIMITS = { IM: 48, JM: 700, KM: 48 } as const;

export function MeshBudget({ grid }: { grid?: { IM?: number; JM?: number; KM?: number } | null }) {
  const t = useT();
  const dims = [
    { k: "IM" as const, label: t("cad.turboGuide.blades.meshI"), hint: t("cad.turboGuide.blades.meshIHint") },
    { k: "JM" as const, label: t("cad.turboGuide.blades.meshJ"), hint: t("cad.turboGuide.blades.meshJHint") },
    { k: "KM" as const, label: t("cad.turboGuide.blades.meshK"), hint: t("cad.turboGuide.blades.meshKHint") },
  ];
  return (
    <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))" }}>
      {dims.map(({ k, label, hint }) => {
        const n = grid?.[k];
        const max = MESH_LIMITS[k];
        const pct = n ? Math.min(100, (100 * n) / max) : 0;
        const over = n !== undefined && n > max;
        return (
          <div key={k} className="flex flex-col gap-2 rounded-lg p-3.5" style={{ background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.06)" }}>
            <span className="flex justify-between text-[13px]">
              <strong style={{ color: "var(--ink-primary)" }}>{label}</strong>
              <span style={{ ...mono, color: over ? "var(--error)" : "var(--ink-muted)" }}>{n ?? "—"} / {max}</span>
            </span>
            <span role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={n ?? 0} className="block h-2 rounded" style={{ background: "rgba(255,255,255,0.08)" }}>
              <span className="block h-2 rounded" style={{ width: `${pct}%`, background: over ? "var(--error)" : "var(--electric)" }} />
            </span>
            <span className="text-xs" style={{ color: "var(--ink-dim)" }}>{hint}</span>
          </div>
        );
      })}
    </div>
  );
}

/** La línea del deck donde vive un campo: MEANGEN lee texto, no el formulario. */
export function deckLineOf(text: string, slot: DeckSlot | null): number | null {
  if (!slot) return null;
  const needle = slot.label.split(",")[0].trim().toUpperCase();
  if (!needle) return null;
  const idx = text.split("\n").findIndex((l) => l.toUpperCase().includes(needle));
  return idx < 0 ? null : idx + 1;
}

export function DeckFieldHelp({ slot, text }: { slot: DeckSlot | null; text: string }) {
  const t = useT();
  if (!slot) {
    return (
      <Card>
        <Eyebrow>{t("cad.turboGuide.meanline.fieldTitle")}</Eyebrow>
        <p className="m-0 text-sm leading-relaxed" style={{ color: "var(--ink-muted)" }}>{t("cad.turboGuide.meanline.fieldEmpty")}</p>
      </Card>
    );
  }
  const line = deckLineOf(text, slot);
  const lines = text.split("\n");
  const from = line ? Math.max(1, line - 2) : 0;
  const to = line ? Math.min(lines.length, line + 2) : -1;
  const units = (slot.fields?.length ? slot.fields.map((f) => f.unit) : [slot.unit]).filter((u) => u && u !== "-");
  return (
    <Card style={{ borderColor: "rgba(58,160,255,0.45)" }}>
      <Eyebrow>{t("cad.turboGuide.meanline.fieldTitle")}</Eyebrow>
      <div className="flex flex-col gap-1">
        <span className="text-[17px] font-semibold" style={{ color: "var(--ink-primary)" }}>{slot.title ?? slot.label}</span>
        <span className="text-xs" style={{ ...mono, color: "var(--ink-dim)" }}>{slot.label}{units.length ? ` · ${[...new Set(units)].join(" / ")}` : ""}</span>
      </div>
      {slot.help && <p className="m-0 text-sm leading-relaxed" style={{ color: "var(--ink-primary)" }}>{slot.help}</p>}
      {line ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-xs" style={{ color: "var(--ink-dim)" }}>{t("cad.turboGuide.meanline.deckLine", { n: line })}</span>
          <div className="overflow-x-auto rounded-lg py-2 text-[11px] leading-[1.7]" style={{ ...mono, background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.06)" }}>
            {lines.slice(from - 1, to).map((l, i) => {
              const n = from + i;
              return (
                <div key={n} className="whitespace-pre pr-2.5" style={n === line
                  ? { background: "rgba(58,160,255,0.16)", color: "var(--ink-primary)", boxShadow: "inset 3px 0 0 var(--electric)" }
                  : { color: "var(--ink-dim)" }}>
                  <span className="mr-2.5 inline-block w-7 text-right" style={{ color: "var(--ink-dim)", opacity: 0.7 }}>{n}</span>{l}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <span className="text-xs" style={{ color: "var(--ink-dim)" }}>{t("cad.turboGuide.meanline.deckLineMissing")}</span>
      )}
    </Card>
  );
}

/** Pestañas segmentadas con `role="tab"`. */
export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-lg p-1" style={{ background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.06)" }}>
      {options.map((o) => (
        <button
          key={o.value} type="button" role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)}
          className="min-h-[36px] rounded-md px-3.5 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
          style={{ background: value === o.value ? "rgba(58,160,255,0.18)" : "transparent", color: value === o.value ? "var(--ink-primary)" : "var(--ink-muted)" }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
