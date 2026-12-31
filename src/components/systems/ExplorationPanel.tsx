"use client";

// Exploración de una baseline (MD-4): un problema de optimización aprobado una vez con un máximo de campañas y de
// horas. Va en la pestaña Campañas, debajo de las campañas.
//
// - Planificar → revisar → aprobar, como la campaña multipunto: se lanza la MISMA petición que se revisó, con su
//   `plan_hash` y la deriva aceptada. Cambiar algo descarta el plan; un 409 `plan_obsoleto` pide otro.
// - Seguimiento montado con `key = exploration_id`. Sondeo recursivo cada 10 s y sólo con la exploración activa y
//   la pestaña a la vista: un punto son minutos y la respuesta trae todas las evaluaciones.
// - Cancelar es cooperativo: sigue «en marcha» hasta que se corta el punto, y se avisa mientras tanto.

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Circle, CircleCheck, CircleX, Contrast } from "lucide-react";
import { useLocale, useT, type Translate } from "@/lib/i18n";
import {
  cancelExploration,
  getExploration,
  getExplorationReport,
  launchExploration,
  listExplorations,
  planExploration,
  resumeExploration,
  type MonitorRead,
} from "@/lib/systems";
import { canResume, declaredProblem, isActiveExploration, readProblem } from "@/lib/systemsExploration";
import { formatNumber } from "@/lib/systemsModel";
import type {
  CampaignAcceleration,
  ExplorationDetail,
  ExplorationPlan,
  ExplorationProblem,
  ExplorationRequest,
  ExplorationStatus,
  Finding,
  SystemSpecJson,
} from "@/lib/systemsTypes";
import { AgentMarkdown } from "@/components/agent/AgentMarkdown";
import { Notice, ProgressBar } from "@/components/phy/ui";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SYS_SELECT_STYLE } from "./GateRail";
import { DeclaredProblemView, ExplorationPlanView, ExplorationResultView, findingLine, noteStyle } from "./ExplorationViews";
import { parseIntField, parseOverrides, TextList } from "./MultipointCampaignPanel";
import { FOCUS_RING, StatusChip, SysButton, SysCard, TONES, type Tone } from "./ui";

const POLL_MS = 10_000;
const MAX_BACKOFF_MS = 60_000;
/** Topes del contrato (`Presupuesto`, `Busqueda` y `CampaignRequest`). */
const MAX_CAMPAIGNS = 2000, MAX_HOURS = 2000, MAX_ITERATIONS = 100, MAX_RUNS = 1000, MAX_SEED = 2 ** 31 - 1;

const MONO = "var(--quasar-font-mono)";
const cardTitle: CSSProperties = { margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" };
const labelText: CSSProperties = { fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };
const STATES = new Set(["en_cola", "en_marcha", "completada", "cancelada", "interrumpida", "error"]);
const REASONS = new Set(["presupuesto", "convergencia", "cancelada", "reinicio", "plan_obsoleto_en_cola"]);

function stateLabel(t: Translate, estado: string): string {
  return STATES.has(estado) ? t(`exploration.state.${estado}`) : estado || "—";
}

function errorText(t: Translate, e: unknown): string {
  return e instanceof Error && e.message ? e.message : t("exploration.requestFailed");
}

/** Un 422 de forma no trae hallazgos: se dice algo igualmente. */
function findingTexts(t: Translate, findings: Finding[]): string[] {
  return findings.length ? findings.map(findingLine) : [t("exploration.requestFailed")];
}

// ── Panel ────────────────────────────────────────────────────────────────────

export interface ExplorationPanelProps {
  name: string;
  version: string;
  spec: SystemSpecJson;
  /** Vista Sistemas activa en la app. */
  active: boolean;
  /** Pestaña Campañas visible. */
  visible: boolean;
  /** Falso en una baseline retirada: lo ya explorado se ve, pero no se lanza más. */
  canLaunch: boolean;
}

export function ExplorationPanel({ name, version, spec, active, visible, canLaunch }: ExplorationPanelProps) {
  const t = useT();
  // `undefined` = leyendo; `null` = no se pudo leer.
  const [list, setList] = useState<ExplorationStatus[] | null | undefined>(undefined);
  const [listKey, setListKey] = useState(0);
  const [chosen, setChosen] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void listExplorations(name, version).then((rows) => {
      if (!cancelled) setList(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [name, version, listKey]);

  const refresh = () => setListKey((k) => k + 1);
  const rows = list ?? [];
  const selected = rows.find((r) => r.exploration_id === chosen) ?? rows.find((r) => isActiveExploration(r.estado)) ?? rows[0] ?? null;
  const declared = declaredProblem(spec);

  return (
    <SysCard>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }} data-exploration-panel="">
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 240 }}>
            <h2 style={cardTitle}>{t("exploration.title")}</h2>
            <p style={noteStyle}>{t("exploration.intro")}</p>
          </div>
          {declared.kind === "ok" && canLaunch && !wizardOpen ? (
            <SysButton variant="secondary" size="compact" onClick={() => setWizardOpen(true)}>{t("exploration.form.plan")}</SysButton>
          ) : null}
        </div>
        <DeclaredProblemView declared={declared} spec={spec} />
        {!canLaunch ? <span style={noteStyle}>{t("exploration.form.retired")}</span> : null}

        {wizardOpen && declared.kind === "ok" && canLaunch ? (
          <ExplorationWizard
            name={name}
            version={version}
            problem={declared.problem}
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
          <Notice tone="err">{t("exploration.listFailed")}</Notice>
        ) : selected === null ? (
          <span style={noteStyle}>{t("exploration.empty")}</span>
        ) : (
          <>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <span style={labelText}>{t("exploration.list")}</span>
              <select className={FOCUS_RING} style={SYS_SELECT_STYLE} value={selected.exploration_id} onChange={(e) => setChosen(e.target.value)}>
                {rows.map((r) => (
                  <option key={r.exploration_id} value={r.exploration_id}>{`${r.exploration_id} · ${stateLabel(t, r.estado)}`}</option>
                ))}
              </select>
            </label>
            <ExplorationMonitor
              key={selected.exploration_id}
              name={name}
              version={version}
              listed={selected}
              declared={declared.kind === "ok" ? declared.problem : null}
              polling={active && visible}
              canResumeHere={canLaunch}
              onChanged={refresh}
            />
          </>
        )}
      </div>
    </SysCard>
  );
}

// ── Asistente ────────────────────────────────────────────────────────────────

interface Form {
  campaigns: string;
  hours: string;
  initialSamples: string;
  batch: string;
  seed: string;
  confirm: string;
  capIterations: string;
  capRuns: string;
  initialValues: string;
  templates: string;
  accel: CampaignAcceleration;
}

const EMPTY_FORM: Form = { campaigns: "", hours: "", initialSamples: "", batch: "", seed: "", confirm: "", capIterations: "", capRuns: "", initialValues: "", templates: "", accel: "ninguna" };

export type FormErrors = Partial<Record<keyof Form, string>>;

/** La petición, o los errores por campo. Lo que queda en blanco no viaja: decide el servidor. */
export function buildExplorationRequest(form: Form, t: Translate): { errors: FormErrors; req: ExplorationRequest | null } {
  const errors: FormErrors = {};
  const int = (key: "initialSamples" | "batch" | "seed" | "confirm" | "capIterations" | "capRuns", min: number, max: number): number | undefined => {
    const r = parseIntField(form[key], t, min, max);
    if (!r.ok) errors[key] = r.error;
    return r.ok ? (r.value ?? undefined) : undefined;
  };
  const campaigns = Number(form.campaigns.trim() || NaN);
  if (!Number.isInteger(campaigns) || campaigns < 1 || campaigns > MAX_CAMPAIGNS) errors.campaigns = t("exploration.form.errCampaigns", { max: MAX_CAMPAIGNS });
  const hours = Number(form.hours.trim().replace(",", ".") || NaN);
  if (!(hours > 0 && hours <= MAX_HOURS)) errors.hours = t("exploration.form.errHours", { max: MAX_HOURS });

  const busqueda = { n_inicial: int("initialSamples", 2, 500), lote: int("batch", 1, 32), semilla: int("seed", 0, MAX_SEED), confirmar: int("confirm", 0, 5) };
  const campana: NonNullable<ExplorationRequest["campana"]> = {
    tope_iteraciones: int("capIterations", 1, MAX_ITERATIONS),
    tope_corridas: int("capRuns", 1, MAX_RUNS),
  };
  if (form.accel !== "ninguna") campana.aceleracion = form.accel;
  const initial = parseOverrides(form.initialValues, t);
  if (!initial.ok) errors.initialValues = initial.error;
  else if (Object.keys(initial.value).length) campana.valores_iniciales = initial.value;
  if (form.templates.trim()) {
    try {
      const parsed: unknown = JSON.parse(form.templates);
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
      campana.plantillas = parsed as Record<string, unknown>;
    } catch {
      errors.templates = t("exploration.form.errJson");
    }
  }
  if (Object.keys(errors).length) return { errors, req: null };
  const used = (o: object) => Object.values(o).some((v) => v !== undefined);
  return {
    errors,
    req: {
      presupuesto: { max_campanas: campaigns, max_horas: hours },
      ...(used(campana) ? { campana } : {}),
      ...(used(busqueda) ? { busqueda } : {}),
    },
  };
}

function ExplorationWizard({
  name,
  version,
  problem,
  onClose,
  onLaunched,
}: {
  name: string;
  version: string;
  problem: ExplorationProblem;
  onClose: () => void;
  onLaunched: (id: string) => void;
}) {
  const t = useT();
  const uid = useId();
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [options, setOptions] = useState(false);
  const [reviewed, setReviewed] = useState<{ req: ExplorationRequest; plan: ExplorationPlan } | null>(null);
  const [accepted, setAccepted] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [stale, setStale] = useState(false);

  const discard = () => {
    setReviewed(null);
    setAccepted({});
    setStale(false);
    setProblems([]);
  };
  const edit = (patch: Partial<Form>) => {
    setForm((f) => ({ ...f, ...patch }));
    discard();
  };

  const plan = async () => {
    discard();
    const built = buildExplorationRequest(form, t);
    setErrors(built.errors);
    if (!built.req) {
      if (Object.keys(built.errors).some((k) => k !== "campaigns" && k !== "hours")) setOptions(true);
      return;
    }
    setBusy(true);
    try {
      const res = await planExploration(name, version, built.req);
      if ("ok" in res) setReviewed({ req: built.req, plan: res.plan });
      else setProblems(findingTexts(t, "conflict" in res ? [res.conflict] : [...res.validationErrors, ...res.warnings]));
    } catch (e) {
      setProblems([errorText(t, e)]);
    } finally {
      setBusy(false);
    }
  };

  const launch = async () => {
    const hash = reviewed?.plan.plan_hash;
    if (!reviewed || !hash) return;
    const aceptar_deriva: Record<string, string> = {};
    for (const d of reviewed.plan.deriva ?? []) if (accepted[d.node_id]) aceptar_deriva[d.node_id] = d.hash;
    setBusy(true);
    setProblems([]);
    try {
      const res = await launchExploration(name, version, { ...reviewed.req, plan_hash: hash, aceptar_deriva });
      if ("ok" in res) {
        onLaunched(res.status.exploration_id);
        return;
      }
      if ("conflict" in res && res.conflict.regla === "plan_obsoleto") {
        discard();
        setStale(true);
      } else {
        setProblems(findingTexts(t, "conflict" in res ? [res.conflict] : [...res.validationErrors, ...res.warnings]));
      }
    } catch (e) {
      setProblems([errorText(t, e)]);
    } finally {
      setBusy(false);
    }
  };

  const wrap = (key: keyof Form, label: string, control: ReactNode, hint?: string) => (
    <label key={key} htmlFor={`${uid}-${key}`} style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 160 }}>
      <span style={labelText}>{label}</span>
      {control}
      {hint ? <span style={noteStyle}>{hint}</span> : null}
      {errors[key] ? <span id={`${uid}-${key}-err`} role="alert" style={{ fontSize: 12, color: TONES.error.text }}>{errors[key]}</span> : null}
    </label>
  );
  const common = (key: keyof Form) => ({
    id: `${uid}-${key}`,
    className: FOCUS_RING,
    disabled: busy,
    "aria-invalid": errors[key] ? true : undefined,
    "aria-describedby": errors[key] ? `${uid}-${key}-err` : undefined,
  });
  const input = (key: Exclude<keyof Form, "accel">, label: string) =>
    wrap(key, label, <input {...common(key)} style={SYS_SELECT_STYLE} inputMode="decimal" value={form[key]} onChange={(e) => edit({ [key]: e.target.value })} />);
  const area = (key: "initialValues" | "templates", label: string, hint: string) =>
    wrap(key, label, <textarea {...common(key)} rows={3} style={{ ...SYS_SELECT_STYLE, height: "auto", padding: 8, width: "100%", maxWidth: "100%" }} value={form[key]} onChange={(e) => edit({ [key]: e.target.value })} />, hint);

  const d = problem.variables.length;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: 16, borderRadius: 12, background: "var(--surface-2)" }} data-exploration-wizard="">
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
        {input("campaigns", t("exploration.form.campaigns"))}
        {input("hours", t("exploration.form.hours"))}
      </div>
      <p style={noteStyle}>{t("exploration.form.sampleHint", { d, n: 2 * d + 4 })}</p>
      <SysButton variant="ghost" size="compact" aria-expanded={options} style={{ alignSelf: "flex-start" }} onClick={() => setOptions((o) => !o)}>
        {t("exploration.form.options")}
      </SysButton>
      {options ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            {(["initialSamples", "batch", "seed", "confirm", "capIterations", "capRuns"] as const).map((k) => input(k, t(`exploration.form.${k}`)))}
            {wrap("accel", t("exploration.accel.label"),
              <select {...common("accel")} style={SYS_SELECT_STYLE} value={form.accel} onChange={(e) => edit({ accel: e.target.value as CampaignAcceleration })}>
                {(["ninguna", "aitken", "anderson"] as const).map((a) => <option key={a} value={a}>{t(`exploration.accel.${a}`)}</option>)}
              </select>)}
          </div>
          {area("initialValues", t("exploration.form.initialValues"), t("exploration.form.initialValuesHint"))}
          {area("templates", t("exploration.form.templates"), t("exploration.form.templatesHint"))}
        </div>
      ) : null}
      {Object.keys(errors).length ? <span style={noteStyle}>{t("exploration.form.fixErrors")}</span> : null}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <SysButton variant={reviewed ? "secondary" : "primary"} size="compact" loading={busy && !reviewed} disabled={busy} onClick={() => void plan()}>
          {t(reviewed ? "exploration.form.replan" : "exploration.form.plan")}
        </SysButton>
        <SysButton variant="ghost" size="compact" disabled={busy} onClick={onClose}>{t("systems.common.cancel")}</SysButton>
      </div>
      {problems.length ? <Notice tone="err"><TextList items={problems} /></Notice> : null}
      {stale ? <Notice tone="warn">{t("exploration.plan.stale")}</Notice> : null}
      {reviewed ? (
        <ExplorationPlanView
          plan={reviewed.plan}
          accepted={accepted}
          busy={busy}
          onAccept={(id, v) => setAccepted((a) => ({ ...a, [id]: v }))}
          onLaunch={() => void launch()}
        />
      ) : null}
    </div>
  );
}

// ── Seguimiento ──────────────────────────────────────────────────────────────

/** Cabecera: estado, motivo de parada y gasto frente a lo aprobado. */
export function ExplorationStatusView({ status }: { status: ExplorationStatus }) {
  const t = useT();
  const { locale } = useLocale();
  const running = isActiveExploration(status.estado);
  const visual: { icon: typeof Circle; tone: Tone } = running
    ? { icon: Contrast, tone: "info" }
    : status.estado === "error"
      ? { icon: CircleX, tone: "error" }
      : status.estado === "completada"
        ? status.mejor ? { icon: CircleCheck, tone: "success" } : { icon: Circle, tone: "warning" }
        : { icon: Circle, tone: "neutral" };
  const used = { campaigns: status.progreso?.campanas ?? 0, hours: (status.progreso?.segundos ?? 0) / 3600 };
  const meter = (label: string, a: number, b: number) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 200 }}>
      <span style={labelText}>
        {label} <span style={{ fontFamily: MONO, fontWeight: 400, color: "var(--ink-primary)" }}>{t("exploration.run.of", { a: formatNumber(a, locale, 2), b: formatNumber(b, locale, 2) })}</span>
      </span>
      <ProgressBar value={b > 0 ? a / b : 0} />
    </div>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }} data-exploration-state={status.estado}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <StatusChip icon={visual.icon} tone={visual.tone} spin={running} label={stateLabel(t, status.estado)} />
        {status.causa ? (
          <span style={noteStyle}>{REASONS.has(status.causa) ? t(`exploration.reason.${status.causa}`) : t("exploration.reason.other", { code: status.causa })}</span>
        ) : null}
      </div>
      {status.presupuesto ? (
        <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
          {meter(t("exploration.run.campaigns"), used.campaigns, status.presupuesto.max_campanas)}
          {meter(t("exploration.run.hours"), used.hours, status.presupuesto.max_horas)}
        </div>
      ) : null}
    </div>
  );
}

function ExplorationMonitor({
  name,
  version,
  listed,
  declared,
  polling,
  canResumeHere,
  onChanged,
}: {
  name: string;
  version: string;
  listed: ExplorationStatus;
  /** Problema de la baseline, por si el plan guardado no se lee. */
  declared: ExplorationProblem | null;
  polling: boolean;
  canResumeHere: boolean;
  onChanged: () => void;
}) {
  const t = useT();
  const id = listed.exploration_id;
  const [detail, setDetail] = useState<ExplorationDetail | null>(null);
  const [offline, setOffline] = useState(false);
  const [halted, setHalted] = useState<string | null>(null);
  const [pollKey, setPollKey] = useState(0);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelRequested, setCancelRequested] = useState(false);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [report, setReport] = useState<string | null>(null);

  // Al ver terminar una que la lista daba por activa se relee la lista. En `ref`, para no reiniciar el sondeo.
  const finished = useRef(() => {});
  useEffect(() => {
    finished.current = () => {
      if (isActiveExploration(listed.estado)) onChanged();
    };
  });

  useEffect(() => {
    if (!polling) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;
    const tick = async () => {
      let r: MonitorRead<ExplorationDetail>;
      try {
        r = await getExploration(name, version, id);
      } catch {
        r = { offline: true };
      }
      if (stopped) return;
      if ("ok" in r) {
        failures = 0;
        setDetail(r.data);
        setOffline(false);
        setHalted(null);
        if (!isActiveExploration(r.data.estado)) {
          finished.current();
          return;
        }
      } else if ("offline" in r) {
        failures += 1;
        setOffline(true);
      } else {
        setOffline(false);
        setHalted(`${t("gone" in r ? "exploration.gone" : "exploration.unreadable")}${r.mensaje ? ` (${r.mensaje})` : ""}`);
        return;
      }
      timer = setTimeout(() => void tick(), Math.min(POLL_MS * 2 ** failures, MAX_BACKOFF_MS));
    };
    void tick();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [name, version, id, polling, pollKey, t]);

  const status: ExplorationStatus = detail ?? listed;
  const running = isActiveExploration(status.estado);
  const shownProblem = (detail && readProblem(detail.plan?.problema)) ?? declared;

  const act = async (action: typeof cancelExploration, done: () => void) => {
    setWorking(true);
    setProblem(null);
    try {
      const res = await action(name, version, id);
      if ("conflict" in res) setProblem(findingLine(res.conflict));
      else done();
      setPollKey((k) => k + 1);
      onChanged();
    } catch (e) {
      setProblem(errorText(t, e));
    } finally {
      setWorking(false);
      setConfirmCancel(false);
    }
  };

  const toggleReport = async () => {
    if (report !== null) {
      setReport(null);
      return;
    }
    setWorking(true);
    setProblem(null);
    const r = await getExplorationReport(name, version, id).catch(() => ({ offline: true }) as const);
    if ("ok" in r && typeof r.data.markdown === "string") setReport(r.data.markdown);
    else setProblem(t("exploration.run.reportFailed"));
    setWorking(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }} data-exploration-monitor={id}>
      <ExplorationStatusView status={status} />
      {offline ? <Notice tone="warn">{t("exploration.run.offline")}</Notice> : null}
      {halted ? <Notice tone="err">{halted}</Notice> : null}
      {running && cancelRequested ? <Notice tone="info">{t("exploration.run.cancelRequested")}</Notice> : null}
      {problem ? <Notice tone="err">{problem}</Notice> : null}
      {detail && shownProblem ? <ExplorationResultView detail={detail} problem={shownProblem} /> : null}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        {running ? (
          <SysButton variant="danger-outline" size="compact" disabled={working || cancelRequested} onClick={() => setConfirmCancel(true)}>{t("exploration.run.cancel")}</SysButton>
        ) : null}
        {canResumeHere && canResume(status) ? (
          <>
            <SysButton variant="primary" size="compact" loading={working} onClick={() => void act(resumeExploration, () => setCancelRequested(false))}>{t("exploration.run.resume")}</SysButton>
            <span style={noteStyle}>{t("exploration.run.resumeHint")}</span>
          </>
        ) : null}
        {detail?.bundle ? (
          <SysButton variant="secondary" size="compact" loading={working} aria-expanded={report !== null} onClick={() => void toggleReport()}>
            {t(report !== null ? "exploration.run.hideReport" : "exploration.run.report")}
          </SysButton>
        ) : null}
      </div>
      {report !== null ? (
        <div style={{ padding: 16, borderRadius: 12, background: "var(--surface-2)", overflowX: "auto" }} data-exploration-report="">
          <AgentMarkdown>{report}</AgentMarkdown>
        </div>
      ) : null}
      <Dialog open={confirmCancel} onOpenChange={(o) => (working ? undefined : setConfirmCancel(o))}>
        <DialogContent className="max-w-md" style={{ background: "var(--surface-2)", color: "var(--ink-primary)" }}>
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "var(--quasar-font-sans)", fontSize: 16, fontWeight: 600 }}>{t("exploration.run.cancel")}</DialogTitle>
            <DialogDescription style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}>{t("exploration.run.cancelBody")}</DialogDescription>
          </DialogHeader>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
            <SysButton variant="secondary" size="compact" disabled={working} onClick={() => setConfirmCancel(false)}>{t("exploration.run.keep")}</SysButton>
            <SysButton variant="danger-outline" size="compact" loading={working} onClick={() => void act(cancelExploration, () => setCancelRequested(true))}>{t("exploration.run.cancel")}</SysButton>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
