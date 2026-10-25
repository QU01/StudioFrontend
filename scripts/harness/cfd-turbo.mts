// CFD-8: navegación, credenciales, unidades, estados y guardas de motor.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

if (!process.env.JSDOM_DIR) throw new Error("JSDOM_DIR: carpeta con jsdom instalado (npm i jsdom@24)");
const { JSDOM } = createRequire(pathToFileURL(`${process.env.JSDOM_DIR}/`).href)("jsdom");
import assert from "node:assert/strict";

const FRONT = new URL("../../", import.meta.url).href;
const dom = new JSDOM("<!doctype html><html><body><div id=root></div></body></html>", { pretendToBeVisual: true, url: "http://localhost/" });
const g = globalThis as Record<string, unknown>;
for (const k of ["window", "document", "navigator", "localStorage", "HTMLElement", "HTMLInputElement", "HTMLSelectElement", "Node", "Event", "MouseEvent", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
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

let calls: {url: string; auth: string | null}[] = [];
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
await test("armazón completo: etapas, cortes y marca axial", async () => {
  const { TurboWorkspace } = await import(FRONT + "src/components/cad/cfd/TurboWorkspace.tsx");
  const v = mount(h(TurboWorkspace, {part:"Rotor",onBack:()=>{}}));
  await settle();
  assert.equal(v.host.querySelectorAll("[data-step]").length,5);
  click(v.host.querySelector('[data-step="blades"]')); await settle();
  assert.match(v.host.textContent!, /Geometría facetada de STAGEN/);
  click(v.host.querySelector('[data-step="results"]')); await settle();
  assert.match(v.host.textContent!, /No se superpone a sólidos CAD/);
  const layer = v.host.querySelector('select[aria-label="Layer"]') as HTMLSelectElement;
  act(() => { layer.value="b2b"; layer.dispatchEvent(new dom.window.Event("change", {bubbles:true})); });
  assert.equal(layer.value,"b2b");
  const branch = v.host.querySelector('select[aria-label="MEANGEN branch"]') as HTMLSelectElement;
  act(() => { branch.value="AXI"; branch.dispatchEvent(new dom.window.Event("change", {bubbles:true})); });
  assert.match(v.host.textContent!, /rama AXIAL no está verificada/);
  act(() => v.root.unmount());
});
console.log(`CFD-8: ${passed} checks passed`);
