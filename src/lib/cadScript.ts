// cadScript (CV-2; CV-0-ESQUEMA-OPTREE-1.1 §2) — lógica pura del paso `script` del documento mixto.
//
//   · Lectura del paso tal como lo guarda el backend (`name`, `source`, `origin`, y los derivados
//     `marks`, `params`, `source_sha256`, `emit_mode`, que el backend recalcula en cada guardado).
//   · Estados de las marcas: el registrador del worker las nombra `"<step_id>:<marca>"`.
//   · Edición de parámetros en campos: reescribe SÓLO la línea `# quasar-params` del bloque, con la
//     misma forma que `spec.render_script_header` del backend (JSON compacto, claves ordenadas,
//     números de coma flotante con `.0`). El código del bloque no se toca.
//   · Códigos de error nuevos del worker (sólido objetivo) → clave i18n.
//
// Sin React ni DOM (se comprueba en `cadShell.check.ts`).

export const SCRIPT_HEADER_PREFIX = "# quasar-params: ";
const HEADER_SCAN_LINES = 30;

export type ScriptOriginKind = "user" | "quo" | "migrated" | "phy" | "from_generator";

export interface ScriptParam {
  nombre: string;
  unidad: string;
  default: number;
  min?: number | null;
  max?: number | null;
  requerido?: boolean;
  descripcion?: string;
}

export interface ScriptMark {
  mark: string;
  line: number;
}

export interface ScriptStepView {
  stepId: string;
  name: string;
  source: string;
  origin: ScriptOriginKind;
  marks: ScriptMark[];
  params: ScriptParam[];
  sha: string;
  lines: number;
  topLevel: boolean;
}

const ORIGINS: readonly ScriptOriginKind[] = ["user", "quo", "migrated", "phy", "from_generator"];

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function parseParam(raw: unknown): ScriptParam | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const def = num(r.default);
  if (typeof r.nombre !== "string" || def === null) return null;
  return {
    nombre: r.nombre,
    unidad: typeof r.unidad === "string" ? r.unidad : "-",
    default: def,
    min: num(r.min),
    max: num(r.max),
    requerido: typeof r.requerido === "boolean" ? r.requerido : true,
    descripcion: typeof r.descripcion === "string" ? r.descripcion : "",
  };
}

export function isScriptStep(step: { op?: unknown } | null | undefined): boolean {
  return !!step && step.op === "script";
}

/** Vista tipada de un paso `script` (tolerante: lo que falte queda vacío). */
export function scriptStepView(step: Record<string, unknown>): ScriptStepView {
  const source = typeof step.source === "string" ? step.source : "";
  const originRaw = step.origin && typeof step.origin === "object" ? (step.origin as Record<string, unknown>).kind : null;
  const marks = Array.isArray(step.marks)
    ? step.marks
        .map((m) => (m && typeof m === "object" ? (m as Record<string, unknown>) : null))
        .filter((m): m is Record<string, unknown> => !!m && typeof m.mark === "string")
        .map((m) => ({ mark: m.mark as string, line: num(m.line) ?? 0 }))
    : [];
  return {
    stepId: typeof step.step_id === "string" ? step.step_id : "",
    name: typeof step.name === "string" ? step.name : "",
    source,
    origin: ORIGINS.includes(originRaw as ScriptOriginKind) ? (originRaw as ScriptOriginKind) : "user",
    marks,
    params: Array.isArray(step.params) ? step.params.map(parseParam).filter((p): p is ScriptParam => !!p) : [],
    sha: typeof step.source_sha256 === "string" ? step.source_sha256 : "",
    lines: source ? source.split("\n").length : 0,
    topLevel: step.emit_mode === "nivel_superior",
  };
}

/** Id de estado de una marca en el registrador del worker. */
export function markStateId(stepId: string, mark: string): string {
  return `${stepId}:${mark}`;
}

/** `"s_base:caja"` → `{stepId: "s_base", mark: "caja"}`; un id de paso → `{stepId, mark: null}`. */
export function splitStateId(id: string): { stepId: string; mark: string | null } {
  const i = id.indexOf(":");
  return i === -1 ? { stepId: id, mark: null } : { stepId: id.slice(0, i), mark: id.slice(i + 1) };
}

// ── Cabecera `# quasar-params` (espejo de `spec.render_script_header`) ─────────

function pyFloat(v: number): string {
  if (Number.isInteger(v)) return `${v}.0`;
  return String(v);
}

function pyValue(key: string, v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") return key === "default" || key === "min" || key === "max" ? pyFloat(v) : String(v);
  return JSON.stringify(v);
}

/** Una línea determinista, como el backend: `{"params":[{…claves ordenadas…}]}`. */
export function renderScriptHeader(params: readonly ScriptParam[]): string {
  const items = params.map((p) => {
    const full: Record<string, unknown> = {
      default: p.default,
      descripcion: p.descripcion ?? "",
      max: p.max ?? null,
      min: p.min ?? null,
      nombre: p.nombre,
      requerido: p.requerido ?? true,
      unidad: p.unidad,
    };
    return "{" + Object.keys(full).sort().map((k) => `${JSON.stringify(k)}:${pyValue(k, full[k])}`).join(",") + "}";
  });
  return `${SCRIPT_HEADER_PREFIX}{"params":[${items.join(",")}]}`;
}

/** Reescribe SÓLO la cabecera del bloque (la inserta arriba si no había). */
export function rewriteScriptHeader(source: string, params: readonly ScriptParam[]): string {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const line = renderScriptHeader(params);
  for (let i = 0; i < Math.min(lines.length, HEADER_SCAN_LINES); i++) {
    if (lines[i].startsWith(SCRIPT_HEADER_PREFIX)) {
      lines[i] = line;
      return lines.join("\n");
    }
  }
  return `${line}\n${lines.join("\n")}`;
}

/** Problema de un valor en su rango (null = válido). */
export function paramValueProblem(p: ScriptParam, value: number): "nan" | "min" | "max" | null {
  if (!Number.isFinite(value)) return "nan";
  if (p.min !== null && p.min !== undefined && value < p.min) return "min";
  if (p.max !== null && p.max !== undefined && value > p.max) return "max";
  return null;
}

/** Cambia el valor por defecto de un parámetro del bloque y devuelve el `source` nuevo (o null si no vale). */
export function setScriptParamDefault(view: ScriptStepView, nombre: string, value: number): string | null {
  const p = view.params.find((x) => x.nombre === nombre);
  if (!p || paramValueProblem(p, value)) return null;
  const params = view.params.map((x) => (x.nombre === nombre ? { ...x, default: value } : x));
  return rewriteScriptHeader(view.source, params);
}

// ── Errores del documento mixto ────────────────────────────────────────────────

const STEP_ERROR_CODES = new Set(["falta_solido_objetivo", "solido_objetivo_perdido", "sandbox_violation"]);

/** Pista traducible para un código de error del worker propio de 1.1 (o null). */
export function scriptErrorHintKey(code: string): string | null {
  return STEP_ERROR_CODES.has(code) ? `cad.scriptStep.errors.${code}` : null;
}
