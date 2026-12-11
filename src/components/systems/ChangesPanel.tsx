"use client";

// Panel «Cambios» de la pestaña «Gestión técnica» (fase 25, SYS-64; D-498, D-499, D-500, D-501, D-518, D-522).
//
// - D-498: lista las solicitudes de cambio del sistema (`listChanges`) con su estado reproducido por el servidor
//   y los avisos `cambio_estado_sin_registro`; registra una solicitud nueva (id, título, descripción, versión
//   base y elementos elegidos de la spec) y pide al servidor su evaluación. El detalle enseña el registro de la
//   solicitud (tipo, autor y fecha) y el impacto evaluado (etiquetas y elementos con su sección) antes de
//   cualquier aprobación.
// - D-498 / D-518 / D-500: aprobar la orden es un acto de una persona en este panel; elige el alcance
//   autorizado, añade riesgos aceptados y confirma el `impacto_sha256` que vio.
// - D-499: el contraste enseña el diff final del borrador de la orden contra su base, con lo que queda fuera
//   del alcance resaltado; un resultado fuera de alcance devuelve la orden a revisión (`orden_excedida`).
// - D-501: si otra orden publicó antes, la reevaluación da su veredicto (`dentro_de_alcance` o `impacto_nuevo`).
// - D-500: tras publicar, los riesgos aceptados con prueba pendiente se cierran con un fichero de evidencia.
// - D-522: sin UI-SPEC; sigue `ImpactView` (cargando, error y «Reintentar»), `DecisionsPanel` (tabla) y las
//   primitivas de `ui.tsx`. Todo el texto sale de `i18n/systems.ts` en los dos idiomas (D-162).
//
// Amenazas:
// - T-25-1701: todo texto del servidor (ECR, impacto, diff, mensajes) se pinta como nodo de texto de React.
// - T-25-1702: la aprobación envía el `impacto_sha256` de la evaluación que se pintó; el servidor lo vuelve a
//   comprobar (`impacto_obsoleto`).
// - T-25-1703: la confirmación del contraste envía los dos hashes de la vista previa; el servidor los recalcula
//   (`contraste_obsoleto`).
// - T-25-1704: ningún formulario tiene campo de autor; el servidor lo toma del JWT.
// - 25-19 (D-501): tras una reevaluación dentro de alcance (`base_reevaluada` en una orden aprobada o contrastada),
//   «Rebasar el borrador de la orden» pide la propuesta (`rebaseProposal`), la resuelve con `ThreeWayResolution` y
//   la aplica (`applyRebase`) con el `rev` del carril (`getEcoDraft`); después recuerda que hay que contrastar otra
//   vez. T-25-1901/T-25-1902: aplicar sólo sin discrepancias abiertas y con el `proposal_sha256` que se vio.

import { useEffect, useMemo, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Circle, CircleAlert, CircleCheck, CircleDot, CircleX, PenLine, Plus, RefreshCw, X, type LucideIcon } from "lucide-react";
import { useT, type Translate } from "@/lib/i18n";
import {
  SystemsApiError,
  applyRebase,
  approveChangeOrder,
  closeFollowUp,
  confirmContrast,
  contrastPreview,
  evaluateChange,
  fileChangeRequest,
  getChange,
  getEcoDraft,
  listChanges,
  rebaseProposal,
  reevaluateChange,
  rejectChange,
  returnChange,
} from "@/lib/systems";
import { IMPACT_LABELS, changeStateTone, ruleCopyKey, traceKey, type ManagementTone } from "@/lib/systemsModel";
import type {
  ChangeDetail as ChangeDetailResponse,
  ChangeElementRef,
  ChangeEvaluationEntry,
  ChangeLedgerEntry,
  ChangeSummary,
  ChangesListResponse,
  ContrastPreview,
  EcoRebaseProposal,
  Finding,
  ImpactLabel,
  Merge3Resolution,
  SystemSpecJson,
} from "@/lib/systemsTypes";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { ThreeWayResolution } from "./ThreeWayResolution";
import { traceSectionLabel } from "./TraceGraphCanvas";
import { FOCUS_RING, StatusChip, SysButton, SysCard, TONES } from "./ui";

// ── Estilos ──────────────────────────────────────────────────────────────────

const SANS = "var(--quasar-font-sans)";
const MONO = "var(--quasar-font-mono)";
const H3: CSSProperties = { margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" };
const H4: CSSProperties = { margin: 0, fontSize: 13, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" };
const HINT: CSSProperties = { margin: 0, fontSize: 12, lineHeight: 1.45, color: "var(--ink-muted)" };
const LABEL: CSSProperties = { fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };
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
  padding: "10px 12px",
  fontSize: 12,
  fontWeight: 600,
  lineHeight: 1.4,
  color: "var(--ink-muted)",
  borderBottom: "1px solid var(--sys-divider)",
};
const TD: CSSProperties = {
  padding: "10px 12px",
  fontSize: 13,
  lineHeight: 1.45,
  color: "var(--ink-primary)",
  borderBottom: "1px solid var(--sys-divider)",
  verticalAlign: "top",
};

const TONE_ICON: Record<ManagementTone, LucideIcon> = {
  success: CircleCheck,
  warning: CircleAlert,
  error: CircleX,
  info: CircleDot,
  neutral: Circle,
};

/** Secciones de la spec que no son elementos que pueda referir una solicitud (`relations._secciones_elemento`). */
const NOT_ELEMENT_SECTIONS: ReadonlySet<string> = new Set([
  "relations",
  "delivery_items",
  "incidents",
  "maintenance_tasks",
  "disposal_tasks",
  "supplier_specs",
]);

/** Tope de filas visibles en un selector de elementos (el resto se alcanza filtrando). */
const MAX_VISIBLE_OPTIONS = 200;

// ── Ayudantes ────────────────────────────────────────────────────────────────

/** Opción de un selector de elementos: `(seccion, id)` con su clave estable y su nombre si se conoce. */
interface PickOption {
  key: string;
  seccion: string;
  id: string;
  nombre: string | null;
}

function pickOption(seccion: string, id: string, nombre: string | null = null): PickOption {
  return { key: traceKey(seccion, id), seccion, id, nombre };
}

/**
 * Elementos de la spec que se pueden referir: toda sección de lista cuyos ítems tienen `id` de texto, salvo
 * `relations` y las secciones de fases posteriores (espejo de `relations._secciones_elemento`).
 */
function specElements(spec: SystemSpecJson | null): PickOption[] {
  if (!spec) return [];
  const out: PickOption[] = [];
  const seen = new Set<string>();
  for (const [seccion, value] of Object.entries(spec as unknown as Record<string, unknown>)) {
    if (NOT_ELEMENT_SECTIONS.has(seccion) || !Array.isArray(value)) continue;
    for (const item of value) {
      if (item === null || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.id !== "string" || !rec.id) continue;
      const key = traceKey(seccion, rec.id);
      if (seen.has(key)) continue;
      seen.add(key);
      const nombre =
        typeof rec.nombre === "string" && rec.nombre
          ? rec.nombre
          : typeof rec.titulo === "string" && rec.titulo
            ? rec.titulo
            : null;
      out.push({ key, seccion, id: rec.id, nombre });
    }
  }
  return out;
}

/** Une listas de opciones sin repetir clave; la primera aparición manda (conserva su nombre). */
function mergeOptions(...lists: readonly (readonly PickOption[])[]): PickOption[] {
  const out: PickOption[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    for (const o of list) {
      if (seen.has(o.key)) continue;
      seen.add(o.key);
      out.push(o);
    }
  }
  return out;
}

/** «REQ R-1» o «Campos generales» para `('general', '')`. */
function elementLabel(t: Translate, e: { seccion: string; id: string }): string {
  if (e.seccion === "general") return t("systems.changes.picker.general");
  return `${traceSectionLabel(t, e.seccion)} ${e.id}`;
}

function refsOf(options: readonly PickOption[], selected: ReadonlySet<string>): ChangeElementRef[] {
  return options.filter((o) => selected.has(o.key)).map((o) => ({ seccion: o.seccion, id: o.id }));
}

/** Texto de una etiqueta del servidor con la clave i18n o, si no la hay, el valor tal cual. */
function copyOr(t: Translate, key: string, raw: string): string {
  const text = t(key);
  return text === key ? raw : text;
}

/** Fecha del registro en forma legible y estable (`AAAA-MM-DD hh:mm`); el valor tal cual si no es ISO. */
function shortDate(fecha: string | null | undefined): string {
  if (!fecha) return "—";
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(fecha);
  return m ? `${m[1]} ${m[2]}` : fecha;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v ? v : null;
}

/** Parte los hallazgos del servidor por campo (`campo`, `campo[n]`, `campo.x`); el resto va aparte. */
function splitFindings(
  findings: readonly Finding[],
  fields: readonly string[],
): { byField: Map<string, Finding[]>; rest: Finding[] } {
  const byField = new Map<string, Finding[]>();
  const rest: Finding[] = [];
  for (const f of findings) {
    const campo = typeof f.campo === "string" ? f.campo : "";
    const field = fields.find((x) => campo === x || campo.startsWith(`${x}[`) || campo.startsWith(`${x}.`));
    if (field === undefined) {
      rest.push(f);
      continue;
    }
    byField.set(field, [...(byField.get(field) ?? []), f]);
  }
  return { byField, rest };
}

/** Hallazgo a partir de un error que lanzó el cliente (404 y demás estados no previstos). */
function findingFromError(err: unknown, campo = ""): Finding {
  if (err instanceof SystemsApiError) return { campo, regla: err.code, mensaje: err.message };
  return { campo, regla: "", mensaje: err instanceof Error ? err.message : String(err) };
}

/** Última evaluación del registro con la forma que pinta el panel, o `null`. */
function lastEvaluation(entradas: readonly ChangeLedgerEntry[]): ChangeEvaluationEntry | null {
  for (let i = entradas.length - 1; i >= 0; i -= 1) {
    const e = entradas[i];
    if (e.tipo !== "evaluacion") continue;
    const impacto = (e as Record<string, unknown>).impacto;
    if (
      typeof e.impacto_sha256 === "string" &&
      impacto !== null &&
      typeof impacto === "object" &&
      Array.isArray((impacto as { resultados?: unknown }).resultados) &&
      Array.isArray(e.impacto_ids)
    ) {
      return e as ChangeEvaluationEntry;
    }
    return null;
  }
  return null;
}

function stateChip(t: Translate, estado: string) {
  const tone = changeStateTone(estado);
  return <StatusChip tone={tone} icon={TONE_ICON[tone]} label={copyOr(t, `systems.changes.states.${estado}`, estado)} />;
}

// ── Piezas compartidas ───────────────────────────────────────────────────────

/** Un hallazgo del servidor: la regla con su texto traducido (o el código) y el mensaje del servidor. */
function FindingText({ finding }: { finding: Finding }) {
  const t = useT();
  const key = ruleCopyKey(finding.regla);
  const label = key ? t(key) : finding.regla;
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", gap: 2, minWidth: 0, wordBreak: "break-word" }}>
      {label ? <span style={{ fontWeight: 600 }}>{label}</span> : null}
      {finding.mensaje && finding.mensaje !== label ? <span style={{ color: "var(--ink-muted)" }}>{finding.mensaje}</span> : null}
    </span>
  );
}

function ErrorList({ findings, title }: { findings: readonly Finding[]; title?: string }) {
  const t = useT();
  if (findings.length === 0) return null;
  const palette = TONES.error;
  return (
    <div
      role="alert"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        padding: "8px 12px",
        borderRadius: 10,
        fontSize: 12,
        lineHeight: 1.45,
        color: "var(--ink-primary)",
        background: palette.emphasis?.rowTint,
        border: `1px solid ${palette.emphasis?.border ?? palette.text}`,
      }}
    >
      <strong style={{ color: palette.text }}>{title ?? t("systems.changes.errors.title")}</strong>
      <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 }}>
        {findings.map((f, i) => (
          <li key={`${f.campo}\u0000${f.regla}\u0000${i}`}>
            <FindingText finding={f} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function FieldErrors({ findings }: { findings: readonly Finding[] | undefined }) {
  if (!findings || findings.length === 0) return null;
  return (
    <ul role="alert" style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.45, color: TONES.error.text }}>
      {findings.map((f, i) => (
        <li key={`${f.regla}\u0000${i}`}>
          <FindingText finding={f} />
        </li>
      ))}
    </ul>
  );
}

function Band({ tone = "warning", children }: { tone?: "warning" | "error" | "info"; children: ReactNode }) {
  const palette = TONES[tone];
  return (
    <div
      role="note"
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 8,
        padding: "8px 12px",
        borderRadius: 10,
        fontSize: 12,
        lineHeight: 1.45,
        color: palette.emphasis?.text ?? palette.text,
        background: palette.emphasis?.bg ?? palette.chipBg,
        border: `1px solid ${palette.emphasis?.border ?? palette.text}`,
      }}
    >
      <CircleAlert size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
      <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0, wordBreak: "break-word" }}>{children}</div>
    </div>
  );
}

function Field({ id, label, hint, errors, children }: { id: string; label: string; hint?: string; errors?: readonly Finding[]; children: ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <label htmlFor={id} style={LABEL}>
        {label}
      </label>
      {children}
      {hint ? <p style={HINT}>{hint}</p> : null}
      <FieldErrors findings={errors} />
    </div>
  );
}

/** Lista corta de elementos `(seccion, id)` como texto. */
function ElementList({ items }: { items: readonly { seccion: string; id: string }[] }) {
  const t = useT();
  if (items.length === 0) return <span style={HINT}>{t("systems.common.none")}</span>;
  return (
    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.5, color: "var(--ink-primary)" }}>
      {items.map((e) => (
        <li key={traceKey(e.seccion, e.id)} style={{ fontFamily: MONO, wordBreak: "break-word" }}>
          {elementLabel(t, e)}
        </li>
      ))}
    </ul>
  );
}

/**
 * Selector de elementos `(seccion, id)` con filtro: casillas sobre las opciones (las de la spec y las que traiga
 * la solicitud). La selección es un conjunto de claves `traceKey`.
 */
function ElementPicker({
  id,
  label,
  options,
  selected,
  onChange,
  errors,
}: {
  id: string;
  label: string;
  options: readonly PickOption[];
  selected: ReadonlySet<string>;
  onChange: (next: ReadonlySet<string>) => void;
  errors?: readonly Finding[];
}) {
  const t = useT();
  const [filter, setFilter] = useState("");
  const needle = filter.trim().toLowerCase();
  const matching = needle
    ? options.filter((o) => `${elementLabel(t, o)} ${o.nombre ?? ""}`.toLowerCase().includes(needle))
    : options;
  const visible = matching.slice(0, MAX_VISIBLE_OPTIONS);
  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange(next);
  };
  return (
    <fieldset style={{ border: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
      <legend style={{ ...LABEL, padding: 0, marginBottom: 6 }}>{label}</legend>
      {options.length === 0 ? (
        <p style={HINT}>{t("systems.changes.picker.none")}</p>
      ) : (
        <>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <input
              id={id}
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t("systems.changes.picker.filter")}
              aria-label={t("systems.changes.picker.filter")}
              className={FOCUS_RING}
              style={{ ...INPUT, flex: 1, minWidth: 180 }}
            />
            <span style={HINT}>{t("systems.changes.picker.selected", { n: selected.size })}</span>
            {selected.size > 0 ? (
              <SysButton variant="ghost" size="compact" onClick={() => onChange(new Set())}>
                {t("systems.changes.picker.clear")}
              </SysButton>
            ) : null}
          </div>
          <div
            style={{
              maxHeight: 240,
              overflowY: "auto",
              border: "1px solid var(--sys-line)",
              borderRadius: 10,
              padding: 6,
              display: "flex",
              flexDirection: "column",
              gap: 2,
            }}
          >
            {visible.length === 0 ? <p style={{ ...HINT, padding: 6 }}>{t("systems.changes.picker.empty")}</p> : null}
            {visible.map((o) => (
              <label
                key={o.key}
                style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 6px", fontSize: 13, cursor: "pointer", minWidth: 0 }}
              >
                <input type="checkbox" checked={selected.has(o.key)} onChange={() => toggle(o.key)} className={FOCUS_RING} />
                <span style={{ fontFamily: MONO, fontSize: 12, flexShrink: 0 }}>{elementLabel(t, o)}</span>
                {o.nombre ? (
                  <span style={{ color: "var(--ink-muted)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {o.nombre}
                  </span>
                ) : null}
              </label>
            ))}
          </div>
          {matching.length > visible.length ? (
            <p style={HINT}>{t("systems.changes.picker.more", { shown: visible.length, total: matching.length })}</p>
          ) : null}
        </>
      )}
      <FieldErrors findings={errors} />
    </fieldset>
  );
}

// ── Registrar una solicitud ──────────────────────────────────────────────────

const FILE_FIELDS = ["cr_id", "titulo", "descripcion", "baseline_version", "ref_ids"] as const;

function FileChangeForm({
  name,
  version,
  options,
  onFiled,
  onCancel,
}: {
  name: string;
  version: string;
  options: readonly PickOption[];
  onFiled: (crId: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [crId, setCrId] = useState("");
  const [titulo, setTitulo] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [base, setBase] = useState(version);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const { byField, rest } = splitFindings(findings, FILE_FIELDS);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const refs = refsOf(options, selected);
    if (!crId.trim() || !titulo.trim() || !base.trim() || refs.length === 0) {
      setFormError(t("systems.changes.file.required"));
      return;
    }
    setFormError(null);
    setFindings([]);
    setBusy(true);
    try {
      const res = await fileChangeRequest(name, {
        cr_id: crId.trim(),
        titulo: titulo.trim(),
        descripcion: descripcion.trim() || null,
        baseline_version: base.trim(),
        ref_ids: refs,
      });
      if ("ok" in res) {
        toast.success(t("systems.changes.file.done", { id: crId.trim() }));
        onFiled(crId.trim());
        return;
      }
      if ("validationErrors" in res) setFindings(res.validationErrors);
      else setFindings([res.conflict]);
    } catch (err) {
      // 404 `base_inexistente` lanza: la versión base no está publicada.
      const f = findingFromError(err);
      setFindings([f.regla === "base_inexistente" ? { ...f, campo: "baseline_version" } : f]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SysCard>
      <form onSubmit={(e) => void submit(e)} style={{ display: "flex", flexDirection: "column", gap: 12 }} aria-label={t("systems.changes.file.title")}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <h3 style={H3}>{t("systems.changes.file.title")}</h3>
          <SysButton variant="ghost" size="compact" icon={X} onClick={onCancel} style={{ marginLeft: "auto" }} disabled={busy}>
            {t("systems.common.cancel")}
          </SysButton>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 12 }}>
          <Field id="cr-file-id" label={t("systems.changes.file.crId")} hint={t("systems.changes.file.crIdHint")} errors={byField.get("cr_id")}>
            <input id="cr-file-id" value={crId} onChange={(e) => setCrId(e.target.value)} className={FOCUS_RING} style={{ ...INPUT, fontFamily: MONO }} />
          </Field>
          <Field id="cr-file-base" label={t("systems.changes.file.base")} hint={t("systems.changes.file.baseHint")} errors={byField.get("baseline_version")}>
            <input id="cr-file-base" value={base} onChange={(e) => setBase(e.target.value)} className={FOCUS_RING} style={{ ...INPUT, fontFamily: MONO }} />
          </Field>
        </div>
        <Field id="cr-file-title" label={t("systems.changes.file.titleField")} errors={byField.get("titulo")}>
          <input id="cr-file-title" value={titulo} onChange={(e) => setTitulo(e.target.value)} className={FOCUS_RING} style={INPUT} />
        </Field>
        <Field id="cr-file-description" label={t("systems.changes.file.description")} errors={byField.get("descripcion")}>
          <Textarea id="cr-file-description" value={descripcion} rows={3} onChange={(e) => setDescripcion(e.target.value)} />
        </Field>
        <ElementPicker
          id="cr-file-elements"
          label={t("systems.changes.file.elements")}
          options={options}
          selected={selected}
          onChange={setSelected}
          errors={byField.get("ref_ids")}
        />
        {formError ? (
          <p role="alert" style={{ ...HINT, color: TONES.error.text }}>
            {formError}
          </p>
        ) : null}
        <ErrorList findings={rest} />
        <span>
          <SysButton type="submit" variant="primary" loading={busy}>
            {t("systems.changes.file.submit")}
          </SysButton>
        </span>
      </form>
    </SysCard>
  );
}

// ── Evaluar ──────────────────────────────────────────────────────────────────

function EvaluateAction({
  name,
  summary,
  options,
  onDone,
}: {
  name: string;
  summary: ChangeSummary;
  options: readonly PickOption[];
  onDone: () => void;
}) {
  const t = useT();
  const devuelta = summary.estado === "devuelta";
  // Una orden devuelta puede evaluarse con otros elementos (A-25-07): los de la solicitud y los que la devolvieron.
  const pickable = useMemo(
    () =>
      mergeOptions(
        summary.ref_ids.map((r) => pickOption(r.seccion, r.id)),
        (summary.devolucion?.elementos ?? []).filter((e) => e.seccion !== "general").map((e) => pickOption(e.seccion, e.id)),
        options,
      ),
    [summary, options],
  );
  const [changing, setChanging] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(summary.ref_ids.map((r) => traceKey(r.seccion, r.id))));
  const [busy, setBusy] = useState(false);
  const [findings, setFindings] = useState<Finding[]>([]);
  const { byField, rest } = splitFindings(findings, ["ref_ids"]);

  const run = async () => {
    setFindings([]);
    setBusy(true);
    try {
      const res = await evaluateChange(name, summary.cr_id, devuelta && changing ? refsOf(pickable, selected) : undefined);
      if ("ok" in res) {
        toast.success(t("systems.changes.evaluate.done", { id: summary.cr_id }));
        onDone();
        return;
      }
      setFindings("validationErrors" in res ? res.validationErrors : [res.conflict]);
    } catch (err) {
      setFindings([findingFromError(err)]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <p style={HINT}>{t("systems.changes.evaluate.hint")}</p>
      {devuelta ? (
        <span>
          <SysButton variant="ghost" size="compact" onClick={() => setChanging((v) => !v)} disabled={busy}>
            {changing ? t("systems.changes.evaluate.keepElements") : t("systems.changes.evaluate.changeElements")}
          </SysButton>
        </span>
      ) : null}
      {devuelta && changing ? (
        <ElementPicker
          id={`cr-eval-${summary.cr_id}`}
          label={t("systems.changes.evaluate.elementsLabel")}
          options={pickable}
          selected={selected}
          onChange={setSelected}
          errors={byField.get("ref_ids")}
        />
      ) : (
        <FieldErrors findings={byField.get("ref_ids")} />
      )}
      <ErrorList findings={rest} />
      <span>
        <SysButton variant="primary" loading={busy} onClick={() => void run()}>
          {t("systems.changes.evaluate.action")}
        </SysButton>
      </span>
    </div>
  );
}

// ── Impacto evaluado ─────────────────────────────────────────────────────────

function ImpactBlock({ evaluation }: { evaluation: ChangeEvaluationEntry | null }) {
  const t = useT();
  if (!evaluation) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <h4 style={H4}>{t("systems.changes.detail.impactTitle")}</h4>
        <p style={HINT}>{t("systems.changes.detail.impactNone")}</p>
      </div>
    );
  }
  const filas = evaluation.impacto.resultados;
  const counts = new Map<ImpactLabel, number>(IMPACT_LABELS.map((l) => [l, 0]));
  for (const r of filas) counts.set(r.etiqueta, (counts.get(r.etiqueta) ?? 0) + 1);
  const total = typeof evaluation.impacto.total === "number" ? evaluation.impacto.total : filas.length;
  const ambiguos = Array.isArray(evaluation.impacto.ambiguos) ? evaluation.impacto.ambiguos : [];
  const nuevos = Array.isArray(evaluation.elementos_nuevos) ? evaluation.elementos_nuevos : [];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h4 style={H4}>{t("systems.changes.detail.impactTitle")}</h4>
      <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
        {t("systems.changes.detail.impactCounts", {
          directo: counts.get("directo") ?? 0,
          indirecto: counts.get("indirecto") ?? 0,
          potencial: counts.get("potencial") ?? 0,
          total,
        })}
      </span>
      {evaluation.impacto.truncado ? (
        <Band>{t("systems.changes.detail.impactTruncated", { shown: filas.length, total })}</Band>
      ) : null}
      {evaluation.impacto_incompleto ? <Band>{t("systems.changes.detail.impactIncomplete")}</Band> : null}
      {filas.length > 0 ? (
        <ul
          style={{
            margin: 0,
            padding: 0,
            listStyle: "none",
            display: "flex",
            flexDirection: "column",
            gap: 4,
            maxHeight: 320,
            overflowY: "auto",
          }}
        >
          {filas.map((r) => (
            <li
              key={traceKey(r.seccion, r.id)}
              style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap", fontSize: 12, lineHeight: 1.5, color: "var(--ink-primary)" }}
            >
              <span style={{ fontFamily: MONO }}>{elementLabel(t, r)}</span>
              {r.nombre ? <span style={{ color: "var(--ink-muted)", wordBreak: "break-word" }}>{r.nombre}</span> : null}
              <span style={{ color: "var(--ink-muted)" }}>
                {t("systems.changes.detail.impactRow", {
                  label: copyOr(t, `systems.impact.label.${r.etiqueta}`, r.etiqueta),
                  hops: r.saltos === 1 ? t("systems.impact.hopsOne") : t("systems.impact.hops", { n: r.saltos }),
                })}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {nuevos.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={LABEL}>{t("systems.changes.detail.impactNew")}</span>
          <ElementList items={nuevos} />
        </div>
      ) : null}
      {ambiguos.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={LABEL}>{t("systems.changes.detail.impactAmbiguous")}</span>
          <ElementList items={ambiguos} />
        </div>
      ) : null}
      <span style={{ ...HINT, fontFamily: MONO }}>{t("systems.changes.detail.impactSha", { sha: evaluation.impacto_sha256.slice(0, 12) })}</span>
    </div>
  );
}

// ── Resultado de un acto que se enseña tras recargar ─────────────────────────

/** Lo que el detalle enseña tras un acto aunque el estado ya haya cambiado (reevaluación, contraste excedido). */
type Outcome =
  | { kind: "upToDate" }
  | { kind: "inScope"; base: string }
  | { kind: "newImpact"; base: string; nuevos: ChangeElementRef[] }
  | { kind: "exceeded"; elementos: ChangeElementRef[] }
  /** 25-19 (D-501): borrador rebasado; hace falta un contraste nuevo. */
  | { kind: "rebased"; base: string };

/** Elementos `(seccion, id)` leídos a la defensiva de un dato del servidor (p. ej. `elementos` de un 409). */
function readRefs(v: unknown): ChangeElementRef[] {
  if (!Array.isArray(v)) return [];
  const out: ChangeElementRef[] = [];
  for (const item of v) {
    if (item === null || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.seccion === "string" && typeof rec.id === "string") out.push({ seccion: rec.seccion, id: rec.id });
  }
  return out;
}

function OutcomeBand({ outcome }: { outcome: Outcome }) {
  const t = useT();
  if (outcome.kind === "upToDate") return <Band tone="info">{t("systems.changes.reevaluate.upToDate")}</Band>;
  if (outcome.kind === "inScope") return <Band tone="info">{t("systems.changes.reevaluate.inScope", { base: outcome.base })}</Band>;
  if (outcome.kind === "rebased") return <Band>{t("systems.changes.rebase.done", { base: outcome.base })}</Band>;
  if (outcome.kind === "newImpact") {
    return (
      <Band>
        <span>{t("systems.changes.reevaluate.newImpact", { base: outcome.base })}</span>
        {outcome.nuevos.length > 0 ? (
          <>
            <span>{t("systems.changes.reevaluate.newElements")}</span>
            <ElementList items={outcome.nuevos} />
          </>
        ) : null}
      </Band>
    );
  }
  return (
    <Band tone="error">
      <strong style={{ fontWeight: 600 }}>{t("systems.changes.contrast.exceeded")}</strong>
      <span>{t("systems.changes.contrast.exceededElements")}</span>
      <ElementList items={outcome.elementos} />
    </Band>
  );
}

// ── Aprobar la orden (D-498, D-500, D-518) ───────────────────────────────────

interface RiskRow {
  uid: number;
  descripcion: string;
  justificacion: string;
  seguimiento: string;
}

/** Tope de riesgos aceptados de una aprobación (`changes.MAX_RIESGOS_ACEPTADOS`). */
const MAX_RISKS = 50;

const APPROVE_FIELDS = ["alcance", "riesgos_aceptados", "impacto_sha256", "nota"] as const;

/** Índice de fila de `riesgos_aceptados[n]` o `riesgos_aceptados[n].campo`; `null` si el campo es otro. */
function riskIndex(campo: unknown): number | null {
  const m = typeof campo === "string" ? /^riesgos_aceptados\[(\d+)\]/.exec(campo) : null;
  return m ? Number(m[1]) : null;
}

function ApproveOrderForm({
  name,
  summary,
  evaluation,
  onDone,
  onReload,
}: {
  name: string;
  summary: ChangeSummary;
  /** La evaluación que se pintó; su `impacto_sha256` es el que viaja (T-25-1702). */
  evaluation: ChangeEvaluationEntry;
  onDone: () => void;
  onReload: () => void;
}) {
  const t = useT();
  const options = useMemo(
    () =>
      mergeOptions(
        [pickOption("general", "")],
        summary.ref_ids.map((r) => pickOption(r.seccion, r.id)),
        evaluation.impacto.resultados.map((r) => pickOption(r.seccion, r.id, r.nombre || null)),
        evaluation.impacto_ids
          .filter((p) => Array.isArray(p) && typeof p[0] === "string" && typeof p[1] === "string")
          .map(([s, i]) => pickOption(s, i)),
        readRefs(evaluation.elementos_nuevos).map((e) => pickOption(e.seccion, e.id)),
      ),
    [summary, evaluation],
  );
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [risks, setRisks] = useState<RiskRow[]>([]);
  const [nextUid, setNextUid] = useState(1);
  const [nota, setNota] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [findings, setFindings] = useState<Finding[]>([]);
  const { byField, rest } = splitFindings(findings, APPROVE_FIELDS);
  const riskFindings = byField.get("riesgos_aceptados") ?? [];
  const sha = evaluation.impacto_sha256;

  const addRisk = () => {
    if (risks.length >= MAX_RISKS) return;
    setRisks((prev) => [...prev, { uid: nextUid, descripcion: "", justificacion: "", seguimiento: "" }]);
    setNextUid((n) => n + 1);
  };
  const editRisk = (uid: number, patch: Partial<Omit<RiskRow, "uid">>) =>
    setRisks((prev) => prev.map((r) => (r.uid === uid ? { ...r, ...patch } : r)));
  const removeRisk = (uid: number) => setRisks((prev) => prev.filter((r) => r.uid !== uid));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const alcance = refsOf(options, selected);
    if (alcance.length === 0 || !confirmed) {
      setFormError(t("systems.changes.approve.required"));
      return;
    }
    setFormError(null);
    setFindings([]);
    setBusy(true);
    try {
      // Todas las filas viajan, en su orden: así `riesgos_aceptados[n]` del servidor señala la fila n.
      const res = await approveChangeOrder(name, summary.cr_id, {
        impacto_sha256: sha,
        alcance,
        riesgos_aceptados: risks.map((r) => ({
          descripcion: r.descripcion.trim(),
          justificacion: r.justificacion.trim(),
          seguimiento: r.seguimiento.trim() || null,
        })),
        nota: nota.trim() || null,
      });
      if ("ok" in res) {
        toast.success(t("systems.changes.approve.done", { id: summary.cr_id }));
        onDone();
        return;
      }
      if ("conflict" in res && res.conflict.regla === "impacto_obsoleto") {
        setStale(true);
        return;
      }
      setFindings("validationErrors" in res ? res.validationErrors : [res.conflict]);
    } catch (err) {
      setFindings([findingFromError(err)]);
    } finally {
      setBusy(false);
    }
  };

  if (stale) {
    return (
      <Band tone="error">
        <span>{t("systems.changes.approve.stale")}</span>
        <span>
          <SysButton variant="secondary" size="compact" icon={RefreshCw} onClick={onReload}>
            {t("systems.changes.approve.reload")}
          </SysButton>
        </span>
      </Band>
    );
  }

  return (
    <form onSubmit={(e) => void submit(e)} aria-label={t("systems.changes.approve.title")} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <h4 style={H4}>{t("systems.changes.approve.title")}</h4>
      <p style={HINT}>{t("systems.changes.approve.intro")}</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <ElementPicker
          id={`cr-approve-scope-${summary.cr_id}`}
          label={t("systems.changes.approve.scope")}
          options={options}
          selected={selected}
          onChange={setSelected}
          errors={byField.get("alcance")}
        />
        <p style={HINT}>{t("systems.changes.approve.scopeHint")}</p>
        <span>
          <SysButton variant="ghost" size="compact" onClick={() => setSelected(new Set(options.map((o) => o.key)))}>
            {t("systems.changes.approve.selectAll")}
          </SysButton>
        </span>
      </div>

      <fieldset style={{ border: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        <legend style={{ ...LABEL, padding: 0, marginBottom: 6 }}>{t("systems.changes.risks.title")}</legend>
        <p style={HINT}>{t("systems.changes.risks.hint")}</p>
        <FieldErrors findings={riskFindings.filter((f) => riskIndex(f.campo) === null)} />
        {risks.map((r, i) => {
          const rowErrors = riskFindings.filter((f) => riskIndex(f.campo) === i);
          const base = `cr-risk-${summary.cr_id}-${r.uid}`;
          return (
            <div
              key={r.uid}
              role="group"
              aria-label={t("systems.changes.risks.row", { n: i + 1 })}
              style={{ display: "flex", flexDirection: "column", gap: 8, padding: 10, borderRadius: 10, border: "1px solid var(--sys-line)" }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={LABEL}>{t("systems.changes.risks.row", { n: i + 1 })}</span>
                <SysButton variant="ghost" size="compact" icon={X} onClick={() => removeRisk(r.uid)} style={{ marginLeft: "auto" }}>
                  {t("systems.changes.risks.remove", { n: i + 1 })}
                </SysButton>
              </div>
              <Field id={`${base}-d`} label={t("systems.changes.risks.description")}>
                <input id={`${base}-d`} value={r.descripcion} onChange={(e) => editRisk(r.uid, { descripcion: e.target.value })} className={FOCUS_RING} style={INPUT} />
              </Field>
              <Field id={`${base}-j`} label={t("systems.changes.risks.justification")}>
                <Textarea id={`${base}-j`} value={r.justificacion} rows={2} onChange={(e) => editRisk(r.uid, { justificacion: e.target.value })} />
              </Field>
              <Field id={`${base}-s`} label={t("systems.changes.risks.followUp")}>
                <input id={`${base}-s`} value={r.seguimiento} onChange={(e) => editRisk(r.uid, { seguimiento: e.target.value })} className={FOCUS_RING} style={INPUT} />
              </Field>
              <FieldErrors findings={rowErrors} />
            </div>
          );
        })}
        <span>
          <SysButton variant="secondary" size="compact" icon={Plus} onClick={addRisk} disabled={risks.length >= MAX_RISKS}>
            {t("systems.changes.risks.add")}
          </SysButton>
        </span>
      </fieldset>

      <Field id={`cr-approve-note-${summary.cr_id}`} label={t("systems.changes.approve.note")} errors={byField.get("nota")}>
        <Textarea id={`cr-approve-note-${summary.cr_id}`} value={nota} rows={2} onChange={(e) => setNota(e.target.value)} />
      </Field>

      <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13, lineHeight: 1.5, color: "var(--ink-primary)", cursor: "pointer" }}>
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className={FOCUS_RING} style={{ marginTop: 3 }} />
        <span>{t("systems.changes.approve.confirm", { sha: sha.slice(0, 12) })}</span>
      </label>
      <FieldErrors findings={byField.get("impacto_sha256")} />

      {formError ? (
        <p role="alert" style={{ ...HINT, color: TONES.error.text }}>
          {formError}
        </p>
      ) : null}
      <ErrorList findings={rest} />
      <span>
        <SysButton type="submit" variant="primary" loading={busy}>
          {t("systems.changes.approve.submit")}
        </SysButton>
      </span>
    </form>
  );
}

// ── Rechazar y devolver (motivo obligatorio) ─────────────────────────────────

function MotiveAction({
  kind,
  name,
  crId,
  onDone,
}: {
  kind: "reject" | "return";
  name: string;
  crId: string;
  onDone: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [findings, setFindings] = useState<Finding[]>([]);
  const reject = kind === "reject";
  const fieldId = `cr-${kind}-${crId}`;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!motivo.trim()) {
      setFormError(t("systems.changes.motive.required"));
      return;
    }
    setFormError(null);
    setFindings([]);
    setBusy(true);
    try {
      const res = reject ? await rejectChange(name, crId, motivo.trim()) : await returnChange(name, crId, motivo.trim());
      if ("ok" in res) {
        toast.success(t(reject ? "systems.changes.motive.rejectDone" : "systems.changes.motive.returnDone", { id: crId }));
        onDone();
        return;
      }
      setFindings("validationErrors" in res ? res.validationErrors : [res.conflict]);
    } catch (err) {
      setFindings([findingFromError(err)]);
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <span>
        <SysButton variant={reject ? "danger-outline" : "secondary"} size="compact" onClick={() => setOpen(true)}>
          {t(reject ? "systems.changes.motive.reject" : "systems.changes.motive.return")}
        </SysButton>
      </span>
    );
  }
  return (
    <form
      onSubmit={(e) => void submit(e)}
      aria-label={t(reject ? "systems.changes.motive.rejectTitle" : "systems.changes.motive.returnTitle")}
      style={{ display: "flex", flexDirection: "column", gap: 8, padding: 12, borderRadius: 10, border: "1px solid var(--sys-line)" }}
    >
      <h4 style={H4}>{t(reject ? "systems.changes.motive.rejectTitle" : "systems.changes.motive.returnTitle")}</h4>
      <p style={HINT}>{t(reject ? "systems.changes.motive.rejectHint" : "systems.changes.motive.returnHint")}</p>
      <Field id={fieldId} label={t("systems.changes.motive.motive")}>
        <Textarea id={fieldId} value={motivo} rows={2} onChange={(e) => setMotivo(e.target.value)} />
      </Field>
      {formError ? (
        <p role="alert" style={{ ...HINT, color: TONES.error.text }}>
          {formError}
        </p>
      ) : null}
      <ErrorList findings={findings} />
      <div style={{ display: "flex", gap: 8 }}>
        <SysButton type="submit" variant={reject ? "danger-outline" : "primary"} size="compact" loading={busy}>
          {t("systems.changes.motive.confirm")}
        </SysButton>
        <SysButton variant="ghost" size="compact" onClick={() => setOpen(false)} disabled={busy}>
          {t("systems.common.cancel")}
        </SysButton>
      </div>
    </form>
  );
}

// ── Reevaluar (D-501) ────────────────────────────────────────────────────────

function ReevaluateAction({
  name,
  crId,
  onOutcome,
  onDoneWith,
}: {
  name: string;
  crId: string;
  /** Resultado sin cambio de registro (`reevaluacion_innecesaria`: al día). */
  onOutcome: (o: Outcome) => void;
  /** Resultado tras escribir la reevaluación: se enseña y se recarga. */
  onDoneWith: (o: Outcome) => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [findings, setFindings] = useState<Finding[]>([]);

  const run = async () => {
    setFindings([]);
    setBusy(true);
    try {
      const res = await reevaluateChange(name, crId);
      if ("ok" in res) {
        const entry = res.entry as Record<string, unknown>;
        const baseRec = entry.base !== null && typeof entry.base === "object" ? (entry.base as Record<string, unknown>) : {};
        const base = str(baseRec.version) ?? "—";
        onDoneWith(
          entry.veredicto === "impacto_nuevo"
            ? { kind: "newImpact", base, nuevos: readRefs(entry.nuevos) }
            : { kind: "inScope", base },
        );
        return;
      }
      if ("conflict" in res && res.conflict.regla === "reevaluacion_innecesaria") {
        onOutcome({ kind: "upToDate" });
        return;
      }
      setFindings("validationErrors" in res ? res.validationErrors : [res.conflict]);
    } catch (err) {
      setFindings([findingFromError(err)]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <p style={HINT}>{t("systems.changes.reevaluate.hint")}</p>
      <ErrorList findings={findings} />
      <span>
        <SysButton variant="secondary" size="compact" icon={RefreshCw} loading={busy} onClick={() => void run()}>
          {t("systems.changes.reevaluate.action")}
        </SysButton>
      </span>
    </div>
  );
}

// ── Rebase del borrador de la orden (D-501) ──────────────────────────────────

type RebaseState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "upToDate" }
  | { status: "error"; findings: Finding[] }
  | { status: "ready"; data: EcoRebaseProposal };

function RebaseAction({
  name,
  crId,
  effectiveVersion,
  onRebased,
}: {
  name: string;
  crId: string;
  /** Base efectiva de la orden tras la reevaluación. */
  effectiveVersion: string;
  /** Rebase guardado sobre `base`: el detalle recuerda el contraste nuevo y recarga. */
  onRebased: (base: string) => void;
}) {
  const t = useT();
  const [state, setState] = useState<RebaseState>({ status: "idle" });
  const [applying, setApplying] = useState(false);
  const [serverError, setServerError] = useState<Finding[] | null>(null);

  const prepare = async () => {
    setState({ status: "loading" });
    setServerError(null);
    try {
      const res = await rebaseProposal(name, crId);
      if ("ok" in res) setState({ status: "ready", data: res.entry });
      else if ("conflict" in res && res.conflict.regla === "rebase_innecesario") setState({ status: "upToDate" });
      else setState({ status: "error", findings: "validationErrors" in res ? res.validationErrors : [res.conflict] });
    } catch (err) {
      // 404 `borrador_inexistente` o `solicitud_inexistente`: el cliente lo lanza.
      setState({ status: "error", findings: [findingFromError(err)] });
    }
  };

  const apply = async (resoluciones: Merge3Resolution[]) => {
    if (state.status !== "ready") return;
    setApplying(true);
    setServerError(null);
    try {
      // El `rev` del carril de la orden: si el borrador cambió desde la propuesta, el servidor la recalcula y
      // responde `propuesta_obsoleta`.
      const draft = await getEcoDraft(name, crId);
      if (!draft) {
        setServerError([{ campo: "draft", regla: "borrador_inexistente", mensaje: "" }]);
        return;
      }
      const res = await applyRebase(name, crId, {
        proposal_sha256: state.data.propuesta.proposal_sha256,
        resoluciones,
        expected_rev: draft.rev,
      });
      if ("ok" in res) {
        setState({ status: "idle" });
        onRebased(res.entry.base_version || state.data.base_nueva);
      } else if ("conflict" in res && res.conflict.regla === "rebase_innecesario") {
        setState({ status: "upToDate" });
      } else {
        setServerError("validationErrors" in res ? res.validationErrors : [res.conflict]);
      }
    } catch (err) {
      setServerError([findingFromError(err)]);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h4 style={H4}>{t("systems.changes.rebase.title")}</h4>
      <p style={HINT}>{t("systems.changes.rebase.hint", { v: effectiveVersion })}</p>
      {state.status === "upToDate" ? <Band tone="info">{t("systems.changes.rebase.upToDate")}</Band> : null}
      {state.status === "error" ? <ErrorList findings={state.findings} /> : null}
      {state.status === "ready" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 12, borderRadius: 12, border: "1px solid var(--surface-3)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: "var(--ink-primary)" }}>
              {t("systems.changes.rebase.proposalTitle", { from: state.data.base_version, to: state.data.base_nueva })}
            </span>
            <span style={{ marginLeft: "auto" }}>
              <SysButton variant="ghost" size="compact" disabled={applying} onClick={() => setState({ status: "idle" })}>
                {t("systems.common.cancel")}
              </SysButton>
            </span>
          </div>
          <ThreeWayResolution
            key={state.data.propuesta.proposal_sha256}
            proposal={state.data.propuesta}
            context="rebase"
            onApply={(r) => void apply(r)}
            busy={applying}
            serverError={serverError}
            onRebuild={() => void prepare()}
            applyLabel={t("systems.changes.rebase.apply")}
          />
        </div>
      ) : (
        <span>
          <SysButton variant="secondary" size="compact" icon={RefreshCw} loading={state.status === "loading"} onClick={() => void prepare()}>
            {t("systems.changes.rebase.prepare")}
          </SysButton>
        </span>
      )}
    </div>
  );
}

// ── Contraste del diff final (D-499, D-518) ──────────────────────────────────

/** Versión destino sugerida: la menor siguiente de la base efectiva (`1.2.0` → `1.3.0`); vacía si no es semver simple. */
function suggestVersion(base: string | null | undefined): string {
  const m = base ? /^(\d+)\.(\d+)\.(\d+)$/.exec(base) : null;
  return m ? `${m[1]}.${Number(m[2]) + 1}.0` : "";
}

/** Un valor de un cambio de campo como texto acotado. */
function valueText(v: unknown): string {
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v === null || v === undefined) return "—";
  const json = JSON.stringify(v) ?? "—";
  return json.length > 200 ? `${json.slice(0, 199)}…` : json;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function readFieldChanges(v: unknown): { campo: string; antes: unknown; despues: unknown; unidad: string | null }[] {
  if (!Array.isArray(v)) return [];
  return v
    .map(asRecord)
    .filter((r): r is Record<string, unknown> => r !== null)
    .map((r) => ({ campo: str(r.campo) ?? "—", antes: r.antes, despues: r.despues, unidad: str(r.unidad) }));
}

function readIds(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

/** Fila del diff: el elemento, su marca de fuera de alcance (texto, no sólo color) y sus cambios de campo. */
function DiffRow({
  label,
  kind,
  outside,
  changes,
}: {
  label: string;
  kind: "added" | "removed" | "modified";
  outside: boolean;
  changes?: { campo: string; antes: unknown; despues: unknown; unidad: string | null }[];
}) {
  const t = useT();
  const err = TONES.error;
  return (
    <li
      style={{
        listStyle: "none",
        padding: "4px 8px",
        borderRadius: 8,
        borderLeft: `3px solid ${outside ? err.text : "transparent"}`,
        background: outside ? err.emphasis?.rowTint : undefined,
        fontSize: 12,
        lineHeight: 1.5,
        color: "var(--ink-primary)",
      }}
    >
      <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
        <span style={{ color: "var(--ink-muted)", minWidth: 72 }}>{t(`systems.changes.contrast.${kind}`)}</span>
        <span style={{ fontFamily: MONO, wordBreak: "break-word" }}>{label}</span>
        {outside ? <span style={{ fontWeight: 600, color: err.text }}>{t("systems.changes.contrast.outsideMark")}</span> : null}
      </div>
      {changes && changes.length > 0 ? (
        <ul style={{ margin: "2px 0 0", paddingLeft: 88, color: "var(--ink-muted)" }}>
          {changes.map((c, i) => (
            <li key={`${c.campo}\u0000${i}`} style={{ wordBreak: "break-word" }}>
              {t("systems.changes.contrast.fieldChange", {
                field: c.campo,
                before: valueText(c.antes),
                after: `${valueText(c.despues)}${c.unidad ? ` ${c.unidad}` : ""}`,
              })}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** Diff por sección de la vista previa, con lo que queda fuera del alcance resaltado por `traceKey`. */
function ContrastDiff({ diff, outside }: { diff: ContrastPreview["diff"]; outside: readonly ChangeElementRef[] }) {
  const t = useT();
  const outsideSet = new Set(outside.map((e) => traceKey(e.seccion, e.id)));
  const generalOutside = outsideSet.has(traceKey("general", ""));
  const secciones = asRecord(diff?.secciones) ?? {};
  const blocks: ReactNode[] = [];
  for (const [seccion, raw] of Object.entries(secciones)) {
    const entry = asRecord(raw);
    if (!entry) continue;
    const rows: ReactNode[] = [];
    if (seccion === "general") {
      readFieldChanges(entry.cambios).forEach((c, i) =>
        rows.push(
          <DiffRow key={`g${i}`} label={c.campo} kind="modified" outside={generalOutside} changes={[c]} />,
        ),
      );
    } else if (seccion === "hooks") {
      if (Object.values(entry).some((v) => v !== null && v !== undefined)) {
        rows.push(<DiffRow key="hooks" label={t("systems.changes.contrast.hooksChanged")} kind="modified" outside={generalOutside} />);
      }
    } else {
      for (const id of readIds(entry.added)) {
        rows.push(<DiffRow key={`a${id}`} label={elementLabel(t, { seccion, id })} kind="added" outside={outsideSet.has(traceKey(seccion, id))} />);
      }
      for (const id of readIds(entry.removed)) {
        rows.push(<DiffRow key={`r${id}`} label={elementLabel(t, { seccion, id })} kind="removed" outside={outsideSet.has(traceKey(seccion, id))} />);
      }
      const modified = Array.isArray(entry.modified) ? entry.modified.map(asRecord) : [];
      modified.forEach((m, i) => {
        const id = m ? str(m.id) : null;
        if (!m || id === null) return;
        rows.push(
          <DiffRow
            key={`m${id}\u0000${i}`}
            label={elementLabel(t, { seccion, id })}
            kind="modified"
            outside={outsideSet.has(traceKey(seccion, id))}
            changes={readFieldChanges(m.cambios)}
          />,
        );
      });
    }
    if (rows.length === 0) continue;
    blocks.push(
      <div key={seccion} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={LABEL}>{seccion === "general" ? t("systems.changes.picker.general") : traceSectionLabel(t, seccion)}</span>
        <ul style={{ margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 2 }}>{rows}</ul>
      </div>,
    );
  }
  if (diff?.sin_cambios || blocks.length === 0) return <p style={HINT}>{t("systems.changes.contrast.noChanges")}</p>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h5 style={{ ...H4, fontSize: 12 }}>{t("systems.changes.contrast.diffTitle")}</h5>
      {blocks}
    </div>
  );
}

function ContrastStep({
  name,
  summary,
  onDone,
  onDoneWith,
}: {
  name: string;
  summary: ChangeSummary;
  onDone: () => void;
  onDoneWith: (o: Outcome) => void;
}) {
  const t = useT();
  const effective = summary.base_reevaluada ?? summary.base;
  const [version, setVersion] = useState(() => suggestVersion(effective?.version));
  // La vista previa va atada a la versión para la que se hizo: cambiar la versión la descarta con sus hashes.
  const [preview, setPreview] = useState<{ version: string; data: ContrastPreview } | null>(null);
  const [busy, setBusy] = useState<"preview" | "confirm" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [findings, setFindings] = useState<Finding[]>([]);
  const fieldId = `cr-contrast-version-${summary.cr_id}`;

  const runPreview = async () => {
    const v = version.trim();
    if (!v) {
      setFormError(t("systems.changes.contrast.required"));
      return;
    }
    setFormError(null);
    setNotice(null);
    setFindings([]);
    setPreview(null);
    setBusy("preview");
    try {
      const res = await contrastPreview(name, summary.cr_id, v);
      if ("ok" in res) setPreview({ version: v, data: res.entry });
      else setFindings("validationErrors" in res ? res.validationErrors : [res.conflict]);
    } catch (err) {
      // 404 (orden o borrador inexistente) y demás estados no previstos.
      setFindings([findingFromError(err)]);
    } finally {
      setBusy(null);
    }
  };

  const confirm = async () => {
    if (!preview) return;
    setFindings([]);
    setNotice(null);
    setBusy("confirm");
    try {
      const res = await confirmContrast(name, summary.cr_id, {
        version: preview.version,
        candidato_sha256: preview.data.candidato_sha256,
        diff_sha256: preview.data.diff_sha256,
      });
      if ("ok" in res) {
        toast.success(t("systems.changes.contrast.done", { id: summary.cr_id }));
        onDone();
        return;
      }
      if ("conflict" in res && res.conflict.regla === "orden_excedida") {
        // La devolución ya está escrita en el servidor: se enseñan los elementos y se recarga (estado devuelta).
        onDoneWith({ kind: "exceeded", elementos: readRefs(res.conflict.elementos) });
        return;
      }
      if ("conflict" in res && res.conflict.regla === "contraste_obsoleto") {
        setPreview(null);
        setNotice(t("systems.changes.contrast.stale"));
        return;
      }
      setFindings("validationErrors" in res ? res.validationErrors : [res.conflict]);
    } catch (err) {
      setFindings([findingFromError(err)]);
    } finally {
      setBusy(null);
    }
  };

  const data = preview?.data ?? null;
  const fuera = data ? readRefs(data.fuera_de_alcance) : [];
  const avisos = data && Array.isArray(data.warnings) ? data.warnings : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h4 style={H4}>{t("systems.changes.contrast.title")}</h4>
      <p style={HINT}>{t("systems.changes.contrast.intro")}</p>
      {summary.contraste ? (
        <p style={{ ...HINT, color: TONES.success.text }}>
          {t("systems.changes.contrast.contrasted", { sha: summary.contraste.candidato_sha256.slice(0, 12), v: summary.contraste.base_version })}
        </p>
      ) : null}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <span style={LABEL}>{t("systems.changes.contrast.scope")}</span>
        <ElementList items={summary.alcance} />
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
        <div style={{ width: 200 }}>
          <Field id={fieldId} label={t("systems.changes.contrast.version")} hint={t("systems.changes.contrast.versionHint")}>
            <input
              id={fieldId}
              value={version}
              onChange={(e) => {
                setVersion(e.target.value);
                setPreview(null);
              }}
              className={FOCUS_RING}
              style={{ ...INPUT, fontFamily: MONO }}
            />
          </Field>
        </div>
        <SysButton variant="secondary" size="compact" loading={busy === "preview"} disabled={busy !== null} onClick={() => void runPreview()}>
          {t("systems.changes.contrast.preview")}
        </SysButton>
      </div>
      {formError ? (
        <p role="alert" style={{ ...HINT, color: TONES.error.text }}>
          {formError}
        </p>
      ) : null}
      {notice ? <Band>{notice}</Band> : null}
      <ErrorList findings={findings} />

      {data ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 12, borderRadius: 10, border: "1px solid var(--sys-line)" }}>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)" }}>
            <span>{t("systems.changes.contrast.baseVersion", { v: data.base_version })}</span>
            <span>{t("systems.changes.contrast.candidate", { sha: data.candidato_sha256.slice(0, 12) })}</span>
            <span>{t("systems.changes.contrast.diffSha", { sha: data.diff_sha256.slice(0, 12) })}</span>
          </div>
          {avisos.length > 0 ? (
            <Band tone="info">
              <strong style={{ fontWeight: 600 }}>{t("systems.changes.contrast.warnings")}</strong>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {avisos.map((a, i) => (
                  <li key={`${a.campo}\u0000${a.regla}\u0000${i}`}>
                    <FindingText finding={a} />
                  </li>
                ))}
              </ul>
            </Band>
          ) : null}
          {fuera.length > 0 ? (
            <Band tone="error">
              <strong style={{ fontWeight: 600 }}>{t("systems.changes.contrast.outside", { n: fuera.length })}</strong>
              <ElementList items={fuera} />
              <span>{t("systems.changes.contrast.outsideWarn")}</span>
            </Band>
          ) : (
            <p style={{ ...HINT, color: TONES.success.text }}>{t("systems.changes.contrast.inside")}</p>
          )}
          <ContrastDiff diff={data.diff} outside={fuera} />
          <span>
            <SysButton variant="primary" loading={busy === "confirm"} disabled={busy !== null} onClick={() => void confirm()}>
              {t("systems.changes.contrast.confirm")}
            </SysButton>
          </span>
        </div>
      ) : null}
    </div>
  );
}

// ── Seguimientos tras publicar (D-500) ───────────────────────────────────────

/** Tope de un fichero de evidencia (`human_records.MAX_EVIDENCE_BYTES`). */
const MAX_FILE_BYTES = 5_000_000;

function FollowUpItem({
  name,
  crId,
  riskId,
  descripcion,
  prueba,
  followUp,
  onDone,
}: {
  name: string;
  crId: string;
  riskId: string;
  descripcion: string;
  prueba: string;
  followUp: ChangeSummary["seguimientos"][string] | undefined;
  onDone: () => void;
}) {
  const t = useT();
  const [fichero, setFichero] = useState<File | null>(null);
  const [nota, setNota] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [findings, setFindings] = useState<Finding[]>([]);
  const closed = followUp?.estado === "cerrado";
  const cierre = followUp?.cierre ?? null;
  const base = `cr-follow-${crId}-${riskId}`;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!fichero) {
      setFormError(t("systems.changes.followUps.fileRequired"));
      return;
    }
    if (fichero.size > MAX_FILE_BYTES) {
      setFormError(t("systems.changes.followUps.tooLarge"));
      return;
    }
    setFormError(null);
    setFindings([]);
    setBusy(true);
    try {
      const res = await closeFollowUp(name, crId, riskId, { fichero, nota: nota.trim() || null });
      if ("ok" in res) {
        toast.success(t("systems.changes.followUps.done", { id: riskId }));
        onDone();
        return;
      }
      setFindings("validationErrors" in res ? res.validationErrors : [res.conflict]);
    } catch (err) {
      setFindings([findingFromError(err)]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <li style={{ listStyle: "none", display: "flex", flexDirection: "column", gap: 6, padding: 10, borderRadius: 10, border: "1px solid var(--sys-line)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--ink-primary)", wordBreak: "break-word" }}>
          {t("systems.changes.followUps.risk", { id: riskId, description: descripcion })}
        </span>
        <StatusChip
          tone={closed ? "success" : "warning"}
          icon={closed ? CircleCheck : CircleAlert}
          label={t(closed ? "systems.changes.followUps.closed" : "systems.changes.followUps.pending")}
        />
      </div>
      <span style={{ ...HINT, wordBreak: "break-word" }}>{t("systems.changes.followUps.proof", { proof: followUp?.prueba ?? prueba })}</span>
      {closed && cierre ? (
        <span style={{ ...HINT, wordBreak: "break-word" }}>
          {t("systems.changes.followUps.closedBy", {
            file: cierre.evidencia?.nombre ?? "—",
            sha: cierre.evidencia ? cierre.evidencia.sha256.slice(0, 12) : "—",
            author: cierre.autor ?? t("systems.changes.detail.unknownAuthor"),
            date: shortDate(cierre.fecha),
          })}
        </span>
      ) : null}
      {closed && cierre?.nota ? <span style={{ ...HINT, wordBreak: "break-word" }}>{cierre.nota}</span> : null}
      {!closed ? (
        <form onSubmit={(e) => void submit(e)} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <Field id={`${base}-file`} label={t("systems.changes.followUps.file")}>
            <input
              id={`${base}-file`}
              type="file"
              onChange={(e) => setFichero(e.target.files?.[0] ?? null)}
              className={FOCUS_RING}
              style={{ fontSize: 14, color: "var(--ink-muted)" }}
            />
          </Field>
          <Field id={`${base}-note`} label={t("systems.changes.followUps.note")}>
            <Textarea id={`${base}-note`} value={nota} rows={2} onChange={(e) => setNota(e.target.value)} />
          </Field>
          {formError ? (
            <p role="alert" style={{ ...HINT, color: TONES.error.text }}>
              {formError}
            </p>
          ) : null}
          <ErrorList findings={findings} />
          <span>
            <SysButton type="submit" variant="secondary" size="compact" loading={busy}>
              {t("systems.changes.followUps.submit")}
            </SysButton>
          </span>
        </form>
      ) : null}
    </li>
  );
}

function FollowUpList({ name, summary, onDone }: { name: string; summary: ChangeSummary; onDone: () => void }) {
  const t = useT();
  const conPrueba = summary.riesgos_aceptados.filter((r) => typeof r.seguimiento === "string" && r.seguimiento);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h4 style={H4}>{t("systems.changes.followUps.title")}</h4>
      {conPrueba.length === 0 ? (
        <p style={HINT}>{t("systems.changes.followUps.none")}</p>
      ) : (
        <ul style={{ margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {conPrueba.map((r) => (
            <FollowUpItem
              key={r.id}
              name={name}
              crId={summary.cr_id}
              riskId={r.id}
              descripcion={r.descripcion}
              prueba={r.seguimiento ?? ""}
              followUp={summary.seguimientos?.[r.id]}
              onDone={onDone}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

// ── Detalle de una solicitud ─────────────────────────────────────────────────

type DetailLoad = { status: "loading" } | { status: "error" } | { status: "ready"; data: ChangeDetailResponse };

function ChangeDetail({
  name,
  crId,
  options,
  onChanged,
  onClose,
  onEditOrderDraft,
}: {
  name: string;
  crId: string;
  options: readonly PickOption[];
  /** Tras un acto que mueve el registro: el panel recarga la lista. */
  onChanged: () => void;
  onClose: () => void;
  /** Abre la autoría sobre el borrador propio de la orden y su base efectiva (25-18, D-515). */
  onEditOrderDraft?: (crId: string, baseVersion: string) => void;
}) {
  const t = useT();
  const [load, setLoad] = useState<DetailLoad>({ status: "loading" });
  const [tick, setTick] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // El rebase guarda el borrador sin escribir en el registro: remonta el contraste para olvidar su vista previa.
  const [draftTick, setDraftTick] = useState(0);

  // El «loading» lo ponen el montaje (`key` por solicitud) y «Reintentar»; tras un acto se recarga sin vaciar.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await getChange(name, crId);
        if (!cancelled) setLoad(data && data.solicitud ? { status: "ready", data } : { status: "error" });
      } catch {
        if (!cancelled) setLoad({ status: "error" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [name, crId, tick]);

  const retry = () => {
    setLoad({ status: "loading" });
    setTick((n) => n + 1);
  };
  const refresh = () => {
    setTick((n) => n + 1);
    onChanged();
  };
  // Un acto escrito: se olvida el resultado anterior (o se enseña el suyo) y se recargan detalle y lista.
  const done = () => {
    setOutcome(null);
    refresh();
  };
  const doneWith = (o: Outcome) => {
    setOutcome(o);
    refresh();
  };

  const header = (
    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <h3 style={H3}>{t("systems.changes.detail.title", { id: crId })}</h3>
      {load.status === "ready" ? stateChip(t, load.data.solicitud.estado) : null}
      <span style={{ marginLeft: "auto", display: "inline-flex", gap: 4 }}>
        <SysButton variant="ghost" size="compact" icon={RefreshCw} onClick={retry}>
          {t("systems.changes.detail.reload")}
        </SysButton>
        <SysButton variant="ghost" size="compact" icon={X} onClick={onClose}>
          {t("systems.changes.detail.close")}
        </SysButton>
      </span>
    </div>
  );

  if (load.status === "loading") {
    return (
      <SysCard>
        <section aria-label={t("systems.changes.detail.title", { id: crId })} aria-busy style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {header}
          <span className="sr-only">{t("systems.changes.detail.loading", { id: crId })}</span>
          <Skeleton style={{ height: 24, borderRadius: 8 }} />
          <Skeleton style={{ height: 160, borderRadius: 12 }} />
        </section>
      </SysCard>
    );
  }

  if (load.status === "error") {
    return (
      <SysCard>
        <section aria-label={t("systems.changes.detail.title", { id: crId })} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {header}
          <p role="alert" style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)" }}>
            {t("systems.changes.detail.loadFailed", { id: crId })}
          </p>
          <span>
            <SysButton variant="secondary" onClick={retry}>
              {t("systems.common.retry")}
            </SysButton>
          </span>
        </section>
      </SysCard>
    );
  }

  const { solicitud: s, entradas } = load.data;
  const filed = entradas.find((e) => e.tipo === "solicitud");
  const descripcion = filed ? str(filed.descripcion) : null;
  const informe = filed ? str(filed.informe) : null;
  const evaluation = lastEvaluation(entradas);
  const effective = s.base_reevaluada ?? s.base;
  // Los formularios se remontan cuando el registro avanza: nunca conservan lo escrito para otro estado.
  const formKey = `${s.cr_id}\u0000${s.ultimo_evento?.seq ?? 0}`;

  return (
    <SysCard>
      <section aria-label={t("systems.changes.detail.title", { id: crId })} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {header}
        {s.titulo ? <span style={{ fontSize: 14, fontWeight: 600, color: "var(--ink-primary)", wordBreak: "break-word" }}>{s.titulo}</span> : null}
        <div style={{ display: "flex", gap: 24, flexWrap: "wrap", fontSize: 12, color: "var(--ink-muted)" }}>
          <span>
            {t("systems.changes.detail.base")}: <span style={{ fontFamily: MONO, color: "var(--ink-primary)" }}>{s.base ? `${s.base.name}@${s.base.version}` : "—"}</span>
          </span>
          {s.base_reevaluada && effective ? (
            <span>
              {t("systems.changes.detail.effectiveBase")}:{" "}
              <span style={{ fontFamily: MONO, color: "var(--ink-primary)" }}>{`${effective.name}@${effective.version}`}</span>
            </span>
          ) : null}
          {s.version_publicada ? <span>{t("systems.changes.detail.publishedAs", { v: s.version_publicada.version })}</span> : null}
        </div>
        {descripcion ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={LABEL}>{t("systems.changes.detail.description")}</span>
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: "var(--ink-primary)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{descripcion}</p>
          </div>
        ) : null}
        {informe ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={LABEL}>{t("systems.changes.detail.report")}</span>
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: "var(--ink-primary)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{informe}</p>
          </div>
        ) : null}
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={LABEL}>{t("systems.changes.detail.elements")}</span>
          <ElementList items={s.ref_ids} />
        </div>

        {s.estado === "devuelta" && s.devolucion ? (
          <Band>
            <strong style={{ fontWeight: 600 }}>{t("systems.changes.detail.returnedTitle")}</strong>
            {s.devolucion.motivo ? <span>{t("systems.changes.detail.returnedReason", { reason: s.devolucion.motivo })}</span> : null}
            {s.devolucion.elementos.length > 0 ? (
              <>
                <span>{t("systems.changes.detail.returnedElements")}</span>
                <ElementList items={s.devolucion.elementos} />
              </>
            ) : null}
          </Band>
        ) : null}

        {outcome ? <OutcomeBand outcome={outcome} /> : null}

        <ImpactBlock evaluation={evaluation} />

        {s.estado === "propuesta" || s.estado === "devuelta" ? (
          <EvaluateAction key={formKey} name={name} summary={s} options={options} onDone={done} />
        ) : null}

        {s.estado === "evaluada" ? (
          evaluation && evaluation.impacto_sha256 === s.impacto_sha256 ? (
            <ApproveOrderForm key={formKey} name={name} summary={s} evaluation={evaluation} onDone={done} onReload={retry} />
          ) : (
            // La evaluación pintada no es la que el registro da por vigente: nunca se aprueba sobre ella (T-25-1702).
            <Band tone="error">
              <span>{t("systems.changes.detail.impactStale")}</span>
              <span>
                <SysButton variant="secondary" size="compact" icon={RefreshCw} onClick={retry}>
                  {t("systems.changes.approve.reload")}
                </SysButton>
              </span>
            </Band>
          )
        ) : null}

        {s.estado === "aprobada" || s.estado === "contrastada" ? (
          <>
            {onEditOrderDraft && effective ? (
              // 25-18 (D-515): el borrador de la orden se edita en la autoría, sobre la base efectiva; sin él
              // guardado, la vista previa del contraste no tiene nada que contrastar.
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <p style={HINT}>{t("systems.changes.orderDraft.editHint", { v: effective.version })}</p>
                <span>
                  <SysButton
                    variant="secondary"
                    size="compact"
                    icon={PenLine}
                    onClick={() => onEditOrderDraft(s.cr_id, effective.version)}
                  >
                    {t("systems.changes.orderDraft.edit")}
                  </SysButton>
                </span>
              </div>
            ) : null}
            <ContrastStep key={`${formKey}\u0000${draftTick}`} name={name} summary={s} onDone={done} onDoneWith={doneWith} />
            <ReevaluateAction key={`re\u0000${formKey}`} name={name} crId={s.cr_id} onOutcome={setOutcome} onDoneWith={doneWith} />
            {s.base_reevaluada && effective ? (
              // D-501: tras una reevaluación dentro de alcance la orden sigue aprobada sobre otra base; su borrador
              // se rebasa aquí (`rebase_innecesario` si ya está sobre ella).
              <RebaseAction
                key={`rb\u0000${formKey}\u0000${draftTick}`}
                name={name}
                crId={s.cr_id}
                effectiveVersion={effective.version}
                onRebased={(base) => {
                  setDraftTick((n) => n + 1);
                  doneWith({ kind: "rebased", base });
                }}
              />
            ) : null}
            <MotiveAction key={`ret\u0000${formKey}`} kind="return" name={name} crId={s.cr_id} onDone={done} />
          </>
        ) : null}

        {s.estado === "publicada" ? <FollowUpList key={formKey} name={name} summary={s} onDone={done} /> : null}

        {s.estado !== "rechazada" && s.estado !== "publicada" ? (
          <MotiveAction key={`rej\u0000${formKey}`} kind="reject" name={name} crId={s.cr_id} onDone={done} />
        ) : null}

        <p style={HINT}>{t("systems.changes.detail.outsideHint")}</p>

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <h4 style={H4}>{t("systems.changes.detail.timelineTitle")}</h4>
          <ol style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 4, fontSize: 12, lineHeight: 1.5, color: "var(--ink-primary)" }}>
            {entradas.map((e) => (
              <li key={`${e.seq}\u0000${e.sha256}`} style={{ wordBreak: "break-word" }}>
                {t("systems.changes.detail.timelineItem", {
                  seq: e.seq,
                  type: copyOr(t, `systems.changes.detail.entryType.${e.tipo}`, String(e.tipo)),
                  author: str(e.autor) ?? t("systems.changes.detail.unknownAuthor"),
                  date: shortDate(str(e.fecha)),
                })}
              </li>
            ))}
          </ol>
        </div>
      </section>
    </SysCard>
  );
}

// ── Panel ────────────────────────────────────────────────────────────────────

type ListLoad = { status: "loading" } | { status: "error" } | { status: "ready"; data: ChangesListResponse };

export interface ChangesPanelProps {
  name: string;
  /** Versión en pantalla: base por defecto de una solicitud nueva. */
  version: string;
  /** Spec de la versión en pantalla: de ella salen los elementos que se pueden elegir. */
  spec: SystemSpecJson;
  /** «Editar el borrador de la orden» (25-18): abre la autoría en modo `order` sobre la base efectiva. */
  onEditOrderDraft?: (crId: string, baseVersion: string) => void;
  /** Solicitud abierta al montar (vuelta desde la revisión, 25-18); sólo cuenta en el montaje. */
  initialSelected?: string | null;
  /** Formulario de registro abierto al montar (D-521: publicar sin orden sobre una base aprobada). */
  initialFiling?: boolean;
}

/** Solicitudes y órdenes de cambio del sistema: lista, registro, evaluación y tramitación humana. */
export function ChangesPanel({ name, version, spec, onEditOrderDraft, initialSelected = null, initialFiling = false }: ChangesPanelProps) {
  const t = useT();
  const [load, setLoad] = useState<ListLoad>({ status: "loading" });
  const [tick, setTick] = useState(0);
  const [selected, setSelected] = useState<string | null>(initialSelected);
  const [filing, setFiling] = useState(initialFiling);
  const options = useMemo(() => specElements(spec), [spec]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await listChanges(name);
        if (!cancelled) setLoad(data && Array.isArray(data.solicitudes) ? { status: "ready", data } : { status: "error" });
      } catch {
        if (!cancelled) setLoad({ status: "error" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [name, tick]);

  const retry = () => {
    setLoad({ status: "loading" });
    setTick((n) => n + 1);
  };
  // Tras un acto la lista se recarga sin vaciarse (el detalle sigue montado).
  const refresh = () => setTick((n) => n + 1);

  const header = (
    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <h3 style={H3}>{t("systems.changes.list.title")}</h3>
      <SysButton
        variant="secondary"
        size="compact"
        icon={Plus}
        onClick={() => setFiling(true)}
        disabled={filing}
        style={{ marginLeft: "auto" }}
      >
        {t("systems.changes.list.new")}
      </SysButton>
    </div>
  );

  let body: ReactNode;
  if (load.status === "loading") {
    body = (
      <>
        <span className="sr-only">{t("systems.changes.list.loading")}</span>
        <Skeleton style={{ height: 24, borderRadius: 8 }} />
        <Skeleton style={{ height: 120, borderRadius: 12 }} />
      </>
    );
  } else if (load.status === "error") {
    body = (
      <>
        <p role="alert" style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)" }}>
          {t("systems.changes.list.loadFailed", { name })}
        </p>
        <span>
          <SysButton variant="secondary" onClick={retry}>
            {t("systems.common.retry")}
          </SysButton>
        </span>
      </>
    );
  } else {
    const { solicitudes, avisos } = load.data;
    body = (
      <>
        {Array.isArray(avisos) && avisos.length > 0 ? (
          <Band>
            <strong style={{ fontWeight: 600 }}>{t("systems.changes.list.noticesTitle")}</strong>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {avisos.map((a, i) => (
                <li key={`${a.campo}\u0000${a.regla}\u0000${i}`}>
                  <FindingText finding={a} />
                </li>
              ))}
            </ul>
          </Band>
        ) : null}
        {solicitudes.length === 0 ? (
          <p style={HINT}>{t("systems.changes.list.empty")}</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontFamily: SANS }}>
              <caption className="sr-only">{t("systems.changes.list.caption", { name })}</caption>
              <thead>
                <tr>
                  <th scope="col" style={TH}>
                    {t("systems.changes.list.colId")}
                  </th>
                  <th scope="col" style={TH}>
                    {t("systems.changes.list.colTitle")}
                  </th>
                  <th scope="col" style={TH}>
                    {t("systems.changes.list.colState")}
                  </th>
                  <th scope="col" style={TH}>
                    {t("systems.changes.list.colBase")}
                  </th>
                  <th scope="col" style={TH}>
                    {t("systems.changes.list.colLast")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {solicitudes.map((s) => {
                  const active = s.cr_id === selected;
                  const effective = s.base_reevaluada ?? s.base;
                  return (
                    <tr key={s.cr_id} style={{ background: active ? "var(--surface-2)" : undefined }}>
                      <td style={TD}>
                        <button
                          type="button"
                          onClick={() => setSelected(s.cr_id)}
                          aria-label={t("systems.changes.list.open", { id: s.cr_id })}
                          aria-pressed={active}
                          className={FOCUS_RING}
                          style={{
                            border: "none",
                            background: "transparent",
                            padding: 0,
                            cursor: "pointer",
                            color: "var(--sys-link)",
                            fontFamily: MONO,
                            fontSize: 13,
                          }}
                        >
                          {s.cr_id}
                        </button>
                      </td>
                      <td style={{ ...TD, wordBreak: "break-word" }}>{s.titulo ?? t("systems.common.none")}</td>
                      <td style={TD}>{stateChip(t, s.estado)}</td>
                      <td style={{ ...TD, fontFamily: MONO, fontSize: 12 }}>{effective ? effective.version : t("systems.common.none")}</td>
                      <td style={{ ...TD, fontSize: 12, color: "var(--ink-muted)" }}>
                        {s.ultimo_evento
                          ? `${copyOr(t, `systems.changes.detail.entryType.${s.ultimo_evento.tipo}`, String(s.ultimo_evento.tipo))} · ${shortDate(s.ultimo_evento.fecha)}`
                          : t("systems.common.none")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <SysCard>
        <section aria-label={t("systems.changes.list.title")} aria-busy={load.status === "loading" || undefined} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {header}
          <p style={HINT}>{t("systems.changes.list.intro")}</p>
          {body}
        </section>
      </SysCard>
      {filing ? (
        <FileChangeForm
          name={name}
          version={version}
          options={options}
          onCancel={() => setFiling(false)}
          onFiled={(crId) => {
            setFiling(false);
            setSelected(crId);
            refresh();
          }}
        />
      ) : null}
      {selected !== null ? (
        <ChangeDetail
          key={selected}
          name={name}
          crId={selected}
          options={options}
          onChanged={refresh}
          onClose={() => setSelected(null)}
          onEditOrderDraft={onEditOrderDraft}
        />
      ) : null}
    </div>
  );
}
