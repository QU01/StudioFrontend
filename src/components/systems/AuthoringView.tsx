"use client";

// AuthoringView (17-12; UI-SPEC §S2; D-333, D-334, D-335) — formulario de autoría por secciones.
//
//   · Dos puntos de partida (D-334): `{ kind: "new" }` abre el formulario vacío (versión «1.0.0») y
//     `{ kind: "copy", name, version }` lo precarga con esa versión publicada y guarda su referencia
//     exacta (versión, sha256 y fecha) para la revisión. La versión propuesta de una copia es la
//     patch + 1 de la versión más alta del sistema, retiradas incluidas; se cambia en la revisión.
//   · Toda publicación sale en 2.0 (D-394, D-411): la copia de una baseline 1.0 o 1.1 la convierte el
//     servidor en cadena (`POST /migrate` con `target_version: "2.0"`, que no inventa contenido) y un
//     aviso con el esquema de origen lo dice; la referencia de origen sigue siendo la copiada. Si la
//     conversión falla no hay formulario: error con «Reintentar», y el borrador guardado no se toca.
//   · Borrador local (T-17-44, T-17-46): se guarda con 500 ms de espera tras el último cambio bajo
//     `draftKey(null, null)` (sistema nuevo) o `draftKey(name, versiónOrigen)` (copia), igual que
//     `formDraftKey` de 17-11, que lo borra al publicar. Si al entrar hay un borrador válido se ofrece
//     continuarlo o empezar de nuevo. Si `localStorage` falla, el formulario sigue en memoria.
//   · Stepper único de 13 pasos (20-UI-SPEC §S2′, [C-8]; fase 21): 1 árbol y datos generales, 2 misión
//     e interesados (dos tarjetas), 3 necesidades, 4 MoE, 5 escenarios ConOps, 6 requisitos,
//     7 arquitectura funcional y lógica (diagrama y matriz editables), 8 interfaces, 9 presupuestos,
//     10 casos de verificación, 11 casos de validación, 12 decisiones. «Guardar y revisar» lleva al primer error de
//     forma (y lo enfoca) o a la revisión. Paso 13 (`REVIEW_STEP`): `ReviewView` con el formulario.
//   · «Ir al campo»: cambia de paso, enfoca el control, lo desplaza a la vista y lo resalta 2 s con
//     el anillo electric (sin transición con `prefers-reduced-motion`). El efecto sólo toca el DOM.
//   · Salir con cambios pide confirmar el descarte.

import { useEffect, useMemo, useState, type ReactNode } from "react";

import { Notice } from "@/components/phy/ui";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { compareSemver } from "@/lib/domainModels";
import { useT } from "@/lib/i18n";
import { getSystemVersion, getSystemsCatalog, migrateSpec } from "@/lib/systems";
import {
  FORM_STEPS,
  GENERAL_ROW,
  REVIEW_STEP,
  SECTION_STEP,
  draftKey,
  emptyForm,
  fieldDomId,
  formFromSpec,
  parseDraft,
  preservedFields,
  serializeDraft,
  shapeErrors,
  type FieldLocation,
  type FormSection,
  type FormStep,
  type SystemForm,
} from "@/lib/systemsForm";
import { isSpec20 } from "@/lib/systemsModel";
import type { PublishSuccess, SystemSpecJson } from "@/lib/systemsTypes";
import { AuthoringFrame, type AuthoringStep } from "./AuthoringFrame";
import { FormArchitectureSection } from "./FormArchitectureSection";
import { FormBudgetsSection } from "./FormBudgetsSection";
import { FormDecisionsSection } from "./FormDecisionsSection";
import { FormInterfacesSection } from "./FormInterfacesSection";
import { FormMissionSection } from "./FormMissionSection";
import { FormMoesSection } from "./FormMoesSection";
import { FormNeedsSection } from "./FormNeedsSection";
import { FormRequirementsSection } from "./FormRequirementsSection";
import { FormScenariosSection } from "./FormScenariosSection";
import { FormStakeholdersSection } from "./FormStakeholdersSection";
import { FormTreeSection } from "./FormTreeSection";
import { FormValidationsSection } from "./FormValidationsSection";
import { FormVerificationsSection } from "./FormVerificationsSection";
import type { FieldErrors } from "./FormFields";
import { ReviewView } from "./ReviewView";
import { SysButton, SysCard } from "./ui";

export type AuthoringMode = { kind: "new" } | { kind: "copy"; name: string; version: string };

const DRAFT_SAVE_MS = 500;
const HIGHLIGHT_MS = 2000;
const ALL_STEPS: FormStep[] = [...FORM_STEPS];
const VERSION_DOM_ID = fieldDomId("general", GENERAL_ROW, "version");

type Ready = {
  phase: "ready";
  /** Formulario de partida (vacío o la versión copiada), para saber si hay cambios. */
  initial: SystemForm;
  form: SystemForm;
  baseSpec: SystemSpecJson | null;
  /**
   * Versión copiada (`v`) que el servidor ha convertido a 2.0 desde el esquema `from` (1.0 o 1.1);
   * `null` si ya era 2.0.
   */
  migratedFrom: { v: string; from: string } | null;
  /** Borrador encontrado al entrar, pendiente de «Continuar» o «Empezar de nuevo». */
  pendingDraft: SystemForm | null;
};
type State =
  | { phase: "loading" }
  /** `migrateError`: el motivo de que no se pudiera convertir a 2.0; `null` si no se pudo abrir. */
  | { phase: "error"; migrateError: string | null }
  | Ready;

function storageKey(mode: AuthoringMode): string {
  return mode.kind === "new" ? draftKey(null, null) : draftKey(mode.name, mode.version);
}

function readDraft(key: string): SystemForm | null {
  try {
    const text = window.localStorage.getItem(key);
    return text ? parseDraft(text) : null;
  } catch {
    return null;
  }
}

function removeDraft(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Sin localStorage (modo privado o cuota): no hay borrador que borrar.
  }
}

function bumpPatch(v: string): string | null {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
  return m ? `${m[1]}.${m[2]}.${Number(m[3]) + 1}` : null;
}

/** Patch + 1 de la versión más alta conocida del sistema (retiradas incluidas). */
function nextVersion(origin: string, known: string[]): string {
  const semver = [origin, ...known].filter((v) => /^\d+\.\d+\.\d+$/.test(v.trim()));
  const highest = semver.sort(compareSemver).at(-1) ?? origin;
  return bumpPatch(highest) ?? bumpPatch(origin) ?? origin;
}

/** `sys-f-{sección}-…` de cualquier sección del stepper (las 1.1 y mission|stakeholders|moes|scenarios|validations). */
const SECTION_DOM_ID = new RegExp(`^sys-f-(${Object.keys(SECTION_STEP).join("|")})-`);

function stepOfDomId(id: string): FormStep {
  if (id === VERSION_DOM_ID) return REVIEW_STEP;
  const m = SECTION_DOM_ID.exec(id);
  return m ? SECTION_STEP[m[1] as FormSection] : 1;
}

function initialState(mode: AuthoringMode): State {
  if (mode.kind !== "new") return { phase: "loading" };
  const initial = emptyForm();
  const pendingDraft = typeof window === "undefined" ? null : readDraft(storageKey(mode));
  return { phase: "ready", initial, form: initial, baseSpec: null, migratedFrom: null, pendingDraft };
}

/**
 * Formulario precargado con la versión copiada, siempre en 2.0 (D-394, D-411). Una 1.0 o una 1.1 la
 * convierte el servidor en cadena (1.0 → 1.1 → 2.0) sin inventar contenido; si no puede, el
 * resultado es un error y nunca un formulario de un esquema anterior.
 */
async function loadCopy(name: string, version: string): Promise<State> {
  const [doc, catalog] = await Promise.all([
    getSystemVersion(name, version),
    getSystemsCatalog(true).catch(() => null),
  ]);
  if (!doc) return { phase: "error", migrateError: null };
  const migrate = !isSpec20(doc.spec);
  const fromVersion = doc.spec.sys_schema_version || "1.0";
  let spec = doc.spec;
  if (migrate) {
    try {
      spec = (await migrateSpec(doc.spec, "2.0")).spec;
    } catch (e) {
      return { phase: "error", migrateError: e instanceof Error ? e.message : String(e) };
    }
    if (!isSpec20(spec)) {
      return { phase: "error", migrateError: `sys_schema_version = ${spec?.sys_schema_version ?? "null"}` };
    }
  }
  const versions = catalog?.find((s) => s.name === name)?.versiones ?? [];
  const publishedAt = versions.find((v) => v.version === version)?.published_at ?? null;
  const initial = formFromSpec(
    spec,
    { version, sha256: doc.sha256, publishedAt },
    name,
    nextVersion(version, versions.map((v) => v.version)),
  );
  return {
    phase: "ready",
    initial,
    form: initial,
    baseSpec: doc.spec,
    migratedFrom: migrate ? { v: version, from: fromVersion } : null,
    pendingDraft: readDraft(draftKey(name, version)),
  };
}

export function AuthoringView({
  mode,
  onExit,
  onPublished,
}: {
  mode: AuthoringMode;
  onExit: () => void;
  onPublished: (data: PublishSuccess) => void;
}) {
  const t = useT();
  const key = storageKey(mode);
  const [state, setState] = useState<State>(() => initialState(mode));
  const [reloadTick, setReloadTick] = useState(0);
  const [step, setStep] = useState<FormStep>(1);
  const [showErrors, setShowErrors] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [focusReq, setFocusReq] = useState<{ domId: string; n: number } | null>(null);

  // Copia: versión de origen exacta + catálogo con retiradas (para la versión propuesta).
  const copyName = mode.kind === "copy" ? mode.name : null;
  const copyVersion = mode.kind === "copy" ? mode.version : null;
  useEffect(() => {
    if (copyName === null || copyVersion === null) return;
    let alive = true;
    void loadCopy(copyName, copyVersion)
      .then((next) => {
        if (alive) setState(next);
      })
      .catch(() => {
        if (alive) setState({ phase: "error", migrateError: null });
      });
    return () => {
      alive = false;
    };
  }, [copyName, copyVersion, reloadTick]);

  const ready = state.phase === "ready" ? state : null;
  const form = ready?.form ?? null;
  const initialForm = ready?.initial ?? null;
  const initialText = useMemo(() => (initialForm ? serializeDraft(initialForm) : ""), [initialForm]);
  const formText = useMemo(() => (form ? serializeDraft(form) : ""), [form]);
  const dirty = form !== null && formText !== initialText;
  const pending = ready?.pendingDraft != null;

  // Borrador: guardado con espera; sin `setState` (sólo `localStorage`).
  useEffect(() => {
    if (!form || pending) return;
    const id = window.setTimeout(() => {
      try {
        if (dirty) window.localStorage.setItem(key, formText);
        else window.localStorage.removeItem(key);
      } catch {
        // Cuota llena o sin almacenamiento: el formulario sigue en memoria (T-17-46).
      }
    }, DRAFT_SAVE_MS);
    return () => window.clearTimeout(id);
  }, [form, formText, dirty, pending, key]);

  // «Ir al campo» y primer error: foco, desplazamiento y anillo 2 s. Sólo toca el DOM.
  useEffect(() => {
    if (!focusReq) return;
    let timer: number | undefined;
    let restore: (() => void) | undefined;
    const raf = window.requestAnimationFrame(() => {
      const el = document.getElementById(focusReq.domId);
      if (!el) return;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
      const prevShadow = el.style.boxShadow;
      const prevTransition = el.style.transition;
      el.style.transition = reduced ? "none" : "box-shadow 200ms ease-out";
      el.style.boxShadow = "0 0 0 3px var(--electric)";
      restore = () => {
        el.style.boxShadow = prevShadow;
        el.style.transition = prevTransition;
      };
      timer = window.setTimeout(() => {
        restore?.();
        restore = undefined;
      }, HIGHLIGHT_MS);
    });
    return () => {
      window.cancelAnimationFrame(raf);
      if (timer !== undefined) window.clearTimeout(timer);
      restore?.();
    };
  }, [focusReq]);

  const errors = useMemo<FieldErrors>(() => (form ? shapeErrors(form) : {}), [form]);
  const preserved = useMemo(() => (form ? preservedFields(form) : null), [form]);

  const update = (fn: (f: SystemForm) => SystemForm) =>
    setState((s) => (s.phase === "ready" ? { ...s, form: fn(s.form) } : s));

  const focusField = (domId: string) => setFocusReq((prev) => ({ domId, n: (prev?.n ?? 0) + 1 }));

  const goToField = (loc: FieldLocation) => {
    setStep(loc.step);
    if (loc.domId) focusField(loc.domId);
  };

  const saveAndReview = () => {
    if (!form) return;
    const first = Object.keys(shapeErrors(form))[0];
    if (first) {
      setShowErrors(true);
      setStep(stepOfDomId(first));
      focusField(first);
      return;
    }
    setStep(REVIEW_STEP);
  };

  const requestExit = () => {
    if (dirty) setDiscardOpen(true);
    else onExit();
  };

  const confirmDiscard = () => {
    removeDraft(key);
    setDiscardOpen(false);
    onExit();
  };

  const discardDialog = (
    <Dialog open={discardOpen} onOpenChange={(o) => setDiscardOpen(o)}>
      <DialogContent
        className="sm:max-w-[480px]"
        style={{ background: "var(--surface-2)", color: "var(--ink-primary)", borderRadius: 20, padding: 24 }}
      >
        <DialogHeader>
          <DialogTitle style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>{t("systems.form.discardTitle")}</DialogTitle>
          <DialogDescription style={{ fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
            {t("systems.form.discardBody")}
          </DialogDescription>
        </DialogHeader>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
          <SysButton variant="secondary" onClick={() => setDiscardOpen(false)}>
            {t("systems.form.discardKeep")}
          </SysButton>
          <SysButton variant="danger-outline" onClick={confirmDiscard}>
            {t("systems.form.discardConfirm")}
          </SysButton>
        </div>
      </DialogContent>
    </Dialog>
  );

  if (state.phase === "loading") {
    return (
      <div
        style={{ padding: "32px 40px 48px", maxWidth: 1320, margin: "0 auto", width: "100%" }}
        aria-busy="true"
        aria-label={t("systems.common.loading")}
      >
        <Skeleton style={{ height: 16, width: 280, marginBottom: 24 }} />
        <div className="flex items-start" style={{ gap: 24 }}>
          <div style={{ width: 260, flexShrink: 0, display: "flex", flexDirection: "column", gap: 4 }}>
            {ALL_STEPS.map((s) => (
              <Skeleton key={s} style={{ height: 44, borderRadius: 12 }} />
            ))}
          </div>
          <Skeleton style={{ flex: 1, height: 360, borderRadius: 16 }} />
        </div>
      </div>
    );
  }

  if (state.phase === "error" || !form || !preserved) {
    const migrateError = state.phase === "error" ? state.migrateError : null;
    return (
      <div style={{ padding: "32px 40px 48px", maxWidth: 1320, margin: "0 auto", width: "100%" }}>
        <SysCard borderColor="rgba(239,68,68,0.5)">
          <div role="alert" className="flex flex-wrap items-center justify-between" style={{ gap: 12 }}>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "#F87171" }}>
              {migrateError !== null
                ? t("systems.form.migrateFailed20", { v: copyVersion ?? "", message: migrateError })
                : t("systems.form.loadFailed", { n: copyVersion ?? "" })}
            </p>
            <div className="flex items-center" style={{ gap: 8 }}>
              <SysButton variant="ghost" onClick={onExit}>
                {t("systems.form.back")}
              </SysButton>
              <SysButton
                variant="secondary"
                onClick={() => {
                  setState({ phase: "loading" });
                  setReloadTick((n) => n + 1);
                }}
              >
                {t("systems.common.retry")}
              </SysButton>
            </div>
          </div>
        </SysCard>
      </div>
    );
  }

  if (step === REVIEW_STEP) {
    return (
        <ReviewView
          form={form}
          baseSpec={ready?.baseSpec ?? null}
          onVersionChange={(version) => update((f) => ({ ...f, version }))}
          onSelectStep={setStep}
          onGoToField={goToField}
          onPublished={onPublished}
        />
    );
  }

  const errorsByStep: Partial<Record<FormStep, number>> = {};
  if (showErrors) {
    for (const id of Object.keys(errors)) {
      const s = stepOfDomId(id);
      errorsByStep[s] = (errorsByStep[s] ?? 0) + 1;
    }
  }
  const steps: AuthoringStep[] = ALL_STEPS.map((s) => ({ step: s, errors: errorsByStep[s] }));
  const visibleErrors = showErrors ? errors : {};
  const sectionProps = { form, onChange: update, errors: visibleErrors, preserved };

  const header = (
    <div>
      <h1 style={{ fontSize: 20, fontWeight: 600, lineHeight: 1.3, color: "var(--ink-primary)", margin: 0 }}>
        {form.origin ? t("systems.form.crumbNext", { n: form.version }) : t("systems.form.crumbNew")}
      </h1>
      {form.origin ? (
        <p style={{ fontSize: 14, color: "var(--ink-muted)", margin: "4px 0 0" }}>
          {t("systems.form.copiedFrom", { v: form.origin.version, sha: form.origin.sha256.slice(0, 12) })}
        </p>
      ) : null}
    </div>
  );

  // Stepper de 13 pasos [C-8]: cada paso es una tarjeta, salvo el 2 (misión e interesados), que
  // apila dos con 20 px de hueco. El paso 13 (revisión) ya ha salido arriba. El 7 (arquitectura
  // funcional y lógica) monta el diagrama y la matriz editables de `FormArchitectureSection`.
  const card = (node: ReactNode) => <SysCard>{node}</SysCard>;
  let cards: ReactNode = null;
  switch (step) {
    case 1:
      cards = card(<FormTreeSection {...sectionProps} isNew={form.origin === null} />);
      break;
    case 2:
      cards = (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {card(<FormMissionSection {...sectionProps} />)}
          {card(<FormStakeholdersSection {...sectionProps} />)}
        </div>
      );
      break;
    case 3:
      cards = card(<FormNeedsSection {...sectionProps} />);
      break;
    case 4:
      cards = card(<FormMoesSection {...sectionProps} />);
      break;
    case 5:
      cards = card(<FormScenariosSection {...sectionProps} />);
      break;
    case 6:
      cards = card(<FormRequirementsSection {...sectionProps} />);
      break;
    case 7:
      cards = card(<FormArchitectureSection {...sectionProps} />);
      break;
    case 8:
      cards = card(<FormInterfacesSection {...sectionProps} />);
      break;
    case 9:
      cards = card(<FormBudgetsSection {...sectionProps} />);
      break;
    case 10:
      cards = card(<FormVerificationsSection {...sectionProps} />);
      break;
    case 11:
      cards = card(<FormValidationsSection {...sectionProps} />);
      break;
    case 12:
      cards = card(<FormDecisionsSection {...sectionProps} />);
      break;
  }

  return (
    <>
      <AuthoringFrame
        crumb={{ system: form.origin ? form.general.nombre || form.registryName : null, version: form.version }}
        steps={steps}
        activeStep={step}
        onSelectStep={pending ? () => undefined : setStep}
        header={header}
      >
        {pending && ready?.pendingDraft ? (
          <Notice tone="info">
            <span className="flex flex-wrap items-center" style={{ gap: 12 }}>
              <span>{t("systems.form.draftFound")}</span>
              <SysButton variant="ghost" size="compact" onClick={onExit}>
                {t("systems.form.back")}
              </SysButton>
              <SysButton
                variant="primary"
                size="compact"
                onClick={() =>
                  setState((s) => (s.phase === "ready" && s.pendingDraft ? { ...s, form: s.pendingDraft, pendingDraft: null } : s))
                }
              >
                {t("systems.form.draftContinue")}
              </SysButton>
              <SysButton
                variant="secondary"
                size="compact"
                onClick={() => {
                  removeDraft(key);
                  setState((s) => (s.phase === "ready" ? { ...s, pendingDraft: null } : s));
                }}
              >
                {t("systems.form.draftRestart")}
              </SysButton>
            </span>
          </Notice>
        ) : (
          <>
            {ready?.migratedFrom ? (
              <Notice tone="info">
                {t("systems.form.migrated20", { v: ready.migratedFrom.v, from: ready.migratedFrom.from })}
              </Notice>
            ) : null}
            {cards}
            <div
              className="flex items-center justify-between"
              style={{
                position: "sticky",
                bottom: 0,
                gap: 8,
                padding: "12px 0",
                background: "var(--surface-0)",
                borderTop: "1px solid var(--sys-divider)",
              }}
            >
              <SysButton variant="secondary" onClick={requestExit}>
                {t("systems.form.back")}
              </SysButton>
              <SysButton variant="primary" onClick={saveAndReview}>
                {t("systems.form.saveReview")}
              </SysButton>
            </div>
          </>
        )}
      </AuthoringFrame>
      {discardDialog}
    </>
  );
}

