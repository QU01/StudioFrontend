"use client";

// DomainModelEditor (02-UI-SPEC §Screen 2, D-46/D-50). Layout de dos columnas a
// ≥1280px (gap space-8):
//   - Izquierda: formularios declarativos en secciones colapsables generados contra
//     el JSON Schema del backend (getDomainModelSchema, D-39) — θ, QoIs, restricciones
//     graduadas, envelope (read-only derivado de los bounds de θ), escalera de
//     fidelidad, y "Configuración ML — defaults del Modelo de Dominio" (D-50).
//   - Derecha: HooksCodeLauncher — resumen del código + modal con el HooksCodePanel
//     (Monaco) para forward/residuales con aviso de sandbox.
//
// Estados: pristine / dirty (chip "Cambios sin guardar") / validating / invalid
// (ValidationPanel COMPARTIDO con los errores 422 del backend — un solo lenguaje de
// errores) / saved (toast success). Guardar = ÚNICO primary eléctrico de la pantalla.
// El guardado publica una versión inmutable (semver input); 409 → mensaje accionable.
//
// Procedencia Phy (08-28, UI-SPEC §S4.2 / D-135, D-145): si el spec declara
// `metadatos.phy_adapter` (08-29), los campos derivados del CLI portado — θ,
// QoIs, restricciones y escalera de fidelidad — se presentan en SÓLO LECTURA
// (fieldset disabled) con la explicación una vez arriba, no por campo. Lo demás
// (dominio, descripción, defaults ML, hooks) sigue editable.
//
// Revisión antes de publicar (11-32, UI-SPEC §S4, D-207, C-19): si el modelo YA tiene una versión
// publicada, `Publicar` abre `PublishReviewDialog` con el diff que calcula el backend y sólo el CTA
// del diálogo publica, y publica la instantánea revisada (no lo que hubiera en el editor después).
// Un modelo nuevo publica como siempre, sin diálogo. 409/422 cierran el diálogo y usan los paneles
// de conflicto y validación de siempre.

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Plus, Trash2, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import {
  getDomainModelSchema,
  listDomainModelEntries,
  publishDomainModel,
  skeletonSpec,
  type DomainModelSpec,
  type VarSpec,
  type QoISpec,
  type MLDefaults,
  type ValidationError,
  type DomainModelFailure,
} from "@/lib/domainModels";
import { DomainModelApiError } from "@/lib/domainModelErrors";
import { useT } from "@/lib/i18n";
import { ValidationPanel } from "@/components/designers/ValidationPanel";
import { Notice } from "@/components/phy/ui";
import { SectionHelp, FieldHelp } from "./FieldHelp";
import { QuoProposalPanel } from "./QuoProposalPanel";
import { ConstraintRow } from "./ConstraintRow";
import { FidelityLadderForm } from "./FidelityLadderForm";
import { type ResidualSpecEditable } from "./HooksCodePanel";
import { HooksCodeLauncher } from "./HooksCodeLauncher";
import { PublishReviewDialog } from "./PublishReviewDialog";
import { STAGE_COLORS } from "@/components/pipeline/stages";

/** ¿El modelo tiene alguna versión publicada (no retirada)? Decide si `Publicar` pasa por revisión. */
async function modelHasPublishedVersion(name: string): Promise<boolean> {
  const entries = await listDomainModelEntries();
  return entries.some((e) => e.name === name);
}

interface DomainModelEditorProps {
  name: string;
  /** Spec inicial (versión existente o esqueleto para "Crear desde cero"). */
  initialSpec: DomainModelSpec;
  /** Versión sugerida para el input semver (p. ej. "0.1.0" o la siguiente). */
  initialVersion?: string;
  /** Se dispara tras publicar con éxito (la vista refresca versiones). */
  onPublished?: (version: string) => void;
}

type EditorState = "pristine" | "dirty" | "validating" | "invalid" | "saved";

// ── Section colapsable ligera (shadcn collapsible no está instalado; token-clean) ──
function Section({
  id,
  tone,
  title,
  eyebrow,
  defaultOpen = true,
  readOnly = false,
  children,
}: {
  /** Ancla de la franja de secciones. */
  id?: string;
  /** Color de etapa del punto junto al título (el mismo que en la franja). */
  tone?: string;
  title: string;
  eyebrow?: string;
  defaultOpen?: boolean;
  /** Campos derivados del CLI portado (S4.2): controles deshabilitados en bloque. */
  readOnly?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div
      id={id}
      className="rounded-[14px] overflow-hidden scroll-mt-4"
      style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-2 px-4 py-3 transition-colors"
        style={{ background: "transparent" }}
      >
        {open ? (
          <ChevronDown size={15} style={{ color: "var(--ink-dim)" }} />
        ) : (
          <ChevronRight size={15} style={{ color: "var(--ink-dim)" }} />
        )}
        {tone ? (
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: tone }} />
        ) : null}
        <span
          className="text-[length:var(--text-lg)] font-semibold"
          style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
        >
          {title}
        </span>
        {eyebrow ? (
          <span
            className="ml-auto text-[length:var(--text-xs)] uppercase"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              letterSpacing: "0.20em",
              color: "var(--ink-dim)",
            }}
          >
            {eyebrow}
          </span>
        ) : null}
      </button>
      {open ? (
        readOnly ? (
          <fieldset
            disabled
            aria-readonly
            className="px-4 pb-4 flex flex-col gap-3 min-w-0 m-0 border-0"
            style={{ opacity: 0.7 }}
          >
            {children}
          </fieldset>
        ) : (
          <div className="px-4 pb-4 flex flex-col gap-3">{children}</div>
        )
      ) : null}
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  background: "var(--surface-3)",
  border: "1px solid var(--border)",
  color: "var(--ink-primary)",
  fontFamily: "var(--quasar-font-sans)",
};
const monoInputStyle: React.CSSProperties = {
  ...inputStyle,
  fontFamily: "var(--quasar-font-mono)",
};

/** Orden y color de las secciones del spec (colores de etapa de Pipelines, UI-SPEC R-6). */
const SPEC_SECTIONS = [
  { id: "core", tone: STAGE_COLORS.model },
  { id: "theta", tone: STAGE_COLORS.data },
  { id: "qois", tone: STAGE_COLORS.results },
  { id: "constraints", tone: STAGE_COLORS.physics },
  { id: "envelope", tone: STAGE_COLORS.data },
  { id: "ladder", tone: STAGE_COLORS.model },
  { id: "ml", tone: STAGE_COLORS.prepare },
  { id: "hooks", tone: STAGE_COLORS.advanced },
] as const;
type SpecSectionId = (typeof SPEC_SECTIONS)[number]["id"];
const toneOf = (id: SpecSectionId) => SPEC_SECTIONS.find((s) => s.id === id)?.tone;

const DEFAULT_ML: MLDefaults = { surrogate_family: "deep_ensemble", ensemble_k: 5, backend: "core" };

function residualToEditable(spec: DomainModelSpec): ResidualSpecEditable {
  const rs = spec.residual_spec as { terms?: unknown[]; origin?: unknown; data_loss?: unknown } | null | undefined;
  const terms = Array.isArray(rs?.terms) ? (rs!.terms as ResidualSpecEditable["terms"]) : [];
  return {
    terms,
    origin: typeof rs?.origin === "string" ? rs.origin : undefined,
    data_loss: typeof rs?.data_loss === "string" ? rs.data_loss : undefined,
  };
}

/** Lleva los términos del editor a la forma de `ResidualSpec` del backend: cada término con
 *  `name` y EXACTAMENTE uno de `template` (plantilla real) o `fn_src` (código). Conserva
 *  `origin` para que un residual de QUO pase el gate físico al publicar; el estado de
 *  verificación NO se envía (lo decide el servidor). */
function editableToResidual(ed: ResidualSpecEditable): Record<string, unknown> | null {
  const terms = ed.terms
    .map((term, i) => {
      const tpl = (term.template ?? "").trim();
      const code = (term.fn_src ?? "").trim();
      const useTemplate = tpl !== "" && tpl !== "custom";
      if (!useTemplate && code === "") return null;
      return {
        name: (term.name ?? "").trim() || `termino_${i + 1}`,
        weight: term.weight,
        kind: term.kind,
        ...(useTemplate ? { template: tpl } : { fn_src: term.fn_src }),
      };
    })
    .filter((t): t is NonNullable<typeof t> => t !== null);
  if (terms.length === 0) return null;
  return {
    terms,
    ...(ed.data_loss ? { data_loss: ed.data_loss } : {}),
    ...(ed.origin ? { origin: ed.origin } : {}),
  };
}

export function DomainModelEditor({
  name,
  initialSpec,
  initialVersion = "0.1.0",
  onPublished,
}: DomainModelEditorProps) {
  const [spec, setSpec] = useState<DomainModelSpec>(initialSpec);
  const [residual, setResidual] = useState<ResidualSpecEditable>(() =>
    residualToEditable(initialSpec),
  );
  const [version, setVersion] = useState(initialVersion);
  // Prefijo de las anclas de sección (la franja salta a `${anchor}-${id}`).
  const anchor = useId();
  const [state, setState] = useState<EditorState>("pristine");
  const [errors, setErrors] = useState<ValidationError[]>([]);
  const [conflict, setConflict] = useState<DomainModelFailure | null>(null);
  const [schemaVersion, setSchemaVersion] = useState<string | null>(null);
  // Revisión antes de publicar (11-32): `null` = aún no se sabe si el modelo tiene versión publicada.
  const [hasPublished, setHasPublished] = useState<boolean | null>(null);
  // Instantánea del spec bajo revisión: el diálogo está abierto mientras no es `null`.
  const [reviewSpec, setReviewSpec] = useState<DomainModelSpec | null>(null);
  const t = useT();

  useEffect(() => {
    let alive = true;
    modelHasPublishedVersion(name).then((has) => {
      if (alive) setHasPublished(has);
    });
    return () => {
      alive = false;
    };
  }, [name]);

  // Cargar la versión del schema del backend (D-39): confirma que el editor se
  // genera contra el contrato del backend, no un esquema redefinido en el cliente.
  useEffect(() => {
    let alive = true;
    getDomainModelSchema().then((s) => {
      if (alive && s) setSchemaVersion(s.dm_schema_version);
    });
    return () => {
      alive = false;
    };
  }, []);

  const markDirty = useCallback(() => {
    setState((s) => (s === "validating" ? s : "dirty"));
    setConflict(null);
  }, []);

  function patchSpec(patch: Partial<DomainModelSpec>) {
    setSpec((s) => ({ ...s, ...patch }));
    markDirty();
  }

  // ── θ (theta_vars) ──────────────────────────────────────────────────────────
  function updateTheta(idx: number, patch: Partial<VarSpec>) {
    patchSpec({ theta_vars: spec.theta_vars.map((v, i) => (i === idx ? { ...v, ...patch } : v)) });
  }
  function addTheta() {
    patchSpec({ theta_vars: [...spec.theta_vars, { nombre: "", unidad: "-", min: 0, max: 1 }] });
  }
  function removeTheta(idx: number) {
    patchSpec({ theta_vars: spec.theta_vars.filter((_, i) => i !== idx) });
  }

  // ── QoIs ─────────────────────────────────────────────────────────────────────
  function updateQoI(idx: number, patch: Partial<QoISpec>) {
    patchSpec({ qois: spec.qois.map((q, i) => (i === idx ? { ...q, ...patch } : q)) });
  }
  function addQoI() {
    patchSpec({ qois: [...spec.qois, { nombre: "", unidad: "", transform: "none" }] });
  }
  function removeQoI(idx: number) {
    patchSpec({ qois: spec.qois.filter((_, i) => i !== idx) });
  }

  // ── Envelope: los bounds de θ SON el envelope (read-only derivado) ────────────
  const derivedEnvelope = useMemo(
    () => spec.theta_vars.map((v) => ({ nombre: v.nombre, min: v.min, max: v.max, unidad: v.unidad })),
    [spec.theta_vars],
  );

  const dirty = state === "dirty";

  // Procedencia Phy: marcador escrito por el adaptador genérico (08-29).
  const phyAdapter =
    typeof spec.metadatos?.phy_adapter === "string" && spec.metadatos.phy_adapter
      ? spec.metadatos.phy_adapter
      : null;
  const phyName =
    typeof spec.metadatos?.phy_model_name === "string" && spec.metadatos.phy_model_name
      ? spec.metadatos.phy_model_name
      : phyAdapter;
  const phyDerived = phyAdapter !== null;

  function buildPayload(): DomainModelSpec {
    return {
      ...spec,
      residual_spec: editableToResidual(residual),
    };
  }

  // `Publicar`: con versión publicada abre la revisión (C-19); un modelo nuevo publica directamente.
  async function requestPublish() {
    const payload = buildPayload();
    let has = hasPublished;
    if (has === null) {
      has = await modelHasPublishedVersion(name);
      setHasPublished(has);
    }
    if (has) setReviewSpec(payload);
    else void handlePublish(payload);
  }

  async function handlePublish(payload: DomainModelSpec) {
    setState("validating");
    setErrors([]);
    setConflict(null);
    try {
      const result = await publishDomainModel(name, version, payload);
      if ("validationErrors" in result) {
        setErrors(result.validationErrors);
        setState("invalid");
        return;
      }
      if ("conflict" in result) {
        setConflict(result.conflict);
        setState("dirty");
        return;
      }
      setState("saved");
      setHasPublished(true);
      toast.success(
        t("domainModels.editor.published", {
          ref: `${result.data.name}@${result.data.version}`,
        }),
      );
      onPublished?.(result.data.version);
    } catch (err) {
      setConflict(
        err instanceof DomainModelApiError
          ? { code: err.code, detail: err.detail }
          : {
              code: "publishFailed",
              detail: err instanceof Error ? err.message : String(err),
            },
      );
      setState("dirty");
    }
  }

  const validating = state === "validating";

  // Specs antiguos del registro pueden no traer ml_defaults: se editan sobre los del esqueleto.
  const ml: MLDefaults = spec.ml_defaults ?? DEFAULT_ML;

  return (
    <div className="flex flex-col gap-6">
      {/* Barra superior: estado + semver + Guardar (único primary eléctrico) */}
      <div
        className="flex items-center gap-3 flex-wrap rounded-[14px] px-4 py-3"
        style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
      >
        <div className="flex items-center gap-2">
          <span
            className="text-[length:var(--text-xs)] uppercase"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              letterSpacing: "0.20em",
              color: "var(--ink-dim)",
            }}
          >
            {t("domainModels.editor.versionEyebrow")}
          </span>
          <input
            value={version}
            onChange={(e) => {
              setVersion(e.target.value);
              markDirty();
            }}
            placeholder="0.1.0"
            className="w-28 rounded px-2 py-1 text-[length:var(--text-sm)] focus:outline-none"
            style={monoInputStyle}
          />
          {schemaVersion ? (
            <span
              className="text-[length:var(--text-xs)]"
              style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}
              title={t("domainModels.editor.schemaTitle")}
            >
              schema {schemaVersion}
            </span>
          ) : null}
        </div>

        {dirty ? (
          <span
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[length:var(--text-xs)]"
            style={{
              background: "color-mix(in srgb, var(--warning) 14%, var(--surface-3))",
              color: "var(--warning)",
              fontFamily: "var(--quasar-font-mono)",
            }}
          >
            {t("domainModels.editor.unsaved")}
          </span>
        ) : null}

        <div className="ml-auto flex items-center gap-3">
          <span
            className="text-[length:var(--text-xs)]"
            style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-dim)" }}
          >
            {t("domainModels.editor.immutableNote")}
          </span>
          <button
            type="button"
            onClick={() => void requestPublish()}
            disabled={validating}
            className="px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-semibold transition-all disabled:opacity-60"
            style={{ background: "var(--electric)", color: "var(--surface-0)" }}
          >
            {validating
              ? t("domainModels.editor.publishing")
              : t("domainModels.editor.publish")}
          </button>
        </div>
      </div>

      {/* Franja de secciones (patrón Pipelines): un punto de color por sección y salto directo. */}
      <nav aria-label={t("domainModels.layout.sectionsLabel")} className="flex flex-wrap items-center gap-1.5">
        {SPEC_SECTIONS.map((section, i) => (
          <span key={section.id} className="contents">
            {i > 0 ? <span aria-hidden="true" className="h-px w-3 bg-[#2E3846]" /> : null}
            <button
              type="button"
              onClick={() =>
                document
                  .getElementById(`${anchor}-${section.id}`)
                  ?.scrollIntoView({ behavior: "smooth", block: "start" })
              }
              className="inline-flex h-9 items-center gap-2 rounded-[10px] border border-[var(--border)] px-3 text-[13px] text-[var(--ink-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-[var(--electric)]"
            >
              <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: section.tone }} />
              {t(`domainModels.layout.sections.${section.id}`)}
            </button>
          </span>
        ))}
      </nav>

      {/* Generación con QUO: el borrador llega INERTE y sólo carga estado del
          editor. La versión la elige el usuario y el guardado sigue siendo el
          primary eléctrico de la barra superior — este panel no lo toca. */}
      <QuoProposalPanel
        currentDominio={spec.dominio}
        onApply={(candidate) => {
          setSpec(candidate);
          setResidual(residualToEditable(candidate));
          markDirty();
        }}
      />

      {/* Procedencia Phy (S4.2): una sola explicación arriba, no por campo. */}
      {phyDerived ? (
        <Notice tone="info">{t("domainModels.phy.readOnlyHint", { name: phyName ?? "" })}</Notice>
      ) : null}

      {/* Conflicto de inmutabilidad (409): accionable, sugiere subir versión. */}
      {conflict ? (
        <div
          className="flex items-start gap-2 rounded-lg px-4 py-3"
          style={{ background: "var(--surface-3)", border: "1px solid rgba(239,68,68,0.35)" }}
        >
          <AlertCircle size={16} style={{ color: "var(--error)", flexShrink: 0, marginTop: 2 }} />
          <div className="flex flex-col gap-1">
            <span
              className="text-[length:var(--text-sm)] font-semibold"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--error)" }}
            >
              {t(`domainModels.errors.${conflict.code}`)}
            </span>
            <span
              className="text-[length:var(--text-sm)]"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
            >
              {t("domainModels.client.bumpVersionHint", { version })}
            </span>
            {conflict.detail ? (
              <span
                className="text-[length:var(--text-xs)]"
                style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}
              >
                {t("domainModels.client.technicalDetail")}: {conflict.detail}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Gate de validación compartido (422 del backend) */}
      {errors.length > 0 ? <ValidationPanel errors={errors} /> : null}

      {/* Revisión antes de publicar (11-32, S4): sólo su CTA publica, y publica lo revisado. El
          cierre es inmediato: 409/422 aparecen en los paneles de arriba como siempre. */}
      {reviewSpec ? (
        <PublishReviewDialog
          open
          name={name}
          version={version}
          spec={reviewSpec}
          onClose={() => setReviewSpec(null)}
          onConfirm={() => {
            const reviewed = reviewSpec;
            setReviewSpec(null);
            void handlePublish(reviewed);
          }}
        />
      ) : null}

      {/* Dos columnas ≥1280px */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-8 items-start">
        {/* ── Columna izquierda: formularios declarativos ── */}
        <div className="flex flex-col gap-4">
          {/* Dominio + descripción */}
          <Section
            id={`${anchor}-core`}
            tone={toneOf("core")}
            title={t("domainModels.editor.sections.core.title")}
            eyebrow={t("domainModels.editor.sections.core.eyebrow")}
          >
            <SectionHelp>{t("domainModels.editor.sections.core.help")}</SectionHelp>
            <label
              className="flex items-center gap-1.5 text-[length:var(--text-xs)] uppercase"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                letterSpacing: "0.20em",
                color: "var(--ink-dim)",
              }}
            >
              {t("domainModels.editor.sections.core.domainLabel")}
              <FieldHelp text={t("domainModels.editor.sections.core.domainHelp")} />
            </label>
            <input
              value={spec.dominio}
              onChange={(e) => patchSpec({ dominio: e.target.value })}
              placeholder={t("domainModels.editor.sections.core.domainPlaceholder")}
              className="rounded px-2 py-1.5 text-[length:var(--text-sm)] focus:outline-none"
              style={monoInputStyle}
            />
            <label
              className="flex items-center gap-1.5 text-[length:var(--text-xs)] uppercase mt-2"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                letterSpacing: "0.20em",
                color: "var(--ink-dim)",
              }}
            >
              {t("domainModels.editor.sections.core.descriptionLabel")}
              <FieldHelp text={t("domainModels.editor.sections.core.descriptionHelp")} />
            </label>
            <textarea
              value={spec.descripcion ?? ""}
              onChange={(e) => patchSpec({ descripcion: e.target.value })}
              rows={2}
              className="rounded px-2 py-1.5 text-[length:var(--text-sm)] focus:outline-none resize-y"
              style={inputStyle}
            />
          </Section>

          {/* θ */}
          <Section
            id={`${anchor}-theta`}
            tone={toneOf("theta")}
            title={t("domainModels.editor.sections.theta.title")}
            eyebrow={t("domainModels.editor.sections.theta.eyebrow")}
            readOnly={phyDerived}
          >
            <div data-tour="dm-editor-theta" className="flex flex-col gap-2">
            <SectionHelp>{t("domainModels.editor.sections.theta.help")}</SectionHelp>
            {/* Cabecera de columnas: el glifo Info lleva la explicación completa. */}
            <div
              className="flex items-center gap-2 text-[length:var(--text-xs)] uppercase"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                letterSpacing: "0.20em",
                color: "var(--ink-dim)",
              }}
            >
              <span className="flex-1 min-w-0">nombre</span>
              <span className="w-20 flex items-center gap-1">
                unidad
                <FieldHelp text={t("domainModels.editor.sections.theta.unitHelp")} />
              </span>
              <span className="w-24 flex items-center gap-1">
                min
                <FieldHelp text={t("domainModels.editor.sections.theta.boundsHelp")} />
              </span>
              <span className="w-24">max</span>
              <span className="w-6" />
            </div>
            {spec.theta_vars.map((v, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  value={v.nombre}
                  onChange={(e) => updateTheta(idx, { nombre: e.target.value })}
                  placeholder={t("domainModels.editor.sections.theta.namePlaceholder")}
                  className="flex-1 min-w-0 rounded px-2 py-1 text-[length:var(--text-sm)] focus:outline-none"
                  style={monoInputStyle}
                />
                <input
                  value={v.unidad}
                  onChange={(e) => updateTheta(idx, { unidad: e.target.value })}
                  placeholder={t("domainModels.editor.sections.theta.unitPlaceholder")}
                  title={t("domainModels.editor.sections.theta.unitHelp")}
                  className="w-20 rounded px-2 py-1 text-[length:var(--text-xs)] focus:outline-none"
                  style={{ ...monoInputStyle, color: "var(--ink-muted)" }}
                />
                <input
                  type="number"
                  value={v.min}
                  onChange={(e) => updateTheta(idx, { min: Number(e.target.value) })}
                  aria-label="min"
                  title={t("domainModels.editor.sections.theta.boundsHelp")}
                  className="w-24 rounded px-2 py-1 text-[length:var(--text-xs)] focus:outline-none"
                  style={monoInputStyle}
                />
                <input
                  type="number"
                  value={v.max}
                  onChange={(e) => updateTheta(idx, { max: Number(e.target.value) })}
                  aria-label="max"
                  title={t("domainModels.editor.sections.theta.boundsHelp")}
                  className="w-24 rounded px-2 py-1 text-[length:var(--text-xs)] focus:outline-none"
                  style={monoInputStyle}
                />
                <button
                  type="button"
                  onClick={() => removeTheta(idx)}
                  aria-label={t("domainModels.editor.sections.theta.removeLabel")}
                  className="shrink-0 rounded p-1"
                  style={{ color: "var(--ink-dim)" }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={addTheta}
              className="inline-flex items-center gap-1.5 self-start text-[length:var(--text-sm)] font-medium"
              style={{ color: "var(--electric)" }}
            >
              <Plus size={14} /> {t("domainModels.editor.sections.theta.add")}
            </button>
            </div>
          </Section>

          {/* QoIs */}
          <Section
            id={`${anchor}-qois`}
            tone={toneOf("qois")}
            title={t("domainModels.editor.sections.qois.title")}
            readOnly={phyDerived}
          >
            <SectionHelp>{t("domainModels.editor.sections.qois.help")}</SectionHelp>
            <div
              className="flex items-center gap-2 text-[length:var(--text-xs)] uppercase"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                letterSpacing: "0.20em",
                color: "var(--ink-dim)",
              }}
            >
              <span className="flex-1 min-w-0">nombre</span>
              <span className="w-20">unidad</span>
              <span className="flex items-center gap-1">
                transform
                <FieldHelp text={t("domainModels.editor.sections.qois.transformHelp")} />
              </span>
              <span className="w-6" />
            </div>
            {spec.qois.map((q, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  value={q.nombre}
                  onChange={(e) => updateQoI(idx, { nombre: e.target.value })}
                  placeholder={t("domainModels.editor.sections.qois.namePlaceholder")}
                  className="flex-1 min-w-0 rounded px-2 py-1 text-[length:var(--text-sm)] focus:outline-none"
                  style={monoInputStyle}
                />
                <input
                  value={q.unidad ?? ""}
                  onChange={(e) => updateQoI(idx, { unidad: e.target.value })}
                  placeholder={t("domainModels.editor.sections.qois.unitPlaceholder")}
                  className="w-20 rounded px-2 py-1 text-[length:var(--text-xs)] focus:outline-none"
                  style={{ ...monoInputStyle, color: "var(--ink-muted)" }}
                />
                <select
                  value={q.transform}
                  onChange={(e) => updateQoI(idx, { transform: e.target.value as QoISpec["transform"] })}
                  title={t("domainModels.editor.sections.qois.transformHelp")}
                  className="rounded px-2 py-1 text-[length:var(--text-xs)] focus:outline-none"
                  style={monoInputStyle}
                >
                  <option value="none">none</option>
                  <option value="log">log</option>
                </select>
                <button
                  type="button"
                  onClick={() => removeQoI(idx)}
                  aria-label={t("domainModels.editor.sections.qois.removeLabel")}
                  className="shrink-0 rounded p-1"
                  style={{ color: "var(--ink-dim)" }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={addQoI}
              className="inline-flex items-center gap-1.5 self-start text-[length:var(--text-sm)] font-medium"
              style={{ color: "var(--electric)" }}
            >
              <Plus size={14} /> {t("domainModels.editor.sections.qois.add")}
            </button>
          </Section>

          {/* Restricciones graduadas */}
          <Section
            id={`${anchor}-constraints`}
            tone={toneOf("constraints")}
            title={t("domainModels.editor.sections.constraints.title")}
            eyebrow={t("domainModels.editor.sections.constraints.eyebrow")}
            readOnly={phyDerived}
          >
            <SectionHelp>{t("domainModels.editor.sections.constraints.help")}</SectionHelp>
            {spec.constraints.map((c, idx) => (
              <ConstraintRow
                key={idx}
                constraint={c}
                onChange={(next) =>
                  patchSpec({
                    constraints: spec.constraints.map((x, i) => (i === idx ? next : x)),
                  })
                }
                onRemove={() =>
                  patchSpec({ constraints: spec.constraints.filter((_, i) => i !== idx) })
                }
              />
            ))}
            <button
              type="button"
              onClick={() =>
                patchSpec({
                  constraints: [...spec.constraints, { nombre: "", descripcion: "", unidad: null }],
                })
              }
              className="inline-flex items-center gap-1.5 self-start text-[length:var(--text-sm)] font-medium"
              style={{ color: "var(--electric)" }}
            >
              <Plus size={14} /> {t("domainModels.editor.sections.constraints.add")}
            </button>
          </Section>

          {/* Envelope (read-only derivado de los bounds de θ) */}
          <Section
            id={`${anchor}-envelope`}
            tone={toneOf("envelope")}
            title={t("domainModels.editor.sections.envelope.title")}
            eyebrow={t("domainModels.editor.sections.envelope.eyebrow")}
            defaultOpen={false}
          >
            <SectionHelp>{t("domainModels.editor.sections.envelope.help")}</SectionHelp>
            <div className="flex flex-col gap-1.5">
              {derivedEnvelope.map((e, i) => (
                <div
                  key={`${e.nombre}-${i}`}
                  className="flex items-center gap-2 text-[length:var(--text-xs)]"
                  style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-muted)" }}
                >
                  <span style={{ color: "var(--ink-primary)" }}>{e.nombre || "—"}</span>
                  <span style={{ color: "var(--ink-dim)" }}>
                    [{e.min}, {e.max}] {e.unidad}
                  </span>
                </div>
              ))}
            </div>
          </Section>

          {/* Escalera de fidelidad */}
          <Section
            id={`${anchor}-ladder`}
            tone={toneOf("ladder")}
            title={t("domainModels.editor.sections.ladder.title")}
            eyebrow={t("domainModels.editor.sections.ladder.eyebrow")}
            readOnly={phyDerived}
          >
            <SectionHelp>{t("domainModels.editor.sections.ladder.help")}</SectionHelp>
            <FidelityLadderForm
              levels={spec.fidelity_ladder}
              onChange={(next) => patchSpec({ fidelity_ladder: next })}
            />
          </Section>

          {/* Configuración ML — defaults del Modelo de Dominio (D-50) */}
          <Section
            id={`${anchor}-ml`}
            tone={toneOf("ml")}
            title={t("domainModels.editor.sections.ml.title")}
            eyebrow={t("domainModels.editor.sections.ml.eyebrow")}
          >
            <SectionHelp>{t("domainModels.editor.sections.ml.help")}</SectionHelp>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="flex flex-col gap-1.5">
                <label
                  className="text-[length:var(--text-xs)] uppercase"
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    letterSpacing: "0.20em",
                    color: "var(--ink-dim)",
                  }}
                >
                  surrogate_family
                </label>
                <select
                  value={ml.surrogate_family}
                  onChange={(e) =>
                    patchSpec({
                      ml_defaults: {
                        ...ml,
                        surrogate_family: e.target.value as MLDefaults["surrogate_family"],
                      },
                    })
                  }
                  className="rounded px-2 py-1.5 text-[length:var(--text-sm)] focus:outline-none"
                  style={monoInputStyle}
                >
                  <option value="deep_ensemble">deep_ensemble</option>
                  <option value="automl">automl</option>
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  className="text-[length:var(--text-xs)] uppercase"
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    letterSpacing: "0.20em",
                    color: "var(--ink-dim)",
                  }}
                >
                  ensemble_k
                </label>
                <input
                  type="number"
                  min={1}
                  value={ml.ensemble_k}
                  onChange={(e) =>
                    patchSpec({
                      ml_defaults: {
                        ...ml,
                        ensemble_k: Number(e.target.value),
                      },
                    })
                  }
                  className="rounded px-2 py-1.5 text-[length:var(--text-sm)] focus:outline-none"
                  style={monoInputStyle}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  className="text-[length:var(--text-xs)] uppercase"
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    letterSpacing: "0.20em",
                    color: "var(--ink-dim)",
                  }}
                >
                  backend
                </label>
                <select
                  value={ml.backend}
                  onChange={(e) =>
                    patchSpec({
                      ml_defaults: {
                        ...ml,
                        backend: e.target.value as MLDefaults["backend"],
                      },
                    })
                  }
                  className="rounded px-2 py-1.5 text-[length:var(--text-sm)] focus:outline-none"
                  style={monoInputStyle}
                >
                  <option value="core">core</option>
                  <option value="physicsnemo">physicsnemo</option>
                </select>
              </div>
            </div>
          </Section>
        </div>

        {/* ── Columna derecha: hooks Python (resumen + editor en modal) ── */}
        <div id={`${anchor}-hooks`} className="scroll-mt-4 xl:sticky xl:top-4">
          <HooksCodeLauncher
            forwardSrc={spec.forward_src}
            onForwardChange={(src) => patchSpec({ forward_src: src })}
            featuresSrc={spec.features_src ?? ""}
            onFeaturesChange={(src) => patchSpec({ features_src: src || null })}
            residual={residual}
            onResidualChange={(next) => {
              setResidual(next);
              markDirty();
            }}
          />
        </div>
      </div>
    </div>
  );
}

/** Editor para "Crear desde cero" — arranca del spec esqueleto mínimo válido. */
export function newDomainModelSpec(): DomainModelSpec {
  return skeletonSpec();
}
