"use client";

// Pestaña «Comportamiento» (Pantalla 5) del espacio de trabajo (fase 23, SYS-56, SYS-58, D-465..D-472).
// Sólo en baselines 2.0 y de sólo lectura: la autoría de modos y transiciones vive en el paso 5 del
// formulario.
//
// - Carga `GET /api/systems/{name}/{version}/behavior` con la misma máquina de estados y «Reintentar»
//   que Arquitectura; en 1.0/1.1 el servidor devuelve `comportamiento: null` y su `mensaje`.
// - Arriba, la máquina de estados navegable (`StateMachineCanvas`) con su leyenda y una lista de modos
//   como botones (alternativa de teclado al lienzo). Al lado, el inspector del modo seleccionado (por
//   defecto, el inicial): punto de operación y magnitudes con su cita, funciones activas (explícitas,
//   heredadas o globales, D-471; aviso `funcion_activa_sin_componente`), requisitos efectivos
//   (explícitos o globales, D-469), transiciones que entran y salen, escenarios que lo pasan con sus
//   hitos ordenados y el estado de cada tramo (D-466, D-467), riesgos ligados y veredicto del modo en
//   la última campaña multipunto con su origen heredado si lo tiene (D-475..D-480).
// - Todo texto del servidor o de la spec se pinta como texto de React, nunca como HTML (T-23-20).

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Circle, CircleAlert, CircleCheck, CircleX, type LucideIcon } from "lucide-react";
import { useT } from "@/lib/i18n";
import { getSystemBehavior } from "@/lib/systems";
import { multipointVerdictTone, type MultipointVerdictTone } from "@/lib/systemsModel";
import type {
  BehaviorLegEstado,
  BehaviorModeView,
  BehaviorView,
  BehaviorViewResponse,
  SystemSpecJson,
} from "@/lib/systemsTypes";
import { Skeleton } from "@/components/ui/skeleton";
import { StateMachineCanvas, modeVerdict } from "./StateMachineCanvas";
import { FOCUS_RING, StatusChip, SysButton, SysCard, TONES, type Tone } from "./ui";

const MONO = "var(--quasar-font-mono)";

export interface BehaviorPanelProps {
  name: string;
  version: string;
  spec: SystemSpecJson;
}

type BehaviorLoad = { status: "loading" } | { status: "error" } | { status: "ready"; data: BehaviorViewResponse };

const TONE_ICON: Record<MultipointVerdictTone, LucideIcon> = {
  success: CircleCheck,
  error: CircleX,
  warning: CircleAlert,
  neutral: Circle,
};

const LEG_TONE: Record<BehaviorLegEstado, { tone: Tone; key: string }> = {
  ok: { tone: "success", key: "systems.behavior.inspector.legOk" },
  sin_camino: { tone: "error", key: "systems.behavior.inspector.legNoPath" },
  no_evaluable: { tone: "warning", key: "systems.behavior.inspector.legNotEvaluable" },
};

// ── Lectura defensiva del resumen multipunto (forma de 23-03; tipado abierto) ─────────────────

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

interface ModeCampaignInfo {
  motivo: string | null;
  causa: string | null;
  origenCampaign: string | null;
  origenBaseline: string | null;
}

/** Fila del modo en `campana_multipunto.modos` (lista) y su causa pendiente, si las hay. */
function modeCampaignInfo(summary: unknown, modeId: string): ModeCampaignInfo | null {
  if (!isObj(summary)) return null;
  const rows = Array.isArray(summary.modos) ? summary.modos : [];
  const row = rows.find((r): r is Obj => isObj(r) && r.mode_id === modeId) ?? null;
  const causas = isObj(summary.causas_pendientes) ? summary.causas_pendientes : null;
  const causa = causas ? str(causas[modeId]) : null;
  if (!row && !causa) return null;
  const origen = row && isObj(row.origen) ? row.origen : null;
  const baseline = origen && isObj(origen.baseline) ? origen.baseline : null;
  const bName = baseline ? str(baseline.name) : null;
  const bVersion = baseline ? str(baseline.version) : null;
  return {
    motivo: row ? str(row.motivo) : null,
    causa,
    origenCampaign: origen ? str(origen.multipoint_id) : null,
    origenBaseline: bName ? (bVersion ? `${bName}@${bVersion}` : bName) : null,
  };
}

/** Texto plano de un valor del punto de operación (número finito o texto). */
function pointText(v: unknown): string {
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "—";
  return typeof v === "string" ? v : JSON.stringify(v ?? null);
}

// ── Piezas del inspector ─────────────────────────────────────────────────────

const H3: CSSProperties = { margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" };
const H4: CSSProperties = { margin: 0, fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };
const HINT: CSSProperties = { margin: 0, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" };
const LIST: CSSProperties = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 };

function Chip({ tone, children, title }: { tone: Tone; children: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      style={{
        flexShrink: 0,
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        fontSize: 11,
        lineHeight: "16px",
        padding: "0 6px",
        borderRadius: 999,
        color: TONES[tone].text,
        background: TONES[tone].chipBg,
      }}
    >
      {children}
    </span>
  );
}

function Section({ title, children, empty }: { title: string; children: ReactNode; empty: boolean }) {
  const t = useT();
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <h4 style={H4}>{title}</h4>
      {empty ? <p style={HINT}>{t("systems.behavior.inspector.none")}</p> : children}
    </section>
  );
}

function ModeInspector({
  mode,
  view,
  spec,
}: {
  mode: BehaviorModeView;
  view: BehaviorView;
  spec: SystemSpecJson;
}) {
  const t = useT();
  const reqText = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of spec.requirements ?? []) if (!m.has(r.id)) m.set(r.id, typeof r.texto === "string" ? r.texto : "");
    return m;
  }, [spec]);
  const scenarioName = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of spec.scenarios ?? []) if (!m.has(s.id)) m.set(s.id, typeof s.nombre === "string" ? s.nombre : "");
    return m;
  }, [spec]);
  const riskText = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of Array.isArray(spec.risks) ? spec.risks : []) {
      if (isObj(r) && typeof r.id === "string" && !m.has(r.id)) m.set(r.id, typeof r.descripcion === "string" ? r.descripcion : "");
    }
    return m;
  }, [spec]);
  const modeName = useMemo(() => new Map(view.modos.map((m) => [m.id, m.nombre])), [view]);

  const verdict = modeVerdict(mode.veredicto_modo);
  const info = modeCampaignInfo(view.campana_multipunto, mode.id);
  const verdictTone = verdict ? multipointVerdictTone(verdict, false) : null;
  const pointEntries = Object.entries(mode.punto_operacion ?? {});
  const magnitudes = mode.magnitudes ?? [];
  const transitions = view.transiciones.filter((tr) => tr.from_mode === mode.id || tr.to_mode === mode.id);
  const legs = view.escenarios_tramos.filter((s) => mode.escenarios.includes(s.scenario_id));
  const label = (id: string) => {
    const n = modeName.get(id);
    return n ? `${id} · ${n}` : id;
  };

  const functionOrigin = {
    explicito: { tone: "info" as Tone, key: "systems.behavior.inspector.functionExplicit" },
    heredada: { tone: "neutral" as Tone, key: "systems.behavior.inspector.functionInherited" },
    global: { tone: "neutral" as Tone, key: "systems.behavior.inspector.functionGlobal" },
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)" }}>{mode.id}</span>
          {mode.inicial ? <Chip tone="info">{t("systems.behavior.initialBadge")}</Chip> : null}
          {mode.obligatorio_campana ? <Chip tone="neutral">{t("systems.behavior.mandatoryBadge")}</Chip> : null}
          {view.modos_inalcanzables.includes(mode.id) ? (
            <Chip tone="warning">{t("systems.behavior.unreachableBadge")}</Chip>
          ) : null}
          {mode.estado ? <Chip tone="neutral">{t(`systems.states.${mode.estado}`)}</Chip> : null}
        </div>
        <h3 style={H3}>{mode.nombre || mode.id}</h3>
        {mode.descripcion ? <p style={{ ...HINT, fontSize: 14, color: "var(--ink-primary)" }}>{mode.descripcion}</p> : null}
      </div>

      <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <h4 style={H4}>{t("systems.behavior.inspector.verdict")}</h4>
        {verdict && verdictTone ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
            <StatusChip tone={verdictTone} icon={TONE_ICON[verdictTone]} label={t(`systems.multipoint.verdict.${verdict}`)} />
            {info?.motivo ? <p style={HINT}>{info.motivo}</p> : null}
            {info?.causa ? <p style={HINT}>{info.causa}</p> : null}
            {info?.origenCampaign ? (
              <p style={HINT}>
                {t("systems.behavior.inspector.inheritedFrom", {
                  campaign: info.origenCampaign,
                  baseline: info.origenBaseline ?? "—",
                })}
              </p>
            ) : null}
          </div>
        ) : (
          <p style={HINT}>{t("systems.behavior.inspector.noVerdict")}</p>
        )}
      </section>

      <Section title={t("systems.behavior.inspector.operatingPoint")} empty={pointEntries.length === 0}>
        <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "auto 1fr", columnGap: 12, rowGap: 4, fontSize: 13 }}>
          {pointEntries.map(([k, v]) => (
            <div key={k} style={{ display: "contents" }}>
              <dt style={{ fontFamily: MONO, color: "var(--ink-muted)" }}>{k}</dt>
              <dd style={{ margin: 0, fontFamily: MONO, color: "var(--ink-primary)" }}>{pointText(v)}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section title={t("systems.behavior.inspector.magnitudes")} empty={magnitudes.length === 0}>
        <ul style={LIST}>
          {magnitudes.map((q, i) => (
            <li key={`${q.nombre}-${i}`} style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 13 }}>
              <span style={{ fontFamily: MONO, color: "var(--ink-primary)" }}>
                {`${q.nombre} = ${pointText(q.valor)} ${q.unidad ?? ""}`.trim()}
              </span>
              {q.source && typeof q.source.cita === "string" && q.source.cita.trim() !== "" ? (
                <span style={HINT}>{q.source.cita}</span>
              ) : null}
            </li>
          ))}
        </ul>
      </Section>

      <Section title={t("systems.behavior.inspector.functions")} empty={mode.funciones_activas.length === 0}>
        <ul style={LIST}>
          {mode.funciones_activas.map((fn) => {
            const o = functionOrigin[fn.origen] ?? functionOrigin.global;
            return (
              <li key={fn.id} style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", fontSize: 13 }}>
                <span style={{ fontFamily: MONO, color: "var(--ink-muted)" }}>{fn.id}</span>
                <span style={{ color: "var(--ink-primary)" }}>{fn.nombre}</span>
                <Chip tone={o.tone}>{t(o.key)}</Chip>
                {fn.sin_componente ? (
                  <Chip tone="warning" title={t("systems.rules.funcion_activa_sin_componente")}>
                    <CircleAlert size={11} aria-hidden="true" />
                    {t("systems.behavior.inspector.withoutComponent")}
                  </Chip>
                ) : null}
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title={t("systems.behavior.inspector.requirements")} empty={mode.requisitos_aplicables.length === 0}>
        <ul style={LIST}>
          {mode.requisitos_aplicables.map((r) => (
            <li key={r.id} style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 13 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <span style={{ fontFamily: MONO, color: "var(--ink-primary)" }}>{r.id}</span>
                <Chip tone={r.origen === "explicito" ? "info" : "neutral"}>
                  {t(
                    r.origen === "explicito"
                      ? "systems.behavior.inspector.requirementExplicit"
                      : "systems.behavior.inspector.requirementGlobal",
                  )}
                </Chip>
                {r.cuantitativo ? <Chip tone="neutral">{t("systems.behavior.inspector.quantitative")}</Chip> : null}
              </div>
              {reqText.get(r.id) ? <span style={HINT}>{reqText.get(r.id)}</span> : null}
            </li>
          ))}
        </ul>
      </Section>

      <Section title={t("systems.behavior.inspector.transitions")} empty={transitions.length === 0}>
        <ul style={LIST}>
          {transitions.map((tr, i) => {
            const trigger = (tr.trigger ?? "").trim();
            const guard = (tr.guard ?? "").trim();
            return (
              <li key={`${tr.id}-${i}`} style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 13 }}>
                <span style={{ color: tr.activa ? "var(--ink-primary)" : "var(--ink-muted)" }}>
                  <span style={{ fontFamily: MONO }}>{tr.id}</span>
                  {`  ${label(tr.from_mode)} → ${label(tr.to_mode)}`}
                </span>
                <span style={{ ...HINT, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  {trigger !== "" ? (
                    <span>{`${t("systems.behavior.inspector.trigger")}: ${trigger}`}</span>
                  ) : tr.activa ? (
                    <Chip tone="warning">
                      <CircleAlert size={11} aria-hidden="true" />
                      {t("systems.form.modes.triggerHint")}
                    </Chip>
                  ) : null}
                  {guard !== "" ? (
                    <span style={{ fontFamily: MONO }}>{`${t("systems.behavior.inspector.guard")}: [${guard}]`}</span>
                  ) : null}
                  {!tr.activa ? <Chip tone="neutral">{t("systems.behavior.legend.inactiveTransition")}</Chip> : null}
                </span>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title={t("systems.behavior.inspector.scenarios")} empty={mode.escenarios.length === 0}>
        <ul style={{ ...LIST, gap: 10 }}>
          {mode.escenarios.map((sid) => {
            const leg = legs.find((l) => l.scenario_id === sid);
            return (
              <li key={sid} style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
                <span>
                  <span style={{ fontFamily: MONO, color: "var(--ink-muted)" }}>{sid}</span>
                  {scenarioName.get(sid) ? <span style={{ color: "var(--ink-primary)" }}>{` ${scenarioName.get(sid)}`}</span> : null}
                </span>
                {leg ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <span style={HINT}>{t("systems.behavior.inspector.waypoints")}</span>
                    <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4 }}>
                      {leg.mode_ids.map((mid, i) => (
                        <li key={i} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                          {i > 0 ? (
                            (() => {
                              const tramo = leg.tramos[i - 1];
                              const lt = tramo ? LEG_TONE[tramo.estado] : null;
                              return lt ? (
                                <span title={t(lt.key)} style={{ color: TONES[lt.tone].text, fontSize: 12 }}>
                                  <span aria-hidden="true">→</span>
                                  <span className="sr-only">{t(lt.key)}</span>
                                </span>
                              ) : (
                                <span aria-hidden="true" style={{ color: "var(--ink-muted)" }}>
                                  →
                                </span>
                              );
                            })()
                          ) : null}
                          <span
                            style={{
                              fontFamily: MONO,
                              fontSize: 12,
                              padding: "0 6px",
                              borderRadius: 6,
                              color: mid === mode.id ? TONES.info.text : "var(--ink-primary)",
                              background: mid === mode.id ? TONES.info.chipBg : "var(--surface-3)",
                            }}
                          >
                            {mid}
                          </span>
                        </li>
                      ))}
                    </ol>
                    {leg.tramos.some((tr) => tr.estado !== "ok") ? (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                        {leg.tramos
                          .map((tr, i) => ({ tr, i }))
                          .filter(({ tr }) => tr.estado !== "ok")
                          .map(({ tr, i }) => (
                            <Chip key={i} tone={LEG_TONE[tr.estado]?.tone ?? "neutral"}>
                              {`${tr.desde} → ${tr.hasta}: ${t(LEG_TONE[tr.estado]?.key ?? "systems.behavior.inspector.legNotEvaluable")}`}
                            </Chip>
                          ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title={t("systems.behavior.inspector.risks")} empty={mode.riesgos.length === 0}>
        <ul style={LIST}>
          {mode.riesgos.map((rid) => (
            <li key={rid} style={{ display: "flex", gap: 6, fontSize: 13, flexWrap: "wrap" }}>
              <span style={{ fontFamily: MONO, color: "var(--ink-primary)" }}>{rid}</span>
              {riskText.get(rid) ? <span style={{ color: "var(--ink-muted)" }}>{riskText.get(rid)}</span> : null}
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

// ── Leyenda ──────────────────────────────────────────────────────────────────

function Legend() {
  const t = useT();
  const item = (swatch: ReactNode, text: string) => (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      {swatch}
      <span>{text}</span>
    </span>
  );
  const box = (border: string): ReactNode => (
    <span aria-hidden="true" style={{ width: 14, height: 10, borderRadius: 3, border, background: "var(--surface-2)" }} />
  );
  const line = (stroke: string, dashed: boolean): ReactNode => (
    <span aria-hidden="true" style={{ width: 18, height: 0, borderTop: `2px ${dashed ? "dashed" : "solid"} ${stroke}` }} />
  );
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 16, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
      {item(box(`1px solid ${TONES.info.text}`), t("systems.behavior.legend.initial"))}
      {item(<Chip tone="neutral">{t("systems.behavior.mandatoryBadge")}</Chip>, t("systems.behavior.legend.mandatory"))}
      {item(box(`1px dashed ${TONES.warning.text}`), t("systems.behavior.legend.unreachable"))}
      {item(line("#3AA0FF", false), t("systems.behavior.legend.activeTransition"))}
      {item(line("#78909C", true), t("systems.behavior.legend.inactiveTransition"))}
    </div>
  );
}

// ── Panel ────────────────────────────────────────────────────────────────────

export function BehaviorPanel({ name, version, spec }: BehaviorPanelProps) {
  const t = useT();
  const [load, setLoad] = useState<BehaviorLoad>({ status: "loading" });
  const [tick, setTick] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Comportamiento de la versión publicada. El «loading» lo pone «Reintentar», no el efecto.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let next: BehaviorLoad;
      try {
        const data = await getSystemBehavior(name, version);
        next = data ? { status: "ready", data } : { status: "error" };
      } catch {
        next = { status: "error" };
      }
      if (!cancelled) setLoad(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [name, version, tick]);

  const retry = () => {
    setLoad({ status: "loading" });
    setTick((n) => n + 1);
  };

  const view = load.status === "ready" ? load.data.comportamiento : null;
  const unreachable = useMemo(() => new Set(view?.modos_inalcanzables ?? []), [view]);

  if (load.status === "loading") {
    return (
      <div aria-busy style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <Skeleton style={{ height: 56, borderRadius: 16 }} />
        <Skeleton style={{ height: 440, borderRadius: 16 }} />
      </div>
    );
  }

  if (load.status === "error") {
    return (
      <SysCard>
        <p style={{ margin: "0 0 16px", fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)" }}>
          {t("systems.behavior.loadFailed", { v: version })}
        </p>
        <SysButton variant="secondary" onClick={retry}>
          {t("systems.common.retry")}
        </SysButton>
      </SysCard>
    );
  }

  if (!view) {
    return (
      <SysCard>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
          {load.data.mensaje || t("systems.behavior.not20")}
        </p>
      </SysCard>
    );
  }

  if (view.modos.length === 0) {
    return (
      <SysCard>
        <p style={{ margin: "0 0 4px", fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)" }}>{t("systems.behavior.empty")}</p>
        <p style={HINT}>{t("systems.behavior.emptyHint")}</p>
      </SysCard>
    );
  }

  // Selección derivada: la elegida si sigue existiendo; si no, el modo inicial o el primero.
  const known = (id: string | null) => id !== null && view.modos.some((m) => m.id === id);
  const currentId = known(selectedId) ? selectedId : known(view.modo_inicial) ? view.modo_inicial : view.modos[0].id;
  const selected = view.modos.find((m) => m.id === currentId) ?? null;

  const summary = isObj(view.campana_multipunto) ? view.campana_multipunto : null;
  const globalVerdict = summary ? str(summary.veredicto_global) : null;
  const globalTone = globalVerdict ? multipointVerdictTone(globalVerdict, summary?.cobertura_parcial === true) : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <SysCard>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <h2 style={{ ...H3, fontSize: 18 }}>{t("systems.behavior.title")}</h2>
            {view.modo_inicial === null ? (
              <StatusChip tone="warning" icon={CircleAlert} label={t("systems.behavior.noInitial")} />
            ) : null}
            {globalVerdict && globalTone && modeVerdict(globalVerdict) ? (
              <StatusChip
                tone={globalTone}
                icon={TONE_ICON[globalTone]}
                title={t("systems.multipoint.title")}
                label={`${t("systems.multipoint.title")}: ${t(`systems.multipoint.verdict.${globalVerdict}`)}`}
              />
            ) : null}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: "2 1 520px", minWidth: 0 }}>
              <h3 style={H4}>{t("systems.behavior.stateMachine")}</h3>
              <StateMachineCanvas
                modes={view.modos}
                transitions={view.transiciones}
                selectedModeId={currentId}
                onSelectMode={setSelectedId}
                unreachableIds={unreachable}
              />
              <Legend />
              <div role="group" aria-label={t("systems.sections.modes")} style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {view.modos.map((m) => {
                  const active = m.id === currentId;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedId(m.id)}
                      className={FOCUS_RING}
                      style={{
                        minHeight: 28,
                        padding: "2px 10px",
                        borderRadius: 999,
                        border: active ? "1px solid #3AA0FF" : "1px solid var(--sys-control-border, #2C3746)",
                        background: active ? "rgba(58,160,255,0.14)" : "var(--surface-2)",
                        color: "var(--ink-primary)",
                        fontSize: 12,
                        cursor: "pointer",
                      }}
                    >
                      <span style={{ fontFamily: MONO }}>{m.id}</span>
                      {m.nombre ? ` · ${m.nombre}` : null}
                    </button>
                  );
                })}
              </div>
            </div>
            <div
              style={{
                flex: "1 1 320px",
                minWidth: 0,
                padding: 16,
                borderRadius: 12,
                border: "1px solid var(--sys-line, #2A3442)",
                background: "var(--surface-1, #0D1219)",
              }}
            >
              {selected ? <ModeInspector mode={selected} view={view} spec={spec} /> : <p style={HINT}>{t("systems.behavior.selectMode")}</p>}
            </div>
          </div>
        </div>
      </SysCard>
    </div>
  );
}
