"use client";

// WorkflowBuilder (F4 §4.3) — builder de 6 etapas de una Campaña de Diseño.
// Layout de 3 zonas: stepper lateral izquierdo (StageRail), panel central de
// etapa (~720px máx) y rail derecho persistente con el resumen vivo (modelo
// ancla, nº de fuentes, presupuesto, validaciones agregadas) y el ÚNICO botón
// primary eléctrico de la pantalla: "Publicar campaña" → tras publicar,
// "Lanzar". La validación client-side es un ESPEJO; la autoridad es el 422 de
// publishWorkflow (los errores del servidor pisan a los locales en el rail).

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Loader2, Rocket } from "lucide-react";
import { toast } from "sonner";
import {
  publishWorkflow,
  skeletonWorkflowSpec,
  type DesignWorkflowSpec,
} from "@/lib/designWorkflows";
import {
  getDomainModelVersion,
  listDomainModels,
  type DomainModelGroup,
  type DomainModelSpec,
} from "@/lib/domainModels";
import type { ValidationError } from "@/lib/designers";
import { useLocale, useT } from "@/lib/i18n";
import {
  CAMPAIGN_STAGE_TONES,
  budgetLabel,
  fidelityLabel,
  objectivesLabel,
  stageDigest,
  strategyLabel,
} from "../campaignDigest";
import { ValidationPanel } from "@/components/designers/ValidationPanel";
import { StageRail, type StageItem, type StageState } from "./StageRail";
import { Eyebrow, cardStyle, inputStyle, outlineButtonStyle } from "./bits/controls";
import { StageModelo } from "./stages/StageModelo";
import { StageDatos } from "./stages/StageDatos";
import { StageAprendizaje } from "./stages/StageAprendizaje";
import { StageMejora } from "./stages/StageMejora";
import { StageAceptacion } from "./stages/StageAceptacion";
import { StageParetoPresupuesto } from "./stages/StageParetoPresupuesto";

interface WorkflowBuilderProps {
  /** Base para editar/re-publicar una campaña existente. */
  initial?: { name: string; version: string; spec: DesignWorkflowSpec } | null;
  onPublished: (name: string, version: string) => void;
  onCancel: () => void;
  onNavigate?: (view: string) => void;
  /** Etapa controlada temporalmente por el tour guiado. */
  tourStage?: StageId;
}

export type StageId = "modelo" | "datos" | "aprendizaje" | "mejora" | "aceptacion" | "pareto";

const STAGE_ORDER: { id: StageId; labelKey: string }[] = [
  { id: "modelo", labelKey: "designWorkflows.builder.stages.modelo" },
  { id: "datos", labelKey: "designWorkflows.builder.stages.datos" },
  { id: "aprendizaje", labelKey: "designWorkflows.builder.stages.aprendizaje" },
  { id: "mejora", labelKey: "designWorkflows.builder.stages.mejora" },
  { id: "aceptacion", labelKey: "designWorkflows.builder.stages.aceptacion" },
  { id: "pareto", labelKey: "designWorkflows.builder.stages.pareto" },
];

/** Sugerencia de siguiente versión patch para el aviso de conflicto (409). */
function bumpPatch(version: string): string {
  const parts = version.split(".").map((n) => Number.parseInt(n, 10));
  if (parts.length === 3 && parts.every((n) => !Number.isNaN(n))) {
    return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
  }
  return version;
}

export function WorkflowBuilder({
  initial,
  onPublished,
  onCancel,
  onNavigate,
  tourStage,
}: WorkflowBuilderProps) {
  const t = useT();
  const { locale } = useLocale();
  const [name, setName] = useState(initial?.name ?? "");
  const [version, setVersion] = useState(initial?.version ?? "1.0.0");
  const [spec, setSpec] = useState<DesignWorkflowSpec>(
    () => initial?.spec ?? skeletonWorkflowSpec(),
  );
  const [activeStage, setActiveStage] = useState<StageId>("modelo");
  const displayedStage = tourStage ?? activeStage;

  // Al salir del tour conservamos la última etapa que el usuario estaba viendo.
  useEffect(() => {
    if (!tourStage) return;
    // Sincronización intencional con un controlador externo (el tour).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setActiveStage(tourStage);
  }, [tourStage]);

  // Registro de Modelos de Dominio + spec del modelo ancla.
  const [models, setModels] = useState<DomainModelGroup[]>([]);
  const [loadingModels, setLoadingModels] = useState(true);
  const [modelSpec, setModelSpec] = useState<DomainModelSpec | null>(null);
  const [loadingSpec, setLoadingSpec] = useState(false);

  // Publicación.
  const [publishing, setPublishing] = useState(false);
  const [serverErrors, setServerErrors] = useState<ValidationError[]>([]);
  const [conflict, setConflict] = useState("");
  const [published, setPublished] = useState<{ name: string; version: string } | null>(null);

  /** Todo edit del spec invalida la publicación previa y los errores del server. */
  const patchSpec = useCallback((patch: Partial<DesignWorkflowSpec>) => {
    setSpec((s) => ({ ...s, ...patch }));
    setPublished(null);
    setServerErrors([]);
    setConflict("");
  }, []);

  // Cargar el registro de Modelos de Dominio.
  useEffect(() => {
    let alive = true;
    (async () => {
      const list = await listDomainModels();
      if (!alive) return;
      setModels(list);
      setLoadingModels(false);
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Cargar el spec del modelo ancla y reconciliar el spec de la campaña con él
  // (objetivos/bounds/restricciones que ya no existen en el modelo se podan).
  const modelRef = spec.domain_model_ref;
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!modelRef) {
        setModelSpec(null);
        return;
      }
      const at = modelRef.lastIndexOf("@");
      const mName = at >= 0 ? modelRef.slice(0, at) : modelRef;
      const mVersion = at >= 0 ? modelRef.slice(at + 1) : "";
      if (!mName || !mVersion) {
        setModelSpec(null);
        return;
      }
      setLoadingSpec(true);
      const detail = await getDomainModelVersion(mName, mVersion);
      if (!alive) return;
      setLoadingSpec(false);
      if (!detail) {
        setModelSpec(null);
        return;
      }
      const dm = detail.spec;
      setModelSpec(dm);
      const qoiNames = new Set(dm.qois.map((q) => q.nombre));
      const thetaNames = new Set(dm.theta_vars.map((v) => v.nombre));
      const constraintNames = new Set(dm.constraints.map((c) => c.nombre));
      setSpec((prev) => {
        let objectives = prev.pareto.objectives.filter((o) => qoiNames.has(o.qoi));
        if (objectives.length === 0 && dm.qois.length > 0) {
          objectives = [{ qoi: dm.qois[0].nombre, direction: "min" }];
        }
        const nextBounds: Record<string, [number, number]> = {};
        for (const [k, v] of Object.entries(prev.bounds)) {
          if (thetaNames.has(k)) nextBounds[k] = v;
        }
        return {
          ...prev,
          pareto: {
            ...prev.pareto,
            objectives,
            constraints_enabled:
              prev.pareto.constraints_enabled == null
                ? null
                : prev.pareto.constraints_enabled.filter((n) => constraintNames.has(n)),
            extra_constraints: prev.pareto.extra_constraints.filter(
              (ec) => ec.qoi === "" || qoiNames.has(ec.qoi),
            ),
          },
          bounds: nextBounds,
        };
      });
    })();
    return () => {
      alive = false;
    };
  }, [modelRef]);

  // ── Validación client-side ESPEJO, agrupada por etapa ───────────────────────
  const stageErrors = useMemo<Record<StageId, ValidationError[]>>(() => {
    const errs: Record<StageId, ValidationError[]> = {
      modelo: [],
      datos: [],
      aprendizaje: [],
      mejora: [],
      aceptacion: [],
      pareto: [],
    };

    if (!spec.domain_model_ref) {
      errs.modelo.push({
        campo: "domain_model_ref",
        regla: "requerido",
        mensaje: t("designWorkflows.builder.validation.selectModel"),
      });
    } else if (!loadingSpec && !loadingModels && modelSpec == null) {
      errs.modelo.push({
        campo: "domain_model_ref",
        regla: "no_encontrado",
        mensaje: t("designWorkflows.builder.validation.modelNotFound", {
          ref: spec.domain_model_ref,
        }),
      });
    }

    spec.datos.fuentes.forEach((f, i) => {
      if (f.tipo === "dataset" && !(f.path ?? "").trim()) {
        errs.datos.push({
          campo: `datos.fuentes[${i}].path`,
          regla: "requerido",
          mensaje: t("designWorkflows.builder.validation.datasetNeedsPath", { n: i + 1 }),
        });
      }
    });

    if (spec.aprendizaje.ensemble_k != null && spec.aprendizaje.ensemble_k < 2) {
      errs.aprendizaje.push({
        campo: "aprendizaje.ensemble_k",
        regla: "min",
        mensaje: t("designWorkflows.builder.validation.ensembleKMin"),
      });
    }
    if (
      spec.aprendizaje.fidelity.mode === "staircase" &&
      modelSpec != null &&
      modelSpec.fidelity_ladder.length > 0 &&
      (!spec.aprendizaje.fidelity.init_level || !spec.aprendizaje.fidelity.verify_level)
    ) {
      errs.aprendizaje.push({
        campo: "aprendizaje.fidelity",
        regla: "requerido",
        mensaje: t("designWorkflows.builder.validation.staircaseNeedsLevels"),
      });
    }

    if (
      (spec.mejora.strategy === "gradient" || spec.mejora.strategy === "chained") &&
      spec.mejora.n_starts < 1
    ) {
      errs.mejora.push({
        campo: "mejora.n_starts",
        regla: "min",
        mensaje: t("designWorkflows.builder.validation.multiStartMin"),
      });
    }

    const conv = spec.aceptacion.convergencia;
    if (conv) {
      if (conv.hv_stall_rounds < 1) {
        errs.aceptacion.push({
          campo: "aceptacion.convergencia.hv_stall_rounds",
          regla: "min",
          mensaje: t("designWorkflows.builder.validation.hvStallMin"),
        });
      }
      if (!(conv.hv_rel_tol > 0)) {
        errs.aceptacion.push({
          campo: "aceptacion.convergencia.hv_rel_tol",
          regla: "min",
          mensaje: t("designWorkflows.builder.validation.hvRelTolMin"),
        });
      }
    }

    if (spec.pareto.objectives.length === 0) {
      errs.pareto.push({
        campo: "pareto.objectives",
        regla: "min_length",
        mensaje: t("designWorkflows.builder.validation.objectivesMin"),
      });
    }
    spec.pareto.extra_constraints.forEach((ec, i) => {
      if (!ec.qoi) {
        errs.pareto.push({
          campo: `pareto.extra_constraints[${i}]`,
          regla: "qoi_requerido",
          mensaje: t("designWorkflows.builder.validation.extraConstraintNeedsQoi"),
        });
      }
    });
    if (modelSpec) {
      for (const v of modelSpec.theta_vars) {
        const b = spec.bounds[v.nombre];
        if (!b) continue;
        if (b[0] > b[1]) {
          errs.pareto.push({
            campo: `bounds.${v.nombre}`,
            regla: "orden",
            mensaje: t("designWorkflows.builder.validation.boundsOrder", { name: v.nombre }),
          });
        }
        if (b[0] < v.min || b[1] > v.max) {
          errs.pareto.push({
            campo: `bounds.${v.nombre}`,
            regla: "within_envelope",
            mensaje: t("designWorkflows.builder.validation.boundsEnvelope", {
              name: v.nombre,
              min: v.min,
              max: v.max,
            }),
          });
        }
      }
    }
    if (spec.presupuesto.n_evals < 16) {
      errs.pareto.push({
        campo: "presupuesto.n_evals",
        regla: "min",
        mensaje: t("designWorkflows.builder.validation.budgetMin"),
      });
    }

    return errs;
  }, [spec, modelSpec, loadingSpec, loadingModels, t]);

  const clientErrors = useMemo<ValidationError[]>(
    () => STAGE_ORDER.flatMap((s) => stageErrors[s.id]),
    [stageErrors],
  );

  const digest = useMemo(() => stageDigest(t, spec, locale), [t, spec, locale]);

  const stages = useMemo<StageItem[]>(
    () =>
      STAGE_ORDER.map(({ id, labelKey }) => {
        let state: StageState;
        if (id === "modelo") {
          state = modelSpec != null ? "done" : spec.domain_model_ref && !loadingSpec ? "warn" : "todo";
        } else {
          state = stageErrors[id].length > 0 ? "warn" : "done";
        }
        return { id, label: t(labelKey), state, tone: CAMPAIGN_STAGE_TONES[id], summary: digest[id] };
      }),
    [stageErrors, modelSpec, loadingSpec, spec.domain_model_ref, t, digest],
  );

  const canPublish =
    !publishing &&
    name.trim().length > 0 &&
    version.trim().length > 0 &&
    modelSpec != null &&
    clientErrors.length === 0;

  const errors = serverErrors.length > 0 ? serverErrors : clientErrors;

  // ── Publicar / Lanzar ───────────────────────────────────────────────────────
  const handlePublish = useCallback(async () => {
    if (!canPublish) return;
    setServerErrors([]);
    setConflict("");
    setPublishing(true);
    const result = await publishWorkflow(name.trim(), version.trim(), spec);
    setPublishing(false);
    if ("validationErrors" in result) {
      setServerErrors(result.validationErrors);
      return;
    }
    if ("conflict" in result) {
      setConflict(result.conflict);
      return;
    }
    if ("error" in result) {
      toast.error(result.error);
      return;
    }
    toast.success(
      t("designWorkflows.builder.publication.publishedToast", {
        name: result.name,
        version: result.version,
      }),
    );
    setPublished({ name: result.name, version: result.version });
    onPublished(result.name, result.version);
  }, [canPublish, name, version, spec, onPublished, t]);

  const activeIndex = STAGE_ORDER.findIndex((s) => s.id === displayedStage);
  const activeLabel = activeIndex >= 0 ? t(STAGE_ORDER[activeIndex].labelKey) : "";

  return (
    <div className="flex flex-wrap items-start gap-5">
      {/* Zona 1 · Stepper lateral */}
      <StageRail
        stages={stages}
        active={displayedStage}
        onSelect={(id) => setActiveStage(id as StageId)}
      />

      {/* Zona 2 · Panel central de etapa */}
      <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-dim)]">
            {t("designWorkflows.builder.rail.step", { n: activeIndex + 1 })}
          </p>
          <h2 className="mt-1 flex items-center gap-2.5 text-xl font-semibold text-[var(--ink-primary)]">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-full"
              style={{ background: CAMPAIGN_STAGE_TONES[displayedStage] }}
            />
            {activeLabel}
          </h2>
        </div>

        {displayedStage === "modelo" && (
          <div data-tour="dw-stage-modelo">
            <StageModelo
              models={models}
              loadingModels={loadingModels}
              modelRef={spec.domain_model_ref}
              onModelRef={(ref) => patchSpec({ domain_model_ref: ref })}
              modelSpec={modelSpec}
              loadingSpec={loadingSpec}
              onNavigate={onNavigate}
            />
          </div>
        )}
        {displayedStage === "datos" && (
          <div data-tour="dw-stage-datos">
            <StageDatos
              data={spec.datos}
              onChange={(d) => patchSpec({ datos: d })}
              modelSpec={modelSpec}
            />
          </div>
        )}
        {displayedStage === "aprendizaje" && (
          <div data-tour="dw-stage-aprendizaje">
            <StageAprendizaje
              learning={spec.aprendizaje}
              onChange={(l) => patchSpec({ aprendizaje: l })}
              modelSpec={modelSpec}
            />
          </div>
        )}
        {displayedStage === "mejora" && (
          <div data-tour="dw-stage-mejora">
            <StageMejora
              improvement={spec.mejora}
              onChange={(i) => patchSpec({ mejora: i })}
            />
          </div>
        )}
        {displayedStage === "aceptacion" && (
          <div data-tour="dw-stage-aceptacion">
            <StageAceptacion
              acceptance={spec.aceptacion}
              onChange={(a) => patchSpec({ aceptacion: a })}
            />
          </div>
        )}
        {displayedStage === "pareto" && (
          <div data-tour="dw-stage-pareto">
            <StageParetoPresupuesto
              pareto={spec.pareto}
              onPareto={(p) => patchSpec({ pareto: p })}
              bounds={spec.bounds}
              onBounds={(b) => patchSpec({ bounds: b })}
              presupuesto={spec.presupuesto}
              onPresupuesto={(p) => patchSpec({ presupuesto: p })}
              seed={spec.seed}
              onSeed={(s) => patchSpec({ seed: s })}
              modelSpec={modelSpec}
            />
          </div>
        )}

        {/* Navegación entre etapas (outline, nunca primary) */}
        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            disabled={activeIndex <= 0}
            onClick={() => setActiveStage(STAGE_ORDER[activeIndex - 1].id)}
            className="rounded-lg px-4 py-2 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ ...outlineButtonStyle, fontSize: "var(--text-sm)" }}
          >
            {t("designWorkflows.builder.publication.prev")}
          </button>
          <button
            type="button"
            disabled={activeIndex >= STAGE_ORDER.length - 1}
            onClick={() => setActiveStage(STAGE_ORDER[activeIndex + 1].id)}
            className="rounded-lg px-4 py-2 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ ...outlineButtonStyle, fontSize: "var(--text-sm)" }}
          >
            {t("designWorkflows.builder.publication.next")}
          </button>
        </div>
      </div>

      {/* Zona 3 · Rail derecho persistente */}
      <aside data-tour="dw-rail" className="flex min-w-0 flex-[1_1_290px] flex-col gap-4">
        {/* Publicación: nombre + versión */}
        <div className="rounded-[14px] p-5 flex flex-col gap-4" style={cardStyle}>
          <Eyebrow>{t("designWorkflows.builder.publication.eyebrow")}</Eyebrow>
          <div className="flex flex-col gap-1.5">
            <span style={{ fontSize: "var(--text-xs)", color: "var(--ink-muted)" }}>
              {t("designWorkflows.builder.publication.nameLabel")}
            </span>
            <input
              type="text"
              value={name}
              placeholder={t("designWorkflows.builder.publication.namePlaceholder")}
              onChange={(ev) => {
                setName(ev.target.value);
                setPublished(null);
                setConflict("");
              }}
              className="w-full rounded-lg px-3 py-2 outline-none"
              style={inputStyle}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span style={{ fontSize: "var(--text-xs)", color: "var(--ink-muted)" }}>
              {t("designWorkflows.builder.publication.versionLabel")}
            </span>
            <input
              type="text"
              value={version}
              placeholder="1.0.0"
              onChange={(ev) => {
                setVersion(ev.target.value);
                setPublished(null);
                setConflict("");
              }}
              className="w-full rounded-lg px-3 py-2 outline-none"
              style={inputStyle}
            />
          </div>
        </div>

        {/* Resumen vivo */}
        <div className="rounded-[14px] p-5 flex flex-col gap-3" style={cardStyle}>
          <Eyebrow>{t("designWorkflows.builder.summary.eyebrow")}</Eyebrow>
          <SummaryRow
            label={t("designWorkflows.builder.summary.anchorModel")}
            value={spec.domain_model_ref || "—"}
          />
          <SummaryRow
            label={t("designWorkflows.builder.summary.sources")}
            value={String(spec.datos.fuentes.length)}
          />
          <SummaryRow
            label={t("designWorkflows.layout.summaryFidelity")}
            value={fidelityLabel(t, spec)}
          />
          <SummaryRow
            label={t("designWorkflows.builder.summary.strategy")}
            value={`${strategyLabel(t, spec.mejora.strategy)} · ${spec.mejora.n_starts}`}
          />
          <SummaryRow
            label={t("designWorkflows.layout.summaryObjectives")}
            value={objectivesLabel(spec)}
          />
          <SummaryRow
            label={t("designWorkflows.builder.summary.budget")}
            value={budgetLabel(t, spec, locale)}
          />
          <SummaryRow
            label={t("designWorkflows.builder.summary.seed")}
            value={String(spec.seed)}
          />
        </div>

        {/* Validaciones agregadas */}
        {errors.length > 0 ? (
          <ValidationPanel errors={errors} />
        ) : (
          <div
            className="flex items-center gap-2 rounded-lg px-4 py-3"
            style={{
              background: "rgba(34,197,94,0.1)",
              border: "1px solid rgba(34,197,94,0.35)",
            }}
          >
            <Check size={14} style={{ color: "var(--success)" }} />
            <span style={{ fontSize: "var(--text-sm)", color: "var(--success)" }}>
              {t("designWorkflows.builder.publication.noErrors")}
            </span>
          </div>
        )}

        {/* Conflicto de versión (409) */}
        {conflict && (
          <div
            className="rounded-lg p-4 flex flex-col gap-1.5"
            style={{
              background: "rgba(245,158,11,0.1)",
              border: "1px solid rgba(245,158,11,0.35)",
            }}
          >
            <span
              style={{
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "var(--text-sm)",
                fontWeight: 600,
                color: "var(--warning)",
              }}
            >
              {t("designWorkflows.builder.publication.conflictTitle")}
            </span>
            <p style={{ fontSize: "var(--text-sm)", color: "var(--ink-muted)", lineHeight: 1.5 }}>
              {conflict || t("designWorkflows.builder.publication.conflictFallback")}{" "}
              {t("designWorkflows.builder.publication.conflictSuggestion", {
                version: bumpPatch(version.trim() || "1.0.0"),
              })}
            </p>
          </div>
        )}

        {/* CTA — un solo primary eléctrico en la pantalla */}
        <div data-tour="dw-publicar" className="flex flex-col gap-2">
          {published ? (
            <>
              <div
                className="flex items-center gap-2"
                style={{ fontSize: "var(--text-sm)", color: "var(--success)" }}
              >
                <Check size={14} />
                {t("designWorkflows.builder.publication.publishedLabel", {
                  name: published.name,
                  version: published.version,
                })}
              </div>
              <button
                type="button"
                onClick={() => onPublished(published.name, published.version)}
                className="inline-flex items-center justify-center gap-2 py-2.5 rounded-lg font-semibold transition-all"
                style={{
                  background: "var(--electric)",
                  color: "var(--surface-0)",
                  boxShadow: "var(--glow-electric)",
                  fontSize: "var(--text-sm)",
                }}
              >
                <Rocket size={16} />
                {t("designWorkflows.builder.publication.launch")}
              </button>
            </>
          ) : canPublish ? (
            <button
              type="button"
              onClick={handlePublish}
              disabled={publishing}
              className="inline-flex items-center justify-center gap-2 py-2.5 rounded-lg font-semibold transition-all disabled:opacity-60"
              style={{
                background: "var(--electric)",
                color: "var(--surface-0)",
                boxShadow: "var(--glow-electric)",
                fontSize: "var(--text-sm)",
              }}
            >
              {publishing ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  {t("designWorkflows.builder.publication.publishing")}
                </>
              ) : (
                t("designWorkflows.builder.publication.publish")
              )}
            </button>
          ) : (
            <button
              type="button"
              disabled
              className="inline-flex items-center justify-center gap-2 py-2.5 rounded-lg font-semibold cursor-not-allowed"
              style={{
                background: "transparent",
                color: "var(--ink-dim)",
                border: "1px solid var(--surface-3)",
                fontSize: "var(--text-sm)",
              }}
            >
              {t("designWorkflows.builder.publication.publish")}
            </button>
          )}
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center justify-center py-2 rounded-lg transition-all"
            style={{ ...outlineButtonStyle, fontSize: "var(--text-sm)" }}
          >
            {t("common.cancel")}
          </button>
        </div>
      </aside>
    </div>
  );
}

/** Fila label→valor del resumen vivo (valor técnico en mono). */
function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span
        style={{
          fontFamily: "var(--quasar-font-sans)",
          fontSize: "var(--text-sm)",
          color: "var(--ink-muted)",
        }}
      >
        {label}
      </span>
      <span
        className="truncate"
        style={{
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "var(--text-xs)",
          color: "var(--ink-primary)",
        }}
        title={value}
      >
        {value}
      </span>
    </div>
  );
}
