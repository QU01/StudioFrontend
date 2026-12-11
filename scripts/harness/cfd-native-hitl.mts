// CFD-9: tarjeta de aprobación y acceso a la corrida nativa de QUO.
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

const { CadHitlContent, CAD_HITL_TOOLS, cadHitlApproveLabel, cadHitlApproveTone } = await import(FRONT+"src/components/agent/cockpit/CadHitlContent.tsx");
const { CfdNativeRunChip, nativeRunIdFrom } = await import(FRONT+"src/components/cad/cfd/CfdNativeRunChip.tsx");
const { LocaleProvider, translate } = await import(FRONT+"src/lib/i18n/index.tsx");
const { useCadNavigation } = await import(FRONT+"src/stores/cadNavigation.ts");

const RUN = "cn-0123456789ab", MESH = "m-0123456789ab";
localStorage.setItem("quasar_access_token","test-jwt");
const calls: string[] = [];
g.fetch = async (url: string, init: RequestInit) => {
  calls.push(String(url));
  assert.equal(new Headers(init.headers).get("Authorization"),"Bearer test-jwt");
  return Response.json({run_id:RUN,mesh_run_id:MESH,status:"ok",summary:{converged:false,convergence_status:"max_iterations"}});
};
const payload = {kind:"cfd_native_solve",request_sha256:"hash",mesh_sha256:"meshhash",summary:{
  solver_version:"quasar-cfd/0.4",mesh_run_id:MESH,mesh_cells:8,mode:"external",quality_verdict:"fail",physics:"laminar",
  fluid:{gamma:1.4,R:287.058,viscosity_law:"constant",mu:1.8e-5,prandtl:0.72},
  pressure_Pa:101325,temperature_K:288.15,velocity_m_s:20,mach:0.058,direction:[1,0,0],
  numerics:{flux:"ausm",order:2,limiter:"venkatakrishnan",cfl_start:5,cfl_max:1000,preconditioning:"auto"},
  convergence:{max_iterations:500,orders:5},reference:{area:null,length:2,moment_center:[0,0,0],lift_direction:null},
  timeout_s:60,estimated_memory_bytes:256*1024**2,memory_budget_bytes:512*1024**2,
  warnings:[{code:"malla_fail",message:"Calidad de malla fail"}],
  zones:[{name:"inlet",mesh_kind:"inlet",condition:"total_pressure_inlet",values:{p0:120000,T0:320}},
         {name:"wall",mesh_kind:"wall",condition:"no_slip_wall",values:{T:300}}],
}};
function mount(child: unknown, locale="es") {
  const host=document.createElement("div"); document.body.appendChild(host);
  const root=createRoot(host);
  act(()=>root.render(h(LocaleProvider,{defaultLocale:locale},child)));
  return {host,root};
}
let count=0;
async function test(name: string, fn:()=>unknown) { await fn(); console.log(`ok ${name}`); count++; }
await test("tarjeta nativa registrada con acción de coste",()=>{
  assert.ok(CAD_HITL_TOOLS.has("cfd_native_solve"));
  assert.equal(cadHitlApproveTone("cfd_native_solve"),"electric");
  const es=(key:string)=>translate("es",key);
  assert.equal(cadHitlApproveLabel("cfd_native_solve",es),"Resolver en Quasar CFD");
});
for (const locale of ["es","en"] as const) await test(`caso, unidades y avisos antes de aprobar (${locale})`,()=>{
  const v=mount(h(CadHitlContent,{tool:"cfd_native_solve",payload}),locale);
  assert.ok(v.host.querySelector('[data-testid="cfd-native-hitl"]'));
  const text=v.host.textContent!;
  for (const expected of [MESH,"101325 Pa","20 m/s","288.15 K","120000 Pa","320 K","300 K","256 MiB","512 MiB","60 s","laminar","Calidad de malla fail"]) assert.ok(text.includes(expected),expected);
  assert.ok(text.includes(locale==="es" ? "área frontal proyectada automática" : "automatic projected frontal area"));
  assert.ok(text.includes(locale==="es" ? "no demuestra convergencia" : "does not establish convergence"));
  act(()=>v.root.unmount());
});
await test("payload incompleto no inventa cifras",()=>{
  const v=mount(h(CadHitlContent,{tool:"cfd_native_solve",payload:{kind:"cfd_native_solve",summary:{}}}));
  assert.ok(v.host.textContent!.includes("—"));
  assert.ok(!v.host.textContent!.includes("NaN"));
  act(()=>v.root.unmount());
});
await test("el artefacto sólo reconoce identificadores nativos estructurados",()=>{
  assert.equal(nativeRunIdFrom("cfd_native_solve",JSON.stringify({run_id:RUN})),RUN);
  assert.equal(nativeRunIdFrom("cfd_native_status",JSON.stringify({run_id:RUN})),RUN);
  assert.equal(nativeRunIdFrom("mesh_cfd",JSON.stringify({run_id:RUN})),null);
  assert.equal(nativeRunIdFrom("cfd_native_solve",JSON.stringify({run_id:"../"+RUN})),null);
  assert.equal(nativeRunIdFrom("cfd_native_solve","pending_confirmation"),null);
});
await test("ok sin converger mantiene el motivo y abre la malla correcta",async()=>{
  const v=mount(h(CfdNativeRunChip,{runId:RUN}));
  await act(async()=>{for(let i=0;i<5;i++) await new Promise(r=>setTimeout(r,0));});
  assert.match(v.host.textContent!,/Terminada/);
  assert.match(v.host.textContent!,/max_iterations/);
  assert.ok(!v.host.textContent!.includes("Convergido"));
  act(()=>v.host.querySelector("button")!.dispatchEvent(new dom.window.MouseEvent("click",{bubbles:true})));
  assert.deepEqual(useCadNavigation.getState().pendingOpen,{kind:"mesh",runId:MESH,solveRunId:RUN,solveEngine:"quasar"});
  assert.equal(calls.length,1);
  act(()=>v.root.unmount());
});
console.log(`CFD-9: ${count} checks passed`);
