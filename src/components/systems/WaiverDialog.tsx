"use client";

// Solicitar dispensa (fase 17, UI-SPEC §S9, D-345, D-290, D-291, D-301).
//
// - Sólo se abre desde una causa dispensable de G1/G2, que trae el aviso exacto
//   `{gate, regla, campo, termino}`: esa clave va de solo lectura y tal cual al servidor, que
//   rechaza con `dispensa_sin_aviso`/`dispensa_no_admitida` lo que no case (T-17-32).
// - `termino` forma parte de la clave (reconciliación 2 de 17-09): se muestra como «Término
//   señalado» y se oculta si es nulo. La persona sólo escribe el motivo.
// - No hay campo de autor: el servidor lo toma del JWT (D-301, T-17-30).
// - Los mensajes del servidor se muestran como texto (T-17-34).

import { useId, useState, type CSSProperties, type FormEvent } from "react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import { addWaiver } from "@/lib/systems";
import type { CauseWaiverHint } from "@/lib/systemsTypes";
import { Notice } from "@/components/phy/ui";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SysButton } from "./ui";

const SANS = "var(--quasar-font-sans)";
const MONO = "var(--quasar-font-mono)";

const labelStyle: CSSProperties = { fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };

export function WaiverDialog({
  open,
  name,
  version,
  aviso,
  onClose,
  onRecorded,
}: {
  open: boolean;
  name: string;
  version: string;
  /** Aviso exacto de la causa dispensable; `null` con el diálogo cerrado. */
  aviso: CauseWaiverHint | null;
  onClose: () => void;
  onRecorded: () => void;
}) {
  const t = useT();
  const uid = useId();
  const [motivo, setMotivo] = useState("");
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const reason = motivo.trim();
    if (!aviso || !reason || submitting) return;
    setServerErrors([]);
    setSubmitting(true);
    try {
      const res = await addWaiver(name, version, {
        gate: aviso.gate,
        regla: aviso.regla,
        campo: aviso.campo,
        termino: aviso.termino,
        motivo: reason,
      });
      if ("ok" in res) {
        toast.success(t("systems.waiver.done"));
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

  const readOnly = (label: string, value: string, mono: boolean) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <span style={labelStyle}>{label}</span>
      <span
        style={{
          fontFamily: mono ? MONO : SANS,
          fontSize: 14,
          lineHeight: 1.5,
          color: "var(--ink-primary)",
          overflowWrap: "anywhere",
        }}
      >
        {value}
      </span>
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
            {t("systems.waiver.title", { gate: aviso?.gate ?? "" })}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={(e) => void submit(e)} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 12 }}>
            {readOnly(t("systems.waiver.gate"), aviso?.gate ?? "", false)}
            {readOnly(t("systems.waiver.rule"), aviso?.regla ?? "", true)}
          </div>
          {readOnly(t("systems.waiver.field"), aviso?.campo ?? "", true)}
          {aviso?.termino ? readOnly(t("systems.waiver.term"), aviso.termino, true) : null}

          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <Label htmlFor={`${uid}-motivo`} style={labelStyle}>
              {t("systems.waiver.reason")} *
            </Label>
            <Textarea
              id={`${uid}-motivo`}
              value={motivo}
              rows={4}
              required
              onChange={(e) => setMotivo(e.target.value)}
            />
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
            <SysButton variant="ghost" disabled={submitting} onClick={onClose}>
              {t("systems.common.cancel")}
            </SysButton>
            <SysButton type="submit" variant="primary" loading={submitting} disabled={!aviso || !motivo.trim()}>
              {t("systems.waiver.submit")}
            </SysButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
