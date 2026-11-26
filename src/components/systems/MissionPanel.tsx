"use client";

// Pestaña «Misión y ConOps» del espacio de trabajo (fase 20, 20-UI-SPEC §S11, SYS-44, D-415, D-416,
// D-418). Sólo en baselines 2.0.
//
// - Tres tarjetas apiladas con 20 px de hueco y 1240 px de ancho máximo [C-4]: Misión, Interesados y
//   Escenarios ConOps.
// - Si la spec conserva `metadatos.mision`, `metadatos.interesados` o `metadatos.conops`, un aviso
//   warning encima de las tarjetas con el texto heredado en solo lectura (D-418).
// - Las necesidades de un interesado salen sólo de `needs[].stakeholder_ids`; sus escenarios, de
//   `scenarios[].actor_ids`. `mode_ids` (fase 23) no se muestra (D-412).
// - Enlaces externos de procedencia sólo con `https://` o `http://` (un DOI se prefija con
//   `https://doi.org/`) y `rel="noopener noreferrer"` (T-20-21). Todo texto del spec va como nodos de
//   texto de React, nunca como HTML.
// - `focus` desplaza la vista a una tarjeta o fila y la resalta 2 s; un escenario se despliega antes.

import { Fragment, useEffect, useEffectEvent, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Circle, CircleAlert, CircleMinus } from "lucide-react";
import { useT } from "@/lib/i18n";
import { legacyMetadataKeys } from "@/lib/systemsModel";
import type { ParamSourceJson, ScenarioJson, StakeholderJson, SystemSpecJson } from "@/lib/systemsTypes";
import { Notice } from "@/components/phy/ui";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { EstadoChip, prioridadText } from "./NeedsPanel";
import { FOCUS_RING, StatusChip, SysCard } from "./ui";

const MONO = "var(--quasar-font-mono)";
const HIGHLIGHT_BG = "rgba(58,160,255,0.16)";
const HIGHLIGHT_MS = 2000;

// ── Resaltado por clave (tarjetas, filas y subfilas) ─────────────────────────

/** Petición de resaltar el elemento registrado con `key`; el `nonce` permite repetir la misma. */
export type KeyedHighlightRequest = { key: string; nonce: number };

/**
 * Desplaza la vista al elemento pedido y lo resalta 2 s. A diferencia de `useRowHighlight`, acepta
 * cualquier elemento y espera a `ready`: una petición que llega mientras la tabla carga se aplica en
 * cuanto aparece la fila (p. ej. tras registrar una validación y recalcular el veredicto).
 */
export function useKeyedHighlight(request: KeyedHighlightRequest | null, ready = true) {
  const [highlight, setHighlight] = useState<{ key: string; reduced: boolean; on: boolean } | null>(null);
  const timerRef = useRef<number | null>(null);
  const appliedRef = useRef<number | null>(null);
  const refs = useRef(new Map<string, HTMLElement>());

  const apply = useEffectEvent((key: string, nonce: number) => {
    if (!refs.current.has(key)) return;
    appliedRef.current = nonce;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
    setHighlight({ key, reduced, on: true });
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setHighlight((h) => (h ? { ...h, on: false } : h));
    }, HIGHLIGHT_MS);
  });
  const nonce = request?.nonce ?? null;
  const key = request?.key ?? null;
  useEffect(() => {
    if (nonce === null || key === null || !ready || appliedRef.current === nonce) return;
    const timer = window.setTimeout(() => apply(key, nonce), 0);
    return () => window.clearTimeout(timer);
  }, [nonce, key, ready]);

  useEffect(() => {
    if (!highlight?.on) return;
    refs.current.get(highlight.key)?.scrollIntoView({ block: "center", behavior: highlight.reduced ? "auto" : "smooth" });
  }, [highlight]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  return {
    setRef: (k: string, el: HTMLElement | null) => {
      if (el) refs.current.set(k, el);
      else refs.current.delete(k);
    },
    /** Fondo de resalte; `base` es el fondo que tiene el elemento sin resaltar. */
    highlightStyle: (k: string, base = "transparent"): CSSProperties => ({
      background: highlight?.on === true && highlight.key === k ? HIGHLIGHT_BG : base,
      transition: highlight?.reduced ? "none" : "background-color 400ms ease",
    }),
  };
}

// ── Procedencia ──────────────────────────────────────────────────────────────

/** Enlace externo seguro de una fuente: sólo `https://`/`http://`; un DOI va a `https://doi.org/`. */
export function safeSourceHref(source: ParamSourceJson | null | undefined): string | null {
  if (!source) return null;
  const url = typeof source.url === "string" ? source.url.trim() : "";
  if (/^https?:\/\//i.test(url)) return url;
  const doi = typeof source.doi === "string" ? source.doi.trim() : "";
  if (/^https?:\/\//i.test(doi)) return doi;
  if (/^10\.\S+$/.test(doi)) return `https://doi.org/${encodeURI(doi)}`;
  return null;
}

/** Texto visible de una fuente: la cita o, si no, el DOI, la URL o el fichero; `null` sin fuente. */
export function sourceText(source: ParamSourceJson | null | undefined): string | null {
  if (!source) return null;
  for (const v of [source.cita, source.doi, source.url, source.research_file, source.attachment_id]) {
    if (typeof v === "string" && v.trim() !== "") return v.trim();
  }
  return null;
}

// ── Foco ─────────────────────────────────────────────────────────────────────

/** Foco que llega desde otras pestañas o desde una causa de G1. */
export type MissionFocus = {
  kind: "mission" | "stakeholders" | "scenarios" | "stakeholder" | "scenario";
  id: string;
  nonce: number;
};

function focusKey(focus: MissionFocus): string {
  switch (focus.kind) {
    case "stakeholder":
      return `stk:${focus.id}`;
    case "scenario":
      return `scn:${focus.id}`;
    default:
      return `card:${focus.kind}`;
  }
}

// ── Panel ────────────────────────────────────────────────────────────────────

export function MissionPanel({
  spec,
  focus,
  onOpenNeed,
  onOpenStakeholder,
  onOpenScenario,
}: {
  spec: SystemSpecJson;
  focus: MissionFocus | null;
  /** Abre la necesidad en su pestaña y resalta la fila. */
  onOpenNeed: (needId: string) => void;
  /** Resalta un interesado en esta misma pestaña. */
  onOpenStakeholder: (id: string) => void;
  /** Despliega y resalta un escenario en esta misma pestaña. */
  onOpenScenario: (id: string) => void;
}) {
  const t = useT();
  const uid = useId();
  const mission = spec.mission ?? null;
  const stakeholders = useMemo(() => spec.stakeholders ?? [], [spec]);
  const scenarios = useMemo(() => spec.scenarios ?? [], [spec]);
  const legacy = legacyMetadataKeys(spec);
  const [legacyOpen, setLegacyOpen] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [openInterests, setOpenInterests] = useState<string | null>(null);

  // Un foco nuevo sobre un escenario lo despliega (estado derivado de la prop, sin efecto).
  const [seenNonce, setSeenNonce] = useState<number | null>(null);
  if (focus && focus.nonce !== seenNonce) {
    setSeenNonce(focus.nonce);
    if (focus.kind === "scenario" && !expanded.has(focus.id)) setExpanded(new Set([...expanded, focus.id]));
  }
  const request = useMemo(() => (focus ? { key: focusKey(focus), nonce: focus.nonce } : null), [focus]);
  const { setRef, highlightStyle } = useKeyedHighlight(request);

  const stakeholderById = useMemo(() => new Map(stakeholders.map((s) => [s.id, s])), [stakeholders]);
  const needsByStakeholder = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const n of spec.needs ?? []) {
      for (const sid of new Set(n.stakeholder_ids ?? [])) out.set(sid, [...(out.get(sid) ?? []), n.id]);
    }
    return out;
  }, [spec]);
  const scenariosByActor = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const s of scenarios) {
      for (const aid of new Set(s.actor_ids ?? [])) out.set(aid, [...(out.get(aid) ?? []), s.id]);
    }
    return out;
  }, [scenarios]);
  const needIds = useMemo(() => new Set((spec.needs ?? []).map((n) => n.id)), [spec]);

  const toggle = (id: string) => {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpanded(next);
  };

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
  const noSourceChip = <StatusChip tone="warning" icon={CircleAlert} label={t("systems.mission.noSource")} />;

  const idLinks = (ids: string[], exists: (id: string) => boolean, open: (id: string) => void, empty: string) =>
    ids.length === 0 ? (
      <span style={label}>{empty}</span>
    ) : (
      <ul style={chipList}>
        {ids.map((id) => (
          <li key={id}>
            {exists(id) ? (
              <button type="button" className={`hover:underline ${FOCUS_RING}`} style={linkStyle} onClick={() => open(id)}>
                {id}
              </button>
            ) : (
              <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)" }}>{id}</span>
            )}
          </li>
        ))}
      </ul>
    );

  const sourceCell = (source: ParamSourceJson | null | undefined) => {
    const text = sourceText(source);
    if (!text) return noSourceChip;
    return (
      <span
        title={text}
        style={{
          ...label,
          display: "block",
          maxWidth: 220,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {text}
      </span>
    );
  };

  const emptyCard = (title: string, body: string) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: "16px 0" }}>
      <p style={{ margin: 0, fontSize: 14, fontWeight: 600, lineHeight: 1.5, color: "var(--ink-primary)" }}>{title}</p>
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>{body}</p>
    </div>
  );

  // ── Tarjeta «Misión» ───────────────────────────────────────────────────────
  const missionSource = () => {
    const text = sourceText(mission?.source);
    if (!text) return noSourceChip;
    const href = safeSourceHref(mission?.source);
    const cita = href ? (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={`hover:underline ${FOCUS_RING}`}
        style={{ color: "var(--sys-link)" }}
      >
        {text}
      </a>
    ) : (
      <>{text}</>
    );
    // «Fuente: {cita}» con la cita como nodo (enlace o texto) donde la ponga la traducción.
    const [before, after = ""] = t("systems.mission.sourceLabel", { cita: "\u0000" }).split("\u0000");
    return (
      <span style={{ ...label, overflowWrap: "anywhere", maxWidth: 560, textAlign: "right" }}>
        {before}
        {cita}
        {after}
      </span>
    );
  };

  const dlRow = (key: string, value: ReactNode) => (
    <>
      <dt
        style={{
          fontSize: 12,
          fontWeight: 600,
          lineHeight: 1.4,
          letterSpacing: "0.06em",
          textTransform: "uppercase",
          color: "var(--ink-muted)",
          paddingTop: 2,
        }}
      >
        {t(`systems.mission.labels.${key}`)}
      </dt>
      <dd style={{ margin: 0, fontSize: 14, fontWeight: 400, lineHeight: 1.5, color: "var(--ink-primary)", overflowWrap: "anywhere" }}>
        {value}
      </dd>
    </>
  );
  const textList = (items: string[] | undefined, ordered: boolean) => {
    const list = (items ?? []).filter((x) => typeof x === "string" && x.trim() !== "");
    if (list.length === 0) return none;
    const style: CSSProperties = { margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 4 };
    const children = list.map((x, i) => <li key={i}>{x}</li>);
    return ordered ? <ol style={style}>{children}</ol> : <ul style={style}>{children}</ul>;
  };

  const missionCard = (
    <div ref={(el) => setRef("card:mission", el)} style={{ ...highlightStyle("card:mission", "var(--surface-1)"), borderRadius: 16 }}>
      <SysCard style={{ background: "transparent" }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
          <h2 style={h2}>{t("systems.mission.title")}</h2>
          {mission ? missionSource() : null}
        </div>
        {mission ? (
          <dl
            style={{
              display: "grid",
              gridTemplateColumns: "160px 1fr",
              columnGap: 16,
              rowGap: 12,
              margin: "16px 0 0",
            }}
          >
            {dlRow("problem", mission.problema?.trim() ? <span style={{ whiteSpace: "pre-wrap" }}>{mission.problema}</span> : none)}
            {dlRow("limits", mission.limites?.trim() ? <span style={{ whiteSpace: "pre-wrap" }}>{mission.limites}</span> : none)}
            {dlRow("objectives", textList(mission.objetivos, true))}
            {dlRow("assumptions", textList(mission.supuestos, false))}
            {dlRow("constraints", textList(mission.restricciones, false))}
          </dl>
        ) : (
          emptyCard(t("systems.mission.empty"), t("systems.mission.emptyBody"))
        )}
      </SysCard>
    </div>
  );

  // ── Tarjeta «Interesados» ──────────────────────────────────────────────────
  const activeStakeholders = stakeholders.filter((s) => s.estado !== "retirado").length;
  const interestsCell = (s: StakeholderJson) => {
    const items = (s.intereses ?? []).filter((x) => typeof x === "string" && x.trim() !== "");
    if (items.length === 0) return none;
    const shown = items.slice(0, 2);
    const rest = items.length - shown.length;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {shown.map((x, i) => (
          <span key={i}>{x}</span>
        ))}
        {rest > 0 ? (
          <Popover open={openInterests === s.id} onOpenChange={(o) => setOpenInterests(o ? s.id : null)}>
            <PopoverTrigger className={`hover:underline ${FOCUS_RING}`} style={{ ...linkStyle, fontFamily: "inherit" }}>
              {t("systems.stakeholders.more", { n: rest })}
            </PopoverTrigger>
            <PopoverContent align="start" style={{ background: "var(--surface-2)", border: "1px solid var(--sys-line)" }}>
              <ul style={{ margin: 0, paddingLeft: 16, display: "flex", flexDirection: "column", gap: 4, fontSize: 14 }}>
                {items.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </PopoverContent>
          </Popover>
        ) : null}
      </div>
    );
  };

  const stakeholdersCard = (
    <div ref={(el) => setRef("card:stakeholders", el)} style={{ ...highlightStyle("card:stakeholders", "var(--surface-1)"), borderRadius: 16 }}>
      <SysCard padding={0} style={{ background: "transparent" }}>
        <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 12 }}>
            <h2 style={h2}>{t("systems.stakeholders.title")}</h2>
            <span style={label}>{t("systems.stakeholders.count", { n: activeStakeholders })}</span>
          </div>
          <p style={{ ...label, margin: 0 }}>{t("systems.stakeholders.hint")}</p>
          {stakeholders.length === 0 ? emptyCard(t("systems.stakeholders.empty"), t("systems.stakeholders.emptyBody")) : null}
        </div>
        {stakeholders.length > 0 ? (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", minWidth: 880, borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={th}>{t("systems.stakeholders.cols.id")}</th>
                  <th style={th}>{t("systems.stakeholders.cols.stakeholder")}</th>
                  <th style={th}>{t("systems.stakeholders.cols.interests")}</th>
                  <th style={th}>{t("systems.stakeholders.cols.priority")}</th>
                  <th style={th}>{t("systems.stakeholders.cols.needs")}</th>
                  <th style={th}>{t("systems.stakeholders.cols.scenarios")}</th>
                  <th style={th}>{t("systems.stakeholders.cols.source")}</th>
                  <th style={th}>{t("systems.stakeholders.cols.status")}</th>
                </tr>
              </thead>
              <tbody>
                {stakeholders.map((s) => {
                  const retired = s.estado === "retirado";
                  const key = `stk:${s.id}`;
                  return (
                    <tr
                      key={s.id}
                      ref={(el) => setRef(key, el)}
                      className={retired ? "opacity-60" : undefined}
                      style={highlightStyle(key)}
                    >
                      <td style={{ ...td, fontFamily: MONO, whiteSpace: "nowrap" }}>{s.id}</td>
                      <td style={td}>
                        <div style={{ fontWeight: 600 }}>{s.nombre}</div>
                        {s.rol ? <div style={dim}>{s.rol}</div> : null}
                      </td>
                      <td style={td}>{interestsCell(s)}</td>
                      <td style={td}>{prioridadText(s.prioridad, t) ?? none}</td>
                      <td style={td}>
                        {idLinks(
                          needsByStakeholder.get(s.id) ?? [],
                          (id) => needIds.has(id),
                          onOpenNeed,
                          t("systems.stakeholders.noNeeds"),
                        )}
                      </td>
                      <td style={td}>
                        {idLinks(
                          scenariosByActor.get(s.id) ?? [],
                          () => true,
                          onOpenScenario,
                          t("systems.stakeholders.noScenarios"),
                        )}
                      </td>
                      <td style={td}>{sourceCell(s.source)}</td>
                      <td style={td}>
                        <StatusChip
                          tone="neutral"
                          icon={retired ? CircleMinus : Circle}
                          label={t(`systems.stakeholders.states.${retired ? "retirado" : "activo"}`)}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </SysCard>
    </div>
  );

  // ── Tarjeta «Escenarios ConOps» ────────────────────────────────────────────
  const actorsCell = (sc: ScenarioJson) => {
    const ids = [...new Set(sc.actor_ids ?? [])];
    if (ids.length === 0) return none;
    return (
      <ul style={{ ...chipList, flexDirection: "column" }}>
        {ids.map((id) => {
          const st = stakeholderById.get(id);
          return (
            <li key={id}>
              {st ? (
                <button
                  type="button"
                  className={`hover:underline ${FOCUS_RING}`}
                  style={{ ...linkStyle, fontFamily: "inherit", fontSize: 14, lineHeight: 1.5 }}
                  onClick={() => onOpenStakeholder(id)}
                >
                  {st.nombre || id}
                </button>
              ) : (
                <span style={{ fontSize: 12, lineHeight: 1.4 }}>
                  <span style={{ fontFamily: MONO, color: "var(--ink-muted)" }}>{id}</span>{" "}
                  <span style={{ color: "#F87171" }}>{t("systems.scenarios.missingRef")}</span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    );
  };

  const scenariosCard = (
    <div ref={(el) => setRef("card:scenarios", el)} style={{ ...highlightStyle("card:scenarios", "var(--surface-1)"), borderRadius: 16 }}>
      <SysCard padding={0} style={{ background: "transparent" }}>
        <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 12 }}>
            <h2 style={h2}>{t("systems.scenarios.title")}</h2>
            <span style={label}>
              {t("systems.scenarios.count", { n: scenarios.filter((s) => s.estado !== "retirado").length })}
            </span>
          </div>
          {scenarios.length === 0 ? emptyCard(t("systems.scenarios.empty"), t("systems.scenarios.emptyBody")) : null}
        </div>
        {scenarios.length > 0 ? (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", minWidth: 880, borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={{ ...th, width: 52 }}>
                    <span className="sr-only">{t("systems.scenarios.cols.steps")}</span>
                  </th>
                  <th style={th}>{t("systems.stakeholders.cols.id")}</th>
                  <th style={th}>{t("systems.scenarios.cols.scenario")}</th>
                  <th style={th}>{t("systems.scenarios.cols.actors")}</th>
                  <th style={th}>{t("systems.scenarios.cols.needs")}</th>
                  <th style={th}>{t("systems.scenarios.cols.steps")}</th>
                  <th style={th}>{t("systems.scenarios.cols.status")}</th>
                  <th style={th}>{t("systems.scenarios.cols.source")}</th>
                </tr>
              </thead>
              <tbody>
                {scenarios.map((sc) => {
                  const open = expanded.has(sc.id);
                  const key = `scn:${sc.id}`;
                  const detailId = `${uid}-scn-${sc.id}`;
                  const pasos = (sc.pasos ?? []).filter((p) => typeof p === "string" && p.trim() !== "");
                  const retired = sc.estado === "retirado";
                  return (
                    <Fragment key={sc.id}>
                    <tr
                      ref={(el) => setRef(key, el)}
                      className={retired ? "opacity-60" : undefined}
                      style={highlightStyle(key)}
                    >
                      <td style={{ ...td, padding: "4px 8px", verticalAlign: "middle" }}>
                        <button
                          type="button"
                          aria-expanded={open}
                          aria-controls={detailId}
                          aria-label={`${sc.id} · ${sc.nombre}`}
                          onClick={() => toggle(sc.id)}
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
                      </td>
                      <td style={{ ...td, fontFamily: MONO, whiteSpace: "nowrap" }}>{sc.id}</td>
                      <td style={{ ...td, fontWeight: 600 }}>{sc.nombre}</td>
                      <td style={td}>{actorsCell(sc)}</td>
                      <td style={td}>
                        {idLinks(
                          [...new Set(sc.need_ids ?? [])],
                          (id) => needIds.has(id),
                          onOpenNeed,
                          t("systems.stakeholders.noNeeds"),
                        )}
                      </td>
                      <td style={{ ...td, whiteSpace: "nowrap" }}>{t("systems.scenarios.nSteps", { n: pasos.length })}</td>
                      <td style={td}>
                        <EstadoChip estado={sc.estado} />
                      </td>
                      <td style={td}>{sourceCell(sc.source)}</td>
                    </tr>
                    {open ? (
                      <tr id={detailId}>
                        <td colSpan={8} style={{ ...td, background: "var(--surface-2)", padding: "12px 16px 12px 68px" }}>
                          {sc.descripcion ? (
                            <p style={{ margin: "0 0 8px", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{sc.descripcion}</p>
                          ) : null}
                          {pasos.length > 0 ? (
                            <ol style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 4 }}>
                              {pasos.map((p, i) => (
                                <li key={i} style={{ overflowWrap: "anywhere" }}>
                                  {p}
                                </li>
                              ))}
                            </ol>
                          ) : sc.descripcion ? null : (
                            none
                          )}
                        </td>
                      </tr>
                    ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </SysCard>
    </div>
  );

  // ── Aviso de metadatos heredados (D-418) ───────────────────────────────────
  const legacyId = `${uid}-legacy`;
  const meta = spec.metadatos ?? {};
  const legacyBlock =
    legacy.length > 0 ? (
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <Notice tone="warn">{t("systems.mission.legacy")}</Notice>
        <button
          type="button"
          aria-expanded={legacyOpen}
          aria-controls={legacyId}
          onClick={() => setLegacyOpen((o) => !o)}
          className={`hover:underline ${FOCUS_RING}`}
          style={{ ...linkStyle, fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: 4, alignSelf: "flex-start" }}
        >
          {legacyOpen ? (
            <ChevronDown size={16} strokeWidth={1.5} aria-hidden />
          ) : (
            <ChevronRight size={16} strokeWidth={1.5} aria-hidden />
          )}
          {t("systems.mission.legacyShow", { n: legacy.length })}
        </button>
        {legacyOpen ? (
          <div id={legacyId} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {legacy.map((k) => {
              const value = meta[k];
              const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
              return (
                <div key={k} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span style={{ fontFamily: MONO, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>{`metadatos.${k}`}</span>
                  <div
                    style={{
                      fontSize: 14,
                      fontWeight: 400,
                      lineHeight: 1.5,
                      color: "var(--ink-primary)",
                      whiteSpace: "pre-wrap",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {text}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    ) : null;

  return (
    <div style={{ maxWidth: 1240, display: "flex", flexDirection: "column", gap: 20 }}>
      {legacyBlock}
      {missionCard}
      {stakeholdersCard}
      {scenariosCard}
    </div>
  );
}
