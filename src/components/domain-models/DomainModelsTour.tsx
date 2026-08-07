"use client";

// DomainModelsTour (TB-1). Tour guiado a medida — sin dependencia nueva, para que
// funcione bajo `output: "export"` (D-21) y con el tema dark-only del design system.
//
// Mecánica: cada paso apunta a un `data-tour="<anchor>"`. El overlay oscurece todo
// menos el rect del ancla mediante un `box-shadow` gigante sobre un rect
// transparente, y la tarjeta usa el lenguaje visual del PublishModal.
//
// Los pasos cuyo ancla NO está en el DOM se SALTAN. Eso es lo que permite definir
// los 7 pasos desde el principio: el paso del banco de pruebas y el de QUO viven en
// el detalle/editor, así que se saltan mientras el usuario está en la lista.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTourStore } from "@/store/tourStore";
import { useT } from "@/lib/i18n";

export const DOMAIN_MODELS_TOUR_ID = "domain-models";

interface TourStep {
  anchor: string;
  titleKey: string;
  bodyKey: string;
}

const STEPS: TourStep[] = [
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

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function findAnchor(anchor: string): HTMLElement | null {
  if (typeof document === "undefined") return null;
  return document.querySelector<HTMLElement>(`[data-tour="${anchor}"]`);
}

export function DomainModelsTour() {
  const t = useT();
  const activeTour = useTourStore((s) => s.activeTour);
  const cursor = useTourStore((s) => s.stepIndex);
  const next = useTourStore((s) => s.next);
  const prev = useTourStore((s) => s.prev);
  const stop = useTourStore((s) => s.stop);
  const markCompleted = useTourStore((s) => s.markCompleted);
  const [rect, setRect] = useState<Rect | null>(null);

  const running = activeTour === DOMAIN_MODELS_TOUR_ID;

  // Sólo los pasos cuyo ancla existe AHORA en el DOM. Es lo que permite definir los
  // 7 pasos de una vez: los que apuntan al detalle/editor se saltan mientras el
  // usuario está en la lista, en vez de romper la ejecución del tour.
  const visibleSteps = useMemo(() => {
    if (!running) return [];
    return STEPS.filter((s) => findAnchor(s.anchor) !== null);
    // `cursor` entra a propósito aunque no se lea en el cuerpo: el filtro consulta
    // el DOM, y avanzar de paso es justo cuando el DOM puede haber cambiado (abrir
    // el editor añade las anclas dm-editor-theta / dm-hooks).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, cursor]);

  const total = visibleSteps.length;
  const step = visibleSteps[Math.min(cursor, Math.max(0, total - 1))];

  // Reposiciona el spotlight sobre el ancla del paso actual.
  const reposition = useCallback(() => {
    if (!step) {
      setRect(null);
      return;
    }
    const el = findAnchor(step.anchor);
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
  }, [step]);

  useEffect(() => {
    if (!running || !step) return;
    const el = findAnchor(step.anchor);
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
    // El scroll suave tarda; reposicionamos en cada frame de scroll/resize abajo.
    const raf = window.requestAnimationFrame(reposition);
    return () => window.cancelAnimationFrame(raf);
  }, [running, step, reposition]);

  useEffect(() => {
    if (!running) return;
    window.addEventListener("resize", reposition, { passive: true });
    window.addEventListener("scroll", reposition, { passive: true, capture: true });
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, { capture: true });
    };
  }, [running, reposition]);

  const finish = useCallback(() => {
    markCompleted(DOMAIN_MODELS_TOUR_ID);
  }, [markCompleted]);

  const goNext = useCallback(() => {
    if (cursor >= total - 1) {
      finish();
      return;
    }
    next();
  }, [cursor, total, finish, next]);

  useEffect(() => {
    if (!running) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") stop();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running, stop]);

  if (!running || total === 0 || !step) return null;

  const pad = 8;
  const spotlight: React.CSSProperties = rect
    ? {
        position: "fixed",
        top: rect.top - pad,
        left: rect.left - pad,
        width: rect.width + pad * 2,
        height: rect.height + pad * 2,
        borderRadius: "var(--radius-lg, 12px)",
        boxShadow: "0 0 0 9999px rgba(0,0,0,0.62)",
        border: "1px solid var(--electric)",
        pointerEvents: "none",
        zIndex: 200,
      }
    : {
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.62)",
        pointerEvents: "none",
        zIndex: 200,
      };

  // La tarjeta se coloca debajo del ancla salvo que no quepa, en cuyo caso arriba.
  const cardTop = rect
    ? rect.top + rect.height + pad * 2 + 12 > window.innerHeight - 220
      ? Math.max(16, rect.top - 232)
      : rect.top + rect.height + pad * 2 + 12
    : 120;
  const cardLeft = rect
    ? Math.min(Math.max(16, rect.left), Math.max(16, window.innerWidth - 420))
    : 16;

  return (
    <>
      <div style={spotlight} aria-hidden />
      <div
        role="dialog"
        aria-modal="false"
        aria-label={t(step.titleKey)}
        className="rounded-xl overflow-hidden"
        style={{
          position: "fixed",
          top: cardTop,
          left: cardLeft,
          width: 400,
          maxWidth: "calc(100vw - 32px)",
          background: "var(--surface-2)",
          border: "1px solid var(--border)",
          boxShadow: "var(--shadow-elevated)",
          zIndex: 201,
        }}
      >
        <div style={{ height: 3, background: "var(--gradient-bar)" }} />
        <div className="flex flex-col gap-2 p-5">
          <span
            className="text-[length:var(--text-xs)] uppercase"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              letterSpacing: "0.20em",
              color: "var(--ink-dim)",
            }}
          >
            {t("domainModels.tour.stepOf", { current: cursor + 1, total })}
          </span>
          <h3
            className="text-[length:var(--text-lg)] font-semibold leading-tight"
            style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
          >
            {t(step.titleKey)}
          </h3>
          <p
            className="text-[length:var(--text-sm)]"
            style={{
              fontFamily: "var(--quasar-font-sans)",
              color: "var(--ink-muted)",
              lineHeight: 1.5,
            }}
          >
            {t(step.bodyKey)}
          </p>
          <div className="flex items-center gap-2 mt-2">
            <button
              type="button"
              onClick={stop}
              className="text-[length:var(--text-sm)] font-medium transition-colors"
              style={{ color: "var(--ink-dim)" }}
            >
              {t("domainModels.tour.skip")}
            </button>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={prev}
                disabled={cursor === 0}
                className="px-3 py-1.5 rounded-lg text-[length:var(--text-sm)] font-medium transition-all disabled:opacity-40"
                style={{
                  background: "transparent",
                  color: "var(--ink-muted)",
                  border: "1px solid var(--surface-3)",
                }}
              >
                {t("common.back")}
              </button>
              <button
                type="button"
                onClick={goNext}
                className="px-3 py-1.5 rounded-lg text-[length:var(--text-sm)] font-semibold transition-all"
                style={{ background: "var(--electric)", color: "var(--surface-0)" }}
              >
                {cursor >= total - 1
                  ? t("domainModels.tour.finish")
                  : t("domainModels.tour.next")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
