// Arnés jsdom de la fase CFD-12: catálogo de campos, escalas, capas, vistas y decodificación endurecida.
// Mismo arranque que `cfd-run.mts`; jsdom vive fuera del proyecto (JSDOM_DIR). Desde frontend/:
//   JSDOM_DIR=<carpeta> npx --yes tsx --tsconfig tsconfig.json scripts/harness/cfd-results-view.mts
// La API se simula con un `fetch` falso. El color en píxeles (WebGL) lo prueba `cfd-webgl.mts`.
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

const native = await import(FRONT + "src/lib/cfdNative.ts");
const fields = await import(FRONT + "src/lib/cfdFields.ts");
const sc = await import(FRONT + "src/lib/cfdScale.ts");
const views = await import(FRONT + "src/lib/cfdView.ts");
const slices = await import(FRONT + "src/lib/cfdSlices.ts");
const { useCfdResultsView } = await import(FRONT + "src/components/cad/cfd/useCfdResultsView.ts");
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
const settle = () => act(async () => { for (let i = 0; i < 8; i += 1) await new Promise((r) => setTimeout(r, 0)); });

/** Superficie de tres caras: pared (cp −0,5, τ (3,4,0)), pared (cp 0,1) y far-field (cp 0,25). */
function surfaceBuffer(opts: { format?: string; sha?: boolean } = {}) {
  const blocks: [string, ArrayLike<number>, string, number[]][] = [
    ["points", [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 2, 0, 0], "<f4", [5, 3]],
    ["triangles", [0, 1, 2, 1, 3, 2, 1, 4, 3], "<u4", [3, 3]],
    ["tri_face", [0, 1, 2], "<u4", [3]],
    ["face_zone", [0, 0, 1], "<u2", [3]],
    ["cp", [-0.5, 0.1, 0.25], "<f4", [3]],
    ["p", [1e5, 1.01e5, 1.02e5], "<f4", [3]],
    ["shear", [3, 4, 0, 0, 0, 0, 1, 0, 0], "<f4", [3, 3]],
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
      format: opts.format ?? "quasar-cfd-surface/2",
      byte_order: "little",
      faces: 3,
      bytes: offset,
      blocks: index,
      zones: [
        { index: 0, name: "body", kind: "wall", faces: 2 },
        { index: 1, name: "box", kind: "farfield", faces: 1 },
      ],
      iteration: 10,
      partial: false,
      dataset: "final",
      generation: null,
    } as Record<string, unknown>,
    buf: buf.buffer,
  };
}
const sha256 = async (buf: ArrayBuffer) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", buf)), (b) => b.toString(16).padStart(2, "0")).join("");
const close = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);

// ── escalas ─────────────────────────────────────────────────────────────────
await test("escalas: rango, campo constante, log/symlog, NaN y fuera de rango", () => {
  const spec = sc.defaultScale("pressure");
  const constant = sc.resolveScale(spec, [{ values: [7, 7, 7] }]);
  assert.deepEqual(constant.range, [3.5, 10.5]); // se abre alrededor del valor: el color queda en el centro
  close(sc.normalize(7, constant), 0.5);
  assert.deepEqual(sc.colorBytes(7, constant), [...constant.lut.slice(3 * 128, 3 * 128 + 3)]);
  const log = sc.resolveScale({ ...spec, transform: "log" }, [{ values: [-1, 10, 100] }]);
  assert.equal(log.error, "logNonPositive");
  assert.equal(log.range, null);
  const logOk = sc.resolveScale({ ...spec, transform: "log" }, [{ values: [1, 10, 100] }]);
  close(sc.normalize(10, logOk), 0.5);
  assert.equal(sc.resolveScale({ ...spec, transform: "symlog" }, [{ values: [1] }]).error, "symlogThreshold");
  const sym = sc.resolveScale({ ...spec, transform: "symlog", symlog_threshold: 1, mode: "manual", min: -99, max: 99 }, [{ values: [0] }]);
  close(sc.normalize(0, sym), 0.5);
  const manual = sc.resolveScale({ ...spec, mode: "manual", min: 0, max: 1 }, [{ values: [-1, 0.5, 2, NaN, null] }]);
  assert.deepEqual([manual.below, manual.above, manual.nonfinite], [1, 1, 2]);
  assert.deepEqual(manual.extremes, { min: -1, max: 2 });
  const hexb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  assert.deepEqual(sc.colorBytes(NaN, manual), hexb(spec.nan_color));
  assert.deepEqual(sc.colorBytes(null, manual), hexb(spec.nan_color));
  assert.deepEqual(sc.colorBytes(-1, manual), hexb(spec.below_color));
  assert.deepEqual(sc.colorBytes(2, manual), hexb(spec.above_color));
  assert.equal(sc.resolveScale({ ...spec, mode: "manual", min: 1, max: 1 }, [{ values: [1] }]).error, "manualRange");
});

await test("escalas: percentiles por entidad o por área, sin mezclar", () => {
  const samples = [{ values: [0, 10], weights: [1, 9] }];
  assert.equal(sc.percentile(samples, 50, false), 0); // por entidad, la mediana es la primera
  assert.equal(sc.percentile(samples, 50, true), 10); // por área pesa la grande
  const spec = { ...sc.defaultScale("pressure"), mode: "percentile", percentiles: [0, 50] };
  assert.deepEqual(sc.resolveScale(spec, samples).range, [-0.5, 0.5]); // P0 = P50 = 0: se abre alrededor
  assert.deepEqual(sc.resolveScale({ ...spec, percentile_weight: "area" }, samples).range, [0, 10]);
  const mixed = sc.resolveScale({ ...spec, percentile_weight: "area" }, [...samples, { values: [-100] }]);
  assert.equal(mixed.unweighted, 1); // las líneas (sin área) no entran en el percentil por área
  assert.equal(sc.percentile([...samples, { values: [-100] }], 0, true), 0);
  assert.equal(sc.percentile([...samples, { values: [-100] }], 0, false), -100);
});

await test("escalas: leyenda = color del valor (niveles, inversión y centro divergente)", () => {
  for (const extra of [{}, { levels: 6 }, { invert: true }, { levels: 4, invert: true }, { palette: "blue-orange", center: 0 }]) {
    const r = sc.resolveScale({ ...sc.defaultScale("pressure"), mode: "manual", min: -2, max: 6, ...extra }, [{ values: [0] }]);
    for (let k = 0; k < 24; k++) {
      const t = (k + 0.37) / 24; // lejos de los bordes de nivel y de redondeo
      assert.deepEqual(sc.legendColorAt(r, t), sc.colorBytes(sc.denormalize(t, r), r), JSON.stringify({ extra, t }));
    }
    const ticks = sc.legendTicks(r, 5);
    assert.deepEqual([ticks[0].value, ticks[4].value], [-2, 6]);
  }
  const div = sc.resolveScale({ ...sc.defaultScale("cp"), mode: "manual", min: -1, max: 3 }, [{ values: [0] }]);
  close(sc.normalize(0, div), 0.5); // el centro 0 cae en el medio aunque el rango no sea simétrico
  assert.deepEqual(sc.legendTicks(div, 3).map((x: { value: number }) => x.value), [-1, 0, 3]);
  assert.ok(!sc.PALETTE_IDS.some((p: string) => /magenta|pink/.test(p)));
});

// ── campos ──────────────────────────────────────────────────────────────────
await test("campos: vectorial por componente o módulo, p − p∞ y K → °C", () => {
  const { index, buf } = surfaceBuffer();
  const s = native.decodeSurface(index, buf);
  const cat = fields.fallbackCatalog(s, "cn-0123456789ab");
  const shear = { ...cat.fields[0], id: "surface.wall_shear", definition: "wall_shear", components: ["x", "y", "z"], source: { kind: "surface_block", block: "shear" } };
  assert.deepEqual([...fields.surfaceValues(s, shear, "magnitude", null)!], [5, 0, 1]);
  assert.deepEqual([...fields.surfaceValues(s, shear, "y", null)!], [4, 0, 0]);
  const gauge = { ...cat.fields[0], source: { kind: "surface_block", block: "p", offset: "-p_inf" } };
  assert.deepEqual([...fields.surfaceValues(s, gauge, null, { p_inf: 1e5 })!], [0, 1000, 2000]);
  const T = { ...cat.fields[0], unit: "K", display_units: [{ unit: "K", scale: 1, offset: 0 }, { unit: "°C", scale: 1, offset: -273.15 }] };
  close(fields.surfaceValues(s, T, null, null, fields.displayConversion(T, "°C"))![0], -0.5 - 273.15, 1e-4);
  close([...fields.faceAreas(s)].reduce((a: number, b: number) => a + b, 0), 1.5, 1e-6);
  assert.equal(sc.scaleKey("cp", null, "1"), sc.scaleKey("cp", "magnitude", "1"));
  assert.notEqual(sc.scaleKey("velocity", "x", "m/s"), sc.scaleKey("velocity", null, "m/s"));
  assert.notEqual(sc.scaleKey("temperature", null, "K"), sc.scaleKey("temperature", null, "°C"));
});

// ── hook: escala bloqueada, zonas, vista ────────────────────────────────────
function mountHook(surface: unknown, catalog: unknown = null) {
  let view: ReturnType<typeof useCfdResultsView> | null = null;
  function Screen() {
    view = useCfdResultsView("cn-0123456789ab", surface, catalog);
    return null;
  }
  const host = document.createElement("div");
  const root = createRoot(host);
  act(() => root.render(h(LocaleProvider, { defaultLocale: "es" }, h(Screen))));
  return { get: () => view!, root };
}

await test("una escala bloqueada no cambia al ocultar una zona", () => {
  const { index, buf } = surfaceBuffer();
  const s = native.decodeSurface(index, buf);
  const { get, root } = mountHook(s);
  const f32 = (x: number) => Math.fround(x);
  assert.deepEqual([...get().visibleZones], [0]);
  assert.deepEqual(get().bars[0].resolved.range, [-0.5, f32(0.1)]);
  act(() => get().toggleZone(1));
  assert.deepEqual(get().bars[0].resolved.range, [-0.5, 0.25]); // automático visible: cambia con las zonas
  const key = get().bars[0].key;
  act(() => get().lockScale(key));
  assert.equal(get().bars[0].resolved.spec.mode, "locked");
  act(() => get().toggleZone(1));
  assert.deepEqual(get().bars[0].resolved.range, [-0.5, 0.25]); // bloqueada: no cambia
  act(() => get().setScale(key, { mode: "auto_global" }));
  assert.deepEqual(get().bars[0].resolved.range, [-0.5, 0.25]); // global: todas las caras aunque no se vean
  act(() => get().setScale(key, { mode: "auto_visible" }));
  assert.deepEqual(get().bars[0].resolved.range, [-0.5, f32(0.1)]);
  act(() => get().isolateZone(1));
  assert.ok(!get().zoneShown(0) && !get().zoneShown(1)); // aislar una zona oculta no muestra nada
  act(() => root.unmount());
});

await test("reabrir una vista reproduce cámara, capas, zonas y escalas", () => {
  const { index, buf } = surfaceBuffer();
  const s = native.decodeSurface(index, buf);
  const a = mountHook(s);
  const camera = { projection: "orthographic", position: [1, -2, 3], target: [0.5, 0.5, 0], up: [0, 0, 1], fov: 40, zoom: 2.5 };
  act(() => a.get().onCamera(camera));
  act(() => a.get().setLayer("surface", { opacity: 0.4 }));
  act(() => a.get().toggleLayer("edges"));
  act(() => a.get().toggleZone(1));
  act(() => a.get().selectZone(0));
  act(() => a.get().setLegend({ title: "Cp", ticks: 7 }));
  act(() => a.get().setScale(a.get().bars[0].key, { mode: "manual", min: -1, max: 1, palette: "blue-red", levels: 8 }));
  act(() => a.get().setSurfaceChoice({ id: "surface.cp", component: null, display_unit: null }));
  const body = a.get().toViewBody("Mi vista");
  assert.ok(body);
  assert.equal(body!.layers.surface.opacity, 0.4);
  assert.deepEqual(body!.zones, { visible: ["body", "box"], isolated: null, selected: "body" });
  assert.equal(body!.dataset.run_id, "cn-0123456789ab");
  const doc = { ...JSON.parse(JSON.stringify(body)), view_id: "mi-vista", revision: 1, created_at: "", updated_at: "", migrated_from: null };
  act(() => a.root.unmount());
  const b = mountHook(s);
  let notes: string[] = [];
  act(() => { notes = b.get().applyView(doc); });
  assert.deepEqual(notes, []);
  assert.deepEqual(b.get().cameraCommand, { nonce: 1, kind: "set", state: camera });
  act(() => b.get().onCamera(b.get().cameraCommand!.state)); // el visor informa la cámara aplicada
  assert.deepEqual(JSON.parse(JSON.stringify(b.get().toViewBody("Mi vista"))), JSON.parse(JSON.stringify(body)));
  assert.deepEqual(b.get().bars[0].resolved.range, [-1, 1]);
  assert.equal(b.get().bars[0].resolved.spec.levels, 8);
  // Una vista con un campo que la corrida no tiene: aviso, no un fallo.
  act(() => { notes = b.get().applyView({ ...doc, surface_field: { id: "surface.yplus" }, layers: { ...doc.layers, slice: { visible: true, opacity: 1 } } }); });
  assert.deepEqual(notes, ["field:surface.yplus"]);
  assert.deepEqual(b.get().pendingAnalysis, ["slice"]);
  assert.equal(b.get().surfaceValues, null);
  act(() => b.root.unmount());
  assert.equal(views.viewIdOf("Cp en el ala, α=4°"), "cp-en-el-ala-4");
});

// Cubo [0,2]×[0,1]×[0,1] de contorno con un «cuerpo» (zona pared) en x ∈ [0,5; 1,0].
function cubeSurface() {
  const P = [0, 0, 0, 2, 0, 0, 2, 1, 0, 0, 1, 0, 0, 0, 1, 2, 0, 1, 2, 1, 1, 0, 1, 1, 0.5, 0.4, 0.4, 1.0, 0.4, 0.4, 0.5, 0.6, 0.6];
  return {
    points: Float32Array.from(P), triangles: Uint32Array.from([0, 1, 2, 4, 5, 6, 8, 9, 10]), triFace: Uint32Array.from([0, 1, 2]), faceZone: Uint32Array.from([0, 0, 1]),
    index: { zones: [{ index: 0, name: "box", kind: "farfield" }, { index: 1, name: "body", kind: "wall" }] }, fields: {},
  };
}

await test("CFD-13: plano resuelto en el cliente (fracción, metros, x/L, tres puntos, ámbito)", () => {
  const surf = cubeSurface();
  const dom = slices.resolvePlane({ axis: "x", position: 0.25, scope: "domain" }, surf, null);
  close(dom.d, 0.5); assert.deepEqual(dom.scope_range, [0, 2]); assert.equal(dom.equation, "1·x + 0·y + 0·z = 0.5 m");
  const body = slices.resolvePlane({ axis: "x", position: 0.5, scope: "body" }, surf, null);
  close(body.d, 0.75); assert.equal(body.scope, "body"); assert.deepEqual(body.scope_range, [0.5, 1]);
  const xl = slices.resolvePlane({ axis: "x", x_over_l: 0.4, scope: "body" }, surf, 0.5);
  close(xl.d, 0.7);
  assert.equal(slices.resolvePlane({ axis: "x", x_over_l: 0.4 }, surf, null), null); // sin longitud de referencia
  const m = slices.resolvePlane({ normal: [0, 2, 0], coordinate: 0.3 }, surf, null);
  assert.deepEqual(m.normal, [0, 1, 0]); close(m.d, 0.3); close(m.origin[1], 0.3);
  const pts = slices.resolvePlane({ points: [[0, 0, 0.2], [1, 0, 0.2], [0, 1, 0.2]] }, surf, null);
  assert.deepEqual(pts.normal, [0, 0, 1]); close(pts.d, 0.2);
  assert.equal(slices.resolvePlane({ points: [[0, 0, 0], [1, 1, 1], [2, 2, 2]] }, surf, null), null); // alineados
  // sin paredes, el ámbito del cuerpo cae al dominio
  const noWalls = { ...surf, index: { zones: [{ index: 0, name: "box", kind: "farfield" }, { index: 1, name: "b", kind: "farfield" }] } };
  assert.equal(slices.resolvePlane({ axis: "x", position: 0, scope: "body" }, noWalls, null).scope, "domain");
});

await test("CFD-13: corte por celda con color plano, pesos por área, familia y vistas con varios cortes", () => {
  const r = { points: [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0], triangles: [0, 1, 2, 1, 3, 2], values: [5, 7], sampling: { mode: "cell", association: "triangle" } };
  const g2 = slices.sliceGeometry(r, [5, 7]);
  assert.equal(g2.triangles, null); assert.equal(g2.points.length, 18); assert.deepEqual(g2.values, [5, 5, 5, 7, 7, 7]);
  assert.deepEqual([...slices.sliceWeights(r)], [0.5, 0.5]);
  const interp = slices.sliceGeometry({ ...r, sampling: undefined, values: [1, 2, 3, 4] }, [1, 2, 3, 4]);
  assert.deepEqual([...interp.triangles], [0, 1, 2, 1, 3, 2]);
  close(slices.sliceWeights({ ...r, sampling: undefined }).reduce((a: number, b: number) => a + b, 0), 1);
  const base = { ...slices.defaultSlice(), name: "ala" };
  const fam = slices.sliceFamily(base, { origin: [0, 0, 0.5], normal: [0, 0, 1], d: 0.5 }, 3, 0.2, [base]);
  assert.deepEqual(fam.map((f: { id: string }) => f.id), ["s2", "s3", "s4"]);
  assert.deepEqual(fam.map((f: { plane: { coordinate: number } }) => Number(f.plane.coordinate.toFixed(6))), [0.7, 0.9, 1.1]);
  assert.equal(fam[0].name, "ala +1");
  assert.deepEqual(slices.sweepPositions(5), [0, 0.25, 0.5, 0.75, 1]);
  // vista: los cortes con nombre y las líneas se guardan y se restauran; una vista de la fase 12, también
  const { index, buf } = surfaceBuffer();
  const s = native.decodeSurface(index, buf);
  const a = mountHook(s);
  act(() => a.get().onCamera({ projection: "perspective", position: [1, 1, 1], target: [0, 0, 0], up: [0, 0, 1], fov: 40, zoom: 1 }));
  act(() => a.get().addSlice());
  act(() => a.get().updateSlice("s2", { name: "raíz", plane: { normal: [0, 1, 0], coordinate: 0.25, scope: "body" }, sampling: "cell" }));
  act(() => a.get().setLineSettings({ direction: "both", integrator: "rk4", max_length: 2, seeding: { kind: "line", start: [0, 0, 0], end: [0, 1, 0], count: 7 } }));
  const body = a.get().toViewBody("cortes");
  assert.equal(body.slices.length, 2); assert.equal(body.active_slice, "s2"); assert.equal(body.line_params.integrator, "rk4");
  const doc = { ...JSON.parse(JSON.stringify(body)), view_id: "cortes", revision: 1, created_at: "", updated_at: "" };
  act(() => a.root.unmount());
  const b = mountHook(s);
  act(() => { b.get().applyView(doc); });
  assert.deepEqual(b.get().slices, body.slices); assert.equal(b.get().activeSlice, "s2"); assert.deepEqual(b.get().lineSettings, body.line_params);
  act(() => { b.get().applyView({ ...doc, slices: undefined, active_slice: undefined, line_params: undefined, slice: { axis: "x", position: 0.3 }, streamlines: { count: 9 } }); });
  assert.deepEqual(b.get().slices.map((x: { plane: unknown }) => x.plane), [{ axis: "x", position: 0.3, scope: "domain" }]);
  assert.deepEqual(b.get().lineSettings.seeding, { kind: "auto", count: 9 });
  act(() => b.root.unmount());
});

await test("vistas: PUT con revisión y conflicto 409", async () => {
  localStorage.setItem("quasar_access_token", "x");
  const calls: { url: string; body: unknown }[] = [];
  g.fetch = async (url: string, init?: { method?: string; body?: string }) => {
    calls.push({ url, body: init?.body ? JSON.parse(init.body) : null });
    if (calls.length === 1) return new Response(JSON.stringify({ view_id: "v", revision: 1 }), { status: 200 });
    return new Response(JSON.stringify({ detail: { errors: [{ campo: "revision", regla: "conflicto", mensaje: "la vista cambió" }], current_revision: 3 } }), { status: 409 });
  };
  const ok = await views.putView("cn-0123456789ab", "v", { title: "x" }, 0);
  assert.equal(ok.ok, true);
  assert.equal((calls[0].body as { revision: number }).revision, 0);
  const bad = await views.putView("cn-0123456789ab", "v", { title: "x" }, 1);
  assert.deepEqual(bad, { ok: false, conflict: 3, error: "revision: la vista cambió" });
});

// ── decodificación endurecida y lectura por generación ──────────────────────
await test("decodificación: un archivo corrupto da un error visible, nunca arrays truncados", () => {
  const { index, buf } = surfaceBuffer();
  native.decodeSurface(index, buf);
  native.decodeSurface({ ...index, format: "quasar-cfd-surface/1" }, buf); // el /1 se sigue leyendo
  const blocks = index.blocks as Record<string, { offset: number; dtype: string; shape: number[] }>;
  const cases: [Record<string, unknown>, ArrayBuffer, string][] = [
    [index, buf.slice(0, buf.byteLength - 4), "longitud"],
    [{ ...index, format: "quasar-cfd-surface/9" }, buf, "formato_desconocido"],
    [{ ...index, blocks: { ...blocks, p: { ...blocks.p, offset: blocks.cp.offset } } }, buf, "solapamiento"],
    [{ ...index, blocks: { ...blocks, p: { ...blocks.p, offset: 1e6 } } }, buf, "fuera_de_rango"],
    [{ ...index, blocks: { ...blocks, cp: { ...blocks.cp, shape: [2] } } }, buf, "asociacion_invalida"],
    [{ ...index, blocks: { ...blocks, cp: { ...blocks.cp, dtype: "<f8" } } }, buf, "tipo_invalido"],
  ];
  const badTri = buf.slice(0);
  new DataView(badTri).setUint32(blocks.triangles.offset, 99, true);
  cases.push([index, badTri, "indice_fuera"]);
  const badPt = buf.slice(0);
  new DataView(badPt).setFloat32(0, NaN, true);
  cases.push([index, badPt, "no_finito"]);
  for (const [i, b, regla] of cases) {
    assert.throws(() => native.decodeSurface(i, b), (e: { regla?: string; name?: string }) => e.name === "SurfaceDecodeError" && e.regla === regla, regla);
  }
  // Los NaN de un campo sí se admiten (Cp no definido).
  const nanField = buf.slice(0);
  new DataView(nanField).setFloat32(blocks.cp.offset, NaN, true);
  assert.ok(Number.isNaN(native.decodeSurface(index, nanField).fields.cp[0]));
});

await test("parcial: una generación retirada o un hash distinto se reintenta; si persiste, error", async () => {
  localStorage.setItem("quasar_access_token", "x");
  const { index, buf } = surfaceBuffer();
  const sha = await sha256(buf);
  let gen = 4;
  const seen: string[] = [];
  g.fetch = async (url: string) => {
    const path = url.split("/api/cfd")[1];
    seen.push(path);
    if (path.endsWith("/surface?partial=true")) {
      gen += 1;
      return new Response(JSON.stringify({ ...index, sha256: sha, dataset: "partial", partial: true, generation: gen }), { status: 200 });
    }
    if (path.includes("generation=5")) return new Response(JSON.stringify({ detail: "gone" }), { status: 410 });
    return new Response(buf.slice(0), { status: 200 });
  };
  const s = await native.loadNativeSurface("cn-0123456789ab", true);
  assert.equal(s.index.generation, 6);
  assert.deepEqual(seen.filter((p) => p.includes("surface.bin")), ["/runs/cn-0123456789ab/surface.bin?partial=true&generation=5", "/runs/cn-0123456789ab/surface.bin?partial=true&generation=6"]);
  // Un binario que nunca cuadra con el hash: se reintenta y acaba en error visible.
  g.fetch = async (url: string) => {
    if (url.endsWith("/surface?partial=true")) return new Response(JSON.stringify({ ...index, sha256: "0".repeat(64), generation: 1 }), { status: 200 });
    return new Response(buf.slice(0), { status: 200 });
  };
  await assert.rejects(native.loadNativeSurface("cn-0123456789ab", true), (e: { regla?: string }) => e.regla === "hash");
  // La final sin superficie (404) es «no hay», no un error.
  g.fetch = async () => new Response("{}", { status: 404 });
  assert.equal(await native.loadNativeSurface("cn-0123456789ab"), null);
});

await settle();
console.log(`\n${passed} pruebas pasaron`);
