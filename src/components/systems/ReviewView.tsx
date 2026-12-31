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
//   · Fase 22 (Plan 22-14; D-451..D-454, T-22-32): con hojas sin modelo, `ExternalSignaturePanel`
//     enseña los grupos `(nodo, documento)` y la persona los confirma. La puerta es UNA fórmula,
//     `signaturesReady`, que sirve al botón y a la petición: el informe de la vista previa tiene que
//     responder a la `previewKey` actual y traer grupos, y todo grupo no `heredada` necesita una
//     confirmación con las mismas `grupo_sha256` y `evidencia_sha256`. Se envían exactamente esas.
//   · BE-CR-02 (D-464, Plan 22-23): la vista previa manda la versión que se publica (sólo si es semver)
//     y así usa las antecesoras de esa versión, las mismas de las que hereda `POST /publish`.
//   · Fase 25 (25-18; D-498, D-499, D-521): desde el borrador de una orden (`changeOrderId`) se publica con
//     `change_order_id` y la base efectiva de la orden (`form.origin.version`), con un recordatorio de que lo
//     publicado tiene que ser exactamente lo contrastado. Las negativas de la puerta (las 409 en `conflict`, y
//     `revision_sin_base`/`variante_origen_inexistente` en `validationErrors`) se explican con
//     `publishGateMessageKey` y el texto del servidor como nodo de texto (T-25-1803), con un enlace de vuelta a
//     la orden o, sin orden, a «Gestión técnica» para registrar una solicitud. Quien decide es el servidor.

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
import {
  inheritanceValueText,
  isSpec20,
  orderPublishBlockKey,
  publishGateMessageKey,
  type OrderPublishBlock,
} from "@/lib/systemsModel";
import type {
  CampaignInheritanceComponentDiff,
  CampaignInheritanceComponentRow,
  CampaignInheritanceMissingDatum,
  CampaignInheritancePreview,
  ExternalSignatureConfirm,
  ExternalSignatureGroupPreview,
  Finding,
  PublishSuccess,
  SystemSpecJson,
  ValidateResponse,
} from "@/lib/systemsTypes";
import { AuthoringFrame, type AuthoringStep } from "./AuthoringFrame";
import { ExternalSignaturePanel, confirmationMatches, type SignaturePreviewReport } from "./ExternalSignaturePanel";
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
  // 2.0, fase 22
  ports: "systems.sections.ports",
  external_components: "systems.sections.external_components",
  integration_steps: "systems.sections.integration_steps",
  // 2.0, fase 23
  modes: "systems.sections.modes",
  mode_transitions: "systems.sections.mode_transitions",
  // 2.0, fase 24
  relations: "systems.sections.relations",
  hook_contracts: "systems.sections.hook_contracts",
  // 2.0, fase 25 (25-20): paso «Gestión»
  work_packages: "systems.sections.work_packages",
  measures: "systems.sections.measures",
  variants: "systems.sections.variants",
  // 2.0, fase 26 (26-13): paso «Ciclo de vida y acuerdos»
  lifecycle: "systems.sections.lifecycle",
  as_built: "systems.sections.as_built",
  delivery_items: "systems.sections.delivery_items",
  incidents: "systems.sections.incidents",
  maintenance_tasks: "systems.sections.maintenance_tasks",
  disposal_tasks: "systems.sections.disposal_tasks",
  supplier_specs: "systems.sections.supplier_specs",
};

type Validation = { key: string; result: ValidateResponse | null; error: string | null };
type KeyedFindings = { key: string; errors: Finding[]; warnings: Finding[] };
type KeyedMessage = { key: string; text: string };
/** Negativa de la puerta de orden de cambio: la regla (con clave `systems.publishGate.*`) y el texto del servidor. */
type KeyedGate = { key: string; regla: string; messageKey: string; detail: string };

export interface ReviewViewProps {
  form: SystemForm;
  /** Spec de la versión copiada (para el texto de las filas eliminadas); `null` en un sistema nuevo. */
  baseSpec: SystemSpecJson | null;
  onVersionChange: (version: string) => void;
  onSelectStep: (step: FormStep) => void;
  onGoToField: (loc: FieldLocation) => void;
  onPublished: (data: PublishSuccess) => void;
  /**
   * Clave del borrador local que se borra al publicar; por defecto `formDraftKey(form)`. El modo
   * `draft-new` de `AuthoringView` guarda bajo `draftKey(name, null)`, que no es la de un formulario sin
   * origen (siempre la de un sistema nuevo sin nombre).
   */
  draftStorageKey?: string;
  /**
   * Orden de cambio bajo la que se publica (modo `order` de `AuthoringView`, D-498, D-499): viaja como
   * `change_order_id` junto a `base_version = form.origin.version` (la base efectiva de la orden).
   */
  changeOrderId?: string | null;
  /**
   * Abre «Gestión técnica» de la base: con `crId`, de vuelta en esa orden; con `null`, para registrar una
   * solicitud (D-521). Sin él, las negativas de la puerta se explican sin enlace.
   */
  onOpenManagement?: (crId: string | null) => void;
  /**
   * D-531 (FE-WR-01): motivo por el que la publicación bajo la orden acabaría en un 409 de P4b (sin borrador
   * guardado, borrador sobre otra base, cambios sin guardar o contraste obsoleto), calculado por
   * `authoringOrderPublishBlock` en `AuthoringView`. Con motivo y `changeOrderId`, «Publicar» queda
   * deshabilitado y la revisión dice por qué y enlaza a la orden. Sin `changeOrderId` no tiene efecto.
   */
  orderPublishBlock?: OrderPublishBlock | null;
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

export function ReviewView({
  form,
  baseSpec,
  onVersionChange,
  onSelectStep,
  onGoToField,
  onPublished,
  draftStorageKey,
  changeOrderId = null,
  onOpenManagement,
  orderPublishBlock = null,
}: ReviewViewProps) {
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
  const [gateError, setGateError] = useState<KeyedGate | null>(null);
  const [publishing, setPublishing] = useState(false);

  // Firma por grupo de las hojas sin modelo (D-451..D-454): informe con clave, reintentos,
  // confirmaciones congeladas y el aviso de un rechazo de firma al publicar.
  const [signaturePreview, setSignaturePreview] = useState<SignaturePreviewReport | null>(null);
  const [signatureRetry, setSignatureRetry] = useState(0);
  const [confirmations, setConfirmations] = useState<Record<string, ExternalSignatureConfirm>>({});
  const [signatureNotice, setSignatureNotice] = useState<"incomplete" | "stale" | null>(null);
  const baseVersion = form.origin?.version ?? null;
  // Versión destino de la vista previa: sólo un semver completo; mientras se escribe se omite.
  const trimmedVersion = form.version.trim();
  const targetVersion = /^\d+\.\d+\.\d+$/.test(trimmedVersion) ? trimmedVersion : null;
  const externalComponents = request.spec.external_components;
  const previewKey = useMemo(
    () => JSON.stringify([form.registryName, baseVersion, targetVersion, externalComponents ?? [], signatureRetry]),
    [form.registryName, baseVersion, targetVersion, externalComponents, signatureRetry],
  );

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

  // Puerta de firmas (T-22-32), una sola fórmula para el botón y para la petición:
  //   freshGroups = grupos del informe que responde a la clave actual (null: cargando o fallido);
  //   un grupo está firmado si es `heredada` o su confirmación tiene sus mismas dos huellas;
  //   signaturesReady = sin hojas sin modelo, o grupos frescos y ninguno sin firmar.
  const needsSignatures = is20 && (externalComponents?.length ?? 0) > 0;
  const freshGroups: ExternalSignatureGroupPreview[] | null =
    signaturePreview?.key === previewKey ? signaturePreview.groups : null;
  const unsigned = freshGroups
    ? freshGroups.filter((g) => g.estado !== "heredada" && !confirmationMatches(g, confirmations[g.group_id]))
    : null;
  const signaturesReady = !needsSignatures || (unsigned !== null && unsigned.length === 0);

  // D-531: bajo una orden, el motivo de `orderPublishBlock` deshabilita «Publicar» (fuera de una orden, nada).
  const orderBlocked = changeOrderId !== null && orderPublishBlock !== null;
  const blocked = publishing || validating || !findings || errorCount > 0 || !signaturesReady || orderBlocked;
  const blockedHint =
    errorCount > 0
      ? t("systems.review.blockedHint", { n: errorCount })
      : validating && !publishing
        ? t("systems.common.loading")
        : needsSignatures && unsigned !== null && unsigned.length > 0
          ? t("systems.review.unsignedGroups", { n: unsigned.length })
          : needsSignatures && freshGroups === null && !publishing
            ? t(signaturePreview?.key === previewKey ? "systems.external.previewFailed" : "systems.external.previewLoading")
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
    // Defensa en profundidad (D-531): bajo una orden con motivo de bloqueo no se envía nada.
    if (blocked || orderBlocked) return;
    const key = reqKey;
    setPublishing(true);
    setPublishError(null);
    setGateError(null);
    setSignatureNotice(null);
    // Exactamente las confirmaciones de los grupos frescos no heredados (nunca `Object.values`, que
    // arrastraría grupos que ya no existen o cuyas huellas cambiaron).
    const externalSignatures: ExternalSignatureConfirm[] = (freshGroups ?? []).flatMap((g) => {
      const c = confirmations[g.group_id];
      return g.estado !== "heredada" && confirmationMatches(g, c) && c ? [c] : [];
    });
    try {
      // Bajo una orden: `change_order_id` y la base efectiva de la orden (D-498, D-499); sin orden, como siempre.
      const res = await publishSystem(request, { externalSignatures, baseVersion, changeOrderId });
      if ("ok" in res) {
        const diff = result?.diff ?? null;
        // El espejo Django es best-effort (D-235): el registro en disco ya tiene la versión, así que
        // se lanza sin esperarlo (WR-05); un Django lento o colgado no deja el botón en «publicando».
        void mirrorSystemAfterPublish(res.data, {
          origen: form.origin ? { version: form.origin.version, sha256: form.origin.sha256 } : null,
          cambios: diff ? diff.resumen.added + diff.resumen.removed + diff.resumen.modified : null,
        }).catch(() => undefined);
        try {
          window.localStorage.removeItem(draftStorageKey ?? formDraftKey(form));
        } catch {
          // Sin localStorage (modo privado o cuota): no hay borrador que borrar.
        }
        toast.success(t("systems.review.published", { n: res.data.version }));
        onPublished(res.data);
      } else if ("validationErrors" in res) {
        // Falta la firma de algún grupo: aviso propio junto al panel y vista previa de nuevo. El hallazgo
        // no entra en la sustitución de la validación: dejaría «Publicar» bloqueado con este `reqKey`
        // aunque la persona firme después; de esa puerta se encarga `signaturesReady`.
        const incomplete = res.validationErrors.some((f) => f.regla === "firma_externa_incompleta");
        setOverride({
          key,
          errors: res.validationErrors.filter((f) => f.regla !== "firma_externa_incompleta"),
          warnings: res.warnings,
        });
        if (incomplete) {
          setSignatureNotice("incomplete");
          setSignatureRetry((n) => n + 1);
        }
        // `revision_sin_base` y `variante_origen_inexistente` (422) también se explican como negativa de la
        // puerta, además de quedar entre los hallazgos.
        const gate = res.validationErrors.find((f) => publishGateMessageKey(f.regla) !== null);
        const gateKey = gate ? publishGateMessageKey(gate.regla) : null;
        if (gate && gateKey) setGateError({ key, regla: gate.regla, messageKey: gateKey, detail: gate.mensaje });
      } else if (publishGateMessageKey(res.conflict.regla ?? res.conflict.code) !== null) {
        // Las cinco 409 de la puerta (P4b): mensaje traducido + texto del servidor + enlace a la orden.
        const regla = res.conflict.regla ?? res.conflict.code;
        setGateError({ key, regla, messageKey: publishGateMessageKey(regla) ?? "", detail: res.conflict.detail });
      } else if (res.conflict.code === "firma_externa_obsoleta") {
        // Un grupo cambió tras confirmarlo: fuera las confirmaciones y vista previa de nuevo. No es el
        // fallo genérico de publicación.
        setSignatureNotice("stale");
        setConfirmations({});
        setSignatureRetry((n) => n + 1);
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

  // Firma por grupo de las hojas sin modelo, con su aviso de rechazo justo encima (D-451..D-454).
  const signatureSection = needsSignatures ? (
    <>
      {signatureNotice ? (
        <div role="alert">
          <Notice tone={signatureNotice === "stale" ? "warn" : "err"}>
            {signatureNotice === "stale"
              ? t("systems.review.externalSignatureStale")
              : t("systems.review.externalSignatureIncomplete")}
          </Notice>
        </div>
      ) : null}
      <ExternalSignaturePanel
        systemName={form.registryName}
        baseVersion={baseVersion}
        targetVersion={targetVersion}
        spec={request.spec}
        previewKey={previewKey}
        preview={signaturePreview}
        onGroupsChange={setSignaturePreview}
        onRetry={() => {
          // Vista previa de nuevo y también la validación: tras subir la copia que faltaba, un 422
          // `blob_externo_inexistente` sustituido con este `reqKey` dejaría «Publicar» bloqueado.
          setSignatureRetry((n) => n + 1);
          setReloadTick((n) => n + 1);
        }}
        confirmations={confirmations}
        onConfirmChange={setConfirmations}
      />
    </>
  ) : null;

  // Bajo una orden (D-499): lo que se publica tiene que ser exactamente el candidato contrastado.
  // D-531 (FE-WR-01): si la publicación no puede salir todavía, en lugar del recordatorio se dice por qué
  // y se enlaza de vuelta a la orden en «Gestión técnica».
  const orderReminder =
    changeOrderId !== null && orderPublishBlock !== null ? (
      <Notice tone="warn">
        <span className="flex flex-col" style={{ gap: 8 }}>
          <span>{t(orderPublishBlockKey(orderPublishBlock), { id: changeOrderId })}</span>
          {onOpenManagement ? (
            <span>
              <SysButton variant="secondary" size="compact" onClick={() => onOpenManagement(changeOrderId)}>
                {t("systems.changes.orderDraft.backToOrder", { id: changeOrderId })}
              </SysButton>
            </span>
          ) : null}
        </span>
      </Notice>
    ) : changeOrderId && form.origin ? (
      <Notice tone="info">
        {t("systems.changes.orderDraft.reviewReminder", { id: changeOrderId, v: form.origin.version })}
      </Notice>
    ) : null;

  // Negativa de la puerta (D-498, D-499, D-521): mensaje traducido, texto del servidor como nodo de texto y
  // enlace de vuelta a la orden o, sin orden, a «Gestión técnica» para registrar una solicitud.
  const gateNotice =
    gateError && gateError.key === reqKey ? (
      <div role="alert">
        <Notice tone="err">
          <span className="flex flex-col" style={{ gap: 8 }}>
            <span>{t(gateError.messageKey)}</span>
            {gateError.detail ? (
              <span style={{ fontSize: 12 }}>{t("systems.changes.orderDraft.gateDetail", { message: gateError.detail })}</span>
            ) : null}
            {onOpenManagement ? (
              <span>
                <SysButton
                  variant="secondary"
                  size="compact"
                  onClick={() => onOpenManagement(changeOrderId)}
                >
                  {changeOrderId
                    ? t("systems.changes.orderDraft.backToOrder", { id: changeOrderId })
                    : gateError.regla === "requiere_orden_de_cambio"
                      ? t("systems.changes.orderDraft.fileRequest")
                      : t("systems.changes.orderDraft.openManagement")}
                </SysButton>
              </span>
            ) : null}
          </span>
        </Notice>
      </div>
    ) : null;

  let body: ReactNode;
  if (!validation) {
    body = (
      <>
        {orderReminder}
        <Skeleton className="w-full" style={{ height: 160, borderRadius: 16 }} />
        {signatureSection}
        <Skeleton className="w-full" style={{ height: 220, borderRadius: 16 }} />
      </>
    );
  } else {
    body = (
      <>
        {orderReminder}
        {gateNotice}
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
        {signatureSection}
        {form.origin && result?.herencia_campana ? (
          <CampaignInheritanceCard preview={result.herencia_campana} base={`v${form.origin.version}`} />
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

// ── Herencia de campaña (D-439..D-442) ───────────────────────────────────────
//
// `herencia_campana` de `POST /validate`: si la campaña de la versión copiada puede reutilizarse sin
// volver a ejecutarla. Si no procede (D-441) se lista cada diferencia «componente · etiqueta · antes →
// después» y cada dato ausente con su componente; si procede (D-442), la campaña de origen,
// verificados/total y la comparación desplegable por componente. Los valores llegan crudos (`unknown`)
// y se pintan con `inheritanceValueText` como texto de React (T-21-25).

function listOf<T>(v: T[] | null | undefined): T[] {
  return Array.isArray(v) ? v : [];
}

const cellStyle: CSSProperties = {
  padding: "4px 8px",
  fontSize: 12,
  textAlign: "left",
  verticalAlign: "top",
  borderTop: "1px solid var(--sys-divider)",
  overflowWrap: "anywhere",
};
const headStyle: CSSProperties = { ...cellStyle, fontWeight: 600, color: "var(--ink-muted)", borderTop: "none" };

function CampaignInheritanceCard({ preview, base }: { preview: CampaignInheritancePreview; base: string }) {
  const t = useT();
  const k = (key: string, vars?: Record<string, string | number>) => t(`systems.review.inheritance.${key}`, vars);
  const componentes = listOf(preview.componentes);
  const bloqueos = listOf(preview.bloqueos);
  const diffs = componentes.flatMap((c) => listOf(c.diferencias));
  const missing = componentes.flatMap((c) => listOf(c.datos_ausentes));
  const origin = preview.campana_origen;
  const procede = preview.procede === true;

  const diffText = (d: CampaignInheritanceComponentDiff) => {
    const vars = {
      component: d.componente || d.node_id,
      field: d.etiqueta || d.campo,
      before: inheritanceValueText(d.antes),
      after: inheritanceValueText(d.despues),
    };
    return d.unidad ? k("differenceUnit", { ...vars, unit: d.unidad }) : k("difference", vars);
  };
  const missingText = (m: CampaignInheritanceMissingDatum) =>
    k("missing", { component: m.componente || m.node_id, datum: m.dato, reason: m.motivo });

  return (
    <SysCard>
      <div className="flex flex-wrap items-center" style={{ gap: 8 }}>
        <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0, color: "var(--ink-primary)", marginRight: 8 }}>{k("title")}</h2>
        {procede ? (
          <StatusChip tone="success" icon={CircleCheck} label={k("inheritable")} />
        ) : (
          <StatusChip tone="warning" icon={CircleAlert} label={k("newCampaign")} />
        )}
      </div>
      <p style={{ fontSize: 12, color: "var(--ink-muted)", margin: "4px 0 12px" }}>{k("hint", { base })}</p>

      <div className="flex flex-col" style={{ gap: 12 }}>
        <div style={{ fontSize: 14, display: "flex", flexDirection: "column", gap: 2 }}>
          {origin ? (
            <>
              <span>{k("origin", { id: origin.campaign_id })}</span>
              {origin.baseline ? (
                <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                  {k("originBaseline", { ref: `${origin.baseline.name}@${origin.baseline.version}` })}
                </span>
              ) : null}
            </>
          ) : (
            <span style={{ color: "var(--ink-muted)" }}>{k("noOrigin")}</span>
          )}
          {procede ? (
            <span>{k("verified", { n: preview.verificados, total: preview.total_componentes })}</span>
          ) : null}
        </div>

        {procede ? <Notice tone="info">{k("g2Note")}</Notice> : null}

        {!procede && bloqueos.length > 0 ? (
          <section>
            <h3 style={inhHeading}>{k("blockersTitle")}</h3>
            <ul style={{ ...listStyle, gap: 4 }}>
              {bloqueos.map((b, i) => (
                <li key={i} style={{ fontSize: 14 }}>
                  {b.campo || b.regla ? (
                    <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)" }}>
                      {[b.campo, b.regla].filter(Boolean).join(" · ")}
                      {" — "}
                    </span>
                  ) : null}
                  {b.mensaje}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {!procede && diffs.length > 0 ? (
          <section>
            <h3 style={inhHeading}>{k("differencesTitle")}</h3>
            <ul style={{ ...listStyle, gap: 4 }}>
              {diffs.map((d, i) => (
                <li key={i} style={{ fontSize: 14, overflowWrap: "anywhere" }}>
                  {diffText(d)}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {!procede && missing.length > 0 ? (
          <section>
            <h3 style={inhHeading}>{k("missingTitle")}</h3>
            <ul style={{ ...listStyle, gap: 4 }}>
              {missing.map((m, i) => (
                <li key={i} style={{ fontSize: 14, overflowWrap: "anywhere" }}>
                  {missingText(m)}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {procede ? (
          componentes.length === 0 ? (
            <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>{k("noComponents")}</span>
          ) : (
            <div className="flex flex-col" style={{ gap: 8 }}>
              {componentes.map((c, i) => (
                <InheritanceComponentDetails key={`${c.node_id}-${i}`} row={c} />
              ))}
            </div>
          )
        ) : null}
      </div>
    </SysCard>
  );
}

const inhHeading: CSSProperties = { fontSize: 14, fontWeight: 600, margin: "0 0 6px", color: "var(--ink-primary)" };

/** Comparación desplegable de un componente: entradas de cálculo y requisitos efectivos (D-442). */
function InheritanceComponentDetails({ row }: { row: CampaignInheritanceComponentRow }) {
  const t = useT();
  const k = (key: string) => t(`systems.review.inheritance.${key}`);
  const [open, setOpen] = useState(false);
  const entradas = listOf(row.entradas);
  const requisitos = listOf(row.requisitos);
  const sameChip = (igual: boolean) =>
    igual ? (
      <StatusChip tone="success" icon={CircleCheck} label={k("same")} />
    ) : (
      <StatusChip tone="warning" icon={CircleAlert} label={k("differs")} />
    );
  return (
    <details
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      style={{ border: "1px solid var(--sys-divider)", borderRadius: 10, padding: "8px 12px" }}
    >
      <summary className={FOCUS_RING} style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 14, fontWeight: 600 }}>{row.nombre || row.node_id}</span>
        <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)" }}>{row.node_id}</span>
        {row.coincide ? (
          <StatusChip tone="success" icon={CircleCheck} label={k("componentMatches")} />
        ) : (
          <StatusChip tone="warning" icon={CircleAlert} label={k("componentDiffers")} />
        )}
        <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>{open ? k("hideInputs") : k("showInputs")}</span>
      </summary>
      <div className="flex flex-col" style={{ gap: 12, marginTop: 8 }}>
        <section>
          <h4 style={{ ...inhHeading, fontSize: 12 }}>{k("inputsTitle")}</h4>
          {entradas.length === 0 ? (
            <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>{k("noInputs")}</span>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={headStyle}>{k("colField")}</th>
                  <th style={headStyle}>{k("colBefore")}</th>
                  <th style={headStyle}>{k("colAfter")}</th>
                  <th style={headStyle}>{k("colUnit")}</th>
                  <th style={headStyle} aria-label={k("same")} />
                </tr>
              </thead>
              <tbody>
                {entradas.map((e, i) => (
                  <tr key={i}>
                    <td style={cellStyle}>
                      {e.etiqueta || e.campo}
                      {e.etiqueta && e.campo ? (
                        <span style={{ fontFamily: MONO, color: "var(--ink-muted)" }}> · {e.campo}</span>
                      ) : null}
                    </td>
                    <td style={{ ...cellStyle, fontFamily: MONO }}>{inheritanceValueText(e.antes)}</td>
                    <td style={{ ...cellStyle, fontFamily: MONO }}>{inheritanceValueText(e.despues)}</td>
                    <td style={{ ...cellStyle, fontFamily: MONO }}>{e.unidad ?? "—"}</td>
                    <td style={cellStyle}>{sameChip(e.igual === true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        {requisitos.length > 0 ? (
          <section>
            <h4 style={{ ...inhHeading, fontSize: 12 }}>{k("requirementsTitle")}</h4>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={headStyle}>{k("colRequirement")}</th>
                  <th style={headStyle}>{k("colBefore")}</th>
                  <th style={headStyle}>{k("colAfter")}</th>
                  <th style={headStyle}>{k("colUnit")}</th>
                  <th style={headStyle} aria-label={k("same")} />
                </tr>
              </thead>
              <tbody>
                {requisitos.map((r, i) => (
                  <tr key={i}>
                    <td style={cellStyle}>
                      <span style={{ fontFamily: MONO }}>{r.id}</span>
                      {r.etiqueta ? <span> · {r.etiqueta}</span> : null}
                    </td>
                    <td style={{ ...cellStyle, fontFamily: MONO }}>{r.antes ?? "—"}</td>
                    <td style={{ ...cellStyle, fontFamily: MONO }}>{r.despues ?? "—"}</td>
                    <td style={{ ...cellStyle, fontFamily: MONO }}>{r.unidad ?? "—"}</td>
                    <td style={cellStyle}>{sameChip(r.igual === true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}
      </div>
    </details>
  );
}
