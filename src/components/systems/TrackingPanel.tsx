"use client";

// Segmento «Seguimiento» de la pestaña «Gestión técnica» (fase 25, SYS-67; D-510, D-511, D-512, D-513, D-516,
// D-520, D-522).
//
// - D-510: hallazgos de revisión (RID) que valen para la versión, con su gate, severidad, criterio afectado, acción
//   de cierre y estado. Una semilla de la spec sin registro sale «Sin registrar» (`hallazgo_sin_registro`) con
//   «Registrar», que la abre en el registro con el id y los campos de la semilla (A-25-17): sólo un RID registrado
//   bloquea un gate. Los avisos de paquetes pendientes y tendencias desfavorables ofrecen «Abrir hallazgo»
//   precargado con el elemento; la persona elige gate, criterio, severidad y acción de cierre.
// - D-511: cerrar un hallazgo pide la acción realizada, evidencia verificable (un fichero o una entrada de evidencia,
//   un registro de validación o una campaña existentes) y una confirmación explícita. Los rechazos
//   `cierre_sin_accion`, `cierre_sin_evidencia`, `cierre_sin_confirmacion` y `riesgo_aceptado_no_es_evidencia`
//   salen con su texto y el mensaje del servidor. Un cierre escrito sólo en la spec no cuenta
//   (`hallazgo_cierre_sin_registro`): el hallazgo sigue abierto y se avisa.
// - D-516: un RID heredado de una versión anterior del linaje lleva la versión en la que se abrió.
// - 26-11 (D-536): el hallazgo se abre en cualquiera de los gates del sistema (`lifecycleGateIds`) y, si el gate
//   declara criterios, se elige uno de ellos. El de un gate que esta versión ya no tiene sale en G6 con su gate de
//   origen (`gate_origen`); si ese gate iba después de G6, sale sin gate y sólo avisa (D-552). También sale en G6
//   el de un gate que la versión ha movido detrás de G6 (`hallazgo_gate_movido`).
// - D-512: paquetes de trabajo con responsable, entregable, nodos del árbol y estado; sólo se ofrecen las
//   transiciones permitidas (espejo de `work_packages.TRANSICIONES`) y el servidor las vuelve a comprobar.
// - D-513 / D-520: cada medida con sus dos valores y su unidad, si se acerca o se aleja del objetivo, si cumplía el
//   umbral antes y ahora, y la causa cuando no hay tendencia. Sin predecesora registrada se dice y se ofrece
//   «Comparar con la versión anterior por número», que pide la tendencia con `inferir` y la marca como inferida.
// - D-522: carga, error y «Reintentar» como `VariantComparison`/`ImpactView`; primitivas de `ui.tsx`; textos de
//   `i18n/systems.ts` (D-162).
//
// Amenazas:
// - T-25-2201: el diálogo de cierre exige acción, evidencia y confirmación antes de enviar; el servidor aplica D-511
//   de todos modos y nunca viaja un autor (sale del JWT).
// - T-25-2202: la predecesora inferida sólo se pide a petición expresa y siempre sale marcada como inferida.
// - T-25-2203: textos de los RID, nombres de fichero, valores y mensajes del servidor sólo como nodos de texto.

import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { CircleAlert, CircleCheck, CircleDot, History, Plus, RefreshCw, TrendingDown, TrendingUp } from "lucide-react";
import { useLocale, useT, type Translate } from "@/lib/i18n";
import { SystemsApiError, addReviewEvent, addWorkPackageEvent, closeReview, getMeasures, getTracking } from "@/lib/systems";
import { formatNumber, lifecycleGateCriteria, lifecycleGateIds, ruleCopyKey, trendSummary } from "@/lib/systemsModel";
import type {
  Finding,
  Gate,
  MeasureTrend,
  MeasuresView,
  ReviewEvidenceKind,
  ReviewItemView,
  ReviewSeverity,
  SystemSpecJson,
  TrackingView,
  WorkPackageState,
  WorkPackageView,
} from "@/lib/systemsTypes";
import { Notice } from "@/components/phy/ui";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { FindingList } from "./ThreeWayResolution";
import { FOCUS_RING, StatusChip, SysButton, SysCard, TONES, type Tone } from "./ui";

const SANS = "var(--quasar-font-sans)";
const MONO = "var(--quasar-font-mono)";
const H3: CSSProperties = { margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" };
const H4: CSSProperties = { margin: 0, fontSize: 14, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" };
const HINT: CSSProperties = { margin: 0, fontSize: 12, lineHeight: 1.45, color: "var(--ink-muted)" };
const LABEL: CSSProperties = { fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };
const TEXT: CSSProperties = { fontSize: 13, lineHeight: 1.45, color: "var(--ink-primary)", overflowWrap: "anywhere" };
const INPUT: CSSProperties = {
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
const TH: CSSProperties = {
  textAlign: "left",
  padding: "8px 10px",
  fontSize: 12,
  fontWeight: 600,
  lineHeight: 1.4,
  color: "var(--ink-muted)",
  borderBottom: "1px solid var(--sys-divider)",
};
const TD: CSSProperties = {
  padding: "8px 10px",
  fontSize: 13,
  lineHeight: 1.45,
  color: "var(--ink-primary)",
  borderBottom: "1px solid var(--sys-divider)",
  verticalAlign: "top",
  wordBreak: "break-word",
};

const SEVERITIES: readonly ReviewSeverity[] = ["bloqueante", "mayor", "menor", "observacion"];
/** Formato de un id de la spec (`qse_core.spec.ID_PATTERN`). */
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/** Tope de un texto de la spec (`qse_core.spec.MAX_TEXT`). */
const MAX_TEXT = 2000;
/** Tope del adjunto de un cierre (`human_records.MAX_EVIDENCE_BYTES`). */
const MAX_FILE_BYTES = 5_000_000;

/** Rechazos D-511 del cierre: el diálogo los pinta con su texto de regla y el mensaje del servidor. */
const CLOSE_REFUSALS = [
  "cierre_sin_accion",
  "cierre_sin_evidencia",
  "cierre_sin_confirmacion",
  "riesgo_aceptado_no_es_evidencia",
] as const;
type CloseRefusal = (typeof CLOSE_REFUSALS)[number];
const CLOSE_REFUSAL_SET: ReadonlySet<string> = new Set(CLOSE_REFUSALS);

/** Los rechazos D-511 primero, en el orden del servidor; después el resto (p. ej. `evidencia_inexistente`). */
function closureRefusalsFirst(findings: readonly Finding[]): Finding[] {
  return [...findings.filter((f) => CLOSE_REFUSAL_SET.has(f.regla)), ...findings.filter((f) => !CLOSE_REFUSAL_SET.has(f.regla))];
}

/** Transiciones permitidas de un paquete (espejo de `work_packages.TRANSICIONES`; `retirado` es terminal). */
const TRANSITIONS: Record<WorkPackageState, readonly WorkPackageState[]> = {
  pendiente: ["en_curso", "retirado"],
  en_curso: ["hecho", "bloqueado", "retirado"],
  bloqueado: ["en_curso", "retirado"],
  hecho: ["en_curso"],
  retirado: [],
};

const PACKAGE_TONE: Record<WorkPackageState, Tone> = {
  pendiente: "neutral",
  en_curso: "info",
  hecho: "success",
  bloqueado: "error",
  retirado: "removed",
};

const SEVERITY_TONE: Record<ReviewSeverity, Tone> = {
  bloqueante: "error",
  mayor: "warning",
  menor: "info",
  observacion: "neutral",
};

/** Avisos del seguimiento que se pueden convertir en un RID. */
const NOTICE_RULES: ReadonlySet<string> = new Set(["paquete_pendiente", "tendencia_desfavorable"]);

type Load = { status: "loading" } | { status: "error" } | { status: "ready"; data: TrackingView };
type Inferred = { status: "idle" } | { status: "loading" } | { status: "error" } | { status: "ready"; data: MeasuresView };

/** Precarga del diálogo de apertura: desde un aviso (con el elemento) o en blanco. */
type OpenPrefill = { fromId: string | null; refIds: string[]; descripcion: string };

function findingFromError(err: unknown): Finding {
  if (err instanceof SystemsApiError) return { campo: "", regla: err.code, mensaje: err.message };
  return { campo: "", regla: "", mensaje: err instanceof Error ? err.message : String(err) };
}

function findingsOf(res: { validationErrors: Finding[] } | { conflict: Finding }): Finding[] {
  return "validationErrors" in res ? res.validationErrors : [res.conflict];
}

function shortDate(fecha: string | null | undefined): string {
  if (!fecha) return "—";
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(fecha);
  return m ? `${m[1]} ${m[2]}` : fecha;
}

function who(t: Translate, autor: unknown): string {
  return autor === null || autor === undefined || autor === "" ? "—" : t("systems.tracking.who", { id: String(autor) });
}

function ridField(id: string): string {
  return `review_items[${id}]`;
}

/** Siguiente id libre `RID-NNN` (sólo una sugerencia: la persona puede cambiarlo). */
function nextRidId(existing: readonly string[]): string {
  const taken = new Set(existing);
  for (let n = existing.length + 1; n < 10_000; n++) {
    const id = `RID-${String(n).padStart(3, "0")}`;
    if (!taken.has(id)) return id;
  }
  return "RID-NEW";
}

function evidenceRef(evidencia: Record<string, unknown>): string {
  const pick = (k: string) => (typeof evidencia[k] === "string" ? (evidencia[k] as string) : null);
  const nombre = pick("nombre");
  const sha = pick("sha256");
  const cid = pick("campaign_id");
  if (cid) return cid;
  if (nombre && sha) return `${nombre} · ${sha.slice(0, 12)}`;
  return sha ? sha.slice(0, 12) : "—";
}

function Field({ id, label, children, hint }: { id: string; label: string; children: ReactNode; hint?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <Label htmlFor={id} style={LABEL}>
        {label}
      </Label>
      {children}
      {hint ? <span style={HINT}>{hint}</span> : null}
    </div>
  );
}

const DIALOG_STYLE: CSSProperties = {
  background: "var(--surface-2)",
  color: "var(--ink-primary)",
  borderRadius: 20,
  padding: 24,
  maxHeight: "90vh",
  overflowY: "auto",
  fontFamily: SANS,
};

// ── Abrir un hallazgo ────────────────────────────────────────────────────────

function OpenRidDialog({
  name,
  version,
  spec,
  gates,
  prefill,
  existingIds,
  onClose,
  onDone,
}: {
  name: string;
  version: string;
  spec: SystemSpecJson;
  gates: readonly Gate[] | null;
  prefill: OpenPrefill;
  existingIds: readonly string[];
  onClose: () => void;
  onDone: (id: string) => void;
}) {
  const t = useT();
  const uid = useId();
  const [ridId, setRidId] = useState(() => nextRidId(existingIds));
  const [gate, setGate] = useState<string>("G1");
  const [criterio, setCriterio] = useState("");
  const [titulo, setTitulo] = useState("");
  const [severidad, setSeveridad] = useState<ReviewSeverity>("bloqueante");
  const [accion, setAccion] = useState("");
  const [descripcion, setDescripcion] = useState(prefill.descripcion);
  const [elementos, setElementos] = useState(prefill.refIds.join(", "));
  const [formError, setFormError] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<Finding[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // D-536: los gates del sistema. Si el elegido declara criterios, el servidor exige uno de ellos por su id.
  const gateIds = lifecycleGateIds(spec, gates);
  const gateNames = new Map((spec.lifecycle?.gates ?? []).map((g) => [g.id, g.nombre]));
  const criterios = lifecycleGateCriteria(spec, gate);
  const changeGate = (next: string) => {
    if (criterios.length > 0 || lifecycleGateCriteria(spec, next).length > 0) setCriterio("");
    setGate(next);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setServerErrors([]);
    const id = ridId.trim();
    if (!ID_RE.test(id)) return setFormError(t("systems.tracking.openDialog.needId"));
    if (!titulo.trim()) return setFormError(t("systems.tracking.openDialog.needTitle"));
    if (severidad === "bloqueante" && !criterio.trim()) return setFormError(t("systems.tracking.openDialog.needCriterion"));
    if (!accion.trim()) return setFormError(t("systems.tracking.openDialog.needAction"));
    setFormError(null);
    const refIds = elementos
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    setSubmitting(true);
    try {
      const res = await addReviewEvent(name, version, {
        accion: "abrir",
        rid_id: id,
        gate,
        criterio: criterio.trim() || null,
        titulo: titulo.trim(),
        descripcion: descripcion.trim() || null,
        severidad,
        accion_propuesta: accion.trim(),
        ref_ids: refIds,
      });
      if ("ok" in res) {
        toast.success(t("systems.tracking.openDialog.done", { id }));
        onDone(id);
        return;
      }
      setServerErrors(findingsOf(res));
    } catch (err) {
      setServerErrors([findingFromError(err)]);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !submitting) onClose();
      }}
    >
      <DialogContent className="sm:max-w-[620px]" style={DIALOG_STYLE}>
        <DialogHeader>
          <DialogTitle style={{ fontFamily: SANS, fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>
            {t("systems.tracking.openDialog.title")}
          </DialogTitle>
          <DialogDescription style={{ fontFamily: SANS, fontSize: 14, color: "var(--ink-muted)" }}>
            {t("systems.tracking.openDialog.description", { ref: `${name}@${version}` })}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {prefill.fromId ? <Notice tone="info">{t("systems.tracking.openDialog.fromNotice", { id: prefill.fromId })}</Notice> : null}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
            <Field id={`${uid}-id`} label={`${t("systems.tracking.openDialog.id")} *`}>
              <input
                id={`${uid}-id`}
                type="text"
                value={ridId}
                maxLength={64}
                onChange={(e) => setRidId(e.target.value)}
                className={FOCUS_RING}
                style={{ ...INPUT, fontFamily: MONO }}
              />
            </Field>
            <Field id={`${uid}-gate`} label={`${t("systems.tracking.openDialog.gate")} *`}>
              <select id={`${uid}-gate`} value={gate} onChange={(e) => changeGate(e.target.value)} className={FOCUS_RING} style={INPUT}>
                {gateIds.map((g) => (
                  <option key={g} value={g}>
                    {gateNames.has(g) ? `${g} · ${gateNames.get(g)}` : g}
                  </option>
                ))}
              </select>
            </Field>
            <Field id={`${uid}-sev`} label={`${t("systems.tracking.openDialog.severity")} *`}>
              <select
                id={`${uid}-sev`}
                value={severidad}
                onChange={(e) => setSeveridad(e.target.value as ReviewSeverity)}
                className={FOCUS_RING}
                style={INPUT}
              >
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {t(`systems.tracking.rids.severity.${s}`)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field id={`${uid}-title`} label={`${t("systems.tracking.openDialog.titleField")} *`}>
            <input
              id={`${uid}-title`}
              type="text"
              value={titulo}
              maxLength={MAX_TEXT}
              onChange={(e) => setTitulo(e.target.value)}
              className={FOCUS_RING}
              style={INPUT}
            />
          </Field>
          <Field
            id={`${uid}-crit`}
            label={`${t("systems.tracking.openDialog.criterion")}${severidad === "bloqueante" ? " *" : ""}`}
          >
            {criterios.length > 0 ? (
              <select
                id={`${uid}-crit`}
                value={criterio}
                onChange={(e) => setCriterio(e.target.value)}
                className={FOCUS_RING}
                style={INPUT}
              >
                <option value="">{t("systems.tracking.openDialog.chooseCriterion")}</option>
                {criterios.map((c) => (
                  <option key={c.id} value={c.id}>
                    {`${c.id} · ${c.texto}`}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={`${uid}-crit`}
                type="text"
                value={criterio}
                maxLength={MAX_TEXT}
                onChange={(e) => setCriterio(e.target.value)}
                className={FOCUS_RING}
                style={INPUT}
              />
            )}
          </Field>
          <Field id={`${uid}-action`} label={`${t("systems.tracking.openDialog.action")} *`}>
            <Textarea id={`${uid}-action`} value={accion} rows={2} maxLength={MAX_TEXT} onChange={(e) => setAccion(e.target.value)} />
          </Field>
          <Field id={`${uid}-desc`} label={t("systems.tracking.openDialog.descriptionField")}>
            <Textarea
              id={`${uid}-desc`}
              value={descripcion}
              rows={2}
              maxLength={MAX_TEXT}
              onChange={(e) => setDescripcion(e.target.value)}
            />
          </Field>
          <Field id={`${uid}-refs`} label={t("systems.tracking.openDialog.elements")} hint={t("systems.tracking.openDialog.elementsHint")}>
            <input
              id={`${uid}-refs`}
              type="text"
              value={elementos}
              onChange={(e) => setElementos(e.target.value)}
              className={FOCUS_RING}
              style={{ ...INPUT, fontFamily: MONO }}
            />
          </Field>
          {formError ? (
            <div role="alert">
              <Notice tone="err">{formError}</Notice>
            </div>
          ) : null}
          {serverErrors.length > 0 ? (
            <div role="alert">
              <FindingList findings={serverErrors} title={t("systems.tracking.serverRefused")} />
            </div>
          ) : null}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <SysButton variant="ghost" disabled={submitting} onClick={onClose}>
              {t("systems.common.cancel")}
            </SysButton>
            <SysButton type="submit" variant="primary" loading={submitting}>
              {t("systems.tracking.openDialog.submit")}
            </SysButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Cerrar un hallazgo (D-511) ───────────────────────────────────────────────

type EvidenceChoice = ReviewEvidenceKind;

function CloseRidDialog({
  name,
  version,
  rid,
  onClose,
  onDone,
}: {
  name: string;
  version: string;
  rid: ReviewItemView;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const uid = useId();
  const [accion, setAccion] = useState("");
  const [kind, setKind] = useState<EvidenceChoice>("fichero");
  const [ref, setRef] = useState("");
  const [fichero, setFichero] = useState<File | null>(null);
  const [confirmo, setConfirmo] = useState(false);
  const [refusals, setRefusals] = useState<Finding[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const local = (regla: CloseRefusal | "evidencia_demasiado_grande", mensaje: string): Finding => ({ campo: "", regla, mensaje });

  const onFile = (file: File | null) => {
    setRefusals([]);
    if (file && file.size > MAX_FILE_BYTES) {
      setFichero(null);
      if (fileRef.current) fileRef.current.value = "";
      setRefusals([local("evidencia_demasiado_grande", t("systems.tracking.closeDialog.tooLarge"))]);
      return;
    }
    setFichero(file);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    // T-25-2201: acción, evidencia y confirmación antes de enviar, con los mismos códigos que el servidor.
    const pending: Finding[] = [];
    const ruleText = (r: CloseRefusal) => t(ruleCopyKey(r) ?? r);
    if (!accion.trim()) pending.push(local("cierre_sin_accion", ruleText("cierre_sin_accion")));
    const hasEvidence = kind === "fichero" ? fichero !== null : ref.trim() !== "";
    if (!hasEvidence) pending.push(local("cierre_sin_evidencia", ruleText("cierre_sin_evidencia")));
    if (!confirmo) pending.push(local("cierre_sin_confirmacion", ruleText("cierre_sin_confirmacion")));
    if (pending.length > 0) {
      setRefusals(pending);
      return;
    }
    setRefusals([]);
    setSubmitting(true);
    try {
      const res = await closeReview(name, version, rid.id, {
        accion_realizada: accion.trim(),
        confirmo,
        evidencia_tipo: kind === "fichero" ? null : kind,
        evidencia_ref: kind === "fichero" ? null : ref.trim(),
        fichero: kind === "fichero" ? fichero : null,
      });
      if ("ok" in res) {
        toast.success(t("systems.tracking.closeDialog.done", { id: rid.id }));
        onDone();
        return;
      }
      setRefusals(closureRefusalsFirst(findingsOf(res)));
    } catch (err) {
      setRefusals([findingFromError(err)]);
    } finally {
      setSubmitting(false);
    }
  };

  const kinds: EvidenceChoice[] = ["fichero", "evidencia", "validacion", "campana"];

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !submitting) onClose();
      }}
    >
      <DialogContent className="sm:max-w-[580px]" style={DIALOG_STYLE}>
        <DialogHeader>
          <DialogTitle style={{ fontFamily: SANS, fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>
            {t("systems.tracking.closeDialog.title", { id: rid.id })}
          </DialogTitle>
          <DialogDescription style={{ fontFamily: SANS, fontSize: 14, color: "var(--ink-muted)" }}>
            {t("systems.tracking.closeDialog.description")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            {rid.titulo ? <span style={{ ...TEXT, fontWeight: 600 }}>{rid.titulo}</span> : null}
            {rid.accion_propuesta ? (
              <span style={TEXT}>
                {t("systems.tracking.rids.action")}: {rid.accion_propuesta}
              </span>
            ) : null}
          </div>
          <Field id={`${uid}-accion`} label={`${t("systems.tracking.closeDialog.actionTaken")} *`}>
            <Textarea id={`${uid}-accion`} value={accion} rows={3} maxLength={MAX_TEXT} onChange={(e) => setAccion(e.target.value)} />
          </Field>
          <fieldset style={{ border: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
            <legend style={{ ...LABEL, padding: 0, marginBottom: 6 }}>{t("systems.tracking.closeDialog.evidence")} *</legend>
            {kinds.map((k) => (
              <label key={k} style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14, cursor: "pointer" }}>
                <input
                  type="radio"
                  name={`${uid}-kind`}
                  value={k}
                  checked={kind === k}
                  onChange={() => {
                    setKind(k);
                    setRefusals([]);
                  }}
                  className={FOCUS_RING}
                />
                {t(`systems.tracking.closeDialog.kinds.${k}`)}
              </label>
            ))}
          </fieldset>
          {kind === "fichero" ? (
            <Field id={`${uid}-file`} label={t("systems.tracking.closeDialog.file")}>
              <input
                id={`${uid}-file`}
                ref={fileRef}
                type="file"
                onChange={(e) => onFile(e.target.files?.[0] ?? null)}
                className={FOCUS_RING}
                style={{ fontSize: 14, color: "var(--ink-muted)" }}
              />
            </Field>
          ) : (
            <Field id={`${uid}-ref`} label={t("systems.tracking.closeDialog.ref")}>
              <input
                id={`${uid}-ref`}
                type="text"
                value={ref}
                maxLength={128}
                placeholder={
                  kind === "campana" ? t("systems.tracking.closeDialog.refCampaignPh") : t("systems.tracking.closeDialog.refShaPh")
                }
                onChange={(e) => setRef(e.target.value)}
                className={FOCUS_RING}
                style={{ ...INPUT, fontFamily: MONO }}
              />
            </Field>
          )}
          <Notice tone="info">{t("systems.tracking.closeDialog.notice")}</Notice>
          <label style={{ display: "inline-flex", alignItems: "flex-start", gap: 8, fontSize: 14, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={confirmo}
              onChange={(e) => setConfirmo(e.target.checked)}
              className={FOCUS_RING}
              style={{ marginTop: 3 }}
            />
            <span>{t("systems.tracking.closeDialog.confirm")}</span>
          </label>
          {refusals.length > 0 ? (
            <div role="alert">
              <FindingList findings={refusals} />
            </div>
          ) : null}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <SysButton variant="ghost" disabled={submitting} onClick={onClose}>
              {t("systems.common.cancel")}
            </SysButton>
            <SysButton type="submit" variant="primary" loading={submitting}>
              {t("systems.tracking.closeDialog.submit")}
            </SysButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Lista de hallazgos ───────────────────────────────────────────────────────

function RidRow({
  rid,
  avisos,
  focused,
  busy,
  onRegister,
  onClose,
  onReopen,
}: {
  rid: ReviewItemView;
  avisos: readonly Finding[];
  focused: boolean;
  busy: boolean;
  onRegister: () => void;
  onClose: () => void;
  onReopen: (motivo: string) => Promise<Finding[] | null>;
}) {
  const t = useT();
  const uid = useId();
  const [reopening, setReopening] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [errors, setErrors] = useState<Finding[]>([]);
  const cierreSinRegistro = avisos.some((a) => a.regla === "hallazgo_cierre_sin_registro" && a.campo === ridField(rid.id));
  const gateMovido = avisos.some((a) => a.regla === "hallazgo_gate_movido" && a.campo === ridField(rid.id));
  const originHint = gateMovido ? "originGateMovedHint" : rid.gate ? "originGateHint" : "originGatePostHint";
  const sev = rid.severidad;
  const open = rid.estado === "abierto";

  const confirmReopen = async () => {
    if (!motivo.trim()) {
      setErrors([{ campo: "motivo", regla: "", mensaje: t("systems.tracking.rids.reopenNeedMotive") }]);
      return;
    }
    const res = await onReopen(motivo.trim());
    if (res) setErrors(res);
    else {
      setReopening(false);
      setMotivo("");
      setErrors([]);
    }
  };

  return (
    <li
      id={`rid-row-${rid.id}`}
      aria-label={focused ? t("systems.tracking.rids.focused") : undefined}
      style={{
        background: "var(--surface-2)",
        borderRadius: 12,
        padding: 12,
        display: "flex",
        flexDirection: "column",
        gap: 6,
        border: `1px solid ${focused ? "#5CB4FF" : "transparent"}`,
      }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <span style={{ fontFamily: MONO, fontSize: 13, fontWeight: 600 }}>{rid.id}</span>
        {rid.gate ? <StatusChip tone="info" icon={CircleDot} label={rid.gate} /> : null}
        {rid.gate_origen ? (
          <StatusChip
            tone="warning"
            icon={CircleAlert}
            label={t("systems.tracking.rids.originGate", { gate: rid.gate_origen })}
            title={t(`systems.tracking.rids.${originHint}`)}
          />
        ) : null}
        {sev ? <StatusChip tone={SEVERITY_TONE[sev]} icon={CircleAlert} label={t(`systems.tracking.rids.severity.${sev}`)} /> : null}
        <StatusChip
          tone={open ? "warning" : "success"}
          icon={open ? CircleAlert : CircleCheck}
          label={t(`systems.tracking.rids.states.${rid.estado}`)}
        />
        {!rid.registrado ? (
          <StatusChip tone="neutral" icon={CircleDot} label={t("systems.tracking.rids.unregistered")} title="hallazgo_sin_registro" />
        ) : null}
        {rid.heredado && rid.version ? (
          <StatusChip
            tone="neutral"
            icon={History}
            label={t("systems.tracking.rids.carried", { version: rid.version })}
            title={t("systems.tracking.rids.carriedHint")}
          />
        ) : null}
      </div>
      {rid.titulo ? <span style={{ ...TEXT, fontWeight: 600 }}>{rid.titulo}</span> : null}
      {rid.descripcion ? <span style={TEXT}>{rid.descripcion}</span> : null}
      <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "max-content 1fr", columnGap: 12, rowGap: 2 }}>
        <dt style={LABEL}>{t("systems.tracking.rids.criterion")}</dt>
        <dd style={{ ...TEXT, margin: 0 }}>{rid.criterio || "—"}</dd>
        <dt style={LABEL}>{t("systems.tracking.rids.action")}</dt>
        <dd style={{ ...TEXT, margin: 0 }}>{rid.accion_propuesta || "—"}</dd>
        {rid.ref_ids.length > 0 ? (
          <>
            <dt style={LABEL}>{t("systems.tracking.rids.elements")}</dt>
            <dd style={{ ...TEXT, margin: 0, fontFamily: MONO }}>{rid.ref_ids.join(", ")}</dd>
          </>
        ) : null}
      </dl>
      {!rid.registrado ? <p style={HINT}>{t(ruleCopyKey("hallazgo_sin_registro") ?? "systems.tracking.rids.unregistered")}</p> : null}
      {cierreSinRegistro ? (
        <Notice tone="warn">{t(ruleCopyKey("hallazgo_cierre_sin_registro") ?? "systems.tracking.rids.unregistered")}</Notice>
      ) : null}
      {rid.cierre ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={TEXT}>{t("systems.tracking.rids.closedWith", { action: rid.cierre.accion_realizada })}</span>
          <span style={{ ...TEXT, fontFamily: MONO, fontSize: 12 }}>
            {t("systems.tracking.rids.closedEvidence", {
              kind: String(rid.cierre.evidencia?.tipo ?? "—"),
              ref: evidenceRef(rid.cierre.evidencia ?? {}),
            })}
          </span>
          <span style={HINT}>
            {t("systems.tracking.rids.closedBy", { who: who(t, rid.cierre.autor), date: shortDate(rid.cierre.fecha) })}
          </span>
        </div>
      ) : null}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {!rid.registrado ? (
          <SysButton variant="secondary" size="compact" disabled={busy} onClick={onRegister}>
            {t("systems.tracking.rids.register")}
          </SysButton>
        ) : open ? (
          <SysButton variant="secondary" size="compact" disabled={busy} onClick={onClose}>
            {t("systems.tracking.rids.closeAction")}
          </SysButton>
        ) : !reopening ? (
          <SysButton variant="ghost" size="compact" disabled={busy} onClick={() => setReopening(true)}>
            {t("systems.tracking.rids.reopen")}
          </SysButton>
        ) : null}
      </div>
      {reopening ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <Field id={`${uid}-motivo`} label={`${t("systems.tracking.rids.reopenMotive")} *`}>
            <input
              id={`${uid}-motivo`}
              type="text"
              value={motivo}
              maxLength={MAX_TEXT}
              onChange={(e) => setMotivo(e.target.value)}
              className={FOCUS_RING}
              style={INPUT}
            />
          </Field>
          <div style={{ display: "flex", gap: 8 }}>
            <SysButton variant="secondary" size="compact" loading={busy} onClick={() => void confirmReopen()}>
              {t("systems.tracking.rids.reopenConfirm")}
            </SysButton>
            <SysButton
              variant="ghost"
              size="compact"
              disabled={busy}
              onClick={() => {
                setReopening(false);
                setErrors([]);
              }}
            >
              {t("systems.common.cancel")}
            </SysButton>
          </div>
        </div>
      ) : null}
      {errors.length > 0 ? (
        <div role="alert">
          <FindingList findings={errors} />
        </div>
      ) : null}
    </li>
  );
}

function RidList({
  name,
  version,
  rids,
  avisos,
  focusRidId,
  onOpen,
  onCloseRid,
  onChanged,
}: {
  name: string;
  version: string;
  rids: readonly ReviewItemView[];
  avisos: readonly Finding[];
  focusRidId: string | null;
  onOpen: () => void;
  onCloseRid: (rid: ReviewItemView) => void;
  onChanged: () => void;
}) {
  const t = useT();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Finding[]>([]);

  // A-25-17: «Registrar» abre la semilla en el registro con su id; el servidor toma los campos de la spec.
  const register = async (rid: ReviewItemView) => {
    setBusyId(rid.id);
    setErrors([]);
    try {
      const res = await addReviewEvent(name, version, { accion: "abrir", rid_id: rid.id });
      if ("ok" in res) {
        toast.success(t("systems.tracking.rids.registered", { id: rid.id }));
        onChanged();
      } else setErrors(findingsOf(res));
    } catch (err) {
      setErrors([findingFromError(err)]);
    } finally {
      setBusyId(null);
    }
  };

  const reopen = async (rid: ReviewItemView, motivo: string): Promise<Finding[] | null> => {
    setBusyId(rid.id);
    try {
      const res = await addReviewEvent(name, version, { accion: "reabrir", rid_id: rid.id, motivo });
      if ("ok" in res) {
        toast.success(t("systems.tracking.rids.reopened", { id: rid.id }));
        onChanged();
        return null;
      }
      return findingsOf(res);
    } catch (err) {
      return [findingFromError(err)];
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section aria-label={t("systems.tracking.rids.title")} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h4 style={H4}>{t("systems.tracking.rids.title")}</h4>
        <span style={{ marginLeft: "auto" }}>
          <SysButton variant="secondary" size="compact" icon={Plus} onClick={onOpen}>
            {t("systems.tracking.rids.open")}
          </SysButton>
        </span>
      </div>
      {errors.length > 0 ? (
        <div role="alert">
          <FindingList findings={errors} title={t("systems.tracking.serverRefused")} />
        </div>
      ) : null}
      {rids.length === 0 ? (
        <p style={HINT}>{t("systems.tracking.rids.empty")}</p>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {rids.map((rid) => (
            <RidRow
              key={rid.id}
              rid={rid}
              avisos={avisos}
              focused={focusRidId === rid.id}
              busy={busyId === rid.id}
              onRegister={() => void register(rid)}
              onClose={() => onCloseRid(rid)}
              onReopen={(motivo) => reopen(rid, motivo)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

// ── Paquetes de trabajo (D-512) ──────────────────────────────────────────────

function WorkPackageList({
  name,
  version,
  spec,
  paquetes,
  avisos,
  onChanged,
}: {
  name: string;
  version: string;
  spec: SystemSpecJson;
  paquetes: readonly WorkPackageView[];
  avisos: readonly Finding[];
  onChanged: () => void;
}) {
  const t = useT();
  const uid = useId();
  const [pending, setPending] = useState<{ wpId: string; estado: WorkPackageState } | null>(null);
  const [motivo, setMotivo] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ wpId: string; findings: Finding[] } | null>(null);
  const nodeName = new Map((spec.product_tree ?? []).map((n) => [n.id, n.nombre]));

  const choose = (wpId: string, estado: WorkPackageState) => {
    setPending({ wpId, estado });
    setMotivo("");
    setErrors(null);
  };

  const confirm = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const res = await addWorkPackageEvent(name, version, { wp_id: pending.wpId, estado: pending.estado, motivo: motivo.trim() || null });
      if ("ok" in res) {
        toast.success(
          t("systems.tracking.packages.moved", { id: pending.wpId, state: t(`systems.tracking.packages.states.${pending.estado}`) }),
        );
        setPending(null);
        onChanged();
      } else setErrors({ wpId: pending.wpId, findings: findingsOf(res) });
    } catch (err) {
      setErrors({ wpId: pending.wpId, findings: [findingFromError(err)] });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label={t("systems.tracking.packages.title")} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h4 style={H4}>{t("systems.tracking.packages.title")}</h4>
      {paquetes.length === 0 ? (
        <p style={HINT}>{t("systems.tracking.packages.empty")}</p>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {paquetes.map((wp) => {
            const sinRegistro = avisos.some((a) => a.regla === "paquete_estado_sin_registro" && a.id === wp.id);
            const next = TRANSITIONS[wp.estado] ?? [];
            const isPending = pending?.wpId === wp.id;
            return (
              <li
                key={wp.id}
                style={{ background: "var(--surface-2)", borderRadius: 12, padding: 12, display: "flex", flexDirection: "column", gap: 6 }}
              >
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                  <span style={{ fontFamily: MONO, fontSize: 13, fontWeight: 600 }}>{wp.id}</span>
                  <span style={{ ...TEXT, fontWeight: 600 }}>{wp.nombre}</span>
                  <StatusChip
                    tone={PACKAGE_TONE[wp.estado] ?? "neutral"}
                    icon={CircleDot}
                    label={t(`systems.tracking.packages.states.${wp.estado}`)}
                  />
                </div>
                <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "max-content 1fr", columnGap: 12, rowGap: 2 }}>
                  <dt style={LABEL}>{t("systems.tracking.packages.owner")}</dt>
                  <dd style={{ ...TEXT, margin: 0 }}>{wp.owner || t("systems.tracking.packages.none")}</dd>
                  <dt style={LABEL}>{t("systems.tracking.packages.deliverable")}</dt>
                  <dd style={{ ...TEXT, margin: 0 }}>{wp.entrega || t("systems.tracking.packages.none")}</dd>
                  <dt style={LABEL}>{t("systems.tracking.packages.nodes")}</dt>
                  <dd style={{ ...TEXT, margin: 0 }}>
                    {wp.node_ids.length === 0
                      ? t("systems.tracking.packages.none")
                      : wp.node_ids.map((id) => (nodeName.get(id) ? `${id} (${nodeName.get(id)})` : id)).join(", ")}
                  </dd>
                </dl>
                {wp.descripcion ? <span style={TEXT}>{wp.descripcion}</span> : null}
                {sinRegistro ? (
                  <Notice tone="warn">
                    {t(ruleCopyKey("paquete_estado_sin_registro") ?? "systems.tracking.packages.state")}
                    {wp.estado_spec ? ` (${wp.estado_spec})` : ""}
                  </Notice>
                ) : null}
                {wp.ultimo_evento ? (
                  <span style={HINT}>
                    {t("systems.tracking.packages.lastEvent", {
                      who: who(t, wp.ultimo_evento.autor),
                      date: shortDate(wp.ultimo_evento.fecha),
                    })}
                    {wp.ultimo_evento.motivo ? ` · ${wp.ultimo_evento.motivo}` : ""}
                  </span>
                ) : null}
                {next.length === 0 ? (
                  <span style={HINT}>{t("systems.tracking.packages.terminal")}</span>
                ) : (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {next.map((estado) => (
                      <SysButton
                        key={estado}
                        variant={isPending && pending?.estado === estado ? "secondary" : "ghost"}
                        size="compact"
                        disabled={busy}
                        aria-pressed={isPending && pending?.estado === estado}
                        onClick={() => choose(wp.id, estado)}
                      >
                        {t("systems.tracking.packages.moveTo", { state: t(`systems.tracking.packages.states.${estado}`) })}
                      </SysButton>
                    ))}
                  </div>
                )}
                {isPending ? (
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: 8 }}>
                    <div style={{ flex: "1 1 240px" }}>
                      <Field id={`${uid}-${wp.id}-motivo`} label={t("systems.tracking.packages.motive")}>
                        <input
                          id={`${uid}-${wp.id}-motivo`}
                          type="text"
                          value={motivo}
                          maxLength={MAX_TEXT}
                          onChange={(e) => setMotivo(e.target.value)}
                          className={FOCUS_RING}
                          style={INPUT}
                        />
                      </Field>
                    </div>
                    <SysButton variant="secondary" size="compact" loading={busy} onClick={() => void confirm()}>
                      {t("systems.tracking.packages.confirm")}
                    </SysButton>
                    <SysButton variant="ghost" size="compact" disabled={busy} onClick={() => setPending(null)}>
                      {t("systems.common.cancel")}
                    </SysButton>
                  </div>
                ) : null}
                {errors?.wpId === wp.id ? (
                  <div role="alert">
                    <FindingList findings={errors.findings} title={t("systems.tracking.serverRefused")} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ── Tendencias de las medidas (D-513, D-520) ─────────────────────────────────

function TrendList({
  medidas,
  predecessorRef,
  inferred,
  canInfer,
  onInfer,
  onBack,
}: {
  medidas: readonly MeasureTrend[];
  predecessorRef: string | null;
  inferred: Inferred;
  canInfer: boolean;
  onInfer: () => void;
  onBack: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const value = (v: number | null, unidad: string | null) =>
    v === null || v === undefined ? "—" : `${formatNumber(v, locale)}${unidad ? ` ${unidad}` : ""}`;
  const met = (v: boolean | null) => (v === null ? "—" : v ? t("systems.tracking.trends.met") : t("systems.tracking.trends.notMet"));
  const showingInferred = inferred.status === "ready";
  const inferredRef = showingInferred && inferred.data.predecesora ? `${inferred.data.predecesora.name}@${inferred.data.predecesora.version}` : null;

  return (
    <section aria-label={t("systems.tracking.trends.title")} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h4 style={H4}>{t("systems.tracking.trends.title")}</h4>
        <span style={HINT}>
          {predecessorRef ? t("systems.tracking.predecessor", { ref: predecessorRef }) : t("systems.tracking.noPredecessor")}
        </span>
        {showingInferred ? (
          <span style={{ marginLeft: "auto" }}>
            <SysButton variant="ghost" size="compact" onClick={onBack}>
              {t("systems.tracking.trends.backToRecorded")}
            </SysButton>
          </span>
        ) : canInfer ? (
          <span style={{ marginLeft: "auto" }}>
            <SysButton variant="secondary" size="compact" loading={inferred.status === "loading"} onClick={onInfer}>
              {t("systems.tracking.trends.compareInferred")}
            </SysButton>
          </span>
        ) : null}
      </div>
      {canInfer && !showingInferred ? <p style={HINT}>{t("systems.tracking.trends.compareHint")}</p> : null}
      {showingInferred ? (
        <Notice tone="warn">
          {inferredRef ? t("systems.tracking.trends.inferredBand", { ref: inferredRef }) : t("systems.tracking.trends.inferredNone")}
        </Notice>
      ) : null}
      {inferred.status === "error" ? (
        <div role="alert">
          <Notice tone="err">{t("systems.tracking.trends.inferFailed")}</Notice>
        </div>
      ) : null}
      {medidas.length === 0 ? (
        <p style={HINT}>{t("systems.tracking.trends.empty")}</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={TH}>{t("systems.tracking.trends.measure")}</th>
                <th style={TH}>{t("systems.tracking.trends.previous")}</th>
                <th style={TH}>{t("systems.tracking.trends.current")}</th>
                <th style={TH}>{t("systems.tracking.trends.direction")}</th>
                <th style={TH}>{t("systems.tracking.trends.threshold")}</th>
                <th style={TH}>{t("systems.tracking.trends.cause")}</th>
              </tr>
            </thead>
            <tbody>
              {medidas.map((m) => {
                const s = trendSummary(m);
                const icon = m.sentido === "aleja" ? TrendingDown : m.sentido === "acerca" ? TrendingUp : CircleDot;
                return (
                  <tr key={m.id}>
                    <td style={TD}>
                      <span style={{ fontFamily: MONO, fontWeight: 600 }}>{m.id}</span>
                      {m.nombre ? <span style={{ display: "block" }}>{m.nombre}</span> : null}
                      <span style={{ ...HINT, display: "block" }}>{String(m.clase).toUpperCase()}</span>
                    </td>
                    <td style={{ ...TD, fontFamily: MONO }}>{value(s.previo.valor, s.previo.unidad)}</td>
                    <td style={{ ...TD, fontFamily: MONO }}>{value(s.actual.valor, s.actual.unidad)}</td>
                    <td style={TD}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
                        {s.directionKey ? <StatusChip tone={s.tone} icon={icon} label={t(s.directionKey)} /> : <span>—</span>}
                        {s.desfavorable ? (
                          <span style={{ fontSize: 12, fontWeight: 600, color: TONES.warning.text }}>
                            {t("systems.tracking.trends.unfavourable")}
                          </span>
                        ) : null}
                        {s.inferredKey ? <span style={HINT}>{t(s.inferredKey)}</span> : null}
                      </div>
                    </td>
                    <td style={TD}>
                      {m.umbral !== null && m.umbral !== undefined ? (
                        <span style={{ fontFamily: MONO, display: "block" }}>
                          {`${m.op ?? ""} ${value(m.umbral, m.unidad)}`.trim()}
                        </span>
                      ) : null}
                      {m.objetivo !== null && m.objetivo !== undefined ? (
                        <span style={{ ...HINT, display: "block" }}>
                          {t("systems.tracking.trends.objective")}: {value(m.objetivo, m.unidad)}
                        </span>
                      ) : null}
                      <span style={{ ...HINT, display: "block" }}>
                        {t("systems.tracking.trends.thresholdBeforeAfter", { before: met(m.cumple_previa), after: met(m.cumple_actual) })}
                      </span>
                    </td>
                    <td style={TD}>
                      {s.causeKeys.length === 0 && !m.mensaje ? (
                        "—"
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                          {s.causeKeys.map((k) => (
                            <span key={k}>{t(k)}</span>
                          ))}
                          {m.mensaje ? <span style={HINT}>{m.mensaje}</span> : null}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ── Avisos (D-510) ───────────────────────────────────────────────────────────

function TrackingNotices({ avisos, onOpenRid }: { avisos: readonly Finding[]; onOpenRid: (aviso: Finding) => void }) {
  const t = useT();
  const items = avisos.filter((a) => NOTICE_RULES.has(a.regla));
  return (
    <section aria-label={t("systems.tracking.notices.title")} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h4 style={H4}>{t("systems.tracking.notices.title")}</h4>
      {items.length === 0 ? (
        <p style={HINT}>{t("systems.tracking.notices.empty")}</p>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
          {items.map((a, i) => {
            const key = ruleCopyKey(a.regla);
            return (
              <li
                key={`${a.campo}\u0000${a.regla}\u0000${i}`}
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: 10,
                  padding: "8px 12px",
                  borderRadius: 10,
                  background: TONES.warning.emphasis?.bg,
                  border: `1px solid ${TONES.warning.emphasis?.border}`,
                }}
              >
                <div style={{ flex: "1 1 260px", display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                  <span style={{ ...TEXT, fontWeight: 600 }}>
                    {typeof a.id === "string" ? <span style={{ fontFamily: MONO }}>{a.id} · </span> : null}
                    {key ? t(key) : a.regla}
                  </span>
                  {a.mensaje ? <span style={HINT}>{a.mensaje}</span> : null}
                </div>
                <SysButton variant="secondary" size="compact" icon={Plus} onClick={() => onOpenRid(a)}>
                  {t("systems.tracking.notices.openRid")}
                </SysButton>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ── Panel ────────────────────────────────────────────────────────────────────

export interface TrackingPanelProps {
  name: string;
  /** Versión en pantalla. El contenedor lo monta con `key` por `name@version`. */
  version: string;
  /** Spec en pantalla: nombres de los nodos del árbol, y los gates y criterios que puede nombrar un hallazgo. */
  spec: SystemSpecJson;
  /** Gates del veredicto, si el contenedor los tiene; sin ellos salen de la spec (`lifecycleGateIds`). */
  gates?: readonly Gate[] | null;
  /** RID que se resalta al montar (llegada desde el rail de gates o el panel de causas). */
  focusRidId?: string | null;
  /** Tras registrar algo (RID o paquete): el contenedor puede reevaluar el veredicto. */
  onChanged?: () => void;
}

/** Seguimiento técnico de `name@version`: RID, paquetes de trabajo, tendencias y avisos (SYS-67). */
export function TrackingPanel({ name, version, spec, gates = null, focusRidId = null, onChanged }: TrackingPanelProps) {
  const t = useT();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [tick, setTick] = useState(0);
  const [inferred, setInferred] = useState<Inferred>({ status: "idle" });
  const [openPrefill, setOpenPrefill] = useState<OpenPrefill | null>(null);
  const [openKey, setOpenKey] = useState(0);
  const [closing, setClosing] = useState<ReviewItemView | null>(null);
  const ready = load.status === "ready";

  // El «loading» lo ponen el montaje y «Recargar», no el efecto (setState sólo tras el await).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await getTracking(name, version);
        if (!cancelled) setLoad(data && Array.isArray(data.hallazgos) ? { status: "ready", data } : { status: "error" });
      } catch {
        if (!cancelled) setLoad({ status: "error" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [name, version, tick]);

  // Llegada desde un gate: el RID enfocado se pone a la vista (sin estado: sólo el DOM).
  useEffect(() => {
    if (!ready || !focusRidId) return;
    document.getElementById(`rid-row-${focusRidId}`)?.scrollIntoView({ block: "center" });
  }, [ready, focusRidId]);

  const reload = () => {
    setLoad({ status: "loading" });
    setInferred({ status: "idle" });
    setTick((n) => n + 1);
  };

  const changed = () => {
    reload();
    onChanged?.();
  };

  // D-520: la predecesora inferida sólo a petición expresa, y marcada como tal.
  const inferir = true;
  const loadInferred = async () => {
    setInferred({ status: "loading" });
    try {
      const data = await getMeasures(name, version, inferir);
      setInferred(data && Array.isArray(data.medidas) ? { status: "ready", data } : { status: "error" });
    } catch {
      setInferred({ status: "error" });
    }
  };

  const openRid = (prefill: OpenPrefill) => {
    setOpenPrefill(prefill);
    setOpenKey((n) => n + 1);
  };

  const header = (
    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <h3 style={H3}>{t("systems.tracking.title")}</h3>
      <span style={{ marginLeft: "auto" }}>
        <SysButton variant="ghost" size="compact" icon={RefreshCw} onClick={reload}>
          {t("systems.tracking.reload")}
        </SysButton>
      </span>
    </div>
  );

  if (load.status === "loading") {
    return (
      <SysCard>
        <section aria-label={t("systems.tracking.title")} aria-busy style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {header}
          <span className="sr-only">{t("systems.tracking.loading")}</span>
          <Skeleton style={{ height: 24, borderRadius: 8 }} />
          <Skeleton style={{ height: 160, borderRadius: 12 }} />
        </section>
      </SysCard>
    );
  }

  if (load.status === "error") {
    return (
      <SysCard>
        <section aria-label={t("systems.tracking.title")} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {header}
          <p role="alert" style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)" }}>
            {t("systems.tracking.loadFailed", { ref: `${name}@${version}` })}
          </p>
          <span>
            <SysButton variant="secondary" onClick={reload}>
              {t("systems.common.retry")}
            </SysButton>
          </span>
        </section>
      </SysCard>
    );
  }

  const data = load.data;
  const medidas = inferred.status === "ready" ? inferred.data.medidas : data.medidas;
  const predecessorRef = data.predecesora && !data.predecesora.inferida ? `${data.predecesora.name}@${data.predecesora.version}` : null;
  const canInfer =
    predecessorRef === null && data.medidas.some((m) => m.causa === "predecesora_no_registrada" || m.causas?.some((c) => c.causa === "predecesora_no_registrada"));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <SysCard>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {header}
          <p style={HINT}>{t("systems.tracking.readOnlyHint")}</p>
          <TrackingNotices
            avisos={data.avisos}
            onOpenRid={(a) =>
              openRid({
                fromId: typeof a.id === "string" ? a.id : null,
                refIds: typeof a.id === "string" ? [a.id] : [],
                descripcion: a.mensaje ?? "",
              })
            }
          />
        </div>
      </SysCard>
      <SysCard>
        <RidList
          name={name}
          version={version}
          rids={data.hallazgos}
          avisos={data.avisos}
          focusRidId={focusRidId}
          onOpen={() => openRid({ fromId: null, refIds: [], descripcion: "" })}
          onCloseRid={setClosing}
          onChanged={changed}
        />
      </SysCard>
      <SysCard>
        <WorkPackageList name={name} version={version} spec={spec} paquetes={data.paquetes} avisos={data.avisos} onChanged={changed} />
      </SysCard>
      <SysCard>
        <TrendList
          medidas={medidas}
          predecessorRef={predecessorRef}
          inferred={inferred}
          canInfer={canInfer}
          onInfer={() => void loadInferred()}
          onBack={() => setInferred({ status: "idle" })}
        />
      </SysCard>
      {openPrefill ? (
        <OpenRidDialog
          key={openKey}
          name={name}
          version={version}
          spec={spec}
          gates={gates}
          prefill={openPrefill}
          existingIds={data.hallazgos.map((h) => h.id)}
          onClose={() => setOpenPrefill(null)}
          onDone={() => {
            setOpenPrefill(null);
            changed();
          }}
        />
      ) : null}
      {closing ? (
        <CloseRidDialog
          key={closing.id}
          name={name}
          version={version}
          rid={closing}
          onClose={() => setClosing(null)}
          onDone={() => {
            setClosing(null);
            changed();
          }}
        />
      ) : null}
    </div>
  );
}
