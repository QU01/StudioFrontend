"use client";

// PhyccView (pivote D-111, 05-09) — Phy-CC DIRECTO en Studio, tal como funciona en su CLI.
//
// La GUI espeja la experiencia de `Phy-Models/Phy-CC/phycc_cli.py`:
//   1. Wizard de especificación — los prompts de `run_wizard`/`_ask` como formulario
//      tipado (defaults/unidades del schema del backend, NUNCA inventados aquí).
//   2. Panel de corrida — lanzamiento + progreso vivo (polling del status; el Round n/m
//      y el log que la CLI imprimiría, en mono estilo terminal).
//   3. Entregables Capa 5 — panel "Recommended design" (QoIs, factibilidad, márgenes
//      estructurales, Pareto), reporte HTML, dataset CSV, mapa off-design.
//   4. Geometría — STL vía el geometry bridge, renderizado en el StlViewer EXISTENTE
//      (three r185, client-only) + descarga de artefactos.
//
// La física NO pasa por el design_engine (D-111): el PR objetivo es un target numérico
// (=5.0) que Phy-CC nativo maneja. Cero hex hardcodeados (tokens de marca, RQ-G-5).
// El visor carga por blob URL autenticado (el endpoint exige Bearer; Pitfall 4: nunca
// base64 embebido en JSON).

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type {
  PhyccField,
  PhyccGeometryInvocation,
  PhyccRunConfig,
  PhyccRunSnapshot,
  PhyccSchema,
  PhyccStlArtifact,
} from "@/lib/phycc";
import type { PhyTrace } from "@/lib/phycc";
import {
  fetchPhyccArtifactBlobUrl,
  generatePhyccStl,
  getPhyccGeometry,
  getPhyccRun,
  getPhyccSchema,
  getPhyccTrace,
  launchPhyccRun,
  listPhyccGeometry,
  listPhyccRuns,
  phyccArtifactUrl,
} from "@/lib/phycc";
import PhyccReport from "./PhyccReport";
import OptimizerTree from "../phy/OptimizerTree";
import { Badge, Panel, PanelHeader, SectionTitle, inputStyle, labelStyle } from "./ui";

// Visor STL client-only con import dinámico ssr:false (Pitfall 5, Next 16) — el MISMO
// visor de 05-06 (conexión directa pedida por el pivote).
const StlViewer = dynamic(() => import("@/components/geometry/StlViewer"), { ssr: false });

const POLL_INTERVAL_MS = 2000;

interface PhyccViewProps {
  active: boolean;
}

// ── Helpers de presentación ────────────────────────────────────────────────────

function fmtNum(v: unknown, digits = 3): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return "—";
  return v.toFixed(digits);
}

// Las primitivas visuales (labelStyle, inputStyle, SectionTitle, Badge) viven en
// ./ui — compartidas con PhyccReport para que ambos usen los mismos tokens.

// ── Vista principal ────────────────────────────────────────────────────────────

export function PhyccView({ active }: PhyccViewProps) {
  const [schema, setSchema] = useState<PhyccSchema | null>(null);
  const [schemaError, setSchemaError] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const [run, setRun] = useState<PhyccRunSnapshot | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);

  // Carga inicial (al activar la vista): schema del wizard + última corrida conocida.
  const loadedRef = useRef(false);
  useEffect(() => {
    if (!active || loadedRef.current) return;
    let cancelled = false;
    (async () => {
      const [sch, runs] = await Promise.all([getPhyccSchema(), listPhyccRuns()]);
      if (cancelled) return;
      if (!sch) {
        setSchemaError(true);
        return;
      }
      // Marca cargado SOLO tras un fetch exitoso NO cancelado. Bajo StrictMode
      // (Next dev) el efecto se doble-invoca al montar la vista fresca (active=true
      // al seleccionar el modelo en el selector); setear el ref ANTES del fetch
      // bloqueaba la 2ª invocación mientras la 1ª se descartaba por `cancelled`,
      // dejando la vista en blanco (schema null, sin error).
      loadedRef.current = true;
      setSchemaError(false);
      setSchema(sch);
      // Defaults del wizard (los MISMOS de la CLI) como estado inicial del formulario.
      const initial: Record<string, string> = {};
      for (const f of sch.fields) {
        initial[f.name] = f.default == null ? "" : String(f.default);
      }
      initial["map"] = sch.outputs.map.default ? "true" : "false";
      setForm(initial);
      // Reanudar la corrida más reciente (disco=verdad) si existe.
      if (runs.length > 0) setRun(runs[runs.length - 1]);
    })();
    return () => {
      cancelled = true;
    };
  }, [active]);

  // Polling de la corrida activa mientras corre (solo con la vista activa).
  useEffect(() => {
    if (!active || !run || run.status !== "running") return;
    const runId = run.run_id;
    let cancelled = false;
    const poll = setInterval(async () => {
      const snap = await getPhyccRun(runId);
      if (cancelled || !snap) return;
      setRun(snap);
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, [active, run]);

  const setField = useCallback((name: string, value: string) => {
    setForm((prev) => ({ ...prev, [name]: value }));
  }, []);

  const handleLaunch = useCallback(async () => {
    if (!schema) return;
    setLaunchError(null);
    setLaunching(true);
    const num = (name: string, fallback: number): number => {
      const v = parseFloat(form[name] ?? "");
      return Number.isFinite(v) ? v : fallback;
    };
    const cfg: PhyccRunConfig = {
      pr: num("pr", 5.0),
      mdot: num("mdot", 0.25),
      rpm_max: num("rpm_max", 120000),
      mu_max: num("mu_max", 1.85),
      r2_max: num("r2_max", 70.0),
      power_max: form["power_max"] ? num("power_max", 0) : null,
      t0: num("t0", 288.15),
      p0: num("p0", 101325.0),
      material: form["material"] || null,
      quick: (form["mode"] ?? "quick") !== "full",
      map: form["map"] === "true",
    };
    const outcome = await launchPhyccRun(cfg);
    setLaunching(false);
    if ("ok" in outcome) {
      setRun({ run_id: outcome.run_id, status: "running", progress: { round: 0 } });
    } else {
      setLaunchError(outcome.error);
    }
  }, [schema, form]);

  const isRunning = run?.status === "running";

  return (
    <div className="flex flex-col gap-6 p-6">
      {/* Header de la vista */}
      <div className="flex items-center gap-3 flex-wrap">
        <h1
          style={{
            fontFamily: "var(--quasar-font-display)",
            fontSize: "24px",
            fontWeight: 600,
            color: "var(--ink-primary)",
            letterSpacing: "0.04em",
          }}
        >
          Phy-CC
        </h1>
        <Badge tone="dim">compresor centrífugo · espec → Pareto verificado → STL</Badge>
        {schema && !schema.fidelity.l1_available ? (
          <Badge tone="warn">
            L1 no disponible — corrida L0 (meanline), igual que la CLI
          </Badge>
        ) : null}
      </div>

      {schemaError ? (
        <div
          className="rounded-lg px-4 py-3"
          style={{
            background: "rgba(239,68,68,0.10)",
            border: "1px solid rgba(239,68,68,0.35)",
            color: "var(--error)",
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
          }}
        >
          No se pudo cargar el schema de Phy-CC. Verifica que el backend esté activo y que
          Phy-Models/Phy-CC exista en el repo.
        </div>
      ) : null}

      {/* 1 · Wizard de especificación (los prompts de la CLI como formulario) */}
      {schema ? (
        <WizardPanel
          schema={schema}
          form={form}
          setField={setField}
          onLaunch={handleLaunch}
          launching={launching}
          disabled={isRunning}
          launchError={launchError}
        />
      ) : null}

      {/* 2 · Panel de corrida (progreso vivo, el output que la CLI imprimiría) */}
      {run ? <RunPanel run={run} /> : null}

      {/* 3 · Entregables Capa 5 */}
      {run && run.status === "done" && run.result ? <DeliverablesPanel run={run} /> : null}

      {/* 3b · Reporte de diseño renderizado DENTRO de la vista (todo 05-09) */}
      {run && run.status === "done" ? <PhyccReport runId={run.run_id} /> : null}

      {/* 3c · Árbol del optimizador — mismo componente que Phy-RP (Slice C) */}
      {run ? <OptimizerTreePanel runId={run.run_id} running={run.status === "running"} active={active} /> : null}

      {/* 4 · Geometría STL + visor 3D existente */}
      {run && run.status === "done" ? (
        <GeometryPanel runId={run.run_id} active={active} voxelDefault={schema?.outputs.voxel_mm_default ?? 0.8} />
      ) : null}
    </div>
  );
}

// ── 1 · Wizard ────────────────────────────────────────────────────────────────

function WizardPanel({
  schema,
  form,
  setField,
  onLaunch,
  launching,
  disabled,
  launchError,
}: {
  schema: PhyccSchema;
  form: Record<string, string>;
  setField: (name: string, value: string) => void;
  onLaunch: () => void;
  launching: boolean;
  disabled: boolean;
  launchError: string | null;
}) {
  const mode = form["mode"] ?? "quick";
  const budget = mode === "full" ? schema.budget.full : schema.budget.quick;

  return (
    <div
      className="flex flex-col gap-4 rounded-lg p-6"
      style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      <div className="flex items-center justify-between flex-wrap gap-2">
        <SectionTitle>Specification Wizard</SectionTitle>
        <span style={{ ...labelStyle, textTransform: "none", letterSpacing: "0.02em" }}>
          fuente: {schema.source}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {schema.fields.map((f) => (
          <WizardField key={f.name} field={f} value={form[f.name] ?? ""} setField={setField} />
        ))}
        {/* Mapa off-design (flag --map de la CLI) */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="phycc-map" style={labelStyle}>
            {schema.outputs.map.label}
          </label>
          <select
            id="phycc-map"
            value={form["map"] ?? "false"}
            onChange={(e) => setField("map", e.target.value)}
            style={inputStyle}
          >
            <option value="false">no</option>
            <option value="true">sí (map.csv)</option>
          </select>
        </div>
      </div>

      <div className="flex items-center gap-4 flex-wrap">
        <button
          type="button"
          onClick={onLaunch}
          disabled={disabled || launching}
          className="rounded-lg px-5 py-2.5 text-[13px] font-medium transition-colors"
          style={{
            background: disabled || launching ? "var(--surface-3)" : "var(--electric)",
            color: disabled || launching ? "var(--ink-dim)" : "var(--surface-0)",
            border: `1px solid ${disabled || launching ? "var(--surface-3)" : "var(--electric)"}`,
            cursor: disabled || launching ? "not-allowed" : "pointer",
          }}
        >
          {launching ? "Lanzando…" : disabled ? "Corrida en curso…" : "Lanzar optimización"}
        </button>
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-muted)" }}>
          Budget: {budget.n_init} init + {budget.rounds}×{budget.batch_size} acquisition
          {mode !== "full" ? " (quick)" : ""}
        </span>
      </div>

      {launchError ? (
        <div
          className="rounded-lg px-4 py-3"
          style={{
            background: "rgba(239,68,68,0.10)",
            border: "1px solid rgba(239,68,68,0.35)",
            color: "var(--error)",
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
          }}
        >
          {launchError}
        </div>
      ) : null}
    </div>
  );
}

function WizardField({
  field,
  value,
  setField,
}: {
  field: PhyccField;
  value: string;
  setField: (name: string, value: string) => void;
}) {
  const id = `phycc-${field.name}`;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} style={labelStyle}>
        {field.label}
        {field.unit ? ` [${field.unit}]` : ""}
      </label>
      {field.type === "choice" ? (
        <select
          id={id}
          value={value}
          onChange={(e) => setField(field.name, e.target.value)}
          style={inputStyle}
        >
          {(field.choices ?? []).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={id}
          type="number"
          step="any"
          value={value}
          placeholder={field.optional ? "(opcional)" : undefined}
          onChange={(e) => setField(field.name, e.target.value)}
          style={inputStyle}
        />
      )}
    </div>
  );
}

// ── 2 · Panel de corrida (progreso estilo CLI) ─────────────────────────────────

function RunPanel({ run }: { run: PhyccRunSnapshot }) {
  const progress = run.progress ?? {};
  const rounds = progress.rounds ?? 0;
  const round = progress.round ?? 0;
  const frac = rounds > 0 ? Math.min(round / rounds, 1) : 0;
  const tail = progress.log_tail ?? [];

  return (
    <div
      className="flex flex-col gap-3 rounded-lg p-6"
      style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      <div className="flex items-center gap-3 flex-wrap">
        <SectionTitle>Autonomous optimization</SectionTitle>
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-dim)" }}>
          run {run.run_id}
        </span>
        {run.status === "running" ? (
          <Badge tone="dim">
            {progress.stage === "deliverables" ? "generando entregables…" : "optimizando…"}
          </Badge>
        ) : run.status === "done" ? (
          <Badge tone="ok">terminada</Badge>
        ) : (
          <Badge tone="err">falló</Badge>
        )}
        {run.fidelity ? <Badge tone="dim">fidelidad {run.fidelity}</Badge> : null}
      </div>

      {run.status === "running" ? (
        <>
          <div className="flex items-center gap-3">
            <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "13px", color: "var(--electric)" }}>
              Round {round}/{rounds || "—"}
            </span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ background: "var(--surface-3)" }}>
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${Math.max(frac * 100, 4)}%`, background: "var(--electric)" }}
              />
            </div>
          </div>
        </>
      ) : null}

      {/* Log tail — lo que la CLI imprimiría, en mono estilo terminal. */}
      {tail.length > 0 ? (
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
          {tail.join("\n")}
        </pre>
      ) : null}

      {run.status === "failed" && run.error ? (
        <div
          className="rounded-lg px-4 py-3"
          style={{
            background: "rgba(239,68,68,0.10)",
            border: "1px solid rgba(239,68,68,0.35)",
            color: "var(--error)",
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            whiteSpace: "pre-wrap",
          }}
        >
          {run.error.message ?? "La corrida falló sin detalle."}
        </div>
      ) : null}
    </div>
  );
}

// ── 3 · Entregables Capa 5 ─────────────────────────────────────────────────────

function DeliverablesPanel({ run }: { run: PhyccRunSnapshot }) {
  const result = run.result!;
  const rec = result.record ?? {};
  const structural = result.structural;
  const deliverables = run.deliverables;
  const targetPr = (run.config?.["pr"] as number | undefined) ?? null;

  const rows: Array<[string, React.ReactNode]> = [
    [
      "PR",
      <span key="pr">
        <strong style={{ color: "var(--ink-primary)" }}>{fmtNum(rec["PR"])}</strong>
        {targetPr != null ? (
          <span style={{ color: "var(--ink-dim)" }}> (target {fmtNum(targetPr, 2)})</span>
        ) : null}
      </span>,
    ],
    ["polytropic η", fmtNum(rec["eta_poly"])],
    ["Mu", fmtNum(rec["Mu"])],
    [
      "Power",
      typeof rec["power_W"] === "number" ? `${(rec["power_W"] / 1000).toFixed(1)} kW` : "—",
    ],
    ["Pareto", `${result.pareto.total} puntos (${result.pareto.feasible} factibles)`],
    ["Source", String(rec["source"] ?? "—")],
  ];

  return (
    <div
      className="flex flex-col gap-4 rounded-lg p-6"
      style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      <div className="flex items-center gap-3 flex-wrap">
        <SectionTitle>Recommended design</SectionTitle>
        {result.feasible ? <Badge tone="ok">FEASIBLE</Badge> : <Badge tone="err">INFEASIBLE</Badge>}
        {structural ? (
          structural.feasible_struct ? (
            <Badge tone="ok">
              MARGINS OK · {structural.material} · burst {fmtNum(structural.burst_margin, 2)}
            </Badge>
          ) : (
            <Badge tone="err">MARGIN VIOLATED · {structural.material}</Badge>
          )
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* QoIs del panel final de la CLI */}
        <div className="flex flex-col gap-2">
          {rows.map(([k, v]) => (
            <div
              key={k}
              className="flex items-center justify-between gap-3 rounded-lg px-3 py-2"
              style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
            >
              <span style={labelStyle}>{k}</span>
              <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "13px", color: "var(--ink-muted)" }}>
                {v}
              </span>
            </div>
          ))}
        </div>

        {/* Vector de diseño θ por nombre + descargas */}
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <span style={labelStyle}>Vector de diseño θ</span>
            <div
              className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg px-4 py-3"
              style={{ background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.06)" }}
            >
              {Object.entries(result.theta ?? {}).map(([name, val]) => (
                <div key={name} className="flex items-center justify-between gap-2">
                  <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-dim)" }}>
                    {name}
                  </span>
                  <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-muted)" }}>
                    {fmtNum(val)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span style={labelStyle}>Entregables (Capa 5)</span>
            <div className="flex flex-wrap gap-2">
              {/* El HTML descargable es EL MISMO reporte que se renderiza abajo
                  (mismo modelo report.json) — no una variante divergente. */}
              {deliverables?.report ? (
                <ArtifactLink
                  runId={run.run_id}
                  relPath={deliverables.report}
                  label="Reporte (HTML descargable)"
                />
              ) : null}
              {deliverables?.dataset_csv ? (
                <ArtifactLink
                  runId={run.run_id}
                  relPath={deliverables.dataset_csv}
                  label={`Dataset CSV (${deliverables.dataset_rows ?? 0} filas)`}
                />
              ) : null}
              {deliverables?.map_csv ? (
                <ArtifactLink runId={run.run_id} relPath={deliverables.map_csv} label="Mapa off-design CSV" />
              ) : null}
              <ArtifactLink runId={run.run_id} relPath="geometry/impeller.json" label="impeller.json" />
            </div>
            {deliverables?.map && deliverables.map.length > 0 ? (
              <div className="flex flex-col gap-1 pt-1">
                <span style={labelStyle}>Off-design (proxy L0 — VALIDATION.md §3)</span>
                {deliverables.map.map((sl) => (
                  <span
                    key={sl.speed_frac}
                    style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-muted)" }}
                  >
                    N={sl.speed_frac.toFixed(2)} ({Math.round(sl.rpm).toLocaleString()} RPM):{" "}
                    {sl.mdot_surge != null && sl.mdot_choke != null
                      ? `${sl.mdot_surge.toFixed(3)} – ${sl.mdot_choke.toFixed(3)} kg/s`
                      : "sin rango estable"}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Descarga autenticada de un entregable (blob → <a download>) — el endpoint exige Bearer. */
function ArtifactLink({ runId, relPath, label }: { runId: string; relPath: string; label: string }) {
  const [busy, setBusy] = useState(false);
  const handleClick = useCallback(async () => {
    setBusy(true);
    const url = await fetchPhyccArtifactBlobUrl(runId, relPath);
    setBusy(false);
    if (!url) return;
    const a = document.createElement("a");
    a.href = url;
    a.download = relPath.split("/").pop() ?? relPath;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }, [runId, relPath]);

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={busy}
      title={phyccArtifactUrl(runId, relPath)}
      className="rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors"
      style={{
        background: "transparent",
        color: "var(--electric)",
        border: "1px solid var(--surface-3)",
        cursor: busy ? "wait" : "pointer",
      }}
    >
      {busy ? "Descargando…" : label}
    </button>
  );
}

// ── 4 · Geometría STL + visor existente ───────────────────────────────────────

// ── 3c · Árbol del optimizador (contrato phy-trace/1.0, compartido) ────────────

function OptimizerTreePanel({
  runId,
  running,
  active,
}: {
  runId: string;
  running: boolean;
  active: boolean;
}) {
  const [trace, setTrace] = useState<PhyTrace | null>(null);

  // Se refresca mientras corre (traza EN VIVO: el checkpoint se reescribe por
  // ronda) y una vez al terminar. Phy-CC no tiene "evaluar θ", así que
  // OptimizerTree se monta SIN onEvaluateTheta — el botón no aparece.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const load = async () => {
      const t = await getPhyccTrace(runId);
      if (!cancelled && t) setTrace(t);
    };
    load();
    if (!running) return;
    const poll = setInterval(load, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, [runId, running, active]);

  if (!trace || (trace.candidates.length === 0 && trace.warnings.length === 0)) {
    return null;
  }
  return (
    <Panel>
      <PanelHeader title="Árbol del optimizador" />
      <OptimizerTree trace={trace} />
    </Panel>
  );
}

function GeometryPanel({
  runId,
  active,
  voxelDefault,
}: {
  runId: string;
  active: boolean;
  voxelDefault: number;
}) {
  const [voxel, setVoxel] = useState<string>(String(voxelDefault));
  const [invocation, setInvocation] = useState<PhyccGeometryInvocation | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [viewerUrl, setViewerUrl] = useState<string | null>(null);
  const [viewerFile, setViewerFile] = useState<string | null>(null);

  // Invocaciones previas del run (disco=verdad): mostrar la más reciente.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const invs = await listPhyccGeometry(runId);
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
      const snap = await getPhyccGeometry(runId, invId);
      if (cancelled || !snap) return;
      if (snap.status !== "running") setInvocation(snap);
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
      clearInterval(poll);
    };
  }, [active, invocation, runId]);

  // Al completar: cargar el STL del impeller (o el primero) en el visor por blob URL.
  useEffect(() => {
    if (!invocation || invocation.status !== "ok") return;
    const arts = invocation.artifacts ?? [];
    const stl =
      arts.find((a) => a.kind === "stl_impeller") ??
      arts.find((a) => a.filename.toLowerCase().endsWith(".stl")) ??
      null;
    if (!stl) return;
    let revoked: string | null = null;
    let cancelled = false;
    (async () => {
      const url = await fetchPhyccArtifactBlobUrl(runId, stl.path);
      if (cancelled || !url) return;
      revoked = url;
      setViewerUrl(url);
      setViewerFile(stl.filename.replace(/\.stl$/i, ""));
    })();
    return () => {
      cancelled = true;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [invocation, runId]);

  const handleGenerate = useCallback(async () => {
    setGenError(null);
    setElapsed(0);
    setViewerUrl(null);
    const v = parseFloat(voxel);
    const voxelMm = Number.isFinite(v) && v > 0 ? v : voxelDefault;
    const outcome = await generatePhyccStl(runId, voxelMm);
    if ("ok" in outcome) {
      setInvocation({ invocation_id: outcome.invocation_id, status: "running", voxel_mm: voxelMm });
    } else {
      setGenError(outcome.error);
    }
  }, [runId, voxel, voxelDefault]);

  const stlArtifacts: PhyccStlArtifact[] =
    invocation?.status === "ok" ? (invocation.artifacts ?? []) : [];

  return (
    <div
      className="flex flex-col gap-4 rounded-lg p-6"
      style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      <div className="flex items-center gap-3 flex-wrap">
        <SectionTitle>Geometría</SectionTitle>
        {/* Honestidad (convención del proyecto): la geometría es una aproximación
            imprimible del candidato — nunca se presenta como el diseño final. */}
        <Badge tone="warn">Candidato preliminar</Badge>
        {invocation?.backend ? <Badge tone="dim">{invocation.backend}</Badge> : null}
      </div>

      <div className="flex items-end gap-3 flex-wrap">
        <div className="flex flex-col gap-1.5" style={{ width: "160px" }}>
          <label htmlFor="phycc-voxel" style={labelStyle}>
            voxel [mm]
          </label>
          <input
            id="phycc-voxel"
            type="number"
            step="0.1"
            min="0.1"
            max="5"
            value={voxel}
            onChange={(e) => setVoxel(e.target.value)}
            style={inputStyle}
          />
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
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-dim)" }}>
          impeller.json real de la corrida → CompressorDesigner (PicoGK) vía Quasar-Bridge
        </span>
      </div>

      {genError ? (
        <div
          className="rounded-lg px-4 py-3"
          style={{
            background: "rgba(239,68,68,0.10)",
            border: "1px solid rgba(239,68,68,0.35)",
            color: "var(--error)",
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
          }}
        >
          {genError}
        </div>
      ) : null}

      {isGenerating ? (
        <div className="flex flex-col gap-3 py-2">
          <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "14px", color: "var(--electric)" }}>
            Generando geometría… ({elapsed} s)
          </span>
          <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: "var(--surface-3)" }}>
            <div className="h-full animate-pulse rounded-full" style={{ width: "40%", background: "var(--electric)" }} />
          </div>
        </div>
      ) : null}

      {invocation?.status === "error" ? (
        <div
          className="rounded-lg px-4 py-3"
          style={{
            background: "rgba(239,68,68,0.10)",
            border: "1px solid rgba(239,68,68,0.35)",
            color: "var(--error)",
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            lineHeight: 1.5,
          }}
        >
          La generación falló: {invocation.error?.code ?? "sin código"} —{" "}
          {invocation.error?.message ?? "sin detalle del backend"}. El fallo del generador
          suele ser determinista; revisa el candidato antes de reintentar.
        </div>
      ) : null}

      {invocation?.status === "ok" ? (
        // El visor manda: ocupa todo el ancho del panel y los artefactos van debajo.
        // A media columna la pieza se veía en miniatura y no se podía inspeccionar.
        <div className="flex flex-col gap-6">
          <div>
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
          </div>

          <div className="flex flex-col gap-2">
            <span style={labelStyle}>Artefactos</span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {stlArtifacts.map((a) => (
              <div
                key={a.path}
                className="flex items-center justify-between gap-3 rounded-lg px-3 py-2"
                style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
              >
                <div className="flex flex-col gap-0.5 overflow-hidden">
                  <span
                    style={{
                      fontFamily: "var(--quasar-font-mono)",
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
                    style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-dim)" }}
                  >
                    {a.sha256.slice(0, 12)} · {(a.size_bytes / (1024 * 1024)).toFixed(1)} MB
                  </span>
                </div>
                <ArtifactLink runId={runId} relPath={a.path} label="Descargar" />
              </div>
              ))}
            </div>
            {invocation.duration_s != null ? (
              <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-dim)" }}>
                generado en {Math.round(invocation.duration_s)} s · voxel {invocation.voxel_mm} mm
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default PhyccView;
