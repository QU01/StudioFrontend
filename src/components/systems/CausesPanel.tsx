"use client";

// Panel de causas de un gate (fase 17, UI-SPEC §S9, D-344, D-345, D-346).
//
// - Se abre al pulsar un gate del rail desde cualquier pestaña: el espacio de trabajo cambia a
//   Verificación y lo reparte con la VCRM, con el rail siempre visible.
// - Título según el gate: «G3 bloqueado · N causas», «G1 pasa · sin causas de bloqueo» o
//   «G4 pendiente · {motivo del servidor}». Las campañas de diagnóstico se evalúan igual y sus
//   bloqueos salen aquí mismo (D-346).
// - Cada causa enlaza al requisito o a la fila VCRM sólo si existe un destino concreto
//   (`causeTargets`); sin destino, el enlace se omite. «Registrar evidencia humana» sólo si el
//   servidor la aceptaría (`canRecordFor`) y «Solicitar dispensa» sólo si la causa trae `aviso`
//   en G1/G2 (D-290, D-291): una necesidad acordada sin requisito no lo trae y no se dispensa (D-398).
// - En 1.1 una causa enlaza también a la necesidad, al caso de verificación o a la decisión que nombra.
// - Esc cierra el panel y el espacio de trabajo devuelve el foco al gate.
// - Reglas y mensajes del servidor como nodos de texto (T-17-34).

import { useEffect, useEffectEvent, useMemo, type CSSProperties } from "react";
import { Circle, CircleCheck, CircleX, LoaderCircle, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { causeTargets, gateDisplay, ruleCopyKey } from "@/lib/systemsModel";
import type { SystemSpecJson, Verdict } from "@/lib/systemsTypes";
import { isWaivableCause, type WaivableCause } from "./VcrmPanel";
import { FOCUS_RING, StatusGlyph, SysButton, TONES } from "./ui";

const MONO = "var(--quasar-font-mono)";

export function CausesPanel({
  gate,
  spec,
  verdict,
  verdictLoading,
  onClose,
  onOpenRequirement,
  onViewVcrmRow,
  onOpenNeed,
  onOpenVerification,
  onOpenDecision,
  onRecordEvidence,
  onRequestWaiver,
  canRecordFor,
}: {
  /** Id del gate abierto (G1–G6). */
  gate: string;
  spec: SystemSpecJson;
  /** Veredicto con la campaña evaluada; `null` si carga o falló. */
  verdict: Verdict | null;
  verdictLoading: boolean;
  onClose: () => void;
  onOpenRequirement: (id: string) => void;
  onViewVcrmRow: (id: string) => void;
  onOpenNeed?: (id: string) => void;
  onOpenVerification?: (id: string) => void;
  onOpenDecision?: (id: string) => void;
  onRecordEvidence: (id: string) => void;
  onRequestWaiver: (cause: WaivableCause) => void;
  canRecordFor: (id: string) => boolean;
}) {
  const t = useT();
  const g = verdict?.gates?.find((x) => x.gate === gate) ?? null;
  const display = g ? gateDisplay(g) : null;
  const blocked = display === "bloqueado";

  const ctx = useMemo(
    () => ({
      requirementIds: new Set((spec.requirements ?? []).map((r) => r.id)),
      vcrmRowIds: new Set((verdict?.vcrm?.filas ?? []).map((r) => r.id)),
      nodeIds: new Set((spec.product_tree ?? []).map((n) => n.id)),
      needIds: new Set((spec.needs ?? []).map((n) => n.id)),
      verificationIds: new Set((spec.verifications ?? []).map((v) => v.id)),
      decisionIds: new Set((spec.decisions ?? []).map((d) => d.id)),
    }),
    [spec, verdict],
  );

  // Esc cierra el panel, salvo si la tecla viene de un diálogo abierto encima (evidencia, dispensa).
  const onEscape = useEffectEvent((e: globalThis.KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest('[role="dialog"], [role="alertdialog"]')) return;
    onClose();
  });
  useEffect(() => {
    const handler = (e: globalThis.KeyboardEvent) => onEscape(e);
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  let title: string;
  let glyph: { tone: "error" | "success" | "neutral"; icon: typeof Circle; spin: boolean };
  if (!g) {
    title = verdictLoading ? `${gate} · ${t("systems.gates.evaluating")}` : `${gate} · ${t("systems.gates.verdictFailed")}`;
    glyph = { tone: "neutral", icon: verdictLoading ? LoaderCircle : Circle, spin: verdictLoading };
  } else if (display === "bloqueado") {
    title = t("systems.causes.blocked", { gate, n: g.causas?.length ?? 0 });
    glyph = { tone: "error", icon: CircleX, spin: false };
  } else if (display === "pasa") {
    title = t("systems.causes.pass", { gate });
    glyph = { tone: "success", icon: CircleCheck, spin: false };
  } else {
    title = t("systems.causes.pending", { gate, reason: g.causas?.[0]?.mensaje || t("systems.common.none") });
    glyph = { tone: "neutral", icon: Circle, spin: false };
  }

  const linkStyle: CSSProperties = {
    padding: 0,
    border: "none",
    background: "transparent",
    color: "var(--sys-link)",
    fontSize: 12,
    fontWeight: 600,
    lineHeight: 1.4,
    cursor: "pointer",
    textAlign: "left",
  };

  return (
    <aside
      id="sys-causes-panel"
      aria-label={title}
      style={{
        width: 360,
        minWidth: 340,
        maxWidth: 380,
        flexShrink: 0,
        alignSelf: "flex-start",
        position: "sticky",
        top: 0,
        maxHeight: "100%",
        overflowY: "auto",
        background: "var(--surface-1)",
        border: `1px solid ${blocked ? "rgba(239,68,68,0.5)" : "var(--sys-line)"}`,
        borderRadius: 16,
        padding: 16,
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <span style={{ paddingTop: 2 }}>
          <StatusGlyph tone={glyph.tone} icon={glyph.icon} spin={glyph.spin} size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
          <h3
            style={{
              margin: 0,
              fontSize: 16,
              fontWeight: 600,
              lineHeight: 1.4,
              color: g ? TONES[glyph.tone].text : "var(--ink-primary)",
              overflowWrap: "anywhere",
            }}
          >
            {title}
          </h3>
          {g?.nombre ? (
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>{g.nombre}</p>
          ) : null}
        </div>
        <button
          type="button"
          aria-label={t("systems.causes.close")}
          title={t("systems.causes.close")}
          onClick={onClose}
          className={FOCUS_RING}
          style={{
            width: 36,
            height: 36,
            flexShrink: 0,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 8,
            border: "none",
            background: "transparent",
            color: "var(--ink-muted)",
            cursor: "pointer",
          }}
        >
          <X size={16} strokeWidth={1.5} aria-hidden />
        </button>
      </div>

      {g && (g.causas ?? []).length > 0 ? (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {(g.causas ?? []).map((cause, i) => {
            const target = causeTargets(cause, ctx);
            const reqTarget = target.requirementId ?? target.vcrmRowId ?? null;
            const rowTarget = target.vcrmRowId ?? target.requirementId ?? null;
            const links: { key: string; label: string; open: () => void }[] = [];
            if (reqTarget) {
              links.push({ key: "req", label: t("systems.causes.openReq"), open: () => onOpenRequirement(reqTarget) });
            }
            if (rowTarget && ctx.vcrmRowIds.has(rowTarget)) {
              links.push({ key: "row", label: t("systems.causes.viewVcrm"), open: () => onViewVcrmRow(rowTarget) });
            }
            const { needId, verificationId, decisionId } = target;
            if (needId && onOpenNeed) {
              links.push({ key: "need", label: t("systems.causes.openNeed"), open: () => onOpenNeed(needId) });
            }
            if (verificationId && onOpenVerification) {
              links.push({
                key: "verification",
                label: t("systems.causes.openVerification"),
                open: () => onOpenVerification(verificationId),
              });
            }
            if (decisionId && onOpenDecision) {
              links.push({ key: "decision", label: t("systems.causes.openDecision"), open: () => onOpenDecision(decisionId) });
            }
            const ruleKey = ruleCopyKey(cause.regla);
            const recordId = reqTarget ?? verificationId ?? null;
            const canRecord = recordId !== null && canRecordFor(recordId);
            const waivable = isWaivableCause(g.gate, cause) ? cause : null;
            return (
              <li
                key={`${cause.campo}-${cause.regla}-${i}`}
                style={{
                  background: "var(--surface-2)",
                  borderRadius: 12,
                  padding: 12,
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                {ruleKey ? (
                  <span style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.5, color: "var(--ink-primary)" }}>{t(ruleKey)}</span>
                ) : null}
                <span style={{ fontFamily: MONO, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)", overflowWrap: "anywhere" }}>
                  {cause.regla}
                </span>
                <span style={{ fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)", overflowWrap: "anywhere" }}>
                  {cause.mensaje}
                </span>
                {links.length > 0 ? (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
                    {links.map((link) => (
                      <button
                        key={link.key}
                        type="button"
                        className={`hover:underline ${FOCUS_RING}`}
                        style={linkStyle}
                        onClick={link.open}
                      >
                        {link.label}
                      </button>
                    ))}
                  </div>
                ) : null}
                {canRecord || waivable ? (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {canRecord && recordId ? (
                      <SysButton variant="secondary" size="compact" onClick={() => onRecordEvidence(recordId)}>
                        {t("systems.causes.record")}
                      </SysButton>
                    ) : null}
                    {waivable ? (
                      <SysButton variant="secondary" size="compact" onClick={() => onRequestWaiver(waivable)}>
                        {t("systems.causes.waive")}
                      </SysButton>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </aside>
  );
}
