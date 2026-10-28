// Arnés jsdom de la fase CFD-15: salud del solver en vivo (etapa, GMRES, celdas recortadas, pasos
// rechazados), linaje y recuperación desde checkpoint (reanudar / arranque en caliente). Desde frontend/:
//   JSDOM_DIR=<carpeta> npx --yes tsx --tsconfig tsconfig.json scripts/harness/cfd-recovery.mts
// La API se simula con un `fetch` falso: sin backend ni login.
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
    /* navigator es de sólo lectura en Node 22 */
  }
}
g.IS_REACT_ACT_ENVIRONMENT = true;
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };

const req = createRequire(FRONT + "package.json");
const React = req("react");
const { createRoot } = req("react-dom/client");
const { act } = React;
const h = React.createElement;

const lib = await import(FRONT + "src/lib/cfdNative.ts");
const { CfdRunMonitor } = await import(FRONT + "src/components/cad/cfd/CfdRunPanel.tsx");
const { useCfdRun } = await import(FRONT + "src/components/cad/cfd/useCfdRun.ts");
const { LocaleProvider } = await import(FRONT + "src/lib/i18n/index.tsx");

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`ok  ${name}`);
  } catch (e) {
    console.error(`FAIL ${name}\n${(e as Error)?.stack ?? e}`);
    process.exitCode = 1;
  }
}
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
const byText = (host: Element, text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(text));
const settle = () => act(async () => { for (let i = 0; i < 10; i += 1) await new Promise((r) => setTimeout(r, 0)); });

const mon = (it: number, extra: Record<string, unknown> = {}) => ({
  iteration: it, residuals: { continuity: 1e-3 }, drop_orders: { continuity: 3, momentum: 3, energy: 3 }, cfl: 50, cd: 0.02, cl: 0.1,
  mass_imbalance: 1e-5, s_per_iter: 0.4, krylov_iterations: 12, krylov_info: 0, linear_residual: 0.08, limited_fraction: 0.012,
  rejections: 0, stage: "second_order", flux: "ausm", ...extra,
});
const CONV = { orders: 5, max_iterations: 500 };

await test("salud del solver: etapa, GMRES, celdas recortadas y pasos rechazados", () => {
  const history = [mon(1, { stage: "first_order" }), mon(2, { rejections: 2 }), mon(3, { krylov_info: 30, linear_residual: 0.61 })];
  const run = { run_id: "cn-0123456789ab", mesh_run_id: "m-0123456789ab", status: "running", live: history[2] };
  const { host, root } = mount(h(CfdRunMonitor, { run, history, convergence: CONV, onPartial: () => {}, onCancel: () => {}, partialAvailable: false }));
  const health = host.querySelector('[data-testid="cfd-solver-health"]');
  assert.ok(health, "falta el bloque de salud");
  assert.match(host.querySelector('[data-testid="ind-stage"]')!.textContent!, /2\.º orden/);
  assert.match(host.querySelector('[data-testid="ind-gmres"]')!.textContent!, /0[.,]61.*12 it.*sin llegar a la tolerancia/);
  assert.match(host.querySelector('[data-testid="ind-limited"]')!.textContent!, /1[.,]2/);
  assert.match(host.querySelector('[data-testid="ind-rejected"]')!.textContent!, /^Pasos rechazados2/);
  assert.equal(host.querySelector('[data-testid="cfd-run-recovery"]'), null, "en marcha no se ofrece continuar");
  act(() => root.unmount());
});

await test("corridas antiguas sin instrumentación no muestran el bloque", () => {
  const old = { iteration: 3, residuals: {}, drop_orders: { continuity: 1, momentum: 1, energy: 1 }, cfl: 5, cd: null, cl: null, mass_imbalance: 0 };
  const run = { run_id: "cn-0123456789ab", mesh_run_id: "m-0123456789ab", status: "ok", live: old };
  const { host, root } = mount(h(CfdRunMonitor, { run, history: [old], convergence: CONV, onPartial: () => {}, onCancel: () => {}, partialAvailable: true }));
  assert.equal(host.querySelector('[data-testid="cfd-solver-health"]'), null);
  act(() => root.unmount());
});

await test("recuperación: reanudar y arranque en caliente desde el checkpoint; linaje y aviso de huérfana", () => {
  const modes: string[] = [];
  const run = {
    run_id: "cn-0123456789ab", mesh_run_id: "m-0123456789ab", status: "interrupted",
    error: { code: "reinicio", message: "trabajo interrumpido por reinicio del backend en la iteración 7" },
    recovery: { available: true, checkpoint: "ck-000100", iteration: 100, reason: "periodic", modes: ["resume", "warm_start"] },
    lineage: { mode: "warm_start", parent_run_id: "cn-aaaaaaaaaaaa", checkpoint: "ck-000040", iteration: 40, changes: ["freestream.mach"] },
  };
  const props = { run, history: [mon(100)], convergence: CONV, onPartial: () => {}, onCancel: () => {}, partialAvailable: false, onResume: (m: string) => modes.push(m) };
  const { host, root } = mount(h(CfdRunMonitor, props));
  const rec = host.querySelector('[data-testid="cfd-run-recovery"]');
  assert.ok(rec && /iteración 100/.test(rec.textContent!), rec?.textContent ?? "sin bloque de recuperación");
  assert.match(host.querySelector('[data-testid="cfd-run-lineage"]')!.textContent!, /Arranque en caliente desde cn-aaaaaaaaaaaa \(iteración 40\)/);
  click(byText(host, "Reanudar"));
  click(byText(host, "Arranque en caliente"));
  assert.deepEqual(modes, ["resume", "warm_start"]);
  act(() => root.render(h(LocaleProvider, { defaultLocale: "es" }, h(CfdRunMonitor, { ...props, resuming: true, error: "al reanudar sólo pueden cambiar title" }))));
  assert.ok(byText(host, "Reanudar")!.hasAttribute("disabled"));
  assert.match(host.textContent!, /al reanudar sólo pueden cambiar title/);
  const orphan = { ...run, status: "running", orphaned: true, recovery: undefined, lineage: undefined, checkpoint: { id: "ck-000100", iteration: 100, reason: "periodic", created_at: "" } };
  act(() => root.render(h(LocaleProvider, { defaultLocale: "es" }, h(CfdRunMonitor, { ...props, run: orphan }))));
  assert.match(host.textContent!, /guardando un checkpoint/);
  assert.match(host.querySelector('[data-testid="cfd-run-checkpoint"]')!.textContent!, /iteración 100 \(periodic\)/);
  const noCk = { ...run, recovery: { available: false, relaunch: true }, lineage: undefined };
  act(() => root.render(h(LocaleProvider, { defaultLocale: "es" }, h(CfdRunMonitor, { ...props, run: noCk }))));
  assert.equal(host.querySelector('[data-testid="cfd-run-recovery"]'), null);
  assert.match(host.textContent!, /no dejó checkpoint/);
  act(() => root.unmount());
});

await test("cliente: POST .../resume con el modo y los cambios, y el 409 llega como mensaje", async () => {
  localStorage.setItem("quasar_access_token", "x");
  const posted: { url: string; body: unknown }[] = [];
  g.fetch = async (url: string, init?: { body?: string }) => {
    posted.push({ url, body: JSON.parse(init?.body ?? "null") });
    if (posted.length === 1) return new Response(JSON.stringify({ run_id: "cn-bbbbbbbbbbbb", status: "queued", mesh_run_id: "m-0123456789ab" }), { status: 202 });
    return new Response(JSON.stringify({ detail: { code: "cambio_no_permitido", message: "usa arranque en caliente para ['numerics.cfl_max']", problems: [] } }), { status: 409 });
  };
  const ok = await lib.resumeNativeRun("cn-0123456789ab", "resume", { convergence: { orders: 5, max_iterations: 900 } });
  assert.equal("run" in ok && ok.run.run_id, "cn-bbbbbbbbbbbb");
  assert.match(posted[0].url, /\/api\/cfd\/runs\/cn-0123456789ab\/resume$/);
  assert.deepEqual(posted[0].body, { mode: "resume", changes: { convergence: { orders: 5, max_iterations: 900 } } });
  const bad = await lib.resumeNativeRun("cn-0123456789ab", "resume", { numerics: { cfl_max: 10 } } as never);
  assert.ok("error" in bad && /arranque en caliente/.test(bad.error), JSON.stringify(bad));
});

await test("hook: reanudar manda sólo los criterios de parada; el arranque en caliente, la petición entera", async () => {
  const MESH = { mesh_run_id: "m-0123456789ab", zones: [{ name: "inlet", kind: "inlet" }, { name: "body", kind: "wall" }, { name: "box", kind: "farfield" }], mode: "external", flow_direction: "+x", body_length: 1, cells: 10 };
  const parent = { run_id: "cn-0123456789ab", mesh_run_id: "m-0123456789ab", status: "cancelled", recovery: { available: true, checkpoint: "ck-000010", iteration: 10 } };
  const posts: { url: string; body: Record<string, unknown> }[] = [];
  g.fetch = async (url: string, init?: { method?: string; body?: string }) => {
    const path = url.split("/api/cfd")[1];
    if (init?.method === "POST") {
      posts.push({ url: path, body: JSON.parse(init.body ?? "{}") });
      return new Response(JSON.stringify({ run_id: `cn-${String(posts.length).repeat(12)}`, mesh_run_id: "m-0123456789ab", status: "ok" }), { status: 202 });
    }
    if (path.startsWith("/mesh/")) return new Response(JSON.stringify(MESH));
    if (path.startsWith("/runs?")) return new Response(JSON.stringify([parent]));
    if (path.endsWith("/request")) return new Response(JSON.stringify({ mesh_run_id: "m-0123456789ab", freestream: { mach: 0.8 } }));
    if (path.endsWith("/residuals")) return new Response(JSON.stringify({ run_id: "x", history: [] }));
    if (path.endsWith("/report") || path.endsWith("/fields") || path.includes("/surface")) return new Response("{}", { status: 404 });
    const id = /\/runs\/(cn-[0-9a-f]{12})$/.exec(path)?.[1];
    return new Response(JSON.stringify(id === parent.run_id ? parent : { run_id: id, mesh_run_id: "m-0123456789ab", status: "ok" }));
  };
  let hook: ReturnType<typeof useCfdRun> | null = null;
  function Probe() {
    hook = useCfdRun(true, "m-0123456789ab");
    return null;
  }
  const { root } = mount(h(Probe));
  await settle();
  assert.equal(hook!.run?.run_id, "cn-0123456789ab");
  await act(async () => { await hook!.resume("resume"); });
  await settle();
  assert.equal(posts[0].url, "/runs/cn-0123456789ab/resume");
  assert.deepEqual(Object.keys(posts[0].body.changes as object), ["convergence"]);
  assert.equal(hook!.run?.run_id, "cn-111111111111");
  await act(async () => { await hook!.resume("warm_start"); });
  await settle();
  assert.equal(posts[1].body.mode, "warm_start");
  const changes = posts[1].body.changes as Record<string, unknown>;
  assert.ok(changes.freestream && changes.boundaries && changes.mesh_run_id === "m-0123456789ab", JSON.stringify(changes));
  act(() => root.unmount());
});

console.log(`\n${passed} pruebas pasaron`);
