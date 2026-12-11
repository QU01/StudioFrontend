// Simulador independiente (ADR 0017): estilos y utilidades compartidas por la sala de mando.
// Todo dato sale de la ficha y de la transcripción; con transcripciones antiguas se usan los
// valores por defecto (cuatro indicadores, escala de Rivera, `anonymized: true`).
import { useCallback, useMemo } from "react";
import { useT } from "@/lib/i18n";
import type { Scenario, SimulationTranscript, TensionStep, TrackDef, Wargame } from "@/lib/primeRadiant";
import { ESCALATION_COLOR, pretty } from "../SimulationGraph";

export type Transcript = SimulationTranscript;
export type RunRecord = Transcript["runs"][number];
export type TurnRecord = RunRecord["turns"][number];

export { ESCALATION_COLOR, pretty };

// ── Estilos ──────────────────────────────────────────────────────────────────
export const panel = "min-w-0 rounded-[14px] border border-[var(--border)] bg-[var(--surface-2)] p-4";
export const consolePanel = "min-w-0 rounded-[14px] border border-[#1F3340] bg-[#070B10] p-4";
export const kicker = "font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-muted)]";
export const field =
  "mt-1.5 block min-h-11 w-full min-w-0 rounded-lg border border-[var(--surface-3)] bg-[var(--surface-1)] px-3 text-sm text-[var(--ink-primary)] [color-scheme:dark]";
export const area = field + " py-2.5";
export const labelCls = "block text-xs text-[var(--ink-muted)]";
export const primary =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] bg-[var(--accent)] px-4 text-sm font-semibold text-[#06222C] hover:brightness-110 disabled:cursor-not-allowed disabled:bg-[var(--surface-3)] disabled:text-[var(--ink-dim)]";
export const ghost =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] border border-[var(--surface-3)] px-4 text-sm text-[var(--ink-primary)] hover:bg-[var(--surface-3)] disabled:cursor-not-allowed disabled:opacity-40";
export const iconBtn =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border border-[var(--surface-3)] bg-[var(--surface-1)] text-[var(--ink-primary)] hover:bg-[var(--surface-3)] disabled:cursor-not-allowed disabled:opacity-40";
export const chip = "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11.5px]";
export const okChip = "border-[#1F3B2C] bg-[#0F1F17] text-[#86EFAC]";
export const warnChip = "border-[#3A2E14] bg-[#1E1A12] text-[#E5D9B6]";
export const badChip = "border-[#4A1F1F] bg-[#2A1515] text-[#FCA5A5]";
export const mutedChip = "border-[var(--surface-3)] text-[var(--ink-muted)]";

// Colores de actor y de desenlace (sin magenta, todos ≥ 4,5:1 sobre las superficies oscuras).
export const ACTOR_COLORS = ["#5CC8E8", "#F59E0B", "#C4B5FD", "#86EFAC", "#FCA5A5", "#93C5FD"];
export const OUTCOME_COLORS = ["#86EFAC", "#FBBF24", "#FCA5A5", "#93C5FD", "#C4B5FD", "#5EEAD4", "#FDBA74", "#E2E8F0"];
export const JOB_ACTIVE = ["queued", "running", "started"];
export const FEW_RUNS = 10;
export const DEFAULT_TRACK_IDS = ["military", "economic", "support", "credibility"];
export const QUADS = ["verbal_cooperation", "material_cooperation", "verbal_conflict", "material_conflict"] as const;

// ── i18n ─────────────────────────────────────────────────────────────────────
export type Tr = (k: string, v?: Record<string, string | number>) => string;
export function useWg(): Tr {
  const t = useT();
  return useCallback((k: string, v?: Record<string, string | number>) => t("primeRadiant.wargames." + k, v), [t]);
}

export interface ScenarioLabels {
  tracks: TrackDef[];
  scale: TensionStep[];
  trackLabel: (id: string) => string;
  trackShort: (id: string) => string;
  tensionLabel: (level: number) => string;
  /** True when the scale or tracks come from the defaults (older transcripts). */
  defaults: boolean;
}

/** Track definitions and tension scale of a scenario, with the protocol 3 defaults. */
export function useScenarioLabels(scenario: Scenario | null | undefined): ScenarioLabels {
  const t = useT();
  return useMemo(() => {
    const own = scenario?.track_defs?.length ? scenario.track_defs : null;
    const tracks: TrackDef[] =
      own ?? DEFAULT_TRACK_IDS.map((id) => ({ id, label: t("primeRadiant.simulation." + id) }));
    const ownScale = scenario?.tension_scale?.length === 6 ? scenario.tension_scale : null;
    const scale: TensionStep[] =
      ownScale ?? [0, 1, 2, 3, 4, 5].map((level) => ({ level, label: t("primeRadiant.wargames.defaultScale." + level) }));
    const byId = new Map(tracks.map((d) => [d.id, d.label]));
    const trackLabel = (id: string) => byId.get(id) ?? pretty(id);
    return {
      tracks,
      scale,
      trackLabel,
      trackShort: (id: string) =>
        own ? trackLabel(id).slice(0, 4).toUpperCase() : t("primeRadiant.simulation." + id + "Short"),
      tensionLabel: (level: number) => level + " · " + (scale.find((s) => s.level === level)?.label ?? "—"),
      defaults: !own || !ownScale,
    };
  }, [scenario, t]);
}

// ── Datos de turno ───────────────────────────────────────────────────────────

/** Tension of one actor in a turn: computed by code (protocol 3) or the arbiter's older score. */
export function actorTension(turn: TurnRecord | undefined, alias: string): number | null {
  if (!turn) return null;
  if (turn.tension && alias in turn.tension) return turn.tension[alias];
  const ruling = turn.adjudication?.rulings?.find((r) => r.actor === alias);
  return ruling?.escalation ?? null;
}

/** Highest tension of the turn (`adjudication.escalation` is already the maximum). */
export function turnLevel(turn: TurnRecord | undefined): number | null {
  if (!turn) return null;
  const values = Object.values(turn.tension ?? {});
  if (values.length) return Math.max(...values);
  const e = turn.adjudication?.escalation;
  return typeof e === "number" ? e : null;
}

export const levelColor = (level: number | null | undefined) =>
  level === null || level === undefined ? "var(--ink-dim)" : ESCALATION_COLOR[level] ?? ESCALATION_COLOR[1];

/** Actor aliases of the transcript: scenario order first, then any alias seen in the turns. */
export function actorsOf(scenario: Scenario | null | undefined, run?: RunRecord) {
  const fromScenario = scenario?.actors.map((a) => a.alias) ?? [];
  const fromRun = run?.turns.flatMap((t) => Object.keys(t.actions)) ?? [];
  return [...new Set([...fromScenario, ...fromRun])];
}

export function actorColorMap(aliases: string[]) {
  const map: Record<string, string> = {};
  aliases.forEach((a, i) => (map[a] = ACTOR_COLORS[i % ACTOR_COLORS.length]));
  return map;
}

/** Outcome ids in a stable order and their labels (ficha → scenario → result keys). */
export function outcomeCatalog(wargame: Wargame | null, scenario: Scenario | null | undefined, extra: string[] = []) {
  const labels: Record<string, string> = {};
  for (const o of wargame?.outcomes ?? []) labels[o.id] = o.label;
  for (const [id, label] of Object.entries(scenario?.outcome_labels ?? {})) labels[id] ??= label;
  const ids = [
    ...new Set([
      ...(wargame?.outcome_ids ?? wargame?.outcomes?.map((o) => o.id) ?? []),
      ...Object.keys(scenario?.outcome_labels ?? {}),
      ...extra,
    ]),
  ];
  const color: Record<string, string> = {};
  ids.forEach((id, i) => (color[id] = OUTCOME_COLORS[i % OUTCOME_COLORS.length]));
  return {
    ids,
    label: (id: string | null | undefined) => (!id ? "—" : labels[id] ?? pretty(id)),
    color: (id: string | null | undefined) => (id && color[id]) || "var(--ink-muted)",
  };
}

export const pct = (p?: number | null, digits = 0) =>
  p === undefined || p === null || Number.isNaN(p) ? "—" : (p * 100).toFixed(digits) + "%";

export const signed = (d: number) => (d > 0 ? "+" : d < 0 ? "−" : "") + Math.abs(Math.round(d * 10) / 10);

export function slug(text: string) {
  const s = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return /^[a-z]/.test(s) ? s : "t_" + s;
}
