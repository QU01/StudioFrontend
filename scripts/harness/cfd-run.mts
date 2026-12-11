// Arnés jsdom de la fase CFD-6 (pantallas 3–5: contornos y física, ejecución en vivo y resultados).
// Mismo arranque que `cfd-extract.mts`; jsdom vive fuera del proyecto (JSDOM_DIR). Desde frontend/:
//   JSDOM_DIR=<carpeta> npx --yes tsx --tsconfig tsconfig.json scripts/harness/cfd-run.mts
// La API se simula con un `fetch` falso: el arnés no necesita backend ni login. El visor 3D (WebGL) no
// se prueba aquí.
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

const lib = await import(FRONT + "src/lib/cfdNative.ts");
const lib12 = await import(FRONT + "src/lib/cfdFields.ts");
const { CfdPhysicsInspector, CfdZoneTable } = await import(FRONT + "src/components/cad/cfd/CfdPhysicsInspector.tsx");
const { CfdRunMonitor, CfdRunSide } = await import(FRONT + "src/components/cad/cfd/CfdRunPanel.tsx");
const { CfdResultsInspector, useCfdResultsView } = await import(FRONT + "src/components/cad/cfd/CfdResultsInspector.tsx");
const { useCfdRun } = await import(FRONT + "src/components/cad/cfd/useCfdRun.ts");
const { buildCaseSteps } = await import(FRONT + "src/components/cad/cfd/CfdCaseSteps.tsx");
const { mostlyTets } = await import(FRONT + "src/components/cad/cfd/CfdSolveStage.tsx");
const { LocaleProvider } = await import(FRONT + "src/lib/i18n/index.tsx");
const { es } = await import(FRONT + "src/lib/i18n/es.ts");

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
const close = (a: number, b: number, rel = 1e-3) => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${a} ≉ ${b}`);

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
function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
}
function choose(select: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, "value")!.set!;
  act(() => {
    setter.call(select, value);
    select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  });
}
const settle = () => act(async () => { for (let i = 0; i < 8; i += 1) await new Promise((r) => setTimeout(r, 0)); });

const ZONES = [
  { name: "inlet", kind: "inlet" },
  { name: "outlet", kind: "outlet" },
  { name: "body", kind: "wall" },
  { name: "box", kind: "farfield" },
  { name: "sides", kind: "symmetry" },
];

// ── Corriente libre y avisos ────────────────────────────────────────────────
await test("corriente libre: Mach, Sutherland y Reynolds en vivo", () => {
  const form = lib.defaultCaseForm();
  close(lib.viscosity(form.fluid, 288.15), 1.789e-5, 2e-3);
  const fs = lib.freestream(form, 1.0);
  close(fs.sound, Math.sqrt(1.4 * 287.058 * 288.15));
  close(fs.mach, 50 / fs.sound);
  close(fs.density, 101325 / (287.058 * 288.15));
  close(fs.reynolds!, (fs.density * 50 * 1.0) / fs.mu);
  assert.equal(lib.freestream(form, null).reynolds, null);
  const byMach = lib.freestream({ ...form, speedMode: "mach", mach: 2, refLength: 0.5 }, 9);
  close(byMach.velocity, 2 * byMach.sound);
  close(byMach.reynolds!, (byMach.density * byMach.velocity * 0.5) / byMach.mu); // la longitud del formulario manda
});

await test("avisos de la pantalla 3: Mach bajo, supersónico, Re laminar, tetraedros y Fluent", () => {
  const form = lib.defaultCaseForm();
  const codes = (f: typeof form, opts: object) => lib.caseWarnings(f, lib.freestream(f, 1), { engine: "quasar", ...opts }).map((w: { code: string }) => w.code);
  assert.deepEqual(codes(form, {}), ["lowMach"]);
  assert.deepEqual(codes({ ...form, numerics: { ...form.numerics, preconditioning: "off" } }, {}), ["lowMachNoPrecond"]);
  assert.deepEqual(codes({ ...form, speedMode: "mach", mach: 2 }, {}), ["supersonic"]);
  assert.deepEqual(codes({ ...form, physics: "laminar" }, {}), ["lowMach", "laminarHighRe"]); // Re ≈ 3,4·10⁶
  assert.deepEqual(codes(form, { tetMesh: true, verdict: "fail" }), ["meshFail", "lowMach"]);
  assert.deepEqual(codes({ ...form, numerics: { ...form.numerics, limiter: "none" } }, { tetMesh: true }), ["lowMach", "secondOrderTets"]);
  assert.deepEqual(codes({ ...form, numerics: { ...form.numerics, order: 1 } }, { tetMesh: true }), ["lowMach"]);
  const fl = lib.caseWarnings({ ...form, speedMode: "mach", mach: 0.6 }, lib.freestream({ ...form, speedMode: "mach", mach: 0.6 }, 1), { engine: "fluent" });
  assert.deepEqual(fl.map((w: { code: string }) => w.code), ["fluentCompressible"]);
  assert.equal(mostlyTets({ tetra: 900, prism: 100 }), true);
  assert.equal(mostlyTets({ hexahedron: 10 }), false);
});

await test("bloqueos y petición cfd-native/1.0", () => {
  const form = lib.defaultCaseForm();
  assert.deepEqual(lib.formIssues(form, ZONES, "quasar"), []);
  const keys = (f: typeof form, engine = "quasar") => lib.formIssues(f, ZONES, engine).map((i: { key: string }) => i.key.split(".").pop());
  assert.deepEqual(keys({ ...form, boundaries: { body: { type: "no_slip_wall" } } }), ["eulerNoSlip"]);
  assert.deepEqual(keys({ ...form, physics: "laminar", boundaries: { body: { type: "no_slip_wall" } } }), []);
  assert.deepEqual(keys({ ...form, boundaries: { inlet: { type: "total_pressure_inlet", total_pressure: 9e4, total_temperature: 300 } } }), ["p0"]);
  assert.deepEqual(keys({ ...form, boundaries: { inlet: { type: "total_pressure_inlet" } } }), ["totals"]);
  assert.deepEqual(keys({ ...form, boundaries: { inlet: { type: "supersonic_inlet" } } }), ["supersonic"]);
  assert.deepEqual(keys({ ...form, physics: "sa" }), []);
  assert.deepEqual(keys(form, "fluent"), ["fluentEuler"]);
  assert.deepEqual(keys({ ...form, physics: "laminar" }, "fluent"), []);
  // Petición: sólo las zonas que existen y sólo los valores que admite cada condición.
  const r = lib.buildNativeRequest(
    {
      ...form,
      physics: "laminar",
      boundaries: {
        body: { type: "no_slip_wall", temperature: 350, pressure: 1 },
        outlet: { type: "pressure_outlet", pressure: 9e4, temperature: null },
        ghost: { type: "symmetry" },
      },
    },
    "m-0123456789ab",
    ZONES,
  );
  assert.equal(r.contract, "cfd-native/1.1");
  assert.equal(r.physics, "laminar");
  assert.deepEqual(r.boundaries, { body: { type: "no_slip_wall", temperature: 350 }, outlet: { type: "pressure_outlet", pressure: 9e4 } });
  assert.deepEqual(r.freestream, { velocity: 50, pressure: 101325, temperature: 288.15 });
  assert.equal(lib.buildNativeRequest({ ...form, speedMode: "mach", physics: "sa" }, "m-0123456789ab", ZONES, "+y").freestream.mach, 0.5);
  assert.equal(lib.buildNativeRequest({ ...form, physics: "sa" }, "m-0123456789ab", ZONES).physics, "sa");
  // Ida y vuelta por formFromRequest.
  const back = lib.formFromRequest(r);
  assert.equal(back.physics, "laminar");
  assert.deepEqual(back.boundaries.body, { type: "no_slip_wall", temperature: 350 });
  assert.equal(lib.defaultBoundary("wall", "euler"), "slip_wall");
  assert.equal(lib.defaultBoundary("wall", "laminar"), "no_slip_wall");
  assert.equal(lib.defaultBoundary("patch", "euler"), "slip_wall");
});

// ── Pantalla 3 ──────────────────────────────────────────────────────────────
await test("pantalla 3: zona elegida, condición, Mach en vivo, avisos y «Revisar y ejecutar»", () => {
  let reviewed = 0;
  function Screen({ engine }: { engine: string }) {
    const [form, setForm] = React.useState(lib.defaultCaseForm());
    const [zone, setZone] = React.useState("body");
    return h("div", null, [
      h(CfdZoneTable, { key: "t", zones: ZONES, form, engine, selected: zone, onSelect: setZone }),
      h(CfdPhysicsInspector, { key: "i", engine, zones: ZONES, form, setForm, selectedZone: zone, bodyLength: 1, verdict: null, tetMesh: false, onReview: () => (reviewed += 1) }),
    ]);
  }
  const { host, root } = mount(h(Screen, { engine: "quasar" }));
  const cond = (z: string) => host.querySelector(`[data-testid="cond-${z}"]`)?.textContent;
  assert.equal(cond("body"), "Pared deslizante");
  assert.equal(cond("box"), "Far-field característico");
  assert.equal(cond("inlet"), "Entrada de velocidad");
  // Mach en vivo
  const mach0 = host.querySelector('[data-testid="fs-mach-out"]')!.textContent;
  typeInto(host.querySelector("#fs-velocity") as HTMLInputElement, "680");
  const mach1 = host.querySelector('[data-testid="fs-mach-out"]')!.textContent;
  assert.notEqual(mach0, mach1);
  assert.equal(mach1, "1.998");
  assert.ok(host.querySelector('[data-testid="warn-supersonic"]'));
  assert.equal(host.querySelector('[data-testid="warn-lowMach"]'), null);
  // Pared sin deslizamiento con Euler: opción desactivada; con Laminar se puede y la tabla la refleja.
  const select = host.querySelector('[data-testid="cfd-zone-editor"] select') as HTMLSelectElement;
  assert.equal((select.querySelector('option[value="no_slip_wall"]') as HTMLOptionElement).disabled, true);
  click(byText(host, "RANS SA"));
  assert.ok(host.querySelector('[data-testid="warn-saYplus"]'));
  assert.equal((byText(host, "RANS SA") as HTMLButtonElement).disabled, false);
  click(byText(host, "Laminar"));
  assert.equal((select.querySelector('option[value="no_slip_wall"]') as HTMLOptionElement).disabled, false);
  assert.equal(cond("body"), "Pared sin deslizamiento"); // por defecto con modelo viscoso
  click(host.querySelector('[data-zone="inlet"] button'));
  choose(host.querySelector('[data-testid="cfd-zone-editor"] select') as HTMLSelectElement, "total_pressure_inlet");
  assert.equal(cond("inlet"), "Entrada de presión total");
  const review = host.querySelector('[data-testid="cfd-review-run"]') as HTMLButtonElement;
  assert.equal(review.disabled, true); // faltan p₀ y T₀
  assert.ok([...host.querySelectorAll('[data-testid="cfd-physics-issue"]')].some((n) => n.textContent?.includes("p₀ y T₀")));
  typeInto(host.querySelector("#bc-inlet-total_pressure") as HTMLInputElement, "200000");
  typeInto(host.querySelector("#bc-inlet-total_temperature") as HTMLInputElement, "300");
  assert.equal(review.disabled, false);
  click(review);
  assert.equal(reviewed, 1);
  // «Volver a la de su tipo» quita la condición propia
  click(byText(host, "Volver a la de su tipo"));
  assert.equal(cond("inlet"), "Entrada de velocidad");
  act(() => root.unmount());

  // Fluent: la tabla enseña lo que aplicará y el selector queda desactivado con su explicación.
  const fl = mount(h(Screen, { engine: "fluent" }));
  assert.equal((byText(fl.host, "RANS SA") as HTMLButtonElement).disabled, true);
  assert.equal((fl.host.querySelector('[data-testid="cfd-zone-editor"] select') as HTMLSelectElement).disabled, true);
  assert.ok(fl.host.textContent?.includes("la edición por zona sólo existe con Quasar"));
  assert.equal(fl.host.querySelector('[data-testid="cond-body"]')?.textContent, "Pared sin deslizamiento");
  assert.equal((fl.host.querySelector('[data-testid="cfd-review-run"]') as HTMLButtonElement).disabled, true); // Euler no existe en Fluent
  act(() => fl.root.unmount());
});

// ── Pantalla 4 ──────────────────────────────────────────────────────────────
const mon = (it: number, drop: number, cd = 0.3 + 1 / it) => ({
  iteration: it,
  residuals: {},
  drop_orders: { continuity: drop, momentum: drop + 0.2, energy: drop + 0.1 },
  cfl: 5 * it,
  cd,
  cl: -0.01,
  mass_imbalance: 2e-4,
  s_per_iter: 0.12,
});
const history = Array.from({ length: 60 }, (_, i) => mon(i + 1, (i + 1) / 20));

await test("ejecución: fases, indicadores, variación de Cd/Cl y residuos", () => {
  const conv = { orders: 5, max_iterations: 500, force_tolerance: null };
  assert.equal(lib.runPhase(null), null);
  assert.equal(lib.runPhase({ status: "running" }), "solving");
  assert.equal(lib.runPhase({ status: "ok", summary: { converged: true } }), "converged");
  assert.equal(lib.runPhase({ status: "ok", summary: { converged: false } }), "unconverged");
  assert.equal(lib.runPhase({ status: "interrupted" }), "error");
  const ind = lib.runIndicators(history.at(-1), conv);
  assert.deepEqual([ind.iteration, ind.maxIterations, ind.drop, ind.cfl, ind.sPerIter], [60, 500, 3, 300, 0.12]);
  const sp = lib.forceSpread(history, 50)!;
  close(sp.cd, 1 / 11 - 1 / 60);
  assert.equal(sp.cl, 0);
  assert.equal(lib.forceSpread(history.slice(0, 1)), null);
  const series = lib.residualSeries(history);
  close(series[19].continuity, 0.1);

  const running = { run_id: "cn-0123456789ab", status: "running", mesh_run_id: "m-0123456789ab", live: history.at(-1), started_at: "2026-10-23T10:00:00Z" };
  let cancelled = 0;
  const { host, root } = mount(h("div", null, [
    h(CfdRunMonitor, { key: "m", run: running, history, convergence: conv, partialAvailable: true, onPartial: () => {}, onCancel: () => (cancelled += 1) }),
    h(CfdRunSide, { key: "s", run: running, history }),
  ]));
  assert.equal(host.querySelector('[data-testid="cfd-run-phase"]')?.getAttribute("data-phase"), "solving");
  assert.ok(host.querySelector('[data-testid="ind-iteration"]')?.textContent?.includes("60 / 500"));
  assert.ok(host.querySelector('[data-testid="ind-drop"]')?.textContent?.includes("3 órdenes"));
  assert.ok(host.querySelector('[data-testid="ind-drop"]')?.textContent?.includes("criterio 5"));
  assert.equal(host.querySelectorAll("svg polyline").length, 3 + 2); // tres residuos + Cd y Cl
  assert.ok(host.querySelector('[data-testid="cfd-force-spread"]')?.textContent?.includes("ΔCd"));
  assert.equal(host.querySelector('[data-testid="cfd-mass-balance"]')?.textContent, "0.020 %");
  click(byText(host, "Cancelar"));
  assert.equal(cancelled, 1);
  act(() => root.unmount());

  const done = { ...running, status: "ok", summary: { converged: false, iterations: 500 }, finished_at: "2026-10-23T10:05:00Z" };
  const m2 = mount(h(CfdRunMonitor, { run: done, history, convergence: conv, partialAvailable: true, onPartial: () => {}, onCancel: () => {} }));
  assert.equal(m2.host.querySelector('[data-testid="cfd-run-phase"]')?.textContent, "terminado sin converger");
  assert.equal((byText(m2.host, "Cancelar") as HTMLButtonElement).disabled, true);
  act(() => m2.root.unmount());
});

// ── Pantalla 5 ──────────────────────────────────────────────────────────────
function surfaceBuffer() {
  // Dos caras (zona 0 pared, zona 1 far-field), un triángulo cada una.
  const blocks: [string, ArrayLike<number>, string, number[]][] = [
    ["points", [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0], "<f4", [4, 3]],
    ["triangles", [0, 1, 2, 1, 3, 2], "<u4", [2, 3]],
    ["tri_face", [0, 1], "<u4", [2]],
    ["face_zone", [0, 1], "<u2", [2]],
    ["cp", [-0.5, 0.25], "<f4", [2]],
    ["p", [1e5, 1.01e5], "<f4", [2]],
  ];
  const Ctor = { "<f4": Float32Array, "<u4": Uint32Array, "<u2": Uint16Array } as const;
  let offset = 0;
  const parts: Uint8Array[] = [];
  const index: Record<string, unknown> = {};
  for (const [name, vals, dtype, shape] of blocks) {
    const arr = new Ctor[dtype as keyof typeof Ctor](vals as number[]);
    parts.push(new Uint8Array(arr.buffer));
    index[name] = { offset, dtype, shape };
    offset += arr.byteLength;
  }
  const buf = new Uint8Array(offset);
  let o = 0;
  for (const p of parts) {
    buf.set(p, o);
    o += p.length;
  }
  return {
    index: {
      format: "quasar-cfd-surface/1",
      faces: 2,
      bytes: offset,
      blocks: index,
      zones: [
        { index: 0, name: "body", kind: "wall", faces: 1 },
        { index: 1, name: "box", kind: "farfield", faces: 1 },
      ],
      iteration: 40,
      partial: false,
    },
    buf: buf.buffer,
  };
}

const REPORT = {
  physics: "laminar",
  convergence: { status: "converged", converged: true, iterations: 120, criterion_orders: 5, drop_orders: { continuity: 5.2, momentum: 5.4, energy: 5.1 }, wall_time_s: 30 },
  freestream: { pressure: 101325, temperature: 288.15, speed: 50, density: 1.225, mach: 0.147, dynamic_pressure: 1531 },
  reference: { directions: { drag: [1, 0, 0], side: [0, 1, 0], lift: [0, 0, 1] }, area: 0.01, length: 0.1, moment_center: [0, 0, 0], zones: ["body"] },
  forces: { cd: 0.5, cl: 0.1, cd_pressure: 0.4, cd_viscous: 0.1, cm: [0, 0, 0.02] },
  mass_flow: {},
  mass_imbalance: 5e-4,
  field_ranges: {},
  mesh: { cells: 1000, faces: 3000, zones: {}, quality_verdict: "pass" },
};

await test("resultados: superficie binaria, rangos, coeficientes, reparto y calidad", () => {
  const { index, buf } = surfaceBuffer();
  const s = lib.decodeSurface(index, buf);
  assert.deepEqual([...s.triangles], [0, 1, 2, 1, 3, 2]);
  assert.deepEqual([...s.fields.cp], [-0.5, 0.25]);
  const walls = lib.defaultVisibleZones(index);
  assert.deepEqual([...walls], [0]);
  assert.deepEqual(lib.fieldRange(s, "cp", walls), [-0.5, -0.5]);
  assert.deepEqual(lib.fieldRange(s, "cp", new Set([0, 1])), [-0.5, 0.25]);
  assert.deepEqual(lib.combinedRange([[-0.5, -0.5]]), [-0.75, -0.25]);
  assert.deepEqual(lib.combinedRange([[0, 1], null, [-2, 0.5]]), [-2, 1]);
  const rows = lib.coefficientRows(REPORT, { cd: 0.4, cl: null, reference: REPORT.reference });
  assert.deepEqual(rows.map((r: { key: string }) => r.key), ["cd", "cl", "cm"]);
  close(rows[0].delta, 0.25);
  assert.equal(rows[1].delta, null);
  assert.equal(rows[2].quasar, 0.02);
  assert.deepEqual(lib.dragSplit(REPORT), { pressure: 0.8, friction: 0.2 });
  assert.equal(lib.solutionQuality(REPORT).verdict, "good");
  assert.deepEqual(lib.solutionQuality({ ...REPORT, mass_imbalance: 5e-3 }), { verdict: "check", reasons: ["massImbalanceSmall"] });
  assert.equal(lib.solutionQuality({ ...REPORT, convergence: { ...REPORT.convergence, status: "forces_stable", converged: true } }).verdict, "poor");
});

await test("pantalla 5: campos, capas, columna de Fluent y campo de volumen no disponible", async () => {
  const { index, buf } = surfaceBuffer();
  const surface = lib.decodeSurface(index, buf);
  const posted: string[] = [];
  localStorage.setItem("quasar_access_token", "x");
  g.fetch = async (url: string, init: { body: string }) => {
    posted.push(`${url.split("/api/cfd")[1]} ${init?.body ?? ""}`);
    const result = { field: "cp", unit: "1", points: [0, 0, 0, 1, 0, 0, 0, 1, 0], triangles: [0, 1, 2], values: [0, 1, 2], min: 0, max: 2, cells_cut: 7, origin: [0, 0, 0], normal: [0, 0, 1], bounds: [[0, 0, 0], [1, 1, 1]], dataset: { solution_sha256: "ab".repeat(32) } };
    return new Response(JSON.stringify({ job_id: "pj-1", run_id: "cn-0123456789ab", kind: "slice", status: "done", spec: {}, seconds: 0.01, error: null, result }), { status: 202 });
  };
  // Catálogo del backend: la distancia a pared no se guardó (corrida antigua) y y+ no es de esta física.
  const catalog = lib12.fallbackCatalog(surface, "cn-0123456789ab");
  catalog.physics = "laminar";
  catalog.fields.push(
    { ...catalog.fields.find((f: { id: string }) => f.id === "cell.cp"), id: "cell.wall_distance", label_key: "cad.cfd.fields.cell_wall_distance", unit: "m", definition: "wall_distance", source: { kind: "cell", name: "wall_distance" }, available: false, reason: "not_saved" },
    { ...catalog.fields.find((f: { id: string }) => f.id === "surface.cp"), id: "surface.yplus", label_key: "cad.cfd.fields.surface_yplus", definition: "yplus", source: { kind: "surface_block", block: "yplus" }, available: false, reason: "physics" },
  );
  let view: ReturnType<typeof useCfdResultsView> | null = null;
  function Screen({ fluent }: { fluent: unknown }) {
    const v = useCfdResultsView("cn-0123456789ab", surface, catalog);
    view = v;
    return h(CfdResultsInspector, { runId: "cn-0123456789ab", report: REPORT, surface, view: v, fluent, onCompareFluent: () => {} });
  }
  const { host, root } = mount(h(Screen, { fluent: null }));
  assert.equal(host.querySelector('[data-testid="cfd-quality"]')?.getAttribute("data-verdict"), "good"); // cabecera fija
  assert.ok(host.querySelector('[data-testid="cfd-dataset"]')?.textContent?.includes("cn-0123456789ab"));
  // Pestaña «Campo y escala»: los campos salen del catálogo; los no disponibles, deshabilitados con su motivo.
  const options = [...host.querySelectorAll("option")];
  const wd = options.find((o) => o.value === "cell.wall_distance") as HTMLOptionElement;
  assert.ok(wd.disabled && wd.textContent?.includes("esta corrida no lo guardó"));
  const yp = options.find((o) => o.value === "surface.yplus") as HTMLOptionElement;
  assert.ok(yp.disabled && yp.textContent?.includes("no se calcula con esta física"));
  assert.deepEqual(view!.bars[0].resolved.range, [-0.75, -0.25]); // sólo la pared, ampliado al ser un solo valor
  click(host.querySelector('[data-testid="cfd-tab-analysis"]'));
  assert.equal(host.querySelectorAll('[data-testid="cfd-coefficients"] thead th').length, 2); // sin columna de Fluent
  assert.ok(host.textContent?.includes("No hay corrida de Fluent"));
  assert.ok(host.querySelector('[data-testid="cfd-drag-split"]')?.textContent?.includes("80.0 %"));
  // La ecuación del plano se ve antes de calcular (resuelta en el cliente con la superficie).
  assert.ok(host.querySelector('[data-testid="cfd-plane-equation"]')?.textContent?.includes("0·x + 0·y + 1·z = 0 m"));
  click(byText(host, "Aplicar"));
  await settle();
  assert.ok(posted[0].startsWith("/runs/cn-0123456789ab/post-jobs"));
  assert.deepEqual(JSON.parse(posted[0].split(" ").slice(1).join(" ")), { kind: "slice", spec: { field: "cp", plane: { axis: "z", position: 0.5, scope: "domain" }, sampling: "interpolated" } });
  assert.equal(view!.layers.slice.visible, true);
  assert.equal(view!.bars.length, 1); // Cp de cara y Cp de celda: misma definición y unidad → una barra
  assert.deepEqual(view!.bars[0].resolved.range, [-0.5, 2]);
  assert.deepEqual(view!.bars[0].layers, ["surface", "slice"]);
  assert.ok(host.textContent?.includes("7 celdas cortadas"));
  assert.ok(host.querySelector('[data-testid="cfd-slice-provenance"]')?.textContent?.includes("solución abababab"));
  assert.equal(host.querySelector('[data-testid="cfd-slice-s1"]')?.getAttribute("data-status"), "done");
  // Un campo de volumen que la corrida no guardó: el corte queda en gris y no se puede calcular.
  act(() => view!.setVolumeChoice({ id: "cell.wall_distance" }));
  assert.equal(view!.sliceLayers[0].values, null);
  assert.equal(view!.sliceStates.s1.pending, true);
  assert.ok(host.textContent?.includes("no se puede cortar en esta corrida"));
  assert.equal([...host.querySelectorAll("button")].filter((b) => b.textContent?.includes("Aplicar")).every((b) => (b as HTMLButtonElement).disabled), true);
  act(() => root.render(h(LocaleProvider, { defaultLocale: "es" }, h(Screen, { fluent: { cd: 0.4, cl: 0.1, reference: REPORT.reference } }))));
  const heads = [...host.querySelectorAll('[data-testid="cfd-coefficients"] thead th')].map((th) => th.textContent);
  assert.deepEqual(heads, ["", "Quasar", "Fluent", "Δ"]);
  assert.ok(host.querySelector('[data-testid="cfd-coefficients"] tbody')?.textContent?.includes("+25.0 %"));
  act(() => root.unmount());
});

// ── Hook con la API simulada ────────────────────────────────────────────────
await test("hook: zonas, lanzar, sondear hasta «ok» y cargar informe y superficie", async () => {
  const { index, buf } = surfaceBuffer();
  let polls = 0;
  const sent: unknown[] = [];
  localStorage.setItem("quasar_access_token", "x");
  g.fetch = async (url: string, init?: { method?: string; body?: string }) => {
    const path = url.split("/api/cfd")[1];
    const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200 });
    if (path.startsWith("/mesh/")) return json({ mode: "external", flow_direction: "+x", body_length: 1, cells: 1000, quality_verdict: "pass", zones: ZONES });
    if (path.startsWith("/runs?")) return json([]);
    if (path === "/solve") {
      sent.push(JSON.parse(init!.body!));
      return json({ run_id: "cn-0123456789ab", status: "queued", mesh_run_id: "m-0123456789ab" });
    }
    if (path === "/runs/cn-0123456789ab") {
      polls += 1;
      return json(polls < 2 ? { run_id: "cn-0123456789ab", status: "running", mesh_run_id: "m-0123456789ab", live: history[9] } : { run_id: "cn-0123456789ab", status: "ok", mesh_run_id: "m-0123456789ab", summary: { converged: true, iterations: 60 } });
    }
    if (path.endsWith("/residuals")) return json({ run_id: "cn-0123456789ab", history });
    if (path.endsWith("/report")) return json(REPORT);
    if (path.endsWith("/surface")) return json(index);
    if (path.endsWith("/surface.bin")) return new Response(buf, { status: 200 });
    return new Response("{}", { status: 404 });
  };
  let api: ReturnType<typeof useCfdRun> | null = null;
  function Probe() {
    api = useCfdRun(true, "m-0123456789ab");
    return null;
  }
  const { root } = mount(h(Probe));
  await settle();
  assert.deepEqual(api!.mesh!.zones.map((z: { name: string }) => z.name), ZONES.map((z) => z.name));
  assert.equal(api!.run, null);
  act(() => api!.setForm((f: object) => ({ ...f, physics: "laminar" })));
  let ok = false;
  await act(async () => {
    ok = await api!.start();
  });
  assert.equal(ok, true);
  assert.equal((sent[0] as { physics: string }).physics, "laminar");
  assert.equal((sent[0] as { mesh_run_id: string }).mesh_run_id, "m-0123456789ab");
  await act(async () => { await new Promise((r) => setTimeout(r, 1300)); });
  await settle();
  assert.equal(api!.run!.status, "ok");
  assert.equal(api!.report!.forces.cd, 0.5);
  assert.equal(api!.surface!.faceZone.length, 2);
  assert.equal(api!.history.length, 60);
  act(() => root.unmount());
});

await test("pasos 4–6: habilitados con malla, estado de la corrida y resultados", () => {
  const t = (k: string, v?: Record<string, unknown>) => {
    const val = k.split(".").reduce((o: Record<string, unknown>, p) => o?.[p] as Record<string, unknown>, es as unknown as Record<string, unknown>) as unknown as string;
    return typeof val === "string" ? val.replace(/\{(\w+)\}/g, (_, n) => String(v?.[n] ?? "")) : k;
  };
  const base = { active: "physics", geometry: "pieza.step", domainSummary: "Externo · +X", domainWarnings: 0, mesh: { status: "ok", cells: 1000, verdict: "pass" } };
  const solve = { summary: "Euler · M 0.147 · Re —", issues: 0, warnings: 0, phase: null, hasResults: false };
  type Step = { id: string; enabled: boolean; status: string; subtitle: string };
  const byId = (steps: Step[]): Record<string, Step> => Object.fromEntries(steps.map((s) => [s.id, s]));
  let s = byId(buildCaseSteps({ ...base, solve }, t));
  assert.equal(s.physics.enabled, true);
  assert.equal(s.run.enabled, true);
  assert.equal(s.results.enabled, false);
  assert.equal(s.physics.subtitle, "Euler · M 0.147 · Re —");
  assert.equal(s.run.subtitle, "Aún sin ejecutar");
  s = byId(buildCaseSteps({ ...base, active: "run", solve: { ...solve, phase: "solving", iteration: 12, maxIterations: 500 } }, t));
  assert.equal(s.run.subtitle, "Iteración 12 / 500");
  assert.equal(s.physics.status, "done");
  s = byId(buildCaseSteps({ ...base, active: "results", solve: { ...solve, phase: "converged", hasResults: true, cd: 0.51234 } }, t));
  assert.equal(s.results.enabled, true);
  assert.equal(s.results.subtitle, "Cd 0.5123");
  assert.equal(s.run.status, "done");
  s = byId(buildCaseSteps({ ...base, active: "mesh", solve: { ...solve, issues: 1 } }, t));
  assert.equal(s.physics.status, "warn");
  s = byId(buildCaseSteps({ ...base, mesh: { status: "none" }, active: "domain", solve }, t));
  assert.equal(s.physics.enabled, false);
  assert.equal(s.physics.subtitle, "Necesita una malla terminada");
});

await test("RANS SA: petición, residuo, bloqueo sin pared y calidad de y+", () => {
  const form = { ...lib.defaultCaseForm(), physics: "sa" as const };
  assert.equal(lib.buildNativeRequest(form, "m-0123456789ab", ZONES).physics, "sa");
  assert.equal(lib.engineModelLimit("quasar", "sa"), null);
  assert.ok(lib.engineModelLimit("fluent", "sa"));
  assert.ok(lib.formIssues(form, ZONES.filter((z) => z.kind !== "wall"), "quasar").some((i: { key: string }) => i.key.endsWith("saWall")));
  const live = { ...mon(20, 5), drop_orders: { continuity: 5, momentum: 5, energy: 5, sa: 1 } };
  assert.equal(lib.runIndicators(live, form.convergence).drop, 1);
  assert.equal(lib.residualSeries([live])[0].sa, 0.1);
  const request = lib.buildNativeRequest({ ...form, saFreestreamRatio: 5 }, "m-0123456789ab", ZONES);
  assert.equal(lib.formFromRequest(request).saFreestreamRatio, 5);
  const saReport = { ...REPORT, physics: "sa" as const, turbulence: { model: "sa", variant: "standard-ft2", prandtl_t: 0.9, wall_functions: false, yplus: { min: 0.1, max: 5, mean: 2, fraction_above_2: 0.2 }, mu_t_max: 1e-3 } };
  assert.deepEqual(lib.solutionQuality(saReport), { verdict: "check", reasons: ["saYplus"] });
});

await test("CFD-11: signed split, pitch axis and legacy reference round trip", () => {
  assert.deepEqual(lib.dragSplit({ ...REPORT, forces: { cd_pressure: 0.3, cd_viscous: -0.1 } }), { pressure: 1.5, friction: -0.5000000000000001 });
  assert.equal(lib.coefficientRows({ ...REPORT, forces: { cm: [1, 2, 3], c_pitch: -0.4 } }, null)[2].quasar, -0.4);
  assert.equal(lib.coefficientRows(REPORT, { cd: 0.4 })[0].fluent, null);
  assert.equal(lib.runPhase({ status: "ok", summary: { converged: true, convergence_status: "forces_stable" } }), "unconverged");
  const old = { ...lib.buildNativeRequest(lib.defaultCaseForm(), "m-0123456789ab", ZONES), contract: "cfd-native/1.0" };
  assert.deepEqual(lib.buildNativeRequest(lib.formFromRequest(old), old.mesh_run_id, ZONES).reference.lift_direction, [0, 1, 0]);
  assert.deepEqual(lib.forceDirections({ vertical: [0, 0, 1], lift_direction: [1, 0, 3], area: null, length: null }, [1, 0, 0])?.lift, [0, 0, 1]);
});

await test("CFD-11/13: A/B out of order isolates data per dataset and per item; pending keeps provenance", async () => {
  localStorage.setItem("quasar_access_token", "x");
  const { index, buf } = surfaceBuffer();
  const surface = lib.decodeSurface(index, buf);
  const pending: { resolve: (v: Response) => void; signal?: AbortSignal; url: string; body: string }[] = [];
  const deleted: string[] = [];
  g.fetch = (url: string, init: RequestInit) => {
    if (init?.method === "DELETE") { deleted.push(url); return Promise.resolve(new Response("{}", { status: 200 })); }
    return new Promise((resolve) => pending.push({ resolve, signal: init?.signal ?? undefined, url, body: String(init?.body ?? "") }));
  };
  let view: ReturnType<typeof useCfdResultsView>;
  function Screen({ id, data }: { id: string; data: typeof surface }) { view = useCfdResultsView(id, data); return null; }
  const { root } = mount(h(Screen, { id: "A", data: surface }));
  const render = (id: string, data = surface) => act(() => root.render(h(LocaleProvider, { defaultLocale: "es" }, h(Screen, { id, data }))));
  const reply = (i: number, marker: number, status = 200) => {
    const kind = pending[i].url.includes("post-jobs") && JSON.parse(pending[i].body).kind === "streamlines" ? "streamlines" : "slice";
    const spec = JSON.parse(pending[i].body).spec ?? {};
    const result = { field: spec.field ?? "cp", min: marker, max: marker, lines: [], seeds: 1, cells_cut: marker, points: [0, 0, 0, 1, 0, 0, 0, 1, 0], triangles: [0, 1, 2], values: [marker, marker, marker] };
    pending[i].resolve(new Response(JSON.stringify(status === 200 ? { job_id: `pj-${i}`, run_id: "x", kind, status: "done", spec, seconds: 0, error: null, result } : { detail: `old error ${marker}` }), { status: status === 200 ? 202 : status }));
  };
  act(() => { void view.computeSlice(); }); // A0
  render("B");
  assert.equal(pending[0].signal?.aborted, true);
  assert.equal(view.slice, null); assert.equal(view.busy, null); assert.equal(view.error, null);
  act(() => { void view.computeSlice(); }); // B1
  reply(0, 99); await settle();
  assert.equal(view.slice, null); assert.equal(view.busy, "slice");
  reply(1, 2); await settle();
  assert.equal(view.slice?.cells_cut, 2); assert.equal(view.busy, null);
  act(() => { void view.computeLines(); }); // B2
  act(() => { void view.computeLines(); }); // B3: la misma capa vuelve a pedir → la anterior se aborta
  assert.equal(pending[2].signal?.aborted, true);
  reply(3, 3); await settle();
  reply(2, 99, 500); await settle();
  assert.equal(view.lines?.min, 3); assert.equal(view.error, null); assert.equal(view.busy, null);
  // 13.3: cambiar el plano no tira lo calculado; llega marcado «pendiente» con su procedencia.
  act(() => { void view.computeSlice(); }); // B4
  act(() => view.updateSlice("s1", { plane: { axis: "z", position: 0.7, scope: "domain" } }));
  assert.equal(pending[4].signal?.aborted, false);
  reply(4, 4); await settle();
  assert.equal(view.slice?.cells_cut, 4); assert.equal(view.sliceStates.s1.pending, true); assert.equal(view.sliceStates.s1.pendingGeometry, true);
  act(() => { void view.computeSlice(); }); // B5
  render("B", lib.decodeSurface(index, buf)); // la misma corrida, otra revisión del dataset
  assert.equal(pending[5].signal?.aborted, true);
  reply(5, 99); await settle(); assert.equal(view.slice, null); assert.equal(view.busy, null);
  act(() => { void view.computeSlice(); }); // B6
  act(() => { void view.computeLines(); }); // B7: secuencias independientes por elemento
  reply(6, 6); await settle(); assert.equal(view.busy, "streamlines");
  reply(7, 7); await settle(); assert.equal(view.busy, null); assert.equal(view.slice?.cells_cut, 6);
  assert.equal(view.sliceStates.s1.pending, false);
  // Cambiar sólo el campo vuelve a muestrear lo calculado (el corte y las líneas), sin pulsar nada.
  act(() => view.setVolumeChoice({ id: "cell.pressure" }));
  assert.equal(view.sliceLayers[0].values, null); // gris hasta que llegue el campo nuevo
  await settle();
  assert.equal(pending.length, 10);
  assert.deepEqual(pending.slice(8).map((p) => [JSON.parse(p.body).kind, JSON.parse(p.body).spec.field]).sort(), [["slice", "pressure"], ["streamlines", "pressure"]]);
  reply(8, 8); reply(9, 9); await settle();
  assert.equal(view.sliceStates.s1.pending, false); assert.equal(view.sliceStates.s1.fieldMatches, true); assert.equal(view.linesPending, false);
  // Un corte borrado aborta su petición y desaparece.
  act(() => view.addSlice());
  const s2 = view.activeSlice;
  act(() => { void view.computeSlice(); }); // B10
  act(() => view.removeSlice(s2));
  assert.equal(pending[10].signal?.aborted, true);
  reply(10, 10); await settle();
  assert.deepEqual(view.slices.map((s: { id: string }) => s.id), ["s1"]);
  act(() => root.unmount());
});

await test("CFD-13: con «aplicar al cambiar», mover un control deprisa lanza un solo trabajo", async () => {
  localStorage.setItem("quasar_access_token", "x");
  const { index, buf } = surfaceBuffer();
  const surface = lib.decodeSurface(index, buf);
  const bodies: string[] = [];
  g.fetch = (url: string, init: RequestInit) => {
    bodies.push(String(init?.body ?? ""));
    const spec = JSON.parse(String(init?.body ?? "{}")).spec ?? {};
    return Promise.resolve(new Response(JSON.stringify({ job_id: "pj-x", run_id: "x", kind: "slice", status: "done", spec, seconds: 0, error: null, result: { field: "cp", cells_cut: 1, points: [0, 0, 0, 1, 0, 0, 0, 1, 0], triangles: [0, 1, 2], values: [1, 1, 1], min: 1, max: 1 } }), { status: 202 }));
  };
  let view: ReturnType<typeof useCfdResultsView>;
  function Screen() { view = useCfdResultsView("cn-0123456789ab", surface); return null; }
  const { root } = mount(h(Screen, {}));
  act(() => view.setAutoApply(true));
  for (let k = 1; k <= 12; k++) act(() => view.updateSlice("s1", { plane: { axis: "z", position: k / 20, scope: "domain" } }));
  await settle();
  assert.equal(bodies.length, 0); // aún dentro de la pausa
  await act(async () => { await new Promise((r) => setTimeout(r, 450)); });
  await settle();
  assert.equal(bodies.length, 1);
  assert.equal(JSON.parse(bodies[0]).spec.plane.position, 0.6);
  assert.equal(view.sliceStates.s1.pending, false);
  act(() => root.unmount());
});

console.log(`\n${passed} pruebas pasaron`);
