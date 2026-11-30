// Cotas de boceto LIGADAS a un parámetro que ya existe (`dimensions[].link`).
//
// Una cota ligada toma el valor de un parámetro del documento —un promovido, un parámetro de un
// bloque de script o la cota con nombre de un boceto— y lo sigue: cuando ese parámetro cambia, el
// boceto se vuelve a resolver AQUÍ, en el cliente, y se reescribe su geometría. El backend no
// resuelve bocetos: su compilador emite una guarda que corta la ejecución si el parámetro llega
// con otro valor (una campaña no puede variarlo), así que nunca sale geometría desfasada sin aviso.
//
// Lógica pura (sin React): `sketchLinkValues` da los valores a los que se puede ligar y
// `syncSketchLinks` pone al día todos los bocetos de un árbol tras una edición.

import { sketchContours, sketchFromStep, sketchStepFields, type SketchModel } from "./cadSketchModel";
import { solveSketch } from "./cadSketchSolver";

/** Problemas de contorno que impiden guardar un boceto (los mismos que bloquean «Finalizar»). */
const BLOCKING: ReadonlySet<string> = new Set(["abierto", "ramificado", "cruce", "isla", "vacio", "demasiados"]);

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const same = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/** Lo minimo de un paso y de un arbol que este modulo necesita (`OpTree` de `cadGenerators` encaja). */
export interface LinkStep {
  op: string;
  step_id: string;
}
export interface LinkTree {
  bodies: Array<{ steps: LinkStep[] }>;
}

type RawDim = { param?: unknown; link?: unknown; value?: unknown };

function dimsOf(step: LinkStep): RawDim[] {
  const d = (step as unknown as { dimensions?: unknown }).dimensions;
  return Array.isArray(d) ? (d as RawDim[]) : [];
}

/**
 * `nombre → valor` de todo aquello a lo que una cota puede ligarse: los promovidos (`params`), los
 * parámetros numéricos de los bloques de script y las cotas con nombre de los bocetos. Con
 * `exceptStep`, las cotas con nombre de ese boceto se omiten (las da su modelo en edición).
 */
export function sketchLinkValues(tree: LinkTree, params: Readonly<Record<string, number>>, exceptStep: string | null = null): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(params)) if (isNum(v)) out[k] = v;
  for (const b of tree.bodies)
    for (const s of b.steps) {
      if (s.op === "script") {
        const ps = (s as unknown as { params?: unknown }).params;
        for (const p of Array.isArray(ps) ? (ps as Array<{ nombre?: unknown; default?: unknown }>) : [])
          if (typeof p.nombre === "string" && isNum(p.default) && !(p.nombre in out)) out[p.nombre] = p.default;
      }
      if (s.op === "sketch" && s.step_id !== exceptStep) for (const d of dimsOf(s)) if (typeof d.param === "string" && isNum(d.value)) out[d.param] = d.value;
    }
  return out;
}

/**
 * Pone en las cotas ligadas de `m` el valor de su parámetro: primero las cotas con nombre del
 * propio boceto, después `ext`. Una cota cuyo parámetro ya no existe deja de estar ligada y
 * conserva su valor (`unlinked`). No resuelve: sólo cambia valores.
 */
export function applyLinks(m: SketchModel, ext: Readonly<Record<string, number>>): { model: SketchModel; changed: boolean; unlinked: string[] } {
  const own: Record<string, number> = {};
  for (const d of m.dimensions) if (d.param) own[d.param] = d.value;
  let changed = false;
  const unlinked: string[] = [];
  const dimensions = m.dimensions.map((d) => {
    if (!d.link) return d;
    const v = d.link in own ? own[d.link] : ext[d.link];
    if (!isNum(v)) {
      unlinked.push(d.link);
      const { link: _gone, ...rest } = d;
      void _gone;
      return rest;
    }
    if (same(v, d.value)) return d;
    changed = true;
    return { ...d, value: v };
  });
  if (!changed && !unlinked.length) return { model: m, changed: false, unlinked };
  return { model: { ...m, dimensions }, changed, unlinked };
}

/** ¿Alguna cota de algún boceto del árbol (salvo `exceptStep`) sigue a `name`? */
export function isLinkTarget(tree: LinkTree, name: string, exceptStep: string | null = null): boolean {
  for (const b of tree.bodies) for (const s of b.steps) if (s.op === "sketch" && s.step_id !== exceptStep && dimsOf(s).some((d) => d.link === name)) return true;
  return false;
}

export interface LinkSyncResult<T extends LinkTree = LinkTree> {
  /** El árbol con los bocetos al día (el mismo objeto si no había nada que hacer). */
  tree: T;
  /** Bocetos que no admiten el valor nuevo: su geometría NO se cambió (`param` = el que los mueve). */
  failed: Array<{ stepId: string; param: string }>;
}

/**
 * Tras una edición del documento: cada boceto con cotas ligadas cuyo parámetro cambió se vuelve a
 * resolver y se reescribe (contornos, entidades, cotas). Si el solver no encuentra solución o el
 * resultado ya no es un boceto válido, ese boceto se deja como estaba y sale en `failed` para que
 * quien llama rechace la edición. Sin cotas ligadas devuelve el mismo árbol sin tocar nada.
 */
export function syncSketchLinks<T extends LinkTree>(tree: T, params: Readonly<Record<string, number>>): LinkSyncResult<T> {
  let hasLinks = false;
  for (const b of tree.bodies) for (const s of b.steps) if (s.op === "sketch" && dimsOf(s).some((d) => typeof d.link === "string")) hasLinks = true;
  if (!hasLinks) return { tree, failed: [] };

  const values = sketchLinkValues(tree, params);
  const failed: LinkSyncResult["failed"] = [];
  let out: T = tree;
  tree.bodies.forEach((body, bi) => {
    body.steps.forEach((step, si) => {
      if (step.op !== "sketch") return;
      const dims = dimsOf(step);
      const stale = dims.filter((d) => typeof d.link === "string" && (!isNum(values[d.link as string]) || !isNum(d.value) || !same(values[d.link as string], d.value as number)));
      if (!stale.length) return;
      const model = sketchFromStep(step as unknown as Record<string, unknown>);
      if (!model) return;
      const applied = applyLinks(model, values);
      let fields: Record<string, unknown> | null = null;
      if (!applied.changed) {
        // Sólo se soltaron cotas cuyo parámetro ya no existe: la geometría no cambia.
        fields = { dimensions: applied.model.dimensions.map((d) => ({ kind: d.kind, refs: [...d.refs], value: d.value, ...(d.param ? { param: d.param } : {}), ...(d.link ? { link: d.link } : {}) })) };
      } else {
        const res = solveSketch(applied.model);
        const contours = res.status.ok ? sketchContours(res.model) : null;
        if (!res.status.ok || !contours || contours.problems.some((p) => BLOCKING.has(p.kind))) {
          failed.push({ stepId: step.step_id, param: String(stale.find((d) => isNum(values[d.link as string]))?.link ?? stale[0].link) });
          return;
        }
        const { op: _op, ...rest } = sketchStepFields(res.model, contours.contours, res.status.dof);
        void _op;
        fields = rest;
      }
      if (out === tree) out = { ...tree, bodies: tree.bodies.map((b) => ({ ...b, steps: [...b.steps] })) } as T;
      out.bodies[bi].steps[si] = { ...step, ...fields } as LinkStep;
    });
  });
  return { tree: out, failed };
}
