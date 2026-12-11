"use client";

// CadFromRunSection (09-12, 09-UI-SPEC §S3; D-154/D-155/D-157a/D-102/D-107, CAD-11/12/21) —
// card «CAD paramétrico» del detalle de una corrida, hermana de `GeometrySection` (misma
// anatomía y tipografía del 05-UI-SPEC: 20/16/14/12). Tres pasos siempre visibles:
//   1. candidato — recomendado o el seleccionado en la tabla (`pf-NNN`, id estable del frente).
//   2. generador — publicado, con badge `compatible` / `faltan {n}` por opción.
//   3. bindings — `BindingsTable` precargada por nombre y unidad, resuelta en vivo por el backend.
// CTA único electric `Generar CAD` (2ª capa: deshabilitado sin veredicto / sin CadQuery / con
// bindings sin origen; el gate DURO es el 409 del backend, que se refleja íntegro y sin reintento,
// D-103). Coste confirmado en la variante CAD de `GenerateGeometryDialog`. La invocación LIGADA vive en
// `provenance/<run>/geometry/<invocation_id>/`: se sondea con `getGeometryStatus` y los
// artefactos se sirven por `geometryArtifactUrl` (guard T-05-02). Tras generar: `FidelityBadge`
// heredado (--warning siempre), `en el bundle`, artefactos con sha256, visor, fidelidad con
// bindings aplicados, contrato de salida y coste. Sin CadQuery la card sigue viva: select y
// bindings funcionan, el CTA lo dice en su `title`, causa y remedio son LITERALES del backend.
//
// Todo texto del backend es texto React escapado (T-09-12). Cero copy inline: traductor único
// `t` bajo `cad.*`, pasado a los subcomponentes (D-162). Cero hex hardcodeados (RQ-G-5). Un solo CTA electric en la card.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Cuboid, File } from "lucide-react";
import type { GeometryBackend, GeometryInvocation } from "@/lib/geometry";
import {
  artifactFilename,
  geometryArtifactUrl,
  getGeometryStatus,
  listGeometryBackends,
  listGeometryInvocations,
  retentionReasonText,
} from "@/lib/geometry";
import type {
  CadBinding,
  CadBindingResolution,
  CadBindingSuggestionResponse,
  CadCandidatesResponse,
  CadGeneratorSummary,
} from "@/lib/cadGenerators";
import {
  cadGeneratorRef,
  generateCadFromRun,
  getCadCandidates,
  listCadGenerators,
  resolveCadBindings,
  suggestCadBindings,
} from "@/lib/cadGenerators";
import type { ValidationError } from "@/lib/designers";
import { openCadHome, openInCad } from "@/stores/cadNavigation";
import { Badge, Notice } from "@/components/phy/ui";
import { CadDownloadButton, useCadBlobUrl } from "@/components/cad/CadArtifactDownload";
import { useT, type Translate } from "@/lib/i18n";
import { BindingsTable } from "./BindingsTable";
import { FidelityBadge } from "./FidelityBadge";
import { FidelityPanel } from "./FidelityPanel";
import { GenerateGeometryDialog } from "./GenerateGeometryDialog";
import { GeometryCostBreakdown } from "./GeometryCostBreakdown";
import { OutputContractPanel } from "./OutputContractPanel";

// Visor STL client-only con import dinámico ssr:false (Pitfall 5) — declarado en client component.
const StlViewer = dynamic(() => import("./StlViewer"), { ssr: false });

interface CadFromRunSectionProps {
  runId: string;
  /** 2ª capa (D-98): el candidato recomendado tiene verificación aprobada. El gate duro es server-side. */
  hasApprovedVerdict: boolean;
  /** Índice seleccionado en `CandidateTable`/`ParetoPanel` (sincronizado). */
  selectedIndex: number | null;
  /** Índice del candidato recomendado en el frente (null si `no_se`). */
  recommendedIndex: number | null;
}

const POLL_INTERVAL_MS = 2000;
const RESOLVE_DEBOUNCE_MS = 400;
const CADQUERY = "cadquery";
const REQUIRED_OUTPUTS = ["step", "stl"];
// Único acento de la card (09-UI-SPEC §Color): CTA + borde de lo seleccionado.
const ELECTRIC = "var(--electric)";

const TITLE: React.CSSProperties = {
  fontFamily: "var(--quasar-font-display)",
  fontSize: "20px",
  fontWeight: 600,
  color: "var(--ink-primary)",
};

const HEADING: React.CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "16px",
  fontWeight: 600,
  color: "var(--ink-primary)",
};

const BODY: React.CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "14px",
  color: "var(--ink-muted)",
  lineHeight: 1.5,
};

const LABEL: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  textTransform: "uppercase",
  letterSpacing: "0.15em",
  color: "var(--ink-dim)",
};

const MONO: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  color: "var(--ink-primary)",
};

const GHOST_BUTTON: React.CSSProperties = {
  background: "transparent",
  color: "var(--ink-primary)",
  border: "1px solid var(--surface-3)",
};

/** `pf-NNN`: id estable de un punto del frente (09-09, `candidate_id_for_index`). */
function candidateIdForIndex(index: number): string {
  return `pf-${String(index).padStart(3, "0")}`;
}

/** Nombre del backend de una invocación (objeto en completadas, string mientras corre). */
function invocationBackendName(inv: GeometryInvocation): string | null {
  if (!inv.backend) return null;
  return typeof inv.backend === "string" ? inv.backend : inv.backend.name;
}

/** Invocación CAD ligada: backend cadquery o bloque `cad` presente (09-09). */
function isCadInvocation(inv: GeometryInvocation): boolean {
  return invocationBackendName(inv) === CADQUERY || inv.cad != null;
}

function findStlArtifact(inv: GeometryInvocation) {
  const arts = inv.artifacts ?? [];
  return (
    arts.find((a) => (a.path ?? "").toLowerCase().endsWith(".stl")) ??
    arts.find((a) => (a.kind ?? "").toLowerCase().includes("stl")) ??
    null
  );
}

function artifactKind(path: string, kind: string | null): string {
  if (kind) return kind.toLowerCase();
  const ext = path.split(".").pop() ?? "";
  return ext.toLowerCase();
}

function fmtDate(iso: string | undefined | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

/** Índice de un 422 `bindings[i].expr` → parámetro de esa fila. */
function exprErrorsByParam(errors: ValidationError[], bindings: CadBinding[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of errors) {
    const m = /^bindings\[(\d+)\]/.exec(e.campo ?? "");
    if (!m) continue;
    const param = bindings[Number(m[1])]?.param;
    if (param) out[param] = e.mensaje;
  }
  return out;
}

export function CadFromRunSection({
  runId,
  hasApprovedVerdict,
  selectedIndex,
  recommendedIndex,
}: CadFromRunSectionProps) {
  const t = useT();

  // ── Carga inicial: backends, candidatos, generadores, invocaciones CAD previas ──
  const [backends, setBackends] = useState<GeometryBackend[] | null>(null);
  const [candidates, setCandidates] = useState<CadCandidatesResponse | null | undefined>(undefined);
  const [generators, setGenerators] = useState<CadGeneratorSummary[] | null>(null);
  const [invocations, setInvocations] = useState<GeometryInvocation[]>([]);
  const [activeInvocation, setActiveInvocation] = useState<GeometryInvocation | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [bs, cs, gs, invs] = await Promise.all([
        listGeometryBackends(),
        getCadCandidates(runId),
        listCadGenerators(),
        listGeometryInvocations(runId),
      ]);
      if (cancelled) return;
      setBackends(bs);
      setCandidates(cs);
      setGenerators(gs);
      const cadInvs = invs.filter(isCadInvocation);
      setInvocations(cadInvs);
      setActiveInvocation(cadInvs.length > 0 ? cadInvs[cadInvs.length - 1] : null);
    })();
    return () => {
      cancelled = true;
    };
  }, [runId]);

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

  // ── Paso 1 · candidato (recomendado | seleccionado en la tabla) ──
  const hasRecommended = candidates?.recommended != null;
  const [choice, setChoice] = useState<"recommended" | "selected" | null>(null);
  const effectiveChoice: "recommended" | "selected" | null =
    choice ?? (hasRecommended ? "recommended" : selectedIndex != null ? "selected" : null);
  const candidateId: string | null =
    effectiveChoice === "recommended"
      ? "recommended"
      : effectiveChoice === "selected" && selectedIndex != null
        ? candidateIdForIndex(selectedIndex)
        : null;
  const candidateLabel =
    effectiveChoice === "recommended"
      ? recommendedIndex != null
        ? `#${recommendedIndex}`
        : "recommended"
      : selectedIndex != null
        ? `#${selectedIndex}`
        : "—";

  // ── Paso 2 · generador: una sugerencia por generador para el candidato (badges) ──
  const [suggestionCache, setSuggestionCache] = useState<{
    candidateId: string;
    byRef: Record<string, CadBindingSuggestionResponse | null>;
  } | null>(null);
  const suggestionsByRef = useMemo(
    () => (suggestionCache?.candidateId === candidateId ? suggestionCache.byRef : {}),
    [suggestionCache, candidateId],
  );
  const generatorsLoaded = generators !== null;
  const generatorRefs = useMemo(() => (generators ?? []).map(cadGeneratorRef), [generators]);

  useEffect(() => {
    if (!candidateId || generatorRefs.length === 0) return;
    let cancelled = false;
    (async () => {
      const entries = await Promise.all(
        generatorRefs.map(async (ref) => {
          const out = await suggestCadBindings(runId, { generator_ref: ref, candidate_id: candidateId });
          return [ref, "ok" in out ? out.value : null] as const;
        }),
      );
      if (cancelled) return;
      setSuggestionCache({ candidateId, byRef: Object.fromEntries(entries) });
    })();
    return () => {
      cancelled = true;
    };
  }, [runId, candidateId, generatorRefs]);

  const suggestionsReady = candidateId != null && suggestionCache?.candidateId === candidateId;

  const compatibility = useMemo(() => {
    const out: Record<string, { compatible: boolean; missing: number }> = {};
    for (const ref of generatorRefs) {
      const s = suggestionsByRef[ref];
      out[ref] = s
        ? { compatible: s.resolution.compatible, missing: s.resolution.unresolved.length }
        : { compatible: false, missing: 0 };
    }
    return out;
  }, [generatorRefs, suggestionsByRef]);

  // Compatibles primero (09-UI-SPEC §S3 paso 2), estable dentro de cada grupo.
  const orderedRefs = useMemo(() => {
    if (!suggestionsReady) return generatorRefs;
    return [...generatorRefs].sort(
      (a, b) => Number(compatibility[b]?.compatible ?? false) - Number(compatibility[a]?.compatible ?? false),
    );
  }, [generatorRefs, compatibility, suggestionsReady]);

  const [chosenRef, setChosenRef] = useState<string | null>(null);
  const generatorRef: string | null =
    chosenRef && generatorRefs.includes(chosenRef) ? chosenRef : (orderedRefs[0] ?? null);
  const anyCompatible = generatorRefs.some((ref) => compatibility[ref]?.compatible);

  const suggestion = generatorRef ? (suggestionsByRef[generatorRef] ?? null) : null;
  const params = useMemo(() => suggestion?.params ?? [], [suggestion]);
  const theta = suggestion?.theta ?? null;
  const thetaUnits = suggestion?.theta_units ?? {};
  const bindingKey = `${candidateId ?? ""}|${generatorRef ?? ""}`;

  // ── Paso 3 · bindings editables + resolución en vivo (debounce 400 ms) ──
  const [edited, setEdited] = useState<{ key: string; bindings: CadBinding[] } | null>(null);
  const [resolved, setResolved] = useState<{
    key: string;
    serial: number;
    resolution: CadBindingResolution | null;
    exprErrors: Record<string, string>;
  } | null>(null);
  const editSerial = useRef(0);

  const bindings: CadBinding[] = useMemo(
    () => (edited?.key === bindingKey ? edited.bindings : (suggestion?.suggestion.bindings ?? [])),
    [edited, bindingKey, suggestion],
  );
  const resolution: CadBindingResolution | null =
    edited?.key === bindingKey && resolved?.key === bindingKey
      ? resolved.resolution
      : edited?.key === bindingKey
        ? null
        : (suggestion?.resolution ?? null);
  const exprErrors = resolved?.key === bindingKey ? resolved.exprErrors : {};
  const suggestedFlags = suggestion?.suggestion.suggested ?? {};

  const handleBindingsChange = useCallback(
    (next: CadBinding[]) => {
      editSerial.current += 1;
      setEdited({ key: bindingKey, bindings: next });
    },
    [bindingKey],
  );

  useEffect(() => {
    if (!edited || edited.key !== bindingKey || !candidateId || !generatorRef) return;
    const serial = editSerial.current;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const out = await resolveCadBindings(runId, {
        generator_ref: generatorRef,
        candidate_id: candidateId,
        bindings: edited.bindings,
      });
      if (cancelled || serial !== editSerial.current) return;
      if ("ok" in out) {
        setResolved({ key: bindingKey, serial, resolution: out.value, exprErrors: {} });
      } else if ("errors" in out) {
        setResolved({
          key: bindingKey,
          serial,
          resolution: null,
          exprErrors: exprErrorsByParam(out.errors, edited.bindings),
        });
      }
    }, RESOLVE_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [edited, bindingKey, candidateId, generatorRef, runId]);

  const unresolvedCount = useMemo(() => {
    const required = new Set(params.filter((p) => p.requerido !== false).map((p) => p.nombre));
    if (resolution) return resolution.unresolved.filter((u) => required.has(u.param)).length;
    const bound = new Set(bindings.map((b) => b.param));
    return [...required].filter((name) => !bound.has(name)).length;
  }, [params, resolution, bindings]);
  const hasExprErrors = Object.keys(exprErrors).length > 0;

  // ── Generación: diálogo de coste, POST cad, polling ──
  const [dialogOpen, setDialogOpen] = useState(false);
  const [gateErrors, setGateErrors] = useState<ValidationError[] | null>(null);
  const [unavailable, setUnavailable] = useState<{ reason: string; remedy: string | null } | null>(null);
  const [launchErrors, setLaunchErrors] = useState<string[] | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const elapsedTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const status = activeInvocation?.status ?? null;
  const isGenerating = status === "running";

  useEffect(() => {
    if (isGenerating) {
      if (elapsedTimer.current == null) {
        elapsedTimer.current = setInterval(() => setElapsed((e) => e + 1), 1000);
      }
    } else if (elapsedTimer.current != null) {
      clearInterval(elapsedTimer.current);
      elapsedTimer.current = null;
    }
    return () => {
      if (elapsedTimer.current != null) {
        clearInterval(elapsedTimer.current);
        elapsedTimer.current = null;
      }
    };
  }, [isGenerating]);

  useEffect(() => {
    if (!activeInvocation || activeInvocation.status !== "running") return;
    const invId = activeInvocation.invocation_id;
    let cancelled = false;
    const poll = setInterval(async () => {
      const snap = await getGeometryStatus(runId, invId);
      if (cancelled || !snap) return;
      if (snap.status !== "running") {
        setActiveInvocation(snap);
        setInvocations((prev) => prev.map((i) => (i.invocation_id === invId ? snap : i)));
      }
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, [activeInvocation, runId]);

  const generatorSummary = useMemo(
    () => (generators ?? []).find((g) => cadGeneratorRef(g) === generatorRef) ?? null,
    [generators, generatorRef],
  );
  // STEP y STL siempre (D-160); los opcionales sólo si el generador los declara Y el backend
  // los sondeó en esta máquina (si no, el backend responde 422 formato_no_declarado).
  const outputs = useMemo(() => {
    const declared = new Set(cadBackend?.capabilities ?? []);
    const extra = (generatorSummary?.outputs ?? []).filter(
      (o) => !REQUIRED_OUTPUTS.includes(o) && declared.has(o),
    );
    return [...REQUIRED_OUTPUTS, ...extra];
  }, [cadBackend, generatorSummary]);

  const isFirstUseOfBackend = useMemo(
    () => !invocations.some((inv) => invocationBackendName(inv) === CADQUERY),
    [invocations],
  );

  const handleConfirm = async (toleranceMm: number) => {
      if (!generatorRef || !candidateId) return;
      setDialogOpen(false);
      setGateErrors(null);
      setUnavailable(null);
      setLaunchErrors(null);
      setElapsed(0);
      const outcome = await generateCadFromRun(runId, {
        generator_ref: generatorRef,
        candidate_id: candidateId,
        bindings,
        outputs,
        tolerance_mm: toleranceMm,
      });
      if ("ok" in outcome) {
        const running: GeometryInvocation = {
          invocation_id: outcome.invocation_id,
          status: "running",
          backend: CADQUERY,
          voxel_mm: 0,
          cad: { generator_ref: generatorRef, candidate_id: outcome.candidate_id },
        };
        setActiveInvocation(running);
        setInvocations((prev) => [...prev, running]);
      } else if ("gateErrors" in outcome) {
        // Gate D-98 server-side (409): íntegro, sin reformular, sin reintento (D-103).
        setGateErrors(outcome.gateErrors);
      } else if ("unavailable" in outcome) {
        setUnavailable(outcome.unavailable);
      } else if ("errors" in outcome) {
        setLaunchErrors(outcome.errors.map((e) => `${e.campo} · ${e.regla}: ${e.mensaje}`));
      } else {
        setLaunchErrors([outcome.error]);
      }
  };

  // ── CTA (un solo electric en la card) ──
  const ctaLabel = isGenerating
    ? t("cad.fromRun.ctaGenerating")
    : unresolvedCount > 0
      ? t("cad.fromRun.ctaComplete", { n: unresolvedCount })
      : !hasApprovedVerdict
        ? t("cad.fromRun.ctaNeedsVerdict")
        : t("cad.fromRun.cta");
  const ctaDisabled =
    isGenerating ||
    !backendAvailable ||
    !hasApprovedVerdict ||
    !generatorRef ||
    !candidateId ||
    unresolvedCount > 0 ||
    hasExprErrors ||
    resolution == null;
  const ctaTitle = !backendLoaded
    ? undefined
    : !backendAvailable
      ? t("cad.degraded.disabledTitle", { reason: unavailableReason })
      : !hasApprovedVerdict
        ? t("cad.fromRun.gateTitle")
        : undefined;

  const runIdShort = runId.slice(0, 12);
  const cadVersion = cadBackend?.cadquery_version ?? null;

  return (
    <div
      className="flex flex-col gap-6 rounded-lg p-6"
      style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      {/* Cabecera: Display 20 + Candidato preliminar + bundle + (tras generar) fidelidad. */}
      <div className="flex items-center gap-3 flex-wrap">
        <h2 style={TITLE}>{t("cad.fromRun.title")}</h2>
        <Badge tone="warn">{t("cad.fromRun.preliminary")}</Badge>
        <Badge tone="dim">
          <span title={runId}>{t("cad.fromRun.bundle", { id: runIdShort })}</span>
        </Badge>
        {cadVersion ? <Badge tone="dim">{t("cad.backend.version", { version: cadVersion })}</Badge> : null}
      </div>

      {/* T · degradación explícita: causa + remedio LITERALES del backend (D-100/CAD-21). */}
      {backendLoaded && !backendAvailable ? (
        <DegradedNotice t={t} reason={unavailableReason} remedy={cadBackend?.remedy ?? null} />
      ) : null}

      {/* Historial de invocaciones CAD previas (chips). */}
      {invocations.length > 1 ? (
        <div className="flex flex-col gap-2">
          <span style={LABEL}>{t("cad.fromRun.history")}</span>
          <div className="flex flex-wrap gap-2">
            {invocations.map((inv) => {
              const active = inv.invocation_id === activeInvocation?.invocation_id;
              return (
                <button
                  key={inv.invocation_id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setActiveInvocation(inv)}
                  className="rounded-full px-3 py-1 transition-colors"
                  style={{
                    ...MONO,
                    background: active ? "rgba(58,160,255,0.08)" : "var(--surface-2)",
                    border: `1px solid ${active ? ELECTRIC : "rgba(255,255,255,0.10)"}`,
                  }}
                >
                  {inv.cad?.generator_ref ?? CADQUERY} · {fmtDate(inv.completed_at ?? inv.started_at)} ·{" "}
                  {inv.status}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Paso 1 · candidato. */}
      <div className="flex flex-col gap-2">
        <span style={LABEL}>{t("cad.fromRun.candidate")}</span>
        {candidates === undefined ? (
          <span style={BODY}>{t("cad.fromRun.loading")}</span>
        ) : candidates === null ? (
          <span style={BODY}>{t("cad.fromRun.noCandidates")}</span>
        ) : (
          <div className="flex items-center gap-2 flex-wrap">
            <ChoiceChip
              active={effectiveChoice === "recommended"}
              disabled={!hasRecommended}
              onClick={() => setChoice("recommended")}
            >
              {t("cad.fromRun.recommended", { i: recommendedIndex ?? "—" })}
            </ChoiceChip>
            <ChoiceChip
              active={effectiveChoice === "selected"}
              disabled={selectedIndex == null}
              onClick={() => setChoice("selected")}
            >
              {t("cad.fromRun.selectedInTable", { j: selectedIndex ?? "—" })}
            </ChoiceChip>
            {candidateId ? <span style={{ ...MONO, color: "var(--ink-dim)" }}>{candidateId}</span> : null}
            {hasApprovedVerdict ? (
              <Badge tone="ok">{t("cad.fromRun.verdictApproved")}</Badge>
            ) : (
              <Badge tone="warn">{t("cad.fromRun.noVerdict")}</Badge>
            )}
          </div>
        )}
      </div>

      {/* Paso 2 · generador. */}
      <div className="flex flex-col gap-2">
        <span style={LABEL}>{t("cad.fromRun.generator")}</span>
        {!generatorsLoaded ? (
          <span style={BODY}>{t("cad.fromRun.loading")}</span>
        ) : generatorRefs.length === 0 ? (
          <div className="flex flex-col items-start gap-3">
            <span style={BODY}>{t("cad.fromRun.noPublished")}</span>
            <button
              type="button"
              onClick={() => openCadHome()}
              className="rounded-lg px-4 py-2 text-[13px] font-medium transition-colors"
              style={GHOST_BUTTON}
            >
              {t("cad.fromRun.openCad")}
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3 flex-wrap">
              <select
                aria-label={t("cad.fromRun.generator")}
                value={generatorRef ?? ""}
                onChange={(e) => setChosenRef(e.target.value)}
                className="rounded-lg px-3 py-2 outline-none"
                style={{
                  ...MONO,
                  fontSize: "13px",
                  background: "var(--surface-0)",
                  border: `1px solid ${generatorRef ? ELECTRIC : "rgba(255,255,255,0.10)"}`,
                  minWidth: "240px",
                }}
              >
                {orderedRefs.map((ref) => {
                  const c = compatibility[ref];
                  const suffix = !suggestionsReady
                    ? ""
                    : c?.compatible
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
              {generatorRef && suggestionsReady ? (
                compatibility[generatorRef]?.compatible ? (
                  <Badge tone="ok">{t("cad.fromRun.compatible")}</Badge>
                ) : (
                  <Badge tone="warn">
                    {t("cad.fromRun.missing", { n: compatibility[generatorRef]?.missing ?? 0 })}
                  </Badge>
                )
              ) : null}
            </div>
            {suggestionsReady && !anyCompatible ? (
              <div className="flex flex-col gap-1">
                <h3 style={HEADING}>{t("cad.fromRun.noCompatibleHeading")}</h3>
                <p style={BODY}>{t("cad.fromRun.noCompatibleBody")}</p>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Paso 3 · bindings (tabla reusable, resuelta por el backend). */}
      {generatorRef && candidateId ? (
        <div className="flex flex-col gap-2">
          <span style={LABEL}>{t("cad.bindings.origin")}</span>
          {!suggestionsReady ? (
            <span style={BODY}>{t("cad.fromRun.loading")}</span>
          ) : (
            <BindingsTable
              params={params}
              theta={theta}
              thetaUnits={thetaUnits}
              bindings={bindings}
              onChange={handleBindingsChange}
              resolution={resolution}
              exprErrors={exprErrors}
              suggested={suggestedFlags}
              disabled={isGenerating}
            />
          )}
        </div>
      ) : null}

      {/* Gate 409 íntegro (D-155/D-103), 503 con remedio, 422 y fallos de lanzamiento. */}
      {gateErrors ? (
        <Notice tone="err">
          {gateErrors.map((e, i) => (
            <div key={`${e.campo}-${i}`}>
              {e.campo} · {e.regla}: {e.mensaje}
            </div>
          ))}
          <div style={{ marginTop: "8px" }}>{t("cad.fromRun.gateBody")}</div>
        </Notice>
      ) : null}
      {unavailable ? <DegradedNotice t={t} reason={unavailable.reason} remedy={unavailable.remedy} /> : null}
      {launchErrors ? (
        <Notice tone="err">
          {launchErrors.map((m, i) => (
            <div key={i}>{m}</div>
          ))}
        </Notice>
      ) : null}

      {/* CTA único electric de la card. */}
      <div className="flex items-center gap-3 flex-wrap">
        <button
          type="button"
          onClick={() => setDialogOpen(true)}
          disabled={ctaDisabled}
          title={ctaTitle}
          className="rounded-lg px-4 py-2 text-[13px] font-medium transition-colors"
          style={{
            background: ctaDisabled ? "var(--ink-dim)" : ELECTRIC,
            color: "var(--surface-0)",
            border: `1px solid ${ctaDisabled ? "var(--ink-dim)" : ELECTRIC}`,
            cursor: ctaDisabled ? "not-allowed" : "pointer",
          }}
        >
          {ctaLabel}
        </button>
      </div>

      {/* Cuerpo por estado de la invocación activa. */}
      {isGenerating ? (
        <GeneratingState elapsed={elapsed} label={t("cad.fromRun.generating", { t: elapsed })} />
      ) : activeInvocation && (status === "ok" || status === "retained") ? (
        <GeneratedState
          t={t}
          runId={runId}
          invocation={activeInvocation}
          cadVersion={cadVersion}
          fallbackCandidateId={candidateId}
          candidateIndex={
            activeInvocation.cad?.candidate_id === "recommended"
              ? recommendedIndex
              : selectedIndex
          }
        />
      ) : activeInvocation && status === "error" ? (
        <Notice tone="err">
          {t("cad.fromRun.failed", {
            code: activeInvocation.error?.code ?? "—",
            message: activeInvocation.error?.message ?? "—",
          })}
        </Notice>
      ) : null}

      {/* Diálogo de confirmación HITL de clase costosa, variante CAD. */}
      <GenerateGeometryDialog
        open={dialogOpen}
        runId={runId}
        backend={cadBackend}
        isFirstUse={isFirstUseOfBackend}
        kind="cad"
        cadContext={{
          generatorRef: generatorRef ?? "",
          outputs,
          candidateLabel,
          runIdShort,
        }}
        onConfirm={handleConfirm}
        onCancel={() => setDialogOpen(false)}
      />
    </div>
  );
}

// ── Subcomponentes ───────────────────────────────────────────────────────────

function ChoiceChip({
  active,
  disabled,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className="rounded-full px-3 py-1 transition-colors"
      style={{
        ...MONO,
        color: disabled ? "var(--ink-dim)" : "var(--ink-primary)",
        background: active ? "rgba(58,160,255,0.08)" : "var(--surface-2)",
        border: `1px solid ${active ? ELECTRIC : "rgba(255,255,255,0.10)"}`,
        cursor: disabled ? "not-allowed" : "pointer",
      }}
    >
      {children}
    </button>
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
          <span style={{ ...LABEL, color: "var(--error)" }}>{t("cad.degraded.remedyLead")}</span>
          <code
            style={{
              ...MONO,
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

function GeneratingState({ elapsed, label }: { elapsed: number; label: string }) {
  return (
    <div className="flex flex-col gap-3 py-4" aria-live="polite" data-elapsed={elapsed}>
      <span style={{ ...MONO, fontSize: "14px", color: ELECTRIC }}>{label}</span>
      <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: "var(--surface-3)" }}>
        <div className="h-full animate-pulse rounded-full" style={{ width: "40%", background: ELECTRIC }} />
      </div>
    </div>
  );
}

function GeneratedState({
  t,
  runId,
  invocation,
  cadVersion,
  fallbackCandidateId,
  candidateIndex,
}: {
  t: Translate;
  runId: string;
  invocation: GeometryInvocation;
  cadVersion: string | null;
  fallbackCandidateId: string | null;
  candidateIndex: number | null;
}) {
  const stl = findStlArtifact(invocation);
  const stlFilename = stl ? artifactFilename(stl.path) : undefined;
  const stlUrl = stl ? geometryArtifactUrl(runId, invocation.invocation_id, artifactFilename(stl.path)) : null;
  // Hotfix 09: el endpoint exige Bearer — `StlViewer` (Fase 5, intacto) recibe una `blob:` URL.
  const stlBlob = useCadBlobUrl(stlUrl);
  const artifacts = invocation.artifacts ?? [];
  const isRetained = invocation.status === "retained";
  const fidelity = invocation.fidelity ?? null;
  const tolerances = (fidelity?.process_tolerances ?? {}) as Record<string, unknown>;
  const tessellationMm =
    typeof tolerances.tessellation_mm === "number" ? (tolerances.tessellation_mm as number) : undefined;
  const bindingsApplied = invocation.cad?.bindings_applied ?? null;
  const present = new Set(artifacts.map((a) => artifactKind(a.path, a.kind)));
  // Prometido y no entregado (D-103): STEP/STL siempre; lo que el backend declare degradado/retenido.
  const missing = REQUIRED_OUTPUTS.filter((o) => !present.has(o) && !present.has(o === "step" ? "stp" : o));
  const retainedList = [...missing, ...(invocation.degraded ?? [])];

  const paramsRespected = fidelity?.params_respected ?? {};
  const numericParams: Record<string, number> = {};
  for (const [k, v] of Object.entries(paramsRespected)) {
    if (typeof v === "number") numericParams[k] = v;
  }

  const handleOpenInCad = () => {
    openInCad({
      kind: "from_run",
      runId,
      candidateId: invocation.cad?.candidate_id ?? fallbackCandidateId ?? "recommended",
      generatorRef: invocation.cad?.generator_ref ?? undefined,
      params: numericParams,
      bindings: bindingsApplied ?? undefined,
    });
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Fila de badges: fidelidad heredada (--warning) + en el bundle + invocación. */}
      <div className="flex items-center gap-3 flex-wrap">
        <FidelityBadge voxelMm={0} tessellationMm={tessellationMm} dfmCount={fidelity?.dfm_applied?.length} />
        <Badge tone="ok">{t("cad.fromRun.inBundle")}</Badge>
        <Badge tone="dim">
          <span title={invocation.invocation_id}>
            {t("cad.fromRun.invocation", { id: invocation.invocation_id.slice(0, 8) })}
          </span>
        </Badge>
        {invocation.cad?.generator_ref ? <Badge tone="dim">{invocation.cad.generator_ref}</Badge> : null}
        {cadVersion ? <Badge tone="dim">{t("cad.backend.version", { version: cadVersion })}</Badge> : null}
      </div>

      {isRetained ? (
        <Notice tone="err">
          {t("cad.fromRun.retainedBody", {
            list: retainedList.length > 0 ? retainedList.join(", ") : (retentionReasonText(invocation.reason) ?? "—"),
          })}
        </Notice>
      ) : null}

      {/* Lista de artefactos (fila 12px): icono por kind · nombre mono 13 · sha256[:12] · Descargar. */}
      <div className="flex flex-col gap-2">
        <span style={LABEL}>{t("cad.fromRun.artifacts")}</span>
        {artifacts.length === 0 && retainedList.length === 0 ? (
          <span style={BODY}>{t("cad.fromRun.artifactsEmpty")}</span>
        ) : null}
        {artifacts.map((a) => {
          const fname = artifactFilename(a.path);
          const href = geometryArtifactUrl(runId, invocation.invocation_id, fname);
          const kind = artifactKind(a.path, a.kind);
          const Icon = kind === "stl" || kind === "step" || kind === "stp" ? Cuboid : File;
          return (
            <div
              key={a.path}
              className="flex items-center justify-between gap-3 rounded-lg"
              style={{
                padding: "12px",
                background: "var(--surface-2)",
                border: "1px solid rgba(255,255,255,0.06)",
              }}
            >
              <div className="flex items-center gap-3 overflow-hidden">
                <Icon size={16} style={{ color: "var(--ink-muted)", flexShrink: 0 }} aria-hidden />
                <div className="flex flex-col gap-0.5 overflow-hidden">
                  <span
                    style={{
                      ...MONO,
                      fontSize: "13px",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {fname}
                  </span>
                  <span style={{ ...MONO, color: "var(--ink-dim)" }}>
                    {kind}
                    {a.sha256 ? (
                      <>
                        {" · "}
                        <span title={a.sha256}>{a.sha256.slice(0, 12)}</span>
                      </>
                    ) : null}
                  </span>
                </div>
              </div>
              {isRetained ? null : (
                <CadDownloadButton
                  url={href}
                  filename={fname}
                  className="shrink-0 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors"
                  style={GHOST_BUTTON}
                >
                  {t("cad.common.download")}
                </CadDownloadButton>
              )}
            </div>
          );
        })}
        {retainedList.map((o) => (
          <div
            key={`retained-${o}`}
            className="flex items-center justify-between gap-3 rounded-lg"
            style={{
              padding: "12px",
              background: "rgba(239,68,68,0.10)",
              border: "1px solid rgba(239,68,68,0.35)",
            }}
          >
            <span style={{ ...MONO, fontSize: "13px", color: "var(--error)" }}>{o}</span>
            <span style={{ ...MONO, color: "var(--error)" }}>{t("cad.fromRun.retained")}</span>
          </div>
        ))}
      </div>

      {/* Visor STL a ancho completo. */}
      {stlUrl && stlBlob.blobUrl ? (
        <StlViewer url={stlBlob.blobUrl} filename={stlFilename} height="min(70vh, 720px)" />
      ) : stlUrl && stlBlob.failed ? (
        <Notice tone="err">{t("cad.viewer.loadError")}</Notice>
      ) : stlUrl ? (
        <div
          className="flex items-center justify-center rounded-lg px-6 text-center"
          aria-busy="true"
          style={{
            minHeight: "240px",
            background: "var(--surface-0)",
            border: "1px solid rgba(255,255,255,0.06)",
            ...BODY,
          }}
        >
          {t("cad.viewer.loading")}
        </div>
      ) : (
        <div
          className="flex items-center justify-center rounded-lg px-6 text-center"
          style={{
            minHeight: "240px",
            background: "var(--surface-0)",
            border: "1px solid rgba(255,255,255,0.06)",
            ...BODY,
          }}
        >
          {t("cad.fromRun.noStl")}
        </div>
      )}

      <FidelityPanel fidelity={fidelity} bindingsApplied={bindingsApplied} />
      <OutputContractPanel invocation={invocation} />
      <GeometryCostBreakdown runId={runId} />

      {/* Abrir en CAD (ghost): borrador nuevo con estos parámetros, FUERA del bundle (D-157). */}
      <div className="flex flex-col items-start gap-2">
        <button
          type="button"
          onClick={handleOpenInCad}
          className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-[13px] font-medium transition-colors"
          style={GHOST_BUTTON}
        >
          <Cuboid size={14} aria-hidden />
          {t("cad.common.openInCad")}
        </button>
        <Notice tone="info">
          {t("cad.fromRun.openInCadNotice", {
            id: runId.slice(0, 12),
            i: candidateIndex ?? (invocation.cad?.candidate_id ?? "—"),
          })}
        </Notice>
      </div>
    </div>
  );
}
