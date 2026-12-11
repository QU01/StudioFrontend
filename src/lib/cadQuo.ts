// cadQuo (CV-6) — lógica pura de QUO en el CAD nuevo, sin React ni DOM:
//
// - `parseRefImpact`: el informe `ref_impact` que llega del backend en la propuesta de QUO (o en el
//   payload de `cad_script_edit`) es dato externo: se valida campo a campo y lo que no encaja se
//   descarta (nunca se inventa un estado).
// - `cameraView` y `cadContext`: la vista y la selección que se adjuntan al mensaje a QUO. Sólo
//   datos tipados (paso, tipo, referencia con selector o huella, etiqueta); ningún índice de
//   topología. El backend lo vuelve a validar contra el borrador antes de que entre al turno.

export type RefVerdict = "conserva" | "aproximada" | "perdida" | "sin_evaluar" | "por_selector";

export interface RefImpactRef {
  at: string;
  status: RefVerdict;
  before?: RefVerdict;
  c_mm?: number;
  n_deg?: number;
  ambigua?: boolean;
  motivo?: string;
}

export interface RefImpactStep {
  step_id: string;
  op: string | null;
  verdict: RefVerdict;
  refs: RefImpactRef[];
  /** Estado del paso en el árbol propuesto si la operación falla o no hace nada (`error`, `noop`…). */
  failing: string | null;
}

const FAILING = ["error", "invalid", "empty", "noop"];

export interface RefImpact {
  status: "ok" | "not_computed";
  motivo: string | null;
  steps: RefImpactStep[];
  counts: Record<RefVerdict, number>;
  toRepick: string[];
}

export const REF_VERDICTS: readonly RefVerdict[] = ["conserva", "por_selector", "aproximada", "sin_evaluar", "perdida"];
const STEP_ID_RE = /^[a-z][a-z0-9_-]{0,31}$/;

const isVerdict = (v: unknown): v is RefVerdict => typeof v === "string" && (REF_VERDICTS as readonly string[]).includes(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Informe validado, o null si no hay nada que enseñar (sin campo, forma desconocida o sin pasos). */
export function parseRefImpact(raw: unknown): RefImpact | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const counts = Object.fromEntries(REF_VERDICTS.map((k) => [k, 0])) as Record<RefVerdict, number>;
  if (r.status === "not_computed") {
    return { status: "not_computed", motivo: typeof r.motivo === "string" ? r.motivo.slice(0, 200) : null, steps: [], counts, toRepick: [] };
  }
  if (r.status !== "ok" || !Array.isArray(r.steps)) return null;
  const steps: RefImpactStep[] = [];
  for (const s of r.steps.slice(0, 200)) {
    if (!s || typeof s !== "object") continue;
    const row = s as Record<string, unknown>;
    if (typeof row.step_id !== "string" || !STEP_ID_RE.test(row.step_id) || !isVerdict(row.verdict)) continue;
    const refs: RefImpactRef[] = [];
    for (const x of Array.isArray(row.refs) ? row.refs.slice(0, 50) : []) {
      if (!x || typeof x !== "object") continue;
      const e = x as Record<string, unknown>;
      if (!isVerdict(e.status)) continue;
      const ref: RefImpactRef = { at: typeof e.at === "string" ? e.at.slice(0, 40) : "refs", status: e.status };
      if (isVerdict(e.before)) ref.before = e.before;
      if (finite(e.c_mm)) ref.c_mm = e.c_mm;
      if (finite(e.n_deg)) ref.n_deg = e.n_deg;
      if (e.ambigua === true) ref.ambigua = true;
      if (typeof e.motivo === "string") ref.motivo = e.motivo.slice(0, 80);
      refs.push(ref);
    }
    const failing = typeof row.step_status === "string" && FAILING.includes(row.step_status) ? row.step_status : null;
    steps.push({ step_id: row.step_id, op: typeof row.op === "string" ? row.op : null, verdict: row.verdict, refs, failing });
    counts[row.verdict] += 1;
  }
  if (!steps.length) return null;
  return { status: "ok", motivo: null, steps, counts, toRepick: steps.filter((s) => s.verdict === "perdida").map((s) => s.step_id) };
}

// ── Contexto del visor para el mensaje a QUO ─────────────────────────────────────

export type Vec3 = [number, number, number];

export interface CadCameraView {
  position: Vec3;
  direction: Vec3;
  up: Vec3;
  projection: "perspective" | "orthographic";
  target?: Vec3;
}

export interface CadSelectionItem {
  step_id: string;
  kind: "face" | "edge" | "vertex";
  /** Selector textual o huella, tal como la devolvió `/select/translate` (regla fija del ADR §5). */
  ref: { selector: string } | { fp: Record<string, unknown> };
  label: string;
}

export interface CadContextPayload {
  draft_id: string;
  rev: number;
  selection?: CadSelectionItem[];
  view?: CadCameraView;
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

function vec(v: readonly number[] | null | undefined, unit = false): Vec3 | null {
  if (!v || v.length !== 3 || !v.every((x) => Number.isFinite(x) && Math.abs(x) <= 1e6)) return null;
  let out: Vec3 = [v[0], v[1], v[2]];
  if (unit) {
    const n = Math.hypot(...out);
    if (n < 1e-9) return null;
    out = [out[0] / n, out[1] / n, out[2] / n];
  }
  return [r4(out[0]), r4(out[1]), r4(out[2])];
}

/** Vista de cámara saneada (números finitos, direcciones unitarias) o null. */
export function cameraView(
  position: readonly number[],
  direction: readonly number[],
  up: readonly number[],
  orthographic: boolean,
  target?: readonly number[] | null,
): CadCameraView | null {
  const p = vec(position);
  const d = vec(direction, true);
  const u = vec(up, true);
  if (!p || !d || !u) return null;
  const view: CadCameraView = { position: p, direction: d, up: u, projection: orthographic ? "orthographic" : "perspective" };
  const t = vec(target ?? null);
  if (t) view.target = t;
  return view;
}

/** Referencia de la selección: sólo selector textual o huella (sin índices, T-09-15). */
export function selectionRef(ref: unknown): CadSelectionItem["ref"] | null {
  if (!ref || typeof ref !== "object") return null;
  const r = ref as Record<string, unknown>;
  if (typeof r.selector === "string" && r.selector.trim()) return { selector: r.selector };
  if (r.fp && typeof r.fp === "object") {
    const { index: _i, face_index: _f, ...fp } = r.fp as Record<string, unknown>;
    void _i;
    void _f;
    return { fp };
  }
  return null;
}

/** Carga del campo `cad_context` del mensaje; null si no hay nada que adjuntar. */
export function cadContext(
  draftId: string,
  rev: number,
  selection: CadSelectionItem[] | null,
  view: CadCameraView | null,
): CadContextPayload | null {
  const sel = (selection ?? []).filter((s) => STEP_ID_RE.test(s.step_id.split(":")[0])).slice(0, 8);
  if (!sel.length && !view) return null;
  const out: CadContextPayload = { draft_id: draftId, rev };
  if (sel.length) out.selection = sel.map((s) => ({ ...s, label: s.label.slice(0, 60) }));
  if (view) out.view = view;
  return out;
}
