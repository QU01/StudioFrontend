"use client";

// Asistente de lanzamiento de campaña (fase 17, UI-SPEC §S8b, D-342, D-269, D-270).
//
// Dos pasos con la revisión separada:
// 1. Configuración: asignación (obligatoria), valores iniciales de las variables cortadas, topes y
//    ajustes opcionales plegados. Al elegir asignación se pide un pre-plan sólo con
//    `allocation_sha256` para conocer las variables cortadas y los valores por defecto del servidor;
//    sus errores `valor_inicial_faltante` no se pintan como fallo (aún no hay valores).
// 2. Revisión: el plan que devuelve el servidor (hash, orden, coste, avisos y deriva por componente).
//
// Lo que corre es lo que se revisó: el lanzamiento reenvía la MISMA petición revisada con su
// `plan_hash` y la deriva aceptada hoja por hoja. Cualquier cambio en el paso 1 descarta el plan
// (T-17-26); un 409 `plan_obsoleto` pide revisar de nuevo. Los botones se bloquean mientras lanza
// (T-17-28). El autor lo pone el servidor desde el JWT (T-17-29): el cuerpo no lo lleva.

import { useEffect, useId, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { useLocale, useT } from "@/lib/i18n";
import { generateAllocation, launchCampaign, listAllocations, planCampaign } from "@/lib/systems";
import { formatNumber, truncHash } from "@/lib/systemsModel";
import type {
  AllocationRow,
  CampaignAcceleration,
  CampaignPlan,
  CampaignRequest,
  CutVariable,
  Finding,
  SystemSpecJson,
} from "@/lib/systemsTypes";
import { Notice } from "@/components/phy/ui";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SYS_SELECT_STYLE } from "./GateRail";
import { CampaignPreflight } from "./CampaignPreflight";
import { FOCUS_RING, SysButton } from "./ui";

const MONO = "var(--quasar-font-mono)";
const SANS = "var(--quasar-font-sans)";
const ERROR_TEXT = "#F87171";
const MAX_ITERACIONES = 100;
const MAX_CORRIDAS = 1000;
const MAX_SEMILLA = 2 ** 31 - 1;

type Translate = ReturnType<typeof useT>;
type Locale = "es" | "en";

/** Campos del paso 1; los valores iniciales van como `init:{clave}`. */
type FieldKey = "capIter" | "capRuns" | "relax" | "stall" | "tol" | "seed" | `init:${string}`;

export interface CampaignLaunchWizardProps {
  open: boolean;
  name: string;
  version: string;
  /** Nombre visible del sistema para el título. */
  systemName: string;
  spec: SystemSpecJson;
  onClose: () => void;
  /** Tras un 202: id de la campaña lanzada. */
  onLaunched: (campaignId: string) => void;
}

interface PrePlan {
  sha: string;
  plan: CampaignPlan | null;
  messages: string[];
}

interface Reviewed {
  req: CampaignRequest;
  plan: CampaignPlan;
}

// ── Utilidades puras ─────────────────────────────────────────────────────────

function findingTexts(findings: Finding[]): string[] {
  return findings.map((f) => (f.mensaje || f.regla || "").trim()).filter(Boolean);
}

function errorText(e: unknown, t: Translate): string {
  return e instanceof Error && e.message ? e.message : t("systems.launch.requestFailed");
}

function numText(v: unknown): string {
  return typeof v === "number" && Number.isFinite(v) ? String(v) : "";
}

/** Variables cortadas del plan, sin repetir clave (un arco puede compartir variables). */
function cutVariables(plan: CampaignPlan | null): CutVariable[] {
  if (!plan || !Array.isArray(plan.cortes)) return [];
  const seen = new Map<string, CutVariable>();
  for (const corte of plan.cortes) {
    for (const v of Array.isArray(corte?.variables) ? corte.variables : []) {
      if (v && typeof v.clave === "string" && !seen.has(v.clave)) seen.set(v.clave, v);
    }
  }
  return [...seen.values()];
}

/** Valores por defecto efectivos que devuelve el servidor en el pre-plan. */
function defaultsOf(plan: CampaignPlan | null): Record<string, string> {
  if (!plan) return {};
  const out: Record<string, string> = {
    capIter: numText(plan.topes?.iteraciones),
    capRuns: numText(plan.topes?.corridas),
    relax: numText(plan.relajacion),
    stall: numText(plan.k_estancada),
    seed: numText(plan.semilla),
    tol: "",
  };
  for (const v of cutVariables(plan)) out[`init:${v.clave}`] = numText(v.valor_inicial);
  return out;
}

type Parsed = { ok: true; value: number | null } | { ok: false; error: string };

function parseNumber(
  raw: string,
  t: Translate,
  opts: { required: boolean; integer?: boolean; min?: number; max?: number; relaxation?: boolean },
): Parsed {
  const s = raw.trim();
  if (s === "") return opts.required ? { ok: false, error: t("systems.launch.errRequired") } : { ok: true, value: null };
  const n = Number(s);
  if (!Number.isFinite(n)) return { ok: false, error: t("systems.launch.errNumber") };
  if (opts.integer && !Number.isInteger(n)) return { ok: false, error: t("systems.launch.errInteger") };
  if (opts.relaxation) {
    if (!(n > 0 && n <= 1)) return { ok: false, error: t("systems.launch.errRelaxation") };
    return { ok: true, value: n };
  }
  if (opts.min !== undefined && opts.max !== undefined && (n < opts.min || n > opts.max)) {
    return { ok: false, error: t("systems.launch.errRange", { min: opts.min, max: opts.max }) };
  }
  if (opts.min !== undefined && n < opts.min) return { ok: false, error: t("systems.launch.errMin", { min: opts.min }) };
  return { ok: true, value: n };
}

/** Validación de forma en el cliente y la petición completa si no hay errores. */
function buildRequest(
  sha: string,
  vars: CutVariable[],
  value: (key: FieldKey) => string,
  accel: CampaignAcceleration,
  t: Translate,
): { errors: Partial<Record<FieldKey, string>>; req: CampaignRequest | null } {
  const errors: Partial<Record<FieldKey, string>> = {};
  const take = (key: FieldKey, opts: Parameters<typeof parseNumber>[2]): number | null => {
    const r = parseNumber(value(key), t, opts);
    if (!r.ok) {
      errors[key] = r.error;
      return null;
    }
    return r.value;
  };
  const valores: Record<string, number> = {};
  for (const v of vars) {
    const n = take(`init:${v.clave}`, { required: true });
    if (n !== null) valores[v.clave] = n;
  }
  const capIter = take("capIter", { required: true, integer: true, min: 1, max: MAX_ITERACIONES });
  const capRuns = take("capRuns", { required: true, integer: true, min: 1, max: MAX_CORRIDAS });
  const relax = take("relax", { required: true, relaxation: true });
  const stall = take("stall", { required: true, integer: true, min: 1, max: MAX_ITERACIONES });
  const tol = take("tol", { required: false, min: 0 });
  const seed = take("seed", { required: true, integer: true, min: 0, max: MAX_SEMILLA });
  if (Object.keys(errors).length > 0 || capIter === null || capRuns === null || relax === null) {
    return { errors, req: null };
  }
  if (stall === null || seed === null) return { errors, req: null };
  const req: CampaignRequest = {
    allocation_sha256: sha,
    valores_iniciales: valores,
    tope_iteraciones: capIter,
    tope_corridas: capRuns,
    relajacion: relax,
    k_estancada: stall,
    semilla: seed,
  };
  if (tol !== null) req.tol_por_defecto = tol;
  if (accel !== "ninguna") req.aceleracion = accel;
  return { errors, req };
}

/** Suma de `segundos` de todas las hojas, sólo si todas traen una estimación numérica. */
function secondsPerIteration(plan: CampaignPlan): number | null {
  const hojas = plan.coste?.hojas;
  if (!hojas || typeof hojas !== "object") return null;
  const costs = Object.values(hojas);
  if (costs.length === 0) return null;
  let total = 0;
  for (const c of costs) {
    const s = c && typeof c === "object" ? c.segundos : null;
    if (typeof s !== "number" || !Number.isFinite(s)) return null;
    total += s;
  }
  return total;
}

function formatDuration(seconds: number, locale: Locale): string {
  if (seconds < 90) return `${formatNumber(seconds, locale, 0)} s`;
  if (seconds < 90 * 60) return `${formatNumber(seconds / 60, locale, 1)} min`;
  return `${formatNumber(seconds / 3600, locale, 1)} h`;
}

// ── Piezas de presentación ───────────────────────────────────────────────────

const SECTION_LABEL: CSSProperties = {
  margin: 0,
  fontSize: 14,
  fontWeight: 600,
  lineHeight: 1.5,
  color: "var(--ink-primary)",
};

const FIELD_LABEL: CSSProperties = { fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };

function inputStyle(invalid: boolean, width: number | string = 160): CSSProperties {
  return {
    ...SYS_SELECT_STYLE,
    width,
    maxWidth: "100%",
    background: "var(--surface-1)",
    border: `1px solid ${invalid ? "var(--error)" : "var(--sys-control-border)"}`,
  };
}

function FieldError({ id, text }: { id: string; text: string | undefined }) {
  if (!text) return null;
  return (
    <span id={id} style={{ fontSize: 12, lineHeight: 1.4, color: ERROR_TEXT }}>
      {text}
    </span>
  );
}

function Section({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h3 style={SECTION_LABEL}>{label}</h3>
      {children}
    </section>
  );
}

function MessageList({ messages }: { messages: string[] }) {
  if (messages.length === 1) return <>{messages[0]}</>;
  return (
    <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 2 }}>
      {messages.map((m, i) => (
        <li key={i}>{m}</li>
      ))}
    </ul>
  );
}

// ── Componente ───────────────────────────────────────────────────────────────

export function CampaignLaunchWizard({
  open,
  name,
  version,
  systemName,
  spec,
  onClose,
  onLaunched,
}: CampaignLaunchWizardProps) {
  const t = useT();
  const { locale } = useLocale();
  const uid = useId();
  const [step, setStep] = useState<1 | 2>(1);

  // Asignaciones (sólo las íntegras) y «Generar asignación».
  const [allocTick, setAllocTick] = useState(0);
  const [allocLoad, setAllocLoad] = useState<{ tick: number; rows: AllocationRow[] | null } | null>(null);
  const [allocSha, setAllocSha] = useState("");
  const [generating, setGenerating] = useState(false);
  const [genErrors, setGenErrors] = useState<string[]>([]);

  // Pre-plan y formulario: los valores mostrados son el override del usuario o el defecto del servidor.
  const [pre, setPre] = useState<PrePlan | null>(null);
  const [overrides, setOverrides] = useState<Partial<Record<FieldKey, string>>>({});
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({});
  const [optionalOpen, setOptionalOpen] = useState(false);

  // Revisión y lanzamiento.
  const [reviewing, setReviewing] = useState(false);
  const [reviewErrors, setReviewErrors] = useState<string[]>([]);
  const [reviewed, setReviewed] = useState<Reviewed | null>(null);
  const [accel, setAccel] = useState<CampaignAcceleration>("ninguna");
  const [changed, setChanged] = useState(false);
  const [accepted, setAccepted] = useState<Record<string, boolean>>({});
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<{ stale: boolean; messages: string[] } | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      let rows: AllocationRow[] | null;
      try {
        rows = await listAllocations(name, version);
      } catch {
        rows = null;
      }
      if (!cancelled) setAllocLoad({ tick: allocTick, rows });
    })();
    return () => {
      cancelled = true;
    };
  }, [open, name, version, allocTick]);

  const allocLoading = allocLoad === null || allocLoad.tick !== allocTick;
  const integros = useMemo(() => (allocLoad?.rows ?? []).filter((r) => r.integro), [allocLoad]);
  // Con una sola asignación se preselecciona; con varias hay que elegir (no tienen fecha).
  const effectiveAlloc =
    allocSha && integros.some((r) => r.sha256 === allocSha)
      ? allocSha
      : integros.length === 1
        ? integros[0].sha256
        : "";

  useEffect(() => {
    if (!open || !effectiveAlloc) return;
    let cancelled = false;
    (async () => {
      let next: PrePlan;
      try {
        const res = await planCampaign(name, version, { allocation_sha256: effectiveAlloc });
        if ("ok" in res) next = { sha: effectiveAlloc, plan: res.plan, messages: [] };
        else if ("conflict" in res) next = { sha: effectiveAlloc, plan: null, messages: findingTexts([res.conflict]) };
        else next = { sha: effectiveAlloc, plan: null, messages: findingTexts(res.validationErrors) };
      } catch (e) {
        next = { sha: effectiveAlloc, plan: null, messages: [errorText(e, t)] };
      }
      if (!cancelled) setPre(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, name, version, effectiveAlloc, t]);

  const prePlan = pre && pre.sha === effectiveAlloc ? pre : null;
  const preLoading = effectiveAlloc !== "" && prePlan === null;
  const vars = useMemo(() => cutVariables(prePlan?.plan ?? null), [prePlan]);
  const defaults = useMemo(() => defaultsOf(prePlan?.plan ?? null), [prePlan]);
  const value = (key: FieldKey): string => overrides[key] ?? defaults[key] ?? "";
  const form = prePlan?.plan ? buildRequest(effectiveAlloc, vars, value, accel, t) : null;
  const errors: Partial<Record<FieldKey, string>> = form?.errors ?? {};

  const nodeName = useMemo(() => {
    const names = new Map((spec.product_tree ?? []).map((n) => [n.id, n.nombre || n.id]));
    return (id: string) => names.get(id) ?? id;
  }, [spec]);

  const busy = reviewing || launching || generating;

  /** Cualquier cambio del paso 1 tras revisar descarta el plan revisado (T-17-26). */
  const discardPlan = () => {
    if (reviewed) {
      setReviewed(null);
      setAccepted({});
      setChanged(true);
    }
    setLaunchError(null);
  };
  const edit = (key: FieldKey, v: string) => {
    setOverrides((o) => ({ ...o, [key]: v }));
    setTouched((o) => ({ ...o, [key]: true }));
    discardPlan();
  };
  const chooseAllocation = (sha: string) => {
    setAllocSha(sha);
    setOverrides({});
    setTouched({});
    setReviewErrors([]);
    discardPlan();
  };

  const generate = async () => {
    setGenerating(true);
    setGenErrors([]);
    try {
      const res = await generateAllocation(name, version);
      if ("ok" in res) {
        chooseAllocation(res.sha256);
        setAllocTick((n) => n + 1);
      } else {
        setGenErrors(findingTexts(res.validationErrors));
      }
    } catch (e) {
      setGenErrors([errorText(e, t)]);
    } finally {
      setGenerating(false);
    }
  };

  const review = async (req: CampaignRequest) => {
    setReviewing(true);
    setReviewErrors([]);
    setLaunchError(null);
    try {
      const res = await planCampaign(name, version, req);
      if ("ok" in res) {
        setReviewed({ req, plan: res.plan });
        setAccepted({});
        setChanged(false);
        setStep(2);
      } else if ("conflict" in res) {
        setReviewErrors(findingTexts([res.conflict]));
      } else {
        setReviewErrors(findingTexts(res.validationErrors));
      }
    } catch (e) {
      setReviewErrors([errorText(e, t)]);
    } finally {
      setReviewing(false);
    }
  };

  const launch = async () => {
    const planHash = reviewed?.plan.plan_hash;
    if (!reviewed || !planHash) return;
    const plan = reviewed.plan;
    const aceptar_deriva: Record<string, string> = {};
    for (const d of plan.deriva ?? []) if (accepted[d.node_id]) aceptar_deriva[d.node_id] = d.hash;
    setLaunching(true);
    setLaunchError(null);
    try {
      // La petición exacta que se revisó, con su plan_hash (D-269) y la deriva aceptada (D-270).
      const res = await launchCampaign(name, version, { ...reviewed.req, plan_hash: planHash, aceptar_deriva });
      if ("ok" in res) {
        const cid = res.status.campaign_id;
        toast.success(t("systems.launch.launched", { id: cid }));
        onLaunched(cid);
        onClose();
        return;
      }
      if ("conflict" in res) {
        setLaunchError({ stale: res.conflict.regla === "plan_obsoleto", messages: findingTexts([res.conflict]) });
      } else {
        setLaunchError({ stale: false, messages: findingTexts(res.validationErrors) });
      }
    } catch (e) {
      setLaunchError({ stale: false, messages: [errorText(e, t)] });
    } finally {
      setLaunching(false);
    }
  };

  // ── Paso 1 ─────────────────────────────────────────────────────────────────
  const reviewReasonId = `${uid}-review-reason`;
  const reviewReason = !effectiveAlloc
    ? t("systems.launch.needAllocation")
    : preLoading
      ? t("systems.common.loading")
      : !form
        ? t("systems.launch.preplanFailed")
        : !form.req
          ? t("systems.launch.fixErrors")
          : null;

  const numberField = (
    key: FieldKey,
    label: string,
    opts: { min?: number; max?: number; step?: number | "any"; width?: number },
  ) => {
    const id = `${uid}-${key}`;
    const errId = `${id}-err`;
    const err = touched[key] ? errors[key] : undefined;
    return (
      <label key={key} htmlFor={id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={FIELD_LABEL}>{label}</span>
        <input
          id={id}
          type="number"
          inputMode="decimal"
          className={FOCUS_RING}
          min={opts.min}
          max={opts.max}
          step={opts.step ?? "any"}
          value={value(key)}
          disabled={busy}
          aria-invalid={err ? true : undefined}
          aria-describedby={err ? errId : undefined}
          onChange={(e) => edit(key, e.target.value)}
          onBlur={() => setTouched((o) => ({ ...o, [key]: true }))}
          style={inputStyle(Boolean(err), opts.width)}
        />
        <FieldError id={errId} text={err} />
      </label>
    );
  };

  const allocationBlock = (() => {
    const selectId = `${uid}-allocation`;
    if (allocLoading && allocLoad === null) return <span style={FIELD_LABEL}>{t("systems.common.loading")}</span>;
    if (allocLoad?.rows === null) return <Notice tone="err">{t("systems.launch.allocationsFailed")}</Notice>;
    if (integros.length === 0) {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start" }}>
          <Notice tone="info">{t("systems.launch.noAllocation")}</Notice>
          <SysButton variant="secondary" size="compact" loading={generating} disabled={busy} onClick={() => void generate()}>
            {t("systems.launch.generate")}
          </SysButton>
          {genErrors.length ? (
            <Notice tone="err">
              <MessageList messages={genErrors} />
            </Notice>
          ) : null}
        </div>
      );
    }
    return (
      <label htmlFor={selectId} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={FIELD_LABEL}>{t("systems.launch.allocation")}</span>
        <select
          id={selectId}
          className={FOCUS_RING}
          style={{ ...SYS_SELECT_STYLE, background: "var(--surface-1)" }}
          value={effectiveAlloc}
          disabled={busy}
          required
          onChange={(e) => chooseAllocation(e.target.value)}
        >
          {integros.length > 1 ? (
            <option value="" disabled>
              {t("systems.launch.chooseAllocation")}
            </option>
          ) : null}
          {integros.map((r) => (
            <option key={r.sha256} value={r.sha256}>
              {t("systems.launch.allocationOption", { sha: truncHash(r.sha256), n: r.n_derivados })}
            </option>
          ))}
        </select>
      </label>
    );
  })();

  const initialBlock = (() => {
    if (!effectiveAlloc) return null;
    if (preLoading) return <span style={FIELD_LABEL}>{t("systems.common.loading")}</span>;
    if (!prePlan?.plan) {
      return (
        <Notice tone="err">
          {t("systems.launch.preplanFailed")}
          {prePlan?.messages.length ? (
            <div style={{ marginTop: 4 }}>
              <MessageList messages={prePlan.messages} />
            </div>
          ) : null}
        </Notice>
      );
    }
    return (
      <Section label={t("systems.launch.initial")}>
        {vars.length === 0 ? (
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
            {t("systems.launch.noInitial")}
          </p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr style={{ textAlign: "left" }}>
                <th style={{ ...FIELD_LABEL, padding: "4px 8px 4px 0" }}>{t("systems.launch.colVariable")}</th>
                <th style={{ ...FIELD_LABEL, padding: "4px 8px" }}>{t("systems.launch.colUnit")}</th>
                <th style={{ ...FIELD_LABEL, padding: "4px 0 4px 8px" }}>{t("systems.launch.colValue")}</th>
              </tr>
            </thead>
            <tbody>
              {vars.map((v) => {
                const key: FieldKey = `init:${v.clave}`;
                const id = `${uid}-${key}`;
                const errId = `${id}-err`;
                const err = touched[key] ? errors[key] : undefined;
                return (
                  <tr key={v.clave} style={{ borderTop: "1px solid var(--sys-divider)" }}>
                    <td style={{ padding: "6px 8px 6px 0", fontFamily: MONO, fontSize: 12, color: "var(--ink-primary)", wordBreak: "break-all" }}>
                      <label htmlFor={id}>{v.clave}</label>
                    </td>
                    <td style={{ padding: "6px 8px", fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)" }}>
                      {v.unidad || t("systems.common.none")}
                    </td>
                    <td style={{ padding: "6px 0 6px 8px" }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <input
                          id={id}
                          type="number"
                          inputMode="decimal"
                          step="any"
                          className={FOCUS_RING}
                          value={value(key)}
                          disabled={busy}
                          required
                          aria-invalid={err ? true : undefined}
                          aria-describedby={err ? errId : undefined}
                          onChange={(e) => edit(key, e.target.value)}
                          onBlur={() => setTouched((o) => ({ ...o, [key]: true }))}
                          style={inputStyle(Boolean(err))}
                        />
                        <FieldError id={errId} text={err} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Section>
    );
  })();

  const optionalId = `${uid}-optional`;
  const step1 = (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {allocationBlock}
      {initialBlock}
      {prePlan?.plan ? (
        <>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
            {numberField("capIter", t("systems.launch.capIterations"), { min: 1, max: MAX_ITERACIONES, step: 1 })}
            {numberField("capRuns", t("systems.launch.capRuns"), { min: 1, max: MAX_CORRIDAS, step: 1 })}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <button
              type="button"
              className={FOCUS_RING}
              aria-expanded={optionalOpen}
              aria-controls={optionalId}
              onClick={() => setOptionalOpen((o) => !o)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                alignSelf: "flex-start",
                padding: 0,
                background: "transparent",
                border: "none",
                color: "var(--ink-primary)",
                fontFamily: SANS,
                fontSize: 14,
                fontWeight: 600,
                lineHeight: 1.5,
                cursor: "pointer",
              }}
            >
              <ChevronRight
                size={16}
                aria-hidden
                style={{ transform: optionalOpen ? "rotate(90deg)" : "none", transition: "transform 120ms" }}
              />
              {t("systems.launch.optional")}
            </button>
            {/* Plegado: los campos siguen montados para que su validación cuente aunque no se vean. */}
            <div id={optionalId} hidden={!optionalOpen} style={{ display: optionalOpen ? "flex" : "none", flexWrap: "wrap", gap: 16 }}>
              {numberField("relax", t("systems.launch.relaxation"), { min: 0, max: 1 })}
              <label htmlFor={`${uid}-accel`} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={FIELD_LABEL}>{t("exploration.accel.label")}</span>
                <select
                  id={`${uid}-accel`}
                  className={FOCUS_RING}
                  value={accel}
                  disabled={busy}
                  onChange={(e) => {
                    setAccel(e.target.value as CampaignAcceleration);
                    discardPlan();
                  }}
                  style={inputStyle(false)}
                >
                  {(["ninguna", "aitken", "anderson"] as const).map((a) => (
                    <option key={a} value={a}>{t(`exploration.accel.${a}`)}</option>
                  ))}
                </select>
              </label>
              {numberField("stall", t("systems.launch.stall"), { min: 1, max: MAX_ITERACIONES, step: 1, width: 200 })}
              {numberField("tol", t("systems.launch.defaultTol"), { min: 0 })}
              {numberField("seed", t("systems.launch.seed"), { min: 0, max: MAX_SEMILLA, step: 1 })}
            </div>
            {!optionalOpen && (errors.relax || errors.stall || errors.tol || errors.seed) ? (
              <span style={{ fontSize: 12, lineHeight: 1.4, color: ERROR_TEXT }}>{t("systems.launch.fixErrors")}</span>
            ) : null}
          </div>
        </>
      ) : null}
      {changed && !reviewed ? <Notice tone="warn">{t("systems.launch.changed")}</Notice> : null}
      {reviewErrors.length ? (
        <Notice tone="err">
          <MessageList messages={reviewErrors} />
        </Notice>
      ) : null}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: 8 }}>
        {reviewReason ? (
          <span id={reviewReasonId} style={{ marginRight: "auto", fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
            {reviewReason}
          </span>
        ) : null}
        <SysButton variant="secondary" disabled={busy} onClick={onClose}>
          {t("systems.common.cancel")}
        </SysButton>
        <SysButton
          variant="primary"
          loading={reviewing}
          disabled={busy || reviewReason !== null}
          aria-describedby={reviewReason ? reviewReasonId : undefined}
          onClick={() => {
            if (form?.req) void review(form.req);
          }}
        >
          {t("systems.launch.review")}
        </SysButton>
      </div>
    </div>
  );

  // ── Paso 2 ─────────────────────────────────────────────────────────────────
  const goReasonId = `${uid}-go-reason`;
  const step2 = (() => {
    if (!reviewed) return null;
    const plan = reviewed.plan;
    const deriva = Array.isArray(plan.deriva) ? plan.deriva : [];
    const allAccepted = deriva.every((d) => accepted[d.node_id]);
    const launchable = plan.lanzable && Boolean(plan.plan_hash);
    const seconds = secondsPerIteration(plan);
    const avisos = findingTexts(Array.isArray(plan.avisos) ? plan.avisos : []);
    const errores = findingTexts(Array.isArray(plan.errores) ? plan.errores : []);
    const goReason = !launchable ? t("systems.launch.notLaunchable") : !allAccepted ? t("systems.launch.acceptHint") : null;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        {/* Prevuelo (24-14, D-489): sólo informa; no cambia la petición, el plan ni el lanzamiento. */}
        <CampaignPreflight name={name} version={version} active />
        <span
          style={{
            alignSelf: "flex-start",
            padding: "2px 8px",
            borderRadius: 999,
            background: "var(--surface-3)",
            fontFamily: MONO,
            fontSize: 12,
            lineHeight: 1.5,
            color: "var(--ink-primary)",
          }}
        >
          {t("agent.campaignRun.plan", { hash: truncHash(plan.plan_hash) })}
        </span>

        {!plan.lanzable ? (
          <Notice tone="err">
            {t("systems.launch.notLaunchable")}
            {errores.length ? (
              <div style={{ marginTop: 4 }}>
                <MessageList messages={errores} />
              </div>
            ) : null}
          </Notice>
        ) : null}

        <Section label={t("systems.launch.order")}>
          <ol style={{ margin: 0, paddingLeft: 22, display: "flex", flexDirection: "column", gap: 2, fontSize: 14, color: "var(--ink-primary)" }}>
            {(Array.isArray(plan.orden) ? plan.orden : []).map((id) => (
              <li key={id}>
                {nodeName(id)}{" "}
                <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-dim)" }}>{id}</span>
              </li>
            ))}
          </ol>
        </Section>

        <Section label={t("systems.launch.cost")}>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)" }}>
            {t("systems.launch.costValue", { n: formatNumber(plan.coste?.corridas_max ?? null, locale, 0) })}
            {seconds !== null ? ` · ${t("systems.launch.durationPerIteration", { d: formatDuration(seconds, locale) })}` : ""}
          </p>
        </Section>

        {avisos.length ? (
          <Section label={t("agent.campaignRun.warnings")}>
            <Notice tone="warn">
              <MessageList messages={avisos} />
            </Notice>
          </Section>
        ) : null}

        {deriva.length ? (
          <Section label={t("systems.launch.drift")}>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {deriva.map((d) => {
                const component = nodeName(d.node_id);
                const checkId = `${uid}-drift-${d.node_id}`;
                const cambios = Array.isArray(d.cambios) ? d.cambios.filter((c) => typeof c === "string") : [];
                return (
                  <div
                    key={d.node_id}
                    data-campaign-drift={d.node_id}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                      padding: "10px 12px",
                      borderRadius: 12,
                      background: "var(--surface-1)",
                      border: "1px solid rgba(245,158,11,0.35)",
                    }}
                  >
                    <span style={{ fontSize: 14, fontWeight: 600, color: "var(--ink-primary)" }}>
                      {component}{" "}
                      <span style={{ fontFamily: MONO, fontSize: 12, fontWeight: 400, color: "var(--ink-dim)" }}>{d.node_id}</span>
                    </span>
                    <span style={{ fontFamily: MONO, fontSize: 12, lineHeight: 1.5, color: "var(--warning)" }}>
                      {cambios.length ? cambios.join(" · ") : t("systems.common.none")}
                    </span>
                    <label htmlFor={checkId} style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14, color: "var(--ink-primary)", cursor: "pointer" }}>
                      <input
                        id={checkId}
                        type="checkbox"
                        className={FOCUS_RING}
                        checked={Boolean(accepted[d.node_id])}
                        disabled={launching}
                        required
                        onChange={(e) => setAccepted((a) => ({ ...a, [d.node_id]: e.target.checked }))}
                      />
                      {t("systems.launch.accept", { component })}
                    </label>
                  </div>
                );
              })}
            </div>
          </Section>
        ) : null}

        {launchError ? (
          <Notice tone="err">
            {launchError.stale ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start" }}>
                <span>{t("systems.launch.stale")}</span>
                <SysButton
                  variant="secondary"
                  size="compact"
                  loading={reviewing}
                  disabled={busy}
                  onClick={() => void review(reviewed.req)}
                >
                  {t("systems.launch.reReview")}
                </SysButton>
              </div>
            ) : (
              <MessageList messages={launchError.messages.length ? launchError.messages : [t("systems.launch.requestFailed")]} />
            )}
          </Notice>
        ) : null}
        {reviewErrors.length ? (
          <Notice tone="err">
            <MessageList messages={reviewErrors} />
          </Notice>
        ) : null}

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: 8 }}>
          {goReason ? (
            <span id={goReasonId} style={{ marginRight: "auto", fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
              {goReason}
            </span>
          ) : null}
          <SysButton variant="secondary" disabled={launching || reviewing} onClick={() => setStep(1)}>
            {t("systems.launch.back")}
          </SysButton>
          <SysButton
            variant="primary"
            loading={launching}
            disabled={reviewing || goReason !== null}
            aria-describedby={goReason ? goReasonId : undefined}
            onClick={() => void launch()}
          >
            {t("systems.launch.go")}
          </SysButton>
        </div>
      </div>
    );
  })();

  const showStep2 = step === 2 && reviewed !== null;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o && !launching && !reviewing) onClose();
      }}
    >
      <DialogContent
        className="sm:max-w-[720px]"
        style={{
          background: "var(--surface-2)",
          color: "var(--ink-primary)",
          borderRadius: 20,
          padding: 24,
          maxHeight: "90vh",
          overflowY: "auto",
          fontFamily: SANS,
        }}
      >
        <DialogHeader>
          <DialogTitle style={{ fontFamily: SANS, fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>
            {t("systems.launch.title", { system: systemName, n: version.replace(/^v/i, "") })}
          </DialogTitle>
          <DialogDescription style={{ fontFamily: SANS, fontSize: 12, fontWeight: 600, color: "var(--ink-muted)" }}>
            {showStep2 ? t("systems.launch.step2") : t("systems.launch.step1")}
          </DialogDescription>
        </DialogHeader>
        {showStep2 ? step2 : step1}
      </DialogContent>
    </Dialog>
  );
}
