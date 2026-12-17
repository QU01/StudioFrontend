"use client";

// Pestaña «Validación» del espacio de trabajo (fase 20, 20-UI-SPEC §S12, SYS-45, SYS-46, D-419,
// D-421, D-424, D-425, D-426). Sólo en baselines 2.0; separada de la VCRM.
//
// - Pinta tal cual `verdict.validacion` (la matriz que el servidor calcula con la campaña evaluada,
//   la misma que decide G6): ni el resultado de una MoE ni el agregado de una necesidad se recalculan
//   aquí. `objetivo_cumplido` va como texto subordinado, nunca como chip [C-2]: el objetivo no decide.
// - Bloque A: MoE vigentes evaluadas; las retiradas sólo se cuentan. Bloque B: una fila por necesidad
//   en el orden [C-5] con sus casos `VAL-…` en una tabla anidada [C-9]; las acordadas sin validar con
//   casos empiezan desplegadas [C-6].
// - Acciones humanas compactas y secundarias: «Registrar validación» / «Sustituir» y «Revocar» de
//   contorno destructivo. Sobre una necesidad con casos activos la acción vive en cada caso (D-425).
//   Sin campaña no hay `campaign_id` ni bundle que citar: los botones de registro quedan deshabilitados
//   con el motivo visible.
// - Textos del servidor y del spec como nodos de texto de React (T-20-21).

import { Fragment, useId, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Circle, CircleAlert, CircleCheck, CircleMinus, CircleX, Download } from "lucide-react";
import { toast } from "sonner";
import { useLocale, useT } from "@/lib/i18n";
import { downloadValidationFile } from "@/lib/systems";
import { formatNumber, sortValidationNeeds } from "@/lib/systemsModel";
import type {
  EvaluatedMoeRow,
  OperadorMoe,
  ValidationCaseStatusRow,
  ValidationNeedRow,
  ValidationRecordView,
  Verdict,
} from "@/lib/systemsTypes";
import { Notice } from "@/components/phy/ui";
import { Skeleton } from "@/components/ui/skeleton";
import { useKeyedHighlight } from "./MissionPanel";
import { EstadoChip } from "./NeedsPanel";
import type { RevokeTarget } from "./RevokeValidationDialog";
import {
  MOE_RESULT_VISUAL,
  moeReasonText,
  shortDate,
  validationTargetForCase,
  validationTargetForNeed,
  type ValidationTarget,
} from "./ValidationDialog";
import { FOCUS_RING, StatusChip, SysButton, SysCard, TONES, type Tone } from "./ui";

const MONO = "var(--quasar-font-mono)";
const OP_LABEL: Record<OperadorMoe, string> = { ">=": "≥", "<=": "≤", "==": "=" };

/** Foco que llega desde otras pestañas, desde una causa o desde la propia matriz. */
export type ValidationFocus = {
  kind: "moes" | "moe" | "need" | "validation";
  id: string;
  nonce: number;
};

/** Chip del agregado de una necesidad (§Estados); el estado lo decide el servidor. */
export function needAggregateVisual(row: Pick<ValidationNeedRow, "estado" | "bloquea_g6">): {
  tone: Tone;
  icon: typeof Circle;
  labelKey: string;
} {
  if (row.estado === "validada") return { tone: "success", icon: CircleCheck, labelKey: "systems.valMatrix.aggregate.validated" };
  if (row.estado === "retirada") return { tone: "neutral", icon: CircleMinus, labelKey: "systems.valMatrix.aggregate.retired" };
  return row.bloquea_g6
    ? { tone: "error", icon: CircleX, labelKey: "systems.valMatrix.aggregate.blocks" }
    : { tone: "neutral", icon: Circle, labelKey: "systems.valMatrix.aggregate.noBlock" };
}

type TargetState = {
  validacion: ValidationRecordView | null;
  alcance_cambiado: boolean;
  alcance_cambiado_mensaje: string | null;
  revocada_en: string | null;
};

export function ValidationPanel({
  name,
  version,
  verdict,
  verdictLoading,
  onRetry,
  focus,
  scenarioIds,
  onFocus,
  onOpenNeed,
  onOpenScenario,
  onRecord,
  onRevoke,
}: {
  name: string;
  version: string;
  /** Veredicto con la campaña evaluada; `null` si carga o falló. */
  verdict: Verdict | null;
  verdictLoading: boolean;
  onRetry: () => void;
  focus: ValidationFocus | null;
  /** Escenarios que existen en la spec (los demás salen como texto). */
  scenarioIds: ReadonlySet<string>;
  /** Resalta una MoE o una necesidad dentro de esta misma pestaña. */
  onFocus: (kind: ValidationFocus["kind"], id: string) => void;
  onOpenNeed: (needId: string) => void;
  onOpenScenario: (scenarioId: string) => void;
  onRecord: (target: ValidationTarget) => void;
  onRevoke: (target: RevokeTarget) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const uid = useId();
  const matrix = verdict?.validacion ?? null;
  const campaign = verdict?.campana ?? null;
  const moes = useMemo(() => matrix?.moes ?? [], [matrix]);
  const moeById = useMemo(() => new Map(moes.map((m) => [m.id, m])), [moes]);
  const needs = useMemo(() => sortValidationNeeds(matrix?.necesidades ?? []), [matrix]);
  const parentOfCase = useMemo(() => {
    const out = new Map<string, string>();
    for (const n of needs) for (const c of n.casos ?? []) if (!out.has(c.id)) out.set(c.id, n.id);
    return out;
  }, [needs]);

  // Despliegue: lo que el usuario abre o cierra; sin decisión, [C-6] (acordada sin validar con casos).
  const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const isOpen = (row: ValidationNeedRow): boolean =>
    overrides.get(row.id) ??
    (row.estado === "sin_validar" && row.estado_declarado === "acordado" && (row.casos ?? []).length > 0);
  const setOpen = (id: string, open: boolean) => setOverrides(new Map(overrides).set(id, open));

  // Un foco nuevo sobre una necesidad o un caso despliega la necesidad (estado derivado de la prop).
  // Un caso sólo se sabe de qué necesidad cuelga con la matriz cargada: hasta entonces no se consume
  // el foco (tras registrar, el veredicto se recalcula y la necesidad puede dejar de abrirse por [C-6]).
  const matrixReady = matrix !== null && !verdictLoading;
  const [seenNonce, setSeenNonce] = useState<number | null>(null);
  if (focus && focus.nonce !== seenNonce && (focus.kind !== "validation" || matrixReady)) {
    setSeenNonce(focus.nonce);
    const parent = focus.kind === "need" ? focus.id : focus.kind === "validation" ? parentOfCase.get(focus.id) : undefined;
    if (parent && overrides.get(parent) !== true) setOverrides(new Map(overrides).set(parent, true));
  }
  const request = useMemo(() => {
    if (!focus) return null;
    const key =
      focus.kind === "moes" ? "card:moes" : focus.kind === "moe" ? `moe:${focus.id}` : focus.kind === "need" ? `need:${focus.id}` : `val:${focus.id}`;
    return { key, nonce: focus.nonce };
  }, [focus]);
  const { setRef, highlightStyle } = useKeyedHighlight(request, matrixReady);

  // ── Estilos ────────────────────────────────────────────────────────────────
  const label: CSSProperties = { fontSize: 12, fontWeight: 400, lineHeight: 1.4, color: "var(--ink-muted)" };
  const dim: CSSProperties = { fontSize: 12, lineHeight: 1.4, color: "var(--ink-dim)" };
  const none = <span style={{ color: "var(--ink-dim)" }}>{t("systems.common.none")}</span>;
  const th: CSSProperties = {
    textAlign: "left",
    padding: "12px 16px",
    fontSize: 12,
    fontWeight: 600,
    lineHeight: 1.4,
    color: "var(--ink-muted)",
    borderBottom: "1px solid var(--sys-line)",
    whiteSpace: "nowrap",
  };
  const td: CSSProperties = {
    padding: "12px 16px",
    fontSize: 14,
    lineHeight: 1.5,
    borderBottom: "1px solid var(--sys-divider)",
    verticalAlign: "top",
    color: "var(--ink-primary)",
  };
  const linkStyle: CSSProperties = {
    padding: 0,
    border: "none",
    background: "transparent",
    color: "var(--sys-link)",
    fontFamily: MONO,
    fontSize: 12,
    lineHeight: 1.4,
    cursor: "pointer",
    textAlign: "left",
  };
  const h2: CSSProperties = { margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.3, color: "var(--ink-primary)" };
  const chipList: CSSProperties = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexWrap: "wrap", gap: 4 };
  const clamp2: CSSProperties = {
    display: "-webkit-box",
    WebkitLineClamp: 2,
    WebkitBoxOrient: "vertical",
    overflow: "hidden",
    overflowWrap: "anywhere",
  };
  const num = (v: number) => formatNumber(v, locale);
  const withUnit = (v: number, unit: string | null) => (unit ? `${num(v)} ${unit}` : num(v));

  // ── Piezas ─────────────────────────────────────────────────────────────────
  /** Chips de MoE con el icono de su resultado; el texto del resultado va en `title` y `aria-label`. */
  const moeChips = (ids: string[], deOtroModo: string[] = []) => {
    const list = [...new Set(ids)];
    if (list.length === 0) return none;
    return (
      <ul style={chipList}>
        {list.map((id) => {
          const row = moeById.get(id);
          const otroModo = deOtroModo.includes(id);
          const estado = otroModo ? "no_evaluable" : row?.estado;
          const visual = estado ? (MOE_RESULT_VISUAL[estado] ?? MOE_RESULT_VISUAL.no_evaluable) : null;
          const result = estado ? t(`systems.valMatrix.moeResults.${estado}`) : null;
          const why = moeReasonText(otroModo ? "escenario_de_otro_modo" : row?.razon, t);
          const text = [id, result, why].filter(Boolean).join(" · ");
          const Icon = visual?.icon;
          return (
            <li key={id}>
              <button
                type="button"
                title={text}
                aria-label={text}
                disabled={!row}
                onClick={() => onFocus("moe", id)}
                className={`inline-flex items-center hover:underline ${FOCUS_RING}`}
                style={{ ...linkStyle, gap: 4, cursor: row ? "pointer" : "default", color: row ? "var(--sys-link)" : "var(--ink-muted)" }}
              >
                {Icon && visual ? <Icon size={14} strokeWidth={1.5} color={TONES[visual.tone].text} aria-hidden /> : null}
                {id}
              </button>
            </li>
          );
        })}
      </ul>
    );
  };
  const needChips = (ids: string[], open: (id: string) => void) => {
    const list = [...new Set(ids)];
    if (list.length === 0) return none;
    return (
      <ul style={chipList}>
        {list.map((id) => (
          <li key={id}>
            <button type="button" className={`hover:underline ${FOCUS_RING}`} style={linkStyle} onClick={() => open(id)}>
              {id}
            </button>
          </li>
        ))}
      </ul>
    );
  };
  const scenarioChips = (ids: string[]) => {
    const list = [...new Set(ids)];
    if (list.length === 0) return none;
    return (
      <ul style={chipList}>
        {list.map((id) => (
          <li key={id}>
            {scenarioIds.has(id) ? (
              <button type="button" className={`hover:underline ${FOCUS_RING}`} style={linkStyle} onClick={() => onOpenScenario(id)}>
                {id}
              </button>
            ) : (
              <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)" }}>{id}</span>
            )}
          </li>
        ))}
      </ul>
    );
  };

  const download = async (record: ValidationRecordView) => {
    if (!record.fichero) return;
    const from = record.heredada_de || version;
    const ok = await downloadValidationFile(name, from, record.fichero.sha256);
    if (!ok) toast.error(t("systems.vcrm.downloadFailed"));
  };

  /** Aceptación humana de un objetivo (§Estados: aceptada, rechazada, heredada, descartada, revocada). */
  const acceptanceCell = (state: TargetState) => {
    const v = state.validacion;
    if (v) {
      const accepted = v.veredicto === "aceptada";
      const chipLabel =
        accepted && v.heredada_de
          ? t("systems.valMatrix.acceptance.inherited", { n: v.heredada_de })
          : t(accepted ? "systems.valMatrix.acceptance.accepted" : "systems.valMatrix.acceptance.rejected");
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
          <StatusChip tone={accepted ? "success" : "error"} icon={accepted ? CircleCheck : CircleX} label={chipLabel} />
          <span style={label}>
            {v.fecha
              ? t("systems.valMatrix.acceptance.byOn", { author: v.autor || "—", date: shortDate(v.fecha) })
              : t("systems.valMatrix.acceptance.by", { author: v.autor || "—" })}
          </span>
          {v.nota ? (
            <span title={v.nota} style={{ ...label, ...clamp2, maxWidth: 260 }}>
              {v.nota}
            </span>
          ) : null}
          {v.fichero ? (
            <SysButton
              variant="ghost"
              size="compact"
              icon={Download}
              style={{ padding: 0, minHeight: 24 }}
              onClick={() => void download(v)}
            >
              {v.fichero.nombre || t("systems.vcrm.download")}
            </SysButton>
          ) : null}
        </div>
      );
    }
    if (state.alcance_cambiado) {
      return (
        <StatusChip
          tone="warning"
          icon={CircleAlert}
          label={t("systems.valMatrix.acceptance.scopeChanged")}
          title={state.alcance_cambiado_mensaje ?? undefined}
        />
      );
    }
    if (state.revocada_en) {
      return (
        <StatusChip
          tone="neutral"
          icon={Circle}
          label={t("systems.valMatrix.acceptance.revoked", { date: shortDate(state.revocada_en) })}
        />
      );
    }
    return <StatusChip tone="neutral" icon={Circle} label={t("systems.valMatrix.acceptance.pending")} />;
  };

  /** Id del motivo visible junto a los botones deshabilitados sin campaña (uno por objetivo). */
  const noCampaignId = (objetivoId: string) => `${uid}-no-campaign-${objetivoId}`;
  /** Acción de un objetivo vivo: registrar, o sustituir y revocar el registro vigente. */
  const actionCell = (objetivoId: string, record: ValidationRecordView | null, target: () => ValidationTarget) => {
    const disabled = campaign === null;
    const describedBy = disabled ? noCampaignId(objetivoId) : undefined;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <SysButton
            variant="secondary"
            size="compact"
            disabled={disabled}
            aria-describedby={describedBy}
            aria-label={`${t(record ? "systems.valMatrix.replace" : "systems.valMatrix.record")} · ${objetivoId}`}
            onClick={() => onRecord(target())}
          >
            {t(record ? "systems.valMatrix.replace" : "systems.valMatrix.record")}
          </SysButton>
          {record ? (
            <SysButton
              variant="danger-outline"
              size="compact"
              aria-label={`${t("systems.valMatrix.revoke")} · ${objetivoId}`}
              onClick={() => onRevoke({ objetivoId, record })}
            >
              {t("systems.valMatrix.revoke")}
            </SysButton>
          ) : null}
        </div>
        {disabled ? (
          <span id={describedBy} style={{ ...label, maxWidth: 220 }}>
            {t("systems.valMatrix.recordNoCampaign")}
          </span>
        ) : null}
      </div>
    );
  };

  const skeletonRows = (
    <div style={{ padding: "0 20px 20px", display: "flex", flexDirection: "column", gap: 8 }}>
      {[0, 1, 2, 3, 4].map((k) => (
        <Skeleton key={k} style={{ height: 44 }} />
      ))}
    </div>
  );
  const emptyBlock = (title: string, body: string) => (
    <div style={{ padding: "0 20px 20px", display: "flex", flexDirection: "column", gap: 4 }}>
      <p style={{ margin: 0, fontSize: 14, fontWeight: 600, lineHeight: 1.5, color: "var(--ink-primary)" }}>{title}</p>
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>{body}</p>
    </div>
  );

  // ── Cabecera común ─────────────────────────────────────────────────────────
  const campaignNote = verdictLoading || !verdict ? null : campaign === null ? (
    <Notice tone="info">{t("systems.valMatrix.noCampaign")}</Notice>
  ) : campaign.rol === "cierra" ? (
    <span style={label}>
      {t("systems.valMatrix.source", { campaign: "\u0000" })
        .split("\u0000")
        .flatMap((part, i) =>
          i === 0 ? [part] : [<span key={i} style={{ fontFamily: MONO }}>{campaign.campaign_id}</span>, part],
        )}
      {" · "}
      {t("systems.valMatrix.closing")}
    </span>
  ) : (
    <Notice tone="warn">{t("systems.valMatrix.diagnostic", { campaign: campaign.campaign_id })}</Notice>
  );

  // ── Error ──────────────────────────────────────────────────────────────────
  if (!verdictLoading && !matrix) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <Notice tone="info">{t("systems.valMatrix.notice")}</Notice>
        <SysCard borderColor="rgba(239,68,68,0.5)">
          <p role="alert" style={{ margin: "0 0 16px", fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)" }}>
            {t("systems.valMatrix.loadFailed")}
          </p>
          <SysButton variant="secondary" onClick={onRetry}>
            {t("systems.common.retry")}
          </SysButton>
        </SysCard>
      </div>
    );
  }

  const resumen = matrix?.resumen ?? null;

  // ── Bloque A · MoE evaluadas ───────────────────────────────────────────────
  const moeRow = (m: EvaluatedMoeRow) => {
    const key = `moe:${m.id}`;
    const visual = MOE_RESULT_VISUAL[m.estado] ?? MOE_RESULT_VISUAL.no_evaluable;
    const tint = m.estado === "falla" ? (TONES.error.emphasis?.rowTint ?? "transparent") : "transparent";
    const criterion =
      m.op && m.umbral !== null && m.umbral !== undefined ? `${OP_LABEL[m.op] ?? m.op} ${withUnit(m.umbral, m.unidad)}` : null;
    return (
      <tr key={m.id} ref={(el) => setRef(key, el)} style={highlightStyle(key, tint)}>
        <td style={{ ...td, fontFamily: MONO, whiteSpace: "nowrap" }}>{m.id}</td>
        <td style={{ ...td, minWidth: 200 }}>
          <div style={{ fontWeight: 600 }}>{m.nombre}</div>
          {m.descripcion ? (
            <div title={m.descripcion} style={{ ...dim, ...clamp2 }}>
              {m.descripcion}
            </div>
          ) : null}
        </td>
        <td style={{ ...td, fontFamily: MONO, fontSize: 12, lineHeight: 1.4 }}>{m.qoi ?? none}</td>
        <td style={{ ...td, whiteSpace: "nowrap" }}>
          {criterion ? <div style={{ fontFamily: MONO }}>{criterion}</div> : none}
          {m.tol !== null && m.tol !== undefined ? <div style={label}>{`± ${withUnit(m.tol, m.unidad)}`}</div> : null}
        </td>
        <td style={{ ...td, whiteSpace: "nowrap" }}>
          {m.valor !== null && m.valor !== undefined ? <div style={{ fontFamily: MONO }}>{withUnit(m.valor, m.unidad)}</div> : none}
          {m.objetivo !== null && m.objetivo !== undefined && m.objetivo_cumplido !== null ? (
            // [C-2] Texto subordinado, nunca chip: el objetivo sólo se informa (D-419).
            <div style={label}>
              {`${t("systems.valMatrix.target", { value: num(m.objetivo), unit: m.unidad ?? "" }).trim()} · ${t(
                m.objetivo_cumplido ? "systems.valMatrix.targetMet" : "systems.valMatrix.targetMissed",
              )}`}
            </div>
          ) : null}
        </td>
        <td style={td}>
          <StatusChip
            tone={visual.tone}
            icon={visual.icon}
            label={t(`systems.valMatrix.moeResults.${m.estado}`)}
            title={moeReasonText(m.razon, t) ?? undefined}
          />
        </td>
        <td style={td}>{needChips(m.need_ids ?? [], (id) => onFocus("need", id))}</td>
      </tr>
    );
  };

  const blockA = (
    <div ref={(el) => setRef("card:moes", el)} style={{ ...highlightStyle("card:moes", "var(--surface-1)"), borderRadius: 16 }}>
      <SysCard padding={0} style={{ background: "transparent" }}>
        <div style={{ padding: 20, display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 12 }}>
          <h2 style={h2}>{t("systems.valMatrix.moesTitle")}</h2>
          {resumen ? (
            <span style={label}>
              {t("systems.valMatrix.moesSummary", {
                p: resumen.n_moes_pasan,
                f: resumen.n_moes_fallan,
                ne: resumen.n_moes_no_evaluables,
              })}
            </span>
          ) : null}
          {resumen && resumen.n_moes_retiradas > 0 ? (
            <span style={label}>{t("systems.valMatrix.retiredMoes", { n: resumen.n_moes_retiradas })}</span>
          ) : null}
        </div>
        {verdictLoading || !matrix ? (
          skeletonRows
        ) : moes.length === 0 ? (
          emptyBlock(t("systems.valMatrix.moesEmpty"), t("systems.valMatrix.moesEmptyBody"))
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", minWidth: 960, borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={th}>{t("systems.valMatrix.moeCols.id")}</th>
                  <th style={th}>{t("systems.valMatrix.moeCols.measure")}</th>
                  <th style={th}>{t("systems.valMatrix.moeCols.qoi")}</th>
                  <th style={th}>{t("systems.valMatrix.moeCols.criterion")}</th>
                  <th style={th}>{t("systems.valMatrix.moeCols.value")}</th>
                  <th style={th}>{t("systems.valMatrix.moeCols.result")}</th>
                  <th style={th}>{t("systems.valMatrix.moeCols.needs")}</th>
                </tr>
              </thead>
              <tbody>{moes.map(moeRow)}</tbody>
            </table>
          </div>
        )}
      </SysCard>
    </div>
  );

  // ── Bloque B · Matriz por necesidad ────────────────────────────────────────
  const caseRow = (need: ValidationNeedRow, caso: ValidationCaseStatusRow) => {
    const key = `val:${caso.id}`;
    const retired = caso.estado_declarado === "retirada";
    const cell: CSSProperties = { ...td, borderBottom: "1px solid var(--sys-line)" };
    const metodo = caso.metodo;
    const metodoText = ["T", "A", "I", "D"].includes(metodo) ? `${metodo} · ${t(`systems.valMatrix.methods.${metodo}`)}` : metodo;
    return (
      <tr
        key={caso.id}
        ref={(el) => setRef(key, el)}
        className={retired ? "opacity-60" : undefined}
        style={highlightStyle(key, "var(--surface-2)")}
      >
        <td style={{ ...cell, fontFamily: MONO, whiteSpace: "nowrap" }}>
          <span className="sr-only">{`${need.id} · `}</span>
          {caso.id}
        </td>
        <td style={{ ...cell, whiteSpace: "nowrap" }}>{metodoText}</td>
        <td style={{ ...cell, minWidth: 180 }}>
          <div style={{ overflowWrap: "anywhere" }}>{caso.criterio || none}</div>
          {caso.descripcion ? (
            <div title={caso.descripcion} style={{ ...dim, ...clamp2 }}>
              {caso.descripcion}
            </div>
          ) : null}
        </td>
        <td style={cell}>{scenarioChips(caso.scenario_ids ?? [])}</td>
        <td style={cell}>{moeChips(caso.moe_ids ?? [], caso.moes_de_otro_modo)}</td>
        <td style={cell}>{acceptanceCell(caso)}</td>
        <td style={cell}>
          {retired ? none : actionCell(caso.id, caso.validacion, () => validationTargetForCase(caso))}
        </td>
      </tr>
    );
  };

  const needRow = (row: ValidationNeedRow) => {
    const key = `need:${row.id}`;
    const casos = row.casos ?? [];
    const hasCases = casos.length > 0;
    const open = hasCases && isOpen(row);
    const retired = row.estado === "retirada";
    const agg = needAggregateVisual(row);
    const tint = row.bloquea_g6 ? (TONES.error.emphasis?.rowTint ?? "transparent") : "transparent";
    const detailId = `${uid}-cases-${row.id}`;
    const byCase = row.n_casos_activos > 0;
    return (
      <Fragment key={row.id}>
        <tr ref={(el) => setRef(key, el)} className={retired ? "opacity-60" : undefined} style={highlightStyle(key, tint)}>
          <td style={{ ...td, padding: "4px 8px", verticalAlign: "middle", width: 52 }}>
            {hasCases ? (
              <button
                type="button"
                aria-expanded={open}
                aria-controls={detailId}
                aria-label={`${t("systems.valMatrix.needCols.cases")} · ${row.id}`}
                onClick={() => setOpen(row.id, !open)}
                className={FOCUS_RING}
                style={{
                  width: 36,
                  height: 36,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  border: "none",
                  borderRadius: 8,
                  background: "transparent",
                  color: "var(--ink-muted)",
                  cursor: "pointer",
                }}
              >
                {open ? (
                  <ChevronDown size={16} strokeWidth={1.5} aria-hidden />
                ) : (
                  <ChevronRight size={16} strokeWidth={1.5} aria-hidden />
                )}
              </button>
            ) : null}
          </td>
          <td style={{ ...td, minWidth: 220 }}>
            <button type="button" className={`hover:underline ${FOCUS_RING}`} style={linkStyle} onClick={() => onOpenNeed(row.id)}>
              {row.id}
            </button>
            {row.texto ? (
              <div title={row.texto} style={clamp2}>
                {row.texto}
              </div>
            ) : null}
          </td>
          <td style={td}>
            <EstadoChip estado={row.estado_declarado} />
          </td>
          <td style={td}>{moeChips(row.moe_ids ?? [], row.moes_de_otro_modo)}</td>
          <td style={{ ...td, fontFamily: MONO, whiteSpace: "nowrap" }}>
            {byCase ? `${row.n_casos_aceptados}/${row.n_casos_activos}` : t("systems.common.none")}
          </td>
          <td style={td}>
            <StatusChip tone={agg.tone} icon={agg.icon} label={t(agg.labelKey)} />
          </td>
          <td style={td}>{byCase ? <span style={label}>{t("systems.valMatrix.perCase")}</span> : acceptanceCell(row)}</td>
          <td style={td}>
            {retired || byCase ? none : actionCell(row.id, row.validacion, () => validationTargetForNeed(row))}
          </td>
        </tr>
        {open ? (
          <tr id={detailId}>
            <td colSpan={8} style={{ ...td, padding: "0 0 0 68px", background: "var(--surface-2)" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <caption className="sr-only">{`${t("systems.valMatrix.needCols.cases")} · ${row.id}`}</caption>
                <thead>
                  <tr>
                    <th style={{ ...th, padding: "12px 16px" }}>{t("systems.valMatrix.caseCols.case")}</th>
                    <th style={th}>{t("systems.valMatrix.caseCols.method")}</th>
                    <th style={th}>{t("systems.valMatrix.caseCols.criterion")}</th>
                    <th style={th}>{t("systems.valMatrix.caseCols.scenarios")}</th>
                    <th style={th}>{t("systems.valMatrix.caseCols.moes")}</th>
                    <th style={th}>{t("systems.valMatrix.caseCols.acceptance")}</th>
                    <th style={th}>{t("systems.valMatrix.caseCols.action")}</th>
                  </tr>
                </thead>
                <tbody>{casos.map((c) => caseRow(row, c))}</tbody>
              </table>
            </td>
          </tr>
        ) : null}
      </Fragment>
    );
  };

  const liveNeeds = needs.filter((n) => n.estado !== "retirada");
  const blockB = (
    <SysCard padding={0}>
      <div style={{ padding: 20, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
        <h2 style={h2}>{t("systems.valMatrix.needsTitle")}</h2>
        {resumen ? (
          <span style={label}>
            {t("systems.valMatrix.needsSummary", { v: resumen.n_acordadas_validadas, a: resumen.n_acordadas })}
          </span>
        ) : null}
        {resumen && resumen.n_bloquean_g6 > 0 ? (
          <StatusChip tone="error" icon={CircleX} label={t("systems.valMatrix.g6Blocked", { n: resumen.n_bloquean_g6 })} />
        ) : null}
      </div>
      {verdictLoading || !matrix ? (
        skeletonRows
      ) : liveNeeds.length === 0 ? (
        emptyBlock(t("systems.valMatrix.empty"), t("systems.valMatrix.emptyBody"))
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: 960, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={{ ...th, width: 52 }}>
                  <span className="sr-only">{t("systems.valMatrix.needCols.cases")}</span>
                </th>
                <th style={th}>{t("systems.valMatrix.needCols.need")}</th>
                <th style={th}>{t("systems.valMatrix.needCols.declared")}</th>
                <th style={th}>{t("systems.valMatrix.needCols.moes")}</th>
                <th style={th}>{t("systems.valMatrix.needCols.cases")}</th>
                <th style={th}>{t("systems.valMatrix.needCols.validation")}</th>
                <th style={th}>{t("systems.valMatrix.needCols.acceptance")}</th>
                <th style={th}>{t("systems.valMatrix.needCols.action")}</th>
              </tr>
            </thead>
            <tbody>{needs.map(needRow)}</tbody>
          </table>
        </div>
      )}
    </SysCard>
  );

  const header: ReactNode = (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <Notice tone="info">{t("systems.valMatrix.notice")}</Notice>
      {campaignNote}
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {header}
      {blockA}
      {blockB}
    </div>
  );
}
