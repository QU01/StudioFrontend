"use client";

// PhyGenericView (08-12, UI-SPEC §S2) — la superficie ÚNICA de los modelos Phy,
// dirigida por schema (D-134, D-39, PHYF-5). Secciones apiladas con riel de
// etapas persistente (no wizard): las seis etapas existen siempre, en orden, y
// cada `Panel` lleva su número en el título.
//
// La etapa 1 (Especificación) se construye ÍNTEGRAMENTE desde
// `GET /api/phy-models/{id}/spec-schema`: campos por `type`, avisos de
// procedencia, slots tipados por `kind` (SlotRenderer) y el bloque de fidelidad/
// coste/presupuesto/estrategia + CTA "Diseñar". Defaults y unidades vienen
// SIEMPRE del schema; aquí no hay ninguna rama por id de modelo (V1).
// Las etapas 2–6 son componentes de etapa (`stages/*`, 08-13) dirigidos por el
// snapshot de corrida, la traza y el schema; esta vista sólo orquesta el estado
// (polling, cancelación, evaluación de θ) y el riel.
//
// Todo texto del backend (reason, note, provenance, errores 422) se pinta como
// texto React escapado — jamás HTML (T-08-44).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, History } from "lucide-react";
import type {
  PhyDerivedFrom,
  PhyDesignVar,
  PhyEvalResponse,
  PhyField,
  PhyProvenance,
  PhyRunSnapshot,
  PhySchema,
  PhySchemaError,
  PhySearchOption,
  PhySlot,
  PhyTrace,
  PhyValidationError,
} from "@/lib/phyModels";
import {
  cancelPhyRun,
  derivePhyCandidateRun,
  evaluatePhyTheta,
  fetchPhySchema,
  fetchPhyRun,
  getPhyRun,
  getPhyTrace,
  launchPhyRun,
} from "@/lib/phyModels";
import { Badge, Notice, Panel, PanelHeader, inputStyle, labelStyle, monoStyle } from "./ui";
import { RunStage } from "./stages/RunStage";
import { CandidateStage } from "./stages/CandidateStage";
import { TreeStage } from "./stages/TreeStage";
import { GeometryStage, type GeometryStageStatus } from "./stages/GeometryStage";
import { ReportStage } from "./stages/ReportStage";
import { fmtDuration } from "./stages/common";
import {
  PhyStageRail,
  phyStageElementId,
  type PhyStageId,
  type PhyStageState,
} from "./PhyStageRail";
import { SlotRenderer, slotKey, type SlotContext } from "./slots/SlotRenderer";
import { defaultFamily } from "./slots/ChoiceFamilySlot";

const POLL_INTERVAL_MS = 3000;
/** Sondeos fallidos seguidos antes de avisar: uno suelto es un tropiezo de red. */
const POLL_FAILURES_TO_WARN = 3;

export { fmtDuration };

/** Por qué no llegó el snapshot: sólo el 404 dice que la corrida no existe. */
function runFetchReason(status: number | null): string {
  return status === null ? "el backend no contesta" : `el backend respondió con el error ${status}`;
}

/** Una corrida sigue viva mientras optimiza o cancela. */
function isLive(status: PhyRunSnapshot["status"] | null | undefined): boolean {
  return status === "running" || status === "cancelling";
}

const HAIRLINE = "1px solid rgba(255,255,255,0.10)";

const ghostButtonStyle: React.CSSProperties = {
  background: "transparent",
  color: "var(--ink-muted)",
  border: "1px solid var(--surface-3)",
  cursor: "pointer",
};

const GHOST_CLASS =
  "flex items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]";

const displayStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-display)",
  fontSize: "24px",
  fontWeight: 600,
  color: "var(--ink-primary)",
  letterSpacing: "0.04em",
  lineHeight: 1.15,
};

const bodyStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "14px",
  color: "var(--ink-muted)",
  lineHeight: 1.5,
};

const helpStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "12px",
  color: "var(--ink-dim)",
  lineHeight: 1.5,
};

const errorTextStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "12px",
  color: "var(--error)",
  lineHeight: 1.5,
};

// ── Helpers de formulario (sin ramas por modelo) ──────────────────────────────

/** Serializa un valor de `snapshot.config` al formulario (texto), sin inventar. */
function serializeConfigValue(v: unknown): string {
  if (v == null) return "";
  if (Array.isArray(v)) return JSON.stringify(v);
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** Serializa el default del schema al valor de formulario (texto). */
function serializeDefault(f: PhyField): string {
  if (f.default == null) return "";
  if (Array.isArray(f.default)) return JSON.stringify(f.default);
  return String(f.default);
}

/**
 * Familia de control de un campo. Los schemas reales declaran alias del mismo
 * tipo (`integer`/`float` → numérico, `boolean` → bool, `string` → texto); un
 * tipo que no se conoce se edita como texto y nunca se oculta.
 */
type FieldKind = "number" | "choice" | "profile" | "bool" | "path" | "text";
function fieldKind(f: PhyField): FieldKind {
  switch (String(f.type)) {
    case "number":
    case "integer":
    case "int":
    case "float":
      return "number";
    case "choice":
    case "enum":
      return f.choices?.length ? "choice" : "text";
    case "profile":
      return "profile";
    case "bool":
    case "boolean":
      return "bool";
    case "path":
      return "path";
    default:
      return "text";
  }
}

function fmtBound(v: number): string {
  if (!Number.isFinite(v)) return "—";
  const abs = Math.abs(v);
  if (abs !== 0 && (abs < 1e-3 || abs >= 1e6)) return v.toExponential(2);
  return Number(v.toPrecision(4)).toString();
}

/** `fuera de rango: {lo}–{hi} {unidad}` si el campo declara rango y el valor lo viola. */
function rangeError(f: PhyField, raw: string): string | null {
  if (fieldKind(f) !== "number" || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return "no es un número";
  if (String(f.type) === "integer" && !Number.isInteger(n)) return "debe ser un entero";
  const lo = typeof f.min === "number" ? f.min : null;
  const hi = typeof f.max === "number" ? f.max : null;
  if (lo == null && hi == null) return null;
  if ((lo != null && n < lo) || (hi != null && n > hi)) {
    const unit = f.unit ? ` ${f.unit}` : "";
    return `fuera de rango: ${lo == null ? "−∞" : fmtBound(lo)}–${hi == null ? "∞" : fmtBound(hi)}${unit}`;
  }
  return null;
}

function profileError(f: PhyField, raw: string): string | null {
  if (fieldKind(f) !== "profile" || raw === "") return null;
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? null : "no es una tabla";
  } catch {
    return "no es una tabla válida";
  }
}

/** Fuentes y nota de un aviso de procedencia (estático o dinámico) sin reformular. */
function provenanceParts(p: PhyProvenance): { sources: string[]; note: string | null } {
  const dyn =
    p.value && typeof p.value === "object"
      ? (p.value as { sources?: unknown; note?: unknown })
      : null;
  const sources = Array.isArray(p.sources)
    ? p.sources.map(String)
    : Array.isArray(dyn?.sources)
      ? (dyn.sources as unknown[]).map(String)
      : p.source && !dyn
        ? [String(p.source)]
        : [];
  const note =
    typeof p.note === "string" ? p.note : typeof dyn?.note === "string" ? dyn.note : null;
  return { sources, note };
}

/** Segmentos consecutivos del schema por `group` (el orden del schema manda). */
function segmentFields(fields: PhyField[]): { group: string | null; fields: PhyField[] }[] {
  const out: { group: string | null; fields: PhyField[] }[] = [];
  for (const f of fields) {
    const group = f.group ?? null;
    const last = out[out.length - 1];
    if (last && last.group === group) last.fields.push(f);
    else out.push({ group, fields: [f] });
  }
  return out;
}

/** `cfg.sibling_run` de un snapshot guardado → `{model_id, run_id}` o null (sin inventar). */
function readSiblingRun(raw: unknown): { model_id: string; run_id: string } | null {
  if (!raw || typeof raw !== "object") return null;
  const { model_id, run_id } = raw as { model_id?: unknown; run_id?: unknown };
  return typeof model_id === "string" && model_id && typeof run_id === "string" && run_id
    ? { model_id, run_id }
    : null;
}

// ── Vista ─────────────────────────────────────────────────────────────────────

export interface PhyGenericViewProps {
  modelId: string;
  modelName: string;
  /** Directorio de la fuente portada (`Phy-Models/{dir}`), para el copy de error. */
  modelDir?: string | null;
  active: boolean;
  /**
   * Corrida a reabrir desde el historial (D-136): restaura spec (sólo lectura),
   * candidato, árbol, geometría y reporte con el riel en sus estados reales.
   */
  initialRunId?: string | null;
  /**
   * Nombres de modelo del índice (`id → nombre`), para el copy de los slots que
   * nombran otros modelos (`sibling_run`). Sin índice se muestra el id.
   */
  modelNames?: Record<string, string>;
  /**
   * Usar la corrida abierta como corrida hermana de otro modelo. Declarada para
   * el contenedor; el flujo de acople vigente (D-144) es elegir la fila desde el
   * slot `sibling_run` del modelo receptor, así que la vista no la invoca.
   */
  onUseAsSibling?: (run: { model_id: string; run_id: string }) => void;
  onOpenHistory: () => void;
  onBack: () => void;
}

export function PhyGenericView({
  modelId,
  modelName,
  modelDir,
  active,
  initialRunId,
  modelNames,
  onOpenHistory,
  onBack,
}: PhyGenericViewProps) {
  const [schema, setSchema] = useState<PhySchema | null>(null);
  const [schemaError, setSchemaError] = useState<PhySchemaError | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [form, setForm] = useState<Record<string, string>>({});
  const [family, setFamilyState] = useState<string | null>(null);
  const [fixedVars, setFixedVars] = useState<Record<string, string>>({});
  const [resultFields, setResultFields] = useState<Record<string, string>>({});
  const [budget, setBudget] = useState<string>("quick");
  const [fidelity, setFidelity] = useState<string>("");
  // Opt-in de coste: lo marca el usuario y se resetea al cambiar fidelidad,
  // presupuesto o familia (un "sí" al coste de una config no vale para otra).
  const [acceptCost, setAcceptCost] = useState(false);
  const [search, setSearch] = useState<string | null>(null);
  // Corrida hermana (D-144): sólo `{model_id, run_id}`; el backend valida y acopla.
  const [siblingRun, setSiblingRun] = useState<{ model_id: string; run_id: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [run, setRun] = useState<PhyRunSnapshot | null>(null);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [activeStage, setActiveStage] = useState<PhyStageId>("spec");
  const [cancelling, setCancelling] = useState(false);
  const [trace, setTrace] = useState<PhyTrace | null>(null);
  // Corrida cuya traza ya se pidió al menos una vez: `cargando` se DERIVA
  // (run distinto ⇒ aún no) en vez de resetearse dentro del efecto.
  const [traceCheckedFor, setTraceCheckedFor] = useState<string | null>(null);
  // Evaluación directa de θ: un solo estado para el candidato y el árbol; el
  // resultado se pinta en la etapa que lo pidió.
  const [evaluating, setEvaluating] = useState(false);
  const [evalResult, setEvalResult] = useState<PhyEvalResponse | null>(null);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [evalOrigin, setEvalOrigin] = useState<"candidate" | "tree">("candidate");
  // Candidato del árbol que se está convirtiendo en diseño de trabajo.
  const [usingIndex, setUsingIndex] = useState<number | null>(null);
  const [useError, setUseError] = useState<string | null>(null);
  // Estado agregado de la etapa Geometría (lo reporta GeometryStage) para el riel.
  const [geometryStatus, setGeometryStatus] = useState<GeometryStageStatus>("idle");
  // Corrida reabierta desde el historial: etapa 1 en sólo lectura hasta
  // `Editar y re-lanzar`; `Badge dim` `corrida guardada` en la etapa 2.
  const [reopened, setReopened] = useState(false);
  const [reopenError, setReopenError] = useState<string | null>(null);
  // Sondeo que falla varias veces seguidas: lo pintado es el último estado conocido.
  const [pollError, setPollError] = useState<{ runId: string; status: number | null } | null>(null);

  // ── Carga del schema cuando la vista está activa (una vez por modelo) ───────
  const loadedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!active || (loadedRef.current === modelId && reloadTick === 0)) return;
    let cancelled = false;
    (async () => {
      const { schema: sch, error } = await fetchPhySchema(modelId);
      if (cancelled) return;
      if (!sch) {
        setSchemaError(error);
        return;
      }
      // El ref se marca SOLO tras un fetch exitoso NO cancelado (bug StrictMode
      // documentado en PhyModelsView; heredado de la vista legacy de Phy-CC).
      loadedRef.current = modelId;
      setSchemaError(null);
      setSchema(sch);
      setForm(Object.fromEntries(sch.fields.map((f) => [f.name, serializeDefault(f)])));
      const famSlot = (sch.slots ?? []).find((s) => s.kind === "choice_family") ?? null;
      setFamilyState(famSlot ? defaultFamily(famSlot, sch) : null);
      setFixedVars({});
      setResultFields({});
      setFieldErrors({});
      setFidelity(sch.fidelity.default);
      const presets = Object.keys(sch.budget ?? {});
      setBudget(presets.includes("quick") ? "quick" : (presets[0] ?? "quick"));
      setSearch(sch.search?.default ?? null);
      setAcceptCost(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [active, modelId, reloadTick]);

  // ── Reabrir una corrida guardada (D-136, UI-SPEC §S3) ───────────────────────
  // Con el schema cargado y un `initialRunId`, el snapshot restaura el
  // formulario desde `config` (sólo los campos que el schema conoce), la
  // fidelidad/presupuesto/estrategia/familia/variables clavadas, y deja que
  // las etapas 4–6 restauren lo suyo (traza, invocaciones, entregables).
  const reopenedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!active || !schema || !initialRunId || reopenedRef.current === initialRunId) return;
    let cancelled = false;
    (async () => {
      const { run: snap, status } = await fetchPhyRun(modelId, initialRunId);
      if (cancelled) return;
      reopenedRef.current = initialRunId;
      if (!snap) {
        setReopenError(
          status === 404
            ? `No se encontró la corrida ${initialRunId} de ${modelName}: puede haberse borrado del disco.`
            : `No se pudo abrir la corrida ${initialRunId} de ${modelName}: ${runFetchReason(status)}. Sus archivos no se han tocado.`,
        );
        return;
      }
      const cfg = (snap.config ?? {}) as Record<string, unknown>;
      setForm(
        Object.fromEntries(
          schema.fields.map((f) => [
            f.name,
            f.name in cfg ? serializeConfigValue(cfg[f.name]) : serializeDefault(f),
          ]),
        ),
      );
      const famSlot = (schema.slots ?? []).find((sl) => sl.kind === "choice_family") ?? null;
      if (famSlot) {
        const famField =
          typeof famSlot.field === "string" && famSlot.field ? famSlot.field : "family";
        const fam = cfg[famField];
        setFamilyState(
          typeof fam === "string" && fam
            ? fam
            : (snap.family ?? snap.result?.family ?? defaultFamily(famSlot, schema)),
        );
      }
      const fixed = cfg["fixed_vars"];
      setFixedVars(
        fixed && typeof fixed === "object"
          ? Object.fromEntries(
              Object.entries(fixed as Record<string, unknown>).map(([k, v]) => [k, String(v ?? "")]),
            )
          : {},
      );
      const fid = typeof cfg["fidelity"] === "string" ? (cfg["fidelity"] as string) : snap.fidelity;
      setFidelity(fid ?? schema.fidelity.default);
      const presets = Object.keys(schema.budget ?? {});
      const bud = typeof cfg["budget"] === "string" ? (cfg["budget"] as string) : null;
      if (bud && presets.includes(bud)) setBudget(bud);
      const srch = typeof cfg["search"] === "string" ? (cfg["search"] as string) : snap.search;
      setSearch(srch ?? schema.search?.default ?? null);
      setSiblingRun(readSiblingRun(cfg["sibling_run"]));
      setAcceptCost(false);
      setFieldErrors({});
      setLaunchError(null);
      setTrace(null);
      setEvalResult(null);
      setEvalError(null);
      setCancelling(false);
      setGeometryStatus("idle");
      setReopenError(null);
      setRun(snap);
      setReopened(true);
      setActiveStage(snap.result ? "candidate" : "run");
    })();
    return () => {
      cancelled = true;
    };
  }, [active, schema, modelId, modelName, initialRunId]);

  // Polling del snapshot mientras corre (patrón `cancelled` guard heredado de la
  // vista legacy de Phy-RP, retirada en 08-16).
  // Al terminar con resultado, la etapa activa pasa al candidato.
  useEffect(() => {
    if (!active || !run || !isLive(run.status)) return;
    const runId = run.run_id;
    let cancelled = false;
    let failures = 0;
    const poll = setInterval(async () => {
      const { run: snap, status } = await fetchPhyRun(modelId, runId);
      if (cancelled) return;
      if (!snap) {
        failures += 1;
        if (failures >= POLL_FAILURES_TO_WARN) setPollError({ runId, status });
        return;
      }
      setPollError(null);
      setRun(snap);
      if (!isLive(snap.status)) {
        setCancelling(false);
        if (snap.result) setActiveStage("candidate");
      }
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, [active, modelId, run]);

  // Traza del optimizador: a mitad de frecuencia mientras corre (la fuente
  // reescribe el checkpoint por ronda) y una vez más al terminar. Sólo si el
  // modelo declara traza: sin ella no hay nada que pedir (404 honesto).
  const traceAvailable = schema?.trace?.available !== false;
  useEffect(() => {
    if (!active || !run || !traceAvailable) return;
    const runId = run.run_id;
    let cancelled = false;
    const load = async () => {
      const t = await getPhyTrace(modelId, runId);
      if (cancelled) return;
      setTraceCheckedFor(runId);
      if (t) setTrace(t);
    };
    load();
    if (!isLive(run.status)) return;
    const poll = setInterval(load, POLL_INTERVAL_MS * 2);
    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, [active, modelId, run, traceAvailable]);

  const traceLoading = Boolean(run) && traceAvailable && traceCheckedFor !== run?.run_id && !trace;

  // Cancelación cooperativa: el polling refleja el estado final; el flag sólo
  // pinta `cancelando…` mientras tanto (refresco inmediato para verlo ya).
  const onCancel = useCallback(async () => {
    if (!run) return;
    setCancelling(true);
    await cancelPhyRun(modelId, run.run_id);
    const snap = await getPhyRun(modelId, run.run_id);
    if (snap) setRun(snap);
  }, [modelId, run]);

  const runEvaluation = useCallback(
    async (
      origin: "candidate" | "tree",
      family: string | null,
      theta: Record<string, number> | number[],
      fidelity: string,
    ) => {
      setEvaluating(true);
      setEvalOrigin(origin);
      setEvalError(null);
      const res = await evaluatePhyTheta(modelId, {
        theta,
        fidelity,
        ...(family ? { family } : {}),
      });
      setEvaluating(false);
      if ("error" in res) {
        setEvalResult(null);
        setEvalError(res.error);
        return;
      }
      setEvalResult(res.data);
    },
    [modelId],
  );
  const onEvaluateFromCandidate = useCallback(
    (family: string | null, theta: Record<string, number>, fidelity: string) =>
      runEvaluation("candidate", family, theta, fidelity),
    [runEvaluation],
  );
  // El árbol evalúa al suelo de la escalera: reevaluar un punto es barato ahí y
  // el resultado declara su fidelidad real (mismo criterio que la vista legacy
  // de Phy-RP, retirada en 08-16).
  const onEvaluateFromTree = useCallback(
    (family: string, theta: number[]) =>
      runEvaluation("tree", family, theta, schema?.fidelity?.options?.[0]?.value ?? "L0"),
    [runEvaluation, schema],
  );

  // Elegir candidato cambia la corrida ABIERTA por su derivada (o de vuelta a la de
  // origen): todas las etapas se direccionan por `run_id`, así que siguen al diseño.
  const openDesign = useCallback((snap: PhyRunSnapshot) => {
    setEvalResult(null);
    setEvalError(null);
    setGeometryStatus("idle");
    setRun(snap);
  }, []);
  const runId = run?.run_id ?? null;
  const currentRunRef = useRef<string | null>(null);
  useEffect(() => {
    currentRunRef.current = runId;
  }, [runId]);
  const onUseCandidate = useCallback(
    async (index: number, theta: number[]) => {
      if (!runId) return;
      setUsingIndex(index);
      setUseError(null);
      const res = await derivePhyCandidateRun(modelId, runId, index, theta);
      setUsingIndex(null);
      if (currentRunRef.current !== runId) return; // se abrió otra corrida mientras tanto
      if ("error" in res) {
        setUseError(res.error);
        return;
      }
      openDesign(res.run);
    },
    [modelId, runId, openDesign],
  );
  const originId = run?.derived_from?.run_id ?? null;
  const onBackToRecommended = useCallback(async () => {
    if (!originId) return;
    setUseError(null);
    const snap = await getPhyRun(modelId, originId);
    if (currentRunRef.current !== runId) return;
    if (snap) openDesign(snap);
    else setUseError(`No se pudo abrir la corrida de origen ${originId}.`);
  }, [modelId, originId, runId, openDesign]);

  const retry = useCallback(() => {
    setSchema(null);
    setSchemaError(null);
    setReloadTick((t) => t + 1);
  }, []);

  const setField = useCallback((name: string, value: string) => {
    setForm((prev) => ({ ...prev, [name]: value }));
    setFieldErrors((prev) => {
      if (!(name in prev)) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
  }, []);

  const resetCostAck = useCallback(() => setAcceptCost(false), []);

  // Cambiar de familia reconstruye el sub-formulario (filtro por `field.family`)
  // y vacía las variables clavadas (son del vector de la familia anterior).
  const setFamily = useCallback((next: string | null) => {
    setFamilyState(next);
    setFixedVars({});
    setFieldErrors({});
  }, []);

  const setResultField = useCallback((key: string, value: string) => {
    setResultFields((prev) => ({ ...prev, [key]: value }));
  }, []);

  // ── Derivados del schema ────────────────────────────────────────────────────
  const slots = useMemo<PhySlot[]>(() => schema?.slots ?? [], [schema]);
  const familySlot = useMemo(
    () => slots.find((s) => s.kind === "choice_family") ?? null,
    [slots],
  );
  const familyField = familySlot
    ? typeof familySlot.field === "string" && familySlot.field
      ? familySlot.field
      : "family"
    : null;

  /** Variables de diseño de la familia activa (o el único vector si no hay familias). */
  const designVars = useMemo<PhyDesignVar[]>(() => {
    const dv = schema?.design_vars;
    if (!dv) return [];
    if (family && Array.isArray(dv[family])) return dv[family];
    const first = Object.values(dv).find((rows) => Array.isArray(rows));
    return first ?? [];
  }, [schema, family]);

  /** Campos visibles: sin familia o de la familia activa; el del slot de familia lo pinta el slot. */
  const visibleFields = useMemo<PhyField[]>(() => {
    if (!schema) return [];
    return schema.fields.filter(
      (f) => (!f.family || !family || f.family === family) && f.name !== familyField,
    );
  }, [schema, family, familyField]);

  /** Campos obligatorios vacíos o inválidos (deshabilitan el CTA con su cuenta). */
  const invalidFields = useMemo(() => {
    const out: string[] = [];
    for (const f of visibleFields) {
      const raw = form[f.name] ?? "";
      if (raw === "" && !f.optional && fieldKind(f) !== "bool") out.push(f.name);
      else if (rangeError(f, raw) || profileError(f, raw)) out.push(f.name);
    }
    return out;
  }, [visibleFields, form]);

  const slotCtx: SlotContext | null = schema
    ? {
        modelId,
        schema,
        form,
        setField,
        fixedVars,
        setFixedVars,
        designVars,
        family,
        setFamily,
        resetCostAck,
        resultFields,
        setResultField,
        siblingRun,
        setSiblingRun,
        modelNames: modelNames ?? {},
        run,
      }
    : null;

  // ── Estados del riel ───────────────────────────────────────────────────────
  const geometryState = schema?.geometry?.state;
  const reportAvailable =
    !schema?.capabilities?.length || schema.capabilities.includes("report");
  // Los CLIs Phy no producen un veredicto propio: el gate D-98 en la UI es
  // "corrida terminada con θ"; el enforcement duro es el 409 server-side.
  const verdictOk =
    run?.status === "done" && Object.keys(run.result?.theta ?? {}).length > 0;
  const stageStates: Record<PhyStageId, PhyStageState> = {
    spec: run ? "complete" : "active",
    run: run
      ? isLive(run.status)
        ? "active"
        : run.status === "done"
          ? "complete"
          : run.status === "failed" || run.status === "interrupted"
            ? "degraded"
            : "pending"
      : "pending",
    candidate: run?.result ? "complete" : "pending",
    tree: !traceAvailable ? "not_applicable" : trace ? "complete" : "pending",
    geometry:
      geometryState === "not_supported"
        ? "not_applicable"
        : geometryState === "missing_cad" ||
            geometryStatus === "unavailable" ||
            geometryStatus === "error"
          ? "degraded"
          : geometryStatus === "ok"
            ? "complete"
            : geometryStatus === "running"
              ? "active"
              : "pending",
    report: !reportAvailable ? "not_applicable" : run?.status === "done" ? "complete" : "pending",
  };
  const stageReasons: Partial<Record<PhyStageId, string>> = {
    tree: schema?.trace?.reason ?? undefined,
    geometry: schema?.geometry?.reason ?? undefined,
    report: !reportAvailable ? "el modelo no declara la capacidad de reporte" : undefined,
  };

  // ── Lanzamiento (S2.3) ──────────────────────────────────────────────────────
  const onLaunch = useCallback(async () => {
    if (!schema) return;
    setLaunching(true);
    setLaunchError(null);
    setFieldErrors({});
    const preset = schema.budget?.[budget] ?? {};
    const cfg: Record<string, unknown> = {
      fidelity,
      budget,
      ...preset,
      accept_cost: acceptCost,
      seed: 71,
    };
    for (const f of visibleFields) {
      const raw = form[f.name];
      if (raw === undefined || raw === "") continue;
      const kind = fieldKind(f);
      if (kind === "number") {
        const n = Number(raw);
        if (Number.isFinite(n)) cfg[f.name] = n;
      } else if (kind === "bool") {
        cfg[f.name] = raw === "true";
      } else if (kind === "profile") {
        try {
          cfg[f.name] = JSON.parse(raw);
        } catch {
          setFieldErrors({ [f.name]: "no es una tabla válida" });
          setLaunchError(`El campo "${f.label}" no es una tabla válida.`);
          setLaunching(false);
          return;
        }
      } else {
        cfg[f.name] = raw;
      }
    }
    if (familyField && family) cfg[familyField] = family;
    // Sólo las variables con valor: una clavada vacía significa "que la optimice".
    const fixed: Record<string, number> = {};
    for (const [name, raw] of Object.entries(fixedVars)) {
      if (raw === "") continue;
      const n = Number(raw);
      if (Number.isFinite(n)) fixed[name] = n;
    }
    if (Object.keys(fixed).length) cfg["fixed_vars"] = fixed;
    if (search) cfg["search"] = search;
    if (siblingRun) cfg["sibling_run"] = siblingRun;

    const res = await launchPhyRun(modelId, cfg);
    setLaunching(false);
    if (res === null) {
      setLaunchError("no se pudo lanzar la corrida");
      return;
    }
    if ("errors" in res) {
      const byField: Record<string, string> = {};
      for (const e of res.errors as PhyValidationError[]) {
        if (e.campo && !(e.campo in byField)) byField[e.campo] = e.mensaje;
      }
      setFieldErrors(byField);
      setLaunchError(res.errors.map((e) => `${e.campo}: ${e.mensaje}`).join(" · "));
      return;
    }
    setTrace(null);
    setEvalResult(null);
    setEvalError(null);
    setCancelling(false);
    setGeometryStatus("idle");
    setReopened(false);
    setRun({ run_id: res.run_id, model_id: modelId, status: "running", fidelity });
    setActiveStage("run");
    if (typeof document !== "undefined") {
      document
        .getElementById(phyStageElementId("run"))
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [
    schema,
    budget,
    fidelity,
    acceptCost,
    visibleFields,
    form,
    familyField,
    family,
    fixedVars,
    search,
    siblingRun,
    modelId,
  ]);

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col gap-6 p-6">
      {/* Cabecera: navegación, nombre, dominio y encuadre honesto ARRIBA */}
      <header className="flex flex-col gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" onClick={onBack} className={GHOST_CLASS} style={ghostButtonStyle}>
            <ArrowLeft size={14} /> Phy Models
          </button>
          <button
            type="button"
            onClick={onOpenHistory}
            className={GHOST_CLASS}
            style={ghostButtonStyle}
          >
            <History size={14} /> Corridas Phy
          </button>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <h1 style={displayStyle}>{modelName}</h1>
          {schema?.model?.domain ? (
            <span style={{ ...labelStyle, color: "var(--electric)" }}>{schema.model.domain}</span>
          ) : null}
        </div>
        {schema ? (
          <span style={{ ...bodyStyle, color: "var(--warning)" }}>
            candidato preliminar — degradaciones declaradas por candidato
            {schema.honesty?.note ? ` · ${schema.honesty.note}` : ""}
          </span>
        ) : null}
      </header>

      {reopenError ? <Notice tone="err">{reopenError}</Notice> : null}
      {pollError && run && pollError.runId === run.run_id && isLive(run.status) ? (
        <Notice tone="warn">
          {`No se puede consultar la corrida ${run.run_id}: ${runFetchReason(pollError.status)}. ` +
            "Lo que se ve es el último estado recibido; la corrida puede haber terminado. Se sigue reintentando."}
        </Notice>
      ) : null}

      {schema === null && schemaError === null ? (
        <span style={{ ...monoStyle, fontSize: "13px" }}>Cargando el spec de {modelName}…</span>
      ) : schema === null ? (
        <SchemaUnavailable
          modelName={modelName}
          modelDir={modelDir ?? modelId}
          error={schemaError}
          onRetry={retry}
        />
      ) : (
        <>
        {/* Slots de stage "explorer" (World4, F10): una vista propia del modelo, a todo el
            ancho y antes del riel; el resto de etapas sigue igual debajo. */}
        {slotCtx
          ? slots.map((s, i) =>
              s.stage === "explorer" ? (
                <SlotRenderer key={slotKey(s, i)} slot={s} ctx={slotCtx} index={i} />
              ) : null,
            )
          : null}
        <div className="flex flex-col gap-6 xl:flex-row xl:gap-8">
          <PhyStageRail
            states={stageStates}
            active={activeStage}
            reasons={stageReasons}
            onSelect={setActiveStage}
          />

          <div className="flex min-w-0 flex-1 flex-col gap-6">
            {/* Cada etapa vive en un contenedor con id="phy-stage-{id}"
                (phyStageElementId): es el destino del scroll del riel. */}
            {/* ── 1 · Especificación ─────────────────────────────────────── */}
            <div id={phyStageElementId("spec")} className="scroll-mt-6">
              <Panel>
                <PanelHeader title="1 · Especificación">
                  <span style={{ ...monoStyle, fontSize: "12px" }}>
                    los mismos campos que pide la CLI
                  </span>
                  <Badge tone="dim">{schema.source}</Badge>
                  {reopened ? <Badge tone="dim">sólo lectura · corrida guardada</Badge> : null}
                </PanelHeader>

                {/* Avisos de procedencia: antes de cualquier campo, texto del backend. */}
                {(schema.provenance ?? []).map((p, i) => {
                  const { sources, note } = provenanceParts(p);
                  return (
                    <Notice key={`${p.title}-${i}`} tone="warn">
                      {p.title}
                      {sources.length ? `: ${sources.join(", ")}` : ""}
                      {note ? ` — ${note}` : ""}
                    </Notice>
                  );
                })}

                {/* Slots de la etapa spec ANTES de la grilla, en el orden del schema
                    (fixed_vars va después de los campos: clava sobre el vector activo). */}
                {/* Los slots se deshabilitan en bloque al reabrir (`inert` +
                    aria-disabled): sus componentes no cambian (08-12). */}
                {slotCtx ? (
                  <div
                    inert={reopened}
                    aria-disabled={reopened || undefined}
                    className={`flex flex-col gap-4 ${reopened ? "opacity-70" : ""}`}
                  >
                    {slots.map((s, i) =>
                      (s.stage === "spec" || s.stage == null) && s.kind !== "fixed_vars" ? (
                        <SlotRenderer key={slotKey(s, i)} slot={s} ctx={slotCtx} index={i} />
                      ) : null,
                    )}
                  </div>
                ) : null}

                {segmentFields(visibleFields).map((seg, i) => (
                  <div key={`${seg.group ?? "_"}-${i}`} className="flex flex-col gap-3">
                    {seg.group ? <span style={labelStyle}>{seg.group}</span> : null}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {seg.fields.map((f) => (
                        <SpecField
                          key={f.name}
                          field={f}
                          value={form[f.name] ?? ""}
                          serverError={fieldErrors[f.name] ?? null}
                          readOnly={reopened}
                          onChange={(v) => setField(f.name, v)}
                        />
                      ))}
                    </div>
                  </div>
                ))}

                {slotCtx ? (
                  <div
                    inert={reopened}
                    aria-disabled={reopened || undefined}
                    className={`flex flex-col gap-4 ${reopened ? "opacity-70" : ""}`}
                  >
                    {slots.map((s, i) =>
                      s.kind === "fixed_vars" && (s.stage === "spec" || s.stage == null) ? (
                        <SlotRenderer key={slotKey(s, i)} slot={s} ctx={slotCtx} index={i} />
                      ) : null,
                    )}
                  </div>
                ) : null}

                <LaunchBlock
                  schema={schema}
                  budget={budget}
                  fidelity={fidelity}
                  acceptCost={acceptCost}
                  search={search}
                  launching={launching}
                  runStatus={run?.status ?? null}
                  invalidCount={invalidFields.length}
                  launchError={launchError}
                  fieldError={fieldErrors["fidelity"] ?? fieldErrors["config"] ?? null}
                  onFidelity={(v) => {
                    setFidelity(v);
                    setAcceptCost(false); // cada fidelidad acusa su propio coste
                  }}
                  onBudget={(b) => {
                    setBudget(b);
                    setAcceptCost(false); // el coste cambia con el presupuesto
                  }}
                  onAcceptCost={setAcceptCost}
                  onSearch={setSearch}
                  onLaunch={onLaunch}
                  readOnly={reopened}
                  onEdit={() => setReopened(false)}
                />
              </Panel>
            </div>

            {/* ── 2 · Corrida (panel ausente antes de lanzar) ─────────────── */}
            {run ? (
              <div id={phyStageElementId("run")} className="scroll-mt-6">
                <Panel>
                  <RunStage
                    run={run}
                    requiresAck={Boolean(
                      schema.fidelity?.options?.find(
                        (o) => o.value === (run.fidelity ?? fidelity),
                      )?.requires_ack,
                    )}
                    cancelling={cancelling}
                    onCancel={onCancel}
                    reopened={reopened}
                  />
                </Panel>
              </div>
            ) : null}

            {/* ── 3 · Candidato preliminar (panel ausente hasta que hay resultado) ── */}
            {run?.result ? (
              <div id={phyStageElementId("candidate")} className="scroll-mt-6">
                <Panel>
                  {run.derived_from ? (
                    <DesignInUse origin={run.derived_from} onBack={onBackToRecommended} />
                  ) : null}
                  <CandidateStage
                    modelId={modelId}
                    modelName={modelName}
                    run={run}
                    schema={schema}
                    trace={trace}
                    onEvaluate={onEvaluateFromCandidate}
                    evaluating={evaluating}
                    evalResult={evalOrigin === "candidate" ? evalResult : null}
                    evalError={evalOrigin === "candidate" ? evalError : null}
                  >
                    {slotCtx
                      ? slots.map((s, i) =>
                          s.stage === "result" ? (
                            <SlotRenderer key={slotKey(s, i)} slot={s} ctx={slotCtx} index={i} />
                          ) : null,
                        )
                      : null}
                  </CandidateStage>
                </Panel>
              </div>
            ) : null}

            {/* ── 4 · Árbol del optimizador ──────────────────────────────── */}
            <div id={phyStageElementId("tree")} className="scroll-mt-6">
              <Panel>
                <TreeStage
                  trace={trace}
                  loading={traceLoading}
                  schema={schema}
                  onEvaluateTheta={onEvaluateFromTree}
                  evaluating={evaluating}
                  onUseCandidate={run?.status === "done" ? onUseCandidate : undefined}
                  usingIndex={usingIndex}
                  activeIndex={run?.derived_from?.candidate_index ?? null}
                  useError={useError}
                  evalResult={evalOrigin === "tree" ? evalResult : null}
                  evalError={evalOrigin === "tree" ? evalError : null}
                />
              </Panel>
            </div>

            {/* ── 5 · Geometría (cuatro estados, D-131 / D-98) ───────────── */}
            <div id={phyStageElementId("geometry")} className="scroll-mt-6">
              <Panel>
                {run?.derived_from ? (
                  <DesignInUse origin={run.derived_from} onBack={onBackToRecommended} />
                ) : null}
                {run ? (
                  <GeometryStage
                    key={run.run_id}
                    modelId={modelId}
                    modelName={modelName}
                    runId={run.run_id}
                    run={run}
                    schema={schema}
                    active={active}
                    verdictOk={verdictOk}
                    onStatus={setGeometryStatus}
                  />
                ) : (
                  <GeometryPlaceholder schema={schema} modelName={modelName} />
                )}
              </Panel>
            </div>

            {/* ── 6 · Reporte y entregables ──────────────────────────────── */}
            <div id={phyStageElementId("report")} className="scroll-mt-6">
              <Panel>
                {run?.derived_from ? (
                  <DesignInUse origin={run.derived_from} onBack={onBackToRecommended} />
                ) : null}
                {run ? (
                  <ReportStage
                    key={run.run_id}
                    modelId={modelId}
                    runId={run.run_id}
                    run={run}
                    schema={schema}
                    active={active}
                  />
                ) : (
                  <>
                    <PanelHeader title="6 · Reporte y entregables">
                      {!reportAvailable ? <Badge tone="dim">no aplica</Badge> : null}
                    </PanelHeader>
                    <span style={{ ...monoStyle, fontSize: "13px" }}>
                      Sin entregables todavía. Lanza una corrida para producir reporte y dataset.
                    </span>
                  </>
                )}
              </Panel>
            </div>
          </div>
        </div>
        </>
      )}
    </div>
  );
}

// ── Diseño en uso cuando no es el recomendado ─────────────────────────────────

function DesignInUse({ origin, onBack }: { origin: PhyDerivedFrom; onBack: () => void }) {
  const ok = origin.violation <= 1e-9;
  const drift = origin.drift ?? [];
  return (
    <Notice tone={ok && drift.length === 0 ? "info" : "warn"}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <span>
          Diseño en uso: candidato #{origin.candidate_index} de la corrida {origin.run_id}, no el
          recomendado.{" "}
          {ok
            ? "Cumple las restricciones de la especificación."
            : `Incumple restricciones de la especificación (violación ${origin.violation.toPrecision(3)}).`}
          {drift.length
            ? ` Al reevaluarlo cambian: ${drift
                .map((d) => `${d.key} ${d.checkpoint.toPrecision(4)} → ${d.reevaluado.toPrecision(4)}`)
                .join(", ")}.`
            : ""}
        </span>
        <button type="button" onClick={onBack} className={GHOST_CLASS} style={ghostButtonStyle}>
          Volver al recomendado
        </button>
      </div>
    </Notice>
  );
}

// ── Geometría antes de cualquier corrida: el estado declarado de la etapa ────

function GeometryPlaceholder({ schema, modelName }: { schema: PhySchema; modelName: string }) {
  const g = schema.geometry ?? null;
  const state = g?.state ?? "available";
  const missing = state === "missing_cad";
  return (
    <>
      <PanelHeader title="5 · Geometría">
        <Badge tone="warn">candidato preliminar</Badge>
        {state === "not_supported" ? <Badge tone="dim">no aplica</Badge> : null}
        {missing ? <Badge tone="warn">deshabilitada en esta máquina</Badge> : null}
      </PanelHeader>
      {state === "not_supported" ? (
        <Notice tone="info">
          {g?.reason ??
            `${modelName} no genera geometría. Las demás etapas funcionan completas.`}
        </Notice>
      ) : missing ? (
        <Notice tone="warn">
          {g?.reason ?? `${modelName} no puede generar geometría en esta máquina.`}
          {g?.remedy_command ? <CommandBlock command={g.remedy_command} /> : null}
          {g?.note ? `\n${g.note}` : ""}
          {"\n"}El resto del flujo (spec, optimización, árbol y reporte) funciona sin él.
        </Notice>
      ) : (
        <span style={{ ...monoStyle, fontSize: "13px" }}>
          Sin candidato todavía: la geometría se genera sobre el θ verificado de una corrida
          terminada.
        </span>
      )}
    </>
  );
}

// ── Schema no disponible (S2.1 error) ─────────────────────────────────────────

function SchemaUnavailable({
  modelName,
  modelDir,
  error,
  onRetry,
}: {
  modelName: string;
  modelDir: string;
  error: PhySchemaError | null;
  onRetry: () => void;
}) {
  const reason = error?.detail?.reason ?? null;
  const remedy = error?.detail?.remedy_command ?? null;
  return (
    <div className="flex flex-col items-start gap-3">
      <Notice tone="err">
        {reason ? (
          <>
            {reason}
            {remedy ? <CommandBlock command={remedy} /> : null}
          </>
        ) : (
          <>
            {modelName} no está disponible. Verifica que el backend esté activo y que Phy-Models/
            {modelDir} exista en el repo (portar la fuente es prerequisito, D-111).
            {error?.message ? `\n${error.message}` : ""}
          </>
        )}
      </Notice>
      <button type="button" onClick={onRetry} className={GHOST_CLASS} style={ghostButtonStyle}>
        Reintentar
      </button>
    </div>
  );
}

/** Comando de remedio en bloque mono seleccionable: se copia a mano, nunca se ejecuta. */
function CommandBlock({ command }: { command: string }) {
  return (
    <code
      className="mt-2 block rounded-md px-3 py-2"
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color: "var(--ink-primary)",
        background: "var(--surface-0)",
        border: HAIRLINE,
        userSelect: "text",
        whiteSpace: "pre-wrap",
        wordBreak: "break-all",
      }}
    >
      {command}
    </code>
  );
}

// ── Campo del spec, renderizado desde el schema por `type` ────────────────────

function SpecField({
  field,
  value,
  serverError,
  readOnly = false,
  onChange,
}: {
  field: PhyField;
  value: string;
  serverError: string | null;
  /** Corrida reabierta: los valores se muestran pero no se editan. */
  readOnly?: boolean;
  onChange: (v: string) => void;
}) {
  const localError = rangeError(field, value) ?? profileError(field, value);
  const error = serverError ?? localError;
  const borderColor = error ? "var(--error)" : "rgba(255,255,255,0.10)";
  const control = { ...inputStyle, borderColor };

  const kind = fieldKind(field);
  const integer = String(field.type) === "integer" || String(field.type) === "int";
  let input: React.ReactNode;
  switch (kind) {
    case "number":
      input = (
        <input
          type="number"
          inputMode={integer ? "numeric" : "decimal"}
          step={integer ? 1 : "any"}
          value={value}
          min={typeof field.min === "number" ? field.min : undefined}
          max={typeof field.max === "number" ? field.max : undefined}
          onChange={(e) => onChange(e.target.value)}
          readOnly={readOnly}
          aria-invalid={Boolean(error)}
          style={control}
        />
      );
      break;
    case "choice": {
      const choices = field.choices ?? [];
      input =
        choices.length <= 4 ? (
          <div className="flex flex-wrap gap-2" role="group" aria-label={field.label}>
            {field.optional ? (
              <ChoiceChip
                label="—"
                selected={value === ""}
                disabled={readOnly}
                onClick={() => onChange("")}
              />
            ) : null}
            {choices.map((c) => (
              <ChoiceChip
                key={c}
                label={c}
                selected={value === c}
                disabled={readOnly}
                onClick={() => onChange(c)}
              />
            ))}
          </div>
        ) : (
          <select
            value={value}
            disabled={readOnly}
            onChange={(e) => onChange(e.target.value)}
            style={control}
          >
            {field.optional || !choices.includes(value) ? <option value="">—</option> : null}
            {choices.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        );
      break;
    }
    case "profile":
      input = (
        <ProfileTable
          value={value}
          onChange={onChange}
          error={Boolean(error)}
          readOnly={readOnly}
        />
      );
      break;
    case "bool":
      input = (
        <span className="flex items-center gap-2" style={{ minHeight: "38px" }}>
          <input
            type="checkbox"
            checked={value === "true"}
            disabled={readOnly}
            onChange={(e) => onChange(e.target.checked ? "true" : "false")}
          />
          <span style={{ ...monoStyle, fontSize: "12px" }}>{value === "true" ? "sí" : "no"}</span>
        </span>
      );
      break;
    case "path":
      input = (
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          readOnly={readOnly}
          spellCheck={false}
          aria-invalid={Boolean(error)}
          style={control}
        />
      );
      break;
    default:
      // Un `type` que esta versión no conoce se edita como texto: nunca se oculta.
      input = (
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          readOnly={readOnly}
          aria-invalid={Boolean(error)}
          style={control}
        />
      );
  }

  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span style={labelStyle}>
        {field.label}
        {field.unit ? ` [${field.unit}]` : ""}
        {field.optional ? " · opcional" : ""}
      </span>
      {input}
      {kind === "path" ? (
        <span style={helpStyle}>Ruta en la máquina del backend, tal como la pide la CLI.</span>
      ) : null}
      {field.note ? <span style={helpStyle}>{field.note}</span> : null}
      {error ? <span style={errorTextStyle}>{error}</span> : null}
    </label>
  );
}

function ChoiceChip({
  label,
  selected,
  disabled = false,
  onClick,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      aria-pressed={selected}
      aria-disabled={disabled || undefined}
      className={`rounded-lg px-3 py-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] ${
        disabled && !selected ? "opacity-55" : ""
      }`}
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color: "var(--ink-primary)",
        background: selected ? "var(--surface-2)" : "var(--surface-0)",
        border: `1px solid ${selected ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
        cursor: disabled ? "default" : "pointer",
      }}
    >
      {label}
    </button>
  );
}

/**
 * Tabla editable mono compacta para un campo `profile` (patrón `mission` de
 * Phy-RP: filas de números, p. ej. `[(km, peso)]`). El valor del formulario es el
 * JSON serializado; las columnas salen del propio dato, nunca se inventan.
 */
function ProfileTable({
  value,
  onChange,
  error,
  readOnly = false,
}: {
  value: string;
  onChange: (v: string) => void;
  error: boolean;
  readOnly?: boolean;
}) {
  let rows: string[][] = [];
  let parseOk = true;
  try {
    const parsed = value ? JSON.parse(value) : [];
    if (Array.isArray(parsed)) {
      rows = parsed.map((r) => (Array.isArray(r) ? r.map((c) => String(c)) : [String(r)]));
    } else parseOk = false;
  } catch {
    parseOk = false;
  }
  const cols = rows.reduce((m, r) => Math.max(m, r.length), 0) || 2;

  const emit = (next: string[][]) => {
    onChange(JSON.stringify(next.map((r) => r.map((c) => (c === "" ? null : Number(c))))));
  };
  const setCell = (ri: number, ci: number, v: string) => {
    const next = rows.map((r) => [...r]);
    next[ri][ci] = v;
    emit(next);
  };

  if (!parseOk) {
    return (
      <input
        type="text"
        value={value}
        readOnly={readOnly}
        onChange={(e) => onChange(e.target.value)}
        style={{ ...inputStyle, borderColor: "var(--error)" }}
      />
    );
  }

  return (
    <div
      className="flex flex-col gap-1 rounded-lg p-2"
      style={{
        background: "var(--surface-0)",
        border: `1px solid ${error ? "var(--error)" : "rgba(255,255,255,0.10)"}`,
      }}
    >
      {rows.map((r, ri) => (
        <div key={ri} className="flex items-center gap-1">
          {Array.from({ length: cols }, (_, ci) => (
            <input
              key={ci}
              type="number"
              inputMode="decimal"
              step="any"
              value={r[ci] ?? ""}
              readOnly={readOnly}
              onChange={(e) => setCell(ri, ci, e.target.value)}
              style={{ ...inputStyle, padding: "4px 6px", fontSize: "12px", minWidth: 0 }}
            />
          ))}
          {!readOnly ? (
            <button
              type="button"
              aria-label={`quitar fila ${ri + 1}`}
              onClick={() => emit(rows.filter((_, i) => i !== ri))}
              style={{
                ...monoStyle,
                fontSize: "12px",
                background: "transparent",
                border: "none",
                cursor: "pointer",
              }}
            >
              ×
            </button>
          ) : null}
        </div>
      ))}
      {!readOnly ? (
        <button
          type="button"
          onClick={() => emit([...rows, Array.from({ length: cols }, () => "")])}
          className="self-start"
          style={{
            ...monoStyle,
            fontSize: "11px",
            background: "transparent",
            border: "none",
            cursor: "pointer",
            textDecoration: "underline",
          }}
        >
          + fila
        </button>
      ) : null}
    </div>
  );
}

// ── S2.3 · Fidelidad, coste, presupuesto, estrategia y CTA ────────────────────

interface LaunchBlockProps {
  schema: PhySchema;
  budget: string;
  fidelity: string;
  acceptCost: boolean;
  search: string | null;
  launching: boolean;
  runStatus: string | null;
  invalidCount: number;
  launchError: string | null;
  fieldError: string | null;
  onFidelity: (v: string) => void;
  onBudget: (b: string) => void;
  onAcceptCost: (v: boolean) => void;
  onSearch: (v: string | null) => void;
  onLaunch: () => void;
  /** Corrida reabierta: el bloque se muestra deshabilitado y el CTA es `Editar y re-lanzar`. */
  readOnly?: boolean;
  onEdit?: () => void;
}

/**
 * Bloque S2.3: nada se lanza sin que el coste sea visible. Chips de fidelidad
 * con el coste del catálogo MEDIDO por presupuesto (`estimates[preset]`); una
 * fidelidad sin coste medido se muestra deshabilitada con su razón DENTRO del
 * chip (se muestra, no se ofrece — D-137); `requires_ack` exige el opt-in, que
 * se resetea al cambiar fidelidad o presupuesto (D-107). La estrategia de
 * búsqueda sólo aparece si el schema la declara (D-141).
 */
function LaunchBlock({
  schema,
  budget,
  fidelity,
  acceptCost,
  search,
  launching,
  runStatus,
  invalidCount,
  launchError,
  fieldError,
  onFidelity,
  onBudget,
  onAcceptCost,
  onSearch,
  onLaunch,
  readOnly = false,
  onEdit,
}: LaunchBlockProps) {
  const fidelityOptions = schema.fidelity?.options ?? [];
  const selected = fidelityOptions.find((o) => o.value === fidelity) ?? null;
  const selectedEst = selected?.estimates?.[budget] ?? selected?.wall_clock_s ?? null;
  const needsCostAck = Boolean(selected?.requires_ack) && !acceptCost;
  const presets = Object.entries(schema.budget ?? {});
  const searchOptions = normalizeSearchOptions(schema.search?.options);

  // Precedencia del label del CTA (UI-SPEC §S2.3).
  const running = runStatus === "running" || runStatus === "cancelling";
  const label = launching
    ? "lanzando…"
    : running
      ? "corrida en curso…"
      : needsCostAck
        ? "confirma el coste"
        : invalidCount > 0
          ? `completa ${invalidCount} ${invalidCount === 1 ? "campo" : "campos"}`
          : "Diseñar";
  const blockedReason = launching
    ? "La corrida se está lanzando"
    : running
      ? "Hay una corrida en curso: espera a que termine o cancélala"
      : needsCostAck
        ? "Confirma el coste de la fidelidad elegida"
        : invalidCount > 0
          ? `${invalidCount} ${
              invalidCount === 1
                ? "campo obligatorio está vacío o fuera de rango"
                : "campos obligatorios están vacíos o fuera de rango"
            }`
          : null;
  const blocked = blockedReason !== null;

  return (
    <>
      {/* Al reabrir, (a)–(e) se muestran tal como se lanzaron, sin editar. */}
      <div
        inert={readOnly}
        aria-disabled={readOnly || undefined}
        className={`flex flex-col gap-4 ${readOnly ? "opacity-70" : ""}`}
      >
        {/* (a) fidelidad con su coste ESTIMADO para el presupuesto elegido */}
        <div className="flex flex-col gap-2">
          <span style={labelStyle}>fidelidad</span>
          <div className="flex flex-wrap gap-2">
            {fidelityOptions.map((o) => {
              const isSel = fidelity === o.value;
              const est = o.estimates?.[budget] ?? o.wall_clock_s;
              return (
                <button
                  key={o.value}
                  type="button"
                  disabled={!o.available}
                  aria-pressed={isSel}
                  onClick={() => onFidelity(o.value)}
                  title={!o.available ? (o.reason ?? undefined) : (o.note ?? undefined)}
                  className={`flex flex-col items-start gap-0.5 rounded-lg px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] ${
                    o.available ? "cursor-pointer" : "cursor-not-allowed opacity-55"
                  }`}
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "12px",
                    color: o.available ? "var(--ink-primary)" : "var(--ink-dim)",
                    background: isSel ? "var(--surface-2)" : "var(--surface-0)",
                    border: `1px solid ${isSel ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
                    maxWidth: "320px",
                  }}
                >
                  <span>{o.label}</span>
                  <span style={{ color: "var(--ink-dim)", fontSize: "11px" }}>
                    {fmtDuration(est)} con presupuesto {budget}
                    {o.requires_ack ? " · confirmación de coste" : ""}
                  </span>
                  {/* La razón vive DENTRO del chip no disponible, junto a lo que explica. */}
                  {!o.available ? (
                    <span
                      style={{
                        color: "var(--warning)",
                        fontSize: "11px",
                        lineHeight: 1.45,
                        whiteSpace: "normal",
                      }}
                    >
                      {o.reason ? `${o.reason} — ` : ""}
                      no se ofrece en modo interactivo mientras su coste no esté medido
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* (b) opt-in de coste: disponible, pero el usuario acusa el tiempo antes de lanzar */}
          {selected?.requires_ack ? (
            <label
              className="flex items-start gap-2 rounded-lg px-3 py-2"
              style={{
                background: "rgba(245,158,11,0.08)",
                border: "1px solid rgba(245,158,11,0.35)",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={acceptCost}
                onChange={(e) => onAcceptCost(e.target.checked)}
                style={{ marginTop: "2px" }}
              />
              <span style={{ ...monoStyle, fontSize: "12px", color: "var(--warning)" }}>
                {selected.label} tarda {fmtDuration(selectedEst)} con el presupuesto {budget}.{" "}
                La corrida es en segundo plano (puedes seguir trabajando), pero tardará.{" "}
                Confirmo que quiero lanzarla.
              </span>
            </label>
          ) : null}
          {fieldError ? <span style={errorTextStyle}>{fieldError}</span> : null}
        </div>

        {/* (c) presupuesto: parámetros reales del schema */}
        {presets.length > 0 ? (
          <div className="flex flex-col gap-2">
            <span style={labelStyle}>presupuesto</span>
            <div className="flex flex-wrap gap-2">
              {presets.map(([name, p]) => {
                const isSel = budget === name;
                const extras = Object.entries(p as unknown as Record<string, unknown>).filter(
                  ([k]) => !["rounds", "n_init", "batch_size"].includes(k),
                );
                return (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={isSel}
                    onClick={() => onBudget(name)}
                    className="rounded-lg px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                    style={{
                      fontFamily: "var(--quasar-font-mono)",
                      fontSize: "12px",
                      color: "var(--ink-primary)",
                      background: isSel ? "var(--surface-2)" : "var(--surface-0)",
                      border: `1px solid ${isSel ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
                      cursor: "pointer",
                    }}
                  >
                    {name} · {p.rounds} rondas · n_init {p.n_init} · batch {p.batch_size}
                    {extras.map(([k, v]) => ` · ${k} ${String(v)}`).join("")}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* (d) estrategia de búsqueda, sólo si el schema la declara */}
        {searchOptions.length > 0 ? (
          <div className="flex flex-col gap-2">
            <span style={labelStyle}>estrategia de búsqueda</span>
            <div className="flex flex-wrap gap-2">
              {searchOptions.map((o) => {
                const isSel = (search ?? schema.search?.default ?? null) === o.value;
                const reason = o.available
                  ? null
                  : (o.reason ?? "Instala torch para habilitar la búsqueda PSL");
                return (
                  <button
                    key={o.value}
                    type="button"
                    disabled={!o.available}
                    aria-pressed={isSel}
                    onClick={() => onSearch(o.value)}
                    title={reason ?? undefined}
                    className={`flex flex-col items-start gap-1 rounded-lg px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] ${
                      o.available ? "cursor-pointer" : "cursor-not-allowed opacity-55"
                    }`}
                    style={{
                      fontFamily: "var(--quasar-font-mono)",
                      fontSize: "12px",
                      color: o.available ? "var(--ink-primary)" : "var(--ink-dim)",
                      background: isSel ? "var(--surface-2)" : "var(--surface-0)",
                      border: `1px solid ${isSel ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
                      maxWidth: "320px",
                    }}
                  >
                    <span className="flex items-center gap-2 flex-wrap">
                      {o.label}
                      {o.research ? <Badge tone="warn">investigación</Badge> : null}
                    </span>
                    {o.cost_note ? (
                      <span
                        style={{ color: "var(--ink-dim)", fontSize: "11px", whiteSpace: "normal" }}
                      >
                        {o.cost_note}
                      </span>
                    ) : null}
                    {reason ? (
                      <span
                        style={{
                          color: "var(--warning)",
                          fontSize: "11px",
                          lineHeight: 1.45,
                          whiteSpace: "normal",
                        }}
                      >
                        {reason}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* (e) nota de fidelidad del schema */}
        {schema.fidelity?.note ? (
          <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
            {schema.fidelity.note}
          </span>
        ) : null}
      </div>

      {/* CTA: un solo botón electric visible por pantalla. Al reabrir, un ghost
          `Editar y re-lanzar` devuelve el formulario editable con sus valores. */}
      {readOnly ? (
        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={onEdit}
            className={GHOST_CLASS}
            style={ghostButtonStyle}
            title="Vuelve el spec editable con los valores de esta corrida; el historial conserva la original"
          >
            Editar y re-lanzar
          </button>
          <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
            spec de la corrida guardada, en sólo lectura
          </span>
        </div>
      ) : (
        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={onLaunch}
            disabled={blocked}
            title={blockedReason ?? undefined}
            className="rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "13px",
              padding: "10px 20px",
              color: "var(--surface-0)",
              background: blocked ? "var(--ink-dim)" : "var(--electric)",
              border: "none",
              cursor: launching || running ? "wait" : blocked ? "not-allowed" : "pointer",
            }}
          >
            {label}
          </button>
          {launchError ? (
            <span style={{ ...monoStyle, fontSize: "12px", color: "var(--error)" }}>
              {launchError}
            </span>
          ) : null}
        </div>
      )}
    </>
  );
}

/** Opciones de estrategia tal como las declara el schema (objetos del bridge o ids planos). */
function normalizeSearchOptions(raw: unknown): PhySearchOption[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((o): PhySearchOption | null => {
      if (typeof o === "string") {
        return {
          id: o,
          value: o,
          label: o,
          available: true,
          research: false,
          reason: null,
          cost_note: null,
        };
      }
      if (o && typeof o === "object") {
        const x = o as Partial<PhySearchOption>;
        const value = String(x.value ?? x.id ?? "");
        if (!value) return null;
        return {
          id: String(x.id ?? value),
          value,
          label: typeof x.label === "string" && x.label ? x.label : value,
          available: x.available !== false,
          research: x.research === true,
          reason: typeof x.reason === "string" ? x.reason : null,
          cost_note: typeof x.cost_note === "string" ? x.cost_note : null,
        };
      }
      return null;
    })
    .filter((o): o is PhySearchOption => o !== null);
}

export default PhyGenericView;
