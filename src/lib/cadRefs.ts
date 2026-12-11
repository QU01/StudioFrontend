// cadRefs (CV-3) — referencias a caras, aristas y vértices (optree/1.1 §3, ADR 0021 §5).
//
// Lógica pura, sin React ni DOM (comprobada por `cadShell.check.ts` / `check-cad-shell.sh`):
//   · forma de una referencia (`{selector}` o `{fp: huella}`) y lectura/escritura en el campo del
//     paso (`refs`, `face_ref`, `points_refs`, `axis_ref`) — nunca un índice (T-09-15);
//   · estado por paso a partir de la respuesta del worker (`refs[]` + `steps[].status`):
//     `coincide` · `aproximada` (con la diferencia medida) · `perdida` · `skipped`;
//   · «Aceptar así» (reescribe la huella con la del candidato que devolvió el worker);
//   · huella de sólido (`solid_ref`) a partir del inventario del preview (contrato CV-2 §6.6);
//   · árbol truncado antes de un paso (el estado sobre el que se elige, `of_step: previous`).

import { transformSlotVisible } from "./cadTransform";

// Tipos estructurales mínimos (sin importar `cadGenerators`, que arrastra alias de módulo que la
// comprobación pura no resuelve): `CadStep` y `OpTree` encajan en ellos.
export interface StepLike {
  step_id: string;
  op: string;
  enabled?: boolean;
  [field: string]: unknown;
}
export interface TreeLike {
  bodies: Array<{ name: string; steps: StepLike[] }>;
}
type CadStep = StepLike;

export type RefKind = "face" | "edge" | "vertex";
export type RefStatus = "coincide" | "aproximada" | "perdida";

export interface CadFingerprintState {
  bbox: number[][];
  n_faces?: number | null;
  n_edges?: number | null;
  n_family?: number | null;
  n_near?: number | null;
  step_id?: string | null;
}

export interface CadFingerprint {
  kind: RefKind;
  geom: string;
  center: number[];
  dir?: number[] | null;
  dir_signed?: boolean;
  size: number;
  radius?: number | null;
  state?: CadFingerprintState;
}

export type CadRef = { selector: string } | { fp: CadFingerprint };

/** Fila de `refs[]` del preview (worker, `refs.report`): sólo números y listas cerradas. */
export interface CadRefRow {
  step_id: string;
  /** `"refs.0"`, `"face_ref"`, `"points_refs.2"`, `"axis_ref"`. */
  at?: string | null;
  status: RefStatus;
  ambigua?: boolean;
  topology_changed?: boolean;
  kind?: string | null;
  geom?: string | null;
  c_mm?: number | null;
  n_deg?: number | null;
  s_rel?: number | null;
  r_rel?: number | null;
  selector?: string;
  motivo?: string;
  /** Huella nueva del candidato elegido (`aproximada`/`coincide`): para «Aceptar así». */
  candidate?: CadFingerprint;
  /** Mejor candidato de fuera de tolerancia (`perdida`): para «Aquí estaba». */
  nearest?: CadFingerprint;
}

/** Campos de referencia y si guardan una lista o una sola referencia. */
export const REF_FIELDS: Readonly<Record<string, "list" | "one">> = {
  refs: "list",
  points_refs: "list",
  face_ref: "one",
  axis_ref: "one",
  point_ref: "one",
};

export function isRefField(field: string): boolean {
  return field in REF_FIELDS;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function finiteList(v: unknown, n: number): v is number[] {
  return Array.isArray(v) && v.length === n && v.every((x) => typeof x === "number" && Number.isFinite(x));
}

/** ¿Tiene la forma de una referencia? (defensa: nada que no sea selector o huella entra al paso). */
export function isRef(v: unknown): v is CadRef {
  if (!isRecord(v)) return false;
  const keys = Object.keys(v);
  if (keys.length !== 1) return false;
  if (keys[0] === "selector") return typeof v.selector === "string" && v.selector.trim() !== "";
  if (keys[0] !== "fp" || !isRecord(v.fp)) return false;
  const fp = v.fp;
  if ("index" in fp || "face_index" in fp) return false;
  return (fp.kind === "face" || fp.kind === "edge" || fp.kind === "vertex") && typeof fp.geom === "string"
    && finiteList(fp.center, 3) && typeof fp.size === "number" && Number.isFinite(fp.size);
}

export function refKind(ref: CadRef): RefKind | null {
  if ("fp" in ref) return ref.fp.kind;
  const last = ref.selector.split(").").pop() ?? ref.selector;
  if (last.startsWith("faces(")) return "face";
  if (last.startsWith("edges(")) return "edge";
  if (last.startsWith("vertices(")) return "vertex";
  return null;
}

export function refGeom(ref: CadRef): string | null {
  return "fp" in ref ? ref.fp.geom : null;
}

/** Referencias que guarda el campo `field` del paso (un `selector` 1.0 cuenta como una). */
export function refsAt(step: CadStep | null | undefined, field: string): CadRef[] {
  if (!step) return [];
  const value = step[field];
  if (REF_FIELDS[field] === "list") {
    if (Array.isArray(value)) return value.filter(isRef);
    if (field === "refs" && typeof step.selector === "string" && step.selector.trim()) return [{ selector: step.selector }];
    return [];
  }
  return isRef(value) ? [value] : [];
}

/**
 * Parche para `updateStep` que deja `refs` en el campo. Para `refs` borra el `selector` (el
 * modelo exige exactamente uno de los dos); para `face_ref`/`points_refs` borra el `plane`.
 * Una lista vacía vuelve a dejar el campo sin valor (`null` ⇒ `updateStep` borra la clave).
 */
export function refsPatch(field: string, refs: CadRef[]): Record<string, unknown> {
  const many = REF_FIELDS[field] === "list";
  const patch: Record<string, unknown> = { [field]: many ? (refs.length ? refs : field === "points_refs" ? [] : null) : (refs[0] ?? null) };
  if (field === "refs" && refs.length) patch.selector = null;
  if ((field === "face_ref" || field === "points_refs") && refs.length) patch.plane = null;
  return patch;
}

function sameRef(a: CadRef, b: CadRef): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Añade (sin repetir) o sustituye en `replaceIndex`; con `max === 1` sustituye siempre. */
export function addRef(list: CadRef[], ref: CadRef, max: number, replaceIndex: number | null = null): CadRef[] {
  if (replaceIndex !== null && replaceIndex >= 0 && replaceIndex < list.length) {
    const next = list.slice();
    next[replaceIndex] = ref;
    return next;
  }
  if (max <= 1) return [ref];
  if (list.some((r) => sameRef(r, ref))) return list.filter((r) => !sameRef(r, ref));
  return list.length >= max ? list : [...list, ref];
}

export function removeRefAt(list: CadRef[], index: number): CadRef[] {
  return list.filter((_, i) => i !== index);
}

/** `"refs.2"` → `{field: "refs", index: 2}`; `"face_ref"` → `{field: "face_ref", index: 0}`. */
export function parseAt(at: string | null | undefined): { field: string; index: number } | null {
  if (!at) return null;
  const m = /^([a-z_]+)(?:\.(\d+))?$/.exec(at);
  if (!m || !isRefField(m[1])) return null;
  return { field: m[1], index: m[2] ? Number(m[2]) : 0 };
}

export function parseRefRows(raw: unknown): CadRefRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((r): r is CadRefRow => isRecord(r) && typeof r.step_id === "string"
    && (r.status === "coincide" || r.status === "aproximada" || r.status === "perdida"));
}

export type StepRefState = "coincide" | "aproximada" | "perdida" | "skipped";

/** Estado de referencia de un paso (lo que pinta el árbol); null si el paso no resolvió nada. */
export function stepRefState(stepId: string, rows: readonly CadRefRow[], stepStatus: Readonly<Record<string, string>>): StepRefState | null {
  const status = stepStatus[stepId];
  const mine = rows.filter((r) => r.step_id === stepId);
  if (status === "unresolved" || mine.some((r) => r.status === "perdida")) return "perdida";
  if (status === "skipped") return "skipped";
  if (mine.some((r) => r.status === "aproximada")) return "aproximada";
  if (mine.length) return "coincide";
  return null;
}

/** Pasos con una referencia perdida (alimenta `not_after_lost_ref` y la barra de estado). */
export function lostReferenceSteps(rows: readonly CadRefRow[], stepStatus: Readonly<Record<string, string>>): string[] {
  const out = new Set<string>();
  for (const [id, st] of Object.entries(stepStatus)) if (st === "unresolved") out.add(id);
  for (const r of rows) if (r.status === "perdida") out.add(r.step_id);
  return [...out];
}

/** Fila del worker para la referencia `index` del campo `field` del paso. */
export function rowFor(rows: readonly CadRefRow[], stepId: string, field: string, index: number): CadRefRow | null {
  return rows.find((r) => r.step_id === stepId && (() => {
    const at = parseAt(r.at);
    return !!at && at.field === field && at.index === index;
  })()) ?? null;
}

/** «Aceptar así»: sustituye la huella por la del candidato que encontró el worker. */
export function acceptApproximate(list: CadRef[], index: number, row: CadRefRow): CadRef[] {
  if (!row.candidate || index < 0 || index >= list.length) return list;
  const fp: CadFingerprint = { ...row.candidate };
  return addRef(list, { fp }, Infinity, index);
}

// ── Texto legible (claves i18n + valores) ────────────────────────────────────

export interface RefDescription {
  /** Clave del tipo («Arista circular», «Cara plana», «Vértice»…). */
  key: string;
  /** Detalle numérico ya formateado (Ø, posición) o null. */
  detail: string | null;
  /** Selector textual cuando la referencia es un selector (detalle avanzado). */
  selector: string | null;
}

function fmt(n: number): string {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? "0" : String(r);
}

export function describeRef(ref: CadRef): RefDescription {
  const kind = refKind(ref) ?? "face";
  if ("selector" in ref) return { key: `cad.refs.kind.${kind}`, detail: null, selector: ref.selector };
  const fp = ref.fp;
  const geomKey = `cad.refs.geom.${kind}.${fp.geom}`;
  const pos = `(${fp.center.map(fmt).join(", ")})`;
  const detail = fp.radius ? `Ø ${fmt(2 * fp.radius)} mm · ${pos}` : pos;
  return { key: geomKey, detail, selector: null };
}

/** Diferencias medidas legibles: `c` en mm, radio y tamaño en %. */
export function deltaParts(row: CadRefRow): { moved: string | null; radius: string | null; size: string | null } {
  const pct = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) && v > 1e-6 ? `${v >= 0 ? "+" : ""}${fmt(v * 100)} %` : null);
  return {
    moved: typeof row.c_mm === "number" && row.c_mm > 1e-6 ? `${fmt(row.c_mm)} mm` : null,
    radius: pct(row.r_rel),
    size: pct(row.s_rel),
  };
}

// ── Slots: qué acepta cada campo ─────────────────────────────────────────────

export interface SlotLike {
  field: string;
  accepts: string[];
  geom?: string[];
  min?: number;
  max?: number;
}

/** ¿Una entidad elegida en el visor encaja en el slot? (`plane` del slot acepta caras planas). */
export function slotAccepts(slot: SlotLike, kind: RefKind | "body", geom: string | null): boolean {
  const accepts = slot.accepts.map((a) => (a === "plane" ? "face" : a));
  if (!accepts.includes(kind)) return false;
  if (kind === "body" || !slot.geom || slot.geom.includes("ANY") || geom === null) return true;
  return slot.geom.includes(geom);
}

/** Tipos de entidad que el visor deja elegir con el slot activo. */
export function slotKinds(slot: SlotLike): Array<RefKind | "body"> {
  const out = new Set<RefKind | "body">();
  for (const a of slot.accepts) {
    if (a === "face" || a === "plane") out.add("face");
    else if (a === "edge" || a === "axis") out.add("edge");
    else if (a === "vertex" || a === "point") out.add("vertex");
    else if (a === "body") out.add("body");
  }
  return [...out];
}

/** Slots que se muestran para el paso (los de `workplane` dependen de la forma del plano). */
export function visibleSlots<T extends SlotLike>(step: CadStep, slots: readonly T[]): T[] {
  // Transformaciones y ejes/puntos de referencia: el slot depende de la fuente elegida (`cadTransform`).
  if (step.op !== "workplane") return slots.filter((s) => transformSlotVisible(step, s.field));
  const pts = Array.isArray(step.points_refs);
  const angled = "axis_ref" in step || typeof step.angle === "number";
  const face = "face_ref" in step || step.plane === null || step.plane === undefined;
  return slots.filter((s) => {
    if (s.field === "points_refs") return pts;
    if (s.field === "axis_ref") return angled && !pts;
    if (s.field === "face_ref") return !pts && face;
    return true;
  });
}

// ── Sólido objetivo (CV-2 §6.6) ──────────────────────────────────────────────

export interface SolidRowLike {
  center_of_mass?: number[] | null;
  volume_mm3?: number | null;
}

/** `solid_ref` del sólido `row` del preview ANTERIOR al paso (huella de sólido, sin índices). */
export function solidRefFrom(row: SolidRowLike, bbox: { min: number[]; max: number[] } | null | undefined, nSolids: number): Record<string, unknown> | null {
  const c = row.center_of_mass;
  const v = row.volume_mm3;
  if (!finiteList(c, 3) || typeof v !== "number" || !(v > 0) || !bbox || !finiteList(bbox.min, 3) || !finiteList(bbox.max, 3)) return null;
  return { fp: { kind: "solid", center: c, size: v, state: { bbox: [bbox.min, bbox.max], n_solids: nSolids } } };
}

// ── Estado sobre el que se elige (`of_step: previous`) ───────────────────────

/** Árbol con el paso y los posteriores de su cuerpo deshabilitados + el paso anterior habilitado. */
export function treeBefore<T extends TreeLike>(tree: T, stepId: string): { tree: T; prevStepId: string } | null {
  for (let bi = 0; bi < tree.bodies.length; bi++) {
    const steps = tree.bodies[bi].steps;
    const index = steps.findIndex((s) => s.step_id === stepId);
    if (index < 0) continue;
    let prev: string | null = null;
    for (let i = index - 1; i >= 0; i--) {
      if (steps[i].enabled !== false) {
        prev = steps[i].step_id;
        break;
      }
    }
    if (!prev) return null;
    const copy: T = JSON.parse(JSON.stringify(tree));
    for (let i = index; i < copy.bodies[bi].steps.length; i++) copy.bodies[bi].steps[i].enabled = false;
    return { tree: copy, prevStepId: prev };
  }
  return null;
}

/** ¿El paso va detrás de un paso `script` habilitado de su cuerpo? (sólido objetivo, CV-2). */
export function afterScript(tree: TreeLike, stepId: string): boolean {
  for (const body of tree.bodies) {
    const index = body.steps.findIndex((s) => s.step_id === stepId);
    if (index < 0) continue;
    return body.steps.slice(0, index).some((s) => s.op === "script" && s.enabled !== false);
  }
  return false;
}
