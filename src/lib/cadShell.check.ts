// Aserciones de la lógica pura de la carcasa CAD de CV-1 (cadCommands, cadPalette, cadTool,
// cadRollback, cadNavigation, cadIcons) y de las claves i18n que manda el catálogo. Lo ejecuta
// `scripts/check-cad-shell.sh` (tsc a un directorio temporal + node, sin dependencias nuevas).
//
// Fixtures: `scripts/harness/fixtures/optree-schema-cv1.json` (respuesta que servirá CV-2,
// generada por `gen-optree-schema-cv1.py`) y `optree-schema.json` (respuesta REAL de hoy, sin
// metadatos de comando). Si la real ya trae `command`, las pruebas genéricas corren también sobre ella.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  activeScopes,
  chordFromEvent,
  commandState,
  contextMenuModel,
  formatShortcut,
  insertionEnv,
  parseCommandCatalog,
  parseShortcut,
  phaseVisible,
  resolveShortcut,
  ribbonIds,
  ribbonModel,
  shortcutMap,
  sketchModeFilter,
  visibleCommands,
  GROUP_ORDER,
  type CadCommand,
  type CadCommandCatalog,
  type CommandEnv,
} from "./cadCommands";
import { flattenSections, matchRanges, nextSectionStart, normalizeText, pushRecent, searchPalette, stepOrdinals, type PaletteItem } from "./cadPalette";
import { acceptTool, beginTool, canUndoInTool, cancelTool, isStale, type DocLike } from "./cadTool";
import { evaluatedCount, insertionPoint, isRolledBack, moveRollback, normalizeRollback, notEvaluated, notEvaluatedWithTool, previewUntil, rollbackAt, truncateTree, ROLLBACK_END, type Rollback } from "./cadRollback";
import { isScriptStep, markStateId, paramValueProblem, renderScriptHeader, rewriteScriptHeader, scriptErrorHintKey, scriptStepView, setScriptParamDefault, splitStateId } from "./cadScript";
import { displayFromAction, filterFromAction, mouseMapping, orthoFrustum, orthoHalfHeight, parseViewSettings, DEFAULT_VIEW } from "./cadNavigation";
import { iconShapes } from "./cadIcons";
import { acceptApproximate, addRef, afterScript, describeRef, isRef, lostReferenceSteps, parseAt, refsAt, refsPatch, removeRefAt, rowFor, slotAccepts, slotKinds, solidRefFrom, stepRefState, treeBefore, visibleSlots, type CadRef, type CadRefRow } from "./cadRefs";
import { faceOfTriangle, nextInStack, polylineDistance, stackAt, visibleAt } from "./cadPick";
import { axisSegment, axisStepOptions, parseDatums, transformFieldVisible } from "./cadTransform";
import { en } from "./i18n/en";
import { es } from "./i18n/es";

let passed = 0;
function check(name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
  } catch (err) {
    console.error(`FAIL ${name}`);
    throw err;
  }
}

const FIXTURES = resolve(process.cwd(), "scripts/harness/fixtures");
const cv1Raw: unknown = JSON.parse(readFileSync(resolve(FIXTURES, "optree-schema-cv1.json"), "utf8"));
const realRaw: unknown = JSON.parse(readFileSync(resolve(FIXTURES, "optree-schema.json"), "utf8"));
const cv1 = parseCommandCatalog(cv1Raw);
const real = parseCommandCatalog(realRaw);

function lookup(dict: unknown, path: string): unknown {
  let node: unknown = dict;
  for (const k of path.split(".")) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[k];
  }
  return node;
}

const ENV: CommandEnv = {
  hasSolidBefore: true,
  hasSketchBefore: true,
  hasSketchPoints: false,
  bodies: 2,
  selection: null,
  backendAvailable: true,
  editable: true,
  context: "model",
  lostReference: false,
};

// ── Pruebas genéricas: valen para cualquier respuesta con metadatos ─────────────
function genericCatalogChecks(label: string, cat: CadCommandCatalog): void {
  check(`${label}: la cinta sólo pinta ids del catálogo (in_ribbon y fase ≤ CV-1)`, () => {
    const tabs = ribbonModel(cat);
    const ids = ribbonIds(tabs);
    const expected = visibleCommands(cat).filter((c) => c.in_ribbon && !CONTEXTUAL(c)).map((c) => c.id);
    assert.deepEqual([...ids].sort(), [...expected].sort());
    const all = new Set(cat.commands.map((c) => c.id));
    for (const id of ids) assert.ok(all.has(id), `${id} no está en el catálogo`);
    assert.equal(new Set(ids).size, ids.length, "un comando aparece dos veces en la cinta");
  });
  check(`${label}: paleta y menús contextuales sólo con comandos del catálogo`, () => {
    const all = new Set(cat.commands.map((c) => c.id));
    for (const ctx of ["face", "edge", "body", "plane", "step", "empty"] as const)
      for (const s of contextMenuModel(cat, ctx).sections) for (const c of s) assert.ok(all.has(c.id));
  });
  check(`${label}: ningún atajo repetido dentro de un ámbito`, () => {
    // CV-4: dentro y fuera del boceto (`sketchModeFilter`), sin choques en ningún ámbito.
    assert.deepEqual(shortcutMap(visibleCommands(cat).filter(sketchModeFilter(false))).conflicts, []);
    assert.deepEqual(shortcutMap(visibleCommands(cat).filter(sketchModeFilter(true))).conflicts, []);
  });
  check(`${label}: todos los iconos existen en cadIcons`, () => {
    for (const c of cat.commands) assert.ok(iconShapes(c.icon), `icono ${c.icon} (${c.id}) sin trazo`);
  });
  check(`${label}: todas las claves i18n del catálogo resuelven en en y es`, () => {
    const keys = new Set<string>();
    // Sólo los visibles en esta fase: las claves de CV-2..CV-5 las añade la fase que los pinta.
    for (const c of visibleCommands(cat)) {
      keys.add(c.label_key);
      if (c.help_key) keys.add(c.help_key);
      if (c.keywords_key) keys.add(c.keywords_key);
      for (const e of c.enabled_when) keys.add(e.reason_key);
      for (const s of c.slots) if (s.label_key) keys.add(s.label_key);
    }
    for (const t of ribbonModel(cat)) {
      keys.add(`cad.ribbon.tabs.${t.tab}`);
      keys.add(`cad.ribbon.toolbar.${t.tab}`);
      for (const g of t.groups) keys.add(`cad.ribbon.groups.${t.tab}_${g.group}`);
    }
    const missing = [...keys].filter((k) => typeof lookup(en, k) !== "string" || typeof lookup(es, k) !== "string");
    assert.deepEqual(missing, []);
  });
}
const CONTEXTUAL = (c: CadCommand): boolean => c.tab === "script";

// ── 1 · Catálogo ────────────────────────────────────────────────────────────────
check("fixture CV-1: catálogo completo y sin problemas", () => {
  assert.equal(cv1.status, "ok");
  assert.deepEqual(cv1.problems, []);
  assert.deepEqual(cv1.opsWithoutCommand, []);
  assert.equal(cv1.commands.filter((c) => c.kind === "op" && !c.variantOf).length, 21);
  assert.ok(cv1.commands.some((c) => c.kind === "ui" && c.action === "view.fit"));
});
check("respuesta real de hoy (sin metadatos): degrada, no inventa comandos", () => {
  if (real.commands.length > 0) return; // CV-2 ya sirve metadatos: lo cubren las genéricas
  assert.equal(real.status, "missing");
  assert.ok(real.opsWithoutCommand.length >= 21);
  assert.equal(real.uiCommandsMissing, true);
  assert.deepEqual(ribbonModel(real), []);
  assert.deepEqual(contextMenuModel(real, "face").sections, []);
  assert.equal(parseCommandCatalog(null).status, "missing");
  assert.equal(parseCommandCatalog({}).commands.length, 0);
});
check("x-cad-ui-commands también se acepta dentro de optree_schema", () => {
  const r = JSON.parse(JSON.stringify(cv1Raw)) as Record<string, unknown>;
  const ui = r["x-cad-ui-commands"];
  delete r["x-cad-ui-commands"];
  (r.optree_schema as Record<string, unknown>)["x-cad-ui-commands"] = ui;
  const c = parseCommandCatalog(r);
  assert.equal(c.status, "ok");
  assert.ok(c.commands.some((x) => x.id === "ui.palette"));
});
check("entradas mal formadas se descartan con su problema, sin romper el resto", () => {
  const r = JSON.parse(JSON.stringify(cv1Raw)) as Record<string, unknown>;
  (r["x-cad-ui-commands"] as unknown[]).push({ id: "ui.x", icon: "fit", tab: "view", group: "show", label_key: "cad.ui.palette" }, { id: "ui.y", action: "y", tab: "view", group: "show", icon: "fit", label_key: "k", phase: "fase-7" });
  const c = parseCommandCatalog(r);
  assert.ok(!c.commands.some((x) => x.id === "ui.x" || x.id === "ui.y"));
  assert.equal(c.problems.length, 2);
});
genericCatalogChecks("fixture CV-1", cv1);
if (real.commands.length > 0) genericCatalogChecks("respuesta real", real);
// Instantánea opcional de otra respuesta (p. ej. la del backend de CV-2 en curso): CAD_SCHEMA_EXTRA=<ruta>.
const extraPath = process.env.CAD_SCHEMA_EXTRA;
if (extraPath) {
  const extra = parseCommandCatalog(JSON.parse(readFileSync(extraPath, "utf8")));
  console.log(`extra: estado ${extra.status}, ${extra.commands.length} comandos, problemas: ${JSON.stringify(extra.problems)}`);
  genericCatalogChecks("instantánea extra", extra);
}

// ── 2 · Cinta ───────────────────────────────────────────────────────────────────
check("cinta: pestañas y grupos en el orden del lienzo", () => {
  const tabs = ribbonModel(cv1);
  assert.deepEqual(tabs.map((t) => t.tab), ["solid", "sketch", "construct", "inspect", "view"]);
  const solid = tabs[0];
  assert.deepEqual(solid.groups.map((g) => g.group), GROUP_ORDER.solid.filter((g) => solid.groups.some((x) => x.group === g)));
  assert.deepEqual(solid.groups.map((g) => g.group), ["sketch", "create", "modify", "pattern", "combine", "script"]);
  const create = solid.groups.find((g) => g.group === "create")!;
  assert.deepEqual(create.buttons.map((b) => b.command.id), ["op.extrude", "op.revolve", "op.sweep", "op.loft"]);
  assert.deepEqual(create.more.map((c) => c.id), ["op.thread"]);
  assert.deepEqual(create.buttons[0].variants.map((v) => v.id), ["op.extrude.cut"]);
  assert.deepEqual(create.buttons[0].variants[0].preset, { mode: "cut" });
  assert.equal(create.buttons[0].variants[0].op, "extrude");
});
check("cinta: fases posteriores no se pintan; contextual Script sólo en su contexto", () => {
  const ids = ribbonIds(ribbonModel(cv1));
  // CV-6: el cliente ya es CV-6 («Convertir en operaciones» se pinta en la pestaña Script); CV-7 sigue oculto.
  assert.ok(ids.includes("ui.measure"));
  assert.ok(phaseVisible({ phase: "CV-5" }));
  assert.ok(phaseVisible({ phase: "CV-6" }));
  assert.ok(!phaseVisible({ phase: "CV-7" }));
});

// ── 3 · Menú contextual ─────────────────────────────────────────────────────────
check("contextual de cara: operaciones y vista, sin fases posteriores", () => {
  const m = contextMenuModel(cv1, "face");
  const ids = m.sections.map((s) => s.map((c) => c.id));
  // Orden de pestaña y grupo: «Nuevo boceto» (Sólido › Boceto) antes que Crear y Modificar (§7).
  assert.deepEqual(ids[0], ["ui.sketch.new", "op.thread", "op.fillet", "op.chamfer", "op.shell", "ui.measure"]); // CV-5: Medir
  assert.deepEqual(ids[1], ["ui.view.normal_to"]);
  assert.ok(ids.flat().includes("ui.measure")); // CV-5
});
check("contextual de paso: Borrar al final en su propia sección", () => {
  const m = contextMenuModel(cv1, "step");
  const last = m.sections[m.sections.length - 1];
  assert.deepEqual(last.map((c) => c.id), ["ui.delete"]);
  const flat = m.sections.flat().map((c) => c.id);
  for (const id of ["ui.edit_step", "ui.rename", "ui.suppress", "ui.rollback_here"]) assert.ok(flat.includes(id), id);
});

// ── 4 · Habilitado ──────────────────────────────────────────────────────────────
const cmd = (id: string): CadCommand => cv1.commands.find((c) => c.id === id)!;
check("enabled_when: motivo de la primera condición que falla", () => {
  assert.deepEqual(commandState(cmd("op.fillet"), ENV), { enabled: true, reasonKey: null });
  assert.deepEqual(commandState(cmd("op.fillet"), { ...ENV, hasSolidBefore: false }), { enabled: false, reasonKey: "cad.disabled.needSolid" });
  assert.equal(commandState(cmd("op.fillet"), { ...ENV, hasSolidBefore: null }).enabled, true);
  assert.equal(commandState(cmd("op.union"), { ...ENV, bodies: 1 }).reasonKey, "cad.disabled.needTwoBodies");
  assert.equal(commandState(cmd("op.extrude"), { ...ENV, hasSketchBefore: false }).reasonKey, "cad.disabled.needProfile");
  assert.equal(commandState(cmd("op.rect"), { ...ENV, editable: false }).reasonKey, "cad.disabled.readOnly");
  assert.equal(commandState(cmd("op.rect"), { ...ENV, backendAvailable: false }).reasonKey, "cad.disabled.backendUnavailable");
  const odd: CadCommand = { ...cmd("op.rect"), enabled_when: [{ when: "algo_nuevo", reason_key: "cad.disabled.notInClient" }] };
  assert.equal(commandState(odd, ENV).reasonKey, "cad.disabled.notInClient");
  const sk: CadCommand = { ...cmd("op.rect"), enabled_when: [{ when: "in_context:sketch", reason_key: "cad.disabled.onlyIn.sketch" }] };
  assert.equal(commandState(sk, ENV).enabled, false);
  assert.equal(commandState(sk, { ...ENV, context: "sketch" }).enabled, true);
  const acc = commandState(cmd("ui.accept"), { ...ENV, actionState: (a) => (a === "accept" ? "cad.disabled.noTool" : null) });
  assert.deepEqual(acc, { enabled: false, reasonKey: "cad.disabled.noTool" });
});
check("insertionEnv: boceto previo, puntos y sólido según el worker", () => {
  const rows = [
    { step_id: "wp", op: "workplane", category: "workplane", body: "a", index: 0, enabled: true },
    { step_id: "r", op: "rect", category: "sketch", body: "a", index: 1, enabled: true },
    { step_id: "e", op: "extrude", category: "solid", body: "a", index: 2, enabled: true },
    { step_id: "p", op: "rarray", category: "pattern", body: "a", index: 3, enabled: true },
  ];
  assert.deepEqual(insertionEnv(rows, "a", "r", { wp: "sketch", r: "sketch" }), { hasSolidBefore: false, hasSketchBefore: true, hasSketchPoints: false });
  assert.deepEqual(insertionEnv(rows, "a", "e", {}), { hasSolidBefore: null, hasSketchBefore: false, hasSketchPoints: false });
  assert.equal(insertionEnv(rows, "a", null, { e: "ok" }).hasSolidBefore, true);
  assert.equal(insertionEnv(rows, "a", null, {}).hasSketchPoints, true);
  assert.equal(insertionEnv(rows, "b", null, {}).hasSolidBefore, false);
});

// ── 5 · Atajos ──────────────────────────────────────────────────────────────────
check("atajos: parseo, ámbitos y prioridad del boceto", () => {
  assert.deepEqual(parseShortcut("Mod+Shift+Z"), { key: "Z", mod: true, shift: true, alt: false });
  assert.deepEqual(parseShortcut("Mayús+S"), { key: "S", mod: false, shift: true, alt: false });
  assert.equal(parseShortcut("Hyper+X"), null);
  const map = shortcutMap(visibleCommands(cv1));
  const press = (key: string, code: string, mods: Partial<{ ctrlKey: boolean; shiftKey: boolean; metaKey: boolean; altKey: boolean }> = {}) =>
    chordFromEvent({ key, code, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods })!;
  assert.equal(resolveShortcut(map, press("e", "KeyE"), activeScopes("model"), false)?.id, "op.extrude");
  assert.equal(resolveShortcut(map, press("r", "KeyR"), activeScopes("model"), false), null);
  assert.equal(resolveShortcut(map, press("r", "KeyR"), activeScopes("sketch"), false)?.id, "op.rect");
  assert.equal(resolveShortcut(map, press("s", "KeyS"), activeScopes("model"), false)?.id, "ui.palette");
  assert.equal(resolveShortcut(map, press("S", "KeyS", { shiftKey: true }), activeScopes("sketch"), false)?.id, "op.spline");
  assert.equal(resolveShortcut(map, press("!", "Digit1", { shiftKey: true }), activeScopes("model"), false)?.id, "ui.view.top");
  assert.equal(resolveShortcut(map, press("f", "KeyF"), activeScopes("model"), false)?.id, "ui.view.fit");
  // Con el foco en un campo: ninguna tecla sin modificador; Ctrl+Z sí.
  assert.equal(resolveShortcut(map, press("e", "KeyE"), activeScopes("model"), true), null);
  assert.equal(resolveShortcut(map, press("Enter", "Enter"), activeScopes("model"), true), null);
  assert.equal(resolveShortcut(map, press("z", "KeyZ", { ctrlKey: true }), activeScopes("model"), true)?.id, "ui.undo");
  assert.equal(resolveShortcut(map, press("z", "KeyZ", { metaKey: true }), activeScopes("model"), true), null);
  assert.equal(chordFromEvent({ key: "z", code: "KeyZ", ctrlKey: false, metaKey: true, shiftKey: false, altKey: false }, true)?.mod, true);
});
check("atajos: conflicto en el mismo ámbito se detecta; entre boceto y modelo no", () => {
  const a = { ...cmd("op.extrude"), id: "x.a", shortcut: "Q", scope: "model" as const };
  const b = { ...cmd("op.extrude"), id: "x.b", shortcut: "Q", scope: "model" as const };
  const c = { ...cmd("op.extrude"), id: "x.c", shortcut: "Q", scope: "sketch" as const };
  const m = shortcutMap([a, b, c]);
  assert.deepEqual(m.conflicts, [{ scope: "model", chord: "Q", ids: ["x.a", "x.b"] }]);
  assert.equal(formatShortcut("Mod+Shift+Z", { mod: "Ctrl", shift: "Mayús", alt: "Alt" }), "Ctrl+Mayús+Z");
  assert.equal(formatShortcut("Escape", { mod: "Ctrl", shift: "Mayús", alt: "Alt", keys: { Escape: "Esc" } }), "Esc");
});

// ── 6 · Paleta ──────────────────────────────────────────────────────────────────
const items: PaletteItem[] = [
  { kind: "command", id: "op.fillet", label: "Redondeo", path: "Sólido › Modificar", keywords: ["redondeo, radio, fillet", "fillet"], enabled: true, tab: "solid" },
  { kind: "command", id: "op.revolve", label: "Revolución", keywords: ["revolve"], enabled: true, tab: "solid" },
  { kind: "command", id: "op.rect", label: "Rectángulo", keywords: ["rect"], enabled: false, reason: "x", tab: "sketch" },
  { kind: "step", id: "step:fillet1", label: "Redondeo 1", keywords: ["fillet"], enabled: true },
  { kind: "param", id: "param:r_base", label: "r_base", keywords: [], enabled: true },
];
check("paleta: etiqueta, sinónimos, inglés y tildes", () => {
  assert.equal(normalizeText("  Revolución "), "revolucion");
  const s = searchPalette(items, "fillet", []);
  assert.deepEqual(s.map((x) => x.kind), ["command", "step"]);
  assert.equal(s[0].items[0].id, "op.fillet");
  assert.equal(searchPalette(items, "revolucion", [])[0].items[0].id, "op.revolve");
  assert.equal(searchPalette(items, "r_b", [])[0].kind, "param");
  assert.deepEqual(searchPalette(items, "zzz", []), []);
  assert.deepEqual(matchRanges("Revolución", "revo"), [[0, 4]]);
});
check("paleta: recientes primero y estado vacío por pestaña activa", () => {
  const s = searchPalette(items, "", ["op.rect"], { activeTab: "solid" });
  assert.deepEqual(s.map((x) => x.kind), ["recent", "command"]);
  assert.deepEqual(s[0].items.map((i) => i.id), ["op.rect"]);
  assert.deepEqual(s[1].items.map((i) => i.id), ["op.fillet", "op.revolve"]);
  const q = searchPalette(items, "re", ["op.revolve"]);
  assert.equal(q[0].kind, "recent");
  assert.ok(!q.slice(1).some((sec) => sec.items.some((i) => i.id === "op.revolve")));
  assert.deepEqual(pushRecent(["a", "b", "c", "d", "e"], "c"), ["c", "a", "b", "d", "e"]);
  assert.equal(pushRecent(["a", "b", "c", "d", "e"], "f").length, 5);
  const flat = flattenSections(s);
  assert.equal(nextSectionStart(s, 0), 1);
  assert.equal(nextSectionStart(s, flat.length - 1), 0);
  assert.equal(searchPalette(items, "e", [], { total: 2 }).flatMap((x) => x.items).length, 2);
});
check("paleta: ordinal por operación para los nombres de paso", () => {
  const o = stepOrdinals([{ step_id: "a", op: "fillet" }, { step_id: "b", op: "extrude" }, { step_id: "c", op: "fillet" }]);
  assert.deepEqual([...o.entries()], [["a", 1], ["b", 1], ["c", 2]]);
});

// ── 7 · Ciclo de herramienta ────────────────────────────────────────────────────
type T = { v: number };
const commit = (d: DocLike<T>, tree: T): DocLike<T> => ({ tree, history: [...d.history, d.tree], future: [], selectedStepId: d.selectedStepId });
const t0: T = { v: 0 };
const base: DocLike<T> = { tree: { v: 1 }, history: [t0], future: [{ v: 9 }], selectedStepId: null };
check("herramienta de crear: Aceptar = una sola entrada de deshacer", () => {
  const s = beginTool(base, "create", "f1", "op.fillet");
  let d = commit(base, { v: 2 }); // addStep
  d = { ...d, selectedStepId: "f1" };
  assert.equal(canUndoInTool(s, d), false);
  d = commit(d, { v: 3 });
  d = commit(d, { v: 4 });
  assert.equal(canUndoInTool(s, d), true);
  assert.equal(isStale(s, d), false);
  const out = acceptTool(s, d);
  assert.equal(out.changed, true);
  assert.equal(out.stale, false);
  assert.equal(out.doc.tree, d.tree);
  assert.deepEqual(out.doc.history, [t0, base.tree]);
  assert.equal(out.doc.history[1], base.tree);
  assert.deepEqual(out.doc.future, []);
  assert.equal(out.doc.selectedStepId, "f1");
});
check("Cancelar deja el documento exactamente como estaba (cero entradas)", () => {
  const s = beginTool(base, "create", "f1");
  const d = commit(commit(base, { v: 2 }), { v: 3 });
  const out = cancelTool(s, d);
  assert.equal(out.doc, base);
  assert.equal(out.doc.tree, base.tree);
  assert.equal(out.doc.history.length, base.history.length);
  assert.equal(out.doc.future, base.future);
});
check("herramienta de editar sin cambios: Aceptar no añade entrada", () => {
  const s = beginTool(base, "edit", "f1");
  const d = { ...base, selectedStepId: "f1" };
  const out = acceptTool(s, d);
  assert.equal(out.changed, false);
  assert.equal(out.doc.history.length, base.history.length);
  assert.equal(out.doc.selectedStepId, "f1");
});
check("sesión obsoleta (documento sustituido): ni Aceptar ni Cancelar tocan nada", () => {
  const s = beginTool(base, "edit", "f1");
  const replaced: DocLike<T> = { tree: { v: 7 }, history: [{ v: 6 }], future: [], selectedStepId: null };
  assert.equal(isStale(s, replaced), true);
  assert.equal(acceptTool(s, replaced).doc, replaced);
  assert.equal(cancelTool(s, replaced).stale, true);
  const undone: DocLike<T> = { tree: t0, history: [], future: [base.tree], selectedStepId: null };
  assert.equal(isStale(s, undone), true);
});

// ── 8 · Retroceso ───────────────────────────────────────────────────────────────
const rows = [
  { step_id: "a", n: 1, body: "b1" },
  { step_id: "b", n: 2, body: "b1" },
  { step_id: "c", n: 3, body: "b2" },
];
check("retroceso: posición, teclado y normalización", () => {
  assert.equal(evaluatedCount(rows, ROLLBACK_END), 3);
  const rb: Rollback = { kind: "after", stepId: "a" };
  assert.equal(evaluatedCount(rows, rb), 1);
  assert.equal(isRolledBack(rows, rb), true);
  assert.deepEqual(moveRollback(rows, rb, "down"), { kind: "after", stepId: "b" });
  assert.deepEqual(moveRollback(rows, rb, "up"), { kind: "start" });
  assert.deepEqual(moveRollback(rows, { kind: "start" }, "up"), { kind: "start" });
  assert.deepEqual(moveRollback(rows, { kind: "after", stepId: "b" }, "down"), ROLLBACK_END);
  assert.deepEqual(moveRollback(rows, rb, "end"), ROLLBACK_END);
  assert.deepEqual(rollbackAt(rows, 2), { kind: "after", stepId: "b" });
  assert.deepEqual(normalizeRollback(rows, { kind: "after", stepId: "borrado" }), ROLLBACK_END);
  assert.deepEqual(normalizeRollback(rows, { kind: "after", stepId: "c" }), ROLLBACK_END);
  assert.deepEqual([...notEvaluated(rows, rb)], ["b", "c"]);
});
check("retroceso con herramienta: el paso de la herramienta siempre se evalúa", () => {
  // Crear con el marcador tras «a»: el paso nuevo «n» queda justo debajo del marcador.
  const withNew = [rows[0], { step_id: "n", n: 2, body: "b1" }, ...rows.slice(1)];
  const rb: Rollback = { kind: "after", stepId: "a" };
  assert.deepEqual([...notEvaluated(withNew, rb)], ["n", "b", "c"]);
  assert.deepEqual([...notEvaluatedWithTool(withNew, rb, "n")], ["b", "c"]);
  // Editar un paso por debajo del marcador evalúa hasta él.
  assert.deepEqual([...notEvaluatedWithTool(rows, { kind: "start" }, "b")], ["c"]);
  assert.deepEqual([...notEvaluatedWithTool(rows, rb, null)], ["b", "c"]);
  assert.deepEqual([...notEvaluatedWithTool(rows, rb, "a")], ["b", "c"]);
});
check("retroceso: árbol truncado y punto de inserción", () => {
  const tree = { result_body: "b1", bodies: [{ name: "b1", steps: [{ step_id: "a" }, { step_id: "b", enabled: true }] }, { name: "b2", steps: [{ step_id: "c" }] }] };
  const cut = truncateTree(tree, new Set(["b", "c"]));
  assert.equal(cut.bodies[0].steps[0], tree.bodies[0].steps[0]);
  assert.equal(cut.bodies[0].steps[1].enabled, false);
  assert.equal(cut.bodies[1].steps[0].enabled, false);
  assert.equal(tree.bodies[0].steps[1].enabled, true, "el original no se toca");
  assert.equal(cut.result_body, "b1");
  assert.deepEqual(insertionPoint(rows, { kind: "after", stepId: "a" }, "c", "b1"), { body: "b1", afterStepId: "a" });
  assert.equal(insertionPoint(rows, { kind: "start" }, null, "b1"), null);
  assert.deepEqual(insertionPoint(rows, ROLLBACK_END, "c", "b1"), { body: "b2", afterStepId: "c" });
  assert.deepEqual(insertionPoint(rows, ROLLBACK_END, null, "b1"), { body: "b1", afterStepId: null });
});

// ── 9 · Navegación ──────────────────────────────────────────────────────────────
check("navegación: preajustes, ortográfica y preferencias guardadas", () => {
  assert.deepEqual(mouseMapping("solidworks", "orbit"), { LEFT: "rotate", MIDDLE: "rotate", RIGHT: "pan", zoomToCursor: false });
  assert.deepEqual(mouseMapping("fusion", "pan"), { LEFT: "pan", MIDDLE: "pan", RIGHT: "pan", zoomToCursor: true });
  assert.ok(Math.abs(orthoHalfHeight(10, 90) - 10) < 1e-9);
  assert.ok(Math.abs(orthoFrustum(10, 90, 2).right - 20) < 1e-9);
  assert.ok(orthoHalfHeight(-3, 45) > 0);
  assert.equal(displayFromAction("view.display.wireframe"), "wireframe");
  assert.equal(displayFromAction("view.display.x"), null);
  assert.equal(filterFromAction("select.filter.bodies"), "bodies");
  assert.deepEqual(parseViewSettings("basura"), DEFAULT_VIEW);
  assert.equal(parseViewSettings({ preset: "fusion", filter: "edges" }).filter, "edges", "CV-3: aristas ya se aplica");
  assert.equal(parseViewSettings({ preset: "fusion", filter: "planes" }).filter, "faces", "planos llega con CV-4");
  assert.equal(parseViewSettings({ preset: "fusion" }).preset, "fusion");
});

// ── CV-2 · paso de script (lib/cadScript) y retroceso a marcas ──────────────────
check("CV-2: el catálogo real trae op.script, la pestaña contextual Script y «Nuevo boceto»", () => {
  if (real.commands.length === 0) return;
  assert.equal(real.status, "ok");
  assert.ok(real.commands.some((c) => c.kind === "op" && c.op === "script" && c.phase === "CV-2"));
  assert.ok(real.commands.some((c) => c.kind === "ui" && c.action === "sketch.new" && c.tab === "solid" && c.group === "sketch"));
  const normal = ribbonModel(real);
  assert.ok(!normal.some((t) => t.tab === "script"), "la pestaña Script sólo con un paso de script abierto");
  const solid = normal.find((t) => t.tab === "solid")!;
  assert.deepEqual(solid.groups.find((g) => g.group === "script")!.buttons.map((b) => b.command.id), ["op.script", "ui.quo.ask"]);
  const withScript = ribbonModel(real, { contexts: ["script"] });
  const script = withScript.find((t) => t.tab === "script");
  assert.ok(script && script.contextual);
  assert.deepEqual(script.groups.map((g) => g.group), ["script", "tree", "quo", "exit"].filter((g) => script.groups.some((x) => x.group === g)));
  assert.deepEqual(activeScopes("script"), ["script", "model", "global"]);
});
check("CV-2: vista tipada del paso script, marcas y estados", () => {
  const v = scriptStepView({ op: "script", step_id: "s_base", name: "caja", source: "a\nb\nc", origin: { kind: "quo" }, marks: [{ mark: "disco", line: 2 }, { bad: 1 }], params: [{ nombre: "lado", unidad: "mm", default: 40, min: 10, max: 90 }, { nombre: 3 }], emit_mode: "nivel_superior" });
  assert.equal(v.origin, "quo");
  assert.deepEqual(v.marks, [{ mark: "disco", line: 2 }]);
  assert.equal(v.params.length, 1);
  assert.equal(v.lines, 3);
  assert.equal(v.topLevel, true);
  assert.ok(isScriptStep({ op: "script" }) && !isScriptStep({ op: "fillet" }));
  assert.deepEqual(splitStateId("s_base:disco"), { stepId: "s_base", mark: "disco" });
  assert.deepEqual(splitStateId("f1"), { stepId: "f1", mark: null });
  assert.equal(markStateId("s_base", "disco"), "s_base:disco");
  assert.equal(scriptErrorHintKey("falta_solido_objetivo"), "cad.scriptStep.errors.falta_solido_objetivo");
  assert.equal(scriptErrorHintKey("OCP.Standard_Failure"), null);
});
check("CV-2: editar un parámetro reescribe SÓLO la cabecera, como render_script_header", () => {
  const src = '# quasar-params: {"params":[{"nombre":"lado","unidad":"mm","default":40.0}]}\nimport cadquery as cq\nresult = 1\n';
  const v = scriptStepView({ op: "script", step_id: "s", name: "x", source: src, params: [{ nombre: "lado", unidad: "mm", default: 40, min: 10, max: 90 }] });
  const out = setScriptParamDefault(v, "lado", 55)!;
  // Misma línea que `spec.render_script_header` del backend (claves ordenadas, floats con .0).
  assert.equal(out.split("\n")[0], '# quasar-params: {"params":[{"default":55.0,"descripcion":"","max":90.0,"min":10.0,"nombre":"lado","requerido":true,"unidad":"mm"}]}');
  assert.deepEqual(out.split("\n").slice(1), src.split("\n").slice(1));
  assert.equal(setScriptParamDefault(v, "lado", 500), null, "fuera de rango");
  assert.equal(setScriptParamDefault(v, "otro", 1), null, "parámetro inexistente");
  assert.equal(paramValueProblem(v.params[0], Number.NaN), "nan");
  assert.equal(rewriteScriptHeader("result = 1\n", [{ nombre: "a", unidad: "-", default: 2.5 }]).split("\n")[0], '# quasar-params: {"params":[{"default":2.5,"descripcion":"","max":null,"min":null,"nombre":"a","requerido":true,"unidad":"-"}]}');
  assert.equal(renderScriptHeader([]), '# quasar-params: {"params":[]}');
});
check("CV-2: retroceso a una marca de script (preview_until)", () => {
  const rows = [{ step_id: "s_base", n: 1 }, { step_id: "f1", n: 2 }];
  const rb: Rollback = { kind: "mark", stepId: "s_base", mark: "disco" };
  assert.equal(previewUntil(rb), "s_base:disco");
  assert.equal(previewUntil({ kind: "after", stepId: "s_base" }), null);
  assert.equal(evaluatedCount(rows, rb), 1);
  assert.equal(isRolledBack(rows, rb), true);
  assert.deepEqual([...notEvaluated(rows, rb)], ["f1"]);
  assert.deepEqual(normalizeRollback(rows, rb), rb);
  assert.deepEqual(normalizeRollback([{ step_id: "f1", n: 1 }], rb), ROLLBACK_END, "si el paso desaparece vuelve al final");
  assert.equal(isRolledBack([{ step_id: "s_base", n: 1 }], rb), true, "marca del último paso: sigue retrocedido");
});

// ── CV-3: referencias y selección directa ───────────────────────────────────────
const FP = { kind: "edge" as const, geom: "CIRCLE", center: [12.5, 21.65, 10], dir: [0, 0, 1], size: 25.1, radius: 4, state: { bbox: [[0, 0, 0], [1, 1, 1]], n_family: 12 } };
check("CV-3: forma de una referencia (selector o huella, nunca un índice)", () => {
  assert.ok(isRef({ selector: 'edges(">Z")' }) && isRef({ fp: FP }));
  assert.ok(!isRef({ fp: { ...FP, index: 3 } }), "una huella con índice no entra");
  assert.ok(!isRef({ face: 3 }) && !isRef({ selector: "" }) && !isRef({ selector: "x", fp: FP }));
  assert.ok(!isRef({ fp: { ...FP, center: [1, 2] } }));
});
check("CV-3: leer y escribir el campo (refs borra selector; face_ref borra plane)", () => {
  assert.deepEqual(refsAt({ step_id: "f", op: "fillet", selector: 'edges("|Z")' }, "refs"), [{ selector: 'edges("|Z")' }]);
  assert.deepEqual(refsPatch("refs", [{ fp: FP }]), { refs: [{ fp: FP }], selector: null });
  assert.deepEqual(refsPatch("refs", []), { refs: null });
  assert.deepEqual(refsPatch("face_ref", [{ selector: 'faces(">Z")' }]), { face_ref: { selector: 'faces(">Z")' }, plane: null });
  const a: CadRef = { selector: 'edges(">Z")' };
  const b: CadRef = { fp: FP };
  assert.deepEqual(addRef([a], b, 200), [a, b]);
  assert.deepEqual(addRef([a, b], b, 200), [a], "volver a pinchar la misma la quita");
  assert.deepEqual(addRef([a], b, 1), [b], "un slot de uno sustituye");
  assert.deepEqual(addRef([a, b], a, 200, 1), [a, a], "«Volver a elegir» sustituye en su posición");
  assert.deepEqual(removeRefAt([a, b], 0), [b]);
});
check("CV-3: estado por paso (perdida, sin evaluar, por revisar, conservada)", () => {
  const rows: CadRefRow[] = [
    { step_id: "f", at: "refs.0", status: "aproximada", c_mm: 2, candidate: { ...FP, center: [13, 22, 10] } },
    { step_id: "g", at: "refs.0", status: "perdida", nearest: FP },
    { step_id: "h", at: "face_ref", status: "coincide" },
  ];
  const st = { f: "ok", g: "unresolved", h: "ok", k: "skipped" };
  assert.equal(stepRefState("f", rows, st), "aproximada");
  assert.equal(stepRefState("g", rows, st), "perdida");
  assert.equal(stepRefState("h", rows, st), "coincide");
  assert.equal(stepRefState("k", rows, st), "skipped");
  assert.equal(stepRefState("z", rows, st), null);
  assert.deepEqual(lostReferenceSteps(rows, st).sort(), ["g"]);
  assert.deepEqual(parseAt("points_refs.2"), { field: "points_refs", index: 2 });
  assert.equal(parseAt("evil.0"), null);
  assert.equal(rowFor(rows, "h", "face_ref", 0)?.status, "coincide");
  const accepted = acceptApproximate([{ fp: FP }], 0, rows[0]);
  assert.deepEqual("fp" in accepted[0] ? accepted[0].fp.center : null, [13, 22, 10], "«Aceptar así» toma la huella del candidato");
});
check("CV-3: slots, texto legible, sólido objetivo y estado anterior", () => {
  assert.ok(slotAccepts({ field: "face_ref", accepts: ["plane", "face"], geom: ["PLANE"] }, "face", "PLANE"));
  assert.ok(!slotAccepts({ field: "face_ref", accepts: ["plane", "face"], geom: ["PLANE"] }, "face", "CYLINDER"));
  assert.ok(!slotAccepts({ field: "refs", accepts: ["face"] }, "edge", "LINE"));
  assert.deepEqual(slotKinds({ field: "refs", accepts: ["edge", "face"] }).sort(), ["edge", "face"]);
  const wp = [{ field: "face_ref", accepts: ["face"] }, { field: "points_refs", accepts: ["vertex"] }, { field: "axis_ref", accepts: ["edge"] }];
  assert.deepEqual(visibleSlots({ step_id: "w", op: "workplane", points_refs: [] }, wp).map((s) => s.field), ["points_refs"]);
  assert.deepEqual(visibleSlots({ step_id: "w", op: "workplane", face_ref: null, axis_ref: null, angle: 30 }, wp).map((s) => s.field), ["face_ref", "axis_ref"]);
  const d = describeRef({ fp: FP });
  assert.equal(d.key, "cad.refs.geom.edge.CIRCLE");
  assert.ok(d.detail?.startsWith("Ø 8 mm"));
  assert.equal(typeof (en as Record<string, unknown>).cad, "object");
  assert.deepEqual(solidRefFrom({ center_of_mass: [1, 2, 3], volume_mm3: 10 }, { min: [0, 0, 0], max: [5, 5, 5] }, 3),
    { fp: { kind: "solid", center: [1, 2, 3], size: 10, state: { bbox: [[0, 0, 0], [5, 5, 5]], n_solids: 3 } } });
  assert.equal(solidRefFrom({ center_of_mass: [1, 2, 3], volume_mm3: 0 }, { min: [0, 0, 0], max: [1, 1, 1] }, 1), null);
  const tree = { optree_schema_version: "1.1", result_body: "p", param_meta: {}, bodies: [{ name: "p", steps: [{ step_id: "s", op: "script" }, { step_id: "a", op: "extrude" }, { step_id: "f", op: "fillet" }] as Array<{ step_id: string; op: string; enabled?: boolean }> }] };
  const before = treeBefore(tree, "f")!;
  assert.equal(before.prevStepId, "a");
  assert.equal(before.tree.bodies[0].steps[2].enabled, false);
  assert.equal(treeBefore(tree, "s"), null);
  assert.ok(afterScript(tree, "f") && !afterScript(tree, "s"));
});
check("CV-3: elección en pantalla (aristas, vértices, oclusión, «Seleccionar otra»)", () => {
  const P = (x: number, y: number, d: number) => ({ x, y, d });
  assert.equal(polylineDistance(5, 3, [P(0, 0, 10), P(10, 0, 10)])?.dist, 3);
  assert.ok(visibleAt(10, 10) && visibleAt(9, 10) && !visibleAt(20, 10) && visibleAt(50, null));
  const edges = [{ index: 4, pts: [P(0, 0, 10), P(10, 0, 10)] }, { index: 7, pts: [P(0, 2, 30), P(10, 2, 30)] }];
  const verts = [{ index: 1, p: P(0, 0, 10) }];
  const faces = [{ index: 2, depth: 10, solid: 0 }, { index: 9, depth: 30, solid: 0 }];
  const s = stackAt(1, 0, edges, verts, faces, ["vertex", "edge", "face"]);
  assert.deepEqual(s.map((c) => `${c.kind}:${c.index}`), ["vertex:1", "edge:4", "face:2", "face:9"], "la arista de atrás (30 mm) queda oculta");
  assert.deepEqual(stackAt(1, 0, edges, verts, faces, ["edge"]).map((c) => c.index), [4]);
  assert.deepEqual(stackAt(1, 0, edges, verts, faces, ["body"]).map((c) => c.kind), ["body"]);
  assert.equal(nextInStack(s, s[0])?.index, 4);
  assert.equal(nextInStack(s, s[3])?.index, 1, "vuelve al principio");
  assert.equal(faceOfTriangle([{ face: 0, tri_start: 0, tri_end: 4 }, { face: 1, tri_start: 4, tri_end: 9 }], 5), 1);
  assert.equal(faceOfTriangle([{ face: 0, tri_start: 0, tri_end: 4 }], 7), null);
});
check("CV-3: textos de referencias en en y es con la misma forma", () => {
  const keys = (o: unknown, p = ""): string[] => (o && typeof o === "object" ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => keys(v, `${p}${k}.`)) : [p]);
  const r = (d: unknown) => (d as { cad: { refs: unknown } }).cad.refs;
  assert.deepEqual(keys(r(en)).sort(), keys(r(es)).sort());
});

check("transformar: comandos de mover/girar/escalar y de ejes y puntos con icono y textos en en/es", () => {
  const ops = ["move_body", "rotate_body", "scale_body", "datum_axis", "datum_point"];
  const cmds = real.commands.filter((c) => c.kind === "op" && ops.includes(String(c.op)));
  assert.equal(cmds.filter((c) => !c.variantOf).length, ops.length, "un comando principal por operación");
  assert.ok(cmds.length >= ops.length + 5, "y sus variantes (dos puntos, copias, eje por dos puntos/entidad, punto en entidad)");
  for (const c of cmds) {
    assert.ok(iconShapes(c.icon), `icono ${c.icon}`);
    for (const dict of [en, es]) {
      assert.equal(typeof lookup(dict, c.label_key), "string", `${c.label_key}`);
      if (!c.variantOf) {
        assert.equal(typeof lookup(dict, c.help_key ?? ""), "string", `${c.help_key}`);
        assert.equal(typeof lookup(dict, c.keywords_key ?? ""), "string", `${c.keywords_key}`);
      }
      for (const s of c.slots) assert.equal(typeof lookup(dict, s.label_key ?? ""), "string", `${s.label_key}`);
    }
  }
  const tabs = ribbonModel(real);
  const solid = tabs.find((t) => t.tab === "solid")!;
  assert.ok(solid.groups.some((g) => g.group === "move"), "grupo Mover en Sólido");
  assert.equal(typeof lookup(en, "cad.ribbon.groups.solid_move"), "string");
  assert.equal(typeof lookup(es, "cad.ribbon.groups.solid_move"), "string");
});
check("boceto extra: variantes de interfaz en el desplegable de su botón, sin atajo, con icono y textos", () => {
  const sketch = ribbonModel(real, { filter: sketchModeFilter(true) }).find((t) => t.tab === "sketch")!;
  const buttons = sketch.groups.flatMap((g) => g.buttons);
  const variantsOf = (id: string) => buttons.find((b) => b.command.id === id)?.variants.map((v) => v.id) ?? [];
  assert.deepEqual(variantsOf("sk.arc"), ["sk.arc_center", "sk.arc_tangent"]);
  assert.deepEqual(variantsOf("sk.rect"), ["sk.rect_center", "sk.rect_3pt"]);
  assert.deepEqual(variantsOf("sk.circle"), ["sk.ellipse"]);
  assert.deepEqual(variantsOf("sk.trim"), ["sk.extend", "sk.split"]);
  assert.deepEqual(variantsOf("sk.fillet"), ["sk.chamfer"]);
  assert.deepEqual(variantsOf("sk.pattern_linear"), ["sk.pattern_circular"]);
  const more = sketch.groups.find((g) => g.group === "constrain")!.more.map((c) => c.id);
  assert.ok(more.includes("sk.midpoint") && more.includes("sk.collinear"), "punto medio y colineal en «Más»");
  const added = real.commands.filter((c) => c.kind === "ui" && /^sk\.(arc_|rect_|ellipse|extend|split|chamfer|pattern_|midpoint|collinear)/.test(c.id));
  assert.equal(added.length, 12);
  for (const c of added) {
    assert.equal(c.shortcut, null, `${c.id} sin atajo`);
    assert.ok(iconShapes(c.icon), `icono ${c.icon}`);
    for (const dict of [en, es]) for (const k of [c.label_key, c.help_key, c.keywords_key]) assert.equal(typeof lookup(dict, k ?? ""), "string", `${k}`);
  }
});
check("transformar: con una referencia no se ven las coordenadas; slots según la fuente", () => {
  assert.ok(!transformFieldVisible({ step_id: "m", op: "move_body", points_refs: [] }, "dx"));
  assert.ok(transformFieldVisible({ step_id: "m", op: "move_body" }, "dx"));
  assert.ok(!transformFieldVisible({ step_id: "r", op: "rotate_body", axis_step: "a" }, "axis_dir"));
  assert.ok(!transformFieldVisible({ step_id: "r", op: "rotate_body", axis_ref: { selector: 'edges(">Z")' } }, "axis_step"));
  assert.ok(transformFieldVisible({ step_id: "r", op: "rotate_body" }, "axis_origin"));
  assert.ok(!transformFieldVisible({ step_id: "s", op: "scale_body", about: "centroid" }, "center"));
  assert.ok(transformFieldVisible({ step_id: "s", op: "scale_body", about: "point" }, "center"));
  assert.ok(!transformFieldVisible({ step_id: "a", op: "datum_axis", axis_origin: null, axis_ref: null }, "axis_origin"));
  assert.ok(transformFieldVisible({ step_id: "a", op: "datum_axis", axis_origin: [0, 0, 0] }, "axis_origin"));
  assert.ok(!transformFieldVisible({ step_id: "p", op: "datum_point", position: null, point_ref: null }, "position"));
  assert.ok(!transformFieldVisible({ step_id: "m", op: "mirror", face_ref: { selector: 'faces(">X")' } }, "plane"));
  assert.ok(!transformFieldVisible({ step_id: "r", op: "revolve", axis_step: "a" }, "axis_start"));
  assert.ok(!transformFieldVisible({ step_id: "p", op: "pattern_circular", axis_step: "a" }, "axis_dir"));
  const slots = [{ field: "points_refs", accepts: ["vertex"] }, { field: "axis_ref", accepts: ["edge", "face"] }];
  const fields = (step: Record<string, unknown>) => visibleSlots({ step_id: "a", op: "datum_axis", ...step }, slots).map((s) => s.field);
  assert.deepEqual(fields({ points_refs: [] }), ["points_refs"]);
  assert.deepEqual(fields({ axis_ref: null, axis_origin: null }), ["axis_ref"]);
  assert.deepEqual(fields({ axis_origin: [0, 0, 0] }), ["points_refs", "axis_ref"]);
  const scale = [{ field: "point_ref", accepts: ["vertex"] }];
  assert.deepEqual(visibleSlots({ step_id: "s", op: "scale_body", about: "centroid" }, scale), []);
  assert.deepEqual(visibleSlots({ step_id: "s", op: "scale_body", about: "point" }, scale).length, 1);
  assert.deepEqual(refsPatch("point_ref", [{ selector: 'vertices(">X")' }]), { point_ref: { selector: 'vertices(">X")' } });
});
check("transformar: ejes anteriores para axis_step y lectura de cad.datums", () => {
  assert.deepEqual(axisStepOptions([{ step_id: "a1", op: "datum_axis" }, { step_id: "p", op: "datum_point" },
    { step_id: "a2", op: "datum_axis", enabled: false }]), ["a1"]);
  const d = parseDatums([
    { step_id: "a", kind: "axis", origin: [15, 0, 5], dir: [0, 0, 2], length: 10 },
    { step_id: "p", kind: "point", origin: [1, 2, 3] },
    { step_id: "x", kind: "axis", origin: [0, 0, 0], dir: [0, 0, 0] },
    { step_id: "y", kind: "plane", origin: [0, 0, 0] },
    { kind: "point", origin: [0, 0, 0] },
  ]);
  assert.deepEqual(d.map((x) => x.step_id), ["a", "p"]);
  assert.deepEqual(d[0].dir, [0, 0, 1]);
  assert.deepEqual(axisSegment(d[0], 10), [[15, 0, -1.5], [15, 0, 11.5]], "1,3 veces la longitud del cilindro");
  assert.deepEqual(axisSegment({ step_id: "c", kind: "axis", origin: [0, 0, 0], dir: [1, 0, 0], length: null }, 100), [[-30, 0, 0], [30, 0, 0]]);
  assert.equal(axisSegment(d[1], 100), null);
  assert.deepEqual(parseDatums(null), []);
});

console.log(`cad-shell: OK (${passed} comprobaciones)`);
