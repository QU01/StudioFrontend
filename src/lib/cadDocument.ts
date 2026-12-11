// cadDocument (09-15, D-146/D-148/D-149; CAD-16/CAD-18) — el documento del editor CAD en
// memoria: árbol `optree/1.0` + historial en sesión (undo/redo) + selección, con FUNCIONES
// PURAS (ningún parámetro se muta; cada edición devuelve un documento nuevo).
//
// Sin React, sin DOM, sin catálogo propio: los ops, sus campos, unidades y rangos vienen del
// schema del backend (`GET /cad-generators/schema` → `optree_schema.$defs[op]["x-cad"].fields`,
// D-39). Este módulo sólo conoce la FORMA del árbol (`bodies[].steps[].{step_id, op, enabled,
// promotions, …campos}`, `result_body`, `param_meta`) y las reglas que el backend impone y que
// conviene atajar antes del 422: `step_id` `^[a-z][a-z0-9_-]{0,31}$`, identificadores Python
// válidos y no reservados para parámetros y cuerpos (T-09-03), un cuerpo nunca vacío.
//
// Los errores se lanzan como `Error` cuya `message` es la CLAVE i18n (`cad.params.invalidName`,
// `cad.tree.unknownStep`…): el componente traduce con `t(err.message)` (D-162). El historial
// guarda árboles completos (clonados) acotado por `MAX_HISTORY`; recargar pierde el historial
// pero no el borrador, que vive en disco (D-149). Verificado por `cadDocument.check.ts`
// (gate `cad-document` en `scripts/check-phy-ui.sh`).

import type {
  CadParamSpec,
  CadSchemaResponse,
  CadStep,
  OpTree,
  OpTreeBody,
} from "./cadGenerators";
import { defaultSweepPath, sweepSummary } from "./cadSweep";

/** Profundidad máxima del historial de sesión (undo). */
export const MAX_HISTORY = 200;

/** Versión del árbol que este editor sabe construir (espejo de `OPTREE_SCHEMA_VERSION`). */
export const OPTREE_SCHEMA_VERSION = "1.0";

/** `step_id` válido para el backend (`_STEP_ID_RE`). */
export const STEP_ID_RE = /^[a-z][a-z0-9_-]{0,31}$/;

/** Identificador Python (`_IDENT_RE` de `spec.py`): nombres de parámetros y cuerpos. */
export const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Nombres que el script derivado ya usa (`RESERVED_SCRIPT_NAMES`) + palabras clave de Python.
 * Espejo de `spec.py` (09-22): el compilador emite `globals()`/`int()`/`float` y el sandbox
 * del worker cuida `__builtins__`/`__name__`; sombrearlos rompe o compromete el script.
 */
export const RESERVED_NAMES: ReadonlySet<string> = new Set([
  "cq", "cadquery", "params", "result", "__step__",
  "globals", "int", "float", "__builtins__", "__name__",
  "False", "None", "True", "and", "as", "assert", "async", "await", "break", "class",
  "continue", "def", "del", "elif", "else", "except", "finally", "for", "from", "global",
  "if", "import", "in", "is", "lambda", "nonlocal", "not", "or", "pass", "raise", "return",
  "try", "while", "with", "yield",
]);

/**
 * Unidad de un parámetro: token de UNA línea (espejo de `spec.UNIT_RE`, 09-22: sin espacios ni
 * saltos de línea, ≤ 16 caracteres; `mm`, `deg`, `kg/m^3`, `µm`, `%`). El backend es la
 * autoridad (422); aquí se rechaza antes para que el panel muestre el motivo.
 */
export const UNIT_RE = /^[A-Za-z0-9°µ/^*\-·.%()]{1,16}$/;

/** Campos comunes a todo paso que NO son parámetros de la operación (`_BASE_FIELDS`). */
const BASE_FIELDS: ReadonlySet<string> = new Set(["op", "step_id", "enabled", "promotions", "note"]);

export interface CadDocument {
  tree: OpTree;
  history: OpTree[];
  future: OpTree[];
  selectedStepId: string | null;
}

/** Campo tipado de una operación (`x-cad.fields[]`, generado por introspección en el backend). */
export interface CadFieldSpec {
  name: string;
  /** number · integer · choice · selector · bool · vector · body_ref · points · string */
  type: string;
  unit?: string;
  min?: number;
  max?: number;
  choices?: string[];
  default?: unknown;
  required?: boolean;
}

/** Metadatos de un parámetro promovido (`param_meta[nombre]`, espejo de `ParamMeta`). */
export interface CadParamMeta {
  unidad?: string | null;
  min?: number | null;
  max?: number | null;
  requerido?: boolean;
  descripcion?: string;
}

/** Posición de un paso en el árbol. */
export interface StepLocation {
  body: OpTreeBody;
  bodyIndex: number;
  index: number;
  step: CadStep;
}

/** Fila del árbol para `OpTreePanel` (etiquetas como CLAVES: el componente traduce). */
export interface StepSummary {
  step_id: string;
  op: string;
  /** `cad.ops.<op>` del schema (o derivada si el schema no declara el op). */
  label_key: string;
  /** Categoría del schema; null si el op no está en esta versión del catálogo. */
  category: string | null;
  category_key: string | null;
  /** Resumen mono con unidades (`40 mm × 20 mm`, `edges("|Z") · r 2 mm`). */
  summary: string;
  body: string;
  bodyIndex: number;
  index: number;
  /** Numeración 1-based en el documento (para «paso {n}»). */
  n: number;
  enabled: boolean;
  /** Número de campos promovidos (chip `{k} param`). */
  promoted: number;
}

// ── Clonado y helpers ─────────────────────────────────────────────────────────

function clone<T>(value: T): T {
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value)) as T;
}

function fail(key: string): never {
  throw new Error(key);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** Formatea una cantidad para el resumen: hasta 3 decimales, sin ceros de cola, `−` tipográfico. */
export function fmtNum(v: unknown): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return String(v ?? "—");
  const s = Math.abs(v) < 1e-9 ? "0" : String(Number(v.toFixed(3)));
  return s.startsWith("-") ? `−${s.slice(1)}` : s;
}

// ── Schema (x-cad) ────────────────────────────────────────────────────────────

/** `x-cad` de un op en `optree_schema.$defs[op]`, o null si el schema no lo declara. */
export function opXCad(
  schema: CadSchemaResponse | null | undefined,
  op: string,
): { category?: string; label_key?: string; category_key?: string; fields?: CadFieldSpec[] } | null {
  const defs = schema?.optree_schema?.["$defs"];
  if (!isRecord(defs)) return null;
  const def = defs[op];
  if (!isRecord(def)) return null;
  const x = def["x-cad"];
  return isRecord(x) ? (x as ReturnType<typeof opXCad>) : null;
}

/** Campos tipados del op según el schema (vacío si el op es desconocido para esta versión). */
export function opFields(schema: CadSchemaResponse | null | undefined, op: string): CadFieldSpec[] {
  const fields = opXCad(schema, op)?.fields;
  return Array.isArray(fields) ? fields : [];
}

function fieldSpec(schema: CadSchemaResponse | null | undefined, op: string, name: string): CadFieldSpec | null {
  return opFields(schema, op).find((f) => f.name === name) ?? null;
}

/**
 * Paso nuevo con los defaults del schema y valores seguros para los requeridos, para que el
 * árbol siga siendo válido nada más añadirlo: numéricos ⇒ el mínimo declarado o 10 mm
 * (1 mm en los ops `modify` — fillet/chamfer/shell —: un redondeo de 10 mm no cabe en la caja
 * 40×20×10 ni en una brida de 10 mm de espesor y OCCT lo rechaza con «BRep_API: command not
 * done», así que el paso nacía en rojo; 09-27, checkpoint 5.4/7), `selector` ⇒ `faces(">Z")`,
 * `body_ref` ⇒ otro cuerpo del documento, `points` ⇒ triángulo. Los opcionales sin default no
 * se emiten.
 */
export function defaultStepFor(
  schema: CadSchemaResponse | null | undefined,
  op: string,
  tree?: OpTree,
  bodyName?: string,
  /** Paso tras el que se insertará (null/omitido = al final del cuerpo). */
  afterStepId?: string | null,
): CadStep {
  const step: CadStep = { op, step_id: tree ? nextStepId(tree, op) : `${op}1`, enabled: true };
  const fallbackMm = opXCad(schema, op)?.category === "modify" ? 1 : 10;
  for (const f of opFields(schema, op)) {
    if (f.default !== undefined && f.default !== null) {
      step[f.name] = f.default;
      continue;
    }
    if (!f.required) continue;
    switch (f.type) {
      case "number": {
        const lo = typeof f.min === "number" ? f.min : null;
        step[f.name] = lo !== null && lo > 0 ? lo : fallbackMm;
        break;
      }
      case "integer": {
        const lo = typeof f.min === "number" ? f.min : 1;
        step[f.name] = Math.max(1, Math.ceil(lo));
        break;
      }
      case "choice":
        step[f.name] = f.choices?.[0] ?? "";
        break;
      case "selector":
        step[f.name] = 'faces(">Z")';
        break;
      case "bool":
        step[f.name] = false;
        break;
      case "vector":
        step[f.name] = [0, 0, 0];
        break;
      case "points":
        step[f.name] = [
          [0, 0],
          [10, 0],
          [10, 10],
        ];
        break;
      case "point":
        step[f.name] = [0, 0];
        break;
      case "segments":
        // Contorno de partida (desde [0, 0]): tres rectas y un lado en arco; se retoca en «Editar dibujo».
        step[f.name] = [
          { kind: "line", to: [10, 0] },
          { kind: "arc", through: [12, 5], to: [10, 10] },
          { kind: "line", to: [0, 10] },
          { kind: "line", to: [0, 0] },
        ];
        break;
      case "body_ref": {
        // El último cuerpo distinto del destino: normalmente la herramienta recién añadida.
        const others = (tree?.bodies ?? []).filter((b) => b.name !== bodyName);
        step[f.name] = others[others.length - 1]?.name ?? "";
        break;
      }
      default:
        step[f.name] = "";
    }
  }
  if (op === "sweep" && step.path_points === undefined && step.path_sketch === undefined) {
    // La trayectoria es una de tres y ninguna es obligatoria sola: el último boceto abierto ANTES del
    // punto de inserción (lo que acaba de dibujar el usuario) o, si no hay, un camino por puntos.
    const body = tree?.bodies.find((b) => b.name === bodyName) ?? tree?.bodies[tree.bodies.length - 1];
    const steps = body?.steps ?? [];
    const at = afterStepId ? steps.findIndex((s) => s.step_id === afterStepId) : -1;
    const before = at >= 0 ? steps.slice(0, at + 1) : steps;
    Object.assign(step, defaultSweepPath(before.filter((s) => s.enabled !== false)));
  }
  return step;
}

/**
 * Pista accionable (clave i18n) cuando OCCT rechaza un paso `modify` (fillet/chamfer/shell):
 * «BRep_API: command not done» = el radio/longitud/espesor no cabe en la geometría (p. ej.
 * 10 mm sobre una caja de 10 de alto o dos redondeos que se tocan); «There are no suitable
 * edges…» = el selector sólo capturó aristas de costura de caras cilíndricas (`edges("|Z")`
 * sobre un cilindro). Para cualquier otro op o mensaje devuelve null: el mensaje de OCCT ya
 * se muestra íntegro y no hay pista honesta que añadir (09-27, checkpoint 5.4/6/7).
 */
export function failureHint(op: string | undefined, message: string): string | null {
  if (op !== "fillet" && op !== "chamfer" && op !== "shell") return null;
  if (/command not done|no suitable edges/i.test(message)) return "cad.editor.modifyHint";
  return null;
}

// ── Consultas ─────────────────────────────────────────────────────────────────

export function createDocument(optree: OpTree | null | undefined): CadDocument {
  const tree: OpTree = optree
    ? clone(optree)
    : {
        optree_schema_version: OPTREE_SCHEMA_VERSION,
        bodies: [{ name: "body", steps: [{ op: "workplane", step_id: "workplane1", enabled: true, plane: "XY" }] }],
        result_body: "body",
        param_meta: {},
      };
  return { tree, history: [], future: [], selectedStepId: null };
}

export function findStep(tree: OpTree, stepId: string): StepLocation | null {
  for (let bi = 0; bi < tree.bodies.length; bi++) {
    const body = tree.bodies[bi];
    const index = body.steps.findIndex((s) => s.step_id === stepId);
    if (index >= 0) return { body, bodyIndex: bi, index, step: body.steps[index] };
  }
  return null;
}

/** Todos los pasos en orden de documento con su cuerpo y numeración 1-based. */
export function allSteps(tree: OpTree): Array<{ step: CadStep; body: string; bodyIndex: number; index: number; n: number }> {
  const out: Array<{ step: CadStep; body: string; bodyIndex: number; index: number; n: number }> = [];
  let n = 0;
  tree.bodies.forEach((body, bodyIndex) => {
    body.steps.forEach((step, index) => {
      n += 1;
      out.push({ step, body: body.name, bodyIndex, index, n });
    });
  });
  return out;
}

// ── Picking 3D (09-26, G3; 09-18, D-159 slice final, CAD-24) ──────────────────

/** ¿Hay un paso habilitado ANTES de `stepId` en su cuerpo? (sin él no hay geometría que clicar). */
export function hasPreviousStep(tree: OpTree, stepId: string): boolean {
  const loc = findStep(tree, stepId);
  if (!loc) return false;
  for (let i = loc.index - 1; i >= 0; i--) if (loc.body.steps[i].enabled !== false) return true;
  return false;
}

/**
 * Objetivo del picking 3D para el paso seleccionado:
 *   · `ready`       — el paso tiene un campo `selector` y geometría previa: se puede clicar.
 *   · `no_step`     — no hay paso seleccionado (o el id ya no existe en el árbol).
 *   · `no_selector` — el paso seleccionado no declara campo `selector` en el schema (o no hay
 *                     schema: sin él no se conocen los campos, D-39).
 *   · `no_previous` — hay campo `selector` pero ningún paso habilitado antes en su cuerpo.
 */
export type PickTarget =
  | { kind: "ready"; stepId: string; field: string }
  | { kind: "no_step" }
  | { kind: "no_selector"; stepId: string; op: string }
  | { kind: "no_previous"; stepId: string; field: string };

/**
 * G3 / CAD-24: la affordance «Seleccionar cara» del visor (`PickingToolbar`) deriva SIEMPRE de
 * esta función — una sola verdad, pura y probada sin DOM — y comparte la regla con el toggle
 * del panel de parámetros (`canPick` = `hasPreviousStep`). Qué ops tienen campo `selector` lo
 * dice el schema del backend, no el frontend.
 */
export function pickTarget(doc: CadDocument, schema: CadSchemaResponse | null | undefined): PickTarget {
  const stepId = doc.selectedStepId;
  const loc = stepId ? findStep(doc.tree, stepId) : null;
  if (!stepId || !loc) return { kind: "no_step" };
  const field = opFields(schema, loc.step.op).find((f) => f.type === "selector");
  if (!field) return { kind: "no_selector", stepId, op: loc.step.op };
  if (!hasPreviousStep(doc.tree, stepId)) return { kind: "no_previous", stepId, field: field.name };
  return { kind: "ready", stepId, field: field.name };
}

/** `<op><n>` con `n` incremental, único en el documento y válido para `STEP_ID_RE`. */
export function nextStepId(tree: OpTree, op: string): string {
  const base = op.toLowerCase().replace(/[^a-z0-9_-]/g, "").replace(/^[^a-z]+/, "") || "step";
  const used = new Set<string>();
  for (const b of tree.bodies) for (const s of b.steps) used.add(s.step_id);
  for (let n = 1; ; n++) {
    const id = `${base.slice(0, 28)}${n}`;
    if (!used.has(id)) return id;
  }
}

/** Nombres de parámetros promovidos en todo el documento (incluidos pasos deshabilitados). */
export function promotedNames(tree: OpTree): Set<string> {
  const names = new Set<string>();
  for (const b of tree.bodies) for (const s of b.steps) for (const v of Object.values(s.promotions ?? {})) names.add(v);
  return names;
}

// ── Historial ─────────────────────────────────────────────────────────────────

function commit(doc: CadDocument, tree: OpTree, selectedStepId: string | null = doc.selectedStepId): CadDocument {
  const history = [...doc.history, doc.tree];
  if (history.length > MAX_HISTORY) history.splice(0, history.length - MAX_HISTORY);
  return { tree, history, future: [], selectedStepId };
}

export function undo(doc: CadDocument): CadDocument {
  if (doc.history.length === 0) return doc;
  const history = doc.history.slice(0, -1);
  const tree = doc.history[doc.history.length - 1];
  const selectedStepId = doc.selectedStepId && findStep(tree, doc.selectedStepId) ? doc.selectedStepId : null;
  return { tree, history, future: [doc.tree, ...doc.future], selectedStepId };
}

export function redo(doc: CadDocument): CadDocument {
  if (doc.future.length === 0) return doc;
  const [tree, ...future] = doc.future;
  const selectedStepId = doc.selectedStepId && findStep(tree, doc.selectedStepId) ? doc.selectedStepId : null;
  return { tree, history: [...doc.history, doc.tree], future, selectedStepId };
}

/**
 * Sustituye el árbol ENTERO como UNA entrada de historia (09-19, D-153): aceptar una
 * propuesta de QUO (el árbol que devuelve el backend ya aplicado) se deshace con un solo
 * Ctrl+Z. La selección se conserva si el paso sigue existiendo.
 */
export function replaceTree(doc: CadDocument, tree: OpTree): CadDocument {
  const next = clone(tree);
  const selectedStepId = doc.selectedStepId && findStep(next, doc.selectedStepId) ? doc.selectedStepId : null;
  return commit(doc, next, selectedStepId);
}

export function selectStep(doc: CadDocument, stepId: string | null): CadDocument {
  if (doc.selectedStepId === stepId) return doc;
  if (stepId !== null && !findStep(doc.tree, stepId)) return doc;
  return { ...doc, selectedStepId: stepId };
}

// ── Pasos ─────────────────────────────────────────────────────────────────────

/**
 * Inserta `step` en `bodyName` tras `afterStepId` (si está en ese cuerpo) o al final. Genera
 * `step_id` si falta o colisiona; el paso añadido queda seleccionado.
 */
export function addStep(
  doc: CadDocument,
  bodyName: string,
  step: Partial<CadStep> & { op: string },
  afterStepId?: string | null,
): CadDocument {
  const tree = clone(doc.tree);
  const body = tree.bodies.find((b) => b.name === bodyName);
  if (!body) fail("cad.tree.unknownBody");
  const wanted = typeof step.step_id === "string" ? step.step_id : "";
  const stepId = wanted && STEP_ID_RE.test(wanted) && !findStep(tree, wanted) ? wanted : nextStepId(tree, step.op);
  const next: CadStep = { ...clone(step), step_id: stepId, op: step.op, enabled: step.enabled ?? true };
  const at = afterStepId ? body.steps.findIndex((s) => s.step_id === afterStepId) : -1;
  body.steps.splice(at >= 0 ? at + 1 : body.steps.length, 0, next);
  return commit(doc, tree, stepId);
}

/** Reordena dentro del MISMO cuerpo; `newIndex` se acota a `[0, steps.length - 1]`. */
export function moveStep(doc: CadDocument, stepId: string, newIndex: number): CadDocument {
  const loc = findStep(doc.tree, stepId) ?? fail("cad.tree.unknownStep");
  const target = Math.max(0, Math.min(loc.body.steps.length - 1, Math.trunc(newIndex)));
  if (target === loc.index) return doc;
  const tree = clone(doc.tree);
  const steps = tree.bodies[loc.bodyIndex].steps;
  const [moved] = steps.splice(loc.index, 1);
  steps.splice(target, 0, moved);
  return commit(doc, tree);
}

/**
 * Borra un paso (sin confirmación: es deshacible). Un cuerpo nunca queda vacío: el último paso
 * de un cuerpo secundario elimina el cuerpo; el del único cuerpo se sustituye por un workplane.
 */
export function removeStep(doc: CadDocument, stepId: string): CadDocument {
  const loc = findStep(doc.tree, stepId) ?? fail("cad.tree.unknownStep");
  const tree = clone(doc.tree);
  const body = tree.bodies[loc.bodyIndex];
  body.steps.splice(loc.index, 1);
  if (body.steps.length === 0) {
    if (tree.bodies.length > 1) {
      tree.bodies.splice(loc.bodyIndex, 1);
      if (tree.result_body === body.name) tree.result_body = tree.bodies[tree.bodies.length - 1].name;
    } else {
      body.steps.push({ op: "workplane", step_id: nextStepId(tree, "workplane"), enabled: true, plane: "XY" });
    }
  }
  let selected = doc.selectedStepId;
  if (selected === stepId) {
    const prev = loc.body.steps[loc.index - 1] ?? null;
    selected = prev && findStep(tree, prev.step_id) ? prev.step_id : null;
  }
  return commit(doc, tree, selected);
}

/** Aplica `patch` a los campos del paso; `null`/`undefined` elimina el campo (opcional). */
export function updateStep(doc: CadDocument, stepId: string, patch: Record<string, unknown>): CadDocument {
  const loc = findStep(doc.tree, stepId) ?? fail("cad.tree.unknownStep");
  const tree = clone(doc.tree);
  const step = tree.bodies[loc.bodyIndex].steps[loc.index];
  let changed = false;
  for (const [key, value] of Object.entries(patch)) {
    if (key === "op" || key === "step_id" || key === "promotions") continue;
    if (value === null || value === undefined) {
      if (key in step) {
        delete step[key];
        changed = true;
      }
      continue;
    }
    if (JSON.stringify(step[key]) !== JSON.stringify(value)) {
      step[key] = clone(value);
      changed = true;
    }
  }
  return changed ? commit(doc, tree) : doc;
}

export function setStepEnabled(doc: CadDocument, stepId: string, enabled: boolean): CadDocument {
  const loc = findStep(doc.tree, stepId) ?? fail("cad.tree.unknownStep");
  if ((loc.step.enabled ?? true) === enabled) return doc;
  const tree = clone(doc.tree);
  tree.bodies[loc.bodyIndex].steps[loc.index].enabled = enabled;
  return commit(doc, tree);
}

// ── Cuerpos ───────────────────────────────────────────────────────────────────

function checkBodyName(tree: OpTree, name: string): void {
  if (!IDENT_RE.test(name)) fail("cad.tree.invalidBodyName");
  if (RESERVED_NAMES.has(name)) fail("cad.tree.reservedName");
  if (tree.bodies.some((b) => b.name === name) || promotedNames(tree).has(name)) fail("cad.tree.duplicateBodyName");
}

/** Cuerpo nuevo (nace con un `workplane XY`: el backend exige ≥ 1 paso). El resultado no cambia. */
export function addBody(doc: CadDocument, name: string): CadDocument {
  checkBodyName(doc.tree, name);
  const tree = clone(doc.tree);
  const first: CadStep = { op: "workplane", step_id: nextStepId(tree, "workplane"), enabled: true, plane: "XY" };
  tree.bodies.push({ name, steps: [first] });
  return commit(doc, tree, first.step_id);
}

export function removeBody(doc: CadDocument, name: string): CadDocument {
  const idx = doc.tree.bodies.findIndex((b) => b.name === name);
  if (idx < 0) fail("cad.tree.unknownBody");
  if (doc.tree.bodies.length <= 1) fail("cad.tree.lastBody");
  const tree = clone(doc.tree);
  const [gone] = tree.bodies.splice(idx, 1);
  if (tree.result_body === name) tree.result_body = tree.bodies[tree.bodies.length - 1].name;
  const selected = doc.selectedStepId && gone.steps.some((s) => s.step_id === doc.selectedStepId) ? null : doc.selectedStepId;
  return commit(doc, tree, selected);
}

export function setResultBody(doc: CadDocument, name: string): CadDocument {
  if (!doc.tree.bodies.some((b) => b.name === name)) fail("cad.tree.unknownBody");
  if (doc.tree.result_body === name) return doc;
  const tree = clone(doc.tree);
  tree.result_body = name;
  return commit(doc, tree);
}

// ── Parámetros promovidos (D-148) ─────────────────────────────────────────────

/** Valida un nombre de parámetro: identificador, no reservado, no usado por otro parámetro ni cuerpo. */
export function checkParamName(tree: OpTree, name: string, current?: string): void {
  if (!IDENT_RE.test(name)) fail("cad.params.invalidName");
  if (RESERVED_NAMES.has(name)) fail("cad.params.reservedName");
  if (name === current) return;
  if (promotedNames(tree).has(name) || tree.bodies.some((b) => b.name === name)) fail("cad.params.duplicateName");
}

/** Meta normalizada para `param_meta` (sin nulls: el backend los trata como «sin valor»). */
function cleanMeta(meta: CadParamMeta): Partial<CadParamSpec> {
  const out: Partial<CadParamSpec> = {};
  if (typeof meta.unidad === "string" && meta.unidad) out.unidad = meta.unidad;
  if (typeof meta.min === "number" && Number.isFinite(meta.min)) out.min = meta.min;
  if (typeof meta.max === "number" && Number.isFinite(meta.max)) out.max = meta.max;
  if (typeof meta.requerido === "boolean") out.requerido = meta.requerido;
  if (typeof meta.descripcion === "string" && meta.descripcion) out.descripcion = meta.descripcion;
  return out;
}

/**
 * Promueve un campo numérico a parámetro `nombre` (único, identificador válido). El valor
 * actual del campo queda como `default`; los metadatos van a `param_meta[nombre]`.
 * Lanza `cad.params.invalidName` / `cad.params.reservedName` / `cad.params.duplicateName` /
 * `cad.params.notNumeric`.
 */
export function promoteField(
  doc: CadDocument,
  stepId: string,
  field: string,
  meta: CadParamMeta & { nombre: string },
): CadDocument {
  const loc = findStep(doc.tree, stepId) ?? fail("cad.tree.unknownStep");
  if (BASE_FIELDS.has(field) || typeof loc.step[field] !== "number") fail("cad.params.notNumeric");
  const nombre = (meta.nombre ?? "").trim();
  checkParamName(doc.tree, nombre, loc.step.promotions?.[field]);
  const tree = clone(doc.tree);
  const step = tree.bodies[loc.bodyIndex].steps[loc.index];
  const previous = step.promotions?.[field];
  step.promotions = { ...(step.promotions ?? {}), [field]: nombre };
  tree.param_meta = { ...(tree.param_meta ?? {}) };
  if (previous && previous !== nombre && !promotedNames(tree).has(previous)) delete tree.param_meta[previous];
  const { nombre: _n, ...rest } = meta;
  void _n;
  tree.param_meta[nombre] = cleanMeta({ ...(tree.param_meta[nombre] ?? {}), ...rest });
  return commit(doc, tree);
}

/** Vuelve el campo a constante con su valor actual; la meta huérfana se elimina. */
export function demoteField(doc: CadDocument, stepId: string, field: string): CadDocument {
  const loc = findStep(doc.tree, stepId) ?? fail("cad.tree.unknownStep");
  const name = loc.step.promotions?.[field];
  if (!name) return doc;
  const tree = clone(doc.tree);
  const step = tree.bodies[loc.bodyIndex].steps[loc.index];
  const promotions = { ...(step.promotions ?? {}) };
  delete promotions[field];
  if (Object.keys(promotions).length) step.promotions = promotions;
  else delete step.promotions;
  if (!promotedNames(tree).has(name) && tree.param_meta) {
    tree.param_meta = { ...tree.param_meta };
    delete tree.param_meta[name];
  }
  return commit(doc, tree);
}

/**
 * Actualiza rango/unidad/requerido/descripción de un promovido (`null` borra la clave).
 * Una `unidad` que no sea un token de una línea (`UNIT_RE`) se rechaza con
 * `cad.params.invalidUnit` ANTES de tocar el árbol (espejo de `check_unit` de `spec.py`).
 */
export function setParamMeta(doc: CadDocument, nombre: string, meta: CadParamMeta): CadDocument {
  if (!promotedNames(doc.tree).has(nombre)) fail("cad.params.unknownParam");
  if (typeof meta.unidad === "string" && !UNIT_RE.test(meta.unidad)) fail("cad.params.invalidUnit");
  const tree = clone(doc.tree);
  const current = { ...((tree.param_meta ?? {})[nombre] ?? {}) } as CadParamMeta;
  for (const [k, v] of Object.entries(meta)) {
    if (v === null || v === undefined) delete (current as Record<string, unknown>)[k];
    else (current as Record<string, unknown>)[k] = v;
  }
  const next = cleanMeta(current);
  if (JSON.stringify(next) === JSON.stringify((doc.tree.param_meta ?? {})[nombre] ?? {})) return doc;
  tree.param_meta = { ...(tree.param_meta ?? {}), [nombre]: next };
  return commit(doc, tree);
}

/** Renombra un promovido en todas sus promociones y en `param_meta`. */
export function renameParam(doc: CadDocument, oldName: string, newName: string): CadDocument {
  const name = newName.trim();
  if (name === oldName) return doc;
  if (!promotedNames(doc.tree).has(oldName)) fail("cad.params.unknownParam");
  checkParamName(doc.tree, name);
  const tree = clone(doc.tree);
  for (const b of tree.bodies)
    for (const s of b.steps)
      for (const [f, p] of Object.entries(s.promotions ?? {})) if (p === oldName) s.promotions![f] = name;
  if (tree.param_meta && oldName in tree.param_meta) {
    const { [oldName]: meta, ...rest } = tree.param_meta;
    tree.param_meta = { ...rest, [name]: meta };
  }
  return commit(doc, tree);
}

/** Escribe `value` en TODOS los campos que promueven `nombre` (el árbol es la única verdad). */
export function setParamValue(doc: CadDocument, nombre: string, value: number): CadDocument {
  if (!promotedNames(doc.tree).has(nombre)) fail("cad.params.unknownParam");
  const tree = clone(doc.tree);
  let changed = false;
  for (const b of tree.bodies)
    for (const s of b.steps)
      for (const [f, p] of Object.entries(s.promotions ?? {}))
        if (p === nombre && s[f] !== value) {
          s[f] = value;
          changed = true;
        }
  return changed ? commit(doc, tree) : doc;
}

/**
 * Espejo de `derive_params`: promovidos de los pasos HABILITADOS en orden de aparición;
 * `default` = valor del primer campo que promueve el nombre; unidad del campo (`x-cad.fields[].unit`)
 * salvo que `param_meta` la fije; `requerido` por defecto true; sin meta ⇒ «sin rango».
 */
export function derivedParams(doc: CadDocument, schema: CadSchemaResponse | null | undefined): CadParamSpec[] {
  const seen = new Map<string, { unit: string; value: number }>();
  const order: string[] = [];
  for (const b of doc.tree.bodies) {
    for (const s of b.steps) {
      if (s.enabled === false) continue;
      for (const [field, name] of Object.entries(s.promotions ?? {})) {
        const raw = s[field];
        if (typeof raw !== "number") continue;
        if (seen.has(name)) continue;
        seen.set(name, { unit: fieldSpec(schema, s.op, field)?.unit ?? "mm", value: raw });
        order.push(name);
      }
    }
  }
  const metas = doc.tree.param_meta ?? {};
  return order.map((nombre) => {
    const { unit, value } = seen.get(nombre)!;
    const meta = (metas[nombre] ?? {}) as CadParamMeta;
    return {
      nombre,
      unidad: meta.unidad || unit,
      min: typeof meta.min === "number" ? meta.min : null,
      max: typeof meta.max === "number" ? meta.max : null,
      default: value,
      requerido: meta.requerido ?? true,
      descripcion: meta.descripcion ?? "",
    };
  });
}

/** `nombre → valor actual` de los promovidos (cuerpo `params` del preview). */
export function paramValues(doc: CadDocument): Record<string, number> {
  const out: Record<string, number> = {};
  for (const b of doc.tree.bodies)
    for (const s of b.steps)
      for (const [f, p] of Object.entries(s.promotions ?? {})) if (!(p in out) && typeof s[f] === "number") out[p] = s[f] as number;
  return out;
}

// ── Resúmenes y patch ─────────────────────────────────────────────────────────

function unitOf(schema: CadSchemaResponse | null | undefined, op: string, field: string): string {
  return fieldSpec(schema, op, field)?.unit ?? "";
}

function qty(schema: CadSchemaResponse | null | undefined, step: CadStep, field: string, fallbackUnit = "mm"): string {
  const unit = unitOf(schema, step.op, field) || fallbackUnit;
  const v = fmtNum(step[field]);
  return unit === "-" || !unit ? v : `${v} ${unit}`;
}

/** Resumen mono de un paso (símbolos y unidades, sin copy traducible). */
export function stepSummary(schema: CadSchemaResponse | null | undefined, step: CadStep): string {
  const s = step;
  switch (s.op) {
    case "workplane": {
      const parts = [String(s.plane ?? "XY")];
      if (typeof s.offset === "number" && s.offset !== 0) parts.push(`${s.offset > 0 ? "+" : ""}${qty(schema, s, "offset")}`);
      // 09-25 (G5, D-158): plano girado (`rotate` en grados, 09-22) ⇒ `∠ (rx, ry, rz)°`; con cero
      // o sin `rotate` el resumen no cambia. El offset se mide sobre el plano SIN girar
      // (semántica de `Workplane.transformed`), así que `+offset` y `∠` son independientes.
      if (Array.isArray(s.rotate) && s.rotate.some((v) => typeof v === "number" && v !== 0)) {
        const unit = unitOf(schema, s.op, "rotate");
        const suffix = unit === "deg" || !unit ? "°" : ` ${unit}`;
        parts.push(`∠ (${s.rotate.map((v) => fmtNum(typeof v === "number" ? v : 0)).join(", ")})${suffix}`);
      }
      return parts.join(" · ");
    }
    case "rect":
      return `${qty(schema, s, "x_len")} × ${qty(schema, s, "y_len")}`;
    case "circle":
      return typeof s.radius === "number" ? `Ø ${fmtNum(s.radius * 2)} ${unitOf(schema, s.op, "radius") || "mm"}` : "";
    case "polygon":
      return `n ${fmtNum(s.n_sides)} · Ø ${qty(schema, s, "diameter")}`;
    case "polyline":
      return `${Array.isArray(s.points) ? s.points.length : 0} pts`;
    case "profile": {
      const segs = Array.isArray(s.segments) ? (s.segments as Array<{ kind?: string }>) : [];
      const icon: Record<string, string> = { line: "—", arc: "◠", tangent_arc: "⌒", spline: "∿" };
      return segs.length ? `${segs.length} · ${segs.map((g) => icon[g.kind ?? ""] ?? "?").join("")}`.slice(0, 40) : "";
    }
    case "slot":
      return `${qty(schema, s, "length")} × Ø ${qty(schema, s, "diameter")}`;
    case "extrude": {
      const parts = [qty(schema, s, "distance")];
      if (s.mode === "cut") parts.push("cut");
      if (typeof s.taper === "number" && s.taper !== 0) parts.push(`${qty(schema, s, "taper", "deg")} ∠`);
      return parts.join(" · ");
    }
    case "revolve":
      return `${fmtNum(s.angle_deg ?? 360)}°`;
    case "cut":
    case "union":
    case "intersect":
      return String(s.other_body ?? "");
    case "fillet":
      return `${s.selector ?? ""} · r ${qty(schema, s, "radius")}`;
    case "chamfer": {
      const parts = [`${s.selector ?? ""} · ${qty(schema, s, "length")}`];
      if (typeof s.length2 === "number") parts.push(qty(schema, s, "length2"));
      return parts.join(" / ");
    }
    case "rarray":
      return `${fmtNum(s.x_count)} × ${fmtNum(s.y_count)} · ${qty(schema, s, "x_spacing")} × ${qty(schema, s, "y_spacing")}`;
    case "polar_array":
      return `${fmtNum(s.count)} × r ${qty(schema, s, "radius")}`;
    case "shell":
      return `${s.selector ?? ""} · ${qty(schema, s, "thickness")}`;
    case "mirror":
      return String(s.plane ?? "XY");
    // Slice final (09-17, D-158): sweep · loft · spline · thread.
    case "sweep":
      // Por puntos «XZ · 3 pts», por boceto «→ path», por hélice «helix 5 × 30 mm · r 10 mm · XY».
      return sweepSummary(s);
    case "loft": {
      if (s.profile_kind === "sketches") return s.ruled === true ? "sketches · ruled" : "sketches";
      const parts = [`${s.offset !== undefined && Number(s.offset) > 0 ? "+" : ""}${qty(schema, s, "offset")}`];
      if (s.profile_kind === "circle") parts.push(`Ø ${fmtNum(Number(s.radius ?? 0) * 2)} ${unitOf(schema, s.op, "radius") || "mm"}`);
      else if (s.profile_kind === "polygon") parts.push(`n ${fmtNum(s.n_sides)} · Ø ${qty(schema, s, "diameter")}`);
      else parts.push(`${qty(schema, s, "x_len")} × ${qty(schema, s, "y_len")}`);
      if (s.ruled === true) parts.push("ruled");
      return parts.join(" · ");
    }
    case "spline": {
      const parts = [`${Array.isArray(s.points) ? s.points.length : 0} pts`];
      if (s.periodic === true) parts.push("periodic");
      return parts.join(" · ");
    }
    case "thread": {
      const parts = [`p ${qty(schema, s, "pitch")} · h ${qty(schema, s, "height")} · r ${qty(schema, s, "radius")}`];
      if (s.lefthand === true) parts.push("LH");
      return parts.join(" · ");
    }
    default: {
      // Op que esta versión no conoce: resumen genérico `campo valor [unidad]` (nunca oculto).
      const parts: string[] = [];
      for (const [k, v] of Object.entries(s)) {
        if (BASE_FIELDS.has(k) || v === null || v === undefined) continue;
        if (typeof v === "number") parts.push(`${k} ${qty(schema, s, k, "")}`);
        else if (typeof v === "string" || typeof v === "boolean") parts.push(`${k} ${String(v)}`);
      }
      return parts.join(" · ");
    }
  }
}

/** Filas del árbol: claves de etiqueta/categoría del schema y resumen mono por paso. */
export function stepsSummary(doc: CadDocument, schema: CadSchemaResponse | null | undefined): StepSummary[] {
  const catalog = new Map((schema?.catalog ?? []).map((c) => [c.op, c]));
  return allSteps(doc.tree).map(({ step, body, bodyIndex, index, n }) => {
    const x = opXCad(schema, step.op);
    const entry = catalog.get(step.op);
    return {
      step_id: step.step_id,
      op: step.op,
      label_key: x?.label_key ?? entry?.label_key ?? `cad.ops.${step.op}`,
      category: x?.category ?? entry?.category ?? null,
      category_key: x?.category_key ?? entry?.category_key ?? null,
      summary: stepSummary(schema, step),
      body,
      bodyIndex,
      index,
      n,
      enabled: step.enabled !== false,
      promoted: Object.keys(step.promotions ?? {}).length,
    };
  });
}

/** Cuerpo del autoguardado (`saveCadDraft(id, toPatch(doc), rev)`): copia del árbol. */
export function toPatch(doc: CadDocument): { optree: OpTree } {
  return { optree: withRequiredVersion(clone(doc.tree)) };
}

const V11_STEP_FIELDS = ["refs", "face_ref", "points_refs", "axis_ref", "solid_ref", "label"] as const;

/**
 * CV-4 · Versión MÍNIMA que expresa el árbol (CV-0-ESQUEMA-OPTREE-1.1 §1): `1.1` si usa un paso
 * `script` o `sketch` o un campo de 1.1 (referencias, plano sobre cara o con nombre, sólido objetivo).
 */
export function requiredVersion(tree: OpTree): "1.0" | "1.1" {
  for (const b of tree.bodies)
    for (const s of b.steps) {
      if (s.op === "script" || s.op === "sketch") return "1.1";
      for (const k of V11_STEP_FIELDS) if (s[k] !== undefined && s[k] !== null) return "1.1";
    }
  return "1.0";
}

/**
 * El árbol tal como sale del cliente: si declara `1.0` y usa piezas de 1.1 se sube a `1.1` (el
 * backend rechaza lo contrario con `requiere_optree_1_1`). Un árbol sin piezas nuevas no se toca; el
 * backend vuelve a escribir la versión mínima al guardar, así que un 1.0 sigue byte a byte.
 */
export function withRequiredVersion(tree: OpTree): OpTree {
  return tree.optree_schema_version === "1.0" && requiredVersion(tree) === "1.1" ? { ...tree, optree_schema_version: "1.1" } : tree;
}
