"use client";

// Revocar un registro de validación (fase 20, 20-UI-SPEC §S14, D-425). Confirmación destructiva:
// 480 px, motivo obligatorio y botón de contorno destructivo, nunca electric.
//
// - El registro no se borra: queda en el historial y el objetivo vuelve a «Pendiente».
// - La petición lleva sólo `objetivo_id` y `motivo`; el autor sale del JWT (T-20-22).
// - Errores del servidor y textos del registro como nodos de texto (T-20-21).

import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import { revokeValidation } from "@/lib/systems";
import type { ValidationRecordView } from "@/lib/systemsTypes";
import { Notice } from "@/components/phy/ui";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { serverErrorLines, shortDate } from "./ValidationDialog";
import { SysButton } from "./ui";

const SANS = "var(--quasar-font-sans)";
const MONO = "var(--quasar-font-mono)";
const REASON_MAX = 2000;
const REASON_COUNTER_FROM = 1800;

/** Registro vigente que se revoca y el objetivo al que pertenece. */
export type RevokeTarget = { objetivoId: string; record: ValidationRecordView };

export function RevokeValidationDialog({
  open,
  name,
  version,
  target,
  onClose,
  onRevoked,
}: {
  open: boolean;
  name: string;
  version: string;
  target: RevokeTarget | null;
  onClose: () => void;
  onRevoked: (objetivoId: string) => void;
}) {
  const t = useT();
  const uid = useId();
  const [motivo, setMotivo] = useState("");
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const id = target?.objetivoId ?? "";
  const accepted = target?.record.veredicto === "aceptada";
  const motivoLimpio = motivo.trim();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!target || !motivoLimpio || submitting) return;
    setServerErrors([]);
    setSubmitting(true);
    try {
      const res = await revokeValidation(name, version, { objetivo_id: target.objetivoId, motivo: motivoLimpio });
      if ("ok" in res) {
        toast.success(t("systems.valRevoke.done"));
        onRevoked(target.objetivoId);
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

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o && !submitting) onClose();
      }}
    >
      <DialogContent
        showCloseButton={!submitting}
        className="sm:max-w-[480px]"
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
          <DialogTitle style={{ fontFamily: SANS, fontSize: 20, fontWeight: 600, lineHeight: 1.2, overflowWrap: "anywhere" }}>
            {t(accepted ? "systems.valRevoke.titleAccept" : "systems.valRevoke.titleReject", { id })}
          </DialogTitle>
          <DialogDescription style={{ fontFamily: SANS, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
            {t("systems.valRevoke.body", {
              author: target?.record.autor || "—",
              date: shortDate(target?.record.fecha),
              id,
            })}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void submit(e)} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <Label
              htmlFor={`${uid}-motivo`}
              style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" }}
            >
              {t("systems.valRevoke.reason")} *
            </Label>
            <Textarea
              id={`${uid}-motivo`}
              value={motivo}
              rows={2}
              required
              aria-required="true"
              maxLength={REASON_MAX}
              onChange={(e) => setMotivo(e.target.value)}
              style={{ background: "var(--sys-rail)" }}
            />
            {motivo.length >= REASON_COUNTER_FROM ? (
              <span style={{ alignSelf: "flex-end", fontFamily: MONO, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
                {t("systems.sign.counter", { n: motivo.length })}
              </span>
            ) : null}
          </div>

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
              {t("systems.valRevoke.keep")}
            </SysButton>
            <SysButton type="submit" variant="danger-outline" loading={submitting} disabled={!target || !motivoLimpio}>
              {submitting ? t("systems.valRevoke.revoking") : t("systems.valRevoke.confirm")}
            </SysButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
