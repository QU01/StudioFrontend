"use client";

// Pestaña Verificación (VCRM) del espacio de trabajo (fase 17, UI-SPEC §S9, D-341, D-345, SYS-28).
//
// - Una fila por requisito y por derivado de `verdict.vcrm.filas`, con la campaña evaluada (la
//   misma que gobierna los gates, D-346). El dato sale del veredicto tal cual: nada se recalcula.
// - Evidencia por actividad: la corrida exacta del componente (`RunLink`), el registro humano
//   (popover con autor, nota, valor y descarga del adjunto) o la QoI de sistema.
// - Acciones sólo cuando el servidor puede aceptarlas (reconciliaciones 1 y 4 de 17-09):
//   «Solicitar dispensa» sólo si una causa dispensable de G1/G2 (con `aviso`) nombra el requisito
//   y nunca en una fila «No cumple» (G3–G6 no se dispensan, D-290/D-291); «Registrar evidencia»
//   en filas abiertas o sin cantidad con método I/T/D, y en derivados sólo con la campaña que
//   elige el servidor por defecto (D-313), para que la evidencia nunca quede huérfana.
// - Casos de verificación (1.1, fase 19, D-401 a D-403): una fila con casos enseña el método previsto
//   y, debajo, una subfila por caso con su método, su resultado y su evidencia, que se registra sobre
//   el caso y no sobre el requisito. Sin casos, la fila es la de siempre. Los casos que no tienen fila
//   (retirados o sin requisito vivo) salen al final, sin acción.
// - Textos del servidor como nodos de texto (T-17-34).

import {
  Fragment,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Circle, CircleCheck, CircleMinus, CircleX, Download, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { useLocale, useT } from "@/lib/i18n";
import { downloadEvidenceFile as fetchEvidenceFile } from "@/lib/systems";
import {
  formatNumber,
  isWaivedRequirement,
  quantityText,
  ruleCopyKey,
  vcrmCaseEvidenceTarget,
  vcrmResultKind,
  vcrmRowHasQuantity,
  type VcrmResultKind,
} from "@/lib/systemsModel";
import type {
  Cause,
  CauseWaiverHint,
  EvidenceEntry,
  Finding,
  Gate,
  OrigenEvidencia,
  SystemSpecJson,
  VcrmActivity,
  VcrmCaseRow,
  VcrmRow,
  Verdict,
} from "@/lib/systemsTypes";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import type { EvidenceTarget } from "./EvidenceDialog";
import { RunLink } from "./RunLink";
import { FOCUS_RING, StatusChip, SysButton, SysCard, TONES } from "./ui";

const MONO = "var(--quasar-font-mono)";
const HIGHLIGHT_BG = "rgba(58,160,255,0.16)";
const HIGHLIGHT_MS = 2000;
const FAIL_TINT = "rgba(239,68,68,0.06)";
const OPEN_TINT = "rgba(245,158,11,0.05)";

/** Gates cuyas causas con `aviso` admiten dispensa (`human_records.GATES_DISPENSABLES`). */
const WAIVABLE_GATES = new Set(["G1", "G2"]);
/** Métodos sin cantidad que se cierran con evidencia humana (inspección, ensayo, demostración). */
const HUMAN_METHODS = new Set(["I", "T", "D"]);
/** Orígenes de la evidencia con texto propio. */
const ORIGINS: ReadonlySet<string> = new Set<OrigenEvidencia>(["corrida", "humana", "hijos", "mixta"]);

/** Causa dispensable: trae la clave exacta del aviso (gate, regla, campo, término). */
export type WaivableCause = Cause & { aviso: CauseWaiverHint };

export function isWaivableCause(gateId: string, cause: Cause): cause is WaivableCause {
  return WAIVABLE_GATES.has(gateId) && cause.aviso !== undefined && cause.aviso !== null;
}

/** Causa dispensable de G1/G2 que nombra `[reqId]` en el campo de su aviso. */
export function waivableCauseFor(reqId: string, gates: Gate[]): WaivableCause | null {
  const needle = `[${reqId}]`;
  for (const g of gates) {
    for (const c of g.causas ?? []) {
      if (isWaivableCause(g.gate, c) && typeof c.aviso.campo === "string" && c.aviso.campo.includes(needle)) return c;
    }
  }
  return null;
}

export type EvidenceAction = "record" | "defaultOnly" | null;

/**
 * ¿Se puede registrar evidencia humana sobre esta fila? (reconciliación 4 de 17-09).
 * Sí si está abierta o si no tiene cantidad y su método es I, T o D; nunca si tiene casos de
 * verificación, porque entonces va a uno de ellos (D-401) y el servidor da 422. Un derivado sólo es objetivo
 * válido con la asignación del veredicto sin `campaign_id` (D-313): con otra campaña elegida se
 * explica y se ofrece volver a la automática.
 */
export function evidenceAction(
  row: Pick<VcrmRow, "estado" | "quantity" | "op" | "metodo" | "origen" | "casos">,
  campaigns: { evaluatedCampaignId: string | null; autoCampaignId: string | null },
): EvidenceAction {
  if (row.casos && row.casos.length > 0) return null;
  const method = (row.metodo ?? "").toUpperCase();
  const needs = row.estado === "abierto" || (!vcrmRowHasQuantity(row) && HUMAN_METHODS.has(method));
  if (!needs) return null;
  if (row.origen === "manual") return "record";
  const isDefault =
    campaigns.evaluatedCampaignId === null || campaigns.evaluatedCampaignId === campaigns.autoCampaignId;
  return isDefault ? "record" : "defaultOnly";
}

/** Entradas de evidencia humana efectivas del veredicto (una por objetivo). */
export function evidenceEntries(verdict: Verdict | null): EvidenceEntry[] {
  const raw = verdict?.evidencia;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (e): e is EvidenceEntry => typeof e === "object" && e !== null && typeof (e as EvidenceEntry).objetivo_id === "string",
  );
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
}

/** Avisos del veredicto sobre un caso: `campo` es su id a secas o `verifications[id]…`. */
function caseWarnings(verdict: Verdict | null, caseId: string): Finding[] {
  const raw = Array.isArray(verdict?.avisos) ? verdict.avisos : [];
  return (raw as Partial<Finding>[]).filter(
    (a): a is Finding =>
      typeof a?.campo === "string" && (a.campo === caseId || a.campo.startsWith(`verifications[${caseId}]`)),
  );
}

/** Clave de la subfila de un caso: el mismo caso puede estar en varios requisitos. */
function caseKey(rowId: string, caseId: string): string {
  return `${rowId}::${caseId}`;
}

type Highlight = { rowId: string; reduced: boolean; on: boolean };

export function VcrmPanel({
  spec,
  name,
  version,
  verdict,
  verdictLoading,
  evaluatedCampaignId,
  autoCampaignId,
  highlightRequest,
  onRecordEvidence,
  onRequestWaiver,
  onUseDefaultCampaign,
}: {
  spec: SystemSpecJson;
  name: string;
  version: string;
  /** Veredicto con la campaña evaluada; `null` si carga o falló. */
  verdict: Verdict | null;
  verdictLoading: boolean;
  evaluatedCampaignId: string | null;
  /** Campaña que eligió el servidor en el veredicto automático. */
  autoCampaignId: string | null;
  /** `rowId` es el id de una fila o el de un caso de verificación. */
  highlightRequest: { rowId: string; nonce: number } | null;
  onRecordEvidence: (target: EvidenceTarget) => void;
  onRequestWaiver: (cause: WaivableCause) => void;
  onUseDefaultCampaign: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const rows = useMemo(() => verdict?.vcrm?.filas ?? [], [verdict]);
  const gates = useMemo(() => verdict?.gates ?? [], [verdict]);
  const entries = useMemo(() => evidenceEntries(verdict), [verdict]);
  const reqById = useMemo(() => new Map((spec.requirements ?? []).map((r) => [r.id, r])), [spec]);
  // Casos de la spec sin subfila: retirados o sin ningún requisito vivo.
  const looseCases = useMemo(() => {
    const withRow = new Set(rows.flatMap((r) => (r.casos ?? []).map((c) => c.id)));
    return (spec.verifications ?? []).filter((v) => !withRow.has(v.id));
  }, [rows, spec]);
  const nodesById = useMemo(() => new Map((spec.product_tree ?? []).map((n) => [n.id, n])), [spec]);
  const noCampaign = verdict !== null && verdict.campana === null;

  const [highlight, setHighlight] = useState<Highlight | null>(null);
  const timerRef = useRef<number | null>(null);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());
  const appliedNonceRef = useRef<number | null>(null);

  /** Fila o primera subfila con ese id; `null` si la VCRM no lo tiene. */
  const findRowKey = (id: string): string | null => {
    if (rows.some((r) => r.id === id)) return id;
    const owner = rows.find((r) => (r.casos ?? []).some((c) => c.id === id));
    if (owner) return caseKey(owner.id, id);
    return looseCases.some((v) => v.id === id) ? caseKey("", id) : null;
  };

  // Resalta una fila 2 s; el temporizador se arma desde el manejador de la petición. Una petición que
  // llega con el veredicto cargando espera a que esté, y se atiende una sola vez.
  const applyHighlight = useEffectEvent((id: string, nonce: number) => {
    if (!verdict || appliedNonceRef.current === nonce) return;
    appliedNonceRef.current = nonce;
    const rowId = findRowKey(id);
    if (rowId === null) return;
    setHighlight({ rowId, reduced: prefersReducedMotion(), on: true });
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setHighlight((h) => (h ? { ...h, on: false } : h));
    }, HIGHLIGHT_MS);
  });
  const highlightNonce = highlightRequest?.nonce ?? null;
  const highlightRowId = highlightRequest?.rowId ?? null;
  useEffect(() => {
    if (highlightNonce === null || highlightRowId === null) return;
    const id = window.setTimeout(() => applyHighlight(highlightRowId, highlightNonce), 0);
    return () => window.clearTimeout(id);
  }, [highlightNonce, highlightRowId, verdict]);

  // Desplazamiento a la fila resaltada, una vez pintada.
  useEffect(() => {
    if (!highlight?.on) return;
    rowRefs.current
      .get(highlight.rowId)
      ?.scrollIntoView({ block: "center", behavior: highlight.reduced ? "auto" : "smooth" });
  }, [highlight]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const none = <span style={{ color: "var(--ink-dim)" }}>{t("systems.common.none")}</span>;

  const download = async (entry: EvidenceEntry) => {
    if (!entry.fichero) return;
    const from = typeof entry.version_origen === "string" && entry.version_origen ? entry.version_origen : version;
    const ok = await fetchEvidenceFile(name, from, entry.fichero.sha256);
    if (!ok) toast.error(t("systems.vcrm.downloadFailed"));
  };

  const humanEvidence = (a: Extract<VcrmActivity, { tipo: "humana" }>, key: string) => {
    const entry = entries.find((e) => e.objetivo_id === a.objetivo_id) ?? null;
    const date = (a.fecha ?? entry?.fecha ?? "").slice(0, 10) || t("systems.common.none");
    const label = t("systems.vcrm.humanEvidence", { date });
    const field = (k: string, v: string | null | undefined) =>
      v ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" }}>{k}</span>
          <span style={{ fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)", overflowWrap: "anywhere" }}>{v}</span>
        </div>
      ) : null;
    return (
      <Popover key={key}>
        <PopoverTrigger
          className={`hover:underline ${FOCUS_RING}`}
          style={{
            padding: 0,
            border: "none",
            background: "transparent",
            color: "var(--sys-link)",
            fontFamily: MONO,
            fontSize: 12,
            lineHeight: 1.4,
            cursor: "pointer",
            textAlign: "left",
            whiteSpace: "nowrap",
          }}
        >
          {label}
        </PopoverTrigger>
        <PopoverContent
          align="start"
          style={{ background: "var(--surface-2)", border: "1px solid var(--sys-line)", maxWidth: 360 }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {field(t("systems.vcrm.author"), a.autor ?? entry?.autor ?? null)}
            {entry
              ? field(
                  t("systems.evidence.result"),
                  entry.veredicto === "pasa" ? t("systems.evidence.meets") : t("systems.evidence.fails"),
                )
              : null}
            {entry?.valor !== null && entry?.valor !== undefined
              ? field(t("systems.evidence.value"), `${entry.valor}${entry.unidad ? ` ${entry.unidad}` : ""}`)
              : null}
            {field(t("systems.evidence.source"), entry?.fuente ?? null)}
            {field(t("systems.evidence.note"), entry?.nota ?? null)}
            {entry?.fichero ? (
              <SysButton variant="secondary" size="compact" icon={Download} onClick={() => void download(entry)}>
                {t("systems.vcrm.download")}
              </SysButton>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>
    );
  };

  const evidenceCell = (row: Pick<VcrmRow, "actividad">) => {
    const acts = (row.actividad ?? []).filter((a) => !noCampaign || a.tipo === "humana");
    if (acts.length === 0) return none;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
        {acts.map((a, i) => {
          const key = `${a.tipo}-${i}`;
          if (a.tipo === "corrida") {
            const node = nodesById.get(a.node_id);
            const modelId = node?.component?.kind === "phy_model" ? node.component.model_id : null;
            return (
              <RunLink key={key} nodeName={node?.nombre || a.node_id} modo={a.modo} runId={a.run_id} modelId={modelId} />
            );
          }
          if (a.tipo === "humana") return humanEvidence(a, key);
          return (
            <span key={key} style={{ fontFamily: MONO, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
              {a.qoi}
            </span>
          );
        })}
      </div>
    );
  };

  const resultChip = (row: Pick<VcrmRow, "actividad" | "estado">) => {
    const hasHuman = (row.actividad ?? []).some((a) => a.tipo === "humana");
    // Sin campaña sólo cuenta la evidencia humana; el resto de filas sale «Sin evidencia».
    const kind: VcrmResultKind = noCampaign && !hasHuman ? "sin_evidencia" : vcrmResultKind(row);
    return kind === "cumple" ? (
      <StatusChip tone="success" icon={CircleCheck} label={t("systems.vcrm.meets")} />
    ) : kind === "no_cumple" ? (
      <StatusChip tone="error" icon={CircleX} label={t("systems.vcrm.fails")} />
    ) : kind === "no_evaluable" ? (
      <StatusChip tone="neutral" icon={CircleMinus} label={t("systems.vcrm.notEvaluable")} />
    ) : (
      <StatusChip tone="neutral" icon={Circle} label={t("systems.vcrm.noEvidence")} />
    );
  };

  const resultCell = (row: VcrmRow) => (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
      {resultChip(row)}
      {isWaivedRequirement(row.id, gates) ? (
        <StatusChip tone="neutral" icon={ShieldCheck} label={t("systems.vcrm.waived")} />
      ) : null}
    </div>
  );

  const originCell = (row: VcrmRow) => {
    const origin = row.origen_evidencia;
    return origin && ORIGINS.has(origin) ? (
      <span style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
        {`${t("systems.vcrm.origin")}: ${t(`systems.vcrm.origins.${origin}`)}`}
      </span>
    ) : (
      none
    );
  };

  /** Criterio: el de la spec o, en un derivado, el que trae la fila (`quantity` no llega nunca). */
  const criterionText = (row: VcrmRow): string => {
    const derived =
      row.op != null && row.limite != null ? { op: row.op, value: row.limite, unit: row.unidad } : null;
    const quantity = row.quantity ?? reqById.get(row.id)?.quantity ?? derived;
    return quantity ? quantityText(quantity, locale) : t("systems.common.none");
  };

  const actionCell = (row: VcrmRow) => {
    const action = evidenceAction(row, { evaluatedCampaignId, autoCampaignId });
    // Una fila «No cumple» no ofrece dispensa: G3–G6 no se dispensan (D-290, D-291).
    const waivable = row.estado === "falla" ? null : waivableCauseFor(row.id, gates);
    if (!action && !waivable) return null;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start" }}>
        {action === "record" ? (
          <SysButton
            variant="secondary"
            size="compact"
            onClick={() => onRecordEvidence({ objetivoId: row.id, texto: row.texto, isVerificationCase: false })}
          >
            {t("systems.vcrm.record")}
          </SysButton>
        ) : null}
        {action === "defaultOnly" ? (
          <>
            <span style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)", maxWidth: 260 }}>
              {t("systems.vcrm.derivedDefaultOnly", { cid: autoCampaignId ?? t("systems.common.none") })}
            </span>
            <SysButton variant="ghost" size="compact" onClick={onUseDefaultCampaign}>
              {t("systems.vcrm.useDefault", { cid: autoCampaignId ?? t("systems.common.none") })}
            </SysButton>
          </>
        ) : null}
        {waivable ? (
          <SysButton variant="secondary" size="compact" onClick={() => onRequestWaiver(waivable)}>
            {t("systems.vcrm.waive")}
          </SysButton>
        ) : null}
      </div>
    );
  };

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
  };

  const small: CSSProperties = { fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)", overflowWrap: "anywhere" };
  /** Texto de una causa o de un aviso; sin él, el código del servidor. */
  const ruleText = (rule: string): ReactNode => {
    const key = ruleCopyKey(rule);
    return key ? <span title={rule}>{t(key)}</span> : <span style={{ fontFamily: MONO }}>{rule}</span>;
  };
  const warningsOf = (caseId: string) =>
    caseWarnings(verdict, caseId).map((a, i) => (
      <div key={`${a.regla}-${i}`} style={{ ...small, color: TONES.warning.text }} title={a.mensaje}>
        {ruleText(a.regla)}
      </div>
    ));
  const litStyle = (key: string): CSSProperties => ({
    background: highlight?.on === true && highlight.rowId === key ? HIGHLIGHT_BG : "var(--surface-2)",
    transition: highlight?.reduced ? "none" : "background-color 400ms ease",
  });
  const setRowRef = (key: string, el: HTMLTableRowElement | null) => {
    if (el) rowRefs.current.set(key, el);
    else rowRefs.current.delete(key);
  };

  /** Subfila de un caso de verificación bajo su requisito (D-401). */
  const caseRow = (row: VcrmRow, caso: VcrmCaseRow) => {
    const key = caseKey(row.id, caso.id);
    const target = vcrmCaseEvidenceTarget(row, caso);
    const cell = { ...td, ...litStyle(key) };
    return (
      <tr key={key} ref={(el) => setRowRef(key, el)}>
        <td style={{ ...cell, paddingLeft: 32, minWidth: 220 }}>
          <span className="sr-only">{t("systems.vcrm.casesOf", { req: row.id })} </span>
          <span style={{ fontFamily: MONO, color: "var(--ink-primary)" }}>{caso.id}</span>
          {caso.descripcion ? <div style={{ ...small, marginTop: 4 }}>{caso.descripcion}</div> : null}
        </td>
        <td style={cell}>
          <span style={{ fontFamily: MONO, color: "var(--ink-muted)" }}>{caso.metodo}</span>
          {caso.owner ? <div style={small}>{t("systems.vcrm.caseOwner", { owner: caso.owner })}</div> : null}
        </td>
        <td style={cell}>{none}</td>
        <td style={cell}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
            {resultChip(caso)}
            {caso.valor !== null ? (
              <span style={{ ...small, fontFamily: MONO, color: "var(--ink-primary)" }}>
                {`${formatNumber(caso.valor, locale)}${caso.unidad ? ` ${caso.unidad}` : ""}`}
              </span>
            ) : null}
            {caso.causa ? <div style={small}>{ruleText(caso.causa)}</div> : null}
            {warningsOf(caso.id)}
          </div>
        </td>
        <td style={cell}>{evidenceCell(caso)}</td>
        <td style={cell}>
          {target !== null ? (
            <SysButton
              variant="secondary"
              size="compact"
              aria-label={`${t("systems.vcrm.record")} · ${caso.id}`}
              onClick={() =>
                onRecordEvidence({
                  objetivoId: target,
                  texto: caso.descripcion || row.texto,
                  isVerificationCase: true,
                })
              }
            >
              {t("systems.vcrm.record")}
            </SysButton>
          ) : (
            <span style={small}>{t("systems.vcrm.caseByCampaign")}</span>
          )}
        </td>
      </tr>
    );
  };

  /** Casos sin fila: sólo lectura, para que se vean y las causas de G1 tengan destino. */
  const looseCaseRows =
    looseCases.length > 0 ? (
      <>
        <tr>
          <th scope="rowgroup" colSpan={6} style={{ ...th, background: "var(--surface-2)" }}>
            {t("systems.vcrm.looseCases")}
          </th>
        </tr>
        {looseCases.map((v) => {
          const key = caseKey("", v.id);
          const estado = v.estado ?? "planificada";
          const cell = { ...td, ...litStyle(key) };
          return (
            <tr
              key={key}
              ref={(el) => setRowRef(key, el)}
              className={estado === "retirada" ? "opacity-60" : undefined}
            >
              <td style={{ ...cell, paddingLeft: 32, minWidth: 220 }}>
                <span style={{ fontFamily: MONO, color: "var(--ink-primary)" }}>{v.id}</span>
                {v.descripcion ? <div style={{ ...small, marginTop: 4 }}>{v.descripcion}</div> : null}
              </td>
              <td style={cell}>
                <span style={{ fontFamily: MONO, color: "var(--ink-muted)" }}>{v.metodo}</span>
                {v.owner ? <div style={small}>{t("systems.vcrm.caseOwner", { owner: v.owner })}</div> : null}
              </td>
              <td style={cell}>{none}</td>
              <td style={cell}>
                <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
                  <StatusChip
                    tone="neutral"
                    icon={estado === "retirada" ? CircleMinus : Circle}
                    label={t(`systems.states.${estado}`)}
                  />
                  {warningsOf(v.id)}
                </div>
              </td>
              <td style={cell}>{none}</td>
              <td style={cell}>{none}</td>
            </tr>
          );
        })}
      </>
    ) : null;

  const campaignLabel = verdict?.campana?.campaign_id ?? t("systems.common.none");

  let body: ReactNode;
  if (verdictLoading) {
    body = (
      <div style={{ padding: "0 20px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
        {[0, 1, 2, 3, 4].map((k) => (
          <Skeleton key={k} style={{ height: 44 }} />
        ))}
      </div>
    );
  } else if (!verdict) {
    body = (
      <p style={{ margin: 0, padding: "0 20px 16px", fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
        {t("systems.gates.verdictFailed")}
      </p>
    );
  } else {
    body = (
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", minWidth: 900, borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={th}>{t("systems.vcrm.cols.requirement")}</th>
              <th style={th}>{t("systems.vcrm.cols.method")}</th>
              <th style={th}>{t("systems.vcrm.cols.criterion")}</th>
              <th style={th}>{t("systems.vcrm.cols.result")}</th>
              <th style={th}>{t("systems.vcrm.cols.evidence")}</th>
              <th style={th}>{t("systems.vcrm.cols.action")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const lit = highlight?.on === true && highlight.rowId === row.id;
              const tint = row.estado === "falla" ? FAIL_TINT : row.estado === "abierto" ? OPEN_TINT : "transparent";
              const casos = row.casos ?? [];
              return (
                <Fragment key={row.id}>
                  <tr
                    ref={(el) => setRowRef(row.id, el)}
                    style={{
                      background: lit ? HIGHLIGHT_BG : tint,
                      transition: highlight?.reduced ? "none" : "background-color 400ms ease",
                    }}
                  >
                    <td style={{ ...td, whiteSpace: "nowrap" }}>
                      <div style={{ fontFamily: MONO, color: "var(--ink-primary)" }} title={row.texto}>
                        {row.id}
                      </div>
                    </td>
                    <td style={{ ...td, fontFamily: MONO, color: "var(--ink-muted)" }}>
                      {row.metodo ?? t("systems.common.none")}
                      {casos.length > 0 ? (
                        <div style={{ ...small, fontFamily: "var(--quasar-font-sans)" }}>
                          {t("systems.vcrm.plannedMethod", { m: row.metodo_previsto ?? t("systems.common.none") })}
                        </div>
                      ) : null}
                    </td>
                    <td style={{ ...td, fontFamily: MONO, fontSize: 12, lineHeight: 1.4, color: "var(--ink-primary)" }}>
                      {criterionText(row)}
                    </td>
                    <td style={td}>{resultCell(row)}</td>
                    <td style={td}>
                      {/* Con casos, cada evidencia sale en su subfila y aquí sólo su origen. */}
                      {casos.length === 0 ? evidenceCell(row) : originCell(row)}
                    </td>
                    <td style={td}>{actionCell(row)}</td>
                  </tr>
                  {casos.map((caso) => caseRow(row, caso))}
                </Fragment>
              );
            })}
            {looseCaseRows}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <SysCard padding={0}>
      <div style={{ padding: "16px 20px", display: "flex", flexDirection: "column", gap: 4 }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" }}>
          {t("systems.vcrm.title")}
        </h3>
        <p style={{ margin: 0, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
          {t("systems.vcrm.source", { campaign: campaignLabel })}
        </p>
      </div>
      {body}
    </SysCard>
  );
}
