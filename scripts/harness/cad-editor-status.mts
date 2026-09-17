// cad-editor-status.mts (09-25; 09-VERIFICATION G4 + G5 frontend; CAD-16, CAD-17, CAD-19) —
// harness DURADERO del estado explicativo del editor CAD, renderizado en servidor
// (`react-dom/server.renderToStaticMarkup`) SIN DOM, jsdom ni WebGL.
//
// Por qué existe: el preview ya devolvía `steps[].status` (`sketch`/`empty`/`noop`/`invalid`)
// y `deviations` (`solido_invalido`/`solido_vacio`/`operacion_sin_efecto`) pero el editor no
// los pintaba: un `workplane → rect` dejaba el lienzo negro con «0 triangles» y sin explicación
// (observación del fundador, 2026-09-16). Aquí se fija que:
//   1-3. `deriveViewerStatus` elige el ÚLTIMO paso ejecutado con estado conocido y calla cuando
//        hay `notice`, regeneración en curso, sin `url`, o el sólido es `ok` con triángulos.
//   4.   `<ViewerStatus/>` pinta `role="status"` con el copy `cad.viewer.status.*` y la etiqueta.
//   5.   `<OpTreePanel/>` pinta el `Badge` de estado geométrico y la línea de deviations
//        traducida; una `causa` desconocida cae al `detalle` literal del worker.
//   6.   Sin `stepStatus`/`stepDeviations` el markup del árbol no cambia (props opcionales).
//   7.   (Task 2) La fixture REAL de `GET /schema` declara `workplane.rotate` como `vector deg`
//        y `<ParamPanel/>` la renderiza con los tres inputs `rotate x/y/z` y `rotate [deg]`.
//
// Se ejecuta con `bash scripts/check-cad-harness.sh` desde `frontend/` (tsx 4.23.13 vía
// `npx --yes`, `--tsconfig tsconfig.json`; sin dependencias nuevas). Sin JSX: `.mts` usa
// `createElement`. `LocaleProvider` arranca en `en`, así que las aserciones son sobre el
// copy inglés (es.ts se comprueba por forma con `tsc` y por claves con el gate `cad-i18n`).
//
// Stubs mínimos: `globalThis.self` y `localStorage` en memoria (algunos módulos de `@/lib`
// los leen al importar). Sin `window`/`document`: los `useEffect` no corren en SSR.

import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// ── Stubs (ANTES de importar los módulos del proyecto: imports dinámicos más abajo) ─────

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

// ── Aserciones acumuladas ────────────────────────────────────────────────────────────────

const failures: string[] = [];
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) return;
  failures.push(detail ? `${name} — ${detail}` : name);
}
const excerpt = (html: string, n = 240) => html.slice(0, n);

// ── Módulos del proyecto (tras los stubs) ────────────────────────────────────────────────

const { LocaleProvider } = await import("@/lib/i18n");
const { deriveViewerStatus, ViewerStatus } = await import("@/components/cad/ViewerStatus");
const { OpTreePanel } = await import("@/components/cad/OpTreePanel");
const { ParamPanel } = await import("@/components/cad/ParamPanel");
const { createDocument, opFields, selectStep } = await import("@/lib/cadDocument");
type CadSchemaResponse = import("@/lib/cadGenerators").CadSchemaResponse;
type OpTree = import("@/lib/cadGenerators").OpTree;
type CadDeviation = import("@/lib/cadGenerators").CadDeviation;
type OpTreePanelProps = import("@/components/cad/OpTreePanel").OpTreePanelProps;
type ParamPanelProps = import("@/components/cad/ParamPanel").ParamPanelProps;

const render = (el: ReactElement) => renderToStaticMarkup(createElement(LocaleProvider, null, el));

// ── Fixtures ────────────────────────────────────────────────────────────────────────────

/** Árbol de 3 pasos: workplane `wp` → rect `sk` → extrude `ex` (ids cortos para las aserciones). */
const TREE: OpTree = {
  optree_schema_version: "1.0",
  bodies: [
    {
      name: "box",
      steps: [
        { op: "workplane", step_id: "wp", plane: "XY", offset: 5, rotate: [0, 90, 0] },
        { op: "rect", step_id: "sk", x_len: 10, y_len: 6 },
        { op: "extrude", step_id: "ex", distance: 4 },
      ],
    },
  ],
  result_body: "box",
  param_meta: {},
};

/**
 * Fixture REAL de `GET /cad-generators/schema` tras 09-22 (`rotate: vector deg` en `workplane`).
 * Se regenera cuando cambie el catálogo, desde `backend/` y con su venv (NUNCA `python - <<EOF`):
 *
 *   cd backend && DJANGO_SECRET_KEY=ci-dummy-secret venv/Scripts/python.exe \
 *     ../frontend/scripts/harness/fixtures/gen-optree-schema.py
 *
 * (el script escribe el mismo dict que devuelve `get_schema` con `indent=2`, `ensure_ascii=False`
 * y saltos LF). Ver `frontend/scripts/harness/fixtures/gen-optree-schema.py`.
 */
const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE_PATH = join(here, "fixtures", "optree-schema.json");
const schema: CadSchemaResponse = JSON.parse(readFileSync(FIXTURE_PATH, "utf8"));

// ── 1-3 · deriveViewerStatus ────────────────────────────────────────────────────────────
{
  const base = { url: "u", triangles: 0 as number | null, notice: null, regenerating: false, failedStep: null };
  const r1 = deriveViewerStatus({ ...base, stepStatus: { wp: "sketch", sk: "sketch" }, order: ["wp", "sk"] });
  check("1 sketch ⇒ último paso ejecutado (sk)", r1?.kind === "sketch" && r1.stepId === "sk", JSON.stringify(r1));

  const order4 = ["wp", "sk", "ex", "cut"];
  const r2 = deriveViewerStatus({ ...base, stepStatus: { wp: "sketch", sk: "sketch", ex: "ok", cut: "empty" }, order: order4 });
  check("2 empty ⇒ {empty, cut}", r2?.kind === "empty" && r2.stepId === "cut", JSON.stringify(r2));
  const r2b = deriveViewerStatus({ ...base, triangles: 120, stepStatus: { wp: "sketch", sk: "sketch", ex: "ok", cut: "noop" }, order: order4 });
  check("2 noop con 120 triángulos ⇒ {noop, cut}", r2b?.kind === "noop" && r2b.stepId === "cut", JSON.stringify(r2b));
  const r2c = deriveViewerStatus({
    ...base,
    triangles: 120,
    stepStatus: { wp: "sketch", sk: "sketch", ex: "ok", cut: "ok", fi: "invalid" },
    order: [...order4, "fi"],
  });
  check("2 invalid ⇒ {invalid, fi}", r2c?.kind === "invalid" && r2c.stepId === "fi", JSON.stringify(r2c));
  // El paso deshabilitado (sin estado) no cuenta: se mira el último EJECUTADO.
  const r2d = deriveViewerStatus({ ...base, stepStatus: { wp: "sketch", sk: "sketch" }, order: ["wp", "sk", "ex"] });
  check("2 paso sin estado (deshabilitado) se salta ⇒ {sketch, sk}", r2d?.kind === "sketch" && r2d.stepId === "sk", JSON.stringify(r2d));

  const sketchy = { stepStatus: { wp: "sketch", sk: "sketch" }, order: ["wp", "sk"] };
  check("3 notice ⇒ null", deriveViewerStatus({ ...base, ...sketchy, notice: "boom" }) === null);
  check("3 regenerating ⇒ null", deriveViewerStatus({ ...base, ...sketchy, regenerating: true }) === null);
  check("3 url null ⇒ null", deriveViewerStatus({ ...base, ...sketchy, url: null }) === null);
  check("3 failedStep ⇒ null", deriveViewerStatus({ ...base, ...sketchy, failedStep: "sk" }) === null);
  const allOk = deriveViewerStatus({ ...base, triangles: 120, stepStatus: { wp: "sketch", sk: "sketch", ex: "ok" }, order: ["wp", "sk", "ex"] });
  check("3 todo ok con triángulos ⇒ null", allOk === null, JSON.stringify(allOk));
  // Sin estados conocidos y 0 triángulos ⇒ boceto con el último id de `order`; sin `order` ⇒ null.
  const noStatus = deriveViewerStatus({ ...base, stepStatus: {}, order: ["wp", "sk"] });
  check("3 sin estados y 0 triángulos ⇒ {sketch, último}", noStatus?.kind === "sketch" && noStatus.stepId === "sk", JSON.stringify(noStatus));
  check("3 sin estados ni pasos ⇒ null", deriveViewerStatus({ ...base, stepStatus: {}, order: [] }) === null);
}

// ── 4 · <ViewerStatus/> ─────────────────────────────────────────────────────────────────
{
  const html = render(createElement(ViewerStatus, { kind: "sketch", label: "rect" }));
  check("4 sketch ⇒ copy «add an extrude or revolve»", html.includes("add an extrude or revolve"), excerpt(html));
  check("4 sketch ⇒ etiqueta «rect»", html.includes("rect"), excerpt(html));
  check("4 role=status", html.includes('role="status"'), excerpt(html));
  check("4 pointer-events-none (no tapa la órbita)", html.includes("pointer-events-none"), excerpt(html));
  const inv = render(createElement(ViewerStatus, { kind: "invalid", label: "fillet" }));
  check("4 invalid ⇒ «invalid solid»", inv.includes("invalid solid") && inv.includes("fillet"), excerpt(inv));
  const empty = render(createElement(ViewerStatus, { kind: "empty", label: "cut" }));
  check("4 empty ⇒ «empty solid»", empty.includes("empty solid"), excerpt(empty));
  const noop = render(createElement(ViewerStatus, { kind: "noop", label: "shell" }));
  check("4 noop ⇒ «no effect»", noop.includes("no effect"), excerpt(noop));
}

// ── 5-6 · <OpTreePanel/> con estado geométrico y deviations ────────────────────────────
{
  const doc = createDocument(TREE);
  const noop = () => {};
  const baseProps: OpTreePanelProps = {
    doc,
    catalog: schema.catalog,
    schema,
    stepStates: { wp: "ok", sk: "ok", ex: "ok" },
    stepErrors: {},
    readOnly: false,
    freeMode: false,
    onAdd: noop,
    onMove: noop,
    onRemove: noop,
    onToggle: noop,
    onSelect: noop,
    onAddBody: noop,
  };
  const deviations: Record<string, CadDeviation[]> = {
    ex: [
      { step_id: "ex", causa: "solido_vacio", detalle: "x" },
      { step_id: "ex", causa: "otra", detalle: "detalle-literal-del-worker" },
    ],
  };
  const html = render(createElement(OpTreePanel, { ...baseProps, stepStatus: { sk: "sketch", ex: "empty" }, stepDeviations: deviations }));
  check("5 badge cad.tree.status.sketch", html.includes(">sketch<"), excerpt(html, 400));
  check("5 badge cad.tree.status.empty", html.includes(">empty solid<"), excerpt(html, 400));
  check("5 hint del badge (title)", html.includes("Sketch only: no volume yet"), excerpt(html, 400));
  check("5 deviation solido_vacio traducida", html.includes("Empty solid (volume 0): a boolean or cut removed everything"), excerpt(html, 400));
  check("5 deviation desconocida ⇒ detalle literal", html.includes("detalle-literal-del-worker"), excerpt(html, 400));
  check("5 el detalle de una causa conocida NO se pinta", !html.includes(">x<"), excerpt(html, 400));
  check("5 el dot de regeneración sigue en ok", (html.match(/aria-label="ok"/g) ?? []).length === 3, excerpt(html, 400));

  const plain = render(createElement(OpTreePanel, baseProps));
  const emptyProps = render(createElement(OpTreePanel, { ...baseProps, stepStatus: {}, stepDeviations: {} }));
  check("6 sin props ⇒ sin badges de estado", !plain.includes(">sketch<") && !plain.includes(">empty solid<"), excerpt(plain, 400));
  check("6 sin props ≡ props vacías", plain === emptyProps);
  check("6 un estado ok no pinta badge", !render(createElement(OpTreePanel, { ...baseProps, stepStatus: { ex: "ok" } })).includes(">ok<"));
}

// ── 7 · G5 frontend: fixture real + <ParamPanel/> con rotate [deg] ──────────────────────
{
  const defs = (schema.optree_schema as { $defs?: Record<string, { "x-cad"?: { fields?: Array<Record<string, unknown>> } }> }).$defs;
  const wpFields = defs?.workplane?.["x-cad"]?.fields ?? [];
  const rotate = wpFields.find((f) => f.name === "rotate");
  check(
    "7 fixture: workplane.rotate es vector deg default [0,0,0]",
    !!rotate && rotate.type === "vector" && rotate.unit === "deg" && JSON.stringify(rotate.default) === "[0,0,0]",
    JSON.stringify(rotate),
  );
  check("7 opFields(schema, workplane) incluye rotate", opFields(schema, "workplane").map((f) => f.name).includes("rotate"));

  const doc = selectStep(createDocument(TREE), "wp");
  const nil = () => null;
  const props: ParamPanelProps = {
    doc,
    schema,
    selectedStepId: "wp",
    readOnly: false,
    onUpdateStep: () => {},
    onPromote: nil,
    onDemote: () => {},
    onDemoteParam: () => {},
    onParamMetaChange: nil,
    onParamValueChange: () => {},
    onParamRename: nil,
    selectorHelper: { stepId: null, field: null, count: null, kind: null, error: null, checking: false, onSelectorChange: () => {} },
    selectorTemplates: [],
  };
  const html = render(createElement(ParamPanel, props));
  // `VectorField` etiqueta los ejes en minúscula (`aria-label="rotate x"`): el plan los nombra
  // «rotate X / Y / Z»; se fija el markup real.
  for (const axis of ["x", "y", "z"]) {
    check(`7 input aria-label="rotate ${axis}"`, html.includes(`aria-label="rotate ${axis}"`), excerpt(html, 400));
  }
  check("7 micro-label «rotate [deg]»", html.includes("rotate [deg]"), excerpt(html, 400));
  check("7 el valor 90 del eje y llega al input", html.includes('value="90"'), excerpt(html, 400));
}

// ── Resultado ───────────────────────────────────────────────────────────────────────────
if (failures.length > 0) {
  console.error("cad-editor-status: FAIL");
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log("cad-editor-status: OK");
