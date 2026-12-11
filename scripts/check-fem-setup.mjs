// From frontend/: FEM_TEST_MODULES=<esbuild node_modules> FEM_TEST_BROWSER_MODULES=<playwright node_modules>
// node scripts/check-fem-setup.mjs. All output goes to FEM_TEST_OUTPUT or a temporary directory.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { build } = require(path.join(process.env.FEM_TEST_MODULES, "esbuild"));
const { chromium } = require(path.join(process.env.FEM_TEST_BROWSER_MODULES, "playwright"));
const output = process.env.FEM_TEST_OUTPUT ?? fs.mkdtempSync(path.join(os.tmpdir(), "fem-setup-"));
fs.mkdirSync(output, { recursive: true });
await build({ entryPoints: ["scripts/harness/fem-setup.tsx"], outfile: path.join(output, "app.js"),
  bundle: true, format: "iife", platform: "browser", tsconfig: "tsconfig.json",
  define: { "process.env.NODE_ENV": '"development"', "process.env.NEXT_PUBLIC_API_URL": '"http://fixture"' },
  plugins: [{ name: "fixture-services", setup(b) {
    b.onLoad({ filter: /[/\\]lib[/\\]auth\.ts$/ }, () => ({ loader: "ts", contents:
      "export const fetchWithAuth=(...a)=>fetch(...a); export const getAccessToken=()=> 'fixture'; export const DJANGO_API_BASE='';" }));
    b.onLoad({ filter: /[/\\]stores[/\\]agentStream\.ts$/ }, () => ({ loader: "ts", contents:
      "const state={messages:[],connected:false,connect:()=>{},sendMessage:async()=>{}}; export const useAgentStream=(sel)=>sel(state);" }));
  } }] });
const css = await require("postcss")([require("@tailwindcss/postcss")()]).process(
  fs.readFileSync("src/app/globals.css", "utf8"), { from: path.resolve("src/app/globals.css") });
fs.writeFileSync(path.join(output, "style.css"), css.css);
const html = '<!doctype html><html class="dark"><head><meta charset="UTF-8"><link rel="stylesheet" href="/style.css"></head>' +
  '<body style="margin:0; font-family:system-ui; --quasar-font-mono:monospace; --quasar-font-display:system-ui"><div id="root" style="height:100vh"></div><script src="/app.js"></script></body></html>';
const server = http.createServer((req, res) => {
  if (req.url?.split("?")[0] === "/") { res.setHeader("Content-Type", "text/html; charset=utf-8"); res.end(html); }
  else if (req.url === "/app.js" || req.url === "/style.css") {
    res.setHeader("Content-Type", req.url.endsWith("css") ? "text/css" : "text/javascript");
    res.end(fs.readFileSync(path.join(output, req.url.slice(1))));
  } else { res.statusCode = 404; res.end(); }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const browser = await chromium.launch({ headless: true, channel: "msedge" });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByRole("button", { name: "Agregar carga", exact: true }).click();
  await page.getByRole("button", { name: "Agregar carga", exact: true }).click();
  assert.equal(await page.getByLabel("Cara o grupo de caras", { exact: true }).count(), 3);
  // Two independent loads on the same face, while the support remains untouched.
  await page.getByLabel("Cara o grupo de caras", { exact: true }).nth(1).selectOption("QFACE_2");
  await page.getByLabel("Cara o grupo de caras", { exact: true }).nth(2).selectOption("QFACE_2");
  await page.getByLabel("Fx (N)", { exact: true }).nth(0).fill("25");
  await page.getByLabel("Fz (N)", { exact: true }).nth(1).fill("-500");
  await page.locator("aside").evaluate((el) => { el.scrollTop = 300; });
  await page.screenshot({ path: path.join(output, "fem-loads.png") });
  // The support target can be assigned by a real WebGL raycast.
  await page.getByRole("button", { name: "Seleccionar en el visor", exact: true }).nth(0).click();
  const canvas = page.locator("canvas");
  await canvas.click({ position: { x: 350, y: 180 } });
  await page.getByRole("status").waitFor({ state: "hidden" });
  const selected = await page.getByLabel("Cara o grupo de caras", { exact: true }).nth(0).inputValue();
  assert.match(selected, /^QFACE_/);
  await page.getByLabel("giro (rpm)", { exact: true }).fill("3000");
  await page.getByLabel("X (mm)", { exact: true }).fill("125");
  await page.getByLabel("Y (mm)", { exact: true }).fill("-50");
  await page.getByLabel("dx", { exact: true }).fill("1");
  await page.getByLabel("dy", { exact: true }).fill("2");
  assert.equal(await page.getByLabel("eje", { exact: true }).inputValue(), "__custom__");
  await page.getByRole("button", { name: "Resolver", exact: true }).click();
  assert.deepEqual(await page.evaluate(() => window.submitted.rotation.axis_direction), [1, 2, 1]);
  // Zero direction blocks solving; restoring it enables the solve again.
  for (const k of ["dx", "dy", "dz"]) await page.getByLabel(k, { exact: true }).fill("0");
  assert.equal(await page.getByRole("button", { name: "Resolver", exact: true }).isDisabled(), true);
  await page.getByLabel("dz", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Resolver", exact: true }).click();
  const submitted = await page.evaluate(() => window.submitted);
  assert.equal(submitted.supports.length, 1);
  assert.equal(submitted.supports[0].group, selected);
  assert.equal(submitted.loads.length, 2);
  assert.equal(submitted.loads[0].vector[0], 25);
  assert.equal(submitted.loads[1].vector[2], -500);
  assert.deepEqual(submitted.rotation.axis_origin, [0.125, -0.05, 0]);
  // Position the origin on the surface; coordinates in the request remain in meters.
  await page.getByRole("button", { name: "Colocar origen del eje sobre la superficie", exact: true }).click();
  await canvas.click({ position: { x: 350, y: 180 } });
  await page.getByRole("status").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Resolver", exact: true }).click();
  const pickedOrigin = await page.evaluate(() => window.submitted.rotation.axis_origin);
  assert.ok(pickedOrigin.some((v) => Math.abs(v) > 0.01));
  assert.ok(pickedOrigin.every((v) => v >= -1e-6 && v <= 1.000001));
  // Removing one load preserves the other load's values.
  await page.getByRole("button", { name: "Eliminar condición", exact: true }).nth(1).click();
  await page.getByRole("button", { name: "Resolver", exact: true }).click();
  assert.equal(await page.evaluate(() => window.submitted.loads[0].vector[2]), -500);
  assert.equal(await page.evaluate(() => window.submitted.loads.length), 1);
  await page.locator("aside").evaluate((el) => { el.scrollTop = 0; });
  await page.screenshot({ path: path.join(output, "fem-setup.png") });
  await page.getByRole("button", { name: "Colocar origen del eje sobre la superficie", exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(output, "fem-axis.png") });
  await page.goto(`http://127.0.0.1:${server.address().port}/?reliability=1`);
  await page.getByRole("button", { name: "Ver malla", exact: true }).waitFor();
  assert.equal(await page.getByLabel("material de solid", { exact: true }).inputValue(), "aluminum");
  await page.getByText("No evaluable", { exact: true }).waitFor();
  await page.getByText("Factor de seguridad mín. (parcial)", { exact: true }).waitFor();
  await page.getByLabel("Campo", { exact: true }).selectOption("safety_factor");
  await page.getByText("Gris: no evaluable · escala limitada a 15", { exact: true }).waitFor();
  await page.screenshot({ path: path.join(output, "fem-safety-validity.png") });
  await page.getByLabel("Recuperación de tensiones", { exact: true }).selectOption("element");
  await page.getByRole("button", { name: "Ver malla", exact: true }).waitFor();
  await page.getByLabel("Punto de consulta (mm)", { exact: true }).fill("500 500 500");
  await page.getByRole("button", { name: "Consultar punto", exact: true }).click();
  await page.getByText("strong · 1", { exact: true }).waitFor();
  await page.getByText("unknown · 2", { exact: true }).waitFor();
  await page.getByLabel("Corte de resultados", { exact: true }).selectOption("x");
  await page.getByText("Corte sobre teselación de C3D10; la sonda usa interpolación isoparamétrica.", { exact: true }).waitFor();
  await page.getByLabel("Posición del corte (mm)", { exact: true }).fill("500");
  await page.getByRole("button", { name: "Ver malla", exact: true }).waitFor();
  await page.screenshot({ path: path.join(output, "fem-field-inspection.png") });
  await page.getByLabel("Corte de resultados", { exact: true }).selectOption("none");
  await page.getByLabel("Recuperación de tensiones", { exact: true }).selectOption("region");
  await page.getByLabel("Nombre del caso", { exact: true }).fill("Caso de comprobación");
  await page.getByRole("button", { name: "Guardar revisión", exact: true }).click();
  await page.getByText("c-0123456789ab · r1 · abc123", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Guardar revisión", exact: true }).click();
  await page.getByText("c-0123456789ab · r2 · abc123", { exact: true }).waitFor();
  await page.getByLabel("Revisión del caso", { exact: true }).selectOption("1");
  await page.getByText("c-0123456789ab · r1 · abc123", { exact: true }).waitFor();
  await page.getByLabel("Revisión del caso", { exact: true }).selectOption("2");
  await page.getByText("c-0123456789ab · r2 · abc123", { exact: true }).waitFor();
  await page.getByLabel("Comparar con otra corrida", { exact: true }).selectOption("f-111111111111");
  await page.getByRole("button", { name: "Comparar", exact: true }).click();
  await page.getByText("Misma malla", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Iniciar tres mallas", exact: true }).click();
  await page.getByText("Magnitudes comprobadas estables dentro de las tolerancias.", { exact: false }).waitFor();
  const studyRequest = await page.evaluate(() => window.studyRequest);
  assert.equal(studyRequest.max_dof, 200000);
  assert.equal(studyRequest.tolerance, .02);
  await page.getByLabel("Historial de corridas", { exact: true }).selectOption("f-111111111111");
  await page.getByRole("button", { name: "Ver malla", exact: true }).waitFor();
  await page.getByLabel("Historial de corridas", { exact: true }).selectOption("f-0123456789ab");
  await page.getByRole("button", { name: "Ver malla", exact: true }).waitFor();
  await page.getByRole("button", { name: "Modal", exact: true }).click();
  assert.equal(await page.getByLabel("Solver", { exact: true }).count(), 0);
  await page.getByText("Caso modificado.", { exact: false }).waitFor();
  await page.getByRole("button", { name: "Ver configuración resuelta", exact: true }).click();
  assert.equal(await page.getByLabel("Solver", { exact: true }).count(), 1);
  await page.getByRole("button", { name: "Resolver", exact: true }).click();
  await page.getByRole("button", { name: "Cancelar cálculo", exact: true }).click();
  await page.getByRole("button", { name: "Cancelar cálculo", exact: true }).waitFor({ state: "hidden" });
  assert.deepEqual(errors, []);
  console.log(`FEM UI passed: setup, validity, cases/revisions, history/comparison, field recovery, probes, sections, convergence, modal and cancellation. ${output}`);
} finally { await browser.close(); server.close(); }
