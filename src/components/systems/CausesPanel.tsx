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
// - En 2.0 (fase 20, §S9′, D-416, D-417, D-423) los avisos de G1 enlazan a la misión, los interesados,
//   los escenarios o las MoE que nombra `causeTargets`; `necesidad_sin_validar` (G6) enlaza a la
//   necesidad y a su fila de Validación y ofrece «Registrar validación», nunca dispensa ni evidencia.
// - En 2.0 (fase 21) las causas de la arquitectura (`funcion_sin_asignar`, `componente_sin_funcion` y
//   las de `functions`, `logical_elements` y `allocations_arch`) enlazan a la pestaña Arquitectura con la
//   función o el componente enfocado. Las dos reglas de G2 nunca ofrecen dispensa (no están en
//   `REGLAS_DISPENSABLES_G2` del servidor; aquí se excluyen también aunque llegase un `aviso`).
// - Esc cierra el panel y el espacio de trabajo devuelve el foco al gate.
// - Reglas y mensajes del servidor como nodos de texto (T-17-34).
// - 25-22 (D-510): `rid_bloqueante_abierto` muestra el id del hallazgo, el criterio afectado y la acción de cierre
//   (`ridCausesForGate`) y enlaza con «Abrir en Seguimiento» (`onOpenRid`); nunca ofrece dispensa ni evidencia, porque
//   el RID sólo se cierra con su acto humano (D-511).

import { useEffect, useEffectEvent, useId, useMemo, type CSSProperties } from "react";
import { Circle, CircleCheck, CircleX, LoaderCircle, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { causeTargets, gateDisplay, isSpec20, ridCausesForGate, ruleCopyKey } from "@/lib/systemsModel";
import type { SystemSpecJson, Verdict } from "@/lib/systemsTypes";
import { isWaivableCause, type WaivableCause } from "./VcrmPanel";
import { FOCUS_RING, StatusGlyph, SysButton, TONES } from "./ui";

const MONO = "var(--quasar-font-mono)";

/** Reglas de cobertura de G2 de la fase 21: bloquean siempre, nunca se dispensan (T-21-23). */
const NON_WAIVABLE_ARCH_RULES: ReadonlySet<string> = new Set(["funcion_sin_asignar", "componente_sin_funcion"]);

/** Destino en la pestaña Arquitectura; `null` abre la pestaña sin enfocar nada. */
export type ArchitectureCauseTarget = { kind: "function" | "component"; id: string } | null;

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
  onOpenMission,
  onOpenStakeholder,
  onOpenScenario,
  onOpenMoe,
  onViewValidation,
  onRecordValidationForNeed,
  canRecordValidation = false,
  onOpenArchitecture,
  onOpenRid,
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
  // 2.0 (sólo se pasan bajo `isSpec20`).
  /** «Abrir misión»: tarjeta Misión de Misión y ConOps. */
  onOpenMission?: () => void;
  /** «Abrir interesados»: su fila si la causa nombra uno, si no la tarjeta. */
  onOpenStakeholder?: (id: string | null) => void;
  /** «Abrir escenarios»: su fila (desplegada) si la causa nombra uno, si no la tarjeta. */
  onOpenScenario?: (id: string | null) => void;
  /** «Abrir medidas de efectividad»: su fila en Validación o el bloque A. */
  onOpenMoe?: (id: string | null) => void;
  /** «Ver fila de validación»: la necesidad (desplegada) o el caso `VAL-…` en Validación. */
  onViewValidation?: (kind: "need" | "validation", id: string) => void;
  /** «Registrar validación» de una necesidad sin validar (G6). */
  onRecordValidationForNeed?: (needId: string) => void;
  /** ¿Hay campaña evaluada que citar? Sin ella no se puede registrar una validación. */
  canRecordValidation?: boolean;
  /** «Abrir en Arquitectura» (fase 21): la función o el componente que nombra la causa, si existe. */
  onOpenArchitecture?: (target: ArchitectureCauseTarget) => void;
  /** «Abrir en Seguimiento» (25-22): el RID bloqueante que nombra la causa `rid_bloqueante_abierto`. */
  onOpenRid?: (ridId: string) => void;
}) {
  const t = useT();
  const uid = useId();
  const g = verdict?.gates?.find((x) => x.gate === gate) ?? null;
  const display = g ? gateDisplay(g) : null;
  const blocked = display === "bloqueado";
  const ridCauses = ridCausesForGate(verdict, gate);

  const ctx = useMemo(
    () => ({
      requirementIds: new Set((spec.requirements ?? []).map((r) => r.id)),
      vcrmRowIds: new Set((verdict?.vcrm?.filas ?? []).map((r) => r.id)),
      nodeIds: new Set((spec.product_tree ?? []).map((n) => n.id)),
      needIds: new Set((spec.needs ?? []).map((n) => n.id)),
      verificationIds: new Set((spec.verifications ?? []).map((v) => v.id)),
      decisionIds: new Set((spec.decisions ?? []).map((d) => d.id)),
      // Destinos 2.0: sólo en una spec 2.0 (sin estos conjuntos `causeTargets` no los resuelve).
      ...(isSpec20(spec)
        ? {
            stakeholderIds: new Set((spec.stakeholders ?? []).map((s) => s.id)),
            moeIds: new Set((spec.moes ?? []).map((m) => m.id)),
            scenarioIds: new Set((spec.scenarios ?? []).map((s) => s.id)),
            validationIds: new Set((spec.validations ?? []).map((v) => v.id)),
            functionIds: new Set((spec.functions ?? []).map((f) => f.id)),
            logicalElementIds: new Set((spec.logical_elements ?? []).map((l) => l.id)),
          }
        : {}),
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
            // 2.0: el destino sale de `causeTargets` (sección y fila), no del nombre de la regla.
            const { section, stakeholderId, scenarioId, moeId, validationId } = target;
            if ((section === "mission" || section === "metadatos") && onOpenMission) {
              links.push({ key: "mission", label: t("systems.causes.openMission"), open: onOpenMission });
            }
            if (section === "stakeholders" && onOpenStakeholder) {
              links.push({
                key: "stakeholders",
                label: t("systems.causes.openStakeholders"),
                open: () => onOpenStakeholder(stakeholderId ?? null),
              });
            }
            if (section === "scenarios" && onOpenScenario) {
              links.push({
                key: "scenarios",
                label: t("systems.causes.openScenarios"),
                open: () => onOpenScenario(scenarioId ?? null),
              });
            }
            if (section === "moes" && onOpenMoe) {
              links.push({ key: "moes", label: t("systems.causes.openMoes"), open: () => onOpenMoe(moeId ?? null) });
            }
            if (section === "validations" && validationId && onViewValidation) {
              links.push({
                key: "validation",
                label: t("systems.causes.viewValidationRow"),
                open: () => onViewValidation("validation", validationId),
              });
            }
            // Fase 21: la arquitectura abre su pestaña con la función o el componente hoja descubierto.
            if (section === "architecture" && onOpenArchitecture) {
              const { functionId, nodeId } = target;
              const archTarget: ArchitectureCauseTarget = functionId
                ? { kind: "function", id: functionId }
                : nodeId
                  ? { kind: "component", id: nodeId }
                  : null;
              links.push({
                key: "architecture",
                label: t("systems.causes.openArchitecture"),
                open: () => onOpenArchitecture(archTarget),
              });
            }
            // G6 `necesidad_sin_validar` (D-424): no es dispensable ni admite evidencia humana.
            const unvalidatedNeed = cause.regla === "necesidad_sin_validar" && needId ? needId : null;
            if (unvalidatedNeed && onViewValidation) {
              links.push({
                key: "validation-need",
                label: t("systems.causes.viewValidationRow"),
                open: () => onViewValidation("need", unvalidatedNeed),
              });
            }
            // 25-22 (D-510): el RID que bloquea, con su criterio y su acción de cierre, y el enlace a Seguimiento.
            const rid =
              cause.regla === "rid_bloqueante_abierto"
                ? (ridCauses.find((r) => cause.campo === `review_items[${r.id}]`) ?? null)
                : null;
            if (rid && onOpenRid) {
              links.push({ key: "rid", label: t("systems.tracking.gate.open"), open: () => onOpenRid(rid.id) });
            }
            const ruleKey = ruleCopyKey(cause.regla);
            const recordId = reqTarget ?? verificationId ?? null;
            const canRecord = rid === null && unvalidatedNeed === null && recordId !== null && canRecordFor(recordId);
            const waivable =
              rid === null &&
              unvalidatedNeed === null &&
              !NON_WAIVABLE_ARCH_RULES.has(cause.regla) &&
              isWaivableCause(g.gate, cause)
                ? cause
                : null;
            const recordValidation = unvalidatedNeed !== null && onRecordValidationForNeed ? unvalidatedNeed : null;
            const noCampaignId = `${uid}-no-campaign-${i}`;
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
                {rid ? (
                  <dl
                    style={{
                      margin: 0,
                      display: "grid",
                      gridTemplateColumns: "max-content 1fr",
                      columnGap: 8,
                      rowGap: 2,
                      fontSize: 12,
                      lineHeight: 1.4,
                    }}
                  >
                    <dt style={{ fontWeight: 600, color: "var(--ink-muted)" }}>{t("systems.tracking.rids.title")}</dt>
                    <dd style={{ margin: 0, fontFamily: MONO, color: "var(--ink-primary)", overflowWrap: "anywhere" }}>{rid.id}</dd>
                    <dt style={{ fontWeight: 600, color: "var(--ink-muted)" }}>{t("systems.tracking.rids.criterion")}</dt>
                    <dd style={{ margin: 0, color: "var(--ink-primary)", overflowWrap: "anywhere" }}>
                      {rid.criterio ?? t("systems.common.none")}
                    </dd>
                    <dt style={{ fontWeight: 600, color: "var(--ink-muted)" }}>{t("systems.tracking.rids.action")}</dt>
                    <dd style={{ margin: 0, color: "var(--ink-primary)", overflowWrap: "anywhere" }}>
                      {rid.accion ?? t("systems.common.none")}
                    </dd>
                  </dl>
                ) : null}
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
                {recordValidation && onRecordValidationForNeed ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
                    <SysButton
                      variant="secondary"
                      size="compact"
                      disabled={!canRecordValidation}
                      aria-describedby={canRecordValidation ? undefined : noCampaignId}
                      onClick={() => onRecordValidationForNeed(recordValidation)}
                    >
                      {t("systems.causes.recordValidation")}
                    </SysButton>
                    {canRecordValidation ? null : (
                      <span id={noCampaignId} style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
                        {t("systems.valMatrix.recordNoCampaign")}
                      </span>
                    )}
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
