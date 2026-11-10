"use client";

// Pestaña Presupuestos y TPM del espacio de trabajo (fase 17, UI-SPEC §S7, D-339, D-288, SYS-27).
//
// - Filas = `verdict.tpm` (KPP = requisitos con `kpp: true`; presupuestos = `budgets`) del veredicto
//   de la campaña evaluada: el TPM nunca sale de otra campaña (D-288).
// - Un nodo no raíz filtra a los que le aplican: KPP si `allocated_to` de su requisito toca el
//   nodo o un descendiente; presupuesto si alguna `asignaciones[].node_id` lo toca.
// - Último valor = `final.valor`; Límite = `op umbral` (KPP) o «≤ tope» (presupuesto); Margen =
//   `margen × 100` % del servidor, o `margen` en la unidad si el límite es 0 (margen absoluto,
//   WR-06); TPM = `tpmState`. El cliente no juzga, sólo pinta (T-17-21).
// - Fila por defecto: la primera con el peor estado (fuera_limite > margen_bajo > sin_dato >
//   en_margen). La serie de la fila elegida va en `TpmSeriesChart`.
// - Textos del servidor como nodos de texto de React (T-17-20).

import { useMemo, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Circle, CircleAlert, CircleCheck, CircleX, type LucideIcon } from "lucide-react";
import { useLocale, useT } from "@/lib/i18n";
import { descendants, formatNumber, tpmMarginIsAbsolute, tpmState, type TpmState } from "@/lib/systemsModel";
import type { SystemSpecJson, TpmElement, Verdict } from "@/lib/systemsTypes";
import { Skeleton } from "@/components/ui/skeleton";
import { TpmSeriesChart } from "./TpmSeriesChart";
import { FilterChip, FOCUS_RING, StatusChip, SysButton, SysCard, TONES, type Tone } from "./ui";

const MONO = "var(--quasar-font-mono)";
const SELECTED_BG = "rgba(58,160,255,0.08)";

const STATE_ORDER: readonly TpmState[] = ["fuera_limite", "margen_bajo", "sin_dato", "en_margen"];

const STATE_VISUAL: Record<TpmState, { tone: Tone; icon: LucideIcon; labelKey: string }> = {
  fuera_limite: { tone: "error", icon: CircleX, labelKey: "systems.budgets.overLimit" },
  margen_bajo: { tone: "warning", icon: CircleAlert, labelKey: "systems.budgets.lowMargin" },
  sin_dato: { tone: "neutral", icon: Circle, labelKey: "systems.budgets.noData" },
  en_margen: { tone: "success", icon: CircleCheck, labelKey: "systems.budgets.inMargin" },
};

const OP_SYMBOL: Record<string, string> = { "<=": "≤", ">=": "≥", "==": "=", "<": "<", ">": ">" };

const rowKey = (r: { t: TpmElement }) => `${r.t.tipo}:${r.t.id}`;

type Row = {
  t: TpmElement;
  state: TpmState;
  nodes: string[];
  detail: string | null;
  bandaPct: number | null;
};

export function BudgetsPanel({
  spec,
  verdict,
  verdictLoading,
  selectedNodeId,
  rootId,
  onBackToSystem,
}: {
  spec: SystemSpecJson;
  verdict: Verdict | null;
  verdictLoading: boolean;
  selectedNodeId: string | null;
  rootId: string | null;
  onBackToSystem: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [chosen, setChosen] = useState<string | null>(null);
  const none = t("systems.common.none");

  const nodeName = useMemo(() => {
    const m = new Map<string, string>();
    for (const n of spec.product_tree ?? []) m.set(n.id, n.nombre || n.id);
    return (id: string) => m.get(id) ?? id;
  }, [spec]);

  const hasCampaign = verdict?.campana != null;

  const allRows = useMemo<Row[]>(() => {
    if (!verdict) return [];
    const reqs = new Map((spec.requirements ?? []).map((r) => [r.id, r]));
    const budgets = new Map((spec.budgets ?? []).map((b) => [b.id, b]));
    const filas = verdict.vcrm?.filas ?? [];
    return (verdict.tpm ?? []).map((el) => {
      if (el.tipo === "kpp") {
        const req = reqs.get(el.id);
        const fila = filas.find((f) => f.id === el.id);
        return {
          t: el,
          state: tpmState(el, filas),
          nodes: req?.allocated_to ?? [],
          detail: req?.texto ?? null,
          bandaPct: fila?.margen_exigido_pct ?? null,
        };
      }
      const b = budgets.get(el.id);
      return {
        t: el,
        state: tpmState(el, filas),
        nodes: (b?.asignaciones ?? []).map((a) => a.node_id),
        detail: b?.parametro ?? null,
        bandaPct: null,
      };
    });
  }, [verdict, spec]);

  const isRoot = selectedNodeId === null || selectedNodeId === rootId;
  const rows = useMemo(() => {
    if (isRoot || selectedNodeId === null) return allRows;
    const scope = descendants(spec, selectedNodeId);
    scope.add(selectedNodeId);
    return allRows.filter((r) => r.nodes.some((n) => scope.has(n)));
  }, [allRows, isRoot, selectedNodeId, spec]);

  // Sin campaña todas las filas son «sin dato» (valores «—»).
  const effectiveState = (r: Row): TpmState => (hasCampaign ? r.state : "sin_dato");
  // Fila por defecto: la primera con el peor estado; si empatan, la primera.
  let defaultRow: Row | null = null;
  for (const r of rows) {
    if (!defaultRow || STATE_ORDER.indexOf(effectiveState(r)) < STATE_ORDER.indexOf(effectiveState(defaultRow))) {
      defaultRow = r;
    }
  }
  const selectedRow = rows.find((r) => rowKey(r) === chosen) ?? defaultRow;

  const lastK = useMemo(() => {
    let k: number | null = null;
    for (const el of verdict?.tpm ?? []) for (const p of el.serie ?? []) if (k === null || p.k > k) k = p.k;
    return k;
  }, [verdict]);

  const withUnit = (v: number | null | undefined, unidad: string | null) =>
    v === null || v === undefined || !Number.isFinite(v) ? none : `${formatNumber(v, locale)}${unidad ? ` ${unidad}` : ""}`;

  const limitText = (el: TpmElement): string => {
    if (el.tipo === "kpp") {
      if (el.umbral === null) return none;
      const op = el.op ? (OP_SYMBOL[el.op] ?? el.op) : "";
      return `${op ? `${op} ` : ""}${withUnit(el.umbral, el.unidad)}`;
    }
    return el.tope === null ? none : `≤ ${withUnit(el.tope, el.unidad)}`;
  };

  /** Margen del servidor: relativo (en %) salvo con límite 0, donde es absoluto en la unidad (WR-06). */
  const marginText = (el: TpmElement, margen: number | null): string => {
    if (margen === null || !Number.isFinite(margen)) return none;
    if (tpmMarginIsAbsolute(el)) return withUnit(margen, el.unidad);
    return `${formatNumber(margen * 100, locale, 1)} %`;
  };

  const onRowKeyDown = (e: KeyboardEvent<HTMLTableRowElement>, id: string) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setChosen(id);
    }
  };

  // ── Barra ──────────────────────────────────────────────────────────────────
  const bar = (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
      <span style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" }}>
        {t("systems.budgets.source")}
      </span>
      {verdictLoading ? (
        <Skeleton style={{ width: 120, height: 24, borderRadius: 9999 }} />
      ) : hasCampaign && verdict?.campana ? (
        <span
          className="inline-flex items-center whitespace-nowrap"
          style={{
            height: 24,
            padding: "0 8px",
            borderRadius: 9999,
            border: "1px solid var(--sys-control-border)",
            fontFamily: MONO,
            fontSize: 12,
            lineHeight: 1.4,
            color: "var(--ink-primary)",
          }}
        >
          {lastK !== null
            ? t("systems.budgets.campaignChip", { id: verdict.campana.campaign_id, k: lastK })
            : verdict.campana.campaign_id}
        </span>
      ) : (
        <StatusChip tone="neutral" icon={Circle} label={t("systems.budgets.noData")} />
      )}
      <span style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-dim)" }}>{t("systems.budgets.sourceNote")}</span>
      {!isRoot && selectedNodeId ? (
        <>
          <FilterChip label={t("systems.budgets.filtered", { node: nodeName(selectedNodeId), n: rows.length })} />
          <SysButton variant="ghost" size="compact" onClick={onBackToSystem} style={{ marginLeft: "auto" }}>
            {t("systems.req.backToSystem")}
          </SysButton>
        </>
      ) : null}
    </div>
  );

  // ── Cargando, error, vacío ─────────────────────────────────────────────────
  if (verdictLoading) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {bar}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {[0, 1, 2, 3, 4].map((k) => (
            <Skeleton key={k} style={{ height: 44 }} />
          ))}
        </div>
        <Skeleton style={{ height: 240 }} />
      </div>
    );
  }

  if (!verdict) {
    return (
      <SysCard>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
          {t("systems.gates.verdictFailed")}
        </p>
      </SysCard>
    );
  }

  if (allRows.length === 0) {
    return (
      <SysCard>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>{t("systems.budgets.empty")}</p>
      </SysCard>
    );
  }

  const th: CSSProperties = {
    textAlign: "left",
    padding: "8px 12px",
    fontSize: 12,
    fontWeight: 600,
    lineHeight: 1.4,
    color: "var(--ink-muted)",
    borderBottom: "1px solid var(--sys-line)",
    whiteSpace: "nowrap",
  };
  const td: CSSProperties = {
    padding: "10px 12px",
    borderBottom: "1px solid var(--sys-divider)",
    verticalAlign: "middle",
  };
  const mono: CSSProperties = { fontFamily: MONO, fontSize: 12, lineHeight: 1.4, color: "var(--ink-primary)", whiteSpace: "nowrap" };

  const sel = selectedRow;
  const refs: string[] = [];
  if (sel) {
    const lim = sel.t.tipo === "kpp" ? sel.t.umbral : sel.t.tope;
    if (lim !== null) refs.push(t("systems.budgets.refLimit", { l: limitText(sel.t) }));
    if (sel.t.objetivo !== null) refs.push(t("systems.budgets.refTarget", { t: withUnit(sel.t.objetivo, sel.t.unidad) }));
    if (sel.bandaPct !== null) refs.push(t("systems.budgets.refMargin", { m: `${formatNumber(sel.bandaPct, locale, 2)} %` }));
  }
  const selSeries = sel && hasCampaign ? (sel.t.serie ?? []) : [];
  const selHasData = selSeries.some((p) => p.valor !== null && Number.isFinite(p.valor));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {bar}
      {!hasCampaign ? (
        <p style={{ margin: 0, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>{t("systems.budgets.noCampaign")}</p>
      ) : null}

      <SysCard padding={0} style={{ overflow: "auto" }}>
        {rows.length === 0 ? (
          <p style={{ margin: 0, padding: 20, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
            {t("systems.budgets.emptyNode")}
          </p>
        ) : (
          <table style={{ width: "100%", minWidth: 760, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={th}>{t("systems.budgets.cols.name")}</th>
                <th style={th}>{t("systems.budgets.cols.latest")}</th>
                <th style={th}>{t("systems.budgets.cols.limit")}</th>
                <th style={th}>{t("systems.budgets.cols.margin")}</th>
                <th style={th}>{t("systems.budgets.cols.tpm")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const state = effectiveState(r);
                const visual = STATE_VISUAL[state];
                const isSel = sel !== null && rowKey(sel) === rowKey(r);
                const margen = hasCampaign ? r.t.margen : null;
                const kind = r.t.tipo === "kpp" ? t("systems.budgets.kindKpp") : t("systems.budgets.kindBudget");
                return (
                  <tr
                    key={rowKey(r)}
                    tabIndex={0}
                    aria-selected={isSel}
                    onClick={() => setChosen(rowKey(r))}
                    onKeyDown={(e) => onRowKeyDown(e, rowKey(r))}
                    className={FOCUS_RING}
                    style={{ background: isSel ? SELECTED_BG : "transparent", cursor: "pointer" }}
                  >
                    <td style={{ ...td, maxWidth: 340 }}>
                      <div style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.5, color: "var(--ink-primary)" }}>{r.t.id}</div>
                      <div
                        title={r.detail ?? undefined}
                        style={{
                          fontSize: 12,
                          lineHeight: 1.4,
                          color: "var(--ink-dim)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {kind}
                        {r.detail ? ` · ${r.detail}` : ""}
                      </div>
                    </td>
                    <td style={td}>
                      <span style={mono}>{hasCampaign ? withUnit(r.t.final?.valor, r.t.unidad) : none}</span>
                    </td>
                    <td style={td}>
                      <span style={mono}>{limitText(r.t)}</span>
                    </td>
                    <td style={td}>
                      <span
                        style={{
                          ...mono,
                          color: margen === null || !Number.isFinite(margen) ? "var(--ink-primary)" : TONES[visual.tone].text,
                        }}
                      >
                        {marginText(r.t, margen)}
                      </span>
                    </td>
                    <td style={td}>
                      <StatusChip tone={visual.tone} icon={visual.icon} label={t(visual.labelKey)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </SysCard>

      {sel ? (
        <SysCard>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" }}>
            {t("systems.budgets.seriesTitle", { budget: sel.t.id })}
          </h2>
          {refs.length > 0 ? (
            <p style={{ margin: "4px 0 0", fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>{refs.join(" · ")}</p>
          ) : null}
          <div style={{ marginTop: 16 }}>
            {selHasData ? (
              <TpmSeriesChart
                serie={selSeries}
                unidad={sel.t.unidad}
                limite={sel.t.tipo === "kpp" ? sel.t.umbral : sel.t.tope}
                op={sel.t.tipo === "kpp" ? sel.t.op : "<="}
                objetivo={sel.t.objetivo}
                bandaPct={sel.bandaPct}
                labels={{ name: sel.t.id }}
              />
            ) : (
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
                {t("systems.budgets.noSeries", { budget: sel.t.id })}
              </p>
            )}
          </div>
          <p style={{ margin: "12px 0 0", fontSize: 12, lineHeight: 1.4, color: "var(--ink-dim)" }}>
            {t("systems.budgets.seriesNote")}
          </p>
        </SysCard>
      ) : null}
    </div>
  );
}
