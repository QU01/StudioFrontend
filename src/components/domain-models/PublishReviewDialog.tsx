"use client";

// PublishReviewDialog (11-32; 11-UI-SPEC §S4; D-207, C-19; ARN-23) — revisión antes de publicar en el
// editor de modelos de dominio. Cuando el modelo YA tiene una versión publicada, `Publicar` abre este
// diálogo en vez de publicar: el backend (`POST /api/domain-models/{name}/diff`, 11-21) compara el spec
// del editor con la última versión publicada y aquí se ve qué cambia antes de crear una versión que
// ya no cambiará nunca. Un modelo nuevo publica sin diálogo (no hay base con la que comparar).
//
//   · Título, cuerpo con `{base}` y `{ref}`, `RegistrationFindings` si hay hallazgos y `DiffView`
//     `mode="versions"` SIN contenido completo (el contenido completo es el propio editor).
//   · Estados: cargando (CTA deshabilitado) · sin cambios (CTA deshabilitado) · error con Reintentar
//     (publicar exige ver los cambios) · hallazgos que bloquean (CTA deshabilitado con motivo).
//   · Pie fijo: `Publicar {ref}` — el ÚNICO CTA electric nuevo de la fase, porque es la acción propia
//     del usuario — y «Seguir editando» (ghost) con el FOCO INICIAL: publicar es irreversible.
//   · `role="dialog"`, `aria-modal` y Esc los da la primitiva base-ui de `components/ui/dialog`.

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Loader2 } from "lucide-react";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Notice } from "@/components/phy/ui";
import { DiffView } from "@/components/agent/cockpit/DiffView";
import { readEditSections } from "@/components/agent/cockpit/EditHitlContent";
import { RegistrationFindings, hasBlockingFindings, parseFindings } from "@/components/agent/cockpit/RegistrationFindings";
import { fetchPublishDiff, type DomainModelDiffResponse } from "@/lib/domainModelDiff";
import type { DomainModelSpec } from "@/lib/domainModels";
import { useT } from "@/lib/i18n";

export type PublishReviewState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: DomainModelDiffResponse };

const SANS = "var(--quasar-font-sans)";

const ghostStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 8,
  padding: "8px 16px",
  borderRadius: "var(--radius-md)",
  fontFamily: SANS,
  fontSize: "14px",
  fontWeight: 600,
  color: "var(--ink-primary)",
  background: "transparent",
  border: "1px solid rgba(255,255,255,0.10)",
  cursor: "pointer",
};

/** Motivo por el que el CTA queda deshabilitado, o `null` si se puede publicar. */
export function publishReviewBlockedReason(state: PublishReviewState, t: (p: string, v?: Record<string, string | number>) => string): string | null {
  if (state.status === "loading") return t("domainModels.publishReview.loading");
  if (state.status === "error") return t("domainModels.publishReview.error", { message: state.message });
  const d = state.data;
  if (!readEditSections(d.sections)) return t("agent.diff.unreadable");
  if (d.no_changes) return t("domainModels.publishReview.noChanges", { base: d.base_ref ?? "—" });
  if (d.blocking || hasBlockingFindings(parseFindings(d.findings))) return t("domainModels.publishReview.blocked");
  return null;
}

export interface PublishReviewViewProps {
  state: PublishReviewState;
  /** `name@version` que se va a publicar (la versión del editor). */
  refLabel: string;
  onRetry: () => void;
  onConfirm: () => void;
  onKeepEditing: () => void;
  keepEditingRef?: RefObject<HTMLButtonElement | null>;
}

/** Cuerpo desplazable + pie fijo del diálogo (sin la primitiva: se puede pintar en un harness). */
export function PublishReviewView({ state, refLabel, onRetry, onConfirm, onKeepEditing, keepEditingRef }: PublishReviewViewProps): ReactNode {
  const t = useT();
  const blocked = publishReviewBlockedReason(state, t);
  const data = state.status === "ready" ? state.data : null;
  const sections = data ? readEditSections(data.sections) : null;
  return (
    <>
      <div data-publish-review-body="" style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 16 }}>
        {data && data.base_ref ? (
          <p style={{ margin: 0, fontFamily: SANS, fontSize: "14px", lineHeight: 1.5, color: "var(--ink-muted)" }}>
            {t("domainModels.publishReview.body", { base: data.base_ref, ref: refLabel })}
          </p>
        ) : null}

        {state.status === "loading" ? (
          <div role="status" style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: SANS, fontSize: "14px", color: "var(--ink-muted)" }}>
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            {t("domainModels.publishReview.loading")}
          </div>
        ) : null}

        {state.status === "error" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start" }}>
            <Notice tone="err">{t("domainModels.publishReview.error", { message: state.message })}</Notice>
            <button type="button" onClick={onRetry} className="hitl-focusable" style={ghostStyle}>
              {t("domainModels.publishReview.retry")}
            </button>
          </div>
        ) : null}

        {data ? (
          <>
            {data.no_changes ? <Notice tone="info">{t("domainModels.publishReview.noChanges", { base: data.base_ref ?? "—" })}</Notice> : null}
            <RegistrationFindings findings={data.findings} />
            {sections ? (
              <DiffView sections={sections} mode="versions" baseLabel={data.base_ref ?? undefined} nextLabel={refLabel} showFullContent={false} />
            ) : (
              <Notice tone="err">{t("agent.diff.unreadable")}</Notice>
            )}
          </>
        ) : null}
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap", paddingTop: 16, borderTop: "1px solid rgba(255,255,255,0.06)" }}>
        <button ref={keepEditingRef} type="button" onClick={onKeepEditing} className="hitl-focusable" style={ghostStyle}>
          {t("domainModels.publishReview.keepEditing")}
        </button>
        <button
          type="button"
          onClick={() => {
            if (blocked === null) onConfirm();
          }}
          disabled={blocked !== null}
          title={blocked ?? undefined}
          className="hitl-focusable"
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "8px 16px",
            borderRadius: "var(--radius-md)",
            border: "none",
            fontFamily: SANS,
            fontSize: "14px",
            fontWeight: 600,
            color: "var(--surface-0)",
            background: "var(--electric)",
            boxShadow: blocked === null ? "var(--glow-electric)" : "none",
            opacity: blocked === null ? 1 : 0.4,
            cursor: blocked === null ? "pointer" : "not-allowed",
          }}
        >
          {t("domainModels.publishReview.cta", { ref: refLabel })}
        </button>
      </div>
    </>
  );
}

function ReviewPopup({
  name,
  version,
  spec,
  onConfirm,
  onClose,
}: {
  name: string;
  version: string;
  spec: DomainModelSpec;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const keepEditingRef = useRef<HTMLButtonElement | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; state: PublishReviewState } | null>(null);

  // Carga por promesa (React 19: sin setState síncrono dentro del efecto). Cada Reintentar sube
  // `attempt`; hasta que llega la respuesta de ESE intento, el estado es «cargando».
  useEffect(() => {
    let alive = true;
    fetchPublishDiff(name, spec)
      .then((data) => {
        if (alive) setResult({ attempt, state: { status: "ready", data } });
      })
      .catch((err: unknown) => {
        if (alive) setResult({ attempt, state: { status: "error", message: err instanceof Error ? err.message : String(err) } });
      });
    return () => {
      alive = false;
    };
  }, [attempt, name, spec]);

  const state: PublishReviewState = result && result.attempt === attempt ? result.state : { status: "loading" };
  return (
    <DialogContent
      showCloseButton={false}
      initialFocus={keepEditingRef}
      aria-modal="true"
      className="flex max-h-[85vh] flex-col gap-4 p-6 sm:max-w-3xl"
      style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      <DialogTitle className="font-semibold" style={{ fontFamily: SANS, fontSize: "16px", lineHeight: 1.15, color: "var(--ink-primary)" }}>
        {t("domainModels.publishReview.title")}
      </DialogTitle>
      <PublishReviewView
        state={state}
        refLabel={`${name}@${version}`}
        onRetry={() => setAttempt((a) => a + 1)}
        onConfirm={onConfirm}
        onKeepEditing={onClose}
        keepEditingRef={keepEditingRef}
      />
    </DialogContent>
  );
}

export interface PublishReviewDialogProps {
  open: boolean;
  /** Nombre del modelo en el registro. */
  name: string;
  /** Versión que el usuario escribió en el editor (la que se publicará). */
  version: string;
  /** Spec EXACTO que se publicará si se confirma (instantánea tomada al abrir). */
  spec: DomainModelSpec;
  /** Publica: sólo el CTA del diálogo llega aquí. */
  onConfirm: () => void;
  /** «Seguir editando», Esc o clic fuera. */
  onClose: () => void;
}

export function PublishReviewDialog({ open, name, version, spec, onConfirm, onClose }: PublishReviewDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      {open ? <ReviewPopup name={name} version={version} spec={spec} onConfirm={onConfirm} onClose={onClose} /> : null}
    </Dialog>
  );
}

export default PublishReviewDialog;
