// Plantilla inicial de un widget CustomJS (260913-dqw): barras 3D con Three.js a partir de
// `api.data` (array de números u objeto {clave: número}); si no hay binding pinta una serie
// demo y lo dice en la consola. Sirve de ejemplo del contrato completo (params, update,
// dispose, onResize, animate, theme) tanto para el ingeniero como para QUO.

import type { CustomJsWidgetConfig, ParamSpec } from "../types";

export const STARTER_PARAMS: ParamSpec[] = [
  { name: "spin", type: "range", label: "Giro", min: 0, max: 5, step: 0.1, default: 1 },
  { name: "scale", type: "range", label: "Altura máx.", min: 0.5, max: 6, step: 0.1, default: 3 },
  { name: "color", type: "color", label: "Color", default: "#3aa0ff" },
  { name: "wire", type: "boolean", label: "Alambre", default: false },
];

export const STARTER_CODE = `// Barras 3D desde api.data (array de números u objeto {clave: número}).
// El código es el cuerpo de function (api) { ... } y devuelve { update, dispose }.
const { THREE, el, theme } = api;

const scene = new THREE.Scene();
scene.background = new THREE.Color(theme.surface0);
const camera = new THREE.PerspectiveCamera(45, api.width / api.height, 0.1, 200);
camera.position.set(7, 6, 9);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio || 1);
renderer.setSize(api.width, api.height);
el.appendChild(renderer.domElement);

const controls = new api.addons.OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

scene.add(new THREE.AmbientLight(0xffffff, 0.7));
const light = new THREE.DirectionalLight(0xffffff, 1.1);
light.position.set(5, 8, 4);
scene.add(light);
scene.add(new THREE.GridHelper(12, 12, theme.inkDim, theme.surface3));

const group = new THREE.Group();
scene.add(group);

function series(data) {
  if (Array.isArray(data)) return data.map(Number).filter(Number.isFinite).slice(0, 32);
  if (data && typeof data === "object") return Object.values(data).map(Number).filter(Number.isFinite).slice(0, 32);
  const n = Number(data);
  return Number.isFinite(n) ? [n] : [];
}

function clear() {
  for (const m of group.children) m.geometry?.dispose();
  group.clear();
}

function build(params, data) {
  clear();
  const values = series(data);
  const bars = values.length ? values : [3, 5, 2, 6, 4, 7];
  const max = Math.max(...bars.map(Math.abs), 1e-9);
  const material = new THREE.MeshStandardMaterial({ color: params.color, wireframe: !!params.wire, roughness: 0.4 });
  bars.forEach((v, i) => {
    const h = (Math.abs(v) / max) * params.scale + 0.02;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, h, 0.6), material);
    mesh.position.set(i - (bars.length - 1) / 2, h / 2, 0);
    group.add(mesh);
  });
  api.log(bars.length + " barras" + (values.length ? "" : " (demo: sin datos vinculados)"));
}

let spin = api.params.spin;
build(api.params, api.data);

const stop = api.animate((t, dt) => {
  group.rotation.y += spin * dt * 0.5;
  controls.update();
  renderer.render(scene, camera);
});

api.onResize(({ width, height }) => {
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
});

return {
  update({ params, data }) {
    spin = params.spin;
    build(params, data);
  },
  dispose() {
    stop();
    controls.dispose();
    clear();
    renderer.dispose();
  },
};
`;

export function starterCustomJsConfig(): CustomJsWidgetConfig {
  return {
    title: "Custom JS",
    description: "Barras 3D con Three.js. Edita el código o vincula un campo numérico.",
    code: STARTER_CODE,
    params: STARTER_PARAMS,
    values: Object.fromEntries(STARTER_PARAMS.map((p) => [p.name, p.default])),
    source: "user",
    version: 1,
  };
}

/** Resumen del contrato `api.*` que se muestra en la ayuda del editor. */
export const WIDGET_API_HELP: ReadonlyArray<[string, string]> = [
  ["api.el", "contenedor <div> del widget (ocupa la celda del grid)"],
  ["api.width / api.height", "tamaño actual; api.onResize(cb) → cb({width, height})"],
  ["api.THREE", "three.js r185; api.addons.OrbitControls"],
  ["api.params", "valores de los parámetros declarados (update recibe los nuevos)"],
  ["api.data", "valor del binding run/nodo/campo (undefined si no hay)"],
  ["api.sources", "listRuns(), getRun(id), latestRun(), getNodeResult(runId|null, nodeId, path?), datasetPreview(), datasetProfile(), designRuns()"],
  ["api.theme", "electric, cyan, magenta, surface0..3, inkPrimary, inkMuted, inkDim, success, warning, error"],
  ["api.animate(cb)", "bucle requestAnimationFrame gestionado: cb(t, dt) en segundos; devuelve stop()"],
  ["api.loadPlotly()", "Promise<Plotly> (carga perezosa) para Plotly.newPlot(api.el, …)"],
  ["api.log(...)", "consola del widget (visible en la celda)"],
  ["return { update({params, data}), dispose() }", "update evita re-montar; dispose libera renderer/geometrías"],
];
