// Fase 20: contornos térmicos en el editor y en la petición, y tarjeta «Calor» con un informe real
// (conducto con pared sólida caliente, `fixtures/cfd20-report.json`, sacado de la corrida del test
// `test_duct_with_hot_solid_wall_full_run`). Sin servidor.
// JSDOM_DIR=<carpeta con node_modules/jsdom>; npx tsx --tsconfig tsconfig.json este-fichero.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
if (!process.env.JSDOM_DIR) throw new Error("JSDOM_DIR required");
const { JSDOM } = createRequire(pathToFileURL(`${process.env.JSDOM_DIR}/`).href)("jsdom");
const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost", pretendToBeVisual: true });
const g = globalThis as Record<string, unknown>;
for (const k of ["window", "document", "localStorage", "HTMLElement", "HTMLInputElement", "HTMLSelectElement", "Node", "Event", "MouseEvent", "location"]) g[k] = dom.window[k];
g.IS_REACT_ACT_ENVIRONMENT = true;
localStorage.setItem("quasar_access_token", "fixture");
const FRONT = new URL("../../", import.meta.url).href;
const require = createRequire(FRONT + "package.json");
const React = require("react"), { createRoot } = require("react-dom/client");
const { act } = React, h = React.createElement;
const { LocaleProvider } = await import(FRONT + "src/lib/i18n/index.tsx");
const lib: typeof import("../../src/lib/cfdNative") = await import(FRONT + "src/lib/cfdNative.ts");
const { CfdThermalResults } = await import(FRONT + "src/components/cad/cfd/CfdThermalResults.tsx");
const { CfdPhysicsInspector } = await import(FRONT + "src/components/cad/cfd/CfdPhysicsInspector.tsx");
const report = JSON.parse(readFileSync(new URL("./fixtures/cfd20-report.json", import.meta.url), "utf-8"));
const host = document.createElement("div"); document.body.appendChild(host); const root = createRoot(host);
const render = (node: unknown, locale = "es") => act(() => root.render(h(LocaleProvider, { key: locale, defaultLocale: locale }, node)));
let count = 0;
const check = (name: string) => { count++; console.log(`ok ${name}`); };

const zones = [{ name: "wall", kind: "wall" as const }, { name: "inlet", kind: "inlet" as const }, { name: "outlet", kind: "outlet" as const }];
const form = { ...lib.defaultCaseForm(), physics: "laminar" as const, speedMode: "velocity" as const, velocity: 2,
  boundaries: { wall: { type: "no_slip_wall" as const, heat_flux: 500 } } };
const req = lib.buildNativeRequest(form, "m-111111111111", zones, "+x");
assert.deepEqual(req.boundaries.wall, { type: "no_slip_wall", heat_flux: 500 });
assert.deepEqual(lib.buildNativeRequest(lib.formFromRequest(req), req.mesh_run_id, zones, "+x"), req);
const robin = lib.buildNativeRequest({ ...form, boundaries: { wall: { type: "no_slip_wall", heat_transfer_coefficient: 20, ambient_temperature: 350 } } }, req.mesh_run_id, zones, "+x");
assert.deepEqual(robin.boundaries.wall, { type: "no_slip_wall", heat_transfer_coefficient: 20, ambient_temperature: 350 });
check("heat-flux and convection walls reach the request and survive reopening");

const issues = (b: Record<string, unknown>) => lib.formIssues({ ...form, boundaries: { wall: { type: "no_slip_wall", ...b } } }, zones, "quasar").map(i => i.key);
assert.ok(issues({ temperature: 320, heat_flux: 5 }).includes("cad.cfd.physics.issue.wallThermal_conflict"));
assert.ok(issues({ heat_transfer_coefficient: 5 }).includes("cad.cfd.physics.issue.wallThermal_incomplete"));
assert.ok(!issues({ heat_flux: 5 }).some(k => k.includes("wallThermal")));
assert.equal(lib.wallThermalMode({ type: "no_slip_wall" }), "adiabatic");
check("one thermal mode per wall, convection needs h and T∞ (mirror of the contract)");

render(h(CfdPhysicsInspector, { engine: "quasar", zones, form, setForm: () => {}, selectedZone: "wall", bodyLength: 1, verdict: "pass",
  tetMesh: false, onReview: () => {} }));
const text = host.textContent ?? "";
for (const s of ["Flujo de calor q (hacia el fluido)", "Convección h", "Temperatura ambiente T∞", "W/m²", "W/(m²·K)"]) assert.ok(text.includes(s), s);
const flux = host.querySelector("#bc-wall-heat_flux") as HTMLInputElement | null;
assert.ok(flux && flux.value === "500");
check("zone editor shows the thermal values of a no-slip wall with their units");

render(h(CfdThermalResults, { report }));
const card = host.querySelector("[data-testid=cfd-thermal-results]");
assert.ok(card && host.querySelector("[data-testid=cfd-cht-results]") && host.querySelector("[data-testid=cfd-thermal-mixed]"));
const es = host.textContent ?? "";
assert.match(es, /El calor conjugado convergió en 3 iteraciones exteriores \(Robin\)/);
for (const s of ["hot_face · plate → air", "Potencia que sale del sólido", "Potencia que entra en el fluido", "heater (T fija)", "outlet:", "Balance de todo el sistema"]) assert.ok(es.includes(s), s);
check("Heat card (es): coupling status, both interface powers, solid boundaries, mixed temperatures");
render(h(CfdThermalResults, { report: { ...report, cht: { ...report.cht, converged: false, status: "max_outer_iterations" } } }), "en");
assert.match(host.textContent ?? "", /did NOT converge/);
render(h(CfdThermalResults, { report: { ...report, thermal: undefined, cht: undefined } }));
assert.equal(host.textContent, "");
check("non-converged warning (en) and nothing for runs without heat data");
const exReport = JSON.parse(readFileSync(new URL("./fixtures/cfd21-exchanger-report.json", import.meta.url), "utf-8"));
render(h(CfdThermalResults, { report: exReport }));
assert.ok(host.querySelector("[data-testid=cfd-circuits]") && host.querySelector("[data-testid=cfd-exchanger]"));
const ex = host.textContent ?? "";
for (const s of ["contracorriente (hot → cold)", "Potencia intercambiada", "UA · NTU", "wall_hot: h =", "4V/A_mojada", "Circuito"]) assert.ok(ex.includes(s), s);
render(h(CfdThermalResults, { report: { ...exReport, exchanger: { defined: false, reason: "mismo signo" } } }));
assert.ok((host.textContent ?? "").includes("mismo signo"));
check("phase 21: circuits table, counterflow exchanger (ε, UA, NTU) and declared h/Nu references; undefined exchanger shows its reason");
act(() => root.unmount());
console.log(`${count} checks ok`);
