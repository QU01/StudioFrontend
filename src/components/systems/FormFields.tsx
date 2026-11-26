"use client";

// Controles del formulario de autoría (17-12; UI-SPEC §S2; D-333, D-334).
//
//   · Cada control lleva `id = fieldDomId(section, rowKey, field)`: así «Ir al campo» (17-11,
//     `locateField`) y «Guardar y revisar» encuentran el control exacto, y `shapeErrors` (indexado
//     por ese mismo id) pinta el error bajo el campo en 12 `#F87171`, con borde rojo, `aria-invalid`
//     y `aria-describedby`. La validación del cliente es sólo de forma; la semántica la da el
//     servidor en la revisión.
//   · `RowTable`: editor de filas con «Añadir {elemento}» al pie y, por fila, eliminar con un botón de
//     icono `Trash2` de 36 px sin confirmación (es reversible hasta publicar y la revisión lo muestra
//     como «− Eliminado»).
//   · `PreservedBlock`: «Campos que se conservan sin editar (N)» plegado, en solo lectura; los valores
//     se pintan como nodos de texto (JSON recortado a 120 caracteres; T-17-45).
//
// Los selects son `<select>` nativos con el estilo de la vista (`SYS_SELECT_STYLE`), como en el resto
// de pantallas de Sistemas: el foco por id y el teclado funcionan sin portal.

import { useState, type CSSProperties, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Plus, Trash2 } from "lucide-react";

import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT, type Translate } from "@/lib/i18n";
import {
  fieldDomId,
  type FormRow,
  type FormSection,
  type PreservedFields,
  type ShapeError,
  type SystemForm,
} from "@/lib/systemsForm";
import { FOCUS_RING, SysButton } from "./ui";

const MONO = "var(--quasar-font-mono)";
const ERROR_TEXT = "#F87171";

export type FieldErrors = Record<string, ShapeError>;

/** Props comunes de las secciones del formulario. */
export interface SectionProps {
  form: SystemForm;
  /** Actualización funcional del formulario (siempre a partir del último estado). */
  onChange: (update: (form: SystemForm) => SystemForm) => void;
  errors: FieldErrors;
  preserved: PreservedFields;
}

/** Copia de `rows` con los valores de la fila `key` parcheados. */
export function patchRow<T>(rows: FormRow<T>[], key: string, patch: Partial<T>): FormRow<T>[] {
  return rows.map((r) => (r.key === key ? { ...r, values: { ...r.values, ...patch } } : r));
}

/** Contenedor de una sección: tarjeta con hueco entre bloques. */
export const SECTION_STACK: CSSProperties = { display: "flex", flexDirection: "column", gap: 24 };

interface FieldBase {
  section: FormSection;
  rowKey: string;
  field: string;
  label: string;
  errors: FieldErrors;
  disabled?: boolean;
  /** Valores técnicos (ids, rutas, unidades) en mono. */
  mono?: boolean;
  required?: boolean;
  /** Ancho mínimo de la celda del campo en la rejilla de la fila. */
  minWidth?: number;
  /** Ocupa toda la fila de la rejilla. */
  wide?: boolean;
  /** Pista fija bajo el control (p. ej. el motivo de un control deshabilitado), enlazada por `aria-describedby`. */
  hint?: string;
}

export const FIELD_LABEL_STYLE: CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  lineHeight: 1.4,
  color: "var(--ink-muted)",
};

function controlStyle(invalid: boolean, mono: boolean | undefined, disabled: boolean | undefined): CSSProperties {
  return {
    width: "100%",
    minHeight: 36,
    padding: "0 10px",
    borderRadius: 8,
    border: `1px solid ${invalid ? ERROR_TEXT : "var(--sys-control-border)"}`,
    background: disabled ? "var(--surface-1)" : "var(--surface-2)",
    color: disabled ? "var(--ink-muted)" : "var(--ink-primary)",
    fontFamily: mono ? MONO : "var(--quasar-font-sans)",
    fontSize: 14,
    lineHeight: 1.5,
  };
}

/** Id, error y atributos ARIA comunes de un control. */
function useFieldState(p: FieldBase) {
  const id = fieldDomId(p.section, p.rowKey, p.field);
  const error = p.errors[id];
  const errId = `${id}-err`;
  const describedBy = [error ? errId : null, p.hint ? `${id}-hint` : null].filter(Boolean).join(" ");
  return {
    id,
    error,
    errId,
    aria: {
      "aria-invalid": error ? (true as const) : undefined,
      "aria-describedby": describedBy || undefined,
    },
  };
}

/** Texto de un error de forma. */
function shapeErrorText(error: ShapeError, t: Translate): string {
  if (error === "date") return t("systems.form.errDate");
  return error === "number" ? t("systems.form.errNumber") : t("systems.form.errRequired");
}

function FieldShell({
  base,
  id,
  error,
  errId,
  children,
  labelFor = true,
}: {
  base: FieldBase;
  id: string;
  error: ShapeError | undefined;
  errId: string;
  children: ReactNode;
  labelFor?: boolean;
}) {
  const t = useT();
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 4,
        minWidth: base.minWidth ?? 140,
        gridColumn: base.wide ? "1 / -1" : undefined,
      }}
    >
      {labelFor ? (
        <Label htmlFor={id} style={FIELD_LABEL_STYLE}>
          {base.label}
          {base.required ? <span aria-hidden> *</span> : null}
        </Label>
      ) : (
        <span id={`${id}-label`} style={FIELD_LABEL_STYLE}>
          {base.label}
          {base.required ? <span aria-hidden> *</span> : null}
        </span>
      )}
      {children}
      {base.hint ? (
        <span id={`${id}-hint`} style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
          {base.hint}
        </span>
      ) : null}
      {error ? (
        <span id={errId} style={{ fontSize: 12, lineHeight: 1.4, color: ERROR_TEXT }}>
          {shapeErrorText(error, t)}
        </span>
      ) : null}
    </div>
  );
}

// ── Campos ───────────────────────────────────────────────────────────────────

export function TextField(
  props: FieldBase & {
    value: string;
    onChange: (v: string) => void;
    multiline?: boolean;
    /** Filas del textarea con `multiline` (3 por defecto). */
    rows?: number;
    list?: string;
    placeholder?: string;
  },
) {
  const s = useFieldState(props);
  const style = controlStyle(!!s.error, props.mono, props.disabled);
  return (
    <FieldShell base={props} id={s.id} error={s.error} errId={s.errId}>
      {props.multiline ? (
        <textarea
          id={s.id}
          value={props.value}
          rows={props.rows ?? 3}
          disabled={props.disabled}
          placeholder={props.placeholder}
          onChange={(e) => props.onChange(e.target.value)}
          className={FOCUS_RING}
          style={{ ...style, padding: "8px 10px", resize: "vertical" }}
          {...s.aria}
        />
      ) : (
        <input
          id={s.id}
          type="text"
          value={props.value}
          list={props.list}
          disabled={props.disabled}
          placeholder={props.placeholder}
          spellCheck={props.mono ? false : undefined}
          autoComplete="off"
          onChange={(e) => props.onChange(e.target.value)}
          className={FOCUS_RING}
          style={style}
          {...s.aria}
        />
      )}
    </FieldShell>
  );
}

/** Número como texto (`inputMode="decimal"`): el valor se conserva tal cual y `shapeErrors` lo mira. */
export function NumberField(props: FieldBase & { value: string; onChange: (v: string) => void }) {
  const s = useFieldState(props);
  return (
    <FieldShell base={props} id={s.id} error={s.error} errId={s.errId}>
      <input
        id={s.id}
        type="text"
        inputMode="decimal"
        value={props.value}
        disabled={props.disabled}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => props.onChange(e.target.value)}
        className={FOCUS_RING}
        style={controlStyle(!!s.error, true, props.disabled)}
        {...s.aria}
      />
    </FieldShell>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

export function SelectField(
  props: FieldBase & { value: string; onChange: (v: string) => void; options: SelectOption[] },
) {
  const s = useFieldState(props);
  // Un valor que no está entre las opciones (p. ej. un padre que ya no existe) se enseña igual para
  // no cambiarlo en silencio; el servidor lo marcará en la revisión.
  const known = props.options.some((o) => o.value === props.value);
  return (
    <FieldShell base={props} id={s.id} error={s.error} errId={s.errId}>
      <select
        id={s.id}
        value={props.value}
        disabled={props.disabled}
        onChange={(e) => props.onChange(e.target.value)}
        className={FOCUS_RING}
        style={controlStyle(!!s.error, props.mono, props.disabled)}
        {...s.aria}
      >
        {!known ? <option value={props.value}>{props.value}</option> : null}
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </FieldShell>
  );
}

export function CheckboxField(props: FieldBase & { checked: boolean; onChange: (v: boolean) => void }) {
  const t = useT();
  const s = useFieldState(props);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 4,
        minWidth: props.minWidth ?? 140,
        gridColumn: props.wide ? "1 / -1" : undefined,
        justifyContent: "flex-end",
      }}
    >
      <label
        htmlFor={s.id}
        className="inline-flex items-center"
        style={{ gap: 8, minHeight: 36, fontSize: 14, color: "var(--ink-primary)", cursor: "pointer" }}
      >
        <input
          id={s.id}
          type="checkbox"
          checked={props.checked}
          disabled={props.disabled}
          onChange={(e) => props.onChange(e.target.checked)}
          className={FOCUS_RING}
          style={{ width: 16, height: 16, accentColor: "var(--electric)" }}
          {...s.aria}
        />
        {props.label}
      </label>
      {s.error ? (
        <span id={s.errId} style={{ fontSize: 12, lineHeight: 1.4, color: ERROR_TEXT }}>
          {shapeErrorText(s.error, t)}
        </span>
      ) : null}
    </div>
  );
}

export interface NodeOption {
  id: string;
  nombre: string;
}

/**
 * Varios elementos por id (nodos del árbol; también necesidades, requisitos o referencias): botón que
 * abre un `Popover` con una casilla «{id} · {nombre}» por elemento. `emptyLabel` y `emptyHint`
 * sustituyen los textos de «ninguno elegido» y «no hay nada que elegir» (por defecto, los de nodos).
 */
export function MultiNodeField(
  props: FieldBase & {
    value: string[];
    onChange: (v: string[]) => void;
    nodes: NodeOption[];
    emptyLabel?: string;
    emptyHint?: string;
  },
) {
  const t = useT();
  const s = useFieldState(props);
  const known = new Set(props.nodes.map((n) => n.id));
  // Enlaces a elementos que ya no existen: se enseñan para poder quitarlos.
  const orphan = props.value.filter((v) => !known.has(v)).map((id) => ({ id, nombre: "" }));
  const all = [...props.nodes.filter((n) => n.id.trim() !== ""), ...orphan];
  const toggle = (id: string) =>
    props.onChange(props.value.includes(id) ? props.value.filter((v) => v !== id) : [...props.value, id]);
  const summary = props.value.length === 0 ? (props.emptyLabel ?? t("systems.form.fields.noNodes")) : props.value.join(", ");
  return (
    <FieldShell base={props} id={s.id} error={s.error} errId={s.errId} labelFor={false}>
      <Popover>
        <PopoverTrigger
          id={s.id}
          disabled={props.disabled}
          aria-labelledby={`${s.id}-label ${s.id}`}
          className={`flex items-center justify-between ${FOCUS_RING}`}
          style={{
            ...controlStyle(!!s.error, true, props.disabled),
            textAlign: "left",
            cursor: props.disabled ? "not-allowed" : "pointer",
            gap: 8,
          }}
          {...s.aria}
        >
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{summary}</span>
          <ChevronRight size={14} strokeWidth={1.5} aria-hidden style={{ transform: "rotate(90deg)", flexShrink: 0 }} />
        </PopoverTrigger>
        <PopoverContent
          align="start"
          style={{
            background: "var(--surface-2)",
            color: "var(--ink-primary)",
            padding: 12,
            maxHeight: 320,
            overflowY: "auto",
          }}
        >
          {all.length === 0 ? (
            <p style={{ margin: 0, fontSize: 12, color: "var(--ink-muted)" }}>
              {props.emptyHint ?? t("systems.form.fields.noNodesYet")}
            </p>
          ) : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
              {all.map((n) => {
                const cid = `${s.id}-opt-${n.id}`;
                return (
                  <li key={n.id}>
                    <label
                      htmlFor={cid}
                      className="flex items-center"
                      style={{ gap: 8, minHeight: 32, fontSize: 14, cursor: "pointer" }}
                    >
                      <input
                        id={cid}
                        type="checkbox"
                        checked={props.value.includes(n.id)}
                        onChange={() => toggle(n.id)}
                        className={FOCUS_RING}
                        style={{ width: 16, height: 16, accentColor: "var(--electric)" }}
                      />
                      <span style={{ fontFamily: MONO }}>{n.id}</span>
                      {n.nombre ? (
                        <span
                          title={n.nombre}
                          style={{
                            color: "var(--ink-muted)",
                            minWidth: 0,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          · {n.nombre}
                        </span>
                      ) : null}
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </PopoverContent>
      </Popover>
    </FieldShell>
  );
}

// ── Lista de textos [C-1] ────────────────────────────────────────────────────

const ICON_BUTTON: CSSProperties = {
  width: 36,
  height: 36,
  flexShrink: 0,
  borderRadius: 10,
  border: "1px solid transparent",
  background: "transparent",
  color: "var(--ink-muted)",
};

/** Primera letra en mayúscula (los anuncios empiezan por el nombre del ítem, que va en minúscula). */
function capitalize(s: string): string {
  return s.length > 0 ? s[0].toLocaleUpperCase() + s.slice(1) : s;
}

/**
 * Lista de textos [C-1] (objetivos, supuestos, restricciones, intereses y pasos; 20-UI-SPEC §S2′): un
 * input de una línea por ítem (textarea autoajustable de hasta 3 filas con `multiline`) con su número
 * en mono 12 `--ink-dim`, y a la derecha botones de icono de 36 px: `ArrowUp`/`ArrowDown` sólo con
 * `ordered` (donde el orden es contenido), que anuncian el movimiento en una región `aria-live`
 * `polite`, y `Trash2`. Al pie, «Añadir {ítem}» compacto. Los ítems vacíos se descartan al guardar
 * (`cleanList` de `systemsForm`).
 *
 * El id del campo (`fieldDomId(section, rowKey, field)`, el que usa «Ir al campo») lo lleva el input
 * del primer ítem, o el botón «Añadir» si la lista está vacía; el resto de ítems usa `{id}-{n}`.
 */
export function FormListField(
  props: FieldBase & {
    items: string[];
    onChange: (items: string[]) => void;
    /** Singular del ítem en minúscula («objetivo»), para «Añadir {item}» y los `aria-label`. */
    itemLabel: string;
    ordered?: boolean;
    multiline?: boolean;
    placeholder?: string;
  },
) {
  const t = useT();
  const s = useFieldState(props);
  const [announce, setAnnounce] = useState("");
  const { items, itemLabel } = props;
  const itemId = (i: number) => (i === 0 ? s.id : `${s.id}-${i + 1}`);

  const setItem = (i: number, value: string) => props.onChange(items.map((x, j) => (j === i ? value : x)));
  const remove = (i: number) => {
    props.onChange(items.filter((_, j) => j !== i));
    setAnnounce("");
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length) return;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    props.onChange(next);
    setAnnounce(capitalize(t("systems.form.listMoved", { item: itemLabel, n: from + 1, to: to + 1 })));
    // El foco sigue al ítem movido: mismo botón en su nueva posición (o el otro si ése queda deshabilitado).
    const dir = to < from ? "up" : "down";
    const edge = (dir === "up" && to === 0) || (dir === "down" && to === items.length - 1);
    const target = `${s.id}-${edge ? (dir === "up" ? "down" : "up") : dir}-${to}`;
    window.requestAnimationFrame(() => document.getElementById(target)?.focus());
  };
  const add = () => {
    props.onChange([...items, ""]);
    const nextId = itemId(items.length);
    window.requestAnimationFrame(() => document.getElementById(nextId)?.focus());
  };

  const control = (i: number, value: string) => {
    const style = controlStyle(!!s.error && i === 0, props.mono, props.disabled);
    const common = {
      id: itemId(i),
      value,
      disabled: props.disabled,
      placeholder: props.placeholder,
      "aria-label": `${capitalize(itemLabel)} ${i + 1}`,
      className: FOCUS_RING,
      ...(i === 0 ? s.aria : {}),
    };
    if (props.multiline) {
      const lines = value.split("\n").length;
      return (
        <textarea
          {...common}
          rows={Math.min(3, Math.max(1, lines))}
          onChange={(e) => setItem(i, e.target.value)}
          style={{ ...style, padding: "7px 10px", resize: "vertical" }}
        />
      );
    }
    return (
      <input
        {...common}
        type="text"
        spellCheck={props.mono ? false : undefined}
        autoComplete="off"
        onChange={(e) => setItem(i, e.target.value)}
        style={style}
      />
    );
  };

  return (
    <div
      role="group"
      aria-labelledby={`${s.id}-label`}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 4,
        minWidth: props.minWidth ?? 140,
        gridColumn: props.wide ? "1 / -1" : undefined,
      }}
    >
      <span id={`${s.id}-label`} style={FIELD_LABEL_STYLE}>
        {props.label}
        {props.required ? <span aria-hidden> *</span> : null}
      </span>
      {items.length > 0 ? (
        <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
          {items.map((value, i) => {
            const n = i + 1;
            const args = { item: itemLabel, n };
            return (
              <li key={i} style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
                <span
                  aria-hidden
                  style={{
                    minWidth: 20,
                    paddingTop: 9,
                    textAlign: "right",
                    fontFamily: MONO,
                    fontSize: 12,
                    lineHeight: 1.4,
                    color: "var(--ink-dim)",
                  }}
                >
                  {n}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>{control(i, value)}</div>
                {props.ordered ? (
                  <>
                    <button
                      type="button"
                      id={`${s.id}-up-${i}`}
                      onClick={() => move(i, i - 1)}
                      disabled={props.disabled || i === 0}
                      aria-label={t("systems.form.listMoveUp", args)}
                      title={t("systems.form.listMoveUp", args)}
                      className={`inline-flex items-center justify-center ${FOCUS_RING}`}
                      style={{
                        ...ICON_BUTTON,
                        cursor: props.disabled || i === 0 ? "not-allowed" : "pointer",
                        opacity: i === 0 ? 0.4 : 1,
                      }}
                    >
                      <ArrowUp size={16} strokeWidth={1.5} aria-hidden />
                    </button>
                    <button
                      type="button"
                      id={`${s.id}-down-${i}`}
                      onClick={() => move(i, i + 1)}
                      disabled={props.disabled || i === items.length - 1}
                      aria-label={t("systems.form.listMoveDown", args)}
                      title={t("systems.form.listMoveDown", args)}
                      className={`inline-flex items-center justify-center ${FOCUS_RING}`}
                      style={{
                        ...ICON_BUTTON,
                        cursor: props.disabled || i === items.length - 1 ? "not-allowed" : "pointer",
                        opacity: i === items.length - 1 ? 0.4 : 1,
                      }}
                    >
                      <ArrowDown size={16} strokeWidth={1.5} aria-hidden />
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  onClick={() => remove(i)}
                  disabled={props.disabled}
                  aria-label={t("systems.form.listRemoveItem", args)}
                  title={t("systems.form.listRemoveItem", args)}
                  className={`inline-flex items-center justify-center ${FOCUS_RING}`}
                  style={{ ...ICON_BUTTON, cursor: props.disabled ? "not-allowed" : "pointer" }}
                >
                  <Trash2 size={16} strokeWidth={1.5} aria-hidden />
                </button>
              </li>
            );
          })}
        </ol>
      ) : null}
      <div>
        <SysButton
          id={items.length === 0 ? s.id : undefined}
          variant="ghost"
          size="compact"
          icon={Plus}
          onClick={add}
          disabled={props.disabled}
          {...(items.length === 0 ? s.aria : {})}
          style={s.error && items.length === 0 ? { border: `1px solid ${ERROR_TEXT}` } : undefined}
        >
          {t("systems.form.add", { item: itemLabel })}
        </SysButton>
      </div>
      {props.hint ? (
        <span id={`${s.id}-hint`} style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
          {props.hint}
        </span>
      ) : null}
      {s.error ? (
        <span id={s.errId} style={{ fontSize: 12, lineHeight: 1.4, color: ERROR_TEXT }}>
          {shapeErrorText(s.error, t)}
        </span>
      ) : null}
      <span className="sr-only" aria-live="polite">
        {announce}
      </span>
    </div>
  );
}

/** Nota breve al principio de una sección. */
export function FormHint({ children }: { children: ReactNode }) {
  return <p style={{ margin: 0, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>{children}</p>;
}

/** Rejilla de campos de una fila (se adapta al ancho). */
export function FieldGrid({ children, min = 180 }: { children: ReactNode; min?: number }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(${min}px, 1fr))`, gap: 12 }}>
      {children}
    </div>
  );
}

// ── Editor de filas ──────────────────────────────────────────────────────────

export function RowTable<R extends { key: string }>({
  title,
  itemLabel,
  itemsLabel,
  rows,
  rowLabel,
  renderRow,
  onAdd,
  onRemove,
  nested = false,
  addId,
  addError,
}: {
  title: string;
  /** Singular del elemento («requisito»), para «Añadir {item}» y «Eliminar {item} {id}». */
  itemLabel: string;
  /** Plural del elemento («requisitos»), para «Aún no hay {items}.». */
  itemsLabel: string;
  rows: R[];
  /** Id legible de la fila para el `aria-label` de eliminar. */
  rowLabel: (row: R) => string;
  renderRow: (row: R, index: number) => ReactNode;
  onAdd: () => void;
  onRemove: (key: string) => void;
  /** Subtabla (variables, asignaciones): título más pequeño y sin fondo propio. */
  nested?: boolean;
  /** Id del botón «Añadir» (para devolver el foco o llegar a él desde un hallazgo). */
  addId?: string;
  /** Error de forma de la lista entera (p. ej. «al menos una variable»), bajo el botón «Añadir». */
  addError?: string;
}) {
  const t = useT();
  return (
    <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
      <caption
        style={{
          textAlign: "left",
          captionSide: "top",
          fontSize: nested ? 12 : 16,
          fontWeight: 600,
          lineHeight: 1.3,
          color: nested ? "var(--ink-muted)" : "var(--ink-primary)",
          paddingBottom: nested ? 6 : 12,
        }}
      >
        {title}
      </caption>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td
              colSpan={2}
              style={{
                padding: nested ? "8px 0" : "16px 0",
                fontSize: nested ? 12 : 14,
                color: "var(--ink-muted)",
                borderTop: "1px solid var(--sys-divider)",
              }}
            >
              {t("systems.form.emptySection", { items: itemsLabel })}
            </td>
          </tr>
        ) : (
          rows.map((row, i) => {
            const label = rowLabel(row).trim() || `#${i + 1}`;
            return (
              <tr key={row.key}>
                <td
                  style={{
                    padding: nested ? "8px 0" : "16px 0",
                    borderTop: "1px solid var(--sys-divider)",
                    verticalAlign: "top",
                    width: "100%",
                  }}
                >
                  {renderRow(row, i)}
                </td>
                <td
                  style={{
                    padding: nested ? "8px 0 8px 8px" : "16px 0 16px 12px",
                    borderTop: "1px solid var(--sys-divider)",
                    verticalAlign: "top",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => onRemove(row.key)}
                    aria-label={t("systems.form.remove", { item: itemLabel, id: label })}
                    title={t("systems.form.remove", { item: itemLabel, id: label })}
                    className={`inline-flex items-center justify-center ${FOCUS_RING}`}
                    style={{
                      width: 36,
                      height: 36,
                      marginTop: nested ? 18 : 22,
                      borderRadius: 10,
                      border: "1px solid transparent",
                      background: "transparent",
                      color: "var(--ink-muted)",
                      cursor: "pointer",
                    }}
                  >
                    <Trash2 size={16} strokeWidth={1.5} aria-hidden />
                  </button>
                </td>
              </tr>
            );
          })
        )}
        <tr>
          <td colSpan={2} style={{ paddingTop: nested ? 4 : 8, borderTop: "1px solid var(--sys-divider)" }}>
            <SysButton
              id={addId}
              variant={nested ? "ghost" : "secondary"}
              size="compact"
              icon={Plus}
              onClick={onAdd}
              aria-invalid={addError ? true : undefined}
              aria-describedby={addError && addId ? `${addId}-err` : undefined}
              style={addError ? { border: `1px solid ${ERROR_TEXT}` } : undefined}
            >
              {t("systems.form.add", { item: itemLabel })}
            </SysButton>
            {addError ? (
              <span
                id={addId ? `${addId}-err` : undefined}
                style={{ display: "block", marginTop: 4, fontSize: 12, lineHeight: 1.4, color: ERROR_TEXT }}
              >
                {addError}
              </span>
            ) : null}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

// ── Campos que se conservan ──────────────────────────────────────────────────

export interface PreservedEntry {
  path: string;
  value: unknown;
}

const PRESERVED_MAX = 120;

function preservedText(v: unknown): string {
  let s: string;
  if (typeof v === "string") s = v;
  else {
    try {
      s = JSON.stringify(v) ?? String(v);
    } catch {
      s = String(v);
    }
  }
  return s.length > PRESERVED_MAX ? `${s.slice(0, PRESERVED_MAX - 1)}…` : s;
}

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function atPath(o: Obj | null, path: string): unknown {
  let cur: unknown = o;
  for (const part of path.split(".")) {
    if (!isObj(cur)) return undefined;
    cur = cur[part];
  }
  return cur;
}

/**
 * Valores de las rutas de `preservedFields` (17-11) para una fila: `a.b` se lee del original de la
 * fila; `variables[x].k` y `asignaciones[x].k`, del original de la subfila `x` (por nombre o nodo).
 */
export function preservedEntries(
  paths: string[] | undefined,
  original: Obj | null,
  subs?: Record<string, Map<string, Obj | null>>,
): PreservedEntry[] {
  if (!paths || paths.length === 0) return [];
  return paths.map((path) => {
    const m = /^(\w+)\[([^\]]*)\]\.(.+)$/.exec(path);
    if (m) return { path, value: atPath(subs?.[m[1]]?.get(m[2]) ?? null, m[3]) };
    return { path, value: atPath(original, path) };
  });
}

export function PreservedBlock({ fields }: { fields: PreservedEntry[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (fields.length === 0) return null;
  return (
    <div style={{ gridColumn: "1 / -1" }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`inline-flex items-center ${FOCUS_RING}`}
        style={{
          gap: 4,
          minHeight: 32,
          padding: "0 4px",
          border: "none",
          borderRadius: 6,
          background: "transparent",
          color: "var(--ink-muted)",
          fontSize: 12,
          fontWeight: 600,
          cursor: "pointer",
        }}
      >
        <ChevronRight
          size={14}
          strokeWidth={1.5}
          aria-hidden
          style={{ transform: open ? "rotate(90deg)" : undefined, transition: "transform 120ms" }}
        />
        {t("systems.form.preserved", { n: fields.length })}
      </button>
      {open ? (
        <dl
          style={{
            margin: "4px 0 0",
            padding: "8px 12px",
            borderRadius: 8,
            background: "var(--surface-0)",
            border: "1px solid var(--sys-divider)",
            display: "grid",
            gridTemplateColumns: "minmax(120px, max-content) 1fr",
            columnGap: 12,
            rowGap: 4,
            fontSize: 12,
            lineHeight: 1.5,
          }}
        >
          {fields.map((f) => (
            <div key={f.path} style={{ display: "contents" }}>
              <dt style={{ fontFamily: MONO, color: "var(--ink-muted)" }}>{f.path}</dt>
              <dd style={{ margin: 0, fontFamily: MONO, color: "var(--ink-primary)", wordBreak: "break-word" }}>
                {preservedText(f.value)}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}
