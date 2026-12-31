"use client";

// Diálogo «Registrar validación» (fase 20, 20-UI-SPEC §S13, SYS-46, D-422, D-425). Clon de
// `EvidenceDialog`: 560 px, adjunto ≤ 5 MB, sin campo de autor.
//
// - Objetivo: un caso de validación `VAL-…` o una necesidad sin casos activos (D-425). La campaña y el
//   bundle son los de la campaña evaluada que se muestra; el `campaign_id` viaja explícito para que el
//   registro quede ligado exactamente a ellos.
// - Fail-closed en el cliente (el servidor vuelve a comprobarlo con 409): «Aceptada» queda con
//   `aria-disabled` si la campaña no es de cierre o si alguna MoE enlazada falla o no es evaluable
//   (`moes_bloqueantes`, calculado por el servidor). «Rechazada» siempre está disponible.
// - La nota es obligatoria al rechazar [C-7]. El autor sale del JWT: ninguna petición lo lleva
//   (T-20-22). Errores del servidor y textos del spec como nodos de texto (T-20-21).

import { useId, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { CircleCheck, CircleMinus, CircleX, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { useT, type Translate } from "@/lib/i18n";
import { recordValidation } from "@/lib/systems";
import { ruleCopyKey, truncHash } from "@/lib/systemsModel";
import type {
  EvaluatedMoeRow,
  Finding,
  MoeEvalEstado,
  ValidationCaseStatusRow,
  ValidationNeedRow,
  ValidationRecordView,
  VerdictCampaign,
} from "@/lib/systemsTypes";
import { Notice } from "@/components/phy/ui";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FOCUS_RING, StatusChip, SysButton, type Tone } from "./ui";

const SANS = "var(--quasar-font-sans)";
const MONO = "var(--quasar-font-mono)";
/** Tope del adjunto (`human_records.MAX_EVIDENCE_BYTES`, 5 000 000 bytes). */
const MAX_FILE_BYTES = 5_000_000;
const NOTE_MAX = 2000;
const NOTE_COUNTER_FROM = 1800;
const WARN_TEXT = "#FBBF24";

// ── Objetivo ─────────────────────────────────────────────────────────────────

/** Qué se valida y lo que el diálogo enseña de él; todo sale de la matriz del servidor. */
export type ValidationTarget = {
  objetivoId: string;
  tipo: "caso" | "necesidad";
  needIds: string[];
  scenarioIds: string[];
  moeIds: string[];
  /** MoE enlazadas que no pasan (servidor): impiden aceptar. */
  moesBloqueantes: string[];
  /** De ellas, las medidas en un modo que no es de este objetivo: su fila general puede decir «pasa». */
  moesDeOtroModo: string[];
  /** Registro vigente que se sustituye («Sustituir»); `null` si no hay. */
  replaces: ValidationRecordView | null;
};

export function validationTargetForCase(caso: ValidationCaseStatusRow): ValidationTarget {
  return {
    objetivoId: caso.id,
    tipo: "caso",
    needIds: caso.need_ids ?? [],
    scenarioIds: caso.scenario_ids ?? [],
    moeIds: caso.moe_ids ?? [],
    moesBloqueantes: caso.moes_bloqueantes ?? [],
    moesDeOtroModo: caso.moes_de_otro_modo ?? [],
    replaces: caso.validacion ?? null,
  };
}

export function validationTargetForNeed(need: ValidationNeedRow): ValidationTarget {
  return {
    objetivoId: need.id,
    tipo: "necesidad",
    needIds: [need.id],
    scenarioIds: [],
    moeIds: need.moe_ids ?? [],
    moesBloqueantes: need.moes_bloqueantes ?? [],
    moesDeOtroModo: need.moes_de_otro_modo ?? [],
    replaces: need.validacion ?? null,
  };
}

// ── Piezas compartidas con la matriz ─────────────────────────────────────────

export const MOE_RESULT_VISUAL: Record<MoeEvalEstado, { tone: Tone; icon: LucideIcon }> = {
  pasa: { tone: "success", icon: CircleCheck },
  falla: { tone: "error", icon: CircleX },
  no_evaluable: { tone: "neutral", icon: CircleMinus },
};

/** Por qué no se evalúa una MoE, con el texto de su razón; una razón sin texto se enseña tal cual. */
export function moeReasonText(razon: string | null | undefined, t: Translate): string | null {
  const key = ruleCopyKey(razon);
  return key ? t(key) : razon || null;
}

/** Fecha del servidor en `AAAA-MM-DD` (o tal cual si no es ISO); «—» sin fecha. */
export function shortDate(fecha: string | null | undefined): string {
  if (!fecha) return "—";
  return /^\d{4}-\d{2}-\d{2}/.test(fecha) ? fecha.slice(0, 10) : fecha;
}

/** Líneas de error del servidor: el texto de la regla (si lo hay) y el mensaje en texto plano. */
export function serverErrorLines(findings: Finding[], t: Translate): string[] {
  const out = findings.map((f) => {
    const key = ruleCopyKey(f.regla);
    const rule = key ? t(key) : null;
    const msg = (f.mensaje || "").trim();
    if (rule && msg) return `${rule}: ${msg}`;
    return rule || msg || f.regla || "";
  });
  return out.filter(Boolean);
}

const labelStyle: CSSProperties = { fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };
const helpStyle: CSSProperties = { fontSize: 12, fontWeight: 400, lineHeight: 1.4, color: "var(--ink-muted)" };

export function ValidationDialog({
  open,
  name,
  version,
  systemName,
  target,
  campaign,
  moes,
  onClose,
  onRecorded,
}: {
  open: boolean;
  name: string;
  version: string;
  systemName: string;
  target: ValidationTarget | null;
  /** Campaña evaluada que se muestra (`verdict.campana`). */
  campaign: VerdictCampaign | null;
  /** MoE evaluadas de la matriz, para el chip de resultado de cada MoE enlazada. */
  moes: EvaluatedMoeRow[];
  onClose: () => void;
  onRecorded: (objetivoId: string) => void;
}) {
  const t = useT();
  const uid = useId();
  const [veredicto, setVeredicto] = useState<"aceptada" | "rechazada" | null>(null);
  const [nota, setNota] = useState("");
  const [fichero, setFichero] = useState<File | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const objetivo = target?.objetivoId ?? "";
  const isCase = target?.tipo === "caso";
  const targetLabel = isCase
    ? t("systems.valRecord.targetCase", { id: objetivo })
    : t("systems.valRecord.targetNeed", { id: objetivo });
  const moeById = new Map(moes.map((m) => [m.id, m]));

  // Regla fail-closed (D-425): mismo criterio que el servidor, con datos del servidor.
  const noClosing = campaign?.rol !== "cierra";
  const bloqueantes = target?.moesBloqueantes ?? [];
  const acceptBlocked = noClosing || bloqueantes.length > 0;
  const reasonId = `${uid}-accept-reason`;
  const reasons: string[] = [];
  if (noClosing) reasons.push(t("systems.valRecord.noClosing"));
  if (bloqueantes.length > 0) {
    const list = bloqueantes
      .map((id) => {
        const otroModo = target?.moesDeOtroModo.includes(id);
        const row = moeById.get(id);
        if (!otroModo && row?.estado === "falla") return t("systems.valRecord.moeFails", { id });
        const why = moeReasonText(otroModo ? "escenario_de_otro_modo" : row?.razon, t);
        return t("systems.valRecord.moeNotEvaluable", { id }) + (why ? ` (${why})` : "");
      })
      .join(", ");
    reasons.push(t("systems.valRecord.moeBlocks", { moes: list }));
  }

  const notaLimpia = nota.trim();
  const needsNote = veredicto === "rechazada" && notaLimpia === "";
  const canSubmit = !!target && !!campaign && veredicto !== null && !needsNote && !(veredicto === "aceptada" && acceptBlocked);

  const onFile = (file: File | null) => {
    setServerErrors([]);
    if (file && file.size > MAX_FILE_BYTES) {
      setFichero(null);
      if (fileRef.current) fileRef.current.value = "";
      setFormError(t("systems.evidence.tooLarge"));
      return;
    }
    setFormError(null);
    setFichero(file);
  };

  const choose = (v: "aceptada" | "rechazada") => {
    if (v === "aceptada" && acceptBlocked) return;
    setVeredicto(v);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!target || !campaign || !veredicto || submitting) return;
    if (veredicto === "aceptada" && acceptBlocked) return;
    setServerErrors([]);
    if (veredicto === "rechazada" && !notaLimpia) {
      setFormError(t("systems.valRecord.noteRequired"));
      return;
    }
    if (fichero && fichero.size > MAX_FILE_BYTES) {
      setFormError(t("systems.evidence.tooLarge"));
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      const res = await recordValidation(name, version, {
        objetivo_id: target.objetivoId,
        veredicto,
        nota: notaLimpia || null,
        campaign_id: campaign.campaign_id,
        fichero,
      });
      if ("ok" in res) {
        toast.success(t(veredicto === "aceptada" ? "systems.valRecord.doneAccept" : "systems.valRecord.doneReject"));
        onRecorded(target.objetivoId);
        return;
      }
      const findings = "validationErrors" in res ? res.validationErrors : [res.conflict];
      const lines = serverErrorLines(findings, t);
      setServerErrors(lines.length > 0 ? lines : [t("systems.valRecord.rejectedByServer", { message: "—" })]);
    } catch (err) {
      setServerErrors([
        t("systems.valRecord.rejectedByServer", { message: err instanceof Error ? err.message : String(err) }),
      ]);
    } finally {
      setSubmitting(false);
    }
  };

  const dlRow = (labelText: string, value: ReactNode) => (
    <>
      <dt style={{ ...helpStyle, paddingTop: 2 }}>{labelText}</dt>
      <dd style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)", overflowWrap: "anywhere" }}>{value}</dd>
    </>
  );
  const monoList = (ids: string[]) =>
    ids.length === 0 ? (
      t("systems.common.none")
    ) : (
      <span style={{ fontFamily: MONO, fontSize: 12, lineHeight: 1.4 }}>{ids.join(", ")}</span>
    );
  const moeChips =
    target && target.moeIds.length > 0 ? (
      <span style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
        {target.moeIds.map((id) => {
          const row = moeById.get(id);
          if (!row) {
            return (
              <span key={id} style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)" }}>
                {id}
              </span>
            );
          }
          const estado = target.moesDeOtroModo.includes(id) ? "no_evaluable" : row.estado;
          const visual = MOE_RESULT_VISUAL[estado] ?? MOE_RESULT_VISUAL.no_evaluable;
          return (
            <StatusChip
              key={id}
              tone={visual.tone}
              icon={visual.icon}
              label={`${id} · ${t(`systems.valMatrix.moeResults.${estado}`)}`}
            />
          );
        })}
      </span>
    ) : (
      t("systems.common.none")
    );

  const radio = (v: "aceptada" | "rechazada") => {
    const blocked = v === "aceptada" && acceptBlocked;
    return (
      <label
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 8,
          fontSize: 14,
          cursor: blocked ? "not-allowed" : "pointer",
          opacity: blocked ? 0.5 : 1,
        }}
      >
        <input
          type="radio"
          name={`${uid}-veredicto`}
          value={v}
          checked={veredicto === v}
          aria-disabled={blocked || undefined}
          aria-describedby={blocked ? reasonId : undefined}
          onChange={() => choose(v)}
          onClick={(e) => {
            if (blocked) e.preventDefault();
          }}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
            if (blocked && e.key === " ") e.preventDefault();
          }}
          className={FOCUS_RING}
        />
        {v === "aceptada" ? t("systems.valRecord.accepted") : t("systems.valRecord.rejected")}
      </label>
    );
  };

  const replaces = target?.replaces ?? null;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        // Registrando no se cierra ni con Esc ni pulsando fuera.
        if (!o && !submitting) onClose();
      }}
    >
      <DialogContent
        showCloseButton={!submitting}
        className="sm:max-w-[560px]"
        style={{
          background: "var(--surface-2)",
          color: "var(--ink-primary)",
          borderRadius: 20,
          boxShadow: "var(--quasar-shadow-elevated)",
          padding: 24,
          maxHeight: "90vh",
          overflowY: "auto",
          fontFamily: SANS,
        }}
      >
        <DialogHeader>
          <DialogTitle style={{ fontFamily: SANS, fontSize: 20, fontWeight: 600, lineHeight: 1.2 }}>
            {t("systems.valRecord.title", { id: objetivo })}
          </DialogTitle>
          <DialogDescription style={{ fontFamily: SANS, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
            {t("systems.valRecord.description", { target: targetLabel })}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void submit(e)} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <dl
            style={{
              display: "grid",
              gridTemplateColumns: "max-content 1fr",
              columnGap: 16,
              rowGap: 8,
              alignItems: "baseline",
              margin: 0,
            }}
          >
            {dlRow(t("systems.valRecord.fields.target"), targetLabel)}
            {dlRow(t("systems.valRecord.fields.needs"), monoList(target?.needIds ?? []))}
            {isCase ? dlRow(t("systems.valRecord.fields.scenarios"), monoList(target?.scenarioIds ?? [])) : null}
            {dlRow(t("systems.valRecord.fields.moes"), moeChips)}
            {dlRow(
              t("systems.valRecord.fields.campaign"),
              campaign ? (
                <span>
                  <span style={{ fontFamily: MONO }}>{campaign.campaign_id}</span>
                  {" · "}
                  {t(`systems.valRecord.roles.${campaign.rol === "cierra" ? "cierra" : "diagnostico"}`)}
                </span>
              ) : (
                t("systems.common.none")
              ),
            )}
            {dlRow(
              t("systems.valRecord.fields.bundle"),
              <span title={campaign?.bundle_sha256 ?? undefined} style={{ fontFamily: MONO, fontSize: 12, lineHeight: 1.4 }}>
                {truncHash(campaign?.bundle_sha256)}
              </span>,
            )}
            {dlRow(t("systems.valRecord.fields.baseline"), `${systemName} · v${version}`)}
          </dl>

          {replaces ? (
            <div style={{ background: "var(--surface-3)", borderRadius: 8, padding: 12, ...helpStyle, color: "var(--ink-primary)" }}>
              {t("systems.valRecord.replacing", {
                author: replaces.autor || "—",
                date: shortDate(replaces.fecha),
                verdict: t(replaces.veredicto === "aceptada" ? "systems.valRecord.accepted" : "systems.valRecord.rejected"),
              })}
            </div>
          ) : null}

          <fieldset style={{ border: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            <legend id={`${uid}-verdict`} style={{ ...labelStyle, padding: 0, marginBottom: 8 }}>
              {t("systems.valRecord.fields.verdict")} *
            </legend>
            <div role="radiogroup" aria-labelledby={`${uid}-verdict`} aria-required="true" style={{ display: "flex", gap: 24 }}>
              {radio("aceptada")}
              {radio("rechazada")}
            </div>
            {acceptBlocked ? (
              <div id={reasonId} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                {reasons.map((r, i) => (
                  <span key={i} style={{ ...helpStyle, color: WARN_TEXT }}>
                    {r}
                  </span>
                ))}
              </div>
            ) : null}
          </fieldset>

          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <Label htmlFor={`${uid}-nota`} style={labelStyle}>
              {t("systems.valRecord.fields.note")}
              {veredicto === "rechazada" ? " *" : ""}
            </Label>
            <Textarea
              id={`${uid}-nota`}
              value={nota}
              rows={3}
              maxLength={NOTE_MAX}
              aria-required={veredicto === "rechazada" || undefined}
              aria-invalid={needsNote && formError !== null ? true : undefined}
              aria-describedby={veredicto === "rechazada" ? `${uid}-nota-help` : undefined}
              onChange={(e) => setNota(e.target.value)}
              style={{ background: "var(--sys-rail)" }}
            />
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span id={`${uid}-nota-help`} style={helpStyle}>
                {veredicto === "rechazada" ? t("systems.valRecord.noteRequired") : ""}
              </span>
              {nota.length >= NOTE_COUNTER_FROM ? (
                <span style={{ ...helpStyle, fontFamily: MONO }}>{t("systems.sign.counter", { n: nota.length })}</span>
              ) : null}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
            <Label htmlFor={`${uid}-fichero`} style={labelStyle}>
              {t("systems.valRecord.fields.attachment")}
            </Label>
            <input
              id={`${uid}-fichero`}
              ref={fileRef}
              type="file"
              onChange={(e) => onFile(e.target.files?.[0] ?? null)}
              className={FOCUS_RING}
              style={{ fontSize: 14, color: "var(--ink-muted)" }}
            />
          </div>

          <Notice tone="info">{t("systems.valRecord.notice", { target: targetLabel })}</Notice>

          {formError ? (
            <div role="alert">
              <Notice tone="err">{formError}</Notice>
            </div>
          ) : null}
          {serverErrors.length > 0 ? (
            <div role="alert">
              <Notice tone="err">
                {serverErrors.map((m, i) => (
                  <span key={i} style={{ display: "block" }}>
                    {m}
                  </span>
                ))}
              </Notice>
            </div>
          ) : null}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <SysButton variant="secondary" disabled={submitting} onClick={onClose}>
              {t("systems.valRecord.back")}
            </SysButton>
            <SysButton type="submit" variant="primary" loading={submitting} disabled={!canSubmit}>
              {submitting
                ? t("systems.valRecord.submitting")
                : veredicto === "rechazada"
                  ? t("systems.valRecord.submitReject")
                  : t("systems.valRecord.submitAccept")}
            </SysButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
