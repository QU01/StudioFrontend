"use client";

// ParamPanel (09-15, 09-UI-SPEC §S2.3; D-148, D-39, D-159, CAD-16/CAD-17) — columna derecha del
// editor CAD: dos bloques apilados.
//
// «Operación · paso {n} · {label}»: los campos se GENERAN desde `x-cad.fields` del op
// seleccionado (`optree_schema.$defs[op]`, D-39): `number`/`integer` ⇒ input mono con la
// unidad en el micro-label y validación de rango (`fuera de rango: {lo}–{hi} {unidad}`),
// `choice` ⇒ chips (≤ 4) o select, `selector` ⇒ `SelectorInput` (el backend cuenta lo que
// captura y el visor lo resalta antes de aplicar), `bool` ⇒ checkbox, `vector` ⇒ x y z,
// `body_ref` ⇒ select de cuerpos del documento, `points` ⇒ lista editable de pares. Cada
// numérico lleva el icono `Variable` (32px, `aria-label` «Promover a parámetro»); promovido ⇒
// icono electric + `= {nombre}` y el campo pasa a sólo lectura aquí. Un op que esta versión no
// conoce se muestra con `Notice info` y sus valores tal cual (nunca se pierde nada).
//
// «Parámetros del generador» (la spec, D-148): los promovidos con `nombre` (identificador
// válido y único — las claves de error las lanza `cadDocument` y aquí se traducen), `valor`
// (editar ⇒ regenera), `mín`/`máx` (vacíos ⇒ `Badge warn` «sin rango»), `requerido` y
// `despromover`. Sin panel de expresiones (D-148). Copy por `t` bajo `cad.params.*` (D-162).

import { useMemo, useState, type CSSProperties, type InputHTMLAttributes } from "react";
import { PenTool, Plus, Trash2, Variable } from "lucide-react";
import type { CadParamSpec, CadSchemaResponse, CadStep } from "@/lib/cadGenerators";
import {
  IDENT_RE,
  RESERVED_NAMES,
  derivedParams,
  findStep,
  opFields,
  promotedNames,
  stepsSummary,
  type CadDocument,
  type CadFieldSpec,
  type CadParamMeta,
} from "@/lib/cadDocument";
import { Badge, Notice, inputStyle, labelStyle } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";
import { SWEEP_PATH_MODES, pathSketchOptions, sweepFieldVisible, sweepModePatch, sweepPathMode, type SweepPathMode } from "@/lib/cadSweep";
import { axisStepOptions, transformFieldVisible } from "@/lib/cadTransform";
import { SelectorInput } from "./SelectorInput";
import { CategoryTile, opLabel } from "./OpTreePanel";

/** Estado del selector asistido que el editor mantiene (conteo/error del backend). */
export interface ParamPanelSelectorHelper {
  /** Paso y campo a los que corresponde el resultado actual. */
  stepId: string | null;
  field: string | null;
  count: number | null;
  kind: string | null;
  error: string | null;
  checking: boolean;
  onSelectorChange: (stepId: string, field: string, value: string) => void;
  /** Picking 3D (09-18, D-159 slice final): ausente ⇒ el botón no se renderiza. */
  picking?: {
    /** Paso/campo con el modo activo (null ⇒ ninguno). */
    stepId: string | null;
    field: string | null;
    /** Preparando el preview de la geometría previa al paso. */
    loading: boolean;
    /** El valor actual del campo vino de una traducción verificada. */
    translated: boolean;
    notice: string | null;
    /** ¿El paso tiene geometría previa sobre la que clicar? (primer paso del cuerpo ⇒ no). */
    canPick: (stepId: string) => boolean;
    onToggle: (stepId: string, field: string) => void;
  };
}

export interface ParamPanelProps {
  doc: CadDocument;
  schema: CadSchemaResponse | null;
  selectedStepId: string | null;
  readOnly: boolean;
  onUpdateStep: (stepId: string, patch: Record<string, unknown>) => void;
  /** Devuelve la clave de error (`cad.params.*`) o null si promovió. */
  onPromote: (stepId: string, field: string, meta: CadParamMeta & { nombre: string }) => string | null;
  onDemote: (stepId: string, field: string) => void;
  /** Despromueve TODOS los campos que promueven `nombre` (bloque de la spec). */
  onDemoteParam: (nombre: string) => void;
  onParamMetaChange: (nombre: string, meta: CadParamMeta) => string | null;
  onParamValueChange: (nombre: string, value: number) => void;
  onParamRename: (oldName: string, newName: string) => string | null;
  selectorHelper: ParamPanelSelectorHelper;
  /** Plantillas extra del schema (`x-cad-selectors`), si el backend las expone. */
  selectorTemplates?: readonly string[];
  /** Abre el lienzo de dibujo con los vértices de la polilínea seleccionada. */
  onEditDrawing?: (stepId: string) => void;
}

const microLabel: CSSProperties = { ...labelStyle };
const monoInput: CSSProperties = { ...inputStyle, padding: "6px 10px" };
const errorText: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  color: "var(--error)",
  whiteSpace: "pre-wrap",
};

const iconButtonClass =
  "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50";

/** Nombre de parámetro propuesto al promover: el del campo, único frente a promovidos/cuerpos. */
export function uniqueParamName(doc: CadDocument, base: string): string {
  const used = promotedNames(doc.tree);
  for (const b of doc.tree.bodies) used.add(b.name);
  let candidate = base.replace(/[^A-Za-z0-9_]/g, "_");
  if (!IDENT_RE.test(candidate)) candidate = `p_${candidate}`;
  if (!used.has(candidate) && !RESERVED_NAMES.has(candidate)) return candidate;
  for (let i = 2; ; i++) {
    const c = `${candidate}_${i}`;
    if (!used.has(c) && !RESERVED_NAMES.has(c)) return c;
  }
}

function toNumber(raw: string): number | null {
  if (raw.trim() === "") return null;
  const v = Number(raw);
  return Number.isFinite(v) ? v : null;
}

/**
 * `<input type="number">` gobernado por un BORRADOR de texto (09-27, checkpoint 5.4): un input
 * controlado directamente por el número no se puede vaciar — `onChange("")` ⇒ `null` ⇒ se
 * ignora y el valor anterior vuelve, así que el siguiente dígito se CONCATENA (10 → «1» → «12»)
 * y cualquier radio de fillet acababa en ≥ 10 mm, que OCCT rechaza. Mientras el campo tiene el
 * foco el texto vive aquí; sólo los números válidos se confirman con `onCommit`; al perder el
 * foco el texto vuelve al valor confirmado (un borrador vacío o inválido no cambia el paso).
 */
function DraftNumberInput({
  value,
  onCommit,
  onFocus,
  onBlur,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  value: number | null;
  onCommit: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft !== null ? draft : value === null ? "" : String(value);
  return (
    <input
      {...rest}
      type="number"
      value={shown}
      onFocus={(e) => {
        setDraft(value === null ? "" : String(value));
        onFocus?.(e);
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        const v = toNumber(e.target.value);
        if (v !== null) onCommit(v);
      }}
      onBlur={(e) => {
        setDraft(null);
        onBlur?.(e);
      }}
    />
  );
}

function rangeText(t: Translate, f: { min?: number | null; max?: number | null; unit?: string | null }): string {
  return t("cad.common.outOfRange", {
    lo: f.min ?? "−∞",
    hi: f.max ?? "∞",
    unit: f.unit ?? "",
  }).trim();
}

function outOfRange(v: unknown, min?: number | null, max?: number | null): boolean {
  if (typeof v !== "number") return false;
  if (typeof min === "number" && v < min) return true;
  if (typeof max === "number" && v > max) return true;
  return false;
}

// ── Campos por tipo (x-cad.fields) ────────────────────────────────────────────

interface FieldProps {
  t: Translate;
  doc: CadDocument;
  step: CadStep;
  field: CadFieldSpec;
  readOnly: boolean;
  onUpdateStep: ParamPanelProps["onUpdateStep"];
}

function NumberField({
  t,
  doc,
  step,
  field,
  readOnly,
  onUpdateStep,
  onPromote,
  onDemote,
}: FieldProps & { onPromote: ParamPanelProps["onPromote"]; onDemote: ParamPanelProps["onDemote"] }) {
  const value = step[field.name];
  const promoted = step.promotions?.[field.name] ?? null;
  const bad = outOfRange(value, field.min, field.max);
  const [promoteError, setPromoteError] = useState<string | null>(null);
  const id = `${step.step_id}-${field.name}`;
  const unit = field.unit && field.unit !== "-" ? field.unit : null;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} style={microLabel}>
        {field.name}
        {unit ? ` [${unit}]` : ""}
      </label>
      <div className="flex items-center gap-2">
        {/* Caja de 36px: valor · «= nombre» si está promovido · unidad como sufijo (09-28). */}
        <div
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5"
          style={{
            height: "36px",
            background: promoted ? "rgba(58,160,255,0.06)" : "var(--surface-0)",
            border: `1px solid ${bad ? "var(--error)" : promoted ? "rgba(58,160,255,0.45)" : "rgba(255,255,255,0.10)"}`,
          }}
        >
          <DraftNumberInput
            id={id}
            step={field.type === "integer" ? 1 : "any"}
            value={typeof value === "number" ? value : null}
            readOnly={readOnly || promoted !== null}
            disabled={readOnly}
            aria-invalid={bad || undefined}
            onCommit={(v) => onUpdateStep(step.step_id, { [field.name]: field.type === "integer" ? Math.round(v) : v })}
            className="min-w-0 flex-1 bg-transparent outline-none disabled:cursor-not-allowed"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "13px",
              color: promoted ? "var(--ink-muted)" : "var(--ink-primary)",
              border: "none",
              padding: 0,
              background: "transparent",
            }}
          />
          {promoted ? (
            <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "11px", color: "var(--electric-bright)", whiteSpace: "nowrap" }}>
              {t("cad.params.promotedAs", { name: promoted })}
            </span>
          ) : null}
          {unit ? <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "11px", color: "var(--ink-dim)" }}>{unit}</span> : null}
        </div>
        <button
          type="button"
          disabled={readOnly || typeof value !== "number"}
          aria-label={promoted ? t("cad.params.demote") : t("cad.params.promote")}
          title={promoted ? t("cad.params.demote") : t("cad.params.promote")}
          aria-pressed={promoted !== null}
          onClick={() => {
            if (promoted) {
              onDemote(step.step_id, field.name);
              setPromoteError(null);
              return;
            }
            const err = onPromote(step.step_id, field.name, {
              nombre: uniqueParamName(doc, field.name),
              unidad: field.unit ?? undefined,
            });
            setPromoteError(err);
          }}
          className={iconButtonClass}
          style={{
            width: "36px",
            height: "36px",
            color: promoted ? "var(--electric-bright)" : "var(--ink-dim)",
            background: promoted ? "rgba(58,160,255,0.14)" : "transparent",
            border: `1px solid ${promoted ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
          }}
        >
          <Variable size={16} aria-hidden="true" />
        </button>
      </div>
      {bad ? <span style={errorText}>{rangeText(t, field)}</span> : null}
      {promoteError ? <span style={errorText}>{t(promoteError)}</span> : null}
    </div>
  );
}

function ChoiceField({ step, field, readOnly, onUpdateStep }: FieldProps) {
  const value = String(step[field.name] ?? "");
  const choices = field.choices ?? [];
  const id = `${step.step_id}-${field.name}`;
  if (choices.length <= 4) {
    return (
      <div className="flex flex-col gap-1">
        <span style={microLabel}>{field.name}</span>
        <div role="radiogroup" aria-label={field.name} className="flex items-center gap-2 flex-wrap">
          {choices.map((c) => {
            const active = c === value;
            return (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={readOnly}
                onClick={() => onUpdateStep(step.step_id, { [field.name]: c })}
                className="rounded-full px-3 py-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "12px",
                  color: active ? "var(--ink-primary)" : "var(--ink-muted)",
                  background: active ? "rgba(58,160,255,0.08)" : "var(--surface-2)",
                  border: `1px solid ${active ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
                }}
              >
                {c}
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} style={microLabel}>
        {field.name}
      </label>
      <select
        id={id}
        value={value}
        disabled={readOnly}
        onChange={(e) => onUpdateStep(step.step_id, { [field.name]: e.target.value })}
        className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
        style={monoInput}
      >
        {choices.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    </div>
  );
}

function BoolField({ t, step, field, readOnly, onUpdateStep }: FieldProps) {
  const id = `${step.step_id}-${field.name}`;
  const on = step[field.name] === true;
  return (
    <div className="flex h-9 items-center justify-between gap-3">
      <label htmlFor={id} style={{ ...microLabel, cursor: readOnly ? "default" : "pointer" }}>
        {field.name}
      </label>
      {/* Interruptor (09-28): el `<input type="checkbox">` sigue siendo el control real (Tab/espacio). */}
      <label htmlFor={id} className="inline-flex items-center gap-2" style={{ cursor: readOnly ? "default" : "pointer" }}>
        <input
          id={id}
          type="checkbox"
          checked={on}
          disabled={readOnly}
          onChange={(e) => onUpdateStep(step.step_id, { [field.name]: e.target.checked })}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className="relative inline-block rounded-full transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--ring)]"
          style={{ width: "36px", height: "20px", background: on ? "var(--electric)" : "var(--surface-3)", border: `1px solid ${on ? "var(--electric)" : "rgba(255,255,255,0.12)"}` }}
        >
          <span
            className="absolute rounded-full transition-all"
            style={{ top: "2px", left: on ? "16px" : "2px", width: "14px", height: "14px", background: on ? "var(--surface-0)" : "var(--ink-muted)" }}
          />
        </span>
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "11px", color: on ? "var(--electric-bright)" : "var(--ink-dim)" }}>
          {on ? t("cad.params.boolOn") : t("cad.params.boolOff")}
        </span>
      </label>
    </div>
  );
}

const AXES = ["x", "y", "z"] as const;

function VectorField({ step, field, readOnly, onUpdateStep }: FieldProps) {
  const raw = step[field.name];
  const vec = Array.isArray(raw) && raw.length === 3 ? (raw as unknown[]) : [null, null, null];
  const set = (i: number, v: number | null) => {
    const next = [...vec];
    next[i] = v;
    if (next.every((x) => x === null)) onUpdateStep(step.step_id, { [field.name]: null });
    else onUpdateStep(step.step_id, { [field.name]: next.map((x) => (typeof x === "number" ? x : 0)) });
  };
  return (
    <div className="flex flex-col gap-1">
      <span style={microLabel}>
        {field.name}
        {field.unit && field.unit !== "-" ? ` [${field.unit}]` : ""}
      </span>
      <div className="flex items-center gap-2">
        {AXES.map((axis, i) => (
          <input
            key={axis}
            type="number"
            step="any"
            aria-label={`${field.name} ${axis}`}
            placeholder={axis}
            value={typeof vec[i] === "number" ? (vec[i] as number) : ""}
            disabled={readOnly}
            onChange={(e) => set(i, toNumber(e.target.value))}
            className="min-w-0 flex-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
            style={{ ...monoInput, width: undefined }}
          />
        ))}
      </div>
    </div>
  );
}

function BodyRefField({ t, doc, step, field, readOnly, onUpdateStep }: FieldProps) {
  const own = findStep(doc.tree, step.step_id)?.body.name;
  const options = doc.tree.bodies.map((b) => b.name).filter((n) => n !== own);
  const value = String(step[field.name] ?? "");
  const id = `${step.step_id}-${field.name}`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} style={microLabel}>
        {field.name}
      </label>
      <select
        id={id}
        value={value}
        disabled={readOnly}
        onChange={(e) => onUpdateStep(step.step_id, { [field.name]: e.target.value })}
        className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
        style={monoInput}
      >
        {options.length === 0 ? <option value="">{t("cad.params.noOtherBody")}</option> : null}
        {value && !options.includes(value) ? <option value={value}>{value}</option> : null}
        {options.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </div>
  );
}

// CV-5: pasos del documento como campo (patrones y simetría de operaciones, puntos de un boceto).
/** Campos del loft que describen el segundo perfil generado (sin uso al unir bocetos). */
const LOFT_SECOND_PROFILE_FIELDS = new Set(["offset", "x_len", "y_len", "radius", "n_sides", "diameter"]);
/** Pasos que dejan un perfil (espejo de `_PROFILE_OPS` del backend): lo que un loft puede unir. */
const PROFILE_OPS = new Set(["rect", "circle", "polygon", "polyline", "profile", "sketch", "slot", "spline"]);
// Ops que no se copian con un patrón de operaciones (espejo de `_NOT_PATTERNABLE` del backend, que
// es quien valida: aquí sólo se filtran las opciones).
const NOT_PATTERNABLE = new Set(["workplane", "rect", "circle", "polygon", "polyline", "profile", "sketch", "slot",
  "spline", "rarray", "polar_array", "script"]);

function previousSteps(doc: CadDocument, stepId: string): CadStep[] {
  const loc = findStep(doc.tree, stepId);
  return loc ? loc.body.steps.slice(0, loc.index).filter((s) => s.enabled !== false) : [];
}

function StepsField({ t, doc, step, field, readOnly, onUpdateStep }: FieldProps) {
  const raw = step[field.name];
  const chosen: string[] = Array.isArray(raw) ? (raw as string[]) : [];
  // `profiles` (loft entre bocetos): se eligen bocetos; el resto de campos `steps`, operaciones.
  const profiles = field.name === "profiles";
  const options = previousSteps(doc, step.step_id).filter((s) => (profiles ? PROFILE_OPS.has(s.op) : !NOT_PATTERNABLE.has(s.op)));
  const toggle = (id: string) =>
    onUpdateStep(step.step_id, { [field.name]: chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id] });
  // Nombre como en el árbol («Boceto 2»): el ordinal del paso entre los de su misma operación.
  const all = doc.tree.bodies.flatMap((b) => b.steps);
  const treeName = (s: CadStep) => {
    const label = t(`cad.ops.${s.op}`);
    return `${label === `cad.ops.${s.op}` ? s.op : label} ${all.filter((x) => x.op === s.op).findIndex((x) => x.step_id === s.step_id) + 1}`;
  };
  return (
    <fieldset className="flex flex-col gap-1" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend style={microLabel}>{field.name}</legend>
      {profiles ? <span style={microLabel}>{t(chosen.length ? "cad.params.loftProfilesOrder" : "cad.params.loftProfilesAuto")}</span> : null}
      {options.length === 0 ? <span style={microLabel}>{t(profiles ? "cad.params.noSketch" : "cad.params.noSteps")}</span> : null}
      {options.map((s) => (
        <label key={s.step_id} className="flex items-center gap-2" style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-primary)" }}>
          <input type="checkbox" checked={chosen.includes(s.step_id)} disabled={readOnly} onChange={() => toggle(s.step_id)} />
          {profiles ? `${chosen.includes(s.step_id) ? `${chosen.indexOf(s.step_id) + 1}. ` : ""}${treeName(s)}` : `${s.step_id} · ${s.op}`}
        </label>
      ))}
    </fieldset>
  );
}

const SWEEP_MODE_LABEL: Record<SweepPathMode, string> = {
  sketch: "cad.params.sweepPathSketch",
  helix: "cad.params.sweepPathHelix",
  points: "cad.params.sweepPathPoints",
};

/** Trayectoria de un barrido: boceto dibujado, hélice o puntos (cada modo anula los campos de los otros). */
function SweepPathField({ t, doc, step, readOnly, onUpdateStep }: Omit<FieldProps, "field">) {
  const previous = previousSteps(doc, step.step_id);
  const mode = sweepPathMode(step);
  const noSketch = pathSketchOptions(previous).length === 0;
  return (
    <div className="flex flex-col gap-1">
      <span style={microLabel}>{t("cad.params.sweepPath")}</span>
      <div role="radiogroup" aria-label={t("cad.params.sweepPath")} className="flex items-center gap-2 flex-wrap">
        {SWEEP_PATH_MODES.map((m) => {
          const active = m === mode;
          const patch = active ? null : sweepModePatch(step, m, previous);
          return (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={readOnly || (!active && patch === null)}
              onClick={() => patch && onUpdateStep(step.step_id, patch)}
              className="rounded-full px-3 py-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
              style={{
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "12px",
                color: active ? "var(--ink-primary)" : "var(--ink-muted)",
                background: active ? "rgba(58,160,255,0.08)" : "var(--surface-2)",
                border: `1px solid ${active ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
              }}
            >
              {t(SWEEP_MODE_LABEL[m])}
            </button>
          );
        })}
      </div>
      {mode !== "sketch" && noSketch ? <span style={microLabel}>{t("cad.params.sweepNoOpenSketch")}</span> : null}
      {mode === "helix" ? <span style={microLabel}>{t("cad.params.sweepHelixHint")}</span> : null}
    </div>
  );
}

function StepRefField({ t, doc, step, field, readOnly, onUpdateStep }: FieldProps) {
  // `path_sketch` (barrido): sólo bocetos con UN contorno abierto; `sketch_points` (taladro): cualquier boceto.
  const prev = previousSteps(doc, step.step_id);
  const axis = field.name === "axis_step";
  const options = axis
    ? axisStepOptions(prev)
    : field.name === "path_sketch" ? pathSketchOptions(prev) : prev.filter((s) => s.op === "sketch").map((s) => s.step_id);
  const value = typeof step[field.name] === "string" ? String(step[field.name]) : "";
  const id = `${step.step_id}-${field.name}`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} style={microLabel}>
        {field.name}
      </label>
      <select
        id={id}
        value={value}
        disabled={readOnly}
        onChange={(e) => onUpdateStep(step.step_id, { [field.name]: e.target.value || null })}
        className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
        style={monoInput}
      >
        <option value="">{options.length ? "—" : t(axis ? "cad.params.noAxis" : "cad.params.noSketch")}</option>
        {value && !options.includes(value) ? <option value={value}>{value}</option> : null}
        {options.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </div>
  );
}

function PointsField({ t, step, field, readOnly, onUpdateStep }: FieldProps) {
  const raw = step[field.name];
  const points: number[][] = Array.isArray(raw) ? (raw as number[][]) : [];
  const write = (next: number[][]) => onUpdateStep(step.step_id, { [field.name]: next });
  return (
    <div className="flex flex-col gap-1">
      <span style={microLabel}>
        {field.name}
        {field.unit && field.unit !== "-" ? ` [${field.unit}]` : ""}
        {" · "}
        {t("cad.params.pointsCount", { n: points.length })}
      </span>
      <div className="flex flex-col gap-1">
        {points.map((p, i) => (
          <div key={i} className="flex items-center gap-2">
            {[0, 1].map((k) => (
              <DraftNumberInput
                key={k}
                step="any"
                aria-label={`${field.name} ${i + 1} ${k === 0 ? "x" : "y"}`}
                value={typeof p[k] === "number" ? p[k] : null}
                disabled={readOnly}
                onCommit={(v) => {
                  const next = points.map((q) => [...q]);
                  next[i][k] = v;
                  write(next);
                }}
                className="min-w-0 flex-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
                style={{ ...monoInput, width: undefined }}
              />
            ))}
            <button
              type="button"
              disabled={readOnly || points.length <= 2}
              aria-label={t("cad.params.removePoint", { i: i + 1 })}
              title={t("cad.params.removePoint", { i: i + 1 })}
              onClick={() => write(points.filter((_, j) => j !== i))}
              className={iconButtonClass}
              style={{ color: "var(--ink-dim)", background: "transparent", border: "1px solid rgba(255,255,255,0.10)" }}
            >
              <Trash2 size={14} aria-hidden="true" />
            </button>
          </div>
        ))}
        <button
          type="button"
          disabled={readOnly}
          onClick={() => {
            const last = points[points.length - 1] ?? [0, 0];
            write([...points, [last[0] + 10, last[1]]]);
          }}
          className="flex h-8 w-fit items-center gap-2 rounded-lg px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            background: "transparent",
            color: "var(--ink-muted)",
            border: "1px solid var(--surface-3)",
          }}
        >
          <Plus size={14} aria-hidden="true" />
          {t("cad.params.addPoint")}
        </button>
      </div>
    </div>
  );
}

function StringField({ step, field, readOnly, onUpdateStep }: FieldProps) {
  const id = `${step.step_id}-${field.name}`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} style={microLabel}>
        {field.name}
      </label>
      <input
        id={id}
        type="text"
        value={String(step[field.name] ?? "")}
        disabled={readOnly}
        onChange={(e) => onUpdateStep(step.step_id, { [field.name]: e.target.value })}
        className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
        style={monoInput}
      />
    </div>
  );
}

// ── Bloque «Parámetros del generador» ────────────────────────────────────────

function ParamRow({
  t,
  spec,
  readOnly,
  onDemoteParam,
  onParamMetaChange,
  onParamValueChange,
  onParamRename,
}: {
  t: Translate;
  spec: CadParamSpec;
  readOnly: boolean;
  onDemoteParam: ParamPanelProps["onDemoteParam"];
  onParamMetaChange: ParamPanelProps["onParamMetaChange"];
  onParamValueChange: ParamPanelProps["onParamValueChange"];
  onParamRename: ParamPanelProps["onParamRename"];
}) {
  // Borrador local del nombre: se confirma con Enter/blur (un renombrado = una entrada de historia).
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const commitName = () => {
    if (nameDraft === null) return;
    const next = nameDraft.trim();
    if (next === spec.nombre) {
      setNameDraft(null);
      setError(null);
      return;
    }
    const err = onParamRename(spec.nombre, next);
    setError(err);
    if (!err) setNameDraft(null);
  };
  const noRange = spec.min == null && spec.max == null;
  const bad = outOfRange(spec.default, spec.min, spec.max);
  const idBase = `param-${spec.nombre}`;
  return (
    <div
      className="flex flex-col gap-2 rounded-[10px] p-3"
      style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.08)" }}
    >
      <div className="flex items-end gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <label htmlFor={`${idBase}-name`} style={microLabel}>
            {t("cad.params.name")}
          </label>
          <input
            id={`${idBase}-name`}
            type="text"
            value={nameDraft ?? spec.nombre}
            disabled={readOnly}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={error ? true : undefined}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitName();
              } else if (e.key === "Escape") {
                setNameDraft(null);
                setError(null);
              }
            }}
            className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
            style={{ ...monoInput, border: `1px solid ${error ? "var(--error)" : "rgba(255,255,255,0.10)"}` }}
          />
        </div>
        <button
          type="button"
          disabled={readOnly}
          aria-label={t("cad.params.demote")}
          title={t("cad.params.demote")}
          onClick={() => onDemoteParam(spec.nombre)}
          className={iconButtonClass}
          style={{ color: "var(--electric)", background: "rgba(58,160,255,0.08)", border: "1px solid var(--electric)" }}
        >
          <Variable size={16} aria-hidden="true" />
        </button>
      </div>
      {error ? <span style={errorText}>{t(error)}</span> : null}
      <div className="grid gap-2" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={`${idBase}-value`} style={microLabel}>
            {t("cad.params.value")}
            {spec.unidad && spec.unidad !== "-" ? ` [${spec.unidad}]` : ""}
          </label>
          <DraftNumberInput
            id={`${idBase}-value`}
            step="any"
            value={typeof spec.default === "number" ? spec.default : null}
            disabled={readOnly}
            aria-invalid={bad || undefined}
            onCommit={(v) => onParamValueChange(spec.nombre, v)}
            className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
            style={{ ...monoInput, border: `1px solid ${bad ? "var(--error)" : "rgba(255,255,255,0.10)"}` }}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={`${idBase}-min`} style={microLabel}>
            {t("cad.params.min")}
          </label>
          <input
            id={`${idBase}-min`}
            type="number"
            step="any"
            value={spec.min ?? ""}
            disabled={readOnly}
            onChange={(e) => setError(onParamMetaChange(spec.nombre, { min: toNumber(e.target.value) }))}
            className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
            style={monoInput}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={`${idBase}-max`} style={microLabel}>
            {t("cad.params.max")}
          </label>
          <input
            id={`${idBase}-max`}
            type="number"
            step="any"
            value={spec.max ?? ""}
            disabled={readOnly}
            onChange={(e) => setError(onParamMetaChange(spec.nombre, { max: toNumber(e.target.value) }))}
            className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
            style={monoInput}
          />
        </div>
      </div>
      {bad ? <span style={errorText}>{rangeText(t, { min: spec.min, max: spec.max, unit: spec.unidad })}</span> : null}
      <div className="flex items-center gap-3 flex-wrap">
        <label htmlFor={`${idBase}-req`} className="flex items-center gap-2" style={{ ...microLabel, cursor: readOnly ? "default" : "pointer" }}>
          <input
            id={`${idBase}-req`}
            type="checkbox"
            checked={spec.requerido !== false}
            disabled={readOnly}
            onChange={(e) => setError(onParamMetaChange(spec.nombre, { requerido: e.target.checked }))}
            className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
          />
          {t("cad.params.required")}
        </label>
        {noRange ? <Badge tone="warn">{t("cad.params.noRange")}</Badge> : null}
        <span className="flex-1" />
        <span style={{ ...microLabel, textTransform: "none", letterSpacing: 0 }}>{spec.unidad}</span>
      </div>
    </div>
  );
}

// ── Panel ─────────────────────────────────────────────────────────────────────

const sectionStripStyle: CSSProperties = {
  height: "40px",
  padding: "0 16px",
  borderTop: "1px solid rgba(255,255,255,0.08)",
  borderBottom: "1px solid rgba(255,255,255,0.08)",
  background: "rgba(10,14,20,0.35)",
};

export function ParamPanel({
  doc,
  schema,
  selectedStepId,
  readOnly,
  onUpdateStep,
  onPromote,
  onDemote,
  onDemoteParam,
  onParamMetaChange,
  onParamValueChange,
  onParamRename,
  selectorHelper,
  selectorTemplates,
  onEditDrawing,
}: ParamPanelProps) {
  const t = useT();
  const loc = selectedStepId ? findStep(doc.tree, selectedStepId) : null;
  const step = loc?.step ?? null;
  const rows = useMemo(() => stepsSummary(doc, schema), [doc, schema]);
  const row = step ? rows.find((r) => r.step_id === step.step_id) ?? null : null;
  const fields = step ? opFields(schema, step.op) : [];
  const known = step ? fields.length > 0 || row?.category !== null : false;
  const params = useMemo(() => derivedParams(doc, schema), [doc, schema]);

  const fieldProps = (field: CadFieldSpec): FieldProps => ({ t, doc, step: step!, field, readOnly, onUpdateStep });

  return (
    <div className="flex flex-col">
      {/* Cabecera de la operación (09-28): tile de categoría · etiqueta · «paso n · cuerpo · categoría». */}
      <div className="flex items-center gap-2.5 px-4 pb-1 pt-3">
        <CategoryTile category={row?.category ?? null} size={32} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3
            className="truncate"
            style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "14px", fontWeight: 600, color: "var(--ink-primary)", margin: 0 }}
          >
            {step && row ? opLabel(t, row.label_key, row.op) : t("cad.params.noStepTitle")}
          </h3>
          <span className="truncate" style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "11px", color: "var(--ink-dim)" }}>
            {step && row
              ? t("cad.params.stepMeta", { n: row.n, body: row.body, category: row.category ?? row.op })
              : t("cad.params.noStep")}
          </span>
        </div>
        {readOnly && step ? <Badge tone="dim">{t("cad.params.readOnly")}</Badge> : null}
      </div>

      <div className="flex flex-col gap-3.5 px-4 pb-4 pt-2">
        {step && (step.op === "polyline" || step.op === "profile") && onEditDrawing && !readOnly ? (
          <button
            type="button"
            onClick={() => onEditDrawing(step.step_id)}
            className="inline-flex h-8 items-center gap-2 self-start rounded-lg px-3 transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
            style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-primary)", border: "1px solid var(--surface-3)", background: "transparent", cursor: "pointer" }}
          >
            <PenTool size={13} aria-hidden="true" />
            {t("cad.sketch.editDrawing")}
          </button>
        ) : null}
        {!step ? null : !known ? (
          <>
            <Notice tone="info">{t("cad.params.unknownOp", { kind: step.op })}</Notice>
            <dl className="flex flex-col gap-1">
              {Object.entries(step)
                .filter(([k]) => !["op", "step_id", "enabled", "promotions", "note"].includes(k))
                .map(([k, v]) => (
                  <div key={k} className="flex items-baseline gap-2">
                    <dt style={microLabel}>{k}</dt>
                    <dd style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "13px", color: "var(--ink-muted)" }}>
                      {typeof v === "string" ? v : JSON.stringify(v)}
                    </dd>
                  </div>
                ))}
            </dl>
          </>
        ) : fields.length === 0 ? (
          <Notice tone="info">{t("cad.params.noFields")}</Notice>
        ) : (
          <div className="flex flex-col gap-3.5" style={readOnly ? { opacity: 0.55 } : undefined}>
            {step.op === "sweep" ? <SweepPathField t={t} doc={doc} step={step} readOnly={readOnly} onUpdateStep={onUpdateStep} /> : null}
            {fields.map((field) => {
              // CV-3: las referencias se eligen en el visor (`shell/RefSlots`), no se escriben; el
              // selector textual sólo se muestra si el paso lo usa (1.0 o QUO) como detalle avanzado.
              if (field.type === "ref" || field.type === "refs") return null;
              if (field.type === "selector" && Array.isArray(step.refs)) return null;
              // Loft entre bocetos: no hay segundo perfil que describir ni distancia que dar.
              if (step.op === "loft" && step.profile_kind === "sketches" && LOFT_SECOND_PROFILE_FIELDS.has(field.name)) return null;
              if (step.op === "loft" && step.profile_kind !== "sketches" && field.name === "profiles") return null;
              // Barrido: sólo los campos de su trayectoria (boceto, hélice o puntos) y los comunes.
              if (step.op === "sweep" && !sweepFieldVisible(step, field.name)) return null;
              if (step.op === "workplane" && field.name === "plane" && (step.face_ref !== undefined || Array.isArray(step.points_refs) || step.plane === null)) return null;
              if (step.op === "workplane" && field.name === "angle" && !("axis_ref" in step) && typeof step.angle !== "number") return null;
              // Transformaciones y ejes/puntos de referencia: con una referencia no se ven las coordenadas.
              if (!transformFieldVisible(step, field.name)) return null;
              switch (field.type) {
                case "number":
                case "integer":
                  return (
                    <NumberField key={field.name} {...fieldProps(field)} onPromote={onPromote} onDemote={onDemote} />
                  );
                case "choice":
                  return <ChoiceField key={field.name} {...fieldProps(field)} />;
                case "selector": {
                  const mine = selectorHelper.stepId === step.step_id && selectorHelper.field === field.name;
                  const pk = selectorHelper.picking;
                  const pkMine = !!pk && pk.stepId === step.step_id && pk.field === field.name;
                  return (
                    <SelectorInput
                      key={field.name}
                      id={`${step.step_id}-${field.name}`}
                      value={String(step[field.name] ?? "")}
                      onChange={(v) => {
                        onUpdateStep(step.step_id, { [field.name]: v });
                        selectorHelper.onSelectorChange(step.step_id, field.name, v);
                      }}
                      templates={selectorTemplates}
                      count={mine ? selectorHelper.count : null}
                      kind={mine ? selectorHelper.kind : null}
                      error={mine ? selectorHelper.error : null}
                      checking={mine && selectorHelper.checking}
                      disabled={readOnly}
                      picking={
                        pk && !readOnly && pk.canPick(step.step_id)
                          ? {
                              active: pkMine,
                              loading: pkMine && pk.loading,
                              translated: pkMine && pk.translated,
                              notice: pkMine ? pk.notice : null,
                              onToggle: () => pk.onToggle(step.step_id, field.name),
                            }
                          : null
                      }
                    />
                  );
                }
                case "bool":
                  return <BoolField key={field.name} {...fieldProps(field)} />;
                case "vector":
                  return <VectorField key={field.name} {...fieldProps(field)} />;
                case "body_ref":
                  return <BodyRefField key={field.name} {...fieldProps(field)} />;
                case "steps":
                  return <StepsField key={field.name} {...fieldProps(field)} />;
                case "step_ref":
                  return <StepRefField key={field.name} {...fieldProps(field)} />;
                case "points":
                  return <PointsField key={field.name} {...fieldProps(field)} />;
                case "point":
                case "segments":
                  // Contorno con curvas: se edita en el lienzo («Editar dibujo»); aquí sólo el resumen.
                  return (
                    <div key={field.name} className="flex items-baseline gap-2">
                      <span style={microLabel}>{field.name}</span>
                      <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-muted)" }}>
                        {field.type === "point" ? JSON.stringify(step[field.name]) : row?.summary ?? ""}
                      </span>
                    </div>
                  );
                default:
                  return <StringField key={field.name} {...fieldProps(field)} />;
              }
            })}
          </div>
        )}
      </div>

      {/* «Parámetros del generador» (la spec, D-148). */}
      <div className="flex items-center gap-2.5" style={sectionStripStyle}>
        <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "13px", fontWeight: 600, color: "var(--ink-primary)" }}>
          {t("cad.params.generatorTitle")}
        </span>
        {params.length > 0 ? (
          <span
            className="inline-flex items-center rounded-full px-2"
            style={{ height: "20px", fontFamily: "var(--quasar-font-mono)", fontSize: "11px", color: "var(--electric)", background: "rgba(58,160,255,0.14)" }}
          >
            {params.length}
          </span>
        ) : null}
        <span className="flex-1" />
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10.5px", color: "var(--ink-dim)" }}>{t("cad.params.specHint")}</span>
      </div>
      <div className="flex flex-col gap-2 p-3">
        {params.length === 0 ? (
          <Notice tone="info">{t("cad.params.empty")}</Notice>
        ) : (
          <div className="flex flex-col gap-2" style={readOnly ? { opacity: 0.55 } : undefined}>
            {params.map((spec) => (
              <ParamRow
                key={spec.nombre}
                t={t}
                spec={spec}
                readOnly={readOnly}
                onDemoteParam={onDemoteParam}
                onParamMetaChange={onParamMetaChange}
                onParamValueChange={onParamValueChange}
                onParamRename={onParamRename}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default ParamPanel;
