// CFD-8: navegación, credenciales, unidades, estados y guardas de motor.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

if (!process.env.JSDOM_DIR) throw new Error("JSDOM_DIR: carpeta con jsdom instalado (npm i jsdom@24)");
const { JSDOM } = createRequire(pathToFileURL(`${process.env.JSDOM_DIR}/`).href)("jsdom");
import assert from "node:assert/strict";

const FRONT = new URL("../../", import.meta.url).href;
const dom = new JSDOM("<!doctype html><html><body><div id=root></div></body></html>", { pretendToBeVisual: true, url: "http://localhost/" });
const g = globalThis as Record<string, unknown>;
for (const k of ["window", "document", "location", "navigator", "localStorage", "HTMLElement", "HTMLInputElement", "HTMLSelectElement", "Node", "Event", "MouseEvent", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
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
const h = React.createElement;

const { CfdWorkspaceHeader } = await import(FRONT + "src/components/cad/cfd/CfdWorkspace.tsx");
const { CfdDomainInspector } = await import(FRONT + "src/components/cad/cfd/CfdDomainInspector.tsx");
const { defaultMeshRequest } = await import(FRONT + "src/lib/meshing.ts");
const { LocaleProvider, translate } = await import(FRONT + "src/lib/i18n/index.tsx");
const { CfdRunRegistry } = await import(FRONT + "src/components/cad/cfd/CfdRunRegistry.tsx");
const { useCadNavigation } = await import(FRONT + "src/stores/cadNavigation.ts");
const { Quantity } = await import(FRONT + "src/components/turbo/Quantity.tsx");
const { TrustBadge, StatusDot } = await import(FRONT + "src/components/turbo/StatusDot.tsx");
const { api, fetchBinary } = await import(FRONT + "src/lib/turbo/api.ts");
const { dispatchCanvasEvent } = await import(FRONT + "src/lib/agent-canvas-bridge.ts");

const calls: {url: string; auth: string | null}[] = [];
const rows = [
  {engine: "quasar", run_id: "cn-123456789abc", mesh_run_id: "m-123456789abc", status: "completed"},
  {engine: "fluent", run_id: "cfd-123456789abc", mesh_run_id: "m-123456789abc", status: "running"},
  {engine: "multall", run_id: "abc123abc123", case_id: "case123456", status: "stopped", trust: "suspect"},
];
localStorage.setItem("quasar_access_token", "test-jwt");
g.fetch = async (url: string, init: RequestInit = {}) => {
  calls.push({url: String(url), auth: new Headers(init.headers).get("Authorization")});
  if (String(url).endsWith("/api/cfd/registry")) return Response.json(rows);
  if (String(url).endsWith("/api/turbo/cases")) return Response.json([]);
  if (String(url).includes("/deck/schema") || String(url).endsWith("/sweeps")) return Response.json([]);
  // Corrida terminada del ejemplo radial (cifras reales de vendor/turbostudio/examples/radial-sample).
  if (String(url).endsWith("/api/turbo/runs/r9000")) return Response.json({run_id:"r9000", case_id:null, status:"succeeded", step:"multall",
    phase_step:9000, of:9000, elapsed_s:1, eta_seconds:null, n_history:1, warnings:[], error:null,
    quality:{trust:"suspect", flags:["NOT_CONVERGED"], flag_help:{NOT_CONVERGED:"final EAVG above the limit set by the deck"}, converged:false,
      convergence_limit:0.001, final_eavg:0.0015, final_rat_flow:1.001, flow_imbalance:0.001, steps_run:9000, steps_max:9000,
      mesh_valid:true, stopped_by_user:false, status:"succeeded"},
    y:{eta_tt:0.8699, PR_tt:2.145, mdot_in:3.2558}, units:{eta_tt:"-", PR_tt:"-", mdot_in:"kg/s"}, grid:{IM:37, JM_total:222, KM:37}, mesh:null});
  if (String(url).includes("/runs/r9000/history")) return Response.json({columns:["step","eavg","econt","rat_flow"], rows:[[9000,0.0015,0.0102,1.001]]});
  if (String(url).includes("/runs/r9000/log")) return new Response(" 9000 -0.2416  22 222  37  0.0015");
  if (String(url).includes("/runs/r9000/field/meta")) return Response.json({rows:[{nblades:29},{nblades:8}], warning:"",
    variables:[{key:"MACH_REL", label:"RELATIVE Mach", unit:"-", min:0.001, max:1.94, p01:0.062, p99:1.511}]});
  return new Response(new Uint8Array([84,83,77,49]));
};

const settle = () => act(async () => { for (let i=0; i<5; i++) await new Promise(r => setTimeout(r,0)); });
function mount(child: unknown) {
  const host = document.createElement("div"); document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(h(LocaleProvider, {defaultLocale: "es"}, child)));
  return {host, root};
}
const click = (el: Element | undefined | null) => {
  assert.ok(el); act(() => el.dispatchEvent(new dom.window.MouseEvent("click", {bubbles:true})));
};
let passed = 0;
async function test(name: string, fn: () => unknown) {
  await fn(); console.log(`ok ${name}`); passed++;
}

await test("MULTALL fijo y explicación de los otros motores", () => {
  const v = mount(h(CfdWorkspaceHeader, {part:"Rotor", engine:"multall", onEngine:()=>assert.fail("fixed engine")}));
  assert.match(v.host.textContent!, /MULTALL/);
  assert.equal(v.host.querySelectorAll('button[role="radio"]:disabled').length,2);
  assert.match(v.host.textContent!, /periodicidad rotacional/);
  act(() => v.root.unmount());
});
await test("Tipo de flujo lleva a Turbomaquinaria", () => {
  let opened = false;
  const v = mount(h(CfdDomainInspector, {req: defaultMeshRequest("rotor.step"), engine:"quasar", bodyLength:1,
    onChange:()=>{}, onTurbo:()=>{opened=true;}}));
  click([...v.host.querySelectorAll("button")].find(b => b.textContent === "Turbomaquinaria"));
  assert.ok(opened); act(() => v.root.unmount());
});
await test("registro común navega con motor y conserva estado y trust", async () => {
  const v = mount(h(CfdRunRegistry)); await settle();
  assert.match(v.host.textContent!, /QUASAR/); assert.match(v.host.textContent!, /FLUENT/);
  assert.match(v.host.textContent!, /Parada limpia.*trust: suspect/);
  click([...v.host.querySelectorAll("button")].find(b=>b.textContent?.includes("abc123abc123")));
  assert.equal(useCadNavigation.getState().pendingOpen?.kind,"cfd_turbo");
  click([...v.host.querySelectorAll("button")].find(b=>b.textContent?.includes("cn-")));
  assert.deepEqual(useCadNavigation.getState().pendingOpen,{kind:"mesh",runId:"m-123456789abc",solveRunId:"cn-123456789abc",solveEngine:"quasar"});
  act(() => v.root.unmount());
});
await test("JSON y binarios usan JWT del host y su puerto", async () => {
  await api.listCases(); await fetchBinary("http://127.0.0.1:8000/api/turbo/runs/a/field/surfaces");
  assert.ok(calls.length >= 3 && calls.every(c=>c.auth === "Bearer test-jwt"));
  assert.ok(calls.every(c=>!c.url.includes(":8010")));
});
await test("cantidades ausentes y adimensionales; estados con texto", () => {
  const v = mount(h("div",null,h(Quantity,{value:2,unit:"kg/s"}),h(Quantity,{value:null,unit:"Pa"}),h(TrustBadge,{trust:"suspect",flags:["NOT_CONVERGED"]}),h(StatusDot,{status:"stopped"})));
  assert.match(v.host.textContent!, /kg\/s/); assert.match(v.host.textContent!, /—/);
  assert.match(v.host.textContent!, /Suspect/); assert.match(v.host.textContent!, /Stopped/);
  act(() => v.root.unmount());
});
await test("QUO abre el caso integrado", () => {
  dispatchCanvasEvent("turbo_open_in_ui",{},JSON.stringify({panel:"cfd_turbo",case_id:"case123456",run_id:"abc123abc123"}));
  assert.deepEqual(useCadNavigation.getState().pendingOpen,{kind:"cfd_turbo",caseId:"case123456",runId:"abc123abc123"});
});
await test("los cinco pasos y las advertencias están en ambos idiomas", async () => {
  for (const locale of ["en","es"] as const) for (const key of ["meanline","blades","run","results","data","axial","meshOnly"])
    assert.notEqual(translate(locale,`cad.turbo.${key}`),`cad.turbo.${key}`);
});
await test("recorrido guiado: mapa con la cadena y pasos con su programa", async () => {
  const { TurboWorkspace } = await import(FRONT + "src/components/cad/cfd/TurboWorkspace.tsx");
  const v = mount(h(TurboWorkspace, {part:"Rotor",onBack:()=>{}}));
  await settle();
  assert.deepEqual([...v.host.querySelectorAll("[data-step]")].map(e => e.getAttribute("data-step")),
    ["map","meanline","blades","run","results","data"]);
  assert.match(v.host.textContent!, /MEANGEN · Pendiente/);
  const cards = v.host.querySelectorAll('[data-testid="turbo-pipeline"] button');
  assert.equal(cards.length,5);
  click(cards[2]);
  assert.match(v.host.textContent!, /MULTALL avanza las ecuaciones del flujo viscoso/);
  assert.match(v.host.textContent!, /Qué puede salir mal/);
  click(v.host.querySelector('[data-step="blades"]')); await settle();
  assert.match(v.host.textContent!, /Álabes y malla: comprobar la máquina/);
  click([...v.host.querySelectorAll('button[role="tab"]')].find(b => b.textContent === "Un álabe (CAD)")); await settle();
  assert.match(v.host.textContent!, /Prepara los álabes desde el paso de línea media/);
  click(v.host.querySelector('[data-step="meanline"]')); await settle();
  const branch = v.host.querySelector('select[aria-label="MEANGEN branch"]') as HTMLSelectElement;
  act(() => { branch.value="AXI"; branch.dispatchEvent(new dom.window.Event("change", {bubbles:true})); });
  assert.match(v.host.textContent!, /rama AXIAL no está verificada/);
  act(() => v.root.unmount());
});
await test("resultados: veredicto primero, máquina completa por filas y cortes", async () => {
  const { TurboWorkspace } = await import(FRONT + "src/components/cad/cfd/TurboWorkspace.tsx");
  const v = mount(h(TurboWorkspace, {part:"Rotor",onBack:()=>{},initialRun:"r9000"}));
  await settle(); await settle();
  const text = () => v.host.textContent!;
  assert.match(text(), /CONFIANZA · DUDOSA/);
  assert.match(text(), /No converge/); assert.match(text(), /El gasto cierra/);
  assert.match(text(), /No se superpone a sólidos CAD/);
  assert.ok(text().indexOf("CONFIANZA") < text().indexOf("Rendimiento total a total"), "el veredicto va antes que las cifras");
  // Cada fila con SU número de álabes; las dos visibles por defecto y la carcasa apagada.
  const boxes = [...v.host.querySelectorAll('input[type="checkbox"]')] as HTMLInputElement[];
  assert.match(text(), /Fila 1 · 29 álabes/); assert.match(text(), /Fila 2 · 8 álabes/);
  assert.deepEqual(boxes.map(b => b.checked), [true,true,false]);
  assert.equal(v.host.querySelector('[data-step="results"] span span:last-child')?.textContent, "Calidad y campos · Revisar");
  click([...v.host.querySelectorAll('button[role="tab"]')].find(b => b.textContent === "Cortes")); await settle();
  const layer = v.host.querySelector('select[aria-label="Layer"]') as HTMLSelectElement;
  act(() => { layer.value="b2b"; layer.dispatchEvent(new dom.window.Event("change", {bubbles:true})); });
  assert.ok(v.host.querySelector('input[type="range"]'), "el B2B elige la altura del corte");
  click(v.host.querySelector('[data-step="blades"]')); await settle();
  assert.match(text(), /37 \/ 48/); assert.match(text(), /222 \/ 700/);
  act(() => v.root.unmount());
});
await test("la ayuda del campo encuentra su línea en el deck", async () => {
  const { deckLineOf } = await import(FRONT + "src/components/cad/cfd/TurboGuide.tsx");
  const deck = ["T   TURBO_TYP", "   10000.000             ROTATION SPEED, RPM", ""].join("\n");
  assert.equal(deckLineOf(deck, {label:"ROTATION SPEED, RPM"}), 2);
  assert.equal(deckLineOf(deck, {label:"MASS FLOW RATE, FLOWIN."}), null);
});
console.log(`CFD-8: ${passed} checks passed`);
