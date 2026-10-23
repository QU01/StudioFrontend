// Arnés jsdom de la fase CFD-4 (pantalla 1: dominio y dirección del flujo). Necesita jsdom fuera del
// proyecto (p. ej. `npm i jsdom@24` en una carpeta aparte, que se pasa en JSDOM_DIR). Desde frontend/:
//   JSDOM_DIR=<carpeta> npx --yes tsx --tsconfig tsconfig.json scripts/harness/cfd-domain.mts
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

if (!process.env.JSDOM_DIR) throw new Error("JSDOM_DIR: carpeta con jsdom instalado (npm i jsdom@24)");
const { JSDOM } = createRequire(pathToFileURL(`${process.env.JSDOM_DIR}/`).href)("jsdom");
import assert from "node:assert/strict";

const FRONT = new URL("../../", import.meta.url).href;
const dom = new JSDOM("<!doctype html><html><body><div id=root></div></body></html>", { pretendToBeVisual: true, url: "http://localhost/" });
const g = globalThis as Record<string, unknown>;
for (const k of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "Node", "Event", "MouseEvent", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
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

const lib = await import(FRONT + "src/lib/cfdDomain.ts");
const { CfdDomainInspector } = await import(FRONT + "src/components/cad/cfd/CfdDomainInspector.tsx");
const { buildCaseSteps, CfdCaseSteps } = await import(FRONT + "src/components/cad/cfd/CfdCaseSteps.tsx");
const { SideslipInset } = await import(FRONT + "src/components/cad/cfd/CfdDomainViewer.tsx");
const { LocaleProvider, translate } = await import(FRONT + "src/lib/i18n/index.tsx");
const { defaultMeshRequest } = await import(FRONT + "src/lib/meshing.ts");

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
const near = (a: number[], b: number[], tol = 1e-9) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) <= tol, `${a} ≠ ${b}`));
const rad = (d: number) => (d * Math.PI) / 180;

// ── Vector resultante para cada eje con α y β ───────────────────────────────
await test("vector: +x con α 6° y β 4° (misma fórmula que flowdir.py)", () => {
  const v = lib.flowVector("+x", 6, 4);
  near(v, [Math.cos(rad(6)) * Math.cos(rad(4)), Math.sin(rad(4)), Math.sin(rad(6)) * Math.cos(rad(4))]);
});
for (const axis of lib.FLOW_AXES) {
  await test(`vector: ${axis} con α y β`, () => {
    near(lib.flowVector(axis, 0, 0), lib.AXIS_VEC[axis]);
    const up = lib.AXIS_VEC[lib.defaultUp(axis)];
    const side = lib.cross(up, lib.AXIS_VEC[axis]);
    const va = lib.flowVector(axis, 20, 0);
    assert.ok(Math.abs(lib.dot(va, up) - Math.sin(rad(20))) < 1e-12);
    const vb = lib.flowVector(axis, 0, -15);
    assert.ok(Math.abs(lib.dot(vb, side) - Math.sin(rad(-15))) < 1e-12);
    const v = lib.flowVector(axis, 12, -7);
    assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-12);
    // Ida y vuelta: vector → ángulos.
    const back = lib.readFlow(v);
    assert.deepEqual([back.axis, back.alpha, back.beta], [axis, 12, -7]);
  });
}
await test("petición: sin ángulos viaja el eje (vale en 1.0); con ángulos, el objeto 1.1", () => {
  assert.equal(lib.flowSpec({ axis: "-y", alpha: 0, beta: 0 }), "-y");
  assert.deepEqual(lib.flowSpec({ axis: "+x", alpha: 6, beta: 0 }), { axis: "+x", alpha_deg: 6, beta_deg: 0 });
  const r = lib.applyDomain(defaultMeshRequest("a.step"), { kind: "external", flow: { axis: "+x", alpha: 6, beta: 0 }, orientation: "flow", margins: lib.DEFAULT_MARGINS });
  assert.equal(r.contract, "cfd-mesh/1.1");
  assert.equal(r.domain.enclosure.orientation, "flow");
});
await test("recinto: alineado con -x igual que el test del mallador", () => {
  const box = lib.enclosureBox([0, 0, 0, 1, 0.5, 0.2], 1, "-x", lib.AXIS_VEC["-x"], "axis", lib.DEFAULT_MARGINS);
  const xs = [0, 1, 2].map((k) => box.corners.map((c: number[]) => c[k]));
  near(xs.map((c) => Math.min(...c)), [-10, -5, -5], 1e-12);
  near(xs.map((c) => Math.max(...c)), [6, 5.5, 5.2], 1e-12);
});
await test("recinto: etiquetas por n·v (girado, alineado, flujo empinado)", () => {
  const count = (b: { faces: { label: string }[] }) => b.faces.reduce((m: Record<string, number>, f) => ({ ...m, [f.label]: (m[f.label] ?? 0) + 1 }), {});
  const v = lib.flowVector("+x", 20, -10);
  assert.deepEqual(count(lib.enclosureBox(lib.UNIT_BODY, 1, "+x", v, "flow", lib.DEFAULT_MARGINS)), { inlet: 1, outlet: 1, farfield: 4 });
  assert.deepEqual(count(lib.enclosureBox(lib.UNIT_BODY, 1, "+x", v, "axis", lib.DEFAULT_MARGINS)), { inlet: 1, outlet: 1, farfield: 4 });
  const steep = lib.specVector([1, 0, 2]);
  const b = lib.enclosureBox(lib.UNIT_BODY, 1, "+x", steep, "axis", lib.DEFAULT_MARGINS);
  const inlet = b.faces.find((f: { label: string }) => f.label === "inlet");
  near(inlet.normal, [0, 0, -1]);
});

// ── Aviso de inclinación ────────────────────────────────────────────────────
await test("avisos: Quasar sin límite, Fluent aviso y rechazo pasados 30°, girado sin aviso", () => {
  const w = (engine: string, a: number, b: number, orientation = "axis") =>
    lib.domainWarnings({ kind: "external", engine, axis: "+x", v: lib.flowVector("+x", a, b), orientation }).map((x: { code: string }) => x.code);
  assert.deepEqual(w("quasar", 0, 0), []);
  assert.deepEqual(w("quasar", 6, 0), ["inclined_axis_quasar"]);
  assert.deepEqual(w("fluent", 20, 0), ["inclined_axis_fluent"]);
  assert.deepEqual(w("fluent", 30, 30), ["fluent_over_limit"]);
  assert.deepEqual(w("fluent", 30, 30, "flow"), []);
  assert.deepEqual(lib.domainWarnings({ kind: "internal", engine: "fluent", axis: "+x", v: lib.flowVector("+x", 30, 0), orientation: "axis" }), []);
  assert.equal(lib.domainSummary("external", { axis: "+x", alpha: 6, beta: 0 }, { external: "Externo", internal: "Interno" }), "Externo · +X · α 6°");
});

// ── Componentes ─────────────────────────────────────────────────────────────
const h = React.createElement;
function mount(el: unknown) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(h(LocaleProvider, { defaultLocale: "es" }, el)));
  return { host, root };
}
function setRange(input: HTMLInputElement, value: number) {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, String(value));
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
}
const click = (el: Element | null | undefined) => {
  assert.ok(el, "elemento no encontrado");
  act(() => (el as HTMLElement).dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })));
};
const byText = (host: Element, text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);

function Controlled({ engine, onInternal, log }: { engine: string; onInternal: () => void; log: unknown[] }) {
  const [req, setReq] = React.useState(defaultMeshRequest("cuerpo.step"));
  return h(CfdDomainInspector, {
    req,
    engine,
    bodyLength: 0.4,
    onInternal,
    onMesh: () => log.push("mesh"),
    onChange: (r: unknown) => {
      log.push(r);
      setReq(r);
    },
  });
}

await test("inspector: eje, α y β cambian la petición y el vector leído", () => {
  const log: unknown[] = [];
  const { host, root } = mount(h(Controlled, { engine: "quasar", onInternal: () => {}, log }));
  click(byText(host, "+Y"));
  setRange(host.querySelector("#cfd-alpha") as HTMLInputElement, 10);
  setRange(host.querySelector("#cfd-beta") as HTMLInputElement, -5);
  const last = log.at(-1) as { domain: { flow_direction: unknown }; contract: string };
  assert.deepEqual(last.domain.flow_direction, { axis: "+y", alpha_deg: 10, beta_deg: -5 });
  assert.equal(last.contract, "cfd-mesh/1.1");
  assert.equal(host.querySelector("[data-testid=cfd-flow-vector]")?.textContent, lib.fmtVec(lib.flowVector("+y", 10, -5)));
  assert.equal(host.querySelector("[data-testid=cfd-alpha-value]")?.textContent, "10°");
  // Recinto alineado + Quasar: aviso informativo, no de error.
  assert.equal(host.querySelector("[data-warning]")?.getAttribute("data-warning"), "inclined_axis_quasar");
  assert.ok(host.textContent?.includes("L = 400.0 mm"));
  click(byText(host, "Restablecer"));
  assert.equal((log.at(-1) as { domain: { flow_direction: unknown } }).domain.flow_direction, "+x");
  act(() => root.unmount());
});

await test("inspector: aviso de inclinación con Fluent y desaparece al girar el recinto", () => {
  const log: unknown[] = [];
  const { host, root } = mount(h(Controlled, { engine: "fluent", onInternal: () => {}, log }));
  setRange(host.querySelector("#cfd-alpha") as HTMLInputElement, 30);
  setRange(host.querySelector("#cfd-beta") as HTMLInputElement, 30);
  const warn = host.querySelector("[data-warning]");
  assert.equal(warn?.getAttribute("data-warning"), "fluent_over_limit");
  assert.equal(warn?.getAttribute("role"), "alert");
  assert.ok(warn?.textContent?.includes("41.4°"), warn?.textContent ?? "");
  click(byText(host, "Girado con el flujo"));
  assert.equal(host.querySelector("[data-warning]"), null);
  assert.equal((log.at(-1) as { domain: { enclosure: { orientation: string } } }).domain.enclosure.orientation, "flow");
  assert.equal(host.querySelector("[data-testid=cfd-face-counts]")?.textContent, "Caras: 1 entrada · 1 salida · 4 far-field");
  act(() => root.unmount());
});

await test("inspector: «Interno» lleva a la pantalla 2 y «Volver a externo» regresa", () => {
  const log: unknown[] = [];
  let internal = 0;
  const { host, root } = mount(h(Controlled, { engine: "quasar", onInternal: () => (internal += 1), log }));
  click(byText(host, "Interno"));
  assert.equal(internal, 1);
  assert.equal((log.at(-1) as { domain: { mode: string } }).domain.mode, "internal");
  assert.ok(host.querySelector("[data-testid=cfd-extract-step]"), "falta la tarjeta de extraer fluido");
  click(byText(host, "Volver a externo"));
  assert.equal((log.at(-1) as { domain: { mode: string } }).domain.mode, "external");
  assert.ok(host.querySelector("[data-testid=cfd-domain-inspector]"));
  // «Mi CAD ya es el fluido»: se queda en interno, sin dirección ni recinto.
  click(byText(host, "Interno"));
  click(byText(host, "Mi CAD ya es el fluido"));
  assert.ok(host.querySelector("[data-testid=cfd-domain-inspector]"));
  assert.equal(host.querySelector("#cfd-alpha"), null);
  click(byText(host, "Mallar y seguir"));
  assert.equal(log.at(-1), "mesh");
  act(() => root.unmount());
});

// ── Pasos del caso ──────────────────────────────────────────────────────────
const t = (path: string, vars?: Record<string, string | number>) => translate("es", path, vars);
await test("pasos: estados y subtítulos", () => {
  const base = { active: "domain", geometry: "ala.step", domainSummary: "Externo · +X · α 6°", domainWarnings: 0, mesh: { status: "none" } };
  const s1 = buildCaseSteps(base, t);
  assert.deepEqual(s1.map((s: { status: string }) => s.status), ["done", "active", "pending", "pending", "pending", "pending"]);
  assert.equal(s1[1].subtitle, "Externo · +X · α 6°");
  assert.deepEqual(s1.map((s: { enabled: boolean }) => s.enabled), [false, true, true, false, false, false]);
  const s2 = buildCaseSteps({ ...base, active: "mesh", mesh: { status: "ok", cells: 12345, verdict: "pass" } }, t);
  assert.deepEqual(s2.slice(0, 3).map((s: { status: string }) => s.status), ["done", "done", "active"]);
  assert.ok(s2[2].subtitle.includes("pass"));
  const s3 = buildCaseSteps({ ...base, domainWarnings: 1, geometry: null }, t);
  assert.equal(s3[1].status, "warn");
  assert.equal(s3[2].enabled, false);
  assert.equal(s3[0].subtitle, "Sin geometría");
});
await test("pasos: estado con texto y plantilla", () => {
  let chosen = "";
  const steps = buildCaseSteps({ active: "domain", geometry: "ala.step", domainSummary: "Externo", domainWarnings: 0, mesh: { status: "none" } }, t);
  const { host, root } = mount(h(CfdCaseSteps, { steps, active: "domain", onSelect: () => {}, template: lib.matchTemplate("external", lib.DEFAULT_MARGINS), onTemplate: (tp: { id: string }) => (chosen = tp.id) }));
  const dom1 = host.querySelector("[data-step=domain]");
  assert.equal(dom1?.getAttribute("aria-current"), "step");
  assert.ok(dom1?.textContent?.includes("activo"));
  assert.ok(host.querySelector("[data-testid=cfd-template-card]")?.textContent?.includes("Aerodinámica externa"));
  click(byText(host, "Cambiar plantilla"));
  click([...host.querySelectorAll("[role=option]")].find((o) => o.textContent === "Cuerpo romo, estela larga"));
  assert.equal(chosen, "external_bluff");
  act(() => root.unmount());
});
await test("inserto de derrape: β en el texto accesible", () => {
  const { host, root } = mount(h(SideslipInset, { flow: { axis: "+x", alpha: 0, beta: -12 } }));
  assert.ok(host.querySelector("svg")?.getAttribute("aria-label")?.endsWith("β −12°"));
  act(() => root.unmount());
});

console.log(`\n${passed} pruebas pasan${process.exitCode ? " (CON FALLOS)" : ""}`);
