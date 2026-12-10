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

import { useEffect, useMemo, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Circle, CircleAlert, CircleCheck, CircleDot, CircleX, Plus, RefreshCw, X, type LucideIcon } from "lucide-react";
import { useT, type Translate } from "@/lib/i18n";
import { SystemsApiError, evaluateChange, fileChangeRequest, getChange, listChanges } from "@/lib/systems";
import { IMPACT_LABELS, changeStateTone, ruleCopyKey, traceKey, type ManagementTone } from "@/lib/systemsModel";
import type {
  ChangeDetail as ChangeDetailResponse,
  ChangeElementRef,
  ChangeEvaluationEntry,
  ChangeLedgerEntry,
  ChangeSummary,
  ChangesListResponse,
  Finding,
  ImpactLabel,
  SystemSpecJson,
} from "@/lib/systemsTypes";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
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

// ── Detalle de una solicitud ─────────────────────────────────────────────────

type DetailLoad = { status: "loading" } | { status: "error" } | { status: "ready"; data: ChangeDetailResponse };

function ChangeDetail({
  name,
  crId,
  options,
  onChanged,
  onClose,
}: {
  name: string;
  crId: string;
  options: readonly PickOption[];
  /** Tras un acto que mueve el registro: el panel recarga la lista. */
  onChanged: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const [load, setLoad] = useState<DetailLoad>({ status: "loading" });
  const [tick, setTick] = useState(0);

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

        <ImpactBlock evaluation={evaluation} />

        {s.estado === "propuesta" || s.estado === "devuelta" ? (
          <EvaluateAction key={formKey} name={name} summary={s} options={options} onDone={refresh} />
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
}

/** Solicitudes y órdenes de cambio del sistema: lista, registro, evaluación y tramitación humana. */
export function ChangesPanel({ name, version, spec }: ChangesPanelProps) {
  const t = useT();
  const [load, setLoad] = useState<ListLoad>({ status: "loading" });
  const [tick, setTick] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [filing, setFiling] = useState(false);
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
        <ChangeDetail key={selected} name={name} crId={selected} options={options} onChanged={refresh} onClose={() => setSelected(null)} />
      ) : null}
    </div>
  );
}
