// CFD-10.4: coste en CPU del recoloreado y del picking del visor de resultados, sin WebGL.
// Lee surface.json + surface.bin de una corrida guardada, decodifica con `decodeSurface` y repite lo
// que hace `CfdResultsViewer` al cambiar campo o rango (reconstruir la geometría sin índices, colores
// y normales: H12) y al pasar el ratón (Raycaster de three.js sobre la malla, sin BVH). Sin GPU no
// mide subida de buffers, dibujo ni FPS: eso queda para la prueba WebGL de la fase 12.9.
//
//   SURFACE_DIR=<carpeta de la corrida> npx --yes tsx --tsconfig tsconfig.json scripts/harness/cfd-viewer-perf.mts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";

const FRONT = new URL("../../", import.meta.url).href;
const dir = process.env.SURFACE_DIR;
if (!dir) throw new Error("SURFACE_DIR: carpeta con surface.json y surface.bin");

const THREE = await import("three");
const { decodeSurface, fieldRange, defaultVisibleZones } = await import(FRONT + "src/lib/cfdNative.ts");
const { colormap } = await import(FRONT + "src/components/cad/cfd/CfdResultsViewer.tsx");

const index = JSON.parse(readFileSync(join(dir, "surface.json"), "utf8"));
const raw = readFileSync(join(dir, "surface.bin"));
const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);

const time = <T,>(fn: () => T): [T, number] => {
  const t = performance.now();
  const out = fn();
  return [out, performance.now() - t];
};

const [surface, tDecode] = time(() => decodeSurface(index, buf));
const visible: Set<number> = defaultVisibleZones(index);

function colorOf(v: number, range: [number, number] | null): [number, number, number] {
  if (!range || !Number.isFinite(v)) return [0.55, 0.6, 0.65];
  return colormap((v - range[0]) / (range[1] - range[0] || 1));
}

// Copia del efecto de superficie de CfdResultsViewer.tsx (geometría sin índices, un color por cara).
function buildSurface(field: string, range: [number, number] | null) {
  const { points, triangles, triFace, faceZone } = surface;
  const values = surface.fields[field];
  const keep: number[] = [];
  for (let k = 0; k < triFace.length; k++) if (visible.has(faceZone[triFace[k]])) keep.push(k);
  const pos = new Float32Array(keep.length * 9);
  const col = new Float32Array(keep.length * 9);
  keep.forEach((k, i) => {
    const f = triFace[k];
    const c = colorOf(values ? values[f] : NaN, values ? range : null);
    for (let j = 0; j < 3; j++) {
      const p = triangles[3 * k + j];
      pos.set(points.subarray(3 * p, 3 * p + 3), 9 * i + 3 * j);
      col.set(c, 9 * i + 3 * j);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
}

const results: Record<string, number | string> = { faces: index.faces, triangles: surface.triFace.length, decode_ms: tDecode };
const fields = ["cp", "mach", "p"];
let mesh: InstanceType<typeof THREE.Mesh> | null = null;
for (const [i, field] of fields.entries()) {
  const [range, tRange] = time(() => fieldRange(surface, field, visible));
  const [m, tBuild] = time(() => buildSurface(field, range));
  results[`range_${field}_ms`] = tRange;
  results[`recolor_${field}_ms${i === 0 ? "_first" : ""}`] = tBuild;
  mesh = m;
}

// Picking: cámara encuadrada como el visor y rayos hacia centroides de triángulos repartidos por la
// superficie (todos atraviesan la malla: un rayo fuera de su esfera envolvente saldría gratis).
const geo = mesh!.geometry;
geo.computeBoundingBox();
const box = geo.boundingBox!;
const center = box.getCenter(new THREE.Vector3());
const size = box.getSize(new THREE.Vector3()).length() || 1;
const camera = new THREE.PerspectiveCamera(40, 16 / 9, size / 1000, size * 100);
camera.up.set(0, 0, 1);
camera.position.copy(center).add(new THREE.Vector3(1, -1.4, 0.9).normalize().multiplyScalar(size * 1.5));
camera.lookAt(center);
camera.updateMatrixWorld();
const ray = new THREE.Raycaster();
const pos = geo.getAttribute("position");
const nTri = pos.count / 3;
let hits = 0;
const N = 50;
const samples: number[] = [];
for (let k = 0; k < N; k++) {
  const t = Math.floor(((k + 0.5) / N) * nTri);
  const c = new THREE.Vector3();
  for (let j = 0; j < 3; j++) c.add(new THREE.Vector3().fromBufferAttribute(pos, 3 * t + j));
  const ndc3 = c.multiplyScalar(1 / 3).project(camera);
  const ndc = new THREE.Vector2(ndc3.x, ndc3.y);
  const [h, dt] = time(() => {
    ray.setFromCamera(ndc, camera);
    return ray.intersectObjects([mesh!], false)[0];
  });
  samples.push(dt);
  if (h) hits++;
}
samples.sort((a, b) => a - b);
results.pick_rays = N;
results.pick_hits = hits;
results.pick_median_ms = samples[Math.floor(N / 2)];
results.pick_max_ms = samples[N - 1];
console.log(JSON.stringify(results, null, 1));
