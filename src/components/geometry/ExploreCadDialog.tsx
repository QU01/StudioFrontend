"use client";

// ExploreCadDialog (09-13, 09-UI-SPEC §S4; D-157b, H-5, CAD-13) — «Geometría exploratoria»
// de un nodo del árbol del optimizador. Se abre desde `OptimizerTree.onOpenInCad` con
// `(family, theta, index)` y encuadra HONESTAMENTE (RQ-G-3): `Notice warn` arriba, fila mono
// `nodo {node_id} · ronda {r} · {factible|infactible}`, select de generador con las mismas
// badges de compatibilidad que S3 (calculadas en cliente: requeridos sin coincidencia exacta
// de nombre en θ) y `BindingsTable` precargada con el θ del nodo.
//
// Dos acciones y NINGUNA electric (son exploratorias, no el entregable de la corrida):
//   · `Abrir en el editor` (ghost) ⇒ `openInCad({kind: "from_node", …})`: borrador etiquetado
//     `nodo {id} (exploratorio)` que crea `CadStudioView` (09-14). Funciona sin CadQuery.
//   · `Generar suelto` (secundario --surface-3) ⇒ coste confirmado (`GenerateGeometryDialog`
//     kind="cad") ⇒ `POST …/cad/explore` con `(generator_ref, family, index, bindings)`. El
//     cliente NUNCA envía θ: el servidor lo resuelve desde la traza persistida (T-09-11); el
//     `thetaByName` local sólo se muestra y sugiere. Sin CadQuery queda deshabilitado con `title`.
//
// `nodeId` se calcula igual que `campaign.explore_node_id` sólo para mostrarlo; el 202 trae el
// definitivo. Todo texto del backend (422/503) es texto React escapado (T-09-12). Traductor
// único `t` bajo `cad.*` (D-162). Cero hex (RQ-G-5). Tipografía del kit: 18/14/13/12/11.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Cuboid } from "lucide-react";
import type { GeometryBackend } from "@/lib/geometry";
import { listGeometryBackends } from "@/lib/geometry";
import type { CadBinding, CadGeneratorDetail, CadParamSpec } from "@/lib/cadGenerators";
import {
  cadGeneratorRef,
  exploreCad,
  getCadGenerator,
  listCadGenerators,
} from "@/lib/cadGenerators";
import { openInCad } from "@/stores/cadNavigation";
import { Badge, Notice, SectionTitle, labelStyle, monoStyle } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";
import { BindingsTable } from "./BindingsTable";
import { GenerateGeometryDialog } from "./GenerateGeometryDialog";

export interface ExploreCadDialogProps {
  open: boolean;
  runId: string;
  family: string;
  /** θ posicional del candidato (el servidor lo vuelve a resolver desde la traza). */
  theta: number[];
  /** Índice GLOBAL dentro de `trace.candidates`. */
  index: number;
  /** `trace.var_names[family]` — nombra θ por posición (H-5: longitudes verificadas). */
  varNames: string[];
  round: number | null;
  feasible: boolean | null;
  onClose: () => void;
  /** 202 aceptado: el panel exploratorio debe volver a listar/sondear. */
  onGenerated?: (nodeId: string) => void;
}

const CADQUERY = "cadquery";
const REQUIRED_OUTPUTS = ["step", "stl"];

const BODY: React.CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "14px",
  color: "var(--ink-muted)",
  lineHeight: 1.5,
};

const GHOST_BUTTON: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  background: "transparent",
  color: "var(--ink-primary)",
  border: "1px solid var(--surface-3)",
};

const SECONDARY_BUTTON: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  background: "var(--surface-3)",
  color: "var(--ink-primary)",
  border: "1px solid rgba(255,255,255,0.10)",
};

/** Espejo de `campaign.explore_node_id`: `<family saneada>-<index:04d>` (sólo para mostrar). */
export function exploreNodeId(family: string, index: number): string {
  const safe = family.replace(/[^A-Za-z0-9._-]/g, "_").replace(/\.\./g, "__");
  return `${safe}-${String(index).padStart(4, "0")}`;
}

/** Sugerencia en cliente: `param ← theta.{nombre}` por coincidencia EXACTA de nombre. */
function suggestBindings(params: CadParamSpec[], theta: Record<string, number>): CadBinding[] {
  return params
    .filter((p) => p.nombre in theta)
    .map((p) => ({ param: p.nombre, source: "theta" as const, theta_name: p.nombre, unit: null }));
}

function requiredMissing(params: CadParamSpec[], bindings: CadBinding[]): number {
  const bound = new Set(bindings.map((b) => b.param));
  return params.filter((p) => p.requerido !== false && !bound.has(p.nombre)).length;
}

export function ExploreCadDialog({
  open,
  runId,
  family,
  theta,
  index,
  varNames,
  round,
  feasible,
  onClose,
  onGenerated,
}: ExploreCadDialogProps) {
  const t = useT();
  const titleRef = useRef<HTMLDivElement | null>(null);

  const nodeId = useMemo(() => exploreNodeId(family, index), [family, index]);
  const lengthsMatch = theta.length === varNames.length && theta.length > 0;
  const thetaByName = useMemo(() => {
    const out: Record<string, number> = {};
    if (!lengthsMatch) return out;
    varNames.forEach((name, i) => {
      out[name] = theta[i];
    });
    return out;
  }, [lengthsMatch, varNames, theta]);

  // ── Carga al abrir: backends + registry + spec de cada generador (badges en cliente) ──
  const [backends, setBackends] = useState<GeometryBackend[] | null>(null);
  const [details, setDetails] = useState<Record<string, CadGeneratorDetail | null> | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      const [bs, gens] = await Promise.all([listGeometryBackends(), listCadGenerators()]);
      if (cancelled) return;
      setBackends(bs);
      const entries = await Promise.all(
        gens.map(async (g) => [cadGeneratorRef(g), await getCadGenerator(g.name, g.version)] as const),
      );
      if (cancelled) return;
      setDetails(Object.fromEntries(entries));
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  const cadBackend = useMemo(
    () => (backends ?? []).find((b) => b.name === CADQUERY) ?? null,
    [backends],
  );
  const backendLoaded = backends !== null;
  const backendAvailable = cadBackend != null && cadBackend.available !== false;
  const unavailableReason = !backendLoaded
    ? ""
    : cadBackend == null
      ? t("cad.backend.notRegistered")
      : (cadBackend.unavailable_reason ?? t("cad.backend.unavailable"));

  // ── Generador: compatibilidad en cliente (requeridos sin nombre exacto en θ) ──
  const generatorRefs = useMemo(() => Object.keys(details ?? {}), [details]);
  const compatibility = useMemo(() => {
    const out: Record<string, { compatible: boolean; missing: number }> = {};
    for (const ref of generatorRefs) {
      const params = details?.[ref]?.spec.params ?? [];
      const missing = params.filter((p) => p.requerido !== false && !(p.nombre in thetaByName)).length;
      out[ref] = { compatible: missing === 0, missing };
    }
    return out;
  }, [generatorRefs, details, thetaByName]);
  const orderedRefs = useMemo(
    () =>
      [...generatorRefs].sort(
        (a, b) => Number(compatibility[b]?.compatible ?? false) - Number(compatibility[a]?.compatible ?? false),
      ),
    [generatorRefs, compatibility],
  );
  const [chosenRef, setChosenRef] = useState<string | null>(null);
  const generatorRef: string | null =
    chosenRef && generatorRefs.includes(chosenRef) ? chosenRef : (orderedRefs[0] ?? null);
  const params = useMemo(
    () => (generatorRef ? (details?.[generatorRef]?.spec.params ?? []) : []),
    [details, generatorRef],
  );
  const declaredOutputs = useMemo(
    () => (generatorRef ? (details?.[generatorRef]?.spec.outputs ?? []) : []),
    [details, generatorRef],
  );

  // ── Bindings: sugeridos por nombre, editables por generador (clave derivada) ──
  const suggested = useMemo(() => suggestBindings(params, thetaByName), [params, thetaByName]);
  const suggestedFlags = useMemo(
    () => Object.fromEntries(suggested.map((b) => [b.param, true])),
    [suggested],
  );
  const [edited, setEdited] = useState<{ key: string; bindings: CadBinding[] } | null>(null);
  const bindings = edited?.key === generatorRef ? edited.bindings : suggested;
  const handleBindingsChange = useCallback(
    (next: CadBinding[]) => {
      if (generatorRef) setEdited({ key: generatorRef, bindings: next });
    },
    [generatorRef],
  );
  const unresolvedCount = requiredMissing(params, bindings);

  // STEP + STL siempre (D-160) + las declaradas por el generador que el worker sondeó.
  const outputs = useMemo(() => {
    const probed = new Set(cadBackend?.capabilities ?? []);
    const extra = declaredOutputs.filter((o) => !REQUIRED_OUTPUTS.includes(o) && probed.has(o));
    return [...REQUIRED_OUTPUTS, ...extra];
  }, [cadBackend, declaredOutputs]);

  // ── Acciones ──
  const [costOpen, setCostOpen] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [unavailable, setUnavailable] = useState<{ reason: string; remedy: string | null } | null>(null);
  const [launchErrors, setLaunchErrors] = useState<string[] | null>(null);

  const handleOpenInEditor = () => {
    openInCad({
      kind: "from_node",
      runId,
      family,
      index,
      nodeId,
      generatorRef: generatorRef ?? undefined,
      params: thetaByName,
    });
    onClose();
  };

  const handleConfirm = async (toleranceMm: number) => {
    if (!generatorRef) return;
    setCostOpen(false);
    setUnavailable(null);
    setLaunchErrors(null);
    setLaunching(true);
    // Sólo (family, index): el servidor resuelve θ desde la traza persistida (T-09-11).
    const outcome = await exploreCad(runId, {
      generator_ref: generatorRef,
      family,
      index,
      bindings,
      outputs,
      tolerance_mm: toleranceMm,
    });
    setLaunching(false);
    if ("ok" in outcome) {
      onGenerated?.(outcome.node_id);
      onClose();
    } else if ("unavailable" in outcome) {
      setUnavailable(outcome.unavailable);
    } else if ("errors" in outcome) {
      setLaunchErrors(outcome.errors.map((e) => `${e.campo} · ${e.regla}: ${e.mensaje}`));
    } else {
      setLaunchErrors([outcome.error]);
    }
  };

  // Esc cierra (salvo con el diálogo de coste encima, que cierra el suyo) y el foco inicial
  // va al TÍTULO, no a un botón: ninguna acción exploratoria se dispara por un Enter reflejo.
  useEffect(() => {
    if (!open) return;
    titleRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !costOpen) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, costOpen, onClose]);

  if (!open) return null;

  const feasibleLabel =
    feasible === null
      ? t("cad.explore.feasibleUnknown")
      : feasible
        ? t("cad.explore.feasible")
        : t("cad.explore.infeasible");
  const generateDisabled =
    !lengthsMatch || !backendAvailable || !generatorRef || unresolvedCount > 0 || launching;
  const generateTitle = !backendLoaded
    ? undefined
    : !backendAvailable
      ? t("cad.degraded.disabledTitle", { reason: unavailableReason })
      : unresolvedCount > 0
        ? t("cad.explore.completeBindings", { n: unresolvedCount })
        : undefined;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.55)" }}
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="explore-cad-title"
        className="flex w-full max-w-3xl flex-col gap-4 overflow-y-auto rounded-xl p-6"
        style={{
          maxHeight: "90vh",
          background: "var(--surface-2)",
          border: "1px dashed rgba(255,255,255,0.18)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera: Heading 18 (foco inicial) + cerrar ghost. */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div id="explore-cad-title" ref={titleRef} tabIndex={-1} style={{ outline: "none" }}>
            <SectionTitle>{t("cad.explore.title")}</SectionTitle>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3 py-1.5 transition-colors"
            style={{ ...GHOST_BUTTON, fontSize: "12px" }}
          >
            {t("cad.explore.close")}
          </button>
        </div>

        {/* Encuadre honesto ARRIBA (RQ-G-3). */}
        <Notice tone="warn">{t("cad.explore.notice")}</Notice>

        {/* Fila mono: nodo citable · ronda · factibilidad (ronda puede faltar en la traza). */}
        <div className="flex items-center gap-3 flex-wrap" style={{ ...monoStyle, fontSize: "13px" }}>
          <span>
            {t("cad.explore.row", {
              node: nodeId,
              round: round ?? "—",
              feasible: feasibleLabel,
            })}
          </span>
          <Badge tone={feasible ? "ok" : "dim"}>{feasibleLabel}</Badge>
          <Badge tone="dim">{family}</Badge>
        </div>

        {/* H-5: θ y var_names con longitudes distintas ⇒ sin acciones. */}
        {!lengthsMatch ? (
          <Notice tone="err">
            {t("cad.explore.thetaMismatch", { n: theta.length, m: varNames.length, family })}
          </Notice>
        ) : (
          <>
            {/* T · degradación: causa + remedio literales del backend; las acciones siguen. */}
            {backendLoaded && !backendAvailable ? (
              <DegradedNotice t={t} reason={unavailableReason} remedy={cadBackend?.remedy ?? null} />
            ) : null}

            {/* Generador: mismas badges que S3, calculadas en cliente. */}
            <div className="flex flex-col gap-2">
              <span style={labelStyle}>{t("cad.explore.generator")}</span>
              {details === null ? (
                <span style={BODY}>{t("cad.explore.loadingGenerators")}</span>
              ) : generatorRefs.length === 0 ? (
                <span style={BODY}>{t("cad.explore.noPublished")}</span>
              ) : (
                <div className="flex items-center gap-3 flex-wrap">
                  <select
                    aria-label={t("cad.explore.generator")}
                    value={generatorRef ?? ""}
                    onChange={(e) => setChosenRef(e.target.value)}
                    className="rounded-lg px-3 py-2 outline-none"
                    style={{
                      ...monoStyle,
                      color: "var(--ink-primary)",
                      background: "var(--surface-0)",
                      border: `1px solid ${generatorRef ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
                      minWidth: "240px",
                    }}
                  >
                    {orderedRefs.map((ref) => {
                      const c = compatibility[ref];
                      const suffix = c?.compatible
                        ? ` — ${t("cad.fromRun.compatible")}`
                        : ` — ${t("cad.fromRun.missing", { n: c?.missing ?? 0 })}`;
                      return (
                        <option key={ref} value={ref}>
                          {ref}
                          {suffix}
                        </option>
                      );
                    })}
                  </select>
                  {generatorRef ? (
                    compatibility[generatorRef]?.compatible ? (
                      <Badge tone="ok">{t("cad.fromRun.compatible")}</Badge>
                    ) : (
                      <Badge tone="warn">
                        {t("cad.fromRun.missing", { n: compatibility[generatorRef]?.missing ?? 0 })}
                      </Badge>
                    )
                  ) : null}
                </div>
              )}
            </div>

            {/* Bindings precargados con θ del nodo; `thetaUnits` vacío ⇒ el servidor reporta
                `unidad_asumida` si aplica. La resolución local es la de la tabla (sin backend). */}
            {generatorRef ? (
              <div className="flex flex-col gap-2">
                <span style={labelStyle}>{t("cad.bindings.origin")}</span>
                <BindingsTable
                  params={params}
                  theta={thetaByName}
                  thetaUnits={{}}
                  bindings={bindings}
                  onChange={handleBindingsChange}
                  resolution={null}
                  exprErrors={{}}
                  suggested={suggestedFlags}
                  disabled={launching}
                  compact
                />
              </div>
            ) : null}

            {unavailable ? <DegradedNotice t={t} reason={unavailable.reason} remedy={unavailable.remedy} /> : null}
            {launchErrors ? (
              <Notice tone="err">
                {launchErrors.map((m, i) => (
                  <div key={i}>{m}</div>
                ))}
              </Notice>
            ) : null}

            {/* Acciones: ghost + secundario. Ninguna electric (no es el entregable). */}
            <div className="flex items-center gap-3 flex-wrap">
              <button
                type="button"
                onClick={handleOpenInEditor}
                className="inline-flex items-center gap-2 rounded-lg px-4 py-2 transition-colors"
                style={GHOST_BUTTON}
              >
                <Cuboid size={14} aria-hidden />
                {t("cad.explore.openInEditor")}
              </button>
              <button
                type="button"
                onClick={() => setCostOpen(true)}
                disabled={generateDisabled}
                title={generateTitle}
                className="rounded-lg px-4 py-2 transition-colors"
                style={{
                  ...SECONDARY_BUTTON,
                  opacity: generateDisabled ? 0.55 : 1,
                  cursor: generateDisabled ? "not-allowed" : "pointer",
                }}
              >
                {launching ? t("cad.explore.generating") : t("cad.explore.generateLoose")}
              </button>
            </div>
          </>
        )}

        {/* Coste confirmado (clase costosa) — variante CAD con cuerpo exploratorio. */}
        <GenerateGeometryDialog
          open={costOpen}
          runId={runId}
          backend={cadBackend}
          isFirstUse={false}
          kind="cad"
          cadContext={{
            generatorRef: generatorRef ?? "",
            outputs,
            candidateLabel: nodeId,
            runIdShort: runId.slice(0, 12),
            exploratoryBody: t("cad.explore.costBody", { node: nodeId }),
          }}
          onConfirm={handleConfirm}
          onCancel={() => setCostOpen(false)}
        />
      </div>
    </div>
  );
}

function DegradedNotice({
  t,
  reason,
  remedy,
}: {
  t: Translate;
  reason: string;
  remedy: string | null;
}) {
  return (
    <Notice tone="err">
      <div style={{ fontWeight: 600 }}>{t("cad.degraded.heading")}</div>
      <div style={{ marginTop: "4px" }}>{t("cad.degraded.body", { reason })}</div>
      {remedy ? (
        <div className="flex flex-col gap-1" style={{ marginTop: "8px" }}>
          <span style={{ ...labelStyle, color: "var(--error)" }}>{t("cad.degraded.remedyLead")}</span>
          <code
            style={{
              ...monoStyle,
              fontSize: "12px",
              display: "block",
              padding: "8px 12px",
              background: "var(--surface-0)",
              border: "1px solid rgba(255,255,255,0.06)",
              borderRadius: "8px",
              whiteSpace: "pre-wrap",
              wordBreak: "break-all",
            }}
          >
            {remedy}
          </code>
        </div>
      ) : null}
    </Notice>
  );
}

export default ExploreCadDialog;
