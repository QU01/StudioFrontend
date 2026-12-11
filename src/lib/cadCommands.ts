// cadCommands (CV-1; CV-0-CATALOGO-COMANDOS §1–§5, ADR 0021 principio 1) — el catálogo ÚNICO de
// comandos del CAD tal como lo sirve `GET /api/cad-generators/schema`, y todo lo que se deriva de
// él: la cinta por pestañas, el menú contextual, la condición de habilitado y el mapa de atajos.
//
// Reglas que este módulo encarna:
//   · El cliente NO declara comandos. Las operaciones salen de `optree_schema.$defs[op]["x-cad"]`
//     (`command`, `slots`, `handle`, `enabled_when`) y los comandos de interfaz de
//     `x-cad-ui-commands` (nivel superior de la respuesta; también se acepta dentro de
//     `optree_schema`). Lo que el cliente sí fija es el ORDEN de pestañas y grupos (maquetación
//     del lienzo, §4) y el juego de iconos (`cadIcons.ts`).
//   · Si el schema no trae los metadatos, `parseCommandCatalog` lo dice (`status`) y la cinta
//     degrada de forma visible; nunca se inventa un comando.
//   · Puro: sin React, sin DOM, sin imports con `@/` (se compila suelto en check-cad-shell.sh).

/** Fase de la interfaz que implementa este cliente: los comandos de fases posteriores no se pintan. */
export const CLIENT_PHASE = "CV-6";

/** `script` y `tree` existen en el catálogo de CV-2 (paso de script, fila del árbol con foco): en CV-1 nunca están activos. */
export type ShortcutScope = "global" | "model" | "sketch" | "script" | "tree";
export const SHORTCUT_SCOPES: readonly ShortcutScope[] = ["global", "model", "sketch", "script", "tree"];

export interface CadCommandSlot {
  field: string;
  accepts: string[];
  geom?: string[];
  min?: number;
  max?: number;
  label_key?: string;
  expand?: string;
  of_step?: string;
}

export interface CadCommandHandle {
  field: string;
  kind: string;
  anchor?: string;
  unit?: string;
}

export interface CadEnabledWhen {
  when: string;
  reason_key: string;
}

export interface CadCommand {
  id: string;
  kind: "op" | "ui";
  /** Operación del árbol (`kind: "op"`). */
  op?: string;
  /** Acción que despacha el cliente (`kind: "ui"`). */
  action?: string;
  /** Valores iniciales de una variante (`op.extrude.cut` ⇒ `{mode: "cut"}`). */
  preset?: Record<string, unknown>;
  /** Id del comando del que esta entrada es variante (va en el desplegable de su botón). */
  variantOf?: string;
  label_key: string;
  help_key?: string;
  keywords_key?: string;
  icon: string;
  tab: string;
  group: string;
  order: number;
  shortcut: string | null;
  /** Atajos alternativos del mismo comando (`shortcuts_alt`: Rehacer = Mod+Y y Mod+Shift+Z). */
  shortcutsAlt: string[];
  scope: ShortcutScope;
  in_ribbon: boolean;
  overflow: boolean;
  contexts: string[];
  phase: string;
  enabled_when: CadEnabledWhen[];
  slots: CadCommandSlot[];
  handle: CadCommandHandle | null;
}

export type CatalogStatus = "ok" | "partial" | "missing";

export interface CadCommandCatalog {
  /** Todos los comandos válidos (de cualquier fase), variantes ya expandidas. */
  commands: CadCommand[];
  /** `ok` = operaciones y comandos de interfaz con metadatos; `missing` = ninguno. */
  status: CatalogStatus;
  /** Operaciones del schema sin `x-cad.command` (la cinta no las pinta). */
  opsWithoutCommand: string[];
  uiCommandsMissing: boolean;
  /** Entradas descartadas por no cumplir la forma del catálogo (texto técnico, no de usuario). */
  problems: string[];
}

// ── Utilidades ────────────────────────────────────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}

function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

/** Número de una fase `CV-<n>`; null si no tiene esa forma. */
export function phaseNumber(phase: string): number | null {
  const m = /^CV-(\d+)$/.exec(phase.trim());
  return m ? Number(m[1]) : null;
}

/** El comando ya es visible en esta versión del cliente (fase ≤ `CLIENT_PHASE`). */
export function phaseVisible(cmd: Pick<CadCommand, "phase">, clientPhase: string = CLIENT_PHASE): boolean {
  const a = phaseNumber(cmd.phase);
  const b = phaseNumber(clientPhase);
  return a !== null && b !== null && a <= b;
}

function parseScope(v: unknown): ShortcutScope | null {
  return typeof v === "string" && (SHORTCUT_SCOPES as readonly string[]).includes(v) ? (v as ShortcutScope) : null;
}

/**
 * Ámbito del atajo. El catálogo fija los ámbitos por fila (§5) pero la forma JSON de `command`
 * no lo traía: CV-2 sirve `shortcut_scope` (también se acepta `scope`); si falta se deriva —
 * `in_context:sketch` o una operación de la pestaña Boceto ⇒ `sketch`; el resto ⇒ `model`.
 */
function deriveScope(raw: Record<string, unknown>, tab: string, kind: "op" | "ui", enabled: CadEnabledWhen[]): ShortcutScope {
  const explicit = parseScope(raw.shortcut_scope) ?? parseScope(raw.scope);
  if (explicit) return explicit;
  if (enabled.some((e) => e.when === "in_context:sketch")) return "sketch";
  if (kind === "op" && tab === "sketch") return "sketch";
  return "model";
}

function parseEnabled(v: unknown, problems: string[], where: string): CadEnabledWhen[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) {
    problems.push(`${where}: enabled_when no es una lista`);
    return [];
  }
  const out: CadEnabledWhen[] = [];
  for (const e of v) {
    if (isRecord(e) && str(e.when) && str(e.reason_key)) out.push({ when: e.when as string, reason_key: e.reason_key as string });
    else problems.push(`${where}: condición sin when/reason_key`);
  }
  return out;
}

function parseSlots(v: unknown): CadCommandSlot[] {
  if (!Array.isArray(v)) return [];
  const out: CadCommandSlot[] = [];
  for (const s of v) {
    if (!isRecord(s) || !str(s.field)) continue;
    out.push({
      field: s.field as string,
      accepts: strList(s.accepts),
      geom: Array.isArray(s.geom) ? strList(s.geom) : undefined,
      min: typeof s.min === "number" ? s.min : undefined,
      max: typeof s.max === "number" ? s.max : undefined,
      label_key: str(s.label_key) ?? undefined,
      expand: str(s.expand) ?? undefined,
      of_step: str(s.of_step) ?? undefined,
    });
  }
  return out;
}

function parseHandle(v: unknown): CadCommandHandle | null {
  if (!isRecord(v) || !str(v.field) || !str(v.kind)) return null;
  return { field: v.field as string, kind: v.kind as string, anchor: str(v.anchor) ?? undefined, unit: str(v.unit) ?? undefined };
}

/** Campos comunes de `command` (op) o de una entrada de `x-cad-ui-commands` (ui). */
function parseCommon(
  raw: Record<string, unknown>,
  kind: "op" | "ui",
  labelKey: string | null,
  enabled: CadEnabledWhen[],
  problems: string[],
  where: string,
): Omit<CadCommand, "kind" | "op" | "action" | "slots" | "handle"> | null {
  const id = str(raw.id);
  const icon = str(raw.icon);
  // Los comandos de interfaz que viven fuera de la cinta (barra de aplicación, de estado, menú…)
  // llegan con `tab`/`group` nulos (`places` dice dónde): nunca van a la cinta.
  const tab = str(raw.tab) ?? "";
  const group = str(raw.group) ?? "";
  const phase = str(raw.phase) ?? CLIENT_PHASE;
  if (!id || !icon || !labelKey || (kind === "op" && (!tab || !group))) {
    problems.push(`${where}: faltan id/icon/tab/group/label_key`);
    return null;
  }
  if (phaseNumber(phase) === null) {
    problems.push(`${where}: fase ${phase} no reconocida`);
    return null;
  }
  const shortcut = raw.shortcut === null || raw.shortcut === undefined ? null : str(raw.shortcut);
  // `Alt+Click` es un gesto de ratón (CV-3), no una tecla: se ignora sin queja.
  if (shortcut !== null && parseShortcut(shortcut) === null && !/click/i.test(shortcut)) problems.push(`${where}: atajo ${shortcut} no reconocido (se ignora)`);
  const alt = strList(raw.shortcuts_alt).filter((a) => parseShortcut(a) !== null);
  return {
    id,
    label_key: labelKey,
    help_key: str(raw.help_key) ?? undefined,
    keywords_key: str(raw.keywords_key) ?? undefined,
    icon,
    tab,
    group,
    order: typeof raw.order === "number" && Number.isFinite(raw.order) ? raw.order : 1000,
    shortcut: shortcut !== null && parseShortcut(shortcut) !== null ? shortcut : null,
    shortcutsAlt: alt,
    scope: deriveScope(raw, tab, kind, enabled),
    in_ribbon: raw.in_ribbon !== false && tab !== "" && group !== "",
    overflow: raw.overflow === true,
    contexts: strList(raw.contexts),
    phase,
    enabled_when: enabled,
  };
}

/**
 * Lee el catálogo de la respuesta del schema. Acepta la respuesta entera de
 * `GET /cad-generators/schema` (con `optree_schema`) o un objeto vacío/nulo (sin schema).
 */
export function parseCommandCatalog(response: unknown): CadCommandCatalog {
  const problems: string[] = [];
  const commands: CadCommand[] = [];
  const opsWithoutCommand: string[] = [];
  const schema = isRecord(response) && isRecord(response.optree_schema) ? response.optree_schema : null;
  const defs = schema && isRecord(schema.$defs) ? schema.$defs : null;
  const catalogOps = new Set<string>();
  const rawCatalog = schema && Array.isArray(schema["x-cad-catalog"]) ? schema["x-cad-catalog"] : isRecord(response) && Array.isArray(response.catalog) ? response.catalog : [];
  for (const entry of rawCatalog) if (isRecord(entry) && str(entry.op)) catalogOps.add(entry.op as string);

  for (const op of catalogOps) {
    const def = defs ? defs[op] : null;
    const x = isRecord(def) && isRecord(def["x-cad"]) ? def["x-cad"] : null;
    const raw = x && isRecord(x.command) ? x.command : null;
    if (!x || !raw) {
      opsWithoutCommand.push(op);
      continue;
    }
    const where = `op ${op}`;
    const enabled = parseEnabled(x.enabled_when, problems, where);
    const common = parseCommon(raw, "op", str(x.label_key) ?? `cad.ops.${op}`, enabled, problems, where);
    if (!common) {
      opsWithoutCommand.push(op);
      continue;
    }
    const base: CadCommand = { ...common, kind: "op", op, slots: parseSlots(x.slots), handle: parseHandle(x.handle) };
    commands.push(base);
    if (Array.isArray(raw.variants)) {
      for (const v of raw.variants) {
        if (!isRecord(v) || !str(v.id) || !isRecord(v.preset)) {
          problems.push(`${where}: variante sin id/preset`);
          continue;
        }
        commands.push({
          ...base,
          id: v.id as string,
          label_key: str(v.label_key) ?? base.label_key,
          icon: str(v.icon) ?? base.icon,
          preset: { ...(v.preset as Record<string, unknown>) },
          variantOf: base.id,
          shortcut: null,
          shortcutsAlt: [],
        });
      }
    }
  }

  const uiRaw = isRecord(response) && Array.isArray(response["x-cad-ui-commands"])
    ? response["x-cad-ui-commands"]
    : schema && Array.isArray(schema["x-cad-ui-commands"])
      ? schema["x-cad-ui-commands"]
      : null;
  for (const raw of uiRaw ?? []) {
    if (!isRecord(raw)) continue;
    const where = `ui ${String(raw.id ?? "?")}`;
    const action = str(raw.action);
    if (!action) {
      problems.push(`${where}: sin action`);
      continue;
    }
    const enabled = parseEnabled(raw.enabled_when, problems, where);
    const common = parseCommon(raw, "ui", str(raw.label_key), enabled, problems, where);
    // Variante de otro comando de interfaz (`variant_of`): va en el desplegable de su botón, como las
    // variantes de una operación, y no lleva atajo propio.
    const variantOf = str(raw.variant_of);
    if (common) commands.push({ ...common, kind: "ui", action, slots: [], handle: null, ...(variantOf ? { variantOf, shortcut: null, shortcutsAlt: [] } : {}) });
  }

  const seen = new Set<string>();
  const unique = commands.filter((c) => {
    if (seen.has(c.id)) {
      problems.push(`id repetido ${c.id}`);
      return false;
    }
    seen.add(c.id);
    return true;
  });
  const opsWith = unique.some((c) => c.kind === "op");
  const uiMissing = uiRaw === null || !unique.some((c) => c.kind === "ui");
  const status: CatalogStatus = !opsWith && uiMissing ? "missing" : opsWithoutCommand.length > 0 || uiMissing ? "partial" : "ok";
  return { commands: unique, status, opsWithoutCommand, uiCommandsMissing: uiMissing, problems };
}

// ── Cinta ─────────────────────────────────────────────────────────────────────

/**
 * Orden de pestañas y grupos del lienzo (CV-0-CATALOGO §4). Es MAQUETACIÓN, no catálogo: un
 * comando con una pestaña o un grupo que no está aquí se pinta igualmente, al final.
 * Las etiquetas visibles son `cad.ribbon.tabs.<tab>` y `cad.ribbon.groups.<tab>_<group>`.
 */
export const TAB_ORDER: readonly string[] = ["solid", "sketch", "construct", "inspect", "view", "script"];
export const GROUP_ORDER: Readonly<Record<string, readonly string[]>> = {
  solid: ["sketch", "create", "modify", "pattern", "move", "combine", "script"],
  sketch: ["draw", "points", "modify", "constrain", "reference", "exit"],
  construct: ["plane", "axis", "insert"],
  inspect: ["measure", "analyze", "references"],
  view: ["orientation", "projection", "display", "show", "navigation"],
  script: ["script", "tree", "quo", "exit"],
};
/** Pestañas contextuales: sólo aparecen dentro de su contexto (CV-2 Script). */
export const CONTEXTUAL_TABS: readonly string[] = ["script"];

export interface RibbonButton {
  command: CadCommand;
  /** Variantes del comando (desplegable del botón). */
  variants: CadCommand[];
}
export interface RibbonGroup {
  tab: string;
  group: string;
  buttons: RibbonButton[];
  /** Comandos `overflow: true`: desplegable «Más» al final del grupo. */
  more: CadCommand[];
}
export interface RibbonTab {
  tab: string;
  contextual: boolean;
  groups: RibbonGroup[];
}

function rank(list: readonly string[] | undefined, v: string): number {
  const i = list ? list.indexOf(v) : -1;
  return i === -1 ? 999 : i;
}

/**
 * CV-4 · Boceto abierto o no. Dentro de un boceto la pestaña Boceto es la de las herramientas `sk.*`
 * (dibujar, modificar, restringir, referencia, salir) y los pasos de boceto del árbol (`op.rect`,
 * `op.circle`… y los patrones de puntos) no se lanzan: son operaciones del árbol, no entidades del
 * boceto. Fuera de un boceto es al revés: no hay `sk.*`. Así los atajos R/C/L/A/N/Mayús+S del ámbito
 * `sketch` no chocan (CV-2-RESUMEN §5.1: «en CV-4 alguien tiene que decidir cuál cede»: cede la
 * operación del árbol dentro del boceto y la herramienta fuera).
 */
export function sketchModeFilter(inSketch: boolean): (c: CadCommand) => boolean {
  return (c) => {
    if (c.id.startsWith("sk.")) return inSketch;
    if (!inSketch) return true;
    return !(c.kind === "op" && c.tab === "sketch");
  };
}

/** Comandos visibles en esta fase del cliente. */
export function visibleCommands(catalog: CadCommandCatalog, clientPhase: string = CLIENT_PHASE): CadCommand[] {
  return catalog.commands.filter((c) => phaseVisible(c, clientPhase));
}

function byPosition(a: CadCommand, b: CadCommand): number {
  return (
    rank(TAB_ORDER, a.tab) - rank(TAB_ORDER, b.tab) ||
    rank(GROUP_ORDER[a.tab], a.group) - rank(GROUP_ORDER[b.tab], b.group) ||
    a.order - b.order ||
    a.id.localeCompare(b.id)
  );
}

/** Modelo de la cinta: pestañas → grupos → botones (variantes y «Más» incluidos). */
export function ribbonModel(
  catalog: CadCommandCatalog,
  opts: { contexts?: readonly string[]; clientPhase?: string; filter?: (c: CadCommand) => boolean } = {},
): RibbonTab[] {
  const ctx = new Set(opts.contexts ?? []);
  const cmds = visibleCommands(catalog, opts.clientPhase).filter((c) => c.in_ribbon && (!opts.filter || opts.filter(c))).sort(byPosition);
  const tabs: RibbonTab[] = [];
  const tabOf = (tab: string): RibbonTab => {
    let t = tabs.find((x) => x.tab === tab);
    if (!t) {
      t = { tab, contextual: CONTEXTUAL_TABS.includes(tab), groups: [] };
      tabs.push(t);
    }
    return t;
  };
  const variants = cmds.filter((c) => c.variantOf);
  for (const c of cmds) {
    if (c.variantOf) continue;
    const tab = tabOf(c.tab);
    let g = tab.groups.find((x) => x.group === c.group);
    if (!g) {
      g = { tab: c.tab, group: c.group, buttons: [], more: [] };
      tab.groups.push(g);
    }
    if (c.overflow) g.more.push(c);
    else g.buttons.push({ command: c, variants: variants.filter((v) => v.variantOf === c.id) });
  }
  return tabs
    .filter((t) => !t.contextual || ctx.has(t.tab))
    .sort((a, b) => rank(TAB_ORDER, a.tab) - rank(TAB_ORDER, b.tab));
}

/** Ids de todo lo que la cinta pinta (botones, variantes y «Más»): la prueba de «nada se declara en el cliente». */
export function ribbonIds(tabs: RibbonTab[]): string[] {
  const out: string[] = [];
  for (const t of tabs)
    for (const g of t.groups) {
      for (const b of g.buttons) {
        out.push(b.command.id);
        for (const v of b.variants) out.push(v.id);
      }
      for (const m of g.more) out.push(m.id);
    }
  return out;
}

// ── Menú contextual ───────────────────────────────────────────────────────────

export type ContextKind = "face" | "edge" | "vertex" | "body" | "plane" | "sketch" | "step" | "script_step" | "empty";

export interface ContextMenuModel {
  /** Secciones en orden: acciones de la selección · vista · paso · destructivas (Borrar). */
  sections: CadCommand[][];
}

const DESTRUCTIVE_ACTIONS: ReadonlySet<string> = new Set(["delete"]);

/** Menú contextual de un contexto, generado de `contexts` (CV-0-CATALOGO §7). */
export function contextMenuModel(catalog: CadCommandCatalog, context: ContextKind, clientPhase?: string): ContextMenuModel {
  const cmds = visibleCommands(catalog, clientPhase).filter((c) => !c.variantOf && c.contexts.includes(context));
  const selection: CadCommand[] = [];
  const view: CadCommand[] = [];
  const step: CadCommand[] = [];
  const destructive: CadCommand[] = [];
  for (const c of cmds.sort(byPosition)) {
    if (c.kind === "ui" && c.action && DESTRUCTIVE_ACTIONS.has(c.action)) destructive.push(c);
    else if (c.kind === "ui" && c.tab === "view" && (c.action ?? "").startsWith("view.")) view.push(c);
    else if (c.kind === "ui" && context === "step") step.push(c);
    else selection.push(c);
  }
  return { sections: [selection, view, step, destructive].filter((s) => s.length > 0) };
}

// ── Condición de habilitado (§2.5) ────────────────────────────────────────────

export interface CommandEnv {
  /** Hay sólido antes del punto de inserción; null = no se sabe aún (no bloquea). */
  hasSolidBefore: boolean | null;
  hasSketchBefore: boolean;
  hasSketchPoints: boolean;
  bodies: number;
  /** Tipo de lo elegido en el visor (`face`, `body`…) si el menú se abrió sobre ello. */
  selection: string | null;
  backendAvailable: boolean;
  editable: boolean;
  /** Contexto de edición activo (`model`, `sketch`, `script`). */
  context: string;
  lostReference: boolean;
  /**
   * Estado de una acción de interfaz en este cliente: null = disponible; una clave = el motivo
   * por el que no lo está (p. ej. no hay herramienta activa para Aceptar).
   */
  actionState?: (action: string) => string | null;
}

export interface CommandState {
  enabled: boolean;
  reasonKey: string | null;
}

/** Evalúa `enabled_when` (todas deben cumplirse; la primera que falla da el motivo). */
export function commandState(cmd: CadCommand, env: CommandEnv): CommandState {
  if (cmd.kind === "ui" && cmd.action && env.actionState) {
    const reason = env.actionState(cmd.action);
    if (reason) return { enabled: false, reasonKey: reason };
  }
  for (const cond of cmd.enabled_when) {
    if (!conditionHolds(cond.when, cmd, env)) return { enabled: false, reasonKey: cond.reason_key };
  }
  return { enabled: true, reasonKey: null };
}

function conditionHolds(when: string, cmd: CadCommand, env: CommandEnv): boolean {
  switch (when) {
    case "has_solid_before":
      return env.hasSolidBefore !== false;
    case "has_sketch_before":
      return env.hasSketchBefore;
    case "has_sketch_points":
      return env.hasSketchPoints;
    case "bodies_ge_2":
      return env.bodies >= 2;
    case "selection_matches_slot": {
      const slot = cmd.slots[0];
      return env.selection === null || !slot || slot.accepts.includes(env.selection);
    }
    case "not_after_lost_ref":
      return !env.lostReference;
    case "backend_available":
      return env.backendAvailable;
    case "editable":
      return env.editable;
    default:
      if (when.startsWith("in_context:")) return env.context === when.slice("in_context:".length);
      // Condición que este cliente aún no sabe evaluar: se apaga con el motivo que manda el
      // backend (honesto) en vez de habilitar algo que quizá no aplica.
      return false;
  }
}

/** Fila mínima del árbol que necesita `insertionEnv` (subconjunto de `StepSummary`). */
export interface InsertionRow {
  step_id: string;
  op: string;
  category: string | null;
  body: string;
  index: number;
  enabled: boolean;
}

/**
 * Lo que hay antes del punto de inserción (tras `afterStepId` en `body`, o al final de `body`):
 * boceto previo, puntos de patrón y sólido según el estado geométrico del worker
 * (`stepStatus`: `ok`/`noop`/`invalid`/`empty` ⇒ hubo sólido; `sketch` ⇒ aún no). Sin estado
 * del worker `hasSolidBefore` queda en null y no bloquea.
 */
export function insertionEnv(
  rows: readonly InsertionRow[],
  body: string,
  afterStepId: string | null,
  stepStatus: Readonly<Record<string, string>>,
): Pick<CommandEnv, "hasSolidBefore" | "hasSketchBefore" | "hasSketchPoints"> {
  const inBody = rows.filter((r) => r.body === body).sort((a, b) => a.index - b.index);
  const at = afterStepId === null ? -1 : inBody.findIndex((r) => r.step_id === afterStepId);
  const before = inBody.slice(0, at === -1 ? inBody.length : at + 1).filter((r) => r.enabled);
  const prev = before[before.length - 1];
  let solid: boolean | null = null;
  for (const r of before) {
    const s = stepStatus[r.step_id];
    if (s === "ok" || s === "noop" || s === "invalid" || s === "empty") solid = true;
    else if (s === "sketch" && solid === null) solid = false;
  }
  if (before.length === 0) solid = false;
  return {
    hasSolidBefore: solid,
    hasSketchBefore: prev?.category === "sketch",
    hasSketchPoints: prev?.category === "pattern",
  };
}

// ── Atajos (§5) ───────────────────────────────────────────────────────────────

export interface KeyChord {
  key: string;
  mod: boolean;
  shift: boolean;
  alt: boolean;
}

const NAMED_KEYS: Readonly<Record<string, string>> = {
  enter: "Enter",
  intro: "Enter",
  return: "Enter",
  escape: "Escape",
  esc: "Escape",
  delete: "Delete",
  supr: "Delete",
  del: "Delete",
  backspace: "Backspace",
  end: "End",
  fin: "End",
  home: "Home",
  inicio: "Home",
  tab: "Tab",
  space: "Space",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
};

function normalizeKey(raw: string): string | null {
  const k = raw.trim();
  if (k.length === 1) return /[a-z0-9]/i.test(k) ? k.toUpperCase() : k;
  if (/^f([1-9]|1[0-2])$/i.test(k)) return k.toUpperCase();
  return NAMED_KEYS[k.toLowerCase()] ?? null;
}

/** «Mod+Shift+Z», «Shift+1», «F2», «Enter», «E» ⇒ acorde; null si no se reconoce. */
export function parseShortcut(s: string): KeyChord | null {
  const parts = s.split("+").map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const chord: KeyChord = { key: "", mod: false, shift: false, alt: false };
  for (const p of parts.slice(0, -1)) {
    const m = p.toLowerCase();
    if (m === "mod" || m === "ctrl" || m === "cmd" || m === "meta") chord.mod = true;
    else if (m === "shift" || m === "mayús" || m === "mayus") chord.shift = true;
    else if (m === "alt" || m === "option") chord.alt = true;
    else return null;
  }
  const key = normalizeKey(parts[parts.length - 1]);
  if (!key) return null;
  chord.key = key;
  return chord;
}

export function chordId(c: KeyChord): string {
  return `${c.mod ? "Mod+" : ""}${c.alt ? "Alt+" : ""}${c.shift ? "Shift+" : ""}${c.key}`;
}

/** Datos de un `KeyboardEvent` que importan (para no depender del DOM aquí). */
export interface KeyEventLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** Acorde de un evento de teclado. Letras y dígitos por `code` (Mayús+1 da «!» en `key`). */
export function chordFromEvent(e: KeyEventLike, isMac = false): KeyChord | null {
  let key: string | null = null;
  const code = e.code ?? "";
  const letter = /^Key([A-Z])$/.exec(code);
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(code);
  if (letter) key = letter[1];
  else if (digit) key = digit[1];
  else key = normalizeKey(e.key === " " ? "space" : e.key);
  if (!key) return null;
  return { key, mod: isMac ? e.metaKey : e.ctrlKey, shift: e.shiftKey, alt: e.altKey };
}

export interface ShortcutConflict {
  scope: ShortcutScope;
  chord: string;
  ids: string[];
}

export interface ShortcutMap {
  byScope: Record<ShortcutScope, Map<string, CadCommand>>;
  conflicts: ShortcutConflict[];
}

/** Mapa de atajos por ámbito; un atajo repetido en el mismo ámbito es un conflicto (§5). */
export function shortcutMap(commands: readonly CadCommand[]): ShortcutMap {
  const byScope: Record<ShortcutScope, Map<string, CadCommand>> = { global: new Map(), model: new Map(), sketch: new Map(), script: new Map(), tree: new Map() };
  const clash = new Map<string, ShortcutConflict>();
  const entries = commands.flatMap((c) => [c.shortcut, ...c.shortcutsAlt].filter((s): s is string => !!s).map((s) => ({ c, s })));
  for (const { c, s } of entries) {
    const chord = parseShortcut(s);
    if (!chord) continue;
    const id = chordId(chord);
    const prev = byScope[c.scope].get(id);
    if (prev) {
      const k = `${c.scope}|${id}`;
      const conflict = clash.get(k) ?? { scope: c.scope, chord: id, ids: [prev.id] };
      conflict.ids.push(c.id);
      clash.set(k, conflict);
      continue;
    }
    byScope[c.scope].set(id, c);
  }
  return { byScope, conflicts: [...clash.values()] };
}

/** Ámbitos activos por prioridad: dentro de un boceto `sketch` gana a `model`; `global` siempre. */
export function activeScopes(context: string): ShortcutScope[] {
  if (context === "sketch") return ["sketch", "model", "global"];
  // CV-2: con un paso de script abierto, `script` (Ejecutar, Cerrar) gana a `model`.
  if (context === "script") return ["script", "model", "global"];
  return ["model", "global"];
}

/** Comando del atajo, o null. `typing` = el foco está en un campo de texto o en el editor de código. */
export function resolveShortcut(map: ShortcutMap, chord: KeyChord, scopes: readonly ShortcutScope[], typing: boolean): CadCommand | null {
  // Con el foco en un campo manda el campo: ningún atajo sin modificador (ni Intro ni Esc).
  if (typing && !chord.mod) return null;
  const id = chordId(chord);
  for (const s of scopes) {
    const hit = map.byScope[s].get(id);
    if (hit) return hit;
  }
  return null;
}

/** Texto visible de un atajo («Ctrl+Mayús+Z», «⌘Z»). `labels` trae los nombres traducidos. */
export function formatShortcut(s: string, labels: { mod: string; shift: string; alt: string; keys?: Readonly<Record<string, string>> }): string {
  const c = parseShortcut(s);
  if (!c) return s;
  const parts: string[] = [];
  if (c.mod) parts.push(labels.mod);
  if (c.alt) parts.push(labels.alt);
  if (c.shift) parts.push(labels.shift);
  parts.push(labels.keys?.[c.key] ?? c.key);
  return parts.join("+");
}
