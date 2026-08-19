"use client";

// DesignTour (F5). Wrapper delgado sobre el runner genérico GuidedTour, mismo
// patrón que DomainModelsTour: aquí sólo quedan la identidad del tour
// (DESIGN_TOUR_ID), la lista de pasos con sus anclas `data-tour` y la
// resolución de las claves i18n `designWorkflows.tour.*` a strings antes de
// montarlo.
//
// Este tour conserva sus 9 pasos aunque cada ancla viva en una rama distinta:
// DesignWorkflowsView navega lista → builder → corridas al cambiar el cursor,
// y WorkflowBuilder monta la etapa correspondiente antes de resaltarla.

import { useMemo } from "react";
import {
  GuidedTour,
  type GuidedTourLabels,
  type GuidedTourStep,
} from "@/components/ui/GuidedTour";
import { useT } from "@/lib/i18n";

export const DESIGN_TOUR_ID = "design";

interface TourStepKeys {
  anchor: string;
  titleKey: string;
  bodyKey: string;
}

const STEPS: TourStepKeys[] = [
  {
    anchor: "dw-hero",
    titleKey: "designWorkflows.tour.steps.hero.title",
    bodyKey: "designWorkflows.tour.steps.hero.body",
  },
  {
    anchor: "dw-stage-modelo",
    titleKey: "designWorkflows.tour.steps.modelo.title",
    bodyKey: "designWorkflows.tour.steps.modelo.body",
  },
  {
    anchor: "dw-stage-datos",
    titleKey: "designWorkflows.tour.steps.datos.title",
    bodyKey: "designWorkflows.tour.steps.datos.body",
  },
  {
    anchor: "dw-stage-aprendizaje",
    titleKey: "designWorkflows.tour.steps.aprendizaje.title",
    bodyKey: "designWorkflows.tour.steps.aprendizaje.body",
  },
  {
    anchor: "dw-stage-mejora",
    titleKey: "designWorkflows.tour.steps.mejora.title",
    bodyKey: "designWorkflows.tour.steps.mejora.body",
  },
  {
    anchor: "dw-stage-aceptacion",
    titleKey: "designWorkflows.tour.steps.aceptacion.title",
    bodyKey: "designWorkflows.tour.steps.aceptacion.body",
  },
  {
    anchor: "dw-stage-pareto",
    titleKey: "designWorkflows.tour.steps.pareto.title",
    bodyKey: "designWorkflows.tour.steps.pareto.body",
  },
  {
    anchor: "dw-publicar",
    titleKey: "designWorkflows.tour.steps.publicar.title",
    bodyKey: "designWorkflows.tour.steps.publicar.body",
  },
  {
    anchor: "dw-monitor",
    titleKey: "designWorkflows.tour.steps.monitor.title",
    bodyKey: "designWorkflows.tour.steps.monitor.body",
  },
];

interface DesignTourProps {
  onStepChange?: (stepIndex: number) => void;
}

export function DesignTour({ onStepChange }: DesignTourProps) {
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
      skip: t("designWorkflows.tour.skip"),
      back: t("designWorkflows.tour.back"),
      next: t("designWorkflows.tour.next"),
      finish: t("designWorkflows.tour.finish"),
      stepOf: (current, total) => t("designWorkflows.tour.stepOf", { current, total }),
    }),
    [t],
  );

  return (
    <GuidedTour
      tourId={DESIGN_TOUR_ID}
      steps={steps}
      labels={labels}
      includeMissingSteps
      onStepChange={onStepChange}
    />
  );
}
