"use client";

// DomainModelsTour (TB-1). Wrapper delgado sobre el runner genérico GuidedTour
// (F5): la mecánica del tour vive en `@/components/ui/GuidedTour`; aquí sólo
// quedan la identidad del tour (DOMAIN_MODELS_TOUR_ID), la lista de pasos con
// sus anclas `data-tour` y la resolución de las claves i18n
// `domainModels.tour.*` a strings antes de montarlo.
//
// Los pasos cuyo ancla NO está en el DOM se SALTAN (lo hace el runner). Eso es
// lo que permite definir los 7 pasos desde el principio: el paso del banco de
// pruebas y el de QUO viven en el detalle/editor, así que se saltan mientras
// el usuario está en la lista.

import { useMemo } from "react";
import {
  GuidedTour,
  type GuidedTourLabels,
  type GuidedTourStep,
} from "@/components/ui/GuidedTour";
import { useT } from "@/lib/i18n";

export const DOMAIN_MODELS_TOUR_ID = "domain-models";

interface TourStepKeys {
  anchor: string;
  titleKey: string;
  bodyKey: string;
}

const STEPS: TourStepKeys[] = [
  {
    anchor: "dm-hero",
    titleKey: "domainModels.tour.steps.hero.title",
    bodyKey: "domainModels.tour.steps.hero.body",
  },
  {
    anchor: "dm-toolbar",
    titleKey: "domainModels.tour.steps.toolbar.title",
    bodyKey: "domainModels.tour.steps.toolbar.body",
  },
  {
    anchor: "dm-card",
    titleKey: "domainModels.tour.steps.card.title",
    bodyKey: "domainModels.tour.steps.card.body",
  },
  {
    anchor: "dm-editor-theta",
    titleKey: "domainModels.tour.steps.editorTheta.title",
    bodyKey: "domainModels.tour.steps.editorTheta.body",
  },
  {
    anchor: "dm-hooks",
    titleKey: "domainModels.tour.steps.hooks.title",
    bodyKey: "domainModels.tour.steps.hooks.body",
  },
  {
    anchor: "dm-testbench",
    titleKey: "domainModels.tour.steps.testbench.title",
    bodyKey: "domainModels.tour.steps.testbench.body",
  },
  {
    anchor: "dm-quo-generate",
    titleKey: "domainModels.tour.steps.quo.title",
    bodyKey: "domainModels.tour.steps.quo.body",
  },
];

interface DomainModelsTourProps {
  /** El host cambia de pestaña (resumen / editor / banco) antes de mostrar cada paso. */
  onStepChange?: (stepIndex: number) => void;
  /** Con un modelo seleccionado los pasos del editor existen tras navegar: no se saltan. */
  includeMissingSteps?: boolean;
}

export function DomainModelsTour({ onStepChange, includeMissingSteps = false }: DomainModelsTourProps = {}) {
  const t = useT();

  const steps = useMemo<GuidedTourStep[]>(
    () =>
      STEPS.map((s) => ({
        anchor: s.anchor,
        title: t(s.titleKey),
        body: t(s.bodyKey),
      })),
    [t],
  );

  const labels = useMemo<GuidedTourLabels>(
    () => ({
      skip: t("domainModels.tour.skip"),
      back: t("common.back"),
      next: t("domainModels.tour.next"),
      finish: t("domainModels.tour.finish"),
      stepOf: (current, total) => t("domainModels.tour.stepOf", { current, total }),
    }),
    [t],
  );

  return (
    <GuidedTour
      tourId={DOMAIN_MODELS_TOUR_ID}
      steps={steps}
      labels={labels}
      onStepChange={onStepChange}
      includeMissingSteps={includeMissingSteps}
    />
  );
}
