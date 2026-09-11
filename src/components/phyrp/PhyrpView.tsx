"use client";

// PhyrpView (pivote D-111) — Phy-RP DIRECTO en Studio, tal como funciona en su CLI.
//
// La GUI espeja la experiencia de `Phy-Models/Phy-RP/phyrp_cli.py`:
//   1. Formulario del spec — renderizado DESDE `spec-schema` (defaults/unidades/
//      choices del backend, NUNCA inventados aquí). El selector de fidelidad muestra
//      el coste MEDIDO de cada nivel y deshabilita las no disponibles con su razón.
//   2. Panel de corrida — lanzamiento + progreso vivo (polling; "Ronda n/m" y el log
//      que la CLI imprimiría, en mono estilo terminal).
//   3. Resultado — QoIs, θ nombrado POR FAMILIA, frente de Pareto, y la franja de
//      honestidad RQ-G-3 con el agregado de degradación de tres vías.
//   4. Árbol del optimizador — la capacidad nueva (ver OptimizerTree). Se pollea
//      TAMBIÉN mientras la corrida está viva: la fuente reescribe el checkpoint en
//      cada ronda, así que la traza es progresiva sin maquinaria extra.
//
// Cero hex hardcodeados (tokens de marca, RQ-G-5). Sin librerías nuevas.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type {
  PhyrpEvalResponse,
  PhyrpField,
  PhyrpGeometryInvocation,
  PhyrpRunSnapshot,
  PhyrpSchema,
  PhyrpTrace,
} from "@/lib/phyrp";
import {
  cancelPhyrpRun,
  evaluatePhyrpTheta,
  fetchPhyrpArtifactBlobUrl,
  generatePhyrpStl,
  getPhyrpGeometry,
  getPhyrpReport,
  getPhyrpRun,
  getPhyrpSchema,
  getPhyrpTrace,
  launchPhyrpRun,
  listPhyrpArtifacts,
  listPhyrpGeometry,
  phyrpArtifactUrl,
  listPhyrpRuns,
} from "@/lib/phyrp";
import type { PhyrpArtifact, PhyrpDesignVar } from "@/lib/phyrp";
import {
  Badge,
  Notice,
  Panel,
  PanelHeader,
  ProgressBar,
  inputStyle,
  labelStyle,
  monoStyle,
} from "../phycc/ui";
import PhyReport from "../phy/PhyReport";
import OptimizerTree from "../phy/OptimizerTree";

// Visor STL client-only con import dinámico ssr:false (Pitfall 5, Next 16) — el
// MISMO visor que usa Phy-CC.
const StlViewer = dynamic(() => import("@/components/geometry/StlViewer"), {
  ssr: false,
});

const POLL_INTERVAL_MS = 2000;

/**
 * Los QoIs que definen un motor cohete, destacados sobre el resto del record.
 * Isp es LA cifra de mérito del dominio (Sutton §3): enterrarla entre doce
 * números del mismo tamaño obliga a buscarla en cada corrida.
 */
const HERO_QOIS = [
  { key: "Isp_vac", label: "Isp vacío", unit: "s" },
  { key: "Isp_SL", label: "Isp nivel del mar", unit: "s" },
  { key: "F_vac", label: "Empuje en vacío", unit: "N" },
  { key: "eps", label: "Relación de expansión", unit: "" },
] as const;

const HERO_KEYS: Set<string> = new Set(HERO_QOIS.map((q) => q.key));

/** Etiqueta y tono del badge por estado de corrida. */
const RUN_STATUS: Record<string, { label: string; tone: "ok" | "warn" | "err" | "dim" }> = {
  running: { label: "optimizando…", tone: "warn" },
  done: { label: "terminada", tone: "ok" },
  failed: { label: "falló", tone: "err" },
  cancelled: { label: "cancelada", tone: "dim" },
  interrupted: { label: "interrumpida (reinicio del backend)", tone: "dim" },
};

/** Segundos → texto humano: "≈ 74 s" · "≈ 12 min" · "≈ 1 h 7 min". */
function fmtDuration(s: number | null | undefined): string {
  if (s == null || !Number.isFinite(s)) return "coste sin medir";
  if (s < 90) return `≈ ${Math.round(s)} s`;
  const min = Math.round(s / 60);
  if (min < 60) return `≈ ${min} min`;
  const h = Math.floor(min / 60);
  return `≈ ${h} h ${min % 60} min`;
}

interface PhyrpViewProps {
  active: boolean;
}

function fmtNum(v: unknown, digits = 4): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return typeof v === "string" ? v : "—";
  const abs = Math.abs(v);
  if (abs !== 0 && (abs < 1e-3 || abs >= 1e6)) return v.toExponential(3);
  return Number(v.toPrecision(digits)).toString();
}

export function PhyrpView({ active }: PhyrpViewProps) {
  const [schema, setSchema] = useState<PhyrpSchema | null>(null);
  const [schemaError, setSchemaError] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const [budget, setBudget] = useState<"quick" | "full">("quick");
  // Opt-in de coste: se marca por el usuario y se resetea al cambiar de fidelidad
  // o presupuesto (un "sí" al coste de una config no vale para otra).
  const [acceptCost, setAcceptCost] = useState(false);
  const [run, setRun] = useState<PhyrpRunSnapshot | null>(null);
  const [trace, setTrace] = useState<PhyrpTrace | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const [evalResult, setEvalResult] = useState<PhyrpEvalResponse | null>(null);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [evaluating, setEvaluating] = useState(false);
  const [artifacts, setArtifacts] = useState<PhyrpArtifact[]>([]);
  // Diseño custom parametrizado: variables de diseño CLAVADAS por el ingeniero.
  // El optimizador busca sobre el resto. DesignSpec valida nombres y rechaza fijar
  // el punto de operación (se fija con los campos del spec).
  const [fixedVars, setFixedVars] = useState<Record<string, string>>({});

  // Carga inicial: schema + última corrida conocida.
  const loadedRef = useRef(false);
  useEffect(() => {
    if (!active || loadedRef.current) return;
    let cancelled = false;
    (async () => {
      const [sch, runs] = await Promise.all([getPhyrpSchema(), listPhyrpRuns()]);
      if (cancelled) return;
      if (!sch) {
        setSchemaError(true);
        return;
      }
      // El ref se marca SOLO tras un fetch exitoso NO cancelado: bajo StrictMode el
      // efecto se doble-invoca al montar y setearlo antes dejaba la vista en blanco
      // (mismo bug documentado en PhyccView/PhyModelsView).
      loadedRef.current = true;
      setSchemaError(false);
      setSchema(sch);
      const initial: Record<string, string> = {};
      for (const f of sch.fields) {
        initial[f.name] =
          f.default == null
            ? ""
            : Array.isArray(f.default)
              ? JSON.stringify(f.default)
              : String(f.default);
      }
      initial["fidelity"] = sch.fidelity.default;
      setForm(initial);
      if (runs.length > 0) setRun(runs[runs.length - 1]);
    })();
    return () => {
      cancelled = true;
    };
  }, [active]);

  // Polling del estado mientras corre.
  useEffect(() => {
    if (!active || !run || run.status !== "running") return;
    const runId = run.run_id;
    let cancelled = false;
    const poll = setInterval(async () => {
      const snap = await getPhyrpRun(runId);
      if (cancelled || !snap) return;
      setRun(snap);
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, [active, run]);

  // Traza del optimizador: se refresca mientras corre (traza EN VIVO) y una vez más
  // al terminar. El checkpoint se reescribe por ronda, así que va llenándose sola.
  useEffect(() => {
    if (!active || !run) return;
    const runId = run.run_id;
    let cancelled = false;
    const load = async () => {
      const t = await getPhyrpTrace(runId);
      if (!cancelled && t) setTrace(t);
    };
    load();
    if (run.status !== "running") return;
    const poll = setInterval(load, POLL_INTERVAL_MS * 2);
    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, [active, run]);

  // Entregables descargables, una vez la corrida termina.
  useEffect(() => {
    let cancelled = false;
    // El vaciado va DENTRO del async: un setState síncrono en el cuerpo del efecto
    // encadena renders (react-hooks/set-state-in-effect).
    (async () => {
      if (!active || !run || run.status !== "done") {
        if (!cancelled) setArtifacts([]);
        return;
      }
      const list = await listPhyrpArtifacts(run.run_id);
      if (!cancelled) setArtifacts(list);
    })();
    return () => {
      cancelled = true;
    };
  }, [active, run]);

  // Cargador del reporte, estable por run: PhyReport lo tiene en sus dependencias.
  const runId = run?.run_id;
  const loadReport = useCallback(
    () => (runId ? getPhyrpReport(runId) : Promise.resolve(null)),
    [runId],
  );

  const setField = useCallback((name: string, value: string) => {
    setForm((prev) => ({ ...prev, [name]: value }));
  }, []);

  // En su propio useMemo: el `?? []` crearía un array nuevo en cada render.
  const fidelityOptions = useMemo(() => schema?.fidelity.options ?? [], [schema]);

  const selectedFidelity = fidelityOptions.find((o) => o.value === form["fidelity"]);
  // La fidelidad elegida exige confirmar el coste, y aún no se ha confirmado.
  const needsCostAck = Boolean(selectedFidelity?.requires_ack) && !acceptCost;
  // Estimación de tiempo de la fidelidad elegida para el presupuesto elegido.
  const selectedEstSeconds = selectedFidelity?.estimates?.[budget] ?? null;

  const onLaunch = useCallback(async () => {
    if (!schema) return;
    setLaunching(true);
    setLaunchError(null);
    setEvalResult(null);
    const preset = schema.budget[budget];
    const cfg: Record<string, unknown> = {
      rounds: preset.rounds,
      n_init: preset.n_init,
      batch_size: preset.batch_size,
      fidelity: form["fidelity"],
      accept_cost: acceptCost,
    };
    for (const f of schema.fields) {
      const raw = form[f.name];
      if (raw === undefined || raw === "") continue;
      if (f.type === "number") {
        const n = Number(raw);
        if (Number.isFinite(n)) cfg[f.name] = n;
      } else if (f.type === "profile") {
        try {
          cfg[f.name] = JSON.parse(raw);
        } catch {
          setLaunchError(`El campo "${f.label}" no es un JSON válido.`);
          setLaunching(false);
          return;
        }
      } else {
        cfg[f.name] = raw;
      }
    }
    // Sólo las variables con valor: un campo vacío significa "que la optimice".
    const fixed: Record<string, number> = {};
    for (const [name, raw] of Object.entries(fixedVars)) {
      if (raw === "") continue;
      const n = Number(raw);
      if (Number.isFinite(n)) fixed[name] = n;
    }
    if (Object.keys(fixed).length) cfg["fixed_vars"] = fixed;

    const res = await launchPhyrpRun(cfg);
    setLaunching(false);
    if ("error" in res) {
      setLaunchError(res.error);
      return;
    }
    setTrace(null);
    const snap = await getPhyrpRun(res.run_id);
    if (snap) setRun(snap);
  }, [schema, form, budget, fixedVars, acceptCost]);

  const [cancelling, setCancelling] = useState(false);
  const onCancel = useCallback(async () => {
    if (!run) return;
    setCancelling(true);
    await cancelPhyrpRun(run.run_id);
    // El polling reflejará el estado final ('cancelled'); el flag sólo bloquea el
    // botón mientras tanto. Refresco inmediato para que el "cancelando…" se vea ya.
    const snap = await getPhyrpRun(run.run_id);
    if (snap) setRun(snap);
    setCancelling(false);
  }, [run]);

  const onEvaluateTheta = useCallback(async (family: string, theta: number[]) => {
    setEvaluating(true);
    setEvalError(null);
    const res = await evaluatePhyrpTheta(family, theta, "L0");
    setEvaluating(false);
    if ("error" in res) {
      setEvalError(res.error);
      setEvalResult(null);
      return;
    }
    setEvalResult(res.data);
  }, []);

  if (schemaError) {
    return (
      <div className="p-6">
        <Notice tone="err">
          Phy-RP no está disponible. Verifica que el backend esté activo y que{" "}
          <code>Phy-Models/Phy-RP</code> exista en el repo (portar la fuente es
          prerequisito, D-111).
        </Notice>
      </div>
    );
  }

  if (!schema) {
    return (
      <div className="p-6">
        <span style={monoStyle}>Cargando el spec de Phy-RP…</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 p-6">
      <header className="flex flex-col gap-2">
        <div className="flex items-baseline gap-3 flex-wrap">
          <h1
            style={{
              fontFamily: "var(--quasar-font-display)",
              fontSize: "24px",
              fontWeight: 600,
              color: "var(--ink-primary)",
              letterSpacing: "0.04em",
            }}
          >
            Phy-RP
          </h1>
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "11px",
              textTransform: "uppercase",
              letterSpacing: "0.12em",
              color: "var(--electric)",
            }}
          >
            propulsion · rocket engine
          </span>
        </div>
        <span style={{ ...monoStyle, fontSize: "12px" }}>
          diseño autónomo de motores cohete — bell y aerospike · contrato:{" "}
          {schema.source}
        </span>
        {/* RQ-G-3: el encuadre honesto va arriba, no en letra pequeña al final. */}
        <span style={{ ...monoStyle, fontSize: "12px", color: "var(--warning)" }}>
          {schema.honesty.note}
        </span>
      </header>

      {/* ── 1 · Spec ───────────────────────────────────────────────────────── */}
      <Panel>
        <PanelHeader title="Especificación">
          <span style={{ ...monoStyle, fontSize: "12px" }}>
            los mismos campos que pide la CLI
          </span>
        </PanelHeader>

        {/* C-2: procedencia del gas declarada antes de que nadie corra nada. */}
        {!schema.gas_provenance.is_cea && schema.gas_provenance.note && (
          <Notice tone="warn">
            Procedencia del gas: {schema.gas_provenance.sources.join(", ")} —{" "}
            {schema.gas_provenance.note}
          </Notice>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {schema.fields.map((f) => (
            <SpecField
              key={f.name}
              field={f}
              value={form[f.name] ?? ""}
              onChange={(v) => setField(f.name, v)}
            />
          ))}
        </div>

        {/* Fidelidad con su coste ESTIMADO para el presupuesto elegido. */}
        <div className="flex flex-col gap-2">
          <span style={labelStyle}>fidelidad</span>
          <div className="flex flex-wrap gap-2">
            {fidelityOptions.map((o) => {
              const isSel = form["fidelity"] === o.value;
              const est = o.estimates?.[budget] ?? o.wall_clock_s;
              return (
                <button
                  key={o.value}
                  type="button"
                  disabled={!o.available}
                  onClick={() => {
                    setField("fidelity", o.value);
                    setAcceptCost(false);   // cada fidelidad acusa su propio coste
                  }}
                  title={o.reason ?? o.note ?? undefined}
                  className="flex flex-col items-start gap-0.5 rounded-lg px-3 py-2 text-left transition-colors"
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "12px",
                    color: o.available ? "var(--ink-primary)" : "var(--ink-dim)",
                    background: isSel ? "var(--surface-2)" : "var(--surface-0)",
                    border: `1px solid ${isSel ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
                    cursor: o.available ? "pointer" : "not-allowed",
                    opacity: o.available ? 1 : 0.55,
                    maxWidth: "320px",
                  }}
                >
                  <span>{o.label}</span>
                  <span style={{ color: "var(--ink-dim)", fontSize: "11px" }}>
                    {fmtDuration(est)} con presupuesto {budget}
                    {o.requires_ack ? " · confirmación de coste" : ""}
                  </span>
                  {/* La razón vive DENTRO del botón no disponible, junto a lo que
                      explica; no como una lista de líneas grises debajo. */}
                  {!o.available && o.reason && (
                    <span
                      style={{
                        color: "var(--warning)",
                        fontSize: "11px",
                        lineHeight: 1.45,
                        whiteSpace: "normal",
                      }}
                    >
                      {o.reason}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Opt-in de coste: la fidelidad cara está disponible, pero el usuario
              acusa el tiempo estimado antes de poder lanzar. */}
          {selectedFidelity?.requires_ack && (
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
                onChange={(e) => setAcceptCost(e.target.checked)}
                style={{ marginTop: "2px" }}
              />
              <span style={{ ...monoStyle, fontSize: "12px", color: "var(--warning)" }}>
                {selectedFidelity.label} tarda {fmtDuration(selectedEstSeconds)} con el
                presupuesto {budget}. La corrida es en segundo plano (puedes seguir
                trabajando), pero tardará. Confirmo que quiero lanzarla.
              </span>
            </label>
          )}

          <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
            {schema.fidelity.note}
          </span>
        </div>

        {/* Diseño custom: variables clavadas por el ingeniero. */}
        <FixedVarsForm
          designVars={schema.design_vars[form["family"] === "both" ? "bell" : form["family"]] ?? []}
          family={form["family"] ?? "bell"}
          values={fixedVars}
          onChange={(name, v) => setFixedVars((prev) => ({ ...prev, [name]: v }))}
          onClear={() => setFixedVars({})}
        />

        {/* Presupuesto. */}
        <div className="flex flex-col gap-2">
          <span style={labelStyle}>presupuesto</span>
          <div className="flex gap-2">
            {(["quick", "full"] as const).map((b) => {
              const p = schema.budget[b];
              return (
                <button
                  key={b}
                  type="button"
                  onClick={() => {
                    setBudget(b);
                    setAcceptCost(false);   // el coste cambia con el presupuesto
                  }}
                  className="rounded-lg px-3 py-2 transition-colors"
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "12px",
                    color: "var(--ink-primary)",
                    background: budget === b ? "var(--surface-2)" : "var(--surface-0)",
                    border: `1px solid ${budget === b ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
                    cursor: "pointer",
                  }}
                >
                  {b} · {p.rounds} rondas · n_init {p.n_init} · batch {p.batch_size}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {(() => {
            const blocked = launching || run?.status === "running" || needsCostAck;
            return (
              <button
                type="button"
                onClick={onLaunch}
                disabled={blocked}
                title={needsCostAck ? "Confirma el coste de la fidelidad elegida" : undefined}
                className="rounded-lg px-5 py-2.5 transition-colors"
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "13px",
                  color: "var(--surface-0)",
                  background: blocked ? "var(--ink-dim)" : "var(--electric)",
                  border: "none",
                  cursor:
                    launching || run?.status === "running"
                      ? "wait"
                      : needsCostAck
                        ? "not-allowed"
                        : "pointer",
                }}
              >
                {launching
                  ? "lanzando…"
                  : run?.status === "running"
                    ? "corrida en curso…"
                    : needsCostAck
                      ? "confirma el coste"
                      : "diseñar"}
              </button>
            );
          })()}
          {launchError && (
            <span style={{ ...monoStyle, fontSize: "12px", color: "var(--error)" }}>
              {launchError}
            </span>
          )}
        </div>
      </Panel>

      {/* ── 2 · Corrida ────────────────────────────────────────────────────── */}
      {run && (
        <Panel>
          <PanelHeader title="Corrida">
            <Badge tone={RUN_STATUS[run.status]?.tone ?? "warn"}>
              {run.progress?.stage === "cancelling" && run.status === "running"
                ? "cancelando…"
                : (RUN_STATUS[run.status]?.label ?? run.status)}
            </Badge>
            {run.fidelity ? <Badge tone="dim">fidelidad {run.fidelity}</Badge> : null}
            {run.family ? <Badge tone="dim">{run.family}</Badge> : null}
            <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
              run {run.run_id}
            </span>
            {run.status === "running" && (
              <button
                type="button"
                onClick={onCancel}
                disabled={cancelling || run.progress?.stage === "cancelling"}
                className="rounded-lg px-3 py-1 transition-colors"
                style={{
                  ...monoStyle,
                  fontSize: "12px",
                  color: "var(--warning)",
                  background: "transparent",
                  border: "1px solid rgba(245,158,11,0.35)",
                  cursor:
                    cancelling || run.progress?.stage === "cancelling"
                      ? "wait"
                      : "pointer",
                }}
              >
                {cancelling || run.progress?.stage === "cancelling"
                  ? "cancelando…"
                  : "cancelar"}
              </button>
            )}
          </PanelHeader>

          {/* Progreso VISUAL, no sólo "Ronda 2/4" en texto: una corrida de
              minutos necesita comunicar avance de un vistazo. */}
          {run.status === "running" && (
            <div className="flex items-center gap-3">
              <span
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "13px",
                  color: "var(--electric)",
                  whiteSpace: "nowrap",
                }}
              >
                Ronda {run.progress?.round ?? 0}/{run.progress?.rounds || "—"}
              </span>
              <ProgressBar
                value={
                  run.progress?.rounds
                    ? (run.progress.round ?? 0) / run.progress.rounds
                    : 0
                }
              />
            </div>
          )}

          {run.error?.message && <Notice tone="err">{run.error.message}</Notice>}

          {run.progress?.log_tail?.length ? (
            <pre
              className="max-h-56 overflow-y-auto rounded-lg px-4 py-3"
              style={{
                background: "var(--surface-0)",
                border: "1px solid rgba(255,255,255,0.06)",
                color: "var(--ink-muted)",
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "12px",
                lineHeight: 1.6,
                whiteSpace: "pre-wrap",
              }}
            >
              {run.progress.log_tail.join("\n")}
            </pre>
          ) : null}
        </Panel>
      )}

      {/* ── 3 · Resultado ──────────────────────────────────────────────────── */}
      {run?.result && (
        <Panel>
          <PanelHeader title="Candidato preliminar">
            <Badge tone={run.result.feasible ? "ok" : "err"}>
              {run.result.feasible ? "factible" : "infactible"}
            </Badge>
            <Badge tone="warn">{run.result.honesty}</Badge>
            <Badge tone="dim">{run.result.family}</Badge>
          </PanelHeader>

          {/* Franja de honestidad RQ-G-3 — el agregado de tres vías. */}
          {run.result.degradation?.note && (
            <Notice tone="warn">{run.result.degradation.note}</Notice>
          )}

          {/* Los QoIs que definen el motor van DESTACADOS; el resto, en la rejilla
              secundaria. Sin esta jerarquía Isp y empuje se perdían entre doce
              números del mismo tamaño. */}
          <div className="flex flex-wrap gap-x-10 gap-y-3">
            {HERO_QOIS.filter((q) => run.result!.record[q.key] !== undefined).map((q) => (
              <div key={q.key} className="flex flex-col gap-0.5">
                <span style={labelStyle}>{q.label}</span>
                <span
                  style={{
                    fontFamily: "var(--quasar-font-display)",
                    fontSize: "26px",
                    fontWeight: 600,
                    color: "var(--ink-primary)",
                    lineHeight: 1.1,
                  }}
                >
                  {fmtNum(run.result!.record[q.key])}
                  {q.unit ? (
                    <span
                      style={{
                        fontFamily: "var(--quasar-font-mono)",
                        fontSize: "13px",
                        color: "var(--ink-dim)",
                        marginLeft: "4px",
                      }}
                    >
                      {q.unit}
                    </span>
                  ) : null}
                </span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
            {Object.entries(run.result.record)
              .filter(([k, v]) => !HERO_KEYS.has(k) && (typeof v === "number" || typeof v === "string"))
              .slice(0, 12)
              .map(([k, v]) => (
                <div key={k} className="flex flex-col">
                  <span style={labelStyle}>{k}</span>
                  <span style={{ ...monoStyle, fontSize: "13px", color: "var(--ink-primary)" }}>
                    {fmtNum(v)}
                  </span>
                </div>
              ))}
          </div>

          <div className="flex flex-col gap-1">
            <span style={labelStyle}>vector de diseño θ ({run.result.family})</span>
            <div className="grid grid-cols-2 gap-x-6 gap-y-0.5 sm:grid-cols-3">
              {Object.entries(run.result.theta).map(([k, v]) => (
                <span key={k} style={{ ...monoStyle, fontSize: "12px" }}>
                  <span style={{ color: "var(--ink-dim)" }}>{k}</span> {fmtNum(v)}
                </span>
              ))}
            </div>
          </div>

          <ParetoTable
            front={run.result.pareto_front}
            total={run.result.pareto.total}
            feasible={run.result.pareto.feasible}
          />

          <Deliverables
            runId={run.run_id}
            deliverables={run.deliverables}
            artifacts={artifacts}
          />
        </Panel>
      )}

      {/* ── 4 · Reporte in-page (mismo modelo que el HTML descargable) ─────── */}
      {run?.status === "done" && run.deliverables?.report_json && (
        <PhyReport loadModel={loadReport} />
      )}

      {/* ── 4b · Geometría → STL (Slice B) ─────────────────────────────────── */}
      {run?.status === "done" && run.result?.theta && (
        <GeometryPanel runId={run.run_id} active={active} />
      )}

      {/* ── 5 · Árbol del optimizador ──────────────────────────────────────── */}
      {trace && (
        <Panel>
          <OptimizerTree
            trace={trace}
            onEvaluateTheta={onEvaluateTheta}
            evaluating={evaluating}
          />
          {evalError && <Notice tone="err">{evalError}</Notice>}
          {evalResult && <EvalResultPanel result={evalResult} />}
        </Panel>
      )}
    </div>
  );
}

// ── Geometría → STL vía el geometry bridge (Slice B) ──────────────────────────

// Tope del voxel que acepta RocketEngineDesigner: por encima de 0.4 mm el DLL
// rechaza el contrato ("V2 requiere voxel <= 0.4 mm para representar los
// nervios de 1.15 mm") y la generación muere con exit_3762504530 (0xE0434352).
const VOXEL_MAX_MM = 0.4;

function GeometryPanel({ runId, active }: { runId: string; active: boolean }) {
  const [voxel, setVoxel] = useState(String(VOXEL_MAX_MM));
  const [invocation, setInvocation] = useState<PhyrpGeometryInvocation | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  // El visor guarda a QUÉ pieza pertenece su blob: así se descarta un URL viejo
  // por comparación en el render, sin un setState síncrono dentro del efecto.
  const [viewer, setViewer] = useState<{ url: string; file: string; path: string } | null>(
    null,
  );
  // null = automático (la pieza más ligera). Sólo guarda la elección EXPLÍCITA
  // del usuario; la pieza efectiva se deriva, no se sincroniza por efecto.
  const [partOverride, setPartOverride] = useState<string | null>(null);

  // Invocaciones previas del run (disco=verdad): mostrar la más reciente.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const invs = await listPhyrpGeometry(runId);
      if (cancelled) return;
      setInvocation(invs.length > 0 ? invs[invs.length - 1] : null);
    })();
    return () => {
      cancelled = true;
    };
  }, [runId]);

  const isGenerating = invocation?.status === "running";

  // Cronómetro + polling mientras genera.
  useEffect(() => {
    if (!active || !invocation || invocation.status !== "running") return;
    const invId = invocation.invocation_id;
    let cancelled = false;
    const timer = setInterval(() => setElapsed((e) => e + 1), 1000);
    const poll = setInterval(async () => {
      const snap = await getPhyrpGeometry(runId, invId);
      if (cancelled || !snap) return;
      if (snap.status !== "running") setInvocation(snap);
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
      clearInterval(poll);
    };
  }, [active, invocation, runId]);

  // Piezas STL de la invocación, de la más LIGERA a la más pesada.
  const stlParts = useMemo(() => {
    const arts = invocation?.status === "ok" ? (invocation.artifacts ?? []) : [];
    return arts
      .filter((a) => a.filename.toLowerCase().endsWith(".stl"))
      .slice()
      .sort((a, b) => a.size_bytes - b.size_bytes);
  }, [invocation]);

  // Pieza efectiva DERIVADA: la elección del usuario si sigue existiendo, si no
  // la más ligera. Medido en una corrida real a voxel 1.0 mm: Engine 119 MB y
  // ThrustChamber 117 MB frente a 3,5 MB del InjectorHead — abrir el ensamblaje
  // por defecto castiga el navegador antes de que nadie lo haya pedido.
  const selectedPart = useMemo(() => {
    if (partOverride && stlParts.some((p) => p.path === partOverride)) return partOverride;
    return stlParts[0]?.path ?? null;
  }, [partOverride, stlParts]);

  // Carga la pieza seleccionada en el visor por blob URL autenticado.
  useEffect(() => {
    if (!selectedPart) return;
    const stl = stlParts.find((p) => p.path === selectedPart);
    if (!stl) return;
    let revoked: string | null = null;
    let cancelled = false;
    (async () => {
      const url = await fetchPhyrpArtifactBlobUrl(runId, stl.path);
      if (cancelled || !url) return;
      revoked = url;
      setViewer({ url, file: stl.filename.replace(/\.stl$/i, ""), path: stl.path });
    })();
    return () => {
      cancelled = true;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [selectedPart, stlParts, runId]);

  // Sólo se muestra si el blob corresponde a la pieza vigente.
  const viewerUrl = viewer && viewer.path === selectedPart ? viewer.url : null;
  const viewerFile = viewer && viewer.path === selectedPart ? viewer.file : null;

  const handleGenerate = useCallback(async () => {
    setGenError(null);
    setElapsed(0);
    // Suelta el blob de la generación anterior: son >100 MB y quedarían retenidos.
    setViewer(null);
    setPartOverride(null);
    const voxelMm = parseFloat(voxel);
    if (!Number.isFinite(voxelMm) || voxelMm <= 0 || voxelMm > VOXEL_MAX_MM + 1e-9) {
      setGenError(
        `El voxel debe ser menor o igual a ${VOXEL_MAX_MM} mm: el generador ` +
          "rechaza valores mayores porque no representan los nervios de 1.15 mm.",
      );
      return;
    }
    const outcome = await generatePhyrpStl(runId, voxelMm);
    if ("ok" in outcome) {
      setInvocation({
        invocation_id: outcome.invocation_id,
        status: "running",
        voxel_mm: voxelMm,
      });
    } else {
      setGenError(outcome.error);
    }
  }, [runId, voxel]);

  const stlArtifacts = invocation?.status === "ok" ? (invocation.artifacts ?? []) : [];

  return (
    <Panel>
      <PanelHeader title="Geometría">
        {/* La geometría es una aproximación imprimible del candidato — nunca el
            diseño final (RQ-G-3). */}
        <Badge tone="warn">candidato preliminar</Badge>
        {invocation?.backend ? <Badge tone="dim">{invocation.backend}</Badge> : null}
        {invocation?.contract ? <Badge tone="dim">{invocation.contract}</Badge> : null}
        {/* Con qué fluido se dimensionó la camisa: es lo que distingue una pieza
            imprimible de una térmicamente imposible con el mismo aspecto. */}
        {invocation?.coolant ? (
          <Badge tone="dim">refrigerante {invocation.coolant}</Badge>
        ) : null}
        {invocation?.material ? <Badge tone="dim">{invocation.material}</Badge> : null}
      </PanelHeader>

      {/* Un STL térmicamente imposible se ve IGUAL de bien que uno válido. */}
      {invocation?.thermally_feasible === false && (
        <Notice tone="err">
          La refrigeración no cierra con este diseño
          {invocation.T_wg_max_K != null
            ? `: la pared alcanza ≈ ${Math.round(invocation.T_wg_max_K)} K`
            : ""}
          {invocation.material ? `, por encima del límite del ${invocation.material}` : ""}
          . La pieza es geométricamente válida pero NO es un candidato imprimible —
          revisa el refrigerante y el material antes de fabricar nada.
        </Notice>
      )}

      <div className="flex items-end gap-3 flex-wrap">
        <div className="flex flex-col gap-1.5" style={{ width: "160px" }}>
          <label htmlFor="phyrp-voxel" style={labelStyle}>
            voxel [mm]
          </label>
          <input
            id="phyrp-voxel"
            type="number"
            step="0.05"
            min="0.1"
            max={VOXEL_MAX_MM}
            value={voxel}
            onChange={(e) => setVoxel(e.target.value)}
            style={inputStyle}
          />
          <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
            máximo {VOXEL_MAX_MM} mm
          </span>
        </div>
        <button
          type="button"
          onClick={handleGenerate}
          disabled={isGenerating}
          className="rounded-lg px-5 py-2.5 text-[13px] font-medium transition-colors"
          style={{
            background: isGenerating ? "var(--surface-3)" : "var(--electric)",
            color: isGenerating ? "var(--ink-dim)" : "var(--surface-0)",
            border: `1px solid ${isGenerating ? "var(--surface-3)" : "var(--electric)"}`,
            cursor: isGenerating ? "not-allowed" : "pointer",
          }}
        >
          {isGenerating ? "Generando…" : "Generar STL"}
        </button>
        <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
          θ verificado → contrato phy-rp/1.1 → RocketEngineDesigner (PicoGK) vía
          Quasar-Bridge
        </span>
      </div>

      {genError && <Notice tone="err">{genError}</Notice>}

      {isGenerating && (
        <div className="flex flex-col gap-3 py-2">
          <span style={{ ...monoStyle, fontSize: "14px", color: "var(--electric)" }}>
            Generando geometría… ({elapsed} s)
          </span>
          <div
            className="h-1.5 w-full overflow-hidden rounded-full"
            style={{ background: "var(--surface-3)" }}
          >
            <div
              className="h-full animate-pulse rounded-full"
              style={{ width: "40%", background: "var(--electric)" }}
            />
          </div>
        </div>
      )}

      {invocation?.status === "error" && (
        <Notice tone="err">
          La generación falló: {invocation.error?.code ?? "sin código"} —{" "}
          {invocation.error?.message ?? "sin detalle del backend"}. El fallo del
          generador suele ser determinista; revisa el candidato antes de reintentar.
        </Notice>
      )}

      {invocation?.status === "ok" && (
        // El visor manda: a media columna la pieza se ve en miniatura y no se
        // puede inspeccionar (misma decisión que en Phy-CC).
        <div className="flex flex-col gap-6">
          {/* Selector de pieza: el ensamblaje puede pesar >100 MB y no se carga
              sin que el usuario lo pida explícitamente. */}
          {stlParts.length > 1 && (
            <div className="flex items-center gap-2 flex-wrap">
              <span style={labelStyle}>pieza</span>
              {stlParts.map((p) => {
                const isSel = selectedPart === p.path;
                const mb = p.size_bytes / (1024 * 1024);
                return (
                  <button
                    key={p.path}
                    type="button"
                    onClick={() => setPartOverride(p.path)}
                    className="rounded-lg px-3 py-1.5 transition-colors"
                    style={{
                      ...monoStyle,
                      fontSize: "12px",
                      color: "var(--ink-primary)",
                      background: isSel ? "var(--surface-2)" : "var(--surface-0)",
                      border: `1px solid ${isSel ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
                      cursor: "pointer",
                    }}
                  >
                    {p.filename.replace(/\.stl$/i, "").replace(/^.*?_/, "")}{" "}
                    <span style={{ color: mb > 50 ? "var(--warning)" : "var(--ink-dim)" }}>
                      {mb.toFixed(1)} MB
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {selectedPart &&
            (stlParts.find((p) => p.path === selectedPart)?.size_bytes ?? 0) >
              50 * 1024 * 1024 && (
              <Notice tone="warn">
                Esta pieza supera los 50 MB: cargarla en el visor puede tardar y
                consumir memoria. Subir el voxel en la generación produce mallas
                más ligeras.
              </Notice>
            )}

          {viewerUrl ? (
            <StlViewer
              url={viewerUrl}
              filename={viewerFile ?? undefined}
              height="min(70vh, 720px)"
            />
          ) : (
            <div
              className="flex items-center justify-center rounded-lg px-6 text-center"
              style={{
                height: "min(70vh, 720px)",
                background: "var(--surface-0)",
                border: "1px solid rgba(255,255,255,0.06)",
                color: "var(--ink-muted)",
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "14px",
              }}
            >
              Cargando el STL en el visor…
            </div>
          )}

          <div className="flex flex-col gap-2">
            <span style={labelStyle}>artefactos</span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {stlArtifacts.map((a) => (
                <div
                  key={a.path}
                  className="flex items-center justify-between gap-3 rounded-lg px-3 py-2"
                  style={{
                    background: "var(--surface-2)",
                    border: "1px solid rgba(255,255,255,0.06)",
                  }}
                >
                  <div className="flex flex-col gap-0.5 overflow-hidden">
                    <span
                      style={{
                        ...monoStyle,
                        fontSize: "12px",
                        color: "var(--ink-primary)",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {a.filename}
                    </span>
                    <span
                      title={a.sha256}
                      style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}
                    >
                      {a.sha256.slice(0, 12)} · {(a.size_bytes / (1024 * 1024)).toFixed(1)} MB
                    </span>
                    {/* Veredicto de malla: una pieza NO ESTANCA se ve idéntica
                        en el visor y falla al imprimir. Las sillas de marching
                        cubes (manifold=false) no rompen la impresión, así que
                        no disparan la alerta — sólo se informan. */}
                    {a.mesh && !a.mesh.printable && (
                      <span
                        title={`${a.mesh.n_boundary_edges} aristas de borde · ${a.mesh.degenerate} triángulos degenerados`}
                        style={{ ...monoStyle, fontSize: "11px", color: "var(--warning)" }}
                      >
                        malla no estanca · {a.mesh.n_boundary_edges} aristas de
                        borde
                      </span>
                    )}
                    {a.mesh && a.mesh.printable && a.mesh.degenerate > 0 && (
                      <span
                        title="Triángulos degenerados de marching cubes: no rompen la impresión, pero bajan con un voxel más fino"
                        style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}
                      >
                        {a.mesh.degenerate} degenerados (voxel grueso)
                      </span>
                    )}
                  </div>
                  <a
                    href={phyrpArtifactUrl(runId, a.path)}
                    download={a.filename}
                    className="rounded-lg px-3 py-1.5"
                    style={{
                      ...monoStyle,
                      fontSize: "12px",
                      color: "var(--ink-primary)",
                      background: "var(--surface-0)",
                      border: "1px solid rgba(255,255,255,0.10)",
                      textDecoration: "none",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Descargar
                  </a>
                </div>
              ))}
            </div>
            {/* Circuito regenerativo: si no cierra, el refrigerante se
                descarga en vez de reinyectarse y el motor quema combustible
                que no empuja. Como el defecto térmico, no se ve en el STL. */}
            {invocation.circuit_closes === false && (
              <span style={{ ...monoStyle, fontSize: "12px", color: "var(--warning)" }}>
                ⚠ circuito abierto · el refrigerante se descarga en vez de
                reinyectarse
              </span>
            )}
            {invocation.circuit_closes === true && (
              <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
                circuito cerrado · ΔP {invocation.dp_circuit_bar} bar · bomba{" "}
                {invocation.p_pump_frac_pc}·pc · refrigerante sale{" "}
                {invocation.coolant_phase_out}
              </span>
            )}
            {invocation.unresolved_features?.length ? (
              <span
                title="La voxelización no resuelve estos rasgos: el STL no los contiene aunque el contrato los describa"
                style={{ ...monoStyle, fontSize: "12px", color: "var(--warning)" }}
              >
                ⚠ ausentes del STL por sub-voxel:{" "}
                {invocation.unresolved_features.join(", ")}
              </span>
            ) : null}
            {invocation.duration_s != null && (
              <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
                generado en {Math.round(invocation.duration_s)} s · voxel{" "}
                {invocation.voxel_mm} mm
                {invocation.part_name ? ` · ${invocation.part_name}` : ""}
              </span>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}

// ── Diseño custom: variables de diseño clavadas (fixed_vars) ──────────────────

function FixedVarsForm({
  designVars,
  family,
  values,
  onChange,
  onClear,
}: {
  designVars: PhyrpDesignVar[];
  family: string;
  values: Record<string, string>;
  onChange: (name: string, value: string) => void;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  // Sólo las fijables: el punto de operación (las 5 últimas) lo rechaza DesignSpec
  // porque se fija con los campos del spec (pc, Tc, γ, masa molar, rt).
  const fijables = designVars.filter((v) => v.fixable);
  const activas = Object.entries(values).filter(([, v]) => v !== "").length;

  if (!fijables.length) return null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3 flex-wrap">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          style={{
            ...monoStyle,
            fontSize: "12px",
            background: "transparent",
            border: "1px solid var(--surface-3)",
            borderRadius: "6px",
            padding: "5px 10px",
            cursor: "pointer",
          }}
        >
          {open ? "▾" : "▸"} diseño custom — clavar variables ({fijables.length}{" "}
          disponibles en {family === "both" ? "bell" : family})
        </button>
        {activas > 0 && <Badge tone="ok">{activas} clavadas</Badge>}
        {activas > 0 && (
          <button
            type="button"
            onClick={onClear}
            style={{
              ...monoStyle,
              fontSize: "11px",
              background: "transparent",
              border: "none",
              color: "var(--ink-dim)",
              cursor: "pointer",
              textDecoration: "underline",
            }}
          >
            limpiar
          </button>
        )}
      </div>

      {open && (
        <>
          <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
            Deja un campo vacío para que el optimizador lo busque. Las variables del
            punto de operación no aparecen: se fijan con los campos del spec.
            {family === "both" &&
              " Con 'both' se aplican a la familia bell; aerospike tiene otro vector."}
          </span>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {fijables.map((v) => (
              <label key={v.name} className="flex flex-col gap-1">
                <span style={labelStyle}>{v.name}</span>
                <input
                  type="number"
                  value={values[v.name] ?? ""}
                  placeholder={`${fmtNum(v.lo, 3)} … ${fmtNum(v.hi, 3)}`}
                  min={v.lo}
                  max={v.hi}
                  onChange={(e) => onChange(v.name, e.target.value)}
                  style={inputStyle}
                />
              </label>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ── Frente de Pareto tabulado ─────────────────────────────────────────────────

function ParetoTable({
  front,
  total,
  feasible,
}: {
  front: Array<Record<string, number | string | boolean | null>>;
  total: number;
  feasible: number;
}) {
  const cols = ["Isp_vac", "Isp_SL", "CF_vac", "eps", "rt_mm"];
  const shown = front.slice(0, 12);
  return (
    <div className="flex flex-col gap-2">
      <span style={labelStyle}>
        frente de Pareto verificado — {total} puntos ({feasible} factibles)
      </span>
      {shown.length === 0 ? (
        <span style={monoStyle}>La corrida no produjo frente.</span>
      ) : (
        <div className="overflow-x-auto">
          <table
            style={{
              borderCollapse: "collapse",
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              minWidth: "520px",
            }}
          >
            <thead>
              <tr>
                {["#", ...cols, "source"].map((c) => (
                  <th
                    key={c}
                    style={{
                      textAlign: "left",
                      padding: "6px 12px 6px 0",
                      color: "var(--ink-dim)",
                      fontWeight: 500,
                      borderBottom: "1px solid rgba(255,255,255,0.10)",
                    }}
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((p, i) => (
                <tr key={i}>
                  <td style={{ padding: "5px 12px 5px 0", color: "var(--ink-dim)" }}>
                    {p.feasible ? "✓" : "·"}
                  </td>
                  {cols.map((c) => (
                    <td
                      key={c}
                      style={{
                        padding: "5px 12px 5px 0",
                        color: p.feasible ? "var(--ink-primary)" : "var(--ink-muted)",
                      }}
                    >
                      {fmtNum(p[c])}
                    </td>
                  ))}
                  <td style={{ padding: "5px 0", color: "var(--ink-dim)" }}>
                    {String(p.source ?? "—")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {front.length > shown.length && (
        <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
          mostrando {shown.length} de {front.length} — el frente completo está en el
          checkpoint descargable
        </span>
      )}
    </div>
  );
}

// ── Entregables descargables ──────────────────────────────────────────────────

function Deliverables({
  runId,
  deliverables,
  artifacts,
}: {
  runId: string;
  deliverables: PhyrpRunSnapshot["deliverables"];
  artifacts: PhyrpArtifact[];
}) {
  if (!artifacts.length) return null;
  const kb = (n: number) => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`);
  // El reporte primero: es el entregable que la gente busca.
  const orden = (p: string) =>
    p === "report.html" ? 0 : p === "report.json" ? 1 : p.endsWith(".json") ? 2 : 3;
  const lista = [...artifacts].sort((a, b) => orden(a.path) - orden(b.path));

  return (
    <div className="flex flex-col gap-2">
      <span style={labelStyle}>entregables</span>
      <div className="flex flex-wrap gap-2">
        {lista.map((a) => (
          <a
            key={a.path}
            href={phyrpArtifactUrl(runId, a.path)}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg px-3 py-2 transition-colors"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: "var(--ink-primary)",
              background: "var(--surface-0)",
              border: "1px solid rgba(255,255,255,0.10)",
              textDecoration: "none",
            }}
          >
            {a.path}{" "}
            <span style={{ color: "var(--ink-dim)" }}>{kb(a.size_bytes)}</span>
          </a>
        ))}
      </div>
      {deliverables && deliverables.report === null && (
        <span style={{ ...monoStyle, fontSize: "11px", color: "var(--warning)" }}>
          El HTML del reporte no se generó en esta corrida — el resto de entregables
          sigue siendo válido.
        </span>
      )}
    </div>
  );
}

// ── Campo del spec, renderizado desde el schema ───────────────────────────────

function SpecField({
  field,
  value,
  onChange,
}: {
  field: PhyrpField;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span style={labelStyle}>
        {field.label}
        {field.unit ? ` [${field.unit}]` : ""}
      </span>
      {field.type === "choice" ? (
        <select value={value} onChange={(e) => onChange(e.target.value)} style={inputStyle}>
          {field.optional && <option value="">—</option>}
          {(field.choices ?? []).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      ) : (
        <input
          type={field.type === "number" ? "number" : "text"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          style={inputStyle}
        />
      )}
      {field.note && (
        <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
          {field.note}
        </span>
      )}
    </label>
  );
}

// ── Resultado de la evaluación directa de θ (diseño custom) ───────────────────

function EvalResultPanel({ result }: { result: PhyrpEvalResponse }) {
  return (
    <div
      className="flex flex-col gap-3 rounded-lg p-4"
      style={{ background: "var(--surface-1)", border: "1px solid var(--electric)" }}
    >
      <div className="flex items-center gap-3 flex-wrap">
        <span style={labelStyle}>evaluación directa de θ · {result.family}</span>
        <Badge tone={result.degraded ? "warn" : "ok"}>
          {result.degraded ? "degradó de fidelidad" : "sin degradación"}
        </Badge>
        <Badge tone="warn">{result.honesty}</Badge>
      </div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
        {Object.entries(result.record)
          .filter(([, v]) => typeof v === "number" || typeof v === "string")
          .slice(0, 12)
          .map(([k, v]) => (
            <div key={k} className="flex flex-col">
              <span style={labelStyle}>{k}</span>
              <span style={{ ...monoStyle, fontSize: "13px", color: "var(--ink-primary)" }}>
                {fmtNum(v)}
              </span>
            </div>
          ))}
      </div>
      <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
        source: {result.source}
      </span>
    </div>
  );
}

export default PhyrpView;
