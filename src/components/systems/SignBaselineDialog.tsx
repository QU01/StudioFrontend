"use client";

// Firmar la baseline (fase 17, UI-SPEC §S10, D-347, D-300, D-301, SYS-29).
//
// - Segunda llave del two-key: la primera es G6 en verde (la comprueba el servidor), la segunda es
//   esta confirmación humana sobre el hash que vio la persona (D-301).
// - Al abrirse se congela una foto `{campaignId, sha, verdict}`: es lo «revisado» y lo único que se
//   envía (T-17-35). El servidor recalcula con ese `campaign_id` y rechaza con 409
//   `veredicto_obsoleto` si el hash ya no es el mismo; entonces se enseñan los dos hashes y no se
//   firma hasta «Revisar de nuevo», que sustituye la foto por la nueva.
// - El cuerpo no lleva autor: la identidad sale del JWT (T-17-36). El firmante mostrado es el
//   usuario de `auth/me`; el aviso de autolanzamiento compara `campana.lanzada_por` con su id
//   (el servidor lo registra después como `misma_persona`, T-17-37).
// - La aprobación sólo se da por registrada cuando el servidor la acepta. Los mensajes del
//   servidor se muestran como texto.

import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { CircleCheck, CircleX, Circle } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import { approveBaseline, evaluateVerdict } from "@/lib/systems";
import { firstNotGreen, gateDisplay, signAvailability, truncHash } from "@/lib/systemsModel";
import type { ApprovalEntry, Verdict } from "@/lib/systemsTypes";
import { useAuth } from "@/components/auth/AuthContext";
import { Notice } from "@/components/phy/ui";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { StatusChip, SysButton } from "./ui";

const SANS = "var(--quasar-font-sans)";
const MONO = "var(--quasar-font-mono)";
const NOTE_MAX = 2000;
const COUNTER_FROM = 1800;

const labelStyle: CSSProperties = { fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };
const valueStyle: CSSProperties = { fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)", overflowWrap: "anywhere", margin: 0 };

/** Lo revisado: se envía tal cual. */
type Snapshot = { campaignId: string | null; sha: string | null; verdict: Verdict };

type SignState =
  | { kind: "review" }
  | { kind: "signing" }
  | { kind: "stale"; before: string; fresh: Verdict }
  | { kind: "noLonger"; message: string }
  | { kind: "rejected"; message: string };

type Translate = ReturnType<typeof useT>;

function snapshotOf(v: Verdict): Snapshot {
  return { campaignId: v.campana?.campaign_id ?? null, sha: v.veredicto_sha256 ?? null, verdict: v };
}

/** «{gate} · {campo} · {motivo}» por cada dispensa efectiva del veredicto. */
function waiverLines(v: Verdict): string[] {
  if (!Array.isArray(v.dispensas)) return [];
  return v.dispensas.map((d) => {
    const r = (d && typeof d === "object" ? d : {}) as Record<string, unknown>;
    const str = (x: unknown) => (typeof x === "string" && x ? x : "—");
    return `${str(r.gate)} · ${str(r.campo)} · ${str(r.motivo)}`;
  });
}

/** Motivo por el que un veredicto recargado ya no se puede firmar. */
function noLongerMessage(t: Translate, v: Verdict): string {
  const { reason } = signAvailability(v);
  if (reason?.kind === "gate") return t("systems.sign.noLonger", { gate: reason.gate });
  if (reason?.kind === "noCampaign") return t("systems.gates.signNoCampaign");
  if (reason?.kind === "approved") return t("systems.sign.alreadyApproved");
  const gate = firstNotGreen(v.gates ?? []);
  return gate ? t("systems.sign.noLonger", { gate }) : t("systems.gates.signNotApprovable");
}

export function SignBaselineDialog({
  open,
  name,
  version,
  systemName,
  verdict,
  onClose,
  onApproved,
}: {
  open: boolean;
  name: string;
  version: string;
  systemName: string;
  /** Veredicto listo y firmable al abrir; el diálogo se remonta (`key`) en cada apertura. */
  verdict: Verdict;
  /** `verdictChanged`: el diálogo vio un veredicto distinto del que tiene el espacio de trabajo. */
  onClose: (verdictChanged: boolean) => void;
  onApproved: (entry: ApprovalEntry) => void;
}) {
  const t = useT();
  const uid = useId();
  const { user } = useAuth();
  const [snap, setSnap] = useState<Snapshot>(() => snapshotOf(verdict));
  const [state, setState] = useState<SignState>({ kind: "review" });
  const [nota, setNota] = useState("");
  const [changed, setChanged] = useState(false);

  const signing = state.kind === "signing";
  const v = snap.verdict;
  const close = () => {
    if (!signing) onClose(changed);
  };

  /** Recarga el veredicto con la misma campaña; `null` (y estado `rejected`) si no se pudo. */
  const reload = async (): Promise<Verdict | null> => {
    try {
      const res = await evaluateVerdict(name, version, snap.campaignId);
      if ("ok" in res) {
        setChanged(true);
        return res.verdict;
      }
      const message = "notFound" in res ? res.notFound : res.conflict.map((f) => f.mensaje).filter(Boolean).join(" ");
      setState({ kind: "rejected", message: t("systems.sign.rejected", { message: message || t("systems.common.none") }) });
    } catch (err) {
      setState({ kind: "rejected", message: t("systems.sign.rejected", { message: err instanceof Error ? err.message : String(err) }) });
    }
    return null;
  };

  const confirm = async () => {
    if (!snap.sha || !snap.campaignId || signing) return;
    setState({ kind: "signing" });
    try {
      const res = await approveBaseline(name, version, {
        veredicto_sha256: snap.sha,
        campaign_id: snap.campaignId,
        nota: nota.trim() ? nota : null,
      });
      if ("ok" in res) {
        toast.success(t("systems.sign.done"));
        onApproved(res.entry);
        return;
      }
      if ("conflict" in res && res.conflict.regla === "veredicto_obsoleto") {
        const fresh = await reload();
        if (fresh) setState({ kind: "stale", before: snap.sha, fresh });
        return;
      }
      if ("conflict" in res && res.conflict.regla === "g6_no_verde") {
        const fresh = await reload();
        if (fresh) {
          setSnap(snapshotOf(fresh));
          setState({ kind: "noLonger", message: noLongerMessage(t, fresh) });
        }
        return;
      }
      const msgs =
        "conflict" in res ? [res.conflict.mensaje] : res.validationErrors.map((f) => f.mensaje);
      const message = msgs.filter(Boolean).join(" ") || t("systems.common.none");
      setState({ kind: "rejected", message: t("systems.sign.rejected", { message }) });
    } catch (err) {
      setState({ kind: "rejected", message: t("systems.sign.rejected", { message: err instanceof Error ? err.message : String(err) }) });
    }
  };

  /** Sustituye la foto por el veredicto nuevo y repinta gates, dispensas y hash. */
  const reReview = () => {
    if (state.kind !== "stale") return;
    const fresh = state.fresh;
    setSnap(snapshotOf(fresh));
    if (signAvailability(fresh).canSign) setState({ kind: "review" });
    else setState({ kind: "noLonger", message: noLongerMessage(t, fresh) });
  };

  const waivers = waiverLines(v);
  const lanzadaPor = v.campana?.lanzada_por;
  const selfLaunch = user != null && lanzadaPor != null && String(lanzadaPor) === String(user.id);
  const terminal = state.kind === "noLonger";
  const canConfirm = (state.kind === "review" || state.kind === "rejected") && !!snap.sha && !!snap.campaignId;

  const row = (label: string, value: ReactNode, mono: boolean, title?: string) => (
    <>
      <dt style={labelStyle}>{label}</dt>
      <dd style={{ ...valueStyle, fontFamily: mono ? MONO : SANS }} title={title}>
        {value}
      </dd>
    </>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        // Firmando no se cierra ni con Esc ni pulsando fuera.
        if (!o) close();
      }}
    >
      <DialogContent
        showCloseButton={!signing}
        className="sm:max-w-[640px]"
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
          <DialogTitle style={{ fontFamily: SANS, fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>
            {t("systems.sign.title")}
          </DialogTitle>
        </DialogHeader>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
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
            {row(t("systems.sign.baseline"), `${systemName} · ${version}`, false)}
            {row(t("systems.sign.campaign"), snap.campaignId ?? t("systems.common.none"), true)}
            {row(t("systems.sign.verdict"), `sha256 ${truncHash(snap.sha)}`, true, snap.sha ?? undefined)}
            {row(t("systems.sign.signer"), user?.username || t("systems.common.none"), false)}
            {/* 2.0 (fase 20, §S10): resumen de la Matriz de Validación de la foto revisada; en 1.0/1.1 no hay clave. */}
            {v.validacion
              ? row(
                  t("systems.sign.validation"),
                  `${t("systems.sign.validationValue", {
                    v: v.validacion.resumen.n_acordadas_validadas,
                    a: v.validacion.resumen.n_acordadas,
                  })}${
                    v.validacion.resumen.n_heredadas > 0
                      ? ` ${t("systems.sign.inherited", { h: v.validacion.resumen.n_heredadas })}`
                      : ""
                  }`,
                  false,
                )
              : null}
          </dl>

          <ul aria-label="G1–G6" style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexWrap: "wrap", gap: 8 }}>
            {(v.gates ?? []).map((g) => {
              const d = gateDisplay(g);
              const spec =
                d === "pasa"
                  ? { tone: "success" as const, icon: CircleCheck, label: t("systems.gates.pass") }
                  : d === "bloqueado"
                    ? { tone: "error" as const, icon: CircleX, label: t("systems.gates.blocked") }
                    : { tone: "neutral" as const, icon: Circle, label: t("systems.gates.pending") };
              return (
                <li key={g.gate}>
                  <StatusChip tone={spec.tone} icon={spec.icon} label={`${g.gate} · ${spec.label}`} title={g.nombre} />
                </li>
              );
            })}
          </ul>

          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={labelStyle}>{t("systems.sign.waivers", { n: waivers.length })}</span>
            {waivers.length === 0 ? (
              <span style={{ ...valueStyle, color: "var(--ink-muted)" }}>{t("systems.sign.noWaivers")}</span>
            ) : (
              <ul style={{ margin: 0, paddingLeft: 16, display: "flex", flexDirection: "column", gap: 2 }}>
                {waivers.map((w, i) => (
                  <li key={i} style={{ ...valueStyle, fontSize: 12, lineHeight: 1.4, fontFamily: MONO }}>
                    {w}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {selfLaunch ? <Notice tone="warn">{t("systems.sign.selfLaunch")}</Notice> : null}

          {state.kind === "stale" ? (
            <div role="alert">
              <Notice tone="warn">
                {t("systems.sign.stale", {
                  before: truncHash(state.before),
                  now: truncHash(state.fresh.veredicto_sha256),
                })}
              </Notice>
            </div>
          ) : null}
          {state.kind === "noLonger" || state.kind === "rejected" ? (
            <div role="alert">
              <Notice tone="err">{state.message}</Notice>
            </div>
          ) : null}

          {!terminal ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <label htmlFor={`${uid}-nota`} style={labelStyle}>
                {t("systems.sign.note")}
              </label>
              <Textarea
                id={`${uid}-nota`}
                value={nota}
                rows={2}
                maxLength={2000}
                disabled={signing}
                aria-describedby={nota.length >= COUNTER_FROM ? `${uid}-counter` : undefined}
                onChange={(e) => setNota(e.target.value.slice(0, NOTE_MAX))}
                style={{ background: "var(--sys-rail)" }}
              />
              {nota.length >= COUNTER_FROM ? (
                <span id={`${uid}-counter`} aria-live="polite" style={{ ...labelStyle, fontWeight: 400, alignSelf: "flex-end" }}>
                  {t("systems.sign.counter", { n: nota.length })}
                </span>
              ) : null}
            </div>
          ) : null}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            {terminal ? (
              <SysButton variant="secondary" onClick={close}>
                {t("systems.sign.close")}
              </SysButton>
            ) : (
              <>
                <SysButton variant="ghost" disabled={signing} onClick={close}>
                  {t("systems.sign.cancel")}
                </SysButton>
                {state.kind === "stale" ? (
                  <SysButton variant="secondary" onClick={reReview}>
                    {t("systems.sign.reReview")}
                  </SysButton>
                ) : null}
                <SysButton variant="primary" loading={signing} disabled={!canConfirm} onClick={() => void confirm()}>
                  {signing ? t("systems.sign.signing") : t("systems.sign.confirm")}
                </SysButton>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
