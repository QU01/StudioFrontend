"use client";

// Vistas de una exploración (MD-4): problema, plan y resultado. Reciben los datos ya leídos y no llaman al
// servidor; el sondeo y las acciones están en `ExplorationPanel`. Un punto sin dato y uno que incumple no se
// confunden nunca: etiqueta, icono y tono distintos, y cada uno con su porqué. El texto del servidor va como
// nodos de React.

import { useState, type CSSProperties, type ReactNode } from "react";
import { Circle, CircleCheck, CircleX } from "lucide-react";
import { useLocale, useT, type Translate } from "@/lib/i18n";
import {
  atLimit,
  countKinds,
  formatSig,
  improvement,
  isActiveExploration,
  outcomeOf,
  pointKind,
  readProblem,
  sameX,
  targetText,
  unitSuffix,
  violations,
  type DeclaredProblem,
  type PointKind,
} from "@/lib/systemsExploration";
import { quantityText } from "@/lib/systemsModel";
import type {
  ExplorationDetail,
  ExplorationEvaluation,
  ExplorationPlan,
  ExplorationProblem,
  ExplorationVariable,
  Finding,
  SystemSpecJson,
} from "@/lib/systemsTypes";
import { Notice } from "@/components/phy/ui";
import { ExplorationChart } from "./ExplorationChart";
import { Section, TextList } from "./MultipointCampaignPanel";
import { FOCUS_RING, StatusChip, SysButton, TONES, type Tone } from "./ui";

const MONO = "var(--quasar-font-mono)";
export const noteStyle: CSSProperties = { margin: 0, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" };
const bodyStyle: CSSProperties = { margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)" };
const headStyle: CSSProperties = { fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)", textAlign: "left", padding: "4px 8px", whiteSpace: "nowrap" };
const cellStyle: CSSProperties = { padding: "6px 8px", verticalAlign: "top", fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)" };
const numStyle: CSSProperties = { ...cellStyle, fontFamily: MONO, whiteSpace: "nowrap" };
const rowStyle: CSSProperties = { borderTop: "1px solid var(--surface-3)" };

/** Filas que se pintan de entrada: una exploración puede tener miles de puntos. */
const ROWS_SHOWN = 50;

const KIND_VISUAL: Record<PointKind, { icon: typeof Circle; tone: Tone }> = {
  cumple: { icon: CircleCheck, tone: "success" },
  incumple: { icon: CircleX, tone: "error" },
  sin_dato: { icon: Circle, tone: "neutral" },
};

const KNOWN_CAUSES = new Set([
  "no_lanzable", "sin_iteraciones", "cancelada", "interrumpida", "error", "sin_candidato", "fuera_de_envelope",
  "tope_corridas", "sin_acoplar", "objetivo_no_evaluable", "requisito_no_evaluable",
]);
const LEAF_MODES = new Set(["punto", "motor", "phy", "externo"]);

/** El mensaje del servidor: aquí dice qué arco, hoja o variable falla, y la regla sola no. */
export function findingLine(f: Finding): string {
  return f.mensaje || f.regla || "—";
}

const variableLabel = (v: ExplorationVariable) => (unitSuffix(v.unidad) ? `${v.nombre} (${v.unidad})` : v.nombre);

function percent(v: number, locale: "es" | "en"): string {
  const p = Math.abs(v) * 100;
  if (p > 0 && p < 0.01) return `<${formatSig(0.01, locale)} %`;
  return `${formatSig(p, locale, 3)} %`;
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>{head.map((h, i) => <th key={i} scope="col" style={headStyle}>{h}</th>)}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

// ── Problema ─────────────────────────────────────────────────────────────────

const EXAMPLE = JSON.stringify(
  {
    schema: "mdo-problem/1.0",
    objetivos: [{ qoi: "tsfc", direccion: "min" }],
    variables: [
      { nombre: "t4", unidad: "K", min: 1100, max: 1300, inicial: 1200, destinos: [{ parametro: "t4_diseno" }, { hoja: "combustor", entrada: "t4" }] },
    ],
  },
  null,
  2,
);

export function ProblemTable({ problem, reference }: { problem: ExplorationProblem; reference?: Record<string, number> }) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <>
      <Section label={t("exploration.problem.objectives")}>
        <span style={bodyStyle}>
          {problem.objetivos.map((o) => `${t(`exploration.problem.${o.direccion}`)} ${o.qoi}`).join(" · ")}
        </span>
        {problem.multipunto ? (
          <span style={noteStyle}>
            {`${t(problem.multipunto.agregado === "ponderado" ? "exploration.problem.weighted" : "exploration.problem.worst")}: ${Object.entries(problem.multipunto.pesos)
              .map(([mode, w]) => (problem.multipunto?.agregado === "ponderado" ? `${mode} ${formatSig(w, locale)}` : mode))
              .join(", ")}`}
          </span>
        ) : null}
      </Section>
      <Section label={t("exploration.problem.variables")}>
        <Table head={["name", "bounds", "initial", "targets"].map((k) => t(`exploration.problem.${k}`))}>
          {problem.variables.map((v) => {
            const start = v.inicial ?? reference?.[v.nombre];
            return (
              <tr key={v.nombre} style={rowStyle} data-exploration-variable={v.nombre}>
                <td style={numStyle}>{v.nombre}</td>
                <td style={numStyle}>{`${formatSig(v.min, locale)} – ${formatSig(v.max, locale)}${unitSuffix(v.unidad)}`}</td>
                <td style={numStyle}>{start === null || start === undefined ? t("exploration.problem.initialAuto") : formatSig(start, locale)}</td>
                <td style={{ ...cellStyle, fontFamily: MONO, fontSize: 12 }}>{v.destinos.map((d) => targetText(t, d)).join(", ")}</td>
              </tr>
            );
          })}
        </Table>
      </Section>
    </>
  );
}

export function DeclaredProblemView({ declared, spec }: { declared: DeclaredProblem; spec: SystemSpecJson }) {
  const t = useT();
  const { locale } = useLocale();
  if (declared.kind !== "ok") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }} data-exploration-problem={declared.kind}>
        <p style={bodyStyle}>{t(`exploration.problem.${declared.kind}`)}</p>
        {declared.kind === "absent" ? <p style={noteStyle}>{t("exploration.problem.how")}</p> : null}
        <details>
          <summary className={FOCUS_RING} style={{ ...noteStyle, cursor: "pointer" }}>{t("exploration.problem.example")}</summary>
          <pre style={{ margin: "8px 0 0", padding: 12, borderRadius: 8, background: "var(--surface-2)", color: "var(--ink-primary)", fontFamily: MONO, fontSize: 12, lineHeight: 1.5, overflowX: "auto" }}>{EXAMPLE}</pre>
        </details>
      </div>
    );
  }
  const constraints = (spec.requirements ?? []).filter((r) => r.quantity);
  return (
    <details data-exploration-problem="ok" open>
      <summary className={FOCUS_RING} style={{ ...bodyStyle, fontWeight: 600, cursor: "pointer" }}>{t("exploration.problem.title")}</summary>
      <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 12 }}>
        <ProblemTable problem={declared.problem} />
        <Section label={t("exploration.problem.constraints")}>
          {constraints.length ? (
            <div style={{ ...bodyStyle }}>
              <TextList items={constraints.map((r) => `${r.id}: ${quantityText(r.quantity, locale)}${r.texto ? ` · ${r.texto}` : ""}`)} />
            </div>
          ) : (
            <span style={noteStyle}>{t("exploration.problem.noConstraints")}</span>
          )}
        </Section>
      </div>
    </details>
  );
}

// ── Plan ─────────────────────────────────────────────────────────────────────

export function planLaunchable(plan: ExplorationPlan): boolean {
  return plan.lanzable === true && typeof plan.plan_hash === "string" && plan.plan_hash !== "";
}

export function ExplorationPlanView({
  plan,
  accepted,
  busy,
  onAccept,
  onLaunch,
}: {
  plan: ExplorationPlan;
  /** Deriva aceptada, por hoja. */
  accepted: Record<string, boolean>;
  busy: boolean;
  onAccept: (nodeId: string, value: boolean) => void;
  onLaunch: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const launchable = planLaunchable(plan);
  const avisos = plan.avisos ?? [];
  const warnings = avisos.length ? <Notice tone="warn"><TextList items={avisos.map(findingLine)} /></Notice> : null;
  if (!launchable) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }} data-exploration-plan="blocked">
        <Notice tone="err">
          {t("exploration.plan.notLaunchable")}
          {plan.errores?.length ? <TextList items={plan.errores.map(findingLine)} /> : null}
        </Notice>
        {warnings}
      </div>
    );
  }
  const problem = readProblem(plan.problema);
  const drift = plan.deriva ?? [];
  const modes = plan.modos ?? [];
  const leaves = Object.entries(plan.hojas ?? {});
  const allAccepted = drift.every((d) => accepted[d.node_id]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }} data-exploration-plan="ready">
      <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
        <h3 style={{ ...bodyStyle, fontWeight: 600 }}>{t("exploration.plan.title")}</h3>
        <span style={{ ...noteStyle, fontFamily: MONO }}>{t("exploration.plan.hash", { hash: (plan.plan_hash ?? "").slice(0, 12) })}</span>
      </div>
      {plan.presupuesto ? (
        <div style={{ padding: "12px 14px", borderRadius: 12, background: "var(--surface-3)", display: "flex", flexDirection: "column", gap: 4 }} data-exploration-budget="">
          <span style={{ ...noteStyle, fontWeight: 600 }}>{t("exploration.plan.budget")}</span>
          <span style={{ ...bodyStyle, fontSize: 16, fontWeight: 600 }}>
            {`${t("exploration.plan.maxCampaigns", { n: formatSig(plan.presupuesto.max_campanas, locale) })} · ${t("exploration.plan.maxHours", { n: formatSig(plan.presupuesto.max_horas, locale) })}`}
          </span>
          {plan.coste ? <span style={noteStyle}>{t("exploration.plan.runsPerCampaign", { n: plan.coste.corridas_por_campana_max })}</span> : null}
          {modes.length > 1 ? <span style={noteStyle}>{t("exploration.plan.perPoint", { n: modes.length })}</span> : null}
          <span style={noteStyle}>{t("exploration.plan.overrun")}</span>
        </div>
      ) : null}
      {warnings}
      <Section label={t("exploration.plan.formulation")}>
        <span style={bodyStyle}>{plan.formulacion ? t(`exploration.plan.formulations.${plan.formulacion}`) : "—"}</span>
      </Section>
      <Section label={t("exploration.plan.level")}>
        <span style={bodyStyle}>{plan.escalon ? t(`exploration.plan.levels.${plan.escalon}`) : "—"}</span>
      </Section>
      {modes.length ? <Section label={t("exploration.plan.modes")}><span style={{ ...bodyStyle, fontFamily: MONO }}>{modes.join(", ")}</span></Section> : null}
      {problem ? <ProblemTable problem={problem} reference={plan.referencia} /> : null}
      <Section label={t("exploration.problem.constraints")}>
        <span style={{ ...bodyStyle, fontFamily: plan.restricciones?.length ? MONO : undefined }}>
          {plan.restricciones?.length ? plan.restricciones.join(", ") : t("exploration.problem.noConstraints")}
        </span>
      </Section>
      {leaves.length ? (
        <Section label={t("exploration.plan.leaves")}>
          <Table head={[t("exploration.plan.leaf"), t("exploration.plan.mode")]}>
            {leaves.map(([id, h]) => (
              <tr key={id} style={rowStyle}>
                <td style={numStyle}>{id}</td>
                <td style={cellStyle}>
                  {LEAF_MODES.has(h.modo) ? t(`exploration.plan.leafModes.${h.modo}`) : h.modo || "—"}
                  {h.libres?.length ? <span style={{ ...noteStyle, fontFamily: MONO }}>{` · ${h.libres.join(", ")}`}</span> : null}
                </td>
              </tr>
            ))}
          </Table>
        </Section>
      ) : null}
      {drift.length ? (
        <Section label={t("exploration.plan.drift")}>
          {drift.map((d) => (
            <div key={d.node_id} data-exploration-drift={d.node_id} style={{ display: "flex", flexDirection: "column", gap: 4, padding: "8px 12px", borderRadius: 12, border: `1px solid ${TONES.warning.emphasis?.border}` }}>
              <span style={{ ...noteStyle, fontFamily: MONO, color: "var(--warning)" }}>{(d.cambios ?? []).join(" · ") || "—"}</span>
              <label style={{ ...bodyStyle, display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input type="checkbox" className={FOCUS_RING} checked={Boolean(accepted[d.node_id])} disabled={busy} onChange={(e) => onAccept(d.node_id, e.target.checked)} />
                {t("exploration.plan.accept", { leaf: d.node_id })}
              </label>
            </div>
          ))}
        </Section>
      ) : null}
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <SysButton variant="primary" loading={busy} disabled={busy || !allAccepted} onClick={onLaunch}>{t("exploration.plan.launch")}</SysButton>
        {allAccepted ? null : <span style={noteStyle}>{t("exploration.plan.acceptHint")}</span>}
      </div>
    </div>
  );
}

// ── Resultado ────────────────────────────────────────────────────────────────

function OutcomeView({ detail, problem }: { detail: ExplorationDetail; problem: ExplorationProblem }) {
  const t = useT();
  const { locale } = useLocale();
  const { reference, best, sealed, unchanged } = outcomeOf(detail, problem.objetivos);
  const counts = countKinds(detail.evaluaciones);
  const total = detail.evaluaciones.length;
  if (total === 0 && !best) return null;
  const startFails = reference ? violations(reference.g) : [];
  const notes = (detail.bundle?.revision?.checks ?? []).filter((c) => c.status !== "pass" && c.message).map((c) => c.message as string);

  if (!best) {
    const key = isActiveExploration(detail.estado) ? "noneYet" : counts.cumple + counts.incumple > 0 ? "noneFeasible" : "noneData";
    return <div data-exploration-outcome={key}><Notice tone={key === "noneYet" ? "info" : "warn"}>{t(`exploration.result.${key}`)}</Notice></div>;
  }
  const change = (final: number, ref: number | undefined, direction: "min" | "max") => {
    const gain = improvement(ref, final, direction);
    if (gain === null) return { text: "—", color: "var(--ink-muted)" };
    if (gain === 0) return { text: t("exploration.result.same"), color: "var(--ink-muted)" };
    return { text: t(gain > 0 ? "exploration.result.better" : "exploration.result.worse", { p: percent(gain, locale) }), color: TONES[gain > 0 ? "success" : "warning"].text };
  };
  const limit = atLimit(best.g);
  const repeats = detail.bundle?.confirmacion;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }} data-exploration-outcome={sealed ? "recommended" : "soFar"}>
      <h3 style={{ ...bodyStyle, fontWeight: 600 }}>{t(sealed ? "exploration.result.recommended" : "exploration.result.soFar")}</h3>
      {unchanged && sealed ? <Notice tone="info">{t("exploration.result.unchanged")}</Notice> : null}
      {reference === null ? <Notice tone="warn">{t("exploration.result.startNoData")}</Notice> : null}
      {startFails.length ? <Notice tone="warn">{t("exploration.result.startFails", { ids: startFails.map(([id]) => id).join(", ") })}</Notice> : null}
      <Table head={["", t("exploration.result.start"), t(sealed ? "exploration.result.best" : "exploration.result.bestSoFar"), t("exploration.result.change")]}>
        {problem.objetivos.map((o) => {
          const c = change(best.objetivos[o.qoi], reference?.objetivos[o.qoi], o.direccion);
          return (
            <tr key={o.qoi} style={rowStyle}>
              <td style={{ ...cellStyle, fontWeight: 600 }}>{`${o.qoi} (${t(`exploration.problem.${o.direccion}`)})`}</td>
              <td style={numStyle}>{reference ? formatSig(reference.objetivos[o.qoi], locale) : t("exploration.result.noData")}</td>
              <td style={{ ...numStyle, fontWeight: 600 }}>{formatSig(best.objetivos[o.qoi], locale)}</td>
              <td style={{ ...cellStyle, color: c.color }}>{c.text}</td>
            </tr>
          );
        })}
        {problem.variables.map((v) => {
          const start = reference?.x[v.nombre] ?? detail.plan?.referencia?.[v.nombre];
          return (
            <tr key={v.nombre} style={rowStyle}>
              <td style={cellStyle}>{variableLabel(v)}</td>
              <td style={numStyle}>{formatSig(start, locale)}</td>
              <td style={numStyle}>{formatSig(best.x[v.nombre], locale)}</td>
              <td style={cellStyle} />
            </tr>
          );
        })}
      </Table>
      {problem.objetivos.length > 1 ? <p style={noteStyle}>{t("exploration.result.compromise")}</p> : null}
      {limit.length ? <p style={noteStyle}>{t("exploration.result.atLimit", { ids: limit.join(", ") })}</p> : null}
      {repeats ? (
        <Section label={t("exploration.confirm.title")}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }} data-exploration-confirmation={repeats.confirmada ? "yes" : "no"}>
            <Notice tone={repeats.confirmada ? "info" : "warn"}>{t(repeats.confirmada ? "exploration.confirm.yes" : repeats.motivo ? "exploration.confirm.budget" : "exploration.confirm.no", { won: repeats.pares.filter((p) => p.gana).length, total: repeats.semillas.length })}</Notice>
            {repeats.pares.length ? (
              <Table head={[t("exploration.confirm.seed"), t("exploration.result.start"), t("exploration.result.best"), t("exploration.confirm.wins")]}>
                {repeats.pares.map((p) => (
                  <tr key={p.semilla} style={rowStyle}>
                    <td style={numStyle}>{p.semilla}</td>
                    {[p.partida, p.mejor].map((r, i) => <td key={i} style={numStyle} title={r.detalle || undefined}>{r.estado === "dato" ? formatSig(r.objetivos[repeats.objetivo], locale) : t("exploration.result.noData")}</td>)}
                    <td style={{ ...cellStyle, color: TONES[p.gana ? "success" : "warning"].text }}>{t(p.gana ? "exploration.confirm.yesShort" : p.mejor.estado === "dato" && !p.mejor.factible ? "exploration.confirm.fails" : "exploration.confirm.noShort")}</td>
                  </tr>
                ))}
              </Table>
            ) : null}
            <p style={noteStyle}>{t("exploration.confirm.spread", { p: percent(repeats.dispersion_partida, locale) })}</p>
          </div>
        </Section>
      ) : null}
      {notes.length ? <Section label={t("exploration.result.review")}><div style={bodyStyle}><TextList items={notes} /></div></Section> : null}
    </div>
  );
}

function whyText(t: Translate, locale: "es" | "en", r: ExplorationEvaluation): string {
  if (pointKind(r) === "sin_dato") {
    const cause = r.causa ?? "";
    const label = KNOWN_CAUSES.has(cause) ? t(`exploration.cause.${cause}`) : cause || "—";
    return r.detalle ? `${label}: ${r.detalle}` : label;
  }
  return violations(r.g).map(([id, g]) => t("exploration.table.over", { id, p: percent(g, locale) })).join(", ");
}

function EvaluationsTable({ detail, problem }: { detail: ExplorationDetail; problem: ExplorationProblem }) {
  const t = useT();
  const { locale } = useLocale();
  const [all, setAll] = useState(false);
  const rows = detail.evaluaciones;
  if (rows.length === 0) return null;
  const counts = countKinds(rows);
  const shown = all ? rows : rows.slice(-ROWS_SHOWN);
  const onFront = problem.objetivos.length > 1 ? (detail.bundle?.frente ?? []) : [];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h3 style={{ ...bodyStyle, fontWeight: 600 }}>{t("exploration.table.title")}</h3>
      <p style={noteStyle} data-exploration-counts="">
        {t("exploration.table.counts", { total: rows.length, ok: counts.cumple, bad: counts.incumple, none: counts.sin_dato })}
      </p>
      <Table head={["n", t("exploration.table.status"), ...problem.objetivos.map((o) => o.qoi), t("exploration.table.detail"), ...problem.variables.map((v) => variableLabel(v)), t("exploration.table.time")]}>
        {shown.map((r) => {
          const kind = pointKind(r);
          return (
            <tr key={r.n} style={rowStyle} data-exploration-row={kind}>
              <td style={numStyle}>{r.n}</td>
              <td style={cellStyle}><StatusChip {...KIND_VISUAL[kind]} label={t(`exploration.kind.${kind}`)} /></td>
              {problem.objetivos.map((o) => <td key={o.qoi} style={numStyle}>{formatSig(r.objetivos[o.qoi], locale)}</td>)}
              <td style={{ ...cellStyle, fontSize: 12, minWidth: 180 }}>
                {onFront.some((p) => sameX(p.x, r.x)) ? t("exploration.table.front") : whyText(t, locale, r)}
              </td>
              {problem.variables.map((v) => <td key={v.nombre} style={numStyle}>{formatSig(r.x[v.nombre], locale)}</td>)}
              <td style={numStyle}>{`${formatSig(r.coste_s, locale, 3)} s`}</td>
            </tr>
          );
        })}
      </Table>
      {shown.length < rows.length ? (
        <SysButton variant="ghost" size="compact" style={{ alignSelf: "flex-start" }} onClick={() => setAll(true)}>
          {t("exploration.table.showAll", { n: rows.length })}
        </SysButton>
      ) : null}
    </div>
  );
}

/** Lo que se sabe de la exploración: mejor frente a partida, gráfico y evaluaciones. */
export function ExplorationResultView({ detail, problem }: { detail: ExplorationDetail; problem: ExplorationProblem }) {
  // Un punto cortado y repetido al reanudar llega en el sitio del primero con el número del segundo.
  const byN = { ...detail, evaluaciones: [...detail.evaluaciones].sort((a, b) => a.n - b.n) };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <OutcomeView detail={detail} problem={problem} />
      <ExplorationChart rows={byN.evaluaciones} objectives={problem.objetivos} sealedFront={detail.bundle?.frente ?? null} />
      <EvaluationsTable detail={byN} problem={problem} />
    </div>
  );
}
