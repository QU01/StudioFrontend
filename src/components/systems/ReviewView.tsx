"use client";

// ReviewView (17-11; UI-SPEC §S3; D-335, D-334, D-235) — revisión antes de publicar, último paso
// (`REVIEW_STEP`) del formulario de autoría (lo monta 17-12).
//
//   · Pide al servidor la validación completa del borrador (`POST /validate`, 17-01) cada vez que
//     cambia el formulario, con el diff contra la versión EXACTA copiada (`base_version`), aunque
//     después se hayan publicado otras.
//   · Errores y avisos del servidor por separado, errores siempre antes y nunca mezclados; cada
//     hallazgo lleva «Ir al campo» si `locateField` lo encuentra en el formulario (`campo` es texto
//     opaco: si no encaja, se muestra sin enlace). Mensajes como nodos de texto (T-17-42).
//   · Cambios por sección (añadidos, modificados antes → después, eliminados) o, en un sistema
//     nuevo, un resumen por sección.
//   · «Publicar vN» deshabilitado mientras haya errores o se esté validando, con el motivo junto al
//     botón (`aria-describedby`). Al publicar: espejo Django con el origen y el número de cambios
//     (best-effort), borrado del borrador local y `onPublished` abre el espacio de trabajo.

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { CircleAlert, CircleCheck, CircleX, Minus, PenLine, Plus, Upload } from "lucide-react";
import { toast } from "sonner";

import { Notice } from "@/components/phy/ui";
import { Skeleton } from "@/components/ui/skeleton";
import { useLocale, useT } from "@/lib/i18n";
import { mirrorSystemAfterPublish, publishSystem, validateSystemDraft } from "@/lib/systems";
import {
  FORM_STEPS,
  GENERAL_ROW,
  REVIEW_STEP,
  changesByStep,
  diffRowsBySection,
  fieldDomId,
  findingsByStep,
  formDraftKey,
  isMissionEmpty,
  locateField,
  specFromForm,
  type DiffRowSection,
  type DiffSectionRows,
  type FieldLocation,
  type FormStep,
  type SystemForm,
} from "@/lib/systemsForm";
import { isSpec20 } from "@/lib/systemsModel";
import type { Finding, PublishSuccess, SystemSpecJson, ValidateResponse } from "@/lib/systemsTypes";
import { AuthoringFrame, type AuthoringStep } from "./AuthoringFrame";
import { FOCUS_RING, StatusChip, SysButton, SysCard, TONES, type Tone } from "./ui";

const MONO = "var(--quasar-font-mono)";
const STEPS: FormStep[] = [...FORM_STEPS];
/** Espera tras el último cambio antes de volver a validar (p. ej. al teclear la versión). */
const VALIDATE_DEBOUNCE_MS = 350;

const SECTION_LABEL: Record<DiffRowSection, string> = {
  general: "systems.review.sectionGeneral",
  tree: "systems.form.steps.tree",
  requirements: "systems.form.steps.requirements",
  interfaces: "systems.form.steps.interfaces",
  budgets: "systems.form.steps.budgets",
  needs: "systems.form.steps.needs",
  verifications: "systems.form.steps.verifications",
  decisions: "systems.form.steps.decisions",
  risks: "systems.review.sectionRisks",
  qois_sistema: "systems.review.sectionSystemQois",
  // 2.0
  mission: "systems.sections.mission",
  stakeholders: "systems.sections.stakeholders",
  moes: "systems.sections.moes",
  scenarios: "systems.sections.scenarios",
  validations: "systems.sections.validations",
  // 2.0, fase 21
  functions: "systems.sections.functions",
  logical_elements: "systems.sections.logical_elements",
  allocations_arch: "systems.sections.allocations_arch",
};

type Validation = { key: string; result: ValidateResponse | null; error: string | null };
type KeyedFindings = { key: string; errors: Finding[]; warnings: Finding[] };
type KeyedMessage = { key: string; text: string };

export interface ReviewViewProps {
  form: SystemForm;
  /** Spec de la versión copiada (para el texto de las filas eliminadas); `null` en un sistema nuevo. */
  baseSpec: SystemSpecJson | null;
  onVersionChange: (version: string) => void;
  onSelectStep: (step: FormStep) => void;
  onGoToField: (loc: FieldLocation) => void;
  onPublished: (data: PublishSuccess) => void;
}

function formatValue(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "object") {
    const s = JSON.stringify(v);
    return s.length > 160 ? `${s.slice(0, 157)}…` : s;
  }
  return String(v);
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function ReviewView({ form, baseSpec, onVersionChange, onSelectStep, onGoToField, onPublished }: ReviewViewProps) {
  const t = useT();
  const { locale } = useLocale();
  const hintId = fieldDomId("general", GENERAL_ROW, "publish-hint");
  const versionId = fieldDomId("general", GENERAL_ROW, "version");

  const request = useMemo(
    () => ({
      name: form.registryName,
      version: form.version,
      spec: specFromForm(form),
      base_version: form.origin?.version ?? null,
    }),
    [form],
  );
  const [reloadTick, setReloadTick] = useState(0);
  const reqKey = useMemo(() => `${JSON.stringify(request)}#${reloadTick}`, [request, reloadTick]);

  const [validation, setValidation] = useState<Validation | null>(null);
  const [override, setOverride] = useState<KeyedFindings | null>(null);
  const [publishError, setPublishError] = useState<KeyedMessage | null>(null);
  const [publishing, setPublishing] = useState(false);

  // Validación en el servidor al montarse y en cada cambio (con «Reintentar»). Sin setState
  // síncrono en el cuerpo del efecto: todo ocurre en el temporizador o al resolver la promesa.
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      validateSystemDraft(request).then(
        (result) => {
          if (!cancelled) setValidation({ key: reqKey, result, error: null });
        },
        (e: unknown) => {
          if (!cancelled) setValidation({ key: reqKey, result: null, error: errorText(e) });
        },
      );
    }, VALIDATE_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [request, reqKey]);

  const validating = validation?.key !== reqKey;
  const result = validation?.result ?? null;
  // Tras un 422 de `/publish`, los hallazgos del servidor sustituyen a los de la validación.
  const findings = useMemo<{ errors: Finding[]; warnings: Finding[] } | null>(
    () =>
      override && override.key === reqKey ? override : result ? { errors: result.errors, warnings: result.warnings } : null,
    [override, reqKey, result],
  );
  const errorCount = findings?.errors.length ?? 0;

  const diffRows = useMemo<DiffSectionRows[] | null>(
    () => (form.origin && result?.diff ? diffRowsBySection(result.diff, baseSpec, request.spec) : null),
    [form.origin, result, baseSpec, request.spec],
  );
  const stepChanges = useMemo(() => (diffRows ? changesByStep(diffRows) : {}), [diffRows]);
  const stepFindings = useMemo(() => (findings ? findingsByStep(findings, form) : null), [findings, form]);
  const steps: AuthoringStep[] = STEPS.map((step) => ({
    step,
    changes: stepChanges[step],
    errors: stepFindings?.[step].errors,
    warnings: stepFindings?.[step].warnings,
  }));
  // Resumen de un sistema nuevo: las secciones 2.0 sólo en un formulario 2.0; una misión vacía no se publica.
  const is20 = isSpec20({ sys_schema_version: form.sysSchemaVersion });
  const missionCount = form.mission && !isMissionEmpty(form.mission.values) ? 1 : 0;

  const blocked = publishing || validating || !findings || errorCount > 0;
  const blockedHint =
    errorCount > 0
      ? t("systems.review.blockedHint", { n: errorCount })
      : validating && !publishing
        ? t("systems.common.loading")
        : null;

  const dateFmt = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }), [locale]);
  const formatDate = (iso: string | null): string => {
    if (!iso) return t("systems.common.none");
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : dateFmt.format(d);
  };

  const sectionLabel = (loc: FieldLocation): string =>
    loc.section === "general"
      ? t(loc.step === REVIEW_STEP ? "systems.form.steps.review" : "systems.review.sectionGeneral")
      : t(SECTION_LABEL[loc.section]);

  async function publish() {
    if (blocked) return;
    const key = reqKey;
    setPublishing(true);
    setPublishError(null);
    try {
      const res = await publishSystem(request);
      if ("ok" in res) {
        const diff = result?.diff ?? null;
        // El espejo Django es best-effort (D-235): el registro en disco ya tiene la versión, así que
        // se lanza sin esperarlo (WR-05); un Django lento o colgado no deja el botón en «publicando».
        void mirrorSystemAfterPublish(res.data, {
          origen: form.origin ? { version: form.origin.version, sha256: form.origin.sha256 } : null,
          cambios: diff ? diff.resumen.added + diff.resumen.removed + diff.resumen.modified : null,
        }).catch(() => undefined);
        try {
          window.localStorage.removeItem(formDraftKey(form));
        } catch {
          // Sin localStorage (modo privado o cuota): no hay borrador que borrar.
        }
        toast.success(t("systems.review.published", { n: res.data.version }));
        onPublished(res.data);
      } else if ("validationErrors" in res) {
        setOverride({ key, errors: res.validationErrors, warnings: res.warnings });
      } else if (res.conflict.code === "version_existente") {
        setPublishError({ key, text: t("systems.review.versionExists", { v: form.version }) });
      } else {
        setPublishError({ key, text: t("systems.review.publishFailed", { message: res.conflict.detail }) });
      }
    } catch (e) {
      setPublishError({ key, text: t("systems.review.publishFailed", { message: errorText(e) }) });
    } finally {
      setPublishing(false);
    }
  }

  const header = (
    <div className="flex flex-wrap items-start justify-between" style={{ gap: 16 }}>
      <div style={{ minWidth: 0, flex: "1 1 360px" }}>
        <h1 style={{ fontSize: 20, fontWeight: 600, lineHeight: 1.3, color: "var(--ink-primary)", margin: 0 }}>
          {t("systems.review.title", { n: form.version })}
        </h1>
        <p style={{ fontSize: 14, color: "var(--ink-muted)", margin: "4px 0 0" }}>
          {form.origin
            ? t("systems.review.against", { base: `v${form.origin.version}`, date: formatDate(form.origin.publishedAt) })
            : t("systems.review.newSystem")}
        </p>
        <div className="flex flex-wrap items-center" style={{ gap: 8, marginTop: 12 }}>
          <label htmlFor={versionId} style={{ fontSize: 12, fontWeight: 600, color: "var(--ink-muted)" }}>
            {t("systems.review.versionLabel")}
          </label>
          <input
            id={versionId}
            value={form.version}
            onChange={(e) => onVersionChange(e.target.value)}
            disabled={publishing}
            spellCheck={false}
            autoComplete="off"
            className={FOCUS_RING}
            style={{
              height: 36,
              width: 140,
              padding: "0 10px",
              borderRadius: 10,
              border: "1px solid var(--sys-control-border)",
              background: "var(--surface-0)",
              color: "var(--ink-primary)",
              fontFamily: MONO,
              fontSize: 13,
            }}
          />
          {result && result.next_version !== form.version ? (
            <button
              type="button"
              onClick={() => onVersionChange(result.next_version)}
              disabled={publishing}
              className={FOCUS_RING}
              style={{
                border: "none",
                background: "transparent",
                color: "var(--sys-link)",
                fontSize: 12,
                fontFamily: MONO,
                cursor: "pointer",
                padding: "4px 6px",
                borderRadius: 6,
              }}
            >
              {t("systems.review.versionSuggested", { v: result.next_version })}
            </button>
          ) : null}
        </div>
      </div>
      <div className="flex flex-col items-end" style={{ gap: 6 }}>
        <div className="flex items-center" style={{ gap: 8 }}>
          <SysButton variant="secondary" disabled={publishing} onClick={() => onSelectStep(1)}>
            {t("systems.review.edit")}
          </SysButton>
          <SysButton
            variant="primary"
            icon={Upload}
            loading={publishing}
            disabled={blocked}
            aria-describedby={blockedHint ? hintId : undefined}
            onClick={() => void publish()}
          >
            {publishing ? t("systems.review.publishing") : t("systems.review.publish", { n: form.version })}
          </SysButton>
        </div>
        {blockedHint ? (
          <span id={hintId} style={{ fontSize: 12, color: errorCount > 0 ? TONES.error.text : "var(--ink-muted)" }}>
            {blockedHint}
          </span>
        ) : null}
      </div>
    </div>
  );

  const footer = <Notice tone="info">{t("agent.systemEdit.notApproval")}</Notice>;

  let body: ReactNode;
  if (!validation) {
    body = (
      <>
        <Skeleton className="w-full" style={{ height: 160, borderRadius: 16 }} />
        <Skeleton className="w-full" style={{ height: 220, borderRadius: 16 }} />
      </>
    );
  } else {
    body = (
      <>
        {publishError && publishError.key === reqKey ? <Notice tone="err">{publishError.text}</Notice> : null}
        {validation.error && !validating ? (
          <Notice tone="err">
            <span className="flex flex-wrap items-center" style={{ gap: 12 }}>
              <span>{t("systems.review.validateFailed", { message: validation.error })}</span>
              <SysButton variant="secondary" size="compact" onClick={() => setReloadTick((n) => n + 1)}>
                {t("systems.common.retry")}
              </SysButton>
            </span>
          </Notice>
        ) : null}
        {findings ? (
          <FindingsCard
            findings={findings}
            form={form}
            onGoToField={onGoToField}
            sectionLabel={sectionLabel}
          />
        ) : null}
        {form.origin ? (
          <SysCard>
            <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0, color: "var(--ink-primary)" }}>
              {t("systems.review.changes", { base: `v${form.origin.version}` })}
            </h2>
            <p style={{ fontSize: 12, color: "var(--ink-muted)", margin: "4px 0 16px" }}>{t("systems.review.changesHint")}</p>
            {diffRows ? (
              <div className="flex flex-col" style={{ gap: 20 }}>
                {diffRows.map((rows) => (
                  <DiffBlock key={rows.section} rows={rows} />
                ))}
              </div>
            ) : result ? (
              <Notice tone="info">{t("systems.review.diffUnavailable")}</Notice>
            ) : null}
          </SysCard>
        ) : (
          <SysCard>
            <h2 style={{ fontSize: 16, fontWeight: 600, margin: "0 0 12px", color: "var(--ink-primary)" }}>
              {t("systems.review.summary")}
            </h2>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
              <li style={{ fontSize: 14 }}>{t("systems.review.countTree", { n: form.tree.length })}</li>
              {is20 && <SectionCount label={t("systems.sections.mission")} n={missionCount} />}
              {is20 && <SectionCount label={t("systems.sections.stakeholders")} n={form.stakeholders.length} />}
              <li style={{ fontSize: 14 }}>{t("systems.review.countNeeds", { n: form.needs.length })}</li>
              {is20 && <SectionCount label={t("systems.sections.moes")} n={form.moes.length} />}
              {is20 && <SectionCount label={t("systems.sections.scenarios")} n={form.scenarios.length} />}
              <li style={{ fontSize: 14 }}>{t("systems.review.countRequirements", { n: form.requirements.length })}</li>
              {is20 && <SectionCount label={t("systems.sections.functions")} n={form.functions.length} />}
              {is20 && <SectionCount label={t("systems.sections.logical_elements")} n={form.logical_elements.length} />}
              {is20 && <SectionCount label={t("systems.sections.allocations_arch")} n={form.allocations_arch.length} />}
              <li style={{ fontSize: 14 }}>{t("systems.review.countInterfaces", { n: form.interfaces.length })}</li>
              <li style={{ fontSize: 14 }}>{t("systems.review.countBudgets", { n: form.budgets.length })}</li>
              <li style={{ fontSize: 14 }}>{t("systems.review.countVerifications", { n: form.verifications.length })}</li>
              {is20 && <SectionCount label={t("systems.sections.validations")} n={form.validations.length} />}
              <li style={{ fontSize: 14 }}>{t("systems.review.countDecisions", { n: form.decisions.length })}</li>
            </ul>
          </SysCard>
        )}
      </>
    );
  }

  return (
    <AuthoringFrame
      crumb={{ system: form.origin ? form.general.nombre || form.registryName : null, version: form.version }}
      steps={steps}
      activeStep={REVIEW_STEP}
      onSelectStep={onSelectStep}
      header={header}
      footer={footer}
    >
      {body}
    </AuthoringFrame>
  );
}

/** Línea «Sección · n» del resumen (el mismo formato que `systems.review.count*`). */
function SectionCount({ label, n }: { label: string; n: number }) {
  return (
    <li style={{ fontSize: 14 }}>
      {label} · {n}
    </li>
  );
}

// ── Tarjeta de validación ────────────────────────────────────────────────────

function FindingsCard({
  findings,
  form,
  onGoToField,
  sectionLabel,
}: {
  findings: { errors: Finding[]; warnings: Finding[] };
  form: SystemForm;
  onGoToField: (loc: FieldLocation) => void;
  sectionLabel: (loc: FieldLocation) => string;
}) {
  const t = useT();
  const nErr = findings.errors.length;
  const nWarn = findings.warnings.length;
  return (
    <SysCard>
      <div className="flex flex-wrap items-center" style={{ gap: 8, marginBottom: nErr + nWarn > 0 ? 12 : 0 }}>
        <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0, color: "var(--ink-primary)", marginRight: 8 }}>
          {t("systems.review.validation")}
        </h2>
        {nErr > 0 ? <StatusChip tone="error" icon={CircleX} label={t("systems.review.errorsChip", { n: nErr })} /> : null}
        {nWarn > 0 ? (
          <StatusChip tone="warning" icon={CircleAlert} label={t("systems.review.warningsChip", { n: nWarn })} />
        ) : null}
        {nErr + nWarn === 0 ? <StatusChip tone="success" icon={CircleCheck} label={t("systems.review.noFindings")} /> : null}
      </div>
      {nErr > 0 ? (
        <ul style={listStyle}>
          {findings.errors.map((f, i) => (
            <FindingRow key={`e${i}`} kind="error" finding={f} form={form} onGoToField={onGoToField} sectionLabel={sectionLabel} />
          ))}
        </ul>
      ) : null}
      {nWarn > 0 ? (
        <ul style={{ ...listStyle, marginTop: nErr > 0 ? 12 : 0 }}>
          {findings.warnings.map((f, i) => (
            <FindingRow key={`w${i}`} kind="warning" finding={f} form={form} onGoToField={onGoToField} sectionLabel={sectionLabel} />
          ))}
        </ul>
      ) : null}
    </SysCard>
  );
}

const listStyle: CSSProperties = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 };

function FindingRow({
  kind,
  finding,
  form,
  onGoToField,
  sectionLabel,
}: {
  kind: "error" | "warning";
  finding: Finding;
  form: SystemForm;
  onGoToField: (loc: FieldLocation) => void;
  sectionLabel: (loc: FieldLocation) => string;
}) {
  const t = useT();
  const loc = locateField(String(finding.campo ?? ""), form);
  const fieldText = loc ? [sectionLabel(loc), loc.label].filter(Boolean).join(" › ") : "";
  return (
    <li
      className="flex flex-wrap items-start"
      style={{
        gap: 10,
        padding: "8px 10px",
        borderRadius: 10,
        background: kind === "error" ? TONES.error.emphasis?.rowTint : "transparent",
      }}
    >
      {kind === "error" ? (
        <StatusChip tone="error" icon={CircleX} label={t("systems.review.kindError")} />
      ) : (
        <StatusChip tone="warning" icon={CircleAlert} label={t("systems.review.kindWarning")} />
      )}
      <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)", paddingTop: 4 }}>{finding.regla}</span>
      <span style={{ flex: "1 1 280px", minWidth: 0, fontSize: 14, color: "var(--ink-primary)", paddingTop: 2 }}>
        {finding.mensaje}
        {!loc && finding.campo ? (
          <span style={{ display: "block", fontFamily: MONO, fontSize: 12, color: "var(--ink-dim)" }}>{finding.campo}</span>
        ) : null}
      </span>
      {loc ? (
        <button
          type="button"
          onClick={() => onGoToField(loc)}
          className={FOCUS_RING}
          style={{
            border: "none",
            background: "transparent",
            color: "var(--sys-link)",
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
            padding: "4px 6px",
            borderRadius: 6,
            textAlign: "left",
          }}
        >
          {t("systems.review.goTo", { field: fieldText })}
        </button>
      ) : null}
    </li>
  );
}

// ── Cambios por sección ──────────────────────────────────────────────────────

const OP_VISUAL: Record<"added" | "modified" | "removed", { tone: Tone; icon: typeof Plus; label: string }> = {
  added: { tone: "info", icon: Plus, label: "systems.review.opAdded" },
  modified: { tone: "warning", icon: PenLine, label: "systems.review.opModified" },
  removed: { tone: "removed", icon: Minus, label: "systems.review.opRemoved" },
};

function DiffBlock({ rows }: { rows: DiffSectionRows }) {
  const t = useT();
  const parts: string[] = [];
  if (rows.added.length) parts.push(t("systems.review.countAdded", { n: rows.added.length }));
  if (rows.modified.length) parts.push(t("systems.review.countModified", { n: rows.modified.length }));
  if (rows.removed.length) parts.push(t("systems.review.countRemoved", { n: rows.removed.length }));
  const line = (op: "added" | "modified" | "removed", id: string, text: string, extra?: ReactNode) => {
    const v = OP_VISUAL[op];
    return (
      <li
        key={`${op}-${id}`}
        style={{ display: "grid", gridTemplateColumns: "112px 140px minmax(0, 1fr)", gap: 12, alignItems: "start" }}
      >
        <span>
          <StatusChip tone={v.tone} icon={v.icon} label={t(v.label)} />
        </span>
        <span style={{ fontFamily: MONO, fontSize: 12, paddingTop: 4, overflowWrap: "anywhere" }}>{id}</span>
        <span style={{ fontSize: 14, minWidth: 0 }}>
          {text}
          {extra}
        </span>
      </li>
    );
  };
  return (
    <section>
      <div className="flex flex-wrap items-baseline" style={{ gap: 8, marginBottom: 8 }}>
        <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0, color: "var(--ink-primary)" }}>{t(SECTION_LABEL[rows.section])}</h3>
        <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
          {parts.length ? parts.join(" · ") : t("systems.review.opNone")}
        </span>
      </div>
      {parts.length ? (
        <ul style={listStyle}>
          {rows.added.map((r) => line("added", r.id, r.text))}
          {rows.modified.map((r) =>
            line(
              "modified",
              r.id,
              r.text,
              <span style={{ display: "flex", flexDirection: "column", gap: 2, marginTop: r.text ? 4 : 0 }}>
                {r.changes.map((ch, i) => (
                  <span key={i} style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                    <span style={{ fontFamily: MONO }}>{ch.campo}</span>
                    {": "}
                    <span style={{ fontFamily: MONO }}>{formatValue(ch.antes)}</span>
                    {" → "}
                    <span style={{ fontFamily: MONO, color: "var(--ink-primary)" }}>{formatValue(ch.despues)}</span>
                    {ch.unidad ? ` ${ch.unidad}` : null}
                  </span>
                ))}
              </span>,
            ),
          )}
          {rows.removed.map((r) => line("removed", r.id, r.text))}
        </ul>
      ) : null}
    </section>
  );
}
