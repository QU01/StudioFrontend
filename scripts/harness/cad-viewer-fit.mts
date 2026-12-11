// cad-viewer-fit.mts (09-24; 09-REVIEW CR-03 = 09-VERIFICATION G1; CAD-16, CAD-19) — harness
// DURADERO de los invariantes del visor CAD sin WebGL, DOM ni jsdom.
//
// Por qué existe: el visor no pintaba la PRIMERA malla real porque `fitCamera` encuadraba un
// STL vacío (borrador nuevo = workplane sin sólido ⇒ 0 triángulos) y dejaba `fitted = true`
// con la cámara a 2,5 mm del origen; la siguiente malla cargaba con la cámara DENTRO del sólido.
// Los harness de 09-14/09-18 vivían en el scratchpad y se perdieron: este vive en el repo y lo
// ejecuta `scripts/check-cad-harness.sh` con `npx --yes tsx@4.23.13 --tsconfig tsconfig.json`
// (sin dependencias nuevas en `package.json`; patrón de la fase, 09-RESEARCH l. 65/947).
//
// Invariantes fijados (los 8 escenarios de 09-24 Task 1 <behavior>):
//   1. `fitCamera` sin malla devuelve `false` (encuadra la caja por defecto, no cuenta).
//   2. STL de 0 triángulos ⇒ `onDone(true)`, sin malla, `fitted === false`.
//   3. Primera malla real ⇒ encuadre: target = centro del bbox, cámara fuera, factor 2,5.
//   4. Tras orbitar, la MISMA pieza en otra nonce ⇒ la pose NO cambia (CAD-19, H-7).
//   5. Una malla que ENGLOBA la cámara ⇒ re-encuadre.
//   6. Dos cargas seguidas ⇒ sólo la última reporta (token de cancelación).
//   7. `fetchCadBlob` reporta `no_token` / `http_<status>` / `network`; `fetchCadBlobUrl` ⇒ null.
//   8. `loadMesh` sin token ⇒ `onDone(false, url, "no_token")`.
//
// Stubs mínimos (Node 22 trae `fetch`, `Blob`, `Request` y `URL.createObjectURL`):
//   · `globalThis.self` (three lo consulta en algunos módulos de addons),
//   · `localStorage` en memoria (`getAccessToken` lee `quasar_access_token`),
//   · `fetch` simulado con tabla `url → {status, body}`; las URLs `blob:` (las que crea
//     `fetchCadBlob` y consume `STLLoader.load` vía `FileLoader`) pasan al `fetch` real.
// Sin `window`/`document`: `readToken` cae al color nombrado y `fetchWithAuth` no redirige.

import * as THREE from "three";
import { STLLoader } from "three/addons/loaders/STLLoader.js";

// ── Stubs (ANTES de importar los módulos del proyecto: imports dinámicos más abajo) ─────

const g = globalThis as unknown as Record<string, unknown>;
g.self = globalThis;
// `FileLoader` emite `new ProgressEvent("progress", …)` al leer el stream: Node 22 no lo trae.
if (typeof g.ProgressEvent === "undefined") {
  g.ProgressEvent = class ProgressEvent extends Event {
    lengthComputable: boolean;
    loaded: number;
    total: number;
    constructor(type: string, init: { lengthComputable?: boolean; loaded?: number; total?: number } = {}) {
      super(type);
      this.lengthComputable = init.lengthComputable ?? false;
      this.loaded = init.loaded ?? 0;
      this.total = init.total ?? 0;
    }
  };
}

const store = new Map<string, string>();
g.localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
};

type Route = { status: number; body?: ArrayBuffer | string; throws?: boolean };
const routes = new Map<string, Route>();
const realFetch = globalThis.fetch;
const requestedUrls: string[] = [];

g.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url =
    typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url.startsWith("blob:")) return realFetch(input, init);
  requestedUrls.push(url);
  const route = routes.get(url);
  if (!route) return new Response("not found", { status: 404 });
  if (route.throws) throw new TypeError("Failed to fetch (simulated network error)");
  return new Response(route.body ?? null, {
    status: route.status,
    headers: { "content-type": "model/stl" },
  });
};

const TOKEN_KEY = "quasar_access_token";
const setToken = () => store.set(TOKEN_KEY, "harness-token");
const clearToken = () => store.delete(TOKEN_KEY);

// ── STL binario mínimo (espejo de `_stl` en backend/tests/test_cad_service.py) ──────────

/** Cabecera de 80 bytes + `uint32 n` + n × (12 float32 + uint16), little-endian. */
function binaryStl(triangles: number[][][]): ArrayBuffer {
  const n = triangles.length;
  const buf = new ArrayBuffer(80 + 4 + n * 50);
  const view = new DataView(buf);
  const header = "harness";
  for (let i = 0; i < header.length; i++) view.setUint8(i, header.charCodeAt(i));
  view.setUint32(80, n, true);
  let off = 84;
  for (const tri of triangles) {
    const [a, b, c] = tri;
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const normal = [
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0],
    ];
    const len = Math.hypot(normal[0], normal[1], normal[2]) || 1;
    for (let i = 0; i < 3; i++) view.setFloat32(off + i * 4, normal[i] / len, true);
    off += 12;
    for (const v of [a, b, c]) {
      for (let i = 0; i < 3; i++) view.setFloat32(off + i * 4, v[i], true);
      off += 12;
    }
    view.setUint16(off, 0, true);
    off += 2;
  }
  return buf;
}

/** Cubo de `size` mm centrado en `center` (12 triángulos, 6 caras × 2). */
function cubeStl(center: [number, number, number], size: number): ArrayBuffer {
  const h = size / 2;
  const [cx, cy, cz] = center;
  const p = (sx: number, sy: number, sz: number) => [cx + sx * h, cy + sy * h, cz + sz * h];
  const faces: number[][][] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => {
    faces.push([a, b, c], [a, c, d]);
  };
  quad(p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1)); // +z
  quad(p(1, -1, -1), p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1)); // -z
  quad(p(1, -1, 1), p(1, -1, -1), p(1, 1, -1), p(1, 1, 1)); // +x
  quad(p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1)); // -x
  quad(p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1)); // +y
  quad(p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1)); // -y
  return binaryStl(faces);
}

// ── Aserciones acumuladas ────────────────────────────────────────────────────────────────

const failures: string[] = [];
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) return;
  failures.push(detail ? `${name} — ${detail}` : name);
}
const approx = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

// ── Módulos del proyecto (tras los stubs) ────────────────────────────────────────────────

const { emptyScene, fitCamera, loadMesh, paintHighlight, faceOfTriangle } = await import("@/components/cad/CadViewer");
const { fetchCadBlob, fetchCadBlobUrl } = await import("@/lib/cadGenerators");
type SceneState = ReturnType<typeof emptyScene>;

function makeScene(): SceneState {
  const st = emptyScene();
  st.scene = new THREE.Scene();
  st.material = new THREE.MeshStandardMaterial({ vertexColors: true });
  st.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 5000);
  st.controls = {
    target: new THREE.Vector3(),
    update() {},
    dispose() {},
  } as unknown as NonNullable<SceneState["controls"]>;
  return st;
}

type DoneTuple = [boolean, string, string | undefined];
function load(st: SceneState, url: string): Promise<DoneTuple> {
  return new Promise((resolve) => {
    loadMesh(st, url, (ok, u, reason) => resolve([ok, u, reason]));
  });
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const BASE = "http://harness.local/api/cad-generators/drafts/d1/preview";
const urlOf = (nonce: string) => `${BASE}/${nonce}/preview.stl`;

const st = makeScene();
const camera = st.camera!;
const controls = st.controls!;
const meshBox = () => st.mesh!.geometry.boundingBox!;

// ── 1 · fitCamera sin malla ⇒ false y fitted sigue false ────────────────────────────────
{
  const r = fitCamera(st);
  check("1 fitCamera sin malla devuelve false", r === false, `r=${String(r)}`);
  check("1 fitted sigue false", st.fitted === false);
  check("1 encuadra la caja por defecto (target en el origen)", controls.target.length() === 0);
}

// ── 2 · STL de 0 triángulos ⇒ onDone(true), sin malla, fitted false ─────────────────────
setToken();
{
  const urlA = urlOf("a");
  routes.set(urlA, { status: 200, body: binaryStl([]) });
  const [ok, u] = await load(st, urlA);
  check("2 onDone(true, urlA)", ok === true && u === urlA, `ok=${ok} u=${u}`);
  check("2 st.mesh === null", st.mesh === null);
  check("2 st.fitted === false", st.fitted === false);
}

// ── 3 · primera malla real ⇒ encuadre ───────────────────────────────────────────────────
const CENTER: [number, number, number] = [100, 0, 0];
{
  const urlB = urlOf("b");
  routes.set(urlB, { status: 200, body: cubeStl(CENTER, 20) });
  const [ok, u] = await load(st, urlB);
  check("3 onDone(true, urlB)", ok === true && u === urlB, `ok=${ok} u=${u}`);
  check("3 st.mesh !== null", st.mesh !== null);
  check("3 st.fitted === true", st.fitted === true);
  if (st.mesh) {
    const box = meshBox();
    const diag = box.getSize(new THREE.Vector3()).length();
    check("3 diagonal del cubo de 20 mm", approx(diag, 20 * Math.sqrt(3), 1e-3), `diag=${diag}`);
    check(
      "3 controls.target ≈ centro del bbox",
      approx(controls.target.x, 100, 1e-6) && approx(controls.target.y, 0, 1e-6) && approx(controls.target.z, 0, 1e-6),
      `target=${controls.target.toArray().join(",")}`,
    );
    check("3 cámara FUERA del bbox", !box.containsPoint(camera.position));
    // `fitCamera` coloca la cámara en centro + d·(1, 0,7, 1) con d = 2,5 × diagonal: el
    // factor 2,5 se comprueba sobre los ejes x/z (= d) y la distancia euclídea resultante
    // (= d·‖(1, 0,7, 1)‖); el código de encuadre es el de 09-14 y no se altera aquí.
    const d = 2.5 * diag;
    const off = camera.position.clone().sub(controls.target);
    check("3 offset x ≈ 2,5 × diagonal (±5 %)", approx(off.x, d, d * 0.05), `off.x=${off.x} d=${d}`);
    check("3 offset z ≈ 2,5 × diagonal (±5 %)", approx(off.z, d, d * 0.05), `off.z=${off.z} d=${d}`);
    const expectDist = d * Math.hypot(1, 0.7, 1);
    check(
      "3 distancia cámara→centro ≈ 2,5 × diagonal × ‖(1, 0,7, 1)‖ (±5 %)",
      approx(off.length(), expectDist, expectDist * 0.05),
      `dist=${off.length()} esperado=${expectDist}`,
    );
    check("3 camera.far > diagonal", camera.far > diag, `far=${camera.far}`);
  }
}

// ── 4 · tras orbitar, la misma pieza en otra nonce NO mueve la cámara (CAD-19) ─────────
{
  camera.position.set(140, 30, 100);
  const before = camera.position.clone();
  const targetBefore = controls.target.clone();
  const urlC = urlOf("c");
  routes.set(urlC, { status: 200, body: cubeStl(CENTER, 20) });
  const [ok] = await load(st, urlC);
  check("4 onDone(true, urlC)", ok === true);
  check("4 st.fitted sigue true", st.fitted === true);
  check(
    "4 camera.position preservada",
    camera.position.equals(before),
    `antes=${before.toArray().join(",")} después=${camera.position.toArray().join(",")}`,
  );
  check("4 controls.target preservado", controls.target.equals(targetBefore));
}

// ── 5 · una malla que ENGLOBA la cámara ⇒ re-encuadre ───────────────────────────────────
{
  const urlD = urlOf("d");
  routes.set(urlD, { status: 200, body: cubeStl(CENTER, 400) });
  const inside = new THREE.Box3(new THREE.Vector3(-100, -200, -200), new THREE.Vector3(300, 200, 200));
  check("5 precondición: la cámara orbitada queda dentro del cubo de 400 mm", inside.containsPoint(camera.position));
  const [ok] = await load(st, urlD);
  check("5 onDone(true, urlD)", ok === true);
  check("5 st.fitted === true", st.fitted === true);
  if (st.mesh) {
    const box = meshBox();
    check("5 la cámara vuelve a estar FUERA del bbox", !box.containsPoint(camera.position), `pos=${camera.position.toArray().join(",")}`);
    check("5 target ≈ centro del cubo grande", approx(controls.target.x, 100, 1e-6) && approx(controls.target.y, 0, 1e-6));
  }
}

// ── 6 · dos cargas seguidas ⇒ sólo la última reporta (token de cancelación) ─────────────
{
  const urlE = urlOf("e");
  const urlF = urlOf("f");
  routes.set(urlE, { status: 200, body: cubeStl(CENTER, 20) });
  routes.set(urlF, { status: 200, body: cubeStl(CENTER, 30) });
  const done: DoneTuple[] = [];
  loadMesh(st, urlE, (ok, u, reason) => done.push([ok, u, reason]));
  const fDone = new Promise<DoneTuple>((resolve) => {
    loadMesh(st, urlF, (ok, u, reason) => {
      done.push([ok, u, reason]);
      resolve([ok, u, reason]);
    });
  });
  const [ok, u] = await fDone;
  await sleep(50);
  check("6 onDone(true, urlF)", ok === true && u === urlF);
  check("6 sólo llega el onDone de urlF", done.length === 1 && done[0][1] === urlF, `done=${JSON.stringify(done)}`);
  check("6 la malla vigente es la de urlF (cubo de 30 mm)", st.mesh !== null && approx(meshBox().getSize(new THREE.Vector3()).x, 30, 1e-3));
}

// ── 7 · fetchCadBlob reporta el motivo; fetchCadBlobUrl conserva `null` ─────────────────
{
  const urlH = urlOf("h");
  routes.set(urlH, { status: 200, body: cubeStl(CENTER, 20) });

  clearToken();
  const r1 = await fetchCadBlob(urlH);
  check("7 sin token ⇒ no_token", !r1.ok && r1.reason === "no_token", JSON.stringify(r1));
  check("7 sin token ⇒ fetchCadBlobUrl null", (await fetchCadBlobUrl(urlH)) === null);

  setToken();
  const url401 = urlOf("401");
  routes.set(url401, { status: 401, body: "unauthorised" });
  const r2 = await fetchCadBlob(url401);
  check("7 401 ⇒ http_401", !r2.ok && r2.reason === "http_401", JSON.stringify(r2));
  // `fetchWithAuth` intenta refrescar y, al fallar, limpia los tokens: se repone para seguir.
  setToken();
  check("7 401 ⇒ fetchCadBlobUrl null", (await fetchCadBlobUrl(url401)) === null);
  setToken();

  const url404 = urlOf("404");
  routes.set(url404, { status: 404, body: "gone" });
  const r2b = await fetchCadBlob(url404);
  check("7 404 ⇒ http_404", !r2b.ok && r2b.reason === "http_404", JSON.stringify(r2b));

  const urlNet = urlOf("net");
  routes.set(urlNet, { status: 0, throws: true });
  const r3 = await fetchCadBlob(urlNet);
  check("7 fetch que lanza ⇒ network", !r3.ok && r3.reason === "network", JSON.stringify(r3));
  check("7 network ⇒ fetchCadBlobUrl null", (await fetchCadBlobUrl(urlNet)) === null);

  const r4 = await fetchCadBlob(urlH);
  check("7 200 ⇒ ok con blob:", r4.ok && r4.blobUrl.startsWith("blob:"), JSON.stringify(r4));
  if (r4.ok) URL.revokeObjectURL(r4.blobUrl);
  // Una `blob:` URL real con 200 (paso directo al fetch de Node) sigue devolviendo string.
  const source = URL.createObjectURL(new Blob([cubeStl(CENTER, 20)]));
  const viaBlob = await fetchCadBlobUrl(source);
  check("7 blob: con 200 ⇒ fetchCadBlobUrl devuelve blob:", typeof viaBlob === "string" && viaBlob.startsWith("blob:"), String(viaBlob));
  if (viaBlob) URL.revokeObjectURL(viaBlob);
  URL.revokeObjectURL(source);
}

// ── 8 · loadMesh sin token ⇒ onDone(false, url, "no_token") ─────────────────────────────
{
  clearToken();
  const urlG = urlOf("g");
  routes.set(urlG, { status: 200, body: cubeStl(CENTER, 20) });
  const [ok, u, reason] = await load(st, urlG);
  check("8 onDone(false, urlG, no_token)", ok === false && u === urlG && reason === "no_token", `ok=${ok} u=${u} reason=${reason}`);
  check("8 la malla anterior se conserva bajo el fallo", st.mesh !== null);
}

// ── 9 · Curved STL shading, sharp creases, and original picking/highlight offsets ────────
{
  setToken();
  // Two gently joined facets plus a perpendicular wall at their shared origin.
  const triangles = [
    [[0, 0, 0], [10, 0, 0], [0, 10, 0]],
    [[10, 0, 0], [0, 0, 0], [0, -10, 2]],
    [[0, 0, 0], [0, 10, 0], [0, 0, 10]],
  ];
  // STL has no units. Even sub-millimeter models must not weld nearby vertices.
  for (const scale of [0.0001, 1, 1000000]) {
    const url = urlOf(`smooth-${scale}`);
    const body = binaryStl(triangles.map((tri) => tri.map((p) => p.map((x) => x * scale))));
    const source = new STLLoader().parse(body);
    const state = makeScene();
    routes.set(url, { status: 200, body });
    const [ok] = await load(state, url);
    check(`9 load ${scale}`, ok && state.mesh !== null);
    const geometry = state.mesh!.geometry;
    const position = geometry.getAttribute("position");
    const normals = geometry.getAttribute("normal");
    check(`9 unchanged topology ${scale}`, geometry.index === null && position.count === 9);
    check(`9 unchanged triangle order/positions ${scale}`,
      Array.from(position.array).every((x, i) => x === source.getAttribute("position").array[i]));
    const n = (i: number) => new THREE.Vector3().fromBufferAttribute(normals, i);
    check(`9 smooth shared STL vertices ${scale}`, n(0).distanceTo(n(4)) < 1e-6 && n(1).distanceTo(n(3)) < 1e-6);
    const halfAngle = Math.atan(0.2) / 2;
    check(`9 averaged curve normal ${scale}`, n(0).distanceTo(new THREE.Vector3(0, Math.sin(halfAngle), Math.cos(halfAngle))) < 1e-6);
    check(`9 sharp wall stays sharp ${scale}`, [6, 7, 8].every((i) => n(i).distanceTo(new THREE.Vector3(1, 0, 0)) < 1e-6));
    check(`9 boundary vertex stays flat ${scale}`, n(2).distanceTo(new THREE.Vector3(0, 0, 1)) < 1e-6);
    check(`9 finite unit normals ${scale}`, Array.from({ length: normals.count }, (_, i) => n(i).length()).every((v) => Number.isFinite(v) && approx(v, 1, 1e-6)));
    state.meshIndex = [
      { face: 10, tri_start: 0, tri_end: 1 },
      { face: 20, tri_start: 1, tri_end: 2 },
      { face: 30, tri_start: 2, tri_end: 3 },
    ];
    paintHighlight(state, { faces: [20], edges: [] });
    const colors = geometry.getAttribute("color");
    const color = (i: number) => new THREE.Color().fromBufferAttribute(colors, i);
    check(`9 highlight uses original face offsets ${scale}`, color(0).equals(color(6)) && !color(0).equals(color(3)));
    const ray = new THREE.Raycaster(new THREE.Vector3(2 * scale, -2 * scale, 100 * scale), new THREE.Vector3(0, 0, -1));
    const hit = ray.intersectObject(state.mesh!, false)[0];
    check(`9 raycast keeps original triangle/face ${scale}`, hit?.faceIndex === 1 && faceOfTriangle(state.meshIndex, hit.faceIndex) === 20);
    source.dispose();
    geometry.dispose();
    state.material!.dispose();
  }
}

// ── Resultado ───────────────────────────────────────────────────────────────────────────
if (failures.length > 0) {
  console.error("cad-viewer-fit: FAIL");
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log("cad-viewer-fit: OK");
