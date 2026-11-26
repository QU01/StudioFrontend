"use client";

// Registrar evidencia humana (fase 17, UI-SPEC §S9, D-345, D-293, D-294, D-301).
//
// - Se abre precargado desde la fila VCRM o desde la causa de un gate con el objetivo (requisito o
//   derivado) o, en 1.1, con un caso de verificación `VER-…` (D-401). La evidencia se liga al objetivo y
//   a la versión de la baseline, no a una campaña
//   (reconciliación 3 de 17-09): por eso el diálogo muestra «Baseline» y no «Campaña».
// - Reglas de forma del servidor comprobadas antes de enviar: resultado obligatorio, nota o
//   adjunto obligatorio (`evidencia_vacia`), un valor exige unidad y fuente
//   (`valor_humano_incompleto`) y el adjunto no pasa de 5 MB (`evidencia_demasiado_grande`, A9,
//   T-17-33). El servidor vuelve a validarlo todo.
// - Un caso con varios requisitos con cantidad no pide valor, unidad ni fuente: el servidor lo
//   rechaza (`valor_ambiguo_en_caso`) y decide el resultado que declara la persona (CR-02).
// - No hay campo de autor: el servidor lo toma del JWT (D-301, T-17-30).
// - Los mensajes del servidor se muestran como texto (T-17-34).

import { useId, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import { addEvidence } from "@/lib/systems";
import { Notice } from "@/components/phy/ui";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FOCUS_RING, SysButton } from "./ui";

const SANS = "var(--quasar-font-sans)";
const MONO = "var(--quasar-font-mono)";
/** Tope del adjunto (`human_records.MAX_EVIDENCE_BYTES`, 5 000 000 bytes). */
const MAX_FILE_BYTES = 5_000_000;

/**
 * Objetivo de la evidencia; `isVerificationCase` si es un caso `VER-…` y no un requisito, y `medibles`,
 * los requisitos vivos con cantidad del caso (`measurableRequirements`). `replaces` cuando el objetivo
 * ya tiene evidencia humana vigente y la nueva entrada la sustituye (A8: nada se borra).
 */
export type EvidenceTarget = {
  objetivoId: string;
  texto?: string | null;
  isVerificationCase?: boolean;
  medibles?: string[];
  replaces?: boolean;
};
/** Cuántos requisitos nombra el aviso de que el caso no lleva valor. */
const MAX_MEDIBLES = 5;

const labelStyle: CSSProperties = { fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };
const inputStyle: CSSProperties = {
  height: 36,
  padding: "0 8px",
  borderRadius: 8,
  border: "1px solid var(--sys-control-border)",
  background: "var(--surface-1)",
  color: "var(--ink-primary)",
  fontFamily: SANS,
  fontSize: 14,
  lineHeight: 1.5,
  width: "100%",
};

export function EvidenceDialog({
  open,
  name,
  version,
  systemName,
  target,
  onClose,
  onRecorded,
}: {
  open: boolean;
  name: string;
  version: string;
  /** Nombre visible del sistema (puede coincidir con `name`). */
  systemName: string;
  target: EvidenceTarget | null;
  onClose: () => void;
  onRecorded: () => void;
}) {
  const t = useT();
  const uid = useId();
  const [veredicto, setVeredicto] = useState<"pasa" | "falla" | null>(null);
  const [valor, setValor] = useState("");
  const [unidad, setUnidad] = useState("");
  const [fuente, setFuente] = useState("");
  const [nota, setNota] = useState("");
  const [fichero, setFichero] = useState<File | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const objetivo = target?.objetivoId ?? "";
  const isCase = target?.isVerificationCase === true;
  const medibles = target?.medibles ?? [];
  const sinValor = medibles.length > 1;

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

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!target || !veredicto || submitting) return;
    setServerErrors([]);
    const notaLimpia = nota.trim();
    if (!notaLimpia && !fichero) {
      setFormError(t("systems.evidence.needNoteOrFile"));
      return;
    }
    let valorNum: number | null = null;
    if (!sinValor && valor.trim() !== "") {
      valorNum = Number(valor.trim().replace(",", "."));
      if (!Number.isFinite(valorNum)) {
        setFormError(t("systems.evidence.valueInvalid"));
        return;
      }
      if (!unidad.trim() || !fuente.trim()) {
        setFormError(t("systems.evidence.valueNeedsUnitSource"));
        return;
      }
    }
    if (fichero && fichero.size > MAX_FILE_BYTES) {
      setFormError(t("systems.evidence.tooLarge"));
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      const res = await addEvidence(name, version, {
        objetivo_id: target.objetivoId,
        veredicto,
        nota: notaLimpia || null,
        valor: valorNum,
        unidad: sinValor ? null : unidad.trim() || null,
        fuente: sinValor ? null : fuente.trim() || null,
        fichero,
      });
      if ("ok" in res) {
        toast.success(t("systems.evidence.done"));
        onRecorded();
        return;
      }
      if ("validationErrors" in res) {
        const msgs = res.validationErrors.map((f) => f.mensaje).filter(Boolean);
        setServerErrors(msgs.length > 0 ? msgs : [t("systems.common.none")]);
      } else {
        setServerErrors([res.conflict.mensaje || t("systems.common.none")]);
      }
    } catch (err) {
      setServerErrors([err instanceof Error ? err.message : String(err)]);
    } finally {
      setSubmitting(false);
    }
  };

  const field = (id: string, label: string, control: ReactNode) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <Label htmlFor={id} style={labelStyle}>
        {label}
      </Label>
      {control}
    </div>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o && !submitting) onClose();
      }}
    >
      <DialogContent
        className="sm:max-w-[560px]"
        style={{
          background: "var(--surface-2)",
          color: "var(--ink-primary)",
          borderRadius: 20,
          padding: 24,
          maxHeight: "90vh",
          overflowY: "auto",
          fontFamily: SANS,
        }}
      >
        <DialogHeader>
          <DialogTitle style={{ fontFamily: SANS, fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>
            {t("systems.evidence.title", { req: objetivo })}
          </DialogTitle>
          {target?.texto ? (
            <DialogDescription style={{ fontFamily: SANS, fontSize: 14, color: "var(--ink-muted)" }}>
              {target.texto}
            </DialogDescription>
          ) : null}
        </DialogHeader>

        <form onSubmit={(e) => void submit(e)} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
              <span style={labelStyle}>
                {t(isCase ? "systems.evidence.verificationCase" : "systems.evidence.requirement")}
              </span>
              <span style={{ fontFamily: MONO, fontSize: 14, lineHeight: 1.5, overflowWrap: "anywhere" }}>{objetivo}</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
              <span style={labelStyle}>{t("systems.evidence.baseline")}</span>
              <span
                title={systemName}
                style={{ fontFamily: MONO, fontSize: 14, lineHeight: 1.5, overflowWrap: "anywhere" }}
              >{`${name}@${version}`}</span>
            </div>
          </div>

          <fieldset style={{ border: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            <legend style={{ ...labelStyle, padding: 0, marginBottom: 8 }}>{t("systems.evidence.result")} *</legend>
            <div style={{ display: "flex", gap: 24 }}>
              {(["pasa", "falla"] as const).map((v) => (
                <label key={v} style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14, cursor: "pointer" }}>
                  <input
                    type="radio"
                    name={`${uid}-veredicto`}
                    value={v}
                    required
                    checked={veredicto === v}
                    onChange={() => setVeredicto(v)}
                    className={FOCUS_RING}
                  />
                  {v === "pasa" ? t("systems.evidence.meets") : t("systems.evidence.fails")}
                </label>
              ))}
            </div>
          </fieldset>

          {sinValor ? (
            <Notice tone="info">
              {t("systems.evidence.noValueNotice", {
                reqs: medibles.slice(0, MAX_MEDIBLES).join(", ") + (medibles.length > MAX_MEDIBLES ? "…" : ""),
              })}
            </Notice>
          ) : (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                {field(
                  `${uid}-valor`,
                  t("systems.evidence.value"),
                  <input
                    id={`${uid}-valor`}
                    type="text"
                    inputMode="decimal"
                    value={valor}
                    onChange={(e) => setValor(e.target.value)}
                    className={FOCUS_RING}
                    style={{ ...inputStyle, fontFamily: MONO }}
                  />,
                )}
                {field(
                  `${uid}-unidad`,
                  t("systems.evidence.unit"),
                  <input
                    id={`${uid}-unidad`}
                    type="text"
                    value={unidad}
                    onChange={(e) => setUnidad(e.target.value)}
                    className={FOCUS_RING}
                    style={{ ...inputStyle, fontFamily: MONO }}
                  />,
                )}
              </div>

              {field(
                `${uid}-fuente`,
                t("systems.evidence.source"),
                <input
                  id={`${uid}-fuente`}
                  type="text"
                  value={fuente}
                  placeholder={t("systems.evidence.sourcePh")}
                  onChange={(e) => setFuente(e.target.value)}
                  className={FOCUS_RING}
                  style={inputStyle}
                />,
              )}
            </>
          )}

          {field(
            `${uid}-fichero`,
            t("systems.evidence.attachment"),
            <input
              id={`${uid}-fichero`}
              ref={fileRef}
              type="file"
              onChange={(e) => onFile(e.target.files?.[0] ?? null)}
              className={FOCUS_RING}
              style={{ fontSize: 14, color: "var(--ink-muted)" }}
            />,
          )}

          {field(
            `${uid}-nota`,
            t("systems.evidence.note"),
            <Textarea id={`${uid}-nota`} value={nota} rows={3} onChange={(e) => setNota(e.target.value)} />,
          )}

          {target?.replaces ? (
            <Notice tone="warn">{t("systems.evidence.replaceNotice", { req: target.objetivoId })}</Notice>
          ) : null}
          <Notice tone="info">{t(isCase ? "systems.evidence.caseNotice" : "systems.evidence.notice")}</Notice>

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
            <SysButton variant="ghost" disabled={submitting} onClick={onClose}>
              {t("systems.common.cancel")}
            </SysButton>
            <SysButton type="submit" variant="primary" loading={submitting} disabled={!veredicto || !target}>
              {t("systems.evidence.submit")}
            </SysButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
