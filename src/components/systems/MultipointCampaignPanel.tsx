"use client";

// Campaña multipunto de una baseline 2.0 con modos (fase 23, SYS-57, D-473..D-480).
//
// - Asistente en dos pasos con la revisión separada, como `CampaignLaunchWizard`:
//   1. Configuración: topes y semilla comunes (en blanco = el valor por defecto del servidor) y, plegadas,
//      sobrescrituras por modo de los valores iniciales (`por_modo[mode_id].valores_iniciales`).
//   2. Revisión del plan del servidor: qué modo se ejecuta, se hereda (con su origen y el veredicto
//      heredado, también «No cumple», D-477/D-478/D-480) o se reintenta (con la causa del intento anterior,
//      D-479), el coste por modo y el total ANTES de lanzar, la deriva a aceptar y el hash del plan.
//   Lo que corre es lo que se revisó: se reenvía la MISMA petición con su `plan_hash` y la deriva aceptada;
//   cualquier cambio en el paso 1 descarta el plan y un 409 `plan_obsoleto` pide revisar de nuevo.
// - Monitor por campaña montado con `key = multipoint_id`: sondeo con `setTimeout` recursivo SÓLO mientras
//   el estado es `en_cola` o `en_marcha`, con la vista activa y la pestaña visible; se limpia al desmontar y
//   se detiene en cuanto llega un estado terminal (T-23-23). Un 404/409 de estado detiene el sondeo; un fallo
//   de red conserva el último dato y reintenta con retroceso.
// - Veredicto global «Cumple»/«No cumple»/«No evaluable» con `multipointVerdictTone` (un «Cumple» con
//   cobertura parcial nunca es verde), aviso de cobertura parcial con requisitos incumplidos y modos
//   pendientes con su causa (D-475, D-476) y una fila por modo con lo conservado tras un fallo (D-473/D-474).
// - Todo el texto del servidor va como nodos de texto de React (escapado); nada de HTML crudo.

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Circle, CircleCheck, CircleX, Contrast } from "lucide-react";
import { useLocale, useT } from "@/lib/i18n";
import {
  cancelMultipointCampaign,
  getMultipointCampaign,
  launchMultipointCampaign,
  listMultipointCampaigns,
  planMultipointCampaign,
  verifyMultipointCampaign,
  type MonitorRead,
} from "@/lib/systems";
import { formatNumber, isSpec20, multipointVerdictTone, ruleCopyKey, truncHash } from "@/lib/systemsModel";
import type {
  Finding,
  MultipointCampaignPlan,
  MultipointCampaignRequest,
  MultipointCampaignStatus,
  MultipointModeOverride,
  MultipointVerdict,
  SystemSpecJson,
} from "@/lib/systemsTypes";
import { Notice } from "@/components/phy/ui";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SYS_SELECT_STYLE } from "./GateRail";
import { CampaignPreflight } from "./CampaignPreflight";
import { FOCUS_RING, StatusChip, SysButton, SysCard, TONES, type Tone } from "./ui";

/** Cadencia del sondeo (la de `CampaignsPanel`; local para no importar en círculo). */
const POLL_MS = 2000;
const MAX_BACKOFF_MS = 30000;
const MAX_ITERACIONES = 100;
const MAX_CORRIDAS = 1000;
const MAX_SEMILLA = 2 ** 31 - 1;

const MONO = "var(--quasar-font-mono)";
const ERROR_TEXT = "#F87171";

type Translate = ReturnType<typeof useT>;
type Locale = "es" | "en";

const ACTIVE_STATES = new Set(["en_cola", "en_marcha"]);
const VERDICTS = new Set(["cumple", "no_cumple", "no_evaluable"]);
const ACTIONS = new Set(["ejecutar", "heredar", "reintentar"]);

/** ¿Sigue viva la campaña? Sólo `en_cola`/`en_marcha`; `interrumpida`, `error`… son terminales. */
export function isActiveMultipoint(estado: unknown): boolean {
  return typeof estado === "string" && ACTIVE_STATES.has(estado);
}

/** Baseline 2.0 con al menos un modo no retirado: la que tiene campaña multipunto (D-473). */
export function hasActiveModes(spec: SystemSpecJson | null | undefined): boolean {
  if (!spec || !isSpec20(spec) || !Array.isArray(spec.modes)) return false;
  return spec.modes.some((m) => m && typeof m.id === "string" && m.estado !== "retirado");
}

// ── Lectura defensiva (el contrato real de 23-04 difiere en detalles de los tipos de 23-07) ─────────

function rec(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : [];
}

function verdictOf(v: unknown): MultipointVerdict | null {
  return typeof v === "string" && VERDICTS.has(v) ? (v as MultipointVerdict) : null;
}

function verdictLabel(t: Translate, v: unknown): string {
  const known = verdictOf(v);
  return known ? t(`systems.multipoint.verdict.${known}`) : str(v) || "—";
}

function actionLabel(t: Translate, accion: unknown): string {
  const a = str(accion);
  return ACTIONS.has(a) ? t(`systems.multipoint.actions.${a}`) : a || "—";
}

function baselineText(v: unknown): string {
  const b = rec(v);
  if (!b) return "—";
  return `${str(b.name) || "—"}@${str(b.version) || "—"}`;
}

/** Texto de un hallazgo: el de la regla si tiene clave, si no el mensaje del servidor y su código. */
function findingText(t: Translate, f: unknown): string {
  const r = rec(f);
  if (!r) return "—";
  const regla = str(r.regla);
  const key = ruleCopyKey(regla);
  const mode = str(r.mode_id);
  const body = key ? t(key) : str(r.mensaje) || regla || "—";
  const code = regla && !key ? ` (${regla})` : "";
  return `${mode ? `${mode}: ` : ""}${body}${code}`;
}

function campaignStateLabel(t: Translate, estado: unknown, resumen: unknown): string {
  switch (estado) {
    case "en_cola":
    case "en_marcha":
      return t("systems.camp.states.inProgress");
    case "cancelada":
      return t("systems.camp.states.cancelled");
    case "error":
      return t("systems.camp.states.error");
    case "interrumpida":
      return t("systems.camp.states.interrupted");
    case "completada": {
      const v = verdictOf(rec(resumen)?.veredicto_global);
      return v ? t(`systems.multipoint.verdict.${v}`) : "completada";
    }
    default:
      return str(estado) || "—";
  }
}

const MODE_VISUAL: Record<MultipointVerdict, { icon: typeof Circle; tone: Tone }> = {
  cumple: { icon: CircleCheck, tone: "success" },
  no_cumple: { icon: CircleX, tone: "error" },
  no_evaluable: { icon: Circle, tone: "warning" },
};

interface ListRow {
  id: string;
  estado: string;
  resumen: unknown;
}

/** Filas de `GET /multipoint-campaigns`: la lista NO trae `modos` (sólo id, estado, resumen…). */
function readListRows(rows: MultipointCampaignStatus[]): ListRow[] {
  const out: ListRow[] = [];
  for (const raw of rows) {
    const r = rec(raw);
    const id = r ? str(r.multipoint_id) : "";
    if (r && id) out.push({ id, estado: str(r.estado), resumen: r.resumen });
  }
  return out;
}

const cardTitle: CSSProperties = { margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" };
const labelText: CSSProperties = { fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };
const noteStyle: CSSProperties = { fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" };
const monoStyle: CSSProperties = { fontFamily: MONO, fontSize: 12, lineHeight: 1.5, color: "var(--ink-dim)", wordBreak: "break-word" };
const cellStyle: CSSProperties = { padding: "6px 8px", verticalAlign: "top", fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)" };
const headStyle: CSSProperties = { ...labelText, textAlign: "left", padding: "4px 8px" };

export function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={labelText}>{label}</span>
      {children}
    </div>
  );
}

export function TextList({ items }: { items: string[] }) {
  return (
    <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 2 }}>
      {items.map((s, i) => (
        <li key={`${i}-${s}`}>{s}</li>
      ))}
    </ul>
  );
}

// ── Panel ─────────────────────────────────────────────────────────────────────────────────

export interface MultipointCampaignPanelProps {
  name: string;
  version: string;
  spec: SystemSpecJson;
  /** Vista Sistemas activa en la app. */
  active: boolean;
  /** Pestaña Campañas visible. */
  visible: boolean;
  /** El monitor vio terminar una campaña: el espacio de trabajo relee y recalcula el veredicto. */
  onCampaignFinished?: (multipointId: string) => void;
}

export function MultipointCampaignPanel({ name, version, spec, active, visible, onCampaignFinished }: MultipointCampaignPanelProps) {
  const t = useT();
  // `undefined` = leyendo; `null` = no se pudo leer.
  const [list, setList] = useState<ListRow[] | null | undefined>(undefined);
  const [listKey, setListKey] = useState(0);
  const [chosen, setChosen] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardKey, setWizardKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let rows: MultipointCampaignStatus[] | null;
      try {
        rows = await listMultipointCampaigns(name, version);
      } catch {
        rows = null;
      }
      if (!cancelled) setList(rows ? readListRows(rows) : null);
    })();
    return () => {
      cancelled = true;
    };
  }, [name, version, listKey]);

  const refresh = () => setListKey((k) => k + 1);
  const rows = list ?? [];
  const selected =
    chosen && rows.some((r) => r.id === chosen)
      ? chosen
      : (rows.find((r) => isActiveMultipoint(r.estado))?.id ?? rows[0]?.id ?? null);
  const listed = rows.find((r) => r.id === selected) ?? null;

  return (
    <SysCard>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }} data-multipoint-panel="">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <h2 style={cardTitle}>{t("systems.multipoint.title")}</h2>
          {!wizardOpen ? (
            <SysButton
              variant="primary"
              size="compact"
              onClick={() => {
                setWizardKey((k) => k + 1);
                setWizardOpen(true);
              }}
            >
              {t("systems.multipoint.plan")}
            </SysButton>
          ) : null}
        </div>

        {wizardOpen ? (
          <MultipointWizard
            key={wizardKey}
            name={name}
            version={version}
            spec={spec}
            onClose={() => setWizardOpen(false)}
            onLaunched={(id) => {
              setWizardOpen(false);
              setChosen(id);
              refresh();
            }}
          />
        ) : null}

        {list === undefined ? (
          <span style={noteStyle}>{t("systems.common.loading")}</span>
        ) : list === null ? (
          <Notice tone="err">{t("systems.camp.listFailed")}</Notice>
        ) : rows.length === 0 ? (
          <span style={noteStyle}>{t("systems.multipoint.empty")}</span>
        ) : (
          <>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <span style={labelText}>{t("systems.multipoint.list")}</span>
              <select className={FOCUS_RING} style={SYS_SELECT_STYLE} value={selected ?? ""} onChange={(e) => setChosen(e.target.value)}>
                {rows.map((r) => (
                  <option key={r.id} value={r.id}>
                    {`${r.id} · ${campaignStateLabel(t, r.estado, r.resumen)}`}
                  </option>
                ))}
              </select>
            </label>
            {selected && listed ? (
              <MultipointMonitor
                key={selected}
                name={name}
                version={version}
                id={selected}
                listedEstado={listed.estado}
                active={active}
                visible={visible}
                onChanged={refresh}
                onFinished={(id) => {
                  refresh();
                  onCampaignFinished?.(id);
                }}
              />
            ) : null}
          </>
        )}
      </div>
    </SysCard>
  );
}

// ── Asistente: configurar → revisar el plan → lanzar ─────────────────────────────────────

interface Config {
  capIter: string;
  capRuns: string;
  seed: string;
  overrides: Record<string, string>;
}

interface DriftLeaf {
  node_id: string;
  hash: string;
  cambios: string[];
}

function driftLeaves(plan: MultipointCampaignPlan): DriftLeaf[] {
  const out: DriftLeaf[] = [];
  for (const raw of Array.isArray(plan.deriva) ? plan.deriva : []) {
    const d = rec(raw);
    if (d && str(d.node_id) && str(d.hash)) out.push({ node_id: str(d.node_id), hash: str(d.hash), cambios: strList(d.cambios) });
  }
  return out;
}

type FieldErrors = Partial<Record<string, string>>;

export function parseIntField(raw: string, t: Translate, min: number, max: number): { ok: true; value: number | null } | { ok: false; error: string } {
  const s = raw.trim();
  if (s === "") return { ok: true, value: null };
  const n = Number(s);
  if (!Number.isFinite(n)) return { ok: false, error: t("systems.launch.errNumber") };
  if (!Number.isInteger(n)) return { ok: false, error: t("systems.launch.errInteger") };
  if (n < min || n > max) return { ok: false, error: t("systems.launch.errRange", { min, max }) };
  return { ok: true, value: n };
}

/** «clave = valor» por línea (también «clave: valor»); valor finito. Líneas en blanco, ignoradas. */
export function parseOverrides(raw: string, t: Translate): { ok: true; value: Record<string, number> } | { ok: false; error: string } {
  const value: Record<string, number> = {};
  for (const line of raw.split(/\r?\n/)) {
    const s = line.trim();
    if (!s) continue;
    const m = /^([^=:]+)[=:](.*)$/.exec(s);
    const key = m ? m[1].trim() : "";
    const n = m ? Number(m[2].trim()) : NaN;
    if (!key || !m || m[2].trim() === "" || !Number.isFinite(n)) return { ok: false, error: `${t("systems.launch.errNumber")} · ${s}` };
    value[key] = n;
  }
  return { ok: true, value };
}

function buildRequest(cfg: Config, t: Translate): { errors: FieldErrors; req: MultipointCampaignRequest | null } {
  const errors: FieldErrors = {};
  const req: MultipointCampaignRequest = {};
  const capIter = parseIntField(cfg.capIter, t, 1, MAX_ITERACIONES);
  const capRuns = parseIntField(cfg.capRuns, t, 1, MAX_CORRIDAS);
  const seed = parseIntField(cfg.seed, t, 0, MAX_SEMILLA);
  if (!capIter.ok) errors.capIter = capIter.error;
  else if (capIter.value !== null) req.tope_iteraciones = capIter.value;
  if (!capRuns.ok) errors.capRuns = capRuns.error;
  else if (capRuns.value !== null) req.tope_corridas = capRuns.value;
  if (!seed.ok) errors.seed = seed.error;
  else if (seed.value !== null) req.semilla = seed.value;
  const porModo: Record<string, MultipointModeOverride> = {};
  for (const [mid, raw] of Object.entries(cfg.overrides)) {
    const parsed = parseOverrides(raw, t);
    if (!parsed.ok) errors[`mode:${mid}`] = parsed.error;
    else if (Object.keys(parsed.value).length > 0) porModo[mid] = { valores_iniciales: parsed.value };
  }
  if (Object.keys(porModo).length > 0) req.por_modo = porModo;
  return Object.keys(errors).length > 0 ? { errors, req: null } : { errors, req };
}

function MultipointWizard({
  name,
  version,
  spec,
  onClose,
  onLaunched,
}: {
  name: string;
  version: string;
  spec: SystemSpecJson;
  onClose: () => void;
  onLaunched: (multipointId: string) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const uid = useId();
  const modes = (Array.isArray(spec.modes) ? spec.modes : []).filter((m) => m && typeof m.id === "string" && m.estado !== "retirado");
  const [cfg, setCfg] = useState<Config>({ capIter: "", capRuns: "", seed: "", overrides: {} });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [showOverrides, setShowOverrides] = useState(false);
  const [reviewed, setReviewed] = useState<{ req: MultipointCampaignRequest; plan: MultipointCampaignPlan } | null>(null);
  const [accepted, setAccepted] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [stale, setStale] = useState(false);

  // Cualquier cambio de configuración descarta el plan revisado (lo que corre es lo que se revisó).
  const edit = (patch: Partial<Config>) => {
    setCfg((c) => ({ ...c, ...patch }));
    setReviewed(null);
    setAccepted({});
    setStale(false);
  };

  const requestPlan = async () => {
    const built = buildRequest(cfg, t);
    setErrors(built.errors);
    setProblems([]);
    setStale(false);
    if (!built.req) return;
    setBusy(true);
    try {
      const res = await planMultipointCampaign(name, version, built.req);
      if ("ok" in res) {
        setReviewed({ req: built.req, plan: res.plan });
        setAccepted({});
      } else if ("conflict" in res) {
        setProblems([findingText(t, res.conflict)]);
      } else {
        setProblems([...res.validationErrors, ...res.warnings].map((f) => findingText(t, f)));
      }
    } catch (e) {
      setProblems([e instanceof Error && e.message ? e.message : t("systems.launch.requestFailed")]);
    } finally {
      setBusy(false);
    }
  };

  const launch = async () => {
    if (!reviewed || !reviewed.plan.lanzable || typeof reviewed.plan.plan_hash !== "string" || !reviewed.plan.plan_hash) return;
    const aceptar_deriva: Record<string, string> = {};
    for (const d of driftLeaves(reviewed.plan)) if (accepted[d.node_id]) aceptar_deriva[d.node_id] = d.hash;
    setBusy(true);
    setProblems([]);
    try {
      const res = await launchMultipointCampaign(name, version, { ...reviewed.req, plan_hash: reviewed.plan.plan_hash, aceptar_deriva });
      if ("ok" in res) {
        onLaunched(res.launch.multipoint_id);
        return;
      }
      if ("conflict" in res) {
        if (res.conflict.regla === "plan_obsoleto") setStale(true);
        else setProblems([findingText(t, res.conflict)]);
      } else {
        setProblems([...res.validationErrors, ...res.warnings].map((f) => findingText(t, f)));
      }
    } catch (e) {
      setProblems([e instanceof Error && e.message ? e.message : t("systems.launch.requestFailed")]);
    } finally {
      setBusy(false);
    }
  };

  const field = (key: "capIter" | "capRuns" | "seed", label: string) => {
    const id = `${uid}-${key}`;
    return (
      <label htmlFor={id} style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 140 }}>
        <span style={labelText}>{label}</span>
        <input
          id={id}
          className={FOCUS_RING}
          style={{ ...SYS_SELECT_STYLE, fontFamily: MONO }}
          inputMode="numeric"
          value={cfg[key]}
          disabled={busy}
          aria-invalid={errors[key] ? true : undefined}
          onChange={(e) => edit({ [key]: e.target.value })}
        />
        {errors[key] ? <span style={{ fontSize: 12, color: ERROR_TEXT }}>{errors[key]}</span> : null}
      </label>
    );
  };

  const plan = reviewed?.plan ?? null;
  const drift = plan ? driftLeaves(plan) : [];
  const allAccepted = drift.every((d) => accepted[d.node_id]);
  const launchable = plan !== null && plan.lanzable === true && typeof plan.plan_hash === "string" && plan.plan_hash !== "";
  const planModes = plan && Array.isArray(plan.modos) ? plan.modos : [];
  const avisos = plan && Array.isArray(plan.avisos) ? plan.avisos.map((f) => findingText(t, f)) : [];
  const errores = plan && Array.isArray(plan.errores) ? plan.errores.map((f: Finding) => findingText(t, f)) : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: 16, borderRadius: 12, background: "var(--surface-2)" }}>
      <Section label={t("systems.multipoint.defaults")}>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          {field("capIter", t("systems.launch.capIterations"))}
          {field("capRuns", t("systems.launch.capRuns"))}
          {field("seed", t("systems.launch.seed"))}
        </div>
      </Section>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <SysButton variant="ghost" size="compact" aria-expanded={showOverrides} onClick={() => setShowOverrides((v) => !v)} style={{ alignSelf: "flex-start" }}>
          {t("systems.multipoint.overrides")}
        </SysButton>
        {showOverrides
          ? modes.map((m) => {
              const id = `${uid}-ov-${m.id}`;
              const err = errors[`mode:${m.id}`];
              return (
                <label key={m.id} htmlFor={id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span style={labelText}>
                    {m.nombre || m.id} <span style={{ fontFamily: MONO, fontWeight: 400 }}>{m.id}</span> · {t("systems.launch.initial")}
                  </span>
                  <textarea
                    id={id}
                    className={FOCUS_RING}
                    rows={2}
                    placeholder="clave = valor"
                    style={{ ...SYS_SELECT_STYLE, fontFamily: MONO, height: "auto", minHeight: 56 }}
                    value={cfg.overrides[m.id] ?? ""}
                    disabled={busy}
                    aria-invalid={err ? true : undefined}
                    onChange={(e) => edit({ overrides: { ...cfg.overrides, [m.id]: e.target.value } })}
                  />
                  {err ? <span style={{ fontSize: 12, color: ERROR_TEXT }}>{err}</span> : null}
                </label>
              );
            })
          : null}
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <SysButton variant={plan ? "secondary" : "primary"} size="compact" loading={busy && !plan} disabled={busy} onClick={() => void requestPlan()}>
          {plan ? t("systems.multipoint.replan") : t("systems.multipoint.plan")}
        </SysButton>
        <SysButton variant="ghost" size="compact" disabled={busy} onClick={onClose}>
          {t("systems.common.cancel")}
        </SysButton>
      </div>

      {problems.length ? (
        <Notice tone="err">
          <TextList items={problems} />
        </Notice>
      ) : null}
      {stale ? <Notice tone="warn">{t("systems.launch.stale")}</Notice> : null}

      {plan ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }} data-multipoint-plan="">
          {/* Prevuelo (24-14, D-489): sólo informa; no cambia la petición, el plan ni el lanzamiento. */}
          <CampaignPreflight name={name} version={version} active />
          {typeof plan.plan_hash === "string" && plan.plan_hash ? (
            <span style={monoStyle}>{t("systems.multipoint.planHash", { hash: plan.plan_hash.slice(0, 12) })}</span>
          ) : null}
          {!plan.lanzable ? (
            <Notice tone="err">
              {t("systems.multipoint.notLaunchable")}
              {errores.length ? (
                <div style={{ marginTop: 4 }}>
                  <TextList items={errores} />
                </div>
              ) : null}
            </Notice>
          ) : null}

          {planModes.length ? (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th style={headStyle}>{t("systems.multipoint.cols.mode")}</th>
                    <th style={headStyle}>{t("systems.multipoint.cols.action")}</th>
                    <th style={headStyle}>{t("systems.multipoint.cols.cost")}</th>
                    <th style={headStyle}>{t("systems.multipoint.cols.origin")}</th>
                  </tr>
                </thead>
                <tbody>
                  {planModes.map((m) => {
                    const origen = rec(m.origen);
                    const previo = rec(m.intento_anterior);
                    const heredado = verdictOf(m.veredicto_heredado);
                    const incumplidos = strList(m.requisitos_incumplidos);
                    return (
                      <tr key={m.mode_id} data-multipoint-mode={m.mode_id} style={{ borderTop: "1px solid var(--surface-3)" }}>
                        <td style={cellStyle}>
                          {str(m.nombre) || m.mode_id} <span style={monoStyle}>{m.mode_id}</span>
                        </td>
                        <td style={cellStyle}>{actionLabel(t, m.accion)}</td>
                        <td style={{ ...cellStyle, fontFamily: MONO }}>{formatNumber(typeof m.coste_estimado === "number" ? m.coste_estimado : null, locale as Locale, 0)}</td>
                        <td style={cellStyle}>
                          {m.accion === "heredar" && origen ? (
                            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                              <span>{t("systems.multipoint.inheritedFrom", { campaign: str(origen.multipoint_id) || "—", baseline: baselineText(origen.baseline) })}</span>
                              <span style={{ color: heredado === "no_cumple" ? TONES.error.text : "var(--ink-primary)", fontWeight: heredado === "no_cumple" ? 600 : 400 }}>
                                {t("systems.multipoint.inheritedVerdict", { verdict: `«${verdictLabel(t, m.veredicto_heredado)}»` })}
                              </span>
                              {incumplidos.length ? <span style={monoStyle}>{`${t("systems.multipoint.failedRequirements")}: ${incumplidos.join(", ")}`}</span> : null}
                            </div>
                          ) : m.accion === "reintentar" ? (
                            <span style={{ color: TONES.warning.text }}>
                              {t("systems.multipoint.retryCause", { cause: (previo && str(previo.causa)) || "—" })}
                            </span>
                          ) : (
                            <span style={monoStyle}>{str(m.motivo) || "—"}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}

          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: 14, fontWeight: 600, color: "var(--ink-primary)" }} data-multipoint-total-cost="">
              {t("systems.multipoint.totalCost", { cost: formatNumber(typeof plan.coste_total === "number" ? plan.coste_total : null, locale as Locale, 0) })}
            </span>
            <span style={noteStyle}>{t("systems.multipoint.costBeforeApproval")}</span>
          </div>

          {avisos.length ? (
            <Notice tone="warn">
              <TextList items={avisos} />
            </Notice>
          ) : null}

          {drift.length ? (
            <Section label={t("systems.launch.drift")}>
              {drift.map((d) => {
                const checkId = `${uid}-drift-${d.node_id}`;
                return (
                  <div key={d.node_id} data-multipoint-drift={d.node_id} style={{ display: "flex", flexDirection: "column", gap: 4, padding: "8px 12px", borderRadius: 12, border: "1px solid rgba(245,158,11,0.35)" }}>
                    <span style={{ ...monoStyle, color: "var(--warning)" }}>{d.cambios.length ? d.cambios.join(" · ") : t("systems.common.none")}</span>
                    <label htmlFor={checkId} style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14, color: "var(--ink-primary)", cursor: "pointer" }}>
                      <input
                        id={checkId}
                        type="checkbox"
                        className={FOCUS_RING}
                        checked={Boolean(accepted[d.node_id])}
                        disabled={busy}
                        onChange={(e) => setAccepted((a) => ({ ...a, [d.node_id]: e.target.checked }))}
                      />
                      {t("systems.multipoint.driftAccept", { leaf: d.node_id })}
                    </label>
                  </div>
                );
              })}
            </Section>
          ) : null}

          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <SysButton variant="primary" loading={busy} disabled={busy || !launchable || !allAccepted} onClick={() => void launch()}>
              {t("systems.multipoint.launch")}
            </SysButton>
            {launchable && !allAccepted ? <span style={noteStyle}>{t("systems.launch.acceptHint")}</span> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ── Monitor de una campaña multipunto ────────────────────────────────────────────────────

type Halted = { kind: "gone" | "unreadable"; mensaje: string };

function haltedOf<T>(r: MonitorRead<T>): Halted | null {
  if ("gone" in r) return { kind: "gone", mensaje: r.mensaje };
  if ("unreadable" in r) return { kind: "unreadable", mensaje: r.mensaje };
  return null;
}

type ActionNote = { tone: "info" | "warn" | "err"; text: string } | null;

function MultipointMonitor({
  name,
  version,
  id,
  listedEstado,
  active,
  visible,
  onChanged,
  onFinished,
}: {
  name: string;
  version: string;
  id: string;
  listedEstado: string;
  active: boolean;
  visible: boolean;
  onChanged: () => void;
  onFinished: (id: string) => void;
}) {
  const t = useT();
  const [data, setData] = useState<MultipointCampaignStatus | null>(null);
  const [offline, setOffline] = useState(false);
  const [halted, setHalted] = useState<Halted | null>(null);
  const [pollKey, setPollKey] = useState(0);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [working, setWorking] = useState(false);
  const [note, setNote] = useState<ActionNote>(null);
  const lastEstado = useRef<string | null>(null);
  // Último callback sin meterlo en las dependencias del sondeo (cambia en cada render).
  const finishedRef = useRef(onFinished);
  useEffect(() => {
    finishedRef.current = onFinished;
  });

  // Sondeo (T-23-23): `setTimeout` recursivo con bandera de cancelación; se limpia al desmontar y para en
  // cuanto el estado deja de ser `en_cola`/`en_marcha`.
  useEffect(() => {
    if (!active || !visible) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;
    const tick = async () => {
      let r: MonitorRead<MultipointCampaignStatus>;
      try {
        r = await getMultipointCampaign(name, version, id);
      } catch {
        r = { offline: true };
      }
      if (cancelled) return;
      const prev = lastEstado.current;
      if ("ok" in r) {
        failures = 0;
        const estado = str(r.data.estado);
        lastEstado.current = estado;
        setData(r.data);
        setOffline(false);
        setHalted(null);
        if (isActiveMultipoint(prev ?? listedEstado) && !isActiveMultipoint(estado)) finishedRef.current(id);
      } else {
        const stop = haltedOf(r);
        if (stop) {
          setOffline(false);
          setHalted(stop);
          return;
        }
        failures += 1;
        setOffline(true);
      }
      if (!isActiveMultipoint(lastEstado.current ?? listedEstado)) return;
      const delay = failures === 0 ? POLL_MS : Math.min(POLL_MS * 2 ** failures, MAX_BACKOFF_MS);
      timer = setTimeout(() => void tick(), delay);
    };
    void tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [name, version, id, active, visible, pollKey, listedEstado]);

  const estado = data ? str(data.estado) : listedEstado;
  const running = isActiveMultipoint(estado);
  const resumen = data ? rec(data.resumen) : null;
  const modos = data ? rec(data.modos) : null;
  const error = data ? rec(data.error) : null;

  const cancel = async () => {
    setWorking(true);
    setNote(null);
    try {
      const res = await cancelMultipointCampaign(name, version, id);
      if ("conflict" in res) setNote({ tone: "warn", text: findingText(t, res.conflict) });
      setConfirmCancel(false);
      setPollKey((k) => k + 1);
      onChanged();
    } catch (e) {
      setNote({ tone: "err", text: e instanceof Error && e.message ? e.message : t("systems.launch.requestFailed") });
    } finally {
      setWorking(false);
    }
  };

  const verify = async () => {
    setWorking(true);
    setNote(null);
    try {
      const res = await verifyMultipointCampaign(name, version, id);
      if ("conflict" in res) {
        setNote({ tone: "err", text: t("systems.multipoint.verifyFailed", { why: findingText(t, res.conflict) }) });
      } else if (res.data.ok === true) {
        const sha = str(res.data.bundle_sha256);
        setNote({ tone: "info", text: sha ? `${t("systems.multipoint.verified")} · ${truncHash(sha)}` : t("systems.multipoint.verified") });
      } else {
        const diffs = Array.isArray(res.data.diferencias) ? res.data.diferencias.map((d) => findingText(t, d)) : [];
        setNote({ tone: "err", text: t("systems.multipoint.verifyFailed", { why: diffs.join("; ") || "—" }) });
      }
    } catch (e) {
      setNote({ tone: "err", text: e instanceof Error && e.message ? e.message : t("systems.launch.requestFailed") });
    } finally {
      setWorking(false);
    }
  };

  const verdict = resumen ? resumen.veredicto_global : null;
  const partial = resumen ? resumen.cobertura_parcial === true : false;
  const tone = multipointVerdictTone(str(verdict), partial);
  const failedReqs = resumen ? strList(resumen.requisitos_incumplidos) : [];
  const pending = resumen ? strList(resumen.modos_pendientes) : [];
  const passed = resumen ? strList(resumen.modos_cumple) : [];
  const causes = resumen ? rec(resumen.causas_pendientes) : null;
  const runningMode = running && modos ? Object.values(modos).map(rec).find((m) => m && str(m.estado) === "pendiente" && str(m.child_campaign_id)) : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }} data-multipoint-monitor={id}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontFamily: MONO, fontSize: 14, color: "var(--ink-primary)" }}>{id}</span>
        <StatusChip
          icon={running ? Contrast : estado === "error" ? CircleX : Circle}
          tone={running ? "info" : estado === "error" ? "error" : "neutral"}
          spin={running}
          label={campaignStateLabel(t, estado, resumen)}
        />
        {data && str(data.plan_hash) ? <span style={monoStyle}>{t("systems.multipoint.planHash", { hash: str(data.plan_hash).slice(0, 12) })}</span> : null}
      </div>

      {offline ? <Notice tone="warn">{t("systems.camp.offline")}</Notice> : null}
      {halted ? (
        <Notice tone="err">
          {t(halted.kind === "gone" ? "systems.camp.gone" : "systems.camp.unreadable")}
          {halted.mensaje ? ` (${halted.mensaje})` : ""}
        </Notice>
      ) : null}
      {error ? <Notice tone="err">{`${campaignStateLabel(t, estado, null)}: ${str(error.code) || "—"}${str(error.message) ? ` · ${str(error.message)}` : ""}`}</Notice> : null}
      {runningMode ? <span style={noteStyle}>{t("systems.multipoint.running", { mode: str(runningMode.mode_id) })}</span> : null}

      {resumen ? (
        <div
          data-multipoint-verdict={str(verdict)}
          style={{ display: "flex", flexDirection: "column", gap: 8, padding: "12px 14px", borderRadius: 12, background: TONES[tone].chipBg, border: `1px solid ${TONES[tone].text}` }}
        >
          <span style={{ fontSize: 16, fontWeight: 600, color: TONES[tone].text }}>{`«${verdictLabel(t, verdict)}»`}</span>
          {partial ? (
            <span style={{ fontSize: 14, color: "var(--ink-primary)" }} data-multipoint-partial="">
              {t("systems.multipoint.partialCoverage")}
            </span>
          ) : null}
          {failedReqs.length ? (
            <Section label={t("systems.multipoint.failedRequirements")}>
              <span style={{ ...monoStyle, color: "var(--ink-primary)" }}>{failedReqs.join(", ")}</span>
            </Section>
          ) : null}
          {pending.length ? (
            <Section label={t("systems.multipoint.pendingModes")}>
              <TextList items={pending.map((mid) => (causes && str(causes[mid]) ? `${mid}: ${str(causes[mid])}` : mid))} />
            </Section>
          ) : null}
          {passed.length ? (
            <Section label={t("systems.multipoint.passedModes")}>
              <span style={{ ...monoStyle, color: "var(--ink-primary)" }}>{passed.join(", ")}</span>
            </Section>
          ) : null}
        </div>
      ) : null}

      {modos && Object.keys(modos).length ? (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={headStyle}>{t("systems.multipoint.cols.mode")}</th>
                <th style={headStyle}>{t("systems.multipoint.cols.action")}</th>
                <th style={headStyle}>{t("systems.multipoint.cols.status")}</th>
                <th style={headStyle}>{t("systems.multipoint.cols.origin")}</th>
                <th style={headStyle}>{t("systems.multipoint.cols.cause")}</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(modos).map(([mid, raw]) => {
                const m = rec(raw) ?? {};
                const v = verdictOf(m.estado);
                const visual = v ? MODE_VISUAL[v] : { icon: Circle, tone: "neutral" as Tone };
                const origen = rec(m.origen);
                const incumplidos = strList(m.requisitos_incumplidos);
                const history = (Array.isArray(m.historial_intentos) ? m.historial_intentos : [])
                  .map(rec)
                  .filter((h): h is Record<string, unknown> => h !== null)
                  .map((h) => `${str(h.multipoint_id) || "—"} · ${str(h.estado) || "—"} · ${str(h.causa) || "—"}`);
                return (
                  <tr key={mid} data-multipoint-mode-status={mid} style={{ borderTop: "1px solid var(--surface-3)" }}>
                    <td style={cellStyle}>
                      {str(m.nombre) || mid} <span style={monoStyle}>{mid}</span>
                    </td>
                    <td style={cellStyle}>{actionLabel(t, m.accion)}</td>
                    <td style={cellStyle}>
                      <StatusChip icon={visual.icon} tone={visual.tone} label={v ? verdictLabel(t, v) : str(m.estado) || "—"} />
                    </td>
                    <td style={cellStyle}>
                      {origen ? (
                        <span>{t("systems.multipoint.inheritedFrom", { campaign: str(origen.multipoint_id) || "—", baseline: baselineText(origen.baseline) })}</span>
                      ) : (
                        <span style={monoStyle}>{str(m.child_campaign_id) || "—"}</span>
                      )}
                    </td>
                    <td style={cellStyle}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        <span style={monoStyle}>{str(m.causa) || (incumplidos.length ? incumplidos.join(", ") : "—")}</span>
                        {history.length ? (
                          <details>
                            <summary style={{ ...noteStyle, cursor: "pointer" }}>{`${t("systems.multipoint.history")} (${history.length})`}</summary>
                            <div style={monoStyle}>
                              <TextList items={history} />
                            </div>
                          </details>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {running ? (
          <SysButton variant="danger-outline" size="compact" disabled={working} onClick={() => setConfirmCancel(true)}>
            {t("systems.multipoint.cancel")}
          </SysButton>
        ) : (
          <SysButton variant="secondary" size="compact" loading={working} disabled={working || data === null} onClick={() => void verify()}>
            {t("systems.multipoint.verify")}
          </SysButton>
        )}
      </div>

      <Dialog open={confirmCancel} onOpenChange={(o) => (working ? undefined : setConfirmCancel(o))}>
        <DialogContent className="max-w-md" style={{ background: "var(--surface-2)", color: "var(--ink-primary)" }}>
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "var(--quasar-font-sans)", fontSize: 16, fontWeight: 600 }}>{`${t("systems.multipoint.cancel")} · ${id}`}</DialogTitle>
            <DialogDescription style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}>{t("systems.camp.stopBody")}</DialogDescription>
          </DialogHeader>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
            <SysButton variant="secondary" size="compact" disabled={working} onClick={() => setConfirmCancel(false)}>
              {t("systems.camp.stopKeep")}
            </SysButton>
            <SysButton variant="danger-outline" size="compact" loading={working} onClick={() => void cancel()}>
              {t("systems.multipoint.cancel")}
            </SysButton>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
