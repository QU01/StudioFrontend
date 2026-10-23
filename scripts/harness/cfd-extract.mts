// Arnés jsdom de la fase CFD-5 (pantalla 2: extraer el volumen de fluido). Mismo arranque que
// `cfd-domain.mts`; jsdom vive fuera del proyecto (JSDOM_DIR). Desde frontend/:
//   JSDOM_DIR=<carpeta> npx --yes tsx --tsconfig tsconfig.json scripts/harness/cfd-extract.mts
// La API se simula con un `fetch` falso: el arnés no necesita backend ni login.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

if (!process.env.JSDOM_DIR) throw new Error("JSDOM_DIR: carpeta con jsdom instalado (npm i jsdom@24)");
const { JSDOM } = createRequire(pathToFileURL(`${process.env.JSDOM_DIR}/`).href)("jsdom");
import assert from "node:assert/strict";

const FRONT = new URL("../../", import.meta.url).href;
const dom = new JSDOM("<!doctype html><html><body><div id=root></div></body></html>", { pretendToBeVisual: true, url: "http://localhost/" });
const g = globalThis as Record<string, unknown>;
for (const k of ["window", "document", "navigator", "localStorage", "HTMLElement", "HTMLInputElement", "Node", "Event", "MouseEvent", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
  try {
    g[k] = (dom.window as unknown as Record<string, unknown>)[k];
  } catch {
    /* navigator es de sólo lectura en Node 22: el de Node vale */
  }
}
g.IS_REACT_ACT_ENVIRONMENT = true;
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };

const req = createRequire(FRONT + "package.json");
const React = req("react");
const { createRoot } = req("react-dom/client");
const { act } = React;

const lib = await import(FRONT + "src/lib/cfdExtract.ts");
const { CfdExtractInspector } = await import(FRONT + "src/components/cad/cfd/CfdExtractInspector.tsx");
const { useFluidExtract } = await import(FRONT + "src/components/cad/cfd/useFluidExtract.ts");
const { LocaleProvider } = await import(FRONT + "src/lib/i18n/index.tsx");

let passed = 0;
function test(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
      console.log(`ok  ${name}`);
    })
    .catch((e) => {
      console.error(`FAIL ${name}\n${e?.stack ?? e}`);
      process.exitCode = 1;
    });
}

// ── Informe de muestra (forma del de `fluid_worker.py`) ─────────────────────
type Mouth = Record<string, unknown>;
const mouth = (id: string, face: number, role: string, extra: Mouth = {}): Mouth => ({
  id,
  face,
  planar: true,
  manual: false,
  shape: { kind: "circle", diameter: 0.016 },
  area: 2.01e-4,
  centroid: [0, 0, 0],
  normal: role === "inlet" ? [-1, 0, 0] : [1, 0, 0],
  proposed_role: role,
  role,
  selection: role,
  status: "ok",
  error: null,
  ...extra,
});
function report(over: Record<string, unknown> = {}) {
  return {
    status: "ok",
    action: "preview",
    units: "m",
    body: { box: [0, -0.01, -0.01, 0.1, 0.01, 0.01], length: 0.1, volume: 1e-5 },
    cavities: [{ id: 3, volume: 2.0106e-5 }],
    fluid_volume: 2.0106e-5,
    mouths: [mouth("3.1", 3, "inlet"), mouth("2.1", 2, "outlet")],
    ignored_openings: [],
    named_selections: [],
    errors: [],
    warnings: [],
    flow_vector: [1, 0, 0],
    geometry: "tubo.step",
    ...over,
  };
}
const saddleError = { code: "boca_no_plana", message: "la boca de la cara 7 no es plana" };
const withError = () =>
  report({
    mouths: [mouth("3.1", 3, "inlet"), mouth("7.1", 7, "wall", { planar: false, status: "error", error: saddleError, proposed_role: null, shape: { kind: "other", curves: 1 } })],
    errors: [{ ...saddleError, mouth: "7.1", face: 7 }],
    cavities: [],
    fluid_volume: 0,
  });

// ── Lógica pura ─────────────────────────────────────────────────────────────
await test("papeles: intercambio, recuento y prioridad del usuario", () => {
  const ms = report().mouths;
  assert.deepEqual(lib.roleCounts(ms, {}), { inlet: 1, outlet: 1, wall: 0 });
  const swapped = lib.swapRoles(ms, {});
  assert.deepEqual(swapped, { "3.1": "outlet", "2.1": "inlet" });
  assert.deepEqual(lib.swapRoles(ms, { "2.1": "wall" }), { "3.1": "outlet", "2.1": "wall" });
  assert.equal(lib.roleOf(ms[0], { "3.1": "wall" }), "wall");
});

await test("confirmar: bloqueos por error, sin cavidad y vista previa pendiente", () => {
  assert.equal(lib.confirmBlock(null, {}), "pending");
  assert.equal(lib.confirmBlock(report(), {}), null);
  assert.equal(lib.confirmBlock(withError(), {}), "errors");
  // Una boca alabeada que pasa a pared necesita otra vista previa antes de crear nada.
  assert.equal(lib.needsRepreview(withError().mouths, { "7.1": "wall" }), true);
  assert.equal(lib.confirmBlock(withError(), { "7.1": "wall" }), "pending");
  assert.equal(lib.confirmBlock(report({ cavities: [], errors: [{ code: "sin_cavidad", message: "" }] }), {}), "no_cavity");
});

await test("formatos: volumen, forma e ids de cara", () => {
  assert.equal(lib.fmtVolume(2.0106e-5), "20.1 cm³");
  assert.equal(lib.fmtVolume(3.2e-3), "3.20 L");
  assert.equal(lib.fmtVolume(4e-8), "40.0 mm³");
  assert.equal(lib.fmtVolume(0), "0 m³");
  const words = { circle: "Círculo", ellipse: "Elipse", rectangle: "Rectángulo", polygon: "Polígono", other: "Libre" };
  assert.equal(lib.shapeText({ kind: "circle", diameter: 0.016 }, words), "Círculo Ø 16.0 mm");
  assert.equal(lib.shapeText({ kind: "rectangle", sides: 4, extent: [0.04, 0.02] }, words), "Rectángulo 40.0 mm × 20.0 mm");
  assert.equal(lib.shapeText({ kind: "other", curves: 1 }, words), "Libre");
  assert.deepEqual(lib.parseFaceIds("12, 15 15;x 0 -3 7"), [12, 15, 7]);
});

// ── Inspector con un estado simulado ────────────────────────────────────────
const h = React.createElement;
function mount(el: unknown) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(h(LocaleProvider, { defaultLocale: "es" }, el)));
  return { host, root };
}
const click = (el: Element | null | undefined) => {
  assert.ok(el, "elemento no encontrado");
  act(() => (el as HTMLElement).dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })));
};
const byText = (host: Element, text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
}
const roleOfCard = (host: Element, id: string) => host.querySelector(`[data-mouth="${id}"]`)?.getAttribute("data-role");

interface Spy {
  picking: boolean[];
  added: number[][];
  confirmed: (string | null | undefined)[];
  created: unknown[];
  back: number;
}
function Fake({ result, spy }: { result: unknown; spy: Spy }) {
  const [roles, setRoles] = React.useState({});
  const [picking, setPicking] = React.useState(false);
  const ex = {
    loading: false,
    result,
    error: null,
    roles,
    mouthFaces: [],
    confirming: false,
    confirmError: null,
    setRole: (id: string, r: string) => setRoles((x: object) => ({ ...x, [id]: r })),
    setRoles,
    addFaces: (f: number[]) => spy.added.push(f),
    removeFace: () => {},
    retry: () => {},
    confirm: async (name?: string | null) => {
      spy.confirmed.push(name);
      return { ...(result as object), part: { invocation_id: "abc", name, path: "p.step" } };
    },
  };
  return h(CfdExtractInspector, {
    ex,
    flowAxis: "+x",
    onFlowAxis: () => {},
    picking,
    onPicking: (on: boolean) => {
      spy.picking.push(on);
      setPicking(on);
    },
    partName: "tubo.step",
    onBack: () => (spy.back += 1),
    onCreated: (r: unknown) => spy.created.push(r),
  });
}
const newSpy = (): Spy => ({ picking: [], added: [], confirmed: [], created: [], back: 0 });

await test("inspector: tarjetas por boca, cambio de papel e intercambio", () => {
  const spy = newSpy();
  const { host, root } = mount(h(Fake, { result: report(), spy }));
  assert.equal(host.querySelectorAll("[data-testid=cfd-mouth]").length, 2);
  assert.equal(roleOfCard(host, "3.1"), "inlet");
  assert.ok(host.textContent?.includes("Círculo Ø 16.0 mm"));
  assert.equal(host.querySelector("[data-testid=cfd-fluid-volume]")?.textContent, "20.1 cm³");
  assert.equal(host.querySelector("[data-testid=cfd-cavities]")?.textContent, "1");
  click(byText(host, "Intercambiar entrada y salida"));
  assert.equal(roleOfCard(host, "3.1"), "outlet");
  assert.equal(roleOfCard(host, "2.1"), "inlet");
  // Papel a mano: la boca 2 pasa a pared y el intercambio ya no la toca.
  const card2 = host.querySelector('[data-mouth="2.1"]') as Element;
  click([...card2.querySelectorAll("button")].find((b) => b.textContent === "Pared"));
  assert.equal(roleOfCard(host, "2.1"), "wall");
  click(byText(host, "Intercambiar entrada y salida"));
  assert.deepEqual([roleOfCard(host, "3.1"), roleOfCard(host, "2.1")], ["inlet", "wall"]);
  act(() => root.unmount());
});

await test("inspector: boca que no se puede tapar → tarjeta de error y sus dos salidas", () => {
  const spy = newSpy();
  const { host, root } = mount(h(Fake, { result: withError(), spy }));
  const card = host.querySelector('[data-mouth="7.1"]') as Element;
  assert.equal(card.getAttribute("data-status"), "error");
  assert.equal(card.getAttribute("role"), "alert");
  assert.ok(card.textContent?.includes("La boca 2 no se puede tapar"), card.textContent ?? "");
  assert.ok(card.textContent?.includes("cara 7"));
  assert.ok(card.textContent?.includes("El contorno de la cara 7 no es plano"));
  const create = byText(host, "Crear sólido de fluido") as HTMLButtonElement;
  assert.equal(create.disabled, true);
  assert.ok(host.textContent?.includes("Resuelve las bocas en error"));
  click([...card.querySelectorAll("button")].find((b) => b.textContent?.includes("Elegir caras de tapa")));
  assert.deepEqual(spy.picking, [true]);
  assert.ok(host.textContent?.includes("Haz clic en una cara del sólido"));
  click(byText(host, "Tratar como pared cerrada"));
  assert.equal(roleOfCard(host, "7.1"), "wall");
  // Sigue bloqueado hasta que llegue la vista previa con la boca cerrada.
  assert.equal((byText(host, "Crear sólido de fluido") as HTMLButtonElement).disabled, true);
  act(() => root.unmount());
});

await test("inspector: caras de tapa por id y confirmación con aviso", async () => {
  const spy = newSpy();
  const { host, root } = mount(h(Fake, { result: report({ ignored_openings: [{ id: "9.1", face: 9, shape: { kind: "circle", diameter: 0.004 } }] }), spy }));
  assert.ok(host.textContent?.includes("1 aberturas no llegan a la cavidad"));
  typeInto(host.querySelector("#cfd-cap-faces") as HTMLInputElement, "12, 15");
  click(byText(host, "Añadir"));
  assert.deepEqual(spy.added, [[12, 15]]);
  click(byText(host, "Crear sólido de fluido"));
  const panel = host.querySelector("[data-testid=cfd-extract-confirm]");
  assert.ok(panel?.textContent?.includes("pieza nueva del CAD"));
  assert.equal((host.querySelector("#cfd-fluid-name") as HTMLInputElement).value, "Fluido · tubo.step");
  await act(async () => {
    (byText(host, "Crear") as HTMLElement).dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  assert.deepEqual(spy.confirmed, ["Fluido · tubo.step"]);
  assert.equal(spy.created.length, 1);
  click(byText(host, "Volver a externo"));
  assert.equal(spy.back, 1);
  act(() => root.unmount());
});

// ── Hook con la API simulada ────────────────────────────────────────────────
await test("hook: vista previa, papeles locales y nueva vista previa al cerrar una boca alabeada", async () => {
  const calls: Record<string, unknown>[] = [];
  g.fetch = async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const closed = body.roles["7.1"] === "wall";
    const out = closed ? report({ mouths: [mouth("3.1", 3, "inlet"), mouth("7.1", 7, "wall", { planar: false })] }) : withError();
    return new Response(JSON.stringify({ ...out, action: body.action }), { status: 200 });
  };
  let api: { loading: boolean; result: { mouths: unknown[]; errors: unknown[] } | null; setRole: (id: string, r: string) => void; confirm: (n?: string) => Promise<unknown> } | null = null;
  function Probe() {
    api = useFluidExtract({ active: true, source: { path: "tubo.step" }, flowDirection: "+x" });
    return null;
  }
  const settle = () => act(async () => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setTimeout(r, 0)); });
  const { root } = mount(h(Probe));
  assert.equal(api!.loading, true);
  await settle();
  assert.equal(api!.loading, false);
  assert.equal(calls.length, 1);
  assert.equal(api!.result?.errors.length, 1);
  // Cambiar entrada / salida no repite la vista previa…
  act(() => api!.setRole("3.1", "outlet"));
  await settle();
  assert.equal(calls.length, 1);
  // …pero cerrar la boca alabeada como pared sí (cambia la geometría).
  act(() => api!.setRole("7.1", "wall"));
  await settle();
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].roles, { "3.1": "outlet", "7.1": "wall" });
  assert.equal(api!.result?.errors.length, 0);
  await act(async () => {
    await api!.confirm("Mi fluido");
  });
  assert.equal(calls[2].action, "confirm");
  assert.equal(calls[2].name, "Mi fluido");
  assert.equal(calls[2].contract, "fluid-extract/1.0");
  act(() => root.unmount());
});

console.log(`\n${passed} pruebas pasan${process.exitCode ? " (CON FALLOS)" : ""}`);
