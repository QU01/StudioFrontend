// Modelo puro del formulario de autoría de sistemas (fase 17, 17-11; D-333, D-334, D-335).
//
// Sólo `import type` de `./systemsTypes`: sin React, sin red y sin alias `@/`, para que
// `scripts/check-systems-form.sh` lo compile aislado junto a su arnés.
//
// Regla de preservación (D-334, T-17-39): cada fila guarda la fila original del spec copiado y
// `specFromForm` la reconstruye como `{...original, ...editados}`. Todo lo que el formulario no edita
// (owner, base_cfg y huella de la hoja, rationale, el resto de `source`, regla y unidades de las
// asignaciones, metadatos, QoIs de sistema, hooks, política de márgenes, riesgos…) viaja intacto. Un
// campo editado vacío no añade una clave que el original no tenía, de modo que copiar una baseline y
// volver a serializarla sin tocar nada da el mismo JSON canónico. Cambiar el tipo de hoja descarta
// `base_cfg` y `huella` (son del modelo anterior).
//
// Los valores de los controles son cadenas (también los números) y booleanos. Las cadenas numéricas
// opcionales vacías salen como `null`; los números obligatorios vacíos o no finitos salen como `null`
// para que el servidor los rechace con su propio hallazgo (la validación del cliente es sólo de forma).
//
// `campo` del servidor es texto opaco (docstring de `routers/systems.py`): `locateField` lo lleva a
// un control cuando encaja con los formatos conocidos (índices `requirements.1.source` o ids
// `requirements[REQ-A].parent_id`) y si no devuelve `null`.
//
// Esquema 1.1 (fase 19, SYS-40): necesidades, casos de verificación, decisiones y los campos de gestión
// de un requisito. Un formulario conserva la versión de la spec que carga; los campos y secciones 1.1
// sólo se escriben si no es 1.0. Toda publicación nueva sale en 1.1 (D-394), así que un sistema nuevo
// nace en 1.1 y un borrador guardado se lee siempre como 1.1.

import type { DecisionJson, Finding, NeedJson, SystemDiff, SystemSpecJson, VerificationJson } from "./systemsTypes";

// ── Tipos ────────────────────────────────────────────────────────────────────

/** Paso de la revisión: el último. */
export const REVIEW_STEP = 8 as const;

export type FormStep11 = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export const FORM_STEPS: readonly FormStep11[] = [1, 2, 3, 4, 5, 6, 7, 8];
export type FormSection11 =
  | "general"
  | "tree"
  | "needs"
  | "requirements"
  | "interfaces"
  | "budgets"
  | "verifications"
  | "decisions";

// Alias puente (19-05): AuthoringFrame, AuthoringView y ReviewView todavía declaran los cinco pasos y
// las secciones 1.0. 19-07 (tarea 2) los estrecha a `FormStep11`, `FormSection11` y
// `DiffRowSection11`, y `SECTION_STEP` a `Record<FormSection, FormStep>`, al actualizar esas vistas.
export type FormStep = number;
export type FormSection = string;

/** Paso del stepper de cada sección: General va con el árbol en el paso 1. Se estrecha en 19-07. */
export const SECTION_STEP: Record<string, FormStep11> = {
  general: 1,
  tree: 1,
  needs: 2,
  requirements: 3,
  interfaces: 4,
  budgets: 5,
  verifications: 6,
  decisions: 7,
};

export interface FormRow<T> {
  /** Clave estable de la fila (no es el id del spec, que el usuario puede cambiar). */
  key: string;
  /** Fila original del spec copiado; `null` en filas nuevas. */
  original: Record<string, unknown> | null;
  values: T;
}

export interface TreeValues {
  id: string;
  nombre: string;
  nivel: string;
  parent_id: string;
  trl: string;
  /** `""` sin hoja, `domain_model`, `phy_model` u otro `kind` opaco que se conserva tal cual. */
  leafKind: string;
  /** `ref` («nombre@versión») de un `domain_model` o `model_id` de un `phy_model`. */
  leafRef: string;
}

export interface NeedValues {
  id: string;
  texto: string;
  stakeholder: string;
  rationale: string;
  /** `""` sin estado (cuenta como propuesto). */
  estado: string;
  prioridad: string;
  cita: string;
}

export interface RequirementValues {
  id: string;
  texto: string;
  parent_id: string;
  allocated_to: string[];
  tipo: string;
  /** `""` sin método (sólo en 1.1). */
  metodo: string;
  hasQuantity: boolean;
  qoi: string;
  output_path: string;
  op: string;
  value: string;
  unit: string;
  tol: string;
  cita: string;
  kpp: boolean;
  threshold: string;
  objective: string;
  need_ids: string[];
  estado: string;
  prioridad: string;
  estabilidad: string;
  owner: string;
}

export interface VariableValues {
  nombre: string;
  from_output: string;
  to_input: string;
  unit: string;
  tol: string;
}

export interface InterfaceValues {
  id: string;
  nombre: string;
  descripcion: string;
  from_node: string;
  to_node: string;
  variables: FormRow<VariableValues>[];
}

export interface AllocationValues {
  node_id: string;
  valor: string;
}

export interface BudgetValues {
  id: string;
  parametro: string;
  unit: string;
  total: string;
  contingencia_pct: string;
  asignaciones: FormRow<AllocationValues>[];
}

export interface VerificationValues {
  id: string;
  requirement_ids: string[];
  metodo: string;
  descripcion: string;
  estado: string;
  owner: string;
}

export interface DecisionValues {
  id: string;
  titulo: string;
  texto: string;
  rationale: string;
  estado: string;
  /** `AAAA-MM-DD` o `""`. */
  fecha: string;
  ref_ids: string[];
}

export interface FormOrigin {
  version: string;
  sha256: string;
  publishedAt: string | null;
}

export interface SystemForm {
  /** `name` de la publicación (componente del registro). */
  registryName: string;
  /** `version` de la publicación (semver); editable en la revisión. */
  version: string;
  /** Versión exacta copiada (D-334); `null` en un sistema nuevo. */
  origin: FormOrigin | null;
  /** `sys_schema_version` de la spec; `""` si no la declara (es 1.0). */
  sysSchemaVersion: string;
  general: { nombre: string; descripcion: string };
  tree: FormRow<TreeValues>[];
  needs: FormRow<NeedValues>[];
  requirements: FormRow<RequirementValues>[];
  interfaces: FormRow<InterfaceValues>[];
  budgets: FormRow<BudgetValues>[];
  verifications: FormRow<VerificationValues>[];
  decisions: FormRow<DecisionValues>[];
  /** Claves del spec que el formulario no edita, tal cual venían. */
  specExtras: Record<string, unknown>;
  /** Claves de primer nivel del spec copiado (vacío en un sistema nuevo). */
  specKeys: string[];
}

// ── Utilidades ───────────────────────────────────────────────────────────────

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string {
  return v === null || v === undefined ? "" : String(v);
}

/** Cadena → número finito, `null` si está vacía o no es un número finito. */
function num(s: string): number | null {
  const t = s.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function refOrNull(s: string): string | null {
  return s.trim() === "" ? null : s;
}

/** Versión en la que se publica desde la vista (D-394). */
const PUBLISH_VERSION = "1.1";

function is11(version: string | null | undefined): boolean {
  return (version || "1.0") !== "1.0";
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.map(str) : [];
}

function isEmptyValue(v: unknown): boolean {
  return v === null || v === undefined || v === "" || v === false || (Array.isArray(v) && v.length === 0);
}

/**
 * Escribe `key` en `out` salvo que el valor esté vacío y la fila original exista sin esa clave:
 * así un campo editable que el original no traía no aparece al serializar sin cambios.
 */
function put(out: Obj, key: string, value: unknown, original: Obj | null): void {
  if (original && !(key in original) && isEmptyValue(value)) {
    delete out[key];
    return;
  }
  out[key] = value;
}

/** Como `put`, para un campo con valor por defecto: si el original no lo traía y vale ese, no aparece. */
function putDefault(out: Obj, key: string, value: string, original: Obj | null, byDefault: string): void {
  if (original && !(key in original) && value === byDefault) {
    delete out[key];
    return;
  }
  out[key] = value;
}

function meaningful(v: unknown): boolean {
  if (v === null || v === undefined || v === "") return false;
  if (Array.isArray(v)) return v.length > 0;
  if (isObj(v)) return Object.keys(v).length > 0;
  return true;
}

function extraKeys(o: Obj | null, edited: readonly string[]): string[] {
  if (!o) return [];
  return Object.keys(o).filter((k) => !edited.includes(k) && meaningful(o[k]));
}

let rowCounter = 0;

/** Clave nueva para una fila añadida en el formulario (apta para un id del DOM). */
export function newRowKey(prefix: string): string {
  rowCounter += 1;
  return `${prefix}n${Date.now().toString(36)}${rowCounter}`;
}

const EDITED_SPEC = [
  "sys_schema_version",
  "nombre",
  "descripcion",
  "product_tree",
  "needs",
  "requirements",
  "interfaces",
  "budgets",
  "verifications",
  "decisions",
] as const;
const EDITED_NEED = ["id", "texto", "stakeholder", "rationale", "estado", "prioridad", "source"] as const;
const EDITED_VERIFICATION = ["id", "requirement_ids", "metodo", "descripcion", "estado", "owner"] as const;
const EDITED_DECISION = ["id", "titulo", "texto", "rationale", "estado", "fecha", "ref_ids"] as const;
const EDITED_TREE = ["id", "nombre", "nivel", "parent_id", "trl", "component"] as const;
const EDITED_LEAF = ["kind", "ref", "model_id"] as const;
const EDITED_REQ = [
  "id",
  "texto",
  "parent_id",
  "allocated_to",
  "tipo",
  "metodo",
  "quantity",
  "source",
  "kpp",
  "threshold",
  "objective",
  "need_ids",
  "estado",
  "prioridad",
  "estabilidad",
  "owner",
] as const;
const EDITED_QTY = ["qoi", "output_path", "op", "value", "unit", "tol"] as const;
const EDITED_IF = ["id", "nombre", "descripcion", "from_node", "to_node", "variables"] as const;
const EDITED_VAR = ["nombre", "from_output", "to_input", "unit", "tol"] as const;
const EDITED_BUDGET = ["id", "parametro", "unit", "total", "contingencia_pct", "asignaciones"] as const;
const EDITED_ALLOC = ["node_id", "valor"] as const;

// ── Valores en blanco (filas nuevas) ─────────────────────────────────────────

export function blankTreeValues(): TreeValues {
  return { id: "", nombre: "", nivel: "componente", parent_id: "", trl: "", leafKind: "", leafRef: "" };
}

export function blankNeedValues(): NeedValues {
  return { id: "", texto: "", stakeholder: "", rationale: "", estado: "propuesto", prioridad: "", cita: "" };
}

export function blankRequirementValues(): RequirementValues {
  return {
    id: "",
    texto: "",
    parent_id: "",
    allocated_to: [],
    tipo: "rendimiento",
    metodo: "A",
    hasQuantity: false,
    qoi: "",
    output_path: "",
    op: "<=",
    value: "",
    unit: "",
    tol: "",
    cita: "",
    kpp: false,
    threshold: "",
    objective: "",
    need_ids: [],
    estado: "",
    prioridad: "",
    estabilidad: "",
    owner: "",
  };
}

export function blankVariableValues(): VariableValues {
  return { nombre: "", from_output: "", to_input: "", unit: "", tol: "" };
}

export function blankInterfaceValues(): InterfaceValues {
  return { id: "", nombre: "", descripcion: "", from_node: "", to_node: "", variables: [] };
}

export function blankAllocationValues(): AllocationValues {
  return { node_id: "", valor: "" };
}

export function blankBudgetValues(): BudgetValues {
  return { id: "", parametro: "", unit: "", total: "", contingencia_pct: "", asignaciones: [] };
}

export function blankVerificationValues(): VerificationValues {
  return { id: "", requirement_ids: [], metodo: "A", descripcion: "", estado: "planificada", owner: "" };
}

export function blankDecisionValues(): DecisionValues {
  return { id: "", titulo: "", texto: "", rationale: "", estado: "propuesta", fecha: "", ref_ids: [] };
}

// ── Spec → formulario ────────────────────────────────────────────────────────

export function emptyForm(): SystemForm {
  return {
    registryName: "",
    version: "1.0.0",
    origin: null,
    sysSchemaVersion: PUBLISH_VERSION,
    general: { nombre: "", descripcion: "" },
    tree: [],
    needs: [],
    requirements: [],
    interfaces: [],
    budgets: [],
    verifications: [],
    decisions: [],
    specExtras: {},
    specKeys: [],
  };
}

function treeValues(o: Obj): TreeValues {
  const leaf = isObj(o.component) ? o.component : null;
  const kind = leaf ? str(leaf.kind) : "";
  const ref = !leaf ? "" : kind === "domain_model" ? str(leaf.ref) : kind === "phy_model" ? str(leaf.model_id) : "";
  return {
    id: str(o.id),
    nombre: str(o.nombre),
    nivel: str(o.nivel),
    parent_id: str(o.parent_id),
    trl: str(o.trl),
    leafKind: kind,
    leafRef: ref,
  };
}

function requirementValues(o: Obj): RequirementValues {
  const q = isObj(o.quantity) ? o.quantity : null;
  const src = isObj(o.source) ? o.source : null;
  return {
    id: str(o.id),
    texto: str(o.texto),
    parent_id: str(o.parent_id),
    allocated_to: strings(o.allocated_to),
    tipo: str(o.tipo),
    metodo: str(o.metodo),
    hasQuantity: q !== null,
    qoi: q ? str(q.qoi) : "",
    output_path: q ? str(q.output_path) : "",
    op: q ? str(q.op) : "<=",
    value: q ? str(q.value) : "",
    unit: q ? str(q.unit) : "",
    tol: q ? str(q.tol) : "",
    cita: src ? str(src.cita) : "",
    kpp: o.kpp === true,
    threshold: str(o.threshold),
    objective: str(o.objective),
    need_ids: strings(o.need_ids),
    estado: str(o.estado),
    prioridad: str(o.prioridad),
    estabilidad: str(o.estabilidad),
    owner: str(o.owner),
  };
}

function needValues(o: Obj): NeedValues {
  const n = o as Partial<NeedJson>;
  return {
    id: str(n.id),
    texto: str(n.texto),
    stakeholder: str(n.stakeholder),
    rationale: str(n.rationale),
    estado: str(n.estado),
    prioridad: str(n.prioridad),
    cita: isObj(n.source) ? str(n.source.cita) : "",
  };
}

function verificationValues(o: Obj): VerificationValues {
  const v = o as Partial<VerificationJson>;
  return {
    id: str(v.id),
    requirement_ids: strings(v.requirement_ids),
    metodo: str(v.metodo),
    descripcion: str(v.descripcion),
    estado: "estado" in o ? str(v.estado) : "planificada",
    owner: str(v.owner),
  };
}

function decisionValues(o: Obj): DecisionValues {
  const d = o as Partial<DecisionJson>;
  return {
    id: str(d.id),
    titulo: str(d.titulo),
    texto: str(d.texto),
    rationale: str(d.rationale),
    estado: "estado" in o ? str(d.estado) : "propuesta",
    fecha: str(d.fecha),
    ref_ids: strings(d.ref_ids),
  };
}

function needRows(list: unknown): FormRow<NeedValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `n${i}`, original: o, values: needValues(o) }));
}

function verificationRows(list: unknown): FormRow<VerificationValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `v${i}`, original: o, values: verificationValues(o) }));
}

function decisionRows(list: unknown): FormRow<DecisionValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `d${i}`, original: o, values: decisionValues(o) }));
}

function rowsOf(list: unknown): Obj[] {
  return Array.isArray(list) ? list.filter(isObj) : [];
}

/**
 * Formulario precargado con una versión publicada (D-334). `origin` guarda la referencia exacta
 * (versión, sha256 y fecha) contra la que la revisión pedirá el diff.
 */
export function formFromSpec(
  spec: SystemSpecJson,
  origin: FormOrigin | null,
  registryName: string,
  version: string,
): SystemForm {
  const s = spec as Obj;
  const specExtras: Obj = {};
  for (const k of Object.keys(s)) {
    if (!(EDITED_SPEC as readonly string[]).includes(k)) specExtras[k] = s[k];
  }
  return {
    registryName,
    version,
    origin,
    sysSchemaVersion: str(s.sys_schema_version),
    general: { nombre: str(s.nombre), descripcion: str(s.descripcion) },
    tree: rowsOf(s.product_tree).map((o, i) => ({ key: `t${i}`, original: o, values: treeValues(o) })),
    needs: needRows(s.needs),
    requirements: rowsOf(s.requirements).map((o, i) => ({ key: `r${i}`, original: o, values: requirementValues(o) })),
    interfaces: rowsOf(s.interfaces).map((o, i) => ({
      key: `i${i}`,
      original: o,
      values: {
        id: str(o.id),
        nombre: str(o.nombre),
        descripcion: str(o.descripcion),
        from_node: str(o.from_node),
        to_node: str(o.to_node),
        variables: rowsOf(o.variables).map((v, j) => ({
          key: `i${i}v${j}`,
          original: v,
          values: {
            nombre: str(v.nombre),
            from_output: str(v.from_output),
            to_input: str(v.to_input),
            unit: str(v.unit),
            tol: str(v.tol),
          },
        })),
      },
    })),
    budgets: rowsOf(s.budgets).map((o, i) => ({
      key: `b${i}`,
      original: o,
      values: {
        id: str(o.id),
        parametro: str(o.parametro),
        unit: str(o.unit),
        total: str(o.total),
        contingencia_pct: str(o.contingencia_pct),
        asignaciones: rowsOf(o.asignaciones).map((a, j) => ({
          key: `b${i}a${j}`,
          original: a,
          values: { node_id: str(a.node_id), valor: str(a.valor) },
        })),
      },
    })),
    verifications: verificationRows(s.verifications),
    decisions: decisionRows(s.decisions),
    specExtras,
    specKeys: Object.keys(s),
  };
}

// ── Formulario → spec ────────────────────────────────────────────────────────

/**
 * ¿La hoja original sigue siendo la misma que la del formulario (mismo tipo y misma referencia)?
 * Los campos que dependen del modelo (`base_cfg`, `huella`…) sólo valen para esa referencia: si
 * cambia `ref` o `model_id`, conservarlos haría correr el modelo nuevo con la configuración del
 * anterior (CR-01).
 */
function sameLeaf(prev: Obj, kind: string, leafRef: string): boolean {
  if (prev.kind !== kind) return false;
  if (kind === "domain_model") return prev.ref === leafRef;
  if (kind === "phy_model") return prev.model_id === leafRef;
  return true; // `kind` opaco: el formulario no edita su referencia.
}

/** Hoja según el tipo elegido; misma hoja que la original (tipo y referencia) → conserva sus otros campos. */
function leafOut(v: TreeValues, o: Obj | null): unknown {
  const kind = v.leafKind.trim();
  if (kind === "") return null;
  const prev = o && isObj(o.component) ? o.component : null;
  if (prev && sameLeaf(prev, kind, v.leafRef)) {
    return prev; // misma referencia (o `kind` opaco que este formulario no sabe editar): intacta.
  }
  if (kind === "domain_model") return { kind, ref: v.leafRef };
  if (kind === "phy_model") return { kind, model_id: v.leafRef };
  return { kind };
}

function treeOut(row: FormRow<TreeValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  put(out, "nivel", v.nivel, o);
  put(out, "parent_id", refOrNull(v.parent_id), o);
  put(out, "trl", num(v.trl), o);
  put(out, "component", leafOut(v, o), o);
  return out;
}

function needOut(row: FormRow<NeedValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "texto", v.texto, o);
  put(out, "stakeholder", v.stakeholder, o);
  put(out, "rationale", v.rationale, o);
  put(out, "estado", refOrNull(v.estado), o);
  put(out, "prioridad", refOrNull(v.prioridad), o);
  // `source` es opcional, pero si existe tiene que decir algo: una cita borrada sin nada más la quita.
  const srcBase = o && isObj(o.source) ? o.source : null;
  const s: Obj = { ...(srcBase ?? {}) };
  put(s, "cita", v.cita, srcBase);
  const keep = srcBase !== null && v.cita === str(srcBase.cita);
  put(out, "source", keep ? srcBase : Object.values(s).some(meaningful) ? s : null, o);
  return out;
}

function requirementOut(row: FormRow<RequirementValues>, schema11: boolean): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "texto", v.texto, o);
  put(out, "parent_id", refOrNull(v.parent_id), o);
  put(out, "allocated_to", [...v.allocated_to], o);
  put(out, "tipo", v.tipo, o);
  put(out, "metodo", schema11 ? refOrNull(v.metodo) : v.metodo, o);
  if (v.hasQuantity) {
    const base = o && isObj(o.quantity) ? o.quantity : null;
    const q: Obj = { ...(base ?? {}) };
    put(q, "qoi", refOrNull(v.qoi), base);
    put(q, "output_path", refOrNull(v.output_path), base);
    q.op = v.op;
    q.value = num(v.value);
    q.unit = v.unit;
    put(q, "tol", num(v.tol), base);
    out.quantity = q;
  } else {
    put(out, "quantity", null, o);
  }
  const srcBase = o && isObj(o.source) ? o.source : null;
  if (!srcBase && o && "source" in o && v.cita === "") {
    // `source` original no era un objeto (p. ej. null) y no se ha escrito cita: se deja igual.
  } else {
    const s: Obj = { ...(srcBase ?? {}) };
    put(s, "cita", v.cita, srcBase);
    out.source = s;
  }
  put(out, "kpp", v.kpp, o);
  put(out, "threshold", num(v.threshold), o);
  put(out, "objective", num(v.objective), o);
  if (schema11) {
    put(out, "need_ids", [...v.need_ids], o);
    put(out, "estado", refOrNull(v.estado), o);
    put(out, "prioridad", refOrNull(v.prioridad), o);
    put(out, "estabilidad", refOrNull(v.estabilidad), o);
    put(out, "owner", v.owner === "" ? null : v.owner, o);
  }
  return out;
}

function verificationOut(row: FormRow<VerificationValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "requirement_ids", [...v.requirement_ids], o);
  put(out, "metodo", v.metodo, o);
  put(out, "descripcion", v.descripcion, o);
  putDefault(out, "estado", v.estado, o, "planificada");
  put(out, "owner", v.owner === "" ? null : v.owner, o);
  return out;
}

function decisionOut(row: FormRow<DecisionValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "titulo", v.titulo, o);
  put(out, "texto", v.texto, o);
  put(out, "rationale", v.rationale, o);
  putDefault(out, "estado", v.estado, o, "propuesta");
  put(out, "fecha", refOrNull(v.fecha), o);
  put(out, "ref_ids", [...v.ref_ids], o);
  return out;
}

function interfaceOut(row: FormRow<InterfaceValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  put(out, "descripcion", v.descripcion, o);
  put(out, "from_node", v.from_node, o);
  put(out, "to_node", v.to_node, o);
  out.variables = v.variables.map((vr) => {
    const vo = vr.original;
    const x: Obj = { ...(vo ?? {}) };
    put(x, "nombre", vr.values.nombre, vo);
    put(x, "from_output", vr.values.from_output, vo);
    put(x, "to_input", vr.values.to_input, vo);
    put(x, "unit", vr.values.unit, vo);
    put(x, "tol", num(vr.values.tol), vo);
    return x;
  });
  return out;
}

function budgetOut(row: FormRow<BudgetValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "parametro", v.parametro, o);
  put(out, "unit", v.unit, o);
  out.total = num(v.total);
  // `contingencia_pct` no admite null en el esquema (por defecto 0): vacía se omite.
  if (v.contingencia_pct.trim() === "") delete out.contingencia_pct;
  else out.contingencia_pct = num(v.contingencia_pct);
  out.asignaciones = v.asignaciones.map((ar) => {
    const ao = ar.original;
    const x: Obj = { ...(ao ?? {}) };
    put(x, "node_id", ar.values.node_id, ao);
    x.valor = num(ar.values.valor);
    return x;
  });
  return out;
}

/** Spec para `/validate` y `/publish`: filas originales + campos editados (regla de preservación). */
export function specFromForm(form: SystemForm): SystemSpecJson {
  const keys: Obj | null = form.specKeys.length > 0 ? Object.fromEntries(form.specKeys.map((k) => [k, true])) : null;
  const schema11 = is11(form.sysSchemaVersion);
  const out: Obj = { ...form.specExtras };
  put(out, "sys_schema_version", form.sysSchemaVersion, keys);
  put(out, "nombre", form.general.nombre, keys);
  put(out, "descripcion", form.general.descripcion, keys);
  put(out, "product_tree", form.tree.map(treeOut), keys);
  put(out, "needs", form.needs.map(needOut), keys);
  put(out, "requirements", form.requirements.map((r) => requirementOut(r, schema11)), keys);
  put(out, "interfaces", form.interfaces.map(interfaceOut), keys);
  put(out, "budgets", form.budgets.map(budgetOut), keys);
  put(out, "verifications", form.verifications.map(verificationOut), keys);
  put(out, "decisions", form.decisions.map(decisionOut), keys);
  return out as SystemSpecJson;
}

// ── Campos que se conservan sin editar ───────────────────────────────────────

export interface PreservedFields {
  spec: string[];
  tree: Record<string, string[]>;
  needs: Record<string, string[]>;
  requirements: Record<string, string[]>;
  interfaces: Record<string, string[]>;
  budgets: Record<string, string[]>;
  verifications: Record<string, string[]>;
  decisions: Record<string, string[]>;
}

/**
 * Claves con contenido del original que el formulario no edita (rutas con punto), para el bloque
 * plegado «Campos que se conservan sin editar (N)». Sólo filas con lista no vacía.
 */
export function preservedFields(form: SystemForm): PreservedFields {
  const res: PreservedFields = {
    spec: [],
    tree: {},
    needs: {},
    requirements: {},
    interfaces: {},
    budgets: {},
    verifications: {},
    decisions: {},
  };
  const setRow = (bucket: Record<string, string[]>, key: string, list: string[]) => {
    if (list.length > 0) bucket[key] = list;
  };
  if (form.specKeys.length > 0) {
    res.spec = Object.keys(form.specExtras).filter((k) => form.specKeys.includes(k) && meaningful(form.specExtras[k]));
  }
  for (const row of form.tree) {
    const o = row.original;
    const list = extraKeys(o, EDITED_TREE);
    const leaf = o && isObj(o.component) ? o.component : null;
    if (leaf && sameLeaf(leaf, row.values.leafKind.trim(), row.values.leafRef)) {
      list.push(...extraKeys(leaf, EDITED_LEAF).map((k) => `component.${k}`));
    }
    setRow(res.tree, row.key, list);
  }
  for (const row of form.needs) {
    const o = row.original;
    const list = extraKeys(o, EDITED_NEED);
    if (o && isObj(o.source)) list.push(...extraKeys(o.source, ["cita"]).map((k) => `source.${k}`));
    setRow(res.needs, row.key, list);
  }
  for (const row of form.requirements) {
    const o = row.original;
    const list = extraKeys(o, EDITED_REQ);
    if (o && isObj(o.source)) list.push(...extraKeys(o.source, ["cita"]).map((k) => `source.${k}`));
    if (row.values.hasQuantity && o && isObj(o.quantity)) {
      list.push(...extraKeys(o.quantity, EDITED_QTY).map((k) => `quantity.${k}`));
    }
    setRow(res.requirements, row.key, list);
  }
  for (const row of form.interfaces) {
    const list = extraKeys(row.original, EDITED_IF);
    for (const vr of row.values.variables) {
      list.push(...extraKeys(vr.original, EDITED_VAR).map((k) => `variables[${vr.values.nombre}].${k}`));
    }
    setRow(res.interfaces, row.key, list);
  }
  for (const row of form.budgets) {
    const list = extraKeys(row.original, EDITED_BUDGET);
    for (const ar of row.values.asignaciones) {
      list.push(...extraKeys(ar.original, EDITED_ALLOC).map((k) => `asignaciones[${ar.values.node_id}].${k}`));
    }
    setRow(res.budgets, row.key, list);
  }
  for (const row of form.verifications) setRow(res.verifications, row.key, extraKeys(row.original, EDITED_VERIFICATION));
  for (const row of form.decisions) setRow(res.decisions, row.key, extraKeys(row.original, EDITED_DECISION));
  return res;
}

// ── Errores de forma en el cliente ───────────────────────────────────────────

export type ShapeError = "required" | "number" | "date";

/** Fecha de una decisión, como la pide el esquema (`fecha` de `Decision`). */
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Id del DOM de un control del formulario: `sys-f-{section}-{rowKey}-{field}`. */
export function fieldDomId(section: FormSection, rowKey: string, field: string): string {
  return `sys-f-${section}-${rowKey}-${field}`;
}

/** Clave de fila de los campos generales (nombre de registro, nombre, descripción y versión). */
export const GENERAL_ROW = "main";

/**
 * Obligatorios vacíos, números no finitos y fechas sin formato (§S2: la validación del cliente se
 * limita a la forma). Indexado por `fieldDomId`, en el orden de los pasos. La cantidad de un requisito sólo se mira si `hasQuantity`.
 */
export function shapeErrors(form: SystemForm): Record<string, ShapeError> {
  const errs: Record<string, ShapeError> = {};
  const req = (section: FormSection, rowKey: string, field: string, value: string) => {
    if (value.trim() === "") errs[fieldDomId(section, rowKey, field)] = "required";
  };
  const numeric = (section: FormSection, rowKey: string, field: string, value: string, required: boolean) => {
    const id = fieldDomId(section, rowKey, field);
    if (value.trim() === "") {
      if (required) errs[id] = "required";
    } else if (num(value) === null) {
      errs[id] = "number";
    }
  };
  req("general", GENERAL_ROW, "registryName", form.registryName);
  req("general", GENERAL_ROW, "nombre", form.general.nombre);
  req("general", GENERAL_ROW, "version", form.version);
  for (const { key, values: v } of form.tree) {
    req("tree", key, "id", v.id);
    req("tree", key, "nombre", v.nombre);
    req("tree", key, "nivel", v.nivel);
    numeric("tree", key, "trl", v.trl, false);
    if (v.leafKind === "domain_model" || v.leafKind === "phy_model") req("tree", key, "leafRef", v.leafRef);
  }
  for (const { key, values: v } of form.needs) {
    req("needs", key, "id", v.id);
    req("needs", key, "texto", v.texto);
    req("needs", key, "stakeholder", v.stakeholder);
  }
  for (const { key, values: v } of form.requirements) {
    req("requirements", key, "id", v.id);
    req("requirements", key, "texto", v.texto);
    req("requirements", key, "tipo", v.tipo);
    req("requirements", key, "cita", v.cita);
    numeric("requirements", key, "threshold", v.threshold, false);
    numeric("requirements", key, "objective", v.objective, false);
    if (v.hasQuantity) {
      if (v.qoi.trim() === "" && v.output_path.trim() === "") req("requirements", key, "qoi", "");
      req("requirements", key, "op", v.op);
      numeric("requirements", key, "value", v.value, true);
      req("requirements", key, "unit", v.unit);
      numeric("requirements", key, "tol", v.tol, false);
    }
  }
  for (const { key, values: v } of form.interfaces) {
    req("interfaces", key, "id", v.id);
    req("interfaces", key, "from_node", v.from_node);
    req("interfaces", key, "to_node", v.to_node);
    // El esquema exige al menos una variable por interfaz (17-12): se marca en el botón «Añadir variable».
    if (v.variables.length === 0) errs[fieldDomId("interfaces", key, "variables")] = "required";
    for (const { key: vk, values: x } of v.variables) {
      req("interfaces", vk, "nombre", x.nombre);
      req("interfaces", vk, "from_output", x.from_output);
      req("interfaces", vk, "to_input", x.to_input);
      req("interfaces", vk, "unit", x.unit);
      numeric("interfaces", vk, "tol", x.tol, false);
    }
  }
  for (const { key, values: v } of form.budgets) {
    req("budgets", key, "id", v.id);
    req("budgets", key, "parametro", v.parametro);
    req("budgets", key, "unit", v.unit);
    numeric("budgets", key, "total", v.total, true);
    numeric("budgets", key, "contingencia_pct", v.contingencia_pct, false);
    for (const { key: ak, values: a } of v.asignaciones) {
      req("budgets", ak, "node_id", a.node_id);
      numeric("budgets", ak, "valor", a.valor, true);
    }
  }
  for (const { key, values: v } of form.verifications) {
    req("verifications", key, "id", v.id);
    req("verifications", key, "metodo", v.metodo);
  }
  for (const { key, values: v } of form.decisions) {
    req("decisions", key, "id", v.id);
    req("decisions", key, "titulo", v.titulo);
    req("decisions", key, "texto", v.texto);
    if (v.fecha.trim() !== "" && !DATE_RE.test(v.fecha)) errs[fieldDomId("decisions", key, "fecha")] = "date";
  }
  return errs;
}

// ── Localizar un hallazgo del servidor ───────────────────────────────────────

export interface FieldLocation {
  step: FormStep;
  section: FormSection;
  /** Fila de la sección (interfaz o presupuesto si el campo es de una variable o asignación). */
  rowKey: string | null;
  /** Variable de interfaz o asignación de presupuesto, si el campo es de una de ellas. */
  subRowKey: string | null;
  /** Campo del formulario (nombre de `*Values`), `null` si sólo se localiza la fila. */
  field: string | null;
  /** Control al que llevar el foco. */
  domId: string | null;
  /** Ruta legible sin la sección («REQ-A › parent_id»); la UI antepone el nombre de la sección. */
  label: string;
}

const SECTION_OF: Record<string, Exclude<FormSection11, "general">> = {
  product_tree: "tree",
  needs: "needs",
  requirements: "requirements",
  interfaces: "interfaces",
  budgets: "budgets",
  verifications: "verifications",
  decisions: "decisions",
};

/** `.N` o `[ID]` al principio de `rest`, y lo que queda detrás. */
function takeSelector(rest: string): { index: number | null; id: string | null; tail: string } | null {
  const m = /^(?:\.(\d+)|\[([^\]]+)\])(?:\.(.*))?$/.exec(rest);
  if (!m) return null;
  return { index: m[1] !== undefined ? Number(m[1]) : null, id: m[2] ?? null, tail: m[3] ?? "" };
}

function pick<T extends { values: object }>(
  rows: T[],
  sel: { index: number | null; id: string | null },
  idOf: (r: T) => string,
): T | null {
  if (sel.index !== null) return rows[sel.index] ?? null;
  return rows.find((r) => idOf(r) === sel.id) ?? null;
}

function mapTreeField(tail: string): string | null {
  if (tail === "component.ref" || tail === "component.model_id") return "leafRef";
  if (tail === "component" || tail.startsWith("component.")) return "leafKind";
  const head = tail.split(".")[0];
  return ["id", "nombre", "nivel", "parent_id", "trl"].includes(head) ? head : null;
}

function mapRequirementField(tail: string): string | null {
  const [head, sub] = tail.split(".");
  if (head === "source") return "cita";
  if (head === "allocated_to") return "allocated_to";
  if (head === "quantity") {
    if (sub && (EDITED_QTY as readonly string[]).includes(sub)) return sub;
    return "hasQuantity";
  }
  return (EDITED_REQ as readonly string[]).includes(head) ? head : null;
}

function mapNeedField(tail: string): string | null {
  const head = tail.split(".")[0];
  if (head === "source") return "cita";
  return (EDITED_NEED as readonly string[]).includes(head) ? head : null;
}

/**
 * Lleva un `campo` del servidor a su control (D-335): `name`/`nombre`/`descripcion` → paso 1,
 * `version` → revisión, filas por índice (orden del formulario) o por id actual, y variables o
 * asignaciones por índice o por nombre/nodo. Lo que no encaja devuelve `null`.
 */
export function locateField(campo: string, form: SystemForm): FieldLocation | null {
  let c = campo.trim();
  if (c.startsWith("spec.")) c = c.slice(5);
  const general = (field: string, step: FormStep = 1): FieldLocation => ({
    step,
    section: "general",
    rowKey: GENERAL_ROW,
    subRowKey: null,
    field,
    domId: fieldDomId("general", GENERAL_ROW, field),
    label: field === "registryName" ? "name" : field,
  });
  if (c === "name") return general("registryName");
  if (c === "nombre") return general("nombre");
  if (c === "descripcion") return general("descripcion");
  if (c === "version") return general("version", REVIEW_STEP);

  const m = /^(product_tree|needs|requirements|interfaces|budgets|verifications|decisions)(.*)$/.exec(c);
  if (!m) return null;
  const section = SECTION_OF[m[1]];
  const sel = takeSelector(m[2]);
  if (!sel) return null;
  const step = SECTION_STEP[section];
  const loc = (rowKey: string, rowId: string, field: string | null, sub?: { key: string; id: string }): FieldLocation => {
    const target = sub ? sub.key : rowKey;
    const domField = field ?? (sub ? (section === "interfaces" ? "nombre" : "node_id") : "id");
    return {
      step,
      section,
      rowKey,
      subRowKey: sub ? sub.key : null,
      field,
      domId: fieldDomId(section, target, domField),
      label: [rowId, sub?.id, field].filter((p): p is string => !!p).join(" › "),
    };
  };

  if (section === "tree") {
    const row = pick(form.tree, sel, (r) => r.values.id);
    return row ? loc(row.key, row.values.id, mapTreeField(sel.tail)) : null;
  }
  if (section === "needs") {
    const row = pick(form.needs, sel, (r) => r.values.id);
    return row ? loc(row.key, row.values.id, mapNeedField(sel.tail)) : null;
  }
  if (section === "requirements") {
    const row = pick(form.requirements, sel, (r) => r.values.id);
    return row ? loc(row.key, row.values.id, mapRequirementField(sel.tail)) : null;
  }
  if (section === "verifications" || section === "decisions") {
    const [rows, edited] =
      section === "verifications"
        ? [form.verifications as FormRow<{ id: string }>[], EDITED_VERIFICATION as readonly string[]]
        : [form.decisions as FormRow<{ id: string }>[], EDITED_DECISION as readonly string[]];
    const row = pick(rows, sel, (r) => r.values.id);
    const head = sel.tail.split(".")[0];
    return row ? loc(row.key, row.values.id, edited.includes(head) ? head : null) : null;
  }
  if (section === "interfaces") {
    const row = pick(form.interfaces, sel, (r) => r.values.id);
    if (!row) return null;
    if (sel.tail.startsWith("variables")) {
      const vs = takeSelector(sel.tail.slice("variables".length));
      if (!vs) return loc(row.key, row.values.id, null);
      const vr = pick(row.values.variables, vs, (r) => r.values.nombre);
      if (!vr) return null;
      const head = vs.tail.split(".")[0];
      const field = (EDITED_VAR as readonly string[]).includes(head) ? head : null;
      return loc(row.key, row.values.id, field, { key: vr.key, id: vr.values.nombre });
    }
    const head = sel.tail.split(".")[0];
    return loc(row.key, row.values.id, ["id", "nombre", "descripcion", "from_node", "to_node"].includes(head) ? head : null);
  }
  const row = pick(form.budgets, sel, (r) => r.values.id);
  if (!row) return null;
  if (sel.tail.startsWith("asignaciones")) {
    const as = takeSelector(sel.tail.slice("asignaciones".length));
    if (!as) return loc(row.key, row.values.id, null);
    const ar = pick(row.values.asignaciones, as, (r) => r.values.node_id);
    if (!ar) return null;
    const head = as.tail.split(".")[0];
    const field = (EDITED_ALLOC as readonly string[]).includes(head) ? head : null;
    return loc(row.key, row.values.id, field, { key: ar.key, id: ar.values.node_id });
  }
  const head = sel.tail.split(".")[0];
  return loc(row.key, row.values.id, ["id", "parametro", "unit", "total", "contingencia_pct"].includes(head) ? head : null);
}

// ── Borrador en curso (localStorage, sin secretos; T-17-41) ──────────────────

const DRAFT_PREFIX = "quasar.systems.draft.v1";

/** Clave del borrador por sistema y versión de origen (`__new__` / `scratch` si no hay). */
export function draftKey(registryName: string | null, originVersion: string | null): string {
  return `${DRAFT_PREFIX}:${registryName || "__new__"}:${originVersion || "scratch"}`;
}

/**
 * Clave del borrador de un formulario: un sistema nuevo se guarda como `__new__:scratch` (su nombre
 * de registro todavía puede cambiar); una copia, por nombre y versión de origen.
 */
export function formDraftKey(form: SystemForm): string {
  return form.origin ? draftKey(form.registryName, form.origin.version) : draftKey(null, null);
}

export function serializeDraft(form: SystemForm): string {
  return JSON.stringify({ schema: 2, form });
}

/**
 * Formulario de un borrador `schema: 1` (anterior a la 1.1) con la forma del 2. Nada se pierde: en una
 * copia de una baseline 1.1 las tres secciones y la versión iban en `specExtras`, y de ahí salen las
 * filas; los campos 1.1 de un requisito los pone `draftRows` desde su fila original.
 */
function draftV1toV2(f: Obj): Obj {
  if (!isObj(f.specExtras)) return f;
  const { sys_schema_version, needs, verifications, decisions, ...specExtras } = f.specExtras;
  return {
    ...f,
    specExtras,
    sysSchemaVersion: str(sys_schema_version),
    needs: needRows(needs),
    verifications: verificationRows(verifications),
    decisions: decisionRows(decisions),
  };
}

function isStrings(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === "string");
}

/**
 * Filas de una lista del borrador, o `null` si alguna no tiene forma de fila. Los valores que falten
 * salen de la fila original (o en blanco si es nueva); uno de otro tipo descarta el borrador.
 * `nested` lee las subfilas de los campos que las tienen.
 */
function draftRows<T extends object>(
  list: unknown,
  blank: () => T,
  fromOriginal?: (o: Obj) => T,
  nested: Record<string, (list: unknown) => unknown[] | null> = {},
): FormRow<T>[] | null {
  if (!Array.isArray(list)) return null;
  const out: FormRow<T>[] = [];
  for (const row of list) {
    if (!isObj(row) || typeof row.key !== "string" || !isObj(row.values)) return null;
    const original = row.original;
    if (original !== null && !isObj(original)) return null;
    const base = (original && fromOriginal ? fromOriginal(original) : blank()) as Obj;
    const values: Obj = { ...base, ...row.values };
    for (const k of Object.keys(base)) {
      if (k in nested) {
        const sub = nested[k](values[k]);
        if (!sub) return null;
        values[k] = sub;
      } else if (Array.isArray(base[k]) ? !isStrings(values[k]) : typeof values[k] !== typeof base[k]) {
        return null;
      }
    }
    out.push({ key: row.key, original, values: values as T });
  }
  return out;
}

/**
 * Borrador guardado, o `null` si no es JSON, es de otro `schema` o no tiene forma de formulario
 * (T-19-16). Un `schema: 1` se migra al leerlo. Un borrador es siempre de una versión por publicar, así
 * que uno 1.0 sale en 1.1: la conversión no inventa contenido (D-394).
 */
export function parseDraft(text: string): SystemForm | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(data) || (data.schema !== 1 && data.schema !== 2) || !isObj(data.form)) return null;
  const f = data.schema === 1 ? draftV1toV2(data.form) : data.form;
  const { registryName, version, sysSchemaVersion, general, origin, specExtras, specKeys } = f;
  if (typeof registryName !== "string" || typeof version !== "string" || typeof sysSchemaVersion !== "string") return null;
  if (!isObj(general) || typeof general.nombre !== "string" || typeof general.descripcion !== "string") return null;
  if (!isObj(specExtras) || !isStrings(specKeys)) return null;
  if (origin !== null) {
    if (!isObj(origin) || typeof origin.version !== "string" || typeof origin.sha256 !== "string") return null;
    if (origin.publishedAt !== null && typeof origin.publishedAt !== "string") return null;
  }
  const tree = draftRows(f.tree, blankTreeValues);
  const needs = draftRows(f.needs, blankNeedValues, needValues);
  const requirements = draftRows(f.requirements, blankRequirementValues, requirementValues);
  const interfaces = draftRows(f.interfaces, blankInterfaceValues, undefined, {
    variables: (l) => draftRows(l, blankVariableValues),
  });
  const budgets = draftRows(f.budgets, blankBudgetValues, undefined, {
    asignaciones: (l) => draftRows(l, blankAllocationValues),
  });
  const verifications = draftRows(f.verifications, blankVerificationValues, verificationValues);
  const decisions = draftRows(f.decisions, blankDecisionValues, decisionValues);
  if (!tree || !needs || !requirements || !interfaces || !budgets || !verifications || !decisions) return null;
  return {
    registryName,
    version,
    origin: origin as FormOrigin | null,
    sysSchemaVersion: is11(sysSchemaVersion) ? sysSchemaVersion : PUBLISH_VERSION,
    general: { nombre: general.nombre, descripcion: general.descripcion },
    tree,
    needs,
    requirements,
    interfaces,
    budgets,
    verifications,
    decisions,
    specExtras,
    specKeys,
  };
}

// ── Hallazgos por paso ───────────────────────────────────────────────────────

export type StepCounts = Record<FormStep, { errors: number; warnings: number }>;

/** Recuento de errores y avisos por paso; lo que no se localiza cuenta en la revisión. */
export function findingsByStep(findings: { errors: Finding[]; warnings: Finding[] }, form: SystemForm): StepCounts {
  const res = Object.fromEntries(FORM_STEPS.map((s) => [s, { errors: 0, warnings: 0 }])) as StepCounts;
  for (const f of findings.errors) res[locateField(f.campo, form)?.step ?? REVIEW_STEP].errors += 1;
  for (const f of findings.warnings) res[locateField(f.campo, form)?.step ?? REVIEW_STEP].warnings += 1;
  return res;
}

// ── Diff por sección ─────────────────────────────────────────────────────────

export type DiffRowSection11 = FormSection11 | "risks" | "qois_sistema";
/** Alias puente hasta que 19-07 (tarea 2) lo estreche a `DiffRowSection11`. */
export type DiffRowSection = string;

export interface DiffChangeRow {
  campo: string;
  antes: unknown;
  despues: unknown;
  unidad: string | null;
}

export interface DiffSectionRows {
  section: DiffRowSection;
  added: { id: string; text: string }[];
  modified: { id: string; text: string; changes: DiffChangeRow[] }[];
  removed: { id: string; text: string }[];
}

/** Secciones que sólo existen en 1.1: con las dos specs en 1.0 salen si traen cambios. */
const SECTIONS_11: readonly string[] = ["needs", "verifications", "decisions"];

const DIFF_SECTIONS: { section: DiffRowSection11; key: string }[] = [
  { section: "tree", key: "product_tree" },
  { section: "needs", key: "needs" },
  { section: "requirements", key: "requirements" },
  { section: "interfaces", key: "interfaces" },
  { section: "budgets", key: "budgets" },
  { section: "verifications", key: "verifications" },
  { section: "decisions", key: "decisions" },
  { section: "risks", key: "risks" },
  { section: "qois_sistema", key: "qois_sistema" },
];

function rowText(spec: SystemSpecJson | null, key: string, id: string): string {
  const rows = rowsOf(spec ? (spec as Obj)[key] : null);
  const row = rows.find((r) => r.id === id) ?? rows.find((r) => r.nombre === id);
  if (!row) return "";
  // `titulo` va antes que `texto`: una decisión tiene los dos.
  for (const k of ["nombre", "titulo", "texto", "parametro", "descripcion"]) {
    if (typeof row[k] === "string" && row[k] !== "") return row[k] as string;
  }
  return "";
}

/**
 * Filas del diff del servidor por sección con el texto de cada fila (`nombre`, `titulo`, `texto` o
 * `parametro`): añadidas y modificadas desde el borrador, eliminadas desde la base. Siempre las
 * secciones editables en el orden de los pasos (General con los cambios de nombre, descripción o
 * versión de esquema), las de la 1.1 si alguna de las dos specs lo es; riesgos y QoIs de sistema sólo
 * si el servidor trae cambios en ellos.
 */
export function diffRowsBySection(
  diff: SystemDiff,
  baseSpec: SystemSpecJson | null,
  draftSpec: SystemSpecJson,
): DiffSectionRows[] {
  const out: DiffSectionRows[] = [
    {
      section: "general",
      added: [],
      removed: [],
      modified: (diff.general?.cambios ?? []).map((ch) => ({
        id: ch.campo,
        text: "",
        changes: [{ campo: ch.campo, antes: ch.antes, despues: ch.despues, unidad: ch.unidad ?? null }],
      })),
    },
  ];
  const schema11 = is11(draftSpec.sys_schema_version) || is11(baseSpec?.sys_schema_version);
  for (const { section, key } of DIFF_SECTIONS) {
    const sec = diff.secciones[key as keyof SystemDiff["secciones"]];
    const rows: DiffSectionRows = {
      section,
      added: (sec?.added ?? []).map((id) => ({ id, text: rowText(draftSpec, key, id) })),
      removed: (sec?.removed ?? []).map((id) => ({ id, text: rowText(baseSpec, key, id) })),
      modified: (sec?.modified ?? []).map((m) => ({
        id: m.id,
        text: rowText(draftSpec, key, m.id),
        changes: m.cambios.map((ch) => ({ campo: ch.campo, antes: ch.antes, despues: ch.despues, unidad: ch.unidad ?? null })),
      })),
    };
    const editable = section !== "risks" && section !== "qois_sistema" && (schema11 || !SECTIONS_11.includes(section));
    if (editable || rows.added.length + rows.removed.length + rows.modified.length > 0) out.push(rows);
  }
  return out;
}

/** Número de cambios (añadidos + modificados + eliminados) por paso, para los chips del stepper. */
export function changesByStep(rows: DiffSectionRows[]): Partial<Record<FormStep, number>> {
  const res: Partial<Record<FormStep, number>> = {};
  for (const r of rows) {
    const step: FormStep = SECTION_STEP[r.section] ?? REVIEW_STEP;
    const n = r.added.length + r.modified.length + r.removed.length;
    if (n > 0) res[step] = (res[step] ?? 0) + n;
  }
  return res;
}
