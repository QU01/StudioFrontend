"use client";

// AuthoringFrame (17-11; UI-SPEC §S2 y §S3; D-333, D-335) — esqueleto común del formulario de
// autoría (S2) y de la revisión antes de publicar (S3): ruta «Sistemas / {sistema} / Preparar v{n}»
// (o «Sistemas / Nuevo sistema»), stepper izquierdo con los ocho pasos y sus chips de cambios,
// errores y avisos, el contenido a la derecha y un pie opcional. Sin copy propio salvo las claves
// `systems.form.*` y `systems.review.*`; el contenido lo pone quien lo monta (17-12).

import type { ReactNode } from "react";
import { CircleAlert, CircleX, Dot, MapPin } from "lucide-react";

import { useT } from "@/lib/i18n";
import { LIFECYCLE_STEP, MANAGEMENT_STEP, REVIEW_STEP, type FormStep } from "@/lib/systemsForm";
import { FOCUS_RING, StatusChip } from "./ui";

export interface AuthoringStep {
  step: FormStep;
  /** Cambios de la sección respecto de la versión copiada (chip neutral). */
  changes?: number;
  errors?: number;
  warnings?: number;
}

/**
 * Los 16 pasos de la autoría 2.0 (§S2′ de 20-UI-SPEC; la arquitectura en el 7 desde la fase 21, la
 * trazabilidad en el 13 desde la fase 24, la gestión en el 14 desde la fase 25, 25-20, y el ciclo de vida con
 * los acuerdos en el 15 desde la fase 26, 26-13).
 */
const STEP_LABEL: Record<FormStep, string> = {
  1: "systems.form.steps.tree",
  2: "systems.form.steps.mission",
  3: "systems.form.steps.needs",
  4: "systems.form.steps.moes",
  5: "systems.form.steps.scenarios",
  6: "systems.form.steps.requirements",
  7: "systems.form.steps.architecture",
  8: "systems.form.steps.interfaces",
  9: "systems.form.steps.budgets",
  10: "systems.form.steps.verifications",
  11: "systems.form.steps.validations",
  12: "systems.form.steps.decisions",
  13: "systems.form.steps.traceability",
  [MANAGEMENT_STEP]: "systems.form.steps.management",
  [LIFECYCLE_STEP]: "systems.form.steps.lifecycle",
  [REVIEW_STEP]: "systems.form.steps.review",
};

export interface AuthoringFrameProps {
  /** `system` nulo → «Sistemas / Nuevo sistema»; si no, «Sistemas / {system} / Preparar v{version}». */
  crumb: { system: string | null; version: string };
  steps: AuthoringStep[];
  activeStep: FormStep;
  onSelectStep: (step: FormStep) => void;
  /** Cabecera de la sección (título, subtítulo y acciones). */
  header?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

export function AuthoringFrame({ crumb, steps, activeStep, onSelectStep, header, children, footer }: AuthoringFrameProps) {
  const t = useT();
  const sep = (
    <span aria-hidden style={{ color: "var(--ink-dim)" }}>
      /
    </span>
  );
  return (
    <div style={{ padding: "32px 40px 48px", maxWidth: 1320, margin: "0 auto", width: "100%" }}>
      <nav
        aria-label={t("systems.form.crumbRoot")}
        className="flex items-center"
        style={{ gap: 8, fontSize: 12, fontWeight: 400, color: "var(--ink-muted)", marginBottom: 16 }}
      >
        <span>{t("systems.form.crumbRoot")}</span>
        {sep}
        {crumb.system === null ? (
          <span style={{ color: "var(--ink-primary)" }}>{t("systems.form.crumbNew")}</span>
        ) : (
          <>
            <span>{crumb.system}</span>
            {sep}
            <span style={{ color: "var(--ink-primary)" }}>{t("systems.form.crumbNext", { n: crumb.version })}</span>
          </>
        )}
      </nav>
      {header ? <div style={{ marginBottom: 24 }}>{header}</div> : null}
      <div className="flex items-start" style={{ gap: 24 }}>
        <nav aria-label={t("systems.review.stepsLabel")} style={{ width: 260, flexShrink: 0 }}>
          <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
            {steps.map((s) => {
              const active = s.step === activeStep;
              return (
                <li key={s.step}>
                  <button
                    type="button"
                    onClick={() => onSelectStep(s.step)}
                    aria-current={active ? "step" : undefined}
                    className={`flex w-full items-center ${FOCUS_RING}`}
                    style={{
                      minHeight: 44,
                      gap: 8,
                      padding: "6px 12px",
                      borderRadius: 12,
                      border: "none",
                      background: active ? "rgba(58,160,255,0.14)" : "transparent",
                      color: active ? "var(--ink-primary)" : "var(--ink-muted)",
                      fontSize: 14,
                      fontWeight: active ? 600 : 400,
                      textAlign: "left",
                      cursor: "pointer",
                      flexWrap: "wrap",
                    }}
                  >
                    <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: 12, color: "var(--ink-dim)" }}>
                      {s.step}
                    </span>
                    <span style={{ flex: 1, minWidth: 0 }}>{t(STEP_LABEL[s.step])}</span>
                    <span className="flex flex-wrap items-center" style={{ gap: 4 }}>
                      {active ? <StatusChip tone="info" icon={MapPin} label={t("systems.review.stepHere")} /> : null}
                      {s.changes ? (
                        <StatusChip tone="neutral" icon={Dot} label={t("systems.review.stepChanges", { n: s.changes })} />
                      ) : null}
                      {s.errors ? (
                        <StatusChip tone="error" icon={CircleX} label={t("systems.review.stepErrors", { n: s.errors })} />
                      ) : null}
                      {s.warnings ? (
                        <StatusChip
                          tone="warning"
                          icon={CircleAlert}
                          label={t("systems.review.stepWarnings", { n: s.warnings })}
                        />
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>{children}</div>
      </div>
      {footer ? <div style={{ marginTop: 24 }}>{footer}</div> : null}
    </div>
  );
}
