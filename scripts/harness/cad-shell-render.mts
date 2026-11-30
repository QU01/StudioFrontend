// cad-shell-render.mts (CV-1, CAD convencional) — harness DURADERO de la carcasa del editor CAD,
// renderizado en servidor (`react-dom/server.renderToStaticMarkup`) SIN DOM ni WebGL, con la
// fixture de la respuesta que servirá CV-2 (`fixtures/optree-schema-cv1.json`) y con la REAL de
// hoy (`fixtures/optree-schema.json`, sin metadatos de comando). Fija que:
//   1. La cinta pinta pestañas, grupos y botones SÓLO del catálogo; un botón apagado lleva
//      `aria-disabled` y su motivo en el tooltip; sin metadatos, un aviso y ningún botón.
//   2. El árbol pinta Origen (planos con su ojo), Parámetros, Cuerpos, Historial, el marcador
//      «Retroceso», «sin evaluar» por debajo de él y «editando» en el paso de la herramienta.
//   3. El panel de operación con herramienta pinta Cancelar y Aceptar; sin herramienta, «Selección».
//   4. La esquina de confirmación y el chip aparecen sólo con herramienta; la barra de navegación siempre.
//   5. La barra de estado pinta unidades, el filtro (aristas/vértices apagados con motivo) y el estado.
//   6. La paleta y el menú contextual pintan sus secciones a partir del catálogo.
// No ejercita clics ni teclado (sin DOM): eso lo cubre la lógica pura (`check-cad-shell.sh`).
// Se ejecuta con `bash scripts/check-cad-harness.sh` (tsx 4.23.13 vía npx). Copy en inglés
// (`LocaleProvider` arranca en `en`).

import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const g = globalThis as unknown as Record<string, unknown>;
g.self = globalThis;
const store = new Map<string, string>();
g.localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
};

const failures: string[] = [];
function check(name: string, cond: boolean, detail?: string): void {
  if (!cond) failures.push(detail ? `${name} — ${detail}` : name);
}

const { LocaleProvider } = await import("@/lib/i18n");
const { parseCommandCatalog, ribbonModel, commandState, contextMenuModel } = await import("@/lib/cadCommands");
const { searchPalette } = await import("@/lib/cadPalette");
const { stepsSummary, createDocument } = await import("@/lib/cadDocument");
const { CadRibbon } = await import("@/components/cad/shell/CadRibbon");
const { CadDesignTree } = await import("@/components/cad/shell/CadDesignTree");
const { CadOperationPanel } = await import("@/components/cad/shell/CadOperationPanel");
const { CadViewerOverlays } = await import("@/components/cad/shell/CadViewerOverlays");
const { CadStatusBar } = await import("@/components/cad/shell/CadStatusBar");
const { CadCommandPalette } = await import("@/components/cad/shell/CadCommandPalette");
const { CadContextMenu } = await import("@/components/cad/shell/CadContextMenu");
const { CadAppBar } = await import("@/components/cad/shell/CadAppBar");
type CadSchemaResponse = import("@/lib/cadGenerators").CadSchemaResponse;
type OpTree = import("@/lib/cadGenerators").OpTree;
type CommandEnv = import("@/lib/cadCommands").CommandEnv;

const render = (el: ReactElement) => renderToStaticMarkup(createElement(LocaleProvider, null, el));
const here = dirname(fileURLToPath(import.meta.url));
const cv1 = JSON.parse(readFileSync(join(here, "fixtures/optree-schema-cv1.json"), "utf8")) as CadSchemaResponse;
const real = JSON.parse(readFileSync(join(here, "fixtures/optree-schema.json"), "utf8")) as CadSchemaResponse;
const catalog = parseCommandCatalog(cv1);
const env: CommandEnv = {
  hasSolidBefore: false,
  hasSketchBefore: true,
  hasSketchPoints: false,
  bodies: 1,
  selection: null,
  backendAvailable: true,
  editable: true,
  context: "model",
  lostReference: false,
};
const noop = () => {};

// ── 1 · Cinta ──────────────────────────────────────────────────────────────────────────
{
  const html = render(
    createElement(CadRibbon, {
      tabs: ribbonModel(catalog),
      activeTab: "solid",
      onTab: noop,
      stateOf: (c) => commandState(c, env),
      pressedId: "op.fillet",
      onRun: noop,
      status: catalog.status,
      opsWithoutCommand: 0,
    }),
  );
  for (const tab of ["Solid", "Sketch", "Construct", "Inspect", "View"]) check(`cinta: pestaña ${tab}`, html.includes(`>${tab}</button>`));
  check("cinta: toolbar con aria-label de pestaña", html.includes('aria-label="Solid tools"'));
  check("cinta: grupos Create/Modify", html.includes(">Create<") && html.includes(">Modify<"));
  check("cinta: Extrude con atajo E", /Extrude<\/span><span[^>]*>E<\/span>/.test(html), html.slice(0, 300));
  check("cinta: Fillet pulsado (herramienta activa)", /aria-pressed="true"[^>]*title="Fillet/.test(html));
  check("cinta: Fillet apagado con motivo (sin sólido antes)", /aria-disabled="true" title="Fillet — Needs a solid before/.test(html));
  check("cinta: variantes de Extruir", html.includes("Variants of Extrude"));
  check("cinta: desplegable Más (Rosca)", html.includes(">More"));
  check("cinta: no pinta comandos de fases posteriores", !html.includes("Measure"));
  const none = render(
    // CV-2: la respuesta real ya trae metadatos; la degradación se prueba con una respuesta sin ellos.
    createElement(CadRibbon, { tabs: ribbonModel(parseCommandCatalog(null)), activeTab: null, onTab: noop, stateOf: () => ({ enabled: true, reasonKey: null }), pressedId: null, onRun: noop, status: "missing", opsWithoutCommand: 21 }),
  );
  check("cinta sin metadatos: aviso visible y ningún botón", none.includes("does not serve the command catalog") && !none.includes('role="toolbar"'));
}

// ── 2 · Árbol ──────────────────────────────────────────────────────────────────────────
const TREE: OpTree = {
  optree_schema_version: "1.0",
  result_body: "box",
  bodies: [
    {
      name: "box",
      steps: [
        { step_id: "wp", op: "workplane", plane: "XY", offset: 0, origin: [0, 0, 0], rotate: [0, 0, 0] },
        { step_id: "sk", op: "rect", width: 40, height: 20 },
        { step_id: "ex", op: "extrude", distance: 10 },
        { step_id: "fi", op: "fillet", selector: "|Z", radius: 2 },
      ],
    },
  ],
};
const doc = createDocument(TREE);
const rows = stepsSummary(doc, cv1);
{
  const html = render(
    createElement(CadDesignTree, {
      designName: "brida",
      rows,
      bodies: ["box"],
      resultBody: "box",
      stepStates: {},
      stepErrors: { ex: "Step 3 failed" },
      stepDeviations: {},
      iconFor: (op) => catalog.commands.find((c) => c.op === op)?.icon ?? null,
      nameOf: (r) => `${r.op}#${r.n}`,
      known: () => true,
      selectedStepId: null,
      toolStepId: "sk",
      rollback: { kind: "after", stepId: "ex" },
      onRollback: noop,
      readOnly: false,
      paramsCount: 2,
      originPlanes: { XY: true, XZ: false, YZ: true },
      onTogglePlane: noop,
      onSelect: noop,
      onEdit: noop,
      onStepMenu: () => true,
      onMove: noop,
      onAddBody: noop,
      onRemoveBody: noop,
      onSetResultBody: noop,
      onDraw: noop,
      onShowParams: noop,
      tab: "tree",
      onTab: noop,
      solidsCount: 1,
      solidsPanel: null,
    }),
  );
  check("árbol: aside con aria-label", html.includes('aria-label="Design tree"'));
  check("árbol: Origen y planos", html.includes(">Origin<") && html.includes(">Top<") && html.includes(">Front<") && html.includes(">Right<") && html.includes(">Origin point<"));
  check("árbol: ojo visible/oculto", html.includes("Top · Visible") && html.includes("Front · Hidden"));
  check("árbol: Parámetros con contador", html.includes(">Parameters<") && />fx<\/span>/.test(html));
  check("árbol: Historial", html.includes(">History<"));
  check("árbol: marcador Retroceso tras el paso 3", /extrude#3[\s\S]*Rollback[\s\S]*fillet#4/.test(html));
  check("árbol: paso por debajo «not evaluated»", /fillet#4<\/span>[\s\S]{0,200}not evaluated/.test(html));
  check("árbol: paso en edición «editing»", /rect#2<\/span>[\s\S]{0,200}editing/.test(html));
  check("árbol: error íntegro bajo la fila", html.includes('role="alert"') && html.includes("Step 3 failed"));
  const legacy = render(
    createElement(CadDesignTree, {
      designName: "brida", rows, bodies: ["box"], resultBody: "box", stepStates: {}, stepErrors: {}, stepDeviations: {}, iconFor: () => null, nameOf: (r) => r.op, known: () => true,
      selectedStepId: null, toolStepId: null, rollback: { kind: "end" }, onRollback: noop, readOnly: false, paramsCount: 0, originPlanes: { XY: true, XZ: true, YZ: true }, onTogglePlane: noop,
      onSelect: noop, onEdit: noop, onStepMenu: () => true, onMove: noop, onAddBody: noop, onRemoveBody: noop, onSetResultBody: noop, onDraw: noop, onShowParams: noop, tab: "tree", onTab: noop,
      solidsCount: 0, solidsPanel: null, historyOverride: createElement("div", { id: "clasico" }, "x"),
    }),
  );
  check("árbol degradado: el historial cede su sitio al árbol clásico", legacy.includes('id="clasico"') && !legacy.includes("Rollback"));
}

// ── 3 · Panel de operación ─────────────────────────────────────────────────────────────
{
  const withTool = render(createElement(CadOperationPanel, { tool: { name: "Fillet 1", icon: "fillet" }, onAccept: noop, onCancel: noop }, createElement("div", null, "campos")));
  check("panel: Propiedades de <paso>", withTool.includes('aria-label="Properties of Fillet 1"'));
  check("panel: Cancelar y Aceptar", withTool.includes(">Cancel<") && withTool.includes(">Accept<"));
  check("panel: cerrar sin guardar", withTool.includes('aria-label="Close without saving"'));
  const idle = render(createElement(CadOperationPanel, { tool: null, onAccept: noop, onCancel: noop, selection: { title: "Planar face", rows: [["Area", "12 mm²"]] } }, null));
  check("panel sin herramienta: Selección con la cara", idle.includes('aria-label="Selection"') && idle.includes("Planar face") && !idle.includes(">Accept<"));
}

// ── 3b · CV-2: paso de script (fila, marcas, insignia, panel) y pestaña contextual ──────
{
  await import("@/components/cad/shell/scriptStepKind");
  const { stepKind } = await import("@/components/cad/shell/stepKinds");
  const SRC = '# quasar-params: {"params":[{"nombre":"lado","unidad":"mm","default":40.0,"min":10.0,"max":90.0}]}\nimport cadquery as cq\nbase = cq.Workplane("XY").box(40, 20, 10)\nbase = __step__("caja", base)\nresult = base\nresult = __step__("taladro", result)\n';
  const scriptStep = {
    step_id: "s_base", op: "script", name: "caja_base", source: SRC, origin: { kind: "quo", ref: null },
    marks: [{ mark: "caja", line: 4 }, { mark: "taladro", line: 6 }],
    params: [{ nombre: "lado", unidad: "mm", default: 40, min: 10, max: 90, requerido: true, descripcion: "" }],
    source_sha256: "abc", emit_mode: "envuelto",
  };
  const MIXED: OpTree = { optree_schema_version: "1.1", result_body: "main", bodies: [{ name: "main", steps: [scriptStep, { step_id: "f1", op: "fillet", selector: 'edges("|Z")', radius: 1 }] }] };
  const mdoc = createDocument(MIXED);
  const mrows = stepsSummary(mdoc, real);
  let rolled: unknown = null;
  const html = render(
    createElement(CadDesignTree, {
      designName: "mixto", rows: mrows, bodies: ["main"], resultBody: "main", stepStates: {}, stepErrors: {}, stepDeviations: {},
      iconFor: () => null, nameOf: (r) => `${r.op}#${r.n}`, known: () => true, selectedStepId: null, toolStepId: null,
      rollback: { kind: "mark", stepId: "s_base", mark: "caja" }, onRollback: (rb) => { rolled = rb; }, readOnly: false, paramsCount: 0,
      originPlanes: { XY: true, XZ: true, YZ: true }, onTogglePlane: noop, onSelect: noop, onEdit: noop, onStepMenu: () => true, onMove: noop,
      onAddBody: noop, onRemoveBody: noop, onSetResultBody: noop, onDraw: noop, onShowParams: noop, tab: "tree", onTab: noop, solidsCount: 0, solidsPanel: null,
      stepOf: (id) => (id === "s_base" ? scriptStep : null),
      stateOf: (id) => (id === "s_base:caja" ? "ok" : undefined),
      failedMark: { stepId: "s_base", mark: "taladro" },
    }),
  );
  check("script: insignia de origen QUO", html.includes(">QUO<"));
  check("script: marcas como hijos de sólo lectura", html.includes('aria-label="Marks of script#1"') && html.includes(">caja<") && html.includes(">taladro<"));
  check("script: estado de la marca y fallo en la marca", html.includes(">ok<") && html.includes("failed here"));
  check("script: marcador en la marca (aria-pressed)", html.includes('aria-pressed="true"') && html.includes("Leave this mark"));
  check("script: el paso de detrás queda «not evaluated»", /fillet#2<\/span>[\s\S]{0,200}not evaluated/.test(html));
  void rolled;
  const kind = stepKind("script");
  check("script: tipo registrado con panel propio", !!kind?.renderPanel && kind.tone === "script");
  const panel = render(
    createElement(CadOperationPanel, { tool: { name: "Script 1", icon: "script" }, onAccept: noop, onCancel: noop },
      kind?.renderPanel ? kind.renderPanel({ step: scriptStep, readOnly: false, onChange: noop }) : null),
  );
  check("script: panel con el parámetro en un campo", panel.includes('id="script-param-lado"') && panel.includes("Range 10 – 90") && panel.includes(">mm<"));
  check("script: código en sólo lectura y nota", panel.includes("Script code (read-only)") && panel.includes("__step__"));
  const scriptCatalog = parseCommandCatalog(real);
  const tabs = ribbonModel(scriptCatalog, { contexts: ["script"] });
  const ribbon = render(createElement(CadRibbon, { tabs, activeTab: "script", onTab: noop, stateOf: () => ({ enabled: true, reasonKey: null }), pressedId: null, onRun: noop, status: scriptCatalog.status, opsWithoutCommand: 0 }));
  check("script: pestaña contextual Script con Ejecutar y Cerrar", ribbon.includes(">Script<") && ribbon.includes("Run") && ribbon.includes("Close script"));
}

// ── 4 · Visor ──────────────────────────────────────────────────────────────────────────
{
  const base = { onAccept: noop, onCancel: noop, chip: null, leftDrag: "orbit" as const, onLeftDrag: noop, onFit: noop, sectionOn: false, sectionDisabled: true, onSection: noop, display: "shaded_edges" as const, onDisplay: noop, projection: "orthographic" as const, onProjection: noop };
  const on = render(createElement(CadViewerOverlays, { ...base, tool: { name: "Fillet 1" } }));
  check("visor: esquina Aceptar/Cancelar con herramienta", on.includes('aria-label="Accept Fillet 1"') && on.includes('aria-label="Cancel Fillet 1"'));
  check("visor: chip con Intro/Esc", on.includes(">Enter<") && on.includes(">Esc<"));
  check("visor: barra de navegación", on.includes('aria-label="Viewer navigation"') && on.includes('aria-label="Orbit"') && on.includes('aria-label="Fit to view"'));
  check("visor: modo y proyección", on.includes("Shaded with edges") && on.includes("Orthographic"));
  const off = render(createElement(CadViewerOverlays, { ...base, tool: null }));
  check("visor: sin herramienta no hay esquina", !off.includes("Accept "));
}

// ── 5 · Barra de estado ────────────────────────────────────────────────────────────────
{
  const html = render(createElement(CadStatusBar, { filter: "faces", onFilter: noop, preset: "fusion", onPreset: noop, regen: { kind: "error", label: "Extrude 1" } }));
  check("estado: unidades y filtro", html.includes(">mm<") && html.includes('aria-label="Selection filter"'));
  check("estado: Caras pulsado", /aria-pressed="true"[^>]*>Faces</.test(html));
  // CV-3: aristas y vértices ya se eligen (selección directa); planos y bocetos siguen apagados.
  check("estado: Aristas y Vértices encendidos", /aria-pressed="false"[^>]*>Edges</.test(html) && /aria-pressed="false"[^>]*>Vertices</.test(html) && !/aria-disabled="true"[^>]*>Edges</.test(html));
  check("estado: error con texto (no sólo color)", html.includes("Error in Extrude 1"));
  check("estado: preajuste de ratón", html.includes("Mouse: Fusion 360"));
}

// ── 6 · Paleta, menú contextual y barra de aplicación ─────────────────────────────────
{
  const items = [
    { kind: "command" as const, id: "op.fillet", label: "Fillet", path: "Solid › Modify", keywords: ["fillet"], enabled: false, reason: "Needs a solid before", icon: "fillet", tab: "solid" },
    { kind: "step" as const, id: "step:ex", label: "Extrude 1", keywords: [], enabled: true },
  ];
  check("paleta: la búsqueda pura encuentra el paso", searchPalette(items, "extr", []).some((s) => s.kind === "step"));
  const html = render(createElement(CadCommandPalette, { items, recents: [], activeTab: "solid", onClose: noop, onRun: noop }));
  check("paleta: diálogo y campo", html.includes('aria-label="Command palette"') && html.includes("Search commands, steps and parameters"));
  check("paleta: comando apagado con su motivo", html.includes('aria-disabled="true"') && html.includes("Needs a solid before"));
  const menu = render(
    createElement(CadContextMenu, { x: 10, y: 10, header: "Step", model: contextMenuModel(catalog, "step"), stateOf: () => ({ enabled: true, reasonKey: null }), onRun: noop, onClose: noop }),
  );
  check("menú de paso: Editar, Suprimir, Retroceder y Borrar", ["Edit", "Suppress / unsuppress", "Roll back to here", "Delete"].every((l) => menu.includes(`>${l}<`)));
  check("menú de paso: separadores entre secciones", menu.includes('role="separator"'));
  const bar = render(
    createElement(CadAppBar, {
      name: "brida", nameEditor: null, onRename: noop, badges: null, saveLabel: "Saved", saveWarn: false, onBack: noop, stage: "design", onStage: noop, view: "viewer", onView: noop,
      canUndo: true, canRedo: false, onUndo: noop, onRedo: noop, undoTitle: "Undo", redoTitle: "Redo", onSearch: noop, searchShortcut: "S", onExtract: noop, extractLabel: "CFD case",
      extractTitle: "x", onExport: noop, onPublish: noop, actionsDisabled: false, actionsTitle: null, exportSecondary: false,
    }),
  );
  check("barra de aplicación: etapas, buscador con S, Publicar y Exportar", bar.includes(">Design<") && bar.includes(">Mesh<") && bar.includes("Search commands") && bar.includes(">S<") && bar.includes(">Publish as generator<") && bar.includes(">Export CAD<"));
}

// ── 7 · CV-3: estados de referencia en el árbol y campos de selección ──────────────────
{
  const { RefSlots } = await import("@/components/cad/shell/RefSlots");
  const states: Record<string, "coincide" | "aproximada" | "perdida" | "skipped"> = { wp: "coincide", sk: "aproximada", ex: "perdida", fi: "skipped" };
  const tree = render(
    createElement(CadDesignTree, {
      designName: "brida", rows, bodies: ["box"], resultBody: "box", stepStates: {}, stepErrors: {}, stepDeviations: {}, iconFor: () => null, nameOf: (r) => `${r.op}#${r.n}`, known: () => true,
      selectedStepId: null, toolStepId: null, rollback: { kind: "end" }, onRollback: noop, readOnly: false, paramsCount: 0, originPlanes: { XY: true, XZ: true, YZ: true }, onTogglePlane: noop,
      onSelect: noop, onEdit: noop, onStepMenu: () => true, onMove: noop, onAddBody: noop, onRemoveBody: noop, onSetResultBody: noop, onDraw: noop, onShowParams: noop, tab: "tree", onTab: noop,
      solidsCount: 0, solidsPanel: null, refStateOf: (id) => states[id] ?? null, refTitleOf: () => "Reference to review: moved 1.8 mm",
    }),
  );
  check("CV-3 árbol: conservada con icono y aria-label", /workplane#1[\s\S]{0,400}role="img" aria-label="Reference kept"/.test(tree));
  check("CV-3 árbol: por revisar con la diferencia en el title", /rect#2[\s\S]{0,400}aria-label="Reference to review" title="Reference to review: moved 1.8 mm"/.test(tree));
  check("CV-3 árbol: perdida con icono de enlace roto y texto", /extrude#3[\s\S]{0,600}aria-label="Lost reference"[\s\S]{0,700}>lost</.test(tree));
  check("CV-3 árbol: posterior «not evaluated»", /fillet#4<\/span>[\s\S]{0,300}not evaluated/.test(tree));

  const fp = { kind: "edge" as const, geom: "CIRCLE", center: [12.5, 21.65, 10], dir: [0, 0, 1], size: 25.1, radius: 4, state: { bbox: [[0, 0, 0], [1, 1, 1]] } };
  const slotHtml = render(
    createElement(RefSlots, {
      step: { step_id: "fi", op: "fillet", radius: 2, refs: [{ fp }, { selector: 'edges(">Z")' }, { fp: { ...fp, center: [0, 25, 10] } }] },
      slots: [{ field: "refs", accepts: ["edge", "face"], min: 1, max: 200, label_key: "cad.slots.edgesOrFaces" }],
      rows: [
        { step_id: "fi", at: "refs.0", status: "perdida", nearest: fp },
        { step_id: "fi", at: "refs.1", status: "coincide" },
        { step_id: "fi", at: "refs.2", status: "aproximada", c_mm: 1.8, candidate: fp },
      ],
      active: { field: "refs", replaceIndex: null },
      loading: false,
      readOnly: false,
      onActivate: noop, onRemove: noop, onAcceptApprox: noop,
    }),
  );
  check("CV-3 slot: etiqueta y grupo", slotHtml.includes('aria-label="Edges or faces"') && slotHtml.includes(">Edges or faces<"));
  check("CV-3 slot: activo espera clics", slotHtml.includes("Click in the viewer") && slotHtml.includes("Click in the viewer to add more"));
  check("CV-3 slot: perdida con «Pick again» y la caja que no borra la operación", slotHtml.includes("Lost: Circular edge") && slotHtml.includes(">Pick again<") && slotHtml.includes("The operation was not deleted"));
  check("CV-3 slot: aproximada con la diferencia y «Accept as is»", slotHtml.includes("Found with differences: moved 1.8 mm") && slotHtml.includes(">Accept as is<"));
  check("CV-3 slot: conservada con icono accesible", slotHtml.includes('aria-label="Reference kept"'));
  check("CV-3 slot: selector textual sólo como detalle avanzado", slotHtml.includes(">Advanced detail<") && slotHtml.includes("edges(&quot;&gt;Z&quot;)"));
  check("CV-3 slot: quitar con aria-label", slotHtml.includes('aria-label="Remove Circular edge"'));
}

if (failures.length) {
  console.error("cad-shell-render: FAIL");
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log("cad-shell-render: OK");
