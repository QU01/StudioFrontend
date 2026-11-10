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

import type { Finding, SystemDiff, SystemSpecJson } from "./systemsTypes";

// ── Tipos ────────────────────────────────────────────────────────────────────

export type FormStep = 1 | 2 | 3 | 4 | 5;
export type FormSection = "general" | "tree" | "requirements" | "interfaces" | "budgets";

/** Paso del stepper de cada sección: General va con el árbol en el paso 1; la revisión es el 5. */
export const SECTION_STEP: Record<FormSection, FormStep> = {
  general: 1,
  tree: 1,
  requirements: 2,
  interfaces: 3,
  budgets: 4,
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

export interface RequirementValues {
  id: string;
  texto: string;
  parent_id: string;
  allocated_to: string[];
  tipo: string;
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
  general: { nombre: string; descripcion: string };
  tree: FormRow<TreeValues>[];
  requirements: FormRow<RequirementValues>[];
  interfaces: FormRow<InterfaceValues>[];
  budgets: FormRow<BudgetValues>[];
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

const EDITED_SPEC = ["nombre", "descripcion", "product_tree", "requirements", "interfaces", "budgets"] as const;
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

// ── Spec → formulario ────────────────────────────────────────────────────────

export function emptyForm(): SystemForm {
  return {
    registryName: "",
    version: "1.0.0",
    origin: null,
    general: { nombre: "", descripcion: "" },
    tree: [],
    requirements: [],
    interfaces: [],
    budgets: [],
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
    allocated_to: Array.isArray(o.allocated_to) ? o.allocated_to.map(str) : [],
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
  };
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
    general: { nombre: str(s.nombre), descripcion: str(s.descripcion) },
    tree: rowsOf(s.product_tree).map((o, i) => ({ key: `t${i}`, original: o, values: treeValues(o) })),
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

function requirementOut(row: FormRow<RequirementValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "texto", v.texto, o);
  put(out, "parent_id", refOrNull(v.parent_id), o);
  put(out, "allocated_to", [...v.allocated_to], o);
  put(out, "tipo", v.tipo, o);
  put(out, "metodo", v.metodo, o);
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
  const out: Obj = { ...form.specExtras };
  put(out, "nombre", form.general.nombre, keys);
  put(out, "descripcion", form.general.descripcion, keys);
  put(out, "product_tree", form.tree.map(treeOut), keys);
  put(out, "requirements", form.requirements.map(requirementOut), keys);
  put(out, "interfaces", form.interfaces.map(interfaceOut), keys);
  put(out, "budgets", form.budgets.map(budgetOut), keys);
  return out as SystemSpecJson;
}

// ── Campos que se conservan sin editar ───────────────────────────────────────

export interface PreservedFields {
  spec: string[];
  tree: Record<string, string[]>;
  requirements: Record<string, string[]>;
  interfaces: Record<string, string[]>;
  budgets: Record<string, string[]>;
}

/**
 * Claves con contenido del original que el formulario no edita (rutas con punto), para el bloque
 * plegado «Campos que se conservan sin editar (N)». Sólo filas con lista no vacía.
 */
export function preservedFields(form: SystemForm): PreservedFields {
  const res: PreservedFields = { spec: [], tree: {}, requirements: {}, interfaces: {}, budgets: {} };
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
  return res;
}

// ── Errores de forma en el cliente ───────────────────────────────────────────

export type ShapeError = "required" | "number";

/** Id del DOM de un control del formulario: `sys-f-{section}-{rowKey}-{field}`. */
export function fieldDomId(section: FormSection, rowKey: string, field: string): string {
  return `sys-f-${section}-${rowKey}-${field}`;
}

/** Clave de fila de los campos generales (nombre de registro, nombre, descripción y versión). */
export const GENERAL_ROW = "main";

/**
 * Obligatorios vacíos y números no finitos (§S2: la validación del cliente se limita a la forma).
 * Indexado por `fieldDomId`. La cantidad de un requisito sólo se mira si `hasQuantity`.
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
  for (const { key, values: v } of form.requirements) {
    req("requirements", key, "id", v.id);
    req("requirements", key, "texto", v.texto);
    req("requirements", key, "tipo", v.tipo);
    req("requirements", key, "metodo", v.metodo);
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

const SECTION_OF: Record<string, Exclude<FormSection, "general">> = {
  product_tree: "tree",
  requirements: "requirements",
  interfaces: "interfaces",
  budgets: "budgets",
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
  return ["id", "texto", "parent_id", "tipo", "metodo", "kpp", "threshold", "objective"].includes(head) ? head : null;
}

/**
 * Lleva un `campo` del servidor a su control (D-335): `name`/`nombre`/`descripcion` → paso 1,
 * `version` → paso 5, filas por índice (orden del formulario) o por id actual, y variables o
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
  if (c === "version") return general("version", 5);

  const m = /^(product_tree|requirements|interfaces|budgets)(.*)$/.exec(c);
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
  if (section === "requirements") {
    const row = pick(form.requirements, sel, (r) => r.values.id);
    return row ? loc(row.key, row.values.id, mapRequirementField(sel.tail)) : null;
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
  return JSON.stringify({ schema: 1, form });
}

/** Borrador guardado, o `null` si no es JSON, es de otro `schema` o no tiene forma de formulario. */
export function parseDraft(text: string): SystemForm | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(data) || data.schema !== 1 || !isObj(data.form)) return null;
  const f = data.form;
  const lists = ["tree", "requirements", "interfaces", "budgets", "specKeys"];
  if (typeof f.registryName !== "string" || typeof f.version !== "string") return null;
  if (!isObj(f.general) || !isObj(f.specExtras) || lists.some((k) => !Array.isArray(f[k]))) return null;
  if (f.origin !== null && !isObj(f.origin)) return null;
  return f as unknown as SystemForm;
}

// ── Hallazgos por paso ───────────────────────────────────────────────────────

export type StepCounts = Record<FormStep, { errors: number; warnings: number }>;

/** Recuento de errores y avisos por paso; lo que no se localiza cuenta en la revisión (paso 5). */
export function findingsByStep(findings: { errors: Finding[]; warnings: Finding[] }, form: SystemForm): StepCounts {
  const res: StepCounts = {
    1: { errors: 0, warnings: 0 },
    2: { errors: 0, warnings: 0 },
    3: { errors: 0, warnings: 0 },
    4: { errors: 0, warnings: 0 },
    5: { errors: 0, warnings: 0 },
  };
  for (const f of findings.errors) res[locateField(f.campo, form)?.step ?? 5].errors += 1;
  for (const f of findings.warnings) res[locateField(f.campo, form)?.step ?? 5].warnings += 1;
  return res;
}

// ── Diff por sección ─────────────────────────────────────────────────────────

export type DiffRowSection = FormSection | "risks" | "qois_sistema";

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

const DIFF_SECTIONS: { section: DiffRowSection; key: string }[] = [
  { section: "tree", key: "product_tree" },
  { section: "requirements", key: "requirements" },
  { section: "interfaces", key: "interfaces" },
  { section: "budgets", key: "budgets" },
  { section: "risks", key: "risks" },
  { section: "qois_sistema", key: "qois_sistema" },
];

function rowText(spec: SystemSpecJson | null, key: string, id: string): string {
  const rows = rowsOf(spec ? (spec as Obj)[key] : null);
  const row = rows.find((r) => r.id === id) ?? rows.find((r) => r.nombre === id);
  if (!row) return "";
  for (const k of ["nombre", "texto", "parametro", "descripcion"]) {
    if (typeof row[k] === "string" && row[k] !== "") return row[k] as string;
  }
  return "";
}

/**
 * Filas del diff del servidor por sección con el texto de cada fila (`nombre`, `texto` o
 * `parametro`): añadidas y modificadas desde el borrador, eliminadas desde la base. Siempre las cinco
 * secciones editables en orden (General con los cambios de nombre/descripción); riesgos y QoIs de
 * sistema sólo si el servidor trae cambios en ellos.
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
    const editable = section !== "risks" && section !== "qois_sistema";
    if (editable || rows.added.length + rows.removed.length + rows.modified.length > 0) out.push(rows);
  }
  return out;
}

/** Número de cambios (añadidos + modificados + eliminados) por paso, para los chips del stepper. */
export function changesByStep(rows: DiffSectionRows[]): Partial<Record<FormStep, number>> {
  const res: Partial<Record<FormStep, number>> = {};
  for (const r of rows) {
    const step: FormStep = r.section === "risks" || r.section === "qois_sistema" ? 5 : SECTION_STEP[r.section];
    const n = r.added.length + r.modified.length + r.removed.length;
    if (n > 0) res[step] = (res[step] ?? 0) + n;
  }
  return res;
}
