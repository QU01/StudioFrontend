"use client";

// Segmento «Gates y criterios» de la pestaña «Ciclo de vida y acuerdos» (fase 26, SYS-69; D-536..D-539), y las
// piezas que comparten los cuatro segmentos: lectura de un registro, evidencia, descarga y diálogo de un acto humano.
//
// - D-536: etapas y gates del sistema, con los de la aprobación del producto separados de los posteriores a G6.
// - D-537: cada criterio dice si lo juzga un control automático o si lo confirma una persona con evidencia. Sólo los
//   segundos se confirman y se revocan aquí; la confirmación vigente hay que revocarla antes de registrar otra.
// - D-538: un gate posterior a G6 bloqueado no toca la aprobación del producto, y se dice.
// - D-539: los criterios que se aplicaron a la versión en pantalla salen aparte, con su historial de actos.
// - Los criterios se piden con la misma campaña que el veredicto: con otra, este panel y el rail no coincidirían.
//
// Amenazas:
// - T-26-46: textos, nombres de fichero y mensajes del servidor sólo como nodos de texto.
// - T-26-47: un fichero de más de 5 MB no se envía; el servidor aplica su tope de todos modos.
// - T-26-48: ningún formulario pide ni manda un autor (sale del JWT); los rechazos salen con su regla y su mensaje.

import { useCallback, useEffect, useId, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { CircleAlert, CircleCheck, CircleDot, CircleX, Cpu, Download, RefreshCw, UserCheck, type LucideIcon } from "lucide-react";
import { useT, type Translate } from "@/lib/i18n";
import {
  SystemsApiError,
  confirmGateCriterion,
  downloadEvidenceBlob,
  getGateCriteria,
  getLifecycleControls,
  getSystemVersion,
  revokeGateCriterion,
  type HumanWriteResult,
  type LifecycleEvidenceArea,
} from "@/lib/systems";
import { truncHash } from "@/lib/systemsModel";
import type {
  Finding,
  GateCriteriaGate,
  GateCriteriaResponse,
  GateCriterionState,
  GateCriterionStatus,
  GateEstado,
  HumanGateCriterion,
  LifecycleControlMeta,
  LifecycleEvidence,
  LifecycleEvidenceInput,
  LifecycleStage,
  ReviewEvidenceKind,
  SystemSpecJson,
} from "@/lib/systemsTypes";
import { Notice } from "@/components/phy/ui";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { FindingList } from "./ThreeWayResolution";
import { FOCUS_RING, StatusChip, SysButton, SysCard, type Tone } from "./ui";

// ── Piezas compartidas: estilos ──────────────────────────────────────────────

const SANS = "var(--quasar-font-sans)";
const MONO = "var(--quasar-font-mono)";

/** Estilos de los cuatro segmentos; los mismos valores que `TrackingPanel`. */
export const LC = {
  mono: { fontFamily: MONO },
  h3: { margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" },
  h4: { margin: 0, fontSize: 14, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" },
  hint: { margin: 0, fontSize: 12, lineHeight: 1.45, color: "var(--ink-muted)" },
  label: { fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" },
  text: { margin: 0, fontSize: 13, lineHeight: 1.45, color: "var(--ink-primary)", overflowWrap: "anywhere" },
  input: {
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
  },
  th: {
    textAlign: "left",
    padding: "8px 10px",
    fontSize: 12,
    fontWeight: 600,
    lineHeight: 1.4,
    color: "var(--ink-muted)",
    borderBottom: "1px solid var(--sys-divider)",
  },
  td: {
    padding: "8px 10px",
    fontSize: 13,
    lineHeight: 1.45,
    color: "var(--ink-primary)",
    borderBottom: "1px solid var(--sys-divider)",
    verticalAlign: "top",
    overflowWrap: "anywhere",
  },
  stack: { display: "flex", flexDirection: "column", gap: 12 },
  row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 },
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 },
  item: {
    background: "var(--surface-2)",
    borderRadius: 12,
    padding: 12,
    display: "flex",
    flexDirection: "column",
    gap: 6,
  },
} satisfies Record<string, CSSProperties>;

/** Tope de un texto de la spec (`qse_core.spec.MAX_TEXT`). */
export const MAX_TEXT = 2000;
/** Tope de un responsable (`operations._MAX_CORTO`). */
export const MAX_SHORT = 200;
/** Tope del fichero de evidencia de un acto (`human_records.MAX_EVIDENCE_BYTES`). */
const MAX_FILE_BYTES = 5_000_000;
/** Formato de un id de la spec (`qse_core.spec.ID_PATTERN`). */
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export function isValidId(id: string): boolean {
  return ID_RE.test(id.trim());
}

/** Fecha del servidor sin segundos; una fecha sin hora se queda como está. */
export function shortDate(fecha: string | null | undefined): string {
  if (!fecha) return "—";
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(fecha);
  return m ? `${m[1]} ${m[2]}` : fecha;
}

export function who(t: Translate, autor: unknown): string {
  return autor === null || autor === undefined || autor === "" ? "—" : t("systems.lifecycle.who", { id: String(autor) });
}

/** Siguiente id libre `PRE-001`: sólo una sugerencia, la persona puede cambiarla. */
export function nextId(prefix: string, existing: readonly string[]): string {
  const taken = new Set(existing);
  for (let n = existing.length + 1; ; n++) {
    const id = `${prefix}-${String(n).padStart(3, "0")}`;
    if (!taken.has(id)) return id;
  }
}

/** `id · nombre`, o sólo el id si no tiene nombre. */
export function idName(id: string, nombre: string | null | undefined): string {
  return nombre && nombre !== id ? `${id} · ${nombre}` : id;
}

// ── Piezas compartidas: lectura de un registro ───────────────────────────────

function findingFromError(err: unknown): Finding {
  if (err instanceof SystemsApiError) return { campo: "", regla: err.code, mensaje: err.message };
  return { campo: "", regla: "", mensaje: err instanceof Error ? err.message : String(err) };
}

export type ReadState<T> = { status: "loading" } | { status: "error"; finding: Finding } | { status: "ready"; data: T };

const LOADING = { status: "loading" } as const;

/**
 * Lee con `read` (estable: de `useCallback`) al montar, cuando cambia y cuando sube `tick`. Al cambiar `read` vuelve
 * a «cargando»; al subir `tick` conserva lo que había hasta que llega lo nuevo, y lo dice en `refreshing`.
 */
export function useRead<T>(read: (() => Promise<T>) | null, tick = 0): { state: ReadState<T>; refreshing: boolean } {
  const [done, setDone] = useState<{ read: () => Promise<T>; tick: number; state: ReadState<T> } | null>(null);
  useEffect(() => {
    if (!read) return;
    let cancelled = false;
    void (async () => {
      let state: ReadState<T>;
      try {
        state = { status: "ready", data: await read() };
      } catch (err) {
        state = { status: "error", finding: findingFromError(err) };
      }
      if (!cancelled) setDone({ read, tick, state });
    })();
    return () => {
      cancelled = true;
    };
  }, [read, tick]);
  if (!done || done.read !== read) return { state: LOADING, refreshing: read !== null };
  return { state: done.state, refreshing: done.tick !== tick };
}

/**
 * Spec de la baseline que rige un acto. Los nodos, los modos y los requisitos se comprueban contra ella y no contra la
 * versión en pantalla, así que las listas de un formulario salen de ahí.
 */
export function useBaselineSpec(
  name: string,
  wanted: string | null,
  onScreen: { version: string; spec: SystemSpecJson },
): ReadState<SystemSpecJson> {
  const remote = wanted !== null && wanted !== onScreen.version ? wanted : null;
  const read = useCallback(async () => {
    const data = await getSystemVersion(name, remote ?? "");
    if (!data) throw new Error(`${name}@${remote}`);
    return data.spec;
  }, [name, remote]);
  const { state } = useRead(remote === null ? null : read);
  return remote === null ? { status: "ready", data: onScreen.spec } : state;
}

/** Título de un segmento con su botón de recargar. */
export function PanelHeader({
  title,
  busy,
  onReload,
  children,
}: {
  title: string;
  busy: boolean;
  onReload: () => void;
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <div style={{ ...LC.row, gap: 12 }}>
      <h3 style={LC.h3}>{title}</h3>
      <span style={{ ...LC.row, marginLeft: "auto" }}>
        {children}
        <SysButton variant="ghost" size="compact" icon={RefreshCw} loading={busy} onClick={onReload}>
          {t("systems.lifecycle.reload")}
        </SysButton>
      </span>
    </div>
  );
}

/** Lo que se enseña mientras un registro no está: el esqueleto, o la regla del servidor con «Reintentar». */
export function ReadPending({
  state,
  reference,
  onRetry,
}: {
  state: Exclude<ReadState<unknown>, { status: "ready" }>;
  reference: string;
  onRetry: () => void;
}) {
  const t = useT();
  if (state.status === "loading") {
    return (
      <div aria-busy style={LC.stack}>
        <span className="sr-only">{t("systems.lifecycle.loading")}</span>
        <Skeleton style={{ height: 24, borderRadius: 8 }} />
        <Skeleton style={{ height: 120, borderRadius: 12 }} />
      </div>
    );
  }
  return (
    <div style={LC.stack}>
      <FindingList findings={[state.finding]} title={t("systems.lifecycle.loadFailed", { ref: reference })} />
      <span>
        <SysButton variant="secondary" size="compact" onClick={onRetry}>
          {t("systems.common.retry")}
        </SysButton>
      </span>
    </div>
  );
}

// ── Piezas compartidas: campos y evidencia ───────────────────────────────────

export function Field({ id, label, children, hint }: { id: string; label: string; children: ReactNode; hint?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <Label htmlFor={id} style={LC.label}>
        {label}
      </Label>
      {children}
      {hint ? <span style={LC.hint}>{hint}</span> : null}
    </div>
  );
}

/** Campo de texto de una línea o de varias (`rows`). */
export function TextField({
  label,
  value,
  onChange,
  hint,
  rows,
  type = "text",
  mono = false,
  maxLength = MAX_TEXT,
  readOnly = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  rows?: number;
  type?: "text" | "date";
  mono?: boolean;
  maxLength?: number;
  readOnly?: boolean;
}) {
  const id = useId();
  return (
    <Field id={id} label={label} hint={hint}>
      {rows ? (
        <Textarea id={id} value={value} rows={rows} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input
          id={id}
          type={type}
          value={value}
          readOnly={readOnly}
          maxLength={type === "text" ? maxLength : undefined}
          onChange={(e) => onChange(e.target.value)}
          className={FOCUS_RING}
          style={mono ? { ...LC.input, ...LC.mono } : LC.input}
        />
      )}
    </Field>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  options,
  hint,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
  hint?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <Field id={id} label={label} hint={hint}>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={FOCUS_RING}
        style={LC.input}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

const EVIDENCE_KINDS: readonly ReviewEvidenceKind[] = ["fichero", "evidencia", "validacion", "campana"];

/** Evidencia que se está eligiendo en un formulario: un fichero o una referencia, nunca las dos. */
export interface EvidenceDraft {
  kind: ReviewEvidenceKind;
  ref: string;
  file: File | null;
}

export const NO_EVIDENCE: EvidenceDraft = { kind: "fichero", ref: "", file: null };

export function hasEvidence(e: EvidenceDraft): boolean {
  return e.kind === "fichero" ? e.file !== null : e.ref.trim() !== "";
}

/** Lo que viaja: sólo el fichero o sólo la referencia. Sin nada elegido no manda ninguno de los dos. */
export function evidencePayload(e: EvidenceDraft): LifecycleEvidenceInput {
  if (!hasEvidence(e)) return {};
  return e.kind === "fichero" ? { fichero: e.file } : { evidencia_tipo: e.kind, evidencia_ref: e.ref.trim() };
}

export function EvidenceFields({
  value,
  onChange,
  required = true,
}: {
  value: EvidenceDraft;
  onChange: (value: EvidenceDraft) => void;
  required?: boolean;
}) {
  const t = useT();
  const uid = useId();
  const [tooLarge, setTooLarge] = useState(false);

  const onFile = (input: HTMLInputElement) => {
    const file = input.files?.[0] ?? null;
    // T-26-47: el fichero no llega a viajar; el tope del servidor sigue mandando.
    const over = file !== null && file.size > MAX_FILE_BYTES;
    if (over) input.value = "";
    setTooLarge(over);
    onChange({ ...value, file: over ? null : file });
  };

  return (
    <fieldset style={{ border: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
      <legend style={{ ...LC.label, padding: 0, marginBottom: 6 }}>
        {t("systems.lifecycle.evidence.label")}
        {required ? " *" : ""}
      </legend>
      <div style={LC.grid}>
        <SelectField
          label={t("systems.lifecycle.evidence.kind")}
          value={value.kind}
          onChange={(kind) => {
            setTooLarge(false);
            onChange({ kind: kind as ReviewEvidenceKind, ref: "", file: null });
          }}
          options={EVIDENCE_KINDS.map((k) => ({ value: k, label: t(`systems.lifecycle.evidence.kinds.${k}`) }))}
        />
        {value.kind === "fichero" ? (
          // Con `key`: el campo de fichero y el de referencia no pueden compartir el mismo <input>.
          <Field
            key="file"
            id={`${uid}-file`}
            label={t("systems.lifecycle.evidence.file")}
            hint={t("systems.lifecycle.evidence.fileHint")}
          >
            <input
              id={`${uid}-file`}
              type="file"
              onChange={(e) => onFile(e.currentTarget)}
              className={FOCUS_RING}
              style={{ fontSize: 13, color: "var(--ink-muted)", minHeight: 36, maxWidth: "100%" }}
            />
          </Field>
        ) : (
          <Field
            key="ref"
            id={`${uid}-ref`}
            label={t("systems.lifecycle.evidence.ref")}
            hint={t("systems.lifecycle.evidence.notAccepted")}
          >
            <input
              id={`${uid}-ref`}
              type="text"
              value={value.ref}
              maxLength={128}
              placeholder={t(
                value.kind === "campana" ? "systems.lifecycle.evidence.refCampaignPh" : "systems.lifecycle.evidence.refShaPh",
              )}
              onChange={(e) => onChange({ ...value, ref: e.target.value })}
              className={FOCUS_RING}
              style={{ ...LC.input, ...LC.mono }}
            />
          </Field>
        )}
      </div>
      {tooLarge ? (
        <div role="alert">
          <Notice tone="err">{t("systems.lifecycle.evidence.tooLarge")}</Notice>
        </div>
      ) : null}
    </fieldset>
  );
}

/**
 * Evidencia guardada. Sólo se descarga la que se subió como fichero: el hash de una referencia es el de una entrada de
 * otro registro. El nombre original es un metadato y va como texto.
 */
export function EvidenceLink({
  name,
  area,
  version,
  evidence,
  altered = false,
}: {
  name: string;
  area: LifecycleEvidenceArea;
  /** Sólo en `gate-criteria`, que es de una baseline. */
  version?: string;
  evidence: LifecycleEvidence | null | undefined;
  altered?: boolean;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  if (!evidence) return <span style={LC.hint}>{t("systems.lifecycle.evidence.none")}</span>;
  const sha = evidence.sha256 ?? null;
  const ref = evidence.campaign_id ?? (sha ? truncHash(sha) : "—");
  const label = evidence.nombre || ref;

  const download = async (hash: string) => {
    setBusy(true);
    const ok = await downloadEvidenceBlob(name, area, hash, version);
    setBusy(false);
    if (!ok) toast.error(t("systems.lifecycle.evidence.downloadFailed"));
  };

  return (
    <span style={{ ...LC.row, gap: 6, minWidth: 0 }}>
      {evidence.tipo === "fichero" ? null : <span style={LC.hint}>{t(`systems.lifecycle.evidence.kinds.${evidence.tipo}`)}</span>}
      <span style={{ ...LC.text, fontSize: 12 }}>{label}</span>
      {label === ref ? null : (
        <span title={sha ?? undefined} style={{ ...LC.hint, ...LC.mono }}>
          {ref}
        </span>
      )}
      {evidence.tipo === "fichero" && sha ? (
        <SysButton
          variant="ghost"
          size="compact"
          icon={Download}
          loading={busy}
          aria-label={t("systems.lifecycle.evidence.downloadAria", { name: label })}
          title={sha}
          onClick={() => void download(sha)}
        >
          {t("systems.lifecycle.evidence.download")}
        </SysButton>
      ) : null}
      {altered ? <StatusChip tone="error" icon={CircleX} label={t("systems.lifecycle.evidence.altered")} /> : null}
    </span>
  );
}

/** «Registrado por #7 · 2026-12-15 10:00», con la clave que toque. */
export function Signed({ labelKey, autor, fecha }: { labelKey: string; autor: unknown; fecha: string | null | undefined }) {
  const t = useT();
  return <span style={LC.hint}>{t(labelKey, { who: who(t, autor), date: shortDate(fecha) })}</span>;
}

/** Bloque plegado con su título. */
export function Collapsible({ title, children, open = false }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details open={open}>
      <summary className={FOCUS_RING} style={{ ...LC.h4, cursor: "pointer", borderRadius: 4 }}>
        {title}
      </summary>
      <div style={{ ...LC.stack, marginTop: 10 }}>{children}</div>
    </details>
  );
}

// ── Piezas compartidas: diálogo de un acto humano ────────────────────────────

/**
 * Diálogo de un acto que firma una persona. `check` da los avisos que faltan antes de enviar y `run` lo manda; los
 * rechazos del servidor salen con su regla. `final` pide una confirmación expresa: es para lo que no se puede
 * deshacer. Si el servidor rechazó por conflicto, `onClose` avisa de que lo que hay en pantalla puede ser viejo.
 */
export function ActDialog({
  title,
  description,
  submitLabel,
  doneMessage,
  final = false,
  check,
  run,
  onClose,
  onDone,
  children,
}: {
  title: string;
  description?: string;
  submitLabel: string;
  doneMessage: string;
  final?: boolean;
  check?: () => string[];
  run: () => Promise<HumanWriteResult<unknown>>;
  onClose: (stale: boolean) => void;
  onDone: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const [confirmed, setConfirmed] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const [refusals, setRefusals] = useState<Finding[]>([]);
  const [stale, setStale] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const pending = check?.() ?? [];
    if (final && !confirmed) pending.push(t("systems.lifecycle.needFinal"));
    setMissing(pending);
    setRefusals([]);
    if (pending.length > 0) return;
    setSubmitting(true);
    try {
      const res = await run();
      if ("ok" in res) {
        toast.success(doneMessage);
        onDone();
        return;
      }
      if ("conflict" in res) setStale(true);
      const found = "conflict" in res ? [res.conflict] : res.validationErrors;
      // Un 422 de forma (el `detail` de FastAPI) no trae reglas: sin esto el diálogo no diría nada.
      setRefusals(found.length > 0 ? found : [{ campo: "", regla: "", mensaje: t("systems.lifecycle.refusedNoDetail") }]);
    } catch (err) {
      setStale(true);
      setRefusals([findingFromError(err)]);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !submitting) onClose(stale);
      }}
    >
      <DialogContent
        className="sm:max-w-[640px]"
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
          <DialogTitle style={{ fontFamily: SANS, fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>{title}</DialogTitle>
          <DialogDescription style={{ fontFamily: SANS, fontSize: 14, color: "var(--ink-muted)" }}>
            {description ?? t("systems.lifecycle.humanOnly")}
          </DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={(e) => void submit(e)} style={{ ...LC.stack, gap: 14 }}>
          {children}
          {final ? (
            <label style={{ display: "inline-flex", alignItems: "flex-start", gap: 8, fontSize: 14, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className={FOCUS_RING}
                style={{ marginTop: 3 }}
              />
              <span>{t("systems.lifecycle.confirmFinal")}</span>
            </label>
          ) : null}
          {missing.length > 0 ? (
            <FindingList findings={missing.map((mensaje) => ({ campo: "", regla: "", mensaje }))} />
          ) : null}
          {refusals.length > 0 ? <FindingList findings={refusals} title={t("systems.lifecycle.serverRefused")} /> : null}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <SysButton variant="ghost" disabled={submitting} onClick={() => onClose(stale)}>
              {t("systems.common.cancel")}
            </SysButton>
            <SysButton type="submit" variant="primary" loading={submitting}>
              {submitLabel}
            </SysButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Confirmar y revocar un criterio (D-537) ──────────────────────────────────

type CriterionAct = { kind: "confirm" | "revoke"; gate: string; criterion: GateCriterionStatus };

type CriterionDialogProps = {
  name: string;
  version: string;
  act: CriterionAct;
  onClose: (stale: boolean) => void;
  onDone: () => void;
};

function ConfirmCriterionDialog({ name, version, act, onClose, onDone }: CriterionDialogProps) {
  const t = useT();
  const [evidence, setEvidence] = useState<EvidenceDraft>(NO_EVIDENCE);
  const [nota, setNota] = useState("");
  const criterion = act.criterion.id;
  return (
    <ActDialog
      title={t("systems.lifecycle.gates.confirmTitle", { criterion, gate: act.gate })}
      submitLabel={t("systems.lifecycle.gates.confirmSubmit")}
      doneMessage={t("systems.lifecycle.gates.confirmed", { criterion })}
      check={() => (hasEvidence(evidence) ? [] : [t("systems.lifecycle.evidence.need")])}
      run={() => confirmGateCriterion(name, version, act.gate, criterion, { ...evidencePayload(evidence), nota })}
      onClose={onClose}
      onDone={onDone}
    >
      <p style={LC.text}>{act.criterion.texto}</p>
      <EvidenceFields value={evidence} onChange={setEvidence} />
      <TextField label={t("systems.lifecycle.note")} value={nota} onChange={setNota} rows={2} />
    </ActDialog>
  );
}

function RevokeCriterionDialog({ name, version, act, onClose, onDone }: CriterionDialogProps) {
  const t = useT();
  const [motivo, setMotivo] = useState("");
  const criterion = act.criterion.id;
  return (
    <ActDialog
      title={t("systems.lifecycle.gates.revokeTitle", { criterion, gate: act.gate })}
      submitLabel={t("systems.lifecycle.gates.revokeSubmit")}
      doneMessage={t("systems.lifecycle.gates.revoked", { criterion })}
      check={() => (motivo.trim() ? [] : [t("systems.lifecycle.gates.revokeNeedReason")])}
      run={() => revokeGateCriterion(name, version, act.gate, criterion, motivo.trim())}
      onClose={onClose}
      onDone={onDone}
    >
      <p style={LC.text}>{act.criterion.texto}</p>
      <TextField label={`${t("systems.lifecycle.gates.revokeReason")} *`} value={motivo} onChange={setMotivo} rows={3} />
    </ActDialog>
  );
}

// ── Gates y criterios ────────────────────────────────────────────────────────

const GATE_VISUAL: Record<GateEstado, { tone: Tone; icon: LucideIcon; labelKey: string }> = {
  pasa: { tone: "success", icon: CircleCheck, labelKey: "systems.gates.pass" },
  blocked: { tone: "error", icon: CircleX, labelKey: "systems.gates.blocked" },
  no_evaluable: { tone: "neutral", icon: CircleDot, labelKey: "systems.gates.pending" },
};

const CRITERION_VISUAL: Record<GateCriterionState, { tone: Tone; icon: LucideIcon }> = {
  pasa: { tone: "success", icon: CircleCheck },
  pendiente: { tone: "neutral", icon: CircleDot },
  fallido: { tone: "error", icon: CircleX },
  alterado: { tone: "error", icon: CircleAlert },
};

function CriterionRow({
  name,
  version,
  gate,
  criterion,
  human,
  control,
  busy,
  onAct,
}: {
  name: string;
  version: string;
  gate: string;
  criterion: GateCriterionStatus;
  human: HumanGateCriterion | null;
  control: LifecycleControlMeta | null;
  busy: boolean;
  onAct: (act: CriterionAct) => void;
}) {
  const t = useT();
  const visual = CRITERION_VISUAL[criterion.estado] ?? CRITERION_VISUAL.pendiente;
  const automatic = criterion.regla !== null;
  const confirmation = human?.confirmacion ?? criterion.confirmacion;
  return (
    <li style={{ ...LC.item, background: "var(--surface-1)", border: "1px solid var(--surface-3)" }}>
      <div style={LC.row}>
        <span style={{ ...LC.mono, fontSize: 13, fontWeight: 600 }}>{criterion.id}</span>
        <StatusChip tone={visual.tone} icon={visual.icon} label={t(`systems.lifecycle.gates.states.${criterion.estado}`)} />
        <StatusChip
          tone={automatic ? "info" : "neutral"}
          icon={automatic ? Cpu : UserCheck}
          label={t(automatic ? "systems.lifecycle.gates.automatic" : "systems.lifecycle.gates.human")}
        />
        <span style={LC.hint}>
          {t(`systems.lifecycle.gates.moments.${criterion.momento}`)} · {t(`systems.lifecycle.gates.effects.${criterion.efecto}`)}
        </span>
      </div>
      <p style={LC.text}>{criterion.texto}</p>
      {automatic ? (
        <p style={LC.hint}>
          <span style={LC.mono}>{criterion.regla}</span>
          {control ? ` · ${control.descripcion}` : null}
        </p>
      ) : null}
      {criterion.mensaje ? <p style={LC.hint}>{criterion.mensaje}</p> : null}
      {automatic ? null : (
        <>
          {confirmation ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <Signed labelKey="systems.lifecycle.gates.confirmedBy" autor={confirmation.autor} fecha={confirmation.fecha} />
              <EvidenceLink
                name={name}
                area="gate-criteria"
                version={version}
                evidence={confirmation.evidencia}
                altered={human?.estado === "alterado"}
              />
              {confirmation.nota ? <p style={LC.hint}>{confirmation.nota}</p> : null}
            </div>
          ) : human?.revocada_en ? (
            <p style={LC.hint}>{t("systems.lifecycle.gates.revokedOn", { date: shortDate(human.revocada_en) })}</p>
          ) : null}
          <span>
            <SysButton
              variant={confirmation ? "danger-outline" : "secondary"}
              size="compact"
              disabled={busy}
              onClick={() => onAct({ kind: confirmation ? "revoke" : "confirm", gate, criterion })}
            >
              {t(confirmation ? "systems.lifecycle.gates.revoke" : "systems.lifecycle.gates.confirm")}
            </SysButton>
          </span>
        </>
      )}
    </li>
  );
}

function GateChip({ estado }: { estado: GateEstado }) {
  const t = useT();
  const visual = GATE_VISUAL[estado] ?? GATE_VISUAL.no_evaluable;
  return <StatusChip tone={visual.tone} icon={visual.icon} label={t(visual.labelKey)} />;
}

/** Etapas en su orden, con sus gates; los gates de ninguna etapa, al final. */
function StageTimeline({ etapas, gates }: { etapas: readonly LifecycleStage[]; gates: readonly GateCriteriaGate[] }) {
  const t = useT();
  const byId = new Map(gates.map((g) => [g.gate, g]));
  const staged = new Set(etapas.flatMap((e) => e.gate_ids ?? []));
  const rest = gates.filter((g) => !staged.has(g.gate));
  const gateRow = (id: string) => {
    const g = byId.get(id);
    return (
      <span key={id} style={{ ...LC.row, gap: 4 }}>
        <span style={{ ...LC.mono, fontSize: 12, fontWeight: 600 }}>{id}</span>
        {g ? <GateChip estado={g.estado} /> : null}
      </span>
    );
  };
  return (
    <section aria-label={t("systems.lifecycle.gates.stages")} style={LC.stack}>
      <h4 style={LC.h4}>{t("systems.lifecycle.gates.stages")}</h4>
      {etapas.length === 0 ? (
        <p style={LC.hint}>{t("systems.lifecycle.gates.noStages")}</p>
      ) : (
        <ol style={LC.list}>
          {etapas.map((e) => (
            <li key={e.id} style={LC.item}>
              <div style={LC.row}>
                <span style={{ ...LC.text, fontWeight: 600 }}>{idName(e.id, e.nombre)}</span>
                {(e.gate_ids ?? []).map(gateRow)}
              </div>
              {e.descripcion ? <p style={LC.hint}>{e.descripcion}</p> : null}
            </li>
          ))}
          {rest.length > 0 ? (
            <li style={LC.item}>
              <div style={LC.row}>
                <span style={{ ...LC.text, fontWeight: 600 }}>{t("systems.lifecycle.gates.unstaged")}</span>
                {rest.map((g) => gateRow(g.gate))}
              </div>
            </li>
          ) : null}
        </ol>
      )}
    </section>
  );
}

/** Criterios que se aplicaron a esta revisión y los actos registrados sobre ellos (D-539). */
function AppliedCriteria({ name, version, data }: { name: string; version: string; data: GateCriteriaResponse }) {
  const t = useT();
  const historial = [...data.historial].sort((a, b) => b.seq - a.seq);
  return (
    <>
      <Collapsible title={t("systems.lifecycle.gates.applied", { version: `${name}@${version}` })}>
        <p style={LC.hint}>{t("systems.lifecycle.gates.appliedHint")}</p>
        <ul style={LC.list}>
          {data.criterios_aplicados.map((g) => (
            <li key={g.gate} style={LC.item}>
              <div style={LC.row}>
                <span style={{ ...LC.text, fontWeight: 600 }}>{idName(g.gate, g.nombre)}</span>
                <span style={LC.hint}>{t(`systems.lifecycle.gates.positions.${g.posicion}`)}</span>
              </div>
              {g.criterios.length === 0 ? (
                <p style={LC.hint}>{t("systems.lifecycle.gates.noCriteria")}</p>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {g.criterios.map((c) => (
                    <li key={c.id} style={LC.text}>
                      <span style={LC.mono}>{c.id}</span> · {c.texto}{" "}
                      <span style={LC.hint}>
                        {t(`systems.lifecycle.gates.moments.${c.momento}`)} · {t(`systems.lifecycle.gates.effects.${c.efecto}`)} ·{" "}
                        {c.regla ?? t("systems.lifecycle.gates.human")}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </Collapsible>
      <Collapsible title={t("systems.lifecycle.gates.history")}>
        {historial.length === 0 ? (
          <p style={LC.hint}>{t("systems.lifecycle.gates.historyEmpty")}</p>
        ) : (
          <ul style={LC.list}>
            {historial.map((h) => (
              <li key={h.seq} style={LC.item}>
                <span style={LC.text}>
                  {t(
                    h.tipo === "confirmacion"
                      ? "systems.lifecycle.gates.historyConfirmation"
                      : "systems.lifecycle.gates.historyRevocation",
                  )}{" "}
                  · <span style={LC.mono}>{`${h.gate} / ${h.criterio}`}</span>
                </span>
                <Signed labelKey="systems.lifecycle.recordedBy" autor={h.autor} fecha={h.fecha} />
                {h.tipo === "confirmacion" ? (
                  <EvidenceLink name={name} area="gate-criteria" version={version} evidence={h.evidencia} />
                ) : (
                  <p style={LC.hint}>{h.motivo}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Collapsible>
    </>
  );
}

export interface LifecycleGatesPanelProps {
  name: string;
  /** Versión en pantalla. El contenedor lo monta con `key` por `name@version`. */
  version: string;
  spec: SystemSpecJson;
  /** Campaña con la que se pidió el veredicto del rail (`null` = la automática). */
  campaignId: string | null;
  /** Tras confirmar o revocar: el contenedor reevalúa el veredicto. */
  onLifecycleChanged?: () => void;
}

/** Etapas, gates y criterios de `name@version`, con la confirmación humana de los que la piden (SYS-69). */
export function LifecycleGatesPanel({ name, version, spec, campaignId, onLifecycleChanged }: LifecycleGatesPanelProps) {
  const t = useT();
  const [tick, setTick] = useState(0);
  const [act, setAct] = useState<CriterionAct | null>(null);
  const read = useCallback(() => getGateCriteria(name, version, campaignId), [name, version, campaignId]);
  const { state, refreshing } = useRead(read, tick);
  // Los controles sólo explican cada regla: si no se leen, queda su id.
  const controls = useRead(getLifecycleControls).state;
  const controlById = new Map((controls.status === "ready" ? (controls.data ?? []) : []).map((c) => [c.id, c]));

  const reload = () => setTick((n) => n + 1);
  const dialogProps = {
    name,
    version,
    onClose: (stale: boolean) => {
      setAct(null);
      if (stale) reload();
    },
    onDone: () => {
      setAct(null);
      reload();
      onLifecycleChanged?.();
    },
  };

  const gateBlock = (g: GateCriteriaGate, data: GateCriteriaResponse) => (
    <li key={g.gate} style={LC.item}>
      <div style={LC.row}>
        <span style={{ ...LC.mono, fontSize: 14, fontWeight: 600 }}>{g.gate}</span>
        <span style={{ ...LC.text, fontWeight: 600 }}>{g.nombre}</span>
        <GateChip estado={g.estado} />
        <span style={LC.hint}>{t(`systems.lifecycle.gates.positions.${g.posicion}`)}</span>
      </div>
      {g.criterios.length === 0 ? (
        <p style={LC.hint}>{t("systems.lifecycle.gates.noCriteria")}</p>
      ) : (
        <ul style={LC.list}>
          {g.criterios.map((c) => (
            <CriterionRow
              key={c.id}
              name={name}
              version={version}
              gate={g.gate}
              criterion={c}
              human={data.criterios_humanos[g.gate]?.[c.id] ?? null}
              control={c.regla ? (controlById.get(c.regla) ?? null) : null}
              busy={refreshing}
              onAct={setAct}
            />
          ))}
        </ul>
      )}
    </li>
  );

  const content = (data: GateCriteriaResponse) => {
    if (data.gates.length === 0) {
      // Un ciclo declarado que no vale no configura nada; decir que no hay ninguno sería falso.
      const declared = (spec.lifecycle?.gates ?? []).length > 0 || (spec.lifecycle?.etapas ?? []).length > 0;
      return (
        <SysCard>
          {declared ? (
            <Notice tone="warn">{t("systems.lifecycle.gates.invalid")}</Notice>
          ) : (
            <p style={LC.text}>{t("systems.lifecycle.gates.empty")}</p>
          )}
        </SysCard>
      );
    }
    const productGates = data.gates.filter((g) => g.posicion !== "post_g6");
    const postGates = data.gates.filter((g) => g.posicion === "post_g6");
    return (
      <>
        <SysCard>
          <StageTimeline etapas={data.etapas} gates={data.gates} />
        </SysCard>
        <SysCard>
          <section aria-label={t("systems.lifecycle.gates.product")} style={LC.stack}>
            <h4 style={LC.h4}>{t("systems.lifecycle.gates.product")}</h4>
            <ul style={LC.list}>{productGates.map((g) => gateBlock(g, data))}</ul>
          </section>
        </SysCard>
        {postGates.length > 0 ? (
          <SysCard>
            <section aria-label={t("systems.lifecycle.gates.post")} style={LC.stack}>
              <h4 style={LC.h4}>{t("systems.lifecycle.gates.post")}</h4>
              <p style={LC.hint}>{t("systems.lifecycle.gates.postHint")}</p>
              <ul style={LC.list}>{postGates.map((g) => gateBlock(g, data))}</ul>
            </section>
          </SysCard>
        ) : null}
        <SysCard>
          <div style={LC.stack}>
            <AppliedCriteria name={name} version={version} data={data} />
          </div>
        </SysCard>
      </>
    );
  };

  return (
    <div style={{ ...LC.stack, gap: 16 }}>
      <SysCard>
        <div style={LC.stack}>
          <PanelHeader title={t("systems.lifecycle.gates.title")} busy={refreshing} onReload={reload} />
          <p style={LC.hint}>{t("systems.lifecycle.gates.railHint")}</p>
          <p style={LC.hint}>{t("systems.lifecycle.humanOnly")}</p>
          {state.status === "ready" ? null : <ReadPending state={state} reference={`${name}@${version}`} onRetry={reload} />}
        </div>
      </SysCard>
      {state.status === "ready" ? content(state.data) : null}
      {act?.kind === "confirm" ? <ConfirmCriterionDialog act={act} {...dialogProps} /> : null}
      {act?.kind === "revoke" ? <RevokeCriterionDialog act={act} {...dialogProps} /> : null}
    </div>
  );
}
